import { searchZaloPhone, phoneSearchLimitScope } from './zaloPhoneSearch'
import { CampaignMediaExecution, type CampaignMediaRunOptions } from './campaignMediaExecution'
import { cleanupCampaignMediaTempFiles, zaloSendablePath } from './campaignMediaSource'
import { receiveCampaignEngagement, campaignEngagementEnabled } from './zaloCampaignEngagement'
import { receiveZaloMessageStatus, zaloMessageStatusSyncEnabled } from './zaloMessageStatusSync'
import { CampaignLabelContext } from '../../shared/campaignSendExclusion'
import { findZaloExcludedLabels, type ZaloLabelSkipResult } from '../../shared/zaloAuxiliaryActions'
import { recordAccountWarning } from './accountLogService'
import { promises as fs } from 'node:fs'
import { extname as pathExtname } from 'node:path'
import type { WebContents } from 'electron'
import { Zalo, LoginQRCallbackEventType, ThreadType, ZaloApiError, FriendRecommendationsType } from 'zca-js'
import type { API, AttachmentSource, Credentials, GroupEvent, ImageMetadataGetterResponse, LabelData, LoginQRCallbackEvent, Message, MessageContent, Options as ZaloOptions, ProfileInfo, Reaction, SendMessageResponse, UserBasic } from 'zca-js'
import { AutoAccount, AutoProxy, ZaloLabelOption, ZaloLoginQrEvent, ZaloLoginQrStartResult, ZaloSessionCheckResult, ZaloSessionCredentials } from '../../shared/types'
import { SupabaseService } from './supabase'
import type { ZaloAccountRuntimeTarget } from '../data/repositories/accountRepository'
import type { ZaloOutgoingText } from './zaloFormattedContent'
import { buildZaloForwardMessageInfo } from '../../shared/zaloForwardMessage'
import { ZaloWebRuntimeService } from './zaloWebRuntimeService'
import { MISSING_ACCOUNT_PROXY_MESSAGE } from '../../shared/proxyRuntime'
import { observeProxyConnectRejections, zaloQrProxyRejectedMessage } from './zaloProxyConnectObserver'
import { markZaloPreCallError, zaloPreCall } from './zaloPreCallError'
import { zaloGroupLinkCall } from './zaloGroupLinkError'
import { startZaloListenerGuarded, stopZaloListenerGuarded } from './zaloListenerStopGuard'
import { mapZaloGroupMemberProfile } from './zaloGroupMemberMapping'

export type { ZaloOutgoingText, ZaloStyledText } from './zaloFormattedContent'

export type ZaloMessageSendResult = SendMessageResponse

const DEFAULT_ZALO_USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:133.0) Gecko/20100101 Firefox/133.0'
const DEFAULT_LANGUAGE = 'vi'

interface ActiveQrLogin {
  accountId: number
  qrOperationId?: string
  claimToken?: string
  cancelReceipt?: Promise<void>
  abort?: () => unknown
  cancelRequested: boolean
  expired?: boolean
  completion?: Promise<void>
}

export type ZaloQrCandidateValidator = (
  account: AutoAccount,
  candidateZaloId: string
) => Promise<void>

class ZaloQrCandidateValidationError extends Error {
  public constructor(message: string) {
    super(message)
    this.name = 'ZaloQrCandidateValidationError'
  }
}

interface CachedZaloApi {
  accountId: number
  api: API
  proxyId?: number | null
  sessionUpdatedAt?: string | null
  lastVerifiedAt?: string | null
  lastError?: string | null
}

interface VerifiedZaloSession {
  api: API
  accountInfo: Awaited<ReturnType<API['fetchAccountInfo']>>
}

type ZaloListenerStatus = 'idle' | 'starting' | 'running' | 'disconnected' | 'closed' | 'error' | 'stopped'

interface ZaloListenerState {
  accountId: number
  api: API
  status: ZaloListenerStatus
  ready: boolean
  handlersAttached: boolean
  startPromise?: Promise<void>
  readyAt?: number
  lastEventAt?: number
  lastError?: string | null
  accountLogWarning?: string
}

export interface ZaloListenerStatusEvent {
  accountId: number
  status: ZaloListenerStatus
  ready: boolean
  code?: number
  reason?: string
  error?: string | null
}

export interface ZaloRealtimeListenerHandlers {
  typing?: (payload: unknown) => unknown
  groupEvent?: (event: GroupEvent) => unknown
  message?: (message: Message) => unknown
  oldMessages?: (messages: unknown, type: unknown) => unknown
  reaction?: (reaction: Reaction) => unknown
  oldReactions?: (reactions: unknown, isGroup: unknown) => unknown
  undo?: (payload: unknown) => unknown
  friendEvent?: (payload: unknown) => unknown
  seenMessages?: (payload: unknown) => unknown
  deliveredMessages?: (payload: unknown) => unknown
  uploadAttachment?: (payload: unknown) => unknown
  status?: (event: ZaloListenerStatusEvent) => unknown
}

type ZaloProfile = {
  userId?: unknown
  uid?: unknown
  globalId?: unknown
  username?: unknown
  displayName?: unknown
  zaloName?: unknown
  zalo_name?: unknown
  display_name?: unknown
  gender?: unknown
  avatar?: unknown
  phoneNumber?: unknown
}

type ImageDimensions = {
  width: number
  height: number
}

export interface ZaloForwardMessageTargetResult {
  engagementMapped?: boolean
  threadId: string
  ok: boolean
  raw?: Record<string, unknown>
  errorCode?: string
  errorMessage?: string
}

export interface ZaloForwardMessageResult {
  response: unknown
  results: ZaloForwardMessageTargetResult[]
  successCount: number
  failCount: number
}

interface ZaloForwardMessageRequestTarget {
  threadId: string
  clientId: number
}

interface ZaloRawForwardMessagePayload {
  targets: ZaloForwardMessageRequestTarget[]
  type: ThreadType
  message: ZaloOutgoingText
}

type ZaloRawForwardMessageApi = API & {
  akaForwardMessageBatch?: (payload: ZaloRawForwardMessagePayload) => Promise<unknown>
}

export type ZaloPhoneSearchReqSrc = 32 | 40
type ZaloPhoneSearchLimitScope = 'hour' | 'day'

export interface ZaloPhoneSearchAttempt {
  reqSrc: ZaloPhoneSearchReqSrc
  outcome: 'success' | 'error'
  errorCode?: string
  errorMessage?: string
}

export interface ZaloPhoneSearchResult {
  user: ZaloFoundUser | null
  attempts: ZaloPhoneSearchAttempt[]
}

interface ZaloPhoneSearchRequest {
  phone: string
  reqSrc: ZaloPhoneSearchReqSrc
  signal?: AbortSignal
}

type ZaloPhoneSearchApi = API & {
  akaFindUserByPhoneReqSrc?: (payload: ZaloPhoneSearchRequest) => Promise<UserBasic>
}

async function getZaloImageMetadata(filePath: string): Promise<ImageMetadataGetterResponse> {
  const data = await fs.readFile(filePath)
  const dimensions = getImageDimensions(data)
  if (!dimensions) return null
  return {
    width: dimensions.width,
    height: dimensions.height,
    size: data.length
  }
}

function getImageDimensions(data: Buffer): ImageDimensions | null {
  return getPngDimensions(data)
    || getJpegDimensions(data)
    || getGifDimensions(data)
    || getWebpDimensions(data)
}

function getPngDimensions(data: Buffer): ImageDimensions | null {
  if (data.length < 24) return null
  if (
    data[0] !== 0x89
    || data[1] !== 0x50
    || data[2] !== 0x4e
    || data[3] !== 0x47
    || data[4] !== 0x0d
    || data[5] !== 0x0a
    || data[6] !== 0x1a
    || data[7] !== 0x0a
  ) {
    return null
  }
  return normalizeImageDimensions(data.readUInt32BE(16), data.readUInt32BE(20))
}

function getGifDimensions(data: Buffer): ImageDimensions | null {
  if (data.length < 10) return null
  const signature = data.subarray(0, 6).toString('ascii')
  if (signature !== 'GIF87a' && signature !== 'GIF89a') return null
  return normalizeImageDimensions(data.readUInt16LE(6), data.readUInt16LE(8))
}

function getJpegDimensions(data: Buffer): ImageDimensions | null {
  if (data.length < 4 || data[0] !== 0xff || data[1] !== 0xd8) return null

  let offset = 2
  while (offset < data.length) {
    if (data[offset] !== 0xff) {
      offset += 1
      continue
    }

    while (offset < data.length && data[offset] === 0xff) offset += 1
    const marker = data[offset]
    offset += 1

    if (marker === 0xd9 || marker === 0xda) break
    if (offset + 2 > data.length) break

    const segmentLength = data.readUInt16BE(offset)
    if (segmentLength < 2 || offset + segmentLength > data.length) break

    if (isJpegStartOfFrameMarker(marker)) {
      const segmentStart = offset + 2
      if (segmentStart + 5 > data.length) break
      return normalizeImageDimensions(
        data.readUInt16BE(segmentStart + 3),
        data.readUInt16BE(segmentStart + 1)
      )
    }

    offset += segmentLength
  }

  return null
}

function isJpegStartOfFrameMarker(marker: number): boolean {
  return marker >= 0xc0
    && marker <= 0xcf
    && marker !== 0xc4
    && marker !== 0xc8
    && marker !== 0xcc
}

function getWebpDimensions(data: Buffer): ImageDimensions | null {
  if (data.length < 30) return null
  if (data.subarray(0, 4).toString('ascii') !== 'RIFF') return null
  if (data.subarray(8, 12).toString('ascii') !== 'WEBP') return null

  const chunkType = data.subarray(12, 16).toString('ascii')
  if (chunkType === 'VP8X') {
    return normalizeImageDimensions(readUInt24LE(data, 24) + 1, readUInt24LE(data, 27) + 1)
  }

  if (chunkType === 'VP8 ' && data[23] === 0x9d && data[24] === 0x01 && data[25] === 0x2a) {
    return normalizeImageDimensions(data.readUInt16LE(26) & 0x3fff, data.readUInt16LE(28) & 0x3fff)
  }

  if (chunkType === 'VP8L' && data.length >= 25 && data[20] === 0x2f) {
    const b0 = data[21]
    const b1 = data[22]
    const b2 = data[23]
    const b3 = data[24]
    return normalizeImageDimensions(
      1 + (((b1 & 0x3f) << 8) | b0),
      1 + (((b3 & 0x0f) << 10) | (b2 << 2) | ((b1 & 0xc0) >> 6))
    )
  }

  return null
}

function readUInt24LE(data: Buffer, offset: number): number {
  return data[offset] | (data[offset + 1] << 8) | (data[offset + 2] << 16)
}

function normalizeImageDimensions(width: number, height: number): ImageDimensions | null {
  if (!Number.isFinite(width) || !Number.isFinite(height)) return null
  if (width <= 0 || height <= 0) return null
  return { width, height }
}

export interface ZaloFoundUser {
  uid: string
  phone?: string
  globalId?: string
  displayName?: string
  originalName?: string
  gender?: number | string | null
  avatar?: string
  raw: Record<string, unknown>
}

export interface ZaloFriendRecommendationProfile {
  uid: string
  name: string
  displayName?: string
  zaloName?: string
  phone?: string
  avatar?: string
  gender?: number | null
  dob?: number | null
  raw: Record<string, unknown>
}

export interface ZaloFriendRecommendationSnapshot {
  profiles: ZaloFriendRecommendationProfile[]
  totalItems: number
  recommendedItems: number
  missingUidItems: number
  hasRecommendationList: boolean
}

export interface ZaloSentFriendRequestProfile {
  uid: string
  name: string
  displayName?: string
  zaloName?: string
  avatar?: string
  globalId?: string
  requestMessage?: string
  requestSource?: number | null
  sentAt?: number | null
  raw: Record<string, unknown>
}

export interface ZaloSentFriendRequestSnapshot {
  profiles: ZaloSentFriendRequestProfile[]
  totalItems: number
  missingUidItems: number
}

export interface ZaloFriendRequestStatus {
  isFriend: boolean
  isRequested: boolean
  isRequesting: boolean
  addFriendPrivacy?: number
  raw: Record<string, unknown>
}

export interface ZaloGroupInfoBatch {
  gridInfoMap: Record<string, Record<string, unknown>>
  removedsGroup: string[]
  unchangedsGroup: string[]
}

export type ZaloGroupMemberRole = 'owner' | 'admin' | 'member'

export interface ZaloGroupMemberInfo {
  zaloGroupId: string
  zaloUid: string
  displayName?: string | null
  zaloName?: string | null
  avatar?: string | null
  accountStatus?: number | null
  type?: number | null
  lastUpdateTime?: number | null
  globalId?: string | null
  role: ZaloGroupMemberRole
  roleRank: 1 | 2 | 3
  isCreator: boolean
  isAdmin: boolean
  rawPayload: Record<string, unknown>
}

export interface ZaloGroupMembersResult {
  group: Record<string, unknown>
  members: ZaloGroupMemberInfo[]
  /**
   * True only when the joined-group scan finished every API step: getmg returned
   * the member IDs and all member-profile batches completed successfully.
   */
  memberSnapshotComplete?: boolean
  usedProxy?: boolean
  joinOutcome?: ZaloJoinGroupLinkOutcome
}

export type ZaloJoinGroupLinkOutcome = 'joined' | 'already_joined' | 'pending_approval' | 'unknown'

export interface ZaloJoinGroupLinkResult {
  link: string
  group: Record<string, unknown>
  groupId: string
  groupName?: string
  outcome: ZaloJoinGroupLinkOutcome
  response?: unknown
  zaloCode?: string
  zaloMessage?: string
}

export type ZaloAddGroupMemberMode = 'direct_add' | 'invite_user_to_groups' | 'share_group_link'

export interface ZaloAddGroupMemberResult {
  groupId: string
  groupName?: string
  groupType?: number | null
  memberId: string
  mode: ZaloAddGroupMemberMode
  outcome: 'added' | 'invited' | 'link_sent' | 'already_member'
  message: string
  groupLink?: string
  response?: unknown
}

const ZALO_GROUP_MEMBER_PROFILE_BATCH_SIZE = 300
const ZALO_GROUP_LINK_MAX_MEMBER_PAGES = 500
const ZALO_GROUP_LINK_GINFO_PROXY_SETTING_KEY = 'zalo.group_link.ginfo_proxy_url'
const ZALO_LISTENER_READY_TIMEOUT_MS = 20_000
const ZALO_LISTENER_REFRESH_AFTER_MS = 30 * 60 * 1000
const ZALO_MESSAGE_SEND_TIMEOUT_MS = 90_000
const ZALO_FILE_MESSAGE_SEND_TIMEOUT_MS = 180_000
const ZALO_ATTACHMENT_EXTENSIONS_WITHOUT_UPLOAD_CALLBACK = new Set(['jpg', 'jpeg', 'png', 'webp', 'gif'])
// Ảnh zca-js tải bằng photo_original (không chờ file_done); đuôi đã viết thường.
const ZALO_PHOTO_EXTENSIONS_WITHOUT_UPLOAD_CALLBACK = new Set(['jpg', 'jpeg', 'png', 'webp'])
const ZALO_PHONE_SEARCH_ACTION_CODE = 'zalo_find_phone_user'

export class ZaloRuntimeService {
  private activeQrLogins = new Map<number, ActiveQrLogin>()
  private apiCache = new Map<number, CachedZaloApi>()
  private campaignMediaExecutions = new WeakMap<API, CampaignMediaExecution>()
  private apiLoginInflight = new Map<number, Promise<API>>()
  private verifyInflight = new Map<number, Promise<VerifiedZaloSession>>()
  private listenerStates = new Map<number, ZaloListenerState>()
  private engagementListenerAttempts = new WeakMap<API, { pending: boolean; retryAt: number }>()
  private realtimeListenerSubscribers = new Map<number, Set<ZaloRealtimeListenerHandlers>>()
  private loginQrSubscribers = new Set<(event: ZaloLoginQrEvent) => unknown>()
  private accountCacheVersions = new Map<number, number>()
  private activeWarmSessionOperations = new Set<Promise<void>>()
  private warmSessionClaimsAbandoned = false
  private cacheVersion = 0
  private campaignLabelSessions = new WeakMap<CampaignLabelContext, { accountId: number; checkActive: (api?: API) => void }>()
  private readonly webRuntime: ZaloWebRuntimeService

  constructor(
    private readonly supabase: SupabaseService,
    private readonly getProxyById: (id: number) => Promise<AutoProxy | null>,
    private readonly emitLoginQrEvent: (event: ZaloLoginQrEvent) => void,
    private readonly emitAccountStatusUpdated?: (accountId: number) => void,
    private readonly validateQrCandidate?: ZaloQrCandidateValidator
  ) {
    this.webRuntime = new ZaloWebRuntimeService(
      getZaloImageMetadata,
      undefined,
      async (accountId, api, accountInfo) => {
        await this.persistVerifiedWebSession(accountId, api, accountInfo)
        try { this.emitAccountStatusUpdated?.(accountId) } catch {}
      }
    )
  }

  async attachWebSession(accountId: number, webContents: WebContents): Promise<void> {
    // Trang Trình duyệt đăng ký lại mọi tab mỗi lần vẽ lại (mỗi dòng tiến trình một lần), nên chỉ kiểm tài khoản ở lần gắn;
    // tab đã gắn thì lượt đăng ký lại chỉ bật lại CDP khi nó bị ngắt, không đọc DB.
    // Tab đang ở trang trống thì vẫn kiểm: đăng ký xong là trang mở lại Zalo ngay, trả lời sớm sẽ cắt ngang lượt xoá phiên
    // của đăng xuất / đổi loại (clearPersistentSession đang tải about:blank) và để lại cookie đăng nhập.
    const url = webContents.getURL()
    if (!url || url === 'about:blank' || !this.webRuntime.isAttachedTo(accountId, webContents)) {
      const account = await this.supabase.getAccountForZaloRuntime(accountId)
      if (!account || account.flatformType !== 'zalo') {
        throw new Error('Không tìm thấy tài khoản Zalo')
      }
      if (!account.isZaloShowWeb) throw new Error('Tài khoản Zalo này không dùng trình duyệt')
    }
    await this.webRuntime.attach(accountId, webContents)
  }

  detachWebSession(accountId: number): void {
    this.webRuntime.detach(accountId)
  }

  hasVerifiedWebSession(accountId: number): boolean {
    return this.webRuntime.hasVerifiedSession(accountId)
  }

  invalidateWebSession(accountId: number): void {
    this.webRuntime.invalidate(accountId)
  }

  takeWebSessionRecovery(accountId: number): boolean {
    return this.webRuntime.takeRecovery(accountId)
  }

  async resetAccountTypeSession(accountId: number): Promise<void> {
    const qrSettled = await this.cancelLoginQrAndWait(accountId)
    if (!qrSettled) {
      throw new Error('Phiên đăng nhập QR trước chưa dừng an toàn. Vui lòng thử lại sau.')
    }
    this.invalidateAccount(accountId)
    await this.webRuntime.clearForAccountTypeChange(accountId)
  }

  async startLoginQr(accountId: number, operation?: { operationId: string; claimToken: string; remote?: boolean }): Promise<ZaloLoginQrStartResult> {
    const account = await this.supabase.getAccountForZaloRuntime(accountId)
    if (!account) return { success: false, accountId, reason: 'Không tìm thấy tài khoản' }
    if (account.flatformType !== 'zalo') {
      return { success: false, accountId, reason: 'Tài khoản không phải nền tảng Zalo' }
    }
    if (account.isZaloShowWeb) {
      return { success: false, accountId, reason: 'Hãy mở tab Zalo Web để đăng nhập' }
    }

    const previousLoginSettled = await this.cancelLoginQrAndWait(accountId)
    if (!previousLoginSettled) {
      throw new Error('Phiên đăng nhập QR trước chưa dừng an toàn. Vui lòng thử lại sau.')
    }
    this.invalidateAccount(accountId)
    const active: ActiveQrLogin = { accountId, cancelRequested: false, qrOperationId: operation?.operationId, claimToken: operation?.claimToken }
    const generation = this.cacheVersion
    this.activeQrLogins.set(accountId, active)
    const prepared = operation
      ? this.supabase.updateLocalQrOperation(accountId, operation.operationId, operation.remote ? 'bind' : 'begin', operation.claimToken)
      : Promise.resolve()
    active.completion = prepared.then(async () => {
      if (active.cancelRequested || generation !== this.cacheVersion || this.activeQrLogins.get(accountId) !== active) {
        if (operation) await this.supabase.updateLocalQrOperation(accountId, operation.operationId, 'cancel')
        return
      }
      await this.runLoginQr(account, active)
    }).finally(() => {
      if (this.activeQrLogins.get(accountId) === active) this.activeQrLogins.delete(accountId)
    })
    void active.completion.catch(() => {})
    await prepared
    return active.cancelRequested ? { success: false, accountId, reason: 'Đã hủy đăng nhập Zalo' } : { success: true, accountId }
  }

  cancelLoginQr(accountId: number): void {
    const active = this.activeQrLogins.get(accountId)
    if (!active) return
    active.cancelRequested = true
    if (active.qrOperationId) active.cancelReceipt ??= this.supabase.updateLocalQrOperation(accountId, active.qrOperationId, 'cancel').catch(() => {})
    try { active.abort?.() } catch {}
    this.publishLoginQrEvent({
      accountId,
      status: 'cancelled',
      message: 'Đã huỷ đăng nhập Zalo'
    })
  }

  async cancelLoginQrAndWait(accountId: number): Promise<boolean> {
    const active = this.activeQrLogins.get(accountId)
    if (!active) return true
    this.cancelLoginQr(accountId)
    await active.cancelReceipt
    if (active.completion) {
      const settled = await this.waitForSettled([active.completion], 30_000)
      if (!settled) console.warn(`[ZaloRuntime] QR cancellation timed out for account ${accountId}`)
      return settled
    }
    return true
  }

  async waitForLoginQrIdle(accountId: number): Promise<void> {
    const active = this.activeQrLogins.get(accountId)
    await active?.completion?.catch(() => {})
  }

  isLoginQrActive(accountId: number): boolean {
    return this.activeQrLogins.has(accountId)
  }

  async cancelAllLoginQrAndWait(): Promise<boolean> {
    const activeLogins = Array.from(this.activeQrLogins.values())
    for (const active of activeLogins) this.cancelLoginQr(active.accountId)
    const completions = activeLogins
      .map(active => active.completion)
      .filter((completion): completion is Promise<void> => !!completion)
    const settled = await this.waitForSettled(completions, 30_000)
    if (!settled) console.warn('[ZaloRuntime] Some QR cancellations did not settle before cleanup timeout')
    return settled
  }

  private async waitForSettled(promises: Promise<unknown>[], timeoutMs: number): Promise<boolean> {
    if (promises.length === 0) return true
    let timeout: ReturnType<typeof setTimeout> | null = null
    try {
      return await Promise.race([
        Promise.allSettled(promises).then(() => true),
        new Promise<false>(resolve => {
          timeout = setTimeout(() => resolve(false), Math.max(0, timeoutMs))
        })
      ])
    } finally {
      if (timeout) clearTimeout(timeout)
    }
  }

  getCachedOwnUid(accountId: number): string | undefined {
    return this.apiCache.get(accountId)?.api.getOwnId() || undefined
  }

  /** Tài khoản Zalo QR / Server đang có phiên trong tiến trình này (không đăng nhập thêm). */
  cachedAccountIds(): number[] {
    return Array.from(this.apiCache.keys())
  }

  /**
   * Sổ tag Zalo (V660): đọc danh sách tag bằng phiên đang có, không đọc DB và không đăng nhập lại. Không có phiên thì trả null.
   */
  async peekLabels(accountId: number): Promise<{ version: string; labels: Array<{ id: unknown; text?: unknown; conversations?: unknown }> } | null> {
    const cached = this.apiCache.get(accountId)
    if (!cached) return null
    const response = await cached.api.getLabels()
    return {
      version: String(response?.version ?? ''),
      labels: Array.isArray(response?.labelData) ? response.labelData : []
    }
  }

  async ensureApi(accountId: number): Promise<API> {
    // Mọi lỗi ở đây xảy ra trước khi gọi Zalo cho thao tác của nơi gọi (đọc DB, kiểm gói, đăng nhập lại bằng phiên):
    // gắn dấu để cổng engine v2 xếp "chưa gửi" thay vì "không rõ đã tới". Câu, mã, lớp lỗi giữ nguyên cho bộ chạy cũ.
    return zaloPreCall(() => this.resolveApi(accountId))
  }

  private async resolveApi(accountId: number): Promise<API> {
    const account = await this.supabase.getAccountForZaloRuntime(accountId)
    if (!account) throw new Error('Không tìm thấy tài khoản')
    if (account.flatformType !== 'zalo') throw new Error('Tài khoản không phải nền tảng Zalo')
    if (account.isZaloShowWeb) {
      return this.webRuntime.ensureApi(accountId)
    }
    const entry = await this.supabase.getAccountZaloSession(accountId)
    if (!entry) throw new Error('Không tìm thấy tài khoản')
    if (entry.account.flatformType !== 'zalo') throw new Error('Tài khoản không phải nền tảng Zalo')
    if (!entry.session) throw new Error('Chưa có session Zalo')

    const cached = this.apiCache.get(accountId)
    if (cached && this.isCachedApiFresh(cached, entry.account)) {
      return cached.api
    }
    if (cached) this.clearQrAccountRuntimeCache(accountId)

    const inflight = this.apiLoginInflight.get(accountId)
    if (inflight) return inflight

    const version = this.cacheVersion
    const accountVersion = this.getAccountCacheVersion(accountId)
    let promise!: Promise<API>
    promise = this.loginWithSession(entry.account, entry.session)
      .then((api) => {
        if (this.cacheVersion === version && this.getAccountCacheVersion(accountId) === accountVersion) {
          this.cacheApi(entry.account, api)
        }
        return api
      })
      .catch((err) => {
        this.apiCache.delete(accountId)
        throw err
      })
      .finally(() => {
        if (this.apiLoginInflight.get(accountId) === promise) {
          this.apiLoginInflight.delete(accountId)
        }
      })

    this.apiLoginInflight.set(accountId, promise)
    return promise
  }

  async getOwnProfileForChat(accountId: number): Promise<Record<string, unknown>> {
    const api = await this.ensureApi(accountId)
    const response = await api.fetchAccountInfo()
    const profile = normalizeRecord((response as any)?.profile)
    const zaloId = firstString(api.getOwnId(), profile.userId, profile.uid)
    if (!zaloId) throw new Error('Không lấy được Zalo UID sau khi đăng nhập')
    const value = (...candidates: unknown[]): string | undefined =>
      firstString(...candidates) || undefined
    const numberValue = (candidate: unknown): number | undefined => {
      const parsed = Number(candidate)
      return Number.isFinite(parsed) ? parsed : undefined
    }
    return {
      zaloId,
      ...(value(profile.globalId) ? { globalId: value(profile.globalId) } : {}),
      ...(value(profile.username) ? { username: value(profile.username) } : {}),
      ...(value(profile.displayName, profile.display_name)
        ? { displayName: value(profile.displayName, profile.display_name) }
        : {}),
      ...(value(profile.zaloName, profile.zalo_name)
        ? { zaloName: value(profile.zaloName, profile.zalo_name) }
        : {}),
      ...(value(profile.avatar) ? { avatarUrl: value(profile.avatar) } : {}),
      ...(value(profile.bgavatar) ? { backgroundAvatarUrl: value(profile.bgavatar) } : {}),
      ...(value(profile.cover) ? { coverUrl: value(profile.cover) } : {}),
      ...(numberValue(profile.gender) !== undefined ? { gender: numberValue(profile.gender) } : {}),
      ...(numberValue(profile.dob) !== undefined ? { dobRaw: numberValue(profile.dob) } : {}),
      ...(value(profile.sdob) ? { sdob: value(profile.sdob) } : {}),
      ...(value(profile.status) ? { statusText: value(profile.status) } : {}),
      ...(value(profile.phoneNumber) ? { phoneNumber: value(profile.phoneNumber) } : {})
    }
  }

  subscribeRealtimeListener(accountId: number, handlers: ZaloRealtimeListenerHandlers): () => void {
    let subscribers = this.realtimeListenerSubscribers.get(accountId)
    if (!subscribers) {
      subscribers = new Set()
      this.realtimeListenerSubscribers.set(accountId, subscribers)
    }
    subscribers.add(handlers)

    // A Chat runtime connection can be recreated while the shared Zalo
    // listener remains alive. Replay the listener's current lifecycle state to
    // the new subscriber so it does not have to synthesize connecting/ready in
    // its own attach flow. Future transitions still come from the listener
    // events below.
    const state = this.listenerStates.get(accountId)
    if (state && state.status !== 'idle' && handlers.status) {
      try {
        void Promise.resolve(handlers.status({
          accountId,
          status: state.status,
          ready: state.ready,
          error: state.lastError
        })).catch((err) => {
          console.warn('[ZaloRuntime] Realtime listener subscriber failed (status snapshot)', {
            accountId,
            message: this.getErrorMessage(err)
          })
        })
      } catch (err) {
        console.warn('[ZaloRuntime] Realtime listener subscriber failed (status snapshot)', {
          accountId,
          message: this.getErrorMessage(err)
        })
      }
    }

    return () => {
      const current = this.realtimeListenerSubscribers.get(accountId)
      if (!current) return
      current.delete(handlers)
      if (current.size === 0) {
        this.realtimeListenerSubscribers.delete(accountId)
      }
    }
  }

  subscribeLoginQrEvents(handler: (event: ZaloLoginQrEvent) => unknown): () => void {
    this.loginQrSubscribers.add(handler)
    return () => this.loginQrSubscribers.delete(handler)
  }

  async getRealtimeStickerDetails(
    accountId: number,
    stickerIds: number[]
  ): Promise<Awaited<ReturnType<API['getStickersDetail']>>> {
    const state = this.listenerStates.get(accountId)
    if (!state || state.status !== 'running' || !state.ready) {
      throw new Error('Listener Zalo local hiện tại chưa sẵn sàng lấy sticker.')
    }
    return state.api.getStickersDetail(stickerIds)
  }

  private publishLoginQrEvent(event: ZaloLoginQrEvent): void {
    if (['error', 'expired', 'declined'].includes(event.status)) {
      recordAccountWarning(event.accountId, event.message || `QR login: ${event.status}`, { operation: 'zalo.login_qr' })
    }
    this.emitLoginQrEvent(event)
    for (const subscriber of Array.from(this.loginQrSubscribers)) {
      try {
        void Promise.resolve(subscriber(event)).catch((err) => {
          console.warn('[ZaloRuntime] QR event subscriber failed:', this.getErrorMessage(err))
        })
      } catch (err) {
        console.warn('[ZaloRuntime] QR event subscriber failed:', this.getErrorMessage(err))
      }
    }
  }

  async ensureRealtimeListenerReady(accountId: number): Promise<void> {
    const cacheVersion = this.cacheVersion
    const accountVersion = this.getAccountCacheVersion(accountId)
    const account = await this.supabase.getAccountForZaloRuntime(accountId)
    if (!account || account.flatformType !== 'zalo') {
      throw new Error('Không tìm thấy tài khoản Zalo')
    }
    if (account.isZaloShowWeb) {
      throw new Error('Zalo Web chưa hỗ trợ chiến dịch realtime')
    }
    const api = await this.ensureApi(accountId)
    if (
      this.cacheVersion !== cacheVersion
      || this.getAccountCacheVersion(accountId) !== accountVersion
    ) {
      throw new Error('Runtime Zalo đã được reset trong lúc khởi động listener')
    }
    await this.ensureZaloListenerReady(accountId, api)
  }

  async warmStoredSessions(runtimeTarget: ZaloAccountRuntimeTarget): Promise<void> {
    const operation = this.runWarmStoredSessions(runtimeTarget)
    this.activeWarmSessionOperations.add(operation)
    try {
      await operation
    } finally {
      this.activeWarmSessionOperations.delete(operation)
    }
  }

  async waitForWarmSessionsIdle(timeoutMs = 30_000): Promise<boolean> {
    const pending = Array.from(this.activeWarmSessionOperations)
    if (pending.length === 0) return true
    return this.waitForSettled(pending, timeoutMs)
  }

  abandonWarmSessionClaims(): void {
    this.warmSessionClaimsAbandoned = true
  }

  resetWarmSessionClaims(): void {
    this.warmSessionClaimsAbandoned = false
  }

  private async runWarmStoredSessions(runtimeTarget: ZaloAccountRuntimeTarget): Promise<void> {
    const version = this.cacheVersion
    const entries = await this.supabase.listZaloAccountsWithSession(runtimeTarget)
    if (entries.length > 0) {
      console.log(`[ZaloRuntime] Warming ${entries.length} stored Zalo session(s).`)
    }

    for (const entry of entries) {
      if (this.cacheVersion !== version || this.warmSessionClaimsAbandoned) return
      const claim = await this.supabase.claimZaloAccountRuntimeOperation(
        entry.account.id,
        runtimeTarget,
        false,
        'zalo.session.warm'
      )
      if (!claim.claimed || !claim.previousStatus || !claim.claimToken) continue
      let verificationSucceeded = false
      try {
        if (this.warmSessionClaimsAbandoned) return
        if (runtimeTarget === 'server' && entry.session && !entry.account.zaloSessionLastVerifiedAt) {
          // New staff runtimes also need the imported identity finalized before
          // verification removes this account from background discovery.
          try {
            await this.restoreUnverifiedServerSession(entry.account.id, entry.account.zaloSessionUpdatedAt ?? null)
          } catch {
            console.warn('[ZaloRuntime] Imported session restoration will retry', { accountId: entry.account.id })
          }
          continue
        }
        await this.verifyAccountSession(entry.account.id)
        verificationSucceeded = true
        if (this.cacheVersion !== version) return
        const account = await this.supabase.markAccountZaloSessionCheck(entry.account.id, { ok: true }, false)
        this.updateCachedVerification(account)
      } catch (err) {
        if (this.cacheVersion !== version) return
        if (verificationSucceeded) {
          console.warn('[ZaloRuntime] Verified QR session but could not persist its status:', {
            accountId: entry.account.id,
            message: this.getErrorMessage(err)
          })
          continue
        }
        const message = this.getErrorMessage(err)
        console.warn('[ZaloRuntime] Failed to warm stored session', {
          accountId: entry.account.id,
          message
        })
        await this.settleExhaustedStoredSession(
          entry.account,
          entry.account.zaloSessionUpdatedAt,
          err
        ).catch(clearError => {
          console.error('[ZaloRuntime] Failed to settle invalid stored session', {
            accountId: entry.account.id,
            message: this.getErrorMessage(clearError)
          })
        })
      } finally {
        if (!this.warmSessionClaimsAbandoned) {
          await this.supabase.releaseZaloAccountRuntimeOperation(
            entry.account.id,
            runtimeTarget,
            claim.previousStatus,
            claim.staffId,
            claim.claimToken
          ).catch(error => {
            console.error('[ZaloRuntime] Failed to release warm-session account claim:', {
              accountId: entry.account.id,
              error
            })
          })
        }
      }
    }
  }

  invalidateAccount(accountId: number): void {
    this.accountCacheVersions.set(accountId, this.getAccountCacheVersion(accountId) + 1)
    this.clearQrAccountRuntimeCache(accountId)
    this.verifyInflight.delete(accountId)
    this.webRuntime.invalidateApi(accountId)
  }

  private clearQrAccountRuntimeCache(accountId: number): void {
    const api = this.apiCache.get(accountId)?.api
    if (api) this.campaignMediaExecutions.get(api)?.stop()
    this.stopZaloListener(accountId)
    this.apiCache.delete(accountId)
    this.apiLoginInflight.delete(accountId)
  }

  clearQrRuntime(options: { preserveActiveQrLogins?: boolean } = {}): void {
    this.cacheVersion += 1
    for (const active of this.activeQrLogins.values()) {
      active.cancelRequested = true
      try { active.abort?.() } catch {}
    }
    if (!options.preserveActiveQrLogins) this.activeQrLogins.clear()
    for (const { api } of this.apiCache.values()) this.campaignMediaExecutions.get(api)?.stop()
    this.stopAllZaloListeners()
    this.realtimeListenerSubscribers.clear()
    this.apiCache.clear()
    this.apiLoginInflight.clear()
    this.verifyInflight.clear()
    this.accountCacheVersions.clear()
  }

  clearAll(options: { preserveActiveQrLogins?: boolean } = {}): void {
    this.clearQrRuntime(options)
    this.webRuntime.clearAll()
  }

  /** Called only while the Server owns the account's operation claim. */
  async restoreUnverifiedServerSession(
    accountId: number,
    expectedSessionUpdatedAt: string | null
  ): Promise<'restored' | 'invalid' | 'retry' | 'skipped'> {
    const account = await this.supabase.getAccountForZaloRuntime(accountId)
    // Discovery can race a QR login, logout, disable or subtype change. A
    // claimed account must still contain the same unverified Server session.
    if (!account || account.flatformType !== 'zalo' || !account.isZaloServer ||
      account.isZaloShowWeb || !account.isActive || account.isDelete ||
      account.zaloSessionLastVerifiedAt ||
      (account.zaloSessionUpdatedAt ?? null) !== expectedSessionUpdatedAt) return 'skipped'

    const result = await this.checkSession(accountId, { restoreServerSession: { expectedSessionUpdatedAt } })
    if (result.success && result.loggedIn) return 'restored'
    if (result.success && (
      result.reason === 'Chưa có session Zalo' ||
      this.isDefinitivelyInvalidStoredSessionError(new Error(result.reason || ''))
    )) return 'invalid'
    return 'retry'
  }

  async checkSession(
    accountId: number,
    options: {
      restoreServerSession?: { expectedSessionUpdatedAt: string | null }
      /** Only under a dedicated account operation claim, never a campaign claim. */
      recoverWebSession?: boolean
    } = {}
  ): Promise<ZaloSessionCheckResult> {
    const current = await this.supabase.getAccountForZaloRuntime(accountId)
    if (!current || current.flatformType !== 'zalo') {
      return { success: false, loggedIn: false, status: 'chưa đăng nhập', reason: 'Không tìm thấy tài khoản Zalo' }
    }
    if (current.isZaloShowWeb) {
      const check = this.webRuntime.beginSessionCheck(accountId)
      let verifiedApi: API | undefined
      try {
        let recoverWebSession = options.recoverWebSession === true
        for (let attempt = 0; attempt < 2; attempt += 1) {
          let checkedApi: API | null = null
          const isAttemptCurrent = this.webRuntime.captureSessionGuard(accountId)
          try {
            if (recoverWebSession) {
              recoverWebSession = false
              checkedApi = await this.webRuntime.recoverSession(accountId)
            }
            checkedApi = checkedApi || await this.webRuntime.ensureApi(accountId)
            // A pre-existing API needs a fresh request; a new/shared build has
            // already verified the live session and persisted the same identity.
            if (checkedApi === check.cachedApi) await checkedApi.fetchAccountInfo()
            if (!this.webRuntime.isCurrentApi(accountId, checkedApi)) continue
            const account = await this.supabase.getAccountForZaloRuntime(accountId)
            if (!this.webRuntime.isCurrentApi(accountId, checkedApi)) continue
            verifiedApi = checkedApi
            return {
              success: true,
              loggedIn: true,
              status: account?.loginStatus || 'đã đăng nhập',
              account: account || undefined
            }
          } catch (err) {
            const generationChanged = checkedApi
              ? !this.webRuntime.isCurrentApi(accountId, checkedApi)
              : !isAttemptCurrent() || this.webRuntime.hasVerifiedSession(accountId)
                || this.webRuntime.hasPendingVerification(accountId)
            if (generationChanged) {
              continue
            }

            const message = this.getErrorMessage(err)
            const isCookieReadCurrent = this.webRuntime.captureSessionGuard(accountId)
            const hasCookies = await this.webRuntime.hasAuthenticationCookies(accountId).catch(() => null)
            // Reading Chromium cookies is asynchronous. Do not invalidate a new
            // bootstrap/API which won the race while classifying the old error.
            if (!isCookieReadCurrent()) continue
            if (checkedApi ? !this.webRuntime.isCurrentApi(accountId, checkedApi)
              : this.webRuntime.hasVerifiedSession(accountId) || this.webRuntime.hasPendingVerification(accountId)) continue
            this.webRuntime.invalidateApi(accountId, message)
            if (hasCookies !== false) {
              return {
                success: false, loggedIn: false, status: current.loginStatus,
                reason: `Chưa xác minh được phiên Zalo Web: ${message}`
              }
            }
            this.webRuntime.invalidate(accountId)
            const account = await this.supabase.markAccountZaloSessionCheck(accountId, {
              ok: false,
              error: 'Zalo Web đã đăng xuất'
            }, true)
            return { success: true, loggedIn: false, status: account.loginStatus, reason: 'Zalo Web đã đăng xuất', account }
          }
        }
        const account = await this.supabase.getAccountForZaloRuntime(accountId)
        const message = 'Phiên Zalo Web vừa thay đổi; vui lòng thử lại'
        return {
          success: false,
          loggedIn: false,
          status: account?.loginStatus || 'chưa đăng nhập',
          reason: message,
          account: account || undefined
        }
      } finally {
        check.finish(verifiedApi)
      }
    }
    const entry = await this.supabase.getAccountZaloSession(accountId)
    if (!entry) {
      return { success: false, loggedIn: false, status: 'chưa đăng nhập', reason: 'Không tìm thấy tài khoản' }
    }
    if (entry.account.flatformType !== 'zalo') {
      return { success: false, loggedIn: false, status: entry.account.loginStatus, reason: 'Tài khoản không phải nền tảng Zalo' }
    }
    if (!entry.session) {
      const account = await this.supabase.markAccountZaloSessionCheck(
        accountId,
        { ok: false, error: 'Chưa có session Zalo' },
        false
      )
      return { success: true, loggedIn: false, status: account.loginStatus, reason: 'Chưa có session Zalo', account }
    }

    let verified: VerifiedZaloSession
    try {
      verified = await this.verifyAccountSession(accountId)
    } catch (err) {
      const runtimeChanged = await this.getQrRuntimeChangedResult(accountId)
      if (runtimeChanged) return runtimeChanged
      const message = this.getErrorMessage(err)
      const account = await this.settleExhaustedStoredSession(
        entry.account,
        entry.account.zaloSessionUpdatedAt,
        err
      )
      if (account) {
        return {
          success: true,
          loggedIn: false,
          status: account.loginStatus,
          reason: message,
          account
        }
      }
      const latest = await this.supabase.getAccountForZaloRuntime(accountId)
      return {
        success: false,
        loggedIn: latest?.loginStatus === 'đã đăng nhập',
        status: latest?.loginStatus || 'chưa đăng nhập',
        reason: 'Session Zalo vừa thay đổi trong lúc xác thực; vui lòng thử lại',
        account: latest || undefined
      }
    }

    try {
      const account = options.restoreServerSession
        ? await this.persistRestoredServerSession(accountId, verified, entry.session, options.restoreServerSession.expectedSessionUpdatedAt)
        : await this.supabase.markAccountZaloSessionCheck(accountId, { ok: true }, false)
      this.updateCachedVerification(account)
      return { success: true, loggedIn: true, status: account.loginStatus, account }
    } catch (err) {
      const runtimeChanged = await this.getQrRuntimeChangedResult(accountId)
      if (runtimeChanged) return runtimeChanged
      throw err
    }
  }

  private async persistRestoredServerSession(
    accountId: number,
    verified: VerifiedZaloSession,
    fallbackSession: ZaloSessionCredentials,
    expectedSessionUpdatedAt: string | null
  ): Promise<AutoAccount> {
    const cacheVersion = this.cacheVersion
    const accountVersion = this.getAccountCacheVersion(accountId)
    const profile = await this.loadOwnProfile(verified.api, verified.accountInfo)
    const credentials = this.getSessionCredentialsFromApi(verified.api, fallbackSession)
    const zaloAccount = await this.supabase.upsertZaloAccount(profile)
    this.assertQrRuntimeGeneration(accountId, cacheVersion, accountVersion)
    // Identity link and verified state are written together, and only for the
    // same unverified session. A failed write stays eligible for discovery.
    const updated = await this.supabase.updateAccountZaloSession(accountId, {
      zaloAccountId: zaloAccount.id,
      session: credentials,
      verified: true,
      clearError: true,
      expectedServerSessionUpdatedAt: expectedSessionUpdatedAt
    })
    this.assertQrRuntimeGeneration(accountId, cacheVersion, accountVersion)
    this.cacheApi(updated, verified.api)
    return updated
  }

  private async getQrRuntimeChangedResult(accountId: number): Promise<ZaloSessionCheckResult | null> {
    const account = await this.supabase.getAccountForZaloRuntime(accountId)
    if (account?.flatformType === 'zalo' && !account.isZaloShowWeb) return null
    const status = account?.loginStatus || 'chưa đăng nhập'
    return {
      success: false,
      loggedIn: status === 'đã đăng nhập',
      status,
      reason: 'Loại hoặc quyền tài khoản Zalo đã thay đổi trong lúc kiểm tra phiên',
      account: account || undefined
    }
  }

  async logout(accountId: number): Promise<ZaloSessionCheckResult> {
    const current = await this.supabase.getAccountForZaloRuntime(accountId)
    if (!current || current.flatformType !== 'zalo') {
      return { success: false, loggedIn: false, status: 'chưa đăng nhập', reason: 'Không tìm thấy tài khoản Zalo' }
    }
    if (current.isZaloShowWeb) {
      const webContents = await this.webRuntime.clearForLogout(accountId)
      const account = await this.supabase.clearAccountZaloSession(accountId)
      await this.webRuntime.loadLoginPage(webContents)
      return { success: true, loggedIn: false, status: account.loginStatus, account }
    }
    this.cancelLoginQr(accountId)
    this.invalidateAccount(accountId)
    const account = await this.supabase.clearAccountZaloSession(accountId)
    return {
      success: true,
      loggedIn: false,
      status: account.loginStatus,
      account
    }
  }

  async listLabels(accountId: number): Promise<ZaloLabelOption[]> {
    const api = await this.ensureApi(accountId)
    const response = await api.getLabels()
    return (Array.isArray(response?.labelData) ? response.labelData : [])
      .map(label => ({
        id: Number(label.id),
        text: String(label.text || '').trim(),
        textKey: String(label.textKey || '').trim() || undefined,
        color: String(label.color || '').trim() || undefined,
        emoji: String(label.emoji || '').trim() || undefined,
        conversations: Array.from(new Set(
          (Array.isArray(label.conversations) ? label.conversations : [])
            .map(item => String(item || '').trim())
            .filter(Boolean)
        ))
      }))
      .filter(label => Number.isFinite(label.id) && label.id > 0 && label.text)
  }

  async getLabelConversationUids(accountId: number, labelId: number | string): Promise<string[]> {
    const api = await this.ensureApi(accountId)
    const id = Number(labelId)
    if (!Number.isFinite(id) || id <= 0) throw new Error('Tag Zalo không hợp lệ')
    const response = await api.getLabels()
    const labels = Array.isArray(response?.labelData) ? response.labelData : []
    const label = labels.find(item => Number(item.id) === id)
    if (!label) throw new Error('Tag Zalo không tồn tại')
    return Array.from(new Set(
      (Array.isArray(label.conversations) ? label.conversations : [])
        .map(item => String(item || '').trim())
        .filter(Boolean)
    ))
  }

  async getAllFriendsPage(accountId: number, count = 500, page = 1): Promise<Record<string, unknown>[]> {
    const api = await this.ensureApi(accountId)
    const response = await api.getAllFriends(count, page)
    return Array.isArray(response) ? response.map(item => normalizeRecord(item)) : []
  }

  async getFriendRecommendations(accountId: number): Promise<ZaloFriendRecommendationSnapshot> {
    const api = await this.ensureApi(accountId)
    const response = await api.getFriendRecommendations()
    const rawItems = Array.isArray((response as any)?.recommItems)
      ? (response as any).recommItems
      : []
    const profiles: ZaloFriendRecommendationProfile[] = []
    let recommendedItems = 0
    let missingUidItems = 0

    for (const item of rawItems) {
      const record = normalizeRecord(item)
      const dataInfo = normalizeRecord(record.dataInfo)
      if (Number(dataInfo.recommType) !== FriendRecommendationsType.RecommendedFriend) continue
      recommendedItems += 1

      const uid = firstString(dataInfo.userId, dataInfo.uid, dataInfo.id)
      if (!uid) {
        missingUidItems += 1
        continue
      }

      const displayName = firstString(dataInfo.displayName, dataInfo.display_name) || undefined
      const zaloName = firstString(dataInfo.zaloName, dataInfo.zalo_name) || undefined
      const name = firstString(displayName, zaloName) || ''
      profiles.push({
        uid,
        name,
        displayName,
        zaloName,
        phone: firstString(dataInfo.phoneNumber, dataInfo.phone) || undefined,
        avatar: firstString(dataInfo.avatar) || undefined,
        gender: nullableNumber(dataInfo.gender),
        dob: nullableNumber(dataInfo.dob),
        raw: {
          ...dataInfo,
          recommItem: record
        }
      })
    }

    return {
      profiles,
      totalItems: rawItems.length,
      recommendedItems,
      missingUidItems,
      hasRecommendationList: Array.isArray((response as any)?.recommItems)
    }
  }

  async getSentFriendRequests(accountId: number): Promise<ZaloSentFriendRequestSnapshot> {
    const api = await this.ensureApi(accountId)
    let response: Awaited<ReturnType<API['getSentFriendRequest']>>
    try {
      response = await api.getSentFriendRequest()
    } catch (err) {
      if (err instanceof ZaloApiError && String(err.code) === '112') {
        return {
          profiles: [],
          totalItems: 0,
          missingUidItems: 0
        }
      }
      throw err
    }
    const entries = Object.values(normalizeRecord(response))
    const profiles: ZaloSentFriendRequestProfile[] = []
    let missingUidItems = 0

    for (const item of entries) {
      const record = normalizeRecord(item)
      const requestInfo = normalizeRecord(record.fReqInfo)
      const uid = firstString(record.userId, record.uid, record.id)
      if (!uid) {
        missingUidItems += 1
        continue
      }

      const displayName = firstString(record.displayName, record.display_name) || undefined
      const zaloName = firstString(record.zaloName, record.zalo_name) || undefined
      profiles.push({
        uid,
        name: firstString(displayName, zaloName, uid) || uid,
        displayName,
        zaloName,
        avatar: firstString(record.avatar) || undefined,
        globalId: firstString(record.globalId, record.global_id) || undefined,
        requestMessage: firstString(requestInfo.message) || undefined,
        requestSource: nullableNumber(requestInfo.src),
        sentAt: nullableNumber(requestInfo.time),
        raw: record
      })
    }

    return {
      profiles,
      totalItems: entries.length,
      missingUidItems
    }
  }

  async getAllGroups(accountId: number): Promise<Record<string, string>> {
    const api = await this.ensureApi(accountId)
    const response = await api.getAllGroups()
    const gridVerMap = normalizeRecord((response as any)?.gridVerMap)
    const groups: Record<string, string> = {}
    for (const [groupId, version] of Object.entries(gridVerMap)) {
      const normalizedGroupId = String(groupId || '').trim()
      if (!normalizedGroupId) continue
      groups[normalizedGroupId] = String(version || '').trim()
    }
    return groups
  }

  async getGroupInfoBatch(accountId: number, groupIds: string[]): Promise<ZaloGroupInfoBatch> {
    const safeGroupIds = Array.from(new Set(
      groupIds.map(groupId => String(groupId || '').trim()).filter(Boolean)
    ))
    if (safeGroupIds.length === 0) {
      return { gridInfoMap: {}, removedsGroup: [], unchangedsGroup: [] }
    }

    const api = await this.ensureApi(accountId)
    const response = await api.getGroupInfo(safeGroupIds)
    const gridInfoMap = normalizeRecord((response as any)?.gridInfoMap)
    const normalizedInfoMap: Record<string, Record<string, unknown>> = {}

    for (const [groupId, info] of Object.entries(gridInfoMap)) {
      const normalizedGroupId = String(groupId || '').trim()
      if (!normalizedGroupId) continue
      normalizedInfoMap[normalizedGroupId] = normalizeRecord(info)
    }

    return {
      gridInfoMap: normalizedInfoMap,
      removedsGroup: toStringArray((response as any)?.removedsGroup),
      unchangedsGroup: toStringArray((response as any)?.unchangedsGroup)
    }
  }

  async getJoinedGroupMembers(accountId: number, groupId: string): Promise<ZaloGroupMembersResult> {
    const api = await this.ensureApi(accountId)
    const normalizedGroupId = normalizeZaloGroupId(groupId)
    if (!normalizedGroupId) throw new Error('Group Zalo không hợp lệ')

    const response = await this.getGroupInfoLegacy(api, normalizedGroupId)
    const gridInfoMap = normalizeRecord(response.gridInfoMap)
    const dataMap = normalizeRecord(response.data)
    const groups = Array.isArray(response.groups) ? response.groups : []
    const groupFromList = groups
      .filter((item): item is Record<string, unknown> => !!item && typeof item === 'object' && !Array.isArray(item))
      .find(item => normalizeZaloGroupId(item.groupId) === normalizedGroupId)
    const group = normalizeRecord(
      response[normalizedGroupId]
      || gridInfoMap[normalizedGroupId]
      || dataMap[normalizedGroupId]
      || groupFromList
      || (normalizeZaloGroupId(response.groupId) === normalizedGroupId ? response : null)
    )
    if (!group.groupId && !group.name && !Array.isArray(group.memberIds)) {
      throw new Error('Không lấy được thông tin group Zalo.')
    }

    const memberIds = uniqueStrings([
      ...toStringArray(group.memberIds),
      ...toStringArray(group.memVerList),
      ...this.getCurrentMembersFromGroupLinkPage(group).map(member => normalizeZaloMemberId(member.id))
    ].map(normalizeZaloMemberId))

    if (memberIds.length === 0) {
      return { group, members: [], memberSnapshotComplete: true }
    }

    const profiles: Record<string, Record<string, unknown>> = {}
    for (let i = 0; i < memberIds.length; i += ZALO_GROUP_MEMBER_PROFILE_BATCH_SIZE) {
      const chunk = memberIds.slice(i, i + ZALO_GROUP_MEMBER_PROFILE_BATCH_SIZE)
      const responseProfiles = await this.getGroupMembersInfoBatch(api, chunk)
      for (const [uid, profile] of Object.entries(responseProfiles)) {
        const normalizedUid = normalizeZaloMemberId(uid)
        if (!normalizedUid) continue
        profiles[normalizedUid] = normalizeRecord(profile)
      }
    }

    const members = memberIds.map(memberId => {
      // Hồ sơ thiếu id thì dùng mã thành viên của nhóm (không dùng globalId: là của nick đang xem).
      const profile = { id: memberId, ...(profiles[memberId] || {}) }
      return this.mapZaloGroupMember(normalizedGroupId, group, profile, 'profile')
    })

    return { group, members, memberSnapshotComplete: true }
  }

  async getGroupMembersByLink(accountId: number, link: string): Promise<ZaloGroupMembersResult> {
    const api = await this.ensureApi(accountId)
    const normalizedLink = normalizeZaloGroupLink(link)
    if (!normalizedLink) throw new Error('Link group Zalo không hợp lệ')

    let joinResult: ZaloJoinGroupLinkResult | null = null
    let joinError: unknown = null
    let linkGroupAfterJoinError: Record<string, unknown> = {}
    try {
      joinResult = await this.joinGroupLinkForMemberScan(api, normalizedLink)
    } catch (err) {
      joinError = err
      console.warn('[ZaloRuntime] Failed to join Zalo group link before member scan:', {
        accountId,
        link: normalizedLink,
        message: this.getErrorMessage(err)
      })
      linkGroupAfterJoinError = await this.getGroupLinkInfoForMemberScan(api, normalizedLink)
    }

    const groupIdForJoinedScan = normalizeZaloGroupId(joinResult?.groupId || linkGroupAfterJoinError.groupId)
    if (groupIdForJoinedScan) {
      try {
        const joinedMembers = await this.getJoinedGroupMembers(accountId, groupIdForJoinedScan)
        if (joinedMembers.members.length > 0) {
          const joinedScanResult = joinResult
            ? joinResult
            : {
              link: normalizedLink,
              group: linkGroupAfterJoinError,
              groupId: groupIdForJoinedScan,
              groupName: firstString(linkGroupAfterJoinError.name) || undefined,
              outcome: 'unknown' as ZaloJoinGroupLinkOutcome,
              zaloMessage: joinError ? this.getErrorMessage(joinError) : undefined
            }
          return this.withGroupLinkJoinMetadata(joinedMembers, normalizedLink, joinedScanResult)
        }
      } catch (err) {
        console.warn('[ZaloRuntime] Failed to scan joined Zalo group members after link join:', {
          accountId,
          link: normalizedLink,
          groupId: groupIdForJoinedScan,
          message: this.getErrorMessage(err)
        })
      }
    }

    const fallback = await this.getGroupMembersByLinkFallback(
      api,
      normalizedLink,
      joinResult?.outcome === 'pending_approval'
        ? 'Tài khoản đã gửi yêu cầu tham gia group Zalo và chưa được duyệt. Vui lòng cấu hình proxy fallback cho quét link group Zalo.'
        : joinError
          ? 'Không tham gia được group Zalo từ link. Vui lòng cấu hình proxy fallback cho quét link group Zalo.'
          : 'Không lấy được danh sách thành viên group Zalo sau khi tham gia. Vui lòng cấu hình proxy fallback cho quét link group Zalo.'
    )
    if (joinResult) {
      return this.withGroupLinkJoinMetadata(
        fallback,
        normalizedLink,
        joinResult
      )
    }
    return fallback
  }

  private async getGroupLinkInfoForMemberScan(api: API, link: string): Promise<Record<string, unknown>> {
    try {
      const group = normalizeRecord(await api.getGroupLinkInfo({ link, memberPage: 1 }))
      if (!group.link) group.link = link
      return group
    } catch (err) {
      console.warn('[ZaloRuntime] Failed to get Zalo group link info for member scan:', {
        link,
        message: this.getErrorMessage(err)
      })
      return {}
    }
  }

  private async joinGroupLinkForMemberScan(api: API, link: string): Promise<ZaloJoinGroupLinkResult> {
    let outcome: ZaloJoinGroupLinkOutcome = 'joined'
    let response: unknown
    let zaloCode: string | undefined
    let zaloMessage: string | undefined

    try {
      response = await api.joinGroupLink(link)
    } catch (err) {
      const code = this.getApiErrorCode(err)
      if (code !== '178' && code !== '240') throw err
      outcome = code === '178' ? 'already_joined' : 'pending_approval'
      zaloCode = code
      zaloMessage = this.getErrorMessage(err)
    }

    const group = await this.getGroupLinkInfoForMemberScan(api, link)

    const groupId = normalizeZaloGroupId(group.groupId)
    const groupName = firstString(group.name)
    return {
      link,
      group,
      groupId,
      groupName: groupName || undefined,
      outcome,
      response,
      zaloCode,
      zaloMessage
    }
  }

  private withGroupLinkJoinMetadata(
    result: ZaloGroupMembersResult,
    link: string,
    joinResult: ZaloJoinGroupLinkResult
  ): ZaloGroupMembersResult {
    const scannedGroup = {
      ...result.group,
      groupId: result.group.groupId || joinResult.groupId,
      name: result.group.name || joinResult.groupName,
      link
    }
    return {
      ...result,
      group: mergeGroupLinkPage(
        scannedGroup,
        joinResult.group
      ),
      joinOutcome: joinResult.outcome
    }
  }

  private async getGroupMembersByLinkDirect(
    api: API,
    link: string
  ): Promise<ZaloGroupMembersResult> {
    const directFirstPage = await api.getGroupLinkInfo({ link, memberPage: 1 })
    const firstGroup = normalizeRecord(directFirstPage)
    const firstMembers = this.getCurrentMembersFromGroupLinkPage(firstGroup)
    const firstTotalMember = nullableNumber(firstGroup.totalMember)

    if (firstTotalMember !== null && firstTotalMember > 0 && firstMembers.length === 0) {
      throw new Error('Zalo trả về group có thành viên nhưng không trả danh sách member')
    }

    const collected = await this.collectGroupLinkMemberPages(api, link, async (page) => (
      page === 1
        ? firstGroup
        : normalizeRecord(await api.getGroupLinkInfo({ link, memberPage: page }))
    ))

    const totalMember = nullableNumber(collected.group.totalMember)
    if (collected.members.length === 0) {
      throw new Error('Zalo không trả danh sách member cho link group này')
    }
    if (totalMember !== null && totalMember > 0 && collected.members.length * 100 <= totalMember * 70) {
      throw new Error('Zalo trả danh sách member không đầy đủ')
    }

    return collected
  }

  private async getGroupMembersByLinkFallback(
    api: API,
    link: string,
    messageIfMissingProxy: string
  ): Promise<ZaloGroupMembersResult> {
    const proxyUrl = await this.getGroupLinkGinfoProxyUrl()
    if (proxyUrl) {
      try {
        const proxied = await this.getGroupMembersByLinkWithProxy(api, link, proxyUrl)
        if (proxied.members.length > 0) return proxied
      } catch (err) {
        console.warn('[ZaloRuntime] Failed to scan Zalo group link members with proxy, trying direct ginfo:', {
          link,
          message: this.getErrorMessage(err)
        })
      }
    }

    try {
      return await this.getGroupMembersByLinkDirect(api, link)
    } catch (err) {
      if (!proxyUrl) throw new Error(messageIfMissingProxy)
      throw err
    }
  }

  async findUserByPhone(accountId: number, phone: string, signal?: AbortSignal): Promise<ZaloPhoneSearchResult> {
    signal?.throwIfAborted()
    const api = await this.ensureApi(accountId)
    return searchZaloPhone(
      async reqSrc => normalizeFoundUser(await this.findUserByPhoneWithReqSrc(api, phone, reqSrc, signal)),
      code => this.resolveZaloPhoneSearchLimitScope(code), signal
    )
  }

  /**
   * Một lần tra SĐT với reqSrc, cho bộ chạy chiến dịch v2: lõi (packages/campaign-engine) tự quyết thử reqSrc 40
   * bằng đúng searchZaloPhone của findUserByPhone. Không có hồ sơ có UID thì null.
   */
  async findUserByPhoneOnce(
    accountId: number,
    phone: string,
    reqSrc: ZaloPhoneSearchReqSrc,
    signal?: AbortSignal
  ): Promise<ZaloFoundUser | null> {
    signal?.throwIfAborted()
    const api = await this.ensureApi(accountId)
    return normalizeFoundUser(await this.findUserByPhoneWithReqSrc(api, phone, reqSrc, signal))
  }

  private async findUserByPhoneWithReqSrc(
    api: API,
    phone: string,
    reqSrc: ZaloPhoneSearchReqSrc,
    signal?: AbortSignal
  ): Promise<UserBasic> {
    const customApi = api as ZaloPhoneSearchApi
    if (typeof customApi.akaFindUserByPhoneReqSrc !== 'function') {
      api.custom<Promise<UserBasic>, ZaloPhoneSearchRequest>('akaFindUserByPhoneReqSrc', async ({ ctx, utils, props }) => {
        props.signal?.throwIfAborted()
        let phoneNumber = String(props.phone || '').trim()
        if (!phoneNumber) throw new ZaloApiError('Missing phoneNumber')
        if (phoneNumber.startsWith('0') && ctx.language === 'vi') {
          phoneNumber = `84${phoneNumber.slice(1)}`
        }

        const params = {
          phone: phoneNumber,
          avatar_size: 240,
          language: ctx.language,
          imei: ctx.imei,
          reqSrc: props.reqSrc
        }
        const encryptedParams = utils.encodeAES(JSON.stringify(params))
        if (!encryptedParams) throw new ZaloApiError('Failed to encrypt findUser params')
        const serviceUrl = utils.makeURL(
          `${api.zpwServiceMap.friend[0]}/api/friend/profile/get`,
          { params: encryptedParams }
        )
        const response = await utils.request(serviceUrl, props.signal ? { signal: props.signal } : undefined)
        return utils.resolve(response)
      })
    }

    const findUser = customApi.akaFindUserByPhoneReqSrc
    if (typeof findUser !== 'function') {
      throw new Error('Không khởi tạo được API tìm tài khoản Zalo bằng SĐT')
    }
    signal?.throwIfAborted()
    return findUser({ phone, reqSrc, signal })
  }

  private async resolveZaloPhoneSearchLimitScope(
    errorCode: string
  ): Promise<ZaloPhoneSearchLimitScope | null> {
    try {
      const policy = await this.supabase.getZaloErrorPolicyByCode(errorCode, ZALO_PHONE_SEARCH_ACTION_CODE)
      return phoneSearchLimitScope(policy)
    } catch (err) {
      console.warn('[ZaloRuntime] Failed to resolve findUser limit policy', {
        errorCode,
        message: err instanceof Error ? err.message : String(err)
      })
      return null
    }
  }

  async getUserProfile(accountId: number, uid: string): Promise<ZaloFoundUser | null> {
    const requestedUid = String(uid || '').trim()
    const normalizedUid = normalizeZaloMemberId(requestedUid)
    if (!normalizedUid) return null

    const api = await this.ensureApi(accountId)
    const response = await api.getUserInfo(normalizedUid)
    const profiles = normalizeRecord(response?.changed_profiles)
    const profileEntry = Object.entries(profiles).find(([key]) => normalizeZaloMemberId(key) === normalizedUid)
      || Object.entries(profiles)[0]
    const profile = profileEntry?.[1]
    const user = normalizeFoundUser(profile as ProfileInfo | ZaloProfile | UserBasic | null | undefined)
    if (!user) return null

    return {
      ...user,
      uid: normalizedUid,
      raw: {
        ...user.raw,
        requestedUid,
        getUserInfoKey: profileEntry?.[0] || null
      }
    }
  }

  async getFriendRequestStatus(accountId: number, uid: string): Promise<ZaloFriendRequestStatus> {
    const api = await this.ensureApi(accountId)
    const status = await api.getFriendRequestStatus(uid)
    const raw = normalizeRecord(status)
    return {
      isFriend: Number(status?.is_friend || 0) === 1,
      isRequested: Number(status?.is_requested || 0) === 1,
      isRequesting: Number(status?.is_requesting || 0) === 1,
      addFriendPrivacy: Number.isFinite(Number(status?.addFriendPrivacy)) ? Number(status?.addFriendPrivacy) : undefined,
      raw
    }
  }

  async sendMessageToUser(
    accountId: number,
    uid: string,
    message: ZaloOutgoingText,
    attachments: string[] = [],
    campaignMedia = false,
    mediaOptions?: CampaignMediaRunOptions
  ): Promise<ZaloMessageSendResult> {
    return this.sendMessage(accountId, uid, ThreadType.User, message, attachments, campaignMedia, mediaOptions)
  }

  async sendMessageToGroup(
    accountId: number,
    groupId: string,
    message: ZaloOutgoingText,
    attachments: string[] = [],
    campaignMedia = false,
    mediaOptions?: CampaignMediaRunOptions
  ): Promise<ZaloMessageSendResult> {
    return this.sendMessage(accountId, groupId, ThreadType.Group, message, attachments, campaignMedia, mediaOptions)
  }

  async addMemberToGroup(
    accountId: number,
    options: {
      groupId: string
      memberId: string
      useShareMethod?: boolean
    }
  ): Promise<ZaloAddGroupMemberResult> {
    const api = await this.ensureApi(accountId)
    const groupId = normalizeZaloInviteGroupId(options.groupId)
    const memberId = normalizeZaloMemberId(options.memberId)
    if (!groupId) throw new Error('Group Zalo không hợp lệ')
    if (!memberId) throw new Error('UID thành viên Zalo không hợp lệ')

    const groupInfoResponse = await api.getGroupInfo(groupId)
    const gridInfoMap = normalizeRecord((groupInfoResponse as any)?.gridInfoMap)
    const groupInfo = normalizeRecord(
      gridInfoMap[groupId] ||
      gridInfoMap[`g${groupId}`] ||
      gridInfoMap[normalizeZaloGroupId(options.groupId)]
    )
    const groupName = firstString(groupInfo.name, groupInfo.displayName)
    const groupType = nullableNumber(groupInfo.type)

    if (options.useShareMethod === true) {
      const linkDetail = await zaloGroupLinkCall(() => api.getGroupLinkDetail(groupId))
      const groupLink = firstString(linkDetail.link)
      if (!groupLink) throw new Error('Không lấy được link group Zalo')
      const linkEnabled = nullableNumber(linkDetail.enabled)
      if (linkEnabled !== null && linkEnabled !== 1) throw new Error('Link group Zalo chưa được bật')

      const response = await api.sendLink({ link: groupLink }, memberId, ThreadType.User)
      return {
        groupId,
        groupName: groupName || undefined,
        groupType,
        memberId,
        mode: 'share_group_link',
        outcome: 'link_sent',
        message: 'Gửi lời mời thành công',
        groupLink,
        response
      }
    }

    if (groupType === 2) {
      const response = await api.inviteUserToGroups(memberId, groupId)
      const messageMap = normalizeRecord(response.grid_message_map)
      const messageRow = normalizeRecord(messageMap[groupId] || messageMap[`g${groupId}`])
      const rawCode = messageRow.error_code
      const code = Number(rawCode)
      if (code === 178) {
        return {
          groupId,
          groupName: groupName || undefined,
          groupType,
          memberId,
          mode: 'invite_user_to_groups',
          outcome: 'already_member',
          message: 'Đã là thành viên của group',
          response
        }
      }
      if (Object.keys(messageRow).length === 0 || code === 0 || code === 262 || code === 263) {
        const added = code === 0
        return {
          groupId,
          groupName: groupName || undefined,
          groupType,
          memberId,
          mode: 'invite_user_to_groups',
          outcome: added ? 'added' : 'invited',
          message: added ? 'Đã thêm thành viên vào group' : 'Gửi lời mời thành công',
          response
        }
      }

      throw new ZaloApiError(
        firstString(messageRow.error_message) || 'Không thêm được thành viên vào group Zalo',
        Number.isFinite(code) ? code : undefined
      )
    }

    let response: Awaited<ReturnType<API['addUserToGroup']>>
    try {
      response = await api.addUserToGroup(memberId, groupId)
    } catch (err) {
      const zaloCode = this.getApiErrorCode(err)
      if (zaloCode === '178') {
        return {
          groupId,
          groupName: groupName || undefined,
          groupType,
          memberId,
          mode: 'direct_add',
          outcome: 'already_member',
          message: 'Đã là thành viên của group',
          response: {
            zaloCode,
            zaloMessage: this.getErrorMessage(err)
          }
        }
      }
      throw err
    }
    const errorMembers = Array.isArray(response.errorMembers)
      ? response.errorMembers.map(normalizeZaloMemberId)
      : []
    const isInviteOnly = errorMembers.includes(memberId)
    return {
      groupId,
      groupName: groupName || undefined,
      groupType,
      memberId,
      mode: 'direct_add',
      outcome: isInviteOnly ? 'invited' : 'added',
      message: isInviteOnly ? 'Đã gửi lời mời vào group' : 'Đã thêm thành viên vào group',
      response
    }
  }

  async joinGroupByLink(accountId: number, link: string): Promise<ZaloJoinGroupLinkResult> {
    const api = await this.ensureApi(accountId)
    const normalizedLink = normalizeZaloGroupLink(link)
    if (!normalizedLink) throw new Error('Link group Zalo không hợp lệ')

    const group = normalizeRecord(await api.getGroupLinkInfo({ link: normalizedLink, memberPage: 1 }))
    if (!group.link) group.link = normalizedLink
    const groupId = normalizeZaloGroupId(group.groupId)
    const groupName = firstString(group.name)

    try {
      const response = await api.joinGroupLink(normalizedLink)
      return {
        link: normalizedLink,
        group,
        groupId,
        groupName: groupName || undefined,
        outcome: 'joined',
        response
      }
    } catch (err) {
      const zaloCode = this.getApiErrorCode(err)
      if (zaloCode === '178' || zaloCode === '240') {
        return {
          link: normalizedLink,
          group,
          groupId,
          groupName: groupName || undefined,
          outcome: zaloCode === '178' ? 'already_joined' : 'pending_approval',
          zaloCode,
          zaloMessage: this.getErrorMessage(err)
        }
      }
      throw err
    }
  }

  async forwardMessageToUsers(
    accountId: number,
    userIds: string[],
    message: ZaloOutgoingText
  ): Promise<ZaloForwardMessageResult> {
    return this.forwardMessage(accountId, userIds, ThreadType.User, message)
  }

  async forwardMessageToGroups(
    accountId: number,
    groupIds: string[],
    message: ZaloOutgoingText
  ): Promise<ZaloForwardMessageResult> {
    const normalizedGroupIds = groupIds
      .map(groupId => String(groupId || '').trim().replace(/^g/i, ''))
      .filter(Boolean)
    return this.forwardMessage(accountId, normalizedGroupIds, ThreadType.Group, message)
  }

  private async sendMessage(
    accountId: number,
    threadId: string,
    type: ThreadType,
    message: ZaloOutgoingText,
    attachments: string[] = [],
    campaignMedia = false,
    // Chỉ engine v2 truyền (số đo, V2, V3); bộ chạy cũ không truyền nên hàng rào chạy như trước (T10).
    mediaOptions?: CampaignMediaRunOptions
  ): Promise<ZaloMessageSendResult> {
    const api = await this.ensureApi(accountId)
    // Ảnh đuôi viết hoa (.JPG…) gửi bằng bản chép đuôi chữ thường để zca-js ghép chữ làm chú thích như .jpg (một tin, anh chốt
    // 07/12/2026); tệp chép xoá khi lời gọi zca-js xong, chưa gọi thì xoá khi thoát hàm.
    const photoTempPaths: string[] = []
    const safeAttachments = attachments.map(item => String(item || '').trim()).filter(Boolean)
      .map(item => zaloSendablePath(item, photoTempPaths)) as AttachmentSource[]
    let handedToZca = false
    const callZca = (payload: MessageContent): Promise<ZaloMessageSendResult> => {
      handedToZca = true
      const sending = api.sendMessage(payload, threadId, type)
      if (photoTempPaths.length > 0) {
        const cleanup = () => cleanupCampaignMediaTempFiles(photoTempPaths)
        void sending.then(cleanup, cleanup)
      }
      return sending
    }
    try {
      return await this.sendMessageWithZca(api, accountId, type, message, safeAttachments, campaignMedia, mediaOptions, callZca)
    } finally {
      if (!handedToZca) cleanupCampaignMediaTempFiles(photoTempPaths)
    }
  }

  private async sendMessageWithZca(
    api: API,
    accountId: number,
    type: ThreadType,
    message: ZaloOutgoingText,
    safeAttachments: AttachmentSource[],
    campaignMedia: boolean,
    mediaOptions: CampaignMediaRunOptions | undefined,
    callZca: (payload: MessageContent) => Promise<ZaloMessageSendResult>
  ): Promise<ZaloMessageSendResult> {
    const outgoing = typeof message === 'string'
      ? { msg: String(message || '') }
      : {
          msg: String(message?.msg || ''),
          ...(Array.isArray(message?.styles) && message.styles.length > 0
            ? { styles: message.styles }
            : {})
        }
    const payload: MessageContent = safeAttachments.length > 0
      ? { ...outgoing, attachments: safeAttachments }
      : outgoing
    const needsUploadCallback = safeAttachments.some(item => requiresZaloUploadCallback(String(item || '')))
    // Đọc lại tài khoản và mở listener tải tệp đều trước khi gọi Zalo: lỗi ở đây chắc chắn chưa gửi gì (zaloPreCallError).
    const account = await zaloPreCall(() => this.supabase.getAccountForZaloRuntime(accountId))
    if (!account || account.flatformType !== 'zalo') throw markZaloPreCallError(new Error('Không tìm thấy tài khoản Zalo'))
    const isWebRuntime = account.isZaloShowWeb === true
    if (isWebRuntime && safeAttachments.some(item => !isZaloWebSupportedAttachment(String(item || '')))) {
      throw new Error('Zalo Web hiện chỉ hỗ trợ ảnh JPG, JPEG, PNG, WEBP hoặc GIF')
    }

    // Realtime is intentionally excluded from Zalo Web. Image messages do not
    // need the upload callback listener and can use the captured HTTP API.
    if (isWebRuntime) {
      return this.withTimeout(
        callZca(payload),
        ZALO_MESSAGE_SEND_TIMEOUT_MS,
        `Gửi tin nhắn Zalo quá thời gian chờ (${Math.round(ZALO_MESSAGE_SEND_TIMEOUT_MS / 1000)} giây)`
      )
    }

    const execution = campaignMedia && safeAttachments.length > 0
      ? this.getCampaignMediaExecution(api)
      : null
    const listenerPromise = this.ensureZaloListenerReady(accountId, api, {
      refreshIfOlderThanMs: needsUploadCallback ? ZALO_LISTENER_REFRESH_AFTER_MS : undefined
    })

    if (needsUploadCallback) {
      await zaloPreCall(() => listenerPromise)
    } else {
      void listenerPromise.catch((err) => {
        console.warn('[ZaloRuntime] Failed to prepare Zalo listener for message send', {
          accountId,
          message: this.getErrorMessage(err)
        })
      })
    }

    const timeoutMs = needsUploadCallback
      ? ZALO_FILE_MESSAGE_SEND_TIMEOUT_MS
      : ZALO_MESSAGE_SEND_TIMEOUT_MS
    if (execution) {
      // zca-js request helpers retain ctx, and read its polyfill on each request.
      // Retain node-fetch/proxy options for proxy accounts; no global fetch swap.
      // A session may have been invalidated while account/listener preparation awaited.
      if (this.apiCache.get(accountId)?.api !== api) execution.stop()
      return execution.run(() => callZca(payload), timeoutMs, mediaOptions)
    }
    const targetLabel = type === ThreadType.Group ? 'group' : 'người dùng'
    return this.withTimeout(
      callZca(payload),
      timeoutMs,
      `Gửi tin nhắn Zalo đến ${targetLabel} quá thời gian chờ (${Math.round(timeoutMs / 1000)} giây)`,
      () => {
        if (needsUploadCallback) this.invalidateAccount(accountId)
      }
    )
  }

  private getCampaignMediaExecution(api: API): CampaignMediaExecution {
    let execution = this.campaignMediaExecutions.get(api)
    if (!execution) {
      const context = api.getContext()
      execution = new CampaignMediaExecution(context.options.polyfill as typeof fetch)
      context.options.polyfill = execution.fetch as typeof context.options.polyfill
      execution.trackUploadCallbacks(context.uploadCallbacks)
      this.campaignMediaExecutions.set(api, execution)
    }
    return execution
  }

  private async forwardMessage(
    accountId: number,
    threadIds: string[],
    type: ThreadType,
    message: ZaloOutgoingText
  ): Promise<ZaloForwardMessageResult> {
    const api = await this.ensureApi(accountId)
    if (type === ThreadType.User) this.warmCampaignEngagementListener(accountId, api)
    const safeThreadIds = threadIds.map(item => String(item || '').trim()).filter(Boolean)
    const text = (typeof message === 'string' ? message : message.msg).trim()
    if (safeThreadIds.length === 0) throw new ZaloApiError('Missing thread IDs')
    if (!text) throw new ZaloApiError('Missing message content')

    const timestamp = Date.now()
    const requestTargets = safeThreadIds.map((threadId, index) => ({
      threadId,
      clientId: timestamp + index
    }))
    const ownId = type === ThreadType.User ? String(api.getOwnId?.() || '').trim() : ''
    const skippedSelfResults: ZaloForwardMessageTargetResult[] = ownId
      ? requestTargets
          .filter(target => target.threadId === ownId)
          .map(target => ({
            threadId: target.threadId,
            ok: false,
            raw: {
              clientId: String(target.clientId),
              toUid: target.threadId,
              error_code: '114',
              error_message: 'Không thể chia sẻ tin nhắn Zalo cho chính tài khoản đang gửi'
            },
            errorCode: '114',
            errorMessage: 'Không thể chia sẻ tin nhắn Zalo cho chính tài khoản đang gửi'
          }))
      : []
    const sendTargets = ownId
      ? requestTargets.filter(target => target.threadId !== ownId)
      : requestTargets

    const targetLabel = type === ThreadType.Group ? 'group' : 'người dùng'
    const response = sendTargets.length > 0
      ? await this.withTimeout(
          this.forwardMessageRaw(api, sendTargets, type, message),
          ZALO_MESSAGE_SEND_TIMEOUT_MS,
          `Chia sẻ tin nhắn Zalo đến ${targetLabel} quá thời gian chờ (${Math.round(ZALO_MESSAGE_SEND_TIMEOUT_MS / 1000)} giây)`
        )
      : { success: [], fail: [], skipped: skippedSelfResults }
    const remoteResult = this.normalizeForwardMessageResult(sendTargets, type, response)
    if (skippedSelfResults.length === 0) return remoteResult

    const remainingRemoteResults = [...remoteResult.results]
    const results = requestTargets.map(target => {
      const skipped = skippedSelfResults.find(item => item.threadId === target.threadId)
      if (skipped) return skipped
      const resultIndex = remainingRemoteResults.findIndex(item => item.threadId === target.threadId)
      if (resultIndex >= 0) {
        const [result] = remainingRemoteResults.splice(resultIndex, 1)
        return result
      }
      return {
        threadId: target.threadId,
        ok: false,
        errorMessage: 'Không xác định được kết quả chia sẻ tin nhắn Zalo cho target này'
      }
    })

    return {
      response: {
        response,
        skipped: skippedSelfResults
      },
      results,
      successCount: results.filter(item => item.ok).length,
      failCount: results.filter(item => !item.ok).length
    }
  }

  private async forwardMessageRaw(
    api: API,
    targets: ZaloForwardMessageRequestTarget[],
    type: ThreadType,
    message: ZaloOutgoingText
  ): Promise<unknown> {
    const customApi = api as ZaloRawForwardMessageApi
    if (typeof customApi.akaForwardMessageBatch !== 'function') {
      api.custom<Promise<unknown>, ZaloRawForwardMessagePayload>('akaForwardMessageBatch', async ({ ctx, utils, props }) => {
        const isGroup = props.type === ThreadType.Group
        const serviceURL = utils.makeURL(`${api.zpwServiceMap.file[0]}/api/${isGroup ? 'group' : 'message'}/mforward`)
        const forwardTargets = props.targets.map(target => (
          isGroup
            ? { clientId: target.clientId, grid: target.threadId, ttl: 0 }
            : { clientId: target.clientId, toUid: target.threadId, ttl: 0 }
        ))
        const params = isGroup
          ? {
              grids: forwardTargets,
              ttl: 0,
              msgType: '1',
              totalIds: forwardTargets.length,
              msgInfo: JSON.stringify(buildZaloForwardMessageInfo(props.message))
            }
          : {
              toIds: forwardTargets,
              imei: ctx.imei,
              ttl: 0,
              msgType: '1',
              totalIds: forwardTargets.length,
              msgInfo: JSON.stringify(buildZaloForwardMessageInfo(props.message))
            }
        const encryptedParams = utils.encodeAES(JSON.stringify(params))
        if (!encryptedParams) throw new ZaloApiError('Failed to encrypt params')
        const response = await utils.request(serviceURL, {
          method: 'POST',
          body: new URLSearchParams({ params: encryptedParams })
        })
        return utils.resolve(response)
      })
    }

    const forwardBatch = customApi.akaForwardMessageBatch
    if (typeof forwardBatch !== 'function') {
      throw new Error('Không khởi tạo được API chia sẻ tin nhắn Zalo')
    }
    return forwardBatch({ targets, type, message })
  }

  private normalizeForwardMessageResult(
    targets: ZaloForwardMessageRequestTarget[],
    type: ThreadType,
    response: unknown
  ): ZaloForwardMessageResult {
    const responseRecord = normalizeRecord(response)
    const payload = responseRecord.data && typeof responseRecord.data === 'object'
      ? normalizeRecord(responseRecord.data)
      : responseRecord
    const successRows = Array.isArray(payload.success) ? payload.success.map(item => normalizeRecord(item)) : []
    const failRows = [
      ...(Array.isArray(payload.fail) ? payload.fail : []),
      ...(Array.isArray(payload.failed) ? payload.failed : [])
    ].map(item => normalizeRecord(item))
    const keyName = type === ThreadType.Group ? 'grid' : 'toUid'
    const targetByClientId = new Map(targets.map(target => [String(target.clientId), target]))
    const targetByThreadId = new Map(targets.map(target => [target.threadId, target]))
    const successByClientId = new Map<string, Record<string, unknown>>()
    const failByClientId = new Map<string, Record<string, unknown>>()
    const successByThreadId = new Map<string, Record<string, unknown>>()
    const failByThreadId = new Map<string, Record<string, unknown>>()

    for (const row of successRows) {
      const clientId = String(row.clientId || '').trim()
      const targetKey = String(row[keyName] || row.id || '').trim()
      const target = (clientId ? targetByClientId.get(clientId) : undefined)
        || (targetKey ? targetByThreadId.get(targetKey) : undefined)
      if (clientId && target) successByClientId.set(clientId, row)
      if (target) successByThreadId.set(target.threadId, row)
    }
    for (const row of failRows) {
      const clientId = String(row.clientId || '').trim()
      const targetKey = String(row[keyName] || row.id || '').trim()
      const target = (clientId ? targetByClientId.get(clientId) : undefined)
        || (targetKey ? targetByThreadId.get(targetKey) : undefined)
      if (clientId && target) failByClientId.set(clientId, row)
      if (target) failByThreadId.set(target.threadId, row)
    }

    const hasMappedRows = successByClientId.size > 0 || failByClientId.size > 0 || successByThreadId.size > 0 || failByThreadId.size > 0
    const allSucceededByCount = !hasMappedRows && successRows.length === targets.length && failRows.length === 0
    const allFailedByCount = !hasMappedRows && failRows.length === targets.length && successRows.length === 0
    const results = targets.map((target, index) => {
      const normalizedThreadId = target.threadId
      const targetClientId = String(target.clientId)
      const failRow = failByClientId.get(targetClientId) || failByThreadId.get(normalizedThreadId)
      if (failRow) {
        return {
          threadId: normalizedThreadId,
          ok: false,
          raw: failRow,
          errorCode: String(failRow.error_code || failRow.code || '').trim() || undefined,
          errorMessage: String(failRow.error_message || failRow.message || '').trim() || undefined
        }
      }
      const successRow = successByClientId.get(targetClientId) || successByThreadId.get(normalizedThreadId)
      if (successRow) {
        return {
          threadId: normalizedThreadId,
          ok: true,
          raw: successRow,
          engagementMapped: true
        }
      }
      if (allSucceededByCount) {
        return {
          threadId: normalizedThreadId,
          ok: true,
          raw: successRows[index] || {}
        }
      }
      if (allFailedByCount) {
        const failRowByCount = failRows[index] || failRows[0]
        return {
          threadId: normalizedThreadId,
          ok: false,
          raw: failRowByCount,
          errorCode: failRowByCount ? String(failRowByCount.error_code || failRowByCount.code || '').trim() || undefined : undefined,
          errorMessage: failRowByCount
            ? String(failRowByCount.error_message || failRowByCount.message || failRowByCount.error_code || '').trim() || undefined
            : undefined
        }
      }
      return {
        threadId: normalizedThreadId,
        ok: false,
        errorMessage: 'Không xác định được kết quả chia sẻ tin nhắn Zalo cho target này'
      }
    })

    return {
      response,
      results,
      successCount: results.filter(item => item.ok).length,
      failCount: results.filter(item => !item.ok).length
    }
  }

  async sendFriendRequestToUser(accountId: number, uid: string, message: string): Promise<unknown> {
    const api = await this.ensureApi(accountId)
    this.warmCampaignEngagementListener(accountId, api)
    return api.sendFriendRequest(String(message || ''), uid)
  }

  async undoFriendRequest(accountId: number, uid: string): Promise<unknown> {
    const api = await this.ensureApi(accountId)
    return api.undoFriendRequest(uid)
  }

  createCampaignLabelContext(accountId: number): CampaignLabelContext {
    const generation = this.cacheVersion
    const accountGeneration = this.getAccountCacheVersion(accountId)
    const webSessionActive = this.webRuntime.captureSessionGuard(accountId)
    let boundApi: API | undefined
    let invalidated = false
    const checkActive = (api?: API) => {
      if (invalidated || generation !== this.cacheVersion || accountGeneration !== this.getAccountCacheVersion(accountId) || !webSessionActive() ||
        (boundApi && ((api && api !== boundApi) ||
          (this.apiCache.get(accountId)?.api !== boundApi && !this.webRuntime.isCurrentApi(accountId, boundApi))))) {
        invalidated = true
        throw new Error('Phiên tag Zalo đã thay đổi; hãy thử lại trong lượt mới.')
      }
    }
    const context = new CampaignLabelContext(async () => {
      const api = await this.ensureApi(accountId)
      boundApi = api
      checkActive(api)
      return api.getLabels()
    }, checkActive)
    this.campaignLabelSessions.set(context, { accountId, checkActive })
    return context
  }

  async applyLabelToUser(accountId: number, uid: string, labelId: number | string, skipLabelIds: string[] = [], labelContext?: CampaignLabelContext): Promise<LabelData | ZaloLabelSkipResult> {
    const api = await this.ensureApi(accountId)
    const targetUid = String(uid || '').trim()
    if (!targetUid) throw new Error('UID Zalo không hợp lệ')
    const id = Number(labelId)
    if (!Number.isFinite(id) || id <= 0) throw new Error('Tag Zalo không hợp lệ')
    const context = labelContext ?? this.createCampaignLabelContext(accountId)
    const response = await context.current()
    const labels = structuredClone(response.labelData) as unknown as LabelData[]
    const skipped = findZaloExcludedLabels((await context.initial()).labelData, targetUid, skipLabelIds)
    const session = this.campaignLabelSessions.get(context)
    if (!session || session.accountId !== accountId) throw new Error('Context tag Zalo không thuộc tài khoản hiện tại.')
    session.checkActive(api)
    if (skipped) return skipped
    const label = labels.find(item => Number(item.id) === id)
    if (!label) throw new Error('Tag Zalo không tồn tại')

    let changed = false
    for (const item of labels) {
      const conversations = Array.isArray(item.conversations) ? item.conversations : []
      const isTargetLabel = Number(item.id) === id
      const hasTargetUid = conversations.includes(targetUid)

      if (isTargetLabel) {
        if (!Array.isArray(item.conversations)) item.conversations = conversations
        if (!hasTargetUid) {
          item.conversations = [...conversations, targetUid]
          changed = true
        }
        continue
      }

      if (hasTargetUid) {
        item.conversations = conversations.filter(conversationUid => conversationUid !== targetUid)
        changed = true
      } else if (!Array.isArray(item.conversations)) {
        item.conversations = conversations
      }
    }

    if (changed) {
      const updated = await api.updateLabels({ labelData: labels, version: response.version })
      session.checkActive(api)
      context.commit(updated)
    }
    return label
  }

  async changeUserAlias(accountId: number, uid: string, alias: string): Promise<unknown> {
    const api = await this.ensureApi(accountId)
    return api.changeFriendAlias(String(alias || ''), uid)
  }

  private async runLoginQr(account: AutoAccount, active: ActiveQrLogin): Promise<void> {
    let callbackCredentials: ZaloSessionCredentials | null = null
    // Mã proxy trả cho lệnh CONNECT khác 200 trong lượt quét này (proxy từ chối), để báo rõ thay câu của zca-js.
    const proxyConnect: { rejectedStatus: number | null } = { rejectedStatus: null }
    const cacheVersion = this.cacheVersion
    const isCurrentLogin = (): boolean => (
      !active.cancelRequested
      && this.activeQrLogins.get(account.id) === active
      && this.cacheVersion === cacheVersion
    )
    try {
      const zalo = await this.createZaloClient(account, {
        onProxyConnectRejected: statusCode => { proxyConnect.rejectedStatus = statusCode }
      })
      if (!isCurrentLogin()) return
      const api = await zalo.loginQR({
        userAgent: DEFAULT_ZALO_USER_AGENT,
        language: DEFAULT_LANGUAGE
      }, (event) => {
        callbackCredentials = this.handleQrCallback(account.id, event, active) || callbackCredentials
      })

      if (!isCurrentLogin()) return
      const credentials = this.getSessionCredentialsFromApi(api, callbackCredentials)

      const profile = await this.loadOwnProfile(api)
      if (!isCurrentLogin()) return
      if (this.validateQrCandidate) {
        try {
          await this.validateQrCandidate(account, profile.zaloUid)
        } catch (error) {
          throw new ZaloQrCandidateValidationError(this.getErrorMessage(error))
        }
      }
      if (!isCurrentLogin()) return
      const zaloAccount = await this.supabase.upsertZaloAccount(profile)
      if (!isCurrentLogin()) return
      const updated = await this.supabase.updateAccountZaloSession(account.id, {
        zaloAccountId: zaloAccount.id,
        qrOperationId: active.qrOperationId,
        claimToken: active.claimToken,
        session: credentials,
        verified: true,
        clearError: true
      }).catch(error => {
        // A rejected final commit must preserve the previous session and login status.
        throw new ZaloQrCandidateValidationError(this.getErrorMessage(error))
      })
      if (!isCurrentLogin()) return
      this.cacheApi(updated, api)

      this.publishLoginQrEvent({
        accountId: account.id,
        status: 'success',
        message: 'Đăng nhập Zalo thành công',
        displayName: updated.zaloDisplayName || profile.displayName || undefined,
        avatarUrl: updated.zaloAvatarUrl || profile.avatarUrl || undefined,
        zaloAccountId: zaloAccount.id,
        zaloUid: zaloAccount.zaloUid
      })
    } catch (err) {
      if (!isCurrentLogin() || active.expired) return
      this.logLoginQrFailure(account.id, err, proxyConnect.rejectedStatus)
      const message = proxyConnect.rejectedStatus !== null && !(err instanceof ZaloQrCandidateValidationError)
        ? zaloQrProxyRejectedMessage(proxyConnect.rejectedStatus)
        : this.getErrorMessage(err)
      // Candidate validation happens after Zalo reveals the identity but before
      // any session/identity write. A conflict or Chat API outage must not
      // downgrade or overwrite the account's previously stored local session.
      if (!(err instanceof ZaloQrCandidateValidationError)) {
        await this.supabase.markAccountZaloSessionCheck(
          account.id,
          { ok: false, error: message },
          false
        ).catch(() => {})
      }
      this.publishLoginQrEvent({
        accountId: account.id,
        status: 'error',
        message
      })
    } finally {
      if (this.activeQrLogins.get(account.id) === active) {
        this.activeQrLogins.delete(account.id)
      }
    }
  }

  private handleQrCallback(
    accountId: number,
    event: LoginQRCallbackEvent,
    active: ActiveQrLogin
  ): ZaloSessionCredentials | null {
    if (active.cancelRequested || this.activeQrLogins.get(accountId) !== active) {
      if (event.actions && 'abort' in event.actions) {
        try { event.actions.abort() } catch {}
      }
      return null
    }
    if (event.actions && 'abort' in event.actions) {
      active.abort = event.actions.abort
      if (active.cancelRequested) {
        try { event.actions.abort() } catch {}
        return null
      }
    }

    switch (event.type) {
      case LoginQRCallbackEventType.QRCodeGenerated:
        this.publishLoginQrEvent({
          accountId,
          status: 'qr',
          message: 'Quét mã QR bằng ứng dụng Zalo',
          qrImage: this.normalizeQrImage(event.data.image)
        })
        return null
      case LoginQRCallbackEventType.QRCodeExpired:
        active.expired = true
        active.cancelRequested = true
        this.publishLoginQrEvent({
          accountId,
          status: 'expired',
          message: 'Mã QR đã hết hạn. Vui lòng đăng nhập lại nếu cần.'
        })
        try { event.actions.abort() } catch {}
        return null
      case LoginQRCallbackEventType.QRCodeScanned:
        this.publishLoginQrEvent({
          accountId,
          status: 'scanned',
          message: 'Đã quét QR, vui lòng xác nhận trên điện thoại',
          displayName: event.data.display_name,
          avatarUrl: event.data.avatar
        })
        return null
      case LoginQRCallbackEventType.QRCodeDeclined:
        active.cancelRequested = true
        this.publishLoginQrEvent({
          accountId,
          status: 'declined',
          message: 'Bạn đã từ chối đăng nhập Zalo'
        })
        try { event.actions.abort() } catch {}
        return null
      case LoginQRCallbackEventType.GotLoginInfo:
        return {
          cookie: event.data.cookie,
          imei: event.data.imei,
          userAgent: event.data.userAgent,
          language: DEFAULT_LANGUAGE
        }
      default:
        return null
    }
  }

  private cacheApi(account: AutoAccount, api: API, lastError: string | null = null): void {
    const previous = this.apiCache.get(account.id)?.api
    if (previous && previous !== api) this.campaignMediaExecutions.get(previous)?.stop()
    this.apiCache.set(account.id, {
      accountId: account.id,
      api,
      proxyId: account.proxyId ?? null,
      sessionUpdatedAt: account.zaloSessionUpdatedAt ?? null,
      lastVerifiedAt: account.zaloSessionLastVerifiedAt ?? null,
      lastError
    })
  }

  private isCachedApiFresh(cached: CachedZaloApi, account: AutoAccount): boolean {
    return cached.proxyId === (account.proxyId ?? null)
      && cached.sessionUpdatedAt === (account.zaloSessionUpdatedAt ?? null)
  }

  private updateCachedVerification(account: AutoAccount): void {
    const cached = this.apiCache.get(account.id)
    if (!cached || !this.isCachedApiFresh(cached, account)) return
    cached.lastVerifiedAt = account.zaloSessionLastVerifiedAt ?? new Date().toISOString()
    cached.lastError = null
  }

  private getAccountCacheVersion(accountId: number): number {
    return this.accountCacheVersions.get(accountId) ?? 0
  }

  /** Bộ nghe dùng chung cho hai tính năng tuỳ chọn, mỗi bên một công tắc riêng: theo dõi tương tác (V339) và đồng bộ trạng thái tin nhắn. */
  private optionalTrackingWantsListener(): boolean {
    return campaignEngagementEnabled() || zaloMessageStatusSyncEnabled()
  }

  private warmCampaignEngagementListener(accountId: number, api: API): void {
    if (this.apiCache.get(accountId)?.api !== api || !this.optionalTrackingWantsListener()) return
    const state=this.listenerStates.get(accountId)
    if (state?.api===api && state.ready && state.status==='running') return
    const previous=this.engagementListenerAttempts.get(api)
    if (previous?.pending || (previous && Date.now()<previous.retryAt)) return
    const attempt={ pending:true,retryAt:0 }
    this.engagementListenerAttempts.set(api,attempt)
    // A listener for optional tracking cannot hold the outgoing action. Existing
    // media/upload waits still use ensureZaloListenerReady directly.
    void Promise.resolve().then(async () => {
      if (this.apiCache.get(accountId)?.api===api && this.optionalTrackingWantsListener()) await this.ensureZaloListenerReady(accountId,api)
    }).catch(() => {
      attempt.retryAt=Date.now()+60_000
      console.warn('[ZaloEngagement] Shared listener unavailable', { accountId })
    }).finally(() => { attempt.pending=false })
  }

  private async ensureZaloListenerReady(
    accountId: number,
    api: API,
    options: { refreshIfOlderThanMs?: number } = {}
  ): Promise<void> {
    let state = this.listenerStates.get(accountId)
    if (state && state.api !== api) {
      this.stopZaloListener(accountId)
      state = undefined
    }

    const now = Date.now()
    if (
      state
      && !state.ready
      && (
        state.status === 'disconnected'
        || (state.status === 'error' && state.lastEventAt && now - state.lastEventAt < 5_000)
      )
    ) {
      if (state.startPromise) return state.startPromise
      return this.waitForZaloListenerReady(accountId, state, ZALO_LISTENER_READY_TIMEOUT_MS)
    }

    if (state?.status === 'error' && !state.ready) {
      this.stopZaloListener(accountId)
      state = undefined
    }

    if (
      state?.status === 'running'
      && state.ready
      && (!options.refreshIfOlderThanMs || !state.readyAt || now - state.readyAt <= options.refreshIfOlderThanMs)
    ) {
      return
    }

    if (
      state?.status === 'running'
      && state.ready
      && options.refreshIfOlderThanMs
      && state.readyAt
      && now - state.readyAt > options.refreshIfOlderThanMs
    ) {
      this.stopZaloListener(accountId)
      state = undefined
    }

    if (!state) {
      state = {
        accountId,
        api,
        status: 'idle',
        ready: false,
        handlersAttached: false,
        lastError: null
      }
      this.listenerStates.set(accountId, state)
    }

    this.attachZaloListenerHandlers(state)

    if (state.startPromise) return state.startPromise

    let promise!: Promise<void>
    promise = (async () => {
      state.status = 'starting'
      state.ready = false
      state.lastEventAt = Date.now()
      this.emitZaloListenerStatus(state)
      try {
        startZaloListenerGuarded(api.listener, { retryOnClose: true })
      } catch (err) {
        if (this.isZaloListenerAlreadyStartedError(err)) {
          await this.waitForZaloListenerReady(accountId, state, ZALO_LISTENER_READY_TIMEOUT_MS)
          return
        }
        state.status = 'error'
        state.ready = false
        state.lastError = this.getErrorMessage(err)
        state.lastEventAt = Date.now()
        this.emitZaloListenerStatus(state)
        throw err
      }

      await this.waitForZaloListenerReady(accountId, state, ZALO_LISTENER_READY_TIMEOUT_MS)
    })().finally(() => {
      if (state?.startPromise === promise) {
        state.startPromise = undefined
      }
    })

    state.startPromise = promise
    return promise
  }

  private notifyRealtimeSubscribers(
    accountId: number,
    invoke: (handlers: ZaloRealtimeListenerHandlers) => unknown,
    context: string
  ): void {
    const state = this.listenerStates.get(accountId)
    if (state) {
      const ownUid = String(state.api.getOwnId() || '') // cached SDK identity; no Zalo request
      const receive = (type: string, value: unknown): void => receiveCampaignEngagement(type, value, accountId, ownUid)
      try { invoke({
        message: value => receive('message', value), reaction: value => receive('reaction', value),
        friendEvent: value => receive('friend_event', value),
        seenMessages: value => receive('seen_messages', value),
        deliveredMessages: value => receive('delivered_messages', value),
        oldMessages: (values, type) => { for (const value of (Array.isArray(values) ? values : [])) receive('message', { ...value, type }) },
        oldReactions: (values, isGroup) => { for (const value of (Array.isArray(values) ? values : [])) receive('reaction', { ...value, isGroup }) }
      }) } catch { console.warn('[ZaloEngagement] Event metadata unavailable', { accountId }) }
      // Đồng bộ trạng thái tin nhắn Zalo: lượt đọc riêng, độc lập với theo dõi tương tác ở trên (công tắc, bộ đệm và lỗi riêng).
      // Đang tắt thì bỏ qua ngay, không tạo gì cho từng sự kiện.
      if (zaloMessageStatusSyncEnabled()) {
        const receiveStatus = (type: string, value: unknown): void => receiveZaloMessageStatus(type, value, accountId, ownUid)
        try { invoke({
          message: value => receiveStatus('message', value), reaction: value => receiveStatus('reaction', value),
          friendEvent: value => receiveStatus('friend_event', value),
          seenMessages: value => receiveStatus('seen_messages', value),
          deliveredMessages: value => receiveStatus('delivered_messages', value),
          oldMessages: (values, type) => { for (const value of (Array.isArray(values) ? values : [])) receiveStatus('message', { ...value, type }) },
          oldReactions: (values, isGroup) => { for (const value of (Array.isArray(values) ? values : [])) receiveStatus('reaction', { ...value, isGroup }) }
        }) } catch { console.warn('[ZaloMessageStatus] Event metadata unavailable', { accountId }) }
      }
    }
    const subscribers = this.realtimeListenerSubscribers.get(accountId)
    if (!subscribers || subscribers.size === 0) return

    for (const handlers of Array.from(subscribers)) {
      try {
        void Promise.resolve(invoke(handlers)).catch((err) => {
          console.warn(`[ZaloRuntime] Realtime listener subscriber failed (${context})`, {
            accountId,
            message: this.getErrorMessage(err)
          })
        })
      } catch (err) {
        console.warn(`[ZaloRuntime] Realtime listener subscriber failed (${context})`, {
          accountId,
          message: this.getErrorMessage(err)
        })
      }
    }
  }

  private emitZaloListenerStatus(state: ZaloListenerState, extra: Partial<ZaloListenerStatusEvent> = {}): void {
    // Each listener instance owns its baseline. Recovery clears it, and a new
    // session cannot inherit the previous listener's warning suppression.
    try {
      if (state.lastError) {
        const signature = JSON.stringify([state.status, state.lastError, extra.code, extra.reason])
        if (state.accountLogWarning !== signature) {
          state.accountLogWarning = signature
          recordAccountWarning(state.accountId, state.lastError, {
            runtime_state: state.status, close_code: extra.code, reason: extra.reason
          })
        }
      } else state.accountLogWarning = undefined
    } catch { /* diagnostic metadata cannot interrupt listener delivery */ }
    this.notifyRealtimeSubscribers(
      state.accountId,
      (handlers) => handlers.status?.({
        accountId: state.accountId,
        status: state.status,
        ready: state.ready,
        error: state.lastError,
        ...extra
      }),
      'status'
    )
  }

  private attachZaloListenerHandlers(state: ZaloListenerState): void {
    if (state.handlersAttached) return
    state.handlersAttached = true

    const { accountId, api } = state
    api.listener.on('connected', () => {
      const current = this.listenerStates.get(accountId)
      if (current !== state) return
      const changed = state.status !== 'starting' || state.ready
      state.status = 'starting'
      state.ready = false
      state.lastEventAt = Date.now()
      if (changed) this.emitZaloListenerStatus(state)
    })
    api.listener.on('cipher_key', () => {
      const current = this.listenerStates.get(accountId)
      if (current !== state) return
      const changed = state.status !== 'running' || !state.ready
      state.status = 'running'
      state.ready = true
      state.readyAt = Date.now()
      state.lastEventAt = state.readyAt
      state.lastError = null
      // A cipher refresh may recover an error while status/ready are unchanged,
      // in which case no status event below is emitted to reset the baseline.
      state.accountLogWarning = undefined
      if (changed) this.emitZaloListenerStatus(state)
    })
    api.listener.on('disconnected', (code, reason) => {
      const current = this.listenerStates.get(accountId)
      if (current !== state) return
      state.status = 'disconnected'
      state.ready = false
      state.lastEventAt = Date.now()
      state.lastError = `Listener Zalo bị ngắt (${code}${reason ? `: ${reason}` : ''})`
      // V3: "file_done" gửi lúc kết nối nghe đang đóng sẽ mất; lượt gửi tệp của engine đang chờ nó (chưa gửi gì) dừng ngay, báo chưa gửi.
      this.campaignMediaExecutions.get(api)?.noteListenerClosed()
      this.emitZaloListenerStatus(state, { code, reason })
    })
    api.listener.on('closed', (code, reason) => {
      const current = this.listenerStates.get(accountId)
      if (current !== state) return
      state.status = 'closed'
      state.ready = false
      state.lastEventAt = Date.now()
      state.lastError = `Listener Zalo đã đóng (${code}${reason ? `: ${reason}` : ''})`
      this.emitZaloListenerStatus(state, { code, reason })
    })
    api.listener.on('error', (err) => {
      const current = this.listenerStates.get(accountId)
      if (current !== state) return
      state.lastError = this.getErrorMessage(err)
      state.lastEventAt = Date.now()
      if (!state.ready) {
        state.status = 'error'
      }
      this.emitZaloListenerStatus(state)
    })
    api.listener.on('group_event', (event) => {
      const current = this.listenerStates.get(accountId)
      if (current !== state) return
      this.notifyRealtimeSubscribers(accountId, handlers => handlers.groupEvent?.(event), 'group_event')
    })
    api.listener.on('typing', (payload) => {
      if (this.listenerStates.get(accountId) !== state) return
      this.notifyRealtimeSubscribers(accountId, handlers => handlers.typing?.(payload), 'typing')
    })
    api.listener.on('message', (message) => {
      const current = this.listenerStates.get(accountId)
      if (current !== state) return
      this.notifyRealtimeSubscribers(accountId, handlers => handlers.message?.(message), 'message')
    })
    api.listener.on('old_messages', (messages, type) => {
      if (this.listenerStates.get(accountId) !== state) return
      this.notifyRealtimeSubscribers(
        accountId,
        handlers => handlers.oldMessages?.(messages, type),
        'old_messages'
      )
    })
    api.listener.on('reaction', (reaction) => {
      const current = this.listenerStates.get(accountId)
      if (current !== state) return
      this.notifyRealtimeSubscribers(accountId, handlers => handlers.reaction?.(reaction), 'reaction')
    })
    api.listener.on('old_reactions', (reactions, isGroup) => {
      if (this.listenerStates.get(accountId) !== state) return
      this.notifyRealtimeSubscribers(
        accountId,
        handlers => handlers.oldReactions?.(reactions, isGroup),
        'old_reactions'
      )
    })
    api.listener.on('undo', (payload) => {
      if (this.listenerStates.get(accountId) !== state) return
      this.notifyRealtimeSubscribers(accountId, handlers => handlers.undo?.(payload), 'undo')
    })
    api.listener.on('friend_event', (payload) => {
      if (this.listenerStates.get(accountId) !== state) return
      this.notifyRealtimeSubscribers(
        accountId,
        handlers => handlers.friendEvent?.(payload),
        'friend_event'
      )
    })
    api.listener.on('seen_messages', (payload) => {
      if (this.listenerStates.get(accountId) !== state) return
      this.notifyRealtimeSubscribers(
        accountId,
        handlers => handlers.seenMessages?.(payload),
        'seen_messages'
      )
    })
    api.listener.on('delivered_messages', (payload) => {
      if (this.listenerStates.get(accountId) !== state) return
      this.notifyRealtimeSubscribers(
        accountId,
        handlers => handlers.deliveredMessages?.(payload),
        'delivered_messages'
      )
    })
    api.listener.on('upload_attachment', (payload) => {
      if (this.listenerStates.get(accountId) !== state) return
      // V2: zca-js bỏ "file_done" đến trước khi nó đăng ký chờ; hàng rào giữ lại cho lần chờ cùng fileId (chỉ lượt của engine dùng).
      this.campaignMediaExecutions.get(api)?.recordFileDone(payload as { fileUrl?: unknown; fileId?: unknown })
      this.notifyRealtimeSubscribers(
        accountId,
        handlers => handlers.uploadAttachment?.(payload),
        'upload_attachment'
      )
    })
  }

  private async waitForZaloListenerReady(
    accountId: number,
    state: ZaloListenerState,
    timeoutMs: number
  ): Promise<void> {
    if (state.status === 'running' && state.ready) return

    await new Promise<void>((resolve, reject) => {
      let settled = false
      let interval: ReturnType<typeof setInterval> | undefined
      let timeout: ReturnType<typeof setTimeout> | undefined

      const finish = (err?: Error) => {
        if (settled) return
        settled = true
        if (interval) clearInterval(interval)
        if (timeout) clearTimeout(timeout)
        if (err) reject(err)
        else resolve()
      }

      const check = () => {
        const current = this.listenerStates.get(accountId)
        if (current !== state) {
          finish(new Error('Listener Zalo đã được reset trong lúc khởi động'))
          return
        }
        if (state.status === 'running' && state.ready) {
          finish()
          return
        }
        if (state.status === 'closed') {
          finish(new Error(state.lastError || 'Listener Zalo đã đóng trước khi sẵn sàng'))
        }
      }

      interval = setInterval(check, 100)
      timeout = setTimeout(() => {
        finish(new Error(`Listener Zalo chưa sẵn sàng sau ${Math.round(timeoutMs / 1000)} giây`))
      }, timeoutMs)
      check()
    })
  }

  private stopZaloListener(accountId: number): void {
    const state = this.listenerStates.get(accountId)
    if (!state) return
    this.listenerStates.delete(accountId)
    state.status = 'stopped'
    state.ready = false
    state.startPromise = undefined
    try {
      // Dừng hẳn: chặn cả lần nối lại zca-js đã hẹn (xem zaloListenerStopGuard.ts), không để lại kết nối "ma".
      stopZaloListenerGuarded(state.api.listener)
    } catch (err) {
      console.warn('[ZaloRuntime] Failed to stop Zalo listener', {
        accountId,
        message: this.getErrorMessage(err)
      })
    }
  }

  private stopAllZaloListeners(): void {
    for (const accountId of Array.from(this.listenerStates.keys())) {
      this.stopZaloListener(accountId)
    }
  }

  private async withTimeout<T>(
    operation: Promise<T>,
    timeoutMs: number,
    timeoutMessage: string,
    onTimeout?: () => void
  ): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      let settled = false
      const timeout = setTimeout(() => {
        if (settled) return
        settled = true
        try { onTimeout?.() } catch {}
        reject(new Error(timeoutMessage))
      }, timeoutMs)

      operation.then(
        (value) => {
          if (settled) return
          settled = true
          clearTimeout(timeout)
          resolve(value)
        },
        (err) => {
          if (settled) return
          settled = true
          clearTimeout(timeout)
          reject(err)
        }
      )
    })
  }

  private isZaloListenerAlreadyStartedError(err: unknown): boolean {
    return this.getErrorMessage(err).toLowerCase().includes('already started')
  }

  private async verifyAccountSession(accountId: number): Promise<VerifiedZaloSession> {
    const inflight = this.verifyInflight.get(accountId)
    if (inflight) return inflight

    const cacheVersion = this.cacheVersion
    const accountVersion = this.getAccountCacheVersion(accountId)
    let promise!: Promise<VerifiedZaloSession>
    promise = this.verifyAccountSessionOnce(accountId, cacheVersion, accountVersion)
      .finally(() => {
        if (this.verifyInflight.get(accountId) === promise) {
          this.verifyInflight.delete(accountId)
        }
      })

    this.verifyInflight.set(accountId, promise)
    return promise
  }

  private async settleExhaustedStoredSession(
    account: AutoAccount,
    expectedSessionUpdatedAt: string | null | undefined,
    verificationError: unknown
  ): Promise<AutoAccount | null> {
    if (this.isLoginQrActive(account.id)) return null
    const message = this.getErrorMessage(verificationError)

    // This runtime service is shared by Desktop QR and the legacy Server
    // process. Server credentials keep their previous retryable behavior. A
    // local credential is deleted only for a definitive authentication error;
    // network/Zalo outages must not force the user to scan QR again.
    if (account.isZaloServer || !this.isDefinitivelyInvalidStoredSessionError(verificationError)) {
      this.invalidateAccount(account.id)
      const updated = await this.supabase.markAccountZaloSessionCheck(
        account.id,
        { ok: false, error: message },
        false
      )
      console.warn('[ZaloRuntime] Stored Zalo session could not be verified and was retained', {
        accountId: account.id,
        runtimeTarget: account.isZaloServer ? 'server' : 'desktop',
        message
      })
      return updated
    }

    const cleared = await this.supabase.clearInvalidLocalZaloSession(
      account.id,
      expectedSessionUpdatedAt ?? null,
      message
    )
    if (!cleared) return null
    this.invalidateAccount(account.id)
    try { this.emitAccountStatusUpdated?.(account.id) } catch {}
    console.warn('[ZaloRuntime] Stored local Zalo session failed all verification attempts and was cleared', {
      accountId: account.id,
      message
    })
    return cleared
  }

  private isDefinitivelyInvalidStoredSessionError(error: unknown): boolean {
    const message = this.getErrorMessage(error).trim().toLowerCase()
    if (!message) return false

    const transientPatterns = [
      'fetch failed',
      'network',
      'timeout',
      'timed out',
      'econn',
      'enotfound',
      'eai_again',
      'socket hang up',
      'failed to fetch login info',
      'failed to fetch server info',
      'request failed with status code 429'
    ]
    if (
      transientPatterns.some(pattern => message.includes(pattern)) ||
      /request failed with status code 5\d{2}\b/.test(message)
    ) return false

    return [
      'missing required params',
      'cookie is not available',
      'user agent is not available',
      'đăng nhập thất bại',
      'khởi tạo ngữ cảnh thất bại',
      'không xác thực được session zalo',
      'invalid session',
      'session expired',
      'session is expired',
      'cookie expired',
      'not logged in',
      'login required',
      'unauthorized',
      'forbidden',
      'phiên đăng nhập không hợp lệ',
      'phiên đăng nhập đã hết hạn',
      'session zalo không còn hiệu lực'
    ].some(pattern => message.includes(pattern))
  }

  private assertQrRuntimeGeneration(
    accountId: number,
    cacheVersion: number,
    accountVersion: number
  ): void {
    if (
      this.cacheVersion !== cacheVersion
      || this.getAccountCacheVersion(accountId) !== accountVersion
    ) {
      throw new Error('Runtime Zalo QR đã được reset trong lúc xác thực phiên')
    }
  }

  private async verifyAccountSessionOnce(
    accountId: number,
    cacheVersion: number,
    accountVersion: number
  ): Promise<VerifiedZaloSession> {
    try {
      const api = await this.ensureApi(accountId)
      this.assertQrRuntimeGeneration(accountId, cacheVersion, accountVersion)
      const accountInfo = await this.verifyAuthenticatedApi(api)
      this.assertQrRuntimeGeneration(accountId, cacheVersion, accountVersion)
      return { api, accountInfo }
    } catch (firstErr) {
      this.assertQrRuntimeGeneration(accountId, cacheVersion, accountVersion)
      console.warn('[ZaloRuntime] Zalo API verification failed, retrying with a fresh session login', {
        accountId,
        message: this.getErrorMessage(firstErr)
      })
      this.clearQrAccountRuntimeCache(accountId)
      const retryApi = await this.ensureApi(accountId)
      this.assertQrRuntimeGeneration(accountId, cacheVersion, accountVersion)
      const accountInfo = await this.verifyAuthenticatedApi(retryApi)
      this.assertQrRuntimeGeneration(accountId, cacheVersion, accountVersion)
      return { api: retryApi, accountInfo }
    }
  }

  private async verifyAuthenticatedApi(api: API): Promise<VerifiedZaloSession['accountInfo']> {
    const info = await api.fetchAccountInfo()
    if (!info || typeof info !== 'object' || !('profile' in info)) {
      throw new Error('Không xác thực được session Zalo')
    }
    return info
  }

  private async loginWithSession(account: AutoAccount, session: ZaloSessionCredentials): Promise<API> {
    const zalo = await this.createZaloClient(account)
    return zalo.login(session as Credentials)
  }

  private async createZaloClient(
    account: AutoAccount,
    hooks: { onProxyConnectRejected?: (statusCode: number) => void } = {}
  ): Promise<Zalo> {
    const proxy = account.proxyId ? await this.getProxyById(account.proxyId) : null
    // Tài khoản có gắn proxy mà không đọc được proxy: dừng, không âm thầm chạy bằng IP của máy (V511).
    if (account.proxyId && !proxy) throw new Error(MISSING_ACCOUNT_PROXY_MESSAGE)
    const agent = proxy && proxy.isActive !== false
      ? await this.createProxyAgent(proxy)
      : undefined
    const options: Partial<ZaloOptions> = {
      selfListen: true,
      checkUpdate: false,
      logging: false,
      imageMetadataGetter: getZaloImageMetadata
    }

    if (agent) {
      if (hooks.onProxyConnectRejected) observeProxyConnectRejections(agent, hooks.onProxyConnectRejected)
      options.agent = agent
      options.polyfill = await this.loadFetchPolyfillWithSetCookieSupport()
    }

    return new Zalo(options)
  }

  private async getGroupInfoLegacy(api: API, groupId: string): Promise<Record<string, unknown>> {
    const customApi = api as API & {
      akaGetGroupInfoLegacy?: (payload: { groupId: string }) => Promise<unknown>
    }

    if (typeof customApi.akaGetGroupInfoLegacy !== 'function') {
      api.custom<Promise<unknown>, { groupId: string }>('akaGetGroupInfoLegacy', async ({ ctx, utils, props }) => {
        const serviceURL = utils.makeURL(`${api.zpwServiceMap.group[0]}/api/group/getmg`)
        const params = {
          grids: [props.groupId],
          avatar_size: 120,
          member_avatar_size: 120,
          imei: ctx.imei
        }
        const encryptedParams = utils.encodeAES(JSON.stringify(params))
        if (!encryptedParams) throw new ZaloApiError('Không chuẩn bị được yêu cầu lấy thông tin group Zalo')
        const response = await utils.request(serviceURL, {
          method: 'POST',
          body: new URLSearchParams({ params: encryptedParams })
        })
        return utils.resolve(response)
      })
    }

    const requestLegacyGetmg = customApi.akaGetGroupInfoLegacy
    if (typeof requestLegacyGetmg !== 'function') {
      throw new Error('Không khởi tạo được tác vụ lấy thông tin group Zalo')
    }
    return normalizeRecord(await requestLegacyGetmg({ groupId }))
  }

  private async getGroupMembersInfoBatch(
    api: API,
    memberIds: string[]
  ): Promise<Record<string, Record<string, unknown>>> {
    const customApi = api as API & {
      akaGetGroupMembersInfoPost?: (payload: { memberIds: string[] }) => Promise<unknown>
    }

    if (typeof customApi.akaGetGroupMembersInfoPost !== 'function') {
      api.custom<Promise<unknown>, { memberIds: string[] }>('akaGetGroupMembersInfoPost', async ({ utils, props }) => {
        const serviceURL = utils.makeURL(`${api.zpwServiceMap.profile[0]}/api/social/group/members`)
        const params = {
          friend_pversion_map: props.memberIds.map(id => id.endsWith('_0') ? id : `${id}_0`)
        }
        const encryptedParams = utils.encodeAES(JSON.stringify(params))
        if (!encryptedParams) throw new ZaloApiError('Failed to encrypt group member profile params')
        const response = await utils.request(serviceURL, {
          method: 'POST',
          body: new URLSearchParams({ params: encryptedParams })
        })
        return utils.resolve(response)
      })
    }

    const requestMemberProfiles = customApi.akaGetGroupMembersInfoPost
    if (typeof requestMemberProfiles !== 'function') {
      throw new Error('Không khởi tạo được API lấy thông tin thành viên Zalo')
    }
    const response = normalizeRecord(await requestMemberProfiles({ memberIds }))
    return Object.fromEntries(
      Object.entries(normalizeRecord(response.profiles))
        .map(([uid, profile]) => [uid, normalizeRecord(profile)])
    )
  }

  private async collectGroupLinkMemberPages(
    api: API,
    link: string,
    loadPage: (memberPage: number) => Promise<Record<string, unknown>>
  ): Promise<ZaloGroupMembersResult> {
    const rawMembers: Record<string, unknown>[] = []
    const seenUids = new Set<string>()
    let group: Record<string, unknown> = {}

    for (let memberPage = 1; memberPage <= ZALO_GROUP_LINK_MAX_MEMBER_PAGES; memberPage += 1) {
      const pageGroup = normalizeRecord(await loadPage(memberPage))
      group = mergeGroupLinkPage(group, pageGroup)

      const pageMembers = this.getCurrentMembersFromGroupLinkPage(pageGroup)
      let newUidCount = 0
      for (const member of pageMembers) {
        const uid = normalizeZaloMemberId(member.id)
        if (!uid || seenUids.has(uid)) continue
        seenUids.add(uid)
        rawMembers.push(member)
        newUidCount += 1
      }

      if (newUidCount === 0) break
    }

    group.currentMems = rawMembers
    if (!group.link) group.link = link
    const zaloGroupId = normalizeZaloGroupId(group.groupId)
    const members = rawMembers
      .map(member => this.mapZaloGroupMember(zaloGroupId, group, member, 'link'))
      .filter((member): member is ZaloGroupMemberInfo => !!member.zaloUid)

    return { group, members }
  }

  private async getGroupMembersByLinkWithProxy(
    api: API,
    link: string,
    proxyUrl: string
  ): Promise<ZaloGroupMembersResult> {
    const collected = await this.collectGroupLinkMemberPages(api, link, async (memberPage) => (
      this.getGroupLinkInfoWithProxyPage(api, link, memberPage, proxyUrl)
    ))
    return { ...collected, usedProxy: true }
  }

  private async getGroupLinkInfoWithProxyPage(
    api: API,
    link: string,
    memberPage: number,
    proxyUrl: string
  ): Promise<Record<string, unknown>> {
    const customApi = api as API & {
      akaGetGroupLinkInfoWithProxy?: (payload: {
        link: string
        memberPage: number
        proxyUrl: string
      }) => Promise<unknown>
    }

    if (typeof customApi.akaGetGroupLinkInfoWithProxy !== 'function') {
      api.custom<Promise<unknown>, { link: string; memberPage: number; proxyUrl: string }>(
        'akaGetGroupLinkInfoWithProxy',
        async ({ ctx, utils, props }) => {
          const serviceURL = utils.makeURL(`${api.zpwServiceMap.group[0]}/api/group/link/ginfo`)
          const encryptedParams = utils.encodeAES(JSON.stringify({
            link: props.link,
            avatar_size: 120,
            member_avatar_size: 120,
            mpage: props.memberPage
          }))
          if (!encryptedParams) throw new ZaloApiError('Không chuẩn bị được yêu cầu lấy thông tin link group Zalo')

          const url = utils.makeURL(serviceURL, { params: encryptedParams })
          const [{ default: nodeFetch }, proxyAgentMod] = await Promise.all([
            import('node-fetch'),
            import('proxy-agent')
          ])
          const agent = new proxyAgentMod.ProxyAgent({ getProxyForUrl: () => props.proxyUrl })
          const origin = new URL(url).origin
          const response = await nodeFetch(url, {
            method: 'GET',
            agent,
            headers: {
              Accept: 'application/json, text/plain, */*',
              'Accept-Encoding': 'gzip, deflate, br, zstd',
              'Accept-Language': 'en-US,en;q=0.9',
              'content-type': 'application/x-www-form-urlencoded',
              Cookie: await ctx.cookie.getCookieString(origin),
              Origin: 'https://chat.zalo.me',
              Referer: 'https://chat.zalo.me/',
              'User-Agent': ctx.userAgent
            }
          })
          return utils.resolve(response as unknown as Response)
        }
      )
    }

    const requestGinfoWithProxy = customApi.akaGetGroupLinkInfoWithProxy
    if (typeof requestGinfoWithProxy !== 'function') {
      throw new Error('Không khởi tạo được tác vụ lấy thông tin link group Zalo qua proxy')
    }
    return normalizeRecord(await requestGinfoWithProxy({ link, memberPage, proxyUrl }))
  }

  private getCurrentMembersFromGroupLinkPage(group: Record<string, unknown>): Record<string, unknown>[] {
    const members = Array.isArray(group.currentMems) ? group.currentMems : []
    return members
      .filter((item): item is Record<string, unknown> => !!item && typeof item === 'object' && !Array.isArray(item))
      .map(member => normalizeRecord(member))
  }

  private async getGroupLinkGinfoProxyUrl(): Promise<string | null> {
    const rawValue = await this.supabase
      .getSystemSettingValue(ZALO_GROUP_LINK_GINFO_PROXY_SETTING_KEY)
      .catch(() => '')
    return normalizeProxyUrl(rawValue)
  }

  private mapZaloGroupMember(
    zaloGroupId: string,
    group: Record<string, unknown>,
    rawMember: Record<string, unknown>,
    source: 'profile' | 'link'
  ): ZaloGroupMemberInfo {
    // Global ID trong hồ sơ thành viên nhóm là của chính nick đang xem: không lấy (xem zaloGroupMemberMapping.ts).
    return mapZaloGroupMemberProfile(zaloGroupId, group, rawMember, source)
  }

  private async loadFetchPolyfillWithSetCookieSupport(): Promise<typeof globalThis.fetch> {
    const mod = await import('node-fetch')
    const nodeFetch = mod.default
    return (async (url: Parameters<typeof globalThis.fetch>[0], init?: Parameters<typeof globalThis.fetch>[1]) => {
      const response = await nodeFetch(url as any, init as any)
      this.attachGetSetCookie(response)
      return response as unknown as Response
    }) as typeof globalThis.fetch
  }

  private async createProxyAgent(proxy: AutoProxy): Promise<any> {
    const mod = await import('proxy-agent')
    return new mod.ProxyAgent({ getProxyForUrl: () => this.buildProxyUrl(proxy) })
  }

  private attachGetSetCookie(response: unknown): void {
    const headers = (response as any)?.headers
    if (!headers || typeof headers.getSetCookie === 'function') return
    if (typeof headers.raw !== 'function') return

    Object.defineProperty(headers, 'getSetCookie', {
      configurable: true,
      value: () => {
        const raw = headers.raw()
        const cookies = raw?.['set-cookie']
        return Array.isArray(cookies) ? cookies : []
      }
    })
  }

  private getSessionCredentialsFromApi(api: API, fallback: ZaloSessionCredentials | null): ZaloSessionCredentials {
    const ctx = api.getContext()
    const cookie = ctx.cookie?.toJSON?.()?.cookies || fallback?.cookie
    const imei = firstString(ctx.imei, fallback?.imei)
    const userAgent = firstString(ctx.userAgent, fallback?.userAgent, DEFAULT_ZALO_USER_AGENT)
    const language = firstString(ctx.language, fallback?.language, DEFAULT_LANGUAGE) || undefined

    if (!cookie || !imei || !userAgent) {
      throw new Error('Không lấy được session sau khi quét QR')
    }

    return {
      cookie,
      imei,
      userAgent,
      language
    }
  }

  private logLoginQrFailure(accountId: number, err: unknown, proxyRejectedStatus: number | null = null): void {
    const message = this.getErrorMessage(err)
    console.error('[ZaloRuntime] QR login failed', { accountId, message, proxyRejectedStatus, err })
    if (message.includes("Can't login")) {
      console.warn('[ZaloRuntime] zca-js reported "Can\'t login" after checksession + /jr/userinfo. This means QR was scanned/confirmed, but Zalo did not mark the web session as logged in.')
    }
  }

  private async persistVerifiedWebSession(
    accountId: number,
    api: API,
    verifiedAccountInfo?: unknown
  ): Promise<void> {
    const profile = await this.loadOwnProfile(api, verifiedAccountInfo)
    const zaloAccount = await this.supabase.upsertZaloAccount(profile)
    await this.supabase.updateAccountZaloWebSession(accountId, {
      zaloAccountId: zaloAccount.id,
      verified: true
    })
  }

  private async loadOwnProfile(api: API, verifiedAccountInfo?: unknown): Promise<{
    zaloUid: string
    displayName?: string | null
    phone?: string | null
    avatarUrl?: string | null
    metadata: Record<string, unknown>
  }> {
    const ownId = String(api.getOwnId() || '').trim()
    const info = verifiedAccountInfo !== undefined
      ? verifiedAccountInfo
      : await api.fetchAccountInfo().catch(() => null)
    const profile = ((info && typeof info === 'object' && 'profile' in info ? info.profile : null) || {}) as ZaloProfile
    const zaloUid = ownId || normalizeProfileId(profile)
    if (!zaloUid) throw new Error('Không lấy được Zalo UID')

    const displayName = firstString(profile.displayName, profile.zaloName, profile.display_name, profile.zalo_name, profile.username)
    const phone = firstString(profile.phoneNumber)
    const avatarUrl = firstString(profile.avatar)

    return {
      zaloUid,
      displayName,
      phone,
      avatarUrl,
      metadata: sanitizeProfileMetadata(profile)
    }
  }

  private buildProxyUrl(proxy: AutoProxy): string {
    const protocol = proxy.protocol || 'http'
    const auth = proxy.username
      ? `${encodeURIComponent(proxy.username)}:${encodeURIComponent(proxy.password || '')}@`
      : ''
    return `${protocol}://${auth}${proxy.host}:${proxy.port}`
  }

  private normalizeQrImage(image: string): string {
    const trimmed = String(image || '').trim()
    if (!trimmed) return trimmed
    if (/^data:image\//i.test(trimmed)) return trimmed
    return `data:image/png;base64,${trimmed}`
  }

  private getErrorMessage(err: unknown): string {
    if (err instanceof ZaloApiError) {
      const suffix = err.code === null || err.code === undefined ? '' : ` (${err.code})`
      return `${err.message}${suffix}`
    }
    if (err instanceof Error) return err.message
    return String(err)
  }

  private getApiErrorCode(err: unknown): string {
    if (err instanceof ZaloApiError && err.code !== null && err.code !== undefined) {
      return String(err.code).trim()
    }
    const rawCode = (err as { code?: unknown } | null | undefined)?.code
    return rawCode === null || rawCode === undefined ? '' : String(rawCode).trim()
  }
}

function normalizeProfileId(profile: ZaloProfile): string {
  return firstString(profile.userId, profile.uid, profile.globalId) || ''
}

function firstString(...values: unknown[]): string | null {
  for (const value of values) {
    const trimmed = String(value || '').trim()
    if (trimmed) return trimmed
  }
  return null
}

/**
 * Có phải chờ Zalo báo "tải xong" (file_done qua kết nối nghe) cho tệp này không, đúng như zca-js 2.1.2 làm với chính chuỗi được đưa
 * vào (app chỉ đưa zca-js đường dẫn tệp trên máy). zca-js đọc đuôi bằng path.extname(...).slice(1) của cùng module path trong tiến trình
 * này, không bỏ "?" / "#" như URL: sendMessage tách gif theo `== "gif"` (phân biệt hoa thường, đi upthumb, không chờ); còn lại
 * uploadAttachment viết thường đuôi: jpg / jpeg / png / webp tải ảnh (không chờ), mọi đuôi khác (".GIF" viết hoa, ".mov", không đuôi,
 * tên tệp ".jpg", "a.png#1") đi asyncfile và chờ file_done nên phải mở listener và dùng hạn gửi tệp.
 */
function requiresZaloUploadCallback(source: string): boolean {
  const trimmed = String(source || '').trim()
  if (!trimmed) return false
  if (/^data:image\//i.test(trimmed)) return false
  const ext = pathExtname(trimmed).slice(1)
  if (ext === 'gif') return false
  return !ZALO_PHOTO_EXTENSIONS_WITHOUT_UPLOAD_CALLBACK.has(ext.toLowerCase())
}

function isZaloWebSupportedAttachment(source: string): boolean {
  const trimmed = String(source || '').trim()
  if (!trimmed) return false
  if (/^data:image\/(?:gif|jpe?g|png|webp)(?:[;,])/i.test(trimmed)) return true
  const ext = getAttachmentExtension(trimmed)
  return !!ext && ZALO_ATTACHMENT_EXTENSIONS_WITHOUT_UPLOAD_CALLBACK.has(ext)
}

function getAttachmentExtension(source: string): string {
  const withoutQuery = source.split(/[?#]/, 1)[0]
  const fileName = withoutQuery.split(/[\\/]/).pop() || withoutQuery
  const dotIndex = fileName.lastIndexOf('.')
  if (dotIndex < 0 || dotIndex === fileName.length - 1) return ''
  return fileName.slice(dotIndex + 1).toLowerCase()
}

function sanitizeProfileMetadata(profile: ZaloProfile): Record<string, unknown> {
  const metadata = { ...(profile as Record<string, unknown>) }
  delete metadata.phoneNumber
  return metadata
}

function normalizeFoundUser(user: UserBasic | ProfileInfo | ZaloProfile | null | undefined): ZaloFoundUser | null {
  if (!user || typeof user !== 'object') return null
  const raw = normalizeRecord(user)
  const uid = firstString((user as any).uid, (user as any).userId, (user as any).globalId)
  if (!uid) return null
  return {
    uid,
    phone: firstString((user as any).phoneNumber, (user as any).phone) || undefined,
    globalId: firstString((user as any).globalId, (user as any).global_id) || undefined,
    displayName: firstString((user as any).display_name, (user as any).displayName, (user as any).zalo_name, (user as any).zaloName) || undefined,
    originalName: firstString((user as any).zalo_name, (user as any).zaloName, (user as any).display_name, (user as any).displayName) || undefined,
    gender: (user as any).gender ?? null,
    avatar: firstString((user as any).avatar) || undefined,
    raw
  }
}

function toStringArray(value: unknown): string[] {
  return Array.isArray(value)
    ? value.map(item => String(item || '').trim()).filter(Boolean)
    : []
}

function normalizeRecord(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object') return {}
  return { ...(value as Record<string, unknown>) }
}

function nullableNumber(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null
  const parsed = Number(value)
  return Number.isFinite(parsed) ? parsed : null
}

function normalizeZaloGroupId(value: unknown): string {
  return String(value || '').trim()
}

function normalizeZaloInviteGroupId(value: unknown): string {
  return normalizeZaloGroupId(value).replace(/^g/i, '')
}

function normalizeZaloMemberId(value: unknown): string {
  return String(value || '')
    .trim()
    .replace(/_0$/i, '')
}

function uniqueStrings(values: string[]): string[] {
  return Array.from(new Set(values.map(item => String(item || '').trim()).filter(Boolean)))
}

function normalizeZaloGroupLink(value: unknown): string {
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

function normalizeProxyUrl(value: unknown): string | null {
  const raw = String(value || '').trim()
  if (!raw) return null
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(raw)) return raw

  const parts = raw.split(':')
  if (parts.length >= 4) {
    const [host, port, username, ...passwordParts] = parts
    const password = passwordParts.join(':')
    if (host && port && username) {
      return `http://${encodeURIComponent(username)}:${encodeURIComponent(password)}@${host}:${port}`
    }
  }

  return `http://${raw}`
}

function mergeGroupLinkPage(
  current: Record<string, unknown>,
  next: Record<string, unknown>
): Record<string, unknown> {
  const merged = { ...current }
  for (const [key, value] of Object.entries(next)) {
    if (value === null || value === undefined || value === '') continue
    if (Array.isArray(value) && value.length === 0) continue
    if (isEmptyGroupValue(merged[key])) merged[key] = value
  }
  return merged
}

function isEmptyGroupValue(value: unknown): boolean {
  if (value === null || value === undefined || value === '') return true
  if (Array.isArray(value)) return value.length === 0
  if (typeof value === 'object') return Object.keys(value as Record<string, unknown>).length === 0
  return false
}
