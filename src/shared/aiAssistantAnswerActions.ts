/**
 * Nút trên câu trả lời của Trợ lý aka (docs/AKA_ASSISTANT_SALES_TODAY_PLAN.md mục 9): câu "việc bán hàng hôm nay" kèm mỗi việc một
 * nút. Bộ trả lời gửi trong `answerJson.actions` của `/answer`; API kiểm từng nút (đúng loại, đối tượng thuộc đúng nhân viên) rồi mới
 * lưu, nút sai bị bỏ. App đọc ở `AiAssistantItem.actions` (chỉ mục `work`); app cũ không biết khóa này nên chỉ hiện chữ.
 *
 * Nút là danh sách cố định (`kind`), không phải lệnh tự do: app tự quyết định mở màn nào. Không có nút ghi (tạo, chạy, dừng
 * chiến dịch): `create_campaign` chỉ mở agent "/" với câu điền sẵn, khách xem lại và tự bấm tạo.
 */

export const AI_ASSISTANT_ANSWER_ACTION_KINDS = [
  'open_campaign', 'open_campaigns', 'open_chat', 'open_data_group', 'create_campaign', 'open_facebook_messages'
] as const
export type AiAssistantAnswerActionKind = (typeof AI_ASSISTANT_ANSWER_ACTION_KINDS)[number]

export const AI_ASSISTANT_ANSWER_ACTION_LIMIT = 4
/** Loại chiến dịch nút "Tạo chiến dịch" được mở agent "/" (đúng mã `auto_campaign_actions.id`). */
export const AI_ASSISTANT_ANSWER_CAMPAIGN_TYPES = [
  'zalo_message_phone', 'zalo_message_group_member', 'zalo_message_friend', 'zalo_message_remarketing_customer',
  'zalo_join_group_link', 'facebook_group_post', 'facebook_join_group', 'facebook_find_data_search'
] as const

export interface AiAssistantAnswerAction {
  kind: AiAssistantAnswerActionKind
  /** Chữ trên nút, ≤ 40 ký tự. */
  label: string
  campaignId: number | null
  campaignIds: number[]
  dataGroupId: number | null
  /** open_chat: mã công khai của hội thoại Chat (22 ký tự, mở trên Chat Web) và mã số (mở trong app iPhone; API tự điền). */
  conversationId: string | null
  chatConversationId: number | null
  /** create_campaign: loại chiến dịch và câu điền sẵn cho agent "/" (≤ 500 ký tự). */
  campaignType: string | null
  prompt: string | null
}

const isRow = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value)
const posInt = (value: unknown): number | null => {
  const n = typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : value
  return typeof n === 'number' && Number.isSafeInteger(n) && n > 0 ? n : null
}
const str = (value: unknown, max: number): string => (typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, max) : '')
const CONVERSATION_ID = /^[A-Za-z0-9_-]{22}$/

const DEFAULT_LABELS: Record<AiAssistantAnswerActionKind, string> = {
  open_campaign: 'Mở chiến dịch', open_campaigns: 'Mở chiến dịch', open_chat: 'Mở hội thoại', open_data_group: 'Mở nhóm data',
  create_campaign: 'Tạo chiến dịch', open_facebook_messages: 'Mở Tin nhắn Facebook'
}

/** Đọc một nút; loại lạ (máy chủ thêm sau), thiếu đối tượng hoặc đối tượng sai dạng thì bỏ. */
export function parseAiAssistantAnswerAction(value: unknown): AiAssistantAnswerAction | null {
  if (!isRow(value)) return null
  const kind = value.kind
  if (typeof kind !== 'string' || !(AI_ASSISTANT_ANSWER_ACTION_KINDS as readonly string[]).includes(kind)) return null
  const k = kind as AiAssistantAnswerActionKind
  const conversation = typeof value.conversationId === 'string' && CONVERSATION_ID.test(value.conversationId.trim()) ? value.conversationId.trim() : null
  const campaignType = typeof value.campaignType === 'string' && (AI_ASSISTANT_ANSWER_CAMPAIGN_TYPES as readonly string[]).includes(value.campaignType)
    ? value.campaignType : null
  const action: AiAssistantAnswerAction = {
    kind: k,
    label: str(value.label, 40) || DEFAULT_LABELS[k],
    campaignId: posInt(value.campaignId),
    campaignIds: Array.isArray(value.campaignIds)
      ? [...new Set(value.campaignIds.map(posInt).filter((id): id is number => id !== null))].slice(0, 50) : [],
    dataGroupId: posInt(value.dataGroupId),
    conversationId: conversation,
    chatConversationId: posInt(value.chatConversationId),
    campaignType,
    prompt: str(value.prompt, 500) || null
  }
  if (k === 'open_campaign' && !action.campaignId) return null
  if (k === 'open_campaigns' && action.campaignIds.length === 0) return null
  if (k === 'open_chat' && !action.conversationId) return null
  if (k === 'open_data_group' && !action.dataGroupId) return null
  if (k === 'create_campaign' && (!action.campaignType || !action.prompt)) return null
  return action
}

export function parseAiAssistantAnswerActions(value: unknown, max = AI_ASSISTANT_ANSWER_ACTION_LIMIT): AiAssistantAnswerAction[] {
  if (!Array.isArray(value)) return []
  return value.map(parseAiAssistantAnswerAction).filter((a): a is AiAssistantAnswerAction => a !== null).slice(0, max)
}

/** Đối tượng cần kiểm chủ sở hữu của một danh sách nút. */
export function aiAssistantAnswerActionTargets(actions: readonly AiAssistantAnswerAction[]): {
  campaignIds: number[]; dataGroupIds: number[]; conversationIds: string[]
} {
  const campaigns = new Set<number>(), groups = new Set<number>(), conversations = new Set<string>()
  for (const action of actions) {
    if (action.campaignId) campaigns.add(action.campaignId)
    for (const id of action.campaignIds) campaigns.add(id)
    if (action.dataGroupId) groups.add(action.dataGroupId)
    if (action.conversationId) conversations.add(action.conversationId)
  }
  return { campaignIds: [...campaigns], dataGroupIds: [...groups], conversationIds: [...conversations] }
}

/** Giữ nút có mọi đối tượng thuộc đúng nhân viên; `open_campaigns` bỏ các mã không thuộc, còn mã nào thì giữ. */
export function filterAiAssistantAnswerActions(actions: readonly AiAssistantAnswerAction[], owned: {
  campaignIds: ReadonlySet<number>; dataGroupIds: ReadonlySet<number>
  /** Mã công khai → mã số của hội thoại thuộc đúng tổ chức. */
  conversations: ReadonlyMap<string, number>
}): AiAssistantAnswerAction[] {
  const result: AiAssistantAnswerAction[] = []
  for (const action of actions) {
    if (action.kind === 'open_campaigns') {
      const ids = action.campaignIds.filter(id => owned.campaignIds.has(id))
      if (ids.length) result.push({ ...action, campaignIds: ids })
      continue
    }
    if (action.campaignId && !owned.campaignIds.has(action.campaignId)) continue
    if (action.dataGroupId && !owned.dataGroupIds.has(action.dataGroupId)) continue
    if (action.conversationId) {
      const chatId = owned.conversations.get(action.conversationId)
      if (!chatId) continue
      result.push({ ...action, chatConversationId: chatId })
      continue
    }
    result.push({ ...action, chatConversationId: null })
  }
  return result
}

/** Địa chỉ Chat Web mở thẳng một hội thoại (route `/c/<mã công khai>` của akaAgentChatWeb). */
export const AI_ASSISTANT_CHAT_WEB_ORIGIN = 'https://chat.akabiz.biz'
export function aiAssistantChatConversationUrl(conversationId: string): string | null {
  return CONVERSATION_ID.test(conversationId) ? `${AI_ASSISTANT_CHAT_WEB_ORIGIN}/c/${conversationId}` : null
}
