// Electron fixture: the REAL CampaignFormModal / CampaignAgentFormModal / AddDataToCurrentCampaignModal with isolated IPC.
// campaignHistoryRead is answered by the fuzz backend (window.FuzzCore, separate bundle). Runner: electron-run.cjs.
import { useState } from 'react'
import { createRoot } from 'react-dom/client'
import CampaignFormModal from '../../../src/renderer/src/components/CampaignPanels/CampaignFormModal'
import CampaignAgentFormModal from '../../../src/renderer/src/components/CampaignPanels/CampaignAgentFormModal'
import AddDataToCurrentCampaignModal from '../../../src/renderer/src/components/CampaignPanels/AddDataToCurrentCampaignModal'
import { useCampaignStore } from '../../../src/renderer/src/stores/campaignStore'
import { useAuthStore } from '../../../src/renderer/src/stores/authStore'
import { useUiStore } from '../../../src/renderer/src/stores/uiStore'
import { normalizeEntitlements } from '../../../src/renderer/src/utils/entitlements'
import { CAMPAIGN_HISTORY_CUSTOMER_MAX_DAYS, CAMPAIGN_HISTORY_CUSTOMER_MAX_SENDS, campaignHistoryErrorMessage, normalizeCampaignHistoryRequest } from '../../../src/shared/campaignHistoryData'
import { CAMPAIGN_HISTORY_CANCELLED } from '../../../src/shared/campaignHistoryDataDesktop'
import '../../../src/renderer/src/styles/global.css'
import { mirrorFormIssuesAsAlerts } from '../../fixtures/form-issues-as-alerts'

const w = window as any
const app: any = { calls: [], alerts: [], created: [], submitted: [], nextId: 100, core: null }
let mountIndex = 0
const accounts = [11, 22, 33, 44].map(id => ({ id, name: `Fixture ${id}`, flatformType: 'zalo', isActive: true, isDelete: false,
  isZaloServer: true, isZaloShowWeb: false, status: 'chờ xử lý', loginStatus: 'đã đăng nhập', staffId: 7, organizationId: 9 }))
const handlers: Record<string, any> = {
  campaignHistoryRead: (request: any) => app.core.readDesktop(request),
  platform: 'darwin', fileExists: () => true,
  getCampaignInputDataLimit: () => 10000,
  getAkaBizIntegrations: () => ({}), getStaffIntegrations: () => ({}),
  getSystemSetting: () => null, getSystemSettingValue: () => null,
  listDataGroups: () => ({ groups: [], total: 0 }), listAccounts: () => accounts,
  listSendExclusionGroups: () => ({ groups: [], blocklists: [] }),
  listCampaignInputData: () => [],
  campaignAddDataPreview: () => ({ ok: true, data: { existingIndexes: [] } }),
  createCampaign: (payload: any) => { const c = { ...payload, id: app.nextId++ }; app.created.push({ id: c.id, accountId: payload.accountId }); return c },
  createCampaignInputDataBatch: (rows: any[]) => rows.length,
  snapshotDataGroupToCampaign: () => ({ insertedCount: 0, alreadySeenCount: 0 }),
  saveCampaignDraft: (request: any) => ({ ...request, ...request.payload.values.formData, revision: 2, updatedAt: new Date().toISOString() }),
}
w.electronAPI = new Proxy(handlers, { get(target, key: string) {
  if (key in target && typeof target[key] !== 'function') return target[key]
  if (key.startsWith('on')) return () => () => {}
  return async (...args: any[]) => {
    if (key !== 'campaignHistoryRead') app.calls.push({ method: key, args })
    return key in target ? target[key](...args) : key.startsWith('get') ? null : []
  }
} })
useAuthStore.setState({ user: { staffId: 7, organizationId: 9, entitlements: normalizeEntitlements({ zalo: true }),
  zaloAccountCapabilities: { qr: true, web: true, server: true } } as any })
useCampaignStore.setState({ accounts: accounts as any,
  campaignActions: ['zalo_message_friend', 'zalo_message_phone', 'zalo_message_remarketing_customer'].map(id => ({ id, name: id, flatformType: 'zalo',
    isActive: true, isDelete: false, allowMultipleAccounts: true })) as any,
  campaigns: [], loadCampaigns: async () => {}, loadAccountGroups: async () => {}, loadAccounts: async () => {}, loadCampaignActions: async () => {} })
useUiStore.setState({ showAlert: (message: string, type: string) => { app.alerts.push({ message, type }) }, showConfirm: (_m: string, confirm: () => void) => { void confirm() } })
mirrorFormIssuesAsAlerts(message => app.alerts.push({ message, type: 'error' }))

function App() {
  const [scenario, setScenario] = useState<any>(null)
  const [generation, setGeneration] = useState(0)
  w.fuzz = {
    app,
    limits: { maxDays: CAMPAIGN_HISTORY_CUSTOMER_MAX_DAYS, maxSends: CAMPAIGN_HISTORY_CUSTOMER_MAX_SENDS },
    state: app.core?.state ?? null,
    open: (value: any) => {
      Object.assign(app, { calls: [], alerts: [], created: [], submitted: [] })
      app.core = w.FuzzCore.create({ ...value.core, mountIndex: mountIndex++, platform: 'desktop', normalize: normalizeCampaignHistoryRequest,
        errorMessage: campaignHistoryErrorMessage, cancelledCode: CAMPAIGN_HISTORY_CANCELLED })
      w.fuzz.state = app.core.state
      setScenario(value); setGeneration(g => g + 1)
    },
  }
  if (!scenario) return <div>idle</div>
  if (scenario.kind === 'adddata') {
    const campaign: any = { id: 555, name: 'Chiến dịch đã tạo', actionId: scenario.target, accountId: scenario.accounts[0], status: 'tạm dừng',
      schedule: '2035-01-01T09:00:00+07:00', dataTargetSourceMode: 'direct', extraSettings: {}, isDelete: false }
    return <AddDataToCurrentCampaignModal key={generation} campaign={campaign} account={accounts.find(a => a.id === scenario.accounts[0]) as any}
      initialRows={scenario.rows}
      onSubmit={async (request) => { app.submitted.push(request); return { insertedCount: request.rows.length, skippedCount: 0 } as any }}
      onSnapshotDataGroup={async () => ({ insertedCount: 0, alreadySeenCount: 0 }) as any}
      onRefresh={async () => {}} onClose={() => {}} />
  }
  const formData = { name: 'Chiến dịch fuzz', actionId: scenario.target, accountIds: scenario.accounts, schedule: '2035-01-01T09:00',
    content: 'Nội dung', splitDataAcrossAccounts: scenario.accounts.length > 1, recentDeliveryCooldownEnabled: false,
    zaloFriendTargetMode: 'selected', zaloFriendBlocklistEnabled: false, enableAkaBizTag: false }
  const savedDraft: any = { id: '61b21e19-7ed9-419f-af2c-fc124eea4c81', revision: 1, updatedAt: '2035-01-01T09:00:00+07:00', ...formData,
    payload: { version: 1, values: { formData, details: scenario.rows } } }
  const Form = scenario.kind === 'agent' ? CampaignAgentFormModal : CampaignFormModal
  return <Form key={generation} campaign={null} savedDraft={savedDraft} onClose={() => {}} />
}
createRoot(document.getElementById('root')!).render(<App />)
