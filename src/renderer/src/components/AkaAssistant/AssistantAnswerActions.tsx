import { useNavigate } from './navigation'
import { ExternalLink, Monitor } from 'lucide-react'
import { aiAssistantChatConversationUrl, type AiAssistantAnswerAction } from './contract'

/**
 * Nút dưới câu trả lời của Trợ lý aka (docs/AKA_ASSISTANT_SALES_TODAY_PLAN.md mục 9). Chỉ mở màn có sẵn: chiến dịch, nhóm data,
 * hội thoại trên Chat Web (thẻ mới), agent "/" tạo chiến dịch với câu điền sẵn (khách xem lại rồi tự tạo). Không nút nào ghi gì.
 */

/** Trang Web của nút mở trang (null: nút không mở trang trong app). */
export function answerActionPath(action: AiAssistantAnswerAction): string | null {
  switch (action.kind) {
    case 'open_campaign':
      return action.campaignId ? `/campaigns?campaign=${action.campaignId}` : null
    case 'open_campaigns':
      return action.campaignIds.length === 1 ? `/campaigns?campaign=${action.campaignIds[0]}` : '/campaigns'
    case 'open_data_group':
      return action.dataGroupId ? `/data-groups?groupId=${action.dataGroupId}` : null
    case 'create_campaign':
      return action.campaignType?.startsWith('facebook_') ? '/campaigns/new/facebook' : '/campaigns/new/agent'
    default:
      return null
  }
}

export function AssistantAnswerActions({ actions, onPrefillAgent }: {
  actions: AiAssistantAnswerAction[]
  /** Chọn agent "/" của loại chiến dịch rồi điền câu vào ô soạn; false khi không có agent đó (mở trang tạo chiến dịch). */
  onPrefillAgent?(campaignType: string, prompt: string): boolean
}) {
  const navigate = useNavigate()
  if (!actions.length) return null
  const run = (action: AiAssistantAnswerAction) => {
    if (action.kind === 'open_chat') {
      const url = action.conversationId ? aiAssistantChatConversationUrl(action.conversationId) : null
      if (url) navigate(url)
      return
    }
    if (action.kind === 'create_campaign' && action.campaignType && action.prompt && onPrefillAgent?.(action.campaignType, action.prompt)) return
    const path = answerActionPath(action)
    if (path) navigate(path)
  }
  return <div className="assistant-answer-actions" role="group" aria-label="Việc làm ngay">
    {actions.map((action, index) => action.kind === 'open_facebook_messages'
      ? <button key={`${action.kind}:${index}`} type="button" className="btn btn-secondary btn-sm" onClick={() => navigate('/facebook-messages')}><Monitor size={13} aria-hidden="true" /> {action.label}</button>
      : <button key={`${action.kind}:${index}`} type="button" className={`btn ${index === 0 ? 'btn-primary' : 'btn-secondary'} btn-sm`} onClick={() => run(action)}>
        {action.label}{action.kind === 'open_chat' && <ExternalLink size={12} aria-hidden="true" />}
      </button>)}
  </div>
}
