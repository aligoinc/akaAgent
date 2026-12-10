/**
 * Copy từ nguồn (Đăng tin BĐS đợt 4, docs/BDS_LISTING_POST_DOT4.md): kiểm nguồn trong form, lưu nguồn + chiến dịch của từng tài khoản, lượt lấy
 * tin theo lịch (đọc trang nguồn → tin chưa lấy, mới nhất trước → đọc từng tin + AI đọc → tin gốc → chờ duyệt / đưa vào hàng đăng), duyệt / bỏ tin.
 *
 * Gọi DB mỗi lượt: due (bộ hẹn giờ), seen theo lô 200 khoá, đọc chiến dịch của nhóm một lần, item_save mỗi tin, run_done một lần.
 */
import {
  LISTING_SITE_LABELS, applyListingAiTurnResult, defaultListingSiteSettings, emptyListingDraft, getListingSiteByActionId,
  listingCampaignName, listingInputUid, listingLinkSourceName, listingLinkSourceText, listingPostActionId, setListingFieldByUser, validateListingForSite,
  type ListingCampaignSettings, type ListingDraft, type ListingLinkReadResult, type ListingPhoto, type ListingSite, type ListingSiteOverrides,
  type ListingSiteSettings, type ListingSiteSpec
} from '../../shared/listingPost'
import {
  LISTING_SOURCE_TEXT, fitListingTextForSite, listingSourceIssueText, listingSourceItemOf, listingSourceSiteFactOverrides, orderListingSourceEntries, listingSourcePhotoKind, listingSourceTargetSites,
  normalizeListingSourceSettings, pickListingSourceAccounts, type ListingSourceCheckResult, type ListingSourceItemRow,
  type ListingSourceItemTarget, type ListingSourceRunResult, type ListingSourceSaveRequest, type ListingSourceSaveResult, type ListingSourceSettings,
  type ListingSourceTarget, type ListingSourceView
} from '../../shared/listingSource'
import { LISTING_POST_RUNNABLE_SITES } from '../../shared/listingPostRun'
import { requireCurrentUser } from '../data/currentUser'
import { getSupabaseClient } from '../data/supabaseClient'
import * as campaignRepo from '../data/repositories/campaignRepository'
import { uploadMediaClipboardImages } from '../data/repositories/mediaFileRepository'
import { getListingSiteSpecs } from '../data/repositories/listingPostRepository'
import {
  ListingSourceLeaseLost, finishListingSourceRun, getListingSource, listListingSourceItems, markListingSourceItem, runListingSourceNow,
  saveListingSourceItem, saveListingSourceRow, seenListingSourceKeys, updateListingSource, type DueListingSource
} from '../data/repositories/listingSourceRepository'
import { ListingLinkError, readListingLink, readListingSourceList } from './listingLinkReader'
import { runListingAiTurn } from './listingPostAiService'
import {
  ListingSaveError, loadTargetAccounts, readGroupCampaigns, removeCampaigns, resumeListingCampaign, type GroupCampaignRow
} from './listingPostService'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

export class ListingSourceError extends Error {}

/** Cài đặt đăng của trang đích (đã chọn trong form, không thì mặc định). */
function siteSettingsOf(settings: Pick<ListingSourceSettings, 'siteSettings'>, spec: ListingSiteSpec): ListingSiteSettings {
  return settings.siteSettings[spec.site] ?? defaultListingSiteSettings(spec)
}

function specsFor(sites: readonly ListingSite[]): Partial<Record<ListingSite, ListingSiteSpec>> {
  const all = getListingSiteSpecs()
  const out: Partial<Record<ListingSite, ListingSiteSpec>> = {}
  for (const site of sites) {
    if (!all[site]) throw new ListingSourceError(`${LISTING_SITE_LABELS[site]} chưa hỗ trợ đăng tin.`)
    out[site] = all[site]
  }
  return out
}

interface BuiltListing {
  read: ListingLinkReadResult
  title: string
  notListing: boolean
  draft: ListingDraft
  /** Ảnh để đăng (data URL) theo thứ tự. */
  photoData: Array<{ name: string; dataUrl: string }>
  sites: Array<{ site: ListingSite; ok: boolean; issues: string[]; overrides: ListingSiteOverrides }>
}

function dataUrlBytes(dataUrl: string): number {
  const base64 = dataUrl.slice(dataUrl.indexOf(',') + 1)
  return Math.floor(base64.length * 3 / 4)
}

/**
 * Đọc một tin của nguồn thành tin gốc: tiêu đề và mô tả giữ nguyên của nguồn (chỉ cắt cho vừa trang), các ô khác do AI đọc, ảnh nhà / đất
 * (kể cả ảnh có dấu của trang nguồn). Kiểm tin theo từng trang đích như form nhập tay.
 */
/** Tài khoản Website khách chọn ở đúng trang nguồn (trang đích trùng trang nguồn): mở trang nguồn bằng hồ sơ đó (đã qua Cloudflare). */
function sourceAccountId(settings: Pick<ListingSourceSettings, 'site' | 'targets'>): number | null {
  return settings.targets.find(target => target.site === settings.site)?.accountId ?? null
}

async function buildSourceListing(url: string, settings: Pick<ListingSourceSettings, 'siteSettings' | 'site' | 'targets'>, sites: readonly ListingSite[],
  specs: Partial<Record<ListingSite, ListingSiteSpec>>, signal: AbortSignal): Promise<BuiltListing> {
  const read = await readListingLink({ url, accountId: sourceAccountId(settings) }, signal)
  let draft = emptyListingDraft()
  if (read.title) draft = setListingFieldByUser(draft, 'title', read.title).draft
  if (read.description && read.description.trim().length >= 20) draft = setListingFieldByUser(draft, 'description', read.description).draft
  const result = await runListingAiTurn({
    draft, sites: [...sites], photoCount: 0, answered: [], message: '', issues: [],
    sources: [{ name: listingLinkSourceName(read), text: listingLinkSourceText(read) }],
    images: read.images.map(image => ({ name: image.name, dataUrl: image.dataUrl }))
  }, signal)
  const applied = applyListingAiTurnResult(draft, result, 1)
  draft = applied.draft
  const kinds = new Map((result.read?.images ?? []).map(image => [image.index, image.kind]))
  // Ảnh AI không xếp loại (đọc dở dang) vẫn lấy: khách dùng ảnh của chính tin nguồn.
  const photoData = read.images.filter((_image, index) => { const kind = kinds.get(index + 1); return kind === undefined || listingSourcePhotoKind(kind) })
  // Số ảnh: không quá giới hạn nhỏ nhất của các trang đích.
  const maxPhotos = Math.min(...sites.map(site => specs[site]?.photos.max ?? Infinity))
  const chosen = Number.isFinite(maxPhotos) ? photoData.slice(0, maxPhotos) : photoData
  // Ảnh tạm để kiểm số ảnh / định dạng / dung lượng (ảnh thật tải lên thư viện lúc lưu tin).
  const probe: ListingDraft = {
    ...draft,
    photos: chosen.map((image, index) => ({
      id: `probe-${index}`, name: image.name, mimeType: image.dataUrl.slice(5, image.dataUrl.indexOf(';')), sizeBytes: dataUrlBytes(image.dataUrl), source: { kind: 'ai' as const }
    }))
  }
  const sourceText = listingLinkSourceText(read)
  const year = Number(new Intl.DateTimeFormat('en', { timeZone: 'Asia/Ho_Chi_Minh', year: 'numeric' }).format(new Date()))
  const siteResults = sites.map(site => {
    const spec = specs[site]!
    const overrides = { ...fitListingTextForSite(probe, spec), ...listingSourceSiteFactOverrides(probe, spec, result.read?.siteFacts, sourceText, year) }
    const issues = validateListingForSite(probe, spec, overrides, siteSettingsOf(settings, spec)).map(issue => listingSourceIssueText(issue.message))
    return { site, ok: issues.length === 0, issues: Array.from(new Set(issues)), overrides }
  })
  return {
    read, title: String(draft.fields.title?.value ?? read.title ?? '').slice(0, 300), notListing: result.read?.notListing === true,
    draft, photoData: chosen, sites: siteResults
  }
}

/** Kiểm nguồn trong form: đọc trang nguồn, đếm tin, đọc thử tin mới nhất và kiểm theo từng trang đích (không lưu gì). */
export async function checkListingSource(request: { url: string; targets: ListingSourceTarget[]; siteSettings?: ListingSourceSettings['siteSettings'] },
  signal: AbortSignal, now = Date.now()): Promise<ListingSourceCheckResult> {
  if (requireCurrentUser().webPostEnabled !== true) throw new ListingSourceError('Tính năng này chưa được kích hoạt hoặc đã hết hạn.')
  const normalized = normalizeListingSourceSettings({
    url: request.url, targets: request.targets, mode: 'review', perRun: 1, perDay: 1, times: ['08:00'], siteSettings: request.siteSettings || {}
  })
  if (!normalized.ok) throw new ListingSourceError(normalized.reasons[0])
  const settings = normalized.settings
  const sites = listingSourceTargetSites(settings.targets)
  const specs = specsFor(sites)
  const list = await readListingSourceList(settings.url, signal, { accountId: sourceAccountId(settings) })
  const entries = orderListingSourceEntries(list.entries.filter(entry => listingSourceItemOf(entry.url)), now)
  const result: ListingSourceCheckResult = { url: settings.url, site: settings.site, listed: entries.length, sample: null }
  const sample = entries[0]
  if (!sample) return result
  const built = await buildSourceListing(sample.url, settings, sites, specs, signal)
  result.sample = {
    url: built.read.url, title: built.title, photos: built.photoData.length,
    sites: built.notListing ? sites.map(site => ({ site, ok: false, issues: [LISTING_SOURCE_TEXT.notListing] })) : built.sites.map(({ site, ok, issues }) => ({ site, ok, issues }))
  }
  return result
}

/** Cài đặt đăng của trang đích phải đủ trước khi lưu (gói, phí tối đa với trang tính phí, "Bạn là"): luật biết sẵn, như form nhập tay. */
function settingsIssues(settings: ListingSourceSettings, specs: Partial<Record<ListingSite, ListingSiteSpec>>): string[] {
  const out: string[] = []
  for (const site of listingSourceTargetSites(settings.targets)) {
    const spec = specs[site]!
    const issues = validateListingForSite(emptyListingDraft(), spec, {}, siteSettingsOf(settings, spec)).filter(issue => issue.field.startsWith('settings.'))
    out.push(...issues.map(issue => issue.message))
  }
  return Array.from(new Set(out))
}

/** Câu ghi chú của chiến dịch nguồn khi chưa có tin (chờ anh duyệt). */
export const LISTING_SOURCE_CAMPAIGN_NOTE = 'Chờ tin lấy từ nguồn.'

/** Lưu nguồn: một dòng nguồn + mỗi tài khoản một chiến dịch web_post_<trang> (tạm dừng, chưa có tin; tin thêm vào khi lấy về / được duyệt). */
export async function saveListingSource(request: ListingSourceSaveRequest): Promise<ListingSourceSaveResult> {
  const user = requireCurrentUser()
  if (user.webPostEnabled !== true) throw new ListingSaveError('Tính năng này chưa được kích hoạt hoặc đã hết hạn.')
  if (!UUID.test(String(request.requestId)) || !UUID.test(String(request.groupId))) throw new ListingSaveError('Yêu cầu lưu không hợp lệ.')
  const normalized = normalizeListingSourceSettings(request.settings)
  if (!normalized.ok) throw new ListingSaveError(normalized.reasons[0])
  const settings = normalized.settings
  const sites = listingSourceTargetSites(settings.targets)
  let specs: Partial<Record<ListingSite, ListingSiteSpec>>
  try { specs = specsFor(sites) } catch (error) { throw new ListingSaveError(error instanceof Error ? error.message : String(error)) }
  const issues = settingsIssues(settings, specs)
  if (issues.length) throw new ListingSaveError(issues[0])
  // Cài đặt đăng lưu kèm (mặc định cho trang chưa chọn).
  for (const site of sites) settings.siteSettings[site] = siteSettingsOf(settings, specs[site]!)
  const accounts = await loadTargetAccounts(settings.targets)
  const { source } = await saveListingSourceRow({ requestId: request.requestId, groupId: request.groupId, settings })

  const existing = new Map<string, number>()
  for (const row of await readGroupCampaigns(source.groupId)) existing.set(`${row.account_id}:${row.action_id}`, Number(row.id))
  const campaigns: ListingSourceSaveResult['campaigns'] = []
  const createdNow: number[] = []
  try {
    for (const target of settings.targets) {
      const spec = specs[target.site]!
      const found = existing.get(`${target.accountId}:${listingPostActionId(target.site)}`)
      if (found !== undefined) { campaigns.push({ campaignId: found, accountId: target.accountId, site: target.site, created: false }); continue }
      const listingPost: ListingCampaignSettings = {
        site: target.site, groupId: source.groupId, listingPostId: 0, specVersion: spec.version, overrides: {}, settings: siteSettingsOf(settings, spec), source: true
      }
      const schedule = new Date().toISOString()
      const campaign = await campaignRepo.createCampaign({
        name: listingCampaignName(`Copy từ ${LISTING_SITE_LABELS[settings.site]}`, target.site, accounts.get(target.accountId)!.name),
        actionId: listingPostActionId(target.site), accountId: target.accountId, status: 'tạm dừng', note: LISTING_SOURCE_CAMPAIGN_NOTE,
        schedule, originalSchedule: schedule, scheduleType: 'daily', scheduleEndDate: null, continueNextDay: false, refreshData: false, content: '',
        extraSettings: { listingPost }
      })
      createdNow.push(campaign.id)
      campaigns.push({ campaignId: campaign.id, accountId: target.accountId, site: target.site, created: true })
    }
  } catch (error) {
    await removeCampaigns(createdNow)
    if (error instanceof ListingSaveError) throw error
    throw new ListingSaveError(error instanceof Error && error.message ? error.message : 'Lưu chưa xong. Vui lòng bấm Lưu lại.')
  }
  return { sourceId: source.id, groupId: source.groupId, campaigns }
}

/** Thêm dòng data của tin vào chiến dịch của từng tài khoản được giao (không thêm trùng) rồi bật chạy khi hệ thống đã có tự đăng. */
async function addItemRows(item: Pick<ListingSourceItemRow, 'listingPostId' | 'targets' | 'title'>, groupCampaigns: GroupCampaignRow[]): Promise<void> {
  if (!item.listingPostId) throw new Error('Tin chưa có tin gốc.')
  const user = requireCurrentUser()
  const uid = listingInputUid(item.listingPostId)
  for (const target of item.targets) {
    const campaign = groupCampaigns.find(row => Number(row.id) === target.campaignId)
    if (!campaign) continue
    const { count, error } = await getSupabaseClient()
      .from('auto_campaign_input_data')
      .select('id', { count: 'exact', head: true })
      .eq('campaign_id', target.campaignId)
      .eq('uid', uid)
      .eq('is_delete', false)
    if (error) throw new Error('Không kiểm được dữ liệu của chiến dịch.')
    if (!count) await campaignRepo.createCampaignInputDataBatch([{ campaignId: target.campaignId, uid, name: item.title.slice(0, 200) || 'Tin đăng', status: 'chờ xử lý' }])
    const runnable = user.webPostAutoPost === true && LISTING_POST_RUNNABLE_SITES.includes(target.site)
    if (!runnable) continue
    if (campaign.status === 'hoàn thành') {
      await campaignRepo.reopenCompletedCampaignAfterInputInsert(target.campaignId, campaign.action_id)
      campaign.status = 'chờ xử lý'
    } else if (campaign.status === 'tạm dừng' && campaign.note === LISTING_SOURCE_CAMPAIGN_NOTE) {
      // Chỉ bật chiến dịch đang chờ tin (tạm dừng từ lúc lưu nguồn). Chiến dịch tạm dừng vì lỗi cần khách sửa, hoặc khách tự tạm dừng: giữ
      // nguyên, tin mới nằm chờ tới khi khách bấm Tiếp tục (bật lại thì chiến dịch chạy lại tin lỗi rồi dừng, tin mới không tới lượt).
      if (await resumeListingCampaign(target.campaignId, target.accountId)) { campaign.status = 'chờ xử lý'; campaign.note = null }
    }
  }
}

function emptyResult(): ListingSourceRunResult {
  return { error: null, listed: 0, fresh: 0, taken: 0, review: 0, queued: 0, skipped: 0, at: new Date().toISOString() }
}

/** Giới hạn số tin mở trong một lượt (kể cả tin không lấy được): tránh lượt chạy quá lâu khi trang nguồn nhiều tin thiếu thông tin / lỗi. */
const MAX_OPEN_PER_RUN = 25

/** Một lượt lấy tin của nguồn (bộ hẹn giờ gọi khi nguồn đến giờ; nguồn đã được giữ chỗ). Luôn ghi kết quả lượt, trừ khi mất giữ chỗ / bị huỷ. */
export async function runListingSourceOnce(source: DueListingSource, signal: AbortSignal, now = () => Date.now()): Promise<ListingSourceRunResult> {
  const result = emptyResult()
  try {
    await collect(source, result, signal, now)
  } catch (error) {
    if (signal.aborted) throw error
    if (error instanceof ListingSourceLeaseLost) return result
    if (error instanceof ListingLinkError || error instanceof ListingSourceError) result.error = error.message
    else {
      result.error = 'Lượt lấy tin gặp lỗi, sẽ thử lại ở lượt sau.'
      console.warn('[listing-source] lượt lấy tin lỗi:', error instanceof Error ? error.message : error)
    }
  }
  result.at = new Date(now()).toISOString()
  await finishListingSourceRun(source.id, source.runToken, result).catch(error =>
    console.warn('[listing-source] không lưu được kết quả lượt', error instanceof Error ? error.message : error))
  return result
}

async function collect(source: DueListingSource, result: ListingSourceRunResult, signal: AbortSignal, now: () => number): Promise<void> {
  const settings = source.settings
  // Khách đã xoá hết chiến dịch của nguồn (nguồn chỉ mở được từ chiến dịch): thôi lấy tin, không đọc trang / gọi AI / tải ảnh vô ích.
  const groupCampaigns = await readGroupCampaigns(source.groupId)
  if (!groupCampaigns.length) {
    await updateListingSource(source.id, { active: false })
    return
  }
  const sites = listingSourceTargetSites(settings.targets)
  const specs = specsFor(sites)
  const list = await readListingSourceList(settings.url, signal, { accountId: sourceAccountId(settings) })
  // Tin mới = tin chưa lấy (anh chốt 09/12/2026: không cần là tin đăng hôm nay), mới nhất trước.
  const refs = orderListingSourceEntries(list.entries, now()).flatMap(entry => {
    const ref = listingSourceItemOf(entry.url)
    return ref ? [{ ref }] : []
  })
  result.listed = refs.length
  if (!refs.length) return
  const seen = await seenListingSourceKeys(source.id, refs.map(item => item.ref.key))
  const fresh = refs.filter(item => !seen.has(item.ref.key))
  result.fresh = fresh.length
  let remaining = Math.max(0, Math.min(settings.perRun, settings.perDay - source.todayTaken))
  if (!remaining || !fresh.length) return
  const campaignOf = (target: ListingSourceTarget) => groupCampaigns.find(row => Number(row.account_id) === target.accountId && row.action_id === listingPostActionId(target.site))
  let rotation = { ...source.rotation }
  let opened = 0
  for (const { ref } of fresh) {
    if (remaining <= 0 || opened >= MAX_OPEN_PER_RUN) break
    signal.throwIfAborted()
    opened++
    let built: BuiltListing
    try {
      built = await buildSourceListing(ref.url, settings, sites, specs, signal)
    } catch (error) {
      signal.throwIfAborted()
      // Tin không đọc được lần này (lỗi mạng, trang chậm, AI lỗi): không ghi sổ, lượt sau thử lại.
      console.warn('[listing-source] không đọc được tin', ref.key, error instanceof Error ? error.message : error)
      continue
    }
    const base = { sourceId: source.id, runToken: source.runToken, key: ref.key, url: ref.url, title: built.title }
    if (built.notListing) {
      result.skipped++
      await saveListingSourceItem({ ...base, status: 'skipped', reason: LISTING_SOURCE_TEXT.notListing })
      continue
    }
    const siteIssues: Partial<Record<ListingSite, string>> = {}
    for (const item of built.sites) if (!item.ok) siteIssues[item.site] = item.issues[0]
    const okSites = built.sites.filter(item => item.ok).map(item => item.site)
    const picked = pickListingSourceAccounts(settings.targets, okSites, rotation)
    const targets: ListingSourceItemTarget[] = picked.picks.flatMap(target => {
      const campaign = campaignOf(target)
      return campaign ? [{ ...target, campaignId: Number(campaign.id) }] : []
    })
    if (!targets.length) {
      result.skipped++
      await saveListingSourceItem({ ...base, status: 'skipped', reason: LISTING_SOURCE_TEXT.noSiteFits, siteIssues })
      continue
    }
    // Ảnh lên thư viện media (ảnh không tải lên được thì tin vẫn lấy; trang thiếu ảnh sẽ báo khi đăng).
    let photos: ListingPhoto[] = []
    if (built.photoData.length) {
      const upload = await uploadMediaClipboardImages(built.photoData.map(image => ({ name: image.name, dataUrl: image.dataUrl })))
      photos = upload.files.map((file, index) => ({
        id: `src-${source.id}-${ref.id}-${index}`, name: file.originalName, cloudUrl: file.cloudUrl, localPath: file.localPath ?? null,
        mimeType: file.mimeType ?? null, sizeBytes: file.sizeBytes ?? null, source: { kind: 'ai', ref: `Ảnh ${index + 1}` }
      }))
    }
    const draft: ListingDraft = { ...built.draft, photos }
    const siteOverrides: Partial<Record<ListingSite, ListingSiteOverrides>> = {}
    for (const item of built.sites) if (item.ok && Object.keys(item.overrides).length) siteOverrides[item.site] = item.overrides
    const status = settings.mode === 'auto' ? 'queued' : 'review'
    const saved = await saveListingSourceItem({ ...base, status, listing: { ...draft, siteOverrides }, media: photos, targets, siteIssues, rotation: picked.rotation })
    rotation = picked.rotation
    if (saved.existing) continue
    remaining--
    result.taken++
    if (status === 'queued') {
      result.queued++
      await addItemRows(saved.item, groupCampaigns)
    } else {
      result.review++
    }
  }
}

/** Nhóm của chiến dịch nguồn (extra_settings.listingPost.groupId). */
async function groupIdOfCampaign(campaignId: number): Promise<string> {
  const campaign = await campaignRepo.getCampaign(campaignId)
  const value = (campaign?.extraSettings as Record<string, unknown> | undefined)?.listingPost as Partial<ListingCampaignSettings> | undefined
  if (!campaign || !value || value.source !== true || typeof value.groupId !== 'string' || !getListingSiteByActionId(campaign.actionId)) {
    throw new ListingSourceError('Chiến dịch này không phải chiến dịch Copy từ nguồn.')
  }
  return value.groupId
}

/** Xem nguồn: cài đặt, chiến dịch của từng tài khoản, tin chờ duyệt, tin lấy gần đây. */
export async function viewListingSource(query: { campaignId?: number; groupId?: string }): Promise<ListingSourceView> {
  const groupId = query.groupId && UUID.test(query.groupId) ? query.groupId : await groupIdOfCampaign(Math.floor(Number(query.campaignId)))
  const source = await getListingSource({ groupId })
  if (!source) throw new ListingSourceError('Không tìm thấy nguồn của chiến dịch này.')
  const [rows, review, recent] = await Promise.all([
    readGroupCampaigns(groupId),
    listListingSourceItems(source.id, ['review'], 100),
    // Ba tab Bỏ qua / Đã đăng / Đã bỏ của màn Tin lấy về chia từ danh sách này (lệnh items nhận tối đa 200).
    listListingSourceItems(source.id, ['queued', 'approved', 'rejected', 'skipped'], 150)
  ])
  return {
    source, review, recent,
    campaigns: rows.flatMap(row => {
      const site = getListingSiteByActionId(String(row.action_id))
      return site ? [{ campaignId: Number(row.id), accountId: Number(row.account_id), site, status: String(row.status || '') }] : []
    })
  }
}

/** Đổi cách lấy / giới hạn / giờ / cài đặt đăng, bật / tạm dừng nguồn (không đổi link, tài khoản). */
export async function updateListingSourceSettings(request: { id: number; settings?: ListingSourceSettings; active?: boolean }): Promise<ListingSourceView> {
  const id = Math.floor(Number(request.id))
  const current = await getListingSource({ id })
  if (!current) throw new ListingSourceError('Không tìm thấy nguồn.')
  let settings: ListingSourceSettings | undefined
  if (request.settings) {
    const normalized = normalizeListingSourceSettings({ ...request.settings, url: current.settings.url, targets: current.settings.targets })
    if (!normalized.ok) throw new ListingSaveError(normalized.reasons[0])
    settings = normalized.settings
    const specs = specsFor(listingSourceTargetSites(settings.targets))
    const issues = settingsIssues(settings, specs)
    if (issues.length) throw new ListingSaveError(issues[0])
    for (const site of listingSourceTargetSites(settings.targets)) settings.siteSettings[site] = siteSettingsOf(settings, specs[site]!)
  }
  const updated = await updateListingSource(id, { ...(settings ? { settings } : {}), ...(typeof request.active === 'boolean' ? { active: request.active } : {}) })
  if (!updated) throw new ListingSourceError('Không lưu được nguồn.')
  return viewListingSource({ groupId: updated.groupId })
}

/** Lấy tin ngay (không chờ giờ hẹn). */
export async function runListingSourceNowById(id: number): Promise<void> {
  const result = await runListingSourceNow(Math.floor(Number(id)))
  if (!result.ok) throw new ListingSourceError(result.reason === 'paused' ? 'Nguồn đang tạm dừng.' : 'Không tìm thấy nguồn.')
}

/** Duyệt / bỏ tin chờ duyệt. Duyệt = thêm tin vào chiến dịch của tài khoản được giao rồi đánh dấu đã duyệt. */
export async function decideListingSourceItems(request: { sourceId: number; itemIds: number[]; decision: 'approve' | 'reject' }):
  Promise<{ done: number; failed: number }> {
  const sourceId = Math.floor(Number(request.sourceId))
  const source = await getListingSource({ id: sourceId })
  if (!source) throw new ListingSourceError('Không tìm thấy nguồn.')
  const wanted = new Set((request.itemIds || []).map(Number).filter(Number.isSafeInteger))
  const items = (await listListingSourceItems(sourceId, ['review'], 200)).filter(item => wanted.has(item.id))
  const groupCampaigns = request.decision === 'approve' ? await readGroupCampaigns(source.groupId) : []
  let done = 0, failed = 0
  for (const item of items) {
    try {
      if (request.decision === 'approve') await addItemRows(item, groupCampaigns)
      const marked = await markListingSourceItem(item.id, request.decision === 'approve' ? 'approved' : 'rejected')
      if (marked.ok) done++
      else failed++
    } catch (error) {
      failed++
      console.warn('[listing-source] duyệt tin lỗi', item.id, error instanceof Error ? error.message : error)
    }
  }
  return { done, failed }
}

