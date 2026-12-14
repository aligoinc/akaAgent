import { CONTENT_SYNTAX_SETTING_KEY } from '../../../shared/contentSyntax'
import { setContentSyntaxGuardMode } from '../../services/contentSyntaxGuard'
import { CAMPAIGN_REPEAT_SETTING_KEY, parseCampaignRepeatAudience } from '../../../shared/campaignRepeat'
import { getSupabaseClient } from '../supabaseClient'
import { requireCurrentUser, requireCurrentUserCredentials } from '../currentUser'
import { loadCurrentUserEffectiveEntitlements, loadCurrentUserZaloAccountCapabilities } from './entitlementRepository'
import { mapAccountFromDB, mapCampaignConfigFromDB } from '../mappers'
import type { CampaignConfig, CampaignLogSnapshot } from '../../../shared/types'
import { validateHistoryQuery, type CampaignHistoryQuery, type CampaignHistoryPage } from '../../../shared/campaignHistory'
import { listCampaignSummariesForPage, attachCampaignSecondaryAccountNames, attachCampaignDataGroupSourceSummaries } from './campaignRepository'
import {
  DEFAULT_DESKTOP_POLLING, DESKTOP_POLL_KEYS, DESKTOP_UI_TUNING_KEYS, DESKTOP_UI_TUNING_RANGES, FACEBOOK_MAX_COMMENTS_KEY, parseFacebookMaxComments,
  normalizeDesktopCampaignPageReadOptions, parseDesktopPollSeconds, parseDesktopUiFlag, parseDesktopUiSeconds,
  type DesktopAccountSnapshot, type DesktopCampaignPage, type DesktopCampaignPageQuery,
  type DesktopCampaignSelection, type DesktopCampaignSelectionQuery, type DesktopPollingSettings
} from '../../../shared/desktopUiReads'
import { ZALO_SHARE_REPEAT_SETTING_KEY, parseZaloShareRepeatSetting } from '../../../shared/zaloShareRepeat'
import { RENEWAL_REMINDER_SETTING_KEY, parseRenewalReminderSettings } from '../../../shared/renewalReminder'
import { serverAccountsUseChatApi } from '../../../shared/zaloServerOnFly'
import { isListingPostDbReady } from './listingPostRepository'
import { AFF_PARTNER_SETTING_KEY, parseAffPartnerAudience } from '../../../shared/affPartner'
import { SEND_EXCLUSION_MULTI_SETTING_KEY, parseSendExclusionMultiAudience } from '../../../shared/campaignSendExclusionMulti'
import { isDesktopCampaignSort } from '../../../shared/campaignListSort'

async function scope() {
  const user = requireCurrentUser()
  const auth = requireCurrentUserCredentials()
  const entitlements = await loadCurrentUserEffectiveEntitlements()
  return {
    p_staff_id: user.staffId, p_organization_id: user.organizationId,
    p_auth_username: auth.username, p_auth_password: auth.password,
    // `chatSync` chỉ dùng ở `aka_agent_desktop_account_snapshot` để tính `hasZaloSession` của tài khoản Server: true thì theo
    // `login_status` (phiên nằm ở ChatApi), false thì theo `auto_accounts.zalo_session` (phiên App Server). Tài khoản Server của
    // tổ chức chạy trên Fly theo cờ cũng giữ phiên ở ChatApi, nên dùng cùng điều kiện với `mapAccountFromDB`.
    // `webScan`: tài khoản Website (quét data website, V618) hiện khi tổ chức bật web_scan.campaigns (chốt lúc đăng nhập); khoá `web` là Zalo Web.
    p_access: { ...entitlements, ...loadCurrentUserZaloAccountCapabilities(), chatSync: serverAccountsUseChatApi(user),
      // V738: tài khoản Website theo trang BĐS cũng là nền tảng web.
      webScan: user.webScanEnabled === true || user.webPostEnabled === true,
      // V758: tài khoản TikTok (khoá theo flatform_type) hiện khi tổ chức bật tiktok.campaigns.
      tiktok: user.tiktokEnabled === true }
  }
}

export async function getDesktopPollingSettings(): Promise<DesktopPollingSettings> {
  requireCurrentUser()
  try {
    const { data, error } = await getSupabaseClient().from('auto_system_settings')
      .select('key,value').in('key', [...Object.values(DESKTOP_POLL_KEYS), ...Object.values(DESKTOP_UI_TUNING_KEYS), ZALO_SHARE_REPEAT_SETTING_KEY, CAMPAIGN_REPEAT_SETTING_KEY, RENEWAL_REMINDER_SETTING_KEY, AFF_PARTNER_SETTING_KEY, FACEBOOK_MAX_COMMENTS_KEY, CONTENT_SYNTAX_SETTING_KEY, SEND_EXCLUSION_MULTI_SETTING_KEY])
      .eq('is_active', true).eq('is_secret', false).abortSignal(AbortSignal.timeout(5_000))
    if (error) return { ...DEFAULT_DESKTOP_POLLING }
    const values = new Map((data || []).map(row => [row.key, row.value]))
    return {
      campaigns: parseDesktopPollSeconds(values.get(DESKTOP_POLL_KEYS.campaigns)),
      accounts: parseDesktopPollSeconds(values.get(DESKTOP_POLL_KEYS.accounts)),
      zaloShareRepeatEnabled: parseZaloShareRepeatSetting(values.get(ZALO_SHARE_REPEAT_SETTING_KEY)),
      campaignRepeatAudience: parseCampaignRepeatAudience(values.get(CAMPAIGN_REPEAT_SETTING_KEY)),
      // Trần số comment Facebook (Q10): cùng câu đọc, thiếu dòng / sai = 20.
      facebookMaxComments: parseFacebookMaxComments(values.get(FACEBOOK_MAX_COMMENTS_KEY)),
      // Giảm đọc khi không ai nhìn/khi số không đổi: cùng câu đọc này, thiếu dòng hoặc sai = tắt (như trước).
      hiddenPauseEnabled: parseDesktopUiFlag(values.get(DESKTOP_UI_TUNING_KEYS.hiddenPauseEnabled)),
      idleAfterSeconds: parseDesktopUiSeconds(values.get(DESKTOP_UI_TUNING_KEYS.idleAfterSeconds), DESKTOP_UI_TUNING_RANGES.idleAfterSeconds),
      idlePollSeconds: parseDesktopUiSeconds(values.get(DESKTOP_UI_TUNING_KEYS.idlePollSeconds), DESKTOP_UI_TUNING_RANGES.idlePollSeconds),
      progressRecountSeconds: parseDesktopUiSeconds(values.get(DESKTOP_UI_TUNING_KEYS.progressRecountSeconds), DESKTOP_UI_TUNING_RANGES.progressRecountSeconds),
      // Nhắc gia hạn: cùng câu đọc, thiếu dòng/sai định dạng = tắt (docs/RENEWAL_REMINDER_DESKTOP.md).
      renewalReminder: parseRenewalReminderSettings(values.get(RENEWAL_REMINDER_SETTING_KEY)),
      // Giới thiệu nhận hoa hồng: cùng câu đọc, thiếu dòng/sai JSON = ẩn mục menu (docs/AFF_PARTNER_DESKTOP.md).
      affPartnerAudience: parseAffPartnerAudience(values.get(AFF_PARTNER_SETTING_KEY)),
      // Form loại trừ gửi nhiều Zalo (V654): cùng câu đọc, thiếu dòng = off = form cũ.
      sendExclusionMultiAudience: parseSendExclusionMultiAudience(values.get(SEND_EXCLUSION_MULTI_SETTING_KEY)),
      // Chặn lưu nội dung sai cú pháp: cùng câu đọc, thiếu dòng = chặn. Tiến trình chính dùng mức này ở đường lưu.
      contentSyntaxGuard: setContentSyntaxGuardMode(values.get(CONTENT_SYNTAX_SETTING_KEY))
    }
  } catch { return { ...DEFAULT_DESKTOP_POLLING } }
}

function validateFilters(filters: DesktopCampaignPageQuery['filters']) {
  if (!filters || typeof filters !== 'object' || Array.isArray(filters)) throw new Error('Bộ lọc không hợp lệ.')
  if (filters.applyDisplaySettings !== undefined && typeof filters.applyDisplaySettings !== 'boolean') throw new Error('Bộ lọc hiển thị không hợp lệ.')
  for (const date of [filters.dateFrom, filters.dateTo]) {
    if (date && (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(Date.parse(date)) || new Date(date).toISOString().slice(0, 10) !== date)) throw new Error('Ngày lọc không hợp lệ.')
  }
  if (filters.dateFrom && filters.dateTo && filters.dateFrom > filters.dateTo) throw new Error('Khoảng ngày không hợp lệ.')
  for (const ids of [filters.accountIds, filters.actionIds, filters.platforms, filters.statuses]) {
    if (ids !== undefined && (!Array.isArray(ids) || ids.length > 10_000)) throw new Error('Bộ lọc quá lớn.')
  }
  if ((filters.search?.length || 0) > 500) throw new Error('Tên tìm kiếm quá dài.')
  if (filters.sort !== undefined && !isDesktopCampaignSort(filters.sort)) throw new Error('Cách sắp xếp không hợp lệ.')
  return filters
}

const isoOrNull = (value: unknown) => typeof value === 'string' && Number.isFinite(Date.parse(value)) ? new Date(value).toISOString() : null

export async function getDesktopCampaignPage(query: DesktopCampaignPageQuery, readOptions?: unknown): Promise<DesktopCampaignPage> {
  // Không gửi/không hợp lệ = null = đếm tiến độ mọi chiến dịch của trang như trước.
  const progress = normalizeDesktopCampaignPageReadOptions(readOptions)
  if (!Number.isInteger(query.page) || query.page < 1 || query.page > 100_000) throw new Error('Trang không hợp lệ.')
  if (query.drafts && (!Array.isArray(query.drafts) || query.drafts.length > 10_000)) throw new Error('Danh sách bản nháp quá lớn.')
  const { data, error } = await getSupabaseClient().rpc('aka_agent_desktop_campaign_page', {
    ...await scope(), p_filters: validateFilters(query.filters), p_page: query.page,
    p_selected_id: query.selectedId ?? null, p_drafts: (query.drafts ?? []).map(draft => ({
      id: draft.id, schedule: isoOrNull(draft.schedule),
      ...(typeof draft.actionId === 'string' ? { actionId: draft.actionId } : {}),
      // Mốc nháp cho cách sắp (V785): giờ lưu nháp cho Ngày tạo / Ngày cập nhật, tên cho Tên. DB cũ bỏ qua.
      ...(isoOrNull(draft.updatedAt) ? { updatedAt: isoOrNull(draft.updatedAt) } : {}),
      ...(typeof draft.name === 'string' && draft.name.trim() ? { name: draft.name.slice(0, 500) } : {})
    }))
  }).abortSignal(AbortSignal.timeout(60_000))
  if (error) throw new Error(`Không thể tải trang chiến dịch: ${error.message}`)
  const result = data as Omit<DesktopCampaignPage, 'items' | 'selected'> & { ids: number[]; selectedId: number | null }
  const ids = [...new Set([...result.ids, ...(result.selectedId ? [result.selectedId] : [])])]
  const rows = await listCampaignSummariesForPage(ids, result.extraAccounts, progress
    ? { mode: progress.progress, recountSeconds: progress.recountSeconds, selectedId: result.selectedId }
    : undefined)
  const byId = new Map(rows.map(row => [row.id, row]))
  return {
    displaySettings: result.displaySettings,
    configVersion: result.configVersion, page: result.page, pageSize: 100, total: result.total, campaignTotal: result.campaignTotal, order: result.order, actionOptions: result.actionOptions, runningCampaigns: result.runningCampaigns, extraAccounts: result.extraAccounts,
    items: result.ids.flatMap(id => byId.has(id) ? [byId.get(id)!] : []),
    selected: result.selectedId ? byId.get(result.selectedId) ?? null : null,
    // DB đã có V785 mới trả hai trường này; thiếu thì app khoá ô Sắp xếp và ẩn "Hoạt động…" của tài khoản.
    ...(isDesktopCampaignSort(result.sort) ? { sort: result.sort } : {}),
    ...(Array.isArray(result.accountActivity) ? { accountActivity: result.accountActivity } : {})
  }
}

export async function getDesktopCampaignSelection(query: DesktopCampaignSelectionQuery): Promise<DesktopCampaignSelection[]> {
  if (query.ids && (!Array.isArray(query.ids) || query.ids.length > 500)) throw new Error('Tối đa 500 ID mỗi lượt.')
  const { data, error } = await getSupabaseClient().rpc('aka_agent_desktop_campaign_page', {
    ...await scope(), p_filters: validateFilters(query.filters), p_selection: true,
    p_ids: query.ids ?? null, p_after_id: query.afterId ?? 0
  }).abortSignal(AbortSignal.timeout(60_000))
  if (error) throw new Error(`Không thể đọc lựa chọn chiến dịch: ${error.message}`)
  return data.items
}

export async function getDesktopAccountSnapshot(version?: string): Promise<DesktopAccountSnapshot> {
  if (version !== undefined && !/^[a-f0-9]{32}$/.test(version)) throw new Error('Phiên bản tài khoản không hợp lệ.')
  const { data, error } = await getSupabaseClient().rpc('aka_agent_desktop_account_snapshot', {
    ...await scope(), p_catalog_version: version ?? null
  }).abortSignal(AbortSignal.timeout(60_000))
  if (error) throw new Error(`Không thể tải tài khoản: ${error.message}`)
  const rows: Array<Record<string, unknown>> | null = data.catalog === null ? null : data.catalog
  if (rows) await attachWebSites(rows)
  return {
    version: data.version, states: data.states,
    catalog: rows === null ? null : rows.map(row => mapAccountFromDB(row))
  }
}

/**
 * V738: hàm snapshot của DB không trả trang của tài khoản Website (auto_accounts.web_site), thiếu thì tab Trình duyệt mở trang quét data
 * thay vì trang đăng tin và form đăng tin không có tài khoản để chọn. Đọc thêm một lần cho các tài khoản Website khi danh sách đổi (trang chỉ
 * đặt lúc tạo tài khoản nên phiên bản danh sách không cần tính cột này). Đọc lỗi thì giữ như cũ.
 */
async function attachWebSites(rows: Array<Record<string, unknown>>): Promise<void> {
  const ids = rows.filter(row => row.flatform_type === 'web' && Number.isSafeInteger(Number(row.id))).map(row => Number(row.id))
  if (!ids.length || !isListingPostDbReady()) return
  try {
    const { data, error } = await getSupabaseClient().from('auto_accounts').select('id, web_site').in('id', ids)
      .abortSignal(AbortSignal.timeout(15_000))
    if (error) throw new Error(error.message)
    const sites = new Map((data || []).map(row => [Number(row.id), row.web_site]))
    for (const row of rows) if (sites.has(Number(row.id))) row.web_site = sites.get(Number(row.id)) ?? null
  } catch (error) {
    console.warn('[DesktopUi] không đọc được trang của tài khoản Website:', error instanceof Error ? error.message : error)
  }
}

export async function getDesktopCampaignSources(id: number): Promise<number[]> {
  if (!Number.isSafeInteger(id) || id <= 0) throw new Error('ID chiến dịch không hợp lệ.')
  const user = requireCurrentUser()
  const entitlements = await loadCurrentUserEffectiveEntitlements()
  if (!entitlements.facebookCore) return []
  const targetFields: Record<string, string> = {
    facebook_message_uid: 'findUidTargetCampaignIds', facebook_comment_seeding_post: 'findPostLinkTargetCampaignIds',
    zalo_message_phone: 'findPhoneZaloMessagePhoneTargetCampaignIds', zalo_join_group_link: 'findZaloGroupLinkJoinTargetCampaignIds',
    facebook_group_post: 'findFacebookGroupPostTargetCampaignIds', facebook_comment_seeding: 'findFacebookGroupCommentTargetCampaignIds',
    facebook_join_group: 'findFacebookGroupJoinTargetCampaignIds'
  }
  const { data: target, error: targetError } = await getSupabaseClient().from('auto_campaigns').select('action_id')
    .eq('id', id).eq('staff_id', user.staffId).eq('organization_id', user.organizationId).eq('is_delete', false)
    .abortSignal(AbortSignal.timeout(60_000)).maybeSingle()
  if (targetError) throw new Error(`Không thể tải chiến dịch liên kết: ${targetError.message}`)
  const field = target && targetFields[target.action_id]
  if (!field) return []
  const ids: number[] = []
  let afterId = 0
  while (true) {
    const { data, error } = await getSupabaseClient().from('auto_campaigns').select('id')
      .eq('staff_id', user.staffId).eq('organization_id', user.organizationId).eq('is_delete', false)
      .in('action_id', ['facebook_find_data_group', 'facebook_find_data_search'])
      // extra_settings is jsonb: .contains(col, [id]) would send the Postgres array
      // literal cs.{id}, which PostgREST rejects with 400. Send JSON literals and
      // match IDs stored as numbers or strings, like hasPendingFindDataSource.
      .or(`extra_settings->${field}.cs.${JSON.stringify([id])},extra_settings->${field}.cs.${JSON.stringify([String(id)])}`)
      .gt('id', afterId).order('id').limit(1000).abortSignal(AbortSignal.timeout(60_000))
    if (error) throw new Error(`Không thể tải chiến dịch nguồn: ${error.message}`)
    if (!data?.length) return ids
    ids.push(...data.map(row => Number(row.id)))
    afterId = ids[ids.length - 1]
  }
}

function validateCampaignId(id: number): void {
  if (!Number.isSafeInteger(id) || id <= 0) throw new Error('ID chiến dịch không hợp lệ.')
}

export async function getDesktopCampaignConfig(id: number): Promise<CampaignConfig | null> {
  validateCampaignId(id)
  const context = await scope()
  const { data, error } = await getSupabaseClient().rpc('aka_agent_desktop_campaign_detail', {
    ...context, p_campaign_id: id, p_part: 'config'
  }).abortSignal(AbortSignal.timeout(60_000))
  if (error) throw new Error(`Không thể tải cấu hình chiến dịch: ${error.message}`)
  if (!data) return null
  const config = { ...mapCampaignConfigFromDB(data.row), readVersion: data.version }
  const rows = await attachCampaignSecondaryAccountNames([config], context.p_staff_id, context.p_organization_id)
  return (await attachCampaignDataGroupSourceSummaries(rows))[0]
}

/** Read compatibility text only on request; new UI uses row cursors. */
export async function getDesktopCampaignLog(id: number): Promise<CampaignLogSnapshot | null> {
  validateCampaignId(id)
  const { data, error } = await getSupabaseClient().rpc('aka_agent_desktop_campaign_logs', {
    ...await scope(), p_campaign_id: id, p_options: { legacy: true }
  }).abortSignal(AbortSignal.timeout(15_000))
  if (error) throw new Error(`Không thể tải lịch sử chiến dịch: ${error.message}`)
  return data
}

export async function getDesktopCampaignLogs(id: number, query: CampaignHistoryQuery = {}): Promise<CampaignHistoryPage | null> {
  validateCampaignId(id)
  const { data, error } = await getSupabaseClient().rpc('aka_agent_desktop_campaign_logs', {
    ...await scope(), p_campaign_id: id, p_options: validateHistoryQuery(query)
  }).abortSignal(AbortSignal.timeout(15_000))
  if (error) throw new Error(`Không thể tải lịch sử chiến dịch: ${error.message}`)
  return data
}
