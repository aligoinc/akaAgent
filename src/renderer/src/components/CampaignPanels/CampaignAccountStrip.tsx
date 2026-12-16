import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { useShallow } from 'zustand/react/shallow'
import { ChevronDown, X } from 'lucide-react'
import { useCampaignStore } from '../../stores/campaignStore'
import { useUiLayoutStore } from '../../stores/uiLayoutStore'

const MAX_CHIPS = 8
/** Chữ "Tài khoản", nút "Tất cả" và nút "+N tài khoản khác". */
const ROW_FIXED_WIDTH = 300
/** Bấm vào các lớp nổi này (hộp thoại, menu mở từ bảng tài khoản) không tính là bấm ra ngoài. */
const FLOATING = '.modal-overlay, [role="menu"], [role="dialog"], [role="alertdialog"], .report-filter-popover, .app-toast-host, .app-sidebar'

interface CampaignAccountStripProps {
  isActive: boolean
  filterAccountId: number | null
  onFilter: (accountId: number | null) => void
  /** Bảng tài khoản đầy đủ (AccountPanel): luôn được dựng để nhận yêu cầu mở form, chỉ ẩn khi đóng. */
  panel: ReactNode
}

/** Hàng nút tài khoản của giao diện mới: tài khoản cần xử lý trước (chấm đỏ), rồi tài khoản có nhiều chiến dịch. */
export default function CampaignAccountStrip({ isActive, filterAccountId, onFilter, panel }: CampaignAccountStripProps) {
  const { accounts, campaigns } = useCampaignStore(useShallow(state => ({ accounts: state.accounts, campaigns: state.campaigns })))
  const open = useUiLayoutStore(state => state.accountsOpen)
  const setOpen = useUiLayoutStore(state => state.setAccountsOpen)
  const stripRef = useRef<HTMLDivElement>(null)
  const popoverRef = useRef<HTMLDivElement>(null)
  const [position, setPosition] = useState({ top: 120, left: 200, maxHeight: 560 })
  const [stripWidth, setStripWidth] = useState(0)
  useLayoutEffect(() => {
    const element = stripRef.current
    if (!element) return
    const read = () => setStripWidth(Math.round(element.getBoundingClientRect().width))
    read()
    const observer = new ResizeObserver(read)
    observer.observe(element)
    return () => observer.disconnect()
  }, [])

  const chips = useMemo(() => {
    const counts = new Map<number, { total: number; live: number }>()
    for (const campaign of campaigns) {
      const entry = counts.get(campaign.accountId) || { total: 0, live: 0 }
      entry.total += 1
      if (campaign.status === 'đang chạy' || campaign.status === 'chờ xử lý') entry.live += 1
      counts.set(campaign.accountId, entry)
    }
    return accounts
      .filter(account => account.isActive !== false)
      .map((account, index) => {
        const count = counts.get(account.id)
        const login = account.flatformType === 'sms' ? 'ok'
          : account.loginStatus === 'checkpoint' ? 'verify'
            : account.loginStatus && account.loginStatus !== 'đã đăng nhập' ? 'lost' : 'ok'
        const problem = login === 'ok' ? '' : login === 'verify' ? 'cần xác minh' : 'mất đăng nhập'
        // Mất đăng nhập mà không có chiến dịch nào chờ thì không phải việc gấp: chấm xám, xếp sau.
        const urgent = !!problem && (count?.live ?? 0) > 0
        return { id: account.id, name: account.name, problem, urgent, total: count?.total ?? 0, index }
      })
      .sort((a, b) => Number(b.urgent) - Number(a.urgent) || b.total - a.total || Number(!!a.problem) - Number(!!b.problem) || a.index - b.index)
  }, [accounts, campaigns])

  const shown = useMemo(() => {
    // Giữ mọi nút trên một hàng: ước bề rộng từng nút (chấm + lề 42px, mỗi chữ ~7px, tối đa 220px) trong phần còn lại của hàng.
    let left = (stripWidth || 720) - ROW_FIXED_WIDTH
    let fits = 0
    for (const chip of chips.slice(0, MAX_CHIPS)) {
      left -= Math.min(220, 42 + chip.name.length * 7.2)
      if (left < 0) break
      fits += 1
    }
    const first = chips.slice(0, Math.max(1, fits))
    const picked = filterAccountId ? chips.find(chip => chip.id === filterAccountId) : undefined
    return picked && !first.includes(picked) ? [...first.slice(0, -1), picked] : first
  }, [chips, filterAccountId, stripWidth])
  const rest = chips.length - shown.length

  useLayoutEffect(() => {
    if (!open || !isActive) return
    const place = () => {
      const rect = stripRef.current?.getBoundingClientRect()
      if (!rect) return
      const top = Math.round(rect.bottom + 6)
      setPosition({ top, left: Math.round(rect.left), maxHeight: Math.max(260, window.innerHeight - top - 16) })
    }
    place()
    window.addEventListener('resize', place)
    return () => window.removeEventListener('resize', place)
  }, [open, isActive])

  useEffect(() => {
    if (!open || !isActive) return
    const onMouseDown = (event: MouseEvent) => {
      const target = event.target as Element | null
      if (!target || popoverRef.current?.contains(target) || stripRef.current?.contains(target) || target.closest(FLOATING)) return
      setOpen(false)
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented || document.querySelector('.modal-overlay')) return
      setOpen(false)
    }
    document.addEventListener('mousedown', onMouseDown)
    document.addEventListener('keydown', onKeyDown)
    return () => { document.removeEventListener('mousedown', onMouseDown); document.removeEventListener('keydown', onKeyDown) }
  }, [open, isActive, setOpen])

  return (
    <div className="campaign-account-strip" ref={stripRef} role="group" aria-label="Lọc theo tài khoản">
      <span className="campaign-account-strip-label">Tài khoản</span>
      <button type="button" className={`campaign-chip${filterAccountId ? '' : ' is-active'}`} aria-pressed={!filterAccountId} onClick={() => onFilter(null)}>Tất cả</button>
      {shown.map(chip => (
        <button key={chip.id} type="button" className={`campaign-chip${filterAccountId === chip.id ? ' is-active' : ''}`} aria-pressed={filterAccountId === chip.id}
          title={`${chip.name}${chip.problem ? `, ${chip.problem}` : ', đã đăng nhập'} · ${chip.total} chiến dịch trong trang đang xem`}
          onClick={() => onFilter(filterAccountId === chip.id ? null : chip.id)}>
          <span className={`campaign-chip-dot ${chip.urgent ? 'is-bad' : chip.problem ? 'is-off' : 'is-ok'}`} aria-hidden="true" />
          <span className="campaign-chip-name">{chip.name}</span>
          {chip.urgent && <span className="sr-only">, {chip.problem}</span>}
        </button>
      ))}
      <button type="button" className={`campaign-chip is-more${open ? ' is-active' : ''}`} aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(!open)}>
        {rest > 0 ? `+${rest} tài khoản khác` : accounts.length ? 'Quản lý tài khoản' : 'Thêm tài khoản'} <ChevronDown size={13} aria-hidden="true" />
      </button>
      {createPortal(
        <div ref={popoverRef} className={`campaign-accounts-popover${open ? ' is-open' : ''}`} role="dialog" aria-label="Tất cả tài khoản" aria-hidden={!open}
          style={{ top: position.top, left: position.left, height: position.maxHeight, display: isActive ? undefined : 'none' }}>
          <button type="button" className="campaign-accounts-popover-close" aria-label="Đóng danh sách tài khoản" title="Đóng" onClick={() => setOpen(false)}><X size={15} /></button>
          {panel}
        </div>,
        document.body
      )}
    </div>
  )
}
