import type { ReactNode } from 'react'
import { ChevronDown, Lightbulb } from 'lucide-react'
import type { AiChatAnswerView as View } from '../../../../shared/aiChatAnswerKinds'

/**
 * Câu trả lời Hỏi đáp chiến dịch hiện theo loại câu hỏi (bản Web: akaAgentWebApp `apps/web/src/features/aiChat/AiChatAnswerView.tsx`,
 * phương án `docs/AI_CHAT_ANSWER_TYPES_PLAN.md` ở repo đó, người dùng đồng ý 07/12/2026). Khối do `aiChatAnswerView` (dùng chung Web,
 * iOS, Desktop) dựng; thành phần này chỉ vẽ. Bằng chứng, mã tham chiếu và thời điểm dữ liệu nằm trong "Chi tiết" đóng sẵn; câu hỏi lại
 * có lựa chọn bấm được (chỉ ở câu mới nhất).
 */
export function AiChatAnswerBody({ view, onChoose, resume }: {
  view: View
  /** Dòng "Tự chạy lại lúc …", hiện một lần ngay dưới câu kết luận. */
  resume?: ReactNode
  /** Gửi một lựa chọn của câu hỏi lại; vắng khi không còn bấm được (câu cũ, đang chờ trả lời). */
  onChoose?(choice: string): void
}) {
  const reasonTotal = view.reasons.every(reason => reason.so_luong !== undefined) ? view.reasons.reduce((sum, reason) => sum + (reason.so_luong ?? 0), 0) : null
  const showQuestion = view.question && view.question !== view.summary
  const hasDetails = view.details.lines.length > 0 || view.details.refCodes.length > 0 || !!view.details.dataAt
  return <div className={`ai-chat-answer ai-chat-answer-${view.kind}`}>
    <p className="ai-chat-answer-summary">{view.summary}</p>
    {resume}
    {view.metrics && <div className="ai-chat-metrics" role="list" aria-label="Số liệu">
      {view.metrics.o.map(metric => <div key={metric.ma} className="ai-chat-metric" role="listitem">
        <span className="ai-chat-metric-label">{metric.nhan}</span>
        <strong className="ai-chat-metric-value">{metric.gia_tri}{metric.don_vi && <small> {metric.don_vi}</small>}</strong>
        {metric.ghi_chu && <span className="ai-chat-metric-note">{metric.ghi_chu}</span>}
      </div>)}
    </div>}
    {view.reasons.length > 0 && <div className="ai-chat-answer-block">
      <strong>{reasonTotal ? `Vì sao ${reasonTotal.toLocaleString('vi-VN')} người chưa nhận được` : 'Vì sao có người chưa nhận được'}</strong>
      <ul>{view.reasons.map((reason, index) => <li key={index}>{reason.noi_dung}{reason.can_lam && <small>{reason.can_lam}</small>}</li>)}</ul>
    </div>}
    {view.causes && <div className="ai-chat-answer-block">
      <strong>{view.causes.title}</strong>
      <ul>{view.causes.items.map((item, index) => <li key={index}>{item.text}</li>)}</ul>
    </div>}
    {view.settingRows.length > 0 && <table className="ai-chat-setting-table">
      <thead><tr><th scope="col"><span className="ai-chat-sr-only">Cài đặt</span></th><th scope="col">Đang cài</th><th scope="col">Nên cài</th></tr></thead>
      <tbody>{view.settingRows.map((row, index) => <tr key={index}><th scope="row">{row.nhan}</th><td>{row.dang_cai}</td><td><strong>{row.nen_cai}</strong></td></tr>)}</tbody>
    </table>}
    {view.steps && <div className="ai-chat-answer-block">
      <strong>{view.steps.title}</strong>
      <ol>{view.steps.items.map((item, index) => <li key={index}>{item}</li>)}</ol>
    </div>}
    {view.note && <p className="ai-chat-answer-tip"><Lightbulb size={13} aria-hidden="true" /><span><strong>Lưu ý:</strong> {view.note}</span></p>}
    {showQuestion && <p className="ai-chat-answer-clarify">{view.question}</p>}
    {view.choices.length > 0 && <div className="ai-chat-choices" role="group" aria-label="Chọn câu hỏi">
      {view.choices.map(choice => <button key={choice} type="button" className="btn btn-secondary btn-sm" disabled={!onChoose} onClick={() => onChoose?.(choice)}>{choice}</button>)}
    </div>}
    {hasDetails && <details className="ai-chat-answer-details">
      <summary><ChevronDown size={12} aria-hidden="true" />Chi tiết</summary>
      {view.details.lines.length > 0 && <ul>{view.details.lines.map((line, index) => <li key={index}>{line}</li>)}</ul>}
      {view.details.refCodes.length > 0 && <p>Mã tham chiếu: {view.details.refCodes.join(', ')}</p>}
      {view.details.dataAt && <p>Dữ liệu tính đến {view.details.dataAt}</p>}
    </details>}
  </div>
}
