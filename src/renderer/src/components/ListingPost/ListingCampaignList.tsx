/**
 * Danh sách chiến dịch gom theo nhóm tin (bản thiết kế KhGgd5QFKRNuL7Lrf7HHWP, "Danh sách chiến dịch + kết quả chạy"): chiến dịch đăng tin cùng
 * một tin đứng liền nhau dưới một dòng tiêu đề nhóm; mỗi dòng có câu trạng thái trên trang và nút theo tình huống (Sửa phí tối đa, Mở trình
 * duyệt, Xem tin). Chỉ đọc nhóm tin + trạng thái duyệt của các chiến dịch đang hiện (lệnh campaign_index), không đổi bảng hay hàm DB.
 */
import { useEffect, useRef, useState } from 'react'
import { Eye, ExternalLink, Image as ImageIcon, Pencil } from 'lucide-react'
import { LISTING_SITE_LABELS, type ListingCampaignIndexItem, type ListingSite } from '../../../../shared/listingPost'
import { callListingPost } from './listingPostApi'
import { useListingItemSummaries } from './listingItemSummary'

/** Câu cho khách (bản thiết kế "Danh sách chiến dịch + kết quả chạy"). */
export const LISTING_CAMPAIGN_LIST_TEXT = {
  group: (count: number) => `Nhóm tin · ${count}`,
  created: (at: string) => `Tạo ${at}`,
  edit: 'Sửa',
  onSite: (site: string, label: string) => `Trên ${site}: ${label}`,
  viewListing: 'Xem tin',
  editFee: 'Sửa phí tối đa',
  openBrowser: 'Mở trình duyệt',
  tab: 'Tin đăng',
  viewPost: 'Xem tin đăng',
  editPost: 'Sửa tin'
} as const

const REFRESH_MS = 30_000

/** Đọc nhóm tin + trạng thái trên trang của các chiến dịch đăng tin đang hiện; đọc lại khi có chiến dịch mới hiện ra, hoặc trạng thái đổi (tối đa 30 giây một lần). */
export function useListingCampaignIndex(campaigns: ReadonlyArray<{ id: number; status: string }>, enabled: boolean): ReadonlyMap<number, ListingCampaignIndexItem> {
  const [index, setIndex] = useState<ReadonlyMap<number, ListingCampaignIndexItem>>(() => new Map())
  const lastFetch = useRef(0)
  const lastIds = useRef('')
  const ids = enabled ? campaigns.map(item => item.id).sort((a, b) => a - b) : []
  const idsKey = ids.join(',')
  const statusKey = enabled ? campaigns.map(item => `${item.id}:${item.status}`).sort().join('|') : ''
  useEffect(() => {
    if (!idsKey) return
    let alive = true
    const fresh = idsKey !== lastIds.current
    const wait = fresh ? 0 : Math.max(0, lastFetch.current + REFRESH_MS - Date.now())
    const timer = setTimeout(() => {
      lastIds.current = idsKey
      lastFetch.current = Date.now()
      const requested = idsKey.split(',').map(Number)
      void callListingPost<ListingCampaignIndexItem[]>('campaign_index', { campaignIds: requested })
        .then(items => {
          if (!alive) return
          setIndex(prev => {
            const next = new Map(prev)
            for (const id of requested) next.delete(id)
            for (const item of items) next.set(item.campaignId, item)
            return next
          })
        })
        .catch(() => undefined)
    }, wait)
    return () => { alive = false; clearTimeout(timer) }
  }, [idsKey, statusKey])
  return index
}

export interface ListingGroupRow<T, R = unknown> {
  kind: 'listing-group'
  groupId: string
  source: boolean
  title: string
  createdAt: string
  members: T[]
  /** Dòng bảng của các chiến dịch trong nhóm: vẽ trong khung của nhóm để tách khỏi chiến dịch khác. */
  rows: R[]
}

/**
 * Xếp lại các dòng: chiến dịch cùng nhóm tin đứng liền nhau ở chỗ của chiến dịch đầu tiên, có dòng tiêu đề nhóm phía trên.
 * Dòng khác giữ nguyên thứ tự.
 */
export function groupListingRows<R extends { kind: string; item: unknown }, C extends { id: number; name: string }>(
  rows: readonly R[], campaignOf: (row: R) => C | null, index: ReadonlyMap<number, ListingCampaignIndexItem>
): Array<R | ListingGroupRow<C, R>> {
  const members = new Map<string, C[]>()
  for (const row of rows) {
    const campaign = campaignOf(row)
    const groupId = campaign ? index.get(campaign.id)?.groupId : null
    if (!campaign || !groupId) continue
    const list = members.get(groupId) ?? []
    list.push(campaign)
    members.set(groupId, list)
  }
  const rowById = new Map<number, R>()
  for (const row of rows) {
    const campaign = campaignOf(row)
    if (campaign) rowById.set(campaign.id, row)
  }
  const out: Array<R | ListingGroupRow<C, R>> = []
  const placed = new Set<string>()
  for (const row of rows) {
    const campaign = campaignOf(row)
    const item = campaign ? index.get(campaign.id) : undefined
    if (!campaign || !item?.groupId) { out.push(row); continue }
    if (placed.has(item.groupId)) continue
    placed.add(item.groupId)
    const list = members.get(item.groupId) ?? [campaign]
    const createdAt = list.map(member => index.get(member.id)?.createdAt || '').filter(Boolean).sort()[0] || ''
    const memberRows = list.flatMap(member => { const memberRow = rowById.get(member.id); return memberRow ? [memberRow] : [] })
    out.push({ kind: 'listing-group', groupId: item.groupId, source: item.source, title: listingGroupTitle(campaign.name), createdAt, members: list, rows: memberRows })
  }
  return out
}

/** Tên chiến dịch đăng tin là "<tiêu đề tin> · <trang> · <tài khoản>" (listingCampaignName): tiêu đề nhóm là phần đầu. */
export function listingGroupTitle(name: string): string {
  const parts = String(name || '').split(' · ')
  return (parts.length >= 3 ? parts.slice(0, -2).join(' · ') : parts[0]).trim() || name
}

/** "09/12 08:12" (giờ Việt Nam); vi-VN của ICU in ngày dạng "09-12" nên dựng từ từng phần. */
function formatShort(iso: string): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return ''
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Ho_Chi_Minh', day: '2-digit', month: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(date).map(part => [part.type, part.value]))
  return `${parts.day}/${parts.month} ${parts.hour}:${parts.minute}`
}

export function ListingGroupHeader({ group, onEdit }: { group: ListingGroupRow<unknown>; onEdit: () => void }) {
  const created = formatShort(group.createdAt)
  return (
    <div className="listing-group-header" data-testid="listing-group-header">
      <span className="listing-group-count">{LISTING_CAMPAIGN_LIST_TEXT.group(group.members.length)}</span>
      <span className="listing-group-title" title={group.title}>{group.title}</span>
      {created ? <span className="listing-group-created">{LISTING_CAMPAIGN_LIST_TEXT.created(created)}</span> : null}
      <button type="button" className="btn btn-ghost btn-sm" onClick={event => { event.stopPropagation(); onEdit() }}>
        <Pencil size={12} /> {LISTING_CAMPAIGN_LIST_TEXT.edit}
      </button>
    </div>
  )
}

/** Nút theo tình huống của một chiến dịch đăng tin, đọc theo mã trong ghi chú chiến dịch. */
export function listingRowAction(note: string | null | undefined, loginStatus: string | null | undefined, status: string): 'editFee' | 'openBrowser' | null {
  const text = String(note || '')
  if (/\(WP03\)/.test(text)) return 'editFee'
  if (/\((WP01|WB01|UNK01)\)/.test(text)) return 'openBrowser'
  if (status !== 'hoàn thành' && loginStatus && loginStatus !== 'đã đăng nhập') return 'openBrowser'
  return null
}

export function ListingCampaignRowExtras({ site, item, action, onEditFee, onOpenBrowser, onOpenLink }: {
  site: ListingSite
  item: ListingCampaignIndexItem | undefined
  action: 'editFee' | 'openBrowser' | null
  onEditFee: () => void
  onOpenBrowser: () => void
  onOpenLink: (link: string) => void
}) {
  const review = item?.review ?? null
  const link = review?.link && /^https:\/\//.test(review.link) ? review.link : null
  if (!review && !action) return null
  return (
    <div className="listing-row-extras" onClick={event => event.stopPropagation()}>
      {review ? (
        <span className="listing-review" data-status={review.status}>
          {LISTING_CAMPAIGN_LIST_TEXT.onSite(LISTING_SITE_LABELS[site], review.label)}{review.reason ? ` (${review.reason})` : ''}
        </span>
      ) : null}
      {link ? (
        <button type="button" className="btn btn-ghost btn-sm" onClick={() => onOpenLink(link)}>
          <ExternalLink size={12} /> {LISTING_CAMPAIGN_LIST_TEXT.viewListing}
        </button>
      ) : null}
      {action === 'editFee' ? (
        <button type="button" className="btn btn-secondary btn-sm" onClick={onEditFee}>{LISTING_CAMPAIGN_LIST_TEXT.editFee}</button>
      ) : action === 'openBrowser' ? (
        <button type="button" className="btn btn-secondary btn-sm" onClick={onOpenBrowser}><ExternalLink size={12} /> {LISTING_CAMPAIGN_LIST_TEXT.openBrowser}</button>
      ) : null}
    </div>
  )
}

/** Tab "Tin đăng" của bảng chi tiết chiến dịch đăng tin: ảnh bìa, giá · diện tích, trang · tài khoản, trạng thái trên trang. */
export function ListingCampaignTab({ name, site, accountName, listingPostId, item, onView, onEdit, onOpenLink }: {
  name: string
  site: ListingSite
  accountName: string
  listingPostId: number | null
  item: ListingCampaignIndexItem | undefined
  onView: () => void
  onEdit: () => void
  onOpenLink: (link: string) => void
}) {
  const summaries = useListingItemSummaries(listingPostId ? [listingPostId] : [])
  const summary = listingPostId ? summaries.get(listingPostId) : undefined
  const review = item?.review ?? null
  const link = review?.link && /^https:\/\//.test(review.link) ? review.link : null
  return (
    <div className="listing-campaign-tab" data-testid="listing-campaign-tab">
      <div className="listing-campaign-tab-head">
        <div className="listing-source-thumb listing-campaign-tab-thumb" aria-hidden="true">
          {summary?.cover ? <img src={summary.cover} alt="" /> : <ImageIcon size={20} />}
        </div>
        <div className="listing-campaign-tab-main">
          <div className="listing-campaign-tab-title">{listingGroupTitle(name)}</div>
          {summary?.facts ? <div className="listing-source-item-facts">{summary.facts}</div> : null}
          <div className="listing-muted">{LISTING_SITE_LABELS[site]} · {accountName}</div>
          {review ? (
            <div className="listing-row-extras">
              <span className="listing-review" data-status={review.status}>
                {LISTING_CAMPAIGN_LIST_TEXT.onSite(LISTING_SITE_LABELS[site], review.label)}{review.reason ? ` (${review.reason})` : ''}
              </span>
              {link ? (
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => onOpenLink(link)}>
                  <ExternalLink size={12} /> {LISTING_CAMPAIGN_LIST_TEXT.viewListing}
                </button>
              ) : null}
            </div>
          ) : null}
        </div>
      </div>
      <div className="listing-campaign-tab-actions">
        <button type="button" className="btn btn-secondary btn-sm" onClick={onView}><Eye size={14} /> {LISTING_CAMPAIGN_LIST_TEXT.viewPost}</button>
        <button type="button" className="btn btn-secondary btn-sm" onClick={onEdit}><Pencil size={14} /> {LISTING_CAMPAIGN_LIST_TEXT.editPost}</button>
      </div>
    </div>
  )
}
