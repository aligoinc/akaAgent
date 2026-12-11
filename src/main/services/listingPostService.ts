/**
 * Form Đăng tin BĐS (V738, đợt 1): lưu = một tin gốc + mỗi tài khoản đã chọn một chiến dịch web_post_<trang> cùng group_id, mỗi
 * chiến dịch một dòng data `listing:<mã tin gốc>`. Bấm Lưu lại sau khi lưu dở (cùng requestId / groupId) chỉ tạo phần còn thiếu.
 * Sửa tin đã lưu (đợt 2, mục 3.8): một chiến dịch hoặc cả nhóm (updateListingPost); chiến dịch đã chạy tin không đổi theo.
 * DB đã có bộ chạy đăng tin (web_post.campaigns.autoPost, V740) và trang đã có block: chiến dịch lưu "chờ xử lý", bộ lập lịch đăng theo lịch.
 * Chưa có: lưu ở trạng thái tạm dừng kèm ghi chú (như đợt 1; bộ lập lịch bỏ qua, xem webEngineSupport).
 * Phương án docs/BDS_LISTING_POST_PLAN.md mục 3.7.
 */
import { getSupabaseClient } from '../data/supabaseClient'
import { requireCurrentUser } from '../data/currentUser'
import * as accountRepo from '../data/repositories/accountRepository'
import * as campaignRepo from '../data/repositories/campaignRepository'
import { createListingPost, getListingSiteSpecs, listListingReviews } from '../data/repositories/listingPostRepository'
import { LISTING_REVIEW_STATUS_LABELS } from '../../shared/listingPostReview'
import {
  LISTING_EDIT_TEXT, defaultListingSiteSettings, getListingSiteByActionId, isListingSite, listingCampaignName, listingInputUid,
  listingMemberState, listingPostActionId, listingSaveBlockers, listingValue, resolveListingSiteValues,
  LISTING_CAMPAIGN_INDEX_MAX, LISTING_SITE_LABELS, type ListingCampaignIndexItem, type ListingHistoryItem, type ListingHistoryRequest,
  type ListingCampaignSettings, type ListingDraft, type ListingGroupInfo, type ListingGroupMember, type ListingSaveRequest, type ListingSaveResult,
  type ListingSite, type ListingSiteOverrides, type ListingSiteSettings, type ListingSiteSpec, type ListingUpdateRequest, type ListingUpdateResult
} from '../../shared/listingPost'
import { LISTING_POST_RUNNABLE_SITES } from '../../shared/listingPostRun'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
// Câu anh duyệt 09/12/2026.
export const LISTING_SAVED_NOTE = 'Hệ thống chưa bật tự đăng tin. Tin đã lưu sẽ được đăng khi bật.'

export class ListingSaveError extends Error {}

function scheduleIso(request: Pick<ListingSaveRequest, 'schedule'>, now: Date): string {
  if (request.schedule?.mode === 'at') {
    const at = Date.parse(String(request.schedule.at || ''))
    if (!Number.isFinite(at)) throw new ListingSaveError('Giờ hẹn đăng tin không hợp lệ.')
    if (at < now.getTime() - 60_000) throw new ListingSaveError('Giờ hẹn đăng tin đã qua.')
    return new Date(at).toISOString()
  }
  return now.toISOString()
}

/** Tiêu đề dùng cho tên chiến dịch: tiêu đề sửa riêng của trang nếu có, không thì tiêu đề tin gốc. */
function siteTitle(request: Pick<ListingSaveRequest, 'draft' | 'overrides'>, site: ListingSite): string {
  const override = request.overrides?.[site]?.title
  return String(override ?? listingValue(request.draft, 'title') ?? '').trim()
}

type Account = NonNullable<Awaited<ReturnType<typeof accountRepo.getAccount>>>
type ListingTargetInput = { site: ListingSite; accountId: number }
type ListingContent = Pick<ListingSaveRequest, 'draft' | 'targets' | 'overrides' | 'settings' | 'schedule'>

/** Kiểm tin + tài khoản đích chung cho Lưu và Lưu thay đổi. Bộ kiểm của code là chốt cuối (AI báo "đủ" nhầm thì tin thiếu ô vẫn không lưu). */
function checkListingContent(request: ListingContent): { targets: ListingTargetInput[]; specs: Partial<Record<ListingSite, ListingSiteSpec>> } {
  const user = requireCurrentUser()
  if (user.webPostEnabled !== true) throw new ListingSaveError('Tính năng này chưa được kích hoạt hoặc đã hết hạn.')
  if (!request.draft || request.draft.version !== 1 || typeof request.draft.fields !== 'object' || !Array.isArray(request.draft.photos)) {
    throw new ListingSaveError('Dữ liệu tin đăng không hợp lệ.')
  }
  const targets = (Array.isArray(request.targets) ? request.targets : [])
    .map(target => ({ site: target?.site, accountId: Math.floor(Number(target?.accountId)) }))
    .filter((target): target is ListingTargetInput => isListingSite(target.site) && Number.isSafeInteger(target.accountId) && target.accountId > 0)
  if (targets.length !== (request.targets || []).length) throw new ListingSaveError('Tài khoản đăng tin không hợp lệ.')
  if (new Set(targets.map(target => target.site)).size !== targets.length) throw new ListingSaveError('Mỗi trang chỉ chọn một tài khoản.')
  const specs = getListingSiteSpecs()
  const blockers = listingSaveBlockers({ draft: request.draft, targets, specs, overrides: request.overrides || {}, settings: request.settings || {}, openItems: [] })
  if (blockers.reasons.length) throw new ListingSaveError(blockers.reasons[0])
  return { targets, specs }
}

/** Tài khoản phải là tài khoản Website của đúng trang, thuộc nhân viên đang đăng nhập. */
export async function loadTargetAccounts(targets: readonly ListingTargetInput[]): Promise<Map<number, Account>> {
  const accounts = new Map<number, Account>()
  for (const target of targets) {
    const account = await accountRepo.getAccount(target.accountId)
    if (!account || account.flatformType !== 'web' || account.webSite !== target.site || account.isDelete) {
      throw new ListingSaveError('Tài khoản đã chọn không còn dùng được để đăng tin. Vui lòng chọn lại.')
    }
    accounts.set(target.accountId, account)
  }
  return accounts
}

function listingCampaignSettings(site: ListingSite, groupId: string, listingPostId: number, spec: ListingSiteSpec, request: Pick<ListingContent, 'overrides' | 'settings'>): ListingCampaignSettings {
  return {
    site,
    groupId,
    listingPostId,
    specVersion: spec.version,
    overrides: request.overrides?.[site] ?? {},
    settings: request.settings?.[site] ?? defaultListingSiteSettings(spec)
  }
}

function listingInputName(draft: ListingDraft, spec: ListingSiteSpec, overrides: ListingSiteOverrides | undefined, fallback: string): string {
  const values = Object.fromEntries(resolveListingSiteValues(draft, spec, overrides).map(item => [item.key, item.value]))
  return String(values.title ?? fallback).slice(0, 200)
}

/** Dòng data của tin: thiếu thì thêm (lần lưu trước có thể dừng giữa lúc tạo chiến dịch và thêm dòng). */
async function ensureListingInputRow(campaignId: number, listingPostId: number, name: string): Promise<void> {
  const { count, error } = await getSupabaseClient()
    .from('auto_campaign_input_data')
    .select('id', { count: 'exact', head: true })
    .eq('campaign_id', campaignId)
    .eq('is_delete', false)
  if (error) throw new ListingSaveError('Không kiểm được dữ liệu của chiến dịch. Vui lòng bấm Lưu lại.')
  if (!count) {
    await campaignRepo.createCampaignInputDataBatch([{ campaignId, uid: listingInputUid(listingPostId), name, status: 'chờ xử lý' }])
  }
}

/**
 * Tạo chiến dịch đăng tin cho một tài khoản ở trạng thái tạm dừng (chiến dịch "chờ xử lý" chưa có dòng data thì bộ lập lịch có thể nhận rồi
 * đóng "hoàn thành" vì hết data), thêm dòng data, rồi bật chạy nếu đã có tự đăng.
 */
async function createListingCampaign(input: {
  target: ListingTargetInput; account: Account; spec: ListingSiteSpec; groupId: string; listingPostId: number; title: string
  content: Pick<ListingContent, 'draft' | 'overrides' | 'settings'>; schedule: string; onCreated(id: number): void
}): Promise<number> {
  const user = requireCurrentUser()
  const { target, spec, content } = input
  const runnable = user.webPostAutoPost === true && LISTING_POST_RUNNABLE_SITES.includes(target.site)
  const campaign = await campaignRepo.createCampaign({
    name: listingCampaignName(siteTitle(content, target.site), target.site, input.account.name),
    actionId: listingPostActionId(target.site),
    accountId: target.accountId,
    status: 'tạm dừng',
    note: runnable ? null : LISTING_SAVED_NOTE,
    schedule: input.schedule,
    originalSchedule: input.schedule,
    scheduleType: 'daily',
    scheduleEndDate: null,
    continueNextDay: false,
    refreshData: false,
    content: '',
    extraSettings: { listingPost: listingCampaignSettings(target.site, input.groupId, input.listingPostId, spec, content) }
  })
  input.onCreated(campaign.id)
  await ensureListingInputRow(campaign.id, input.listingPostId, listingInputName(content.draft, spec, content.overrides?.[target.site], input.title))
  if (runnable) await resumeListingCampaign(campaign.id, target.accountId)
  return campaign.id
}

export async function resumeListingCampaign(campaignId: number, accountId: number): Promise<boolean> {
  const resumed = await campaignRepo.setDesktopCampaignStatusV2(campaignId, accountId, 'chờ xử lý').catch(error => {
    console.warn('[listing-post] Chưa bật được chiến dịch', campaignId, error instanceof Error ? error.message : error)
    return null
  })
  if (resumed && !resumed.ok) console.warn('[listing-post] Chưa bật được chiến dịch', campaignId, resumed.reason)
  return resumed?.ok === true
}

export async function saveListingPost(request: ListingSaveRequest, now = new Date()): Promise<ListingSaveResult> {
  if (!UUID.test(String(request.requestId)) || !UUID.test(String(request.groupId))) throw new ListingSaveError('Yêu cầu lưu không hợp lệ.')
  const { targets, specs } = checkListingContent(request)
  const schedule = scheduleIso(request, now)
  const accounts = await loadTargetAccounts(targets)

  const title = String(listingValue(request.draft, 'title') ?? '').trim()
  const listing = await createListingPost({ requestId: request.requestId, groupId: request.groupId, draft: request.draft, media: request.draft.photos, title })

  // Chiến dịch đã tạo ở lần lưu trước (cùng nhóm): không tạo lại.
  const existing = new Map<string, number>()
  for (const row of await readGroupCampaigns(listing.groupId)) existing.set(`${row.account_id}:${row.action_id}`, Number(row.id))

  const campaigns: ListingSaveResult['campaigns'] = []
  // Lưu hỏng giữa chừng: gỡ các chiến dịch vừa tạo ở lần này (xoá mềm) để lần lưu lại không để lại chiến dịch dở với nội dung cũ.
  const createdNow: number[] = []
  try {
    for (const target of targets) {
      const spec = specs[target.site]!
      const campaignId = existing.get(`${target.accountId}:${listingPostActionId(target.site)}`)
      if (campaignId === undefined) {
        const id = await createListingCampaign({
          target, account: accounts.get(target.accountId)!, spec, groupId: listing.groupId, listingPostId: listing.id, title,
          content: request, schedule, onCreated: created => createdNow.push(created)
        })
        campaigns.push({ campaignId: id, accountId: target.accountId, site: target.site, created: true })
      } else {
        await ensureListingInputRow(campaignId, listing.id, listingInputName(request.draft, spec, request.overrides?.[target.site], title))
        campaigns.push({ campaignId, accountId: target.accountId, site: target.site, created: false })
      }
    }
  } catch (error) {
    await removeCampaigns(createdNow)
    if (error instanceof ListingSaveError) throw error
    throw new ListingSaveError(error instanceof Error && error.message ? error.message : 'Lưu chưa xong. Vui lòng bấm Lưu lại.')
  }
  return { listingPostId: listing.id, groupId: listing.groupId, campaigns }
}

export async function removeCampaigns(ids: readonly number[]): Promise<void> {
  for (const id of ids) {
    try { await campaignRepo.deleteCampaign(id) } catch (cleanupError) {
      console.warn('[listing-post] Không gỡ được chiến dịch lưu dở', id, cleanupError instanceof Error ? cleanupError.message : cleanupError)
    }
  }
}

export interface GroupCampaignRow {
  id: number
  account_id: number
  action_id: string
  status: string
  note: string | null
  schedule: string | null
  extra_settings: Record<string, unknown> | null
}

/** Chiến dịch đăng tin (chưa xoá) của nhân viên đang đăng nhập trong một nhóm. */
export async function readGroupCampaigns(groupId: string): Promise<GroupCampaignRow[]> {
  const user = requireCurrentUser()
  const { data, error } = await getSupabaseClient()
    .from('auto_campaigns')
    .select('id, account_id, action_id, status, note, schedule, extra_settings')
    .eq('staff_id', user.staffId)
    .eq('organization_id', user.organizationId)
    .eq('is_delete', false)
    .eq('extra_settings->listingPost->>groupId', groupId)
    .order('id')
  if (error) throw new ListingSaveError('Không đọc được chiến dịch đã lưu. Vui lòng thử lại.')
  return ((data || []) as GroupCampaignRow[]).filter(row => getListingSiteByActionId(String(row.action_id)) !== null)
}

/** Trạng thái dòng data (chưa xoá) của các chiến dịch. */
async function readInputRows(campaignIds: readonly number[]): Promise<Map<number, Array<{ id: number; status: string; uid: string | null }>>> {
  const out = new Map<number, Array<{ id: number; status: string; uid: string | null }>>()
  if (!campaignIds.length) return out
  const { data, error } = await getSupabaseClient()
    .from('auto_campaign_input_data')
    .select('id, campaign_id, status, uid')
    .in('campaign_id', [...campaignIds])
    .eq('is_delete', false)
    .order('id')
    .limit(500)
  if (error) throw new ListingSaveError('Không kiểm được dữ liệu của chiến dịch. Vui lòng thử lại.')
  for (const row of data || []) {
    const list = out.get(Number(row.campaign_id)) ?? []
    list.push({ id: Number(row.id), status: String(row.status || ''), uid: row.uid == null ? null : String(row.uid) })
    out.set(Number(row.campaign_id), list)
  }
  return out
}

function settingsOfRow(row: GroupCampaignRow): ListingCampaignSettings | null {
  const value = (row.extra_settings || {}).listingPost
  if (!value || typeof value !== 'object') return null
  const settings = value as ListingCampaignSettings
  const site = getListingSiteByActionId(String(row.action_id))
  if (!site || settings.site !== site || !Number.isSafeInteger(Number(settings.listingPostId))) return null
  return settings
}

/**
 * Tin cùng tiêu đề tài khoản này đã đăng / đang chờ đăng lên trang (form báo, không chặn lưu). So theo tên chiến dịch ("<tiêu đề> · <trang> · …",
 * listingCampaignName) của chiến dịch đăng tin chưa xoá; đã đăng = có dòng theo dõi Quản lý tin (review_list). Bỏ nhóm đang sửa.
 */
export async function findListingHistory(input: ListingHistoryRequest): Promise<ListingHistoryItem[]> {
  const user = requireCurrentUser()
  const head = String(input.title || '').trim().replace(/\s+/g, ' ').slice(0, 80)
  const targets = (Array.isArray(input.targets) ? input.targets : [])
    .filter(target => isListingSite(target.site) && Number.isSafeInteger(Number(target.accountId)) && Number(target.accountId) > 0).slice(0, 10)
  if (head.length < 10 || !targets.length) return []
  const wanted = new Set(targets.map(target => `${target.site}:${Number(target.accountId)}`))
  const escapeLike = (text: string) => text.replace(/[\\%_]/g, char => `\\${char}`)
  const { data, error } = await getSupabaseClient()
    .from('auto_campaigns')
    .select('id, account_id, action_id, status, name, created_at, extra_settings')
    .eq('staff_id', user.staffId)
    .eq('organization_id', user.organizationId)
    .eq('is_delete', false)
    .in('action_id', Array.from(new Set(targets.map(target => listingPostActionId(target.site)))))
    .in('account_id', Array.from(new Set(targets.map(target => Number(target.accountId)))))
    .like('name', `${escapeLike(head)} · %`)
    .order('id', { ascending: false })
    .limit(20)
  if (error) throw new ListingSaveError('Không đọc được tin đã đăng. Vui lòng thử lại.')
  const exclude = String(input.excludeGroupId || '')
  const rows = ((data || []) as Array<GroupCampaignRow & { name: string; created_at: string }>).filter(row => {
    const site = getListingSiteByActionId(String(row.action_id))
    if (!site || !wanted.has(`${site}:${Number(row.account_id)}`)) return false
    if (!String(row.name || '').startsWith(`${head} · ${LISTING_SITE_LABELS[site]} · `)) return false
    return !exclude || String((row.extra_settings as Record<string, any> | null)?.listingPost?.groupId || '') !== exclude
  })
  if (!rows.length) return []
  const reviews = await listListingReviews(rows.map(row => Number(row.id))).catch(() => [])
  const out: ListingHistoryItem[] = []
  for (const row of rows) {
    const site = getListingSiteByActionId(String(row.action_id))!
    const review = reviews.filter(item => item.campaignId === Number(row.id)).sort((a, b) => b.id - a.id)[0]
    // Tin đã đăng mà trang đã gỡ / không còn thì không tính.
    if (review && (review.status === 'deleted' || review.status === 'missing' || review.status === 'expired')) continue
    const queued = row.status === 'chờ xử lý' || row.status === 'đang chạy'
    if (!review && !queued) continue
    out.push({ site, accountId: Number(row.account_id), campaignId: Number(row.id), posted: !!review, postedAt: review ? review.postedAt : null,
      link: review ? review.link : null })
  }
  return out
}

/** Nhóm của một chiến dịch đăng tin: các chiến dịch tạo cùng lúc, chiến dịch nào còn sửa được. */
/**
 * Nhóm tin và trạng thái trên trang của các chiến dịch đăng tin (danh sách chiến dịch gom dòng theo nhóm tin). Chỉ đọc chiến dịch của nhân viên
 * đang đăng nhập; trạng thái duyệt đọc theo lô 50 chiến dịch, đọc lỗi thì bỏ qua phần này.
 */
export async function indexListingCampaigns(campaignIds: readonly number[]): Promise<ListingCampaignIndexItem[]> {
  const ids = Array.from(new Set(campaignIds.map(id => Math.floor(Number(id))).filter(id => Number.isSafeInteger(id) && id > 0))).slice(0, LISTING_CAMPAIGN_INDEX_MAX)
  if (!ids.length) return []
  const user = requireCurrentUser()
  const { data, error } = await getSupabaseClient()
    .from('auto_campaigns')
    .select('id, action_id, created_at, groupId:extra_settings->listingPost->>groupId, source:extra_settings->listingPost->>source')
    .eq('staff_id', user.staffId)
    .eq('organization_id', user.organizationId)
    .in('id', ids)
  if (error) throw new ListingSaveError('Không đọc được chiến dịch đăng tin. Vui lòng thử lại.')
  const rows = ((data || []) as Array<{ id: number; action_id: string; created_at: string; groupId: string | null; source: string | null }>)
    .filter(row => getListingSiteByActionId(String(row.action_id)) !== null)
  const reviews: Awaited<ReturnType<typeof listListingReviews>> = []
  for (let i = 0; i < rows.length; i += 50) {
    reviews.push(...await listListingReviews(rows.slice(i, i + 50).map(row => Number(row.id))).catch(() => []))
  }
  return rows.map(row => {
    const latest = reviews.filter(item => item.campaignId === Number(row.id)).sort((a, b) => b.postedAt.localeCompare(a.postedAt))[0]
    const groupId = String(row.groupId || '')
    return {
      campaignId: Number(row.id),
      groupId: UUID.test(groupId) ? groupId : null,
      source: row.source === 'true',
      createdAt: String(row.created_at || ''),
      review: latest ? { status: latest.status, label: LISTING_REVIEW_STATUS_LABELS[latest.status], link: latest.link, reason: latest.reason } : null
    }
  })
}

export async function getListingGroup(campaignId: number): Promise<ListingGroupInfo> {
  const id = Math.floor(Number(campaignId))
  if (!Number.isSafeInteger(id) || id <= 0) throw new ListingSaveError('Chiến dịch không hợp lệ.')
  const opened = await campaignRepo.getCampaign(id)
  const groupId = opened && !opened.isDelete ? String((opened.extraSettings as Record<string, any> | undefined)?.listingPost?.groupId || '') : ''
  if (!UUID.test(groupId)) throw new ListingSaveError('Chiến dịch này không có tin đăng.')
  const rows = await readGroupCampaigns(groupId)
  if (!rows.some(row => Number(row.id) === id)) throw new ListingSaveError('Không tìm thấy chiến dịch đăng tin này.')
  const inputs = await readInputRows(rows.map(row => Number(row.id)))
  const specs = getListingSiteSpecs()
  const members: ListingGroupMember[] = []
  for (const row of rows) {
    const settings = settingsOfRow(row)
    const site = getListingSiteByActionId(String(row.action_id))
    if (!settings || !site) continue
    const state = listingMemberState(String(row.status || ''), (inputs.get(Number(row.id)) ?? []).map(item => item.status))
    const spec = specs[site]
    members.push({
      campaignId: Number(row.id),
      site,
      accountId: Number(row.account_id),
      status: String(row.status || ''),
      state,
      reason: state === 'locked' ? LISTING_EDIT_TEXT.locked : state === 'busy' ? LISTING_EDIT_TEXT.busy : null,
      listingPostId: Number(settings.listingPostId),
      overrides: settings.overrides || {},
      settings: (settings.settings as ListingSiteSettings | undefined) ?? (spec ? defaultListingSiteSettings(spec) : settings.settings),
      schedule: row.schedule ?? null
    })
  }
  // Trạng thái duyệt của tin đã đăng (đọc lại Quản lý tin theo lịch): không đọc được thì form vẫn mở, chỉ không hiện dòng này.
  const reviews = await listListingReviews(members.map(member => member.campaignId)).catch(() => [])
  for (const member of members) {
    const latest = reviews.filter(row => row.campaignId === member.campaignId).sort((a, b) => b.postedAt.localeCompare(a.postedAt))[0]
    member.review = latest ? { listingId: latest.listingId, status: latest.status, label: LISTING_REVIEW_STATUS_LABELS[latest.status], link: latest.link,
      reason: latest.reason, checkedAt: latest.checkedAt } : null
  }
  return { groupId, campaignId: id, members }
}

/**
 * Lưu thay đổi của tin đã lưu: một chiến dịch hoặc cả nhóm. Nội dung mới thành một tin gốc mới (cùng nhóm); chiến dịch sửa được trỏ sang
 * tin mới, chiến dịch đã chạy tin giữ tin cũ (lịch sử đúng với tin đã đăng). Chiến dịch "chờ xử lý" được tạm dừng trước khi sửa rồi bật lại;
 * đang đăng thì bỏ qua. Sửa cả nhóm được thêm trang chưa có trong nhóm (thêm chiến dịch), không bỏ / đổi tài khoản của chiến dịch đã có.
 */
export async function updateListingPost(request: ListingUpdateRequest, now = new Date()): Promise<ListingUpdateResult> {
  if (!UUID.test(String(request.requestId)) || (request.scope !== 'one' && request.scope !== 'group')) throw new ListingSaveError('Yêu cầu lưu không hợp lệ.')
  const { targets, specs } = checkListingContent(request)
  const schedule = scheduleIso(request, now)
  const group = await getListingGroup(request.campaignId)
  const opened = group.members.find(member => member.campaignId === group.campaignId)
  if (!opened) throw new ListingSaveError('Không tìm thấy chiến dịch đăng tin này.')
  if (opened.state !== 'editable' && request.scope === 'one') throw new ListingSaveError(opened.reason || LISTING_EDIT_TEXT.locked)

  const members = request.scope === 'one' ? [opened] : group.members
  const bySite = new Map(group.members.map(member => [member.site, member]))
  const editable = members.filter(member => member.state === 'editable')
  // Đích gửi lên phải đúng chiến dịch sửa được (cùng trang, cùng tài khoản); sửa cả nhóm thêm được trang chưa có chiến dịch nào trong nhóm.
  const added: ListingTargetInput[] = []
  if (request.scope === 'one' && targets.some(target => target.site !== opened.site)) throw new ListingSaveError('Sửa một chiến dịch không thêm được trang khác.')
  for (const target of targets) {
    const member = bySite.get(target.site)
    if (member) {
      if (member.accountId !== target.accountId || !members.includes(member) || member.state === 'locked') {
        throw new ListingSaveError('Không đổi được tài khoản của chiến dịch đã lưu. Vui lòng mở lại form sửa.')
      }
    } else {
      added.push(target)
    }
  }
  for (const member of editable) {
    if (!targets.some(target => target.site === member.site)) throw new ListingSaveError('Thiếu thông tin của chiến dịch cần sửa. Vui lòng mở lại form sửa.')
  }
  if (!editable.length && !added.length) throw new ListingSaveError(opened.reason || LISTING_EDIT_TEXT.locked)
  const accounts = await loadTargetAccounts(targets)

  const title = String(listingValue(request.draft, 'title') ?? '').trim()
  const listing = await createListingPost({ requestId: request.requestId, groupId: group.groupId, draft: request.draft, media: request.draft.photos, title })
  const result: ListingUpdateResult['campaigns'] = []
  for (const member of members) {
    if (member.state !== 'editable') {
      result.push({ campaignId: member.campaignId, accountId: member.accountId, site: member.site, result: member.state, reason: member.reason })
      continue
    }
    result.push(await updateListingCampaign({
      member, spec: specs[member.site]!, account: accounts.get(member.accountId)!, listingPostId: listing.id, groupId: group.groupId,
      title, content: request, schedule
    }))
  }
  const createdNow: number[] = []
  try {
    for (const target of added) {
      const id = await createListingCampaign({
        target, account: accounts.get(target.accountId)!, spec: specs[target.site]!, groupId: group.groupId, listingPostId: listing.id, title,
        content: request, schedule, onCreated: created => createdNow.push(created)
      })
      result.push({ campaignId: id, accountId: target.accountId, site: target.site, result: 'created', reason: null })
    }
  } catch (error) {
    await removeCampaigns(createdNow)
    if (error instanceof ListingSaveError) throw error
    throw new ListingSaveError(error instanceof Error && error.message ? error.message : 'Lưu chưa xong. Vui lòng bấm Lưu lại.')
  }
  return { listingPostId: listing.id, groupId: group.groupId, campaigns: result }
}

async function updateListingCampaign(input: {
  member: ListingGroupMember; spec: ListingSiteSpec; account: Account; listingPostId: number; groupId: string; title: string
  content: Pick<ListingContent, 'draft' | 'overrides' | 'settings'>; schedule: string
}): Promise<ListingUpdateResult['campaigns'][number]> {
  const { member, spec, content } = input
  const base = { campaignId: member.campaignId, accountId: member.accountId, site: member.site }
  const wasPending = member.status === 'chờ xử lý'
  if (wasPending) {
    // Tạm dừng trước khi sửa: bộ lập lịch đang nhận đúng chiến dịch này thì DB từ chối (runtime_busy), coi như đang đăng.
    const paused = await campaignRepo.setDesktopCampaignStatusV2(member.campaignId, member.accountId, 'tạm dừng').catch(() => null)
    if (!paused?.ok) return { ...base, result: 'busy', reason: LISTING_EDIT_TEXT.busy }
  }
  // Đọc lại sau khi tạm dừng: tin có thể vừa chạy xong giữa lúc khách mở form và lúc bấm Lưu.
  const rows = (await readInputRows([member.campaignId])).get(member.campaignId) ?? []
  const fresh = await campaignRepo.getCampaign(member.campaignId)
  const state = fresh && !fresh.isDelete ? listingMemberState(String(fresh.status || ''), rows.map(row => row.status)) : 'locked'
  if (state !== 'editable' || fresh?.status !== 'tạm dừng') {
    // Mình đã tạm dừng thì trả lại "chờ xử lý" (tin vừa chạy xong thì bộ lập lịch tự đóng chiến dịch như thường).
    if (wasPending && fresh?.status === 'tạm dừng') await resumeListingCampaign(member.campaignId, member.accountId)
    return { ...base, result: state === 'busy' ? 'busy' : 'locked', reason: state === 'busy' ? LISTING_EDIT_TEXT.busy : LISTING_EDIT_TEXT.locked }
  }
  const extra = (fresh.extraSettings || {}) as Record<string, unknown>
  await campaignRepo.updateCampaign(member.campaignId, {
    name: listingCampaignName(siteTitle(content, member.site), member.site, input.account.name),
    schedule: input.schedule,
    originalSchedule: input.schedule,
    extraSettings: { ...extra, listingPost: listingCampaignSettings(member.site, input.groupId, input.listingPostId, spec, content) }
  } as Parameters<typeof campaignRepo.updateCampaign>[1], true)
  const name = listingInputName(content.draft, spec, content.overrides?.[member.site], input.title)
  const uid = listingInputUid(input.listingPostId)
  if (rows.length) {
    for (const row of rows) if (row.uid !== uid) await campaignRepo.updateCampaignInputData(row.id, { uid, name })
  } else {
    await ensureListingInputRow(member.campaignId, input.listingPostId, name)
  }
  if (wasPending && !(await resumeListingCampaign(member.campaignId, member.accountId))) {
    return { ...base, result: 'updated', reason: LISTING_EDIT_TEXT.resumeFailed }
  }
  return { ...base, result: 'updated', reason: null }
}
