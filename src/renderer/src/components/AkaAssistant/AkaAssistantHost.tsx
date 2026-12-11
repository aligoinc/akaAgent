import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent } from 'react'
import { createPortal } from 'react-dom'
import {
  Bug, CalendarClock, ChevronDown, Lightbulb, Maximize2, MessageCircle, MessageCircleQuestion, Minimize2, MoreHorizontal,
  RotateCcw, Settings, Smartphone, Sparkles, Star
} from 'lucide-react'
import { isAiAssistantActive, type AiAssistantBusinessProfile } from './contract'
import { controlApi } from './assistantApi'
import { AssistantChat } from './AssistantChat'
import { AssistantSchedules } from './AssistantSchedules'
import { BusinessProfileSettings } from './BusinessProfileSettings'
import { ProactivePrefsSection } from './AssistantProactive'
import { AssistantNavigationProvider } from './navigation'
import { useAssistantStream } from './useAssistantStream'
import { useAkaAssistantStore, type AkaAssistantTab } from '../../stores/akaAssistantStore'
import { useNotificationCenterStore } from '../../stores/notificationCenterStore'
import { useUiStore } from '../../stores/uiStore'
import { useCustomerFeedbackStore, type FeedbackFormKind } from '../CustomerFeedback/CustomerFeedbackLauncher'
import { IosAppPromoCard } from '../IosAppPromo/IosAppPromoCard'
import { useIosAppPromo } from '../IosAppPromo/useIosAppPromo'
import { IOS_APP_PROMO_COPY } from '../../../../shared/iosAppPromo'
import './assistant.css'
import './akaAssistantDesktop.css'

/** Chờ thẻ của thông báo hiện trong hộp (lượt đọc thêm mục mới) trước khi mở chỗ cũ của thông báo (như Web). */
const NOTICE_WAIT_MS = 4000
const LAUNCHER_SIZE = 48
const LAUNCHER_INSET = 20
const SNAP_DISTANCE = 48
const POSITION_KEY = 'aka.assistant.launcher.v1'
const PREFS_KEY = 'aka.assistant.prefs.v1'
/** Trang có nội dung web nhúng sát mép phải (nút gửi tin): nút thu thành tab mỏng ở mép phải. */
const EDGE_PAGES = new Set(['browsers', 'chat', 'fb-messages'])
/** Thẻ "akaBiz đã có trên iPhone" không tự hiện ở các trang này (trang Thông báo có thẻ riêng). */
const NO_PROMO_PAGES = new Set([...EDGE_PAGES, 'notifications'])
const IS_MAC = (window.electronAPI?.platform ?? navigator.platform).toLowerCase().includes('darwin') || /mac/i.test(navigator.platform)
export const AKA_ASSISTANT_SHORTCUT_LABEL = IS_MAC ? '⌘J' : 'Ctrl+J'

interface LauncherPosition { x: number; y: number }
interface AssistantPrefs { edgeTab: boolean }

function titlebarHeight(): number {
  return parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--titlebar-height')) || 36
}

function clampPosition(position: LauncherPosition): LauncherPosition {
  const maxX = Math.max(8, window.innerWidth - LAUNCHER_SIZE - 8)
  const maxY = Math.max(8, window.innerHeight - LAUNCHER_SIZE - 8)
  return { x: Math.min(maxX, Math.max(8, position.x)), y: Math.min(maxY, Math.max(titlebarHeight() + 8, position.y)) }
}

/** Thả gần mép trái / phải thì hút về mép (cách mép LAUNCHER_INSET). */
function snapPosition(position: LauncherPosition): LauncherPosition {
  const right = window.innerWidth - LAUNCHER_SIZE - LAUNCHER_INSET
  let x = position.x
  if (Math.abs(x - right) <= SNAP_DISTANCE || x > right) x = right
  else if (x - LAUNCHER_INSET <= SNAP_DISTANCE) x = LAUNCHER_INSET
  return clampPosition({ x, y: position.y })
}

/** Vị trí đã lưu là khoảng cách tới mép phải / dưới, để đổi cỡ cửa sổ nút vẫn ở góc khách đã chọn. */
function readSavedPosition(): { right: number; bottom: number } | null {
  try {
    const raw = JSON.parse(localStorage.getItem(POSITION_KEY) ?? 'null') as { right?: unknown; bottom?: unknown } | null
    if (raw && Number.isFinite(raw.right) && Number.isFinite(raw.bottom)) return { right: Number(raw.right), bottom: Number(raw.bottom) }
  } catch { /* vị trí hỏng: dùng góc mặc định */ }
  return null
}

function positionFromSaved(saved: { right: number; bottom: number } | null): LauncherPosition {
  const right = saved?.right ?? LAUNCHER_INSET
  const bottom = saved?.bottom ?? LAUNCHER_INSET
  return clampPosition({ x: window.innerWidth - LAUNCHER_SIZE - right, y: window.innerHeight - LAUNCHER_SIZE - bottom })
}

function readPrefs(): AssistantPrefs {
  try {
    const raw = JSON.parse(localStorage.getItem(PREFS_KEY) ?? 'null') as Partial<AssistantPrefs> | null
    return { edgeTab: raw?.edgeTab !== false }
  } catch { return { edgeTab: true } }
}

function isShortcut(event: KeyboardEvent): boolean {
  if (event.altKey || event.shiftKey || event.repeat) return false
  if (!(IS_MAC ? event.metaKey : event.ctrlKey)) return false
  return event.key === 'j' || event.key === 'J' || event.code === 'KeyJ'
}

interface MenuState { x: number; y: number; from: 'launcher' | 'header'; promoNew?: boolean }

export interface AkaAssistantHostProps {
  /** `${organizationId}:${staffId}`: đổi tài khoản thì mọi thứ của tài khoản cũ bị bỏ. */
  scope: string
  activePage: string
  /** Mở một màn của app theo đường dẫn kiểu Web (`/campaigns?campaign=…`, link Chat Web…). */
  onOpenPath(path: string): void
  /** Tài khoản mở được Thư viện media (để hiện link "Mở Thư viện media" dưới ảnh). */
  mediaAvailable: boolean
}

/**
 * Trợ lý aka trên Desktop: nút nổi góc dưới phải (gộp Góp ý / Báo lỗi), khung trò chuyện 440×680 hoặc cột phải, phím tắt Ctrl+J.
 * Dùng chung giao diện và hợp đồng với Trợ lý aka của Web (`components/AkaAssistant/*` chép từ akaAgentWebApp).
 * Gọi API: một lượt đọc hộp khi đăng nhập; khung đóng mà không còn việc thì không hỏi gì thêm.
 * Thẻ "akaBiz đã có trên iPhone" (khi nhân viên chưa có iPhone nhận thông báo) hiện ngay trên nút và có mục trong menu của nút.
 */
export default function AkaAssistantHost({ scope, activePage, onOpenPath, mediaAvailable }: AkaAssistantHostProps) {
  const open = useAkaAssistantStore(store => store.open)
  const docked = useAkaAssistantStore(store => store.docked)
  const tab = useAkaAssistantStore(store => store.tab)
  const scheduleView = useAkaAssistantStore(store => store.scheduleView)
  const available = useAkaAssistantStore(store => store.available)
  const focus = useAkaAssistantStore(store => store.focus)
  const unreadCount = useNotificationCenterStore(store => store.unreadCount)
  const setUnreadCount = useNotificationCenterStore(store => store.setUnreadCount)
  const [everOpened, setEverOpened] = useState(false)
  const [prefs, setPrefs] = useState(readPrefs)
  const [menu, setMenu] = useState<MenuState | null>(null)
  const [cardOpenedFromMenu, setCardOpenedFromMenu] = useState(false)
  const panelRef = useRef<HTMLDivElement>(null)
  const store = useAkaAssistantStore.getState
  const promo = useIosAppPromo(scope)

  // Đổi tài khoản / đăng xuất: đóng khung, bỏ trạng thái của tài khoản cũ.
  useEffect(() => {
    store().reset()
    setEverOpened(false)
    setMenu(null)
    setCardOpenedFromMenu(false)
    return () => store().reset()
  }, [scope, store])

  useEffect(() => { if (open) setEverOpened(true) }, [open])

  const chatVisible = open && tab === 'chat'
  const stream = useAssistantStream(scope, chatVisible, { unreadCount, onUnreadCount: setUnreadCount })

  // Máy chủ chưa có Trợ lý cho Desktop / tài khoản không dùng được: chỉ còn nút Góp ý / Báo lỗi.
  useEffect(() => {
    if (stream.state.status === 'unavailable') store().setAvailable(false)
    else if (stream.state.status === 'ready') store().setAvailable(true)
  }, [stream.state.status, store])

  const working = useMemo(() => stream.state.items.filter(item => item.kind === 'work' && isAiAssistantActive(item.status)).length,
    [stream.state.items])

  // Xong việc khi khung đang đóng: chấm xanh trên nút tới khi mở xem, kèm bong bóng nhỏ 6 giây.
  const [doneNotice, setDoneNotice] = useState<string | null>(null)
  const [doneDot, setDoneDot] = useState(false)
  const previousWorking = useRef(0)
  useEffect(() => {
    const before = previousWorking.current
    previousWorking.current = working
    if (before > 0 && working < before && !open) {
      const finished = [...stream.state.items].reverse().find(item => item.kind === 'work' && !isAiAssistantActive(item.status))
      setDoneDot(true)
      setDoneNotice(finished?.question ? `Đã xong: ${finished.question.split('\n')[0]!.slice(0, 80)}` : 'aka đã làm xong việc')
    }
  }, [working, open, stream.state.items])
  useEffect(() => { if (open) { setDoneDot(false); setDoneNotice(null) } }, [open])
  useEffect(() => {
    if (!doneNotice) return
    const timer = window.setTimeout(() => setDoneNotice(null), 6000)
    return () => window.clearTimeout(timer)
  }, [doneNotice])

  // Thông báo nổi mở khung: không thấy mục của thông báo sau NOTICE_WAIT_MS thì mở chỗ cũ (trang Thông báo).
  const focusNotificationId = focus?.notificationId ?? null
  const noticeFound = focusNotificationId !== null && stream.state.items.some(item => item.notice?.notificationId === focusNotificationId)
  useEffect(() => {
    if (!focus?.fallback || noticeFound || stream.state.status === 'loading') return
    const fallback = focus.fallback
    const delay = stream.state.status === 'ready' ? NOTICE_WAIT_MS : 0
    const timer = window.setTimeout(() => { store().closePanel(); fallback() }, delay)
    return () => window.clearTimeout(timer)
  }, [focus, noticeFound, stream.state.status, store])

  const navigate = useCallback((path: string) => {
    if (path.startsWith('/assistant/schedules')) {
      const raw = new URLSearchParams(path.split('?')[1] ?? '').get('schedule')
      store().openPanel({ tab: 'schedules', scheduleView: raw && /^[1-9][0-9]{0,15}$/.test(raw) ? { mode: 'runs', scheduleId: Number(raw) } : { mode: 'list' } })
      return
    }
    if (path === '/assistant' || path.startsWith('/assistant?')) { store().openPanel({ tab: 'chat' }); return }
    // Khung nổi đè lên màn vừa mở: thu nhỏ lại để khách thấy; khung dạng cột thì giữ.
    if (!store().docked) store().closePanel()
    onOpenPath(path)
  }, [onOpenPath, store])

  const openSchedule = useCallback((scheduleId: number, mode: 'edit' | 'runs') => {
    store().openPanel({ tab: 'schedules', scheduleView: { mode, scheduleId } })
  }, [store])

  // Phím tắt Ctrl+J / ⌘J: mở / đóng khung (ô đang gõ chữ vẫn nhận phím tắt, như các app chat).
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      // Esc khi con trỏ không nằm ở đâu (vừa đóng hộp khác, bấm ra nền): thu nhỏ khung đang mở.
      // Con trỏ trong ô / hộp khác thì Esc là của nơi đó.
      // Con trỏ còn ở nút (vừa bấm chuột mở khung, ô soạn chưa kịp nhận con trỏ) cũng tính là "không ở đâu".
      const active = document.activeElement
      const idle = !active || active === document.body || active.classList.contains('aka-assistant-launcher')
      if (event.key === 'Escape' && !event.defaultPrevented && store().open && idle) {
        store().closePanel()
        return
      }
      if (!isShortcut(event) || store().available === false) return
      event.preventDefault()
      store().togglePanel()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [store])

  // Mở khung: đưa con trỏ vào ô soạn; đóng: trả về nút.
  // Ô soạn chưa có ngay (khung đang nạp): chờ tối đa 3 giây, và không lấy con trỏ khi khách đã bấm sang chỗ khác.
  useEffect(() => {
    if (!open || tab !== 'chat') return
    let tries = 0
    let timer = 0
    const tryFocus = () => {
      const input = panelRef.current?.querySelector<HTMLTextAreaElement>('textarea')
      const active = document.activeElement
      const free = !active || active === document.body || active.classList.contains('aka-assistant-launcher')
      if (input) { if (free || tries === 0) input.focus({ preventScroll: true }); return }
      if (++tries < 60) timer = window.setTimeout(tryFocus, 50)
    }
    timer = window.setTimeout(tryFocus, 30)
    return () => window.clearTimeout(timer)
  }, [open, tab])

  const onPanelKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.key !== 'Escape' || event.defaultPrevented) return
    // Esc trong danh sách agent "/" chỉ đóng danh sách đó (AssistantChat tự xử lý).
    if ((event.target as HTMLElement | null)?.closest?.('.assistant-command-menu, [role="listbox"]')) return
    if (menu) { setMenu(null); return }
    store().closePanel()
  }

  const openFeedback = useCallback((kind: FeedbackFormKind) => {
    setMenu(null)
    useCustomerFeedbackStore.getState().open(kind)
  }, [])

  // Nhãn "Mới" giữ trong lần mở menu này; lần mở sau thì thôi.
  const openMenu = useCallback((next: MenuState) => {
    setMenu({ ...next, promoNew: promo.menuDot })
    if (promo.menuDot) promo.markMenuSeen()
  }, [promo])

  const openPromo = useCallback(() => {
    setMenu(null)
    store().closePanel()
    setCardOpenedFromMenu(true)
  }, [store])

  const savePrefs = (next: AssistantPrefs) => {
    setPrefs(next)
    try { localStorage.setItem(PREFS_KEY, JSON.stringify(next)) } catch { /* bỏ qua */ }
  }

  const status = stream.state.status
  const subtitle = working > 0 ? `Đang làm ${working} việc` : status === 'unavailable' ? (stream.state.error ?? 'Chưa dùng được') : 'Trợ lý của bạn trên akaAgent'
  const edgeMode = prefs.edgeTab && EDGE_PAGES.has(activePage)
  const cardVisible = !open && (cardOpenedFromMenu ? promo.menuItemVisible : promo.cardVisible && !NO_PROMO_PAGES.has(activePage))
  const closeCard = (storeOpened: boolean) => {
    if (storeOpened) promo.markStoreOpened()
    else promo.dismiss()
    setCardOpenedFromMenu(false)
  }

  return createPortal(
    <AssistantNavigationProvider navigate={navigate}>
      <Launcher
        available={available}
        open={open}
        edgeMode={edgeMode}
        unread={unreadCount ?? 0}
        working={working > 0}
        doneDot={doneDot}
        newDot={promo.menuDot}
        doneNotice={doneNotice}
        onToggle={() => store().togglePanel()}
        onMenu={openMenu}
      />
      {menu && <AssistantMenu menu={menu} available={available !== false} promoItem={promo.menuItemVisible} promoNew={!!menu.promoNew}
        onClose={() => setMenu(null)}
        onOpenAssistant={() => { setMenu(null); store().openPanel() }}
        onOpenSettings={() => { setMenu(null); store().openPanel({ tab: 'settings' }) }}
        onFeedback={openFeedback}
        onPromo={openPromo}
        onResetPosition={() => { setMenu(null); window.dispatchEvent(new Event('aka-assistant:reset-launcher')) }} />}
      {cardVisible && (
        <div className="ios-app-promo-slot">
          <IosAppPromoCard storeUrl={promo.storeUrl} autoFocus={cardOpenedFromMenu}
            onOpenStore={() => closeCard(true)} onLater={() => closeCard(false)} />
        </div>
      )}
      {everOpened && available !== false && (
        <div ref={panelRef} className={`aka-assistant-root aka-assistant-panel${docked ? ' is-docked' : ''}`} hidden={!open}
          role="dialog" aria-label="Trợ lý aka" onKeyDown={onPanelKeyDown}>
          <header className="aka-assistant-head">
            <span className="aka-assistant-mark" aria-hidden="true"><Sparkles size={17} /></span>
            <div className="aka-assistant-title">
              <strong>Trợ lý aka</strong>
              <span>{subtitle}</span>
            </div>
            <button type="button" className="aka-assistant-icon-btn" onClick={() => store().setDocked(!docked)}
              title={docked ? 'Thu về khung nổi' : 'Mở rộng thành cột bên phải'} aria-label={docked ? 'Thu về khung nổi' : 'Mở rộng thành cột bên phải'}>
              {docked ? <Minimize2 size={16} /> : <Maximize2 size={16} />}
            </button>
            <button type="button" className="aka-assistant-icon-btn" title="Thêm" aria-label="Thêm" aria-haspopup="menu"
              onClick={event => {
                const rect = event.currentTarget.getBoundingClientRect()
                openMenu({ x: rect.right, y: rect.bottom + 4, from: 'header' })
              }}>
              <MoreHorizontal size={17} />
            </button>
            <button type="button" className="aka-assistant-icon-btn" onClick={() => store().closePanel()}
              title={`Thu nhỏ (Esc · ${AKA_ASSISTANT_SHORTCUT_LABEL})`} aria-label="Thu nhỏ">
              <ChevronDown size={18} />
            </button>
          </header>
          <nav className="aka-assistant-tabs" aria-label="Trợ lý aka">
            <TabButton tab="chat" current={tab} icon={<MessageCircle size={15} aria-hidden="true" />} label="Trò chuyện"
              count={working} />
            <TabButton tab="schedules" current={tab} icon={<CalendarClock size={15} aria-hidden="true" />} label="Hẹn lịch aka"
              onSelect={() => store().setScheduleView({ mode: 'list' })} />
            <TabButton tab="settings" current={tab} icon={<Settings size={15} aria-hidden="true" />} label="Cài đặt" />
          </nav>
          <div className="aka-assistant-body">
            <div className="assistant-pane" hidden={tab !== 'chat'}>
              <AssistantChat stream={stream} onOpenSchedule={openSchedule} mediaPath={mediaAvailable ? '/media' : null}
                focusNotificationId={focusNotificationId}
                visible={chatVisible} />
            </div>
            <div className="assistant-pane" hidden={tab !== 'schedules'}>
              <div className="aka-assistant-scroll-pane">
                <AssistantSchedules scope={scope} active={open && tab === 'schedules'} view={scheduleView}
                  onView={view => store().setScheduleView(view)} revision={stream.state.schedulesRevision} onRunStarted={stream.addItem} />
              </div>
            </div>
            {tab === 'settings' && (
              <div className="assistant-pane">
                <div className="aka-assistant-scroll-pane">
                  <AssistantSettings scope={scope} prefs={prefs} onPrefs={savePrefs} onFeedback={openFeedback} />
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </AssistantNavigationProvider>,
    document.body
  )
}

function TabButton({ tab, current, icon, label, count = 0, onSelect }: {
  tab: AkaAssistantTab; current: AkaAssistantTab; icon: React.ReactNode; label: string; count?: number; onSelect?(): void
}) {
  const active = tab === current
  return (
    <button type="button" className={`aka-assistant-tab${active ? ' is-active' : ''}`} aria-current={active ? 'page' : undefined}
      onClick={() => { onSelect?.(); useAkaAssistantStore.getState().setTab(tab) }}>
      {icon} {label}
      {count > 0 && <span className="assistant-tab-count" aria-label={`${count} việc đang làm`}>{count}</span>}
    </button>
  )
}

function AssistantSettings({ scope, prefs, onPrefs, onFeedback }: {
  scope: string; prefs: AssistantPrefs; onPrefs(next: AssistantPrefs): void; onFeedback(kind: FeedbackFormKind): void
}) {
  const showAlert = useUiStore(state => state.showAlert)
  const [profile, setProfile] = useState<AiAssistantBusinessProfile | null>(null)
  useEffect(() => {
    const controller = new AbortController()
    void Promise.resolve().then(() => controlApi.aiAssistant.businessProfile(controller.signal))
      .then(next => { if (!controller.signal.aborted && next) setProfile(next) }, () => undefined)
    return () => controller.abort()
  }, [scope])
  return (
    <div className="aka-assistant-settings">
      {profile?.enabled && <BusinessProfileSettings key={scope} initial={profile} onChange={setProfile} />}
      <ProactivePrefsSection onError={message => showAlert(message, 'error')} />
      <section className="aka-assistant-settings-card" aria-labelledby="aka-assistant-launcher-prefs">
        <h3 id="aka-assistant-launcher-prefs">Nút Trợ lý aka</h3>
        <label className="aka-assistant-check">
          <input type="checkbox" checked={prefs.edgeTab} onChange={event => onPrefs({ ...prefs, edgeTab: event.target.checked })} />
          <span>Ở trang Trình duyệt, Chat, Tin nhắn Facebook: thu nút thành tab nhỏ ở mép phải để không che nút gửi tin.</span>
        </label>
        <p className="notification-block-hint">
          Mở hoặc đóng nhanh: <span className="aka-assistant-kbd">{AKA_ASSISTANT_SHORTCUT_LABEL}</span>. Kéo nút để đổi chỗ; chuột phải vào nút để đưa về góc phải.
        </p>
      </section>
      <section className="aka-assistant-settings-card" aria-labelledby="aka-assistant-feedback">
        <h3 id="aka-assistant-feedback">Góp ý cho akaBiz</h3>
        <div className="business-profile-actions" style={{ marginTop: 0 }}>
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => onFeedback('support_rating')}><Star size={14} /> Đánh giá hỗ trợ khách hàng</button>
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => onFeedback('report_feature')}><Bug size={14} /> Báo lỗi / đề xuất tính năng</button>
        </div>
      </section>
    </div>
  )
}

function AssistantMenu({ menu, available, promoItem, promoNew, onClose, onOpenAssistant, onOpenSettings, onFeedback, onPromo, onResetPosition }: {
  menu: MenuState; available: boolean; promoItem: boolean; promoNew: boolean; onClose(): void; onOpenAssistant(): void; onOpenSettings(): void
  onFeedback(kind: FeedbackFormKind): void; onPromo(): void; onResetPosition(): void
}) {
  const ref = useRef<HTMLDivElement>(null)
  const [position, setPosition] = useState({ left: menu.x, top: menu.y })
  useLayoutEffect(() => {
    const rect = ref.current?.getBoundingClientRect()
    if (!rect) return
    const left = menu.from === 'header' ? menu.x - rect.width : menu.x
    const top = menu.from === 'launcher' ? menu.y - rect.height - 8 : menu.y
    setPosition({
      left: Math.max(8, Math.min(left, window.innerWidth - rect.width - 8)),
      top: Math.max(titlebarHeight() + 4, Math.min(top, window.innerHeight - rect.height - 8))
    })
    ref.current?.querySelector<HTMLButtonElement>('button')?.focus({ preventScroll: true })
  }, [menu])
  useEffect(() => {
    const onDown = (event: MouseEvent) => { if (!ref.current?.contains(event.target as Node)) onClose() }
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') { event.stopPropagation(); onClose() } }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey, true)
    window.addEventListener('blur', onClose)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey, true)
      window.removeEventListener('blur', onClose)
    }
  }, [onClose])
  return (
    <div ref={ref} className="aka-assistant-menu" role="menu" style={position}>
      {available && menu.from === 'launcher' && <button type="button" role="menuitem" onClick={onOpenAssistant}>
        <Sparkles size={15} /> Mở Trợ lý aka <span className="aka-assistant-kbd">{AKA_ASSISTANT_SHORTCUT_LABEL}</span>
      </button>}
      {available && menu.from === 'header' && <button type="button" role="menuitem" onClick={onOpenSettings}>
        <Settings size={15} /> Cài đặt trợ lý
      </button>}
      {available && <hr />}
      <button type="button" role="menuitem" onClick={() => onFeedback('support_rating')}><Star size={15} /> Đánh giá hỗ trợ khách hàng</button>
      <button type="button" role="menuitem" onClick={() => onFeedback('report_feature')}><Lightbulb size={15} /> Báo lỗi / đề xuất tính năng</button>
      {promoItem && <>
        <hr />
        <button type="button" role="menuitem" onClick={onPromo}>
          <Smartphone size={15} /> {IOS_APP_PROMO_COPY.menuItem}
          {promoNew && <span className="aka-assistant-new">{IOS_APP_PROMO_COPY.newBadge}</span>}
        </button>
      </>}
      {menu.from === 'launcher' && <>
        <hr />
        <button type="button" role="menuitem" onClick={onResetPosition}><RotateCcw size={15} /> Đưa nút về góc phải</button>
      </>}
    </div>
  )
}

function Launcher({ available, open, edgeMode, unread, working, doneDot, newDot, doneNotice, onToggle, onMenu }: {
  available: boolean | null; open: boolean; edgeMode: boolean; unread: number; working: boolean; doneDot: boolean; newDot: boolean
  doneNotice: string | null; onToggle(): void; onMenu(menu: MenuState): void
}) {
  const [position, setPosition] = useState(() => positionFromSaved(readSavedPosition()))
  const [dragging, setDragging] = useState(false)
  const [hover, setHover] = useState(false)
  const drag = useRef<{ pointerId: number; startX: number; startY: number; origin: LauncherPosition; moved: boolean } | null>(null)
  const suppressClick = useRef(false)
  const longPress = useRef<number | null>(null)
  const feedbackOnly = available === false
  const badge = unread > 0 ? (unread > 9 ? '9+' : String(unread)) : null

  useEffect(() => {
    const resize = () => setPosition(positionFromSaved(readSavedPosition()))
    const reset = () => {
      try { localStorage.removeItem(POSITION_KEY) } catch { /* bỏ qua */ }
      setPosition(positionFromSaved(null))
    }
    window.addEventListener('resize', resize)
    window.addEventListener('aka-assistant:reset-launcher', reset)
    return () => { window.removeEventListener('resize', resize); window.removeEventListener('aka-assistant:reset-launcher', reset) }
  }, [])

  const isCorner = Math.abs(position.x - (window.innerWidth - LAUNCHER_SIZE - LAUNCHER_INSET)) < 2
    && Math.abs(position.y - (window.innerHeight - LAUNCHER_SIZE - LAUNCHER_INSET)) < 2

  const openMenuAt = (x: number, y: number) => onMenu({ x, y, from: 'launcher' })
  const clearLongPress = () => { if (longPress.current !== null) { window.clearTimeout(longPress.current); longPress.current = null } }

  const onPointerDown = (event: ReactPointerEvent<HTMLButtonElement>) => {
    if (!event.isPrimary || event.button !== 0) return
    suppressClick.current = false
    drag.current = { pointerId: event.pointerId, startX: event.clientX, startY: event.clientY, origin: position, moved: false }
    event.currentTarget.setPointerCapture(event.pointerId)
    clearLongPress()
    const { clientX, clientY } = event
    // Giữ lâu không kéo: mở menu (như chuột phải).
    longPress.current = window.setTimeout(() => {
      longPress.current = null
      if (drag.current && !drag.current.moved) { suppressClick.current = true; openMenuAt(clientX, clientY) }
    }, 600)
  }
  const onPointerMove = (event: ReactPointerEvent<HTMLButtonElement>) => {
    const current = drag.current
    if (!current || current.pointerId !== event.pointerId) return
    const dx = event.clientX - current.startX
    const dy = event.clientY - current.startY
    if (!current.moved && Math.hypot(dx, dy) < 5) return
    current.moved = true
    suppressClick.current = true
    clearLongPress()
    setDragging(true)
    setPosition(clampPosition({ x: current.origin.x + dx, y: current.origin.y + dy }))
  }
  const onPointerEnd = (event: ReactPointerEvent<HTMLButtonElement>) => {
    const current = drag.current
    if (!current || current.pointerId !== event.pointerId) return
    drag.current = null
    clearLongPress()
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId)
    if (!current.moved) return
    setDragging(false)
    setPosition(previous => {
      const snapped = snapPosition(previous)
      try {
        localStorage.setItem(POSITION_KEY, JSON.stringify({
          right: window.innerWidth - LAUNCHER_SIZE - snapped.x, bottom: window.innerHeight - LAUNCHER_SIZE - snapped.y
        }))
      } catch { /* bỏ qua */ }
      return snapped
    })
  }

  if (edgeMode && !feedbackOnly) {
    if (open) return null
    return (
      <button type="button" className="aka-assistant-edge" style={{ top: '40%' }} onClick={onToggle}
        onContextMenu={event => { event.preventDefault(); openMenuAt(event.clientX - 220, event.clientY) }}
        title={`Trợ lý aka · ${AKA_ASSISTANT_SHORTCUT_LABEL}`} aria-label={badge ? `Trợ lý aka, ${badge} chưa đọc` : 'Trợ lý aka'}>
        <Sparkles size={15} aria-hidden="true" />
        {(badge || doneDot) && <span className="aka-assistant-edge-dot" aria-hidden="true" />}
      </button>
    )
  }

  const label = feedbackOnly ? 'Gửi đánh giá hoặc báo lỗi' : badge ? `Trợ lý aka, ${badge} chưa đọc` : 'Trợ lý aka'
  return (
    <>
      <button
        type="button"
        className={`aka-assistant-launcher${dragging ? ' is-dragging' : ''}${open ? ' is-open' : ''}${feedbackOnly ? ' is-feedback-only' : ''}${isCorner ? ' is-corner' : ''}`}
        style={{ left: position.x, top: position.y }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerEnd}
        onPointerCancel={onPointerEnd}
        onLostPointerCapture={onPointerEnd}
        onMouseEnter={() => setHover(true)}
        onMouseLeave={() => setHover(false)}
        onContextMenu={event => { event.preventDefault(); openMenuAt(event.clientX, event.clientY) }}
        onClick={event => {
          if (suppressClick.current && event.detail !== 0) { suppressClick.current = false; return }
          if (feedbackOnly) {
            const rect = event.currentTarget.getBoundingClientRect()
            openMenuAt(rect.left, rect.top)
            return
          }
          onToggle()
        }}
        aria-label={label}
        aria-haspopup={feedbackOnly ? 'menu' : 'dialog'}
        aria-expanded={open}
      >
        {feedbackOnly ? <MessageCircleQuestion size={18} /> : <Sparkles size={22} />}
        {!feedbackOnly && working && <span className="aka-assistant-launcher-ring" aria-hidden="true" />}
        {!feedbackOnly && badge && <span className="aka-assistant-badge">{badge}</span>}
        {!feedbackOnly && !badge && doneDot && <span className="aka-assistant-done-dot" aria-hidden="true" />}
        {!badge && !doneDot && newDot && <span className="aka-assistant-new-dot" aria-hidden="true" />}
      </button>
      {!open && !dragging && (hover || doneNotice) && (
        <span className={`aka-assistant-tip${doneNotice && !hover ? ' is-done' : ''}`} role={doneNotice && !hover ? 'status' : undefined}
          style={{ right: Math.max(8, window.innerWidth - position.x + 10), bottom: Math.max(8, window.innerHeight - position.y - LAUNCHER_SIZE + 10) }}>
          {hover
            ? (feedbackOnly ? 'Đánh giá / báo lỗi · chuột phải để chọn' : `Trợ lý aka · ${AKA_ASSISTANT_SHORTCUT_LABEL}`)
            : doneNotice}
        </span>
      )}
    </>
  )
}
