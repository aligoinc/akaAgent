import { app } from 'electron'
import { join } from 'node:path'
import type { DeviceLoginSource, DeviceV3Decision } from '../../../shared/deviceIdentity'
import { DeviceBindingMigration } from '../../services/deviceBindingMigration'
import {
  AuthLoginResult,
  AuthUser,
  DeviceLockResetResult,
  LoginPreferences,
  SavedLoginCredentials
} from '../../../shared/types'
import { getCurrentDeviceIdentity, getV2DeviceIdentity } from '../../services/deviceIdentity'
import { getDeviceChangeRequests } from '../../services/deviceChangeService'
import { requireCurrentUserCredentials } from '../currentUser'
import { getSupabaseClient, desktopSession, desktopSessionTransport, callDesktopSessionEndpoint } from '../supabaseClient'
import { callStaffClient, callCurrentStaffClient } from './staffClientRepository'
import { recoverStaffDeviceCredentials, registerStaffDeviceRecovery } from '../../services/staffDeviceRecovery'
import {
  findRenewalRequirement,
  loadOrganizationAccountProducts,
  loadOrganizationChatSyncProducts,
  loadOrganizationEntitlementAccess,
  RenewalRequiredError
} from './entitlementRepository'
import { isRenewalPortalUrl, type RenewalRequirement } from '../../../shared/renewalPortal'
import { loadStaffZaloServerModeSnapshot } from './zaloRuntimeModeRepository'
import { readStaffAccess } from './staffManagementRepository'
import { loadAppAccessForStaff } from './appAccessRepository'
import { resolveDesktopZaloAtLogin } from '../../../shared/zaloServerOnFly'
import { loadCampaignEngineV2Enabled, loadDesktopVpsEngineEnabled } from './campaignEngineFlagRepository'
import { loadFacebookEngineCatalog, loadFacebookEngineEnabled } from './facebookEngineRepository'
import { loadWebScanAccess } from './webScanRepository'
import { loadTiktokAccess } from './tiktokRepository'
import { loadListingPostAccess } from './listingPostRepository'

const client = () => getSupabaseClient()

export const DEFAULT_LOGIN_PREFERENCES: LoginPreferences = {
  rememberLogin: true,
  autoLogin: true,
  startupEnabled: false
}

interface StaffDeviceColumns {
  aka_agent_device_fingerprint_hash?: string | null
  device_fingerprint_hash?: string | null
  device_label?: string | null
  device_platform?: string | null
  device_bound_at?: string | null
  device_last_seen_at?: string | null
}

interface StaffRow extends StaffDeviceColumns {
  id: number
  organization_id: number
  name: string
  phone?: string | null
  username: string
  password: string
  is_active: boolean
  is_admin: boolean | null
  is_admin_akabiz: boolean
  use_test_workflow: boolean
  is_policy_accepted: boolean
  policy_accepted_at?: string | null
}

export function normalizeLoginPreferences(options?: Partial<LoginPreferences> | null): LoginPreferences {
  const merged = {
    ...DEFAULT_LOGIN_PREFERENCES,
    ...(options || {})
  }

  const next: LoginPreferences = {
    rememberLogin: !!merged.rememberLogin,
    autoLogin: !!merged.autoLogin,
    startupEnabled: !!merged.startupEnabled
  }

  if (options?.rememberLogin === false) next.autoLogin = false
  if (next.autoLogin) next.rememberLogin = true
  return next
}

function deviceLockedMessage(): string {
  return 'Tài khoản này đang liên kết với máy tính khác. Vui lòng chọn Đổi máy tính trên trang đăng nhập hoặc liên hệ hỗ trợ.'
}

function throwAuthTechnicalError(context: string, userMessage: string, error: unknown): never {
  console.error(`[auth] ${context}:`, error)
  throw new Error(userMessage)
}

async function ensureStaffSubscriptionActive(staff: Pick<StaffRow, 'id' | 'organization_id' | 'username' | 'password'>, fingerprintHash: string): Promise<void> {
  const access = await readStaffAccess(staff.id, staff.username, staff.password)
  if (!access.isActive) throw new Error('Tài khoản đã bị khoá.')
  if (!access.timeAllowed) throw new Error('Tài khoản nhân viên đã hết hạn sử dụng.')
  if (access.appAccessSeparate && !access.akaAgentAllowed && !access.appAccessStopping) throw new Error('Nhân viên chưa được cấp quyền dùng akaAgent.')
  const result = await callDesktopSessionEndpoint<{ staffId: number; organizationId: number; products: unknown[] }>({
    action: 'check', username: staff.username, password: staff.password, fingerprintHash
  }, AbortSignal.timeout(15_000))
  if (result.staffId !== staff.id || result.organizationId !== staff.organization_id || !Array.isArray(result.products)) {
    throw new Error('Thông tin xác thực đã thay đổi. Vui lòng đăng nhập lại.')
  }
  const requirement = findRenewalRequirement(result.products, staff.username)
  if (requirement) {
    // Mật khẩu đã đúng ở bước trước; main dùng context này để mở màn Gia hạn.
    throw new RenewalRequiredError(requirement, { staffId: staff.id, organizationId: staff.organization_id, fingerprintHash })
  }
}

export interface RenewalSubscriptionStatus {
  staffId: number
  organizationId: number
  /** null: tổ chức đã có lại sản phẩm akaAgent còn hạn. */
  requirement: RenewalRequirement | null
}

/**
 * Kiểm nhẹ bằng đúng endpoint `check` của đăng nhập (1 request) trong lúc khách
 * ở màn Gia hạn; chỉ khi còn hạn mới chạy lại toàn bộ luồng đăng nhập.
 */
export async function checkRenewalStatus(credentials: SavedLoginCredentials, fingerprintHash: string): Promise<RenewalSubscriptionStatus> {
  const result = await callDesktopSessionEndpoint<{ staffId: number; organizationId: number; products: unknown[] }>({
    action: 'check', username: credentials.username, password: credentials.password, fingerprintHash
  }, AbortSignal.timeout(15_000))
  if (!Number.isSafeInteger(result.staffId) || !Number.isSafeInteger(result.organizationId) || !Array.isArray(result.products)) {
    throw new Error('Không thể kiểm tra gói sử dụng. Vui lòng thử lại.')
  }
  return {
    staffId: result.staffId,
    organizationId: result.organizationId,
    requirement: findRenewalRequirement(result.products, credentials.username)
  }
}

/**
 * Edge ký link HS256 (`RENEWAL_PORTAL_LINK_SECRET`) sau khi xác minh tài khoản;
 * Desktop không giữ khóa ký. Chỉ nhận URL thuộc cổng /gia-han của CRM.
 */
export async function createRenewalPortalLink(
  credentials: SavedLoginCredentials,
  fingerprintHash: string,
  organizationProductId: number | null
): Promise<string> {
  const result = await callDesktopSessionEndpoint<{ url?: unknown }>({
    action: 'renewal_link', username: credentials.username, password: credentials.password, fingerprintHash,
    ...(organizationProductId ? { opid: organizationProductId } : {})
  }, AbortSignal.timeout(15_000))
  if (typeof result.url !== 'string' || result.url.length > 4096 || !isRenewalPortalUrl(result.url)) {
    throw new Error('Link gia hạn không hợp lệ.')
  }
  return result.url
}

async function buildAuthUser(staffRow: StaffRow, deviceRecord: StaffDeviceColumns): Promise<AuthUser> {
  // Lookup org separately — embed gặp ambiguous FK (org_staff.organization_id vs org_organization.staff_admin_id).
  const { data: org, error: orgErr } = await client()
    .from('org_organization')
    .select('id, name')
    .eq('id', staffRow.organization_id)
    .maybeSingle()

  if (orgErr) {
    throwAuthTechnicalError(
      'load auth organization',
      'Đăng nhập thất bại. Vui lòng thử lại sau.',
      orgErr
    )
  }

  const [entitlementAccess, accountProducts, chatSyncProducts, zaloRuntimeMode] = await Promise.all([
    loadOrganizationEntitlementAccess(staffRow.organization_id),
    loadOrganizationAccountProducts(staffRow.organization_id),
    loadOrganizationChatSyncProducts(staffRow.organization_id),
    loadStaffZaloServerModeSnapshot(staffRow.id)
  ])
  const { entitlements, zaloAccountCapabilities, chatSyncEnabled } = entitlementAccess
  const appAccess = await loadAppAccessForStaff(staffRow.id, staffRow.username, staffRow.password)
  const isChatSync = appAccess.separateAccess ? appAccess.usesChatRuntime : chatSyncEnabled
  // V513: cờ engine v2 của tổ chức; chỉ hỏi khi tổ chức có quyền Zalo. Cờ chọn bộ chạy chiến dịch Zalo QR/Web của bản này, và
  // chọn nơi chạy tài khoản Zalo Server: bật = Fly (ChatApi), tắt = App Server (không còn hỏi V498 lúc đăng nhập).
  const orgEngineFlag = entitlements.zalo === true ? await loadCampaignEngineV2Enabled() : false
  // V667: cờ tắt mà tổ chức có trong công tắc engine.zalo_server_vps (tài khoản Server chạy engine v2 trên App Server) thì tài khoản
  // Zalo QR/Web cũng chạy engine v2. Chỉ đổi bộ chạy, không đổi nơi chạy tài khoản Server (resolveDesktopZaloAtLogin).
  const vpsEngineSwitch = entitlements.zalo === true && !orgEngineFlag ? await loadDesktopVpsEngineEnabled() : false
  // V556: engine v2 cho Facebook theo thiết lập engine.facebook; chỉ hỏi khi tổ chức có quyền Facebook.
  const facebookEngineV2 = entitlements.facebookCore === true || entitlements.facebookFanpage === true
    ? await loadFacebookEngineEnabled() : false
  // V618: quét data website (tài khoản "Website", 3 loại chiến dịch Tìm data) theo web_scan.campaigns; không theo gói sản phẩm.
  // V738: đăng tin BĐS (tài khoản theo trang + form Đăng tin BĐS) theo web_post.campaigns; đọc song song với quét data.
  // V758: TikTok - Comment seeding theo tiktok.campaigns; đọc song song.
  const [webScan, webPost, tiktok] = await Promise.all([
    loadWebScanAccess(staffRow.organization_id), loadListingPostAccess(), loadTiktokAccess(staffRow.organization_id)])
  // Nạp sẵn danh mục engine Facebook (workflow "[engine]", danh mục bước) để chiến dịch FB đầu tiên của phiên không phải chờ.
  if (facebookEngineV2) void loadFacebookEngineCatalog(true).catch(error => console.warn('[auth] Không nạp được danh mục engine Facebook:', error))
  const { campaignEngineV2, zaloServerOnFly } = resolveDesktopZaloAtLogin({
    isChatSync,
    separateAccess: appAccess.separateAccess,
    orgEngineFlag,
    vpsEngineSwitch
  })

  return {
    staffId: staffRow.id,
    organizationId: staffRow.organization_id,
    name: staffRow.name,
    username: staffRow.username,
    phone: staffRow.phone || null,
    organizationName: (org?.name as string) || '',
    isAdminAkabiz: !!staffRow.is_admin_akabiz,
    isAdmin: staffRow.is_admin === true,
    useTestWorkflow: !!staffRow.use_test_workflow,
    isZaloServer: zaloRuntimeMode.isZaloServer && !zaloAccountCapabilities.web,
    isZaloShowWeb: zaloAccountCapabilities.web,
    zaloAccountCapabilities,
    entitlements,
    accountProducts,
    isChatSync,
    zaloServerOnFly,
    campaignEngineV2,
    facebookEngineV2,
    webScanEnabled: webScan.enabled,
    webScanLimits: webScan.limits,
    webPostEnabled: webPost.enabled,
    webPostLimits: webPost.limits,
    webPostAutoPost: webPost.autoPost,
    tiktokEnabled: tiktok.enabled,
    tiktokLimits: tiktok.limits,
    appAccess,
    chatSyncProducts,
    deviceLabel: deviceRecord.device_label || null,
    devicePlatform: deviceRecord.device_platform || null,
    deviceBoundAt: deviceRecord.device_bound_at || null,
    deviceLastSeenAt: deviceRecord.device_last_seen_at || null
  }
}

interface PreparedDeviceLogin {
  staff: StaffRow
  device: Awaited<ReturnType<typeof getCurrentDeviceIdentity>>
  legacyHash: string | null
  decision: DeviceV3Decision
  source: DeviceLoginSource
}
async function prepareDeviceLogin(username: string, password: string, source: DeviceLoginSource): Promise<PreparedDeviceLogin> {
  if (!username.trim() || !password) throw new Error('Vui lòng nhập tên đăng nhập và mật khẩu.')
  const device = await getCurrentDeviceIdentity(true)
  // v2 is only a comparison value. Its missing/corrupt storage never creates a new installation ID.
  let legacyHash: string | null = null
  try { legacyHash = (await getV2DeviceIdentity()).fingerprintHash } catch { /* server rejects a bound v2 account without a matching proof */ }
  const profile = await callStaffClient({ username, password }, 'prepare_device_v3', {
    fingerprintHash: device.fingerprintHash, legacyHash, source
  })
  const staff: StaffRow = { ...profile, password }
  try {
    await ensureStaffSubscriptionActive(staff, device.fingerprintHash)
  } catch (error) {
    if (!(error instanceof RenewalRequiredError) || !error.context) throw error
    // Hết hạn vẫn kiểm trước khoá máy như cũ; giữ quyết định máy để không dùng sai thông tin đã lưu.
    throw new RenewalRequiredError(error.requirement, { ...error.context, deviceDecision: profile.deviceV3!.decision })
  }
  const decision = profile.deviceV3!
  if (decision.decision === 'device_locked') throw new Error(deviceLockedMessage())
  return { staff, device, legacyHash, decision, source }
}

/** Called even when auto-login is off, before exposing the remembered username to renderer. */
export async function checkRememberedDeviceLogin(credentials: SavedLoginCredentials): Promise<boolean> {
  try {
    const prepared = await prepareDeviceLogin(credentials.username, credentials.password, 'remembered')
    return prepared.decision.decision === 'allowed'
  } catch (error) {
    // Mật khẩu ghi nhớ vẫn đúng; bấm Đăng nhập sẽ mở màn Gia hạn thay vì bắt nhập lại.
    // Giữ chốt máy: thông tin đã lưu không được dùng thì vẫn bắt nhập thủ công như trước.
    if (error instanceof RenewalRequiredError) return error.context?.deviceDecision !== 'manual_login_required'
    throw error
  }
}

export async function recoverDeviceCredentials(): Promise<SavedLoginCredentials | null> {
  const { fingerprintHash } = await getCurrentDeviceIdentity(true)
  const recovered = await recoverStaffDeviceCredentials(fingerprintHash, async () => (await getV2DeviceIdentity()).fingerprintHash)
  if (recovered === 'manual_login_required') return null
  if (!recovered) throw new Error('Máy chưa đăng ký khôi phục. Vui lòng nhập tên đăng nhập và mật khẩu.')
  try {
    const prepared = await prepareDeviceLogin(recovered.username, recovered.password, 'recovery')
    if (prepared.decision.decision === 'manual_login_required') return null
  } catch (error) {
    // Tài khoản hết hạn vẫn lấy lại được tên đăng nhập; đăng nhập sẽ chuyển sang màn Gia hạn.
    if (!(error instanceof RenewalRequiredError)) throw error
    if (error.context?.deviceDecision === 'manual_login_required') return null
  }
  return recovered
}

async function completeDeviceLogin(prepared: PreparedDeviceLogin, assertCurrent?: () => void): Promise<AuthLoginResult> {
  const sessionRevision = desktopSession.revision()
  if (prepared.decision.decision === 'manual_login_required') return { status: 'manual_login_required' }
  assertCurrent?.()
  const { staff, device, source, legacyHash } = prepared
  const migration = new DeviceBindingMigration(join(app.getPath('userData'), 'device-binding-v3'))
  const request = await migration.request({ staffId: staff.id, fingerprintHash: device.fingerprintHash,
    legacyHash, source, expected: prepared.decision.binding }, staff.organization_id, prepared.decision.needsBinding)
  // Re-read selected hardware; errors cannot silently substitute other sources.
  if ((await getCurrentDeviceIdentity(true)).fingerprintHash !== device.fingerprintHash) throw new Error(deviceLockedMessage())
  assertCurrent?.()
  const confirmed = await callStaffClient({ username: staff.username, password: staff.password }, 'bind_device_v3', { ...request })
  assertCurrent?.()
  if (confirmed.organization_id !== staff.organization_id) throw new Error('Tổ chức của tài khoản đã thay đổi. Vui lòng đăng nhập lại.')
  await migration.confirmed(staff.id)
  if (confirmed.deviceV3!.decision === 'manual_login_required') return { status: 'manual_login_required' }
  if (confirmed.deviceV3!.decision !== 'allowed') throw new Error(deviceLockedMessage())
  if (confirmed.deviceV3!.binding.version !== 3 || confirmed.deviceV3!.binding.hash !== device.fingerprintHash || confirmed.deviceV3!.needsBinding) throw new Error('Không thể xác minh liên kết máy tính.')
  const automaticLoginAllowed = confirmed.deviceV3!.automaticAllowed
  if (automaticLoginAllowed) {
    try { await registerStaffDeviceRecovery({ username: staff.username, password: staff.password }, staff.id, device.fingerprintHash) }
    catch { console.warn('[auth] Không đăng ký được khóa khôi phục trên máy; đăng nhập vẫn hợp lệ.') }
  }
  assertCurrent?.()
  // Measure the token lifetime from before the request, so the local renewal
  // deadline can only be early, never late.
  const sessionRequestedAt = desktopSession.clockMark()
  const session = await desktopSessionTransport.login({
    username: staff.username, password: staff.password, fingerprintHash: device.fingerprintHash
  }, AbortSignal.timeout(45_000))
  try {
    assertCurrent?.()
    if (session.staffId !== staff.id || session.organizationId !== staff.organization_id) throw new Error('Danh tính phiên không khớp.')
    desktopSession.install(session, sessionRevision, sessionRequestedAt)
  } catch (error) {
    void desktopSessionTransport.revoke(session.accessToken, AbortSignal.timeout(3_000)).catch(() => {})
    throw error
  }
  try { return { status: 'authenticated', automaticLoginAllowed, user: await buildAuthUser(staff, {
    aka_agent_device_fingerprint_hash: device.fingerprintHash, device_label: device.label, device_platform: device.platform
  }) } } catch (error) { desktopSession.clear(); throw error }
}

function hasAcceptedPolicy(staff: StaffRow): boolean {
  return staff.is_policy_accepted === true
}

/** Hết hạn kèm quyết định máy "phải đăng nhập thủ công" thì xử lý như luồng thường, không mở màn Gia hạn. */
async function prepareLoginOrManual(username: string, password: string, source: DeviceLoginSource): Promise<PreparedDeviceLogin | null> {
  try {
    return await prepareDeviceLogin(username.trim(), password, source)
  } catch (error) {
    if (error instanceof RenewalRequiredError && error.context?.deviceDecision === 'manual_login_required') return null
    throw error
  }
}

export async function login(username: string, password: string, assertCurrent?: () => void, source: DeviceLoginSource = 'manual'): Promise<AuthLoginResult> {
  const prepared = await prepareLoginOrManual(username, password, source)
  assertCurrent?.()
  if (!prepared) return { status: 'manual_login_required' }
  if (prepared.decision.decision === 'manual_login_required') return { status: 'manual_login_required' }
  if (!hasAcceptedPolicy(prepared.staff)) return { status: 'policy_required' }
  return completeDeviceLogin(prepared, assertCurrent)
}

export async function acceptPolicyAndLogin(username: string, password: string, assertCurrent?: () => void, source: DeviceLoginSource = 'manual'): Promise<AuthLoginResult> {
  const prepared = await prepareLoginOrManual(username, password, source)
  assertCurrent?.()
  if (!prepared) return { status: 'manual_login_required' }
  if (prepared.decision.decision === 'manual_login_required') return { status: 'manual_login_required' }
  if (!hasAcceptedPolicy(prepared.staff)) await callStaffClient({ username: prepared.staff.username, password }, 'accept_policy', { staffId: prepared.staff.id })
  assertCurrent?.()
  // Revalidate identity and policy after confirmation, preserving the original login source.
  return login(username, password, assertCurrent, source)
}

export async function resetDeviceLock(user: AuthUser): Promise<DeviceLockResetResult> {
  const credentials = requireCurrentUserCredentials()
  if (credentials.username !== user.username) throw new Error('Phiên đăng nhập không hợp lệ.')
  return getDeviceChangeRequests().reset(credentials.username, 'account_menu', credentials.password)
}

export async function changePassword(user: AuthUser, oldPassword: string, newPassword: string): Promise<{ success: boolean }> {
  const currentPassword = oldPassword || ''
  const nextPassword = newPassword || ''
  if (!nextPassword) throw new Error('Vui lòng nhập mật khẩu mới.')
  if (!currentPassword) throw new Error('Vui lòng nhập mật khẩu cũ.')

  await callStaffClient({ username: user.username, password: currentPassword }, 'change_password', {
    staffId: user.staffId, newPassword: nextPassword
  })
  try {
    const device = await getCurrentDeviceIdentity(true)
    await registerStaffDeviceRecovery({ username: user.username, password: nextPassword }, user.staffId, device.fingerprintHash)
  } catch { console.warn('[auth] Chưa cập nhật khóa khôi phục sau khi đổi mật khẩu.') }

  return { success: true }
}

export async function updateUseTestWorkflow(user: AuthUser, useTestWorkflow: boolean): Promise<AuthUser> {
  if (!user.isAdminAkabiz) {
    throw new Error('Chỉ admin akaBiz mới được bật/tắt workflow test.')
  }

  await callCurrentStaffClient('set_test_workflow', { enabled: useTestWorkflow })

  return { ...user, useTestWorkflow }
}
