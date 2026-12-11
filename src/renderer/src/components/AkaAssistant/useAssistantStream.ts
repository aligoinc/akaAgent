import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  AI_ASSISTANT_NOT_READY, AI_ASSISTANT_PAGE_SIZE, ApiError, EMPTY_AI_ASSISTANT_COMMANDS, aiAssistantErrorMessage, aiAssistantNeedsWatch, aiAssistantOpenAgent, aiAssistantPollDelayMs,
  isAiAssistantActive, mergeAiAssistantItems, newAiAssistantRequestId, validateAiAssistantText,
  type AiAssistantCommands, type AiAssistantItem, type AiAssistantLimits, type AiAssistantOutgoingAttachment, type AiAssistantTurnCommand, type AiSchedule
} from './contract'
import { controlApi } from './assistantApi'

/** Tin khách vừa gửi, chưa có lời đáp của lớp điều phối. Giữ `requestId` để gửi lại không tạo lượt thứ hai. */
export interface AssistantOutgoing {
  requestId: string
  /** Rỗng khi tin chỉ có tệp. */
  text: string
  /** Ảnh và tệp gửi kèm (đã tải lên kho trước khi bấm Gửi). */
  attachments: AiAssistantOutgoingAttachment[]
  state: 'queued' | 'sending' | 'failed'
  error: string | null
  /**
   * Tin gửi cho một agent gọi bằng dấu "/" (docs/AKA_ASSISTANT_CAMPAIGN_CREATE.md). `new`: mở phiên mới với agent đó.
   * `continue`: trao đổi tiếp phiên đang mở; mã phiên lấy lúc gửi đi (tin trước có thể vừa mở phiên), phiên đã đóng thì tin đi
   * như một tin thường của Trợ lý aka.
   */
  agent?: AssistantOutgoingAgent
}
export interface AssistantOutgoingAgent { code: string; name: string; mode: 'new' | 'continue' }

export interface AssistantStreamState {
  status: 'loading' | 'ready' | 'error' | 'unavailable'
  error: string | null
  items: AiAssistantItem[]
  hasMore: boolean
  loadingOlder: boolean
  outgoing: AssistantOutgoing[]
  limits: AiAssistantLimits | null
  /** Giờ máy chủ trừ giờ máy khách, để "hôm nay" và thời gian chờ không lệch theo đồng hồ máy khách. */
  serverOffsetMs: number
  /** Tăng mỗi khi lớp điều phối vừa ghi hay sửa lịch, để thẻ Hẹn lịch aka đọc lại danh sách. */
  schedulesRevision: number
}

const errorCode = (error: unknown) => error instanceof ApiError ? error.code ?? (error.status === 0 ? 'network_error' : null) : null
const errorText = (error: unknown) => {
  const code = errorCode(error)
  if (code) return aiAssistantErrorMessage(code)
  return error instanceof TypeError ? aiAssistantErrorMessage('network_error') : aiAssistantErrorMessage(null)
}

/**
 * Mốc "đã xem" của các mục đang hiện: mục đã xong mới nhất, kèm danh sách việc đã xong trong trang cuối. Khóa đổi khi có thêm
 * mục xong hoặc một việc cũ vừa xong (mốc không đổi). "Xong" ở đây là xong phần chữ: ảnh còn đang tạo không làm chậm lượt báo
 * "đã xem", và ảnh tới sau không đổi khóa nên không báo lần hai.
 */
function readMarkOf(items: readonly AiAssistantItem[]): { upto: number; key: string } {
  let upto = 0
  const settledWork: number[] = []
  for (const item of items.slice(-AI_ASSISTANT_PAGE_SIZE)) {
    if (isAiAssistantActive(item.status)) continue
    upto = Math.max(upto, item.id)
    if (item.kind === 'work') settledWork.push(item.id)
  }
  return { upto, key: upto ? `${upto}:${settledWork.join(',')}` : '' }
}

export interface AssistantStreamOptions {
  /** Số thông báo chưa đọc trên chuông (từ /me). Tăng lên khi hộp hội thoại đang hiện thì đọc thêm mục mới một lượt. */
  unreadCount?: number | null
  /** Máy chủ vừa đánh dấu đã đọc thông báo của kết quả đang hiện: cập nhật số trên chuông. */
  onUnreadCount?(count: number): void
}

/**
 * Hộp hội thoại duy nhất của Trợ lý aka.
 *  - Mở trang: một lượt đọc 30 mục mới nhất. Cuộn lên thì đọc thêm mục cũ.
 *  - Gửi tin: các tin đi nối tiếp, đúng thứ tự; mỗi tin là một request được lớp điều phối trả lời ngay.
 *  - Chỉ khi còn việc đang làm, hoặc việc đã xong phần chữ mà ảnh đi kèm chưa xong, mới hỏi lại máy chủ theo nhịp 2 → 3 → 5 giây
 *    (tab ẩn 12 giây), cùng một timer; hết việc và hết ảnh chờ thì dừng hẳn.
 *  - Kết quả đến lúc không còn việc nào đang theo dõi (lượt hẹn lịch, hoặc việc xong sau khi tải lại trang): chuông của app
 *    tăng số chưa đọc theo nhịp /me sẵn có; thấy số tăng thì đọc thêm mục mới đúng một lượt.
 * Không có vòng hỏi lại nào khác.
 */
export function useAssistantStream(scope: string, visible: boolean, options: AssistantStreamOptions = {}) {
  const [state, setState] = useState<AssistantStreamState>({
    status: 'loading', error: null, items: [], hasMore: false, loadingOlder: false, outgoing: [], limits: null, serverOffsetMs: 0, schedulesRevision: 0
  })
  const stateRef = useRef(state)
  stateRef.current = state
  const scopeRef = useRef(scope)
  scopeRef.current = scope
  // Desktop: cửa sổ luôn "visible" (tắt backgroundThrottling) nên nhịp hỏi lại theo việc khung có đang mở hay không.
  const visibleRef = useRef(visible)
  visibleRef.current = visible
  const pumping = useRef(false)
  const lastReadSent = useRef('')
  const unreadCount = options.unreadCount ?? null
  const unreadRef = useRef(unreadCount)
  unreadRef.current = unreadCount
  const onUnreadCount = useRef(options.onUnreadCount)
  onUnreadCount.current = options.onUnreadCount
  const alive = useCallback((expected: string) => scopeRef.current === expected, [])

  const load = useCallback(() => {
    const expected = scopeRef.current
    setState(current => ({ ...current, status: current.items.length ? current.status : 'loading', error: null }))
    void controlApi.aiAssistant.stream({ limit: AI_ASSISTANT_PAGE_SIZE }).then(stream => {
      if (!alive(expected)) return
      // Máy chủ đã ghi nhận mốc này và chuông không còn gì chưa đọc: lượt mở trang không cần báo "đã xem" lần nữa.
      const mark = readMarkOf(mergeAiAssistantItems(stateRef.current.items, stream.items))
      if (mark.key && stream.lastReadMessageId >= mark.upto && !((unreadRef.current ?? 0) > 0)) lastReadSent.current = mark.key
      setState(current => ({
        ...current, status: 'ready', error: null, items: mergeAiAssistantItems(current.items, stream.items), hasMore: stream.hasMore, limits: stream.limits,
        serverOffsetMs: Date.parse(stream.serverTime) - Date.now()
      }))
    }, error => {
      if (!alive(expected)) return
      const code = errorCode(error)
      setState(current => code === AI_ASSISTANT_NOT_READY || code === 'ai_assistant_disabled' || code === 'ai_assistant_access_denied'
        ? { ...current, status: 'unavailable', error: aiAssistantErrorMessage(code) }
        : { ...current, status: current.items.length ? 'ready' : 'error', error: errorText(error) })
    })
  }, [alive])

  // Đổi nhân viên (đăng nhập tài khoản khác) thì bỏ mọi thứ đang có rồi đọc lại.
  useEffect(() => {
    lastReadSent.current = ''
    setState({ status: 'loading', error: null, items: [], hasMore: false, loadingOlder: false, outgoing: [], limits: null, serverOffsetMs: 0, schedulesRevision: 0 })
    if (!scope) return
    let cancelled = false
    // Microtask: StrictMode gắn rồi gỡ ngay lần đầu, không sinh hai request.
    queueMicrotask(() => { if (!cancelled) load() })
    return () => { cancelled = true }
  }, [scope, load])

  const pump = useCallback(async () => {
    if (pumping.current) return
    pumping.current = true
    const expected = scopeRef.current
    try {
      for (;;) {
        const next = stateRef.current.outgoing.find(entry => entry.state === 'queued')
        if (!next || !alive(expected)) break
        // Một tin hỏng thì các tin sau chờ, để thứ tự không đảo.
        if (stateRef.current.outgoing.some(entry => entry.state === 'failed')) break
        setState(current => ({ ...current, outgoing: current.outgoing.map(entry => entry.requestId === next.requestId ? { ...entry, state: 'sending', error: null } : entry) }))
        try {
          let command: AiAssistantTurnCommand | undefined
          if (next.agent?.mode === 'new') command = { agent: next.agent.code }
          else if (next.agent) {
            const open = aiAssistantOpenAgent(stateRef.current.items)
            if (open && open.code === next.agent.code) command = { agent: open.code, threadId: open.threadId }
          }
          const result = await controlApi.aiAssistant.turn({ requestId: next.requestId, text: next.text,
            ...(next.attachments.length ? { attachmentIds: next.attachments.map(item => item.id) } : {}), ...(command ? { command } : {}) })
          if (!alive(expected)) break
          setState(current => ({
            ...current, limits: result.limits, items: mergeAiAssistantItems(current.items, result.items),
            // Tin vừa mở phiên với agent: các tin đang chờ sau nó trao đổi tiếp phiên đó, không mở phiên mới lần nữa.
            outgoing: current.outgoing.filter(entry => entry.requestId !== next.requestId),
            schedulesRevision: current.schedulesRevision + (result.schedules.length ? 1 : 0)
          }))
        } catch (error) {
          if (!alive(expected)) break
          setState(current => ({ ...current, outgoing: current.outgoing.map(entry => entry.requestId === next.requestId ? { ...entry, state: 'failed', error: errorText(error) } : entry) }))
          break
        }
        // Cho React ghi state trước khi đọc tin kế tiếp.
        await Promise.resolve()
      }
    } finally {
      pumping.current = false
    }
  }, [alive])

  const send = useCallback((text: string, attachments: readonly AiAssistantOutgoingAttachment[] = [], agent?: AssistantOutgoingAgent | null): string | null => {
    // Tin chỉ có tệp thì chữ được để trống.
    const problem = attachments.length && !text.trim() ? null : validateAiAssistantText(text)
    if (problem) return problem
    const entry: AssistantOutgoing = { requestId: newAiAssistantRequestId(), text: text.trim(), attachments: [...attachments], state: 'queued', error: null,
      ...(agent ? { agent } : {}) }
    stateRef.current = { ...stateRef.current, outgoing: [...stateRef.current.outgoing, entry] }
    setState(current => ({ ...current, outgoing: [...current.outgoing, entry] }))
    void pump()
    return null
  }, [pump])

  const retry = useCallback((requestId: string) => {
    const outgoing = stateRef.current.outgoing.map(entry => entry.requestId === requestId ? { ...entry, state: 'queued' as const, error: null } : entry)
    stateRef.current = { ...stateRef.current, outgoing }
    setState(current => ({ ...current, outgoing }))
    void pump()
  }, [pump])

  const discard = useCallback((requestId: string) => {
    const outgoing = stateRef.current.outgoing.filter(entry => entry.requestId !== requestId)
    stateRef.current = { ...stateRef.current, outgoing }
    setState(current => ({ ...current, outgoing }))
    void pump()
  }, [pump])

  const loadOlder = useCallback(() => {
    const current = stateRef.current
    const first = current.items[0]
    if (!first || !current.hasMore || current.loadingOlder) return
    const expected = scopeRef.current
    setState(value => ({ ...value, loadingOlder: true }))
    void controlApi.aiAssistant.stream({ beforeId: first.id, limit: AI_ASSISTANT_PAGE_SIZE }).then(stream => {
      if (!alive(expected)) return
      setState(value => ({ ...value, loadingOlder: false, items: mergeAiAssistantItems(value.items, stream.items), hasMore: stream.hasMore }))
    }, () => { if (alive(expected)) setState(value => ({ ...value, loadingOlder: false })) })
  }, [alive])

  // Còn việc đang làm (hoặc việc đã xong mà ảnh đi kèm chưa xong) thì hỏi lại theo nhịp; không còn thì không có timer nào.
  const activeIds = useMemo(() => state.items.filter(aiAssistantNeedsWatch).map(item => item.id).slice(-10), [state.items])
  const activeKey = activeIds.join(',')
  const oldestActiveAt = useMemo(() => {
    const times = state.items.filter(item => activeIds.includes(item.id)).map(item => Date.parse(item.askedAt))
    return times.length ? Math.min(...times) : 0
  }, [state.items, activeIds])
  useEffect(() => {
    if (!scope || !activeKey) return
    const expected = scope
    let timer: number | undefined
    let stopped = false
    const tick = () => {
      if (stopped) return
      const elapsed = Date.now() + stateRef.current.serverOffsetMs - oldestActiveAt
      timer = window.setTimeout(async () => {
        if (stopped) return
        try {
          const items = stateRef.current.items
          const afterId = items.length ? items[items.length - 1]!.id : 0
          const result = await controlApi.aiAssistant.sync(afterId, activeKey.split(',').map(Number))
          if (stopped || !alive(expected)) return
          setState(current => ({ ...current, items: mergeAiAssistantItems(current.items, [...result.watched, ...result.items]), serverOffsetMs: Date.parse(result.serverTime) - Date.now() }))
        } catch { /* Lượt này lỗi thì lượt sau thử lại; không báo lỗi giữa lúc chờ. */ }
        tick()
      }, aiAssistantPollDelayMs(Math.max(0, elapsed), visibleRef.current && document.visibilityState === 'visible'))
    }
    tick()
    return () => { stopped = true; if (timer !== undefined) window.clearTimeout(timer) }
  }, [scope, activeKey, oldestActiveAt, alive])

  // Số chưa đọc trên chuông vừa tăng trong lúc hộp hội thoại đang hiện và không có việc nào đang theo dõi: có thể là kết quả
  // của một lượt hẹn lịch. Đọc thêm mục mới một lượt (không hẹn giờ, không lặp).
  const seenUnread = useRef<number | null>(null)
  useEffect(() => {
    const previous = seenUnread.current
    seenUnread.current = unreadCount
    if (!scope || !visible || unreadCount === null || previous === null || unreadCount <= previous) return
    if (stateRef.current.status !== 'ready' || activeKey) return
    const expected = scope
    const items = stateRef.current.items
    void controlApi.aiAssistant.sync(items.length ? items[items.length - 1]!.id : 0, []).then(result => {
      if (alive(expected)) setState(current => ({ ...current, items: mergeAiAssistantItems(current.items, result.items) }))
    }, () => { /* Lượt đọc thêm là phụ; lần mở trang sau vẫn thấy đủ. */ })
  }, [scope, visible, unreadCount, activeKey, alive])

  // Hộp hội thoại đang hiện: báo máy chủ khách đã thấy tới mục nào. Gọi lại mỗi khi có thêm việc xong, kể cả khi mốc không đổi
  // (việc cũ vừa xong nằm trước các lượt trò chuyện mới hơn), để thông báo của kết quả đó thành đã đọc và điện thoại không rung.
  const readMark = useMemo(() => readMarkOf(state.items), [state.items])
  useEffect(() => {
    if (!scope || !visible || !readMark.key || readMark.key === lastReadSent.current) return
    const expected = scope
    lastReadSent.current = readMark.key
    void controlApi.aiAssistant.markRead(readMark.upto).then(result => {
      if (alive(expected) && result?.notificationUnreadCount != null) onUnreadCount.current?.(result.notificationUnreadCount)
    }, () => { /* Không báo được thì lần mở sau báo lại. */ })
  }, [scope, visible, readMark, alive])

  const cancelWork = useCallback(async (messageId: number) => {
    const expected = scopeRef.current
    try {
      const result = await controlApi.aiAssistant.cancelWork(messageId)
      if (alive(expected)) setState(current => ({ ...current, items: mergeAiAssistantItems(current.items, [result.item]) }))
      return null
    } catch (error) { return errorText(error) }
  }, [alive])

  const rateWork = useCallback(async (messageId: number, rating: 1 | -1 | null) => {
    const expected = scopeRef.current
    try {
      const item = await controlApi.aiAssistant.rateWork(messageId, rating)
      if (alive(expected)) setState(current => ({ ...current, items: mergeAiAssistantItems(current.items, [item]) }))
    } catch { /* Đánh giá là phụ; không báo lỗi. */ }
  }, [alive])

  /** Thẻ lịch trong hộp hội thoại vừa đổi (Tạm dừng, Hoàn tác): cập nhật ngay trên mọi lượt có thẻ đó. */
  const applySchedule = useCallback((schedule: AiSchedule) => {
    setState(current => ({
      ...current, schedulesRevision: current.schedulesRevision + 1,
      items: current.items.map(item => item.result?.schedules.some(entry => entry.id === schedule.id)
        ? { ...item, result: { ...item.result, schedules: item.result.schedules.map(entry => entry.id === schedule.id ? schedule : entry) } } : item)
    }))
  }, [])

  /** Khách thôi làm việc với agent (bấm × ở ô soạn): đóng phiên trên máy chủ, cập nhật lượt cuối của phiên. */
  const leaveAgent = useCallback(async (threadId: number) => {
    const expected = scopeRef.current
    try {
      const result = await controlApi.aiAssistant.closeAgentSession(threadId)
      if (alive(expected) && result.item) setState(current => ({ ...current, items: mergeAiAssistantItems(current.items, [result.item!]) }))
      return null
    } catch (error) { return errorText(error) }
  }, [alive])

  /** Một việc vừa được tạo ở nơi khác của trang (Chạy ngay ở thẻ Hẹn lịch aka): đưa vào hộp để nhịp theo dõi bắt đầu. */
  const addItem = useCallback((item: AiAssistantItem) => {
    setState(current => ({ ...current, items: mergeAiAssistantItems(current.items, [item]) }))
  }, [])

  return { state, reload: load, send, retry, discard, loadOlder, cancelWork, rateWork, applySchedule, addItem, leaveAgent }
}

// Danh bạ agent gọi bằng dấu "/": đọc một lần cho mỗi nhân viên trong một lần mở Web (danh bạ hiếm khi đổi). Lỗi thì coi như
// chưa có và lần gõ "/" kế tiếp thử lại. Không hẹn giờ, không đọc lại khi quay về tab.
const commandCache = new Map<string, AiAssistantCommands>()
/** Chỉ dùng trong bài kiểm: bỏ danh bạ đã nhớ. */
export function resetAssistantCommandCache(): void { commandCache.clear() }

export function useAssistantCommands(scope: string, ready: boolean) {
  const [commands, setCommands] = useState<AiAssistantCommands>(() => commandCache.get(scope) ?? EMPTY_AI_ASSISTANT_COMMANDS)
  const loading = useRef(false)
  const scopeRef = useRef(scope)
  scopeRef.current = scope
  const load = useCallback(() => {
    const expected = scopeRef.current
    if (!expected || loading.current || commandCache.has(expected)) return
    loading.current = true
    // Bọc trong Promise để lỗi ném ngay (bản client chưa có lời gọi này) cũng chỉ là "chưa có danh bạ".
    void Promise.resolve().then(() => controlApi.aiAssistant.commands()).then(result => {
      commandCache.set(expected, result)
      if (scopeRef.current === expected) setCommands(result)
    }, () => undefined).finally(() => { loading.current = false })
  }, [])
  useEffect(() => {
    setCommands(commandCache.get(scope) ?? EMPTY_AI_ASSISTANT_COMMANDS)
    if (!scope || !ready) return
    let cancelled = false
    queueMicrotask(() => { if (!cancelled) load() })
    return () => { cancelled = true }
  }, [scope, ready, load])
  return { commands, reload: load }
}

export type AssistantStream = ReturnType<typeof useAssistantStream>
