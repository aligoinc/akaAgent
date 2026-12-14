/**
 * Bộ chạy Bot từ khoá trên máy khách (không đụng Electron, DB; mọi thứ qua `KeywordBotRuntimeDeps`).
 *
 * Mỗi tài khoản bật bot có một `TargetRunner`: kiểm danh tính → mở trang Messenger ẩn → nghe tin → gom → so từ khoá trên máy → xin gửi ở
 * DB → gửi lần lượt từng câu → báo kết quả. Không có bot bật thì không có runner nào, không có cửa sổ nào.
 * Bot độc lập với chiến dịch: không đọc / ghi hạn mức, trạng thái tài khoản, engine.
 */
import {
  keywordBotTargetKey, keywordDbText, renderKeywordReply,
  type KeywordBotAccountState, type KeywordBotAccountStateItem, type KeywordBotLogInput, type KeywordBotLogStep, type KeywordBotReportInput,
  type KeywordBotReserveResult, type KeywordBotRunnerBot, type KeywordBotRunnerConfig, type KeywordBotRunnerTarget, type KeywordBotStates
} from '../../../shared/keywordBot'
import { KeywordMatcher, parseStoredKeywordConditions } from '../../../shared/keywordBotMatch'
import { KeywordBotGather, parseMessengerItem, type GatherBatch, type MessengerEvent } from './keywordBotGather'
import type { KeywordBotRuntimeDeps, MessengerProbe, MessengerSendOutput, MessengerSession } from './keywordBotTypes'

export const KEYWORD_BOT_TIMING = {
  tickMs: 1_000,
  /** Mở lần lượt từng tài khoản, cách nhau 5 giây. */
  openGapMs: 5_000,
  identityEveryMs: 5_000,
  probeEveryMs: 5_000,
  /** Trang vừa mở còn đang dựng danh sách chat, chưa đối chiếu. */
  probeAfterOpenMs: 20_000,
  /** Đoạn chat báo chưa đọc mà kênh im lặng quá lâu thì coi là một lần hụt. */
  probeMissMs: 10_000,
  listenerMaxAgeMs: 6 * 3600_000,
  configEveryMs: 10 * 60_000,
  configRetryMs: 30_000,
  questionMaxAgeMs: 15 * 60_000,
  gatherMaxWaitMs: 10 * 60_000,
  sendTimeoutMs: 150_000,
  senderIdleMs: 90_000,
  /** Tin của mình trong khoảng này quanh lúc bot gửi là tin của bot. */
  botOwnGraceMs: 8_000,
  botRecentMs: 10 * 60_000,
  logFlushMs: 10_000,
  logFlushSize: 50,
  drainTimeoutMs: 8_000,
  stopWaitMs: 5_000
} as const

interface CompiledRule {
  id: number
  matcher: KeywordMatcher
}

interface CompiledBot {
  id: number
  revision: number
  replyWhenStaffAnswered: boolean
  rules: CompiledRule[]
}

export function compileKeywordBot(bot: KeywordBotRunnerBot): CompiledBot {
  const rules: CompiledRule[] = []
  for (const rule of bot.rules) {
    const conditions = parseStoredKeywordConditions(rule.conditions)
    // Khuôn lạ: không đoán. Quy tắc cao hơn bản app đã bị DB giữ lại cả bot, nên đây chỉ là dữ liệu hỏng.
    if (!conditions) continue
    rules.push({
      id: rule.id,
      matcher: new KeywordMatcher({ conditions, matchWholeWord: rule.matchWholeWord !== false, matchIgnoreAccents: rule.matchIgnoreAccents !== false })
    })
  }
  return { id: bot.id, revision: bot.revision, replyWhenStaffAnswered: bot.replyWhenStaffAnswered === true, rules }
}

function matchBot(bot: CompiledBot, text: string): { ruleId: number; matchedKeywords: string[] } | null {
  for (const rule of bot.rules) {
    const result = rule.matcher.evaluate(text)
    if (result.matched) return { ruleId: rule.id, matchedKeywords: result.matchedKeywords }
  }
  return null
}

interface Job {
  batch: GatherBatch
  text: string
  ruleId: number
  matchedKeywords: string[]
  botId: number
  botRevision: number
  requestKey: string
  staffAnswered: boolean
  attempts: number
  notBefore: number
}

/** Postgres từ chối dữ liệu (lớp 22, 23): gửi lại y nguyên thì không bao giờ được. */
const isDataError = (code: string): boolean => /^2[23][0-9A-Z]{3}$/.test(code)

const squash = (value: string): string => value.normalize('NFC').replace(/\s+/g, ' ').trim()

async function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_resolve, reject) => { timer = setTimeout(() => reject(new Error(`${label} quá ${Math.round(ms / 1000)} giây`)), ms) })
    ])
  } finally {
    if (timer) clearTimeout(timer)
  }
}

/** Trạng thái lỗi giữ nguyên trong lúc mở lại trang, chỉ đổi khi trang thật sự nghe được. */
const STICKY_STATES: KeywordBotAccountState[] = ['open_failed', 'checkpoint', 'not_hearing']

class TargetRunner {
  readonly key: string
  state: KeywordBotAccountState = 'starting'
  until: string | null = null
  private readonly session: MessengerSession
  private readonly gather: KeywordBotGather
  private readonly queue: Job[] = []
  private sending: Job | null = null
  private sendingDone: Promise<void> = Promise.resolve()
  private stepping = false
  private closed = false
  private readonly abort = new AbortController()

  private identityAt = -Infinity
  private openedAt = -Infinity
  private nextOpenAt = -Infinity
  private openFailures = 0
  private leftTo: 'checkpoint' | 'not_logged_in' | null = null
  private drainFailures = 0
  private probeAt = -Infinity
  private probeSeen: Map<string, string> | null = null
  private pendingMisses = new Map<string, number>()
  private lastPacketAt = -Infinity
  private lastPackets = 0
  private misses = 0
  private reloadsForMiss = 0

  /** Đoạn chat bot đang / vừa gửi (uid → lúc kết thúc, null = đang gửi). */
  private readonly inFlight = new Map<string, number | null>()
  private readonly recentBot = new Map<string, Array<{ at: number; text: string | null }>>()
  /** Tên khách đọc được lúc trả lời, để dòng nhật ký không gửi (không mở đoạn chat) vẫn có tên. */
  private readonly names = new Map<string, string>()

  constructor(
    public target: KeywordBotRunnerTarget,
    private bot: CompiledBot,
    private readonly runtime: KeywordBotRuntime,
    private readonly deps: KeywordBotRuntimeDeps
  ) {
    this.key = keywordBotTargetKey(target)
    this.session = deps.createSession(target)
    this.gather = new KeywordBotGather({
      waitMs: () => this.target.waitSeconds * 1000,
      maxWaitMs: KEYWORD_BOT_TIMING.gatherMaxWaitMs,
      maxMessages: 50,
      maxAgeMs: KEYWORD_BOT_TIMING.questionMaxAgeMs
    })
  }

  update(target: KeywordBotRunnerTarget, bot: CompiledBot): void {
    this.target = target
    this.bot = bot
  }

  private setState(state: KeywordBotAccountState, until: string | null = null): void {
    if (this.state === state && this.until === until) return
    this.state = state
    this.until = until
    this.runtime.publishStates()
  }

  async step(): Promise<void> {
    if (this.stepping || this.closed) return
    this.stepping = true
    try {
      await this.stepOnce()
    } catch (error) {
      this.deps.warn?.('step_failed', { accountId: this.target.accountId, message: String((error as Error)?.message ?? error) })
    } finally {
      this.stepping = false
    }
  }

  private async stepOnce(): Promise<void> {
    const now = this.deps.mono()
    if (!this.deps.canStartWork()) return

    const pausedUntil = this.target.pausedUntil ? Date.parse(this.target.pausedUntil) : NaN
    if (pausedUntil > this.runtime.serverNow()) {
      this.setState('restricted', this.target.pausedUntil)
      this.silence()
      return
    }

    const listening = this.session.isListenerOpen()
    if (!listening || now - this.identityAt >= KEYWORD_BOT_TIMING.identityEveryMs) {
      const identity = await withTimeout(this.session.identity(), 5_000, 'Đọc phiên đăng nhập')
      if (this.closed) return
      this.identityAt = now
      if (identity !== 'ok') {
        this.setState(identity === 'page' ? 'page_identity' : identity === 'not_logged_in' ? 'not_logged_in' : 'starting')
        this.silence()
        this.nextOpenAt = Math.min(this.nextOpenAt, now)
        return
      }
    }

    if (!this.session.isListenerOpen()) {
      if (now < this.nextOpenAt) return
      if (!this.runtime.takeOpenSlot(now)) {
        if (!STICKY_STATES.includes(this.state)) this.setState('starting')
        return
      }
      if (!STICKY_STATES.includes(this.state)) this.setState('starting')
      try {
        await this.session.openListener()
      } catch (error) {
        if (this.closed) return
        await this.failOpen(now, String((error as Error)?.message ?? error))
        return
      }
      if (this.closed) return
      this.openedAt = this.deps.mono()
      this.probeAt = -Infinity
      this.probeSeen = null
      this.pendingMisses.clear()
      this.lastPackets = 0
      this.drainFailures = 0
      return
    }

    await this.listen(this.deps.mono())
    if (this.closed) return
    const mono = this.deps.mono()
    for (const batch of this.gather.takeDue(mono)) this.handleBatch(batch)
    if (mono - this.openedAt > KEYWORD_BOT_TIMING.listenerMaxAgeMs && !this.sending && this.queue.length === 0 && this.gather.openCount === 0) this.reload(0)
    this.session.closeIdleSender(KEYWORD_BOT_TIMING.senderIdleMs)
    this.pump(mono)
  }

  /** Đóng trang nghe, giữ nguyên hàng đợi (câu quá 15 phút tự bỏ). */
  private silence(): void {
    if (this.session.isListenerOpen()) this.session.closeListener()
    this.gather.clear()
  }

  private reload(delayMs: number): void {
    this.silence()
    this.nextOpenAt = this.deps.mono() + delayMs
  }

  private async failOpen(now: number, message: string): Promise<void> {
    this.openFailures += 1
    // Lần đầu và lần thứ ba của một đợt lỗi: đủ để xem, mà mất mạng cả ngày không chụp liên tục.
    if (this.openFailures === 1 || this.openFailures === 3) await this.session.captureListener('open_failed', message)
    if (this.closed) return
    this.session.closeListener()
    this.gather.clear()
    this.nextOpenAt = now + Math.min(300_000, 30_000 * 2 ** Math.min(4, this.openFailures - 1))
    this.setState('open_failed')
    this.deps.warn?.('open_failed', { accountId: this.target.accountId, failures: this.openFailures, message })
  }

  private async listen(now: number): Promise<void> {
    let drained
    try {
      drained = await withTimeout(this.session.drain(), KEYWORD_BOT_TIMING.drainTimeoutMs, 'Đọc trang tin nhắn')
      this.drainFailures = 0
    } catch (error) {
      if (this.closed) return
      this.drainFailures += 1
      if (this.drainFailures >= 5) await this.failOpen(now, String((error as Error)?.message ?? error))
      return
    }
    if (this.closed) return

    let url: URL | null = null
    try { url = new URL(drained.href) } catch { url = null }
    const path = url?.pathname ?? ''
    // Kênh tự xác định trang (TikTok: captcha nằm ngay trên trang tin nhắn); Messenger đọc từ địa chỉ.
    const location = drained.location ?? (/^\/checkpoint/.test(path) ? 'checkpoint'
      : /^\/(login|recover)/.test(path) ? 'not_logged_in'
        : !url || !/(^|\.)facebook\.com$/.test(url.hostname) || !path.startsWith('/messages') ? 'elsewhere' : 'ok')
    if (location === 'checkpoint') {
      await this.leavePage('checkpoint', path || drained.href.slice(0, 120))
      this.reload(5 * 60_000)
      return
    }
    if (location === 'not_logged_in') {
      await this.leavePage('not_logged_in', path || drained.href.slice(0, 120))
      this.reload(60_000)
      return
    }
    if (location === 'elsewhere') {
      if (now - this.openedAt > 20_000) await this.failOpen(now, `Trang đang ở ${drained.href.slice(0, 120)}`)
      return
    }
    this.openFailures = 0
    this.leftTo = null

    if (drained.packets !== this.lastPackets) {
      this.lastPackets = drained.packets
      this.lastPacketAt = now
    }
    for (const raw of drained.items) {
      const event = parseMessengerItem(raw)
      if (!event) continue
      // Gói báo tức thời (không phải gói phát lại lúc mở trang): kênh vẫn nghe được.
      if (raw.source === 'realtime-update') this.heard()
      this.handleEvent(event, now)
    }
    for (const item of drained.events ?? []) {
      if (item.realtime) this.heard()
      this.handleEvent(item.event, now)
    }
    if (drained.installed && this.state !== 'not_hearing') this.setState('running')

    if (now - this.openedAt >= KEYWORD_BOT_TIMING.probeAfterOpenMs && now - this.probeAt >= KEYWORD_BOT_TIMING.probeEveryMs) {
      this.probeAt = now
      const probe = await withTimeout(this.session.probe(), KEYWORD_BOT_TIMING.drainTimeoutMs, 'Đối chiếu danh sách chat').catch(() => null)
      if (probe && !this.closed) await this.checkHearing(probe, now)
    }
  }

  /** Facebook đẩy trang nghe sang trang xác minh / đăng nhập: chụp một lần lúc vừa chuyển. */
  private async leavePage(state: 'checkpoint' | 'not_logged_in', path: string): Promise<void> {
    const first = this.leftTo !== state
    this.leftTo = state
    this.setState(state)
    if (first) await this.session.captureListener(state, path.slice(0, 120))
  }

  /**
   * Danh sách chat chỉ dùng để biết kênh còn nghe được không: đoạn chat 1-1 mã hoá vừa chuyển sang chưa đọc (hoặc đổi dòng xem trước) mà
   * kênh không báo gói nào quanh lúc đó thì là một lần hụt. Hai lần hụt liền thì tải lại trang; tải lại vẫn hụt thì báo không nghe được.
   */
  private async checkHearing(probe: MessengerProbe, now: number): Promise<void> {
    const current = new Map(probe.unread.map(row => [row.path, row.hash]))
    if (this.probeSeen) {
      for (const [path, hash] of current) {
        if (this.probeSeen.get(path) !== hash && !this.pendingMisses.has(`${path}|${hash}`)) this.pendingMisses.set(`${path}|${hash}`, now)
      }
    }
    this.probeSeen = current
    for (const [id, at] of Array.from(this.pendingMisses.entries())) {
      if (this.lastPacketAt >= at - KEYWORD_BOT_TIMING.probeMissMs - KEYWORD_BOT_TIMING.probeEveryMs) {
        this.pendingMisses.delete(id)
        this.heard()
      } else if (now - at >= KEYWORD_BOT_TIMING.probeMissMs) {
        this.pendingMisses.delete(id)
        this.misses += 1
      }
    }
    if (this.misses < 2) return
    this.misses = 0
    this.reloadsForMiss += 1
    this.deps.warn?.('channel_silent', { accountId: this.target.accountId, reloads: this.reloadsForMiss })
    if (this.reloadsForMiss >= 2) this.setState('not_hearing')
    if (this.reloadsForMiss <= 2) await this.session.captureListener('channel_silent', `Lần ${this.reloadsForMiss}`)
    if (this.closed) return
    this.reload(this.reloadsForMiss >= 2 ? 60_000 : 0)
  }

  private heard(): void {
    this.misses = 0
    this.reloadsForMiss = 0
    if (this.state === 'not_hearing') this.setState('running')
  }

  private handleEvent(event: MessengerEvent, now: number): void {
    if (event.kind !== 'own') {
      this.gather.customer(event, now, this.runtime.serverNow())
      return
    }
    if (this.isBotMessage(event, now)) return
    if (this.bot.replyWhenStaffAnswered) return
    for (const job of this.queue) if (job.batch.uid === event.uid && event.atMs >= job.batch.lastAtMs) job.staffAnswered = true
    const batch = this.gather.own(event.uid, event.atMs)
    if (batch) this.handleBatch(batch)
  }

  private isBotMessage(event: MessengerEvent, now: number): boolean {
    if (this.inFlight.has(event.uid)) {
      const ended = this.inFlight.get(event.uid)
      if (ended === null || ended === undefined || now - ended <= KEYWORD_BOT_TIMING.botOwnGraceMs) return true
    }
    const text = squash(event.text)
    return text !== '' && (this.recentBot.get(event.uid) ?? []).some(item => item.text !== null && now - item.at <= KEYWORD_BOT_TIMING.botRecentMs && item.text === text)
  }

  private logItem(batch: GatherBatch, status: KeywordBotLogInput['status'], reasonCode: string, match: { ruleId: number; matchedKeywords: string[] } | null): void {
    this.runtime.pushLog({
      accountId: this.target.accountId,
      channel: this.target.channel,
      endpointKey: this.target.endpointKey,
      questionKey: batch.messages[batch.messages.length - 1].id,
      conversationKey: batch.uid,
      customerKey: batch.uid,
      customerName: this.names.get(batch.uid) ?? null,
      questionText: keywordDbText(batch.messages.map(message => message.text).join('\n'), 500),
      questionFirstAt: batch.firstAtMs,
      questionLastAt: batch.lastAtMs,
      status,
      reasonCode,
      ruleId: match?.ruleId ?? null,
      matchedKeywords: match?.matchedKeywords ?? []
    })
  }

  private handleBatch(batch: GatherBatch): void {
    const text = batch.messages.map(message => message.text).join('\n')
    const match = matchBot(this.bot, text)
    if (!match) {
      if (text.trim()) this.logItem(batch, 'no_match', 'no_match', null)
      return
    }
    if (batch.staffAnswered && !this.bot.replyWhenStaffAnswered) {
      this.logItem(batch, 'skipped', 'staff_answered', match)
      return
    }
    this.queue.push({
      batch, text, ruleId: match.ruleId, matchedKeywords: match.matchedKeywords, botId: this.bot.id, botRevision: this.bot.revision,
      requestKey: this.deps.newRequestKey(), staffAnswered: false, attempts: 0, notBefore: -Infinity
    })
  }

  private pump(now: number): void {
    if (this.sending || this.closed || this.queue.length === 0) return
    // Trong một đoạn chat luôn đúng thứ tự câu hỏi: câu trước còn chờ thử lại thì câu sau chờ theo.
    const index = this.queue.findIndex((job, i) => now >= job.notBefore && !this.queue.slice(0, i).some(other => other.batch.uid === job.batch.uid))
    if (index < 0) return
    const [job] = this.queue.splice(index, 1)
    this.sending = job
    this.sendingDone = this.runJob(job)
      .catch(error => this.deps.warn?.('job_failed', { accountId: this.target.accountId, message: String((error as Error)?.message ?? error) }))
      .then(() => { this.sending = null })
  }

  /** Xin gửi; lỗi mạng thì trả job về hàng đợi (cùng mã xin gửi nên không trùng). */
  private async reserve(job: Job): Promise<KeywordBotReserveResult | null> {
    try {
      return await this.deps.reserve({
        accountId: this.target.accountId,
        channel: this.target.channel,
        endpointKey: this.target.endpointKey,
        botId: job.botId,
        botRevision: job.botRevision,
        ruleId: job.ruleId,
        questionKey: job.batch.messages[job.batch.messages.length - 1].id,
        conversationKey: job.batch.uid,
        customerKey: job.batch.uid,
        customerName: this.names.get(job.batch.uid) ?? null,
        questionText: keywordDbText(job.text, 500),
        questionFirstAt: job.batch.firstAtMs,
        questionLastAt: job.batch.lastAtMs,
        matchedKeywords: job.matchedKeywords.slice(0, 200),
        requestKey: job.requestKey
      })
    } catch (error) {
      const code = String((error as { code?: unknown })?.code ?? '')
      if (code === 'not_enabled' || code === 'invalid_request' || isDataError(code)) {
        this.deps.warn?.('reserve_rejected', { accountId: this.target.accountId, code })
        return { decision: 'duplicate' }
      }
      job.attempts += 1
      job.notBefore = this.deps.mono() + Math.min(60_000, 2_000 * 2 ** Math.min(5, job.attempts - 1))
      this.queue.unshift(job)
      this.deps.warn?.('reserve_failed', { accountId: this.target.accountId, attempts: job.attempts, message: String((error as Error)?.message ?? error) })
      return null
    }
  }

  /** Bot dừng ngay sau khi xin gửi: chưa mở đoạn chat nên chắc chắn chưa gửi, báo luôn để lượt không treo ở DB. */
  private async abandon(decision: KeywordBotReserveResult): Promise<boolean> {
    if (!this.closed) return false
    if (decision.decision === 'send') {
      await this.runtime.sendReport({ runId: decision.runId, claimToken: decision.claimToken, status: 'send_failed', reasonCode: 'app_stopped', steps: [] }, this.key)
    }
    return true
  }

  private async runJob(job: Job): Promise<void> {
    const match = { ruleId: job.ruleId, matchedKeywords: job.matchedKeywords }
    if (job.staffAnswered && !this.bot.replyWhenStaffAnswered) {
      this.logItem(job.batch, 'skipped', 'staff_answered', match)
      return
    }
    if (this.runtime.serverNow() - job.batch.lastAtMs > KEYWORD_BOT_TIMING.questionMaxAgeMs) {
      this.logItem(job.batch, 'expired', 'question_too_old', match)
      return
    }
    let decision = await this.reserve(job)
    if (!decision || await this.abandon(decision)) return
    if (decision.decision === 'rule_changed') {
      // Quy tắc vừa đổi: đọc lại cấu hình rồi so lại đúng một lần.
      await this.runtime.reload().catch(() => undefined)
      if (this.closed) return
      const again = matchBot(this.bot, job.text)
      if (!again) {
        this.logItem(job.batch, 'no_match', 'no_match', null)
        return
      }
      Object.assign(job, { ruleId: again.ruleId, matchedKeywords: again.matchedKeywords, botId: this.bot.id, botRevision: this.bot.revision, requestKey: this.deps.newRequestKey() })
      decision = await this.reserve(job)
      if (!decision || await this.abandon(decision)) return
      if (decision.decision === 'rule_changed') {
        // Vẫn lệch (đang có người sửa, hoặc chưa đọc lại được cấu hình): để lại, thử sau; quá 15 phút thì tự bỏ.
        job.notBefore = this.deps.mono() + 5_000
        this.queue.unshift(job)
        return
      }
    }
    if (decision.decision !== 'send') return
    await this.deliver(job, decision)
  }

  private async deliver(job: Job, reserved: Extract<KeywordBotReserveResult, { decision: 'send' }>): Promise<void> {
    const uid = job.batch.uid
    const mediaFailed: KeywordBotLogStep[] = []
    let sentText: string | null = null
    let output: MessengerSendOutput
    const media = reserved.media.length ? await this.deps.loadMedia(reserved.media) : { files: [] as string[], items: [], failed: [], cleanup: () => undefined }
    for (const item of media.failed) mediaFailed.push({ kind: 'image', status: 'failed', url: item.url ?? undefined, fileName: item.fileName })
    for (let i = 0; i < reserved.missingMedia; i += 1) mediaFailed.push({ kind: 'image', status: 'skipped' })
    const now = this.deps.mono()
    const recent = (this.recentBot.get(uid) ?? []).filter(item => now - item.at <= KEYWORD_BOT_TIMING.botRecentMs)
    this.inFlight.set(uid, null)
    try {
      if (!reserved.replyText.trim() && media.files.length === 0) {
        output = { outcome: 'failed', reason: 'media_failed', customerName: null, steps: [] }
      } else {
        const timeout = new AbortController()
        const signal = AbortSignal.any([this.abort.signal, timeout.signal])
        const timer = setTimeout(() => timeout.abort('timeout'), KEYWORD_BOT_TIMING.sendTimeoutMs)
        try {
          output = await this.session.send({
            uid,
            questionText: job.batch.messages[job.batch.messages.length - 1].text,
            replyWhenStaffAnswered: this.bot.replyWhenStaffAnswered,
            botTexts: recent.flatMap(item => item.text === null ? [] : [item.text]),
            botImages: recent.filter(item => item.text === null).length,
            files: media.files,
            render: name => {
              sentText = renderKeywordReply(reserved.replyText, { displayName: name, now: new Date(this.runtime.serverNow()), random: this.deps.random })
              return sentText
            }
          }, signal)
        } finally {
          clearTimeout(timer)
        }
      }
    } catch (error) {
      output = {
        outcome: 'failed', reason: this.abort.signal.aborted ? 'app_stopped' : 'send_failed', customerName: null, steps: [],
        errorMessage: keywordDbText((error as Error)?.message ?? error, 300)
      }
    } finally {
      media.cleanup()
    }
    const ended = this.deps.mono()
    this.inFlight.set(uid, ended)
    if (output.outcome === 'sent' || output.outcome === 'partial' || output.outcome === 'unknown') {
      for (const step of output.steps) {
        if (step.status !== 'sent' && step.status !== 'unknown') continue
        // Chữ đầy đủ đã gửi (bước ghi nhật ký chỉ giữ 500 ký tự), để nhận ra tin của chính bot.
        recent.push({ at: ended, text: step.kind === 'text' ? squash(sentText ?? step.text ?? '') : null })
      }
    }
    if (output.customerName) {
      this.names.delete(uid)
      this.names.set(uid, output.customerName)
      if (this.names.size > 500) this.names.delete(this.names.keys().next().value as string)
    }
    this.recentBot.set(uid, recent)
    if (this.recentBot.size > 500) this.recentBot.delete(this.recentBot.keys().next().value as string)
    if (this.inFlight.size > 500) {
      for (const [key, at] of this.inFlight) if (at !== null && ended - at > 60_000) this.inFlight.delete(key)
    }

    let imageIndex = 0
    const named = output.steps.map(step => {
      const item = step.kind === 'image' ? media.items[imageIndex++] : undefined
      return item ? { ...step, fileName: item.fileName, url: item.url ?? undefined } : step
    })
    // Phần bước gửi có giới hạn dung lượng ở DB: cắt chữ, tên ảnh; đường dẫn quá dài thì bỏ.
    const steps = [...named, ...mediaFailed].slice(0, 30).map(step => ({
      ...step,
      ...(step.text ? { text: keywordDbText(step.text, 500) } : {}),
      ...(step.fileName ? { fileName: keywordDbText(step.fileName, 120) } : {}),
      ...(step.url && step.url.length > 500 ? { url: undefined } : {})
    }))
    const report: KeywordBotReportInput = {
      runId: reserved.runId,
      claimToken: reserved.claimToken,
      status: output.outcome === 'sent' ? (mediaFailed.length ? 'partial' : 'sent')
        : output.outcome === 'partial' ? 'partial'
          : output.outcome === 'unknown' ? 'send_unknown'
            : output.outcome === 'staff_answered' ? 'skipped' : 'send_failed',
      reasonCode: output.outcome === 'sent' ? (mediaFailed.length ? (media.failed.length ? 'media_failed' : 'media_unavailable') : null) : output.reason,
      errorMessage: output.errorMessage ?? null,
      customerName: output.customerName,
      steps,
      data: { ...(output.route ?? {}) },
      pause: output.reason === 'request_limit'
    }
    await this.runtime.sendReport(report, this.key)
  }

  applyPause(pausedUntil: string | null): void {
    if (pausedUntil) this.target = { ...this.target, pausedUntil }
  }

  stateItem(): KeywordBotAccountStateItem {
    return { accountId: this.target.accountId, channel: this.target.channel, endpointKey: this.target.endpointKey, state: this.state, until: this.until }
  }

  onResume(): void {
    if (this.session.isListenerOpen()) this.reload(0)
  }

  /** Dừng: huỷ lượt đang gửi (nơi gửi tự trả "không rõ" nếu đã bấm gửi), chờ báo kết quả rồi đóng cửa sổ. */
  async close(waitMs: number): Promise<void> {
    if (this.closed) return
    this.closed = true
    this.abort.abort()
    if (this.sending) await Promise.race([this.sendingDone, this.deps.sleep(waitMs)])
    this.gather.clear()
    this.session.destroy()
  }
}

export class KeywordBotRuntime {
  private readonly runners = new Map<string, TargetRunner>()
  private timer: ReturnType<typeof setInterval> | null = null
  private started = false
  private rpcMissing = false
  private configLoaded = false
  private enabled = false
  private nextConfigAt = -Infinity
  private loading: Promise<void> | null = null
  private queuedReload: Promise<void> | null = null
  private serverOffset = 0
  private lastOpenAt = -Infinity
  private logs: KeywordBotLogInput[] = []
  private logsAt = 0
  private flushing: Promise<void> | null = null
  private readonly reports: Array<{ report: KeywordBotReportInput; key: string; attempts: number; notBefore: number; minimal: boolean }> = []
  private lastStates = ''
  private generation = 0

  constructor(private readonly deps: KeywordBotRuntimeDeps) {}

  /** Giờ máy chủ (ms) suy từ lần đọc cấu hình gần nhất và đồng hồ đơn điệu: giờ máy khách sai không ảnh hưởng. */
  serverNow(): number {
    return this.serverOffset + this.deps.mono()
  }

  start(): void {
    if (this.started) return
    this.started = true
    this.generation += 1
    this.rpcMissing = false
    this.configLoaded = false
    this.enabled = false
    this.nextConfigAt = -Infinity
    this.logsAt = this.deps.mono()
    this.timer = setInterval(() => { void this.tick() }, KEYWORD_BOT_TIMING.tickMs)
    this.timer.unref?.()
    void this.tick()
  }

  get isStarted(): boolean {
    return this.started
  }

  /** Một nhịp: đọc cấu hình khi đến hạn, chạy từng tài khoản (tài khoản đang bận thì bỏ qua nhịp này), gửi nhật ký và báo cáo còn nợ. */
  async tick(): Promise<void> {
    if (!this.started) return
    const now = this.deps.mono()
    if (this.deps.active() && !this.rpcMissing && now >= this.nextConfigAt && !this.loading && this.deps.canStartWork()) await this.reload().catch(() => undefined)
    if (!this.started) return
    const steps: Promise<void>[] = []
    for (const runner of this.runners.values()) steps.push(runner.step())
    void this.flushReports()
    if (this.logs.length >= KEYWORD_BOT_TIMING.logFlushSize || (this.logs.length > 0 && now - this.logsAt >= KEYWORD_BOT_TIMING.logFlushMs)) void this.flushLogs()
    await Promise.all(steps)
  }

  /** Đọc lại cấu hình ngay (sau khi lưu bot, hoặc DB báo quy tắc đổi). Nhiều lần gọi cùng lúc chung một lượt đọc, bắt đầu sau lần gọi. */
  reload(): Promise<void> {
    if (!this.started) return Promise.resolve()
    if (this.loading) {
      // Lượt đang đọc có thể đã đọc trước lúc lưu bot: đọc thêm một lượt sau nó.
      this.queuedReload ??= this.loading.catch(() => undefined).then(() => {
        this.queuedReload = null
        return this.reload()
      })
      return this.queuedReload
    }
    const generation = this.generation
    this.loading = (async () => {
      const before = this.deps.mono()
      try {
        const config = await this.deps.loadConfig()
        if (!this.started || generation !== this.generation) return
        const after = this.deps.mono()
        const serverMs = Date.parse(config.now)
        if (Number.isFinite(serverMs)) this.serverOffset = serverMs - (before + after) / 2
        this.configLoaded = true
        this.enabled = config.channels.length > 0
        this.applyConfig(config)
        this.nextConfigAt = this.runners.size > 0 ? after + KEYWORD_BOT_TIMING.configEveryMs : Infinity
      } catch (error) {
        if (this.deps.isRpcMissing(error)) {
          this.rpcMissing = true
          this.nextConfigAt = Infinity
          return
        }
        this.nextConfigAt = this.deps.mono() + KEYWORD_BOT_TIMING.configRetryMs
        this.deps.warn?.('config_failed', { message: String((error as Error)?.message ?? error) })
        throw error
      } finally {
        this.loading = null
      }
    })()
    return this.loading
  }

  private applyConfig(config: KeywordBotRunnerConfig): void {
    const bots = new Map<number, CompiledBot>()
    for (const bot of config.bots) {
      const compiled = compileKeywordBot(bot)
      if (compiled.rules.length > 0) bots.set(bot.id, compiled)
    }
    const wanted = new Map<string, { target: KeywordBotRunnerTarget; bot: CompiledBot }>()
    for (const target of config.targets) {
      const bot = bots.get(target.botId)
      if (bot) wanted.set(keywordBotTargetKey(target), { target, bot })
    }
    for (const [key, runner] of Array.from(this.runners.entries())) {
      if (wanted.has(key)) continue
      this.runners.delete(key)
      void runner.close(KEYWORD_BOT_TIMING.stopWaitMs)
    }
    for (const [key, item] of wanted) {
      const existing = this.runners.get(key)
      if (existing) existing.update(item.target, item.bot)
      else this.runners.set(key, new TargetRunner(item.target, item.bot, this, this.deps))
    }
    this.publishStates(true)
  }

  takeOpenSlot(now: number): boolean {
    if (now - this.lastOpenAt < KEYWORD_BOT_TIMING.openGapMs) return false
    this.lastOpenAt = now
    return true
  }

  pushLog(item: KeywordBotLogInput): void {
    this.logs.push(item)
    if (this.logs.length > 2000) this.logs.splice(0, this.logs.length - 2000)
  }

  private flushLogs(): Promise<void> {
    if (this.flushing) return this.flushing
    this.logsAt = this.deps.mono()
    const items = this.logs.splice(0, 100)
    if (items.length === 0) return Promise.resolve()
    this.flushing = this.deps.log(items)
      .then(() => undefined, async error => {
        const code = String((error as { code?: unknown })?.code ?? '')
        this.deps.warn?.('log_failed', { count: items.length, code, message: String((error as Error)?.message ?? error) })
        // Một dòng dữ liệu hỏng làm cả lô bị từ chối: ghi từng dòng, bỏ đúng dòng hỏng.
        if (isDataError(code) && items.length > 1) await this.logOneByOne(items)
        // Bị DB từ chối hẳn (công tắc tắt, dữ liệu sai) thì bỏ; lỗi mạng thì giữ lại lần sau.
        else if (code !== 'not_enabled' && code !== 'invalid_request' && !isDataError(code)) this.logs.unshift(...items)
      })
      .then(() => { this.flushing = null })
    return this.flushing
  }

  private async logOneByOne(items: KeywordBotLogInput[]): Promise<void> {
    for (let i = 0; i < items.length; i += 1) {
      try {
        await this.deps.log([items[i]])
      } catch (error) {
        const code = String((error as { code?: unknown })?.code ?? '')
        if (isDataError(code) || code === 'invalid_request') continue
        if (code !== 'not_enabled') this.logs.unshift(...items.slice(i))
        return
      }
    }
  }

  async sendReport(report: KeywordBotReportInput, key: string): Promise<void> {
    const entry = { report, key, attempts: 0, notBefore: -Infinity, minimal: false }
    this.reports.push(entry)
    await this.flushReports()
  }

  private async flushReports(): Promise<void> {
    const now = this.deps.mono()
    let retry = false
    for (const entry of this.reports.slice()) {
      if (now < entry.notBefore || !this.reports.includes(entry)) continue
      entry.notBefore = Infinity
      try {
        const result = await this.deps.report(entry.report)
        if (result?.pausedUntil) this.runners.get(entry.key)?.applyPause(result.pausedUntil)
        this.reports.splice(this.reports.indexOf(entry), 1)
      } catch (error) {
        const code = String((error as { code?: unknown })?.code ?? '')
        entry.attempts += 1
        entry.notBefore = this.deps.mono() + Math.min(60_000, 2_000 * 2 ** Math.min(5, entry.attempts - 1))
        this.deps.warn?.('report_failed', { runId: entry.report.runId, attempts: entry.attempts, code, message: String((error as Error)?.message ?? error) })
        // DB không nhận phần chi tiết: báo lại chỉ còn kết quả, để lượt không treo.
        if ((code === 'invalid_request' || isDataError(code)) && !entry.minimal) {
          const { runId, claimToken, status, reasonCode, pause } = entry.report
          entry.report = { runId, claimToken, status, reasonCode, steps: [], pause }
          entry.minimal = true
          entry.notBefore = -Infinity
          retry = true
          continue
        }
        // Lượt không còn là của mình, hoặc quá lâu (job dọn đã chốt "không rõ"): thôi.
        if (code === 'run_not_found' || code === 'invalid_request' || isDataError(code) || entry.attempts >= 20) this.reports.splice(this.reports.indexOf(entry), 1)
      }
    }
    if (retry) await this.flushReports()
  }

  states(): KeywordBotStates {
    return { ready: this.configLoaded, enabled: this.enabled, items: Array.from(this.runners.values()).map(runner => runner.stateItem()) }
  }

  publishStates(force = false): void {
    const states = this.states()
    const text = JSON.stringify(states)
    if (!force && text === this.lastStates) return
    this.lastStates = text
    this.deps.onStates(states)
  }

  /** Máy vừa thức dậy: tải lại mọi trang nghe và đọc lại cấu hình. */
  onResume(): void {
    if (!this.started || this.runners.size === 0) return
    for (const runner of this.runners.values()) runner.onResume()
    this.nextConfigAt = -Infinity
  }

  /** Dừng hẳn (đăng xuất, thoát app, mất gói). Chờ lượt đang gửi báo kết quả và đẩy nốt nhật ký, tối đa vài giây. */
  async stop(): Promise<void> {
    if (!this.started) return
    this.started = false
    if (this.timer) clearInterval(this.timer)
    this.timer = null
    const runners = Array.from(this.runners.values())
    this.runners.clear()
    await Promise.all(runners.map(runner => runner.close(KEYWORD_BOT_TIMING.stopWaitMs)))
    for (const entry of this.reports) entry.notBefore = Math.min(entry.notBefore, this.deps.mono())
    const finish = (async () => {
      await this.flushReports().catch(() => undefined)
      while (this.logs.length > 0) {
        const left = this.logs.length
        await this.flushLogs()
        if (this.logs.length >= left) break
      }
    })()
    await Promise.race([finish, this.deps.sleep(KEYWORD_BOT_TIMING.stopWaitMs)])
    this.logs = []
    this.reports.length = 0
    this.configLoaded = false
    this.enabled = false
    this.publishStates(true)
  }
}
