import { Suspense, lazy, useEffect, useState, type ComponentProps, type ComponentType } from 'react'

/** Hiện "Đang mở…" chỉ khi tải lâu hơn 150 ms, để form mở nhanh không bị nháy. */
function LazyModalFallback() {
  const [visible, setVisible] = useState(false)
  useEffect(() => {
    const timer = setTimeout(() => setVisible(true), 150)
    return () => clearTimeout(timer)
  }, [])
  if (!visible) return null
  return (
    <div className="modal-overlay lazy-modal-fallback" role="status" aria-live="polite">
      <div className="lazy-modal-fallback-box">Đang mở…</div>
    </div>
  )
}

/**
 * Màn lớn (form chiến dịch, trình soạn Workflow…) chỉ tải khi mở lần đầu, không nằm trong gói chính.
 * `preload()` tải sẵn lúc rảnh để lần mở đầu không phải chờ.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function lazyModal<T extends ComponentType<any>>(loader: () => Promise<{ default: T }>) {
  let pending: Promise<{ default: T }> | null = null
  const load = () => {
    pending ??= loader().catch(error => {
      pending = null
      throw error
    })
    return pending
  }
  const Lazy = lazy(load)
  function LazyModal(props: ComponentProps<T>) {
    return (
      <Suspense fallback={<LazyModalFallback />}>
        <Lazy {...props} />
      </Suspense>
    )
  }
  return Object.assign(LazyModal, { preload: () => { void load().catch(() => undefined) } })
}

/** Gọi `task` khi trình duyệt rảnh (tối đa sau `timeoutMs`). Trả hàm huỷ. */
export function whenIdle(task: () => void, timeoutMs = 4000): () => void {
  const w = window as Window & {
    requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number
    cancelIdleCallback?: (id: number) => void
  }
  if (w.requestIdleCallback) {
    const id = w.requestIdleCallback(task, { timeout: timeoutMs })
    return () => w.cancelIdleCallback?.(id)
  }
  const timer = setTimeout(task, Math.min(timeoutMs, 1500))
  return () => clearTimeout(timer)
}
