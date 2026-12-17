import { FACEBOOK_AI_IPC, type FacebookAiRequest, type FacebookAiResult } from '../shared/campaignFacebookAi'
import { AGENT_IPC, type AgentRequest, type AgentResult, type AgentImage } from '../shared/campaignAgent'
import { AGENT_DATA_IPC, type AgentDataFile, type AgentDataUpload, type AgentDataSource } from '../shared/campaignAgentData'
import type { CampaignSupportImage } from '../shared/campaignSupport'
import type { CampaignAccountActionScope, CampaignAccountActionSnapshot } from '../shared/campaignAccountActionSnapshot'
import type { DataColumnReadRequest, DataColumnReadResult } from '../shared/types'
import type { NotificationCenterResult, NotificationDetail, NotificationDeviceRemoval, NotificationListPage, NotificationListQuery,
  NotificationReadRequest, NotificationReadResult, NotificationSettings, NotificationTestChannel, NotificationTestResult,
  NotificationVerificationResult, SaveNotificationSettingsRequest } from '../shared/types'
import type { ImportImageSource, ImportTableSource } from '../shared/campaignImportVerification'
import { CAMPAIGN_CONTENT_AI_IPC, type ContentAiRequest, type ContentAiResult } from '../shared/campaignContentAi'
import { CAMPAIGN_EXCLUSION_AI_IPC, type ExclusionAiRequest, type ExclusionAiResult } from '../shared/campaignExclusionAi'
import type { CampaignHistoryQuery, CampaignHistoryPage } from '../shared/campaignHistory'
import type { CampaignConfigSaveFailure } from '../shared/campaignConfigSave'
import { ZALO_PHONE_CHECK_IPC, type ZaloPhoneCheckRequest, type ZaloPhoneCheckEvent, type ZaloPhoneCheckResult, type ZaloPhoneCheckUsage } from '../shared/zaloPhoneCheck'
import type { AccountActionStatusReportResult, AccountActionStatusReportDetailQuery, AccountActionStatusReportDetailResult } from '../shared/actionStatusReport'
import { EFFECTIVENESS_IPC, type EffectivenessIpcRequest, type EffectivenessIpcResponses, type EffectivenessIpcResult } from '../shared/effectivenessIpc'
import { DATA_REPORT_IPC, type DataReportIpcRequest, type DataReportIpcResponses, type DataReportIpcResult } from '../shared/dataReportIpc'
import { CAMPAIGN_RUN_REPORT_IPC, type CampaignRunReportIpcRequest, type CampaignRunReportIpcResult } from '../shared/campaignRunReportIpc'
import {
  CAMPAIGN_RESULT_ACTIONS_IPC, type CampaignResultActionsIpcRequest, type CampaignResultActionsIpcResponses, type CampaignResultActionsIpcResult
} from '../shared/campaignResultActionsIpc'
import { CAMPAIGN_UID_ACCOUNT_GUARD_IPC, type UidAccountGuardIpcRequest, type UidAccountGuardIpcResult } from '../shared/campaignUidAccountGuardIpc'
import { CAMPAIGN_BLOCKED_TARGETS_IPC, type BlockedTargetsIpcRequest, type BlockedTargetsIpcResult } from '../shared/campaignBlockedTargetsIpc'
import {
  CAMPAIGN_INPUT_DUPLICATES_IPC, type CampaignInputDuplicatesIpcRequest, type CampaignInputDuplicatesIpcResponses,
  type CampaignInputDuplicatesIpcResult
} from '../shared/campaignInputDuplicatesIpc'
import { JOURNEY_WEB_IPC, type JourneyWebOutside, type JourneyWebState, type JourneyWebTheme, type JourneyWebView } from '../shared/journeyWebDesktop'
import {
  CAMPAIGN_RESULT_GROUPS_IPC, type CampaignResultGroupsDesktopAction, type CampaignResultGroupsIpcResult
} from '../shared/campaignResultGroupsDesktop'
import {
  AI_ASSISTANT_DESKTOP_IPC, type AiAssistantDesktopRequest, type AiAssistantDesktopResult, type AiAssistantDesktopUpload
} from '../shared/aiAssistantDesktop'
import { CAMPAIGN_ADD_DATA_PREVIEW_IPC, type CampaignAddDataPreviewRequest, type CampaignAddDataPreviewResponse } from '../shared/campaignAppendData'
import {
  DATA_GROUP_MEMBER_MATCHES_IPC, type DataGroupMemberMatchesIpcRequest, type DataGroupMemberMatchesIpcResponses,
  type DataGroupMemberMatchesIpcResult
} from '../shared/dataGroupMemberMatchesIpc'
import { FOUND_FACEBOOK_GROUP_CARDS_IPC, type FoundFacebookGroupCardsRequest, type FoundFacebookGroupCardsResult } from '../shared/foundFacebookGroupCardsIpc'
import { CAMPAIGN_DIAGNOSTICS_IPC, type CampaignDiagnosticsRequest, type CampaignDiagnosticsAiRequest, type CampaignDiagnosticsSnapshot, type CampaignDiagnosticsAiResult } from '../shared/campaignDiagnostics'
import { CAMPAIGN_SCHEDULE_AI_IPC, type ScheduleAiRequest, type ScheduleAiResult } from '../shared/campaignScheduleAi'
import { TIKTOK_KEYWORDS_AI_IPC, type TiktokKeywordsAiRequest, type TiktokKeywordsAiResult } from '../shared/tiktokSearchKeywordsAi'
import { CAMPAIGN_LIMITS_AI_IPC, type LimitsAiRequest, type LimitsAiResult } from '../shared/campaignLimitsAi'
import { FORM_AI_AVAILABILITY_IPC, type FormAiAvailability } from '../shared/campaignFormAiConfig'
import { FACEBOOK_RANDOM_RUN_IPC, type FacebookRandomConfig, type FacebookRandomSettings, type FacebookRandomDay, type FacebookRandomReadQuery } from '../shared/facebookRandomRun'
import { WEB_ENRICHMENT_IPC, WEB_ENRICHMENT_STATE, type WebEnrichmentSettings, type WebEnrichmentState } from '../shared/facebookWebEnrichment'
import type { BrowserPreview } from '../shared/browserPreview'
import { SEND_EXCLUSION_IPC, type SaveSendExclusionGroup, type SendExclusionGroup, type SendExclusionPage } from '../shared/campaignSendExclusion'
import {
  SEND_EXCLUSION_V2_IPC, type SaveSendExclusionGroupV2, type SendExclusionAccountOptions, type SendExclusionGroupV2,
  type SendExclusionLists, type SendExclusionListsQuery, type SendExclusionPreview, type SendExclusionPreviewQuery, type SendExclusionV2Page
} from '../shared/campaignSendExclusionMulti'
import { DESKTOP_UI_IPC, type DesktopPollingSettings, type DesktopCampaignPageQuery, type DesktopCampaignPage, type DesktopCampaignPageReadOptions, type DesktopCampaignSelectionQuery, type DesktopCampaignSelection, type DesktopAccountSnapshot, type DesktopUiAttention } from '../shared/desktopUiReads'
import type { AuthRenewalRecheckResult, AuthRenewalRequired, ChatWebState, CrmWebDescriptor, LoginScreenContent, RenewalWebDescriptor, RenewalWebState } from '../shared/types'
import { FACEBOOK_LOGIN_IPC, type FacebookImportInput, type FacebookImportState, type FacebookLoginMetadata, type FacebookCredentialUpdate } from '../shared/facebookLogin'
import { MESSAGE_OPT_OUT_CUSTOMERS_IPC, type MessageOptOutCustomerQuery, type MessageOptOutCustomerPage } from '../shared/messageOptOutCustomers'
import { EMAIL_SUPPRESSIONS_LIST_IPC, EMAIL_SUPPRESSIONS_REMOVE_IPC, type EmailSuppressionQuery, type EmailSuppressionPage } from '../shared/emailSuppressions'
import { BROWSER_RUN_LIMITS_IPC, type BrowserRunLimits, type SaveBrowserRunLimitsResult } from '../shared/browserRunLimits'
import { CAMPAIGN_TYPE_VISIBILITY_IPC, type CampaignTypeVisibilityResult, type CampaignVisibilityChange } from '../shared/campaignTypeVisibility'
import { RENEWAL_REMINDER_IPC, type RenewalReminderExternalResult, type RenewalReminderOpenResult } from '../shared/renewalReminderDesktop'
import type { RenewalReminderState } from '../shared/renewalReminder'
import type { UpgradePortalLinkRequest } from '../shared/upgradePortal'
import { UPGRADE_PORTAL_IPC, type UpgradePortalCloseResult, type UpgradePortalExternalResult, type UpgradePortalOpenResult } from '../shared/upgradePortalDesktop'
import { adminAPI } from './adminBridge'
import { staffManagementAPI } from './staffManagementBridge'
import { appAccessAPI } from './appAccessBridge'
import { groupSharingAPI } from './groupSharingBridge'
import { dataGroupExternalSyncAPI } from './dataGroupExternalSyncBridge'
import type { CampaignActionUsage } from '../shared/types'
import { AI_CHAT_IPC, type AiChatDesktopAction, type AiChatIpcResult } from '../shared/aiChatDesktop'
import { LISTING_POST_IPC, type ListingPostIpcAction, type ListingPostIpcResult } from '../shared/listingPost'
import { LISTING_CAPTCHA_ANSWER, LISTING_CAPTCHA_CLOSE_EVENT, LISTING_CAPTCHA_EVENT, type ListingCaptchaPrompt } from '../shared/listingPostRun'
import type { AiChatImageUpload } from '../shared/aiChat'
import { AFF_PARTNER_IPC, type AffPartnerIpcResult, type AffPartnerOpenPortalResult } from '../shared/affPartnerDesktop'
import type { AffPartnerResponse } from '../shared/affPartner'
import { FIND_DATA_SOURCES_IPC, type FindDataSourcesDesktopRequest, type FindDataSourcesIpcResult } from '../shared/findDataSourcesDesktop'
import { CAMPAIGN_SHEET_SYNC_IPC, type CampaignSheetSyncRequest, type CampaignSheetSyncResult } from '../shared/campaignSheetSync'
import { KEYWORD_BOT_IPC_CALL, KEYWORD_BOT_IPC_STATE, type KeywordBotCallResult, type KeywordBotStates, type KeywordBotUiAction } from '../shared/keywordBot'
import { EMAIL_PROMPT_IPC, type EmailPromptAction, type EmailPromptIpcResult, type EmailPromptSaveRequest } from '../shared/emailPromptDesktop'
import {
  ENGINE_ERROR_REVIEW_IPC,
  type EngineErrorCaseResponse, type EngineErrorDecision, type EngineErrorList, type EngineErrorListQuery, type EngineErrorReviewIpcResult
} from '../shared/engineErrorReview'
import { CAMPAIGN_SUPPORT_IPC, type CampaignSupportConversation, type CampaignSupportSendRequest,
  type CampaignSupportControlRequest, type CampaignSupportImageRequest, type CampaignSupportVariant } from '../shared/campaignSupport'
import { CAMPAIGN_DRAFT_IPC, type CampaignDraft, type CampaignDraftPage, type SaveCampaignDraftRequest,
  type CompleteCampaignDraftRequest } from '../shared/campaignDrafts'
import { contextBridge, ipcRenderer, webUtils } from 'electron'
import {
  CAMPAIGN_EVENTS_BATCH, UI_SNAPSHOT_IPC, UPDATE_STARTUP_CONTINUE_IPC,
  type CampaignEventsBatch, type UiSnapshotRequest, type UiSnapshotResponse
} from '../shared/uiSpeed'
import type { PageInboxScanOptions, PageInboxScanInfo } from '../shared/types'
import { existsSync } from 'fs'
import { AKABIZ_AUTO_SYNC_IPC, type AkaBizAutoSyncConnectResult, type AkaBizAutoSyncProgress, type AkaBizAutoSyncReport, type AkaBizAutoSyncResult, type AkaBizAutoSyncSettings } from '../shared/akaBizAutoSync'
import { IPC_EVENTS, ZaloFriendBlocklistPageQuery, ZaloFriendBlocklistPage, ZaloFriendBlocklistMutationResult, AccountContactListQuery, AutoAccount, AutoAccountGroup, AutoProxy, ProxyTestRequest, ProxyTestResult, Campaign, CampaignConfig, CampaignUpdate, CampaignListItem, CampaignLogSnapshot, CampaignSummaryRefreshSignal, CampaignAction, CampaignInput, CampaignInputData, CampaignInputDataPageQuery, CampaignInputDataPageResult, CampaignInputDataWriteProgress, CampaignDetail, CampaignDetailPageQuery, CampaignDetailPageResult, CampaignRelationSummary, CampaignRunEvent, CampaignRunEventListOptions, CampaignLogEntry, AutoAccountContact, AutoAccountContactDataset, AutoAccountContactGroup, ContactDatasetListQuery, ContactGroupMutationResult, ContactType, ContactLoadResult, ContactLoadCompleted, ContactLoadProgress, AuthBootstrapResult, AuthSessionExpiredPayload, AuthUser, ZaloRuntimeRestartRequiredPayload, AccountActionOverview, AutoAccountAction, DeviceLockResetResult, LoginPreferences, AuthLocalState, StartupSettingResult, AiRewriteContentRequest, AiWriteMultiOtherContentRequest, AiGenerateCampaignNameRequest, CampaignAssistantChatRequest, CampaignAssistantChatResponse, CampaignAssistantContextResult, CampaignImportDataRow, CampaignImportImageRequest, CampaignImportSheetRequest, AkaBizCampaignListItem, AkaBizCampaignListKind, AkaBizIntegrationKind, AkaBizIntegrations, AkaBizStaffBasic, AkaBizSmsShopListItem, AkaBizDesktopPathValidationResult, AkaBizContactTag, ContentTemplate, ContentTemplateContentType, ContentTemplateGroup, CreateContentTemplateGroupInput, CreateContentTemplateInput, UpdateContentTemplateGroupInput, UpdateContentTemplateInput, ContactListResult, PageInboxContactListQuery, SaveUploadDatasetRequest, SaveUploadDatasetResult, ZaloGroupMemberContactListQuery, ZaloGroupMemberScanRequest, ZaloRemarketingCustomerListQuery, EmailNotificationSettings, AppNotification, AccountActionReportDetailQuery, AccountActionReportDetailResult, AccountActionReportQuery, AccountActionReportResult, AddCampaignInputDataRowsRequest, AddCampaignInputDataRowsResult, AddCampaignInputDataToCampaignRequest, AddCampaignInputDataToCampaignResult, BulkDeleteCampaignInputDataResult, BulkUpdateCampaignInputDataStatusResult, CampaignInputStatus, ZaloLabelOption, ZaloLoginQrEvent, ZaloLoginQrStartResult, ZaloSessionCheckResult, EmailAccountConfig, EmailCampaignLinkTrackingSummary, MediaClipboardImageInput, MediaDownloadResult, MediaFile, MediaGroup, MediaGroupMembership, MediaStorageSettings, MediaUploadResult, CustomerFeedbackSubmitRequest, CustomerFeedbackSubmitResult, Automation, AutomationExecutionListQuery, AutomationExecutionListResult, AutomationInput, AutomationListQuery, AutomationListResult, AutomationOptions, AutomationUpdatedEvent, CampaignAutomationExecutionListQuery, CampaignAutomationExecutionListResult, BindCampaignDataGroupSourceRequest, CampaignCreationBundle, CampaignDataGroupChangePreflight, CampaignDataGroupSource, CreateCampaignBundleRequest, CreateDataGroupRequest, DataGroupAccountOptionsQuery, DataGroupAccountOption, DataGroup, DataGroupCampaignTargetPreview, DataGroupCampaignTargetPreviewRequest, DataGroupDataset, DataGroupDynamicFilterConfig, DataGroupIngestRequest, DataGroupIngestResult, DataGroupLatestIngestStats, DataGroupListQuery, DataGroupListResult, DataGroupMember, DataGroupMemberIdListResult, DataGroupMemberListQuery, DataGroupMemberListResult, DataGroupMemberMutationRequest, DataGroupMutationResult, DataGroupNoteUpdateResult, DataGroupPanelData, DataTypeCategoryItem, MoveDataGroupMembersRequest, SaveDataGroupDynamicFilterRequest, SetCampaignDataGroupSyncRequest, SnapshotDataGroupToCampaignRequest, SnapshotDataGroupToCampaignResult, UpdateDataGroupRequest } from '../shared/types'
import { IPC_EVENTS_V2, BlockDef, WorkflowDef, ElementDef, RunStepV2, BlockResult } from '../shared/v2Types'
import type { ZaloServerOperationStateSnapshot } from '../shared/zaloServerProtocol'

import { CAMPAIGN_PENDING_REASON_IPC, type CampaignPendingReasonResult } from '../shared/campaignPendingReason'
import type { AccountCampaignLoadRequest } from '../shared/accountCampaignLoad'
import {
  CAMPAIGN_SET_RUN_PRIORITY_IPC, type CampaignPriorityRequest, type CampaignPriorityResult,
  ACCOUNT_CAMPAIGN_LOAD_IPC, CAMPAIGN_ACCOUNT_ACTIONS_IPC, CAMPAIGN_LIMIT_PROGRESS_IPC,
  type AccountCampaignLoadResult, type CampaignAccountActionsResult
} from '../shared/campaignAccountActions'
import type { CampaignLimitProgressResult } from '../shared/campaignLimitProgress'

export type ElectronAPI = typeof electronAPI

function onCampaignEventsBatch(callback: (batch: CampaignEventsBatch) => void): () => void {
  const handler = (_event: Electron.IpcRendererEvent, batch: CampaignEventsBatch) => callback(batch)
  ipcRenderer.on(CAMPAIGN_EVENTS_BATCH, handler)
  return () => ipcRenderer.removeListener(CAMPAIGN_EVENTS_BATCH, handler)
}

function onCampaignEvent<T>(channel: string, callback: (payload: T) => void, replay: (batch: CampaignEventsBatch) => void): () => void {
  const handler = (_event: Electron.IpcRendererEvent, payload: T) => callback(payload)
  ipcRenderer.on(channel, handler)
  const unsubscribe = onCampaignEventsBatch(replay)
  return () => {
    ipcRenderer.removeListener(channel, handler)
    unsubscribe()
  }
}

const electronAPI = {
  uiSnapshot: async (request: UiSnapshotRequest): Promise<UiSnapshotResponse> => {
    try { return await ipcRenderer.invoke(UI_SNAPSHOT_IPC, request) }
    catch { return { ok: false, code: 'io_error', message: 'Không truy cập được danh sách đã lưu.' } }
  },
  getBrowserRunLimits: (): Promise<BrowserRunLimits> => ipcRenderer.invoke(BROWSER_RUN_LIMITS_IPC.get),
  getCampaignTypeVisibility: (includeCatalog = false): Promise<CampaignTypeVisibilityResult> => ipcRenderer.invoke(CAMPAIGN_TYPE_VISIBILITY_IPC.get, includeCatalog),
  patchCampaignTypeVisibility: (changes: CampaignVisibilityChange[]): Promise<CampaignTypeVisibilityResult> => ipcRenderer.invoke(CAMPAIGN_TYPE_VISIBILITY_IPC.patch, changes),
  saveBrowserRunLimits: (settings: BrowserRunLimits): Promise<SaveBrowserRunLimitsResult> => ipcRenderer.invoke(BROWSER_RUN_LIMITS_IPC.save, settings),
  listSendExclusionGroups: (accountId: number): Promise<SendExclusionPage> => ipcRenderer.invoke(SEND_EXCLUSION_IPC.page, accountId),
  saveSendExclusionGroup: (group: SaveSendExclusionGroup): Promise<SendExclusionGroup> => ipcRenderer.invoke(SEND_EXCLUSION_IPC.save, group),
  getSendExclusionV2Page: (): Promise<SendExclusionV2Page> => ipcRenderer.invoke(SEND_EXCLUSION_V2_IPC.page),
  getSendExclusionV2Options: (accountId: number): Promise<SendExclusionAccountOptions> => ipcRenderer.invoke(SEND_EXCLUSION_V2_IPC.options, accountId),
  getSendExclusionV2Lists: (query: SendExclusionListsQuery): Promise<SendExclusionLists> => ipcRenderer.invoke(SEND_EXCLUSION_V2_IPC.lists, query),
  getSendExclusionV2Preview: (query: SendExclusionPreviewQuery): Promise<SendExclusionPreview> => ipcRenderer.invoke(SEND_EXCLUSION_V2_IPC.preview, query),
  saveSendExclusionGroupV2: (group: SaveSendExclusionGroupV2): Promise<SendExclusionGroupV2> => ipcRenderer.invoke(SEND_EXCLUSION_V2_IPC.save, group),
  facebookLogin: {
    preview: (input: FacebookImportInput): Promise<FacebookImportState> => ipcRenderer.invoke(FACEBOOK_LOGIN_IPC.preview, input),
    start: (id: string): Promise<FacebookImportState> => ipcRenderer.invoke(FACEBOOK_LOGIN_IPC.start, id),
    stop: (): Promise<void> => ipcRenderer.invoke(FACEBOOK_LOGIN_IPC.stop),
    state: (): Promise<FacebookImportState | null> => ipcRenderer.invoke(FACEBOOK_LOGIN_IPC.state),
    restore: (id: number): Promise<void> => ipcRenderer.invoke(FACEBOOK_LOGIN_IPC.restore, id),
    login: (id: number, input: FacebookCredentialUpdate): Promise<void> => ipcRenderer.invoke(FACEBOOK_LOGIN_IPC.login, id, input),
    metadata: (id: number): Promise<FacebookLoginMetadata> => ipcRenderer.invoke(FACEBOOK_LOGIN_IPC.metadata, id),
    save: (id: number, input: FacebookCredentialUpdate): Promise<void> => ipcRenderer.invoke(FACEBOOK_LOGIN_IPC.save, id, input),
    onProgress: (callback: (state: FacebookImportState | null) => void): (() => void) => {
      const handler = (_event: Electron.IpcRendererEvent, state: FacebookImportState | null): void => callback(state)
      ipcRenderer.on(FACEBOOK_LOGIN_IPC.progress, handler)
      return () => ipcRenderer.removeListener(FACEBOOK_LOGIN_IPC.progress, handler)
    }
  },
  listMessageOptOutCustomers: (query?: MessageOptOutCustomerQuery): Promise<MessageOptOutCustomerPage> => ipcRenderer.invoke(MESSAGE_OPT_OUT_CUSTOMERS_IPC, query),
  listEmailSuppressions: (query?: EmailSuppressionQuery): Promise<EmailSuppressionPage> => ipcRenderer.invoke(EMAIL_SUPPRESSIONS_LIST_IPC, query),
  removeEmailSuppression: (id: number): Promise<void> => ipcRenderer.invoke(EMAIL_SUPPRESSIONS_REMOVE_IPC, id),
  admin: adminAPI,
  staffManagement: staffManagementAPI,
  appAccess: appAccessAPI,
  dataGroupExternalSync: dataGroupExternalSyncAPI,
  groupSharing: groupSharingAPI,
  listCampaignDrafts: (page?: number): Promise<CampaignDraftPage> => ipcRenderer.invoke(CAMPAIGN_DRAFT_IPC.list, page),
  getCampaignDraft: (id: string): Promise<CampaignDraft> => ipcRenderer.invoke(CAMPAIGN_DRAFT_IPC.get, id),
  saveCampaignDraft: (request: SaveCampaignDraftRequest): Promise<CampaignDraft> => ipcRenderer.invoke(CAMPAIGN_DRAFT_IPC.save, request),
  deleteCampaignDraft: (id: string): Promise<void> => ipcRenderer.invoke(CAMPAIGN_DRAFT_IPC.delete, id),
  completeCampaignDraft: (request: CompleteCampaignDraftRequest): Promise<void> => ipcRenderer.invoke(CAMPAIGN_DRAFT_IPC.complete, request),
  platform: process.platform,

  prepareCrmWeb: (): Promise<CrmWebDescriptor> => ipcRenderer.invoke(IPC_EVENTS.CRM_WEB_PREPARE),

  prepareChatWeb: (): Promise<ChatWebState> => ipcRenderer.invoke(IPC_EVENTS.CHAT_WEB_PREPARE),
  reloadChatWeb: (): Promise<ChatWebState> => ipcRenderer.invoke(IPC_EVENTS.CHAT_WEB_RELOAD),
  // Tự động hóa › Quy trình: trang Web nhúng; main đăng nhập và đặt cookie phiên trong phân vùng riêng.
  // Bot sự kiện dùng cùng dịch vụ nhúng với `view: 'eventBot'` (đường /automation/event-bot).
  journeyWebPrepare: (theme: JourneyWebTheme, path?: string | null, view?: JourneyWebView): Promise<JourneyWebState> =>
    ipcRenderer.invoke(JOURNEY_WEB_IPC.prepare, theme, path ?? null, view ?? 'automation'),
  journeyWebReload: (view?: JourneyWebView): Promise<JourneyWebState> => ipcRenderer.invoke(JOURNEY_WEB_IPC.reload, view ?? 'automation'),
  onJourneyWebState: (callback: (state: JourneyWebState) => void): (() => void) => {
    const handler = (_event: Electron.IpcRendererEvent, state: JourneyWebState) => callback(state)
    ipcRenderer.on(JOURNEY_WEB_IPC.state, handler)
    return () => ipcRenderer.removeListener(JOURNEY_WEB_IPC.state, handler)
  },
  onJourneyWebNavigateOut: (callback: (target: JourneyWebOutside) => void): (() => void) => {
    const handler = (_event: Electron.IpcRendererEvent, target: JourneyWebOutside) => callback(target)
    ipcRenderer.on(JOURNEY_WEB_IPC.navigateOut, handler)
    return () => ipcRenderer.removeListener(JOURNEY_WEB_IPC.navigateOut, handler)
  },
  onChatWebState: (callback: (state: ChatWebState) => void): (() => void) => {
    const handler = (_event: Electron.IpcRendererEvent, state: ChatWebState) => callback(state)
    ipcRenderer.on(IPC_EVENTS.CHAT_WEB_STATE, handler)
    return () => ipcRenderer.removeListener(IPC_EVENTS.CHAT_WEB_STATE, handler)
  },

  zaloPhoneCheck: {
    getLimit: (): Promise<number> => ipcRenderer.invoke(ZALO_PHONE_CHECK_IPC.limit),
    usage: (accountId: number): Promise<ZaloPhoneCheckUsage> => ipcRenderer.invoke(ZALO_PHONE_CHECK_IPC.usage, accountId),
    start: (request: ZaloPhoneCheckRequest): Promise<ZaloPhoneCheckResult> => ipcRenderer.invoke(ZALO_PHONE_CHECK_IPC.start, request),
    cancel: (runId: string): Promise<void> => ipcRenderer.invoke(ZALO_PHONE_CHECK_IPC.cancel, runId),
    onRow: (callback: (event: ZaloPhoneCheckEvent) => void): (() => void) => {
      const handler = (_: Electron.IpcRendererEvent, event: ZaloPhoneCheckEvent) => callback(event)
      ipcRenderer.on(ZALO_PHONE_CHECK_IPC.row, handler)
      return () => ipcRenderer.removeListener(ZALO_PHONE_CHECK_IPC.row, handler)
    },
    onCompleted: (callback: (result: ZaloPhoneCheckResult) => void): (() => void) => {
      const handler = (_: Electron.IpcRendererEvent, result: ZaloPhoneCheckResult) => callback(result)
      ipcRenderer.on(ZALO_PHONE_CHECK_IPC.completed, handler)
      return () => ipcRenderer.removeListener(ZALO_PHONE_CHECK_IPC.completed, handler)
    }
  },

  // Auth
  bootstrapAuth: (): Promise<AuthBootstrapResult> =>
    ipcRenderer.invoke(IPC_EVENTS.AUTH_BOOTSTRAP),

  login: (username: string, password: string, options?: Partial<LoginPreferences>): Promise<import('../shared/types').AuthLoginResult> =>
    ipcRenderer.invoke(IPC_EVENTS.AUTH_LOGIN, username, password, options),

  loginRemembered: (username: string, options?: Partial<LoginPreferences>): Promise<import('../shared/types').AuthLoginResult> =>
    ipcRenderer.invoke(IPC_EVENTS.AUTH_LOGIN_REMEMBERED, username, options),

  acceptPolicyAndLogin: (): Promise<import('../shared/types').AuthLoginResult> =>
    ipcRenderer.invoke(IPC_EVENTS.AUTH_ACCEPT_POLICY_AND_LOGIN),

  cancelPendingLogin: (): Promise<void> => ipcRenderer.invoke(IPC_EVENTS.AUTH_CANCEL_PENDING_LOGIN),

  revokeRememberedLogin: (): Promise<AuthBootstrapResult> =>
    ipcRenderer.invoke(IPC_EVENTS.AUTH_REVOKE_REMEMBERED_LOGIN),

  updateLoginPreferences: (updates: Partial<LoginPreferences>): Promise<AuthBootstrapResult> =>
    ipcRenderer.invoke(IPC_EVENTS.AUTH_UPDATE_LOGIN_PREFERENCES, updates),

  recoverDeviceCredentials: (): Promise<AuthLocalState> =>
    ipcRenderer.invoke(IPC_EVENTS.AUTH_RECOVER_DEVICE_CREDENTIALS),

  logout: (): Promise<{ success: boolean }> =>
    ipcRenderer.invoke(IPC_EVENTS.AUTH_LOGOUT),

  getCurrentUser: (): Promise<AuthUser | null> =>
    ipcRenderer.invoke(IPC_EVENTS.AUTH_ME),

  resetDeviceLock: (): Promise<DeviceLockResetResult> =>
    ipcRenderer.invoke(IPC_EVENTS.AUTH_RESET_DEVICE_LOCK),
  resetDeviceLockByUsername: (username: string): Promise<DeviceLockResetResult> =>
    ipcRenderer.invoke(IPC_EVENTS.AUTH_RESET_DEVICE_LOCK_BY_USERNAME, username),

  changePassword: (oldPassword: string, newPassword: string): Promise<{ success: boolean; loginState: AuthLocalState }> =>
    ipcRenderer.invoke(IPC_EVENTS.AUTH_CHANGE_PASSWORD, oldPassword, newPassword),

  updateUseTestWorkflow: (useTestWorkflow: boolean): Promise<AuthUser> =>
    ipcRenderer.invoke(IPC_EVENTS.AUTH_UPDATE_USE_TEST_WORKFLOW, useTestWorkflow),

  onAuthSessionExpired: (callback: (payload: AuthSessionExpiredPayload) => void): (() => void) => {
    const handler = (_event: Electron.IpcRendererEvent, payload: AuthSessionExpiredPayload) => callback(payload)
    ipcRenderer.on(IPC_EVENTS.AUTH_SESSION_EXPIRED, handler)
    return () => ipcRenderer.removeListener(IPC_EVENTS.AUTH_SESSION_EXPIRED, handler)
  },

  onAuthUserUpdated: (callback: (user: AuthUser) => void): (() => void) => {
    const handler = (_event: Electron.IpcRendererEvent, user: AuthUser) => callback(user)
    ipcRenderer.on(IPC_EVENTS.AUTH_USER_UPDATED, handler)
    return () => ipcRenderer.removeListener(IPC_EVENTS.AUTH_USER_UPDATED, handler)
  },

  // Màn Gia hạn: không có mật khẩu hay link ký số đi qua renderer.
  recheckRenewal: (): Promise<AuthRenewalRecheckResult> => ipcRenderer.invoke(IPC_EVENTS.AUTH_RENEWAL_RECHECK),
  cancelRenewal: (): Promise<void> => ipcRenderer.invoke(IPC_EVENTS.AUTH_RENEWAL_CANCEL),
  openRenewalExternal: (): Promise<{ signed: boolean }> => ipcRenderer.invoke(IPC_EVENTS.AUTH_RENEWAL_OPEN_EXTERNAL),
  // Lấy lại tài khoản: tiến trình chính gắn mã máy vào link rồi mở trình duyệt; renderer không thấy mã máy.
  openRecoverAccount: (url: string): Promise<{ device: boolean }> => ipcRenderer.invoke(IPC_EVENTS.AUTH_RECOVER_ACCOUNT_OPEN_EXTERNAL, url),
  prepareRenewalWeb: (): Promise<RenewalWebDescriptor> => ipcRenderer.invoke(IPC_EVENTS.AUTH_RENEWAL_WEB_PREPARE),
  reloadRenewalWeb: (): Promise<RenewalWebState> => ipcRenderer.invoke(IPC_EVENTS.AUTH_RENEWAL_WEB_RELOAD),
  onRenewalWebState: (callback: (state: RenewalWebState) => void): (() => void) => {
    const handler = (_event: Electron.IpcRendererEvent, state: RenewalWebState) => callback(state)
    ipcRenderer.on(IPC_EVENTS.AUTH_RENEWAL_WEB_STATE, handler)
    return () => ipcRenderer.removeListener(IPC_EVENTS.AUTH_RENEWAL_WEB_STATE, handler)
  },
  onRenewalRequired: (callback: (renewal: AuthRenewalRequired) => void): (() => void) => {
    const handler = (_event: Electron.IpcRendererEvent, renewal: AuthRenewalRequired) => callback(renewal)
    ipcRenderer.on(IPC_EVENTS.AUTH_RENEWAL_REQUIRED, handler)
    return () => ipcRenderer.removeListener(IPC_EVENTS.AUTH_RENEWAL_REQUIRED, handler)
  },

  onZaloRuntimeRestartRequired: (callback: (payload: ZaloRuntimeRestartRequiredPayload) => void): (() => void) => {
    const handler = (_event: Electron.IpcRendererEvent, payload: ZaloRuntimeRestartRequiredPayload) => callback(payload)
    ipcRenderer.on(IPC_EVENTS.AUTH_ZALO_RUNTIME_RESTART_REQUIRED, handler)
    return () => ipcRenderer.removeListener(IPC_EVENTS.AUTH_ZALO_RUNTIME_RESTART_REQUIRED, handler)
  },

  // Theme
  setTheme: (theme: 'light' | 'dark'): Promise<void> =>
    ipcRenderer.invoke(IPC_EVENTS.THEME_CHANGE, theme),

  // App settings
  getStartupSetting: (): Promise<StartupSettingResult> =>
    ipcRenderer.invoke(IPC_EVENTS.APP_GET_STARTUP_SETTING),

  setStartupSetting: (enabled: boolean): Promise<StartupSettingResult> =>
    ipcRenderer.invoke(IPC_EVENTS.APP_SET_STARTUP_SETTING, enabled),

  quitApp: (): void => {
    ipcRenderer.send(IPC_EVENTS.APP_QUIT)
  },

  /** Số đoạn chat Messenger chưa đọc theo tài khoản; main chỉ giữ trong RAM để gửi kèm heartbeat có sẵn. */
  reportFacebookUnread: (rows: Array<{ accountId: number; count: number }>): void => {
    ipcRenderer.send(IPC_EVENTS.FACEBOOK_MESSAGES_UNREAD_REPORT, rows)
  },

  // AI content tools
  rewriteContentWithAI: (data: AiRewriteContentRequest): Promise<string> =>
    ipcRenderer.invoke(IPC_EVENTS.AI_REWRITE_CONTENT, data),

  writeMultiOtherContentWithAI: (data: AiWriteMultiOtherContentRequest): Promise<string> =>
    ipcRenderer.invoke(IPC_EVENTS.AI_WRITE_MULTI_OTHER_CONTENT, data),

  generateCampaignNameWithAI: (data: AiGenerateCampaignNameRequest): Promise<string> =>
    ipcRenderer.invoke(IPC_EVENTS.AI_GENERATE_CAMPAIGN_NAME, data),

  getCampaignAssistantContext: (campaignId: number): Promise<CampaignAssistantContextResult> =>
    ipcRenderer.invoke(IPC_EVENTS.AI_CAMPAIGN_ASSISTANT_CONTEXT, campaignId),

  chatCampaignAssistant: (request: CampaignAssistantChatRequest): Promise<CampaignAssistantChatResponse> =>
    ipcRenderer.invoke(IPC_EVENTS.AI_CAMPAIGN_ASSISTANT_CHAT, request),

  aiChatCall: (action: AiChatDesktopAction, payload: Record<string, unknown>): Promise<AiChatIpcResult> =>
    ipcRenderer.invoke(AI_CHAT_IPC.call, action, payload),

  // Form Đăng tin BĐS (V738): tin gốc, nháp, lưu nhóm chiến dịch, AI nhập liệu.
  listingPostCall: (action: ListingPostIpcAction, payload?: Record<string, unknown>): Promise<ListingPostIpcResult> =>
    ipcRenderer.invoke(LISTING_POST_IPC, action, payload ?? {}),
  // Mã an toàn khi đăng tin (Alonhadat): bộ chạy hỏi, khách gõ mã hoặc bấm Để sau (null).
  onListingCaptcha: (callback: (prompt: ListingCaptchaPrompt) => void): (() => void) => {
    const handler = (_event: Electron.IpcRendererEvent, prompt: ListingCaptchaPrompt) => callback(prompt)
    ipcRenderer.on(LISTING_CAPTCHA_EVENT, handler)
    return () => ipcRenderer.removeListener(LISTING_CAPTCHA_EVENT, handler)
  },
  onListingCaptchaClose: (callback: (requestId: string) => void): (() => void) => {
    const handler = (_event: Electron.IpcRendererEvent, requestId: string) => callback(requestId)
    ipcRenderer.on(LISTING_CAPTCHA_CLOSE_EVENT, handler)
    return () => ipcRenderer.removeListener(LISTING_CAPTCHA_CLOSE_EVENT, handler)
  },
  answerListingCaptcha: (requestId: string, code: string | null): Promise<boolean> =>
    ipcRenderer.invoke(LISTING_CAPTCHA_ANSWER, requestId, code),

  // Ảnh đính kèm câu hỏi của Hỏi đáp AI: tiến trình chính cất ảnh vào kho media rồi trả URL.
  aiChatUploadImage: (image: AiChatImageUpload): Promise<AiChatIpcResult> =>
    ipcRenderer.invoke(AI_CHAT_IPC.uploadImage, image),

  // Khung "Sau khi chạy: đưa khách vào nhóm" và Tự động hóa › Từ chiến dịch: tiến trình chính gọi API Web bằng token phiên.
  campaignResultGroupsCall: (action: CampaignResultGroupsDesktopAction, payload?: Record<string, unknown>): Promise<CampaignResultGroupsIpcResult> =>
    ipcRenderer.invoke(CAMPAIGN_RESULT_GROUPS_IPC, action, payload),

  // Trợ lý aka (docs/AKA_ASSISTANT_DESKTOP_PLAN.md): tiến trình chính gọi API Web bằng token phiên và tải tệp đính kèm lên kho.
  aiAssistantCall: (request: AiAssistantDesktopRequest): Promise<AiAssistantDesktopResult> =>
    ipcRenderer.invoke(AI_ASSISTANT_DESKTOP_IPC.call, request),
  aiAssistantUpload: (upload: AiAssistantDesktopUpload): Promise<AiAssistantDesktopResult> =>
    ipcRenderer.invoke(AI_ASSISTANT_DESKTOP_IPC.upload, upload),

  // Giới thiệu nhận hoa hồng (docs/AFF_PARTNER_DESKTOP.md): đọc DB chỉ khi mở hộp thoại / bấm mở trang quản lý.
  affPartnerSummary: (): Promise<AffPartnerIpcResult<AffPartnerResponse>> =>
    ipcRenderer.invoke(AFF_PARTNER_IPC.summary),
  affPartnerOpenPortal: (): Promise<AffPartnerIpcResult<AffPartnerOpenPortalResult>> =>
    ipcRenderer.invoke(AFF_PARTNER_IPC.openPortal),

  // Nguồn data tìm được (V755): chỉ đọc khi tải trang danh sách / mở bảng "Nguồn data" / xuất Excel.
  findDataSourcesCall: <T = unknown>(request: FindDataSourcesDesktopRequest): Promise<FindDataSourcesIpcResult<T>> =>
    ipcRenderer.invoke(FIND_DATA_SOURCES_IPC, request),

  // Đồng bộ Google Sheet vào data chiến dịch (V662): một kênh, tiến trình chính gọi RPC bằng phiên Desktop.
  campaignSheetSyncCall: <T = unknown>(request: CampaignSheetSyncRequest): Promise<CampaignSheetSyncResult<T>> =>
    ipcRenderer.invoke(CAMPAIGN_SHEET_SYNC_IPC, request),

  // Bot từ khoá (V692): một kênh cho trang cài đặt, tiến trình chính gọi RPC bằng phiên Desktop; trạng thái tài khoản do bộ chạy báo.
  keywordBotCall: <T = unknown>(action: KeywordBotUiAction, payload?: Record<string, unknown>): Promise<KeywordBotCallResult<T>> =>
    ipcRenderer.invoke(KEYWORD_BOT_IPC_CALL, { action, payload }),
  onKeywordBotStates: (callback: (states: KeywordBotStates) => void): (() => void) => {
    const handler = (_event: Electron.IpcRendererEvent, states: KeywordBotStates): void => callback(states)
    ipcRenderer.on(KEYWORD_BOT_IPC_STATE, handler)
    return () => ipcRenderer.removeListener(KEYWORD_BOT_IPC_STATE, handler)
  },

  // Form xin email sau khi đăng nhập (V652): một kênh, tiến trình chính gắn `client: 'desktop'` rồi gọi RPC.
  emailPromptCall: <A extends EmailPromptAction>(action: A, payload?: A extends 'save' ? EmailPromptSaveRequest : undefined): Promise<EmailPromptIpcResult<A>> =>
    ipcRenderer.invoke(EMAIL_PROMPT_IPC, { action, payload }),

  // Tab "Lỗi không xác định" (V588, admin akaBiz): đọc / duyệt ca lỗi của bộ kiểm lỗi chiến dịch Facebook. Chỉ gọi khi admin mở tab hoặc bấm nút.
  engineErrorReviewList: (query?: EngineErrorListQuery): Promise<EngineErrorReviewIpcResult<EngineErrorList>> =>
    ipcRenderer.invoke(ENGINE_ERROR_REVIEW_IPC.call, 'list', query ?? {}),
  engineErrorReviewCase: (caseKey: string, page?: { limit?: number; offset?: number }): Promise<EngineErrorReviewIpcResult<EngineErrorCaseResponse>> =>
    ipcRenderer.invoke(ENGINE_ERROR_REVIEW_IPC.call, 'case', { caseKey, ...page }),
  engineErrorReviewNote: (caseKey: string, decision: 'approve' | 'reject', note?: string): Promise<EngineErrorReviewIpcResult<EngineErrorDecision>> =>
    ipcRenderer.invoke(ENGINE_ERROR_REVIEW_IPC.call, 'note', { caseKey, decision, note }),
  engineErrorReviewCode: (caseKey: string, decision: 'approve' | 'reject'): Promise<EngineErrorReviewIpcResult<EngineErrorDecision>> =>
    ipcRenderer.invoke(ENGINE_ERROR_REVIEW_IPC.call, 'code', { caseKey, decision }),
  engineErrorReviewMark: (caseKey: string, status: 'known' | 'new'): Promise<EngineErrorReviewIpcResult<EngineErrorDecision>> =>
    ipcRenderer.invoke(ENGINE_ERROR_REVIEW_IPC.call, 'mark', { caseKey, status }),

  openCampaignSupport: (campaignId: number, startRequestId?: string, variant?: CampaignSupportVariant): Promise<CampaignSupportConversation> =>
    ipcRenderer.invoke(CAMPAIGN_SUPPORT_IPC.open, campaignId, startRequestId, variant),
  sendCampaignSupport: (request: CampaignSupportSendRequest): Promise<CampaignSupportConversation> =>
    ipcRenderer.invoke(CAMPAIGN_SUPPORT_IPC.send, request),
  controlCampaignSupport: (request: CampaignSupportControlRequest): Promise<CampaignSupportConversation> =>
    ipcRenderer.invoke(CAMPAIGN_SUPPORT_IPC.control, request),
  retryCampaignSupport: (campaignId: number, key: string, variant?: CampaignSupportVariant): Promise<CampaignSupportConversation> =>
    ipcRenderer.invoke(CAMPAIGN_SUPPORT_IPC.retry, campaignId, key, variant),
  resetCampaignSupport: (campaignId: number, key: string, variant?: CampaignSupportVariant): Promise<CampaignSupportConversation> =>
    ipcRenderer.invoke(CAMPAIGN_SUPPORT_IPC.reset, campaignId, key, variant),
  readCampaignSupportImage: (request: CampaignSupportImageRequest): Promise<string> =>
    ipcRenderer.invoke(CAMPAIGN_SUPPORT_IPC.image, request),
  onCampaignSupportUpdated: (callback: (state: CampaignSupportConversation) => void): (() => void) => {
    const handler = (_event: Electron.IpcRendererEvent, state: CampaignSupportConversation) => callback(state)
    ipcRenderer.on(CAMPAIGN_SUPPORT_IPC.updated, handler)
    return () => ipcRenderer.removeListener(CAMPAIGN_SUPPORT_IPC.updated, handler)
  },

  extractCampaignDataFromImage: <T extends CampaignImportImageRequest>(request: T): Promise<T extends { responseMode: 'source' } ? ImportImageSource : CampaignImportDataRow[]> =>
    ipcRenderer.invoke(IPC_EVENTS.CAMPAIGN_IMPORT_EXTRACT_IMAGE, request),

  loadCampaignDataFromSheet: <T extends CampaignImportSheetRequest>(request: T): Promise<T extends { responseMode: 'source' } ? ImportTableSource : CampaignImportDataRow[]> =>
    ipcRenderer.invoke(IPC_EVENTS.CAMPAIGN_IMPORT_LOAD_SHEET, request),

  // akaBiz external integrations
  getAkaBizIntegrations: (): Promise<AkaBizIntegrations> =>
    ipcRenderer.invoke(IPC_EVENTS.AKABIZ_INTEGRATIONS_GET),

  lookupAkaBizIntegration: (kind: AkaBizIntegrationKind, username: string): Promise<AkaBizStaffBasic> =>
    ipcRenderer.invoke(IPC_EVENTS.AKABIZ_INTEGRATION_LOOKUP, kind, username),

  saveAkaBizIntegration: (kind: AkaBizIntegrationKind, staff: AkaBizStaffBasic): Promise<AkaBizIntegrations> =>
    ipcRenderer.invoke(IPC_EVENTS.AKABIZ_INTEGRATION_SAVE, kind, staff),

  listAkaBizExternalCampaigns: (kind: AkaBizCampaignListKind): Promise<AkaBizCampaignListItem[]> =>
    ipcRenderer.invoke(IPC_EVENTS.AKABIZ_EXTERNAL_CAMPAIGNS_LIST, kind),

  listAkaBizSmsShops: (): Promise<AkaBizSmsShopListItem[]> =>
    ipcRenderer.invoke(IPC_EVENTS.AKABIZ_SMS_SHOPS_LIST),

  selectAkaBizDesktopInstallPath: (): Promise<string | null> =>
    ipcRenderer.invoke(IPC_EVENTS.AKABIZ_DESKTOP_INSTALL_PATH_SELECT),

  validateAkaBizDesktopInstallPath: (installPath: string): Promise<AkaBizDesktopPathValidationResult> =>
    ipcRenderer.invoke(IPC_EVENTS.AKABIZ_DESKTOP_INSTALL_PATH_VALIDATE, installPath),

  // Đồng bộ akaBiz Auto → akaAgent (docs/AKABIZ_AUTO_SYNC_DESKTOP.md). Mật khẩu chỉ đi một chiều vào tiến trình chính.
  akaBizAutoSyncConnect: (password: string): Promise<AkaBizAutoSyncResult<AkaBizAutoSyncConnectResult>> =>
    ipcRenderer.invoke(AKABIZ_AUTO_SYNC_IPC.connect, password),

  akaBizAutoSyncRun: (settings: AkaBizAutoSyncSettings, dryRun: boolean): Promise<AkaBizAutoSyncResult<AkaBizAutoSyncReport>> =>
    ipcRenderer.invoke(AKABIZ_AUTO_SYNC_IPC.run, settings, dryRun),

  akaBizAutoSyncCancel: (): Promise<AkaBizAutoSyncResult<null>> => ipcRenderer.invoke(AKABIZ_AUTO_SYNC_IPC.cancel),

  akaBizAutoSyncClose: (): Promise<AkaBizAutoSyncResult<null>> => ipcRenderer.invoke(AKABIZ_AUTO_SYNC_IPC.close),

  onAkaBizAutoSyncProgress: (callback: (progress: AkaBizAutoSyncProgress) => void): (() => void) => {
    const handler = (_event: Electron.IpcRendererEvent, progress: AkaBizAutoSyncProgress) => callback(progress)
    ipcRenderer.on(AKABIZ_AUTO_SYNC_IPC.progress, handler)
    return () => { ipcRenderer.removeListener(AKABIZ_AUTO_SYNC_IPC.progress, handler) }
  },

  // Webview registration (embedded browser tabs)
  registerWebview: (accountId: number, webContentsId: number, platformType?: string): Promise<{ success: boolean }> =>
    ipcRenderer.invoke(IPC_EVENTS.WEBVIEW_REGISTER, accountId, webContentsId, platformType),

  unregisterWebview: (accountId: number): Promise<{ success: boolean }> =>
    ipcRenderer.invoke(IPC_EVENTS.WEBVIEW_UNREGISTER, accountId),

  getWebviewStatus: (accountId: number): Promise<{ connected: boolean }> =>
    ipcRenderer.invoke(IPC_EVENTS.WEBVIEW_STATUS, accountId),

  // Auto Accounts
  listAccounts: (): Promise<AutoAccount[]> =>
    ipcRenderer.invoke(IPC_EVENTS.DB_LIST_ACCOUNTS),

  createAccount: (data: Partial<AutoAccount>): Promise<AutoAccount> =>
    ipcRenderer.invoke(IPC_EVENTS.DB_CREATE_ACCOUNT, data),

  updateAccount: (id: number, updates: Partial<AutoAccount>): Promise<AutoAccount> =>
    ipcRenderer.invoke(IPC_EVENTS.DB_UPDATE_ACCOUNT, id, updates),

  deleteAccount: (id: number): Promise<void> =>
    ipcRenderer.invoke(IPC_EVENTS.DB_DELETE_ACCOUNT, id),

  listAccountGroups: (flatformType?: string): Promise<AutoAccountGroup[]> =>
    ipcRenderer.invoke(IPC_EVENTS.DB_LIST_ACCOUNT_GROUPS, flatformType),

  createAccountGroup: (data: Partial<AutoAccountGroup>): Promise<AutoAccountGroup> =>
    ipcRenderer.invoke(IPC_EVENTS.DB_CREATE_ACCOUNT_GROUP, data),

  updateAccountGroup: (id: number, updates: Partial<AutoAccountGroup>): Promise<AutoAccountGroup> =>
    ipcRenderer.invoke(IPC_EVENTS.DB_UPDATE_ACCOUNT_GROUP, id, updates),

  deleteAccountGroup: (id: number): Promise<void> =>
    ipcRenderer.invoke(IPC_EVENTS.DB_DELETE_ACCOUNT_GROUP, id),

  listProxies: (): Promise<AutoProxy[]> =>
    ipcRenderer.invoke(IPC_EVENTS.DB_LIST_PROXIES),

  createProxy: (data: Partial<AutoProxy>): Promise<AutoProxy> =>
    ipcRenderer.invoke(IPC_EVENTS.DB_CREATE_PROXY, data),

  updateProxy: (id: number, updates: Partial<AutoProxy>): Promise<AutoProxy> =>
    ipcRenderer.invoke(IPC_EVENTS.DB_UPDATE_PROXY, id, updates),

  deleteProxy: (id: number): Promise<void> =>
    ipcRenderer.invoke(IPC_EVENTS.DB_DELETE_PROXY, id),

  testProxy: (request: ProxyTestRequest): Promise<ProxyTestResult> =>
    ipcRenderer.invoke(IPC_EVENTS.PROXY_TEST, request),

  prepareAccountBrowserSession: (accountId: number): Promise<{ success: boolean; reason?: string }> =>
    ipcRenderer.invoke(IPC_EVENTS.ACCOUNT_PREPARE_BROWSER_SESSION, accountId),

  isAccountBrowserSessionReady: (accountId: number, proxyId: number | null): Promise<boolean> =>
    ipcRenderer.invoke(IPC_EVENTS.ACCOUNT_BROWSER_SESSION_READY, accountId, proxyId),

  listAccountActions: (flatformType?: string, includeRestricted?: boolean): Promise<AutoAccountAction[]> =>
    ipcRenderer.invoke(IPC_EVENTS.DB_LIST_ACCOUNT_ACTIONS, flatformType, includeRestricted),

  // Campaign Actions
  listCampaignActions: (): Promise<CampaignAction[]> =>
    ipcRenderer.invoke(IPC_EVENTS.DB_LIST_CAMPAIGN_ACTIONS),

  getAllCampaignActions: (): Promise<CampaignAction[]> =>
    ipcRenderer.invoke(IPC_EVENTS.DB_GET_ALL_CAMPAIGN_ACTIONS),

  createCampaignAction: (data: Partial<CampaignAction>): Promise<CampaignAction> =>
    ipcRenderer.invoke(IPC_EVENTS.DB_CREATE_CAMPAIGN_ACTION, data),

  updateCampaignAction: (id: string, updates: Partial<CampaignAction>): Promise<CampaignAction> =>
    ipcRenderer.invoke(IPC_EVENTS.DB_UPDATE_CAMPAIGN_ACTION, id, updates),

  deleteCampaignAction: (id: string): Promise<void> =>
    ipcRenderer.invoke(IPC_EVENTS.DB_DELETE_CAMPAIGN_ACTION, id),

  // Campaigns
  listCampaignSummaries: (): Promise<CampaignListItem[]> =>
    ipcRenderer.invoke(IPC_EVENTS.DB_LIST_CAMPAIGN_SUMMARIES),

  getCampaignConfig: (id: number): Promise<CampaignConfig | null> =>
    ipcRenderer.invoke(IPC_EVENTS.DB_GET_CAMPAIGN_CONFIG, id),

  getCampaignDiagnostics: (request: CampaignDiagnosticsRequest): Promise<CampaignDiagnosticsSnapshot> => ipcRenderer.invoke(CAMPAIGN_DIAGNOSTICS_IPC.read, request),
  analyzeCampaignDiagnostics: (request: CampaignDiagnosticsAiRequest): Promise<CampaignDiagnosticsAiResult> => ipcRenderer.invoke(CAMPAIGN_DIAGNOSTICS_IPC.ai, request),
  cancelCampaignDiagnostics: (requestId: string): Promise<void> => ipcRenderer.invoke(CAMPAIGN_DIAGNOSTICS_IPC.cancel, requestId),
  listCampaignFormAi: (): Promise<FormAiAvailability[]> => ipcRenderer.invoke(FORM_AI_AVAILABILITY_IPC),
  generateCampaignExclusionAi: (request: ExclusionAiRequest): Promise<ExclusionAiResult> => ipcRenderer.invoke(CAMPAIGN_EXCLUSION_AI_IPC.generate, request),
  cancelCampaignExclusionAi: (requestId: string): Promise<void> => ipcRenderer.invoke(CAMPAIGN_EXCLUSION_AI_IPC.cancel, requestId),
  generateCampaignScheduleAi: (request: ScheduleAiRequest): Promise<ScheduleAiResult> => ipcRenderer.invoke(CAMPAIGN_SCHEDULE_AI_IPC.generate, request),
  cancelCampaignScheduleAi: (requestId: string): Promise<void> => ipcRenderer.invoke(CAMPAIGN_SCHEDULE_AI_IPC.cancel, requestId),
  generateTiktokSearchKeywordsAi: (request: TiktokKeywordsAiRequest): Promise<TiktokKeywordsAiResult> => ipcRenderer.invoke(TIKTOK_KEYWORDS_AI_IPC.generate, request),
  cancelTiktokSearchKeywordsAi: (requestId: string): Promise<void> => ipcRenderer.invoke(TIKTOK_KEYWORDS_AI_IPC.cancel, requestId),
  generateCampaignFacebookAi: (request: FacebookAiRequest): Promise<FacebookAiResult> => ipcRenderer.invoke(FACEBOOK_AI_IPC.generate, request),
  generateCampaignAgent: (request: AgentRequest): Promise<AgentResult> => ipcRenderer.invoke(AGENT_IPC.generate, request),
  storeCampaignAgentData: (draftId: string, files: AgentDataUpload[]): Promise<AgentDataFile[]> => ipcRenderer.invoke(AGENT_DATA_IPC.store, { draftId, files }),
  readCampaignAgentData: (requestId: string, draftId: string, file: AgentDataFile): Promise<import('../shared/campaignFormAi').CampaignFormAiResult<AgentDataSource>> => ipcRenderer.invoke(AGENT_DATA_IPC.read, { requestId, draftId, file }),
  cancelCampaignAgentData: (requestId: string): Promise<void> => ipcRenderer.invoke(AGENT_DATA_IPC.cancel, requestId),
  cancelCampaignAgent: (requestId: string): Promise<void> => ipcRenderer.invoke(AGENT_IPC.cancel, requestId),
  storeCampaignAgentImages: (draftId: string, images: CampaignSupportImage[]): Promise<AgentImage[]> => ipcRenderer.invoke(AGENT_IPC.images, { draftId, images }),
  readCampaignAgentImage: (draftId: string, id: string): Promise<string | null> => ipcRenderer.invoke(AGENT_IPC.image, { draftId, id }),
  removeCampaignAgentImage: (draftId: string, id: string): Promise<void> => ipcRenderer.invoke(AGENT_IPC.removeImage, { draftId, id }),
  cancelCampaignFacebookAi: (requestId: string): Promise<void> => ipcRenderer.invoke(FACEBOOK_AI_IPC.cancel, requestId),
  generateCampaignContentAi: (request: ContentAiRequest): Promise<ContentAiResult> => ipcRenderer.invoke(CAMPAIGN_CONTENT_AI_IPC.generate, request),
  cancelCampaignContentAi: (requestId: string): Promise<void> => ipcRenderer.invoke(CAMPAIGN_CONTENT_AI_IPC.cancel, requestId),
  generateCampaignLimitsAi: (request: LimitsAiRequest): Promise<LimitsAiResult> => ipcRenderer.invoke(CAMPAIGN_LIMITS_AI_IPC.generate, request),
  cancelCampaignLimitsAi: (requestId: string): Promise<void> => ipcRenderer.invoke(CAMPAIGN_LIMITS_AI_IPC.cancel, requestId),
  checkCampaignPendingReason: (id: number): Promise<CampaignPendingReasonResult> =>
    ipcRenderer.invoke(CAMPAIGN_PENDING_REASON_IPC, id),

  getCampaignLog: (id: number): Promise<CampaignLogSnapshot | null> =>
    ipcRenderer.invoke(IPC_EVENTS.DB_GET_CAMPAIGN_LOG, id),

  createCampaign: (data: Partial<Campaign>): Promise<Campaign> =>
    ipcRenderer.invoke(IPC_EVENTS.DB_CREATE_CAMPAIGN, data),

  updateCampaign: (id: number, updates: CampaignUpdate, requireEditReady?: boolean, expectedUpdatedAt?: string, retrySmsInputSchedule?: boolean, expectedEditVersion?: string): Promise<Campaign | CampaignConfigSaveFailure> =>
    ipcRenderer.invoke(IPC_EVENTS.DB_UPDATE_CAMPAIGN, id, updates, requireEditReady, expectedUpdatedAt, retrySmsInputSchedule, expectedEditVersion),

  deleteCampaign: (id: number): Promise<void> =>
    ipcRenderer.invoke(IPC_EVENTS.DB_DELETE_CAMPAIGN, id),

  cloneCampaign: (id: number): Promise<Campaign> =>
    ipcRenderer.invoke(IPC_EVENTS.DB_CLONE_CAMPAIGN, id),

  // Campaign Inputs (pool nguyên liệu thô)
  listCampaignInputs: (campaignId: number): Promise<CampaignInput[]> =>
    ipcRenderer.invoke(IPC_EVENTS.DB_LIST_CAMPAIGN_INPUTS, campaignId),

  createCampaignInput: (data: Partial<CampaignInput>): Promise<CampaignInput> =>
    ipcRenderer.invoke(IPC_EVENTS.DB_CREATE_CAMPAIGN_INPUT, data),

  updateCampaignInput: (id: number, updates: Partial<CampaignInput>): Promise<CampaignInput> =>
    ipcRenderer.invoke(IPC_EVENTS.DB_UPDATE_CAMPAIGN_INPUT, id, updates),

  deleteCampaignInput: (id: number): Promise<void> =>
    ipcRenderer.invoke(IPC_EVENTS.DB_DELETE_CAMPAIGN_INPUT, id),

  // Campaign Input Data (việc-cần-làm)
  listCampaignInputData: (campaignId: number): Promise<CampaignInputData[]> =>
    ipcRenderer.invoke(IPC_EVENTS.DB_LIST_CAMPAIGN_INPUT_DATA, campaignId),

  oldPhoneCustomers: (request: import('../shared/oldPhoneCustomers').OldPhoneRequest): Promise<import('../shared/oldPhoneCustomers').OldPhoneResponse> =>
    ipcRenderer.invoke(IPC_EVENTS.OLD_PHONE_CUSTOMERS, request),

  // Form "Lấy data từ chiến dịch cũ" (src/shared/campaignHistoryData.ts). Tiến trình chính chuẩn hoá lại yêu cầu.
  campaignHistoryRead: (request: import('../shared/campaignHistoryData').CampaignHistoryRequest): Promise<import('../shared/campaignHistoryDataDesktop').CampaignHistoryIpcResult> =>
    ipcRenderer.invoke(IPC_EVENTS.CAMPAIGN_HISTORY_READ, request),

  listCampaignInputDataPage: (query: CampaignInputDataPageQuery): Promise<CampaignInputDataPageResult> =>
    ipcRenderer.invoke(IPC_EVENTS.DB_LIST_CAMPAIGN_INPUT_DATA_PAGE, query),

  getCampaignInputDataLimit: (): Promise<number> =>
    ipcRenderer.invoke(IPC_EVENTS.DB_GET_CAMPAIGN_INPUT_DATA_LIMIT),

  listCampaignRelationSummaries: (campaignIds: number[]): Promise<CampaignRelationSummary[]> =>
    ipcRenderer.invoke(IPC_EVENTS.DB_LIST_CAMPAIGN_RELATION_SUMMARIES, campaignIds),

  createCampaignInputData: (data: Partial<CampaignInputData>): Promise<CampaignInputData> =>
    ipcRenderer.invoke(IPC_EVENTS.DB_CREATE_CAMPAIGN_INPUT_DATA, data),

  createCampaignInputDataBatch: (
    actions: Partial<CampaignInputData>[],
    progressRequestId?: string
  ): Promise<number> =>
    ipcRenderer.invoke(IPC_EVENTS.DB_CREATE_CAMPAIGN_INPUT_DATA_BATCH, actions, progressRequestId),

  onCampaignInputDataWriteProgress: (
    callback: (progress: CampaignInputDataWriteProgress) => void
  ): (() => void) => {
    const handler = (
      _event: Electron.IpcRendererEvent,
      progress: CampaignInputDataWriteProgress
    ): void => callback(progress)
    ipcRenderer.on(IPC_EVENTS.DB_CAMPAIGN_INPUT_DATA_WRITE_PROGRESS, handler)
    return () => ipcRenderer.removeListener(IPC_EVENTS.DB_CAMPAIGN_INPUT_DATA_WRITE_PROGRESS, handler)
  },

  updateCampaignInputData: (id: number, updates: Partial<CampaignInputData>): Promise<CampaignInputData> =>
    ipcRenderer.invoke(IPC_EVENTS.DB_UPDATE_CAMPAIGN_INPUT_DATA, id, updates),

  bulkUpdateCampaignInputDataStatus: (
    campaignId: number,
    ids: number[],
    status: Extract<CampaignInputStatus, 'chờ xử lý' | 'tạm dừng'>
  ): Promise<BulkUpdateCampaignInputDataStatusResult> =>
    ipcRenderer.invoke(IPC_EVENTS.DB_BULK_UPDATE_CAMPAIGN_INPUT_DATA_STATUS, campaignId, ids, status),

  addCampaignInputDataToCampaign: (
    request: AddCampaignInputDataToCampaignRequest
  ): Promise<AddCampaignInputDataToCampaignResult> =>
    ipcRenderer.invoke(IPC_EVENTS.DB_ADD_CAMPAIGN_INPUT_DATA_TO_CAMPAIGNS, request),

  addCampaignInputDataRows: (
    request: AddCampaignInputDataRowsRequest,
    progressRequestId?: string
  ): Promise<AddCampaignInputDataRowsResult> =>
    ipcRenderer.invoke(IPC_EVENTS.DB_ADD_CAMPAIGN_INPUT_DATA_ROWS, request, progressRequestId),

  deleteCampaignInputData: (id: number): Promise<void> =>
    ipcRenderer.invoke(IPC_EVENTS.DB_DELETE_CAMPAIGN_INPUT_DATA, id),

  deleteCampaignInputDataBatch: (ids: number[]): Promise<BulkDeleteCampaignInputDataResult> =>
    ipcRenderer.invoke(IPC_EVENTS.DB_DELETE_CAMPAIGN_INPUT_DATA_BATCH, ids),

  // Campaign Details (per-milestone log)
  listCampaignDetailsByInputData: (inputDataId: number): Promise<CampaignDetail[]> =>
    ipcRenderer.invoke(IPC_EVENTS.DB_LIST_CAMPAIGN_DETAILS_BY_INPUT_DATA, inputDataId),

  listCampaignDetailsByCampaign: (campaignId: number): Promise<CampaignDetail[]> =>
    ipcRenderer.invoke(IPC_EVENTS.DB_LIST_CAMPAIGN_DETAILS_BY_CAMPAIGN, campaignId),

  listCampaignDetailsPage: (query: CampaignDetailPageQuery): Promise<CampaignDetailPageResult> =>
    ipcRenderer.invoke(IPC_EVENTS.DB_LIST_CAMPAIGN_DETAILS_PAGE, query),

  listEmailCampaignLinkTrackings: (campaignId: number): Promise<EmailCampaignLinkTrackingSummary[]> =>
    ipcRenderer.invoke(IPC_EVENTS.DB_LIST_EMAIL_CAMPAIGN_LINK_TRACKINGS, campaignId),

  listCampaignRunEventsByCampaign: (
    campaignId: number,
    options?: CampaignRunEventListOptions
  ): Promise<CampaignRunEvent[]> =>
    ipcRenderer.invoke(IPC_EVENTS.DB_LIST_CAMPAIGN_RUN_EVENTS_BY_CAMPAIGN, campaignId, options),

  /** Xuất Excel "Data tìm được": chữ gốc thẻ nhóm trong log chạy của chiến dịch tìm bằng search. */
  getFoundFacebookGroupCards: (request: FoundFacebookGroupCardsRequest): Promise<FoundFacebookGroupCardsResult> =>
    ipcRenderer.invoke(FOUND_FACEBOOK_GROUP_CARDS_IPC, request),

  createCampaignDetail: (data: Partial<CampaignDetail>): Promise<CampaignDetail> =>
    ipcRenderer.invoke(IPC_EVENTS.DB_CREATE_CAMPAIGN_DETAIL, data),

  deleteCampaignDetail: (id: number): Promise<void> =>
    ipcRenderer.invoke(IPC_EVENTS.DB_DELETE_CAMPAIGN_DETAIL, id),

  // Content Templates
  listContentTemplates: (): Promise<ContentTemplate[]> =>
    ipcRenderer.invoke(IPC_EVENTS.DB_LIST_CONTENT_TEMPLATES),

  createContentTemplate: (data: CreateContentTemplateInput): Promise<ContentTemplate> =>
    ipcRenderer.invoke(IPC_EVENTS.DB_CREATE_CONTENT_TEMPLATE, data),

  updateContentTemplate: (id: number, updates: UpdateContentTemplateInput): Promise<ContentTemplate> =>
    ipcRenderer.invoke(IPC_EVENTS.DB_UPDATE_CONTENT_TEMPLATE, id, updates),

  deleteContentTemplate: (id: number): Promise<void> =>
    ipcRenderer.invoke(IPC_EVENTS.DB_DELETE_CONTENT_TEMPLATE, id),

  listContentTemplateGroups: (): Promise<ContentTemplateGroup[]> =>
    ipcRenderer.invoke(IPC_EVENTS.DB_LIST_CONTENT_TEMPLATE_GROUPS),

  createContentTemplateGroup: (data: CreateContentTemplateGroupInput): Promise<ContentTemplateGroup> =>
    ipcRenderer.invoke(IPC_EVENTS.DB_CREATE_CONTENT_TEMPLATE_GROUP, data),

  updateContentTemplateGroup: (id: number, updates: UpdateContentTemplateGroupInput): Promise<ContentTemplateGroup> =>
    ipcRenderer.invoke(IPC_EVENTS.DB_UPDATE_CONTENT_TEMPLATE_GROUP, id, updates),

  deleteContentTemplateGroup: (id: number): Promise<void> =>
    ipcRenderer.invoke(IPC_EVENTS.DB_DELETE_CONTENT_TEMPLATE_GROUP, id),

  listContentTemplateContentTypes: (): Promise<ContentTemplateContentType[]> =>
    ipcRenderer.invoke(IPC_EVENTS.DB_LIST_CONTENT_TEMPLATE_CONTENT_TYPES),

  getMediaStorageSettings: (): Promise<MediaStorageSettings> =>
    ipcRenderer.invoke(IPC_EVENTS.MEDIA_STORAGE_SETTINGS_GET),

  saveMediaStorageSettings: (settings: Partial<MediaStorageSettings>): Promise<MediaStorageSettings> =>
    ipcRenderer.invoke(IPC_EVENTS.MEDIA_STORAGE_SETTINGS_SAVE, settings),

  testMediaStorageSettings: (settings?: Partial<MediaStorageSettings>): Promise<{ ok: boolean; cloudUrl?: string }> =>
    ipcRenderer.invoke(IPC_EVENTS.MEDIA_STORAGE_SETTINGS_TEST, settings),

  listMediaFiles: (): Promise<MediaFile[]> =>
    ipcRenderer.invoke(IPC_EVENTS.MEDIA_FILES_LIST),

  uploadMediaFiles: (localPaths: string[]): Promise<MediaUploadResult> =>
    ipcRenderer.invoke(IPC_EVENTS.MEDIA_FILES_UPLOAD, localPaths),

  downloadMediaFiles: (ids: number[]): Promise<MediaDownloadResult> =>
    ipcRenderer.invoke(IPC_EVENTS.MEDIA_FILES_DOWNLOAD, ids),

  uploadMediaClipboardImages: (images: MediaClipboardImageInput[]): Promise<MediaUploadResult> =>
    ipcRenderer.invoke(IPC_EVENTS.MEDIA_CLIPBOARD_IMAGES_UPLOAD, images),

  deleteMediaFile: (id: number): Promise<void> =>
    ipcRenderer.invoke(IPC_EVENTS.MEDIA_FILES_DELETE, id),

  deleteMediaFiles: (ids: number[]): Promise<number[]> =>
    ipcRenderer.invoke(IPC_EVENTS.MEDIA_FILES_DELETE_MANY, ids),

  listMediaGroups: (): Promise<{ groups: MediaGroup[]; memberships: MediaGroupMembership[] }> =>
    ipcRenderer.invoke(IPC_EVENTS.MEDIA_GROUPS_LIST),

  createMediaGroup: (data: Partial<MediaGroup>): Promise<MediaGroup> =>
    ipcRenderer.invoke(IPC_EVENTS.MEDIA_GROUPS_CREATE, data),

  updateMediaGroup: (id: number, updates: Partial<MediaGroup>): Promise<MediaGroup> =>
    ipcRenderer.invoke(IPC_EVENTS.MEDIA_GROUPS_UPDATE, id, updates),

  deleteMediaGroup: (id: number): Promise<void> =>
    ipcRenderer.invoke(IPC_EVENTS.MEDIA_GROUPS_DELETE, id),

  listMediaGroupFileIds: (groupId: number): Promise<number[]> =>
    ipcRenderer.invoke(IPC_EVENTS.MEDIA_GROUP_FILE_IDS_LIST, groupId),

  addMediaGroupFiles: (groupId: number, mediaFileIds: number[]): Promise<number[]> =>
    ipcRenderer.invoke(IPC_EVENTS.MEDIA_GROUP_FILES_ADD, groupId, mediaFileIds),

  removeMediaGroupFiles: (groupId: number, mediaFileIds: number[]): Promise<number[]> =>
    ipcRenderer.invoke(IPC_EVENTS.MEDIA_GROUP_FILES_REMOVE, groupId, mediaFileIds),

  submitCustomerFeedback: (request: CustomerFeedbackSubmitRequest): Promise<CustomerFeedbackSubmitResult> =>
    ipcRenderer.invoke(IPC_EVENTS.CUSTOMER_FEEDBACK_SUBMIT, request),

  // Email Notifications
  getEmailNotificationSettings: (): Promise<EmailNotificationSettings> =>
    ipcRenderer.invoke(IPC_EVENTS.EMAIL_NOTIFICATION_SETTINGS_GET),

  saveEmailNotificationSettings: (settings: Partial<EmailNotificationSettings>): Promise<EmailNotificationSettings> =>
    ipcRenderer.invoke(IPC_EVENTS.EMAIL_NOTIFICATION_SETTINGS_SAVE, settings),

  // Notification center (V457). Every call resolves to { ok, data } | { ok: false, code, message }.
  notificationCenter: {
    getSettings: (): Promise<NotificationCenterResult<NotificationSettings>> =>
      ipcRenderer.invoke(IPC_EVENTS.NOTIFICATION_CENTER_SETTINGS_GET),
    saveSettings: (request: SaveNotificationSettingsRequest): Promise<NotificationCenterResult<NotificationSettings>> =>
      ipcRenderer.invoke(IPC_EVENTS.NOTIFICATION_CENTER_SETTINGS_SAVE, request),
    test: (channel: NotificationTestChannel): Promise<NotificationCenterResult<NotificationTestResult>> =>
      ipcRenderer.invoke(IPC_EVENTS.NOTIFICATION_CENTER_TEST, channel),
    resendVerification: (email: string): Promise<NotificationCenterResult<NotificationVerificationResult>> =>
      ipcRenderer.invoke(IPC_EVENTS.NOTIFICATION_CENTER_RESEND_VERIFICATION, email),
    list: (query?: NotificationListQuery): Promise<NotificationCenterResult<NotificationListPage>> =>
      ipcRenderer.invoke(IPC_EVENTS.NOTIFICATION_CENTER_LIST, query ?? {}),
    detail: (id: number): Promise<NotificationCenterResult<NotificationDetail>> =>
      ipcRenderer.invoke(IPC_EVENTS.NOTIFICATION_CENTER_DETAIL, id),
    markRead: (request: NotificationReadRequest): Promise<NotificationCenterResult<NotificationReadResult>> =>
      ipcRenderer.invoke(IPC_EVENTS.NOTIFICATION_CENTER_MARK_READ, request),
    unreadCount: (): Promise<NotificationCenterResult<number>> =>
      ipcRenderer.invoke(IPC_EVENTS.NOTIFICATION_CENTER_UNREAD_COUNT),
    setDeviceEnabled: (deviceId: number, enabled: boolean): Promise<NotificationCenterResult<null>> =>
      ipcRenderer.invoke(IPC_EVENTS.NOTIFICATION_CENTER_DEVICE_SET_ENABLED, deviceId, enabled),
    unregisterDevice: (deviceId: number): Promise<NotificationCenterResult<NotificationDeviceRemoval>> =>
      ipcRenderer.invoke(IPC_EVENTS.NOTIFICATION_CENTER_DEVICE_UNREGISTER, deviceId),
    /** V728: ghi khách bấm thông báo nổi / nút trong chi tiết. Không chờ kết quả, không bao giờ báo lỗi. */
    event: (event: 'toast_click' | 'action_click', id: number, detail?: string): Promise<void> =>
      ipcRenderer.invoke(IPC_EVENTS.NOTIFICATION_CENTER_EVENT, event, id, detail ?? '').then(() => undefined, () => undefined)
  },

  getDesktopCampaignConfig: (id: number): Promise<CampaignConfig | null> => ipcRenderer.invoke(DESKTOP_UI_IPC.campaignConfig, id),
  getDesktopCampaignLogs: (id: number, query?: CampaignHistoryQuery): Promise<CampaignHistoryPage | null> => ipcRenderer.invoke(DESKTOP_UI_IPC.campaignLogs, id, query),
  getDesktopCampaignLog: (id: number): Promise<CampaignLogSnapshot | null> => ipcRenderer.invoke(DESKTOP_UI_IPC.campaignLog, id),
  onCampaignEventsBatch,
  onCampaignLogUpdated: (callback: (payload: { id: number }) => void): (() => void) =>
    onCampaignEvent(IPC_EVENTS.CAMPAIGN_LOG_UPDATED, callback, batch => {
      for (const id of batch.logUpdatedIds) callback({ id })
    }),
  webEnrichment: {
    get: (accountId: number): Promise<WebEnrichmentSettings> => ipcRenderer.invoke(WEB_ENRICHMENT_IPC, 'get', accountId),
    save: (accountId: number, settings: WebEnrichmentSettings): Promise<WebEnrichmentSettings> => ipcRenderer.invoke(WEB_ENRICHMENT_IPC, 'save', accountId, settings),
    state: (): Promise<WebEnrichmentState[]> => ipcRenderer.invoke(WEB_ENRICHMENT_IPC, 'state'),
    onState: (callback: (states: WebEnrichmentState[]) => void): (() => void) => {
      const handler = (_event: Electron.IpcRendererEvent, states: WebEnrichmentState[]) => callback(states)
      ipcRenderer.on(WEB_ENRICHMENT_STATE, handler)
      return () => ipcRenderer.removeListener(WEB_ENRICHMENT_STATE, handler)
    }
  },
  facebookRandomRun: {
    retryAi: (accountId: number): Promise<void> => ipcRenderer.invoke(FACEBOOK_RANDOM_RUN_IPC, 'retryAi', accountId),
    get: (accountId: number): Promise<FacebookRandomSettings> => ipcRenderer.invoke(FACEBOOK_RANDOM_RUN_IPC, 'get', accountId),
    save: (accountId: number, config: FacebookRandomConfig): Promise<FacebookRandomSettings> => ipcRenderer.invoke(FACEBOOK_RANDOM_RUN_IPC, 'save', accountId, config),
    toggle: (accountId: number, enabled: boolean, revision: number): Promise<FacebookRandomSettings> => ipcRenderer.invoke(FACEBOOK_RANDOM_RUN_IPC, 'toggle', accountId, { enabled, revision }),
    dates: (accountId: number, before?: string): Promise<string[]> => ipcRenderer.invoke(FACEBOOK_RANDOM_RUN_IPC, 'dates', accountId, before),
    day: (accountId: number, query: FacebookRandomReadQuery): Promise<FacebookRandomDay> => ipcRenderer.invoke(FACEBOOK_RANDOM_RUN_IPC, 'day', accountId, query)
  },
  getDesktopPollingSettings: (): Promise<DesktopPollingSettings> => ipcRenderer.invoke(DESKTOP_UI_IPC.settings),
  getDesktopCampaignPage: (query: DesktopCampaignPageQuery, options?: DesktopCampaignPageReadOptions): Promise<DesktopCampaignPage> => ipcRenderer.invoke(DESKTOP_UI_IPC.campaignPage, query, options),
  // Trạng thái cửa sổ/máy cho bộ điều phối đọc (docs/DESKTOP_UI_IDLE_READS.md): lệnh nội bộ, không đọc DB.
  getDesktopUiAttention: (): Promise<DesktopUiAttention> => ipcRenderer.invoke(DESKTOP_UI_IPC.attention),
  onDesktopUiAttentionChanged: (callback: () => void): () => void => {
    const handler = () => callback()
    ipcRenderer.on(DESKTOP_UI_IPC.attentionChanged, handler)
    return () => ipcRenderer.removeListener(DESKTOP_UI_IPC.attentionChanged, handler)
  },
  getDesktopCampaignSelection: (query: DesktopCampaignSelectionQuery): Promise<DesktopCampaignSelection[]> => ipcRenderer.invoke(DESKTOP_UI_IPC.campaignSelection, query),
  getDesktopAccountSnapshot: (version?: string): Promise<DesktopAccountSnapshot> => ipcRenderer.invoke(DESKTOP_UI_IPC.accountSnapshot, version),
  getDesktopCampaignSources: (id: number): Promise<number[]> => ipcRenderer.invoke(DESKTOP_UI_IPC.campaignSources, id),
  listDesktopCampaignCatalog: (): Promise<CampaignListItem[]> => ipcRenderer.invoke(DESKTOP_UI_IPC.campaignCatalog),

  // App Notifications
  getLoginScreenContent: (): Promise<LoginScreenContent> =>
    ipcRenderer.invoke(IPC_EVENTS.LOGIN_SCREEN_GET_CONTENT),

  getActiveAppNotification: (): Promise<AppNotification | null> =>
    ipcRenderer.invoke(IPC_EVENTS.APP_NOTIFICATION_GET_ACTIVE),

  // Nhắc gia hạn (docs/RENEWAL_REMINDER_DESKTOP.md): main tính, renderer chỉ hiển thị; không có link/mã ký số đi qua đây.
  getRenewalReminderState: (): Promise<RenewalReminderState> => ipcRenderer.invoke(RENEWAL_REMINDER_IPC.state),
  refreshRenewalReminder: (): Promise<RenewalReminderState> => ipcRenderer.invoke(RENEWAL_REMINDER_IPC.refresh),
  onRenewalReminderChanged: (callback: (state: RenewalReminderState) => void): (() => void) => {
    const handler = (_event: Electron.IpcRendererEvent, state: RenewalReminderState) => callback(state)
    ipcRenderer.on(RENEWAL_REMINDER_IPC.changed, handler)
    return () => ipcRenderer.removeListener(RENEWAL_REMINDER_IPC.changed, handler)
  },
  openRenewalReminderWindow: (reminderKey: string): Promise<RenewalReminderOpenResult> =>
    ipcRenderer.invoke(RENEWAL_REMINDER_IPC.open, { reminderKey }),
  reloadRenewalReminderWindow: (): Promise<RenewalWebState> => ipcRenderer.invoke(RENEWAL_REMINDER_IPC.webReload),
  closeRenewalReminderWindow: (): Promise<void> => ipcRenderer.invoke(RENEWAL_REMINDER_IPC.close),
  openRenewalReminderExternal: (reminderKey: string): Promise<RenewalReminderExternalResult> =>
    ipcRenderer.invoke(RENEWAL_REMINDER_IPC.openExternal, { reminderKey }),
  onRenewalReminderWebState: (callback: (state: RenewalWebState) => void): (() => void) => {
    const handler = (_event: Electron.IpcRendererEvent, state: RenewalWebState) => callback(state)
    ipcRenderer.on(RENEWAL_REMINDER_IPC.webState, handler)
    return () => ipcRenderer.removeListener(RENEWAL_REMINDER_IPC.webState, handler)
  },

  // Nâng cấp và mua gói (docs/UPGRADE_PORTAL_DESKTOP.md): mọi lối mở chung một form nhúng cổng CRM. Link (có thể có vé) do
  // tiến trình chính tự nạp vào form; không có link hay mã vé nào đi qua đây.
  openUpgradePortal: (request: UpgradePortalLinkRequest): Promise<UpgradePortalOpenResult> =>
    ipcRenderer.invoke(UPGRADE_PORTAL_IPC.open, request),
  reloadUpgradePortal: (): Promise<RenewalWebState> => ipcRenderer.invoke(UPGRADE_PORTAL_IPC.webReload),
  closeUpgradePortal: (): Promise<UpgradePortalCloseResult> => ipcRenderer.invoke(UPGRADE_PORTAL_IPC.close),
  openUpgradePortalExternal: (request: UpgradePortalLinkRequest): Promise<UpgradePortalExternalResult> =>
    ipcRenderer.invoke(UPGRADE_PORTAL_IPC.openExternal, request),
  onUpgradePortalWebState: (callback: (state: RenewalWebState) => void): (() => void) => {
    const handler = (_event: Electron.IpcRendererEvent, state: RenewalWebState) => callback(state)
    ipcRenderer.on(UPGRADE_PORTAL_IPC.webState, handler)
    return () => ipcRenderer.removeListener(UPGRADE_PORTAL_IPC.webState, handler)
  },

  // Reports
  getAccountActionStatusReport: (query: AccountActionReportQuery): Promise<AccountActionStatusReportResult> =>
    ipcRenderer.invoke(IPC_EVENTS.REPORT_ACCOUNT_ACTION_STATUS_SUMMARY, query),
  getAccountActionStatusReportDetails: (query: AccountActionStatusReportDetailQuery): Promise<AccountActionStatusReportDetailResult> =>
    ipcRenderer.invoke(IPC_EVENTS.REPORT_ACCOUNT_ACTION_STATUS_DETAILS, query),

  getAccountActionReport: (query: AccountActionReportQuery): Promise<AccountActionReportResult> =>
    ipcRenderer.invoke(IPC_EVENTS.REPORT_ACCOUNT_ACTION_SUMMARY, query),

  getAccountActionReportDetails: (query: AccountActionReportDetailQuery): Promise<AccountActionReportDetailResult> =>
    ipcRenderer.invoke(IPC_EVENTS.REPORT_ACCOUNT_ACTION_DETAILS, query),

  effectivenessReport: <R extends EffectivenessIpcRequest>(request: R): Promise<EffectivenessIpcResult<EffectivenessIpcResponses[R['kind']]>> =>
    ipcRenderer.invoke(EFFECTIVENESS_IPC, request),

  dataReport: <R extends DataReportIpcRequest>(request: R): Promise<DataReportIpcResult<DataReportIpcResponses[R['kind']]>> =>
    ipcRenderer.invoke(DATA_REPORT_IPC, request),

  campaignRunReport: (request: CampaignRunReportIpcRequest): Promise<CampaignRunReportIpcResult> =>
    ipcRenderer.invoke(CAMPAIGN_RUN_REPORT_IPC, request),

  // Tab Kết quả chạy → bộ lọc Hành động / "Gộp hành động vào một dòng" (V539/V540); không ném lỗi.
  campaignResultActions: <R extends CampaignResultActionsIpcRequest>(request: R): Promise<CampaignResultActionsIpcResult<CampaignResultActionsIpcResponses[R['kind']]>> =>
    ipcRenderer.invoke(CAMPAIGN_RESULT_ACTIONS_IPC, request),

  // Danh sách người nhận quét bằng tài khoản Zalo khác (DAT04, V679): kiểm trước khi lưu; không ném lỗi.
  campaignUidAccountGuard: (request: UidAccountGuardIpcRequest): Promise<UidAccountGuardIpcResult> =>
    ipcRenderer.invoke(CAMPAIGN_UID_ACCOUNT_GUARD_IPC, request),
  // Người tài khoản gửi đã chặn trên Zalo (V729): báo trước ở form; chỉ đọc, không ném lỗi.
  campaignBlockedTargets: (request: BlockedTargetsIpcRequest): Promise<BlockedTargetsIpcResult> =>
    ipcRenderer.invoke(CAMPAIGN_BLOCKED_TARGETS_IPC, request),
  // Upload dữ liệu → "Lọc trùng dữ liệu" (V491/V493): công tắc và một lượt đối chiếu ≤ 2.000 SĐT; không ném lỗi.
  campaignInputDuplicates: <R extends CampaignInputDuplicatesIpcRequest>(request: R): Promise<CampaignInputDuplicatesIpcResult<CampaignInputDuplicatesIpcResponses[R['kind']]>> =>
    ipcRenderer.invoke(CAMPAIGN_INPUT_DUPLICATES_IPC, request),
  // Nhóm data → "Bỏ data đã có trong nhóm này / ở nhóm data khác" (V519/V522): công tắc và một lượt ≤ 2.000 định danh; không ném lỗi.
  dataGroupMemberMatches: <R extends DataGroupMemberMatchesIpcRequest>(request: R): Promise<DataGroupMemberMatchesIpcResult<DataGroupMemberMatchesIpcResponses[R['kind']]>> =>
    ipcRenderer.invoke(DATA_GROUP_MEMBER_MATCHES_IPC, request),
  // Thêm data → xem trước data đã có trong chiến dịch này (chỉ đọc); không ném lỗi.
  campaignAddDataPreview: (request: CampaignAddDataPreviewRequest): Promise<CampaignAddDataPreviewResponse> =>
    ipcRenderer.invoke(CAMPAIGN_ADD_DATA_PREVIEW_IPC, request),

  // Campaign result automations
  listAutomations: (query?: AutomationListQuery): Promise<AutomationListResult> =>
    ipcRenderer.invoke(IPC_EVENTS.AUTOMATION_LIST, query),

  getAutomation: (id: number): Promise<Automation> =>
    ipcRenderer.invoke(IPC_EVENTS.AUTOMATION_GET, id),

  getAutomationOptions: (): Promise<AutomationOptions> =>
    ipcRenderer.invoke(IPC_EVENTS.AUTOMATION_OPTIONS),

  createAutomation: (input: AutomationInput): Promise<Automation> =>
    ipcRenderer.invoke(IPC_EVENTS.AUTOMATION_CREATE, input),

  updateAutomation: (id: number, input: AutomationInput): Promise<Automation> =>
    ipcRenderer.invoke(IPC_EVENTS.AUTOMATION_UPDATE, id, input),

  setAutomationActive: (id: number, isActive: boolean): Promise<Automation> =>
    ipcRenderer.invoke(IPC_EVENTS.AUTOMATION_SET_ACTIVE, id, isActive),

  deleteAutomation: (id: number): Promise<void> =>
    ipcRenderer.invoke(IPC_EVENTS.AUTOMATION_DELETE, id),

  listAutomationDetails: (
    automationId: number,
    query?: AutomationExecutionListQuery
  ): Promise<AutomationExecutionListResult> =>
    ipcRenderer.invoke(IPC_EVENTS.AUTOMATION_DETAILS_LIST, automationId, query),

  listCampaignAutomationDetails: (
    query: CampaignAutomationExecutionListQuery
  ): Promise<CampaignAutomationExecutionListResult> =>
    ipcRenderer.invoke(IPC_EVENTS.AUTOMATION_CAMPAIGN_DETAILS_LIST, query),

  onAutomationUpdated: (callback: (event: AutomationUpdatedEvent) => void): (() => void) => {
    const handler = (_event: Electron.IpcRendererEvent, payload: AutomationUpdatedEvent) => callback(payload)
    ipcRenderer.on(IPC_EVENTS.AUTOMATION_UPDATED, handler)
    return () => ipcRenderer.removeListener(IPC_EVENTS.AUTOMATION_UPDATED, handler)
  },

  // Campaign Log (real-time)
  onCampaignLog: (callback: (log: CampaignLogEntry) => void): () => void =>
    onCampaignEvent(IPC_EVENTS.CAMPAIGN_LOG, callback, batch => {
      for (const log of batch.logs) callback(log)
    }),

  // Campaign Status (real-time)
  onCampaignStatusUpdated: (callback: (campaign: CampaignSummaryRefreshSignal) => void): () => void =>
    onCampaignEvent(IPC_EVENTS.CAMPAIGN_STATUS_UPDATED, callback, batch => {
      for (const signal of batch.statusSignals) callback(signal)
    }),

  onCampaignBrowserSelect: (
    callback: (payload: { accountId: number; campaignId?: number; context?: 'campaign' | 'contact-scan' }) => void
  ): (() => void) => {
    const handler = (
      _event: Electron.IpcRendererEvent,
      payload: { accountId: number; campaignId?: number; context?: 'campaign' | 'contact-scan' }
    ): void => callback(payload)
    ipcRenderer.on(IPC_EVENTS.CAMPAIGN_BROWSER_SELECT, handler)
    return () => ipcRenderer.removeListener(IPC_EVENTS.CAMPAIGN_BROWSER_SELECT, handler)
  },

  onCampaignBrowserPreview: (
    callback: (payload: BrowserPreview) => void
  ): (() => void) => {
    const handler = (
      _event: Electron.IpcRendererEvent,
      payload: BrowserPreview
    ): void => callback(payload)
    ipcRenderer.on(IPC_EVENTS.CAMPAIGN_BROWSER_PREVIEW, handler)
    return () => ipcRenderer.removeListener(IPC_EVENTS.CAMPAIGN_BROWSER_PREVIEW, handler)
  },

  // Account Actions
  checkFacebookLogin: (accountId: number): Promise<{ loggedIn: boolean; status: string; reason?: string }> =>
    ipcRenderer.invoke(IPC_EVENTS.ACCOUNT_CHECK_FB_LOGIN, accountId),

  checkZaloWebLogin: (accountId: number): Promise<{ loggedIn: boolean; status: string; reason?: string }> =>
    ipcRenderer.invoke(IPC_EVENTS.ACCOUNT_CHECK_ZALO_WEB_LOGIN, accountId),

  /** Tài khoản Website đăng tin BĐS: kiểm ngay còn đăng nhập trang không (cửa sổ ẩn, chỉ đọc). */
  checkWebsiteLogin: (accountId: number): Promise<{ result: 'logged_in' | 'logged_out' | 'challenge' | 'unknown'; site: string | null }> =>
    ipcRenderer.invoke(IPC_EVENTS.ACCOUNT_CHECK_WEBSITE_LOGIN, accountId),

  logoutZaloWeb: (accountId: number): Promise<{ success: boolean; reason?: string }> =>
    ipcRenderer.invoke(IPC_EVENTS.ACCOUNT_LOGOUT_ZALO_WEB, accountId),

  reloadAccountPage: (accountId: number, flatformType: string): Promise<{ success: boolean; reason?: string }> =>
    ipcRenderer.invoke(IPC_EVENTS.ACCOUNT_RELOAD_PAGE, accountId, flatformType),

  setCampaignRunPriority: (input: CampaignPriorityRequest): Promise<CampaignPriorityResult> =>
    ipcRenderer.invoke(CAMPAIGN_SET_RUN_PRIORITY_IPC, input),

  getAccountCampaignLoad: (input: AccountCampaignLoadRequest): Promise<AccountCampaignLoadResult> =>
    ipcRenderer.invoke(ACCOUNT_CAMPAIGN_LOAD_IPC, input),

  getAccountActionOverview: (accountId: number, actionCodes?: string[]): Promise<AccountActionOverview[]> =>
    ipcRenderer.invoke(IPC_EVENTS.ACCOUNT_ACTION_OVERVIEW, accountId, actionCodes),

  /** Tab "Hành động" của chi tiết chiến dịch: chỉ đọc, không tạo/reset trạng thái hành động. */
  getCampaignAccountActions: (campaignId: number): Promise<CampaignAccountActionsResult> =>
    ipcRenderer.invoke(CAMPAIGN_ACCOUNT_ACTIONS_IPC, campaignId),

  /** Cột "Giới hạn lượt" của danh sách chiến dịch (V502): chỉ đọc, <= 101 chiến dịch mỗi lượt. */
  getCampaignLimitProgress: (campaignIds: number[]): Promise<CampaignLimitProgressResult> =>
    ipcRenderer.invoke(CAMPAIGN_LIMIT_PROGRESS_IPC, campaignIds),

  getCampaignActionUsage: (accountId: number, actionCodes: string[]): Promise<CampaignActionUsage[]> =>
    ipcRenderer.invoke(IPC_EVENTS.ACCOUNT_CAMPAIGN_ACTION_USAGE, accountId, actionCodes),

  getCampaignAccountActionSnapshot: (scopes: CampaignAccountActionScope[]): Promise<CampaignAccountActionSnapshot> =>
    ipcRenderer.invoke(IPC_EVENTS.ACCOUNT_CAMPAIGN_ACTION_SNAPSHOT, scopes),

  setCampaignZaloTagAutoAdd: (campaignId: number, enabled: boolean) =>
    ipcRenderer.invoke('campaign:zalo-tag-auto-add:set', campaignId, enabled),

  enableAccountActionNow: (accountId: number, actionCode: string) =>
    ipcRenderer.invoke(IPC_EVENTS.ACCOUNT_ACTION_ENABLE_NOW, accountId, actionCode),

  resetSmsAccountMobileDevice: (accountId: number): Promise<AutoAccount> =>
    ipcRenderer.invoke(IPC_EVENTS.ACCOUNT_SMS_RESET_MOBILE_DEVICE, accountId),

  startZaloLoginQr: (accountId: number): Promise<ZaloLoginQrStartResult> =>
    ipcRenderer.invoke(IPC_EVENTS.ZALO_LOGIN_QR_START, accountId),

  cancelZaloLoginQr: (accountId: number): Promise<{ success: boolean; accountId: number; reason?: string }> =>
    ipcRenderer.invoke(IPC_EVENTS.ZALO_LOGIN_QR_CANCEL, accountId),

  checkZaloSession: (accountId: number): Promise<ZaloSessionCheckResult> =>
    ipcRenderer.invoke(IPC_EVENTS.ZALO_CHECK_SESSION, accountId),

  logoutZalo: (accountId: number): Promise<ZaloSessionCheckResult> =>
    ipcRenderer.invoke(IPC_EVENTS.ZALO_LOGOUT, accountId),

  listZaloLabels: (accountId: number): Promise<ZaloLabelOption[]> =>
    ipcRenderer.invoke(IPC_EVENTS.ZALO_LIST_LABELS, accountId),

  syncZaloLabels: (accountId: number): Promise<ZaloLabelOption[]> =>
    ipcRenderer.invoke(IPC_EVENTS.ZALO_SYNC_LABELS, accountId),

  getEmailConfig: (accountId: number): Promise<EmailAccountConfig | null> =>
    ipcRenderer.invoke(IPC_EVENTS.EMAIL_GET_CONFIG, accountId),

  verifyEmailConfig: (config: EmailAccountConfig): Promise<{ ok: boolean; error?: string }> =>
    ipcRenderer.invoke(IPC_EVENTS.EMAIL_VERIFY, config),

  saveEmailConfig: (accountId: number, config: EmailAccountConfig): Promise<{ success: boolean; verified: boolean; error?: string; account: AutoAccount }> =>
    ipcRenderer.invoke(IPC_EVENTS.EMAIL_SAVE_CONFIG, accountId, config),

  logoutEmail: (accountId: number): Promise<{ success: boolean; account: AutoAccount }> =>
    ipcRenderer.invoke(IPC_EVENTS.EMAIL_LOGOUT, accountId),

  onZaloLoginQrEvent: (callback: (event: ZaloLoginQrEvent) => void): () => void => {
    const handler = (_: unknown, event: ZaloLoginQrEvent) => callback(event)
    ipcRenderer.on(IPC_EVENTS.ZALO_LOGIN_QR_EVENT, handler)
    return () => ipcRenderer.removeListener(IPC_EVENTS.ZALO_LOGIN_QR_EVENT, handler)
  },

  getZaloServerOperationState: (): Promise<ZaloServerOperationStateSnapshot> =>
    ipcRenderer.invoke(IPC_EVENTS.ZALO_SERVER_OPERATION_STATE_GET),

  onZaloServerOperationStateUpdated: (
    callback: (snapshot: ZaloServerOperationStateSnapshot) => void
  ): (() => void) => {
    const handler = (_event: Electron.IpcRendererEvent, snapshot: ZaloServerOperationStateSnapshot) => callback(snapshot)
    ipcRenderer.on(IPC_EVENTS.ZALO_SERVER_OPERATION_STATE_UPDATED, handler)
    return () => ipcRenderer.removeListener(IPC_EVENTS.ZALO_SERVER_OPERATION_STATE_UPDATED, handler)
  },

  onAccountStatusUpdated: (callback: () => void): () => void => {
    const handler = () => callback()
    ipcRenderer.on(IPC_EVENTS.ACCOUNT_STATUS_UPDATED, handler)
    return () => ipcRenderer.removeListener(IPC_EVENTS.ACCOUNT_STATUS_UPDATED, handler)
  },

  // Contacts (Load data)
  loadFriends: (accountId: number): Promise<ContactLoadResult> =>
    ipcRenderer.invoke(IPC_EVENTS.CONTACTS_LOAD_FRIENDS, accountId),

  loadGroups: (accountId: number): Promise<ContactLoadResult> =>
    ipcRenderer.invoke(IPC_EVENTS.CONTACTS_LOAD_GROUPS, accountId),

  loadPages: (accountId: number): Promise<ContactLoadResult> =>
    ipcRenderer.invoke(IPC_EVENTS.CONTACTS_LOAD_PAGES, accountId),

  loadPostCommenters: (accountId: number, postUrl: string, maxCommenters: number): Promise<ContactLoadResult> =>
    ipcRenderer.invoke(IPC_EVENTS.CONTACTS_LOAD_POST_COMMENTERS, accountId, postUrl, maxCommenters),

  loadPostLikes: (accountId: number, postUrl: string, maxLikes: number): Promise<ContactLoadResult> =>
    ipcRenderer.invoke(IPC_EVENTS.CONTACTS_LOAD_POST_LIKES, accountId, postUrl, maxLikes),

  loadProfileFriends: (accountId: number, profileUrl: string, maxFriends: number): Promise<ContactLoadResult> =>
    ipcRenderer.invoke(IPC_EVENTS.CONTACTS_LOAD_PROFILE_FRIENDS, accountId, profileUrl, maxFriends),

  loadGroupMembers: (accountId: number, groupUrl: string, maxGroupMembers: number): Promise<ContactLoadResult> =>
    ipcRenderer.invoke(IPC_EVENTS.CONTACTS_LOAD_GROUP_MEMBERS, accountId, groupUrl, maxGroupMembers),

  loadPageInboxCustomers: (accountId: number, pageUid: string, pageName?: string, options?: PageInboxScanOptions): Promise<ContactLoadResult> =>
    ipcRenderer.invoke(IPC_EVENTS.CONTACTS_LOAD_PAGE_INBOX_CUSTOMERS, accountId, pageUid, pageName, options),

  getPageInboxScanInfo: (accountId: number, pageUid: string): Promise<PageInboxScanInfo> =>
    ipcRenderer.invoke(IPC_EVENTS.CONTACTS_GET_PAGE_INBOX_SCAN_INFO, accountId, pageUid),

  loadZaloGroupMembers: (accountId: number, request: ZaloGroupMemberScanRequest): Promise<ContactLoadResult> =>
    ipcRenderer.invoke(IPC_EVENTS.CONTACTS_LOAD_ZALO_GROUP_MEMBERS, accountId, request),

  cancelContactLoad: (accountId: number): Promise<{ success: boolean }> =>
    ipcRenderer.invoke(IPC_EVENTS.CONTACTS_CANCEL_LOAD, accountId),

  listContacts: (accountId: number, contactType?: ContactType): Promise<AutoAccountContact[]> =>
    ipcRenderer.invoke(IPC_EVENTS.CONTACTS_LIST, accountId, contactType),

  listContactDatasets: (query: ContactDatasetListQuery): Promise<AutoAccountContactDataset[]> =>
    ipcRenderer.invoke(IPC_EVENTS.CONTACT_DATASETS_LIST, query),

  saveUploadDataset: (request: SaveUploadDatasetRequest): Promise<SaveUploadDatasetResult> =>
    ipcRenderer.invoke(IPC_EVENTS.CONTACT_DATASETS_SAVE_UPLOAD, request),

  readDataColumnFilters: (request: DataColumnReadRequest): Promise<DataColumnReadResult> =>
    ipcRenderer.invoke(IPC_EVENTS.DATA_COLUMN_FILTER_READ, request),
  exportDataColumnFilters: (request: DataColumnReadRequest, idsOnly = false): Promise<DataColumnReadResult> =>
    ipcRenderer.invoke(IPC_EVENTS.DATA_COLUMN_FILTER_EXPORT, request, idsOnly),
  cancelDataColumnFilters: (formId: string, requestId?: string): Promise<boolean> =>
    ipcRenderer.invoke(IPC_EVENTS.DATA_COLUMN_FILTER_CANCEL, formId, requestId),

  listContactsPage: (accountId: number, query?: AccountContactListQuery): Promise<ContactListResult> =>
    ipcRenderer.invoke(IPC_EVENTS.CONTACTS_LIST_PAGED, accountId, query),

  listPageInboxContacts: (accountId: number, query?: PageInboxContactListQuery): Promise<ContactListResult> =>
    ipcRenderer.invoke(IPC_EVENTS.CONTACTS_LIST_PAGE_INBOX, accountId, query),

  listZaloGroupMemberContacts: (accountId: number, query?: ZaloGroupMemberContactListQuery): Promise<ContactListResult> =>
    ipcRenderer.invoke(IPC_EVENTS.CONTACTS_LIST_ZALO_GROUP_MEMBERS, accountId, query),

  listZaloRemarketingCustomers: (accountId: number, query?: ZaloRemarketingCustomerListQuery): Promise<ContactListResult> =>
    ipcRenderer.invoke(IPC_EVENTS.CONTACTS_LIST_ZALO_REMARKETING_CUSTOMERS, accountId, query),

  exportPageInboxContacts: (accountId: number, query?: PageInboxContactListQuery): Promise<AutoAccountContact[]> =>
    ipcRenderer.invoke(IPC_EVENTS.CONTACTS_EXPORT_PAGE_INBOX, accountId, query),

  exportContactsPage: (accountId: number, query?: AccountContactListQuery): Promise<AutoAccountContact[]> =>
    ipcRenderer.invoke(IPC_EVENTS.CONTACTS_EXPORT_PAGED, accountId, query),

  exportZaloGroupMemberContacts: (accountId: number, query?: ZaloGroupMemberContactListQuery): Promise<AutoAccountContact[]> =>
    ipcRenderer.invoke(IPC_EVENTS.CONTACTS_EXPORT_ZALO_GROUP_MEMBERS, accountId, query),

  exportZaloRemarketingCustomers: (accountId: number, query?: ZaloRemarketingCustomerListQuery): Promise<AutoAccountContact[]> =>
    ipcRenderer.invoke(IPC_EVENTS.CONTACTS_EXPORT_ZALO_REMARKETING_CUSTOMERS, accountId, query),

  deleteContacts: (accountId: number, contactType: ContactType): Promise<void> =>
    ipcRenderer.invoke(IPC_EVENTS.CONTACTS_DELETE, accountId, contactType),

  listContactGroups: (accountId: number, contactType?: ContactType): Promise<AutoAccountContactGroup[]> =>
    ipcRenderer.invoke(IPC_EVENTS.CONTACT_GROUPS_LIST, accountId, contactType),

  createContactGroup: (accountId: number, contactType: ContactType, name: string): Promise<AutoAccountContactGroup> =>
    ipcRenderer.invoke(IPC_EVENTS.CONTACT_GROUPS_CREATE, accountId, contactType, name),

  updateContactGroup: (groupId: number, name: string): Promise<AutoAccountContactGroup> =>
    ipcRenderer.invoke(IPC_EVENTS.CONTACT_GROUPS_UPDATE, groupId, name),

  deleteContactGroup: (groupId: number): Promise<void> =>
    ipcRenderer.invoke(IPC_EVENTS.CONTACT_GROUPS_DELETE, groupId),

  listContactGroupContacts: (groupId: number, accountId: number, contactType?: ContactType): Promise<AutoAccountContact[]> =>
    ipcRenderer.invoke(IPC_EVENTS.CONTACT_GROUPS_LIST_CONTACTS, groupId, accountId, contactType),

  listAkaBizContactTags: (): Promise<AkaBizContactTag[]> =>
    ipcRenderer.invoke(IPC_EVENTS.AKABIZ_CONTACT_TAGS_LIST),

  createAkaBizContactTag: (name: string): Promise<AkaBizContactTag> =>
    ipcRenderer.invoke(IPC_EVENTS.AKABIZ_CONTACT_TAGS_CREATE, name),

  updateAkaBizContactTag: (tagId: number, name: string): Promise<AkaBizContactTag> =>
    ipcRenderer.invoke(IPC_EVENTS.AKABIZ_CONTACT_TAGS_UPDATE, tagId, name),

  deleteAkaBizContactTag: (tagId: number): Promise<void> =>
    ipcRenderer.invoke(IPC_EVENTS.AKABIZ_CONTACT_TAGS_DELETE, tagId),

  addContactsToGroup: (groupId: number, contactIds: number[]): Promise<ContactGroupMutationResult> =>
    ipcRenderer.invoke(IPC_EVENTS.CONTACT_GROUPS_ADD_CONTACTS, groupId, contactIds),

  removeContactsFromGroup: (groupId: number, contactIds: number[]): Promise<ContactGroupMutationResult> =>
    ipcRenderer.invoke(IPC_EVENTS.CONTACT_GROUPS_REMOVE_CONTACTS, groupId, contactIds),

  listDataGroups: (query?: DataGroupListQuery): Promise<DataGroupListResult> =>
    ipcRenderer.invoke(IPC_EVENTS.DATA_GROUPS_LIST, query),

  listDataTypeCategoryItems: (): Promise<DataTypeCategoryItem[]> =>
    ipcRenderer.invoke(IPC_EVENTS.DATA_TYPE_CATEGORIES_LIST),

  createDataGroup: (request: CreateDataGroupRequest): Promise<DataGroup> =>
    ipcRenderer.invoke(IPC_EVENTS.DATA_GROUPS_CREATE, request),

  getDataGroupAccountOptions: (query: DataGroupAccountOptionsQuery): Promise<DataGroupAccountOption[]> =>
    ipcRenderer.invoke(IPC_EVENTS.DATA_GROUPS_ACCOUNT_OPTIONS, query),

  updateDataGroup: (request: UpdateDataGroupRequest): Promise<DataGroup> =>
    ipcRenderer.invoke(IPC_EVENTS.DATA_GROUPS_UPDATE, request),

  deleteDataGroup: (
    groupId: number,
    requestId: string,
    detachAutomations?: boolean
  ): Promise<DataGroupMutationResult> =>
    ipcRenderer.invoke(IPC_EVENTS.DATA_GROUPS_DELETE, groupId, requestId, detachAutomations),

  duplicateDataGroup: (groupId: number, name: string | null, requestId: string): Promise<DataGroup> =>
    ipcRenderer.invoke(IPC_EVENTS.DATA_GROUPS_DUPLICATE, groupId, name, requestId),

  listDataGroupMembers: (query: DataGroupMemberListQuery): Promise<DataGroupMemberListResult> =>
    ipcRenderer.invoke(IPC_EVENTS.DATA_GROUPS_LIST_MEMBERS, query),

  listDataGroupMemberIds: (query: DataGroupMemberListQuery): Promise<DataGroupMemberIdListResult> =>
    ipcRenderer.invoke(IPC_EVENTS.DATA_GROUPS_LIST_MEMBER_IDS, query),

  listDataGroupDatasets: (groupId: number): Promise<DataGroupDataset[]> =>
    ipcRenderer.invoke(IPC_EVENTS.DATA_GROUPS_LIST_DATASETS, groupId),

  getDataGroupLatestIngestStats: (groupId: number): Promise<DataGroupLatestIngestStats> =>
    ipcRenderer.invoke(IPC_EVENTS.DATA_GROUPS_GET_LATEST_INGEST_STATS, groupId),

  getDataGroupPanel: (groupId: number): Promise<DataGroupPanelData> =>
    ipcRenderer.invoke(IPC_EVENTS.DATA_GROUPS_GET_PANEL, groupId),

  updateDataGroupNote: (groupId: number, note: string | null): Promise<DataGroupNoteUpdateResult> =>
    ipcRenderer.invoke(IPC_EVENTS.DATA_GROUPS_UPDATE_NOTE, groupId, note),

  getDataGroupDynamicFilter: (groupId: number): Promise<DataGroupDynamicFilterConfig> =>
    ipcRenderer.invoke(IPC_EVENTS.DATA_GROUPS_GET_DYNAMIC_FILTER, groupId),

  saveDataGroupDynamicFilter: (request: SaveDataGroupDynamicFilterRequest): Promise<DataGroupDynamicFilterConfig> =>
    ipcRenderer.invoke(IPC_EVENTS.DATA_GROUPS_SAVE_DYNAMIC_FILTER, request),

  exportDataGroupMembers: (query: DataGroupMemberListQuery): Promise<DataGroupMember[]> =>
    ipcRenderer.invoke(IPC_EVENTS.DATA_GROUPS_EXPORT_MEMBERS, query),

  ingestDataGroup: (request: DataGroupIngestRequest): Promise<DataGroupIngestResult> =>
    ipcRenderer.invoke(IPC_EVENTS.DATA_GROUPS_INGEST, request),

  removeDataGroupMembers: (request: DataGroupMemberMutationRequest): Promise<DataGroupMutationResult> =>
    ipcRenderer.invoke(IPC_EVENTS.DATA_GROUPS_REMOVE_MEMBERS, request),

  moveDataGroupMembers: (request: MoveDataGroupMembersRequest): Promise<DataGroupMutationResult> =>
    ipcRenderer.invoke(IPC_EVENTS.DATA_GROUPS_MOVE_MEMBERS, request),

  bindCampaignDataGroupSource: (request: BindCampaignDataGroupSourceRequest): Promise<CampaignDataGroupSource> =>
    ipcRenderer.invoke(IPC_EVENTS.CAMPAIGN_DATA_GROUP_SOURCE_BIND, request),

  previewDataGroupCampaignTargets: (
    request: DataGroupCampaignTargetPreviewRequest
  ): Promise<DataGroupCampaignTargetPreview[]> =>
    ipcRenderer.invoke(IPC_EVENTS.CAMPAIGN_DATA_GROUP_TARGETS_PREVIEW, request),

  snapshotDataGroupToCampaign: (
    request: SnapshotDataGroupToCampaignRequest
  ): Promise<SnapshotDataGroupToCampaignResult> =>
    ipcRenderer.invoke(IPC_EVENTS.CAMPAIGN_DATA_GROUP_SNAPSHOT_ADD, request),

  preflightCampaignDataGroupChange: (
    campaignId: number,
    groupId: number
  ): Promise<CampaignDataGroupChangePreflight> =>
    ipcRenderer.invoke(IPC_EVENTS.CAMPAIGN_DATA_GROUP_SOURCE_PREFLIGHT_CHANGE, campaignId, groupId),

  createCampaignCreationBundle: (request: CreateCampaignBundleRequest): Promise<CampaignCreationBundle> =>
    ipcRenderer.invoke(IPC_EVENTS.CAMPAIGN_CREATION_BUNDLE_CREATE, request),

  getCampaignDataGroupSource: (campaignId: number): Promise<CampaignDataGroupSource | null> =>
    ipcRenderer.invoke(IPC_EVENTS.CAMPAIGN_DATA_GROUP_SOURCE_GET, campaignId),

  stopCampaignDataGroupSource: (
    campaignId: number,
    requestId: string,
    reason?: string
  ): Promise<CampaignDataGroupSource> =>
    ipcRenderer.invoke(IPC_EVENTS.CAMPAIGN_DATA_GROUP_SOURCE_STOP, campaignId, requestId, reason),

  reactivateCampaignDataGroupSource: (
    campaignId: number,
    requestId: string
  ): Promise<CampaignDataGroupSource> =>
    ipcRenderer.invoke(IPC_EVENTS.CAMPAIGN_DATA_GROUP_SOURCE_REACTIVATE, campaignId, requestId),

  /** V723: null khi DB chưa có hàm đồng bộ (chạy như trước). */
  setCampaignDataGroupSync: (request: SetCampaignDataGroupSyncRequest): Promise<CampaignDataGroupSource | null> =>
    ipcRenderer.invoke(IPC_EVENTS.CAMPAIGN_DATA_GROUP_SOURCE_SET_SYNC, request),

  listZaloFriendBlocklists: (accountId: number): Promise<AutoAccountContactGroup[]> =>
    ipcRenderer.invoke(IPC_EVENTS.ZALO_FRIEND_BLOCKLISTS_LIST, accountId),

  createZaloFriendBlocklist: (accountId: number, name: string): Promise<AutoAccountContactGroup> =>
    ipcRenderer.invoke(IPC_EVENTS.ZALO_FRIEND_BLOCKLISTS_CREATE, accountId, name),

  updateZaloFriendBlocklist: (groupId: number, name: string): Promise<AutoAccountContactGroup> =>
    ipcRenderer.invoke(IPC_EVENTS.ZALO_FRIEND_BLOCKLISTS_UPDATE, groupId, name),

  deleteZaloFriendBlocklist: (groupId: number): Promise<void> =>
    ipcRenderer.invoke(IPC_EVENTS.ZALO_FRIEND_BLOCKLISTS_DELETE, groupId),

  listZaloFriendBlocklistPage: (accountId: number, query: ZaloFriendBlocklistPageQuery): Promise<ZaloFriendBlocklistPage> =>
    ipcRenderer.invoke(IPC_EVENTS.ZALO_FRIEND_BLOCKLISTS_LIST_PAGE, accountId, query),

  listZaloFriendBlocklistFriends: (groupId: number): Promise<AutoAccountContact[]> =>
    ipcRenderer.invoke(IPC_EVENTS.ZALO_FRIEND_BLOCKLISTS_LIST_FRIENDS, groupId),

  addFriendsToZaloFriendBlocklist: (groupId: number, contactIds: number[]): Promise<ZaloFriendBlocklistMutationResult> =>
    ipcRenderer.invoke(IPC_EVENTS.ZALO_FRIEND_BLOCKLISTS_ADD_FRIENDS, groupId, contactIds),

  removeFriendsFromZaloFriendBlocklist: (groupId: number, contactIds: number[]): Promise<ZaloFriendBlocklistMutationResult> =>
    ipcRenderer.invoke(IPC_EVENTS.ZALO_FRIEND_BLOCKLISTS_REMOVE_FRIENDS, groupId, contactIds),

  onContactsProgress: (callback: (data: ContactLoadProgress) => void): () => void => {
    const handler = (_event: Electron.IpcRendererEvent, data: ContactLoadProgress) => callback(data)
    ipcRenderer.on(IPC_EVENTS.CONTACTS_PROGRESS, handler)
    return () => ipcRenderer.removeListener(IPC_EVENTS.CONTACTS_PROGRESS, handler)
  },

  onContactsCompleted: (callback: (data: ContactLoadCompleted) => void): () => void => {
    const handler = (_event: Electron.IpcRendererEvent, data: ContactLoadCompleted) => callback(data)
    ipcRenderer.on(IPC_EVENTS.CONTACTS_COMPLETED, handler)
    return () => ipcRenderer.removeListener(IPC_EVENTS.CONTACTS_COMPLETED, handler)
  },

  // Resolve absolute disk path for a File object selected via <input type="file">.
  // Electron 32+ removed File.path; webUtils.getPathForFile is the replacement.
  getPathForFile: (file: File): string => webUtils.getPathForFile(file),

  fileExists: (filePath: string): boolean => {
    try {
      return existsSync(filePath)
    } catch {
      return false
    }
  },

  readBlockScreenshotDataUrl: (filePath: string): Promise<{ filePath: string; dataUrl: string; sizeBytes: number }> =>
    ipcRenderer.invoke(IPC_EVENTS.APP_READ_BLOCK_SCREENSHOT, filePath),

  readCampaignPreviewFileDataUrl: (filePath: string): Promise<{ filePath: string; dataUrl: string; sizeBytes: number; mimeType: string }> =>
    ipcRenderer.invoke(IPC_EVENTS.APP_READ_CAMPAIGN_PREVIEW_FILE, filePath),

  // Auto-update
  getAppVersion: (): Promise<string> =>
    ipcRenderer.invoke(IPC_EVENTS.APP_GET_VERSION),

  checkForUpdate: (isStartupCheck = false): Promise<{
    hasUpdate: boolean
    promptOnStartup: boolean
    localVersion: string
    remoteVersion: string
    error?: string
  }> => ipcRenderer.invoke(IPC_EVENTS.UPDATE_CHECK, isStartupCheck),

  startupUpdateContinue: (): Promise<void> =>
    ipcRenderer.invoke(UPDATE_STARTUP_CONTINUE_IPC),

  downloadAndInstallUpdate: (): Promise<{ success: boolean; error?: string }> =>
    ipcRenderer.invoke(IPC_EVENTS.UPDATE_DOWNLOAD_INSTALL),

  onUpdateProgress: (
    callback: (p: {
      phase: 'downloading' | 'installing' | 'done' | 'error'
      percent?: number
      transferred?: number
      total?: number
      message?: string
    }) => void
  ): () => void => {
    const handler = (_event: Electron.IpcRendererEvent, p: {
      phase: 'downloading' | 'installing' | 'done' | 'error'
      percent?: number
      transferred?: number
      total?: number
      message?: string
    }): void => callback(p)
    ipcRenderer.on(IPC_EVENTS.UPDATE_PROGRESS, handler)
    return () => ipcRenderer.removeListener(IPC_EVENTS.UPDATE_PROGRESS, handler)
  },

  // ============================================================
  // v2: Workflow / Block / Element library
  // ============================================================
  v2: {
    // Block CRUD
    listBlocks: (): Promise<BlockDef[]> => ipcRenderer.invoke(IPC_EVENTS_V2.BLOCK_LIST),
    getBlock: (id: number): Promise<BlockDef | null> => ipcRenderer.invoke(IPC_EVENTS_V2.BLOCK_GET, id),
    saveBlock: (payload: Partial<BlockDef> & { name: string; category: BlockDef['category']; kind: BlockDef['kind'] }): Promise<BlockDef> =>
      ipcRenderer.invoke(IPC_EVENTS_V2.BLOCK_SAVE, payload),
    deleteBlock: (id: number): Promise<{ success: boolean }> =>
      ipcRenderer.invoke(IPC_EVENTS_V2.BLOCK_DELETE, id),

    // Workflow CRUD
    listWorkflows: (): Promise<WorkflowDef[]> => ipcRenderer.invoke(IPC_EVENTS_V2.WORKFLOW_LIST),
    getWorkflow: (id: number): Promise<WorkflowDef | null> => ipcRenderer.invoke(IPC_EVENTS_V2.WORKFLOW_GET, id),
    saveWorkflow: (payload: Partial<WorkflowDef> & { name: string }): Promise<WorkflowDef> =>
      ipcRenderer.invoke(IPC_EVENTS_V2.WORKFLOW_SAVE, payload),
    deleteWorkflow: (id: number): Promise<{ success: boolean }> =>
      ipcRenderer.invoke(IPC_EVENTS_V2.WORKFLOW_DELETE, id),

    // Element CRUD
    listElements: (): Promise<ElementDef[]> => ipcRenderer.invoke(IPC_EVENTS_V2.ELEMENT_LIST),
    getElement: (id: number): Promise<ElementDef | null> => ipcRenderer.invoke(IPC_EVENTS_V2.ELEMENT_GET, id),
    saveElement: (payload: Partial<ElementDef> & { name: string; xpath: string }): Promise<ElementDef> =>
      ipcRenderer.invoke(IPC_EVENTS_V2.ELEMENT_SAVE, payload),
    deleteElement: (id: number): Promise<{ success: boolean }> =>
      ipcRenderer.invoke(IPC_EVENTS_V2.ELEMENT_DELETE, id),

    // Test runs
    testRunWorkflow: (args: {
      runKey: string
      workflowId?: number
      workflow?: WorkflowDef
      accountId: number
      variables: Record<string, unknown>
    }): Promise<{ runId?: number; status: string; output: Record<string, unknown>; error?: string; steps: RunStepV2[] }> =>
      ipcRenderer.invoke(IPC_EVENTS_V2.WORKFLOW_TEST_RUN, args),

    testRunBlock: (args: {
      runKey: string
      blockId?: number
      code?: string
      blockName?: string
      config: Record<string, unknown>
      accountId: number
      variables: Record<string, unknown>
    }): Promise<BlockResult> =>
      ipcRenderer.invoke(IPC_EVENTS_V2.BLOCK_TEST_RUN, args),

    stopRun: (runKey: string): Promise<{ success: boolean; reason?: string }> =>
      ipcRenderer.invoke(IPC_EVENTS_V2.RUN_STOP, runKey),

    // Run history
    listRunsByWorkflow: (workflowId: number) => ipcRenderer.invoke('v2:run:list-by-workflow', workflowId),
    listRunSteps: (runId: number): Promise<RunStepV2[]> => ipcRenderer.invoke('v2:run:list-steps', runId),

    // Realtime listeners
    onRunProgress: (callback: (payload: { runKey: string; step: RunStepV2 }) => void): (() => void) => {
      const handler = (_e: Electron.IpcRendererEvent, payload: { runKey: string; step: RunStepV2 }): void => callback(payload)
      ipcRenderer.on(IPC_EVENTS_V2.RUN_PROGRESS, handler)
      return () => ipcRenderer.removeListener(IPC_EVENTS_V2.RUN_PROGRESS, handler)
    },
    onRunLog: (callback: (payload: { runKey: string; nodeId: string; line: string }) => void): (() => void) => {
      const handler = (_e: Electron.IpcRendererEvent, payload: { runKey: string; nodeId: string; line: string }): void => callback(payload)
      ipcRenderer.on(IPC_EVENTS_V2.RUN_LOG, handler)
      return () => ipcRenderer.removeListener(IPC_EVENTS_V2.RUN_LOG, handler)
    }
  }
}

contextBridge.exposeInMainWorld('electronAPI', electronAPI)
