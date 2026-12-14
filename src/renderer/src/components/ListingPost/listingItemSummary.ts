/**
 * Ảnh bìa và dòng tóm tắt (giá · diện tích · pháp lý · số ảnh) của tin lấy về từ nguồn, cho màn "Tin chờ duyệt"
 * (bản thiết kế KhGgd5QFKRNuL7Lrf7HHWP). Đọc tin đã lưu bằng lệnh `get` sẵn có, chỉ khi tin hiện ra, mỗi tin một lần.
 */
import { useEffect, useRef, useState } from 'react'
import { formatListingValue, listingValue, type ListingDraft } from '../../../../shared/listingPost'
import { callListingPost } from './listingPostApi'

export interface ListingItemSummary {
  cover: string | null
  facts: string
}

const PRICE_SUFFIX: Record<string, string> = { per_m2: '/m²', per_month: '/tháng' }

export function listingDraftSummary(draft: ListingDraft | null | undefined): ListingItemSummary {
  if (!draft || typeof draft !== 'object' || !draft.fields) return { cover: null, facts: '' }
  const parts: string[] = []
  const unit = String(listingValue(draft, 'priceUnit') ?? '')
  const price = listingValue(draft, 'price')
  if (unit === 'negotiable') parts.push(formatListingValue('priceUnit', unit))
  else if (price !== null) parts.push(`${formatListingValue('price', price)}${PRICE_SUFFIX[unit] ?? ''}`)
  const area = listingValue(draft, 'area')
  if (area !== null) parts.push(formatListingValue('area', area))
  const legal = listingValue(draft, 'legal')
  if (legal !== null) parts.push(formatListingValue('legal', legal))
  const photos = Array.isArray(draft.photos) ? draft.photos : []
  if (photos.length) parts.push(`${photos.length} ảnh`)
  const cover = photos.find(photo => typeof photo?.cloudUrl === 'string' && /^https?:\/\//.test(photo.cloudUrl))?.cloudUrl ?? null
  return { cover, facts: parts.join(' · ') }
}

const CONCURRENCY = 3

/** Đọc tóm tắt của các tin (theo mã tin đã lưu); mỗi mã đọc một lần trong lúc form mở, tối đa 3 lượt cùng lúc. */
export function useListingItemSummaries(postIds: readonly number[]): ReadonlyMap<number, ListingItemSummary> {
  const [summaries, setSummaries] = useState<ReadonlyMap<number, ListingItemSummary>>(() => new Map())
  const requested = useRef(new Set<number>())
  const queue = useRef<number[]>([])
  const running = useRef(0)
  const alive = useRef(true)
  useEffect(() => () => { alive.current = false }, [])
  const key = postIds.join(',')
  useEffect(() => {
    for (const id of postIds) {
      if (!Number.isSafeInteger(id) || id <= 0 || requested.current.has(id)) continue
      requested.current.add(id)
      queue.current.push(id)
    }
    const pump = () => {
      while (running.current < CONCURRENCY && queue.current.length) {
        const id = queue.current.shift()!
        running.current += 1
        void callListingPost<{ draft?: ListingDraft } | null>('get', { id })
          .then(stored => listingDraftSummary(stored?.draft))
          .catch(() => ({ cover: null, facts: '' }))
          .then(summary => {
            if (alive.current) setSummaries(prev => new Map(prev).set(id, summary))
          })
          .finally(() => {
            running.current -= 1
            if (alive.current) pump()
          })
      }
    }
    pump()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])
  return summaries
}
