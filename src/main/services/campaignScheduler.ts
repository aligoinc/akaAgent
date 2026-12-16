import type { DesktopRuntimeSnapshotSource } from './desktopRuntimeSnapshot'
import {
  isNativeGroupPostShare, isGroupPostAnonymous, validateGroupPostShareLinks, GROUP_POST_SHARE_WORKFLOW_VERSION
} from '../../shared/facebookGroupPostShare'
import * as randomRuns from '../data/repositories/facebookRandomRunRepository'
import { chooseRandomRound, isAiRandomConfig, randomRemaining, type FacebookRandomTurn } from '../../shared/facebookRandomRun'
import { cancelFacebookRandomAi, ensureFacebookRandomAiPlan } from './facebookRandomAiService'
import { getPendingCampaignsForRandomAi } from '../data/repositories/campaignRepository'
import { actionResultSignature, parseActionResultOutput } from '../../shared/actionResultSession'
import { resolveLegacyPagePostWorkflow } from '../../shared/facebookPagePost'
import { beginActionResultRun, beginActionResultUnit, endActionResultRun, withActionResultRunContext, managedTargetEffects, managesActionResult, finishActionResultUnit, ActionResultBoundary } from './actionResultRuntime'
import { ResultContractError } from '../../shared/actionStatusPolicy'
import { takeCampaignContentIndex } from '../data/repositories/campaignContentRepository'
import type { CampaignContentVariant, PreparedCampaignContent } from '../../shared/campaignContentPreparation'
import { plainTextToFormattedContent } from '../../shared/formattedContent'
import type { CampaignContentPreparationOptions } from '../v2/runtime/blockHelpers'
import { prepareCampaignContent } from '../../shared/campaignContentPreparation'
import { fillCampaignNameTokens, renderCampaignTemplateText, type CampaignNameSource } from '../../shared/campaignContentTemplate'
import { splitPersonName } from '../../shared/personName'
import { CAMPAIGN_MEDIA_TIMEOUT_CODE } from './campaignMediaExecution'
import { stageCampaignEngagementSource, beginCampaignEngagementSend, abandonCampaignEngagementSend, type EngagementSendContext } from './zaloCampaignEngagement'
import { browserRunLimitWaitNote } from '../../shared/browserRunLimits'
import { inspectPendingCampaign } from './campaignPendingReasonService'
import type { CampaignPendingReasonResult } from '../../shared/campaignPendingReason'
import { makeEngagementSource } from '../../shared/zaloCampaignEngagement'
import { beginZaloMessageStatusSend, type ZaloMessageStatusSend } from './zaloMessageStatusSync'
import { CampaignLabelContext, evaluateSendExclusionWithRemote, hasSendExclusionPrecheck, SEND_EXCLUSION_CLIENT_VERSION, type SendExclusionRemoteFacts, hasSendExclusions, zaloProfileFacts, readFriendship, ruleDefinition, supportsSendExclusion, validateExclusionGroup, type ExclusionFacts, type SendExclusionSnapshot } from '../../shared/campaignSendExclusion'
import { callSendExclusionRuntime } from '../data/repositories/campaignSendExclusionRepository'
import { readZaloApiFriendStatus, resolveZaloAccountTagSettings, isZaloLabelSkipResult } from '../../shared/zaloAuxiliaryActions'
import { recordAccountLog, recordAccountState, recordCampaignState, clearAccountCampaignLogContext } from './accountLogService'
import { accountOperationRegistry } from './accountOperationRegistry'
import {
  FacebookCampaignPageIdentity, PAGE_IDENTITY_NODE_PREFIX, PAGE_IDENTITY_RESTORE_BUDGET_MS, PAGE_IDENTITY_RESTORE_SHUTDOWN_BUDGET_MS,
  type PageIdentityRestoreOptions
} from './facebookCampaignPageIdentity'
import { validateCampaignPageIdentity } from '../data/repositories/facebookPageIdentityRepository'
import { getWorkflow, getWorkflowByName } from '../data/repositories/workflowV2Repository'
import { WebEnrichmentService } from './webEnrichmentService'
import { attachWebEnrichmentPreview } from './webEnrichmentPreview'
import { FACEBOOK_REST_BROWSE_WORKFLOW, facebookRestBrowseSettings, facebookRestBrowseTarget, supportsFacebookRestBrowse, validateFacebookRestBrowse } from '../../shared/facebookRestBrowse'
import { runFacebookRestBrowse } from './facebookRestBrowse'
import { appendStopMessagesFooter, replaceStopMessagesLink, type StopMessagesRenderState } from '../../shared/zaloMessageOptOut'
import { buildMessageOptOutSource } from '../../shared/messageOptOutSource'
import { resolveAccountActionLimitConfig } from '../../shared/accountActionLimits'
import { BrowserWindow } from 'electron'
import { createHash, randomUUID } from 'crypto'
import { existsSync, readFileSync, unlinkSync, writeFileSync } from 'fs'
import { extname, join } from 'path'
import { tmpdir } from 'os'
import { SupabaseService } from './supabase'
import type { DisableAccountActionContext } from '../data/repositories/accountActionRepository'
import { CampaignFailureCleanup, CampaignFailureCleanupPayload } from './campaignFailureCleanup'
import { WebviewRegistry } from '../playwright/webviewController'
import { AccountActionLimitStatus, ActionLimitConfig, AkaBizIntegrationInfo, AutoAccount, AutoErrorPolicy, IPC_EVENTS, Campaign, CampaignAction, CampaignActionLimitSettings, CampaignAdvancedContentItem, CampaignDetail, CreateCampaignDetailInput, CampaignDetailStatus, CampaignInputData, CampaignLogAction, CampaignLogEntry, CampaignMediaInput, CampaignRunEvent, CampaignRunEventInput, CampaignSummaryRefreshSignal, ContactType, DataGroupIngestRow, DataTypeCategoryCode } from '../../shared/types'
import { formatCampaignLogMessage } from '../../shared/campaignLogFormat'
import { readFacebookSearchGroupCardFields, type FacebookSearchGroupCardFields } from '../../shared/facebookSearchGroupCard'
import { formatFacebookGroupAdminsLine, readFacebookGroupAdminFields, type FacebookGroupAdminFields } from '../../shared/facebookGroupAdmins'
import { normalizeGroupSearchPostYear } from '../../shared/groupSearchKeywords'
import {
  buildFindDataGroupSources,
  findDataSeenScope,
  getGroupSearchKeywordList,
  normalizeFindDataBlockSources,
  normalizeFindDataSeenPostKeys,
  type FindDataSeenScope
} from './findDataSourceRecord'
import { buildFindDataGroupAdminRows } from '../../shared/findDataGroupAdminRows'
import { normalizeVietnamMobilePhone as normalizeSharedVietnamMobilePhone } from '../../shared/phone'
import {
  getRuntimeMediaDownloadExtensionForMimeType,
  isImageMediaSource,
  isImageOrVideoMediaSource,
  isVideoMediaSource
} from '../../shared/mediaTypes'
import { renderContentSpin, renderContentSpinNonEmpty, splitContentVariants as splitSharedContentVariants } from '../../shared/contentSpin'
import {
  isPostBumpTargetCampaign, planPostBumpContentIndexes, POST_BUMP_COMMENT_ACTION_CODE, POST_BUMP_POST_NOT_FOUND_ERROR_CODE,
  POST_BUMP_POST_NOT_FOUND_NOTE, POST_BUMP_SLEEP_BETWEEN_COMMENTS_SECONDS, POST_BUMP_TARGET_NAME_PREFIX
} from '../../shared/postBumpContent'
import {
  isFormattedContentEmpty,
  sanitizeFormattedContent,
  splitFormattedContentVariants,
  supportsFormattedContent,
  transformFormattedContentText
} from '../../shared/formattedContent'
import {
  findInvalidAdvancedContentItemIndex,
  getAdvancedContentItems,
  selectAdvancedContentItem
} from '../../shared/advancedContent'
import { MAX_SMS_ADVANCED_CONTENT_ITEMS } from '../../shared/smsContent'
import { isRecurringRefreshCampaign } from '../../shared/campaignRecurringPass'
import { isRecentDeliveryCooldownEnabled } from '../../shared/campaignDeliveryCooldown'
import { parseZaloShareRepeatMinutes, supportsZaloShareRepeat } from '../../shared/zaloShareRepeat'
import { CAMPAIGN_REPEAT_NO_DATA_ACTIONS, campaignRepeatUnits } from '../../shared/campaignRepeat'
import { BlockResult, IPC_EVENTS_V2, RunStepV2 } from '../../shared/v2Types'
import { PageController, PageControllerRegistry } from '../v2/runtime/pageController'
import { BlockScreenshotCaptureRequest, WorkflowBlocksUnavailableError, WorkflowEngineV2, waitOrAbort, type RunResult, type WorkflowNodeHookInfo } from '../v2/runtime/workflowEngine'
import type { BlockRuntimeHelpers, BlockRuntimeMetadata, GroupPendingContentCheckOptions, GroupPendingContentCheckResult } from '../v2/runtime/blockHelpers'
import { BackgroundPageManager } from '../v2/runtime/backgroundPageManager'
import {
  addSmsCampaignDetail,
  addZaloCampaignDetails,
  getSmsCampaign,
  getZaloCampaign,
  type AkaBizCampaignSummary,
  updateZaloCampaignStatus
} from './akaBizApiClient'
import {
  addAkaBizDesktopCampaignDetails,
  getAkaBizDesktopCampaign,
  updateAkaBizDesktopCampaignStatus,
  type AkaBizDesktopCampaignSummary
} from './akaBizDesktopSqliteClient'
import { getAkaBizIntegrationsForStaff } from '../data/repositories/staffIntegrationRepository'
import { getCurrentUser } from '../data/currentUser'
import { DesktopEngineRunner } from '../engineAdapters/desktopEngineRunner'
import { serverEngineGate } from '../engineAdapters/serverEngineGate'
import { ENGINE_OBSERVATION_TTL_MS, engineWaitMessage, isEngineWaitingReason, type EngineClaimObservation } from '../engineAdapters/engineWaitReason'
import { ContentIndexRefusedError, takeEngineContentIndex } from '../engineAdapters/desktopEngineData'
import type { DesktopFacebookHost, FacebookUnitSession } from '../engineAdapters/facebook/desktopFacebookRunner'
import type { DesktopWebHost, WebUnitSession } from '../engineAdapters/web/desktopWebRunner'
import { webScanSleepSeconds } from '../engineAdapters/web/desktopWebRunner'
import { runWebScanTarget, WEB_SCAN_BLOCK_NAMES, type WebBlockRun } from '../engineAdapters/web/webScanTarget'
import { clampTiktokSleepSeconds, type DesktopTiktokHost } from '../engineAdapters/tiktok/desktopTiktokRunner'
import {
  TIKTOK_BLOCK_NAMES, TIKTOK_CAPTION_AI_PLAN, TIKTOK_CAPTION_AI_RETRY_MS, isHopelessAiError, parseTiktokCaptionAiResult, runTiktokSeedingTarget,
  tiktokCaptionAiPayload, type TiktokCaptionCheck, type TiktokSearchLogEntry
} from '../engineAdapters/tiktok/tiktokSeedingTarget'
import { runTiktokMessageTarget, TIKTOK_MESSAGE_BLOCK_NAMES } from '../engineAdapters/tiktok/tiktokMessageTarget'
import { isTiktokMessageAction, TIKTOK_MESSAGE_ACTION_CODE, tiktokMessageSkipMessaged } from '../../shared/tiktokMessage'
import { assertTiktokMessageContent } from './tiktokMessageFormGuard'
import {
  loadTiktokCommented, loadTiktokSeenAccounts, markTiktokCommented, markTiktokSeenAccount, markTiktokMessaged, wasTiktokMessaged
} from '../data/repositories/tiktokRepository'
import {
  TIKTOK_COMMENT_ACTION_CODE, TIKTOK_COMMENT_PLATFORM_MAX_CHARS, TIKTOK_COMMENT_SEEDING_ACTION_ID, TIKTOK_DEFAULT_MAX_COMMENTS, isTiktokPlatform,
  normalizeTiktokSeedingSettings
} from '../../shared/tiktok'
import {
  TIKTOK_COLLECT_DATA_TYPE, TIKTOK_COLLECT_DESTINATIONS, tiktokCollectRows, type TiktokCollectDestination, type TiktokOwnerRecord
} from '../../shared/tiktokCollect'
import { runListingPostTarget } from '../engineAdapters/web/listingPostTarget'
import { askListingCaptcha } from './listingCaptchaPrompt'
import { addListingReview, getListingPost, getListingSiteSpecs } from '../data/repositories/listingPostRepository'
import { LISTING_POST_ACTION_NAMES, LISTING_POST_DEFAULT_LIMITS, LISTING_SITE_LABELS, getListingSiteByActionId, type ListingCampaignSettings, type ListingPhoto, type ListingSite,
  type ListingSiteSpec } from '../../shared/listingPost'
import { LISTING_POST_BLOCK_NAMES, parseListingCampaignSettings } from '../../shared/listingPostRun'
import { loadWebScanBlocks, loadWebScanSeen, recordWebScanSeen } from '../data/repositories/webScanRepository'
import {
  WEB_SCAN_DEFAULT_LIMITS, getWebScanSite, isWebAccountPlatform, isWebFindDataAction, normalizeWebScanCampaignSettings, webScanInfoValues,
  type WebScanCampaignSettings, type WebScanRecord, type WebScanSite
} from '../../shared/webScan'
import { BlockExecutor } from '../v2/runtime/blockExecutor'
import { PageTrace, tracePage } from '../engineAdapters/facebook/pageTrace'
import { monotonicNow } from '../../shared/monotonicNow'
import { ENGINE_STALE_STATUS_PROBE_MS, staleRunningEngineCampaigns } from './staleRunningAccount'
import { resolveEngineStep, type ResolvedEngineStep } from '../engineAdapters/facebook/stepCatalog'
import { blockFailureOutcome, detailInputOutcome, facebookPageStateSignal, interruptedOutcome, FACEBOOK_STATUS_VALUES, type MilestoneOutcome } from '../engineAdapters/facebook/milestoneOutcomes'
import { hasPageSigns, pickFacebookErrorSign, PAGE_SIGN_TEXTS_SCRIPT, PAGE_SIGN_TIMEOUT_MS, rewriteFacebookSignMessage, type FacebookErrorSign } from '../engineAdapters/facebook/errorSigns'
import {
  clearFacebookIdentityMarker, readFacebookIdentityMarker, recordFacebookIdentityRestoreFailure, writeFacebookIdentityMarker,
  type FacebookIdentityMarker
} from '../engineAdapters/facebook/identityMarker'
import { parseNavigationError } from '../engineAdapters/facebook/navigationError'
import { cleanupScreenshots, findErrorScreenshots, gzipErrorDom, PAGE_DOM_MAX_CHARS, PAGE_DOM_SCRIPT, PAGE_DOM_TIMEOUT_MS, readErrorScreenshotDataUrl,
  saveErrorEvidence, screenshotAllowed } from '../engineAdapters/facebook/errorScreenshots'
import { cachedFacebookRuntimeSettings, loadFacebookEngineCatalog, loadFacebookRuntimeSettings, type FacebookEngineCatalog, type FacebookRuntimeSettings } from '../data/repositories/facebookEngineRepository'
import { mapCampaignInputDataFromDB } from '../data/mappers'
import type { ConfigIssue, DeliveryState, Phase, PrepareTargetsApi, PrepareTargetsResult, RawOutcome, ReportSuccess, Signal, UnitResult, WorkflowStop,
  WorkflowTargetApi, WorkflowTargetEnd } from '../../../packages/campaign-engine/src/index'
import { FACEBOOK_FIND_DATA_RESULT_NAME, facebookDefaultActionCodes, facebookResultName } from '../../../packages/campaign-engine/src/facebook/registry'
import { PARALLEL_RUN_MAIN_LANE, campaignRunLane } from '../../../packages/campaign-engine/src/parallelRun'
import { zaloClaimActionCodes } from '../../../packages/campaign-engine/src/zalo/registry'
import { campaignParallelWaitReasonText } from '../../shared/campaignParallelRun'
import { getAccountActionName } from '../../shared/campaignActionDescriptors'
import { INBOX_SEARCH_MISS, INBOX_WRONG_CONVERSATION, PAGE_INBOX_ACTION_CODE, customerErrorText, pageInboxScreenshotErrorCode, pageInboxVerificationMessage } from '../../shared/pageInboxResult'
import { readCampaignParallelWait } from '../data/repositories/campaignPendingReasonRepository'
import {
  CampaignMediaResolveError, campaignMediaErrorCode, cleanupCampaignMediaTempFiles, downloadCampaignMediaUrl, getCampaignMediaName,
  getMediaDownloadExtension, hasDeclaredMediaSource, resolveCampaignMediaSource
} from './campaignMediaSource'
import {
  ensureCurrentUserCanUseCampaignAction,
  getAccountActionDailySendLimit,
  loadCurrentUserEffectiveEntitlements
} from '../data/repositories/entitlementRepository'
import {
  getAccountActionName as resolveAccountActionName,
  getCampaignActionDescriptors as resolveCampaignActionDescriptors,
  getCampaignExecutableActionDescriptors as resolveCampaignExecutableActionDescriptors,
  getMessageActionCode as resolveMessageActionCode,
  getPostActionCode as resolvePostActionCode,
  isCommentSeedingCampaign as resolveIsCommentSeedingCampaign,
  isNewsfeedCommentConfigured as resolveIsNewsfeedCommentConfigured,
  isNewsfeedLikeConfigured as resolveIsNewsfeedLikeConfigured,
  type CampaignActionDescriptor
} from '../domain/campaigns/campaignActionDescriptors'
import { ProxyRuntimeService } from './proxyRuntimeService'
import { ZaloApiError } from 'zca-js'
import { ZaloRuntimeService, type ZaloForwardMessageResult, type ZaloForwardMessageTargetResult, type ZaloFoundUser, type ZaloFriendRecommendationProfile, type ZaloJoinGroupLinkResult, type ZaloMessageSendResult, type ZaloOutgoingText, type ZaloSentFriendRequestProfile } from './zaloRuntimeService'
import { convertHtmlToZaloMessage } from './zaloFormattedContent'
import { EmailRuntimeService, type EmailRecipientCheckResult } from './emailRuntimeService'
import { classifyEmailSendFailure, isEmailSenderSideFailure, planEmailSenderFailure, type EmailSendFailure } from './emailSendFailure'
import { emailSuppressionReasonLabel, normalizeEmailSuppressionAddress, type EmailSuppressionMatch } from '../../shared/emailSuppressions'
import * as campaignRunEventRepo from '../data/repositories/campaignRunEventRepository'
import type { ZaloGroupContactInput, ZaloUserContactInput } from '../data/repositories/accountContactRepository'
import {
  FIND_DATA_PUSH_MAX_ITEMS,
  FIND_DATA_PUSH_TARGET_ACTION_IDS,
  formatFindDataPushBlockReason,
  type FindDataPushBlockReason,
  type FindDataPushItem,
  type FindDataPushResponse
} from '../../shared/findDataPush'
import type { FindDataOutputKind } from '../../shared/types'
import { FindDataPushError } from '../data/repositories/findDataPushRepository'
import { callAiUsing } from './aiRuntimeService'
import { captureBlockScreenshot, readBlockScreenshotDataUrl } from './blockScreenshotService'
import type { DailyMaintenanceBarrier } from './dailyMaintenanceCoordinator'
import type {
  ZaloActionDetailOutput,
  ZaloAddGroupMemberOptions,
  ZaloActionHelperResult,
  ZaloApplyContactTagOptions,
  ZaloCancelSentFriendRequestOptions,
  ZaloChangeContactAliasOptions,
  ZaloFindPhoneUserOptions,
  ZaloJoinGroupLinkOptions,
  ZaloResolvedTarget,
  ZaloResolveAddGroupMemberTargetOptions,
  ZaloResolveGroupMemberTargetOptions,
  ZaloSendDirectMessageOptions,
  ZaloSendPhoneFriendRequestOptions,
  ZaloSendPhoneMessageOptions,
  EmailSendMessageOptions,
  EmailActionHelperResult
} from '../v2/runtime/blockHelpers'

interface AutomationPageRef {
  page: PageController | null
  source: 'visible' | 'background'
}

interface BackgroundPreviewOverride {
  page: PageController
  title?: string
  context?: string
}

interface SchedulerStartOptions {
  initialDelayMs?: number
}

/** A steady limit-blocked campaign (its note already matches) that the queue skips until untilMs. */
interface PreclaimLimitSkip {
  accountId: number
  campaignUpdatedAt: string
  accountLimitKey: string
  untilMs: number
}

interface DeliveryCooldownBatchResult {
  allowedInputDataIds: Set<number>
  pausedInputDataIds: Set<number>
  deferredInputDataIds: Set<number>
  pausedNotesByInputDataId: Map<number, string>
}

interface ZaloMessageOptOutRuntimeContext {
  blocked: boolean
  blockedNote?: string
  target: ZaloResolvedTarget | null
  warnings: string[]
  linkId: string | null
  sendExclusionError?: ZaloSendExclusionError
  /** V666: kiểm loại trừ lỗi tạm thời sau khi tìm SĐT: data về hàng đợi, dừng lượt (câu cho khách). */
  sendExclusionRetry?: string
}

class ZaloSendExclusionError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'ZaloSendExclusionError'
  }
}

/** V666 (anh duyệt câu 26/11): ghi chú chiến dịch / dòng tiến trình khi kiểm loại trừ gửi lỗi tạm thời. */
const SEND_EXCLUSION_RETRY_NOTE = 'Không thể kiểm tra loại trừ gửi; chiến dịch sẽ tự thử lại.'

/**
 * V666: thao tác 'remote' / 'facts' của loại trừ gửi lỗi tạm thời (mạng, DB chậm). Như engine v2 (gate_unavailable) và bước kiểm gửi lặp:
 * data chưa gửi giữ ở hàng đợi, dừng lượt, lượt sau tự thử lại. Không tạm dừng data (trước đây data bị "tạm dừng" mãi, DB chậm cả lượt
 * thì cả danh sách đứng) và không dừng chiến dịch.
 */
class SendExclusionCheckUnavailableError extends Error {
  constructor(cause: unknown) {
    super(getErrorMessage(cause) || 'Lỗi không xác định')
    this.name = 'SendExclusionCheckUnavailableError'
  }
}

type ZaloCampaignReadResult<T> =
  | { status: 'completed'; value: T }
  | { status: 'interrupted' }

type CampaignSleepResult =
  | { status: 'paused' | 'boundary' | 'stopped' | 'completed' }
  | { status: 'hard-stop'; reason: string }

class ZaloCampaignReadError extends Error {
  constructor(
    public readonly originalError: unknown,
    public readonly safeUserMessage?: string
  ) {
    super(safeUserMessage || 'Không đọc được dữ liệu từ Zalo')
    this.name = 'ZaloCampaignReadError'
  }
}

export type CampaignSchedulerRuntimeTarget = 'desktop' | 'server'

export interface CampaignSchedulerLogEntry extends CampaignLogEntry {}

export type CampaignSchedulerLogSink = (entry: CampaignSchedulerLogEntry) => void | Promise<void>

export interface CampaignSchedulerOptions {
  runtimeTarget?: CampaignSchedulerRuntimeTarget
  runtimeModeRevision?: string | null | (() => string | null)
  maintenanceCoordinator?: DailyMaintenanceBarrier
  logSink?: CampaignSchedulerLogSink
  /** App Server lifecycle hook when a live DB claim rejects this runtime owner. */
  onRuntimeOwnershipLost?: () => void
  /** Local startup work must finish for this account before a campaign can claim it. */
  isAccountStartupPending?: (account: AutoAccount) => boolean
  /**
   * Desktop: false khi máy vừa ngủ dậy mà chưa có người dùng (systemSleepGuard). Không mở lượt / chiến dịch mới; lượt engine v2
   * đang chạy dừng sau data hiện tại và nhả lease. Không truyền (App Server) = luôn nhận việc.
   */
  startWorkGate?: () => boolean
}

interface RuntimeErrorResult {
  triggered: boolean
  message: string
  policy?: AutoErrorPolicy
}

interface CampaignBadTargetResult extends RuntimeErrorResult {
  count?: number
  threshold?: number | null
}

type ZaloFailurePolicyHandling = 'full' | 'target-only' | 'batch-followup'

interface ZaloShareMessageBatchResult {
  stopAfterBatch: boolean
  pauseAfterBatch: boolean
  stopNote: string | null
}

interface ZaloShareMessageBadTargetFailure {
  inputDataId: number
  actionCode: string
  message: string
}

interface MilestoneSummary {
  skippedInputNote?: string
  hasSuccess: boolean
  hasFailure: boolean
  hasHardFailure: boolean
  hasError: boolean
  failureReasons: string[]
  errorReasons: string[]
  failureRootReasons: string[]
  errorRootReasons: string[]
  resetInputToPending?: boolean
  deliveryCommitted?: boolean
  preventInputRetry?: boolean
  pendingNote?: string
  inputCompletionNote?: string
  stopAfterTarget?: boolean
  optOutBlocked?: boolean
  facebookFriendFailures?: FacebookFriendFailure[]
  helperControlSources?: Set<string>
  explicitErrorPolicies?: Map<string, ExplicitResultErrorPolicy>
}

interface ExplicitResultErrorPolicy {
  inputDataId: number | null
  actionCode: string
  errorCode: string
  message?: string
  thresholdReason?: string
  runId?: string
  policy: AutoErrorPolicy | null
  countsTowardBadTarget: boolean
  handling?: Promise<RuntimeErrorResult>
}

interface FacebookFriendFailure {
  errorCode: string
  message: string
  policy: AutoErrorPolicy | null
}

interface TargetErrorPolicyOptions {
  policy?: AutoErrorPolicy | null
  explicitOnly?: boolean
  // A message and friend request may fail on the same target. Count it once.
  targetCounter?: { count?: number }
  // Later policies can still disable actions/accounts, but cannot undo a pause.
  campaignDecision?: { paused: boolean }
}

interface BlockScreenshotRunResult {
  status: 'success' | 'failure' | 'error'
  statusLabel: string
  actionName: string
  targetName: string
  message: string
  displayMessage: string
  errorCode?: string
}

interface BlockScreenshotProgressLog {
  runStepId?: number | null
  nodeId?: string | null
  blockId?: number | null
  blockName?: string | null
  storedMessage: string
  realtimeMessage: string
  action: CampaignLogAction
}

interface CampaignRunBoundaryContext {
  runtimeClaimToken: string
  claimedVietnamDateKey: string
  cutoffAtMs: number
  cutoffLabel: string
  kind: 'configured_stop' | 'end_of_day_drain'
  boundaryLogged: boolean
  maintenanceReconciledDateKey: string | null
}

interface CampaignRunBoundaryCheck {
  reached: boolean
  context: CampaignRunBoundaryContext
  clock: {
    dbNow: string
    vietnamDateKey: string
  } | null
  clockUnavailable: boolean
}

interface CampaignRunUnitLease {
  runtimeUnitToken: string
  inputDataIds: number[]
  requeueRemainingOnSettle: boolean
  unstartedInputDataIds: Set<number>
  aggregateOutcomeUnknown: boolean
}

interface FailedCampaignRun {
  accountId: number
  platform: string
  campaignId: number
  campaignName: string
  payload: CampaignFailureCleanupPayload
  cleanup: CampaignFailureCleanup
}

/** Engine v2 Facebook: lõi dừng giữa lúc báo dòng lịch sử (mất lease, DB từ chối): dừng bộ dựng, không làm việc kèm theo. */
class FacebookEngineReportStop extends Error {
  constructor() { super('Engine dừng khi đang báo kết quả'); this.name = 'FacebookEngineReportStop' }
}

/** Một lượt engine Facebook của một chiến dịch (mở lúc đầu lượt, đóng sau khi nhả lease). */
interface FacebookEngineUnit {
  account: AutoAccount
  campaign: Campaign
  catalog: FacebookEngineCatalog
  workflow: import('../../shared/v2Types').WorkflowDef | null
  workflowId: number
  pageIdentity: FacebookCampaignPageIdentity | null
  settings: FacebookRuntimeSettings
  sourceLinks: string[]
  sourceLinkIndex: number
  pageInboxOpened: boolean
  loggedSkipped: Set<string>
  inputOrder: number[] | null
  lastTarget: CampaignInputData | null
  closed: boolean
  /** Đăng nhóm kèm chia sẻ: data của chiến dịch đọc một lần mỗi lượt, như bộ cũ đọc một lần mỗi lần chạy (executeCampaign). */
  shareDetails: CampaignInputData[] | null
  /** Data đã có lượt trong lượt engine này (data chính và nhóm chia sẻ): claim không nhận lại data đã thử với lease này. */
  tried: Set<number>
}

/** Khoá mốc "sắp gửi" của nhóm chia sẻ kèm (mỗi nhóm một lượt data riêng). */
const FACEBOOK_SHARE_STEP_KEY = 'share_post'

/** Đăng nhóm kèm chia sẻ trong một data: ứng viên, nhóm đã chọn trong hộp đăng bài, lượt data của từng nhóm, kết quả cú bấm Đăng. */
interface FacebookEngineShare {
  targets: GroupPostShareTarget[]
  maxCount: number
  /** Nhóm block fb_select_group_post_share_targets đã chọn (null: block chưa chạy). */
  selected: GroupPostShareTarget[] | null
  runs: Map<number, { targetRunId: number; target: GroupPostShareTarget; done: boolean }>
  /** Khoá mốc bấm Đăng của data chính (beforeNode của bước gửi đăng nhóm). */
  mainKey: string | null
  postDelivery: DeliveryState | null
  /** Không nhận / không ghi dấu được nhóm đã chọn: không bấm Đăng. */
  aborted: boolean
}

function safePageUrl(page: PageController | null): string {
  try { return page?.getURL() ?? '' } catch { return '' }
}

/** Chữ trên trang để so dấu hiệu lỗi (errorSigns.ts); đọc lỗi / quá 2 giây thì null, kết quả như hôm nay. */
async function readFacebookPageSignTexts(page: PageController): Promise<string[] | null> {
  let timer: ReturnType<typeof setTimeout> | null = null
  try {
    const texts = await Promise.race([page.evaluate<unknown>(PAGE_SIGN_TEXTS_SCRIPT),
      new Promise<null>(resolve => { timer = setTimeout(() => resolve(null), PAGE_SIGN_TIMEOUT_MS) })])
    return Array.isArray(texts) ? texts.filter((text): text is string => typeof text === 'string').slice(0, 300) : null
  } catch {
    return null
  } finally {
    if (timer) clearTimeout(timer)
  }
}

/** DOM cả trang lúc block lỗi, đọc cùng lúc với ảnh lỗi (anh chốt 20/11/2026); đọc lỗi / quá 2 giây / quá dài thì null, chỉ còn ảnh. */
async function readFacebookPageDom(page: PageController): Promise<string | null> {
  let timer: ReturnType<typeof setTimeout> | null = null
  try {
    const html = await Promise.race([page.evaluate<unknown>(PAGE_DOM_SCRIPT),
      new Promise<null>(resolve => { timer = setTimeout(() => resolve(null), PAGE_DOM_TIMEOUT_MS) })])
    return typeof html === 'string' && html.length > 0 && html.length <= PAGE_DOM_MAX_CHARS ? html : null
  } catch {
    return null
  } finally {
    if (timer) clearTimeout(timer)
  }
}

interface FacebookEngineStepInfo {
  step: ResolvedEngineStep
  failure: (ReturnType<PageTrace['failureSignal']> & { threw: boolean; error: string | null }) | null
  sendAttempted: boolean | null
  pageState: Signal | null
  /** Ảnh lỗi lưu trên máy. FB23 chụp trước khi khối xóa ô tìm. */
  screenshotId?: string | null
  /** Chữ trên trang đọc ngay sau block lỗi / trả mã lỗi, khi có dấu hiệu `page` cho thao tác (errorSigns.ts). */
  pageTexts?: string[] | null
  /** Bước lỗi khi tín hiệu huỷ của lượt đã bật (tạm dừng, thoát app, đăng xuất): bị ngắt từ ngoài, không phải lỗi của trang. */
  interrupted?: boolean
}

interface FacebookEngineTargetState {
  stopped: WorkflowStop | null
  refused: { key: string; actionCode: string; reason: string } | null
  browserGone: 'browser_gone' | 'block_hang' | null
  reportCount: number
  /** Số mốc gửi của data chính đã ghi dấu "sắp gửi" (0: chưa tới mốc gửi nào). */
  marked: number
  /** auto_runs.id của lượt workflow (có ngay khi workflow tạo dòng lượt). */
  runId: number | null
}

/** Chạy block web theo tên; kèm chụp ảnh + DOM của trang lúc lỗi (đăng tin BĐS). */
type WebBlockRunner = ((name: string, input: Record<string, unknown>) => Promise<WebBlockRun>) & {
  captureEvidence(failure: { block: string; code: string; message: string | null }): Promise<string | null>
}

class CampaignRunUnitOwnershipLostError extends Error {
  constructor(campaignId: number) {
    super(`Campaign ${campaignId} no longer owns its run-unit lease`)
    this.name = 'CampaignRunUnitOwnershipLostError'
  }
}

class FacebookRandomProgressReadError extends Error {
  constructor(campaignId: number, public readonly causeError: unknown) {
    super(`Không đọc được tiến độ chạy ngẫu nhiên của chiến dịch ${campaignId}: ${getErrorMessage(causeError)}`)
    this.name = 'FacebookRandomProgressReadError'
  }
}

// Dòng lịch sử khi album đã tới mà phần chữ gửi sau bị Zalo từ chối (V647 đổi cùng câu ở engine v2: aka_agent_engine_report_v1).
const ZALO_PARTIAL_CONTENT_AFTER_MEDIA_LOG = 'Người nhận đã nhận ảnh nhưng chưa nhận được chữ'

class ZaloPartialSendError extends Error {
  constructor(
    public readonly stage: 'content_after_media' | 'media_after_content',
    public readonly causeError: unknown,
    public readonly response: ZaloMessageDispatchResponse
  ) {
    super(stage === 'content_after_media'
      ? ZALO_PARTIAL_CONTENT_AFTER_MEDIA_LOG
      : 'Đã gửi nội dung nhưng gửi file thất bại')
    this.name = 'ZaloPartialSendError'
  }
}

interface SuggestedFriendProfile {
  name: string
  uid: string
}

interface ZaloFriendMaterializedProfile {
  name: string
  uid: string
  phone?: string
  sdob?: string
  raw: Record<string, unknown>
}

interface NewsfeedActionAvailability {
  allowLike: boolean
  allowComment: boolean
  blockedReasons: string[]
  disabledStatus?: AccountActionLimitStatus
  blockedLimitStatuses: AccountActionLimitStatus[]
  allCheckedActionsBlocked: boolean
}

interface ActionLimitContinuationResult {
  limitStatus: AccountActionLimitStatus | null
  runnableActionDescriptors: CampaignActionDescriptor[]
  skippedActionDescriptors: CampaignActionDescriptor[]
  skippedLimitStatuses: AccountActionLimitStatus[]
}

// Read-only, scoped to one inventory pass. Never reused for claim/unit checks.
type RandomLimitReads = Map<string, Promise<AccountActionLimitStatus>>
interface RandomInventoryReads {
  dbNow: string
  actions: Map<string, Promise<CampaignAction | null>>
  limits: RandomLimitReads
  input: { any: boolean; due: boolean }
}

interface ZaloShareMessageTarget {
  detail: CampaignInputData
  target: ZaloResolvedTarget
  threadId: string
  inputData: Record<string, unknown>
}

interface ZaloShareMessageCapacity {
  ok: boolean
  capacity: number
  limitStatus?: AccountActionLimitStatus
}

interface ZaloMessageDispatchResponse {
  contentSentAt?: string
  sequence: 'combined' | 'content_only' | 'media_only' | 'media_then_content' | 'content_then_media'
  response?: ZaloMessageSendResult
  mediaResponse?: ZaloMessageSendResult
  contentResponse?: ZaloMessageSendResult
}

interface ZaloPartialSendMetadata {
  stage: 'content_after_media' | 'media_after_content'
  sequence: 'media_then_content' | 'content_then_media'
  mediaResponse?: unknown
  contentResponse?: unknown
  error: string
  mediaTimeout?: boolean
}

type ZaloRuntimeStopReason = 'handoff' | 'shutdown'
type ZaloServerPauseBoundary = 'campaign' | 'account'
type ZaloServerCampaignFinalization = Awaited<ReturnType<SupabaseService['finalizeZaloServerCampaign']>>

interface FacebookGroupInviteTarget {
  detail: CampaignInputData
  inputDataId: number
  name: string
  uid: string
  url: string
  inputData: Record<string, unknown>
}

interface FacebookGroupInviteCapacity {
  ok: boolean
  capacity: number
  limitStatus?: AccountActionLimitStatus
}

type FacebookGroupInviteDetailStatus =
  | 'thành công'
  | 'đã gửi lời mời'
  | 'đã là thành viên'
  | 'không tồn tại'
  | 'lỗi'

interface FacebookGroupInviteBlockResult {
  inputDataId?: number
  name?: string
  uid?: string
  url?: string
  status?: string
  message?: string
  selected?: boolean
  countsTowardLimit?: boolean
  error?: string
}

interface FacebookGroupInviteBlockOutput {
  ok?: boolean
  submitOk?: boolean
  selectedCount?: number
  processedCount?: number
  quotaReached?: boolean
  error?: string
  message?: string
  groupUrl?: string
  groupName?: string
  results?: FacebookGroupInviteBlockResult[]
}

interface FacebookGroupInviteBatchRunOutcome {
  stop: boolean
  paused?: boolean
}

interface ZaloFriendBlocklistContext {
  groupId: number
  groupName: string
  uidKeys: Set<string>
  invalidReason?: string
}

interface PostBumpTarget {
  campaignId: number
}

interface GroupPostShareTarget {
  id: number
  name: string
  uid?: string
}

interface FindDataSourceCounts {
  post: {
    phones: number
    linkGroupZalos: number
    uids: number
    postLinks: number
  }
  comment: {
    phones: number
    linkGroupZalos: number
    uids: number
  }
  groupMembers: {
    uids: number
  }
  newInteractors: {
    uids: number
  }
  facebookGroups: {
    groups: number
  }
}

interface FindDataUniqueCounts {
  phones: number
  linkGroupZalos: number
  uids: number
  postLinks: number
  groupMembers: number
  facebookGroups?: number
}

interface FindDataGroupMember {
  uid: string
  name: string
  url: string
}

interface FindDataUidProfile {
  uid: string
  name: string
  url: string
  source: string
  searchKeyword?: string
}

interface FindDataPhoneProfile {
  phone: string
  name: string
  uid: string
  url: string
  source: string
  searchKeyword?: string
}

interface FindDataValueKeywords {
  phone?: Record<string, string[]>
  uid?: Record<string, string[]>
  zalo?: Record<string, string[]>
  postLink?: Record<string, string[]>
}

interface FindDataFacebookGroup extends FacebookSearchGroupCardFields, FacebookGroupAdminFields {
  url: string
  name: string
  privacy?: string
  memberCount?: number
  postsPerDay?: number
  keyword?: string
}

interface FindDataPreviousValues {
  phones: Set<string>
  linkGroupZalos: Set<string>
  uids: Set<string>
  postLinks: Set<string>
  facebookGroups: Set<string>
  detailCount: number
}

/** Câu cho khách khi nạp Nhóm data của chiến dịch tìm data lỗi: mã lỗi của DB thành câu tiếng Việt, câu khác giữ nguyên. */
function describeFindDataGroupIngestError(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error ?? '')
  if (/data_group_not_found/.test(message)) return 'Nhóm data đã bị xoá hoặc không còn quyền dùng. Vui lòng chọn nhóm khác trong chiến dịch.'
  if (/data_group_ingest_semantic_type_mismatch|invalid_data_type_category_item/.test(message)) {
    return 'Nhóm data không còn đúng loại dữ liệu này. Vui lòng chọn nhóm khác trong chiến dịch.'
  }
  if (/data_group_request_id_conflict/.test(message)) return 'Lượt đẩy trùng mã với lượt trước. Lượt sau sẽ đẩy lại.'
  return message.replace(/^Failed to ingest data group:\s*/, '') || 'Lỗi không xác định.'
}

type FindDataGroupOutputKind =
  | 'phone'
  | 'zalo_group_link'
  | 'facebook_uid'
  | 'post_link'
  | 'facebook_group'
  | 'facebook_group_admin_uid'
  | 'facebook_group_admin_phone'

type FindDataTargetCampaignField =
  | 'findUidTargetCampaignIds'
  | 'findPostLinkTargetCampaignIds'
  | 'findPhoneZaloMessagePhoneTargetCampaignIds'
  | 'findZaloGroupLinkJoinTargetCampaignIds'
  | 'findFacebookGroupPostTargetCampaignIds'
  | 'findFacebookGroupCommentTargetCampaignIds'
  | 'findFacebookGroupJoinTargetCampaignIds'

const FIND_DATA_GROUP_ACTION_ID = 'facebook_find_data_group'
const FIND_DATA_SEARCH_ACTION_ID = 'facebook_find_data_search'
/** Bước của node vòng lặp lỗi chỉ vì một bước trong thân vòng lỗi (câu của workflowEngine.execLoop). */
const isLoopIterationFailure = (step: RunStepV2): boolean =>
  step.blockName === 'loop' && /^Body iteration( #\d+)? lỗi$/.test(String(step.error ?? ''))
/**
 * Khoá extra_settings bật loại đầu ra và khoá chứa id chiến dịch đích nội bộ, theo auto_campaign_data_link_rules (V608).
 * Chỉ dùng để bỏ qua lời gọi DB khi chiến dịch không liên kết đích nào; DB mới là nơi quyết định đích nào nhận được.
 */
const FIND_DATA_INTERNAL_LINK_FIELDS: Record<FindDataOutputKind, { flag: string; fields: string[]; searchOnly?: true }> = {
  facebook_uid: { flag: 'isFindUid', fields: ['findUidTargetCampaignIds'] },
  post_link: { flag: 'isFindPostLink', fields: ['findPostLinkTargetCampaignIds'] },
  phone: { flag: 'isFindPhone', fields: ['findPhoneZaloMessagePhoneTargetCampaignIds'] },
  zalo_group_link: { flag: 'isFindLinkGroupZalo', fields: ['findZaloGroupLinkJoinTargetCampaignIds'] },
  facebook_group: {
    flag: 'isFindFacebookGroup',
    fields: ['findFacebookGroupPostTargetCampaignIds', 'findFacebookGroupCommentTargetCampaignIds', 'findFacebookGroupJoinTargetCampaignIds'],
    searchOnly: true
  }
}
/** Cảnh báo "không đẩy được sang chiến dịch đích" lặp lại cho cùng nguồn / đích / lý do: in tối đa mỗi giờ một lần. */
const FIND_DATA_PUSH_WARNING_INTERVAL_MS = 60 * 60_000
const FIND_DATA_PUSH_CHUNK_SIZE = 2000
const FIND_DATA_KIND_LABELS: Record<FindDataOutputKind, string> = {
  facebook_uid: 'UID',
  post_link: 'link bài post',
  phone: 'SĐT',
  zalo_group_link: 'link group Zalo',
  facebook_group: 'link group Facebook'
}
const GROUP_POST_ACTION_ID = 'facebook_group_post'
const LIMIT_IN_DAY_ERROR_CODE = 'error_limit_in_day'
const LIMIT_IN_HOUR_ERROR_CODE = 'error_limit_in_hour'
const GROUP_POST_FREQUENCY_LIMIT_ERROR_CODE = 'err_group_post_frequency_limit'
const COMMENT_FREQUENCY_LIMIT_ERROR_CODE = 'err_comment_frequency_limit'
const COMMENT_SEEDING_FEED_ACTION_ID = 'facebook_comment_seeding'
const COMMENT_SEEDING_POST_ACTION_ID = 'facebook_comment_seeding_post'
const MESSAGE_FRIEND_ACTION_ID = 'facebook_message_friend'
const MESSAGE_UID_ACTION_ID = 'facebook_message_uid'
const PAGE_INBOX_MESSAGE_ACTION_ID = 'facebook_page_to_message'
/** Lấy vị trí câu nội dung (xoay vòng) hỏng vì mạng: lấy lại sau các khoảng này rồi mới báo lỗi. */
const CONTENT_INDEX_RETRY_MS = [1_000, 3_000] as const
const PAGE_POST_ACTION_ID = 'facebook_page_post'
const NEWSFEED_INTERACTION_ACTION_ID = 'facebook_newsfeed_interaction'
const FACEBOOK_JOIN_GROUP_ACTION_ID = 'facebook_join_group'
const FACEBOOK_GROUP_INVITE_ACTION_ID = 'facebook_group_invite'
const FACEBOOK_GROUP_INVITE_ACTION_CODE = 'fb_group_invite'
// A Facebook invite dialog is one durable DB unit. Keep the candidate set at
// the same bound as the atomic unit-lease RPC so every row is reserved before
// the external submit and unused candidates can be safely requeued.
const FACEBOOK_GROUP_INVITE_BATCH_MAX_SIZE = 50
const ZALO_MESSAGE_PHONE_ACTION_ID = 'zalo_message_phone'
const ZALO_MESSAGE_FRIEND_ACTION_ID = 'zalo_message_friend'
const ZALO_MESSAGE_BIRTHDAY_ACTION_ID = 'zalo_message_birthday'
const ZALO_MESSAGE_GROUP_MEMBER_ACTION_ID = 'zalo_message_group_member'
const ZALO_MESSAGE_GROUP_REALTIME_ACTION_ID = 'zalo_message_group_realtime'
const ZALO_MESSAGE_REMARKETING_CUSTOMER_ACTION_ID = 'zalo_message_remarketing_customer'
const ZALO_MESSAGE_FRIEND_RECOMMENDATION_ACTION_ID = 'zalo_message_friend_recommendation'
const ZALO_MESSAGE_GROUP_ACTION_ID = 'zalo_message_group'
const ZALO_MESSAGE_OPT_OUT_ACTION_IDS = new Set([
  ZALO_MESSAGE_PHONE_ACTION_ID,
  ZALO_MESSAGE_FRIEND_ACTION_ID,
  ZALO_MESSAGE_BIRTHDAY_ACTION_ID,
  ZALO_MESSAGE_GROUP_MEMBER_ACTION_ID,
  ZALO_MESSAGE_GROUP_REALTIME_ACTION_ID,
  ZALO_MESSAGE_REMARKETING_CUSTOMER_ACTION_ID,
  ZALO_MESSAGE_FRIEND_RECOMMENDATION_ACTION_ID
])
const ZALO_MESSAGE_OPT_OUT_NOTE = 'Bỏ qua vì người nhận đã từ chối nhận tin nhắn Zalo'
const ZALO_ADD_GROUP_MEMBER_ACTION_ID = 'zalo_add_group_member'
const ZALO_JOIN_GROUP_LINK_ACTION_ID = 'zalo_join_group_link'
const ZALO_CANCEL_SENT_FRIEND_REQUEST_ACTION_ID = 'zalo_cancel_sent_friend_request'
const SMS_SEND_ACTION_ID = 'sms_send'
const VOICE_CALL_ACTION_ID = 'voice_call'
const MOBILE_MANAGED_SMS_ACTION_IDS = new Set([SMS_SEND_ACTION_ID, VOICE_CALL_ACTION_ID])
const EXTERNAL_SMS_ZALO_ACTION_IDS = new Set([
  ZALO_MESSAGE_PHONE_ACTION_ID,
  ZALO_MESSAGE_GROUP_MEMBER_ACTION_ID
])
const EXTERNAL_SMS_STATUS_VALUES = new Set(['thành công', 'thất bại', 'không tồn tại'])
const ZALO_MESSAGE_SEND_MODE_SHARE = 'share'
const ZALO_SHARE_MESSAGE_BATCH_SIZE = 50
const ZALO_MESSAGE_REWRITE_AI_CODE = 'fb_send_message_rewrite'
const MULTI_DAILY_TIME_SLOT_ACTION_IDS = new Set([
  'facebook_timeline_post',
  PAGE_POST_ACTION_ID,
  ZALO_MESSAGE_FRIEND_ACTION_ID,
  ZALO_MESSAGE_GROUP_ACTION_ID
])
const ZALO_FRIEND_TARGET_MODE_SELECTED = 'selected'
const ZALO_FRIEND_TARGET_MODE_ALL = 'all_friends'
const ZALO_FRIEND_TARGET_MODE_TAGGED = 'tagged_friends'
const ZALO_FRIEND_TARGET_MODES = new Set([
  ZALO_FRIEND_TARGET_MODE_SELECTED,
  ZALO_FRIEND_TARGET_MODE_ALL,
  ZALO_FRIEND_TARGET_MODE_TAGGED
])
const ZALO_FRIEND_PAGE_SIZE = 500
const ZALO_CAMPAIGN_READ_MIN_DELAY_MS = 2_000
const ZALO_CAMPAIGN_READ_MAX_DELAY_MS = 5_000
const ZALO_CAMPAIGN_READ_429_RETRY_DELAYS_MS = [15_000, 30_000, 60_000] as const
const EMAIL_SEND_ACTION_ID = 'email_send'
const EMAIL_RECIPIENT_NOT_FOUND_ERROR_CODE = 'err_email_recipient_not_found'
const ZALO_FIND_PHONE_ACTION_CODE = 'zalo_find_phone_user'
const ZALO_FIND_PHONE_DEFAULT_LIMIT = 1000
const ZALO_API_BUSINESS_FAILED_ERROR_CODE = 'err_zalo_api_business_failed'
const ZALO_USER_NOT_FOUND_ERROR_CODE = 'err_zalo_user_not_found'
const ZALO_RUNTIME_HANDOFF_UNCERTAIN_NOTE =
  'Dừng do thay đổi chế độ runtime, không xác định kết quả; không tự thực hiện lại'
const ZALO_RUNTIME_RESTART_NOTE =
  'Chế độ chạy Zalo đã thay đổi. Vui lòng tắt và mở lại ứng dụng.'
const ZALO_RUNTIME_SHUTDOWN_UNCERTAIN_NOTE =
  'Dừng do runtime Zalo đang tắt, không xác định kết quả; không tự thực hiện lại'
const ZALO_RUNTIME_SHUTDOWN_NOTE = 'Runtime Zalo đang dừng.'
const CAMPAIGN_ERROR_SCREENSHOT_DIAGNOSIS_AI_CODE = 'campaign_error_screenshot_diagnosis'
const DEFAULT_RATE_LIMIT_MINUTES = 65
// Nothing is sent while a Server campaign sleeps between targets, and the sleep
// always ends with one more run-control check before the next target. The poll
// interval only bounds how late an idle sleep notices pause/hard stop; at 5s it
// was ~70 req/s from the Zalo Server VPS (10/11/2026).
const SERVER_ZALO_SLEEP_CONTROL_POLL_MS = 15_000
// A campaign whose preclaim limit note is already current is rechecked when its
// retryAfter elapses, at most this long later. Editing the campaign or its
// account group settings invalidates the skip at the next tick.
const PRECLAIM_LIMIT_RECHECK_MAX_MS = 5 * 60_000
/** "Chạy cùng lúc" (V670): danh sách loại chiến dịch akaBiz bật, nhớ 5 phút; đọc lỗi thì thử lại sau 1 phút. */
const PARALLEL_RUN_ACTIONS_TTL_MS = 5 * 60_000
const PARALLEL_RUN_ACTIONS_RETRY_MS = 60_000
// enable_due_auto_account_actions() is a global UPDATE (no staff filter; the
// Server runs it as service_role). One call per process per 30s is enough: the
// limit check already treats a past date_enable as enabled.
const ENABLE_DUE_ACCOUNT_ACTIONS_MIN_INTERVAL_MS = 30_000
let enableDueAccountActionsLastStartedAt = 0

function claimEnableDueAccountActionsSlot(nowMs = Date.now()): boolean {
  // A clock that moved backwards must not suppress the call indefinitely.
  if (nowMs >= enableDueAccountActionsLastStartedAt
    && nowMs - enableDueAccountActionsLastStartedAt < ENABLE_DUE_ACCOUNT_ACTIONS_MIN_INTERVAL_MS) return false
  enableDueAccountActionsLastStartedAt = nowMs
  return true
}
const CAMPAIGN_PAUSE_PENDING_NOTE = 'Đang chờ tạm dừng'
const FIND_DATA_SOURCE_WAIT_NOTE = 'Đang chờ data từ chiến dịch tìm data'
const DATA_GROUP_WAITING_NOTES = new Set(['Chờ data phù hợp', 'Chờ data mới'])
const DATA_GROUP_HARD_END_NOTE = 'Chiến dịch đã hết thời hạn nhận và chạy data mới'
const SCHEDULER_CONNECTIVITY_RETRY_LOG = '⚠️ Không kết nối được Internet hoặc máy chủ dữ liệu. Scheduler sẽ tự thử lại sau 30 giây.'
const SCHEDULER_CONNECTIVITY_RECOVERED_LOG = '✅ Đã kết nối lại máy chủ dữ liệu. Scheduler tiếp tục kiểm tra chiến dịch.'
const SCHEDULER_CONNECTIVITY_ERROR_PATTERNS = [
  /fetch failed/,
  /failed to fetch/,
  /network is unreachable/,
  /net::err_(internet_disconnected|network_changed|network_access_denied|address_unreachable)/,
  /\b(enotfound|enetunreach|ehostunreach|econnreset|econnrefused|etimedout|eai_again)\b/,
  /getaddrinfo/,
  /\b(connect|request|operation) timed out\b/
]

type RawRunEventPayload = Record<string, unknown>

function eventValue(payload: RawRunEventPayload, camelKey: string, snakeKey?: string): unknown {
  if (payload[camelKey] !== undefined) return payload[camelKey]
  if (snakeKey && payload[snakeKey] !== undefined) return payload[snakeKey]
  return undefined
}

function eventString(payload: RawRunEventPayload, camelKey: string, snakeKey?: string): string | null {
  const value = eventValue(payload, camelKey, snakeKey)
  if (value === undefined || value === null) return null
  const text = String(value).trim()
  return text.length > 0 ? text : null
}

function eventNumber(payload: RawRunEventPayload, camelKey: string, snakeKey?: string): number | null {
  const value = eventValue(payload, camelKey, snakeKey)
  if (value === undefined || value === null || value === '') return null
  const num = Number(value)
  return Number.isFinite(num) ? num : null
}

function eventBoolean(payload: RawRunEventPayload, camelKey: string, snakeKey?: string): boolean | null {
  const value = eventValue(payload, camelKey, snakeKey)
  if (value === undefined || value === null) return null
  return value === true || value === 'true' || value === 1 || value === '1'
}

function eventJsonObject(payload: RawRunEventPayload, camelKey: string, snakeKey?: string): Record<string, unknown> {
  const value = eventValue(payload, camelKey, snakeKey)
  return value && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {}
}

function getErrorMessage(error: unknown): string {
  if (error instanceof Error) return String(error.message || error.name || '').trim()
  if (error && typeof error === 'object' && 'message' in error) {
    return String((error as { message?: unknown }).message || '').trim()
  }
  return String(error || '').trim()
}

function getSchedulerErrorSearchText(error: unknown): string {
  const parts = [getErrorMessage(error)]
  if (error && typeof error === 'object') {
    const { code, cause } = error as { code?: unknown; cause?: unknown }
    if (code) parts.push(String(code))
    if (cause) parts.push(getErrorMessage(cause))
  }
  return parts.join(' ').toLowerCase()
}

function isSchedulerConnectivityError(error: unknown): boolean {
  const searchText = getSchedulerErrorSearchText(error)
  return SCHEDULER_CONNECTIVITY_ERROR_PATTERNS.some(pattern => pattern.test(searchText))
}

/**
 * Campaign scheduler: every 30s, scan eligible accounts for due campaigns and
 * run their associated workflow v2 against the account browser session.
 *
 * Engine v2 is the only execution path. Each campaign action template
 * (`auto_campaign_actions.workflow_id`, or `test_workflow_id` when the
 * current staff enables workflow test mode) points to a workflow that already
 * encodes the full per-action logic (post / share / reels / message / friend
 * with internal ifElse on extraSettings flags). Scheduler only orchestrates
 * scheduling, rate limits, and per-milestone logging.
 */
/** Nguồn tên cho biến Tên / Họ / Tên đệm (như zaloNameSource của lõi engine). */
function zaloCampaignNameSource(actionId: string): CampaignNameSource {
  return actionId === 'zalo_message_phone' ? 'input_first' : 'target_first'
}

export class CampaignScheduler {
  private supabase: SupabaseService
  private webviewRegistry: WebviewRegistry
  private pageRegistry: PageControllerRegistry | null = null
  private engineV2 = new WorkflowEngineV2()
  private mainWindow: BrowserWindow
  private intervalId: ReturnType<typeof setInterval> | null = null
  private startDelayTimeoutId: ReturnType<typeof setTimeout> | null = null
  private running = false
  private dispatching = false
  private wakeRequested = false
  private activeAccountRuns = new Set<number>()
  /** Chỉ cho heartbeat Desktop (v461): chiến dịch đang chạy theo tài khoản, tài khoản của tick gần nhất. */
  private runtimeCampaignByAccount = new Map<number, number>()
  private lastTickAccounts: AutoAccount[] = []
  private activeZaloAccountRuns = new Set<number>()
  /**
   * "Chạy cùng lúc" (V670): hàng đợi làn riêng đang chạy, khoá `${accountId}:${lane}` (lane = mã loại chiến dịch). Làn chính của tài khoản
   * vẫn là activeAccountRuns như trước; chỉ chiến dịch có tích mà loại được akaBiz bật mới vào làn riêng. Không ai tích thì luôn rỗng.
   */
  private readonly activeLaneRuns = new Map<string, { accountId: number; lane: string; campaignId: number | null }>()
  /** "Chạy cùng lúc": tài khoản đang chạy một chiến dịch bằng bộ cũ ở hàng đợi chính (claim của làn riêng sẽ trả legacy_busy). */
  private readonly legacyRunAccounts = new Set<number>()
  /** Chiến dịch được chia vào làn riêng ở lượt quét gần nhất (nút "Lý do đang chờ" không coi lượt ở làn khác là bận). */
  private readonly parallelLaneCampaigns = new Map<number, { accountId: number; lane: string; at: number }>()
  /** Loại chiến dịch akaBiz bật "Chạy cùng lúc": chỉ đọc khi có chiến dịch đến hạn đã tích ô. */
  private parallelRunActions: { ids: ReadonlySet<string>; until: number } | null = null
  private parallelRunActionsRead: Promise<ReadonlySet<string>> | null = null
  private externalAccountRuns = new Map<number, string>()
  private activeV2Aborts = new Map<number, AbortController>()
  private activeFacebookRestBrowses = new Set<number>()
  private facebookPageIdentities = new Map<number, FacebookCampaignPageIdentity>()
  private facebookPageRestoreFailures = new Set<number>()
  private activeZaloCampaignRuns = new Set<number>()
  private claimedServerZaloCampaignIds = new Set<number>()
  private claimedServerZaloAccountIds = new Set<number>()
  private activeZaloRunGenerations = new Map<number, number>()
  private activeZaloRunStopReasons = new Map<number, ZaloRuntimeStopReason>()
  private pauseRequests = new Set<number>()
  private serverZaloPauseBoundaries = new Map<number, ZaloServerPauseBoundary>()
  private preclaimLimitSkips = new Map<number, PreclaimLimitSkip>()
  /** Engine v2: lần nhận lượt gần nhất mà chiến dịch còn phải chờ (RAM, theo chiến dịch), cho nút "Lý do đang chờ". */
  private engineObservations = new Map<number, EngineClaimObservation>()
  /** Tài khoản "đang chạy" không do máy này → mốc (đồng hồ đơn điệu) được hỏi DB lại bằng lượt engine (staleRunningAccount.ts). */
  private readonly engineStaleStatusProbes = new Map<number, number>()
  /** Chiến dịch → mốc (đồng hồ đơn điệu) hết phần nghỉ bị lệnh dừng cắt ngang (enginePaceHeld). */
  private readonly enginePaceHolds = new Map<number, number>()
  private loggedNewsfeedMilestoneKeys = new Set<string>()
  private explicitMilestoneWrites = new Map<number, Map<string, {
    signature: string; write: Promise<CampaignDetail | null>; helperDetail?: ZaloActionDetailOutput | null
    errorPolicy: { receipt?: ExplicitResultErrorPolicy }
  }>>()
  private internalSmsPushedDetailKeys = new Set<string>()
  private externalSmsPushedDetailKeys = new Set<string>()
  private backgroundPages = new BackgroundPageManager()
  private backgroundPreviewTimers = new Map<string, ReturnType<typeof setInterval>>()
  private backgroundPreviewCapturing = new Set<string>()
  private backgroundPreviewOverrides = new Map<string, BackgroundPreviewOverride>()
  private proxyRuntime?: ProxyRuntimeService
  private zaloRuntime?: ZaloRuntimeService
  private emailRuntime?: EmailRuntimeService
  private schedulerConnectivityIssueActive = false
  private zaloRuntimeBlockedForRestart = false
  private zaloRuntimeStopRequested = false
  private zaloRuntimeLifecycleGeneration = 0
  private zaloRuntimeClaimsAbandoned = false
  private runtimeTarget: CampaignSchedulerRuntimeTarget
  private runtimeModeRevision: string | null | (() => string | null)
  private maintenanceCoordinator?: DailyMaintenanceBarrier
  private logSink?: CampaignSchedulerLogSink
  private onRuntimeOwnershipLost?: () => void
  private isAccountStartupPending?: (account: AutoAccount) => boolean
  private readonly startWorkGate?: () => boolean
  private runtimeOwnershipLossReported = false
  private campaignRunBoundaries = new Map<number, CampaignRunBoundaryContext>()
  private campaignContentPreparationRuns = new Set<number>()
  private campaignContentMediaPaths = new Map<number, string[]>()
  /** Engine v2 Facebook: chiến dịch đang báo dòng lịch sử lên engine (bộ dựng của bộ cũ chạy ở chế độ thu lại). */
  private facebookEngineSinks = new Map<number, (action: CreateCampaignDetailInput) => Promise<CampaignDetail | null>>()
  /** Lần in gần nhất của cảnh báo "không đẩy được data sang chiến dịch đích", theo nguồn:đích:lý do. */
  private findDataPushWarnings = new Map<string, number>()
  /** Engine v2 Facebook: câu tiến trình của bộ dựng đang thu lại (in sau khi báo kết quả). */
  private facebookEngineProgress = new Map<number, Array<{ message: string; options: { emitRealtime?: boolean; realtimeAction?: CampaignLogAction; realtimeMessage?: string } }>>()
  /** Engine v2: lấy vị trí nội dung xoay vòng theo lease engine thay cho token của bộ cũ. */
  private engineContentIndexTakers = new Map<number, (actionCode: string, variantCount: number) => Promise<number>>()
  private activeCampaignRunUnits = new Map<number, CampaignRunUnitLease>()
  private failedCampaignRuns = new Map<number, FailedCampaignRun>()
  private attemptedRunErrorPolicies = new Set<number>()
  /** Số lỗi kết nối máy chủ thư liên tiếp theo chiến dịch email (chỉ trong RAM; gửi được một lá thì về 0). */
  private emailTransientFailureStreaks = new Map<number, number>()
  private failedRunErrorPolicies = new Map<number, unknown>()
  private sendExclusionProfileErrors = new WeakMap<ZaloResolvedTarget, unknown>()
  private sendExclusionRuns = new Map<number, SendExclusionSnapshot>()
  /** V657: DB chưa có thao tác precheck (chưa apply V657) thì không gọi lại trong tiến trình này. */
  private sendExclusionPrecheckUnsupported = false
  private sendExclusionLabels = new Map<number, CampaignLabelContext>()
  private zaloMessageOptOutContexts = new Map<string, ZaloMessageOptOutRuntimeContext>()
  private boundaryStoppedAccountQueues = new Set<number>()
  readonly webEnrichment?: WebEnrichmentService
  /** Engine kết quả v2 (packages/campaign-engine): chỉ Desktop, cho loại chiến dịch đã tách sang lõi. */
  private readonly engineRunner?: DesktopEngineRunner

  constructor(
    supabase: SupabaseService,
    webviewRegistry: WebviewRegistry,
    mainWindow: BrowserWindow,
    proxyRuntime?: ProxyRuntimeService,
    zaloRuntime?: ZaloRuntimeService,
    emailRuntime?: EmailRuntimeService,
    options: CampaignSchedulerOptions = {}
  ) {
    this.supabase = supabase
    this.webviewRegistry = webviewRegistry
    this.mainWindow = mainWindow
    this.proxyRuntime = proxyRuntime
    this.zaloRuntime = zaloRuntime
    this.emailRuntime = emailRuntime
    this.runtimeTarget = options.runtimeTarget || 'desktop'
    this.runtimeModeRevision = options.runtimeModeRevision || null
    this.maintenanceCoordinator = options.maintenanceCoordinator
    this.logSink = options.logSink
    this.onRuntimeOwnershipLost = options.onRuntimeOwnershipLost
    this.isAccountStartupPending = options.isAccountStartupPending
    this.startWorkGate = options.startWorkGate
    // Engine v2: Desktop (cờ tổ chức của phiên, V513) và App Server (chỉ tài khoản Zalo Server, công tắc engine.zalo_server_vps theo tổ
    // chức, V667). Cùng bộ chạy, cùng cổng Zalo; nơi chạy truyền xuống claim ('desktop' / 'server').
    this.engineRunner = new DesktopEngineRunner({
      zaloRuntime: () => this.zaloRuntime,
      staffId: () => getCurrentUser()?.staffId ?? null,
      engineEnabled: () => getCurrentUser()?.campaignEngineV2 === true,
      ...(this.runtimeTarget === 'server'
        ? { serverEngineState: (organizationId: number | null) => serverEngineGate().state(organizationId) }
        : {}),
      zaloRuntimeBlocked: () => this.zaloRuntimeBlockedForRestart || this.zaloRuntimeStopRequested,
      // Máy vừa ngủ dậy chưa có người dùng: dừng sau data hiện tại, kể cả trong lúc nghỉ giữa 2 data (lõi kiểm mỗi 500 ms).
      acceptingWork: () => this.running && !this.zaloRuntimeStopRequested && this.startWorkGate?.() !== false,
      logProgress: (campaign, text) => this.logCampaignProgress(campaign, text, { engine: true }),
      broadcastCampaign: async campaignId => {
        const current = await this.supabase.getCampaign(campaignId)
        if (current) this.broadcastCampaignUpdate(current)
      },
      broadcastAccounts: () => {
        try { this.mainWindow.webContents.send(IPC_EVENTS.ACCOUNT_STATUS_UPDATED) } catch { /* Window closed. */ }
      },
      isPauseRequested: campaignId => this.pauseRequests.has(campaignId),
      completeReleasedPause: campaign => this.completeReleasedDesktopCampaignPause(campaign),
      saveContact: (account, campaign, user) => this.upsertZaloFoundUserContact(account, { ...user, raw: user.raw ?? {} }, campaign.actionId),
      saveResolvedProfile: (account, campaign, target) =>
        this.upsertZaloResolvedProfileTarget(account, target as unknown as ZaloResolvedTarget, campaign.actionId),
      saveJoinedGroup: (account, result, isJoined) =>
        this.upsertZaloJoinGroupLinkContact(account, { ...result, groupName: result.groupName ?? undefined } as unknown as ZaloJoinGroupLinkResult, isJoined),
      // Như materializeZaloFriendInputData / materializeZaloBirthdayInputData: danh bạ bạn bè vừa đọc, nguồn = loại chiến dịch.
      saveFriendContacts: (account, raws, source) =>
        this.upsertZaloApiUserContacts(raws.map(raw => this.mapZaloApiRawUserContact(account.id, raw, source))),
      // Như pushZaloDetailToExternalSmsIfNeeded: tích hợp akaBiz của nhân viên, rồi addSmsCampaignDetail cho từng shop.
      pushExternalSms: async (campaign, input) => {
        const staffId = this.getAkaBizStaffIdForCampaign(campaign)
        let integrations: Awaited<ReturnType<typeof getAkaBizIntegrationsForStaff>> | null = null
        try {
          integrations = staffId ? await getAkaBizIntegrationsForStaff(staffId) : null
        } catch (err) {
          return { integrationMissing: true, integrationError: err instanceof Error ? err.message : String(err), results: [] }
        }
        if (!integrations?.sms?.staffId) return { integrationMissing: true, results: [] }
        const results: Array<{ shopId: number; ok: boolean; error?: string | null }> = []
        for (const shopId of input.shopIds) {
          try {
            await addSmsCampaignDetail({ shopId, campaignId: campaign.id, phone: input.phone, name: input.name, content: input.content })
            results.push({ shopId, ok: true })
          } catch (err) {
            console.error('Failed to push Zalo detail to akaBiz Sms:', err)
            results.push({ shopId, ok: false, error: err instanceof Error ? err.message : String(err) })
          }
        }
        return { results }
      },
      businessNow: () => this.getDatabaseBusinessNow(),
      findDataSourceWaitNote: campaign => this.getFindDataSourceWaitNote(campaign),
      noteCampaignWait: (campaign, note) => this.updateUnclaimedCampaignPreflightNote(campaign, note),
      // Như rewriteZaloMessageForRun: cùng mã AI, cùng tham số, bỏ khung ```; lỗi ném kèm câu để lõi in dòng dùng nội dung gốc.
      rewriteMessage: async (account, campaign, inputDataId, content) => {
        const result = await callAiUsing(ZALO_MESSAGE_REWRITE_AI_CODE, { content, question: content, source: 'aka_agent' }, {
          organizationId: campaign.organizationId ?? account.organizationId ?? null,
          accountId: account.id,
          campaignId: campaign.id,
          campaignInputDataId: inputDataId ?? undefined,
          blockName: 'zalo_send_message'
        })
        const rewritten = this.stripAiCodeFence(result.content)
        if (result.ok && rewritten) return rewritten
        throw new Error(result.error || 'AI trả về nội dung không hợp lệ.')
      },
      // Facebook / Website chỉ chạy trên Desktop.
      facebook: this.runtimeTarget === 'desktop' ? this.createFacebookEngineHost() : undefined,
      web: this.runtimeTarget === 'desktop' ? this.createWebEngineHost() : undefined,
      tiktok: this.runtimeTarget === 'desktop' ? this.createTiktokEngineHost() : undefined
    }, { runtimeTarget: this.runtimeTarget })
    if (this.runtimeTarget === 'desktop' && this.proxyRuntime) this.webEnrichment = new WebEnrichmentService({
      ready: account => this.running && !this.isAccountStartupPending?.(account)
        && !accountOperationRegistry.has(account.id) && !this.externalAccountRuns.has(account.id)
        && !this.hasFailedAccountRun(account.id) && !!this.proxyRuntime?.isAccountSessionPrepared(account),
      createPage: (account, runId) => attachWebEnrichmentPreview(
        this.backgroundPages.createTemporary(account.id, 'facebook', true),
        { accountId: account.id, runId },
        preview => this.mainWindow.webContents.send(IPC_EVENTS.CAMPAIGN_BROWSER_PREVIEW, preview)
      ),
      wake: () => setImmediate(() => this.wakeNow('web-enrichment-finished'))
    })
  }

  setPageRegistry(reg: PageControllerRegistry): void {
    this.pageRegistry = reg
  }

  private isCommentSeedingCampaign(actionId: string): boolean {
    return resolveIsCommentSeedingCampaign(actionId)
  }

  private isCommentSeedingPostCampaign(actionId: string): boolean {
    return actionId === COMMENT_SEEDING_POST_ACTION_ID
  }

  private isNewsfeedLikeConfigured(extra: Campaign['extraSettings']): boolean {
    return resolveIsNewsfeedLikeConfigured(extra)
  }

  private isNewsfeedCommentConfigured(extra: Campaign['extraSettings']): boolean {
    return resolveIsNewsfeedCommentConfigured(extra)
  }

  private getFindDataTargetCampaignField(campaign: Campaign): FindDataTargetCampaignField | null {
    if (campaign.actionId === MESSAGE_UID_ACTION_ID) return 'findUidTargetCampaignIds'
    if (campaign.actionId === COMMENT_SEEDING_POST_ACTION_ID) return 'findPostLinkTargetCampaignIds'
    if (campaign.actionId === ZALO_MESSAGE_PHONE_ACTION_ID) return 'findPhoneZaloMessagePhoneTargetCampaignIds'
    if (campaign.actionId === ZALO_JOIN_GROUP_LINK_ACTION_ID) return 'findZaloGroupLinkJoinTargetCampaignIds'
    if (campaign.actionId === GROUP_POST_ACTION_ID) return 'findFacebookGroupPostTargetCampaignIds'
    if (campaign.actionId === COMMENT_SEEDING_FEED_ACTION_ID) return 'findFacebookGroupCommentTargetCampaignIds'
    if (campaign.actionId === FACEBOOK_JOIN_GROUP_ACTION_ID) return 'findFacebookGroupJoinTargetCampaignIds'
    return null
  }

  private isMatchingFindDataSource(sourceCampaign: Campaign, targetField: FindDataTargetCampaignField): boolean {
    if (sourceCampaign.isDelete) return false
    const isFindDataGroup = sourceCampaign.actionId === FIND_DATA_GROUP_ACTION_ID
    const isFindDataSearch = sourceCampaign.actionId === FIND_DATA_SEARCH_ACTION_ID
    // Quét data website (V618) chỉ ra SĐT, đẩy sang "Nhắn tin theo SĐT" như Tìm data Facebook.
    if (isWebFindDataAction(sourceCampaign.actionId)) {
      return targetField === 'findPhoneZaloMessagePhoneTargetCampaignIds' && sourceCampaign.extraSettings?.isFindPhone === true
    }
    if (!isFindDataGroup && !isFindDataSearch) return false

    if (targetField === 'findUidTargetCampaignIds') return sourceCampaign.extraSettings?.isFindUid === true
    if (targetField === 'findPostLinkTargetCampaignIds') return sourceCampaign.extraSettings?.isFindPostLink === true
    if (targetField === 'findPhoneZaloMessagePhoneTargetCampaignIds') return sourceCampaign.extraSettings?.isFindPhone === true
    if (targetField === 'findZaloGroupLinkJoinTargetCampaignIds') return sourceCampaign.extraSettings?.isFindLinkGroupZalo === true
    if (!isFindDataSearch) return false
    return sourceCampaign.extraSettings?.isFindFacebookGroup === true
  }

  /** Read-only user diagnostic. Never enter tick/maintenance/claim/session verification here. */
  inspectPendingReason(campaignId: number, signal: AbortSignal): Promise<CampaignPendingReasonResult> {
    return inspectPendingCampaign(campaignId, this.getDiagnosticRuntime(signal), signal)
  }

  /** Shared read-only observers for the diagnostics tab and the pending-reason button. */
  getDiagnosticRuntime(signal: AbortSignal): import('./campaignPendingReasonService').PendingReasonRuntime {
    const isRemote = (account: AutoAccount) => account.flatformType === 'sms'
      || account.flatformType === 'zalo' && account.isZaloServer
    return {
      busyReason: (account, options) => {
        if (this.isAccountStartupPending?.(account)) return 'Đang chờ kiểm tra hoặc khôi phục đăng nhập cho tài khoản.'
        if (this.hasFailedAccountRun(account.id)) return 'Đang chờ hoàn tất lượt chạy hoặc tác vụ trước của tài khoản.'
        const operation = accountOperationRegistry.peek(account.id, getCurrentUser()?.staffId ?? 0)
        if (operation) {
          if (operation.phase === 'cleanup' || operation.phase === 'recovery') return 'Đang chờ hoàn tất lượt chạy hoặc tác vụ trước của tài khoản.'
          const label = /login|verify|session/.test(operation.operationName) ? 'đăng nhập'
            : /scan|contact/.test(operation.operationName) ? 'quét data' : 'tác vụ khác'
          return `Tài khoản đang bận ${label}. Vui lòng chờ tác vụ hoàn tất.`
        }
        if (account.flatformType === 'facebook' && this.webEnrichment?.isActive(account.id)) {
          return 'Tài khoản đang bận làm giàu lịch sử Web. Chiến dịch này đang chờ đến lượt.'
        }
        // "Chạy cùng lúc" (V670): chiến dịch ở làn riêng không chờ hàng đợi chính của tài khoản (chỉ chờ cùng loại / chung thao tác).
        const mainBusy = options?.parallelLane === true ? false : this.activeAccountRuns.has(account.id)
        return mainBusy || this.externalAccountRuns.has(account.id)
          ? 'Tài khoản đang bận, chưa thể chạy chiến dịch.' : null
      },
      parallelRun: (account, campaign) => {
        const lane = this.parallelLaneCampaigns.get(campaign.id)
        const laneCampaignIds: number[] = []
        for (const run of this.activeLaneRuns.values()) {
          if (run.accountId === account.id && run.campaignId != null && run.campaignId !== campaign.id) laneCampaignIds.push(run.campaignId)
        }
        return {
          lane: !!lane && lane.accountId === account.id && Date.now() - lane.at <= ENGINE_OBSERVATION_TTL_MS,
          accountHasLaneRun: this.hasActiveLaneRun(account.id),
          laneCampaignIds
        }
      },
      parallelRunReason: async (account, campaign, readSignal) => {
        // Chỉ hỏi DB khi tài khoản có làn riêng đang chạy trên máy này hoặc chính chiến dịch ở làn riêng: không ai tích thì không đổi gì.
        const lane = this.parallelLaneCampaigns.get(campaign.id)
        if (!this.hasActiveLaneRun(account.id) && !(lane && lane.accountId === account.id)) return null
        // Mã thao tác đúng như claim của lõi (ví dụ "Thêm thành viên" khai thêm Tìm SĐT), để DB giải thích được lần chờ chung thao tác.
        const actionCodes = account.flatformType === 'zalo' ? zaloClaimActionCodes({
          id: campaign.id, actionId: campaign.actionId, accountId: campaign.accountId, content: campaign.content ?? '',
          extraSettings: (campaign.extraSettings ?? {}) as Record<string, unknown>, images: (campaign.images ?? []) as readonly unknown[],
          dataTargetSourceMode: campaign.dataTargetSourceMode ?? null
        }) : []
        const wait = await readCampaignParallelWait(campaign.id, readSignal, actionCodes)
        if (!wait) return null
        return campaignParallelWaitReasonText({ reason: wait.reason, campaignName: wait.campaignName,
          actionNames: wait.actionCodes.map(code => getAccountActionName(code)) })
      },
      readinessReason: (account, campaign) => {
        if (isRemote(account)) return null
        if (account.flatformType === 'zalo' && this.zaloRuntimeBlockedForRestart) return 'Chế độ chạy Zalo đã thay đổi. Vui lòng khởi động lại ứng dụng.'
        if (!this.running || this.startDelayTimeoutId || account.flatformType === 'zalo' && this.zaloRuntimeStopRequested) {
          return 'Ứng dụng đang chuẩn bị bộ chạy chiến dịch. Vui lòng chờ hoàn tất.'
        }
        if (this.isRealtimeCampaignDisabledForRuntime(account, campaign)) return 'Chiến dịch này không hỗ trợ tài khoản Zalo chạy bằng trình duyệt.'
        if ((!this.isBrowserlessCampaign(campaign) || account.isZaloShowWeb) && !this.webviewRegistry.isRegistered(account.id)) {
          return 'Tài khoản chưa mở tab trình duyệt. Vui lòng mở trình duyệt của tài khoản.'
        }
        if (account.flatformType === 'zalo' && account.isZaloShowWeb && !this.zaloRuntime?.hasVerifiedWebSession(account.id)) {
          return 'Phiên Zalo trên trình duyệt chưa được xác minh sẵn sàng.'
        }
        if (account.flatformType === 'zalo' && !this.zaloRuntime) return 'Zalo runtime chưa sẵn sàng'
        return null
      },
      configurationReason: (campaign, action, requiresWorkflow) => {
        if (requiresWorkflow) {
          const workflow = this.resolveCampaignWorkflow(action)
          if (!workflow.workflowId) return workflow.missingNote
        }
        const extra = campaign.extraSettings || {}
        const background = !this.isFormattedContentCampaign(campaign) && extra.postWithBackground === true && (
          campaign.actionId === 'facebook_timeline_post' || campaign.actionId === GROUP_POST_ACTION_ID
          || campaign.actionId === PAGE_POST_ACTION_ID && (extra.pagePostMode || 'api') === 'ui')
        return this.getAdvancedContentConfigError(campaign, !background)
      },
      limitReason: async (account, campaign, action) => {
        signal.throwIfAborted()
        const limit = await this.getCampaignPreclaimLimitStatus(account, campaign, action)
        signal.throwIfAborted()
        return limit ? this.buildLimitPreflightNote(limit) : null
      },
      // Chỉ RAM: kết quả nhận lượt gần nhất của engine cho đúng chiến dịch + tài khoản này (không gọi support() để khỏi nạp danh mục).
      engineReason: (account, campaign) => this.engineWaitNote(account, campaign)
    }
  }

  start(options: SchedulerStartOptions = {}): void {
    // Ảnh lỗi trên máy (engine v2 FB + block-screenshots của bộ cũ): giữ 14 ngày / 1 GB (anh chốt Q14).
    if (this.runtimeTarget === 'desktop') {
      void cleanupScreenshots().catch(() => undefined)
      // Trần comment (Q10) và các ngưỡng FB đọc một lần lúc chạy bộ lập lịch (đọc lại sau 10 phút khi cần).
      void loadFacebookRuntimeSettings().catch(() => undefined)
    }
    if (this.running) return
    this.running = true
    this.lastTickAccounts = []
    this.schedulerConnectivityIssueActive = false
    const initialDelayMs = Math.max(0, options.initialDelayMs ?? 0)
    if (initialDelayMs > 0) {
      const seconds = Math.ceil(initialDelayMs / 1000)
      if (this.runtimeTarget !== 'server') {
        this.sendLog(`📋 Scheduler sẽ bắt đầu sau ${seconds} giây. Kiểm tra mỗi 30 giây.`)
      }
      this.startDelayTimeoutId = setTimeout(() => {
        this.startDelayTimeoutId = null
        this.startPolling()
      }, initialDelayMs)
      return
    }

    this.startPolling()
  }

  stop(): void {
    cancelFacebookRandomAi()
    this.lastTickAccounts = []
    this.preclaimLimitSkips.clear()
    this.webEnrichment?.stop()
    this.requestZaloRuntimeStop('shutdown')
    this.cancelFailureCleanups()
    this.running = false
    this.wakeRequested = false
    this.maintenanceCoordinator?.cancelPending()
    this.schedulerConnectivityIssueActive = false
    if (this.startDelayTimeoutId) {
      clearTimeout(this.startDelayTimeoutId)
      this.startDelayTimeoutId = null
    }
    if (this.intervalId) {
      clearInterval(this.intervalId)
      this.intervalId = null
    }
    for (const abort of this.activeV2Aborts.values()) {
      try {
        abort.abort()
      } catch {}
    }
    this.engineRunner?.abortAll()
    this.stopAllBackgroundPreviews()
    if (this.facebookPageIdentities.size === 0) {
      this.backgroundPages.destroyAll()
    } else {
      // Let aborted Page workflows drain and execute their restore-only branch
      // before destroying the shared browser. A force-quit remains best-effort.
      void this.waitForIdle(60_000).then(() => {
        if (!this.running && this.facebookPageIdentities.size === 0) this.backgroundPages.destroyAll()
      })
    }
    if (this.runtimeTarget !== 'server') {
      this.sendLog('⏹ Scheduler đã dừng.')
    }
  }

  /**
   * Stop polling without aborting an already claimed Zalo unit. Server
   * entitlement loss is observed by the DB run-control guard, which lets the
   * current target settle and prevents the next target from starting.
   */
  stopAcceptingNewZaloWork(): void {
    this.webEnrichment?.stop()
    this.cancelFailureCleanups()
    this.running = false
    this.wakeRequested = false
    this.maintenanceCoordinator?.cancelPending()
    this.schedulerConnectivityIssueActive = false
    if (this.startDelayTimeoutId) {
      clearTimeout(this.startDelayTimeoutId)
      this.startDelayTimeoutId = null
    }
    if (this.intervalId) {
      clearInterval(this.intervalId)
      this.intervalId = null
    }
  }

  private startPolling(): void {
    if (!this.running || this.intervalId) return
    this.webEnrichment?.start()
    this.intervalId = setInterval(() => this.wakeNow('interval'), 30000)
    if (this.runtimeTarget !== 'server') {
      this.sendLog('📋 Scheduler đã bắt đầu. Kiểm tra mỗi 30 giây.')
    }
    this.wakeNow('start')
  }

  /**
   * Coalesces external wakeups (resume/midnight/realtime) with the polling
   * loop. If a tick is already dispatching, exactly one follow-up pass is kept
   * pending instead of opening another discovery/maintenance pass in parallel.
   */
  wakeNow(_reason?: string): void {
    if (!this.running) return
    this.wakeRequested = true
    void this.tick()
  }

  destroyBackgroundPage(accountId: number): void {
    this.backgroundPages.destroy(accountId)
  }

  isRunning(): boolean {
    return this.running
  }

  /** Ảnh chụp chỉ đọc RAM cho heartbeat Desktop (v461); không đọc DB. */
  getRuntimeSnapshotSource(): DesktopRuntimeSnapshotSource {
    const activeAccountIds = [...this.activeAccountRuns]
    const runningCampaigns = new Map(this.runtimeCampaignByAccount)
    // "Chạy cùng lúc" (V670): tài khoản chỉ có làn riêng đang chạy vẫn là "đang chạy"; chiến dịch của hàng đợi chính được ưu tiên hiển thị.
    for (const run of this.activeLaneRuns.values()) {
      if (!activeAccountIds.includes(run.accountId)) activeAccountIds.push(run.accountId)
      if (run.campaignId != null && !runningCampaigns.has(run.accountId)) runningCampaigns.set(run.accountId, run.campaignId)
    }
    return {
      running: this.running,
      accounts: this.lastTickAccounts,
      activeAccountIds,
      runningCampaigns,
      isBrowserTabOpen: accountId => this.webviewRegistry.isRegistered(accountId)
    }
  }

  blockZaloRuntimeForRestart(
    message: string | null = '⏹ Zalo đã dừng nhận tác vụ vì chế độ runtime thay đổi. Vui lòng khởi động lại ứng dụng.'
  ): void {
    if (this.zaloRuntimeBlockedForRestart) return
    this.zaloRuntimeBlockedForRestart = true
    this.requestZaloRuntimeStop('handoff')
    if (message) this.sendLog(message)
  }

  resetZaloRuntimeRestartBlock(): void {
    this.zaloRuntimeBlockedForRestart = false
    this.zaloRuntimeStopRequested = false
  }

  private requestZaloRuntimeStop(reason: ZaloRuntimeStopReason): void {
    this.cancelFailureCleanups(true)
    this.zaloRuntimeStopRequested = true
    this.zaloRuntimeLifecycleGeneration += 1
    for (const campaignId of this.activeZaloCampaignRuns) {
      const currentReason = this.activeZaloRunStopReasons.get(campaignId)
      if (!currentReason || reason === 'handoff') {
        this.activeZaloRunStopReasons.set(campaignId, reason)
      }
      const abort = this.activeV2Aborts.get(campaignId)
      if (abort && !abort.signal.aborted) abort.abort()
    }
  }

  private getZaloRuntimeStopReason(campaignId: number): ZaloRuntimeStopReason | null {
    const explicitReason = this.activeZaloRunStopReasons.get(campaignId)
    if (explicitReason) return explicitReason

    const runGeneration = this.activeZaloRunGenerations.get(campaignId)
    if (runGeneration === undefined) return null
    if (
      runGeneration !== this.zaloRuntimeLifecycleGeneration
    ) {
      return this.zaloRuntimeBlockedForRestart ? 'handoff' : 'shutdown'
    }

    if (!this.zaloRuntimeStopRequested) return null
    return this.zaloRuntimeBlockedForRestart ? 'handoff' : 'shutdown'
  }

  private getZaloRuntimeUncertainNote(reason: ZaloRuntimeStopReason): string {
    return reason === 'handoff'
      ? ZALO_RUNTIME_HANDOFF_UNCERTAIN_NOTE
      : ZALO_RUNTIME_SHUTDOWN_UNCERTAIN_NOTE
  }

  private getZaloRuntimeCampaignStopNote(reason: ZaloRuntimeStopReason): string {
    return reason === 'handoff' ? ZALO_RUNTIME_RESTART_NOTE : ZALO_RUNTIME_SHUTDOWN_NOTE
  }

  private throwIfZaloRuntimeStopping(campaignId: number): void {
    const reason = this.getZaloRuntimeStopReason(campaignId)
    if (reason) throw new Error(this.getZaloRuntimeUncertainNote(reason))
  }

  private isZaloRuntimeWriteBarrierActive(campaignId: number): boolean {
    return this.zaloRuntimeClaimsAbandoned && this.activeZaloRunGenerations.has(campaignId)
  }

  private async runZaloCampaignHelper<T>(campaignId: number, operation: () => Promise<T>): Promise<T> {
    this.throwIfZaloRuntimeStopping(campaignId)
    try {
      const result = await operation()
      this.throwIfZaloRuntimeStopping(campaignId)
      return result
    } catch (err) {
      // Prefer the lifecycle stop over an API/account/pause error that raced it.
      // This lets the scheduler apply the no-retry uncertainty rule uniformly.
      this.throwIfZaloRuntimeStopping(campaignId)
      throw err
    }
  }

  abandonZaloRuntimeClaims(): void {
    this.cancelFailureCleanups(true)
    this.zaloRuntimeClaimsAbandoned = true
  }

  resetZaloRuntimeClaims(): void {
    this.zaloRuntimeClaimsAbandoned = false
  }

  private hasFailedAccountRun(accountId: number): boolean {
    return [...this.failedCampaignRuns.values()].some(run => run.accountId === accountId)
  }

  private cancelFailureCleanups(zaloOnly = false): void {
    for (const run of this.failedCampaignRuns.values()) {
      if (!zaloOnly || run.platform === 'zalo') run.cleanup.controller.abort()
    }
  }

  /** Called only after the existing scoped DB recovery and producer drain succeed. */
  clearRecoveredCampaignCleanups(staffId: number, scope: 'all' | 'zalo' | 'non_zalo' = 'all'): void {
    for (const [id, run] of this.failedCampaignRuns) {
      const isZalo = run.platform === 'zalo'
      if (run.payload.staffId !== staffId || this.activeAccountRuns.has(run.accountId)) continue
      if ((scope === 'zalo' && !isZalo) || (scope === 'non_zalo' && isZalo)) continue
      run.cleanup.controller.abort()
      this.failedCampaignRuns.delete(id)
      this.activeCampaignRunUnits.delete(id)
      this.campaignRunBoundaries.delete(id)
      this.attemptedRunErrorPolicies.delete(id)
      this.failedRunErrorPolicies.delete(id)
    }
  }

  private markCampaignRunUnitStarted(campaignId: number, ids?: number[]): void {
    const unit = this.activeCampaignRunUnits.get(campaignId)
    if (!unit) return
    if (!ids && unit.inputDataIds.length !== 1) unit.aggregateOutcomeUnknown = true
    for (const id of ids ?? unit.inputDataIds) unit.unstartedInputDataIds.delete(id)
  }

  private rememberFailedCampaignRun(
    account: AutoAccount,
    campaign: Campaign,
    error: unknown,
    fallbackToken: string | null = null
  ): FailedCampaignRun {
    const existing = this.failedCampaignRuns.get(campaign.id)
    if (existing) return existing
    const unit = this.activeCampaignRunUnits.get(campaign.id)
    const failed: FailedCampaignRun = {
      accountId: account.id,
      platform: account.flatformType,
      campaignId: campaign.id,
      campaignName: campaign.name,
      cleanup: new CampaignFailureCleanup(),
      payload: {
        campaignId: campaign.id,
        accountId: account.id,
        staffId: Number(campaign.staffId ?? account.staffId ?? getCurrentUser()?.staffId),
        runtimeTarget: this.runtimeTarget,
        runtimeClaimToken: this.campaignRunBoundaries.get(campaign.id)?.runtimeClaimToken || fallbackToken || '',
        runtimeUnitToken: unit?.runtimeUnitToken ?? null,
        unstartedInputDataIds: Object.freeze([...(unit?.unstartedInputDataIds ?? [])]),
        note: `Lượt chạy gặp lỗi: ${getErrorMessage(error) || 'Lỗi không xác định'}`.slice(0, 2_000),
        pauseUnknownOutcome: unit?.aggregateOutcomeUnknown === true,
        campaignStatus: null,
        accountStatus: null
      }
    }
    this.failedCampaignRuns.set(campaign.id, failed)
    if (!this.running || (account.flatformType === 'zalo' && this.zaloRuntimeStopRequested) || this.isZaloRuntimeWriteBarrierActive(campaign.id)) failed.cleanup.controller.abort()
    return failed
  }

  private async cleanupFailedCampaignRun(run: FailedCampaignRun): Promise<void> {
    await this.restoreFacebookPageIdentity(run.campaignId).catch(() => {})
    if (this.facebookPageRestoreFailures.has(run.campaignId) && !Object.isFrozen(run.payload)) {
      run.payload.campaignStatus = 'tạm dừng'
      run.payload.accountStatus = 'tạm dừng'
    }
    // Policy may have contributed status/note before this point. Every retry
    // now sends exactly the same payload, including after a lost response.
    Object.freeze(run.payload)
    const outcome = await run.cleanup.run(
      () => this.supabase.cleanupFailedCampaignRuntime(run.payload, run.cleanup.controller.signal),
      (event, error) => {
        if (error) console.warn(`Campaign ${run.campaignId} cleanup ${event}:`, error)
        const message = event === 'waiting'
          ? `⚠️ Chiến dịch "${run.campaignName}" đang chờ DB để dọn lượt lỗi; thử lại sau mỗi 2 giây.`
          : event === 'recovered'
            ? `✅ Đã dọn lượt lỗi của chiến dịch "${run.campaignName}".`
            : `⚠️ Không thể dọn an toàn chiến dịch "${run.campaignName}"; cần recovery khi khởi động lại.`
        this.sendLog(message)
      }
    )
    if (outcome !== 'cleaned' && outcome !== 'not_owner') return
    if (outcome === 'cleaned') recordAccountLog({ accountId: run.accountId, campaignId: run.campaignId,
      accountStatus: null, eventType: 'runtime_recovered', message: 'Đã dọn lượt chiến dịch lỗi và giải phóng quyền runtime.' })
    clearAccountCampaignLogContext(run.accountId, run.campaignId)
    this.failedCampaignRuns.delete(run.campaignId)
    this.activeCampaignRunUnits.delete(run.campaignId)
    if (outcome === 'not_owner') this.boundaryStoppedAccountQueues.add(run.accountId)
    // Refresh/log failures cannot re-enter the already completed cleanup.
    try {
      this.mainWindow.webContents.send(IPC_EVENTS.CAMPAIGN_STATUS_UPDATED, { id: run.campaignId })
      this.mainWindow.webContents.send(IPC_EVENTS.ACCOUNT_STATUS_UPDATED)
    } catch {}
    await this.broadcastClaimedRuntimeState(run.campaignId).catch(() => {})
  }

  async waitForZaloIdle(timeoutMs = 30_000): Promise<boolean> {
    const deadline = Date.now() + Math.max(0, timeoutMs)
    while (this.activeZaloAccountRuns.size > 0 || this.externalAccountRuns.size > 0 || this.activeLaneRuns.size > 0) {
      if (Date.now() >= deadline) return false
      await new Promise(resolve => setTimeout(resolve, 50))
    }
    return true
  }

  tryReserveExternalAccount(accountId: number, reservationToken = randomUUID()): boolean {
    this.webEnrichment?.preempt(accountId)
    if (accountOperationRegistry.has(accountId) || this.activeAccountRuns.has(accountId) || this.externalAccountRuns.has(accountId) || this.hasFailedAccountRun(accountId)
      || this.hasActiveLaneRun(accountId)) return false
    this.externalAccountRuns.set(accountId, reservationToken)
    return true
  }

  releaseExternalAccount(accountId: number, reservationToken: string): void {
    if (this.externalAccountRuns.get(accountId) === reservationToken) this.externalAccountRuns.delete(accountId)
  }

  async waitForIdle(timeoutMs = 30_000): Promise<boolean> {
    const deadline = Date.now() + Math.max(0, timeoutMs)
    while (this.dispatching || this.activeAccountRuns.size > 0 || this.activeLaneRuns.size > 0) {
      if (Date.now() >= deadline) return false
      await new Promise(resolve => setTimeout(resolve, 50))
    }
    return true
  }

  async requestPauseCampaign(campaignId: number): Promise<Campaign> {
    if (this.runtimeTarget === 'server') {
      const result = await this.supabase.setZaloServerCampaignStatus(campaignId, 'tạm dừng')
      if (!result.ok) {
        if (result.reason === 'not_found') throw new Error('Không tìm thấy chiến dịch Zalo Server.')
        if (result.reason === 'runtime_not_owner') throw new Error('Organization không còn chạy Zalo Server.')
        throw new Error('Chỉ có thể tạm dừng chiến dịch đang chờ xử lý hoặc đang chạy.')
      }
      const campaign = await this.supabase.getCampaign(campaignId)
      if (!campaign) throw new Error('Không tìm thấy chiến dịch Zalo Server sau khi tạm dừng.')
      this.broadcastCampaignUpdate(campaign)
      return campaign
    }

    // Latch synchronously before the first desktop DB await. Otherwise a batch
    // boundary can observe no pause, yield to this request's initial read, and
    // publish "chờ xử lý" after the user already clicked pause.
    // Capture before abort: auxiliary cleanup can finish while the first read
    // or pause-note write is still in flight. Never annotate a replacement run.
    const pauseRuntimeClaimToken = this.campaignRunBoundaries.get(campaignId)?.runtimeClaimToken
    this.pauseRequests.add(campaignId)
    if (this.activeFacebookRestBrowses.has(campaignId)) this.activeV2Aborts.get(campaignId)?.abort()
    let campaign: Campaign | null
    try {
      campaign = await this.supabase.getCampaign(campaignId)
    } catch (error) {
      this.pauseRequests.delete(campaignId)
      throw error
    }
    if (!campaign) {
      this.pauseRequests.delete(campaignId)
      throw new Error('Không tìm thấy chiến dịch.')
    }
    if (campaign.status === 'tạm dừng') {
      this.pauseRequests.delete(campaignId)
      this.broadcastCampaignUpdate(campaign)
      return campaign
    }

    const failed = this.failedCampaignRuns.get(campaignId)
    if (failed && campaign.status === 'đang chạy') {
      // Persist the user's pause by its exact token, without editing the
      // immutable cleanup payload or releasing this run's account/unit.
      const paused = await this.supabase.updateRunningDesktopCampaign(
        campaignId, { status: 'tạm dừng', note: CAMPAIGN_PAUSE_PENDING_NOTE }, failed.payload.runtimeClaimToken
      )
      if (paused.status === 'tạm dừng') {
        this.pauseRequests.delete(campaignId)
        this.broadcastCampaignUpdate(paused)
        return paused
      }
      campaign = paused
    }

    // No local run can consume the latch after an orphaned campaign loses its
    // owner. Let the existing atomic RPC verify account deletion and absence
    // of both DB leases; never infer remote ownership from this process's RAM.
    const needsUnownedPause = campaign.status === 'đang chạy' && !failed &&
      !pauseRuntimeClaimToken && !this.campaignRunBoundaries.has(campaignId)
    if (campaign.status === 'chờ xử lý' || needsUnownedPause) {
      const transition = await this.supabase.setDesktopCampaignStatusV2(
        campaign.id,
        campaign.accountId,
        'tạm dừng'
      ).catch(error => {
        if (needsUnownedPause) this.pauseRequests.delete(campaignId)
        throw error
      })
      if (transition.ok || transition.reason === 'already_target') {
        this.pauseRequests.delete(campaignId)
        const updated = await this.supabase.getCampaign(campaignId)
        if (!updated) throw new Error('Không tìm thấy chiến dịch sau khi tạm dừng.')
        this.broadcastCampaignUpdate(updated)
        return updated
      }

      // The scheduler may have claimed the campaign after the initial read.
      // Convert that CAS conflict into the normal soft-pause latch; never
      // overwrite the fresh runtime token with a stale pending->paused write.
      if (transition.reason === 'runtime_busy' || transition.reason === 'unit_lease_busy') {
        const latest = await this.supabase.getCampaign(campaignId)
        if (latest?.status === 'đang chạy') {
          return await this.markCampaignPausePending(campaignId, pauseRuntimeClaimToken)
        }
        if (latest?.status === 'chờ xử lý') {
          // The scheduler has settled the batch but has not released its runtime
          // claim yet. Keep the latch so its final release completes the pause.
          return await this.markCampaignPausePending(campaignId, pauseRuntimeClaimToken)
        }
        if (latest?.status === 'tạm dừng') {
          this.pauseRequests.delete(campaignId)
          return latest
        }
      }
      this.pauseRequests.delete(campaignId)
      throw new Error('Trạng thái chiến dịch đã thay đổi. Vui lòng thử lại.')
    }

    if (campaign.status === 'đang chạy') {
      const updated = await this.markCampaignPausePending(campaignId, pauseRuntimeClaimToken)
      if (campaign.actionId === NEWSFEED_INTERACTION_ACTION_ID) {
        const abort = this.activeV2Aborts.get(campaignId)
        if (abort && !abort.signal.aborted) abort.abort()
      }
      return updated
    }

    this.pauseRequests.delete(campaignId)
    throw new Error('Chỉ có thể tạm dừng chiến dịch khi trạng thái là "chờ xử lý" hoặc "đang chạy".')
  }

  async requestResumeCampaign(campaignId: number): Promise<Campaign> {
    if (this.runtimeTarget === 'server') {
      throw new Error('Zalo Server phải dùng DB-first run control để tiếp tục chiến dịch.')
    }
    const campaign = await this.supabase.getCampaign(campaignId)
    if (!campaign) throw new Error('Không tìm thấy chiến dịch.')

    const transition = await this.supabase.setDesktopCampaignStatusV2(
      campaign.id,
      campaign.accountId,
      'chờ xử lý'
    )
    if (!transition.ok) {
      if (transition.reason === 'unit_lease_busy') {
        throw new Error('Lượt hiện tại chưa ghi xong; vui lòng chờ chiến dịch tạm dừng hoàn tất rồi tiếp tục.')
      }
      if (transition.reason === 'runtime_busy') {
        throw new Error('Chiến dịch đang được runtime khác xử lý. Vui lòng thử lại sau.')
      }
      if (transition.reason === 'not_found') throw new Error('Không tìm thấy chiến dịch.')
      throw new Error('Trạng thái chiến dịch đã thay đổi. Vui lòng tải lại trước khi tiếp tục.')
    }

    this.pauseRequests.delete(campaignId)
    const updated = await this.supabase.getCampaign(campaignId)
    if (!updated) throw new Error('Không tìm thấy chiến dịch sau khi tiếp tục.')
    this.broadcastCampaignUpdate(updated)
    this.wakeNow('campaign-resumed')
    return updated
  }

  private isCampaignPauseRequested(campaignId: number): boolean {
    return this.pauseRequests.has(campaignId)
  }

  private async markCampaignPausePending(campaignId: number, runtimeClaimToken?: string): Promise<Campaign> {
    const updated = runtimeClaimToken
      ? await this.supabase.updateRunningDesktopCampaignPauseNote(campaignId, runtimeClaimToken, CAMPAIGN_PAUSE_PENDING_NOTE)
      : null
    // A successful write can also have a delayed response after cleanup/resume.
    // Publish the current state instead of replaying that obsolete pause hint.
    if (updated && this.isCampaignPauseRequested(campaignId) &&
      this.campaignRunBoundaries.get(campaignId)?.runtimeClaimToken === runtimeClaimToken) {
      recordAccountLog({ accountId: updated.accountId, campaignId, eventType: 'campaign_pause_requested',
        message: 'Đã nhận yêu cầu tạm dừng; đang chờ lượt hiện tại kết thúc.' })
      this.broadcastCampaignUpdate(updated)
      return updated
    }
    const current = await this.supabase.getCampaign(campaignId)
    if (!current) throw new Error('Không tìm thấy chiến dịch sau khi yêu cầu tạm dừng.')
    this.broadcastCampaignUpdate(current)
    return current
  }

  private async completeCampaignPause(campaign: Campaign, stopNote?: string): Promise<void> {
    await this.updateCampaignAndBroadcast(campaign.id, { status: 'tạm dừng', note: stopNote ?? null })
    this.pauseRequests.delete(campaign.id)
    await this.logCampaignProgress(campaign, `⏸ Chiến dịch "${campaign.name}" đã được tạm dừng.`)
  }

  /**
   * The campaign has already released its account and may now be claimable by
   * another runtime. Finish a late desktop pause only through the guarded
   * control RPC; never overwrite a newer running owner with a plain update.
   */
  private async completeReleasedDesktopCampaignPause(campaign: Campaign): Promise<void> {
    const transition = await this.supabase.setDesktopCampaignStatusV2(
      campaign.id,
      campaign.accountId,
      'tạm dừng'
    )
    const pauseCompleted = transition.ok || transition.reason === 'already_target'
    if (pauseCompleted) this.pauseRequests.delete(campaign.id)

    const current = await this.supabase.getCampaign(campaign.id)
    if (!current) {
      this.pauseRequests.delete(campaign.id)
      throw new Error('Không tìm thấy chiến dịch sau khi hoàn tất yêu cầu tạm dừng.')
    }

    this.broadcastCampaignUpdate(current)
    if (current.status === 'tạm dừng') {
      this.pauseRequests.delete(campaign.id)
      await this.logCampaignProgress(campaign, `⏸ Chiến dịch "${campaign.name}" đã được tạm dừng.`)
      return
    }

    // The pause committed, then a newer resume/status transition won before
    // this refresh. The completed request must not remain latched and re-pause
    // that newer state.
    if (pauseCompleted) return

    if (current.status !== 'đang chạy' && current.status !== 'chờ xử lý') {
      this.pauseRequests.delete(campaign.id)
      return
    }

    // A new runtime/unit can win after account release. Preserve its state and
    // keep the local pause latch so this scheduler pauses at its next boundary.
    console.warn(
      `Late desktop pause for campaign ${campaign.id} deferred (${transition.reason}); ` +
      `current status remains ${current.status}.`
    )
  }

  private async sleepBetweenTargets(
    campaign: Campaign,
    seconds: number,
    account?: AutoAccount
  ): Promise<CampaignSleepResult> {
    // Đồng hồ đơn điệu: giờ máy bị kéo lùi không kéo dài khoảng nghỉ giữa hai data.
    const endAt = monotonicNow() + seconds * 1000
    let nextServerControlCheckAt = 0
    while (monotonicNow() < endAt) {
      if (!this.running) return { status: 'stopped' }
      if (this.isCampaignPauseRequested(campaign.id)) return { status: 'paused' }
      const boundaryCheck = await this.checkCampaignRunBoundary(campaign.id)
      if (boundaryCheck?.reached) {
        if (!account || await this.yieldCampaignAtRunBoundary(account, campaign, boundaryCheck)) {
          return { status: 'boundary' }
        }
      }
      if (account && this.isServerZaloCampaign(account, campaign) && monotonicNow() >= nextServerControlCheckAt) {
        // The check after this loop still runs before the next target.
        nextServerControlCheckAt = monotonicNow() + SERVER_ZALO_SLEEP_CONTROL_POLL_MS
        const control = await this.supabase.getZaloServerRunControlState(campaign.id, account.id)
        if (this.isServerZaloBoundaryRequested(
          control.campaignStatus,
          control.accountStatus,
          control.hardStopReason
        )) {
          this.latchServerZaloPause(campaign.id, control.campaignStatus, control.accountStatus)
          return { status: 'paused' }
        }
        if (control.hardStopReason) {
          return {
            status: 'hard-stop',
            reason: this.getServerZaloHardStopMessage(control.hardStopReason)
          }
        }
      }
      if (this.getZaloRuntimeStopReason(campaign.id)) return { status: 'completed' }
      await new Promise(resolve => setTimeout(resolve, Math.min(500, Math.max(0, endAt - monotonicNow()))))
    }
    if (!this.running) return { status: 'stopped' }
    if (this.isCampaignPauseRequested(campaign.id)) return { status: 'paused' }
    const boundaryCheck = await this.checkCampaignRunBoundary(campaign.id)
    if (boundaryCheck?.reached) {
      if (!account || await this.yieldCampaignAtRunBoundary(account, campaign, boundaryCheck)) {
        return { status: 'boundary' }
      }
    }
    if (account && this.isServerZaloCampaign(account, campaign)) {
      const control = await this.supabase.getZaloServerRunControlState(campaign.id, account.id)
      if (this.isServerZaloBoundaryRequested(
        control.campaignStatus,
        control.accountStatus,
        control.hardStopReason
      )) {
        this.latchServerZaloPause(campaign.id, control.campaignStatus, control.accountStatus)
        return { status: 'paused' }
      }
      if (control.hardStopReason) {
        return {
          status: 'hard-stop',
          reason: this.getServerZaloHardStopMessage(control.hardStopReason)
        }
      }
    }
    return { status: 'completed' }
  }

  private getReadyRuntimeClock() {
    return this.maintenanceCoordinator
      ? this.maintenanceCoordinator.ensureReady()
      : this.supabase.getRuntimeClock()
  }

  private async tick(): Promise<void> {
    if (!this.running) return
    // Máy vừa ngủ dậy (Mac thức tạm vài giây) mà chưa có người dùng: không mở lượt mới; thôi giữ thì bộ giữ gọi wakeNow.
    if (this.startWorkGate?.() === false) return
    if (this.dispatching) {
      this.wakeRequested = true
      return
    }
    this.dispatching = true
    this.wakeRequested = false

    try {
      const tickClock = await this.getReadyRuntimeClock()
      if (!this.running) return
      this.prunePreclaimLimitSkips()

      if (claimEnableDueAccountActionsSlot()) {
        await this.supabase.enableDueAccountActions().catch(err => {
          console.error('Failed to enable due account actions:', err)
        })
        if (!this.running) return
      }

      // 1. Get eligible accounts
      const accounts = await this.supabase.getEligibleAccounts()
      this.lastTickAccounts = accounts
      // Cache-only scheduling of optional work; background loads never delay campaigns.
      this.webEnrichment?.observe(accounts)

      // One read for the accounts this tick would otherwise query one by one.
      // An account missing from the map is read individually exactly as before.
      const pendingByAccount = await this.loadPendingCampaignsForTick(accounts, tickClock.dbNow)
      if (!this.running) return

      for (const account of accounts) {
        if (!this.running || this.startWorkGate?.() === false) break

        // This call normally only advances the cached monotonic anchor. It
        // refreshes DB time/maintenance if a long tick crosses cache expiry or
        // Vietnam midnight before reaching this account.
        const accountClock = await this.getReadyRuntimeClock()
        if (!this.running) break

        // The server owns only eligible QR Zalo accounts. Hard-ended campaigns
        // outside that runtime are already covered by the tenant-scoped sweep
        // above, so never route an ineligible account through the narrow server
        // per-campaign finalizer.
        if (!this.shouldProcessAccountForRuntime(account)) continue

        if (this.isSmsAccount(account)) {
          await this.refreshDueMobileManagedCampaignLimitNotes(account, accountClock.dbNow)
          continue
        }

        // Finalize an expired Data Group subscription before runtime eligibility
        // checks. Hard end is a database lifecycle boundary and must not depend on
        // the account being logged in or having a mounted browser tab.
        const pendingCampaigns = pendingByAccount?.get(account.id)
          ?? await this.supabase.getPendingCampaigns(account.id, accountClock.dbNow)
        const campaigns: Campaign[] = []
        for (const campaign of pendingCampaigns) {
          if (await this.finalizeDataGroupCampaignAtHardEnd(
            campaign,
            new Date(accountClock.dbNow)
          )) continue
          if (this.isRealtimeCampaignDisabledForRuntime(account, campaign)) continue
          campaigns.push(campaign)
        }
        if (!this.running) break

        // "Chạy cùng lúc" (V670): chiến dịch có tích mà loại được bật chạy ở làn riêng, cạnh hàng đợi chính. Không chiến dịch nào tích thì
        // không đọc gì và `campaigns` giữ nguyên, hàng đợi chính chạy đúng như trước.
        const parallelLanes = await this.takeParallelRunLanes(account, campaigns)
        if (parallelLanes.size > 0) await this.dispatchParallelRunLanes(account, parallelLanes, accountClock.dbNow)
        if (!this.running) break

        if (this.isAccountStartupPending?.(account) || accountOperationRegistry.has(account.id)
          || this.activeAccountRuns.has(account.id) || this.externalAccountRuns.has(account.id)
          || this.webEnrichment?.isActive(account.id)) {
          continue
        }

        // "Chạy cùng lúc" (V670): tài khoản "đang chạy" vì làn riêng của chính máy này vẫn nhận chiến dịch cho hàng đợi chính.
        // Không có làn riêng thì statusReady = "chờ xử lý" như trước.
        // Tài khoản "đang chạy" mà máy này không chạy gì cho nó (hàng đợi, thao tác, lướt đã loại ở trên; không có làn riêng): chiến dịch
        // chạy bằng engine v2 để hàm nhận lượt của DB quyết định, không tin trạng thái có thể đã lệch (sự cố 27/11/2026). Tối đa một lần mỗi
        // ENGINE_STALE_STATUS_PROBE_MS cho mỗi tài khoản, chỉ chiến dịch engine (bộ cũ đòi "chờ xử lý").
        if (account.status !== 'đang chạy') this.engineStaleStatusProbes.delete(account.id)
        const staleRunningCampaigns = this.engineRunner ? staleRunningEngineCampaigns({
          status: account.status,
          loginStatus: account.loginStatus,
          hasLocalRun: this.hasActiveLaneRun(account.id),
          probeDue: this.isEngineStaleStatusProbeDue(account.id),
          campaigns,
          dueNow: campaign => this.isWithinCampaignDispatchSchedule(campaign, new Date(accountClock.dbNow)),
          engineSupports: campaign => this.engineRunner?.support(account, campaign).ok === true
        }) : null
        const statusReady = account.status === 'chờ xử lý' || account.status === 'đang chạy' && this.hasActiveLaneRun(account.id)
          || staleRunningCampaigns !== null
        const queueCampaigns = staleRunningCampaigns ?? campaigns
        if (!statusReady || account.loginStatus !== 'đã đăng nhập') {
          // Q21: đến lịch quá lâu mà chưa chạy được thì nói ra (bộ cũ bỏ qua im lặng).
          const waitReason = account.status === 'tạm dừng' ? 'Tài khoản đang tạm dừng'
            : !statusReady ? null
              : account.loginStatus === 'checkpoint'
                ? `Tài khoản đang bị ${isTiktokPlatform(account.flatformType) ? 'TikTok' : 'Facebook'} yêu cầu xác minh (checkpoint)`
                : 'Tài khoản chưa đăng nhập'
          if (waitReason) await this.noteOverdueCampaignWaits(campaigns, waitReason, accountClock.dbNow)
          continue
        }

        // Unknown Web verification keeps the last login status. Wait for the
        // bounded recovery/next captured bootstrap before claiming campaigns;
        // a scheduler tick must not turn that state into repeated DB/API work.
        if (account.flatformType === 'zalo' && account.isZaloShowWeb && this.zaloRuntime
          && !this.zaloRuntime.hasVerifiedWebSession(account.id)) continue

        const hasScheduledCampaign = queueCampaigns.some(c => this.isWithinCampaignDispatchSchedule(c, new Date(accountClock.dbNow)))
        const browsing = this.webEnrichment?.tryRun(account, hasScheduledCampaign)
        if (browsing) { void browsing; continue }
        if (queueCampaigns.length === 0 && !account.facebookRandomRunEnabled) continue

        // Browserless campaigns such as Zalo API flows do not mount a webview tab.
        const hasBrowserCampaigns = queueCampaigns.some(campaign => !this.isBrowserlessCampaign(campaign))
          || (account.flatformType === 'zalo' && account.isZaloShowWeb === true)
        if (hasBrowserCampaigns && !this.webviewRegistry.isRegistered(account.id)) {
          this.sendLog(`⚠️ Tài khoản "${account.name}" chưa mở tab trình duyệt. Bỏ qua.`)
          await this.noteOverdueCampaignWaits(queueCampaigns.filter(campaign => !this.isBrowserlessCampaign(campaign)),
            'Tài khoản chưa mở tab trình duyệt', accountClock.dbNow)
          continue
        }

        if (accountOperationRegistry.has(account.id) || this.externalAccountRuns.has(account.id)) continue
        if (staleRunningCampaigns) this.markEngineStaleStatusProbe(account.id)
        this.startAccountCampaignQueue(account, queueCampaigns)
      }

      if (this.schedulerConnectivityIssueActive) {
        this.schedulerConnectivityIssueActive = false
        this.sendLog(SCHEDULER_CONNECTIVITY_RECOVERED_LOG)
      }
    } catch (err) {
      if (!this.running && err instanceof Error && err.name === 'AbortError') return
      console.error('Scheduler tick error:', err)
      if (isSchedulerConnectivityError(err)) {
        if (!this.schedulerConnectivityIssueActive) {
          this.schedulerConnectivityIssueActive = true
          this.sendLog(SCHEDULER_CONNECTIVITY_RETRY_LOG)
        }
        return
      }
      this.sendLog(`❌ Lỗi scheduler: ${getErrorMessage(err) || 'Lỗi không xác định'}`)
    } finally {
      this.dispatching = false
      if (this.running && this.wakeRequested) {
        this.wakeRequested = false
        queueMicrotask(() => {
          if (this.running) void this.tick()
        })
      }
    }
  }

  private async loadPendingCampaignsForTick(
    accounts: AutoAccount[],
    dbNow: string
  ): Promise<Map<number, Campaign[]> | null> {
    // Same accounts that reach the per-account read in tick(); SMS uses its own path.
    const accountIds = accounts
      .filter(account => this.shouldProcessAccountForRuntime(account) && !this.isSmsAccount(account))
      .map(account => account.id)
    if (accountIds.length < 2) return null
    try {
      return await this.supabase.getPendingCampaignsForAccounts(accountIds, dbNow)
    } catch (error) {
      // Lỗi mạng: dừng lượt này qua xử lý lỗi kết nối sẵn có của tick() (thử lại ở lượt sau), không đọc lại từng tài khoản.
      // Đọc từng tài khoản lúc mạng / máy đang nghẽn nhân số request lên theo số tài khoản (sự cố App Server 02/12/2026:
      // 625 lượt / giờ rơi vào nhánh này); lượt sau chạy lại đúng như cũ.
      if (isSchedulerConnectivityError(error)) throw error
      // Fall back to the original per-account reads for non-connectivity failures.
      console.error('Failed to batch-read pending campaigns; reading accounts individually:', error)
      return null
    }
  }

  private startAccountCampaignQueue(account: AutoAccount, campaigns: Campaign[]): void {
    if (this.isAccountStartupPending?.(account) || accountOperationRegistry.has(account.id)
      || this.activeAccountRuns.has(account.id) || this.hasFailedAccountRun(account.id)) return
    this.activeAccountRuns.add(account.id)
    const isZaloAccount = String(account.flatformType || '').trim().toLowerCase() === 'zalo'
    if (isZaloAccount) this.activeZaloAccountRuns.add(account.id)

    void this.runAccountCampaignQueue(account, campaigns)
      .catch(err => {
        console.error(`Scheduler account queue error for account ${account.id}:`, err)
        this.sendLog(`❌ Lỗi hàng đợi tài khoản "${account.name}": ${err instanceof Error ? err.message : String(err)}`)
      })
      .finally(() => {
        this.activeAccountRuns.delete(account.id)
        this.boundaryStoppedAccountQueues.delete(account.id)
        if (isZaloAccount) this.activeZaloAccountRuns.delete(account.id)
      })
  }

  /** Tài khoản "đang chạy" không do máy này: đã tới lúc hỏi DB lại chưa (ENGINE_STALE_STATUS_PROBE_MS, đồng hồ đơn điệu). */
  private isEngineStaleStatusProbeDue(accountId: number): boolean {
    const next = this.engineStaleStatusProbes.get(accountId)
    return next === undefined || monotonicNow() >= next
  }

  private markEngineStaleStatusProbe(accountId: number): void {
    this.engineStaleStatusProbes.set(accountId, monotonicNow() + ENGINE_STALE_STATUS_PROBE_MS)
  }

  /** Câu chờ cho khách theo lần nhận lượt engine gần nhất của chiến dịch trên tài khoản này (cùng câu nút "Lý do đang chờ"). */
  private engineWaitNote(account: AutoAccount, campaign: Campaign): string | null {
    const observation = this.engineObservations.get(campaign.id)
    if (!observation || observation.accountId !== account.id) return null
    const label = account.flatformType === 'facebook' ? 'Facebook' : isWebAccountPlatform(account.flatformType) ? 'Website'
      : isTiktokPlatform(account.flatformType) ? 'TikTok' : account.isZaloShowWeb ? 'Zalo trình duyệt' : 'Zalo'
    return engineWaitMessage(observation, Date.now(), label)
  }

  /** "Chạy cùng lúc" (V670): tài khoản có hàng đợi làn riêng đang chạy trên máy này. */
  private hasActiveLaneRun(accountId: number): boolean {
    if (this.activeLaneRuns.size === 0) return false
    for (const run of this.activeLaneRuns.values()) if (run.accountId === accountId) return true
    return false
  }

  /** "Chạy cùng lúc": loại chiến dịch akaBiz bật allow_parallel_run (DB chưa có cột / đọc lỗi thì không loại nào). */
  private loadParallelRunActionIds(): Promise<ReadonlySet<string>> {
    const cached = this.parallelRunActions
    if (cached && Date.now() < cached.until) return Promise.resolve(cached.ids)
    if (!this.parallelRunActionsRead) {
      this.parallelRunActionsRead = Promise.resolve()
        .then(() => this.supabase.listParallelRunActionIds())
        .then(ids => {
          const set: ReadonlySet<string> = new Set(ids)
          this.parallelRunActions = { ids: set, until: Date.now() + PARALLEL_RUN_ACTIONS_TTL_MS }
          return set
        }, error => {
          console.warn('[Scheduler] parallel-run campaign types unavailable:', error)
          const empty: ReadonlySet<string> = new Set()
          this.parallelRunActions = { ids: empty, until: Date.now() + PARALLEL_RUN_ACTIONS_RETRY_MS }
          return empty
        })
        .finally(() => { this.parallelRunActionsRead = null })
    }
    return this.parallelRunActionsRead
  }

  /**
   * "Chạy cùng lúc" (V670): tách khỏi hàng đợi chính các chiến dịch có tích mà loại được akaBiz bật và chạy bằng engine v2 trên máy này (tài
   * khoản Zalo QR / trình duyệt). Không có chiến dịch nào tích thì không đọc gì, trả Map rỗng và `campaigns` giữ nguyên như trước.
   * Hàm nhận lượt của DB mới quyết định làn thật; chia ở đây chỉ để các làn chạy song song.
   */
  private async takeParallelRunLanes(account: AutoAccount, campaigns: Campaign[]): Promise<Map<string, Campaign[]>> {
    const lanes = new Map<string, Campaign[]>()
    if (this.runtimeTarget !== 'desktop' || !this.engineRunner || !campaigns.some(campaign => campaign.parallelRunEnabled === true)) return lanes
    if (String(account.flatformType || '').trim().toLowerCase() !== 'zalo' || account.isZaloServer === true) return lanes
    const allowed = await this.loadParallelRunActionIds()
    if (this.parallelLaneCampaigns.size > 500) {
      const cutoff = Date.now() - ENGINE_OBSERVATION_TTL_MS
      for (const [id, entry] of this.parallelLaneCampaigns) if (entry.at < cutoff) this.parallelLaneCampaigns.delete(id)
    }
    const main: Campaign[] = []
    for (const campaign of campaigns) {
      const lane = campaignRunLane(campaign, allowed.has(campaign.actionId))
      if (lane === PARALLEL_RUN_MAIN_LANE || !this.engineRunner.support(account, campaign).ok) {
        this.parallelLaneCampaigns.delete(campaign.id)
        main.push(campaign)
        continue
      }
      this.parallelLaneCampaigns.set(campaign.id, { accountId: account.id, lane, at: Date.now() })
      const list = lanes.get(lane)
      if (list) list.push(campaign)
      else lanes.set(lane, [campaign])
    }
    if (lanes.size > 0) campaigns.splice(0, campaigns.length, ...main)
    return lanes
  }

  /** "Chạy cùng lúc": cùng điều kiện tài khoản như hàng đợi chính, rồi mở hàng đợi cho từng làn chưa chạy. */
  private async dispatchParallelRunLanes(account: AutoAccount, lanes: Map<string, Campaign[]>, dbNow: string): Promise<void> {
    if (!this.running || this.startWorkGate?.() === false || !this.shouldProcessAccountForRuntime(account)) return
    if (this.isAccountStartupPending?.(account) || accountOperationRegistry.has(account.id) || this.externalAccountRuns.has(account.id)
      || this.hasFailedAccountRun(account.id) || this.webEnrichment?.isActive(account.id)) return
    // Bộ cũ đang chạy trên tài khoản: claim của làn riêng trả legacy_busy, chờ lượt quét sau (không hỏi DB).
    if (this.legacyRunAccounts.has(account.id)) return
    const laneCampaigns = [...lanes.values()].flat()
    // Tài khoản "đang chạy" vì chính máy này đang chạy hàng đợi chính hoặc làn khác thì làn mới vẫn nhận được (DB xét chồng thao tác).
    // "Đang chạy" mà máy này không chạy gì cho nó: làn chỉ chạy engine v2, để DB quyết định (như hàng đợi chính, staleRunningAccount.ts).
    const ownRun = this.activeAccountRuns.has(account.id) || this.hasActiveLaneRun(account.id)
    const staleProbe = account.status === 'đang chạy' && !ownRun && account.loginStatus === 'đã đăng nhập'
      && this.isEngineStaleStatusProbeDue(account.id)
    const statusReady = account.status === 'chờ xử lý' || account.status === 'đang chạy' && ownRun || staleProbe
    if (!statusReady || account.loginStatus !== 'đã đăng nhập') {
      const waitReason = account.status === 'tạm dừng' ? 'Tài khoản đang tạm dừng' : !statusReady ? null : 'Tài khoản chưa đăng nhập'
      if (waitReason) await this.noteOverdueCampaignWaits(laneCampaigns, waitReason, dbNow)
      return
    }
    if (account.isZaloShowWeb && this.zaloRuntime && !this.zaloRuntime.hasVerifiedWebSession(account.id)) return
    if (account.isZaloShowWeb === true && !this.webviewRegistry.isRegistered(account.id)) {
      await this.noteOverdueCampaignWaits(laneCampaigns, 'Tài khoản chưa mở tab trình duyệt', dbNow)
      return
    }
    if (staleProbe) this.markEngineStaleStatusProbe(account.id)
    for (const [lane, list] of lanes) this.startParallelLaneQueue(account, lane, list)
  }

  private startParallelLaneQueue(account: AutoAccount, lane: string, campaigns: Campaign[]): void {
    const key = `${account.id}:${lane}`
    if (this.activeLaneRuns.has(key)) return
    this.activeLaneRuns.set(key, { accountId: account.id, lane, campaignId: null })
    void this.runParallelLaneQueue(account, lane, campaigns, key)
      .catch(err => {
        console.error(`Scheduler parallel lane error for account ${account.id} (${lane}):`, err)
        this.sendLog(`❌ Lỗi hàng đợi tài khoản "${account.name}": ${err instanceof Error ? err.message : String(err)}`)
      })
      .finally(() => {
        this.activeLaneRuns.delete(key)
      })
  }

  /** "Chạy cùng lúc": hàng đợi của một làn riêng, theo thứ tự lịch; chỉ engine v2 (chiến dịch không chạy được bằng engine ở hàng đợi chính). */
  private async runParallelLaneQueue(account: AutoAccount, lane: string, campaigns: Campaign[], key: string): Promise<void> {
    const engineRunner = this.engineRunner
    if (!engineRunner) return
    for (const campaign of campaigns) {
      if (!this.running || this.startWorkGate?.() === false) break
      const runtimeClock = await this.getReadyRuntimeClock()
      if (!this.running || !this.shouldProcessAccountForRuntime(account)) break
      if (this.shouldSkipPreclaimLimitedCampaign(account, campaign)) continue
      const current = await this.supabase.getCampaign(campaign.id)
      if (!this.running) break
      const businessNow = new Date(runtimeClock.dbNow)
      if (!Number.isFinite(businessNow.getTime())) throw new Error('DB runtime clock is invalid')
      // Khách bỏ tích giữa chừng thì chiến dịch về hàng đợi chính ở lượt quét sau.
      if (!current || current.parallelRunEnabled !== true || current.status !== 'chờ xử lý' || current.isDelete
        || this.isRealtimeCampaignDisabledForRuntime(account, current) || !this.isWithinCampaignDispatchSchedule(current, businessNow)
        || !engineRunner.support(account, current).ok || this.enginePaceHeld(current.id)) continue
      const entry = this.activeLaneRuns.get(key)
      if (entry) entry.campaignId = current.id
      let result: Awaited<ReturnType<DesktopEngineRunner['run']>> = null
      try {
        result = await engineRunner.run(account, current, lane)
        if (result?.reason === 'maintenance_required' && this.running) {
          const retried = await this.retryEngineAfterMaintenance(account, current, businessNow, lane)
          if (retried) result = retried
        }
      } finally {
        if (entry && entry.campaignId === current.id) entry.campaignId = null
      }
      if (result) this.observeEngineResult(account, current, result)
      if (result?.reason === 'wait') await this.rememberEngineWait(account, current, result)
      if (result?.reason === 'concurrency_limit') {
        const note = browserRunLimitWaitNote(account)
        if (note && current.note !== note) await this.updateUnclaimedCampaignPreflightNote(current, note)
        break
      }
      // Cùng loại / chung thao tác với chiến dịch đang chạy ở làn khác: chờ lượt quét sau, giữ thứ tự lịch của làn.
      if (result?.reason === 'parallel_wait') break
      if (!this.running) break
    }
  }

  private readonly facebookRandomTurns = new Map<number, FacebookRandomTurn>()

  /** Shared dispatch timing for ordinary and random queues. Hard-end finalization
   * stays in the existing Data Group lifecycle (isDataGroupCampaignHardEnded).
   */
  private isWithinCampaignDispatchSchedule(campaign: Campaign, now: Date): boolean {
    if (!campaign.schedule) return false
    return !(new Date(campaign.schedule).getTime() > now.getTime())
      && !this.isAtOrAfterCampaignDispatchCutoff(now, campaign.dailyStopTime)
  }

  private async randomCampaignBlockedReason(account: AutoAccount, campaign: Campaign, ai = false, inventory?: RandomInventoryReads): Promise<string | null> {
    const clock = inventory ?? await this.getReadyRuntimeClock()
    const businessNow = new Date(clock.dbNow)
    if (campaign.isDelete || campaign.status !== 'chờ xử lý') return 'Chiến dịch không còn chờ xử lý'
    if (!this.isWithinCampaignDispatchSchedule(campaign, businessNow)) return 'Ngoài lịch chạy'
    if (this.isDataGroupCampaignHardEnded(campaign, businessNow)) return 'Chiến dịch đã hết hạn'
    try { await ensureCurrentUserCanUseCampaignAction(campaign.actionId) } catch (error) { return getErrorMessage(error) }
    let actionRead = inventory?.actions.get(campaign.actionId)
    if (!actionRead) {
      actionRead = this.supabase.getCampaignAction(campaign.actionId)
      inventory?.actions.set(campaign.actionId, actionRead)
    }
    const action = await actionRead
    if (!action || !action.isActive || action.isDelete) return 'Loại chiến dịch không còn hoạt động'
    if (!this.resolveCampaignWorkflow(action).workflowId) return 'Chưa có workflow phù hợp'
    if (ai) {
      const extra = campaign.extraSettings || {}
      const background = !isNativeGroupPostShare(campaign.actionId, extra) && !this.isFormattedContentCampaign(campaign)
        && extra.postWithBackground === true && (campaign.actionId === 'facebook_timeline_post'
          || campaign.actionId === GROUP_POST_ACTION_ID || campaign.actionId === PAGE_POST_ACTION_ID && (extra.pagePostMode || 'api') === 'ui')
      const configurationError = this.getAdvancedContentConfigError(campaign, !background)
      if (configurationError) return configurationError
      if (campaign.actionId === 'facebook_group_invite' && !this.firstNonEmptyString(extra.facebookGroupInviteTargetGroupUrl, extra.facebookGroupInviteTargetGroupUid)) {
        return 'Vui lòng chọn group nhận lời mời trước khi chạy chiến dịch'
      }
    }
    const blocked = await this.getCampaignPreclaimLimitStatus(account, campaign, action, inventory?.limits)
    if (blocked) return this.buildLimitPreflightNote(blocked)
    if (!['facebook_timeline_post', NEWSFEED_INTERACTION_ACTION_ID].includes(campaign.actionId)) {
      if (inventory) return inventory.input.due || (!inventory.input.any && this.shouldUseSuggestedFriends(campaign))
        ? null : 'Chưa có data đến lịch chạy'
      const data = await this.supabase.listCampaignInputData(campaign.id)
      if (!data.some(row => !row.isDelete && row.status === 'chờ xử lý'
        && (!row.schedule || new Date(row.schedule).getTime() <= new Date(clock.dbNow).getTime()))
        && !(data.length === 0 && this.shouldUseSuggestedFriends(campaign))) return 'Chưa có data đến lịch chạy'
    }
    return null
  }

  private async runFacebookRandomQueue(account: AutoAccount): Promise<void> {
    let completedCampaignId: number | undefined
    while (this.running) {
      if (this.startWorkGate?.() === false) return
      const currentAccount = await this.supabase.getAccount(account.id)
      if (!currentAccount || !currentAccount.isActive || currentAccount.status !== 'chờ xử lý'
        || currentAccount.loginStatus !== 'đã đăng nhập' || accountOperationRegistry.has(account.id)) return
      const settings = await randomRuns.getRandomSettings(account.id)
      if (!settings.config) return
      const clock = await this.getReadyRuntimeClock()
      const candidates: Campaign[] = []
      if (settings.enabled) {
        const ai = isAiRandomConfig(settings.config)
        const types = new Set(settings.config.rules.map(rule => rule.campaignActionId))
        if (ai) {
          const actions: RandomInventoryReads['actions'] = new Map(), limits: RandomLimitReads = new Map()
          for (const candidate of await getPendingCampaignsForRandomAi(account.id, clock.dbNow)) {
            if (!this.running) return
            if (!await this.randomCampaignBlockedReason(currentAccount, candidate, true, {
              dbNow: clock.dbNow, actions, limits, input: candidate.randomRunInput
            })) candidates.push(candidate)
          }
        } else {
          for (const candidate of await this.supabase.getPendingCampaigns(account.id, clock.dbNow)) {
            if (!this.running) return
            if (types.has(candidate.actionId) && !await this.randomCampaignBlockedReason(currentAccount, candidate)) candidates.push(candidate)
          }
        }
      }
      const ai = isAiRandomConfig(settings.config)
      if (ai && settings.enabled && candidates.length && !await ensureFacebookRandomAiPlan(currentAccount, settings.config.revision, clock.dbNow)) return
      if (!this.running) return
      const plan = ai
        ? await randomRuns.planAiRandomTurn(account.id, settings.config.revision, candidates.map(c => c.id))
        : await randomRuns.planRandomRound(account.id, settings.config, chooseRandomRound(settings.config.rules, candidates))
      if (!plan.enabled) return
      if (!plan.turns.length) {
        if (!ai && settings.enabled && plan.config?.revision === settings.config.revision) {
          await this.browseAfterEmptyRandomPlan(currentAccount, settings.config.revision)
        }
        return
      }
      let progressed = false
      for (const planned of plan.turns) {
        if (!this.running || this.startWorkGate?.() === false) return
        const liveAccount = await this.supabase.getAccount(account.id)
        if (!liveAccount || liveAccount.status !== 'chờ xử lý' || !liveAccount.isActive || liveAccount.loginStatus !== 'đã đăng nhập') return
        await this.browseAfterCampaign(liveAccount, completedCampaignId)
        completedCampaignId = undefined
        const fresh = await randomRuns.getRandomSettings(account.id)
        if (!fresh.enabled || fresh.config?.revision !== planned.revision) break
        const campaign = await this.supabase.getCampaign(planned.campaignId)
        const reason = campaign ? await this.randomCampaignBlockedReason(liveAccount, campaign, ai) : 'Chiến dịch đã bị xóa'
        if (reason || !campaign) {
          await randomRuns.finishRandomTurn(account.id, planned, reason ?? 'Không còn chiến dịch')
          continue
        }
        this.facebookRandomTurns.set(campaign.id, { ...planned })
        try {
          // Ảnh chụp runtime (Web) biết chiến dịch của lượt ngẫu nhiên, như hàng đợi thường.
          this.runtimeCampaignByAccount.set(account.id, campaign.id)
          let outcome: Awaited<ReturnType<typeof this.executeCampaign>>
          try {
            outcome = await this.executeCampaign(currentAccount, campaign)
          } finally {
            if (this.runtimeCampaignByAccount.get(account.id) === campaign.id) this.runtimeCampaignByAccount.delete(account.id)
          }
          if (outcome === 'concurrency_wait') return
          if (this.hasFailedAccountRun(account.id) || this.activeCampaignRunUnits.has(campaign.id)) return
          let turn = this.facebookRandomTurns.get(campaign.id)!
          if (turn.claimToken) {
            const progress = await randomRuns.randomRunRpc<FacebookRandomTurn>(account.id, 'progress', { turnId: turn.id, claimToken: turn.claimToken })
            turn = { ...progress, reason: turn.reason || progress.reason }
          }
          const after = await this.supabase.getCampaign(campaign.id)
          const stoppedReason = turn.reason || (after?.status === 'tạm dừng' ? after.note || 'Chiến dịch đã tạm dừng'
            : after?.note || (turn.processed === 0 ? 'Đợt chưa thực hiện được đối tượng nào' : undefined))
          const finished = await randomRuns.finishRandomTurn(account.id, turn, stoppedReason)
          if (finished.status === 'completed' && finished.unit === 'data' && finished.processed > 0) {
            await this.logCampaignProgress(campaign,
              `✅ Hoàn tất đợt chạy ngẫu nhiên: đã xử lý ${finished.processed}/${finished.quantity} data.`)
          }
          progressed ||= turn.processed > 0
        } finally {
          this.facebookRandomTurns.delete(campaign.id)
        }
        if (this.boundaryStoppedAccountQueues.delete(account.id)) return
        this.webEnrichment?.campaignFinished(account.id)
        completedCampaignId = campaign.id
      }
      // No eligible progress: return to the existing scheduler tick, never spin.
      if (!progressed) return
    }
  }

  private randomBatchRemaining(campaignId: number): number {
    const turn = this.facebookRandomTurns.get(campaignId)
    return turn ? randomRemaining(turn) : Number.POSITIVE_INFINITY
  }

  private async finishRandomBudget(account: AutoAccount, campaign: Campaign, stopReason = ''): Promise<void> {
    const claimToken = this.campaignRunBoundaries.get(campaign.id)?.runtimeClaimToken
    if (!claimToken) throw new CampaignRunUnitOwnershipLostError(campaign.id)
    const pauseRequested = this.isCampaignPauseRequested(campaign.id)
    const result = await this.supabase.cleanupFailedCampaignRuntime({
      campaignId: campaign.id,
      accountId: account.id,
      staffId: Number(campaign.staffId ?? account.staffId ?? getCurrentUser()?.staffId),
      runtimeTarget: this.runtimeTarget,
      runtimeClaimToken: claimToken,
      runtimeUnitToken: null,
      unstartedInputDataIds: [],
      // Release finalizes the turn in DB; its reason must be present before that trigger runs.
      note: pauseRequested ? CAMPAIGN_PAUSE_PENDING_NOTE : stopReason,
      pauseUnknownOutcome: false,
      campaignStatus: pauseRequested ? 'tạm dừng' : 'chờ xử lý',
      accountStatus: 'chờ xử lý'
    }, new AbortController().signal)
    if (result.reason === 'not_owner') {
      this.boundaryStoppedAccountQueues.add(account.id)
      throw new CampaignRunUnitOwnershipLostError(campaign.id)
    }
    if (!result.ok) throw new Error(`Không thể kết thúc đợt chạy ngẫu nhiên: ${result.reason}`)
    await this.broadcastClaimedRuntimeState(campaign.id)
    // A pause can arrive while cleanup is releasing this parent. Its old-token
    // note write can lose that race, so finish the latched request with the
    // existing guarded transition after release (never overwrite a new owner).
    if (!pauseRequested && this.isCampaignPauseRequested(campaign.id)) {
      try {
        await this.completeReleasedDesktopCampaignPause(campaign)
      } catch (error) {
        // The run is already released. A control/refresh failure must not
        // enter target-error policy or cleanup again with the old parent token.
        // Leave the helper's pause latch unchanged: only an unconfirmed request
        // remains pending; a confirmed pause must not be latched again.
        console.warn(`Failed late pause after random budget release for campaign ${campaign.id}:`, error)
        this.sendLog(
          `⚠️ Chưa xác nhận được yêu cầu tạm dừng chiến dịch "${campaign.name}". Vui lòng kiểm tra trạng thái và thử lại nếu cần.`,
          undefined,
          { accountId: account.id, campaignId: campaign.id, campaignName: campaign.name }
        )
      }
    }
  }

  private async runAccountCampaignQueue(account: AutoAccount, campaigns: Campaign[]): Promise<void> {
    if (account.flatformType === 'facebook' && account.facebookRandomRunEnabled) {
      await this.runFacebookRandomQueue(account)
      return
    }
    let completedCampaignId: number | undefined
    for (const campaign of campaigns) {
      // Máy vừa ngủ dậy chưa có người dùng: không bắt đầu chiến dịch tiếp theo trong hàng đợi (lượt sau của tick chạy lại).
      if (this.startWorkGate?.() === false) break
      const liveAccount = account.flatformType === 'facebook' ? await this.supabase.getAccount(account.id) : null
      if (liveAccount?.facebookRandomRunEnabled) {
        await this.runFacebookRandomQueue(account)
        return
      }
      if (liveAccount) await this.browseAfterCampaign(liveAccount, completedCampaignId)
      completedCampaignId = undefined
      if (!this.running) break
      const runtimeClock = await this.getReadyRuntimeClock()
      if (!this.running) break
      if (!this.shouldProcessAccountForRuntime(account)) break
      if (this.shouldSkipPreclaimLimitedCampaign(account, campaign)) continue
      const currentCampaign = await this.supabase.getCampaign(campaign.id)
      if (!this.running) break
      const businessNow = new Date(runtimeClock.dbNow)
      if (!Number.isFinite(businessNow.getTime())) throw new Error('DB runtime clock is invalid')
      if (
        !currentCampaign ||
        this.isRealtimeCampaignDisabledForRuntime(account, currentCampaign) ||
        currentCampaign.status !== 'chờ xử lý' ||
        currentCampaign.isDelete ||
        !this.isWithinCampaignDispatchSchedule(currentCampaign, businessNow)
      ) {
        continue
      }
      if (!this.running) break
      // Engine v2: loại chiến dịch đã tách sang lõi chạy bằng bộ mới (DB quyết định kết quả); bộ cũ bỏ qua chiến dịch đó.
      const engineSupport = this.engineRunner?.support(account, currentCampaign)
      // Danh mục engine Facebook đang nạp (ngay sau đăng nhập): chờ lượt quét sau, không để bộ cũ chạy chiến dịch của tổ chức đã bật engine.
      if (engineSupport && !engineSupport.ok && engineSupport.reason === 'catalog_loading') continue
      // Tài khoản Website (quét data website, V618) và TikTok (V758) không có bộ cũ: không chạy được bằng engine v2 thì bỏ qua, không gọi
      // executeCampaign.
      if ((isWebAccountPlatform(account.flatformType) || isTiktokPlatform(account.flatformType)) && !(this.engineRunner && engineSupport?.ok)) continue
      if (this.engineRunner && engineSupport?.ok) {
        if (this.enginePaceHeld(currentCampaign.id)) continue
        this.runtimeCampaignByAccount.set(account.id, currentCampaign.id)
        let engineResult: Awaited<ReturnType<DesktopEngineRunner['run']>> = null
        try {
          engineResult = await this.engineRunner.run(account, currentCampaign)
          if (engineResult?.reason === 'maintenance_required' && this.running) {
            // Như daily_maintenance_required của bản cũ: lịch còn là ngày cũ (chiến dịch tạm dừng qua đêm rồi chạy tiếp…).
            // Chạy lại bảo trì lịch ngày mới rồi thử lại đúng một lần với dòng vừa đọc lại.
            const retried = await this.retryEngineAfterMaintenance(account, currentCampaign, businessNow)
            if (retried) engineResult = retried
          }
        } finally {
          if (this.runtimeCampaignByAccount.get(account.id) === currentCampaign.id) this.runtimeCampaignByAccount.delete(account.id)
        }
        if (engineResult) this.observeEngineResult(account, currentCampaign, engineResult)
        // Q21 (R17): DB báo tài khoản đang bị giữ (lượt khác, bộ cũ, thao tác tài khoản) thì chiến dịch quá lịch ghi câu chờ, không đứng im
        // không lý do. Cùng câu nút "Lý do đang chờ"; noteOverdueCampaignWaits chỉ ghi trên Desktop, khi quá lịch và câu đổi.
        if (engineResult && (engineResult.reason === 'legacy_busy' || engineResult.reason === 'busy')) {
          const note = this.engineWaitNote(account, currentCampaign)
          if (note) await this.noteOverdueCampaignWaits([currentCampaign], note, runtimeClock.dbNow)
        }
        if (engineResult?.reason === 'wait' && !(await this.completeEngineNewsfeedDailyWhenLimited(account, currentCampaign, engineResult))) {
          await this.rememberEngineWait(account, currentCampaign, engineResult)
        }
        // Như bộ cũ: chiến dịch FB vừa chạy xong lượt thì cho lướt / làm giàu dữ liệu sau chiến dịch.
        if (engineResult && account.flatformType === 'facebook' && ['no_target', 'not_due', 'end_unit', 'max_targets'].includes(engineResult.reason)) {
          this.webEnrichment?.campaignFinished(account.id)
          completedCampaignId = currentCampaign.id
        }
        if (engineResult?.reason === 'concurrency_limit') {
          // Như concurrency_limit_reached của bản cũ: ghi câu chờ (khi đổi) rồi nhường hàng đợi của tài khoản.
          const note = browserRunLimitWaitNote(account)
          if (note && currentCampaign.note !== note) await this.updateUnclaimedCampaignPreflightNote(currentCampaign, note)
          break
        }
        // "Chạy cùng lúc" (V670): chiến dịch phải chờ chiến dịch đang chạy ở làn riêng (cùng loại / chung thao tác): hàng đợi chính giữ thứ
        // tự lịch, chờ lượt quét sau (anh chốt 26/11). Chỉ xảy ra khi có chiến dịch tích "Chạy cùng lúc" đang chạy.
        if (engineResult?.reason === 'parallel_wait') break
        if (!this.running) break
        continue
      }
      // "Chạy cùng lúc" (V670): làn riêng đang giữ tài khoản ("đang chạy") thì claim của bộ cũ từ chối (aka_agent_claim_campaign_runtime_checked
      // đòi tài khoản "chờ xử lý"): bỏ qua, khỏi đọc DB; bộ cũ chạy khi các làn riêng xong. Không ai tích thì không có làn riêng nào.
      if (this.hasActiveLaneRun(account.id)) continue
      // Hàng đợi mở cho tài khoản "đang chạy" không do máy này (staleRunningAccount.ts) chỉ để engine hỏi DB: không chạy bộ cũ.
      if (account.status === 'đang chạy') continue
      this.runtimeCampaignByAccount.set(account.id, currentCampaign.id)
      this.legacyRunAccounts.add(account.id)
      let outcome: Awaited<ReturnType<typeof this.executeCampaign>>
      try {
        outcome = await this.executeCampaign(account, currentCampaign)
      } finally {
        this.legacyRunAccounts.delete(account.id)
        if (this.runtimeCampaignByAccount.get(account.id) === currentCampaign.id) this.runtimeCampaignByAccount.delete(account.id)
      }
      if (outcome === 'concurrency_wait') break
      if (this.boundaryStoppedAccountQueues.delete(account.id) || this.hasFailedAccountRun(account.id)) break
      if (!this.activeCampaignRunUnits.has(campaign.id)) {
        this.webEnrichment?.campaignFinished(account.id)
        completedCampaignId = campaign.id
      }
    }
    // At queue exit, only the existing scheduler tick may offer optional work
    // using a fresh account snapshot. A stopped/denied run is not a handoff.
  }

  private async browseAfterCampaign(account: AutoAccount, completedCampaignId?: number): Promise<void> {
    if (completedCampaignId === undefined || !this.running || this.boundaryStoppedAccountQueues.has(account.id)
      || this.hasFailedAccountRun(account.id) || this.activeCampaignRunUnits.has(completedCampaignId)) return
    // The caller reuses its existing account read AFTER the previous campaign
    // and cleanup. Never reuse the account captured before executeCampaign.
    await this.webEnrichment?.tryRun(account, false)
  }

  private async browseAfterEmptyRandomPlan(account: AutoAccount, revision: number): Promise<void> {
    // A scheduled campaign is not necessarily runnable. Only a confirmed empty
    // plan may offer this due slot; never remember an idle result for later ticks.
    if (!this.running || this.boundaryStoppedAccountQueues.has(account.id)
      || this.hasFailedAccountRun(account.id) || !this.webEnrichment?.canRun(account, false)) return
    try {
      const controller = new AbortController()
      let liveAccount: AutoAccount | null
      try {
        // The planner may have waited on IO. Refresh only for a due, cache-ready
        // browsing slot, using the existing client and a bounded, abortable read.
        liveAccount = await this.withTimeout(this.supabase.getAccount(account.id, controller.signal),
          5_000, 'Timeout xác minh tài khoản trước khi lướt web')
      } finally { controller.abort() }
      if (!this.running || this.boundaryStoppedAccountQueues.has(account.id) || this.hasFailedAccountRun(account.id)
        || !liveAccount?.facebookRandomRunEnabled || liveAccount.facebookRandomRunRevision !== revision) return
      await this.webEnrichment?.tryRun(liveAccount, false)
    } catch {
      // Optional work must not enter campaign error handling or hold the queue.
    }
  }

  private shouldProcessAccountForRuntime(account: AutoAccount): boolean {
    const isZaloAccount = String(account.flatformType || '').trim().toLowerCase() === 'zalo'
    if (isZaloAccount && this.zaloRuntimeStopRequested) return false
    if (this.runtimeTarget === 'server') {
      return isZaloAccount && account.isZaloServer === true && !account.isZaloShowWeb
    }
    return !isZaloAccount || account.isZaloServer !== true
  }

  private isRealtimeCampaignDisabledForRuntime(account: AutoAccount, campaign: Campaign): boolean {
    return this.runtimeTarget === 'desktop'
      && account.flatformType === 'zalo'
      && account.isZaloShowWeb === true
      && campaign.actionId === ZALO_MESSAGE_GROUP_REALTIME_ACTION_ID
  }

  private isSmsAccount(account: AutoAccount): boolean {
    return String(account.flatformType || '').trim().toLowerCase() === 'sms'
  }

  private async refreshDueMobileManagedCampaignLimitNotes(account: AutoAccount, dbNow: string): Promise<void> {
    const campaigns = await this.supabase.getDueMobileManagedCampaignsForLimitCheck(account.id, dbNow)
    for (const campaign of campaigns) {
      try {
        await this.refreshMobileManagedCampaignLimitNote(account, campaign)
      } catch (err) {
        console.error(`Failed to refresh mobile-managed campaign limit note for campaign ${campaign.id}:`, err)
      }
    }
  }

  private async refreshMobileManagedCampaignLimitNote(account: AutoAccount, campaign: Campaign): Promise<void> {
    if (!MOBILE_MANAGED_SMS_ACTION_IDS.has(campaign.actionId)) return

    try {
      await ensureCurrentUserCanUseCampaignAction(campaign.actionId)
    } catch (err) {
      await this.updateCampaignPreflightNote(campaign, err instanceof Error ? err.message : String(err))
      return
    }

    const action = await this.supabase.getCampaignAction(campaign.actionId)
    if (!action) {
      await this.updateCampaignPreflightNote(campaign, 'Không tìm thấy loại chiến dịch')
      return
    }

    const executableActionDescriptors = this.getCampaignExecutableActionDescriptors(campaign, action)
    const quotaActionDescriptors = this.getCampaignActionDescriptors(campaign, action)

    const disabledStatus = await this.checkActionDisabled(account, executableActionDescriptors)
    if (disabledStatus && !disabledStatus.ok) {
      await this.updateCampaignPreflightNote(campaign, await this.buildLimitPreflightNote(disabledStatus))
      return
    }

    const limitStatus = await this.checkActionLimits(
      account,
      campaign,
      quotaActionDescriptors,
      campaign.extraSettings?.actionLimits
    )
    if (limitStatus && !limitStatus.ok) {
      await this.updateCampaignPreflightNote(campaign, await this.buildLimitPreflightNote(limitStatus))
      return
    }

    if (this.isLimitNoteText(campaign.note)) {
      await this.updateCampaignAndBroadcast(campaign.id, { note: null })
    }
  }

  private isLimitNoteText(note: string | null | undefined): boolean {
    const text = String(note || '').trim().toLowerCase()
    if (!text) return false
    return text.includes('giới hạn') || text.includes('tạm nghỉ')
  }

  /**
   * Handle post-campaign completion. Recurring schedule maintenance runs after
   * login / day change; completion itself should not move weekly/monthly dates.
   */
  private async transitionCampaignToCompleted(
    campaign: Campaign,
    note?: string | null
  ): Promise<boolean> {
    await this.restoreFacebookPageIdentity(campaign.id)
    if (campaign.dataTargetSourceMode === 'data_group') {
      const finalized = await this.supabase.finalizeDataGroupCampaign(
        campaign.id,
        note,
        this.dataGroupRuntimeContext()
      )
      const updated = await this.supabase.getCampaign(campaign.id)
      if (!updated) throw new Error('Không tìm thấy chiến dịch Nhóm data sau khi finalize atomic.')
      this.broadcastCampaignUpdate(updated)
      return finalized.completed && updated.status === 'hoàn thành'
    }

    if (this.claimedServerZaloCampaignIds.has(campaign.id)) {
      const { finalized, campaign: updated } = await this.finalizeClaimedServerZaloCampaign(
        campaign.id,
        note
      )
      this.broadcastCampaignUpdate(updated)
      if (updated.status === 'hoàn thành') return true
      await this.finishServerZaloFinalizationBoundary(campaign, finalized)
      return false
    }

    const finalized = await this.supabase.finalizeCampaign(campaign.id, note)
    const updated = await this.supabase.getCampaign(campaign.id)
    if (!updated) throw new Error('Không tìm thấy chiến dịch sau khi finalize pending-input guard.')
    this.broadcastCampaignUpdate(updated)
    if (finalized.reason === 'pending_input_remaining') {
      await this.logCampaignProgress(
        campaign,
        `⏳ Phát hiện ${finalized.pendingInputCount} data mới đang chờ xử lý; chiến dịch chưa hoàn thành.`
      )
    }
    return finalized.completed && updated.status === 'hoàn thành'
  }

  private async getDatabaseBusinessNow(): Promise<Date> {
    const clock = await this.supabase.getRuntimeClock()
    const now = new Date(clock.dbNow)
    if (!Number.isFinite(now.getTime())) throw new Error('DB runtime clock is invalid')
    return now
  }

  private requiresDataGroupHardEndCheck(campaign: Campaign): boolean {
    return campaign.dataTargetSourceMode === 'data_group' && Boolean(campaign.scheduleEndDate)
  }

  private isDataGroupCampaignHardEnded(campaign: Campaign, now: Date): boolean {
    if (campaign.dataTargetSourceMode !== 'data_group' || !campaign.scheduleEndDate) return false
    const hardEndAt = new Date(campaign.scheduleEndDate).getTime()
    return !Number.isNaN(hardEndAt) && now.getTime() >= hardEndAt
  }

  /**
   * Campaign forms store scheduleEndDate at 23:59:59 of the selected date, so
   * the next daily maintenance boundary is sufficient to close expired sources.
   * Keep this out of every scheduler tick; callers run it once per maintained
   * staff/runtime/date after the old-day durable barrier has opened.
   */
  async sweepExpiredDataGroupCampaignsForMaintenance(): Promise<void> {
    const batchSize = 200
    // A bounded loop drains ordinary backlogs in one tick without letting a very
    // large tenant monopolize the scheduler forever.
    for (let batch = 0; batch < 5; batch += 1) {
      const finalized = await this.supabase.finalizeExpiredDataGroupCampaigns(
        batchSize,
        this.dataGroupRuntimeContext()
      )
      for (const item of finalized) {
        const campaign = await this.supabase.getCampaign(item.campaignId)
        if (campaign) this.broadcastCampaignUpdate(campaign)
        if (item.result.completed === true) {
          await this.logCampaignProgress(item.campaignId, `⏹ ${DATA_GROUP_HARD_END_NOTE}`)
        }
      }
      if (finalized.length < batchSize) break
    }
  }

  private dataGroupRuntimeContext(): {
    runtimeTarget: CampaignSchedulerRuntimeTarget
    runtimeModeRevision: string | null
  } {
    const runtimeModeRevision = typeof this.runtimeModeRevision === 'function'
      ? this.runtimeModeRevision()
      : this.runtimeModeRevision
    return {
      runtimeTarget: this.runtimeTarget,
      runtimeModeRevision: String(runtimeModeRevision || '').trim() || null
    }
  }

  /**
   * Close and settle an expired Data Group campaign through its atomic DB
   * finalizer. Returning true means callers must not start another target,
   * even when the finalizer observed an already-running target and therefore
   * could not complete the campaign in this pass.
   */
  private async finalizeDataGroupCampaignAtHardEnd(
    campaign: Campaign,
    businessNow?: Date
  ): Promise<boolean> {
    if (!this.requiresDataGroupHardEndCheck(campaign)) return false
    const now = businessNow || await this.getDatabaseBusinessNow()
    if (!this.isDataGroupCampaignHardEnded(campaign, now)) return false
    const completed = await this.transitionCampaignToCompleted(campaign, DATA_GROUP_HARD_END_NOTE)
    if (completed) {
      await this.logCampaignProgress(campaign, `⏹ ${DATA_GROUP_HARD_END_NOTE}`)
    }
    return true
  }

  private async handleCampaignCompletion(campaign: Campaign): Promise<void> {
    await this.restoreFacebookPageIdentity(campaign.id)
    // A live data-group source is an intake subscription, not a finite snapshot.
    // The DB finalizer atomically rechecks raced input, source stop/delete and hard end.
    if (campaign.dataTargetSourceMode === 'data_group') {
      const completed = await this.transitionCampaignToCompleted(campaign)
      if (completed) {
        await this.logCampaignProgress(campaign, `✅ Hoàn thành chiến dịch "${campaign.name}"`)
      } else {
        await this.logCampaignProgress(campaign, `⏳ Chiến dịch "${campaign.name}" đang chờ data mới từ Nhóm data`)
      }
      return
    }

    // Check end date
    const now = await this.getDatabaseBusinessNow()
    if (await this.handleZaloRealtimeGroupCompletion(campaign, now)) {
      return
    }

    if (campaign.scheduleEndDate) {
      const endDate = new Date(campaign.scheduleEndDate)
      if (now >= endDate) {
        const completed = await this.transitionCampaignToCompleted(campaign)
        if (completed) {
          await this.logCampaignProgress(campaign, `✅ Hoàn thành chiến dịch "${campaign.name}" (hết ngày kết thúc)`)
        }
        return
      }
    }

    if (await this.handleMultiDailyTimeSlotAfterCompletion(campaign, now)) {
      return
    }

    if (await this.handleZaloShareRepeatAfterCompletion(campaign, now)) {
      return
    }

    if (await this.handleCampaignRepeatAfterCompletion(campaign, now)) {
      return
    }

    if (await this.handleRerunAfterCompletion(campaign, now)) {
      return
    }

    if (await this.handleRecurringRefreshAfterCompletion(campaign, now)) {
      return
    }

    const completed = await this.transitionCampaignToCompleted(campaign)
    if (completed) {
      await this.logCampaignProgress(campaign, `✅ Hoàn thành chiến dịch "${campaign.name}"`)
    }
  }

  /**
   * Lịch tuần / tháng có "làm mới data": chạy xong danh sách trong ngày thì không "hoàn thành" mà đặt lại data (trừ "tạm dừng") và
   * hẹn ngày chạy kế (anh duyệt 24/11/2026). Trước đó chiến dịch hiện "✅ Hoàn thành" mỗi ngày tới lượt bảo trì lịch của ngày chạy kế,
   * khách tưởng chiến dịch đã kết thúc. Engine v2 làm cùng việc trong finish_campaign_v2 (V650). Bỏ qua: up tin, sinh nhật, đề xuất
   * kết bạn, huỷ lời mời (bảo trì lịch có cách riêng); Zalo Server đang giữ lượt mà không phải nhắn bạn bè / nhắn nhóm (RPC chuyển lượt
   * của Server chỉ nhận hai loại đó). Ngày chạy kế quá ngày kết thúc / không tính được thì hoàn thành như cũ.
   */
  private async handleRecurringRefreshAfterCompletion(campaign: Campaign, now: Date): Promise<boolean> {
    if (!isRecurringRefreshCampaign(campaign) || isPostBumpTargetCampaign(campaign)) return false
    if (campaign.actionId === ZALO_MESSAGE_BIRTHDAY_ACTION_ID ||
      campaign.actionId === ZALO_MESSAGE_FRIEND_RECOMMENDATION_ACTION_ID ||
      campaign.actionId === ZALO_CANCEL_SENT_FRIEND_REQUEST_ACTION_ID) return false
    const isClaimedServerZalo = this.runtimeTarget === 'server' &&
      this.claimedServerZaloCampaignIds.has(campaign.id) &&
      this.claimedServerZaloAccountIds.has(campaign.accountId) &&
      String(campaign.actionId || '').trim().toLowerCase().startsWith('zalo_')
    if (isClaimedServerZalo &&
      campaign.actionId !== ZALO_MESSAGE_FRIEND_ACTION_ID && campaign.actionId !== ZALO_MESSAGE_GROUP_ACTION_ID) return false

    const nextSchedule = this.supabase.resolveNextRecurringRun(campaign, now)
    if (!nextSchedule) return false
    // Không có dòng data nào: chỉ chiến dịch Facebook không cần data (trang cá nhân, newsfeed…) mới hẹn lượt kế; loại khác hoàn thành
    // như engine v2 (finish_campaign_v2 bước 6) để hai nơi chạy giống nhau.
    const actionId = String(campaign.actionId || '')
    if ((!actionId.startsWith('facebook_') || actionId === 'facebook_page_post') &&
      (await this.supabase.listCampaignInputData(campaign.id)).every(detail => detail.isDelete)) return false

    return this.rescheduleCompletedCampaignPass(campaign, now, nextSchedule, {
      emptyDataSuffix: 'ở ngày chạy kế tiếp',
      scheduledLog: `⏳ Đã hoàn thành lượt chạy và hẹn chạy lại chiến dịch "${campaign.name}" lúc ${this.formatVietnamDateTime(nextSchedule)}`
    })
  }

  private async handleZaloRealtimeGroupCompletion(campaign: Campaign, now: Date): Promise<boolean> {
    if (!this.isZaloRealtimeGroupCampaign(campaign)) return false

    const details = await this.supabase.listCampaignInputData(campaign.id)
    let earliestFutureInputSchedule: Date | null = null
    let hasPendingDueInput = false

    for (const detail of details) {
      if (detail.status !== 'chờ xử lý') continue
      const futureSchedule = this.getFutureInputSchedule(detail, now)
      if (futureSchedule) {
        if (!earliestFutureInputSchedule || futureSchedule.getTime() < earliestFutureInputSchedule.getTime()) {
          earliestFutureInputSchedule = futureSchedule
        }
      } else {
        hasPendingDueInput = true
      }
    }

    if (hasPendingDueInput) {
      await this.updateCampaignAndBroadcast(campaign.id, {
        status: 'chờ xử lý',
        schedule: now.toISOString(),
        note: null
      })
      return true
    }

    if (earliestFutureInputSchedule) {
      await this.deferCampaignUntilFutureInput(campaign, earliestFutureInputSchedule)
      return true
    }

    if (this.isZaloRealtimeReceivingWindowActive(campaign, now)) {
      const nextSchedule = this.getZaloRealtimeWaitSchedule(campaign, now)
      await this.updateCampaignAndBroadcast(campaign.id, {
        status: 'chờ xử lý',
        schedule: nextSchedule.toISOString(),
        note: null
      })
      await this.logCampaignProgress(campaign, `⏳ Chiến dịch "${campaign.name}" tiếp tục chờ data theo thời gian thực từ group Zalo`)
      return true
    }

    const completed = await this.transitionCampaignToCompleted(
      campaign,
      'Chiến dịch đã hết ngày nhận data theo thời gian thực và không còn data chờ chạy'
    )
    if (completed) {
      await this.logCampaignProgress(campaign, `✅ Hoàn thành chiến dịch "${campaign.name}" (hết ngày nhận data theo thời gian thực)`)
    }
    return true
  }

  private async handleMultiDailyTimeSlotAfterCompletion(campaign: Campaign, now: Date): Promise<boolean> {
    if (
      !MULTI_DAILY_TIME_SLOT_ACTION_IDS.has(campaign.actionId) ||
      campaign.extraSettings?.multiDailyTimeSlotsEnabled !== true
    ) {
      return false
    }

    const slots = this.normalizeMultiDailyTimeSlots(campaign.extraSettings.multiDailyTimeSlots)
    if (slots.length < 2) return false

    const currentSchedule = campaign.schedule ? new Date(campaign.schedule) : null
    if (!currentSchedule || Number.isNaN(currentSchedule.getTime()) || !this.isSameVietnamDay(currentSchedule, now)) {
      return false
    }

    const currentParts = this.getVietnamDateTimeParts(currentSchedule)
    const currentSlotMinute = currentParts.hour * 60 + currentParts.minute
    let nextSlot = ''
    let nextSchedule: Date | null = null

    for (const slot of slots) {
      const slotMinute = this.getTimeSlotMinute(slot)
      if (slotMinute <= currentSlotMinute) continue

      const candidate = this.withVietnamTimeSlot(currentSchedule, slot)
      if (!candidate || candidate.getTime() <= now.getTime()) continue

      nextSlot = slot
      nextSchedule = candidate
      break
    }

    if (!nextSchedule) {
      const completed = await this.transitionCampaignToCompleted(campaign)
      if (completed) {
        await this.logCampaignProgress(campaign, `✅ Hoàn thành chiến dịch "${campaign.name}" (không còn khung giờ chạy trong hôm nay)`)
      }
      return true
    }

    if (this.isAtOrAfterCampaignDispatchCutoff(nextSchedule, campaign.dailyStopTime)) {
      const completed = await this.transitionCampaignToCompleted(campaign)
      if (completed) {
        await this.logCampaignProgress(
          campaign,
          `✅ Hoàn thành chiến dịch "${campaign.name}" (khung giờ ${nextSlot} vượt quá giờ dừng trong ngày)`
        )
      }
      return true
    }

    return this.rescheduleCompletedCampaignPass(campaign, now, nextSchedule, {
      emptyDataSuffix: 'ở khung giờ tiếp theo',
      scheduledLog: `⏳ Đã hoàn thành lượt chạy và hẹn chạy lại chiến dịch "${campaign.name}" ở khung giờ ${nextSlot} (${this.formatVietnamDateTime(nextSchedule)})`
    })
  }

  /**
   * Phần chung của "nhiều khung giờ" và "gửi lặp lại sau mỗi x phút": lượt chạy vừa xong, hẹn lượt kế tiếp lúc
   * `nextSchedule`. Còn data đến lịch hoặc data hẹn giờ thì chạy nốt trước; không còn gì để chạy lại thì hoàn thành;
   * còn lại đặt lại data (trừ data tạm dừng) và đưa chiến dịch về chờ xử lý. Luôn trả true.
   */
  private async rescheduleCompletedCampaignPass(
    campaign: Campaign,
    now: Date,
    nextSchedule: Date,
    labels: { emptyDataSuffix: string; scheduledLog: string }
  ): Promise<boolean> {
    const details = await this.supabase.listCampaignInputData(campaign.id)
    // Inputs can arrive after the executor's snapshot. Keep the current slot
    // while due work remains; resetting it here would postpone unsent data.
    if (details.some(detail => !detail.isDelete && detail.status === 'chờ xử lý' &&
      !this.getFutureInputSchedule(detail, now))) {
      await this.updateRunningCampaignAndBroadcast(campaign.id, {
        status: 'chờ xử lý',
        note: 'Còn data đã đến lịch, chiến dịch sẽ tiếp tục xử lý.'
      })
      return true
    }
    // Finish pending input schedules before starting another full daily slot.
    // This includes future inputs that were absent from the executor's snapshot.
    let earliestFutureInputSchedule: Date | null = null
    for (const detail of details) {
      if (detail.isDelete || detail.status !== 'chờ xử lý') continue
      const scheduledAt = this.getFutureInputSchedule(detail, now)
      if (scheduledAt && (!earliestFutureInputSchedule || scheduledAt < earliestFutureInputSchedule)) {
        earliestFutureInputSchedule = scheduledAt
      }
    }
    if (earliestFutureInputSchedule) {
      const schedule = earliestFutureInputSchedule.toISOString()
      const updated = await this.updateRunningCampaignAndBroadcast(campaign.id, {
        status: 'chờ xử lý',
        schedule,
        note: null
      })
      if (updated.status === 'chờ xử lý' && updated.schedule &&
        new Date(updated.schedule).getTime() === earliestFutureInputSchedule.getTime()) {
        await this.logCampaignProgress(campaign, `⏳ Hẹn chạy tiếp chiến dịch lúc ${this.formatVietnamDateTime(earliestFutureInputSchedule)}`)
      }
      return true
    }
    const resettableCount = details.filter(detail => !detail.isDelete && detail.status !== 'tạm dừng').length
    if (details.length > 0 && resettableCount === 0) {
      const completed = await this.transitionCampaignToCompleted(campaign)
      if (completed) {
        await this.logCampaignProgress(campaign, `✅ Hoàn thành chiến dịch "${campaign.name}" (không có data cần chạy lại ${labels.emptyDataSuffix})`)
      }
      return true
    }
    if (campaign.actionId === PAGE_POST_ACTION_ID && details.length === 0) {
      const completed = await this.transitionCampaignToCompleted(campaign)
      if (completed) {
        await this.logCampaignProgress(campaign, `✅ Hoàn thành chiến dịch "${campaign.name}" (không có page cần chạy lại ${labels.emptyDataSuffix})`)
      }
      return true
    }
    if (
      (campaign.actionId === ZALO_MESSAGE_FRIEND_ACTION_ID || campaign.actionId === ZALO_MESSAGE_GROUP_ACTION_ID) &&
      details.length === 0
    ) {
      const completed = await this.transitionCampaignToCompleted(campaign)
      if (completed) {
        await this.logCampaignProgress(campaign, `✅ Hoàn thành chiến dịch "${campaign.name}" (không có data cần chạy lại ${labels.emptyDataSuffix})`)
      }
      return true
    }

    const isClaimedServerZalo = this.runtimeTarget === 'server' &&
      this.claimedServerZaloCampaignIds.has(campaign.id) &&
      this.claimedServerZaloAccountIds.has(campaign.accountId) &&
      String(campaign.actionId || '').trim().toLowerCase().startsWith('zalo_')

    if (isClaimedServerZalo) {
      const advanced = await this.supabase.advanceZaloServerMultiDailySlot(
        campaign.id,
        campaign.accountId,
        nextSchedule.toISOString()
      )
      if (!advanced.ok) {
        const account = await this.supabase.getAccount(campaign.accountId)
        if (!account) {
          throw new Error(`Không tìm thấy tài khoản khi chuyển khung giờ Zalo Server (${advanced.reason}).`)
        }

        if (advanced.reason === 'runtime_control_paused') {
          this.latchServerZaloPause(campaign.id, advanced.campaignStatus, advanced.accountStatus)
          await this.completePauseAtBoundary(account, campaign)
          return true
        }

        const control = await this.getServerZaloBoundaryReason(account, campaign)
        if (control.paused) {
          await this.completePauseAtBoundary(account, campaign)
          return true
        }
        if (control.hardStopReason) {
          await this.stopCampaignForAccountCondition(account, campaign, control.hardStopReason)
          await this.releaseRunningAccount(account.id)
          return true
        }
        throw new Error(`Không thể chuyển khung giờ Zalo Server (${advanced.reason}).`)
      }

      const updated = await this.supabase.getCampaign(campaign.id)
      if (updated) this.broadcastCampaignUpdate(updated)
    } else {
      if (resettableCount > 0) {
        await this.supabase.resetCampaignInputDataForRerun(campaign.id)
      }
      await this.updateCampaignAndBroadcast(campaign.id, {
        status: 'chờ xử lý',
        schedule: nextSchedule.toISOString(),
        note: null
      })
    }
    await this.logCampaignProgress(campaign, labels.scheduledLog)
    return true
  }

  /**
   * "Gửi lặp lại sau mỗi x phút" (nhắn bạn bè/nhóm Zalo đang gửi dạng chia sẻ): gửi xong toàn bộ danh sách thì hẹn
   * gửi lại sau x phút, tính từ lúc hoàn thành lượt này. Lượt kế tiếp sang ngày mới hoặc chạm giờ dừng thì hoàn thành
   * chiến dịch như khung giờ cuối của "nhiều khung giờ". Hợp đồng: src/shared/zaloShareRepeat.ts.
   */
  private async handleZaloShareRepeatAfterCompletion(campaign: Campaign, now: Date): Promise<boolean> {
    const extra = campaign.extraSettings
    if (extra?.zaloShareRepeatEnabled !== true) return false
    if (
      !supportsZaloShareRepeat(campaign.actionId, extra.zaloMessageSendMode, campaign.dataTargetSourceMode) ||
      extra.multiDailyTimeSlotsEnabled === true ||
      isRecentDeliveryCooldownEnabled(campaign.actionId, extra)
    ) {
      return false
    }
    const minutes = parseZaloShareRepeatMinutes(extra.zaloShareRepeatAfterMinutes)
    if (minutes === null) return false

    const nextSchedule = new Date(now.getTime() + minutes * 60 * 1000)
    // Như handleRerunAfterCompletion: lượt lặp thuộc ngày Việt Nam của lượt đã nhận; không tự mở lại sang ngày
    // mới trước khi bước cập nhật lịch đầu ngày chạy.
    const claimedVietnamDateKey = this.campaignRunBoundaries.get(campaign.id)?.claimedVietnamDateKey
    const leavesClaimedVietnamDay = Boolean(
      claimedVietnamDateKey &&
      this.getVietnamDateKey(nextSchedule) !== claimedVietnamDateKey
    )
    if (leavesClaimedVietnamDay || !this.isSameVietnamDay(nextSchedule, now)) {
      const completed = await this.transitionCampaignToCompleted(campaign)
      if (completed) {
        await this.logCampaignProgress(
          campaign,
          `✅ Hoàn thành chiến dịch "${campaign.name}" (lượt gửi lặp kế tiếp đã sang ngày mới)`
        )
      }
      return true
    }

    if (this.isAtOrAfterCampaignDispatchCutoff(nextSchedule, campaign.dailyStopTime)) {
      const completed = await this.transitionCampaignToCompleted(campaign)
      if (completed) {
        await this.logCampaignProgress(
          campaign,
          `✅ Hoàn thành chiến dịch "${campaign.name}" (lượt gửi lặp kế tiếp vượt quá giờ dừng trong ngày)`
        )
      }
      return true
    }

    return this.rescheduleCompletedCampaignPass(campaign, now, nextSchedule, {
      emptyDataSuffix: 'ở lượt gửi lặp kế tiếp',
      scheduledLog: `⏳ Đã gửi xong lượt này, hẹn gửi lặp lại chiến dịch "${campaign.name}" lúc ${this.formatVietnamDateTime(nextSchedule)}`
    })
  }

  /**
   * "Lặp lại sau khi chạy xong" (V561, docs/CAMPAIGN_REPEAT_V561.md): chiến dịch lịch Hàng ngày chạy hết danh sách thì hẹn chạy
   * lại sau x phút / giờ / ngày, tới khi đủ số lượt tối đa hoặc tới ngày kết thúc. DB đếm lượt và tính giờ lượt kế
   * (aka_agent_campaign_repeat_decide_v1); ở đây chỉ gọi khi lượt này thật sự chạy hết và còn data để chạy lại, rồi đặt lại data
   * và hẹn lịch bằng phần chung với "nhiều khung giờ". Lượt kế có thể ở ngày sau: lịch tương lai không bị bước cập nhật lịch đầu
   * ngày đụng tới.
   *
   * Bộ chạy trên App Server (runtimeTarget 'server') không gọi: hàm chuyển lượt của Zalo Server chỉ nhận nhắn bạn bè / group, nên
   * chiến dịch hoàn thành như thường và bộ quét dự phòng trong DB mở lại. DB chưa có V561 hoặc lỗi gọi hàm: hoàn thành như
   * thường (bộ quét vẫn mở lại nếu chiến dịch đã đăng ký lặp).
   */
  private async handleCampaignRepeatAfterCompletion(campaign: Campaign, now: Date): Promise<boolean> {
    const extra = campaign.extraSettings
    if (extra?.repeatAfterCompletionEnabled !== true || this.runtimeTarget === 'server') return false
    if (extra.multiDailyTimeSlotsEnabled === true) return false
    const units = campaignRepeatUnits(campaign.actionId, {
      zaloMessageSendMode: extra.zaloMessageSendMode,
      dataTargetSourceMode: campaign.dataTargetSourceMode,
      scheduleType: campaign.scheduleType || 'daily'
    })
    if (units.length === 0) return false

    const details = (await this.supabase.listCampaignInputData(campaign.id)).filter(detail => !detail.isDelete)
    // Còn data chờ (mới thêm giữa lượt) thì lượt này chưa xong: để bước hoàn thành thường xử lý, không đếm lượt.
    if (details.some(detail => detail.status === 'chờ xử lý')) return false
    const resettableCount = details.filter(detail => detail.status !== 'tạm dừng').length
    // Không còn data để chạy lại thì không lặp; riêng đăng trang cá nhân và lướt newsfeed chạy không cần data.
    if (details.length > 0 ? resettableCount === 0 : !CAMPAIGN_REPEAT_NO_DATA_ACTIONS.includes(campaign.actionId)) return false

    let decision: Awaited<ReturnType<SupabaseService['decideCampaignRepeat']>>
    try {
      decision = await this.supabase.decideCampaignRepeat(campaign.id)
    } catch (error) {
      console.warn('[CampaignScheduler] campaign repeat decision failed:', campaign.id, error)
      return false
    }
    if (!decision?.ok || decision.enabled !== true) return false

    if (decision.repeat !== true || !decision.next) {
      const reason = decision.reason === 'max_runs' && Number.isInteger(decision.maxRuns)
        ? ` (đã chạy đủ ${decision.maxRuns} lượt)`
        : decision.reason === 'end_date' ? ' (lượt lặp kế tiếp đã qua ngày kết thúc)' : ''
      const completed = await this.transitionCampaignToCompleted(campaign)
      if (completed) {
        await this.logCampaignProgress(campaign, `✅ Hoàn thành chiến dịch "${campaign.name}"${reason}`)
      }
      return true
    }

    const nextSchedule = new Date(decision.next)
    if (Number.isNaN(nextSchedule.getTime())) return false
    return this.rescheduleCompletedCampaignPass(campaign, now, nextSchedule, {
      emptyDataSuffix: 'ở lượt lặp kế tiếp',
      scheduledLog: `⏳ Đã chạy xong lượt ${decision.run}/${decision.maxRuns}, hẹn chạy lại chiến dịch "${campaign.name}" lúc ${this.formatVietnamDateTime(nextSchedule)}`
    })
  }

  private async handleRerunAfterCompletion(campaign: Campaign, now: Date): Promise<boolean> {
    const supportsRerunAfterCompletion =
      campaign.actionId === FIND_DATA_GROUP_ACTION_ID ||
      campaign.actionId === FIND_DATA_SEARCH_ACTION_ID ||
      campaign.actionId === COMMENT_SEEDING_FEED_ACTION_ID ||
      campaign.actionId === NEWSFEED_INTERACTION_ACTION_ID
    if (
      !supportsRerunAfterCompletion ||
      campaign.extraSettings?.findDataRerunEnabled !== true
    ) {
      return false
    }

    const hours = this.normalizeFindDataRerunAfterHours(campaign.extraSettings.findDataRerunAfterHours)
    if (hours <= 0) return false

    const nextSchedule = new Date(now.getTime() + hours * 60 * 60 * 1000)

    // The rerun window belongs to the immutable Vietnam day assigned by the
    // top-level runtime claim. A unit may legally start before midnight and
    // finish after it; comparing only with the completion-time `now` would
    // incorrectly reopen a weekly/monthly campaign on the new day before
    // schedule maintenance can advance its recurrence. Keep the old `now`
    // comparison for the legacy/no-context path and for an interval which
    // itself crosses midnight.
    const claimedVietnamDateKey = this.campaignRunBoundaries.get(campaign.id)?.claimedVietnamDateKey
    const leavesClaimedVietnamDay = Boolean(
      claimedVietnamDateKey &&
      this.getVietnamDateKey(nextSchedule) !== claimedVietnamDateKey
    )
    if (leavesClaimedVietnamDay || !this.isSameVietnamDay(nextSchedule, now)) {
      const completed = await this.transitionCampaignToCompleted(campaign)
      if (completed) {
        await this.logCampaignProgress(
          campaign,
          `✅ Hoàn thành chiến dịch "${campaign.name}" (không hẹn chạy lại theo giờ qua ngày mới)`
        )
      }
      return true
    }

    if (this.isAtOrAfterCampaignDispatchCutoff(nextSchedule, campaign.dailyStopTime)) {
      const completed = await this.transitionCampaignToCompleted(campaign)
      if (completed) {
        await this.logCampaignProgress(
          campaign,
          `✅ Hoàn thành chiến dịch "${campaign.name}" (lượt chạy lại sau ${hours} giờ vượt quá giờ dừng trong ngày)`
        )
      }
      return true
    }

    if (campaign.actionId !== NEWSFEED_INTERACTION_ACTION_ID) {
      const details = await this.supabase.listCampaignInputData(campaign.id)
      const resettableCount = details.filter(detail => !detail.isDelete && detail.status !== 'tạm dừng').length
      if (resettableCount === 0) {
        const completed = await this.transitionCampaignToCompleted(campaign)
        if (completed) {
          await this.logCampaignProgress(campaign, `✅ Hoàn thành chiến dịch "${campaign.name}" (không có data cần chạy lại)`)
        }
        return true
      }

      await this.supabase.resetCampaignInputDataForRerun(campaign.id)
    }
    await this.updateCampaignAndBroadcast(campaign.id, {
      status: 'chờ xử lý',
      schedule: nextSchedule.toISOString(),
      note: null
    })
    await this.logCampaignProgress(
      campaign,
      `⏳ Đã hoàn thành lượt chạy và hẹn chạy lại chiến dịch "${campaign.name}" lúc ${this.formatVietnamDateTime(nextSchedule)}`
    )
    return true
  }

  private isNewsfeedDailyCampaign(campaign: Campaign): boolean {
    return campaign.actionId === NEWSFEED_INTERACTION_ACTION_ID && (campaign.scheduleType || 'daily') === 'daily'
  }

  private async completeNewsfeedDailyWithoutNextDay(campaign: Campaign, reason?: string): Promise<void> {
    const note = reason?.trim() || null
    const completed = await this.transitionCampaignToCompleted(campaign, note)
    const suffix = note ? ` (${note})` : ''
    if (completed) {
      await this.logCampaignProgress(campaign, `✅ Hoàn thành chiến dịch "${campaign.name}"${suffix}`)
    }
  }

  private async completeZaloBirthdayWithoutTargets(campaign: Campaign): Promise<void> {
    const message = 'Không có bạn bè sinh nhật hôm nay'
    const completed = await this.transitionCampaignToCompleted(campaign, message)
    await this.logCampaignProgress(campaign, `🎂 ${message}`)
    if (completed) {
      await this.logCampaignProgress(campaign, `✅ Hoàn thành chiến dịch "${campaign.name}"`)
    }
  }

  private async completeZaloFriendRecommendationWithoutTargets(campaign: Campaign, message: string): Promise<void> {
    const note = message || 'Không lấy được đề xuất Zalo để chạy'
    const completed = await this.transitionCampaignToCompleted(campaign, note)
    await this.logCampaignProgress(campaign, `⚠️ ${note}`)
    if (completed) {
      await this.logCampaignProgress(campaign, `✅ Hoàn thành chiến dịch "${campaign.name}"`)
    }
  }

  private getFutureInputSchedule(detail: CampaignInputData, now: Date): Date | null {
    if (!detail.schedule) return null
    const scheduledAt = new Date(detail.schedule)
    if (Number.isNaN(scheduledAt.getTime())) return null
    return scheduledAt.getTime() > now.getTime() ? scheduledAt : null
  }

  private formatVietnamDateTime(date: Date): string {
    return date.toLocaleString('vi-VN', {
      timeZone: 'Asia/Ho_Chi_Minh',
      hour12: false,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit'
    })
  }

  private normalizeFindDataRerunAfterHours(value: unknown): number {
    const parsed = Math.floor(Number(value))
    return Number.isFinite(parsed) && parsed >= 1 ? parsed : 0
  }

  private parseMultiDailyTimeSlot(value: string): string | null {
    const raw = value.trim().toLowerCase().replace(/\s+/g, '')
    if (!raw) return null

    const match = raw.match(/^(\d{1,2})(?::(\d{1,2})|h(\d{1,2})?|h)?$/)
    if (!match) return null

    const hour = Number(match[1])
    const minute = Number(match[2] ?? match[3] ?? 0)
    if (
      !Number.isInteger(hour) ||
      !Number.isInteger(minute) ||
      hour < 0 ||
      hour > 23 ||
      minute < 0 ||
      minute > 59
    ) {
      return null
    }

    return `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`
  }

  private normalizeMultiDailyTimeSlots(value: unknown): string[] {
    const slotMinutes = new Map<number, string>()
    String(value || '')
      .split(/[,\r\n]+/)
      .map(item => item.trim())
      .filter(Boolean)
      .forEach(item => {
        const slot = this.parseMultiDailyTimeSlot(item)
        if (!slot) return
        slotMinutes.set(this.getTimeSlotMinute(slot), slot)
      })

    return Array.from(slotMinutes.entries())
      .sort(([left], [right]) => left - right)
      .map(([, slot]) => slot)
  }

  private getTimeSlotMinute(slot: string): number {
    const [hour, minute] = slot.split(':').map(Number)
    return hour * 60 + minute
  }

  private withVietnamTimeSlot(day: Date, slot: string): Date | null {
    const [hour, minute] = slot.split(':').map(Number)
    if (
      !Number.isInteger(hour) ||
      !Number.isInteger(minute) ||
      hour < 0 ||
      hour > 23 ||
      minute < 0 ||
      minute > 59
    ) {
      return null
    }

    const parts = this.getVietnamDateTimeParts(day)
    const pad = (value: number) => String(value).padStart(2, '0')
    return new Date(`${parts.year}-${pad(parts.month)}-${pad(parts.day)}T${pad(hour)}:${pad(minute)}:00+07:00`)
  }

  private getVietnamDateTimeParts(date: Date): { year: number; month: number; day: number; hour: number; minute: number; second: number } {
    const parts = Object.fromEntries(
      new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Asia/Ho_Chi_Minh',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hourCycle: 'h23'
      })
        .formatToParts(date)
        .filter(part => part.type !== 'literal')
        .map(part => [part.type, part.value])
    ) as Record<string, string>

    return {
      year: Number(parts.year),
      month: Number(parts.month),
      day: Number(parts.day),
      hour: Number(parts.hour),
      minute: Number(parts.minute),
      second: Number(parts.second)
    }
  }

  private getVietnamDateKey(date: Date): string {
    const parts = this.getVietnamDateTimeParts(date)
    const pad = (value: number) => String(value).padStart(2, '0')
    return `${parts.year}-${pad(parts.month)}-${pad(parts.day)}`
  }

  private getVietnamBirthdayKey(date: Date): string {
    const parts = this.getVietnamDateTimeParts(date)
    const pad = (value: number) => String(value).padStart(2, '0')
    return `${pad(parts.day)}/${pad(parts.month)}`
  }

  private isSameVietnamDay(left: Date, right: Date): boolean {
    const leftParts = this.getVietnamDateTimeParts(left)
    const rightParts = this.getVietnamDateTimeParts(right)
    return (
      leftParts.year === rightParts.year &&
      leftParts.month === rightParts.month &&
      leftParts.day === rightParts.day
    )
  }

  private isAfterDailyStopTime(date: Date, dailyStopTime?: string | null): boolean {
    const stop = this.parseDailyStopTime(dailyStopTime)
    if (!stop) return false

    const parts = this.getVietnamDateTimeParts(date)
    if (parts.hour !== stop.hour) return parts.hour > stop.hour
    if (parts.minute !== stop.minute) return parts.minute > stop.minute
    return parts.second >= stop.second
  }

  private parseDailyStopTime(
    dailyStopTime?: string | null
  ): { hour: number; minute: number; second: number } | null {
    const match = String(dailyStopTime || '').trim().match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?$/)
    if (!match) return null

    const hour = Number(match[1])
    const minute = Number(match[2])
    const second = Number(match[3] || 0)
    if (
      !Number.isInteger(hour) ||
      !Number.isInteger(minute) ||
      !Number.isInteger(second) ||
      hour < 0 ||
      hour > 23 ||
      minute < 0 ||
      minute > 59 ||
      second < 0 ||
      second > 59
    ) {
      return null
    }
    return { hour, minute, second }
  }

  /**
   * Dispatch stops at the configured daily cutoff. Campaigns without one use
   * 23:59 Vietnam time as a mandatory drain window before date maintenance.
   */
  private isAtOrAfterCampaignDispatchCutoff(date: Date, dailyStopTime?: string | null): boolean {
    const configuredStop = this.parseDailyStopTime(dailyStopTime)
    if (configuredStop) {
      const configuredSeconds = configuredStop.hour * 3600 + configuredStop.minute * 60 + configuredStop.second
      if (configuredSeconds > 23 * 3600 + 59 * 60) {
        const parts = this.getVietnamDateTimeParts(date)
        return parts.hour === 23 && parts.minute >= 59
      }
      return this.isAfterDailyStopTime(date, dailyStopTime)
    }
    const parts = this.getVietnamDateTimeParts(date)
    return parts.hour === 23 && parts.minute >= 59
  }

  private createCampaignRunBoundary(
    campaign: Campaign,
    runtimeClaimToken: string,
    claimedVietnamDateKey: string
  ): CampaignRunBoundaryContext {
    const configuredStop = this.parseDailyStopTime(campaign.dailyStopTime)
    const configuredStopSeconds = configuredStop
      ? configuredStop.hour * 3600 + configuredStop.minute * 60 + configuredStop.second
      : Number.POSITIVE_INFINITY
    const stop = configuredStop && configuredStopSeconds <= 23 * 3600 + 59 * 60
      ? configuredStop
      : { hour: 23, minute: 59, second: 0 }
    const pad = (value: number) => String(value).padStart(2, '0')
    const cutoffAt = new Date(
      `${claimedVietnamDateKey}T${pad(stop.hour)}:${pad(stop.minute)}:${pad(stop.second)}+07:00`
    )
    if (!Number.isFinite(cutoffAt.getTime())) {
      throw new Error('Không thể xác định mốc dừng chạy theo ngày Việt Nam')
    }

    return {
      runtimeClaimToken,
      claimedVietnamDateKey,
      cutoffAtMs: cutoffAt.getTime(),
      cutoffLabel: `${pad(stop.hour)}:${pad(stop.minute)}${stop.second > 0 ? `:${pad(stop.second)}` : ''}`,
      kind: configuredStop ? 'configured_stop' : 'end_of_day_drain',
      boundaryLogged: false,
      maintenanceReconciledDateKey: null
    }
  }

  private checkCampaignRunBoundaryWithClock(
    context: CampaignRunBoundaryContext,
    clock: NonNullable<CampaignRunBoundaryCheck['clock']>
  ): CampaignRunBoundaryCheck {
    const dbNowMs = new Date(clock.dbNow).getTime()
    if (!Number.isFinite(dbNowMs)) throw new Error('DB runtime clock is invalid')
    return {
      reached:
        clock.vietnamDateKey !== context.claimedVietnamDateKey ||
        dbNowMs >= context.cutoffAtMs,
      context,
      clock,
      clockUnavailable: false
    }
  }

  private async checkCampaignRunBoundary(campaignId: number): Promise<CampaignRunBoundaryCheck | null> {
    const context = this.campaignRunBoundaries.get(campaignId)
    if (!context) return null
    try {
      const clock = await this.supabase.getRuntimeClock()
      return this.checkCampaignRunBoundaryWithClock(context, clock)
    } catch (error) {
      // A run must not start a new external side effect when the authoritative
      // clock cannot be verified. The already-running unit is never aborted;
      // callers only reach this check at a safe unit boundary.
      console.error(`Failed to verify run boundary for campaign ${campaignId}:`, error)
      return {
        reached: true,
        context,
        clock: null,
        clockUnavailable: true
      }
    }
  }

  private async stopCampaignAtRunBoundaryIfNeeded(
    account: AutoAccount,
    campaign: Campaign,
    knownCheck?: CampaignRunBoundaryCheck | null
  ): Promise<boolean> {
    const check = knownCheck || await this.checkCampaignRunBoundary(campaign.id)
    if (!check?.reached) return false
    return await this.yieldCampaignAtRunBoundary(account, campaign, check)
  }

  /**
   * Advisory DB guard used before expensive batch preparation. Every external
   * workflow still calls beginCampaignRunUnit at its true start point; that RPC
   * is the final token-bound linearization point.
   */
  private async stopCampaignBeforeNewUnitIfNeeded(
    account: AutoAccount,
    campaign: Campaign
  ): Promise<boolean> {
    const context = this.campaignRunBoundaries.get(campaign.id)
    if (!context) return false

    try {
      const result = await this.supabase.checkCampaignDailyBoundary(
        campaign.id,
        account.id,
        this.runtimeTarget,
        context.claimedVietnamDateKey
      )
      if (result.allowNewUnit) return false
      const isDailyBoundaryDue =
        result.reason === 'daily_stop_due' ||
        result.reason === 'daily_drain_due' ||
        result.reason === 'vietnam_day_changed' ||
        result.reason === 'runtime_control_paused'
      if (!isDailyBoundaryDue) {
        this.boundaryStoppedAccountQueues.add(account.id)
        if (
          result.reason === 'app_access_denied' ||
          result.reason === 'account_logged_out' ||
          result.reason === 'account_inactive' ||
          result.reason === 'account_deleted'
        ) {
          const reason = result.reason === 'app_access_denied'
          ? 'Quyền chạy chiến dịch của tài khoản đã bị thu hồi'
          : result.reason === 'account_logged_out'
            ? 'Tài khoản bị đăng xuất'
            : result.reason === 'account_inactive'
              ? 'Tài khoản đã ngừng hoạt động'
              : 'Tài khoản đã bị xoá'
          await this.stopCampaignForAccountCondition(account, campaign, reason)
          await this.releaseRunningAccount(account.id)
        } else if (result.reason === 'campaign_deleted' || result.reason === 'not_found') {
          await this.releaseRunningAccount(account.id)
        } else if (result.reason === 'runtime_not_owner' && account.flatformType === 'zalo') {
          if (this.runtimeTarget === 'server') {
            this.stopAcceptingNewZaloWork()
            if (!this.runtimeOwnershipLossReported) {
              this.runtimeOwnershipLossReported = true
              this.onRuntimeOwnershipLost?.()
            }
          } else {
            this.blockZaloRuntimeForRestart()
          }
        } else {
          this.sendLog(`⚠️ Chiến dịch "${campaign.name}" đã dừng trước lượt mới (${result.reason}).`)
        }
        return true
      }
      return await this.yieldCampaignAtRunBoundary(account, campaign, {
        reached: true,
        context,
        clock: {
          dbNow: result.dbNow,
          vietnamDateKey: result.vietnamDateKey
        },
        clockUnavailable: false
      })
    } catch (error) {
      // A failed yield already handed ownership to atomic cleanup; do not yield again.
      if (this.failedCampaignRuns.has(campaign.id)) throw error
      console.error(`Failed DB daily-boundary guard for campaign ${campaign.id}:`, error)
      return await this.yieldCampaignAtRunBoundary(account, campaign, {
        reached: true,
        context,
        clock: null,
        clockUnavailable: true
      })
    }
  }

  /**
   * Single soft-yield path for every executor. Status changes happen only
   * after the current target/batch has settled. Migration v231 owns the
   * atomic campaign/account transition, while pause requests are checked both
   * before and after that RPC so a user pause remains the final visible state.
   */
  private async yieldCampaignAtRunBoundary(
    account: AutoAccount,
    campaign: Campaign,
    check: CampaignRunBoundaryCheck
  ): Promise<boolean> {
    const hadPageIdentity = this.facebookPageIdentities?.has(campaign.id)
    await this.restoreFacebookPageIdentity(campaign.id)
    if (
      this.isCampaignPauseRequested(campaign.id) ||
      this.serverZaloPauseBoundaries.has(campaign.id)
    ) {
      this.boundaryStoppedAccountQueues.add(account.id)
      await this.completePauseAtBoundary(account, campaign)
      await this.reconcileMaintenanceAfterSettledRun(account, campaign, check.clock)
      return true
    }

    // The boundary is observed only between external units. Settle the last
    // durable unit lease first; the yield RPC deliberately refuses to move the
    // campaign/account while such a lease is still active.
    if (!await this.settleActiveCampaignRunUnit(account, campaign)) return true

    let result: Awaited<ReturnType<SupabaseService['yieldCampaignDailyBoundary']>>
    let yieldRetryLogged = false
    let unsettledUnitRetryLogged = false
    while (true) {
      try {
        result = await this.supabase.yieldCampaignDailyBoundary(
          campaign.id,
          account.id,
          this.runtimeTarget,
          check.context.runtimeClaimToken,
          check.context.claimedVietnamDateKey
        )
        if (result.reason !== 'unit_still_running') break
        this.boundaryStoppedAccountQueues.add(account.id)
        if (!unsettledUnitRetryLogged) {
          unsettledUnitRetryLogged = true
          this.sendLog(`⚠️ Chiến dịch "${campaign.name}" đang chờ lượt hiện tại ghi xong trước khi dừng.`)
        }
        if (!this.running) return true
        await new Promise(resolve => setTimeout(resolve, 2000))
      } catch (error) {
        // Migration v231 is mandatory for the new scheduler. Never replace
        // this CAS with a host-clock or non-atomic status fallback. Keep the
        // account run reserved and retry after connectivity returns so neither
        // a later target nor midnight maintenance can overtake this yield.
        this.boundaryStoppedAccountQueues.add(account.id)
        console.error(`Failed atomic daily-boundary yield for campaign ${campaign.id}:`, error)
        if (!yieldRetryLogged) {
          yieldRetryLogged = true
          this.sendLog('⚠️ Chưa thể dừng chiến dịch tại mốc ngày vì DB chưa phản hồi; đang chờ để thử lại và không mở lượt mới.')
        }
        if (!this.running) return true
        await new Promise(resolve => setTimeout(resolve, 2000))
      }
    }

    const resultClock: NonNullable<CampaignRunBoundaryCheck['clock']> = {
      dbNow: result.dbNow,
      vietnamDateKey: result.vietnamDateKey
    }
    check = { ...check, clock: resultClock, clockUnavailable: false }

    if (result.reason === 'boundary_not_due') {
      if (!hadPageIdentity) return false
      // The DB clock corrected an advisory boundary after we restored. End
      // this execution cleanly; the next queue pass starts a fresh Page scope.
      await this.updateCampaignAndBroadcast(campaign.id, { status: 'chờ xử lý' })
      await this.releaseRunningAccount(account.id)
      return true
    }

    this.boundaryStoppedAccountQueues.add(account.id)

    // A pause/control write which won the row lock is authoritative. The RPC
    // intentionally did not update campaign/account in this branch.
    if (result.reason === 'runtime_control_paused') {
      if (this.isCampaignPauseRequested(campaign.id)) {
        await this.completePauseAtBoundary(account, campaign)
        await this.reconcileMaintenanceAfterSettledRun(account, campaign, resultClock)
        return true
      }
      const currentCampaign = await this.supabase.getCampaign(campaign.id).catch(() => null)
      if (currentCampaign) this.broadcastCampaignUpdate(currentCampaign)
      if (result.campaignStatus === 'đang chạy' && result.accountStatus !== 'đang chạy') {
        if (this.isServerZaloCampaign(account, campaign)) {
          await this.completePauseAtBoundary(account, campaign)
        } else {
          await this.updateCampaignAndBroadcast(campaign.id, { status: 'chờ xử lý', note: null })
        }
      }
      await this.releaseRunningAccount(account.id)
      if (currentCampaign?.status === 'tạm dừng') this.pauseRequests.delete(campaign.id)
      await this.reconcileMaintenanceAfterSettledRun(account, campaign, resultClock)
      return true
    }

    if (this.isCampaignPauseRequested(campaign.id)) {
      // Desktop pause may have been requested while the atomic RPC was in
      // flight. Complete it after a successful boundary yield so pause remains
      // the final visible state.
      await this.completePauseAtBoundary(account, campaign)
      await this.reconcileMaintenanceAfterSettledRun(account, campaign, resultClock)
      return true
    }

    const yieldedToPending = result.ok
    if (result.ok) {
      const updatedCampaign = await this.supabase.getCampaign(campaign.id).catch(() => null)
      if (updatedCampaign) this.broadcastCampaignUpdate(updatedCampaign)
      try { this.mainWindow.webContents.send(IPC_EVENTS.ACCOUNT_STATUS_UPDATED) } catch {}
    } else {
      const currentCampaign = await this.supabase.getCampaign(campaign.id).catch(() => null)
      if (currentCampaign) this.broadcastCampaignUpdate(currentCampaign)

      if (
        result.reason === 'app_access_denied' ||
          result.reason === 'account_logged_out' ||
        result.reason === 'account_inactive' ||
        result.reason === 'account_deleted'
      ) {
        const reason = result.reason === 'app_access_denied'
          ? 'Quyền chạy chiến dịch của tài khoản đã bị thu hồi'
          : result.reason === 'account_logged_out'
          ? 'Tài khoản bị đăng xuất'
          : result.reason === 'account_inactive'
            ? 'Tài khoản đã ngừng hoạt động'
            : 'Tài khoản đã bị xoá'
        await this.stopCampaignForAccountCondition(account, campaign, reason)
        await this.releaseRunningAccount(account.id)
      } else if (result.reason === 'campaign_deleted' || result.reason === 'not_found') {
        await this.releaseRunningAccount(account.id)
      } else if (result.reason === 'runtime_not_owner') {
        if (account.flatformType === 'zalo') {
          if (this.runtimeTarget === 'server') {
            this.stopAcceptingNewZaloWork()
            if (!this.runtimeOwnershipLossReported) {
              this.runtimeOwnershipLossReported = true
              try {
                this.onRuntimeOwnershipLost?.()
              } catch (error) {
                console.error('Failed to notify Zalo Server ownership loss:', error)
              }
            }
          } else {
            this.blockZaloRuntimeForRestart()
          }
        }
      } else {
        // Unknown/invalid ownership results remain untouched for normal stale
        // run recovery. Never guess a replacement status outside the CAS RPC.
        this.sendLog(`⚠️ Chiến dịch "${campaign.name}" đã dừng trước lượt mới (${result.reason}).`)
      }
    }

    if (yieldedToPending && !check.context.boundaryLogged) {
      check.context.boundaryLogged = true
      const message = check.clockUnavailable
        ? '⏹ Không xác minh được giờ DB; đã dừng an toàn trước lượt tiếp theo.'
        : check.context.kind === 'configured_stop'
          ? `⏹ Đã đến giờ dừng ${check.context.cutoffLabel}; đã hoàn tất lượt hiện tại và không mở lượt mới.`
          : '⏹ Đã đến mốc dừng cuối ngày 23:59; đã hoàn tất lượt hiện tại và không mở lượt mới.'
      await this.logCampaignProgress(campaign, message).catch(() => {})
    }

    await this.reconcileMaintenanceAfterSettledRun(account, campaign, resultClock)
    return true
  }

  /**
   * Maintenance is released only after the old-day unit lease has settled.
   * A pass that began at 00:00 remains inside the DB gate while a 23:58 unit
   * finishes at 00:02, then observes the campaign's final visible state.
   */
  private async reconcileMaintenanceAfterSettledRun(
    account: AutoAccount,
    campaign: Campaign,
    knownClock?: CampaignRunBoundaryCheck['clock']
  ): Promise<void> {
    const context = this.campaignRunBoundaries.get(campaign.id)
    if (!context) return

    let clock = knownClock || null
    if (!clock) {
      try {
        clock = await this.supabase.getRuntimeClock()
      } catch (error) {
        console.error(`Failed to reconcile maintenance clock for campaign ${campaign.id}:`, error)
        return
      }
    }
    if (
      clock.vietnamDateKey === context.claimedVietnamDateKey ||
      context.maintenanceReconciledDateKey === clock.vietnamDateKey
    ) {
      return
    }

    let currentCampaign: Campaign | null
    let currentAccount: AutoAccount | null
    try {
      ;[currentCampaign, currentAccount] = await Promise.all([
        this.supabase.getCampaign(campaign.id),
        this.supabase.getAccount(account.id)
      ])
    } catch (error) {
      console.error(`Failed to verify settled state before daily maintenance for campaign ${campaign.id}:`, error)
      this.boundaryStoppedAccountQueues.add(account.id)
      return
    }
    if (currentCampaign?.status === 'đang chạy' || currentAccount?.status === 'đang chạy') {
      return
    }

    this.boundaryStoppedAccountQueues.add(account.id)
    const coordinator = this.maintenanceCoordinator
    if (!coordinator) return

    try {
      // The durable old-day unit lease kept the DB gate closed until the
      // settlement immediately preceding this call. The in-flight maintenance
      // pass therefore already includes this campaign; invalidating here would
      // only execute the same idempotent maintenance twice.
      await coordinator.ensureReady()
      context.maintenanceReconciledDateKey = clock.vietnamDateKey
    } catch (error) {
      // Fail closed: this account queue is already stopped. The next scheduler
      // wake enters getReadyRuntimeClock() and retries maintenance before any
      // campaign discovery can continue.
      console.error(`Failed to rerun daily maintenance after campaign ${campaign.id} settled:`, error)
      this.sendLog('⚠️ Chưa cập nhật xong lịch chiến dịch ngày mới; scheduler sẽ tự thử lại trước khi chạy tiếp.')
    }
  }

  private async deferCampaignUntilFutureInput(campaign: Campaign, scheduledAt: Date): Promise<void> {
    await this.updateCampaignAndBroadcast(campaign.id, {
      status: 'chờ xử lý',
      schedule: scheduledAt.toISOString(),
      note: null
    })
    const message = `Hẹn chạy tiếp chiến dịch lúc ${this.formatVietnamDateTime(scheduledAt)}`
    await this.logCampaignProgress(campaign, `⏳ ${message}`)
  }

  private isZaloRealtimeGroupCampaign(campaign: Campaign): boolean {
    return campaign.actionId === ZALO_MESSAGE_GROUP_REALTIME_ACTION_ID
  }

  private getZaloRealtimeEndDateKey(campaign: Campaign): string {
    const raw = String(campaign.extraSettings?.zaloRealtimeEndDate || '').trim()
    if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) return raw
    const date = raw ? new Date(raw) : null
    return date && !Number.isNaN(date.getTime()) ? this.getVietnamDateKey(date) : ''
  }

  private isZaloRealtimeReceivingWindowActive(campaign: Campaign, now: Date): boolean {
    const endDateKey = this.getZaloRealtimeEndDateKey(campaign)
    return Boolean(endDateKey) && this.getVietnamDateKey(now) <= endDateKey
  }

  private getZaloRealtimeWaitSchedule(campaign: Campaign, now: Date): Date {
    const anchor = campaign.originalSchedule || campaign.schedule || now.toISOString()
    const anchorDate = new Date(anchor)
    const anchorParts = Number.isNaN(anchorDate.getTime())
      ? this.getVietnamDateTimeParts(now)
      : this.getVietnamDateTimeParts(anchorDate)
    const slot = `${String(anchorParts.hour).padStart(2, '0')}:${String(anchorParts.minute).padStart(2, '0')}`
    const todayAtSlot = this.withVietnamTimeSlot(now, slot)
    if (todayAtSlot && todayAtSlot.getTime() > now.getTime()) return todayAtSlot
    const tomorrow = new Date(now.getTime() + 24 * 60 * 60 * 1000)
    return this.withVietnamTimeSlot(tomorrow, slot) || new Date(now.getTime() + 24 * 60 * 60 * 1000)
  }

  private async prepareZaloRealtimeGroupCampaignRun(campaign: Campaign): Promise<boolean> {
    if (!this.isZaloRealtimeGroupCampaign(campaign)) return true

    const details = await this.supabase.listCampaignInputData(campaign.id)
    const now = await this.getDatabaseBusinessNow()
    let earliestFutureInputSchedule: Date | null = null
    let pendingCount = 0

    for (const detail of details) {
      if (detail.status !== 'chờ xử lý') continue
      pendingCount += 1
      const futureSchedule = this.getFutureInputSchedule(detail, now)
      if (futureSchedule) {
        if (!earliestFutureInputSchedule || futureSchedule.getTime() < earliestFutureInputSchedule.getTime()) {
          earliestFutureInputSchedule = futureSchedule
        }
        continue
      }
      return true
    }

    if (earliestFutureInputSchedule) {
      await this.deferCampaignUntilFutureInput(campaign, earliestFutureInputSchedule)
      return false
    }

    if (pendingCount === 0 && this.isZaloRealtimeReceivingWindowActive(campaign, now)) {
      const nextSchedule = this.getZaloRealtimeWaitSchedule(campaign, now)
      await this.updateCampaignAndBroadcast(campaign.id, {
        status: 'chờ xử lý',
        schedule: nextSchedule.toISOString(),
        note: null
      })
      await this.logCampaignProgress(campaign, `⏳ Chiến dịch "${campaign.name}" đang chờ data theo thời gian thực từ group Zalo`)
      return false
    }

    const completed = await this.transitionCampaignToCompleted(
      campaign,
      'Chiến dịch đã hết ngày nhận data theo thời gian thực và không còn data chờ chạy'
    )
    if (completed) {
      await this.logCampaignProgress(campaign, `✅ Hoàn thành chiến dịch "${campaign.name}" (hết ngày nhận data theo thời gian thực)`)
    }
    return false
  }

  private async getFindDataSourceWaitNote(campaign: Campaign): Promise<string | null> {
    const targetField = this.getFindDataTargetCampaignField(campaign)
    if (!targetField) return null

    const details = await this.supabase.listCampaignInputData(campaign.id)
    if (details.length > 0) return null

    const campaigns = await this.supabase.listCampaigns()
    const hasSource = campaigns.some(sourceCampaign => {
      if (!this.isMatchingFindDataSource(sourceCampaign, targetField)) return false
      return this.getFindDataConfiguredTargetCampaignIds(
        sourceCampaign.extraSettings?.[targetField],
        sourceCampaign.id
      ).includes(campaign.id)
    })

    return hasSource ? FIND_DATA_SOURCE_WAIT_NOTE : null
  }

  /**
   * Read the current action-limit state without creating/resetting/locking the
   * quota row. A first-time block persists its note with a pending/unclaimed
   * CAS before any runtime claim; subsequent ticks skip all writes while the
   * DB values are still blocked.
   */
  private async getCampaignPreclaimLimitStatus(
    account: AutoAccount,
    campaign: Campaign,
    action: CampaignAction,
    reads?: RandomLimitReads
  ): Promise<AccountActionLimitStatus | null> {
    const {
      executable: preflightExecutableActionDescriptors,
      quota: preflightQuotaActionDescriptors
    } = this.getCampaignPreflightActionDescriptors(campaign, action)

    const disabledStatus = await this.checkActionDisabled(account, preflightExecutableActionDescriptors, true, reads)
    if (disabledStatus && !disabledStatus.ok) return disabledStatus

    const limitResult = await this.checkActionLimitsForContinuation(
      account,
      campaign,
      preflightQuotaActionDescriptors,
      campaign.extraSettings?.actionLimits,
      true,
      reads
    )
    return limitResult.limitStatus
  }

  private getPreclaimLimitAccountKey(account: AutoAccount): string {
    // Account-group limits come from the account row read by every tick.
    return JSON.stringify(account.accountGroupSettings ?? null)
  }

  /**
   * A steady preclaim block (note already current) is recomputed every tick by
   * ~10 reads that cannot change the outcome before retryAfter. Zalo and email
   * only: Facebook queues also drive web enrichment from each executeCampaign return.
   * A note that shows the remaining minutes is rechecked when that minute
   * changes, so the note and its run-log line still update every minute.
   */
  private rememberPreclaimLimitSkip(
    account: AutoAccount,
    campaign: Campaign,
    limitStatus: AccountActionLimitStatus,
    showsRemainingMinutes = false
  ): void {
    const platform = String(account.flatformType || '').trim().toLowerCase()
    if ((platform !== 'zalo' && platform !== 'email') || !campaign.updatedAt) return
    const retryAfterMs = limitStatus.retryAfterMs
    if (typeof retryAfterMs === 'number' && !(retryAfterMs > 0)) return
    let waitMs = typeof retryAfterMs === 'number'
      ? Math.min(retryAfterMs, PRECLAIM_LIMIT_RECHECK_MAX_MS)
      : PRECLAIM_LIMIT_RECHECK_MAX_MS
    if (showsRemainingMinutes && typeof retryAfterMs === 'number') {
      // Time until Math.ceil(retryAfterMs / 60s), the shown minute, decreases.
      waitMs = Math.min(waitMs, ((retryAfterMs - 1) % 60_000) + 1)
    }
    this.preclaimLimitSkips.set(campaign.id, {
      accountId: account.id,
      campaignUpdatedAt: campaign.updatedAt,
      accountLimitKey: this.getPreclaimLimitAccountKey(account),
      untilMs: Date.now() + waitMs
    })
  }

  /** Nhớ (RAM) lần nhận lượt gần nhất mà chiến dịch vẫn phải chờ, để nút "Lý do đang chờ" / tab Chẩn đoán giải thích (R17). */
  /**
   * Sửa chiến dịch đang chạy (dừng → lưu → chạy tiếp, docs/CAMPAIGN_VIEW_THEN_EDIT_PLAN.md mục 5.6): lệnh dừng cắt khoảng nghỉ giữa hai
   * data. Lượt trước dừng giữa khoảng nghỉ thì chưa nhận lượt mới tới hết phần nghỉ còn lại, để người kế tiếp không bị gửi sớm. Chỉ trong RAM.
   */
  private enginePaceHeld(campaignId: number): boolean {
    const until = this.enginePaceHolds.get(campaignId)
    if (until === undefined) return false
    if (monotonicNow() < until) return true
    this.enginePaceHolds.delete(campaignId)
    return false
  }

  private observeEngineResult(account: AutoAccount, campaign: Campaign, result: { reason: string; detail?: Record<string, unknown>; paceRemainingMs?: number }): void {
    if (typeof result.paceRemainingMs === 'number' && result.paceRemainingMs > 0) {
      this.enginePaceHolds.set(campaign.id, monotonicNow() + result.paceRemainingMs)
    }
    if (!isEngineWaitingReason(result.reason)) {
      this.engineObservations.delete(campaign.id)
      return
    }
    const claim = result.detail?.claim
    this.engineObservations.set(campaign.id, { accountId: account.id, reason: result.reason, at: Date.now(),
      claim: claim && typeof claim === 'object' ? claim as Record<string, unknown> : null })
    if (this.engineObservations.size > 2000) {
      const cutoff = Date.now() - ENGINE_OBSERVATION_TTL_MS
      for (const [id, observation] of this.engineObservations) if (observation.at < cutoff) this.engineObservations.delete(id)
    }
  }

  /**
   * Newsfeed hằng ngày bật "Tiếp tục khi chạm giới hạn" mà mọi thao tác newsfeed đều hết lượt: bộ cũ cho chiến dịch hoàn thành kèm lý do
   * (resolveNewsfeedActionAvailability → completeNewsfeedDailyWithoutNextDay), bảo trì lịch ngày mới không mở lại; engine chờ tới khi
   * mở lượt rồi sáng hôm sau bảo trì mới đóng. Anh chốt 18/11: về như bộ cũ. Chỉ khi claim báo mọi thao tác newsfeed đều chờ hạn mức (thao
   * tác tuỳ chọn), đọc lại đúng bước kiểm của bộ cũ để có cùng lý do; bộ cũ không thấy hết lượt (đọc lệch) thì để engine chờ như cũ.
   */
  private async completeEngineNewsfeedDailyWhenLimited(account: AutoAccount, campaign: Campaign,
    result: { detail?: Record<string, unknown> }): Promise<boolean> {
    if (String(account.flatformType || '').trim().toLowerCase() !== 'facebook' || !this.isNewsfeedDailyCampaign(campaign)) return false
    const claim = result.detail?.claim as { actions?: Record<string, { decision?: string; gate?: string; required?: boolean }> } | undefined
    const decisions = ['fb_like_post', 'fb_comment'].map(code => claim?.actions?.[code]).filter(Boolean)
    if (decisions.length === 0 || !decisions.every(d => d?.decision === 'wait' && d.gate === 'quota' && d.required === false)) return false
    const limitConfig = campaign.extraSettings?.actionLimits
    if (!this.shouldContinueWhenActionLimitReached(limitConfig)) return false
    try {
      const action = await this.supabase.getCampaignAction(campaign.actionId)
      if (!action) return false
      const availability = await this.resolveNewsfeedActionAvailability(account, campaign,
        this.getCampaignExecutableActionDescriptors(campaign, action), this.getCampaignActionDescriptors(campaign, action), limitConfig)
      if (availability.disabledStatus || !availability.allCheckedActionsBlocked) return false
      const fresh = await this.supabase.getCampaign(campaign.id)
      if (!fresh || fresh.isDelete || fresh.status !== 'chờ xử lý') return false
      await this.completeNewsfeedDailyWithoutNextDay(fresh,
        availability.blockedReasons.join('; ') || 'Các hành động newsfeed đang đạt giới hạn')
      return true
    } catch (error) {
      console.warn(`[CampaignEngine] newsfeed limit completion skipped for campaign ${campaign.id}:`, error)
      return false
    }
  }

  /**
   * Engine v2 chờ khoá/hạn mức: claim không dời lịch chiến dịch (V501, như bản cũ) nên nhớ tới wait.until, tối đa 5 phút,
   * để không hỏi DB mỗi tick. Khoá theo updated_at sau lượt (claim chỉ ghi câu chờ khi đổi); sửa chiến dịch thì kiểm lại ngay.
   */
  private async rememberEngineWait(account: AutoAccount, campaign: Campaign, result: { detail?: Record<string, unknown> }): Promise<void> {
    const platform = String(account.flatformType || '').trim().toLowerCase()
    if (platform !== 'zalo' && platform !== 'facebook' && platform !== 'web') return
    const claim = result.detail?.claim as { wait?: { until?: string | null } } | undefined
    const until = claim?.wait?.until ? Date.parse(claim.wait.until) : Number.NaN
    const waitMs = Number.isFinite(until) ? Math.min(until - Date.now(), PRECLAIM_LIMIT_RECHECK_MAX_MS) : PRECLAIM_LIMIT_RECHECK_MAX_MS
    if (!(waitMs > 0)) return
    const fresh = await this.supabase.getCampaign(campaign.id).catch(() => null)
    if (!fresh?.updatedAt || fresh.status !== 'chờ xử lý' || fresh.isDelete) return
    this.preclaimLimitSkips.set(campaign.id, {
      accountId: account.id,
      campaignUpdatedAt: fresh.updatedAt,
      accountLimitKey: this.getPreclaimLimitAccountKey(account),
      untilMs: Date.now() + waitMs
    })
  }

  /** Engine v2 trả maintenance_required: chạy lại bảo trì lịch ngày mới, đọc lại chiến dịch, còn đến lượt thì chạy lại một lần. */
  private async retryEngineAfterMaintenance(account: AutoAccount, campaign: Campaign, businessNow: Date, lane: string = PARALLEL_RUN_MAIN_LANE):
    Promise<Awaited<ReturnType<DesktopEngineRunner['run']>>> {
    const coordinator = this.maintenanceCoordinator
    if (!coordinator || !this.engineRunner) {
      await this.logCampaignProgress(campaign, `⚠️ Chiến dịch "${campaign.name}" đang chờ cập nhật lịch ngày mới.`).catch(() => {})
      return null
    }
    coordinator.invalidate()
    try {
      await coordinator.ensureReady()
    } catch (error) {
      console.error(`Failed stale-schedule maintenance for engine campaign ${campaign.id}:`, error)
      this.sendLog('⚠️ Chưa cập nhật xong lịch chiến dịch ngày mới; scheduler sẽ tự thử lại trước khi chạy tiếp.')
      return null
    }
    if (!this.running) return null
    const refreshed = await this.supabase.getCampaign(campaign.id)
    if (!refreshed || refreshed.isDelete || refreshed.status !== 'chờ xử lý' || !this.isWithinCampaignDispatchSchedule(refreshed, businessNow)
      || !this.engineRunner.support(account, refreshed).ok) return null
    return this.engineRunner.run(account, refreshed, lane)
  }

  /** campaign is this tick's pending row; any edit changes updated_at and ends the skip. */
  private shouldSkipPreclaimLimitedCampaign(account: AutoAccount, campaign: Campaign): boolean {
    const skip = this.preclaimLimitSkips.get(campaign.id)
    if (!skip) return false
    const remainingMs = skip.untilMs - Date.now()
    if (
      remainingMs > 0 &&
      remainingMs <= PRECLAIM_LIMIT_RECHECK_MAX_MS &&
      skip.accountId === account.id &&
      skip.campaignUpdatedAt === campaign.updatedAt &&
      skip.accountLimitKey === this.getPreclaimLimitAccountKey(account)
    ) return true
    this.preclaimLimitSkips.delete(campaign.id)
    return false
  }

  private prunePreclaimLimitSkips(): void {
    const now = Date.now()
    for (const [campaignId, skip] of this.preclaimLimitSkips) {
      const remainingMs = skip.untilMs - now
      if (remainingMs <= 0 || remainingMs > PRECLAIM_LIMIT_RECHECK_MAX_MS) this.preclaimLimitSkips.delete(campaignId)
    }
  }

  private executeCampaign(account: AutoAccount, campaign: Campaign): Promise<'concurrency_wait' | void> {
    return withActionResultRunContext(campaign.id, () => this.executeCampaignWithResultContext(account, campaign))
  }

  private async executeCampaignWithResultContext(
    account: AutoAccount,
    campaign: Campaign
  ): Promise<'concurrency_wait' | void> {
    let runtimeClaimed = false
    let ownedClaimToken: string | null = null
    let failedRun: FailedCampaignRun | undefined
    const isZaloCampaign = String(account.flatformType || '').trim().toLowerCase() === 'zalo'
    if (isZaloCampaign) {
      this.activeZaloCampaignRuns.add(campaign.id)
      this.activeZaloRunGenerations.set(campaign.id, this.zaloRuntimeLifecycleGeneration)
    }
    try {
      const currentCampaign = await this.supabase.getCampaign(campaign.id)
      if (!currentCampaign || currentCampaign.status !== 'chờ xử lý') {
        return
      }
      campaign = currentCampaign

      const preclaimAction = await this.supabase.getCampaignAction(campaign.actionId)
      const preclaimLimitStatus = preclaimAction
        ? await this.getCampaignPreclaimLimitStatus(account, campaign, preclaimAction)
        : null
      if (preclaimLimitStatus) {
        const {
          note: preclaimLimitNote,
          showsRemainingMinutes
        } = await this.buildLimitPreflightNoteDetail(preclaimLimitStatus)
        if (String(campaign.note || '').trim() === preclaimLimitNote.trim()) {
          this.rememberPreclaimLimitSkip(account, campaign, preclaimLimitStatus, showsRemainingMinutes)
          return
        }

        await this.updateUnclaimedCampaignPreflightNote(campaign, preclaimLimitNote)
        return
      }

      if (this.isAccountStartupPending?.(account)) return
      const runtimeClaimToken = randomUUID()
      let claimed: Awaited<ReturnType<SupabaseService['claimCampaignRuntimeV2']>>
      let claimRetryLogged = false
      while (true) {
        if (!this.running) return
        try {
          claimed = await this.supabase.claimCampaignRuntimeV2(
            campaign.id,
            account.id,
            this.runtimeTarget,
            runtimeClaimToken,
            this.facebookRandomTurns.get(campaign.id)?.id
          )
        } catch (error) {
          // The client-generated token makes a retry idempotent when PostgreSQL
          // committed the claim but its response was lost. Never fall back to
          // the legacy boolean RPC: without the token a late run cannot yield
          // safely before maintenance.
          console.error(`Failed v2 runtime claim for campaign ${campaign.id}:`, error)
          if (!claimRetryLogged) {
            claimRetryLogged = true
            this.sendLog('⚠️ Chưa thể xác nhận quyền chạy chiến dịch từ DB; scheduler đang chờ và không mở lượt mới.')
          }
          await new Promise(resolve => setTimeout(resolve, 2_000))
          continue
        }

        if (claimed.reason === 'daily_maintenance_required') {
          // A campaign can be paused while the midnight pass runs and resumed
          // later by Desktop, PWA or another process. Its old schedule must not
          // bypass the coordinator's already-completed in-memory run key. Keep
          // this account queue reserved, rerun maintenance, then retry the same
          // no-write claim immediately.
          this.boundaryStoppedAccountQueues.add(account.id)
          const coordinator = this.maintenanceCoordinator
          if (!coordinator) {
            this.sendLog(`⚠️ Chiến dịch "${campaign.name}" đang chờ cập nhật lịch ngày mới.`)
            return
          }
          coordinator.invalidate()
          try {
            await coordinator.ensureReady()
          } catch (error) {
            console.error(`Failed stale-schedule maintenance for campaign ${campaign.id}:`, error)
            this.sendLog('⚠️ Chưa cập nhật xong lịch chiến dịch ngày mới; scheduler sẽ tự thử lại trước khi chạy tiếp.')
            return
          }
          if (!this.running) return
          continue
        }

        break
      }
      if (!claimed.ok) {
        if (claimed.reason === 'concurrency_limit_reached') {
          const note = browserRunLimitWaitNote(account)
          if (note && campaign.note !== note) await this.updateUnclaimedCampaignPreflightNote(campaign, note)
          return 'concurrency_wait'
        }
        if (claimed.reason === 'daily_drain_due' || claimed.reason === 'vietnam_day_changed') {
          this.boundaryStoppedAccountQueues.add(account.id)
        }
        return
      }
      if (
        !claimed.runtimeClaimVietnamDateKey ||
        claimed.runtimeClaimToken !== runtimeClaimToken
      ) {
        // Repository validation should make this unreachable. Do not attempt a
        // tokenless cleanup if a mismatched server contract is ever deployed.
        this.boundaryStoppedAccountQueues.add(account.id)
        this.sendLog(`⚠️ Chiến dịch "${campaign.name}" đã dừng vì DB trả ownership token không hợp lệ.`)
        return
      }
      recordCampaignState({ ...campaign, status: claimed.campaignStatus ?? 'đang chạy' },
        { ...account, status: claimed.accountStatus ?? 'đang chạy' })
      recordAccountState({ ...account, status: claimed.accountStatus ?? 'đang chạy' }, account)
      runtimeClaimed = true
      ownedClaimToken = runtimeClaimToken
      const randomTurn = this.facebookRandomTurns.get(campaign.id)
      if (randomTurn) randomTurn.claimToken = runtimeClaimToken
      this.attemptedRunErrorPolicies.delete(campaign.id)
      this.failedRunErrorPolicies.delete(campaign.id)
      if (this.runtimeTarget === 'server' && isZaloCampaign) {
        this.claimedServerZaloCampaignIds.add(campaign.id)
        this.claimedServerZaloAccountIds.add(account.id)
      }

      const claimedClock: NonNullable<CampaignRunBoundaryCheck['clock']> = {
        dbNow: claimed.dbNow,
        vietnamDateKey: claimed.vietnamDateKey
      }
      const runBoundary = this.createCampaignRunBoundary(
        campaign,
        runtimeClaimToken,
        claimed.runtimeClaimVietnamDateKey
      )
      this.campaignRunBoundaries.set(campaign.id, runBoundary)

      try {
        if (supportsSendExclusion(campaign.actionId, campaign.extraSettings) && hasSendExclusions(campaign.extraSettings ?? {}, account.id)) {
          const snapshot = await this.sendExclusionRpc<SendExclusionSnapshot>(account, campaign, 'snapshot', {clientVersion: SEND_EXCLUSION_CLIENT_VERSION})
          if (snapshot.group) validateExclusionGroup(snapshot.catalog, snapshot.group)
          for (const block of snapshot.remote?.blocks ?? []) validateExclusionGroup(snapshot.catalog, {name: snapshot.remote?.groupName || 'Loại trừ', matchMode: block.matchMode, rules: block.rules})
          this.sendExclusionRuns.set(campaign.id, snapshot)
        }
      } catch (error) {
        await this.updateCampaignAndBroadcast(campaign.id, {status: 'tạm dừng', note: `Không thể tải cấu hình loại trừ: ${getErrorMessage(error)}`})
        await this.releaseRunningAccount(account.id)
        return
      }
      await this.broadcastClaimedRuntimeState(campaign.id)

      const initialBoundaryCheck = this.checkCampaignRunBoundaryWithClock(runBoundary, claimedClock)
      if (await this.stopCampaignAtRunBoundaryIfNeeded(account, campaign, initialBoundaryCheck)) {
        return
      }

      // The mode may change immediately after the atomic claim commits. Do not
      // let that already-claimed campaign advance into preflight/runtime writes.
      const claimedRuntimeStopReason = isZaloCampaign
        ? this.getZaloRuntimeStopReason(campaign.id)
        : null
      if (claimedRuntimeStopReason) {
        if (this.isZaloRuntimeWriteBarrierActive(campaign.id)) return
        await this.releaseClaimedCampaignPreflight(
          account,
          campaign,
          this.getZaloRuntimeCampaignStopNote(claimedRuntimeStopReason)
        )
        return
      }

      const initialServerControl = this.isServerZaloCampaign(account, campaign)
        ? await this.getServerZaloBoundaryReason(account, campaign)
        : null
      if (initialServerControl?.paused) {
        await this.completePauseAtBoundary(account, campaign)
        return
      }
      const startBlockReason = initialServerControl
        ? initialServerControl.hardStopReason
        : await this.getAccountRunBlockReason(account.id, 'đang chạy')
      if (startBlockReason) {
        await this.releaseClaimedCampaignPreflight(account, campaign, startBlockReason)
        return
      }

      const findDataWaitNote = await this.getFindDataSourceWaitNote(campaign)
      if (findDataWaitNote) {
        await this.releaseClaimedCampaignPreflight(account, campaign, findDataWaitNote)
        return
      }

      try {
        await ensureCurrentUserCanUseCampaignAction(campaign.actionId)
      } catch (err) {
        await this.releaseClaimedCampaignPreflight(
          account,
          campaign,
          err instanceof Error ? err.message : String(err)
        )
        return
      }

      const action = preclaimAction || await this.supabase.getCampaignAction(campaign.actionId)
      if (!action) {
        await this.releaseClaimedCampaignPreflight(account, campaign, 'Không tìm thấy loại chiến dịch')
        return
      }

      const workflowSelection = await this.selectLegacyRunWorkflow(campaign, action)
      if (!workflowSelection.workflowId) {
        await this.releaseClaimedCampaignPreflight(account, campaign, workflowSelection.missingNote)
        return
      }

      if (!(await this.prepareZaloRealtimeGroupCampaignRun(campaign))) {
        await this.releaseRunningAccount(account.id)
        return
      }

      const executableActionDescriptors = this.getCampaignExecutableActionDescriptors(campaign, action)
      const quotaActionDescriptors = this.getCampaignActionDescriptors(campaign, action)

      if (!(await this.ensureZaloSessionReadyForCampaign(account, campaign))) {
        await this.releaseRunningAccount(account.id)
        return
      }

      const preRuntimeStopReason = isZaloCampaign
        ? this.getZaloRuntimeStopReason(campaign.id)
        : null
      if (preRuntimeStopReason) {
        if (this.isZaloRuntimeWriteBarrierActive(campaign.id)) return
        await this.releaseClaimedCampaignPreflight(
          account,
          campaign,
          this.getZaloRuntimeCampaignStopNote(preRuntimeStopReason)
        )
        return
      }

      if (await this.stopCampaignAtRunBoundaryIfNeeded(account, campaign)) {
        return
      }

      const resultWorkflow = await getWorkflow(workflowSelection.workflowId)
      if (!resultWorkflow) throw new ResultContractError('catalog_invalid', campaign.actionId, 'workflow_missing')
      if (isNativeGroupPostShare(campaign.actionId, campaign.extraSettings)) {
        const configError = validateGroupPostShareLinks(campaign.extraSettings?.sourceLinks)
        if (configError || resultWorkflow.defaultVariables.groupPostShareWorkflowVersion !== GROUP_POST_SHARE_WORKFLOW_VERSION) {
          await this.updateCampaignAndBroadcast(campaign.id, { status: 'tạm dừng', note: configError || 'Workflow chưa hỗ trợ chia sẻ bài viết vào nhóm. Vui lòng cập nhật workflow.' })
          await this.releaseRunningAccount(account.id)
          return
        }
      }
      const declarationSources = [resultWorkflow.defaultVariables.resultStatusDeclarations,
        ...resultWorkflow.nodes.map(node => node.config.resultStatusDeclarations)].filter(value => value != null)
      const declarations: { actionCode: string; statusCodes: string[] }[] = []
      for (const value of declarationSources) {
        if (!Array.isArray(value)) throw new ResultContractError('catalog_invalid', campaign.actionId, 'declarations_invalid')
        for (const row of value) {
          if (!row || typeof row.actionCode !== 'string' || !Array.isArray(row.statusCodes) || !row.statusCodes.length
            || row.statusCodes.some((code: unknown) => typeof code !== 'string' || !code)) {
            throw new ResultContractError('catalog_invalid', campaign.actionId, 'declarations_invalid')
          }
          declarations.push({ actionCode: row.actionCode, statusCodes: row.statusCodes })
        }
      }
      await beginActionResultRun({ campaignId: campaign.id, accountId: account.id, staffId: campaign.staffId!,
        platform: account.flatformType, claimToken: runtimeClaimToken }, executableActionDescriptors.map(a => a.code), declarations)

      await this.logCampaignProgress(campaign, `🚀 Bắt đầu chiến dịch "${campaign.name}" trên tài khoản "${account.name}"`)

      if (campaign.extraSettings?.runAsPage === true) {
        try {
          await validateCampaignPageIdentity(campaign)
          const workflow = await getWorkflow(workflowSelection.workflowId)
          if (!workflow) throw new Error('Không tìm thấy workflow chạy bằng Page.')
          this.facebookPageIdentities.set(campaign.id, new FacebookCampaignPageIdentity(campaign, workflow))
        } catch (error) {
          await this.updateCampaignAndBroadcast(campaign.id, { status: 'tạm dừng', note: getErrorMessage(error) })
          await this.logCampaignProgress(campaign, `⚠️ ${getErrorMessage(error)}`)
          await this.releaseRunningAccount(account.id)
          return
        }
      }
      recordAccountLog({ accountId: account.id, campaignId: campaign.id, eventType: 'campaign_started',
        message: `Bắt đầu thực thi chiến dịch ${campaign.name}.`, details: { campaign_name: campaign.name } })
      await this.executeCampaignV2(account, campaign, workflowSelection.workflowId, executableActionDescriptors, quotaActionDescriptors)
    } catch (err) {
      if (!runtimeClaimed) throw err
      await this.restoreFacebookPageIdentity(campaign.id).catch(() => {})
      if (err instanceof CampaignRunUnitOwnershipLostError) return
      failedRun = this.rememberFailedCampaignRun(account, campaign, err, ownedClaimToken)
      if (err instanceof ZaloSendExclusionError || err instanceof ResultContractError) failedRun.payload.campaignStatus = 'tạm dừng'
      // All nested producers/resources have unwound. Policy is attempted once;
      // its status writes are deferred into the same token-checked transaction.
      try {
        if (!(err instanceof FacebookRandomProgressReadError) && !(err instanceof ZaloSendExclusionError) && !(err instanceof ResultContractError) && !failedRun.cleanup.controller.signal.aborted && !this.facebookPageRestoreFailures.has(campaign.id) && !this.attemptedRunErrorPolicies.has(campaign.id)) {
          if (this.isNewsfeedDailyCampaign(campaign)) {
            this.attemptedRunErrorPolicies.add(campaign.id)
            // Unknown aggregate progress is paused by cleanup, never replayed.
          } else {
            await this.handleCampaignBadTarget(account, campaign, null, 'err_undefined', undefined, {
              message: failedRun.payload.note,
              safeUserMessage: err instanceof ZaloCampaignReadError ? err.safeUserMessage : undefined
            })
          }
        }
      } catch (policyError) {
        try { console.warn(`Error policy failed for campaign ${campaign.id}; continuing atomic cleanup:`, policyError) } catch {}
      }
      // A failed Desktop pause write still represents an outstanding user
      // request. Carry it into token-checked cleanup after policy has finished.
      if (this.runtimeTarget === 'desktop' && this.isCampaignPauseRequested(campaign.id)) {
        failedRun.payload.campaignStatus = 'tạm dừng'
      }
      await this.cleanupFailedCampaignRun(failedRun)
    } finally {
      this.sendExclusionRuns.delete(campaign.id)
      this.sendExclusionLabels.delete(campaign.id)
      await this.restoreFacebookPageIdentity(campaign.id).catch(() => {})
      const unitSettled = failedRun ? !this.failedCampaignRuns.has(campaign.id) : runtimeClaimed
        ? await this.settleActiveCampaignRunUnit(account, campaign).catch(async error => {
          console.error(`Failed final unit settlement for campaign ${campaign.id}:`, error)
          if (error instanceof FacebookRandomProgressReadError) {
            failedRun = this.rememberFailedCampaignRun(account, campaign, error, ownedClaimToken)
            if (this.runtimeTarget === 'desktop' && this.isCampaignPauseRequested(campaign.id)) {
              failedRun.payload.campaignStatus = 'tạm dừng'
            }
            await this.cleanupFailedCampaignRun(failedRun)
          }
          return false
        })
        : true
      if (!failedRun && runtimeClaimed && unitSettled && this.running) {
        await this.reconcileMaintenanceAfterSettledRun(account, campaign).catch(error => {
          console.error(`Failed final maintenance reconciliation for campaign ${campaign.id}:`, error)
        })
      }
      if (isZaloCampaign) {
        this.activeZaloCampaignRuns.delete(campaign.id)
        this.activeZaloRunGenerations.delete(campaign.id)
        this.activeZaloRunStopReasons.delete(campaign.id)
        this.serverZaloPauseBoundaries.delete(campaign.id)
        this.claimedServerZaloCampaignIds.delete(campaign.id)
        this.claimedServerZaloAccountIds.delete(account.id)
      }
      endActionResultRun(campaign.id)
      this.explicitMilestoneWrites.delete(campaign.id)
      if (unitSettled) this.activeCampaignRunUnits.delete(campaign.id)
      if (!this.failedCampaignRuns.has(campaign.id)) {
        this.campaignRunBoundaries.delete(campaign.id)
        this.attemptedRunErrorPolicies.delete(campaign.id)
        this.failedRunErrorPolicies.delete(campaign.id)
      }
      if (unitSettled && !this.failedCampaignRuns.has(campaign.id)) clearAccountCampaignLogContext(account.id, campaign.id)
      this.clearZaloSmsPushKeysForCampaign(campaign.id)
      this.facebookPageIdentities.delete(campaign.id)
      this.facebookPageRestoreFailures.delete(campaign.id)
      this.campaignContentPreparationRuns.delete(campaign.id)
      this.campaignContentMediaPaths.delete(campaign.id)
      if (!this.running && this.facebookPageIdentities.size === 0) this.backgroundPages.destroyAll()
    }
  }

  // ============================================================
  // V2 EXECUTOR — chạy workflow v2 cho campaign
  // ============================================================
  /**
   * Engine v2 unified executor. Workflow v2 đã chứa logic ifElse cho các biến
   * thể (sharePost / postAsReels / copyContentFromSource / enableComment /
   * leaveGroup / joinGroup / enableMessage / enableAddFriend). Scheduler chỉ
   * build variables, loop details, gọi engineV2.run.
   */
  private async executeCampaignV2(
    account: AutoAccount,
    campaign: Campaign,
    workflowId: number,
    executableActionDescriptors: CampaignActionDescriptor[],
    quotaActionDescriptors: CampaignActionDescriptor[]
  ): Promise<void> {
    const contentWorkflow = MOBILE_MANAGED_SMS_ACTION_IDS.has(campaign.actionId) ? null : await getWorkflow(workflowId)
    if (contentWorkflow?.defaultVariables.campaignContentPreparationVersion === 1) {
      this.campaignContentPreparationRuns.add(campaign.id)
    }
    // Determine details: if campaign actionId has details (group_post, message_friend, etc.)
    let details = await this.supabase.listCampaignInputData(campaign.id)
    const extra = campaign.extraSettings || {}

    const initialRuntimeStopReason = account.flatformType === 'zalo'
      ? this.getZaloRuntimeStopReason(campaign.id)
      : null
    if (initialRuntimeStopReason) {
      if (this.isZaloRuntimeWriteBarrierActive(campaign.id)) return
      await this.updateCampaignAndBroadcast(campaign.id, {
        status: 'chờ xử lý',
        note: this.getZaloRuntimeCampaignStopNote(initialRuntimeStopReason)
      })
      await this.releaseRunningAccount(account.id)
      return
    }

    if (this.isCampaignPauseRequested(campaign.id)) {
      await this.completePauseAtBoundary(account, campaign)
      return
    }

    if (
      campaign.dataTargetSourceMode === 'data_group' &&
      !details.some(detail => !detail.isDelete && detail.status === 'chờ xử lý')
    ) {
      await this.handleCampaignCompletion(campaign)
      await this.releaseRunningAccount(account.id)
      return
    }

    if (this.shouldMaterializeZaloFriendInputData(campaign, details)) {
      const materializedDetails = await this.materializeZaloFriendInputData(account, campaign)
      if (materializedDetails === null) return
      details = materializedDetails
      if (this.isCampaignPauseRequested(campaign.id)) {
        await this.completePauseAtBoundary(account, campaign)
        return
      }
      if (details.length === 0) {
        const message = 'Không lấy được bạn bè Zalo nào để gửi tin'
        await this.updateCampaignAndBroadcast(campaign.id, { status: 'chờ xử lý', note: message })
        await this.logCampaignProgress(campaign, `⚠️ ${message}`)
        await this.releaseRunningAccount(account.id)
        return
      }
    }

    const birthdayBusinessNow = this.isZaloBirthdayCampaign(campaign) && details.length === 0
      ? await this.getDatabaseBusinessNow()
      : null
    if (
      birthdayBusinessNow &&
      this.shouldMaterializeZaloBirthdayInputData(campaign, details, birthdayBusinessNow)
    ) {
      const materializedDetails = await this.materializeZaloBirthdayInputData(account, campaign, birthdayBusinessNow)
      if (materializedDetails === null) return
      details = materializedDetails
      if (this.isCampaignPauseRequested(campaign.id)) {
        await this.completePauseAtBoundary(account, campaign)
        return
      }
      if (details.length === 0) {
        await this.completeZaloBirthdayWithoutTargets(campaign)
        await this.releaseRunningAccount(account.id)
        return
      }
    }

    if (this.shouldMaterializeZaloFriendRecommendationInputData(campaign, details)) {
      const materializedDetails = await this.materializeZaloFriendRecommendationInputData(account, campaign)
      if (materializedDetails === null) return
      details = materializedDetails
      if (details.length === 0) {
        await this.releaseRunningAccount(account.id)
        return
      }
      if (this.isCampaignPauseRequested(campaign.id)) {
        await this.completePauseAtBoundary(account, campaign)
        return
      }
    }

    if (this.shouldMaterializeZaloCancelSentFriendRequestInputData(campaign, details)) {
      const materializedDetails = await this.materializeZaloCancelSentFriendRequestInputData(account, campaign, details)
      if (materializedDetails === null) return
      details = materializedDetails
      if (details.length === 0) {
        await this.releaseRunningAccount(account.id)
        return
      }
      if (this.isCampaignPauseRequested(campaign.id)) {
        await this.completePauseAtBoundary(account, campaign)
        return
      }
    }

    if (this.isZaloFriendAutoDataCampaign(campaign) && details.length === 0) {
      const message = 'Chiến dịch đã lấy data bạn bè Zalo một lần nhưng chưa có data để chạy'
      await this.updateCampaignAndBroadcast(campaign.id, { status: 'chờ xử lý', note: message })
      await this.logCampaignProgress(campaign, `⚠️ ${message}`)
      await this.releaseRunningAccount(account.id)
      return
    }

    if (this.isZaloBirthdayCampaign(campaign) && details.length === 0) {
      await this.completeZaloBirthdayWithoutTargets(campaign)
      await this.releaseRunningAccount(account.id)
      return
    }

    if (this.isZaloFriendRecommendationCampaign(campaign) && details.length === 0) {
      await this.completeZaloFriendRecommendationWithoutTargets(campaign, 'Zalo không có danh sách đề xuất để chạy')
      await this.releaseRunningAccount(account.id)
      return
    }

    if (this.isZaloCancelSentFriendRequestCampaign(campaign) && details.length === 0) {
      await this.completeZaloCancelSentFriendRequestWithoutTargets(campaign, 'Zalo không có lời mời kết bạn đã gửi để huỷ')
      await this.releaseRunningAccount(account.id)
      return
    }

    const materializedRuntimeStopReason = account.flatformType === 'zalo'
      ? this.getZaloRuntimeStopReason(campaign.id)
      : null
    if (materializedRuntimeStopReason) {
      if (this.isZaloRuntimeWriteBarrierActive(campaign.id)) return
      await this.updateCampaignAndBroadcast(campaign.id, {
        status: 'chờ xử lý',
        note: this.getZaloRuntimeCampaignStopNote(materializedRuntimeStopReason)
      })
      await this.releaseRunningAccount(account.id)
      return
    }

    if (this.shouldUseSuggestedFriends(campaign) && details.length === 0) {
      const suggestedDetails = await this.collectSuggestedFriendInputData(account, campaign, workflowId)
      if (suggestedDetails === null) return
      details = suggestedDetails
      if (this.isCampaignPauseRequested(campaign.id)) {
        await this.completePauseAtBoundary(account, campaign)
        return
      }
      if (details.length === 0) {
        const message = 'Không lấy được đề xuất bạn bè từ Facebook'
        await this.updateCampaignAndBroadcast(campaign.id, { status: 'chờ xử lý', note: message })
        await this.logCampaignProgress(campaign, `⚠️ ${message}`)
        await this.releaseRunningAccount(account.id)
        return
      }
    }

    const zaloFriendBlocklist = await this.loadZaloFriendBlocklistContext(account, campaign)
    if (zaloFriendBlocklist?.invalidReason) {
      const note = `Danh sách không gửi tin Zalo không hợp lệ: ${zaloFriendBlocklist.invalidReason}`
      await this.updateCampaignAndBroadcast(campaign.id, { status: 'chờ xử lý', note })
      await this.logCampaignProgress(campaign, `⚠️ ${note}`)
      await this.releaseRunningAccount(account.id)
      return
    }

    // Materialization, blocklist loading and content validation may take long
    // enough to reach the cutoff. No ordinary target is reserved at this point.
    if (await this.stopCampaignAtRunBoundaryIfNeeded(account, campaign)) {
      return
    }

    if (this.shouldUseZaloShareMessageBatch(campaign)) {
      await this.executeZaloShareMessageBatchCampaign(
        account,
        campaign,
        details,
        executableActionDescriptors,
        quotaActionDescriptors,
        zaloFriendBlocklist
      )
      return
    }

    if (this.shouldUseFacebookGroupInviteBatch(campaign)) {
      await this.executeFacebookGroupInviteBatchCampaign(
        account,
        campaign,
        workflowId,
        details,
        executableActionDescriptors,
        quotaActionDescriptors
      )
      return
    }

    // Shuffle group list nếu enabled
    if (campaign.extraSettings?.shuffleGroupList && details.length > 1 && campaign.actionId === 'facebook_group_post') {
      for (let i = details.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1))
        ;[details[i], details[j]] = [details[j], details[i]]
      }
      await this.logCampaignProgress(campaign, `🔀 Đã xáo trộn danh sách ${details.length} group`)
    }

    const sourcePagePostMode = extra.pagePostMode || 'api'
    const shouldPostWithBackground = !isNativeGroupPostShare(campaign.actionId, extra) && !this.isFormattedContentCampaign(campaign) && extra.postWithBackground === true && (
      campaign.actionId === 'facebook_timeline_post' ||
      (campaign.actionId === PAGE_POST_ACTION_ID && sourcePagePostMode === 'ui') ||
      campaign.actionId === GROUP_POST_ACTION_ID
    )
    const advancedContentError = this.getAdvancedContentConfigError(campaign, !shouldPostWithBackground)
    if (advancedContentError) {
      await this.updateCampaignAndBroadcast(campaign.id, { status: 'chờ xử lý', note: advancedContentError })
      await this.logCampaignProgress(campaign, `⚠️ ${advancedContentError}`)
      await this.releaseRunningAccount(account.id)
      return
    }
    const shouldRotateSourceLink =
      !shouldPostWithBackground && (
        (campaign.actionId === 'facebook_timeline_post' && (extra.copyContentFromSource === true || extra.sharePost === true)) ||
        (campaign.actionId === PAGE_POST_ACTION_ID && extra.copyContentFromSource === true) ||
        (campaign.actionId === 'facebook_group_post' && (extra.copyContentFromSource === true || isNativeGroupPostShare(campaign.actionId, extra)))
      )
    const sourceLinks = shouldRotateSourceLink
      ? (extra.sourceLinks || '').split(/[,\r\n]+/).map(s => s.trim()).filter(Boolean)
      : []
    let sourceLinkRotationIndex = sourceLinks.length > 0
      ? (((Number(extra.sourceLinkIndex || 0) % sourceLinks.length) + sourceLinks.length) % sourceLinks.length)
      : 0

    if (this.facebookRandomTurns.get(campaign.id)?.unit === 'data' && !details.length) {
      await this.releaseClaimedCampaignPreflight(account, campaign, 'Chưa có data để chạy')
      return
    }

    const runOnce = details.length === 0
    const targets = runOnce ? [null] : details

    const limitConfig = extra.actionLimits
    let stoppedBeforeCompletion = false
    let earliestFutureInputSchedule: Date | null = null
    let zaloFriendBlocklistSkippedCount = 0
    const consumedGroupPostInputDataIds = new Set<number>()
    const loggedSkippedLimitActionCodes = new Set<string>()
    // A new campaign execution must reopen Inbox once, including resume after
    // waiting/pausing. Later customer workflows reuse the freshly opened page.
    let pageInboxOpenedForRun = false
    let lastProcessedFacebookTarget: CampaignInputData | null = null

    for (let i = 0; i < targets.length; i++) {
      // A graceful Server capability drain owns only the target/batch that
      // already crossed its DB unit claim. Do not run preflight or mutate a
      // later pending target while the runtime is stopping.
      if (this.isServerZaloCampaign(account, campaign) && !this.running) return
      const detail = targets[i]
      let zaloOptOutContext: ZaloMessageOptOutRuntimeContext | null = null
      // Completed/paused/error rows are only historical context. Skip them
      // before any per-target DB guards so large campaigns resume immediately
      // instead of issuing multiple queries for every previously handled row.
      if (detail && consumedGroupPostInputDataIds.has(detail.id)) continue
      if (detail && detail.status !== 'chờ xử lý') continue
      if (this.randomBatchRemaining(campaign.id) === 0) {
        await this.finishRandomBudget(account, campaign)
        return
      }

      if (await this.stopCampaignAtRunBoundaryIfNeeded(account, campaign)) {
        return
      }

      const loopRuntimeStopReason = account.flatformType === 'zalo'
        ? this.getZaloRuntimeStopReason(campaign.id)
        : null
      if (loopRuntimeStopReason) {
        if (this.isZaloRuntimeWriteBarrierActive(campaign.id)) return
        stoppedBeforeCompletion = true
        await this.updateCampaignAndBroadcast(campaign.id, {
          status: 'chờ xử lý',
          note: this.getZaloRuntimeCampaignStopNote(loopRuntimeStopReason)
        })
        break
      }
      // Server-mode pause is durable DB control. Stop only before the next
      // unit; an already-started target is allowed to finish below.
      const serverBoundary = await this.getServerZaloBoundaryReason(account, campaign)
      const cur = serverBoundary.paused ? null : await this.supabase.getCampaign(campaign.id)
      if (this.isServerZaloCampaign(account, campaign) && !this.running) return
      if (
        serverBoundary.paused ||
        this.isCampaignPauseRequested(campaign.id) ||
        (cur && cur.status === 'tạm dừng')
      ) {
        await this.completePauseAtBoundary(account, campaign)
        return
      }

      const needsInputScheduleClock = Boolean(detail?.schedule)
      const targetBusinessNow = this.requiresDataGroupHardEndCheck(campaign) || needsInputScheduleClock
        ? await this.getDatabaseBusinessNow()
        : undefined
      if (await this.finalizeDataGroupCampaignAtHardEnd(campaign, targetBusinessNow)) {
        await this.releaseRunningAccount(account.id)
        return
      }
      if (this.isServerZaloCampaign(account, campaign) && !this.running) return

      const accountBlockReason = this.isServerZaloCampaign(account, campaign)
        ? serverBoundary.hardStopReason
        : await this.getAccountRunBlockReason(account.id, 'đang chạy')
      if (this.isServerZaloCampaign(account, campaign) && !this.running) return
      if (accountBlockReason) {
        stoppedBeforeCompletion = true
        await this.stopCampaignForAccountCondition(account, campaign, accountBlockReason)
        await this.releaseRunningAccount(account.id)
        return
      }

      if (detail) {
        const futureSchedule = detail.schedule && targetBusinessNow
          ? this.getFutureInputSchedule(detail, targetBusinessNow)
          : null
        if (futureSchedule) {
          if (!earliestFutureInputSchedule || futureSchedule.getTime() < earliestFutureInputSchedule.getTime()) {
            earliestFutureInputSchedule = futureSchedule
          }
          continue
        }
      }

      if (detail && hasSendExclusionPrecheck(campaign.actionId, campaign.extraSettings ?? {}, account.id) &&
        await this.precheckSendExclusion(account, campaign, detail)) {
        if (this.isServerZaloCampaign(account, campaign) && !this.running) return
        continue
      }

      if (detail && this.isZaloFriendBlockedByBlocklist(campaign, detail, zaloFriendBlocklist)) {
        if (this.isServerZaloCampaign(account, campaign) && !this.running) return
        await this.markZaloFriendBlocklistSkipped(campaign, detail, zaloFriendBlocklist!)
        zaloFriendBlocklistSkippedCount += 1
        continue
      }

      if (detail && ZALO_MESSAGE_OPT_OUT_ACTION_IDS.has(campaign.actionId)) {
        try {
          zaloOptOutContext = await this.preflightZaloMessageOptOut(account, campaign, detail)
        } catch (err) {
          if (!(err instanceof SendExclusionCheckUnavailableError)) throw err
          // Data chưa nhận (chờ xử lý): giữ nguyên, nhả lượt như bước kiểm gửi lặp; lượt sau thử lại.
          await this.releaseClaimedCampaignPreflight(account, campaign, SEND_EXCLUSION_RETRY_NOTE)
          await this.logCampaignProgress(campaign, `⚠️ ${SEND_EXCLUSION_RETRY_NOTE}`).catch(() => {})
          return
        }
        if (zaloOptOutContext.blocked) continue
      }

      if (detail && isRecentDeliveryCooldownEnabled(campaign.actionId, campaign.extraSettings)) {
        try {
          const cooldown = await this.applyRecentDeliveryCooldown(account, campaign, [detail.id])
          if (!cooldown.allowedInputDataIds.has(detail.id)) {
            if (cooldown.pausedInputDataIds.has(detail.id)) {
              detail.status = 'tạm dừng'
              await this.logRecentDeliveryCooldownPauses(campaign, [detail], cooldown)
            }
            continue
          }
        } catch (err) {
          const message = `Không thể kiểm tra giới hạn gửi/đăng lặp; chiến dịch sẽ tự thử lại: ${getErrorMessage(err) || 'Lỗi không xác định'}`
          await this.releaseClaimedCampaignPreflight(account, campaign, message)
          await this.logCampaignProgress(campaign, `⚠️ ${message}`).catch(() => {})
          return
        }
      }

      if (detail && zaloOptOutContext) {
        zaloOptOutContext = await this.prepareZaloMessageOptOutLink(
          account,
          campaign,
          detail,
          zaloOptOutContext
        )
        if (zaloOptOutContext.blocked) continue
      }

      const groupPostApproval = await this.resolveGroupPostApprovalForTarget(account.id, campaign, detail)
      if (this.isServerZaloCampaign(account, campaign) && !this.running) return
      const executableTargetActionDescriptors = groupPostApproval.skipPostByKnownApproval
        ? executableActionDescriptors.filter(action => action.code !== 'fb_post_group')
        : executableActionDescriptors
      let quotaTargetActionDescriptors = groupPostApproval.skipPostByKnownApproval
        ? quotaActionDescriptors.filter(action => action.code !== 'fb_post_group')
        : quotaActionDescriptors
      let newsfeedAvailability: NewsfeedActionAvailability | undefined
      let skippedLimitActionCodes = new Set<string>()

      // Check action disable/rate limit immediately before each target.
      try {
        if (campaign.actionId === NEWSFEED_INTERACTION_ACTION_ID) {
          const continueOnActionLimit = this.shouldContinueWhenActionLimitReached(limitConfig)
          newsfeedAvailability = await this.resolveNewsfeedActionAvailability(
            account,
            campaign,
            executableTargetActionDescriptors,
            quotaTargetActionDescriptors,
            limitConfig
          )
          if (this.isServerZaloCampaign(account, campaign) && !this.running) return
          if (newsfeedAvailability.disabledStatus) {
            stoppedBeforeCompletion = true
            await this.handleLimitStatus(account, campaign, newsfeedAvailability.disabledStatus)
            break
          }
          if (!continueOnActionLimit && newsfeedAvailability.blockedLimitStatuses.length > 0) {
            stoppedBeforeCompletion = true
            await this.handleLimitStatus(account, campaign, newsfeedAvailability.blockedLimitStatuses[0])
            break
          }
          if (newsfeedAvailability.allCheckedActionsBlocked) {
            stoppedBeforeCompletion = true
            const limitStatus = newsfeedAvailability.blockedLimitStatuses[0]
            const message = newsfeedAvailability.blockedReasons.join('; ') || 'Các hành động newsfeed đang đạt giới hạn'
            if (this.isNewsfeedDailyCampaign(campaign)) {
              await this.completeNewsfeedDailyWithoutNextDay(campaign, message)
            } else if (limitStatus) {
              await this.handleLimitStatus(account, campaign, limitStatus)
            } else {
              await this.updateCampaignAndBroadcast(campaign.id, { status: 'chờ xử lý', note: message })
              await this.logCampaignProgress(campaign, `⚠️ Tạm dừng "${campaign.name}": ${message}`)
            }
            break
          }
          skippedLimitActionCodes = this.getSkippedLimitActionCodeSet(newsfeedAvailability.blockedLimitStatuses)
          await this.logSkippedLimitActionsOnce(campaign, newsfeedAvailability.blockedLimitStatuses, loggedSkippedLimitActionCodes)
        } else {
          const disabledStatus = await this.checkActionDisabled(account, executableTargetActionDescriptors)
          if (this.isServerZaloCampaign(account, campaign) && !this.running) return
          if (disabledStatus && !disabledStatus.ok) {
            stoppedBeforeCompletion = true
            await this.handleLimitStatus(account, campaign, disabledStatus)
            break
          }

          const limitResult = await this.checkActionLimitsForContinuation(account, campaign, quotaTargetActionDescriptors, limitConfig)
          if (this.isServerZaloCampaign(account, campaign) && !this.running) return
          if (limitResult.limitStatus) {
            stoppedBeforeCompletion = true
            if (await this.browseFacebookBeforeHourlyWait(account, campaign, limitResult.limitStatus, lastProcessedFacebookTarget)) return
            await this.handleLimitStatus(account, campaign, limitResult.limitStatus,
              supportsFacebookRestBrowse(campaign.actionId) && campaign.extraSettings?.facebookRestBrowse?.enabled === true &&
              limitResult.limitStatus.errorCode === LIMIT_IN_HOUR_ERROR_CODE)
            break
          }
          quotaTargetActionDescriptors = limitResult.runnableActionDescriptors
          skippedLimitActionCodes = this.getSkippedLimitActionCodeSet(limitResult.skippedLimitStatuses)
          await this.logSkippedLimitActionsOnce(campaign, limitResult.skippedLimitStatuses, loggedSkippedLimitActionCodes)
        }
      } catch (err) {
        console.error('Rate limit check error:', err)
        const message = `Không thể kiểm tra giới hạn hành động từ DB; chiến dịch sẽ tự thử lại: ${getErrorMessage(err) || 'Lỗi không xác định'}`
        await this.releaseClaimedCampaignPreflight(account, campaign, message)
        await this.logCampaignProgress(campaign, `⚠️ ${message}`).catch(() => {})
        return
      }

      const browserlessRun = this.isBrowserlessCampaign(campaign)
      const automationPage = browserlessRun
        ? { page: null, source: 'background' as const }
        : await this.getAutomationPage(account, campaign.id)
      if (this.isServerZaloCampaign(account, campaign) && !this.running) return
      const page = automationPage.page

      let currentSourceLink = ''
      if (sourceLinks.length > 0) {
        const sourceIdx = sourceLinkRotationIndex % sourceLinks.length
        currentSourceLink = sourceLinks[sourceIdx]
        sourceLinkRotationIndex = (sourceIdx + 1) % sourceLinks.length
        try {
          const updated = await this.updateCampaignAndBroadcast(campaign.id, {
            extraSettings: { ...campaign.extraSettings, sourceLinkIndex: sourceLinkRotationIndex }
          })
          campaign.extraSettings = updated.extraSettings
        } catch {}
        const targetLabel = detail ? ` cho "${this.getInputDataDisplayName(campaign, detail)}"` : ''
        await this.logCampaignProgress(campaign, `🔗 Link nguồn #${sourceIdx + 1}/${sourceLinks.length}${targetLabel}: ${currentSourceLink}`)
      }

      // Run engine v2
      let shouldStopAfterTarget = false
      let shouldCompletePauseAfterTarget = false
      let policyStopNote: string | undefined
      const mediaTempPaths: string[] = []
      try {
        // Build variables
        const groupPostShareMaxCount = Math.min(Math.max(0, this.randomBatchRemaining(campaign.id) - 1), await this.resolveGroupPostShareQuotaCapacity(
          account,
          campaign,
          limitConfig,
          groupPostApproval.skipPostByKnownApproval
        ))
        if (this.isServerZaloCampaign(account, campaign) && !this.running) return
        let groupPostShareTargets = await this.buildGroupPostShareTargets(
          campaign,
          details,
          detail,
          consumedGroupPostInputDataIds,
          groupPostShareMaxCount,
          targetBusinessNow
        )
        if (groupPostShareTargets.length > 0 && detail && isRecentDeliveryCooldownEnabled(campaign.actionId, campaign.extraSettings)) {
          try {
            const cooldown = await this.applyRecentDeliveryCooldown(
              account,
              campaign,
              [detail.id, ...groupPostShareTargets.map(target => target.id)]
            )
            for (const pausedId of cooldown.pausedInputDataIds) {
              const pausedDetail = details.find(item => item.id === pausedId)
              if (pausedDetail) pausedDetail.status = 'tạm dừng'
            }
            await this.logRecentDeliveryCooldownPauses(
              campaign,
              [
                detail,
                ...groupPostShareTargets.map(target => details.find(item => item.id === target.id))
              ],
              cooldown
            )
            groupPostShareTargets = groupPostShareTargets.filter(target =>
              cooldown.allowedInputDataIds.has(target.id)
            )
          } catch (err) {
            const message = `Không thể kiểm tra giới hạn gửi/đăng lặp; chiến dịch sẽ tự thử lại: ${getErrorMessage(err) || 'Lỗi không xác định'}`
            await this.releaseClaimedCampaignPreflight(account, campaign, message)
            await this.logCampaignProgress(campaign, `⚠️ ${message}`).catch(() => {})
            return
          }
        }
        const contentRotation = this.resolveCampaignContentRotation(campaign, i)
        const baseVariables = await this.buildVariablesV2(
          campaign,
          detail,
          account.id,
          currentSourceLink,
          contentRotation.index,
          groupPostApproval,
          mediaTempPaths,
          skippedLimitActionCodes
        )
        if (this.isServerZaloCampaign(account, campaign) && !this.running) return
        const variables = {
          ...baseVariables,
          ...this.facebookPageIdentities.get(campaign.id)?.variables(),
          ...(campaign.actionId === PAGE_INBOX_MESSAGE_ACTION_ID
            ? { pageInboxForceNavigate: !pageInboxOpenedForRun }
            : {}),
          enableGroupPostShareToJoinedGroups: campaign.extraSettings?.enableGroupPostShareToJoinedGroups === true && groupPostShareMaxCount > 0 && groupPostShareTargets.length > 0,
          groupPostShareTargets,
          groupPostShareMaxCount,
          ...(campaign.actionId === NEWSFEED_INTERACTION_ACTION_ID
            ? {
              allowNewsfeedLike: newsfeedAvailability?.allowLike ?? true,
              allowNewsfeedComment: newsfeedAvailability?.allowComment ?? true
            }
            : {})
        }

        if (account.flatformType === 'zalo') {
          this.throwIfZaloRuntimeStopping(campaign.id)
        }

        // Quota/page preparation above can outlive the earlier hard-end check;
        // finalize that lifecycle before the atomic daily/unit claim below.
        if (await this.finalizeDataGroupCampaignAtHardEnd(campaign)) {
          await this.releaseRunningAccount(account.id)
          return
        }

        // This DB transaction is the final start point for both Desktop and
        // Server: it validates the parent token/cutoff and reserves the input
        // before the workflow can produce an external side effect.
        const runUnitInputDataIds = detail
          ? [detail.id, ...groupPostShareTargets.map(target => target.id)]
          : []
        if (!await this.beginCampaignRunUnit(
          account,
          campaign,
          runUnitInputDataIds,
          { requeueRemainingOnSettle: groupPostShareTargets.length > 0 }
        )) return
        if (detail && zaloOptOutContext) {
          this.zaloMessageOptOutContexts.set(
            this.zaloMessageOptOutContextKey(campaign.id, detail.id),
            zaloOptOutContext
          )
        }
        try {
          if (detail) {
            const inputDataName = this.getInputDataDisplayName(campaign, detail)
            await this.logCampaignProgress(campaign, `▶️ Xử lý "${inputDataName}" trong chiến dịch "${campaign.name}"`)
            if (groupPostApproval.skipPostByKnownApproval) {
              const message = `Bỏ qua đăng bài vào "${inputDataName}" vì group đã biết cần duyệt bài`
              await this.logCampaignProgress(campaign, `⚠️ ${message}`)
            }
          }
        } catch (error) {
          this.rememberFailedCampaignRun(account, campaign, error)
          throw error
        }
        if (this.isRunUnitStartCancelled(account, campaign)) {
          await this.settleActiveCampaignRunUnit(account, campaign, true)
          return
        }

        const abort = new AbortController()
        let accountStopReason: string | null = null
        let accountGuardCheckInFlight = false
        const accountGuard = setInterval(() => {
          void (async () => {
            if (accountStopReason || abort.signal.aborted || accountGuardCheckInFlight) return
            accountGuardCheckInFlight = true
            try {
            if (this.isServerZaloCampaign(account, campaign)) {
              const control = await this.supabase.getZaloServerRunControlState(campaign.id, account.id)
              if (this.isServerZaloBoundaryRequested(
                control.campaignStatus,
                control.accountStatus,
                control.hardStopReason
              )) {
                this.latchServerZaloPause(campaign.id, control.campaignStatus, control.accountStatus)
                return
              }
              if (control.hardStopReason) {
                accountStopReason = this.getServerZaloHardStopMessage(control.hardStopReason)
                abort.abort()
              }
              return
            }
            const reason = await this.getAccountRunBlockReason(account.id, 'đang chạy')
            if (reason) {
              accountStopReason = reason
              abort.abort()
            }
            } finally {
              accountGuardCheckInFlight = false
            }
          })().catch(err => {
            console.error('Account run guard error:', err)
          })
        }, 5000)
        this.activeV2Aborts.set(campaign.id, abort)
        if (account.flatformType === 'zalo' && this.getZaloRuntimeStopReason(campaign.id)) abort.abort()
        if (automationPage.source === 'background' && page) {
          this.startBackgroundPreview(account.id, campaign.id, page)
        }
        const screenshotProgressLogs: BlockScreenshotProgressLog[] = []
        let milestoneWrites = Promise.resolve()
        let milestoneWriteError: unknown
        const resultBoundary = new ActionResultBoundary(campaign.id, () => abort.abort())
        const pageIdentity = this.facebookPageIdentities.get(campaign.id)
        if (pageIdentity) { pageIdentity.page = page; pageIdentity.targetStarted = false }
        try {
          const runtimeHelpers = this.createBlockRuntimeHelpers(account, campaign, detail, page, mediaTempPaths)
          if (!pageIdentity) this.markCampaignRunUnitStarted(campaign.id)
          const result = await this.engineV2.run(pageIdentity?.workflow || workflowId, variables, page, {
            organizationId: campaign.organizationId ?? account.organizationId ?? null,
            accountId: account.id,
            campaignId: campaign.id,
            campaignInputId: detail?.inputId ?? null,
            campaignInputDataId: detail?.id,
            signal: abort.signal,
            persist: true,
            runtimeHelpers,
            onBlockScreenshot: async (request, screenshotPage) => {
              const progressLog = await this.recordBlockScreenshotEvent(account, campaign, detail, request, screenshotPage)
              if (progressLog) screenshotProgressLogs.push(progressLog)
            },
            onStepProgress: (step: RunStepV2) => {
              const accepted = resultBoundary.observe(step)
              if (pageIdentity) {
                const started = pageIdentity.targetStarted
                pageIdentity.observe(step)
                if (!started && pageIdentity.targetStarted) this.markCampaignRunUnitStarted(campaign.id)
              }
              try { this.mainWindow.webContents.send(IPC_EVENTS_V2.RUN_PROGRESS, { runKey: `campaign-${campaign.id}`, step }) } catch {}
              if (accepted && campaign.actionId === NEWSFEED_INTERACTION_ACTION_ID && step.status === 'success') {
                milestoneWrites = milestoneWrites.then(async () => {
                  if (milestoneWriteError) return
                  try { await this.logNewsfeedMilestoneStep(campaign, detail, account.id, step) }
                  catch (error) { milestoneWriteError = error; abort.abort() }
                })
              }
            },
            onLog: (entry) => {
              try { this.mainWindow.webContents.send(IPC_EVENTS_V2.RUN_LOG, { runKey: `campaign-${campaign.id}`, ...entry }) } catch {}
            }
          })

          await milestoneWrites
          if (milestoneWriteError) throw milestoneWriteError
          if (resultBoundary.error) {
            // Preserve completed operations before the existing failure cleanup.
            // Rejected contracts never reach the writer or normal settlement.
            await this.logMilestonesV2(campaign, detail, account.id, resultBoundary.accepted(result.steps), false,
              screenshotProgressLogs, consumedGroupPostInputDataIds)
            throw resultBoundary.error
          }

          if (pageIdentity && !pageIdentity.targetStarted) {
            const failure = result.steps.find(step => step.status === 'error')
            await this.pauseBeforePageIdentityTarget(account, campaign, failure?.error || result.error || 'Không chuyển được sang Page đã chọn.')
            return
          }

          if (campaign.actionId === PAGE_INBOX_MESSAGE_ACTION_ID && result.steps.some(step =>
            step.blockName === 'fb_page_inbox_open' && step.status === 'success'
          )) {
            pageInboxOpenedForRun = true
          }

          // An abort cannot cancel a Zalo HTTP request that is already in
          // flight. Recheck the lifecycle immediately when the workflow
          // returns, before milestone/detail writes can make the target look
          // retryable or successfully completed by this obsolete runtime.
          if (account.flatformType === 'zalo') {
            this.throwIfZaloRuntimeStopping(campaign.id)
          }

          // Page API can finish normally with ok=false. Consume a variant only
          // after publishing, including when a later identity restore fails.
          const contentWasPublished = campaign.actionId === PAGE_POST_ACTION_ID
            ? result.steps.some(step => (
                step.blockName === 'fb_page_post_api' || step.blockName === 'fb_post_current_identity_ui'
              ) && step.status === 'success' && (
                step.output?.ok === true || step.output?.posted === true
              ))
            : result.status === 'completed'
          if (!this.campaignContentPreparationRuns.has(campaign.id) && contentWasPublished && contentRotation.count > 1) {
            await this.advanceCampaignContentRotation(campaign, contentRotation)
          }

          // Per-milestone logging — scan steps theo block_name
          const milestoneSummary = await this.logMilestonesV2(
            campaign,
            detail,
            account.id,
            result.steps,
            result.status === 'completed',
            screenshotProgressLogs,
            consumedGroupPostInputDataIds
          )

          const resultEffects = managedTargetEffects(campaign.id, detail?.id)
          if (resultEffects) {
            milestoneSummary.hasSuccess = resultEffects.badTargetEffect === 'reset'
            milestoneSummary.hasFailure = resultEffects.badTargetEffect === 'increment'
            milestoneSummary.hasHardFailure = resultEffects.badTargetEffect === 'increment'
            milestoneSummary.hasError = false
          }

          // Persist the successful lookup/quota first, then hand the failed
          // exclusion gate to token-checked cleanup without rewriting its input.
          if (zaloOptOutContext?.sendExclusionError) throw zaloOptOutContext.sendExclusionError

          if (this.isServerZaloCampaign(account, campaign)) {
            const control = await this.supabase.getZaloServerRunControlState(campaign.id, account.id)
            if (this.isServerZaloBoundaryRequested(
              control.campaignStatus,
              control.accountStatus,
              control.hardStopReason
            )) {
              this.latchServerZaloPause(campaign.id, control.campaignStatus, control.accountStatus)
            } else if (control.hardStopReason && !accountStopReason) {
              accountStopReason = this.getServerZaloHardStopMessage(control.hardStopReason)
            }
          }

          const campaignPauseRequested = this.isCampaignPauseRequested(campaign.id) ||
            this.serverZaloPauseBoundaries.has(campaign.id)
          const pauseCancelledRun = campaignPauseRequested && !accountStopReason && result.status === 'cancelled'
          const runtimeStopReason = account.flatformType === 'zalo'
            ? this.getZaloRuntimeStopReason(campaign.id)
            : null
          const runtimeModeStopRequested = runtimeStopReason !== null
          if (runtimeModeStopRequested && this.isZaloRuntimeWriteBarrierActive(campaign.id)) return
          let runtimeStopTriggered = false
          const committedDeliveryMustNotRetry = milestoneSummary.preventInputRetry || (
            milestoneSummary.deliveryCommitted === true && (Boolean(accountStopReason) || result.status === 'cancelled')
          )

          if (accountStopReason && !runtimeModeStopRequested) {
            if (detail && !committedDeliveryMustNotRetry) {
              await this.supabase.updateCampaignInputData(detail.id, {
                status: 'chờ xử lý',
                note: this.withZaloMessageOptOutWarnings(accountStopReason, zaloOptOutContext)
              })
            }
            await this.stopCampaignForAccountCondition(account, campaign, accountStopReason,
              milestoneSummary.stopAfterTarget ? milestoneSummary.pendingNote : undefined)
            shouldStopAfterTarget = true
          }

          if (detail && (runtimeModeStopRequested || !accountStopReason || committedDeliveryMustNotRetry)) {
            if (runtimeModeStopRequested) {
              await this.supabase.updateCampaignInputData(detail.id, {
                status: 'hoàn thành',
                note: this.withZaloMessageOptOutWarnings(
                  this.getZaloRuntimeUncertainNote(runtimeStopReason), zaloOptOutContext
                )
              })
              consumedGroupPostInputDataIds.add(detail.id)
            } else if (committedDeliveryMustNotRetry) {
              await this.supabase.updateCampaignInputData(detail.id, {
                status: 'hoàn thành',
                note: this.withZaloMessageOptOutWarnings(milestoneSummary.inputCompletionNote || (
                  accountStopReason
                    ? `${accountStopReason}. Tin nhắn đã được gửi; không tự chạy lại data để tránh gửi trùng.`
                    : 'Tin nhắn đã được gửi; không tự chạy lại data để tránh gửi trùng.'
                ), zaloOptOutContext)
              })
              consumedGroupPostInputDataIds.add(detail.id)
            } else if (result.status === 'completed') {
              if (milestoneSummary.optOutBlocked) {
                // Helper tìm SĐT đã chuyển chính input đang claim sang tạm dừng.
                // Không ghi đè thành hoàn thành sau khi workflow kết thúc.
                consumedGroupPostInputDataIds.add(detail.id)
              } else if (milestoneSummary.resetInputToPending) {
                await this.supabase.updateCampaignInputData(detail.id, {
                  status: 'chờ xử lý',
                  note: this.withZaloMessageOptOutWarnings(
                    milestoneSummary.pendingNote || '', zaloOptOutContext
                  ) || ''
                })
              } else {
                const skippedNote = !milestoneSummary.hasFailure && !milestoneSummary.hasError
                  ? milestoneSummary.skippedInputNote : undefined
                await this.supabase.updateCampaignInputData(detail.id, {
                  status: 'hoàn thành',
                  note: this.withZaloMessageOptOutWarnings(skippedNote || null, zaloOptOutContext)
                })
                consumedGroupPostInputDataIds.add(detail.id)
                await this.logCampaignProgress(campaign, skippedNote
                  ? `ℹ️ Bỏ qua "${this.getInputDataDisplayName(campaign, detail)}": ${skippedNote}`
                  : `✅ Hoàn thành "${this.getInputDataDisplayName(campaign, detail)}"`)
              }
            } else if (pauseCancelledRun) {
              await this.supabase.updateCampaignInputData(detail.id, {
                status: 'chờ xử lý',
                note: this.withZaloMessageOptOutWarnings(CAMPAIGN_PAUSE_PENDING_NOTE, zaloOptOutContext)
              })
            } else {
              // campaign_input_data enum không có 'lỗi' — set 'hoàn thành' + note (chi tiết lỗi đã ở campaign_details)
              const errMsg = result.error || 'Lỗi không xác định'
              await this.supabase.updateCampaignInputData(detail.id, {
                status: 'hoàn thành',
                note: this.withZaloMessageOptOutWarnings(errMsg, zaloOptOutContext)
              })
              consumedGroupPostInputDataIds.add(detail.id)
              await this.logCampaignProgress(campaign, `❌ Lỗi "${this.getInputDataDisplayName(campaign, detail)}": ${errMsg}`)
            }
          }

          if (!accountStopReason && !pauseCancelledRun && !runtimeModeStopRequested) {
            const friendFailures = milestoneSummary.facebookFriendFailures || []
            const lastErrorStep = [...result.steps].reverse().find(step => step.status === 'error')
            const friendErrorHandled = lastErrorStep?.blockName === 'fb_add_friend' && friendFailures.length > 0
            const policyOptions: TargetErrorPolicyOptions = { targetCounter: {}, campaignDecision: { paused: false } }
            const explicitPolicies = await this.finalizeExplicitResultPolicies(account, campaign, detail?.id, milestoneSummary, policyOptions)
            runtimeStopTriggered ||= explicitPolicies.triggered
            shouldStopAfterTarget ||= explicitPolicies.triggered
            // A completed friend click remains a success when only its trailing
            // delay was cancelled. Real step failures still use their policy.
            const cancelledAfterDelivery = result.status === 'cancelled' &&
              milestoneSummary.deliveryCommitted === true && !lastErrorStep && !result.error
            const runtimeError = result.status !== 'completed' && !friendErrorHandled && !cancelledAfterDelivery
              ? this.normalizeRuntimeError(campaign, result.steps, result.error)
              : null

            if (
              runtimeError &&
              this.isNewsfeedDailyCampaign(campaign) &&
              runtimeError.errorCode !== COMMENT_FREQUENCY_LIMIT_ERROR_CODE
            ) {
              await this.completeNewsfeedDailyWithoutNextDay(campaign, runtimeError.message)
              runtimeStopTriggered = true
              shouldStopAfterTarget = true
            } else if (runtimeError) {
              const handled = await this.handleCampaignBadTarget(
                account,
                campaign,
                detail?.id,
                runtimeError.errorCode,
                runtimeError.actionCode,
                {
                  message: runtimeError.message,
                  runId: result.runId ? String(result.runId) : undefined
                },
                policyOptions
              )
              runtimeStopTriggered ||= handled.triggered
              shouldStopAfterTarget ||= handled.triggered
            } else if (
              !explicitPolicies.coversBadTarget && (milestoneSummary.hasError ||
              milestoneSummary.hasHardFailure ||
              (milestoneSummary.hasFailure && !milestoneSummary.hasSuccess))
            ) {
              const handled = await this.handleCampaignBadTarget(
                account,
                campaign,
                detail?.id,
                'err_undefined',
                executableTargetActionDescriptors[0]?.code,
                {
                  message: this.getMilestoneBadReason(milestoneSummary),
                  thresholdReason: this.getMilestoneBadRootReason(milestoneSummary),
                  runId: result.runId ? String(result.runId) : undefined
                },
                policyOptions
              )
              runtimeStopTriggered ||= handled.triggered
              shouldStopAfterTarget ||= handled.triggered
            } else if (milestoneSummary.hasSuccess && !friendFailures.some(failure => failure.policy?.countsTowardBadTarget !== false)) {
              await this.resetCampaignBadTargetCount(campaign)
            }

            for (const failure of friendFailures) {
              const replacements = {
                message: failure.message,
                actionName: 'Kết bạn',
                runId: result.runId ? String(result.runId) : undefined
              }
              const options = { ...policyOptions, policy: failure.policy, explicitOnly: true }
              const handled = failure.policy?.countsTowardBadTarget === false
                ? await this.applyRuntimeErrorPolicy(account, campaign, failure.errorCode, 'fb_add_friend', replacements, options)
                : await this.handleCampaignBadTarget(account, campaign, detail?.id, failure.errorCode, 'fb_add_friend', replacements, options)
              runtimeStopTriggered ||= handled.triggered
              shouldStopAfterTarget ||= handled.triggered
            }
          }

          if (milestoneSummary.stopAfterTarget && !runtimeModeStopRequested) {
            const latestCampaign = await this.supabase.getCampaign(campaign.id).catch(() => null)
            policyStopNote = latestCampaign?.note || milestoneSummary.pendingNote ||
              'Tài khoản Zalo cần kiểm tra lại trước khi chạy tiếp'
            if (!latestCampaign || latestCampaign.status === 'đang chạy') {
              policyStopNote = milestoneSummary.pendingNote || 'Tài khoản Zalo cần kiểm tra lại trước khi chạy tiếp'
              await this.updateCampaignAndBroadcast(campaign.id, {
                status: 'chờ xử lý',
                note: policyStopNote
              })
            }
            await this.logCampaignProgress(campaign, `⏸ Dừng chiến dịch: ${
              milestoneSummary.pendingNote || latestCampaign?.note || 'Tài khoản Zalo cần kiểm tra lại trước khi chạy tiếp'
            }`)
            shouldStopAfterTarget = true
          }

          if (runtimeModeStopRequested && this.isZaloRuntimeWriteBarrierActive(campaign.id)) return
          if (runtimeModeStopRequested) {
            await this.updateCampaignAndBroadcast(campaign.id, {
              status: 'chờ xử lý',
              note: this.getZaloRuntimeCampaignStopNote(runtimeStopReason)
            })
            shouldStopAfterTarget = true
          }

          if (campaignPauseRequested && !runtimeModeStopRequested) {
            if (!accountStopReason && !runtimeStopTriggered) {
              shouldCompletePauseAfterTarget = true
              shouldStopAfterTarget = true
            } else {
              this.pauseRequests.delete(campaign.id)
            }
          }
        } catch (err: any) {
          await milestoneWrites
          if (milestoneWriteError) throw milestoneWriteError
          if (err instanceof ResultContractError) throw err
          // A pause RPC may have committed despite a lost response. Generic
          // target error handling must not overwrite that paused row or retry it.
          if (zaloOptOutContext?.sendExclusionError) throw zaloOptOutContext.sendExclusionError
          // Identity cleanup cannot rewrite a finished target or contribute to
          // bad-target counters/quota. Only the run cleanup pauses the owner.
          if (pageIdentity?.restoreError) throw err
          if (pageIdentity && !pageIdentity.targetStarted) {
            await this.pauseBeforePageIdentityTarget(account, campaign, getErrorMessage(err))
            return
          }
          if (this.attemptedRunErrorPolicies.has(campaign.id)) throw err
          const errMsg = err?.message || String(err)
          if (this.isServerZaloCampaign(account, campaign)) {
            const control = await this.supabase.getZaloServerRunControlState(campaign.id, account.id).catch(() => null)
            if (control && this.isServerZaloBoundaryRequested(
              control.campaignStatus,
              control.accountStatus,
              control.hardStopReason
            )) {
              this.latchServerZaloPause(campaign.id, control.campaignStatus, control.accountStatus)
            } else if (control?.hardStopReason && !accountStopReason) {
              accountStopReason = this.getServerZaloHardStopMessage(control.hardStopReason)
            }
          }
          const campaignPauseRequested = this.isCampaignPauseRequested(campaign.id) ||
            this.serverZaloPauseBoundaries.has(campaign.id)
          const pauseAbortTriggered = campaignPauseRequested && !accountStopReason && abort.signal.aborted
          const runtimeStopReason = account.flatformType === 'zalo'
            ? this.getZaloRuntimeStopReason(campaign.id)
            : null
          const runtimeModeAbortTriggered = runtimeStopReason !== null
          if (runtimeModeAbortTriggered && this.isZaloRuntimeWriteBarrierActive(campaign.id)) return
          let runtimeStopTriggered = false
          if (detail) {
            const nextStatus = runtimeModeAbortTriggered
              ? 'hoàn thành'
              : accountStopReason || pauseAbortTriggered
                ? 'chờ xử lý'
                : 'hoàn thành'
            await this.supabase.updateCampaignInputData(detail.id, {
              status: nextStatus,
              note: this.withZaloMessageOptOutWarnings(runtimeModeAbortTriggered
                ? this.getZaloRuntimeUncertainNote(runtimeStopReason)
                : accountStopReason || (pauseAbortTriggered ? CAMPAIGN_PAUSE_PENDING_NOTE : errMsg),
              zaloOptOutContext)
            })
            if (nextStatus === 'hoàn thành') consumedGroupPostInputDataIds.add(detail.id)
          }
          if (runtimeModeAbortTriggered && this.isZaloRuntimeWriteBarrierActive(campaign.id)) return
          if (runtimeModeAbortTriggered) {
            await this.updateCampaignAndBroadcast(campaign.id, {
              status: 'chờ xử lý',
              note: this.getZaloRuntimeCampaignStopNote(runtimeStopReason)
            })
            shouldStopAfterTarget = true
          } else if (pauseAbortTriggered) {
            shouldCompletePauseAfterTarget = true
            shouldStopAfterTarget = true
          } else if (accountStopReason) {
            await this.stopCampaignForAccountCondition(account, campaign, accountStopReason)
            shouldStopAfterTarget = true
          } else {
            const runtimeError = this.normalizeRuntimeError(campaign, [], errMsg)
            if (
              this.isNewsfeedDailyCampaign(campaign) &&
              runtimeError.errorCode !== COMMENT_FREQUENCY_LIMIT_ERROR_CODE
            ) {
              await this.completeNewsfeedDailyWithoutNextDay(campaign, runtimeError.message)
              runtimeStopTriggered = true
              shouldStopAfterTarget = true
            } else {
              const handled = await this.handleCampaignBadTarget(
                account,
                campaign,
                detail?.id,
                runtimeError.errorCode,
                runtimeError.actionCode,
                { message: runtimeError.message }
              )
              runtimeStopTriggered = handled.triggered
              shouldStopAfterTarget = handled.triggered
            }
          }
          if (!pauseAbortTriggered && !runtimeModeAbortTriggered) {
            await this.logCampaignProgress(campaign, `❌ Lỗi engine v2 "${campaign.name}": ${errMsg}`)
            while (screenshotProgressLogs.length > 0) {
              const progressLog = screenshotProgressLogs.shift()
              if (!progressLog) continue
              await this.logCampaignProgress(campaign, progressLog.storedMessage, {
                realtimeMessage: progressLog.realtimeMessage,
                realtimeAction: progressLog.action
              })
            }
          }
          if (campaignPauseRequested && !pauseAbortTriggered && !runtimeModeAbortTriggered) {
            if (!accountStopReason && !runtimeStopTriggered) {
              shouldCompletePauseAfterTarget = true
              shouldStopAfterTarget = true
            } else {
              this.pauseRequests.delete(campaign.id)
            }
          }
        } finally {
          clearInterval(accountGuard)
          // Page campaigns keep their preview through the restore-only workflow.
          if (automationPage.source === 'background' && page && !pageIdentity) {
            this.stopBackgroundPreview(account.id, campaign.id)
          }
          this.activeV2Aborts.delete(campaign.id)
        }
      } catch (err) {
        if (this.isCampaignMediaResolveError(err)) {
          await this.pauseCampaignForMediaError(campaign, detail, err)
          shouldStopAfterTarget = true
        } else {
          throw err
        }
      } finally {
        this.cleanupCampaignMediaTempFiles(mediaTempPaths)
        if (detail) {
          this.sendExclusionLabels.delete(campaign.id)
          this.zaloMessageOptOutContexts.delete(
            this.zaloMessageOptOutContextKey(campaign.id, detail.id)
          )
        }
      }

      // Account-stop/pause handling above contains awaits. A mode change can
      // arrive during one of those writes, so make the lifecycle decision one
      // final time and let uncertainty be the authoritative last state.
      const postTargetRuntimeStopReason = account.flatformType === 'zalo'
        ? this.getZaloRuntimeStopReason(campaign.id)
        : null
      if (postTargetRuntimeStopReason) {
        if (this.isZaloRuntimeWriteBarrierActive(campaign.id)) return
        if (detail) {
          await this.supabase.updateCampaignInputData(detail.id, {
            status: 'hoàn thành',
            note: this.withZaloMessageOptOutWarnings(
              this.getZaloRuntimeUncertainNote(postTargetRuntimeStopReason), zaloOptOutContext
            )
          })
          if (this.isZaloRuntimeWriteBarrierActive(campaign.id)) return
          consumedGroupPostInputDataIds.add(detail.id)
        }
        await this.updateCampaignAndBroadcast(campaign.id, {
          status: 'chờ xử lý',
          note: this.getZaloRuntimeCampaignStopNote(postTargetRuntimeStopReason)
        })
        shouldCompletePauseAfterTarget = false
        shouldStopAfterTarget = true
      }

      // The target and every secondary group-share result are now fully
      // recorded. Settle before pause/stop/sleep/finalization so unused leased
      // candidates return to pending while the campaign is still running.
      if (!await this.settleActiveCampaignRunUnit(account, campaign)) return

      if (supportsFacebookRestBrowse(campaign.actionId) && detail) lastProcessedFacebookTarget = detail

      if (shouldCompletePauseAfterTarget) {
        await this.completePauseAtBoundary(account, campaign, policyStopNote)
        return
      }

      if (shouldStopAfterTarget) {
        stoppedBeforeCompletion = true
        break
      }

      if (zaloOptOutContext?.blocked) continue

      // Sleep between details
      if (i < targets.length - 1 || this.facebookRandomTurns.has(campaign.id)) {
        const sleepTime = this.getEffectiveSleepBetweenActions(account, limitConfig)
        if (sleepTime > 0) {
          await this.logCampaignProgress(campaign, `⏳ Nghỉ ${sleepTime}s trước khi xử lý mục tiếp theo...`)
          const sleepResult = await this.sleepBetweenTargets(campaign, sleepTime, account)
          if (sleepResult.status === 'paused') {
            await this.completePauseAtBoundary(account, campaign)
            return
          }
          if (sleepResult.status === 'hard-stop') {
            await this.stopCampaignForAccountCondition(account, campaign, sleepResult.reason)
            await this.releaseRunningAccount(account.id)
            return
          }
          if (sleepResult.status === 'boundary') {
            return
          }
          if (sleepResult.status === 'stopped') return
        }
      }
    }

    if (!stoppedBeforeCompletion) {
      if (earliestFutureInputSchedule) {
        await this.deferCampaignUntilFutureInput(campaign, earliestFutureInputSchedule)
      } else {
        await this.handleCampaignCompletion(campaign)
      }
    }
    await this.releaseRunningAccount(account.id)
  }

  private shouldUseFacebookGroupInviteBatch(campaign: Campaign): boolean {
    return campaign.actionId === FACEBOOK_GROUP_INVITE_ACTION_ID
  }

  private getFacebookGroupInviteActionDescriptor(
    actionDescriptors: CampaignActionDescriptor[]
  ): CampaignActionDescriptor {
    return actionDescriptors.find(action => action.code === FACEBOOK_GROUP_INVITE_ACTION_CODE) || {
      code: FACEBOOK_GROUP_INVITE_ACTION_CODE,
      name: this.getAccountActionName(FACEBOOK_GROUP_INVITE_ACTION_CODE)
    }
  }

  private async executeFacebookGroupInviteBatchCampaign(
    account: AutoAccount,
    campaign: Campaign,
    workflowId: number,
    details: CampaignInputData[],
    executableActionDescriptors: CampaignActionDescriptor[],
    quotaActionDescriptors: CampaignActionDescriptor[]
  ): Promise<void> {
    const extra = campaign.extraSettings || {}
    const groupUrl = this.firstNonEmptyString(extra.facebookGroupInviteTargetGroupUrl, extra.facebookGroupInviteTargetGroupUid)
    const groupName = this.firstNonEmptyString(extra.facebookGroupInviteTargetGroupName, groupUrl)
    const groupUid = this.firstNonEmptyString(extra.facebookGroupInviteTargetGroupUid)

    if (!groupUrl) {
      const note = 'Vui lòng chọn group nhận lời mời trước khi chạy chiến dịch'
      await this.updateCampaignAndBroadcast(campaign.id, { status: 'chờ xử lý', note })
      await this.logCampaignProgress(campaign, `⚠️ ${note}`)
      await this.releaseRunningAccount(account.id)
      return
    }

    if (details.length === 0) {
      const note = 'Không có bạn bè cần mời vào group'
      await this.updateCampaignAndBroadcast(campaign.id, { status: 'chờ xử lý', note })
      await this.logCampaignProgress(campaign, `⚠️ ${note}`)
      await this.releaseRunningAccount(account.id)
      return
    }

    const actionDescriptor = this.getFacebookGroupInviteActionDescriptor(executableActionDescriptors)
    const shouldCheckQuota = quotaActionDescriptors.some(action => action.code === actionDescriptor.code)
    const limitConfig = extra.actionLimits
    let stoppedBeforeCompletion = false
    let earliestFutureInputSchedule: Date | null = null
    let batchIndex = 0

    while (true) {
      // A group-invite workflow owns one batch as its current unit. Let that
      // unit finish, but never open the next Facebook form after hard end.
      if (await this.finalizeDataGroupCampaignAtHardEnd(campaign)) {
        await this.releaseRunningAccount(account.id)
        return
      }

      const cur = await this.supabase.getCampaign(campaign.id)
      if (this.isCampaignPauseRequested(campaign.id) || (cur && cur.status === 'tạm dừng')) {
        await this.completePauseAtBoundary(account, campaign)
        return
      }

      const accountBlockReason = await this.getAccountRunBlockReason(account.id, 'đang chạy')
      if (accountBlockReason) {
        stoppedBeforeCompletion = true
        await this.stopCampaignForAccountCondition(account, campaign, accountBlockReason)
        await this.releaseRunningAccount(account.id)
        return
      }

      details = await this.supabase.listCampaignInputData(campaign.id)
      const scheduleNow = details.some(detail =>
        detail.status === 'chờ xử lý' && Boolean(detail.schedule)
      )
        ? await this.getDatabaseBusinessNow()
        : null
      const pendingTargets: FacebookGroupInviteTarget[] = []
      earliestFutureInputSchedule = null
      for (const detail of details) {
        if (detail.status !== 'chờ xử lý') continue
        const futureSchedule = detail.schedule && scheduleNow
          ? this.getFutureInputSchedule(detail, scheduleNow)
          : null
        if (futureSchedule) {
          if (!earliestFutureInputSchedule || futureSchedule.getTime() < earliestFutureInputSchedule.getTime()) {
            earliestFutureInputSchedule = futureSchedule
          }
          continue
        }
        pendingTargets.push(this.createFacebookGroupInviteTarget(detail))
      }

      if (pendingTargets.length === 0) break
      if (this.randomBatchRemaining(campaign.id) === 0) {
        await this.finishRandomBudget(account, campaign)
        return
      }

      if (await this.stopCampaignAtRunBoundaryIfNeeded(account, campaign)) {
        return
      }

      const capacity = await this.getFacebookGroupInviteBatchCapacity(
        account,
        campaign,
        actionDescriptor,
        shouldCheckQuota,
        limitConfig
      )
      if (!capacity.ok || capacity.capacity < 1) {
        stoppedBeforeCompletion = true
        await this.handleLimitStatus(account, campaign, capacity.limitStatus || {
          ok: false,
          actionCode: actionDescriptor.code,
          actionName: actionDescriptor.name,
          reason: `Hành động "${actionDescriptor.name}" đang đạt giới hạn`
        })
        break
      }

      // Limit/quota reads can outlive the schedule boundary. Recheck before
      // handing any target to the batch workflow.
      if (await this.finalizeDataGroupCampaignAtHardEnd(campaign)) {
        await this.releaseRunningAccount(account.id)
        return
      }

      if (await this.stopCampaignBeforeNewUnitIfNeeded(account, campaign)) {
        return
      }

      const batch = pendingTargets.slice(0, Math.min(FACEBOOK_GROUP_INVITE_BATCH_MAX_SIZE, this.randomBatchRemaining(campaign.id)))
      batchIndex += 1
      const outcome = await this.runFacebookGroupInviteBatch(
        account,
        campaign,
        workflowId,
        batch,
        actionDescriptor,
        {
          groupUrl,
          groupName,
          groupUid,
          quotaCapacity: capacity.capacity,
          batchIndex
        }
      )

      if (outcome.paused) {
        await this.completePauseAtBoundary(account, campaign)
        return
      }
      if (outcome.stop) {
        stoppedBeforeCompletion = true
        break
      }
    }

    if (!stoppedBeforeCompletion) {
      if (earliestFutureInputSchedule) {
        await this.deferCampaignUntilFutureInput(campaign, earliestFutureInputSchedule)
      } else {
        await this.handleCampaignCompletion(campaign)
      }
    }
    await this.releaseRunningAccount(account.id)
  }

  /**
   * Mời vào group chạy bằng engine: bộ cũ mời theo lô (runFacebookGroupInviteBatch, block đọc danh sách người mời và group nhận lời mời từ
   * biến), engine chạy từng data nên truyền lô một người với đúng các biến đó. Thử thật 17/11: thiếu các biến này thì block báo
   * "Link group nhận lời mời không hợp lệ" ở mọi data.
   */
  private facebookGroupInviteEngineVariables(campaign: Campaign, detail: CampaignInputData): Record<string, unknown> {
    const extra = campaign.extraSettings || {}
    const groupUrl = this.firstNonEmptyString(extra.facebookGroupInviteTargetGroupUrl, extra.facebookGroupInviteTargetGroupUid)
    const target = this.createFacebookGroupInviteTarget(detail)
    return {
      facebookGroupInviteTargetGroupUrl: groupUrl,
      facebookGroupInviteTargetGroupName: this.firstNonEmptyString(extra.facebookGroupInviteTargetGroupName, groupUrl),
      facebookGroupInviteTargetGroupUid: this.firstNonEmptyString(extra.facebookGroupInviteTargetGroupUid),
      // Lượt engine đã nhận hạn mức cho đúng một lời mời.
      facebookGroupInviteQuotaCapacity: 1,
      facebookGroupInviteTargets: [{ inputDataId: target.inputDataId, name: target.name, uid: target.uid, url: target.url, inputData: target.inputData }]
    }
  }

  private createFacebookGroupInviteTarget(detail: CampaignInputData): FacebookGroupInviteTarget {
    const uid = this.firstNonEmptyString(detail.uid)
    const name = this.firstNonEmptyString(detail.name, uid)
    return {
      detail,
      inputDataId: detail.id,
      name,
      uid,
      url: uid,
      inputData: {
        id: detail.id,
        name: detail.name || '',
        phone: detail.phone || '',
        uid: detail.uid || '',
        email: detail.email || '',
        info1: detail.info1 || '',
        info2: detail.info2 || '',
        info3: detail.info3 || '',
        info4: detail.info4 || '',
        info5: detail.info5 || ''
      }
    }
  }

  private async getFacebookGroupInviteBatchCapacity(
    account: AutoAccount,
    campaign: Campaign,
    actionDescriptor: CampaignActionDescriptor,
    shouldCheckQuota: boolean,
    limitConfig?: CampaignActionLimitSettings
  ): Promise<FacebookGroupInviteCapacity> {
    const disabledStatus = await this.supabase.getAccountActionDisabledStatus(
      account.id,
      actionDescriptor.code,
      actionDescriptor.name
    )
    if (!disabledStatus.ok) return { ok: false, capacity: 0, limitStatus: disabledStatus }
    if (!shouldCheckQuota) return { ok: true, capacity: FACEBOOK_GROUP_INVITE_BATCH_MAX_SIZE }

    const entitlements = await loadCurrentUserEffectiveEntitlements()
    const actionLimitConfig = this.getActionLimitConfig(actionDescriptor.code, limitConfig, account, entitlements)
    const limitStatus = await this.supabase.getAccountRateLimitStatus(
      account.id,
      actionDescriptor.code,
      actionDescriptor.name,
      actionLimitConfig
    )
    if (!limitStatus.ok) return { ok: false, capacity: 0, limitStatus }

    const dailyLimit = limitStatus.dailyLimit ?? actionLimitConfig?.dailyLimit ?? 30
    const dailyActionCount = limitStatus.dailyActionCount ?? 0
    const windowLimit = limitStatus.windowLimit ?? actionLimitConfig?.rateLimitCount ?? 9
    const windowActionCount = limitStatus.windowActionCount ?? 0
    const dailyRemaining = Math.max(0, dailyLimit - dailyActionCount)
    const windowRemaining = Math.max(0, windowLimit - windowActionCount)
    const capacity = Math.min(FACEBOOK_GROUP_INVITE_BATCH_MAX_SIZE, dailyRemaining, windowRemaining)

    if (capacity < 1) {
      return {
        ok: false,
        capacity: 0,
        limitStatus: {
          ok: false,
          actionCode: actionDescriptor.code,
          actionName: actionDescriptor.name,
          currentCount: Math.max(dailyActionCount, windowActionCount),
          limit: Math.min(dailyLimit, windowLimit),
          dailyActionCount,
          dailyLimit,
          windowActionCount,
          windowLimit,
          windowMinutes: limitStatus.windowMinutes,
          reason: `Hành động "${actionDescriptor.name}" không còn quota để mời vào group`
        }
      }
    }

    return { ok: true, capacity }
  }

  // ============================================================
  // ENGINE V2 FACEBOOK (docs/CAMPAIGN_OUTCOME_ENGINE_FACEBOOK_PLAN.md, cách C)
  // Workflow cho engine (auto_engine_workflows) chạy từ DB như bộ cũ; lõi engine giữ lease, dấu "sắp gửi" theo mốc và chỉ thị của DB.
  // Dòng lịch sử dựng bằng chính bộ dựng của bộ cũ ở chế độ thu lại (writeCampaignDetail) rồi báo lên engine theo khoá mốc; DB quyết
  // định chính sách lỗi, hạn mức, data đi đâu. Mọi việc của một data giữ đúng thứ tự bộ cũ (executeCampaignV2).
  // ============================================================

  /** Host của bộ chạy engine Facebook (engineAdapters/facebook/desktopFacebookRunner.ts). */
  private createFacebookEngineHost(): DesktopFacebookHost {
    return {
      enabled: () => getCurrentUser()?.facebookEngineV2 === true,
      limitCheckActionCodes: async campaign => {
        const action = await this.supabase.getCampaignAction(campaign.actionId)
        return action && Array.isArray(action.limitCheckActionCodes) ? action.limitCheckActionCodes : null
      },
      sleepBetweenActionsSeconds: (account, campaign) => this.getEffectiveSleepBetweenActions(account, campaign.extraSettings?.actionLimits),
      openUnit: (account, campaign, signal) => this.openFacebookEngineUnit(account, campaign, signal)
    }
  }

  /** Quét data website (V618): tài khoản Website chạy bằng engine v2 khi tổ chức nằm trong web_scan.campaigns (chốt lúc đăng nhập). */
  private createWebEngineHost(): DesktopWebHost {
    return {
      enabled: () => getCurrentUser()?.webScanEnabled === true,
      limits: () => getCurrentUser()?.webScanLimits ?? WEB_SCAN_DEFAULT_LIMITS,
      postEnabled: () => getCurrentUser()?.webPostEnabled === true && getCurrentUser()?.webPostAutoPost === true,
      postLimits: () => getCurrentUser()?.webPostLimits ?? LISTING_POST_DEFAULT_LIMITS,
      openUnit: (account, campaign, signal) => this.openWebEngineUnit(account, campaign, signal)
    }
  }

  private async openWebEngineUnit(account: AutoAccount, campaign: Campaign, signal: AbortSignal): Promise<WebUnitSession> {
    const postSite = getListingSiteByActionId(campaign.actionId)
    if (postSite) return this.openListingPostUnit(account, campaign, postSite, signal)
    const issues: ConfigIssue[] = []
    const site = getWebScanSite(campaign.actionId) as WebScanSite
    const settings = normalizeWebScanCampaignSettings(campaign.extraSettings?.webScan, site)
    let blocks = new Map<string, string>()
    try {
      blocks = await loadWebScanBlocks(WEB_SCAN_BLOCK_NAMES, signal)
    } catch (error) {
      console.error('[CampaignEngine] failed to load web scan blocks', { campaignId: campaign.id, error })
    }
    if (WEB_SCAN_BLOCK_NAMES.some(name => !blocks.has(name))) {
      issues.push({ errorCode: 'err_system_block_load', publicCode: 'SYS03', scope: 'campaign', field: 'workflow',
        message: 'Chưa tải được các bước quét data website, vui lòng thử lại sau' })
    }
    const sleepSeconds = webScanSleepSeconds(campaign, getCurrentUser()?.webScanLimits ?? WEB_SCAN_DEFAULT_LIMITS)
    return {
      issues,
      runTarget: api => this.runWebEngineTarget(account, campaign, site, settings, blocks, sleepSeconds, api),
      close: async () => { this.stopBackgroundPreview(account.id, campaign.id) }
    }
  }

  /**
   * Chiến dịch đăng tin BĐS (web_post_<trang>, V740): block "[engine] web_post_<trang>_*" của DB trên trang chạy ngầm của tài khoản theo trang.
   * Thiếu block (DB chưa có V740) thì lõi báo SYS03 và dừng lượt; tài khoản không phải tài khoản của trang thì CFG02.
   */
  private async openListingPostUnit(account: AutoAccount, campaign: Campaign, site: ListingSite, signal: AbortSignal): Promise<WebUnitSession> {
    const issues: ConfigIssue[] = []
    const names = LISTING_POST_BLOCK_NAMES[site] || []
    let blocks = new Map<string, string>()
    try {
      if (names.length) blocks = await loadWebScanBlocks(names, signal)
    } catch (error) {
      console.error('[CampaignEngine] failed to load listing post blocks', { campaignId: campaign.id, error })
    }
    if (!names.length || names.some(name => !blocks.has(name))) {
      issues.push({ errorCode: 'err_system_block_load', publicCode: 'SYS03', scope: 'campaign', field: 'workflow',
        message: 'Chưa tải được các bước đăng tin, vui lòng thử lại sau' })
    }
    if (account.webSite && account.webSite !== site) {
      issues.push({ errorCode: 'err_campaign_config_invalid', publicCode: 'CFG02', scope: 'campaign', field: 'account',
        message: `Tài khoản đã chọn không phải tài khoản ${LISTING_SITE_LABELS[site]}` })
    }
    const settings = parseListingCampaignSettings(campaign.extraSettings?.listingPost)
    const spec = getListingSiteSpecs()[site] ?? null
    return {
      issues,
      runTarget: api => this.runListingPostEngineTarget(account, campaign, site, settings, spec, blocks, api),
      close: async () => { this.stopBackgroundPreview(account.id, campaign.id) }
    }
  }

  /** Một tin của chiến dịch đăng tin: đọc tin gốc, tải ảnh về máy, chạy block của trang, báo kết quả (listingPostTarget.ts). */
  private async runListingPostEngineTarget(account: AutoAccount, campaign: Campaign, site: ListingSite, settings: ListingCampaignSettings | null,
    spec: ListingSiteSpec | null, blocks: ReadonlyMap<string, string>, api: WorkflowTargetApi): Promise<WorkflowTargetEnd> {
    // Chỉ máy dev đặt biến này: điền form như thật rồi dừng trước nút đăng tin (listingPostTarget.ts stopBeforeSubmit).
    const stopBeforeSubmit = process.env.AKA_LISTING_POST_STOP_BEFORE_SUBMIT === '1'
    // Chỉ máy dev, khi chạy thử: script đọc form (scripts/listing-post/audit/form-audit.page.js) chạy như một block trên trang vừa điền.
    const auditPath = stopBeforeSubmit ? process.env.AKA_LISTING_POST_AUDIT_SCRIPT || '' : ''
    const auditBlock = '[dev] listing_post_form_audit'
    let runBlocks = blocks
    if (auditPath) {
      try {
        const script = readFileSync(auditPath, 'utf8')
        runBlocks = new Map([...blocks, [auditBlock, `return await page.evaluate(${JSON.stringify(script)}, input.site);`]])
      } catch (error) {
        console.warn('[ListingPostDryRun] không đọc được script đọc form', auditPath, error instanceof Error ? error.message : error)
      }
    }
    const runBlock = await this.webBlockRunner(account, campaign, runBlocks, api)
    return runListingPostTarget({
      api, site, settings, spec, runBlock, stopBeforeSubmit,
      captureEvidence: runBlock.captureEvidence,
      dryRunAudit: runBlocks.has(auditBlock) ? () => runBlock(auditBlock, { site }) : undefined,
      onDryRunStep: (block, output) => console.info('[ListingPostDryRun]', JSON.stringify({ campaignId: campaign.id, site, block,
        output: Object.fromEntries(Object.entries(output).map(([key, value]) => [key, typeof value === 'string' && value.length > 300 ? `${value.slice(0, 300)}…(${value.length})` : value])) })),
      actionCode: campaign.actionId,
      actionName: LISTING_POST_ACTION_NAMES[site],
      askCaptcha: (request, signal) => askListingCaptcha({ ...request, campaignId: campaign.id, campaignName: campaign.name, accountName: account.name }, signal),
      trackReview: posted => addListingReview({ accountId: account.id, campaignId: campaign.id, listingPostId: posted.listingPostId, site,
        listingId: posted.listingId, title: posted.title, link: posted.link, siteStatus: posted.siteStatus, status: posted.unpaid ? 'unpaid' : undefined }),
      loadListing: async id => {
        const stored = await getListingPost(id)
        return stored ? { id: stored.id, draft: stored.draft, media: stored.media } : null
      },
      preparePhotos: async (photos: readonly ListingPhoto[]) => {
        const temp: string[] = []
        const cleanup = () => { for (const file of temp) { try { unlinkSync(file) } catch { /* đã xoá */ } } }
        try {
          const paths: string[] = []
          for (const photo of photos) {
            paths.push(await resolveCampaignMediaSource({ name: photo.name, localPath: photo.localPath ?? undefined, cloudUrl: photo.cloudUrl ?? undefined }, temp))
          }
          return { paths, cleanup }
        } catch (error) {
          cleanup()
          throw error
        }
      }
    })
  }

  /**
   * Chạy block web theo tên trên trang chạy ngầm của tài khoản (cùng phiên trình duyệt với tab Trình duyệt, giữ UA thật của Electron vì
   * Cloudflare của batdongsan chặn UA giả). Block treo (5 phút không thao tác nào) thì gỡ lời gọi đang chờ để block thoát, như engine Facebook.
   */
  private async webBlockRunner(account: AutoAccount, campaign: Campaign, blocks: ReadonlyMap<string, string>, api: WorkflowTargetApi):
    Promise<WebBlockRunner> {
    const page = (await this.getAutomationPage(account, campaign.id)).page
    if (!page) throw new Error('Không mở được trang chạy ngầm của tài khoản Website')
    this.startBackgroundPreview(account.id, campaign.id, page)
    const trace = new PageTrace()
    const traced = tracePage(page, trace)
    const executor = new BlockExecutor()
    const hangMs = 5 * 60_000
    const inputDataId = Number(api.target.id) > 0 ? Number(api.target.id) : null
    // Các bước nhắn tin cùng kiểm tra đúng cặp uid người gửi và người nhận đã mở. Không chia sẻ sang data sau.
    const messageVars = isTiktokMessageAction(campaign.actionId) ? { campaignId: campaign.id, inputDataId } : null
    const runBlock = async (name: string, input: Record<string, unknown>): Promise<WebBlockRun> => {
      const code = blocks.get(name)
      if (!code) return { ok: false, error: `Thiếu bước ${name}` }
      trace.beginBlock()
      const abort = new AbortController()
      const onAbort = () => abort.abort(api.signal.reason)
      api.signal.addEventListener('abort', onAbort, { once: true })
      let hung = false
      let lastTick = monotonicNow()
      const timer = setInterval(() => {
        const now = monotonicNow()
        if (now - lastTick > 3 * 15_000) trace.touch()
        lastTick = now
        if (!hung && trace.idleFor(hangMs)) {
          hung = true
          try { this.backgroundPages.destroy(account.id) } catch { /* đã đóng */ }
          trace.abandonPending('Trang web không phản hồi, đã đóng cửa sổ chạy ngầm')
        } else if (!page.isConnected()) {
          trace.abandonPending('Cửa sổ chạy ngầm đã đóng')
        }
      }, 15_000)
      try {
        const result = await executor.execute({ code, blockName: name, timeoutMs: 10 * 60_000 },
          { input: { waitMs: 30_000, ...input }, page: traced, vars: messageVars ?? { campaignId: campaign.id, inputDataId }, signal: abort.signal })
        return result.success ? { ok: true, output: (result.output || {}) as Record<string, unknown> }
          : { ok: false, error: result.error || 'Bước quét lỗi không rõ', ...(hung ? { hang: true } : {}) }
      } finally {
        clearInterval(timer)
        api.signal.removeEventListener('abort', onAbort)
      }
    }
    // Ảnh + DOM lúc lỗi (như engine Facebook, cùng kho và cùng trần: 3 lần mỗi lượt data, 5 lần mỗi mã lỗi mỗi chiến dịch mỗi giờ); ảnh chờ tối
    // đa 5 giây, DOM tối đa 2 giây. Đường dẫn chỉ giữ origin + path (bỏ tham số).
    const captureEvidence = async (failure: { block: string; code: string; message: string | null }): Promise<string | null> => {
      if (!page.isConnected() || !screenshotAllowed(api.targetRunId, campaign.id, failure.code)) return null
      let timer: ReturnType<typeof setTimeout> | null = null
      const jpeg = await Promise.race([page.captureJpeg(70, 1280), new Promise<null>(resolve => { timer = setTimeout(() => resolve(null), 5_000) })])
        .catch(() => null)
        .finally(() => { if (timer) clearTimeout(timer) })
      const dom = page.isConnected() ? await readFacebookPageDom(page) : null
      const domGzip = dom ? await gzipErrorDom(dom) : null
      let url = ''
      try { const parsed = new URL(page.getURL()); url = `${parsed.origin}${parsed.pathname}`.slice(0, 300) } catch { /* trang đã đóng */ }
      return saveErrorEvidence({ jpeg, domGzip, domChars: dom?.length ?? null }, { campaignId: campaign.id, accountId: account.id, inputDataId,
        targetRunId: api.targetRunId, stepKey: `web:${failure.block}`, blockName: failure.block, url, code: failure.code,
        message: failure.message?.slice(0, 500) ?? null })
    }
    return Object.assign(runBlock, { captureEvidence })
  }

  /** Một từ khoá của chiến dịch quét data website: block "[engine] web_*" trên trang chạy ngầm của tài khoản. */
  private async runWebEngineTarget(account: AutoAccount, campaign: Campaign, site: WebScanSite, settings: WebScanCampaignSettings,
    blocks: ReadonlyMap<string, string>, sleepSeconds: number, api: WorkflowTargetApi): Promise<WorkflowTargetEnd> {
    const runBlock = await this.webBlockRunner(account, campaign, blocks, api)
    const inputDataId = Number(api.target.id) > 0 ? Number(api.target.id) : null
    return runWebScanTarget({
      api, site, settings, sleepSeconds, runBlock,
      loadSeen: keys => loadWebScanSeen(campaign.id, site, keys, api.signal),
      recordSeen: items => recordWebScanSeen(campaign.id, site, items, api.signal),
      pushRecords: records => this.pushWebScanRecords(account, campaign, settings, inputDataId, api.targetRunId, records),
      sleep: async ms => {
        let left = ms
        while (left > 0) {
          if (api.signal.aborted || api.shouldStop()) return false
          const chunk = Math.min(left, 500)
          await new Promise(resolve => setTimeout(resolve, chunk))
          left -= chunk
        }
        return !api.signal.aborted
      }
    })
  }

  /** Tài khoản TikTok chạy bằng engine v2 khi tổ chức nằm trong tiktok.campaigns (chốt lúc đăng nhập). */
  private createTiktokEngineHost(): DesktopTiktokHost {
    return {
      enabled: () => getCurrentUser()?.tiktokEnabled === true,
      sleepSeconds: (account, campaign) => clampTiktokSleepSeconds(this.getEffectiveSleepBetweenActions(account, campaign.extraSettings?.actionLimits)),
      openUnit: (account, campaign, signal) => this.openTiktokEngineUnit(account, campaign, signal)
    }
  }

  private async openTiktokEngineUnit(account: AutoAccount, campaign: Campaign, signal: AbortSignal): Promise<WebUnitSession> {
    const issues: ConfigIssue[] = []
    const message = isTiktokMessageAction(campaign.actionId)
    const names = message ? TIKTOK_MESSAGE_BLOCK_NAMES : TIKTOK_BLOCK_NAMES
    let blocks = new Map<string, string>()
    try {
      blocks = await loadWebScanBlocks(names, signal)
    } catch (error) {
      console.error('[CampaignEngine] failed to load TikTok blocks', { campaignId: campaign.id, error })
    }
    if (names.some(name => !blocks.has(name))) {
      issues.push({ errorCode: 'err_system_block_load', publicCode: 'SYS03', scope: 'campaign', field: 'workflow',
        message: `Chưa tải được các bước ${message ? 'nhắn tin' : 'comment'} TikTok, vui lòng thử lại sau` })
    }
    if (message) {
      try {
        assertTiktokMessageContent(campaign)
      } catch (error) {
        issues.push({ errorCode: 'err_campaign_config_invalid', publicCode: 'CFG02', scope: 'campaign', field: 'content',
          message: error instanceof Error ? error.message : 'Vui lòng kiểm tra nội dung tin nhắn TikTok.' })
      }
    }
    // Tin nhắn TikTok chỉ dùng content và images, kể cả khi đổi loại từ form có nội dung nâng cao.
    const activeCampaign = message && campaign.extraSettings?.advancedContentEnabled
      ? { ...campaign, extraSettings: { ...campaign.extraSettings, advancedContentEnabled: false } }
      : campaign
    const advancedError = this.getAdvancedContentConfigError(activeCampaign, false)
    if (advancedError) {
      issues.push({ errorCode: 'err_cfg_advanced_content_invalid', publicCode: 'CFG16', scope: 'campaign', field: 'content', message: advancedError })
    }
    const sleepSeconds = clampTiktokSleepSeconds(this.getEffectiveSleepBetweenActions(account, campaign.extraSettings?.actionLimits))
    return {
      issues,
      runTarget: api => this.runTiktokEngineTarget(account, activeCampaign, blocks, sleepSeconds, api),
      close: async () => { this.stopBackgroundPreview(account.id, campaign.id) }
    }
  }

  /** Một data của chiến dịch TikTok: block "[engine] tiktok_*" trên trang chạy ngầm của tài khoản. */
  private async runTiktokEngineTarget(account: AutoAccount, campaign: Campaign, blocks: ReadonlyMap<string, string>, sleepSeconds: number,
    api: WorkflowTargetApi): Promise<WorkflowTargetEnd> {
    const extra = campaign.extraSettings || {}
    const limits = getCurrentUser()?.tiktokLimits
    const runBlock = await this.webBlockRunner(account, campaign, blocks, api)
    const message = isTiktokMessageAction(campaign.actionId)
    const mediaTempPaths: string[] = []
    const inputDataId = Number(api.target.id) > 0 ? Number(api.target.id) : null
    const metadata: BlockRuntimeMetadata = {
      organizationId: campaign.organizationId ?? account.organizationId ?? null, accountId: account.id, campaignId: campaign.id,
      campaignInputDataId: inputDataId ?? undefined, blockName: message ? TIKTOK_MESSAGE_ACTION_CODE : TIKTOK_COMMENT_ACTION_CODE
    }
    const postsPerTarget = Math.max(1, Math.min(Math.floor(Number(extra.postsPerTarget ?? extra.commentCount ?? 3)) || 1,
      limits?.maxComments ?? TIKTOK_DEFAULT_MAX_COMMENTS))
    // Nội dung xoay vòng theo lease engine (như Comment seeding Facebook); lời gọi hỏng thì lấy lại (chưa gõ, chưa gửi gì).
    this.engineContentIndexTakers.set(campaign.id, async (actionCode, variantCount) => {
      for (let attempt = 0; ; attempt++) {
        try {
          return await takeEngineContentIndex(api.targetRunId, api.leaseToken, actionCode, variantCount, { signal: api.signal, timeoutMs: 20_000 })
        } catch (error) {
          if (attempt >= CONTENT_INDEX_RETRY_MS.length || api.signal.aborted || error instanceof ContentIndexRefusedError
            || !await waitOrAbort(CONTENT_INDEX_RETRY_MS[attempt], api.signal)) throw error
        }
      }
    })
    try {
      if (message) {
        return await runTiktokMessageTarget({
          api, runBlock,
          allowRepeat: !tiktokMessageSkipMessaged(extra),
          wasMessaged: uid => wasTiktokMessaged(api.targetRunId, api.leaseToken, uid, api.signal),
          markMessaged: (uid, username) => markTiktokMessaged(api.targetRunId, api.leaseToken, uid, username),
          prepareMessage: recipientName => this.prepareFacebookCampaignContent(account, campaign, null, null,
            { kind: 'main', actionCode: TIKTOK_MESSAGE_ACTION_CODE, recipientName }, metadata, mediaTempPaths, api.signal)
        })
      }
      return await runTiktokSeedingTarget({
        api,
        settings: normalizeTiktokSeedingSettings(extra.tiktokSeeding),
        postsPerTarget,
        captionKeywords: extra.isFindPostByKeywords === true ? String(extra.postKeywords || '').trim() : '',
        captionAiPrompt: extra.isFindPostByContentAI === true ? String(extra.postContentAI || '').trim() : '',
        commentMaxChars: limits?.commentMaxChars ?? TIKTOK_COMMENT_PLATFORM_MAX_CHARS,
        sleepSeconds,
        enablePostLike: extra.enablePostLike === true,
        pushOwners: owners => this.pushTiktokOwners(account, campaign, inputDataId, api.targetRunId, owners),
        runBlock,
        captureEvidence: runBlock.captureEvidence,
        loadCommented: ids => loadTiktokCommented(api.targetRunId, api.leaseToken, ids, api.signal),
        markCommented: (videoId, url) => markTiktokCommented(api.targetRunId, api.leaseToken, videoId, url, api.signal),
        loadSeenAccounts: usernames => loadTiktokSeenAccounts(api.targetRunId, api.leaseToken, usernames, api.signal),
        markSeenAccount: username => markTiktokSeenAccount(api.targetRunId, api.leaseToken, username, api.signal),
        checkCaption: caption => this.checkTiktokCaption(String(extra.postContentAI || '').trim(), caption, metadata, api.signal),
        prepareComment: async video => (await this.prepareFacebookCampaignContent(account, campaign, null, null, {
          kind: 'comment', actionCode: TIKTOK_COMMENT_ACTION_CODE, rewriteCode: 'fb_comment_at_position_rewrite', recipientName: video.authorName
        }, metadata, [])).content,
        logSearch: (entries, summary) => this.logTiktokSearch(account, campaign, inputDataId, entries, summary),
        sleep: async ms => {
          let left = ms
          while (left > 0) {
            if (api.signal.aborted || api.shouldStop()) return false
            const chunk = Math.min(left, 500)
            await new Promise(resolve => setTimeout(resolve, chunk))
            left -= chunk
          }
          return !api.signal.aborted
        },
        now: () => Date.now()
      })
    } finally {
      this.engineContentIndexTakers.delete(campaign.id)
      if (mediaTempPaths.length) this.cleanupCampaignMediaTempFiles(mediaTempPaths)
    }
  }

  /**
   * TikTok - Comment seeding, "Lấy data đẩy vào Nhóm data" (mục 2.7): chủ các video vừa comment của một data vào Nhóm data đã chọn theo từng
   * nơi nhận (tài khoản TikTok, SĐT / email trong giới thiệu, link video). Mỗi nơi nhận một lượt nạp kiểu "scan" (mã yêu cầu theo lượt data +
   * nội dung, gọi lại không thêm trùng). Lỗi chỉ in cảnh báo, không đổi kết quả của data.
   */
  private async pushTiktokOwners(account: AutoAccount, campaign: Campaign, inputDataId: number | null, targetRunId: number,
    owners: readonly TiktokOwnerRecord[]): Promise<void> {
    const collect = normalizeTiktokSeedingSettings(campaign.extraSettings?.tiktokSeeding).collect
    if (!collect.enabled || owners.length === 0) return
    const rows = tiktokCollectRows(collect, owners, {
      sourceCampaignId: campaign.id, sourceCampaignActionId: campaign.actionId, sourceInputDataId: inputDataId
    })
    const noun: Record<TiktokCollectDestination, string> = { account: 'tài khoản TikTok', phone: 'SĐT', email: 'email', video: 'link video' }
    let dataTypes: Awaited<ReturnType<typeof this.supabase.listDataTypeCategoryItems>> | null = null
    for (const destination of TIKTOK_COLLECT_DESTINATIONS) {
      const group = collect.groups[destination]
      const list = rows[destination]
      if (!group || list.length === 0) continue
      const groupName = group.groupName || `Nhóm #${group.groupId}`
      try {
        dataTypes ??= await this.retryFindDataTransient(() => this.supabase.listDataTypeCategoryItems())
        const dataTypeCategoryItemId = dataTypes.find(item => item.code === TIKTOK_COLLECT_DATA_TYPE[destination])?.id
        if (!dataTypeCategoryItemId) throw new Error('Máy chủ chưa có loại Nhóm data này. Vui lòng thử lại sau.')
        const ingestRows: DataGroupIngestRow[] = list.map(row => ({ ...row, contactType: row.contactType as ContactType }))
        const payloadHash = createHash('sha256').update(JSON.stringify(ingestRows)).digest('hex')
        const result = await this.retryFindDataTransient(() => this.supabase.ingestDataGroup({
          requestId: ['tiktok-collect', campaign.id, inputDataId ?? 'none', targetRunId, destination, group.groupId, payloadHash.slice(0, 24), 'v1'].join(':'),
          groupId: group.groupId,
          kind: 'scan',
          rows: ingestRows,
          sourceAccountId: account.id,
          sourceName: `Chiến dịch TikTok: ${campaign.name}`.slice(0, 255),
          payloadHash,
          dataTypeCategoryItemId: Number(dataTypeCategoryItemId)
        }))
        const added = result.insertedMembershipCount + result.reactivatedMembershipCount
        const skipped = result.invalidCount + result.incompatibleCount + result.conflictCount
        const detail = [`${added} mới`, result.alreadyMemberCount > 0 ? `${result.alreadyMemberCount} đã có` : '',
          skipped > 0 ? `${skipped} không hợp lệ/không tương thích` : ''].filter(Boolean).join(' · ')
        await this.logCampaignProgress(campaign, `✅ Đã đẩy ${ingestRows.length} ${noun[destination]} sang Nhóm data "${groupName}" (${detail}).`)
      } catch (error) {
        console.error(`Failed to push TikTok owners (${destination}) to Data Group ${group.groupId}:`, error)
        await this.logCampaignProgress(campaign, `⚠️ Không thể đẩy ${noun[destination]} sang Nhóm data "${groupName}": ${describeFindDataGroupIngestError(error)}`)
      }
    }
  }

  /** AI lọc caption TikTok: lời dặn + mô hình của bộ lọc bài Comment seeding Facebook, thử lại rồi sang mô hình dự phòng. */
  private async checkTiktokCaption(prompt: string, caption: string, metadata: BlockRuntimeMetadata, signal: AbortSignal): Promise<TiktokCaptionCheck> {
    const payload = tiktokCaptionAiPayload(prompt, caption)
    let lastError = 'AI lỗi'
    for (const [code, tries] of TIKTOK_CAPTION_AI_PLAN) {
      for (let attempt = 0; attempt < tries; attempt++) {
        if (attempt > 0 && !await waitOrAbort(TIKTOK_CAPTION_AI_RETRY_MS[Math.min(attempt - 1, TIKTOK_CAPTION_AI_RETRY_MS.length - 1)], signal)) {
          return { ok: false, error: 'Đã dừng' }
        }
        const result = await callAiUsing(code, payload, metadata, { signal }).catch(error => ({ ok: false as const, content: '',
          error: error instanceof Error ? error.message : String(error) }))
        const parsed = result.ok ? parseTiktokCaptionAiResult(result.content) : null
        if (parsed) return { ok: true, ...parsed }
        lastError = result.ok ? 'AI trả lời sai khuôn' : String(result.error || 'AI lỗi')
        if (signal.aborted) return { ok: false, error: 'Đã dừng' }
        if (isHopelessAiError(lastError)) break
      }
    }
    return { ok: false, error: lastError }
  }

  /** Tab "Log tìm video" (cùng bảng / tab với "Log tìm bài" của Comment seeding Facebook). Lỗi chỉ ghi console. */
  private async logTiktokSearch(account: AutoAccount, campaign: Campaign, inputDataId: number | null, entries: readonly TiktokSearchLogEntry[],
    summary: string): Promise<void> {
    const base = { campaignId: campaign.id, campaignActionId: campaign.actionId, campaignInputDataId: inputDataId, accountId: account.id,
      isUserVisible: true }
    const rows: CampaignRunEventInput[] = entries.map(entry => ({
      ...base,
      eventType: 'extract_post_data',
      eventName: entry.reason,
      targetType: 'video',
      status: entry.status,
      itemIndex: entry.index,
      targetUrl: entry.url,
      message: entry.reason,
      extractedData: {
        entity: { type: 'video', url: entry.url, name: entry.author ? `@${entry.author}` : null, uid: entry.videoId, contentText: entry.caption },
        filters: {
          keywordEnabled: !!entry.keyword, keyword: entry.keyword?.value ?? '', matchedKeyword: entry.keyword ? entry.keyword.matched : null,
          aiEnabled: !!entry.ai, aiCheckResult: entry.ai?.result ?? '', aiRawResult: entry.ai?.raw ?? '', aiFinalPrompt: entry.ai?.prompt ?? '',
          aiReason: entry.ai?.reason ?? ''
        }
      }
    }))
    rows.push({ ...base, eventType: 'comment_seeding_post_search_summary', eventName: 'Tổng kết', targetType: 'video', status: 'success',
      message: summary, extractedData: { entity: { type: 'summary', contentText: summary } } })
    try {
      for (let i = 0; i < rows.length; i += 200) await campaignRunEventRepo.createCampaignRunEvents(rows.slice(i, i + 200))
    } catch (error) {
      console.warn('[TikTok] không ghi được Log tìm video', { campaignId: campaign.id, error: error instanceof Error ? error.message : error })
    }
  }

  /**
   * Data vừa quét được của chiến dịch web: Nhóm data loại SĐT (Info1–5 theo lựa chọn, email, mọi trường đã chọn ở extraData) rồi chiến dịch
   * "Nhắn tin theo SĐT" đã liên kết (đường đẩy V608 như Tìm data Facebook). Lỗi chỉ in cảnh báo, không đổi kết quả của từ khoá.
   */
  private async pushWebScanRecords(account: AutoAccount, campaign: Campaign, settings: WebScanCampaignSettings, inputDataId: number | null,
    targetRunId: number, records: readonly WebScanRecord[]): Promise<void> {
    if (records.length === 0) return
    const destination = (campaign.extraSettings?.findDataTargetDataGroups as Record<string, { groupId?: unknown; groupName?: unknown }> | undefined)?.phone
    const groupId = Number(destination?.groupId)
    if (Number.isSafeInteger(groupId) && groupId > 0) {
      const groupName = String(destination?.groupName || '').trim() || `Nhóm #${groupId}`
      try {
        const dataTypes = await this.retryFindDataTransient(() => this.supabase.listDataTypeCategoryItems())
        const dataTypeCategoryItemId = dataTypes.find(item => item.code === 'phone')?.id
        if (!dataTypeCategoryItemId) throw new Error('không tìm thấy loại dữ liệu SĐT')
        const rows: DataGroupIngestRow[] = records.map(rec => ({
          contactType: 'phone',
          flatformType: null,
          name: rec.name || rec.phone,
          phone: rec.phone,
          email: rec.email || null,
          ...webScanInfoValues(rec, settings.infoMap),
          extraData: {
            sourceCampaignId: campaign.id, sourceCampaignActionId: campaign.actionId, sourceInputDataId: inputDataId,
            site: rec.site, listingKey: rec.listingKey, link: rec.link, section: rec.section ?? null, reused: rec.reused === true, fields: rec.fields
          }
        }))
        const payloadHash = createHash('sha256').update(JSON.stringify(rows)).digest('hex')
        const result = await this.retryFindDataTransient(() => this.supabase.ingestDataGroup({
          requestId: ['web-scan', campaign.id, inputDataId ?? 'none', targetRunId, groupId, payloadHash.slice(0, 24), 'v1'].join(':'),
          groupId,
          kind: 'scan',
          rows,
          sourceAccountId: account.id,
          sourceName: `Chiến dịch tìm data: ${campaign.name}`.slice(0, 255),
          payloadHash,
          dataTypeCategoryItemId: Number(dataTypeCategoryItemId)
        }))
        const added = result.insertedMembershipCount + result.reactivatedMembershipCount
        const skipped = result.invalidCount + result.incompatibleCount + result.conflictCount
        const detail = [`${added} mới`, result.alreadyMemberCount > 0 ? `${result.alreadyMemberCount} đã có` : '',
          skipped > 0 ? `${skipped} không hợp lệ/không tương thích` : ''].filter(Boolean).join(' · ')
        await this.logCampaignProgress(campaign, `✅ Đã đẩy ${rows.length} SĐT sang Nhóm data "${groupName}" (${detail}).`)
      } catch (error) {
        console.error(`Failed to push web scan phones to Data Group ${groupId}:`, error)
        await this.logCampaignProgress(campaign, `⚠️ Không thể đẩy SĐT sang Nhóm data "${groupName}": ${getErrorMessage(error)}`)
      }
    }
    const items = records.map(rec => ({ value: rec.phone, key: rec.phone, name: rec.name || null }))
    const profiles: FindDataPhoneProfile[] = records.map(rec => ({ phone: rec.phone, name: rec.name, uid: '', url: rec.link, source: `web_scan:${rec.site}` }))
    await this.pushFoundDataToLinkedCampaigns(campaign, 'phone', items, { sourceDetailId: null, sourceInputDataId: inputDataId },
      () => this.pushFoundPhonesToZaloMessagePhoneCampaigns(campaign, records.map(rec => rec.phone), profiles))
  }

  /** createCampaignDetail của bộ dựng lịch sử: chiến dịch đang chạy bằng engine thì báo kết quả lên engine thay vì ghi thẳng DB. */
  private writeCampaignDetail(action: CreateCampaignDetailInput): Promise<CampaignDetail | null> {
    const sink = action.campaignId != null ? this.facebookEngineSinks.get(Number(action.campaignId)) : undefined
    return sink ? sink(action) : this.supabase.createCampaignDetail(action)
  }

  private async openFacebookEngineUnit(account: AutoAccount, campaign: Campaign, signal: AbortSignal): Promise<FacebookUnitSession> {
    const issues: ConfigIssue[] = []
    const issue = (errorCode: string, publicCode: string, message: string, field = 'config'): void => {
      issues.push({ errorCode, publicCode, scope: 'campaign', field, message })
    }
    const [catalog, settings] = await Promise.all([loadFacebookEngineCatalog(), loadFacebookRuntimeSettings()])
    signal.throwIfAborted()
    const engineWorkflow = catalog.workflows.get(campaign.actionId)
    const workflow = engineWorkflow ? await getWorkflow(engineWorkflow.workflowId) : null
    if (!workflow) issue('err_system_block_load', 'SYS03', 'Chưa tải được workflow chạy chiến dịch này, vui lòng thử lại sau', 'workflow')
    const extra = campaign.extraSettings || {}
    const postWithBackground = !isNativeGroupPostShare(campaign.actionId, extra) && !this.isFormattedContentCampaign(campaign)
      && extra.postWithBackground === true && (campaign.actionId === 'facebook_timeline_post'
        || (campaign.actionId === PAGE_POST_ACTION_ID && (extra.pagePostMode || 'api') === 'ui') || campaign.actionId === GROUP_POST_ACTION_ID)
    const advancedError = this.getAdvancedContentConfigError(campaign, !postWithBackground)
    if (advancedError) issue('err_cfg_advanced_content_invalid', 'CFG16', advancedError, 'content')
    if (isNativeGroupPostShare(campaign.actionId, extra)) {
      const shareError = validateGroupPostShareLinks(extra.sourceLinks)
      if (shareError || (workflow && workflow.defaultVariables.groupPostShareWorkflowVersion !== GROUP_POST_SHARE_WORKFLOW_VERSION)) {
        issue('err_campaign_config_invalid', 'CFG02', shareError || 'Workflow chưa hỗ trợ chia sẻ bài viết vào nhóm', 'sourceLinks')
      }
    }
    if (campaign.actionId === FACEBOOK_GROUP_INVITE_ACTION_ID
      && !this.firstNonEmptyString(extra.facebookGroupInviteTargetGroupUrl, extra.facebookGroupInviteTargetGroupUid)) {
      issue('err_campaign_config_invalid', 'CFG02', 'Vui lòng chọn group nhận lời mời trước khi chạy chiến dịch', 'facebookGroupInviteTargetGroupUrl')
    }
    const restBrowse = facebookRestBrowseSettings(extra.facebookRestBrowse)
    const restBrowseError = supportsFacebookRestBrowse(campaign.actionId) ? validateFacebookRestBrowse(restBrowse) : null
    if (restBrowseError) issue('err_campaign_config_invalid', 'CFG02', restBrowseError, 'facebookRestBrowse')
    let pageIdentity: FacebookCampaignPageIdentity | null = null
    if (workflow && extra.runAsPage === true) {
      try {
        await validateCampaignPageIdentity(campaign)
        pageIdentity = new FacebookCampaignPageIdentity(campaign, workflow)
        this.facebookPageIdentities.set(campaign.id, pageIdentity)
      } catch (error) {
        issue('err_campaign_config_invalid', 'CFG02', getErrorMessage(error) || 'Cấu hình chạy bằng Page chưa hợp lệ', 'runAsPage')
      }
    }
    // Danh tính Page của lượt trước bị bỏ dở (app tắt giữa chừng, phương án mục 7.6): chuyển về trước khi nhận data.
    const pendingRestore = readFacebookIdentityMarker(account.id)
    if (pendingRestore && issues.length === 0) {
      const restored = await this.restoreAbandonedFacebookIdentity(account, pendingRestore).catch(error => error as Error)
      if (restored instanceof Error) {
        // Giữ dấu cho lượt kế (khách bấm chạy lại là app tự chuyển về); hỏng đủ số lượt thì bỏ dấu để tài khoản không kẹt mãi ở FB07.
        recordFacebookIdentityRestoreFailure(account.id, pendingRestore)
        issue('err_fb_identity_restore_failed', 'FB07', `Không chuyển về được danh tính ban đầu của tài khoản: ${restored.message}`, 'identity')
      }
    }
    if (workflow?.defaultVariables.campaignContentPreparationVersion === 1) this.campaignContentPreparationRuns.add(campaign.id)
    const shouldRotateSourceLink = !postWithBackground && (
      (campaign.actionId === 'facebook_timeline_post' && (extra.copyContentFromSource === true || extra.sharePost === true)) ||
      (campaign.actionId === PAGE_POST_ACTION_ID && extra.copyContentFromSource === true) ||
      (campaign.actionId === GROUP_POST_ACTION_ID && (extra.copyContentFromSource === true || isNativeGroupPostShare(campaign.actionId, extra))))
    const sourceLinks = shouldRotateSourceLink ? String(extra.sourceLinks || '').split(/[,\r\n]+/).map(s => s.trim()).filter(Boolean) : []
    const unit: FacebookEngineUnit = {
      account, campaign, catalog, workflow: workflow ?? null, workflowId: workflow?.id ?? 0, pageIdentity, settings,
      sourceLinks, sourceLinkIndex: sourceLinks.length > 0 ? (((Number(extra.sourceLinkIndex || 0) % sourceLinks.length) + sourceLinks.length) % sourceLinks.length) : 0,
      pageInboxOpened: false, loggedSkipped: new Set(), inputOrder: null, lastTarget: null, closed: false, shareDetails: null, tried: new Set()
    }
    return {
      issues,
      runTarget: api => this.runFacebookEngineTarget(unit, api),
      onTargetEnd: async () => undefined,
      reviseCampaignNote: (info, reviseSignal) => this.reviseFacebookEnginePauseNote(unit, info, reviseSignal),
      ...(this.shouldUseSuggestedFriends(campaign) ? { prepareTargets: (api: PrepareTargetsApi) => this.prepareFacebookSuggestedFriends(unit, api) } : {}),
      close: result => this.closeFacebookEngineUnit(unit, result)
    }
  }

  /**
   * Nhắn UID "Lấy đề xuất bạn bè" chạy bằng engine (anh chốt 18/11/2026: làm bước này trong engine). Như collectSuggestedFriendInputData của
   * bộ cũ: lượt không còn data nào để chạy thì đọc đề xuất bạn bè bằng workflow của loại (bước chỉ đọc, không có mốc gửi), thêm data rồi để
   * lõi claim lại. Không lấy được đề xuất nào thì ghi chú chiến dịch và kết thúc lượt, chiến dịch chờ lượt sau như bộ cũ. Bộ cũ giữ lượt bằng
   * claim của nó; ở đây lõi đang giữ lease của lượt engine (prepareTargets chạy lúc còn giữ lease, có heartbeat).
   */
  private async prepareFacebookSuggestedFriends(unit: FacebookEngineUnit, api: PrepareTargetsApi): Promise<PrepareTargetsResult> {
    const { account, campaign } = unit
    // Như bộ cũ (details.length === 0): chỉ lấy đề xuất khi chiến dịch chưa có data nào; đã có (đã chạy hết) thì kết thúc như thường.
    if (api.hasTargets) return { kind: 'none' }
    const count = this.normalizeSuggestedFriendsCount(campaign.extraSettings?.suggestedFriendsCount)
    api.markStarted()
    api.progress(`ℹ️ Bắt đầu lấy ${count} đề xuất bạn bè từ Facebook`)
    const action = await this.supabase.getCampaignAction(campaign.actionId)
    const resolved = action ? this.resolveCampaignWorkflow(action) : null
    if (!resolved?.workflowId) throw new Error(resolved?.missingNote || 'Loại chiến dịch chưa được liên kết workflow')
    const automationPage = await this.getAutomationPage(account, campaign.id)
    const page = automationPage.page
    if (!page) throw new Error('Không khởi tạo được trình duyệt cho Facebook')
    if (automationPage.source === 'background') this.startBackgroundPreview(account.id, campaign.id, page)
    try {
      const result = await this.engineV2.run(resolved.workflowId, {
        accountId: account.id,
        campaignId: campaign.id,
        campaignName: campaign.name,
        collectSuggestedFriendsOnly: true,
        count,
        suggestedFriendsCount: count
      }, page, {
        organizationId: campaign.organizationId ?? account.organizationId ?? null,
        accountId: account.id,
        campaignId: campaign.id,
        signal: api.signal,
        persist: true,
        onStepProgress: (step: RunStepV2) => {
          try { this.mainWindow.webContents.send(IPC_EVENTS_V2.RUN_PROGRESS, { runKey: `campaign-${campaign.id}`, step }) } catch {}
        },
        onLog: (entry) => {
          try { this.mainWindow.webContents.send(IPC_EVENTS_V2.RUN_LOG, { runKey: `campaign-${campaign.id}`, ...entry }) } catch {}
        }
      })
      if (result.status !== 'completed') throw new Error(result.error || 'Không lấy được đề xuất bạn bè')
      const profiles = this.normalizeSuggestedFriendProfiles(result.output.suggestedProfiles, count)
      if (profiles.length === 0) {
        const message = 'Không lấy được đề xuất bạn bè từ Facebook'
        await this.updateCampaignAndBroadcast(campaign.id, { note: message })
        api.progress(`⚠️ ${message}`, 'warning')
        return { kind: 'end', reason: 'wait', detail: { note: message } }
      }
      await this.createMaterializedCampaignInputDataBatch(profiles.map<Partial<CampaignInputData>>(profile => ({
        campaignId: campaign.id,
        name: profile.name,
        uid: profile.uid,
        status: 'chờ xử lý',
        note: ''
      })))
      api.progress(`✅ Đã thêm ${profiles.length} đề xuất bạn bè vào chiến dịch "${campaign.name}"`, 'success')
      return { kind: 'retry' }
    } finally {
      if (automationPage.source === 'background') this.stopBackgroundPreview(account.id, campaign.id)
    }
  }

  /**
   * Q11 (anh chốt 16/11; 17/11: chỉ SYS99): chiến dịch FB chạy engine bị tạm dừng theo chuỗi data lỗi chưa phân loại (SYS99) thì AI đọc ảnh
   * lỗi trên máy viết câu lý do, như bộ cũ (diagnoseUndefinedErrorWithScreenshot, cùng mã AI). Ghi lại ghi chú chiến dịch chỉ khi chiến dịch
   * còn tạm dừng với đúng câu DB vừa ghi; không có ảnh, AI không trả câu hay lỗi thì giữ câu của DB (câu đã duyệt). Trả câu mới hoặc null.
   */
  private async reviseFacebookEnginePauseNote(unit: FacebookEngineUnit,
    info: { targetRunId: number; inputDataId: number; response: ReportSuccess }, signal: AbortSignal): Promise<string | null> {
    const { campaign: effect, streak } = info.response
    const dbNote = effect.note
    if (effect.effect !== 'pause' || !dbNote || !streak || streak.lastErrorCode !== 'err_undefined') return null
    if (streak.count == null || streak.threshold == null || streak.count < streak.threshold) return null
    const { account, campaign } = unit
    // Ảnh của data vừa dừng; không có (trần ảnh, không chụp được) thì ảnh lỗi mới nhất của chiến dịch trong 30 phút.
    const shot = findErrorScreenshots({ targetRunId: info.targetRunId }, 1)[0]
      ?? findErrorScreenshots({ campaignId: campaign.id, from: new Date(Date.now() - 30 * 60_000).toISOString() }, 1)[0]
    if (!shot || signal.aborted) return null
    try {
      const descriptor = this.getCampaignExecutableActionDescriptors(campaign)[0]
      const message = shot.meta.message || dbNote
      const result = await callAiUsing(CAMPAIGN_ERROR_SCREENSHOT_DIAGNOSIS_AI_CODE, {
        source: 'aka_agent',
        campaignName: campaign.name,
        campaignActionId: campaign.actionId,
        actionCode: descriptor?.code || '',
        actionName: descriptor?.name || '',
        errorMessage: message,
        fullLog: message,
        browserUrl: shot.meta.url,
        screenshotEventId: shot.meta.id,
        imageDataUrl: readErrorScreenshotDataUrl(shot.jpegPath)
      }, {
        organizationId: campaign.organizationId ?? account.organizationId ?? null,
        accountId: account.id,
        campaignId: campaign.id,
        campaignInputDataId: shot.meta.inputDataId ?? undefined,
        blockName: shot.meta.blockName ?? undefined
      })
      if (signal.aborted) return null
      if (!result.ok) {
        console.warn('[CampaignEngine] AI đọc ảnh lỗi không trả câu:', result.error || 'unknown error')
        return null
      }
      const reason = this.normalizeAiDiagnosisText(result.content)
      if (!reason) return null
      const note = `Dừng sau ${streak.count} data lỗi/thất bại liên tiếp (ngưỡng ${streak.threshold}): ${reason} (SYS99)`
      const updated = await this.supabase.reviseEnginePausedCampaignNote(campaign.id, dbNote, note)
      if (!updated) return null
      this.broadcastCampaignUpdate(updated)
      return note
    } catch (error) {
      console.warn('[CampaignEngine] AI đọc ảnh lỗi thất bại:', getErrorMessage(error))
      return null
    }
  }

  private async closeFacebookEngineUnit(unit: FacebookEngineUnit, result: UnitResult | null): Promise<void> {
    if (unit.closed) return
    unit.closed = true
    const { account, campaign } = unit
    try {
      const identity = unit.pageIdentity
      if (identity) {
        if (identity.restoreDeferrable && this.running && this.startWorkGate?.() === false) {
          // Lượt dừng vì máy sắp ngủ / đang ngủ (bộ giữ systemSleepGuard, 29/11/2026): chuyển về lúc này sẽ bị cắt ngang giữa chừng (Mac
          // của khách 2538: 100–900 giây rồi hỏng, tài khoản nằm lại ở Page). Không chuyển về bây giờ; dấu trên máy còn nguyên nên lượt kế
          // tiếp của tài khoản, khi máy đã thức hẳn, chuyển về trước khi nhận data (restoreAbandonedFacebookIdentity).
          writeFacebookIdentityMarker(account.id, { campaignId: campaign.id, workflowId: identity.workflow.id,
            originalIdentityName: identity.originalIdentityName, originalIdentityIsPage: identity.originalIdentityIsPage })
          console.info('[CampaignEngine] Hoãn chuyển về danh tính ban đầu vì máy sắp ngủ:', { accountId: account.id, campaignId: campaign.id })
        } else {
          // Chỉ xoá dấu khi chính lượt này đã chuyển sang Page và đã chuyển về xong. Lượt chưa chuyển gì (ví dụ lượt vừa báo FB07 vì không
          // chuyển về được danh tính của lượt trước) không được xoá dấu của lượt trước: mất dấu là mất tên danh tính ban đầu, lượt sau đọc
          // Page thành "danh tính ban đầu" và tài khoản ở lại Page.
          await this.restoreFacebookPageIdentity(campaign.id)
            .then(() => { if (identity.switchAttempted) clearFacebookIdentityMarker(account.id) })
            .catch(error => console.error('[CampaignEngine] Facebook identity restore failed:', error))
        }
      }
      // Nghỉ / lướt FB trước khi chờ hạn mức giờ (browseFacebookBeforeHourlyWait của bộ cũ): lượt dừng vì hết lượt trong giờ.
      const wait = (result?.detail?.claim as { wait?: { gate?: string; errorCode?: string | null } } | undefined)?.wait
      if (result?.reason === 'wait' && unit.lastTarget && wait?.gate === 'quota' && wait.errorCode === LIMIT_IN_HOUR_ERROR_CODE && this.running) {
        await this.browseFacebookBeforeEngineWait(account, campaign, unit.lastTarget).catch(() => undefined)
      }
    } finally {
      this.stopBackgroundPreview(account.id, campaign.id)
      this.facebookPageIdentities.delete(campaign.id)
      this.facebookPageRestoreFailures.delete(campaign.id)
      this.campaignContentPreparationRuns.delete(campaign.id)
      this.campaignContentMediaPaths.delete(campaign.id)
      this.explicitMilestoneWrites.delete(campaign.id)
      this.engineContentIndexTakers.delete(campaign.id)
    }
  }

  /**
   * Q21 (16/11/2026): chiến dịch đến lịch quá N phút (campaign.wait_note_minutes, mặc định 10) mà tài khoản chưa chạy được thì ghi lý do
   * vào ghi chú chiến dịch và tiến trình, chỉ khi lý do đổi (ghi chú giữ nguyên thì không ghi gì). Dùng chung cho Zalo và Facebook.
   */
  private async noteOverdueCampaignWaits(campaigns: Campaign[], note: string, dbNow: string): Promise<void> {
    if (this.runtimeTarget !== 'desktop') return
    const now = Date.parse(dbNow)
    const overdue = campaigns.filter(campaign => {
      const due = Date.parse(String(campaign.schedule ?? ''))
      return campaign.status === 'chờ xử lý' && !campaign.isDelete && Number.isFinite(due) && now - due >= 60_000
        && String(campaign.note ?? '').trim() !== note
    })
    if (overdue.length === 0) return
    const minutes = (await loadFacebookRuntimeSettings()).waitNoteMinutes
    for (const campaign of overdue) {
      if (now - Date.parse(String(campaign.schedule)) < minutes * 60_000) continue
      if (!this.isWithinCampaignDispatchSchedule(campaign, new Date(dbNow))) continue
      await this.updateUnclaimedCampaignPreflightNote(campaign, note).catch(error => console.warn('[Scheduler] wait note failed:', error))
    }
  }

  /** Như browseFacebookBeforeHourlyWait, sau khi lượt engine đã nhả lease (chỉ lướt, không ghi kết quả). */
  private async browseFacebookBeforeEngineWait(account: AutoAccount, campaign: Campaign, lastTarget: CampaignInputData): Promise<void> {
    const settings = facebookRestBrowseSettings(campaign.extraSettings?.facebookRestBrowse)
    if (!supportsFacebookRestBrowse(campaign.actionId) || !settings.enabled || validateFacebookRestBrowse(settings)) return
    const abort = new AbortController()
    const isCancelled = () => !this.running || this.isCampaignPauseRequested(campaign.id)
    this.activeFacebookRestBrowses.add(campaign.id)
    try {
      await runFacebookRestBrowse({
        settings,
        targetUrl: facebookRestBrowseTarget(campaign.actionId, lastTarget.uid),
        signal: abort.signal,
        isCancelled,
        checkControl: async () => {
          const [accountReason, current] = await Promise.all([
            this.getAccountRunBlockReason(account.id, 'chờ xử lý'), this.supabase.getCampaign(campaign.id)
          ])
          if (abort.signal.aborted || isCancelled()) return { allowed: false, remainingMs: 0 }
          const allowed = !accountReason && !!current && current.status === 'chờ xử lý' && current.isDelete !== true
          return { allowed, remainingMs: allowed ? Number.MAX_SAFE_INTEGER : 0 }
        },
        // Q7: engine chạy bản "[engine]" của workflow nghỉ / lướt FB (danh mục rest_browse); chưa chép thì dùng bản cũ.
        loadWorkflow: async () => {
          const engineCopy = (await loadFacebookEngineCatalog().catch(() => null))?.workflows.get('rest_browse')
          return (engineCopy ? await getWorkflow(engineCopy.workflowId) : null) ?? getWorkflowByName(FACEBOOK_REST_BROWSE_WORKFLOW)
        },
        createPage: () => this.backgroundPages.createTemporary(account.id, 'facebook'),
        runWorkflow: (workflow, variables, page, signal, onStarted) => this.engineV2.run(workflow, variables, page, {
          campaignId: campaign.id, accountId: account.id, organizationId: campaign.organizationId,
          persist: false, signal, blockTimeoutMs: 10_000,
          onStepProgress: step => { if (step.status === 'running') onStarted() },
          onLog: entry => { if (!signal.aborted) void this.logCampaignProgress(campaign, entry.line, { engine: true }).catch(() => {}) }
        }),
        log: message => { void this.logCampaignProgress(campaign, message, { engine: true }).catch(() => {}) },
        preview: page => {
          if (page) {
            this.setBackgroundPreviewOverride(account.id, campaign.id, page, 'Nghỉ và lướt Facebook')
            this.startBackgroundPreview(account.id, campaign.id, page)
          } else {
            this.stopBackgroundPreview(account.id, campaign.id)
          }
        }
      })
    } finally {
      abort.abort()
      this.activeFacebookRestBrowses.delete(campaign.id)
    }
  }

  /** Danh tính Page của lượt trước bị bỏ dở: chạy nhánh khôi phục có sẵn trong workflow (pageIdentityRestoreOnly). */
  private async restoreAbandonedFacebookIdentity(account: AutoAccount, marker: FacebookIdentityMarker): Promise<void> {
    const campaign = await this.supabase.getCampaign(marker.campaignId)
    const workflow = await getWorkflow(marker.workflowId)
    if (!campaign || !workflow) { clearFacebookIdentityMarker(account.id); return }
    const identity = new FacebookCampaignPageIdentity(campaign, workflow)
    identity.originalIdentityName = marker.originalIdentityName
    identity.originalIdentityIsPage = marker.originalIdentityIsPage ?? null
    identity.switchAttempted = true
    identity.page = (await this.getAutomationPage(account, campaign.id)).page
    // Thử 2 lần trước khi báo FB07 (tạm dừng tài khoản, khách phải tự đổi tay): lần đầu ngay sau khi máy thức dậy hay hỏng vì mạng /
    // Facebook chưa kịp tải (28–29/11/2026: cả hai lần tài khoản của khách 2538 bị tạm dừng đều là lần chuyển về này bị cắt ở 45 giây).
    await identity.restore((wf, variables, page, context) => this.engineV2.run(wf, variables, page, context), {
      accountId: account.id, campaignId: campaign.id, organizationId: campaign.organizationId, persist: true
    }, { ...this.pageIdentityRestoreOptions(), attempts: 2 })
    clearFacebookIdentityMarker(account.id)
    await this.logCampaignProgress(campaign, `ℹ️ Đã chuyển tài khoản "${account.name}" về danh tính ban đầu sau lượt chạy bị gián đoạn`, { engine: true })
  }

  /** Vị trí nội dung kiểu cũ (resolveCampaignContentRotation): trang cá nhân / Page theo con trỏ lưu; loại khác theo vị trí data. */
  private async resolveFacebookEngineContentRotation(unit: FacebookEngineUnit, detail: CampaignInputData | null): Promise<{ index: number; count: number }> {
    const { campaign } = unit
    if (campaign.actionId === 'facebook_timeline_post' || campaign.actionId === PAGE_POST_ACTION_ID || !detail) {
      return this.resolveCampaignContentRotation(campaign, 0)
    }
    if (!unit.inputOrder || !unit.inputOrder.includes(detail.id)) {
      unit.inputOrder = (await this.supabase.listCampaignInputData(campaign.id)).map(row => row.id)
    }
    return { index: Math.max(0, unit.inputOrder.indexOf(detail.id)), count: 0 }
  }

  /**
   * Một data (hoặc một mốc lịch) của chiến dịch FB bằng engine: như vòng lặp của executeCampaignV2 cho một data, chỉ khác chỗ quyết định
   * kết quả: mốc gửi ghi dấu trước khi bấm (beforeNode / commitPoint), kết quả báo lên engine, DB quyết định chính sách.
   */
  private async runFacebookEngineTarget(unit: FacebookEngineUnit, api: WorkflowTargetApi): Promise<WorkflowTargetEnd> {
    const { account, campaign } = unit
    const workflow = unit.workflow
    if (!workflow) throw new Error('Chưa tải được workflow chạy chiến dịch này')
    const detail = api.target.id == null ? null : mapCampaignInputDataFromDB(api.target as unknown as Record<string, unknown>)
    // Tìm data không có thao tác (Q5): kết quả không gắn thao tác, ghi "Tìm data" như bộ cũ (V558 report_v1).
    const findData = campaign.actionId === FIND_DATA_GROUP_ACTION_ID || campaign.actionId === FIND_DATA_SEARCH_ACTION_ID
    // Thao tác chính theo thứ tự của loại chiến dịch (đăng bài trước comment): khoá của api.actions là jsonb, không giữ thứ tự.
    const configured = facebookDefaultActionCodes({ actionId: campaign.actionId, extraSettings: (campaign.extraSettings ?? {}) as Record<string, unknown> })
    // Loại có kết quả không gắn thao tác (tìm data; newsfeed chỉ lướt): thao tác chính rỗng, tên theo loại (facebookResultName).
    const resultName = facebookResultName(campaign.actionId)
    const firstAction = configured.find(code => code in api.actions) || Object.keys(api.actions)[0]
      || (findData || resultName ? '' : this.getPostActionCode(campaign) || 'fb_post_group')
    const milestone = (key: string, actionCode: string, actionName?: string) =>
      ({ key, actionCode, ...(actionName ? { actionName } : !actionCode ? { actionName: resultName ?? FACEBOOK_FIND_DATA_RESULT_NAME } : {}) })
    const name = this.getInputDataDisplayName(campaign, detail)
    const progress = (text: string): void => { void this.logCampaignProgress(campaign, text, { engine: true }).catch(() => {}) }
    if (detail) unit.tried.add(detail.id)

    // Nhóm đã biết cần duyệt bài: bộ cũ bỏ đăng bài, phần còn lại vẫn chạy.
    const approval = await this.resolveGroupPostApprovalForTarget(account.id, campaign, detail)
    if (approval.skipPostByKnownApproval && detail) progress(`⚠️ Bỏ qua đăng bài vào "${name}" vì group đã biết cần duyệt bài`)

    // Thao tác tuỳ chọn hết lượt (claim trả skip): báo một lần mỗi lượt như logSkippedLimitActionsOnce, workflow bỏ bước đó.
    const skipped = new Set<string>()
    for (const [code, gate] of Object.entries(api.actions)) {
      if (gate.decision !== 'skip') continue
      skipped.add(code)
      if (!unit.loggedSkipped.has(code)) {
        unit.loggedSkipped.add(code)
        progress(`⚠️ Bỏ qua ${this.getAccountActionName(code)} vì đã đạt giới hạn: ${gate.note || 'đang tạm khoá'}`)
      }
    }

    let sourceLink = ''
    if (unit.sourceLinks.length > 0) {
      const index = unit.sourceLinkIndex % unit.sourceLinks.length
      sourceLink = unit.sourceLinks[index]
      unit.sourceLinkIndex = (index + 1) % unit.sourceLinks.length
      try {
        const updated = await this.updateCampaignAndBroadcast(campaign.id, {
          extraSettings: { ...campaign.extraSettings, sourceLinkIndex: unit.sourceLinkIndex }
        })
        campaign.extraSettings = updated.extraSettings
      } catch { /* như bộ cũ: không lưu được con trỏ thì lượt sau dùng lại link này */ }
      progress(`🔗 Link nguồn #${index + 1}/${unit.sourceLinks.length}${detail ? ` cho "${name}"` : ''}: ${sourceLink}`)
    }

    // Đăng nhóm kèm chia sẻ sang nhóm đã tham gia (anh chốt làm y bộ cũ): ứng viên, số nhóm tối đa và chống gửi lặp như bộ cũ.
    const sharePrep = await this.prepareFacebookEngineShareTargets(unit, detail, approval)
    if ('gateError' in sharePrep) {
      // Như bộ cũ: không kiểm được chống gửi lặp thì không chạy data này, tự thử lại sau (data về hàng đợi, lượt kết thúc).
      progress(`⚠️ ${sharePrep.gateError}`)
      const res = await api.reportMilestone(milestone('__share_cooldown', firstAction), { ok: false, phase: 'before_send',
        signal: { kind: 'engine', code: 'gate_unavailable', errorCode: 'err_engine_gate_unavailable', message: sharePrep.gateError },
        data: { gate: 'delivery_cooldown' } })
      return 'stop' in res ? res : { done: true }
    }
    const share: FacebookEngineShare = { targets: sharePrep.targets, maxCount: sharePrep.maxCount, selected: null, runs: new Map(),
      mainKey: null, postDelivery: null, aborted: false }

    const mediaTempPaths: string[] = []
    this.campaignContentMediaPaths.set(campaign.id, mediaTempPaths)
    // Nội dung xoay vòng kiểu mới (campaignContentPreparationVersion = 1): lấy vị trí theo lease engine thay cho token bộ cũ.
    // Lời gọi hỏng (mạng, quá giờ, phiên vừa hết hạn) thì lấy lại (chưa gõ, chưa gửi gì); lấy lại sau khi DB đã ghi mà mất câu trả lời thì chỉ
    // lệch một câu xoay vòng.
    this.engineContentIndexTakers.set(campaign.id, async (actionCode, variantCount) => {
      for (let attempt = 0; ; attempt++) {
        try {
          return await takeEngineContentIndex(api.targetRunId, api.leaseToken, actionCode, variantCount, { signal: api.signal, timeoutMs: 20_000 })
        } catch (error) {
          const signal = this.activeV2Aborts.get(campaign.id)?.signal ?? api.signal
          if (attempt >= CONTENT_INDEX_RETRY_MS.length || api.signal.aborted || error instanceof ContentIndexRefusedError
            || !await waitOrAbort(CONTENT_INDEX_RETRY_MS[attempt], signal)) throw error
        }
      }
    })
    const rotation = await this.resolveFacebookEngineContentRotation(unit, detail)
    let page: PageController | null = null
    const trace = new PageTrace()
    let hangTimer: ReturnType<typeof setInterval> | null = null
    const state: FacebookEngineTargetState = { stopped: null, refused: null, browserGone: null, reportCount: 0, marked: 0, runId: null }
    try {
      let base: Record<string, unknown>
      try {
        base = await this.buildVariablesV2(campaign, detail, account.id, sourceLink, rotation.index, approval, mediaTempPaths, skipped)
      } catch (error) {
        if (this.isCampaignMediaResolveError(error)) {
          const res = await api.reportMilestone(milestone('__media', firstAction), { ok: false, phase: 'before_send',
            signal: { kind: 'engine', code: 'media_unavailable', errorCode: campaignMediaErrorCode(error), message: error.message } })
          return 'stop' in res ? res : { done: true }
        }
        throw error
      }
      const allowLike = api.actions.fb_like_post ? api.actions.fb_like_post.decision === 'allow' : true
      const allowComment = api.actions.fb_comment ? api.actions.fb_comment.decision === 'allow' : true
      const identity = unit.pageIdentity
      const variables: Record<string, unknown> = {
        ...base,
        ...identity?.variables(),
        ...(campaign.actionId === PAGE_INBOX_MESSAGE_ACTION_ID ? { pageInboxForceNavigate: !unit.pageInboxOpened } : {}),
        // Chia sẻ sang nhóm đã tham gia: như bộ cũ; nhóm được chọn được nhận vào lượt và ghi dấu ngay trước cú bấm Đăng (beforeNode).
        enableGroupPostShareToJoinedGroups: share.targets.length > 0 && share.maxCount > 0,
        groupPostShareTargets: share.targets, groupPostShareMaxCount: share.maxCount,
        ...(campaign.actionId === NEWSFEED_INTERACTION_ACTION_ID ? { allowNewsfeedLike: allowLike, allowNewsfeedComment: allowComment } : {}),
        ...(campaign.actionId === FACEBOOK_GROUP_INVITE_ACTION_ID && detail ? this.facebookGroupInviteEngineVariables(campaign, detail) : {}),
        // Mã lượt data của engine trong auto_runs.variables: tra một lỗi từ lượt workflow sang lượt data và ngược lại (R1).
        engineTargetRunId: api.targetRunId
      }

      const pageRef = this.isBrowserlessCampaign(campaign) ? { page: null } : await this.getAutomationPage(account, campaign.id)
      page = pageRef.page
      if (page) this.startBackgroundPreview(account.id, campaign.id, page)
      const tracedPage = page ? tracePage(page, trace) : null
      if (identity) { identity.page = page; identity.targetStarted = false }

      const settings = unit.settings
      const hangMs = settings.blockHangMinutes * 60_000
      // Nhịp kiểm: 30 giây (ngưỡng mặc định 10 phút); ngưỡng nhỏ thì kiểm dày hơn.
      const checkMs = Math.min(30_000, Math.max(200, Math.floor(hangMs / 4)))
      // Đo bằng đồng hồ đơn điệu (như vết thao tác): giờ máy bị kéo lùi không che mất một block đang treo.
      let lastTick = monotonicNow()
      // Block treo (Q20): quá N phút không có thao tác nào (không tính lúc nghỉ theo cài đặt, lúc máy ngủ) thì đóng cửa sổ ẩn: thao tác
      // đang chờ trên trang trả lỗi, block kết thúc, data đi theo chính sách (SYS04), chạy data kế.
      hangTimer = setInterval(() => {
        const now = monotonicNow()
        // Máy vừa ngủ dậy (nhịp kiểm bị trễ xa): thời gian ngủ không tính là treo.
        if (now - lastTick > 3 * checkMs) trace.touch()
        lastTick = now
        if (!state.browserGone && page && trace.idleFor(hangMs)) {
          state.browserGone = 'block_hang'
          progress(`⚠️ Thao tác trên Facebook không phản hồi quá ${settings.blockHangMinutes} phút, đóng cửa sổ chạy ngầm để chạy data kế tiếp`)
          try { this.backgroundPages.destroy(account.id) } catch { /* đã đóng */ }
          // Electron không kết thúc lời gọi đang chờ khi cửa sổ bị huỷ (thử thật 17/11): vết tự kết thúc để block thoát.
          trace.abandonPending('Thao tác trên Facebook không phản hồi, đã đóng cửa sổ chạy ngầm')
        } else if (page && !page.isConnected()) {
          // Cửa sổ chạy ngầm chết / bị đóng giữa lúc block đang chờ trên trang: lời gọi đang chờ kết thúc (không rõ đã gửi chưa). Đang dừng
          // lượt (tạm dừng, thoát app, đăng xuất) thì chỉ gỡ lời gọi, kết quả theo đường dừng như cũ.
          if (!state.browserGone && !api.signal.aborted) state.browserGone = 'browser_gone'
          trace.abandonPending('Cửa sổ chạy ngầm đã đóng')
        }
      }, checkMs)

      const stepsInfo = new Map<string, FacebookEngineStepInfo>()
      const signs: readonly FacebookErrorSign[] = settings.errorSigns ?? []
      /**
       * Dấu hiệu có mặt của một lỗi cụ thể cho kết quả lỗi của bước `step` (anh chốt 17/11): chữ trên trang đã đọc lúc bước lỗi, rồi câu lỗi
       * do block / bộ dựng lịch sử viết. null = không có, kết quả như hôm nay.
       */
      const signOf = (step: { stepKey?: string | null } | null | undefined, actionCode: string, phase: Phase, currentErrorCode: string | null,
        messages: ReadonlyArray<string | null | undefined>): FacebookErrorSign | null => {
        if (signs.length === 0) return null
        const entry = step?.stepKey ? stepsInfo.get(step.stepKey) : undefined
        return pickFacebookErrorSign(signs, { actionCode, phase, currentErrorCode },
          { pageTexts: entry?.pageTexts ?? null, messages: [...messages, entry?.failure?.error ?? null] })
      }
      const marks = new Map<string, { actionCode: string; stepKey: string; level: number }>()
      const realtime = new Set<string>()
      // Tín hiệu huỷ của lượt workflow: bật khi lượt engine dừng (api.signal) hoặc bộ lập lịch dừng (stop() huỷ activeV2Aborts).
      const abort = new AbortController()
      /** Câu lỗi của các bước bị ngắt từ ngoài (bộ dựng lịch sử cũ chép câu này vào dòng "lỗi" của bước khác, vd dòng Đăng bài). */
      const interruptedErrors = new Set<string>()
      /**
       * Dòng "lỗi" của bộ dựng cũ sinh ra từ một bước bị ngắt: bước đang dựng bị ngắt, hoặc câu của dòng chép câu lỗi của bước bị ngắt
       * (dòng Đăng bài dựng ở bước bấm Đăng nhưng lỗi nằm ở bước chờ xác nhận).
       */
      const interruptedRow = (step: RunStepV2 | null, texts: ReadonlyArray<string | null | undefined>): boolean => {
        if (step?.stepKey && stepsInfo.get(step.stepKey)?.interrupted) return true
        if (interruptedErrors.size === 0) return false
        return texts.some(text => !!text && [...interruptedErrors].some(error => text.includes(error)))
      }
      /** Số dòng đã báo theo khoá bước (dòng thứ hai trở đi của cùng bước có hậu tố :n). */
      const reported = new Map<string, number>()
      /** Bước đã có kết quả (dòng lịch sử hoặc kết quả của dấu): bước lỗi không báo lần nữa ở nhánh "workflow lỗi". */
      const resolvedSteps = new Set<string>()

      const report = async (key: string, actionCode: string, raw: RawOutcome, actionName?: string): Promise<ReportSuccess | null> => {
        if (state.stopped) return null
        // R1: mã lượt workflow đi kèm mọi kết quả (dòng thành công: data.runId; lỗi: signal.runId) để tra từ lượt data sang các bước.
        const runId = state.runId ? String(state.runId) : null
        if (runId) {
          raw = raw.ok ? { ...raw, data: { ...(raw.data ?? {}), runId } }
            : { ...raw, signal: { ...raw.signal, runId }, data: { ...(raw.data ?? {}), runId } }
        }
        const res = await api.reportMilestone({ ...milestone(key, actionCode, actionName), quietOk: true }, raw)
        if ('stop' in res) { state.stopped = res; return null }
        marks.delete(key)
        state.reportCount += 1
        // Kết quả cú bấm Đăng của data chính: nhóm chia sẻ kèm theo đúng kết quả này.
        if (share.mainKey !== null && key === share.mainKey) share.postDelivery = res.outcomes[0]?.deliveryState ?? null
        return res
      }

      /**
       * Đăng nhóm kèm chia sẻ, ngay trước cú bấm Đăng: nhận các nhóm đã chọn vào lượt (mỗi nhóm một lượt data riêng, cùng lease) và ghi dấu
       * "sắp gửi" cho từng nhóm. Không nhận / không ghi dấu được nhóm nào thì không bấm Đăng (không đăng vào nhóm không ai ghi lại).
       */
      const beginShare = async (): Promise<'run' | 'stop'> => {
        const selected = share.selected ?? []
        share.selected = []
        const claimed = await api.claimExtraTargets(selected.map(target => target.id))
        if ('stop' in claimed) { state.stopped = claimed; return 'stop' }
        for (const item of claimed.items) {
          const id = Number(item.target.id)
          unit.tried.add(id)
          const target = selected.find(candidate => candidate.id === id)
          if (target) share.runs.set(id, { targetRunId: item.targetRunId, target, done: false })
        }
        if (share.runs.size < selected.length) { share.aborted = true; return 'stop' }
        for (const run of share.runs.values()) {
          const mark = await api.beginExtraMilestone(run.targetRunId, { key: FACEBOOK_SHARE_STEP_KEY, actionCode: 'fb_post_group' })
          if (mark === 'ok') continue
          if ('stop' in mark) { state.stopped = mark; return 'stop' }
          share.aborted = true
          return 'stop'
        }
        return 'run'
      }

      /** Dòng lịch sử của nhóm chia sẻ kèm (bộ dựng cũ ghi theo data của nhóm): báo lên lượt data của nhóm đó. */
      const shareRow = async (action: CreateCampaignDetailInput, outcome: MilestoneOutcome): Promise<CampaignDetail | null | undefined> => {
        const id = action.inputDataId == null ? null : Number(action.inputDataId)
        if (id === null || id === detail?.id) return undefined
        const run = share.runs.get(id)
        if (!run) {
          console.warn('[CampaignEngine] Dòng lịch sử cho data không thuộc lượt, bỏ qua', { campaignId: campaign.id, inputDataId: id })
          return null
        }
        if (run.done) return null
        const res = await api.reportExtra(run.targetRunId, { key: FACEBOOK_SHARE_STEP_KEY, actionCode: outcome.actionCode,
          ...(outcome.actionName ? { actionName: outcome.actionName } : {}), quietOk: true }, outcome.raw)
        if ('stop' in res) {
          if (res.reason === 'ownership_lost') { state.stopped = res; throw new FacebookEngineReportStop() }
          throw new Error(`Không ghi được kết quả chia sẻ vào nhóm "${run.target.name}": ${String(res.detail?.reason ?? res.reason)}`)
        }
        run.done = true
        const decision = res.outcomes[0]
        if (!decision || decision.detailId == null) return null
        return {
          id: decision.detailId, campaignId: campaign.id, accountId: account.id, inputDataId: id, actionCode: decision.actionCode,
          actionName: decision.actionName || action.actionName || '', status: (FACEBOOK_STATUS_VALUES[decision.statusCode ?? '']
            ?? (decision.ok ? 'thành công' : 'thất bại')) as CampaignDetailStatus, errorCode: decision.errorCode, log: decision.log,
          data: action.data, postUrl: action.postUrl, isDelete: false, reportGroup: decision.reportGroup as CampaignDetail['reportGroup'],
          countsTowardLimit: decision.countsTowardLimit
        }
      }

      /**
       * Dòng lịch sử của bước `step`: giải quyết dấu đang mở của chính bước (hoặc dấu commitPoint của bước), không có thì dấu đang mở sớm
       * nhất cùng thao tác (dòng đăng bài nhóm do bước xác nhận tạo sau cú bấm), không có dấu thì khoá của bước (thêm :n). Pha của dòng lỗi
       * kiểu cũ (không có operationState): theo dấu và vết thao tác (cú bấm chưa chạy → chưa gửi; "lỗi" sau cú bấm → không rõ kết quả).
       */
      const screenshotOf = (step: RunStepV2 | null): string | null => (step?.stepKey ? stepsInfo.get(step.stepKey)?.screenshotId ?? null : null)
      /** Trang xác minh / đăng nhập đã đọc lúc bước chạy xong mà block tự trả mã lỗi (câu 533); bước lỗi thì theo blockFailureOutcome như cũ. */
      const pageStateOf = (step: RunStepV2 | null): Signal | null => {
        const entry = step?.stepKey ? stepsInfo.get(step.stepKey) : undefined
        return entry && !entry.failure ? entry.pageState : null
      }

      const placeRow = (step: RunStepV2 | null, actionCode: string, legacyStatus: string | null): { key: string; phase: Phase | null } => {
        const stepKey = step?.stepKey || step?.nodeId || '__row'
        let markKey: string | null = null
        for (const [key, mark] of marks) {
          if (mark.actionCode !== actionCode) continue
          if (mark.stepKey === stepKey) { markKey = key; break }
          markKey ??= key
        }
        const n = reported.get(stepKey) ?? 0
        reported.set(stepKey, n + 1)
        resolvedSteps.add(stepKey)
        if (markKey) resolvedSteps.add(marks.get(markKey)?.stepKey ?? markKey)
        const key = markKey ?? (n === 0 ? stepKey : `${stepKey}:${n}`)
        if (legacyStatus === null) return { key, phase: null }
        const mark = markKey ? marks.get(markKey) : undefined
        if (mark) {
          const attempted = mark.level === 2 ? stepsInfo.get(mark.stepKey)?.sendAttempted ?? null : null
          return { key, phase: attempted === false ? 'before_send' : legacyStatus === 'lỗi' ? 'in_flight' : 'after_send' }
        }
        return { key, phase: legacyStatus === 'lỗi' ? 'before_send' : 'after_send' }
      }

      const captureEvidence = async (entry: FacebookEngineStepInfo, stepKey: string, blockName: string,
        code: string | null, message: string | null): Promise<void> => {
        if (entry.screenshotId || !page?.isConnected() || typeof page.captureJpeg !== 'function' ||
          !screenshotAllowed(api.targetRunId, campaign.id, code)) return
        const capture = Promise.resolve().then(() => page?.captureJpeg?.(70, 1280))
        const jpeg = await Promise.race([capture, new Promise<null>(resolve => setTimeout(() => resolve(null), 5_000))]).catch(() => null)
        const dom = page.isConnected() ? await readFacebookPageDom(page) : null
        const domGzip = dom ? await gzipErrorDom(dom) : null
        if (jpeg || domGzip) {
          entry.screenshotId = saveErrorEvidence({ jpeg, domGzip, domChars: dom?.length ?? null }, { campaignId: campaign.id,
            accountId: account.id, inputDataId: detail?.id ?? null, targetRunId: api.targetRunId, stepKey,
            blockName, url: safePageUrl(page), code, message })
        }
      }

      const runtimeHelpers: BlockRuntimeHelpers = {
        ...this.createBlockRuntimeHelpers(account, campaign, detail, tracedPage, mediaTempPaths),
        captureInboxSearchMiss: async ({ stepKey, blockName }) => {
          if (!stepKey || blockName !== 'fb_send_page_inbox_message' || campaign.actionId !== PAGE_INBOX_MESSAGE_ACTION_ID ||
            abort.signal.aborted || api.shouldStop()) return
          const entry = stepsInfo.get(stepKey)
          if (entry?.step.actionCode !== PAGE_INBOX_ACTION_CODE) return
          await captureEvidence(entry, stepKey, blockName, INBOX_SEARCH_MISS, 'Không tìm thấy tên khách trong hộp thư Page')
        },
        commitPoint: async (options, metadata) => {
          const stepKey = metadata.stepKey ?? metadata.nodeId ?? 'commit'
          const key = options.key ? `${stepKey}:${options.key}` : stepKey
          if (marks.has(key)) return
          const actionCode = options.actionCode || stepsInfo.get(stepKey)?.step.actionCode
          if (!actionCode) throw new Error('Thiếu thao tác của mốc gửi')
          if (state.stopped || state.refused || api.shouldStop()) throw new Error('Đã dừng trước khi gửi')
          const mark = await api.beginMilestone({ key, actionCode })
          if (mark === 'ok') { marks.set(key, { actionCode, stepKey, level: 3 }); state.marked += 1; return }
          if ('stop' in mark) state.stopped = mark
          else state.refused = { key, actionCode, reason: mark.refused }
          throw new Error('Engine không cho gửi tiếp')
        },
        observeSleep: phase => { if (phase === 'start') trace.sleepStart(); else trace.sleepEnd() },
        observeElement: (elementName, selector) => trace.noteElement(elementName, selector)
      }

      const beforeNode = async (info: WorkflowNodeHookInfo): Promise<'run' | 'stop'> => {
        const resolved = resolveEngineStep(unit.catalog.steps, { blockId: info.blockId, workflowId: unit.workflowId, nodeId: info.nodeId,
          config: info.config, ...(info.blockCode !== undefined ? { blockCode: info.blockCode } : {}) })
        stepsInfo.set(info.stepKey, { step: resolved, failure: null, sendAttempted: null, pageState: null })
        trace.beginBlock(resolved.sendOps)
        if (state.stopped || state.refused || api.shouldStop()) return 'stop'
        if (resolved.kind !== 'delivery' || resolved.commitLevel === 3) return 'run'
        if (!resolved.actionCode) {
          state.refused = { key: info.stepKey, actionCode: firstAction, reason: 'action_unknown' }
          return 'stop'
        }
        // Đăng nhóm kèm chia sẻ: các nhóm đã chọn được nhận và ghi dấu trước dấu của data chính, cùng cú bấm Đăng.
        if (resolved.actionCode === 'fb_post_group' && share.mainKey === null && (share.selected?.length ?? 0) > 0) {
          share.mainKey = info.stepKey
          if (await beginShare() === 'stop') return 'stop'
        }
        const mark = await api.beginMilestone({ key: info.stepKey, actionCode: resolved.actionCode })
        if (mark === 'ok') {
          marks.set(info.stepKey, { actionCode: resolved.actionCode, stepKey: info.stepKey, level: resolved.commitLevel })
          state.marked += 1
          return 'run'
        }
        if ('stop' in mark) { state.stopped = mark; return 'stop' }
        state.refused = { key: info.stepKey, actionCode: resolved.actionCode, reason: mark.refused }
        return 'stop'
      }

      const afterNode = async (info: WorkflowNodeHookInfo & { result: BlockResult }): Promise<void> => {
        // Nhóm chia sẻ kèm mà block đã chọn trong hộp đăng bài (như groupPostShareTargets của bộ cũ đọc lại sau lượt): chỉ nhóm trong danh
        // sách ứng viên đã đưa vào biến.
        if (info.blockName === 'fb_select_group_post_share_targets' && info.result.success && share.targets.length > 0) {
          const raw = (info.result.output as { selectedTargets?: unknown } | undefined)?.selectedTargets
          const ids = new Set((Array.isArray(raw) ? raw : []).map(item => Number((item as { id?: unknown } | null)?.id)))
          share.selected = share.targets.filter(target => ids.has(target.id) && target.id !== detail?.id).slice(0, 3)
        }
        const entry = stepsInfo.get(info.stepKey)
        if (!entry) return
        const failed = !info.result.success || info.result.output?.ok === false
        const inbox = campaign.actionId === PAGE_INBOX_MESSAGE_ACTION_ID && info.blockName === 'fb_send_page_inbox_message'
        // FB24 là kết quả nghiệp vụ. Không đổi thành ok:false vì sẽ kích hoạt thêm ảnh PNG và luồng lỗi của workflow.
        const wrongConversation = inbox && !failed && !abort.signal.aborted &&
          info.result.output?.ok !== true && info.result.output?.reason === 'wrong_conversation'
        if (failed) {
          if (inbox && !info.result.success && info.vars.pageInboxHeaderCheck) {
            info.result.output.headerCheck = info.vars.pageInboxHeaderCheck
          }
          const message = info.result.error ?? (typeof info.result.output?.error === 'string' ? info.result.output.error : null)
          entry.failure = { ...trace.failureSignal(message ?? ''), threw: !info.result.success, error: message }
          // Lượt bị ngắt từ ngoài khi block đang chạy (helpers.sleep ném "Block bị huỷ…", block tự ném khi thấy signal): không phải lỗi trang.
          if (abort.signal.aborted) {
            entry.interrupted = true
            const text = String(message ?? '').trim()
            if (text.length >= 8) interruptedErrors.add(text)
          }
          entry.pageState = facebookPageStateSignal(safePageUrl(page))
          if (page && !page.isConnected() && !state.browserGone) state.browserGone = 'browser_gone'
        }
        if (failed || wrongConversation) {
          // Ảnh lỗi (mục 12.2) và DOM cả trang lúc đó (anh chốt 20/11/2026: khi tìm nguyên nhân thì lấy cả hai): chỉ khi lấy được, trong
          // trần mỗi data / mã lỗi, cùng một mã; ảnh chờ tối đa 5 giây, DOM tối đa 2 giây.
          const code = wrongConversation ? INBOX_WRONG_CONVERSATION : entry.pageState?.code ?? entry.failure?.code ?? null
          await captureEvidence(entry, info.stepKey, info.blockName, code,
            wrongConversation ? 'Chưa xác minh được người nhận trên Page' : entry.failure?.message ?? null)
        }
        // Dấu hiệu có mặt (anh chốt 17/11): block lỗi hoặc trả mã lỗi (vd FB40 không thấy ô đăng bài) thì đọc chữ trên trang ngay lúc đó,
        // chỉ khi có dấu hiệu `page` cho thao tác; đọc lỗi thì như không có chữ.
        const actionResult = (info.result.output as { actionResult?: { errorCode?: unknown; actionCode?: unknown } } | null | undefined)?.actionResult
        const signAction = String(actionResult?.actionCode || entry.step.actionCode || firstAction)
        const resultCode = typeof actionResult?.errorCode === 'string' && actionResult.errorCode ? actionResult.errorCode : null
        // Câu 533 của bộ kiểm lỗi (21/11/2026, Q6): block bắt lỗi chờ phần tử rồi tự trả mã lỗi (bước vẫn "thành công", vd FB41 không thấy ô
        // bình luận, FB40 không thấy ô đăng bài) trong khi trang chạy ngầm đang ở trang xác minh / đăng nhập: đọc trang như khi bước lỗi, để dòng
        // lỗi chưa gửi của bước ra FB04 / FB43 (pageStateOf) thay mã của block. Đã biết trang thì không đọc chữ dấu hiệu.
        if (!failed && resultCode && page?.isConnected()) entry.pageState = facebookPageStateSignal(safePageUrl(page))
        if ((failed || resultCode) && page?.isConnected() && !entry.pageState && hasPageSigns(signs, signAction, resultCode)) {
          entry.pageTexts = await readFacebookPageSignTexts(page)
        }
        if (entry.step.commitLevel === 2) entry.sendAttempted = trace.sendAttempted
        // Newsfeed: bộ cũ ghi từng like / comment ngay khi xong (logNewsfeedMilestoneStep); engine báo ngay như vậy.
        if (campaign.actionId === NEWSFEED_INTERACTION_ACTION_ID && info.result.success) {
          realtime.add(info.stepKey)
          await this.reportFacebookEngineRows(campaign, detail, account.id, [{ runId: info.runId, nodeId: info.nodeId, blockId: info.blockId,
            blockName: info.blockName, status: 'success', input: {}, output: info.result.output, stepKey: info.stepKey }], null, {
            report, placeRow, screenshotOf, pageStateOf, signOf, firstAction, extraRow: shareRow })
        }
      }

      const onAbort = (): void => abort.abort()
      api.signal.addEventListener('abort', onAbort, { once: true })
      this.activeV2Aborts.set(campaign.id, abort)
      const screenshotLogs: BlockScreenshotProgressLog[] = []
      let result: RunResult
      try {
        result = await this.engineV2.run(identity?.workflow || workflow, variables, tracedPage, {
          organizationId: campaign.organizationId ?? account.organizationId ?? null,
          accountId: account.id,
          campaignId: campaign.id,
          campaignInputId: detail?.inputId ?? null,
          campaignInputDataId: detail?.id,
          signal: abort.signal,
          persist: true,
          requireBlocks: true,
          runtimeHelpers,
          beforeNode,
          afterNode,
          onBlockScreenshot: async (request, screenshotPage) => {
            const log = await this.recordBlockScreenshotEvent(account, campaign, detail, request, screenshotPage)
            if (log) screenshotLogs.push(log)
          },
          onStepProgress: (step: RunStepV2) => {
            if (step.runId && !state.runId) state.runId = step.runId
            if (identity) {
              identity.observe(step)
              if (identity.switchAttempted) writeFacebookIdentityMarker(account.id, { campaignId: campaign.id, workflowId: identity.workflow.id,
                originalIdentityName: identity.originalIdentityName, originalIdentityIsPage: identity.originalIdentityIsPage })
            }
            try { this.mainWindow.webContents.send(IPC_EVENTS_V2.RUN_PROGRESS, { runKey: `campaign-${campaign.id}`, step }) } catch { /* đóng */ }
          },
          onLog: entry => {
            try { this.mainWindow.webContents.send(IPC_EVENTS_V2.RUN_LOG, { runKey: `campaign-${campaign.id}`, ...entry }) } catch { /* đóng */ }
          }
        })
      } catch (error) {
        if (!(error instanceof WorkflowBlocksUnavailableError)) throw error
        // Không đọc được block (mạng, quá giờ), chưa bước nào chạy: NET01 (data về hàng đợi, thử lại sau 5 phút) thay vì đóng data bằng lỗi chung.
        await report('__blocks', firstAction, { ok: false, ...(abort.signal.aborted ? interruptedOutcome('before_send')
          : { phase: 'before_send' as const, signal: { kind: 'engine', code: 'blocks_unavailable', errorCode: 'err_network_offline', message: error.detail } }) })
        return state.stopped ?? { done: true }
      } finally {
        api.signal.removeEventListener('abort', onAbort)
        if (this.activeV2Aborts.get(campaign.id) === abort) this.activeV2Aborts.delete(campaign.id)
        if (hangTimer) { clearInterval(hangTimer); hangTimer = null }
      }
      if (detail && supportsFacebookRestBrowse(campaign.actionId)) unit.lastTarget = detail
      if (result.runId) state.runId = result.runId

      // Không chuyển được sang Page: bộ cũ tạm dừng chiến dịch trước khi chạy data (pauseBeforePageIdentityTarget); engine báo FB06.
      if (identity && !identity.targetStarted && state.reportCount === 0) {
        // Bước danh tính hỏng đầu tiên: bước ném lỗi (đọc tên, block "ready"), hoặc bước chuyển Page trả ok:false (block chuyển Page không ném;
        // block "ready" ném lại đúng câu đó ở bước sau). Lấy bước hỏng thật: câu, ảnh và trang lúc hỏng (câu 605: ảnh của bước chuyển cho thấy menu
        // đang tải, ảnh bước "ready" một giây sau đã đủ nút), và còn câu thật khi lượt bị dừng trước bước "ready" (câu 603, lượt 332906).
        const failure = result.steps.find(step => step.status === 'error'
          || (step.status === 'success' && step.nodeId.startsWith(PAGE_IDENTITY_NODE_PREFIX) && step.output?.ok === false))
        // Lượt bị ngắt từ ngoài (thoát / cập nhật app, đăng xuất) đúng lúc đang chuyển sang Page, chưa chạy data: không phải lỗi chuyển
        // Page. Báo "đã dừng" (RUN01): data về hàng đợi, không tạm dừng chiến dịch. Bước chuyển Page lỗi thật trước khi bị ngắt vẫn là FB06.
        const failureEntry = failure?.stepKey ? stepsInfo.get(failure.stepKey) : undefined
        if (abort.signal.aborted && (!failure || failureEntry?.interrupted === true)) {
          await report('__stopped', firstAction, { ok: false, ...interruptedOutcome('before_send') })
          return state.stopped ?? { done: true }
        }
        // Câu 603 / 611 / 3297 của bộ kiểm lỗi (anh chốt 26/11/2026): workflow dừng ở ranh giới block (hook trước block trả 'stop' vì
        // api.shouldStop(): yêu cầu tạm dừng chiến dịch, app thôi nhận việc / máy sắp ngủ, lệnh dừng sau data) mà không bước danh tính nào hỏng.
        // Tín hiệu huỷ không bật nên nhánh trên không bắt. Không phải lỗi chuyển Page: RUN01 như lượt bị dừng không chạy bằng Page. Danh tính
        // đã chuyển (nếu có) vẫn được chuyển về lúc đóng lượt như cũ.
        if (!failure && result.stopped === true) {
          await report('__stopped', firstAction, { ok: false, ...interruptedOutcome('before_send') })
          return state.stopped ?? { done: true }
        }
        const failureMessage = failure?.error || (typeof failure?.output?.message === 'string' ? failure.output.message : '')
        const message = failureMessage || result.error || 'Không chuyển được sang Page đã chọn.'
        // Câu 631 (anh chốt 26/11/2026): bước danh tính hỏng khi Facebook đang ở trang xác minh / đăng nhập là trạng thái đăng nhập (FB04 /
        // FB43) như mọi bước khác (câu 533 / 639), không phải lỗi chuyển Page.
        const pageState = failureEntry?.pageState ?? null
        // Câu 6282 / 633 / 3484 của bộ kiểm lỗi (anh chốt 26/11/2026): bước đọc / chuyển danh tính hỏng ngay lúc mở trang (lỗi mạng / proxy
        // của trình duyệt, chưa tới phần tìm nút) báo như bước mở trang, không gắn sẵn mã, để DB phân loại theo luật mạng / proxy (NET01 /
        // NET02, V659) như mọi bước mở trang. Lỗi trên trang (không thấy nút menu, không đọc được tên, chọn Page hết giờ) vẫn FB06.
        const navigation = pageState ? null : parseNavigationError(message)
        const signal: Signal = pageState ?? (navigation ? { kind: 'block', code: `navigate:${navigation.host}`, message }
          : { kind: 'block', code: 'identity_switch', errorCode: 'err_fb_identity_switch_failed', message })
        // Mã ảnh lỗi của bước hỏng (anh chốt 26/11/2026) như mọi bước lỗi khác, để hộp thư lỗi tự xin ảnh + DOM.
        const screenshotId = failureEntry?.screenshotId ?? null
        await report('__identity', firstAction, { ok: false, phase: 'before_send', signal: screenshotId ? { ...signal, screenshotId } : signal })
        return state.stopped ?? { done: true }
      }
      if (campaign.actionId === PAGE_INBOX_MESSAGE_ACTION_ID && result.steps.some(step => step.blockName === 'fb_page_inbox_open' && step.status === 'success')) {
        unit.pageInboxOpened = true
      }
      // Nội dung kiểu cũ: chỉ tiến con trỏ sau khi đã đăng (như bộ cũ).
      const published = campaign.actionId === PAGE_POST_ACTION_ID
        ? result.steps.some(step => (step.blockName === 'fb_page_post_api' || step.blockName === 'fb_post_current_identity_ui')
          && step.status === 'success' && (step.output?.ok === true || step.output?.posted === true))
        : result.status === 'completed'
      if (!this.campaignContentPreparationRuns.has(campaign.id) && published && rotation.count > 1) {
        await this.advanceCampaignContentRotation(campaign, rotation).catch(error => console.warn('[CampaignEngine] content rotation:', error))
      }

      // 1. Dòng lịch sử của bộ dựng bộ cũ theo đúng thứ tự bước (bỏ bước newsfeed đã báo ngay).
      const skippedNote = await this.reportFacebookEngineRows(campaign, detail, account.id,
        result.steps.filter(step => !step.stepKey || !realtime.has(step.stepKey)),
        result.steps, { report, placeRow, screenshotOf, pageStateOf, signOf, firstAction, extraRow: shareRow, interruptedRow })
      for (const log of screenshotLogs) {
        await this.logCampaignProgress(campaign, log.storedMessage, { realtimeMessage: log.realtimeMessage, realtimeAction: log.action, engine: true })
      }

      // 2. Mốc đã ghi dấu mà bộ dựng không ghi dòng nào. Block chạy xong: bộ cũ không ghi lịch sử, không tính lượt cho bước này (Like khi
      //    comment seeding, comment tự bỏ qua khi bài chờ duyệt…; phát lại lịch sử thật 16/11) nên giải dấu bằng FB45 (không ghi, không in,
      //    không tính); cú bấm gửi mức 2 chưa chạy thì là chưa gửi. Block lỗi thì theo vết thao tác: cú bấm gửi chưa chạy là chưa gửi, còn
      //    lại không rõ kết quả.
      for (const [key, mark] of [...marks]) {
        if (state.stopped) break
        const entry = stepsInfo.get(mark.stepKey)
        const step = [...result.steps].reverse().find(item => item.stepKey === mark.stepKey)
        const failed = !step || step.status !== 'success' || step.output?.ok === false || !!entry?.failure
        // Bước của mốc bị ngắt từ ngoài (hoặc chưa kịp kết thúc khi lượt bị huỷ): SYS02 / RUN01 theo pha, không thành lỗi chung.
        const interrupted = !!entry?.interrupted || (!step && abort.signal.aborted)
        resolvedSteps.add(mark.stepKey)
        if (!failed) {
          const notSent = mark.level === 2 && entry?.sendAttempted === false
          await report(key, mark.actionCode, { ok: false, phase: notSent ? 'before_send' : 'in_flight',
            signal: { kind: 'engine', code: 'no_history', errorCode: 'err_engine_fb_no_history', message: 'Bước không ghi lịch sử (như bộ cũ)' } })
          continue
        }
        const out = blockFailureOutcome({ error: entry?.failure?.error ?? step?.error ?? null, threw: entry?.failure?.threw ?? true,
          traced: entry?.failure ?? null, marked: true, sendAttempted: mark.level === 2 ? entry?.sendAttempted ?? null : null,
          pageState: entry?.pageState ?? null, browserGone: state.browserGone, interrupted,
          signFor: phase => signOf(step, mark.actionCode, phase, null, [step?.error ?? null, entry?.failure?.message ?? null]) })
        await report(key, mark.actionCode, { ok: false, phase: out.phase,
          signal: entry?.screenshotId ? { ...out.signal, screenshotId: entry.screenshotId } : out.signal })
      }

      // 3. Mốc bị DB từ chối ghi dấu (thao tác chưa khai báo…): chưa bấm gì.
      const refused = state.refused
      if (refused && !state.stopped) {
        await report(`${refused.key}:refused`, refused.actionCode, { ok: false, phase: 'before_send',
          signal: { kind: 'engine', code: `mark_refused:${refused.reason}`, message: `Không ghi được dấu gửi (${refused.reason})` } })
      }

      // 4. Workflow lỗi ở bước không phải mốc gửi (mở trang, tìm ô nhập…) mà bước đó chưa có kết quả: báo lỗi trước khi gửi theo vết thao tác.
      if (!state.stopped && result.status === 'failed') {
        const errorSteps = [...result.steps].reverse().filter(step => step.status === 'error')
        // Tìm data trong group theo từ khóa (V752): bước trong thân vòng lặp từ khóa lỗi thì vòng lặp lỗi theo ("Body iteration #N lỗi");
        // báo bước đó như khi không có vòng lặp. Vòng comment của đăng nhóm giữ như cũ.
        const failure = (campaign.actionId === FIND_DATA_GROUP_ACTION_ID
          ? errorSteps.find(step => !isLoopIterationFailure(step)) : undefined) ?? errorSteps[0]
        const key = failure?.stepKey ?? failure?.nodeId ?? '__workflow'
        if (!resolvedSteps.has(key) && !marks.has(key)) {
          const entry = failure?.stepKey ? stepsInfo.get(failure.stepKey) : undefined
          const out = blockFailureOutcome({ error: entry?.failure?.error ?? failure?.error ?? result.error ?? null, threw: true,
            traced: entry?.failure ?? null, marked: false, sendAttempted: null, pageState: entry?.pageState ?? null, browserGone: state.browserGone,
            interrupted: !!entry?.interrupted,
            signFor: phase => signOf(failure, entry?.step.actionCode || firstAction, phase, null,
              [failure?.error ?? result.error ?? null, entry?.failure?.message ?? null]) })
          await report(`${key}:error`, entry?.step.actionCode || firstAction, { ok: false, phase: out.phase,
            signal: entry?.screenshotId ? { ...out.signal, screenshotId: entry.screenshotId } : out.signal })
        }
      }

      // 5. Dừng trước mốc gửi đầu tiên của data: không nhận / không ghi dấu được nhóm chia sẻ kèm đã chọn (không bấm Đăng), hoặc tạm dừng
      //    giữa data khi data đã có dòng khác (tham gia nhóm…). Báo "chưa gửi" để data về hàng đợi như bộ cũ; lõi chỉ tự báo "đã dừng"
      //    khi data chưa có kết quả nào, còn không thì data bị đóng theo dòng đã có mà chưa đăng bài.
      if (!state.stopped && !state.refused && state.marked === 0 && (share.aborted || (result.stopped === true && state.reportCount > 0))) {
        await report('__stopped', firstAction, { ok: false, phase: 'before_send', signal: share.aborted
          ? { kind: 'engine', code: 'interrupted_before_send', errorCode: 'err_engine_interrupted_before_send',
              message: 'Nhóm chia sẻ kèm không còn chạy được, đăng lại ở lượt sau' }
          : { kind: 'engine', code: 'cancelled', errorCode: 'err_engine_cancelled' } })
      }
      // 6a. Workflow chạy xong mà bộ dựng cũ không ghi dòng nào cho data (comment seeding không có bài hợp điều kiện…): bộ cũ đóng data, không
      //     ghi lịch sử, không cộng chuỗi data lỗi (phát lại lịch sử thật 16/11). Báo FB45 để lõi không coi là "không có kết quả" (SYS07).
      //     Câu 639 / 3300 / 6279 của bộ kiểm lỗi (26/11/2026, Q6): trang chạy ngầm đang ở trang xác minh / đăng nhập (mở nhóm bị Facebook chuyển
      //     hướng, trang vẫn có vùng chính nên không bước nào lỗi, quét ra 0 bài) thì đó là trạng thái đăng nhập, không phải "không có bài": báo
      //     FB04 / FB43 trước khi gửi (data về hàng đợi, đổi trạng thái đăng nhập) thay cho FB45. Trang khác vẫn FB45 như bộ cũ.
      if (!state.stopped && result.status === 'completed' && state.reportCount === 0 && marks.size === 0) {
        const pageState = page?.isConnected() ? facebookPageStateSignal(safePageUrl(page)) : null
        if (pageState) await report('__page_state', firstAction, { ok: false, phase: 'before_send', signal: pageState })
        else {
          await report('__no_history', firstAction, { ok: false, phase: 'before_send',
            signal: { kind: 'engine', code: 'no_history', errorCode: 'err_engine_fb_no_history', message: 'Chạy xong, không có kết quả nào để ghi (như bộ cũ)' } })
        }
      }
      // 6. Nhóm chia sẻ chưa có kết quả: theo kết quả cú bấm Đăng của data chính. Đã đăng: ghi như bộ cũ (bộ dựng thường đã ghi); không rõ:
      //    không gửi lại; chưa bấm: về hàng đợi. Không biết kết quả cú bấm (hiếm) thì coi như không rõ, không đăng lại.
      await this.closeFacebookEngineShareRuns(campaign, detail, name, api, share, state)
      // Đăng nhóm kèm chia sẻ bị bỏ qua: như bộ cũ in "ℹ️ Bỏ qua" thay cho "✅ Hoàn thành" (lõi in khi data đóng).
      return state.stopped ?? { done: true, ...(skippedNote ? { skippedNote } : {}) }
    } catch (error) {
      if (error instanceof FacebookEngineReportStop) return state.stopped ?? { stop: true, reason: 'report_rejected' }
      throw error
    } finally {
      if (hangTimer) clearInterval(hangTimer)
      if (page && !unit.pageIdentity) this.stopBackgroundPreview(account.id, campaign.id)
      this.cleanupCampaignMediaTempFiles(mediaTempPaths)
      this.engineContentIndexTakers.delete(campaign.id)
    }
  }


  /**
   * Đăng nhóm kèm chia sẻ sang nhóm đã tham gia (bộ cũ, executeCampaign): số nhóm tối đa theo lượt đăng nhóm còn lại (tối đa 3), ứng viên
   * là data chờ khác của chiến dịch có tên nhóm không trùng (tối đa 10), chống gửi lặp N ngày cho ứng viên. Data đã có lượt trong lượt
   * engine này không làm ứng viên (claim không nhận lại). gateError: không kiểm được chống gửi lặp (bộ cũ dừng lượt, tự thử lại).
   */
  private async prepareFacebookEngineShareTargets(unit: FacebookEngineUnit, detail: CampaignInputData | null,
    approval: { skipPostByKnownApproval: boolean }): Promise<{ targets: GroupPostShareTarget[]; maxCount: number } | { gateError: string }> {
    const { account, campaign } = unit
    const none = { targets: [] as GroupPostShareTarget[], maxCount: 0 }
    if (!detail || campaign.actionId !== GROUP_POST_ACTION_ID || isNativeGroupPostShare(campaign.actionId, campaign.extraSettings)
      || isGroupPostAnonymous(campaign.actionId, campaign.extraSettings)
      || campaign.extraSettings?.enableGroupPostShareToJoinedGroups !== true) return none
    const maxCount = await this.resolveGroupPostShareQuotaCapacity(account, campaign, campaign.extraSettings?.actionLimits,
      approval.skipPostByKnownApproval)
    if (maxCount <= 0) return none
    unit.shareDetails ??= await this.supabase.listCampaignInputData(campaign.id)
    const details = unit.shareDetails
    let targets = await this.buildGroupPostShareTargets(campaign, details, detail, unit.tried, maxCount)
    if (targets.length > 0 && isRecentDeliveryCooldownEnabled(campaign.actionId, campaign.extraSettings)) {
      try {
        const cooldown = await this.applyRecentDeliveryCooldown(account, campaign, targets.map(target => target.id))
        for (const pausedId of cooldown.pausedInputDataIds) {
          const paused = details.find(item => item.id === pausedId)
          if (paused) paused.status = 'tạm dừng'
        }
        await this.logRecentDeliveryCooldownPauses(campaign, targets.map(target => details.find(item => item.id === target.id)), cooldown)
        targets = targets.filter(target => cooldown.allowedInputDataIds.has(target.id))
      } catch (error) {
        return { gateError: `Không thể kiểm tra giới hạn gửi/đăng lặp; chiến dịch sẽ tự thử lại: ${getErrorMessage(error) || 'Lỗi không xác định'}` }
      }
    }
    return { targets, maxCount }
  }

  /**
   * Chốt các nhóm chia sẻ kèm chưa có kết quả theo kết quả cú bấm Đăng của data chính. Đã đăng (bộ dựng cũ thường đã ghi dòng "Đăng bài
   * dạng chia sẻ"): ghi như bộ cũ. Không rõ đã đăng chưa: ghi "không rõ", không đăng lại. Chưa bấm Đăng: data về hàng đợi, không ghi lịch sử.
   */
  private async closeFacebookEngineShareRuns(campaign: Campaign, detail: CampaignInputData | null, name: string, api: WorkflowTargetApi,
    share: FacebookEngineShare, state: FacebookEngineTargetState): Promise<void> {
    if (share.runs.size === 0 || state.stopped) return
    const delivery: DeliveryState = share.aborted || (state.refused !== null && state.refused.key === share.mainKey)
      ? 'not_delivered' : share.postDelivery ?? 'unknown'
    for (const run of share.runs.values()) {
      if (run.done) continue
      const step = { key: FACEBOOK_SHARE_STEP_KEY, actionCode: 'fb_post_group', actionName: 'Đăng bài', quietOk: true }
      const raw: RawOutcome = delivery === 'delivered' || delivery === 'partial'
        ? { ok: true, statusCode: 'campaign_detail_success', customerLog: `Đăng bài dạng chia sẻ vào ${run.target.name}`,
            data: { shareMode: 'group_composer_add_group', sharedFromInputDataId: detail?.id ?? null, sharedFromName: name || undefined,
              targetUid: run.target.uid } }
        : delivery === 'unknown'
          ? { ok: false, phase: 'in_flight', signal: { kind: 'engine', code: 'unknown_delivery', errorCode: 'err_engine_unknown_delivery',
              message: 'Không xác nhận được bài đã đăng vào nhóm chia sẻ kèm' } }
          : { ok: false, phase: 'before_send', signal: { kind: 'engine', code: 'interrupted_before_send', errorCode: 'err_engine_interrupted_before_send',
              message: 'Bài đăng chính chưa đăng được, nhóm chia sẻ kèm chạy lại ở lượt sau' } }
      const res = await api.reportExtra(run.targetRunId, step, raw, { quiet: delivery !== 'unknown' })
      if ('stop' in res) {
        if (res.reason === 'ownership_lost') { state.stopped = res; return }
        console.warn('[CampaignEngine] Không chốt được nhóm chia sẻ kèm', { campaignId: campaign.id, inputDataId: run.target.id, reason: res.reason })
        continue
      }
      run.done = true
      if (raw.ok) await this.finishGroupPostShareTarget(campaign, run.target).catch(error => console.warn('[CampaignEngine] share note:', error))
    }
  }

  /**
   * Chạy bộ dựng dòng lịch sử của bộ cũ cho các bước (theo thứ tự) ở chế độ thu lại: mỗi dòng định ghi (writeCampaignDetail) thành một
   * kết quả báo lên engine theo khoá mốc của bước (thêm :n khi một bước có nhiều dòng); câu tiến trình của bộ dựng in sau, trừ câu lỗi
   * (lõi in câu lỗi kèm mã). Việc kèm theo của bộ dựng (Up tin, đồng bộ trạng thái duyệt bài…) chạy như bộ cũ.
   */
  private async reportFacebookEngineRows(campaign: Campaign, detail: CampaignInputData | null, accountId: number, steps: RunStepV2[],
    context: RunStepV2[] | null, ctx: {
      report: (key: string, actionCode: string, raw: RawOutcome, actionName?: string) => Promise<ReportSuccess | null>
      /** Khoá kết quả cho một dòng của bước đang dựng (giải quyết dấu đang mở nếu có) và pha của dòng lỗi kiểu cũ. */
      placeRow: (step: RunStepV2 | null, actionCode: string, legacyStatus: string | null) => { key: string; phase: Phase | null }
      /** Mã ảnh lỗi của bước (nếu đã chụp). */
      screenshotOf?: (step: RunStepV2 | null) => string | null
      /** Trang xác minh / đăng nhập lúc bước chạy xong mà block tự trả mã lỗi (câu 533); null = không phải hai trang đó. */
      pageStateOf?: (step: RunStepV2 | null) => Signal | null
      /** Dấu hiệu có mặt của lỗi cụ thể cho dòng lỗi (errorSigns.ts, anh chốt 17/11); null = như hôm nay. */
      signOf?: (step: RunStepV2 | null, actionCode: string, phase: Phase, currentErrorCode: string | null,
        messages: ReadonlyArray<string | null | undefined>) => FacebookErrorSign | null
      firstAction: string
      /** Dòng của data khác data chính (nhóm chia sẻ kèm): báo lên lượt data của nhóm đó; undefined = dòng của data chính. */
      extraRow?: (action: CreateCampaignDetailInput, outcome: MilestoneOutcome) => Promise<CampaignDetail | null | undefined>
      /** Dòng "lỗi" này sinh ra từ một bước bị ngắt từ ngoài (tạm dừng, thoát app…) chứ không phải lỗi của trang. */
      interruptedRow?: (step: RunStepV2 | null, texts: ReadonlyArray<string | null | undefined>) => boolean
    }): Promise<string | null> {
    const allSteps = context ?? steps
    let current: RunStepV2 | null = null
    const captured: Array<{ message: string; options: { emitRealtime?: boolean; realtimeAction?: CampaignLogAction; realtimeMessage?: string } }> = []
    // Dòng lỗi đã có dòng của lõi (kèm mã, tên data): câu "⚠️ …" bộ dựng cũ in ngay sau khi ghi dòng đó là dòng trùng, bỏ (anh chốt 18/11/2026
    // "giữ dòng có mã"). Ghi vị trí câu kế tiếp trong captured lúc báo dòng lỗi.
    const duplicateWarningAt = new Set<number>()
    this.facebookEngineSinks.set(campaign.id, async action => {
      const outcome = detailInputOutcome(action, ctx.firstAction)
      const routed = ctx.extraRow ? await ctx.extraRow(action, outcome) : undefined
      if (routed !== undefined) return routed
      const place = ctx.placeRow(current, outcome.actionCode, action.resultOutput?.operationState ? null : String(action.status ?? ''))
      if (!outcome.raw.ok && place.phase) outcome.raw = { ...outcome.raw, phase: place.phase }
      // Câu 533 (Q6): dòng lỗi chưa gửi của bước mà trang chạy ngầm đang ở trang xác minh / đăng nhập là trạng thái đăng nhập, không phải lỗi
      // của block: FB04 / FB43 (data về hàng đợi, đổi trạng thái đăng nhập) thay mã block trả. Đã ghi dấu mà chưa rõ gửi chưa thì giữ mã block.
      const pageState = !outcome.raw.ok && outcome.raw.phase === 'before_send' ? ctx.pageStateOf?.(current) ?? null : null
      if (pageState && !outcome.raw.ok) outcome.raw = { ...outcome.raw, signal: { ...pageState } }
      // Dòng "lỗi" kiểu cũ (mã chung) của một bước bị ngắt từ ngoài: không phải lỗi của trang. Chưa gửi → "đã dừng" (RUN01, về hàng đợi);
      // sau dấu gửi → "bị ngắt khi đang gửi" (SYS02, đóng data, không gửi lại). Không cộng chuỗi data lỗi, không dừng chiến dịch.
      let interrupted = false
      if (!pageState && !outcome.raw.ok && ctx.interruptedRow && String(action.status ?? '') === 'lỗi'
        && (!outcome.raw.signal.errorCode || outcome.raw.signal.errorCode === 'err_undefined')
        && ctx.interruptedRow(current, [outcome.raw.signal.message ?? null, action.log ?? null])) {
        const out = interruptedOutcome(outcome.raw.phase === 'before_send' ? 'before_send' : 'in_flight', outcome.raw.signal.message ?? action.log ?? null)
        outcome.raw = { ok: false, phase: out.phase, signal: out.signal, ...(outcome.raw.data ? { data: outcome.raw.data } : {}) }
        interrupted = true
      }
      // Dấu hiệu có mặt: mã cụ thể thay mã chung / dòng chưa có mã; chính sách của mã đó giữ cách xử lý như hôm nay (V559), chỉ đổi câu.
      if (!outcome.raw.ok && ctx.signOf && !interrupted && !pageState) {
        const raw = outcome.raw
        const sign = ctx.signOf(current, outcome.actionCode, raw.phase, raw.signal.errorCode ?? null, [raw.signal.message ?? null, action.log ?? null])
        if (sign) {
          outcome.raw = { ...raw, signal: { ...raw.signal, kind: 'block', code: sign.code, errorCode: sign.code,
            ...(raw.signal.message != null ? { message: rewriteFacebookSignMessage(sign.code, raw.signal.message) } : {}) } }
        }
      }
      const screenshotId = !outcome.raw.ok ? ctx.screenshotOf?.(current) : null
      if (!outcome.raw.ok && screenshotId) outcome.raw = { ...outcome.raw, signal: { ...outcome.raw.signal, screenshotId } }
      const res = await ctx.report(place.key, outcome.actionCode, outcome.raw, outcome.actionName)
      if (!res) throw new FacebookEngineReportStop()
      if (!outcome.raw.ok) duplicateWarningAt.add(captured.length)
      const decision = res.outcomes.find(item => item.actionCode === outcome.actionCode) ?? res.outcomes[0]
      if (!decision || decision.detailId == null) return null
      return {
        id: decision.detailId, campaignId: campaign.id, accountId, inputDataId: action.inputDataId ?? detail?.id ?? null,
        actionCode: decision.actionCode, actionName: decision.actionName || action.actionName || '',
        status: (FACEBOOK_STATUS_VALUES[decision.statusCode ?? ''] ?? (decision.ok ? 'thành công' : 'thất bại')) as CampaignDetailStatus,
        errorCode: decision.errorCode, log: decision.log, data: action.data, postUrl: action.postUrl, isDelete: false,
        reportGroup: decision.reportGroup as CampaignDetail['reportGroup'], countsTowardLimit: decision.countsTowardLimit
      }
    })
    this.facebookEngineProgress.set(campaign.id, captured)
    try {
      const summary = this.createMilestoneSummary()
      for (const step of steps) {
        current = step
        if (campaign.actionId === FACEBOOK_GROUP_INVITE_ACTION_ID && step.blockName === FACEBOOK_GROUP_INVITE_ACTION_CODE
          && step.status === 'success' && !this.hasExplicitActionResult(step)) {
          await this.writeFacebookGroupInviteEngineRows(campaign, detail, accountId, step, ctx)
        } else if (this.hasExplicitActionResult(step)) {
          await this.logExplicitActionResultStep(campaign, detail, accountId, step, summary, allSteps, new Set())
        } else if (campaign.actionId === NEWSFEED_INTERACTION_ACTION_ID) {
          await this.logNewsfeedMilestoneStep(campaign, detail, accountId, step)
        } else {
          await this.logMilestonesV2(campaign, detail, accountId, allSteps, true, [], new Set(), { step, summary })
        }
      }
      return (!summary.hasFailure && !summary.hasError && summary.skippedInputNote) || null
    } finally {
      this.facebookEngineSinks.delete(campaign.id)
      this.facebookEngineProgress.delete(campaign.id)
      for (const [index, line] of captured.entries()) {
        if (line.message.startsWith('❌')) continue
        if (duplicateWarningAt.has(index) && line.message.startsWith('⚠️')) continue
        await this.logCampaignProgress(campaign, line.message, { ...line.options, engine: true })
      }
    }
  }

  /**
   * Mời vào group chạy bằng engine: block trả results theo lô (không theo khuôn actionResult); bộ cũ dựng dòng lịch sử bằng
   * processFacebookGroupInviteOutput. Engine chạy lô một người nên dựng đúng các dòng đó cho data đang chạy rồi báo lên engine qua
   * writeCampaignDetail (thử thật 17/11: thiếu đoạn này engine chốt FB45, không ghi dòng "Đã là thành viên của group" như bộ cũ).
   * Bấm gửi lỗi mà người này đã được chọn: bộ cũ trả data về hàng đợi kèm ghi chú, không ghi dòng → engine báo "chưa gửi, về hàng đợi".
   * Block không trả kết quả cho data: bộ cũ ghi dòng "lỗi" (rồi tạm dừng ngay); engine ghi dòng "lỗi" như vậy, dừng theo chuỗi lỗi.
   */
  private async writeFacebookGroupInviteEngineRows(campaign: Campaign, detail: CampaignInputData | null, accountId: number, step: RunStepV2,
    ctx: { report: (key: string, actionCode: string, raw: RawOutcome, actionName?: string) => Promise<ReportSuccess | null>
      placeRow: (step: RunStepV2 | null, actionCode: string, legacyStatus: string | null) => { key: string; phase: Phase | null } }): Promise<void> {
    if (!detail) return
    const output = (step.output ?? {}) as FacebookGroupInviteBlockOutput
    const extra = campaign.extraSettings || {}
    const groupUrl = this.firstNonEmptyString(extra.facebookGroupInviteTargetGroupUrl, extra.facebookGroupInviteTargetGroupUid)
    const groupName = this.firstNonEmptyString(extra.facebookGroupInviteTargetGroupName, groupUrl)
    const groupUid = this.firstNonEmptyString(extra.facebookGroupInviteTargetGroupUid)
    const target = this.createFacebookGroupInviteTarget(detail)
    const actionCode = FACEBOOK_GROUP_INVITE_ACTION_CODE
    const actionName = this.getAccountActionName(actionCode)
    const runId = step.runId != null ? String(step.runId) : undefined
    const rows = (Array.isArray(output.results) ? output.results : []).filter(raw => Number(raw?.inputDataId) === detail.id)
    for (const raw of rows) {
      const status = this.normalizeFacebookGroupInviteDetailStatus(raw, output)
      const message = this.getFacebookGroupInviteDetailMessage(status, raw, target, groupName)
      if (output.submitOk === false && raw.selected === true) {
        const res = await ctx.report(ctx.placeRow(step, actionCode, null).key, actionCode, { ok: false, phase: 'before_send',
          signal: { kind: 'engine', code: 'cancelled', errorCode: 'err_engine_cancelled', message } }, actionName)
        if (!res) throw new FacebookEngineReportStop()
        continue
      }
      await this.writeCampaignDetail({
        inputDataId: detail.id, campaignId: campaign.id, accountId, actionCode, actionName, status,
        errorCode: status === 'lỗi' ? 'err_undefined' : undefined, log: message,
        data: { groupUrl, groupName, groupUid, target: { inputDataId: detail.id, name: target.name, uid: target.uid, url: target.url },
          selected: raw.selected === true, submitOk: output.submitOk === true, runId, rawResult: raw as Record<string, unknown> },
        shouldCountAction: status === 'thành công' && raw.countsTowardLimit !== false
      })
    }
    if (rows.length === 0) {
      await this.writeCampaignDetail({
        inputDataId: detail.id, campaignId: campaign.id, accountId, actionCode, actionName, status: 'lỗi', errorCode: 'err_undefined',
        log: output.error || output.message || 'Workflow mời vào group không trả về kết quả target',
        data: { groupUrl, groupName, groupUid, runId }, shouldCountAction: false
      })
    }
  }

  private async runFacebookGroupInviteBatch(
    account: AutoAccount,
    campaign: Campaign,
    workflowId: number,
    batch: FacebookGroupInviteTarget[],
    actionDescriptor: CampaignActionDescriptor,
    options: {
      groupUrl: string
      groupName: string
      groupUid: string
      quotaCapacity: number
      batchIndex: number
    }
  ): Promise<FacebookGroupInviteBatchRunOutcome> {
    const automationPage = await this.getAutomationPage(account, campaign.id)
    const page = automationPage.page
    if (!page) throw new Error('Facebook - Mời vào group cần browser page')

    await this.logCampaignProgress(
      campaign,
      `▶️ Đang mời ${batch.length} bạn bè vào group "${options.groupName}"`
    )

    const abort = new AbortController()
    let accountStopReason: string | null = null
    const accountGuard = setInterval(() => {
      void (async () => {
        if (accountStopReason || abort.signal.aborted) return
        const reason = await this.getAccountRunBlockReason(account.id, 'đang chạy')
        if (reason) {
          accountStopReason = reason
          abort.abort()
        }
      })().catch(err => {
        console.error('Account run guard error:', err)
      })
    }, 5000)
    this.activeV2Aborts.set(campaign.id, abort)
    if (account.flatformType === 'zalo' && this.zaloRuntimeBlockedForRestart) abort.abort()
    if (automationPage.source === 'background') {
      this.startBackgroundPreview(account.id, campaign.id, page)
    }

    const screenshotProgressLogs: BlockScreenshotProgressLog[] = []
    const resultBoundary = new ActionResultBoundary(campaign.id, () => abort.abort())
    try {
      try {
        const variables = {
          campaignId: campaign.id,
          campaignName: campaign.name,
          accountId: account.id,
          facebookGroupInviteTargetGroupUrl: options.groupUrl,
          facebookGroupInviteTargetGroupName: options.groupName,
          facebookGroupInviteTargetGroupUid: options.groupUid,
          facebookGroupInviteQuotaCapacity: options.quotaCapacity,
          facebookGroupInviteTargets: batch.map(item => ({
            inputDataId: item.inputDataId,
            name: item.name,
            uid: item.uid,
            url: item.url,
            inputData: item.inputData
          }))
        }
        if (!await this.beginCampaignRunUnit(
          account,
          campaign,
          batch.map(item => item.inputDataId),
          { requeueRemainingOnSettle: true }
        )) {
          return { stop: true }
        }
        const runtimeHelpers = this.createBlockRuntimeHelpers(account, campaign, null, page)
        this.markCampaignRunUnitStarted(campaign.id)
        const result = await this.engineV2.run(workflowId, variables, page, {
          organizationId: campaign.organizationId ?? account.organizationId ?? null,
          accountId: account.id,
          campaignId: campaign.id,
          signal: abort.signal,
          persist: true,
          runtimeHelpers,
          onBlockScreenshot: async (request, screenshotPage) => {
            const progressLog = await this.recordBlockScreenshotEvent(account, campaign, null, request, screenshotPage)
            if (progressLog) screenshotProgressLogs.push(progressLog)
          },
          onStepProgress: (step: RunStepV2) => {
            resultBoundary.observe(step)
            try { this.mainWindow.webContents.send(IPC_EVENTS_V2.RUN_PROGRESS, { runKey: `campaign-${campaign.id}`, step }) } catch {}
          },
          onLog: (entry) => {
            try { this.mainWindow.webContents.send(IPC_EVENTS_V2.RUN_LOG, { runKey: `campaign-${campaign.id}`, ...entry }) } catch {}
          }
        })

        if (resultBoundary.error) {
          await this.logMilestonesV2(campaign, null, account.id, resultBoundary.accepted(result.steps), false, screenshotProgressLogs)
          throw resultBoundary.error
        }
        const hasContract = result.steps.some(s => s.output && ('actionResult' in s.output || 'actionResults' in s.output || ('actionCode' in s.output && 'statusCode' in s.output)))
        if (hasContract) {
          const summary = await this.logMilestonesV2(campaign, null, account.id, result.steps, result.status === 'completed', screenshotProgressLogs)
          let stop = result.status !== 'completed'
          const campaignDecision = { paused: false }
          for (const target of batch) {
            const effects = managedTargetEffects(campaign.id, target.inputDataId)
            if (!effects) throw new ResultContractError('output_invalid', actionDescriptor.code, 'batch_result_missing')
            await this.supabase.updateCampaignInputData(target.inputDataId, { status: 'hoàn thành' })
            const policyOptions: TargetErrorPolicyOptions = { targetCounter: {}, campaignDecision }
            const explicitPolicies = await this.finalizeExplicitResultPolicies(account, campaign, target.inputDataId, summary, policyOptions)
            stop ||= explicitPolicies.triggered
            if (effects.badTargetEffect === 'increment' && !explicitPolicies.coversBadTarget) {
              const handled = await this.handleCampaignBadTarget(account, campaign, target.inputDataId,
                'err_undefined', actionDescriptor.code, { message: result.error || '', runId: String(result.runId || '') }, policyOptions)
              stop ||= handled.triggered
            }
          }
          return { stop, ...(this.isCampaignPauseRequested(campaign.id) ? { paused: true } : {}) }
        }

        const pauseCancelledRun = this.isCampaignPauseRequested(campaign.id) && !accountStopReason && result.status === 'cancelled'
        if (pauseCancelledRun) return { stop: true, paused: true }
        if (accountStopReason) {
          await this.stopCampaignForAccountCondition(account, campaign, accountStopReason)
          return { stop: true }
        }

        const output = this.getFacebookGroupInviteOutput(result)
        if (result.status !== 'completed' || !output) {
          const errMsg = result.error || output?.error || 'Lỗi mời bạn bè vào group'
          return await this.handleFacebookGroupInviteBatchRuntimeError(
            account,
            campaign,
            actionDescriptor,
            errMsg,
            result.runId ? String(result.runId) : undefined,
            options
          )
        }

        return await this.processFacebookGroupInviteOutput(
          account,
          campaign,
          batch,
          actionDescriptor,
          output,
          result.runId ? String(result.runId) : undefined,
          options
        )
      } catch (err: any) {
        // Preserve a nested pause/claim failure for the outer atomic cleanup.
        if (err instanceof ResultContractError) throw err
        if (this.failedCampaignRuns.has(campaign.id) || this.attemptedRunErrorPolicies.has(campaign.id)) throw err
        if (this.isCampaignPauseRequested(campaign.id) && abort.signal.aborted && !accountStopReason) {
          return { stop: true, paused: true }
        }
        if (accountStopReason) {
          await this.stopCampaignForAccountCondition(account, campaign, accountStopReason)
          return { stop: true }
        }
        const errMsg = err?.message || String(err)
        return await this.handleFacebookGroupInviteBatchRuntimeError(
          account,
          campaign,
          actionDescriptor,
          errMsg,
          undefined,
          options
        )
      }
    } catch (error) {
      this.rememberFailedCampaignRun(account, campaign, error)
      throw error
    } finally {
      clearInterval(accountGuard)
      if (automationPage.source === 'background') {
        this.stopBackgroundPreview(account.id, campaign.id)
      }
      this.activeV2Aborts.delete(campaign.id)
      if (!this.failedCampaignRuns.has(campaign.id) && !await this.settleActiveCampaignRunUnit(account, campaign)) {
        throw new CampaignRunUnitOwnershipLostError(campaign.id)
      }
      while (!this.failedCampaignRuns.has(campaign.id) && screenshotProgressLogs.length > 0) {
        const progressLog = screenshotProgressLogs.shift()
        if (!progressLog) continue
        await this.logCampaignProgress(campaign, progressLog.storedMessage, {
          realtimeMessage: progressLog.realtimeMessage,
          realtimeAction: progressLog.action
        })
      }
    }
  }

  private getFacebookGroupInviteOutput(result: Awaited<ReturnType<WorkflowEngineV2['run']>>): FacebookGroupInviteBlockOutput | null {
    const stepOutput = [...result.steps]
      .reverse()
      .find(step => step.blockName === 'fb_group_invite' && step.status === 'success')
      ?.output as FacebookGroupInviteBlockOutput | undefined
    const output = (result.output && Object.keys(result.output).length > 0
      ? result.output
      : stepOutput) as FacebookGroupInviteBlockOutput | undefined
    if (!output || typeof output !== 'object') return null
    return output
  }

  private async handleFacebookGroupInviteBatchRuntimeError(
    account: AutoAccount,
    campaign: Campaign,
    actionDescriptor: CampaignActionDescriptor,
    message: string,
    runId: string | undefined,
    options: {
      groupUrl: string
      groupName: string
      groupUid: string
      quotaCapacity: number
      batchIndex: number
    }
  ): Promise<FacebookGroupInviteBatchRunOutcome> {
    return this.runCampaignErrorPolicy(campaign.id, async () => {
      const runtimeError = this.normalizeRuntimeError(campaign, [], message)
      await this.supabase.createCampaignDetail({
        campaignId: campaign.id,
        accountId: account.id,
        actionCode: actionDescriptor.code,
        actionName: actionDescriptor.name,
        status: 'lỗi',
        errorCode: runtimeError.errorCode,
        log: message,
        data: {
          groupUrl: options.groupUrl,
          groupName: options.groupName,
          groupUid: options.groupUid,
          batchIndex: options.batchIndex,
          runId
        },
        shouldCountAction: false
      })
      const note = message || 'Lỗi mở form mời vào group'
      await this.updateErrorPolicyCampaign(campaign, { status: 'tạm dừng', note })
      await this.logCampaignProgress(campaign, `⏸ Tạm dừng chiến dịch "${campaign.name}" vì lỗi mời vào group: ${note}`)
      return { stop: true }
    })
  }

  private async processFacebookGroupInviteOutput(
    account: AutoAccount,
    campaign: Campaign,
    batch: FacebookGroupInviteTarget[],
    actionDescriptor: CampaignActionDescriptor,
    output: FacebookGroupInviteBlockOutput,
    runId: string | undefined,
    options: {
      groupUrl: string
      groupName: string
      groupUid: string
      quotaCapacity: number
      batchIndex: number
    }
  ): Promise<FacebookGroupInviteBatchRunOutcome> {
    const targetById = new Map(batch.map(item => [item.inputDataId, item]))
    const rawResults = Array.isArray(output.results) ? output.results : []
    let processedCount = 0
    let successCount = 0
    let alreadyInvitedCount = 0
    let alreadyMemberCount = 0
    let notFoundCount = 0
    let errorCount = 0
    let retryPendingCount = 0
    let submitErrorMessage = ''
    let stop = false

    for (const raw of rawResults) {
      const inputDataId = Number(raw.inputDataId)
      if (!Number.isFinite(inputDataId)) continue
      const target = targetById.get(inputDataId)
      if (!target) continue

      const status = this.normalizeFacebookGroupInviteDetailStatus(raw, output)
      const message = this.getFacebookGroupInviteDetailMessage(status, raw, target, options.groupName)
      const shouldCountAction = status === 'thành công' && raw.countsTowardLimit !== false
      const errorCode = status === 'lỗi' ? 'err_undefined' : undefined
      const submitFailedSelected = output.submitOk === false && raw.selected === true

      if (submitFailedSelected) {
        submitErrorMessage = submitErrorMessage || message
        await this.supabase.updateCampaignInputData(inputDataId, {
          status: 'chờ xử lý',
          note: message
        })
        retryPendingCount += 1
        continue
      }

      await this.supabase.createCampaignDetail({
        inputDataId,
        campaignId: campaign.id,
        accountId: account.id,
        actionCode: actionDescriptor.code,
        actionName: actionDescriptor.name,
        status,
        errorCode,
        log: message,
        data: {
          groupUrl: options.groupUrl,
          groupName: options.groupName,
          groupUid: options.groupUid,
          target: {
            inputDataId,
            name: target.name,
            uid: target.uid,
            url: target.url
          },
          selected: raw.selected === true,
          submitOk: output.submitOk === true,
          runId,
          rawResult: raw as Record<string, unknown>
        },
        shouldCountAction
      })
      await this.supabase.updateCampaignInputData(inputDataId, {
        status: 'hoàn thành',
        dateAction: new Date().toISOString(),
        note: status === 'thành công' ? '' : message
      })

      const effects = managedTargetEffects(campaign.id, inputDataId)
      if (effects?.badTargetEffect === 'increment' && status !== 'lỗi') {
        const handled = await this.handleCampaignBadTarget(account, campaign, inputDataId,
          'err_undefined', actionDescriptor.code, { message, runId })
        stop ||= handled.triggered
      }
      processedCount += 1
      if (status === 'thành công') {
        successCount += 1
        await this.resetCampaignBadTargetCount(campaign)
      } else if (status === 'đã gửi lời mời') {
        alreadyInvitedCount += 1
        await this.resetCampaignBadTargetCount(campaign)
      } else if (status === 'đã là thành viên') {
        alreadyMemberCount += 1
        await this.resetCampaignBadTargetCount(campaign)
      } else if (status === 'không tồn tại') {
        notFoundCount += 1
        await this.resetCampaignBadTargetCount(campaign)
      } else {
        errorCount += 1
        const handled = await this.handleCampaignBadTarget(
          account,
          campaign,
          inputDataId,
          'err_undefined',
          actionDescriptor.code,
          { message, runId }
        )
        if (handled.triggered) stop = true
      }
    }

    if (processedCount === 0 && retryPendingCount === 0) {
      const message = output.error || output.message || 'Workflow mời vào group không trả về kết quả target'
      await this.handleFacebookGroupInviteBatchRuntimeError(account, campaign, actionDescriptor, message, runId, options)
      return { stop: true }
    }

    await this.logCampaignProgress(
      campaign,
      `📨 Kết quả mời vào group: tổng ${processedCount}, thành công ${successCount}, đã mời ${alreadyInvitedCount}, đã là thành viên ${alreadyMemberCount}, không tồn tại ${notFoundCount}, lỗi ${errorCount}, chờ xử lý lại ${retryPendingCount}`
    )

    if (retryPendingCount > 0 && output.submitOk === false) {
      const message = output.error || output.message || submitErrorMessage || 'Lỗi submit lời mời vào group'
      await this.updateCampaignAndBroadcast(campaign.id, { status: 'tạm dừng', note: message })
      await this.logCampaignProgress(campaign, `⏸ Tạm dừng chiến dịch "${campaign.name}" vì lỗi submit lời mời vào group: ${message}`)
      stop = true
    }

    if (output.ok === false && errorCount > 0 && !stop) {
      const message = output.error || output.message || 'Lỗi submit lời mời vào group'
      await this.updateCampaignAndBroadcast(campaign.id, { status: 'chờ xử lý', note: message })
      await this.logCampaignProgress(campaign, `❌ ${message}`)
      stop = true
    }

    return { stop }
  }

  private normalizeFacebookGroupInviteDetailStatus(
    raw: FacebookGroupInviteBlockResult,
    output: FacebookGroupInviteBlockOutput
  ): FacebookGroupInviteDetailStatus {
    const status = String(raw.status || '').trim()
    if (status === 'thành công') return 'thành công'
    if (status === 'đã gửi lời mời') return 'đã gửi lời mời'
    if (status === 'đã là thành viên') return 'đã là thành viên'
    if (status === 'không tồn tại') return 'không tồn tại'
    if (status === 'selected' && output.submitOk === true) return 'thành công'
    return 'lỗi'
  }

  private getFacebookGroupInviteDetailMessage(
    status: FacebookGroupInviteDetailStatus,
    raw: FacebookGroupInviteBlockResult,
    target: FacebookGroupInviteTarget,
    groupName: string
  ): string {
    const rawMessage = String(raw.message || raw.error || '').trim()
    if (rawMessage) return rawMessage
    if (status === 'thành công') return `Đã gửi lời mời vào group "${groupName}" cho "${target.name}"`
    if (status === 'đã gửi lời mời') return `"${target.name}" đã gửi lời mời trước đó`
    if (status === 'đã là thành viên') return `"${target.name}" đã là thành viên của group`
    if (status === 'không tồn tại') return `Không tìm thấy "${target.name}" trong form mời`
    return `Lỗi mời "${target.name}" vào group`
  }

  private shouldUseZaloShareMessageBatch(campaign: Campaign): boolean {
    return (
      campaign.extraSettings?.zaloMessageSendMode === ZALO_MESSAGE_SEND_MODE_SHARE &&
      (campaign.actionId === ZALO_MESSAGE_FRIEND_ACTION_ID || campaign.actionId === ZALO_MESSAGE_GROUP_ACTION_ID)
    )
  }

  private isFormattedContentCampaign(campaign: Campaign): boolean {
    return campaign.extraSettings?.formattedContentEnabled === true && supportsFormattedContent(campaign.actionId)
  }

  private getZaloShareMessageActionDescriptor(
    campaign: Campaign,
    actionDescriptors: CampaignActionDescriptor[]
  ): CampaignActionDescriptor {
    const actionCode = campaign.actionId === ZALO_MESSAGE_GROUP_ACTION_ID
      ? 'zalo_message_group'
      : 'zalo_message_friend'
    return actionDescriptors.find(action => action.code === actionCode) || {
      code: actionCode,
      name: this.getAccountActionName(actionCode)
    }
  }

  private async executeZaloShareMessageBatchCampaign(
    account: AutoAccount,
    campaign: Campaign,
    details: CampaignInputData[],
    executableActionDescriptors: CampaignActionDescriptor[],
    quotaActionDescriptors: CampaignActionDescriptor[],
    zaloFriendBlocklist: ZaloFriendBlocklistContext | null
  ): Promise<void> {
    if (!this.zaloRuntime) throw new Error('Zalo runtime chưa sẵn sàng')
    if (this.isServerZaloCampaign(account, campaign) && !this.running) return

    const mediaTempPaths: string[] = []
    try {
      const extra = campaign.extraSettings || {}
      const actionDescriptor = this.getZaloShareMessageActionDescriptor(campaign, executableActionDescriptors)
      const shouldCheckQuota = quotaActionDescriptors.some(action => action.code === actionDescriptor.code)
      const usesAdvancedContent = this.shouldUseAdvancedContent(campaign)

      // With no inputs, skip content/media work and fall through to the normal
      // finalizer below. It rechecks raced data, source state and user control.
      if (details.length > 0 && usesAdvancedContent) {
        const advancedContentError = this.getAdvancedContentConfigError(campaign, true)
        if (advancedContentError) {
          await this.updateCampaignAndBroadcast(campaign.id, { status: 'chờ xử lý', note: advancedContentError })
          await this.logCampaignProgress(campaign, `⚠️ ${advancedContentError}`)
          await this.releaseRunningAccount(account.id)
          return
        }
      } else if (details.length > 0) {
        const baseMessage = this.getRawCampaignContentForIndex(campaign, 0)
        if (!(this.isFormattedContentCampaign(campaign)
          ? this.getZaloOutgoingMessageText(convertHtmlToZaloMessage(baseMessage))
          : baseMessage).trim() && !(extra.imageOption !== 'none' && (campaign.images || []).some(item => this.hasDeclaredMediaSource(item)))) {
          const note = 'Vui lòng nhập nội dung hoặc chọn media để gửi Zalo'
          await this.updateCampaignAndBroadcast(campaign.id, { status: 'chờ xử lý', note })
          await this.logCampaignProgress(campaign, `⚠️ ${note}`)
          await this.releaseRunningAccount(account.id)
          return
        }
      }

      let zaloFriendBlocklistSkippedCount = 0
      if (zaloFriendBlocklist && campaign.actionId === ZALO_MESSAGE_FRIEND_ACTION_ID) {
        const scheduleNow = details.some(detail =>
          detail.status === 'chờ xử lý' && Boolean(detail.schedule)
        )
          ? await this.getDatabaseBusinessNow()
          : null
        const remainingDetails: CampaignInputData[] = []
        for (const detail of details) {
          if (this.isServerZaloCampaign(account, campaign) && !this.running) return
          if (
            detail.status === 'chờ xử lý' &&
            (!detail.schedule || !scheduleNow || !this.getFutureInputSchedule(detail, scheduleNow)) &&
            this.isZaloFriendBlockedByBlocklist(campaign, detail, zaloFriendBlocklist)
          ) {
            await this.markZaloFriendBlocklistSkipped(campaign, detail, zaloFriendBlocklist, { logProgress: false })
            zaloFriendBlocklistSkippedCount += 1
            continue
          }
          remainingDetails.push(detail)
        }
        details = remainingDetails
      }

      const limitConfig = extra.actionLimits
      let stoppedBeforeCompletion = false
      let earliestFutureInputSchedule: Date | null = null
      let index = 0

      while (index < details.length) {
        if (this.isServerZaloCampaign(account, campaign) && !this.running) return
        if (await this.stopCampaignAtRunBoundaryIfNeeded(account, campaign)) {
          return
        }
        // Zalo forwarding is atomic per batch. A batch that already entered the
        // API may finish, but no new batch may be assembled after hard end.
        if (await this.finalizeDataGroupCampaignAtHardEnd(campaign)) {
          await this.releaseRunningAccount(account.id)
          return
        }
        if (this.isServerZaloCampaign(account, campaign) && !this.running) return

        const loopRuntimeStopReason = this.getZaloRuntimeStopReason(campaign.id)
        if (loopRuntimeStopReason) {
          if (this.isZaloRuntimeWriteBarrierActive(campaign.id)) return
          stoppedBeforeCompletion = true
          await this.updateCampaignAndBroadcast(campaign.id, {
            status: 'chờ xử lý',
            note: this.getZaloRuntimeCampaignStopNote(loopRuntimeStopReason)
          })
          break
        }
        const serverBoundary = await this.getServerZaloBoundaryReason(account, campaign)
        const cur = serverBoundary.paused ? null : await this.supabase.getCampaign(campaign.id)
        if (this.isServerZaloCampaign(account, campaign) && !this.running) return
        if (
          serverBoundary.paused ||
          this.isCampaignPauseRequested(campaign.id) ||
          (cur && cur.status === 'tạm dừng')
        ) {
          await this.completePauseAtBoundary(account, campaign)
          return
        }

        const accountBlockReason = this.isServerZaloCampaign(account, campaign)
          ? serverBoundary.hardStopReason
          : await this.getAccountRunBlockReason(account.id, 'đang chạy')
        if (this.isServerZaloCampaign(account, campaign) && !this.running) return
        if (accountBlockReason) {
          stoppedBeforeCompletion = true
          await this.stopCampaignForAccountCondition(account, campaign, accountBlockReason)
          await this.releaseRunningAccount(account.id)
          return
        }

        const capacity = await this.getZaloShareMessageBatchCapacity(
          account,
          campaign,
          actionDescriptor,
          shouldCheckQuota,
          limitConfig
        )
        if (this.isServerZaloCampaign(account, campaign) && !this.running) return
        if (!capacity.ok || capacity.capacity < 1) {
          stoppedBeforeCompletion = true
          await this.handleLimitStatus(account, campaign, capacity.limitStatus || {
            ok: false,
            actionCode: actionDescriptor.code,
            actionName: actionDescriptor.name,
            reason: `Hành động "${actionDescriptor.name}" đang đạt giới hạn`
          })
          break
        }

        const batchCandidates: CampaignInputData[] = []
        const batch: ZaloShareMessageTarget[] = []
        const invalidBatchTargets: CampaignInputData[] = []

        while (index < details.length && batchCandidates.length < capacity.capacity) {
          if (this.isServerZaloCampaign(account, campaign) && !this.running) return
          if (await this.stopCampaignAtRunBoundaryIfNeeded(account, campaign)) {
            return
          }
          // Target resolution can take long enough to cross the boundary. Stop
          // building the batch before resolving or reserving another target.
          const targetBusinessNow = this.requiresDataGroupHardEndCheck(campaign)
            ? await this.getDatabaseBusinessNow()
            : undefined
          if (await this.finalizeDataGroupCampaignAtHardEnd(campaign, targetBusinessNow)) {
            await this.releaseRunningAccount(account.id)
            return
          }
          if (this.isServerZaloCampaign(account, campaign) && !this.running) return
          if (this.getZaloRuntimeStopReason(campaign.id)) {
            stoppedBeforeCompletion = true
            break
          }
          const detail = details[index]
          index += 1

          if (detail.status !== 'chờ xử lý') continue
          const inputScheduleNow = detail.schedule
            ? targetBusinessNow || await this.getDatabaseBusinessNow()
            : null
          const futureSchedule = inputScheduleNow
            ? this.getFutureInputSchedule(detail, inputScheduleNow)
            : null
          if (futureSchedule) {
            if (!earliestFutureInputSchedule || futureSchedule.getTime() < earliestFutureInputSchedule.getTime()) {
              earliestFutureInputSchedule = futureSchedule
            }
            continue
          }

          // V666: bước lọc đầu tiên (danh sách / Nhóm data / chiến dịch đã gửi) như đường gửi từng data: data bị loại không đọc hồ sơ Zalo.
          if (hasSendExclusionPrecheck(campaign.actionId, campaign.extraSettings ?? {}, account.id) &&
            await this.precheckSendExclusion(account, campaign, detail)) {
            if (this.isServerZaloCampaign(account, campaign) && !this.running) return
            continue
          }

          if (this.isZaloFriendBlockedByBlocklist(campaign, detail, zaloFriendBlocklist)) {
            if (this.isServerZaloCampaign(account, campaign) && !this.running) return
            await this.markZaloFriendBlocklistSkipped(campaign, detail, zaloFriendBlocklist!, { logProgress: false })
            zaloFriendBlocklistSkippedCount += 1
            continue
          }

          batchCandidates.push(detail)
        }

        this.sendExclusionLabels.delete(campaign.id)
        const optOutContexts = new Map<number, ZaloMessageOptOutRuntimeContext>()
        const optOutAllowedCandidates: CampaignInputData[] = []
        try {
          for (const candidate of batchCandidates) {
            const context = await this.preflightZaloMessageOptOut(account, campaign, candidate, true)
            optOutContexts.set(candidate.id, context)
            if (!context.blocked) optOutAllowedCandidates.push(candidate)
          }
        } catch (err) {
          if (!(err instanceof SendExclusionCheckUnavailableError)) throw err
          // Lô chưa nhận data nào: giữ nguyên, nhả lượt như bước kiểm gửi lặp; lượt sau thử lại.
          await this.releaseClaimedCampaignPreflight(account, campaign, SEND_EXCLUSION_RETRY_NOTE)
          await this.logCampaignProgress(campaign, `⚠️ ${SEND_EXCLUSION_RETRY_NOTE}`).catch(() => {})
          return
        }

        let allowedBatchCandidateIds = new Set(optOutAllowedCandidates.map(detail => detail.id))
        if (optOutAllowedCandidates.length > 0 && isRecentDeliveryCooldownEnabled(campaign.actionId, campaign.extraSettings)) {
          try {
            const cooldown = await this.applyRecentDeliveryCooldown(
              account,
              campaign,
              optOutAllowedCandidates.map(detail => detail.id)
            )
            allowedBatchCandidateIds = cooldown.allowedInputDataIds
            for (const candidate of batchCandidates) {
              if (cooldown.pausedInputDataIds.has(candidate.id)) candidate.status = 'tạm dừng'
            }
            await this.logRecentDeliveryCooldownPauses(campaign, batchCandidates, cooldown)
          } catch (err) {
            const message = `Không thể kiểm tra giới hạn gửi/đăng lặp; chiến dịch sẽ tự thử lại: ${getErrorMessage(err) || 'Lỗi không xác định'}`
            await this.releaseClaimedCampaignPreflight(account, campaign, message)
            await this.logCampaignProgress(campaign, `⚠️ ${message}`).catch(() => {})
            return
          }
        }

        for (const detail of batchCandidates) {
          if (!allowedBatchCandidateIds.has(detail.id)) continue

          const target = this.createZaloShareMessageTarget(campaign, detail)
          if (!target) {
            invalidBatchTargets.push(detail)
            continue
          }
          if (campaign.actionId === ZALO_MESSAGE_FRIEND_ACTION_ID) {
            const resolvedTarget = optOutContexts.get(detail.id)?.target ||
              await this.resolveZaloFriendMessageTarget(account, target.target)
            if (this.getZaloRuntimeStopReason(campaign.id)) {
              stoppedBeforeCompletion = true
              break
            }
            if (this.isServerZaloCampaign(account, campaign) && !this.running) return
            await this.upsertZaloResolvedProfileTarget(account, resolvedTarget, campaign.actionId)
            if (this.getZaloRuntimeStopReason(campaign.id)) {
              stoppedBeforeCompletion = true
              break
            }
            batch.push({ ...target, target: resolvedTarget })
          } else {
            batch.push(target)
          }
        }

        const batchBuildStopReason = this.getZaloRuntimeStopReason(campaign.id)
        if (batchBuildStopReason) {
          if (this.isZaloRuntimeWriteBarrierActive(campaign.id)) return
          await this.updateCampaignAndBroadcast(campaign.id, {
            status: 'chờ xử lý',
            note: this.getZaloRuntimeCampaignStopNote(batchBuildStopReason)
          })
          break
        }

        if (batch.length === 0 && invalidBatchTargets.length === 0) continue

        // Allocate only after this batch owns its unit. Media/AI run after the RPC commits.
        if (await this.finalizeDataGroupCampaignAtHardEnd(campaign)) {
          await this.releaseRunningAccount(account.id)
          return
        }
        if (!await this.beginCampaignRunUnit(
          account,
          campaign,
          [
            ...batch.map(item => item.detail.id),
            ...invalidBatchTargets.map(detail => detail.id)
          ]
        )) return
        const claimedBatchStopReason = this.getZaloRuntimeStopReason(campaign.id)
        if (claimedBatchStopReason) {
          if (this.isZaloRuntimeWriteBarrierActive(campaign.id)) return
          await this.settleZaloShareBatchRuntimeStop(
            [...batch.map(item => item.detail), ...invalidBatchTargets],
            new Set(),
            claimedBatchStopReason
          )
          stoppedBeforeCompletion = true
        }
        if (stoppedBeforeCompletion) {
          const prepareStopReason = this.getZaloRuntimeStopReason(campaign.id)
          if (prepareStopReason) {
            if (this.isZaloRuntimeWriteBarrierActive(campaign.id)) return
            await this.updateCampaignAndBroadcast(campaign.id, {
              status: 'chờ xử lý',
              note: this.getZaloRuntimeCampaignStopNote(prepareStopReason)
            })
          }
          if (!await this.settleActiveCampaignRunUnit(account, campaign)) return
          break
        }
        let batchHardStopReason: string | null = null
        let batchControlGuard: ReturnType<typeof setInterval> | null = null
        if (this.isServerZaloCampaign(account, campaign)) {
          let batchControlCheckInFlight = false
          batchControlGuard = setInterval(() => {
            if (batchControlCheckInFlight) return
            batchControlCheckInFlight = true
            void this.supabase.getZaloServerRunControlState(campaign.id, account.id)
              .then(control => {
                if (this.isServerZaloBoundaryRequested(
                  control.campaignStatus,
                  control.accountStatus,
                  control.hardStopReason
                )) {
                  this.latchServerZaloPause(campaign.id, control.campaignStatus, control.accountStatus)
                } else if (control.hardStopReason) {
                  batchHardStopReason = this.getServerZaloHardStopMessage(control.hardStopReason)
                }
              })
              .catch(err => console.error('Zalo Server batch control guard error:', err))
              .finally(() => { batchControlCheckInFlight = false })
          }, 5000)
        }
        let requeueEmptyBatch = false
        let batchResult: ZaloShareMessageBatchResult = {
          stopAfterBatch: false,
          pauseAfterBatch: false,
          stopNote: null
        }
        try {
          const prepared = batch.length > 0 ? await this.prepareSelectedCampaignContent(
            account, campaign, actionDescriptor.code, null, async variant => ({
              content: await this.getZaloShareMessageForBatch(account, campaign, variant.content, variant.media.length > 0),
              media: variant.media
            }), 'main', mediaTempPaths
          ) : { content: '' as ZaloOutgoingText, media: [] as string[] }
          const message = prepared.content
          const batchAttachments = prepared.media
          if (batch.length > 0 && !this.getZaloOutgoingMessageText(message).trim() && batchAttachments.length === 0) {
            requeueEmptyBatch = true
            batchResult = { stopAfterBatch: true, pauseAfterBatch: false,
              stopNote: 'Vui lòng nhập nội dung hoặc chọn media để gửi Zalo' }
            await this.logCampaignProgress(campaign, `⚠️ ${batchResult.stopNote}`)
          } else batchResult = await this.processZaloShareMessageBatch(
            account,
            campaign,
            batch,
            invalidBatchTargets,
            actionDescriptor,
            message,
            batchAttachments,
            optOutContexts
          )
        } finally {
          this.sendExclusionLabels.delete(campaign.id)
          if (batchControlGuard) clearInterval(batchControlGuard)
        }
        if (!await this.settleActiveCampaignRunUnit(account, campaign, requeueEmptyBatch ? true : undefined)) return
        if (this.isCampaignPauseRequested(campaign.id)) {
          await this.completePauseAtBoundary(account, campaign, batchResult.stopNote ?? undefined)
          return
        }
        const postBatchControl = await this.getServerZaloBoundaryReason(account, campaign)
        if (postBatchControl.paused) {
          await this.completePauseAtBoundary(account, campaign, batchResult.stopNote ?? undefined)
          return
        }
        if (batchHardStopReason || postBatchControl.hardStopReason) {
          stoppedBeforeCompletion = true
          await this.stopCampaignForAccountCondition(
            account,
            campaign,
            batchHardStopReason || postBatchControl.hardStopReason || 'Trạng thái Zalo Server không còn hợp lệ',
            batchResult.stopNote ?? undefined
          )
          break
        }
        const processedStopReason = this.getZaloRuntimeStopReason(campaign.id)
        if (batchResult.stopAfterBatch || processedStopReason) {
          if (processedStopReason && this.isZaloRuntimeWriteBarrierActive(campaign.id)) return
          stoppedBeforeCompletion = true
          if (processedStopReason) {
            if (this.isCampaignPauseRequested(campaign.id)) {
              await this.completePauseAtBoundary(account, campaign)
              return
            }
            await this.updateRunningCampaignAndBroadcast(campaign.id, {
              status: 'chờ xử lý',
              note: this.getZaloRuntimeCampaignStopNote(processedStopReason)
            })
            if (this.isCampaignPauseRequested(campaign.id)) {
              await this.completePauseAtBoundary(account, campaign)
              return
            }
          } else {
            if (this.isCampaignPauseRequested(campaign.id)) {
              await this.completePauseAtBoundary(account, campaign, batchResult.stopNote ?? undefined)
              return
            }
            const stopStatus = batchResult.pauseAfterBatch ? 'tạm dừng' : 'chờ xử lý'
            await this.updateRunningCampaignAndBroadcast(campaign.id, {
              status: stopStatus,
              note: batchResult.stopNote || 'Chiến dịch đã dừng sau batch để chờ kiểm tra lại'
            })
            if (this.isCampaignPauseRequested(campaign.id)) {
              await this.completePauseAtBoundary(account, campaign, batchResult.stopNote ?? undefined)
              return
            }
          }
          break
        }

        if (
          index < details.length &&
          await this.stopCampaignAtRunBoundaryIfNeeded(account, campaign)
        ) {
          return
        }

        // The current batch has been fully recorded. Check hard end before a
        // delay or the next batch so no later target starts past the boundary.
        if (await this.finalizeDataGroupCampaignAtHardEnd(campaign)) {
          await this.releaseRunningAccount(account.id)
          return
        }

        if (index < details.length) {
          const sleepTime = this.getEffectiveSleepBetweenActions(account, limitConfig)
          if (sleepTime > 0) {
            const sleepResult = await this.sleepBetweenTargets(campaign, sleepTime, account)
            if (sleepResult.status === 'paused') {
              await this.completePauseAtBoundary(account, campaign)
              return
            }
            if (sleepResult.status === 'hard-stop') {
              await this.stopCampaignForAccountCondition(account, campaign, sleepResult.reason)
              await this.releaseRunningAccount(account.id)
              return
            }
            if (sleepResult.status === 'boundary') {
              return
            }
            if (sleepResult.status === 'stopped') return
          }
        }
      }

      if (zaloFriendBlocklistSkippedCount > 0) {
        await this.logCampaignProgress(campaign, `🚫 Đã bỏ qua ${zaloFriendBlocklistSkippedCount} bạn bè Zalo trong danh sách không gửi tin`)
      }
      if (!stoppedBeforeCompletion) {
        if (earliestFutureInputSchedule) {
          await this.deferCampaignUntilFutureInput(campaign, earliestFutureInputSchedule)
        } else {
          await this.handleCampaignCompletion(campaign)
        }
      }
      await this.releaseRunningAccount(account.id)
      if (!this.isServerZaloCampaign(account, campaign) && this.isCampaignPauseRequested(campaign.id)) {
        await this.completeReleasedDesktopCampaignPause(campaign)
      }
    } catch (err) {
      if (this.isCampaignMediaResolveError(err)) {
        await this.pauseCampaignForMediaError(campaign, null, err)
        await this.releaseRunningAccount(account.id)
        return
      }
      throw err
    } finally {
      this.cleanupCampaignMediaTempFiles(mediaTempPaths)
    }
  }

  private async getZaloShareMessageBatchCapacity(
    account: AutoAccount,
    campaign: Campaign,
    actionDescriptor: CampaignActionDescriptor,
    shouldCheckQuota: boolean,
    limitConfig?: CampaignActionLimitSettings
  ): Promise<ZaloShareMessageCapacity> {
    const disabledStatus = await this.supabase.getAccountActionDisabledStatus(
      account.id,
      actionDescriptor.code,
      actionDescriptor.name
    )
    if (!disabledStatus.ok) return { ok: false, capacity: 0, limitStatus: disabledStatus }
    if (!shouldCheckQuota) return { ok: true, capacity: ZALO_SHARE_MESSAGE_BATCH_SIZE }

    const entitlements = await loadCurrentUserEffectiveEntitlements()
    const actionLimitConfig = this.getActionLimitConfig(actionDescriptor.code, limitConfig, account, entitlements)
    const limitStatus = await this.supabase.getAccountRateLimitStatus(
      account.id,
      actionDescriptor.code,
      actionDescriptor.name,
      actionLimitConfig
    )
    if (!limitStatus.ok) return { ok: false, capacity: 0, limitStatus }

    const dailyLimit = limitStatus.dailyLimit ?? actionLimitConfig?.dailyLimit ?? 30
    const dailyActionCount = limitStatus.dailyActionCount ?? 0
    const windowLimit = limitStatus.windowLimit ?? actionLimitConfig?.rateLimitCount ?? 9
    const windowActionCount = limitStatus.windowActionCount ?? 0
    const dailyRemaining = Math.max(0, dailyLimit - dailyActionCount)
    const windowRemaining = Math.max(0, windowLimit - windowActionCount)
    const capacity = Math.min(ZALO_SHARE_MESSAGE_BATCH_SIZE, dailyRemaining, windowRemaining)

    if (capacity < 1) {
      return {
        ok: false,
        capacity: 0,
        limitStatus: {
          ok: false,
          actionCode: actionDescriptor.code,
          actionName: actionDescriptor.name,
          currentCount: Math.max(dailyActionCount, windowActionCount),
          limit: Math.min(dailyLimit, windowLimit),
          dailyActionCount,
          dailyLimit,
          windowActionCount,
          windowLimit,
          windowMinutes: limitStatus.windowMinutes,
          reason: `Hành động "${actionDescriptor.name}" không còn quota để gửi batch`
        }
      }
    }

    return { ok: true, capacity }
  }

  private async getZaloShareMessageForBatch(
    account: AutoAccount,
    campaign: Campaign,
    message: string,
    hasMedia = false
  ): Promise<ZaloOutgoingText> {
    const render = (spin: (text: string) => string): ZaloOutgoingText => this.isFormattedContentCampaign(campaign)
      ? convertHtmlToZaloMessage(transformFormattedContentText(message, spin))
      : spin(message)
    let original = render(text => this.renderSpinContent(text))
    if (!hasMedia && !this.getZaloOutgoingMessageText(original).trim()) {
      original = render(renderContentSpinNonEmpty)
    }
    if (typeof original !== 'string') return original
    const content = original.trim()
    if (campaign.extraSettings?.rewriteContentEachRun !== true || !content) {
      return original
    }

    try {
      const result = await callAiUsing(ZALO_MESSAGE_REWRITE_AI_CODE, {
        content,
        question: content,
        source: 'aka_agent'
      }, {
        organizationId: campaign.organizationId ?? account.organizationId ?? null,
        accountId: account.id,
        campaignId: campaign.id
      })

      if (!result.ok) {
        throw new Error(result.error || 'AI lỗi')
      }

      const rewritten = String(result.content || '').trim()
      if (!rewritten) {
        throw new Error('AI trả về nội dung không hợp lệ.')
      }
      return rewritten
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err)
      console.warn('[CampaignScheduler] Zalo share AI rewrite failed, using original content', {
        campaignId: campaign.id,
        accountId: account.id,
        message
      })
      return original
    }
  }

  private createZaloShareMessageTarget(
    campaign: Campaign,
    detail: CampaignInputData
  ): ZaloShareMessageTarget | null {
    const threadId = this.getZaloShareMessageThreadId(campaign, detail)
    if (!threadId) return null
    const inputData = this.buildZaloShareInputData(detail)
    const target = this.normalizeZaloTargetFromInputData(
      threadId,
      detail.name,
      inputData,
      campaign.actionId === ZALO_MESSAGE_GROUP_ACTION_ID ? { type: 'group' } : undefined,
      campaign.actionId !== ZALO_MESSAGE_GROUP_ACTION_ID
    )
    return { detail, target, threadId, inputData }
  }

  private getZaloShareMessageThreadId(campaign: Campaign, detail: CampaignInputData): string {
    const raw = this.firstNonEmptyString(detail.uid)
    return campaign.actionId === ZALO_MESSAGE_GROUP_ACTION_ID
      ? raw.replace(/^g/i, '')
      : raw
  }

  private buildZaloShareInputData(detail: CampaignInputData): Record<string, unknown> {
    return {
      id: detail.id,
      name: detail.name || '',
      phone: detail.phone || '',
      uid: detail.uid || '',
      email: detail.email || '',
      info1: detail.info1 || '',
      info2: detail.info2 || '',
      info3: detail.info3 || '',
      info4: detail.info4 || '',
      info5: detail.info5 || ''
    }
  }

  private async processZaloShareMessageBatch(
    account: AutoAccount,
    campaign: Campaign,
    batch: ZaloShareMessageTarget[],
    invalidTargets: CampaignInputData[],
    actionDescriptor: CampaignActionDescriptor,
    message: ZaloOutgoingText,
    attachments: string[],
    optOutContexts: ReadonlyMap<number, ZaloMessageOptOutRuntimeContext>
  ): Promise<ZaloShareMessageBatchResult> {
    if (!this.zaloRuntime) throw new Error('Zalo runtime chưa sẵn sàng')
    const claimedDetails = [...batch.map(item => item.detail), ...invalidTargets]
    const progressLogs = new Set<string>()
    const initialStopReason = this.getZaloRuntimeStopReason(campaign.id)
    if (initialStopReason) {
      await this.settleZaloShareBatchRuntimeStop(claimedDetails, new Set(), initialStopReason)
      return { stopAfterBatch: true, pauseAfterBatch: false, stopNote: null }
    }

    const isGroup = campaign.actionId === ZALO_MESSAGE_GROUP_ACTION_ID
    const trimmedMessage = this.getZaloOutgoingMessageText(message).trim()
    const mediaFailures = new Map<number, unknown>()
    const engagementByInput = new Map<number, Awaited<ReturnType<typeof beginCampaignEngagementSend>>>()
    if (!isGroup) for (const item of batch) engagementByInput.set(item.detail.id, beginCampaignEngagementSend({ ...account, zaloUid: this.zaloRuntime.getCachedOwnUid?.(account.id) || account.zaloUid }, item.threadId))
    // Đồng bộ trạng thái tin nhắn Zalo (độc lập với theo dõi tương tác): một lần gửi cho mỗi người nhận, không áp cho group.
    const statusSendByInput = new Map<number, ZaloMessageStatusSend>()
    if (!isGroup) for (const item of batch) {
      const statusSend = beginZaloMessageStatusSend(account, this.zaloRuntime.getCachedOwnUid?.(account.id), item.threadId, 'message')
      if (statusSend) statusSendByInput.set(item.detail.id, statusSend)
    }
    const mediaResponses = new Map<number, unknown>()
    const startedInputDataIds = new Set<number>()
    const recordedMediaTimeouts = new Set<number>()
    let mediaSuccessSinceTimeout = false
    let stopAfterBatch = false
    let stopNote: string | null = null
    let shareSuccessCount = 0
    let shareFailCount = 0

    try {
      if (attachments.length > 0) {
        for (const item of batch) {
          const beforeSendStopReason = this.getZaloRuntimeStopReason(campaign.id)
          if (beforeSendStopReason) {
            await this.settleZaloShareBatchRuntimeStop(claimedDetails, startedInputDataIds, beforeSendStopReason)
            return { stopAfterBatch: true, pauseAfterBatch: false, stopNote: null }
          }

          this.markCampaignRunUnitStarted(campaign.id, [item.detail.id])
          startedInputDataIds.add(item.detail.id)
          let response: unknown = null
          let sendError: unknown = null
          try {
            const engagement=engagementByInput.get(item.detail.id)
            if (engagement) engagement.sentAt=new Date().toISOString()
            statusSendByInput.get(item.detail.id)?.markSending()
            response = isGroup
              ? await this.zaloRuntime.sendMessageToGroup(account.id, item.threadId, '', attachments, true)
              : await this.zaloRuntime.sendMessageToUser(account.id, item.threadId, '', attachments, true)
          } catch (err) {
            sendError = err
          }

          // The request may have reached Zalo even when shutdown/mode-change won
          // the race with its response. Do not derive a success/error detail or
          // start another API call from this obsolete runtime.
          const afterSendStopReason = this.getZaloRuntimeStopReason(campaign.id)
          if (afterSendStopReason) {
            await this.settleZaloShareBatchRuntimeStop(claimedDetails, startedInputDataIds, afterSendStopReason)
            return { stopAfterBatch: true, pauseAfterBatch: false, stopNote: null }
          }

          if (sendError) {
            mediaFailures.set(item.detail.id, sendError)
            const code = this.getZaloErrorCode(sendError)
            if (code === CAMPAIGN_MEDIA_TIMEOUT_CODE || code === 'command_result_unknown') {
              if (mediaSuccessSinceTimeout) {
                await this.resetCampaignBadTargetCount(campaign, true)
              }
              const actionDetail = await this.createZaloErrorDetail(account, campaign, sendError,
                actionDescriptor.code, actionDescriptor.name,
                { target: item.target, threadId: item.threadId, attachments, inputData: item.inputData, sendMode: 'share_media' })
              const created = await this.recordZaloShareActionDetail(campaign, item.detail, account.id, actionDetail, progressLogs,
                { badTargetResetBefore: mediaSuccessSinceTimeout })
              const timeoutEffects = managedTargetEffects(campaign.id, item.detail.id)
              if (timeoutEffects ? timeoutEffects.badTargetEffect === 'increment' : actionDetail.countsTowardBadTarget !== false) mediaSuccessSinceTimeout = false
              await this.updateZaloShareInputStatus(item.detail, actionDetail, optOutContexts.get(item.detail.id))
              recordedMediaTimeouts.add(item.detail.id)
              shareFailCount += 1
              const status = this.normalizeZaloDetailStatus(created?.status || actionDetail.status)
              if (actionDetail.countsTowardBadTarget !== false && (status === 'thất bại' || status === 'lỗi')) {
                const handled = await this.handleCampaignBadTarget(account, campaign, item.detail.id,
                  'err_undefined', actionDescriptor.code, { message: actionDetail.log, thresholdReason: actionDetail.log })
                if (handled.triggered) {
                  stopAfterBatch = true
                  stopNote = handled.message
                }
              }
              if (actionDetail.stopAfterTarget) {
                stopAfterBatch = true
                stopNote ??= actionDetail.pendingNote || actionDetail.log || null
              }
              if (stopAfterBatch) break
            }
          } else {
            mediaResponses.set(item.detail.id, response)
            mediaSuccessSinceTimeout = true
          }

          const afterMediaDetailStopReason = this.getZaloRuntimeStopReason(campaign.id)
          if (afterMediaDetailStopReason) {
            await this.settleZaloShareBatchRuntimeStop(claimedDetails, startedInputDataIds, afterMediaDetailStopReason)
            return { stopAfterBatch: true, pauseAfterBatch: false, stopNote: null }
          }
        }
      }

      if (recordedMediaTimeouts.size > 0 && mediaSuccessSinceTimeout) {
        await this.resetCampaignBadTargetCount(campaign, true)
      }
      // Keep the stop already applied at the media boundary separate from
      // policies selected during summary. Earlier failures still need details,
      // but must not apply another policy or overwrite that stop/count/reason.
      const stoppedDuringMedia = stopAfterBatch
      const processedBatch = stopAfterBatch ? batch.filter(item => startedInputDataIds.has(item.detail.id)) : batch
      const processedInvalidTargets = stopAfterBatch ? [] : invalidTargets
      if (stopAfterBatch) {
        for (const detail of claimedDetails) {
          if (!startedInputDataIds.has(detail.id)) {
            await this.supabase.updateCampaignInputData(detail.id, { status: 'chờ xử lý' })
          }
        }
      }
      let forwardResult: ZaloForwardMessageResult | null = null
      let forwardError: unknown = null
      const textBatch = processedBatch.filter(item => !mediaFailures.has(item.detail.id))
      if (trimmedMessage && textBatch.length > 0 && stopAfterBatch) {
        forwardError = new Error('Chiến dịch đã dừng theo policy khi gửi media; chưa chia sẻ phần nội dung.')
      } else if (trimmedMessage && textBatch.length > 0) {
        const beforeForwardStopReason = this.getZaloRuntimeStopReason(campaign.id)
        if (beforeForwardStopReason) {
          await this.settleZaloShareBatchRuntimeStop(claimedDetails, startedInputDataIds, beforeForwardStopReason)
          return { stopAfterBatch: true, pauseAfterBatch: false, stopNote: null }
        }
        this.markCampaignRunUnitStarted(campaign.id, textBatch.map(item => item.detail.id))
        textBatch.forEach(item => startedInputDataIds.add(item.detail.id))
        try {
          const sentAt=new Date().toISOString()
          if (!attachments.length) for (const item of textBatch) { const engagement=engagementByInput.get(item.detail.id); if (engagement) engagement.sentAt=sentAt }
          if (!attachments.length) for (const item of textBatch) statusSendByInput.get(item.detail.id)?.markSending()
          forwardResult = isGroup
            ? await this.zaloRuntime.forwardMessageToGroups(account.id, textBatch.map(item => item.threadId), message)
            : await this.zaloRuntime.forwardMessageToUsers(account.id, textBatch.map(item => item.threadId), message)
        } catch (err) {
          forwardError = err
        }

        const afterForwardStopReason = this.getZaloRuntimeStopReason(campaign.id)
        if (afterForwardStopReason) {
          await this.settleZaloShareBatchRuntimeStop(claimedDetails, startedInputDataIds, afterForwardStopReason)
          return { stopAfterBatch: true, pauseAfterBatch: false, stopNote: null }
        }
      }

      const badTargetFailures: ZaloShareMessageBadTargetFailure[] = []
      let managedBadTargetStopped = stoppedDuringMedia
      const batchHasSuccessfulTarget = processedBatch.some(item => {
        if (mediaFailures.has(item.detail.id)) return false
        if (mediaResponses.has(item.detail.id)) return true
        if (!trimmedMessage) return true
        return this.findZaloForwardTargetResult(forwardResult, item.threadId)?.ok === true
      })
      const checkManagedBadTarget = async (inputId: number, actionDetail: ZaloActionDetailOutput): Promise<void> => {
        if (!managesActionResult(campaign.id) || batchHasSuccessfulTarget || managedBadTargetStopped
          || managedTargetEffects(campaign.id, inputId)?.badTargetEffect !== 'increment') return
        const handled = await this.handleCampaignBadTarget(account, campaign, inputId, 'err_undefined',
          actionDetail.actionCode || actionDescriptor.code, { message: actionDetail.log, thresholdReason: actionDetail.log })
        if (handled.triggered) {
          managedBadTargetStopped = true
          stopAfterBatch = true
          stopNote = handled.message
        }
      }
      const batchPolicyInputDataId = batchHasSuccessfulTarget || stoppedDuringMedia
        ? null
        : await this.selectZaloForwardBatchPolicyInputDataId(
          campaign.id,
          actionDescriptor.code,
          [
            ...processedInvalidTargets.map(detail => ({ inputDataId: detail.id, errorCode: '114' })),
            ...processedBatch.flatMap(item => {
              if (recordedMediaTimeouts.has(item.detail.id)) return []
              const mediaFailure = mediaFailures.get(item.detail.id)
              if (mediaFailure) {
                return [{ inputDataId: item.detail.id, errorCode: this.getZaloErrorCode(mediaFailure) }]
              }
              if (forwardError) {
                return [{ inputDataId: item.detail.id, errorCode: this.getZaloErrorCode(forwardError) }]
              }
              if (!trimmedMessage) return []
              const result = this.findZaloForwardTargetResult(forwardResult, item.threadId)
              if (result?.ok) return []
              return [{ inputDataId: item.detail.id, errorCode: result?.errorCode || null }]
            })
          ]
        )

      const invalidTargetPolicy = processedInvalidTargets.length > 0
        ? await this.supabase.getZaloErrorPolicyByCode('114', actionDescriptor.code)
        : null
      const invalidTargetMessage = isGroup ? 'ID group Zalo không hợp lệ' : 'UID bạn bè Zalo không hợp lệ'
      for (const detail of processedInvalidTargets) {
        const beforeDetailStopReason = this.getZaloRuntimeStopReason(campaign.id)
        if (beforeDetailStopReason) {
          await this.settleZaloShareBatchRuntimeStop(claimedDetails, startedInputDataIds, beforeDetailStopReason)
          return { stopAfterBatch: true, pauseAfterBatch: false, stopNote: null }
        }
        const policyHandling: ZaloFailurePolicyHandling = batchHasSuccessfulTarget
          ? 'target-only'
          : detail.id === batchPolicyInputDataId
            ? 'full'
            : 'batch-followup'
        const actionDetail = await this.createZaloPolicyDetailFromCode(
          account,
          campaign,
          invalidTargetPolicy,
          invalidTargetMessage,
          actionDescriptor.code,
          actionDescriptor.name,
          '114',
          { inputData: this.buildZaloShareInputData(detail) },
          { policyHandling }
        )
        const created = await this.recordZaloShareActionDetail(campaign, detail, account.id, actionDetail, progressLogs,
          { badTargetIncrementSuppressed: managedBadTargetStopped })
        await checkManagedBadTarget(detail.id, actionDetail)
        await this.updateZaloShareInputStatus(detail, actionDetail, optOutContexts.get(detail.id))
        // Validation is now terminal for this claimed input even though no Zalo
        // API call was needed. A later runtime stop must not requeue it.
        this.markCampaignRunUnitStarted(campaign.id, [detail.id])
        startedInputDataIds.add(detail.id)
        if (actionDetail.stopAfterTarget) {
          stopAfterBatch = true
          stopNote ??= actionDetail.pendingNote || actionDetail.log || null
        }
        shareFailCount += 1
        const normalizedFailureStatus = this.normalizeZaloDetailStatus(created?.status || actionDetail.status)
        if (
          actionDetail.countsTowardBadTarget !== false &&
          (normalizedFailureStatus === 'thất bại' || normalizedFailureStatus === 'lỗi')
        ) {
          badTargetFailures.push({
            inputDataId: detail.id,
            actionCode: actionDetail.actionCode || actionDescriptor.code,
            message: actionDetail.log || invalidTargetMessage
          })
        }
      }

      for (const item of processedBatch) {
        if (recordedMediaTimeouts.has(item.detail.id)) continue
        const beforeDetailStopReason = this.getZaloRuntimeStopReason(campaign.id)
        if (beforeDetailStopReason) {
          await this.settleZaloShareBatchRuntimeStop(claimedDetails, startedInputDataIds, beforeDetailStopReason)
          return { stopAfterBatch: true, pauseAfterBatch: false, stopNote: null }
        }

        const mediaFailure = mediaFailures.get(item.detail.id)
        let actionDetail: ZaloActionDetailOutput
        let forwardTargetResult: ZaloForwardMessageTargetResult | null = null
        const failurePolicyHandling = batchHasSuccessfulTarget
          ? 'target-only'
          : item.detail.id === batchPolicyInputDataId
            ? 'full'
            : 'batch-followup'

        if (mediaFailure) {
          actionDetail = await this.createZaloErrorDetail(
            account,
            campaign,
            mediaFailure,
            actionDescriptor.code,
            actionDescriptor.name,
            { target: item.target, threadId: item.threadId, attachments, inputData: item.inputData, sendMode: 'share_media' },
            { policyHandling: failurePolicyHandling }
          )
        } else if (forwardError) {
          actionDetail = await this.createZaloErrorDetail(
            account,
            campaign,
            forwardError,
            actionDescriptor.code,
            actionDescriptor.name,
            { target: item.target, threadId: item.threadId, message: trimmedMessage, attachments, inputData: item.inputData, sendMode: 'share_text' },
            { policyHandling: failurePolicyHandling }
          )
        } else if (trimmedMessage) {
          forwardTargetResult = this.findZaloForwardTargetResult(forwardResult, item.threadId)
          if (forwardTargetResult?.ok) {
            actionDetail = this.createZaloShareSuccessDetail(actionDescriptor, item, trimmedMessage, attachments, mediaResponses.get(item.detail.id), forwardResult?.response, forwardTargetResult?.engagementMapped ? forwardTargetResult.raw : undefined, engagementByInput.get(item.detail.id), statusSendByInput.get(item.detail.id))
          } else {
            actionDetail = await this.createZaloForwardFailureDetail(
              account,
              campaign,
              actionDescriptor,
              item,
              forwardTargetResult,
              trimmedMessage,
              attachments,
              forwardResult?.response,
              failurePolicyHandling
            )
          }
        } else {
          actionDetail = this.createZaloShareSuccessDetail(actionDescriptor, item, '', attachments, mediaResponses.get(item.detail.id), null, undefined, engagementByInput.get(item.detail.id), statusSendByInput.get(item.detail.id))
        }

        if (
          trimmedMessage &&
          mediaResponses.has(item.detail.id) &&
          actionDetail.status !== 'thành công'
        ) {
          const forwardFailure = forwardError || {
            message: forwardTargetResult?.errorMessage || 'Chia sẻ tin nhắn Zalo thất bại',
            code: forwardTargetResult?.errorCode
          }
          const mediaResponse = mediaResponses.get(item.detail.id)
          actionDetail = this.finalizeZaloPartialSendDetail(
            actionDetail,
            {
              target: item.target,
              threadId: item.threadId,
              message: trimmedMessage,
              attachments,
              inputData: item.inputData,
              sendMode: 'share',
              mediaResponse,
              forwardTargetResult: forwardTargetResult || undefined,
              forwardResponse: forwardResult?.response as Record<string, unknown> | undefined
            },
            {
              stage: 'content_after_media',
              sequence: 'media_then_content',
              mediaResponse,
              contentResponse: forwardTargetResult || forwardResult?.response,
              error: this.getZaloErrorMessage(forwardFailure)
            }
          )
        }

        const created = await this.recordZaloShareActionDetail(campaign, item.detail, account.id, actionDetail, progressLogs, {
          badTargetIncrementSuppressed: managedBadTargetStopped,
          ignoreBadTargetReset: recordedMediaTimeouts.size > 0 && !mediaSuccessSinceTimeout,
          badTargetResetBefore: mediaSuccessSinceTimeout && mediaResponses.has(item.detail.id)
        })
        await checkManagedBadTarget(item.detail.id, actionDetail)
        const afterRecordStopReason = this.getZaloRuntimeStopReason(campaign.id)
        if (afterRecordStopReason) {
          await this.settleZaloShareBatchRuntimeStop(claimedDetails, startedInputDataIds, afterRecordStopReason)
          return { stopAfterBatch: true, pauseAfterBatch: false, stopNote: null }
        }
        await this.updateZaloShareInputStatus(
          item.detail,
          actionDetail,
          optOutContexts.get(item.detail.id)
        )

        const afterInputUpdateStopReason = this.getZaloRuntimeStopReason(campaign.id)
        if (afterInputUpdateStopReason) {
          await this.settleZaloShareBatchRuntimeStop(claimedDetails, startedInputDataIds, afterInputUpdateStopReason)
          return { stopAfterBatch: true, pauseAfterBatch: false, stopNote: null }
        }

        if (actionDetail.stopAfterTarget) {
          stopAfterBatch = true
          stopNote ??= actionDetail.pendingNote || actionDetail.log || null
        }

        const createdStatus = created?.status || actionDetail.status
        if (createdStatus === 'thành công') {
          shareSuccessCount += 1
          if (recordedMediaTimeouts.size === 0) await this.resetCampaignBadTargetCount(campaign)
        } else {
          shareFailCount += 1
          const normalizedFailureStatus = this.normalizeZaloDetailStatus(createdStatus)
          if (
            actionDetail.countsTowardBadTarget !== false &&
            (normalizedFailureStatus === 'thất bại' || normalizedFailureStatus === 'lỗi')
          ) {
            badTargetFailures.push({
              inputDataId: item.detail.id,
              actionCode: actionDetail.actionCode || actionDescriptor.code,
              message: actionDetail.log || 'Lỗi target trong batch chia sẻ tin nhắn Zalo'
            })
          }
        }
      }

      // Terminal media timeouts were already handled in send order above.
      // For remaining failures, a mixed batch proves the account can deliver.
      // Failed targets are target-only outcomes and do not consume the campaign's
      // consecutive bad-target threshold. Only a batch with zero successes may
      // advance the shared err_undefined threshold. Preserve legacy counting
      // after ordinary batch policies; only an earlier media stop suppresses it.
      if (!managesActionResult(campaign.id) && !batchHasSuccessfulTarget && !stoppedDuringMedia) {
        for (const failure of badTargetFailures) {
          const handled = await this.handleCampaignBadTarget(
            account,
            campaign,
            failure.inputDataId,
            'err_undefined',
            failure.actionCode,
            {
              message: failure.message,
              thresholdReason: failure.message
            }
          )
          if (handled.triggered) {
            stopAfterBatch = true
            stopNote = handled.message
            break
          }
        }
      }

      let pauseAfterBatch = false
      if (!batchHasSuccessfulTarget && !stopAfterBatch &&
          (processedInvalidTargets.length > 0 || processedBatch.some(item => !recordedMediaTimeouts.has(item.detail.id)))) {
        stopAfterBatch = true
        pauseAfterBatch = true
        stopNote = `Toàn bộ ${claimedDetails.length} target trong batch đều thất bại; chiến dịch đã tạm dừng để kiểm tra`
      }

      await this.logCampaignProgress(
        campaign,
        `📨 Kết quả chia sẻ tin nhắn Zalo: tổng ${claimedDetails.length}, thành công ${shareSuccessCount}, thất bại ${shareFailCount}`
      )
      if (stopNote) await this.logCampaignProgress(campaign, `⏸ Kết thúc batch: ${stopNote}`)

      return { stopAfterBatch, pauseAfterBatch, stopNote }
    } catch (err) {
      const runtimeStopReason = this.getZaloRuntimeStopReason(campaign.id)
      if (runtimeStopReason) {
        await this.settleZaloShareBatchRuntimeStop(claimedDetails, startedInputDataIds, runtimeStopReason)
        return { stopAfterBatch: true, pauseAfterBatch: false, stopNote: null }
      }
      throw err
    } finally {
      for (const context of engagementByInput.values()) abandonCampaignEngagementSend(context.operationId)
    }
  }

  private async settleZaloShareBatchRuntimeStop(
    details: CampaignInputData[],
    startedInputDataIds: Set<number>,
    reason: ZaloRuntimeStopReason
  ): Promise<void> {
    if (this.zaloRuntimeClaimsAbandoned) return
    const uncertainNote = this.getZaloRuntimeUncertainNote(reason)
    for (const detail of details) {
      if (this.zaloRuntimeClaimsAbandoned) return
      if (startedInputDataIds.has(detail.id)) {
        await this.supabase.updateCampaignInputData(detail.id, {
          status: 'hoàn thành',
          note: uncertainNote
        })
        if (this.zaloRuntimeClaimsAbandoned) return
      } else {
        // This target was reserved for the batch but no Zalo API call started,
        // so it is safe for the next runtime to process it.
        await this.supabase.updateCampaignInputData(detail.id, {
          status: 'chờ xử lý'
        })
        if (this.zaloRuntimeClaimsAbandoned) return
      }
    }
  }

  private findZaloForwardTargetResult(
    forwardResult: ZaloForwardMessageResult | null,
    threadId: string
  ): ZaloForwardMessageTargetResult | null {
    return forwardResult?.results.find(item => item.threadId === threadId) || null
  }

  private getZaloPolicySideEffectPriority(policy: AutoErrorPolicy | null): number {
    if (!policy) return 0
    return (policy.updateLoginStatus ? 8 : 0)
      + (policy.updateStatusAccount ? 4 : 0)
      + (policy.updateStatusCampaign ? 2 : 0)
      + (policy.disableActionCodes.length > 0 ? 1 : 0)
  }

  private async selectZaloForwardBatchPolicyInputDataId(
    campaignId: number,
    actionCode: string,
    candidates: Array<{ inputDataId: number; errorCode: string | null }>
  ): Promise<number | null> {
    return this.runCampaignErrorPolicy(campaignId, async () => {
      let selectedInputDataId: number | null = null
      let selectedPriority = -1
      const priorityByErrorCode = new Map<string, number>()
      for (const candidate of candidates) {
        const cacheKey = candidate.errorCode || '__fallback__'
        let priority = priorityByErrorCode.get(cacheKey)
        if (priority === undefined) {
          priority = this.getZaloPolicySideEffectPriority(
            await this.getZaloPolicyByErrorCode(candidate.errorCode, actionCode)
          )
          priorityByErrorCode.set(cacheKey, priority)
        }
        if (priority > selectedPriority) {
          selectedPriority = priority
          selectedInputDataId = candidate.inputDataId
        }
      }
      return selectedInputDataId
    })
  }

  private createZaloShareSuccessDetail(
    actionDescriptor: CampaignActionDescriptor,
    item: ZaloShareMessageTarget,
    message: string,
    attachments: string[],
    mediaResponse: unknown,
    forwardResponse: unknown,
    mappedForwardResponse: unknown, engagement?: EngagementSendContext, statusSend?: ZaloMessageStatusSend
  ): ZaloActionDetailOutput {
    const isGroup = actionDescriptor.code === 'zalo_message_group'
    return this.createZaloSuccessDetail({
      actionCode: actionDescriptor.code,
      actionName: actionDescriptor.name,
      log: isGroup
        ? `Đã chia sẻ tin nhắn vào group ${this.getZaloTargetLabel(item.target)}`
        : `Đã chia sẻ tin nhắn đến ${this.getZaloTargetLabel(item.target)}`,
      data: {
        target: item.target,
        threadId: item.threadId,
        message,
        attachments,
        sendMode: 'share',
        zaloEngagementSource: isGroup ? undefined : makeEngagementSource(engagement?.accountZaloUid, item.threadId, 'message', engagement?.sentAt || '', [mediaResponse, mappedForwardResponse], engagement?.revision || '', engagement?.operationId),
        // Cùng các phản hồi mà theo dõi tương tác dùng để lấy mã tin: tệp đã gửi và phần của người này trong lệnh chia sẻ.
        ...(isGroup ? {} : statusSend?.detailData([mediaResponse, mappedForwardResponse]) ?? {}),
        mediaResponse: mediaResponse as Record<string, unknown> | undefined,
        forwardResponse: forwardResponse as Record<string, unknown> | undefined
      }
    })
  }

  private async createZaloForwardFailureDetail(
    account: AutoAccount,
    campaign: Campaign,
    actionDescriptor: CampaignActionDescriptor,
    item: ZaloShareMessageTarget,
    targetResult: ZaloForwardMessageTargetResult | null,
    message: string,
    attachments: string[],
    forwardResponse: unknown,
    policyHandling: ZaloFailurePolicyHandling
  ): Promise<ZaloActionDetailOutput> {
    const rawMessage = targetResult?.errorMessage || 'Chia sẻ tin nhắn Zalo thất bại'
    const err = {
      message: rawMessage,
      code: targetResult?.errorCode
    }
    return this.createZaloErrorDetail(
      account,
      campaign,
      err,
      actionDescriptor.code,
      actionDescriptor.name,
      {
        target: item.target,
        threadId: item.threadId,
        message,
        attachments,
        sendMode: 'share',
        forwardTargetResult: targetResult || undefined,
        forwardResponse: forwardResponse as Record<string, unknown> | undefined
      },
      { policyHandling }
    )
  }

  private async recordZaloShareActionDetail(
    campaign: Campaign,
    detail: CampaignInputData,
    accountId: number,
    actionDetail: ZaloActionDetailOutput,
    progressLogs = new Set<string>(),
    resultGuards: import('../../shared/actionStatusPolicy').ResultExecutionGuards = {}
  ): Promise<CampaignDetail | null> {
    // One progress entry per distinct failure in this batch; identical failures
    // still retain their individual details without flooding progress/DB writes.
    const logFailure = async (): Promise<void> => {
      if (!actionDetail.log || actionDetail.status === 'thành công') return
      const message = `⚠️ ${this.formatZaloProgressLog(actionDetail)}`
      if (progressLogs.has(message)) return
      progressLogs.add(message)
      await this.logCampaignProgress(campaign, message)
    }
    if ((!managesActionResult(campaign.id) || !actionDetail.actionCode) && (actionDetail.createDetail === false || !actionDetail.status)) {
      await logFailure()
      return null
    }

    const created = await this.supabase.createCampaignDetail({
      inputDataId: detail.id,
      campaignId: campaign.id,
      accountId,
      actionCode: actionDetail.actionCode ?? null,
      actionName: actionDetail.actionName || this.getAccountActionName(actionDetail.actionCode || ''),
      status: actionDetail.status || 'lỗi',
      errorCode: actionDetail.errorCode ?? null,
      log: actionDetail.log || undefined,
      data: actionDetail.data || {},
      shouldCountAction: actionDetail.countsTowardLimit === true,
      resultGuards: { ...resultGuards, operationState: actionDetail.preventInputRetry ? (actionDetail.deliveryCommitted ? 'committed' : 'unknown') : undefined, legacySuppress: actionDetail.createDetail === false || !actionDetail.status, partialDelivery: actionDetail.deliveryCommitted === true && actionDetail.status !== 'thành công', legacyInputEffect: actionDetail.resetInputToPending ? 'requeue' : undefined, targetOnlyFailure: actionDetail.countsTowardBadTarget === false && actionDetail.status !== 'thành công' }
    })

    await logFailure()
    return created
  }

  private async updateZaloShareInputStatus(
    detail: CampaignInputData,
    actionDetail: ZaloActionDetailOutput,
    optOutContext?: ZaloMessageOptOutRuntimeContext
  ): Promise<void> {
    if (actionDetail.resetInputToPending && !actionDetail.preventInputRetry) {
      await this.supabase.updateCampaignInputData(detail.id, {
        status: 'chờ xử lý',
        note: this.withZaloMessageOptOutWarnings(
          actionDetail.pendingNote || actionDetail.log || '',
          optOutContext
        ) || ''
      })
      return
    }

    await this.supabase.updateCampaignInputData(detail.id, {
      status: 'hoàn thành',
      note: this.withZaloMessageOptOutWarnings(
        actionDetail.status === 'thành công' ? '' : (actionDetail.log || ''),
        optOutContext
      ) || ''
    })
  }

  private shouldUseSuggestedFriends(campaign: Campaign): boolean {
    return campaign.actionId === MESSAGE_UID_ACTION_ID && campaign.extraSettings?.useSuggestedFriends === true
  }

  private getZaloFriendTargetMode(campaign: Campaign): string {
    const mode = String(campaign.extraSettings?.zaloFriendTargetMode || ZALO_FRIEND_TARGET_MODE_SELECTED)
    return ZALO_FRIEND_TARGET_MODES.has(mode) ? mode : ZALO_FRIEND_TARGET_MODE_SELECTED
  }

  private isZaloFriendAutoDataCampaign(campaign: Campaign): boolean {
    const mode = this.getZaloFriendTargetMode(campaign)
    return campaign.actionId === ZALO_MESSAGE_FRIEND_ACTION_ID && mode !== ZALO_FRIEND_TARGET_MODE_SELECTED
  }

  private getZaloFriendBlocklistId(campaign: Campaign): number {
    const id = Number(campaign.extraSettings?.zaloFriendBlocklistId)
    return Number.isFinite(id) && id > 0 ? Math.floor(id) : 0
  }

  private async loadZaloFriendBlocklistContext(
    account: AutoAccount,
    campaign: Campaign
  ): Promise<ZaloFriendBlocklistContext | null> {
    if (
      campaign.extraSettings?.zaloSendExclusionsByAccountId !== undefined ||
      campaign.actionId !== ZALO_MESSAGE_FRIEND_ACTION_ID ||
      campaign.extraSettings?.zaloFriendBlocklistEnabled !== true
    ) {
      return null
    }

    const groupId = this.getZaloFriendBlocklistId(campaign)
    if (!groupId) {
      return {
        groupId: 0,
        groupName: '',
        uidKeys: new Set(),
        invalidReason: 'Chưa chọn danh sách không gửi tin Zalo'
      }
    }

    try {
      const snapshot = await this.supabase.getZaloFriendBlocklistUidSnapshot(account.id, groupId)
      const uidKeys = new Set(
        snapshot.uids
          .map(uid => this.normalizeUidForCompare(uid))
          .filter(Boolean)
      )
      return {
        groupId: snapshot.group.id,
        groupName: snapshot.group.name,
        uidKeys
      }
    } catch (err) {
      const raw = err instanceof Error ? err.message : String(err)
      const message = raw.replace(/^Failed to get contact group:\s*/i, '').trim() || 'Danh sách không gửi tin Zalo không hợp lệ'
      return {
        groupId,
        groupName: String(campaign.extraSettings?.zaloFriendBlocklistName || '').trim(),
        uidKeys: new Set(),
        invalidReason: message
      }
    }
  }

  private isZaloFriendBlockedByBlocklist(
    campaign: Campaign,
    detail: CampaignInputData | null | undefined,
    blocklist: ZaloFriendBlocklistContext | null
  ): boolean {
    if (campaign.actionId !== ZALO_MESSAGE_FRIEND_ACTION_ID || !detail || !blocklist || blocklist.invalidReason) return false
    const uid = this.normalizeUidForCompare(this.firstNonEmptyString(detail.uid))
    return Boolean(uid && blocklist.uidKeys.has(uid))
  }

  private zaloMessageOptOutContextKey(campaignId: number, inputDataId: number): string {
    return `${campaignId}:${inputDataId}`
  }

  private async recordZaloMessageOptOutWarnings(
    campaign: Campaign,
    detail: CampaignInputData,
    newWarnings: string[],
    previousWarnings: string[] = [],
    inputStatus: 'chờ xử lý' | 'đang chạy' = 'chờ xử lý'
  ): Promise<void> {
    if (newWarnings.length === 0) return
    // Campaign theo SĐT ghi milestone lookup sau khi workflow trả kết quả.
    // Hoãn progress warning cùng milestone đó để log không xuất hiện trước
    // bước Tìm SĐT dù check opt-out thực tế chỉ chạy sau khi lookup thành công.
    if (!(inputStatus === 'đang chạy' && campaign.actionId === ZALO_MESSAGE_PHONE_ACTION_ID)) {
      await this.logZaloMessageOptOutWarnings(campaign, detail, newWarnings)
    }
    const note = [String(detail.note || '').trim(), ...previousWarnings, ...newWarnings]
      .filter((value, index, all) => value && all.indexOf(value) === index)
      .join(' ')
    await this.supabase.updateCampaignInputData(detail.id, {
      status: inputStatus,
      note
    }).catch(() => {})
  }

  private async logZaloMessageOptOutWarnings(
    campaign: Campaign,
    detail: CampaignInputData,
    warnings: string[]
  ): Promise<void> {
    for (const warning of warnings) {
      await this.logCampaignProgress(
        campaign,
        `⚠️ "${this.getInputDataDisplayName(campaign, detail)}": ${warning}`
      ).catch(() => {})
    }
  }

  private async blockZaloMessageOptOutTarget(
    campaign: Campaign,
    detail: CampaignInputData,
    inputClaimed = false
  ): Promise<void> {
    if (inputClaimed) {
      await this.supabase.updateCampaignInputData(detail.id, {
        status: 'tạm dừng',
        note: ZALO_MESSAGE_OPT_OUT_NOTE
      })
    } else {
      await this.supabase.pausePendingZaloMessageOptOutInput(
        campaign.id,
        detail.id,
        ZALO_MESSAGE_OPT_OUT_NOTE
      )
    }
    detail.status = 'tạm dừng'
    detail.note = ZALO_MESSAGE_OPT_OUT_NOTE
    await this.logZaloMessageOptOutBlocked(campaign, detail, ZALO_MESSAGE_OPT_OUT_NOTE, inputClaimed)
  }

  private async logZaloMessageOptOutBlocked(
    campaign: Campaign,
    detail: CampaignInputData,
    note: string,
    inputClaimed = false
  ): Promise<void> {
    if (inputClaimed && campaign.actionId === ZALO_MESSAGE_PHONE_ACTION_ID) {
      // The workflow uses an input copy. Keep the confirmed reason in the
      // shared context so the lookup milestone logs it after its detail/quota.
      const context = this.zaloMessageOptOutContexts.get(
        this.zaloMessageOptOutContextKey(campaign.id, detail.id)
      )
      if (context) context.blockedNote = note
      return
    }
    await this.logCampaignProgress(
      campaign,
      `🚫 Bỏ qua "${this.getInputDataDisplayName(campaign, detail)}": ${note}`
    ).catch(() => {})
  }

  /**
   * V657: bước lọc đầu tiên của loại trừ gửi (danh sách Zalo ID / Nhóm data / chiến dịch đã gửi, so theo SĐT / Global ID), trước kiểm
   * từ chối nhận tin, chống gửi lặp và tra số. DB tạm dừng data khớp kèm lý do; data bị loại không gọi Zalo, không tính lượt, không nghỉ.
   * Lỗi ở bước này (kể cả DB chưa có V657) thì bỏ qua: bước sau khi tra số / đọc hồ sơ vẫn kiểm đủ.
   */
  private async precheckSendExclusion(account: AutoAccount, campaign: Campaign, detail: CampaignInputData): Promise<boolean> {
    if (this.sendExclusionPrecheckUnsupported) return false
    let result: {excluded?: boolean; note?: string; changed?: boolean}
    try {
      result = await this.sendExclusionRpc<typeof result>(account, campaign, 'precheck', {inputId: detail.id, expectedStatus: 'chờ xử lý'})
    } catch (error) {
      if (String((error as {rpcMessage?: unknown})?.rpcMessage ?? '').includes('send_exclusion_operation_invalid')) this.sendExclusionPrecheckUnsupported = true
      this.throwIfZaloRuntimeStopping(campaign.id)
      console.warn('[SendExclusion] precheck bỏ qua:', getErrorMessage(error))
      return false
    }
    this.throwIfZaloRuntimeStopping(campaign.id)
    if (!result?.excluded) return false
    const note = String(result.note || '')
    if (result.changed) {
      detail.status = 'tạm dừng'; detail.note = note
      await this.logZaloMessageOptOutBlocked(campaign, detail, note, false)
    }
    return true
  }

  private sendExclusionRpc<T>(account: AutoAccount, campaign: Campaign, operation: 'snapshot' | 'facts' | 'remote' | 'pause' | 'precheck', payload: Record<string, unknown> = {}): Promise<T> {
    const token = this.campaignRunBoundaries.get(campaign.id)?.runtimeClaimToken
    if (!token) throw new Error('Lượt chạy loại trừ không còn hợp lệ.')
    this.throwIfZaloRuntimeStopping(campaign.id)
    return callSendExclusionRuntime<T>(campaign.id, account.id, Number(campaign.staffId ?? account.staffId ?? getCurrentUser()?.staffId), token, operation, payload)
  }

  private getSendExclusionLabels(account: AutoAccount, campaign: Campaign): CampaignLabelContext {
    let context = this.sendExclusionLabels.get(campaign.id)
    if (!context) {
      if (!this.zaloRuntime) throw new Error('Zalo runtime chưa sẵn sàng')
      context = this.zaloRuntime.createCampaignLabelContext(account.id)
      this.sendExclusionLabels.set(campaign.id, context)
    }
    return context
  }

  private async gateSendExclusion(account: AutoAccount, campaign: Campaign, detail: CampaignInputData, target: ZaloResolvedTarget | null, claimed: boolean): Promise<boolean> {
    const snapshot = this.sendExclusionRuns.get(campaign.id)
    if (!snapshot) return false
    const uid = String(target?.uid || detail.uid || '').trim()
    let stopReads = false
    // V654: danh sách / Nhóm data / chiến dịch đã gửi / khối Zalo khác tra một lần trong DB; khối Zalo đang gửi đọc như cũ.
    const readRemote = async (): Promise<SendExclusionRemoteFacts> => {
      try {
        return await this.sendExclusionRpc<SendExclusionRemoteFacts>(account, campaign, 'remote', {
          inputId: detail.id, uid, globalId: String(target?.globalId || '').trim() || undefined,
          phone: String(target?.phone || detail.phone || '').trim() || undefined
        })
      } catch (error) {
        // V666: lỗi tạm thời của 'remote' (mạng, DB chậm): data chưa gửi về hàng đợi, dừng lượt, lượt sau thử lại
        // (SendExclusionCheckUnavailableError). Trước đây chiến dịch theo SĐT chuyển tạm dừng, loại khác hỏng cả lượt.
        // Đang dừng bộ chạy / mất lượt thì ném như cũ.
        this.throwIfZaloRuntimeStopping(campaign.id)
        if (!this.campaignRunBoundaries.get(campaign.id)?.runtimeClaimToken) throw error
        console.warn('[SendExclusion] remote failed', campaign.id, detail.id, error instanceof Error ? error.message : error)
        throw new SendExclusionCheckUnavailableError(error)
      }
    }
    let decision = await evaluateSendExclusionWithRemote(snapshot, uid, async source => {
      if (stopReads) return null
      if (source === 'zalo_labels') return uid ? this.getSendExclusionLabels(account, campaign).ids(uid) : null
      if (source === 'zalo_friendship') {
        const known = readFriendship(target?.raw)
        if (known) return known
        if (!uid || !this.zaloRuntime) return null
        const status = await this.zaloRuntime.getFriendRequestStatus(account.id, uid)
        const resolved = readFriendship(status.raw)
        if (target && resolved) target.raw = {...target.raw, profile: {...zaloProfileFacts(target.raw), ...status.raw, isFr: resolved.status === 'friend' ? 1 : 0}}
        return resolved
      }
      if (source === 'zalo_profile') {
        if (target && this.sendExclusionProfileErrors.has(target)) throw this.sendExclusionProfileErrors.get(target)
        return zaloProfileFacts(target?.raw ?? (uid ? (await this.zaloRuntime?.getUserProfile(account.id, uid))?.raw : null))
      }
      if (source === 'akabiz_contact' || source === 'campaign_delivery') {
        const data = await this.sendExclusionRpc<ExclusionFacts>(account, campaign, 'facts', {
          inputId: detail.id, uid,
          // V666: kèm Global ID để "đã gửi trong N ngày" tính cả các Zalo ID cũ của cùng người (V657 nhận, trước đây không gửi).
          ...(source === 'akabiz_contact' ? {tags: true} : {days: Math.max(1, ...snapshot.group!.rules.filter(r => r.isEnabled && ruleDefinition(snapshot.catalog, r).field.sourceKey === source).map(r => Number(r.value))),
            globalId: String(target?.globalId || '').trim() || undefined})
        })
        return data[source]
      }
      return null
    }, readRemote, () => this.throwIfZaloRuntimeStopping(campaign.id), async (source, error) => {
      if (!source.startsWith('zalo_')) {
        // V666: dữ kiện trong DB ('facts': tag akaBiz, lần gửi gần nhất) lỗi tạm thời: như 'remote' (về hàng đợi, lượt sau thử lại).
        this.throwIfZaloRuntimeStopping(campaign.id)
        if (!this.campaignRunBoundaries.get(campaign.id)?.runtimeClaimToken) throw error
        console.warn('[SendExclusion] facts failed', campaign.id, detail.id, source, error instanceof Error ? error.message : error)
        throw new SendExclusionCheckUnavailableError(error)
      }
      const policy = await this.getZaloPolicyByErrorCode(this.getZaloErrorCode(error))
      const note = `Không thể kiểm tra loại trừ: ${this.getZaloErrorMessage(error)}`
      const result = await this.applyZaloPolicySideEffects(account, campaign, policy, {runningProcess: note, campaign: note})
      stopReads ||= result.stopAfterTarget
    })
    if (stopReads) decision = {decision: 'unknown', note: 'Nguồn Zalo đang bị giới hạn hoặc phiên đã thay đổi.'}
    if (decision.decision === 'allowed') return false
    const note = decision.note
    const result = await this.sendExclusionRpc<{changed: boolean}>(account, campaign, 'pause', {inputId: detail.id, expectedStatus: claimed ? 'đang chạy' : 'chờ xử lý', note})
    this.throwIfZaloRuntimeStopping(campaign.id)
    if (result.changed) {
      detail.status = 'tạm dừng'; detail.note = note
      await this.logZaloMessageOptOutBlocked(campaign, detail, note, claimed)
    }
    return true
  }

  private async preflightZaloMessageOptOut(
    account: AutoAccount,
    campaign: Campaign,
    detail: CampaignInputData,
    sharedBatch = false
  ): Promise<ZaloMessageOptOutRuntimeContext> {
    if (!sharedBatch) this.sendExclusionLabels.delete(campaign.id)
    const context: ZaloMessageOptOutRuntimeContext = {
      blocked: false,
      target: null,
      warnings: [],
      linkId: null
    }
    if (!ZALO_MESSAGE_OPT_OUT_ACTION_IDS.has(campaign.actionId)) return context

    // Tìm SĐT là bước nghiệp vụ chính của campaign này. Gate opt-out chỉ chạy
    // trong helper tìm SĐT sau khi đã có target hợp lệ, để lỗi "không tồn tại"
    // giữ nguyên cách xử lý cũ và không bị biến thành cảnh báo thiếu global ID.
    if (campaign.actionId === ZALO_MESSAGE_PHONE_ACTION_ID) return context

    const check = async (
      target: { phone?: string | null; globalId?: string | null },
      label: string
    ): Promise<boolean> => {
      try {
        const result = await this.supabase.checkZaloMessageOptOut(campaign.id, account.id, target)
        return result.isOptedOut
      } catch (err) {
        context.warnings.push(
          `Không thể kiểm tra từ chối nhận tin Zalo theo ${label}; vẫn tiếp tục gửi: ${this.getZaloErrorMessage(err) || 'Lỗi không xác định'}`
        )
        return false
      }
    }

    if (String(detail.phone || '').trim() && await check({ phone: detail.phone }, 'SĐT')) {
      await this.blockZaloMessageOptOutTarget(campaign, detail)
      context.blocked = true
      return context
    }

    try {
      if (!this.zaloRuntime) throw new Error('Zalo runtime chưa sẵn sàng')
      const uid = this.firstNonEmptyString(detail.uid)
      if (uid) {
        context.target = await this.resolveZaloFriendMessageTarget(
          account,
          this.normalizeZaloTargetFromInputData(uid, detail.name, detail as unknown as Record<string, unknown>)
        )
      }
    } catch (err) {
      context.warnings.push(
        `Không lấy được Zalo global ID để kiểm tra từ chối nhận tin; vẫn tiếp tục xử lý target: ${this.getZaloErrorMessage(err) || 'Lỗi không xác định'}`
      )
    }

    const profilePhone = String(context.target?.phone || '').trim()
    if (profilePhone && profilePhone !== String(detail.phone || '').trim() &&
      await check({ phone: profilePhone }, 'SĐT hồ sơ')) {
      await this.recordZaloMessageOptOutWarnings(campaign, detail, context.warnings)
      await this.blockZaloMessageOptOutTarget(campaign, detail)
      context.blocked = true
      return context
    }

    const globalId = String(context.target?.globalId || '').trim()
    if (!globalId) {
      if (!context.warnings.some(warning => warning.includes('Không lấy được Zalo global ID'))) {
        context.warnings.push('Không lấy được Zalo global ID; vẫn tiếp tục gửi, cá nhân hoá từ chối nhận tin (nếu có) dùng trang thông báo lỗi.')
      }
    } else if (await check({ globalId }, 'Zalo global ID')) {
      await this.recordZaloMessageOptOutWarnings(campaign, detail, context.warnings)
      await this.blockZaloMessageOptOutTarget(campaign, detail)
      context.blocked = true
      return context
    }

    await this.recordZaloMessageOptOutWarnings(campaign, detail, context.warnings)
    context.blocked = await this.gateSendExclusion(account, campaign, detail, context.target, false)
    if (context.blocked && !sharedBatch) this.sendExclusionLabels.delete(campaign.id)
    return context
  }

  private async gateResolvedPhoneMessageTarget(
    account: AutoAccount,
    campaign: Campaign,
    detail: CampaignInputData,
    target: ZaloResolvedTarget,
    context: ZaloMessageOptOutRuntimeContext
  ): Promise<ZaloMessageOptOutRuntimeContext> {
    context.target = target
    const check = async (
      identity: { phone?: string | null; globalId?: string | null },
      label: string
    ): Promise<boolean> => {
      try {
        const result = await this.supabase.checkZaloMessageOptOut(campaign.id, account.id, identity)
        return result.isOptedOut
      } catch (err) {
        context.warnings.push(
          `Không thể kiểm tra từ chối nhận tin Zalo theo ${label}; vẫn tiếp tục gửi: ${this.getZaloErrorMessage(err) || 'Lỗi không xác định'}`
        )
        return false
      }
    }

    const inputPhone = String(detail.phone || '').trim()
    if (inputPhone && await check({ phone: inputPhone }, 'SĐT')) {
      await this.blockZaloMessageOptOutTarget(campaign, detail, true)
      context.blocked = true
      return context
    }

    const profilePhone = String(target.phone || '').trim()
    if (profilePhone && profilePhone !== inputPhone && await check({ phone: profilePhone }, 'SĐT hồ sơ')) {
      await this.recordZaloMessageOptOutWarnings(campaign, detail, context.warnings, [], 'đang chạy')
      await this.blockZaloMessageOptOutTarget(campaign, detail, true)
      context.blocked = true
      return context
    }

    const globalId = String(target.globalId || '').trim()
    if (!globalId) {
      context.warnings.push('Không lấy được Zalo global ID; vẫn tiếp tục gửi, cá nhân hoá từ chối nhận tin (nếu có) dùng trang thông báo lỗi.')
    } else if (await check({ globalId }, 'Zalo global ID')) {
      await this.recordZaloMessageOptOutWarnings(campaign, detail, context.warnings, [], 'đang chạy')
      await this.blockZaloMessageOptOutTarget(campaign, detail, true)
      context.blocked = true
      return context
    }

    await this.recordZaloMessageOptOutWarnings(campaign, detail, context.warnings, [], 'đang chạy')
    try {
      context.blocked = await this.gateSendExclusion(account, campaign, detail, target, true)
    } catch (error) {
      this.throwIfZaloRuntimeStopping(campaign.id)
      context.blocked = true
      if (error instanceof SendExclusionCheckUnavailableError) {
        // Đã tìm SĐT (lượt tra đã tính), chưa gửi: data về hàng đợi, dừng lượt; lượt sau tra lại rồi kiểm lại.
        context.sendExclusionRetry = SEND_EXCLUSION_RETRY_NOTE
        return context
      }
      context.sendExclusionError = new ZaloSendExclusionError(
        `Không thể hoàn tất loại trừ gửi sau khi tìm SĐT: ${this.getZaloErrorMessage(error)}`
      )
    }
    if (context.blocked) return context
    const prepared = await this.prepareZaloMessageOptOutLink(account, campaign, detail, context, true)
    Object.assign(context, prepared)
    return context
  }

  private async prepareZaloMessageOptOutLink(
    account: AutoAccount,
    campaign: Campaign,
    detail: CampaignInputData,
    context: ZaloMessageOptOutRuntimeContext,
    inputClaimed = false
  ): Promise<ZaloMessageOptOutRuntimeContext> {
    if (context.blocked || campaign.extraSettings?.zaloOptOutLinkEnabled !== true ||
      campaign.extraSettings?.zaloMessageSendMode === ZALO_MESSAGE_SEND_MODE_SHARE) return context
    const globalId = String(context.target?.globalId || '').trim()
    if (!globalId) return context
    try {
      const prepared = await this.supabase.prepareZaloMessageOptOut(campaign.id, account.id, {
        globalId,
        phone: context.target?.phone || detail.phone || null
      })
      if (prepared.isOptedOut) {
        await this.blockZaloMessageOptOutTarget(campaign, detail, inputClaimed)
        return { ...context, blocked: true, linkId: null }
      }
      return { ...context, linkId: prepared.id }
    } catch (err) {
      const warning = `Không thể tạo link từ chối nhận tin Zalo; vẫn tiếp tục gửi, cá nhân hoá từ chối nhận tin (nếu có) dùng trang thông báo lỗi: ${this.getZaloErrorMessage(err) || 'Lỗi không xác định'}`
      await this.recordZaloMessageOptOutWarnings(
        campaign,
        detail,
        [warning],
        context.warnings,
        inputClaimed ? 'đang chạy' : 'chờ xử lý'
      )
      return { ...context, warnings: [...context.warnings, warning], linkId: null }
    }
  }

  private withZaloMessageOptOutWarnings(
    note: string | null | undefined,
    context: ZaloMessageOptOutRuntimeContext | null | undefined
  ): string | undefined {
    const parts = [String(note || '').trim(), ...(context?.warnings || [])]
      .filter((value, index, all) => value && all.indexOf(value) === index)
    return parts.length > 0 ? parts.join(' ') : undefined
  }

  private async applyRecentDeliveryCooldown(
    account: AutoAccount,
    campaign: Campaign,
    inputDataIds: number[]
  ): Promise<DeliveryCooldownBatchResult> {
    const uniqueIds = [...new Set(inputDataIds)]
    if (!isRecentDeliveryCooldownEnabled(campaign.actionId, campaign.extraSettings)) {
      return {
        allowedInputDataIds: new Set(uniqueIds),
        pausedInputDataIds: new Set(),
        deferredInputDataIds: new Set(),
        pausedNotesByInputDataId: new Map()
      }
    }

    const rows = await this.supabase.applyCampaignDeliveryCooldown(campaign.id, account.id, uniqueIds)
    const returnedIds = new Set(rows.map(row => row.inputDataId))
    if (rows.length !== uniqueIds.length || uniqueIds.some(id => !returnedIds.has(id))) {
      throw new Error('RPC giới hạn gửi/đăng lặp trả về batch không đầy đủ.')
    }

    const allowedInputDataIds = new Set<number>()
    const pausedInputDataIds = new Set<number>()
    const deferredInputDataIds = new Set<number>()
    const pausedNotesByInputDataId = new Map<number, string>()
    for (const row of rows) {
      if (row.decision === 'allowed') {
        allowedInputDataIds.add(row.inputDataId)
      } else if (row.decision === 'paused_recent_delivery' || row.decision === 'paused_unidentifiable') {
        pausedInputDataIds.add(row.inputDataId)
        pausedNotesByInputDataId.set(
          row.inputDataId,
          row.note || 'Tạm dừng vì giới hạn gửi/đăng lặp.'
        )
      } else if (row.decision === 'deferred_batch_duplicate') {
        deferredInputDataIds.add(row.inputDataId)
      } else if (row.decision !== 'not_pending') {
        throw new Error(`RPC giới hạn gửi/đăng lặp trả về quyết định không hợp lệ: ${row.decision}`)
      }
    }

    return {
      allowedInputDataIds,
      pausedInputDataIds,
      deferredInputDataIds,
      pausedNotesByInputDataId
    }
  }

  private getRecentDeliveryCooldownTargetName(
    campaign: Campaign,
    detail: CampaignInputData | null | undefined
  ): string {
    if (!detail) return 'N/A'
    const values = campaign.actionId === ZALO_MESSAGE_PHONE_ACTION_ID || campaign.actionId === SMS_SEND_ACTION_ID
      ? [detail.phone, detail.name, detail.uid]
      : campaign.actionId === EMAIL_SEND_ACTION_ID
        ? [detail.email, detail.name, detail.uid]
        : [detail.name, detail.uid, detail.phone, detail.email]
    const distinct = values
      .map(value => String(value || '').trim())
      .filter((value, index, all) => value && all.indexOf(value) === index)
    return distinct.slice(0, 2).join(' - ') || 'N/A'
  }

  private async logRecentDeliveryCooldownPauses(
    campaign: Campaign,
    details: Array<CampaignInputData | null | undefined>,
    cooldown: DeliveryCooldownBatchResult
  ): Promise<void> {
    if (cooldown.pausedInputDataIds.size === 0) return
    const detailById = new Map(
      details.filter((detail): detail is CampaignInputData => Boolean(detail))
        .map(detail => [detail.id, detail] as const)
    )
    for (const inputDataId of cooldown.pausedInputDataIds) {
      const rawNote = cooldown.pausedNotesByInputDataId.get(inputDataId) || 'do giới hạn gửi/đăng lặp.'
      const note = rawNote.trim()
        .replace(/^Tạm dừng:\s*/iu, '')
        .replace(/^Tạm dừng vì\s*/iu, '')
        .replace(/\s+(?:Gửi|Đăng) lại từ \d{2}\/\d{2}\/\d{4}\.?$/iu, '') || 'do giới hạn gửi/đăng lặp.'
      const targetName = this.getRecentDeliveryCooldownTargetName(campaign, detailById.get(inputDataId))
      await this.logCampaignProgress(campaign, `⏸️ Bỏ qua "${targetName}": ${note}`)
    }
  }

  private async markZaloFriendBlocklistSkipped(
    campaign: Campaign,
    detail: CampaignInputData,
    blocklist: ZaloFriendBlocklistContext,
    options: { logProgress?: boolean } = {}
  ): Promise<void> {
    const groupName = blocklist.groupName || 'danh sách không gửi tin'
    const targetName = this.getInputDataDisplayName(campaign, detail)
    await this.supabase.updateCampaignInputData(detail.id, {
      status: 'hoàn thành',
      note: `Bỏ qua vì nằm trong danh sách không gửi tin: ${groupName}`,
      dateAction: new Date().toISOString()
    })
    if (options.logProgress !== false) {
      await this.logCampaignProgress(campaign, `🚫 Bỏ qua "${targetName}" vì nằm trong danh sách không gửi tin: ${groupName}`)
    }
  }

  private isZaloBirthdayCampaign(campaign: Campaign): boolean {
    return campaign.actionId === ZALO_MESSAGE_BIRTHDAY_ACTION_ID
  }

  private isZaloFriendRecommendationCampaign(campaign: Campaign): boolean {
    return campaign.actionId === ZALO_MESSAGE_FRIEND_RECOMMENDATION_ACTION_ID
  }

  private isZaloCancelSentFriendRequestCampaign(campaign: Campaign): boolean {
    return campaign.actionId === ZALO_CANCEL_SENT_FRIEND_REQUEST_ACTION_ID
  }

  private shouldMaterializeZaloFriendInputData(campaign: Campaign, details: CampaignInputData[]): boolean {
    if (!this.isZaloFriendAutoDataCampaign(campaign)) return false
    if (details.length > 0) return false
    return !campaign.extraSettings?.zaloFriendDataMaterializedAt
  }

  private shouldMaterializeZaloBirthdayInputData(
    campaign: Campaign,
    details: CampaignInputData[],
    businessNow: Date
  ): boolean {
    if (!this.isZaloBirthdayCampaign(campaign)) return false
    if (details.length > 0) return false
    return campaign.extraSettings?.zaloBirthdayDataMaterializedDate !== this.getVietnamDateKey(businessNow)
  }

  private shouldMaterializeZaloFriendRecommendationInputData(campaign: Campaign, details: CampaignInputData[]): boolean {
    if (!this.isZaloFriendRecommendationCampaign(campaign)) return false
    if (details.length > 0) return false
    return !campaign.extraSettings?.zaloFriendRecommendationDataMaterializedAt
  }

  private shouldMaterializeZaloCancelSentFriendRequestInputData(campaign: Campaign, details: CampaignInputData[]): boolean {
    if (!this.isZaloCancelSentFriendRequestCampaign(campaign)) return false
    return details.length === 0 || details.every(detail => detail.status === 'hoàn thành')
  }

  private isBrowserlessCampaign(campaign: Campaign): boolean {
    return this.isZaloBrowserlessCampaign(campaign)
      || campaign.actionId === EMAIL_SEND_ACTION_ID
  }

  private isZaloBrowserlessCampaign(campaign: Campaign): boolean {
    return campaign.actionId === ZALO_MESSAGE_PHONE_ACTION_ID
      || campaign.actionId === ZALO_MESSAGE_FRIEND_ACTION_ID
      || campaign.actionId === ZALO_MESSAGE_BIRTHDAY_ACTION_ID
      || campaign.actionId === ZALO_MESSAGE_GROUP_MEMBER_ACTION_ID
      || campaign.actionId === ZALO_MESSAGE_GROUP_REALTIME_ACTION_ID
      || campaign.actionId === ZALO_MESSAGE_REMARKETING_CUSTOMER_ACTION_ID
      || campaign.actionId === ZALO_MESSAGE_FRIEND_RECOMMENDATION_ACTION_ID
      || campaign.actionId === ZALO_MESSAGE_GROUP_ACTION_ID
      || campaign.actionId === ZALO_ADD_GROUP_MEMBER_ACTION_ID
      || campaign.actionId === ZALO_JOIN_GROUP_LINK_ACTION_ID
      || campaign.actionId === ZALO_CANCEL_SENT_FRIEND_REQUEST_ACTION_ID
  }

  private getInputDataDisplayName(campaign: Campaign, detail: CampaignInputData | null | undefined, fallback = 'N/A'): string {
    if (!detail) return fallback
    const values = campaign.actionId === ZALO_MESSAGE_PHONE_ACTION_ID
      ? [detail.phone, detail.name, detail.uid]
      : campaign.actionId === ZALO_MESSAGE_FRIEND_ACTION_ID ||
          campaign.actionId === ZALO_MESSAGE_BIRTHDAY_ACTION_ID ||
          campaign.actionId === ZALO_MESSAGE_GROUP_MEMBER_ACTION_ID ||
          campaign.actionId === ZALO_MESSAGE_GROUP_REALTIME_ACTION_ID ||
          campaign.actionId === ZALO_MESSAGE_REMARKETING_CUSTOMER_ACTION_ID ||
          campaign.actionId === ZALO_MESSAGE_FRIEND_RECOMMENDATION_ACTION_ID ||
          campaign.actionId === ZALO_MESSAGE_GROUP_ACTION_ID ||
          campaign.actionId === ZALO_ADD_GROUP_MEMBER_ACTION_ID ||
          campaign.actionId === ZALO_JOIN_GROUP_LINK_ACTION_ID ||
          campaign.actionId === ZALO_CANCEL_SENT_FRIEND_REQUEST_ACTION_ID
        ? [detail.name, detail.uid, detail.phone]
      : campaign.actionId === EMAIL_SEND_ACTION_ID
        ? [detail.email, detail.name, detail.uid]
        : [detail.name, detail.uid, detail.phone]
    for (const value of values) {
      const text = String(value || '').trim()
      if (text) return text
    }
    return fallback
  }

  private async resolveGroupPostApprovalForTarget(
    accountId: number,
    campaign: Campaign,
    detail: CampaignInputData | null
  ): Promise<{
    skipPostByKnownApproval: boolean
    requiresPostApproval: boolean | null
    source: string
  }> {
    const fallback = { skipPostByKnownApproval: false, requiresPostApproval: null, source: '' }
    if (
      campaign.actionId !== 'facebook_group_post' ||
      campaign.extraSettings?.skipPostIfGroupRequiresApproval !== true ||
      !detail?.uid
    ) {
      return fallback
    }

    try {
      const contact = await this.supabase.getGroupContactByTarget(accountId, detail.uid)
      const requiresPostApproval = contact?.requiresPostApproval ?? null
      return {
        skipPostByKnownApproval: requiresPostApproval === true,
        requiresPostApproval,
        source: contact ? 'account_contact' : ''
      }
    } catch (err) {
      console.error('Failed to resolve group post approval status:', err)
      return fallback
    }
  }

  private normalizeGroupPostShareName(value: unknown): string {
    return String(value || '').replace(/\s+/g, ' ').trim()
  }

  private getGroupPostShareNameKey(value: unknown): string {
    return this.normalizeGroupPostShareName(value).toLocaleLowerCase('vi-VN')
  }

  private async buildGroupPostShareTargets(
    campaign: Campaign,
    details: CampaignInputData[],
    currentDetail: CampaignInputData | null,
    consumedInputDataIds: Set<number>,
    maxShareCount: number,
    businessNow?: Date
  ): Promise<GroupPostShareTarget[]> {
    if (
      campaign.actionId !== GROUP_POST_ACTION_ID ||
      isNativeGroupPostShare(campaign.actionId, campaign.extraSettings) ||
      isGroupPostAnonymous(campaign.actionId, campaign.extraSettings) ||
      campaign.extraSettings?.enableGroupPostShareToJoinedGroups !== true ||
      maxShareCount <= 0
    ) {
      return []
    }

    const hasScheduledRunnableDetail = details.some(detail =>
      detail &&
      !detail.isDelete &&
      detail.status === 'chờ xử lý' &&
      !consumedInputDataIds.has(detail.id) &&
      Boolean(detail.schedule)
    )
    const scheduleNow = hasScheduledRunnableDetail
      ? businessNow || await this.getDatabaseBusinessNow()
      : null
    const nameCounts = new Map<string, number>()
    for (const detail of details) {
      if (!detail || detail.isDelete) continue
      const key = this.getGroupPostShareNameKey(detail.name)
      if (!key) continue
      nameCounts.set(key, (nameCounts.get(key) || 0) + 1)
    }

    const runnableDetails = details.filter(detail => {
      if (!detail || detail.isDelete || detail.status !== 'chờ xử lý') return false
      if (consumedInputDataIds.has(detail.id)) return false
      if (detail.schedule && scheduleNow && this.getFutureInputSchedule(detail, scheduleNow)) return false
      return !!this.normalizeGroupPostShareName(detail.name)
    })

    const targets: GroupPostShareTarget[] = []
    for (const detail of runnableDetails) {
      if (currentDetail && detail.id === currentDetail.id) continue
      const name = this.normalizeGroupPostShareName(detail.name)
      const key = this.getGroupPostShareNameKey(name)
      if (!key || (nameCounts.get(key) || 0) > 1) continue
      targets.push({
        id: detail.id,
        name,
        uid: String(detail.uid || '').trim() || undefined
      })
      if (targets.length >= 10) break
    }
    return targets
  }

  private async resolveGroupPostShareQuotaCapacity(
    account: AutoAccount,
    campaign: Campaign,
    limitConfig: CampaignActionLimitSettings | undefined,
    skipMainPost: boolean
  ): Promise<number> {
    if (
      campaign.actionId !== GROUP_POST_ACTION_ID ||
      isNativeGroupPostShare(campaign.actionId, campaign.extraSettings) ||
      isGroupPostAnonymous(campaign.actionId, campaign.extraSettings) ||
      campaign.extraSettings?.enableGroupPostShareToJoinedGroups !== true ||
      skipMainPost
    ) {
      return 0
    }

    try {
      const actionCode = 'fb_post_group'
      const entitlements = await loadCurrentUserEffectiveEntitlements()
      const actionLimitConfig = this.getActionLimitConfig(actionCode, limitConfig, account, entitlements)
      const limitStatus = await this.supabase.getAccountRateLimitStatus(
        account.id,
        actionCode,
        this.getAccountActionName(actionCode),
        actionLimitConfig
      )
      if (!limitStatus.ok) return 0

      const dailyLimit = Number(limitStatus.dailyLimit ?? actionLimitConfig?.dailyLimit ?? 30)
      const dailyActionCount = Number(limitStatus.dailyActionCount ?? 0)
      const windowLimit = Number(limitStatus.windowLimit ?? actionLimitConfig?.rateLimitCount ?? 9)
      const windowActionCount = Number(limitStatus.windowActionCount ?? limitStatus.currentCount ?? 0)
      const dailyRemaining = Number.isFinite(dailyLimit) ? Math.max(0, dailyLimit - dailyActionCount) : 4
      const windowRemaining = Number.isFinite(windowLimit) ? Math.max(0, windowLimit - windowActionCount) : 4
      const remainingAfterMainPost = Math.min(dailyRemaining, windowRemaining) - 1
      return Math.min(3, Math.max(0, remainingAfterMainPost))
    } catch (err) {
      console.error('Failed to resolve group post share quota capacity:', err)
      return 0
    }
  }

  private normalizeSuggestedFriendsCount(value: unknown): number {
    const parsed = Math.floor(Number(value))
    if (!Number.isFinite(parsed)) return 10
    return Math.max(1, parsed)
  }

  private async createMaterializedCampaignInputDataBatch(
    rows: Partial<CampaignInputData>[],
    beforeChunk?: () => void
  ): Promise<void> {
    await this.supabase.createCampaignInputDataBatchWithRollback(rows, beforeChunk)
  }

  private async collectSuggestedFriendInputData(
    account: AutoAccount,
    campaign: Campaign,
    workflowId: number
  ): Promise<CampaignInputData[] | null> {
    const count = this.normalizeSuggestedFriendsCount(campaign.extraSettings?.suggestedFriendsCount)

    await this.logCampaignProgress(campaign, `ℹ️ Bắt đầu lấy ${count} đề xuất bạn bè từ Facebook`)

    const automationPage = await this.getAutomationPage(account, campaign.id)
    const page = automationPage.page
    if (!page) throw new Error('Không khởi tạo được trình duyệt cho Facebook')
    const abort = new AbortController()
    this.activeV2Aborts.set(campaign.id, abort)
    if (account.flatformType === 'zalo' && this.zaloRuntimeBlockedForRestart) abort.abort()
    if (automationPage.source === 'background') {
      this.startBackgroundPreview(account.id, campaign.id, page)
    }

    try {
      // Suggested-friend collection is a standalone browser workflow which
      // runs before ordinary input rows exist, so reserve an empty-ID unit at
      // the final point immediately before its external side effects.
      if (!await this.beginCampaignRunUnit(account, campaign, [])) return null
      this.markCampaignRunUnitStarted(campaign.id)
      const result = await this.engineV2.run(workflowId, {
        accountId: account.id,
        campaignId: campaign.id,
        campaignName: campaign.name,
        collectSuggestedFriendsOnly: true,
        count,
        suggestedFriendsCount: count
      }, page, {
        organizationId: campaign.organizationId ?? account.organizationId ?? null,
        accountId: account.id,
        campaignId: campaign.id,
        signal: abort.signal,
        persist: true,
        onStepProgress: (step: RunStepV2) => {
          try { this.mainWindow.webContents.send(IPC_EVENTS_V2.RUN_PROGRESS, { runKey: `campaign-${campaign.id}`, step }) } catch {}
        },
        onLog: (entry) => {
          try { this.mainWindow.webContents.send(IPC_EVENTS_V2.RUN_LOG, { runKey: `campaign-${campaign.id}`, ...entry }) } catch {}
        }
      })

      if (result.status !== 'completed') {
        throw new Error(result.error || 'Không lấy được đề xuất bạn bè')
      }

      const profiles = this.normalizeSuggestedFriendProfiles(result.output.suggestedProfiles, count)
      if (profiles.length === 0) return []

      await this.createMaterializedCampaignInputDataBatch(
        profiles.map<Partial<CampaignInputData>>(profile => ({
          campaignId: campaign.id,
          name: profile.name,
          uid: profile.uid,
          status: 'chờ xử lý',
          note: ''
        }))
      )

      await this.logCampaignProgress(campaign, `✅ Đã thêm ${profiles.length} đề xuất bạn bè vào chiến dịch "${campaign.name}"`)
      return await this.supabase.listCampaignInputData(campaign.id)
    } catch (error) {
      this.rememberFailedCampaignRun(account, campaign, error)
      throw error
    } finally {
      if (automationPage.source === 'background') {
        this.stopBackgroundPreview(account.id, campaign.id)
      }
      this.activeV2Aborts.delete(campaign.id)
      if (!this.failedCampaignRuns.has(campaign.id) && !await this.settleActiveCampaignRunUnit(account, campaign)) {
        throw new CampaignRunUnitOwnershipLostError(campaign.id)
      }
    }
  }

  private firstNonEmptyString(...values: unknown[]): string {
    for (const value of values) {
      const text = String(value ?? '').trim()
      if (text) return text
    }
    return ''
  }

  private normalizeVietnamMobilePhone(value: unknown): string {
    return normalizeSharedVietnamMobilePhone(value)
  }

  private firstNormalizedVietnamMobilePhone(...values: unknown[]): string {
    for (const value of values) {
      const phone = this.normalizeVietnamMobilePhone(value)
      if (phone) return phone
    }
    return ''
  }

  private phoneInputText(value: unknown): string {
    if (value === null || value === undefined) return ''
    if (typeof value === 'number') {
      return Number.isFinite(value) ? Math.trunc(value).toString() : ''
    }
    const text = String(value).trim()
    if (/^[+-]?\d+(?:\.\d+)?e[+-]?\d+$/i.test(text)) {
      const parsed = Number(text)
      return Number.isFinite(parsed) ? Math.trunc(parsed).toString() : text
    }
    return text
  }

  private nullableNumber(value: unknown): number | null {
    if (value === null || value === undefined || value === '') return null
    const parsed = Number(value)
    return Number.isFinite(parsed) ? parsed : null
  }

  private stringArray(value: unknown): string[] {
    if (!Array.isArray(value)) return []
    return value
      .map(item => String(item ?? '').trim())
      .filter(Boolean)
  }

  private normalizeZaloGroupInviteLink(value: unknown): string {
    const raw = String(value || '').trim()
    if (!raw) return ''
    const withProtocol = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`
    try {
      const url = new URL(withProtocol)
      const hostname = url.hostname.replace(/^www\./i, '').toLowerCase()
      const parts = url.pathname.split('/').filter(Boolean)
      let groupCode = ''
      if (hostname === 'zalo.me' || hostname.endsWith('.zalo.me')) {
        if (parts[0]?.toLowerCase() !== 'g') return ''
        groupCode = parts[1] || ''
      } else if (hostname === 'zaloapp.com' || hostname.endsWith('.zaloapp.com')) {
        if (parts[0]?.toLowerCase() !== 'qr' || parts[1]?.toLowerCase() !== 'g') return ''
        groupCode = parts[2] || ''
      } else {
        return ''
      }
      return groupCode ? `https://zalo.me/g/${groupCode}` : ''
    } catch {
      return ''
    }
  }

  private recordValue(value: unknown): Record<string, unknown> {
    return value && typeof value === 'object' && !Array.isArray(value)
      ? { ...(value as Record<string, unknown>) }
      : {}
  }

  private getOwnNullableNumber(raw: Record<string, unknown>, ...keys: string[]): number | undefined {
    for (const key of keys) {
      if (!Object.prototype.hasOwnProperty.call(raw, key)) continue
      const value = this.nullableNumber(raw[key])
      if (value !== null) return value
    }
    return undefined
  }

  private mapZaloApiRawUserContact(
    accountId: number,
    rawInput: Record<string, unknown>,
    source: string,
    fallbackUid?: string
  ): ZaloUserContactInput | null {
    const raw = this.recordValue(rawInput)
    const zaloUid = this.firstNonEmptyString(raw.userId, raw.uid, raw.id, raw.globalId, fallbackUid)
    if (!zaloUid) return null

    const isFr = this.getOwnNullableNumber(raw, 'isFr', 'is_fr')
    return {
      accountId,
      zaloUid,
      contactSource: source,
      userId: this.firstNonEmptyString(raw.userId) || null,
      username: this.firstNonEmptyString(raw.username) || null,
      displayName: this.firstNonEmptyString(raw.displayName, raw.display_name) || null,
      zaloName: this.firstNonEmptyString(raw.zaloName, raw.zalo_name) || null,
      avatar: this.firstNonEmptyString(raw.avatar) || null,
      bgavatar: this.firstNonEmptyString(raw.bgavatar) || null,
      cover: this.firstNonEmptyString(raw.cover) || null,
      gender: this.nullableNumber(raw.gender),
      dob: this.nullableNumber(raw.dob),
      sdob: this.firstNonEmptyString(raw.sdob) || null,
      status: this.firstNonEmptyString(raw.status) || null,
      phoneNumber: this.firstNonEmptyString(raw.phoneNumber, raw.phone) || null,
      isFr,
      isBlocked: this.nullableNumber(raw.isBlocked),
      lastActionTime: this.nullableNumber(raw.lastActionTime),
      lastUpdateTime: this.nullableNumber(raw.lastUpdateTime),
      isActive: this.nullableNumber(raw.isActive),
      key: this.nullableNumber(raw.key),
      type: this.nullableNumber(raw.type),
      isActivePC: this.nullableNumber(raw.isActivePC),
      isActiveWeb: this.nullableNumber(raw.isActiveWeb),
      isValid: this.nullableNumber(raw.isValid),
      userKey: this.firstNonEmptyString(raw.userKey) || null,
      accountStatus: this.nullableNumber(raw.accountStatus),
      oaInfo: raw.oaInfo,
      userMode: this.nullableNumber(raw.userMode ?? raw.user_mode),
      globalId: this.firstNonEmptyString(raw.globalId) || null,
      bizPkg: raw.bizPkg,
      createdTs: this.nullableNumber(raw.createdTs),
      oaStatus: raw.oaStatus ?? raw.oa_status,
      rawPayload: raw
    }
  }

  private mapZaloApiRawGroupContact(
    accountId: number,
    rawInput: Record<string, unknown>,
    source: string,
    fallbackLink?: string,
    isJoined = true
  ): ZaloGroupContactInput | null {
    const raw = this.recordValue(rawInput)
    const zaloGroupId = this.firstNonEmptyString(raw.groupId, raw.gridId, raw.id)
    if (!zaloGroupId) return null
    const link = this.firstNonEmptyString(raw.link, fallbackLink)
    return {
      accountId,
      zaloGroupId,
      isJoined,
      name: this.firstNonEmptyString(raw.name) || null,
      description: this.firstNonEmptyString(raw.desc, raw.description) || null,
      link: link || null,
      groupType: this.nullableNumber(raw.type),
      creatorUid: this.firstNonEmptyString(raw.creatorId) || null,
      version: this.firstNonEmptyString(raw.version) || null,
      avatar: this.firstNonEmptyString(raw.avt, raw.avatar) || null,
      fullAvatar: this.firstNonEmptyString(raw.fullAvt, raw.fullAvatar) || null,
      memberIds: this.stringArray(raw.memberIds),
      adminIds: this.stringArray(raw.adminIds),
      currentMems: raw.currentMems,
      updateMems: raw.updateMems,
      admins: raw.admins,
      hasMoreMember: this.nullableNumber(raw.hasMoreMember),
      subType: this.nullableNumber(raw.subType),
      totalMember: this.nullableNumber(raw.totalMember),
      maxMember: this.nullableNumber(raw.maxMember),
      setting: raw.setting,
      createdTime: this.nullableNumber(raw.createdTime),
      visibility: this.nullableNumber(raw.visibility),
      globalId: this.firstNonEmptyString(raw.globalId) || null,
      e2ee: this.nullableNumber(raw.e2ee),
      status: this.nullableNumber(raw.status),
      extraInfo: raw.extraInfo,
      memVerList: this.stringArray(raw.memVerList),
      pendingApprove: raw.pendingApprove,
      rawPayload: {
        ...raw,
        source,
        link
      }
    }
  }

  private mapZaloFoundUserContact(
    accountId: number,
    user: ZaloFoundUser,
    source: string
  ): ZaloUserContactInput | null {
    const raw = {
      ...this.recordValue(user.raw),
      uid: user.uid,
      phoneNumber: user.phone,
      displayName: user.displayName,
      zaloName: user.originalName,
      gender: user.gender,
      avatar: user.avatar
    }
    return this.mapZaloApiRawUserContact(accountId, raw, source, user.uid)
  }

  private async upsertZaloApiUserContacts(contacts: Array<ZaloUserContactInput | null>): Promise<void> {
    const validContacts = contacts.filter((contact): contact is ZaloUserContactInput => !!contact)
    if (validContacts.length === 0) return
    await this.supabase.upsertZaloCampaignUserContacts(validContacts)
  }

  private async upsertZaloFoundUserContact(
    account: AutoAccount,
    user: ZaloFoundUser,
    source: string
  ): Promise<void> {
    await this.upsertZaloApiUserContacts([
      this.mapZaloFoundUserContact(account.id, user, source)
    ])
  }

  private async upsertZaloJoinGroupLinkContact(
    account: AutoAccount,
    result: ZaloJoinGroupLinkResult,
    isJoined: boolean
  ): Promise<void> {
    const contact = this.mapZaloApiRawGroupContact(
      account.id,
      result.group,
      ZALO_JOIN_GROUP_LINK_ACTION_ID,
      result.link,
      isJoined
    )
    if (!contact) return
    await this.supabase.upsertZaloGroupContacts([contact], { markMissingDeleted: false })
  }

  private async upsertZaloResolvedProfileTarget(
    account: AutoAccount,
    target: ZaloResolvedTarget,
    source: string
  ): Promise<void> {
    const raw = this.recordValue(target.raw)
    const profile = this.recordValue(raw.profile)
    if (Object.keys(profile).length === 0) return
    await this.upsertZaloApiUserContacts([
      this.mapZaloApiRawUserContact(
        account.id,
        {
          ...profile,
          uid: this.firstNonEmptyString(raw.profileUid, profile.uid, profile.userId)
        },
        source,
        this.firstNonEmptyString(raw.profileUid, target.uid)
      )
    ])
  }

  private getAkaBizTagIdsForCampaign(campaign: Campaign): number[] {
    if (
      campaign.actionId === ZALO_MESSAGE_BIRTHDAY_ACTION_ID ||
      this.shouldUseZaloShareMessageBatch(campaign) ||
      campaign.extraSettings?.enableAkaBizTag !== true
    ) {
      return []
    }

    const seen = new Set<number>()
    const ids: number[] = []
    const rawIds = Array.isArray(campaign.extraSettings?.akaBizTagIds)
      ? campaign.extraSettings.akaBizTagIds
      : []
    for (const rawId of rawIds) {
      const id = Number(rawId)
      if (!Number.isFinite(id) || id <= 0 || seen.has(id)) continue
      seen.add(id)
      ids.push(id)
    }
    return ids
  }

  private getAkaBizTargetUids(target: ZaloResolvedTarget, contactType: ContactType): string[] {
    const uid = this.firstNonEmptyString(target.uid)
    if (!uid) return []
    if (contactType !== 'group') return [uid]

    const withoutPrefix = uid.replace(/^g/i, '')
    return Array.from(new Set([uid, withoutPrefix].map(value => value.trim()).filter(Boolean)))
  }

  private async applyAkaBizTagsToZaloTarget(
    account: AutoAccount,
    campaign: Campaign,
    target: ZaloResolvedTarget | null | undefined,
    contactType: ContactType,
    inputDataId: number
  ): Promise<void> {
    const tagIds = this.getAkaBizTagIdsForCampaign(campaign)
    if (tagIds.length === 0 || !target?.uid) return

    const uids = this.getAkaBizTargetUids(target, contactType)
    if (uids.length === 0) return

    try {
      this.throwIfZaloRuntimeStopping(campaign.id)
      // This is the scheduler's owner, not the account transport (Desktop can
      // use a remote Zalo transport while retaining its Desktop credentials).
      const result = this.runtimeTarget === 'server'
        ? await this.supabase.applyZaloServerCampaignTags({
          campaignId: campaign.id,
          accountId: account.id,
          inputDataId,
          runtimeClaimToken: this.campaignRunBoundaries.get(campaign.id)?.runtimeClaimToken || '',
          runtimeUnitToken: this.activeCampaignRunUnits.get(campaign.id)?.runtimeUnitToken || '',
          contactType,
          targetUid: target.uid,
          tagIds
        })
        : await this.supabase.applyAkaBizTagsToContactTargets(
          uids.map(uid => ({
            accountId: account.id,
            contactType,
            uid
          })),
          tagIds
        )
      this.throwIfZaloRuntimeStopping(campaign.id)
      if (result.count > 0) {
        const label = contactType === 'group'
          ? `group ${this.getZaloTargetLabel(target)}`
          : this.getZaloTargetLabel(target)
        await this.logCampaignProgress(campaign, `🏷️ Đã gắn tag akaBiz cho ${label}`)
      } else {
        console.warn('[CampaignScheduler] No existing contact found for akaBiz tags', {
          accountId: account.id,
          campaignId: campaign.id,
          contactType,
          uid: target.uid,
          tagIds
        })
      }
    } catch (err) {
      this.throwIfZaloRuntimeStopping(campaign.id)
      const message = err instanceof Error ? err.message : String(err)
      console.warn('[CampaignScheduler] Failed to apply akaBiz contact tags:', {
        accountId: account.id,
        campaignId: campaign.id,
        contactType,
        uid: target.uid,
        message
      })
      await this.logCampaignProgress(campaign, `⚠️ Không thể gắn tag akaBiz cho ${this.getZaloTargetLabel(target)}: ${message}`)
    }
  }

  private normalizeZaloFriendProfile(raw: Record<string, unknown>): ZaloFriendMaterializedProfile | null {
    const uid = this.firstNonEmptyString(raw.userId, raw.uid, raw.id)
    if (!uid) return null
    return {
      uid,
      name: this.firstNonEmptyString(raw.displayName, raw.zaloName, raw.username, raw.name, uid),
      phone: this.firstNonEmptyString(raw.phoneNumber, raw.phone),
      sdob: this.firstNonEmptyString(raw.sdob),
      raw
    }
  }

  private getZaloFriendSourceTagIds(campaign: Campaign): string[] {
    const extra = campaign.extraSettings || {}
    const rawIds = Array.isArray(extra.zaloFriendSourceTagIds) ? extra.zaloFriendSourceTagIds : []
    const seen = new Set<string>()
    const tagIds: string[] = []

    rawIds.forEach((rawId) => {
      const id = String(rawId ?? '').trim()
      if (!id || seen.has(id)) return
      seen.add(id)
      tagIds.push(id)
    })

    return tagIds
  }

  private getZaloFriendSourceTagLogLabel(campaign: Campaign, tagIds: string[]): string {
    const rawNames = Array.isArray(campaign.extraSettings?.zaloFriendSourceTagNames)
      ? campaign.extraSettings.zaloFriendSourceTagNames
      : []
    return tagIds
      .map((id, index) => String(rawNames[index] || id).trim() || id)
      .join(', ')
  }

  private getZaloCampaignReadDelayMs(): number {
    return Math.floor(
      Math.random() * (ZALO_CAMPAIGN_READ_MAX_DELAY_MS - ZALO_CAMPAIGN_READ_MIN_DELAY_MS + 1)
    ) + ZALO_CAMPAIGN_READ_MIN_DELAY_MS
  }

  private isZalo429Error(value: unknown): boolean {
    if (typeof value === 'string') {
      return /\b429\b|too many requests/i.test(value)
    }
    if (!value || typeof value !== 'object') return false

    const error = value as {
      code?: unknown
      message?: unknown
      status?: unknown
      statusCode?: unknown
      response?: { status?: unknown; statusCode?: unknown }
      cause?: unknown
      originalError?: unknown
    }
    if (
      Number(error.code) === 429 ||
      Number(error.status) === 429 ||
      Number(error.statusCode) === 429 ||
      Number(error.response?.status) === 429 ||
      Number(error.response?.statusCode) === 429
    ) return true
    if (typeof error.message === 'string' && this.isZalo429Error(error.message)) return true
    if (error.cause !== value && this.isZalo429Error(error.cause)) return true
    return error.originalError !== value && this.isZalo429Error(error.originalError)
  }

  private getSafeZaloCampaignReadMessage(error: unknown): string | undefined {
    if (this.isZalo429Error(error)) {
      return 'Zalo đang giới hạn tần suất request (HTTP 429). Vui lòng chờ một lúc rồi tiếp tục chiến dịch.'
    }

    const errorName = error instanceof Error
      ? error.name
      : String((error as { name?: unknown } | null)?.name || '').trim()
    const isTrustedZaloReadError = error instanceof ZaloApiError || [
      'ZcaApiError',
      'ZaloApiError',
      'ZaloChatApiRequestError',
      'ZaloChatDataScanError'
    ].includes(errorName)
    if (!isTrustedZaloReadError) return undefined

    const rawMessage = this.getZaloErrorMessage(error)
    if (!rawMessage || rawMessage === '[object Object]') return undefined

    const sanitized = rawMessage
      .replace(/\s+/g, ' ')
      .replace(/\bBearer\s+[^\s,;]+/gi, 'Bearer [đã ẩn]')
      .replace(/https?:\/\/[^\s]+/gi, '[URL đã ẩn]')
      .replace(
        /\b(cookie|authorization)\b\s*[:=]\s*(?:"[^"]*"|'[^']*'|[^,}]+)/gi,
        '$1=[đã ẩn]'
      )
      .replace(
        /\b(token|zpsid|zpw_sek|imei|session(?:[_-]?key)?|proxy(?:[_-]?url)?)\b\s*[:=]\s*(?:"[^"]*"|'[^']*'|[^\s,;}]+)/gi,
        '$1=[đã ẩn]'
      )
      .trim()
      .slice(0, 500)
    return sanitized || undefined
  }

  private wrapZaloCampaignReadError(error: unknown): ZaloCampaignReadError {
    if (error instanceof ZaloCampaignReadError) return error
    return new ZaloCampaignReadError(error, this.getSafeZaloCampaignReadMessage(error))
  }

  private async waitForZaloCampaignReadDelay(
    account: AutoAccount,
    campaign: Campaign,
    delayMs: number
  ): Promise<boolean> {
    const result = await this.sleepBetweenTargets(campaign, delayMs / 1000, account)
    if (result.status === 'paused') {
      await this.completePauseAtBoundary(account, campaign)
      return false
    }
    if (result.status === 'hard-stop') {
      await this.stopCampaignForAccountCondition(account, campaign, result.reason)
      await this.releaseRunningAccount(account.id)
      return false
    }
    if (result.status !== 'completed') return false
    this.throwIfZaloRuntimeStopping(campaign.id)
    return true
  }

  private async paceZaloCampaignRead(
    account: AutoAccount,
    campaign: Campaign,
    operationLabel: string
  ): Promise<boolean> {
    const delayMs = this.getZaloCampaignReadDelayMs()
    await this.logCampaignProgress(
      campaign,
      `⏳ Chờ ${(delayMs / 1000).toFixed(1)} giây trước khi ${operationLabel}...`
    )
    return await this.waitForZaloCampaignReadDelay(account, campaign, delayMs)
  }

  private async runZaloCampaignReadWith429Retry<T>(
    account: AutoAccount,
    campaign: Campaign,
    operationLabel: string,
    operation: () => Promise<T>
  ): Promise<ZaloCampaignReadResult<T>> {
    let retryIndex = 0
    while (true) {
      this.throwIfZaloRuntimeStopping(campaign.id)
      try {
        const value = await operation()
        this.throwIfZaloRuntimeStopping(campaign.id)
        return { status: 'completed', value }
      } catch (error) {
        this.throwIfZaloRuntimeStopping(campaign.id)
        if (
          !this.isZalo429Error(error) ||
          retryIndex >= ZALO_CAMPAIGN_READ_429_RETRY_DELAYS_MS.length
        ) {
          throw this.wrapZaloCampaignReadError(error)
        }
      }

      const retryDelayMs = ZALO_CAMPAIGN_READ_429_RETRY_DELAYS_MS[retryIndex]
      await this.logCampaignProgress(
        campaign,
        `⚠️ Zalo đang giới hạn request khi ${operationLabel}. Tự thử lại sau ${retryDelayMs / 1000} giây (${retryIndex + 1}/${ZALO_CAMPAIGN_READ_429_RETRY_DELAYS_MS.length})...`
      )
      if (!await this.waitForZaloCampaignReadDelay(account, campaign, retryDelayMs)) {
        return { status: 'interrupted' }
      }
      retryIndex += 1
    }
  }

  private async materializeZaloFriendInputData(account: AutoAccount, campaign: Campaign): Promise<CampaignInputData[] | null> {
    if (!this.zaloRuntime) throw new Error('Zalo runtime chưa sẵn sàng')
    this.throwIfZaloRuntimeStopping(campaign.id)
    const mode = this.getZaloFriendTargetMode(campaign)
    const sourceTagIds = this.getZaloFriendSourceTagIds(campaign)
    let allowedUidKeys: Set<string> | null = null

    if (mode === ZALO_FRIEND_TARGET_MODE_TAGGED) {
      if (sourceTagIds.length === 0) {
        await this.logCampaignProgress(campaign, '⚠️ Chưa chọn tag nguồn Zalo để lấy danh sách bạn bè')
        return []
      }
      await this.logCampaignProgress(campaign, `🔄 Đang lấy danh sách hội thoại trong ${sourceTagIds.length} tag Zalo: ${this.getZaloFriendSourceTagLogLabel(campaign, sourceTagIds)}`)
      if (!await this.paceZaloCampaignRead(account, campaign, 'đọc danh sách tag Zalo')) return null
      const labelsResult = await this.runZaloCampaignReadWith429Retry(
        account,
        campaign,
        'đọc danh sách tag Zalo',
        () => this.zaloRuntime!.listLabels(account.id)
      )
      if (labelsResult.status === 'interrupted') return null
      const conversationUids: string[] = []
      for (const tagId of sourceTagIds) {
        const numericTagId = Number(tagId)
        if (!Number.isFinite(numericTagId) || numericTagId <= 0) throw new Error('Tag Zalo không hợp lệ')
        const label = labelsResult.value.find(item => Number(item.id) === numericTagId)
        if (!label) throw new Error('Tag Zalo không tồn tại')
        conversationUids.push(...(label.conversations || []))
      }
      allowedUidKeys = new Set(conversationUids.map(uid => this.normalizeUidForCompare(uid)).filter(Boolean))
      if (allowedUidKeys.size === 0) {
        await this.updateCampaignAndBroadcast(campaign.id, {
          extraSettings: {
            ...(campaign.extraSettings || {}),
            zaloFriendDataMaterializedAt: new Date().toISOString(),
            zaloFriendMaterializedCount: 0
          }
        })
        await this.logCampaignProgress(campaign, `⚠️ Các tag Zalo đã chọn chưa có bạn bè nào`)
        return []
      }
    }

    await this.logCampaignProgress(campaign, mode === ZALO_FRIEND_TARGET_MODE_TAGGED
      ? '🔄 Đang quét danh sách bạn bè Zalo live để lọc theo tag'
      : '🔄 Đang quét toàn bộ danh sách bạn bè Zalo live')
    if (!await this.paceZaloCampaignRead(account, campaign, 'đọc trang 1 danh sách bạn bè Zalo')) return null

    const profiles: ZaloFriendMaterializedProfile[] = []
    const seen = new Set<string>()
    // V729: bạn bè tài khoản đang chặn không vào chiến dịch khi ô "Không gửi tin đến Zalo đã bị tài khoản chặn" còn tích
    // (thiếu khoá = tích); vẫn lưu danh bạ để giữ cờ chặn mới nhất. Như lõi engine (materialize.ts).
    const skipBlocked = campaign.extraSettings?.zaloSkipBlockedByAccount !== false
    const blocked = new Map<string, ZaloFriendMaterializedProfile>()
    let page = 1
    while (true) {
      this.throwIfZaloRuntimeStopping(campaign.id)
      const rowsResult = await this.runZaloCampaignReadWith429Retry(
        account,
        campaign,
        `đọc trang ${page} danh sách bạn bè Zalo`,
        () => this.zaloRuntime!.getAllFriendsPage(account.id, ZALO_FRIEND_PAGE_SIZE, page)
      )
      if (rowsResult.status === 'interrupted') return null
      const rows = rowsResult.value
      this.throwIfZaloRuntimeStopping(campaign.id)
      for (const row of rows) {
        const profile = this.normalizeZaloFriendProfile(row)
        if (!profile) continue
        const key = this.normalizeUidForCompare(profile.uid)
        if (!key) continue
        if (allowedUidKeys && !allowedUidKeys.has(key)) continue
        // Xét cờ chặn cả ở dòng trùng người: một dòng có cờ chặn là coi như đang chặn.
        if (skipBlocked && (profile.raw.isBlocked === true || Number(profile.raw.isBlocked) === 1)) {
          if (!blocked.has(key)) blocked.set(key, profile)
          continue
        }
        if (seen.has(key)) continue
        seen.add(key)
        profiles.push(profile)
      }
      if (rows.length < ZALO_FRIEND_PAGE_SIZE) break
      page += 1
      if (!await this.paceZaloCampaignRead(account, campaign, `đọc trang ${page} danh sách bạn bè Zalo`)) {
        return null
      }
    }

    if (blocked.size > 0) {
      const kept = profiles.filter(profile => !blocked.has(this.normalizeUidForCompare(profile.uid)))
      profiles.splice(0, profiles.length, ...kept)
    }
    this.throwIfZaloRuntimeStopping(campaign.id)
    await this.upsertZaloApiUserContacts(
      [...profiles, ...blocked.values()].map(profile => this.mapZaloApiRawUserContact(account.id, profile.raw, campaign.actionId))
    )

    if (blocked.size > 0) await this.logCampaignProgress(campaign, `ℹ️ Bỏ qua ${blocked.size} bạn bè tài khoản đã chặn`)
    if (profiles.length > 0) {
      this.throwIfZaloRuntimeStopping(campaign.id)
      await this.createMaterializedCampaignInputDataBatch(
        profiles.map<Partial<CampaignInputData>>(profile => ({
          campaignId: campaign.id,
          name: profile.name,
          uid: profile.uid,
          phone: profile.phone || '',
          status: 'chờ xử lý',
          note: ''
        })),
        () => this.throwIfZaloRuntimeStopping(campaign.id)
      )
    }
    this.throwIfZaloRuntimeStopping(campaign.id)

    const nextExtraSettings = {
      ...(campaign.extraSettings || {}),
      zaloFriendDataMaterializedAt: new Date().toISOString(),
      zaloFriendMaterializedCount: profiles.length
    }
    campaign.extraSettings = nextExtraSettings
    await this.updateCampaignAndBroadcast(campaign.id, { extraSettings: nextExtraSettings })
    await this.logCampaignProgress(campaign, `✅ Đã thêm ${profiles.length} bạn bè Zalo vào chiến dịch "${campaign.name}"`)
    return await this.supabase.listCampaignInputData(campaign.id)
  }

  private isZaloBirthdayToday(sdob: unknown, todayDdMm: string): boolean {
    const text = String(sdob ?? '').trim()
    return text.length >= 5 && text.slice(0, 5) === todayDdMm
  }

  private async materializeZaloBirthdayInputData(
    account: AutoAccount,
    campaign: Campaign,
    businessNow: Date
  ): Promise<CampaignInputData[] | null> {
    if (!this.zaloRuntime) throw new Error('Zalo runtime chưa sẵn sàng')
    this.throwIfZaloRuntimeStopping(campaign.id)
    const todayDateKey = this.getVietnamDateKey(businessNow)
    const todayDdMm = this.getVietnamBirthdayKey(businessNow)

    await this.logCampaignProgress(campaign, `🔄 Đang quét danh sách bạn bè Zalo live để lọc sinh nhật ${todayDdMm}`)
    if (!await this.paceZaloCampaignRead(account, campaign, 'đọc trang 1 danh sách bạn bè Zalo')) return null

    const profiles: ZaloFriendMaterializedProfile[] = []
    const seen = new Set<string>()
    let page = 1
    while (true) {
      this.throwIfZaloRuntimeStopping(campaign.id)
      const rowsResult = await this.runZaloCampaignReadWith429Retry(
        account,
        campaign,
        `đọc trang ${page} danh sách bạn bè Zalo`,
        () => this.zaloRuntime!.getAllFriendsPage(account.id, ZALO_FRIEND_PAGE_SIZE, page)
      )
      if (rowsResult.status === 'interrupted') return null
      const rows = rowsResult.value
      this.throwIfZaloRuntimeStopping(campaign.id)
      for (const row of rows) {
        const profile = this.normalizeZaloFriendProfile(row)
        if (!profile || !this.isZaloBirthdayToday(profile.sdob, todayDdMm)) continue
        const key = this.normalizeUidForCompare(profile.uid)
        if (!key || seen.has(key)) continue
        seen.add(key)
        profiles.push(profile)
      }
      if (rows.length < ZALO_FRIEND_PAGE_SIZE) break
      page += 1
      if (!await this.paceZaloCampaignRead(account, campaign, `đọc trang ${page} danh sách bạn bè Zalo`)) {
        return null
      }
    }

    this.throwIfZaloRuntimeStopping(campaign.id)
    await this.upsertZaloApiUserContacts(
      profiles.map(profile => this.mapZaloApiRawUserContact(account.id, profile.raw, campaign.actionId))
    )

    if (profiles.length > 0) {
      this.throwIfZaloRuntimeStopping(campaign.id)
      await this.createMaterializedCampaignInputDataBatch(
        profiles.map<Partial<CampaignInputData>>(profile => ({
          campaignId: campaign.id,
          name: profile.name,
          uid: profile.uid,
          phone: profile.phone || '',
          status: 'chờ xử lý',
          note: ''
        })),
        () => this.throwIfZaloRuntimeStopping(campaign.id)
      )
    }
    this.throwIfZaloRuntimeStopping(campaign.id)

    const nextExtraSettings = {
      ...(campaign.extraSettings || {}),
      zaloBirthdayDataMaterializedDate: todayDateKey,
      zaloBirthdayMaterializedCount: profiles.length
    }
    campaign.extraSettings = nextExtraSettings
    await this.updateCampaignAndBroadcast(campaign.id, { extraSettings: nextExtraSettings })

    if (profiles.length === 0) {
      return []
    }

    await this.logCampaignProgress(campaign, `✅ Đã thêm ${profiles.length} bạn bè sinh nhật hôm nay vào chiến dịch "${campaign.name}"`)
    return await this.supabase.listCampaignInputData(campaign.id)
  }

  private normalizeZaloFriendRecommendationCount(value: unknown): number {
    const parsed = Math.floor(Number(value))
    if (!Number.isFinite(parsed)) return 10
    return Math.max(1, parsed)
  }

  private async markZaloFriendRecommendationMaterialized(campaign: Campaign, count: number): Promise<void> {
    const nextExtraSettings = {
      ...(campaign.extraSettings || {}),
      zaloFriendRecommendationDataMaterializedAt: new Date().toISOString(),
      zaloFriendRecommendationMaterializedCount: count
    }
    campaign.extraSettings = nextExtraSettings
    await this.updateCampaignAndBroadcast(campaign.id, { extraSettings: nextExtraSettings })
  }

  private getZaloFriendRecommendationEmptyReason(input: {
    hasRecommendationList: boolean
    totalItems: number
    recommendedItems: number
    missingUidItems: number
  }): string {
    if (!input.hasRecommendationList) return 'Zalo không trả danh sách đề xuất để chạy'
    if (input.totalItems === 0) return 'Zalo không có danh sách đề xuất để chạy'
    if (input.recommendedItems === 0) return 'Zalo không có danh sách đề xuất để chạy'
    if (input.missingUidItems >= input.recommendedItems) return 'Danh sách đề xuất Zalo không có UID hợp lệ để chạy'
    return 'Không lấy được đề xuất Zalo để chạy'
  }

  private async materializeZaloFriendRecommendationInputData(
    account: AutoAccount,
    campaign: Campaign
  ): Promise<CampaignInputData[] | null> {
    if (!this.zaloRuntime) throw new Error('Zalo runtime chưa sẵn sàng')
    this.throwIfZaloRuntimeStopping(campaign.id)
    const requestedCount = this.normalizeZaloFriendRecommendationCount(
      campaign.extraSettings?.zaloFriendRecommendationCount
    )
    await this.logCampaignProgress(campaign, `🔄 Đang lấy ${requestedCount} đề xuất Zalo`)
    if (!await this.paceZaloCampaignRead(account, campaign, 'đọc danh sách đề xuất Zalo')) return null

    let snapshot: Awaited<ReturnType<ZaloRuntimeService['getFriendRecommendations']>>
    try {
      this.throwIfZaloRuntimeStopping(campaign.id)
      const snapshotResult = await this.runZaloCampaignReadWith429Retry(
        account,
        campaign,
        'đọc danh sách đề xuất Zalo',
        () => this.zaloRuntime!.getFriendRecommendations(account.id)
      )
      if (snapshotResult.status === 'interrupted') return null
      snapshot = snapshotResult.value
      this.throwIfZaloRuntimeStopping(campaign.id)
    } catch (err) {
      this.throwIfZaloRuntimeStopping(campaign.id)
      if (this.isZalo429Error(err)) throw err
      await this.markZaloFriendRecommendationMaterialized(campaign, 0)
      const message = `Không lấy được đề xuất Zalo: ${this.getZaloErrorMessage(err) || 'Lỗi không xác định'}`
      await this.completeZaloFriendRecommendationWithoutTargets(campaign, message)
      return []
    }

    const selectedProfiles: ZaloFriendRecommendationProfile[] = []
    const seen = new Set<string>()
    for (const profile of snapshot.profiles) {
      const key = this.normalizeUidForCompare(profile.uid)
      if (!key || seen.has(key)) continue
      seen.add(key)
      selectedProfiles.push(profile)
      if (selectedProfiles.length >= requestedCount) break
    }

    if (snapshot.missingUidItems > 0) {
      await this.logCampaignProgress(campaign, `⚠️ Bỏ qua ${snapshot.missingUidItems} đề xuất Zalo thiếu UID`)
    }

    if (selectedProfiles.length === 0) {
      await this.markZaloFriendRecommendationMaterialized(campaign, 0)
      await this.completeZaloFriendRecommendationWithoutTargets(
        campaign,
        this.getZaloFriendRecommendationEmptyReason(snapshot)
      )
      return []
    }

    if (selectedProfiles.length < requestedCount) {
      await this.logCampaignProgress(campaign, `⚠️ Chỉ lấy được ${selectedProfiles.length}/${requestedCount} đề xuất Zalo`)
    }

    this.throwIfZaloRuntimeStopping(campaign.id)
    await this.createMaterializedCampaignInputDataBatch(
      selectedProfiles.map<Partial<CampaignInputData>>(profile => ({
        campaignId: campaign.id,
        name: profile.name || '',
        uid: profile.uid,
        phone: profile.phone || '',
        status: 'chờ xử lý',
        note: ''
      })),
      () => this.throwIfZaloRuntimeStopping(campaign.id)
    )
    this.throwIfZaloRuntimeStopping(campaign.id)

    await this.markZaloFriendRecommendationMaterialized(campaign, selectedProfiles.length)
    await this.logCampaignProgress(campaign, `✅ Đã thêm ${selectedProfiles.length} đề xuất Zalo vào chiến dịch "${campaign.name}"`)
    return await this.supabase.listCampaignInputData(campaign.id)
  }

  private normalizeZaloCancelFriendRequestLimit(value: unknown): number {
    const parsed = Math.floor(Number(value))
    if (!Number.isFinite(parsed)) return 10
    return Math.max(1, parsed)
  }

  private async markZaloCancelSentFriendRequestMaterialized(campaign: Campaign, count: number): Promise<void> {
    const nextExtraSettings = {
      ...(campaign.extraSettings || {}),
      zaloCancelFriendRequestDataMaterializedAt: new Date().toISOString(),
      zaloCancelFriendRequestMaterializedCount: count
    }
    campaign.extraSettings = nextExtraSettings
    await this.updateCampaignAndBroadcast(campaign.id, { extraSettings: nextExtraSettings })
  }

  private async completeZaloCancelSentFriendRequestWithoutTargets(campaign: Campaign, message: string): Promise<void> {
    const note = message || 'Zalo không có lời mời kết bạn đã gửi để huỷ'
    campaign.note = note
    await this.updateCampaignAndBroadcast(campaign.id, { note })
    await this.logCampaignProgress(campaign, `⚠️ ${note}`)
    await this.handleCampaignCompletion(campaign)
  }

  private sortZaloSentFriendRequestsOldestFirst(
    profiles: ZaloSentFriendRequestProfile[]
  ): ZaloSentFriendRequestProfile[] {
    return [...profiles].sort((left, right) => {
      const leftTime = Number.isFinite(Number(left.sentAt)) ? Number(left.sentAt) : Number.MAX_SAFE_INTEGER
      const rightTime = Number.isFinite(Number(right.sentAt)) ? Number(right.sentAt) : Number.MAX_SAFE_INTEGER
      if (leftTime !== rightTime) return leftTime - rightTime
      return left.uid.localeCompare(right.uid, 'vi')
    })
  }

  private async materializeZaloCancelSentFriendRequestInputData(
    account: AutoAccount,
    campaign: Campaign,
    existingDetails: CampaignInputData[]
  ): Promise<CampaignInputData[] | null> {
    if (!this.zaloRuntime) throw new Error('Zalo runtime chưa sẵn sàng')
    this.throwIfZaloRuntimeStopping(campaign.id)
    const limit = this.normalizeZaloCancelFriendRequestLimit(
      campaign.extraSettings?.zaloCancelFriendRequestLimit
    )

    if (existingDetails.length > 0) {
      await this.supabase.clearCampaignInputData(campaign.id)
      this.throwIfZaloRuntimeStopping(campaign.id)
    }

    await this.logCampaignProgress(campaign, `🔄 Đang lấy danh sách lời mời kết bạn đã gửi từ Zalo để huỷ ${limit} lời mời cũ nhất`)
    if (!await this.paceZaloCampaignRead(account, campaign, 'đọc danh sách lời mời kết bạn đã gửi')) return null

    let snapshot: Awaited<ReturnType<ZaloRuntimeService['getSentFriendRequests']>>
    try {
      this.throwIfZaloRuntimeStopping(campaign.id)
      const snapshotResult = await this.runZaloCampaignReadWith429Retry(
        account,
        campaign,
        'đọc danh sách lời mời kết bạn đã gửi',
        () => this.zaloRuntime!.getSentFriendRequests(account.id)
      )
      if (snapshotResult.status === 'interrupted') return null
      snapshot = snapshotResult.value
      this.throwIfZaloRuntimeStopping(campaign.id)
    } catch (err) {
      this.throwIfZaloRuntimeStopping(campaign.id)
      if (this.isZalo429Error(err)) throw err
      await this.markZaloCancelSentFriendRequestMaterialized(campaign, 0)
      const message = `Không lấy được danh sách lời mời kết bạn đã gửi từ Zalo: ${this.getZaloErrorMessage(err) || 'Lỗi không xác định'}`
      await this.completeZaloCancelSentFriendRequestWithoutTargets(campaign, message)
      return []
    }

    if (snapshot.missingUidItems > 0) {
      await this.logCampaignProgress(campaign, `⚠️ Bỏ qua ${snapshot.missingUidItems} lời mời Zalo thiếu UID`)
    }

    const selectedProfiles = this.sortZaloSentFriendRequestsOldestFirst(snapshot.profiles).slice(0, limit)
    if (selectedProfiles.length === 0) {
      await this.markZaloCancelSentFriendRequestMaterialized(campaign, 0)
      await this.completeZaloCancelSentFriendRequestWithoutTargets(campaign, 'Zalo không có lời mời kết bạn đã gửi để huỷ')
      return []
    }

    if (selectedProfiles.length < limit) {
      await this.logCampaignProgress(campaign, `⚠️ Chỉ lấy được ${selectedProfiles.length}/${limit} lời mời kết bạn đã gửi`)
    }

    this.throwIfZaloRuntimeStopping(campaign.id)
    await this.createMaterializedCampaignInputDataBatch(
      selectedProfiles.map<Partial<CampaignInputData>>(profile => ({
        campaignId: campaign.id,
        name: profile.name || profile.displayName || profile.zaloName || profile.uid,
        uid: profile.uid,
        status: 'chờ xử lý',
        note: '',
        info1: profile.sentAt === null || profile.sentAt === undefined ? '' : String(profile.sentAt),
        info2: profile.requestMessage || '',
        info3: profile.globalId || ''
      })),
      () => this.throwIfZaloRuntimeStopping(campaign.id)
    )
    this.throwIfZaloRuntimeStopping(campaign.id)

    await this.markZaloCancelSentFriendRequestMaterialized(campaign, selectedProfiles.length)
    await this.logCampaignProgress(campaign, `✅ Đã thêm ${selectedProfiles.length} lời mời kết bạn đã gửi vào chiến dịch "${campaign.name}"`)
    return await this.supabase.listCampaignInputData(campaign.id)
  }

  private normalizeSuggestedFriendProfiles(value: unknown, limit: number): SuggestedFriendProfile[] {
    const rawProfiles = Array.isArray(value) ? value : []
    const profiles: SuggestedFriendProfile[] = []
    const seen = new Set<string>()

    for (const item of rawProfiles) {
      if (!item || typeof item !== 'object') continue
      const record = item as Record<string, unknown>
      const uid = String(record.uid || '').trim()
      if (!uid) continue
      const key = this.normalizeUidForCompare(uid)
      if (!key || seen.has(key)) continue
      seen.add(key)
      profiles.push({
        name: String(record.name || '').trim(),
        uid
      })
      if (profiles.length >= limit) break
    }

    return profiles
  }

  private getCampaignActionDescriptors(campaign: Campaign, campaignAction?: CampaignAction): CampaignActionDescriptor[] {
    return resolveCampaignActionDescriptors(campaign, campaignAction)
  }

  private getCampaignExecutableActionDescriptors(campaign: Campaign, campaignAction?: CampaignAction): CampaignActionDescriptor[] {
    return resolveCampaignExecutableActionDescriptors(campaign, campaignAction)
  }

  private getCampaignPreflightActionDescriptors(
    campaign: Campaign,
    campaignAction: CampaignAction,
    executableActionDescriptors = this.getCampaignExecutableActionDescriptors(campaign, campaignAction),
    quotaActionDescriptors = this.getCampaignActionDescriptors(campaign, campaignAction)
  ): { executable: CampaignActionDescriptor[]; quota: CampaignActionDescriptor[] } {
    if (campaign.actionId === NEWSFEED_INTERACTION_ACTION_ID) {
      return { executable: [], quota: [] }
    }

    if (
      campaign.actionId === GROUP_POST_ACTION_ID &&
      campaign.extraSettings?.skipPostIfGroupRequiresApproval === true
    ) {
      return {
        executable: executableActionDescriptors.filter(descriptor => descriptor.code !== 'fb_post_group'),
        quota: quotaActionDescriptors.filter(descriptor => descriptor.code !== 'fb_post_group')
      }
    }

    return {
      executable: executableActionDescriptors,
      quota: quotaActionDescriptors
    }
  }

  private resolveCampaignWorkflow(action: CampaignAction): { workflowId?: number; missingNote: string } {
    const useTestWorkflow = getCurrentUser()?.useTestWorkflow === true
    const workflowId = useTestWorkflow ? action.testWorkflowId : action.workflowId
    const normalizedWorkflowId = Number(workflowId)
    return {
      workflowId: Number.isFinite(normalizedWorkflowId) && normalizedWorkflowId > 0 ? normalizedWorkflowId : undefined,
      missingNote: useTestWorkflow
        ? 'Loại chiến dịch chưa được liên kết workflow test'
        : 'Loại chiến dịch chưa được liên kết workflow'
    }
  }

  /**
   * Workflow của một lượt bộ chạy cũ. Đăng fanpage bằng API (tài khoản bật "Chạy ngẫu nhiên" là trường hợp còn chạy bộ cũ) dùng bản "[engine]"
   * của workflow: bản chép 1:1, chỉ khác block "[engine] fb_page_post_api" (dùng lại mã Business, báo "Nick không quản lý Page", ảnh lỗi mạng trước
   * bước đăng bài về hàng đợi). Làm 04/12/2026 cho video; anh bỏ video 07/12/2026 nhưng giữ việc mượn này. Chỉ khi engine Facebook đang bật cho
   * phiên này: tắt khẩn cấp engine thì bộ chạy cũ về hẳn block cũ. Chưa đọc được danh mục engine thì chạy workflow cũ.
   */
  private async selectLegacyRunWorkflow(campaign: Campaign, action: CampaignAction): Promise<{ workflowId?: number; missingNote: string }> {
    const selection = this.resolveCampaignWorkflow(action)
    if (campaign.actionId !== PAGE_POST_ACTION_ID || !selection.workflowId || getCurrentUser()?.facebookEngineV2 !== true) return selection
    const engineCopy = (await loadFacebookEngineCatalog().catch(() => null))?.workflows.get(PAGE_POST_ACTION_ID)
    const resolved = resolveLegacyPagePostWorkflow({
      actionId: campaign.actionId, pagePostMode: campaign.extraSettings?.pagePostMode,
      useTestWorkflow: getCurrentUser()?.useTestWorkflow === true,
      legacyWorkflowId: selection.workflowId, engineWorkflowId: engineCopy?.workflowId
    })
    return { ...selection, workflowId: resolved.workflowId }
  }

  private getAccountActionName(actionCode: string): string {
    return resolveAccountActionName(actionCode)
  }

  private getPostActionCode(campaign: Campaign): string | null {
    return resolvePostActionCode(campaign)
  }

  private getMessageActionCode(campaign: Campaign): string {
    return resolveMessageActionCode(campaign)
  }

  private async checkActionDisabled(
    account: AutoAccount,
    actionDescriptors: CampaignActionDescriptor[],
    readOnly = false,
    reads?: RandomLimitReads
  ): Promise<AccountActionLimitStatus | null> {
    for (const action of actionDescriptors) {
      const disabledStatus = readOnly
        ? await this.readRandomPreflightLimit(reads, ['disabled', account.id, action.code, action.name],
          () => this.supabase.peekAccountActionDisabledStatus(account.id, action.code, action.name))
        : await this.supabase.getAccountActionDisabledStatus(account.id, action.code, action.name)
      if (!disabledStatus.ok) return disabledStatus
    }
    return null
  }

  private async checkActionLimits(
    account: AutoAccount,
    campaign: Campaign,
    actionDescriptors: CampaignActionDescriptor[],
    limitConfig?: CampaignActionLimitSettings,
    readOnly = false,
    reads?: RandomLimitReads
  ): Promise<AccountActionLimitStatus | null> {
    void campaign
    const entitlements = await loadCurrentUserEffectiveEntitlements()
    for (const action of actionDescriptors) {
      const actionLimitConfig = this.getActionLimitConfig(action.code, limitConfig, account, entitlements)
      const limitStatus = readOnly
        ? await this.readRandomPreflightLimit(reads, ['quota', account.id, action.code, action.name, actionLimitConfig],
          () => this.supabase.peekAccountRateLimitStatus(account.id, action.code, action.name, actionLimitConfig))
        : await this.supabase.getAccountRateLimitStatus(account.id, action.code, action.name, actionLimitConfig)
      if (!limitStatus.ok) return limitStatus
    }
    return null
  }

  private readRandomPreflightLimit(reads: RandomLimitReads | undefined, key: unknown[], read: () => Promise<AccountActionLimitStatus>): Promise<AccountActionLimitStatus> {
    if (!reads) return read()
    const cacheKey = JSON.stringify(key)
    let pending = reads.get(cacheKey)
    if (!pending) { pending = read(); reads.set(cacheKey, pending) }
    return pending
  }

  private async buildRuntimeLimitDetail(
    limitStatus: AccountActionLimitStatus,
    data: Record<string, unknown> = {}
  ): Promise<ZaloActionDetailOutput> {
    const note = await this.buildLimitPreflightNote(limitStatus)
    return {
      createDetail: false,
      actionCode: limitStatus.actionCode || null,
      actionName: this.getLimitActionName(limitStatus),
      errorCode: limitStatus.errorCode || null,
      log: note,
      countsTowardLimit: false,
      countsTowardBadTarget: false,
      resetInputToPending: true,
      pendingNote: note,
      stopAfterTarget: true,
      data: {
        ...data,
        actionLimit: {
          actionCode: limitStatus.actionCode || null,
          actionName: limitStatus.actionName || null,
          errorCode: limitStatus.errorCode || null,
          reason: limitStatus.reason || null,
          currentCount: limitStatus.currentCount ?? null,
          limit: limitStatus.limit ?? null,
          dailyActionCount: limitStatus.dailyActionCount ?? null,
          dailyLimit: limitStatus.dailyLimit ?? null,
          windowActionCount: limitStatus.windowActionCount ?? null,
          windowLimit: limitStatus.windowLimit ?? null,
          windowMinutes: limitStatus.windowMinutes ?? null,
          retryAfterMs: limitStatus.retryAfterMs ?? null,
          isActionDisabled: limitStatus.isActionDisabled === true
        }
      }
    }
  }

  private async checkZaloFindPhoneUserRuntimeLimit(
    account: AutoAccount,
    campaign: Campaign,
    data: Record<string, unknown> = {}
  ): Promise<ZaloActionDetailOutput | null> {
    const actionDescriptor: CampaignActionDescriptor = {
      code: ZALO_FIND_PHONE_ACTION_CODE,
      name: this.getAccountActionName(ZALO_FIND_PHONE_ACTION_CODE)
    }
    const disabledStatus = await this.checkActionDisabled(account, [actionDescriptor])
    if (disabledStatus && !disabledStatus.ok) return this.buildRuntimeLimitDetail(disabledStatus, data)

    const limitStatus = await this.checkActionLimits(account, campaign, [actionDescriptor], campaign.extraSettings?.actionLimits)
    if (limitStatus && !limitStatus.ok) return this.buildRuntimeLimitDetail(limitStatus, data)

    return null
  }

  private shouldContinueWhenActionLimitReached(limitConfig?: CampaignActionLimitSettings): boolean {
    return limitConfig?.continueWhenActionLimitReached === true
  }

  private isInternalQuotaLimitStatus(limitStatus: AccountActionLimitStatus): boolean {
    return !limitStatus.isActionDisabled && (
      limitStatus.errorCode === LIMIT_IN_DAY_ERROR_CODE ||
      limitStatus.errorCode === LIMIT_IN_HOUR_ERROR_CODE
    )
  }

  private isSkippableLimitAction(campaign: Campaign, actionCode: string): boolean {
    if (actionCode === 'fb_comment') {
      return (
        campaign.actionId === GROUP_POST_ACTION_ID ||
        campaign.actionId === 'facebook_timeline_post' ||
        campaign.actionId === NEWSFEED_INTERACTION_ACTION_ID
      )
    }
    if (actionCode === 'fb_like_post') {
      return (
        campaign.actionId === GROUP_POST_ACTION_ID ||
        campaign.actionId === 'facebook_timeline_post' ||
        campaign.actionId === COMMENT_SEEDING_FEED_ACTION_ID ||
        campaign.actionId === COMMENT_SEEDING_POST_ACTION_ID ||
        campaign.actionId === NEWSFEED_INTERACTION_ACTION_ID
      )
    }
    if (actionCode === 'fb_message_stranger' || actionCode === 'fb_add_friend') {
      return campaign.actionId === MESSAGE_UID_ACTION_ID
    }
    if (actionCode === 'zalo_message_stranger' || actionCode === 'zalo_add_friend') {
      return (
        campaign.actionId === ZALO_MESSAGE_PHONE_ACTION_ID ||
        campaign.actionId === ZALO_MESSAGE_GROUP_MEMBER_ACTION_ID ||
        campaign.actionId === ZALO_MESSAGE_GROUP_REALTIME_ACTION_ID ||
        campaign.actionId === ZALO_MESSAGE_REMARKETING_CUSTOMER_ACTION_ID ||
        campaign.actionId === ZALO_MESSAGE_FRIEND_RECOMMENDATION_ACTION_ID
      )
    }
    return false
  }

  private getSkippedLimitActionCodeSet(limitStatuses: AccountActionLimitStatus[]): Set<string> {
    return new Set(limitStatuses.map(status => status.actionCode).filter((code): code is string => !!code))
  }

  private getContinuableLimitActionCodes(campaign: Campaign): Set<string> | null {
    if (campaign.actionId !== ZALO_MESSAGE_PHONE_ACTION_ID) return null

    const extra = campaign.extraSettings || {}
    const codes: string[] = []
    if (extra.enableMessage === true) codes.push('zalo_message_stranger')
    if (extra.enableAddFriend === true) codes.push('zalo_add_friend')
    return new Set(codes)
  }

  private hasRunnableContinuableLimitAction(
    campaign: Campaign,
    runnableActionDescriptors: CampaignActionDescriptor[]
  ): boolean {
    const continuableCodes = this.getContinuableLimitActionCodes(campaign)
    if (!continuableCodes) return runnableActionDescriptors.length > 0
    if (continuableCodes.size === 0) return false
    return runnableActionDescriptors.some(action => continuableCodes.has(action.code))
  }

  private shouldSkipMessageByLimit(campaign: Campaign, skippedActionCodes: Set<string>): boolean {
    const messageCodes = [
      this.getMessageActionCode(campaign),
      'zalo_message_stranger',
      'zalo_message_friend',
      'zalo_message_group',
      'email_send',
      'sms_send',
      'voice_call'
    ]
    return messageCodes.some(code => skippedActionCodes.has(code))
  }

  private shouldSkipAddFriendByLimit(skippedActionCodes: Set<string>): boolean {
    return skippedActionCodes.has('fb_add_friend') || skippedActionCodes.has('zalo_add_friend')
  }

  private async logSkippedLimitActionsOnce(
    campaign: Campaign,
    limitStatuses: AccountActionLimitStatus[],
    loggedActionCodes: Set<string>
  ): Promise<void> {
    for (const status of limitStatuses) {
      const actionCode = status.actionCode || status.actionName || ''
      if (!actionCode || loggedActionCodes.has(actionCode)) continue
      loggedActionCodes.add(actionCode)
      const note = await this.buildLimitPreflightNote(status)
      await this.logCampaignProgress(campaign, `⚠️ Bỏ qua ${this.getLimitActionName(status)} vì đã đạt giới hạn: ${note}`)
    }
  }

  private async checkActionLimitsForContinuation(
    account: AutoAccount,
    campaign: Campaign,
    actionDescriptors: CampaignActionDescriptor[],
    limitConfig?: CampaignActionLimitSettings,
    readOnly = false,
    reads?: RandomLimitReads
  ): Promise<ActionLimitContinuationResult> {
    if (!this.shouldContinueWhenActionLimitReached(limitConfig)) {
      const limitStatus = await this.checkActionLimits(account, campaign, actionDescriptors, limitConfig, readOnly, reads)
      return {
        limitStatus,
        runnableActionDescriptors: actionDescriptors,
        skippedActionDescriptors: [],
        skippedLimitStatuses: []
      }
    }

    const entitlements = await loadCurrentUserEffectiveEntitlements()
    const runnableActionDescriptors: CampaignActionDescriptor[] = []
    const skippedActionDescriptors: CampaignActionDescriptor[] = []
    const skippedLimitStatuses: AccountActionLimitStatus[] = []

    for (const action of actionDescriptors) {
      const actionLimitConfig = this.getActionLimitConfig(action.code, limitConfig, account, entitlements)
      const limitStatus = readOnly
        ? await this.readRandomPreflightLimit(reads, ['quota', account.id, action.code, action.name, actionLimitConfig],
          () => this.supabase.peekAccountRateLimitStatus(account.id, action.code, action.name, actionLimitConfig))
        : await this.supabase.getAccountRateLimitStatus(account.id, action.code, action.name, actionLimitConfig)
      if (limitStatus.ok) {
        runnableActionDescriptors.push(action)
        continue
      }

      if (this.isInternalQuotaLimitStatus(limitStatus) && this.isSkippableLimitAction(campaign, action.code)) {
        skippedActionDescriptors.push(action)
        skippedLimitStatuses.push(limitStatus)
        continue
      }

      return {
        limitStatus,
        runnableActionDescriptors,
        skippedActionDescriptors,
        skippedLimitStatuses
      }
    }

    if (
      actionDescriptors.length > 0 &&
      !this.hasRunnableContinuableLimitAction(campaign, runnableActionDescriptors) &&
      skippedLimitStatuses.length > 0
    ) {
      return {
        limitStatus: skippedLimitStatuses[0],
        runnableActionDescriptors,
        skippedActionDescriptors,
        skippedLimitStatuses
      }
    }

    return {
      limitStatus: null,
      runnableActionDescriptors,
      skippedActionDescriptors,
      skippedLimitStatuses
    }
  }

  private async resolveNewsfeedActionAvailability(
    account: AutoAccount,
    campaign: Campaign,
    executableActionDescriptors: CampaignActionDescriptor[],
    quotaActionDescriptors: CampaignActionDescriptor[],
    limitConfig?: CampaignActionLimitSettings
  ): Promise<NewsfeedActionAvailability> {
    const extra = campaign.extraSettings || {}
    const likeConfigured = this.isNewsfeedLikeConfigured(extra)
    const commentConfigured = this.isNewsfeedCommentConfigured(extra)
    const entitlements = await loadCurrentUserEffectiveEntitlements()
    let allowLike = likeConfigured
    let allowComment = commentConfigured
    const blockedReasons: string[] = []
    const blockedLimitStatuses: AccountActionLimitStatus[] = []
    let disabledStatus: AccountActionLimitStatus | undefined
    const executableCodes = new Set(executableActionDescriptors.map(action => action.code))
    const quotaCodes = new Set(quotaActionDescriptors.map(action => action.code))

    const checkDisabledOne = async (code: 'fb_like_post' | 'fb_comment', name: string): Promise<AccountActionLimitStatus | null> => {
      const status = await this.supabase.getAccountActionDisabledStatus(account.id, code, name)
      if (status.ok) return null
      blockedReasons.push(await this.buildLimitPreflightNote(status))
      return status
    }

    const checkQuotaOne = async (code: 'fb_like_post' | 'fb_comment', name: string): Promise<boolean> => {
      const limitStatus = await this.supabase.getAccountRateLimitStatus(
        account.id,
        code,
        name,
        this.getActionLimitConfig(code, limitConfig, account, entitlements)
      )
      if (limitStatus.ok) return true
      blockedReasons.push(await this.buildLimitPreflightNote(limitStatus))
      blockedLimitStatuses.push(limitStatus)
      return false
    }

    if (likeConfigured && executableCodes.has('fb_like_post')) {
      const status = await checkDisabledOne('fb_like_post', this.getAccountActionName('fb_like_post'))
      if (status) {
        disabledStatus = disabledStatus || status
        allowLike = false
      }
      if (!status && quotaCodes.has('fb_like_post')) {
        allowLike = await checkQuotaOne('fb_like_post', this.getAccountActionName('fb_like_post'))
      }
    }
    if (commentConfigured && executableCodes.has('fb_comment')) {
      const status = await checkDisabledOne('fb_comment', this.getAccountActionName('fb_comment'))
      if (status) {
        disabledStatus = disabledStatus || status
        allowComment = false
      }
      if (!status && quotaCodes.has('fb_comment')) {
        allowComment = await checkQuotaOne('fb_comment', this.getAccountActionName('fb_comment'))
      }
    }

    return {
      allowLike,
      allowComment,
      blockedReasons,
      disabledStatus,
      blockedLimitStatuses,
      allCheckedActionsBlocked: blockedReasons.length > 0 && !allowLike && !allowComment
    }
  }

  private normalizeNonNegativeLimitValue(value: unknown): number | undefined {
    if (value === null || value === undefined || value === '') return undefined
    const parsed = Math.floor(Number(value))
    return Number.isFinite(parsed) && parsed >= 0 ? parsed : undefined
  }

  private getCampaignActionLimitConfig(
    actionCode: string,
    limitConfig?: CampaignActionLimitSettings
  ): ActionLimitConfig | undefined {
    if (actionCode === ZALO_FIND_PHONE_ACTION_CODE) {
      return {
        dailyLimit: ZALO_FIND_PHONE_DEFAULT_LIMIT,
        rateLimitCount: ZALO_FIND_PHONE_DEFAULT_LIMIT,
        rateLimitMinutes: limitConfig?.byActionCode?.[actionCode]?.rateLimitMinutes ?? limitConfig?.rateLimitMinutes
      }
    }
    const byActionCode = limitConfig?.byActionCode?.[actionCode]
    if (byActionCode) return byActionCode
    if (!limitConfig) return undefined
    return {
      dailyLimit: limitConfig.dailyLimit,
      rateLimitCount: limitConfig.rateLimitCount,
      rateLimitMinutes: limitConfig.rateLimitMinutes
    }
  }

  private getActionLimitConfig(
    actionCode: string,
    limitConfig?: CampaignActionLimitSettings,
    account?: AutoAccount,
    entitlements?: Parameters<typeof getAccountActionDailySendLimit>[2]
  ): ActionLimitConfig | undefined {
    const campaignLimit = this.getCampaignActionLimitConfig(actionCode, limitConfig)
    const groupLimit = account?.accountGroupSettings?.byActionCode?.[actionCode]
    const cap = getAccountActionDailySendLimit(actionCode, null, entitlements)
    return resolveAccountActionLimitConfig(campaignLimit, groupLimit, cap)
  }

  private getEffectiveSleepBetweenActions(
    account: AutoAccount,
    limitConfig?: CampaignActionLimitSettings
  ): number {
    return this.normalizeNonNegativeLimitValue(account.accountGroupSettings?.sleepBetweenActions)
      ?? this.normalizeNonNegativeLimitValue(limitConfig?.sleepBetweenActions)
      ?? 0
  }

  private isServerZaloCampaign(account: AutoAccount, campaign: Campaign): boolean {
    return this.runtimeTarget === 'server' &&
      String(account.flatformType || '').trim().toLowerCase() === 'zalo' &&
      account.isZaloServer === true &&
      !account.isZaloShowWeb &&
      String(campaign.actionId || '').trim().toLowerCase().startsWith('zalo_')
  }

  private latchServerZaloPause(
    campaignId: number,
    campaignStatus: string | null,
    accountStatus: string | null
  ): void {
    const current = this.serverZaloPauseBoundaries.get(campaignId)
    if (current === 'campaign') return
    if (campaignStatus && campaignStatus !== 'đang chạy') {
      this.serverZaloPauseBoundaries.set(campaignId, 'campaign')
    } else if (accountStatus && accountStatus !== 'đang chạy') {
      this.serverZaloPauseBoundaries.set(campaignId, 'account')
    }
  }

  private isServerZaloBoundaryRequested(
    campaignStatus: string | null,
    accountStatus: string | null,
    hardStopReason: string | null
  ): boolean {
    if (hardStopReason) return false
    return (campaignStatus !== null && campaignStatus !== 'đang chạy') ||
      (accountStatus !== null && accountStatus !== 'đang chạy')
  }

  private getServerZaloHardStopMessage(reason: string): string {
    if (reason === 'app_access_denied') return 'Quyền chạy chiến dịch của tài khoản đã bị thu hồi'
    if (reason === 'account_logged_out') return 'Tài khoản bị đăng xuất'
    if (reason === 'account_inactive') return 'Tài khoản đã bị tắt'
    if (reason === 'account_deleted') return 'Tài khoản đã bị xoá'
    if (reason === 'campaign_deleted') return 'Chiến dịch đã bị xoá'
    if (reason === 'runtime_not_owner') {
      // A mode change is a lifecycle stop, not an ordinary account pause. Any
      // in-flight request follows the existing uncertainty/no-retry cleanup.
      this.requestZaloRuntimeStop('handoff')
      return ZALO_RUNTIME_RESTART_NOTE
    }
    return 'Trạng thái Zalo Server không còn hợp lệ'
  }

  private async getServerZaloBoundaryReason(
    account: AutoAccount,
    campaign: Campaign
  ): Promise<{ paused: boolean; hardStopReason: string | null }> {
    if (!this.isServerZaloCampaign(account, campaign)) {
      return { paused: false, hardStopReason: null }
    }
    const control = await this.supabase.getZaloServerRunControlState(campaign.id, account.id)
    const boundaryRequested = this.isServerZaloBoundaryRequested(
      control.campaignStatus,
      control.accountStatus,
      control.hardStopReason
    )
    if (boundaryRequested) {
      this.latchServerZaloPause(campaign.id, control.campaignStatus, control.accountStatus)
    }
    return {
      paused: boundaryRequested,
      hardStopReason: control.hardStopReason
        ? this.getServerZaloHardStopMessage(control.hardStopReason)
        : null
    }
  }

  private async beginCampaignRunUnit(
    account: AutoAccount,
    campaign: Campaign,
    inputDataIds: number[],
    options: { requeueRemainingOnSettle?: boolean } = {}
  ): Promise<boolean> {
    const context = this.campaignRunBoundaries.get(campaign.id)
    if (!context) {
      this.boundaryStoppedAccountQueues.add(account.id)
      this.sendLog(`⚠️ Chiến dịch "${campaign.name}" không có ownership token; đã dừng trước lượt mới.`)
      return false
    }

    // Reaching another begin point proves the prior unit has finished all
    // external work and result writes. Clear that durable lease before a new
    // token can be created; maintenance remains closed while this retries.
    if (!await this.settleActiveCampaignRunUnit(account, campaign)) return false

    // `stopAcceptingNewZaloWork()` flips `running` before waiting for the
    // already-claimed unit to settle. Keep that local drain boundary even if
    // the product capability is toggled off and back on while this runtime is
    // still stopping; only a reconciled runtime may claim the next unit.
    if (this.isServerZaloCampaign(account, campaign) && !this.running) return false

    const randomTurn = this.facebookRandomTurns.get(campaign.id)
    if (randomTurn) {
      const action = await this.supabase.getCampaignAction(campaign.actionId)
      const blocked = action ? await this.getCampaignPreclaimLimitStatus(account, campaign, action) : null
      if (!action || !action.isActive || action.isDelete || blocked) {
        randomTurn.reason = blocked ? await this.buildLimitPreflightNote(blocked) : 'Loại chiến dịch không còn hoạt động'
        await this.releaseClaimedCampaignPreflight(account, campaign, randomTurn.reason)
        return false
      }
    }

    const runtimeUnitToken = randomUUID()
    let claim: Awaited<ReturnType<SupabaseService['claimCampaignRunUnitV2']>>
    let retryLogged = false
    while (true) {
      if (!this.running) return false
      try {
        claim = await this.supabase.claimCampaignRunUnitV2(
          campaign.id,
          account.id,
          this.runtimeTarget,
          context.runtimeClaimToken,
          context.claimedVietnamDateKey,
          runtimeUnitToken,
          inputDataIds
        )
        break
      } catch (error) {
        // An exact retry is idempotent when a previous response was lost. Keep
        // the parent claim reserved and never start the external side effect
        // until PostgreSQL confirms this unit and its cutoff atomically.
        this.boundaryStoppedAccountQueues.add(account.id)
        console.error(`Failed v2 unit claim for campaign ${campaign.id}:`, error)
        if (!retryLogged) {
          retryLogged = true
          this.sendLog('⚠️ Chưa thể xác nhận lượt chạy từ DB; đang chờ để thử lại và không thực hiện hành động mới.')
        }
        await new Promise(resolve => setTimeout(resolve, 2_000))
      }
    }

    if (claim.ok) {
      if (claim.claimedCount !== inputDataIds.length) {
        throw new Error('DB đã claim số lượng data không khớp với lượt chạy.')
      }
      if (
        claim.runtimeUnitToken !== runtimeUnitToken ||
        claim.runtimeUnitVietnamDateKey !== context.claimedVietnamDateKey
      ) {
        throw new Error('DB trả unit lease không khớp với lượt chạy hiện tại.')
      }
      beginActionResultUnit(campaign.id, runtimeUnitToken, inputDataIds)
      this.explicitMilestoneWrites.delete(campaign.id)
      this.activeCampaignRunUnits.set(campaign.id, {
        runtimeUnitToken,
        inputDataIds: [...inputDataIds],
        requeueRemainingOnSettle: options.requeueRemainingOnSettle === true,
        unstartedInputDataIds: new Set(inputDataIds),
        aggregateOutcomeUnknown: false
      })

      this.attemptedRunErrorPolicies.delete(campaign.id)
      this.failedRunErrorPolicies.delete(campaign.id)

      const parentStillOwned =
        claim.runtimeClaimToken === context.runtimeClaimToken &&
        claim.runtimeClaimVietnamDateKey === context.claimedVietnamDateKey
      const visibleRuntimeStillRunning =
        claim.campaignStatus === 'đang chạy' && claim.accountStatus === 'đang chạy'

      // The only successful response allowed without the visible parent claim
      // is an exact-token retry after the first response was lost. If pause or
      // another control transition won meanwhile, no external effect has
      // started in this caller: requeue its exact reservation and stop.
      if (!parentStillOwned || !visibleRuntimeStillRunning) {
        this.boundaryStoppedAccountQueues.add(account.id)
        if (this.isServerZaloCampaign(account, campaign)) {
          this.latchServerZaloPause(campaign.id, claim.campaignStatus, claim.accountStatus)
        }
        if (!await this.settleActiveCampaignRunUnit(account, campaign, true)) return false
        if (
          claim.campaignStatus === 'tạm dừng' ||
          claim.accountStatus === 'tạm dừng' ||
          this.isCampaignPauseRequested(campaign.id) ||
          this.serverZaloPauseBoundaries.has(campaign.id)
        ) {
          await this.completePauseAtBoundary(account, campaign)
        }
        return false
      }
      if (this.isRunUnitStartCancelled(account, campaign)) {
        this.boundaryStoppedAccountQueues.add(account.id)
        await this.settleActiveCampaignRunUnit(account, campaign, true)
        return false
      }
      return true
    }

    if (claim.reason === 'random_mode_changed' || claim.reason === 'random_budget_exhausted') {
      const turn = this.facebookRandomTurns.get(campaign.id)
      const stopReason = turn && claim.reason === 'random_mode_changed' ? 'Đã dừng chạy ngẫu nhiên' : ''
      if (turn && stopReason) turn.reason = stopReason
      await this.finishRandomBudget(account, campaign, stopReason)
      return false
    }

    if (
      claim.reason === 'daily_stop_due' ||
      claim.reason === 'daily_drain_due' ||
      claim.reason === 'vietnam_day_changed' ||
      claim.reason === 'runtime_control_paused'
    ) {
      if (
        claim.reason === 'runtime_control_paused' &&
        this.isServerZaloCampaign(account, campaign)
      ) {
        this.latchServerZaloPause(campaign.id, claim.campaignStatus, claim.accountStatus)
      }
      await this.yieldCampaignAtRunBoundary(account, campaign, {
        reached: true,
        context,
        clock: {
          dbNow: claim.dbNow,
          vietnamDateKey: claim.vietnamDateKey
        },
        clockUnavailable: false
      })
      return false
    }

    this.boundaryStoppedAccountQueues.add(account.id)

    if (claim.reason === 'runtime_not_owner') {
      // Capability loss is a graceful ownership boundary. The current target
      // (or realtime batch) has already settled before this next-unit claim,
      // and the rejected input is still pending. Stop locally *now* and signal
      // the manager instead of waiting for its discovery poll: capability may
      // be restored before that poll, otherwise the already-claimed parent
      // campaign/account could remain running forever. Manager recovery is
      // scoped to Server-subtype rows and does not consume bad-target policy.
      if (this.runtimeTarget === 'server') {
        this.stopAcceptingNewZaloWork()
        if (!this.runtimeOwnershipLossReported) {
          this.runtimeOwnershipLossReported = true
          try {
            this.onRuntimeOwnershipLost?.()
          } catch (error) {
            console.error('Failed to notify Zalo Server ownership loss:', error)
          }
        }
      } else if (account.flatformType === 'zalo') {
        this.blockZaloRuntimeForRestart()
      }
      return false
    }

    if (
      claim.reason === 'app_access_denied' ||
          claim.reason === 'account_logged_out' ||
      claim.reason === 'account_inactive' ||
      claim.reason === 'account_deleted'
    ) {
      const reason = claim.reason === 'app_access_denied'
          ? 'Quyền chạy chiến dịch của tài khoản đã bị thu hồi'
          : claim.reason === 'account_logged_out'
        ? 'Tài khoản bị đăng xuất'
        : claim.reason === 'account_inactive'
          ? 'Tài khoản đã ngừng hoạt động'
          : 'Tài khoản đã bị xoá'
      await this.stopCampaignForAccountCondition(account, campaign, reason)
      await this.releaseRunningAccount(account.id)
      return false
    }

    if (claim.reason === 'campaign_deleted' || claim.reason === 'not_found') {
      await this.releaseRunningAccount(account.id)
      return false
    }

    if (claim.reason === 'input_not_pending') {
      // The input was edited after this run loaded its snapshot. End the old
      // claim without consuming another row; the scheduler will reload fresh
      // input state on the next pass.
      await this.updateCampaignAndBroadcast(campaign.id, {
        status: 'chờ xử lý',
        note: null
      })
      await this.releaseRunningAccount(account.id)
      return false
    }

    // A stale executor must never repair or release rows belonging to a newer
    // token. Unknown claim outcomes are likewise left to scoped stale-run
    // recovery instead of entering the campaign-wide error policy.
    this.sendLog(`⚠️ Chiến dịch "${campaign.name}" đã dừng trước lượt mới (${claim.reason}).`)
    return false
  }

  /** No external side effect may begin after local shutdown/handoff won. */
  private isRunUnitStartCancelled(account: AutoAccount, campaign: Campaign): boolean {
    if (!this.running) return true
    return account.flatformType === 'zalo' && this.getZaloRuntimeStopReason(campaign.id) !== null
  }

  /**
   * Token-CAS settlement is the durable end of an external run unit. A lost
   * response is safe to retry: no later unit is opened until PostgreSQL either
   * clears this exact token or proves that it is already absent/stale.
   */
  private async settleActiveCampaignRunUnit(
    account: AutoAccount,
    campaign: Campaign,
    requeueRemainingOverride?: boolean
  ): Promise<boolean> {
    const lease = this.activeCampaignRunUnits.get(campaign.id)
    if (!lease) return true

    if (account.flatformType === 'zalo' && this.isZaloRuntimeWriteBarrierActive(campaign.id)) {
      // Ownership was explicitly abandoned only after the producer became
      // idle. The succeeding owner/startup recovery clears this durable lease.
      return false
    }

    await finishActionResultUnit(campaign.id)
    const requeueRemaining = requeueRemainingOverride ?? lease.requeueRemainingOnSettle
    let retryLogged = false
    while (true) {
      try {
        const result = await this.supabase.settleCampaignRunUnitV2(
          campaign.id,
          account.id,
          this.runtimeTarget,
          lease.runtimeUnitToken,
          requeueRemaining
        )
        if (
          result.ok ||
          result.reason === 'unit_lease_not_found'
        ) {
          this.activeCampaignRunUnits.delete(campaign.id)
          const randomTurn = this.facebookRandomTurns.get(campaign.id)
          if (randomTurn?.claimToken) {
            try {
              const progress = await randomRuns.randomRunRpc<FacebookRandomTurn>(account.id, 'progress', { turnId: randomTurn.id, claimToken: randomTurn.claimToken })
              this.facebookRandomTurns.set(campaign.id, progress)
            } catch (error) {
              this.boundaryStoppedAccountQueues.add(account.id)
              throw new FacebookRandomProgressReadError(campaign.id, error)
            }
          }
          return true
        }
        if (result.reason === 'unit_lease_mismatch' || result.reason === 'runtime_not_owner') {
          this.activeCampaignRunUnits.delete(campaign.id)
          this.boundaryStoppedAccountQueues.add(account.id)
          this.sendLog(`⚠️ Chiến dịch "${campaign.name}" không còn sở hữu unit lease (${result.reason}).`)
          return false
        }
        throw new Error(`Unit settlement rejected: ${result.reason}`)
      } catch (error) {
        if (error instanceof FacebookRandomProgressReadError) throw error
        console.error(`Failed to settle v2 unit lease for campaign ${campaign.id}:`, error)
        this.boundaryStoppedAccountQueues.add(account.id)
        if (!retryLogged) {
          retryLogged = true
          this.sendLog('⚠️ Lượt chạy đã xong nhưng DB chưa xác nhận settle; hệ thống đang giữ maintenance và không mở lượt mới.')
        }
        if (!this.running) return false
        await new Promise(resolve => setTimeout(resolve, 2_000))
      }
    }
  }

  private async completePauseAtBoundary(account: AutoAccount, campaign: Campaign, stopNote?: string): Promise<void> {
    if (!await this.settleActiveCampaignRunUnit(account, campaign)) return
    try {
      if (!this.isServerZaloCampaign(account, campaign)) {
        await this.completeCampaignPause(campaign, stopNote)
        await this.releaseRunningAccount(account.id)
        recordAccountLog({ accountId: account.id, campaignId: campaign.id, eventType: 'campaign_paused',
          message: 'Đã kết thúc lượt hiện tại và dừng thực thi chiến dịch.' })
        return
      }

      let boundary = this.serverZaloPauseBoundaries.get(campaign.id) || null
      const control = await this.supabase.getZaloServerRunControlState(campaign.id, account.id).catch(() => null)
      if (control?.campaignStatus && control.campaignStatus !== 'đang chạy') boundary = 'campaign'
      else if (!boundary && control?.accountStatus && control.accountStatus !== 'đang chạy') boundary = 'account'

      if (boundary === 'account') {
        const updated = await this.updateCampaignAndBroadcast(campaign.id, {
          status: 'chờ xử lý',
          note: stopNote ?? null
        })
        // A concurrent campaign pause wins the CAS and must remain paused.
        if (updated.status === 'tạm dừng') boundary = 'campaign'
      } else {
        const current = await this.supabase.getCampaign(campaign.id)
        if (current) this.broadcastCampaignUpdate(current)
      }

      const label = boundary === 'account' ? 'tài khoản' : 'chiến dịch'
      await this.logCampaignProgress(campaign, `⏸ Đã hoàn thành lượt hiện tại và tạm dừng ${label}.`)
      await this.releaseRunningAccount(account.id)
      recordAccountLog({ accountId: account.id, campaignId: campaign.id, eventType: 'campaign_paused',
        message: 'Đã kết thúc lượt hiện tại và dừng thực thi chiến dịch.' })
      this.serverZaloPauseBoundaries.delete(campaign.id)
      try { this.mainWindow.webContents.send(IPC_EVENTS.ACCOUNT_STATUS_UPDATED) } catch {}
    } catch (error) {
      // Keep the account token for atomic cleanup; a finally release could
      // let another campaign acquire it before the outer error handler runs.
      this.rememberFailedCampaignRun(account, campaign, error)
      throw error
    }
  }

  private async getAccountRunBlockReason(
    accountId: number,
    expectedStatus: 'chờ xử lý' | 'đang chạy'
  ): Promise<string | null> {
    const account = await this.supabase.getAccount(accountId)
    if (!account) return 'Không tìm thấy tài khoản'
    if (account.loginStatus !== 'đã đăng nhập') return 'Tài khoản bị đăng xuất'
    if (account.status !== expectedStatus) return `Tài khoản đang ở trạng thái ${account.status}`
    return null
  }

  private async ensureZaloSessionReadyForCampaign(account: AutoAccount, campaign: Campaign): Promise<boolean> {
    if (!this.isZaloBrowserlessCampaign(campaign) || account.flatformType !== 'zalo') return true

    if (!this.zaloRuntime) {
      const message = 'Zalo runtime chưa sẵn sàng'
      await this.updateCampaignPreflightNote(campaign, message)
      await this.logCampaignProgress(campaign, `⚠️ ${message}`)
      return false
    }

    let verificationReason: string | undefined
    try {
      this.throwIfZaloRuntimeStopping(campaign.id)
      const result = await this.zaloRuntime.checkSession(account.id)
      this.throwIfZaloRuntimeStopping(campaign.id)
      try {
        this.mainWindow.webContents.send(IPC_EVENTS.ACCOUNT_STATUS_UPDATED)
      } catch {
        // Window may be closed
      }
      if (result.loggedIn) return true
      if (account.isZaloShowWeb && !result.success) verificationReason = result.reason
    } catch (err) {
      this.throwIfZaloRuntimeStopping(campaign.id)
      console.error('Failed to verify Zalo session before campaign run:', err)
      try {
        this.mainWindow.webContents.send(IPC_EVENTS.ACCOUNT_STATUS_UPDATED)
      } catch {
        // Window may be closed
      }
    }

    const message = verificationReason || 'Tài khoản Zalo chưa đăng nhập hoặc phiên đăng nhập đã hết hạn'
    await this.updateCampaignPreflightNote(campaign, message)
    await this.logCampaignProgress(campaign, `⚠️ ${message}`)
    return false
  }

  private async stopCampaignForAccountCondition(
    account: AutoAccount,
    campaign: Campaign,
    reason: string,
    policyNote?: string
  ): Promise<void> {
    if (reason.includes('đăng xuất')) {
      await this.applyRuntimeErrorPolicy(account, campaign, 'err_logout', undefined,
        { message: reason }, { campaignNote: policyNote })
    } else {
      await this.updateCampaignAndBroadcast(campaign.id, { status: 'chờ xử lý', note: policyNote || reason })
      await this.logCampaignProgress(campaign, `⚠️ Dừng chiến dịch "${campaign.name}": ${reason}`)
    }
  }

  /** Returns true only when lifecycle control supersedes the hourly wait. */
  private async browseFacebookBeforeHourlyWait(
    account: AutoAccount,
    campaign: Campaign,
    limitStatus: AccountActionLimitStatus,
    lastTarget: CampaignInputData | null
  ): Promise<boolean> {
    const settings = facebookRestBrowseSettings(campaign.extraSettings?.facebookRestBrowse)
    if (!lastTarget || account.flatformType !== 'facebook' || !supportsFacebookRestBrowse(campaign.actionId) ||
      limitStatus.errorCode !== LIMIT_IN_HOUR_ERROR_CODE || limitStatus.isActionDisabled || limitStatus.isDailyLimit ||
      !settings.enabled || validateFacebookRestBrowse(settings)) return false

    const abort = new AbortController()
    this.activeFacebookRestBrowses.add(campaign.id)
    this.activeV2Aborts.set(campaign.id, abort)
    let accountStopReason: string | null = null
    let campaignControlChanged = false
    const isCancelled = () => !this.running || this.isCampaignPauseRequested(campaign.id)
    try {
      await runFacebookRestBrowse({
        settings,
        targetUrl: facebookRestBrowseTarget(campaign.actionId, lastTarget.uid),
        signal: abort.signal,
        isCancelled,
        checkControl: async () => {
          const [boundary, accountReason, current] = await Promise.all([
            this.checkCampaignRunBoundary(campaign.id),
            this.getAccountRunBlockReason(account.id, 'đang chạy'),
            this.supabase.getCampaign(campaign.id)
          ])
          // Late read responses may not change any state after cancellation.
          if (abort.signal.aborted || isCancelled()) return { allowed: false, remainingMs: 0 }
          accountStopReason = accountReason
          campaignControlChanged = !current || current.status !== 'đang chạy' || current.isDelete === true
          const remainingMs = boundary?.clock
            ? boundary.context.cutoffAtMs - new Date(boundary.clock.dbNow).getTime()
            : 0
          return { allowed: !accountReason && !campaignControlChanged && !boundary?.reached && remainingMs > 0, remainingMs }
        },
        loadWorkflow: () => getWorkflowByName(FACEBOOK_REST_BROWSE_WORKFLOW),
        createPage: () => this.backgroundPages.createTemporary(account.id, 'facebook'),
        runWorkflow: (workflow, variables, page, signal, onStarted) => this.engineV2.run(workflow, variables, page, {
          campaignId: campaign.id, accountId: account.id, organizationId: campaign.organizationId,
          persist: false, signal, blockTimeoutMs: 10_000,
          onStepProgress: step => { if (step.status === 'running') onStarted() },
          onLog: entry => {
            if (!signal.aborted) void this.logCampaignProgress(campaign, entry.line).catch(() => {})
          }
        }),
        log: message => { void this.logCampaignProgress(campaign, message).catch(() => {}) },
        preview: page => {
          if (page) {
            this.setBackgroundPreviewOverride(account.id, campaign.id, page, 'Nghỉ và lướt Facebook')
            this.startBackgroundPreview(account.id, campaign.id, page)
          } else {
            this.stopBackgroundPreview(account.id, campaign.id)
          }
        }
      })
    } catch {
      // This optional child must never enter campaign error policy/counters.
    } finally {
      abort.abort()
      this.activeFacebookRestBrowses.delete(campaign.id)
      if (this.activeV2Aborts.get(campaign.id) === abort) this.activeV2Aborts.delete(campaign.id)
    }

    if (!this.running) return true
    if (this.isCampaignPauseRequested(campaign.id)) {
      await this.completePauseAtBoundary(account, campaign)
      return true
    }
    if (campaignControlChanged) {
      await this.releaseRunningAccount(account.id)
      return true
    }
    if (await this.stopCampaignAtRunBoundaryIfNeeded(account, campaign)) return true
    if (accountStopReason) {
      await this.stopCampaignForAccountCondition(account, campaign, accountStopReason)
      await this.releaseRunningAccount(account.id)
      return true
    }
    return false
  }

  private async handleLimitStatus(
    account: AutoAccount,
    campaign: Campaign,
    limitStatus: AccountActionLimitStatus,
    guardRunning = false
  ): Promise<void> {
    const actionName = this.getLimitActionName(limitStatus)
    const replacements = this.buildLimitReplacements(limitStatus)
    const message = this.addActionContextToMessage(
      limitStatus.reason || `Hành động "${actionName}" đang tạm dừng`,
      replacements
    )

    if (limitStatus.isActionDisabled) {
      const note = await this.buildLimitPreflightNote(limitStatus)
      await this.updateCampaignAndBroadcast(campaign.id, { status: 'chờ xử lý', note })
      await this.logCampaignProgress(campaign, `⚠️ Tạm dừng "${campaign.name}": ${note}`)
      return
    }

    if (limitStatus.errorCode) {
      if (guardRunning) {
        await this.applyRuntimeErrorPolicy(account, campaign, limitStatus.errorCode, limitStatus.actionCode, replacements, { guardRunning: true })
      } else {
        await this.handleRuntimeError(account, campaign, limitStatus.errorCode, limitStatus.actionCode, replacements)
      }
    } else {
      await this.updateCampaignAndBroadcast(campaign.id, { status: 'chờ xử lý', note: message })
      await this.logCampaignProgress(campaign, `⚠️ Tạm dừng "${campaign.name}": ${message}`)
    }
  }

  private async updateCampaignPreflightNote(campaign: Campaign, note: string): Promise<void> {
    const message = note || 'Không đủ điều kiện chạy'
    if (campaign.status === 'chờ xử lý' && campaign.note === message) {
      const currentCampaign = await this.supabase.getCampaign(campaign.id)
      if (currentCampaign?.status === 'chờ xử lý' && currentCampaign.note === message) return
    }
    await this.updateCampaignAndBroadcast(campaign.id, { status: 'chờ xử lý', note: message })
  }

  private async updateUnclaimedCampaignPreflightNote(campaign: Campaign, note: string): Promise<void> {
    const updated = await this.supabase.updatePendingUnclaimedCampaignNote(
      campaign.id,
      campaign.updatedAt || '',
      note || 'Không đủ điều kiện chạy'
    )
    if (updated) {
      this.broadcastCampaignUpdate(updated)
      await this.logCampaignProgress(updated, `⚠️ Chưa thể chạy chiến dịch: ${updated.note || note}`)
      return
    }

    // Losing the CAS means a pause, edit or runtime claim won the race. Publish
    // that authoritative row and never overwrite or release the newer owner.
    const currentCampaign = await this.supabase.getCampaign(campaign.id)
    if (currentCampaign) this.broadcastCampaignUpdate(currentCampaign)
  }

  private async releaseClaimedCampaignPreflight(
    account: AutoAccount,
    campaign: Campaign,
    note: string
  ): Promise<void> {
    try {
      await this.updateCampaignAndBroadcast(campaign.id, {
        status: 'chờ xử lý',
        note: note || 'Không đủ điều kiện chạy'
      })
      await this.releaseRunningAccount(account.id)
    } catch (error) {
      // Latch ownership before caller finally blocks can settle this unit.
      // Only atomic cleanup may release the account after a preflight error.
      this.rememberFailedCampaignRun(account, campaign, error)
      throw error
    }
  }

  private async buildLimitPreflightNote(limitStatus: AccountActionLimitStatus): Promise<string> {
    return (await this.buildLimitPreflightNoteDetail(limitStatus)).note
  }

  /**
   * The limit note, and whether it shows the remaining minutes (e.g. Zalo 127
   * "tạm nghỉ gửi tin [x] phút"); such a note changes every minute.
   */
  private async buildLimitPreflightNoteDetail(
    limitStatus: AccountActionLimitStatus
  ): Promise<{ note: string; showsRemainingMinutes: boolean }> {
    const replacements = this.buildLimitReplacements(limitStatus)

    if (limitStatus.errorCode) {
      const policy = await this.supabase.getErrorPolicy(limitStatus.errorCode)
      const template = policy?.notiCampaign || policy?.notiRunningProcess
      const message = this.renderPolicyMessage(template, replacements)
      if (message) {
        // Render the same template one minute later; a different text means
        // it shows the remaining minutes ([t], or [x] when there is no count).
        const nextMinuteMessage = limitStatus.retryAfterMs
          ? this.renderPolicyMessage(template, this.buildLimitReplacements({
            ...limitStatus,
            retryAfterMs: Math.max(0, limitStatus.retryAfterMs - 60_000)
          }))
          : message
        return {
          note: this.addActionContextToMessage(message, replacements),
          showsRemainingMinutes: nextMinuteMessage !== message
        }
      }
    }

    return {
      note: this.addActionContextToMessage(limitStatus.reason || 'Không đủ điều kiện chạy', replacements),
      // The disabled-action reason without a stored text embeds "còn khoảng N phút".
      showsRemainingMinutes: Boolean(
        limitStatus.isActionDisabled &&
        limitStatus.retryAfterMs &&
        !String(limitStatus.disabledReason || '').trim()
      )
    }
  }

  private buildLimitReplacements(limitStatus: AccountActionLimitStatus): Record<string, string | undefined> {
    const minutes = limitStatus.retryAfterMs ? Math.ceil(limitStatus.retryAfterMs / 60000) : undefined
    const actionName = this.getLimitActionName(limitStatus)
    const countOrLimit = limitStatus.currentCount ?? limitStatus.limit
    return {
      x: String(countOrLimit ?? minutes ?? ''),
      t: String(minutes ?? ''),
      actionName,
      action: actionName,
      a: actionName,
      actionCode: limitStatus.actionCode,
      action_code: limitStatus.actionCode,
      message: limitStatus.reason
    }
  }

  private getLimitActionName(limitStatus: AccountActionLimitStatus): string {
    return limitStatus.actionName || limitStatus.actionCode || 'hành động'
  }

  private addActionContextToMessage(message: string, replacements: Record<string, string | undefined>): string {
    const actionName = replacements.actionName || replacements.action || replacements.a
    const text = (message || '').trim()
    if (!actionName || !text || text.includes(actionName)) return text
    return `${actionName}: ${text}`
  }

  private normalizeRuntimeError(
    campaign: Campaign,
    steps: RunStepV2[],
    fallbackError?: string
  ): { errorCode: string; actionCode?: string; message: string } {
    const errorStep = [...steps].reverse().find(step => step.status === 'error')
    const rawMessage = String(
      fallbackError ||
      errorStep?.error ||
      (errorStep?.output as any)?.error ||
      'Lỗi không xác định'
    )
    const message = rawMessage.trim() || 'Lỗi không xác định'
    const lowerMessage = message.toLowerCase()
    let actionCode: string | undefined

    if (errorStep?.blockName === 'fb_send_message' || errorStep?.blockName === 'fb_send_page_inbox_message') actionCode = this.getMessageActionCode(campaign)
    else if (errorStep?.blockName === 'fb_add_friend') actionCode = 'fb_add_friend'
    else if (errorStep?.blockName === 'fb_comment_at_position' || errorStep?.blockName === 'fb_comment_current_post') actionCode = 'fb_comment'
    else if (errorStep?.blockName === 'fb_click_like_current_post') actionCode = 'fb_like_post'
    else if (errorStep?.blockName === 'fb_join_group') actionCode = 'fb_join_group'
    else if (errorStep?.blockName === 'fb_group_invite') actionCode = FACEBOOK_GROUP_INVITE_ACTION_CODE
    else if (errorStep?.blockName && errorStep.blockName.startsWith('fb_newsfeed_comment')) actionCode = 'fb_comment'
    else if (errorStep?.blockName === 'fb_newsfeed_like_post') actionCode = 'fb_like_post'
    else if (errorStep?.blockName === 'fb_click_post_button' || errorStep?.blockName === 'fb_verify_group_post_form_closed') actionCode = this.getPostActionCode(campaign) || undefined
    else if (
      errorStep?.blockName === 'fb_page_post_api' ||
      errorStep?.blockName === 'fb_post_current_identity_ui' ||
      errorStep?.blockName === 'fb_switch_identity_by_name' ||
      errorStep?.blockName === 'fb_get_current_identity_name'
    ) actionCode = 'fb_post_page'
    else actionCode = this.getCampaignExecutableActionDescriptors(campaign)[0]?.code

    if (lowerMessage.includes('bạn đã đạt giới hạn về số tin nhắn đang chờ')) {
      return { errorCode: 'err_limit_waiting_message', actionCode, message }
    }
    if (lowerMessage.includes('giới hạn tần suất comment')) {
      return { errorCode: COMMENT_FREQUENCY_LIMIT_ERROR_CODE, actionCode: 'fb_comment', message }
    }
    if (campaign.actionId === GROUP_POST_ACTION_ID && actionCode !== 'fb_comment' && lowerMessage.includes('giới hạn tần suất bạn đăng bài')) {
      return { errorCode: GROUP_POST_FREQUENCY_LIMIT_ERROR_CODE, actionCode, message }
    }

    return { errorCode: 'err_undefined', actionCode, message }
  }

  private createMilestoneSummary(): MilestoneSummary {
    return {
      hasSuccess: false,
      hasFailure: false,
      hasHardFailure: false,
      hasError: false,
      failureReasons: [],
      errorReasons: [],
      failureRootReasons: [],
      errorRootReasons: []
    }
  }

  private recordMilestoneSummary(
    summary: MilestoneSummary,
    status: CampaignDetailStatus | undefined,
    reason?: string | null,
    actionName?: string | null,
    rootReason?: string | null
  ): void {
    const message = String(reason || '').trim()
    const rootMessage = String(rootReason || '').trim()
    if (status === 'thành công') {
      summary.hasSuccess = true
    } else if (status === 'thất bại') {
      summary.hasFailure = true
      if (String(actionName || '').trim() !== 'Comment') summary.hasHardFailure = true
      if (message) summary.failureReasons.push(message)
      if (rootMessage) summary.failureRootReasons.push(rootMessage)
    } else if (status === 'lỗi') {
      summary.hasError = true
      if (message) summary.errorReasons.push(message)
      if (rootMessage) summary.errorRootReasons.push(rootMessage)
    }
  }

  private getMilestoneBadReason(summary: MilestoneSummary): string {
    return summary.errorReasons[0] || summary.failureReasons[0] || 'Target có lỗi hoặc thất bại'
  }

  private getMilestoneBadRootReason(summary: MilestoneSummary): string {
    return summary.errorRootReasons[0] || summary.failureRootReasons[0] || this.getMilestoneBadReason(summary)
  }

  private getCampaignDetailRootReason(detail: Partial<CampaignDetail>): string | undefined {
    const data = detail.data
    if (!data || typeof data !== 'object') return undefined
    const error = data.error
    return typeof error === 'string' && error.trim().length > 0
      ? error.trim()
      : undefined
  }

  private getPolicyThreshold(policy: AutoErrorPolicy | null | undefined): number | null {
    return policy?.countConsecutiveErrors && policy.countConsecutiveErrors > 0
      ? policy.countConsecutiveErrors
      : null
  }

  private getRunIdFromPolicyReplacements(replacements: Record<string, string | undefined>): number | null {
    const runId = Number(replacements.runId)
    return Number.isFinite(runId) && runId > 0 ? runId : null
  }

  private getScreenshotPathFromEvent(event: CampaignRunEvent): string {
    const screenshotPath = event.debugData?.screenshotPath
    return typeof screenshotPath === 'string' ? screenshotPath.trim() : ''
  }

  private getBrowserUrlFromEvent(event: CampaignRunEvent): string {
    const browserUrl = event.debugData?.browserUrl || event.targetUrl
    return typeof browserUrl === 'string' ? browserUrl.trim() : ''
  }

  private async findLatestScreenshotEventForDiagnosis(
    campaignId: number,
    inputDataId: number | null | undefined,
    runId: number | null
  ): Promise<CampaignRunEvent | null> {
    if (inputDataId) {
      const inputScreenshot = await campaignRunEventRepo.findLatestBrowserScreenshotEvent({
        campaignId,
        campaignInputDataId: inputDataId
      })
      if (inputScreenshot) return inputScreenshot
    }

    if (!runId) return null

    return campaignRunEventRepo.findLatestBrowserScreenshotEvent({
      campaignId,
      runId
    })
  }

  private normalizeAiDiagnosisText(value: string): string {
    return String(value || '')
      .replace(/^```[a-z]*\s*/i, '')
      .replace(/```$/i, '')
      .replace(/^["'`]+|["'`]+$/g, '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 500)
  }

  private async diagnoseUndefinedErrorWithScreenshot(
    account: AutoAccount,
    campaign: Campaign,
    inputDataId: number | null | undefined,
    policyReplacements: Record<string, string | undefined>,
    fallbackReason: string
  ): Promise<string | null> {
    try {
      const runId = this.getRunIdFromPolicyReplacements(policyReplacements)
      const screenshotEvent = await this.findLatestScreenshotEventForDiagnosis(campaign.id, inputDataId, runId)
      if (!screenshotEvent) return null

      const screenshotPath = this.getScreenshotPathFromEvent(screenshotEvent)
      if (!screenshotPath) return null

      const image = readBlockScreenshotDataUrl(screenshotPath)
      const descriptors = this.getCampaignExecutableActionDescriptors(campaign)
      const actionName = descriptors[0]?.name || policyReplacements.actionName || policyReplacements.action || ''
      const browserUrl = this.getBrowserUrlFromEvent(screenshotEvent)
      const result = await callAiUsing(CAMPAIGN_ERROR_SCREENSHOT_DIAGNOSIS_AI_CODE, {
        source: 'aka_agent',
        campaignName: campaign.name,
        campaignActionId: campaign.actionId,
        actionCode: policyReplacements.actionCode || policyReplacements.action_code || '',
        actionName,
        errorMessage: fallbackReason,
        fullLog: policyReplacements.message || fallbackReason,
        browserUrl,
        screenshotEventId: screenshotEvent.id,
        imageDataUrl: image.dataUrl
      }, {
        organizationId: campaign.organizationId ?? account.organizationId ?? null,
        accountId: account.id,
        campaignId: campaign.id,
        campaignInputId: screenshotEvent.campaignInputId ?? null,
        campaignInputDataId: screenshotEvent.campaignInputDataId ?? inputDataId ?? undefined,
        runId: screenshotEvent.runId ?? runId ?? undefined,
        runStepId: screenshotEvent.runStepId ?? undefined,
        nodeId: screenshotEvent.nodeId ?? undefined,
        blockId: screenshotEvent.blockId ?? undefined,
        blockName: screenshotEvent.blockName ?? undefined
      })
      if (!result.ok) {
        console.warn('[campaignScheduler] AI screenshot diagnosis failed:', result.error || 'unknown error')
        return null
      }

      const diagnosis = this.normalizeAiDiagnosisText(result.content)
      return diagnosis || null
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err)
      console.warn('[campaignScheduler] AI screenshot diagnosis failed:', message)
      return null
    }
  }

  private async updateErrorPolicyCampaign(campaign: Campaign, updates: Partial<Campaign>, guardRunning = false): Promise<void> {
    const failed = this.failedCampaignRuns.get(campaign.id)
    if (failed) {
      if (updates.status) failed.payload.campaignStatus = updates.status
      if (updates.note) failed.payload.note = updates.note
      return
    }
    if (guardRunning) {
      const token = this.campaignRunBoundaries.get(campaign.id)?.runtimeClaimToken
      if (!token) return
      if (this.isCampaignPauseRequested(campaign.id)) {
        const account = await this.supabase.getAccount(campaign.accountId)
        if (account) await this.completePauseAtBoundary(account, campaign)
        return
      }
      await this.restoreFacebookPageIdentity(campaign.id)
      const updated = await this.supabase.updateRunningDesktopCampaign(campaign.id, updates, token)
      this.broadcastCampaignUpdate(updated)
      return
    }
    await this.updateCampaignAndBroadcast(campaign.id, updates)
  }

  private async updateErrorPolicyAccount(account: AutoAccount, campaign: Campaign, updates: Partial<AutoAccount>): Promise<void> {
    const failed = this.failedCampaignRuns.get(campaign.id)
    if (failed && updates.status) {
      failed.payload.accountStatus = updates.status
      return
    }
    await this.updateAccountAndBroadcast(account.id, updates)
  }

  private async runCampaignErrorPolicy<T>(campaignId: number, operation: () => Promise<T>): Promise<T> {
    if (this.failedRunErrorPolicies.has(campaignId)) throw this.failedRunErrorPolicies.get(campaignId)
    this.attemptedRunErrorPolicies.add(campaignId)
    try {
      return await operation()
    } catch (error) {
      this.failedRunErrorPolicies.set(campaignId, error)
      throw error
    }
  }

  private async applyRuntimeErrorPolicy(
    account: AutoAccount,
    campaign: Campaign,
    errorCode: string,
    actionCode: string | undefined,
    replacements: Record<string, string | undefined> = {},
    options: TargetErrorPolicyOptions & { campaignNote?: string; guardRunning?: boolean } = {}
  ): Promise<RuntimeErrorResult> {
    return this.runCampaignErrorPolicy(campaign.id, async () => {
      const updateCampaign = async (status: string, note: string): Promise<void> => {
        if (options.campaignDecision?.paused) return
        await this.updateErrorPolicyCampaign(campaign, { status, note }, options.guardRunning)
        if (options.campaignDecision && status === 'tạm dừng') options.campaignDecision.paused = true
      }
      const policyReplacements: Record<string, string | undefined> = {
        ...replacements,
        actionCode: replacements.actionCode || actionCode,
        action_code: replacements.action_code || actionCode
      }
      const specificPolicy = options.policy !== undefined ? options.policy : await this.supabase.getErrorPolicy(errorCode)
      const isUndefinedErrorPolicy = errorCode === 'err_undefined' || !specificPolicy
      const policy = options.policy !== undefined ? options.policy : specificPolicy || await this.supabase.getErrorPolicy('err_undefined')
      const safeUserMessage = String(policyReplacements.safeUserMessage || '').trim() || undefined
      const userFacingReplacements = isUndefinedErrorPolicy
        ? {
            ...policyReplacements,
            message: safeUserMessage,
            x: safeUserMessage
          }
        : policyReplacements
      if (!policy) {
        const message = isUndefinedErrorPolicy
          ? safeUserMessage || 'Có lỗi xảy ra'
          : policyReplacements.message || 'Có lỗi xảy ra'
        const note = options.campaignNote || message
        await updateCampaign('chờ xử lý', note)
        await this.logCampaignProgress(campaign, `⚠️ Dừng chiến dịch "${campaign.name}": ${message}`)
        return { triggered: true, message: note }
      }

      const configuredMessage = this.renderPolicyMessage(
        policy.notiCampaign || policy.notiRunningProcess,
        userFacingReplacements
      )
      const message = this.addActionContextToMessage(
        (isUndefinedErrorPolicy ? safeUserMessage || configuredMessage : configuredMessage || policyReplacements.message)
        || policy.errorDesc
        || policy.errorName,
        userFacingReplacements
      )
      if (options.explicitOnly && !policy.updateStatusAccount && !policy.updateLoginStatus &&
        policy.disableActionCodes.length === 0 && !policy.updateStatusCampaign) {
        return { triggered: false, message, policy }
      }
      // Once an account/action is disabled the current run must release its
      // campaign too; preserve the existing waiting-state lifecycle fallback.
      const campaignStatus = policy.updateStatusCampaign || 'chờ xử lý'

      if (options.explicitOnly && policy.updateLoginStatus) {
        await this.updateErrorPolicyAccount(account, campaign, { loginStatus: policy.updateLoginStatus })
      }

      if (policy.updateStatusAccount) {
        await this.updateErrorPolicyAccount(account, campaign, { status: policy.updateStatusAccount })
      }
      if (policy.disableActionCodes.length > 0) {
        await this.supabase.disableAccountActions(account.id, policy.disableActionCodes, policy.timeDisableActions, {
          errorCode: policy.errorCode,
          reason: message,
          ...await this.resolvePolicyActionDisableContext(policy)
        })
        try { this.mainWindow.webContents.send(IPC_EVENTS.ACCOUNT_STATUS_UPDATED) } catch {}
      }

      // The campaign note carries threshold context; keep the existing policy
      // progress text and side effects unchanged.
      const note = options.campaignNote || message
      await updateCampaign(campaignStatus, note)
      await this.logCampaignProgress(campaign, `⚠️ Dừng chiến dịch "${campaign.name}": ${message}`)

      return { triggered: true, message: note, policy }
    })
  }

  private async handleCampaignBadTarget(
    account: AutoAccount,
    campaign: Campaign,
    inputDataId: number | null | undefined,
    errorCode: string,
    actionCode: string | undefined,
    replacements: Record<string, string | undefined> = {},
    options: TargetErrorPolicyOptions = {}
  ): Promise<CampaignBadTargetResult> {
    return this.runCampaignErrorPolicy(campaign.id, async () => {
      const policyReplacements: Record<string, string | undefined> = {
        ...replacements,
        actionCode: replacements.actionCode || actionCode,
        action_code: replacements.action_code || actionCode
      }
      const specificPolicy = options.policy !== undefined ? options.policy : await this.supabase.getErrorPolicy(errorCode)
      const isUndefinedErrorPolicy = errorCode === 'err_undefined' || !specificPolicy
      const policy = options.policy !== undefined ? options.policy : specificPolicy || await this.supabase.getErrorPolicy('err_undefined')
      const safeUserMessage = String(policyReplacements.safeUserMessage || '').trim() || undefined
      const userFacingReplacements = isUndefinedErrorPolicy
        ? {
            ...policyReplacements,
            message: safeUserMessage,
            x: safeUserMessage
          }
        : policyReplacements
      const targetEffects = managedTargetEffects(campaign.id, inputDataId)
      if (targetEffects && targetEffects.badTargetEffect !== 'increment') {
        return this.applyRuntimeErrorPolicy(account, campaign, errorCode, actionCode, policyReplacements, { ...options, explicitOnly: true })
      }
      const threshold = this.getPolicyThreshold(policy)
      if (!policy || !threshold) {
        if (options.explicitOnly && policy?.countsTowardBadTarget) {
          const count = options.targetCounter?.count ?? (await this.supabase.incrementCampaignBadTargetCount(
            campaign.id, inputDataId, policyReplacements.message || policy.errorName
          )).countConsecutiveBadTargets
          if (options.targetCounter) options.targetCounter.count = count
        }
        return this.applyRuntimeErrorPolicy(account, campaign, errorCode, actionCode, policyReplacements, options)
      }

      const configuredNotice = this.renderPolicyMessage(policy.notiRunningProcess, userFacingReplacements)
      const notice = this.addActionContextToMessage(
        (isUndefinedErrorPolicy ? safeUserMessage || configuredNotice : configuredNotice || policyReplacements.message)
        || policy.errorName,
        userFacingReplacements
      )
      const failureMessage = isUndefinedErrorPolicy
        ? safeUserMessage || notice
        : policyReplacements.message || notice
      const count = options.targetCounter?.count ?? (await this.supabase.incrementCampaignBadTargetCount(
        campaign.id, inputDataId, failureMessage
      )).countConsecutiveBadTargets
      if (options.targetCounter) options.targetCounter.count = count
      // Page inbox messaging gets one scheduler restart before the policy is
      // applied. Keep the counter so the restarted run must add a full second
      // threshold of consecutive bad targets; any success resets it as usual.
      const shouldRetryPageInboxOnce = campaign.actionId === PAGE_INBOX_MESSAGE_ACTION_ID
      const finalThreshold = shouldRetryPageInboxOnce ? threshold * 2 : threshold

      if (count < threshold) {
        const message = `${notice} (${count}/${threshold})`
        return { triggered: false, message, policy, count, threshold }
      }

      if (shouldRetryPageInboxOnce && count > threshold && count < finalThreshold) {
        const retryCount = count - threshold
        const message = `${notice} (${retryCount}/${threshold} trong lượt tự chạy lại)`
        return { triggered: false, message, policy, count, threshold }
      }

      if (options.explicitOnly && !policy.updateStatusAccount && !policy.updateLoginStatus &&
        policy.disableActionCodes.length === 0 && !policy.updateStatusCampaign) {
        return { triggered: false, message: notice, policy, count, threshold }
      }

      let thresholdReason = String(
        policyReplacements.thresholdReason ||
        safeUserMessage ||
        policyReplacements.message ||
        failureMessage ||
        'Lỗi không xác định'
      ).trim() || 'Lỗi không xác định'
      if (isUndefinedErrorPolicy) {
        thresholdReason = await this.diagnoseUndefinedErrorWithScreenshot(
          account,
          campaign,
          inputDataId,
          policyReplacements,
          thresholdReason
        ) || thresholdReason
      }

      if (shouldRetryPageInboxOnce && count === threshold) {
        const message = `Tự chạy lại thêm 1 lần sau ${threshold} lỗi/thất bại liên tiếp: ${thresholdReason}`
        await this.updateErrorPolicyCampaign(campaign, { status: 'chờ xử lý', note: message })
        await this.logCampaignProgress(
          campaign,
          `⚠️ Chiến dịch đã lỗi/thất bại liên tiếp ${threshold} lần; chuyển về chờ xử lý để tự chạy lại thêm 1 lần: ${thresholdReason}`
        )
        return { triggered: true, message, policy, count, threshold }
      }

      await this.logCampaignProgress(
        campaign,
        shouldRetryPageInboxOnce
          ? `⚠️ Lượt tự chạy lại tiếp tục lỗi/thất bại liên tiếp ${threshold} lần: ${thresholdReason}`
          : `⚠️ Chiến dịch đã lỗi/thất bại liên tiếp ${threshold} lần: ${thresholdReason}`
      )

      const campaignNote = `Dừng sau ${count} data lỗi/thất bại liên tiếp (ngưỡng ${finalThreshold}): ${thresholdReason}`
      const handled = await this.applyRuntimeErrorPolicy(account, campaign, errorCode, actionCode, policyReplacements, { ...options, campaignNote })
      return { ...handled, count, threshold }
    })
  }

  private async resetCampaignBadTargetCount(campaign: Campaign, requireSuccess = false): Promise<void> {
    if (requireSuccess) {
      await this.runCampaignErrorPolicy(campaign.id, () => this.supabase.resetCampaignBadTargetCount(campaign.id))
      return
    }
    try {
      await this.supabase.resetCampaignBadTargetCount(campaign.id)
    } catch (err) {
      console.error(`Failed to reset campaign bad target counter for campaign ${campaign.id}:`, err)
    }
  }

  private async handleRuntimeError(
    account: AutoAccount,
    campaign: Campaign,
    errorCode: string,
    actionCode: string | undefined,
    replacements: Record<string, string | undefined> = {}
  ): Promise<RuntimeErrorResult> {
    return this.applyRuntimeErrorPolicy(account, campaign, errorCode, actionCode, replacements)
  }

  private renderPolicyMessage(template: string | null | undefined, replacements: Record<string, string | undefined>): string {
    if (!template) return ''
    return template
      .replace(/\[x\]/g, replacements.x || replacements.message || '')
      .replace(/\[t\]/g, replacements.t || '')
      .replace(/\[a\]/g, replacements.actionName || replacements.action || replacements.a || '')
      .replace(/\[action\]/g, replacements.actionName || replacements.action || replacements.a || '')
      .replace(/\[action_code\]/g, replacements.actionCode || replacements.action_code || '')
      .trim()
  }

  private async resolvePolicyActionDisableContext(
    policy: AutoErrorPolicy
  ): Promise<Pick<DisableAccountActionContext, 'dateEnable' | 'daysAtTime'>> {
    if (policy.disableActionMode === 'days_at_time') {
      return { daysAtTime: { days: policy.disableActionDays, time: policy.disableActionTime } }
    }
    if (policy.disableActionMode === 'end_of_day') {
      return { dateEnable: (await this.supabase.getRuntimeClock()).nextVietnamMidnight }
    }
    if (policy.disableActionMode === 'indefinite') return { dateEnable: null }
    return {}
  }

  /** Build variables object inject vào engine v2. */
  private async buildVariablesV2(
    campaign: Campaign,
    detail: CampaignInputData | null,
    accountId: number,
    currentSourceLink: string,
    detailIndex: number,
    groupPostApproval?: {
      skipPostByKnownApproval?: boolean
      requiresPostApproval?: boolean | null
      source?: string
    },
    mediaTempPaths: string[] = [],
    skippedLimitActionCodes: Set<string> = new Set()
  ): Promise<Record<string, unknown>> {
    const extra = campaign.extraSettings || {}
    const pageInboxConversation = campaign.actionId === PAGE_INBOX_MESSAGE_ACTION_ID
      ? await this.readPageInboxConversation(accountId, extra.pageInboxPageUid, detail?.uid)
      : null
    const nativeGroupShare = isNativeGroupPostShare(campaign.actionId, extra)
    const deferredContent = this.campaignContentPreparationRuns.has(campaign.id)
    if (deferredContent) this.campaignContentMediaPaths.set(campaign.id, mediaTempPaths)
    const formattedContentEnabled = this.isFormattedContentCampaign(campaign)
    const isActionSkippedByLimit = (actionCode: string) => skippedLimitActionCodes.has(actionCode)
    const skipMessageByLimit = this.shouldSkipMessageByLimit(campaign, skippedLimitActionCodes)
    const skipAddFriendByLimit = this.shouldSkipAddFriendByLimit(skippedLimitActionCodes)
    const canUseFindDataPostContentConditions =
      extra.isFindInPost === true || extra.isFindInComment === true || extra.isFindPostLink === true
    const canUseFindDataCommentContentConditions = extra.isFindInComment === true
    const canUseCommentSeedingPostContentConditions = campaign.actionId === COMMENT_SEEDING_FEED_ACTION_ID
    const canUsePostContentConditions = canUseFindDataPostContentConditions || canUseCommentSeedingPostContentConditions
    const pagePostMode = extra.pagePostMode || 'api'
    const postWithBackground = !nativeGroupShare && !formattedContentEnabled && extra.postWithBackground === true && (
      campaign.actionId === 'facebook_timeline_post' ||
      (campaign.actionId === PAGE_POST_ACTION_ID && pagePostMode === 'ui') ||
      campaign.actionId === GROUP_POST_ACTION_ID
    )

    // Comment seeding/group-post workflows use the shared comment iteration +
    // media contract. Newsfeed has its own comment flow but still consumes the
    // legacy `enableComment` variable, so preserve that toggle without letting
    // dormant comment media participate in its run.
    const usesCommentIterations = this.campaignUsesCommentIterations(campaign)
    const usesNewsfeedComment = campaign.actionId === NEWSFEED_INTERACTION_ACTION_ID
    // Đăng bài ẩn danh (anh chốt 21/11/2026): không comment, không đăng kèm chia sẻ; block engine bật công tắc "Đăng ẩn danh".
    const groupPostAnonymous = isGroupPostAnonymous(campaign.actionId, extra)
    const enableComment = (usesCommentIterations || usesNewsfeedComment) &&
      (extra.enableComment ?? false) &&
      !groupPostAnonymous &&
      !isActionSkippedByLimit('fb_comment')
    const enableCommentIterations = usesCommentIterations && enableComment
    const enablePostLike = !nativeGroupShare && (extra.enablePostLike ?? false) && !isActionSkippedByLimit('fb_like_post')
    const commentGroupMode = extra.commentGroupMode || 'all'
    const commentType = extra.commentType || 'own'
    // Q10 (16/11/2026): "Số comment tối đa" / "Số bài cần comment" không quá trần facebook.max_comments (mặc định 20, sửa ở DB); chiến dịch
    // cũ đặt hơn trần chỉ chạy tới trần (bản Desktop này, cả bộ cũ lẫn engine).
    const maxComments = cachedFacebookRuntimeSettings().maxComments
    const rawCommentCount = Math.floor(Number(extra.commentCount ?? 3))
    const commentCount = Math.min(maxComments, Number.isFinite(rawCommentCount) ? Math.max(1, rawCommentCount) : 3)
    const rawPostsPerTarget = extra.postsPerTarget == null ? null : Math.floor(Number(extra.postsPerTarget))
    const postsPerTarget = rawPostsPerTarget != null && Number.isFinite(rawPostsPerTarget)
      ? Math.min(maxComments, Math.max(1, rawPostsPerTarget)) : null
    let commentIndices: number[] = []
    if (enableCommentIterations) {
      if (commentType === 'own') commentIndices = [1]
      else if (commentType === 'all') for (let i = 0; i < commentCount; i++) commentIndices.push(i + 1)
      else for (let i = 0; i < commentCount; i++) commentIndices.push(i + 2)
    }
    const useAdvancedCommentContent = this.shouldUseAdvancedCommentContent(campaign)
    const rawCommentVariants = this.splitContentVariants(extra.commentContent)
    const selectedAdvancedContentItem = this.shouldUseAdvancedContent(campaign)
      ? selectAdvancedContentItem(campaign.extraSettings, detailIndex)
      : null
    const selectedRawPostContent = deferredContent || useAdvancedCommentContent
      ? ''
      : this.getRawCampaignContentForIndex(campaign, detailIndex)
    const selectedPostContent = campaign.actionId === FACEBOOK_JOIN_GROUP_ACTION_ID
      ? ''
      : formattedContentEnabled
        ? this.isBrowserlessCampaign(campaign)
          ? selectedRawPostContent
          : transformFormattedContentText(selectedRawPostContent, text => this.renderSpinContent(text))
        : this.isBrowserlessCampaign(campaign)
          ? selectedRawPostContent
          : this.renderSpinContent(selectedRawPostContent)
    const skipMainMediaForThisRun = !this.campaignUsesMainMedia(campaign) ||
      (this.campaignUsesMessageMedia(campaign) && skipMessageByLimit) ||
      (campaign.actionId === GROUP_POST_ACTION_ID && groupPostApproval?.skipPostByKnownApproval === true)
    const postAsReels = campaign.actionId === 'facebook_timeline_post' && !postWithBackground && extra.postAsReels === true
    const validPostImages = deferredContent || skipMainMediaForThisRun || postWithBackground || useAdvancedCommentContent
      ? []
      : await this.resolveCampaignMediaForIndex(
          campaign,
          detailIndex,
          postWithBackground,
          mediaTempPaths,
          postAsReels ? 1 : undefined
        )
    if (!deferredContent && postAsReels && (validPostImages.length !== 1 || !isVideoMediaSource('', validPostImages[0]))) {
      throw new Error('Đăng Reels cần đúng 1 video hợp lệ cho mỗi lượt chạy')
    }
    if (campaign.actionId === PAGE_POST_ACTION_ID && pagePostMode === 'api' && validPostImages.some(media => !isImageMediaSource('', media))) {
      throw new Error('Đăng fanpage bằng API hiện chỉ hỗ trợ ảnh; hãy chuyển sang chế độ UI để dùng video')
    }
    if (campaign.actionId.startsWith('facebook_') && validPostImages.some(media => !isImageOrVideoMediaSource('', media))) {
      throw new Error('Media Facebook chỉ hỗ trợ ảnh hoặc video')
    }
    const commentBatchCount = !usesCommentIterations
      ? 1
      : useAdvancedCommentContent && campaign.actionId === COMMENT_SEEDING_POST_ACTION_ID
        ? 1
        : Math.max(commentIndices.length, Number(postsPerTarget ?? commentCount), 1)
    let commentVariants: string[]
    let commentImageBatches: string[][]
    let commentImageOption: 'none' | 'all' | 'random'

    if (deferredContent) {
      // Iteration scaffolding only. The consuming comment block allocates after its gates.
      commentVariants = Array.from({ length: commentBatchCount }, () => '')
      commentImageBatches = Array.from({ length: commentBatchCount }, () => [])
      commentImageOption = 'none'
    } else if (useAdvancedCommentContent) {
      // Keep rotation deterministic across both axes: all slots of target 0,
      // then all slots of target 1, and so on. Only the saved campaign
      // snapshot participates; source template/group metadata is never read.
      const advancedBatches: Array<{ text: string; images: string[] }> = []
      for (let slotIndex = 0; slotIndex < commentBatchCount; slotIndex++) {
        const linearIndex = detailIndex * commentBatchCount + slotIndex
        const item = selectAdvancedContentItem(campaign.extraSettings, linearIndex)
        advancedBatches.push({
          text: this.renderSpinContent(item?.content || ''),
          images: enableComment
            ? await this.resolveAdvancedCommentMedia(item, mediaTempPaths)
            : []
        })
      }
      commentVariants = advancedBatches.map(batch => batch.text)
      commentImageBatches = advancedBatches.map(batch => batch.images)
      commentImageOption = commentImageBatches.some(images => images.length > 0) ? 'all' : 'none'
    } else {
      const storedCommentImageOption = String(extra.commentImageOption || 'none')
      commentImageOption = storedCommentImageOption === 'random'
        ? 'random'
        : storedCommentImageOption === 'none'
          ? 'none'
          : 'all'
      const shouldUseCommentImages = enableCommentIterations && commentImageOption !== 'none'
      const availableCommentImages = Array.isArray(extra.commentImages) ? extra.commentImages : []
      if (shouldUseCommentImages && availableCommentImages.some(item => (
        this.hasDeclaredMediaSource(item) && !this.isCampaignMediaImageOrVideo(item)
      ))) {
        throw new Error('Media comment Facebook chỉ hỗ trợ ảnh hoặc video')
      }
      commentVariants = Array.from({ length: commentBatchCount }, (_, k) =>
        this.renderSpinContent(this.cycleVariant(rawCommentVariants, k))
      )
      if (!shouldUseCommentImages) {
        commentImageBatches = Array.from({ length: commentBatchCount }, () => [])
      } else if (commentImageOption === 'random') {
        commentImageBatches = []
        for (let slotIndex = 0; slotIndex < commentBatchCount; slotIndex++) {
          commentImageBatches.push(
            await this.resolveMediaSelection(availableCommentImages, 'random', 1, mediaTempPaths)
          )
        }
      } else {
        const firstDeclaredCommentImage = availableCommentImages.find(item => this.hasDeclaredMediaSource(item))
        const firstCommentImage = await this.resolveMediaSelection(
          firstDeclaredCommentImage ? [firstDeclaredCommentImage] : [],
          'all',
          1,
          mediaTempPaths
        )
        commentImageBatches = Array.from({ length: commentBatchCount }, () => [...firstCommentImage])
      }
    }
    const commentIterations = commentIndices.map((position, k) => ({
      position,
      text: this.cycleVariant(commentVariants, k),
      images: commentImageBatches[k] || []
    }))
    const legacyAdvancedEmailSubject = extra.advancedContentSource === 'group_snapshot'
      ? ''
      : String(extra.emailSubject ?? '')
    const selectedEmailSubject = campaign.actionId === EMAIL_SEND_ACTION_ID && selectedAdvancedContentItem
      ? String(selectedAdvancedContentItem.emailSubject ?? legacyAdvancedEmailSubject)
      : (extra.emailSubject || '')
    // Tìm group bằng search kèm quản trị viên: group đã lưu ở các lượt trước của cùng từ khoá không đọc lại quản trị viên (mỗi lượt app chỉ lưu
    // group mới; đọc lại là mở lại hàng chục trang Facebook cho dữ liệu sẽ bị bỏ). Chỉ đọc DB khi chiến dịch bật ô này.
    const findFacebookGroupAdmins = campaign.actionId === FIND_DATA_SEARCH_ACTION_ID
      && extra.isFindFacebookGroup === true && extra.isFindFacebookGroupAdmins === true
    const findDataAdminSkipGroupKeys = findFacebookGroupAdmins
      ? Array.from((await this.getPreviouslyFoundValuesForInputData(campaign.id, detail?.id)).facebookGroups)
      : []
    // Tìm từ khóa trong group: bài đã đọc ở các lượt trước (30 ngày, cùng điều kiện tìm) để block bỏ qua (V755). Chỉ đọc DB khi bật tìm từ khóa.
    const groupSearchKeywordList = getGroupSearchKeywordList(campaign.actionId, extra as Record<string, unknown>)
    const findDataSeenPostKeys = groupSearchKeywordList.length > 0
      ? await this.loadFindDataSeenPostKeys(campaign.id, findDataSeenScope(campaign.actionId, extra as Record<string, unknown>, detail))
      : []

    return {
      campaignId: campaign.id,
      campaignName: campaign.name,
      campaignContent: selectedPostContent,
      originalCampaignContent: selectedPostContent,
      manualContentNative: selectedPostContent,
      sourceContentPlain: '',
      formattedContentEnabled,
      rewriteContentEachRun: !formattedContentEnabled && extra.rewriteContentEachRun === true,
      campaignInputDataName: detail?.name || '',
      inputDataName: detail?.name || '',
      images: validPostImages,
      accountId,
      // Comment
      enableComment,
      rewriteCommentContentEachRun: extra.rewriteCommentContentEachRun === true,
      commentGroupMode,
      commentType,
      commentCount,
      commentIterations,
      commentVariants,
      // Legacy comment blocks fall back to `commentImages` whenever the
      // current batch has no image. Advanced items intentionally allow an
      // empty image batch, so keep that fallback empty to avoid reusing the
      // first item's image for later image-less items. Simple mode preserves
      // the existing shared-image behavior.
      commentImages: useAdvancedCommentContent ? [] : (commentImageBatches[0] || []),
      commentImageBatches,
      commentImageOption: enableCommentIterations ? commentImageOption : 'none',
      enablePostLike,
      postsPerTarget: postsPerTarget ?? commentCount,
      commentPostSort: canUseCommentSeedingPostContentConditions
        ? (extra.commentPostSort ?? 'recent_activity')
        : undefined,
      isFindPostByKeywords: canUsePostContentConditions ? (extra.isFindPostByKeywords ?? false) : false,
      postKeywords: canUsePostContentConditions ? (extra.postKeywords ?? '') : '',
      isFindPostByContentAI: canUsePostContentConditions ? (extra.isFindPostByContentAI ?? false) : false,
      postContentAI: canUsePostContentConditions ? (extra.postContentAI ?? '') : '',
      // Newsfeed interaction extras
      newsfeedTimeMinutes: this.facebookRandomTurns.get(campaign.id)?.quantity ?? extra.newsfeedTimeMinutes ?? 20,
      newsfeedLikeKind: extra.newsfeedLikeKind || '',
      newsfeedLikeLimit: extra.newsfeedLikeLimit ?? 10,
      newsfeedCommentKind: extra.newsfeedCommentKind || '',
      newsfeedCommentLimit: extra.newsfeedCommentLimit ?? 10,
      newsfeedCommentContent: extra.newsfeedCommentContent || '',
      newsfeedCommentUseAI: extra.newsfeedCommentUseAI === true,
      // Group post extras
      leaveGroupOnPendingApproval: extra.leaveGroupOnPendingApproval ?? false,
      autoJoinGroupAfterPost: !nativeGroupShare && (extra.autoJoinGroupAfterPost ?? false),
      groupPostShareFromPost: nativeGroupShare,
      groupPostShareCaption: nativeGroupShare ? String(extra.groupPostShareCaption || '') : '',
      shuffleGroupList: extra.shuffleGroupList ?? false,
      skipPostIfGroupRequiresApproval: extra.skipPostIfGroupRequiresApproval ?? false,
      skipGroupPostByKnownApproval: groupPostApproval?.skipPostByKnownApproval === true,
      groupPostRequiresPostApproval: groupPostApproval?.requiresPostApproval ?? null,
      groupPostApprovalSource: groupPostApproval?.source || '',
      enableGroupPostShareToJoinedGroups: extra.enableGroupPostShareToJoinedGroups === true && !groupPostAnonymous,
      groupPostAnonymous,
      groupPostShareTargets: [],
      groupPostShareMaxCount: 0,
      // Timeline/page/group post extras
      sharePost: postWithBackground ? false : (extra.sharePost ?? false),
      postWithBackground,
      copyContentFromSource: nativeGroupShare || postWithBackground ? false : (extra.copyContentFromSource ?? false),
      includeSourceImages: nativeGroupShare || postWithBackground ? false : (extra.includeSourceImages ?? false),
      rewriteSourceContentWithAI: nativeGroupShare || postWithBackground ? false : extra.rewriteSourceContentWithAI === true,
      sourceContentAiPrompt: postWithBackground ? '' : (extra.sourceContentAiPrompt || ''),
      postAsReels,
      sourceLink: currentSourceLink,
      targetUrl: detail?.uid || currentSourceLink,
      videoPath: validPostImages[0] || '',
      // Page post extras
      pagePostMode,
      pageUid: detail?.uid || '',
      pageName: detail?.name || '',
      businessUrl: 'https://business.facebook.com/content_management',
      // Message extras
      facebookFriendOutcomeVersion: 1,
      enableMessage: (
        campaign.actionId === MESSAGE_FRIEND_ACTION_ID ||
        campaign.actionId === PAGE_INBOX_MESSAGE_ACTION_ID ||
        campaign.actionId === ZALO_MESSAGE_FRIEND_ACTION_ID ||
        campaign.actionId === ZALO_MESSAGE_BIRTHDAY_ACTION_ID ||
        campaign.actionId === ZALO_MESSAGE_GROUP_ACTION_ID
      ) ? !skipMessageByLimit : ((extra.enableMessage ?? false) && !skipMessageByLimit),
      enableAddFriend: (
        campaign.actionId === MESSAGE_FRIEND_ACTION_ID ||
        campaign.actionId === PAGE_INBOX_MESSAGE_ACTION_ID ||
        campaign.actionId === ZALO_MESSAGE_FRIEND_ACTION_ID ||
        campaign.actionId === ZALO_MESSAGE_BIRTHDAY_ACTION_ID ||
        campaign.actionId === ZALO_MESSAGE_GROUP_ACTION_ID
      ) ? false : ((extra.enableAddFriend ?? false) && !skipAddFriendByLimit),
      pageInboxPageUid: extra.pageInboxPageUid || '',
      pageInboxPageName: extra.pageInboxPageName || '',
      // Mã cuộc trò chuyện của khách (lưu lúc quét): khối gửi dùng để nhận đúng người khi Page có nhiều người trùng tên. Không có thì khối chạy như cũ.
      ...(pageInboxConversation?.number ? { inputDataConversationId: pageInboxConversation.number } : {}),
      // Lấy mã đó từ đâu, hoặc vì sao không có. Khối không đọc; chỉ để tra về sau trong auto_runs.variables.
      ...(pageInboxConversation ? { inputDataConversationLookup: pageInboxConversation.lookup } : {}),
      // Ô "Vẫn gửi khi Page có nhiều người trùng tên với khách" của chiến dịch. Khối gửi (V799): không tích mà ô tìm kiếm ra nhiều người trùng
      // nguyên tên, không xác định được ai là khách, thì không gửi (FB61). Bản app không đưa biến này thì khối chạy như trước.
      ...(campaign.actionId === PAGE_INBOX_MESSAGE_ACTION_ID ? { pageInboxSendSameName: extra.pageInboxSendSameName === true } : {}),
      // Find data in group extras
      isFindPhone: extra.isFindPhone ?? false,
      isFindLinkGroupZalo: extra.isFindLinkGroupZalo ?? false,
      isFindUid: extra.isFindUid ?? false,
      isFindPostLink: extra.isFindPostLink ?? false,
      isFindInPost: extra.isFindInPost ?? false,
      sortTypePost: extra.sortTypePost ?? 'most_relevant',
      countPostFindData: extra.countPostFindData ?? 10,
      ...(() => {
        const keywordList = groupSearchKeywordList
        const enabled = keywordList.length > 0
        return {
          isFindInGroupByKeywords: enabled,
          groupSearchKeywords: enabled ? keywordList.join(', ') : '',
          groupSearchKeywordList: keywordList,
          groupSearchRecentOnly: enabled ? (extra.groupSearchRecentOnly === true) : false,
          groupSearchPostYear: enabled ? normalizeGroupSearchPostYear(extra.groupSearchPostYear) : 'all',
          findDataSeenPostKeys
        }
      })(),
      isFindInComment: extra.isFindInComment ?? false,
      sortTypeComment: extra.sortTypeComment ?? 'most_relevant',
      countCommentFindData: extra.countCommentFindData ?? 30,
      isFindNewInteractors: extra.isFindNewInteractors ?? false,
      isFindInGroupMembers: extra.isFindInGroupMembers ?? false,
      countGroupMemberFindData: extra.countGroupMemberFindData ?? 100,
      // Find data by Facebook Search extras
      isFindFacebookGroup: extra.isFindFacebookGroup ?? false,
      countSearchPostFindData: extra.countSearchPostFindData ?? extra.countPostFindData ?? 10,
      countSearchGroupFindData: extra.countSearchGroupFindData ?? 20,
      searchPostRecentOnly: extra.searchPostRecentOnly ?? false,
      searchPostSeenOnly: extra.searchPostSeenOnly ?? false,
      searchPostDateFilter: extra.searchPostDateFilter ?? 'all',
      searchPostAuthorFilter: extra.searchPostAuthorFilter ?? 'all',
      searchPostTaggedLocation: extra.searchPostTaggedLocation ?? 'all',
      searchGroupCity: extra.searchGroupCity || '',
      searchGroupNearMe: extra.searchGroupNearMe ?? false,
      searchGroupPublicOnly: extra.searchGroupPublicOnly ?? false,
      searchGroupMineOnly: extra.searchGroupMineOnly ?? false,
      minSearchGroupMembers: extra.minSearchGroupMembers ?? 0,
      minSearchGroupPostsPerDay: extra.minSearchGroupPostsPerDay ?? 0,
      isFindFacebookGroupAdmins: findFacebookGroupAdmins,
      findDataAdminSkipGroupKeys: findDataAdminSkipGroupKeys,
      isFindCommentByKeywords: canUseFindDataCommentContentConditions ? (extra.isFindCommentByKeywords ?? false) : false,
      commentKeywords: canUseFindDataCommentContentConditions ? (extra.commentKeywords ?? '') : '',
      isFindCommentByContentAI: canUseFindDataCommentContentConditions ? (extra.isFindCommentByContentAI ?? false) : false,
      commentContentAI: canUseFindDataCommentContentConditions ? (extra.commentContentAI ?? '') : '',
      // Detail-specific.
      // inputDataUid pass nguyên dạng raw (UID thuần hoặc link) — workflow block
      // `fb_resolve_url` sẽ verify/normalize tuỳ theo urlType (group/profile/messenger).
      targetUid: detail?.uid || '',
      targetName: detail?.name || '',
      targetPhone: detail?.phone || '',
      // Email
      targetEmail: detail?.email || '',
      emailSubject: selectedEmailSubject,
      emailBodyIsHtml: extra.emailBodyIsHtml === true,
      emailCheckLinkClicks: extra.emailCheckLinkClicks === true,
      friendRequestMessage: extra.friendRequestMessage || '',
      enableZaloTag: extra.enableZaloTag === true,
      zaloTagId: extra.zaloTagId ?? null,
      zaloTagName: extra.zaloTagName || '',
      enableZaloAlias: extra.enableZaloAlias === true,
      zaloAlias: extra.zaloAliasTemplate || '',
      zaloAddGroupMemberTargetGroupId: this.firstNonEmptyString(extra.zaloAddGroupMemberTargetGroupId),
      zaloAddGroupMemberTargetGroupName: this.firstNonEmptyString(extra.zaloAddGroupMemberTargetGroupName),
      zaloAddGroupMemberUseShareMethod: extra.zaloAddGroupMemberUseShareMethod === true,
      inputData: detail ? {
        id: detail.id,
        name: detail.name || '',
        phone: detail.phone || '',
        uid: detail.uid || '',
        email: detail.email || '',
        info1: detail.info1 || '',
        info2: detail.info2 || '',
        info3: detail.info3 || '',
        info4: detail.info4 || '',
        info5: detail.info5 || ''
      } : {},
      ...(detail ? {
        inputDataId: detail.id,
        inputDataName: detail.name,
        inputDataUid: detail.uid,
        inputDataPhone: detail.phone,
        inputDataEmail: detail.email,
        inputDataInfo1: detail.info1,
        inputDataInfo2: detail.info2,
        inputDataInfo3: detail.info3,
        inputDataInfo4: detail.info4,
        inputDataInfo5: detail.info5
      } : {})
    }
  }

  /**
   * Hộp thư Page: số trong mã cuộc trò chuyện `t_…` của khách, lưu ở kho khách trên máy lúc quét. Kho chỉ có trên máy đã quét và nạp
   * SQLite nên chỉ nạp khi cần; không có thì khối gửi chạy như trước. `lookup` là nơi lấy được số hoặc lý do không có.
   */
  private async readPageInboxConversation(accountId: number, pageUid: unknown, customerUid: unknown): Promise<{ number: string; lookup: string }> {
    try {
      const repo = await import('../data/repositories/localAccountContactRepository')
      const found = repo.findPageInboxConversation(accountId, String(pageUid || ''), String(customerUid || ''))
      return typeof found.number === 'string' && (found.number === '' || /^[0-9]{10,20}$/.test(found.number)) ? found : { number: '', lookup: 'bad_thread' }
    } catch (error) {
      // Chỉ giữ mã lỗi (SQLITE_BUSY, ERR_DLOPEN_FAILED…), không chép câu lỗi vì có đường dẫn trên máy khách.
      const code = String((error as { code?: unknown } | null)?.code || '')
      return { number: '', lookup: /^[A-Z][A-Z0-9_]{1,40}$/.test(code) ? `read_error:${code}` : 'read_error' }
    }
  }

  private hasExplicitActionResult(step: RunStepV2): boolean {
    const out = step.output
    // Raw legacy statusCode alone does not claim the new result contract.
    return !!out && ('actionResult' in out || 'actionResults' in out || ('actionCode' in out && 'statusCode' in out))
  }

  private getCampaignLogContentPreview(content: string): string {
    if (content.length <= 50) return content
    let end = 50
    // Preserve the existing UTF-16 length limit without leaving half an emoji.
    // PostgREST rejects lone surrogates, even when JSON.stringify escapes them.
    const last = content.charCodeAt(end - 1)
    const next = content.charCodeAt(end)
    if (last >= 0xD800 && last <= 0xDBFF && next >= 0xDC00 && next <= 0xDFFF) end--
    return content.substring(0, end) + '...'
  }

  private newsfeedMilestonePayload(
    campaign: Campaign, detail: CampaignInputData | null, accountId: number, step: RunStepV2
  ): { action: import('../../shared/types').CreateCampaignDetailInput; progress: string; linkProgress?: string } | null {
    if (step.status !== 'success') return null
    const out = step.output || {}
    const isLike = step.blockName === 'fb_newsfeed_like_post' && out.liked === true
    const isComment = step.blockName === 'fb_newsfeed_comment_submit' && out.commented === true
    if (!isLike && !isComment) return null
    const targetName = String(out.targetName || 'bài viết newsfeed').trim()
    const postContent = String(out.postContent || '').trim()
    const text = String(out.text || '').trim()
    const commentUrl = isComment ? String(out.commentUrl || '').trim() : ''
    const content = isLike ? postContent : text
    const preview = this.getCampaignLogContentPreview(content)
    return {
      action: {
        inputDataId: detail?.id, campaignId: campaign.id, accountId,
        actionCode: isLike ? 'fb_like_post' : 'fb_comment', actionName: isLike ? 'Like post' : 'Comment',
        status: 'thành công',
        postUrl: commentUrl || undefined,
        log: isLike
          ? (preview ? `Đã like bài newsfeed của ${targetName}: "${preview}"` : `Đã like bài newsfeed của ${targetName}`)
          : (preview ? `Đã comment bài newsfeed của ${targetName}: "${preview}"` : `Đã comment bài newsfeed của ${targetName}`),
        data: { targetName, targetUid: out.targetUid || undefined, postContent: postContent || undefined,
          ...(isComment ? { commentContent: text || undefined, commentUrl: commentUrl || undefined } : {}), source: 'newsfeed', runId: step.runId, nodeId: step.nodeId }
      },
      progress: isLike ? `👍 Đã like bài newsfeed của "${targetName}"` : `💬 Đã comment bài newsfeed của "${targetName}"`,
      linkProgress: commentUrl ? `🔗 Link comment: ${commentUrl}` : undefined
    }
  }

  private groupPostShareTargets(steps: RunStepV2[], detail: CampaignInputData | null): GroupPostShareTarget[] {
    const shareStep = [...steps].reverse().find(x => x.blockName === 'fb_select_group_post_share_targets' && x.status === 'success')
    const shareOut = ((shareStep?.output as any) || {}) as { selectedTargets?: unknown }
    const rawSelectedTargets = Array.isArray(shareOut.selectedTargets) ? shareOut.selectedTargets : []
    const selectedShareTargets: GroupPostShareTarget[] = []
    const seenShareTargetIds = new Set<number>()
    for (const item of rawSelectedTargets) {
      const record = item && typeof item === 'object' ? item as Record<string, unknown> : {}
      const id = Number(record.id)
      if (!Number.isFinite(id) || id <= 0 || seenShareTargetIds.has(id)) continue
      if (detail && id === detail.id) continue
      const name = this.normalizeGroupPostShareName(record.name)
      selectedShareTargets.push({
        id,
        name: name || `group #${id}`,
        uid: String(record.uid || '').trim() || undefined
      })
      seenShareTargetIds.add(id)
    }
    return selectedShareTargets
  }

  private async finishGroupPostShareTarget(
    campaign: Campaign, target: GroupPostShareTarget, consumedGroupPostInputDataIds?: Set<number>
  ): Promise<void> {
    await this.supabase.updateCampaignInputData(target.id, {
      status: 'hoàn thành',
      note: 'Đăng bài dạng chia sẻ'
    })
    consumedGroupPostInputDataIds?.add(target.id)
    await this.logGroupPostShareSuccess(campaign, target.name)
  }

  private logGroupPostShareSuccess(campaign: Campaign, targetName: string): Promise<void> {
    return this.logCampaignProgress(campaign, `🔁 Đã chia sẽ bài viết vào nhóm "${targetName}"`)
  }

  private groupPostMilestonePayload(
    campaign: Campaign, detail: CampaignInputData | null, accountId: number, s: RunStepV2,
    steps: RunStepV2[], explicitOutput?: import('../../shared/actionStatusPolicy').ActionResultOutput
  ) {
    const inputDataName = this.getInputDataDisplayName(campaign, detail, '')
    const out = (s.output as any) || {}
    const posted = s.status === 'success' && (out.posted === true || out.ok === true
      || explicitOutput?.operationState === 'committed')
    const linkStep = [...steps].reverse().find(x => x.blockName === 'fb_get_first_group_post_link' && x.status === 'success')
    const linkOut = ((linkStep?.output as any) || {}) as { postUrl?: unknown; link?: unknown; rawPostLink?: unknown }
    const postUrl = posted
      ? this.cleanPostLinkForStorage(String(linkOut.postUrl || linkOut.link || out.postUrl || ''))
      : ''
    const detectStep = [...steps].reverse().find(x => x.blockName === 'fb_detect_pending_post' && x.status === 'success')
    const detectOut = ((detectStep?.output as any) || {}) as {
      isPending?: unknown
      pendingCheckConclusive?: unknown
      pendingContentUrl?: unknown
      pendingContentLinks?: unknown
      source?: unknown
    }
    const detectHasIsPending = typeof detectOut.isPending === 'boolean'
    const pendingCheckConclusive = detectOut.pendingCheckConclusive === false
      ? false
      : detectHasIsPending
    const isPending = detectHasIsPending ? detectOut.isPending === true : postUrl.includes('/pending_posts/')
    const requiresPostApproval = posted
      ? (isPending ? true : (pendingCheckConclusive ? false : undefined))
      : undefined
    const rawPostLink = String(linkOut.rawPostLink || '').trim()
    const failureMessage = String(s.error || out.error || out.message || 'Không xác nhận được form đăng bài đã đóng')
    const status: 'thành công' | 'thất bại' | 'lỗi' =
      posted ? 'thành công'
      : s.status === 'error' ? 'lỗi'
      : 'thất bại'
    const errorCode = status === 'lỗi'
      ? this.normalizeRuntimeError(campaign, [s], failureMessage).errorCode
      : undefined
    const pendingContentLinks = Array.isArray(detectOut.pendingContentLinks)
      ? detectOut.pendingContentLinks.map(link => String(link || '').trim()).filter(Boolean)
      : undefined
    const pendingApprovalLog = this.formatGroupPendingProgressLog(isPending, pendingCheckConclusive)
    const action: CreateCampaignDetailInput = {
      inputDataId: detail?.id,
      campaignId: campaign.id,
      accountId,
      actionCode: this.getPostActionCode(campaign),
      actionName: 'Đăng bài',
      status,
      errorCode,
      resultOutput: posted ? { actionCode: this.getPostActionCode(campaign)!, statusCode: 'campaign_detail_success',
        subStatusCode: this.getGroupPostSubStatusCode(isPending, pendingCheckConclusive),
        operationState: 'committed' } : undefined,
      resultSourceKey: `${s.id ?? s.nodeId}:${s.startedAt ?? ''}`,
      log: posted
        ? (detail ? `Đăng bài thành công vào ${inputDataName}${isPending ? ' (chờ duyệt)' : ''}` : `Đăng bài thành công${isPending ? ' (chờ duyệt)' : ''}`)
        : status === 'lỗi'
          ? (detail ? `Lỗi đăng bài vào ${inputDataName}: ${failureMessage}` : `Lỗi đăng bài: ${failureMessage}`)
          : (detail ? `Đăng bài thất bại vào ${inputDataName}: ${failureMessage}` : `Đăng bài thất bại: ${failureMessage}`),
      postUrl: postUrl || undefined,
      data: {
        isPending,
        pendingCheckConclusive,
        pendingContentUrl: typeof detectOut.pendingContentUrl === 'string' ? detectOut.pendingContentUrl : undefined,
        pendingContentLinks,
        pendingSource: typeof detectOut.source === 'string' ? detectOut.source : undefined,
        rawPostLink: rawPostLink || undefined,
        postUrl: postUrl || undefined,
        submitClosed: posted,
        errorCode,
        error: posted ? undefined : failureMessage
      }
    }
    return { action, finish: async (
      createCampaignDetail: (action: CreateCampaignDetailInput) => Promise<CampaignDetail | null>,
      consumedGroupPostInputDataIds?: Set<number>, explicitInputIds = new Set<number>()
    ) => {
      if (posted) {
        await this.syncGroupPostContactStatus(accountId, detail, requiresPostApproval)
        const selectedShareTargets = this.groupPostShareTargets(steps, detail)
        for (const target of selectedShareTargets) {
          if (explicitInputIds.has(target.id)) continue
          try {
            await createCampaignDetail({
              inputDataId: target.id,
              campaignId: campaign.id,
              accountId,
              actionCode: 'fb_post_group',
              actionName: 'Đăng bài',
              status: 'thành công',
              log: `Đăng bài dạng chia sẻ vào ${target.name}`,
              data: {
                shareMode: 'group_composer_add_group',
                sharedFromInputDataId: detail?.id ?? null,
                sharedFromName: inputDataName || undefined,
                targetUid: target.uid
              }
            })
            await this.finishGroupPostShareTarget(campaign, target, consumedGroupPostInputDataIds)
          } catch (shareErr) {
            if (shareErr instanceof ResultContractError) throw shareErr
            console.error('Failed log group post share target:', shareErr)
          }
        }
        await this.logCampaignProgress(campaign, `📝 Đăng bài thành công${detail ? ` vào "${inputDataName}"` : ''}`)
        await this.logCampaignProgress(campaign, pendingApprovalLog)
        if (postUrl) await this.logCampaignProgress(campaign, `🔗 Link bài post: ${postUrl}`)
        await this.enqueuePostBumpAfterGroupPost(campaign, postUrl, isPending)
      } else if (status === 'lỗi') {
        await this.logCampaignProgress(campaign, `❌ Lỗi đăng bài${detail ? ` vào "${inputDataName}"` : ''}: ${failureMessage}`)
      } else {
        await this.logCampaignProgress(campaign, `❌ Đăng bài thất bại${detail ? ` vào "${inputDataName}"` : ''}: ${failureMessage}`)
      }
    } }
  }

  private getHelperResultGuards(
    actionDetail: ZaloActionDetailOutput, email = actionDetail.actionCode === 'email_send'
  ): CreateCampaignDetailInput['resultGuards'] {
    return {
      quotaSuppressed: email && actionDetail.countsTowardLimit === false,
      operationState: actionDetail.deliveryCommitted ? 'committed' : actionDetail.preventInputRetry ? 'unknown' : undefined,
      legacySuppress: actionDetail.createDetail === false || !actionDetail.status,
      legacyInputEffect: actionDetail.resetInputToPending ? 'requeue' : undefined,
      partialDelivery: actionDetail.deliveryCommitted === true && actionDetail.status !== 'thành công',
      targetOnlyFailure: actionDetail.countsTowardBadTarget === false && actionDetail.status !== 'thành công'
    }
  }

  private applyHelperMilestoneControls(summary: MilestoneSummary, actionDetail: ZaloActionDetailOutput): void {
    if (actionDetail.optOutBlocked) summary.optOutBlocked = true

    if (actionDetail.deliveryCommitted) {
      summary.deliveryCommitted = true
      if (summary.resetInputToPending) {
        summary.preventInputRetry = true
        summary.resetInputToPending = false
        summary.inputCompletionNote = `${summary.pendingNote || actionDetail.log || 'Tin nhắn đã gửi'}. Không tự chạy lại data để tránh gửi trùng.`
      }
    }
    if (actionDetail.preventInputRetry) {
      // A successful first send cannot be rolled back. This terminal marker
      // wins over retry requests from every action before or after it.
      summary.preventInputRetry = true
      summary.resetInputToPending = false
      summary.inputCompletionNote = actionDetail.log || summary.inputCompletionNote
    }
    if (actionDetail.resetInputToPending) {
      if (summary.deliveryCommitted || summary.preventInputRetry) {
        summary.preventInputRetry = true
        summary.resetInputToPending = false
        const downstreamFailure = actionDetail.pendingNote || actionDetail.log
        if (downstreamFailure) {
          summary.inputCompletionNote = `${downstreamFailure}. Tin nhắn đã được gửi; không tự chạy lại data để tránh gửi trùng.`
        }
      } else {
        summary.resetInputToPending = true
        summary.pendingNote = actionDetail.pendingNote || actionDetail.log || summary.pendingNote
      }
    }
    if (actionDetail.stopAfterTarget) {
      summary.stopAfterTarget = true
      // A terminal policy detail (for example Zalo duplicate/fast message)
      // does not reset the input to pending, but its campaign notice still
      // has to survive so the outer stop handler does not use the generic
      // "Tài khoản Zalo cần kiểm tra lại" fallback.
      summary.pendingNote = actionDetail.pendingNote || actionDetail.log || summary.pendingNote
    }
  }

  private async logExplicitActionResultStep(
    campaign: Campaign, detail: CampaignInputData | null, accountId: number, step: RunStepV2, summary: MilestoneSummary,
    steps: RunStepV2[] = [step], consumedGroupPostInputDataIds?: Set<number>
  ): Promise<void> {
    const outputs = 'actionResults' in step.output ? step.output.actionResults : [step.output.actionResult ?? step.output]
    if (!Array.isArray(outputs) || !outputs.length) throw new ResultContractError('output_invalid', '', 'batch_empty')
    let writes = this.explicitMilestoneWrites.get(campaign.id)
    if (!writes) { writes = new Map(); this.explicitMilestoneWrites.set(campaign.id, writes) }
    const newsfeed = campaign.actionId === NEWSFEED_INTERACTION_ACTION_ID
      ? this.newsfeedMilestonePayload(campaign, detail, accountId, step) : null
    const helperDetail = this.getZaloActionDetailFromStep(step)
    const isGroupVerify = campaign.actionId === 'facebook_group_post' && step.blockName === 'fb_verify_group_post_form_closed'
    const shareTargets = isGroupVerify ? this.groupPostShareTargets(steps, detail) : []
    const explicitInputIds = new Set<number>(outputs.filter(row => row?.actionCode === 'fb_post_group')
      .map(row => row.inputDataId == null ? detail?.id : Number(row.inputDataId)).filter(id => id != null))
    let newsfeedLogged = false
    for (const [index, raw] of outputs.entries()) {
      const output = parseActionResultOutput(raw)
      if (!output) throw new ResultContractError('output_invalid', '', '')
      const row = raw as Record<string, unknown>
      const inputDataId = row.inputDataId == null ? detail?.id : Number(row.inputDataId)
      const sourceKey = step.actionResultSourceKeys?.[index]
        ?? JSON.stringify([step.runId, step.id ?? step.nodeId, step.startedAt, index])
      // Compare only result fields, not arbitrary context a merge adds to a
      // direct output. The origin belongs to the operation, not its relay node.
      const signature = actionResultSignature(row, detail?.id)
      const previous = writes.get(sourceKey)
      if (previous && previous.signature !== signature) throw new ResultContractError('result_key_conflict', output.actionCode, sourceKey)
      const helperLegacy = previous ? previous.helperDetail
        : helperDetail?.actionCode === output.actionCode && inputDataId === detail?.id ? helperDetail : null
      const errorPolicy: { receipt?: ExplicitResultErrorPolicy } = previous?.errorPolicy ?? {}
      let write = previous?.write
      if (!write) {
        // Share even failed attempts across progress/finalization and relays.
        // An uncertain write remains owned by the existing run cleanup path.
        write = (async () => {
          // The legacy newsfeed payload is a success-only adapter. An explicit
          // failure must not inherit its success text from leftover DOM flags.
          const legacy = newsfeed?.action.actionCode === output.actionCode
            && inputDataId === detail?.id
            && output.statusCode === 'campaign_detail_success' && !output.errorCode ? newsfeed : null
          const group = isGroupVerify && output.actionCode === 'fb_post_group' && inputDataId === detail?.id
            ? this.groupPostMilestonePayload(campaign, detail, accountId, step, steps, output) : null
          const shareTarget = isGroupVerify && output.actionCode === 'fb_post_group'
            ? shareTargets.find(target => target.id === inputDataId) : undefined
          const created = await this.writeCampaignDetail({ ...legacy?.action, ...group?.action, campaignId: campaign.id, accountId,
            inputDataId, actionCode: output.actionCode,
            actionName: String(row.actionName || legacy?.action.actionName || helperLegacy?.actionName || group?.action.actionName || this.getAccountActionName(output.actionCode)),
            resultOutput: group && output.subStatusCode == null
              ? { ...output, subStatusCode: group.action.resultOutput?.subStatusCode } : output,
            resultSourceKey: sourceKey,
            ...(helperLegacy ? {
              shouldCountAction: helperLegacy.countsTowardLimit === true,
              resultGuards: this.getHelperResultGuards(helperLegacy)
            } : {}),
            errorCode: output.errorCode,
            log: typeof row.message === 'string' ? row.message : legacy?.action.log ?? helperLegacy?.log ?? group?.action.log
              ?? (shareTarget ? `Đăng bài dạng chia sẻ vào ${shareTarget.name}` : undefined),
            data: { ...(legacy?.action.data ?? helperLegacy?.data ?? group?.action.data),
              ...(shareTarget ? { shareMode: 'group_composer_add_group', sharedFromInputDataId: detail?.id ?? null,
                sharedFromName: this.getInputDataDisplayName(campaign, detail, '') || undefined, targetUid: shareTarget.uid } : {}),
              ...(row.data && typeof row.data === 'object' ? row.data as Record<string, unknown> : {}) } })
          if (group) await group.finish(async action => {
            const shared = await this.writeCampaignDetail(action)
            if (shared) this.recordMilestoneSummary(summary, shared.status, shared.log, shared.actionName)
            return shared
          }, consumedGroupPostInputDataIds, explicitInputIds)
          if (shareTarget && created && output.operationState === 'committed') {
            await this.finishGroupPostShareTarget(campaign, shareTarget, consumedGroupPostInputDataIds)
          }
          if (created && inputDataId === detail?.id) await this.closePostBumpRowsOfMissingPost(campaign, detail, output.errorCode)
          const resultInput = inputDataId === detail?.id ? detail : null
          const helperProgress = helperLegacy ?? {
            actionCode: output.actionCode,
            actionName: created?.actionName || this.getAccountActionName(output.actionCode),
            log: typeof row.message === 'string' ? row.message : undefined
          }
          const explicitErrorCode = helperLegacy?.handledErrorCode !== output.errorCode ? output.errorCode : undefined
          const specific = explicitErrorCode ? await this.supabase.getErrorPolicy(explicitErrorCode) : null
          const policy = explicitErrorCode ? specific || await this.supabase.getErrorPolicy('err_undefined') : null
          // Logging is independent of detail suppression and stop/threshold effects.
          // Reuse the writer's rendered notice; suppressed pure outputs have no
          // detail/helper message, so render the same cached policy here.
          const policyNotice = policy ? this.renderPolicyMessage(policy.notiRunningProcess || policy.notiCampaign, {
            message: typeof row.message === 'string' ? row.message : undefined,
            x: typeof row.message === 'string' ? row.message : undefined,
            actionCode: output.actionCode, action_code: output.actionCode,
            actionName: helperProgress.actionName, action: helperProgress.actionName, a: helperProgress.actionName,
            t: policy.timeDisableActions == null ? undefined : String(policy.timeDisableActions)
          }) : ''
          const failure = !!output.errorCode || created?.reportGroup === 'failure'
            || created?.status === 'lỗi' || created?.status === 'thất bại'
          const progressMessage = created?.log || helperLegacy?.log || policyNotice || helperProgress.log
            || (failure ? policy?.errorName || 'Có lỗi xảy ra' : undefined)
          if (output.actionCode === 'email_send') {
            if (created) {
              // A batch must identify tracking per result; a wrapper ID cannot
              // be linked to several recipients or overwrite a previous link.
              await this.linkEmailResultTracking(campaign, resultInput, accountId, step, created,
                row.emailTrackingMessageId ?? (outputs.length === 1 ? step.output.emailTrackingMessageId : undefined))
            }
            await this.logHelperMilestoneProgress(campaign, { ...helperProgress, log: progressMessage }, created)
          } else if (output.actionCode.startsWith('zalo_')) {
            await this.logHelperMilestoneProgress(campaign, { ...helperProgress, log: progressMessage }, created)
            if (created) {
              await this.logZaloMilestoneContext(campaign, resultInput, helperProgress)
              await this.pushZaloMilestoneToSms(campaign, resultInput, created)
            }
          } else if (failure && !group) {
            // Group verification already owns its progress messages. Other
            // explicit results bypass the legacy exception/milestone logger.
            // Never label a batch sibling with the current target's name.
            const message = progressMessage || 'Có lỗi xảy ra'
            await this.logCampaignProgress(campaign, resultInput
              ? `❌ Lỗi "${this.getInputDataDisplayName(campaign, resultInput)}": ${message}`
              : `❌ ${this.formatZaloProgressLog({ ...helperProgress, log: message })}`)
          } else if (created?.status === 'thành công' && output.statusCode === 'campaign_detail_success'
            && output.operationState === 'committed' && output.actionCode === 'fb_post_group'
            && isNativeGroupPostShare(campaign.actionId, campaign.extraSettings)) {
            // Keep this inside the source-key write so relays/finalization do
            // not repeat the result log. Submission does not imply approval.
            await this.logGroupPostShareSuccess(campaign, this.getInputDataDisplayName(campaign, resultInput))
          }
          if (explicitErrorCode) {
            const receipt: ExplicitResultErrorPolicy = {
              inputDataId: inputDataId ?? null, actionCode: output.actionCode,
              errorCode: specific ? explicitErrorCode : 'err_undefined', policy,
              message: typeof row.message === 'string' ? row.message : undefined,
              thresholdReason: created ? this.getCampaignDetailRootReason(created) : undefined,
              runId: step.runId ? String(step.runId) : undefined,
              countsTowardBadTarget: created?.policySnapshot?.badTargetEffect === 'increment'
            }
            errorPolicy.receipt = receipt
            // Thresholds belong to the complete target, not an individual
            // result/progress event. Non-counting and immediate effects retain
            // their existing timing and share the same receipt on replay.
            // Engine v2 Facebook: DB đã quyết định chính sách theo kết quả vừa báo; không áp chính sách của bộ cũ lần nữa.
            if (!this.facebookEngineSinks.has(campaign.id) && (!this.getPolicyThreshold(policy) || !receipt.countsTowardBadTarget)) {
              const account = await this.supabase.getAccount(accountId)
              if (account) {
                receipt.handling = this.applyRuntimeErrorPolicy(account, campaign, receipt.errorCode, output.actionCode,
                  { message: receipt.message }, { policy, explicitOnly: true })
                await receipt.handling
              }
            }
          }
          if (legacy && !failure && !newsfeedLogged) {
            await this.logCampaignProgress(campaign, legacy.progress)
            if (legacy.linkProgress) await this.logCampaignProgress(campaign, legacy.linkProgress)
            newsfeedLogged = true
          }
          return created
        })()
        writes.set(sourceKey, { signature, write, helperDetail: helperLegacy, errorPolicy })
      }
      const created = await write
      if (errorPolicy.receipt) {
        const policies = summary.explicitErrorPolicies ??= new Map()
        policies.set(sourceKey, errorPolicy.receipt)
      }
      if (helperLegacy && !summary.helperControlSources?.has(sourceKey)) {
        this.applyHelperMilestoneControls(summary, helperLegacy)
        const sources = summary.helperControlSources ??= new Set<string>()
        sources.add(sourceKey)
      }
      if (isNativeGroupPostShare(campaign.actionId, campaign.extraSettings)
        && output.actionCode === 'fb_post_group' && inputDataId === detail?.id
        && output.operationState !== 'not_committed') {
        summary.deliveryCommitted ||= output.operationState === 'committed'
        summary.preventInputRetry ||= output.operationState === 'unknown'
        if (typeof row.message === 'string') summary.inputCompletionNote = row.message
      }
      if (created && isNativeGroupPostShare(campaign.actionId, campaign.extraSettings)
        && output.actionCode === 'fb_post_group' && output.statusCode === 'campaign_detail_skipped'
        && output.operationState === 'not_committed' && inputDataId === detail?.id
        && typeof row.message === 'string' && row.message.trim()) {
        summary.skippedInputNote = row.message
      }
      if (created) this.recordMilestoneSummary(summary, created.status, created.log, created.actionName)
    }
  }

  private async finalizeExplicitResultPolicies(
    account: AutoAccount, campaign: Campaign, inputDataId: number | null | undefined,
    summary: MilestoneSummary, options: TargetErrorPolicyOptions
  ): Promise<{ triggered: boolean; coversBadTarget: boolean }> {
    let triggered = false
    let coversBadTarget = false
    for (const receipt of summary.explicitErrorPolicies?.values() ?? []) {
      if (receipt.inputDataId !== (inputDataId ?? null)) continue
      if (!receipt.handling) {
        const policyOptions = { ...options, policy: receipt.policy, explicitOnly: true }
        const replacements = { message: receipt.message, thresholdReason: receipt.thresholdReason, runId: receipt.runId }
        receipt.handling = receipt.countsTowardBadTarget
          ? this.handleCampaignBadTarget(account, campaign, inputDataId,
            receipt.errorCode, receipt.actionCode, replacements, policyOptions)
          : this.applyRuntimeErrorPolicy(account, campaign, receipt.errorCode, receipt.actionCode,
            replacements, policyOptions)
      }
      const handled = await receipt.handling
      triggered ||= handled.triggered
      // A cause with neither a threshold nor a stop decision still leaves the
      // existing generic consecutive-target guard in charge.
      coversBadTarget ||= receipt.countsTowardBadTarget && (this.getPolicyThreshold(receipt.policy) != null || handled.triggered)
      if (handled.triggered && receipt.policy?.updateStatusCampaign === 'tạm dừng' && options.campaignDecision) {
        options.campaignDecision.paused = true
      }
    }
    return { triggered, coversBadTarget }
  }

  private async logNewsfeedMilestoneStep(
    campaign: Campaign, detail: CampaignInputData | null, accountId: number, step: RunStepV2
  ): Promise<void> {
    if (step.status !== 'success') return
    if (this.hasExplicitActionResult(step)) {
      await this.logExplicitActionResultStep(campaign, detail, accountId, step, this.createMilestoneSummary())
      return
    }
    const milestone = this.newsfeedMilestonePayload(campaign, detail, accountId, step)
    if (!milestone) return
    // stepKey (node + vòng lặp) trước: bước engine báo ngay không có startedAt, mà hai lần like cùng một bài ở hai vòng có output giống hệt.
    const key = [campaign.id, step.runId ?? 'run', step.nodeId || step.blockName,
      step.stepKey || step.startedAt || step.completedAt || JSON.stringify(step.output || {})].join(':')
    if (this.loggedNewsfeedMilestoneKeys.has(key)) return
    this.loggedNewsfeedMilestoneKeys.add(key)
    try {
      await this.writeCampaignDetail(milestone.action)
      await this.logCampaignProgress(campaign, milestone.progress)
      if (milestone.linkProgress) await this.logCampaignProgress(campaign, milestone.linkProgress)
    } catch (err) {
      this.loggedNewsfeedMilestoneKeys.delete(key)
      if (err instanceof ResultContractError) throw err
      console.error('Failed log newsfeed milestone:', err)
    }
  }

  private getZaloActionDetailFromStep(step: RunStepV2): ZaloActionDetailOutput | null {
    const output = (step.output || {}) as Record<string, unknown>
    const raw = output.detail || output.zaloDetail
    if (!raw || typeof raw !== 'object') return null
    return raw as ZaloActionDetailOutput
  }

  private formatZaloProgressLog(detail: Pick<ZaloActionDetailOutput, 'actionName' | 'log'>): string {
    const actionName = String(detail.actionName || '').trim()
    const log = String(detail.log || '').trim()
    if (!actionName) return log
    if (!log) return actionName
    const lowerLog = log.toLocaleLowerCase('vi-VN')
    const lowerAction = actionName.toLocaleLowerCase('vi-VN')
    return lowerLog.startsWith(lowerAction)
      ? log
      : `${actionName}: ${log}`
  }

  private async logHelperMilestoneProgress(
    campaign: Campaign, actionDetail: ZaloActionDetailOutput, created: CampaignDetail | null
  ): Promise<void> {
    if (!created) {
      if (actionDetail.log) await this.logCampaignProgress(campaign, `⚠️ ${this.formatZaloProgressLog(actionDetail)}`)
    } else if (created.log || actionDetail.log) {
      await this.logCampaignProgress(campaign, this.formatZaloProgressLog({
        ...actionDetail,
        actionName: created.actionName || actionDetail.actionName,
        log: created.log || actionDetail.log
      }))
    }
  }

  private async logZaloMilestoneContext(
    campaign: Campaign, detail: CampaignInputData | null, actionDetail: ZaloActionDetailOutput
  ): Promise<void> {
    if (actionDetail.actionCode !== ZALO_FIND_PHONE_ACTION_CODE || !detail) return
    const optOutContext = this.zaloMessageOptOutContexts.get(
      this.zaloMessageOptOutContextKey(campaign.id, detail.id)
    )
    await this.logZaloMessageOptOutWarnings(campaign, detail, optOutContext?.warnings || [])
    if (actionDetail.optOutBlocked && optOutContext?.blockedNote && !optOutContext.sendExclusionError) {
      await this.logZaloMessageOptOutBlocked(campaign, detail, optOutContext.blockedNote)
    }
  }

  private async pushZaloMilestoneToSms(
    campaign: Campaign, detail: CampaignInputData | null, created: CampaignDetail
  ): Promise<void> {
    try {
      if (campaign.extraSettings?.internalSmsEnabled === true) {
        await this.pushZaloDetailToInternalSmsIfNeeded(campaign, detail, created)
      } else {
        await this.pushZaloDetailToExternalSmsIfNeeded(campaign, detail, created)
      }
    } catch (err) {
      console.error('Failed to process SMS push for Zalo detail:', err)
      await this.logExternalPushWarning(campaign, 'Không thể xử lý kiêm gửi SMS', err)
    }
  }

  private async linkEmailResultTracking(
    campaign: Campaign, detail: CampaignInputData | null, accountId: number,
    step: RunStepV2, created: CampaignDetail, rawTrackingMessageId: unknown
  ): Promise<void> {
    const trackingMessageId = Number(rawTrackingMessageId)
    if (Number.isFinite(trackingMessageId) && trackingMessageId > 0) {
      await this.supabase.linkEmailMessageTrackingToDetail(trackingMessageId, created.id).catch(err => {
        const message = err instanceof Error ? err.message : String(err)
        console.warn('[EmailRuntime] failed to link campaign detail to tracking row:', err)
        return campaignRunEventRepo.createCampaignRunEvents([{
          campaignId: campaign.id,
          campaignActionId: campaign.actionId,
          campaignInputId: detail?.inputId ?? null,
          campaignInputDataId: detail?.id ?? null,
          accountId,
          runId: step.runId ?? null,
          runStepId: step.id ?? null,
          nodeId: step.nodeId ?? null,
          blockId: step.blockId ?? null,
          blockName: step.blockName ?? null,
          eventType: 'email_tracking_link_failed',
          eventName: 'email_tracking_link_failed',
          targetType: 'email',
          status: 'warning',
          isUserVisible: false,
          message: 'Email đã gửi nhưng không gắn được tracking với lịch sử hành động',
          debugData: {
            trackingMessageId,
            campaignDetailId: created.id,
            error: message
          }
        }]).catch(eventErr => {
          console.warn('[EmailRuntime] failed to log email tracking link warning:', eventErr)
        })
      })
    }
  }

  private async logEmailSendMilestones(
    campaign: Campaign,
    detail: CampaignInputData | null,
    accountId: number,
    steps: RunStepV2[],
    summary: MilestoneSummary = this.createMilestoneSummary()
  ): Promise<MilestoneSummary> {
    const loggedBlocks = new Set<string>()

    for (const step of steps) {
      const blockName = step.blockName || ''
      if (!blockName.startsWith('email_')) continue
      if (loggedBlocks.has(`${step.nodeId || ''}:${blockName}:${step.startedAt || ''}`)) continue
      loggedBlocks.add(`${step.nodeId || ''}:${blockName}:${step.startedAt || ''}`)

      const actionDetail = this.getZaloActionDetailFromStep(step)
      if (!actionDetail) continue

      // Lỗi phía người gửi (mạng, hạn mức ngày, sai đăng nhập): trả người nhận về hàng đợi và dừng lượt.
      this.applyHelperMilestoneControls(summary, actionDetail)

      if ((!managesActionResult(campaign.id) || !actionDetail.actionCode) && (actionDetail.createDetail === false || !actionDetail.status)) {
        await this.logHelperMilestoneProgress(campaign, actionDetail, null)
        continue
      }

      const created = await this.supabase.createCampaignDetail({
        inputDataId: detail?.id,
        campaignId: campaign.id,
        accountId,
        actionCode: actionDetail.actionCode ?? null,
        actionName: actionDetail.actionName || this.getAccountActionName(actionDetail.actionCode || ''),
        status: actionDetail.status || 'lỗi',
        errorCode: actionDetail.errorCode ?? null,
        log: actionDetail.log || undefined,
        data: actionDetail.data || {},
        shouldCountAction: actionDetail.countsTowardLimit === true,
        resultSourceKey: `${step.id ?? step.nodeId}:${step.startedAt ?? ''}`,
        resultGuards: this.getHelperResultGuards(actionDetail, true)
      })

      if (!created) {
        await this.logHelperMilestoneProgress(campaign, actionDetail, null)
        continue
      }
      await this.linkEmailResultTracking(campaign, detail, accountId, step, created, step.output?.emailTrackingMessageId)

      if (actionDetail.countsTowardBadTarget !== false) {
        this.recordMilestoneSummary(
          summary,
          created.status,
          created.log || actionDetail.log,
          created.actionName || actionDetail.actionName,
          this.getCampaignDetailRootReason(created) || this.getCampaignDetailRootReason(actionDetail as Partial<CampaignDetail>)
        )
      } else if (created.status === 'thành công') {
        summary.hasSuccess = true
      }

      await this.logHelperMilestoneProgress(campaign, actionDetail, created)
    }

    return summary
  }

  private async logZaloMessagePhoneMilestones(
    campaign: Campaign,
    detail: CampaignInputData | null,
    accountId: number,
    steps: RunStepV2[],
    summary: MilestoneSummary = this.createMilestoneSummary()
  ): Promise<MilestoneSummary> {
    const loggedBlocks = new Set<string>()
    const smsPushDetails: CampaignDetail[] = []

    for (const step of steps) {
      const blockName = step.blockName || ''
      if (!blockName.startsWith('zalo_')) continue
      if (loggedBlocks.has(`${step.nodeId || ''}:${blockName}:${step.startedAt || ''}`)) continue
      loggedBlocks.add(`${step.nodeId || ''}:${blockName}:${step.startedAt || ''}`)

      const actionDetail = this.getZaloActionDetailFromStep(step)
      if (!actionDetail) continue

      this.applyHelperMilestoneControls(summary, actionDetail)

      if ((!managesActionResult(campaign.id) || !actionDetail.actionCode) && (actionDetail.createDetail === false || !actionDetail.status)) {
        await this.logHelperMilestoneProgress(campaign, actionDetail, null)
        continue
      }

      const created = await this.supabase.createCampaignDetail({
        inputDataId: detail?.id,
        campaignId: campaign.id,
        accountId,
        actionCode: actionDetail.actionCode ?? null,
        actionName: actionDetail.actionName || this.getAccountActionName(actionDetail.actionCode || ''),
        status: actionDetail.status || 'lỗi',
        errorCode: actionDetail.errorCode ?? null,
        log: actionDetail.log || undefined,
        data: actionDetail.data || {},
        shouldCountAction: actionDetail.countsTowardLimit === true,
        resultSourceKey: `${step.id ?? step.nodeId}:${step.startedAt ?? ''}`,
        resultGuards: this.getHelperResultGuards(actionDetail, false)
      })
      if (!created) {
        await this.logHelperMilestoneProgress(campaign, actionDetail, null)
        continue
      }
      smsPushDetails.push(created)

      if (actionDetail.countsTowardBadTarget !== false) {
        this.recordMilestoneSummary(
          summary,
          created.status,
          created.log || actionDetail.log,
          created.actionName || actionDetail.actionName,
          this.getCampaignDetailRootReason(created) || this.getCampaignDetailRootReason(actionDetail as Partial<CampaignDetail>)
        )
      }

      await this.logHelperMilestoneProgress(campaign, actionDetail, created)
      await this.logZaloMilestoneContext(campaign, detail, actionDetail)
    }

    for (const created of smsPushDetails) {
      await this.pushZaloMilestoneToSms(campaign, detail, created)
    }

    return summary
  }

  private async logFacebookFriendMilestone(
    campaign: Campaign,
    detail: CampaignInputData | null,
    accountId: number,
    step: RunStepV2,
    summary: MilestoneSummary
  ): Promise<void> {
    const out = step.output || {}
    if (out.outcome === 'cancelled') return
    const name = this.getInputDataDisplayName(campaign, detail, '')
    const ok = step.status === 'success' && out.ok === true
    // A cached pre-v359 block cannot distinguish friendship from a hidden button.
    const outcome = ok ? String(out.outcome || (out.alreadyFriend === true
      ? 'legacy_skipped' : out.clicked === true ? 'request_sent' : 'failed')) : 'failed'
    const normalResults: Record<string, { status: string; log: string; count: boolean }> = {
      already_requested: { status: 'đã gửi lời mời', log: `Đã gửi lời mời kết bạn trước đó đến ${name}`, count: false },
      already_friend: { status: 'đã là bạn bè', log: `Đã là bạn bè với ${name}`, count: false },
      legacy_skipped: { status: 'bỏ qua', log: `Bỏ qua kết bạn với ${name} (chưa xác định được trạng thái kết bạn)`, count: false },
      accepted: { status: 'thành công', log: `Đã xác nhận kết bạn với ${name}`, count: true },
      request_sent: { status: 'thành công', log: `Đã gửi lời mời kết bạn đến ${name}`, count: true }
    }
    const normal = normalResults[outcome]
    if (normal) {
      await this.writeCampaignDetail({
        inputDataId: detail?.id, campaignId: campaign.id, accountId,
        actionCode: 'fb_add_friend', actionName: 'Kết bạn', status: normal.status,
        log: normal.log, shouldCountAction: normal.count, data: { friendOutcome: outcome }
      })
      this.recordMilestoneSummary(summary, normal.status, normal.log, 'Kết bạn')
      if (normal.count) {
        summary.deliveryCommitted = true
        summary.inputCompletionNote = `${normal.log}; không tự chạy lại data để tránh thực hiện trùng.`
      }
      await this.logCampaignProgress(campaign, `${normal.count ? '🤝' : 'ℹ️'} ${normal.log}`)
      return
    }

    await this.runCampaignErrorPolicy(campaign.id, async () => {
      const message = String(out.error || step.error || 'Không thực hiện được thao tác kết bạn')
      const requestedCode = out.outcome === 'unavailable' && out.errorCode === 'err_fb_add_friend_unavailable'
        ? 'err_fb_add_friend_unavailable'
        : this.normalizeRuntimeError(campaign, [step], message).errorCode
      const policy = await this.supabase.getErrorPolicy(requestedCode)
        || (requestedCode !== 'err_undefined' ? await this.supabase.getErrorPolicy('err_undefined') : null)
      const errorCode = policy?.errorCode || requestedCode
      const status = policy?.detailStatus || (step.status === 'error' ? 'lỗi' : 'thất bại')
      const log = this.renderPolicyMessage(policy?.notiRunningProcess || policy?.notiCampaign, {
        actionName: 'Kết bạn', action: 'Kết bạn', actionCode: 'fb_add_friend',
        message: errorCode === 'err_undefined' ? undefined : message
      }) || policy?.errorName || `Không thực hiện được thao tác kết bạn với ${name}`
      await this.writeCampaignDetail({
        inputDataId: detail?.id, campaignId: campaign.id, accountId,
        actionCode: 'fb_add_friend', actionName: 'Kết bạn', status, errorCode, log,
        shouldCountAction: policy?.countsTowardLimit ?? true,
        data: { friendOutcome: out.outcome || 'failed', error: message }
      })
      // Keep the policy snapshot through target finalization. Do not fold this
      // failure into the generic err_undefined milestone path or reset counters.
      const failures = summary.facebookFriendFailures ||= []
      failures.push({ errorCode, message, policy })
      await this.logCampaignProgress(campaign, `❌ ${log}`)
    })
  }

  /**
   * Per-milestone logging cho engine v2.
   * Scan steps theo block_name (cố định) để biết bước nào succeeded:
   *   - fb_click_post_button → "Đăng bài"
   *   - fb_comment_at_position/fb_comment_current_post → "Comment"
   *   - fb_send_message/fb_send_page_inbox_message → "Nhắn tin"
   *   - fb_add_friend → "Kết bạn"
   * Mỗi milestone ghi 1 row vào auto_campaign_details với status:
   *   - 'thành công' = action OK
   *   - 'thất bại'   = nghiệp vụ FB từ chối (output.ok=false không exception)
   *   - 'lỗi'        = exception/crash code (step.status='error')
   */
  private async logMilestonesV2(
    campaign: Campaign,
    detail: CampaignInputData | null,
    accountId: number,
    steps: RunStepV2[],
    overallSuccess: boolean,
    screenshotProgressLogs: BlockScreenshotProgressLog[] = [],
    consumedGroupPostInputDataIds?: Set<number>,
    legacyPass?: { step: RunStepV2; summary: MilestoneSummary }
  ): Promise<MilestoneSummary> {
    void overallSuccess
    const summary = legacyPass?.summary ?? this.createMilestoneSummary()
    const emits = (step: RunStepV2 | undefined): boolean => !!step && (!legacyPass || legacyPass.step === step)
    const createCampaignDetail = async (action: import('../../shared/types').CreateCampaignDetailInput) => {
      const created = await this.writeCampaignDetail(action)
      if (!created) return null
      this.recordMilestoneSummary(
        summary,
        created.status,
        created.log || action.log,
        created.actionName || action.actionName,
        this.getCampaignDetailRootReason(created) || this.getCampaignDetailRootReason(action)
      )
      return created
    }
    const inputDataName = this.getInputDataDisplayName(campaign, detail, '')
    const pendingScreenshotLogs = screenshotProgressLogs
    const matchesScreenshotStep = (log: BlockScreenshotProgressLog, step: RunStepV2): boolean => {
      if (log.runStepId != null && step.id != null) return Number(log.runStepId) === Number(step.id)
      const nodeMatches = !!log.nodeId && !!step.nodeId && log.nodeId === step.nodeId
      const blockNameMatches = !!log.blockName && !!step.blockName && log.blockName === step.blockName
      const blockIdMatches = log.blockId != null && step.blockId != null && Number(log.blockId) === Number(step.blockId)
      return nodeMatches && (blockNameMatches || blockIdMatches)
    }
    const flushScreenshotLog = async (log: BlockScreenshotProgressLog) => {
      await this.logCampaignProgress(campaign, log.storedMessage, {
        realtimeMessage: log.realtimeMessage,
        realtimeAction: log.action
      })
    }
    const flushScreenshotLogsForStep = async (step?: RunStepV2 | null) => {
      if (!step) return
      for (let index = 0; index < pendingScreenshotLogs.length;) {
        const log = pendingScreenshotLogs[index]
        if (!matchesScreenshotStep(log, step)) {
          index += 1
          continue
        }
        pendingScreenshotLogs.splice(index, 1)
        await flushScreenshotLog(log)
      }
    }
    const flushRemainingScreenshotLogs = async () => {
      while (pendingScreenshotLogs.length > 0) {
        const log = pendingScreenshotLogs.shift()
        if (log) await flushScreenshotLog(log)
      }
    }

    if (!legacyPass && steps.some(step => this.hasExplicitActionResult(step))) {
      // Keep result order, but retain all steps as read-only context for the
      // legacy adapters (post verification/link/pending checks and ordinals).
      for (const step of steps) {
        if (this.hasExplicitActionResult(step)) {
          await this.logExplicitActionResultStep(campaign, detail, accountId, step, summary, steps, consumedGroupPostInputDataIds)
        } else if (campaign.actionId === NEWSFEED_INTERACTION_ACTION_ID) {
          await this.logNewsfeedMilestoneStep(campaign, detail, accountId, step)
          if (this.newsfeedMilestonePayload(campaign, detail, accountId, step)) {
            this.recordMilestoneSummary(summary, 'thành công', 'Tương tác newsfeed thành công')
          }
        } else {
          await this.logMilestonesV2(campaign, detail, accountId, steps, overallSuccess, [],
            consumedGroupPostInputDataIds, { step, summary })
        }
        await flushScreenshotLogsForStep(step)
      }
      await flushRemainingScreenshotLogs()
      return summary
    }

    if (this.isZaloBrowserlessCampaign(campaign)) {
      await flushRemainingScreenshotLogs()
      return this.logZaloMessagePhoneMilestones(campaign, detail, accountId, steps.filter(emits), summary)
    }

    if (campaign.actionId === EMAIL_SEND_ACTION_ID) {
      await flushRemainingScreenshotLogs()
      return this.logEmailSendMilestones(campaign, detail, accountId, steps.filter(emits), summary)
    }

    // Tìm kiếm data — 1 milestone tổng kết, dữ liệu chi tiết nằm trong JSONB data.
    if (campaign.actionId === FIND_DATA_GROUP_ACTION_ID || campaign.actionId === FIND_DATA_SEARCH_ACTION_ID) {
      const isFindDataSearch = campaign.actionId === FIND_DATA_SEARCH_ACTION_ID
      const summaryStep = steps.find(s => s.blockName === (isFindDataSearch ? 'fb_find_search_data_summary' : 'fb_find_group_data_summary'))
      const errorStep = steps.find(s => s.status === 'error')
      if (legacyPass && !emits(summaryStep || errorStep)) return summary
      const out = ((summaryStep?.output as any) || {}) as {
        phones?: unknown[]
        linkGroupZalos?: unknown[]
        uids?: unknown[]
        postLinks?: unknown[]
        groupMembers?: unknown[]
        facebookGroups?: unknown[]
        uidProfiles?: unknown[]
        phoneProfiles?: unknown[]
        valueKeywords?: unknown
        groupSearchKeywords?: unknown
        sources?: unknown
        seenPostKeys?: unknown
        sourceCounts?: unknown
        message?: string
        groupUrl?: string
        searchKeyword?: string
        total?: number
        error?: string
      }
      const rawPhones = Array.isArray(out.phones) ? out.phones.map(String) : []
      const rawLinkGroupZalos = Array.isArray(out.linkGroupZalos) ? out.linkGroupZalos.map(String) : []
      const rawUids = Array.isArray(out.uids) ? out.uids.map(String) : []
      const rawPostLinks = Array.isArray(out.postLinks)
        ? out.postLinks.map(link => this.cleanPostLinkForStorage(String(link))).filter(Boolean)
        : []
      const rawGroupMembers = this.normalizeFoundGroupMembers(out.groupMembers)
      const rawFacebookGroups = this.normalizeFoundFacebookGroups(out.facebookGroups)
      const rawUidProfiles = this.normalizeFoundUidProfiles(out.uidProfiles)
      const rawPhoneProfiles = this.normalizeFoundPhoneProfiles(out.phoneProfiles)
      const sourceCounts = this.normalizeFindDataSourceCounts(out.sourceCounts)
      const targetName = isFindDataSearch
        ? (String(out.searchKeyword || '').trim() || inputDataName || detail?.uid || 'từ khóa search')
        : (inputDataName || out.groupUrl || 'group')
      const isSuccess = summaryStep?.status === 'success'
      const previousInputValues = isSuccess
        ? await this.getPreviouslyFoundValuesForInputData(campaign.id, detail?.id)
        : this.createEmptyFindDataPreviousValues()
      const isFollowUpInputRun = previousInputValues.detailCount > 0
      const scanGroupMembers = this.filterNewGroupMembers(rawGroupMembers, new Set<string>())
      const scanGroupMemberUidKeys = this.getGroupMemberUidKeys(scanGroupMembers)
      const scanUids = this.filterNewUidValues(rawUids, new Set<string>())
        .filter(uid => !scanGroupMemberUidKeys.has(this.normalizeUidForCompare(uid)))
      const scanPhones = this.filterNewExternalValues(rawPhones, new Set<string>())
      const scanLinkGroupZalos = this.filterNewExternalValues(rawLinkGroupZalos, new Set<string>())
      const scanPostLinks = this.filterNewPostLinkValues(rawPostLinks, new Set<string>())
      const scanFacebookGroups = this.filterNewFacebookGroups(rawFacebookGroups, new Set<string>())
      const groupMembers = this.filterNewGroupMembers(rawGroupMembers, previousInputValues.uids)
      const groupMemberUidKeys = this.getGroupMemberUidKeys(groupMembers)
      const uids = this.filterNewUidValues(rawUids, previousInputValues.uids)
        .filter(uid => !groupMemberUidKeys.has(this.normalizeUidForCompare(uid)))
      const phones = this.filterNewExternalValues(rawPhones, previousInputValues.phones)
      const linkGroupZalos = this.filterNewExternalValues(rawLinkGroupZalos, previousInputValues.linkGroupZalos)
      const postLinks = this.filterNewPostLinkValues(rawPostLinks, previousInputValues.postLinks)
      const facebookGroups = this.filterNewFacebookGroups(rawFacebookGroups, previousInputValues.facebookGroups)
      const uidProfiles = this.filterUidProfilesByUids(rawUidProfiles, uids)
      const phoneProfiles = this.filterPhoneProfilesByPhones(rawPhoneProfiles, phones)
      const valueKeywords = this.normalizeFoundValueKeywords(out.valueKeywords, {
        phones,
        uids,
        linkGroupZalos,
        postLinks
      })
      const groupSearchKeywords = Array.isArray(out.groupSearchKeywords)
        ? Array.from(new Set(out.groupSearchKeywords.map(k => String(k || '').trim()).filter(Boolean)))
        : []
      const groupMemberNameByUid = new Map<string, string>()
      for (const member of groupMembers) {
        const key = this.normalizeUidForCompare(member.uid)
        if (key && member.name && !groupMemberNameByUid.has(key)) groupMemberNameByUid.set(key, member.name)
      }
      for (const profile of uidProfiles) {
        const key = this.normalizeUidForCompare(profile.uid)
        if (key && profile.name && !groupMemberNameByUid.has(key)) groupMemberNameByUid.set(key, profile.name)
      }
      const rawCounts = {
        phones: scanPhones.length,
        linkGroupZalos: scanLinkGroupZalos.length,
        uids: scanUids.length,
        postLinks: scanPostLinks.length,
        groupMembers: scanGroupMembers.length,
        facebookGroups: scanFacebookGroups.length,
        total: scanPhones.length + scanLinkGroupZalos.length + scanUids.length + scanPostLinks.length + scanGroupMembers.length + scanFacebookGroups.length
      }
      const filteredCounts = {
        phones: phones.length,
        linkGroupZalos: linkGroupZalos.length,
        uids: uids.length,
        postLinks: postLinks.length,
        groupMembers: groupMembers.length,
        facebookGroups: facebookGroups.length,
        total: phones.length + linkGroupZalos.length + uids.length + postLinks.length + groupMembers.length + facebookGroups.length
      }
      const duplicateCounts = {
        phones: Math.max(0, rawCounts.phones - filteredCounts.phones),
        linkGroupZalos: Math.max(0, rawCounts.linkGroupZalos - filteredCounts.linkGroupZalos),
        uids: Math.max(0, rawCounts.uids - filteredCounts.uids),
        postLinks: Math.max(0, rawCounts.postLinks - filteredCounts.postLinks),
        groupMembers: Math.max(0, rawCounts.groupMembers - filteredCounts.groupMembers),
        facebookGroups: Math.max(0, rawCounts.facebookGroups - filteredCounts.facebookGroups),
        total: Math.max(0, rawCounts.total - filteredCounts.total)
      }
      const findUidTargetCampaignIds = Array.isArray(campaign.extraSettings?.findUidTargetCampaignIds)
        ? campaign.extraSettings.findUidTargetCampaignIds
        : []
      const findPostLinkTargetCampaignIds = Array.isArray(campaign.extraSettings?.findPostLinkTargetCampaignIds)
        ? campaign.extraSettings.findPostLinkTargetCampaignIds
        : []
      const findFacebookGroupPostTargetCampaignIds = Array.isArray(campaign.extraSettings?.findFacebookGroupPostTargetCampaignIds)
        ? campaign.extraSettings.findFacebookGroupPostTargetCampaignIds
        : []
      const findFacebookGroupCommentTargetCampaignIds = Array.isArray(campaign.extraSettings?.findFacebookGroupCommentTargetCampaignIds)
        ? campaign.extraSettings.findFacebookGroupCommentTargetCampaignIds
        : []
      const findFacebookGroupJoinTargetCampaignIds = Array.isArray(campaign.extraSettings?.findFacebookGroupJoinTargetCampaignIds)
        ? campaign.extraSettings.findFacebookGroupJoinTargetCampaignIds
        : []
      const findPhoneSmsTargetCampaignIds = Array.isArray(campaign.extraSettings?.findPhoneSmsTargetCampaignIds)
        ? campaign.extraSettings.findPhoneSmsTargetCampaignIds
        : []
      const findPhoneZaloWebTargetCampaignIds = Array.isArray(campaign.extraSettings?.findPhoneZaloWebTargetCampaignIds)
        ? campaign.extraSettings.findPhoneZaloWebTargetCampaignIds
        : []
      const findPhoneZaloMessagePhoneTargetCampaignIds = Array.isArray(campaign.extraSettings?.findPhoneZaloMessagePhoneTargetCampaignIds)
        ? campaign.extraSettings.findPhoneZaloMessagePhoneTargetCampaignIds
        : []
      const findZaloGroupLinkWebTargetCampaignIds = Array.isArray(campaign.extraSettings?.findZaloGroupLinkWebTargetCampaignIds)
        ? campaign.extraSettings.findZaloGroupLinkWebTargetCampaignIds
        : []
      const findZaloGroupLinkJoinTargetCampaignIds = Array.isArray(campaign.extraSettings?.findZaloGroupLinkJoinTargetCampaignIds)
        ? campaign.extraSettings.findZaloGroupLinkJoinTargetCampaignIds
        : []
      const findPhoneAkaBizDesktopTargetCampaignIds = Array.isArray(campaign.extraSettings?.findPhoneAkaBizDesktopTargetCampaignIds)
        ? campaign.extraSettings.findPhoneAkaBizDesktopTargetCampaignIds
        : []
      const findZaloGroupLinkAkaBizDesktopTargetCampaignIds = Array.isArray(campaign.extraSettings?.findZaloGroupLinkAkaBizDesktopTargetCampaignIds)
        ? campaign.extraSettings.findZaloGroupLinkAkaBizDesktopTargetCampaignIds
        : []
      const findDataLog = this.formatFindDataLogMessage(
        targetName,
        {
          phones: phones.length,
          linkGroupZalos: linkGroupZalos.length,
          uids: uids.length,
          postLinks: postLinks.length,
          groupMembers: groupMembers.length,
          facebookGroups: facebookGroups.length
        },
        sourceCounts,
        campaign.extraSettings || {},
        { isFollowUpInputRun, isSearch: isFindDataSearch }
      )
      // Bật "Lấy thông tin quản trị viên của group": thêm một dòng tổng hợp cho các group mới của lượt này.
      const groupAdminsLine = formatFacebookGroupAdminsLine(facebookGroups)
      const successLog = groupAdminsLine ? `${findDataLog}\n${groupAdminsLine}` : findDataLog
      const errMsg = out.error || summaryStep?.error || errorStep?.error || 'Lỗi không xác định'
      const previousCampaignValues = isSuccess
        ? await this.getPreviouslyFoundValues(campaign.id)
        : this.createEmptyFindDataPreviousValues()

      let recordedFindDataDetailId: number | null = null
      try {
        const recordedFindDataDetail = await createCampaignDetail({
          inputDataId: detail?.id,
          campaignId: campaign.id,
          accountId,
          actionName: 'Tìm data',
          status: isSuccess ? 'thành công' : 'lỗi',
          log: isSuccess
            ? successLog
            : `Lỗi tìm data ${isFindDataSearch ? 'bằng search' : 'trong group'} ${targetName}: ${errMsg}`,
          data: {
            groupUrl: isFindDataSearch ? targetName : (out.groupUrl || detail?.uid),
            searchKeyword: isFindDataSearch ? targetName : undefined,
            phones,
            linkGroupZalos,
            uids,
            postLinks,
            groupMembers,
            facebookGroups,
            uidProfiles,
            phoneProfiles,
            ...(valueKeywords ? { valueKeywords } : {}),
            ...(groupSearchKeywords.length > 0 ? { groupSearchKeywords } : {}),
            counts: filteredCounts,
            rawCounts,
            duplicateCounts,
            isFollowUpInputRun,
            sourceCounts,
            findUidTargetCampaignIds,
            findPostLinkTargetCampaignIds,
            findFacebookGroupPostTargetCampaignIds,
            findFacebookGroupCommentTargetCampaignIds,
            findFacebookGroupJoinTargetCampaignIds,
            findPhoneSmsTargetCampaignIds,
            findPhoneZaloWebTargetCampaignIds,
            findPhoneZaloMessagePhoneTargetCampaignIds,
            findZaloGroupLinkWebTargetCampaignIds,
            findZaloGroupLinkJoinTargetCampaignIds,
            findPhoneAkaBizDesktopTargetCampaignIds,
            findZaloGroupLinkAkaBizDesktopTargetCampaignIds,
            findDataTargetDataGroups: campaign.extraSettings?.findDataTargetDataGroups || {},
            error: isSuccess ? undefined : errMsg,
            errorBlock: errorStep?.blockName
          }
        })
        const recordedId = Number(recordedFindDataDetail?.id)
        recordedFindDataDetailId = Number.isSafeInteger(recordedId) && recordedId > 0 ? recordedId : null
        if (isSuccess) await this.logCampaignProgress(campaign, `✅ ${successLog}`)
        else await this.logCampaignProgress(campaign, `❌ Lỗi tìm data ${isFindDataSearch ? 'bằng search' : 'trong group'} "${targetName}": ${errMsg}`)
        await flushScreenshotLogsForStep(summaryStep || errorStep)
      } catch (err) {
        // Engine dừng giữa lúc báo (mất quyền chạy, DB từ chối): dừng bộ dựng, không đẩy data; data này chạy lại ở lượt sau.
        if (err instanceof ResultContractError || err instanceof FacebookEngineReportStop) throw err
        console.error('Failed log find data:', err)
      }

      if (isSuccess) {
        const foundUidsForPush = [
          ...groupMembers.map(member => member.uid),
          ...uids
        ]
        const newUidsForInternal = this.filterNewUidValues(foundUidsForPush, previousCampaignValues.uids)
        const newPostLinksForInternal = this.filterNewPostLinkValues(postLinks, previousCampaignValues.postLinks)
        const newPhonesForExternal = this.filterNewExternalValues(phones, previousCampaignValues.phones)
        const newZaloGroupLinksForExternal = this.filterNewExternalValues(linkGroupZalos, previousCampaignValues.linkGroupZalos)
        const newFacebookGroupsForInternal = this.filterNewFacebookGroups(facebookGroups, previousCampaignValues.facebookGroups)
        const newPhoneProfilesForExternal = this.filterPhoneProfilesByPhones(phoneProfiles, newPhonesForExternal)
        await this.logFindDataDuplicatePushSummary(campaign, {
          label: 'UID',
          foundCount: foundUidsForPush.length,
          pushedCount: newUidsForInternal.length,
          hasTarget: this.getFindDataConfiguredTargetCampaignIds(findUidTargetCampaignIds, campaign.id).length > 0
        })
        await this.logFindDataDuplicatePushSummary(campaign, {
          label: 'link bài post',
          foundCount: postLinks.length,
          pushedCount: newPostLinksForInternal.length,
          hasTarget: this.getFindDataConfiguredTargetCampaignIds(findPostLinkTargetCampaignIds, campaign.id).length > 0
        })
        await this.logFindDataDuplicatePushSummary(campaign, {
          label: 'link group Facebook',
          foundCount: facebookGroups.length,
          pushedCount: newFacebookGroupsForInternal.length,
          hasTarget: [
            ...this.getFindDataConfiguredTargetCampaignIds(findFacebookGroupPostTargetCampaignIds, campaign.id),
            ...this.getFindDataConfiguredTargetCampaignIds(findFacebookGroupCommentTargetCampaignIds, campaign.id),
            ...this.getFindDataConfiguredTargetCampaignIds(findFacebookGroupJoinTargetCampaignIds, campaign.id)
          ].length > 0
        })
        await this.logFindDataDuplicatePushSummary(campaign, {
          label: 'SĐT',
          foundCount: phones.length,
          pushedCount: newPhonesForExternal.length,
          hasTarget: [
            ...this.getFindDataConfiguredTargetCampaignIds(findPhoneSmsTargetCampaignIds, campaign.id),
            ...this.getFindDataConfiguredTargetCampaignIds(findPhoneZaloWebTargetCampaignIds, campaign.id),
            ...this.getFindDataConfiguredTargetCampaignIds(findPhoneZaloMessagePhoneTargetCampaignIds, campaign.id),
            ...this.getFindDataConfiguredTargetCampaignIds(findPhoneAkaBizDesktopTargetCampaignIds, campaign.id)
          ].length > 0
        })
        await this.logFindDataDuplicatePushSummary(campaign, {
          label: 'link group Zalo',
          foundCount: linkGroupZalos.length,
          pushedCount: newZaloGroupLinksForExternal.length,
          hasTarget: [
            ...this.getFindDataConfiguredTargetCampaignIds(findZaloGroupLinkWebTargetCampaignIds, campaign.id),
            ...this.getFindDataConfiguredTargetCampaignIds(findZaloGroupLinkJoinTargetCampaignIds, campaign.id),
            ...this.getFindDataConfiguredTargetCampaignIds(findZaloGroupLinkAkaBizDesktopTargetCampaignIds, campaign.id)
          ].length > 0
        })
        await this.recordFindDataSourcesAfterRun(campaign, accountId, detail, summaryStep, out, rawFacebookGroups)
        await this.pushFoundDataToDataGroups(campaign, accountId, detail, summaryStep, targetName, {
          phones: scanPhones,
          linkGroupZalos: scanLinkGroupZalos,
          uids: scanUids,
          postLinks: scanPostLinks,
          groupMembers: scanGroupMembers,
          facebookGroups: scanFacebookGroups,
          uidProfiles: rawUidProfiles,
          phoneProfiles: rawPhoneProfiles
        })
        // Chiến dịch đích nội bộ: DB đẩy (V608, lọc trùng theo data đang có ở đích); DB chưa có V608 thì đẩy kiểu cũ.
        const pushContext = { sourceDetailId: recordedFindDataDetailId, sourceInputDataId: Number(detail?.id) > 0 ? Number(detail?.id) : null }
        await this.pushFoundDataToLinkedCampaigns(campaign, 'facebook_uid',
          this.buildFindDataUidPushItems(newUidsForInternal, groupMemberNameByUid), pushContext,
          () => this.pushFoundUidsToTargetCampaigns(campaign, newUidsForInternal, groupMemberNameByUid))
        await this.pushFoundDataToLinkedCampaigns(campaign, 'post_link',
          this.buildFindDataPostLinkPushItems(newPostLinksForInternal), pushContext,
          () => this.pushFoundPostLinksToTargetCampaigns(campaign, newPostLinksForInternal))
        await this.pushFoundDataToLinkedCampaigns(campaign, 'facebook_group',
          this.buildFindDataFacebookGroupPushItems(newFacebookGroupsForInternal), pushContext,
          () => this.pushFoundFacebookGroupsToTargetCampaigns(campaign, newFacebookGroupsForInternal))
        await this.pushFoundPhonesToSmsCampaigns(campaign, newPhonesForExternal, newPhoneProfilesForExternal)
        await this.pushFoundPhonesToZaloWebCampaigns(campaign, newPhonesForExternal, newPhoneProfilesForExternal)
        await this.pushFoundDataToLinkedCampaigns(campaign, 'phone',
          this.buildFindDataPhonePushItems(newPhonesForExternal, newPhoneProfilesForExternal), pushContext,
          () => this.pushFoundPhonesToZaloMessagePhoneCampaigns(campaign, newPhonesForExternal, newPhoneProfilesForExternal))
        await this.pushFoundZaloGroupLinksToZaloWebCampaigns(campaign, newZaloGroupLinksForExternal)
        await this.pushFoundDataToLinkedCampaigns(campaign, 'zalo_group_link',
          this.buildFindDataZaloGroupLinkPushItems(newZaloGroupLinksForExternal), pushContext,
          () => this.pushFoundZaloGroupLinksToJoinCampaigns(campaign, newZaloGroupLinksForExternal))
        await this.pushFoundPhonesToAkaBizDesktopCampaigns(campaign, newPhonesForExternal, newPhoneProfilesForExternal)
        await this.pushFoundZaloGroupLinksToAkaBizDesktopCampaigns(campaign, newZaloGroupLinksForExternal)
      }
      await flushRemainingScreenshotLogs()
      return summary
    }

    if (campaign.actionId === NEWSFEED_INTERACTION_ACTION_ID) {
      for (const s of steps.filter(emits)) await this.logNewsfeedMilestoneStep(campaign, detail, accountId, s)
      const hasNewsfeedSuccess = steps.filter(emits).some(s => {
        const out = (s.output as any) || {}
        return (
          (s.blockName === 'fb_newsfeed_like_post' && out.liked === true) ||
          (s.blockName === 'fb_newsfeed_comment_submit' && out.commented === true)
        )
      })
      if (hasNewsfeedSuccess) this.recordMilestoneSummary(summary, 'thành công', 'Tương tác newsfeed thành công')
      await flushRemainingScreenshotLogs()
      return summary
    }

    if (campaign.actionId === FACEBOOK_JOIN_GROUP_ACTION_ID) {
      const joinGroupSteps = steps.filter(s =>
        s.blockName === 'fb_join_group' &&
        (s.status === 'success' || s.status === 'error')
      )
      for (const s of joinGroupSteps) {
        if (!emits(s)) continue
        try {
          const out = (s.output as any) || {}
          const outcome = String(out.joinOutcome || '').trim()
          const targetUrl = String(out.targetUrl || detail?.uid || '').trim()
          const targetUid = String(out.targetUid || detail?.uid || '').trim()
          const groupName = String(out.targetName || inputDataName || targetUid || targetUrl || 'group').trim()
          const errMsg = String(out.error || out.message || s.error || 'Lỗi không xác định').trim()
          const isError = s.status === 'error'
          const isFailure = !isError && out.ok === false
          const isSuccess = !isError && !isFailure
          const status: CampaignDetailStatus = isError ? 'lỗi' : isFailure ? 'thất bại' : outcome === 'already_joined' ? 'đã tham gia' : 'thành công'
          const errorCode = status === 'lỗi' ? this.normalizeRuntimeError(campaign, [s], errMsg).errorCode : undefined
          const shouldCountAction = outcome !== 'already_joined'
          const log = (() => {
            if (status === 'lỗi') return `Lỗi tham gia group ${groupName}: ${errMsg}`
            if (status === 'thất bại') return `Tham gia group thất bại ${groupName}: ${errMsg}`
            if (outcome === 'requested') return `Đã gửi yêu cầu tham gia group ${groupName}`
            if (outcome === 'already_joined') return `Bỏ qua group ${groupName} (đã tham gia từ trước)`
            return `Đã tham gia group ${groupName}`
          })()

          await createCampaignDetail({
            inputDataId: detail?.id,
            campaignId: campaign.id,
            accountId,
            actionCode: 'fb_join_group',
            actionName: 'Tham gia group',
            status,
            errorCode,
            log,
            shouldCountAction,
            data: {
              joinOutcome: outcome || undefined,
              statusCode: out.statusCode,
              targetUrl,
              targetUid,
              targetName: groupName,
              questionStats: out.questionStats,
              error: isSuccess ? undefined : errMsg
            }
          })

          if (isSuccess) {
            if (outcome === 'already_joined') {
              await this.logCampaignProgress(campaign, `ℹ️ Bỏ qua group "${groupName}" vì đã tham gia từ trước`)
            } else if (outcome === 'requested') {
              await this.logCampaignProgress(campaign, `✅ Đã gửi yêu cầu tham gia group "${groupName}"`)
            } else {
              await this.logCampaignProgress(campaign, `✅ Đã tham gia group "${groupName}"`)
            }
          } else if (status === 'lỗi') {
            await this.logCampaignProgress(campaign, `❌ Lỗi tham gia group "${groupName}": ${errMsg}`)
          } else {
            await this.logCampaignProgress(campaign, `❌ Tham gia group thất bại "${groupName}": ${errMsg}`)
          }
          await flushScreenshotLogsForStep(s)
        } catch (err) { if (err instanceof ResultContractError) throw err; console.error('Failed log Facebook join group:', err) }
      }
      await flushRemainingScreenshotLogs()
      return summary
    }

    // Đăng bài fanpage — API block trả ok=false cho lỗi Graph; UI workflow mới dùng các block nhỏ.
    const pagePostSteps = campaign.actionId === PAGE_POST_ACTION_ID
      ? steps.filter(s => (
          s.blockName === 'fb_page_post_api' ||
          s.blockName === 'fb_post_current_identity_ui'
        ) && (s.status === 'success' || s.status === 'error'))
      : []
    const switchToPageStep = campaign.actionId === PAGE_POST_ACTION_ID
      ? steps.find(s => s.nodeId === 'switch_to_page' && s.blockName === 'fb_switch_identity_by_name')
      : undefined
    const restoreStep = campaign.actionId === PAGE_POST_ACTION_ID
      ? [...steps].reverse().find(s => s.nodeId === 'restore_original_identity' && s.blockName === 'fb_switch_identity_by_name')
      : undefined
    for (const s of pagePostSteps) {
      if (!emits(s)) continue
      try {
        const out = (s.output as any) || {}
        const graphError = (out.graphError && typeof out.graphError === 'object') ? out.graphError : {}
        const mode = String(out.mode || (s.blockName === 'fb_page_post_api' ? 'api' : 'ui')).trim()
        const isUiMode = mode === 'ui' || s.blockName === 'fb_post_current_identity_ui'
        const pageUid = String(out.pageUid || detail?.uid || '').trim()
        const pageName = String(out.pageName || inputDataName || pageUid || 'fanpage').trim()
        const postId = String(out.postId || '').trim()
        const postUrl = String(out.postUrl || '').trim()
        const imageCount = Number(out.imageCount || 0)
        const restoreOut = (restoreStep?.output as any) || {}
        const restoreOk = out.restoreOk === true || restoreOut.ok === true
        const failureMessage = String(
          out.error ||
          out.message ||
          graphError.message ||
          s.error ||
          'Lỗi không xác định'
        ).trim()
        const status: 'thành công' | 'thất bại' | 'lỗi' =
          s.status === 'error' ? 'lỗi'
          : (out.ok === true || out.posted === true) ? 'thành công'
          : 'thất bại'

        await createCampaignDetail({
          inputDataId: detail?.id,
          campaignId: campaign.id,
          accountId,
          actionCode: 'fb_post_page',
          actionName: 'Đăng bài fanpage',
          status,
          log: status === 'thành công'
            ? `Đăng bài fanpage thành công vào ${pageName}${postId ? ` (${postId})` : ''}`
            : status === 'thất bại' && !isUiMode
              ? `Facebook API từ chối đăng fanpage ${pageName}: ${failureMessage}`
              : status === 'thất bại'
                ? `Đăng fanpage trên giao diện thất bại ${pageName}: ${failureMessage}`
              : `Lỗi đăng fanpage ${pageName}: ${failureMessage}`,
          postUrl: postUrl || undefined,
          data: {
            mode,
            pageUid,
            pageName,
            postId: postId || undefined,
            postUrl: postUrl || undefined,
            imageCount,
            restoreOk,
            graphResponse: out.graphResponse,
            graphError: Object.keys(graphError).length > 0 ? graphError : undefined,
            error: status === 'thành công' ? undefined : failureMessage
          }
        })

        if (status === 'thành công') {
          await this.logCampaignProgress(campaign, `📝 Đăng bài fanpage thành công vào "${pageName}"`)
          if (postUrl) await this.logCampaignProgress(campaign, `🔗 Link bài post: ${postUrl}`)
        } else if (status === 'thất bại' && !isUiMode) {
          await this.logCampaignProgress(campaign, `❌ Facebook API từ chối đăng fanpage "${pageName}": ${failureMessage}`)
        } else if (status === 'thất bại') {
          await this.logCampaignProgress(campaign, `❌ Đăng fanpage trên giao diện thất bại "${pageName}": ${failureMessage}`)
        } else {
          await this.logCampaignProgress(campaign, `❌ Lỗi đăng fanpage "${pageName}": ${failureMessage}`)
        }
        await flushScreenshotLogsForStep(s)
      } catch (err) { if (err instanceof ResultContractError) throw err; console.error('Failed log page post:', err) }
    }

    if (campaign.actionId === PAGE_POST_ACTION_ID && pagePostSteps.length === 0 && switchToPageStep && emits(switchToPageStep)) {
      try {
        const out = (switchToPageStep.output as any) || {}
        if (switchToPageStep.status === 'error' || out.ok !== true) {
          const pageUid = String(detail?.uid || '').trim()
          const pageName = String(inputDataName || pageUid || 'fanpage').trim()
          const restoreOut = (restoreStep?.output as any) || {}
          const restoreOk = restoreOut.ok === true
          const failureMessage = String(
            out.message ||
            out.error ||
            switchToPageStep.error ||
            'Không chuyển được sang fanpage'
          ).trim()
          const status: 'thành công' | 'thất bại' | 'lỗi' = switchToPageStep.status === 'error' ? 'lỗi' : 'thất bại'
          await createCampaignDetail({
            inputDataId: detail?.id,
            campaignId: campaign.id,
            accountId,
            actionCode: 'fb_post_page',
            actionName: 'Đăng bài fanpage',
            status,
            log: status === 'lỗi'
              ? `Lỗi chuyển sang fanpage ${pageName}: ${failureMessage}`
              : `Không chuyển được sang fanpage ${pageName}: ${failureMessage}`,
            data: {
              mode: 'ui',
              pageUid,
              pageName,
              restoreOk,
              error: failureMessage
            }
          })
          await this.logCampaignProgress(campaign, `❌ Không chuyển được sang fanpage "${pageName}": ${failureMessage}`)
          await flushScreenshotLogsForStep(switchToPageStep)
        }
      } catch (err) { if (err instanceof ResultContractError) throw err; console.error('Failed log page switch:', err) }
    }

    // Đăng bài group — xác nhận submit bằng việc form đóng, rồi lưu link bài vừa đăng nếu lấy được.
    const groupPostVerifySteps = campaign.actionId === 'facebook_group_post'
      ? steps.filter(s => s.blockName === 'fb_verify_group_post_form_closed' && (s.status === 'success' || s.status === 'error'))
      : []
    for (const s of groupPostVerifySteps) {
      if (!emits(s)) continue
      try {
        const milestone = this.groupPostMilestonePayload(campaign, detail, accountId, s, steps)
        await createCampaignDetail(milestone.action)
        await milestone.finish(createCampaignDetail, consumedGroupPostInputDataIds)
        await flushScreenshotLogsForStep(s)
      } catch (err) { if (err instanceof ResultContractError) throw err; console.error('Failed log group post:', err) }
    }

    // Timeline/Reels only report success after the publishing block confirms closure.
    // Group retains its separate verification step and legacy fallback.
    const postSteps = groupPostVerifySteps.length > 0
      ? []
      : steps.filter(s => (
          s.blockName === 'fb_click_post_button' ||
          (campaign.actionId === 'facebook_timeline_post' && s.blockName === 'fb_post_reels')
        ) && s.status === 'success' && (s.output?.posted === true || s.output?.ok === true))
    for (const s of postSteps) {
      if (!emits(s)) continue
      try {
        // The profile link belongs to this publish, never a prior loop iteration.
        const followingSteps = steps.slice(steps.indexOf(s) + 1)
        const nextPublish = followingSteps.findIndex(x => x.blockName === 'fb_click_post_button' || x.blockName === 'fb_post_reels')
        const linkStep = campaign.actionId === 'facebook_timeline_post' && s.blockName === 'fb_click_post_button'
          ? followingSteps.slice(0, nextPublish < 0 ? undefined : nextPublish)
            .find(x => x.blockName === 'fb_get_first_profile_post_link' && x.status === 'success')
          : undefined
        const postUrl = this.cleanPostLinkForStorage(String(linkStep?.output?.postUrl || ''))
        const detectOut = ((steps.find(x => x.blockName === 'fb_detect_pending_post')?.output as any) || {}) as {
          isPending?: unknown
          pendingCheckConclusive?: unknown
        }
        const detectHasIsPending = typeof detectOut.isPending === 'boolean'
        const pendingCheckConclusive = detectOut.pendingCheckConclusive === false
          ? false
          : detectHasIsPending
        const isPending = detectOut.isPending === true
        await createCampaignDetail({
          inputDataId: detail?.id,
          campaignId: campaign.id,
          accountId,
          actionCode: this.getPostActionCode(campaign),
          actionName: 'Đăng bài',
          status: 'thành công',
          resultOutput: campaign.actionId === 'facebook_group_post' ? {
            actionCode: this.getPostActionCode(campaign)!, statusCode: 'campaign_detail_success',
            subStatusCode: this.getGroupPostSubStatusCode(isPending, pendingCheckConclusive),
            operationState: 'committed'
          } : undefined,
          log: detail ? `Đăng bài thành công vào ${inputDataName}${isPending ? ' (chờ duyệt)' : ''}` : 'Đăng bài thành công',
          postUrl: postUrl || undefined,
          data: isPending ? { isPending: true } : postUrl ? { postUrl } : undefined
        })
        await this.logCampaignProgress(campaign, `📝 Đăng bài thành công${detail ? ` vào "${inputDataName}"` : ''}`)
        if (postUrl) await this.logCampaignProgress(campaign, `🔗 Link bài post: ${postUrl}`)
        if (campaign.actionId === 'facebook_group_post') {
          await this.logCampaignProgress(campaign, this.formatGroupPendingProgressLog(isPending, pendingCheckConclusive))
        }
        await flushScreenshotLogsForStep(s)
      } catch (err) { if (err instanceof ResultContractError) throw err; console.error('Failed log post:', err) }
      void s
    }

    const groupPostCommentAdjustStep = campaign.actionId === 'facebook_group_post'
      ? [...steps].reverse().find(s => s.blockName === 'fb_adjust_group_post_comments_after_pending' && s.status === 'success')
      : undefined
    const groupPostCommentAdjustOutput = ((groupPostCommentAdjustStep?.output as any) || {}) as {
      isPending?: boolean
      skippedByGroupMode?: boolean
      skipReason?: string
    }
    const groupPostIsPending = campaign.actionId === 'facebook_group_post'
      ? (groupPostCommentAdjustOutput.isPending === true || steps.find(x => x.blockName === 'fb_detect_pending_post')?.output?.isPending === true)
      : false

    if (groupPostCommentAdjustOutput.skippedByGroupMode === true && emits(groupPostCommentAdjustStep)) {
      const reason = String(groupPostCommentAdjustOutput.skipReason || 'Bỏ qua comment vì group không khớp điều kiện comment')
      try {
        await this.logCampaignProgress(campaign, `⚠️ ${reason}${detail ? ` tại "${inputDataName}"` : ''}`)
        await flushScreenshotLogsForStep(groupPostCommentAdjustStep)
      } catch (err) { console.error('Failed append group comment skip log:', err) }
    }

    // Comment — đọc position/text từ s.output (block return) thay vì s.input
    const commentSteps = steps.filter(s =>
      (s.blockName === 'fb_comment_at_position' || s.blockName === 'fb_comment_current_post') &&
      s.status === 'success'
    )
    let loggedCommentCount = 0
    for (let i = 0; i < commentSteps.length; i++) {
      const s = commentSteps[i]
      const out = (s.output as any) || {}
      const position = Number(out.position ?? (i + 1))
      const text = String(out.text ?? '')
      const imageCount = Number(out.imageCount || 0)
      const commentFailed = out.commentFailed === true
      if (!commentFailed && (out.commented === false || (text.trim().length === 0 && imageCount <= 0))) continue
      const preview = this.getCampaignLogContentPreview(text)
      const commentType = String(campaign.extraSettings?.commentType || '')
      let target: string
      if (this.isCommentSeedingPostCampaign(campaign.actionId)) {
        target = 'bài post'
      } else if (campaign.actionId === COMMENT_SEEDING_FEED_ACTION_ID) {
        target = this.formatOrdinalPost(commentFailed ? position : loggedCommentCount + 1)
      } else if (campaign.actionId === 'facebook_group_post' && commentType === 'others') {
        target = this.formatOrdinalPost(position)
      } else if (campaign.actionId === 'facebook_group_post' && commentType === 'all') {
        target = groupPostIsPending
          ? this.formatOrdinalPost(position)
          : (position === 1 ? 'bài của mình' : this.formatOrdinalPost(position))
      } else {
        target = position === 1 ? 'bài của mình' : this.formatOrdinalPost(position)
      }
      if (commentFailed) {
        if (!emits(s)) continue
        const errMsg = String(out.error || s.error || 'Không comment được bài').trim() || 'Không comment được bài'
        try {
          await createCampaignDetail({
            inputDataId: detail?.id,
            campaignId: campaign.id,
            accountId,
            actionCode: 'fb_comment',
            actionName: 'Comment',
            status: 'thất bại',
            log: `Không comment được ${target}: ${errMsg}`,
            data: {
              commentPosition: position,
              commentType: commentType || undefined,
              commentContent: text,
              commentImageCount: imageCount,
              commentFailed: true,
              error: errMsg
            }
          })
          await this.logCampaignProgress(campaign, `⚠️ Không comment được ${target}${detail ? ` tại "${inputDataName}"` : ''}: ${errMsg}`)
          await flushScreenshotLogsForStep(s)
        } catch (err) { if (err instanceof ResultContractError) throw err; console.error('Failed log failed comment:', err) }
        continue
      }

      loggedCommentCount++
      if (!emits(s)) continue
      // Keep comment_id/reply_comment_id intact; the post URL cleaner removes them.
      const commentUrl = String(out.commentUrl || '').trim()
      const logText = text.trim().length > 0
        ? `Đã comment vào ${target}: "${preview}"`
        : `Đã comment vào ${target}`
      try {
        await createCampaignDetail({
          inputDataId: detail?.id,
          campaignId: campaign.id,
          accountId,
          actionCode: 'fb_comment',
          actionName: 'Comment',
          status: 'thành công',
          log: logText,
          postUrl: commentUrl || undefined,
          data: { commentPosition: position, iteration: loggedCommentCount, commentType: commentType || undefined, commentContent: text, commentImageCount: imageCount, commentUrl: commentUrl || undefined }
        })
        await this.logCampaignProgress(campaign, `💬 Đã comment vào ${target}${detail ? ` tại "${inputDataName}"` : ''}`)
        if (commentUrl) await this.logCampaignProgress(campaign, `🔗 Link comment: ${commentUrl}`)
        await flushScreenshotLogsForStep(s)
      } catch (err) { if (err instanceof ResultContractError) throw err; console.error('Failed log comment:', err) }
    }

    // Comment seeding: không có bài phù hợp thì chỉ ghi log chiến dịch, không tạo campaign_detail.
    if (campaign.actionId === COMMENT_SEEDING_FEED_ACTION_ID && loggedCommentCount === 0) {
      const prepareStep = steps.find(s => s.blockName === 'fb_prepare_seeding_iterations')
      const out = (prepareStep?.output as any) || {}
      const matchedCount = Number(out.matchedCount ?? 0)
      if (prepareStep?.status === 'success' && matchedCount === 0 && emits(prepareStep)) {
        const totalCount = Number(out.totalCount ?? 0)
        const extra = campaign.extraSettings || {}
        const keyword = extra.isFindPostByKeywords === true ? String(extra.postKeywords || '').trim() : ''
        const aiPrompt = extra.isFindPostByContentAI === true ? String(extra.postContentAI || '').trim() : ''
        const enabledConditions = [
          keyword ? `từ khoá "${keyword}"` : '',
          aiPrompt ? 'ý nghĩa AI' : ''
        ].filter(Boolean).join(' và ')
        const targetName = inputDataName || 'mục tiêu'
        const reason = enabledConditions
          ? (totalCount > 0
            ? `Không tìm thấy bài phù hợp với điều kiện ${enabledConditions} trong ${targetName}`
            : `Không tìm thấy bài nào để kiểm tra điều kiện ${enabledConditions} trong ${targetName}`)
          : `Không tìm thấy bài phù hợp để comment trong ${targetName}`
        await this.logCampaignProgress(campaign, `ℹ️ ${reason}`)
        await flushScreenshotLogsForStep(prepareStep)
      }
    }

    // Nhắn tin — phân biệt thành công / target không tồn tại / thất bại nghiệp vụ / lỗi exception.
    const msgSteps = steps.filter(s =>
      (s.blockName === 'fb_send_message' || s.blockName === 'fb_send_page_inbox_message') &&
      (s.status === 'success' || s.status === 'error')
    )
    for (const s of msgSteps) {
      if (!emits(s)) continue
      const out = (s.output as any) || {}
      const errMsg = out.error || s.error || 'Lỗi không xác định'
      const isPageInboxMessage = s.blockName === 'fb_send_page_inbox_message' || campaign.actionId === PAGE_INBOX_MESSAGE_ACTION_ID
      const actionName = isPageInboxMessage ? 'Nhắn tin khách inbox page' : 'Nhắn tin'
      const reason = String(out.reason || '').trim()
      const isPageInboxTargetNotFound = isPageInboxMessage && s.status === 'success' && out.ok !== true && (
        reason === 'not_found' || reason === 'wrong_conversation'
      )
      const status: CampaignDetailStatus =
        s.status === 'error' ? 'lỗi'
        : out.ok === true ? 'thành công'
        : isPageInboxTargetNotFound ? 'không tồn tại'
        : 'thất bại'
      const errorCode = status === 'lỗi' ? this.normalizeRuntimeError(campaign, [s], errMsg).errorCode : undefined
      const failureData = status === 'thành công' ? undefined : {
        error: errMsg,
        ...(reason ? { reason } : {}),
        ...(isPageInboxMessage && out.headerCheck ? { headerCheck: out.headerCheck } : {}),
        ...(isPageInboxTargetNotFound && reason === 'not_found' && out.searchCheck?.state ? { searchCheck: out.searchCheck } : {}),
        ...(isPageInboxTargetNotFound && out.customerName ? { customerName: out.customerName } : {}),
        ...(isPageInboxTargetNotFound && out.customerPsid ? { customerPsid: out.customerPsid } : {}),
        ...(isPageInboxTargetNotFound && out.openedName ? { openedName: out.openedName } : {})
      }
      const errorMessage = isPageInboxMessage && failureData ? pageInboxVerificationMessage(failureData) : undefined
      const logText = status === 'thành công'
        ? `${actionName} thành công đến ${inputDataName}`
        : status === 'không tồn tại'
          ? `Không tìm thấy khách inbox page ${inputDataName}: ${errMsg}`
          : `Lỗi ${actionName.toLowerCase()} đến ${inputDataName}: ${errMsg}`
      try {
        await createCampaignDetail({
          inputDataId: detail?.id,
          campaignId: campaign.id,
          accountId,
          actionCode: this.getMessageActionCode(campaign),
          actionName,
          status,
          errorCode,
          log: logText,
          data: errorMessage ? { ...failureData, errorMessage } : failureData,
          shouldCountAction: isPageInboxTargetNotFound ? false : undefined
        })
        if (status === 'thành công') await this.logCampaignProgress(campaign, `💬 ${actionName} thành công đến "${inputDataName}"`)
        else if (status === 'không tồn tại') await this.logCampaignProgress(campaign, `⚠️ Không tìm thấy khách inbox page "${inputDataName}": ${errMsg}`)
        else await this.logCampaignProgress(campaign, `❌ Lỗi ${actionName.toLowerCase()} "${inputDataName}": ${errMsg}`)
        await flushScreenshotLogsForStep(s)
      } catch (err) { if (err instanceof ResultContractError) throw err; console.error('Failed log message:', err) }
    }

    for (const step of steps.filter(s => s.blockName === 'fb_add_friend' &&
      (s.status === 'success' || s.status === 'error'))) {
      if (!emits(step)) continue
      await this.logFacebookFriendMilestone(campaign, detail, accountId, step, summary)
      await flushScreenshotLogsForStep(step)
    }

    await flushRemainingScreenshotLogs()
    return summary
  }

  // ------------------------------------------------------------
  // Đẩy data tìm được sang chiến dịch đích nội bộ (V608, docs/FIND_DATA_PUSH_LINKS_V608.md)
  // ------------------------------------------------------------

  private buildFindDataUidPushItems(rawUids: string[], nameByNormalizedUid: Map<string, string>): FindDataPushItem[] {
    const items = new Map<string, FindDataPushItem>()
    for (const rawUid of rawUids) {
      const value = String(rawUid || '').trim()
      const key = this.normalizeUidForCompare(value)
      if (!value || !key || items.has(key)) continue
      items.set(key, { value, key, name: nameByNormalizedUid.get(key) || null })
    }
    return Array.from(items.values())
  }

  private buildFindDataPostLinkPushItems(rawLinks: string[]): FindDataPushItem[] {
    const items = new Map<string, FindDataPushItem>()
    for (const rawLink of rawLinks) {
      const value = this.cleanPostLinkForStorage(rawLink)
      const key = this.normalizePostLinkForCompare(value)
      if (!value || !key || items.has(key)) continue
      items.set(key, { value, key })
    }
    return Array.from(items.values())
  }

  private buildFindDataFacebookGroupPushItems(rawGroups: FindDataFacebookGroup[]): FindDataPushItem[] {
    const items = new Map<string, FindDataPushItem>()
    for (const rawGroup of rawGroups) {
      const group = this.normalizeFoundFacebookGroup(rawGroup)
      const key = this.normalizeFacebookGroupUrlForCompare(group.url)
      if (!group.url || !key || items.has(key)) continue
      items.set(key, { value: group.url, key, name: group.name || group.url })
    }
    return Array.from(items.values())
  }

  private buildFindDataPhonePushItems(rawPhones: string[], phoneProfiles: FindDataPhoneProfile[]): FindDataPushItem[] {
    const nameByPhone = this.getPhoneProfileNameMap(phoneProfiles, value => this.normalizeVietnamMobilePhone(value))
    const items = new Map<string, FindDataPushItem>()
    for (const rawPhone of rawPhones) {
      const value = this.normalizeVietnamMobilePhone(rawPhone)
      const key = this.normalizeExternalValueForCompare(value)
      if (!value || !key || items.has(key)) continue
      items.set(key, { value, key, name: nameByPhone.get(key) || null })
    }
    return Array.from(items.values())
  }

  private buildFindDataZaloGroupLinkPushItems(rawLinks: string[]): FindDataPushItem[] {
    return this.uniqueExternalValues(rawLinks)
      .map(value => ({ value, key: this.normalizeExternalValueForCompare(value) }))
      .filter(item => !!item.key)
  }

  /** Chiến dịch tìm data có bật loại đầu ra này và có id chiến dịch đích nội bộ nào không (không thì không gọi DB). */
  private hasFindDataInternalTargets(campaign: Campaign, kind: FindDataOutputKind): boolean {
    const config = FIND_DATA_INTERNAL_LINK_FIELDS[kind]
    if (config.searchOnly && campaign.actionId !== FIND_DATA_SEARCH_ACTION_ID) return false
    const extra = (campaign.extraSettings || {}) as Record<string, unknown>
    if (extra[config.flag] !== true) return false
    return config.fields.some(field => this.getFindDataConfiguredTargetCampaignIds(extra[field], campaign.id).length > 0)
  }

  /** Loại chiến dịch đích mà gói của nhân viên đang dùng được (kiểm trong bộ nhớ, không gọi DB). */
  private async getFindDataAllowedTargetActionIds(): Promise<string[]> {
    const allowed: string[] = []
    for (const actionId of FIND_DATA_PUSH_TARGET_ACTION_IDS) {
      try {
        await ensureCurrentUserCanUseCampaignAction(actionId)
        allowed.push(actionId)
      } catch {
        // Gói hiện tại không có loại chiến dịch này: DB trả target_not_entitled.
      }
    }
    return allowed
  }

  /**
   * Gọi lại khi lỗi mạng / máy chủ tạm thời (1 s, 3 s, 9 s) cho các lệnh gửi lại an toàn của nhánh "Tìm data" (cùng mã yêu cầu thì DB
   * trả lại kết quả cũ). Lỗi khác (dữ liệu sai, xung đột mã yêu cầu, hết quyền) ném ngay.
   */
  /** Bài đã đọc ở các lượt trước (V755). Lỗi / DB chưa có hàm thì trả rỗng: block đọc lại như chưa có phần nhớ bài. */
  private async loadFindDataSeenPostKeys(campaignId: number, scope: FindDataSeenScope | null): Promise<string[]> {
    if (!scope) return []
    try {
      return (await this.retryFindDataTransient(() => this.supabase.listFindDataSeenPostKeys({ campaignId, ...scope }))) ?? []
    } catch (error) {
      console.error('Failed to load find-data seen posts:', error)
      return []
    }
  }

  /**
   * Ghi nguồn của data vừa tìm được (V755): bài / comment do block trả về + group / quản trị viên group (tìm bằng search), rồi bài đã đọc
   * khi tìm từ khóa trong group. Không làm hỏng lượt chạy: lỗi chỉ ghi console, DB chưa có hàm thì bỏ qua.
   */
  private async recordFindDataSourcesAfterRun(
    campaign: Campaign,
    accountId: number,
    detail: CampaignInputData | null,
    summaryStep: any,
    out: { sources?: unknown; seenPostKeys?: unknown },
    facebookGroups: FindDataFacebookGroup[]
  ): Promise<void> {
    const runId = Number(summaryStep?.runId)
    const inputDataId = Number(detail?.id)
    const sources = [
      ...normalizeFindDataBlockSources(out.sources),
      ...(campaign.actionId === FIND_DATA_SEARCH_ACTION_ID ? buildFindDataGroupSources(facebookGroups) : [])
    ]
    try {
      for (let offset = 0; offset < sources.length; offset += 500) {
        const result = await this.retryFindDataTransient(() => this.supabase.recordFindDataSources({
          campaignId: campaign.id,
          accountId: Number.isSafeInteger(accountId) && accountId > 0 ? accountId : null,
          inputDataId: Number.isSafeInteger(inputDataId) && inputDataId > 0 ? inputDataId : null,
          runId: Number.isSafeInteger(runId) && runId > 0 ? runId : null,
          sources: sources.slice(offset, offset + 500)
        }))
        if (result === null) return
      }
    } catch (error) {
      console.error('Failed to record find-data sources:', error)
    }
    const scope = findDataSeenScope(campaign.actionId, campaign.extraSettings as Record<string, unknown>, detail)
    const postKeys = normalizeFindDataSeenPostKeys(out.seenPostKeys)
    if (!scope || postKeys.length === 0) return
    try {
      await this.retryFindDataTransient(() => this.supabase.recordFindDataSeenPostKeys({ campaignId: campaign.id, ...scope, postKeys }))
    } catch (error) {
      console.error('Failed to record find-data seen posts:', error)
    }
  }

  private async retryFindDataTransient<T>(run: () => Promise<T>): Promise<T> {
    const retryDelaysMs = [1_000, 3_000, 9_000]
    for (let attempt = 0; ; attempt += 1) {
      try {
        return await run()
      } catch (error) {
        const message = getErrorMessage(error)
        const transient = /fetch failed|network|socket hang up|ECONNRESET|ETIMEDOUT|EAI_AGAIN|ENOTFOUND|timed? ?out|\b50[234]\b|JWT expired/i.test(message)
          && !/request_id_conflict|statement timeout|canceling statement/i.test(message)
        if (!transient || attempt >= retryDelaysMs.length || !this.running) throw error
        await new Promise(resolve => setTimeout(resolve, retryDelaysMs[attempt]))
      }
    }
  }

  /** Gọi hàm đẩy của DB, thử lại lỗi tạm thời (hàm không thêm trùng nên gọi lại an toàn). null = DB chưa có V608. */
  private async callFindDataPush(request: Parameters<SupabaseService['pushFindDataToLinkedCampaigns']>[0]): Promise<FindDataPushResponse | null> {
    const retryDelaysMs = [1_000, 3_000]
    for (let attempt = 0; ; attempt += 1) {
      try {
        return await this.supabase.pushFindDataToLinkedCampaigns(request)
      } catch (error) {
        const code = error instanceof FindDataPushError ? error.code : null
        const permanent = code === '22023' || code === 'P0002' || code === '42501' || code === 'invalid_response'
        if (permanent || attempt >= retryDelaysMs.length || !this.running) throw error
        await new Promise(resolve => setTimeout(resolve, retryDelaysMs[attempt]))
      }
    }
  }

  /**
   * Đẩy một loại data tìm được sang các chiến dịch đích nội bộ. DB (V608) kiểm từng đích, lọc trùng theo data đang có ở đích (mọi nguồn),
   * thêm dòng, mở lại đích "hoàn thành", ghi sổ đẩy; đích không nhận được thì báo lý do. DB chưa có V608 thì chạy legacyPush (cách cũ).
   */
  private async pushFoundDataToLinkedCampaigns(
    sourceCampaign: Campaign,
    kind: FindDataOutputKind,
    items: FindDataPushItem[],
    context: { sourceDetailId: number | null; sourceInputDataId: number | null },
    legacyPush: () => Promise<void>
  ): Promise<void> {
    if (items.length === 0 || !this.hasFindDataInternalTargets(sourceCampaign, kind)) return
    const allowedTargetActionIds = await this.getFindDataAllowedTargetActionIds()
    const merged = new Map<number, FindDataPushResponse['targets'][number]>()
    let failure: unknown = null
    const chunkSize = Math.min(FIND_DATA_PUSH_CHUNK_SIZE, FIND_DATA_PUSH_MAX_ITEMS)
    for (let offset = 0; offset < items.length; offset += chunkSize) {
      let response: FindDataPushResponse | null
      try {
        response = await this.callFindDataPush({
          sourceCampaignId: sourceCampaign.id,
          outputKind: kind,
          items: items.slice(offset, offset + chunkSize),
          sourceDetailId: context.sourceDetailId,
          sourceInputDataId: context.sourceInputDataId,
          allowedTargetActionIds
        })
      } catch (error) {
        failure = error
        break
      }
      if (response === null) {
        if (offset === 0) {
          await legacyPush()
          return
        }
        failure = new Error('Hệ thống đẩy data chưa sẵn sàng')
        break
      }
      for (const target of response.targets) {
        const previous = merged.get(target.targetCampaignId)
        merged.set(target.targetCampaignId, previous && previous.status === 'delivered' && target.status === 'delivered'
          ? {
              ...target,
              inserted: previous.inserted + target.inserted,
              existing: previous.existing + target.existing,
              reopened: previous.reopened || target.reopened
            }
          : target)
      }
    }
    await this.logFindDataPushResults(sourceCampaign, Array.from(merged.values()))
    if (failure) {
      console.error('Failed to push found data to linked campaigns:', failure)
      await this.logCampaignProgress(sourceCampaign,
        `⚠️ Không đẩy được ${FIND_DATA_KIND_LABELS[kind]} sang chiến dịch khác: ${getErrorMessage(failure)}`)
    }
  }

  private async logFindDataPushResults(
    sourceCampaign: Campaign,
    targets: FindDataPushResponse['targets']
  ): Promise<void> {
    for (const target of targets) {
      const targetLabel = target.targetCampaignName ? `"${target.targetCampaignName}"` : `#${target.targetCampaignId}`
      if (target.status === 'blocked') {
        await this.warnFindDataPushTarget(sourceCampaign, target.targetCampaignId, target.reason,
          `⚠️ Không đẩy được ${target.label} sang chiến dịch ${targetLabel}: ${formatFindDataPushBlockReason(target.reason, target.label)}.`)
        continue
      }
      if (target.inserted > 0) {
        const skipped = target.existing > 0 ? ` (bỏ qua ${target.existing} ${target.label} đã có ở chiến dịch đó)` : ''
        await this.logCampaignProgress(sourceCampaign, `✅ Đã đẩy ${target.inserted} ${target.label} sang chiến dịch ${targetLabel}${skipped}`)
        await this.logCampaignProgress(target.targetCampaignId,
          `✅ Đã nhận ${target.inserted} ${target.label} từ chiến dịch "${sourceCampaign.name}"`, { emitRealtime: false })
        if (target.reopened) {
          try {
            const reopened = await this.supabase.getCampaign(target.targetCampaignId)
            if (reopened) this.broadcastCampaignUpdate(reopened)
          } catch (error) {
            console.error('Failed to load reopened find-data target campaign:', error)
          }
        }
      } else if (target.existing > 0) {
        await this.logCampaignProgress(sourceCampaign,
          `ℹ️ ${target.label}: ${target.existing} ${target.label} đã có ở chiến dịch ${targetLabel} nên không thêm lại.`)
      }
    }
  }

  /** Cảnh báo đích không nhận được data: in tối đa mỗi giờ một lần cho cùng nguồn / đích / lý do (mỗi data nguồn đều đẩy một lần). */
  private async warnFindDataPushTarget(
    sourceCampaign: Campaign,
    targetCampaignId: number,
    reason: FindDataPushBlockReason | string | null,
    message: string
  ): Promise<void> {
    const key = `${sourceCampaign.id}:${targetCampaignId}:${reason ?? 'error'}`
    const now = Date.now()
    const last = this.findDataPushWarnings.get(key)
    if (last !== undefined && now - last < FIND_DATA_PUSH_WARNING_INTERVAL_MS) return
    this.findDataPushWarnings.set(key, now)
    if (this.findDataPushWarnings.size > 2000) {
      for (const [entryKey, at] of this.findDataPushWarnings) {
        if (now - at >= FIND_DATA_PUSH_WARNING_INTERVAL_MS) this.findDataPushWarnings.delete(entryKey)
      }
    }
    await this.logCampaignProgress(sourceCampaign, message)
  }

  /** Cách đẩy cũ (DB chưa có V608): đích không nhận được thì báo cho khách thay vì chỉ ghi console. */
  private getLegacyFindDataTargetBlockReason(
    targetCampaign: Campaign | null,
    expectedActionId: string
  ): FindDataPushBlockReason | null {
    if (!targetCampaign) return 'target_missing'
    if (targetCampaign.isDelete) return 'target_deleted'
    if (targetCampaign.actionId !== expectedActionId) return 'target_action_mismatch'
    if (targetCampaign.dataTargetSourceMode === 'data_group') return 'target_data_group_mode'
    return null
  }

  private async warnLegacyFindDataTarget(
    sourceCampaign: Campaign,
    targetCampaignId: number,
    targetCampaign: Campaign | null,
    label: string,
    reason: FindDataPushBlockReason | null,
    error?: unknown
  ): Promise<void> {
    const targetLabel = targetCampaign?.name ? `"${targetCampaign.name}"` : `#${targetCampaignId}`
    const detail = reason ? formatFindDataPushBlockReason(reason, label) : getErrorMessage(error)
    await this.warnFindDataPushTarget(sourceCampaign, targetCampaignId, reason ?? 'error',
      `⚠️ Không đẩy được ${label} sang chiến dịch ${targetLabel}: ${detail}.`)
  }

  private async pushFoundUidsToTargetCampaigns(sourceCampaign: Campaign, rawUids: string[], uidNameByNormalizedUid: Map<string, string> = new Map()): Promise<void> {
    if (!sourceCampaign.extraSettings?.isFindUid) return

    const targetCampaignIds = this.getFindDataConfiguredTargetCampaignIds(
      sourceCampaign.extraSettings.findUidTargetCampaignIds,
      sourceCampaign.id
    )
    if (targetCampaignIds.length === 0) return

    const uidMap = new Map<string, string>()
    for (const rawUid of rawUids) {
      const uid = String(rawUid || '').trim()
      const normalizedUid = this.normalizeUidForCompare(uid)
      if (uid && normalizedUid && !uidMap.has(normalizedUid)) {
        uidMap.set(normalizedUid, uid)
      }
    }
    const uids = Array.from(uidMap.values())
    if (uids.length === 0) return

    for (const targetCampaignId of targetCampaignIds) {
      let loadedTargetCampaign: Campaign | null = null
      try {
        const targetCampaign = await this.supabase.getCampaign(targetCampaignId)
        loadedTargetCampaign = targetCampaign
        const blockReason = this.getLegacyFindDataTargetBlockReason(targetCampaign, MESSAGE_UID_ACTION_ID)
        if (blockReason || !targetCampaign) {
          await this.warnLegacyFindDataTarget(sourceCampaign, targetCampaignId, targetCampaign, 'UID', blockReason)
          continue
        }

        await this.supabase.createCampaignInputDataBatch(
          uids.map<Partial<CampaignInputData>>(uid => {
            const name = uidNameByNormalizedUid.get(this.normalizeUidForCompare(uid)) || undefined
            return {
              campaignId: targetCampaign.id,
              name,
              uid,
              status: 'chờ xử lý',
              note: `Đã thêm từ chiến dịch "${sourceCampaign.name}"`
            }
          })
        )

        await this.logCampaignProgress(sourceCampaign, `✅ Đã đẩy ${uids.length} UID sang chiến dịch "${targetCampaign.name}"`)
        await this.logCampaignProgress(targetCampaign, `✅ Đã nhận ${uids.length} UID từ chiến dịch "${sourceCampaign.name}"`, { emitRealtime: false })
        const reopenedTarget = await this.supabase.reopenCompletedCampaignAfterInputInsert(
          targetCampaign.id,
          MESSAGE_UID_ACTION_ID
        )
        if (reopenedTarget) this.broadcastCampaignUpdate(reopenedTarget)
      } catch (err) {
        console.error('Failed to push found UIDs to target campaign:', err)
        await this.warnLegacyFindDataTarget(sourceCampaign, targetCampaignId, loadedTargetCampaign, 'UID', null, err)
      }
    }
  }

  private async pushFoundPostLinksToTargetCampaigns(sourceCampaign: Campaign, rawPostLinks: string[]): Promise<void> {
    if (!sourceCampaign.extraSettings?.isFindPostLink) return

    const targetCampaignIds = this.getFindDataConfiguredTargetCampaignIds(
      sourceCampaign.extraSettings.findPostLinkTargetCampaignIds,
      sourceCampaign.id
    )
    if (targetCampaignIds.length === 0) return

    const linkMap = new Map<string, string>()
    for (const rawLink of rawPostLinks) {
      const link = this.cleanPostLinkForStorage(rawLink)
      const normalizedLink = this.normalizePostLinkForCompare(link)
      if (link && normalizedLink && !linkMap.has(normalizedLink)) {
        linkMap.set(normalizedLink, link)
      }
    }
    const postLinks = Array.from(linkMap.values())
    if (postLinks.length === 0) return

    for (const targetCampaignId of targetCampaignIds) {
      let loadedTargetCampaign: Campaign | null = null
      try {
        const targetCampaign = await this.supabase.getCampaign(targetCampaignId)
        loadedTargetCampaign = targetCampaign
        const blockReason = this.getLegacyFindDataTargetBlockReason(targetCampaign, COMMENT_SEEDING_POST_ACTION_ID)
        if (blockReason || !targetCampaign) {
          await this.warnLegacyFindDataTarget(sourceCampaign, targetCampaignId, targetCampaign, 'link bài post', blockReason)
          continue
        }

        await this.supabase.createCampaignInputDataBatch(
          postLinks.map<Partial<CampaignInputData>>(postLink => ({
            campaignId: targetCampaign.id,
            uid: postLink,
            status: 'chờ xử lý',
            note: `Đã thêm từ chiến dịch "${sourceCampaign.name}"`
          }))
        )

        await this.logCampaignProgress(sourceCampaign, `✅ Đã đẩy ${postLinks.length} link bài post sang chiến dịch "${targetCampaign.name}"`)
        await this.logCampaignProgress(targetCampaign, `✅ Đã nhận ${postLinks.length} link bài post từ chiến dịch "${sourceCampaign.name}"`, { emitRealtime: false })
        const reopenedTarget = await this.supabase.reopenCompletedCampaignAfterInputInsert(
          targetCampaign.id,
          COMMENT_SEEDING_POST_ACTION_ID
        )
        if (reopenedTarget) this.broadcastCampaignUpdate(reopenedTarget)
      } catch (err) {
        console.error('Failed to push found post links to target campaign:', err)
        await this.warnLegacyFindDataTarget(sourceCampaign, targetCampaignId, loadedTargetCampaign, 'link bài post', null, err)
      }
    }
  }

  private async pushFoundFacebookGroupsToTargetCampaigns(sourceCampaign: Campaign, rawGroups: FindDataFacebookGroup[]): Promise<void> {
    if (!sourceCampaign.extraSettings?.isFindFacebookGroup) return

    const targetConfigs = [
      {
        ids: this.getFindDataConfiguredTargetCampaignIds(
          sourceCampaign.extraSettings.findFacebookGroupPostTargetCampaignIds,
          sourceCampaign.id
        ),
        actionId: GROUP_POST_ACTION_ID,
        label: 'chiến dịch đăng bài group'
      },
      {
        ids: this.getFindDataConfiguredTargetCampaignIds(
          sourceCampaign.extraSettings.findFacebookGroupCommentTargetCampaignIds,
          sourceCampaign.id
        ),
        actionId: COMMENT_SEEDING_FEED_ACTION_ID,
        label: 'chiến dịch comment seeding'
      },
      {
        ids: this.getFindDataConfiguredTargetCampaignIds(
          sourceCampaign.extraSettings.findFacebookGroupJoinTargetCampaignIds,
          sourceCampaign.id
        ),
        actionId: FACEBOOK_JOIN_GROUP_ACTION_ID,
        label: 'chiến dịch tham gia group'
      }
    ]
    const hasTarget = targetConfigs.some(config => config.ids.length > 0)
    if (!hasTarget) return

    const groupMap = new Map<string, FindDataFacebookGroup>()
    for (const rawGroup of rawGroups) {
      const group = this.normalizeFoundFacebookGroup(rawGroup)
      const key = this.normalizeFacebookGroupUrlForCompare(group.url)
      if (group.url && key && !groupMap.has(key)) {
        groupMap.set(key, group)
      }
    }
    const groups = Array.from(groupMap.values())
    if (groups.length === 0) return

    for (const config of targetConfigs) {
      for (const targetCampaignId of config.ids) {
        let loadedTargetCampaign: Campaign | null = null
        try {
          const targetCampaign = await this.supabase.getCampaign(targetCampaignId)
          loadedTargetCampaign = targetCampaign
          const blockReason = this.getLegacyFindDataTargetBlockReason(targetCampaign, config.actionId)
          if (blockReason || !targetCampaign) {
            await this.warnLegacyFindDataTarget(sourceCampaign, targetCampaignId, targetCampaign, 'link group Facebook', blockReason)
            continue
          }

          await this.supabase.createCampaignInputDataBatch(
            groups.map<Partial<CampaignInputData>>(group => ({
              campaignId: targetCampaign.id,
              name: group.name || group.url,
              uid: group.url,
              status: 'chờ xử lý',
              note: `Đã thêm từ chiến dịch "${sourceCampaign.name}"`
            }))
          )

          await this.logCampaignProgress(sourceCampaign, `✅ Đã đẩy ${groups.length} link group Facebook sang ${config.label} "${targetCampaign.name}"`)
          await this.logCampaignProgress(targetCampaign, `✅ Đã nhận ${groups.length} link group Facebook từ chiến dịch "${sourceCampaign.name}"`, { emitRealtime: false })
          const reopenedTarget = await this.supabase.reopenCompletedCampaignAfterInputInsert(
            targetCampaign.id,
            config.actionId
          )
          if (reopenedTarget) this.broadcastCampaignUpdate(reopenedTarget)
        } catch (err) {
          console.error('Failed to push found Facebook groups to target campaign:', err)
          await this.warnLegacyFindDataTarget(sourceCampaign, targetCampaignId, loadedTargetCampaign, 'link group Facebook', null, err)
        }
      }
    }
  }

  private getFindDataConfiguredTargetCampaignIds(rawIds: unknown, sourceCampaignId: number): number[] {
    return Array.from(new Set(
      (Array.isArray(rawIds) ? rawIds : [])
        .map(id => Number(id))
        .filter(id => Number.isFinite(id) && id > 0 && id !== sourceCampaignId)
    ))
  }

  private getExternalTargetCampaignIds(rawIds: unknown[] | undefined, sourceCampaignId: number): number[] {
    return this.getFindDataConfiguredTargetCampaignIds(rawIds, sourceCampaignId)
  }

  private async logFindDataDuplicatePushSummary(
    sourceCampaign: Campaign,
    options: {
      label: string
      foundCount: number
      pushedCount: number
      hasTarget: boolean
    }
  ): Promise<void> {
    const foundCount = Math.max(0, options.foundCount)
    const pushedCount = Math.max(0, options.pushedCount)
    if (!options.hasTarget || foundCount <= 0 || pushedCount >= foundCount) return

    if (pushedCount <= 0) {
      await this.logCampaignProgress(
        sourceCampaign,
        `ℹ️ ${options.label}: tìm được ${foundCount} nhưng tất cả đã từng tìm được trong chiến dịch này nên không đẩy sang chiến dịch khác.`
      )
      return
    }

    await this.logCampaignProgress(
      sourceCampaign,
      `ℹ️ ${options.label}: tìm được ${foundCount}, bỏ qua ${foundCount - pushedCount} ${options.label} đã từng tìm được trong chiến dịch này, sẽ đẩy ${pushedCount} ${options.label} mới.`
    )
  }

  private async pushFoundDataToDataGroups(
    sourceCampaign: Campaign,
    accountId: number,
    inputData: CampaignInputData | null,
    summaryStep: RunStepV2 | undefined,
    sourceTargetName: string,
    found: {
      phones: string[]
      linkGroupZalos: string[]
      uids: string[]
      postLinks: string[]
      groupMembers: FindDataGroupMember[]
      facebookGroups: FindDataFacebookGroup[]
      uidProfiles: FindDataUidProfile[]
      phoneProfiles: FindDataPhoneProfile[]
    }
  ): Promise<void> {
    const destinations = sourceCampaign.extraSettings?.findDataTargetDataGroups
    if (!destinations || typeof destinations !== 'object') return

    const configuredKinds = ([
      'phone',
      'zalo_group_link',
      'facebook_uid',
      'post_link',
      'facebook_group',
      'facebook_group_admin_uid',
      'facebook_group_admin_phone'
    ] as FindDataGroupOutputKind[]).filter(kind => {
      // Quản trị viên chỉ có khi chiến dịch bật "Lấy thông tin quản trị viên của group".
      if ((kind === 'facebook_group_admin_uid' || kind === 'facebook_group_admin_phone')
        && sourceCampaign.extraSettings?.isFindFacebookGroupAdmins !== true) return false
      const groupId = Number(destinations[kind]?.groupId)
      return Number.isSafeInteger(groupId) && groupId > 0
    })
    if (configuredKinds.length === 0) return

    let dataTypeIdByCode: Map<DataTypeCategoryCode, number>
    try {
      const dataTypes = await this.retryFindDataTransient(() => this.supabase.listDataTypeCategoryItems())
      dataTypeIdByCode = new Map(
        dataTypes
          .filter(item => Number.isSafeInteger(Number(item.id)) && Number(item.id) > 0)
          .map(item => [item.code, Number(item.id)])
      )
    } catch (err) {
      console.error('Failed to load data types before pushing find-data results to Data Groups:', err)
      await this.logCampaignProgress(
        sourceCampaign,
        `⚠️ Không thể tải danh mục loại dữ liệu để đẩy kết quả sang Nhóm data: ${err instanceof Error ? err.message : String(err)}`
      )
      return
    }

    const uidProfileByKey = new Map<string, FindDataUidProfile>()
    for (const member of found.groupMembers) {
      const key = this.normalizeUidForCompare(member.uid)
      if (!key) continue
      uidProfileByKey.set(key, {
        uid: member.uid,
        name: member.name,
        url: member.url,
        source: 'group_member'
      })
    }
    for (const profile of found.uidProfiles) {
      const key = this.normalizeUidForCompare(profile.uid)
      if (!key) continue
      const current = uidProfileByKey.get(key)
      uidProfileByKey.set(key, current ? this.mergeFindDataUidProfile(current, profile) : profile)
    }

    const phoneProfileByKey = new Map<string, FindDataPhoneProfile>()
    for (const profile of found.phoneProfiles) {
      const key = this.normalizeExternalValueForCompare(profile.phone)
      if (!key) continue
      const current = phoneProfileByKey.get(key)
      phoneProfileByKey.set(key, current ? this.mergeFindDataPhoneProfile(current, profile) : profile)
    }

    const uidValues = new Map<string, string>()
    for (const rawUid of [
      ...found.groupMembers.map(member => member.uid),
      ...found.uids
    ]) {
      const uid = String(rawUid || '').trim()
      const key = this.normalizeUidForCompare(uid)
      if (uid && key && !uidValues.has(key)) uidValues.set(key, uid)
    }

    const sourceMetadata = {
      sourceCampaignId: sourceCampaign.id,
      sourceCampaignActionId: sourceCampaign.actionId,
      sourceInputDataId: inputData?.id ?? null,
      sourceRunId: summaryStep?.runId ?? null,
      sourceTargetName
    }
    const phoneRows: DataGroupIngestRow[] = this.uniqueExternalValues(found.phones).map(phone => {
      const profile = phoneProfileByKey.get(this.normalizeExternalValueForCompare(phone))
      return {
        contactType: 'phone',
        flatformType: null,
        name: profile?.name || phone,
        phone,
        extraData: {
          ...sourceMetadata,
          sourceProfileUid: profile?.uid || null,
          sourceProfileUrl: profile?.url || null,
          sourceProfileKind: profile?.source || null
        }
      }
    })
    const zaloGroupRows: DataGroupIngestRow[] = this.uniqueExternalValues(found.linkGroupZalos).map(link => ({
      contactType: 'group',
      flatformType: 'zalo',
      name: link,
      uid: link,
      url: link,
      extraData: sourceMetadata
    }))
    const facebookUidRows: DataGroupIngestRow[] = Array.from(uidValues.entries()).map(([key, uid]) => {
      const profile = uidProfileByKey.get(key)
      return {
        contactType: 'person',
        flatformType: 'facebook',
        name: profile?.name || uid,
        uid,
        url: profile?.url || (/^https?:\/\//i.test(uid) ? uid : null),
        extraData: {
          ...sourceMetadata,
          sourceProfileKind: profile?.source || null
        }
      }
    })
    const postLinkRows: DataGroupIngestRow[] = found.postLinks.map(link => ({
      contactType: 'campaign_input',
      flatformType: 'facebook',
      name: link,
      uid: link,
      url: link,
      extraData: sourceMetadata
    }))
    const facebookGroupRows: DataGroupIngestRow[] = found.facebookGroups.map(group => ({
      contactType: 'group',
      flatformType: 'facebook',
      name: group.name || group.url,
      uid: group.url,
      url: group.url,
      extraData: {
        ...sourceMetadata,
        privacy: group.privacy || null,
        memberCount: group.memberCount ?? null,
        postsPerDay: group.postsPerDay ?? null,
        keyword: group.keyword || null
      }
    }))

    // Quản trị viên group: hai Nhóm data riêng (UID / SĐT), độc lập với các loại trên. Bỏ chính tài khoản chạy chiến dịch.
    let adminUidRows: DataGroupIngestRow[] = []
    let adminPhoneRows: DataGroupIngestRow[] = []
    if (configuredKinds.includes('facebook_group_admin_uid') || configuredKinds.includes('facebook_group_admin_phone')) {
      const groupsWithAdmins = found.facebookGroups.filter(group => (group.admins?.length ?? 0) > 0)
      if (groupsWithAdmins.length > 0) {
        let ownFacebookUid: string | null = null
        try {
          ownFacebookUid = (await this.retryFindDataTransient(() => this.supabase.getAccount(accountId)))?.facebookUid ?? null
        } catch (err) {
          console.error('Failed to read account before pushing group admins to Data Groups:', err)
        }
        const adminRows = buildFindDataGroupAdminRows(groupsWithAdmins, ownFacebookUid, sourceMetadata)
        adminUidRows = adminRows.uidRows
        adminPhoneRows = adminRows.phoneRows
      }
    }

    const specs: Record<FindDataGroupOutputKind, {
      code: DataTypeCategoryCode
      label: string
      rows: DataGroupIngestRow[]
      requestTag?: string
    }> = {
      phone: { code: 'phone', label: 'SĐT', rows: phoneRows },
      zalo_group_link: { code: 'zalo_group', label: 'link group Zalo', rows: zaloGroupRows },
      facebook_uid: { code: 'facebook_person', label: 'UID Facebook', rows: facebookUidRows },
      post_link: { code: 'facebook_post_url', label: 'link bài post', rows: postLinkRows },
      facebook_group: { code: 'facebook_group', label: 'group Facebook', rows: facebookGroupRows },
      facebook_group_admin_uid: { code: 'facebook_person', label: 'quản trị viên group (UID)', rows: adminUidRows, requestTag: 'admin_uid' },
      facebook_group_admin_phone: { code: 'phone', label: 'SĐT quản trị viên group', rows: adminPhoneRows, requestTag: 'admin_phone' }
    }

    const sourceName = `Chiến dịch tìm data: ${sourceCampaign.name}`.slice(0, 255)
    const runIdentity = String(summaryStep?.runId ?? summaryStep?.id ?? 'unknown')
    const inputIdentity = Number(inputData?.id) > 0 ? String(inputData?.id) : 'none'
    const maxRowsPerRequest = 10000

    for (const kind of configuredKinds) {
      const destination = destinations[kind]
      const groupId = Number(destination?.groupId)
      const spec = specs[kind]
      if (!Number.isSafeInteger(groupId) || groupId <= 0 || spec.rows.length === 0) continue
      const dataTypeCategoryItemId = dataTypeIdByCode.get(spec.code)
      if (!dataTypeCategoryItemId) {
        await this.logCampaignProgress(
          sourceCampaign,
          `⚠️ Không tìm thấy loại dữ liệu "${spec.code}" nên chưa thể đẩy ${spec.label} sang Nhóm data.`
        )
        continue
      }

      let addedCount = 0
      let alreadyMemberCount = 0
      let skippedCount = 0
      try {
        for (let offset = 0; offset < spec.rows.length; offset += maxRowsPerRequest) {
          const chunkIndex = Math.floor(offset / maxRowsPerRequest)
          const rows = spec.rows.slice(offset, offset + maxRowsPerRequest)
          const payloadHash = createHash('sha256').update(JSON.stringify(rows)).digest('hex')
          // Lỗi mạng tạm thời: gửi lại cùng mã yêu cầu (DB trả lại kết quả lô đã ghi, không thêm trùng). Trước đây báo khách
          // "thử lại để thêm tiếp" mà không có lần thử lại nào, phần còn lại không bao giờ vào nhóm (rà 21/11/2026: 7/2.223 lượt).
          const result = await this.retryFindDataTransient(() => this.supabase.ingestDataGroup({
            requestId: [
              'find-data',
              sourceCampaign.id,
              inputIdentity,
              runIdentity,
              groupId,
              spec.requestTag ? `${spec.code}~${spec.requestTag}` : spec.code,
              chunkIndex,
              payloadHash.slice(0, 24),
              'v1'
            ].join(':'),
            groupId,
            kind: 'scan',
            rows,
            sourceAccountId: accountId,
            sourceName,
            payloadHash,
            dataTypeCategoryItemId
          }))
          addedCount += result.insertedMembershipCount + result.reactivatedMembershipCount
          alreadyMemberCount += result.alreadyMemberCount
          skippedCount += result.invalidCount + result.incompatibleCount + result.conflictCount
        }

        const groupName = String(destination?.groupName || '').trim() || `Nhóm #${groupId}`
        const detailText = [
          `${addedCount} mới`,
          alreadyMemberCount > 0 ? `${alreadyMemberCount} đã có` : '',
          skippedCount > 0 ? `${skippedCount} không hợp lệ/không tương thích` : ''
        ].filter(Boolean).join(' · ')
        await this.logCampaignProgress(
          sourceCampaign,
          `✅ Đã đẩy ${spec.rows.length} ${spec.label} sang Nhóm data "${groupName}" (${detailText}).`
        )
      } catch (err) {
        console.error(`Failed to push find-data ${kind} to Data Group ${groupId}:`, err)
        const groupName = String(destination?.groupName || '').trim() || `Nhóm #${groupId}`
        await this.logCampaignProgress(
          sourceCampaign,
          `⚠️ Không thể đẩy ${spec.label} sang Nhóm data "${groupName}": ${describeFindDataGroupIngestError(err)}`
        )
      }
    }
  }

  private uniqueExternalValues(rawValues: string[]): string[] {
    const map = new Map<string, string>()
    for (const rawValue of rawValues) {
      const value = String(rawValue || '').trim()
      const key = this.normalizeExternalValueForCompare(value)
      if (value && !map.has(key)) {
        map.set(key, value)
      }
    }
    return Array.from(map.values())
  }

  private normalizeFoundGroupMembers(rawMembers: unknown): FindDataGroupMember[] {
    if (!Array.isArray(rawMembers)) return []
    const result: FindDataGroupMember[] = []
    const seen = new Set<string>()
    for (const rawMember of rawMembers) {
      if (!rawMember || typeof rawMember !== 'object') continue
      const member = rawMember as { uid?: unknown; name?: unknown; url?: unknown }
      const uid = String(member.uid || '').trim()
      const key = this.normalizeUidForCompare(uid)
      if (!uid || !key || seen.has(key)) continue
      seen.add(key)
      result.push({
        uid,
        name: String(member.name || '').trim(),
        url: String(member.url || '').trim()
      })
    }
    return result
  }

  private normalizeFoundUidProfiles(rawProfiles: unknown): FindDataUidProfile[] {
    if (!Array.isArray(rawProfiles)) return []
    const map = new Map<string, FindDataUidProfile>()
    for (const rawProfile of rawProfiles) {
      if (!rawProfile || typeof rawProfile !== 'object') continue
      const profile = rawProfile as { uid?: unknown; name?: unknown; url?: unknown; source?: unknown; searchKeyword?: unknown }
      const uid = String(profile.uid || '').trim()
      const key = this.normalizeUidForCompare(uid)
      if (!uid || !key) continue
      const searchKeyword = String(profile.searchKeyword || '').trim()
      const nextProfile: FindDataUidProfile = {
        uid,
        name: String(profile.name || '').trim(),
        url: String(profile.url || '').trim(),
        source: String(profile.source || '').trim(),
        ...(searchKeyword ? { searchKeyword } : {})
      }
      const current = map.get(key)
      map.set(key, current ? this.mergeFindDataUidProfile(current, nextProfile) : nextProfile)
    }
    return Array.from(map.values())
  }

  private normalizeFoundPhoneProfiles(rawProfiles: unknown): FindDataPhoneProfile[] {
    if (!Array.isArray(rawProfiles)) return []
    const map = new Map<string, FindDataPhoneProfile>()
    for (const rawProfile of rawProfiles) {
      if (!rawProfile || typeof rawProfile !== 'object') continue
      const profile = rawProfile as { phone?: unknown; name?: unknown; uid?: unknown; url?: unknown; source?: unknown; searchKeyword?: unknown }
      const phone = String(profile.phone || '').trim()
      const key = this.normalizeExternalValueForCompare(phone)
      if (!phone || !key) continue
      const searchKeyword = String(profile.searchKeyword || '').trim()
      const nextProfile: FindDataPhoneProfile = {
        phone,
        name: String(profile.name || '').trim(),
        uid: String(profile.uid || '').trim(),
        url: String(profile.url || '').trim(),
        source: String(profile.source || '').trim(),
        ...(searchKeyword ? { searchKeyword } : {})
      }
      const current = map.get(key)
      map.set(key, current ? this.mergeFindDataPhoneProfile(current, nextProfile) : nextProfile)
    }
    return Array.from(map.values())
  }

  private mergeFindDataUidProfile(current: FindDataUidProfile, next: FindDataUidProfile): FindDataUidProfile {
    const searchKeyword = current.searchKeyword || next.searchKeyword
    return {
      uid: current.uid || next.uid,
      name: current.name || next.name,
      url: current.url || next.url,
      source: current.source || next.source,
      ...(searchKeyword ? { searchKeyword } : {})
    }
  }

  private mergeFindDataPhoneProfile(current: FindDataPhoneProfile, next: FindDataPhoneProfile): FindDataPhoneProfile {
    const searchKeyword = current.searchKeyword || next.searchKeyword
    return {
      phone: current.phone || next.phone,
      name: current.name || next.name,
      uid: current.uid || next.uid,
      url: current.url || next.url,
      source: current.source || next.source,
      ...(searchKeyword ? { searchKeyword } : {})
    }
  }

  private normalizeFoundValueKeywords(
    rawValueKeywords: unknown,
    allowed: { phones: string[]; uids: string[]; linkGroupZalos: string[]; postLinks: string[] }
  ): FindDataValueKeywords | undefined {
    if (!rawValueKeywords || typeof rawValueKeywords !== 'object' || Array.isArray(rawValueKeywords)) return undefined
    const source = rawValueKeywords as Record<string, unknown>
    const toKeywordList = (value: unknown): string[] => {
      if (typeof value === 'string') return value.trim() ? [value.trim()] : []
      if (!Array.isArray(value)) return []
      return Array.from(new Set(value.map(v => String(v || '').trim()).filter(Boolean)))
    }
    const buildSection = (
      rawSection: unknown,
      allowedValues: string[],
      normalizeKey: (value: string) => string
    ): Record<string, string[]> | undefined => {
      if (!rawSection || typeof rawSection !== 'object' || Array.isArray(rawSection)) return undefined
      const allowedKeys = new Set(allowedValues.map(normalizeKey).filter(Boolean))
      if (allowedKeys.size === 0) return undefined
      const out: Record<string, string[]> = {}
      for (const [rawKey, rawKw] of Object.entries(rawSection as Record<string, unknown>)) {
        const key = normalizeKey(rawKey)
        if (!key || !allowedKeys.has(key)) continue
        const keywords = toKeywordList(rawKw)
        if (keywords.length === 0) continue
        out[key] = Array.from(new Set([...(out[key] || []), ...keywords]))
      }
      return Object.keys(out).length > 0 ? out : undefined
    }
    const phone = buildSection(source.phone, allowed.phones, v => v.replace(/[\s.\-()+]/g, '').toLowerCase())
    const uid = buildSection(source.uid, allowed.uids, v => this.normalizeUidForCompare(v))
    const zalo = buildSection(source.zalo, allowed.linkGroupZalos, v => this.normalizeExternalValueForCompare(v))
    const postLink = buildSection(source.postLink, allowed.postLinks, v => this.cleanPostLinkForStorage(v).replace(/\/+$/g, '').toLowerCase())
    if (!phone && !uid && !zalo && !postLink) return undefined
    return {
      ...(phone ? { phone } : {}),
      ...(uid ? { uid } : {}),
      ...(zalo ? { zalo } : {}),
      ...(postLink ? { postLink } : {})
    }
  }

  private cleanFacebookGroupUrlForStorage(rawUrl: unknown): string {
    const value = String(rawUrl || '').trim()
    if (!value) return ''
    try {
      const url = new URL(value, 'https://www.facebook.com')
      const parts = url.pathname.split('/').filter(Boolean)
      const groupIndex = parts.findIndex(part => part.toLowerCase() === 'groups')
      const groupKey = groupIndex >= 0 ? parts[groupIndex + 1] : ''
      if (!groupKey) return ''
      return `https://www.facebook.com/groups/${groupKey}/`
    } catch {
      const cleaned = value.replace(/^https?:\/\/(www\.)?facebook\.com\/?/i, '').replace(/^\/+|\/+$/g, '')
      const parts = cleaned.split('/').filter(Boolean)
      const groupIndex = parts.findIndex(part => part.toLowerCase() === 'groups')
      const groupKey = groupIndex >= 0 ? parts[groupIndex + 1] : ''
      return groupKey ? `https://www.facebook.com/groups/${groupKey}/` : ''
    }
  }

  private normalizeFacebookGroupUrlForCompare(rawUrl: unknown): string {
    return this.cleanFacebookGroupUrlForStorage(rawUrl).replace(/\/+$/g, '').toLowerCase()
  }

  private normalizeFoundFacebookGroup(rawGroup: unknown): FindDataFacebookGroup {
    const source = rawGroup && typeof rawGroup === 'object'
      ? rawGroup as { url?: unknown; name?: unknown; privacy?: unknown; memberCount?: unknown; postsPerDay?: unknown; keyword?: unknown }
      : { url: rawGroup }
    const url = this.cleanFacebookGroupUrlForStorage(source.url)
    const numberOrUndefined = (value: unknown): number | undefined => {
      const numericValue = Number(value)
      return Number.isFinite(numericValue) && numericValue >= 0 ? numericValue : undefined
    }
    return {
      url,
      name: String(source.name || '').trim(),
      privacy: String(source.privacy || '').trim() || undefined,
      memberCount: numberOrUndefined(source.memberCount),
      postsPerDay: numberOrUndefined(source.postsPerDay),
      keyword: String(source.keyword || '').trim() || undefined,
      // Thông tin thêm của thẻ nhóm khi block gửi kèm; chỉ giữ trường hợp lệ (docs/FACEBOOK_SEARCH_GROUP_EXPORT_PLAN.md).
      ...readFacebookSearchGroupCardFields(rawGroup),
      // Quản trị viên của group khi chiến dịch bật "Lấy thông tin quản trị viên của group" (docs/FACEBOOK_SEARCH_GROUP_ADMINS.md).
      ...readFacebookGroupAdminFields(rawGroup)
    }
  }

  private normalizeFoundFacebookGroups(rawGroups: unknown): FindDataFacebookGroup[] {
    if (!Array.isArray(rawGroups)) return []
    const result: FindDataFacebookGroup[] = []
    const seen = new Set<string>()
    for (const rawGroup of rawGroups) {
      const group = this.normalizeFoundFacebookGroup(rawGroup)
      const key = this.normalizeFacebookGroupUrlForCompare(group.url)
      if (!group.url || !key || seen.has(key)) continue
      seen.add(key)
      result.push(group)
    }
    return result
  }

  private normalizeFindDataSourceCounts(rawCounts: unknown): FindDataSourceCounts {
    const raw = rawCounts && typeof rawCounts === 'object'
      ? rawCounts as Record<string, unknown>
      : {}
    const rawPost = raw.post && typeof raw.post === 'object'
      ? raw.post as Record<string, unknown>
      : {}
    const rawComment = raw.comment && typeof raw.comment === 'object'
      ? raw.comment as Record<string, unknown>
      : {}
    const rawGroupMembers = raw.groupMembers && typeof raw.groupMembers === 'object'
      ? raw.groupMembers as Record<string, unknown>
      : {}
    const rawNewInteractors = raw.newInteractors && typeof raw.newInteractors === 'object'
      ? raw.newInteractors as Record<string, unknown>
      : {}
    const rawFacebookGroups = raw.facebookGroups && typeof raw.facebookGroups === 'object'
      ? raw.facebookGroups as Record<string, unknown>
      : {}

    const count = (value: unknown) => {
      const numericValue = Number(value)
      return Number.isFinite(numericValue) && numericValue > 0 ? numericValue : 0
    }

    return {
      post: {
        phones: count(rawPost.phones),
        linkGroupZalos: count(rawPost.linkGroupZalos),
        uids: count(rawPost.uids),
        postLinks: count(rawPost.postLinks)
      },
      comment: {
        phones: count(rawComment.phones),
        linkGroupZalos: count(rawComment.linkGroupZalos),
        uids: count(rawComment.uids)
      },
      groupMembers: {
        uids: count(rawGroupMembers.uids)
      },
      newInteractors: {
        uids: count(rawNewInteractors.uids)
      },
      facebookGroups: {
        groups: count(rawFacebookGroups.groups)
      }
    }
  }

  private formatFindDataLogMessage(
    targetName: string,
    counts: FindDataUniqueCounts,
    sourceCounts: FindDataSourceCounts,
    extra: Campaign['extraSettings'],
    options: { isFollowUpInputRun?: boolean; isSearch?: boolean } = {}
  ): string {
    const isFollowUpInputRun = options.isFollowUpInputRun === true
    const isSearch = options.isSearch === true
    const uidCount = counts.uids + counts.groupMembers
    const uniqueParts: string[] = []
    if (extra?.isFindUid) uniqueParts.push(`${uidCount} UID${isFollowUpInputRun ? ' mới' : ''}`)
    if (extra?.isFindPostLink) uniqueParts.push(`${counts.postLinks} link bài post${isFollowUpInputRun ? ' mới' : ''}`)
    if (extra?.isFindPhone) uniqueParts.push(`${counts.phones} số điện thoại${isFollowUpInputRun ? ' mới' : ''}`)
    if (extra?.isFindLinkGroupZalo) uniqueParts.push(`${counts.linkGroupZalos} link group Zalo${isFollowUpInputRun ? ' mới' : ''}`)
    if (extra?.isFindFacebookGroup) uniqueParts.push(`${counts.facebookGroups || 0} link group Facebook${isFollowUpInputRun ? ' mới' : ''}`)
    const title = isSearch ? 'Tìm data bằng search:' : 'Tìm data trong group:'

    if (isFollowUpInputRun) {
      const summary = uniqueParts.join(' - ')
      return [
        isSearch ? 'Tìm data mới bằng search:' : 'Tìm data mới trong group:',
        targetName,
        '',
        summary
          ? 'Sau khi lọc trùng với các lần chạy trước:'
          : 'Không có data mới sau khi lọc trùng với các lần chạy trước.',
        ...(summary ? [summary] : [])
      ].join('\n')
    }

    const sourceLines: string[] = []
    const uidParts: string[] = []
    if (extra?.isFindUid && extra?.isFindInPost) uidParts.push(`${sourceCounts.post.uids} UID từ bài post`)
    if (extra?.isFindUid && extra?.isFindInComment) uidParts.push(`${sourceCounts.comment.uids} UID từ comment`)
    if (extra?.isFindUid && extra?.isFindNewInteractors) uidParts.push(`${sourceCounts.newInteractors.uids} UID từ người tương tác mới`)
    if (extra?.isFindUid && extra?.isFindInGroupMembers) uidParts.push(`${sourceCounts.groupMembers.uids} UID từ thành viên group`)
    if (uidParts.length > 0) sourceLines.push(uidParts.join(' - '))

    if (extra?.isFindPostLink) sourceLines.push(`${sourceCounts.post.postLinks} link bài post trong group`)

    const phoneParts: string[] = []
    if (extra?.isFindPhone && extra?.isFindInPost) phoneParts.push(`${sourceCounts.post.phones} SĐT trong bài post`)
    if (extra?.isFindPhone && extra?.isFindInComment) phoneParts.push(`${sourceCounts.comment.phones} SĐT trong comment`)
    if (phoneParts.length > 0) sourceLines.push(phoneParts.join(' - '))

    const zaloParts: string[] = []
    if (extra?.isFindLinkGroupZalo && extra?.isFindInPost) zaloParts.push(`${sourceCounts.post.linkGroupZalos} link group Zalo trong bài post`)
    if (extra?.isFindLinkGroupZalo && extra?.isFindInComment) zaloParts.push(`${sourceCounts.comment.linkGroupZalos} link group Zalo trong comment`)
    if (zaloParts.length > 0) sourceLines.push(zaloParts.join(' - '))

    if (extra?.isFindFacebookGroup) sourceLines.push(`${sourceCounts.facebookGroups.groups} link group Facebook từ kết quả search group`)

    return [
      title,
      targetName,
      '',
      ...sourceLines,
      '',
      'Sau khi lọc trùng:',
      uniqueParts.join(' - ') || '0 data'
    ].join('\n')
  }

  private normalizeExternalValueForCompare(value: unknown): string {
    return String(value || '').trim().toLowerCase()
  }

  private filterNewExternalValues(rawValues: string[], existingValues: Set<string>): string[] {
    const result: string[] = []
    const seen = new Set<string>()
    for (const rawValue of rawValues) {
      const value = String(rawValue || '').trim()
      const key = this.normalizeExternalValueForCompare(value)
      if (!value || !key || existingValues.has(key) || seen.has(key)) continue
      seen.add(key)
      result.push(value)
    }
    return result
  }

  private filterNewUidValues(rawUids: string[], existingValues: Set<string>): string[] {
    const result: string[] = []
    const seen = new Set<string>()
    for (const rawUid of rawUids) {
      const uid = String(rawUid || '').trim()
      const key = this.normalizeUidForCompare(uid)
      if (!uid || !key || existingValues.has(key) || seen.has(key)) continue
      seen.add(key)
      result.push(uid)
    }
    return result
  }

  private filterNewPostLinkValues(rawPostLinks: string[], existingValues: Set<string>): string[] {
    const result: string[] = []
    const seen = new Set<string>()
    for (const rawLink of rawPostLinks) {
      const link = this.cleanPostLinkForStorage(rawLink)
      const key = this.normalizePostLinkForCompare(link)
      if (!link || !key || existingValues.has(key) || seen.has(key)) continue
      seen.add(key)
      result.push(link)
    }
    return result
  }

  private filterNewGroupMembers(rawMembers: FindDataGroupMember[], existingUidValues: Set<string>): FindDataGroupMember[] {
    const result: FindDataGroupMember[] = []
    const seen = new Set<string>()
    for (const member of rawMembers) {
      const key = this.normalizeUidForCompare(member.uid)
      if (!member.uid || !key || existingUidValues.has(key) || seen.has(key)) continue
      seen.add(key)
      result.push(member)
    }
    return result
  }

  private filterUidProfilesByUids(rawProfiles: FindDataUidProfile[], uids: string[]): FindDataUidProfile[] {
    const allowed = new Set(uids.map(uid => this.normalizeUidForCompare(uid)).filter(Boolean))
    if (allowed.size === 0) return []
    const result = new Map<string, FindDataUidProfile>()
    for (const profile of rawProfiles) {
      const key = this.normalizeUidForCompare(profile.uid)
      if (!key || !allowed.has(key)) continue
      const current = result.get(key)
      result.set(key, current ? this.mergeFindDataUidProfile(current, profile) : profile)
    }
    return Array.from(result.values())
  }

  private filterPhoneProfilesByPhones(rawProfiles: FindDataPhoneProfile[], phones: string[]): FindDataPhoneProfile[] {
    const allowed = new Set(phones.map(phone => this.normalizeExternalValueForCompare(phone)).filter(Boolean))
    if (allowed.size === 0) return []
    const result = new Map<string, FindDataPhoneProfile>()
    for (const profile of rawProfiles) {
      const key = this.normalizeExternalValueForCompare(profile.phone)
      if (!key || !allowed.has(key)) continue
      const current = result.get(key)
      result.set(key, current ? this.mergeFindDataPhoneProfile(current, profile) : profile)
    }
    return Array.from(result.values())
  }

  private getPhoneProfileNameMap(
    profiles: FindDataPhoneProfile[],
    normalizePhone: (value: unknown) => string = value => String(value || '').trim()
  ): Map<string, string> {
    const map = new Map<string, string>()
    for (const profile of profiles) {
      const key = this.normalizeExternalValueForCompare(normalizePhone(profile.phone))
      const name = String(profile.name || '').trim()
      if (!key || !name || map.has(key)) continue
      map.set(key, name)
    }
    return map
  }

  private filterNewFacebookGroups(rawGroups: FindDataFacebookGroup[], existingValues: Set<string>): FindDataFacebookGroup[] {
    const result: FindDataFacebookGroup[] = []
    const seen = new Set<string>()
    for (const rawGroup of rawGroups) {
      const group = this.normalizeFoundFacebookGroup(rawGroup)
      const key = this.normalizeFacebookGroupUrlForCompare(group.url)
      if (!group.url || !key || existingValues.has(key) || seen.has(key)) continue
      seen.add(key)
      result.push(group)
    }
    return result
  }

  private getGroupMemberUidKeys(members: FindDataGroupMember[]): Set<string> {
    return new Set(
      members
        .map(member => this.normalizeUidForCompare(member.uid))
        .filter(Boolean)
    )
  }

  private createEmptyFindDataPreviousValues(): FindDataPreviousValues {
    return {
      phones: new Set(),
      linkGroupZalos: new Set(),
      uids: new Set(),
      postLinks: new Set(),
      facebookGroups: new Set(),
      detailCount: 0
    }
  }

  private addFindDataDetailValues(detail: { data?: Record<string, unknown> }, target: FindDataPreviousValues): void {
    const data = detail.data || {}
    const addValues = (values: unknown, destination: Set<string>, normalize: (value: unknown) => string) => {
      if (!Array.isArray(values)) return
      for (const value of values) {
        const key = normalize(value)
        if (key) destination.add(key)
      }
    }
    addValues(data.phones, target.phones, value => this.normalizeExternalValueForCompare(value))
    addValues(data.linkGroupZalos, target.linkGroupZalos, value => this.normalizeExternalValueForCompare(value))
    addValues(data.uids, target.uids, value => this.normalizeUidForCompare(String(value || '').trim()))
    addValues(data.postLinks, target.postLinks, value => this.normalizePostLinkForCompare(this.cleanPostLinkForStorage(String(value || ''))))
    addValues(data.facebookGroups, target.facebookGroups, value => {
      const group = this.normalizeFoundFacebookGroup(value)
      return this.normalizeFacebookGroupUrlForCompare(group.url)
    })

    if (Array.isArray(data.groupMembers)) {
      for (const member of data.groupMembers) {
        if (!member || typeof member !== 'object') continue
        const uid = String((member as { uid?: unknown }).uid || '').trim()
        const key = this.normalizeUidForCompare(uid)
        if (key) target.uids.add(key)
      }
    }
    if (Array.isArray(data.facebookGroups)) {
      for (const item of data.facebookGroups) {
        const group = this.normalizeFoundFacebookGroup(item)
        const key = this.normalizeFacebookGroupUrlForCompare(group.url)
        if (key) target.facebookGroups.add(key)
      }
    }
  }

  private async getPreviouslyFoundValues(campaignId: number): Promise<FindDataPreviousValues> {
    const values = this.createEmptyFindDataPreviousValues()
    try {
      const details = await this.supabase.listCampaignDetailsByCampaign(campaignId)
      for (const detail of details) {
        if (detail.actionName !== 'Tìm data' || detail.status !== 'thành công') continue
        values.detailCount += 1
        this.addFindDataDetailValues(detail, values)
      }
    } catch (err) {
      console.error('Failed to load previous find-data values:', err)
    }

    return values
  }

  private async getPreviouslyFoundValuesForInputData(campaignId: number, inputDataId?: number | null): Promise<FindDataPreviousValues> {
    const values = this.createEmptyFindDataPreviousValues()
    if (!inputDataId) return values

    try {
      const details = await this.supabase.listCampaignDetailsByInputData(inputDataId)
      for (const detail of details) {
        if (detail.campaignId !== campaignId || detail.actionName !== 'Tìm data' || detail.status !== 'thành công') continue
        values.detailCount += 1
        this.addFindDataDetailValues(detail, values)
      }
    } catch (err) {
      console.error('Failed to load previous find-data values by input data:', err)
    }

    return values
  }

  private splitSmsContent(contentMessage: string | null | undefined): string[] {
    return splitSharedContentVariants(contentMessage, { fallbackToRaw: true })
  }

  private getAkaBizStaffIdForCampaign(sourceCampaign: Campaign): number | null {
    const campaignStaffId = Number(sourceCampaign.staffId)
    if (Number.isFinite(campaignStaffId) && campaignStaffId > 0) return campaignStaffId
    const currentStaffId = Number(getCurrentUser()?.staffId)
    return Number.isFinite(currentStaffId) && currentStaffId > 0 ? currentStaffId : null
  }

  private async loadAkaBizIntegrationsForCampaign(sourceCampaign: Campaign) {
    const staffId = this.getAkaBizStaffIdForCampaign(sourceCampaign)
    if (!staffId) {
      await this.logCampaignProgress(sourceCampaign, '⚠️ Chưa xác định được nhân viên để tải tích hợp akaBiz.')
      return null
    }
    try {
      return await getAkaBizIntegrationsForStaff(staffId)
    } catch (err: any) {
      console.error('Failed to load akaBiz integrations:', err)
      await this.logCampaignProgress(sourceCampaign, `⚠️ Không thể tải tích hợp akaBiz: ${err?.message || err}`)
      return null
    }
  }

  private async logExternalPushWarning(sourceCampaign: Campaign, message: string, err?: unknown): Promise<void> {
    const errMsg = err instanceof Error ? err.message : (err ? String(err) : '')
    await this.logCampaignProgress(sourceCampaign, `⚠️ ${message}${errMsg ? `: ${errMsg}` : ''}`)
  }

  private formatAkaBizCampaignName(name: string | null | undefined): string {
    const trimmed = String(name || '').trim()
    return trimmed ? `chiến dịch "${trimmed}"` : 'chiến dịch đã chọn'
  }

  private async ensureZaloWebCampaignPending(targetCampaignId: number, sourceCampaign: Campaign): Promise<AkaBizCampaignSummary> {
    void sourceCampaign
    const targetCampaign = await getZaloCampaign(targetCampaignId)
    const status = String(targetCampaign.status || '').trim().toLowerCase()
    if (status === 'hoàn thành') {
      await updateZaloCampaignStatus(targetCampaignId, 'Chờ xử lý')
    }
    return targetCampaign
  }

  private ensureAkaBizDesktopCampaignPending(
    integration: AkaBizIntegrationInfo,
    targetCampaignId: number
  ): AkaBizDesktopCampaignSummary {
    const targetCampaign = getAkaBizDesktopCampaign(integration, targetCampaignId)
    const status = String(targetCampaign.status || '').trim().toLowerCase()
    if (status === 'hoàn thành') {
      updateAkaBizDesktopCampaignStatus(integration, targetCampaignId, 'Chờ xử lý')
    }
    return targetCampaign
  }

  private async pushFoundPhonesToSmsCampaigns(sourceCampaign: Campaign, rawPhones: string[], phoneProfiles: FindDataPhoneProfile[] = []): Promise<void> {
    if (!sourceCampaign.extraSettings?.isFindPhone) return

    const targetCampaignIds = this.getExternalTargetCampaignIds(
      sourceCampaign.extraSettings.findPhoneSmsTargetCampaignIds,
      sourceCampaign.id
    )
    if (targetCampaignIds.length === 0) return

    const phones = this.uniqueExternalValues(rawPhones)
    if (phones.length === 0) return
    const phoneNameByValue = this.getPhoneProfileNameMap(phoneProfiles)

    const integrations = await this.loadAkaBizIntegrationsForCampaign(sourceCampaign)
    if (!integrations?.sms?.staffId) {
      await this.logExternalPushWarning(sourceCampaign, 'Chưa tích hợp akaBiz Sms nên không thể đẩy SĐT ra campaign ngoài hệ thống.')
      return
    }

    for (const targetCampaignId of targetCampaignIds) {
      let targetCampaignName = 'chiến dịch đã chọn'
      try {
        const campSms = await getSmsCampaign(targetCampaignId)
        targetCampaignName = this.formatAkaBizCampaignName(campSms.name)
        const shopId = Number(campSms.shopId)
        if (!Number.isFinite(shopId) || shopId <= 0) {
          throw new Error('Campaign akaBiz Sms thiếu shopId.')
        }
        const contentSms = this.splitSmsContent(campSms.contentMessage)
        let iContentSms = 0

        for (const phone of phones) {
          await addSmsCampaignDetail({
            shopId,
            campaignId: targetCampaignId,
            phone,
            name: phoneNameByValue.get(this.normalizeExternalValueForCompare(phone)) || '',
            content: this.renderSpinContent(contentSms[iContentSms++])
          })
          if (iContentSms === contentSms.length) iContentSms = 0
        }

        await this.logCampaignProgress(sourceCampaign, `✅ Đã đẩy ${phones.length} SĐT sang ${targetCampaignName}`)
      } catch (err) {
        console.error('Failed to push found phones to akaBiz Sms campaign:', err)
        await this.logExternalPushWarning(sourceCampaign, `Không thể đẩy SĐT sang ${targetCampaignName}`, err)
      }
    }
  }

  private getInternalSmsAccountIds(sourceCampaign: Campaign): number[] {
    const raw = Array.isArray(sourceCampaign.extraSettings?.internalSmsAccountIds)
      ? sourceCampaign.extraSettings.internalSmsAccountIds
      : []
    return Array.from(new Set(
      raw
        .map(item => Number(item))
        .filter(item => Number.isFinite(item) && item > 0)
    ))
  }

  private getInternalSmsStatuses(sourceCampaign: Campaign): Set<string> {
    const raw = Array.isArray(sourceCampaign.extraSettings?.internalSmsStatuses)
      ? sourceCampaign.extraSettings.internalSmsStatuses
      : []
    return new Set(
      raw
        .map(item => String(item || '').trim().toLocaleLowerCase('vi-VN'))
        .filter(item => EXTERNAL_SMS_STATUS_VALUES.has(item))
    )
  }

  private getInternalSmsCreatedCampaignIdMap(sourceCampaign: Campaign): Record<string, number> {
    const raw = sourceCampaign.extraSettings?.internalSmsCreatedCampaignIdsByAccount
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {}
    const mapping: Record<string, number> = {}
    for (const [key, value] of Object.entries(raw)) {
      const accountId = Number(key)
      const campaignId = Number(value)
      if (Number.isFinite(accountId) && accountId > 0 && Number.isFinite(campaignId) && campaignId > 0) {
        mapping[String(accountId)] = campaignId
      }
    }
    return mapping
  }

  private getExternalSmsShopIds(sourceCampaign: Campaign): number[] {
    const raw = Array.isArray(sourceCampaign.extraSettings?.externalSmsShopIds)
      ? sourceCampaign.extraSettings.externalSmsShopIds
      : []
    return Array.from(new Set(
      raw
        .map(item => Number(item))
        .filter(item => Number.isFinite(item) && item > 0)
    ))
  }

  private getExternalSmsStatuses(sourceCampaign: Campaign): Set<string> {
    const raw = Array.isArray(sourceCampaign.extraSettings?.externalSmsStatuses)
      ? sourceCampaign.extraSettings.externalSmsStatuses
      : []
    return new Set(
      raw
        .map(item => String(item || '').trim().toLocaleLowerCase('vi-VN'))
        .filter(item => EXTERNAL_SMS_STATUS_VALUES.has(item))
    )
  }

  private getRecordValue(record: unknown, key: string): unknown {
    return record && typeof record === 'object' && !Array.isArray(record)
      ? (record as Record<string, unknown>)[key]
      : undefined
  }

  private getZaloDetailSmsPhone(created: CampaignDetail, inputData: CampaignInputData | null): string {
    const data = created.data || {}
    const target = this.getRecordValue(data, 'target')
    const detailInputData = this.getRecordValue(data, 'inputData')
    return this.firstNormalizedVietnamMobilePhone(
      this.getRecordValue(target, 'phone'),
      this.getRecordValue(detailInputData, 'phone'),
      inputData?.phone
    )
  }

  private getZaloDetailSmsName(created: CampaignDetail, inputData: CampaignInputData | null): string {
    const data = created.data || {}
    const target = this.getRecordValue(data, 'target')
    const detailInputData = this.getRecordValue(data, 'inputData')
    return this.firstNonEmptyString(
      this.getRecordValue(target, 'displayName'),
      this.getRecordValue(target, 'originalName'),
      this.getRecordValue(detailInputData, 'name'),
      inputData?.name,
      this.getRecordValue(target, 'uid'),
      inputData?.uid
    )
  }

  private clearZaloSmsPushKeysForCampaign(campaignId: number): void {
    const prefix = `${campaignId}:`
    for (const key of Array.from(this.internalSmsPushedDetailKeys)) {
      if (key.startsWith(prefix)) this.internalSmsPushedDetailKeys.delete(key)
    }
    for (const key of Array.from(this.externalSmsPushedDetailKeys)) {
      if (key.startsWith(prefix)) this.externalSmsPushedDetailKeys.delete(key)
    }
  }

  private getExternalSmsPushKey(sourceCampaign: Campaign, inputData: CampaignInputData | null, phone: string): string {
    const inputDataId = Number(inputData?.id)
    if (Number.isFinite(inputDataId) && inputDataId > 0) return `${sourceCampaign.id}:input:${inputDataId}`
    return `${sourceCampaign.id}:phone:${phone || 'unknown'}`
  }

  private isExternalSmsZaloDetailEligible(created: CampaignDetail): boolean {
    const actionCode = String(created.actionCode || '').trim()
    const status = String(created.status || '').trim().toLocaleLowerCase('vi-VN')
    if (actionCode === ZALO_FIND_PHONE_ACTION_CODE) return status === 'không tồn tại'
    return actionCode === 'zalo_message_stranger' || actionCode === 'zalo_add_friend'
  }

  private renderExternalSmsLegacyTokens(content: string, inputData: Record<string, unknown>, target: unknown): string {
    const targetRecord = target && typeof target === 'object' && !Array.isArray(target)
      ? target as Record<string, unknown>
      : {}
    const displayName = this.firstNonEmptyString(targetRecord.displayName, inputData.name)
    const originalName = this.firstNonEmptyString(targetRecord.originalName, displayName)
    const phone = this.firstNormalizedVietnamMobilePhone(targetRecord.phone, inputData.phone)
    return String(content || '')
      .replace(/\[fullname_web\]/g, displayName)
      .replace(/\[fullname_original\]/g, originalName)
      .replace(/\[fullname\]/g, this.firstNonEmptyString(inputData.name, displayName))
      .replace(/\[phone\]/g, phone)
      .replace(/\[mobile\]/g, phone)
      .replace(/\[email\]/g, this.firstNonEmptyString(inputData.email))
      .replace(/\[info1\]/g, this.firstNonEmptyString(inputData.info1))
      .replace(/\[info2\]/g, this.firstNonEmptyString(inputData.info2))
      .replace(/\[info3\]/g, this.firstNonEmptyString(inputData.info3))
      .replace(/\[info4\]/g, this.firstNonEmptyString(inputData.info4))
      .replace(/\[info5\]/g, this.firstNonEmptyString(inputData.info5))
  }

  private getZaloSmsContentForDetail(
    contentMessage: string | null | undefined,
    inputData: CampaignInputData | null,
    created: CampaignDetail,
    businessNow?: Date
  ): string {
    const variants = this.splitSmsContent(contentMessage)
    const index = variants.length > 0 ? Math.abs(Number(created.id) || 0) % variants.length : 0
    const data = created.data || {}
    const target = this.getRecordValue(data, 'target')
    const detailInputData = this.getRecordValue(data, 'inputData')
    const mergedInputData = {
      id: inputData?.id,
      name: this.firstNonEmptyString(this.getRecordValue(detailInputData, 'name'), inputData?.name),
      phone: this.firstNonEmptyString(this.getRecordValue(detailInputData, 'phone'), inputData?.phone),
      uid: this.firstNonEmptyString(this.getRecordValue(detailInputData, 'uid'), inputData?.uid),
      email: this.firstNonEmptyString(this.getRecordValue(detailInputData, 'email'), inputData?.email),
      info1: this.firstNonEmptyString(this.getRecordValue(detailInputData, 'info1'), inputData?.info1),
      info2: this.firstNonEmptyString(this.getRecordValue(detailInputData, 'info2'), inputData?.info2),
      info3: this.firstNonEmptyString(this.getRecordValue(detailInputData, 'info3'), inputData?.info3),
      info4: this.firstNonEmptyString(this.getRecordValue(detailInputData, 'info4'), inputData?.info4),
      info5: this.firstNonEmptyString(this.getRecordValue(detailInputData, 'info5'), inputData?.info5)
    }
    const rendered = this.renderZaloTemplate(
      variants[index] || '',
      mergedInputData,
      target as ZaloResolvedTarget | null,
      false,
      businessNow,
      undefined,
      'input_first'
    )
    return this.renderExternalSmsLegacyTokens(rendered, mergedInputData, target)
  }

  private getInternalSmsContentForZaloDetail(
    sourceCampaign: Campaign,
    inputData: CampaignInputData | null,
    created: CampaignDetail,
    businessNow?: Date
  ): string {
    return this.getZaloSmsContentForDetail(
      sourceCampaign.extraSettings?.internalSmsContent,
      inputData,
      created,
      businessNow
    )
  }

  private getExternalSmsContentForZaloDetail(
    sourceCampaign: Campaign,
    inputData: CampaignInputData | null,
    created: CampaignDetail,
    businessNow?: Date
  ): string {
    return this.getZaloSmsContentForDetail(
      sourceCampaign.extraSettings?.externalSmsContent,
      inputData,
      created,
      businessNow
    )
  }

  private getZaloDetailSmsInputSnapshot(created: CampaignDetail, inputData: CampaignInputData | null, phone: string): Partial<CampaignInputData> {
    const data = created.data || {}
    const target = this.getRecordValue(data, 'target')
    const detailInputData = this.getRecordValue(data, 'inputData')
    return {
      name: this.getZaloDetailSmsName(created, inputData),
      phone,
      uid: this.firstNonEmptyString(
        this.getRecordValue(target, 'uid'),
        this.getRecordValue(detailInputData, 'uid'),
        inputData?.uid
      ),
      email: this.firstNonEmptyString(
        this.getRecordValue(detailInputData, 'email'),
        inputData?.email
      ),
      info1: this.firstNonEmptyString(this.getRecordValue(detailInputData, 'info1'), inputData?.info1),
      info2: this.firstNonEmptyString(this.getRecordValue(detailInputData, 'info2'), inputData?.info2),
      info3: this.firstNonEmptyString(this.getRecordValue(detailInputData, 'info3'), inputData?.info3),
      info4: this.firstNonEmptyString(this.getRecordValue(detailInputData, 'info4'), inputData?.info4),
      info5: this.firstNonEmptyString(this.getRecordValue(detailInputData, 'info5'), inputData?.info5)
    }
  }

  private isUsableInternalSmsChildCampaign(childCampaign: Campaign | null, smsAccountId: number, sourceCampaign: Campaign): childCampaign is Campaign {
    if (!childCampaign || childCampaign.isDelete) return false
    if (childCampaign.actionId !== SMS_SEND_ACTION_ID) return false
    if (Number(childCampaign.accountId) !== Number(smsAccountId)) return false
    const sourceId = Number(childCampaign.extraSettings?.internalSmsSourceCampaignId)
    return !Number.isFinite(sourceId) || sourceId === sourceCampaign.id
  }

  private async ensureInternalSmsChildCampaign(sourceCampaign: Campaign, smsAccountId: number, nowIso: string): Promise<Campaign> {
    const smsAccount = await this.supabase.getAccount(smsAccountId)
    if (!smsAccount || smsAccount.isDelete || smsAccount.flatformType !== 'sms') {
      throw new Error(`Tài khoản Sms #${smsAccountId} không tồn tại hoặc không hợp lệ.`)
    }

    const mapping = this.getInternalSmsCreatedCampaignIdMap(sourceCampaign)
    const mappedCampaignId = mapping[String(smsAccountId)]
    if (mappedCampaignId) {
      const existingCampaign = await this.supabase.getCampaign(mappedCampaignId)
      if (this.isUsableInternalSmsChildCampaign(existingCampaign, smsAccountId, sourceCampaign)) {
        if (existingCampaign.status === 'hoàn thành') {
          return await this.updateCampaignAndBroadcast(existingCampaign.id, { status: 'chờ xử lý', note: null })
        }
        return existingCampaign
      }
    }

    const createdCampaign = await this.supabase.createCampaign({
      name: `Kiêm SMS - ${sourceCampaign.name} - ${smsAccount.name || smsAccount.username || `Sms #${smsAccount.id}`}`,
      actionId: SMS_SEND_ACTION_ID,
      accountId: smsAccount.id,
      status: 'chờ xử lý',
      schedule: nowIso,
      originalSchedule: nowIso,
      content: sourceCampaign.extraSettings?.internalSmsContent || '',
      extraSettings: {
        internalSmsSourceCampaignId: sourceCampaign.id,
        internalSmsSourceCampaignName: sourceCampaign.name,
        internalSmsSourceActionId: sourceCampaign.actionId
      },
      note: null
    })

    const nextMapping = { ...mapping, [String(smsAccount.id)]: createdCampaign.id }
    const updatedSourceCampaign = await this.updateCampaignAndBroadcast(sourceCampaign.id, {
      extraSettings: {
        ...(sourceCampaign.extraSettings || {}),
        internalSmsCreatedCampaignIdsByAccount: nextMapping
      }
    })
    sourceCampaign.extraSettings = updatedSourceCampaign.extraSettings

    return createdCampaign
  }

  private async pushZaloDetailToInternalSmsIfNeeded(
    sourceCampaign: Campaign,
    inputData: CampaignInputData | null,
    created: CampaignDetail
  ): Promise<void> {
    if (!EXTERNAL_SMS_ZALO_ACTION_IDS.has(sourceCampaign.actionId)) return
    if (sourceCampaign.extraSettings?.internalSmsEnabled !== true) return
    if (!this.isExternalSmsZaloDetailEligible(created)) return

    const statuses = this.getInternalSmsStatuses(sourceCampaign)
    const detailStatus = String(created.status || '').trim().toLocaleLowerCase('vi-VN')
    if (!statuses.has(detailStatus)) return

    const accountIds = this.getInternalSmsAccountIds(sourceCampaign)
    if (accountIds.length === 0) return

    const phone = this.getZaloDetailSmsPhone(created, inputData)
    if (!phone) {
      await this.logExternalPushWarning(sourceCampaign, `Không thể kiêm gửi SMS vì thiếu SĐT cho ${this.getInputDataDisplayName(sourceCampaign, inputData, 'target')}`)
      return
    }

    const pushKey = this.getExternalSmsPushKey(sourceCampaign, inputData, phone)
    if (this.internalSmsPushedDetailKeys.has(pushKey)) return

    const nowIso = (await this.getDatabaseBusinessNow()).toISOString()
    const content = this.getInternalSmsContentForZaloDetail(
      sourceCampaign,
      inputData,
      created,
      new Date(nowIso)
    )
    const inputSnapshot = this.getZaloDetailSmsInputSnapshot(created, inputData, phone)
    let successCount = 0

    for (const accountId of accountIds) {
      try {
        const childCampaign = await this.ensureInternalSmsChildCampaign(sourceCampaign, accountId, nowIso)
        await this.supabase.createSmsCampaignInputDataSnapshot({
          ...inputSnapshot,
          campaignId: childCampaign.id,
          status: 'chờ xử lý',
          note: '',
          schedule: nowIso,
          content
        })
        const reopenedChildCampaign = await this.supabase.reopenCompletedCampaignAfterInputInsert(
          childCampaign.id,
          SMS_SEND_ACTION_ID
        )
        if (reopenedChildCampaign) this.broadcastCampaignUpdate(reopenedChildCampaign)
        successCount += 1
      } catch (err) {
        console.error('Failed to push Zalo detail to internal SMS campaign:', err)
        await this.logExternalPushWarning(sourceCampaign, `Không thể kiêm gửi SMS sang tài khoản Sms #${accountId}`, err)
      }
    }

    if (successCount > 0) {
      this.internalSmsPushedDetailKeys.add(pushKey)
      await this.logCampaignProgress(sourceCampaign, `✅ Đã kiêm gửi SMS cho ${phone} sang ${successCount} tài khoản Sms`)
    }
  }

  private async pushZaloDetailToExternalSmsIfNeeded(
    sourceCampaign: Campaign,
    inputData: CampaignInputData | null,
    created: CampaignDetail
  ): Promise<void> {
    if (!EXTERNAL_SMS_ZALO_ACTION_IDS.has(sourceCampaign.actionId)) return
    if (sourceCampaign.extraSettings?.externalSmsEnabled !== true) return
    if (!this.isExternalSmsZaloDetailEligible(created)) return

    const statuses = this.getExternalSmsStatuses(sourceCampaign)
    const detailStatus = String(created.status || '').trim().toLocaleLowerCase('vi-VN')
    if (!statuses.has(detailStatus)) return

    const shopIds = this.getExternalSmsShopIds(sourceCampaign)
    if (shopIds.length === 0) return

    const phone = this.getZaloDetailSmsPhone(created, inputData)
    if (!phone) {
      await this.logExternalPushWarning(sourceCampaign, `Không thể kiêm gửi SMS vì thiếu SĐT cho ${this.getInputDataDisplayName(sourceCampaign, inputData, 'target')}`)
      return
    }

    const pushKey = this.getExternalSmsPushKey(sourceCampaign, inputData, phone)
    if (this.externalSmsPushedDetailKeys.has(pushKey)) return

    const integrations = await this.loadAkaBizIntegrationsForCampaign(sourceCampaign)
    if (!integrations?.sms?.staffId) {
      await this.logExternalPushWarning(sourceCampaign, 'Chưa tích hợp akaBiz Sms nên không thể kiêm gửi SMS.')
      return
    }

    const templateNow = await this.getTemplateBusinessNow(sourceCampaign.extraSettings?.externalSmsContent)
    const content = this.getExternalSmsContentForZaloDetail(sourceCampaign, inputData, created, templateNow)
    const name = this.getZaloDetailSmsName(created, inputData)
    let successCount = 0

    for (const shopId of shopIds) {
      try {
        await addSmsCampaignDetail({
          shopId,
          campaignId: sourceCampaign.id,
          phone,
          name,
          content
        })
        successCount += 1
      } catch (err) {
        console.error('Failed to push Zalo detail to akaBiz Sms:', err)
        await this.logExternalPushWarning(sourceCampaign, `Không thể kiêm gửi SMS sang tài khoản #${shopId}`, err)
      }
    }

    if (successCount > 0) {
      this.externalSmsPushedDetailKeys.add(pushKey)
      await this.logCampaignProgress(sourceCampaign, `✅ Đã kiêm gửi SMS cho ${phone} sang ${successCount} tài khoản akaBiz Sms`)
    }
  }

  private async pushFoundPhonesToZaloWebCampaigns(sourceCampaign: Campaign, rawPhones: string[], phoneProfiles: FindDataPhoneProfile[] = []): Promise<void> {
    if (!sourceCampaign.extraSettings?.isFindPhone) return

    const targetCampaignIds = this.getExternalTargetCampaignIds(
      sourceCampaign.extraSettings.findPhoneZaloWebTargetCampaignIds,
      sourceCampaign.id
    )
    if (targetCampaignIds.length === 0) return

    const phones = this.uniqueExternalValues(rawPhones)
    if (phones.length === 0) return
    const phoneNameByValue = this.getPhoneProfileNameMap(phoneProfiles)

    const integrations = await this.loadAkaBizIntegrationsForCampaign(sourceCampaign)
    if (!integrations?.zaloWeb?.staffId) {
      await this.logExternalPushWarning(sourceCampaign, 'Chưa tích hợp akaBiz Zalo Web nên không thể đẩy SĐT ra campaign ngoài hệ thống.')
      return
    }

    for (const targetCampaignId of targetCampaignIds) {
      let targetCampaignName = 'chiến dịch đã chọn'
      try {
        const targetCampaign = await this.ensureZaloWebCampaignPending(targetCampaignId, sourceCampaign)
        targetCampaignName = this.formatAkaBizCampaignName(targetCampaign.name)
        await addZaloCampaignDetails(phones.map(phone => ({
          campaignId: targetCampaignId,
          status: 1,
          name: phoneNameByValue.get(this.normalizeExternalValueForCompare(phone)) || '',
          phone,
          isAutomate: true
        })))
        await this.logCampaignProgress(sourceCampaign, `✅ Đã đẩy ${phones.length} SĐT sang ${targetCampaignName}`)
      } catch (err) {
        console.error('Failed to push found phones to akaBiz Zalo Web campaign:', err)
        await this.logExternalPushWarning(sourceCampaign, `Không thể đẩy SĐT sang ${targetCampaignName}`, err)
      }
    }
  }

  private async pushFoundPhonesToZaloMessagePhoneCampaigns(sourceCampaign: Campaign, rawPhones: string[], phoneProfiles: FindDataPhoneProfile[] = []): Promise<void> {
    if (!sourceCampaign.extraSettings?.isFindPhone) return

    const targetCampaignIds = this.getFindDataConfiguredTargetCampaignIds(
      sourceCampaign.extraSettings.findPhoneZaloMessagePhoneTargetCampaignIds,
      sourceCampaign.id
    )
    if (targetCampaignIds.length === 0) return

    const phoneMap = new Map<string, string>()
    for (const rawPhone of rawPhones) {
      const phone = this.normalizeVietnamMobilePhone(rawPhone)
      const key = this.normalizeExternalValueForCompare(phone)
      if (phone && key && !phoneMap.has(key)) phoneMap.set(key, phone)
    }
    const phones = Array.from(phoneMap.values())
    if (phones.length === 0) return
    const phoneNameByValue = this.getPhoneProfileNameMap(phoneProfiles, value => this.normalizeVietnamMobilePhone(value))

    for (const targetCampaignId of targetCampaignIds) {
      let loadedTargetCampaign: Campaign | null = null
      try {
        const targetCampaign = await this.supabase.getCampaign(targetCampaignId)
        loadedTargetCampaign = targetCampaign
        const blockReason = this.getLegacyFindDataTargetBlockReason(targetCampaign, ZALO_MESSAGE_PHONE_ACTION_ID)
        if (blockReason || !targetCampaign) {
          await this.warnLegacyFindDataTarget(sourceCampaign, targetCampaignId, targetCampaign, 'SĐT', blockReason)
          continue
        }

        await this.supabase.createCampaignInputDataBatch(
          phones.map<Partial<CampaignInputData>>(phone => ({
            campaignId: targetCampaign.id,
            name: phoneNameByValue.get(this.normalizeExternalValueForCompare(phone)) || undefined,
            phone,
            status: 'chờ xử lý',
            note: `Đã thêm từ chiến dịch "${sourceCampaign.name}"`
          }))
        )

        const reopenedTarget = await this.supabase.reopenCompletedCampaignAfterInputInsert(
          targetCampaign.id,
          ZALO_MESSAGE_PHONE_ACTION_ID
        )
        if (reopenedTarget) this.broadcastCampaignUpdate(reopenedTarget)

        await this.logCampaignProgress(sourceCampaign, `✅ Đã đẩy ${phones.length} SĐT sang chiến dịch "${targetCampaign.name}"`)
        await this.logCampaignProgress(targetCampaign, `✅ Đã nhận ${phones.length} SĐT từ chiến dịch "${sourceCampaign.name}"`, { emitRealtime: false })
      } catch (err) {
        console.error('Failed to push found phones to Zalo phone campaign:', err)
        await this.warnLegacyFindDataTarget(sourceCampaign, targetCampaignId, loadedTargetCampaign, 'SĐT', null, err)
      }
    }
  }

  private async pushFoundZaloGroupLinksToZaloWebCampaigns(sourceCampaign: Campaign, rawLinks: string[]): Promise<void> {
    if (!sourceCampaign.extraSettings?.isFindLinkGroupZalo) return

    const targetCampaignIds = this.getExternalTargetCampaignIds(
      sourceCampaign.extraSettings.findZaloGroupLinkWebTargetCampaignIds,
      sourceCampaign.id
    )
    if (targetCampaignIds.length === 0) return

    const links = this.uniqueExternalValues(rawLinks)
    if (links.length === 0) return

    const integrations = await this.loadAkaBizIntegrationsForCampaign(sourceCampaign)
    if (!integrations?.zaloWeb?.staffId) {
      await this.logExternalPushWarning(sourceCampaign, 'Chưa tích hợp akaBiz Zalo Web nên không thể đẩy link group Zalo ra campaign ngoài hệ thống.')
      return
    }

    for (const targetCampaignId of targetCampaignIds) {
      let targetCampaignName = 'chiến dịch đã chọn'
      try {
        const targetCampaign = await this.ensureZaloWebCampaignPending(targetCampaignId, sourceCampaign)
        targetCampaignName = this.formatAkaBizCampaignName(targetCampaign.name)
        await addZaloCampaignDetails(links.map(link => ({
          campaignId: targetCampaignId,
          status: 1,
          uid: link,
          isAutomate: true
        })))
        await this.logCampaignProgress(sourceCampaign, `✅ Đã đẩy ${links.length} link group Zalo sang ${targetCampaignName}`)
      } catch (err) {
        console.error('Failed to push found Zalo group links to akaBiz Zalo Web campaign:', err)
        await this.logExternalPushWarning(sourceCampaign, `Không thể đẩy link group Zalo sang ${targetCampaignName}`, err)
      }
    }
  }

  private async pushFoundZaloGroupLinksToJoinCampaigns(sourceCampaign: Campaign, rawLinks: string[]): Promise<void> {
    if (!sourceCampaign.extraSettings?.isFindLinkGroupZalo) return

    const targetCampaignIds = this.getFindDataConfiguredTargetCampaignIds(
      sourceCampaign.extraSettings.findZaloGroupLinkJoinTargetCampaignIds,
      sourceCampaign.id
    )
    if (targetCampaignIds.length === 0) return

    const links = this.uniqueExternalValues(rawLinks)
    if (links.length === 0) return

    for (const targetCampaignId of targetCampaignIds) {
      let loadedTargetCampaign: Campaign | null = null
      try {
        const targetCampaign = await this.supabase.getCampaign(targetCampaignId)
        loadedTargetCampaign = targetCampaign
        const blockReason = this.getLegacyFindDataTargetBlockReason(targetCampaign, ZALO_JOIN_GROUP_LINK_ACTION_ID)
        if (blockReason || !targetCampaign) {
          await this.warnLegacyFindDataTarget(sourceCampaign, targetCampaignId, targetCampaign, 'link group Zalo', blockReason)
          continue
        }

        await this.supabase.createCampaignInputDataBatch(
          links.map<Partial<CampaignInputData>>(link => ({
            campaignId: targetCampaign.id,
            uid: link,
            status: 'chờ xử lý',
            note: `Đã thêm từ chiến dịch "${sourceCampaign.name}"`
          }))
        )

        const reopenedTarget = await this.supabase.reopenCompletedCampaignAfterInputInsert(
          targetCampaign.id,
          ZALO_JOIN_GROUP_LINK_ACTION_ID
        )
        if (reopenedTarget) this.broadcastCampaignUpdate(reopenedTarget)

        await this.logCampaignProgress(sourceCampaign, `✅ Đã đẩy ${links.length} link group Zalo sang chiến dịch "${targetCampaign.name}"`)
        await this.logCampaignProgress(targetCampaign, `✅ Đã nhận ${links.length} link group Zalo từ chiến dịch "${sourceCampaign.name}"`, { emitRealtime: false })
      } catch (err) {
        console.error('Failed to push found Zalo group links to join campaign:', err)
        await this.warnLegacyFindDataTarget(sourceCampaign, targetCampaignId, loadedTargetCampaign, 'link group Zalo', null, err)
      }
    }
  }

  private async pushFoundPhonesToAkaBizDesktopCampaigns(sourceCampaign: Campaign, rawPhones: string[], phoneProfiles: FindDataPhoneProfile[] = []): Promise<void> {
    if (!sourceCampaign.extraSettings?.isFindPhone) return

    const targetCampaignIds = this.getExternalTargetCampaignIds(
      sourceCampaign.extraSettings.findPhoneAkaBizDesktopTargetCampaignIds,
      sourceCampaign.id
    )
    if (targetCampaignIds.length === 0) return

    const phones = this.uniqueExternalValues(rawPhones)
    if (phones.length === 0) return
    const phoneNameByValue = this.getPhoneProfileNameMap(phoneProfiles)

    const integrations = await this.loadAkaBizIntegrationsForCampaign(sourceCampaign)
    const integration = integrations?.akaBizDesktop
    if (!integration?.staffId || !integration.dbPath) {
      await this.logExternalPushWarning(sourceCampaign, 'Chưa tích hợp akaBiz Desktop nên không thể đẩy SĐT ra campaign ngoài hệ thống.')
      return
    }

    for (const targetCampaignId of targetCampaignIds) {
      let targetCampaignName = 'chiến dịch đã chọn'
      try {
        const targetCampaign = this.ensureAkaBizDesktopCampaignPending(integration, targetCampaignId)
        targetCampaignName = this.formatAkaBizCampaignName(targetCampaign.name)
        addAkaBizDesktopCampaignDetails(integration, phones.map(phone => ({
          campaignId: targetCampaignId,
          status: 1,
          name: phoneNameByValue.get(this.normalizeExternalValueForCompare(phone)) || '',
          phone,
          isAutomate: true
        })))
        await this.logCampaignProgress(sourceCampaign, `✅ Đã đẩy ${phones.length} SĐT sang ${targetCampaignName}`)
      } catch (err) {
        console.error('Failed to push found phones to akaBiz Desktop campaign:', err)
        await this.logExternalPushWarning(sourceCampaign, `Không thể đẩy SĐT sang ${targetCampaignName}`, err)
      }
    }
  }

  private async pushFoundZaloGroupLinksToAkaBizDesktopCampaigns(sourceCampaign: Campaign, rawLinks: string[]): Promise<void> {
    if (!sourceCampaign.extraSettings?.isFindLinkGroupZalo) return

    const targetCampaignIds = this.getExternalTargetCampaignIds(
      sourceCampaign.extraSettings.findZaloGroupLinkAkaBizDesktopTargetCampaignIds,
      sourceCampaign.id
    )
    if (targetCampaignIds.length === 0) return

    const links = this.uniqueExternalValues(rawLinks)
    if (links.length === 0) return

    const integrations = await this.loadAkaBizIntegrationsForCampaign(sourceCampaign)
    const integration = integrations?.akaBizDesktop
    if (!integration?.staffId || !integration.dbPath) {
      await this.logExternalPushWarning(sourceCampaign, 'Chưa tích hợp akaBiz Desktop nên không thể đẩy link group Zalo ra campaign ngoài hệ thống.')
      return
    }

    for (const targetCampaignId of targetCampaignIds) {
      let targetCampaignName = 'chiến dịch đã chọn'
      try {
        const targetCampaign = this.ensureAkaBizDesktopCampaignPending(integration, targetCampaignId)
        targetCampaignName = this.formatAkaBizCampaignName(targetCampaign.name)
        addAkaBizDesktopCampaignDetails(integration, links.map(link => ({
          campaignId: targetCampaignId,
          status: 1,
          uid: link,
          isAutomate: true
        })))
        await this.logCampaignProgress(sourceCampaign, `✅ Đã đẩy ${links.length} link group Zalo sang ${targetCampaignName}`)
      } catch (err) {
        console.error('Failed to push found Zalo group links to akaBiz Desktop campaign:', err)
        await this.logExternalPushWarning(sourceCampaign, `Không thể đẩy link group Zalo sang ${targetCampaignName}`, err)
      }
    }
  }

  private normalizePostBumpCount(value: unknown): number {
    const parsed = Math.floor(Number(value))
    if (!Number.isFinite(parsed)) return 3
    return Math.min(10, Math.max(1, parsed))
  }

  private normalizePostBumpMinutes(value: unknown, fallback: number, min: number): number {
    const parsed = Math.floor(Number(value))
    if (!Number.isFinite(parsed)) return fallback
    return Math.max(min, parsed)
  }

  private normalizeRateLimitMinutes(value: unknown): number {
    const parsed = Math.floor(Number(value))
    return Number.isFinite(parsed) && parsed > 0 ? parsed : DEFAULT_RATE_LIMIT_MINUTES
  }

  private normalizePostBumpRotationIndex(value: unknown, targetCount: number): number {
    if (targetCount <= 0) return 0
    const parsed = Math.floor(Number(value))
    if (!Number.isFinite(parsed)) return 0
    return ((parsed % targetCount) + targetCount) % targetCount
  }

  private async enqueuePostBumpAfterGroupPost(campaign: Campaign, rawPostUrl: string, isPending?: boolean): Promise<void> {
    const extra = campaign.extraSettings || {}
    if (campaign.actionId !== 'facebook_group_post' || extra.enablePostBump !== true) return
    // Đăng ẩn danh không up tin (anh chốt 21/11/2026).
    if (isGroupPostAnonymous(campaign.actionId, extra)) return

    const postUrl = this.cleanPostLinkForStorage(rawPostUrl)
    if (!postUrl || isPending === true || postUrl.includes('/pending_posts/')) return

    const targets = await this.resolvePostBumpTargets(campaign)
    if (targets.length === 0) {
      const message = 'Chưa có chiến dịch up tin để nhận link bài post'
      await this.logCampaignProgress(campaign, `⚠️ ${message}`)
      return
    }

    const count = this.normalizePostBumpCount(extra.postBumpCount)
    const initialDelay = this.normalizePostBumpMinutes(extra.postBumpInitialDelayMinutes, 30, 0)
    const interval = this.normalizePostBumpMinutes(extra.postBumpIntervalMinutes, 10, 1)
    const startIndex = this.normalizePostBumpRotationIndex(extra.postBumpRotationIndex, targets.length)
    // Mỗi lượt up của bài giữ trước một câu riêng, bắt đầu từ câu ngẫu nhiên, không phụ thuộc lượt rơi vào tài khoản nào
    // (xem postBumpContent.ts).
    const contentPlan = planPostBumpContentIndexes(count)
    const now = await this.getDatabaseBusinessNow()
    const earliestByCampaign = new Map<number, Date>()

    for (let i = 0; i < count; i++) {
      const target = targets[(startIndex + i) % targets.length]
      const schedule = new Date(now.getTime() + (initialDelay + i * interval) * 60 * 1000)
      await this.supabase.createCampaignInputData({
        campaignId: target.campaignId,
        uid: postUrl,
        status: 'chờ xử lý',
        schedule: schedule.toISOString(),
        note: `Đã thêm từ chiến dịch "${campaign.name}"`,
        contentRotationIndexes: { [POST_BUMP_COMMENT_ACTION_CODE]: contentPlan.indexes[i] }
      })
      const currentEarliest = earliestByCampaign.get(target.campaignId)
      if (!currentEarliest || schedule.getTime() < currentEarliest.getTime()) {
        earliestByCampaign.set(target.campaignId, schedule)
      }
    }

    const nextRotationIndex = (startIndex + count) % targets.length
    const nextExtraSettings = {
      ...campaign.extraSettings,
      postBumpRotationIndex: nextRotationIndex
    }
    campaign.extraSettings = nextExtraSettings
    await this.updateCampaignAndBroadcast(campaign.id, { extraSettings: nextExtraSettings })

    for (const campaignId of earliestByCampaign.keys()) {
      await this.refreshPostBumpTargetCampaignSchedule(campaignId)
    }

    const message = `Đã thêm ${count} lượt up tin cho bài post`
    await this.logCampaignProgress(campaign, `✅ ${message}`)
  }

  private async resolvePostBumpTargets(campaign: Campaign): Promise<PostBumpTarget[]> {
    const extra = campaign.extraSettings || {}

    if (extra.postBumpMode === 'create') {
      return this.resolveCreatedPostBumpTargets(campaign)
    }

    const targetIds = Array.from(new Set(
      (extra.postBumpTargetCampaignIds || [])
        .map(id => Number(id))
        .filter(id => Number.isFinite(id) && id > 0 && id !== campaign.id)
    ))
    const targets: PostBumpTarget[] = []
    for (const targetId of targetIds) {
      try {
        const targetCampaign = await this.supabase.getCampaign(targetId)
        if (targetCampaign && targetCampaign.actionId === COMMENT_SEEDING_POST_ACTION_ID) {
          if (await this.isPostBumpAccountGone(targetCampaign.accountId)) continue
          targets.push({ campaignId: targetCampaign.id })
        }
      } catch (err) {
        console.error('Failed resolve selected post bump target campaign:', err)
      }
    }
    return targets
  }

  /**
   * Tài khoản up tin đã xoá (hoặc không còn dùng được: khác nhân viên, hết quyền gói) thì không chia lượt cho nó (anh chốt
   * 18/11/2026; 8 ngày tới 18/11 có 624 lượt thêm vào chiến dịch up tin của tài khoản đã xoá, không bao giờ chạy). getAccount trả
   * null trong các trường hợp đó; đọc lỗi (mạng) thì coi như còn, giữ cách cũ.
   */
  private async loadPostBumpAccount(accountId: number): Promise<AutoAccount | null | undefined> {
    try {
      return await this.supabase.getAccount(accountId)
    } catch (err) {
      console.error('Failed load post bump account:', err)
      return undefined
    }
  }

  /**
   * Up tin: bài không còn trên Facebook thì các lượt còn chờ khác của bài này trong cùng chiến dịch up tin cũng không up được; đóng
   * luôn ("hoàn thành", ghi chú câu lỗi đã có, không ghi dòng lịch sử; anh chốt 18/11/2026; 8 ngày tới 18/11: 146 bài, 415 lượt
   * thử thừa). Gọi sau khi ghi kết quả của lượt (bộ cũ lẫn engine đều qua logExplicitActionResultStep).
   */
  private async closePostBumpRowsOfMissingPost(campaign: Campaign, detail: CampaignInputData | null,
    errorCode: string | null | undefined): Promise<void> {
    if (errorCode !== POST_BUMP_POST_NOT_FOUND_ERROR_CODE || !detail?.uid || !isPostBumpTargetCampaign(campaign)) return
    await this.supabase.closePendingPostBumpRowsForPost(campaign.id, detail.uid, detail.id, POST_BUMP_POST_NOT_FOUND_NOTE)
      .catch(err => console.error('Failed close post bump rows of missing post:', err))
  }

  private async isPostBumpAccountGone(accountId: number | null | undefined): Promise<boolean> {
    const id = Number(accountId)
    if (!Number.isSafeInteger(id) || id <= 0) return false
    return (await this.loadPostBumpAccount(id)) === null
  }

  private async resolveCreatedPostBumpTargets(campaign: Campaign): Promise<PostBumpTarget[]> {
    const extra = campaign.extraSettings || {}
    const accountIds = Array.from(new Set(
      (extra.postBumpAccountIds || [])
        .map(id => Number(id))
        .filter(id => Number.isFinite(id) && id > 0)
    ))
    if (accountIds.length === 0) return []

    const mapping: Record<string, number> = { ...(extra.postBumpCreatedCampaignIdsByAccount || {}) }
    let mappingChanged = false
    const targets: PostBumpTarget[] = []

    for (const accountId of accountIds) {
      const key = String(accountId)
      // Tài khoản đã xoá: không chia lượt, không tạo chiến dịch up tin mới (giữ nguyên ánh xạ cũ).
      const account = await this.loadPostBumpAccount(accountId)
      if (account === null) continue
      let targetCampaignId = Number(mapping[key])
      let targetCampaign = targetCampaignId ? await this.supabase.getCampaign(targetCampaignId).catch(() => null) : null

      if (!targetCampaign || targetCampaign.actionId !== COMMENT_SEEDING_POST_ACTION_ID || targetCampaign.isDelete) {
        targetCampaign = await this.createPostBumpTargetCampaign(campaign, accountId, account)
        targetCampaignId = targetCampaign.id
        mapping[key] = targetCampaignId
        mappingChanged = true
      }

      targets.push({ campaignId: targetCampaignId })
    }

    if (mappingChanged) {
      const nextExtraSettings = {
        ...campaign.extraSettings,
        postBumpCreatedCampaignIdsByAccount: mapping
      }
      campaign.extraSettings = nextExtraSettings
      await this.updateCampaignAndBroadcast(campaign.id, { extraSettings: nextExtraSettings })
    }

    return targets
  }

  private async createPostBumpTargetCampaign(
    sourceCampaign: Campaign, accountId: number, knownAccount?: AutoAccount | null
  ): Promise<Campaign> {
    const account = knownAccount ?? await this.supabase.getAccount(accountId).catch(() => null)
    const content = String(sourceCampaign.extraSettings?.postBumpContent || '').trim()
    const rateLimitMinutes = this.normalizeRateLimitMinutes(account?.rateLimitMinutes)
    const actionLimits: CampaignActionLimitSettings = {
      // Nghỉ giữa hai comment (anh chốt 18/11/2026): trước là 0 giây, nhiều lượt đến hạn cùng lúc thì Facebook báo giới hạn
      // tần suất comment (FB03) và chiến dịch up tin dừng (28 lần / 16 chiến dịch trong 8 ngày tới 18/11).
      sleepBetweenActions: POST_BUMP_SLEEP_BETWEEN_COMMENTS_SECONDS,
      enabledActionCodes: ['fb_comment'],
      dailyLimit: 1000,
      rateLimitCount: 1000,
      rateLimitMinutes,
      byActionCode: {
        fb_comment: {
          dailyLimit: 1000,
          rateLimitCount: 1000,
          rateLimitMinutes
        }
      }
    }

    const created = await this.supabase.createCampaign({
      name: `${POST_BUMP_TARGET_NAME_PREFIX}${sourceCampaign.name}${account?.name ? ` - ${account.name}` : ''}`,
      actionId: COMMENT_SEEDING_POST_ACTION_ID,
      accountId,
      status: 'chờ xử lý',
      schedule: (await this.getDatabaseBusinessNow()).toISOString(),
      scheduleType: 'daily',
      scheduleEndDate: null,
      dailyStopTime: null,
      continueNextDay: true,
      // Không làm mới data: lượt up tin đã xong không chạy lại (khách đổi sang lịch tuần thì bảo trì từng đặt lại mọi bài cũ về
      // "chờ xử lý" và comment lại 3–4 lần, anh chốt 18/11/2026).
      refreshData: false,
      content,
      extraSettings: {
        enableComment: true,
        commentContent: content,
        commentCount: 1,
        postsPerTarget: 1,
        enablePostLike: false,
        actionLimits
      },
      images: []
    })

    await this.logCampaignProgress(created, `✅ Đã tạo chiến dịch up tin "${created.name}"`)
    return created
  }

  private async refreshPostBumpTargetCampaignSchedule(campaignId: number): Promise<void> {
    const targetCampaign = await this.supabase.getCampaign(campaignId)
    if (!targetCampaign) return

    const nextSchedule = await this.getNextPendingInputSchedule(campaignId)
    if (!nextSchedule) return

    const updates: Partial<Campaign> = {
      schedule: nextSchedule.toISOString()
    }
    if (targetCampaign.status === 'hoàn thành') {
      updates.status = 'chờ xử lý'
      updates.note = null
    }

    await this.updateCampaignAndBroadcast(campaignId, updates)
  }

  private async getNextPendingInputSchedule(campaignId: number): Promise<Date | null> {
    const details = await this.supabase.listCampaignInputData(campaignId)
    const now = await this.getDatabaseBusinessNow()
    let earliestFuture: Date | null = null

    for (const detail of details) {
      if (detail.status !== 'chờ xử lý') continue
      if (!detail.schedule) return now

      const scheduledAt = new Date(detail.schedule)
      if (Number.isNaN(scheduledAt.getTime()) || scheduledAt.getTime() <= now.getTime()) {
        return now
      }
      if (!earliestFuture || scheduledAt.getTime() < earliestFuture.getTime()) {
        earliestFuture = scheduledAt
      }
    }

    return earliestFuture
  }

  private normalizeUidForCompare(uid: string): string {
    return String(uid || '').trim().replace(/\/+$/g, '').toLowerCase()
  }

  private normalizePostLinkForCompare(link: string): string {
    const raw = this.cleanPostLinkForStorage(link)
    if (!raw) return ''
    try {
      const url = new URL(raw, 'https://www.facebook.com')
      if (/^(m|mbasic|mobile)\.facebook\.com$/i.test(url.hostname)) {
        url.hostname = 'www.facebook.com'
      }
      url.hash = ''
      for (const key of Array.from(url.searchParams.keys())) {
        if (key.startsWith('__') || key === 'mibextid' || key === 'ref' || key === 'locale') {
          url.searchParams.delete(key)
        }
      }
      return url.toString().replace(/\/+$/g, '').toLowerCase()
    } catch {
      return raw.replace(/\/+$/g, '').toLowerCase()
    }
  }

  private cleanPostLinkForStorage(link: string): string {
    const raw = String(link || '').trim()
    if (!raw) return ''
    try {
      const url = new URL(raw, 'https://www.facebook.com')
      if (/^(m|mbasic|mobile)\.facebook\.com$/i.test(url.hostname)) {
        url.hostname = 'www.facebook.com'
      }
      url.hash = ''
      for (const key of Array.from(url.searchParams.keys())) {
        if (
          key.startsWith('__') ||
          key === 'mibextid' ||
          key === 'ref' ||
          key === 'locale' ||
          key === 'comment_id' ||
          key === 'reply_comment_id'
        ) {
          url.searchParams.delete(key)
        }
      }
      return url.toString()
    } catch {
      return raw
    }
  }

  private formatOrdinalPost(position: number): string {
    return position === 1 ? 'bài đầu tiên' : `bài thứ ${position}`
  }

  private getGroupPostSubStatusCode(isPending: boolean, pendingCheckConclusive: boolean): string | null {
    // Display the existing detector's conclusion; do not add a new DOM check
    // or infer approval when that detector did not reach a conclusion.
    if (isPending) return 'campaign_detail_post_pending'
    return pendingCheckConclusive ? 'campaign_detail_post_approved' : null
  }

  private formatGroupPendingProgressLog(isPending: boolean, pendingCheckConclusive: boolean): string {
    if (isPending) return '⏳ Group cần duyệt bài'
    return pendingCheckConclusive
      ? '✅ Group không cần duyệt bài'
      : '⚠️ Chưa xác định được trạng thái duyệt bài'
  }

  private async syncGroupPostContactStatus(
    accountId: number,
    detail: CampaignInputData | null,
    requiresPostApproval: boolean | undefined
  ): Promise<void> {
    if (!detail?.uid) return
    try {
      await this.supabase.upsertGroupPostContactStatus({
        accountId,
        targetUrl: detail.uid,
        targetName: detail.name,
        requiresPostApproval
      })
    } catch (err) {
      console.error('Failed to sync group contact status:', err)
    }
  }

  private async recoverStuckCampaignInputData(campaignId: number, errMsg: string): Promise<void> {
    try {
      const details = await this.supabase.listCampaignInputData(campaignId)
      for (const d of details) {
        if (d.status === 'đang chạy') {
          // campaign_input_data enum không có 'lỗi' — flag bằng 'hoàn thành' + note
          await this.supabase.updateCampaignInputData(d.id, {
            status: 'hoàn thành',
            note: errMsg === ZALO_RUNTIME_HANDOFF_UNCERTAIN_NOTE || errMsg === ZALO_RUNTIME_SHUTDOWN_UNCERTAIN_NOTE
              ? errMsg
              : `Dừng đột ngột: ${errMsg}`
          })
        }
      }
    } catch (recoverErr) {
      console.error('Failed to recover stuck campaign input data:', recoverErr)
    }
  }

  private sendLog(
    message: string,
    action?: CampaignLogAction,
    context: Pick<CampaignLogEntry, 'accountId' | 'accountName' | 'campaignId' | 'campaignName'> = {}
  ): void {
    const entry: CampaignSchedulerLogEntry = {
      timestamp: new Date().toISOString(),
      message,
      ...context,
      ...(action ? { action } : {})
    }

    try {
      this.mainWindow.webContents.send(IPC_EVENTS.CAMPAIGN_LOG, entry)
    } catch {
      // Window may be closed
    }

    if (!this.logSink) return
    try {
      void Promise.resolve(this.logSink(entry)).catch(err => {
        console.error('Campaign scheduler log sink failed:', err)
      })
    } catch (err) {
      console.error('Campaign scheduler log sink failed:', err)
    }
  }

  private async logCampaignProgress(
    campaignOrId: number | Pick<Campaign, 'id' | 'name' | 'accountId' | 'accountName'>,
    message: string,
    options: { emitRealtime?: boolean; realtimeAction?: CampaignLogAction; realtimeMessage?: string; engine?: boolean } = {}
  ): Promise<void> {
    const campaignId = typeof campaignOrId === 'number' ? campaignOrId : campaignOrId.id
    // Engine v2 Facebook: bộ dựng dòng lịch sử đang chạy ở chế độ thu lại; câu của engine (engine: true) đi thẳng.
    const capture = options.engine === true ? undefined : this.facebookEngineProgress.get(campaignId)
    if (capture) {
      const { engine: _engine, ...rest } = options
      void _engine
      capture.push({ message, options: rest })
      return
    }
    let realtimeMessage = options.realtimeMessage ?? message
    let realtimeContext: Pick<CampaignLogEntry, 'accountId' | 'accountName' | 'campaignId' | 'campaignName'> = {
      campaignId,
      ...(typeof campaignOrId === 'number' ? {} : {
        accountId: campaignOrId.accountId,
        accountName: campaignOrId.accountName,
        campaignName: campaignOrId.name
      })
    }
    try {
      const updated = await this.supabase.appendCampaignLog(campaignId, message)
      // Server state notifications belong to committed runtime transitions.
      // Progress logs must not make every Web client reload its campaign page.
      if (this.runtimeTarget !== 'server') {
        try { this.mainWindow.webContents.send(IPC_EVENTS.CAMPAIGN_LOG_UPDATED, { id: campaignId }) } catch { /* Window closed. */ }
      }
      realtimeContext = {
        accountId: updated.accountId,
        accountName: updated.accountName,
        campaignId: updated.id,
        campaignName: updated.name
      }
    } catch (err) {
      console.error('Failed append campaign progress log:', err)
    }
    if (options.emitRealtime !== false) {
      realtimeMessage = formatCampaignLogMessage(realtimeMessage, realtimeContext)
      this.sendLog(realtimeMessage, options.realtimeAction, realtimeContext)
    }
  }

  private async getAutomationPage(account: AutoAccount, campaignId?: number): Promise<AutomationPageRef> {
    await this.proxyRuntime?.prepareAccountSession(account)
    this.selectAutomationBrowser(account.id, campaignId)
    return {
      page: this.backgroundPages.getOrCreate(account.id, account.flatformType),
      source: 'background'
    }
  }

  private normalizeZaloTarget(phone: string, user: ZaloFoundUser, isFriend?: boolean): ZaloResolvedTarget {
    return {
      uid: user.uid,
      phone,
      globalId: this.firstNonEmptyString(user.globalId, user.raw?.globalId, user.raw?.global_id) || undefined,
      displayName: user.displayName || user.originalName || '',
      originalName: user.originalName || user.displayName || '',
      gender: user.gender ?? null,
      isFriend,
      raw: { ...user.raw, profileAvatar: user.avatar || null }
    }
  }

  private getCachedZaloMessageOptOutTarget(
    campaign: Campaign,
    inputData?: Record<string, unknown> | null
  ): ZaloResolvedTarget | null {
    const inputDataId = Number(inputData?.id)
    if (!Number.isFinite(inputDataId) || inputDataId <= 0) return null
    return this.zaloMessageOptOutContexts.get(
      this.zaloMessageOptOutContextKey(campaign.id, inputDataId)
    )?.target ?? null
  }

  private normalizeZaloTargetFromInputData(
    uid: string,
    targetName?: string,
    inputData?: Record<string, unknown>,
    raw?: Record<string, unknown>,
    isFriend = true
  ): ZaloResolvedTarget {
    const input = inputData || {}
    const displayName = this.firstNonEmptyString(targetName, input.name, uid)
    return {
      uid,
      phone: this.firstNonEmptyString(input.phone),
      displayName,
      originalName: this.firstNonEmptyString(input.originalName, input.zaloName, input.zalo_name) || undefined,
      gender: null,
      isFriend,
      raw: {
        ...(raw || {}),
        inputData: input
      }
    }
  }

  private mergeZaloFriendProfileTarget(target: ZaloResolvedTarget, profile: ZaloFoundUser | null): ZaloResolvedTarget {
    if (!profile) return target
    const displayName = this.firstNonEmptyString(profile.displayName, target.displayName)
    const originalName = this.firstNonEmptyString(
      profile.raw?.zaloName,
      profile.raw?.zalo_name,
      profile.originalName
    )
    return {
      ...target,
      phone: this.firstNonEmptyString(profile.phone, profile.raw?.phoneNumber, profile.raw?.phone, target.phone),
      globalId: this.firstNonEmptyString(profile.globalId, profile.raw?.globalId, profile.raw?.global_id, target.globalId) || undefined,
      displayName,
      originalName: originalName || undefined,
      gender: profile.gender ?? null,
      raw: {
        ...(target.raw || {}),
        profileUid: profile.uid,
        profileAvatar: profile.avatar || null,
        profile: profile.raw
      }
    }
  }

  private async resolveZaloFriendMessageTarget(account: AutoAccount, target: ZaloResolvedTarget): Promise<ZaloResolvedTarget> {
    if (!this.zaloRuntime || !target.uid) return target
    try {
      const profile = await this.zaloRuntime.getUserProfile(account.id, target.uid)
      return this.mergeZaloFriendProfileTarget(target, profile)
    } catch (err) {
      this.sendExclusionProfileErrors.set(target, err)
      console.warn('[CampaignScheduler] Failed to get Zalo friend profile before message send:', {
        accountId: account.id,
        targetUid: target.uid,
        message: this.getZaloErrorMessage(err)
      })
      return target
    }
  }

  private getZaloErrorMessage(err: unknown): string {
    if (err instanceof Error) return String(err.message || '').trim()
    const message = (err as any)?.message
    if (message !== undefined && message !== null) return String(message).trim()
    return String(err || '').trim()
  }

  private getZaloErrorCode(err: unknown): string | null {
    if (err instanceof ZaloApiError && err.code !== null && err.code !== undefined) {
      return String(err.code)
    }
    const code = (err as any)?.code
    return code === null || code === undefined || String(code).trim() === ''
      ? null
      : String(code).trim()
  }

  private buildZaloFallbackErrorLog(actionName: string, rawMessage: string, zaloCode: string | null): string {
    const message = String(rawMessage || '').trim() || 'Lỗi Zalo chưa xác định'
    const suffix = zaloCode ? ` (mã Zalo: ${zaloCode})` : ''
    return `${actionName || 'Thao tác Zalo'} thất bại: ${message}${suffix}`
  }

  private normalizeZaloDetailStatus(value: string | null | undefined): string | null {
    const trimmed = String(value || '').trim()
    if (!trimmed) return null
    const lower = trimmed.toLocaleLowerCase('vi-VN')
    if (lower === 'thất bại') return 'thất bại'
    if (lower === 'lỗi') return 'lỗi'
    if (lower === 'thành công') return 'thành công'
    return trimmed
  }

  private async getZaloPolicyByErrorCode(
    errorCode: string | null,
    actionCode?: string | null
  ): Promise<AutoErrorPolicy | null> {
    if (errorCode) {
      const mapped = await this.supabase.getZaloErrorPolicyByCode(errorCode, actionCode)
      if (mapped) return mapped
    }
    return this.supabase.getErrorPolicy(ZALO_API_BUSINESS_FAILED_ERROR_CODE)
  }

  private async getZaloNotFoundPolicy(campaignId: number): Promise<AutoErrorPolicy | null> {
    return this.runCampaignErrorPolicy(campaignId, () => this.supabase.getErrorPolicy(ZALO_USER_NOT_FOUND_ERROR_CODE))
  }

  private renderZaloPolicyLog(
    policy: AutoErrorPolicy | null,
    rawMessage: string,
    replacements: Record<string, string | undefined>,
    zaloCode: string | null = null
  ): string {
    if (policy?.errorCode === ZALO_API_BUSINESS_FAILED_ERROR_CODE) {
      return this.buildZaloFallbackErrorLog(replacements.actionName || replacements.action || '', rawMessage, zaloCode)
    }

    const rendered = policy
      ? this.renderPolicyMessage(policy.notiRunningProcess || policy.notiCampaign, {
        ...replacements,
        message: rawMessage,
        x: rawMessage
      })
      : ''
    return rendered || rawMessage || policy?.errorName || this.buildZaloFallbackErrorLog(replacements.actionName || replacements.action || '', '', zaloCode)
  }

  private renderZaloPolicyCampaignNote(
    policy: AutoErrorPolicy | null,
    rawMessage: string,
    replacements: Record<string, string | undefined>,
    fallbackLog: string
  ): string {
    if (!policy) return fallbackLog

    const disableMinutes = policy.disableActionMode !== 'days_at_time' && policy.timeDisableActions && policy.timeDisableActions > 0
      ? String(policy.timeDisableActions)
      : undefined
    return this.renderPolicyMessage(policy.notiCampaign || policy.notiRunningProcess, {
      ...replacements,
      message: rawMessage,
      x: disableMinutes || rawMessage,
      t: disableMinutes
    }) || fallbackLog
  }

  private async applyZaloPolicySideEffects(
    account: AutoAccount,
    campaign: Campaign,
    policy: AutoErrorPolicy | null,
    messages: { runningProcess: string; campaign: string }
  ): Promise<{ stopAfterTarget: boolean }> {
    return this.runCampaignErrorPolicy(campaign.id, async () => {
      let stopAfterTarget = false
      if (!policy) return { stopAfterTarget }
      this.throwIfZaloRuntimeStopping(campaign.id)

      if (policy.updateLoginStatus) {
        await this.updateErrorPolicyAccount(account, campaign, { loginStatus: policy.updateLoginStatus })
        this.throwIfZaloRuntimeStopping(campaign.id)
        this.zaloRuntime?.invalidateAccount(account.id)
        stopAfterTarget = true
      }
      if (policy.updateStatusAccount) {
        await this.updateErrorPolicyAccount(account, campaign, { status: policy.updateStatusAccount })
        this.throwIfZaloRuntimeStopping(campaign.id)
        stopAfterTarget = true
      }
      if (policy.disableActionCodes.length > 0) {
        await this.supabase.disableAccountActions(account.id, policy.disableActionCodes, policy.timeDisableActions, {
          errorCode: policy.errorCode,
          reason: messages.campaign,
          ...await this.resolvePolicyActionDisableContext(policy)
        })
        try { this.mainWindow.webContents.send(IPC_EVENTS.ACCOUNT_STATUS_UPDATED) } catch {}
        this.throwIfZaloRuntimeStopping(campaign.id)
        stopAfterTarget = true
      }
      if (policy.updateStatusCampaign) {
        await this.updateErrorPolicyCampaign(campaign, {
          status: policy.updateStatusCampaign,
          note: messages.campaign
        })
        this.throwIfZaloRuntimeStopping(campaign.id)
        stopAfterTarget = true
      }

      return { stopAfterTarget }
    })
  }

  private getZaloApiName(actionCode: string): string {
    switch (actionCode) {
      case 'zalo_find_phone_user':
        return 'findUser'
      case 'zalo_message_friend':
      case 'zalo_message_group':
      case 'zalo_message_stranger':
        return 'sendMessage'
      case 'zalo_add_friend':
        return 'sendFriendRequest'
      case 'zalo_cancel_sent_friend_request':
        return 'undoFriendRequest'
      case 'zalo_add_group_member':
        return 'addUserToGroup'
      case 'zalo_join_group_link':
        return 'joinGroupLink'
      case 'zalo_tag_contact':
        return 'updateLabels'
      case 'zalo_change_alias':
        return 'changeFriendAlias'
      default:
        return actionCode || 'unknown'
    }
  }

  /**
   * These actions enrich a target after the workflow's main outcome. Their
   * result is still persisted, but it must not change the campaign's
   * consecutive-bad-target safety counter in either direction.
   */
  private isAuxiliaryZaloTargetAction(actionCode: string): boolean {
    return actionCode === 'zalo_tag_contact' || actionCode === 'zalo_change_alias'
  }

  private shouldCountZaloActionTowardBadTarget(
    actionCode: string,
    policy: AutoErrorPolicy | null
  ): boolean {
    return !this.isAuxiliaryZaloTargetAction(actionCode) && (policy?.countsTowardBadTarget ?? true)
  }

  private getZaloTargetPayload(data: Record<string, unknown>): Record<string, unknown> {
    const target = data.target
    if (target && typeof target === 'object' && !Array.isArray(target)) {
      return target as Record<string, unknown>
    }
    const phone = String(data.phone || '').trim()
    return phone ? { phone } : {}
  }

  private getZaloRequestPayload(actionCode: string, data: Record<string, unknown>): Record<string, unknown> {
    const { target: _target, ...rest } = data
    return {
      actionCode,
      ...rest
    }
  }

  private async logZaloApiError(input: {
    account: AutoAccount
    campaign: Campaign
    err: unknown
    actionCode: string
    actionName: string
    apiName?: string
    data: Record<string, unknown>
    zaloCode: string | null
    rawMessage: string
    policy: AutoErrorPolicy | null
    detailStatus: string | null
  }): Promise<void> {
    try {
      await this.supabase.createZaloApiErrorLog({
        staffId: input.campaign.staffId ?? input.account.staffId ?? null,
        organizationId: input.campaign.organizationId ?? input.account.organizationId ?? null,
        accountId: input.account.id,
        campaignId: input.campaign.id,
        campaignInputDataId: Number((input.data.inputData as Record<string, unknown> | undefined)?.id) || undefined,
        actionCode: input.actionCode,
        actionName: input.actionName,
        apiName: input.apiName || this.getZaloApiName(input.actionCode),
        zaloErrorCode: input.zaloCode,
        zaloErrorMessage: input.rawMessage || null,
        normalizedErrorCode: input.policy?.errorCode || null,
        detailStatus: input.detailStatus,
        requestPayload: this.getZaloRequestPayload(input.actionCode, input.data),
        targetPayload: this.getZaloTargetPayload(input.data),
        rawError: input.err
      })
    } catch (err) {
      console.warn('[ZaloRuntime] Failed to log raw Zalo API error:', {
        accountId: input.account.id,
        campaignId: input.campaign.id,
        actionCode: input.actionCode,
        message: err instanceof Error ? err.message : String(err)
      })
    }
  }

  private async logCaughtZaloApiError(input: {
    account: AutoAccount
    campaign: Campaign
    err: unknown
    actionCode: string
    actionName: string
    apiName?: string
    data?: Record<string, unknown>
    detailStatus?: string | null
  }): Promise<void> {
    return this.runCampaignErrorPolicy(input.campaign.id, async () => {
      const rawMessage = this.getZaloErrorMessage(input.err)
      const zaloCode = this.getZaloErrorCode(input.err)
      const policy = await this.getZaloPolicyByErrorCode(zaloCode, input.actionCode)
      await this.logZaloApiError({
        account: input.account,
        campaign: input.campaign,
        err: input.err,
        actionCode: input.actionCode,
        actionName: input.actionName,
        apiName: input.apiName,
        data: input.data || {},
        zaloCode,
        rawMessage,
        policy,
        detailStatus: input.detailStatus ?? this.normalizeZaloDetailStatus(policy?.detailStatus)
      })
    })
  }

  private async createZaloErrorDetail(
    account: AutoAccount,
    campaign: Campaign,
    err: unknown,
    actionCode: string,
    actionName: string,
    data: Record<string, unknown> = {},
    options: { policyHandling?: ZaloFailurePolicyHandling } = {}
  ): Promise<ZaloActionDetailOutput> {
    return this.runCampaignErrorPolicy(campaign.id, async () => {
      this.throwIfZaloRuntimeStopping(campaign.id)
      const rawMessage = this.getZaloErrorMessage(err)
      const zaloCode = this.getZaloErrorCode(err)
      const mediaTimeout = zaloCode === CAMPAIGN_MEDIA_TIMEOUT_CODE
      const unknownDelivery = zaloCode === 'command_result_unknown'
      const policy = await this.getZaloPolicyByErrorCode(zaloCode, actionCode)
      this.throwIfZaloRuntimeStopping(campaign.id)
      const log = this.renderZaloPolicyLog(policy, rawMessage, {
        actionName,
        action: actionName,
        actionCode
      }, zaloCode)
      const pendingNote = this.renderZaloPolicyCampaignNote(policy, rawMessage, {
        actionName,
        action: actionName,
        actionCode
      }, log)
      const policyHandling = options.policyHandling ?? 'full'
      // A mixed forward batch can contain one target failure among successful
      // targets. Keep its normalized detail/log, but only the first batch-level
      // failure may mutate account/campaign state.
      const sideEffects = policyHandling !== 'full'
        ? { stopAfterTarget: false }
        : await this.applyZaloPolicySideEffects(account, campaign, policy, {
          runningProcess: log,
          campaign: pendingNote
        })
      this.throwIfZaloRuntimeStopping(campaign.id)
      const detailStatus = this.normalizeZaloDetailStatus(policy?.detailStatus)
        || (policyHandling === 'target-only' ? 'thất bại' : null)
      await this.logZaloApiError({
        account,
        campaign,
        err,
        actionCode,
        actionName,
        data,
        zaloCode,
        rawMessage,
        policy,
        detailStatus
      })
      this.throwIfZaloRuntimeStopping(campaign.id)
      const detail: ZaloActionDetailOutput = {
        createDetail: Boolean(detailStatus),
        actionCode,
        actionName,
        status: detailStatus || undefined,
        errorCode: policy?.errorCode || null,
        handledErrorCode: policy?.errorCode || undefined,
        log,
        countsTowardLimit: policy?.countsTowardLimit ?? true,
        countsTowardBadTarget: policyHandling === 'target-only'
          ? false
          : this.shouldCountZaloActionTowardBadTarget(actionCode, policy),
        resetInputToPending: !detailStatus && !mediaTimeout && !unknownDelivery,
        preventInputRetry: mediaTimeout || unknownDelivery,
        stopRemainingActions: mediaTimeout || unknownDelivery,
        pendingNote,
        stopAfterTarget: sideEffects.stopAfterTarget || unknownDelivery,
        data: {
          ...data,
          error: rawMessage || undefined,
          zalo: {
            code: zaloCode,
            message: rawMessage,
            policyErrorCode: policy?.errorCode || null
          }
        }
      }
      return detail
    })
  }

  private async createZaloPolicyDetailFromCode(
    account: AutoAccount,
    campaign: Campaign,
    policy: AutoErrorPolicy | null,
    rawMessage: string,
    actionCode: string,
    actionName: string,
    zaloCode: string | null,
    data: Record<string, unknown> = {},
    options: { policyHandling?: ZaloFailurePolicyHandling } = {}
  ): Promise<ZaloActionDetailOutput> {
    return this.runCampaignErrorPolicy(campaign.id, async () => {
      this.throwIfZaloRuntimeStopping(campaign.id)
      const log = this.renderZaloPolicyLog(policy, rawMessage, {
        actionName,
        action: actionName,
        actionCode
      }, zaloCode)
      const pendingNote = this.renderZaloPolicyCampaignNote(policy, rawMessage, {
        actionName,
        action: actionName,
        actionCode
      }, log)
      const policyHandling = options.policyHandling ?? 'full'
      const sideEffects = policyHandling !== 'full'
        ? { stopAfterTarget: false }
        : await this.applyZaloPolicySideEffects(account, campaign, policy, {
          runningProcess: log,
          campaign: pendingNote
        })
      this.throwIfZaloRuntimeStopping(campaign.id)
      const detailStatus = this.normalizeZaloDetailStatus(policy?.detailStatus)
        || (policyHandling === 'target-only' ? 'thất bại' : null)
      return {
        createDetail: Boolean(detailStatus),
        actionCode,
        actionName,
        status: detailStatus || undefined,
        errorCode: policy?.errorCode || null,
        handledErrorCode: policy?.errorCode || undefined,
        log,
        countsTowardLimit: policy?.countsTowardLimit ?? true,
        countsTowardBadTarget: policyHandling === 'target-only'
          ? false
          : this.shouldCountZaloActionTowardBadTarget(actionCode, policy),
        resetInputToPending: !detailStatus,
        pendingNote,
        stopAfterTarget: sideEffects.stopAfterTarget,
        data: {
          ...data,
          error: rawMessage || undefined,
          zalo: {
            code: zaloCode,
            message: rawMessage,
            policyErrorCode: policy?.errorCode || null
          }
        }
      }
    })
  }

  private createZaloSuccessDetail(input: {
    actionCode: string
    actionName: string
    status?: string
    log: string
    data?: Record<string, unknown>
    countsTowardLimit?: boolean
  }): ZaloActionDetailOutput {
    const status = input.status || 'thành công'
    const commitsDelivery = status === 'thành công' && [
      'zalo_message_stranger',
      'zalo_message_friend',
      'zalo_message_group'
    ].includes(input.actionCode)
    return {
      createDetail: true,
      actionCode: input.actionCode,
      actionName: input.actionName,
      status,
      log: input.log,
      data: input.data || {},
      countsTowardLimit: input.countsTowardLimit ?? true,
      countsTowardBadTarget: !this.isAuxiliaryZaloTargetAction(input.actionCode),
      ...(commitsDelivery ? { deliveryCommitted: true } : {})
    }
  }

  private getZaloTargetLabel(target: ZaloResolvedTarget | null | undefined): string {
    return target?.displayName || target?.originalName || target?.phone || target?.uid || 'target'
  }

  private templateUsesDatabaseDate(template: string | undefined | null): boolean {
    return /#\{(?:TODAY|TOMORROW|YESTERDAY)\([^}]*\)\}/.test(String(template || ''))
  }

  private async getTemplateBusinessNow(
    ...templates: Array<string | undefined | null>
  ): Promise<Date | undefined> {
    return templates.some(template => this.templateUsesDatabaseDate(template))
      ? await this.getDatabaseBusinessNow()
      : undefined
  }

  private renderZaloTemplate(
    template: string | undefined | null,
    inputData: Record<string, unknown> | undefined,
    target?: ZaloResolvedTarget | null,
    formatted = false,
    businessNow?: Date,
    optOut?: { linkId: string | null; enabled: boolean; state: StopMessagesRenderState },
    nameSource?: CampaignNameSource
  ): string {
    if (formatted) {
      return transformFormattedContentText(
        template,
        text => this.renderZaloTemplateText(text, inputData, target, businessNow, optOut, nameSource)
      )
    }
    return this.renderZaloTemplateText(template, inputData, target, businessNow, optOut, nameSource)
  }

  private renderZaloTemplateText(
    template: string | undefined | null,
    inputData: Record<string, unknown> | undefined,
    target?: ZaloResolvedTarget | null,
    businessNow?: Date,
    optOut?: { linkId: string | null; enabled: boolean; state: StopMessagesRenderState },
    nameSource?: CampaignNameSource
  ): string {
    return renderCampaignTemplateText(template, inputData, target, businessNow, {
      spin: text => this.renderSpinContent(text),
      phone: (...values) => this.firstNormalizedVietnamMobilePhone(...values),
      ...(optOut ? { afterSpin: (text: string) => replaceStopMessagesLink(text, optOut.linkId, optOut.enabled, optOut.state) } : {}),
      // Biến Tên / Họ / Tên đệm: theo SĐT lấy tên trong file trước, theo UID lấy tên Zalo trước (docs/NAME_PERSONALIZATION_PLAN.md mục 2.2).
      ...(nameSource ? { nameSource } : {})
    })
  }

  private async prepareZaloOutgoingContent(
    account: AutoAccount, campaign: Campaign, actionCode: string,
    options: ZaloSendPhoneMessageOptions | ZaloSendDirectMessageOptions,
    target: ZaloResolvedTarget, metadata?: BlockRuntimeMetadata
  ): Promise<{ content: ZaloOutgoingText; media: string[] }> {
    if (!this.campaignContentPreparationRuns.has(campaign.id)) {
      return { content: await this.buildZaloOutgoingMessage(account, campaign, options.message, options.inputData, target, metadata),
        media: (options.attachments || []).map(item => String(item || '').trim()).filter(Boolean) }
    }
    this.throwIfZaloRuntimeStopping(campaign.id)
    return this.prepareSelectedCampaignContent(account, campaign, actionCode,
      Number(metadata?.campaignInputDataId ?? options.inputData?.id) || null, async variant => ({
        content: await this.buildZaloOutgoingMessage(account, campaign, variant.content, options.inputData, target, metadata),
        media: variant.media
      }))
  }

  private async buildZaloOutgoingMessage(
    account: AutoAccount,
    campaign: Campaign,
    rawMessage: string | undefined | null,
    inputData: Record<string, unknown> | undefined,
    target: ZaloResolvedTarget | null | undefined,
    metadata?: BlockRuntimeMetadata
  ): Promise<ZaloOutgoingText> {
    const formatted = this.isFormattedContentCampaign(campaign)
    const businessNow = await this.getTemplateBusinessNow(rawMessage)
    const inputDataId = Number(metadata?.campaignInputDataId ?? inputData?.id)
    const linkId = this.zaloMessageOptOutContexts.get(
      this.zaloMessageOptOutContextKey(campaign.id, inputDataId)
    )?.linkId ?? null
    const enabled = ZALO_MESSAGE_OPT_OUT_ACTION_IDS.has(campaign.actionId) &&
      campaign.extraSettings?.zaloOptOutLinkEnabled === true &&
      campaign.extraSettings?.zaloMessageSendMode !== ZALO_MESSAGE_SEND_MODE_SHARE
    const state: StopMessagesRenderState = { hasToken: false }
    const rendered = this.renderZaloTemplate(rawMessage, inputData, target, formatted, businessNow, { linkId, enabled, state },
      zaloCampaignNameSource(campaign.actionId))
    const message = appendStopMessagesFooter(
      formatted ? convertHtmlToZaloMessage(rendered) : rendered, linkId, enabled, state.hasToken
    )
    return typeof message === 'string'
      ? this.rewriteZaloMessageForRun(account, campaign, message, metadata)
      : message
  }

  private async logZaloAiRewriteRunEvent(
    account: AutoAccount,
    campaign: Campaign,
    metadata: BlockRuntimeMetadata | undefined,
    status: 'success' | 'warning',
    message: string,
    debugData?: Record<string, unknown>
  ): Promise<void> {
    if (!metadata?.runId && !metadata?.runStepId) return

    try {
      await campaignRunEventRepo.createCampaignRunEvents([{
        campaignId: metadata.campaignId ?? campaign.id,
        campaignActionId: campaign.actionId,
        campaignInputId: metadata.campaignInputId ?? null,
        campaignInputDataId: metadata.campaignInputDataId ?? null,
        accountId: metadata.accountId ?? account.id,
        runId: metadata.runId ?? null,
        runStepId: metadata.runStepId ?? null,
        nodeId: metadata.nodeId ?? null,
        blockId: metadata.blockId ?? null,
        blockName: metadata.blockName ?? null,
        eventType: 'zalo_ai_rewrite',
        eventName: status === 'success' ? 'zalo_ai_rewrite_success' : 'zalo_ai_rewrite_fallback',
        targetType: 'zalo',
        status,
        isUserVisible: false,
        message,
        debugData
      }])
    } catch (err) {
      console.warn('[CampaignScheduler] failed to log Zalo AI rewrite event', {
        campaignId: campaign.id,
        accountId: account.id,
        error: err instanceof Error ? err.message : String(err)
      })
    }
  }

  private async rewriteZaloMessageForRun(
    account: AutoAccount,
    campaign: Campaign,
    renderedMessage: string,
    metadata?: BlockRuntimeMetadata
  ): Promise<string> {
    const original = String(renderedMessage || '')
    const content = original.trim()
    if (campaign.extraSettings?.rewriteContentEachRun !== true || !content) {
      return original
    }

    try {
      const result = await callAiUsing(ZALO_MESSAGE_REWRITE_AI_CODE, {
        content,
        question: content,
        source: 'aka_agent'
      }, {
        organizationId: campaign.organizationId ?? account.organizationId ?? metadata?.organizationId ?? null,
        accountId: metadata?.accountId ?? account.id,
        campaignId: metadata?.campaignId ?? campaign.id,
        campaignInputId: metadata?.campaignInputId,
        campaignInputDataId: metadata?.campaignInputDataId,
        workflowId: metadata?.workflowId,
        runId: metadata?.runId,
        runStepId: metadata?.runStepId,
        nodeId: metadata?.nodeId,
        blockId: metadata?.blockId,
        blockName: metadata?.blockName ?? 'zalo_send_message'
      })

      const rewritten = this.stripAiCodeFence(result.content)
      if (result.ok && rewritten) {
        await this.logZaloAiRewriteRunEvent(
          account,
          campaign,
          metadata,
          'success',
          'Đã viết lại nội dung bằng AI'
        )
        return rewritten
      }

      throw new Error(result.error || 'AI trả về nội dung không hợp lệ.')
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err)
      const fallbackLog = `AI viết lại nội dung lỗi, dùng nội dung gốc: ${message}`
      console.warn('[CampaignScheduler] Zalo AI rewrite failed, using original content', {
        campaignId: campaign.id,
        accountId: account.id,
        campaignInputDataId: metadata?.campaignInputDataId ?? null,
        blockName: metadata?.blockName ?? null,
        message
      })
      await this.logZaloAiRewriteRunEvent(account, campaign, metadata, 'warning', fallbackLog, {
        error: message
      })
      await this.logCampaignProgress(campaign, `⚠️ ${fallbackLog}`).catch(logErr => {
        console.warn('[CampaignScheduler] failed to log Zalo AI rewrite fallback', {
          campaignId: campaign.id,
          accountId: account.id,
          error: logErr instanceof Error ? logErr.message : String(logErr)
        })
      })
      return original
    }
  }

  private stripAiCodeFence(value: string): string {
    const text = String(value || '').trim()
    const match = text.match(/^```(?:text|txt)?\s*([\s\S]*?)\s*```$/i)
    return match ? match[1].trim() : text
  }

  private async rewriteEmailPlainTextBodyForRun(
    account: AutoAccount,
    campaign: Campaign,
    options: EmailSendMessageOptions,
    renderedBody: string
  ): Promise<string> {
    const body = String(renderedBody || '')
    if (options.isHtml === true || campaign.extraSettings?.rewriteContentEachRun !== true || !body.trim()) {
      return body
    }

    try {
      const result = await callAiUsing('app_ai_rewrite_content', { content: body }, {
        organizationId: campaign.organizationId ?? account.organizationId ?? null,
        accountId: account.id,
        campaignId: campaign.id,
        campaignInputDataId: Number(options.inputData?.id) || undefined,
        blockName: 'email_send_message'
      })
      const rewritten = this.stripAiCodeFence(result.content)
      if (result.ok && rewritten) return rewritten

      console.warn('[CampaignScheduler] Email AI rewrite failed, using original body', {
        campaignId: campaign.id,
        accountId: account.id,
        inputDataId: Number(options.inputData?.id) || null,
        error: result.error || 'empty_ai_content'
      })
    } catch (err) {
      console.warn('[CampaignScheduler] Email AI rewrite threw, using original body', {
        campaignId: campaign.id,
        accountId: account.id,
        inputDataId: Number(options.inputData?.id) || null,
        error: err instanceof Error ? err.message : String(err)
      })
    }

    return body
  }

  private async zaloFindPhoneUser(
    account: AutoAccount,
    campaign: Campaign,
    options: ZaloFindPhoneUserOptions
  ): Promise<ZaloActionHelperResult> {
    if (!this.zaloRuntime) throw new Error('Zalo runtime chưa sẵn sàng')
    const phone = String(options.phone || '').trim()
    if (!phone) {
      const detail = await this.createZaloPolicyDetailFromCode(
        account,
        campaign,
        await this.supabase.getZaloErrorPolicyByCode('114'),
        'SĐT Zalo không hợp lệ',
        'zalo_find_phone_user',
        'Tìm SĐT',
        '114',
        { phone }
      )
      return { ok: false, detail }
    }

    try {
      const cachedTarget = this.getCachedZaloMessageOptOutTarget(campaign, options.inputData)
      const searchResult = cachedTarget
        ? null
        : await this.zaloRuntime.findUserByPhone(account.id, phone)
      const user = searchResult?.user || null
      const searchAttemptData = (searchResult?.attempts.length || 0) > 0
        ? { searchPhoneAttempts: searchResult!.attempts }
        : {}
      this.throwIfZaloRuntimeStopping(campaign.id)
      if (!user && !cachedTarget) {
        const policy = await this.getZaloNotFoundPolicy(campaign.id)
        const detail = await this.createZaloPolicyDetailFromCode(
          account,
          campaign,
          policy,
          'Không tồn tại',
          'zalo_find_phone_user',
          'Tìm SĐT',
          '216',
          { phone, ...searchAttemptData }
        )
        return { ok: true, zaloTarget: null, detail }
      }

      const target = cachedTarget || this.normalizeZaloTarget(phone, user!)
      if (user) await this.upsertZaloFoundUserContact(account, user, campaign.actionId)
      else await this.upsertZaloResolvedProfileTarget(account, target, campaign.actionId)
      this.throwIfZaloRuntimeStopping(campaign.id)
      const inputDataId = Number((options.inputData as Record<string, unknown> | undefined)?.id)
      // Both direct and Data Group inputs retain the resolved information;
      // the repository and DB keep the original phone target/key intact.
      if (Number.isFinite(inputDataId) && inputDataId > 0) {
        const nextName = target.displayName || target.originalName || ''
        await this.supabase.updateCampaignInputData(inputDataId, {
          name: nextName || undefined,
          uid: target.uid
        })
      }
      const log = `Đã tìm thấy SĐT ${phone}: ${this.getZaloTargetLabel(target)}`
      const successDetail = this.createZaloSuccessDetail({
        actionCode: 'zalo_find_phone_user',
        actionName: 'Tìm SĐT',
        log,
        data: { phone, target, ...searchAttemptData }
      })
      if (campaign.actionId === ZALO_MESSAGE_PHONE_ACTION_ID && Number.isFinite(inputDataId) && inputDataId > 0) {
        const context = this.zaloMessageOptOutContexts.get(
          this.zaloMessageOptOutContextKey(campaign.id, inputDataId)
        )
        if (context) {
          await this.gateResolvedPhoneMessageTarget(account, campaign, options.inputData as unknown as CampaignInputData, target, context)
          this.throwIfZaloRuntimeStopping(campaign.id)
          if (context.blocked) {
            if (context.sendExclusionRetry) {
              return {
                ok: true,
                zaloTarget: null,
                detail: { ...successDetail, resetInputToPending: true, pendingNote: context.sendExclusionRetry, stopAfterTarget: true }
              }
            }
            return {
              ok: true,
              zaloTarget: null,
              detail: { ...successDetail, optOutBlocked: true }
            }
          }
        }
      }
      await this.applyAkaBizTagsToZaloTarget(account, campaign, target, 'person', inputDataId)
      this.throwIfZaloRuntimeStopping(campaign.id)
      return {
        ok: true,
        zaloTarget: target,
        detail: successDetail
      }
    } catch (err) {
      this.throwIfZaloRuntimeStopping(campaign.id)
      return {
        ok: false,
        detail: await this.createZaloErrorDetail(account, campaign, err, 'zalo_find_phone_user', 'Tìm SĐT', { phone, inputData: options.inputData })
      }
    }
  }

  private async zaloResolveGroupMemberTarget(
    account: AutoAccount,
    campaign: Campaign,
    options: ZaloResolveGroupMemberTargetOptions
  ): Promise<ZaloActionHelperResult> {
    if (!this.zaloRuntime) throw new Error('Zalo runtime chưa sẵn sàng')
    const uid = this.firstNonEmptyString(options.targetUid, options.inputData?.uid)
    if (!uid) {
      const detail = await this.createZaloPolicyDetailFromCode(
        account,
        campaign,
        await this.supabase.getZaloErrorPolicyByCode('114'),
        'UID thành viên group Zalo không hợp lệ',
        'zalo_message_stranger',
        'Nhắn tin người lạ',
        '114',
        { uid, inputData: options.inputData }
      )
      return { ok: false, detail }
    }

    const target = this.getCachedZaloMessageOptOutTarget(campaign, options.inputData) ||
      await this.resolveZaloFriendMessageTarget(
        account,
        this.normalizeZaloTargetFromInputData(
          uid,
          options.targetName,
          options.inputData,
          { source: 'zalo_group_members' },
          false
        )
      )
    this.throwIfZaloRuntimeStopping(campaign.id)
    await this.upsertZaloResolvedProfileTarget(account, target, campaign.actionId)
    this.throwIfZaloRuntimeStopping(campaign.id)
    await this.applyAkaBizTagsToZaloTarget(account, campaign, target, 'person', Number(options.inputData?.id))

    return { ok: true, zaloTarget: target }
  }

  private async zaloResolveAddGroupMemberTarget(
    account: AutoAccount,
    campaign: Campaign,
    options: ZaloResolveAddGroupMemberTargetOptions
  ): Promise<ZaloActionHelperResult> {
    if (!this.zaloRuntime) throw new Error('Zalo runtime chưa sẵn sàng')
    const uid = this.firstNonEmptyString(options.targetUid, options.inputData?.uid)
    if (uid) {
      const target = await this.resolveZaloFriendMessageTarget(
        account,
        this.normalizeZaloTargetFromInputData(
          uid,
          options.targetName,
          options.inputData,
          { source: 'zalo_add_group_member' },
          false
        )
      )
      this.throwIfZaloRuntimeStopping(campaign.id)
      await this.upsertZaloResolvedProfileTarget(account, target, campaign.actionId)
      this.throwIfZaloRuntimeStopping(campaign.id)
      return { ok: true, zaloTarget: target }
    }

    const phone = this.firstNonEmptyString(options.phone, options.inputData?.phone)
    if (phone) {
      const limitDetail = await this.checkZaloFindPhoneUserRuntimeLimit(account, campaign, {
        phone,
        inputData: options.inputData
      })
      if (limitDetail) return { ok: false, detail: limitDetail }
      return this.zaloFindPhoneUser(account, campaign, {
        phone,
        targetName: options.targetName,
        inputData: options.inputData
      })
    }

    const actionCode = ZALO_ADD_GROUP_MEMBER_ACTION_ID
    const actionName = 'Thêm thành viên vào group'
    const detail = await this.createZaloPolicyDetailFromCode(
      account,
      campaign,
      await this.supabase.getZaloErrorPolicyByCode('114'),
      'Data cần có SĐT hoặc UID Zalo',
      actionCode,
      actionName,
      '114',
      { inputData: options.inputData }
    )
    detail.countsTowardLimit = false
    return { ok: false, detail }
  }

  private async zaloResolveRemarketingCustomerTarget(
    account: AutoAccount,
    campaign: Campaign,
    options: ZaloResolveGroupMemberTargetOptions
  ): Promise<ZaloActionHelperResult> {
    if (!this.zaloRuntime) throw new Error('Zalo runtime chưa sẵn sàng')
    const uid = this.firstNonEmptyString(options.targetUid, options.inputData?.uid)
    if (!uid) {
      const detail = await this.createZaloPolicyDetailFromCode(
        account,
        campaign,
        await this.supabase.getZaloErrorPolicyByCode('114'),
        'UID khách hàng cũ Zalo không hợp lệ',
        'zalo_message_stranger',
        'Nhắn tin người lạ',
        '114',
        { uid, inputData: options.inputData }
      )
      return { ok: false, detail }
    }

    const target = this.getCachedZaloMessageOptOutTarget(campaign, options.inputData) ||
      await this.resolveZaloFriendMessageTarget(
        account,
        this.normalizeZaloTargetFromInputData(
          uid,
          options.targetName,
          options.inputData,
          { source: 'zalo_remarketing_customers' },
          false
        )
      )
    this.throwIfZaloRuntimeStopping(campaign.id)
    await this.upsertZaloResolvedProfileTarget(account, target, campaign.actionId)
    this.throwIfZaloRuntimeStopping(campaign.id)
    await this.applyAkaBizTagsToZaloTarget(account, campaign, target, 'person', Number(options.inputData?.id))

    return { ok: true, zaloTarget: target }
  }

  private async zaloResolveFriendRecommendationTarget(
    account: AutoAccount,
    campaign: Campaign,
    options: ZaloResolveGroupMemberTargetOptions
  ): Promise<ZaloActionHelperResult> {
    if (!this.zaloRuntime) throw new Error('Zalo runtime chưa sẵn sàng')
    const uid = this.firstNonEmptyString(options.targetUid, options.inputData?.uid)
    if (!uid) {
      const detail = await this.createZaloPolicyDetailFromCode(
        account,
        campaign,
        await this.supabase.getZaloErrorPolicyByCode('114'),
        'UID đề xuất Zalo không hợp lệ',
        'zalo_message_stranger',
        'Nhắn tin người lạ',
        '114',
        { uid, inputData: options.inputData }
      )
      return { ok: false, detail }
    }

    const target = this.getCachedZaloMessageOptOutTarget(campaign, options.inputData) ||
      await this.resolveZaloFriendMessageTarget(
        account,
        this.normalizeZaloTargetFromInputData(
          uid,
          options.targetName,
          options.inputData,
          { source: 'zalo_friend_recommendations' },
          false
        )
      )
    this.throwIfZaloRuntimeStopping(campaign.id)
    await this.upsertZaloResolvedProfileTarget(account, target, campaign.actionId)
    this.throwIfZaloRuntimeStopping(campaign.id)
    await this.applyAkaBizTagsToZaloTarget(account, campaign, target, 'person', Number(options.inputData?.id))

    return { ok: true, zaloTarget: target }
  }

  private getZaloOutgoingMessageText(message: ZaloOutgoingText): string {
    return typeof message === 'string' ? message : String(message?.msg || '')
  }

  private async dispatchZaloMessage(
    accountId: number,
    threadId: string,
    isGroup: boolean,
    message: ZaloOutgoingText,
    attachments: string[]
  ): Promise<ZaloMessageDispatchResponse> {
    if (!this.zaloRuntime) throw new Error('Zalo runtime chưa sẵn sàng')
    const safeAttachments = attachments.map(item => String(item || '').trim()).filter(Boolean)
    const hasContent = this.getZaloOutgoingMessageText(message).trim().length > 0
    const isFormatted = typeof message !== 'string'
    const send = (outgoing: ZaloOutgoingText, files: string[]): Promise<ZaloMessageSendResult> => (
      isGroup
        ? this.zaloRuntime!.sendMessageToGroup(accountId, threadId, outgoing, files, true)
        : this.zaloRuntime!.sendMessageToUser(accountId, threadId, outgoing, files, true)
    )

    if (safeAttachments.length >= 2) {
      const mediaResponse = await send('', safeAttachments)
      const response: ZaloMessageDispatchResponse = {
        sequence: hasContent ? 'media_then_content' : 'media_only',
        mediaResponse
      }
      if (!hasContent) return response
      try {
        response.contentResponse = await send(message, [])
        response.contentSentAt = new Date().toISOString()
        return response
      } catch (err) {
        throw new ZaloPartialSendError('content_after_media', err, response)
      }
    }

    if (isFormatted && safeAttachments.length === 1) {
      if (!hasContent) {
        return {
          sequence: 'media_only',
          mediaResponse: await send('', safeAttachments)
        }
      }

      const contentResponse = await send(message, [])
      const response: ZaloMessageDispatchResponse = {
        sequence: 'content_then_media',
        contentSentAt: new Date().toISOString(),
        contentResponse
      }
      try {
        response.mediaResponse = await send('', safeAttachments)
        return response
      } catch (err) {
        throw new ZaloPartialSendError('media_after_content', err, response)
      }
    }

    const response = await send(message, safeAttachments)
    return {
      sequence: safeAttachments.length > 0 ? 'combined' : 'content_only',
      response,
      ...(hasContent ? { contentSentAt: new Date().toISOString() } : {})
    }
  }

  private async createZaloPartialSendDetail(
    account: AutoAccount,
    campaign: Campaign,
    err: ZaloPartialSendError,
    actionCode: string,
    actionName: string,
    data: Record<string, unknown>
  ): Promise<ZaloActionDetailOutput> {
    const detail = await this.createZaloErrorDetail(
      account,
      campaign,
      err.causeError,
      actionCode,
      actionName,
      data
    )
    return this.finalizeZaloPartialSendDetail(detail, data, {
      stage: err.stage,
      sequence: err.response.sequence === 'content_then_media' ? 'content_then_media' : 'media_then_content',
      mediaResponse: err.response.mediaResponse,
      contentResponse: err.response.contentResponse,
      error: this.getZaloErrorMessage(err.causeError),
      mediaTimeout: this.getZaloErrorCode(err.causeError) === CAMPAIGN_MEDIA_TIMEOUT_CODE
    })
  }

  private finalizeZaloPartialSendDetail(
    detail: ZaloActionDetailOutput,
    data: Record<string, unknown>,
    partialSend: ZaloPartialSendMetadata
  ): ZaloActionDetailOutput {
    const log = partialSend.stage === 'content_after_media'
      ? ZALO_PARTIAL_CONTENT_AFTER_MEDIA_LOG
      : 'Đã gửi nội dung nhưng gửi file thất bại'
    // Keep the existing policy/fallback message; partial delivery must not
    // replace it or introduce a different error-message rendering policy.
    const failureLog = detail.log?.trim() || partialSend.error.trim()
    return {
      ...detail,
      createDetail: true,
      status: 'thất bại',
      log: failureLog ? `${log}. ${failureLog}` : log,
      countsTowardLimit: true,
      countsTowardBadTarget: partialSend.mediaTimeout ? detail.countsTowardBadTarget : false,
      resetInputToPending: false,
      preventInputRetry: true,
      deliveryCommitted: true,
      pendingNote: undefined,
      data: {
        ...(detail.data || {}),
        ...data,
        partialSend
      }
    }
  }

  private async zaloSendPhoneMessage(
    account: AutoAccount,
    campaign: Campaign,
    options: ZaloSendPhoneMessageOptions,
    metadata?: BlockRuntimeMetadata
  ): Promise<ZaloActionHelperResult> {
    if (!options.enabled) return { ok: true, skipped: true, zaloTarget: options.target ?? null }
    if (!this.zaloRuntime) throw new Error('Zalo runtime chưa sẵn sàng')
    const target = options.target
    if (!target?.uid) return { ok: true, skipped: true }
    const preparedContent = await this.prepareZaloOutgoingContent(account, campaign, 'zalo_message_stranger', options, target, metadata)
    const attachments = preparedContent.media
    const message = preparedContent.content
    const actionCode = 'zalo_message_stranger'
    const actionName = 'Nhắn tin người lạ'

    const engagement = beginCampaignEngagementSend({ ...account, zaloUid: this.zaloRuntime.getCachedOwnUid?.(account.id) || account.zaloUid }, target.uid)
    const engagementGeneration = engagement.revision
    const engagementSentAt = engagement.sentAt
    // Đồng bộ trạng thái tin nhắn Zalo (độc lập với theo dõi tương tác ở trên): dấu tham chiếu ghi cùng kết quả gửi thành công.
    const statusSend = beginZaloMessageStatusSend(account, this.zaloRuntime.getCachedOwnUid?.(account.id), target.uid, 'message')
    try {
      const response = await this.dispatchZaloMessage(account.id, target.uid, false, message, attachments)
      const engagementSource = makeEngagementSource(engagement.accountZaloUid, target.uid, 'message', engagementSentAt, response, engagementGeneration, engagement.operationId)
      stageCampaignEngagementSource(engagementSource, campaign.id)
      this.throwIfZaloRuntimeStopping(campaign.id)
      return {
        ok: true,
        zaloTarget: target,
        detail: this.createZaloSuccessDetail({
          actionCode,
          actionName,
          log: `Đã gửi tin nhắn đến ${this.getZaloTargetLabel(target)}`,
          data: {
            target, message, attachments, response,
            zaloEngagementSource: engagementSource,
            ...(statusSend?.detailData(response) ?? {}),
            messageOptOutSource: buildMessageOptOutSource(
              campaign.extraSettings?.zaloOptOutLinkEnabled === true && campaign.extraSettings?.zaloMessageSendMode !== ZALO_MESSAGE_SEND_MODE_SHARE
                ? this.zaloMessageOptOutContexts.get(this.zaloMessageOptOutContextKey(campaign.id, Number(metadata?.campaignInputDataId ?? options.inputData?.id)))?.linkId
                : null,
              target,
              response.contentSentAt
            )
          }
        })
      }
    } catch (err) {
      abandonCampaignEngagementSend(engagement.operationId)
      this.throwIfZaloRuntimeStopping(campaign.id)
      const errorData = { target, message, attachments, inputData: options.inputData }
      return {
        ok: false,
        zaloTarget: target,
        detail: err instanceof ZaloPartialSendError
          ? await this.createZaloPartialSendDetail(account, campaign, err, actionCode, actionName, errorData)
          : await this.createZaloErrorDetail(account, campaign, err, actionCode, actionName, errorData)
      }
    }
  }

  private async zaloSendFriendMessage(
    account: AutoAccount,
    campaign: Campaign,
    options: ZaloSendDirectMessageOptions,
    metadata?: BlockRuntimeMetadata
  ): Promise<ZaloActionHelperResult> {
    if (!this.zaloRuntime) throw new Error('Zalo runtime chưa sẵn sàng')
    const uid = this.firstNonEmptyString(options.targetUid, options.inputData?.uid)
    const actionCode = 'zalo_message_friend'
    const actionName = 'Nhắn tin bạn bè'
    if (!uid) {
      const detail = await this.createZaloPolicyDetailFromCode(
        account,
        campaign,
        await this.supabase.getZaloErrorPolicyByCode('114'),
        'UID bạn bè Zalo không hợp lệ',
        actionCode,
        actionName,
        '114',
        { uid, inputData: options.inputData }
      )
      return { ok: false, detail }
    }

    const target = this.getCachedZaloMessageOptOutTarget(campaign, options.inputData) ||
      await this.resolveZaloFriendMessageTarget(
        account,
        this.normalizeZaloTargetFromInputData(uid, options.targetName, options.inputData)
      )
    this.throwIfZaloRuntimeStopping(campaign.id)
    await this.upsertZaloResolvedProfileTarget(account, target, campaign.actionId)
    this.throwIfZaloRuntimeStopping(campaign.id)
    await this.applyAkaBizTagsToZaloTarget(account, campaign, target, 'person', Number(metadata?.campaignInputDataId ?? options.inputData?.id))
    const preparedContent = await this.prepareZaloOutgoingContent(account, campaign, 'zalo_message_friend', options, target, metadata)
    const attachments = preparedContent.media
    const message = preparedContent.content

    const engagement = beginCampaignEngagementSend({ ...account, zaloUid: this.zaloRuntime.getCachedOwnUid?.(account.id) || account.zaloUid }, target.uid)
    const engagementGeneration = engagement.revision
    const engagementSentAt = engagement.sentAt
    // Đồng bộ trạng thái tin nhắn Zalo (độc lập với theo dõi tương tác ở trên): dấu tham chiếu ghi cùng kết quả gửi thành công.
    const statusSend = beginZaloMessageStatusSend(account, this.zaloRuntime.getCachedOwnUid?.(account.id), target.uid, 'message')
    try {
      const response = await this.dispatchZaloMessage(account.id, target.uid, false, message, attachments)
      const engagementSource = makeEngagementSource(engagement.accountZaloUid, target.uid, 'message', engagementSentAt, response, engagementGeneration, engagement.operationId)
      stageCampaignEngagementSource(engagementSource, campaign.id)
      this.throwIfZaloRuntimeStopping(campaign.id)
      return {
        ok: true,
        zaloTarget: target,
        detail: this.createZaloSuccessDetail({
          actionCode,
          actionName,
          log: `Đã gửi tin nhắn đến ${this.getZaloTargetLabel(target)}`,
          data: {
            target, message, attachments, response,
            zaloEngagementSource: engagementSource,
            ...(statusSend?.detailData(response) ?? {}),
            messageOptOutSource: buildMessageOptOutSource(
              campaign.extraSettings?.zaloOptOutLinkEnabled === true && campaign.extraSettings?.zaloMessageSendMode !== ZALO_MESSAGE_SEND_MODE_SHARE
                ? this.zaloMessageOptOutContexts.get(this.zaloMessageOptOutContextKey(campaign.id, Number(metadata?.campaignInputDataId ?? options.inputData?.id)))?.linkId
                : null,
              target,
              response.contentSentAt
            )
          }
        })
      }
    } catch (err) {
      abandonCampaignEngagementSend(engagement.operationId)
      this.throwIfZaloRuntimeStopping(campaign.id)
      const errorData = { target, message, attachments, inputData: options.inputData }
      return {
        ok: false,
        zaloTarget: target,
        detail: err instanceof ZaloPartialSendError
          ? await this.createZaloPartialSendDetail(account, campaign, err, actionCode, actionName, errorData)
          : await this.createZaloErrorDetail(account, campaign, err, actionCode, actionName, errorData)
      }
    }
  }

  private async zaloSendGroupMessage(
    account: AutoAccount,
    campaign: Campaign,
    options: ZaloSendDirectMessageOptions,
    metadata?: BlockRuntimeMetadata
  ): Promise<ZaloActionHelperResult> {
    if (!this.zaloRuntime) throw new Error('Zalo runtime chưa sẵn sàng')
    const groupId = this.firstNonEmptyString(options.targetUid, options.inputData?.uid)
    const actionCode = 'zalo_message_group'
    const actionName = 'Nhắn tin group'
    if (!groupId) {
      const detail = await this.createZaloPolicyDetailFromCode(
        account,
        campaign,
        await this.supabase.getZaloErrorPolicyByCode('114'),
        'ID group Zalo không hợp lệ',
        actionCode,
        actionName,
        '114',
        { groupId, inputData: options.inputData }
      )
      return { ok: false, detail }
    }

    const target = this.normalizeZaloTargetFromInputData(groupId, options.targetName, options.inputData, { type: 'group' }, false)
    const preparedContent = await this.prepareZaloOutgoingContent(account, campaign, 'zalo_message_group', options, target, metadata)
    const attachments = preparedContent.media
    const message = preparedContent.content

    try {
      const response = await this.dispatchZaloMessage(account.id, groupId, true, message, attachments)
      this.throwIfZaloRuntimeStopping(campaign.id)
      await this.applyAkaBizTagsToZaloTarget(account, campaign, target, 'group', Number(metadata?.campaignInputDataId ?? options.inputData?.id))
      return {
        ok: true,
        zaloTarget: target,
        detail: this.createZaloSuccessDetail({
          actionCode,
          actionName,
          log: `Đã gửi tin nhắn vào group ${this.getZaloTargetLabel(target)}`,
          data: { target, groupId, message, attachments, response }
        })
      }
    } catch (err) {
      this.throwIfZaloRuntimeStopping(campaign.id)
      const errorData = { target, groupId, message, attachments, inputData: options.inputData }
      return {
        ok: false,
        zaloTarget: target,
        detail: err instanceof ZaloPartialSendError
          ? await this.createZaloPartialSendDetail(account, campaign, err, actionCode, actionName, errorData)
          : await this.createZaloErrorDetail(account, campaign, err, actionCode, actionName, errorData)
      }
    }
  }

  private async zaloAddGroupMember(
    account: AutoAccount,
    campaign: Campaign,
    options: ZaloAddGroupMemberOptions
  ): Promise<ZaloActionHelperResult> {
    if (!this.zaloRuntime) throw new Error('Zalo runtime chưa sẵn sàng')
    const actionCode = ZALO_ADD_GROUP_MEMBER_ACTION_ID
    const actionName = 'Thêm thành viên vào group'
    const target = options.target ?? null
    if (!target?.uid) return { ok: true, skipped: true, zaloTarget: target }

    const groupId = this.firstNonEmptyString(
      options.targetGroupId,
      campaign.extraSettings?.zaloAddGroupMemberTargetGroupId
    ).replace(/^g/i, '')
    const groupName = this.firstNonEmptyString(
      options.targetGroupName,
      campaign.extraSettings?.zaloAddGroupMemberTargetGroupName,
      groupId
    )
    if (!groupId) {
      const detail = await this.createZaloPolicyDetailFromCode(
        account,
        campaign,
        await this.supabase.getZaloErrorPolicyByCode('114'),
        'Chưa chọn group Zalo cần thêm thành viên',
        actionCode,
        actionName,
        '114',
        { target, inputData: options.inputData }
      )
      detail.countsTowardLimit = false
      return { ok: false, zaloTarget: target, detail }
    }

    const useShareMethod = options.useShareMethod === true
    try {
      const result = await this.zaloRuntime.addMemberToGroup(account.id, {
        groupId,
        memberId: target.uid,
        useShareMethod
      })
      this.throwIfZaloRuntimeStopping(campaign.id)
      const targetLabel = this.getZaloTargetLabel(target)
      const groupLabel = this.firstNonEmptyString(result.groupName, groupName, result.groupId)
      const isAlreadyMember = result.outcome === 'already_member'
      const log = isAlreadyMember
        ? `${targetLabel} đã là thành viên của group ${groupLabel}`
        : result.mode === 'share_group_link'
        ? `Gửi lời mời thành công đến ${targetLabel} qua link group ${groupLabel}`
        : `${result.message} cho ${targetLabel} vào group ${groupLabel}`
      return {
        ok: true,
        zaloTarget: target,
        detail: this.createZaloSuccessDetail({
          actionCode,
          actionName,
          status: isAlreadyMember ? 'đã là thành viên' : undefined,
          log,
          countsTowardLimit: isAlreadyMember ? false : true,
          data: {
            target,
            targetGroup: {
              id: result.groupId,
              name: groupLabel,
              type: result.groupType ?? null
            },
            mode: result.mode,
            outcome: result.outcome,
            useShareMethod,
            groupLink: result.groupLink,
            response: result.response as Record<string, unknown> | undefined
          }
        })
      }
    } catch (err) {
      this.throwIfZaloRuntimeStopping(campaign.id)
      const detail = await this.createZaloErrorDetail(account, campaign, err, actionCode, actionName, {
        target,
        targetGroup: { id: groupId, name: groupName },
        useShareMethod,
        inputData: options.inputData
      })
      detail.countsTowardLimit = false
      return {
        ok: false,
        zaloTarget: target,
        detail
      }
    }
  }

  private async zaloJoinGroupLink(
    account: AutoAccount,
    campaign: Campaign,
    options: ZaloJoinGroupLinkOptions
  ): Promise<ZaloActionHelperResult> {
    if (!this.zaloRuntime) throw new Error('Zalo runtime chưa sẵn sàng')
    const actionCode = ZALO_JOIN_GROUP_LINK_ACTION_ID
    const actionName = 'Tham gia group'
    const link = this.firstNonEmptyString(options.targetLink, options.inputData?.uid)
    const normalizedLink = this.normalizeZaloGroupInviteLink(link)
    if (!normalizedLink) {
      const detail = await this.createZaloPolicyDetailFromCode(
        account,
        campaign,
        await this.supabase.getZaloErrorPolicyByCode('114'),
        'Link group Zalo không hợp lệ',
        actionCode,
        actionName,
        '114',
        { link, inputData: options.inputData }
      )
      return { ok: false, detail }
    }

    try {
      const result = await this.zaloRuntime.joinGroupByLink(account.id, normalizedLink)
      this.throwIfZaloRuntimeStopping(campaign.id)
      const isConfirmedJoined = result.outcome === 'joined' || result.outcome === 'already_joined'
      const isPendingApproval = result.outcome === 'pending_approval'
      if (!isConfirmedJoined && !isPendingApproval) {
        throw new Error(result.zaloMessage || 'Không xác định được kết quả tham gia group Zalo')
      }
      await this.upsertZaloJoinGroupLinkContact(account, result, isConfirmedJoined)

      const groupLabel = this.firstNonEmptyString(result.groupName, result.groupId, result.link)
      const target = this.normalizeZaloTargetFromInputData(
        this.firstNonEmptyString(result.groupId, result.link),
        groupLabel,
        {
          ...(options.inputData || {}),
          uid: this.firstNonEmptyString(result.groupId, options.inputData?.uid, result.link),
          name: groupLabel
        },
        {
          type: 'group',
          link: result.link,
          group: result.group,
          joinOutcome: result.outcome
        },
        false
      )
      const data = {
        target,
        link: result.link,
        groupId: result.groupId,
        groupName: groupLabel,
        group: result.group,
        response: result.response as Record<string, unknown> | undefined,
        zalo: {
          code: result.zaloCode,
          message: result.zaloMessage
        }
      }

      if (result.outcome === 'already_joined') {
        return {
          ok: true,
          zaloTarget: target,
          detail: this.createZaloSuccessDetail({
            actionCode,
            actionName,
            status: 'đã tham gia',
            log: `Tài khoản đã tham gia group ${groupLabel} từ trước`,
            countsTowardLimit: false,
            data
          })
        }
      }

      if (result.outcome === 'pending_approval') {
        return {
          ok: true,
          zaloTarget: target,
          detail: this.createZaloSuccessDetail({
            actionCode,
            actionName,
            log: `Đã gửi yêu cầu tham gia group ${groupLabel}, đang chờ duyệt`,
            countsTowardLimit: true,
            data
          })
        }
      }

      return {
        ok: true,
        zaloTarget: target,
        detail: this.createZaloSuccessDetail({
          actionCode,
          actionName,
          log: `Đã tham gia group ${groupLabel}`,
          countsTowardLimit: true,
          data
        })
      }
    } catch (err) {
      this.throwIfZaloRuntimeStopping(campaign.id)
      return {
        ok: false,
        detail: await this.createZaloErrorDetail(account, campaign, err, actionCode, actionName, { link: normalizedLink, inputData: options.inputData })
      }
    }
  }

  private async zaloSendPhoneFriendRequest(
    account: AutoAccount,
    campaign: Campaign,
    options: ZaloSendPhoneFriendRequestOptions
  ): Promise<ZaloActionHelperResult> {
    if (!options.enabled) return { ok: true, skipped: true, zaloTarget: options.target ?? null }
    if (!this.zaloRuntime) throw new Error('Zalo runtime chưa sẵn sàng')
    const target = options.target
    if (!target?.uid) return { ok: true, skipped: true }
    const actionCode = 'zalo_add_friend'
    const actionName = 'Kết bạn'
    const prepareMessage = async (raw: string): Promise<string> => this.renderZaloTemplate(
      raw, options.inputData, target, false, await this.getTemplateBusinessNow(raw), undefined, zaloCampaignNameSource(campaign.actionId)
    ).slice(0, 150)
    const message = this.campaignContentPreparationRuns.has(campaign.id)
      ? (await this.prepareSelectedCampaignContent(account, campaign, actionCode, Number(options.inputData?.id) || null,
          async variant => ({ content: await prepareMessage(variant.content), media: [] }), 'friend_request')).content
      : await prepareMessage(String(options.message || ''))

    const engagement = beginCampaignEngagementSend({ ...account, zaloUid: this.zaloRuntime.getCachedOwnUid?.(account.id) || account.zaloUid }, target.uid)
    const engagementGeneration = engagement.revision
    const engagementSentAt = engagement.sentAt
    // Đồng bộ trạng thái tin nhắn Zalo: chỉ ghi dấu khi cấu hình bật ghi nhận "đồng ý kết bạn" (track_friend_accept).
    const statusSend = beginZaloMessageStatusSend(account, this.zaloRuntime.getCachedOwnUid?.(account.id), target.uid, 'friend_request')
    try {
      const response = await this.zaloRuntime.sendFriendRequestToUser(account.id, target.uid, message)
      const engagementSource = makeEngagementSource(engagement.accountZaloUid, target.uid, 'friend_request', engagementSentAt, null, engagementGeneration, engagement.operationId)
      stageCampaignEngagementSource(engagementSource, campaign.id)
      this.throwIfZaloRuntimeStopping(campaign.id)
      return {
        ok: true,
        zaloTarget: target,
        detail: this.createZaloSuccessDetail({
          actionCode,
          actionName,
          status: 'thành công',
          log: `Đã gửi lời mời kết bạn đến ${this.getZaloTargetLabel(target)}`,
          data: { target, message, response: response as Record<string, unknown> | undefined,
            zaloEngagementSource: engagementSource, ...(statusSend?.detailData(null) ?? {}) }
        })
      }
    } catch (err) {
      abandonCampaignEngagementSend(engagement.operationId)
      this.throwIfZaloRuntimeStopping(campaign.id)
      const detail = await this.createZaloErrorDetail(account, campaign, err, actionCode, actionName, { target, message, inputData: options.inputData })
      const detailStatus = String(detail.status || '').toLocaleLowerCase('vi-VN')
      return {
        ok: Boolean(detail.status) && detailStatus !== 'thất bại' && detailStatus !== 'lỗi',
        zaloTarget: target,
        detail
      }
    }
  }

  private async zaloCancelSentFriendRequest(
    account: AutoAccount,
    campaign: Campaign,
    options: ZaloCancelSentFriendRequestOptions
  ): Promise<ZaloActionHelperResult> {
    if (!this.zaloRuntime) throw new Error('Zalo runtime chưa sẵn sàng')
    const uid = this.firstNonEmptyString(options.targetUid, options.inputData?.uid)
    const actionCode = ZALO_CANCEL_SENT_FRIEND_REQUEST_ACTION_ID
    const actionName = 'Huỷ lời mời kết bạn'
    if (!uid) {
      const detail = await this.createZaloPolicyDetailFromCode(
        account,
        campaign,
        await this.supabase.getZaloErrorPolicyByCode('114'),
        'UID lời mời kết bạn Zalo không hợp lệ',
        actionCode,
        actionName,
        '114',
        { uid, inputData: options.inputData }
      )
      return { ok: false, detail }
    }

    const target = this.normalizeZaloTargetFromInputData(
      uid,
      options.targetName,
      options.inputData,
      {
        source: 'zalo_sent_friend_requests',
        sentAt: options.sentAt ?? options.inputData?.info1 ?? null,
        requestMessage: options.requestMessage || this.firstNonEmptyString(options.inputData?.info2)
      },
      false
    )
    const sentAt = options.sentAt ?? options.inputData?.info1 ?? null
    const requestMessage = options.requestMessage || this.firstNonEmptyString(options.inputData?.info2)

    try {
      const response = await this.zaloRuntime.undoFriendRequest(account.id, target.uid)
      this.throwIfZaloRuntimeStopping(campaign.id)
      return {
        ok: true,
        zaloTarget: target,
        detail: this.createZaloSuccessDetail({
          actionCode,
          actionName,
          status: 'thành công',
          log: `Đã huỷ lời mời kết bạn đã gửi đến ${this.getZaloTargetLabel(target)}`,
          data: {
            target,
            sentAt,
            requestMessage,
            response: response as Record<string, unknown> | undefined
          }
        })
      }
    } catch (err) {
      this.throwIfZaloRuntimeStopping(campaign.id)
      return {
        ok: false,
        zaloTarget: target,
        detail: await this.createZaloErrorDetail(account, campaign, err, actionCode, actionName, {
          target,
          sentAt,
          requestMessage,
          inputData: options.inputData
        })
      }
    }
  }

  private async resolveZaloAuxiliaryFriendStatus(
    account: AutoAccount,
    campaign: Campaign,
    target: ZaloResolvedTarget,
    checks: Map<string, Promise<boolean | null>>
  ): Promise<boolean | null> {
    const known = readZaloApiFriendStatus(target.raw)
    if (known !== null) return known
    const key = `${account.id}:${target.uid}`
    let pending = checks.get(key)
    if (!pending) {
      pending = (async () => {
        this.throwIfZaloRuntimeStopping(campaign.id)
        let status: boolean | null = null
        try {
          const response = await this.zaloRuntime!.getFriendRequestStatus(account.id, target.uid)
          // Use the API field, not the runtime's false default for a missing field.
          status = readZaloApiFriendStatus(response.raw)
        } catch {
          this.throwIfZaloRuntimeStopping(campaign.id)
        }
        this.throwIfZaloRuntimeStopping(campaign.id)
        if (status === null) {
          await this.logCampaignProgress(campaign, `⚠️ Không xác định được trạng thái bạn bè của ${this.getZaloTargetLabel(target)} sau khi kiểm tra bổ sung; vẫn thực hiện gắn tag/đổi tên theo cấu hình`)
        }
        return status
      })()
      checks.set(key, pending)
    }
    const status = await pending
    this.throwIfZaloRuntimeStopping(campaign.id)
    return status
  }

  private async zaloApplyContactTag(
    account: AutoAccount,
    campaign: Campaign,
    options: ZaloApplyContactTagOptions,
    friendshipChecks = new Map<string, Promise<boolean | null>>()
  ): Promise<ZaloActionHelperResult> {
    if (!options.enabled) return { ok: true, skipped: true, zaloTarget: options.target ?? null }
    if (!this.zaloRuntime) throw new Error('Zalo runtime chưa sẵn sàng')
    const target = options.target
    if (!target?.uid) return { ok: true, skipped: true }
    if (campaign.extraSettings?.zaloTagSkipIfFriend === true &&
      await this.resolveZaloAuxiliaryFriendStatus(account, campaign, target, friendshipChecks) === true) {
      await this.logCampaignProgress(campaign, `Bỏ qua gắn tag Zalo cho ${this.getZaloTargetLabel(target)}: đã là bạn bè`)
      return { ok: true, skipped: true, zaloTarget: target }
    }
    const tagSettings = resolveZaloAccountTagSettings({
      ...campaign.extraSettings, zaloTagId: options.labelId, zaloTagName: options.labelName
    }, account.id)
    if (!tagSettings || (campaign.extraSettings?.zaloTagSettingsByAccountId !== undefined && !tagSettings.zaloTagId)) {
      await this.logCampaignProgress(campaign, `Không thể gắn tag Zalo cho ${this.getZaloTargetLabel(target)}: chưa chọn tag cần gắn cho tài khoản ${account.name || account.id}`)
      return { ok: true, skipped: true, zaloTarget: target }
    }
    const labelId = campaign.extraSettings?.zaloTagSettingsByAccountId === undefined ? options.labelId : tagSettings.zaloTagId
    if (!labelId) {
      return {
        ok: true,
        zaloTarget: target,
        detail: this.createZaloSuccessDetail({
          actionCode: 'zalo_tag_contact',
          actionName: 'Gắn tag Zalo',
          status: 'tag không tồn tại',
          log: 'Tag Zalo không tồn tại',
          countsTowardLimit: false,
          data: { target, labelId }
        })
      }
    }

    try {
      const skipLabelIds = campaign.extraSettings?.zaloTagSkipIfHasSelectedTags === true
        ? tagSettings.zaloTagSkipTagIds
        : []
      if (campaign.extraSettings?.zaloTagSkipIfHasSelectedTags === true && skipLabelIds.length === 0) {
        await this.logCampaignProgress(campaign, `⚠️ Chưa cấu hình tag loại trừ cho tài khoản ${account.name || account.id}; vẫn gắn tag Zalo cho ${this.getZaloTargetLabel(target)} theo cấu hình`)
        this.throwIfZaloRuntimeStopping(campaign.id)
      }
      const label = await this.zaloRuntime.applyLabelToUser(account.id, target.uid, labelId, skipLabelIds, this.getSendExclusionLabels(account, campaign))
      if (isZaloLabelSkipResult(label)) {
        this.throwIfZaloRuntimeStopping(campaign.id)
        await this.logCampaignProgress(campaign, `Bỏ qua gắn tag Zalo cho ${this.getZaloTargetLabel(target)}: đã có tag ${label.matchedLabelNames.join(', ')}`)
        return { ok: true, skipped: true, zaloTarget: target }
      }
      this.throwIfZaloRuntimeStopping(campaign.id)
      const labelName = label.text || tagSettings.zaloTagName || ''
      await this.supabase.appendZaloTagsToExistingContacts(
        account.id,
        'person',
        [target.uid],
        [{ id: labelId, name: labelName }]
      ).catch(err => {
        console.warn('[CampaignScheduler] Failed to mirror Zalo tag to contact:', {
          accountId: account.id,
          uid: target.uid,
          labelId,
          err
        })
      })
      return {
        ok: true,
        zaloTarget: target,
        detail: this.createZaloSuccessDetail({
          actionCode: 'zalo_tag_contact',
          actionName: 'Gắn tag Zalo',
          log: `Đã gắn tag "${labelName || labelId}" cho ${this.getZaloTargetLabel(target)}`,
          countsTowardLimit: false,
          data: { target, labelId, labelName }
        })
      }
    } catch (err) {
      this.throwIfZaloRuntimeStopping(campaign.id)
      const message = this.getZaloErrorMessage(err)
      if (message.includes('Tag Zalo không tồn tại')) {
        await this.logCaughtZaloApiError({
          account,
          campaign,
          err,
          actionCode: 'zalo_tag_contact',
          actionName: 'Gắn tag Zalo',
          apiName: 'updateLabels',
          data: { target, labelId },
          detailStatus: 'tag không tồn tại'
        })
        return {
          ok: true,
          zaloTarget: target,
          detail: this.createZaloSuccessDetail({
            actionCode: 'zalo_tag_contact',
            actionName: 'Gắn tag Zalo',
            status: 'tag không tồn tại',
            log: 'Tag Zalo không tồn tại',
            countsTowardLimit: false,
            data: { target, labelId, error: message }
          })
        }
      }
      const detail = await this.createZaloErrorDetail(account, campaign, err, 'zalo_tag_contact', 'Gắn tag Zalo', { target, labelId })
      detail.countsTowardLimit = false
      return {
        ok: false,
        zaloTarget: target,
        detail
      }
    }
  }

  private async zaloChangeContactAlias(
    account: AutoAccount,
    campaign: Campaign,
    options: ZaloChangeContactAliasOptions,
    friendshipChecks = new Map<string, Promise<boolean | null>>()
  ): Promise<ZaloActionHelperResult> {
    if (!options.enabled) return { ok: true, skipped: true, zaloTarget: options.target ?? null }
    if (!this.zaloRuntime) throw new Error('Zalo runtime chưa sẵn sàng')
    const target = options.target
    if (!target?.uid) return { ok: true, skipped: true }
    if (campaign.extraSettings?.zaloAliasSkipIfFriend === true &&
      await this.resolveZaloAuxiliaryFriendStatus(account, campaign, target, friendshipChecks) === true) {
      await this.logCampaignProgress(campaign, `Bỏ qua đổi tên Zalo cho ${this.getZaloTargetLabel(target)}: đã là bạn bè`)
      return { ok: true, skipped: true, zaloTarget: target }
    }
    const businessNow = await this.getTemplateBusinessNow(options.alias)
    const alias = this.renderZaloTemplate(
      options.alias,
      options.inputData,
      target,
      false,
      businessNow,
      undefined,
      zaloCampaignNameSource(campaign.actionId)
    ).trim()
    if (!alias) {
      return {
        ok: true,
        zaloTarget: target,
        detail: this.createZaloSuccessDetail({
          actionCode: 'zalo_change_alias',
          actionName: 'Đổi tên Zalo',
          status: 'tham số không hợp lệ',
          log: 'Tên Zalo mới không hợp lệ',
          countsTowardLimit: false,
          data: { target, alias }
        })
      }
    }

    try {
      const response = await this.zaloRuntime.changeUserAlias(account.id, target.uid, alias)
      this.throwIfZaloRuntimeStopping(campaign.id)
      return {
        ok: true,
        zaloTarget: target,
        detail: this.createZaloSuccessDetail({
          actionCode: 'zalo_change_alias',
          actionName: 'Đổi tên Zalo',
          log: `Đã đổi tên ${this.getZaloTargetLabel(target)} thành "${alias}"`,
          countsTowardLimit: false,
          data: { target, alias, response: response as Record<string, unknown> | undefined }
        })
      }
    } catch (err) {
      this.throwIfZaloRuntimeStopping(campaign.id)
      const detail = await this.createZaloErrorDetail(account, campaign, err, 'zalo_change_alias', 'Đổi tên Zalo', { target, alias, inputData: options.inputData })
      detail.countsTowardLimit = false
      return {
        ok: false,
        zaloTarget: target,
        detail
      }
    }
  }

  private createBlockRuntimeHelpers(
    account: AutoAccount,
    campaign: Campaign,
    detail: CampaignInputData | null,
    mainPage: PageController | null,
    mediaTempPaths: string[] = []
  ): BlockRuntimeHelpers {
    let sequenceNo = 0
    let stoppedTarget: ZaloActionHelperResult | null = null
    const runZaloAction = (operation: () => Promise<ZaloActionHelperResult>): Promise<ZaloActionHelperResult> =>
      this.runZaloCampaignHelper(campaign.id, async () => {
        if (stoppedTarget) return { ok: true, skipped: true, zaloTarget: stoppedTarget.zaloTarget }
        const result = await operation()
        if (result.detail?.stopRemainingActions) stoppedTarget = result
        return result
      })
    // This helper instance belongs to one input/run; never reuse friendship across inputs.
    const auxiliaryFriendshipChecks = new Map<string, Promise<boolean | null>>()
    const normalizeEvent = (
      rawEvent: CampaignRunEventInput,
      metadata: BlockRuntimeMetadata
    ): CampaignRunEventInput => {
      const payload = (rawEvent && typeof rawEvent === 'object' ? rawEvent : {}) as RawRunEventPayload
      sequenceNo += 1
      return {
        campaignId: metadata.campaignId ?? campaign.id,
        campaignActionId: campaign.actionId,
        campaignInputId: metadata.campaignInputId ?? detail?.inputId ?? null,
        campaignInputDataId: metadata.campaignInputDataId ?? detail?.id ?? null,
        accountId: metadata.accountId ?? account.id,
        runId: metadata.runId ?? null,
        runStepId: metadata.runStepId ?? null,
        nodeId: metadata.nodeId ?? null,
        blockId: metadata.blockId ?? null,
        blockName: metadata.blockName ?? null,
        sequenceNo,
        eventType: eventString(payload, 'eventType', 'event_type') || 'info',
        eventName: eventString(payload, 'eventName', 'event_name'),
        targetType: eventString(payload, 'targetType', 'target_type'),
        status: eventString(payload, 'status') || 'success',
        isUserVisible: eventBoolean(payload, 'isUserVisible', 'is_user_visible') ?? false,
        xpath: eventString(payload, 'xpath'),
        cssSelector: eventString(payload, 'cssSelector', 'css_selector'),
        elementCount: eventNumber(payload, 'elementCount', 'element_count'),
        itemIndex: eventNumber(payload, 'itemIndex', 'item_index'),
        targetUrl: eventString(payload, 'targetUrl', 'target_url'),
        message: eventString(payload, 'message'),
        extractedData: eventJsonObject(payload, 'extractedData', 'extracted_data'),
        debugData: eventJsonObject(payload, 'debugData', 'debug_data')
      }
    }
    const logRunEvents = async (
      events: CampaignRunEventInput[],
      metadata: BlockRuntimeMetadata
    ): Promise<{ ok: boolean; insertedCount?: number; error?: string }> => {
      const rows = (Array.isArray(events) ? events : [])
        .map(event => normalizeEvent(event, metadata))
        .filter(event => String(event.eventType || '').trim().length > 0)
      if (rows.length === 0) return { ok: true, insertedCount: 0 }

      try {
        await campaignRunEventRepo.createCampaignRunEvents(rows)
        return { ok: true, insertedCount: rows.length }
      } catch (err: any) {
        const message = err?.message ? String(err.message) : String(err)
        try {
          console.warn('[campaignRunEvent] failed to insert run events:', message)
        } catch {}
        return { ok: false, error: message }
      }
    }

    return {
      ...(this.campaignContentPreparationRuns.has(campaign.id) ? {
        prepareCampaignContent: (options: CampaignContentPreparationOptions, metadata: BlockRuntimeMetadata) =>
          this.prepareFacebookCampaignContent(account, campaign, detail, mainPage, options, metadata, mediaTempPaths)
      } : {}),
      checkGroupPendingContent: (options) => {
        if (!mainPage) {
          return Promise.resolve({
            ok: false,
            conclusive: false,
            url: String(options?.url || ''),
            links: [],
            error: 'Workflow này không dùng trình duyệt'
          })
        }
        return this.checkGroupPendingContent(account, campaign, mainPage, options)
      },
      logRunEvent: (event, metadata) => logRunEvents([event], metadata),
      logRunEvents,
      callAIUsing: (code, payload, metadata) => callAiUsing(code, payload, {
        organizationId: campaign.organizationId ?? account.organizationId ?? metadata.organizationId ?? null,
        accountId: metadata.accountId,
        campaignId: metadata.campaignId,
        campaignInputId: metadata.campaignInputId,
        campaignInputDataId: metadata.campaignInputDataId,
        workflowId: metadata.workflowId,
        runId: metadata.runId,
        runStepId: metadata.runStepId,
        nodeId: metadata.nodeId,
        blockId: metadata.blockId,
        blockName: metadata.blockName
      }),
      zaloFindPhoneUser: (options) => runZaloAction(() => this.zaloFindPhoneUser(account, campaign, options)),
      zaloResolveGroupMemberTarget: (options) => runZaloAction(() => this.zaloResolveGroupMemberTarget(account, campaign, options)),
      zaloResolveAddGroupMemberTarget: (options) => runZaloAction(() => this.zaloResolveAddGroupMemberTarget(account, campaign, options)),
      zaloResolveRemarketingCustomerTarget: (options) => runZaloAction(() => this.zaloResolveRemarketingCustomerTarget(account, campaign, options)),
      zaloResolveFriendRecommendationTarget: (options) => runZaloAction(() => this.zaloResolveFriendRecommendationTarget(account, campaign, options)),
      zaloSendPhoneMessage: (options, metadata) => runZaloAction(() => this.zaloSendPhoneMessage(account, campaign, options, metadata)),
      zaloSendFriendMessage: (options, metadata) => runZaloAction(() => this.zaloSendFriendMessage(account, campaign, options, metadata)),
      zaloSendGroupMessage: (options, metadata) => runZaloAction(() => this.zaloSendGroupMessage(account, campaign, options, metadata)),
      zaloAddGroupMember: (options) => runZaloAction(() => this.zaloAddGroupMember(account, campaign, options)),
      zaloJoinGroupLink: (options) => runZaloAction(() => this.zaloJoinGroupLink(account, campaign, options)),
      zaloSendPhoneFriendRequest: (options) => runZaloAction(() => this.zaloSendPhoneFriendRequest(account, campaign, options)),
      zaloCancelSentFriendRequest: (options) => runZaloAction(() => this.zaloCancelSentFriendRequest(account, campaign, options)),
      zaloApplyContactTag: (options) => runZaloAction(() => this.zaloApplyContactTag(account, campaign, options, auxiliaryFriendshipChecks)),
      zaloChangeContactAlias: (options) => runZaloAction(() => this.zaloChangeContactAlias(account, campaign, options, auxiliaryFriendshipChecks)),
      emailSendMessage: (options) => this.emailSendMessage(account, campaign, options)
    }
  }

  private async emailSendMessage(
    account: AutoAccount,
    campaign: Campaign,
    options: EmailSendMessageOptions
  ): Promise<EmailActionHelperResult> {
    if (!this.emailRuntime) throw new Error('Email runtime chưa sẵn sàng')
    const actionCode = 'email_send'
    const actionName = 'Gửi email'
    const to = String(options.to || '').trim()
    if (!to) {
      return {
        ok: false,
        detail: {
          createDetail: true,
          actionCode,
          actionName,
          status: 'thất bại',
          log: 'Thiếu email người nhận',
          countsTowardLimit: false,
          countsTowardBadTarget: true
        }
      }
    }

    // Email đã ghi là không nhận được thư trong tổ chức (V694): không kiểm lại, không gửi. Đọc lỗi thì gửi như cũ.
    const suppressed = await this.findEmailSuppression(to)
    if (suppressed) {
      return {
        ok: false,
        skipped: true,
        detail: {
          createDetail: true,
          actionCode,
          actionName,
          status: 'không tồn tại',
          errorCode: EMAIL_RECIPIENT_NOT_FOUND_ERROR_CODE,
          log: `Bỏ qua ${to}: email này không nhận được thư (${emailSuppressionReasonLabel(suppressed.reason).toLowerCase()}), đã có trong danh sách từ chối nhận tin`,
          data: {
            to,
            subject: String(options.subject || ''),
            emailSuppression: { reason: suppressed.reason, firstSeenAt: suppressed.firstSeenAt }
          },
          countsTowardLimit: false,
          countsTowardBadTarget: false
        }
      }
    }

    const recipientCheck: EmailRecipientCheckResult = await this.emailRuntime
      .checkRecipientExists(account.id, to)
      .catch(err => ({
        status: 'unknown' as const,
        reason: err instanceof Error ? err.message : String(err)
      }))
    if (recipientCheck.status === 'not_found') {
      return {
        ok: false,
        skipped: true,
        detail: {
          createDetail: true,
          actionCode,
          actionName,
          status: 'không tồn tại',
          errorCode: EMAIL_RECIPIENT_NOT_FOUND_ERROR_CODE,
          log: `Email không tồn tại ${to}`,
          data: {
            to,
            subject: String(options.subject || ''),
            recipientCheck: {
              status: recipientCheck.status,
              reason: recipientCheck.reason || null,
              ...(recipientCheck.data || {})
            }
          },
          countsTowardLimit: false,
          countsTowardBadTarget: false
        }
      }
    }

    const prepareEmail = async (variant: CampaignContentVariant<string>) => {
      const businessNow = await this.getTemplateBusinessNow(variant.subject, variant.content)
      const subject = this.renderZaloTemplate(variant.subject, options.inputData, undefined, false, businessNow).trim()
      const renderedBody = this.renderZaloTemplate(variant.content, options.inputData, undefined, false, businessNow)
      return { subject, content: await this.rewriteEmailPlainTextBodyForRun(account, campaign, options, renderedBody), media: variant.media }
    }
    let prepared: { subject?: string; content: string; media?: string[] }
    try {
      prepared = this.campaignContentPreparationRuns.has(campaign.id)
        ? await this.prepareSelectedCampaignContent(account, campaign, actionCode, Number(options.inputData?.id) || null, prepareEmail)
        : await prepareEmail({ content: String(options.body || ''), subject: String(options.subject || ''),
            media: (options.attachments || []).map(item => String(item || '').trim()).filter(Boolean) })
    } catch (err) {
      // Lấy nội dung / giờ DB lỗi (thường do mạng) trước khi gửi: chưa có thư nào đi, người nhận về hàng đợi.
      return this.handleEmailSenderSideFailure(account, campaign, to, { kind: 'transient' },
        err instanceof Error ? err.message : String(err))
    }
    const subject = prepared.subject || ''
    const body = prepared.content
    const attachments = prepared.media
    try {
      const result = await this.emailRuntime.sendEmail(account.id, {
        to,
        subject,
        body,
        isHtml: options.isHtml === true,
        attachments,
        tracking: {
          campaignId: campaign.id,
          inputDataId: Number(options.inputData?.id) || null,
          recipientName: options.targetName || null,
          enableClickTracking: options.enableClickTracking === true
        }
      })
      this.emailTransientFailureStreaks.delete(campaign.id)
      return {
        ok: true,
        emailTrackingMessageId: result.trackingMessageId,
        detail: {
          createDetail: true,
          actionCode,
          actionName,
          status: 'thành công',
          log: `Đã gửi email đến ${to}`,
          data: {
            to,
            subject,
            messageId: result.messageId
          },
          countsTowardLimit: true,
          countsTowardBadTarget: false
        }
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err)
      // sendEmail luôn ném EmailSendError đã phân loại; lỗi lạ thì coi như không rõ đã gửi hay chưa (giữ cách cũ).
      const failure = classifyEmailSendFailure(err, true)
      if (isEmailSenderSideFailure(failure)) {
        return this.handleEmailSenderSideFailure(account, campaign, to, failure, message)
      }
      this.emailTransientFailureStreaks.delete(campaign.id)
      return {
        ok: false,
        detail: {
          createDetail: true,
          actionCode,
          actionName,
          status: 'thất bại',
          log: `Gửi email thất bại đến ${to}: ${message}`,
          data: { to, error: message, failureKind: failure.kind },
          // Máy chủ thư từ chối lá thư (dung lượng, nội dung) thì thư chưa đi: không tính lượt.
          countsTowardLimit: failure.kind !== 'rejected',
          countsTowardBadTarget: true
        }
      }
    }
  }

  private async findEmailSuppression(to: string): Promise<EmailSuppressionMatch | null> {
    const email = normalizeEmailSuppressionAddress(to)
    if (!email) return null
    try {
      return (await this.supabase.checkEmailSuppressions([email])).get(email) || null
    } catch (err) {
      console.warn('[EmailRuntime] failed to read email suppressions, sending as usual:', err)
      return null
    }
  }

  /**
   * Lỗi phía người gửi mà chắc chắn chưa có thư nào đi (mạng, hạn mức ngày của máy chủ thư, sai đăng nhập):
   * không ghi "thất bại", không tính lượt; người nhận về lại hàng đợi. Lỗi tự hết được thì khoá thao tác
   * "Gửi email" của tài khoản một lúc rồi app tự chạy tiếp; lỗi cần người sửa thì tạm dừng chiến dịch.
   */
  private async handleEmailSenderSideFailure(
    account: AutoAccount,
    campaign: Campaign,
    to: string,
    failure: EmailSendFailure,
    rawMessage: string
  ): Promise<EmailActionHelperResult> {
    const actionCode = 'email_send'
    const actionName = 'Gửi email'
    const streak = failure.kind === 'transient'
      ? (this.emailTransientFailureStreaks.get(campaign.id) || 0) + 1
      : 0
    // Chuỗi chỉ đếm lỗi kết nối liên tiếp; máy chủ đã trả lời (hết hạn mức, sai cấu hình) thì đếm lại từ đầu.
    if (failure.kind === 'transient') this.emailTransientFailureStreaks.set(campaign.id, streak)
    else this.emailTransientFailureStreaks.delete(campaign.id)
    const plan = planEmailSenderFailure(failure, streak)
    console.warn('[EmailRuntime] sender-side send failure:', {
      campaignId: campaign.id, accountId: account.id, kind: failure.kind, responseCode: failure.responseCode, message: rawMessage
    })

    // Không ném lỗi ra ngoài: ném ở đây thì lượt chạy hỏng và bước dọn lượt đánh người nhận "hoàn thành" dù thư chưa đi.
    // Ghi khoá / tạm dừng không được (thường cùng lúc mất mạng) thì người nhận vẫn về hàng đợi, lượt sau thử lại.
    const note = await this.runCampaignErrorPolicy(campaign.id, async () => {
      if (plan.pauseCampaign) {
        const pauseNote = plan.note()
        try {
          await this.updateErrorPolicyCampaign(campaign, { status: 'tạm dừng', note: pauseNote })
          this.emailTransientFailureStreaks.delete(campaign.id)
        } catch (err) {
          console.warn('[EmailRuntime] failed to pause campaign after sender-side failure:', err)
        }
        return pauseNote
      }
      let nowMs = Date.now()
      try {
        const dbNowMs = new Date((await this.supabase.getRuntimeClock()).dbNow).getTime()
        if (Number.isFinite(dbNowMs)) nowMs = dbNowMs
      } catch (err) {
        console.warn('[EmailRuntime] failed to read DB clock for email lock:', err)
      }
      const until = new Date(nowMs + (plan.lockMinutes || 0) * 60_000)
      const parts = Object.fromEntries(new Intl.DateTimeFormat('en-GB', {
        timeZone: 'Asia/Ho_Chi_Minh', hour12: false, hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit'
      }).formatToParts(until).map(part => [part.type, part.value]))
      const lockNote = plan.note(`${parts.hour}:${parts.minute} ${parts.day}/${parts.month}`)
      try {
        await this.supabase.disableAccountActions(account.id, [actionCode], plan.lockMinutes, {
          reason: lockNote,
          dateEnable: until.toISOString()
        })
        try { this.mainWindow.webContents.send(IPC_EVENTS.ACCOUNT_STATUS_UPDATED) } catch {}
        return lockNote
      } catch (err) {
        console.warn('[EmailRuntime] failed to lock email sending after sender-side failure:', err)
        return plan.note()
      }
    })

    return {
      ok: false,
      detail: {
        createDetail: false,
        actionCode,
        actionName,
        log: `Chưa gửi được email đến ${to}: ${plan.shortReason}`,
        data: { to, error: rawMessage, failureKind: failure.kind },
        countsTowardLimit: false,
        countsTowardBadTarget: false,
        resetInputToPending: true,
        pendingNote: note,
        stopAfterTarget: true
      }
    }
  }

  private createScreenshotRunStep(request: BlockScreenshotCaptureRequest): RunStepV2 {
    return {
      id: request.runStepId ?? undefined,
      runId: request.runId ?? undefined,
      nodeId: request.nodeId,
      blockId: request.blockId,
      blockName: request.blockName,
      status: request.stepStatus,
      input: {},
      output: request.output || {},
      error: request.error,
      startedAt: request.startedAt,
      completedAt: request.completedAt
    }
  }

  private getScreenshotOutputMessage(
    request: BlockScreenshotCaptureRequest,
    fallback: string
  ): string {
    const output = request.output || {}
    const raw = [
      request.error,
      output.error,
      output.message,
      output.reason,
      output.failureReason,
      output.failure_message
    ].find(value => typeof value === 'string' && value.trim().length > 0)
    return String(raw || fallback).trim() || fallback
  }

  private async getScreenshotPolicyMessage(errorCode: string | undefined, fallback: string): Promise<string> {
    const normalizedFallback = String(fallback || '').trim() || 'Lỗi không xác định'
    if (!errorCode || errorCode === 'err_undefined') return normalizedFallback

    try {
      const policy = await this.supabase.getErrorPolicy(errorCode)
      const policyMessage = String(
        policy?.notiRunningProcess ||
        policy?.errorName ||
        policy?.errorDesc ||
        ''
      ).trim()
      return policyMessage || normalizedFallback
    } catch (err) {
      console.warn('[campaignScheduler] failed to resolve screenshot error policy:', err)
      return normalizedFallback
    }
  }

  private getScreenshotActionName(campaign: Campaign, request: BlockScreenshotCaptureRequest): string {
    const blockName = String(request.blockName || '')
    if (blockName === 'fb_verify_group_post_form_closed' || blockName === 'fb_click_post_button') return 'Đăng bài'
    if (blockName === 'fb_join_group') return 'Tham gia group'
    if (blockName === 'fb_group_invite') return 'Mời vào group'
    if (
      blockName === 'fb_page_post_api' ||
      blockName === 'fb_post_current_identity_ui' ||
      blockName === 'fb_switch_identity_by_name' ||
      blockName === 'fb_get_current_identity_name'
    ) return 'Đăng bài fanpage'
    if (blockName === 'fb_comment_at_position' || blockName === 'fb_comment_current_post' || blockName.startsWith('fb_newsfeed_comment')) return 'Comment'
    if (blockName === 'fb_send_message' || blockName === 'fb_send_page_inbox_message') return 'Nhắn tin'
    if (blockName === 'fb_add_friend') return 'Kết bạn'
    if (blockName === 'fb_click_like_current_post' || blockName === 'fb_newsfeed_like_post') return 'Like bài viết'
    return this.getCampaignExecutableActionDescriptors(campaign)[0]?.name || 'Hành động'
  }

  private getScreenshotTargetSuffix(actionName: string, targetName: string): string {
    const target = String(targetName || '').trim()
    if (!target) return ''
    if (actionName === 'Nhắn tin') return ` đến "${target}"`
    if (actionName === 'Kết bạn') return ` với "${target}"`
    if (actionName === 'Like bài viết') return ` của "${target}"`
    return ` vào "${target}"`
  }

  private formatScreenshotDisplayMessage(result: Omit<BlockScreenshotRunResult, 'displayMessage'>): string {
    const actionText = String(result.actionName || 'Hành động').trim() || 'Hành động'
    const targetSuffix = this.getScreenshotTargetSuffix(actionText, result.targetName)
    if (result.status === 'success') return `${actionText} thành công${targetSuffix}`
    if (result.status === 'error') return `Lỗi ${actionText.toLowerCase()}${targetSuffix}: ${result.message}`
    return `${actionText} thất bại${targetSuffix}: ${result.message}`
  }

  private async resolveBlockScreenshotRunResult(
    campaign: Campaign,
    detail: CampaignInputData | null,
    request: BlockScreenshotCaptureRequest
  ): Promise<BlockScreenshotRunResult> {
    const actionName = this.getScreenshotActionName(campaign, request)
    const targetName = String(detail?.name || detail?.uid || '').trim()
    const output = request.output || {}
    const isPosted = request.stepStatus === 'success' && (output.posted === true || output.ok === true)

    if (request.captureReason === 'success' || isPosted) {
      const base = {
        status: 'success' as const,
        statusLabel: 'Thành công',
        actionName,
        targetName,
        message: 'Thành công'
      }
      return { ...base, displayMessage: this.formatScreenshotDisplayMessage(base) }
    }

    const status: BlockScreenshotRunResult['status'] = request.stepStatus === 'error' ? 'error' : 'failure'
    const fallbackMessage = request.blockName === 'fb_verify_group_post_form_closed'
      ? 'Không xác nhận được form đăng bài đã đóng'
      : (status === 'error' ? 'Lỗi không xác định' : 'Thao tác thất bại')
    const rawMessage = this.getScreenshotOutputMessage(request, fallbackMessage)
    let errorCode: string | undefined
    let message = rawMessage
    // Hộp thư Page trả ok:false (FB23, FB24, FB61): tiêu đề ảnh dùng câu đã duyệt của mã như dòng kết quả, không dùng câu thô của khối.
    const inboxCode = status === 'failure' ? pageInboxScreenshotErrorCode(request.blockName, output) : null
    if (inboxCode) {
      const policy = await this.supabase.getErrorPolicy(inboxCode).catch(() => null)
      const text = customerErrorText(policy)
      if (text) { errorCode = inboxCode; message = text }
    }

    if (status === 'error') {
      const runtimeError = this.normalizeRuntimeError(campaign, [this.createScreenshotRunStep(request)], rawMessage)
      errorCode = runtimeError.errorCode
      message = await this.getScreenshotPolicyMessage(runtimeError.errorCode, runtimeError.message)
    }

    const base = {
      status,
      statusLabel: status === 'error' ? 'Lỗi' : 'Thất bại',
      actionName,
      targetName,
      message,
      errorCode
    }
    return { ...base, displayMessage: this.formatScreenshotDisplayMessage(base) }
  }

  private async recordBlockScreenshotEvent(
    account: AutoAccount,
    campaign: Campaign,
    detail: CampaignInputData | null,
    request: BlockScreenshotCaptureRequest,
    page: PageController
  ): Promise<BlockScreenshotProgressLog | null> {
    try {
      const runResult = await this.resolveBlockScreenshotRunResult(campaign, detail, request)
      const screenshot = await captureBlockScreenshot({
        page,
        accountId: request.accountId ?? account.id,
        campaignId: request.campaignId ?? campaign.id,
        runId: request.runId ?? null,
        runStepId: request.runStepId ?? null,
        nodeId: request.nodeId,
        blockName: request.blockName,
        captureReason: request.captureReason
      })
      const eventStatus = runResult.status === 'success'
        ? 'success'
        : runResult.status === 'error'
          ? 'error'
          : 'failed'
      const createdEvents = await campaignRunEventRepo.createCampaignRunEvents([{
        campaignId: request.campaignId ?? campaign.id,
        campaignActionId: campaign.actionId,
        campaignInputId: request.campaignInputId ?? detail?.inputId ?? null,
        campaignInputDataId: request.campaignInputDataId ?? detail?.id ?? null,
        accountId: request.accountId ?? account.id,
        runId: request.runId ?? null,
        runStepId: request.runStepId ?? null,
        nodeId: request.nodeId,
        blockId: request.blockId ?? null,
        blockName: request.blockName ?? null,
        eventType: 'browser_screenshot',
        eventName: 'block_screenshot',
        targetType: 'browser',
        status: eventStatus,
        isUserVisible: true,
        targetUrl: screenshot.browserUrl,
        message: runResult.displayMessage,
        debugData: {
          screenshotPath: screenshot.filePath,
          screenshotFileName: screenshot.fileName,
          screenshotSizeBytes: screenshot.sizeBytes,
          browserUrl: screenshot.browserUrl,
          runResultStatus: runResult.status,
          runResultStatusLabel: runResult.statusLabel,
          runResultMessage: runResult.message,
          runResultDisplay: runResult.displayMessage,
          actionName: runResult.actionName,
          targetName: runResult.targetName,
          errorCode: runResult.errorCode ?? null,
          captureTiming: request.captureTiming,
          captureOn: request.captureOn,
          captureReason: request.captureReason,
          stepStatus: request.stepStatus,
          error: request.error ?? null,
          capturedAt: screenshot.capturedAt,
          blockStartedAt: request.startedAt ?? null,
          blockCompletedAt: request.completedAt ?? null
        }
      }])
      const createdEventId = createdEvents[0]?.id
      const cleanLogMessage = '📸 Ảnh chụp màn hình trạng thái trình duyệt'
      const storedLogMessage = createdEventId
        ? `${cleanLogMessage} <!-- screenshotEventId:${createdEventId} -->`
        : cleanLogMessage
      return {
        runStepId: request.runStepId ?? null,
        nodeId: request.nodeId ?? null,
        blockId: request.blockId ?? null,
        blockName: request.blockName ?? null,
        storedMessage: storedLogMessage,
        realtimeMessage: cleanLogMessage,
        action: {
          type: 'block_screenshot_preview',
          filePath: screenshot.filePath,
          title: runResult.displayMessage
        }
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err)
      console.warn('[campaignScheduler] block screenshot capture failed:', message)
      return null
    }
  }

  private async checkGroupPendingContent(
    account: AutoAccount,
    campaign: Campaign,
    mainPage: PageController,
    options: GroupPendingContentCheckOptions
  ): Promise<GroupPendingContentCheckResult> {
    const url = String(options?.url || '').trim()
    const rawSelector = String(options?.rawSelector || '').trim()
    const linkSelector = String(options?.linkSelector || '').trim()
    const timeoutMs = Math.min(30000, Math.max(5000, Number(options?.timeoutMs || 15000)))

    if (!url) {
      return { ok: false, conclusive: false, url, links: [], error: 'Thiếu URL my_pending_content' }
    }
    if (!rawSelector && !linkSelector) {
      return { ok: false, conclusive: false, url, links: [], error: 'Thiếu selector kiểm tra pending content' }
    }

    const temp = this.backgroundPages.createTemporary(account.id, account.flatformType)
    const title = 'Đang kiểm tra bài chờ duyệt'
    this.setBackgroundPreviewOverride(account.id, campaign.id, temp.page, title)

    try {
      await this.withTimeout(temp.page.navigate(url), timeoutMs, `Timeout mở trang pending content: ${url}`)
      try {
        await this.withTimeout(
          temp.page.waitForSelector("//*[@role='main']", { timeout: Math.min(timeoutMs, 10000), state: 'attached' }),
          Math.min(timeoutMs, 12000),
          'Timeout chờ trang pending content render'
        )
      } catch {
        // Facebook sometimes renders usable links before role=main is visible.
      }
      await new Promise(resolve => setTimeout(resolve, 1200))
      await this.sendBackgroundPreviewSnapshot(account.id, campaign.id, temp.page, title)

      const links = await this.withTimeout(
        temp.page.evaluate<string[]>(`
          const rawSelector = String(__args[0] || '');
          const linkSelector = String(__args[1] || '');

          function xpathAll(xpath) {
            const out = [];
            if (!xpath) return out;
            try {
              const result = document.evaluate(xpath, document, null, XPathResult.ORDERED_NODE_SNAPSHOT_TYPE, null);
              for (let i = 0; i < result.snapshotLength; i++) {
                const item = result.snapshotItem(i);
                if (item) out.push(item);
              }
            } catch {}
            return out;
          }

          function hrefOf(el) {
            return el ? (el.href || el.getAttribute('href') || '') : '';
          }

          function cleanHref(href) {
            if (!href) return '';
            try {
              const url = new URL(href, location.href);
              if (/^(m|mbasic|mobile)\\.facebook\\.com$/i.test(url.hostname)) {
                url.hostname = 'www.facebook.com';
              }
              url.hash = '';
              Array.from(url.searchParams.keys()).forEach(key => {
                if (key.startsWith('__') || key === 'mibextid' || key === 'ref' || key === 'locale') {
                  url.searchParams.delete(key);
                }
              });
              return url.href;
            } catch {
              return String(href || '').trim();
            }
          }

          const links = []
            .concat(xpathAll(rawSelector), xpathAll(linkSelector))
            .map(el => cleanHref(hrefOf(el)))
            .filter(Boolean);

          return Array.from(new Set(links));
        `, rawSelector, linkSelector),
        Math.min(timeoutMs, 10000),
        'Timeout đọc link pending content'
      )

      return {
        ok: true,
        conclusive: true,
        url,
        links: Array.isArray(links) ? links.map(link => String(link || '').trim()).filter(Boolean) : []
      }
    } catch (err) {
      return {
        ok: false,
        conclusive: false,
        url,
        links: [],
        error: err instanceof Error ? err.message : String(err)
      }
    } finally {
      this.clearBackgroundPreviewOverride(account.id, campaign.id)
      temp.destroy()
      await this.sendBackgroundPreviewSnapshot(account.id, campaign.id, mainPage, undefined, 'campaign')
    }
  }

  private async withTimeout<T>(promise: Promise<T>, timeoutMs: number, message: string): Promise<T> {
    let timer: ReturnType<typeof setTimeout> | undefined
    try {
      return await Promise.race([
        promise,
        new Promise<T>((_, reject) => {
          timer = setTimeout(() => reject(new Error(message)), timeoutMs)
        })
      ])
    } finally {
      if (timer) clearTimeout(timer)
    }
  }

  private selectAutomationBrowser(accountId: number, campaignId?: number): void {
    try {
      this.mainWindow.webContents.send(IPC_EVENTS.CAMPAIGN_BROWSER_SELECT, { accountId, campaignId })
    } catch {}
  }

  private setBackgroundPreviewOverride(
    accountId: number,
    campaignId: number,
    page: PageController,
    title?: string
  ): void {
    const key = this.backgroundPreviewKey(accountId, campaignId)
    this.backgroundPreviewOverrides.set(key, { page, title, context: 'campaign' })
  }

  private clearBackgroundPreviewOverride(accountId: number, campaignId: number): void {
    this.backgroundPreviewOverrides.delete(this.backgroundPreviewKey(accountId, campaignId))
  }

  private startBackgroundPreview(accountId: number, campaignId: number, page: PageController): void {
    const key = this.backgroundPreviewKey(accountId, campaignId)
    if (this.backgroundPreviewTimers.has(key)) return

    const capture = async (): Promise<void> => {
      if (this.backgroundPreviewCapturing.has(key)) return
      this.backgroundPreviewCapturing.add(key)
      try {
        const override = this.backgroundPreviewOverrides.get(key)
        await this.sendBackgroundPreviewSnapshot(
          accountId,
          campaignId,
          override?.page || page,
          override?.title,
          override?.context,
          () => this.backgroundPreviewTimers.get(key) === timer
        )
      } catch {
        // Preview is best-effort; workflow steps remain the source of truth.
      } finally {
        if (this.backgroundPreviewTimers.get(key) === timer) this.backgroundPreviewCapturing.delete(key)
      }
    }

    const timer = setInterval(() => void capture(), 2000)
    this.backgroundPreviewTimers.set(key, timer)
    void capture()
  }

  private stopBackgroundPreview(accountId: number, campaignId: number): void {
    const key = this.backgroundPreviewKey(accountId, campaignId)
    const timer = this.backgroundPreviewTimers.get(key)
    if (timer) clearInterval(timer)
    this.backgroundPreviewTimers.delete(key)
    this.backgroundPreviewCapturing.delete(key)
    this.backgroundPreviewOverrides.delete(key)
    try {
      this.mainWindow.webContents.send(IPC_EVENTS.CAMPAIGN_BROWSER_PREVIEW, {
        accountId,
        campaignId,
        active: false,
        timestamp: new Date().toISOString()
      })
    } catch {}
  }

  private stopAllBackgroundPreviews(): void {
    for (const timer of this.backgroundPreviewTimers.values()) {
      clearInterval(timer)
    }
    this.backgroundPreviewTimers.clear()
    this.backgroundPreviewCapturing.clear()
    this.backgroundPreviewOverrides.clear()
  }

  private async sendBackgroundPreviewSnapshot(
    accountId: number,
    campaignId: number,
    page: PageController,
    title?: string,
    context?: string,
    isCurrent?: () => boolean
  ): Promise<void> {
    try {
      if (!page.isConnected()) return
      const image = await page.screenshot()
      if (isCurrent && !isCurrent()) return
      this.mainWindow.webContents.send(IPC_EVENTS.CAMPAIGN_BROWSER_PREVIEW, {
        accountId,
        campaignId,
        active: true,
        image: `data:image/png;base64,${image}`,
        title,
        context,
        timestamp: new Date().toISOString()
      })
    } catch {
      // Preview is best-effort; workflow steps remain the source of truth.
    }
  }

  private backgroundPreviewKey(accountId: number, campaignId: number): string {
    return `${accountId}:${campaignId}`
  }

  private isAdvancedContentEnabled(campaign: Campaign): boolean {
    return campaign.extraSettings?.advancedContentEnabled === true
  }

  private shouldUseAdvancedContent(campaign: Campaign): boolean {
    return this.isAdvancedContentEnabled(campaign) && this.campaignUsesMainContent(campaign)
  }

  private shouldUseAdvancedCommentContent(campaign: Campaign): boolean {
    return this.isAdvancedContentEnabled(campaign) && (
      campaign.actionId === COMMENT_SEEDING_FEED_ACTION_ID ||
      campaign.actionId === COMMENT_SEEDING_POST_ACTION_ID ||
      campaign.actionId === TIKTOK_COMMENT_SEEDING_ACTION_ID
    )
  }

  private campaignUsesCommentIterations(campaign: Campaign): boolean {
    if (isNativeGroupPostShare(campaign.actionId, campaign.extraSettings)) return false
    return campaign.actionId === GROUP_POST_ACTION_ID ||
      campaign.actionId === COMMENT_SEEDING_FEED_ACTION_ID ||
      campaign.actionId === COMMENT_SEEDING_POST_ACTION_ID
  }

  private campaignUsesMainMedia(campaign: Campaign): boolean {
    // SMS uses main text content but never media. All other exclusions and
    // message toggles are shared with the main-content contract below.
    return campaign.actionId !== SMS_SEND_ACTION_ID && this.campaignUsesMainContent(campaign)
  }

  private campaignUsesMessageMedia(campaign: Campaign): boolean {
    return campaign.actionId === MESSAGE_FRIEND_ACTION_ID ||
      campaign.actionId === MESSAGE_UID_ACTION_ID ||
      campaign.actionId === PAGE_INBOX_MESSAGE_ACTION_ID ||
      campaign.actionId === ZALO_MESSAGE_PHONE_ACTION_ID ||
      campaign.actionId === ZALO_MESSAGE_FRIEND_ACTION_ID ||
      campaign.actionId === ZALO_MESSAGE_BIRTHDAY_ACTION_ID ||
      campaign.actionId === ZALO_MESSAGE_GROUP_MEMBER_ACTION_ID ||
      campaign.actionId === ZALO_MESSAGE_GROUP_REALTIME_ACTION_ID ||
      campaign.actionId === ZALO_MESSAGE_REMARKETING_CUSTOMER_ACTION_ID ||
      campaign.actionId === ZALO_MESSAGE_FRIEND_RECOMMENDATION_ACTION_ID ||
      campaign.actionId === ZALO_MESSAGE_GROUP_ACTION_ID ||
      campaign.actionId === EMAIL_SEND_ACTION_ID
  }

  private campaignUsesMainContent(campaign: Campaign): boolean {
    if (isNativeGroupPostShare(campaign.actionId, campaign.extraSettings)) return false
    const extra = campaign.extraSettings || {}
    if (
      campaign.actionId === FIND_DATA_GROUP_ACTION_ID ||
      campaign.actionId === FIND_DATA_SEARCH_ACTION_ID ||
      campaign.actionId === COMMENT_SEEDING_FEED_ACTION_ID ||
      campaign.actionId === COMMENT_SEEDING_POST_ACTION_ID ||
      campaign.actionId === TIKTOK_COMMENT_SEEDING_ACTION_ID ||
      campaign.actionId === NEWSFEED_INTERACTION_ACTION_ID ||
      campaign.actionId === FACEBOOK_JOIN_GROUP_ACTION_ID ||
      campaign.actionId === FACEBOOK_GROUP_INVITE_ACTION_ID ||
      campaign.actionId === ZALO_ADD_GROUP_MEMBER_ACTION_ID ||
      campaign.actionId === ZALO_JOIN_GROUP_LINK_ACTION_ID ||
      campaign.actionId === ZALO_CANCEL_SENT_FRIEND_REQUEST_ACTION_ID ||
      campaign.actionId === VOICE_CALL_ACTION_ID
    ) {
      return false
    }
    if (
      campaign.actionId === MESSAGE_UID_ACTION_ID ||
      campaign.actionId === ZALO_MESSAGE_PHONE_ACTION_ID ||
      campaign.actionId === ZALO_MESSAGE_GROUP_MEMBER_ACTION_ID ||
      campaign.actionId === ZALO_MESSAGE_GROUP_REALTIME_ACTION_ID ||
      campaign.actionId === ZALO_MESSAGE_REMARKETING_CUSTOMER_ACTION_ID ||
      campaign.actionId === ZALO_MESSAGE_FRIEND_RECOMMENDATION_ACTION_ID
    ) {
      return extra.enableMessage === true
    }
    return true
  }

  private getAdvancedContentConfigError(campaign: Campaign, allowMediaOnly: boolean): string | null {
    const usesMainContent = this.shouldUseAdvancedContent(campaign)
    const usesStandaloneCommentContent = this.shouldUseAdvancedCommentContent(campaign)
    if (!usesMainContent && !usesStandaloneCommentContent) return null
    const items = getAdvancedContentItems(campaign.extraSettings)
    if (items.length === 0) {
      return 'Vui lòng thêm ít nhất 1 nội dung nâng cao hoặc chuyển về chế độ Cơ bản.'
    }
    if (campaign.actionId === SMS_SEND_ACTION_ID && items.length > MAX_SMS_ADVANCED_CONTENT_ITEMS) {
      return `Nội dung nâng cao SMS chỉ được tối đa ${MAX_SMS_ADVANCED_CONTENT_ITEMS} mục.`
    }
    if (campaign.actionId === EMAIL_SEND_ACTION_ID) {
      const missingSubjectIndex = items.findIndex(item => {
        const legacySubject = campaign.extraSettings?.advancedContentSource === 'group_snapshot'
          ? ''
          : campaign.extraSettings?.emailSubject ?? ''
        const subject = item.emailSubject ?? legacySubject
        return !String(subject).trim()
      })
      if (missingSubjectIndex >= 0) {
        return `Nội dung nâng cao Email số ${missingSubjectIndex + 1} chưa có tiêu đề.`
      }
    }
    const invalidIndex = usesMainContent && this.isFormattedContentCampaign(campaign)
      ? items.findIndex(item => {
          const hasContent = !isFormattedContentEmpty(item.content)
          const hasMedia = item.mediaOption !== 'none' && Array.isArray(item.mediaItems) && item.mediaItems.length > 0
          return !hasContent && !(allowMediaOnly && hasMedia)
        })
      : findInvalidAdvancedContentItemIndex(items, { allowMediaOnly })
    if (invalidIndex < 0) return null
    return allowMediaOnly
      ? `Nội dung nâng cao số ${invalidIndex + 1} đang rỗng. Vui lòng nhập nội dung hoặc chọn media.`
      : `Nội dung nâng cao số ${invalidIndex + 1} chưa có nội dung.`
  }

  private async prepareSelectedCampaignContent<C>(
    account: AutoAccount, campaign: Campaign, actionCode: string, inputDataId: number | null,
    prepare: (variant: CampaignContentVariant<string>, index: number) => Promise<Omit<PreparedCampaignContent<string, C>, 'variantIndex'>>,
    kind: CampaignContentPreparationOptions['kind'] = 'main', mediaTempPaths: string[] = this.campaignContentMediaPaths.get(campaign.id) || [],
    workflowSignal?: AbortSignal
  ): Promise<PreparedCampaignContent<string, C>> {
    const extra = campaign.extraSettings || {}
    const advanced = kind === 'comment' ? this.shouldUseAdvancedCommentContent(campaign)
      : kind === 'main' && this.shouldUseAdvancedContent(campaign)
    const raw = kind === 'comment' ? extra.commentContent : kind === 'newsfeed_comment'
      ? extra.newsfeedCommentContent : kind === 'friend_request' ? extra.friendRequestMessage : campaign.content
    const variants = kind === 'main' && this.isFormattedContentCampaign(campaign)
      ? splitFormattedContentVariants(raw) : splitSharedContentVariants(raw, { trim: false }).filter(text => text.trim())
    const count = advanced ? getAdvancedContentItems(extra).length : variants.length
    const signal = workflowSignal ?? this.activeV2Aborts.get(campaign.id)?.signal
    return prepareCampaignContent({
      variantCount: count,
      signal,
      takeIndex: variantCount => {
        const engineTaker = this.engineContentIndexTakers.get(campaign.id)
        if (engineTaker) return engineTaker(actionCode, variantCount)
        const runtimeClaimToken = this.campaignRunBoundaries.get(campaign.id)?.runtimeClaimToken
        const runtimeUnitToken = this.activeCampaignRunUnits.get(campaign.id)?.runtimeUnitToken
        if (!runtimeClaimToken || !runtimeUnitToken) throw new Error('Thiếu quyền sở hữu lượt để lấy nội dung chiến dịch')
        return takeCampaignContentIndex({ campaignId: campaign.id, accountId: account.id,
          runtimeTarget: this.runtimeTarget, runtimeClaimToken, runtimeUnitToken, inputDataId, actionCode, variantCount })
      },
      variant: async index => {
        const item = advanced ? selectAdvancedContentItem(extra, index) : null
        const postWithBackground = !this.isFormattedContentCampaign(campaign) && extra.postWithBackground === true &&
          (campaign.actionId === 'facebook_timeline_post' || campaign.actionId === GROUP_POST_ACTION_ID ||
            (campaign.actionId === PAGE_POST_ACTION_ID && extra.pagePostMode === 'ui'))
        let media: string[] = []
        if (kind === 'main') {
          media = await this.resolveCampaignMediaForIndex(campaign, index, postWithBackground, mediaTempPaths,
            extra.postAsReels === true ? 1 : undefined, workflowSignal)
        } else if (kind === 'comment' && campaign.actionId !== TIKTOK_COMMENT_SEEDING_ACTION_ID) {
          // TikTok: comment chỉ có chữ (form không cho chọn media), không tải media của mục nội dung nâng cao.
          media = advanced ? await this.resolveAdvancedCommentMedia(item, mediaTempPaths)
            : await this.resolveAdvancedCommentMedia({ id: 'comment', content: '', mediaItems: extra.commentImages || [],
              mediaOption: extra.commentImageOption || 'none', randomMediaCount: 1 }, mediaTempPaths)
        }
        if (campaign.actionId.startsWith('facebook_') && media.some(path => !isImageOrVideoMediaSource('', path))) {
          throw new Error('Media Facebook chỉ hỗ trợ ảnh hoặc video')
        }
        if (kind === 'main' && campaign.actionId === PAGE_POST_ACTION_ID && (extra.pagePostMode || 'api') === 'api' &&
          media.some(path => !isImageMediaSource('', path))) throw new Error('Đăng fanpage bằng API hiện chỉ hỗ trợ ảnh')
        if (kind === 'main' && campaign.actionId === 'facebook_timeline_post' && extra.postAsReels === true &&
          !postWithBackground && (media.length !== 1 || !isVideoMediaSource('', media[0]))) {
          throw new Error('Đăng Reels cần đúng 1 video hợp lệ cho mỗi lượt chạy')
        }
        return { content: item?.content ?? variants[index] ?? '', media,
          subject: campaign.actionId === EMAIL_SEND_ACTION_ID
            ? String(item?.emailSubject ?? (advanced && extra.advancedContentSource === 'group_snapshot' ? '' : extra.emailSubject || ''))
            : undefined }
      },
      prepare
    })
  }

  private async prepareFacebookCampaignContent(
    account: AutoAccount, campaign: Campaign, detail: CampaignInputData | null, page: PageController | null,
    options: CampaignContentPreparationOptions, metadata: BlockRuntimeMetadata, mediaTempPaths: string[], workflowSignal?: AbortSignal
  ): Promise<PreparedCampaignContent<string>> {
    const kind = options.kind || 'main'
    const actionCode = options.actionCode || (kind === 'comment' || kind === 'newsfeed_comment' ? 'fb_comment'
      : this.getPostActionCode(campaign) || this.getMessageActionCode(campaign))
    return this.prepareSelectedCampaignContent(account, campaign, actionCode, detail?.id ?? null, async variant => {
      const signal = workflowSignal ?? this.activeV2Aborts.get(campaign.id)?.signal
      const extra = campaign.extraSettings || {}
      const formatted = kind === 'main' && this.isFormattedContentCampaign(campaign)
      const ai = async (code: string, content: string, question = content): Promise<string> => {
        try {
          const result = await callAiUsing(code, { content, question, source: 'aka_agent' }, {
            ...metadata, campaignId: campaign.id, accountId: account.id,
            organizationId: campaign.organizationId ?? account.organizationId ?? null
          })
          signal?.throwIfAborted()
          if (!result.ok || !result.content?.trim()) throw new Error(result.error || 'AI trả về nội dung rỗng')
          return result.content.trim()
        } catch (error) {
          signal?.throwIfAborted()
          await this.logCampaignProgress(campaign, `⚠️ AI viết lại nội dung lỗi, dùng nội dung gốc: ${getErrorMessage(error)}`).catch(() => {})
          return content
        }
      }
      let source = String(options.sourceText || '')
      if (source && extra.copyContentFromSource === true && extra.rewriteSourceContentWithAI === true && extra.sourceContentAiPrompt) {
        const prompt = String(extra.sourceContentAiPrompt)
        source = await ai('fb_rewrite_source_content_ai', source,
          /\[content\]/i.test(prompt) ? prompt.replace(/\[content\]/gi, source) : `${prompt}\nNội dung: ${source}`)
      }
      let name = String(options.recipientName || detail?.name || '').trim()
      if (!name && options.resolveFullNameFromPage && page && /#\{\s*(FULL_NAME|FIRST_NAME|LAST_NAME|MIDDLE_NAME)\s*\}/i.test(variant.content)) {
        const xpath = "//*[contains(@class,'xxymvpz x1dyh7pn')]"
        if (await page.waitForSelector(xpath, { timeout: 3000 }).catch(() => false)) name = String(await page.getText(xpath).catch(() => '')).trim()
      }
      // Tên / Họ / Tên đệm tách từ cùng tên như #{FULL_NAME} (docs/NAME_PERSONALIZATION_PLAN.md).
      const nameParts = splitPersonName(name)
      const render = (text: string): string => fillCampaignNameTokens(this.renderSpinContent(text)
        .replace(/#\{\s*FULL_NAME\s*\}/gi, () => name), nameParts, { loose: true })
        .replace(/#\{\s*(TODAY|TOMORROW|YESTERDAY)\s*(?:\(\s*(DD\/MM\/YYYY|MM\/DD\/YYYY)\s*\))?\s*\}/gi,
          (_match, key, format) => {
            const date = new Date()
            date.setDate(date.getDate() + (String(key).toUpperCase() === 'TOMORROW' ? 1 : String(key).toUpperCase() === 'YESTERDAY' ? -1 : 0))
            const dd = String(date.getDate()).padStart(2, '0'), mm = String(date.getMonth() + 1).padStart(2, '0')
            return String(format).toUpperCase() === 'MM/DD/YYYY' ? `${mm}/${dd}/${date.getFullYear()}` : `${dd}/${mm}/${date.getFullYear()}`
          })
      const combined = source ? (formatted
        ? [plainTextToFormattedContent(source), variant.content].filter(Boolean).join('<p><br></p>')
        : [source, variant.content].filter(Boolean).join('\n\n')) : variant.content
      let content = formatted ? transformFormattedContentText(combined, render) : render(combined)
      const rewriteEnabled = kind === 'comment'
        ? extra.rewriteCommentContentEachRun === true
        : extra.rewriteContentEachRun === true
      if (kind === 'newsfeed_comment' && extra.newsfeedCommentUseAI === true) {
        const prompt = content.replace(/\[post\]/gi, options.postContent || '').replace(/\[name_post\]/gi, options.postName || '')
          || `Viết một bình luận ngắn, tự nhiên cho bài viết sau:\n${options.postContent || ''}`
        content = await ai('fb_newsfeed_check_comment', content, prompt)
      } else if (!formatted && rewriteEnabled && content.trim() && options.rewriteCode) {
        content = await ai(options.rewriteCode, content)
      }
      return { content, media: [...variant.media, ...(options.sourceMedia || [])], subject: variant.subject }
    }, kind, mediaTempPaths, workflowSignal)
  }

  private getRawCampaignContentForIndex(campaign: Campaign, index: number): string {
    if (this.shouldUseAdvancedContent(campaign)) {
      const selected = selectAdvancedContentItem(campaign.extraSettings, index)?.content || ''
      return this.isFormattedContentCampaign(campaign)
        ? sanitizeFormattedContent(selected)
        : selected
    }

    if (this.isFormattedContentCampaign(campaign)) {
      return this.cycleVariant(splitFormattedContentVariants(campaign.content), index)
    }

    const variants = campaign.extraSettings?.zaloOptOutLinkEnabled && ZALO_MESSAGE_OPT_OUT_ACTION_IDS.has(campaign.actionId)
      ? splitSharedContentVariants(campaign.content, { trim: false }).filter(part => part.trim())
      : this.splitContentVariants(campaign.content)
    return this.cycleVariant(variants, index)
  }

  private resolveCampaignContentRotation(
    campaign: Campaign,
    fallbackIndex: number
  ): { index: number; count: number } {
    // Page targets start at index zero again on each scheduled execution.
    // Persist their content/media cursor just like no-input timeline posts.
    if (campaign.actionId !== 'facebook_timeline_post' && campaign.actionId !== PAGE_POST_ACTION_ID) {
      return { index: fallbackIndex, count: 0 }
    }

    const count = this.shouldUseAdvancedContent(campaign)
      ? getAdvancedContentItems(campaign.extraSettings).length
      : this.splitContentVariants(campaign.content).length
    if (count <= 1) return { index: 0, count }

    const rawIndex = Math.floor(Number(campaign.extraSettings?.contentRotationIndex ?? 0))
    const index = Number.isFinite(rawIndex)
      ? ((rawIndex % count) + count) % count
      : 0
    return { index, count }
  }

  private async advanceCampaignContentRotation(
    campaign: Campaign,
    rotation: { index: number; count: number }
  ): Promise<void> {
    if (
      (campaign.actionId !== 'facebook_timeline_post' && campaign.actionId !== PAGE_POST_ACTION_ID) ||
      rotation.count <= 1
    ) return

    const latestCampaign = await this.supabase.getCampaign(campaign.id)
    if (!latestCampaign) throw new Error('Không tìm thấy chiến dịch để cập nhật lượt nội dung kế tiếp')

    const latestExtra = latestCampaign.extraSettings || {}
    const rawLatestIndex = Math.floor(Number(latestExtra.contentRotationIndex ?? 0))
    const latestIndex = Number.isFinite(rawLatestIndex)
      ? ((rawLatestIndex % rotation.count) + rotation.count) % rotation.count
      : 0

    // A config edit that wins while the workflow is running owns the next
    // cursor. Do not overwrite it with the stale index used by this run.
    if (latestIndex !== rotation.index) return

    const nextExtraSettings = {
      ...latestExtra,
      contentRotationIndex: (rotation.index + 1) % rotation.count
    }
    const updated = await this.updateCampaignAndBroadcast(campaign.id, {
      extraSettings: nextExtraSettings
    })
    campaign.extraSettings = updated.extraSettings
  }

  private async resolveCampaignMediaForIndex(
    campaign: Campaign,
    index: number,
    postWithBackground: boolean,
    mediaTempPaths: string[] = [],
    randomMediaCountOverride?: number,
    signal?: AbortSignal
  ): Promise<string[]> {
    if (postWithBackground) return []

    if (this.shouldUseAdvancedContent(campaign)) {
      const advancedItem = selectAdvancedContentItem(campaign.extraSettings, index)
      if (!advancedItem) return []
      return this.resolveMediaSelection(
        advancedItem.mediaItems || [],
        advancedItem.mediaOption || 'none',
        randomMediaCountOverride ?? (advancedItem.randomMediaCount || 3),
        mediaTempPaths,
        signal
      )
    }

    const extra = campaign.extraSettings || {}
    return this.resolveMediaSelection(
      campaign.images || [],
      extra.imageOption || 'all',
      randomMediaCountOverride ?? (extra.randomImageCount || 3),
      mediaTempPaths,
      signal
    )
  }

  private async resolveAdvancedCommentMedia(
    item: CampaignAdvancedContentItem | null,
    mediaTempPaths: string[] = []
  ): Promise<string[]> {
    if (!item || item.mediaOption === 'none') return []
    const mediaItems = Array.isArray(item.mediaItems) ? item.mediaItems : []
    if (mediaItems.length === 0) return []
    if (mediaItems.some(media => this.hasDeclaredMediaSource(media) && !this.isCampaignMediaImageOrVideo(media))) {
      throw new Error('Media comment Facebook chỉ hỗ trợ ảnh hoặc video')
    }

    // Facebook comment supports one image or video. `random` chooses one from
    // item's snapshot; `all` deterministically uses its first snapshot media.
    return item.mediaOption === 'random'
      ? this.resolveMediaSelection(mediaItems, 'random', 1, mediaTempPaths)
      : this.resolveMediaSelection(
          mediaItems.filter(media => this.hasDeclaredMediaSource(media)).slice(0, 1),
          'all',
          1,
          mediaTempPaths
        )
  }

  /**
   * Cập nhật campaign xong push luôn ra renderer để UI hiện status realtime.
   */
  private async finalizeClaimedServerZaloCampaign(
    id: number,
    note?: string | null
  ): Promise<{ finalized: ZaloServerCampaignFinalization; campaign: Campaign }> {
    const finalized = await this.supabase.finalizeZaloServerCampaign(id, note)
    if (!finalized.ok) {
      throw new Error(`Không thể hoàn tất chiến dịch Zalo Server (${finalized.reason}).`)
    }
    const current = await this.supabase.getCampaign(id)
    if (!current) {
      throw new Error('Không tìm thấy chiến dịch Zalo Server sau khi hoàn tất atomic.')
    }
    return { finalized, campaign: current }
  }

  private async finishServerZaloFinalizationBoundary(
    campaign: Campaign,
    finalized: ZaloServerCampaignFinalization
  ): Promise<void> {
    if (
      finalized.reason !== 'account_control_won' &&
      finalized.reason !== 'campaign_control_won' &&
      finalized.reason !== 'pending_input_remaining'
    ) {
      return
    }

    this.serverZaloPauseBoundaries.delete(campaign.id)
    await this.releaseRunningAccount(finalized.accountId || campaign.accountId)
    try { this.mainWindow.webContents.send(IPC_EVENTS.ACCOUNT_STATUS_UPDATED) } catch {}

    if (finalized.reason === 'pending_input_remaining') return

    if (finalized.reason === 'account_control_won') {
      const message = finalized.accountStatus === 'tạm dừng'
        ? '⏸ Đã hoàn thành lượt hiện tại và tạm dừng tài khoản.'
        : '🔄 Đã hoàn thành lượt hiện tại và áp dụng trạng thái mới của tài khoản.'
      await this.logCampaignProgress(campaign, message)
      return
    }

    const message = finalized.campaignStatus === 'tạm dừng'
      ? '⏸ Đã hoàn thành lượt hiện tại và tạm dừng chiến dịch.'
      : '🔄 Đã hoàn thành lượt hiện tại và áp dụng trạng thái mới của chiến dịch.'
    await this.logCampaignProgress(campaign, message)
  }

  private async updateCampaignAndBroadcast(id: number, updates: Partial<Campaign>): Promise<Campaign> {
    if (updates.status !== undefined && updates.status !== 'đang chạy') await this.restoreFacebookPageIdentity(id)
    let updated: Campaign
    if (updates.status === 'hoàn thành' && this.claimedServerZaloCampaignIds.has(id)) {
      const result = await this.finalizeClaimedServerZaloCampaign(id, updates.note)
      updated = result.campaign
    } else if (updates.status === 'hoàn thành') {
      const campaign = await this.supabase.getCampaign(id)
      if (!campaign) throw new Error('Không tìm thấy chiến dịch trước khi kiểm tra data để hoàn thành.')
      const nonFinalizationUpdates = { ...updates }
      delete nonFinalizationUpdates.status
      delete nonFinalizationUpdates.note
      if (Object.keys(nonFinalizationUpdates).length > 0) {
        await this.supabase.updateCampaign(id, nonFinalizationUpdates)
      }
      if (campaign.dataTargetSourceMode === 'data_group') {
        await this.supabase.finalizeDataGroupCampaign(
          id,
          updates.note,
          this.dataGroupRuntimeContext()
        )
      } else {
        await this.supabase.finalizeCampaign(id, updates.note)
      }
      const finalizedCampaign = await this.supabase.getCampaign(id)
      if (!finalizedCampaign) throw new Error('Không tìm thấy chiến dịch sau khi kiểm tra data để hoàn thành.')
      updated = finalizedCampaign
    } else if (updates.status !== undefined && this.claimedServerZaloCampaignIds.has(id)) {
      updated = await this.supabase.updateClaimedZaloServerCampaign(id, updates)
    } else {
      updated = await this.supabase.updateCampaign(id, updates)
    }
    if (updates.note === CAMPAIGN_PAUSE_PENDING_NOTE && updated.note === CAMPAIGN_PAUSE_PENDING_NOTE) {
      recordAccountLog({ accountId: updated.accountId, campaignId: id, eventType: 'campaign_pause_requested',
        message: 'Đã nhận yêu cầu tạm dừng; đang chờ lượt hiện tại kết thúc.' })
    }
    this.broadcastCampaignUpdate(
      updated,
      updates.extraSettings !== undefined ? { invalidateConfig: true } : undefined
    )
    return updated
  }

  private async updateRunningCampaignAndBroadcast(
    id: number,
    updates: Pick<Campaign, 'status' | 'note'> & Partial<Pick<Campaign, 'schedule'>>
  ): Promise<Campaign> {
    if (updates.status !== 'đang chạy') await this.restoreFacebookPageIdentity(id)
    const updated = this.claimedServerZaloCampaignIds.has(id)
      ? await this.supabase.updateClaimedZaloServerCampaign(id, updates)
      : await this.supabase.updateRunningDesktopCampaign(id, updates)
    this.broadcastCampaignUpdate(updated)
    return updated
  }

  private broadcastCampaignUpdate(
    campaign: Pick<Campaign, 'id' | 'updatedAt' | 'status' | 'note'> & {
      accountId?: number
      name?: string
      schedule?: string | null
      lastRunAt?: string | null
    },
    options?: { invalidateConfig?: true }
  ): void {
    if (campaign.accountId !== undefined) {
      recordCampaignState({ id: campaign.id, accountId: campaign.accountId, name: campaign.name, status: campaign.status, note: campaign.note })
    }
    try {
      const signal: CampaignSummaryRefreshSignal = {
        id: campaign.id,
        updatedAt: campaign.updatedAt,
        status: campaign.status,
        note: campaign.note,
        ...(options?.invalidateConfig ? { invalidateConfig: true } : {})
      }
      if ('schedule' in campaign) signal.schedule = campaign.schedule ?? null
      if ('lastRunAt' in campaign) signal.lastRunAt = campaign.lastRunAt ?? null
      this.mainWindow.webContents.send(IPC_EVENTS.CAMPAIGN_STATUS_UPDATED, signal)
    } catch {
      // Window may be closed
    }
  }

  private async broadcastClaimedRuntimeState(campaignId: number): Promise<void> {
    try {
      const claimedCampaign = await this.supabase.getCampaign(campaignId)
      if (claimedCampaign) this.broadcastCampaignUpdate(claimedCampaign)
    } catch (error) {
      console.warn(`Campaign ${campaignId} was claimed but could not be reloaded for broadcast:`, error)
    }

    try {
      this.mainWindow.webContents.send(IPC_EVENTS.ACCOUNT_STATUS_UPDATED)
    } catch {
      // Window may be closed
    }
  }

  /**
   * Cập nhật account xong push event để panel tài khoản reload realtime.
   */
  private async updateAccountAndBroadcast(id: number, updates: Partial<AutoAccount>): Promise<AutoAccount> {
    if (updates.status !== undefined && updates.status !== 'đang chạy') {
      for (const [campaignId, identity] of this.facebookPageIdentities) {
        if (identity.campaign.accountId === id) await this.restoreFacebookPageIdentity(campaignId)
      }
    }
    const updated = updates.status !== undefined && this.claimedServerZaloAccountIds.has(id)
      ? await this.supabase.updateClaimedZaloServerAccount(id, updates)
      : await this.supabase.updateAccount(id, updates)
    try {
      this.mainWindow.webContents.send(IPC_EVENTS.ACCOUNT_STATUS_UPDATED)
    } catch {
      // Window may be closed
    }
    return updated
  }

  private async releaseRunningAccount(accountId: number): Promise<void> {
    for (const [campaignId, identity] of this.facebookPageIdentities) {
      if (identity.campaign.accountId === accountId) await this.restoreFacebookPageIdentity(campaignId)
    }
    if (this.zaloRuntimeClaimsAbandoned && this.activeZaloAccountRuns.has(accountId)) return
    const account = await this.supabase.getAccount(accountId)
    if (!account || account.status !== 'đang chạy') return
    if (account.flatformType === 'zalo') {
      const released = await this.supabase.releaseZaloAccountRuntimeOperation(
        accountId,
        this.runtimeTarget,
        'chờ xử lý'
      )
      if (released) {
        try { this.mainWindow.webContents.send(IPC_EVENTS.ACCOUNT_STATUS_UPDATED) } catch {}
      }
      return
    }
    await this.updateAccountAndBroadcast(accountId, { status: 'chờ xử lý' })
  }

  private async pauseBeforePageIdentityTarget(account: AutoAccount, campaign: Campaign, reason: string): Promise<void> {
    // No action node ran. Release this unstarted unit without consuming its data.
    await this.restoreFacebookPageIdentity(campaign.id)
    if (!await this.settleActiveCampaignRunUnit(account, campaign, true)) return
    await this.updateCampaignAndBroadcast(campaign.id, { status: 'tạm dừng', note: reason })
    await this.logCampaignProgress(campaign, `⚠️ ${reason}`)
    await this.releaseRunningAccount(account.id)
  }

  /** Hạn một lần chuyển về danh tính ban đầu (tính theo thời gian máy thức); app đang thoát thì giữ hạn ngắn. */
  private pageIdentityRestoreOptions(): PageIdentityRestoreOptions {
    return { budgetMs: this.running ? PAGE_IDENTITY_RESTORE_BUDGET_MS : PAGE_IDENTITY_RESTORE_SHUTDOWN_BUDGET_MS }
  }

  private async restoreFacebookPageIdentity(campaignId: number): Promise<void> {
    const identity = this.facebookPageIdentities?.get(campaignId)
    if (!identity) return
    const accountId = identity.campaign.accountId
    try {
      await identity.restore((workflow, variables, page, context) => {
        this.setBackgroundPreviewOverride(accountId, campaignId, page, 'Đang chuyển về danh tính ban đầu')
        this.startBackgroundPreview(accountId, campaignId, page)
        return this.engineV2.run(workflow, variables, page, context)
      }, {
        accountId, campaignId, organizationId: identity.campaign.organizationId,
        persist: true,
        onLog: entry => {
          try { this.mainWindow.webContents.send(IPC_EVENTS_V2.RUN_LOG, { runKey: `campaign-${campaignId}`, ...entry }) } catch {}
        },
        onStepProgress: step => {
          try { this.mainWindow.webContents.send(IPC_EVENTS_V2.RUN_PROGRESS, { runKey: `campaign-${campaignId}`, step }) } catch {}
        }
      }, this.pageIdentityRestoreOptions())
    } catch (error) {
      if (!this.facebookPageRestoreFailures.has(campaignId)) {
        this.facebookPageRestoreFailures.add(campaignId)
        this.boundaryStoppedAccountQueues.add(accountId)
        const note = `Không chuyển về được danh tính ban đầu: ${getErrorMessage(error)} Vui lòng kiểm tra trình duyệt trước khi tiếp tục.`
        // Bypass the normal exit hooks to avoid recursive cleanup. The owned
        // campaign/account must remain paused if atomic failure cleanup follows.
        const account = await this.supabase.getAccount(accountId).catch(() => null)
        if (account?.status === 'đang chạy') {
          await this.supabase.updateAccount(accountId, { status: 'tạm dừng' }).catch(() => {})
          try { this.mainWindow.webContents.send(IPC_EVENTS.ACCOUNT_STATUS_UPDATED) } catch {}
        }
        const updated = await this.supabase.updateRunningDesktopCampaign(campaignId, { status: 'tạm dừng', note }).catch(() => null)
        if (updated) this.broadcastCampaignUpdate(updated)
        await this.logCampaignProgress(campaignId, `⚠️ ${note}`).catch(() => {})
      }
      throw error
    } finally {
      if (this.backgroundPreviewTimers.has(this.backgroundPreviewKey(accountId, campaignId))) {
        this.stopBackgroundPreview(accountId, campaignId)
      }
    }
  }

  private async resolveMediaSelection(
    availableMedia: CampaignMediaInput[],
    option: 'none' | 'all' | 'random',
    randomCount: number,
    mediaTempPaths: string[] = [],
    signal?: AbortSignal
  ): Promise<string[]> {
    if (option === 'none') return []
    const declaredMedia = (Array.isArray(availableMedia) ? availableMedia : [])
      .filter(item => this.hasDeclaredMediaSource(item))
    const candidateLimit = option === 'random'
      ? Math.max(1, randomCount || 1)
      : Number.MAX_SAFE_INTEGER
    const candidates = option === 'random'
      ? [...declaredMedia].sort(() => 0.5 - Math.random()).slice(0, candidateLimit)
      : declaredMedia
    const resolved: string[] = []

    for (const item of candidates) {
      resolved.push(await this.resolveCampaignMediaSource(item, mediaTempPaths, signal))
    }

    return resolved
  }

  private hasDeclaredMediaSource(item: CampaignMediaInput): boolean {
    return hasDeclaredMediaSource(item)
  }

  private isCampaignMediaImageOrVideo(item: CampaignMediaInput): boolean {
    if (typeof item === 'string') return isImageOrVideoMediaSource('', item)
    return isImageOrVideoMediaSource(item.mimeType, item.localPath, item.cloudUrl, item.name)
  }

  // Một bản dùng chung với engine v2 (campaignMediaSource.ts).
  private async resolveCampaignMediaSource(item: CampaignMediaInput, mediaTempPaths: string[] = [], signal?: AbortSignal): Promise<string> {
    return resolveCampaignMediaSource(item, mediaTempPaths, signal)
  }

  private async downloadCampaignMediaUrl(url: string, mediaName: string, mediaTempPaths: string[] = []): Promise<string> {
    return downloadCampaignMediaUrl(url, mediaName, mediaTempPaths)
  }

  private getMediaDownloadExtension(url: string, contentType: string, mediaName: string): string {
    return getMediaDownloadExtension(url, contentType, mediaName)
  }

  private getCampaignMediaName(item: CampaignMediaInput): string {
    return getCampaignMediaName(item)
  }

  private isCampaignMediaResolveError(err: unknown): err is CampaignMediaResolveError {
    return err instanceof CampaignMediaResolveError
  }

  private async pauseCampaignForMediaError(campaign: Campaign, detail: CampaignInputData | null, error: CampaignMediaResolveError): Promise<void> {
    const note = error.message
    console.warn(`[CampaignScheduler] ${note}`)
    if (detail) {
      await this.supabase.updateCampaignInputData(detail.id, { status: 'chờ xử lý', note })
    }
    await this.updateCampaignAndBroadcast(campaign.id, { status: 'tạm dừng', note })
    await this.logCampaignProgress(campaign, `❌ Tạm dừng chiến dịch "${campaign.name}": ${note}`)
  }

  private cleanupCampaignMediaTempFiles(paths: string[]): void {
    cleanupCampaignMediaTempFiles(paths)
  }

  /**
   * Tách nội dung theo dấu `|` thành mảng biến thể (đã trim, bỏ rỗng).
   * Nếu input rỗng/null → `[]`; nếu không có dấu `|` → `[raw]`.
   * Dùng cho cả `content` và `commentContent`.
   */
  private splitContentVariants(raw: string | undefined | null): string[] {
    return splitSharedContentVariants(raw)
  }

  /**
   * Chọn biến thể theo chỉ số (cycle). `index` vượt quá length sẽ modulo về
   * đầu. Mảng rỗng → `''`.
   */
  private cycleVariant(variants: string[], index: number): string {
    if (variants.length === 0) return ''
    const safeIdx = ((index % variants.length) + variants.length) % variants.length
    return variants[safeIdx]
  }

  private renderSpinContent(raw: string | undefined | null): string {
    return renderContentSpin(raw)
  }
}
