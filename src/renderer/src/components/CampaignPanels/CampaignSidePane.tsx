import { useRef, type ReactNode } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { Activity, FileText, Maximize2, Minimize2, PanelRightClose, PanelRightOpen, Sparkles } from 'lucide-react'
import { aiChatUnreadCount } from '../../../../shared/aiChat'
import { useCampaignLogStore } from '../../stores/campaignLogStore'
import { useUiLayoutStore, type CampaignSideView } from '../../stores/uiLayoutStore'
import { useAiChatAttention } from '../AiChat/aiChatStore'

/** Tên, thứ tự và biểu tượng giống khung bên phải của Web (apps/web/src/features/CampaignSidePaneSwitch.tsx). */
const VIEWS: Array<{ id: CampaignSideView; label: string; icon: typeof Activity }> = [
  { id: 'detail', label: 'Chi tiết', icon: FileText },
  { id: 'progress', label: 'Tiến trình', icon: Activity },
  { id: 'assistant', label: 'Trợ lý', icon: Sparkles }
]

/** Hàng nút của khung bên phải. Tách riêng để dòng tiến trình mới chỉ làm vẽ lại hàng này, không vẽ lại trang Chiến dịch. */
function CampaignSideSwitch({ assistantEnabled }: { assistantEnabled: boolean }) {
  const { view, collapsed, expanded, openSide, collapseSide, setExpanded } = useUiLayoutStore(useShallow(state => ({
    view: state.sideView, collapsed: state.sideCollapsed, expanded: state.sideExpanded,
    openSide: state.openSide, collapseSide: state.collapseSide, setExpanded: state.setSideExpanded
  })))
  const rootRef = useRef<HTMLDivElement>(null)
  // Chấm báo: chỉ báo có nội dung mới, không tự mở khung (danh sách xô lệch lúc khách đang bấm).
  const lastLogSeq = useCampaignLogStore(state => state.logs[state.logs.length - 1]?.seq ?? 0)
  const seenLogSeq = useRef(lastLogSeq)
  if (view === 'progress' && !collapsed) seenLogSeq.current = Math.max(seenLogSeq.current, lastLogSeq)
  const attention = useAiChatAttention()
  const dot = (id: CampaignSideView) => {
    if (id === 'progress' && lastLogSeq > seenLogSeq.current) return <span className="campaign-side-dot" title="Có hoạt động mới" />
    if (id !== 'assistant' || !assistantEnabled) return null
    if (aiChatUnreadCount(attention.items) > 0) return <span className="campaign-side-dot" title="Trợ lý có kết quả mới" />
    return attention.items.some(thread => thread.pending) ? <span className="campaign-side-dot is-pending" title="Đang chờ trợ lý trả lời" /> : null
  }
  /** Nút vừa bấm biến mất khi đổi giữa dải hẹp và khung mở: đưa con trỏ bàn phím sang nút tương ứng. */
  const focusAfter = (selector: string) => window.requestAnimationFrame(() => rootRef.current?.querySelector<HTMLElement>(selector)?.focus())

  if (collapsed) return (
    <div ref={rootRef}>
      <nav className="campaign-side-rail" aria-label="Mở khung bên phải">
        <button type="button" className="campaign-side-rail-toggle" onClick={() => { openSide(view, true); focusAfter('.campaign-side-collapse') }} title="Mở khung bên phải" aria-label="Mở khung bên phải"><PanelRightOpen size={18} aria-hidden="true" /></button>
        {VIEWS.map(({ id, label, icon: Icon }) => (
          <button type="button" key={id} className="campaign-side-rail-item" onClick={() => { openSide(id, true); focusAfter('[aria-selected="true"]') }} title={`Mở ${label}`}>
            <span className="campaign-side-rail-icon"><Icon size={18} aria-hidden="true" />{dot(id)}</span>
            <span>{label}</span>
          </button>
        ))}
      </nav>
    </div>
  )

  return (
    <div ref={rootRef} className="campaign-side-switch">
      <div className="campaign-side-tabs" role="tablist" aria-label="Khung bên phải">
        {VIEWS.map(({ id, label, icon: Icon }) => (
          <button type="button" role="tab" key={id} aria-selected={view === id} className={view === id ? 'is-active' : ''} onClick={() => openSide(id)}>
            <Icon size={15} aria-hidden="true" /><span>{label}</span>{dot(id)}
          </button>
        ))}
      </div>
      <button type="button" className={`campaign-side-maximize${expanded ? ' is-on' : ''}`} onClick={() => setExpanded(!expanded)} aria-pressed={expanded}
        title={expanded ? 'Thu nhỏ khung, hiện lại danh sách chiến dịch' : 'Mở rộng khung ra cả trang để xem bảng đầy đủ hơn'}
        aria-label={expanded ? 'Thu nhỏ khung bên phải' : 'Mở rộng khung bên phải'}>
        {expanded ? <Minimize2 size={15} aria-hidden="true" /> : <Maximize2 size={15} aria-hidden="true" />}<span>{expanded ? 'Thu nhỏ' : 'Mở rộng'}</span>
      </button>
      <button type="button" className="btn-icon campaign-side-collapse" onClick={() => { collapseSide(); focusAfter('.campaign-side-rail-toggle') }}
        title="Thu gọn khung bên phải" aria-label="Thu gọn khung bên phải"><PanelRightClose size={17} aria-hidden="true" /></button>
    </div>
  )
}

interface CampaignSidePaneProps {
  /** Giao diện cũ: trả nguyên khung chi tiết, không bọc gì. */
  enabled: boolean
  assistantEnabled: boolean
  /** Khung Tiến trình / Trợ lý (LogPanel). */
  activity?: ReactNode
  /** Khung chi tiết chiến dịch. Luôn được dựng, chỉ ẩn khi xem mục khác: tab, bộ lọc và chỗ đang cuộn còn nguyên. */
  children: ReactNode
}

/** Khung bên phải trang Chiến dịch (giao diện mới), tổ chức như Web: Chi tiết · Tiến trình · Trợ lý, mở rộng và thu gọn được. */
export default function CampaignSidePane({ enabled, assistantEnabled, activity, children }: CampaignSidePaneProps) {
  const { view, collapsed, expanded } = useUiLayoutStore(useShallow(state => ({ view: state.sideView, collapsed: state.sideCollapsed, expanded: state.sideExpanded })))
  if (!enabled) return <>{children}</>
  return (
    <section className={`campaign-side-pane${collapsed ? ' is-collapsed' : ''}${expanded ? ' is-expanded' : ''}`} aria-label="Chi tiết, tiến trình và trợ lý">
      <CampaignSideSwitch assistantEnabled={assistantEnabled} />
      <div className="campaign-side-body" hidden={collapsed || view !== 'detail'}>{children}</div>
      <div className="campaign-side-body" hidden={collapsed || view === 'detail'}>{activity}</div>
    </section>
  )
}
