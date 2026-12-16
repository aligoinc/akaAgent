import { useCallback, useState } from 'react'
import { showToast } from '../../stores/toastStore'
import { useCampaignTodayStore } from '../../stores/campaignTodayStore'
import { campaignRowView, type CampaignRowMainAction } from '../../../../shared/campaignRowView'
import { campaignNoteText } from '../../../../shared/campaignShortReason'
import type { CampaignListItem } from '../../../../shared/types'
import { AssistantNavigationProvider } from '../AkaAssistant/navigation'
import { ProactiveButtons } from '../AkaAssistant/AssistantProactive'
import { useCampaignToday, type CampaignAttentionRow } from './useCampaignToday'

const VISIBLE_ROWS = 3
const number = new Intl.NumberFormat('vi-VN')
const clock = new Intl.DateTimeFormat('vi-VN', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Asia/Ho_Chi_Minh' })

interface CampaignTodayCardProps {
  isActive: boolean
  onOpenCampaign: (campaign: CampaignListItem) => void
  /** Nút chính của dòng: đăng nhập lại, chạy tiếp, thêm data. */
  onAction: (campaign: CampaignListItem, action: CampaignRowMainAction | 'addData') => void
  onOpenPath: (path: string) => void
}

function localAction({ campaign, account, text }: CampaignAttentionRow): { label: string; action: CampaignRowMainAction | 'addData' } | null {
  const view = campaignRowView({ campaign, account, note: campaign.note })
  if (view.mainAction === 'login') return { label: account?.flatformType === 'zalo' && !account.isZaloShowWeb ? 'Quét mã QR' : view.mainLabel, action: 'login' }
  if (view.mainAction === 'resume') return { label: 'Chạy tiếp', action: 'resume' }
  if (/hết data/i.test(text) && campaign.dataTargetSourceMode !== 'data_group') return { label: 'Thêm data', action: 'addData' }
  return null
}

/** Thẻ "Hôm nay" + "Cần xử lý" đầu trang Chiến dịch (giao diện mới). */
export default function CampaignTodayCard({ isActive, onOpenCampaign, onAction, onOpenPath }: CampaignTodayCardProps) {
  const { today, runningCount, proactive, localRows, attentionCount, afterAction } = useCampaignToday(isActive)
  const limits = useCampaignTodayStore(state => state.limits)
  const [showAll, setShowAll] = useState(false)
  const notify = useCallback((message: string, tone: 'ok' | 'error') => showToast({ message, tone }), [])
  const proactiveShown = showAll ? proactive.todo : proactive.todo.slice(0, VISIBLE_ROWS)
  const localShown = showAll ? localRows : localRows.slice(0, Math.max(0, VISIBLE_ROWS - proactiveShown.length))
  const hidden = attentionCount - proactiveShown.length - localShown.length
  const percent = limits && limits.limit > 0 ? Math.min(100, Math.round((limits.used / limits.limit) * 100)) : 0
  return (
    <AssistantNavigationProvider navigate={onOpenPath}>
      <section className="campaign-today-card" aria-label="Hôm nay và việc cần xử lý">
        <div className="campaign-today-card-numbers">
          <div className="campaign-today-card-head"><strong>Hôm nay</strong>{today && <span>cập nhật {clock.format(today.readAt)}</span>}</div>
          <div className="campaign-today-card-main" title={limits
            ? `Cộng lượt hôm nay của các tài khoản có chiến dịch đang chạy hoặc chờ chạy${limits.partial ? ' trong trang đang xem' : ''}`
            : 'Lượt gửi, đăng, comment thành công từ 00:00'}>
            {limits
              ? <><strong>{number.format(limits.used)}</strong> / {number.format(limits.limit)} lượt đã chạy</>
              : today ? <><strong>{number.format(today.success)}</strong> lượt thành công</> : <span className="campaign-today-card-wait">Đang đếm…</span>}
          </div>
          {limits && <div className="campaign-today-card-track"><span style={{ width: `${percent}%` }} /></div>}
          <div className="campaign-today-card-sub">
            <span>{today ? `${number.format(today.responded)} khách trả lời` : '…'}</span>
            <span>{runningCount === null ? '…' : `${runningCount} chiến dịch đang chạy`}</span>
          </div>
        </div>
        <div className="campaign-today-card-todo">
          <div className="campaign-today-card-head"><strong>Cần xử lý</strong>{attentionCount > 0 && <b className="campaign-today-card-badge">{attentionCount}</b>}</div>
          {attentionCount === 0 ? (
            <p className="campaign-today-card-empty">Không còn việc nào. Các chiến dịch đang chạy bình thường.</p>
          ) : (
            <ul>
              {proactiveShown.map(item => (
                <li key={`p:${item.signalId}`}>
                  <div><strong title={item.title}>{item.title}</strong><span title={item.line}>{item.line}</span></div>
                  <div className="campaign-today-card-buttons"><ProactiveButtons actions={item.actions.slice(0, 2)} notificationId={item.notificationId} notify={notify} onDone={afterAction} /></div>
                </li>
              ))}
              {localShown.map(row => {
                const action = localAction(row)
                // Chỉ kèm ghi chú khi lý do lấy từ ghi chú ("Đã bị dừng, xem lý do: …"); "Mất đăng nhập" kèm tên tài khoản cần đăng nhập.
                const note = row.fromNote ? campaignNoteText(row.campaign.note) : ''
                const why = note ? `${row.text}: ${note}` : row.account ? `${row.text} · ${row.account.name}` : row.text
                return (
                  <li key={`c:${row.campaign.id}`}>
                    <div>
                      <strong><button type="button" className="campaign-today-card-name" title={row.campaign.name} onClick={() => onOpenCampaign(row.campaign)}>{row.campaign.name}</button></strong>
                      <span title={why}>{why}</span>
                    </div>
                    <div className="campaign-today-card-buttons">
                      {action
                        ? <button type="button" className="btn btn-secondary btn-sm" onClick={() => onAction(row.campaign, action.action)}>{action.label}</button>
                        : <button type="button" className="btn btn-secondary btn-sm" onClick={() => onOpenCampaign(row.campaign)}>Xem</button>}
                    </div>
                  </li>
                )
              })}
            </ul>
          )}
          {(hidden > 0 || showAll) && attentionCount > VISIBLE_ROWS && (
            <button type="button" className="link-button campaign-today-card-more" onClick={() => setShowAll(value => !value)}>{showAll ? 'Thu gọn' : `Xem thêm ${hidden} việc`}</button>
          )}
        </div>
      </section>
    </AssistantNavigationProvider>
  )
}
