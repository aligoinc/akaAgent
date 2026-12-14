/**
 * Bot từ khoá (V692): hợp đồng dùng chung cho tiến trình chính (bộ chạy, IPC) và giao diện. Hàm thuần, không I/O.
 * Nhãn và câu diễn giải theo trang bot từ khoá của Chat Web (`app/chatbot-keyword.js`), chỉ đổi "Zalo" thành "Facebook" và bỏ phần
 * Facebook không có; trạng thái, lý do và câu loại trừ khách do người dùng duyệt 30/11/2026. Xem docs/KEYWORD_BOT_FACEBOOK_PLAN.md.
 */

import { renderCampaignTemplateText } from './campaignContentTemplate'
import { renderContentSpin, renderContentSpinNonEmpty } from './contentSpin'
import { charCount, cleanKeywordReply, cleanKeywordText, type KeywordCondition } from './keywordBotMatch'

export const KEYWORD_BOT_CHANNEL_MESSENGER = 'facebook_messenger'
/** Tin nhắn TikTok (V782; docs/KEYWORD_BOT_TIKTOK_PLAN.md). */
export const KEYWORD_BOT_CHANNEL_TIKTOK = 'tiktok_dm'
export type KeywordBotChannel = typeof KEYWORD_BOT_CHANNEL_MESSENGER | typeof KEYWORD_BOT_CHANNEL_TIKTOK
/** Các kênh app này chạy được; gửi kèm mọi lượt gọi DB, DB chỉ giao kênh đang mở cho nhân viên. */
export const KEYWORD_BOT_CHANNELS: readonly KeywordBotChannel[] = [KEYWORD_BOT_CHANNEL_MESSENGER, KEYWORD_BOT_CHANNEL_TIKTOK]

export function isKeywordBotTiktok(channel: string | null | undefined): boolean {
  return channel === KEYWORD_BOT_CHANNEL_TIKTOK
}

/** Tên nền tảng ghi cạnh tên tài khoản khi nhân viên có hơn một kênh. */
export function keywordBotPlatformLabel(channel: string | null | undefined): string {
  return isKeywordBotTiktok(channel) ? 'TikTok' : 'Facebook'
}
/** Bản khuôn quy tắc cao nhất app này hiểu; DB không giao bot có quy tắc cao hơn. */
export const KEYWORD_BOT_RULE_FORMAT = 1

/** Một kênh cho mọi thao tác của trang; tiến trình chính gắn `client`, không nhận action nào của bộ chạy từ giao diện. */
export const KEYWORD_BOT_IPC_CALL = 'keyword-bot:call'
/** Tiến trình chính báo trạng thái từng tài khoản khi đổi. */
export const KEYWORD_BOT_IPC_STATE = 'keyword-bot:state'

export const KEYWORD_BOT_UI_ACTIONS = [
  'access', 'list', 'account_options', 'create', 'get', 'save', 'save_accounts', 'set_enabled', 'delete', 'log', 'log_detail',
  'exclusions', 'exclusion_add', 'exclusion_remove', 'resume', 'states'
] as const
export type KeywordBotUiAction = typeof KEYWORD_BOT_UI_ACTIONS[number]
/** Sau các thao tác này bộ chạy đọc lại cấu hình ngay. */
export const KEYWORD_BOT_RELOAD_ACTIONS: readonly string[] = ['create', 'save', 'save_accounts', 'set_enabled', 'delete', 'resume']

export type KeywordBotCallResult<T = unknown> =
  | { ok: true; data: T }
  | { ok: false; code: string; message: string; detail?: Record<string, unknown> }

export interface KeywordBotLimits {
  maxBots: number
  maxRulesPerBot: number
  maxConditionsPerRule: number
  maxKeywordsPerCondition: number
  maxImagesPerRule: number
}

export const KEYWORD_BOT_DEFAULT_LIMITS: KeywordBotLimits = {
  maxBots: 50, maxRulesPerBot: 50, maxConditionsPerRule: 10, maxKeywordsPerCondition: 50, maxImagesPerRule: 10
}
export const KEYWORD_BOT_REPLY_MAX = 2000
export const KEYWORD_BOT_IMAGE_MAX_BYTES = 20 * 1024 * 1024
export const KEYWORD_BOT_MIN_GAP_MAX = 525600
export const KEYWORD_BOT_WAIT_MIN = 5
export const KEYWORD_BOT_WAIT_MAX = 3600
export const KEYWORD_BOT_WAIT_DEFAULT = 20

/** Nơi áp dụng: tài khoản + kênh + endpoint ('' = chính tài khoản). */
export interface KeywordBotTargetRef {
  accountId: number
  channel: string
  endpointKey: string
}

export function keywordBotTargetKey(target: KeywordBotTargetRef): string {
  return `${target.accountId}:${target.channel}:${target.endpointKey}`
}

export interface KeywordBotAccount extends KeywordBotTargetRef {
  name: string
  loginStatus: string | null
  isEnabled: boolean
  waitSeconds: number
  pausedUntil: string | null
  pauseCode: string | null
}

export interface KeywordBotUnassignedAccount extends KeywordBotTargetRef {
  name: string
  loginStatus: string | null
}

export interface KeywordBotAccountOption extends KeywordBotUnassignedAccount {
  botId: number | null
  botName: string | null
}

export interface KeywordBotMedia {
  mediaFileId: number
  fileName: string
  mimeType: string | null
  sizeBytes: number | null
  url: string | null
  available: boolean
}

export interface KeywordBotRule {
  id: number | null
  name: string
  isEnabled: boolean
  conditions: KeywordCondition[]
  matchWholeWord: boolean
  matchIgnoreAccents: boolean
  replyText: string
  minGapMinutes: number
  media: KeywordBotMedia[]
}

export interface KeywordBotView {
  id: number
  name: string
  isEnabled: boolean
  replyWhenStaffAnswered: boolean
  revision: number
  updatedAt: string
  needsUpdate: boolean
  rules: KeywordBotRule[]
  ruleCount: number
  accounts: KeywordBotAccount[]
  limits: KeywordBotLimits
}

export interface KeywordBotSummary {
  id: number
  name: string
  isEnabled: boolean
  revision: number
  updatedAt: string
  ruleCount: number
  enabledRuleCount: number
  needsUpdate: boolean
  accounts: KeywordBotAccount[]
}

export interface KeywordBotList {
  bots: KeywordBotSummary[]
  unassignedAccounts: KeywordBotUnassignedAccount[]
  limits: KeywordBotLimits
}

export interface KeywordBotAccountsResult {
  added: number
  removed: number
  movedFrom: Array<KeywordBotTargetRef & { botId: number; botName: string | null }>
}

export type KeywordBotLogOutcome = 'sent' | 'no_match' | 'skipped' | 'error' | 'pending'

export interface KeywordBotLogItem extends KeywordBotTargetRef {
  runId: number
  createdAt: string
  accountName: string
  customerName: string | null
  customerKey: string | null
  questionText: string | null
  status: string
  reasonCode: string | null
  ruleId: number | null
  ruleName: string | null
  matchedKeywords: string[]
}

export interface KeywordBotLogStep {
  kind: 'text' | 'image'
  status: 'planned' | 'queued' | 'sent' | 'failed' | 'unknown' | 'skipped'
  text?: string
  url?: string
  fileName?: string
  message?: string
}

export interface KeywordBotLogDetail extends KeywordBotLogItem {
  questionFirstAt: string | null
  questionLastAt: string | null
  sentAt: string | null
  finishedAt: string | null
  steps: KeywordBotLogStep[]
  errorMessage: string | null
  data: Record<string, unknown>
  excluded: boolean
}

export interface KeywordBotLogPage {
  botId: number
  from: string
  to: string
  totals: Record<KeywordBotLogOutcome, number>
  items: KeywordBotLogItem[]
  nextCursor: { at: string; id: number } | null
}

export interface KeywordBotExclusion {
  value: string
  name: string | null
  createdAt: string
}

// --- Bộ chạy -----------------------------------------------------------------------------------------------------------

export interface KeywordBotRunnerRule {
  id: number
  revision: number
  name: string
  conditions: unknown
  matchWholeWord: boolean
  matchIgnoreAccents: boolean
}

export interface KeywordBotRunnerBot {
  id: number
  revision: number
  replyWhenStaffAnswered: boolean
  rules: KeywordBotRunnerRule[]
}

export interface KeywordBotRunnerTarget extends KeywordBotTargetRef {
  botId: number
  accountName: string
  proxyId: number | null
  waitSeconds: number
  pausedUntil: string | null
  pauseCode: string | null
  settings: Record<string, unknown>
}

export interface KeywordBotRunnerConfig {
  now: string
  channels: string[]
  bots: KeywordBotRunnerBot[]
  targets: KeywordBotRunnerTarget[]
}

export type KeywordBotReserveResult =
  | { decision: 'send'; runId: number; claimToken: string; replyText: string; media: KeywordBotMedia[]; missingMedia: number }
  | { decision: 'skip'; reason: string; runId: number }
  | { decision: 'duplicate' }
  | { decision: 'rule_changed' }

export interface KeywordBotReportInput {
  runId: number
  claimToken: string
  status: 'sent' | 'partial' | 'send_failed' | 'send_unknown' | 'skipped'
  reasonCode?: string | null
  errorMessage?: string | null
  customerName?: string | null
  steps: KeywordBotLogStep[]
  data?: Record<string, unknown>
  /** Facebook báo hạn chế nhắn tin: DB tạm dừng tài khoản 24 giờ. */
  pause?: boolean
}

export interface KeywordBotLogInput extends KeywordBotTargetRef {
  questionKey: string
  conversationKey: string
  customerKey: string | null
  customerName: string | null
  questionText: string
  questionFirstAt: number
  questionLastAt: number
  status: 'no_match' | 'skipped' | 'expired'
  reasonCode: string | null
  ruleId: number | null
  matchedKeywords: string[]
}

// --- Trạng thái tài khoản (bộ chạy báo lên giao diện) ------------------------------------------------------------------

export type KeywordBotAccountState =
  | 'running' | 'starting' | 'not_logged_in' | 'checkpoint' | 'page_identity' | 'not_hearing' | 'restricted' | 'paused' | 'bot_off' | 'open_failed'

export interface KeywordBotAccountStateItem extends KeywordBotTargetRef {
  state: KeywordBotAccountState
  until: string | null
}

export interface KeywordBotStates {
  /** Bộ chạy đã đọc được cấu hình trong phiên này. */
  ready: boolean
  /** Bot từ khoá được mở cho nhân viên này (menu chỉ hiện khi đúng). */
  enabled: boolean
  items: KeywordBotAccountStateItem[]
}

export const KEYWORD_BOT_STATE_TEXT: Record<KeywordBotAccountState, string> = {
  running: 'Đang chạy',
  starting: 'Đang mở Messenger',
  not_logged_in: 'Chưa đăng nhập Facebook',
  checkpoint: 'Facebook yêu cầu xác minh tài khoản',
  page_identity: 'Đang dùng Facebook dưới tên Page, bot không trả lời',
  not_hearing: 'Không nghe được tin nhắn mới',
  restricted: 'Facebook hạn chế nhắn tin',
  paused: 'Tạm dừng',
  bot_off: 'Bot đang tắt',
  open_failed: 'Không mở được Messenger'
}

export const KEYWORD_BOT_STATE_TONE: Record<KeywordBotAccountState, 'green' | 'muted' | 'amber' | 'red' | 'blue'> = {
  running: 'green', starting: 'blue', not_logged_in: 'red', checkpoint: 'red', page_identity: 'amber', not_hearing: 'red',
  restricted: 'amber', paused: 'muted', bot_off: 'muted', open_failed: 'red'
}

/** "09:30 01/12" theo giờ Việt Nam. */
export function formatKeywordBotTime(value: string | number | Date): string {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  const shifted = new Date(date.getTime() + 7 * 3600_000)
  const two = (n: number): string => String(n).padStart(2, '0')
  return `${two(shifted.getUTCHours())}:${two(shifted.getUTCMinutes())} ${two(shifted.getUTCDate())}/${two(shifted.getUTCMonth() + 1)}`
}

/** Câu trạng thái riêng của tài khoản TikTok (anh duyệt 14/12/2026); câu không có ở đây dùng chung với Facebook. */
export const KEYWORD_BOT_TIKTOK_STATE_TEXT: Partial<Record<KeywordBotAccountState, string>> = {
  starting: 'Đang mở Tin nhắn TikTok',
  not_logged_in: 'Chưa đăng nhập TikTok',
  checkpoint: 'TikTok yêu cầu xác minh tài khoản',
  restricted: 'TikTok hạn chế nhắn tin',
  open_failed: 'Không mở được Tin nhắn TikTok'
}

export function keywordBotStateText(state: KeywordBotAccountState, until?: string | null, channel?: string | null): string {
  const tiktok = isKeywordBotTiktok(channel)
  if (state === 'restricted' && until) return `${tiktok ? 'TikTok' : 'Facebook'} hạn chế nhắn tin, chạy lại lúc ${formatKeywordBotTime(until)}`
  return (tiktok ? KEYWORD_BOT_TIKTOK_STATE_TEXT[state] : undefined) ?? KEYWORD_BOT_STATE_TEXT[state]
}

/** Trạng thái một tài khoản trên trang: công tắc của bot / tài khoản và tạm dừng do DB trả, phần còn lại do bộ chạy. */
export function resolveKeywordBotAccountState(
  account: Pick<KeywordBotAccount, 'isEnabled' | 'pausedUntil'> & KeywordBotTargetRef,
  bot: { isEnabled: boolean; enabledRuleCount: number },
  states: KeywordBotStates | null,
  nowMs: number
): { state: KeywordBotAccountState; until: string | null } | null {
  if (!bot.isEnabled) return { state: 'bot_off', until: null }
  if (!account.isEnabled) return { state: 'paused', until: null }
  if (account.pausedUntil && Date.parse(account.pausedUntil) > nowMs) return { state: 'restricted', until: account.pausedUntil }
  // Bot bật mà chưa có quy tắc nào bật: app không mở Messenger nên không có trạng thái để báo.
  if (bot.enabledRuleCount === 0) return null
  const key = keywordBotTargetKey(account)
  const live = states?.items.find(item => keywordBotTargetKey(item) === key)
  if (live) return { state: live.state === 'bot_off' || live.state === 'paused' ? 'starting' : live.state, until: live.until }
  return { state: 'starting', until: null }
}

// --- Diễn giải (Chat Web) -----------------------------------------------------------------------------------------------

export function describeKeywordCondition(condition: KeywordCondition, index: number): string {
  const verb = `${condition.operator === 'contains' ? 'chứa' : 'không chứa'} ${condition.quantifier === 'any' ? '1 trong' : 'tất cả'}: ${condition.keywords.join(', ') || '…'}`
  return index === 0 ? `Tin nhắn ${verb}` : `${condition.join === 'and' ? 'và' : 'hoặc'} ${verb}`
}

export function keywordConditionMeaning(condition: Pick<KeywordCondition, 'operator' | 'quantifier'>): string {
  if (condition.operator === 'contains') {
    return condition.quantifier === 'any' ? 'Khớp khi tin có ít nhất một từ khoá.' : 'Khớp khi tin có đủ mọi từ khoá.'
  }
  return condition.quantifier === 'any' ? 'Khớp khi tin không có từ khoá nào.' : 'Khớp khi tin thiếu ít nhất một từ khoá.'
}

export function keywordReplySummary(input: { replyText: string; mediaCount: number }): string {
  const parts: string[] = []
  if (input.replyText.trim()) parts.push('chữ')
  if (input.mediaCount > 0) parts.push(`${input.mediaCount} ảnh`)
  return parts.length ? `Trả lời: ${parts.join(' + ')}` : 'Chưa có nội dung trả lời'
}

export type KeywordRuleProblem = 'no_keywords' | 'no_contains' | 'no_reply' | 'media_unavailable'

export const KEYWORD_RULE_PROBLEM_TEXT: Record<KeywordRuleProblem, string> = {
  no_keywords: 'Chưa có từ khoá nào',
  no_contains: 'Cần ít nhất một điều kiện “Chứa”',
  no_reply: 'Chưa có nội dung trả lời hay ảnh',
  media_unavailable: 'Có ảnh đã bị xoá khỏi thư viện'
}

export function keywordRuleProblems(rule: {
  conditions: readonly KeywordCondition[]
  replyText: string
  media: ReadonlyArray<{ available?: boolean }>
}): KeywordRuleProblem[] {
  const problems: KeywordRuleProblem[] = []
  const effective = rule.conditions.filter(condition => condition.keywords.length > 0)
  if (!effective.length) problems.push('no_keywords')
  else if (!effective.some(condition => condition.operator === 'contains')) problems.push('no_contains')
  if (!rule.replyText.trim() && rule.media.length === 0) problems.push('no_reply')
  if (rule.media.some(item => item.available === false)) problems.push('media_unavailable')
  return problems
}

export interface KeywordRuleIssue {
  field: 'name' | 'conditions' | 'keywords' | 'replyText' | 'media' | 'minGapMinutes'
  conditionIndex?: number
  message: string
}

/** Quy tắc gọn như Chat Web lưu: tên, từ khoá (bỏ rỗng, bỏ trùng), câu trả lời; điều kiện đầu luôn nối "và". */
export function normalizeKeywordRule(rule: KeywordBotRule): KeywordBotRule {
  return {
    ...rule,
    // Bỏ trước ký tự DB không nhận (nửa emoji), để phần kiểm ở app và ở DB thấy cùng một chữ.
    name: cleanKeywordText(dropLoneSurrogates(rule.name)),
    replyText: cleanKeywordReply(dropLoneSurrogates(rule.replyText)),
    conditions: rule.conditions.map((condition, index) => {
      const seen: Record<string, true> = {}
      const keywords: string[] = []
      condition.keywords.forEach(raw => {
        const keyword = cleanKeywordText(dropLoneSurrogates(raw))
        if (!keyword || seen[`k:${keyword.toLowerCase()}`]) return
        seen[`k:${keyword.toLowerCase()}`] = true
        keywords.push(keyword)
      })
      return { ...condition, join: index === 0 ? 'and' as const : condition.join, field: 'message' as const, keywords }
    })
  }
}

/** Kiểm một quy tắc trước khi lưu, cùng luật và câu với Chat Web (`parseChatbotKeywordRule`). DB kiểm lại. */
export function keywordRuleIssues(input: KeywordBotRule, limits: KeywordBotLimits = KEYWORD_BOT_DEFAULT_LIMITS): KeywordRuleIssue[] {
  const rule = normalizeKeywordRule(input)
  const issues: KeywordRuleIssue[] = []
  if (!rule.name) issues.push({ field: 'name', message: 'Cần đặt tên.' })
  else if (charCount(rule.name) > 200) issues.push({ field: 'name', message: 'Tên tối đa 200 ký tự.' })
  if (rule.conditions.length > limits.maxConditionsPerRule) {
    issues.push({ field: 'conditions', message: `Tối đa ${limits.maxConditionsPerRule} điều kiện mỗi quy tắc.` })
  }
  const before = issues.length
  rule.conditions.forEach((condition, conditionIndex) => {
    if (condition.keywords.some(keyword => charCount(keyword) > 100)) {
      issues.push({ field: 'keywords', conditionIndex, message: 'Mỗi từ khoá tối đa 100 ký tự.' })
    } else if (condition.keywords.length > limits.maxKeywordsPerCondition) {
      issues.push({ field: 'keywords', conditionIndex, message: `Tối đa ${limits.maxKeywordsPerCondition} từ khoá mỗi điều kiện.` })
    } else if (rule.isEnabled && condition.keywords.length === 0) {
      issues.push({ field: 'keywords', conditionIndex, message: 'Nhập ít nhất một từ khoá, hoặc xoá điều kiện này.' })
    }
  })
  if (rule.isEnabled && issues.length === before) {
    const effective = rule.conditions.filter(condition => condition.keywords.length > 0)
    if (effective.length === 0) issues.push({ field: 'conditions', message: 'Quy tắc đang bật cần ít nhất một điều kiện có từ khoá.' })
    else if (!effective.some(condition => condition.operator === 'contains')) {
      issues.push({ field: 'conditions', message: 'Quy tắc đang bật cần ít nhất một điều kiện “Chứa”; chỉ có “Không chứa” thì bot sẽ trả lời gần như mọi tin.' })
    }
  }
  if (charCount(rule.replyText) > KEYWORD_BOT_REPLY_MAX) issues.push({ field: 'replyText', message: 'Nội dung tối đa 2.000 ký tự.' })
  if (rule.media.length > limits.maxImagesPerRule) issues.push({ field: 'media', message: `Tối đa ${limits.maxImagesPerRule} ảnh mỗi quy tắc.` })
  if (rule.isEnabled && !rule.replyText && rule.media.length === 0) {
    issues.push({ field: 'replyText', message: 'Quy tắc đang bật cần nội dung trả lời hoặc ít nhất một ảnh.' })
  }
  if (!Number.isInteger(rule.minGapMinutes) || rule.minGapMinutes < 0 || rule.minGapMinutes > KEYWORD_BOT_MIN_GAP_MAX) {
    issues.push({ field: 'minGapMinutes', message: 'Khoảng cách tối thiểu là số phút từ 0 tới 525.600.' })
  }
  return issues
}

/** Tách chuỗi dán vào ô từ khoá (phẩy, chấm phẩy, xuống dòng), bỏ trùng không phân biệt hoa thường, bỏ từ khoá quá 100 ký tự. */
export function splitKeywordInput(raw: string, existing: readonly string[]): string[] {
  const seen: Record<string, true> = {}
  existing.forEach(keyword => { seen[`k:${keyword.toLowerCase()}`] = true })
  const added: string[] = []
  String(raw).split(/[,;\n]/).forEach(part => {
    const keyword = cleanKeywordText(part)
    if (!keyword || charCount(keyword) > 100 || seen[`k:${keyword.toLowerCase()}`]) return
    seen[`k:${keyword.toLowerCase()}`] = true
    added.push(keyword)
  })
  return added
}

export function formatReplyDelay(seconds: number): string {
  if (typeof seconds !== 'number' || !Number.isFinite(seconds)) return '—'
  const total = Math.max(0, Math.round(seconds))
  if (total < 60) return `${total} giây`
  const minutes = Math.floor(total / 60)
  const rest = total % 60
  return rest ? `${minutes} phút ${rest} giây` : `${minutes} phút`
}

export const KEYWORD_LOG_OUTCOME_TEXT: Record<KeywordBotLogOutcome, string> = {
  sent: 'Đã gửi', no_match: 'Không khớp', skipped: 'Không gửi', error: 'Lỗi', pending: 'Đang xử lý'
}
export const KEYWORD_LOG_OUTCOME_TONE: Record<KeywordBotLogOutcome, 'green' | 'muted' | 'amber' | 'red' | 'blue'> = {
  sent: 'green', no_match: 'muted', skipped: 'amber', error: 'red', pending: 'blue'
}

export function keywordLogOutcome(status: string): KeywordBotLogOutcome {
  if (status === 'sent' || status === 'partial') return 'sent'
  if (status === 'no_match') return 'no_match'
  if (status === 'skipped' || status === 'expired') return 'skipped'
  if (status === 'send_failed' || status === 'send_unknown' || status === 'failed') return 'error'
  return 'pending'
}

export const KEYWORD_RUN_STATUS_TEXT: Record<string, string> = {
  pending: 'Chờ xử lý',
  processing: 'Đang xét',
  sending: 'Đang gửi',
  sent: 'Đã gửi',
  partial: 'Gửi một phần',
  no_match: 'Không khớp',
  skipped: 'Không gửi',
  expired: 'Quá hạn',
  send_failed: 'Gửi lỗi',
  send_unknown: 'Không rõ kết quả',
  failed: 'Lỗi hệ thống'
}

/** Câu của mọi mã lý do app và DB ghi. Mã lạ hiện "Có lỗi xảy ra". */
export const KEYWORD_REASON_TEXT: Record<string, string> = {
  no_match: 'Không quy tắc nào khớp',
  staff_answered: 'Nhân viên đã trả lời trước',
  customer_excluded: 'Khách nằm trong danh sách không trả lời',
  bot_disabled: 'Bot hoặc tài khoản đang tắt',
  account_paused: 'Facebook hạn chế nhắn tin',
  rule_changed: 'Quy tắc vừa thay đổi',
  min_gap: 'Chưa đủ khoảng cách tối thiểu',
  question_too_old: 'Câu hỏi đã quá cũ',
  media_unavailable: 'Ảnh không còn trong thư viện',
  media_failed: 'Không tải được ảnh trả lời',
  conversation_unavailable: 'Không mở được đoạn chat với khách này',
  no_textbox: 'Đoạn chat không có ô nhập tin nhắn',
  recipient_cannot_access: 'Người này chưa đăng nhập Messenger nên chưa nhận được tin',
  friends_only: 'Facebook chỉ cho nhắn tin khi đã kết bạn với người này',
  request_limit: 'Bạn đã đạt giới hạn về số tin nhắn đang chờ',
  send_failed: 'Facebook báo lỗi khi gửi',
  send_unknown: 'Không rõ đã gửi hay chưa',
  runner_lost: 'App dừng khi đang gửi',
  app_stopped: 'App dừng khi đang gửi'
}

/** Lý do riêng của tài khoản TikTok (anh duyệt 14/12/2026); mã không có ở đây dùng chung với Facebook. */
export const KEYWORD_TIKTOK_REASON_TEXT: Record<string, string> = {
  account_paused: 'TikTok hạn chế nhắn tin',
  send_failed: 'TikTok báo lỗi khi gửi',
  blocked_by_tiktok: 'TikTok chặn tin này vì vi phạm Nguyên tắc Cộng đồng',
  recipient_suspended: 'Tài khoản của khách đã bị đình chỉ',
  cannot_message: 'TikTok không cho nhắn tin cho người này'
}

export function keywordReasonText(code: string | null | undefined, channel?: string | null): string {
  if (!code) return ''
  const has = (map: Record<string, string>): boolean => Object.prototype.hasOwnProperty.call(map, code)
  if (isKeywordBotTiktok(channel) && has(KEYWORD_TIKTOK_REASON_TEXT)) return KEYWORD_TIKTOK_REASON_TEXT[code]
  return has(KEYWORD_REASON_TEXT) ? KEYWORD_REASON_TEXT[code] : 'Có lỗi xảy ra'
}

/** Cột "Lỗi" của Nhật ký chạy. */
export function keywordLogErrorText(channel?: string | null): string {
  return isKeywordBotTiktok(channel) ? 'TikTok báo lỗi hoặc chưa rõ đã gửi' : 'Facebook báo lỗi hoặc chưa rõ đã gửi'
}

export const KEYWORD_STEP_STATUS_TEXT: Record<string, string> = {
  planned: 'Chưa gửi', queued: 'Đang gửi', sent: 'Đã gửi', failed: 'Thất bại', unknown: 'Không rõ', skipped: 'Bỏ qua'
}

export const KEYWORD_DEFAULT_MIN_GAP_MINUTES = 0

export function emptyKeywordRule(): KeywordBotRule {
  return {
    id: null,
    name: 'Quy tắc mới',
    isEnabled: false,
    conditions: [{ join: 'and', field: 'message', operator: 'contains', quantifier: 'any', keywords: [] }],
    matchWholeWord: true,
    matchIgnoreAccents: true,
    replyText: '',
    minGapMinutes: KEYWORD_DEFAULT_MIN_GAP_MINUTES,
    media: []
  }
}

/** 3 quy tắc gợi ý của Chat Web (chưa có câu trả lời, đều tắt). */
export function keywordTemplateRules(): KeywordBotRule[] {
  const base = { id: null, isEnabled: false, matchWholeWord: true, matchIgnoreAccents: true, replyText: '', media: [] as KeywordBotMedia[] }
  return [
    {
      ...base, name: 'Hỏi giá', minGapMinutes: 60,
      conditions: [
        { join: 'and', field: 'message', operator: 'contains', quantifier: 'any', keywords: ['giá', 'bao nhiêu', 'báo giá', 'bảng giá'] },
        { join: 'and', field: 'message', operator: 'not_contains', quantifier: 'any', keywords: ['khiếu nại', 'hoàn tiền'] }
      ]
    },
    {
      ...base, name: 'Xin dùng thử', minGapMinutes: 0,
      conditions: [{ join: 'and', field: 'message', operator: 'contains', quantifier: 'any', keywords: ['dùng thử', 'test', 'demo'] }]
    },
    {
      ...base, name: 'Thông tin chuyển khoản', minGapMinutes: 30,
      conditions: [
        { join: 'and', field: 'message', operator: 'contains', quantifier: 'all', keywords: ['số', 'tài khoản'] },
        { join: 'or', field: 'message', operator: 'contains', quantifier: 'any', keywords: ['stk', 'chuyển khoản'] }
      ]
    }
  ]
}

/** Quy tắc gửi lên DB. */
export function keywordRulePayload(input: KeywordBotRule): Record<string, unknown> {
  const rule = normalizeKeywordRule(input)
  return {
    id: rule.id,
    name: rule.name,
    isEnabled: rule.isEnabled,
    conditions: rule.conditions,
    matchWholeWord: rule.matchWholeWord,
    matchIgnoreAccents: rule.matchIgnoreAccents,
    replyText: rule.replyText,
    minGapMinutes: rule.minGapMinutes,
    mediaFileIds: rule.media.map(item => item.mediaFileId)
  }
}

// --- Chữ ghi xuống database ---------------------------------------------------------------------------------------------

/** Ký tự điều khiển (trừ xuống dòng, tab) và nửa cặp surrogate lẻ: Postgres từ chối cả lời gọi nếu JSON có NUL hoặc nửa emoji. */
const DB_UNSAFE = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f]|[\ud800-\udbff](?![\udc00-\udfff])|(?:[^\ud800-\udbff]|^)[\udc00-\udfff]/
function dropUnsafe(value: string): string {
  if (!DB_UNSAFE.test(value)) return value
  return Array.from(value).filter(char => {
    const code = char.codePointAt(0) as number
    if (code >= 0xd800 && code <= 0xdfff) return false
    return code === 9 || code === 10 || code === 13 || (code >= 0x20 && !(code >= 0x7f && code <= 0x9f))
  }).join('')
}

function dropLoneSurrogates(value: string): string {
  return Array.from(String(value)).filter(char => !/^[\ud800-\udfff]$/.test(char)).join('')
}

/** Chữ ghi xuống DB: bỏ ký tự Postgres không nhận, cắt theo ký tự (không cắt giữa emoji). */
export function keywordDbText(value: unknown, max: number): string {
  const text = dropUnsafe(String(value ?? ''))
  return text.length <= max ? text : Array.from(text.slice(0, max * 2 + 2)).slice(0, max).join('')
}

/** Mọi chữ trong phần gửi lên RPC đều qua đây trước khi thành JSON. */
export function keywordBotDbPayload<T>(value: T): T {
  if (typeof value === 'string') return dropUnsafe(value) as unknown as T
  if (Array.isArray(value)) return value.map(item => keywordBotDbPayload(item)) as unknown as T
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {}
    Object.keys(value as Record<string, unknown>).forEach(key => { out[key] = keywordBotDbPayload((value as Record<string, unknown>)[key]) })
    return out as T
  }
  return value
}

// --- Nội dung trả lời ---------------------------------------------------------------------------------------------------

/**
 * Câu trả lời gửi thật: xoay vòng `{a|b}` rồi thay `#{FULL_NAME}` (và Tên / Họ / Tên đệm), `#{TODAY(dd/MM)}` (`#{TOMORROW(...)}`, `#{YESTERDAY(...)}`).
 * Định dạng ngày nhận cả chữ thường (dd/MM/yyyy). Xoay vòng ra rỗng thì lấy lựa chọn đầu tiên có chữ.
 */
export function renderKeywordReply(
  template: string,
  input: { displayName: string | null; now: Date; random?: () => number }
): string {
  // Bộ dựng dùng chung thay biến bằng String.replace: "$" trong tên khách phải viết đôi mới ra đúng "$".
  const name = String(input.displayName ?? '').replace(/\$/g, '$$$$')
  const render = (spin: (text: string) => string): string => renderCampaignTemplateText(
    String(template ?? '').replace(/#\{(TODAY|TOMORROW|YESTERDAY)\(([^}]*)\)\}/g, (_match, token: string, format: string) =>
      `#{${token}(${format.replace(/d/g, 'D').replace(/y/g, 'Y')})}`),
    undefined,
    { displayName: name, originalName: name },
    input.now,
    { spin, phone: () => '' }
  ).trim()
  const text = render(value => renderContentSpin(value, { rng: input.random }))
  return text || render(value => renderContentSpinNonEmpty(value))
}
