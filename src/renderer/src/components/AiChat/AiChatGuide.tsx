import { AlertTriangle, CheckCircle2, CircleHelp, Clock, ExternalLink, PlayCircle, RefreshCw } from 'lucide-react'
import type { AiChatMessage, AiChatThread } from '../../../../shared/aiChat'
import type { AiChatAnswerAttention } from '../../../../shared/aiChatAnswerKinds'
import {
  AI_CHAT_GUIDE_CONTROL_TTL_MS, aiChatGuideControlLive, aiChatGuideControlText, aiChatGuideControlUsable, aiChatGuideControls, aiChatGuideResumeAt,
  aiChatGuideVideo,
  type AiChatGuideControl, type AiChatGuideControlKind, type AiChatGuidePlatform
} from '../../../../shared/aiChatGuide'

/**
 * Phần "khách tự xử lý" dưới một câu trả lời của Hỏi đáp chiến dịch trên Desktop (bản Web: akaAgentWebApp
 * `apps/web/src/features/aiChat/AiChatGuide.tsx`, phương án `docs/AI_CHAT_HOI_DAP_TU_XU_LY_PLAN.md` ở repo đó): giờ tự chạy lại, link
 * video hướng dẫn (mở bằng trình duyệt của máy), nút điều khiển và câu "Đã xử lý được chưa?". Bộ trả lời chỉ ĐỀ XUẤT; bấm nút là app
 * chạy đúng lệnh của nút tương ứng, bằng quyền của người đang đăng nhập.
 */
export interface AiChatGuideHost {
  /** Chiến dịch của hội thoại theo danh sách app đang có; null khi không thấy. */
  campaign(thread: AiChatThread): { status: string; platform: AiChatGuidePlatform | null } | null
  /** Điều khiển app này đã nối lệnh (chưa nối thì không hiện nút, khách làm theo các bước bằng chữ). */
  supports(kind: AiChatGuideControlKind): boolean
  run(control: AiChatGuideControl, thread: AiChatThread): void
}

/** Câu khách gửi khi bấm "Chưa" / "Kiểm tra lại" (cùng chữ với Web và iOS). */
export const AI_CHAT_GUIDE_NOT_SOLVED = 'Tôi đã làm theo hướng dẫn nhưng chưa được. Kiểm tra lại giúp tôi.'
export const AI_CHAT_GUIDE_RECHECK = 'Kiểm tra lại chiến dịch này giúp tôi.'

const answeredAtMs = (message: AiChatMessage) => Date.parse(message.completedAt ?? message.answeredAt ?? message.askedAt)

export function AiChatGuideResume({ message }: { message: AiChatMessage }) {
  const at = aiChatGuideResumeAt(message.answerJson)
  return at ? <p className="ai-chat-guide-resume"><Clock size={13} aria-hidden="true" /><span>Tự chạy lại lúc <strong>{at.slice(0, 5)}</strong> ngày {at.slice(6, 11)}</span></p> : null
}

/** Link video: cửa sổ app chuyển mọi link `target="_blank"` sang trình duyệt của máy. */
export function AiChatGuideVideoLink({ message }: { message: AiChatMessage }) {
  const video = aiChatGuideVideo(message.answerJson)
  if (!video) return null
  return <a className="ai-chat-guide-video-link" href={video.url} target="_blank" rel="noopener noreferrer" title="Mở video hướng dẫn trên YouTube">
    <PlayCircle size={16} aria-hidden="true" /><span>Video hướng dẫn: {video.tieu_de}</span><ExternalLink size={12} aria-hidden="true" />
  </a>
}

/** Các nút điều khiển của câu trả lời MỚI NHẤT. Quá 2 giờ thì thay bằng nút "Kiểm tra lại". */
export function AiChatGuideControls({ message, thread, host, disabled, onRecheck }: {
  message: AiChatMessage
  thread: AiChatThread
  host: AiChatGuideHost
  disabled: boolean
  onRecheck(): void
}) {
  const campaign = host.campaign(thread)
  const all = aiChatGuideControls(message.answerJson)
  const controls = all.filter(control => host.supports(control.loai) && aiChatGuideControlUsable(control, 'desktop', campaign?.platform ?? null))
  if (!controls.length || !campaign) return null
  const now = Date.now(), answered = answeredAtMs(message)
  if (now - answered > AI_CHAT_GUIDE_CONTROL_TTL_MS) {
    return <div className="ai-chat-guide-controls expired">
      <span>Các nút xử lý đã hết hạn vì trạng thái chiến dịch có thể đã đổi.</span>
      <button type="button" className="assistant-reset-btn" disabled={disabled} onClick={onRecheck}><RefreshCw size={12} />Kiểm tra lại</button>
    </div>
  }
  return <div className="ai-chat-guide-controls" role="group" aria-label="Xử lý ngay">
    {controls.map((control, index) => {
      const live = aiChatGuideControlLive(control.loai, answered, now, campaign.status)
      // Hai nút cùng loại (ví dụ hai trang `mo_trang`) cần khóa riêng.
      return <button key={`${control.loai}:${all.indexOf(control)}`} type="button" className={index === 0 ? 'btn btn-primary btn-sm' : 'btn btn-secondary btn-sm'} disabled={disabled || !live}
        title={live ? undefined : 'Chiến dịch đã đổi trạng thái nên bước này không còn cần nữa.'} onClick={() => host.run(control, thread)}>
        {aiChatGuideControlText(control, 'desktop')}
      </button>
    })}
  </div>
}

/**
 * Dòng "Cần chú ý" (đầu ra theo loại câu hỏi): điều đang chặn chiến dịch mà khách chưa hỏi, kèm tối đa một nút. Nút chỉ có ở câu trả
 * lời mới nhất, trong hạn, đúng trạng thái và khi app đã nối lệnh, như các nút khác.
 */
export function AiChatGuideAttention({ attention, message, thread, host, live, disabled }: {
  attention: AiChatAnswerAttention
  message: AiChatMessage
  thread: AiChatThread | null
  host?: AiChatGuideHost
  /** Câu trả lời mới nhất (chỉ câu đó có nút). */
  live: boolean
  disabled: boolean
}) {
  const campaign = live && host && thread ? host.campaign(thread) : null
  const control = attention.dieu_khien
  const usable = !!(control && campaign && thread && host?.supports(control.loai) && aiChatGuideControlUsable(control, 'desktop', campaign.platform)
    && aiChatGuideControlLive(control.loai, answeredAtMs(message), Date.now(), campaign.status))
  return <div className="ai-chat-attention" role="note">
    <AlertTriangle size={14} aria-hidden="true" />
    <div><strong>Cần chú ý</strong><span>{attention.noi_dung}</span></div>
    {usable && control && <button type="button" className="btn btn-secondary btn-sm" disabled={disabled} onClick={() => host!.run(control, thread!)}>
      {aiChatGuideControlText(control, 'desktop')}
    </button>}
  </div>
}

/** "Đã xử lý được chưa?": Có = đánh giá hữu ích; Chưa = đánh giá chưa hữu ích và hỏi tiếp luôn (khi là câu mới nhất). */
export function AiChatGuideSolved({ message, last, disabled, onRate, onNotSolved }: {
  message: AiChatMessage
  last: boolean
  disabled: boolean
  onRate(rating: 1 | -1 | null): void
  onNotSolved(): void
}) {
  return <div className="ai-chat-guide-solved">
    <span><CircleHelp size={13} aria-hidden="true" />Đã xử lý được chưa?</span>
    <button type="button" className={message.rating === 1 ? 'active' : ''} aria-pressed={message.rating === 1} disabled={disabled}
      onClick={() => onRate(message.rating === 1 ? null : 1)}>{message.rating === 1 && <CheckCircle2 size={12} aria-hidden="true" />}Có</button>
    <button type="button" className={message.rating === -1 ? 'active down' : ''} aria-pressed={message.rating === -1} disabled={disabled}
      onClick={() => { if (message.rating === -1) onRate(null); else if (last) onNotSolved(); else onRate(-1) }}>Chưa</button>
  </div>
}
