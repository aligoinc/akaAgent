/**
 * Copy từ nguồn (Đăng tin BĐS đợt 4, V748): RPC `aka_agent_listing_source_v1(p_action, p_payload)`, nhân viên lấy từ phiên Desktop.
 * DB chưa có V748 thì ListingPostError('not_installed').
 */
import { isListingSite, type ListingPhoto, type ListingSite } from '../../../shared/listingPost'
import type {
  ListingSourceDraft, ListingSourceItemRow, ListingSourceItemStatus, ListingSourceItemTarget, ListingSourceRow, ListingSourceRunResult, ListingSourceSettings
} from '../../../shared/listingSource'
import { callListingRpc } from './listingPostRepository'

const call = <T = Record<string, unknown>>(action: string, payload: Record<string, unknown> = {}) => callListingRpc<T>('aka_agent_listing_source_v1', action, payload)

const ITEM_STATUSES: readonly ListingSourceItemStatus[] = ['review', 'queued', 'approved', 'rejected', 'skipped', 'old']

function parseSource(raw: unknown): ListingSourceRow | null {
  const row = raw && typeof raw === 'object' ? raw as Record<string, unknown> : null
  const id = Number(row?.id)
  if (!row || !Number.isSafeInteger(id) || id <= 0 || typeof row.groupId !== 'string' || !row.settings || typeof row.settings !== 'object') return null
  const text = (value: unknown) => typeof value === 'string' && value ? value : null
  const rotation: Partial<Record<ListingSite, number>> = {}
  if (row.rotation && typeof row.rotation === 'object') {
    for (const [site, value] of Object.entries(row.rotation as Record<string, unknown>)) if (isListingSite(site) && Number.isFinite(Number(value))) rotation[site] = Number(value)
  }
  return {
    id, groupId: row.groupId, settings: row.settings as ListingSourceSettings, active: row.active !== false, nextRunAt: text(row.nextRunAt), lastRunAt: text(row.lastRunAt),
    lastResult: row.lastResult && typeof row.lastResult === 'object' ? row.lastResult as ListingSourceRunResult : null,
    todayTaken: Math.max(0, Math.floor(Number(row.todayTaken) || 0)), rotation, createdAt: String(row.createdAt || '')
  }
}

function parseItem(raw: unknown): ListingSourceItemRow | null {
  const row = raw && typeof raw === 'object' ? raw as Record<string, unknown> : null
  const id = Number(row?.id)
  if (!row || !Number.isSafeInteger(id) || !ITEM_STATUSES.includes(row.status as ListingSourceItemStatus)) return null
  const targets: ListingSourceItemTarget[] = (Array.isArray(row.targets) ? row.targets : []).flatMap(value => {
    const target = value as Record<string, unknown>
    const accountId = Number(target?.accountId), campaignId = Number(target?.campaignId)
    return isListingSite(target?.site) && Number.isSafeInteger(accountId) && Number.isSafeInteger(campaignId) ? [{ site: target.site, accountId, campaignId }] : []
  })
  const siteIssues: Partial<Record<ListingSite, string>> = {}
  if (row.siteIssues && typeof row.siteIssues === 'object') {
    for (const [site, value] of Object.entries(row.siteIssues as Record<string, unknown>)) if (isListingSite(site) && typeof value === 'string') siteIssues[site] = value
  }
  const listingPostId = Number(row.listingPostId)
  return {
    id, sourceId: Number(row.sourceId), key: String(row.key || ''), url: String(row.url || ''), status: row.status as ListingSourceItemStatus,
    reason: typeof row.reason === 'string' && row.reason ? row.reason : null, title: String(row.title || ''),
    listingPostId: row.listingPostId != null && Number.isSafeInteger(listingPostId) ? listingPostId : null, targets, siteIssues, createdAt: String(row.createdAt || '')
  }
}

function sourceOf(data: { ok?: unknown; source?: unknown }): ListingSourceRow | null {
  return data.ok === true ? parseSource(data.source) : null
}

export async function saveListingSourceRow(input: { requestId: string; groupId: string; settings: ListingSourceSettings }): Promise<{ source: ListingSourceRow; existing: boolean }> {
  const data = await call<{ ok?: unknown; source?: unknown; existing?: unknown }>('save', { ...input })
  const source = sourceOf(data)
  if (!source) throw new Error('Lưu nguồn chưa xong.')
  return { source, existing: data.existing === true }
}

export async function getListingSource(query: { id?: number; groupId?: string }): Promise<ListingSourceRow | null> {
  return sourceOf(await call('get', query.id ? { id: query.id } : { groupId: query.groupId }))
}

export async function updateListingSource(id: number, patch: { settings?: ListingSourceSettings; active?: boolean }): Promise<ListingSourceRow | null> {
  return sourceOf(await call('update', { id, ...patch }))
}

export async function runListingSourceNow(id: number): Promise<{ ok: boolean; reason: string | null }> {
  const data = await call<{ ok?: unknown; reason?: unknown }>('run_now', { id })
  return { ok: data.ok === true, reason: typeof data.reason === 'string' ? data.reason : null }
}

export type DueListingSource = ListingSourceRow & { runToken: string }

/** Nguồn đến giờ lấy tin (đã giữ chỗ 20 phút) và giờ lượt kế. */
export async function dueListingSources(): Promise<{ items: DueListingSource[]; nextAt: string | null }> {
  const data = await call<{ items?: unknown; nextAt?: unknown }>('due')
  const items = (Array.isArray(data.items) ? data.items : []).flatMap(raw => {
    const source = parseSource(raw)
    const token = (raw as { runToken?: unknown })?.runToken
    return source && typeof token === 'string' ? [{ ...source, runToken: token }] : []
  })
  return { items, nextAt: typeof data.nextAt === 'string' ? data.nextAt : null }
}

/** Khoá tin đã có trong sổ của nguồn (tối đa 200 khoá mỗi lần). */
export async function seenListingSourceKeys(sourceId: number, keys: string[]): Promise<Set<string>> {
  const seen = new Set<string>()
  for (let i = 0; i < keys.length; i += 200) {
    const data = await call<{ keys?: unknown }>('seen', { sourceId, keys: keys.slice(i, i + 200) })
    for (const key of Array.isArray(data.keys) ? data.keys : []) if (typeof key === 'string') seen.add(key)
  }
  return seen
}

export class ListingSourceLeaseLost extends Error {
  constructor() { super('Lượt lấy tin đã hết giữ chỗ.') }
}

/** Ghi tin vào sổ của nguồn (kèm tin gốc khi chờ duyệt / tự đăng). Trùng khoá thì trả dòng đã có. */
export async function saveListingSourceItem(input: {
  sourceId: number; runToken: string; key: string; url: string; status: Extract<ListingSourceItemStatus, 'review' | 'queued' | 'skipped' | 'old'>
  reason?: string | null; title?: string; listing?: ListingSourceDraft; media?: ListingPhoto[]; targets?: ListingSourceItemTarget[]
  siteIssues?: Partial<Record<ListingSite, string>>; rotation?: Partial<Record<ListingSite, number>>
}): Promise<{ item: ListingSourceItemRow; existing: boolean }> {
  const data = await call<{ ok?: unknown; reason?: unknown; item?: unknown; existing?: unknown }>('item_save', { ...input })
  if (data.ok !== true && data.reason === 'lease_lost') throw new ListingSourceLeaseLost()
  const item = parseItem(data.item)
  if (!item) throw new Error('Không ghi được tin vào sổ của nguồn.')
  return { item, existing: data.existing === true }
}

export async function finishListingSourceRun(sourceId: number, runToken: string, result: ListingSourceRunResult): Promise<ListingSourceRow | null> {
  return sourceOf(await call('run_done', { sourceId, runToken, result }))
}

export async function listListingSourceItems(sourceId: number, statuses: ListingSourceItemStatus[] | null, limit = 50): Promise<ListingSourceItemRow[]> {
  const data = await call<{ items?: unknown }>('items', { sourceId, ...(statuses ? { statuses } : {}), limit })
  return (Array.isArray(data.items) ? data.items : []).map(parseItem).filter((row): row is ListingSourceItemRow => row !== null)
}

export async function markListingSourceItem(itemId: number, status: 'approved' | 'rejected'): Promise<{ ok: boolean; reason: string | null; item: ListingSourceItemRow | null }> {
  const data = await call<{ ok?: unknown; reason?: unknown; item?: unknown }>('item_mark', { itemId, status })
  return { ok: data.ok === true, reason: typeof data.reason === 'string' ? data.reason : null, item: parseItem(data.item) }
}
