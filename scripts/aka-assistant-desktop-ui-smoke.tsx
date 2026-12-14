// Trợ lý aka trên Desktop: nút nổi + khung trò chuyện thật với IPC giả lập; không kết nối production.
// Chạy bằng scripts/run-aka-assistant-desktop-ui-smoke.cjs (Chromium của Playwright, không cần Electron).
import React, { useState } from 'react'
import { createRoot } from 'react-dom/client'
import AkaAssistantHost from '../src/renderer/src/components/AkaAssistant/AkaAssistantHost'
import CustomerFeedbackLauncher from '../src/renderer/src/components/CustomerFeedback/CustomerFeedbackLauncher'
import AlertModal from '../src/renderer/src/components/CampaignPanels/AlertModal'
import ConfirmModal from '../src/renderer/src/components/CampaignPanels/ConfirmModal'
import { useAkaAssistantStore } from '../src/renderer/src/stores/akaAssistantStore'
import { useNotificationCenterStore } from '../src/renderer/src/stores/notificationCenterStore'
import '../src/renderer/src/styles/global.css'

// devices: máy iPhone nhận thông báo (mặc định đã có app nên thẻ "akaBiz đã có trên iPhone" không hiện ở các ca cũ).
const state: any = { calls: [], errors: [], scenario: 'ready', opened: [], fallbacks: 0, nextId: 20, pendingWork: false, scope: '9:7',
  devices: [{ id: 1, enabled: true, hasToken: true }], settingsCalls: 0 }
window.addEventListener('error', event => state.errors.push(String(event.message)))
window.addEventListener('unhandledrejection', event => state.errors.push(String((event as PromiseRejectionEvent).reason)))

const iso = (offset = 0) => new Date(Date.now() + offset).toISOString()
const limits = { turnsToday: 0, maxTurns: 300, questionsToday: 0, maxQuestions: 30, pendingWorks: 0, maxPending: 2, activeSchedules: 0, maxSchedules: 3,
  minIntervalMinutes: 60, scheduleEnabled: true, imageEnabled: true, imagesToday: 0, maxImages: 10, maxImagesPerWork: 1,
  attachmentsEnabled: true, maxAttachmentsPerMessage: 5, attachmentsToday: 0, maxAttachmentsPerDay: 100 }
const turn = (id: number, question: string, answer: string) => ({ id, kind: 'turn', requestId: `r-${id}`, question, answer, status: 'hoàn thành',
  progressNote: null, askedAt: iso(), completedAt: iso(), deadlineAt: iso(), errorMessage: null, rating: null, action: 'reply', options: [],
  result: { workMessageId: null, schedules: [], blocked: null, effect: null }, sourceMessageId: null, scheduleId: null })
const work = (id: number, status: string) => ({ id, kind: 'work', requestId: `w-${id}`, question: 'Viết 3 mẫu tin mời khách cũ',
  answer: status === 'hoàn thành' ? 'Mẫu 1…\nMẫu 2…\nMẫu 3…' : null, status, progressNote: null, askedAt: iso(), completedAt: status === 'hoàn thành' ? iso() : null,
  deadlineAt: iso(900_000), errorMessage: null, rating: null, sourceMessageId: id - 1, scheduleId: null,
  brief: { kind: 'question', title: '3 mẫu tin mời khách cũ', doneWhen: [], assumptions: [], relatedMessageIds: [], runLabel: null, manual: false, image: null, attachments: [] },
  review: null, images: [] })

const respond = (data: unknown) => Promise.resolve({ ok: true, data })
const fail = (code: string, status = 404) => Promise.resolve({ ok: false, code, status, message: 'Trợ lý aka chưa có trên máy chủ.' })

;(window as any).electronAPI = {
  platform: 'linux',
  aiAssistantCall: (request: { method: string; path: string; body?: any }) => {
    state.calls.push(`${request.method} ${request.path.split('?')[0]}`)
    if (state.scenario === 'unavailable') return fail('ai_assistant_not_ready')
    const path = request.path.split('?')[0]
    if (path === '/ai-assistant/stream') {
      const items: any[] = [turn(10, 'Chào aka', 'Chào bạn, tôi có thể giúp gì?')]
      if (state.pendingWork) items.push(work(11, 'đang tìm câu trả lời'))
      return respond({ items, hasMore: false, lastReadMessageId: 10, limits, serverTime: iso() })
    }
    if (path === '/ai-assistant/sync') {
      const watched = state.pendingWork ? [] : [work(11, 'hoàn thành')]
      return respond({ items: [], watched: (request.body?.watchIds ?? []).includes(11) ? watched : [], serverTime: iso() })
    }
    if (path === '/ai-assistant/turn') {
      const id = state.nextId++
      return respond({ items: [turn(id, request.body?.text ?? request.body?.question ?? '', 'Chiến dịch A đang chạy bình thường.')], schedules: [], blocked: null, limits })
    }
    if (path === '/ai-assistant/read') return respond({ lastReadMessageId: request.body?.uptoId ?? 0, notificationUnreadCount: 0 })
    if (path === '/ai-assistant/commands') return respond({ enabled: false, agents: [] })
    if (path === '/ai-schedules') return respond({ items: [], activeCount: 0, limits: { maxActive: 3, minIntervalMinutes: 60, maxRunsPerDay: 6 }, enabled: true, serverTime: iso() })
    if (path === '/ai-assistant/business-profile') return respond({ enabled: false })
    if (path.startsWith('/ai-assistant/proactive')) return respond({ enabled: false, prefs: [] })
    return fail('not_found')
  },
  notificationCenter: {
    getSettings: () => {
      state.settingsCalls += 1
      return Promise.resolve({ ok: true, data: { channels: { push: { devices: state.devices } } } })
    }
  },
  aiAssistantUpload: () => Promise.resolve({ ok: false, code: 'not_supported', status: 0, message: 'Không hỗ trợ trong bài kiểm' }),
  submitCustomerFeedback: () => Promise.resolve({ ok: true })
}

function App() {
  const [page, setPage] = useState('campaigns')
  ;(window as any).akaSmoke.setPage = setPage
  return <>
    <main style={{ padding: 24 }}><h1>Trang {page}</h1></main>
    <CustomerFeedbackLauncher hideLauncher />
    <AkaAssistantHost scope={state.scope} activePage={page} mediaAvailable onOpenPath={path => state.opened.push(path)} />
    <AlertModal />
    <ConfirmModal />
  </>
}

;(window as any).akaSmoke = {
  state,
  setUnread: (count: number) => { useNotificationCenterStore.getState().setScope('9:7'); useNotificationCenterStore.getState().setUnreadCount(count) },
  store: () => useAkaAssistantStore.getState(),
  openNotice: (notificationId: number) => useAkaAssistantStore.getState().openPanel({ notificationId, fallback: () => { state.fallbacks += 1 } }),
  mount: (scenario: string, pendingWork = false, scope = '9:7') => {
    state.scenario = scenario
    state.pendingWork = pendingWork
    state.scope = scope
    state.calls = []
    const root = document.getElementById('root')!
    ;(window as any).akaSmokeRoot?.unmount()
    const next = createRoot(root)
    ;(window as any).akaSmokeRoot = next
    next.render(<App />)
  }
}
