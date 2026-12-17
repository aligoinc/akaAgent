import { memo, type MouseEvent as ReactMouseEvent, type ReactNode } from 'react'
import { RunPriorityTag } from '../RunPriority/RunPriority'
import { AlertCircle, Check, ChevronDown, Clock, ListTodo, Loader2, LogIn, Pause, PencilLine, Play, RefreshCw, Server, Trash2 } from 'lucide-react'
import type { CampaignListItem } from '../../../../shared/types'
import type { CampaignRowIcon, CampaignRowMainAction, CampaignRowTone, CampaignRowToggle } from '../../../../shared/campaignRowView'
import type { CampaignDraftSummary } from '../../../../shared/campaignDrafts'
import type { CampaignLimitProgressItem } from '../../../../shared/campaignLimitProgress'
import type { CampaignAssistantMode } from '../../../../shared/campaignSupport'
import type { AiChatProject } from '../../../../shared/aiChat'
import CampaignAssistantMenu from './CampaignAssistantMenu'
import { CampaignLimitCell } from './CampaignLimitCell'

/** Các việc một dòng gọi ngược về trang. Đối tượng này giữ nguyên qua các lần vẽ nên dòng không phải vẽ lại theo. */
export interface CampaignListRowHandlers {
  open: (campaign: CampaignListItem) => void
  hover: (campaign: CampaignListItem) => void
  hoverEnd: () => void
  toggleSelect: (campaign: CampaignListItem) => void
  main: (campaign: CampaignListItem, action: CampaignRowMainAction) => void
  menu: (campaign: CampaignListItem, event: ReactMouseEvent<HTMLElement>, fromPointer: boolean) => void
  limits: (campaign: CampaignListItem) => void
  ask: (campaign: CampaignListItem, project: AiChatProject) => void
  askLegacy: (campaign: CampaignListItem, mode: Exclude<CampaignAssistantMode, 'agent'>) => void
}

/** Màu chữ trạng thái đăng nhập của tài khoản (luật Desktop, cùng Web). */
export type CampaignRowLoginTone = 'success' | 'danger' | 'warning' | 'muted'

interface CampaignListRowProps {
  campaign: CampaignListItem
  /** Nhãn nền tảng ("FB", "Zalo") và chữ loại chiến dịch ("Nhắn tin theo SĐT"). */
  platformKey: string
  platformLabel: string
  actionLabel: string
  /** Chiến dịch chạy trên máy chủ akaBiz (tài khoản Zalo Server), không chạy trên máy này. */
  onServer: boolean
  selected: boolean
  checked: boolean
  selectDisabled: boolean
  statusWord: string
  statusTone: CampaignRowTone
  statusIcon: CampaignRowIcon
  toggle: CampaignRowToggle
  done: number
  total: number
  percent: number
  updatedLabel: string
  /** Dòng lý do / ghi chú dưới tên; câu đủ ở `hintTitle`. */
  hint: string
  hintTone: 'bad' | 'warn' | 'muted'
  hintTitle: string
  limitItem: CampaignLimitProgressItem | null
  /** Giờ máy chủ; chỉ đổi khi dòng có ô giới hạn để dòng khác không phải vẽ lại. */
  limitNow: number
  limitNextDay: number
  limitStale: boolean
  accountName: string
  secondaryAccountName: string
  /** Trạng thái đăng nhập; rỗng với tài khoản không có trạng thái (SMS). */
  loginStatus: string
  loginTone: CampaignRowLoginTone
  /** Nút đăng nhập lại cạnh trạng thái (chiến dịch đang chờ chạy mà tài khoản mất đăng nhập). */
  loginLabel: string
  dateLabel: string
  dateEmpty: boolean
  dateTitle: string
  scheduleTypeLabel: string
  busy: boolean
  menuOpen: boolean
  aiProjects: AiChatProject[]
  /** Hội thoại Hỏi đáp đang chờ / có câu trả lời mới. */
  chatDot: 'pending' | 'unread' | null
  sheetSync: 'ok' | 'error' | null
  sheetSyncHours: number
  /** Mức ưu tiên (V807): Cao / Thấp hiện nhãn cạnh loại chiến dịch, Bình thường không hiện gì. */
  runPriority?: -1 | 0 | 1
  handlers: CampaignListRowHandlers
  /** Phần thêm của chiến dịch đăng tin. */
  extras?: ReactNode
}

const STATUS_ICONS = { play: Play, clock: Clock, pause: Pause, check: Check, alert: AlertCircle } as const

/** Nhãn trạng thái nền đặc kèm biểu tượng, như nhãn của Web. */
function StatusPill({ word, icon }: { word: string; icon: CampaignRowIcon }) {
  const Icon = icon === 'none' || icon === 'busy' ? null : STATUS_ICONS[icon]
  return (
    <strong className="campaign-row2-pill">
      {icon === 'busy' ? <Loader2 size={12} className="spin" aria-hidden="true" /> : Icon && <Icon size={12} strokeWidth={2.6} aria-hidden="true" />}
      <span>{word}</span>
    </strong>
  )
}

/**
 * Một chiến dịch ở giao diện mới, bố cục theo danh sách của Web (anh chốt 16/12/2026):
 * Chiến dịch | Trạng thái | Giới hạn lượt | Hành động | Tài khoản | Ngày gửi.
 */
const CampaignListRow = memo(function CampaignListRow(props: CampaignListRowProps) {
  const { campaign, handlers } = props
  const stop = (event: ReactMouseEvent) => event.stopPropagation()
  const showLimits = !!props.limitItem?.actions.length
  return (
    <div
      className={`campaign-row2 tone-${props.statusTone}${props.selected ? ' is-selected' : ''}${props.checked ? ' is-checked' : ''}`}
      data-campaign-id={campaign.id}
      tabIndex={0}
      onClick={() => handlers.open(campaign)}
      onKeyDown={event => { if (event.key === 'Enter' && event.target === event.currentTarget) { event.preventDefault(); handlers.open(campaign) } }}
      onMouseEnter={() => handlers.hover(campaign)}
      onMouseLeave={handlers.hoverEnd}
      onContextMenu={event => { event.preventDefault(); handlers.menu(campaign, event, true) }}
    >
      <div className="campaign-row2-name">
        <label className="campaign-row2-check" onClick={stop}>
          <input type="checkbox" className="campaign-list-select-checkbox" aria-label={`Chọn chiến dịch ${campaign.name}`}
            checked={props.checked} disabled={props.selectDisabled} onChange={() => handlers.toggleSelect(campaign)} />
        </label>
        <div className="campaign-row2-text">
          <strong title={campaign.name}>
            {campaign.name}
            {props.sheetSync && (
              <span className={`campaign-sheet-sync-icon${props.sheetSync === 'error' ? ' danger' : ''}`} role="img"
                aria-label={props.sheetSync === 'error' ? 'Đồng bộ Google Sheet đang lỗi' : `Đồng bộ Google Sheet mỗi ${props.sheetSyncHours} giờ`}
                title={props.sheetSync === 'error' ? 'Đồng bộ Google Sheet đang lỗi. Mở chiến dịch, mục Data để xem.' : `Đồng bộ Google Sheet mỗi ${props.sheetSyncHours} giờ`}>
                <RefreshCw size={12} aria-hidden="true" />
              </span>
            )}
          </strong>
          <span className="campaign-row2-meta" title={`${props.platformLabel} · ${props.actionLabel}`}>
            {props.platformLabel && <span className={`campaign-row2-platform is-${props.platformKey}`}>{props.platformLabel}</span>}
            {props.onServer && <span className="campaign-row2-runtime" title="Chạy trên máy chủ akaBiz, không cần mở app"><Server size={10} aria-hidden="true" />Máy chủ</span>}
            <span className="campaign-row2-action">{props.actionLabel}</span>
            <RunPriorityTag value={props.runPriority} />
          </span>
          {props.hint && <span className={`campaign-row2-note is-${props.hintTone}`} title={props.hintTitle}>{props.hint}</span>}
          {props.extras}
        </div>
      </div>

      <div className="campaign-row2-status" title={`${props.statusWord}\n${props.done}/${props.total}\nCập nhật ${props.updatedLabel}`}>
        <div className="campaign-row2-status-line">
          <StatusPill word={props.statusWord} icon={props.statusIcon} />
          {props.toggle !== 'none' && (
            <button type="button" className="campaign-row2-toggle" disabled={props.busy}
              aria-label={props.toggle === 'pause' ? `Tạm dừng ${campaign.name}` : `Chạy tiếp ${campaign.name}`}
              title={props.toggle === 'pause' ? 'Tạm dừng' : 'Chạy tiếp'}
              onClick={event => { stop(event); handlers.main(campaign, props.toggle === 'pause' ? 'pause' : 'resume') }}>
              {props.busy ? <Loader2 size={13} className="spin" aria-hidden="true" /> : props.toggle === 'pause' ? <Pause size={13} aria-hidden="true" /> : <Play size={13} aria-hidden="true" />}
            </button>
          )}
        </div>
        <div className="campaign-row2-count">{props.done}/{props.total}</div>
        <div className="campaign-row2-track" role="progressbar" aria-label="Tiến độ" aria-valuemin={0} aria-valuemax={props.total} aria-valuenow={props.done}>
          <span style={{ width: `${props.percent}%` }} />
        </div>
        <small className="campaign-row2-updated">Cập nhật {props.updatedLabel}</small>
      </div>

      <div className={`campaign-row2-limits${showLimits ? '' : ' is-empty'}`} onClick={showLimits ? stop : undefined}>
        <CampaignLimitCell item={props.limitItem} now={props.limitNow} nextDayStartsAt={props.limitNextDay} accountName={props.accountName}
          muted={props.statusTone === 'paused' || campaign.status === 'tạm dừng'} stale={props.limitStale} onOpen={showLimits ? () => handlers.limits(campaign) : undefined} />
      </div>

      <div className="campaign-row2-act" onClick={stop}>
        <CampaignAssistantMenu canDiagnose={/^(facebook|zalo|email)_/.test(campaign.actionId)} onSelect={mode => handlers.askLegacy(campaign, mode)}
          agents={props.aiProjects} agentState={props.chatDot} onSelectAgent={project => handlers.ask(campaign, project)} />
        <button type="button" className="campaign-row2-more" aria-label={`Hành động của ${campaign.name}`} title="Mở hành động"
          aria-haspopup="menu" aria-expanded={props.menuOpen} onClick={event => handlers.menu(campaign, event, false)}>
          <ListTodo size={14} aria-hidden="true" /><span>Hành động</span><ChevronDown size={12} aria-hidden="true" />
        </button>
      </div>

      <div className="campaign-row2-account" title={[props.accountName, props.secondaryAccountName, props.loginStatus ? `Trạng thái: ${props.loginStatus}` : ''].filter(Boolean).join('\n')}>
        <strong>{props.accountName}</strong>
        {props.secondaryAccountName && <span className="campaign-row2-secondary">{props.secondaryAccountName}</span>}
        {(props.loginStatus || props.loginLabel) && (
          <span className="campaign-row2-login-line">
            {props.loginStatus && <span className={`campaign-row2-login is-${props.loginTone}`}><span aria-hidden="true" />{props.loginStatus.charAt(0).toLocaleUpperCase('vi')}{props.loginStatus.slice(1)}</span>}
            {props.loginLabel && (
              <button type="button" className="campaign-row2-login-button" onClick={event => { stop(event); handlers.main(campaign, 'login') }}>
                <LogIn size={11} aria-hidden="true" />{props.loginLabel}
              </button>
            )}
          </span>
        )}
      </div>

      <div className="campaign-row2-date" title={props.dateTitle}>
        <span className={props.dateEmpty ? 'is-empty' : undefined}>{props.dateLabel}</span>
        <small>{props.scheduleTypeLabel}</small>
      </div>
    </div>
  )
})

export default CampaignListRow

interface CampaignDraftListRowProps {
  draft: CampaignDraftSummary
  actionLabel: string
  accountLabel: string
  updatedLabel: string
  /** Mã bản nháp đang mở (đang mở một bản thì khoá nút của mọi bản). */
  opening: string | null
  onOpen: () => void
  onDelete: () => void
}

export function CampaignDraftListRow({ draft, actionLabel, accountLabel, updatedLabel, opening, onOpen, onDelete }: CampaignDraftListRowProps) {
  const stop = (event: ReactMouseEvent) => event.stopPropagation()
  return (
    <div className="campaign-row2 is-draft" onClick={() => { if (!opening) onOpen() }}>
      <div className="campaign-row2-name">
        <span className="campaign-row2-check" aria-hidden="true" />
        <div className="campaign-row2-text">
          <strong title={draft.name}>{draft.name || 'Chưa đặt tên'}</strong>
          <span className="campaign-row2-meta" title={actionLabel}><span className="campaign-row2-action">{actionLabel}</span></span>
        </div>
      </div>
      <div className="campaign-row2-status">
        <div className="campaign-row2-status-line"><strong className="campaign-row2-pill"><PencilLine size={12} aria-hidden="true" /><span>Nháp</span></strong></div>
        <small className="campaign-row2-updated">Sửa lúc {updatedLabel}</small>
      </div>
      <div className="campaign-row2-limits is-empty"><span className="campaign-cell-muted">—</span></div>
      <div className="campaign-row2-act" onClick={stop}>
        <button type="button" className="campaign-row2-more is-primary" disabled={!!opening} onClick={onOpen}>{opening === draft.id ? 'Đang mở' : 'Làm tiếp'}</button>
        <button type="button" className="campaign-row2-more" aria-label={`Xoá bản nháp ${draft.name || ''}`} title="Xoá bản nháp" disabled={!!opening} onClick={onDelete}><Trash2 size={13} /><span>Xoá</span></button>
      </div>
      <div className="campaign-row2-account" title={accountLabel}><strong>{accountLabel || '—'}</strong></div>
      <div className="campaign-row2-date"><span className="is-empty">Chưa lưu</span><small>Bản nháp</small></div>
    </div>
  )
}
