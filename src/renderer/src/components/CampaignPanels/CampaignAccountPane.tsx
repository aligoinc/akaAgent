import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent, type ReactNode, type RefObject } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { PanelLeftOpen, Play, X } from 'lucide-react'
import { countAccountPanelGroups } from '../../../../shared/accountListView'
import { useCampaignStore } from '../../stores/campaignStore'
import { CAMPAIGN_PANE_MIN, CAMPAIGN_SIDE_RAIL_WIDTH, clampAccountPanel, useUiLayoutStore } from '../../stores/uiLayoutStore'

/** Trang hẹp hơn mức này thì không đủ chỗ cho tài khoản (180) + danh sách (420) + khung phải (300): khung tài khoản mở đè lên danh sách. */
const DOCK_MIN_SHELL_WIDTH = 936
/** Phần của danh sách, khung phải và các khe; khung tài khoản chỉ được dùng phần còn lại. */
const RESERVED_WIDTH = 756
/** Khung phải thu gọn còn dải nút thì nhường lại từng này cho hai khung kia. */
const SIDE_RAIL_SAVING = CAMPAIGN_PANE_MIN - CAMPAIGN_SIDE_RAIL_WIDTH
/** Bấm vào các lớp nổi này (hộp thoại, menu mở từ khung tài khoản) không tính là bấm ra ngoài. */
const FLOATING = '.modal-overlay, .context-menu, [role="menu"], [role="dialog"], [role="alertdialog"], .report-filter-popover, .app-toast-host, .app-sidebar'

/** Trang Chiến dịch đủ rộng để đặt khung tài khoản cạnh danh sách hay không. */
export function useAccountPaneDockable(shellRef: RefObject<HTMLElement | null>, enabled: boolean): boolean {
  const [dockable, setDockable] = useState(true)
  const sideCollapsed = useUiLayoutStore(state => state.sideCollapsed)
  useLayoutEffect(() => {
    const shell = shellRef.current
    if (!shell || !enabled) return
    const read = () => {
      const width = shell.getBoundingClientRect().width
      // Trang đang ẩn thì bề rộng là 0: giữ kết quả cũ.
      if (width > 0) setDockable(width >= DOCK_MIN_SHELL_WIDTH - (sideCollapsed ? SIDE_RAIL_SAVING : 0))
    }
    read()
    const observer = new ResizeObserver(read)
    observer.observe(shell)
    return () => observer.disconnect()
  }, [shellRef, enabled, sideCollapsed])
  return dockable
}

interface CampaignAccountPaneProps {
  isActive: boolean
  dockable: boolean
  /** AccountPanel luôn được dựng (nhận yêu cầu mở form từ nơi khác), chỉ ẩn khi đóng. */
  children: ReactNode
}

/** Khung tài khoản bên trái của giao diện mới: mặc định hiện, ẩn / hiện được, kéo mép phải để đổi bề rộng. */
export default function CampaignAccountPane({ isActive, dockable, children }: CampaignAccountPaneProps) {
  const { shown, width, drawerOpen, sideCollapsed, setWidth, setDrawerOpen } = useUiLayoutStore(useShallow(state => ({
    shown: state.accountPanelShown, width: state.accountPanelWidth, drawerOpen: state.accountsOpen, sideCollapsed: state.sideCollapsed,
    setWidth: state.setAccountPanelWidth, setDrawerOpen: state.setAccountsOpen
  })))
  const paneRef = useRef<HTMLElement>(null)
  const docked = dockable && shown
  const drawer = !docked && !dockable && drawerOpen
  const visible = docked || drawer

  // Menu "Tài khoản" lúc khung đang hiện sẵn: nháy viền và đưa con trỏ bàn phím vào khung để khách thấy nó ở đâu.
  useEffect(() => {
    if (!docked || !drawerOpen || !isActive) return
    setDrawerOpen(false)
    const pane = paneRef.current
    if (!pane) return
    pane.classList.remove('is-pulse')
    void pane.offsetWidth
    pane.classList.add('is-pulse')
    pane.querySelector<HTMLElement>('[data-account-nav][aria-pressed="true"], [data-account-nav], button')?.focus({ preventScroll: true })
  }, [docked, drawerOpen, isActive, setDrawerOpen])

  useEffect(() => {
    if (!drawer || !isActive) return
    const onMouseDown = (event: MouseEvent) => {
      const target = event.target as Element | null
      if (!target || paneRef.current?.contains(target) || target.closest(FLOATING) || target.closest('.campaign-account-toggle')) return
      setDrawerOpen(false)
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented || document.querySelector('.modal-overlay, .account-context-menu, .account-list-filter-popover')) return
      setDrawerOpen(false)
    }
    document.addEventListener('mousedown', onMouseDown)
    document.addEventListener('keydown', onKeyDown)
    return () => { document.removeEventListener('mousedown', onMouseDown); document.removeEventListener('keydown', onKeyDown) }
  }, [drawer, isActive, setDrawerOpen])

  const reserved = RESERVED_WIDTH - (sideCollapsed ? SIDE_RAIL_SAVING : 0)
  // Trong lúc kéo chỉ đổi biến CSS của khung (không vẽ lại trang); thả tay mới lưu.
  const startResize = (event: ReactPointerEvent<HTMLDivElement>) => {
    const pane = paneRef.current
    if (!pane || event.button !== 0) return
    event.preventDefault()
    const startX = event.clientX
    const startWidth = pane.getBoundingClientRect().width
    const room = (pane.parentElement?.getBoundingClientRect().width ?? Infinity) - reserved
    const widthAt = (clientX: number) => clampAccountPanel(Math.min(startWidth + clientX - startX, room))
    const move = (moveEvent: PointerEvent) => pane.style.setProperty('--account-pane-width', `${widthAt(moveEvent.clientX)}px`)
    const finish = (upEvent: PointerEvent) => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', finish)
      window.removeEventListener('pointercancel', finish)
      document.body.style.cursor = ''
      document.body.style.userSelect = ''
      if (upEvent.type === 'pointerup' && Math.abs(upEvent.clientX - startX) > 2) setWidth(widthAt(upEvent.clientX))
      else if (width === null) pane.style.removeProperty('--account-pane-width')
      else pane.style.setProperty('--account-pane-width', `${width}px`)
    }
    document.body.style.cursor = 'col-resize'
    document.body.style.userSelect = 'none'
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', finish)
    window.addEventListener('pointercancel', finish)
  }
  const resizeByKey = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    const step = event.key === 'ArrowLeft' ? -16 : event.key === 'ArrowRight' ? 16 : 0
    if (!step || !paneRef.current) return
    event.preventDefault()
    setWidth(paneRef.current.getBoundingClientRect().width + step)
  }

  return <>
    <section ref={paneRef} className={`campaign-account-pane${docked ? ' is-docked' : drawer ? ' is-drawer' : ' is-hidden'}`} aria-label="Tài khoản" aria-hidden={!visible}
      style={{ ['--account-pane-reserved' as string]: `${reserved}px`, ...(width === null ? {} : { ['--account-pane-width' as string]: `${width}px` }) }}>
      {children}
    </section>
    {docked && <div className="campaign-account-resize" role="separator" aria-orientation="vertical" aria-label="Đổi bề rộng khung tài khoản" tabIndex={0}
      title="Kéo để đổi bề rộng; bấm đúp để về mặc định" onPointerDown={startResize} onDoubleClick={() => setWidth(null)} onKeyDown={resizeByKey} />}
  </>
}

interface CampaignAccountToggleProps {
  dockable: boolean
  filterAccountId: number | null
  onClearFilter: () => void
}

/** Hàng thay cho khung tài khoản khi khung đang ẩn: nút hiện lại kèm số tài khoản theo tình trạng (như Web) và bộ lọc đang chọn. */
export function CampaignAccountToggle({ dockable, filterAccountId, onClearFilter }: CampaignAccountToggleProps) {
  const { accounts, runningCampaigns } = useCampaignStore(useShallow(state => ({ accounts: state.accounts, runningCampaigns: state.campaignPage?.runningCampaigns })))
  const { shown, drawerOpen } = useUiLayoutStore(useShallow(state => ({ shown: state.accountPanelShown, drawerOpen: state.accountsOpen })))
  const counts = useMemo(() => {
    const running = new Set((runningCampaigns || []).map(campaign => campaign.accountId))
    return countAccountPanelGroups(accounts, accountId => running.has(accountId))
  }, [accounts, runningCampaigns])
  if (dockable && shown) return null

  const filtered = filterAccountId ? accounts.find(account => account.id === filterAccountId) : undefined
  const open = () => {
    const store = useUiLayoutStore.getState()
    if (dockable) store.showAccounts()
    else store.setAccountsOpen(!drawerOpen)
  }
  const parts = [
    { key: 'running', count: counts.running, label: 'đang chạy' },
    { key: 'ready', count: counts.ready, label: 'sẵn sàng' },
    { key: 'attention', count: counts.attention, label: 'cần xử lý' }
  ].filter(part => part.count > 0)
  return (
    <div className="campaign-account-strip">
      <button type="button" className="campaign-account-toggle" aria-expanded={!dockable && drawerOpen} title="Hiện khung tài khoản" onClick={open}>
        <PanelLeftOpen size={15} aria-hidden="true" />
        <strong>{accounts.length ? `Tài khoản ${accounts.length}` : 'Thêm tài khoản'}</strong>
        {parts.map(part => (
          <span key={part.key} className={`campaign-account-toggle-part is-${part.key}`}>
            {part.key === 'running' ? <Play size={9} fill="currentColor" aria-hidden="true" /> : <i aria-hidden="true" />}
            {part.count} {part.label}
          </span>
        ))}
      </button>
      {filterAccountId !== null && (
        <button type="button" className="campaign-chip is-active" title="Bỏ lọc theo tài khoản" aria-label={`Bỏ lọc theo tài khoản ${filtered?.name ?? filterAccountId}`} onClick={onClearFilter}>
          <span className="campaign-chip-name">{filtered?.name ?? `ID: ${filterAccountId}`}</span> <X size={13} aria-hidden="true" />
        </button>
      )}
    </div>
  )
}
