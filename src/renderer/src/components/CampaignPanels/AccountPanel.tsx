import FacebookRandomRunConfigModal from './FacebookRandomRunConfigModal'
import WebEnrichmentModal from './WebEnrichmentModal'
import { useWebEnrichmentState } from '../../hooks/useWebEnrichmentState'
import { useState, useEffect, useMemo, useRef } from 'react'
import { ChevronsLeft, ExternalLink, FolderCog, Layers, Loader2, MoreVertical, Play, Plus, Search, ServerCog, SlidersHorizontal, X } from 'lucide-react'
import { useCampaignStore } from '../../stores/campaignStore'
import { useShallow } from 'zustand/react/shallow'
import { useAuthStore } from '../../stores/authStore'
import { AutoAccount, ZaloLoginQrEvent, EmailAccountConfig, type CampaignConfig } from '../../../../shared/types'

const EMPTY_EMAIL_CONFIG: EmailAccountConfig = {
  brandName: '', host: 'smtp.gmail.com', port: 587, secure: false, user: '', pass: '', fromEmail: '', replyTo: '', cc: ''
}
const ZALO_QR_TTL_MS = 100_000
// The Business page the Page inbox scan reads; Facebook asks for the
// verification code here before the scan can get its token.
const FACEBOOK_BUSINESS_VERIFY_URL = 'https://business.facebook.com/content_management'

import AccountContextMenu from './AccountContextMenu'
import FacebookImportModal from './FacebookImportModal'
import FacebookCredentialsModal from './FacebookCredentialsModal'
import AccountInfoModal from './AccountInfoModal'
import AccountGroupAssignModal from './AccountGroupAssignModal'
import AccountGroupManagerModal from './AccountGroupManagerModal'
import ProxyManagerModal from './ProxyManagerModal'
import ProxySearchSelect from './ProxySearchSelect'
import { AccountLoadTags } from '../AccountLoad/AccountLoadTags'
import { useAccountCampaignLoad } from '../../hooks/useAccountCampaignLoad'
import { ACCOUNT_LOAD_FREE_LABEL, ACCOUNT_LOAD_OVERLAP_FILTER, accountLoadKind, accountOverlapCount } from '../../../../shared/accountCampaignLoadView'
import { useUiStore } from '../../stores/uiStore'
import { canUsePlatform, getFirstAllowedPlatform } from '../../utils/entitlements'
import { getAccountPlatformLabel, isZaloServerAccount, isZaloWebAccount } from '../../utils/accountLabels'
import { LISTING_SITE_LABELS, LISTING_SITES_READY, isListingSite, type ListingSite } from '../../../../shared/listingPost'
import { websiteLoginCheckText } from '../../../../shared/listingPostReview'
import { tiktokCaptchaHelpText } from '../../../../shared/tiktok'
import { WEB_SCAN_SITES, type WebScanSite } from '../../../../shared/webScan'
import { useZaloServerOperationState } from '../../hooks/useZaloServerOperationState'
import type { ZaloServerOperationSnapshot } from '../../../../shared/zaloServerProtocol'
import { campaignHasLocalOnlyMedia } from './localCampaignMedia'
import {
  ACCOUNT_LIST_ACTIVITY_SORTS, ACCOUNT_LIST_LOGIN_FILTERS, ACCOUNT_LIST_PLATFORMS, ACCOUNT_LIST_RUN_FILTERS, ACCOUNT_LIST_SORTS,
  ACCOUNT_LIST_TEXT, DEFAULT_ACCOUNT_LIST_FILTERS, DEFAULT_ACCOUNT_LIST_VIEW, accountListStorageKey, accountPlatformOf,
  accountTimeLine, buildAccountListGroups, countActiveAccountFilters, effectiveAccountSort, isAccountLoggedIn, matchesAccountLoginFilter,
  matchesAccountRunFilter, parseAccountListView, serializeAccountListView,
  type AccountListFilters, type AccountListView, type AccountLoginFilter, type AccountPlatformFilter, type AccountRunFilter, type AccountSortKey
} from '../../../../shared/accountListView'

interface AccountPanelProps {
  editAccountRequest?: { accountId: number; requestId: number } | null
  onAccountFormClosed?: () => void
  onNavigateToBrowser?: (request: { accountId: number; reloadAfterOpen?: boolean; openUrl?: string }) => void
  onFilterCampaigns?: (accountId: number | null) => void
  onOpenRandomPlan: (accountId: number) => void
  /**
   * returnFilter: bấm đúp ở khung bên trái (lần bấm đầu đã lọc theo tài khoản này) mang bộ lọc trước lần bấm đó, để nút
   * "Quay lại chiến dịch …" trả danh sách về như cũ. Không có = mở từ chỗ khác, không đổi bộ lọc khi quay lại.
   */
  onOpenAccountInfo: (accountId: number, returnFilter?: { filterAccountId: number | null }) => void
  /**
   * Khung bên trái của giao diện mới (như panel Tài khoản của Web): bấm tài khoản để lọc chiến dịch, bấm đúp xem thông tin,
   * nút ⋮ mở menu, nút việc cần làm trên thẻ. Tìm, lọc, sắp xếp và cách xếp nhóm giữ nguyên như giao diện cũ. Không truyền = giao diện cũ.
   */
  side?: AccountPanelSide
}

export interface AccountPanelSide {
  filterAccountId: number | null
  onCollapse: () => void
  onOpenCampaign?: (campaignId: number) => void
}

type AccountVisualState = 'ready' | 'running' | 'blocked' | 'restricted' | 'disabled' | 'default'

// Bộ lọc + cách sắp cột tài khoản lưu theo tổ chức / nhân viên trên máy này (phương án mục 2.4).
const readAccountListView = (key: string | null): AccountListView => {
  if (!key) return DEFAULT_ACCOUNT_LIST_VIEW
  try { return parseAccountListView(window.localStorage.getItem(key)) } catch { return DEFAULT_ACCOUNT_LIST_VIEW }
}
const writeAccountListView = (key: string | null, view: AccountListView) => {
  if (!key) return
  try { window.localStorage.setItem(key, serializeAccountListView(view)) } catch { /* Không lưu được thì lần sau về mặc định. */ }
}

const getAccountVisualState = (account: AutoAccount): AccountVisualState => {
  if (account.status === 'đang chạy') return 'running'
  if (!account.isActive) return 'disabled'
  if (account.loginStatus === 'checkpoint' || account.hasDisabledActions) return 'restricted'
  if (account.status === 'tạm dừng') return 'blocked'
  if (account.flatformType !== 'sms' && account.loginStatus !== 'đã đăng nhập') return 'blocked'
  if (account.status === 'chờ xử lý') return 'ready'
  return 'default'
}

const getErrorMessage = (err: unknown, fallback: string) => {
  const rawMessage = err instanceof Error
    ? err.message
    : typeof err === 'object' && err && 'message' in err
      ? String((err as { message?: unknown }).message || '')
      : ''

  const message = rawMessage
    .replace(/^Error invoking remote method '[^']+':\s*/i, '')
    .replace(/^Error:\s*/i, '')
    .trim()

  if (message) return message
  if (typeof err === 'object' && err && 'message' in err) {
    return String((err as { message?: unknown }).message || fallback)
  }
  return fallback
}

const normalizeEmailConfig = (config?: Partial<EmailAccountConfig> | null): EmailAccountConfig => {
  const merged = { ...EMPTY_EMAIL_CONFIG, ...(config || {}) }
  const secure = merged.secure === true
  const port = Math.floor(Number(merged.port))
  return {
    brandName: String(merged.brandName || '').trim(),
    host: String(merged.host || '').trim(),
    port: Number.isFinite(port) && port > 0 ? port : (secure ? 465 : 587),
    secure,
    user: String(merged.user || '').trim(),
    pass: String(merged.pass ?? ''),
    fromEmail: String(merged.fromEmail || '').trim(),
    replyTo: String(merged.replyTo || '').trim(),
    cc: String(merged.cc || '').trim()
  }
}

const areEmailConfigsEqual = (
  left: EmailAccountConfig | null,
  right: EmailAccountConfig | null
): boolean => {
  if (!left || !right) return false
  const a = normalizeEmailConfig(left)
  const b = normalizeEmailConfig(right)
  return (
    a.brandName === b.brandName &&
    a.host === b.host &&
    a.port === b.port &&
    a.secure === b.secure &&
    a.user === b.user &&
    a.pass === b.pass &&
    a.fromEmail === b.fromEmail &&
    a.replyTo === b.replyTo &&
    a.cc === b.cc
  )
}

const formatQrRemaining = (seconds: number): string => {
  const safeSeconds = Math.max(0, Math.floor(seconds))
  const minutes = Math.floor(safeSeconds / 60)
  const restSeconds = safeSeconds % 60
  return `${String(minutes).padStart(2, '0')}:${String(restSeconds).padStart(2, '0')}`
}

const QR_EVENT_STATUSES = new Set<ZaloLoginQrEvent['status']>([
  'qr', 'expired', 'scanned', 'declined', 'success', 'cancelled', 'error'
])

const mapServerQrOperation = (operation: ZaloServerOperationSnapshot): ZaloLoginQrEvent | null => {
  if (!operation.accountId) return null
  const result = operation.result && typeof operation.result === 'object' && !Array.isArray(operation.result)
    ? operation.result as Record<string, unknown>
    : {}
  const resultStatus = String(result.status || '') as ZaloLoginQrEvent['status']
  const status = QR_EVENT_STATUSES.has(resultStatus)
    ? resultStatus
    : operation.status === 'completed'
      ? 'success'
      : operation.status === 'cancelled'
        ? 'cancelled'
        : operation.status === 'failed'
          ? 'error'
          : 'qr'
  return {
    accountId: operation.accountId,
    operationId: operation.operationId,
    status,
    message: typeof result.message === 'string'
      ? result.message
      : operation.error || (operation.status === 'running' ? 'Đang chờ trạng thái đăng nhập Zalo...' : undefined),
    qrImage: typeof result.qrImage === 'string' ? result.qrImage : undefined,
    displayName: typeof result.displayName === 'string' ? result.displayName : undefined,
    avatarUrl: typeof result.avatarUrl === 'string' ? result.avatarUrl : undefined
  }
}

/** Câu cho khách của tài khoản Website theo trang (bản thiết kế "Tài khoản theo trang"). */
/** Thứ tự nhóm loại tài khoản trên trang Tài khoản (như danh sách loại của form thêm tài khoản); Website theo trang đứng sau. */
const ACCOUNT_TYPE_GROUP_ORDER = ['facebook', 'zalo_qr', 'zalo_web', 'zalo_server', 'email', 'sms', 'tiktok']

export const WEBSITE_ACCOUNT_TEXT = {
  post: 'Đăng tin',
  findData: 'Tìm data',
  noLogin: 'Không cần đăng nhập',
  empty: 'Chưa có tài khoản. Bấm nút + (Thêm tài khoản) rồi chọn trang.'
} as const

export default function AccountPanel({ editAccountRequest, onAccountFormClosed, onNavigateToBrowser, onFilterCampaigns, onOpenAccountInfo, onOpenRandomPlan, side }: AccountPanelProps) {
  const [randomConfig, setRandomConfig] = useState<{ account: AutoAccount; enable: boolean } | null>(null)
  const toggleRandom = async (account: AutoAccount) => {
    try {
      const settings = await window.electronAPI.facebookRandomRun.get(account.id)
      if (!settings.enabled && !settings.config) { setRandomConfig({ account, enable: true }); return }
      await window.electronAPI.facebookRandomRun.toggle(account.id, !settings.enabled, settings.config?.revision ?? 0)
      await loadAccounts()
    } catch (error) { useUiStore.getState().showAlert(getErrorMessage(error, 'Không thể đổi chế độ chạy ngẫu nhiên.'), 'error') }
  }
  const {
    accounts,
    campaignPage,
    accountGroups,
    proxies,
    loadAccounts,
    loadAccountGroups,
    loadProxies,
    createAccount,
    updateAccount,
    deleteAccount,
    createAccountGroup,
    updateAccountGroup,
    deleteAccountGroup,
    createProxy,
    updateProxy,
    deleteProxy
  } = useCampaignStore(useShallow(state => ({ accounts: state.accounts, campaignPage: state.campaignPage, accountGroups: state.accountGroups, proxies: state.proxies, loadAccounts: state.loadAccounts, loadAccountGroups: state.loadAccountGroups, loadProxies: state.loadProxies, createAccount: state.createAccount, updateAccount: state.updateAccount, deleteAccount: state.deleteAccount, createAccountGroup: state.createAccountGroup, updateAccountGroup: state.updateAccountGroup, deleteAccountGroup: state.deleteAccountGroup, createProxy: state.createProxy, updateProxy: state.updateProxy, deleteProxy: state.deleteProxy })))
  const authUser = useAuthStore(state => state.user)
  const entitlements = authUser?.entitlements
  const zaloAccountCapabilities = authUser?.zaloAccountCapabilities
  const canUseFacebookAccount = canUsePlatform('facebook', entitlements)
  const canUseZaloFeature = canUsePlatform('zalo', entitlements)
  const canUseZaloQr = zaloAccountCapabilities?.qr === true
  const canUseZaloWeb = zaloAccountCapabilities?.web === true
  const canUseZaloServer = zaloAccountCapabilities?.server === true
  const hasZaloServerAccounts = accounts.some(isZaloServerAccount)
  const serverOperationState = useZaloServerOperationState(hasZaloServerAccounts)
  const canUseEmailFeature = canUsePlatform('email', entitlements)
  const canUseWebAccount = authUser?.webScanEnabled === true
  // V738: tài khoản Website theo trang BĐS (đăng tin), theo web_post.campaigns.
  const canUseListingAccount = authUser?.webPostEnabled === true
  // V758: tài khoản TikTok theo tiktok.campaigns.
  const canUseTiktokAccount = authUser?.tiktokEnabled === true
  const allowedAccountPlatforms = useMemo(
    () => ['facebook', 'zalo', 'email', 'web', 'tiktok'].filter(platform => canUsePlatform(platform, entitlements)),
    [entitlements, authUser?.webScanEnabled, authUser?.webPostEnabled, authUser?.tiktokEnabled]
  )
  const defaultAccountPlatform = getFirstAllowedPlatform(entitlements)
  const [showForm, setShowForm] = useState(false)
  const [showFacebookImport, setShowFacebookImport] = useState(false)
  const [facebookCredentialsAccount, setFacebookCredentialsAccount] = useState<AutoAccount | null>(null)
  const [showGroupManager, setShowGroupManager] = useState(false)
  const [showProxyManager, setShowProxyManager] = useState(false)
  const [groupManagerPlatform, setGroupManagerPlatform] = useState('facebook')
  const [proxyManagerPlatform, setProxyManagerPlatform] = useState('facebook')
  const [groupAssignAccount, setGroupAssignAccount] = useState<AutoAccount | null>(null)
  const [editingAccount, setEditingAccount] = useState<AutoAccount | null>(null)
  const [infoAccount, setInfoAccount] = useState<AutoAccount | null>(null)
  const [savingAccount, setSavingAccount] = useState(false)
  const [zaloLoginAccount, setZaloLoginAccount] = useState<AutoAccount | null>(null)
  const [zaloLoginEvent, setZaloLoginEvent] = useState<ZaloLoginQrEvent | null>(null)
  const [zaloLoginStarting, setZaloLoginStarting] = useState(false)
  const [zaloLoginCancelling, setZaloLoginCancelling] = useState(false)
  const [zaloQrExpiresAt, setZaloQrExpiresAt] = useState<number | null>(null)
  const [zaloQrRemainingSeconds, setZaloQrRemainingSeconds] = useState<number | null>(null)
  const trackedServerQrOperationIdRef = useRef<string | null>(null)
  /** Bộ lọc trước lần bấm đầu của một cú bấm đúp vào thẻ tài khoản (lần bấm đầu đổi bộ lọc trước khi biết là bấm đúp). */
  const filterBeforeClickRef = useRef<{ accountId: number; filterAccountId: number | null } | null>(null)
  const handledServerQrOperationIdsRef = useRef<Set<string>>(new Set())
  const previousServerStartedAtRef = useRef<string | null>(null)
  const [formData, setFormData] = useState({
    name: '',
    flatformType: defaultAccountPlatform,
    isZaloShowWeb: false,
    isZaloServer: false,
    accountGroupId: null as number | null,
    proxyId: null as number | null,
    webSite: null as ListingSite | null
  })
  const [emailConfig, setEmailConfig] = useState<EmailAccountConfig>({ ...EMPTY_EMAIL_CONFIG })
  const [originalEmailConfig, setOriginalEmailConfig] = useState<EmailAccountConfig | null>(null)
  const [verifyingEmail, setVerifyingEmail] = useState(false)
  const accountListKey = authUser ? accountListStorageKey(authUser.organizationId, authUser.staffId) : null
  const [accountListView, setAccountListView] = useState<AccountListView>(() => readAccountListView(accountListKey))
  const [accountListViewKey, setAccountListViewKey] = useState(accountListKey)
  if (accountListViewKey !== accountListKey) {
    setAccountListViewKey(accountListKey)
    setAccountListView(readAccountListView(accountListKey))
  }
  const [accountSearch, setAccountSearch] = useState('')
  const [accountFilterOpen, setAccountFilterOpen] = useState(false)
  const accountFilterRef = useRef<HTMLDivElement | null>(null)
  const [webEnrichmentAccount, setWebEnrichmentAccount] = useState<AutoAccount | null>(null)
  const webEnrichmentIds = useWebEnrichmentState()

  // Context menu state
  const [contextMenu, setContextMenu] = useState<{
    account: AutoAccount
    position: { x: number; y: number }
  } | null>(null)

  useEffect(() => {
    loadAccounts({ invalidate: false })
    loadAccountGroups()
    loadProxies()
  }, [loadAccounts, loadAccountGroups, loadProxies])

  useEffect(() => {
    if (!editingAccount && formData.flatformType === 'zalo') {
      const selectedTypeAvailable = formData.isZaloServer
        ? canUseZaloServer
        : formData.isZaloShowWeb
          ? canUseZaloWeb
          : canUseZaloQr
      if (!selectedTypeAvailable) {
        setFormData(prev => ({
          ...prev,
          isZaloShowWeb: !canUseZaloQr && canUseZaloWeb,
          isZaloServer: !canUseZaloQr && !canUseZaloWeb && canUseZaloServer
        }))
        return
      }
    }
    if (!formData.flatformType || allowedAccountPlatforms.includes(formData.flatformType)) return
    setFormData(prev => ({
      ...prev,
      flatformType: defaultAccountPlatform,
      isZaloShowWeb: false,
      isZaloServer: false,
      accountGroupId: null
    }))
    if (formData.flatformType === 'email') {
      setEmailConfig({ ...EMPTY_EMAIL_CONFIG })
      setOriginalEmailConfig(null)
    }
  }, [
    allowedAccountPlatforms,
    canUseZaloQr,
    canUseZaloServer,
    canUseZaloWeb,
    defaultAccountPlatform,
    editingAccount,
    formData.flatformType,
    formData.isZaloShowWeb,
    formData.isZaloServer
  ])

  useEffect(() => {
    if (!window.electronAPI?.onZaloLoginQrEvent) return
    return window.electronAPI.onZaloLoginQrEvent((event) => {
      const activeAccountId = zaloLoginAccount?.id
      if (activeAccountId && event.accountId !== activeAccountId) return
      if (event.operationId) {
        if (handledServerQrOperationIdsRef.current.has(event.operationId)) return
        trackedServerQrOperationIdRef.current = event.operationId
        if (['success', 'error', 'expired', 'declined', 'cancelled'].includes(event.status)) {
          handledServerQrOperationIdsRef.current.add(event.operationId)
          trackedServerQrOperationIdRef.current = null
        }
      }

      setZaloLoginEvent(prev => {
        return event
      })
      if (event.status === 'qr' && event.qrImage) {
        const expiresAt = Date.now() + ZALO_QR_TTL_MS
        setZaloQrExpiresAt(expiresAt)
        setZaloQrRemainingSeconds(Math.ceil(ZALO_QR_TTL_MS / 1000))
      } else if (event.status !== 'qr') {
        setZaloQrExpiresAt(null)
        setZaloQrRemainingSeconds(null)
      }
      if (event.status === 'success') {
        loadAccounts()
        setZaloLoginAccount(null)
        setZaloLoginEvent(null)
        useUiStore.getState().showAlert(event.message || 'Đăng nhập Zalo thành công', 'success')
      } else if (event.status === 'error') {
        loadAccounts()
        useUiStore.getState().showAlert(event.message || 'Đăng nhập Zalo thất bại', 'error')
      }
    })
  }, [loadAccounts, zaloLoginAccount?.id])

  useEffect(() => {
    if (!hasZaloServerAccounts || !serverOperationState) return
    if (zaloLoginAccount && !isZaloServerAccount(zaloLoginAccount)) return
    const previousServerStartedAt = previousServerStartedAtRef.current
    const serverRestarted = !!previousServerStartedAt &&
      !!serverOperationState.serverStartedAt &&
      previousServerStartedAt !== serverOperationState.serverStartedAt
    previousServerStartedAtRef.current = serverOperationState.serverStartedAt

    const qrOperations = serverOperationState.operations
      .filter(operation => operation.command === 'zalo.loginQr.start' && !!operation.accountId)
      .sort((left, right) => Date.parse(right.updatedAt) - Date.parse(left.updatedAt))
    const trackedOperationId = trackedServerQrOperationIdRef.current
    const trackedOperation = trackedOperationId
      ? qrOperations.find(operation => operation.operationId === trackedOperationId)
      : undefined

    if (trackedOperationId && !trackedOperation) {
      if (!serverOperationState.serverStartedAt) return
      trackedServerQrOperationIdRef.current = null
      setZaloLoginStarting(false)
      setZaloQrExpiresAt(null)
      setZaloQrRemainingSeconds(null)
      setZaloLoginAccount(null)
      setZaloLoginEvent(null)
      useUiStore.getState().showAlert(
        serverRestarted
          ? 'App server đã khởi động lại; đăng nhập QR trước đó đã kết thúc.'
          : 'Đăng nhập QR không còn tồn tại trên app server.',
        'error'
      )
      return
    }

    const settleTerminalOperation = (
      terminalOperation: ZaloServerOperationSnapshot,
      wasTracked: boolean
    ) => {
      if (handledServerQrOperationIdsRef.current.has(terminalOperation.operationId)) return
      handledServerQrOperationIdsRef.current.add(terminalOperation.operationId)
      void loadAccounts()

      // A terminal operation already present in the hello snapshot still needs
      // a silent account refresh, but should not replay an old notification.
      if (!wasTracked) return

      trackedServerQrOperationIdRef.current = null
      setZaloLoginStarting(false)
      setZaloQrExpiresAt(null)
      setZaloQrRemainingSeconds(null)
      const event = mapServerQrOperation(terminalOperation)
      if (!event) {
        setZaloLoginAccount(null)
        setZaloLoginEvent(null)
        return
      }
      if (event.status === 'success') {
        setZaloLoginAccount(null)
        setZaloLoginEvent(null)
        useUiStore.getState().showAlert(event.message || 'Đăng nhập Zalo thành công', 'success')
        return
      }
      if (event.status === 'cancelled') {
        setZaloLoginAccount(null)
        setZaloLoginEvent(null)
        return
      }
      setZaloLoginEvent(event)
      if (event.status === 'error' || event.status === 'declined') {
        useUiStore.getState().showAlert(event.message || 'Đăng nhập Zalo thất bại', 'error')
      }
    }

    if (trackedOperation && trackedOperation.status !== 'running') {
      settleTerminalOperation(trackedOperation, true)
      return
    }

    const runningOperation = trackedOperation || qrOperations.find(operation => (
      operation.status === 'running' &&
      !handledServerQrOperationIdsRef.current.has(operation.operationId)
    ))
    if (runningOperation) {
      const account = accounts.find(item => (
        item.id === runningOperation.accountId
        && item.flatformType === 'zalo'
        && isZaloServerAccount(item)
      ))
      if (!account) return
      trackedServerQrOperationIdRef.current = runningOperation.operationId
      const event = mapServerQrOperation(runningOperation)
      setZaloLoginAccount(account)
      setZaloLoginStarting(event?.status === 'qr' && !event.qrImage)
      if (event) {
        setZaloLoginEvent(event)
        if (event.status === 'qr' && event.qrImage) {
          const updatedAt = Date.parse(runningOperation.updatedAt)
          const expiresAt = (Number.isFinite(updatedAt) ? updatedAt : Date.now()) + ZALO_QR_TTL_MS
          setZaloQrExpiresAt(expiresAt)
          setZaloQrRemainingSeconds(Math.max(0, Math.ceil((expiresAt - Date.now()) / 1000)))
        } else if (event.status !== 'qr') {
          setZaloQrExpiresAt(null)
          setZaloQrRemainingSeconds(null)
        }
      }
      return
    }

    const terminalOperation = qrOperations.find(operation => operation.status !== 'running')
    if (terminalOperation) settleTerminalOperation(terminalOperation, false)
  }, [accounts, hasZaloServerAccounts, loadAccounts, serverOperationState, zaloLoginAccount?.id])

  useEffect(() => {
    if (!zaloQrExpiresAt || !zaloLoginAccount) return
    const updateCountdown = () => {
      setZaloQrRemainingSeconds(Math.max(0, Math.ceil((zaloQrExpiresAt - Date.now()) / 1000)))
    }
    updateCountdown()
    const intervalId = window.setInterval(updateCountdown, 1000)
    return () => window.clearInterval(intervalId)
  }, [zaloQrExpiresAt, zaloLoginAccount?.id])

  const resetForm = () => {
    setFormData({
      name: '',
      flatformType: defaultAccountPlatform,
      isZaloShowWeb: false,
      isZaloServer: false,
      accountGroupId: null,
      proxyId: null,
      webSite: null
    })
    setEmailConfig({ ...EMPTY_EMAIL_CONFIG })
    setOriginalEmailConfig(null)
  }

  const closeAccountForm = () => {
    if (savingAccount) return
    setShowForm(false)
    setEditingAccount(null)
    resetForm()
  }

  const handleVerifyEmail = async () => {
    if (verifyingEmail) return
    if (!canUseEmailFeature) {
      useUiStore.getState().showAlert('Tính năng Email chưa được kích hoạt hoặc đã hết hạn.', 'error')
      return
    }
    const normalizedEmailConfig = normalizeEmailConfig(emailConfig)
    setEmailConfig(normalizedEmailConfig)
    if (!normalizedEmailConfig.host || !normalizedEmailConfig.fromEmail) {
      useUiStore.getState().showAlert('Vui lòng nhập Server name và Email gửi', 'error')
      return
    }
    setVerifyingEmail(true)
    try {
      const result = await window.electronAPI.verifyEmailConfig(normalizedEmailConfig)
      if (result.ok) {
        useUiStore.getState().showAlert('Kết nối SMTP thành công', 'success')
      } else {
        useUiStore.getState().showAlert(`Kết nối SMTP thất bại: ${result.error || ''}`, 'error')
      }
    } catch (err: any) {
      useUiStore.getState().showAlert(`Lỗi kiểm tra SMTP: ${err.message}`, 'error')
    } finally {
      setVerifyingEmail(false)
    }
  }

  const openCreateForm = () => {
    setEditingAccount(null)
    resetForm()
    setShowForm(true)
  }

  const openGroupManager = (platform = formData.flatformType) => {
    setGroupManagerPlatform(canUsePlatform(platform, entitlements) ? platform : defaultAccountPlatform)
    setShowGroupManager(true)
  }

  const openProxyManager = (platform = formData.flatformType) => {
    setProxyManagerPlatform(canUsePlatform(platform, entitlements) ? platform : defaultAccountPlatform || 'facebook')
    setShowProxyManager(true)
  }

  const formAccountGroups = accountGroups.filter(group => group.flatformType === formData.flatformType && group.isActive)
  const formAccountType = formData.flatformType === 'zalo'
    ? (formData.isZaloServer ? 'zalo_server' : formData.isZaloShowWeb ? 'zalo_web' : 'zalo_qr')
    : formData.flatformType
  const editingZaloAccount = editingAccount?.flatformType === 'zalo'
  const showZaloQrOption = canUseZaloQr || Boolean(
    editingAccount && editingZaloAccount && !isZaloWebAccount(editingAccount) && !isZaloServerAccount(editingAccount)
  )
  const showZaloWebOption = canUseZaloWeb || Boolean(editingAccount && editingZaloAccount && isZaloWebAccount(editingAccount))
  const showZaloServerOption = canUseZaloServer || Boolean(
    editingAccount && editingZaloAccount && isZaloServerAccount(editingAccount)
  )
  const availableZaloTypeCount = [showZaloQrOption, showZaloWebOption, showZaloServerOption]
    .filter(Boolean).length
  const canChangeAccountType = !editingAccount || (editingZaloAccount && availableZaloTypeCount > 1)

  const updateAccountListView = (next: AccountListView) => {
    setAccountListView(next)
    writeAccountListView(accountListKey, next)
  }
  const accountGroupIds = useMemo(() => new Set(accountGroups.map(group => group.id)), [accountGroups])
  // Nhóm tài khoản đã xóa thì bỏ điều kiện nhóm.
  // Số chiến dịch của từng nick (nick trống, nick trùng). Đọc lại khi trạng thái chiến dịch trên trang đổi, tối đa 1 lượt/phút.
  const campaignLoadScope = authUser ? `${authUser.organizationId}:${authUser.staffId}` : null
  const campaignLoadRevision = useMemo(() => campaignPage
    ? `${campaignPage.campaignTotal}|${campaignPage.items.map(item => `${item.id}:${item.status}`).join(',')}|${campaignPage.runningCampaigns.map(item => item.id).join(',')}`
    : '', [campaignPage])
  const [campaignLoadForce, setCampaignLoadForce] = useState(0)
  const campaignLoad = useAccountCampaignLoad(accounts.map(account => account.id), {
    scope: campaignLoadScope, revision: campaignLoadRevision, force: campaignLoadForce
  })
  const [loadFilter, setLoadFilter] = useState<'all' | 'free' | 'overlap'>('all')
  const effectiveLoadFilter = campaignLoad ? loadFilter : 'all'
  const loadCounts = useMemo(() => {
    let free = 0
    let overlap = 0
    if (campaignLoad) for (const account of accounts) {
      const load = campaignLoad.get(account.id)
      if (!load) continue
      // Khớp nhãn: nick cần đăng nhập lại không ghi "Chưa có chiến dịch" nên cũng không vào bộ lọc này.
      if (accountLoadKind(load) === 'free' && isAccountLoggedIn(account)) free += 1
      if (accountOverlapCount(load) > 0) overlap += 1
    }
    return { free, overlap }
  }, [accounts, campaignLoad])
  const matchesLoadFilter = (account: AutoAccount) => {
    if (effectiveLoadFilter === 'all' || !campaignLoad) return true
    const load = campaignLoad.get(account.id)
    if (!load) return false
    return effectiveLoadFilter === 'free' ? accountLoadKind(load) === 'free' && isAccountLoggedIn(account) : accountOverlapCount(load) > 0
  }

  const accountFilters = useMemo<AccountListFilters>(() => (
    accountListView.filters.group !== 'all' && !accountGroupIds.has(accountListView.filters.group)
      ? { ...accountListView.filters, group: 'all' }
      : accountListView.filters
  ), [accountListView.filters, accountGroupIds])
  const setAccountFilter = (patch: Partial<AccountListFilters>) => {
    updateAccountListView({ ...accountListView, filters: { ...accountFilters, ...patch } })
  }
  const clearAccountFilters = () => {
    setLoadFilter('all')
    updateAccountListView({ ...accountListView, filters: DEFAULT_ACCOUNT_LIST_FILTERS })
  }
  // "Hoạt động gần nhất" = lần chạy chiến dịch gần nhất của tài khoản, đi kèm trang chiến dịch.
  // Trang đã tải mà không có trường này là DB chưa có bản mới: ẩn hai lựa chọn "Hoạt động…".
  const accountActivity = campaignPage?.accountActivity
  const accountLastRunAt = useMemo(() => Array.isArray(accountActivity)
    ? new Map(accountActivity.map(item => [item.accountId, item.lastRunAt]))
    : null, [accountActivity])
  const accountActivityUnsupported = campaignPage != null && !Array.isArray(accountActivity)
  const accountSort = effectiveAccountSort(accountListView.sort, !accountActivityUnsupported)
  const accountSortOptions = ACCOUNT_LIST_SORTS.filter(key => !accountActivityUnsupported || !ACCOUNT_LIST_ACTIVITY_SORTS.includes(key))
  const browsingAccountIds = useMemo(() => new Set(accounts
    .filter(account => account.isActive && account.status !== 'tạm dừng' && webEnrichmentIds.has(account.id))
    .map(account => account.id)), [accounts, webEnrichmentIds])

  // Tài khoản xếp theo loại (Zalo mã QR / trình duyệt / server, Facebook, SMS, Email, Website theo trang, Website chung, TikTok),
  // trong loại theo bậc trạng thái rồi mốc của cách sắp; tên nhóm là tên loại của form thêm tài khoản.
  const accountTypeGroups = useMemo(() => buildAccountListGroups(accounts, { filters: accountFilters, sort: accountSort }, {
    search: accountSearch,
    lastRunAt: accountLastRunAt,
    isRunning: accountId => browsingAccountIds.has(accountId)
  }).map(group => {
    const first = group.accounts[0]
    const label = first.flatformType === 'web'
      ? (first.webSite && isListingSite(first.webSite) ? LISTING_SITE_LABELS[first.webSite] : 'Website chung')
      : getAccountPlatformLabel(first)
    return { ...group, label }
  }).map(group => effectiveLoadFilter === 'all' ? group : { ...group, accounts: group.accounts.filter(matchesLoadFilter) })
    .filter(group => group.accounts.length > 0),
  [accounts, accountFilters, accountSort, accountSearch, accountLastRunAt, browsingAccountIds, campaignLoad, effectiveLoadFilter])
  const shownAccountCount = accountTypeGroups.reduce((sum, group) => sum + group.accounts.length, 0)
  const activeAccountFilterCount = countActiveAccountFilters(accountFilters) + (effectiveLoadFilter !== 'all' ? 1 : 0)
  // Số tài khoản của từng lựa chọn trong form lọc, để khách biết lọc ra gì trước khi chọn.
  const accountFilterCounts = useMemo(() => {
    const platform = new Map<string, number>()
    const group = new Map<number, number>()
    for (const account of accounts) {
      const key = accountPlatformOf(account)
      platform.set(key, (platform.get(key) || 0) + 1)
      if (account.accountGroupId) group.set(account.accountGroupId, (group.get(account.accountGroupId) || 0) + 1)
    }
    const login = new Map(ACCOUNT_LIST_LOGIN_FILTERS.map(key => [key, accounts.filter(account => matchesAccountLoginFilter(account, key)).length]))
    const run = new Map(ACCOUNT_LIST_RUN_FILTERS.map(key => [key,
      accounts.filter(account => matchesAccountRunFilter(account, key, browsingAccountIds.has(account.id))).length]))
    return { platform, group, login, run }
  }, [accounts, browsingAccountIds])
  const accountPlatformOptions = ACCOUNT_LIST_PLATFORMS.filter(key => (accountFilterCounts.platform.get(key) || 0) > 0 || accountFilters.platform === key)

  useEffect(() => {
    if (!accountFilterOpen) return
    const closeOnOutside = (event: MouseEvent) => {
      if (!accountFilterRef.current?.contains(event.target as Node)) setAccountFilterOpen(false)
    }
    const closeOnEscape = (event: KeyboardEvent) => { if (event.key === 'Escape') setAccountFilterOpen(false) }
    document.addEventListener('mousedown', closeOnOutside)
    document.addEventListener('keydown', closeOnEscape)
    return () => {
      document.removeEventListener('mousedown', closeOnOutside)
      document.removeEventListener('keydown', closeOnEscape)
    }
  }, [accountFilterOpen])

  // Trang đăng tin chưa có tài khoản nào: một dòng nhắc thêm (chỉ khi không lọc, không tìm, không thì dễ hiểu nhầm là chưa có).
  const emptyListingSites = useMemo(() => !canUseListingAccount || activeAccountFilterCount > 0 || accountSearch.trim() ? []
    : LISTING_SITES_READY.filter(site => !accounts.some(account => account.flatformType === 'web' && account.webSite === site)),
  [accounts, canUseListingAccount, activeAccountFilterCount, accountSearch])
  // Việc tài khoản Website làm được: trang đăng tin thì Đăng tin, trang có quét data (Batdongsan, Nhà Tốt) hoặc Website chung thì Tìm data.
  const websiteCapabilityText = (account: AutoAccount) => {
    const site = account.webSite && isListingSite(account.webSite) ? account.webSite : null
    const parts: string[] = []
    if (site && canUseListingAccount) parts.push(WEBSITE_ACCOUNT_TEXT.post)
    if (canUseWebAccount && (!site || (WEB_SCAN_SITES as readonly string[]).includes(site as WebScanSite))) parts.push(WEBSITE_ACCOUNT_TEXT.findData)
    return parts.join(' · ')
  }

  const runningCampaignsByAccountId = useMemo(() => {
    const byAccountId = new Map<number, { id: number; name: string }[]>()
    ;(campaignPage?.runningCampaigns || []).forEach(campaign => {
      const items = byAccountId.get(campaign.accountId) || []
      if (!items.some(item => item.name === campaign.name)) items.push({ id: campaign.id, name: campaign.name })
      byAccountId.set(campaign.accountId, items)
    })
    return byAccountId
  }, [campaignPage])

  // Website: chọn trang ở lưới "Trang" ngay dưới (Batdongsan, Nhà Tốt… hoặc Website chung chỉ để tìm data).
  const websiteSites = LISTING_SITES_READY.filter(site => editingAccount
    ? editingAccount.flatformType === 'web' && editingAccount.webSite === site
    : canUseListingAccount)
  const showGeneralWebsite = (!editingAccount || (editingAccount.flatformType === 'web' && !editingAccount.webSite)) && canUseWebAccount
  const handleAccountTypeChange = (value: string) => {
    const site = value.startsWith('web:') ? value.slice(4)
      : value === 'web' ? (formData.flatformType === 'web' ? formData.webSite : showGeneralWebsite ? null : websiteSites[0] ?? null)
      : null
    const nextPlatform = value === 'zalo_qr' || value === 'zalo_web' || value === 'zalo_server'
      ? 'zalo'
      : value === 'web' || value.startsWith('web:') ? 'web' : value
    setFormData(prev => ({
      ...prev,
      flatformType: nextPlatform,
      isZaloShowWeb: value === 'zalo_web',
      isZaloServer: value === 'zalo_server',
      webSite: isListingSite(site) ? site : null,
      accountGroupId: prev.flatformType === nextPlatform ? prev.accountGroupId : null
    }))
  }

  const handleSubmit = async () => {
    if (savingAccount || !formData.name.trim()) return
    setSavingAccount(true)
    try {
      const proxyChanged = Boolean(editingAccount && (editingAccount.proxyId ?? null) !== formData.proxyId)
      if (proxyChanged && editingAccount?.flatformType === 'zalo' && editingAccount.status === 'đang chạy') {
        useUiStore.getState().showAlert('Không thể đổi proxy khi tài khoản Zalo đang chạy', 'error')
        return
      }
      const normalizedEmailConfig = normalizeEmailConfig(emailConfig)
      if (formData.flatformType === 'email') {
        if (!canUseEmailFeature) {
          useUiStore.getState().showAlert('Tính năng Email chưa được kích hoạt hoặc đã hết hạn.', 'error')
          return
        }
        setEmailConfig(normalizedEmailConfig)
        if (!normalizedEmailConfig.host || !normalizedEmailConfig.fromEmail || !normalizedEmailConfig.user || !normalizedEmailConfig.pass) {
          useUiStore.getState().showAlert('Vui lòng nhập đủ Server name, Email gửi, Username, Password', 'error')
          return
        }
      }
      if (formData.flatformType === 'zalo' && !canUseZaloFeature) {
        useUiStore.getState().showAlert('Tính năng Zalo chưa được kích hoạt hoặc đã hết hạn.', 'error')
        return
      }
      if (formData.flatformType === 'zalo' && formData.isZaloShowWeb && !canUseZaloWeb) {
        useUiStore.getState().showAlert('Gói Zalo Trình duyệt chưa được kích hoạt hoặc đã hết hạn.', 'error')
        return
      }
      if (formData.flatformType === 'zalo' && formData.isZaloServer && !canUseZaloServer) {
        useUiStore.getState().showAlert('Gói Zalo chạy trên server chưa được kích hoạt hoặc đã hết hạn.', 'error')
        return
      }
      if (
        formData.flatformType === 'zalo' &&
        !formData.isZaloShowWeb &&
        !formData.isZaloServer &&
        !canUseZaloQr
      ) {
        useUiStore.getState().showAlert('Gói Zalo mã QR chưa được kích hoạt hoặc đã hết hạn.', 'error')
        return
      }
      if (formData.flatformType === 'facebook' && !canUseFacebookAccount) {
        useUiStore.getState().showAlert('Tính năng Facebook chưa được kích hoạt hoặc đã hết hạn.', 'error')
        return
      }
      if (formData.flatformType === 'web' && !(formData.webSite ? canUseListingAccount : canUseWebAccount)) {
        useUiStore.getState().showAlert('Tính năng này chưa được kích hoạt hoặc đã hết hạn.', 'error')
        return
      }
      if (formData.flatformType === 'tiktok' && !canUseTiktokAccount) {
        useUiStore.getState().showAlert('Tính năng này chưa được kích hoạt hoặc đã hết hạn.', 'error')
        return
      }

      const payload = {
        name: formData.name,
        flatformType: formData.flatformType,
        isZaloShowWeb: formData.flatformType === 'zalo' && formData.isZaloShowWeb,
        isZaloServer: formData.flatformType === 'zalo' && formData.isZaloServer,
        accountGroupId: formData.accountGroupId,
        proxyId: formData.proxyId,
        ...(formData.flatformType === 'web' && formData.webSite && !editingAccount ? { webSite: formData.webSite } : {})
      }

      let accountId: number
      let createdZaloAccount: AutoAccount | null = null
      let changedZaloAccount: AutoAccount | null = null
      let createdFacebookAccount: AutoAccount | null = null
      let createdWebsiteAccount: AutoAccount | null = null
      let createdTiktokAccount: AutoAccount | null = null
      if (editingAccount) {
        const zaloSubtypeChanged = editingAccount.flatformType === 'zalo'
          && (
            isZaloWebAccount(editingAccount) !== payload.isZaloShowWeb ||
            isZaloServerAccount(editingAccount) !== payload.isZaloServer
          )
        const switchesToZaloServer = editingAccount.flatformType === 'zalo'
          && !isZaloServerAccount(editingAccount)
          && payload.isZaloServer
        if (switchesToZaloServer) {
          const latestCampaigns = await window.electronAPI.listCampaignSummaries()
          const candidateCampaigns = latestCampaigns.filter(campaign => (
            !campaign.isDelete &&
            (campaign.status === 'chờ xử lý' || campaign.status === 'tạm dừng') &&
            (campaign.accountId === editingAccount.id || campaign.secondaryAccountId === editingAccount.id)
          ))
          const blockingCampaigns: CampaignConfig[] = []
          for (const campaign of candidateCampaigns) {
            let config: CampaignConfig | null
            try {
              config = await window.electronAPI.getCampaignConfig(campaign.id)
            } catch {
              throw new Error('Không thể kiểm tra media của tất cả chiến dịch. Vui lòng thử lại trước khi chuyển sang Zalo Server.')
            }
            if (!config) {
              throw new Error('Không thể kiểm tra media của tất cả chiến dịch. Vui lòng thử lại trước khi chuyển sang Zalo Server.')
            }
            const stillBelongsToAccount = config.accountId === editingAccount.id
              || config.secondaryAccountId === editingAccount.id
            const stillNeedsMediaGuard = !config.isDelete
              && (config.status === 'chờ xử lý' || config.status === 'tạm dừng')
              && stillBelongsToAccount
            if (stillNeedsMediaGuard && campaignHasLocalOnlyMedia(config)) {
              blockingCampaigns.push(config)
            }
          }
          if (blockingCampaigns.length > 0) {
            const names = blockingCampaigns.slice(0, 3).map(campaign => campaign.name).join(', ')
            const suffix = blockingCampaigns.length > 3 ? ` và ${blockingCampaigns.length - 3} chiến dịch khác` : ''
            useUiStore.getState().showAlert(
              `Không thể chuyển sang Zalo Server vì media local đang được dùng trong: ${names}${suffix}. Hãy thay bằng media đã upload lên cloud trước.`,
              'error'
            )
            return
          }
        }
        const updated = await updateAccount(editingAccount.id, payload)
        accountId = editingAccount.id
        if (zaloSubtypeChanged) {
          const crossesWebBoundary = isZaloWebAccount(editingAccount) !== isZaloWebAccount(updated)
          const switchesFromServerToQrLocal = isZaloServerAccount(editingAccount)
            && !isZaloServerAccount(updated)
            && !isZaloWebAccount(updated)
          if (switchesFromServerToQrLocal) {
            useUiStore.getState().showAlert(
              `Đã chuyển "${updated.name}" sang QR local. Vui lòng quét QR để đăng nhập.`,
              'info'
            )
            changedZaloAccount = updated
          } else if (crossesWebBoundary || !updated.hasZaloSession) {
            changedZaloAccount = updated
          } else {
            useUiStore.getState().showAlert(
              `Đã chuyển "${updated.name}" sang ${getAccountPlatformLabel(updated)}.`,
              'success'
            )
          }
        }
        if (proxyChanged) {
          if (editingAccount.flatformType === 'zalo') {
            useUiStore.getState().showAlert('Đã lưu proxy thành công.', 'success')
          } else {
            useUiStore.getState().showAlert('Đã lưu proxy cho tài khoản. Nếu tab Trình duyệt đang mở, hãy tự tải lại trang để áp dụng proxy mới.', 'info')
          }
        }
      } else {
        const created = await createAccount(payload)
        accountId = created.id
        if (created.flatformType === 'zalo') {
          createdZaloAccount = created
        } else if (created.flatformType === 'facebook') {
          createdFacebookAccount = created
        } else if (created.flatformType === 'web' && created.webSite && isListingSite(created.webSite)) {
          createdWebsiteAccount = created
        } else if (created.flatformType === 'tiktok') {
          createdTiktokAccount = created
        }
      }

      if (formData.flatformType === 'email') {
        const emailConfigChanged = !editingAccount || !areEmailConfigsEqual(normalizedEmailConfig, originalEmailConfig)
        if (emailConfigChanged) {
          const result = await window.electronAPI.saveEmailConfig(accountId, normalizedEmailConfig)
          await loadAccounts()
          if (result.verified) {
            useUiStore.getState().showAlert('Đã lưu cấu hình & kết nối SMTP thành công', 'success')
          } else {
            useUiStore.getState().showAlert(`Đã lưu cấu hình. Kết nối SMTP thất bại: ${result.error || ''}`, 'error')
          }
        }
      }

      setShowForm(false)
      setEditingAccount(null)
      resetForm()
      if (createdZaloAccount) {
        await handleZaloLogin(createdZaloAccount)
      } else if (changedZaloAccount) {
        await handleZaloLogin(changedZaloAccount)
      } else if (createdFacebookAccount) {
        useUiStore.getState().showAlert(
          `Đã thêm tài khoản Facebook "${createdFacebookAccount.name}" thành công.`,
          'success',
          onNavigateToBrowser
            ? {
              action: {
                label: 'Đăng nhập FB',
                onClick: () => onNavigateToBrowser({ accountId: createdFacebookAccount.id, reloadAfterOpen: true })
              }
            }
            : undefined
        )
      } else if (createdTiktokAccount) {
        // V758: tài khoản TikTok tạo ra "chưa đăng nhập": mời khách mở tab Trình duyệt để tự đăng nhập TikTok (như trang BĐS).
        const tiktok = createdTiktokAccount
        useUiStore.getState().showAlert(
          `Đã thêm tài khoản TikTok "${tiktok.name}" thành công.`,
          'success',
          onNavigateToBrowser
            ? { action: { label: 'Đăng nhập TikTok', onClick: () => onNavigateToBrowser({ accountId: tiktok.id, reloadAfterOpen: true }) } }
            : undefined
        )
      } else if (createdWebsiteAccount?.webSite && isListingSite(createdWebsiteAccount.webSite)) {
        // Tài khoản theo trang BĐS tạo ra "chưa đăng nhập": mời khách mở tab Trình duyệt để tự đăng nhập trang (như Facebook).
        const website = createdWebsiteAccount
        const siteName = LISTING_SITE_LABELS[createdWebsiteAccount.webSite]
        useUiStore.getState().showAlert(
          `Đã thêm tài khoản ${siteName} "${website.name}" thành công.`,
          'success',
          onNavigateToBrowser
            ? {
              action: {
                label: `Đăng nhập ${siteName}`,
                onClick: () => onNavigateToBrowser({ accountId: website.id, reloadAfterOpen: true })
              }
            }
            : undefined
        )
      }
    } catch (err) {
      console.error('Failed to save account:', err)
      useUiStore.getState().showAlert(getErrorMessage(err, 'Không lưu được tài khoản'), 'error')
    } finally {
      setSavingAccount(false)
    }
  }

  const handleContextMenu = (e: React.MouseEvent, account: AutoAccount) => {
    e.preventDefault()
    e.stopPropagation()
    setContextMenu({
      account,
      position: { x: e.clientX, y: e.clientY }
    })
  }

  const handleEdit = (account: AutoAccount) => {
    setEditingAccount(account)
    setFormData({
      name: account.name,
      flatformType: account.flatformType,
      isZaloShowWeb: isZaloWebAccount(account),
      isZaloServer: isZaloServerAccount(account),
      accountGroupId: account.accountGroupId ?? null,
      proxyId: account.proxyId ?? null,
      webSite: account.flatformType === 'web' ? account.webSite ?? null : null
    })
    setEmailConfig({ ...EMPTY_EMAIL_CONFIG })
    setOriginalEmailConfig(null)
    if (account.flatformType === 'email') {
      window.electronAPI?.getEmailConfig?.(account.id)
        .then(cfg => {
          if (!cfg) return
          const normalizedEmailConfig = normalizeEmailConfig(cfg)
          setEmailConfig(normalizedEmailConfig)
          setOriginalEmailConfig(normalizedEmailConfig)
        })
        .catch(() => {})
    }
    setShowForm(true)
  }

  const lastEditRequest = useRef<number | null>(null)
  useEffect(() => {
    if (!editAccountRequest || editAccountRequest.requestId === lastEditRequest.current) return
    const account = accounts.find(item => item.id === editAccountRequest.accountId)
    if (!account) return
    lastEditRequest.current = editAccountRequest.requestId
    handleEdit(account)
  }, [editAccountRequest, accounts])
  const wasAccountFormOpen = useRef(false)
  useEffect(() => {
    if (wasAccountFormOpen.current && !showForm) onAccountFormClosed?.()
    wasAccountFormOpen.current = showForm
  }, [showForm, onAccountFormClosed])

  const handleDelete = (account: AutoAccount) => {
    if (account.status === 'đang chạy') {
      useUiStore.getState().showAlert('Tài khoản đang chạy. Vui lòng tạm dừng trước khi xoá hoặc vô hiệu hoá.', 'error')
      return
    }
    useUiStore.getState().showConfirm(
      `Xoá tài khoản "${account.name}"?`,
      async () => {
        try {
          await deleteAccount(account.id)
        } catch (error) {
          useUiStore.getState().showAlert(getErrorMessage(error, 'Không thể xoá tài khoản.'), 'error')
        }
      },
      { title: 'Xoá tài khoản', confirmText: 'Xoá', variant: 'danger' }
    )
  }

  const handleResetSmsMobileDevice = (account: AutoAccount) => {
    if (account.flatformType !== 'sms') return
    useUiStore.getState().showConfirm(
      `Đổi điện thoại cho tài khoản "${account.name}"? Điện thoại cũ sẽ không còn được giữ liên kết, app SMS trên điện thoại mới có thể đăng nhập lại bằng tài khoản này.`,
      async () => {
        if (!window.electronAPI?.resetSmsAccountMobileDevice) {
          useUiStore.getState().showAlert('Tính năng này cần Electron API', 'error')
          return
        }
        await window.electronAPI.resetSmsAccountMobileDevice(account.id)
        await loadAccounts()
        useUiStore.getState().showAlert('Đã cho phép tài khoản SMS đăng nhập trên điện thoại mới.', 'success')
      },
      { title: 'Đổi điện thoại SMS', confirmText: 'Đổi điện thoại', variant: 'primary' }
    )
  }

  const handleViewBrowser = (accountId: number) => {
    onNavigateToBrowser?.({ accountId, reloadAfterOpen: false })
  }

  const handleOpenFacebookBusinessVerify = (account: AutoAccount) => {
    onNavigateToBrowser?.({ accountId: account.id, openUrl: FACEBOOK_BUSINESS_VERIFY_URL })
  }

  const handleReloadPage = async (account: AutoAccount) => {
    if (!window.electronAPI?.reloadAccountPage) {
      useUiStore.getState().showAlert('Tính năng này cần Electron API', 'error')
      return
    }
    try {
      const result = await window.electronAPI.reloadAccountPage(account.id, account.flatformType)
      if (!result.success) {
        const reason = String(result.reason || '')
        if (
          onNavigateToBrowser &&
          (reason.includes('Tab trình duyệt chưa được mở') || reason.includes('Tab trình duyệt không khả dụng'))
        ) {
          onNavigateToBrowser({ accountId: account.id, reloadAfterOpen: true })
          return
        }
        useUiStore.getState().showAlert(`Không thể load lại: ${result.reason}`, 'error')
      }
    } catch (err) {
      useUiStore.getState().showAlert(`Không thể load lại: ${getErrorMessage(err, 'Lỗi không xác định')}`, 'error')
    }
  }

  const handleCheckLogin = async (account: AutoAccount) => {
    if (account.flatformType === 'web' || account.flatformType === 'tiktok') {
      await handleCheckWebsiteLogin(account)
      return
    }
    if (!window.electronAPI?.checkFacebookLogin) {
      useUiStore.getState().showAlert('Tính năng này cần Electron API', 'error')
      return
    }
    try {
      const result = await window.electronAPI.checkFacebookLogin(account.id)
      await loadAccounts() // Refresh to get updated loginStatus
      if (result.loggedIn) {
        useUiStore.getState().showAlert(`✅ ${account.name}: Đã đăng nhập Facebook`, 'success')
      } else {
        useUiStore.getState().showAlert(`❌ ${account.name}: ${result.reason || 'Chưa đăng nhập'}`, 'error')
      }
    } catch (err: any) {
      useUiStore.getState().showAlert(`Lỗi kiểm tra: ${err.message}`, 'error')
    }
  }

  // Tài khoản Website đăng tin BĐS: kiểm ngay còn đăng nhập trang không (cửa sổ ẩn, chỉ đọc), cập nhật trạng thái theo kết quả.
  const handleCheckWebsiteLogin = async (account: AutoAccount) => {
    if (!window.electronAPI?.checkWebsiteLogin) {
      useUiStore.getState().showAlert('Tính năng này cần Electron API', 'error')
      return
    }
    try {
      const { result, site } = await window.electronAPI.checkWebsiteLogin(account.id)
      await loadAccounts()
      const name = site === 'tiktok' ? 'TikTok' : site && isListingSite(site) ? LISTING_SITE_LABELS[site] : 'trang'
      if (result === 'logged_in') useUiStore.getState().showAlert(websiteLoginCheckText(account.name, name, 'logged_in'), 'success')
      else if (site === 'tiktok' && result === 'challenge') useUiStore.getState().showAlert(tiktokCaptchaHelpText(account.name), 'error')
      else useUiStore.getState().showAlert(websiteLoginCheckText(account.name, name, result), 'error')
    } catch (err: any) {
      useUiStore.getState().showAlert(`Lỗi kiểm tra: ${err.message}`, 'error')
    }
  }

  const handleZaloLogin = async (account: AutoAccount) => {
    if (!canUseZaloFeature) {
      useUiStore.getState().showAlert('Tính năng Zalo chưa được kích hoạt hoặc đã hết hạn.', 'error')
      return
    }
    if (isZaloWebAccount(account)) {
      onNavigateToBrowser?.({ accountId: account.id, reloadAfterOpen: false })
      return
    }
    if (!window.electronAPI?.startZaloLoginQr) {
      useUiStore.getState().showAlert('Tính năng này cần Electron API', 'error')
      return
    }
    setZaloLoginAccount(account)
    trackedServerQrOperationIdRef.current = null
    setZaloLoginEvent({ accountId: account.id, status: 'qr', message: 'Đang tạo mã QR...' })
    setZaloQrExpiresAt(null)
    setZaloQrRemainingSeconds(null)
    setZaloLoginStarting(true)
    try {
      const result = await window.electronAPI.startZaloLoginQr(account.id)
      if (!result.success) {
        setZaloQrExpiresAt(null)
        setZaloQrRemainingSeconds(null)
        const reason = result.reason || 'Không thể bắt đầu đăng nhập Zalo'
        if (isZaloServerAccount(account)) {
          // Creating/converting a Server account is a DB operation and must not
          // be rolled back merely because the VPS is temporarily offline. Keep
          // the modal open so the user can retry QR after the connection returns.
          setZaloLoginEvent({ accountId: account.id, status: 'error', message: reason })
        } else {
          setZaloLoginAccount(null)
          setZaloLoginEvent(null)
          useUiStore.getState().showAlert(reason, 'error')
        }
      }
    } catch (err: any) {
      setZaloQrExpiresAt(null)
      setZaloQrRemainingSeconds(null)
      const reason = `Lỗi đăng nhập Zalo: ${err.message}`
      if (isZaloServerAccount(account)) {
        setZaloLoginEvent({ accountId: account.id, status: 'error', message: reason })
      } else {
        setZaloLoginAccount(null)
        setZaloLoginEvent(null)
        useUiStore.getState().showAlert(reason, 'error')
      }
    } finally {
      setZaloLoginStarting(false)
    }
  }

  const handleCloseZaloLogin = async () => {
    if (zaloLoginCancelling) return
    const accountId = zaloLoginAccount?.id
    const shouldCancel = !['success', 'error', 'expired', 'declined', 'cancelled'].includes(zaloLoginEvent?.status || '')
    const operationId = trackedServerQrOperationIdRef.current
    const closeModal = () => {
      setZaloLoginAccount(null)
      setZaloLoginEvent(null)
      setZaloQrExpiresAt(null)
      setZaloQrRemainingSeconds(null)
      trackedServerQrOperationIdRef.current = null
    }

    if (!accountId || !shouldCancel) {
      if (operationId) handledServerQrOperationIdsRef.current.add(operationId)
      closeModal()
      return
    }

    // Keep the long-standing local behavior: closing the modal immediately
    // requests cancellation without making the UI depend on a local callback.
    if (!zaloLoginAccount?.isZaloServer) {
      closeModal()
      await window.electronAPI?.cancelZaloLoginQr?.(accountId).catch(() => {})
      return
    }

    setZaloLoginCancelling(true)
    try {
      const result = await window.electronAPI?.cancelZaloLoginQr?.(accountId)
      if (!result?.success) {
        throw new Error(result?.reason || 'App server chưa xác nhận huỷ đăng nhập QR.')
      }
      if (operationId) handledServerQrOperationIdsRef.current.add(operationId)
      closeModal()
    } catch (error) {
      const operationAlreadySettled = !!operationId && (
        handledServerQrOperationIdsRef.current.has(operationId) ||
        trackedServerQrOperationIdRef.current !== operationId
      )
      if (!operationAlreadySettled) {
        useUiStore.getState().showAlert(
          getErrorMessage(error, 'Không thể huỷ đăng nhập QR trên app server. Vui lòng thử lại.'),
          'error'
        )
      }
    } finally {
      setZaloLoginCancelling(false)
    }
  }

  const handleCheckZaloSession = async (account: AutoAccount) => {
    if (isZaloWebAccount(account)) {
      if (!window.electronAPI?.checkZaloWebLogin) {
        useUiStore.getState().showAlert('Tính năng này cần Electron API', 'error')
        return
      }
      try {
        const result = await window.electronAPI.checkZaloWebLogin(account.id)
        await loadAccounts()
        useUiStore.getState().showAlert(
          result.loggedIn
            ? `${account.name}: Đã đăng nhập Zalo Web`
            : `${account.name}: ${result.reason || 'Chưa đăng nhập Zalo Web'}`,
          result.loggedIn ? 'success' : 'error'
        )
      } catch (err) {
        useUiStore.getState().showAlert(
          getErrorMessage(err, 'Không thể kiểm tra phiên Zalo Web'),
          'error'
        )
      }
      return
    }
    if (!window.electronAPI?.checkZaloSession) {
      useUiStore.getState().showAlert('Tính năng này cần Electron API', 'error')
      return
    }
    try {
      const result = await window.electronAPI.checkZaloSession(account.id)
      await loadAccounts()
      if (result.loggedIn) {
        useUiStore.getState().showAlert(`${account.name}: Đã đăng nhập Zalo`, 'success')
      } else {
        useUiStore.getState().showAlert(`${account.name}: ${result.reason || 'Chưa đăng nhập Zalo'}`, 'error')
      }
    } catch (err: any) {
      useUiStore.getState().showAlert(`Lỗi kiểm tra Zalo: ${err.message}`, 'error')
    }
  }

  const handleLogoutZalo = async (account: AutoAccount) => {
    const isWebAccount = isZaloWebAccount(account)
    if (
      (isWebAccount && !window.electronAPI?.logoutZaloWeb)
      || (!isWebAccount && !window.electronAPI?.logoutZalo)
    ) {
      useUiStore.getState().showAlert('Tính năng này cần Electron API', 'error')
      return
    }
    useUiStore.getState().showConfirm(
      `Đăng xuất Zalo khỏi tài khoản "${account.name}"?`,
      async () => {
        if (isWebAccount) {
          const result = await window.electronAPI.logoutZaloWeb(account.id)
          await loadAccounts()
          useUiStore.getState().showAlert(
            result.reason || 'Đã đăng xuất Zalo Web',
            result.success ? 'success' : 'error'
          )
          return
        }
        const result = await window.electronAPI.logoutZalo(account.id)
        await loadAccounts()
        useUiStore.getState().showAlert(
          result.reason || (result.success
            ? 'Đã xoá session Zalo khỏi tài khoản'
            : 'Không thể đăng xuất Zalo'),
          result.success ? 'success' : 'error'
        )
      },
      { title: 'Đăng xuất Zalo', confirmText: 'Đăng xuất', variant: 'danger' }
    )
  }

  const handleResume = async (account: AutoAccount) => {
    await updateAccount(account.id, { status: 'chờ xử lý' })
  }

  const handlePause = async (account: AutoAccount) => {
    await updateAccount(account.id, { status: 'tạm dừng' })
  }

  const handleEnable = async (account: AutoAccount) => {
    await updateAccount(account.id, { isActive: true, status: 'chờ xử lý' })
  }

  const handleDisable = async (account: AutoAccount) => {
    if (account.status === 'đang chạy') {
      useUiStore.getState().showAlert('Tài khoản đang chạy. Vui lòng tạm dừng trước khi xoá hoặc vô hiệu hoá.', 'error')
      return
    }
    try {
      await updateAccount(account.id, { isActive: false, status: 'tạm dừng' })
    } catch (error) {
      useUiStore.getState().showAlert(getErrorMessage(error, 'Không thể vô hiệu hoá tài khoản.'), 'error')
    }
  }

  const handleViewInfo = (account: AutoAccount) => {
    setInfoAccount(account)
  }

  const handleChangeGroup = (account: AutoAccount) => {
    setGroupAssignAccount(account)
  }

  const handleAssignAccountsToGroup = async (accountIds: number[], accountGroupId: number | null) => {
    for (const accountId of accountIds) {
      await updateAccount(accountId, { accountGroupId })
    }
  }

  const handleFilterCampaigns = (accountId: number) => {
    onFilterCampaigns?.(accountId)
  }

  const getLoginColor = (login: string) => {
    switch (login) {
      case 'đã đăng nhập': return 'var(--accent-success)'
      case 'chưa đăng nhập':
      case 'checkpoint': return 'var(--accent-error)'
      default: return 'var(--text-tertiary)'
    }
  }

  /** Việc cần làm ngay trên thẻ của khung bên trái (như Web): mở lại, đăng nhập, tiếp tục. Không có việc gì thì không có nút. */
  const [quickBusyId, setQuickBusyId] = useState<number | null>(null)
  const renderQuickAction = (account: AutoAccount) => {
    const viaBrowser = account.flatformType === 'facebook' || account.flatformType === 'tiktok' || isZaloWebAccount(account)
    const lost = account.flatformType !== 'sms' && account.flatformType !== 'web' && account.loginStatus !== 'đã đăng nhập'
    const action = !account.isActive ? { label: 'Mở lại', run: () => handleEnable(account) }
      : lost && viaBrowser ? { label: 'Mở trình duyệt', run: () => handleViewBrowser(account.id) }
        : lost && account.flatformType === 'zalo' ? { label: 'Quét mã QR', run: () => handleZaloLogin(account) }
          : lost && account.flatformType === 'email' ? { label: 'Sửa tài khoản', run: () => handleEdit(account) }
            : account.status === 'tạm dừng' && account.flatformType !== 'sms' ? { label: 'Tiếp tục', run: () => handleResume(account) } : null
    if (!action) return null
    const run = async () => {
      setQuickBusyId(account.id)
      try { await action.run() } catch (error) {
        useUiStore.getState().showAlert(getErrorMessage(error, 'Không đổi được trạng thái tài khoản.'), 'error')
      } finally { setQuickBusyId(null) }
    }
    return (
      <button type="button" className={`btn btn-sm btn-secondary account-card-quick${lost && account.isActive ? ' is-urgent' : ''}`} disabled={quickBusyId === account.id}
        onClick={event => { event.stopPropagation(); void run() }} onKeyDown={event => event.stopPropagation()}>{action.label}</button>
    )
  }

  /** Bấm một tài khoản ở khung bên trái: lọc chiến dịch của tài khoản đó, bấm lại để bỏ lọc. */
  const toggleCampaignFilter = (accountId: number) => onFilterCampaigns?.(side?.filterAccountId === accountId ? null : accountId)
  const openCardMenu = (event: React.MouseEvent<HTMLButtonElement>, account: AutoAccount) => {
    event.stopPropagation()
    if (contextMenu?.account.id === account.id) { setContextMenu(null); return }
    const rect = event.currentTarget.getBoundingClientRect()
    // Mở sang bên phải nút: hết chỗ phía dưới thì menu lật lên mà vẫn không che nút.
    setContextMenu({ account, position: { x: rect.right + 4, y: rect.top } })
  }
  /** Mũi tên lên / xuống đi qua "Tất cả chiến dịch" và các tài khoản. */
  const moveCardFocus = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (!side || (event.key !== 'ArrowDown' && event.key !== 'ArrowUp')) return
    const items = [...event.currentTarget.querySelectorAll<HTMLElement>('[data-account-nav]')]
    const current = items.findIndex(item => item === event.target || item.contains(event.target as Node))
    const next = items[current + (event.key === 'ArrowDown' ? 1 : -1)]
    if (!next) return
    event.preventDefault()
    next.focus()
  }

  const renderAccountCard = (account: AutoAccount) => {
    const isSmsAccount = account.flatformType === 'sms'
    const showSecondaryMeta = account.accountGroupName || account.proxyName || (side ? account.hasDisabledActions && account.isActive : !isSmsAccount)
    const isBrowsing = account.isActive && account.status !== 'tạm dừng' && webEnrichmentIds.has(account.id)
    const runningCampaigns = runningCampaignsByAccountId.get(account.id) || []
    // Khung bên trái xét như Web: có chiến dịch đang chạy là đang chạy, SMS chưa có máy gửi là việc cần xử lý.
    const visualState = isBrowsing || (side && runningCampaigns.length > 0) ? 'running'
      : side && isSmsAccount && account.isActive && !account.mobileDeviceId ? 'blocked' : getAccountVisualState(account)
    const statusText = isBrowsing || (side && visualState === 'running') ? 'đang chạy' : !account.isActive ? 'vô hiệu hóa' : account.status === 'chờ xử lý' ? 'sẵn sàng' : account.status
    // Tên loại đã có ở tiêu đề nhóm nên thẻ của khung bên trái gom đăng nhập + trạng thái vào một dòng; mất đăng nhập thì không ghi "sẵn sàng".
    const showStatusInline = side && !(statusText === 'sẵn sàng' && !isAccountLoggedIn(account))
    const visualClass = `status-${visualState}`
    const runningCampaignNames = runningCampaigns.map(campaign => campaign.name)
    const runningCampaignLabel = runningCampaignNames.length > 1
      ? `${runningCampaignNames[0]} +${runningCampaignNames.length - 1}`
      : runningCampaignNames[0] || ''
    const timeLine = accountTimeLine(account, accountSort, accountLastRunAt, Date.now())
    const selected = side?.filterAccountId === account.id
    const activate = () => side ? toggleCampaignFilter(account.id) : onOpenAccountInfo(account.id)
    const runningTitle = `Đang chạy: ${isBrowsing ? 'Làm giàu lịch sử Web' : runningCampaignNames.join(', ')}`
    const runningContent = <>
      <Play size={10} fill="currentColor" aria-hidden="true" />
      <strong>{isBrowsing ? 'Làm giàu lịch sử Web' : runningCampaignLabel}</strong>
    </>
    const openRunning = side?.onOpenCampaign && !isBrowsing && runningCampaigns[0]

    return (
      <div
        key={account.id}
        className={`account-card ${visualClass} ${!account.isActive ? 'disabled' : ''}${selected ? ' is-selected' : ''}`}
        role="button"
        tabIndex={0}
        data-account-nav={side ? account.id : undefined}
        aria-pressed={side ? selected : undefined}
        // Bấm đúp luôn lọc theo tài khoản này và mở Thông tin tài khoản (cú bấm thứ hai không bỏ lọc).
        onClick={event => {
          if (side && event.detail === 1) filterBeforeClickRef.current = { accountId: account.id, filterAccountId: side.filterAccountId }
          if (!side || event.detail < 2) activate()
        }}
        onMouseDown={side ? event => { if (event.detail > 1) event.preventDefault() } : undefined}
        onDoubleClick={side ? () => {
          const before = filterBeforeClickRef.current?.accountId === account.id ? filterBeforeClickRef.current.filterAccountId : side.filterAccountId
          onFilterCampaigns?.(account.id)
          onOpenAccountInfo(account.id, { filterAccountId: before })
        } : undefined}
        onKeyDown={event => {
          if (event.key !== 'Enter' && event.key !== ' ') return
          event.preventDefault()
          activate()
        }}
        onContextMenu={(e) => handleContextMenu(e, account)}
        title={side ? 'Bấm để xem chiến dịch của tài khoản này; bấm đúp để xem thông tin; chuột phải để mở menu' : 'Click để mở tab Tài khoản; nhấn chuột phải để mở menu'}
      >
        <div className="account-card-info">
          <div className="account-card-name">
            <span className="account-status-dot" aria-hidden="true" />
            <span className="account-card-name-text" title={account.name}>{account.name}</span>
            {side && (
              <button type="button" className="account-card-menu" aria-label={`Thao tác với ${account.name}`} aria-haspopup="menu" aria-expanded={contextMenu?.account.id === account.id} title="Thao tác"
                onMouseDown={event => { if (contextMenu?.account.id === account.id) event.stopPropagation() }}
                onClick={event => openCardMenu(event, account)} onDoubleClick={event => event.stopPropagation()} onKeyDown={event => event.stopPropagation()}>
                <MoreVertical size={14} aria-hidden="true" />
              </button>
            )}
          </div>
          <div className="account-card-meta">
            {!side && <span className="account-tag" style={{ color: 'var(--accent-info)' }}>
              {isZaloServerAccount(account) ? 'Zalo (web)' : getAccountPlatformLabel(account)}
            </span>}
            {isSmsAccount && (
              <span
                className="account-card-login-status"
                style={{ color: account.mobileDeviceId ? 'var(--accent-success)' : 'var(--accent-error)' }}
              >
                {account.mobileDeviceId ? ACCOUNT_LIST_TEXT.smsDevice : ACCOUNT_LIST_TEXT.smsNoDevice}
              </span>
            )}
            {!isSmsAccount && (
              <span
                className="account-card-login-status"
                style={{
                  color: visualState === 'disabled' || visualState === 'restricted'
                    ? 'var(--account-card-accent)'
                    : getLoginColor(account.loginStatus)
                }}
              >
                {account.flatformType === 'web' && !account.webSite ? WEBSITE_ACCOUNT_TEXT.noLogin
                  : account.loginStatus === 'checkpoint' ? 'cần xác minh' : account.loginStatus}
              </span>
            )}
            {showStatusInline && <span className="account-card-status">{statusText}</span>}
          </div>
          {account.flatformType === 'web' && websiteCapabilityText(account) ? (
            <div className="account-card-capability">{websiteCapabilityText(account)}</div>
          ) : null}
          {showSecondaryMeta && (
            <div className="account-card-meta">
              {!side && !isSmsAccount && <span className="account-card-status">{statusText}</span>}
              {account.hasDisabledActions && account.isActive && (
                <span className="account-restricted-tag">hạn chế hành động</span>
              )}
              {account.accountGroupName && (
                <span className="account-group-tag" title={account.accountGroupName}>{account.accountGroupName}</span>
              )}
              {account.proxyName && (
                <span className="account-group-tag" title={`${account.proxyProtocol}://${account.proxyHost}:${account.proxyPort}`}>
                  {account.proxyName}
                </span>
              )}
            </div>
          )}
          {account.facebookRandomRunEnabled && <span className="random-mode-badge">Chạy ngẫu nhiên</span>}
          {account.flatformType === 'web' && account.isActive && (
            <button type="button" className={`btn btn-sm account-card-browser ${account.webSite && account.loginStatus !== 'đã đăng nhập' ? 'btn-primary' : 'btn-secondary'}`}
              onClick={event => { event.stopPropagation(); handleViewBrowser(account.id) }}
              onKeyDown={event => event.stopPropagation()}>
              <ExternalLink size={12} /> Mở trình duyệt
            </button>
          )}
          {(isBrowsing || runningCampaignNames.length > 0) && (openRunning ? (
            <button type="button" className="account-card-running-campaign" title={`${runningTitle}. Bấm để mở chiến dịch.`}
              onClick={event => { event.stopPropagation(); side?.onOpenCampaign?.(openRunning.id) }}
              onDoubleClick={event => event.stopPropagation()} onKeyDown={event => event.stopPropagation()}>{runningContent}</button>
          ) : (
            <div className="account-card-running-campaign" title={runningTitle}>{runningContent}</div>
          ))}
          {campaignLoad?.has(account.id) && (
            <div className="account-card-load">
              <AccountLoadTags load={campaignLoad.get(account.id)} needsLogin={!isAccountLoggedIn(account)}
                hideBusyCount={isBrowsing || runningCampaignNames.length > 0}
                onOpenCampaign={side?.onOpenCampaign ? id => side.onOpenCampaign?.(id) : undefined} />
            </div>
          )}
          {timeLine ? <div className="account-card-time">{timeLine}</div> : null}
          {side && renderQuickAction(account)}
        </div>
      </div>
    )
  }

  return (
    <div className="campaign-panel">
      <div className="campaign-panel-header">
        <span className="campaign-panel-title">Tài khoản{side && accounts.length > 0 ? <span className="account-panel-count">{accounts.length}</span> : null}</span>
        <div className="campaign-panel-header-actions">
          <button className="btn btn-secondary btn-icon" onClick={() => openGroupManager()} title="Nhóm tài khoản">
            <FolderCog size={14} />
          </button>
          <button className="btn btn-primary btn-icon" onClick={openCreateForm} title="Thêm tài khoản">
            <Plus size={14} />
          </button>
          {side && (
            <button type="button" className="btn btn-ghost btn-icon account-panel-collapse" onClick={side.onCollapse} aria-label="Ẩn khung tài khoản" title="Ẩn khung tài khoản">
              <ChevronsLeft size={15} />
            </button>
          )}
        </div>
      </div>

      {showForm && (
        <div className="modal-overlay account-form-modal-overlay" onMouseDown={closeAccountForm}>
          <div className="modal account-form-modal" onMouseDown={event => event.stopPropagation()}>
            <div className="modal-header">
              <div>
                <div className="modal-title">{editingAccount ? 'Sửa tài khoản' : 'Thêm tài khoản'}</div>
                <div className="account-info-subtitle">
                  {editingAccount ? editingAccount.name : 'Tạo tài khoản automation mới'}
                </div>
              </div>
              <button
                className="btn btn-ghost btn-icon"
                onClick={closeAccountForm}
                title="Đóng"
                disabled={savingAccount}
                type="button"
              >
                <X size={16} />
              </button>
            </div>

            <div className="modal-body account-form-modal-body">
              <div className="account-form-grid">
                <div className="stepper-form-group">
                  <label>Tên tài khoản <span className="required">*</span></label>
                  <input
                    type="text"
                    placeholder="Tên tài khoản"
                    value={formData.name}
                    onChange={e => setFormData(prev => ({ ...prev, name: e.target.value }))}
                    className="stepper-input"
                    autoFocus
                  />
                </div>

                <div className="stepper-form-group">
                  <label>Loại tài khoản</label>
                  <select
                    value={formAccountType}
                    onChange={e => handleAccountTypeChange(e.target.value)}
                    className="stepper-input"
                    disabled={!canChangeAccountType}
                  >
                    {(!editingAccount || editingAccount.flatformType === 'facebook') && canUseFacebookAccount && (
                      <option value="facebook">Facebook</option>
                    )}
                    {(!editingAccount || editingZaloAccount) && showZaloQrOption && (
                      <option value="zalo_qr">Zalo (mã QR)</option>
                    )}
                    {(!editingAccount || editingZaloAccount) && showZaloWebOption && (
                      <option value="zalo_web">Zalo (trình duyệt)</option>
                    )}
                    {(!editingAccount || editingZaloAccount) && showZaloServerOption && (
                      <option value="zalo_server">Zalo (web) - Chạy trên server</option>
                    )}
                    {(!editingAccount || editingAccount.flatformType === 'email') && canUseEmailFeature && (
                      <option value="email">Email</option>
                    )}
                    {(showGeneralWebsite || websiteSites.length > 0) && (
                      <option value="web">Website</option>
                    )}
                    {(!editingAccount || editingAccount.flatformType === 'tiktok') && canUseTiktokAccount && (
                      <option value="tiktok">TikTok</option>
                    )}
                  </select>
                  {formData.flatformType === 'web' && (websiteSites.length > 0 || showGeneralWebsite) && (
                    <div className="account-website-sites" role="radiogroup" aria-label="Trang">
                      <span className="account-website-sites-label">Trang</span>
                      <div className="account-website-sites-grid">
                        {websiteSites.map(site => (
                          <button key={site} type="button" role="radio" aria-checked={formData.webSite === site}
                            className={`account-website-site${formData.webSite === site ? ' is-active' : ''}`}
                            disabled={!!editingAccount} onClick={() => handleAccountTypeChange(`web:${site}`)}>
                            {LISTING_SITE_LABELS[site]}
                          </button>
                        ))}
                        {showGeneralWebsite && (
                          <button type="button" role="radio" aria-checked={!formData.webSite}
                            className={`account-website-site is-wide${!formData.webSite ? ' is-active' : ''}`}
                            disabled={!!editingAccount} onClick={() => handleAccountTypeChange('web:')}>
                            Website chung (chỉ để tìm data)
                          </button>
                        )}
                      </div>
                    </div>
                  )}
                  {formData.flatformType === 'web' && formData.webSite && (
                    <div className="account-form-hint">
                      Tài khoản {LISTING_SITE_LABELS[formData.webSite]} là một trình duyệt riêng để đăng tin lên {LISTING_SITE_LABELS[formData.webSite]}.
                      Lưu xong, mở trình duyệt của tài khoản này và tự đăng nhập {LISTING_SITE_LABELS[formData.webSite]}; app không lưu mật khẩu.
                    </div>
                  )}
                  {formData.flatformType === 'web' && !formData.webSite && (
                    <div className="account-form-hint">
                      Tài khoản Website là một trình duyệt riêng để quét data từ batdongsan, Trang Vàng, nhatot. Không cần đăng nhập. Muốn lấy SĐT
                      batdongsan thì mở trình duyệt của tài khoản này và đăng nhập batdongsan.
                    </div>
                  )}
                </div>

                <div className="stepper-form-group">
                  <label>Nhóm tài khoản</label>
                  <div className="account-form-inline-field">
                    <select
                      value={formData.accountGroupId ?? ''}
                      onChange={e => setFormData(prev => ({
                        ...prev,
                        accountGroupId: e.target.value ? Number(e.target.value) : null
                      }))}
                      className="stepper-input"
                    >
                      <option value="">Không thuộc nhóm</option>
                      {formAccountGroups.map(group => (
                        <option key={group.id} value={group.id}>{group.name}</option>
                      ))}
                    </select>
                    <button
                      className="btn btn-secondary btn-icon"
                      onClick={() => openGroupManager(formData.flatformType)}
                      title="Tạo hoặc sửa nhóm"
                      type="button"
                    >
                      <FolderCog size={14} />
                    </button>
                  </div>
                </div>

                <div className="stepper-form-group">
                  <label htmlFor="account-form-proxy">Proxy</label>
                  <div className="account-form-inline-field">
                    <ProxySearchSelect
                      id="account-form-proxy"
                      proxies={proxies}
                      value={formData.proxyId}
                      onChange={proxyId => setFormData(prev => ({ ...prev, proxyId }))}
                      currentStaffId={authUser?.staffId}
                      current={editingAccount?.proxyId ? {
                        id: editingAccount.proxyId,
                        name: editingAccount.proxyName,
                        protocol: editingAccount.proxyProtocol,
                        host: editingAccount.proxyHost,
                        port: editingAccount.proxyPort
                      } : null}
                    />
                    <button
                      className="btn btn-secondary btn-icon"
                      onClick={() => openProxyManager(formData.flatformType)}
                      title="Tạo hoặc sửa proxy"
                      type="button"
                    >
                      <ServerCog size={14} />
                    </button>
                  </div>
                </div>
              </div>

              {canUseEmailFeature && formData.flatformType === 'email' && (
                <div className="account-form-email-section">
                  <div className="account-form-section-title">Cấu hình SMTP</div>
                  <div className="account-form-email-grid">
                    <div className="stepper-form-group">
                      <label>Email gửi <span className="required">*</span></label>
                      <input className="stepper-input" value={emailConfig.fromEmail} onChange={e => setEmailConfig(p => ({ ...p, fromEmail: e.target.value }))} />
                    </div>
                    <div className="stepper-form-group">
                      <label>Thương hiệu</label>
                      <input className="stepper-input" placeholder="Tên người gửi" value={emailConfig.brandName || ''} onChange={e => setEmailConfig(p => ({ ...p, brandName: e.target.value }))} />
                    </div>
                    <div className="stepper-form-group">
                      <label>Username <span className="required">*</span></label>
                      <input className="stepper-input" value={emailConfig.user} onChange={e => setEmailConfig(p => ({ ...p, user: e.target.value }))} />
                    </div>
                    <div className="stepper-form-group">
                      <label>Password <span className="required">*</span></label>
                      <input className="stepper-input" type="password" value={emailConfig.pass} onChange={e => setEmailConfig(p => ({ ...p, pass: e.target.value }))} />
                    </div>
                    <div className="stepper-form-group">
                      <label>Reply-To</label>
                      <input className="stepper-input" value={emailConfig.replyTo || ''} onChange={e => setEmailConfig(p => ({ ...p, replyTo: e.target.value }))} />
                    </div>
                    <div className="stepper-form-group">
                      <label>Email CC</label>
                      <input className="stepper-input" value={emailConfig.cc || ''} onChange={e => setEmailConfig(p => ({ ...p, cc: e.target.value }))} />
                    </div>
                    <div className="stepper-form-group">
                      <label>Server name <span className="required">*</span></label>
                      <input className="stepper-input" placeholder="SMTP host" value={emailConfig.host} onChange={e => setEmailConfig(p => ({ ...p, host: e.target.value }))} />
                    </div>
                    <div className="stepper-form-group">
                      <label>Port</label>
                      <div className="account-form-inline-field account-form-port-row">
                        <input className="stepper-input" type="number" value={emailConfig.port} onChange={e => setEmailConfig(p => ({ ...p, port: Number(e.target.value) || 0 }))} />
                        <label className="account-form-checkbox">
                          <input type="checkbox" checked={emailConfig.secure} onChange={e => setEmailConfig(p => ({ ...p, secure: e.target.checked, port: e.target.checked ? 465 : 587 }))} />
                          <span>SSL</span>
                        </label>
                      </div>
                    </div>
                  </div>

                  <button className="btn btn-secondary account-form-test-button" onClick={handleVerifyEmail} disabled={verifyingEmail} type="button">
                    {verifyingEmail && <Loader2 size={14} className="animate-spin" />}
                    {verifyingEmail ? 'Đang kiểm tra...' : 'Kiểm tra kết nối'}
                  </button>
                </div>
              )}
            </div>

            <div className="modal-footer">
              <button className="btn btn-ghost" onClick={closeAccountForm} disabled={savingAccount} type="button">Huỷ</button>
              {!editingAccount && formData.flatformType === 'facebook' && <button className="btn btn-secondary" type="button" disabled={savingAccount}
                onClick={() => { setShowForm(false); setShowFacebookImport(true) }}>Đăng nhập FB tự động với 2FA</button>}
              <button className="btn btn-primary" onClick={handleSubmit} disabled={savingAccount || !formData.name.trim()} type="button">
                {savingAccount && <Loader2 size={14} className="animate-spin" />}
                {savingAccount ? 'Đang lưu...' : editingAccount ? 'Cập nhật' : 'Tạo'}
              </button>
            </div>
          </div>
        </div>
      )}

      {accounts.length > 0 && (
        <div className="account-list-toolbar" aria-label="Bộ lọc tài khoản">
          <label className="account-list-search">
            <Search size={13} aria-hidden="true" />
            <input
              type="search"
              value={accountSearch}
              placeholder={ACCOUNT_LIST_TEXT.search}
              aria-label={ACCOUNT_LIST_TEXT.search}
              onChange={event => setAccountSearch(event.target.value)}
            />
          </label>
          <div className="account-list-controls">
            <div className="account-list-filter" ref={accountFilterRef}>
              <button
                type="button"
                className={`account-list-filter-button${activeAccountFilterCount > 0 || accountFilterOpen ? ' is-active' : ''}`}
                aria-expanded={accountFilterOpen}
                aria-haspopup="dialog"
                onClick={() => setAccountFilterOpen(open => !open)}
              >
                <SlidersHorizontal size={13} aria-hidden="true" />
                {activeAccountFilterCount > 0 ? ACCOUNT_LIST_TEXT.filterWithCount(activeAccountFilterCount) : ACCOUNT_LIST_TEXT.filter}
              </button>
              {accountFilterOpen && (
                <div className="account-list-filter-popover" role="dialog" aria-label={ACCOUNT_LIST_TEXT.filterTitle}>
                  <div className="account-list-filter-title">{ACCOUNT_LIST_TEXT.filterTitle}</div>
                  <label>
                    <span>{ACCOUNT_LIST_TEXT.platform}</span>
                    <select
                      value={accountFilters.platform}
                      onChange={event => setAccountFilter({ platform: event.target.value as AccountPlatformFilter })}
                    >
                      <option value="all">{ACCOUNT_LIST_TEXT.all} ({accounts.length})</option>
                      {accountPlatformOptions.map(key => (
                        <option key={key} value={key}>
                          {ACCOUNT_LIST_TEXT.platforms[key]} ({accountFilterCounts.platform.get(key) || 0})
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    <span>{ACCOUNT_LIST_TEXT.login}</span>
                    <select
                      value={accountFilters.login}
                      onChange={event => setAccountFilter({ login: event.target.value as AccountLoginFilter })}
                    >
                      <option value="all">{ACCOUNT_LIST_TEXT.all} ({accounts.length})</option>
                      {(['logged', 'not_logged', 'checkpoint'] as const).map(key => (
                        <option key={key} value={key}>{ACCOUNT_LIST_TEXT.logins[key]} ({accountFilterCounts.login.get(key) || 0})</option>
                      ))}
                    </select>
                  </label>
                  <label>
                    <span>{ACCOUNT_LIST_TEXT.run}</span>
                    <select
                      value={accountFilters.run}
                      onChange={event => setAccountFilter({ run: event.target.value as AccountRunFilter })}
                    >
                      <option value="all">{ACCOUNT_LIST_TEXT.all} ({accounts.length})</option>
                      {(['running', 'pending', 'paused', 'disabled', 'restricted'] as const).map(key => (
                        <option key={key} value={key}>{ACCOUNT_LIST_TEXT.runs[key]} ({accountFilterCounts.run.get(key) || 0})</option>
                      ))}
                    </select>
                  </label>
                  {campaignLoad && (
                    <label>
                      <span>Chiến dịch</span>
                      <select value={effectiveLoadFilter} onChange={event => setLoadFilter(event.target.value as 'all' | 'free' | 'overlap')}>
                        <option value="all">{ACCOUNT_LIST_TEXT.all} ({accounts.length})</option>
                        <option value="free">{ACCOUNT_LOAD_FREE_LABEL} ({loadCounts.free})</option>
                        <option value="overlap">{ACCOUNT_LOAD_OVERLAP_FILTER} ({loadCounts.overlap})</option>
                      </select>
                    </label>
                  )}
                  {accountGroups.length > 0 && (
                    <label>
                      <span>{ACCOUNT_LIST_TEXT.group}</span>
                      <select
                        value={String(accountFilters.group)}
                        onChange={event => setAccountFilter({ group: event.target.value === 'all' ? 'all' : Number(event.target.value) })}
                      >
                        <option value="all">{ACCOUNT_LIST_TEXT.all} ({accounts.length})</option>
                        {accountGroups.map(group => (
                          <option key={group.id} value={String(group.id)}>{group.name} ({accountFilterCounts.group.get(group.id) || 0})</option>
                        ))}
                      </select>
                    </label>
                  )}
                  <div className="account-list-filter-actions">
                    <button type="button" className="btn btn-secondary btn-sm" onClick={clearAccountFilters} disabled={activeAccountFilterCount === 0}>
                      {ACCOUNT_LIST_TEXT.clear}
                    </button>
                    <button type="button" className="btn btn-primary btn-sm" onClick={() => setAccountFilterOpen(false)}>
                      {ACCOUNT_LIST_TEXT.done}
                    </button>
                  </div>
                </div>
              )}
            </div>
            <label className="account-list-sort">
              <span>{ACCOUNT_LIST_TEXT.sort}</span>
              <select
                value={accountSort}
                aria-label={ACCOUNT_LIST_TEXT.sort}
                onChange={event => updateAccountListView({ ...accountListView, sort: event.target.value as AccountSortKey })}
              >
                {accountSortOptions.map(key => (
                  <option key={key} value={key}>{ACCOUNT_LIST_TEXT.sorts[key]}</option>
                ))}
              </select>
            </label>
          </div>
          {activeAccountFilterCount > 0 && (
            <div className="account-list-filtering">
              <span>{ACCOUNT_LIST_TEXT.filtering(shownAccountCount, accounts.length)}</span>
              <button type="button" onClick={clearAccountFilters}>{ACCOUNT_LIST_TEXT.clear}</button>
            </div>
          )}
        </div>
      )}

      <div className="campaign-panel-content" onKeyDown={side ? moveCardFocus : undefined}>
        {side && accounts.length > 0 && (
          <button type="button" className="account-panel-all" data-account-nav="all" aria-pressed={side.filterAccountId === null} onClick={() => onFilterCampaigns?.(null)}>
            <Layers size={14} aria-hidden="true" /> Tất cả chiến dịch
          </button>
        )}
        {accounts.length === 0 ? (
          <div className="empty-state"><div className="empty-state-text">Chưa có tài khoản</div></div>
        ) : shownAccountCount === 0 ? (
          <div className="empty-state"><div className="empty-state-text">{ACCOUNT_LIST_TEXT.empty}</div></div>
        ) : (
          <>
            {accountTypeGroups.map(group => (
              <div key={group.key} className="account-type-group" data-group={group.key}>
                <div className="account-type-group-title">{group.label}</div>
                {group.accounts.map(renderAccountCard)}
              </div>
            ))}
            {emptyListingSites.length ? (
              <div className="account-type-group" data-testid="account-website-empty">
                <div className="account-type-group-title">{emptyListingSites.map(site => LISTING_SITE_LABELS[site]).join(' · ')}</div>
                <div className="account-website-empty">{WEBSITE_ACCOUNT_TEXT.empty}</div>
              </div>
            ) : null}
          </>
        )}
      </div>

      {/* Context Menu */}
      {contextMenu && (
        <AccountContextMenu
          account={contextMenu.account}
          position={contextMenu.position}
          onClose={() => setContextMenu(null)}
          onViewBrowser={handleViewBrowser}
          onReloadPage={handleReloadPage}
          onCheckLogin={handleCheckLogin}
          onOpenFacebookBusinessVerify={handleOpenFacebookBusinessVerify}
          onRandomToggle={account => void toggleRandom(account)}
          onRandomConfig={account => setRandomConfig({ account, enable: false })}
          onRandomPlan={account => onOpenRandomPlan(account.id)}
          onWebEnrichment={setWebEnrichmentAccount}
          onFacebookCredentials={setFacebookCredentialsAccount}
          onFacebookRestore={async account => {
            try {
              await window.electronAPI.facebookLogin.restore(account.id)
              await loadAccounts()
              useUiStore.getState().showAlert('Đã xác minh phiên Facebook hiện tại.', 'success')
            } catch (error) { useUiStore.getState().showAlert(getErrorMessage(error, 'Không đăng nhập lại được Facebook.'), 'error') }
          }}
          onZaloLogin={handleZaloLogin}
          onCheckZaloSession={handleCheckZaloSession}
          onLogoutZalo={handleLogoutZalo}
          onResetSmsMobileDevice={handleResetSmsMobileDevice}
          onResume={handleResume}
          onPause={handlePause}
          onEnable={handleEnable}
          onDisable={handleDisable}
          onViewInfo={handleViewInfo}
          onEdit={handleEdit}
          onChangeGroup={handleChangeGroup}
          onDelete={handleDelete}
          onFilterCampaigns={handleFilterCampaigns}
        />
      )}

      {webEnrichmentAccount && <WebEnrichmentModal key={webEnrichmentAccount.id} account={webEnrichmentAccount}
        onClose={() => { setWebEnrichmentAccount(null); void loadAccounts() }}/>}
      {randomConfig && <FacebookRandomRunConfigModal key={randomConfig.account.id} account={randomConfig.account} enableAfterSave={randomConfig.enable}
        onClose={() => { setRandomConfig(null); void loadAccounts() }}/>}
      {showFacebookImport && <FacebookImportModal accountGroupId={formData.accountGroupId} proxyId={formData.proxyId}
        onClose={() => { setShowFacebookImport(false); void loadAccounts() }}/>}
      {facebookCredentialsAccount && <FacebookCredentialsModal account={facebookCredentialsAccount}
        onClose={() => { setFacebookCredentialsAccount(null); void loadAccounts() }}/>}

      {infoAccount && (
        <AccountInfoModal
          account={infoAccount}
          onClose={() => setInfoAccount(null)}
        />
      )}

      {showGroupManager && (
        <AccountGroupManagerModal
          groups={accountGroups}
          accounts={accounts}
          initialPlatform={groupManagerPlatform}
          onClose={() => setShowGroupManager(false)}
          onCreateGroup={createAccountGroup}
          onUpdateGroup={updateAccountGroup}
          onDeleteGroup={deleteAccountGroup}
          onAssignAccounts={handleAssignAccountsToGroup}
        />
      )}

      {showProxyManager && (
        <ProxyManagerModal
          proxies={proxies}
          accounts={accounts}
          initialPlatform={proxyManagerPlatform}
          onClose={() => setShowProxyManager(false)}
          onCreateProxy={createProxy}
          onUpdateProxy={updateProxy}
          onDeleteProxy={deleteProxy}
          onProxyCreated={(proxy) => {
            setFormData(prev => ({ ...prev, proxyId: proxy.id }))
          }}
        />
      )}

      {groupAssignAccount && (
        <AccountGroupAssignModal
          account={groupAssignAccount}
          groups={accountGroups}
          onClose={() => setGroupAssignAccount(null)}
          onManageGroups={(platform) => {
            setGroupAssignAccount(null)
            openGroupManager(platform)
          }}
          onSave={async (accountId, accountGroupId) => {
            await handleAssignAccountsToGroup([accountId], accountGroupId)
          }}
        />
      )}

      {zaloLoginAccount && (
        <div style={zaloOverlayStyle}>
          <div style={zaloModalStyle}>
            <div style={zaloModalHeaderStyle}>
              <div>
                <strong>Đăng nhập Zalo</strong>
                <div style={zaloModalSubTextStyle}>{zaloLoginAccount.name}</div>
              </div>
              <button className="btn btn-ghost btn-sm" onClick={handleCloseZaloLogin} disabled={zaloLoginCancelling}>
                {zaloLoginCancelling ? 'Đang đóng...' : 'Đóng'}
              </button>
            </div>
            <div style={zaloQrBodyStyle}>
              {zaloLoginEvent?.qrImage ? (
                <img src={zaloLoginEvent.qrImage} alt="Zalo QR" style={zaloQrImageStyle} />
              ) : zaloLoginEvent?.status === 'scanned' ? (
                <div style={zaloScannedProfileStyle}>
                  {zaloLoginEvent.avatarUrl ? (
                    <img src={zaloLoginEvent.avatarUrl} alt="" style={zaloScannedAvatarStyle} />
                  ) : (
                    <div style={zaloScannedAvatarPlaceholderStyle}>
                      {(zaloLoginEvent.displayName || zaloLoginAccount.name || 'Z').trim().charAt(0).toUpperCase()}
                    </div>
                  )}
                  <div style={zaloScannedNameStyle}>{zaloLoginEvent.displayName || zaloLoginAccount.name}</div>
                </div>
              ) : zaloLoginEvent?.status === 'expired' ? (
                <div style={zaloQrExpiredStyle}>
                  <strong>Mã QR đã hết hạn</strong>
                </div>
              ) : (
                <div style={zaloQrPlaceholderStyle}>
                  {zaloLoginStarting && <Loader2 size={18} className="animate-spin" />}
                </div>
              )}
              {zaloLoginEvent?.qrImage && zaloQrRemainingSeconds !== null && (
                <div style={zaloQrCountdownStyle}>
                  Mã QR hết hạn sau {formatQrRemaining(zaloQrRemainingSeconds)}
                </div>
              )}
              {zaloLoginEvent?.avatarUrl && zaloLoginEvent.status !== 'scanned' && (
                <img src={zaloLoginEvent.avatarUrl} alt="" style={zaloAvatarStyle} />
              )}
              <div style={zaloModalMessageStyle}>
                {zaloLoginEvent?.displayName && zaloLoginEvent.status !== 'scanned' && <strong>{zaloLoginEvent.displayName}</strong>}
                <span>{zaloLoginEvent?.message || 'Đang chờ trạng thái đăng nhập Zalo...'}</span>
                {(zaloLoginEvent?.status === 'expired' || zaloLoginEvent?.status === 'error') && (
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    onClick={() => handleZaloLogin(zaloLoginAccount)}
                    disabled={zaloLoginStarting}
                    style={zaloRetryButtonStyle}
                  >
                    {zaloLoginStarting && <Loader2 size={14} className="animate-spin" />}
                    {zaloLoginStarting ? 'Đang tạo QR...' : zaloLoginEvent.status === 'error' ? 'Thử lại' : 'Đăng nhập lại'}
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

const zaloOverlayStyle: React.CSSProperties = {
  position: 'fixed',
  inset: 0,
  background: 'rgba(0, 0, 0, 0.45)',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  zIndex: 1000
}

const zaloModalStyle: React.CSSProperties = {
  width: 'min(360px, calc(100vw - 32px))',
  background: 'var(--bg-primary)',
  border: '1px solid var(--border-primary)',
  borderRadius: 8,
  boxShadow: 'var(--shadow-lg)',
  padding: 16
}

const zaloModalHeaderStyle: React.CSSProperties = {
  display: 'flex',
  alignItems: 'flex-start',
  justifyContent: 'space-between',
  gap: 12,
  marginBottom: 16
}

const zaloModalSubTextStyle: React.CSSProperties = {
  color: 'var(--text-tertiary)',
  fontSize: 12,
  marginTop: 2
}

const zaloQrBodyStyle: React.CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  alignItems: 'center',
  gap: 12
}

const zaloQrImageStyle: React.CSSProperties = {
  width: 220,
  height: 220,
  objectFit: 'contain',
  border: '1px solid var(--border-primary)',
  borderRadius: 8,
  background: '#fff'
}

const zaloQrCountdownStyle: React.CSSProperties = {
  color: 'var(--text-tertiary)',
  fontSize: 12,
  lineHeight: 1.4,
  textAlign: 'center'
}

const zaloQrPlaceholderStyle: React.CSSProperties = {
  width: 220,
  height: 220,
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  border: '1px solid var(--border-primary)',
  borderRadius: 8,
  background: 'var(--bg-secondary)'
}

const zaloQrExpiredStyle: React.CSSProperties = {
  width: 220,
  height: 220,
  display: 'flex',
  flexDirection: 'column',
  alignItems: 'center',
  justifyContent: 'center',
  gap: 8,
  padding: 18,
  border: '1px solid var(--border-primary)',
  borderRadius: 8,
  background: 'var(--bg-secondary)',
  color: 'var(--text-secondary)',
  fontSize: 13,
  lineHeight: 1.4,
  textAlign: 'center'
}

const zaloScannedProfileStyle: React.CSSProperties = {
  width: 220,
  height: 220,
  display: 'flex',
  flexDirection: 'column',
  alignItems: 'center',
  justifyContent: 'center',
  gap: 10,
  padding: 16,
  border: '1px solid var(--border-primary)',
  borderRadius: 8,
  background: 'var(--bg-secondary)',
  textAlign: 'center'
}

const zaloScannedAvatarStyle: React.CSSProperties = {
  width: 76,
  height: 76,
  borderRadius: 38,
  objectFit: 'cover',
  border: '1px solid var(--border-primary)'
}

const zaloScannedAvatarPlaceholderStyle: React.CSSProperties = {
  width: 76,
  height: 76,
  borderRadius: 38,
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  background: 'var(--bg-tertiary)',
  color: 'var(--text-primary)',
  border: '1px solid var(--border-primary)',
  fontSize: 28,
  fontWeight: 700
}

const zaloScannedNameStyle: React.CSSProperties = {
  maxWidth: '100%',
  color: 'var(--text-primary)',
  fontSize: 14,
  fontWeight: 600,
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap'
}

const zaloAvatarStyle: React.CSSProperties = {
  width: 40,
  height: 40,
  borderRadius: 20,
  objectFit: 'cover'
}

const zaloRetryButtonStyle: React.CSSProperties = {
  alignSelf: 'center',
  marginTop: 4,
  display: 'inline-flex',
  alignItems: 'center',
  gap: 6
}

const zaloModalMessageStyle: React.CSSProperties = {
  minHeight: 40,
  color: 'var(--text-secondary)',
  fontSize: 13,
  textAlign: 'center',
  display: 'flex',
  flexDirection: 'column',
  gap: 4
}
