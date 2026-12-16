import { useCallback, useEffect, useState } from 'react'
import { AlertCircle, ChevronDown, ChevronUp, CheckCircle2, MessageCircle, PlayCircle } from 'lucide-react'
import { showToast } from '../../stores/toastStore'
import { AssistantNavigationProvider } from '../AkaAssistant/navigation'
import { ProactiveButtons } from '../AkaAssistant/AssistantProactive'
import { useCampaignToday } from './useCampaignToday'

interface CampaignTodayBarProps {
  isActive: boolean
  onOpenCampaign: (campaignId: number) => void
  /** Đường dẫn của nút trong tin chủ động (cùng cách dịch với Trợ lý aka). */
  onOpenPath: (path: string) => void
}

const number = new Intl.NumberFormat('vi-VN')

/** Thanh "Hôm nay" của giao diện cũ. */
export default function CampaignTodayBar({ isActive, onOpenCampaign, onOpenPath }: CampaignTodayBarProps) {
  const [expanded, setExpanded] = useState(false)
  const { today, runningCount, proactive, localRows, attentionCount, afterAction } = useCampaignToday(isActive)

  const notify = useCallback((message: string, tone: 'ok' | 'error') => showToast({ message, tone }), [])

  useEffect(() => { if (attentionCount === 0) setExpanded(false) }, [attentionCount])

  return (
    <AssistantNavigationProvider navigate={onOpenPath}>
      <section className="campaign-today-bar" aria-label="Hôm nay">
        <div className="campaign-today-stats">
          <span className="campaign-today-label">Hôm nay</span>
          <span className="campaign-today-stat" title="Lượt gửi / thao tác thành công từ 00:00">
            <CheckCircle2 size={14} aria-hidden="true" />
            {today ? <><strong>{number.format(today.success)}</strong> thành công</> : '…'}
            {today && today.failure > 0 && <span className="campaign-today-sub">, {number.format(today.failure)} không thành công</span>}
          </span>
          <span className="campaign-today-stat" title="Khách đã trả lời tin nhắn gửi hôm nay">
            <MessageCircle size={14} aria-hidden="true" />
            {today ? <><strong>{number.format(today.responded)}</strong> khách trả lời</> : '…'}
          </span>
          {runningCount !== null && (
            <span className="campaign-today-stat" title="Chiến dịch đang chạy lúc này">
              <PlayCircle size={14} aria-hidden="true" /><strong>{runningCount}</strong> đang chạy
            </span>
          )}
        </div>
        <button type="button" className={`campaign-today-attention${attentionCount ? ' has-items' : ''}`}
          disabled={attentionCount === 0} aria-expanded={expanded} onClick={() => setExpanded(value => !value)}>
          <AlertCircle size={14} aria-hidden="true" />
          {attentionCount ? <>Cần xử lý <strong>{attentionCount}</strong></> : 'Không có việc cần xử lý'}
          {attentionCount > 0 && (expanded ? <ChevronUp size={14} /> : <ChevronDown size={14} />)}
        </button>
      </section>
      {expanded && attentionCount > 0 && (
        <ul className="campaign-today-list">
          {proactive.todo.map(item => (
            <li key={`p:${item.signalId}`} className={`level-${item.level}`}>
              <div className="campaign-today-item-text"><strong>{item.title}</strong><span>{item.line}</span></div>
              <div className="campaign-today-item-actions">
                <ProactiveButtons actions={item.actions.slice(0, 2)} notificationId={item.notificationId} notify={notify} onDone={afterAction} />
              </div>
            </li>
          ))}
          {localRows.map(({ campaign, text }) => (
            <li key={`c:${campaign.id}`}>
              <div className="campaign-today-item-text"><strong>{campaign.name}</strong><span>{text}{campaign.note ? `: ${campaign.note}` : ''}</span></div>
              <div className="campaign-today-item-actions">
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => onOpenCampaign(campaign.id)}>Mở chiến dịch</button>
              </div>
            </li>
          ))}
          {localRows.length > 0 && <li className="campaign-today-hint">Danh sách theo trang chiến dịch đang xem.</li>}
        </ul>
      )}
    </AssistantNavigationProvider>
  )
}
