import { create } from 'zustand'
import { useToastStore } from './toastStore'

export type AlertType = 'success' | 'error' | 'info'
export type ConfirmVariant = 'danger' | 'primary'

export interface AlertAction {
  label: string
  /**
   * Nút thêm (`extraAction`) trả Promise thì hộp giữ mở tới khi xong: nút khoá, hiện vòng xoay + `pendingLabel`.
   * Đóng / X trong lúc chờ huỷ `signal` rồi đóng hộp.
   */
  onClick: (signal: AbortSignal) => void | Promise<void>
  pendingLabel?: string
}

export interface AlertOptions {
  /** Thay nút Đóng bằng nút này. */
  action?: AlertAction | null
  /** Nút thêm bên cạnh nút Đóng. */
  extraAction?: AlertAction | null
}

export interface ConfirmOptions {
  title?: string
  confirmText?: string
  cancelText?: string
  variant?: ConfirmVariant
  /** Chạy khi bấm nút bên trái (cancelText). Đóng bằng dấu X thì không chạy. */
  onCancel?: () => void
}

interface UiState {
  alert: {
    isOpen: boolean
    type: AlertType
    message: string
    action?: AlertAction | null
    extraAction?: AlertAction | null
  }
  showAlert: (message: string, type?: AlertType, options?: AlertOptions) => void
  closeAlert: () => void

  confirm: {
    isOpen: boolean
    message: string
    title: string
    confirmText: string
    cancelText: string
    variant: ConfirmVariant
    onConfirm: (() => void | Promise<void>) | null
    onCancel?: (() => void) | null
  }
  showConfirm: (message: string, onConfirm: () => void | Promise<void>, options?: ConfirmOptions) => void
  closeConfirm: () => void
}

export const useUiStore = create<UiState>((set) => ({
  alert: { isOpen: false, type: 'info', message: '', action: null, extraAction: null },
  showAlert: (message, type = 'info', options) => {
    // Báo thành công ngắn, không kèm nút: dòng nhỏ tự tắt ở góc dưới, không chặn thao tác (phương án tốc độ, mục E).
    // Câu dài / nhiều dòng hoặc có nút thì vẫn là hộp để khách đọc kỹ.
    const toasts = useToastStore.getState()
    if (type === 'success' && !options?.action && !options?.extraAction && toasts.hosts > 0 && message.length <= 200 && !message.includes('\n')) {
      toasts.show({ tone: 'ok', message })
      return
    }
    set({ alert: { isOpen: true, type, message, action: options?.action ?? null, extraAction: options?.extraAction ?? null } })
  },
  closeAlert: () => set((state) => ({ alert: { ...state.alert, isOpen: false, action: null, extraAction: null } })),

  confirm: {
    isOpen: false,
    message: '',
    title: 'Xác nhận',
    confirmText: 'Đồng ý',
    cancelText: 'Huỷ',
    variant: 'danger',
    onConfirm: null
  },
  showConfirm: (message, onConfirm, options) =>
    set({
      confirm: {
        isOpen: true,
        message,
        title: options?.title ?? 'Xác nhận',
        confirmText: options?.confirmText ?? 'Đồng ý',
        cancelText: options?.cancelText ?? 'Huỷ',
        variant: options?.variant ?? 'danger',
        onConfirm,
        onCancel: options?.onCancel ?? null
      }
    }),
  closeConfirm: () => set((state) => ({ confirm: { ...state.confirm, isOpen: false, onConfirm: null, onCancel: null } }))
}))
