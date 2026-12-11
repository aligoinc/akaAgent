// Trợ lý aka: agent gọi bằng dấu "/" (docs/AKA_ASSISTANT_CAMPAIGN_CREATE.md). Mỗi agent là một dòng `ai_project` có tên lệnh
// (`launcher`); agent tạo chiến dịch gắn với một loại chiến dịch (`campaign_action_id`). App nhận danh bạ từ máy chủ, không
// ghi cứng tên lệnh. Tệp không nhập gì khác: Web, iOS và Desktop dùng chung (sửa ở đây trước).

/** Một agent gọi được bằng "/". */
export interface AiAssistantAgentCommand {
  /** Mã agent (`ai_project.code`), gửi lại trong `command.agent`. */
  code: string
  name: string
  description: string
  groupCode: string
  groupName: string
  /** Loại chiến dịch của agent (`auto_campaign_actions.id`); null với agent không gắn loại chiến dịch. */
  campaignActionId: string | null
  /** Tên lệnh, không có dấu "/". */
  command: string
  aliases: string[]
}
export interface AiAssistantCommandSection { title: string; codes: string[] }
/** Danh bạ agent của một nhân viên. `enabled: false`: tính năng tắt hoặc tài khoản chưa có agent nào; app không mở danh sách. */
export interface AiAssistantCommands {
  enabled: boolean
  agents: AiAssistantAgentCommand[]
  /** Cách trình bày danh sách: "Hay dùng" rồi các nhóm theo mục đích. Một agent chỉ nằm ở một nhóm. */
  sections: AiAssistantCommandSection[]
}
export const EMPTY_AI_ASSISTANT_COMMANDS: AiAssistantCommands = { enabled: false, agents: [], sections: [] }

/** Hai nút của bước xác nhận tạo chiến dịch (máy chủ dựng bước này, app làm nổi nút đầu). Máy chủ so nguyên văn khi khách bấm. */
export const AI_ASSISTANT_CAMPAIGN_CONFIRM_OPTIONS = ['Đủ rồi, tạo chiến dịch', 'Tôi muốn bổ sung'] as const

/** Phần `command` của một lượt gửi: làm việc với một agent cụ thể. Không có `threadId`: mở phiên mới với agent đó. */
export interface AiAssistantTurnCommand { agent: string; threadId?: number | null }

/** Agent của một mục trong hộp hội thoại (lượt trao đổi với một agent cụ thể, không phải lớp điều phối của Trợ lý aka). */
export interface AiAssistantItemAgent {
  code: string
  name: string
  /** Tên lệnh để hiện lại "/sdt" trên mục; rỗng khi máy chủ không gửi. */
  command: string
  campaignActionId: string | null
  /** Phiên của mục này (`ai_message_thread`), gửi lại trong `command.threadId` để trao đổi tiếp. */
  threadId: number
  /** Phiên còn mở sau lượt này. Chỉ có nghĩa với mục mới nhất của hộp hội thoại. */
  open: boolean
}
/** Kết quả tạo chiến dịch bằng lời: một bản nháp chiến dịch mở được trên form Agent. Không có nội dung tin và người nhận. */
export interface AiAssistantCampaignDraft {
  draftId: string
  name: string
  actionId: string
  actionName: string
  accountNames: string[]
  /** Thời gian bắt đầu, dạng `YYYY-MM-DDTHH:mm` giờ Việt Nam. */
  schedule: string
  /** Việc còn làm trên form trước khi lưu (thêm người nhận, chọn tag…). */
  onForm: string[]
}

export const AI_ASSISTANT_COMMAND_PATTERN = /^[a-z0-9]{2,24}$/
const AGENT_CODE_PATTERN = /^[a-z0-9][a-z0-9_-]{1,62}$/
const UUID_PATTERN = /^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i
type Row = Record<string, unknown>
const isRow = (value: unknown): value is Row => !!value && typeof value === 'object' && !Array.isArray(value)
const str = (value: unknown, max: number) => (typeof value === 'string' ? value.trim().slice(0, max) : '')
const strings = (value: unknown, max: number, each: number) =>
  Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string' && item.trim() !== '').map((item) => item.trim().slice(0, each)).slice(0, max) : []
const positive = (value: unknown) => {
  const parsed = typeof value === 'string' && /^\d{1,15}$/.test(value) ? Number(value) : value
  return typeof parsed === 'number' && Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null
}

/** Phần `command` app gửi lên. Sai dạng thì trả null (máy chủ từ chối lượt). */
export function parseAiAssistantTurnCommand(value: unknown): AiAssistantTurnCommand | null {
  if (!isRow(value) || typeof value.agent !== 'string' || !AGENT_CODE_PATTERN.test(value.agent)) return null
  if (value.threadId === undefined || value.threadId === null) return { agent: value.agent, threadId: null }
  const threadId = positive(value.threadId)
  return threadId ? { agent: value.agent, threadId } : null
}

/**
 * Danh bạ máy chủ trả. Dòng sai dạng, trùng mã hoặc trùng tên lệnh bị bỏ (tên lệnh trùng thì dòng đứng trước thắng), để một
 * dòng dữ liệu hỏng không làm mất cả danh sách.
 */
export function parseAiAssistantCommands(value: unknown): AiAssistantCommands {
  if (!isRow(value) || value.enabled !== true || !Array.isArray(value.agents)) return EMPTY_AI_ASSISTANT_COMMANDS
  const agents: AiAssistantAgentCommand[] = []
  const codes = new Set<string>()
  const names = new Set<string>()
  for (const item of value.agents) {
    if (!isRow(item) || typeof item.code !== 'string' || !AGENT_CODE_PATTERN.test(item.code) || codes.has(item.code)) continue
    const command = str(item.command, 24).toLowerCase()
    if (!AI_ASSISTANT_COMMAND_PATTERN.test(command) || names.has(command)) continue
    const aliases = strings(item.aliases, 6, 24).map((alias) => alias.toLowerCase()).filter((alias) => AI_ASSISTANT_COMMAND_PATTERN.test(alias) && alias !== command && !names.has(alias))
    const name = str(item.name, 120)
    if (!name) continue
    codes.add(item.code)
    names.add(command)
    for (const alias of aliases) names.add(alias)
    agents.push({
      code: item.code, name, description: str(item.description, 400), groupCode: str(item.groupCode, 64), groupName: str(item.groupName, 120),
      campaignActionId: typeof item.campaignActionId === 'string' && item.campaignActionId ? item.campaignActionId.slice(0, 120) : null,
      command, aliases,
    })
  }
  const used = new Set<string>()
  const sections: AiAssistantCommandSection[] = []
  for (const item of Array.isArray(value.sections) ? value.sections : []) {
    if (!isRow(item)) continue
    const list = strings(item.codes, 100, 64).filter((code) => codes.has(code) && !used.has(code))
    if (!list.length) continue
    for (const code of list) used.add(code)
    sections.push({ title: str(item.title, 80) || 'Agent', codes: list })
  }
  // Agent máy chủ chưa xếp nhóm vẫn phải gọi được.
  const rest = agents.filter((agent) => !used.has(agent.code)).map((agent) => agent.code)
  if (rest.length) sections.push({ title: sections.length ? 'Khác' : 'Agent', codes: rest })
  return agents.length ? { enabled: true, agents, sections } : EMPTY_AI_ASSISTANT_COMMANDS
}

const fold = (value: string) => value.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase()

/**
 * Chữ trong ô soạn có đang gọi danh sách lệnh không: "/" phải là ký tự ĐẦU của ô và chưa có khoảng trắng nào. Trả phần đã gõ
 * sau dấu "/" (có thể rỗng); không phải thì null.
 */
export function aiAssistantCommandQuery(input: string): string | null {
  if (!input.startsWith('/')) return null
  const query = input.slice(1)
  return /\s/.test(query) ? null : query
}

/**
 * Gõ đúng tên lệnh (hoặc tên khác của nó) rồi một khoảng trắng: đã chọn xong agent, phần gõ tiếp là mô tả.
 * "/sdt gửi tin chào khách" → agent của `/sdt` và "gửi tin chào khách".
 */
export function resolveAiAssistantCommand(commands: AiAssistantCommands, input: string): { agent: AiAssistantAgentCommand; rest: string } | null {
  if (!commands.enabled) return null
  const match = /^\/([^\s/]{1,24})\s+([\s\S]*)$/.exec(input)
  if (!match) return null
  const name = fold(match[1])
  const agent = commands.agents.find((item) => item.command === name || item.aliases.includes(name))
  return agent ? { agent, rest: match[2] } : null
}

/**
 * Danh sách hiện sau dấu "/": đủ các nhóm khi chưa gõ gì; đã gõ thì lọc theo tên lệnh (khớp đầu), tên khác và tên agent
 * (không dấu, đủ mọi từ). Khớp đầu tên lệnh đứng trước.
 */
export function filterAiAssistantCommands(commands: AiAssistantCommands, query: string): Array<{ title: string; agents: AiAssistantAgentCommand[] }> {
  if (!commands.enabled) return []
  const byCode = new Map(commands.agents.map((agent) => [agent.code, agent]))
  const typed = fold(query.trim())
  if (!typed) {
    return commands.sections.map((section) => ({ title: section.title, agents: section.codes.flatMap((code) => byCode.get(code) ?? []) })).filter((section) => section.agents.length)
  }
  const words = typed.split(/\s+/).filter(Boolean)
  const rank = (agent: AiAssistantAgentCommand) => {
    if (agent.command.startsWith(typed)) return 0
    if (agent.aliases.some((alias) => alias.startsWith(typed))) return 1
    const haystack = fold(`${agent.name} ${agent.description} ${agent.groupName}`)
    return words.every((word) => haystack.includes(word)) ? 2 : -1
  }
  const order = commands.sections.flatMap((section) => section.codes)
  const matched = commands.agents.map((agent) => ({ agent, rank: rank(agent) })).filter((item) => item.rank >= 0)
    .sort((left, right) => left.rank - right.rank || order.indexOf(left.agent.code) - order.indexOf(right.agent.code))
  return matched.length ? [{ title: 'Kết quả', agents: matched.map((item) => item.agent) }] : []
}

/** `answerJson.agent` của một mục. `threadId` lấy từ chính mục (máy chủ trả ở `item.threadId`). */
export function parseAiAssistantItemAgent(value: unknown, threadId: unknown): AiAssistantItemAgent | null {
  const thread = positive(threadId)
  if (!isRow(value) || typeof value.code !== 'string' || !AGENT_CODE_PATTERN.test(value.code) || !thread) return null
  const command = str(value.command, 24).toLowerCase()
  return {
    code: value.code, name: str(value.name, 120) || value.code, command: AI_ASSISTANT_COMMAND_PATTERN.test(command) ? command : '',
    campaignActionId: typeof value.campaignActionId === 'string' && value.campaignActionId ? value.campaignActionId.slice(0, 120) : null,
    threadId: thread, open: value.open === true,
  }
}

/** `answerJson.campaign` của một mục: bản nháp vừa tạo. Thiếu mã nháp hợp lệ thì coi như không có (app không vẽ nút hỏng). */
export function parseAiAssistantCampaignDraft(value: unknown): AiAssistantCampaignDraft | null {
  if (!isRow(value) || typeof value.draftId !== 'string' || !UUID_PATTERN.test(value.draftId)) return null
  return {
    draftId: value.draftId.toLowerCase(), name: str(value.name, 300), actionId: str(value.actionId, 120), actionName: str(value.actionName, 200),
    accountNames: strings(value.accountNames, 20, 200), schedule: str(value.schedule, 40), onForm: strings(value.onForm, 10, 300),
  }
}

/** Đường mở bản nháp trên form (form Agent của Form 1 khi nháp mang hội thoại). */
export const aiAssistantCampaignDraftPath = (draftId: string) => `/campaigns/drafts/${draftId}`

/** Mục mới nhất của hộp hội thoại là một lượt của agent còn mở phiên: ô soạn tiếp tục làm việc với agent đó. */
export function aiAssistantOpenAgent(items: ReadonlyArray<{ id: number; kind: string; agent?: AiAssistantItemAgent | null }>): AiAssistantItemAgent | null {
  let latest: { id: number; kind: string; agent?: AiAssistantItemAgent | null } | null = null
  for (const item of items) if (item.kind === 'turn' && (!latest || item.id > latest.id)) latest = item
  return latest?.agent?.open ? latest.agent : null
}
