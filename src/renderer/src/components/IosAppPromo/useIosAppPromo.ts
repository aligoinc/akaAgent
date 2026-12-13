import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  IOS_APP_STORE_URL, iosAppPromoAfterDismiss, iosAppPromoAfterMenuSeen, iosAppPromoAfterStoreOpen, iosAppPromoCardVisible,
  iosAppPromoHasApp, iosAppPromoMenuDot, iosAppPromoMenuItemVisible, iosAppPromoNeedsSettings, iosAppPromoPlace,
  iosAppPromoStorageKey, parseIosAppPromoState, serializeIosAppPromoState, type IosAppPromoState
} from '../../../../shared/iosAppPromo'

/**
 * Lời giới thiệu "akaBiz đã có trên iPhone" trên Desktop (akaAgentWebApp docs/AKA_ASSISTANT_WEB_FLOAT_AND_IOS_PROMO_PLAN.md
 * mục 3). Luật hiện / ẩn ở `src/shared/iosAppPromo.ts`, chép nguyên văn từ WebApp.
 *
 * "Đã có app iPhone" đọc từ cài đặt thông báo đúng một lần cho mỗi tài khoản trong một lần mở app (dùng chung cho thẻ cạnh nút
 * Trợ lý aka, mục menu và thẻ trên trang Thông báo); đã bấm "Mở App Store" thì không đọc nữa; đọc lỗi thì không mời, lần sau
 * cần (mở lại trang Thông báo, đăng nhập lại) mới thử lại.
 */
const PLACE = iosAppPromoPlace({ userAgent: navigator.userAgent, desktopApp: true })
const hasAppReads = new Map<string, Promise<boolean | null>>()
/** Trình duyệt chặn lưu thì chỉ nhớ trong lần mở app (theo tài khoản). */
const sessionStates = new Map<string, IosAppPromoState>()
/** Nút Trợ lý aka, thẻ cạnh nút và thẻ trên trang Thông báo cùng một tài khoản: báo nhau khi trạng thái đổi. */
const STATE_EVENT = 'aka-ios-app-promo:state'
/** Thẻ mời cũ trên trang Thông báo (trước 11/12/2026) nhớ lần ẩn ở khoá riêng: vẫn tính là "Để sau". */
const legacyHiddenKey = (scope: string) => `aka.iphoneAppInvite.hiddenAt:${scope}`

function readHasApp(scope: string): Promise<boolean | null> {
  let pending = hasAppReads.get(scope)
  if (!pending) {
    pending = Promise.resolve()
      .then(() => window.electronAPI.notificationCenter.getSettings())
      .then(result => result?.ok ? iosAppPromoHasApp(result.data) : null)
      .catch(() => null)
    hasAppReads.set(scope, pending)
    // Đọc lỗi thì không nhớ: lần sau cần thì đọc lại.
    void pending.then(value => { if (value === null) hasAppReads.delete(scope) })
  }
  return pending
}

/** Bài kiểm: quên kết quả đã đọc và trạng thái chỉ nhớ trong lần mở app. */
export function resetIosAppPromoCache(): void {
  hasAppReads.clear()
  sessionStates.clear()
}

function readState(scope: string): IosAppPromoState {
  const kept = sessionStates.get(scope)
  if (kept) return kept
  let state: IosAppPromoState
  try { state = parseIosAppPromoState(window.localStorage.getItem(iosAppPromoStorageKey(scope))) } catch { state = parseIosAppPromoState(null) }
  if (state.dismissedAt !== null || state.storeOpenedAt !== null) return state
  try {
    const legacy = Number(window.localStorage.getItem(legacyHiddenKey(scope)))
    if (Number.isFinite(legacy) && legacy > 0) return { ...state, dismissedAt: Math.floor(legacy) }
  } catch { /* bỏ qua */ }
  return state
}

export interface IosAppPromo {
  /** null: chưa đọc được (không mời). */
  hasApp: boolean | null
  state: IosAppPromoState
  /** Thẻ tự hiện (chưa có app, chưa ẩn 30 ngày, chưa mở App Store). */
  cardVisible: boolean
  menuItemVisible: boolean
  menuDot: boolean
  storeUrl: string
  dismiss(): void
  /** Ghi "đã mở App Store" (thôi hẳn); nơi gọi tự mở link. */
  markStoreOpened(): void
  markMenuSeen(): void
}

export function useIosAppPromo(scope: string): IosAppPromo {
  // Đọc trạng thái ngay theo tài khoản (không qua effect), để đổi tài khoản không có một lượt đọc cài đặt thừa.
  const [version, setVersion] = useState(0)
  const state = useMemo(() => scope ? readState(scope) : parseIosAppPromoState(null), [scope, version])
  const [hasApp, setHasApp] = useState<boolean | null>(null)

  useEffect(() => {
    if (!scope) return
    const onChange = (event: Event) => { if ((event as CustomEvent<string>).detail === scope) setVersion(current => current + 1) }
    window.addEventListener(STATE_EVENT, onChange)
    return () => window.removeEventListener(STATE_EVENT, onChange)
  }, [scope])

  const needsSettings = !!scope && iosAppPromoNeedsSettings(PLACE, state)
  useEffect(() => {
    setHasApp(null)
    if (!needsSettings) return
    let cancelled = false
    void readHasApp(scope).then(value => { if (!cancelled) setHasApp(value) })
    return () => { cancelled = true }
  }, [scope, needsSettings])

  const save = useCallback((update: (current: IosAppPromoState) => IosAppPromoState) => {
    if (!scope) return
    const next = update(readState(scope))
    try {
      window.localStorage.setItem(iosAppPromoStorageKey(scope), serializeIosAppPromoState(next))
      sessionStates.delete(scope)
    } catch { sessionStates.set(scope, next) }
    setVersion(current => current + 1)
    window.dispatchEvent(new CustomEvent<string>(STATE_EVENT, { detail: scope }))
  }, [scope])

  const dismiss = useCallback(() => save(current => iosAppPromoAfterDismiss(current, Date.now())), [save])
  const markStoreOpened = useCallback(() => save(current => iosAppPromoAfterStoreOpen(current, Date.now())), [save])
  const markMenuSeen = useCallback(() => save(current => iosAppPromoAfterMenuSeen(current)), [save])
  return {
    hasApp,
    state,
    cardVisible: !!scope && iosAppPromoCardVisible({ place: PLACE, hasApp, state, nowMs: Date.now() }),
    menuItemVisible: !!scope && iosAppPromoMenuItemVisible(PLACE, hasApp),
    menuDot: !!scope && iosAppPromoMenuDot(PLACE, hasApp, state),
    storeUrl: IOS_APP_STORE_URL,
    dismiss,
    markStoreOpened,
    markMenuSeen
  }
}
