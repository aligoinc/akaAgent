import { create } from 'zustand'

export type ToastTone = 'ok' | 'error' | 'info'

export interface ToastItem {
  id: number
  message: string
  tone: ToastTone
  actionLabel?: string
  onAction?: () => void | Promise<void>
}

interface ToastState {
  items: ToastItem[]
  /** Số chỗ đang vẽ báo tin (ToastHost). Không có chỗ nào thì báo thành công vẫn đi hộp như cũ. */
  hosts: number
  setHostMounted: (mounted: boolean) => void
  show: (toast: Omit<ToastItem, 'id'> & { durationMs?: number }) => number
  dismiss: (id: number) => void
}

const MAX_TOASTS = 3
let nextId = 0
const timers = new Map<number, ReturnType<typeof setTimeout>>()

/** Báo tin nhỏ góc dưới (không chặn thao tác), tự tắt; có thể kèm một nút (vd "Hoàn tác"). */
export const useToastStore = create<ToastState>((set, get) => ({
  items: [],
  hosts: 0,
  setHostMounted: mounted => set(state => ({ hosts: Math.max(0, state.hosts + (mounted ? 1 : -1)) })),
  show: ({ durationMs, ...toast }) => {
    const id = ++nextId
    set(state => ({ items: [...state.items, { ...toast, id }].slice(-MAX_TOASTS) }))
    const ms = durationMs ?? (toast.onAction ? 8000 : 4000)
    timers.set(id, setTimeout(() => get().dismiss(id), ms))
    return id
  },
  dismiss: id => {
    const timer = timers.get(id)
    if (timer) clearTimeout(timer)
    timers.delete(id)
    set(state => ({ items: state.items.filter(item => item.id !== id) }))
  }
}))

export const showToast = (toast: Omit<ToastItem, 'id'> & { durationMs?: number }) => useToastStore.getState().show(toast)
