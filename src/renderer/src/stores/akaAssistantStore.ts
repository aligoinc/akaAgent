import { create } from 'zustand'
import type { ScheduleView } from '../components/AkaAssistant/AssistantSchedules'

export type AkaAssistantTab = 'chat' | 'schedules' | 'settings'

/** Một yêu cầu mở khung từ nơi khác (thông báo nổi, đường dẫn trong câu trả lời). `seq` tăng để bấm lại cùng mục vẫn mở. */
export interface AkaAssistantFocus {
  seq: number
  notificationId: number | null
  /** Không thấy thông báo trong hộp hội thoại sau vài giây thì mở chỗ cũ (trang Thông báo). */
  fallback: (() => void) | null
}

interface AkaAssistantState {
  open: boolean
  /** Khung thành cột cao hết cửa sổ ở bên phải. */
  docked: boolean
  tab: AkaAssistantTab
  scheduleView: ScheduleView
  /** `null`: chưa biết (đang tải); `false`: máy chủ chưa có Trợ lý cho Desktop hoặc tài khoản không dùng được. */
  available: boolean | null
  focus: AkaAssistantFocus | null
  openPanel(options?: { tab?: AkaAssistantTab; notificationId?: number | null; fallback?: (() => void) | null; scheduleView?: ScheduleView }): void
  closePanel(): void
  togglePanel(): void
  setDocked(docked: boolean): void
  setTab(tab: AkaAssistantTab): void
  setScheduleView(view: ScheduleView): void
  setAvailable(available: boolean | null): void
  /** Đổi tài khoản / đăng xuất: đóng khung, bỏ trạng thái của tài khoản cũ. */
  reset(): void
}

let focusSeq = 0

export const useAkaAssistantStore = create<AkaAssistantState>((set, get) => ({
  open: false,
  docked: false,
  tab: 'chat',
  scheduleView: { mode: 'list' },
  available: null,
  focus: null,
  openPanel: (options = {}) => {
    if (get().available === false) return
    const next: Partial<AkaAssistantState> = { open: true }
    if (options.tab) next.tab = options.tab
    if (options.scheduleView) next.scheduleView = options.scheduleView
    if (options.notificationId) {
      next.tab = 'chat'
      next.focus = { seq: ++focusSeq, notificationId: options.notificationId, fallback: options.fallback ?? null }
    }
    set(next)
  },
  closePanel: () => set({ open: false }),
  togglePanel: () => {
    if (get().open) set({ open: false })
    else get().openPanel()
  },
  setDocked: docked => set({ docked }),
  setTab: tab => set({ tab }),
  setScheduleView: scheduleView => set({ scheduleView }),
  setAvailable: available => set(available === false ? { available, open: false } : { available }),
  reset: () => set({ open: false, docked: false, tab: 'chat', scheduleView: { mode: 'list' }, available: null, focus: null })
}))
