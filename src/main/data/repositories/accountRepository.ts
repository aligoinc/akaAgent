import { recordAccountLog, recordAccountState, rememberAccountLogSnapshot, recordRecoverySnapshots } from '../../services/accountLogService'
import { randomUUID } from 'node:crypto'
import { accountOperationRegistry } from '../../services/accountOperationRegistry'
import type { AccountOperationClaimResult, AccountOperationContext } from '../../services/accountOperationRegistry'
import { AutoAccount, ZaloAccount, ZaloSessionCredentials, EmailAccountConfig } from '../../../shared/types'
import { getSupabaseClient } from '../supabaseClient'
import { mapAccountFromDB, mapZaloAccountFromDB } from '../mappers'
import { requireCurrentUser } from '../currentUser'
import * as accountGroupRepo from './accountGroupRepository'
import * as proxyRepo from './proxyRepository'
import { isListingPostDbReady } from './listingPostRepository'
import { isListingSite } from '../../../shared/listingPost'
import {
  canUseAccountWithEntitlementsAndCapabilities,
  canUseZaloAccountWithCapabilities,
  ensureCurrentUserCanUseAccountPlatform,
  ensureCurrentUserCanUseZaloAccountType,
  ensureCurrentUserEmailFeatureActive,
  ensureCurrentUserFeatureActive,
  getAccountPlatformLimit,
  loadCurrentUserZaloAccountCapabilities,
  loadCurrentUserEffectiveEntitlements,
} from './entitlementRepository'

const client = () => getSupabaseClient()
const DEFAULT_RATE_LIMIT_MINUTES = 65
const ACCOUNT_SELECT = [
  'id',
  'name',
  'flatform_type',
  'facebook_uid',
  'facebook_login_managed',
  'facebook_random_run_enabled',
  'facebook_random_run_revision:facebook_random_run_config->>revision',
  'facebook_web_enrichment_enabled',
  'facebook_web_enrichment_revision:facebook_web_enrichment_config->>revision',
  'facebook_login_claim_generation',
  'is_zalo_show_web',
  'is_zalo_server',
  'username',
  'password',
  'mobile_device_id',
  'mobile_device_info',
  'mobile_device_registered_at',
  'mobile_device_last_seen_at',
  'login_status',
  'status',
  'is_active',
  'is_aka_agent_enabled',
  'is_akachat_enabled',
  'rate_limit_minutes',
  'account_group_id',
  'proxy_id',
  'zalo_account_id',
  'zalo_session_updated_at',
  'zalo_session_last_verified_at',
  'zalo_session_last_error',
  'email_session_updated_at',
  'email_session_last_verified_at',
  'email_session_last_error',
  'is_delete',
  'staff_id',
  'organization_id',
  'created_at',
  'updated_at',
  'auto_account_groups(name, settings)',
  'auto_proxies(name, protocol, host, port)',
  'zalo_accounts(id, zalo_uid, display_name, phone, avatar_url)'
].join(', ')
/** V738: cột web_site chỉ đọc khi DB đã có (RPC đăng tin trả lời lúc đăng nhập), để bản này chạy được với DB chưa apply V738. */
function accountSelect(): string {
  return isListingPostDbReady() ? `${ACCOUNT_SELECT}, web_site` : ACCOUNT_SELECT
}
const ACCOUNT_WITH_ZALO_SESSION_SELECT = () => `${accountSelect()}, zalo_session`
const ACCOUNT_WITH_EMAIL_SESSION_SELECT = () => `${accountSelect()}, email_session`

export interface AccountZaloSession {
  account: AutoAccount
  session: ZaloSessionCredentials | null
}

export interface PendingZaloServerSession {
  accountId: number
  sessionUpdatedAt: string | null
}

export interface AccountEmailSession {
  account: AutoAccount
  session: EmailAccountConfig | null
}

export interface ZaloAccountUpsertInput {
  zaloUid: string
  displayName?: string | null
  phone?: string | null
  avatarUrl?: string | null
  metadata?: Record<string, unknown>
}

export type ZaloServerAccountControlStatus = 'chờ xử lý' | 'tạm dừng'

export interface ZaloServerAccountStatusResult {
  ok: boolean
  reason: 'updated' | 'already_target' | 'not_found' | 'runtime_not_owner' | 'invalid_transition' | string
  accountId: number
  accountStatus: string | null
  campaignStatus: string | null
}

function normalizeRateLimitMinutes(value: unknown): number {
  const parsed = Math.floor(Number(value))
  return Number.isFinite(parsed) && parsed > 0 ? parsed : DEFAULT_RATE_LIMIT_MINUTES
}

function getPlatformDisplayName(flatformType: string | null | undefined): string {
  const platform = String(flatformType || '').trim().toLowerCase()
  if (platform === 'facebook') return 'Facebook'
  if (platform === 'zalo') return 'Zalo'
  if (platform === 'email') return 'Email'
  if (platform === 'web') return 'Website'
  if (platform === 'tiktok') return 'TikTok'
  return String(flatformType || 'nền tảng').trim() || 'nền tảng'
}

async function countStaffAccountsByPlatform(staffId: number, flatformType: string): Promise<number> {
  const query = client().from('auto_accounts').select('id', { count: 'exact', head: true })
    .eq('staff_id', staffId).eq('flatform_type', flatformType).eq('is_delete', false)
  if (requireCurrentUser().appAccess?.separateAccess) query.eq('is_aka_agent_enabled', true)
  const { count, error } = await query
  if (error) throw new Error('Không thể kiểm tra số lượng tài khoản.')
  return count || 0
}

async function ensureAccountQuotaAvailable(staffId: number, flatformType: string): Promise<void> {
  const entitlements = await loadCurrentUserEffectiveEntitlements()
  const limit = getAccountPlatformLimit(flatformType, entitlements)
  if (limit === null) return

  const used = await countStaffAccountsByPlatform(staffId, flatformType)
  if (used < limit) return

  throw new Error(
    `Đã đạt giới hạn tài khoản ${getPlatformDisplayName(flatformType)} của gói hiện tại (${used}/${limit}). Vui lòng xoá tài khoản không dùng hoặc nâng cấp gói để tạo thêm.`
  )
}

export async function getAccountIgnoringCapability(id: number, signal?: AbortSignal): Promise<AutoAccount | null> {
  signal?.throwIfAborted()
  const u = requireCurrentUser()
  const query = client()
    .from('auto_accounts')
    .select(accountSelect())
    .eq('id', id)
    .eq('staff_id', u.staffId)
    .eq('is_delete', false)
  if (signal) query.abortSignal(signal)
  const { data, error } = await query.maybeSingle()
  signal?.throwIfAborted()
  if (error) throw new Error(`Failed to get account: ${error.message}`)
  return data ? rememberAccountLogSnapshot(mapAccountFromDB(toDbRow(data))) : null
}

async function localRuntimeSession(id: number, action: string, payload: object = {}): Promise<Record<string, any> | null> {
  const { data, error } = await client().rpc('aka_agent_app_access_local_session', {
    p_staff: requireCurrentUser().staffId, p_account: id, p_action: action, p_data: payload
  })
  if (error) throw new Error(`Failed to update local Zalo runtime: ${error.message}`)
  return data as Record<string, any> | null
}

// Pausing needs the original runtime route even after deletion or loss of a
// package capability. This read cannot authorize starting or resuming a run.
export async function getAccountForCampaignPause(id: number): Promise<Pick<AutoAccount, 'id' | 'flatformType' | 'isZaloServer'> | null> {
  const u = requireCurrentUser()
  if (u.appAccess?.separateAccess) {
    const row = await localRuntimeSession(id, 'pause_route')
    return row ? { id: Number(row.id), flatformType: row.flatform_type, isZaloServer: row.is_zalo_server === true } : null
  }
  const { data, error } = await client()
    .from('auto_accounts')
    .select('id,flatform_type,is_zalo_server')
    .eq('id', id)
    .eq('staff_id', u.staffId)
    .maybeSingle()
  if (error) throw new Error(`Failed to get campaign pause account: ${error.message}`)
  return data ? {
    id: Number(data.id),
    flatformType: data.flatform_type,
    isZaloServer: data.is_zalo_server === true
  } : null
}

export async function getAccount(id: number, signal?: AbortSignal): Promise<AutoAccount | null> {
  const account = await getAccountIgnoringCapability(id, signal)
  signal?.throwIfAborted()
  if (!account) return null
  const entitlements = await loadCurrentUserEffectiveEntitlements()
  signal?.throwIfAborted()
  return canUseAccountWithEntitlementsAndCapabilities(
    account,
    entitlements,
    loadCurrentUserZaloAccountCapabilities()
  ) ? account : null
}

export async function getAccountZaloSession(id: number): Promise<AccountZaloSession | null> {
  if (requireCurrentUser().appAccess?.separateAccess) {
    const row = (await readZaloRuntimeRows([id], true))[0]
    return row ? { account: mapAccountFromDB(row), session: normalizeZaloSession(row.zalo_session) } : null
  }
  await ensureCurrentUserFeatureActive('zalo')
  const u = requireCurrentUser()
  const { data, error } = await client()
    .from('auto_accounts')
    .select(ACCOUNT_WITH_ZALO_SESSION_SELECT())
    .eq('id', id)
    .eq('staff_id', u.staffId)
    .eq('is_delete', false)
    .eq('flatform_type', 'zalo')
    .eq('is_zalo_show_web', false)
    .maybeSingle()

  if (error) throw new Error(`Failed to get account Zalo session: ${error.message}`)
  if (!data) return null
  const account = rememberAccountLogSnapshot(mapAccountFromDB(toDbRow(data)))
  await ensureCurrentUserCanUseZaloAccountType(false, account.isZaloServer)
  return {
    account,
    session: normalizeZaloSession((data as any).zalo_session)
  }
}

export async function listZaloAccountsWithSession(
  runtimeTarget?: ZaloAccountRuntimeTarget
): Promise<AccountZaloSession[]> {
  if (requireCurrentUser().appAccess?.separateAccess) {
    return (await readZaloRuntimeRows(null, true)).map(row => ({ account: mapAccountFromDB(row), session: normalizeZaloSession(row.zalo_session) }))
      .filter(entry => !entry.account.isZaloShowWeb && !!entry.session && (runtimeTarget === undefined || entry.account.isZaloServer === (runtimeTarget === 'server')))
  }
  await ensureCurrentUserFeatureActive('zalo')
  const capabilities = loadCurrentUserZaloAccountCapabilities()
  if (
    (runtimeTarget === 'server' && !capabilities.server) ||
    (runtimeTarget === 'desktop' && !capabilities.qr) ||
    (runtimeTarget === undefined && !capabilities.qr && !capabilities.server)
  ) return []
  const u = requireCurrentUser()
  let query = client()
    .from('auto_accounts')
    .select(ACCOUNT_WITH_ZALO_SESSION_SELECT())
    .eq('staff_id', u.staffId)
    .eq('is_delete', false)
    .eq('flatform_type', 'zalo')
    .eq('is_zalo_show_web', false)
    .not('zalo_session', 'is', null)
  if (runtimeTarget) query = query.eq('is_zalo_server', runtimeTarget === 'server')
  const { data, error } = await query
    .order('created_at', { ascending: false })

  if (error) throw new Error(`Failed to list Zalo accounts with session: ${error.message}`)
  return (data || [])
    .map(row => ({
      account: rememberAccountLogSnapshot(mapAccountFromDB(toDbRow(row))),
      session: normalizeZaloSession((row as any).zalo_session)
    }))
    .filter(entry => (
      !!entry.session &&
      (runtimeTarget === undefined || entry.account.isZaloServer === (runtimeTarget === 'server')) &&
      canUseZaloAccountWithCapabilities(entry.account, capabilities)
    ))
}

/** Discovery reads metadata only; credentials are loaded after the runtime claim. */
export async function listPendingZaloServerSessions(): Promise<PendingZaloServerSession[]> {
  const u = requireCurrentUser()
  if (u.isChatSync || !loadCurrentUserZaloAccountCapabilities().server) return []
  await ensureCurrentUserFeatureActive('zalo')
  const items: PendingZaloServerSession[] = []
  const pageSize = 1000
  let afterId = 0
  while (true) {
    const { data, error } = await client()
      .from('auto_accounts')
      .select('id, zalo_session_updated_at')
      .eq('staff_id', u.staffId)
      .eq('organization_id', u.organizationId)
      .eq('is_delete', false)
      .eq('is_active', true)
      .eq('flatform_type', 'zalo')
      .eq('is_zalo_show_web', false)
      .eq('is_zalo_server', true)
      .not('zalo_session', 'is', null)
      .is('zalo_session_last_verified_at', null)
      .gt('id', afterId)
      .order('id', { ascending: true })
      .limit(pageSize)
    if (error) throw new Error('Failed to discover unverified Zalo Server sessions')
    for (const row of data || []) {
      const accountId = Number(row.id)
      if (!Number.isSafeInteger(accountId) || accountId <= afterId) {
        throw new Error('Invalid account ID in Zalo Server session discovery')
      }
      items.push({ accountId, sessionUpdatedAt: row.zalo_session_updated_at ?? null })
      afterId = accountId
    }
    if (!data || data.length < pageSize) return items
  }
}

export async function listAccounts(): Promise<AutoAccount[]> {
  const u = requireCurrentUser()
  const entitlements = await loadCurrentUserEffectiveEntitlements()
  const zaloAccountCapabilities = loadCurrentUserZaloAccountCapabilities()
  const query = client()
    .from('auto_accounts')
    .select(accountSelect())
    .eq('staff_id', u.staffId)
    .eq('is_delete', false)
    .order('created_at', { ascending: false })
  if (u.appAccess?.separateAccess) query.eq('is_aka_agent_enabled', true)
  const { data, error } = await query

  if (error) throw new Error(`Failed to list accounts: ${error.message}`)
  const accounts = (data || [])
    .map(row => rememberAccountLogSnapshot(mapAccountFromDB(toDbRow(row))))
    .filter(account => canUseAccountWithEntitlementsAndCapabilities(
      account,
      entitlements,
      zaloAccountCapabilities
    ))

  if (accounts.length === 0) return accounts

  const { data: disabledActionRows, error: disabledActionError } = await client()
    .from('auto_account_action_status')
    .select('account_id, date_enable')
    .in('account_id', accounts.map(account => account.id))
    .eq('is_disable', true)

  if (disabledActionError) {
    throw new Error(`Failed to list restricted account actions: ${disabledActionError.message}`)
  }

  const nowMs = Date.now()
  const restrictedAccountIds = new Set<number>()
  for (const row of disabledActionRows || []) {
    const dateEnable = row.date_enable as string | null
    const dateEnableMs = dateEnable ? Date.parse(dateEnable) : Number.NaN
    if (!dateEnable || !Number.isFinite(dateEnableMs) || dateEnableMs > nowMs) {
      restrictedAccountIds.add(Number(row.account_id))
    }
  }

  return accounts.map(account => ({
    ...account,
    hasDisabledActions: restrictedAccountIds.has(account.id)
  }))
}

/** Main only: seal the QR origin against the existing runtime claim. */
export async function updateLocalQrOperation(id: number, operationId: string, action: 'begin' | 'bind' | 'cancel', claimToken?: string): Promise<void> {
  const user = requireCurrentUser()
  if (!user.appAccess?.separateAccess) return
  const { error } = await client().rpc('aka_agent_app_access_qr_operation', {
    p_owner: user.staffId, p_account: id, p_operation: operationId, p_action: action,
    p_data: claimToken ? { claimToken } : {}
  }).abortSignal(AbortSignal.timeout(15_000))
  if (error) throw new Error('Thao tác QR đã hết hiệu lực hoặc quyền sử dụng đã thay đổi.')
}

/** Main-process reader only. Never expose the session-bearing result through IPC. */
async function readZaloRuntimeRows(ids: number[] | null, sessions: boolean): Promise<ReturnType<typeof toDbRow>[]> {
  const u = requireCurrentUser()
  const { data, error } = await client().rpc('aka_agent_app_access_runtime_accounts', {
    p_staff: u.staffId, p_ids: ids, p_sessions: sessions
  }).abortSignal(AbortSignal.timeout(65_000))
  if (error || !Array.isArray(data)) throw new Error('Không thể đọc tài khoản runtime.')
  return data.map(toDbRow)
}

export async function listLocalChatRuntimeAccounts(): Promise<AutoAccount[]> {
  if (!requireCurrentUser().appAccess?.separateAccess) return listAccounts()
  return (await readZaloRuntimeRows(null, false)).map(mapAccountFromDB)
    .filter(account => !account.isZaloShowWeb && !account.isZaloServer && account.appAccess?.akachatAllowed)
}

/** Never use this reader for campaign selection; Chat and cleanup retain the runtime. */
export async function getAccountForZaloRuntime(id: number): Promise<AutoAccount | null> {
  if (!requireCurrentUser().appAccess?.separateAccess) return getAccount(id)
  const row = (await readZaloRuntimeRows([id], false))[0]
  return row ? mapAccountFromDB(row) : null
}

export async function createAccount(account: Partial<AutoAccount>): Promise<AutoAccount> {
  const u = requireCurrentUser()
  const flatformType = account.flatformType || 'facebook'
  const isZaloShowWeb = flatformType === 'zalo' && account.isZaloShowWeb === true
  const isZaloServer = flatformType === 'zalo' && account.isZaloServer === true
  if (flatformType !== 'zalo' && (account.isZaloShowWeb === true || account.isZaloServer === true)) {
    throw new Error('Chỉ tài khoản Zalo mới được chọn loại runtime Zalo.')
  }
  if (isZaloShowWeb && isZaloServer) {
    throw new Error('Tài khoản Zalo Web không thể đồng thời chạy trên server.')
  }
  // V738: tài khoản Website theo trang BĐS (đăng tin); trống = tài khoản Website chung (quét data).
  const webSite = flatformType === 'web' && account.webSite ? account.webSite : null
  if (webSite) {
    if (!isListingSite(webSite)) throw new Error('Trang của tài khoản không hợp lệ.')
    if (!isListingPostDbReady() || u.webPostEnabled !== true) throw new Error('Tính năng này chưa được kích hoạt hoặc đã hết hạn.')
  } else if (flatformType === 'web' && u.webScanEnabled !== true) {
    throw new Error('Tính năng này chưa được kích hoạt hoặc đã hết hạn.')
  } else if (flatformType === 'tiktok' && u.tiktokEnabled !== true) {
    // V758: tài khoản TikTok tạo ra "chưa đăng nhập"; khách đăng nhập trong tab Trình duyệt, tab chuyển trang thì app kiểm cookie phiên.
    throw new Error('Tính năng này chưa được kích hoạt hoặc đã hết hạn.')
  }
  await ensureCurrentUserCanUseAccountPlatform(flatformType)
  if (flatformType === 'zalo') await ensureCurrentUserCanUseZaloAccountType(isZaloShowWeb, isZaloServer)
  await ensureAccountQuotaAvailable(u.staffId, flatformType)
  const accountGroupId = await accountGroupRepo.validateAccountGroupForAccount(account.accountGroupId, flatformType)
  const proxyId = await proxyRepo.validateProxyForAccount(account.proxyId)
  const payload = {
    name: account.name,
    flatform_type: flatformType,
    is_zalo_show_web: isZaloShowWeb,
    is_zalo_server: isZaloServer,
    // V618: tài khoản Website chung (quét data) không có đăng nhập, luôn sẵn sàng. Tài khoản theo trang BĐS (V738) tạo ra "chưa đăng nhập" vì
    // trình duyệt của tài khoản mới còn trống: khách đăng nhập trong tab Trình duyệt rồi bấm "Kiểm tra đăng nhập", hoặc bộ kiểm đăng nhập
    // (websiteLoginWatcher, 5 phút một lần với tài khoản chưa đăng nhập) tự nâng lên. Trước đây ghi "đã đăng nhập" nên sai mấy phút đầu.
    login_status: flatformType === 'web'
      ? (webSite ? 'ch\u01b0a \u0111\u0103ng nh\u1eadp' : '\u0111\u00e3 \u0111\u0103ng nh\u1eadp')
      : account.loginStatus || 'ch\u01b0a \u0111\u0103ng nh\u1eadp',
    status: account.status || 'ch\u1edd x\u1eed l\u00fd',
    is_active: account.isActive ?? true,
    rate_limit_minutes: normalizeRateLimitMinutes(account.rateLimitMinutes),
    account_group_id: accountGroupId,
    proxy_id: proxyId,
    staff_id: u.staffId,
    organization_id: u.organizationId,
    ...(webSite ? { web_site: webSite } : {})
  }

  const { data, error } = await client()
    .from('auto_accounts')
    .insert(payload)
    .select(accountSelect())
    .single()

  if (error) throw accountProxyScopeError(error.message) ?? new Error(`Failed to create account: ${error.message}`)
  return mapAccountFromDB(toDbRow(data))
}

export interface UpdateAccountOptions {
  zaloTypeChangePreviousStatus?: 'chờ xử lý' | 'tạm dừng'
  zaloTypeChangeClaimToken?: string
}

export async function updateAccount(
  id: number,
  updates: Partial<AutoAccount>,
  options: UpdateAccountOptions = {}
): Promise<AutoAccount> {
  const u = requireCurrentUser()
  const payload: any = { updated_at: new Date().toISOString() }
  const current = await getAccount(id)
  if (!current) throw new Error('Không tìm thấy tài khoản')
  const targetFlatformType = updates.flatformType ?? current.flatformType
  if (
    targetFlatformType !== current.flatformType &&
    (targetFlatformType === 'zalo' || current.flatformType === 'zalo')
  ) {
    throw new Error('Không hỗ trợ đổi trực tiếp tài khoản Zalo sang nền tảng khác.')
  }
  if (targetFlatformType !== 'zalo' && (updates.isZaloShowWeb === true || updates.isZaloServer === true)) {
    throw new Error('Chỉ tài khoản Zalo mới được chọn loại runtime Zalo.')
  }
  const targetIsZaloShowWeb = targetFlatformType === 'zalo'
    ? (updates.isZaloShowWeb ?? (current.flatformType === 'zalo' && current.isZaloShowWeb))
    : false
  const targetIsZaloServer = targetFlatformType === 'zalo'
    ? (updates.isZaloServer ?? (current.flatformType === 'zalo' && current.isZaloServer))
    : false
  if (targetIsZaloShowWeb && targetIsZaloServer) {
    throw new Error('Tài khoản Zalo Web không thể đồng thời chạy trên server.')
  }
  await ensureCurrentUserCanUseAccountPlatform(targetFlatformType)
  await ensureCurrentUserCanUseAccountPlatform(current.flatformType)
  if (current.flatformType === 'zalo') {
    await ensureCurrentUserCanUseZaloAccountType(current.isZaloShowWeb, current.isZaloServer)
  }
  if (targetFlatformType === 'zalo') {
    await ensureCurrentUserCanUseZaloAccountType(targetIsZaloShowWeb, targetIsZaloServer)
  }
  if (updates.flatformType !== undefined && targetFlatformType !== current.flatformType) {
    await ensureAccountQuotaAvailable(u.staffId, targetFlatformType)
  }
  if (updates.name !== undefined) payload.name = updates.name
  if (updates.flatformType !== undefined) payload.flatform_type = updates.flatformType
  if (updates.isZaloShowWeb !== undefined || updates.flatformType !== undefined) {
    payload.is_zalo_show_web = targetIsZaloShowWeb
  }
  if (updates.isZaloServer !== undefined || updates.flatformType !== undefined) {
    payload.is_zalo_server = targetIsZaloServer
  }
  if (updates.loginStatus !== undefined) payload.login_status = updates.loginStatus
  if (updates.status !== undefined) payload.status = updates.status
  if (updates.isActive !== undefined) payload.is_active = updates.isActive
  if (updates.rateLimitMinutes !== undefined) payload.rate_limit_minutes = normalizeRateLimitMinutes(updates.rateLimitMinutes)
  if (updates.accountGroupId !== undefined) {
    payload.account_group_id = await accountGroupRepo.validateAccountGroupForAccount(
      updates.accountGroupId,
      targetFlatformType || 'facebook'
    )
  } else if (updates.flatformType !== undefined) {
    payload.account_group_id = null
  }
  if (updates.proxyId !== undefined) {
    const proxyId = await proxyRepo.validateProxyForAccount(updates.proxyId)
    payload.proxy_id = proxyId
  }

  const changesZaloRuntimeType = (
    current.flatformType === 'zalo' &&
    targetFlatformType === 'zalo' &&
    (
      targetIsZaloShowWeb !== current.isZaloShowWeb ||
      targetIsZaloServer !== current.isZaloServer
    )
  )
  const crossesZaloWebBoundary = changesZaloRuntimeType && (
    targetIsZaloShowWeb !== current.isZaloShowWeb
  )
  const switchesFromServerToQrLocal = changesZaloRuntimeType && (
    current.isZaloServer &&
    !targetIsZaloServer &&
    !targetIsZaloShowWeb
  )
  if (changesZaloRuntimeType) {
    const claimedPreviousStatus = options.zaloTypeChangePreviousStatus
    if (!claimedPreviousStatus || !options.zaloTypeChangeClaimToken) {
      throw new Error('Thiếu quyền giữ chỗ khi đổi loại tài khoản Zalo. Vui lòng thử lại.')
    }
    if (current.status !== 'đang chạy') {
      throw new Error('Quyền giữ chỗ tài khoản Zalo đã hết hiệu lực. Vui lòng thử lại.')
    }
    // Keep the tokenized claim in `đang chạy` across the subtype CAS. The
    // token-aware release RPC restores the exact previous status and clears
    // the token after the flags have changed. Restoring status here would
    // leave a stale ownership token that a later retry could mistake for a
    // live claim.
    delete payload.status
    if (crossesZaloWebBoundary) {
      Object.assign(payload, {
        zalo_account_id: null,
        zalo_session: null,
        zalo_session_updated_at: null,
        zalo_session_last_verified_at: null,
        zalo_session_last_error: null,
        login_status: 'chưa đăng nhập'
      })
    } else if (switchesFromServerToQrLocal) {
      Object.assign(payload, {
        zalo_session: null,
        zalo_session_updated_at: null,
        zalo_session_last_verified_at: null,
        zalo_session_last_error: null,
        login_status: 'chưa đăng nhập'
      })
    }
  }

  let updateQuery = client()
    .from('auto_accounts')
    .update(payload)
    .eq('id', id)
    .eq('staff_id', u.staffId)
  if (changesZaloRuntimeType) {
    updateQuery = updateQuery
      .eq('flatform_type', 'zalo')
      .eq('is_zalo_show_web', current.isZaloShowWeb)
      .eq('is_zalo_server', current.isZaloServer)
      .eq('status', 'đang chạy')
      .eq('runtime_operation_claim_token', options.zaloTypeChangeClaimToken!)
  }
  const { data, error } = await updateQuery
    .select(accountSelect())
    .maybeSingle()

  if (error) throw accountProxyScopeError(error.message) ?? new Error(`Failed to update account: ${error.message}`)
  if (!data) {
    throw new Error(changesZaloRuntimeType
      ? 'Tài khoản Zalo đã bắt đầu chạy hoặc loại tài khoản đã thay đổi. Vui lòng thử lại.'
      : 'Không tìm thấy tài khoản')
  }
  return recordAccountState(mapAccountFromDB(toDbRow(data)), current)
}

export async function setZaloServerAccountStatus(
  accountId: number,
  status: ZaloServerAccountControlStatus
): Promise<ZaloServerAccountStatusResult> {
  const normalizedAccountId = Math.floor(Number(accountId))
  if (!Number.isSafeInteger(normalizedAccountId) || normalizedAccountId <= 0) {
    throw new Error('Account ID must be a positive integer for Zalo Server control')
  }
  if (status !== 'chờ xử lý' && status !== 'tạm dừng') {
    throw new Error('Zalo Server account status must be pending or paused')
  }

  const u = requireCurrentUser()
  const { data, error } = await client().rpc('aka_agent_set_zalo_server_account_status', {
    p_account_id: normalizedAccountId,
    p_staff_id: u.staffId,
    p_status: status
  })
  if (error) {
    throw new Error(
      `Failed to update Zalo Server account status atomically: ${error.message}. ` +
      'Ensure migration v172 is applied; no non-atomic fallback was attempted.'
    )
  }

  const row = (Array.isArray(data) ? data[0] : data) as Record<string, unknown> | null
  if (!row) throw new Error('Zalo Server account control returned no result')
  if (row.ok === true && row.reason === 'updated') {
    recordAccountLog({ accountId: normalizedAccountId, accountStatus: row.account_status == null ? null : String(row.account_status),
      eventType: status === 'tạm dừng' ? 'account_pause_requested' : 'account_resume_requested',
      message: status === 'tạm dừng' ? 'Đã nhận yêu cầu tạm dừng tài khoản (dừng mềm).' : 'Đã nhận yêu cầu tiếp tục tài khoản.' })
  }
  return {
    ok: row.ok === true,
    reason: String(row.reason || 'invalid_transition'),
    accountId: Number(row.account_id || normalizedAccountId),
    accountStatus: row.account_status == null ? null : String(row.account_status),
    campaignStatus: row.campaign_status == null ? null : String(row.campaign_status)
  }
}

/** Preserve a newer client pause/resume while the server settles a claimed run. */
export async function updateClaimedZaloServerAccount(
  id: number,
  updates: Partial<AutoAccount>
): Promise<AutoAccount> {
  const u = requireCurrentUser()
  const payload: Record<string, unknown> = { updated_at: new Date().toISOString() }
  if (updates.status !== undefined) payload.status = updates.status
  if (updates.loginStatus !== undefined) payload.login_status = updates.loginStatus
  if (updates.isActive !== undefined) payload.is_active = updates.isActive

  const { data, error } = await client()
    .from('auto_accounts')
    .update(payload)
    .eq('id', id)
    .eq('staff_id', u.staffId)
    .eq('flatform_type', 'zalo')
    .eq('is_zalo_show_web', false)
    .eq('is_zalo_server', true)
    .eq('status', 'đang chạy')
    .select(accountSelect())
    .maybeSingle()

  if (error) throw new Error(`Failed to update claimed Zalo Server account: ${error.message}`)
  if (data) return recordAccountState(mapAccountFromDB(toDbRow(data)))

  const current = await getAccount(id)
  if (!current) throw new Error('Không tìm thấy tài khoản Zalo Server sau xung đột trạng thái')
  return current
}

export async function clearAccountMobileDevice(id: number): Promise<AutoAccount> {
  const u = requireCurrentUser()
  const current = await getAccount(id)
  if (!current) throw new Error('Không tìm thấy tài khoản')
  await ensureCurrentUserCanUseAccountPlatform(current.flatformType)
  if (current.flatformType !== 'sms') {
    throw new Error('Chỉ tài khoản SMS mới có thể đổi điện thoại mobile.')
  }

  const { data, error } = await client()
    .from('auto_accounts')
    .update({
      mobile_device_id: null,
      mobile_device_info: {},
      mobile_device_registered_at: null,
      mobile_device_last_seen_at: null,
      updated_at: new Date().toISOString()
    })
    .eq('id', id)
    .eq('staff_id', u.staffId)
    .eq('flatform_type', 'sms')
    .eq('is_delete', false)
    .select(accountSelect())
    .single()

  if (error) throw new Error(`Failed to clear account mobile device: ${error.message}`)
  return mapAccountFromDB(toDbRow(data))
}

export async function upsertZaloAccount(input: ZaloAccountUpsertInput): Promise<ZaloAccount> {
  if (!requireCurrentUser().appAccess?.separateAccess) await ensureCurrentUserFeatureActive('zalo')
  const zaloUid = String(input.zaloUid || '').trim()
  if (!zaloUid) throw new Error('Thiếu Zalo UID')

  const payload = {
    zalo_uid: zaloUid,
    display_name: normalizeNullableString(input.displayName),
    phone: normalizeNullableString(input.phone),
    avatar_url: normalizeNullableString(input.avatarUrl),
    metadata: input.metadata || {},
    last_seen_at: new Date().toISOString(),
    updated_at: new Date().toISOString()
  }

  const { data, error } = await client()
    .from('zalo_accounts')
    .upsert(payload, { onConflict: 'zalo_uid' })
    .select()
    .single()

  if (error) throw new Error(`Failed to upsert Zalo account: ${error.message}`)
  return mapZaloAccountFromDB(toDbRow(data))
}

async function requireCompatibleZaloAccount(
  id: number,
  expectedShowWeb?: boolean,
  expectedServer?: boolean
): Promise<AutoAccount> {
  let account = requireCurrentUser().appAccess?.separateAccess && expectedShowWeb !== true ? await getAccountForZaloRuntime(id) : await getAccount(id)
  if (!account && expectedShowWeb === undefined) account = await getAccount(id)
  if (!account || account.flatformType !== 'zalo') {
    throw new Error('Không tìm thấy tài khoản Zalo phù hợp với gói hiện tại.')
  }
  if (expectedShowWeb !== undefined && account.isZaloShowWeb !== expectedShowWeb) {
    throw new Error(expectedShowWeb
      ? 'Tài khoản này không phải Zalo (trình duyệt).'
      : 'Tài khoản này không phải Zalo (mã QR).')
  }
  if (expectedServer !== undefined && account.isZaloServer !== expectedServer) {
    throw new Error(expectedServer
      ? 'Tài khoản này không phải Zalo chạy trên server.'
      : 'Tài khoản này không phải Zalo chạy trên máy này.')
  }
  return account
}

export async function updateAccountZaloSession(
  id: number,
  input: {
    zaloAccountId: number
    session: ZaloSessionCredentials
    verified?: boolean
    clearError?: boolean
    expectedServerSessionUpdatedAt?: string | null
    qrOperationId?: string
    claimToken?: string
  }
): Promise<AutoAccount> {
  if (!requireCurrentUser().appAccess?.separateAccess) await ensureCurrentUserFeatureActive('zalo')
  const account = await requireCompatibleZaloAccount(id, false)
  if (requireCurrentUser().appAccess?.separateAccess && !account.isZaloServer) {
    if (input.expectedServerSessionUpdatedAt !== undefined) throw new Error('Tài khoản này không phải Zalo chạy trên server.')
    const row = await localRuntimeSession(id, 'commit', input)
    if (!row) throw new Error('Không tìm thấy tài khoản Zalo.')
    return recordAccountState(mapAccountFromDB(toDbRow(row)), account)
  }
  if (!requireCurrentUser().appAccess?.separateAccess) await ensureCurrentUserCanUseZaloAccountType(false, account.isZaloServer)
  const u = requireCurrentUser()
  const now = new Date().toISOString()
  const payload = {
    zalo_account_id: input.zaloAccountId,
    zalo_session: input.session,
    zalo_session_updated_at: now,
    zalo_session_last_verified_at: input.verified ? now : null,
    zalo_session_last_error: input.clearError === false ? undefined : null,
    login_status: input.verified ? 'đã đăng nhập' : undefined,
    updated_at: now
  }

  let query = client()
    .from('auto_accounts')
    .update(removeUndefined(payload))
    .eq('id', id)
    .eq('staff_id', u.staffId)
    .eq('flatform_type', 'zalo')
    .eq('is_zalo_show_web', false)
    .eq('is_delete', false)
  if (input.expectedServerSessionUpdatedAt !== undefined) {
    query = query
      .eq('is_zalo_server', true)
      .eq('is_active', true)
      .not('zalo_session', 'is', null)
      .is('zalo_session_last_verified_at', null)
    query = input.expectedServerSessionUpdatedAt === null
      ? query.is('zalo_session_updated_at', null)
      : query.eq('zalo_session_updated_at', input.expectedServerSessionUpdatedAt)
  }
  const { data, error } = await query
    .select(accountSelect())
    .single()

  if (error) throw new Error(`Failed to update account Zalo session: ${error.message}`)
  return recordAccountState(mapAccountFromDB(toDbRow(data)), account)
}

export async function markAccountZaloSessionCheck(
  id: number,
  result: { ok: boolean; error?: string | null },
  expectedShowWeb: boolean
): Promise<AutoAccount> {
  if (expectedShowWeb || !requireCurrentUser().appAccess?.separateAccess) await ensureCurrentUserFeatureActive('zalo')
  const previous = await requireCompatibleZaloAccount(id, expectedShowWeb)
  if (requireCurrentUser().appAccess?.separateAccess && !previous.isZaloServer && !expectedShowWeb) {
    const row = await localRuntimeSession(id, 'mark', { ...result, error: normalizeNullableString(result.error) })
    if (!row) throw new Error('Không tìm thấy tài khoản Zalo.')
    return recordAccountState(mapAccountFromDB(toDbRow(row)), previous, result.ok ? null : result.error)
  }
  const u = requireCurrentUser()
  const now = new Date().toISOString()
  const payload = {
    login_status: result.ok ? 'đã đăng nhập' : 'chưa đăng nhập',
    zalo_session_last_verified_at: result.ok ? now : undefined,
    zalo_session_last_error: result.ok ? null : normalizeNullableString(result.error),
    updated_at: now
  }

  const { data, error } = await client()
    .from('auto_accounts')
    .update(removeUndefined(payload))
    .eq('id', id)
    .eq('staff_id', u.staffId)
    .eq('flatform_type', 'zalo')
    .eq('is_zalo_show_web', expectedShowWeb)
    .eq('is_delete', false)
    .select(accountSelect())
    .single()

  if (error) throw new Error(`Failed to mark account Zalo session check: ${error.message}`)
  return recordAccountState(mapAccountFromDB(toDbRow(data)), previous, result.ok ? null : result.error)
}

/**
 * Persist only public identity/login metadata for Zalo Web. Chromium keeps the
 * actual cookie in persist:account_<id>; raw Web session data never enters DB.
 */
export async function updateAccountZaloWebSession(
  id: number,
  input: {
    zaloAccountId: number
    verified: boolean
    error?: string | null
  }
): Promise<AutoAccount> {
  await ensureCurrentUserCanUseZaloAccountType(true)
  const previous = await requireCompatibleZaloAccount(id, true)
  const u = requireCurrentUser()
  const now = new Date().toISOString()
  const { data, error } = await client()
    .from('auto_accounts')
    .update({
      zalo_account_id: input.zaloAccountId,
      zalo_session: null,
      zalo_session_updated_at: null,
      zalo_session_last_verified_at: input.verified ? now : null,
      zalo_session_last_error: input.verified ? null : normalizeNullableString(input.error),
      login_status: input.verified ? 'đã đăng nhập' : 'chưa đăng nhập',
      updated_at: now
    })
    .eq('id', id)
    .eq('staff_id', u.staffId)
    .eq('flatform_type', 'zalo')
    .eq('is_zalo_show_web', true)
    .eq('is_delete', false)
    .select(accountSelect())
    .single()

  if (error) throw new Error(`Failed to update account Zalo Web session: ${error.message}`)
  return recordAccountState(mapAccountFromDB(toDbRow(data)), previous, input.error)
}

export async function clearAccountZaloSession(id: number): Promise<AutoAccount> {
  if (!requireCurrentUser().appAccess?.separateAccess) await ensureCurrentUserFeatureActive('zalo')
  const previous = await requireCompatibleZaloAccount(id)
  if (requireCurrentUser().appAccess?.separateAccess && !previous.isZaloServer && !previous.isZaloShowWeb) {
    const row = await localRuntimeSession(id, 'clear')
    if (!row) throw new Error('Không tìm thấy tài khoản Zalo.')
    return recordAccountState(mapAccountFromDB(toDbRow(row)), previous)
  }
  const u = requireCurrentUser()
  const { data, error } = await client()
    .from('auto_accounts')
    .update({
      zalo_session: null,
      zalo_session_updated_at: null,
      zalo_session_last_verified_at: null,
      zalo_session_last_error: null,
      login_status: 'chưa đăng nhập',
      updated_at: new Date().toISOString()
    })
    .eq('id', id)
    .eq('staff_id', u.staffId)
    .select(accountSelect())
    .single()

  if (error) throw new Error(`Failed to clear account Zalo session: ${error.message}`)
  return recordAccountState(mapAccountFromDB(toDbRow(data)), previous)
}

export async function clearInvalidLocalZaloSession(
  id: number,
  expectedSessionUpdatedAt: string | null,
  verificationError: string
): Promise<AutoAccount | null> {
  if (!requireCurrentUser().appAccess?.separateAccess) await ensureCurrentUserFeatureActive('zalo')
  const previous = await requireCompatibleZaloAccount(id, false, false)
  if (requireCurrentUser().appAccess?.separateAccess) {
    const row = await localRuntimeSession(id, 'clear_invalid', { expectedSessionUpdatedAt, error: normalizeNullableString(verificationError) })
    return row ? recordAccountState(mapAccountFromDB(toDbRow(row)), previous, verificationError) : null
  }
  const u = requireCurrentUser()
  const update = client()
    .from('auto_accounts')
    .update({
      zalo_session: null,
      zalo_session_updated_at: null,
      zalo_session_last_verified_at: null,
      zalo_session_last_error: normalizeNullableString(verificationError),
      login_status: 'chưa đăng nhập',
      updated_at: new Date().toISOString()
    })
    .eq('id', id)
    .eq('staff_id', u.staffId)
    .eq('flatform_type', 'zalo')
    .eq('is_zalo_server', false)
    .eq('is_zalo_show_web', false)
    .eq('is_delete', false)
    .not('zalo_session', 'is', null)
  const matchedSession = expectedSessionUpdatedAt
    ? update.eq('zalo_session_updated_at', expectedSessionUpdatedAt)
    : update.is('zalo_session_updated_at', null)
  const { data, error } = await matchedSession
    .select(accountSelect())
    .maybeSingle()

  if (error) throw new Error(`Failed to clear invalid local Zalo session: ${error.message}`)
  return data ? recordAccountState(mapAccountFromDB(toDbRow(data)), previous, verificationError) : null
}

export async function getAccountEmailSession(id: number): Promise<AccountEmailSession | null> {
  await ensureCurrentUserEmailFeatureActive()
  const u = requireCurrentUser()
  const { data, error } = await client()
    .from('auto_accounts')
    .select(ACCOUNT_WITH_EMAIL_SESSION_SELECT())
    .eq('id', id)
    .eq('staff_id', u.staffId)
    .eq('is_delete', false)
    .maybeSingle()

  if (error) throw new Error(`Failed to get account email session: ${error.message}`)
  if (!data) return null
  return {
    account: rememberAccountLogSnapshot(mapAccountFromDB(toDbRow(data))),
    session: normalizeEmailSession((data as any).email_session)
  }
}

export async function updateAccountEmailSession(
  id: number,
  input: {
    session: EmailAccountConfig
    verified?: boolean
    clearError?: boolean
  }
): Promise<AutoAccount> {
  await ensureCurrentUserEmailFeatureActive()
  const u = requireCurrentUser()
  const now = new Date().toISOString()
  const payload = {
    email_session: input.session,
    email_session_updated_at: now,
    email_session_last_verified_at: input.verified ? now : null,
    email_session_last_error: input.clearError === false ? undefined : null,
    login_status: input.verified ? 'đã đăng nhập' : undefined,
    updated_at: now
  }

  const { data, error } = await client()
    .from('auto_accounts')
    .update(removeUndefined(payload))
    .eq('id', id)
    .eq('staff_id', u.staffId)
    .select(accountSelect())
    .single()

  if (error) throw new Error(`Failed to update account email session: ${error.message}`)
  return recordAccountState(mapAccountFromDB(toDbRow(data)), undefined)
}

export async function markAccountEmailSessionCheck(
  id: number,
  result: { ok: boolean; error?: string | null }
): Promise<AutoAccount> {
  await ensureCurrentUserEmailFeatureActive()
  const u = requireCurrentUser()
  const now = new Date().toISOString()
  const payload = {
    login_status: result.ok ? 'đã đăng nhập' : 'chưa đăng nhập',
    email_session_last_verified_at: result.ok ? now : undefined,
    email_session_last_error: result.ok ? null : normalizeNullableString(result.error),
    updated_at: now
  }

  const { data, error } = await client()
    .from('auto_accounts')
    .update(removeUndefined(payload))
    .eq('id', id)
    .eq('staff_id', u.staffId)
    .select(accountSelect())
    .single()

  if (error) throw new Error(`Failed to mark account email session check: ${error.message}`)
  return recordAccountState(mapAccountFromDB(toDbRow(data)), undefined, result.ok ? null : result.error)
}

export async function clearAccountEmailSession(id: number): Promise<AutoAccount> {
  await ensureCurrentUserEmailFeatureActive()
  const u = requireCurrentUser()
  const { data, error } = await client()
    .from('auto_accounts')
    .update({
      email_session: null,
      email_session_updated_at: null,
      email_session_last_verified_at: null,
      email_session_last_error: null,
      login_status: 'chưa đăng nhập',
      updated_at: new Date().toISOString()
    })
    .eq('id', id)
    .eq('staff_id', u.staffId)
    .select(accountSelect())
    .single()

  if (error) throw new Error(`Failed to clear account email session: ${error.message}`)
  return recordAccountState(mapAccountFromDB(toDbRow(data)), undefined)
}

export async function deleteAccount(id: number): Promise<void> {
  const u = requireCurrentUser()
  const { error } = await client()
    .from('auto_accounts')
    .update({ is_delete: true, updated_at: new Date().toISOString() })
    .eq('id', id)
    .eq('staff_id', u.staffId)

  if (error) throw new Error(`Failed to delete account: ${error.message}`)
}

export async function getEligibleAccounts(): Promise<AutoAccount[]> {
  const u = requireCurrentUser()
  const entitlements = await loadCurrentUserEffectiveEntitlements()
  const zaloAccountCapabilities = loadCurrentUserZaloAccountCapabilities()
  const { data, error } = await client()
    .from('auto_accounts')
    .select(accountSelect())
    .eq('staff_id', u.staffId)
    .eq('is_active', true)
    .eq('is_delete', false)

  if (error) throw new Error(`Failed to get eligible accounts: ${error.message}`)
  return (data || [])
    .map(row => rememberAccountLogSnapshot(mapAccountFromDB(toDbRow(row))))
    .filter(account => canUseAccountWithEntitlementsAndCapabilities(
      account,
      entitlements,
      zaloAccountCapabilities
    ))
}

export async function resetRunningAccountStatuses(staffId: number): Promise<void> {
  const { error } = await client()
    .from('auto_accounts')
    .update({ status: 'ch\u1edd x\u1eed l\u00fd' })
    .eq('staff_id', staffId)
    .neq('flatform_type', 'sms')
    .eq('status', '\u0111ang ch\u1ea1y')

  if (error) console.error('Failed to reset account statuses:', error.message)
}

export interface ServerZaloRecoveryResult {
  staffId: number
  accountsReset: number
  campaignsReset: number
  campaignInputsCompleted: number
  campaignInputDataCompleted: number
}

export interface ServerZaloRecoveryOptions {
  expectedModeRevision?: string | null
  requireServerMode?: boolean
}

export interface DesktopRecoveryResult {
  staffId: number
  excludeZalo: boolean
  zaloUncertainNoRetry: boolean
  accountsReset: number
  campaignsReset: number
  campaignNotesReset: number
  campaignInputsReset: number
  campaignInputDataReset: number
}

export type ZaloAccountRuntimeTarget = 'desktop' | 'server'
export type AccountRuntimePreviousStatus = 'chờ xử lý' | 'tạm dừng'

export type ZaloAccountRuntimeOperationClaim = AccountOperationClaimResult
export type ZaloAccountTypeChangeClaim = AccountOperationClaimResult
export type NonZaloAccountRuntimeOperationClaim = AccountOperationClaimResult

export interface StaffZaloRunningState {
  staffId: number
  hasRunningState: boolean
  accountsRunning: number
  campaignsRunning: number
  campaignInputsRunning: number
  campaignInputDataRunning: number
}

function normalizeRecoveryCount(value: unknown): number {
  const parsed = Math.floor(Number(value))
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : 0
}

function normalizeRecoveryStaffId(staffId: number): number {
  const normalizedStaffId = Number(staffId)
  if (!Number.isSafeInteger(normalizedStaffId) || normalizedStaffId <= 0) {
    throw new Error('Staff ID must be a positive integer for runtime recovery')
  }
  return normalizedStaffId
}

function normalizeRuntimeAccountId(accountId: number, operation: string): number {
  const normalizedAccountId = Math.floor(Number(accountId))
  if (!Number.isSafeInteger(normalizedAccountId) || normalizedAccountId <= 0) {
    throw new Error(`Account ID must be a positive integer for ${operation}`)
  }
  return normalizedAccountId
}

function normalizeNonZaloRuntimePlatform(flatformType: string): string {
  const normalizedFlatformType = String(flatformType || '').trim().toLowerCase()
  if (normalizedFlatformType !== 'facebook' && normalizedFlatformType !== 'email') {
    throw new Error('Non-Zalo runtime platform must be Facebook or Email')
  }
  return normalizedFlatformType
}

function assertRuntimePreviousStatus(
  previousStatus: string
): asserts previousStatus is AccountRuntimePreviousStatus {
  if (previousStatus !== 'chờ xử lý' && previousStatus !== 'tạm dừng') {
    throw new Error('Previous account status is invalid')
  }
}

/** Claims and cleanup share one immutable token, including after a lost response. */
async function claimAccountOperation(
  accountId: number,
  platform: AccountOperationContext['platform'],
  runtimeTarget: ZaloAccountRuntimeTarget,
  requiresLogin: boolean,
  operationName: string,
  previousStatus?: AccountRuntimePreviousStatus,
  operationKind: 'operation' | 'type_change' = 'operation',
  retrySignal?: AbortSignal,
  facebookClaimGeneration?: number
): Promise<AccountOperationClaimResult> {
  const id = normalizeRuntimeAccountId(accountId, 'account operation')
  if (runtimeTarget !== 'desktop' && runtimeTarget !== 'server') throw new Error('Invalid account runtime target')
  const u = requireCurrentUser()
  const rejected = (reason: string): AccountOperationClaimResult => ({
    claimed: false, accountId: id, staffId: u.staffId,
    previousStatus: null, claimToken: null, reason
  })
  if (accountOperationRegistry.has(id)) return rejected('account_operation_pending')
  if (previousStatus === undefined) {
    const { data, error } = u.appAccess?.separateAccess && platform === 'zalo'
      ? { data: (await readZaloRuntimeRows([id], false))[0] ?? null, error: null }
      : await client().from('auto_accounts').select('status')
        .eq('id', id).eq('staff_id', u.staffId).maybeSingle()
    if (error) throw Object.assign(new Error(error.message), { code: error.code })
    if (!data) return rejected('account_not_found')
    if (data.status !== 'chờ xử lý' && data.status !== 'tạm dừng') return rejected('account_not_available')
    previousStatus = data.status === 'chờ xử lý' ? 'chờ xử lý' : 'tạm dừng'
  }
  assertRuntimePreviousStatus(previousStatus)
  const cancellableFacebookLogin = platform === 'facebook' && operationName === 'facebook.login'
  if (cancellableFacebookLogin && (!Number.isSafeInteger(facebookClaimGeneration) || facebookClaimGeneration! < 0)) {
    throw new Error('Không đọc được phiên xử lý tài khoản Facebook. Hãy tải lại tài khoản.')
  }
  const context: AccountOperationContext = Object.freeze({
    accountId: id, staffId: u.staffId, platform, runtimeTarget, previousStatus,
    claimToken: randomUUID(), operationName,
    ...(cancellableFacebookLogin ? { facebookClaimGeneration } : {})
  })
  const identity = {
    p_account_id: id, p_staff_id: context.staffId, p_platform: platform,
    p_runtime_target: runtimeTarget, p_previous_status: context.previousStatus,
    p_claim_token: context.claimToken
  }
  const facebookIdentity = { p_account_id: id, p_staff_id: context.staffId,
    p_previous_status: context.previousStatus, p_claim_token: context.claimToken,
    p_generation: context.facebookClaimGeneration }
  return accountOperationRegistry.claim(context, async signal => {
    if (requireCurrentUser().staffId !== context.staffId) throw new Error('Account operation staff session changed')
    const { data, error, status } = await (cancellableFacebookLogin
      ? client().rpc('aka_agent_facebook_account_operation', { ...facebookIdentity, p_action: 'claim' })
      : client().rpc('aka_agent_claim_account_operation', {
      ...identity, p_requires_login: requiresLogin, p_operation_kind: operationKind
    })).abortSignal(signal)
    if (error) throw Object.assign(new Error(error.message), { code: error.code, status })
    const row = (Array.isArray(data) ? data[0] : data) as Record<string, unknown> | null
    if (!row || typeof row.claimed !== 'boolean') throw new Error('Invalid account operation claim response')
    return {
      claimed: row.claimed, accountId: id, staffId: context.staffId,
      previousStatus: row.previous_status === 'chờ xử lý' || row.previous_status === 'tạm dừng' ? row.previous_status : null,
      claimToken: typeof row.claim_token === 'string' ? row.claim_token : null,
      reason: typeof row.reason === 'string' ? row.reason : null
    }
  }, async signal => {
    const { data, error, status } = await (cancellableFacebookLogin
      ? client().rpc('aka_agent_facebook_account_operation', { ...facebookIdentity, p_action: 'cleanup' })
      : client().rpc('aka_agent_cleanup_account_operation', identity)).abortSignal(signal)
    if (error) throw Object.assign(new Error(error.message), { code: error.code, status })
    const row = (Array.isArray(data) ? data[0] : data) as Record<string, unknown> | null
    if (!row || typeof row.ok !== 'boolean' || typeof row.reason !== 'string') {
      throw new Error('Invalid account operation cleanup response; recovery required')
    }
    if (row.ok === true && row.reason === 'cleaned' && operationName !== 'zalo.session.poll') {
      recordAccountLog({ accountId: id, campaignId: null, accountStatus: null,
        eventType: 'operation_finished', message: 'Đã giải phóng tài khoản sau thao tác runtime (giữ trạng thái điều khiển mới hơn).', details: { operation: operationName } })
    }
    return { ok: row.ok, reason: row.reason }
  }, retrySignal).then(result => {
    // The registry has validated the token, previous status and lifecycle fence.
    if (result.claimed && operationName !== 'zalo.session.poll') {
      recordAccountLog({ accountId: id, campaignId: null, accountStatus: 'đang chạy',
        eventType: 'status_changed', message: 'Tài khoản bắt đầu thao tác runtime.',
        details: { operation: operationName, previous_account_status: context.previousStatus } })
    }
    return result
  })
}

async function releaseAccountOperation(accountId: number, claimToken: string, staffId?: number): Promise<boolean> {
  const id = normalizeRuntimeAccountId(accountId, 'account operation cleanup')
  const token = String(claimToken || '').trim()
  if (!token) throw new Error('Account operation token is required for cleanup')
  const owner = staffId === undefined ? requireCurrentUser().staffId : normalizeRecoveryStaffId(staffId)
  const outcome = await accountOperationRegistry.release(id, token, owner)
  return outcome === 'cleaned' || outcome === 'not_owner'
}

export async function claimNonZaloAccountRuntimeOperation(
  accountId: number, flatformType: string, previousStatus: AccountRuntimePreviousStatus, requiresLogin = true,
  operationName = 'contacts.scan', retrySignal?: AbortSignal, facebookClaimGeneration?: number
): Promise<NonZaloAccountRuntimeOperationClaim> {
  const platform = normalizeNonZaloRuntimePlatform(flatformType) as 'facebook' | 'email'
  return claimAccountOperation(accountId, platform, 'desktop', requiresLogin, operationName, previousStatus, 'operation', retrySignal, facebookClaimGeneration)
}

export async function releaseNonZaloAccountRuntimeOperation(
  accountId: number, flatformType: string, previousStatus: AccountRuntimePreviousStatus,
  claimToken: string, staffId?: number
): Promise<boolean> {
  normalizeNonZaloRuntimePlatform(flatformType)
  assertRuntimePreviousStatus(previousStatus)
  return releaseAccountOperation(accountId, claimToken, staffId)
}

export async function claimZaloAccountRuntimeOperation(
  accountId: number, runtimeTarget: ZaloAccountRuntimeTarget, requiresLogin = true,
  operationName = 'zalo.operation'
): Promise<ZaloAccountRuntimeOperationClaim> {
  return claimAccountOperation(accountId, 'zalo', runtimeTarget, requiresLogin, operationName)
}

export async function claimZaloAccountTypeChange(
  accountId: number, runtimeTarget: ZaloAccountRuntimeTarget, previousStatus: AccountRuntimePreviousStatus
): Promise<ZaloAccountTypeChangeClaim> {
  return claimAccountOperation(accountId, 'zalo', runtimeTarget, false, 'zalo.type.change', previousStatus, 'type_change')
}

export async function claimZaloServerContactScan(
  accountId: number, previousStatus: AccountRuntimePreviousStatus
): Promise<ZaloAccountTypeChangeClaim> {
  return claimAccountOperation(accountId, 'zalo', 'server', true, 'contacts.scan', previousStatus)
}

export async function releaseZaloAccountTypeChange(
  accountId: number, runtimeTarget: ZaloAccountRuntimeTarget,
  previousStatus: AccountRuntimePreviousStatus, claimToken: string, staffId?: number
): Promise<boolean> {
  if (runtimeTarget !== 'desktop' && runtimeTarget !== 'server') throw new Error('Invalid account runtime target')
  assertRuntimePreviousStatus(previousStatus)
  return releaseAccountOperation(accountId, claimToken, staffId)
}

export async function releaseZaloAccountRuntimeOperation(
  accountId: number, runtimeTarget: ZaloAccountRuntimeTarget,
  previousStatus: AccountRuntimePreviousStatus, staffId?: number, claimToken?: string
): Promise<boolean> {
  if (claimToken !== undefined) return releaseAccountOperation(accountId, claimToken, staffId)
  // Only the normal campaign scheduler still uses its existing non-operation
  // release contract. Account-only operations always supply their own token.
  const normalizedAccountId = normalizeRuntimeAccountId(accountId, 'Zalo runtime release')
  if (runtimeTarget !== 'desktop' && runtimeTarget !== 'server') throw new Error('Invalid account runtime target')
  assertRuntimePreviousStatus(previousStatus)
  const runtimeStaffId = staffId === undefined ? requireCurrentUser().staffId : normalizeRecoveryStaffId(staffId)
  const { data, error } = await client().rpc('release_zalo_account_runtime_operation', {
    p_account_id: normalizedAccountId, p_staff_id: runtimeStaffId,
    p_runtime_target: runtimeTarget, p_previous_status: previousStatus
  })
  if (error) throw new Error(`Failed to release Zalo account operation atomically: ${error.message}. Ensure migration v171 is applied; no non-atomic fallback was attempted.`)
  if (data === true) recordAccountLog({ accountId: normalizedAccountId, accountStatus: previousStatus,
    eventType: 'status_changed', message: `Đã giải phóng runtime; trạng thái tài khoản: ${previousStatus}.`,
    details: { previous_account_status: 'đang chạy' } })
  return data === true
}

export async function inspectStaffZaloRunningState(staffId: number): Promise<StaffZaloRunningState> {
  const normalizedStaffId = normalizeRecoveryStaffId(staffId)
  const u = requireCurrentUser()
  if (u.staffId !== normalizedStaffId) throw new Error('Cannot inspect another staff runtime')

  const { data, error } = await client().rpc('inspect_staff_zalo_running_state', {
    p_staff_id: normalizedStaffId
  })

  if (error) {
    throw new Error(
      `Failed to inspect Zalo running state: ${error.message}. ` +
      'Ensure migration v171 is applied; server handoff was not started.'
    )
  }

  const rawPayload = Array.isArray(data) ? data[0] : data
  if (!rawPayload || typeof rawPayload !== 'object') {
    throw new Error('Zalo running-state inspection completed without a valid result payload')
  }
  const payload = rawPayload as Record<string, unknown>
  return {
    staffId: normalizeRecoveryCount(payload.staff_id ?? normalizedStaffId),
    hasRunningState: payload.has_running_state === true,
    accountsRunning: normalizeRecoveryCount(payload.accounts_running),
    campaignsRunning: normalizeRecoveryCount(payload.campaigns_running),
    campaignInputsRunning: normalizeRecoveryCount(payload.campaign_inputs_running),
    campaignInputDataRunning: normalizeRecoveryCount(payload.campaign_input_data_running)
  }
}

/**
 * Recover only a staff's interrupted server-side Zalo work in one database transaction.
 * There is intentionally no client-side fallback because partial recovery could resend
 * a target whose previous result is unknown.
 */
export async function recoverServerZaloRunningState(
  staffId: number,
  options: ServerZaloRecoveryOptions = {}
): Promise<ServerZaloRecoveryResult> {
  const normalizedStaffId = normalizeRecoveryStaffId(staffId)
  const u = requireCurrentUser()
  if (u.staffId !== normalizedStaffId) throw new Error('Cannot recover another staff runtime')

  const { data, error } = await client().rpc('recover_server_zalo_running_state', {
    p_staff_id: normalizedStaffId,
    p_expected_mode_revision: options.expectedModeRevision || null,
    p_require_server_mode: options.requireServerMode === true
  })

  if (error) {
    throw new Error(
      `Failed to recover server Zalo state atomically: ${error.message}. ` +
      'Ensure migration v171 is applied; no non-atomic fallback was attempted.'
    )
  }

  const rawPayload = Array.isArray(data) ? data[0] : data
  if (!rawPayload || typeof rawPayload !== 'object') {
    throw new Error('Server Zalo recovery completed without a valid result payload')
  }

  const payload = rawPayload as Record<string, unknown>
  if (normalizeRecoveryCount(payload.accounts_reset) > 0 || normalizeRecoveryCount(payload.campaigns_reset) > 0) {
    recordRecoverySnapshots(normalizedStaffId, options.requireServerMode === false ? 'desktop' : 'server')
  }
  return {
    staffId: normalizeRecoveryCount(payload.staff_id ?? normalizedStaffId),
    accountsReset: normalizeRecoveryCount(payload.accounts_reset),
    campaignsReset: normalizeRecoveryCount(payload.campaigns_reset),
    campaignInputsCompleted: normalizeRecoveryCount(payload.campaign_inputs_completed),
    campaignInputDataCompleted: normalizeRecoveryCount(payload.campaign_input_data_completed)
  }
}

/**
 * Recover Zalo rows left by a crashed desktop session. The mode revision is
 * mandatory so the database transaction aborts if the staff is switched back
 * to server mode before the recovery acquires its staff-row lock.
 */
export function recoverDesktopZaloRunningState(
  staffId: number,
  expectedModeRevision: string
): Promise<ServerZaloRecoveryResult> {
  const revision = String(expectedModeRevision || '').trim()
  if (!revision) throw new Error('Desktop Zalo recovery requires a runtime mode revision')
  return recoverServerZaloRunningState(staffId, {
    expectedModeRevision: revision,
    requireServerMode: false
  })
}

/**
 * Desktop startup recovery with an optional hard Zalo exclusion. Server-mode staff
 * pass excludeZalo=true so local recovery cannot mutate state owned by the server.
 */
export async function resetDesktopRunningStatuses(
  staffId: number,
  excludeZalo: boolean,
  zaloUncertainNoRetry = false
): Promise<DesktopRecoveryResult> {
  const normalizedStaffId = normalizeRecoveryStaffId(staffId)
  const u = requireCurrentUser()
  if (u.staffId !== normalizedStaffId) throw new Error('Cannot reset another staff runtime')
  const shouldExcludeZalo = excludeZalo === true
  const { data, error } = await client().rpc('reset_desktop_running_statuses_no_retry', {
    p_staff_id: normalizedStaffId,
    p_exclude_zalo: shouldExcludeZalo,
    p_zalo_uncertain_no_retry: zaloUncertainNoRetry === true
  })

  if (error) {
    throw new Error(
      `Failed to reset desktop runtime state atomically: ${error.message}. ` +
      'Ensure migration v184 is applied; no cross-platform fallback was attempted.'
    )
  }

  const rawPayload = Array.isArray(data) ? data[0] : data
  if (!rawPayload || typeof rawPayload !== 'object') {
    throw new Error('Desktop runtime recovery completed without a valid result payload')
  }

  const payload = rawPayload as Record<string, unknown>
  if (normalizeRecoveryCount(payload.accounts_reset) > 0 || normalizeRecoveryCount(payload.campaigns_reset) > 0) {
    recordRecoverySnapshots(normalizedStaffId, 'desktop', shouldExcludeZalo)
  }
  return {
    staffId: normalizeRecoveryCount(payload.staff_id ?? normalizedStaffId),
    excludeZalo: payload.exclude_zalo === true,
    zaloUncertainNoRetry: payload.zalo_uncertain_no_retry === true,
    accountsReset: normalizeRecoveryCount(payload.accounts_reset),
    campaignsReset: normalizeRecoveryCount(payload.campaigns_reset),
    campaignNotesReset: normalizeRecoveryCount(payload.campaign_notes_reset),
    campaignInputsReset:
      normalizeRecoveryCount(payload.campaign_inputs_reset) +
      normalizeRecoveryCount(payload.non_zalo_campaign_inputs_completed),
    campaignInputDataReset:
      normalizeRecoveryCount(payload.campaign_input_data_reset) +
      normalizeRecoveryCount(payload.non_zalo_campaign_input_data_completed)
  }
}

function normalizeNullableString(value: unknown): string | null {
  const trimmed = String(value || '').trim()
  return trimmed || null
}

function toDbRow(value: unknown): Record<string, unknown> {
  return value as Record<string, unknown>
}

function normalizeZaloSession(value: unknown): ZaloSessionCredentials | null {
  if (!value || typeof value !== 'object') return null
  const record = value as Record<string, unknown>
  const imei = String(record.imei || '').trim()
  const userAgent = String(record.userAgent || '').trim()
  if (!imei || !userAgent || record.cookie === undefined || record.cookie === null) return null
  return {
    cookie: record.cookie,
    imei,
    userAgent,
    language: normalizeNullableString(record.language) || undefined
  }
}

function normalizeEmailSession(value: unknown): EmailAccountConfig | null {
  if (!value || typeof value !== 'object') return null
  const record = value as Record<string, unknown>
  const host = String(record.host || '').trim()
  const fromEmail = String(record.fromEmail || '').trim()
  const user = String(record.user || '').trim()
  const pass = String(record.pass ?? '')
  if (!host || !fromEmail) return null
  const portNum = Math.floor(Number(record.port))
  return {
    brandName: normalizeNullableString(record.brandName) || undefined,
    host,
    port: Number.isFinite(portNum) && portNum > 0 ? portNum : 587,
    secure: record.secure === true,
    user,
    pass,
    fromEmail,
    replyTo: normalizeNullableString(record.replyTo) || undefined,
    cc: normalizeNullableString(record.cc) || undefined
  }
}

function removeUndefined<T extends Record<string, unknown>>(payload: T): Partial<T> {
  return Object.fromEntries(
    Object.entries(payload).filter(([, value]) => value !== undefined)
  ) as Partial<T>
}

// V511: trigger trên auto_accounts chặn proxy khác tổ chức, hoặc proxy do đồng nghiệp thêm khi phần mềm trên các máy của
// nhân viên chưa đọc proxy theo tổ chức. Dịch sang câu khách hiểu được.
function accountProxyScopeError(message: string): Error | null {
  if (message.includes('proxy_shared_runtime_not_ready')) {
    return new Error('Proxy này do đồng nghiệp thêm. Phần mềm trên các máy của bạn chưa hỗ trợ dùng proxy của đồng nghiệp; hãy cập nhật tất cả máy lên bản mới hoặc chọn proxy do bạn thêm.')
  }
  if (message.includes('proxy_wrong_organization')) return new Error('Proxy không thuộc tổ chức của bạn.')
  return null
}
