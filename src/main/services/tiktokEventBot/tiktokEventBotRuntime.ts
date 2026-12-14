/**
 * Bot sự kiện TikTok: vòng chạy thuần (không Electron / Supabase), một vòng cho cả tiến trình. Hợp đồng: docs/TIKTOK_EVENT_BOT_TECH.md.
 *
 * Mỗi nhịp (5 giây) làm tối đa một việc, theo thứ tự:
 *   1. báo lại kết quả còn treo (lỗi mạng lúc báo);
 *   2. đọc cài đặt (`sync`) khi tới hạn: 2 phút; công tắc tắt / DB chưa có hàm thì 30 phút;
 *   3. đọc Studio của một tài khoản tới hạn (`scanSeconds`, mặc định 3 phút), so từ khoá trên máy, gửi comment mới lên DB;
 *   4. hỏi việc (`pollSeconds`) cho tài khoản bot bật đang đăng nhập, không tạm dừng, đã nghỉ đủ 30 giây sau câu trước; trả lời lần lượt.
 * Mọi việc chạy nối tiếp nhau nên mỗi tài khoản chỉ một câu một lúc. Không đọc / ghi hạn mức, chiến dịch, lease.
 */
import { KeywordMatcher, parseStoredKeywordConditions } from '../../../shared/keywordBotMatch'
import {
  TIKTOK_EVENT_BOT_DEFAULTS, TIKTOK_EVENT_BOT_LIMITS,
  type TiktokEventBotClaimedJob, type TiktokEventBotReplyResult, type TiktokEventBotScannedComment, type TiktokEventBotSyncAccount
} from '../../../shared/tiktokEventBot'

export interface TiktokStudioComment {
  commentId: string
  videoId: string
  uid: string
  username: string | null
  name: string | null
  text: string
  createTime: number
}

export type TiktokScanResult =
  | { state: 'ok'; self: { uid: string | null; username: string | null }; comments: TiktokStudioComment[] }
  | { state: 'challenge' | 'login_required' | 'error'; message: string }

export interface TiktokReplyInput {
  videoUrl: string
  commentId: string
  text: string
  selfUsername: string
}

export interface TiktokCommentSession {
  /** Đọc comment mới nhất của mọi video ở TikTok Studio → Bình luận (chỉ đọc). sinceSec: mốc giây. */
  scan(sinceSec: number, signal: AbortSignal): Promise<TiktokScanResult>
  /** Trả lời một comment (block "[bot] tiktok_comment_reply"). Không ném lỗi: lỗi nào cũng thành kết quả. */
  reply(input: TiktokReplyInput, signal: AbortSignal): Promise<TiktokEventBotReplyResult>
  destroy(): void
}

export interface TiktokEventBotDeps {
  /** Phiên đăng nhập + tổ chức bật TikTok. */
  active(): boolean
  /** Bộ giữ sau khi máy ngủ không giữ. */
  canStartWork(): boolean
  mono(): number
  random(): number
  sync(): Promise<unknown>
  comments(accountId: number, self: { uid: string | null; username: string | null }, comments: TiktokEventBotScannedComment[]): Promise<unknown>
  claim(runnerId: string, accountIds: number[], limit: number): Promise<unknown>
  report(jobId: number, claimToken: string, result: TiktokEventBotReplyResult): Promise<unknown>
  /** Tài khoản đang đăng nhập TikTok trong app (cookie phiên). */
  isHeld(accountId: number): Promise<boolean>
  createSession(accountId: number): TiktokCommentSession
  /** Dựng nội dung trả lời từ mẫu (nhiều mẫu `|`, spin, `#{FULL_NAME}`). Trả chuỗi một dòng. */
  render(template: string, job: TiktokEventBotClaimedJob): string
  isRpcMissing(error: unknown): boolean
  runnerId: string
  warn(kind: string, detail?: Record<string, unknown>): void
  info?(kind: string, detail?: Record<string, unknown>): void
}

export interface TiktokEventBotSnapshot {
  state: 'stopped' | 'off' | 'idle' | 'running'
  accounts: number[]
  lastScanAt: string | null
}

const SYNC_MS = 2 * 60_000
const SYNC_OFF_MS = 30 * 60_000
const TICK_MS = 5_000

const messageOf = (error: unknown): string => error instanceof Error ? error.message : String(error ?? '')
const record = (value: unknown): Record<string, unknown> | null =>
  value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : null

interface PreparedRule { id: number; revision: number; matcher: KeywordMatcher }
interface AccountState {
  sync: TiktokEventBotSyncAccount
  rules: PreparedRule[]
  nextScanAt: number
  lastReplyAt: number
  pausedUntil: number
}

export class TiktokEventBotRuntime {
  private running = false
  private timer: ReturnType<typeof setTimeout> | null = null
  private inflight: Promise<void> | null = null
  private controller = new AbortController()
  private enabled = false
  private pollMs = 30_000
  private scanMs: number = TIKTOK_EVENT_BOT_DEFAULTS.scanSeconds * 1000
  private nextSyncAt = 0
  private nextClaimAt = 0
  private accounts = new Map<number, AccountState>()
  private sessions = new Map<number, TiktokCommentSession>()
  private held = new Set<number>()
  private pendingReports: Array<{ jobId: number; claimToken: string; result: TiktokEventBotReplyResult }> = []
  private lastScanIso: string | null = null

  constructor(private readonly deps: TiktokEventBotDeps) {}

  start(): void {
    if (this.running) return
    this.running = true
    this.controller = new AbortController()
    this.nextSyncAt = 0
    this.schedule(0)
  }

  /** Dừng: không nhận việc mới; câu đang trả lời bị ngắt (block tự chốt "chưa rõ" nếu đã bấm Đăng). Đóng mọi cửa sổ. */
  stop(): void {
    this.running = false
    if (this.timer) clearTimeout(this.timer)
    this.timer = null
    this.controller.abort('stopped')
    for (const session of this.sessions.values()) { try { session.destroy() } catch { /* đã đóng */ } }
    this.sessions.clear()
    this.accounts.clear()
    this.held.clear()
    this.enabled = false
  }

  /** Đổi cài đặt ở trang / đăng nhập lại: đọc cài đặt ngay ở nhịp sau. */
  reload(): void {
    this.nextSyncAt = 0
    if (this.running) this.schedule(0)
  }

  onResume(): void {
    this.nextSyncAt = 0
    for (const state of this.accounts.values()) state.nextScanAt = 0
  }

  snapshot(): TiktokEventBotSnapshot {
    const accounts = [...this.accounts.keys()].filter(id => this.held.has(id))
    const state = !this.running ? 'stopped' : !this.enabled || this.accounts.size === 0 ? 'off' : accounts.length === 0 ? 'idle' : 'running'
    return { state, accounts, lastScanAt: this.lastScanIso }
  }

  /** Một nhịp (bài kiểm gọi trực tiếp). */
  async tick(): Promise<void> {
    if (this.inflight) return this.inflight
    this.inflight = this.runTick().catch(error => { this.deps.warn('tick_failed', { message: messageOf(error) }) })
      .finally(() => { this.inflight = null })
    return this.inflight
  }

  private schedule(delayMs: number): void {
    if (!this.running) return
    if (this.timer) clearTimeout(this.timer)
    this.timer = setTimeout(() => {
      this.timer = null
      void this.tick().finally(() => this.schedule(TICK_MS))
    }, delayMs)
  }

  private async runTick(): Promise<void> {
    if (!this.running) return
    if (!this.deps.active()) {
      if (this.accounts.size || this.sessions.size) this.closeAll()
      return
    }
    if (await this.flushReports()) return
    const now = this.deps.mono()
    if (now >= this.nextSyncAt) {
      await this.doSync()
      return
    }
    if (!this.enabled || this.accounts.size === 0 || !this.deps.canStartWork()) return
    await this.refreshHeld()
    const scan = [...this.accounts.values()].find(state => this.held.has(state.sync.accountId) && now >= state.nextScanAt
      && state.pausedUntil <= now)
    if (scan) {
      await this.doScan(scan)
      return
    }
    if (now >= this.nextClaimAt) await this.doClaim()
  }

  private closeAll(): void {
    for (const session of this.sessions.values()) { try { session.destroy() } catch { /* đã đóng */ } }
    this.sessions.clear()
    this.accounts.clear()
    this.held.clear()
  }

  private async flushReports(): Promise<boolean> {
    if (!this.pendingReports.length) return false
    const item = this.pendingReports[0]
    try {
      await this.deps.report(item.jobId, item.claimToken, item.result)
      this.pendingReports.shift()
    } catch (error) {
      this.deps.warn('report_retry_failed', { jobId: item.jobId, message: messageOf(error) })
    }
    return true
  }

  private async doSync(): Promise<void> {
    let raw: Record<string, unknown> | null
    try {
      raw = record(await this.deps.sync())
    } catch (error) {
      this.nextSyncAt = this.deps.mono() + (this.deps.isRpcMissing(error) ? SYNC_OFF_MS : SYNC_MS)
      if (!this.deps.isRpcMissing(error)) this.deps.warn('sync_failed', { message: messageOf(error) })
      return
    }
    if (!raw || raw.ok !== true || raw.enabled !== true) {
      this.enabled = false
      this.closeAll()
      this.nextSyncAt = this.deps.mono() + SYNC_OFF_MS
      return
    }
    this.enabled = true
    this.pollMs = Math.max(10, Math.min(600, Number(raw.pollSeconds) || 30)) * 1000
    this.scanMs = Math.max(60, Math.min(1800, Number(raw.scanSeconds) || TIKTOK_EVENT_BOT_DEFAULTS.scanSeconds)) * 1000
    this.nextSyncAt = this.deps.mono() + SYNC_MS
    const list = Array.isArray(raw.accounts) ? raw.accounts as TiktokEventBotSyncAccount[] : []
    const seen = new Set<number>()
    for (const sync of list) {
      const id = Number(sync?.accountId)
      if (!Number.isSafeInteger(id) || id <= 0) continue
      seen.add(id)
      const previous = this.accounts.get(id)
      const until = sync.pausedUntil ? Date.parse(sync.pausedUntil) - Date.now() : 0
      this.accounts.set(id, {
        sync,
        rules: prepareRules(sync),
        nextScanAt: previous?.nextScanAt ?? this.deps.mono() + Math.floor(this.deps.random() * 15_000),
        lastReplyAt: previous?.lastReplyAt ?? -Infinity,
        pausedUntil: until > 0 ? this.deps.mono() + until : 0
      })
    }
    for (const id of [...this.accounts.keys()]) {
      if (seen.has(id)) continue
      this.accounts.delete(id)
      this.closeSession(id)
    }
  }

  private async refreshHeld(): Promise<void> {
    for (const id of this.accounts.keys()) {
      let ok = false
      try { ok = await this.deps.isHeld(id) } catch { ok = false }
      if (ok) this.held.add(id)
      else {
        this.held.delete(id)
        this.closeSession(id)
      }
    }
  }

  private session(accountId: number): TiktokCommentSession {
    let session = this.sessions.get(accountId)
    if (!session) {
      session = this.deps.createSession(accountId)
      this.sessions.set(accountId, session)
    }
    return session
  }

  private closeSession(accountId: number): void {
    const session = this.sessions.get(accountId)
    if (!session) return
    this.sessions.delete(accountId)
    try { session.destroy() } catch { /* đã đóng */ }
  }

  private async doScan(state: AccountState): Promise<void> {
    const id = state.sync.accountId
    state.nextScanAt = this.deps.mono() + this.scanMs + Math.floor(this.deps.random() * 20_000)
    const since = Math.floor(Date.parse(state.sync.since) / 1000)
    const result = await this.session(id).scan(Number.isFinite(since) ? since : Math.floor(Date.now() / 1000) - 3600, this.controller.signal)
      .catch((error): TiktokScanResult => ({ state: 'error', message: messageOf(error) }))
    if (result.state !== 'ok') {
      this.deps.warn('scan_failed', { accountId: id, state: result.state, message: result.message })
      // Đọc trang lỗi thì đóng cửa sổ, lần sau mở lại từ đầu.
      this.closeSession(id)
      return
    }
    this.lastScanIso = new Date().toISOString()
    const fresh = result.comments.filter(comment => comment.createTime >= since)
      .slice(0, TIKTOK_EVENT_BOT_LIMITS.commentsPerScan)
    const payload: TiktokEventBotScannedComment[] = fresh.map(comment => {
      const rule = state.rules.find(item => item.matcher.evaluate(comment.text).matched) ?? null
      return { ...comment, ruleId: rule?.id ?? null, ruleRevision: rule?.revision ?? null }
    })
    try {
      const out = record(await this.deps.comments(id, result.self, payload))
      if (out?.ok !== true) this.deps.warn('comments_rejected', { accountId: id, code: out?.code })
      else if (Number(out.created) > 0) {
        this.deps.info?.('comments', { accountId: id, created: out.created, skipped: out.skipped })
        // Có việc mới: hỏi việc sớm (sau khi tới hạn chờ ngắn nhất của DB).
        this.nextClaimAt = Math.min(this.nextClaimAt, this.deps.mono() + 15_000)
      }
    } catch (error) {
      if (this.deps.isRpcMissing(error)) { this.enabled = false; this.nextSyncAt = this.deps.mono() + SYNC_OFF_MS; return }
      this.deps.warn('comments_failed', { accountId: id, message: messageOf(error) })
      // Lần đọc sau gửi lại (DB chống trùng theo mã comment).
      state.nextScanAt = this.deps.mono() + 60_000
    }
  }

  private async doClaim(): Promise<void> {
    const now = this.deps.mono()
    this.nextClaimAt = now + this.pollMs
    const ids = [...this.accounts.values()].filter(state => this.held.has(state.sync.accountId) && state.pausedUntil <= now
      && now - state.lastReplyAt >= TIKTOK_EVENT_BOT_DEFAULTS.replyGapSeconds * 1000).map(state => state.sync.accountId)
    if (!ids.length) return
    let raw: Record<string, unknown> | null
    try {
      raw = record(await this.deps.claim(this.deps.runnerId, ids, 1))
    } catch (error) {
      if (this.deps.isRpcMissing(error)) { this.enabled = false; this.nextSyncAt = this.deps.mono() + SYNC_OFF_MS; return }
      this.deps.warn('claim_failed', { message: messageOf(error) })
      return
    }
    if (!raw || raw.ok !== true) return
    if (raw.enabled !== true) { this.enabled = false; this.closeAll(); this.nextSyncAt = this.deps.mono() + SYNC_OFF_MS; return }
    for (const paused of Array.isArray(raw.paused) ? raw.paused as Array<{ accountId: number; until: string }> : []) {
      const state = this.accounts.get(Number(paused.accountId))
      const left = Date.parse(String(paused.until)) - Date.now()
      if (state && left > 0) state.pausedUntil = this.deps.mono() + left
    }
    const jobs = Array.isArray(raw.jobs) ? raw.jobs as TiktokEventBotClaimedJob[] : []
    for (const job of jobs) {
      if (!this.running) {
        this.queueReport(job, { status: 'failed', code: 'app_stopped', errorMessage: 'Bot dừng trước khi trả lời comment này' })
        continue
      }
      await this.handleJob(job)
    }
    // Còn việc thì hỏi tiếp ngay ở nhịp sau (vẫn giữ khoảng nghỉ 30 giây của từng tài khoản).
    if (jobs.length) this.nextClaimAt = this.deps.mono()
  }

  private async handleJob(job: TiktokEventBotClaimedJob): Promise<void> {
    const state = this.accounts.get(job.accountId)
    // Chưa biết tên người dùng (auto_accounts.username trống, tài khoản chưa có comment của chính mình): TikTok tự chuyển /@_/video/<mã> về
    // đúng tài khoản (đo 14/12/2026), chỉ mất bước "đã trả lời chưa" của block.
    const selfUsername = String(job.selfUsername || state?.sync.selfUsername || '').replace(/^@/, '') || '_'
    let result: TiktokEventBotReplyResult
    if (!this.held.has(job.accountId) || !state) {
      result = { status: 'failed', code: 'login_required', errorMessage: 'Tài khoản không còn đăng nhập trên máy chạy bot' }
    } else {
      let text = ''
      try { text = this.deps.render(job.message, job).replace(/\s+/g, ' ').trim() } catch { text = '' }
      if (!text) result = { status: 'failed', code: 'empty_text', errorMessage: 'Nội dung trả lời rỗng sau khi dựng' }
      else {
        result = await this.session(job.accountId).reply({
          videoUrl: `https://www.tiktok.com/@${selfUsername}/video/${job.videoId}`, commentId: job.commentId,
          text: text.slice(0, TIKTOK_EVENT_BOT_LIMITS.messageMaxChars), selfUsername
        }, this.controller.signal)
        state.lastReplyAt = this.deps.mono()
      }
    }
    if (result.status === 'failed' && (result.code === 'challenge' || result.code === 'login_required')) this.closeSession(job.accountId)
    this.queueReport(job, result)
    await this.flushReports()
  }

  private queueReport(job: TiktokEventBotClaimedJob, result: TiktokEventBotReplyResult): void {
    this.pendingReports.push({ jobId: job.jobId, claimToken: job.claimToken, result })
  }
}

function prepareRules(sync: TiktokEventBotSyncAccount): PreparedRule[] {
  const rules = Array.isArray(sync.rules) ? [...sync.rules] : []
  rules.sort((a, b) => (a.position - b.position) || (a.id - b.id))
  const out: PreparedRule[] = []
  for (const rule of rules) {
    // Khuôn lạ (app cũ không hiểu): không chạy quy tắc đó thay vì đoán.
    const conditions = parseStoredKeywordConditions(rule.conditions)
    if (!conditions || conditions.every(condition => condition.keywords.length === 0)) continue
    out.push({ id: rule.id, revision: rule.revision, matcher: new KeywordMatcher({
      conditions, matchWholeWord: rule.matchWholeWord !== false, matchIgnoreAccents: rule.matchIgnoreAccents !== false
    }) })
  }
  return out
}
