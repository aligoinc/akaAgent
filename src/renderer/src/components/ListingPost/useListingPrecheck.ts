/**
 * Kiểm trên trang lúc soạn tin (src/shared/listingPostPrecheck.ts): với mỗi trang đã chọn tài khoản, khi ô địa chỉ / tài khoản đổi và không còn lỗi ở
 * các ô đó thì chờ một chút rồi nhờ app mở trang đăng tin kiểm. Kết quả giữ theo khoá (cùng ô cùng giá trị thì không mở trang lại); "Kiểm tra lại"
 * thì mở lại dù đã có kết quả.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  defaultListingSiteSettings, validateListingForSite, type ListingDraft, type ListingSite, type ListingSiteOverrides, type ListingSiteSettings,
  type ListingSiteSpec
} from '../../../../shared/listingPost'
import { buildListingPostRunInput } from '../../../../shared/listingPostRun'
import {
  LISTING_PRECHECK_KEYS, listingPrecheckKey, listingPrecheckValues, type ListingPrecheckRequest, type ListingPrecheckResult
} from '../../../../shared/listingPostPrecheck'
import { ListingPostCallError, callListingPost } from './listingPostApi'

export interface ListingPrecheckState {
  /** Khoá lần kiểm cho giá trị hiện tại; null = chưa đủ ô để kiểm. */
  key: string | null
  checking: boolean
  result: ListingPrecheckResult | null
}

const DEBOUNCE_MS = 1500

export function useListingPrecheck(args: {
  enabled: boolean
  targets: Array<{ site: ListingSite; accountId: number }>
  draft: ListingDraft
  overrides: Partial<Record<ListingSite, ListingSiteOverrides>>
  settings: Partial<Record<ListingSite, ListingSiteSettings>>
  specs: Partial<Record<ListingSite, ListingSiteSpec>>
}): { states: Partial<Record<ListingSite, ListingPrecheckState>>; recheck: (site: ListingSite) => void } {
  const { enabled, targets, draft, overrides, settings, specs } = args
  // Yêu cầu kiểm của từng trang theo giá trị hiện tại (null khi ô địa chỉ còn lỗi / thiếu).
  const requests = useMemo(() => {
    const out: Partial<Record<ListingSite, ListingPrecheckRequest | null>> = {}
    for (const target of targets) {
      const spec = specs[target.site]
      if (!spec) continue
      const siteSettings = settings[target.site] ?? defaultListingSiteSettings(spec)
      const keys = new Set(LISTING_PRECHECK_KEYS[target.site])
      const blocked = validateListingForSite(draft, spec, overrides[target.site], siteSettings)
        .some(issue => keys.has(issue.field) || issue.field.startsWith('settings.posterType'))
      if (blocked) { out[target.site] = null; continue }
      const input = buildListingPostRunInput(draft, spec, overrides[target.site] || {}, siteSettings)
      out[target.site] = {
        site: target.site, accountId: target.accountId,
        values: listingPrecheckValues(target.site, input.values), poster: input.poster
      }
    }
    return out
  }, [draft, overrides, settings, specs, targets])

  const [results, setResults] = useState<Record<string, ListingPrecheckResult>>({})
  const [running, setRunning] = useState<Record<string, true>>({})
  const [force, setForce] = useState<Partial<Record<ListingSite, number>>>({})
  const resultsRef = useRef(results)
  resultsRef.current = results
  const runningRef = useRef(running)
  runningRef.current = running
  const alive = useRef(true)
  useEffect(() => () => { alive.current = false }, [])

  const keys = useMemo(() => {
    const out: Partial<Record<ListingSite, string | null>> = {}
    for (const [site, request] of Object.entries(requests) as Array<[ListingSite, ListingPrecheckRequest | null]>) out[site] = request ? listingPrecheckKey(request) : null
    return out
  }, [requests])

  useEffect(() => {
    if (!enabled) return
    const timers: ReturnType<typeof setTimeout>[] = []
    for (const [site, request] of Object.entries(requests) as Array<[ListingSite, ListingPrecheckRequest | null]>) {
      if (!request) continue
      const key = listingPrecheckKey(request)
      const forced = (force[site] || 0) > 0
      // Đã có kết quả / đang kiểm đúng giá trị này: không mở trang lại (sửa ô khác như tiêu đề không làm kiểm lại).
      if (!forced && (resultsRef.current[key] || runningRef.current[key])) continue
      timers.push(setTimeout(() => {
        setRunning(prev => ({ ...prev, [key]: true }))
        if (forced) setForce(prev => ({ ...prev, [site]: 0 }))
        callListingPost<ListingPrecheckResult>('precheck', request as unknown as Record<string, unknown>)
          .then(result => { if (alive.current) setResults(prev => ({ ...prev, [key]: result })) })
          .catch(error => {
            if (!alive.current || (error instanceof ListingPostCallError && error.code === 'cancelled')) return
            setResults(prev => ({ ...prev, [key]: { status: 'unchecked', reason: 'error', message: error instanceof Error ? error.message : undefined } }))
          })
          .finally(() => { if (alive.current) setRunning(prev => { const next = { ...prev }; delete next[key]; return next }) })
      }, forced ? 0 : DEBOUNCE_MS))
    }
    return () => { for (const timer of timers) clearTimeout(timer) }
  }, [enabled, force, requests])

  const recheck = useCallback((site: ListingSite) => {
    const key = keys[site]
    if (key) setResults(prev => { const next = { ...prev }; delete next[key]; return next })
    setForce(prev => ({ ...prev, [site]: (prev[site] || 0) + 1 }))
  }, [keys])

  const states = useMemo(() => {
    const out: Partial<Record<ListingSite, ListingPrecheckState>> = {}
    for (const [site, key] of Object.entries(keys) as Array<[ListingSite, string | null]>) {
      const result = key ? results[key] ?? null : null
      out[site] = { key, checking: !!key && (!!running[key] || (enabled && !result)), result }
    }
    return out
  }, [enabled, keys, results, running])

  return { states, recheck }
}
