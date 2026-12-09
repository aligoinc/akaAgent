/**
 * Đăng tin BĐS (V738): RPC `aka_agent_listing_post_v1(p_action, p_payload)`, nhân viên lấy từ phiên Desktop.
 * Phương án docs/BDS_LISTING_POST_PLAN.md mục 3.3. DB chưa có V738 (PGRST202 / 42883) thì tính năng tắt và app không đọc cột
 * auto_accounts.web_site (cột đó ra đời cùng migration), để bản này vẫn chạy với DB cũ.
 */
import { getSupabaseClient } from '../supabaseClient'
import {
  DEFAULT_LISTING_SITE_SPECS, LISTING_POST_DEFAULT_LIMITS, LISTING_SITES_READY, isListingSite, parseListingPostSetting, parseListingSiteSpec,
  type ListingDraft, type ListingPhoto, type ListingPostLimits, type ListingSite, type ListingSiteSpec
} from '../../../shared/listingPost'
import { LISTING_REVIEW_SITES, isListingReviewStatus, type ListingReviewRow, type ListingReviewStatus } from '../../../shared/listingPostReview'

const ACCESS_TIMEOUT_MS = 8_000
const RPC_TIMEOUT_MS = 15_000

export class ListingPostError extends Error {
  constructor(public readonly code: 'not_installed' | 'not_enabled' | 'no_session' | 'invalid' | 'unavailable', message: string) {
    super(message)
  }
}

const MESSAGES: Record<ListingPostError['code'], string> = {
  not_installed: 'Tính năng đăng tin chưa sẵn sàng trên máy chủ.',
  not_enabled: 'Tính năng này chưa được kích hoạt hoặc đã hết hạn.',
  no_session: 'Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.',
  invalid: 'Dữ liệu tin đăng không hợp lệ.',
  unavailable: 'Không kết nối được máy chủ. Vui lòng thử lại.'
}

let dbReady = false
let dbSpecs: Partial<Record<ListingSite, ListingSiteSpec>> = {}

/** V738 đã apply (RPC trả lời được ở lần đăng nhập): đọc / ghi được cột auto_accounts.web_site. */
export function isListingPostDbReady(): boolean {
  return dbReady
}

/** Bộ trường của các trang đăng được: bản trong DB thắng bản trong app khi đọc được và đúng khuôn. */
export function getListingSiteSpecs(): Partial<Record<ListingSite, ListingSiteSpec>> {
  const out: Partial<Record<ListingSite, ListingSiteSpec>> = {}
  for (const site of LISTING_SITES_READY) {
    const spec = dbSpecs[site] ?? DEFAULT_LISTING_SITE_SPECS[site]
    if (spec) out[site] = spec
  }
  return out
}

async function call<T = Record<string, unknown>>(action: string, payload: Record<string, unknown>, timeoutMs = RPC_TIMEOUT_MS): Promise<T> {
  return callListingRpc<T>('aka_agent_listing_post_v1', action, payload, timeoutMs)
}

/** RPC của Đăng tin BĐS (V738 aka_agent_listing_post_v1, V748 aka_agent_listing_source_v1): lỗi đổi sang ListingPostError. */
export async function callListingRpc<T = Record<string, unknown>>(fn: 'aka_agent_listing_post_v1' | 'aka_agent_listing_source_v1', action: string,
  payload: Record<string, unknown>, timeoutMs = RPC_TIMEOUT_MS): Promise<T> {
  let result
  try {
    result = await getSupabaseClient()
      .rpc(fn, { p_action: action, p_payload: payload })
      .abortSignal(AbortSignal.timeout(timeoutMs))
  } catch {
    throw new ListingPostError('unavailable', MESSAGES.unavailable)
  }
  const { data, error } = result
  if (error) {
    const code = typeof error.code === 'string' ? error.code : ''
    const text = String(error.message || '')
    const kind: ListingPostError['code'] = code === 'PGRST202' || code === '42883' ? 'not_installed'
      : text.includes('listing_post_not_enabled') ? 'not_enabled'
      : text.includes('listing_post_no_session') ? 'no_session'
      : text.includes('listing_post_invalid') ? 'invalid'
      : 'unavailable'
    if (kind === 'unavailable') console.warn(`[ListingPost] ${action} thất bại:`, code || 'unknown')
    throw new ListingPostError(kind, MESSAGES[kind])
  }
  if (!data || typeof data !== 'object') throw new ListingPostError('unavailable', MESSAGES.unavailable)
  return data as T
}

/** Lúc đăng nhập: tổ chức có bật đăng tin không (web_post.campaigns), kèm giới hạn và bộ trường. Lỗi = tắt. */
export async function loadListingPostAccess(): Promise<{ enabled: boolean; autoPost: boolean; limits: ListingPostLimits }> {
  try {
    const data = await call<{ enabled?: unknown; autoPost?: unknown; limits?: unknown; specs?: unknown }>('access', {}, ACCESS_TIMEOUT_MS)
    dbReady = true
    const specs: Partial<Record<ListingSite, ListingSiteSpec>> = {}
    for (const row of Array.isArray(data.specs) ? data.specs : []) {
      const spec = parseListingSiteSpec((row as { spec?: unknown })?.spec)
      if (spec && isListingSite(spec.site)) specs[spec.site] = spec
    }
    dbSpecs = specs
    return { enabled: data.enabled === true, autoPost: data.enabled === true && data.autoPost === true, limits: parseListingPostSetting({ limits: data.limits }).limits }
  } catch (error) {
    if (error instanceof ListingPostError && error.code === 'not_installed') dbReady = false
    else console.warn('[auth] Không đọc được thiết lập đăng tin BĐS:', error instanceof Error ? error.message : error)
    return { enabled: false, autoPost: false, limits: LISTING_POST_DEFAULT_LIMITS }
  }
}

export interface CreatedListingPost { id: number; groupId: string; existing: boolean }

/** Tạo tin gốc của một lần lưu. Cùng requestId thì trả tin đã tạo (bấm Lưu lại sau khi lưu dở). */
export async function createListingPost(input: { requestId: string; groupId: string; draft: ListingDraft; media: ListingPhoto[]; title: string }): Promise<CreatedListingPost> {
  const data = await call<{ id?: unknown; groupId?: unknown; existing?: unknown }>('create', {
    requestId: input.requestId, groupId: input.groupId, listing: input.draft, media: input.media, title: input.title
  })
  const id = Number(data.id)
  if (!Number.isInteger(id) || id <= 0) throw new ListingPostError('unavailable', MESSAGES.unavailable)
  return { id, groupId: String(data.groupId || input.groupId), existing: data.existing === true }
}

export interface StoredListingPost { id: number; groupId: string; draft: ListingDraft; media: ListingPhoto[]; title: string; createdAt: string }

export async function getListingPost(id: number): Promise<StoredListingPost | null> {
  const data = await call<Record<string, unknown>>('get', { id })
  if (data.ok !== true) return null
  return {
    id: Number(data.id),
    groupId: String(data.groupId || ''),
    draft: data.listing as ListingDraft,
    media: Array.isArray(data.media) ? data.media as ListingPhoto[] : [],
    title: String(data.title || ''),
    createdAt: String(data.createdAt || '')
  }
}

export interface ListingFormDraftRecord { id: string; data: Record<string, unknown>; updatedAt: string }

export async function latestListingFormDraft(): Promise<ListingFormDraftRecord | null> {
  const data = await call<{ draft?: { id?: unknown; data?: unknown; updatedAt?: unknown } | null }>('draft_latest', {})
  const draft = data.draft
  if (!draft || typeof draft.id !== 'string' || !draft.data || typeof draft.data !== 'object') return null
  return { id: draft.id, data: draft.data as Record<string, unknown>, updatedAt: String(draft.updatedAt || '') }
}

export async function saveListingFormDraft(id: string | null, formData: Record<string, unknown>): Promise<{ id: string; updatedAt: string }> {
  const data = await call<{ id?: unknown; updatedAt?: unknown }>('draft_save', { id: id || '', data: formData })
  if (typeof data.id !== 'string') throw new ListingPostError('unavailable', MESSAGES.unavailable)
  return { id: data.id, updatedAt: String(data.updatedAt || '') }
}

export async function deleteListingFormDraft(id: string): Promise<void> {
  await call('draft_delete', { id })
}

// ---------------------------------------------------------------------------
// Trạng thái duyệt (đợt 3, V738 'review_*'): tin đã gửi, tin tới lượt đọc lại Quản lý tin, kết quả đọc, danh sách theo chiến dịch.

function parseReviewRow(raw: unknown): ListingReviewRow | null {
  const row = raw && typeof raw === 'object' ? raw as Record<string, unknown> : null
  if (!row || !isListingSite(row.site) || !isListingReviewStatus(row.status)) return null
  const id = Number(row.id), accountId = Number(row.accountId), campaignId = Number(row.campaignId)
  if (!Number.isSafeInteger(id) || !Number.isSafeInteger(accountId) || !Number.isSafeInteger(campaignId)) return null
  const text = (value: unknown) => typeof value === 'string' && value ? value : null
  return {
    id, accountId, campaignId, site: row.site, status: row.status,
    listingPostId: Number.isSafeInteger(Number(row.listingPostId)) && row.listingPostId !== null ? Number(row.listingPostId) : null,
    listingId: String(row.listingId ?? ''), title: String(row.title ?? ''), link: text(row.link), siteStatus: text(row.siteStatus), reason: text(row.reason),
    checkCount: Number(row.checkCount) || 0, postedAt: String(row.postedAt ?? ''), checkedAt: text(row.checkedAt), nextCheckAt: text(row.nextCheckAt)
  }
}

/** Bộ chạy vừa gửi tin thành công: ghi để đọc trạng thái duyệt sau. Trang không trả mã tin (Alonhadat) thì bỏ qua. */
export async function addListingReview(input: { accountId: number; campaignId: number; listingPostId: number | null; site: ListingSite; listingId: string;
  title: string; link: string | null; siteStatus: string | null; status?: ListingReviewStatus }): Promise<number | null> {
  if (!LISTING_REVIEW_SITES.includes(input.site) || !/^[0-9A-Za-z_-]{1,40}$/.test(input.listingId)) return null
  const data = await call<{ ok?: boolean; id?: unknown }>('review_add', {
    accountId: input.accountId, campaignId: input.campaignId, listingPostId: input.listingPostId, site: input.site, listingId: input.listingId,
    title: input.title.slice(0, 300), link: input.link && /^https:\/\//.test(input.link) ? input.link.slice(0, 500) : null, siteStatus: input.siteStatus,
    status: input.status ?? 'pending'
  })
  return data.ok === true && Number.isSafeInteger(Number(data.id)) ? Number(data.id) : null
}

/** Tin tới lượt đọc lại (tối đa 30) và giờ của lượt kế tiếp. */
export async function dueListingReviews(): Promise<{ items: ListingReviewRow[]; nextAt: string | null }> {
  const data = await call<{ items?: unknown; nextAt?: unknown }>('review_due', {})
  const items = (Array.isArray(data.items) ? data.items : []).map(parseReviewRow).filter((row): row is ListingReviewRow => row !== null)
  return { items, nextAt: typeof data.nextAt === 'string' ? data.nextAt : null }
}

/** Lưu kết quả đọc một tin; `error` = không đọc được lần này (đọc lại theo lịch). */
export async function saveListingReview(id: number, result: { error: string } | { status: ListingReviewStatus; siteStatus?: string; reason?: string; link?: string }):
  Promise<{ changed: boolean; previous: ListingReviewStatus | null; item: ListingReviewRow | null }> {
  const data = await call<{ ok?: boolean; changed?: unknown; previous?: unknown; item?: unknown }>('review_save', { id, ...result })
  if (data.ok !== true) return { changed: false, previous: null, item: null }
  return { changed: data.changed === true, previous: isListingReviewStatus(data.previous) ? data.previous : null, item: parseReviewRow(data.item) }
}

/** Trạng thái duyệt các tin của chiến dịch (form Đăng tin BĐS). */
export async function listListingReviews(campaignIds: number[]): Promise<ListingReviewRow[]> {
  const ids = campaignIds.filter(id => Number.isSafeInteger(id) && id > 0).slice(0, 50)
  if (!ids.length) return []
  const data = await call<{ items?: unknown }>('review_list', { campaignIds: ids })
  return (Array.isArray(data.items) ? data.items : []).map(parseReviewRow).filter((row): row is ListingReviewRow => row !== null)
}
