// Trang Mẫu nội dung (Desktop) với IPC giả: một mẫu bật đủ 5 kênh để bài kiểm bấm nút cá nhân hoá từng kênh.
import React from 'react'
import { createRoot } from 'react-dom/client'
import ContentTemplateWorkspace from '../../src/renderer/src/components/ContentTemplates/ContentTemplateWorkspace'
import { useAuthStore } from '../../src/renderer/src/stores/authStore'
import { useUiStore } from '../../src/renderer/src/stores/uiStore'
import { normalizeEntitlements } from '../../src/renderer/src/utils/entitlements'
import '../../src/renderer/src/styles/global.css'

const channel = (text: string) => ({ enabled: true, variants: [{ text }], imageUrls: [] })
const state: any = { calls: [], errors: [], alerts: [], saved: [] }
const template = { id: 1, name: 'Mẫu đủ kênh', groupId: 31, groupName: 'Chăm sóc', isDelete: false,
  channels: { sms: channel('Chào'), zalo_message: channel('Chào'), facebook_post: channel('Chào'),
    facebook_message: channel('Chào'), facebook_comment: channel('Chào') } }
const handlers: Record<string, any> = {
  platform: 'linux',
  getAkaBizIntegrations: () => ({}), getStaffIntegrations: () => ({}),
  listContentTemplates: () => [structuredClone(template)],
  listContentTemplateGroups: () => [{ id: 31, name: 'Chăm sóc', order: 1, isActive: true, isDelete: false, templateCount: 1 }],
  listContentTemplateContentTypes: () => ['sms', 'zalo_message', 'facebook_post', 'facebook_message', 'facebook_comment', 'email']
    .map((name, index) => ({ id: index + 1, name, label: name, order: index + 1, isActive: true })),
  updateContentTemplate: (_id: number, input: any) => { state.saved.push(input); return { ...input, id: 1, isDelete: false } },
}
window.electronAPI = new Proxy(handlers, { get(target, key: string) {
  if (key in target && typeof target[key] !== 'function') return target[key]
  if (key.startsWith('on')) return () => () => {}
  return async (...args: any[]) => {
    state.calls.push({ method: key, args })
    return key in target ? target[key](...args) : key.startsWith('get') ? null : []
  }
} }) as any
window.addEventListener('error', event => state.errors.push(event.message))
window.addEventListener('unhandledrejection', event => state.errors.push(String(event.reason)))
useAuthStore.setState({ user: { staffId: 7, organizationId: 9, entitlements: normalizeEntitlements({ zalo: true, facebook: true, sms: true }) } as any })
useUiStore.setState({ showAlert: (message, type) => { state.alerts.push({ message, type }) }, showConfirm: (_message, confirm) => { void confirm() } })
;(window as any).tokenUi = { state }
createRoot(document.getElementById('root')!).render(<div style={{ display: 'flex', height: '100vh' }}><ContentTemplateWorkspace isActive /></div>)
