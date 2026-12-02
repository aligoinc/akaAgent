// Bản dựng cho run-notification-actions-ui-smoke.cjs: trang Thông báo thật (Desktop) với IPC giả lập, tin chủ động có nút.
import { createRoot } from 'react-dom/client'
import NotificationsPage from '../../src/renderer/src/pages/NotificationsPage'

declare global { interface Window { actionsSmoke: any; electronAPI: any } }
const UUID = '5d41402a-bc4b-2a76-b971-9d911017c592'
const item = {
  id: 91, eventType: 'assistant.proactive', severity: 'warning', title: '2 khách đang chờ bạn trả lời',
  body: 'Lan và 1 người khác hỏi giá, hỏi thông tin từ 08:12 mà chưa được nhắn lại.', occurredAt: '2026-12-01T03:00:00Z',
  createdAt: '2026-12-01T03:00:00Z', readAt: null, emailState: 'none', pushState: 'pending', campaignId: null, accountId: null,
  dataGroupId: null, entityKey: 'assistant:proactive'
}
const state = { opened: [] as any[], actions: [] as any[] }
window.electronAPI = {
  notificationCenter: {
    list: async () => ({ ok: true, data: { items: [item], nextCursor: null, unreadCount: 1 } }),
    detail: async () => ({ ok: true, data: {
      ...item, emailSubject: null, templateVersion: 1, suppressedCount: 0, mergedCount: 0, deliveries: [],
      content: { kind: 'assistant', headline: item.title, sections: [{ title: 'Việc cần làm', rows: [{ label: 'Khách đang chờ', value: '2 người' }] }],
        actions: state.actions }
    } }),
    markRead: async () => ({ ok: true, data: { ok: true, updated: 1, unreadCount: 0 } }),
    getSettings: async () => ({ ok: true, data: { channels: { push: { devices: [{ id: 1, enabled: true, hasToken: true }] } } } })
  }
}
let root: ReturnType<typeof createRoot> | null = null
window.actionsSmoke = {
  state, UUID,
  mount(actions: any[], chatAvailable: boolean) {
    state.actions = actions
    state.opened = []
    root?.unmount()
    root = createRoot(document.getElementById('root')!)
    root.render(<NotificationsPage key={Math.random()} selectRequest={{ notificationId: 91, requestId: Math.random() }}
      onOpenTarget={target => state.opened.push(target)} scope="1:4" chatAvailable={chatAvailable} />)
  }
}
