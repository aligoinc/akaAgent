/**
 * Giới hạn số request đồng thời App Server gửi tới DB (Supabase) (02/12/2026, anh duyệt "Đồng ý sửa cả 3").
 *
 * Sáng 02/12/2026 máy VPS bận hơn hẳn mọi ngày (CPU cả máy 47–62% so với 27–37% hôm trước) trong khi App Server gửi ít
 * request hơn; App Server vẫn mở request mới khi request cũ chưa xong, số request đang chờ (`inflight` của [ServerHealth])
 * dồn từ 20–120 lên 600–1.322, mỗi request một kết nối HTTPS, rồi lỗi mở kết nối (`connErr` tới 1.850 / 10 phút) và cả
 * VPS nghẽn (web akaBiz cũ, SQL Server, RDP cùng máy đều chậm) tới khi khởi động lại App Server. Từ phía Supabase mọi
 * request tới nơi đều 2xx.
 *
 * Bộ giới hạn chỉ xếp hàng: quá `maxConcurrent` request đang bay thì request mới chờ tới khi một request trước có phản hồi
 * (hoặc lỗi). Không thử lại, không đổi nội dung / thứ tự gửi của một nơi gọi, không đổi timeout: request chờ trong hàng vẫn
 * bị huỷ theo `signal` của nơi gọi (kể cả timeout dựng bằng `AbortSignal.timeout`). Nhả lượt khi có header phản hồi:
 * supabase-js đọc thân phản hồi ngay sau đó, và nhả muộn hơn sẽ giữ lượt mãi nếu một nơi gọi không đọc thân.
 */
import { performance } from 'perf_hooks'

export interface RequestLimiterStats {
  /** Request đang bay lúc đọc. */
  active: number
  /** Request đang chờ trong hàng lúc đọc. */
  queued: number
  /** Hàng dài nhất từ lần đọc trước. */
  maxQueued: number
  /** Số request phải chờ từ lần đọc trước. */
  waited: number
  /** Thời gian chờ lâu nhất (ms) từ lần đọc trước. */
  maxWaitMs: number
}

export interface LimitedFetch {
  fetch: (input: string | URL | Request, init?: RequestInit) => Promise<Response>
  /** Số liệu cho dòng [ServerHealth]; đọc xong là đặt lại phần "từ lần đọc trước". */
  takeStats: () => RequestLimiterStats
}

type BaseFetch = (input: string | URL | Request, init?: RequestInit) => Promise<Response>

interface Waiter {
  start: () => void
  queuedAt: number
}

export const SERVER_DB_MAX_CONCURRENT_REQUESTS_DEFAULT = 150
const SERVER_DB_MAX_CONCURRENT_REQUESTS_MIN = 10
const SERVER_DB_MAX_CONCURRENT_REQUESTS_MAX = 1000

/** `AKA_AGENT_SERVER_DB_MAX_CONCURRENCY` (10–1000) chỉnh được trên VPS mà không build lại; sai / thiếu thì dùng mặc định. */
export function resolveServerDbMaxConcurrency(raw: string | undefined = process.env.AKA_AGENT_SERVER_DB_MAX_CONCURRENCY): number {
  const value = Number(raw)
  if (!raw || !Number.isInteger(value)) return SERVER_DB_MAX_CONCURRENT_REQUESTS_DEFAULT
  if (value < SERVER_DB_MAX_CONCURRENT_REQUESTS_MIN || value > SERVER_DB_MAX_CONCURRENT_REQUESTS_MAX) {
    return SERVER_DB_MAX_CONCURRENT_REQUESTS_DEFAULT
  }
  return value
}

function abortReason(signal: AbortSignal): unknown {
  if (signal.reason !== undefined) return signal.reason
  const error = new Error('This operation was aborted')
  error.name = 'AbortError'
  return error
}

export function createLimitedFetch(
  baseFetch: BaseFetch,
  maxConcurrent: number,
  now: () => number = () => performance.now()
): LimitedFetch {
  let active = 0
  const queue: Waiter[] = []
  const recent = { maxQueued: 0, waited: 0, maxWaitMs: 0 }

  const release = (): void => {
    const next = queue.shift()
    if (next) {
      // Lượt được chuyển thẳng cho request kế tiếp: `active` giữ nguyên.
      const waitedMs = now() - next.queuedAt
      if (waitedMs > recent.maxWaitMs) recent.maxWaitMs = waitedMs
      next.start()
      return
    }
    active -= 1
  }

  const acquire = (signal: AbortSignal | null | undefined): Promise<void> => {
    if (signal?.aborted) return Promise.reject(abortReason(signal))
    if (active < maxConcurrent) {
      active += 1
      return Promise.resolve()
    }
    return new Promise<void>((resolve, reject) => {
      const onAbort = (): void => {
        const index = queue.indexOf(waiter)
        if (index >= 0) queue.splice(index, 1)
        reject(abortReason(signal as AbortSignal))
      }
      const waiter: Waiter = {
        queuedAt: now(),
        start: () => {
          signal?.removeEventListener('abort', onAbort)
          resolve()
        }
      }
      signal?.addEventListener('abort', onAbort, { once: true })
      queue.push(waiter)
      recent.waited += 1
      if (queue.length > recent.maxQueued) recent.maxQueued = queue.length
    })
  }

  const limitedFetch = async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const signal = init?.signal ?? (input instanceof Request ? input.signal : undefined)
    await acquire(signal)
    try {
      return await baseFetch(input, init)
    } finally {
      release()
    }
  }

  return {
    fetch: limitedFetch,
    takeStats: () => {
      const stats: RequestLimiterStats = { active, queued: queue.length, ...recent }
      recent.maxQueued = queue.length
      recent.waited = 0
      recent.maxWaitMs = 0
      return stats
    }
  }
}
