import CampaignEditDialogs from './components/CampaignPanels/CampaignEditDialogs'
import { useDesktopUiPolling } from './hooks/useDesktopUiPolling'
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import TopBar, { type AppPage } from './components/TopBar/TopBar'
import AppUtilityTopbar from './components/TopBar/AppUtilityTopbar'
import CampaignPage from './pages/CampaignPage'
import BrowserPage, { type BrowserOpenRequest } from './pages/BrowserPage'
import type { EffectivenessNavigation } from './components/EffectivenessReports/effectivenessApi'
import { useAutomationNavStore } from './stores/automationNavStore'
import LoginPage from './pages/LoginPage'
import RenewalPage from './pages/RenewalPage'
import { useThemeStore } from './stores/themeStore'
import { useCampaignStore } from './stores/campaignStore'
import { useShallow } from 'zustand/react/shallow'
import { useAuthStore } from './stores/authStore'
import { useUiStore } from './stores/uiStore'
import { useUiLayoutStore } from './stores/uiLayoutStore'
import AlertModal from './components/CampaignPanels/AlertModal'
import ToastHost from './components/Toast/ToastHost'
import CommandPalette, { type PaletteScreen } from './components/CommandPalette/CommandPalette'
import StartupSnapshotPreview, { useStartupSnapshot } from './components/StartupSnapshot/StartupSnapshotPreview'
import { useUiSnapshotSync } from './lib/uiSnapshotSync'
import { lazyModal, whenIdle } from './lib/lazyModal'
import KeepAlivePage from './lib/KeepAlivePage'
import ConfirmModal from './components/CampaignPanels/ConfirmModal'
import UpdateModal from './components/UpdateModal/UpdateModal'
import type { GeneralSettingsMenu, GeneralSettingsOpenOptions, OpenGeneralSettings } from './components/Settings/GeneralSettingsModal'
import CustomerFeedbackLauncher from './components/CustomerFeedback/CustomerFeedbackLauncher'
import AkaAssistantHost from './components/AkaAssistant/AkaAssistantHost'
import { assistantDesktopRoute } from './components/AkaAssistant/desktopRoutes'
import { useAkaAssistantStore } from './stores/akaAssistantStore'
import ZaloRuntimeRestartRequiredModal from './components/ZaloRuntimeRestartRequiredModal'
import AppNotificationBar from './components/AppNotificationBar/AppNotificationBar'
import RenewalReminderBanner from './components/RenewalReminder/RenewalReminderBanner'
import RenewalReminderHost from './components/RenewalReminder/RenewalReminderHost'
import EmailPromptHost from './components/EmailPrompt/EmailPromptHost'
import ListingCaptchaHost from './components/ListingPost/ListingCaptchaHost'
import UpgradePortalHost from './components/UpgradePortal/UpgradePortalHost'
import { useRenewalReminderStore } from './stores/renewalReminderStore'
import type { NotificationSelectRequest } from './pages/NotificationsPage'
import type { NotificationTarget } from './components/Notifications/notificationTargets'
import { useNotificationUnreadSync } from './stores/notificationCenterStore'
import NotificationToast from './components/Notifications/NotificationToast'
import type { ContentTemplateChannelName, DataGroupCampaignNavigationRequest } from '../../shared/types'
import { canAccessAdmin } from '../../shared/admin'
import { canManageStaff } from '../../shared/staffManagement'
import FacebookMessagesPage from './pages/FacebookMessagesPage'
import { canUsePlatform } from './utils/entitlements'
import { useKeywordBotStatesSubscription } from './components/KeywordBot/keywordBotApi'
import { useKeywordBotStore } from './stores/keywordBotStore'
import { useBrowserOpenStore } from './stores/browserOpenStore'

const ChatPage = lazy(() => import('./pages/ChatPage'))
const CrmPage = lazy(() => import('./pages/CrmPage'))
const AdminPage = lazy(() => import('./pages/AdminPage'))
const StaffManagementPage = lazy(() => import('./pages/StaffManagementPage'))
// Trình soạn Workflow (chỉ admin akaBiz) kéo theo Monaco ~9 MB: tách khỏi gói chính.
const WorkflowEditorV2 = lazy(() => import('./components/v2/WorkflowEditorV2'))
// Các màn và cửa sổ dưới đây chỉ tải khi mở lần đầu, mở app chỉ cần trang Chiến dịch.
const EffectivenessReportsHub = lazy(() => import('./components/EffectivenessReports/EffectivenessReportsHub'))
const AutomationHub = lazy(() => import('./pages/AutomationHub'))
const EventBotPage = lazy(() => import('./pages/EventBotPage'))
const KeywordBotPage = lazy(() => import('./pages/KeywordBotPage'))
const ContentTemplatePage = lazy(() => import('./pages/ContentTemplatePage'))
const NotificationsPage = lazy(() => import('./pages/NotificationsPage'))
const DataScanModal = lazyModal(() => import('./components/DataScan/DataScanModal'))
const DataGroupManagerModal = lazyModal(() => import('./components/DataScan/DataGroupManagerModal'))
const GeneralSettingsModal = lazyModal(() => import('./components/Settings/GeneralSettingsModal'))
const ContentTemplateManagerModal = lazyModal(() => import('./components/Settings/ContentTemplateManagerModal'))
const AffPartnerModal = lazyModal(() => import('./components/AffPartner/AffPartnerModal'))
const EngineErrorReviewModal = lazyModal(() => import('./components/EngineErrorReview/EngineErrorReviewModal'))
const AccountProfileModal = lazyModal(() => import('./components/Settings/AccountProfileModal'))
const ChangePasswordModal = lazyModal(() => import('./components/Settings/ChangePasswordModal'))
const MediaLibraryModal = lazyModal(() => import('./components/Media/MediaLibraryModal'))
const ProxyManagerModal = lazyModal(() => import('./components/CampaignPanels/ProxyManagerModal'))

interface UpdateInfo {
  localVersion: string
  remoteVersion: string
}

type UpdateCheckSource = 'startup' | 'manual' | 'periodic'

const UPDATE_CHECK_INTERVAL_MS = 60 * 60 * 1000

export default function App() {
  const {
    user,
    initializing,
    zaloRuntimeRestartRequired,
    rehydrateFromStorage,
    handleSessionExpired,
    handleUserUpdated,
    handleZaloRuntimeRestartRequired,
    renewal,
    handleRenewalRequired
  } = useAuthStore()
  const { theme } = useThemeStore()
  // Danh sách lần trước: hiện ngay trong lúc tự đăng nhập, lưu lại sau khi có dữ liệu mới (mục A4 của phương án tốc độ).
  const startupSnapshot = useStartupSnapshot(initializing)
  useUiSnapshotSync(!!user)
  const {
    accounts,
    proxies,
    loadAccounts,
    loadProxies,
    createProxy,
    updateProxy,
    deleteProxy,
    loadCampaigns,
    loadCampaignActions,
    upsertCampaign
  } = useCampaignStore(useShallow(state => ({ accounts: state.accounts, proxies: state.proxies, loadAccounts: state.loadAccounts, loadProxies: state.loadProxies, createProxy: state.createProxy, updateProxy: state.updateProxy, deleteProxy: state.deleteProxy, loadCampaigns: state.loadCampaigns, loadCampaignActions: state.loadCampaignActions, upsertCampaign: state.upsertCampaign })))
  const canOpenWorkflowEditor = !!user?.isAdminAkabiz
  const canOpenAdmin = canAccessAdmin(user)
  const canOpenStaffManagement = canManageStaff(user)
  // Default to campaigns; workflow-editor is only available for akaBiz admin staff.
  const [activePage, setActivePage] = useState<AppPage>('campaigns')
  // Khung Trợ lý aka đang mở: thông báo nổi không hiện đè lên khung (mục thông báo đã có trong hộp trò chuyện).
  const assistantOpen = useAkaAssistantStore(state => state.open)
  const [chatOpenedSessionId, setChatOpenedSessionId] = useState<string | null>(null)
  // "Trả lời khách" của tin nhắc Trợ lý aka (V701): mở hội thoại Chat Web ở trang Chat.
  const [chatOpenRequest, setChatOpenRequest] = useState<{ conversationId: string; requestId: number } | null>(null)
  const chatOpenRequestSeq = useRef(0)
  const [crmOpenedStaffKey, setCrmOpenedStaffKey] = useState<string | null>(null)
  const chatSessionId = user?.chatWebEnabledAtLogin ? user.chatWebSessionId : undefined
  const crmStaffKey = user?.organizationId === 1 ? `${user.organizationId}:${user.staffId}` : undefined
  // Trang Tin nhắn (Facebook + TikTok theo gói) giữ webview tin nhắn chạy ngầm để đếm tin chưa đọc; dựng lại theo nhân viên + phạm vi.
  const messagesScope = useMemo(() => ({
    facebook: Boolean(user && canUsePlatform('facebook', user.entitlements)),
    tiktok: user?.tiktokEnabled === true
  }), [user])
  const facebookMessagesKey = user && (messagesScope.facebook || messagesScope.tiktok)
    ? `${user.organizationId}:${user.staffId}:${messagesScope.facebook ? 'f' : ''}${messagesScope.tiktok ? 't' : ''}`
    : undefined
  const handlePageChange = useCallback((page: AppPage) => {
    if (page === 'admin' && !canOpenAdmin) return
    if (page === 'staff-management' && !canOpenStaffManagement) return
    if (page === 'chat') {
      if (!chatSessionId) return
      setChatOpenedSessionId(chatSessionId)
    }
    if (page === 'crm') {
      if (!crmStaffKey) return
      setCrmOpenedStaffKey(crmStaffKey)
    }
    setActivePage(page)
  }, [chatSessionId, crmStaffKey, canOpenAdmin, canOpenStaffManagement])

  useEffect(() => {
    if (!canOpenStaffManagement) setActivePage(previous => previous === 'staff-management' ? 'campaigns' : previous)
  }, [canOpenStaffManagement])

  useEffect(() => {
    if (!canOpenAdmin) setActivePage(previous => previous === 'admin' ? 'campaigns' : previous)
  }, [canOpenAdmin])

  useEffect(() => {
    setChatOpenedSessionId(null)
    setActivePage(previous => previous === 'chat' ? 'campaigns' : previous)
  }, [chatSessionId])
  useEffect(() => {
    setCrmOpenedStaffKey(null)
    setActivePage(previous => previous === 'crm' ? 'campaigns' : previous)
  }, [crmStaffKey])
  const [browserOpenRequest, setBrowserOpenRequest] = useState<BrowserOpenRequest | null>(null)
  const browserOpenRequestSeq = useRef(0)
  const [showDataScan, setShowDataScan] = useState(false)
  const [showMediaLibrary, setShowMediaLibrary] = useState(false)
  const [showProxyManager, setShowProxyManager] = useState(false)
  const [showContentTemplates, setShowContentTemplates] = useState(false)
  const [contentTemplateInitialChannel, setContentTemplateInitialChannel] = useState<ContentTemplateChannelName | undefined>()
  const [showDataGroups, setShowDataGroups] = useState(false)
  const [dataGroupCampaignRequest, setDataGroupCampaignRequest] = useState<DataGroupCampaignNavigationRequest | null>(null)
  const dataGroupCampaignRequestSeq = useRef(0)
  const [dataGroupInitialId, setDataGroupInitialId] = useState<number | null>(null)
  const [accountOpenRequest, setAccountOpenRequest] = useState<{ accountId: number; requestId: number } | null>(null)
  const accountOpenRequestSeq = useRef(0)
  const [notificationSelectRequest, setNotificationSelectRequest] = useState<NotificationSelectRequest | null>(null)
  const notificationSelectRequestSeq = useRef(0)
  const [generalSettingsRequest, setGeneralSettingsRequest] = useState<(GeneralSettingsOpenOptions & { menu: GeneralSettingsMenu; returnFocusTo: HTMLElement | null }) | null>(null)
  const [showChangePassword, setShowChangePassword] = useState(false)
  const [showAffPartner, setShowAffPartner] = useState(false)
  const [showEngineErrorReview, setShowEngineErrorReview] = useState(false)
  const [showAccountProfile, setShowAccountProfile] = useState(false)
  const [localVersion, setLocalVersion] = useState('')
  const [checkingUpdate, setCheckingUpdate] = useState(false)
  const [availableUpdate, setAvailableUpdate] = useState<UpdateInfo | null>(null)
  const [showUpdateModal, setShowUpdateModal] = useState(false)
  const authBootstrapStarted = useRef(false)
  const startupUpdateCheckStarted = useRef(false)
  const runtimePlatform = window.electronAPI?.platform || 'unknown'
  const platformClass = `platform-${runtimePlatform}`
  const hasZaloServerAccounts = accounts.some(account => account.isZaloServer)
  useDesktopUiPolling(user ? `${user.organizationId}:${user.staffId}` : null, activePage === 'campaigns', hasZaloServerAccounts)
  useNotificationUnreadSync(user ? `${user.organizationId}:${user.staffId}` : null, activePage)
  // Đăng xuất / đổi tài khoản thì đóng hộp thoại giới thiệu để không mở lại cho tài khoản khác.
  const affPartnerScope = user ? `${user.organizationId}:${user.staffId}` : null
  useEffect(() => { setShowAffPartner(false); setShowEngineErrorReview(false) }, [affPartnerScope])
  // Mục "Đối tác akaBiz": mở thẳng trang đối tác của cổng bằng trình duyệt ngoài. Không mở được (mất mạng, không gọi được
  // trình duyệt) thì hiện hộp thoại trong app: có mã, link, câu báo lỗi và nút thử lại.
  const affPartnerOpening = useRef(false)
  const openAffPartnerPortal = useCallback(() => {
    if (affPartnerOpening.current) return
    affPartnerOpening.current = true
    const open = window.electronAPI?.affPartnerOpenPortal
    void (open ? open() : Promise.resolve({ ok: false as const }))
      .then(result => { if (!result.ok) setShowAffPartner(true) }, () => setShowAffPartner(true))
      .finally(() => { affPartnerOpening.current = false })
  }, [])

  const openNotifications = useCallback((notificationId?: number) => {
    if (notificationId) setNotificationSelectRequest({ notificationId, requestId: ++notificationSelectRequestSeq.current })
    setActivePage('notifications')
  }, [])

  // Nút "Mở nhanh" trong trang Thông báo: chiến dịch/tài khoản mở ở trang Chiến dịch, nhóm data mở hộp Nhóm data,
  // "Gói sắp hết hạn" mở cửa sổ Gia hạn gói (chỉ khi đang có lời nhắc gia hạn; không có thì store bỏ qua).
  const openNotificationTarget = useCallback((target: NotificationTarget) => {
    if (target.kind === 'renewal') {
      useRenewalReminderStore.getState().openWindow()
      return
    }
    if (target.kind === 'chat') {
      if (!chatSessionId) return
      setChatOpenedSessionId(chatSessionId)
      setChatOpenRequest({ conversationId: target.conversationId, requestId: ++chatOpenRequestSeq.current })
      setActivePage('chat')
      return
    }
    if (target.kind === 'campaign') {
      setActivePage('campaigns')
      setDataGroupCampaignRequest({ requestId: ++dataGroupCampaignRequestSeq.current, mode: 'open', campaignId: target.id })
      return
    }
    if (target.kind === 'account') {
      setActivePage('campaigns')
      setAccountOpenRequest({ accountId: target.id, requestId: ++accountOpenRequestSeq.current })
      return
    }
    setDataGroupInitialId(target.id)
    setShowDataGroups(true)
  }, [chatSessionId])

  // Nút trong Báo cáo hiệu quả: mở chiến dịch, Quét data (kiểm tra SĐT), Nhóm data hoặc Mẫu nội dung.
  const navigateFromReport = useCallback((target: EffectivenessNavigation) => {
    if (target.kind === 'campaign') {
      setActivePage('campaigns')
      setDataGroupCampaignRequest({ requestId: ++dataGroupCampaignRequestSeq.current, mode: 'open', campaignId: target.campaignId })
      return
    }
    if (target.kind === 'dataScan') { setShowDataScan(true); return }
    if (target.kind === 'dataGroups') {
      setDataGroupInitialId(null)
      setShowDataGroups(true)
      return
    }
    setActivePage(target.kind === 'contentTemplates' ? 'content-templates' : 'campaigns')
  }, [])

  // Tự động hóa: nút "Thêm chiến dịch" mở form trống ở trang Chiến dịch.
  const openNewCampaignForm = useCallback(() => {
    setActivePage('campaigns')
    setDataGroupCampaignRequest({ requestId: ++dataGroupCampaignRequestSeq.current, mode: 'create' })
  }, [])

  // Thông báo nổi: mở trong khung Trợ lý aka (mục thông báo của hộp); Trợ lý không dùng được thì mở trang Thông báo như cũ.
  const openNotificationFromToast = useCallback((notificationId: number) => {
    const assistant = useAkaAssistantStore.getState()
    if (assistant.available !== true) {
      openNotifications(notificationId)
      return
    }
    assistant.openPanel({ notificationId, fallback: () => openNotifications(notificationId) })
  }, [openNotifications])

  // Nút / link trong câu trả lời của Trợ lý aka (đường dẫn kiểu Web) → màn tương ứng của Desktop.
  const openAssistantPath = useCallback((path: string) => {
    const route = assistantDesktopRoute(path)
    if (!route) return
    switch (route.kind) {
      case 'campaign':
      case 'account':
        openNotificationTarget({ kind: route.kind, id: route.id })
        return
      case 'campaigns':
      case 'accounts':
        setActivePage('campaigns')
        return
      case 'dataGroup':
        setDataGroupInitialId(route.id)
        setShowDataGroups(true)
        return
      case 'notification':
        openNotifications(route.id ?? undefined)
        return
      case 'newCampaign':
        openNewCampaignForm()
        return
      case 'facebookMessages':
        if (facebookMessagesKey) setActivePage('fb-messages')
        return
      case 'emailNotifications':
        setGeneralSettingsRequest({ menu: 'emailNotifications', returnFocusTo: null })
        return
      case 'media':
        setShowMediaLibrary(true)
        return
      case 'chat':
        if (chatSessionId) openNotificationTarget({ kind: 'chat', conversationId: route.conversationId })
        else window.open(`https://chat.akabiz.biz/c/${encodeURIComponent(route.conversationId)}`, '_blank', 'noopener')
        return
      case 'external':
        window.open(route.url, '_blank', 'noopener')
    }
  }, [chatSessionId, facebookMessagesKey, openNewCampaignForm, openNotificationTarget, openNotifications])

  // Link "Tự động hóa › Từ chiến dịch" / "Xem tự động hóa" ở form chiến dịch và dòng nhóm.
  useEffect(() => {
    useAutomationNavStore.getState().setShowPage(() => setActivePage('automations'))
    return () => useAutomationNavStore.getState().setShowPage(null)
  }, [])

  // Trang Quy trình nhúng (Web) bấm link ra ngoài Tự động hóa: mở màn tương ứng của Desktop.
  useEffect(() => {
    const subscribe = window.electronAPI?.onJourneyWebNavigateOut
    if (!subscribe) return
    return subscribe(target => {
      if (target.kind === 'campaign') {
        setActivePage('campaigns')
        setDataGroupCampaignRequest({ requestId: ++dataGroupCampaignRequestSeq.current, mode: 'open', campaignId: target.campaignId, openFormIfEditable: target.edit })
      } else if (target.kind === 'newCampaign') {
        openNewCampaignForm()
      } else if (target.kind === 'campaigns') {
        setActivePage('campaigns')
      } else if (target.kind === 'dataGroup') {
        setDataGroupInitialId(target.groupId)
        setShowDataGroups(true)
      } else if (target.kind === 'account') {
        setActivePage('campaigns')
        setAccountOpenRequest({ accountId: target.accountId, requestId: ++accountOpenRequestSeq.current })
      } else if (target.kind === 'accounts') {
        setActivePage('campaigns')
      } else if (target.kind === 'fromCampaigns') {
        useAutomationNavStore.getState().open('campaigns')
      }
    })
  }, [openNewCampaignForm])

  useEffect(() => {
    const handleDataGroupCampaignNavigation = (event: Event) => {
      const detail = (event as CustomEvent<Pick<DataGroupCampaignNavigationRequest, 'mode' | 'campaignId' | 'group' | 'openFormIfEditable'>>).detail
      if (!detail || (detail.mode === 'open' && !detail.campaignId) || (detail.mode === 'create' && !detail.group)) return
      setActivePage('campaigns')
      setDataGroupCampaignRequest({
        ...detail,
        requestId: ++dataGroupCampaignRequestSeq.current
      })
    }
    window.addEventListener('aka-agent:data-group-campaign-navigate', handleDataGroupCampaignNavigation)
    return () => window.removeEventListener('aka-agent:data-group-campaign-navigate', handleDataGroupCampaignNavigation)
  }, [])

  const startAuthBootstrap = useCallback(() => {
    if (authBootstrapStarted.current) return
    authBootstrapStarted.current = true
    void rehydrateFromStorage()
  }, [rehydrateFromStorage])

  useEffect(() => {
    if (!window.electronAPI?.onAuthSessionExpired) return
    return window.electronAPI.onAuthSessionExpired((payload) => {
      handleSessionExpired(payload?.message)
    })
  }, [handleSessionExpired])

  useEffect(() => {
    if (!window.electronAPI?.onRenewalRequired) return
    return window.electronAPI.onRenewalRequired(handleRenewalRequired)
  }, [handleRenewalRequired])

  useEffect(() => {
    if (!window.electronAPI?.onAuthUserUpdated) return
    return window.electronAPI.onAuthUserUpdated((nextUser) => {
      handleUserUpdated(nextUser)
      void loadAccounts({ silent: true })
      void loadCampaigns({ silent: true })
      void loadCampaignActions()
    })
  }, [handleUserUpdated, loadAccounts, loadCampaigns, loadCampaignActions])

  useEffect(() => {
    if (!window.electronAPI?.onZaloRuntimeRestartRequired) return
    return window.electronAPI.onZaloRuntimeRestartRequired((payload) => {
      handleZaloRuntimeRestartRequired(payload)
    })
  }, [handleZaloRuntimeRestartRequired])

  const runtimeRestartModal = zaloRuntimeRestartRequired
    ? <ZaloRuntimeRestartRequiredModal payload={zaloRuntimeRestartRequired} />
    : null

  useEffect(() => {
    if (!facebookMessagesKey && activePage === 'fb-messages') setActivePage('campaigns')
  }, [facebookMessagesKey, activePage])

  // Bot từ khoá: chỉ hiện khi bộ chạy trong app báo tính năng được mở cho nhân viên này (V692; TikTok theo tiktok.campaigns, V782).
  // Hai cửa sổ hay mở nhất tải sẵn khi app đã rảnh, để lần mở đầu không phải chờ.
  const signedIn = !!user
  useEffect(() => signedIn ? whenIdle(() => { DataScanModal.preload(); DataGroupManagerModal.preload() }, 12_000) : undefined, [signedIn])
  const keywordBotSession = user && (canUsePlatform('facebook', user.entitlements) || user.tiktokEnabled === true) ? `${user.organizationId}:${user.staffId}` : null
  useKeywordBotStatesSubscription(keywordBotSession)
  const keywordBotEnabled = useKeywordBotStore(state => state.states?.enabled === true)
  const keywordBotKey = keywordBotSession && keywordBotEnabled ? keywordBotSession : null
  useEffect(() => {
    if (!keywordBotKey && activePage === 'keyword-bot') setActivePage('campaigns')
  }, [keywordBotKey, activePage])

  const canOpenEventBot = Boolean(user && canUsePlatform('zalo', user.entitlements))
  useEffect(() => {
    if (!canOpenEventBot && activePage === 'event-bot') setActivePage('campaigns')
  }, [canOpenEventBot, activePage])

  // Snap workflow-editor -> campaigns if user loses workflow access (e.g. after switching account).
  useEffect(() => {
    if (!canOpenWorkflowEditor && activePage === 'workflow-editor') {
      setActivePage('campaigns')
    }
  }, [canOpenWorkflowEditor, activePage])

  useEffect(() => {
    if (!window.electronAPI?.getAppVersion) return
    let cancelled = false
    window.electronAPI.getAppVersion()
      .then(version => {
        if (!cancelled) setLocalVersion(version)
      })
      .catch(err => console.warn('Get app version failed:', err))
    return () => {
      cancelled = true
    }
  }, [])

  const handleCheckForUpdate = useCallback(async (
    source: UpdateCheckSource = 'manual'
  ): Promise<boolean> => {
    const manual = source === 'manual'
    if (!window.electronAPI?.checkForUpdate) {
      if (manual) useUiStore.getState().showAlert('Chức năng cập nhật chưa sẵn sàng.', 'error')
      return false
    }

    setCheckingUpdate(true)
    try {
      const res = await window.electronAPI.checkForUpdate(source === 'startup')
      setLocalVersion(res.localVersion)
      if (res.hasUpdate) {
        setAvailableUpdate({ localVersion: res.localVersion, remoteVersion: res.remoteVersion })
        const requiresStartupPrompt = source === 'startup'
          && res.promptOnStartup === true
        if (manual || requiresStartupPrompt) setShowUpdateModal(true)
        return requiresStartupPrompt
      }

      if (!res.error) setAvailableUpdate(null)
      if (manual) {
        if (res.error) {
          useUiStore.getState().showAlert(`Không kiểm tra được cập nhật: ${res.error}`, 'error')
        } else {
          useUiStore.getState().showAlert(`Bạn đang dùng phiên bản mới nhất (${res.localVersion}).`, 'success')
        }
      } else if (res.error) {
        console.warn('Update check error:', res.error)
      }
      return false
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err)
      if (manual) {
        useUiStore.getState().showAlert(`Không kiểm tra được cập nhật: ${message}`, 'error')
      } else {
        console.warn('Update check failed:', err)
      }
      return false
    } finally {
      setCheckingUpdate(false)
    }
  }, [])

  // Hỏi phiên bản mới và đăng nhập cùng lúc. Bản mới thuộc loại phải hỏi lúc mở app thì tiến trình chính giữ mọi việc chạy
  // nền lại cho tới khi khách trả lời bảng (startupUpdateContinue), xem docs/ui-ux-x10/API_CONTRACT.md mục 3.
  useEffect(() => {
    if (startupUpdateCheckStarted.current) return
    startupUpdateCheckStarted.current = true
    void handleCheckForUpdate('startup')
    startAuthBootstrap()
  }, [handleCheckForUpdate, startAuthBootstrap])

  useEffect(() => {
    const timer = window.setInterval(() => {
      void handleCheckForUpdate('periodic')
    }, UPDATE_CHECK_INTERVAL_MS)
    return () => window.clearInterval(timer)
  }, [handleCheckForUpdate])

  const handleCloseUpdateModal = useCallback(() => {
    setShowUpdateModal(false)
    void window.electronAPI?.startupUpdateContinue?.().catch(err => console.warn('Startup update continue failed:', err))
    startAuthBootstrap()
  }, [startAuthBootstrap])

  const handleUpdateButtonClick = useCallback(() => {
    if (availableUpdate) {
      setShowUpdateModal(true)
      return
    }
    void handleCheckForUpdate('manual')
  }, [availableUpdate, handleCheckForUpdate])

  const openGeneralSettings: OpenGeneralSettings = (menu = 'akabiz', options = {}) => {
    setGeneralSettingsRequest({ ...options, menu, returnFocusTo: document.activeElement instanceof HTMLElement ? document.activeElement : null })
  }

  const closeGeneralSettings = () => {
    setGeneralSettingsRequest(null)
    generalSettingsRequest?.onClose?.()
  }

  /** Mục "Tài khoản" của menu mới: trang Chiến dịch + khung tài khoản bên trái (hiện lại nếu đang ẩn). */
  const openAccounts = useCallback(() => {
    handlePageChange('campaigns')
    useUiLayoutStore.getState().showAccounts()
  }, [handlePageChange])

  const openProxyManager = () => {
    void loadAccounts()
    void loadProxies()
    setShowProxyManager(true)
  }

  const requestOpenBrowser = useCallback((request: { accountId: number; reloadAfterOpen?: boolean; openUrl?: string; showPage?: boolean }) => {
    browserOpenRequestSeq.current += 1
    setBrowserOpenRequest({
      requestId: browserOpenRequestSeq.current,
      accountId: request.accountId,
      reloadAfterOpen: request.reloadAfterOpen === true,
      openUrl: request.openUrl
    })
    // showPage false: trang Trình duyệt (đang ẩn bằng visibility) vẫn xử lý yêu cầu, tab tải trang ở phía sau.
    if (request.showPage !== false) setActivePage('browsers')
  }, [])

  // Cửa sổ con (Quét data trong form chiến dịch, Nhóm data) mở tab trình duyệt của tài khoản qua store này.
  useEffect(() => {
    useBrowserOpenStore.getState().setHandler({ open: requestOpenBrowser, showPage: () => setActivePage('browsers') })
    return () => useBrowserOpenStore.getState().setHandler(null)
  }, [requestOpenBrowser])

  // Form chiến dịch và Nhóm data nằm trên document.body, đổi trang không ẩn chúng. Khi đang ở trang Trình duyệt
  // (chỉ tới được từ các cửa sổ đó bằng nút "Mở trình duyệt") CSS ẩn chúng, quay lại trang khác thì hiện như cũ.
  useEffect(() => {
    document.body.dataset.activePage = activePage
  }, [activePage])

  // Listen for realtime campaign status updates (scheduler → renderer)
  useEffect(() => {
    if (!window.electronAPI?.onCampaignStatusUpdated) return
    const unsubscribe = window.electronAPI.onCampaignStatusUpdated((signal) => {
      upsertCampaign(signal)
    })
    return unsubscribe
  }, [upsertCampaign])

  // Apply theme class to body
  useEffect(() => {
    if (theme === 'light') {
      document.body.classList.add('theme-light')
    } else {
      document.body.classList.remove('theme-light')
    }
    
    if (window.electronAPI?.setTheme) {
      window.electronAPI.setTheme(theme).catch(err => console.error('Set theme error:', err))
    }
  }, [theme])

  useEffect(() => {
    document.body.classList.add(platformClass)
    return () => {
      document.body.classList.remove(platformClass)
    }
  }, [platformClass])

  // Bảng lệnh Ctrl K: các màn hình mở được (chỉ màn hình khách đang có quyền, giống menu bên trái).
  const paletteScreens = useMemo<PaletteScreen[]>(() => {
    const items: PaletteScreen[] = [
      { key: 'campaigns', label: 'Chiến dịch', keywords: 'chien dich danh sach', run: () => handlePageChange('campaigns') },
      { key: 'accounts', label: 'Tài khoản', keywords: 'tai khoan zalo facebook nick', run: openAccounts },
      { key: 'browsers', label: 'Trình duyệt', keywords: 'trinh duyet dang nhap', run: () => handlePageChange('browsers') },
      { key: 'data-scan', label: 'Quét data', keywords: 'quet data tim khach kiem tra sdt', run: () => setShowDataScan(true) },
      { key: 'data-groups', label: 'Nhóm data', keywords: 'nhom data danh sach khach', run: () => { setDataGroupInitialId(null); setShowDataGroups(true) } },
      { key: 'content-templates', label: 'Mẫu nội dung', keywords: 'mau noi dung tin nhan', run: () => handlePageChange('content-templates') },
      { key: 'media', label: 'Media', keywords: 'anh video thu vien', run: () => setShowMediaLibrary(true) },
      { key: 'automations', label: 'Tự động hóa', keywords: 'tu dong hoa quy trinh', run: () => handlePageChange('automations') },
      { key: 'reports', label: 'Báo cáo', keywords: 'bao cao hieu qua ket qua', run: () => handlePageChange('reports') },
      { key: 'notifications', label: 'Thông báo', keywords: 'thong bao chuong', run: () => openNotifications() },
      { key: 'settings', label: 'Cài đặt chung', keywords: 'cai dat thiet lap', run: () => openGeneralSettings() }
    ]
    if (facebookMessagesKey) items.push({ key: 'fb-messages', label: 'Tin nhắn', keywords: 'tin nhan messenger facebook tiktok', run: () => handlePageChange('fb-messages') })
    if (canOpenEventBot) items.push({ key: 'event-bot', label: 'Bot sự kiện', keywords: 'bot su kien sinh nhat tag', run: () => handlePageChange('event-bot') })
    if (keywordBotKey) items.push({ key: 'keyword-bot', label: 'Bot từ khoá', keywords: 'bot tu khoa tra loi', run: () => handlePageChange('keyword-bot') })
    if (chatSessionId) items.push({ key: 'chat', label: 'akaChat', keywords: 'chat hop thu', run: () => handlePageChange('chat') })
    return items
  }, [handlePageChange, openAccounts, openNotifications, facebookMessagesKey, canOpenEventBot, keywordBotKey, chatSessionId]) // eslint-disable-line react-hooks/exhaustive-deps
  const paletteCreate = useCallback((view: 'quick' | 'full') => {
    setActivePage('campaigns')
    setDataGroupCampaignRequest({ requestId: ++dataGroupCampaignRequestSeq.current, mode: 'create', view })
  }, [])
  const paletteOpenAccount = useCallback((accountId: number) => {
    setActivePage('campaigns')
    setAccountOpenRequest({ accountId, requestId: ++accountOpenRequestSeq.current })
  }, [])
  const paletteShowCampaigns = useCallback(() => setActivePage('campaigns'), [])

  if (initializing) {
    return (
      <div className={`app-layout ${platformClass}`} style={{ alignItems: 'center', justifyContent: 'center' }}>
        <div className="app-window-drag-frame" aria-hidden="true" />
        {startupSnapshot ? (
          <StartupSnapshotPreview snapshot={startupSnapshot} statusText="Đang đăng nhập…" />
        ) : (
          <div style={{ color: 'var(--text-secondary, #aaa)', fontSize: 13 }}>
            Đang đăng nhập…
          </div>
        )}
        <AlertModal />
        <ConfirmModal />
        <CampaignEditDialogs />
        {runtimeRestartModal}
        {showUpdateModal && availableUpdate && (
          <UpdateModal
            localVersion={availableUpdate.localVersion}
            remoteVersion={availableUpdate.remoteVersion}
            onClose={handleCloseUpdateModal}
          />
        )}
      </div>
    )
  }

  if (!user) {
    return (
      <div className={`app-layout ${platformClass}`}>
        <div className="app-window-drag-frame" aria-hidden="true" />
        {renewal ? <RenewalPage /> : <LoginPage />}
        {/* Link "Nâng cấp và thanh toán" ở màn đăng nhập mở form trong phần mềm; màn Gia hạn trước đăng nhập đã có trang riêng. */}
        {!renewal && <UpgradePortalHost scope={null} />}
        <AlertModal />
        <ConfirmModal />
        <CampaignEditDialogs />
        {runtimeRestartModal}
        {showUpdateModal && availableUpdate && (
          <UpdateModal
            localVersion={availableUpdate.localVersion}
            remoteVersion={availableUpdate.remoteVersion}
            onClose={handleCloseUpdateModal}
          />
        )}
      </div>
    )
  }

  if (user.appAccess?.separateAccess && !user.appAccess.staff.akaAgentAllowed) {
    return <div className="app-loading" role="status"><p>Quyền dùng akaAgent đã bị thu hồi. Đang dừng và lưu kết quả tác vụ…</p></div>
  }

  return (
    <div className={`app-layout app-layout-authenticated ${platformClass}`}>
      <div className="app-window-drag-frame" aria-hidden="true" />
      <AppUtilityTopbar
        currentVersion={localVersion}
        availableUpdateVersion={availableUpdate?.remoteVersion}
        checkingUpdate={checkingUpdate}
        onCheckUpdate={handleUpdateButtonClick}
      />
      <AppNotificationBar key={`${user.organizationId}:${user.staffId}`} />
      <RenewalReminderBanner />
      <div className="app-content-shell">
        <TopBar
          activePage={activePage}
          onPageChange={handlePageChange}
          onOpenDataScan={() => setShowDataScan(true)}
          onOpenMediaLibrary={() => setShowMediaLibrary(true)}
          onOpenProxyManager={openProxyManager}
          onOpenDataGroups={() => {
            setDataGroupInitialId(null)
            setShowDataGroups(true)
          }}
          onOpenAccounts={openAccounts}
          onOpenAccountInfo={() => setShowAccountProfile(true)}
          onOpenGeneralSettings={() => openGeneralSettings()}
          onOpenChangePassword={() => setShowChangePassword(true)}
          onOpenAffPartner={openAffPartnerPortal}
          onOpenEngineErrorReview={() => setShowEngineErrorReview(true)}
          onOpenNotifications={openNotifications}
          currentVersion={localVersion}
          availableUpdateVersion={availableUpdate?.remoteVersion}
          checkingUpdate={checkingUpdate}
          onCheckUpdate={handleUpdateButtonClick}
        />

        <div className="app-main">
          {activePage === 'staff-management' && canOpenStaffManagement && (
            <Suspense fallback={<div className="empty-state" role="status">Đang mở Quản lý nhân viên…</div>}>
              <StaffManagementPage key={`${user.organizationId}:${user.staffId}`} />
            </Suspense>
          )}
          {activePage === 'admin' && canOpenAdmin && (
            <Suspense fallback={<div className="empty-state" role="status">Đang mở Admin akaBiz…</div>}>
              <AdminPage key={`${user.organizationId}:${user.staffId}`} />
            </Suspense>
          )}
          {crmStaffKey && crmOpenedStaffKey === crmStaffKey && (
            <div style={{ display: activePage === 'crm' ? 'flex' : 'none', flex: 1, minHeight: 0, overflow: 'hidden' }}>
              <Suspense fallback={<div className="empty-state" role="status">Đang mở CRM…</div>}>
                <CrmPage key={crmStaffKey} isActive={activePage === 'crm'} />
              </Suspense>
            </div>
          )}
          {chatSessionId && chatOpenedSessionId === chatSessionId && (
            <div style={{ display: activePage === 'chat' ? 'flex' : 'none', flex: 1, minHeight: 0, overflow: 'hidden' }}>
              <Suspense fallback={<div className="empty-state" role="status">Đang mở Chat…</div>}>
                <ChatPage key={chatSessionId} sessionId={chatSessionId} isActive={activePage === 'chat'} openRequest={chatOpenRequest} />
              </Suspense>
            </div>
          )}
          {activePage === 'notifications' && (
            <div style={{ display: 'flex', flex: 1, minHeight: 0, overflow: 'hidden' }}>
              <Suspense fallback={<div className="empty-state" role="status">Đang mở Thông báo…</div>}>
                <NotificationsPage
                  key={`${user.organizationId}:${user.staffId}`}
                  selectRequest={notificationSelectRequest}
                  onOpenTarget={openNotificationTarget}
                  scope={`${user.organizationId}:${user.staffId}`}
                  chatAvailable={!!chatSessionId}
                />
              </Suspense>
            </div>
          )}
          <div style={{ display: activePage === 'campaigns' ? 'flex' : 'none', flex: 1, minHeight: 0, overflow: 'hidden' }}>
            <CampaignPage
              isActive={activePage === 'campaigns'}
              accountOpenRequest={accountOpenRequest}
              dataGroupCampaignRequest={dataGroupCampaignRequest}
              onDataGroupCampaignRequestHandled={(requestId) => {
                setDataGroupCampaignRequest(previous => previous?.requestId === requestId ? null : previous)
              }}
              onNavigateToBrowser={requestOpenBrowser}
              onOpenGeneralSettings={openGeneralSettings}
              onOpenContentTemplates={(initialChannel) => {
                setContentTemplateInitialChannel(initialChannel)
                setShowContentTemplates(true)
              }}
              onOpenDataPage={page => navigateFromReport({ kind: page })}
              onOpenCampaign={campaignId => navigateFromReport({ kind: 'campaign', campaignId })}
              onOpenAssistantPath={openAssistantPath}
            />
          </div>

          <div style={activePage === 'browsers'
            ? { display: 'flex', flex: 1, minHeight: 0, overflow: 'hidden' }
            : { visibility: 'hidden', position: 'absolute', width: '100%', height: '100%', top: 0, left: 0, pointerEvents: 'none' }
          }>
            <BrowserPage
              openRequest={browserOpenRequest}
              onRequestHandled={(requestId) => {
                setBrowserOpenRequest(prev => prev?.requestId === requestId ? null : prev)
              }}
            />
          </div>

          {facebookMessagesKey && (
            <div style={activePage === 'fb-messages'
              ? { display: 'flex', flex: 1, minHeight: 0, overflow: 'hidden' }
              : { visibility: 'hidden', position: 'absolute', width: '100%', height: '100%', top: 0, left: 0, pointerEvents: 'none' }
            }>
              <FacebookMessagesPage
                key={facebookMessagesKey}
                isActive={activePage === 'fb-messages'}
                scope={messagesScope}
                onOpenInBrowser={(accountId) => requestOpenBrowser({ accountId })}
              />
            </div>
          )}

          {keywordBotKey && (
            <KeepAlivePage active={activePage === 'keyword-bot'} name="Bot từ khoá">
              <KeywordBotPage key={keywordBotKey} isActive={activePage === 'keyword-bot'} />
            </KeepAlivePage>
          )}

          <KeepAlivePage active={activePage === 'reports'} name="Báo cáo">
            <EffectivenessReportsHub isActive={activePage === 'reports'} onNavigate={navigateFromReport} />
          </KeepAlivePage>

          <KeepAlivePage active={activePage === 'automations'} name="Tự động hóa">
            <AutomationHub isActive={activePage === 'automations'} onNewCampaign={openNewCampaignForm} />
          </KeepAlivePage>

          <KeepAlivePage active={activePage === 'event-bot'} name="Bot sự kiện">
            <EventBotPage isActive={activePage === 'event-bot'} />
          </KeepAlivePage>

          <KeepAlivePage active={activePage === 'content-templates'} name="Mẫu nội dung">
            <ContentTemplatePage isActive={activePage === 'content-templates'} />
          </KeepAlivePage>

          {/* Conditional render thay display:none để ReactFlow measure container đúng khi mount */}
          {activePage === 'workflow-editor' && canOpenWorkflowEditor && (
            <div style={{ display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0, overflow: 'hidden' }}>
              <Suspense fallback={<div className="empty-state" role="status">Đang mở Cài đặt Workflow…</div>}>
                <WorkflowEditorV2 />
              </Suspense>
            </div>
          )}
        </div>
      </div>

      <ToastHost />
      <CommandPalette screens={paletteScreens} onCreate={paletteCreate} onOpenAccount={paletteOpenAccount} onShowCampaigns={paletteShowCampaigns} />
      <AlertModal />
      <ConfirmModal />
      <CampaignEditDialogs />
      {runtimeRestartModal}
      {showDataScan && (
        <DataScanModal onClose={() => setShowDataScan(false)} />
      )}
      {showMediaLibrary && (
        <MediaLibraryModal onClose={() => setShowMediaLibrary(false)} />
      )}
      {showProxyManager && (
        <ProxyManagerModal
          proxies={proxies}
          accounts={accounts}
          initialPlatform="facebook"
          onClose={() => setShowProxyManager(false)}
          onCreateProxy={createProxy}
          onUpdateProxy={updateProxy}
          onDeleteProxy={deleteProxy}
        />
      )}
      {showContentTemplates && (
        <ContentTemplateManagerModal
          initialChannel={contentTemplateInitialChannel}
          onClose={() => {
            setShowContentTemplates(false)
            setContentTemplateInitialChannel(undefined)
          }}
        />
      )}
      {showDataGroups && (
        <DataGroupManagerModal
          initialGroupId={dataGroupInitialId}
          onClose={() => {
            setShowDataGroups(false)
            setDataGroupInitialId(null)
          }}
          onOpenCampaign={(campaignId, options) => {
            setDataGroupCampaignRequest({
              requestId: ++dataGroupCampaignRequestSeq.current,
              mode: 'open',
              campaignId,
              openFormIfEditable: options?.openFormIfEditable
            })
          }}
          onCreateCampaignFromGroup={(group) => {
            setDataGroupCampaignRequest({
              requestId: ++dataGroupCampaignRequestSeq.current,
              mode: 'create',
              group
            })
          }}
        />
      )}
      {generalSettingsRequest && (
        <GeneralSettingsModal
          initialMenu={generalSettingsRequest.menu}
          initialAccountId={generalSettingsRequest.initialAccountId}
          returnFocusTo={generalSettingsRequest.returnFocusTo}
          onClose={closeGeneralSettings}
        />
      )}
      {showChangePassword && (
        <ChangePasswordModal onClose={() => setShowChangePassword(false)} />
      )}
      {showAffPartner && user && (
        <AffPartnerModal onClose={() => setShowAffPartner(false)} />
      )}
      {showEngineErrorReview && user?.isAdminAkabiz && (
        <EngineErrorReviewModal onClose={() => setShowEngineErrorReview(false)} />
      )}
      {showAccountProfile && (
        <AccountProfileModal onClose={() => setShowAccountProfile(false)} />
      )}
      {showUpdateModal && availableUpdate && (
        <UpdateModal
          localVersion={availableUpdate.localVersion}
          remoteVersion={availableUpdate.remoteVersion}
          onClose={handleCloseUpdateModal}
        />
      )}
      {/* Nút nổi của Trợ lý aka gộp cả Góp ý / Báo lỗi: hộp của CustomerFeedbackLauncher mở qua useCustomerFeedbackStore. */}
      <CustomerFeedbackLauncher hideLauncher />
      <AkaAssistantHost
        scope={`${user.organizationId}:${user.staffId}`}
        activePage={activePage}
        onOpenPath={openAssistantPath}
        mediaAvailable
      />
      <RenewalReminderHost scope={`${user.organizationId}:${user.staffId}`} />
      <EmailPromptHost scope={`${user.organizationId}:${user.staffId}`} />
      <ListingCaptchaHost />
      <NotificationToast
        scope={`${user.organizationId}:${user.staffId}`}
        suppressed={activePage === 'notifications' || assistantOpen}
        onOpen={openNotificationFromToast}
      />
      <UpgradePortalHost scope={`${user.organizationId}:${user.staffId}`} />
    </div>
  )
}
