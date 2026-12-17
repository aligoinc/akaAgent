import type { ColumnFilterRequest, DataTableSource } from './dataColumnFilters'
import type { GroupAccess } from './groupSharing'
import type { ZaloEngagement, EngagementFilter } from './zaloCampaignEngagement'
import type { SendExclusionsByAccount } from './campaignSendExclusion'
import { normalizeVietnamMobilePhone, type VietnamMobileCarrier } from './phone'
import type { ZaloTagSettingsByAccountId } from './zaloAuxiliaryActions'

// ============================================
// Campaign Automation Types
// ============================================

export type VoiceCallCapabilityStatus =
  | 'exact_profile'
  | 'fallback_ready'
  | 'unavailable'
  | 'blocked'
  // Backward-compatible aliases emitted by early capability builds.
  | 'exact'
  | 'fallback'

export interface MobileVoiceCallCapability {
  capabilityVersion?: number
  capabilityStatus?: VoiceCallCapabilityStatus
  status?: VoiceCallCapabilityStatus
  manufacturer?: string
  model?: string
  sdkInt?: number
  defaultDialerPackage?: string
  defaultDialerVersion?: string
  dialerPackage?: string
  dialerVersion?: string
  selectedSimSlot?: number
  selectedSubscriptionId?: number
  callPhoneGranted?: boolean
  callPermissionGranted?: boolean
  accessibilityEnabled?: boolean
  profileKey?: string
  profileCode?: string
  profileVersion?: number
  answerDetectionMode?: 'profile' | 'accessibility_profile' | 'fallback_delay'
  detectionMode?: 'profile' | 'accessibility_profile' | 'fallback_delay'
  fallbackDelaySeconds?: number
  heartbeatAt?: string
  lastHeartbeatAt?: string
  blockedReason?: string
}

export interface MobileDeviceInfo extends Record<string, unknown> {
  voiceCall?: MobileVoiceCallCapability
}

export interface VoiceCallCampaignSettings {
  schemaVersion: 1
  fallbackDelaySeconds: number
  maxAudioSeconds: number
  noRetry: true
}

export interface AutoAccount {
  isAkaAgentEnabled?: boolean
  isAkachatEnabled?: boolean
  appAccess?: import('./appAccess').AppAccessFlags
  id: number
  name: string
  flatformType: string
  /** V738: trang BĐS của tài khoản Website (batdongsan, nhatot…); null = tài khoản Website chung (quét data). */
  webSite?: import('./listingPost').ListingSite | null
  /** Last verified Facebook identity; retained after logout. Not unique. */
  facebookUid?: string | null
  facebookLoginManaged?: boolean
  facebookRandomRunEnabled?: boolean
  facebookRandomRunRevision?: number
  facebookWebEnrichmentEnabled?: boolean
  facebookWebEnrichmentRevision?: number
  /** DB fence for cancellable Facebook login claims; never a Facebook UID. */
  facebookLoginClaimGeneration?: number
  /** Zalo runtime subtype. Always false for non-Zalo accounts. */
  isZaloShowWeb: boolean
  /** Zalo zca-js runtime hosted by akaAgent Server. Always false for Web/non-Zalo accounts. */
  isZaloServer: boolean
  username?: string | null
  password?: string | null
  mobileDeviceId?: string | null
  mobileDeviceInfo?: MobileDeviceInfo | null
  mobileDeviceRegisteredAt?: string | null
  mobileDeviceLastSeenAt?: string | null
  loginStatus: string
  status: string
  isActive: boolean
  /** True when at least one account action is currently restricted. */
  hasDisabledActions?: boolean
  rateLimitMinutes?: number | null
  accountGroupId?: number | null
  accountGroupName?: string | null
  accountGroupSettings?: AccountGroupSettings | null
  proxyId?: number | null
  proxyName?: string | null
  proxyProtocol?: ProxyProtocol | null
  proxyHost?: string | null
  proxyPort?: number | null
  zaloAccountId?: number | null
  zaloUid?: string | null
  zaloDisplayName?: string | null
  zaloPhone?: string | null
  zaloAvatarUrl?: string | null
  hasZaloSession?: boolean
  zaloSessionUpdatedAt?: string | null
  zaloSessionLastVerifiedAt?: string | null
  zaloSessionLastError?: string | null
  hasEmailSession?: boolean
  emailSessionUpdatedAt?: string | null
  emailSessionLastVerifiedAt?: string | null
  emailSessionLastError?: string | null
  isDelete: boolean
  staffId?: number
  organizationId?: number
  createdAt?: string
  updatedAt?: string
}

export interface ZaloAccount {
  id: number
  zaloUid: string
  displayName?: string | null
  phone?: string | null
  avatarUrl?: string | null
  metadata?: Record<string, unknown>
  lastSeenAt?: string | null
  createdAt?: string
  updatedAt?: string
}

export interface ZaloSessionCredentials {
  cookie: unknown
  imei: string
  userAgent: string
  language?: string
}

/** SMTP config cho 1 tài khoản email (lưu trong auto_accounts.email_session jsonb). */
export interface EmailAccountConfig {
  brandName?: string   // Thương hiệu — tên hiển thị người gửi
  host: string         // Server name
  port: number         // mặc định 587 (STARTTLS); 465 khi secure
  secure: boolean      // ô SSL
  user: string         // Username (auth)
  pass: string         // Password (auth)
  fromEmail: string    // Email gửi (địa chỉ From, có thể khác user)
  replyTo?: string     // Email nhận phản hồi
  cc?: string          // Email CC
}

export interface EmailSessionCheckResult {
  success: boolean
  loggedIn: boolean
  status: string
  reason?: string
  account?: AutoAccount
}

export interface CampaignMediaSnapshot {
  name: string
  localPath?: string | null
  cloudUrl?: string | null
  mimeType?: string | null
  sizeBytes?: number | null
  provider?: string | null
}

export type CampaignMediaInput = string | CampaignMediaSnapshot

export interface CampaignAdvancedContentItem {
  id: string
  content: string
  mediaOption?: 'none' | 'all' | 'random'
  mediaItems?: CampaignMediaInput[]
  randomMediaCount?: number
  /** Email subject captured together with this advanced-content variant. */
  emailSubject?: string
  /** Source metadata is a save-time snapshot; runtimes must not query the template tables. */
  sourceTemplateId?: number
  sourceTemplateName?: string
  sourceVariantIndex?: number
}

export const MEDIA_IMAGE_MAX_SIZE_BYTES = 5 * 1024 * 1024
export const MEDIA_FILE_MAX_SIZE_BYTES = 25 * 1024 * 1024
export const MEDIA_LIBRARY_MAX_FILES_SETTING_KEY = 'media.so_luong_file_toi_da'
export const MEDIA_LIBRARY_DEFAULT_MAX_FILES_PER_STAFF = 1_000

export interface MediaFile {
  id: number
  provider: string
  originalName: string
  localPath?: string | null
  cloudUrl: string
  objectKey?: string | null
  mimeType?: string | null
  sizeBytes?: number | null
  isDelete: boolean
  staffId?: number
  organizationId?: number | null
  createdAt?: string
  updatedAt?: string
}

export interface MediaGroup {
  id: number
  name: string
  fileCount?: number
  isDelete: boolean
  staffId?: number
  organizationId?: number | null
  createdAt?: string
  updatedAt?: string
}

export interface MediaGroupMembership {
  groupId: number
  mediaFileId: number
}

export interface MediaGroupListResult {
  groups: MediaGroup[]
  memberships: MediaGroupMembership[]
}

export interface MediaStorageSettings {
  provider: string
  endpointUrl: string
  accessKeyId: string
  secretAccessKey?: string
  bucket: string
  publicBaseUrl: string
  keyPrefix?: string
  maxFilesPerStaff: number
  isConfigured?: boolean
  secretAccessKeyMasked?: boolean
}

export interface MediaUploadFailure {
  localPath: string
  error: string
}

export interface MediaDownloadResult {
  canceled: boolean
  downloaded: number
  failed: number
}

export interface MediaClipboardImageInput {
  name?: string | null
  dataUrl: string
  mimeType?: string | null
  sizeBytes?: number | null
}

export interface MediaUploadResult {
  files: MediaFile[]
  failures: MediaUploadFailure[]
}

export const CUSTOMER_FEEDBACK_MAX_IMAGES = 5

export type CustomerFeedbackReportType = 'báo lỗi' | 'đề xuất tính năng'
export type CustomerFeedbackProduct = 'sms' | 'zalo' | 'facebook' | 'email' | 'khác'

export interface CustomerFeedbackImageInput {
  name?: string | null
  localPath?: string | null
  dataUrl?: string | null
  mimeType?: string | null
  sizeBytes?: number | null
}

export type CustomerFeedbackSubmitRequest =
  | {
      kind: 'support_rating'
      content: string
      rating: number
      images?: CustomerFeedbackImageInput[]
    }
  | {
      kind: 'report_feature'
      type: CustomerFeedbackReportType
      product: CustomerFeedbackProduct
      content: string
      description?: string | null
      images?: CustomerFeedbackImageInput[]
    }

export interface CustomerFeedbackSubmitResult {
  success: boolean
  imageUrls: string[]
}

export interface ZaloLoginQrStartResult {
  success: boolean
  accountId: number
  reason?: string
}

export interface ZaloLoginQrEvent {
  accountId: number
  operationId?: string
  status: 'qr' | 'expired' | 'scanned' | 'declined' | 'success' | 'cancelled' | 'error'
  message?: string
  qrImage?: string
  displayName?: string
  avatarUrl?: string
  zaloAccountId?: number
  zaloUid?: string
}

export interface ZaloSessionCheckResult {
  success: boolean
  loggedIn: boolean
  status: string
  reason?: string
  account?: AutoAccount
}

export interface AccountGroupSettings {
  sleepBetweenActions?: number | null
  byActionCode?: Record<string, ActionLimitConfig>
}

export interface AutoAccountGroup {
  id: number
  name: string
  flatformType: string
  settings: AccountGroupSettings
  isActive: boolean
  isDelete: boolean
  staffId?: number
  organizationId?: number
  createdAt?: string
  updatedAt?: string
}

export type ProxyProtocol = 'http' | 'https' | 'socks5'

export interface AutoProxy {
  id: number
  name: string
  protocol: ProxyProtocol
  host: string
  port: number
  username?: string | null
  password?: string | null
  isActive: boolean
  isDelete: boolean
  usageCount?: number
  staffId?: number
  organizationId?: number
  /** Ghi chú (nhập trên Web, V511). Desktop chỉ đọc để tìm, không ghi. */
  note?: string | null
  createdAt?: string
  updatedAt?: string
}

export interface ProxyTestRequest {
  proxyId?: number | null
  proxy?: Partial<AutoProxy> | null
  platform?: string
  testUrl?: string
}

export interface ProxyTestResult {
  ok: boolean
  platform?: string
  testUrl: string
  status?: number
  statusText?: string
  ip?: string
  latencyMs: number
  error?: string
}

export interface CampaignAction {
  id: string         // TEXT id e.g. 'facebook_group_post'
  name: string
  flatformType: string
  isActive: boolean
  workflowId?: number       // engine v2 (BIGINT, FK auto_workflows.id)
  testWorkflowId?: number   // engine v2 test workflow (BIGINT, FK auto_workflows.id)
  allowMultipleAccounts: boolean
  /** Whether campaigns of this type may configure a fallback account. */
  allowSecondaryAccount: boolean
  /** Show the staff-wide delivery-history option in the campaign form. */
  showStaffDeliveryCooldown?: boolean
  // Candidate action codes for daily/window quota checks, not for action-disable enforcement.
  limitCheckActionCodes: string[]
  /** "Chạy cùng lúc" (V670): akaBiz bật cho loại này (auto_campaign_actions.allow_parallel_run); khách không sửa. DB chưa có cột thì false. */
  allowParallelRun?: boolean
  /** Semantic target/source types accepted by this action. */
  dataTypes?: CampaignActionDataType[]
  isDelete: boolean
  createdAt?: string
}

export type DataTypeCategoryCode =
  | 'phone'
  | 'email'
  | 'facebook_search_keyword'
  | 'facebook_post_url'
  | 'facebook_person'
  | 'facebook_group'
  | 'facebook_page'
  | 'facebook_page_inbox_customer'
  | 'zalo_person'
  | 'zalo_group'
  | 'tiktok_person'
  | 'tiktok_search_keyword'
  | 'tiktok_video_url'

export interface DataTypeCategoryItem {
  id: number
  code: DataTypeCategoryCode
  name: string
  sortOrder: number
  isActive: boolean
}

export interface CampaignActionDataType {
  dataTypeCategoryItemId: number
  dataTypeCode: DataTypeCategoryCode
  dataTypeName: string
  /** Legacy extraction/transport key used by automation materialization. */
  automationDataType: AutomationDataType
  targetContactType: ContactType
  canSource: boolean
  canTarget: boolean
}

export interface AutoAccountAction {
  id: number
  flatformType: string
  name: string
  code: string
  isActive: boolean
  isDelete: boolean
  createdAt?: string
  updatedAt?: string
}

export interface AutoAccountActionStatus {
  id: number
  accountId: number
  actionCode: string
  countActionInDay: number
  countDate: string
  isDisable: boolean
  dateEnable?: string | null
  disabledErrorCode?: string | null
  disabledReason?: string | null
  disabledAt?: string | null
  createdAt?: string
  updatedAt?: string
}

export type AutoErrorDisableActionMode = 'fixed_minutes' | 'end_of_day' | 'indefinite' | 'days_at_time'

export interface AutoErrorPolicy {
  detailStatusId?: number | null
  detailMode?: 'inherit' | 'override' | 'suppress' | null
  inputEffect?: import('./actionStatusPolicy').ResultInputEffect | null
  id: number
  errorType: string
  errorName: string
  errorDesc?: string | null
  errorCode: string
  errorElement?: string | null
  notiRunningProcess?: string | null
  notiCampaign?: string | null
  /** Câu cho khách đã duyệt (engine v2). */
  customerTitle?: string | null
  /** Mã công khai ngắn, ví dụ FB23. */
  publicCode?: string | null
  updateStatusAccount?: string | null
  updateStatusCampaign?: string | null
  disableActionCodes: string[]
  timeDisableActions?: number | null
  disableActionMode: AutoErrorDisableActionMode
  disableActionDays?: number | null
  disableActionTime?: string | null
  countConsecutiveErrors?: number | null
  zaloErrorCodes: string[]
  /** Empty means the Zalo error policy applies to every action. */
  zaloActionCodes: string[]
  detailStatus?: string | null
  countsTowardLimit: boolean
  countsTowardBadTarget: boolean
  updateLoginStatus?: string | null
  isActive: boolean
  isDelete: boolean
  createdAt?: string
  updatedAt?: string
}

export interface AccountActionLimitStatus {
  ok: boolean
  actionCode?: string
  actionName?: string
  errorCode?: string
  reason?: string
  isActionDisabled?: boolean
  isDailyLimit?: boolean
  retryAfterMs?: number
  currentCount?: number
  limit?: number
  dailyActionCount?: number
  dailyLimit?: number
  windowActionCount?: number
  windowLimit?: number
  windowMinutes?: number
  disabledReason?: string | null
}

export interface AccountActionOverview {
  action: AutoAccountAction
  status: AutoAccountActionStatus
  windowActionCount: number
  windowMinutes: number
}

export const CAMPAIGN_ACTION_USAGE_WINDOW_MINUTES = 65

export interface CampaignActionUsage {
  actionCode: string
  dailyActionCount: number
  windowActionCount: number
}

export interface ActionLimitConfig {
  dailyLimit?: number
  rateLimitCount?: number
  rateLimitMinutes?: number
}

export interface CampaignActionLimitSettings extends ActionLimitConfig {
  sleepBetweenActions?: number
  // Chỉ điều khiển quota ngày/khung giờ; action disable vẫn luôn check theo action thực sự chạy.
  enabledActionCodes?: string[]
  byActionCode?: Record<string, ActionLimitConfig>
  continueWhenActionLimitReached?: boolean
}

export interface CampaignAdvancedContentManualDraft {
  content: string
  advancedContentItems: CampaignAdvancedContentItem[]
  formattedContentEnabled: boolean
  emailSubject: string
  emailBodyIsHtml: boolean
  rewriteContentEachRun: boolean
}

export type FindDataOutputKind =
  | 'phone'
  | 'zalo_group_link'
  | 'facebook_uid'
  | 'post_link'
  | 'facebook_group'

/** Nơi nhận Nhóm data của chiến dịch tìm data: các loại kết quả, cộng hai loại quản trị viên group (chỉ Nhóm data, src/shared/findDataGroupAdminRows.ts). */
export type FindDataGroupDestinationKind = FindDataOutputKind | 'facebook_group_admin_uid' | 'facebook_group_admin_phone'

export interface FindDataTargetDataGroup {
  groupId: number
  groupName: string
}

export interface NewsfeedMessageRequestRule {
  id: string
  keyword: string
  replyContent: string
}

export interface CampaignExtraSettings {
  /** Quét data website (V618, docs/WEB_DATA_SCAN_PLAN.md): cài đặt của ba loại chiến dịch Tìm data website. */
  webScan?: import('./webScan').WebScanCampaignSettings
  /** TikTok - Comment seeding (V758, docs/TIKTOK_COMMENT_SEEDING_PLAN.md mục 2.2 / 2.5): nguồn video và điều kiện video. */
  tiktokSeeding?: import('./tiktok').TiktokSeedingSettings
  /** TikTok - Nhắn tin dùng content và images của chiến dịch. */
  tiktokMessage?: { version: 1; skipMessaged?: boolean }
  /** TikTok - Tìm kiếm & tương tác (docs/TIKTOK_SEARCH_CAMPAIGN_PLAN.md): nguồn, điều kiện tìm, kiêm comment / nhắn tin / Nhóm data. */
  tiktokSearch?: import('./tiktokSearch').TiktokSearchSettings
  splitDataAcrossAccounts?: boolean
  /** Đăng tin BĐS (V738): trang, nhóm lưu, mã tin gốc, phần sửa riêng và cài đặt đăng của chiến dịch (nội dung tin ở auto_listing_posts). */
  listingPost?: import('./listingPost').ListingCampaignSettings
  facebookRestBrowse?: import('./facebookRestBrowse').FacebookRestBrowseSettings
  zaloSendExclusionsByAccountId?: SendExclusionsByAccount
  runAsPage?: boolean             // Facebook: một Page quản lý cho toàn bộ lượt chạy
  runAsPageUid?: string
  runAsPageName?: string
  sharePost?: boolean            // đăng bài dạng chia sẻ (timeline post: share from source link)
  postWithBackground?: boolean   // Đăng bài profile/page UI/group với phông nền Facebook
  rewriteContentEachRun?: boolean // Viết lại nội dung chính bằng AI trước mỗi lượt chạy; email chỉ áp dụng plain text
  formattedContentEnabled?: boolean // Nội dung chính là HTML rich-text cho facebook_group_post và các chiến dịch Zalo nhắn tin hỗ trợ
  zaloOptOutLinkEnabled?: boolean // Thêm link từ chối nhận tin cho 7 chiến dịch Zalo nhắn tin cá nhân
  advancedContentEnabled?: boolean
  advancedContentItems?: CampaignAdvancedContentItem[]
  advancedContentSource?: 'manual' | 'group_snapshot'
  advancedContentGroupSnapshot?: {
    groupId: number
    groupName: string
    capturedAt: string
    templateCount: number
    itemCount: number
  }
  // Bản nháp Simple/Thủ công độc lập với dữ liệu runtime khi dùng snapshot nhóm.
  advancedContentManualDraft?: CampaignAdvancedContentManualDraft
  enableComment?: boolean        // kiếm comment
  commentGroupMode?: 'all' | 'pending_only' | 'published_only' // group nào được comment sau khi đăng bài group
  commentType?: 'own' | 'others' | 'all' // comment vào bài mình / bài khác / tất cả
  commentCount?: number          // số lượng comment tối đa (khi commentType = 'others' hoặc 'all')
  commentContent?: string        // nội dung comment
  rewriteCommentContentEachRun?: boolean // DB block viết lại nội dung comment bằng AI trước mỗi lượt comment seeding
  commentImageOption?: 'none' | 'all' | 'random'
  commentImages?: CampaignMediaInput[]        // kho ảnh/video; runtime luôn chọn tối đa 1 media cho mỗi comment
  enablePostLike?: boolean
  postsPerTarget?: number
  // Comment danh sách profile/group/page.
  commentPostSort?: 'recent_activity' | 'most_relevant' | 'new_posts' | null // null/thiếu: Hoạt động mới đây (recent_activity).
  commentOnlyLatestPost?: boolean // Chỉ lưu cấu hình UI, chưa áp dụng chống comment trùng ở runtime.
  // Lướt newsfeed và tương tác
  newsfeedTimeMinutes?: number
  newsfeedLikeKind?: string
  newsfeedLikeLimit?: number
  newsfeedCommentKind?: string
  newsfeedCommentLimit?: number
  newsfeedCommentContent?: string
  newsfeedCommentUseAI?: boolean
  // Settings only; message-request runtime is not implemented yet.
  newsfeedCheckMessageRequests?: boolean
  newsfeedReplyMessageRequests?: boolean
  newsfeedMessageRequestRules?: NewsfeedMessageRequestRule[]
  actionLimits?: CampaignActionLimitSettings // giới hạn gửi theo action_code; top-level là fallback cho campaign cũ
  recentDeliveryCooldownEnabled?: boolean // chặn gửi/đăng lại cùng target theo ngày Việt Nam
  recentDeliveryCooldownAllAccounts?: boolean // xét lịch sử các tài khoản cùng staff
  recentDeliveryCooldownDays?: number // số ngày lịch phải chênh, từ 1 đến 3650
  emailSubject?: string          // Tiêu đề email (chiến dịch email_send)
  emailBodyIsHtml?: boolean      // Nội dung email là HTML (chiến dịch email_send)
  emailCheckLinkClicks?: boolean // Kiểm tra click vào link trong email_send
  smsUseUnicode?: boolean        // SMS giữ tiếng Việt có dấu; false thì bỏ dấu trước khi gửi
  smsKeepNewLines?: boolean      // SMS giữ xuống dòng; false thì bỏ \r/\n trước khi gửi
  voiceCall?: VoiceCallCampaignSettings // Gọi tự động qua SIM bằng app mobile akaBizSms
  internalSmsEnabled?: boolean   // Zalo message phone/group member: kiêm gửi SMS bằng campaign sms_send nội bộ
  internalSmsAccountIds?: number[]
  internalSmsContent?: string
  internalSmsStatuses?: string[]
  internalSmsCreatedCampaignIdsByAccount?: Record<string, number> // sms_account_id -> campaign sms_send con đã tạo
  internalSmsSourceCampaignId?: number
  internalSmsSourceCampaignName?: string
  internalSmsSourceActionId?: string
  externalSmsEnabled?: boolean   // Zalo message phone/group member: kiêm gửi SMS qua akaBiz Sms ngoài hệ thống
  externalSmsShopIds?: number[]
  externalSmsContent?: string
  externalSmsStatuses?: string[]
  imageOption?: 'none' | 'all' | 'random'
  randomImageCount?: number
  leaveGroupOnPendingApproval?: boolean   // Rời group nếu bài đang chờ duyệt (đã tham gia)
  autoJoinGroupAfterPost?: boolean         // Tự động tham gia group sau khi đăng bài thành công (chưa tham gia)
  shuffleGroupList?: boolean               // Xáo trộn danh sách group trước khi chạy chiến dịch
  skipPostIfGroupRequiresApproval?: boolean // Không đăng bài vào group đã biết cần duyệt bài; vẫn có thể kiêm comment
  groupPostShareFromPost?: boolean // Native share of one source post into the current group
  groupPostAnonymous?: boolean // Đăng bài vào nhóm dưới dạng ẩn danh (anh chốt 21/11/2026): không comment, không up tin, không đăng kèm chia sẻ
  groupPostShareCaption?: string // Optional plain-text caption for native group share
  enableGroupPostShareToJoinedGroups?: boolean // Đăng bài group dạng chia sẻ thêm vào tối đa 3 nhóm khác trong campaign
  enablePostBump?: boolean                 // Sau khi đăng group thành công, thêm link bài vào campaign comment-post để up tin
  postBumpCount?: number                   // Tổng số lượt up tối đa cho mỗi bài post, max 10
  postBumpInitialDelayMinutes?: number     // Số phút chờ sau khi đăng thành công trước lượt up đầu tiên
  postBumpIntervalMinutes?: number         // Khoảng cách tối thiểu giữa các lượt up tin
  postBumpMode?: 'select' | 'create'       // Chọn campaign comment-post có sẵn hoặc tạo mới theo account
  postBumpTargetCampaignIds?: number[]     // Campaign facebook_comment_seeding_post nhận link bài post
  postBumpAccountIds?: number[]            // Account dùng để tạo campaign comment-post khi postBumpMode=create
  postBumpContent?: string                 // Nội dung comment cho campaign up tin tạo mới
  postBumpCreatedCampaignIdsByAccount?: Record<string, number> // account_id -> campaign comment-post đã tạo
  postBumpRotationIndex?: number           // Con trỏ chia đều target qua nhiều bài post
  // Nhắn tin bạn bè / nhắn tin UID & kết bạn
  enableMessage?: boolean                  // Gửi tin nhắn
  enableAddFriend?: boolean                // Kết bạn (facebook_message_uid, zalo_message_phone, zalo_message_group_member, zalo_message_remarketing_customer, zalo_message_friend_recommendation)
  useSuggestedFriends?: boolean            // facebook_message_uid: lấy UID từ đề xuất bạn bè Facebook
  suggestedFriendsCount?: number           // Số lượng đề xuất bạn bè cần lấy
  // Zalo - Nhắn tin, kết bạn đến SĐT
  friendRequestMessage?: string
  zaloMessageSendMode?: 'normal' | 'share'
  enableZaloTag?: boolean
  zaloTagSkipIfFriend?: boolean
  zaloTagSkipIfHasSelectedTags?: boolean
  zaloTagSkipTagIds?: Array<number | string>
  zaloTagSkipTagNames?: string[]
  zaloTagId?: number | string | null
  zaloTagName?: string | null
  zaloTagSettingsByAccountId?: ZaloTagSettingsByAccountId
  enableAkaBizTag?: boolean
  akaBizTagIds?: number[]
  akaBizTagNames?: string[]
  enableZaloAlias?: boolean
  zaloAliasSkipIfFriend?: boolean
  zaloAliasTemplate?: string
  zaloFriendTargetMode?: 'selected' | 'all_friends' | 'tagged_friends'
  zaloFriendSourceTagIds?: Array<number | string>
  /** V660: tự thêm người vừa được gắn tag nguồn vào chiến dịch (chỉ chế độ theo tag). */
  zaloFriendTagAutoAddEnabled?: boolean
  zaloFriendSourceTagNames?: string[]
  zaloFriendDataMaterializedAt?: string | null
  /** V729: "Không gửi tin đến Zalo đã bị tài khoản chặn"; thiếu khoá = đang tích, chỉ false là bỏ tích. */
  zaloSkipBlockedByAccount?: boolean
  zaloFriendMaterializedCount?: number
  zaloFriendBlocklistEnabled?: boolean
  zaloFriendBlocklistId?: number | null
  zaloFriendBlocklistName?: string | null
  zaloBirthdayDataMaterializedDate?: string | null
  zaloBirthdayMaterializedCount?: number
  zaloFriendRecommendationCount?: number
  zaloFriendRecommendationDataMaterializedAt?: string | null
  zaloFriendRecommendationMaterializedCount?: number
  zaloCancelFriendRequestLimit?: number
  zaloCancelFriendRequestDataMaterializedAt?: string | null
  zaloCancelFriendRequestMaterializedCount?: number
  zaloAddGroupMemberTargetGroupId?: string
  zaloAddGroupMemberTargetGroupName?: string
  zaloAddGroupMemberUseShareMethod?: boolean
  facebookGroupInviteTargetGroupUid?: string
  facebookGroupInviteTargetGroupUrl?: string
  facebookGroupInviteTargetGroupName?: string
  zaloRealtimeTriggers?: Array<'join' | 'leave' | 'interact'>
  zaloRealtimeGroupIds?: string[]
  zaloRealtimeGroupNames?: string[]
  zaloRealtimeEndDate?: string | null
  pageInboxPageUid?: string                // facebook_page_to_message: Page ID dùng để mở Business Inbox
  pageInboxPageName?: string               // facebook_page_to_message: tên page hiển thị/log
  pageInboxSendSameName?: boolean          // facebook_page_to_message: ô "Vẫn gửi khi Page có nhiều người trùng tên với khách"; không tích thì trùng tên không xác định được là không gửi (V799)
  // Đăng bài lên trang cá nhân — tuỳ chọn nguồn
  copyContentFromSource?: boolean          // Copy nội dung gần nhất từ link nguồn và nối thêm vào nội dung nhập
  includeSourceImages?: boolean            // Lấy kèm hình ảnh từ link nguồn (đi kèm copyContentFromSource)
  rewriteSourceContentWithAI?: boolean     // Dùng prompt AI để edit riêng phần nội dung copy từ nguồn
  sourceContentAiPrompt?: string           // Prompt AI, dùng [content] để thay bằng nội dung copy được
  postAsReels?: boolean                    // Đăng video dưới dạng Reels thay vì post thường
  sourceLinks?: string                     // Danh sách uid/link nguồn, phẩy ngăn cách (page, profile, group, post)
  sourceLinkIndex?: number                 // Con trỏ rotation qua danh sách sourceLinks (tăng mỗi lần chạy)
  contentRotationIndex?: number            // Con trỏ nội dung/media kế tiếp giữa các lượt đăng profile/Fanpage
  // Đăng bài fanpage
  pagePostMode?: 'api' | 'ui'              // V1 chạy Graph API; UI mode để dành phase sau
  // Tìm kiếm data trong group
  isFindPhone?: boolean
  isFindLinkGroupZalo?: boolean
  isFindUid?: boolean
  isFindPostLink?: boolean
  isFindFacebookGroup?: boolean
  isFindInPost?: boolean
  sortTypePost?: 'most_relevant' | 'recent_activity' | 'new_posts'
  countPostFindData?: number
  isFindInGroupByKeywords?: boolean
  groupSearchKeywords?: string
  groupSearchRecentOnly?: boolean
  groupSearchPostYear?: string
  isFindInComment?: boolean
  sortTypeComment?: 'most_relevant' | 'all_comments' | 'newest'
  countCommentFindData?: number
  isFindNewInteractors?: boolean
  isFindInGroupMembers?: boolean
  countGroupMemberFindData?: number
  findDataGoalModeEnabled?: boolean
  findDataGoalPriority?: 'phone' | 'zalo_group_link' | 'facebook_uid' | 'post_link' | 'facebook_group'
  findDataGoalDailyLimit?: number
  findDataRerunEnabled?: boolean
  findDataRerunAfterHours?: number
  multiDailyTimeSlotsEnabled?: boolean // Profile/page/Zalo friend/group: chạy nhiều khung giờ trong cùng ngày
  multiDailyTimeSlots?: string         // Danh sách HH:mm, cách nhau bởi dấu phẩy
  /** Hàng ngày, không tích "hôm sau tiếp tục": ngày mới chạy tiếp lúc giờ này ("HH:mm", thiếu = 08:00; src/shared/campaignNextDayStart.ts). */
  nextDayStartTime?: string
  zaloShareRepeatEnabled?: boolean     // Zalo friend/group gửi dạng chia sẻ: gửi xong thì gửi lặp lại sau x phút (src/shared/zaloShareRepeat.ts)
  zaloShareRepeatAfterMinutes?: number // Số phút nghỉ, tính từ lúc hoàn thành lượt trước (5–1439)
  /** "Lặp lại sau khi chạy xong" (src/shared/campaignRepeat.ts): cài đặt trên form, lưu ở extra_settings; bộ chạy chưa đọc. */
  repeatAfterCompletionEnabled?: boolean
  repeatAfterCompletionEvery?: number
  repeatAfterCompletionUnit?: 'minute' | 'hour' | 'day'
  /** Số lượt tối đa, tính cả lượt đầu (2–100). */
  repeatAfterCompletionMaxRuns?: number
  isFindPostByKeywords?: boolean
  postKeywords?: string
  isFindPostByContentAI?: boolean
  postContentAI?: string
  isFindCommentByKeywords?: boolean
  commentKeywords?: string
  isFindCommentByContentAI?: boolean
  commentContentAI?: string
  findUidTargetCampaignIds?: number[]          // Khi tìm UID, tự thêm UID vào các campaign facebook_message_uid đã chọn
  findPostLinkTargetCampaignIds?: number[]     // Khi tìm link bài post, tự thêm link vào campaign comment seeding bài post đã chọn
  findPhoneSmsTargetCampaignIds?: number[]       // Khi tìm SĐT, đẩy sang campaign akaBiz Sms đã chọn
  findPhoneZaloWebTargetCampaignIds?: number[]   // Khi tìm SĐT, đẩy sang campaign akaBiz Zalo Web đã chọn
  findPhoneZaloMessagePhoneTargetCampaignIds?: number[] // Khi tìm SĐT, đẩy sang campaign Zalo phone nội bộ đã chọn
  findZaloGroupLinkWebTargetCampaignIds?: number[] // Khi tìm link group Zalo, đẩy sang campaign akaBiz Zalo Web đã chọn
  findZaloGroupLinkJoinTargetCampaignIds?: number[] // Khi tìm link group Zalo, đẩy sang campaign Zalo tham gia group nội bộ đã chọn
  findPhoneAkaBizDesktopTargetCampaignIds?: number[] // Khi tìm SĐT, đẩy sang campaign akaBiz Desktop đã chọn
  findZaloGroupLinkAkaBizDesktopTargetCampaignIds?: number[] // Khi tìm link group Zalo, đẩy sang campaign akaBiz Desktop đã chọn
  findDataTargetDataGroups?: Partial<Record<FindDataGroupDestinationKind, FindDataTargetDataGroup>> // Nhóm data nhận từng loại kết quả tìm kiếm
  // Tìm kiếm data bằng Facebook Search — UI/config phase
  countSearchPostFindData?: number
  countSearchGroupFindData?: number
  searchPostRecentOnly?: boolean
  searchPostSeenOnly?: boolean
  searchPostDateFilter?: 'all' | 'today' | 'this_week' | 'this_month'
  searchPostAuthorFilter?: 'all' | 'you' | 'friends' | 'groups_pages'
  searchPostTaggedLocation?: 'all' | 'near_me'
  searchGroupCity?: string
  searchGroupNearMe?: boolean
  searchGroupPublicOnly?: boolean
  searchGroupMineOnly?: boolean
  minSearchGroupMembers?: number
  minSearchGroupPostsPerDay?: number
  /** Tìm group bằng search: mở thêm trang quản trị viên của từng group để lấy tên, link, SĐT, email (docs/FACEBOOK_SEARCH_GROUP_ADMINS.md). */
  isFindFacebookGroupAdmins?: boolean
  findFacebookGroupPostTargetCampaignIds?: number[] // Khi tìm group Facebook, đẩy sang campaign đăng bài group
  findFacebookGroupCommentTargetCampaignIds?: number[] // Khi tìm group Facebook, đẩy sang campaign comment seeding group/page/profile
  findFacebookGroupJoinTargetCampaignIds?: number[] // Khi tìm group Facebook, đẩy sang campaign tham gia group
}

export interface Campaign {
  id: number
  name: string
  actionId: string
  accountId: number
  /**
   * Configuration-only fallback account.
   * A future runtime must also require CampaignAction.allowSecondaryAccount before using it.
   */
  secondaryAccountId?: number | null
  status: string
  schedule?: string
  originalSchedule?: string | null
  scheduleType?: 'daily' | 'weekly' | 'monthly'
  scheduleEndDate?: string | null
  dailyStopTime?: string | null     // HH:mm / HH:mm:ss, Asia/Ho_Chi_Minh; null = no daily cutoff
  scheduleDays?: string          // comma-separated days of month e.g. "5,10,19,25"
  scheduleWeekDays?: string      // comma-separated weekday numbers e.g. "2,3,5" (2=Mon..8=Sun)
  continueNextDay?: boolean      // daily: continue at scheduled time next day if not finished
  refreshData?: boolean          // weekly/monthly: reset data to pending when all done
  /**
   * "Chạy cùng lúc" (V670): khách tích (auto_campaigns.parallel_run_enabled). Chỉ có hiệu lực khi loại có allowParallelRun và chiến dịch
   * chạy bằng engine v2 trên tài khoản Zalo. Đọc theo bản ghi đầy đủ; DB chưa có cột thì false.
   */
  parallelRunEnabled?: boolean
  runPriority: -1 | 0 | 1
  log: string
  note?: string | null
  content?: string
  extraSettings?: CampaignExtraSettings
  images?: CampaignMediaInput[]  // legacy file paths/data URIs or media snapshots
  isDelete: boolean
  staffId?: number
  organizationId?: number
  createdAt?: string
  updatedAt?: string
  completedAt?: string | null
  lastRunAt?: string | null
  inputDataCompletedCount?: number
  inputDataTotalCount?: number
  /** Direct form data or a live, staff-shared data-group source. */
  dataTargetSourceMode?: CampaignDataTargetSourceMode
  /** Internal identity only; the UI displays the group name, never this id. */
  dataGroupId?: number | null
  /** Data Group name resolved from the durable campaign source. */
  dataGroupName?: string | null
  /** Keeps the original group name visible after the group is soft-deleted. */
  dataGroupIsDelete?: boolean
  /** Current live-intake state of the durable Data Group source. */
  dataGroupSourceStatus?: CampaignDataGroupSourceStatus | null
  /** Durable source identity, kept separate so mismatches with dataGroupId remain detectable. */
  dataGroupSourceGroupId?: number | null
  dataGroupSourceStopReason?: string | null
  dataGroupSourceUpdatedAt?: string | null
  provisioningState?: 'staged' | 'ready' | 'failed'
  creationBundleId?: number | null
  creationBundleChildIndex?: number | null
  // Joined fields
  actionName?: string
  accountName?: string
  secondaryAccountName?: string
}

/**
 * Full editable campaign configuration returned to the renderer on demand.
 * The potentially large append-only log is deliberately loaded through
 * `getCampaignLog` instead of travelling with the configuration payload.
 */
export type CampaignConfig = Omit<Campaign, 'log' | 'runPriority'> & {
  /** Nháp cũ có thể chưa chọn mức. Campaign đọc từ DB luôn có giá trị. */
  runPriority?: Campaign['runPriority']
  /** Backend-confirmed paused status. Runtime claims do not gate editing. */
  editReady?: boolean
  /** Main-process configuration fingerprint for saving; ignores log/runtime timestamps. */
  editVersion?: string
  /** UI read version, independent of runtime/log updatedAt. */
  readVersion?: string
}

/** Mutable campaign fields exposed to runtime/UI callers; logs append atomically. */
export type CampaignUpdate = Omit<Partial<Campaign>, 'log'>

export type CampaignRelationSettings = Pick<CampaignExtraSettings,
  'emailCheckLinkClicks' |
  'isFindPhone' |
  'isFindLinkGroupZalo' |
  'isFindUid' |
  'isFindPostLink' |
  'isFindFacebookGroup' |
  'isFindInPost' |
  'isFindInComment' |
  'isFindNewInteractors' |
  'isFindInGroupMembers' |
  'findUidTargetCampaignIds' |
  'findPostLinkTargetCampaignIds' |
  'findPhoneZaloMessagePhoneTargetCampaignIds' |
  'findZaloGroupLinkJoinTargetCampaignIds' |
  'findFacebookGroupPostTargetCampaignIds' |
  'findFacebookGroupCommentTargetCampaignIds' |
  'findFacebookGroupJoinTargetCampaignIds'
>

/**
 * Lightweight projection used by the campaign table and its periodic refresh.
 * Keep large campaign payloads (`log`, `content`, `images`, `extraSettings`)
 * out of this contract; callers can load configuration/log data separately.
 */
export interface CampaignListItem {
  id: number
  name: string
  actionId: string
  accountId: number
  secondaryAccountId?: number | null
  status: string
  schedule?: string
  originalSchedule?: string | null
  scheduleType?: Campaign['scheduleType']
  scheduleEndDate?: string | null
  dailyStopTime?: string | null
  scheduleDays?: string
  scheduleWeekDays?: string
  continueNextDay?: boolean
  refreshData?: boolean
  note?: string | null
  isDelete: boolean
  createdAt?: string
  updatedAt?: string
  completedAt?: string | null
  lastRunAt?: string | null
  inputDataCompletedCount: number
  inputDataTotalCount: number
  dataTargetSourceMode?: CampaignDataTargetSourceMode
  dataGroupId?: number | null
  dataGroupName?: string | null
  dataGroupIsDelete?: boolean
  dataGroupSourceStatus?: CampaignDataGroupSourceStatus | null
  dataGroupSourceGroupId?: number | null
  dataGroupSourceStopReason?: string | null
  dataGroupSourceUpdatedAt?: string | null
  provisioningState?: Campaign['provisioningState']
  /** Small JSON-path projection used to resolve Find Data campaign relations. */
  relationSettings: CampaignRelationSettings
  actionName?: string
  accountName?: string
  secondaryAccountName?: string
}

/** A separately fetched snapshot of the large campaign log field. */
export interface CampaignLogSnapshot {
  id: number
  log: string
  updatedAt?: string
}

/**
 * Lightweight renderer invalidation sent by main-process campaign runtimes.
 * An omitted id means the whole campaign summary list must be refreshed.
 */
export interface CampaignSummaryRefreshSignal {
  id?: number
  updatedAt?: string
  status?: string
  note?: string | null
  schedule?: string | null
  lastRunAt?: string | null
  /** The persisted configuration changed and any lazy config snapshot is stale. */
  invalidateConfig?: true
}

export const CAMPAIGN_STATUSES = ['chờ xử lý', 'đang chạy', 'tạm dừng', 'hoàn thành'] as const
export type CampaignStatus = typeof CAMPAIGN_STATUSES[number]

// Status enum cho data layer (campaign_inputs / campaign_input_data):
//   - campaign_inputs: 'chờ xử lý' | 'tạm dừng' | 'đang chạy' | 'hoàn thành' | 'lỗi'
//     ('lỗi' để flag input không scrape được — admin re-trigger)
//   - campaign_input_data: 'chờ xử lý' | 'tạm dừng' | 'đang chạy' | 'hoàn thành'
//     (lỗi action-level đã track ở campaign_details; khi run fail set 'hoàn thành' + note=errMsg)
export type CampaignInputStatus = 'chờ xử lý' | 'tạm dừng' | 'đang chạy' | 'hoàn thành' | 'lỗi'

export const CAMPAIGN_INPUT_DATA_DEFAULT_MAX_ROWS = 10_000

// Pool nguyên liệu thô (e.g. danh sách group để scrape members → campaign_input_data)
export interface CampaignInput {
  id: number
  campaignId: number
  name?: string
  phone?: string
  uid?: string
  email?: string
  status: CampaignInputStatus
  note?: string
  schedule?: string
  dateAction?: string
  isDelete: boolean
  createdAt?: string
}

// Việc-cần-làm thực thi trong campaign loop
export interface CampaignInputData {
  id: number
  campaignId: number
  inputId?: number | null    // nullable: NULL = user nhập trực tiếp; số = sinh từ campaign_inputs (e.g. member của group)
  name?: string
  phone?: string
  phoneCarrier?: VietnamMobileCarrier | null
  uid?: string
  email?: string
  info1?: string
  info2?: string
  info3?: string
  info4?: string
  info5?: string
  content?: string
  status: CampaignInputStatus
  note?: string
  schedule?: string
  dateAction?: string
  isDelete: boolean
  createdAt?: string
  /** Per-campaign immutable delivery identity. Information can be enriched without changing the target. */
  canonicalTargetKey?: string | null
  /** Khoá chống thêm trùng của dòng thêm tự động; `zalotag:` = DB thêm vì người đó vừa được gắn tag Zalo (V660). */
  controlAppendIdempotencyKey?: string | null
  /** Immutable semantic type snapshot. Legacy rows may intentionally remain NULL. */
  dataTypeCategoryItemId?: number | null
  dataTypeCode?: DataTypeCategoryCode | null
  dataTypeName?: string | null
  /** Audit routes that materialized or later converged on this canonical input. */
  origins?: CampaignInputDataOrigin[]
  /** Chỉ dùng khi tạo dòng: chỉ số nội dung chọn trước theo action code (RPC aka_agent_take_campaign_content_index đọc). */
  contentRotationIndexes?: Record<string, number>
}

export interface CampaignInputDataWriteProgress {
  requestId: string
  processedCount: number
  totalCount: number
}

export interface CampaignInputDataOrigin {
  originId?: number | null
  originKind?: string | null
  groupId?: number | null
  groupName?: string | null
  groupColor?: string | null
  membershipId?: number | null
  membershipIsDelete?: boolean
  contactId?: number | null
  contactName?: string | null
  sourceId?: number | null
  sourceStatus?: CampaignDataGroupSourceStatus | null
  batchId?: number | null
  batchKind?: string | null
  batchSourceName?: string | null
  datasetIds?: number[]
  datasetNames?: string[]
  automationDetailId?: number | null
  automationId?: number | null
  automationName?: string | null
  automationSourceCampaignId?: number | null
  automationSourceCampaignName?: string | null
  automationTargetCampaignId?: number | null
  automationTargetCampaignName?: string | null
  canonicalTargetKey?: string | null
  createdAt?: string | null
}

export type CampaignInputOriginFilter = 'all' | 'data_group' | 'automation' | 'manual_or_api' | 'direct'

export type CampaignDetailSort = 'created_desc' | 'created_asc'
export type CampaignInputDataSort = CampaignDetailSort | 'processed_desc' | 'processed_asc'

export interface CampaignInputDataPageQuery {
  campaignId: number
  /** Restrict to a fixed selection (at most 500 IDs per request). */
  inputDataIds?: number[]
  sort?: CampaignInputDataSort
  search?: string
  status?: CampaignInputStatus | ''
  originFilter?: CampaignInputOriginFilter
  dateFrom?: string | null
  dateTo?: string | null
  offset?: number
  limit?: number
}

export interface CampaignInputDataPageResult {
  items: CampaignInputData[]
  total: number
}

export type CampaignDataTargetSourceMode = 'direct' | 'data_group'

export type DataGroupCampaignRouting = 'portable' | 'account_bound' | 'hybrid' | 'unsupported'

export const DATA_GROUP_PORTABLE_ACTION_IDS = [
  'facebook_group_post',
  'facebook_join_group',
  'facebook_message_uid',
  'facebook_find_data_group',
  'facebook_find_data_search',
  'facebook_comment_seeding',
  'facebook_comment_seeding_post',
  'facebook_message_friend',
  'facebook_group_invite',
  'facebook_page_post',
  'zalo_message_phone',
  'zalo_join_group_link',
  'email_send',
  'tiktok_comment_seeding',
  'tiktok_message',
  'tiktok_search'
] as const

export const DATA_GROUP_ACCOUNT_BOUND_ACTION_IDS = [
  'zalo_message_friend',
  'zalo_message_group_member',
  'zalo_message_remarketing_customer',
  'zalo_message_group'
] as const

export const DATA_GROUP_HYBRID_ACTION_IDS = ['zalo_add_group_member'] as const

export function getDataGroupCampaignRouting(actionId?: string | null): DataGroupCampaignRouting {
  if (!actionId) return 'unsupported'
  if ((DATA_GROUP_PORTABLE_ACTION_IDS as readonly string[]).includes(actionId)) return 'portable'
  if ((DATA_GROUP_ACCOUNT_BOUND_ACTION_IDS as readonly string[]).includes(actionId)) return 'account_bound'
  if ((DATA_GROUP_HYBRID_ACTION_IDS as readonly string[]).includes(actionId)) return 'hybrid'
  return 'unsupported'
}

export function actionSupportsDataGroup(actionId?: string | null): boolean {
  return getDataGroupCampaignRouting(actionId) !== 'unsupported'
}

export type CampaignInputDataRequirementField = 'name' | 'phone' | 'uid' | 'email' | 'phone_or_uid'

export interface CampaignInputDataRequirement {
  field: CampaignInputDataRequirementField
  label: string
}

const CAMPAIGN_INPUT_DATA_REQUIREMENTS: Record<string, CampaignInputDataRequirement> = {
  facebook_group_post: { field: 'uid', label: 'link nhóm Facebook' },
  facebook_join_group: { field: 'uid', label: 'link hoặc ID nhóm Facebook' },
  facebook_group_invite: { field: 'uid', label: 'UID hoặc link bạn bè Facebook' },
  facebook_page_post: { field: 'uid', label: 'ID Page Facebook' },
  facebook_message_friend: { field: 'uid', label: 'UID hoặc link bạn bè Facebook' },
  facebook_message_uid: { field: 'uid', label: 'UID hoặc link trang cá nhân Facebook' },
  facebook_page_to_message: { field: 'uid', label: 'mã khách nhắn tin với Page' },
  facebook_find_data_group: { field: 'uid', label: 'link nhóm Facebook' },
  facebook_find_data_search: { field: 'uid', label: 'từ khóa' },
  facebook_comment_seeding: { field: 'uid', label: 'link nhóm, Page hoặc trang cá nhân Facebook' },
  facebook_comment_seeding_post: { field: 'uid', label: 'link bài viết Facebook' },
  zalo_message_phone: { field: 'phone', label: 'SĐT Zalo' },
  zalo_message_friend: { field: 'uid', label: 'UID bạn bè Zalo' },
  zalo_message_group_member: { field: 'uid', label: 'UID Zalo' },
  zalo_message_group_realtime: { field: 'uid', label: 'UID thành viên group Zalo theo thời gian thực' },
  zalo_message_remarketing_customer: { field: 'uid', label: 'UID khách hàng Zalo đã từng gửi tin' },
  zalo_message_group: { field: 'uid', label: 'ID group Zalo' },
  zalo_add_group_member: { field: 'phone_or_uid', label: 'SĐT hoặc UID Zalo' },
  zalo_join_group_link: { field: 'uid', label: 'Link group Zalo' },
  zalo_cancel_sent_friend_request: { field: 'uid', label: 'UID lời mời kết bạn Zalo đã gửi' },
  sms_send: { field: 'phone', label: 'SĐT SMS' },
  voice_call: { field: 'phone', label: 'SĐT gọi tự động' },
  email_send: { field: 'email', label: 'email người nhận' },
  tiktok_comment_seeding: { field: 'uid', label: 'tài khoản TikTok hoặc từ khoá' },
  tiktok_message: { field: 'uid', label: 'tài khoản hoặc link video TikTok' },
  tiktok_search: { field: 'uid', label: 'từ khoá hoặc link TikTok' }
}

export const normalizeEmailInputDataValue = (value: unknown): string => String(value ?? '').trim()

export const isValidEmailInputDataValue = (value: unknown): boolean => {
  const email = normalizeEmailInputDataValue(value)
  if (!email || email.length > 254 || /\s/.test(email)) return false
  const parts = email.split('@')
  if (parts.length !== 2) return false
  const [local, domain] = parts
  if (!local || !domain || local.length > 64 || domain.length > 253) return false
  if (!/^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+$/i.test(local)) return false
  if (local.startsWith('.') || local.endsWith('.') || local.includes('..')) return false
  const labels = domain.split('.')
  if (labels.length < 2) return false
  return labels.every(label => (
    label.length > 0 &&
    label.length <= 63 &&
    /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/i.test(label)
  ))
}

export const getCampaignInputDataRequirement = (actionId?: string | null): CampaignInputDataRequirement | null => {
  if (!actionId) return null
  return CAMPAIGN_INPUT_DATA_REQUIREMENTS[actionId] || null
}

export const isCampaignInputDataValidForAction = (
  row: Partial<CampaignInputData>,
  actionId?: string | null
): boolean => {
  const requirement = getCampaignInputDataRequirement(actionId)
  if (!requirement) return false
  if (requirement.field === 'phone_or_uid') {
    return normalizeVietnamMobilePhone(row.phone).length > 0 || String(row.uid || '').trim().length > 0
  }
  const value = String(row[requirement.field] || '').trim()
  if (actionId === 'email_send') return isValidEmailInputDataValue(value)
  if (requirement.field === 'phone') return normalizeVietnamMobilePhone(value).length > 0
  return value.length > 0
}

export interface BulkUpdateCampaignInputDataStatusResult {
  updatedCount: number
  skippedCount: number
}

export interface BulkDeleteCampaignInputDataResult {
  deletedCount: number
  skippedCount: number
}

export interface AddCampaignInputDataToCampaignRequest {
  sourceCampaignId: number
  targetCampaignIds: number[]
  sourceInputDataIds: number[]
  campaignSchedule: string
  campaignStatus: Extract<CampaignStatus, 'chờ xử lý' | 'tạm dừng'>
}

export interface AddCampaignInputDataToCampaignTargetResult {
  campaignId: number
  campaignName: string
  actionId: string
  insertedCount: number
  skippedInvalidCount: number
  skippedRunning: boolean
  error?: string
}

export interface AddCampaignInputDataToCampaignResult {
  totalInsertedCount: number
  totalSkippedInvalidCount: number
  targets: AddCampaignInputDataToCampaignTargetResult[]
}

export interface AddCampaignInputDataRowsRequest {
  campaignId: number
  rows: Partial<CampaignInputData>[]
  campaignSchedule: string
  campaignStatus: Extract<CampaignStatus, 'chờ xử lý' | 'tạm dừng'>
  skipExistingInCampaign: boolean
}

export interface AddCampaignInputDataRowsResult {
  insertedCount: number
  skippedBatchDuplicateCount: number
  skippedExistingCount: number
  skippedInvalidCount: number
  /** Người tài khoản gửi đã chặn trên Zalo (V729), tiến trình chính bỏ trước khi ghi. */
  skippedBlockedCount?: number
}

// Status cho campaign_details là open-ended để Zalo có thể lưu trạng thái như
// 'không tồn tại', 'đã là bạn bè'. Facebook hiện vẫn dùng 'thành công' |
// 'thất bại' | 'lỗi'.
export type CampaignDetailStatus = string

export interface CampaignDetail {
  /** Loaded only for exports of actions accepting Facebook group targets. */
  facebookGroupMetadata?: import('./facebookGroupExport').FacebookGroupMetadata
  statusPresentation?: { code: string; name: string; color: string | null; statusValue?: string | null } | null
  subStatusPresentation?: { code: string; name: string; color: string | null; statusValue?: string | null } | null
  statusId?: number | null
  subStatusId?: number | null
  actionStatusPolicyId?: number | null
  reportGroup?: import('./actionStatusPolicy').ResultReportGroup | null
  policySnapshot?: Record<string, unknown> | null
  resultKey?: string | null
  zaloEngagementApplicable?: boolean
  zaloEngagement?: ZaloEngagement | null
  id: number
  inputDataId?: number | null
  inputData?: {
    id: number
    name?: string
    phone?: string
    uid?: string
    email?: string
  }
  campaignId: number
  accountId?: number
  actionCode?: string | null
  actionName: string
  status: CampaignDetailStatus
  errorCode?: string | null
  log?: string
  data?: Record<string, unknown>
  countsTowardLimit?: boolean | null
  /** Automation executions created by this exact source result row. */
  triggeredAutomations?: CampaignDetailAutomationTrigger[]
  postUrl?: string               // URL of the post this action is related to (e.g. just-published post, commented post)
  isDelete: boolean
  createdAt?: string
}

export interface CampaignDetailAutomationTrigger {
  automationDetailId: number
  automationId: number
  automationName: string
}

export interface CampaignDetailPageQuery {
  includeFacebookGroupMetadata?: boolean
  engagementFilter?: EngagementFilter
  /**
   * Bộ lọc Hành động (V539/V540): bỏ trống = "Tất cả", gọi đúng hàm v2 như cũ; một mã = chỉ lượt của hành động đó;
   * '' = lượt cũ chưa ghi hành động. Có giá trị thì đọc bằng `aka_agent_list_campaign_details_page_v3`.
   */
  actionCode?: string
  campaignId: number
  sort?: CampaignDetailSort
  search?: string
  status?: CampaignDetailStatus | ''
  dateFrom?: string | null
  dateTo?: string | null
  offset?: number
  limit?: number
}

export interface CampaignDetailPageResult {
  items: CampaignDetail[]
  total: number
}

export type CreateCampaignDetailInput = Partial<CampaignDetail> & {
  resultOutput?: import('./actionStatusPolicy').ActionResultOutput
  resultGuards?: import('./actionStatusPolicy').ResultExecutionGuards
  resultSourceKey?: string
  /**
   * Optional counter override for platforms with open-ended detail statuses.
   * Omit to keep the legacy Facebook rule: count 'thành công' and 'thất bại'.
   */
  shouldCountAction?: boolean
}

export interface CampaignRunEvent {
  id: number
  campaignId?: number | null
  campaignActionId?: string | null
  campaignInputId?: number | null
  campaignInputDataId?: number | null
  accountId?: number | null
  runId?: number | null
  runStepId?: number | null
  nodeId?: string | null
  blockId?: number | null
  blockName?: string | null
  sequenceNo?: number | null
  eventType: string
  eventName?: string | null
  targetType?: string | null
  status?: string | null
  isUserVisible: boolean
  xpath?: string | null
  cssSelector?: string | null
  elementCount?: number | null
  itemIndex?: number | null
  targetUrl?: string | null
  message?: string | null
  extractedData: Record<string, unknown>
  debugData: Record<string, unknown>
  createdAt?: string
}

export interface CampaignRunEventInput {
  campaignId?: number | null
  campaignActionId?: string | null
  campaignInputId?: number | null
  campaignInputDataId?: number | null
  accountId?: number | null
  runId?: number | null
  runStepId?: number | null
  nodeId?: string | null
  blockId?: number | null
  blockName?: string | null
  sequenceNo?: number | null
  eventType?: string | null
  eventName?: string | null
  targetType?: string | null
  status?: string | null
  isUserVisible?: boolean | null
  xpath?: string | null
  cssSelector?: string | null
  elementCount?: number | null
  itemIndex?: number | null
  targetUrl?: string | null
  message?: string | null
  extractedData?: Record<string, unknown> | null
  debugData?: Record<string, unknown> | null
}

export interface EmailCampaignLinkTrackingSummary {
  url: string
  emailCount: number
  linkCount: number
  clickCount: number
  firstClickedAt?: string | null
  lastClickedAt?: string | null
  firstTrackedAt?: string | null
  lastTrackedAt?: string | null
}

export interface CampaignRunEventListOptions {
  userVisibleOnly?: boolean
  eventTypes?: string[]
  limit?: number
  /** Return the newest limited window, restored to chronological order. */
  latest?: boolean
}

export interface CampaignLogAction {
  type: 'block_screenshot_preview'
  filePath: string
  title?: string
}

export interface CampaignLogEntry {
  timestamp: string
  message: string
  source?: 'local' | 'server'
  accountId?: number
  accountName?: string
  campaignId?: number
  campaignName?: string
  action?: CampaignLogAction
}

export interface CampaignRelationActionBreakdown {
  actionName: string
  status: CampaignDetailStatus
  count: number
}

export interface CampaignRelationSummary {
  campaignId: number
  campaignName: string
  actionId: string
  actionName?: string
  accountId?: number
  accountName?: string
  pendingInputCount: number
  successCount: number
  skippedCount: number
  failureCount: number
  errorCount: number
  successBreakdown: CampaignRelationActionBreakdown[]
  skippedBreakdown: CampaignRelationActionBreakdown[]
  failureBreakdown: CampaignRelationActionBreakdown[]
}

// ============================================
// Reports
// ============================================

export interface AccountActionReportQuery {
  flatformType?: string
  accountIds?: number[]
  actionCodes?: string[]
  startIso: string
  endIso: string
}

export interface AccountActionReportAccount {
  id: number
  name: string
  flatformType: string
  accountGroupId?: number | null
  accountGroupName?: string | null
}

export interface AccountActionReportAction {
  code: string
  name: string
  flatformType: string
}

export interface AccountActionReportCell {
  successCount: number
  skippedCount: number
  failureCount: number
  pendingCount: number
}

export interface AccountActionReportRow {
  account: AccountActionReportAccount
  countsByActionCode: Record<string, AccountActionReportCell>
}

export interface AccountActionReportResult {
  query: AccountActionReportQuery
  actions: AccountActionReportAction[]
  rows: AccountActionReportRow[]
  generatedAt: string
}

export type AccountActionReportStatusBucket = 'pending' | 'success' | 'skipped' | 'failure'

export interface AccountActionReportDetailQuery {
  flatformType?: string
  accountId: number
  actionCode: string
  statusBucket: AccountActionReportStatusBucket
  startIso: string
  endIso: string
  page?: number
  pageSize?: number
  exportAll?: boolean
}

export interface AccountActionReportDetailRow {
  id: string
  source: 'campaign_detail' | 'campaign_input_data'
  occurredAt?: string | null
  accountId: number
  accountName: string
  campaignId?: number | null
  campaignName?: string | null
  actionCode: string
  actionName: string
  targetName?: string | null
  targetUid?: string | null
  targetPhone?: string | null
  targetEmail?: string | null
  status: CampaignDetailStatus | 'chờ xử lý'
  detailText?: string | null
  postUrl?: string | null
  statusLabel?: string | null
  subStatusLabel?: string | null
}

export interface AccountActionReportDetailResult {
  query: AccountActionReportDetailQuery
  rows: AccountActionReportDetailRow[]
  total: number
  page: number
  pageSize: number
  generatedAt: string
  accountName: string
  actionName: string
  statusLabel: string
}

export interface ZaloLabelOption {
  id: number
  text: string
  textKey?: string
  color?: string
  emoji?: string
  conversations?: string[]
}

// ============================================
// Account Contact Types
// ============================================

export type ContactType =
  | 'person'
  | 'group'
  | 'page'
  | 'page_inbox_customer'
  | 'zalo_tag'
  | 'phone'
  | 'email'
  | 'campaign_input'
export type ContactStatusFilter = 'active' | 'inactive' | 'all'

export type ContactDatasetSource = 'scan' | 'upload'
export type ContactDatasetScanType =
  | 'facebook_group_members'
  | 'facebook_profile_friends'
  | 'facebook_post_commenters'
  | 'facebook_post_likes'
  | 'zalo_group_members'
  | 'upload_data'
export type ContactDatasetScanStatus = 'completed' | 'partial' | 'failed'
export type ContactDatasetImportSource = 'textbox' | 'image' | 'sheet' | 'excel'

export interface AutoAccountContactDataset {
  id: number
  name: string
  link?: string | null
  description?: string | null
  source: ContactDatasetSource
  accountId: number | null
  flatformType: string
  contactType: ContactType
  scanType: ContactDatasetScanType
  sourceKey: string
  lastScannedAt?: string | null
  lastScanStatus?: ContactDatasetScanStatus | null
  extraData?: Record<string, unknown>
  contactCount?: number
  isDelete: boolean
  staffId?: number
  organizationId?: number | null
  createdAt?: string
  updatedAt?: string
  dataTypeCategoryItemId?: number | null
  dataTypeCode?: DataTypeCategoryCode | null
  dataTypeName?: string | null
}

export interface ContactDatasetListQuery {
  accountId: number
  scanType?: ContactDatasetScanType
  contactType?: ContactType
  source?: ContactDatasetSource
  flatformType?: string
}

export interface ContactDatasetFinalizeInput {
  accountId: number
  scanType: Exclude<ContactDatasetScanType, 'upload_data'>
  contactType: ContactType
  sourceKey: string
  name: string
  link?: string | null
  description?: string | null
  status: ContactDatasetScanStatus
  contactUids: string[]
  extraData?: Record<string, unknown>
  dataTypeCategoryItemId?: number | null
}

export interface SaveUploadDatasetRequest {
  accountIds: number[]
  name: string
  platform: CampaignImportPlatform
  actionId: string
  actionName?: string
  importSource: ContactDatasetImportSource
  sourceLink?: string | null
  rows: CampaignImportDataRow[]
  dataTypeCategoryItemId?: number | null
}

export interface SaveUploadDatasetResult {
  success: boolean
  count: number
  datasets: AutoAccountContactDataset[]
  rows: CampaignImportDataRow[]
}

export type PageInboxPhoneFilter = 'all' | 'has_phone' | 'no_phone'
export type PageInboxMessageFilterMode = 'all' | 'contain_all' | 'contain_any' | 'not_contain_all' | 'not_contain_any'

export interface PageInboxScanOptions {
  mode: 'since_latest_message' | 'last_days'
  days?: number
  maxCustomers: number
}

export interface PageInboxScanInfo {
  latestMessageAt: string | null
  estimatedSecondsPer20000: number
}

export type PageInboxScanStopReason = 'date_limit' | 'customer_limit' | 'exhausted' | 'cancelled' | 'error'

export interface PageInboxContactListQuery {
  columnFilters?: ColumnFilterRequest
  /** Compact recipient/Page fields for campaign selection; filters still use full history. */
  projection?: 'campaign'
  pageUid?: string
  search?: string
  phoneFilter?: PageInboxPhoneFilter
  dateFrom?: string
  dateTo?: string
  messageFilterMode?: PageInboxMessageFilterMode
  messageKeywords?: string
  ids?: number[]
  excludeIds?: number[]
  offset?: number
  limit?: number
}

export interface AccountContactListQuery {
  columnFilters?: ColumnFilterRequest
  contactType?: ContactType
  datasetId?: number
  sortBy?: 'zalo_group_role'
  contactGroupId?: number
  statusFilter?: ContactStatusFilter
  search?: string
  source?: string
  sourcePostUrl?: string
  sourceProfileUrl?: string
  sourceGroupUrl?: string
  zaloTagIds?: Array<number | string>
  zaloNoTag?: boolean
  akaBizTagIds?: number[]
  akaBizNoTag?: boolean
  ids?: number[]
  excludeIds?: number[]
  offset?: number
  limit?: number
}

export interface ContactListResult {
  contacts: AutoAccountContact[]
  total: number
}

export interface ZaloFriendBlocklistPageQuery {
  groupId?: number | null
  mode: 'available' | 'members'
  search?: string
  offset?: number
  limit?: number
}

export type ZaloFriendBlocklistContact = Pick<AutoAccountContact, 'id' | 'name' | 'uid'>

export interface ZaloFriendBlocklistPage {
  contacts: ZaloFriendBlocklistContact[]
  total: number
}

export type ZaloFriendBlocklistMutationResult =
  | { success: true; count: number }
  | {
    success: false
    /** Changes confirmed before the failed request. */
    count: number
    /** Failed/uncertain chunk plus chunks not yet attempted; safe to retry. */
    remainingIds: number[]
    error: string
  }

export interface ZaloGroupMemberContactListQuery extends AccountContactListQuery {
  zaloGroupId?: string
}

export interface ZaloRemarketingCustomerListQuery {
  columnFilters?: ColumnFilterRequest
  campaignActionId?: string
  campaignActionIds?: string[]
  dateFrom?: string
  dateTo?: string
  search?: string
  zaloTagIds?: Array<number | string>
  zaloNoTag?: boolean
  akaBizTagIds?: number[]
  akaBizNoTag?: boolean
  ids?: number[]
  excludeIds?: number[]
  offset?: number
  limit?: number
}

export interface ContactLoadResult {
  success: boolean
  count: number
  pageInboxStopReason?: PageInboxScanStopReason
  datasetId?: number
  error?: string
  stopped?: boolean
  runKey?: string
  sourcePostUrl?: string
  maxCommenters?: number
  maxLikes?: number
  sourceProfileUrl?: string
  sourceProfileUid?: string
  maxFriends?: number
  sourceGroupUrl?: string
  sourceGroupUid?: string
  maxGroupMembers?: number
  zaloGroupId?: string
  zaloGroupName?: string
  usedProxy?: boolean
}

export type ZaloGroupMemberScanMode = 'joined_group' | 'group_link'

export interface ZaloGroupMemberScanRequest {
  mode: ZaloGroupMemberScanMode
  zaloGroupId?: string
  groupName?: string
  link?: string
}

export interface ContactLoadCompleted {
  accountId: number
  contactType: ContactType
  result: ContactLoadResult
  runKey?: string
  operationId?: string
}

export interface ContactLoadProgress {
  accountId?: number
  contactType?: ContactType
  runKey?: string
  message: string
  operationId?: string
}

export interface AutoAccountContact {
  id: number
  accountId: number
  contactType: ContactType
  /** Authoritative platform persisted in auto_account_contacts.flatform_type. */
  flatformType?: string | null
  name: string
  /** Saved Zalo profile name; never falls back to a display name or UID. */
  zaloOriginalName?: string | null
  uid?: string
  url?: string
  extraData?: Record<string, unknown>
  akaBizTagIds?: number[]
  zaloUserId?: number | null
  zaloGroupId?: number | null
  isFriend?: boolean | null
  requiresPostApproval?: boolean | null
  isJoined?: boolean
  isDelete: boolean
  staffId?: number
  organizationId?: number
  createdAt?: string
  updatedAt?: string
}

export type ContactGroupPurpose = 'data_group' | 'zalo_friend_blocklist'

export interface AutoAccountContactGroup {
  id: number
  accountId: number
  contactType: ContactType
  purpose: ContactGroupPurpose
  name: string
  contactCount?: number
  isDelete: boolean
  staffId?: number
  organizationId?: number
  createdAt?: string
  updatedAt?: string
}

export interface ContactGroupMutationResult {
  success: boolean
  count: number
}

// ============================================
// Staff-shared Data Groups
// ============================================

export type DataProvenanceKind =
  | 'manual'
  | 'upload'
  | 'scan'
  | 'automation'
  | 'dynamic_filter'
  | 'external_sync'
  | 'api'
  | 'legacy'
  | 'legacy_unknown'

export type DataGroupRelationshipKind =
  | 'zalo_group_members'
  | 'zalo_remarketing_customers'

export interface DataGroupAccountOptionsQuery {
  groupId?: number | null
  dataTypeCategoryItemId: number | null
}

export interface DataGroupAccountOption {
  accountId: number | null
  accountName: string
  disabledReason: string | null
}

export interface DataGroup {
  access?: GroupAccess
  id: number
  name: string
  color: string
  sortOrder: number
  revision: number
  boundZaloAccountId?: number | null
  boundZaloAccountName?: string | null
  dataTypeCategoryItemId?: number | null
  dataTypeCode?: DataTypeCategoryCode | null
  dataTypeName?: string | null
  datasetSyncMode?: 'manual' | 'dataset_auto'
  note?: string | null
  activeMembershipCount: number
  isDelete: boolean
  staffId?: number
  organizationId?: number
  createdAt?: string
  updatedAt?: string
}

export interface DataGroupPanelBreakdownItem {
  count: number
  name: string
  code?: string | null
  kind?: DataProvenanceKind | null
  dataTypeCategoryItemId?: number | null
  accountId?: number | null
  isDelete?: boolean
}

export interface DataGroupPanelTag {
  id: number
  name: string
  color?: string | null
  count: number
}

export interface DataGroupPanelHistoryItem {
  id: number
  operation: string
  kind: DataProvenanceKind | string
  sourceName?: string | null
  status: string
  result: Record<string, unknown>
  isTargetGroup: boolean
  createdAt?: string | null
  updatedAt?: string | null
}

export interface DataGroupPanelCampaign {
  id: number
  name: string
  actionId?: string | null
  actionName: string
  accountId?: number | null
  accountName: string
  status: CampaignStatus | string
  schedule?: string | null
  originalSchedule?: string | null
  scheduleType?: string | null
  scheduleDays?: string | null
  scheduleWeekDays?: string | null
  lastRunAt?: string | null
  completedAt?: string | null
  createdAt?: string | null
  updatedAt?: string | null
  dailyLimit?: number | null
  sourceStatus?: CampaignDataGroupSourceStatus | null
  inputTotal: number
  inputCompleted: number
  inputFailed: number
  successCount: number
  failureCount: number
  errorCount: number
  runCount: number
}

export interface DataGroupPanelData {
  group: {
    id: number
    name: string
    color: string
    note?: string | null
    creatorName: string
    dataTypeCategoryItemId?: number | null
    dataTypeCode?: DataTypeCategoryCode | null
    dataTypeName: string
    datasetSyncMode: 'manual' | 'dataset_auto'
    revision: number
    createdAt?: string | null
    updatedAt?: string | null
    latestDataAddedAt?: string | null
  }
  summary: {
    externalSyncSourceCount?: number
    activeMembershipCount: number
    uniqueTargetCount: number
    duplicateCount: number
    campaignInputCount: number
    campaignCount: number
    activeCampaignCount: number
    runCount: number
  }
  quality: {
    withLinkCount: number
    withPhoneCount: number
    withUidCount: number
    duplicateCount: number
  }
  sourceBreakdown: DataGroupPanelBreakdownItem[]
  dataTypeBreakdown: DataGroupPanelBreakdownItem[]
  accountBreakdown: DataGroupPanelBreakdownItem[]
  tags: DataGroupPanelTag[]
  history: DataGroupPanelHistoryItem[]
  campaigns: DataGroupPanelCampaign[]
}

export interface DataGroupNoteUpdateResult {
  groupId: number
  note: string | null
  updatedAt?: string | null
}

export type DataGroupDynamicFilterScopeCode = 'enter' | 'leave'
export type DataGroupDynamicFilterJoinCode = 'and' | 'or'
export type DataGroupDynamicFilterFieldCode =
  | 'zalo_tag'
  | 'akabiz_tag'
  | 'zalo_friend_status'
  | 'zalo_group_membership'
export type DataGroupDynamicFilterOperatorCode =
  | 'contains'
  | 'not_contains'
  | 'equals'
  | 'not_equals'
  | 'in'
  | 'out'

export interface DataGroupDynamicFilterCatalogItem {
  id: number
  code: string
  name: string
  description?: string | null
  sortOrder: number
  metadata: Record<string, unknown>
}

export interface DataGroupDynamicFilterValueOption {
  key: string
  label: string
  fieldCode: DataGroupDynamicFilterFieldCode
  accountId?: number | null
  accountName?: string | null
  secondaryLabel?: string | null
}

export interface DataGroupDynamicFilterAccountOption {
  id: number
  name: string
  isDelete: boolean
}

export interface DataGroupDynamicFilterRule {
  id?: number
  scopeCode: DataGroupDynamicFilterScopeCode
  joinCode: DataGroupDynamicFilterJoinCode
  fieldCode: DataGroupDynamicFilterFieldCode
  operatorCode: DataGroupDynamicFilterOperatorCode
  accountId?: number | null
  sortOrder: number
  valueKeys: string[]
  valueLabels: string[]
}

export interface DataGroupDynamicFilterConfig {
  id?: number | null
  groupId: number
  boundZaloAccountId?: number | null
  isEnabled: boolean
  revision: number
  evaluationIntervalMinutes: number
  lastEvaluatedAt?: string | null
  nextEvaluationAt?: string | null
  matchedCount: number
  lastEnteredCount: number
  lastExitedCount: number
  queueCount: number
  rules: DataGroupDynamicFilterRule[]
  catalog: {
    scopes: DataGroupDynamicFilterCatalogItem[]
    joins: DataGroupDynamicFilterCatalogItem[]
    operators: DataGroupDynamicFilterCatalogItem[]
    fields: DataGroupDynamicFilterCatalogItem[]
  }
  accounts: DataGroupDynamicFilterAccountOption[]
  values: DataGroupDynamicFilterValueOption[]
}

export interface SaveDataGroupDynamicFilterRequest {
  groupId: number
  isEnabled: boolean
  evaluationIntervalMinutes?: number
  rules: DataGroupDynamicFilterRule[]
}

export interface DataGroupCampaignNavigationRequest {
  requestId: number
  mode: 'open' | 'create'
  campaignId?: number
  group?: DataGroup
  openFormIfEditable?: boolean
  /** Chỉ với mode 'create' không kèm nhóm: mở Tạo nhanh (Ctrl N, bảng lệnh) thay cho form đầy đủ. */
  view?: 'quick' | 'full'
}

export interface DataProvenance {
  id?: number
  membershipId?: number
  kind: DataProvenanceKind
  datasetId?: number | null
  batchId?: number | null
  sourceAccountId?: number | null
  sourceAccountName?: string | null
  sourceAccountDeleted?: boolean
  automationDetailId?: number | null
  automationId?: number | null
  automationName?: string | null
  automationDetailStatus?: string | null
  sourceCampaignId?: number | null
  sourceCampaignName?: string | null
  targetCampaignId?: number | null
  targetCampaignName?: string | null
  sourceNameSnapshot?: string | null
  relationshipKind?: DataGroupRelationshipKind | null
  dataTypeCategoryItemId?: number | null
  dataTypeCode?: DataTypeCategoryCode | null
  dataTypeName?: string | null
  isCurrent: boolean
  createdAt?: string
  updatedAt?: string
}

export interface DataGroupMember {
  facebookGroupMetadata?: import('./facebookGroupExport').FacebookGroupMetadata
  /** Selection and mutations are keyed by membership id, not contact id. */
  id: number
  groupId: number
  contactId: number
  zaloName?: string | null
  displayName?: string | null
  zaloFriendStatus?: 'friend' | 'request_sent' | 'request_received' | 'stranger' | null
  name: string
  uid?: string | null
  url?: string | null
  phone?: string | null
  email?: string | null
  info1?: string | null
  info2?: string | null
  info3?: string | null
  info4?: string | null
  info5?: string | null
  contactType: ContactType
  flatformType?: string | null
  sourceAccountId?: number | null
  sourceAccountName?: string | null
  sourceAccountDeleted?: boolean
  datasetIds?: number[]
  datasetNames?: string[]
  isFriend?: boolean | null
  isJoined?: boolean | null
  isDelete: boolean
  changeRevision: number
  /** One display source selected by the membership's primary provenance origin. */
  primaryOriginId?: number | null
  sourceCategoryItemId?: number | null
  sourceCode?: 'upload' | 'scan' | 'automation' | 'dynamic_filter' | 'external_sync' | null
  sourceName?: string | null
  sourceAutomationId?: number | null
  sourceAutomationName?: string | null
  /** Semantic type of the stable primary origin used for this row. */
  dataTypeCategoryItemId?: number | null
  dataTypeCode?: DataTypeCategoryCode | null
  dataTypeName?: string | null
  /** Semantic constraint inherited from the owning group. */
  groupDataTypeCategoryItemId?: number | null
  groupDataTypeCode?: DataTypeCategoryCode | null
  groupDataTypeName?: string | null
  provenance?: DataProvenance[]
  createdAt?: string
  updatedAt?: string
}

export interface DataGroupDataset {
  id: number
  groupId?: number | null
  name: string
  link?: string | null
  description?: string | null
  source: ContactDatasetSource
  accountId?: number | null
  sourceAccountName?: string | null
  sourceAccountDeleted?: boolean
  flatformType: string
  contactType: ContactType
  scanType: ContactDatasetScanType
  sourceKey: string
  importSource?: ContactDatasetImportSource | null
  contactCount: number
  dataTypeCategoryItemId?: number | null
  dataTypeCode?: DataTypeCategoryCode | null
  dataTypeName?: string | null
  isDelete: boolean
  createdAt?: string
  updatedAt?: string
}

export interface DataGroupListQuery {
  ownedOnly?: boolean
  search?: string
  compatibleActionId?: string | null
  compatibleDataTypeCategoryItemId?: number | null
  unrestrictedOnly?: boolean
  dataTypeCategoryItemIds?: number[]
  offset?: number
  limit?: number
}

export interface DataGroupListResult {
  groups: DataGroup[]
  total: number
}

export type DataGroupMemberStatusFilter =
  | 'all'
  | 'friend'
  | 'stranger'
  | 'request_sent'
  | 'request_received'
  | 'joined'
  | 'not_joined'
  /** Kept for older renderer builds; new UI uses the explicit states above. */
  | 'active'
  | 'inactive'

export interface DataGroupMemberListQuery {
  /** Export-only projection; ordinary list/filter reads omit this flag. */
  includeFacebookGroupMetadata?: boolean
  columnFilters?: ColumnFilterRequest
  sourceCodes?: Array<'upload' | 'scan' | 'automation' | 'dynamic_filter' | 'external_sync'>
  groupId: number
  search?: string
  accountIds?: number[]
  includeAccountless?: boolean
  contactTypes?: ContactType[]
  flatformTypes?: string[]
  status?: DataGroupMemberStatusFilter
  datasetIds?: number[]
  dataTypeCategoryItemIds?: number[]
  ids?: number[]
  excludeIds?: number[]
  offset?: number
  limit?: number
}

export interface DataColumnReadRequest {
  source: DataTableSource
  accountId?: number
  formId: string
  requestId: string
  query: AccountContactListQuery | PageInboxContactListQuery | ZaloRemarketingCustomerListQuery | DataGroupMemberListQuery
}
export interface DataColumnReadResult {
  available: boolean
  contacts: AutoAccountContact[]
  members: DataGroupMember[]
  ids: number[]
  total: number
}

export interface DataGroupMemberListResult {
  members: DataGroupMember[]
  total: number
}

export interface DataGroupMemberIdListResult {
  ids: number[]
  total: number
}

export interface CreateDataGroupRequest {
  name: string
  boundZaloAccountId?: number | null
  color?: string
  requestId?: string
  dataTypeCategoryItemId?: number | null
}

export interface UpdateDataGroupRequest {
  groupId: number
  /** Omitted preserves the binding; null explicitly removes it. */
  boundZaloAccountId?: number | null
  name?: string
  color?: string
  sortOrder?: number
  /** Omitted means unchanged; NULL explicitly changes the group to unrestricted. */
  dataTypeCategoryItemId?: number | null
}

export interface DataGroupIngestRow {
  contactId?: number
  sourceAccountId?: number | null
  relationshipKind?: DataGroupRelationshipKind | null
  contactType?: ContactType
  flatformType?: string | null
  name?: string | null
  uid?: string | null
  url?: string | null
  phone?: string | null
  email?: string | null
  info1?: string | null
  info2?: string | null
  info3?: string | null
  info4?: string | null
  info5?: string | null
  extraData?: Record<string, unknown>
}

export interface DataGroupIngestRequest {
  requestId: string
  groupId: number
  kind: Exclude<DataProvenanceKind, 'legacy' | 'legacy_unknown'>
  rows: DataGroupIngestRow[]
  datasetId?: number | null
  datasetName?: string | null
  importSource?: ContactDatasetImportSource | null
  sourceAccountId?: number | null
  sourceName?: string | null
  payloadHash?: string | null
  /** Required for typed groups; NULL is only valid for unrestricted groups. */
  dataTypeCategoryItemId?: number | null
}

export interface DataGroupIngestConflict {
  rowIndex?: number
  code: string
  message: string
  aliases?: string[]
}

export interface DataGroupIngestResult {
  requestId: string
  batchId?: number | null
  groupId: number
  groupRevision: number
  insertedMembershipCount: number
  reactivatedMembershipCount: number
  alreadyMemberCount: number
  insertedInputCount: number
  alreadySeenInputCount: number
  incompatibleCount: number
  conflictCount: number
  invalidCount: number
  conflicts: DataGroupIngestConflict[]
}

export interface DataGroupMemberMutationRequest {
  groupId: number
  membershipIds: number[]
  requestId: string
}

export interface MoveDataGroupMembersRequest extends DataGroupMemberMutationRequest {
  targetGroupId: number
}

export interface DataGroupMutationResult {
  success: boolean
  count: number
  groupRevision?: number
  detachedAutomationCount?: number
  ingest?: DataGroupIngestResult
}

export type CampaignDataGroupSourceStatus = 'baselining' | 'active' | 'stopped'

export interface CampaignDataGroupSource {
  id: number
  campaignId: number
  groupId: number
  baselineRevision: number
  status: CampaignDataGroupSourceStatus
  startedAt?: string | null
  stoppedAt?: string | null
  stopReason?: string | null
  lastIngestAt?: string | null
  /** V723: ngày cuối cùng (giờ Việt Nam, yyyy-mm-dd) nhận data mới; null = chiến dịch tạo trước V723. */
  syncEndDate?: string | null
  /** V723: bỏ tích "Liên tục đồng bộ" lúc tạo, chỉ lấy data đang có trong nhóm. */
  syncOnce?: boolean
  createdAt?: string
  updatedAt?: string
}

/** V723: đặt / đổi đồng bộ Nhóm data (aka_agent_set_campaign_data_group_sync). */
export interface SetCampaignDataGroupSyncRequest {
  campaignId: number
  enabled: boolean
  /** yyyy-mm-dd (giờ Việt Nam); null khi bỏ tích. */
  endDate: string | null
  /** true ngay sau khi gắn nguồn lúc tạo; false ở form Sửa / hộp bật lại. */
  initial: boolean
  requestId: string
}

export interface BindCampaignDataGroupSourceRequest {
  requestId: string
  campaignId: number
  groupId: number
  bundleId?: number | null
}

export interface DataGroupCampaignTargetPreviewRequest {
  groupId: number
  actionId: string
  accountIds: number[]
}

export interface DataGroupCampaignTargetPreview {
  accountId: number
  activeMembershipCount: number
  compatibleMembershipCount: number
  validTargetCount: number
  incompatibleMembershipCount: number
  duplicateTargetCount: number
}

export interface SnapshotDataGroupToCampaignRequest {
  requestId: string
  campaignId: number
  groupId: number
  campaignSchedule: string
  campaignStatus: Extract<CampaignStatus, 'chờ xử lý' | 'tạm dừng'>
}

export interface SnapshotDataGroupToCampaignResult {
  requestId: string
  campaignId: number
  groupId: number
  groupRevision: number
  activeMembershipCount: number
  insertedCount: number
  alreadySeenCount: number
  incompatibleCount: number
  conflictCount: number
}

export interface CampaignDataGroupChangePreflight {
  allowed: boolean
  reason: string
  canonicalCount: number
}

export interface DataGroupLatestIngestStats {
  groupId: number
  groupRevision: number
  /** Raw active membership rows. The same target may appear more than once. */
  activeMembershipCount: number
  /** Distinct canonical targets with at least one currently-active membership. */
  uniqueCompatibleTargetCount: number
  /** Distinct campaign input rows ever materialized from this group. */
  campaignInputCount: number
  latestBatchId: number | null
  latestRequestId: string | null
  latestKind: DataProvenanceKind | null
  latestSourceName: string | null
  latestBatchStatus: string | null
  latestResult: Record<string, unknown>
  insertedMembershipCount: number
  reactivatedMembershipCount: number
  alreadyMemberCount: number
  removedMembershipCount: number
  insertedInputCount: number
  alreadySeenInputCount: number
  incompatibleCount: number
  conflictCount: number
  invalidCount: number
  baseliningSourceCount: number
  activeSourceCount: number
  stoppedSourceCount: number
  latestBatchCreatedAt: string | null
  latestBatchUpdatedAt: string | null
}

export interface CampaignCreationBundle {
  id: number
  requestId: string
  status: 'staged' | 'ready' | 'failed'
  expectedCampaignCount: number
  readyCampaignCount: number
  error?: string | null
  createdAt?: string
  updatedAt?: string
}

export interface CreateCampaignBundleRequest {
  requestId: string
  expectedCampaignCount: number
}

// ============================================
// Campaign result automations (campaign A -> campaign B)
// ============================================

export type AutomationDataType = 'phone' | 'email' | 'zalo_uid' | 'facebook_uid'

export type AutomationDelayUnit = 'minute' | 'hour' | 'day'

export type AutomationScheduleMode = 'immediate' | 'after_delay' | 'daily_time' | 'fixed_at'

export type AutomationActionType = 'campaign_detail_route'

export type AutomationExecutionStatus =
  | 'chờ xử lý'
  | 'đang xử lý'
  | 'đã thêm'
  | 'bỏ qua'
  | 'lỗi'

export interface AutomationTriggerCondition {
  /** Omitted preserves a saved filter; null clears it. */
  subStatusIds?: number[] | null
  subStatusLabels?: string[] | null
  id?: number
  statusMappingId?: number | null
  semanticStatusId?: number | null
  actionCode?: string | null
  actionName?: string | null
  isWildcard?: boolean
  status: string
  statusLabel?: string
}

export interface Automation {
  id: number
  name: string
  actionType: AutomationActionType
  isActive: boolean
  sourceCampaignId: number
  /** Optional campaign destination. At least this or targetDataGroupId is required. */
  targetCampaignId: number | null
  dataType: AutomationDataType
  dataTypeCategoryItemId?: number | null
  dataTypeCode?: DataTypeCategoryCode | null
  dataTypeName?: string | null
  targetContactGroupId?: number | null
  /** Optional staff-shared destination; independent from the A → B campaign route. */
  targetDataGroupId?: number | null
  targetDataGroupName?: string | null
  scheduleMode: AutomationScheduleMode
  delayValue: number | null
  delayUnit: AutomationDelayUnit | null
  delayExactTime: string | null
  dailyTime: string | null
  delayDays: number
  delayHours: number
  fixedAt?: string | null
  note?: string | null
  lastDataAt?: string | null
  activatedAt?: string | null
  isDelete?: boolean
  staffId?: number
  organizationId?: number
  createdAt?: string
  updatedAt?: string
  sourceCampaignName?: string
  targetCampaignName?: string
  sourceAccountId?: number
  targetAccountId?: number
  sourceAccountName?: string
  targetAccountName?: string
  sourceActionId?: string
  targetActionId?: string
  sourceActionName?: string
  targetActionName?: string
  triggerConditions: AutomationTriggerCondition[]
}

export interface AutomationInput {
  name: string
  actionType?: AutomationActionType
  sourceCampaignId: number
  /** Optional campaign destination. At least this or targetDataGroupId is required. */
  targetCampaignId: number | null
  dataType: AutomationDataType
  dataTypeCategoryItemId?: number | null
  targetContactGroupId?: number | null
  targetDataGroupId?: number | null
  scheduleMode: AutomationScheduleMode
  delayValue?: number | null
  delayUnit?: AutomationDelayUnit | null
  delayExactTime: string | null
  dailyTime?: string | null
  delayDays?: number
  delayHours?: number
  fixedAt?: string | null
  note?: string | null
  isActive?: boolean
  triggerConditions: AutomationTriggerCondition[]
}

export type AutomationSortField =
  | 'name'
  | 'createdAt'
  | 'updatedAt'
  | 'lastDataAt'
  | 'isActive'

export interface AutomationListQuery {
  page?: number
  pageSize?: number
  search?: string
  isActive?: boolean
  dataType?: AutomationDataType
  sourceCampaignId?: number
  targetCampaignId?: number
  updatedFrom?: string
  sortBy?: AutomationSortField
  sortDirection?: 'asc' | 'desc'
}

export interface AutomationListResult {
  items: Automation[]
  total: number
  page: number
  pageSize: number
}

export interface AutomationCampaignOption {
  id: number
  name: string
  actionId: string
  actionName?: string
  accountId: number
  accountName?: string
  platformType: string
  status: string
  dataTypes: AutomationDataType[]
  semanticDataTypes?: CampaignActionDataType[]
  contactTypeByDataType?: Partial<Record<AutomationDataType, ContactType>>
}

export interface AutomationTriggerOption {
  campaignActionId: string
  statusMappingId?: number | null
  semanticStatusId?: number | null
  actionCode?: string | null
  actionName?: string | null
  isWildcard: boolean
  status: string
  statusLabel: string
}

export interface AutomationContactGroupOption {
  id: number
  name: string
  accountId: number
  contactType: ContactType
}

export interface AutomationActionOption {
  id: 'campaign_detail_route' | 'zalo_friend_status_check' | 'akaagent_campaign_notification'
  name: string
  description?: string | null
  isAvailable: boolean
  isActive: boolean
  sortOrder: number
}

export interface AutomationOptions {
  actions: AutomationActionOption[]
  campaigns: AutomationCampaignOption[]
  triggerOptions: AutomationTriggerOption[]
  contactGroups: AutomationContactGroupOption[]
  dataGroups: DataGroup[]
  dataTypeCategories?: DataTypeCategoryItem[]
}

export interface AutomationExecution {
  id: number
  automationId: number
  automationName?: string | null
  campaignRole?: 'source' | 'target'
  sourceCampaignName?: string | null
  targetCampaignName?: string | null
  targetCampaignId?: number | null
  sourceCampaignDetailId: number
  sourceInputDataId: number
  targetInputDataId?: number | null
  targetContactGroupMemberId?: number | null
  targetDataGroupId?: number | null
  targetDataGroupMemberId?: number | null
  targetDataGroupSyncStatus?: 'pending' | 'completed' | 'skipped' | 'failed' | null
  targetDataGroupSyncError?: string | null
  sourceStatus: string
  dataType: AutomationDataType
  dataTypeCategoryItemId?: number | null
  dataTypeCode?: DataTypeCategoryCode | null
  dataTypeName?: string | null
  dataValue: string
  triggeredAt: string
  scheduledAt: string
  processedAt?: string | null
  status: AutomationExecutionStatus
  attemptCount: number
  errorMessage?: string | null
  dataSnapshot?: Record<string, unknown> | null
  targetResultStatus?: string | null
  targetResultCount?: number
  targetContactGroupName?: string | null
  targetDataGroupName?: string | null
  createdAt?: string
  updatedAt?: string
}

export interface AutomationExecutionListQuery {
  page?: number
  pageSize?: number
  status?: AutomationExecutionStatus
}

export interface AutomationExecutionListResult {
  items: AutomationExecution[]
  total: number
  page: number
  pageSize: number
}

export type CampaignAutomationExecutionRole = 'all' | 'source' | 'target'

export interface CampaignAutomationExecutionListQuery {
  campaignId: number
  role?: CampaignAutomationExecutionRole
  status?: AutomationExecutionStatus | ''
  search?: string
  dateFrom?: string | null
  dateTo?: string | null
  offset?: number
  limit?: number
}

export interface CampaignAutomationExecutionListResult {
  items: AutomationExecution[]
  total: number
  offset: number
  limit: number
}

export interface AutomationUpdatedEvent {
  automationId?: number
  executionId?: number
  reason: 'created' | 'updated' | 'deleted' | 'active_changed' | 'execution_changed'
}

export interface AkaBizContactTag {
  id: number
  name: string
  contactCount?: number
  isDelete: boolean
  staffId?: number
  organizationId?: number | null
  createdAt?: string
  updatedAt?: string
}

export type ContentTemplateChannelName =
  | 'sms'
  | 'zalo_message'
  | 'facebook_post'
  | 'facebook_message'
  | 'facebook_comment'
  | 'email'
  /** Comment TikTok (loại nội dung V758): chỉ chữ, một dòng. Chỉ hiện khi DB đã có loại này và tổ chức bật TikTok. */
  | 'tiktok_comment'
  | 'tiktok_message'

export interface ContentTemplateVariant {
  text: string
}

export interface ContentTemplateChannelConfig {
  enabled: boolean
  variants: ContentTemplateVariant[]
  /** Media is scoped to this channel, never shared or resolved from legacy image_urls. */
  imageUrls: string[]
  /** Zalo Message / Facebook Post only: variants contain sanitized rich HTML. */
  formattedContentEnabled?: boolean
  /** Email-only: one subject shared by every body variant. */
  subject?: string
  /** Email-only: variants contain sanitized HTML. */
  isHtml?: boolean
}

export type ContentTemplateChannels = Partial<Record<ContentTemplateChannelName, ContentTemplateChannelConfig>>

export interface ContentTemplate {
  access?: GroupAccess
  id: number
  name: string
  groupId: number | null
  groupName: string | null
  channels: ContentTemplateChannels
  isDelete: boolean
  staffId?: number
  organizationId?: number | null
  createdAt?: string
  updatedAt?: string
}

export interface CreateContentTemplateInput {
  name: string
  groupId?: number | null
  channels: ContentTemplateChannels
}

export type UpdateContentTemplateInput = Partial<CreateContentTemplateInput>

export interface ContentTemplateGroup {
  access?: GroupAccess
  id: number
  name: string
  description: string | null
  order: number
  isActive: boolean
  isDelete: boolean
  /** Derived from the complete template list in the renderer; null until it is available. */
  templateCount: number | null
  staffId?: number
  organizationId?: number | null
  createdAt?: string
  updatedAt?: string
}

export interface CreateContentTemplateGroupInput {
  name: string
  description?: string | null
  order?: number
  isActive?: boolean
}

export type UpdateContentTemplateGroupInput = Partial<CreateContentTemplateGroupInput>

export interface ContentTemplateContentType {
  id: number
  name: ContentTemplateChannelName
  label: string
  order: number
  isActive: boolean
}

export interface EmailNotificationSettings {
  id?: number
  staffId?: number
  organizationId?: number | null
  isEnabled: boolean
  recipientEmails: string[]
  notifyCampaignCompleted: boolean
  dailyReportEnabled: boolean
  dailyReportTime: string
  isDelete?: boolean
  createdAt?: string
  updatedAt?: string
}

// ============================================
// Notification center (DB V457, RPC aka_agent_notification_center)
// Mirrors akaAgentWebApp packages/control-api/src/notifications.ts; helpers live in
// shared/notificationCenter.ts. Old DBs without V457 fall back to EmailNotificationSettings.
// ============================================

export type NotificationEventType =
  | 'campaign.status_changed'
  | 'account.status_changed'
  | 'report.scheduled'
  | 'data_group.membership_changed'
  | 'system.test'
export type NotificationCampaignStatus = 'hoàn thành' | 'tạm dừng' | 'đang chạy' | 'chờ xử lý'
export type NotificationLoginEvent = 'logout' | 'checkpoint' | 'login'
export type NotificationAccountRunStatus = 'chờ xử lý' | 'đang chạy' | 'tạm dừng'
export type NotificationGroupAction = 'added' | 'removed'
export type NotificationSeverity = 'info' | 'warning' | 'critical'
export type NotificationChannelState = 'none' | 'pending' | 'sent' | 'partial' | 'failed' | 'skipped'
export type NotificationDeliveryMode = 'dry_run' | 'live'
export type NotificationTestChannel = 'email' | 'push'

export interface NotificationSubscriptionBase {
  enabled: boolean
  email: boolean
  push: boolean
  cooldownMinutes: number | null
}

export interface CampaignStatusSubscription extends NotificationSubscriptionBase {
  toStatuses: NotificationCampaignStatus[]
  campaignIds: number[] | null
}

export interface AccountStatusSubscription extends NotificationSubscriptionBase {
  loginEvents: NotificationLoginEvent[]
  runStatuses: NotificationAccountRunStatus[]
  accountIds: number[] | null
}

export interface ScheduledReportSubscription extends NotificationSubscriptionBase {
  /** 1 = Thứ Hai … 7 = Chủ nhật */
  weekDays: number[]
  /** "HH:MM", 1–6 mốc, giờ Việt Nam */
  times: string[]
  skipWhenIdle: boolean
  nextRunAt?: string | null
}

export interface DataGroupMembershipSubscription extends NotificationSubscriptionBase {
  groupIds: number[] | null
  actions: NotificationGroupAction[]
  bucketMinutes: number
  includeSharedGroups: boolean
}

export interface NotificationSubscriptions {
  campaignStatus: CampaignStatusSubscription
  accountStatus: AccountStatusSubscription
  scheduledReport: ScheduledReportSubscription
  dataGroupMembership: DataGroupMembershipSubscription
}

export interface NotificationDevice {
  id: number
  name: string | null
  model: string | null
  osVersion: string | null
  appVersion: string | null
  enabled: boolean
  hasToken: boolean
  permissionStatus: 'granted' | 'denied' | 'undetermined' | 'provisional' | null
  lastRegisteredAt: string
  lastSuccessAt: string | null
  isCurrentDevice: boolean
}

export interface NotificationSettings {
  revision: number
  timezone: string
  updatedAt: string | null
  updatedByClient: string | null
  centerEnabled: boolean
  deliveryMode: NotificationDeliveryMode
  channels: {
    email: { enabled: boolean; recipients: string[]; unverified: string[] }
    push: { enabled: boolean; devices: NotificationDevice[] }
  }
  subscriptions: NotificationSubscriptions
  /**
   * Mốc gửi kế tiếp của các thông báo theo lịch (báo cáo 12:00 / 18:00, Chào ngày mới; V621), để Desktop hỏi số chưa đọc đúng lúc
   * có báo cáo mới (thông báo nổi). Chỉ đọc, không gửi lại khi lưu. Máy chủ cũ không có thì rỗng.
   */
  upcomingRunAts?: string[]
}

export interface SaveNotificationSettingsRequest {
  revision: number
  channels?: {
    email?: { enabled?: boolean; recipients?: string[] }
    push?: { enabled?: boolean }
  }
  subscriptions?: Partial<{
    campaignStatus: CampaignStatusSubscription
    accountStatus: AccountStatusSubscription
    scheduledReport: Omit<ScheduledReportSubscription, 'nextRunAt'>
    dataGroupMembership: DataGroupMembershipSubscription
  }>
}

export interface NotificationListItem {
  id: number
  eventType: NotificationEventType
  severity: NotificationSeverity
  title: string | null
  body: string | null
  occurredAt: string
  createdAt: string
  readAt: string | null
  emailState: NotificationChannelState
  pushState: NotificationChannelState
  campaignId: number | null
  accountId: number | null
  dataGroupId: number | null
  entityKey: string
}

export interface NotificationCursor { createdAt: string; id: number }

export interface NotificationListQuery {
  cursor?: NotificationCursor | null
  limit?: number
  type?: NotificationEventType | null
  unreadOnly?: boolean
}

export interface NotificationListPage {
  items: NotificationListItem[]
  nextCursor: NotificationCursor | null
  unreadCount: number
}

export interface NotificationDeliverySummary {
  channel: 'email' | 'push'
  status: 'pending' | 'sending' | 'retrying' | 'sent' | 'failed' | 'skipped' | 'cancelled'
  sentAt: string | null
  attempts: number
  errorCode: string | null
  /** Email đã che bớt hoặc tên iPhone */
  destination: string
}

export interface NotificationContentSection {
  title: string
  tone?: 'activity' | 'result' | 'issue' | 'info'
  rows?: Array<{ label: string; value: string; tone?: 'ok' | 'warn' | 'bad' | 'muted' }>
  /** `tiles`: các hàng vẽ thành ô số (Chào ngày mới, báo cáo; WebApp hợp đồng V621). Thiếu: danh sách nhãn – giá trị. */
  display?: 'tiles'
  table?: { columns: string[]; rows: string[][] }
  note?: string
}

/**
 * Nút của tin chủ động Trợ lý aka (`content.actions`, akaAgent V697 / V701). Desktop chỉ làm việc mở (chiến dịch, tài khoản,
 * hội thoại Chat), không làm lệnh ghi (tiếp tục chạy, thêm data) từ thông báo.
 */
export interface NotificationContentAction {
  kind: 'open_campaign' | 'open_campaigns' | 'resume_campaign' | 'add_data' | 'relogin_account' | 'open_chat'
  label: string
  campaignId: number | null
  campaignIds: number[]
  accountId: number | null
  /** Mã công khai hội thoại Chat Web (`chat.akabiz.biz/c/<mã>`). */
  conversationId: string | null
}

/** Dữ liệu đã chốt lúc dựng (contentSnapshot); email và chi tiết trong app cùng dùng. */
export interface NotificationContent {
  kind: 'campaign' | 'account' | 'report' | 'data_group' | 'test' | 'verify_email' | 'package' | 'assistant'
  headline: string
  countedAt?: string | null
  sections: NotificationContentSection[]
  links?: Array<{ label: string; url: string }>
  actions?: NotificationContentAction[]
}

export interface NotificationDetail extends Omit<NotificationListItem, 'body' | 'title'> {
  title: string | null
  body: string | null
  emailSubject: string | null
  content: NotificationContent | null
  templateVersion: number | null
  suppressedCount: number
  mergedCount: number
  deliveries: NotificationDeliverySummary[]
}

/** `upToId`: mục mới nhất đang hiện; `type` chỉ đánh dấu một loại (khi đang lọc). Server đánh dấu theo thứ tự hộp thư (created_at, id). */
export type NotificationReadRequest = { ids: number[] } | { upToId: number; type?: NotificationEventType }
export interface NotificationReadResult { ok: true; updated: number; unreadCount: number }
export interface NotificationTestResult { ok: true; id: number; deliveryMode: NotificationDeliveryMode }
export interface NotificationVerificationResult { ok: true; requested: boolean }
export interface NotificationDeviceRemoval { ok: true; updated: number }

/**
 * IPC result of every notification-center call. Errors are returned (not thrown) so the
 * renderer can branch on `code`; `notification_center_not_ready` means the DB has no V457
 * RPC yet and the legacy email form must be shown. `message` is always Vietnamese UI text.
 */
export type NotificationCenterResult<T> =
  | { ok: true; data: T }
  | { ok: false; code: string; message: string }

export type AppNotificationLevel = 'info' | 'success' | 'warning' | 'error'

export interface AppNotification {
  id: number
  title: string | null
  message: string
  level: AppNotificationLevel
  linkLabel: string | null
  linkUrl: string | null
  startsAt: string | null
  endsAt: string | null
  updatedAt?: string
}

export interface LoginScreenContent {
  notification: AppNotification | null
  links: {
    website: string | null
    userGuide: string | null
    upgradePayment: string | null
    contactUs: string | null
    /** Trang Lấy lại tài khoản của cổng gia hạn CRM (email + SĐT đã đăng ký). */
    recoverAccount: string | null
    /** Trang Đăng ký dùng thử của cổng gia hạn CRM. */
    trialSignup: string | null
  }
}

// ============================================
// Auth Types
// ============================================

export type AuthEntitlementFeature = 'facebookCore' | 'facebookFanpage' | 'email' | 'zalo' | 'sms'

export type AuthDailySendLimits = Record<AuthEntitlementFeature, number | null>
export type AuthAccountLimits = Record<AuthEntitlementFeature, number | null>

export interface AuthEntitlements {
  facebookCore: boolean
  facebookFanpage: boolean
  email: boolean
  zalo: boolean
  sms: boolean
  dailySendLimits: AuthDailySendLimits
  accountLimits: AuthAccountLimits
}

export interface AuthSessionExpiredPayload {
  message: string
}

/**
 * Main -> renderer notification emitted when the effective organization Zalo
 * entitlement changes runtime target after the desktop session was initialized.
 * The running session deliberately keeps its original target until app restart.
 */
export interface ZaloRuntimeRestartRequiredPayload {
  sessionIsZaloServer: boolean
  databaseIsZaloServer: boolean
  sessionIsZaloShowWeb: boolean
  databaseIsZaloShowWeb: boolean
  message: string
}

export interface AuthAccountProduct {
  /** Representative source row; grouped cards may merge limits from multiple active rows. */
  organizationProductId: number | null
  feature: AuthEntitlementFeature | null
  productId: number | null
  productName: string
  packageName: string
  packageType: string | null
  displayName: string
  displayOrder: number
  expirationDate: string | null
  maxAccounts: number | null
  isActive: boolean
  /** `org_organization_product.duration_days` (thời hạn gói, ngày); null khi không có. Dùng cho nhắc gia hạn. */
  durationDays?: number | null
}

export interface AuthChatSyncProduct {
  organizationProductId: number
  productId: number | null
  productName: string
  packageName: string
  displayName: string
  expirationDate: string | null
  isActive: boolean
  isChatSync: boolean
}

export interface ZaloAccountCapabilities {
  /** Zalo QR/zca-js accounts granted when any Product 16/18 row is active. */
  qr: boolean
  /** Optional Zalo Web accounts granted when any active row enables Show Web. */
  web: boolean
  /** Optional Server accounts granted when any active row enables Server. */
  server: boolean
}

export interface AuthUser {
  appAccess?: import('./appAccess').AppAccessSnapshot
  staffId: number
  organizationId: number
  name: string
  username: string
  phone?: string | null
  organizationName: string
  isAdminAkabiz: boolean
  /** org_staff.is_admin; absent on legacy/server identities means no Admin access. */
  isAdmin?: boolean
  useTestWorkflow: boolean
  isZaloServer: boolean
  /** Legacy organization-level snapshot kept only for restart compatibility. */
  isZaloShowWeb: boolean
  /** Account subtypes granted when this app session started. */
  zaloAccountCapabilities: ZaloAccountCapabilities
  entitlements: AuthEntitlements
  accountProducts: AuthAccountProduct[]
  /** Quyền đồng bộ Chat hiệu lực, gộp từ Product Zalo 16/18 còn hạn của tổ chức. */
  isChatSync?: boolean
  /**
   * Tài khoản Zalo Server của tổ chức không Chat chạy trên Fly; chốt lúc đăng nhập theo cờ engine v2 của tổ chức (V513,
   * `resolveZaloServerOnFlyAtLogin`): bật = Fly, tắt = App Server. Đúng (và có quyền Server) thì mọi việc của tài khoản Server
   * đi ChatApi (`serverAccountsUseChatApi`): tiến trình, QR, kiểm phiên, đăng xuất, quét data, kiểm SĐT.
   */
  zaloServerOnFly?: boolean
  /**
   * V513: tổ chức bật cờ engine v2 (`org_organization.use_new_zalo_runtime`, cùng cờ chọn bộ mới cho tài khoản Server trên Fly), hoặc
   * V667: cờ tắt mà tổ chức có trong công tắc `engine.zalo_server_vps` (tài khoản Server chạy engine v2 trên App Server).
   * Chốt lúc đăng nhập; chỉ khi true bản Desktop này mới chạy bộ mới cho tài khoản Zalo QR/Web, còn lại chạy bộ cũ. Không dùng để chọn
   * nơi chạy tài khoản Zalo Server (`zaloServerOnFly` chỉ theo cờ).
   */
  campaignEngineV2?: boolean
  /**
   * V556: tổ chức nằm trong thiết lập engine.facebook (aka_agent_engine_facebook_enabled_v1, đọc theo phiên). Chốt lúc đăng nhập,
   * không phụ thuộc quyền Zalo; chỉ khi true bản Desktop này mới chạy chiến dịch Facebook bằng engine v2 (loại nào do hàm phủ quyết định).
   * Tắt khẩn cấp có hiệu lực ở lần nhận lượt kế tiếp nhờ claim kiểm lại (not_enabled → bộ cũ tới hết phiên).
   */
  facebookEngineV2?: boolean
  /**
   * V618: tổ chức nằm trong web_scan.campaigns (quét data website: tài khoản "Website" + 3 loại chiến dịch Tìm data). Chốt lúc đăng nhập;
   * claim kiểm lại mỗi lượt nên tắt có hiệu lực ngay cho việc chạy.
   */
  webScanEnabled?: boolean
  /** V618: mặc định / trần giới hạn ngày và thời gian nghỉ của quét data website (web_scan.campaigns.limits). */
  webScanLimits?: import('./webScan').WebScanLimits
  /** V738: tổ chức nằm trong web_post.campaigns (tài khoản theo trang BĐS + form Đăng tin BĐS). Chốt lúc đăng nhập. */
  webPostEnabled?: boolean
  webPostLimits?: import('./listingPost').ListingPostLimits
  /** web_post.campaigns.autoPost (V740): DB đã có bộ chạy đăng tin. */
  webPostAutoPost?: boolean
  /**
   * Tổ chức nằm trong tiktok.campaigns (tài khoản và chiến dịch TikTok). Chốt lúc đăng nhập; claim kiểm
   * lại mỗi lượt nên tắt có hiệu lực ngay cho việc chạy.
   */
  tiktokEnabled?: boolean
  /** Trần số video cần comment, độ dài comment và tin nhắn TikTok. */
  tiktokLimits?: import('./tiktok').TiktokLimits
  /** Desktop Chat menu snapshot, fixed until the next authenticated app session. */
  chatWebEnabledAtLogin?: boolean
  /** Opaque desktop login generation; never a Chat authentication token. */
  chatWebSessionId?: string
  /** Danh sách sản phẩm dùng cho màn hình Cài đặt Đồng bộ Chat chỉ xem. */
  chatSyncProducts?: AuthChatSyncProduct[]
  deviceLabel?: string | null
  devicePlatform?: string | null
  deviceBoundAt?: string | null
  deviceLastSeenAt?: string | null
}

/** Loại trang gia hạn CRM cần mở khi tổ chức không còn sản phẩm akaAgent còn hạn. */
export type AuthRenewalKind = 'trial_expired' | 'package_expired' | 'no_package'

export interface AuthRenewalProduct {
  productId: number
  displayName: string
  isTrial: boolean
  expirationDate: string | null
}

/**
 * Thông tin hiển thị màn Gia hạn. Không chứa mật khẩu, token hay link ký số;
 * main giữ thông tin đăng nhập và mã sản phẩm cần gia hạn.
 */
export interface AuthRenewalRequired {
  kind: AuthRenewalKind
  username: string
  focusProduct: AuthRenewalProduct | null
  products: AuthRenewalProduct[]
}

export type AuthLoginResult =
  | { status: 'authenticated'; user: AuthUser; loginState?: AuthLocalState; automaticLoginAllowed?: boolean }
  | { status: 'manual_login_required'; loginState?: AuthLocalState }
  | { status: 'policy_required' }
  | { status: 'renewal_required'; renewal: AuthRenewalRequired }

/**
 * Kết quả kiểm lại ở màn Gia hạn. `renewal_ended`: phiên gia hạn đã kết thúc
 * (gói đã còn hạn nhưng đăng nhập vướng bước khác, hoặc quá thời gian chờ) —
 * renderer về màn đăng nhập kèm câu báo.
 */
export type AuthRenewalRecheckResult = AuthLoginResult | { status: 'renewal_ended'; message: string }

/** Webview màn Gia hạn: renderer gắn `about:blank`, main tự nạp link ký số. */
export interface RenewalWebDescriptor {
  partition: string
  url: string
}

export interface RenewalWebState {
  revision: number
  status: 'loading' | 'ready' | 'error'
  /** false: không lấy được link ký số, khách đăng nhập cổng bằng mật khẩu. */
  signed: boolean
  /** Trang CRM báo đơn đã kích hoạt; renderer kiểm tra lại để vào phần mềm. */
  orderCompleted: boolean
  message?: string
}

export interface ChatWebState {
  sessionId: string
  revision: number
  /** Changes only when a crashed guest must be replaced after authentication. */
  webviewGeneration: number
  status: 'connecting' | 'ready' | 'error' | 'signed-out' | 'closed'
  partition: string
  url: string
  message?: string
}

export interface CrmWebDescriptor {
  partition: string
  url: string
}

export interface LoginPreferences {
  rememberLogin: boolean
  autoLogin: boolean
  startupEnabled: boolean
}

export interface SavedLoginCredentials {
  username: string
  password: string
}

export interface AuthLocalState {
  manualLoginRequired?: boolean
  loginOptions: LoginPreferences
  rememberedLogin: { username: string; hasCredential: boolean; source?: 'recovery' } | null
  warningMessage?: string | null
}

export interface AuthBootstrapResult extends AuthLocalState {
  user: AuthUser | null
  policyAcceptanceRequired?: boolean
  /** Tự đăng nhập lúc mở app gặp tài khoản hết hạn: mở thẳng màn Gia hạn. */
  renewal?: AuthRenewalRequired | null
  errorMessage?: string | null
}

export interface DeviceLockResetResult {
  success: boolean
  changed: boolean
  remainingChanges: number | null
  code: 'changed' | 'already_unbound' | 'quota_exhausted' | 'device_online' | 'binding_conflict' | 'not_authorized' | 'not_found' | 'inactive'
}

export interface StartupSettingResult {
  enabled: boolean
}

export interface AiRewriteContentRequest {
  content: string
}

export interface AiWriteMultiOtherContentRequest {
  content: string
  countContent: number
}

export interface AiGenerateCampaignNameRequest {
  actionId: string
  actionName: string
  accountId?: number
  accountName?: string
}

export interface SystemSetting {
  id: number
  key: string
  value?: string | null
  description?: string | null
  isSecret: boolean
  isActive: boolean
  createdAt?: string
  updatedAt?: string
}

export type CampaignAssistantMessageRole = 'user' | 'assistant'

export interface CampaignAssistantMessage {
  role: CampaignAssistantMessageRole
  content: string
  timestamp?: number
}

export interface CampaignAssistantContextSnapshot {
  snapshotAt: string
  campaign: Record<string, unknown>
  campaignSummary: Record<string, unknown>
  account: Record<string, unknown> | null
  action: Record<string, unknown> | null
  inputSummary: Record<string, unknown>
  inputData: Array<Record<string, unknown>>
  runResults: Array<Record<string, unknown>>
  progressLogs: Array<Record<string, unknown>>
  bugLogs: {
    campaignErrorDetails: Array<Record<string, unknown>>
    accountErrorStates: Array<Record<string, unknown>>
    runTraces: Array<Record<string, unknown>>
  }
  accountActionLimits: Array<Record<string, unknown>>
  ruleDiagnosis: Record<string, unknown>
  limits: {
    maxContextRows: number
    maxMessages: number
  }
}

export interface CampaignAssistantContextResult {
  contextSnapshot: CampaignAssistantContextSnapshot
}

export interface CampaignAssistantChatRequest {
  campaignId: number
  contextSnapshot: CampaignAssistantContextSnapshot
  messages: CampaignAssistantMessage[]
}

export interface CampaignAssistantChatResponse {
  content: string
  provider: string
  model: string
  generatedAt: string
  usage?: unknown
}

export type CampaignImportPlatform = 'facebook' | 'zalo' | 'email' | 'sms' | 'tiktok'

export interface CampaignImportDataRow {
  name?: string
  phone?: string
  phoneCarrier?: VietnamMobileCarrier | null
  uid?: string
  email?: string
  info1?: string
  info2?: string
  info3?: string
  info4?: string
  info5?: string
}

export interface CampaignImportImageRequest {
  imageDataUrl: string
  platform: CampaignImportPlatform
  actionId?: string
  /** Preserve unfiltered source rows for Desktop verification. */
  responseMode?: 'source'
}

export interface CampaignImportSheetRequest {
  linkSheet: string
  platform: CampaignImportPlatform
  actionId?: string
  responseMode?: 'source'
}

export type AkaBizIntegrationKind = 'sms' | 'zaloWeb' | 'akaBizDesktop'
export type AkaBizCampaignListKind = 'sms' | 'zaloPhone' | 'zaloGroupLink' | 'desktopZaloPhone' | 'desktopZaloGroupLink'

export interface AkaBizStaffBasic {
  id: number
  staffId?: number
  name: string | null
  username: string
  installPath?: string | null
  dbPath?: string | null
}

export interface AkaBizIntegrationInfo extends AkaBizStaffBasic {
  staffId: number
  integratedAt: string
}

export interface AkaBizIntegrations {
  sms?: AkaBizIntegrationInfo | null
  zaloWeb?: AkaBizIntegrationInfo | null
  akaBizDesktop?: AkaBizIntegrationInfo | null
}

export interface AkaBizCampaignListItem {
  id: number
  name: string | null
  shopId: number
  shopName: string | null
  campaignActionId: string | null
  schedule?: string | null
  status?: string | null
}

export interface AkaBizSmsShopListItem {
  id: number
  name: string | null
  shopType: string | null
}

export interface AkaBizDesktopPathValidationResult {
  installPath: string
  dbPath: string
}

// ============================================
// IPC Event Types
// ============================================

export const IPC_EVENTS = {
  // Theme
  THEME_CHANGE: 'theme:change',

  // Auth
  AUTH_LOGIN: 'auth:login',
  AUTH_LOGIN_REMEMBERED: 'auth:login-remembered',
  AUTH_CANCEL_PENDING_LOGIN: 'auth:cancel-pending-login',
  AUTH_ACCEPT_POLICY_AND_LOGIN: 'auth:accept-policy-and-login',
  AUTH_BOOTSTRAP: 'auth:bootstrap',
  AUTH_REVOKE_REMEMBERED_LOGIN: 'auth:revoke-remembered-login',
  AUTH_UPDATE_LOGIN_PREFERENCES: 'auth:update-login-preferences',
  AUTH_RECOVER_DEVICE_CREDENTIALS: 'auth:recover-device-credentials',
  AUTH_LOGOUT: 'auth:logout',
  AUTH_ME: 'auth:me',
  AUTH_RESET_DEVICE_LOCK: 'auth:reset-device-lock',
  AUTH_RESET_DEVICE_LOCK_BY_USERNAME: 'auth:reset-device-lock-by-username',
  AUTH_CHANGE_PASSWORD: 'auth:change-password',
  AUTH_UPDATE_USE_TEST_WORKFLOW: 'auth:update-use-test-workflow',
  AUTH_SESSION_EXPIRED: 'auth:session-expired',
  AUTH_USER_UPDATED: 'auth:user-updated',
  AUTH_ZALO_RUNTIME_RESTART_REQUIRED: 'auth:zalo-runtime-restart-required',
  // Màn Gia hạn (cổng CRM /gia-han) khi tổ chức hết hạn gói/dùng thử
  AUTH_RENEWAL_REQUIRED: 'auth:renewal-required',
  AUTH_RENEWAL_RECHECK: 'auth:renewal-recheck',
  AUTH_RENEWAL_CANCEL: 'auth:renewal-cancel',
  AUTH_RENEWAL_OPEN_EXTERNAL: 'auth:renewal-open-external',
  AUTH_RECOVER_ACCOUNT_OPEN_EXTERNAL: 'auth:recover-account-open-external',
  AUTH_RENEWAL_WEB_PREPARE: 'auth:renewal-web-prepare',
  AUTH_RENEWAL_WEB_RELOAD: 'auth:renewal-web-reload',
  AUTH_RENEWAL_WEB_STATE: 'auth:renewal-web-state',

  CHAT_WEB_PREPARE: 'chat-web:prepare',
  CHAT_WEB_RELOAD: 'chat-web:reload',
  CHAT_WEB_STATE: 'chat-web:state',
  CRM_WEB_PREPARE: 'crm-web:prepare',

  // Desktop renderer view of live operations owned by akaAgent Zalo Server
  ZALO_SERVER_OPERATION_STATE_GET: 'zalo-server:operation-state:get',
  ZALO_SERVER_OPERATION_STATE_UPDATED: 'zalo-server:operation-state:updated',

  // App
  APP_GET_STARTUP_SETTING: 'app:get-startup-setting',
  APP_SET_STARTUP_SETTING: 'app:set-startup-setting',
  APP_QUIT: 'app:quit',
  // Số đoạn chat Messenger chưa đọc (trang Tin nhắn Facebook) gửi kèm heartbeat cho Trợ lý aka; một chiều, không trả lời.
  FACEBOOK_MESSAGES_UNREAD_REPORT: 'facebook-messages:unread-report',
  APP_GET_VERSION: 'app:get-version',
  APP_READ_BLOCK_SCREENSHOT: 'app:read-block-screenshot',
  APP_READ_CAMPAIGN_PREVIEW_FILE: 'app:read-campaign-preview-file',

  // AI content tools
  AI_REWRITE_CONTENT: 'ai:rewrite-content',
  AI_WRITE_MULTI_OTHER_CONTENT: 'ai:write-multi-other-content',
  AI_GENERATE_CAMPAIGN_NAME: 'ai:generate-campaign-name',
  AI_CAMPAIGN_ASSISTANT_CONTEXT: 'ai:campaign-assistant-context',
  AI_CAMPAIGN_ASSISTANT_CHAT: 'ai:campaign-assistant-chat',

  // Campaign data import helpers
  CAMPAIGN_IMPORT_EXTRACT_IMAGE: 'campaign-import:extract-image',
  CAMPAIGN_IMPORT_LOAD_SHEET: 'campaign-import:load-sheet',

  // akaBiz external integrations
  AKABIZ_INTEGRATIONS_GET: 'akabiz:integrations:get',
  AKABIZ_INTEGRATION_LOOKUP: 'akabiz:integration:lookup',
  AKABIZ_INTEGRATION_SAVE: 'akabiz:integration:save',
  AKABIZ_EXTERNAL_CAMPAIGNS_LIST: 'akabiz:external-campaigns:list',
  AKABIZ_SMS_SHOPS_LIST: 'akabiz:sms-shops:list',
  AKABIZ_DESKTOP_INSTALL_PATH_SELECT: 'akabiz:desktop-install-path:select',
  AKABIZ_DESKTOP_INSTALL_PATH_VALIDATE: 'akabiz:desktop-install-path:validate',

  // Database Auto Accounts
  DB_LIST_ACCOUNTS: 'db:list-accounts',
  DB_CREATE_ACCOUNT: 'db:create-account',
  DB_UPDATE_ACCOUNT: 'db:update-account',
  DB_DELETE_ACCOUNT: 'db:delete-account',
  DB_LIST_ACCOUNT_ACTIONS: 'db:list-account-actions',
  DB_LIST_ACCOUNT_GROUPS: 'db:list-account-groups',
  DB_CREATE_ACCOUNT_GROUP: 'db:create-account-group',
  DB_UPDATE_ACCOUNT_GROUP: 'db:update-account-group',
  DB_DELETE_ACCOUNT_GROUP: 'db:delete-account-group',
  DB_LIST_PROXIES: 'db:list-proxies',
  DB_CREATE_PROXY: 'db:create-proxy',
  DB_UPDATE_PROXY: 'db:update-proxy',
  DB_DELETE_PROXY: 'db:delete-proxy',
  PROXY_TEST: 'proxy:test',
  ACCOUNT_PREPARE_BROWSER_SESSION: 'account:prepare-browser-session',
  /** Read-only: true when main has applied the account's proxy to its browser partition. */
  ACCOUNT_BROWSER_SESSION_READY: 'account:browser-session-ready',

  // Database Campaign Actions
  DB_LIST_CAMPAIGN_ACTIONS: 'db:list-campaign-actions',
  DB_GET_ALL_CAMPAIGN_ACTIONS: 'db:get-all-campaign-actions',
  DB_CREATE_CAMPAIGN_ACTION: 'db:create-campaign-action',
  DB_UPDATE_CAMPAIGN_ACTION: 'db:update-campaign-action',
  DB_DELETE_CAMPAIGN_ACTION: 'db:delete-campaign-action',

  // Database Campaigns
  DB_LIST_CAMPAIGN_SUMMARIES: 'db:list-campaign-summaries',
  DB_GET_CAMPAIGN_CONFIG: 'db:get-campaign-config',
  DB_GET_CAMPAIGN_LOG: 'db:get-campaign-log',
  DB_CREATE_CAMPAIGN: 'db:create-campaign',
  DB_UPDATE_CAMPAIGN: 'db:update-campaign',
  DB_DELETE_CAMPAIGN: 'db:delete-campaign',
  DB_CLONE_CAMPAIGN: 'db:clone-campaign',

  // Database Campaign Inputs (pool nguyên liệu thô — e.g. group list)
  DB_LIST_CAMPAIGN_INPUTS: 'db:list-campaign-inputs',
  DB_CREATE_CAMPAIGN_INPUT: 'db:create-campaign-input',
  DB_UPDATE_CAMPAIGN_INPUT: 'db:update-campaign-input',
  DB_DELETE_CAMPAIGN_INPUT: 'db:delete-campaign-input',

  // Database Campaign Input Data (việc-cần-làm thực thi)
  DB_LIST_CAMPAIGN_INPUT_DATA: 'db:list-campaign-input-data',
  OLD_PHONE_CUSTOMERS: 'db:old-phone-customers',
  CAMPAIGN_HISTORY_READ: 'campaign-history:read',
  DB_LIST_CAMPAIGN_INPUT_DATA_PAGE: 'db:list-campaign-input-data-page',
  DB_GET_CAMPAIGN_INPUT_DATA_LIMIT: 'db:get-campaign-input-data-limit',
  DB_CREATE_CAMPAIGN_INPUT_DATA: 'db:create-campaign-input-data',
  DB_CREATE_CAMPAIGN_INPUT_DATA_BATCH: 'db:create-campaign-input-data-batch',
  DB_CAMPAIGN_INPUT_DATA_WRITE_PROGRESS: 'db:campaign-input-data-write-progress',
  DB_UPDATE_CAMPAIGN_INPUT_DATA: 'db:update-campaign-input-data',
  DB_BULK_UPDATE_CAMPAIGN_INPUT_DATA_STATUS: 'db:bulk-update-campaign-input-data-status',
  DB_ADD_CAMPAIGN_INPUT_DATA_TO_CAMPAIGNS: 'db:add-campaign-input-data-to-campaigns',
  DB_ADD_CAMPAIGN_INPUT_DATA_ROWS: 'db:add-campaign-input-data-rows',
  DB_DELETE_CAMPAIGN_INPUT_DATA: 'db:delete-campaign-input-data',
  DB_DELETE_CAMPAIGN_INPUT_DATA_BATCH: 'db:delete-campaign-input-data-batch',
  DB_LIST_CAMPAIGN_RELATION_SUMMARIES: 'db:list-campaign-relation-summaries',

  // Database Campaign Details (per-milestone log)
  DB_LIST_CAMPAIGN_DETAILS_BY_INPUT_DATA: 'db:list-campaign-details',
  DB_LIST_CAMPAIGN_DETAILS_BY_CAMPAIGN: 'db:list-campaign-details-by-campaign',
  DB_LIST_CAMPAIGN_DETAILS_PAGE: 'db:list-campaign-details-page',
  DB_LIST_EMAIL_CAMPAIGN_LINK_TRACKINGS: 'db:list-email-campaign-link-trackings',
  DB_CREATE_CAMPAIGN_DETAIL: 'db:create-campaign-detail',
  DB_DELETE_CAMPAIGN_DETAIL: 'db:delete-campaign-detail',
  DB_LIST_CAMPAIGN_RUN_EVENTS_BY_CAMPAIGN: 'db:list-campaign-run-events-by-campaign',

  // Database Content Templates
  DB_LIST_CONTENT_TEMPLATES: 'db:list-content-templates',
  DB_CREATE_CONTENT_TEMPLATE: 'db:create-content-template',
  DB_UPDATE_CONTENT_TEMPLATE: 'db:update-content-template',
  DB_DELETE_CONTENT_TEMPLATE: 'db:delete-content-template',
  DB_LIST_CONTENT_TEMPLATE_GROUPS: 'db:list-content-template-groups',
  DB_CREATE_CONTENT_TEMPLATE_GROUP: 'db:create-content-template-group',
  DB_UPDATE_CONTENT_TEMPLATE_GROUP: 'db:update-content-template-group',
  DB_DELETE_CONTENT_TEMPLATE_GROUP: 'db:delete-content-template-group',
  DB_LIST_CONTENT_TEMPLATE_CONTENT_TYPES: 'db:list-content-template-content-types',

  // Media Library
  MEDIA_STORAGE_SETTINGS_GET: 'media:storage-settings:get',
  MEDIA_STORAGE_SETTINGS_SAVE: 'media:storage-settings:save',
  MEDIA_STORAGE_SETTINGS_TEST: 'media:storage-settings:test',
  MEDIA_FILES_LIST: 'media:files:list',
  MEDIA_FILES_UPLOAD: 'media:files:upload',
  MEDIA_FILES_DOWNLOAD: 'media:files:download',
  MEDIA_CLIPBOARD_IMAGES_UPLOAD: 'media:clipboard-images:upload',
  MEDIA_FILES_DELETE: 'media:files:delete',
  MEDIA_FILES_DELETE_MANY: 'media:files:delete-many',
  MEDIA_GROUPS_LIST: 'media:groups:list',
  MEDIA_GROUPS_CREATE: 'media:groups:create',
  MEDIA_GROUPS_UPDATE: 'media:groups:update',
  MEDIA_GROUPS_DELETE: 'media:groups:delete',
  MEDIA_GROUP_FILE_IDS_LIST: 'media:group-file-ids:list',
  MEDIA_GROUP_FILES_ADD: 'media:group-files:add',
  MEDIA_GROUP_FILES_REMOVE: 'media:group-files:remove',

  // Customer Feedback
  CUSTOMER_FEEDBACK_SUBMIT: 'customer-feedback:submit',

  // Email Notifications
  EMAIL_NOTIFICATION_SETTINGS_GET: 'email-notification-settings:get',
  EMAIL_NOTIFICATION_SETTINGS_SAVE: 'email-notification-settings:save',

  // Notification center (V457)
  NOTIFICATION_CENTER_SETTINGS_GET: 'notification-center:settings:get',
  NOTIFICATION_CENTER_SETTINGS_SAVE: 'notification-center:settings:save',
  NOTIFICATION_CENTER_TEST: 'notification-center:test',
  NOTIFICATION_CENTER_RESEND_VERIFICATION: 'notification-center:resend-verification',
  NOTIFICATION_CENTER_LIST: 'notification-center:list',
  NOTIFICATION_CENTER_DETAIL: 'notification-center:detail',
  NOTIFICATION_CENTER_MARK_READ: 'notification-center:mark-read',
  NOTIFICATION_CENTER_UNREAD_COUNT: 'notification-center:unread-count',
  NOTIFICATION_CENTER_DEVICE_SET_ENABLED: 'notification-center:device:set-enabled',
  NOTIFICATION_CENTER_DEVICE_UNREGISTER: 'notification-center:device:unregister',
  /** V728: khách bấm thông báo nổi / nút trong chi tiết thông báo (ghi tương tác, không chờ). */
  NOTIFICATION_CENTER_EVENT: 'notification-center:event',

  // App Notifications
  APP_NOTIFICATION_GET_ACTIVE: 'app-notification:get-active',
  LOGIN_SCREEN_GET_CONTENT: 'login-screen:get-content',

  // Reports
  REPORT_ACCOUNT_ACTION_STATUS_SUMMARY: 'report:account-action-status-summary',
  REPORT_ACCOUNT_ACTION_STATUS_DETAILS: 'report:account-action-status-details',
  REPORT_ACCOUNT_ACTION_SUMMARY: 'report:account-action-summary',
  REPORT_ACCOUNT_ACTION_DETAILS: 'report:account-action-details',

  // Campaign result automations
  AUTOMATION_LIST: 'automation:list',
  AUTOMATION_GET: 'automation:get',
  AUTOMATION_OPTIONS: 'automation:options',
  AUTOMATION_CREATE: 'automation:create',
  AUTOMATION_UPDATE: 'automation:update',
  AUTOMATION_SET_ACTIVE: 'automation:set-active',
  AUTOMATION_DELETE: 'automation:delete',
  AUTOMATION_DETAILS_LIST: 'automation:details-list',
  AUTOMATION_CAMPAIGN_DETAILS_LIST: 'automation:campaign-details-list',
  AUTOMATION_UPDATED: 'automation:updated',

  // Webview registration (embedded browser tabs)
  WEBVIEW_REGISTER: 'webview:register',
  WEBVIEW_UNREGISTER: 'webview:unregister',
  WEBVIEW_STATUS: 'webview:status',

  // Campaign Log (real-time)
  CAMPAIGN_LOG: 'campaign:log',
  CAMPAIGN_LOG_UPDATED: 'campaign:log-updated',

  // Campaign Status (real-time: main → renderer whenever a campaign row changes)
  CAMPAIGN_STATUS_UPDATED: 'campaign:status-updated',

  // Campaign browser selection/preview (main → renderer when an automation run starts)
  CAMPAIGN_BROWSER_SELECT: 'campaign:browser-select',
  CAMPAIGN_BROWSER_PREVIEW: 'campaign:browser-preview',

  // Account Actions
  ACCOUNT_CHECK_FB_LOGIN: 'account:check-fb-login',
  ACCOUNT_CHECK_ZALO_WEB_LOGIN: 'account:check-zalo-web-login',
  ACCOUNT_CHECK_WEBSITE_LOGIN: 'account:check-website-login',
  ACCOUNT_LOGOUT_ZALO_WEB: 'account:logout-zalo-web',
  ACCOUNT_RELOAD_PAGE: 'account:reload-page',
  ACCOUNT_STATUS_UPDATED: 'account:status-updated',
  ACCOUNT_ACTION_OVERVIEW: 'account:action-overview',
  ACCOUNT_CAMPAIGN_ACTION_USAGE: 'account:campaign-action-usage',
  ACCOUNT_CAMPAIGN_ACTION_SNAPSHOT: 'account:campaign-action-snapshot',
  ACCOUNT_ACTION_ENABLE_NOW: 'account:action-enable-now',
  ACCOUNT_SMS_RESET_MOBILE_DEVICE: 'account:sms-reset-mobile-device',
  ZALO_LOGIN_QR_START: 'zalo:login-qr-start',
  ZALO_LOGIN_QR_CANCEL: 'zalo:login-qr-cancel',
  ZALO_LOGIN_QR_EVENT: 'zalo:login-qr-event',
  ZALO_CHECK_SESSION: 'zalo:check-session',
  ZALO_LOGOUT: 'zalo:logout',
  ZALO_LIST_LABELS: 'zalo:list-labels',
  ZALO_SYNC_LABELS: 'zalo:sync-labels',
  EMAIL_GET_CONFIG: 'email:get-config',
  EMAIL_SAVE_CONFIG: 'email:save-config',
  EMAIL_VERIFY: 'email:verify',
  EMAIL_LOGOUT: 'email:logout',

  // Contacts (Load data)
  CONTACTS_LOAD_FRIENDS: 'contacts:load-friends',
  CONTACTS_LOAD_GROUPS: 'contacts:load-groups',
  CONTACTS_LOAD_PAGES: 'contacts:load-pages',
  CONTACTS_LOAD_POST_COMMENTERS: 'contacts:load-post-commenters',
  CONTACTS_LOAD_POST_LIKES: 'contacts:load-post-likes',
  CONTACTS_LOAD_PROFILE_FRIENDS: 'contacts:load-profile-friends',
  CONTACTS_LOAD_GROUP_MEMBERS: 'contacts:load-group-members',
  CONTACTS_LOAD_PAGE_INBOX_CUSTOMERS: 'contacts:load-page-inbox-customers',
  CONTACTS_GET_PAGE_INBOX_SCAN_INFO: 'contacts:get-page-inbox-scan-info',
  CONTACTS_LOAD_ZALO_GROUP_MEMBERS: 'contacts:load-zalo-group-members',
  CONTACTS_LIST_PAGE_INBOX: 'contacts:list-page-inbox',
  DATA_COLUMN_FILTER_READ: 'data-column-filter:read',
  DATA_COLUMN_FILTER_EXPORT: 'data-column-filter:export',
  DATA_COLUMN_FILTER_CANCEL: 'data-column-filter:cancel',
  CONTACTS_LIST_PAGED: 'contacts:list-paged',
  CONTACTS_LIST_ZALO_GROUP_MEMBERS: 'contacts:list-zalo-group-members',
  CONTACTS_LIST_ZALO_REMARKETING_CUSTOMERS: 'contacts:list-zalo-remarketing-customers',
  CONTACTS_EXPORT_PAGE_INBOX: 'contacts:export-page-inbox',
  CONTACTS_EXPORT_PAGED: 'contacts:export-paged',
  CONTACTS_EXPORT_ZALO_GROUP_MEMBERS: 'contacts:export-zalo-group-members',
  CONTACTS_EXPORT_ZALO_REMARKETING_CUSTOMERS: 'contacts:export-zalo-remarketing-customers',
  CONTACTS_CANCEL_LOAD: 'contacts:cancel-load',
  CONTACTS_LIST: 'contacts:list',
  CONTACT_DATASETS_LIST: 'contacts:datasets:list',
  CONTACT_DATASETS_SAVE_UPLOAD: 'contacts:datasets:save-upload',
  CONTACTS_DELETE: 'contacts:delete',
  CONTACT_GROUPS_LIST: 'contacts:groups:list',
  CONTACT_GROUPS_CREATE: 'contacts:groups:create',
  CONTACT_GROUPS_UPDATE: 'contacts:groups:update',
  CONTACT_GROUPS_DELETE: 'contacts:groups:delete',
  CONTACT_GROUPS_LIST_CONTACTS: 'contacts:groups:list-contacts',
  CONTACT_GROUPS_ADD_CONTACTS: 'contacts:groups:add-contacts',
  CONTACT_GROUPS_REMOVE_CONTACTS: 'contacts:groups:remove-contacts',
  DATA_GROUPS_LIST: 'data-groups:list',
  DATA_GROUPS_CREATE: 'data-groups:create',
  DATA_GROUPS_UPDATE: 'data-groups:update',
  DATA_GROUPS_ACCOUNT_OPTIONS: 'data-groups:account-options',
  DATA_GROUPS_DELETE: 'data-groups:delete',
  DATA_GROUPS_DUPLICATE: 'data-groups:duplicate',
  DATA_GROUPS_LIST_MEMBERS: 'data-groups:list-members',
  DATA_GROUPS_LIST_MEMBER_IDS: 'data-groups:list-member-ids',
  DATA_GROUPS_LIST_DATASETS: 'data-groups:list-datasets',
  DATA_GROUPS_GET_LATEST_INGEST_STATS: 'data-groups:get-latest-ingest-stats',
  DATA_GROUPS_GET_PANEL: 'data-groups:get-panel',
  DATA_GROUPS_UPDATE_NOTE: 'data-groups:update-note',
  DATA_GROUPS_GET_DYNAMIC_FILTER: 'data-groups:get-dynamic-filter',
  DATA_GROUPS_SAVE_DYNAMIC_FILTER: 'data-groups:save-dynamic-filter',
  DATA_GROUPS_INGEST: 'data-groups:ingest',
  DATA_GROUPS_REMOVE_MEMBERS: 'data-groups:remove-members',
  DATA_GROUPS_MOVE_MEMBERS: 'data-groups:move-members',
  DATA_GROUPS_EXPORT_MEMBERS: 'data-groups:export-members',
  DATA_TYPE_CATEGORIES_LIST: 'data-types:list',
  CAMPAIGN_DATA_GROUP_TARGETS_PREVIEW: 'campaign:data-group-targets:preview',
  CAMPAIGN_DATA_GROUP_SOURCE_BIND: 'campaign:data-group-source:bind',
  CAMPAIGN_DATA_GROUP_SOURCE_PREFLIGHT_CHANGE: 'campaign:data-group-source:preflight-change',
  CAMPAIGN_DATA_GROUP_SOURCE_GET: 'campaign:data-group-source:get',
  CAMPAIGN_DATA_GROUP_SOURCE_STOP: 'campaign:data-group-source:stop',
  CAMPAIGN_DATA_GROUP_SOURCE_REACTIVATE: 'campaign:data-group-source:reactivate',
  CAMPAIGN_DATA_GROUP_SOURCE_SET_SYNC: 'campaign:data-group-source:set-sync',
  CAMPAIGN_DATA_GROUP_SNAPSHOT_ADD: 'campaign:data-group-snapshot:add',
  CAMPAIGN_CREATION_BUNDLE_CREATE: 'campaign:creation-bundle:create',
  AKABIZ_CONTACT_TAGS_LIST: 'contacts:akabiz-tags:list',
  AKABIZ_CONTACT_TAGS_CREATE: 'contacts:akabiz-tags:create',
  AKABIZ_CONTACT_TAGS_UPDATE: 'contacts:akabiz-tags:update',
  AKABIZ_CONTACT_TAGS_DELETE: 'contacts:akabiz-tags:delete',
  ZALO_FRIEND_BLOCKLISTS_LIST: 'contacts:zalo-friend-blocklists:list',
  ZALO_FRIEND_BLOCKLISTS_CREATE: 'contacts:zalo-friend-blocklists:create',
  ZALO_FRIEND_BLOCKLISTS_UPDATE: 'contacts:zalo-friend-blocklists:update',
  ZALO_FRIEND_BLOCKLISTS_DELETE: 'contacts:zalo-friend-blocklists:delete',
  ZALO_FRIEND_BLOCKLISTS_LIST_FRIENDS: 'contacts:zalo-friend-blocklists:list-friends',
  ZALO_FRIEND_BLOCKLISTS_LIST_PAGE: 'contacts:zalo-friend-blocklists:list-page',
  ZALO_FRIEND_BLOCKLISTS_ADD_FRIENDS: 'contacts:zalo-friend-blocklists:add-friends',
  ZALO_FRIEND_BLOCKLISTS_REMOVE_FRIENDS: 'contacts:zalo-friend-blocklists:remove-friends',
  CONTACTS_PROGRESS: 'contacts:progress',
  CONTACTS_COMPLETED: 'contacts:completed',

  // Auto-update
  UPDATE_CHECK: 'update:check',
  UPDATE_DOWNLOAD_INSTALL: 'update:download-install',
  UPDATE_PROGRESS: 'update:progress',
} as const

// ============================================
// Supabase Config
// ============================================

export interface SupabaseConfig {
  url: string
  anonKey: string
}
