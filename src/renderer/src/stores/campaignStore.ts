import { readCampaignHistory, type CampaignHistorySnapshot } from '../../../shared/campaignHistory'
import type { DesktopCampaignPage, DesktopCampaignPageQuery } from '../../../shared/desktopUiReads'
import { useDesktopPollingStore } from './desktopPollingStore'
import { CampaignConfigSaveError } from '../../../shared/campaignConfigSave'
import { monotonicNow } from '../../../shared/monotonicNow'
import { create } from 'zustand'
import { AddCampaignInputDataRowsRequest, AddCampaignInputDataRowsResult, AddCampaignInputDataToCampaignRequest, AddCampaignInputDataToCampaignResult, AutoAccount, AutoAccountGroup, AutoProxy, BulkDeleteCampaignInputDataResult, BulkUpdateCampaignInputDataStatusResult, Campaign, CampaignAction, CampaignConfig, CampaignUpdate, CampaignInput, CampaignInputData, CampaignInputDataPageQuery, CampaignInputDataPageResult, CampaignInputStatus, CampaignDetail, CampaignDetailPageQuery, CampaignDetailPageResult, CampaignListItem, CampaignRelationSummary, CampaignRunEvent, CampaignRunEventListOptions, CampaignSummaryRefreshSignal, EmailCampaignLinkTrackingSummary } from '../../../shared/types'
import { useAuthStore } from './authStore'
import { setStoredRunPriority } from '../hooks/useAccountCampaignLoad'
import { useCampaignLogStore } from './campaignLogStore'
import { acceptCampaignVisibility } from './campaignTypeVisibilityStore'
import { PageCache, pageCacheKey } from '../lib/pageCache'

interface CampaignStore {
  // Accounts
  accounts: AutoAccount[]
  loadingAccounts: boolean
  loadAccounts: (options?: { silent?: boolean; invalidate?: boolean }) => Promise<void>
  createAccount: (data: Partial<AutoAccount>) => Promise<AutoAccount>
  updateAccount: (id: number, updates: Partial<AutoAccount>) => Promise<AutoAccount>
  deleteAccount: (id: number) => Promise<void>
  accountGroups: AutoAccountGroup[]
  loadingAccountGroups: boolean
  loadAccountGroups: (flatformType?: string) => Promise<void>
  createAccountGroup: (data: Partial<AutoAccountGroup>) => Promise<AutoAccountGroup>
  updateAccountGroup: (id: number, updates: Partial<AutoAccountGroup>) => Promise<void>
  deleteAccountGroup: (id: number) => Promise<void>
  proxies: AutoProxy[]
  loadingProxies: boolean
  loadProxies: () => Promise<void>
  createProxy: (data: Partial<AutoProxy>) => Promise<AutoProxy>
  updateProxy: (id: number, updates: Partial<AutoProxy>) => Promise<void>
  deleteProxy: (id: number) => Promise<void>

  // Campaign Actions
  campaignActions: CampaignAction[] // active only
  allCampaignActions: CampaignAction[] // all including inactive
  loadCampaignActions: () => Promise<void>
  loadAllCampaignActions: () => Promise<void>
  createCampaignAction: (data: Partial<CampaignAction>) => Promise<CampaignAction>
  updateCampaignAction: (id: string, updates: Partial<CampaignAction>) => Promise<void>
  deleteCampaignAction: (id: string) => Promise<void>

  accountCatalogVersion?: string
  accountsReadAt: number
  campaignsReadAt: number
  campaignPage: DesktopCampaignPage | null
  campaignPageQuery: DesktopCampaignPageQuery | null
  campaignPageError: string
  campaignPageActive: boolean
  campaignPageDirty: boolean
  campaignPageDueAt: number
  campaignPageResultKey: string
  campaignSourcesRevision: number
  configureCampaignPage: (query: DesktopCampaignPageQuery) => void
  setCampaignPageActive: (active: boolean) => void
  campaignCatalog: CampaignListItem[]
  loadCampaignCatalog: () => Promise<void>
  // Campaigns
  campaigns: CampaignListItem[]
  loadingCampaigns: boolean
  loadCampaigns: (options?: { silent?: boolean; passive?: boolean; refreshSources?: boolean }) => Promise<void>
  campaignConfigs: Record<number, CampaignConfig>
  campaignLogs: Record<number, CampaignHistorySnapshot>
  loadingCampaignConfigIds: Record<number, true>
  loadingCampaignLogIds: Record<number, true>
  loadCampaignConfig: (id: number, options?: { force?: boolean }) => Promise<CampaignConfig | null>
  loadCampaignLog: (id: number, options?: { force?: boolean; older?: boolean; current?: () => boolean }) => Promise<CampaignHistorySnapshot | null>
  createCampaign: (data: Partial<Campaign>, options?: { refresh?: boolean }) => Promise<Campaign>
  updateCampaign: (id: number, updates: CampaignUpdate, options?: { refresh?: boolean; requireEditReady?: boolean; expectedUpdatedAt?: string; retrySmsInputSchedule?: boolean; expectedEditVersion?: string }) => Promise<void>
  deleteCampaign: (id: number) => Promise<void>
  cloneCampaign: (id: number) => Promise<Campaign>
  bulkUpdateCampaignStatus: (ids: number[], status: string) => Promise<void>
  bulkDeleteCampaigns: (ids: number[]) => Promise<void>
  upsertCampaign: (signal: CampaignSummaryRefreshSignal) => void
  resetCampaignSession: () => void

  // Selection
  selectedCampaignId: number | null
  setSelectedCampaignId: (id: number | null) => void

  // Campaign Inputs (pool nguyên liệu thô — e.g. groups → scrape members)
  campaignInputs: CampaignInput[]
  loadingCampaignInputs: boolean
  loadCampaignInputs: (campaignId: number) => Promise<void>
  createCampaignInput: (data: Partial<CampaignInput>) => Promise<CampaignInput>
  updateCampaignInput: (id: number, updates: Partial<CampaignInput>) => Promise<void>
  deleteCampaignInput: (id: number) => Promise<void>

  // Campaign Input Data (việc-cần-làm thực thi)
  campaignInputData: CampaignInputData[]
  campaignInputDataTotal: number
  loadingCampaignInputData: boolean
  /** Dòng đang hiện là của đúng câu hỏi đang đọc (lấy từ trang vừa xem): giữ trên màn trong lúc đọc lại. */
  campaignInputDataCached: boolean
  loadCampaignInputData: (campaignId: number, query?: Omit<CampaignInputDataPageQuery, 'campaignId'>) => Promise<void>
  refreshCampaignInputData: (campaignId: number) => Promise<void>
  /** Nạp trước trang đầu của mục đang mở khi rê chuột vào một dòng chiến dịch (mỗi trang tối đa một lần mỗi phút). */
  prefetchCampaignPage: (kind: 'data' | 'result', campaignId: number, query: Omit<CampaignInputDataPageQuery, 'campaignId'> | Omit<CampaignDetailPageQuery, 'campaignId'>) => Promise<void>
  createCampaignInputData: (data: Partial<CampaignInputData>) => Promise<CampaignInputData>
  createCampaignInputDataBatch: (
    actions: Partial<CampaignInputData>[],
    progressRequestId?: string
  ) => Promise<number>
  updateCampaignInputData: (id: number, updates: Partial<CampaignInputData>) => Promise<void>
  bulkUpdateCampaignInputDataStatus: (campaignId: number, ids: number[], status: Extract<CampaignInputStatus, 'chờ xử lý' | 'tạm dừng'>) => Promise<BulkUpdateCampaignInputDataStatusResult>
  addCampaignInputDataToCampaign: (request: AddCampaignInputDataToCampaignRequest) => Promise<AddCampaignInputDataToCampaignResult>
  addCampaignInputDataRows: (request: AddCampaignInputDataRowsRequest) => Promise<AddCampaignInputDataRowsResult>
  deleteCampaignInputData: (id: number) => Promise<void>
  deleteCampaignInputDataBatch: (ids: number[]) => Promise<BulkDeleteCampaignInputDataResult>

  // Campaign Details (per-milestone log) — status: 'thành công' | 'thất bại' | 'lỗi'
  campaignDetails: CampaignDetail[]
  loadingCampaignDetails: boolean
  loadCampaignDetails: (campaignId: number) => Promise<void>
  campaignDetailPageItems: CampaignDetail[]
  campaignDetailPageTotal: number
  loadingCampaignDetailPage: boolean
  campaignDetailPageCached: boolean
  /** Lỗi của lượt đọc trang kết quả gần nhất (null = đạt); tab Kết quả chạy chỉ hiện khi đang lọc theo hành động. */
  campaignDetailPageError: string | null
  loadCampaignDetailPage: (campaignId: number, query?: Omit<CampaignDetailPageQuery, 'campaignId'>) => Promise<void>

  // Email campaign link tracking
  emailCampaignLinkTrackings: EmailCampaignLinkTrackingSummary[]
  emailCampaignLinkTrackingCampaignId: number | null
  loadingEmailCampaignLinkTrackings: boolean
  loadEmailCampaignLinkTrackings: (campaignId: number) => Promise<void>

  // Campaign run events (fine-grained workflow log)
  campaignRunEvents: CampaignRunEvent[]
  loadingCampaignRunEvents: boolean
  loadCampaignRunEvents: (campaignId: number, options?: CampaignRunEventListOptions) => Promise<void>

  // Linked campaign summaries for find-data source/target tabs
  campaignRelationSummaries: CampaignRelationSummary[]
  loadingCampaignRelationSummaries: boolean
  loadCampaignRelationSummaries: (campaignIds: number[]) => Promise<void>

  // Logs

}

const BULK_CAMPAIGN_STATUS_CONCURRENCY = 10
const CAMPAIGN_CONFIG_CACHE_LIMIT = 12
const CAMPAIGN_LOG_CACHE_LIMIT = 3

const pruneCampaignSnapshotCache = <T>(cache: Record<number, T>, keepId: number, limit: number): void => {
  let excess = Object.keys(cache).length - limit
  if (excess <= 0) return
  for (const idText of Object.keys(cache)) {
    const id = Number(idText)
    if (id === keepId) continue
    delete cache[id]
    excess -= 1
    if (excess <= 0) return
  }
}

const getCampaignUpdatedAtTime = (campaign: Pick<CampaignListItem, 'updatedAt'>): number | null => {
  const time = Date.parse(campaign.updatedAt || '')
  return Number.isFinite(time) ? time : null
}

const isIncomingCampaignOlder = (existing: Pick<CampaignListItem, 'updatedAt'>, incoming: Pick<CampaignListItem, 'updatedAt'>): boolean => {
  const existingTime = getCampaignUpdatedAtTime(existing)
  const incomingTime = getCampaignUpdatedAtTime(incoming)
  if (existingTime === null || incomingTime === null) return false
  return incomingTime < existingTime
}

const mergeCampaignPreservingNewest = (existing: CampaignListItem | undefined, incoming: CampaignListItem): CampaignListItem => {
  if (!existing) return incoming
  if (isIncomingCampaignOlder(existing, incoming)) return existing
  return { ...existing, ...incoming }
}

const mergeLoadedCampaignsPreservingNewest = (current: CampaignListItem[], loaded: CampaignListItem[]): CampaignListItem[] => {
  const currentById = new Map(current.map(campaign => [campaign.id, campaign]))
  return loaded.map(campaign => mergeCampaignPreservingNewest(currentById.get(campaign.id), campaign))
}

const mergeLoadedAccountsPreservingNewest = (current: AutoAccount[], loaded: AutoAccount[]): AutoAccount[] => {
  const currentById = new Map(current.map(account => [account.id, account]))
  return loaded.map(account => {
    const existing = currentById.get(account.id)
    if (!existing) return account
    const existingTime = Date.parse(existing.updatedAt || '')
    const incomingTime = Date.parse(account.updatedAt || '')
    if (!Number.isFinite(existingTime) || !Number.isFinite(incomingTime) || incomingTime >= existingTime) return account
    // A metadata/group/profile change has its own catalog version. Keep that
    // metadata even when a newer status update arrived during the request.
    const result = { ...account }
    const runtimeKeys = ['status', 'loginStatus', 'updatedAt', 'mobileDeviceLastSeenAt', 'mobileDeviceInfo',
      'facebookRandomRunEnabled', 'facebookRandomRunRevision', 'facebookLoginClaimGeneration', 'hasZaloSession', 'zaloSessionUpdatedAt', 'zaloSessionLastVerifiedAt',
      'zaloSessionLastError', 'hasEmailSession', 'emailSessionUpdatedAt', 'emailSessionLastVerifiedAt', 'emailSessionLastError'] as const
    for (const key of runtimeKeys) (result as any)[key] = existing[key]
    return result
  })
}

interface SessionListLoadState {
  operation: Promise<void>
  trailingRequested: boolean
}
let accountMutationRevision = 0
const accountListLoads = new Map<string, SessionListLoadState>()
const campaignListLoads = new Map<string, SessionListLoadState>()
const campaignConfigLoadsInFlight = new Map<number, Promise<CampaignConfig | null>>()
const campaignLogLoadsInFlight = new Map<number, Promise<CampaignHistorySnapshot | null>>()
const campaignConfigInvalidationVersions = new Map<number, number>()
const campaignConfigReadVersions = new Map<number, string>()
const offPageCampaignSignals = new Map<number, string>()
let campaignPageRevision = 0
// Publish source invalidations only after the existing page refresh settles.
// Passive polling and runtime status updates never invalidate source links.
let campaignSourcesInvalidationVersion = 0
const campaignCatalogLoads = new Map<string, Promise<void>>()
let campaignDetailPageRequestVersion = 0
let campaignInputDataRequestVersion = 0
let activeCampaignInputDataQuery: CampaignInputDataPageQuery | null = null
// Trang Data / Kết quả vừa xem: mở lại thì hiện ngay, vẫn đọc lại bản mới. Nạp trước lúc rê chuột còn mới thì khỏi đọc lần hai.
const inputDataPages = new PageCache<CampaignInputDataPageResult>(16)
const detailPages = new PageCache<CampaignDetailPageResult>(16)
const PREFETCH_FRESH_MS = 10_000
const PREFETCH_REPEAT_MS = 60_000
const prefetchedAt = new Map<string, number>()
let storeSessionEpoch = 0

const getStoreAuthScopeKey = (): string | null => {
  const user = useAuthStore.getState().user
  return user ? `${user.organizationId}:${user.staffId}` : null
}

/**
 * Mức ưu tiên (V807) vừa lưu qua form: danh sách chiến dịch đọc nhãn từ bản giữ chung của lượt tình trạng nick, nên đổi
 * ngay ở đó thay vì chờ lượt đọc sau (tối đa 1 lượt/phút, chỉ khi trạng thái chiến dịch đổi). Không gửi mức thì giữ nguyên.
 */
function rememberSavedRunPriority(campaignId: unknown, runPriority: unknown) {
  if (typeof campaignId !== 'number' || !(runPriority === -1 || runPriority === 0 || runPriority === 1)) return
  const user = useAuthStore.getState().user
  if (!user) return
  setStoredRunPriority(`${user.organizationId}:${user.staffId}`, campaignId, runPriority)
}

export const useCampaignStore = create<CampaignStore>((set, get) => ({
  // =========== ACCOUNTS ===========
  accounts: [],
  accountCatalogVersion: undefined,
  accountsReadAt: 0,
  loadingAccounts: false,
  accountGroups: [],
  loadingAccountGroups: false,
  proxies: [],
  loadingProxies: false,

  loadAccounts: (options) => {
    if (!window.electronAPI) return Promise.resolve()
    const authScope = getStoreAuthScopeKey()
    if (!authScope) return Promise.resolve()
    const requestEpoch = storeSessionEpoch
    const loadKey = `${requestEpoch}:${authScope}`
    const existingLoad = accountListLoads.get(loadKey)
    if (existingLoad) {
      existingLoad.trailingRequested ||= options?.invalidate !== false
      return existingLoad.operation
    }
    const silent = options?.silent === true
    if (!silent) set({ loadingAccounts: true })
    const loadState: SessionListLoadState = {
      operation: Promise.resolve(),
      trailingRequested: false
    }
    const operation = (async () => {
      let firstRequest = true
      do {
        loadState.trailingRequested = false
        const revision = accountMutationRevision
        try {
          const snapshot = await window.electronAPI.getDesktopAccountSnapshot(get().accountCatalogVersion)
          if (revision !== accountMutationRevision) { loadState.trailingRequested = true; continue }
          const catalog = snapshot.catalog ?? get().accounts
          const states = new Map(snapshot.states.map(row => [row.id, row]))
          const accounts = catalog.filter(row => states.has(row.id)).map(row => ({ ...row, ...states.get(row.id)! }))
          if (storeSessionEpoch !== requestEpoch || getStoreAuthScopeKey() !== authScope) break
          set(state => ({ accounts: mergeLoadedAccountsPreservingNewest(state.accounts, accounts), accountCatalogVersion: snapshot.version, accountsReadAt: Date.now() }))
        } catch (err) {
          if (storeSessionEpoch === requestEpoch && getStoreAuthScopeKey() === authScope) {
            console.error('Failed to load accounts:', err)
          }
        } finally {
          if (storeSessionEpoch === requestEpoch && getStoreAuthScopeKey() === authScope) set({ accountsReadAt: Date.now() })
          if (
            firstRequest &&
            !silent &&
            storeSessionEpoch === requestEpoch &&
            getStoreAuthScopeKey() === authScope
          ) {
            set({ loadingAccounts: false })
          }
          firstRequest = false
        }
      } while (
        loadState.trailingRequested &&
        storeSessionEpoch === requestEpoch &&
        getStoreAuthScopeKey() === authScope
      )
    })()
    loadState.operation = operation
    accountListLoads.set(loadKey, loadState)
    void operation.finally(() => {
      if (accountListLoads.get(loadKey)?.operation === operation) accountListLoads.delete(loadKey)
    })
    return operation
  },

  createAccount: async (data) => {
    if (!window.electronAPI) throw new Error('API not available')
    const account = await window.electronAPI.createAccount(data)
    await get().loadAccounts({ invalidate: true })
    return account
  },

  updateAccount: async (id, updates) => {
    if (!window.electronAPI) throw new Error('API not available')
    const account = await window.electronAPI.updateAccount(id, updates)
    accountMutationRevision++
    set(state => {
      const index = state.accounts.findIndex(item => item.id === account.id)
      if (index < 0) return { accounts: [account, ...state.accounts] }
      const accounts = state.accounts.slice()
      accounts[index] = {
        ...account,
        hasDisabledActions: account.hasDisabledActions ?? accounts[index].hasDisabledActions
      }
      return { accounts }
    })
    return account
  },

  deleteAccount: async (id) => {
    if (!window.electronAPI) return
    await window.electronAPI.deleteAccount(id)
    await get().loadAccounts({ invalidate: true })
  },

  loadAccountGroups: async (flatformType) => {
    if (!window.electronAPI) return
    const authScope = getStoreAuthScopeKey()
    if (!authScope) return
    const requestEpoch = storeSessionEpoch
    set({ loadingAccountGroups: true })
    try {
      const accountGroups = await window.electronAPI.listAccountGroups(flatformType)
      if (storeSessionEpoch === requestEpoch && getStoreAuthScopeKey() === authScope) {
        set({ accountGroups })
      }
    } catch (err) {
      if (storeSessionEpoch === requestEpoch && getStoreAuthScopeKey() === authScope) {
        console.error('Failed to load account groups:', err)
      }
    } finally {
      if (storeSessionEpoch === requestEpoch && getStoreAuthScopeKey() === authScope) {
        set({ loadingAccountGroups: false })
      }
    }
  },

  createAccountGroup: async (data) => {
    if (!window.electronAPI) throw new Error('API not available')
    const group = await window.electronAPI.createAccountGroup(data)
    await get().loadAccountGroups()
    return group
  },

  updateAccountGroup: async (id, updates) => {
    if (!window.electronAPI) return
    await window.electronAPI.updateAccountGroup(id, updates)
    await get().loadAccountGroups()
    await get().loadAccounts({ invalidate: true })
  },

  deleteAccountGroup: async (id) => {
    if (!window.electronAPI) return
    await window.electronAPI.deleteAccountGroup(id)
    await get().loadAccountGroups()
    await get().loadAccounts({ invalidate: true })
  },

  loadProxies: async () => {
    if (!window.electronAPI) return
    const authScope = getStoreAuthScopeKey()
    if (!authScope) return
    const requestEpoch = storeSessionEpoch
    set({ loadingProxies: true })
    try {
      const proxies = await window.electronAPI.listProxies()
      if (storeSessionEpoch === requestEpoch && getStoreAuthScopeKey() === authScope) {
        set({ proxies })
      }
    } catch (err) {
      if (storeSessionEpoch === requestEpoch && getStoreAuthScopeKey() === authScope) {
        console.error('Failed to load proxies:', err)
      }
    } finally {
      if (storeSessionEpoch === requestEpoch && getStoreAuthScopeKey() === authScope) {
        set({ loadingProxies: false })
      }
    }
  },

  createProxy: async (data) => {
    if (!window.electronAPI) throw new Error('API not available')
    const proxy = await window.electronAPI.createProxy(data)
    await get().loadProxies()
    return proxy
  },

  updateProxy: async (id, updates) => {
    if (!window.electronAPI) return
    await window.electronAPI.updateProxy(id, updates)
    await get().loadProxies()
    await get().loadAccounts({ invalidate: true })
  },

  deleteProxy: async (id) => {
    if (!window.electronAPI) return
    await window.electronAPI.deleteProxy(id)
    await get().loadProxies()
  },

  // =========== CAMPAIGN ACTIONS ===========
  campaignActions: [],
  allCampaignActions: [],

  loadCampaignActions: async () => {
    if (!window.electronAPI) return
    const authScope = getStoreAuthScopeKey()
    if (!authScope) return
    const requestEpoch = storeSessionEpoch
    try {
      const actions = await window.electronAPI.listCampaignActions()
      if (storeSessionEpoch === requestEpoch && getStoreAuthScopeKey() === authScope) {
        set({ campaignActions: actions })
      }
    } catch (err) {
      if (storeSessionEpoch === requestEpoch && getStoreAuthScopeKey() === authScope) {
        console.error('Failed to load campaign actions:', err)
      }
    }
  },

  loadAllCampaignActions: async () => {
    if (!window.electronAPI) return
    const authScope = getStoreAuthScopeKey()
    if (!authScope) return
    const requestEpoch = storeSessionEpoch
    try {
      const actions = await window.electronAPI.getAllCampaignActions()
      if (storeSessionEpoch === requestEpoch && getStoreAuthScopeKey() === authScope) {
        set({ allCampaignActions: actions })
      }
    } catch (err) {
      if (storeSessionEpoch === requestEpoch && getStoreAuthScopeKey() === authScope) {
        console.error('Failed to load all campaign actions:', err)
      }
    }
  },

  createCampaignAction: async (data) => {
    if (!window.electronAPI) throw new Error('API not available')
    const action = await window.electronAPI.createCampaignAction(data)
    await get().loadAllCampaignActions()
    await get().loadCampaignActions()
    return action
  },

  updateCampaignAction: async (id, updates) => {
    if (!window.electronAPI) return
    await window.electronAPI.updateCampaignAction(id, updates)
    await get().loadAllCampaignActions()
    await get().loadCampaignActions()
  },

  deleteCampaignAction: async (id) => {
    if (!window.electronAPI) return
    await window.electronAPI.deleteCampaignAction(id)
    await get().loadAllCampaignActions()
    await get().loadCampaignActions()
  },

  // =========== CAMPAIGNS ===========
  campaigns: [],
  loadingCampaigns: false,
  campaignConfigs: {},
  campaignLogs: {},
  loadingCampaignConfigIds: {},
  loadingCampaignLogIds: {},

  campaignsReadAt: 0,
  campaignPage: null,
  campaignPageQuery: null,
  campaignPageError: '',
  campaignPageActive: false,
  campaignPageDirty: false,
  campaignPageDueAt: 0,
  campaignPageResultKey: '',
  campaignSourcesRevision: 0,
  campaignCatalog: [],
  configureCampaignPage: (query) => {
    const state = get()
    const previous = state.campaignPageQuery
    const key = JSON.stringify(query)
    if (key === JSON.stringify(previous)) return
    // Opening a row already loaded needs its config, not another progress read
    // for the entire page. The next scheduled read includes this pinned ID.
    if (previous && state.campaignPage && state.campaignPageResultKey === JSON.stringify(previous)
      && JSON.stringify({ ...previous, selectedId: query.selectedId }) === key
      && (!query.selectedId || state.campaigns.some(row => row.id === query.selectedId))) {
      set({ campaignPageQuery: query, campaignPageResultKey: key })
      return
    }
    campaignPageRevision++
    set({ campaignPageQuery: query, campaignPageDirty: true, campaignPageDueAt: Date.now() })
    if (state.campaignPageActive && document.visibilityState === 'visible') void get().loadCampaigns({ silent: true })
  },
  setCampaignPageActive: (active) => { set({ campaignPageActive: active }) },
  loadCampaignCatalog: () => {
    const epoch = storeSessionEpoch
    const scope = getStoreAuthScopeKey()
    if (!scope) return Promise.resolve()
    const key = `${epoch}:${scope}`
    const pending = campaignCatalogLoads.get(key)
    if (pending) return pending
    const operation = window.electronAPI.listDesktopCampaignCatalog().then(catalog => {
      if (epoch === storeSessionEpoch && scope === getStoreAuthScopeKey()) set({ campaignCatalog: catalog })
    }).finally(() => { if (campaignCatalogLoads.get(key) === operation) campaignCatalogLoads.delete(key) })
    campaignCatalogLoads.set(key, operation)
    return operation
  },
  loadCampaigns: (options) => {
    if (!window.electronAPI) return Promise.resolve()
    if (!get().campaignPageQuery) return Promise.resolve()
    const authScope = getStoreAuthScopeKey()
    if (!authScope) return Promise.resolve()
    const requestEpoch = storeSessionEpoch
    const loadKey = `${requestEpoch}:${authScope}`
    if (options?.refreshSources) campaignSourcesInvalidationVersion++
    const existingLoad = campaignListLoads.get(loadKey)
    if (existingLoad) {
      existingLoad.trailingRequested ||= options?.passive !== true
      return existingLoad.operation
    }
    const silent = options?.silent === true
    if (!silent) set({ loadingCampaigns: true })
    const loadState: SessionListLoadState = {
      operation: Promise.resolve(),
      trailingRequested: false
    }
    const operation = (async () => {
      let firstRequest = true
      let retriedVisibility = false
      // Chỉ lượt đọc nền đầu tiên (hẹn giờ/sự kiện) được dùng lại số tiến độ; lượt do người dùng gây ra và mọi
      // lượt đọc nối tiếp đều đếm tất cả như trước (docs/DESKTOP_UI_IDLE_READS.md).
      let progressMode: 'reuse' | 'full' = options?.passive === true ? 'reuse' : 'full'
      do {
        loadState.trailingRequested = false
        const revision = campaignPageRevision
        const sourcesRevision = campaignSourcesInvalidationVersion
        try {
          const query = get().campaignPageQuery!
          const queryKey = JSON.stringify(query)
          const recountSeconds = useDesktopPollingStore.getState().settings.progressRecountSeconds ?? 0
          const progress = progressMode
          progressMode = 'full'
          // Khóa tắt (mặc định) thì gọi đúng như trước: một tham số, đếm mọi chiến dịch của trang.
          const page = recountSeconds > 0
            ? await window.electronAPI.getDesktopCampaignPage(query, { progress, recountSeconds })
            : await window.electronAPI.getDesktopCampaignPage(query)
          if (JSON.stringify(get().campaignPageQuery) !== queryKey) { loadState.trailingRequested = true; continue }
          const loaded = [...page.items, ...(page.selected && !page.items.some(row => row.id === page.selected!.id) ? [page.selected] : [])]
          if (storeSessionEpoch !== requestEpoch || getStoreAuthScopeKey() !== authScope) break
          if (page.displaySettings && !acceptCampaignVisibility(page.displaySettings)) {
            if (retriedVisibility) throw new Error('Cấu hình hiển thị đã thay đổi. Vui lòng tải lại danh sách.')
            retriedVisibility = true
            loadState.trailingRequested = true
            continue
          }
          if (page.configVersion && campaignConfigReadVersions.get(page.configVersion.id) !== page.configVersion.version) {
            const { id, version } = page.configVersion
            campaignConfigReadVersions.delete(id); campaignConfigReadVersions.set(id, version)
            campaignConfigInvalidationVersions.set(id, (campaignConfigInvalidationVersions.get(id) || 0) + 1)
            while (campaignConfigReadVersions.size > 64) campaignConfigReadVersions.delete(campaignConfigReadVersions.keys().next().value!)
          }
          set(state => {
            const campaigns = mergeLoadedCampaignsPreservingNewest(state.campaigns, loaded)
            const liveIds = new Set(campaigns.map(campaign => campaign.id))
            const campaignConfigs = { ...state.campaignConfigs }
            const campaignLogs = { ...state.campaignLogs }

            for (const [idText, config] of Object.entries(campaignConfigs)) {
              const id = Number(idText)
              const summary = campaigns.find(campaign => campaign.id === id)
              if (!liveIds.has(id) || (page.configVersion?.id === id && config.readVersion !== page.configVersion.version)) {
                delete campaignConfigs[id]
              } else if (summary) {
                // Runtime fields stay live without invalidating content/settings/images.
                campaignConfigs[id] = { ...config, ...summary }
              }
            }
            for (const idText of Object.keys(campaignLogs)) {
              const id = Number(idText)
              if (!liveIds.has(id)) {
                delete campaignLogs[id]
              }
            }

            return { campaigns, campaignConfigs, campaignLogs, campaignPage: page, campaignPageResultKey: queryKey, campaignSourcesRevision: sourcesRevision, campaignPageError: '', campaignsReadAt: Date.now() }
          })
        } catch (err) {
          if (storeSessionEpoch === requestEpoch && getStoreAuthScopeKey() === authScope) {
            set({ campaignPageError: err instanceof Error ? err.message : 'Không thể tải chiến dịch.' })
            console.error('Failed to load campaign summaries:', err)
          }
        } finally {
          if (storeSessionEpoch === requestEpoch && getStoreAuthScopeKey() === authScope) set({ campaignsReadAt: Date.now(), ...(revision === campaignPageRevision ? { campaignPageDirty: false, campaignPageDueAt: 0 } : {}) })
          if (
            firstRequest &&
            !silent &&
            storeSessionEpoch === requestEpoch &&
            getStoreAuthScopeKey() === authScope
          ) {
            set({ loadingCampaigns: false })
          }
          firstRequest = false
        }
      } while (
        loadState.trailingRequested &&
        storeSessionEpoch === requestEpoch &&
        getStoreAuthScopeKey() === authScope
      )
    })()
    loadState.operation = operation
    campaignListLoads.set(loadKey, loadState)
    void operation.finally(() => {
      if (campaignListLoads.get(loadKey)?.operation === operation) campaignListLoads.delete(loadKey)
    })
    return operation
  },

  loadCampaignConfig: (id, options) => {
    if (!window.electronAPI) return Promise.resolve(null)
    const authScope = getStoreAuthScopeKey()
    if (!authScope) return Promise.resolve(null)
    const requestEpoch = storeSessionEpoch
    const cached = get().campaignConfigs[id]
    if (cached && options?.force !== true) {
      return Promise.resolve(cached)
    }
    const inFlight = campaignConfigLoadsInFlight.get(id)
    if (inFlight) {
      if (options?.force !== true) return inFlight
      return inFlight.catch(() => null).then(() => (
        storeSessionEpoch === requestEpoch && getStoreAuthScopeKey() === authScope
          ? get().loadCampaignConfig(id, { force: true })
          : null
      ))
    }

    set(state => ({
      loadingCampaignConfigIds: { ...state.loadingCampaignConfigIds, [id]: true }
    }))
    const fetchLatestConfig = async (): Promise<CampaignConfig | null> => {
      while (true) {
        const requestInvalidationVersion = campaignConfigInvalidationVersions.get(id) || 0
        let config = await window.electronAPI.getDesktopCampaignConfig(id)
        if (storeSessionEpoch !== requestEpoch || getStoreAuthScopeKey() !== authScope) return null

        // A runtime update may change a non-summary configuration field while
        // this request is in flight. Retry before committing so an old response
        // cannot repopulate the cache after it was invalidated.
        if ((campaignConfigInvalidationVersions.get(id) || 0) !== requestInvalidationVersion) {
          continue
        }

        // State events can land during this read without changing configVersion.
        // Keep those runtime fields without fetching the same config again.
        const summary = get().campaigns.find(campaign => campaign.id === id)
        if (config && summary && isIncomingCampaignOlder(summary, config)) config = { ...config, ...summary }
        set(state => {
          const campaignConfigs = { ...state.campaignConfigs }
          if (config) {
            campaignConfigs[id] = config
            pruneCampaignSnapshotCache(campaignConfigs, id, CAMPAIGN_CONFIG_CACHE_LIMIT)
          } else {
            delete campaignConfigs[id]
          }
          return { campaignConfigs }
        })
        return config
      }
    }
    const operation = fetchLatestConfig()
      .finally(() => {
        if (campaignConfigLoadsInFlight.get(id) !== operation) return
        campaignConfigLoadsInFlight.delete(id)
        set(state => {
          const loadingCampaignConfigIds = { ...state.loadingCampaignConfigIds }
          delete loadingCampaignConfigIds[id]
          return { loadingCampaignConfigIds }
        })
      })
    campaignConfigLoadsInFlight.set(id, operation)
    return operation
  },

  loadCampaignLog: (id, options) => {
    if (!window.electronAPI) return Promise.resolve(null)
    const authScope = getStoreAuthScopeKey()
    if (!authScope) return Promise.resolve(null)
    const requestEpoch = storeSessionEpoch
    const pending = campaignLogLoadsInFlight.get(id)
    if (pending) return pending
    const cached = get().campaignLogs[id]
    if (cached && options?.force !== true && !options?.older) return Promise.resolve(cached)
    set(state => ({ loadingCampaignLogIds: { ...state.loadingCampaignLogIds, [id]: true } }))
    const current = () => storeSessionEpoch === requestEpoch && getStoreAuthScopeKey() === authScope && (options?.current?.() ?? true)
    const operation = readCampaignHistory(id, cached, query => window.electronAPI.getDesktopCampaignLogs(id, query), options?.older, current).then(log => {
      if (!current()) return null
      if (storeSessionEpoch !== requestEpoch || getStoreAuthScopeKey() !== authScope) return null
      set(state => {
        const campaignLogs = { ...state.campaignLogs }
        if (log) { campaignLogs[id] = log; pruneCampaignSnapshotCache(campaignLogs, id, CAMPAIGN_LOG_CACHE_LIMIT) }
        else delete campaignLogs[id]
        return { campaignLogs }
      })
      return log
    }).finally(() => {
      if (campaignLogLoadsInFlight.get(id) !== operation) return
      campaignLogLoadsInFlight.delete(id)
      if (storeSessionEpoch === requestEpoch && getStoreAuthScopeKey() === authScope) set(state => {
        const loadingCampaignLogIds = { ...state.loadingCampaignLogIds }
        delete loadingCampaignLogIds[id]
        return { loadingCampaignLogIds }
      })
    })
    campaignLogLoadsInFlight.set(id, operation)
    return operation
  },

  createCampaign: async (data, options) => {
    if (!window.electronAPI) throw new Error('API not available')
    const campaign = await window.electronAPI.createCampaign(data)
    campaignSourcesInvalidationVersion++
    rememberSavedRunPriority(campaign?.id, (data as { runPriority?: unknown }).runPriority)
    if (options?.refresh !== false) await get().loadCampaigns()
    return campaign
  },

  updateCampaign: async (id, updates, options) => {
    if (!window.electronAPI) return
    const result = await window.electronAPI.updateCampaign(id, updates, options?.requireEditReady, options?.expectedUpdatedAt, options?.retrySmsInputSchedule, options?.expectedEditVersion)
    if ('extraSettings' in updates || 'actionId' in updates) campaignSourcesInvalidationVersion++
    rememberSavedRunPriority(id, (updates as { runPriority?: unknown }).runPriority)
    set(state => {
      const campaignConfigs = { ...state.campaignConfigs }
      const campaignLogs = { ...state.campaignLogs }
      delete campaignConfigs[id]
      delete campaignLogs[id]
      return { campaignConfigs, campaignLogs }
    })
    if (result && 'code' in result && result.code === 'campaign_input_materialization_failed') {
      throw new CampaignConfigSaveError(result)
    }
    if (options?.refresh !== false) await get().loadCampaigns({ silent: true })
  },

  deleteCampaign: async (id) => {
    if (!window.electronAPI) return
    await window.electronAPI.deleteCampaign(id)
    campaignSourcesInvalidationVersion++
    set(state => {
      const campaignConfigs = { ...state.campaignConfigs }
      const campaignLogs = { ...state.campaignLogs }
      delete campaignConfigs[id]
      delete campaignLogs[id]
      return { campaignConfigs, campaignLogs }
    })
    await get().loadCampaigns()
  },

  cloneCampaign: async (id) => {
    if (!window.electronAPI) throw new Error('API not available')
    const cloned = await window.electronAPI.cloneCampaign(id)
    campaignSourcesInvalidationVersion++
    await get().loadCampaigns()
    return cloned
  },

  bulkUpdateCampaignStatus: async (ids, status) => {
    if (!window.electronAPI || ids.length === 0) return
    const api = window.electronAPI
    const results: PromiseSettledResult<unknown>[] = []
    for (let offset = 0; offset < ids.length; offset += BULK_CAMPAIGN_STATUS_CONCURRENCY) {
      const batch = ids.slice(offset, offset + BULK_CAMPAIGN_STATUS_CONCURRENCY)
      results.push(...await Promise.allSettled(
        batch.map(id => api.updateCampaign(id, { status }))
      ))
    }
    set(state => {
      const campaignConfigs = { ...state.campaignConfigs }
      const campaignLogs = { ...state.campaignLogs }
      ids.forEach(id => {
        delete campaignConfigs[id]
        delete campaignLogs[id]
      })
      return { campaignConfigs, campaignLogs }
    })
    await get().loadCampaigns({ silent: true })
    const failed = results.filter((result): result is PromiseRejectedResult => result.status === 'rejected')
    if (failed.length > 0) {
      const firstReason = failed[0].reason
      const firstMessage = firstReason instanceof Error ? firstReason.message : ''
      throw new Error(
        failed.length === 1 && firstMessage
          ? firstMessage
          : `Không thể cập nhật ${failed.length}/${ids.length} chiến dịch.`
      )
    }
  },

  bulkDeleteCampaigns: async (ids) => {
    if (!window.electronAPI || ids.length === 0) return
    const api = window.electronAPI
    await Promise.all(ids.map(id => api.deleteCampaign(id)))
    campaignSourcesInvalidationVersion++
    set(state => {
      const campaignConfigs = { ...state.campaignConfigs }
      const campaignLogs = { ...state.campaignLogs }
      ids.forEach(id => {
        delete campaignConfigs[id]
        delete campaignLogs[id]
      })
      return { campaignConfigs, campaignLogs }
    })
    await get().loadCampaigns()
  },

  upsertCampaign: (signal) => {
    const schedulePage = () => {
      campaignPageRevision++
      set(state => ({ campaignPageDirty: true, campaignPageDueAt: state.campaignPageDueAt || Date.now() + 300 }))
    }
    const id = Number(signal.id)
    if (Number.isSafeInteger(id) && id > 0) {
      if (signal.invalidateConfig === true) {
        campaignSourcesInvalidationVersion++
        campaignConfigInvalidationVersions.set(
          id,
          (campaignConfigInvalidationVersions.get(id) || 0) + 1
        )
        set(state => {
          if (!state.campaignConfigs[id]) return state
          const campaignConfigs = { ...state.campaignConfigs }
          delete campaignConfigs[id]
          return { campaignConfigs }
        })
      }

      const existing = get().campaigns.find(campaign => campaign.id === id)
      if (existing) {
        offPageCampaignSignals.delete(id)
        const stateChanged = signal.invalidateConfig === true || (['status', 'note', 'schedule', 'lastRunAt'] as const)
          .some(key => key in signal && (signal[key] ?? null) !== (existing[key] ?? null))
        const incomingUpdatedAt = typeof signal.updatedAt === 'string' ? signal.updatedAt : undefined
        const incomingTime = Date.parse(incomingUpdatedAt || '')
        const existingTime = Date.parse(existing.updatedAt || '')
        if (!Number.isFinite(incomingTime) || !Number.isFinite(existingTime) || incomingTime >= existingTime) {
          set(state => {
            const campaignConfigs = { ...state.campaignConfigs }
            const cachedConfig = campaignConfigs[id]
            if (cachedConfig) {
              campaignConfigs[id] = {
                ...cachedConfig,
                ...(incomingUpdatedAt ? { updatedAt: incomingUpdatedAt } : {}),
                ...(typeof signal.status === 'string' ? { status: signal.status } : {}),
                ...('note' in signal ? { note: signal.note ?? null } : {}),
                ...('schedule' in signal ? { schedule: signal.schedule ?? undefined } : {}),
                ...('lastRunAt' in signal ? { lastRunAt: signal.lastRunAt ?? null } : {})
              }
            }
            return {
              campaignConfigs,
              campaigns: state.campaigns.map(campaign => campaign.id === id
                ? {
                  ...campaign,
                  ...(incomingUpdatedAt ? { updatedAt: incomingUpdatedAt } : {}),
                  ...(typeof signal.status === 'string' ? { status: signal.status } : {}),
                  ...('note' in signal ? { note: signal.note ?? null } : {}),
                  ...('schedule' in signal ? { schedule: signal.schedule ?? undefined } : {}),
                  ...('lastRunAt' in signal ? { lastRunAt: signal.lastRunAt ?? null } : {})
                }
                : campaign)
            }
          })
        }
        if (stateChanged) schedulePage()
        return
      }
      // A log append may repeat the same status for a campaign outside the
      // current page. Remember only small state signatures, never its payload.
      const stateFields = ['status', 'note', 'schedule', 'lastRunAt'] as const
      if (stateFields.some(key => key in signal) && signal.invalidateConfig !== true) {
        const key = JSON.stringify(stateFields.map(field => [field, field in signal, signal[field] ?? null]))
        if (offPageCampaignSignals.get(id) === key) return
        offPageCampaignSignals.delete(id)
        offPageCampaignSignals.set(id, key)
        if (offPageCampaignSignals.size > 1000) offPageCampaignSignals.delete(offPageCampaignSignals.keys().next().value!)
      }
    }
    schedulePage()
  },

  resetCampaignSession: () => {
    storeSessionEpoch += 1
    accountListLoads.clear()
    campaignListLoads.clear()
    campaignConfigLoadsInFlight.clear()
    campaignLogLoadsInFlight.clear()
    campaignConfigInvalidationVersions.clear()
    campaignConfigReadVersions.clear()
    campaignPageRevision++
    campaignSourcesInvalidationVersion = 0
    offPageCampaignSignals.clear()
    campaignCatalogLoads.clear()
    campaignDetailPageRequestVersion += 1
    campaignInputDataRequestVersion += 1
    activeCampaignInputDataQuery = null
    inputDataPages.clear()
    detailPages.clear()
    prefetchedAt.clear()
    set({
      accounts: [],
      accountCatalogVersion: undefined,
      accountsReadAt: 0,
      campaignsReadAt: 0,
      campaignPage: null,
      campaignPageQuery: null,
      campaignPageError: '',
      campaignPageActive: false,
      campaignPageDirty: false,
      campaignPageDueAt: 0,
      campaignPageResultKey: '',
      campaignSourcesRevision: 0,
      campaignCatalog: [],
      loadingAccounts: false,
      accountGroups: [],
      loadingAccountGroups: false,
      proxies: [],
      loadingProxies: false,
      campaignActions: [],
      allCampaignActions: [],
      campaigns: [],
      loadingCampaigns: false,
      campaignConfigs: {},
      campaignLogs: {},
      loadingCampaignConfigIds: {},
      loadingCampaignLogIds: {},
      selectedCampaignId: null,
      campaignInputs: [],
      loadingCampaignInputs: false,
      campaignInputData: [],
      campaignInputDataTotal: 0,
      loadingCampaignInputData: false,
      campaignInputDataCached: false,
      campaignDetails: [],
      loadingCampaignDetails: false,
      campaignDetailPageItems: [],
      campaignDetailPageTotal: 0,
      loadingCampaignDetailPage: false,
      campaignDetailPageCached: false,
      campaignDetailPageError: null,
      emailCampaignLinkTrackings: [],
      emailCampaignLinkTrackingCampaignId: null,
      loadingEmailCampaignLinkTrackings: false,
      campaignRunEvents: [],
      loadingCampaignRunEvents: false,
      campaignRelationSummaries: [],
      loadingCampaignRelationSummaries: false
    })
    useCampaignLogStore.getState().clear()
  },

  // =========== SELECTION ===========
  selectedCampaignId: null,

  setSelectedCampaignId: (id) => {
    set({ selectedCampaignId: id })
    if (id) get().loadCampaignInputData(id)
  },

  // =========== CAMPAIGN INPUTS ===========
  campaignInputs: [],
  loadingCampaignInputs: false,

  loadCampaignInputs: async (campaignId) => {
    if (!window.electronAPI) return
    set({ loadingCampaignInputs: true })
    try {
      const inputs = await window.electronAPI.listCampaignInputs(campaignId)
      set({ campaignInputs: inputs })
    } catch (err) {
      console.error('Failed to load campaign inputs:', err)
    } finally {
      set({ loadingCampaignInputs: false })
    }
  },

  createCampaignInput: async (data) => {
    if (!window.electronAPI) throw new Error('API not available')
    const input = await window.electronAPI.createCampaignInput(data)
    const { selectedCampaignId } = get()
    if (selectedCampaignId) await get().loadCampaignInputs(selectedCampaignId)
    return input
  },

  updateCampaignInput: async (id, updates) => {
    if (!window.electronAPI) return
    await window.electronAPI.updateCampaignInput(id, updates)
    const { selectedCampaignId } = get()
    if (selectedCampaignId) await get().loadCampaignInputs(selectedCampaignId)
  },

  deleteCampaignInput: async (id) => {
    if (!window.electronAPI) return
    await window.electronAPI.deleteCampaignInput(id)
    const { selectedCampaignId } = get()
    if (selectedCampaignId) await get().loadCampaignInputs(selectedCampaignId)
  },

  // =========== CAMPAIGN INPUT DATA ===========
  campaignInputData: [],
  campaignInputDataTotal: 0,
  loadingCampaignInputData: false,
  campaignInputDataCached: false,

  loadCampaignInputData: async (campaignId, query = {}) => {
    if (!window.electronAPI) return
    const requestVersion = ++campaignInputDataRequestVersion
    const resolvedQuery: CampaignInputDataPageQuery = {
      campaignId,
      offset: 0,
      limit: 100,
      ...query
    }
    activeCampaignInputDataQuery = resolvedQuery
    const pageKey = pageCacheKey(campaignId, resolvedQuery)
    const cached = inputDataPages.get(pageKey)
    set(cached
      ? { campaignInputDataCached: true, campaignInputData: cached.value.items, campaignInputDataTotal: cached.value.total }
      : { campaignInputDataCached: false })
    if (cached && monotonicNow() - (prefetchedAt.get(`data:${pageKey}`) ?? Number.NEGATIVE_INFINITY) < PREFETCH_FRESH_MS) {
      prefetchedAt.delete(`data:${pageKey}`)
      set({ loadingCampaignInputData: false })
      return
    }
    set({ loadingCampaignInputData: true })
    try {
      const page = await window.electronAPI.listCampaignInputDataPage(resolvedQuery)
      inputDataPages.set(pageKey, page)
      if (requestVersion === campaignInputDataRequestVersion) {
        set({ campaignInputData: page.items, campaignInputDataTotal: page.total })
      }
    } catch (err) {
      console.error('Failed to load campaign input data:', err)
      if (requestVersion === campaignInputDataRequestVersion) {
        set({ campaignInputData: [], campaignInputDataTotal: 0 })
      }
    } finally {
      if (requestVersion === campaignInputDataRequestVersion) {
        set({ loadingCampaignInputData: false })
      }
    }
  },

  prefetchCampaignPage: async (kind, campaignId, query) => {
    if (!window.electronAPI) return
    const resolvedQuery = { campaignId, offset: 0, limit: 100, ...query }
    const key = pageCacheKey(campaignId, resolvedQuery)
    const stamp = `${kind}:${key}`
    const pages = kind === 'data' ? inputDataPages : detailPages
    const cached = pages.get(key)
    if (cached && monotonicNow() - cached.at < PREFETCH_REPEAT_MS) return
    if (prefetchedAt.size > 200) prefetchedAt.clear()
    const requestEpoch = storeSessionEpoch
    try {
      const page = kind === 'data'
        ? await window.electronAPI.listCampaignInputDataPage(resolvedQuery as CampaignInputDataPageQuery)
        : await window.electronAPI.listCampaignDetailsPage(resolvedQuery as CampaignDetailPageQuery)
      if (storeSessionEpoch !== requestEpoch) return
      pages.set(key, page as any)
      prefetchedAt.set(stamp, monotonicNow())
    } catch { /* Nạp trước hỏng thì lúc mở vẫn đọc như thường. */ }
  },

  refreshCampaignInputData: async (campaignId) => {
    inputDataPages.drop(`${campaignId}:`)
    const activeQuery = activeCampaignInputDataQuery
    const { campaignId: _campaignId, ...query } = activeQuery?.campaignId === campaignId
      ? activeQuery
      : { campaignId }
    await get().loadCampaignInputData(campaignId, query)
  },

  createCampaignInputData: async (data) => {
    if (!window.electronAPI) throw new Error('API not available')
    const action = await window.electronAPI.createCampaignInputData(data)
    inputDataPages.clear()
    const { selectedCampaignId } = get()
    if (selectedCampaignId) {
      const activeQuery = activeCampaignInputDataQuery
      const { campaignId: _campaignId, ...query } = activeQuery?.campaignId === selectedCampaignId
        ? activeQuery
        : { campaignId: selectedCampaignId }
      await get().loadCampaignInputData(selectedCampaignId, query)
    }
    return action
  },

  createCampaignInputDataBatch: async (actions, progressRequestId) => {
    if (!window.electronAPI) throw new Error('API not available')
    const insertedCount = await window.electronAPI.createCampaignInputDataBatch(actions, progressRequestId)
    inputDataPages.clear()
    const { selectedCampaignId } = get()
    if (selectedCampaignId) {
      const activeQuery = activeCampaignInputDataQuery
      const { campaignId: _campaignId, ...query } = activeQuery?.campaignId === selectedCampaignId
        ? activeQuery
        : { campaignId: selectedCampaignId }
      await get().loadCampaignInputData(selectedCampaignId, query)
    }
    return insertedCount
  },

  updateCampaignInputData: async (id, updates) => {
    if (!window.electronAPI) return
    await window.electronAPI.updateCampaignInputData(id, updates)
    inputDataPages.clear()
    const { selectedCampaignId } = get()
    if (selectedCampaignId) {
      const activeQuery = activeCampaignInputDataQuery
      const { campaignId: _campaignId, ...query } = activeQuery?.campaignId === selectedCampaignId
        ? activeQuery
        : { campaignId: selectedCampaignId }
      await get().loadCampaignInputData(selectedCampaignId, query)
    }
  },

  bulkUpdateCampaignInputDataStatus: async (campaignId, ids, status) => {
    if (!window.electronAPI) throw new Error('API not available')
    const result = await window.electronAPI.bulkUpdateCampaignInputDataStatus(campaignId, ids, status)
    inputDataPages.clear()
    const activeQuery = activeCampaignInputDataQuery
    const { campaignId: _campaignId, ...query } = activeQuery?.campaignId === campaignId
      ? activeQuery
      : { campaignId }
    await get().loadCampaignInputData(campaignId, query)
    return result
  },

  addCampaignInputDataToCampaign: async (request) => {
    if (!window.electronAPI) throw new Error('API not available')
    const result = await window.electronAPI.addCampaignInputDataToCampaign(request)
    inputDataPages.clear()
    await get().loadCampaigns()
    const { selectedCampaignId } = get()
    if (selectedCampaignId) {
      const activeQuery = activeCampaignInputDataQuery
      const { campaignId: _campaignId, ...query } = activeQuery?.campaignId === selectedCampaignId
        ? activeQuery
        : { campaignId: selectedCampaignId }
      await get().loadCampaignInputData(selectedCampaignId, query)
    }
    return result
  },

  addCampaignInputDataRows: async (request) => {
    if (!window.electronAPI) throw new Error('API not available')
    const result = await window.electronAPI.addCampaignInputDataRows(request)
    inputDataPages.clear()
    await get().loadCampaigns()
    const { selectedCampaignId } = get()
    if (selectedCampaignId) {
      const activeQuery = activeCampaignInputDataQuery
      const { campaignId: _campaignId, ...query } = activeQuery?.campaignId === selectedCampaignId
        ? activeQuery
        : { campaignId: selectedCampaignId }
      await get().loadCampaignInputData(selectedCampaignId, query)
    }
    return result
  },

  deleteCampaignInputData: async (id) => {
    if (!window.electronAPI) return
    await window.electronAPI.deleteCampaignInputData(id)
    inputDataPages.clear()
    const { selectedCampaignId } = get()
    if (selectedCampaignId) {
      const activeQuery = activeCampaignInputDataQuery
      const { campaignId: _campaignId, ...query } = activeQuery?.campaignId === selectedCampaignId
        ? activeQuery
        : { campaignId: selectedCampaignId }
      await get().loadCampaignInputData(selectedCampaignId, query)
    }
  },

  deleteCampaignInputDataBatch: async (ids) => {
    if (!window.electronAPI) throw new Error('API not available')
    const result = await window.electronAPI.deleteCampaignInputDataBatch(ids)
    inputDataPages.clear()
    const { selectedCampaignId } = get()
    if (selectedCampaignId) {
      const activeQuery = activeCampaignInputDataQuery
      const { campaignId: _campaignId, ...query } = activeQuery?.campaignId === selectedCampaignId
        ? activeQuery
        : { campaignId: selectedCampaignId }
      await get().loadCampaignInputData(selectedCampaignId, query)
    }
    return result
  },

  // =========== CAMPAIGN DETAILS ===========
  campaignDetails: [],
  loadingCampaignDetails: false,
  campaignDetailPageItems: [],
  campaignDetailPageTotal: 0,
  loadingCampaignDetailPage: false,
  campaignDetailPageCached: false,
  campaignDetailPageError: null,

  loadCampaignDetails: async (campaignId) => {
    if (!window.electronAPI) return
    set({ loadingCampaignDetails: true })
    try {
      const actions = await window.electronAPI.listCampaignDetailsByCampaign(campaignId)
      set({ campaignDetails: actions })
    } catch (err) {
      console.error('Failed to load campaign details:', err)
    } finally {
      set({ loadingCampaignDetails: false })
    }
  },

  loadCampaignDetailPage: async (campaignId, query = {}) => {
    if (!window.electronAPI) return
    const requestVersion = ++campaignDetailPageRequestVersion
    const resolvedQuery: CampaignDetailPageQuery = { campaignId, offset: 0, limit: 100, ...query }
    const pageKey = pageCacheKey(campaignId, resolvedQuery)
    const cached = detailPages.get(pageKey)
    set(cached
      ? { campaignDetailPageCached: true, campaignDetailPageItems: cached.value.items, campaignDetailPageTotal: cached.value.total, campaignDetailPageError: null }
      : { campaignDetailPageCached: false })
    if (cached && monotonicNow() - (prefetchedAt.get(`result:${pageKey}`) ?? Number.NEGATIVE_INFINITY) < PREFETCH_FRESH_MS) {
      prefetchedAt.delete(`result:${pageKey}`)
      set({ loadingCampaignDetailPage: false })
      return
    }
    set({ loadingCampaignDetailPage: true })
    try {
      const page = await window.electronAPI.listCampaignDetailsPage(resolvedQuery)
      detailPages.set(pageKey, page)
      if (requestVersion === campaignDetailPageRequestVersion) {
        set({ campaignDetailPageItems: page.items, campaignDetailPageTotal: page.total, campaignDetailPageError: null })
      }
    } catch (err) {
      console.error('Failed to load campaign detail page:', err)
      if (requestVersion === campaignDetailPageRequestVersion) {
        set({
          campaignDetailPageItems: [], campaignDetailPageTotal: 0,
          campaignDetailPageError: err instanceof Error ? err.message : String(err)
        })
      }
    } finally {
      if (requestVersion === campaignDetailPageRequestVersion) {
        set({ loadingCampaignDetailPage: false })
      }
    }
  },

  // =========== EMAIL CAMPAIGN LINK TRACKINGS ===========
  emailCampaignLinkTrackings: [],
  emailCampaignLinkTrackingCampaignId: null,
  loadingEmailCampaignLinkTrackings: false,

  loadEmailCampaignLinkTrackings: async (campaignId) => {
    if (!window.electronAPI) return
    set({
      emailCampaignLinkTrackings: [],
      emailCampaignLinkTrackingCampaignId: campaignId,
      loadingEmailCampaignLinkTrackings: true
    })
    try {
      const links = await window.electronAPI.listEmailCampaignLinkTrackings(campaignId)
      if (get().emailCampaignLinkTrackingCampaignId === campaignId) {
        set({ emailCampaignLinkTrackings: links })
      }
    } catch (err) {
      console.error('Failed to load email campaign link trackings:', err)
    } finally {
      if (get().emailCampaignLinkTrackingCampaignId === campaignId) {
        set({ loadingEmailCampaignLinkTrackings: false })
      }
    }
  },

  // =========== CAMPAIGN RUN EVENTS ===========
  campaignRunEvents: [],
  loadingCampaignRunEvents: false,

  loadCampaignRunEvents: async (campaignId, options) => {
    if (!window.electronAPI) return
    set({ loadingCampaignRunEvents: true })
    try {
      const events = await window.electronAPI.listCampaignRunEventsByCampaign(campaignId, options)
      set({ campaignRunEvents: events })
    } catch (err) {
      console.error('Failed to load campaign run events:', err)
    } finally {
      set({ loadingCampaignRunEvents: false })
    }
  },

  // =========== LINKED CAMPAIGN SUMMARIES ===========
  campaignRelationSummaries: [],
  loadingCampaignRelationSummaries: false,

  loadCampaignRelationSummaries: async (campaignIds) => {
    if (!window.electronAPI) return
    const ids = Array.from(new Set(campaignIds.map(id => Number(id)).filter(id => Number.isFinite(id) && id > 0)))
    if (ids.length === 0) {
      set({ campaignRelationSummaries: [], loadingCampaignRelationSummaries: false })
      return
    }

    set({ loadingCampaignRelationSummaries: true })
    try {
      const summaries = await window.electronAPI.listCampaignRelationSummaries(ids)
      set({ campaignRelationSummaries: summaries })
    } catch (err) {
      console.error('Failed to load campaign relation summaries:', err)
      set({ campaignRelationSummaries: [] })
    } finally {
      set({ loadingCampaignRelationSummaries: false })
    }
  },

}))

useAuthStore.subscribe((state, previousState) => {
  const nextScope = state.user ? `${state.user.organizationId}:${state.user.staffId}` : null
  const previousScope = previousState.user
    ? `${previousState.user.organizationId}:${previousState.user.staffId}`
    : null
  if (nextScope !== previousScope) useCampaignStore.getState().resetCampaignSession()
})
