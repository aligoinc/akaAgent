// Form "Quản lý proxy" thật với dữ liệu giả, dùng để kiểm bố cục theo cỡ cửa sổ.
// Chạy bằng scripts/run-proxy-manager-ui-smoke.cjs (Chromium của Playwright, không cần Electron).
import React, { useState } from 'react'
import { createRoot } from 'react-dom/client'
import ProxyManagerModal from '../src/renderer/src/components/CampaignPanels/ProxyManagerModal'
import { useAuthStore } from '../src/renderer/src/stores/authStore'
import '../src/renderer/src/styles/global.css'

const errors: string[] = []
window.addEventListener('error', event => errors.push(String(event.message)))
window.addEventListener('unhandledrejection', event => errors.push(String((event as PromiseRejectionEvent).reason)))

const handlers: Record<string, any> = {
  platform: 'win32',
  testProxy: async () => ({
    ok: false, testUrl: 'https://www.facebook.com/', latencyMs: 10000,
    error: 'Không kết nối được proxy. '.repeat(12)
  })
}
;(window as any).electronAPI = new Proxy(handlers, {
  get(target, key: string) {
    if (key in target) return target[key]
    if (/^on[A-Z]/.test(key)) return () => () => undefined
    return async () => null
  }
})

useAuthStore.setState({ user: { staffId: 4, organizationId: 1, username: 'demo', name: 'Demo' } as any })

const created: any[] = []
let setProxyCount: (count: number) => void = () => undefined
const makeProxies = (count: number) => Array.from({ length: count }, (_, index) => ({
  id: index + 1, staffId: index === 1 ? 99 : 4, organizationId: 1, name: `Proxy ${index + 1}`, protocol: 'http',
  host: `10.0.0.${index + 1}`, port: 8080, username: 'u', isActive: true, isDelete: false
})) as any[]

;(window as any).proxySmoke = { errors, created, setProxyCount: (count: number) => setProxyCount(count) }

function Harness() {
  const [proxies, setProxies] = useState<any[]>([])
  setProxyCount = count => setProxies(makeProxies(count))
  return (
    <ProxyManagerModal
      proxies={proxies}
      accounts={[]}
      onClose={() => undefined}
      onCreateProxy={async data => {
        if (!data.name) throw new Error('Vui lòng nhập tên proxy')
        created.push(data)
        return { ...data, id: 1000 } as any
      }}
      onUpdateProxy={async () => undefined}
      onDeleteProxy={async () => undefined}
    />
  )
}

createRoot(document.getElementById('root')!).render(<Harness />)
