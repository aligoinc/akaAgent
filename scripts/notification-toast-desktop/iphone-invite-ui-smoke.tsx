// Bản dựng cho run-iphone-invite-ui-smoke.cjs: thẻ mời cài app iPhone thật với IPC giả lập.
import { createRoot } from 'react-dom/client'
import IphoneAppInvite from '../../src/renderer/src/components/Notifications/IphoneAppInvite'

declare global { interface Window { inviteSmoke: any; electronAPI: any } }
const state = { calls: 0, devices: [] as any[], fail: false }
window.electronAPI = {
  notificationCenter: {
    getSettings: async () => {
      state.calls++
      if (state.fail) return { ok: false, code: 'notification_center_not_ready', message: 'x' }
      return { ok: true, data: { channels: { push: { devices: state.devices } } } }
    }
  }
}
let root: ReturnType<typeof createRoot> | null = null
window.inviteSmoke = {
  state,
  mount(scope: string) {
    root?.unmount()
    const el = document.getElementById('root')!
    root = createRoot(el)
    root.render(<IphoneAppInvite key={scope + Math.random()} scope={scope} />)
  }
}
