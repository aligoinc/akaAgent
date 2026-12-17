import { randomUUID } from 'node:crypto'
import { desktopRuntimeSnapshot } from '../services/desktopRuntimeSnapshot'
import {
  SLEEP_GUARD_BEAT_MS, SLEEP_GUARD_SETTING_REFRESH_MS, SystemSleepGuard, parseSleepGuardSwitch, sleepGuardPlatform
} from '../services/systemSleepGuard'
import { readDesktopSleepGuardSetting } from '../data/repositories/systemSettingsRepository'
import { registerZaloPhoneCheckHandlers } from './handlers/zaloPhoneCheckHandlers'
import { registerFacebookRandomRunHandlers } from './handlers/facebookRandomRunHandlers'
import { registerWebEnrichmentHandlers } from './handlers/webEnrichmentHandlers'
import { registerSendExclusionHandlers } from './handlers/campaignSendExclusionHandlers'
import { accountOperationRegistry } from '../services/accountOperationRegistry'
import { devicePresence } from '../services/devicePresenceService'
import { desktopSession } from '../data/supabaseClient'
import { app, ipcMain, BrowserWindow, powerMonitor, session, webContents as electronWebContents } from 'electron'
import { AuthEntitlements, AuthRenewalRequired, AuthUser, IPC_EVENTS, SavedLoginCredentials, ZaloLoginQrEvent } from '../../shared/types'
import { WebviewRegistry } from '../playwright/webviewController'
import { PageControllerRegistry } from '../v2/runtime/pageController'
import { SupabaseService } from '../services/supabase'
import { CampaignScheduler } from '../services/campaignScheduler'
import { ContactLoader } from '../services/contactLoader'
import { ProxyRuntimeService } from '../services/proxyRuntimeService'
import { FacebookLoginService } from '../services/facebookLoginService'
import { registerFacebookLoginHandlers } from './handlers/facebookLoginHandlers'
import { ZaloRuntimeService } from '../services/zaloRuntimeService'
import { ZaloRealtimeGroupCampaignManager } from '../services/zaloRealtimeGroupCampaignManager'
import { createDesktopEventBot } from '../services/eventBotHost'
import { createDesktopTiktokEventBot } from '../services/tiktokEventBot/tiktokEventBotHost'
import { createDesktopListingReviewWatcher, createDesktopWebsiteLoginWatcher } from '../services/listingReviewHost'
import { WebsiteLoginTabCheck } from '../services/websiteLoginTabCheck'
import { TiktokLoginCheck, tiktokChallengeScript, type TiktokChallengeState } from '../services/tiktokLoginCheck'
import { resolveXpathByName } from '../data/repositories/elementV2Repository'
import { createDesktopListingSourceWatcher } from '../services/listingSourceHost'
import type { EventBotRuntime } from '../services/eventBotRuntime'
import { EmailRuntimeService } from '../services/emailRuntimeService'
import { ZaloServerClient } from '../services/zaloServerClient'
import { ZaloChatApiClient, isServerOnFlyRealtimeUser, serverAccountsUseChatApi } from '../services/zaloChatApiClient'
import { ZaloChatContactScanSource } from '../services/zaloChatContactScanSource'
import { ZaloLocalChatSyncService } from '../services/zaloLocalChatSyncService'
import { DesktopZaloHandoffStore } from '../services/desktopZaloHandoffStore'
import {
  DailyMaintenanceCoordinator,
  waitForDailyMaintenanceGate
} from '../services/dailyMaintenanceCoordinator'
import { AutomationProcessor } from '../services/automationProcessor'
import { listAutomations as listLegacyAutomations } from '../data/repositories/automationRepository'
import { startAccountPoller, type AccountPollerController } from '../domain/accounts/accountPoller'

import { registerBrowserHandlers } from './handlers/browserHandlers'
import { registerCampaignHandlers } from './handlers/campaignHandlers'
import { registerZaloTagAutoAddHandlers } from './handlers/zaloTagAutoAddHandlers'
import { registerCampaignDiagnosticsHandlers } from './handlers/campaignDiagnosticsHandlers'
import { registerCampaignFormAiHandlers } from './handlers/campaignFormAiHandlers'
import { registerCampaignPendingReasonHandlers } from './handlers/campaignPendingReasonHandlers'
import { registerCampaignRunPriorityHandlers } from './handlers/campaignRunPriorityHandlers'
import { registerAccountCampaignLoadHandlers } from './handlers/accountCampaignLoadHandlers'
import { registerCampaignAccountActionsHandlers } from './handlers/campaignAccountActionsHandlers'
import { registerAccountHandlers, type AccountZaloOperationController } from './handlers/accountHandlers'
import { registerAccountContactHandlers } from './handlers/accountContactHandlers'
import { registerAuthHandlers, type AuthRenewalControl } from './handlers/authHandlers'
import { registerUiSnapshotHandlers } from './handlers/uiSnapshotHandlers'
import { registerRenewalWebHandlers } from './handlers/renewalWebHandlers'
import { registerRenewalReminderHandlers } from './handlers/renewalReminderHandlers'
import { createUpgradePortalWebControl } from './handlers/upgradePortalHandlers'
import { renewalReminderService } from '../services/renewalReminderService'
import { registerChatWebHandlers } from './handlers/chatWebHandlers'
import { registerJourneyWebHandlers } from './handlers/journeyWebHandlers'
import { registerCrmWebHandlers } from './handlers/crmWebHandlers'
import { registerAdminHandlers } from './handlers/adminHandlers'
import { registerStaffManagementHandlers } from './handlers/staffManagementHandlers'
import { registerAppAccessHandlers } from './handlers/appAccessHandlers'
import { readAppAccess } from '../data/repositories/appAccessRepository'
import { readStaffAccess } from '../data/repositories/staffManagementRepository'
import { registerGroupSharingHandlers } from './handlers/groupSharingHandlers'
import { registerDataGroupExternalSyncHandlers } from './handlers/dataGroupExternalSyncHandlers'
import { registerUpdateHandlers } from './handlers/updateHandlers'
import { StartupUpdateGate } from '../services/startupUpdateGate'
import { registerV2Handlers } from './handlers/v2Handlers'
import { registerAiHandlers } from './handlers/aiHandlers'
import { registerCampaignSupportHandlers } from './handlers/campaignSupportHandlers'
import { registerAkaBizIntegrationHandlers } from './handlers/akaBizIntegrationHandlers'
import { registerCampaignImportHandlers } from './handlers/campaignImportHandlers'
import { registerContentTemplateHandlers } from './handlers/contentTemplateHandlers'
import { registerMediaHandlers } from './handlers/mediaHandlers'
import { registerCustomerFeedbackHandlers } from './handlers/customerFeedbackHandlers'
import { registerEmailNotificationHandlers } from './handlers/emailNotificationHandlers'
import { registerDesktopUiHandlers } from './handlers/desktopUiHandlers'
import { registerAppNotificationHandlers } from './handlers/appNotificationHandlers'
import { registerReportHandlers } from './handlers/reportHandlers'
import { registerMessageOptOutCustomerHandlers } from './handlers/messageOptOutCustomerHandlers'
import { registerBrowserRunLimitsHandlers } from './handlers/browserRunLimitsHandlers'
import { registerCampaignTypeVisibilityHandlers } from './handlers/campaignTypeVisibilityHandlers'
import { registerNotificationCenterHandlers } from './handlers/notificationCenterHandlers'
import { registerAffPartnerHandlers } from './handlers/affPartnerHandlers'
import { registerFindDataSourcesHandlers } from './handlers/findDataSourcesHandlers'
import { registerEmailPromptHandlers } from './handlers/emailPromptHandlers'
import { registerKeywordBotHandlers } from './handlers/keywordBotHandlers'
import { registerCampaignSheetSyncHandlers } from './handlers/campaignSheetSyncHandlers'
import { registerEngineErrorReviewHandlers } from './handlers/engineErrorReviewHandlers'
import { registerAiChatHandlers } from './handlers/aiChatHandlers'
import { registerListingPostHandlers } from './handlers/listingPostHandlers'
import { registerCampaignResultGroupsHandlers } from './handlers/campaignResultGroupsHandlers'
import { registerAiAssistantHandlers } from './handlers/aiAssistantHandlers'
import { emitAutomationUpdated, registerAutomationHandlers } from './handlers/automationHandlers'
import {
  getCurrentUser,
  getCurrentUserCredentials,
  setCurrentUser,
  setCurrentUserCredentials
} from '../data/currentUser'
import { getLocalLoginStore } from '../services/localLoginService'
import {
  blockZaloLocalStartupHandoff,
  clearZaloLocalStartupHandoffBlock,
  clearZaloRuntimeRestartRequired,
  getZaloRuntimeRestartRequired,
  isZaloLocalStartupHandoffBlocked,
  loadStaffZaloServerMode,
  loadStaffZaloServerModeSnapshot,
  markZaloRuntimeRestartRequired
} from '../data/repositories/zaloRuntimeModeRepository'
import {
  ACCOUNT_EXPIRED_MESSAGE,
  getUserZaloAccountCapabilities,
  loadOrganizationAccountProducts,
  loadOrganizationChatSyncProducts,
  loadOrganizationEntitlementAccess
} from '../data/repositories/entitlementRepository'
import { readBlockScreenshotDataUrl } from '../services/blockScreenshotService'
import { readCampaignPreviewFileDataUrl } from '../services/campaignPreviewFileService'

const VIETNAM_UTC_OFFSET_MS = 7 * 60 * 60 * 1000
const ONE_DAY_MS = 24 * 60 * 60 * 1000
const CAMPAIGN_SCHEDULER_START_DELAY_MS = 30 * 1000
const RUNTIME_ENTITLEMENT_REFRESH_INTERVAL_MS = 30 * 1000
const LOCAL_ZALO_HANDOFF_RETRY_INTERVAL_MS = 30 * 1000
const DESKTOP_HANDOFF_ACK_RETRY_INTERVAL_MS = 30 * 1000
const SESSION_EXPIRY_DAILY_CHECK_HOUR = 0
const SESSION_EXPIRY_DAILY_CHECK_MINUTE = 5
const LOGIN_RECOVERY_MAX_ATTEMPTS = 3
const LOGIN_RECOVERY_RETRY_DELAYS_MS = [1000, 3000] as const
const LOGIN_RECOVERY_FAILED_MESSAGE = 'Không thể khôi phục trạng thái tác vụ sau 3 lần thử. Ứng dụng chưa khởi chạy automation để tránh chạy trùng. Vui lòng kiểm tra kết nối và đăng nhập lại.'

const waitForRecoveryRetry = (delayMs: number): Promise<void> => (
  new Promise(resolve => setTimeout(resolve, delayMs))
)

function getNextVietnamSessionExpiryCheckDelayMs(now = new Date()): number {
  const vietnamNowMs = now.getTime() + VIETNAM_UTC_OFFSET_MS
  const vietnamNow = new Date(vietnamNowMs)
  const todayCheckVietnamMs = Date.UTC(
    vietnamNow.getUTCFullYear(),
    vietnamNow.getUTCMonth(),
    vietnamNow.getUTCDate(),
    SESSION_EXPIRY_DAILY_CHECK_HOUR,
    SESSION_EXPIRY_DAILY_CHECK_MINUTE,
    0,
    0
  )
  const nextCheckVietnamMs = todayCheckVietnamMs > vietnamNowMs
    ? todayCheckVietnamMs
    : todayCheckVietnamMs + ONE_DAY_MS
  return Math.max(1000, nextCheckVietnamMs - vietnamNowMs)
}

function hasAnyEntitlement(entitlements: Partial<AuthEntitlements> | null | undefined): boolean {
  return !!(
    entitlements?.facebookCore ||
    entitlements?.facebookFanpage ||
    entitlements?.email ||
    entitlements?.zalo ||
    entitlements?.sms
  )
}

function authEntitlementsEqual(
  left: Partial<AuthEntitlements> | null | undefined,
  right: Partial<AuthEntitlements> | null | undefined
): boolean {
  return !!left?.facebookCore === !!right?.facebookCore &&
    !!left?.facebookFanpage === !!right?.facebookFanpage &&
    !!left?.email === !!right?.email &&
    !!left?.zalo === !!right?.zalo &&
    !!left?.sms === !!right?.sms &&
    (left?.dailySendLimits?.facebookCore ?? null) === (right?.dailySendLimits?.facebookCore ?? null) &&
    (left?.dailySendLimits?.facebookFanpage ?? null) === (right?.dailySendLimits?.facebookFanpage ?? null) &&
    (left?.dailySendLimits?.email ?? null) === (right?.dailySendLimits?.email ?? null) &&
    (left?.dailySendLimits?.zalo ?? null) === (right?.dailySendLimits?.zalo ?? null) &&
    (left?.dailySendLimits?.sms ?? null) === (right?.dailySendLimits?.sms ?? null) &&
    (left?.accountLimits?.facebookCore ?? null) === (right?.accountLimits?.facebookCore ?? null) &&
    (left?.accountLimits?.facebookFanpage ?? null) === (right?.accountLimits?.facebookFanpage ?? null) &&
    (left?.accountLimits?.email ?? null) === (right?.accountLimits?.email ?? null) &&
    (left?.accountLimits?.zalo ?? null) === (right?.accountLimits?.zalo ?? null) &&
    (left?.accountLimits?.sms ?? null) === (right?.accountLimits?.sms ?? null)
}

export interface IpcHandlerRuntimeOptions {
  /** DB-backed old-day run barrier; must not wait on CampaignScheduler itself. */
  beforeDailyMaintenance?: (dateKey: string, signal: AbortSignal) => Promise<unknown>
}

export function registerIpcHandlers(
  mainWindow: BrowserWindow,
  options: IpcHandlerRuntimeOptions = {}
): void {
  const uiSnapshots = registerUiSnapshotHandlers(mainWindow)
  const startupUpdateGate = new StartupUpdateGate()
  const startupShutdown = new AbortController()
  mainWindow.once('closed', () => startupShutdown.abort())
  const chatWeb = registerChatWebHandlers(mainWindow)
  const journeyWeb = registerJourneyWebHandlers(mainWindow)
  const crmWeb = registerCrmWebHandlers(mainWindow)
  const admin = registerAdminHandlers(mainWindow)
  registerStaffManagementHandlers(mainWindow)
  registerAppAccessHandlers(mainWindow)
  registerSendExclusionHandlers(mainWindow)
  registerDataGroupExternalSyncHandlers(mainWindow)
  registerGroupSharingHandlers(mainWindow)
  const campaignSupport = registerCampaignSupportHandlers(mainWindow)
  registerMessageOptOutCustomerHandlers(mainWindow)
  registerBrowserRunLimitsHandlers(mainWindow)
  registerCampaignTypeVisibilityHandlers(mainWindow)
  registerNotificationCenterHandlers(mainWindow)
  registerAiChatHandlers(mainWindow)
  registerListingPostHandlers(mainWindow)
  registerCampaignResultGroupsHandlers(mainWindow)
  registerAiAssistantHandlers(mainWindow)
  registerAffPartnerHandlers(mainWindow)
  registerFindDataSourcesHandlers(mainWindow)
  registerEmailPromptHandlers(mainWindow)
  registerCampaignSheetSyncHandlers(mainWindow)
  registerEngineErrorReviewHandlers(mainWindow)
  const supabase = new SupabaseService()
  const webviewRegistry = new WebviewRegistry()
  const pageRegistry = new PageControllerRegistry()
  const proxyRuntime = new ProxyRuntimeService((id) => supabase.getProxy(id))
  const facebookLogin = new FacebookLoginService(mainWindow, webviewRegistry, proxyRuntime)
  registerFacebookLoginHandlers(mainWindow, facebookLogin)
  const zaloServerClient = new ZaloServerClient(mainWindow)
  ipcMain.handle(IPC_EVENTS.ZALO_SERVER_OPERATION_STATE_GET, () => (
    zaloServerClient.getOperationState()
  ))
  const desktopZaloHandoffStore = new DesktopZaloHandoffStore()
  let runtimeCredentials: { username: string; password: string } | null = null
  let forceFullDesktopMaintenance = false
  let zaloRealtimeGroupManager: ZaloRealtimeGroupCampaignManager | null = null
  let eventBotRuntime: EventBotRuntime | null = null
  const emitZaloLoginQrEvent = (event: ZaloLoginQrEvent): void => {
    try {
      mainWindow.webContents.send(IPC_EVENTS.ZALO_LOGIN_QR_EVENT, event)
      if (event.status === 'success' || event.status === 'error' || event.status === 'cancelled') {
        mainWindow.webContents.send(IPC_EVENTS.ACCOUNT_STATUS_UPDATED)
        zaloRealtimeGroupManager?.refreshSoon(`zalo-login-${event.status}`)
      }
    } catch {
      // Window may be closed
    }
  }
  const zaloChatApiClient = new ZaloChatApiClient(
    emitZaloLoginQrEvent,
    event => {
      try {
        if (mainWindow.isDestroyed()) return
        if (event.channel === IPC_EVENTS.CAMPAIGN_LOG) {
          const payload = event.payload && typeof event.payload === 'object' && !Array.isArray(event.payload)
            ? { ...event.payload, source: 'server' }
            : event.payload
          mainWindow.webContents.send(event.channel, payload)
          return
        }
        if (event.channel === IPC_EVENTS.CAMPAIGN_STATUS_UPDATED) {
          const payload = event.payload && typeof event.payload === 'object' && !Array.isArray(event.payload)
            ? event.payload
            : {}
          mainWindow.webContents.send(event.channel, payload)
          return
        }
        if (event.channel === IPC_EVENTS.ACCOUNT_STATUS_UPDATED) {
          mainWindow.webContents.send(event.channel)
        }
      } catch {
        // Renderer có thể đang đóng.
      }
    },
    () => {
      try {
        if (mainWindow.isDestroyed()) return
        mainWindow.webContents.send(IPC_EVENTS.ACCOUNT_STATUS_UPDATED)
        mainWindow.webContents.send(IPC_EVENTS.CAMPAIGN_STATUS_UPDATED, {})
      } catch {
        // Renderer có thể đang đóng.
      }
    }
  )
  let chatContactLoader: ContactLoader | null = null
  let zaloLocalChatSync: ZaloLocalChatSyncService | null = null
  let phoneCheckChatMode: boolean | undefined
  const startZaloRemoteClients = (user: AuthUser, username: string, password: string): void => {
    const serverViaChatApi = serverAccountsUseChatApi(user)
    if (phoneCheckChatMode !== undefined && phoneCheckChatMode !== serverViaChatApi) stopPhoneChecks()
    phoneCheckChatMode = serverViaChatApi
    if (user.isChatSync === true) {
      zaloServerClient.stop()
      zaloChatApiClient.start(user, username, password)
      zaloLocalChatSync?.start()
      return
    }
    zaloLocalChatSync?.stop()
    // V498: tổ chức không Chat có tài khoản Server chạy trên Fly. App Server đã thả tổ chức nên không nối App Server;
    // tài khoản Server đi ChatApi (tiến trình, QR, kiểm phiên, quét data, kiểm SĐT). Không có đồng bộ Chat cục bộ.
    if (isServerOnFlyRealtimeUser(user)) {
      zaloServerClient.stop()
      zaloChatApiClient.start(user, username, password)
      return
    }
    chatContactLoader?.stopAll()
    zaloChatApiClient.stop()
    zaloServerClient.start(user, username, password)
  }
  let stopPhoneChecks = (): void => {}
  const stopZaloRemoteClients = (): void => {
    stopPhoneChecks()
    chatContactLoader?.stopAll()
    zaloServerClient.stop()
    zaloLocalChatSync?.stop()
    zaloChatApiClient.stop()
  }
  const zaloRuntime = new ZaloRuntimeService(
    supabase,
    (id) => supabase.getProxy(id),
    emitZaloLoginQrEvent,
    () => {
      try { mainWindow.webContents.send(IPC_EVENTS.ACCOUNT_STATUS_UPDATED) } catch {}
    },
    async (account, candidateZaloId) => {
      if (
        !zaloChatApiClient.canUseLocalRuntime() ||
        account.isZaloServer ||
        account.isZaloShowWeb
      ) return
      await zaloChatApiClient.validateLocalRuntimeCandidate(account.id, candidateZaloId)
    }
  )
  zaloLocalChatSync = new ZaloLocalChatSyncService(
    supabase,
    zaloChatApiClient,
    zaloRuntime
  )
  const emailRuntime = new EmailRuntimeService(supabase)
  const dailyMaintenance = new DailyMaintenanceCoordinator(async (dateKey) => {
    const user = getCurrentUser()
    if (!user) return
    const updatedCampaigns = await supabase.maintainCampaignSchedules(dateKey)
    if (updatedCampaigns.length > 0) {
      try {
        mainWindow.webContents.send(IPC_EVENTS.CAMPAIGN_STATUS_UPDATED, {})
      } catch {
        // Window may be closed
      }
    }
    if (updatedCampaigns.length > 0) {
      console.log(`[ScheduleMaintenance] updated ${updatedCampaigns.length} campaign schedules.`)
    }
    await campaignScheduler.sweepExpiredDataGroupCampaignsForMaintenance()
  }, {
    loadClock: () => supabase.getRuntimeClock(),
    beforeMaintenance: async (dateKey, signal) => {
      if (options.beforeDailyMaintenance) {
        await options.beforeDailyMaintenance(dateKey, signal)
        return
      }
      try {
        await waitForDailyMaintenanceGate(
          dateKey,
          () => supabase.checkDailyMaintenanceBarrier('desktop', dateKey),
          {
            signal,
            onWaiting: runningCampaignCount => {
              // Web hiển thị app Desktop đang chờ, kèm hướng dẫn khi chờ quá lâu.
              desktopRuntimeSnapshot.markMaintenanceWaiting(true)
              console.info(
                `[ScheduleMaintenance] waiting for ${runningCampaignCount} old-day campaign(s) to settle.`
              )
            }
          }
        )
      } finally {
        desktopRuntimeSnapshot.markMaintenanceWaiting(false)
      }
    },
    scopeKey: () => {
      const user = getCurrentUser()
      if (!user) return 'signed-out'
      return `${user.staffId}:desktop-owned`
    }
  })
  // Máy ngủ vẫn thức tạm vài giây (Mac): không nhận việc mới cho tới khi có người dùng (docs/DESKTOP_SLEEP_GUARD.md).
  let wakeSchedulerAfterSleep: () => void = () => {}
  const sleepGuard = new SystemSleepGuard({
    platform: sleepGuardPlatform(process.platform),
    idleSeconds: () => {
      const seconds = Number(powerMonitor.getSystemIdleTime())
      return Number.isFinite(seconds) && seconds >= 0 ? seconds : null
    },
    onHold: reason => console.info('[SleepGuard] hold new work after system sleep', { reason }),
    onRelease: reason => {
      console.info('[SleepGuard] release', { reason })
      wakeSchedulerAfterSleep()
    }
  })
  setInterval(() => sleepGuard.beat(), SLEEP_GUARD_BEAT_MS)
  // Công tắc theo hệ điều hành; lỗi đọc thì giữ giá trị đang dùng (mặc định: Mac bật, Windows tắt).
  const refreshSleepGuardSwitch = async (): Promise<void> => {
    if (!getCurrentUser()) return
    const raw = await readDesktopSleepGuardSetting()
    if (raw !== undefined) sleepGuard.setSwitch(parseSleepGuardSwitch(raw))
  }
  setInterval(() => { void refreshSleepGuardSwitch() }, SLEEP_GUARD_SETTING_REFRESH_MS)
  desktopRuntimeSnapshot.reset()
  desktopRuntimeSnapshot.attach(() => campaignScheduler.getRuntimeSnapshotSource())
  desktopRuntimeSnapshot.attachSleepHold(() => sleepGuard.snapshot())
  desktopRuntimeSnapshot.attachSleepRelease(() => sleepGuard.releaseSnapshot())
  const campaignScheduler = new CampaignScheduler(
    supabase,
    webviewRegistry,
    mainWindow,
    proxyRuntime,
    zaloRuntime,
    emailRuntime,
    { runtimeTarget: 'desktop', maintenanceCoordinator: dailyMaintenance,
      isAccountStartupPending: account => facebookLogin.isStartupPending(account),
      startWorkGate: () => sleepGuard.canStartWork() }
  )
  // Thôi giữ có thể xảy ra ngay trong lúc tick hỏi bộ giữ: đánh thức ở vòng sau, không gọi lồng tick.
  wakeSchedulerAfterSleep = () => setImmediate(() => campaignScheduler.wakeNow('sleep-guard-released'))
  const campaignDiagnostics = registerCampaignDiagnosticsHandlers(mainWindow, campaignScheduler)
  const campaignFormAi = registerCampaignFormAiHandlers(mainWindow)
  const automationProcessor = new AutomationProcessor({
    runtimeTarget: 'desktop',
    onUpdated: event => emitAutomationUpdated(mainWindow, event)
  })
  /**
   * Quy tắc tự động hóa cũ (`auto_automation`): bộ xử lý gọi 3 RPC mỗi 5 giây nên chỉ chạy khi nhân viên còn quy tắc
   * (đọc một lần lúc đăng nhập). Việc mới làm bằng khung "Sau khi chạy" hoặc Quy trình của Web, chạy trên máy chủ.
   * Không đọc được thì chạy như trước để không bỏ sót quy tắc đang bật.
   */
  const startAutomationProcessorIfNeeded = async (): Promise<void> => {
    let hasRules = true
    try {
      hasRules = (await listLegacyAutomations({ page: 1, pageSize: 1 })).total > 0
    } catch {
      hasRules = true
    }
    if (hasRules) await automationProcessor.start()
  }
  campaignScheduler.setPageRegistry(pageRegistry)
  const contactLoader = new ContactLoader(supabase, webviewRegistry, mainWindow, proxyRuntime, zaloRuntime)
  chatContactLoader = new ContactLoader(
    supabase,
    webviewRegistry,
    mainWindow,
    proxyRuntime,
    new ZaloChatContactScanSource(zaloChatApiClient, supabase),
    { zaloRuntimeTarget: 'server' }
  )
  zaloRealtimeGroupManager = new ZaloRealtimeGroupCampaignManager(supabase, zaloRuntime, mainWindow)
  eventBotRuntime = createDesktopEventBot(zaloRuntime, { canStartWork: () => sleepGuard.canStartWork() })
  const desktopEventBot = eventBotRuntime
  desktopRuntimeSnapshot.attachEventBot(() => desktopEventBot.snapshot())
  const keywordBot = registerKeywordBotHandlers(mainWindow, { proxyRuntime, canStartWork: () => sleepGuard.canStartWork() })
  // Đăng tin BĐS: đọc lại trạng thái duyệt của tin đã đăng theo lịch của DB (chỉ khi tổ chức bật đăng tin).
  const listingReview = createDesktopListingReviewWatcher(mainWindow, { proxyRuntime, canStartWork: () => sleepGuard.canStartWork() })
  // Đăng tin BĐS: kiểm định kỳ tài khoản Website còn đăng nhập trang không (cửa sổ ẩn, chỉ đọc).
  const websiteLogin = createDesktopWebsiteLoginWatcher(mainWindow, { proxyRuntime, canStartWork: () => sleepGuard.canStartWork() })
  // Bot sự kiện TikTok: tự trả lời comment mới trên video của tài khoản TikTok (docs/TIKTOK_EVENT_BOT_TECH.md).
  const tiktokEventBot = createDesktopTiktokEventBot({ proxyRuntime, canStartWork: () => sleepGuard.canStartWork() })
  desktopRuntimeSnapshot.attachTiktokEventBot(() => tiktokEventBot.runtime.snapshot())
  // V758: tài khoản TikTok kiểm bằng cookie phiên của vùng dữ liệu tài khoản (không mở trang).
  const tiktokLogin = new TiktokLoginCheck({
    enabled: () => getCurrentUser()?.tiktokEnabled === true,
    getAccount: id => supabase.getAccount(id),
    cookies: accountId => session.fromPartition(`persist:account_${accountId}`).cookies,
    readChallenge: async accountId => {
      const tabId = webviewRegistry.getWebContentsId(accountId)
      const tab = tabId === null ? undefined : electronWebContents.fromId(tabId)
      if (!tab || tab.isDestroyed()) return 'unknown'
      const script = tiktokChallengeScript(await resolveXpathByName('tiktok_captcha'))
      // Trang treo thì không chờ mãi: coi như chưa xác định, tài khoản giữ "checkpoint".
      return await Promise.race([
        tab.mainFrame.executeJavaScript(script) as Promise<TiktokChallengeState>,
        new Promise<TiktokChallengeState>(resolve => setTimeout(() => resolve('unknown'), 5_000))
      ])
    },
    setLoginStatus: async (account, status) => {
      await supabase.updateAccount(account.id, { loginStatus: status })
      console.log(`[TiktokLogin] Account ${account.id}: ${account.loginStatus} -> ${status}`)
      if (!mainWindow.isDestroyed()) mainWindow.webContents.send(IPC_EVENTS.ACCOUNT_STATUS_UPDATED)
    }
  })
  ipcMain.handle(IPC_EVENTS.ACCOUNT_CHECK_WEBSITE_LOGIN, async (_, accountId: number) => {
    const account = await supabase.getAccount(Number(accountId))
    if (!account) return { result: 'unknown', site: null }
    if (account.flatformType === 'tiktok') return { result: (await tiktokLogin.checkNow(account)).result, site: 'tiktok' }
    return websiteLogin.checkNow(account)
  })
  // Khách đăng nhập trong tab Trình duyệt của tài khoản Website: kiểm ngay khi tab chuyển trang thay vì chờ vòng 5 phút.
  const websiteLoginTab = new WebsiteLoginTabCheck({
    enabled: () => getCurrentUser()?.webPostEnabled === true,
    getAccount: id => supabase.getAccount(id),
    checkNow: account => websiteLogin.checkNow(account)
  })
  // Đăng tin BĐS, Copy từ nguồn: lấy tin của nguồn theo giờ khách chọn (chỉ khi tổ chức bật đăng tin).
  const listingSource = createDesktopListingSourceWatcher({ canStartWork: () => sleepGuard.canStartWork() })

  let restartRequiredActivation: Promise<void> | null = null
  let desktopZaloOwnershipRelinquished = false
  let accountZaloOperations: AccountZaloOperationController | null = null
  let accountPollerController: AccountPollerController | null = null
  let localHandoffGeneration = 0
  let localHandoffRetryTimer: ReturnType<typeof setTimeout> | null = null
  let localHandoffRetryRunningGeneration: number | null = null
  let desktopHandoffAckGeneration = 0
  let desktopHandoffAckRetryTimer: ReturnType<typeof setTimeout> | null = null

  const cancelLocalHandoffRetry = (): void => {
    localHandoffGeneration += 1
    if (localHandoffRetryTimer) clearTimeout(localHandoffRetryTimer)
    localHandoffRetryTimer = null
    localHandoffRetryRunningGeneration = null
  }

  const notifyRendererZaloRuntimeRestartRequired = (payload: ReturnType<typeof markZaloRuntimeRestartRequired>): void => {
    try {
      if (!mainWindow.isDestroyed()) {
        mainWindow.webContents.send(IPC_EVENTS.AUTH_ZALO_RUNTIME_RESTART_REQUIRED, payload)
      }
    } catch {
      // Window may be closed
    }
  }

  const acknowledgeDesktopHandoffMarker = async (
    staffId: number,
    organizationId: number,
    credentials: { username: string; password: string }
  ): Promise<boolean> => {
    const marker = desktopZaloHandoffStore.get(staffId, organizationId)
    if (!marker) return false

    try {
      const liveMode = await loadStaffZaloServerModeSnapshot(staffId)
      if (!liveMode.isZaloServer || liveMode.revision !== marker.expectedModeRevision) {
        desktopZaloHandoffStore.clear(staffId, organizationId, marker.expectedModeRevision)
        console.info('[RuntimeHandoff] Removed stale desktop handoff marker.')
        return false
      }

      const result = await zaloServerClient.requestDesktopHandoffReady(
        credentials.username,
        credentials.password,
        marker.expectedModeRevision
      )
      if (!result.success || !result.serverReady) {
        console.warn('[RuntimeHandoff] Zalo Server has not accepted the desktop handoff yet:', result)
        return false
      }
      desktopZaloHandoffStore.clear(staffId, organizationId, marker.expectedModeRevision)
      return true
    } catch (error) {
      console.warn('[RuntimeHandoff] Failed to acknowledge desktop-to-server handoff:', error)
      // Distinguish a live revision race from a transient endpoint failure.
      // During the old desktop's live activation, clearing a stale marker lets
      // the caller immediately save fresh proof for the new exact revision.
      try {
        const liveMode = await loadStaffZaloServerModeSnapshot(staffId)
        if (!liveMode.isZaloServer || liveMode.revision !== marker.expectedModeRevision) {
          desktopZaloHandoffStore.clear(staffId, organizationId, marker.expectedModeRevision)
        }
      } catch {
        // Keep the durable marker when live state cannot be revalidated. It is
        // retried conservatively after the next server-mode login.
      }
      return false
    }
  }

  const canDeferDesktopHandoffAcknowledgement = async (staffId: number): Promise<boolean> => {
    try {
      const runningState = await supabase.inspectStaffZaloRunningState(staffId)
      if (runningState.hasRunningState) {
        console.warn('[RuntimeHandoff] VPS acknowledgement is still required because Zalo rows are running:', runningState)
        return false
      }
      return true
    } catch (error) {
      // Without either a VPS acknowledgement or a clean DB snapshot, a local
      // marker is not sufficient proof for a future server process.
      console.warn('[RuntimeHandoff] Cannot prove the Zalo database is clean yet:', error)
      return false
    }
  }

  const settleDesktopHandoffMarkerBeforeExit = async (
    staffId: number,
    organizationId: number
  ): Promise<void> => {
    while (desktopZaloHandoffStore.get(staffId, organizationId)) {
      const credentials = runtimeCredentials
      if (!credentials) return
      const acknowledged = await acknowledgeDesktopHandoffMarker(
        staffId,
        organizationId,
        { ...credentials }
      )
      if (acknowledged || !desktopZaloHandoffStore.get(staffId, organizationId)) return
      if (await canDeferDesktopHandoffAcknowledgement(staffId)) return
      await new Promise(resolve => setTimeout(resolve, 5000))
    }
  }

  const cancelDesktopHandoffAckRetry = (): void => {
    desktopHandoffAckGeneration += 1
    if (desktopHandoffAckRetryTimer) clearTimeout(desktopHandoffAckRetryTimer)
    desktopHandoffAckRetryTimer = null
  }

  const scheduleDesktopHandoffAckRetry = (
    staffId: number,
    organizationId: number,
    generation: number,
    delayMs = DESKTOP_HANDOFF_ACK_RETRY_INTERVAL_MS
  ): void => {
    if (
      generation !== desktopHandoffAckGeneration ||
      desktopHandoffAckRetryTimer ||
      !desktopZaloHandoffStore.get(staffId, organizationId)
    ) {
      return
    }
    desktopHandoffAckRetryTimer = setTimeout(() => {
      desktopHandoffAckRetryTimer = null
      void (async () => {
        const user = getCurrentUser()
        const credentials = runtimeCredentials
        if (
          generation !== desktopHandoffAckGeneration ||
          !user ||
          user.staffId !== staffId ||
          user.organizationId !== organizationId ||
          !user.isZaloServer ||
          !credentials
        ) {
          return
        }
        const acknowledged = await acknowledgeDesktopHandoffMarker(
          staffId,
          organizationId,
          { ...credentials }
        )
        if (
          !acknowledged &&
          generation === desktopHandoffAckGeneration &&
          desktopZaloHandoffStore.get(staffId, organizationId)
        ) {
          scheduleDesktopHandoffAckRetry(staffId, organizationId, generation)
        }
      })()
    }, delayMs)
  }

  const activateZaloRuntimeRestartRequired = (
    liveIsZaloServer: boolean,
    liveIsZaloShowWeb = false
  ): Promise<void> => {
    const activationUser = getCurrentUser()
    const activationCredentials = runtimeCredentials ? { ...runtimeCredentials } : null
    const payload = markZaloRuntimeRestartRequired(liveIsZaloServer, liveIsZaloShowWeb)
    notifyRendererZaloRuntimeRestartRequired(payload)
    if (restartRequiredActivation) return restartRequiredActivation

    // Show Web is intentionally a restart-only setting. Do not add handoff,
    // ownership, cleanup or "mode changed while running" coordination here;
    // the user closes and reopens the app to apply the new browser mode.
    if (activationUser?.isZaloShowWeb !== liveIsZaloShowWeb) {
      restartRequiredActivation = Promise.resolve()
      return restartRequiredActivation
    }

    cancelLocalHandoffRetry()
    cancelDesktopHandoffAckRetry()
    clearZaloLocalStartupHandoffBlock()
    campaignScheduler.blockZaloRuntimeForRestart(null)
    contactLoader.blockZaloRuntimeForRestart()
    accountPollerController?.blockZaloRuntime()
    zaloRealtimeGroupManager?.stop()
    eventBotRuntime?.stop()
    stopZaloRemoteClients()

    const activation = (async () => {
      if (!activationUser) return
      while (true) {
        const currentUser = getCurrentUser()
        if (!currentUser || currentUser.staffId !== activationUser.staffId) return
        try {
          const qrSettled = await (accountZaloOperations?.stopAll() ?? zaloRuntime.cancelAllLoginQrAndWait())
          // Keep an unresolved QR entry visible to the final quit cleanup. The
          // cache/version invalidation still prevents that old login from
          // publishing a success or caching an API after the mode changed.
          zaloRuntime.clearAll({ preserveActiveQrLogins: !qrSettled })

          const [schedulerIdle, contactLoaderIdle, chatContactLoaderIdle, realtimeIdle, directOperationsIdle, accountPollerIdle, warmSessionsIdle] = await Promise.all([
            campaignScheduler.waitForZaloIdle(30_000),
            contactLoader.waitForIdle(30_000, 'zalo'),
            chatContactLoader?.waitForIdle(30_000, 'zalo') ?? Promise.resolve(true),
            zaloRealtimeGroupManager?.waitForIdle(30_000) ?? Promise.resolve(true),
            accountZaloOperations?.waitForIdle(30_000) ?? Promise.resolve(true),
            accountPollerController?.waitForZaloIdle(30_000) ?? Promise.resolve(true),
            zaloRuntime.waitForWarmSessionsIdle(30_000)
          ])
          if (qrSettled && schedulerIdle && contactLoaderIdle && chatContactLoaderIdle && realtimeIdle && directOperationsIdle && accountPollerIdle && warmSessionsIdle) {
            break
          }
          console.warn('[RuntimeMode] Waiting for every desktop Zalo producer to settle before handoff.')
        } catch (error) {
          // A rejected stop/wait is not evidence of idle. Keep the app alive
          // and retry so quit/logout cannot silently abandon unproven work.
          console.warn('[RuntimeMode] Failed to settle desktop Zalo producers; retrying:', error)
        }
        await new Promise(resolve => setTimeout(resolve, 1000))
      }

      if (!liveIsZaloServer || activationUser.isZaloServer || !activationCredentials) return

      // From this point the old local session must never bulk-reset Zalo again,
      // even if the product flag flips back to local before the process exits.
      // A later local session performs the revision-guarded recovery instead.
      desktopZaloOwnershipRelinquished = true
      campaignScheduler.abandonZaloRuntimeClaims()
      contactLoader.abandonZaloRuntimeClaims()
      zaloRealtimeGroupManager?.abandonZaloRuntimeClaims()
      zaloRuntime.abandonWarmSessionClaims()
      accountZaloOperations?.abandonClaims()
      accountPollerController?.abandonZaloClaims()

      while (true) {
        try {
          const currentUser = getCurrentUser()
          if (!currentUser || currentUser.staffId !== activationUser.staffId) return
          const liveMode = await loadStaffZaloServerModeSnapshot(activationUser.staffId)
          if (!liveMode.isZaloServer) return

          // Save proof before contacting the VPS. If the endpoint is offline or
          // the app closes immediately, the next server-mode login may retry only
          // this exact entitlement revision.
          desktopZaloHandoffStore.save({
            staffId: activationUser.staffId,
            organizationId: activationUser.organizationId,
            expectedModeRevision: liveMode.revision
          })
          const latestCredentials = runtimeCredentials
            ? { ...runtimeCredentials }
            : activationCredentials
          const acknowledged = await acknowledgeDesktopHandoffMarker(
            activationUser.staffId,
            activationUser.organizationId,
            latestCredentials
          )
          if (acknowledged) return
          // A preserved marker means only the endpoint failed. A cleared marker
          // means the revision changed, so this still-idle desktop loops and
          // creates proof for the new live server transition.
          if (desktopZaloHandoffStore.get(activationUser.staffId, activationUser.organizationId)) {
            // A local marker is only a retry aid. The VPS cannot read it, so a
            // graceful exit may defer acknowledgement only when DB is clean.
            if (await canDeferDesktopHandoffAcknowledgement(activationUser.staffId)) return
            await new Promise(resolve => setTimeout(resolve, 5000))
            continue
          }
          await new Promise(resolve => setTimeout(resolve, 1000))
        } catch (error) {
          // Do not authorize server recovery unless the durable proof was saved.
          // Quit/logout waits for this activation, so retry a failed disk write.
          console.warn('[RuntimeMode] Cannot persist desktop handoff proof yet; retrying:', error)
          await new Promise(resolve => setTimeout(resolve, 1000))
        }
      }
    })()
    restartRequiredActivation = activation
    return activation
  }

  const ensureDesktopZaloHandoffBeforeExit = async (): Promise<void> => {
    const sessionUser = getCurrentUser()
    // Server control clients do not own local Zalo work. A session with Web
    // capability also owns QR accounts locally, so it must not skip the
    // existing local<->server handoff checks.
    if (sessionUser?.isZaloServer) return
    if (sessionUser) {
      await settleDesktopHandoffMarkerBeforeExit(
        sessionUser.staffId,
        sessionUser.organizationId
      )
    }
    if (
      !sessionUser ||
      sessionUser.isZaloServer ||
      !sessionUser.entitlements.zalo ||
      desktopZaloOwnershipRelinquished
    ) {
      return
    }
    if (restartRequiredActivation) {
      await restartRequiredActivation
      return
    }

    try {
      const pendingRestart = getZaloRuntimeRestartRequired()
      if (pendingRestart?.databaseIsZaloServer) {
        await activateZaloRuntimeRestartRequired(true)
        return
      }
      const liveMode = await loadStaffZaloServerModeSnapshot(sessionUser.staffId)
      const currentUser = getCurrentUser()
      if (!currentUser || currentUser.staffId !== sessionUser.staffId) return
      if (liveMode.isZaloServer) {
        await activateZaloRuntimeRestartRequired(true)
      }
    } catch (error) {
      // Do not make every local quit depend on network availability. The
      // following reset RPC is the atomic second check and will trigger the
      // handoff if it observes server mode after this read failed/raced.
      console.warn('[RuntimeHandoff] Cannot preflight desktop ownership before exit:', error)
    }
  }

  const runScopedRecovery = async (
    reason: 'login' | 'logout' | 'quit',
    options: { excludeZalo?: boolean; zaloUncertainNoRetry?: boolean } = {}
  ): Promise<boolean> => {
    const maxAttempts = reason === 'login' ? LOGIN_RECOVERY_MAX_ATTEMPTS : 1

    for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
      const user = getCurrentUser()
      if (!user) return false

      try {
        accountOperationRegistry.stop(user.staffId)
        const [schedulerIdle, contactLoaderIdle, chatContactLoaderIdle, realtimeIdle, directOperationsIdle, accountPollerIdle, warmSessionsIdle, accountOperationsIdle] = await Promise.all([
          campaignScheduler.waitForIdle(30_000),
          contactLoader.waitForIdle(30_000),
          chatContactLoader?.waitForIdle(30_000) ?? Promise.resolve(true),
          zaloRealtimeGroupManager?.waitForIdle(30_000) ?? Promise.resolve(true),
          accountZaloOperations?.waitForIdle(30_000) ?? Promise.resolve(true),
          accountPollerController?.waitForZaloIdle(30_000) ?? Promise.resolve(true),
          zaloRuntime.waitForWarmSessionsIdle(30_000),
          accountOperationRegistry.waitForProducers(user.staffId, 30_000)
        ])
        if (!schedulerIdle || !contactLoaderIdle || !chatContactLoaderIdle || !realtimeIdle || !directOperationsIdle || !accountPollerIdle || !warmSessionsIdle || !accountOperationsIdle) {
          throw new Error('Các tiến trình automation chưa dừng hoàn toàn; recovery đã được hoãn để tránh chạy trùng.')
        }

        campaignScheduler.abandonZaloRuntimeClaims()
        contactLoader.abandonZaloRuntimeClaims()
        chatContactLoader?.abandonZaloRuntimeClaims()
        zaloRealtimeGroupManager?.abandonZaloRuntimeClaims()
        zaloRuntime.abandonWarmSessionClaims()
        accountZaloOperations?.abandonClaims()
        accountPollerController?.abandonZaloClaims()
        // Migration v219 resolves Zalo ownership from each account. The legacy
        // flag remains in the RPC contract, but this desktop must never exclude
        // every Zalo row merely because the old global snapshot says Server.
        const excludeZalo = options.excludeZalo === true
        const zaloUncertainNoRetry = options.zaloUncertainNoRetry ?? true
        await supabase.resetDesktopRunningStatuses(
          user.staffId,
          excludeZalo,
          zaloUncertainNoRetry
        )
        const recoveredUnitLeases = await supabase.recoverCampaignRuntimeUnitLeasesV2('desktop')
        if (!recoveredUnitLeases.ok) {
          throw new Error(`Không thể phục hồi unit lease Desktop (${recoveredUnitLeases.reason}).`)
        }
        await accountOperationRegistry.recover(user.staffId)
        if (reason === 'login') accountOperationRegistry.resume(user.staffId)
        campaignScheduler.clearRecoveredCampaignCleanups(user.staffId, excludeZalo ? 'non_zalo' : 'all')
        try {
          await supabase.enableDueAccountActions()
        } catch (error) {
          console.warn(`[Recovery] ${reason}: status recovery succeeded but due account actions could not be enabled:`, error)
        }
        return true
      } catch (err) {
        console.error(`[Recovery] ${reason}: attempt ${attempt}/${maxAttempts} failed:`, err)
        if (attempt < maxAttempts) {
          const retryDelay = LOGIN_RECOVERY_RETRY_DELAYS_MS[attempt - 1] ?? LOGIN_RECOVERY_RETRY_DELAYS_MS.at(-1)!
          await waitForRecoveryRetry(retryDelay)
        }
      }
    }

    return false
  }

  let sessionExpiryTimer: ReturnType<typeof setTimeout> | null = null
  let sessionExpiryCheckRunning = false

  const clearSessionExpiryTimer = (): void => {
    if (!sessionExpiryTimer) return
    clearTimeout(sessionExpiryTimer)
    sessionExpiryTimer = null
  }

  const notifyRendererSessionExpired = (message = ACCOUNT_EXPIRED_MESSAGE): void => {
    try {
      if (!mainWindow.isDestroyed()) {
        mainWindow.webContents.send(IPC_EVENTS.AUTH_SESSION_EXPIRED, { message })
      }
    } catch {
      // Window may be closed
    }
  }

  const notifyRendererUserUpdated = (user: AuthUser): void => {
    try {
      if (!mainWindow.isDestroyed()) {
        mainWindow.webContents.send(IPC_EVENTS.AUTH_USER_UPDATED, user)
      }
    } catch {
      // Window may be closed
    }
  }

  // Gán khi đăng ký auth handlers bên dưới; dùng để mở màn Gia hạn khi phiên hết vì hết gói.
  let authRenewal: AuthRenewalControl | null = null

  const expireCurrentSession = async (
    reason: 'login' | 'daily' | 'runtime' | 'renewal' | 'token',
    renewalCredentials: SavedLoginCredentials | null = null
  ): Promise<void> => {
    const user = getCurrentUser()
    if (!user) return

    campaignSupport.stop()
    campaignDiagnostics.stop()
    campaignFormAi.stop()
    const facebookStopped = facebookLogin.stop()
    accountOperationRegistry.stop(user.staffId)
    await facebookStopped
    await Promise.all([chatWeb.reset(), crmWeb.reset(), admin.reset(), journeyWeb.reset()])

    clearSessionExpiryTimer()
    cancelLocalHandoffRetry()
    cancelDesktopHandoffAckRetry()
    try {
      await keywordBot.runtime.stop()
      listingReview.stop()
      listingSource.stop()
      websiteLogin.stop()
      tiktokEventBot.stop()
      contactLoader.stopAll()
      campaignScheduler.stop()
      await automationProcessor.stop()
      accountPollerController?.blockZaloRuntime()
      stopZaloRemoteClients()
      zaloRealtimeGroupManager?.stop()
      eventBotRuntime?.stop()
      await (accountZaloOperations?.stopAll() ?? zaloRuntime.cancelAllLoginQrAndWait())
      await restartRequiredActivation?.catch(() => {})
      // Việc bot đang gửi dở: chờ có kết quả và báo DB trước khi xoá phiên Zalo.
      await eventBotRuntime?.waitForIdle(15_000)
      zaloRuntime.clearAll()
      emailRuntime.clearAll()
      await runScopedRecovery('logout')
      runtimeCredentials = null
    } catch (err) {
      console.error(`[AuthSessionExpiry] ${reason}: failed to clean up expired session:`, err)
    } finally {
      runtimeCredentials = null
      clearZaloLocalStartupHandoffBlock()
      devicePresence.stop()
      setCurrentUserCredentials(null)
      setCurrentUser(null)
      await uiSnapshots.logout(user)
      notifyRendererSessionExpired(reason === 'token' ? 'Phiên truy cập dữ liệu không còn hợp lệ. Vui lòng đăng nhập lại.' : undefined)
      if (renewalCredentials) {
        // Tổ chức hết gói: kiểm lại bằng endpoint đăng nhập rồi mở màn Gia hạn.
        void authRenewal?.offerSessionRenewal(renewalCredentials).catch(() => {
          console.warn('[AuthSessionExpiry] Chưa mở được màn Gia hạn; khách đăng nhập lại như cũ.')
        })
      }
    }
  }

  const removeTokenListener = desktopSession.onRejected(() => {
    void expireCurrentSession('token').catch(() => {})
  })
  mainWindow.once('closed', removeTokenListener)

  const runSessionExpiryCheck = async (reason: 'login' | 'daily' | 'runtime' | 'renewal'): Promise<void> => {
    if (sessionExpiryCheckRunning) return

    const checkedUser = getCurrentUser()
    if (!checkedUser) return
    const checkedCredentials = getCurrentUserCredentials()

    sessionExpiryCheckRunning = true
    try {
      const [liveEntitlementAccess, liveAccountProducts, liveChatSyncProducts, liveStaffAccess, liveAppAccess] = await Promise.all([
        loadOrganizationEntitlementAccess(checkedUser.organizationId).catch(() => null),
        loadOrganizationAccountProducts(checkedUser.organizationId).catch(() => null),
        loadOrganizationChatSyncProducts(checkedUser.organizationId).catch(() => null),
        checkedCredentials
          ? readStaffAccess(checkedUser.staffId, checkedCredentials.username, checkedCredentials.password).catch(() => null)
          : Promise.resolve(null),
        checkedCredentials ? readAppAccess().catch(() => null) : Promise.resolve(null)
      ])
      const currentUser = getCurrentUser()
      if (!currentUser || currentUser.staffId !== checkedUser.staffId || currentUser.organizationId !== checkedUser.organizationId || getCurrentUserCredentials() !== checkedCredentials) return

      if (liveStaffAccess && (!liveStaffAccess.isActive || !liveStaffAccess.timeAllowed || (liveStaffAccess.appAccessSeparate && !liveStaffAccess.akaAgentAllowed))) {
        if (liveAppAccess) {
          const stoppedUser = { ...currentUser, appAccess: liveAppAccess }
          setCurrentUser(stoppedUser)
          notifyRendererUserUpdated(stoppedUser)
        }
        // Drain an already claimed target before the normal session cleanup.
        campaignScheduler.stopAcceptingNewZaloWork()
        automationProcessor.stopAcceptingNewWork()
        if (currentUser.isAdmin) {
          const revokedUser = { ...currentUser, isAdmin: false, ...(liveAppAccess ? { appAccess: liveAppAccess } : {}) }
          setCurrentUser(revokedUser)
          notifyRendererUserUpdated(revokedUser)
          await admin.revokeIfNeeded()
        }
        const idle = await Promise.all([campaignScheduler.waitForIdle(1000), automationProcessor.waitForIdle(1000)])
        if (!idle.every(Boolean)) return
        if (getCurrentUser()?.staffId !== checkedUser.staffId || getCurrentUserCredentials() !== checkedCredentials) return
        await expireCurrentSession(reason)
        return
      }
      // Revocation may deny the ordinary reads while the credential-bound bootstrap
      // still returns staff status. Process that status before handling transient failures.
      if (!liveEntitlementAccess || !liveAccountProducts || !liveChatSyncProducts) throw new Error('Không thể làm mới quyền sử dụng.')
      const liveEntitlements = liveEntitlementAccess.entitlements
      const liveAdminFlag = liveStaffAccess?.isAdmin === true

      if (!hasAnyEntitlement(liveEntitlements)) {
        // Chỉ hết gói mới mở màn Gia hạn; khoá/hết hạn nhân viên ở nhánh trên giữ câu báo cũ.
        await expireCurrentSession(reason, checkedCredentials
          ? { username: checkedCredentials.username, password: checkedCredentials.password }
          : null)
        return
      }

      // Web and Server are additive capabilities in v219, not global runtime
      // modes. Apply changes immediately; stored account subtypes stay intact.
      const nextZaloAccountCapabilities = liveEntitlementAccess.zaloAccountCapabilities
      const updatedUser = {
        ...currentUser,
        isAdmin: liveAdminFlag,
        entitlements: liveEntitlements,
        accountProducts: liveAccountProducts,
        isChatSync: liveAppAccess?.separateAccess ? liveAppAccess.usesChatRuntime : liveEntitlementAccess.chatSyncEnabled,
        appAccess: liveAppAccess ?? currentUser.appAccess,
        chatWebEnabledAtLogin: liveAppAccess?.separateAccess ? liveAppAccess.staff.akachatAllowed : currentUser.chatWebEnabledAtLogin,
        chatWebSessionId: liveAppAccess?.separateAccess ? (liveAppAccess.staff.akachatAllowed ? currentUser.chatWebSessionId ?? randomUUID() : undefined) : currentUser.chatWebSessionId,
        chatSyncProducts: liveChatSyncProducts,
        zaloAccountCapabilities: nextZaloAccountCapabilities
      }
      const entitlementsChanged = !authEntitlementsEqual(currentUser.entitlements, liveEntitlements)
      const accountProductsChanged = JSON.stringify(currentUser.accountProducts || []) !== JSON.stringify(liveAccountProducts)
      const chatSyncChanged = currentUser.isChatSync !== updatedUser.isChatSync ||
        JSON.stringify(currentUser.appAccess) !== JSON.stringify(updatedUser.appAccess) ||
        JSON.stringify(currentUser.chatSyncProducts || []) !== JSON.stringify(liveChatSyncProducts)
      const zaloCapabilitiesChanged = JSON.stringify(currentUser.zaloAccountCapabilities)
        !== JSON.stringify(nextZaloAccountCapabilities)
      if (reason !== 'login' && (
        entitlementsChanged ||
        accountProductsChanged ||
        chatSyncChanged ||
        zaloCapabilitiesChanged
      )) {
        setCurrentUser(updatedUser)
        if (runtimeCredentials) {
          startZaloRemoteClients(updatedUser, runtimeCredentials.username, runtimeCredentials.password)
        }
        syncZaloBackgroundForCurrentUser(`${reason}-entitlement-refresh`)
        keywordBot.sync()
        listingReview.sync()
        listingSource.sync()
        websiteLogin.sync()
        tiktokEventBot.sync()
        notifyRendererUserUpdated(updatedUser)
      } else {
        setCurrentUser(updatedUser)
      }
      await admin.revokeIfNeeded()
      if (currentUser.isAdmin !== liveAdminFlag) notifyRendererUserUpdated(updatedUser)
    } catch (err) {
      console.error(`[AuthSessionExpiry] ${reason}: failed to refresh entitlements:`, err)
    } finally {
      sessionExpiryCheckRunning = false
      if (getCurrentUser()) scheduleSessionExpiryCheck()
      // Nhắc gia hạn: tính lại theo gói mới; sang ngày mới thì đọc lại RPC một lần (không đọc DB ở các lượt khác).
      renewalReminderService.productsChanged()
    }
  }

  /** Sau khi khách thanh toán trong cửa sổ gia hạn: đọc lại gói ngay, chờ lượt kiểm đang chạy (nếu có) xong trước. */
  const refreshEntitlementsForRenewal = async (): Promise<void> => {
    for (let waited = 0; sessionExpiryCheckRunning && waited < 15_000; waited += 250) {
      await new Promise(resolve => setTimeout(resolve, 250))
    }
    await runSessionExpiryCheck('renewal')
  }

  function scheduleSessionExpiryCheck(): void {
    clearSessionExpiryTimer()
    if (!getCurrentUser()) return

    const delayMs = getNextVietnamSessionExpiryCheckDelayMs()
    sessionExpiryTimer = setTimeout(() => {
      sessionExpiryTimer = null
      void runSessionExpiryCheck('daily')
    }, delayMs)
  }

  const warmZaloSessions = (): void => {
    void zaloRuntime.warmStoredSessions('desktop')
      .then(() => {
        try {
          mainWindow.webContents.send(IPC_EVENTS.ACCOUNT_STATUS_UPDATED)
        } catch {
          // Window may be closed
        }
      })
      .catch((err) => {
        console.error('[ZaloRuntime] Failed to warm stored sessions:', err)
      })
  }

  const syncZaloBackgroundForCurrentUser = (_reason: string): void => {
    const user = getCurrentUser()
    const zaloCapabilities = getUserZaloAccountCapabilities(user)
    const agentQr = user?.entitlements?.zalo === true && zaloCapabilities.qr
    const chatReader = user?.appAccess?.separateAccess === true &&
      user.appAccess.usesChatRuntime && user.appAccess.staff.akaAgentAllowed
    if (agentQr || chatReader) {
      // The main-only reader obtains live permitted accounts from its scoped RPC.
      // It remains available when Chat is paid for independently of Agent Zalo.
      warmZaloSessions()
      zaloLocalChatSync?.start()
      if (agentQr) zaloRealtimeGroupManager?.start()
      else zaloRealtimeGroupManager?.stop()
      // Bot sự kiện: tài khoản Zalo QR / trình duyệt của nhân viên (qr gồm cả trình duyệt). Không có tài khoản bật bot thì chỉ có lượt đọc
      // cài đặt 2 phút một lần.
      if (agentQr) eventBotRuntime?.start()
      else eventBotRuntime?.stop()
      return
    }

    zaloRealtimeGroupManager?.stop()
    eventBotRuntime?.stop()
    // Existing producers keep their transport/claim until the cleanup receipt settles.
    if (user?.appAccess?.separateAccess && user.appAccess.staff.stopping) return
    zaloLocalChatSync?.stop()
    zaloRuntime.clearAll()
    stopZaloRemoteClients()
  }

  const beginLocalZaloHandoff = (): number => {
    cancelLocalHandoffRetry()
    blockZaloLocalStartupHandoff()
    campaignScheduler.blockZaloRuntimeForRestart(null)
    contactLoader.blockZaloRuntimeForRestart()
    accountPollerController?.blockZaloRuntime()
    zaloRealtimeGroupManager?.stop()
    eventBotRuntime?.stop()
    zaloRuntime.clearAll()
    console.info('[RuntimeHandoff] Zalo local is waiting for the app server to hand off safely.')
    return localHandoffGeneration
  }

  const completeLocalZaloHandoff = async (generation: number): Promise<boolean> => {
    const user = getCurrentUser()
    if (!user || user.isZaloServer || generation !== localHandoffGeneration) return false
    try {
      const liveIsZaloServer = await loadStaffZaloServerMode(user.staffId)
      if (generation !== localHandoffGeneration || getCurrentUser()?.staffId !== user.staffId) return false
      if (liveIsZaloServer) {
        clearZaloLocalStartupHandoffBlock()
        void activateZaloRuntimeRestartRequired(true)
        return false
      }
    } catch (error) {
      console.warn('[RuntimeHandoff] Cannot verify the live Zalo mode before enabling local runtime:', error)
      return false
    }
    if (getZaloRuntimeRestartRequired()) {
      clearZaloLocalStartupHandoffBlock()
      return false
    }

    forceFullDesktopMaintenance = true
    dailyMaintenance.invalidate()
    try {
      await dailyMaintenance.ensureReady()
    } catch (error) {
      console.warn('[RuntimeHandoff] Full Zalo maintenance failed; local runtime remains blocked:', error)
      return false
    } finally {
      forceFullDesktopMaintenance = false
    }

    const currentUser = getCurrentUser()
    if (
      !currentUser ||
      currentUser.staffId !== user.staffId ||
      currentUser.isZaloServer ||
      generation !== localHandoffGeneration ||
      !isZaloLocalStartupHandoffBlocked() ||
      getZaloRuntimeRestartRequired()
    ) {
      return false
    }
    try {
      const liveIsZaloServer = await loadStaffZaloServerMode(user.staffId)
      if (
        generation !== localHandoffGeneration ||
        getCurrentUser()?.staffId !== user.staffId ||
        !isZaloLocalStartupHandoffBlocked()
      ) {
        return false
      }
      if (liveIsZaloServer) {
        void activateZaloRuntimeRestartRequired(true)
        return false
      }
    } catch (error) {
      console.warn('[RuntimeHandoff] Cannot recheck the live Zalo mode after maintenance:', error)
      return false
    }

    clearZaloLocalStartupHandoffBlock()
    campaignScheduler.resetZaloRuntimeRestartBlock()
    contactLoader.resetZaloRuntimeRestartBlock()
    accountPollerController?.resetZaloRuntimeBlock()
    syncZaloBackgroundForCurrentUser('server-to-local-handoff-complete')
    console.info('[RuntimeHandoff] App server handoff completed; local Zalo runtime is ready.')
    return true
  }

  const attemptLocalZaloHandoff = async (generation: number): Promise<boolean> => {
    const user = getCurrentUser()
    const credentials = runtimeCredentials
    if (
      !user ||
      user.isZaloServer ||
      !credentials ||
      generation !== localHandoffGeneration ||
      !isZaloLocalStartupHandoffBlocked() ||
      getZaloRuntimeRestartRequired()
    ) {
      return false
    }

    let stateBeforeRequest: Awaited<ReturnType<typeof supabase.inspectStaffZaloRunningState>> | null = null
    try {
      stateBeforeRequest = await supabase.inspectStaffZaloRunningState(user.staffId)
      if (generation !== localHandoffGeneration || getCurrentUser()?.staffId !== user.staffId) return false
      if (stateBeforeRequest.hasRunningState) {
        console.warn('[RuntimeHandoff] DB still has running Zalo work; requesting server settlement:', stateBeforeRequest)
      }
    } catch (inspectError) {
      // The endpoint may still be able to settle and return an authoritative
      // response. If it is also unreachable, the catch below keeps Zalo blocked.
      console.warn('[RuntimeHandoff] Cannot inspect DB before server handoff:', inspectError)
    }

    let receivedHandoffResponse = false
    try {
      const response = await zaloServerClient.requestRuntimeHandoff(credentials.username, credentials.password)
      receivedHandoffResponse = true
      if (generation !== localHandoffGeneration || getCurrentUser()?.staffId !== user.staffId) return false
      if (
        !response.success ||
        !response.serverStopped ||
        response.serverOwned ||
        response.ownership === 'server'
      ) {
        console.warn('[RuntimeHandoff] Server has not settled the staff runtime yet:', response)
        return false
      }

      if (
        response.ownership === 'desktop-or-unknown' &&
        response.requiresDesktopRecovery &&
        !response.settled
      ) {
        // The live VPS has crossed its serialized lifecycle barrier and proved
        // it no longer owns these rows. Recover only Zalo under the current
        // false-mode row revision; uncertain inputs are completed no-retry.
        const modeSnapshot = await loadStaffZaloServerModeSnapshot(user.staffId)
        if (generation !== localHandoffGeneration || getCurrentUser()?.staffId !== user.staffId) return false
        if (modeSnapshot.isZaloServer) {
          void activateZaloRuntimeRestartRequired(true)
          return false
        }
        await supabase.recoverDesktopZaloRunningState(user.staffId, modeSnapshot.revision)
        const recoveredUnitLeases = await supabase.recoverCampaignRuntimeUnitLeasesV2('desktop', 'zalo')
        if (!recoveredUnitLeases.ok) {
          throw new Error(`Không thể phục hồi unit lease Zalo Desktop (${recoveredUnitLeases.reason}).`)
        }
        campaignScheduler.clearRecoveredCampaignCleanups(user.staffId, 'zalo')
      } else if (
        response.ownership !== 'none' ||
        response.requiresDesktopRecovery ||
        !response.settled
      ) {
        console.warn('[RuntimeHandoff] Server returned an inconsistent handoff state:', response)
        return false
      }

      const stateAfterRequest = await supabase.inspectStaffZaloRunningState(user.staffId)
      if (generation !== localHandoffGeneration || getCurrentUser()?.staffId !== user.staffId) return false
      if (stateAfterRequest.hasRunningState) {
        console.warn('[RuntimeHandoff] Zalo rows are still running after handoff:', stateAfterRequest)
        return false
      }
      return await completeLocalZaloHandoff(generation)
    } catch (handoffError) {
      // If the VPS application is genuinely offline, a clean DB plus the live
      // false mode is sufficient: atomic claims prevent that offline runtime
      // from creating new work. Any running row still needs an online server
      // acknowledgement before desktop may classify/recover it.
      if (!receivedHandoffResponse && stateBeforeRequest && !stateBeforeRequest.hasRunningState) {
        console.warn('[RuntimeHandoff] Server endpoint is unavailable but DB is clean; enabling local runtime:', handoffError)
        return await completeLocalZaloHandoff(generation)
      }
      console.warn('[RuntimeHandoff] Cannot prove ownership of running Zalo work; Zalo remains blocked:', handoffError)
      return false
    }
  }

  const scheduleLocalZaloHandoffRetry = (generation: number, delayMs = LOCAL_ZALO_HANDOFF_RETRY_INTERVAL_MS): void => {
    if (
      generation !== localHandoffGeneration ||
      !isZaloLocalStartupHandoffBlocked() ||
      getZaloRuntimeRestartRequired() ||
      localHandoffRetryTimer
    ) {
      return
    }
    localHandoffRetryTimer = setTimeout(() => {
      localHandoffRetryTimer = null
      if (localHandoffRetryRunningGeneration !== null || generation !== localHandoffGeneration) return
      localHandoffRetryRunningGeneration = generation
      void (async () => {
        let ready = false
        try {
          ready = await attemptLocalZaloHandoff(generation)
        } catch (error) {
          console.warn('[RuntimeHandoff] Unexpected handoff retry failure:', error)
        } finally {
          if (localHandoffRetryRunningGeneration === generation) {
            localHandoffRetryRunningGeneration = null
          }
          if (!ready) scheduleLocalZaloHandoffRetry(generation)
        }
      })()
    }, Math.max(0, delayMs))
  }

  const runScheduleMaintenance = async (reason: 'login' | 'resume'): Promise<void> => {
    if (!getCurrentUser()) return
    try {
      await dailyMaintenance.ensureReady()
    } catch (err) {
      console.error(`[ScheduleMaintenance] ${reason} failed:`, err)
      throw err
    }
  }

  powerMonitor.on('suspend', () => {
    supabase.invalidateRuntimeClock()
    sleepGuard.noteSuspend()
  })

  // Có người dùng thật (mở khoá màn hình, phiên người dùng hoạt động lại): thôi giữ việc mới sau khi máy ngủ.
  powerMonitor.on('unlock-screen', () => sleepGuard.noteUserActive())
  powerMonitor.on('user-did-become-active', () => sleepGuard.noteUserActive())

  powerMonitor.on('resume', () => {
    supabase.invalidateRuntimeClock()
    // Cả lần thức tạm: chỉ kiểm nhịp; bộ lập lịch bên dưới tự đứng yên khi còn đang giữ.
    sleepGuard.noteResume()
    if (!getCurrentUser()) return
    keywordBot.runtime.onResume()
    tiktokEventBot.runtime.onResume()
    void (async () => {
      try {
        await runScheduleMaintenance('resume')
        // The normal polling interval may still be up to 30 seconds away.
        // Reconcile campaigns and realtime subscriptions immediately after the
        // Vietnam-day maintenance barrier has completed.
        campaignScheduler.wakeNow('resume')
        zaloRealtimeGroupManager?.refreshSoon('resume')
      } catch {
        // runScheduleMaintenance already records the failure. Do not wake
        // dispatchers across a day whose maintenance is not ready yet.
      }
    })()
  })

  setInterval(() => {
    if (!getCurrentUser()) return
    void runSessionExpiryCheck('runtime')
  }, RUNTIME_ENTITLEMENT_REFRESH_INTERVAL_MS)

  let quitCleanupStarted = false
  let quitCleanupCompleted = false
  app.on('before-quit', (event) => {
    startupShutdown.abort()
    campaignSupport.stop()
    campaignDiagnostics.stop()
    campaignFormAi.stop()
    if (quitCleanupCompleted) return
    if (quitCleanupStarted) {
      event.preventDefault()
      return
    }

    const user = getCurrentUser()
    if (!user) {
      devicePresence.stop()
      clearSessionExpiryTimer()
      quitCleanupCompleted = true
      return
    }

    event.preventDefault()
    quitCleanupStarted = true
    const facebookStopped = facebookLogin.stop()
    accountOperationRegistry.stop(user.staffId)
    void (async () => {
      try {
        await facebookStopped
        await Promise.all([chatWeb.reset(), crmWeb.reset(), admin.reset(), journeyWeb.reset()])
        clearSessionExpiryTimer()
        cancelLocalHandoffRetry()
        cancelDesktopHandoffAckRetry()
        await keywordBot.runtime.stop()
        listingReview.stop()
        listingSource.stop()
        websiteLogin.stop()
        tiktokEventBot.stop()
        contactLoader.stopAll()
        campaignScheduler.stop()
        await automationProcessor.stop()
        accountPollerController?.blockZaloRuntime()
        stopZaloRemoteClients()
        zaloRealtimeGroupManager?.stop()
        eventBotRuntime?.stop()
        await (accountZaloOperations?.stopAll() ?? zaloRuntime.cancelAllLoginQrAndWait())
        await restartRequiredActivation?.catch(() => {})
        // Việc bot đang gửi dở: chờ có kết quả và báo DB trước khi xoá phiên Zalo.
        await eventBotRuntime?.waitForIdle(15_000)
        zaloRuntime.clearAll()
        emailRuntime.clearAll()
        await runScopedRecovery('quit')
        runtimeCredentials = null
      } catch (err) {
        console.error('[Recovery] quit: failed to reset running statuses:', err)
      } finally {
        runtimeCredentials = null
        clearZaloLocalStartupHandoffBlock()
        // Keep reporting activity through cleanup/recovery. Ending presence
        // is best effort and must not add any wait before the actual quit.
        devicePresence.stop()
        quitCleanupCompleted = true
        app.quit()
      }
    })()
  })

  // Theme
  ipcMain.handle(IPC_EVENTS.THEME_CHANGE, (_, theme: 'light' | 'dark') => {
    if (typeof mainWindow.setTitleBarOverlay !== 'function') return
    if (theme === 'light') {
      mainWindow.setTitleBarOverlay({ color: '#edf3fa', symbolColor: '#64748b' })
    } else {
      mainWindow.setTitleBarOverlay({ color: '#0a0a0f', symbolColor: '#a0a0b8' })
    }
  })

  // App settings
  ipcMain.handle(IPC_EVENTS.APP_GET_STARTUP_SETTING, async () => {
    return { enabled: app.getLoginItemSettings().openAtLogin }
  })

  ipcMain.handle(IPC_EVENTS.APP_SET_STARTUP_SETTING, async (_, enabled: boolean) => {
    const state = await getLocalLoginStore().updateOptions({ startupEnabled: !!enabled })
    app.setLoginItemSettings({ openAtLogin: !!enabled })
    if (state.warningMessage) throw new Error(state.warningMessage)
    const applied = app.getLoginItemSettings().openAtLogin
    if (applied !== !!enabled) throw new Error('Chưa cập nhật được thiết lập khởi động cùng máy tính.')
    return { enabled: applied }
  })

  ipcMain.handle(IPC_EVENTS.APP_READ_BLOCK_SCREENSHOT, async (_, filePath: string) => {
    return readBlockScreenshotDataUrl(filePath)
  })

  ipcMain.handle(IPC_EVENTS.APP_READ_CAMPAIGN_PREVIEW_FILE, async (_, filePath: string) => {
    return readCampaignPreviewFileDataUrl(filePath)
  })

  ipcMain.on(IPC_EVENTS.APP_QUIT, () => {
    app.quit()
  })

  ipcMain.on(IPC_EVENTS.FACEBOOK_MESSAGES_UNREAD_REPORT, (_, rows: unknown) => {
    desktopRuntimeSnapshot.setFacebookUnread(rows)
  })

  // Register domain handlers
  const renewalControl = registerAuthHandlers({
    uiSnapshots,
    startupUpdateGate,
    startupShutdown: startupShutdown.signal,
    notifyRenewalRequired: (renewal: AuthRenewalRequired) => {
      try {
        if (!mainWindow.isDestroyed()) mainWindow.webContents.send(IPC_EVENTS.AUTH_RENEWAL_REQUIRED, renewal)
      } catch {
        // Window may be closed
      }
    },
    afterLogin: async ({ username, password }) => {
      campaignDiagnostics.stop()
      campaignFormAi.stop()
      await Promise.all([chatWeb.reset(), crmWeb.reset(), admin.reset(), journeyWeb.reset()])
      cancelLocalHandoffRetry()
      cancelDesktopHandoffAckRetry()
      const handoffAckGeneration = desktopHandoffAckGeneration
      clearZaloLocalStartupHandoffBlock()
      clearZaloRuntimeRestartRequired()
      restartRequiredActivation = null
      desktopZaloOwnershipRelinquished = false
      campaignScheduler.resetZaloRuntimeRestartBlock()
      contactLoader.resetZaloRuntimeRestartBlock()
      accountPollerController?.resetZaloRuntimeBlock()
      runtimeCredentials = { username, password }
      const loginUser = getCurrentUser()
      try {
        if (loginUser && getUserZaloAccountCapabilities(loginUser).server) {
          // Do not put the login screen behind VPS availability. A marker from
          // an older local runtime is acknowledged in the bounded background
          // retry loop while this desktop remains a DB-backed control client.
          if (desktopZaloHandoffStore.get(loginUser.staffId, loginUser.organizationId)) {
            scheduleDesktopHandoffAckRetry(
              loginUser.staffId,
              loginUser.organizationId,
              handoffAckGeneration,
              0
            )
          }
        }
        const recovered = await runScopedRecovery('login')
        if (!recovered) throw new Error(LOGIN_RECOVERY_FAILED_MESSAGE)

        try {
          await runScheduleMaintenance('login')
        } catch (error) {
          console.warn('[Maintenance] login: recovery succeeded but schedule maintenance failed:', error)
        }
        await runSessionExpiryCheck('login')
        const user = getCurrentUser()
        if (!user) throw new Error(ACCOUNT_EXPIRED_MESSAGE)
        campaignScheduler.resetZaloRuntimeClaims()
        contactLoader.resetZaloRuntimeClaims()
        chatContactLoader?.resetZaloRuntimeClaims()
        zaloRealtimeGroupManager?.resetZaloRuntimeClaims()
        zaloRuntime.resetWarmSessionClaims()
        accountZaloOperations?.resetClaims()
        accountPollerController?.resetZaloClaims()
        startZaloRemoteClients(user, username, password)
        syncZaloBackgroundForCurrentUser('login')
        keywordBot.sync()
        listingReview.sync()
        listingSource.sync()
        websiteLogin.sync()
        tiktokEventBot.sync()
        facebookLogin.startSession()
        void refreshSleepGuardSwitch()
        campaignScheduler.start({ initialDelayMs: CAMPAIGN_SCHEDULER_START_DELAY_MS })
        await startAutomationProcessorIfNeeded()
        crmWeb.startSession()
        admin.startSession()
        campaignSupport.startSession()
      } catch (error) {
        const facebookStopped = facebookLogin.stop()
        const cleanupUser = getCurrentUser()
        if (cleanupUser) accountOperationRegistry.stop(cleanupUser.staffId)
        await facebookStopped
        cancelLocalHandoffRetry()
        cancelDesktopHandoffAckRetry()
        await keywordBot.runtime.stop()
        listingReview.stop()
        listingSource.stop()
        websiteLogin.stop()
        tiktokEventBot.stop()
        contactLoader.stopAll()
        campaignScheduler.stop()
        await automationProcessor.stop().catch(() => {})
        accountPollerController?.blockZaloRuntime()
        stopZaloRemoteClients()
        zaloRealtimeGroupManager?.stop()
        eventBotRuntime?.stop()
        await (accountZaloOperations?.stopAll() ?? zaloRuntime.cancelAllLoginQrAndWait()).catch(() => {})
        const cleanupIdle = await Promise.all([
          campaignScheduler.waitForIdle(30_000),
          contactLoader.waitForIdle(30_000),
          chatContactLoader?.waitForIdle(30_000) ?? Promise.resolve(true),
          automationProcessor.waitForIdle(30_000),
          zaloRealtimeGroupManager?.waitForIdle(30_000) ?? Promise.resolve(true),
          accountZaloOperations?.waitForIdle(30_000) ?? Promise.resolve(true),
          accountPollerController?.waitForZaloIdle(30_000) ?? Promise.resolve(true),
          zaloRuntime.waitForWarmSessionsIdle(30_000),
          cleanupUser ? accountOperationRegistry.waitForProducers(cleanupUser.staffId, 30_000) : Promise.resolve(true)
        ])
        if (cleanupIdle.some(idle => !idle)) {
          console.warn('[Recovery] login cleanup did not become fully idle before auth was cleared.')
        }
        zaloRuntime.clearAll()
        emailRuntime.clearAll()
        runtimeCredentials = null
        clearZaloLocalStartupHandoffBlock()
        throw error
      }
    },
    beforeLogout: async () => {
      campaignSupport.stop()
      campaignDiagnostics.stop()
      campaignFormAi.stop()
      const facebookStopped = facebookLogin.stop()
      const user = getCurrentUser()
      if (user) accountOperationRegistry.stop(user.staffId)
      await facebookStopped
      await Promise.all([chatWeb.reset(), crmWeb.reset(), admin.reset(), journeyWeb.reset()])
      clearSessionExpiryTimer()
      cancelLocalHandoffRetry()
      cancelDesktopHandoffAckRetry()
      await keywordBot.runtime.stop()
      listingReview.stop()
      listingSource.stop()
      websiteLogin.stop()
      tiktokEventBot.stop()
      contactLoader.stopAll()
      campaignScheduler.stop()
      await automationProcessor.stop()
      accountPollerController?.blockZaloRuntime()
      stopZaloRemoteClients()
      zaloRealtimeGroupManager?.stop()
      eventBotRuntime?.stop()
      await (accountZaloOperations?.stopAll() ?? zaloRuntime.cancelAllLoginQrAndWait())
      await restartRequiredActivation?.catch(() => {})
      // Việc bot đang gửi dở: chờ có kết quả và báo DB trước khi xoá phiên Zalo.
      await eventBotRuntime?.waitForIdle(15_000)
      zaloRuntime.clearAll()
      emailRuntime.clearAll()
      await runScopedRecovery('logout')
      runtimeCredentials = null
      clearZaloLocalStartupHandoffBlock()
    },
    afterPasswordChange: async ({ newPassword }) => {
      const facebookStopped = facebookLogin.stop()
      await facebookStopped
      facebookLogin.startSession(false)
      chatWeb.credentialsChanged()
      journeyWeb.credentialsChanged()
      if (!runtimeCredentials) return
      runtimeCredentials = { ...runtimeCredentials, password: newPassword }
      const user = getCurrentUser()
      if (user) startZaloRemoteClients(user, runtimeCredentials.username, newPassword)
    }
  })
  authRenewal = renewalControl
  registerRenewalWebHandlers(
    mainWindow,
    renewalControl,
    registerRenewalReminderHandlers(mainWindow, refreshEntitlementsForRenewal),
    // Form "Nâng cấp và mua gói": dùng chung webview với cửa sổ "Gia hạn gói" (docs/UPGRADE_PORTAL_DESKTOP.md).
    createUpgradePortalWebControl(refreshEntitlementsForRenewal)
  )
  registerUpdateHandlers(mainWindow, startupUpdateGate)
  registerAiHandlers()
  registerAkaBizIntegrationHandlers()
  registerCampaignImportHandlers()
  registerContentTemplateHandlers(supabase)
  registerMediaHandlers(supabase)
  registerCustomerFeedbackHandlers()
  registerEmailNotificationHandlers(supabase)
  registerDesktopUiHandlers(mainWindow)
  registerFacebookRandomRunHandlers(mainWindow)
  registerWebEnrichmentHandlers(mainWindow, campaignScheduler.webEnrichment)
  registerAppNotificationHandlers(supabase)
  registerReportHandlers(supabase)
  registerAutomationHandlers(mainWindow)
  registerBrowserHandlers(webviewRegistry, pageRegistry, {
    onRegister: async (accountId, webContents, platformType) => {
      if (platformType === 'facebook') {
        facebookLogin.watch(accountId)
        facebookLogin.startupBrowserRegistered(accountId, webContents)
      }
      if (platformType === 'web') websiteLoginTab.attach(accountId, webContents)
      if (platformType === 'tiktok') tiktokLogin.attach(accountId, webContents)
      // Facebook and other browser platforms must not depend on an extra DB
      // round trip before their initial URL can load. ZaloRuntimeService still
      // verifies the account/platform server-side before attaching Web mode.
      if (platformType !== 'zalo') return
      await zaloRuntime.attachWebSession(accountId, webContents)
    },
    onUnregister: (accountId) => {
      facebookLogin.detachStartupBrowser(accountId)
      websiteLoginTab.cancel(accountId)
      tiktokLogin.cancel(accountId)
      zaloRuntime.detachWebSession(accountId)
    }
  })
  registerCampaignPendingReasonHandlers(mainWindow, campaignScheduler)
  registerCampaignAccountActionsHandlers(mainWindow)
  registerAccountCampaignLoadHandlers(mainWindow)
  registerCampaignRunPriorityHandlers(mainWindow)
  registerZaloTagAutoAddHandlers()
  registerCampaignHandlers(supabase, {
    requestCampaignStatus: async (campaignId, status) => {
      const campaign = await supabase.getCampaign(campaignId)
      if (!campaign) throw new Error('Không tìm thấy chiến dịch.')

      const account = status === 'tạm dừng'
        ? await supabase.getAccountForCampaignPause(campaign.accountId)
        : await supabase.getAccount(campaign.accountId)
      if (status !== 'tạm dừng' && !account && String(campaign.actionId || '').startsWith('zalo_')) {
        throw new Error('Tài khoản Zalo của chiến dịch không còn phù hợp với gói hiện tại.')
      }
      if (account?.flatformType === 'zalo') {
        if (account.isZaloServer) {
          const result = await supabase.setZaloServerCampaignStatus(campaignId, status)
          if (!result.ok) {
            if (result.reason === 'runtime_not_owner') {
              throw new Error('Organization không còn chạy Zalo Server. Vui lòng tắt và mở lại ứng dụng.')
            }
            if (result.reason === 'not_found') throw new Error('Không tìm thấy chiến dịch.')
            if (result.reason === 'invalid_transition') {
              throw new Error('Trạng thái chiến dịch đã thay đổi. Vui lòng thử lại.')
            }
            throw new Error('Không thể cập nhật trạng thái chiến dịch Zalo Server.')
          }
          const updated = await supabase.getCampaign(campaignId)
          if (!updated) throw new Error('Không tìm thấy chiến dịch.')
          return updated
        }
      }

      if (status === 'tạm dừng') {
        return campaignScheduler.requestPauseCampaign(campaignId)
      }
      return campaignScheduler.requestResumeCampaign(campaignId)
    }
  }, zaloRealtimeGroupManager || undefined)
  accountZaloOperations = registerAccountHandlers(
    supabase,
    webviewRegistry,
    proxyRuntime,
    zaloRuntime,
    emailRuntime,
    mainWindow,
    zaloRealtimeGroupManager || undefined,
    zaloServerClient,
    zaloChatApiClient,
    zaloLocalChatSync || undefined,
    facebookLogin
  )
  registerAccountContactHandlers(supabase, contactLoader, zaloServerClient, {
    chatContactLoader,
    serverAccountsUseChatApi: () => serverAccountsUseChatApi(getCurrentUser())
  })
  stopPhoneChecks = registerZaloPhoneCheckHandlers(mainWindow, supabase, contactLoader, chatContactLoader, zaloServerClient, () => serverAccountsUseChatApi(getCurrentUser()))
  registerV2Handlers(mainWindow, pageRegistry)

  // Start account login poller
  accountPollerController = startAccountPoller(webviewRegistry, mainWindow, zaloRuntime, facebookLogin)
}
