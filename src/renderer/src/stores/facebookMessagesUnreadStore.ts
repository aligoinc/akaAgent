import { create } from 'zustand'
import type { FacebookUnreadSummary } from '../../../shared/facebookMessages'

/**
 * Số đoạn chat chưa đọc do trang Tin nhắn Facebook đếm (đọc DOM webview Messenger),
 * để mục "Tin nhắn Facebook" trên menu bên trái hiện tổng khi đang ở trang khác.
 * Không gọi DB; trang gỡ (đăng xuất / đổi nhân viên) thì đặt về null.
 */
interface FacebookMessagesUnreadState {
  summary: FacebookUnreadSummary | null
  summaryKey: string
  setSummary: (summary: FacebookUnreadSummary | null) => void
}

export const useFacebookMessagesUnreadStore = create<FacebookMessagesUnreadState>((set, get) => ({
  summary: null,
  summaryKey: '',
  setSummary: (summary) => {
    const summaryKey = summary ? JSON.stringify(summary) : ''
    if (summaryKey === get().summaryKey) return
    set({ summary, summaryKey })
    // Gửi kèm heartbeat có sẵn cho Trợ lý aka (V700); chỉ tài khoản Facebook đã đếm được (Trợ lý aka đọc
    // số này là "đoạn Messenger chưa đọc"), không thêm request.
    try {
      window.electronAPI?.reportFacebookUnread?.((summary?.accounts || [])
        .filter(account => account.state === 'counted' && account.platform !== 'tiktok')
        .map(account => ({ accountId: account.id, count: account.unread })))
    } catch { /* chỉ để Trợ lý aka gợi ý; lỗi thì bỏ */ }
  }
}))
