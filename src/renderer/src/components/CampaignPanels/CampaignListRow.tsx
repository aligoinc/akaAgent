import { memo, type MouseEvent as ReactMouseEvent, type ReactNode } from 'react'
import { Loader2, MoreHorizontal, RefreshCw, Trash2 } from 'lucide-react'
import type { CampaignListItem } from '../../../../shared/types'
import type { CampaignRowMainAction, CampaignRowTone } from '../../../../shared/campaignRowView'
import type { CampaignDraftSummary } from '../../../../shared/campaignDrafts'

/** Các việc một dòng gọi ngược về trang. Đối tượng này giữ nguyên qua các lần vẽ nên dòng không phải vẽ lại theo. */
export interface CampaignListRowHandlers {
  open: (campaign: CampaignListItem) => void
  hover: (campaign: CampaignListItem) => void
  hoverEnd: () => void
  toggleSelect: (campaign: CampaignListItem) => void
  main: (campaign: CampaignListItem, action: CampaignRowMainAction) => void
  menu: (campaign: CampaignListItem, event: ReactMouseEvent<HTMLElement>, fromPointer: boolean) => void
  limits: (campaign: CampaignListItem) => void
}

interface CampaignListRowProps {
  campaign: CampaignListItem
  /** "Zalo, nhắn theo SĐT · Zalo Hoa" */
  meta: string
  selected: boolean
  checked: boolean
  selectDisabled: boolean
  statusWord: string
  statusTone: CampaignRowTone
  done: number
  total: number
  percent: number
  todayText: string
  todayTone: 'normal' | 'bad' | 'muted'
  /** Ghi chú của chiến dịch / kết quả "Vì sao chưa chạy?": một dòng dưới tên, rê chuột xem đủ. */
  note: string
  /** Câu đầy đủ khi rê chuột vào cột Hôm nay. */
  todayTitle: string
  mainAction: CampaignRowMainAction
  mainLabel: string
  mainUrgent: boolean
  busy: boolean
  menuOpen: boolean
  /** Chấm báo có câu trả lời mới của Hỏi đáp chiến dịch. */
  chatDot: 'pending' | 'unread' | null
  sheetSync: 'ok' | 'error' | null
  sheetSyncHours: number
  handlers: CampaignListRowHandlers
  /** Phần thêm của chiến dịch đăng tin. */
  extras?: ReactNode
}

/** Một chiến dịch ở giao diện mới: Chiến dịch | Tiến độ | Hôm nay | Thao tác. */
const CampaignListRow = memo(function CampaignListRow(props: CampaignListRowProps) {
  const { campaign, handlers } = props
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
        <label className="campaign-row2-check" onClick={event => event.stopPropagation()}>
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
          <span title={props.meta}>{props.meta}</span>
          {props.note && <span className="campaign-row2-note" title={props.note}>{props.note}</span>}
          {props.extras}
        </div>
      </div>
      <div className={`campaign-row2-progress tone-${props.statusTone}`}>
        <div className="campaign-row2-progress-line">
          <strong>{props.statusWord}</strong>
          {props.total > 0 && <span>{props.done}/{props.total}</span>}
        </div>
        <div className="campaign-row2-track" role="progressbar" aria-label="Tiến độ" aria-valuemin={0} aria-valuemax={props.total} aria-valuenow={props.done}>
          <span style={{ width: `${props.percent}%` }} />
        </div>
      </div>
      <div className={`campaign-row2-today tone-${props.todayTone}`} title={props.todayTitle}>
        <span>{props.todayText}</span>
      </div>
      <div className="campaign-row2-actions" onClick={event => event.stopPropagation()}>
        {props.busy
          ? <button type="button" className="btn btn-secondary btn-sm campaign-row2-main" disabled><Loader2 size={13} className="spin" /> Đang đổi</button>
          : props.mainAction !== 'none' && (
            <button type="button" className={`btn btn-secondary btn-sm campaign-row2-main${props.mainUrgent ? ' is-urgent' : ''}`}
              onClick={() => handlers.main(campaign, props.mainAction)}>{props.mainLabel}</button>
          )}
        <button type="button" className="btn btn-secondary btn-sm campaign-row2-more" aria-label={`Thao tác khác của ${campaign.name}`} title="Thao tác khác"
          aria-haspopup="menu" aria-expanded={props.menuOpen} onClick={event => handlers.menu(campaign, event, false)}>
          <MoreHorizontal size={15} aria-hidden="true" />
          {props.chatDot && <span className={`campaign-row2-dot is-${props.chatDot}`} aria-label={props.chatDot === 'unread' ? 'Có câu trả lời mới' : 'Đang chờ câu trả lời'} />}
        </button>
      </div>
    </div>
  )
})

export default CampaignListRow

interface CampaignDraftListRowProps {
  draft: CampaignDraftSummary
  meta: string
  updatedLabel: string
  /** Mã bản nháp đang mở (đang mở một bản thì khoá nút của mọi bản). */
  opening: string | null
  onOpen: () => void
  onDelete: () => void
}

export function CampaignDraftListRow({ draft, meta, updatedLabel, opening, onOpen, onDelete }: CampaignDraftListRowProps) {
  return (
    <div className="campaign-row2 is-draft" onClick={() => { if (!opening) onOpen() }}>
      <div className="campaign-row2-name">
        <span className="campaign-row2-check" aria-hidden="true" />
        <div className="campaign-row2-text"><strong title={draft.name}>{draft.name || 'Chưa đặt tên'}</strong><span title={meta}>{meta}</span></div>
      </div>
      <div className="campaign-row2-progress tone-idle"><div className="campaign-row2-progress-line"><strong>Bản nháp</strong></div></div>
      <div className="campaign-row2-today tone-muted"><span>Sửa lúc {updatedLabel}</span></div>
      <div className="campaign-row2-actions" onClick={event => event.stopPropagation()}>
        <button type="button" className="btn btn-secondary btn-sm campaign-row2-main" disabled={!!opening} onClick={onOpen}>{opening === draft.id ? 'Đang mở' : 'Làm tiếp'}</button>
        <button type="button" className="btn btn-secondary btn-sm campaign-row2-more" aria-label={`Xoá bản nháp ${draft.name || ''}`} title="Xoá bản nháp" disabled={!!opening} onClick={onDelete}><Trash2 size={14} /></button>
      </div>
    </div>
  )
}
