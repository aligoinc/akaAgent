/**
 * Tin cùng tiêu đề tài khoản đã đăng / đang chờ đăng lên trang (src/main/services/listingPostService.ts findListingHistory): form chỉ báo, không
 * chặn lưu. Hỏi lại khi tiêu đề / tài khoản đổi (chờ một chút sau lần gõ cuối); lỗi thì thôi báo.
 */
import { useEffect, useMemo, useState } from 'react'
import { listingValue, type ListingDraft, type ListingHistoryItem, type ListingSite } from '../../../../shared/listingPost'
import { callListingPost } from './listingPostApi'

const DEBOUNCE_MS = 1200

export function useListingHistory(args: {
  enabled: boolean
  draft: ListingDraft
  targets: Array<{ site: ListingSite; accountId: number }>
  excludeGroupId: string | null
}): ListingHistoryItem[] {
  const { enabled, draft, targets, excludeGroupId } = args
  const title = String(listingValue(draft, 'title') ?? '').trim().replace(/\s+/g, ' ')
  const key = useMemo(() => JSON.stringify({ title, targets: targets.map(target => [target.site, target.accountId]), excludeGroupId }),
    [excludeGroupId, targets, title])
  const [result, setResult] = useState<{ key: string; items: ListingHistoryItem[] } | null>(null)

  useEffect(() => {
    if (!enabled || title.length < 10 || !targets.length) return
    let alive = true
    const timer = setTimeout(() => {
      callListingPost<ListingHistoryItem[]>('history', { title, targets, excludeGroupId } as unknown as Record<string, unknown>)
        .then(items => { if (alive) setResult({ key, items: Array.isArray(items) ? items : [] }) })
        .catch(() => { if (alive) setResult({ key, items: [] }) })
    }, DEBOUNCE_MS)
    return () => { alive = false; clearTimeout(timer) }
  }, [enabled, excludeGroupId, key, targets, title])

  return enabled && result && result.key === key ? result.items : []
}
