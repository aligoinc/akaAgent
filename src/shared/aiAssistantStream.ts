/**
 * Trợ lý aka: lớp điều khiển hộp hội thoại, dùng chung cho mọi app (docs/AKA_ASSISTANT_IOS_PLAN.md, mục 4.1).
 *
 * Không import gì ngoài `aiAssistant.ts` cùng gói, không dùng DOM, React hay React Native; đồng hồ và hẹn giờ được tiêm
 * vào để bài kiểm chạy với thời gian giả. App chỉ cấp một `AiAssistantStreamTransport` (với Web/iOS là
 * `createControlClient().aiAssistant`) và báo lớp này biết app đang ở trước hay ở nền, khách có đang nhìn hộp hội thoại.
 *
 * Luật (giống `apps/web/src/features/assistant/useAssistantStream.ts`, đã kiểm ở Web):
 *  - Mở lần đầu: một lượt đọc 30 mục mới nhất. Kéo lên đầu thì đọc thêm mục cũ.
 *  - Gửi tin: các tin đi nối tiếp, đúng thứ tự; một tin hỏng thì tin sau chờ. Gửi lại dùng đúng `requestId` cũ.
 *  - Chỉ khi còn việc đang làm (hoặc việc đã xong phần chữ mà ảnh đi kèm chưa xong) mới hỏi lại máy chủ: 2 → 3 → 5 giây khi khách đang nhìn hộp hội thoại, 12 giây khi app mở
 *    mà khách ở chỗ khác; app ở nền thì không hỏi; hết việc thì không còn hẹn giờ nào.
 *  - App quay lại trước, hoặc số chưa đọc của chuông tăng: đọc thêm mục mới đúng một lượt (bắt kết quả lượt hẹn lịch).
 *  - Đang nhìn hộp hội thoại và có thêm việc xong: báo máy chủ "đã xem" (thông báo của kết quả đó thành đã đọc).
 * Phần riêng của điện thoại: hạn chờ mỗi lượt gửi, tự gửi lại một lần khi có mạng lại, bộ nhớ lịch dùng chung cho thẻ
 * lịch trong hội thoại / danh sách / màn sửa, và `unseen` cho chấm xanh trên nút giữa.
 *
 * Agent gọi bằng "/" (docs/AKA_ASSISTANT_CAMPAIGN_CREATE.md): danh bạ đọc một lần sau lượt đọc đầu tiên đạt (gõ "/" lúc chưa có
 * thì đọc lại một lần); tin gửi cho agent mang `command` tính lúc gửi đi, cùng luật với hook của Web.
 */
import { EMPTY_AI_ASSISTANT_COMMANDS, aiAssistantOpenAgent, type AiAssistantCommands, type AiAssistantTurnCommand } from './aiAssistantAgents.js'
import {
  AI_ASSISTANT_NOT_READY, AI_ASSISTANT_PAGE_SIZE, aiAssistantErrorMessage, aiAssistantNeedsWatch, aiAssistantPollDelayMs, isAiAssistantActive, mergeAiAssistantItems,
  newAiAssistantRequestId, validateAiAssistantText,
  type AiAssistantAttachmentKind, type AiAssistantItem, type AiAssistantLimits, type AiAssistantReadResult, type AiAssistantStream, type AiAssistantSync,
  type AiAssistantTurnRequest, type AiAssistantTurnResponse, type AiSchedule, type AiScheduleList
} from './aiAssistant.js'

export interface AiAssistantStreamTransport {
  stream(query?: { beforeId?: number; limit?: number }, signal?: AbortSignal): Promise<AiAssistantStream>
  turn(request: AiAssistantTurnRequest, signal?: AbortSignal): Promise<AiAssistantTurnResponse>
  sync(afterId: number, watchIds: number[], signal?: AbortSignal): Promise<AiAssistantSync>
  markRead(uptoId: number): Promise<AiAssistantReadResult>
  rateWork(messageId: number, rating: 1 | -1 | null): Promise<AiAssistantItem>
  schedules(signal?: AbortSignal): Promise<AiScheduleList>
  /** Danh bạ agent gọi bằng "/". App chưa có lời gọi này thì không có danh sách lệnh. */
  commands?(signal?: AbortSignal): Promise<AiAssistantCommands>
  /** Khách thôi làm việc với agent: đóng phiên trên máy chủ, trả lượt cuối của phiên đã cập nhật. */
  closeAgentSession?(threadId: number): Promise<{ closed: boolean; item: AiAssistantItem | null }>
}

export interface AiAssistantStreamDeps {
  transport: AiAssistantStreamTransport
  now?(): number
  setTimer?(callback: () => void, delayMs: number): unknown
  clearTimer?(handle: unknown): void
  newRequestId?(): string
  /** Hạn chờ một lượt gửi phía app; máy chủ tự giới hạn 30 giây cả lượt. */
  turnTimeoutMs?: number
  /** Máy chủ vừa đánh dấu đã đọc thông báo của kết quả đang hiện: số mới cho chuông. */
  onUnreadCount?(count: number): void
}

/** Một tệp đi kèm tin đang gửi: đủ để vẽ tin trong lúc chờ máy chủ. `previewUrl` là ảnh xem trước trong máy (nếu có). */
export interface AiAssistantOutgoingAttachment {
  id: number
  kind: AiAssistantAttachmentKind
  name: string
  sizeBytes: number
  previewUrl: string | null
}

/**
 * Tin gửi cho một agent gọi bằng "/". `new`: mở phiên mới với agent đó. `continue`: trao đổi tiếp phiên đang mở của agent đó
 * (lúc gửi đi phiên không còn mở thì gửi như tin thường, máy chủ tự xét).
 */
export interface AiAssistantOutgoingAgent { code: string; name: string; mode: 'new' | 'continue' }

/** Tin khách vừa gửi, chưa có lời đáp của lớp điều phối. */
export interface AiAssistantOutgoing {
  requestId: string
  /** Rỗng khi tin chỉ có tệp. */
  text: string
  attachments: AiAssistantOutgoingAttachment[]
  state: 'queued' | 'sending' | 'failed'
  error: string | null
  errorCode: string | null
  /** Đã tự gửi lại một lần khi có mạng lại. */
  autoRetried: boolean
  agent?: AiAssistantOutgoingAgent
}

export type AiAssistantLoadStatus = 'idle' | 'loading' | 'ready' | 'error' | 'unavailable'

export interface AiAssistantStreamState {
  status: AiAssistantLoadStatus
  error: string | null
  items: AiAssistantItem[]
  hasMore: boolean
  loadingOlder: boolean
  outgoing: AiAssistantOutgoing[]
  limits: AiAssistantLimits | null
  /** Giờ máy chủ trừ giờ máy, để "hôm nay" và thời gian chờ không lệch theo đồng hồ của máy. */
  serverOffsetMs: number
  /** Mốc "đã xem" máy chủ đang giữ. */
  readUpto: number
  /** Số việc đã xong mà khách chưa thấy (chấm xanh trên nút giữa). */
  unseen: number
  /** Việc vừa xong gần nhất (đổi `seq` mỗi lần), để màn báo "Có câu trả lời mới" và đọc to cho VoiceOver. */
  lastArrival: { id: number; seq: number } | null
  schedules: AiScheduleList | null
  schedulesStatus: AiAssistantLoadStatus
  schedulesError: string | null
  /** Tăng mỗi khi lớp điều phối vừa ghi hay sửa lịch. */
  schedulesRevision: number
  /** Danh bạ agent gọi bằng "/"; `enabled: false` khi chưa đọc được hoặc tài khoản chưa có agent nào. */
  commands: AiAssistantCommands
}

export const EMPTY_AI_ASSISTANT_STREAM_STATE: AiAssistantStreamState = {
  status: 'idle', error: null, items: [], hasMore: false, loadingOlder: false, outgoing: [], limits: null, serverOffsetMs: 0, readUpto: 0,
  unseen: 0, lastArrival: null, schedules: null, schedulesStatus: 'idle', schedulesError: null, schedulesRevision: 0, commands: EMPTY_AI_ASSISTANT_COMMANDS
}

/** Mã lỗi của một lời gọi hỏng (`ApiError` của control-api, lỗi mạng của fetch). */
export function aiAssistantErrorCode(error: unknown): string | null {
  if (error && typeof error === 'object') {
    const record = error as { code?: unknown; status?: unknown; name?: unknown }
    if (typeof record.code === 'string' && record.code) return record.code
    if (record.status === 0) return 'network_error'
    if (record.name === 'TypeError' || record.name === 'AbortError') return 'network_error'
  }
  return null
}

const UNAVAILABLE_CODES = new Set([AI_ASSISTANT_NOT_READY, 'ai_assistant_disabled', 'ai_assistant_access_denied'])
const AUTO_RETRY_CODES = new Set(['network_error', 'request_timeout'])
/** Máy chủ chưa có các đường của Trợ lý aka (API cũ chưa deploy) thì coi như chưa sẵn sàng. */
const isUnavailable = (error: unknown, code: string | null) =>
  (code !== null && UNAVAILABLE_CODES.has(code)) || (!!error && typeof error === 'object' && (error as { status?: unknown }).status === 404)

/** Mốc "đã xem" của các mục đang hiện: mục đã xong mới nhất, kèm danh sách việc đã xong trong trang cuối. */
export function aiAssistantReadMark(items: readonly AiAssistantItem[]): { upto: number; key: string } {
  let upto = 0
  const settledWork: number[] = []
  for (const item of items.slice(-AI_ASSISTANT_PAGE_SIZE)) {
    if (isAiAssistantActive(item.status)) continue
    upto = Math.max(upto, item.id)
    if (item.kind === 'work') settledWork.push(item.id)
  }
  return { upto, key: upto ? `${upto}:${settledWork.join(',')}` : '' }
}

/** Việc đã có kết quả (xong hoặc lỗi) và thông báo (akaAgent V624) mà khách chưa thấy. Việc khách tự dừng không tính. */
export function aiAssistantUnseenCount(items: readonly AiAssistantItem[], readUpto: number): number {
  return items.filter(item => item.id > readUpto
    && (item.kind === 'notice' || (item.kind === 'work' && (item.status === 'hoàn thành' || item.status === 'lỗi')))).length
}

/** Các việc còn đang làm phần chữ (tối đa 10 việc mới nhất): số hiện trên nhãn "đang làm". */
export function aiAssistantActiveWorkIds(items: readonly AiAssistantItem[]): number[] {
  return items.filter(item => item.kind === 'work' && isAiAssistantActive(item.status)).map(item => item.id).slice(-10)
}

/**
 * Các việc còn phải hỏi lại máy chủ (tối đa 10 việc mới nhất): việc đang làm, hoặc việc đã xong phần chữ mà ảnh đi kèm chưa
 * xong. Đây là thứ duy nhất làm lớp này hỏi lại máy chủ, cùng luật với hook của Web.
 */
export function aiAssistantWatchIds(items: readonly AiAssistantItem[]): number[] {
  return items.filter(aiAssistantNeedsWatch).map(item => item.id).slice(-10)
}

function upsertSchedule(list: AiScheduleList | null, schedule: AiSchedule): AiScheduleList | null {
  if (!list) return list
  const items = schedule.isDeleted
    ? list.items.filter(item => item.id !== schedule.id)
    : list.items.some(item => item.id === schedule.id) ? list.items.map(item => item.id === schedule.id ? schedule : item) : [schedule, ...list.items]
  return { ...list, items, activeCount: items.filter(item => !item.isPaused).length }
}

export class AiAssistantStreamController {
  private state: AiAssistantStreamState = EMPTY_AI_ASSISTANT_STREAM_STATE
  private readonly listeners = new Set<() => void>()
  private readonly now: () => number
  private readonly setTimer: (callback: () => void, delayMs: number) => unknown
  private readonly clearTimer: (handle: unknown) => void
  private readonly newRequestId: () => string
  private readonly turnTimeoutMs: number
  private disposed = false
  private foreground = true
  private chatVisible = false
  private pumping = false
  private pollTimer: unknown = null
  private syncing: AbortController | null = null
  private syncAgain = false
  private loading: Promise<void> | null = null
  private schedulesLoading: Promise<void> | null = null
  private lastReadSent = ''
  private unreadCount: number | null = null
  private arrivalSeq = 0
  private commandsLoading = false
  private commandsLoaded = false

  constructor(private readonly deps: AiAssistantStreamDeps) {
    this.now = deps.now ?? (() => Date.now())
    this.setTimer = deps.setTimer ?? ((callback, delayMs) => setTimeout(callback, delayMs))
    this.clearTimer = deps.clearTimer ?? (handle => clearTimeout(handle as ReturnType<typeof setTimeout>))
    this.newRequestId = deps.newRequestId ?? newAiAssistantRequestId
    this.turnTimeoutMs = deps.turnTimeoutMs ?? 40_000
  }

  getState = (): AiAssistantStreamState => this.state
  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => { this.listeners.delete(listener) }
  }

  /** Mở hộp hội thoại: lần đầu thì đọc 30 mục mới nhất; các lần sau không làm gì. */
  open(): Promise<void> {
    if (this.state.status === 'idle') return this.reload()
    return this.loading ?? Promise.resolve()
  }

  /** Đọc lại 30 mục mới nhất (nút Thử lại, kéo xuống làm mới). */
  reload(): Promise<void> {
    if (this.disposed) return Promise.resolve()
    if (this.loading) return this.loading
    this.patch({ status: this.state.items.length ? this.state.status : 'loading', error: null })
    const run = (async () => {
      try {
        const stream = await this.deps.transport.stream({ limit: AI_ASSISTANT_PAGE_SIZE })
        if (this.disposed) return
        const items = mergeAiAssistantItems(this.state.items, stream.items)
        const readUpto = Math.max(this.state.readUpto, stream.lastReadMessageId)
        // Máy chủ đã ghi mốc này và chuông không còn gì chưa đọc: không cần báo "đã xem" lần nữa.
        const mark = aiAssistantReadMark(items)
        if (mark.key && stream.lastReadMessageId >= mark.upto && !((this.unreadCount ?? 0) > 0)) this.lastReadSent = mark.key
        this.patch({
          status: 'ready', error: null, items, hasMore: stream.hasMore, limits: stream.limits, readUpto,
          serverOffsetMs: this.offsetOf(stream.serverTime), unseen: aiAssistantUnseenCount(items, readUpto)
        })
        this.afterItemsChanged()
        this.loadCommands()
      } catch (error) {
        if (this.disposed) return
        const code = aiAssistantErrorCode(error)
        if (isUnavailable(error, code)) {
          this.patch({ status: 'unavailable', error: aiAssistantErrorMessage(code ?? AI_ASSISTANT_NOT_READY) })
          this.stopPolling()
        } else this.patch({ status: this.state.items.length ? 'ready' : 'error', error: aiAssistantErrorMessage(code) })
      } finally {
        this.loading = null
      }
    })()
    this.loading = run
    return run
  }

  /** App ở trước hay ở nền; khách có đang nhìn hộp hội thoại không (tab Trợ lý aka + thẻ Trò chuyện + app ở trước). */
  setPresence(presence: { foreground: boolean; chatVisible: boolean }): void {
    const returned = presence.foreground && !this.foreground
    this.foreground = presence.foreground
    this.chatVisible = presence.foreground && presence.chatVisible
    if (!this.foreground) { this.stopPolling(); return }
    if (returned && this.state.status === 'ready') { void this.runSync(); return }
    this.schedulePoll()
    this.maybeMarkRead()
  }

  /**
   * Gửi một tin, có thể kèm các tệp đã tải xong và agent khách đang làm việc cùng. Trả câu báo khi tin không hợp lệ (rỗng,
   * quá dài), hoặc null khi đã xếp hàng. Tin chỉ có tệp thì `text` được để trống.
   */
  send(text: string, attachments: readonly AiAssistantOutgoingAttachment[] = [], agent?: AiAssistantOutgoingAgent | null): string | null {
    const problem = attachments.length && !text.trim() ? null : validateAiAssistantText(text)
    if (problem) return problem
    if (this.state.status === 'unavailable') return this.state.error ?? aiAssistantErrorMessage(AI_ASSISTANT_NOT_READY)
    const entry: AiAssistantOutgoing = { requestId: this.newRequestId(), text: text.trim(), attachments: [...attachments], state: 'queued', error: null, errorCode: null, autoRetried: false,
      ...(agent ? { agent: { code: agent.code, name: agent.name, mode: agent.mode } } : {}) }
    this.patch({ outgoing: [...this.state.outgoing, entry] })
    void this.pump()
    return null
  }

  /**
   * Đọc danh bạ agent gọi bằng "/" (một lần cho mỗi phiên; lần trước lỗi thì gọi lại được, ví dụ khi khách gõ "/").
   * Không hẹn giờ, không đọc lại khi app quay lại trước: danh bạ hiếm khi đổi.
   */
  loadCommands(): void {
    const load = this.deps.transport.commands
    if (this.disposed || this.commandsLoaded || this.commandsLoading || !load) return
    this.commandsLoading = true
    // Bọc trong Promise để lỗi ném ngay cũng chỉ là "chưa có danh bạ".
    void Promise.resolve().then(() => load.call(this.deps.transport)).then(commands => {
      this.commandsLoaded = true
      if (!this.disposed) this.patch({ commands })
    }, () => undefined).finally(() => { this.commandsLoading = false })
  }

  /**
   * Khách thôi làm việc với agent (bấm × ở ô soạn): đóng phiên trên máy chủ và cập nhật lượt cuối của phiên. Trả câu báo khi
   * không đóng được, null khi xong.
   */
  async leaveAgent(threadId: number): Promise<string | null> {
    const close = this.deps.transport.closeAgentSession
    if (!close) return aiAssistantErrorMessage(null)
    try {
      const result = await close.call(this.deps.transport, threadId)
      if (!this.disposed && result.item) this.patch({ items: mergeAiAssistantItems(this.state.items, [result.item]) })
      return null
    } catch (error) {
      return aiAssistantErrorMessage(aiAssistantErrorCode(error))
    }
  }

  /** "Gửi lại": đúng `requestId` cũ, để máy chủ không tạo lượt thứ hai. */
  retry(requestId: string): void {
    this.patch({ outgoing: this.state.outgoing.map(entry => entry.requestId === requestId ? { ...entry, state: 'queued' as const, error: null, errorCode: null } : entry) })
    void this.pump()
  }

  /** "Bỏ tin này". */
  discard(requestId: string): void {
    this.patch({ outgoing: this.state.outgoing.filter(entry => entry.requestId !== requestId) })
    void this.pump()
  }

  /** Có mạng lại: tin hỏng vì mất mạng hoặc quá hạn chờ được tự gửi lại đúng một lần. */
  networkRestored(): void {
    let changed = false
    const outgoing = this.state.outgoing.map(entry => {
      if (entry.state !== 'failed' || entry.autoRetried || !entry.errorCode || !AUTO_RETRY_CODES.has(entry.errorCode)) return entry
      changed = true
      return { ...entry, state: 'queued' as const, error: null, errorCode: null, autoRetried: true }
    })
    if (changed) { this.patch({ outgoing }); void this.pump() }
    if (this.state.status === 'error') void this.reload()
  }

  /** Kéo lên đầu hộp hội thoại: đọc thêm 30 mục cũ hơn. */
  async loadOlder(): Promise<boolean> {
    const first = this.state.items[0]
    if (!first || !this.state.hasMore || this.state.loadingOlder || this.disposed) return false
    this.patch({ loadingOlder: true })
    try {
      const stream = await this.deps.transport.stream({ beforeId: first.id, limit: AI_ASSISTANT_PAGE_SIZE })
      if (this.disposed) return false
      const items = mergeAiAssistantItems(this.state.items, stream.items)
      this.patch({ loadingOlder: false, items, hasMore: stream.hasMore, unseen: aiAssistantUnseenCount(items, this.state.readUpto) })
      return true
    } catch {
      if (!this.disposed) this.patch({ loadingOlder: false })
      return false
    }
  }

  /**
   * Tìm một mục để mở từ thông báo: theo mã tin, hoặc mục mới nhất của một lịch. Chưa có trong các mục đã tải thì đọc thêm
   * trang cũ, tối đa `maxPages` trang. Trả mã mục tìm được, hoặc null.
   */
  async findItem(target: { itemId: number } | { scheduleId: number }, maxPages = 5): Promise<number | null> {
    await this.open()
    const match = () => {
      const items = this.state.items
      if ('itemId' in target) return items.some(item => item.id === target.itemId) ? target.itemId : null
      for (let index = items.length - 1; index >= 0; index -= 1) if (items[index]!.scheduleId === target.scheduleId) return items[index]!.id
      return null
    }
    let found = match()
    for (let page = 0; found === null && page < maxPages && this.state.hasMore; page += 1) {
      if (!(await this.loadOlder())) break
      found = match()
    }
    return found
  }

  /** Số chưa đọc của chuông (từ /me). Tăng lên khi không còn việc đang theo dõi: đọc thêm mục mới một lượt. */
  unreadCountChanged(count: number | null | undefined): void {
    const previous = this.unreadCount
    this.unreadCount = typeof count === 'number' ? count : null
    if (previous === null || this.unreadCount === null || this.unreadCount <= previous) return
    if (this.state.status !== 'ready' || !this.foreground || aiAssistantWatchIds(this.state.items).length) return
    void this.runSync()
  }

  /** Có kết quả mới ngoài lượt theo dõi (thông báo đẩy tới khi app đang mở): đọc thêm mục mới một lượt. */
  refreshNewItems(): void {
    if (this.state.status === 'ready' && this.foreground) void this.runSync()
  }

  async rate(messageId: number, rating: 1 | -1 | null): Promise<void> {
    try {
      const item = await this.deps.transport.rateWork(messageId, rating)
      if (!this.disposed) this.patch({ items: mergeAiAssistantItems(this.state.items, [item]) })
    } catch { /* Đánh giá là phụ; không báo lỗi. */ }
  }

  /** Một lịch vừa đổi (Tạm dừng, Hoàn tác, Sửa…): cập nhật thẻ lịch trong mọi lượt có thẻ đó và danh sách lịch. */
  applySchedule(schedule: AiSchedule): void {
    this.patch({
      schedules: upsertSchedule(this.state.schedules, schedule),
      items: this.state.items.map(item => item.result?.schedules.some(entry => entry.id === schedule.id)
        ? { ...item, result: { ...item.result, schedules: item.result.schedules.map(entry => entry.id === schedule.id ? schedule : entry) } } : item)
    })
  }

  /** Một việc vừa được tạo ở chỗ khác (Chạy ngay ở Hẹn lịch aka): đưa vào hộp để nhịp theo dõi bắt đầu. */
  addItem(item: AiAssistantItem): void {
    this.patch({ items: mergeAiAssistantItems(this.state.items, [item]) })
    this.afterItemsChanged()
  }

  /** Đọc danh sách lịch (mở thẻ Hẹn lịch aka, kéo xuống làm mới, sau mỗi thao tác). */
  loadSchedules(): Promise<void> {
    if (this.disposed) return Promise.resolve()
    if (this.schedulesLoading) return this.schedulesLoading
    this.patch({ schedulesStatus: this.state.schedules ? this.state.schedulesStatus : 'loading', schedulesError: null })
    const run = (async () => {
      try {
        const list = await this.deps.transport.schedules()
        if (!this.disposed) this.patch({ schedules: list, schedulesStatus: 'ready', schedulesError: null })
      } catch (error) {
        if (this.disposed) return
        const code = aiAssistantErrorCode(error)
        this.patch(isUnavailable(error, code)
          ? { schedulesStatus: 'unavailable', schedulesError: aiAssistantErrorMessage(code ?? AI_ASSISTANT_NOT_READY) }
          : { schedulesStatus: this.state.schedules ? 'ready' : 'error', schedulesError: aiAssistantErrorMessage(code) })
      } finally {
        this.schedulesLoading = null
      }
    })()
    this.schedulesLoading = run
    return run
  }

  dispose(): void {
    this.disposed = true
    this.stopPolling()
    this.listeners.clear()
  }

  // -------------------------------------------------------------------------------------------------------------------

  private offsetOf(serverTime: string): number {
    const at = Date.parse(serverTime)
    return Number.isNaN(at) ? this.state.serverOffsetMs : at - this.now()
  }

  private patch(change: Partial<AiAssistantStreamState>): void {
    this.state = { ...this.state, ...change }
    for (const listener of [...this.listeners]) listener()
  }

  private afterItemsChanged(): void {
    this.schedulePoll()
    this.maybeMarkRead()
  }

  private async pump(): Promise<void> {
    if (this.pumping) return
    this.pumping = true
    try {
      for (;;) {
        if (this.disposed) break
        // Một tin hỏng thì các tin sau chờ, để thứ tự không đảo.
        if (this.state.outgoing.some(entry => entry.state === 'failed')) break
        const next = this.state.outgoing.find(entry => entry.state === 'queued')
        if (!next) break
        this.patch({ outgoing: this.state.outgoing.map(entry => entry.requestId === next.requestId ? { ...entry, state: 'sending' as const, error: null, errorCode: null } : entry) })
        const controller = new AbortController()
        let timedOut = false
        const timer = this.setTimer(() => { timedOut = true; controller.abort() }, this.turnTimeoutMs)
        try {
          // Tính lúc gửi đi: tin "tiếp tục" xếp sau tin vừa mở phiên với agent thì dùng phiên vừa mở đó.
          let command: AiAssistantTurnCommand | undefined
          if (next.agent?.mode === 'new') command = { agent: next.agent.code }
          else if (next.agent) {
            const open = aiAssistantOpenAgent(this.state.items)
            if (open && open.code === next.agent.code) command = { agent: open.code, threadId: open.threadId }
          }
          const result = await this.deps.transport.turn({ requestId: next.requestId, text: next.text,
            ...(next.attachments.length ? { attachmentIds: next.attachments.map(item => item.id) } : {}), ...(command ? { command } : {}) }, controller.signal)
          this.clearTimer(timer)
          if (this.disposed) break
          let schedules = this.state.schedules
          for (const schedule of result.schedules) schedules = upsertSchedule(schedules, schedule)
          const items = mergeAiAssistantItems(this.state.items, result.items)
          this.patch({
            limits: result.limits, items, schedules, unseen: aiAssistantUnseenCount(items, this.state.readUpto),
            outgoing: this.state.outgoing.filter(entry => entry.requestId !== next.requestId),
            schedulesRevision: this.state.schedulesRevision + (result.schedules.length ? 1 : 0),
            status: this.state.status === 'error' || this.state.status === 'idle' ? 'ready' : this.state.status
          })
          this.afterItemsChanged()
        } catch (error) {
          this.clearTimer(timer)
          if (this.disposed) break
          const code = timedOut ? 'request_timeout' : aiAssistantErrorCode(error)
          if (isUnavailable(error, code)) this.patch({ status: 'unavailable', error: aiAssistantErrorMessage(code ?? AI_ASSISTANT_NOT_READY) })
          this.patch({ outgoing: this.state.outgoing.map(entry => entry.requestId === next.requestId ? { ...entry, state: 'failed' as const, error: aiAssistantErrorMessage(code), errorCode: code } : entry) })
          break
        }
      }
    } finally {
      this.pumping = false
    }
  }

  private stopPolling(): void {
    if (this.pollTimer !== null) { this.clearTimer(this.pollTimer); this.pollTimer = null }
    this.syncing?.abort()
  }

  /** Hẹn lượt hỏi lại kế tiếp nếu còn việc đang làm hoặc ảnh đang chờ; không còn thì bỏ hẹn giờ. */
  private schedulePoll(): void {
    if (this.pollTimer !== null) { this.clearTimer(this.pollTimer); this.pollTimer = null }
    if (this.disposed || !this.foreground || this.state.status !== 'ready' || this.syncing) return
    const active = new Set(aiAssistantWatchIds(this.state.items))
    if (!active.size) return
    const askedTimes = this.state.items.filter(item => active.has(item.id)).map(item => Date.parse(item.askedAt)).filter(at => !Number.isNaN(at))
    const oldest = askedTimes.length ? Math.min(...askedTimes) : this.now()
    const elapsed = Math.max(0, this.now() + this.state.serverOffsetMs - oldest)
    this.pollTimer = this.setTimer(() => { this.pollTimer = null; void this.runSync() }, aiAssistantPollDelayMs(elapsed, this.chatVisible))
  }

  /** Một lượt đọc mục mới + trạng thái các việc đang làm. Gọi chồng thì gộp thành một lượt nữa sau lượt đang chạy. */
  private async runSync(): Promise<void> {
    if (this.disposed || !this.foreground) return
    if (this.syncing) { this.syncAgain = true; return }
    if (this.pollTimer !== null) { this.clearTimer(this.pollTimer); this.pollTimer = null }
    const controller = new AbortController()
    this.syncing = controller
    const before = new Map(this.state.items.map(item => [item.id, item.status]))
    try {
      const items = this.state.items
      const afterId = items.length ? items[items.length - 1]!.id : 0
      const result = await this.deps.transport.sync(afterId, aiAssistantWatchIds(items), controller.signal)
      if (this.disposed || controller.signal.aborted) return
      const merged = mergeAiAssistantItems(this.state.items, [...result.watched, ...result.items])
      // Việc vừa có kết quả: việc đang theo dõi vừa xong, hoặc việc mới đã xong (lượt hẹn lịch xong lúc không theo dõi).
      let arrived = 0
      for (const item of merged) {
        // Thông báo mới tới (akaAgent V624) cũng là "có tin mới", như việc vừa xong.
        if (item.kind === 'notice') { if (!before.has(item.id) && item.id > afterId) arrived = Math.max(arrived, item.id); continue }
        if (item.kind !== 'work' || isAiAssistantActive(item.status) || item.status === 'đã hủy') continue
        const previous = before.get(item.id)
        if (previous === undefined ? item.id > afterId : isAiAssistantActive(previous)) arrived = Math.max(arrived, item.id)
      }
      this.patch({
        items: merged, serverOffsetMs: this.offsetOf(result.serverTime), unseen: aiAssistantUnseenCount(merged, this.state.readUpto),
        ...(arrived ? { lastArrival: { id: arrived, seq: ++this.arrivalSeq } } : {})
      })
    } catch { /* Lượt này lỗi thì lượt sau thử lại; không báo lỗi giữa lúc chờ. */ } finally {
      if (this.syncing === controller) this.syncing = null
    }
    if (this.disposed) return
    if (this.syncAgain) { this.syncAgain = false; void this.runSync(); return }
    this.afterItemsChanged()
  }

  /** Khách đang nhìn hộp hội thoại: báo máy chủ đã thấy tới đâu, mỗi khi có thêm việc xong (kể cả khi mốc không đổi). */
  private maybeMarkRead(): void {
    if (this.disposed || !this.chatVisible || this.state.status !== 'ready') return
    const mark = aiAssistantReadMark(this.state.items)
    if (!mark.key || mark.key === this.lastReadSent) {
      if (this.state.unseen && mark.upto >= this.state.readUpto) this.patch({ unseen: 0 })
      return
    }
    this.lastReadSent = mark.key
    // Khách đang nhìn: chấm xanh tắt ngay, không chờ máy chủ.
    const readUpto = Math.max(this.state.readUpto, mark.upto)
    this.patch({ readUpto, unseen: aiAssistantUnseenCount(this.state.items, readUpto) })
    void this.deps.transport.markRead(mark.upto).then(result => {
      if (this.disposed) return
      if (result.notificationUnreadCount !== null) this.deps.onUnreadCount?.(result.notificationUnreadCount)
    }, () => { this.lastReadSent = '' /* Không báo được thì lần sau báo lại. */ })
  }
}
