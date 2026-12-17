import { useEffect, useId, useRef, useState } from 'react'
import { ACCOUNT_LOAD_OVERLAP_HINT, accountLoadLabel, accountOverlapLabel, accountOverlapSummary } from '../../../../shared/accountCampaignLoadView'
import type { AccountCampaignLoadAccount } from '../../../../shared/accountCampaignLoad'
import './AccountLoadTags.css'

const TIME = new Intl.DateTimeFormat('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit', hourCycle: 'h23' })
const formatSchedule = (value: string | null) => {
  if (!value) return ''
  const time = Date.parse(value)
  return Number.isFinite(time) ? TIME.format(new Date(time)) : ''
}

interface Props {
  load: AccountCampaignLoadAccount | undefined
  /** Nick cần đăng nhập lại: không hiện "Chưa có chiến dịch" (việc cần làm trước là đăng nhập). */
  needsLogin?: boolean
  onOpenCampaign?: (campaignId: number) => void
  /** Ẩn nhãn số chiến dịch khi chỗ đặt đã có dòng tên chiến dịch đang chạy. */
  hideBusyCount?: boolean
}

// Bản Desktop của apps/web/src/components/AccountLoadTags.tsx (akaAgentWebApp); câu chữ và luật ở src/shared/accountCampaignLoadView.ts.

/** Nhãn số chiến dịch của một nick ("Chưa có chiến dịch", "{N} chiến dịch", "Chờ kỳ sau") và nhãn vàng "Trùng {N} chiến dịch". */
export function AccountLoadTags({ load, needsLogin = false, onOpenCampaign, hideBusyCount = false }: Props) {
  const [open, setOpen] = useState(false)
  const listId = useId()
  const rootRef = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    if (!open) return
    const close = (event: MouseEvent) => { if (!rootRef.current?.contains(event.target as Node)) setOpen(false) }
    document.addEventListener('mousedown', close)
    return () => document.removeEventListener('mousedown', close)
  }, [open])
  if (!load) return null
  const label = accountLoadLabel(load)
  const overlap = accountOverlapLabel(load)
  const showLabel = !(label.kind === 'free' && needsLogin) && !(label.kind === 'busy' && hideBusyCount)
  if (!showLabel && !overlap) return null
  return <span className="account-load" ref={rootRef}
    onClick={event => event.stopPropagation()} onDoubleClick={event => event.stopPropagation()}
    onKeyDown={event => event.stopPropagation()} onContextMenu={event => event.stopPropagation()}>
    {showLabel && <span className={`account-load-label is-${label.kind}`}>
      <span className="account-load-dot" aria-hidden="true" />{label.text}
    </span>}
    {overlap && <button type="button" className="account-load-overlap" aria-expanded={open} aria-controls={open ? listId : undefined}
      title="Bấm để xem các chiến dịch của nick này"
      onClick={() => setOpen(value => !value)}
      onKeyDown={event => { if (event.key === 'Escape' && open) { event.preventDefault(); setOpen(false) } }}>{overlap}</button>}
    {open && <span id={listId} className="account-load-popover" role="dialog" aria-label="Chiến dịch của nick">
      {load.campaigns.map(campaign => {
        const schedule = formatSchedule(campaign.schedule)
        const body = <>
          <span className="account-load-campaign-name">{campaign.name || `#${campaign.id}`}</span>
          <span className="account-load-campaign-meta">
            {campaign.status}{schedule ? ` · ${schedule}` : ''}{campaign.role === 'secondary' ? ' · tài khoản phụ' : ''}
          </span>
        </>
        return onOpenCampaign
          ? <button key={campaign.id} type="button" className="account-load-campaign"
              onClick={() => { setOpen(false); onOpenCampaign(campaign.id) }}>{body}</button>
          : <span key={campaign.id} className="account-load-campaign">{body}</span>
      })}
      {load.campaignsTotal > load.campaigns.length && <span className="account-load-more">
        Và {load.campaignsTotal - load.campaigns.length} chiến dịch khác.
      </span>}
    </span>}
  </span>
}

/** Khung nhắc dưới ô chọn nick: nick sắp được giao thêm chiến dịch cùng loại khi đang có chiến dịch chưa xong. Chỉ nhắc, không chặn. */
export function AccountOverlapNote({ items }: { items: readonly { accountName: string; count: number; names: readonly string[] }[] }) {
  if (items.length === 0) return null
  const summary = accountOverlapSummary(items)
  return <div className="account-overlap-note" role="note">
    {summary.lines.map(line => <p key={line}>{line}</p>)}
    {summary.more && <p>{summary.more}</p>}
    <p className="account-overlap-hint">{ACCOUNT_LOAD_OVERLAP_HINT}</p>
  </div>
}
