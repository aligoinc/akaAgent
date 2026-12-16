import { useEffect, useState, useSyncExternalStore } from 'react'
import {
  AiChatAttentionController, AiChatThreadController, type AiChatAgents, type AiChatAttentionState, type AiChatControllerState
} from '../../../../shared/aiChat'
import { aiChatTransport } from './aiChatTransport'

const AGENTS_MAX_AGE_MS = 10 * 60_000

// refresh() của bộ theo dõi dùng chung lượt đọc đang chạy, nên một thay đổi xảy ra sau khi lượt đó bắt đầu (đánh dấu đã đọc, có câu trả lời)
// sẽ nhận dữ liệu cũ, và không có lượt đọc nào sau đó khi không còn câu chờ (chấm "có câu trả lời mới" đứng mãi). Đếm số lượt đọc đã mở để biết
// refresh() có mở lượt mới không (refreshAiChatAttention).
let attentionReadsStarted = 0
/**
 * Hội thoại còn câu chờ hoặc có kết quả chưa xem của nhân viên đang đăng nhập (chấm báo ở tab Trợ lý và nút Trợ lý
 * của chiến dịch). Một bộ điều khiển cho cả trang: mọi nơi dùng chung một request.
 */
export const aiChatAttention = new AiChatAttentionController({
  transport: { ...aiChatTransport, pending: signal => { attentionReadsStarted++; return aiChatTransport.pending(signal) } }
})
/** Đọc lại chấm báo sau một thay đổi: refresh() trả lượt đang dở (bắt đầu trước thay đổi) thì chờ lượt đó xong rồi đọc thêm một lượt. */
export function refreshAiChatAttention(): void {
  const started = attentionReadsStarted
  const loading = aiChatAttention.refresh()
  if (attentionReadsStarted === started) void loading.then(() => aiChatAttention.refresh())
}

const visible = () => document.visibilityState === 'visible'

// Số ảnh tối đa đính kèm một câu hỏi, lấy từ `limits` của lượt tải danh sách agent. 0 = DB chưa nhận ảnh hoặc chưa tải:
// modal và ô hỏi tiếp không hiện nút đính ảnh.
let imageLimit = 0
const imageLimitListeners = new Set<() => void>()
export function setAiChatImageLimit(value: number): void {
  const next = Number.isSafeInteger(value) && value > 0 ? value : 0
  if (next === imageLimit) return
  imageLimit = next
  Array.from(imageLimitListeners).forEach(listener => listener())
}
const subscribeImageLimit = (listener: () => void) => {
  imageLimitListeners.add(listener)
  return () => { imageLimitListeners.delete(listener) }
}
export function useAiChatImageLimit(): number {
  return useSyncExternalStore(subscribeImageLimit, () => imageLimit)
}

/** Danh sách agent hỏi đáp. `null` = chưa tải, tắt, hoặc API/DB chưa có (ẩn toàn bộ mục hỏi đáp, không báo lỗi). */
export function useAiChatAgents(scopeKey: string): AiChatAgents | null {
  const [agents, setAgents] = useState<AiChatAgents | null>(null)
  useEffect(() => {
    let cancelled = false
    let loadedAt = 0
    let controller: AbortController | null = null
    const load = () => {
      controller?.abort()
      controller = new AbortController()
      const signal = controller.signal
      // Mọi lỗi (API/DB chưa có V488, mất mạng, client chưa hỗ trợ) đều chỉ làm ẩn mục hỏi đáp.
      Promise.resolve().then(() => aiChatTransport.agents(undefined, signal)).then(result => {
        if (cancelled) return
        loadedAt = Date.now()
        setAgents(result.enabled ? result : null)
        setAiChatImageLimit(result.enabled ? result.limits.maxImagesPerQuestion : 0)
      }).catch(() => { if (!cancelled) { setAgents(null); setAiChatImageLimit(0) } })
    }
    const onFocus = () => { if (visible() && Date.now() - loadedAt > AGENTS_MAX_AGE_MS) load() }
    setAgents(null)
    setAiChatImageLimit(0)
    load()
    window.addEventListener('focus', onFocus)
    document.addEventListener('visibilitychange', onFocus)
    return () => {
      cancelled = true
      controller?.abort()
      window.removeEventListener('focus', onFocus)
      document.removeEventListener('visibilitychange', onFocus)
    }
  }, [scopeKey])
  return agents
}

/** Theo dõi danh sách cần chú ý. Chỉ nơi sở hữu (trang Chiến dịch) truyền `owner` để tải và nghe focus; nơi khác chỉ đọc. */
export function useAiChatAttention(owner?: { scopeKey: string; enabled: boolean }): AiChatAttentionState {
  const state = useSyncExternalStore(aiChatAttention.subscribe, aiChatAttention.getState)
  const scopeKey = owner?.scopeKey
  const enabled = owner?.enabled === true
  useEffect(() => {
    if (scopeKey === undefined) return
    aiChatAttention.clear()
    if (!enabled) return
    aiChatAttention.setVisible(visible())
    void aiChatAttention.refresh()
    const onVisibility = () => aiChatAttention.setVisible(visible())
    const onFocus = () => { void aiChatAttention.refresh(60_000) }
    document.addEventListener('visibilitychange', onVisibility)
    window.addEventListener('focus', onFocus)
    return () => {
      document.removeEventListener('visibilitychange', onVisibility)
      window.removeEventListener('focus', onFocus)
      aiChatAttention.clear()
    }
  }, [scopeKey, enabled])
  return state
}

/** Một hội thoại đang mở trong tab Trợ lý. `active` = tab đang hiện; ẩn tab hoặc ẩn trình duyệt thì hỏi lại thưa hơn. */
export function useAiChatThread(active: boolean): { controller: AiChatThreadController; state: AiChatControllerState } {
  const [controller] = useState(() => new AiChatThreadController({
    transport: aiChatTransport,
    onPendingChanged: refreshAiChatAttention
  }))
  const state = useSyncExternalStore(controller.subscribe, controller.getState)
  useEffect(() => {
    const apply = () => controller.setVisible(active && visible())
    apply()
    document.addEventListener('visibilitychange', apply)
    return () => document.removeEventListener('visibilitychange', apply)
  }, [controller, active])
  // close() chứ không dispose(): StrictMode gắn lại effect với cùng một controller.
  useEffect(() => () => controller.close(), [controller])
  return { controller, state }
}
