/**
 * Một data của chiến dịch "TikTok - Tìm kiếm & tương tác" (docs/TIKTOK_SEARCH_CAMPAIGN_PLAN.md): một từ khoá (nguồn "Tìm theo từ khoá") hoặc
 * một link tài khoản / video (nguồn "Link có sẵn").
 *
 * Nguồn từ khoá: lấy thêm tối đa suggestCount từ TikTok gợi ý khi gõ từ khoá (block tiktok_search_suggest), rồi với từng từ khoá tìm tài khoản
 * và / hoặc video, lọc (người theo dõi, lượt xem, ngày đăng, từ khoá caption, AI theo câu mô tả), rồi với từng kết quả: comment video (Kiêm
 * comment), nhắn tin chủ tài khoản / chủ video (Kiêm nhắn tin), gom vào Nhóm data (cuối data). Anh chốt 17/12/2026: bật cả comment lẫn nhắn
 * tin mà một bên hết lượt thì chạy bên còn lượt; trong chiến dịch mỗi video chỉ comment một lần (sổ V758), mỗi người chỉ nhắn một lần (sổ V800).
 *
 * Mỗi comment / thả tim / tin nhắn là một mốc riêng (một dòng Lịch sử hành động). Chỉ bấm gửi sau khi lõi ghi dấu "sắp gửi".
 * Không phụ thuộc Electron: bài kiểm chạy hàm này với block giả (scripts/tiktok/search-runner-smoke.cjs).
 */
import {
  TIKTOK_COMMENT_ACTION_CODE, TIKTOK_LIKE_ACTION_CODE, normalizeTiktokCommentText, normalizeTiktokKeyword, tiktokIdUnixSeconds
} from '../../../shared/tiktok'
import { monotonicNow } from '../../../shared/monotonicNow'
import { tiktokBioLinks, type TiktokOwnerRecord } from '../../../shared/tiktokCollect'
import { normalizeTiktokMessageTarget, TIKTOK_MESSAGE_ACTION_CODE, TIKTOK_MESSAGE_ACTION_NAME } from '../../../shared/tiktokMessage'
import {
  compactTiktokSearchFound, tiktokSearchAiFilterActive, tiktokSearchCollectActive, tiktokSearchCommentActive, tiktokSearchMessageActive,
  tiktokSearchOnly, TIKTOK_SEARCH_FOUND_MAX, TIKTOK_SEARCH_RESULT_NAME, type TiktokSearchFoundRecord, type TiktokSearchSettings
} from '../../../shared/tiktokSearch'
import type { RawOutcome, ReportSuccess, WorkflowMilestone, WorkflowStop, WorkflowTargetApi, WorkflowTargetEnd } from '../../../../packages/campaign-engine/src/index'
import type { WebBlockRun } from '../web/webScanTarget'
import { deliverTiktokMessage, TIKTOK_MESSAGE_BLOCK_NAMES, TIKTOK_MESSAGE_ERRORS } from './tiktokMessageTarget'
import {
  captionKeywordList, classifyTiktokRejection, normalizeForKeywordMatch, TIKTOK_BLOCK_NAMES, TIKTOK_BLOCKS, TIKTOK_COMMENT_ACTION_NAME, TIKTOK_ERRORS,
  TIKTOK_LIKE_ACTION_NAME, type TiktokCaptionCheck, type TiktokSearchLogEntry
} from './tiktokSeedingTarget'

export const TIKTOK_SEARCH_SUGGEST_BLOCK = '[engine] tiktok_search_suggest'
export const TIKTOK_SEARCH_BLOCK_NAMES: readonly string[] = [...TIKTOK_BLOCK_NAMES, ...TIKTOK_MESSAGE_BLOCK_NAMES, TIKTOK_SEARCH_SUGGEST_BLOCK]

/**
 * Nghỉ ngẫu nhiên giữa hai lần mở trang (tìm kiếm, gợi ý, trang tài khoản, trang video) trong cùng data, để không mở trang dồn dập
 * (anh chốt 17/12/2026: 3–8 giây). Gửi comment / tin nhắn vẫn theo "Nghỉ giữa 2 lần"; nghỉ giữa hai data do lõi lo.
 */
export const TIKTOK_SEARCH_PAGE_GAP_MS = { min: 3_000, max: 8_000 } as const
const PAGE_OPEN_BLOCKS: ReadonlySet<string> = new Set([TIKTOK_BLOCKS.profile, TIKTOK_BLOCKS.video, TIKTOK_BLOCKS.search,
  TIKTOK_BLOCKS.searchAccounts, TIKTOK_SEARCH_SUGGEST_BLOCK])

/** AI lọc kết quả đọc gì: caption của video, hoặc tên + giới thiệu của tài khoản. */
export type TiktokSearchAiKind = 'video' | 'account'

export interface TiktokSearchTargetDeps {
  api: WorkflowTargetApi
  settings: TiktokSearchSettings
  /** Độ dài comment tối đa (tiktok.comment_max_chars). */
  commentMaxChars: number
  /** Nghỉ giữa hai lần gửi (comment hoặc tin nhắn) trong cùng data, giây. */
  sleepSeconds: number
  /** "Thả tim video khi comment". */
  enablePostLike?: boolean
  runBlock(name: string, input: Record<string, unknown>): Promise<WebBlockRun>
  /** Bộ vars mới cho các bước nhắn tin trước mỗi người nhận. */
  resetMessageVars(): void
  loadCommented(videoIds: readonly string[]): Promise<ReadonlySet<string>>
  markCommented(videoId: string, url: string): Promise<void>
  wasMessaged(uid: string): Promise<boolean>
  markMessaged(uid: string, username: string): Promise<{ existed: boolean }>
  prepareMessage(recipientName: string): Promise<{ content: string; media: string[] }>
  prepareComment(video: { authorName: string; authorId: string }): Promise<string>
  /** AI so kết quả với câu mô tả (đã thử lại + mô hình dự phòng ở nơi gọi). */
  checkText(kind: TiktokSearchAiKind, text: string): Promise<TiktokCaptionCheck>
  /** Đẩy kết quả vào Nhóm data (một lần ở cuối data; lỗi chỉ ghi cảnh báo ở nơi gọi). */
  pushOwners(records: readonly TiktokOwnerRecord[]): Promise<void>
  logSearch(entries: readonly TiktokSearchLogEntry[], summary: string): Promise<void>
  /** false = lượt đã bị dừng trong lúc nghỉ. */
  sleep(ms: number): Promise<boolean>
  now(): number
  /** Số ngẫu nhiên trong [0, 1) cho khoảng nghỉ giữa hai lần mở trang (mặc định Math.random; bài kiểm thay). */
  random?(): number
  captureEvidence?(failure: { block: string; code: string; message: string | null }): Promise<string | null>
}

interface VideoCandidate { id: string; url: string; username: string; views: number | null; caption: string }

class Stop {
  constructor(readonly errorCode: string, readonly message: string | null, readonly phase: 'before_send' | 'in_flight' | 'after_send' = 'before_send',
    readonly block: string | null = null, readonly code = 'tiktok') {}
}
class LeaseStop { constructor(readonly stop: WorkflowStop) {} }

const NO_EVIDENCE = new Set<string>([TIKTOK_ERRORS.noVideo, TIKTOK_ERRORS.aiUnavailable, TIKTOK_ERRORS.hidden, 'err_engine_cancelled',
  'err_engine_interrupted_while_sending'])

const str = (value: unknown): string => typeof value === 'string' ? value.trim() : value == null ? '' : String(value).trim()
const obj = (value: unknown): Record<string, unknown> => value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {}
const finite = (value: unknown): number => {
  const n = typeof value === 'number' ? value : Number(value)
  return Number.isFinite(n) && n >= 0 ? Math.floor(n) : Number.POSITIVE_INFINITY
}
const count = (value: unknown): number | null =>
  value === null || value === undefined || value === '' || !Number.isFinite(Number(value)) ? null : Number(value)
const isNetworkError = (message: string): boolean => /\bERR_[A-Z_]+\b|net::|ECONNRESET|ETIMEDOUT|ENOTFOUND|fetch failed|Mở trang quá \d+ giây/i.test(message)
const handleOf = (value: unknown): string => str(value).replace(/^@+/, '').toLowerCase()
const validHandle = (value: string): boolean => /^[a-z0-9_.]{2,24}$/.test(value)
const shortText = (text: string, max = 80): string => {
  const chars = Array.from(text.replace(/\s+/g, ' '))
  return chars.length > max ? `${chars.slice(0, max).join('')}…` : chars.join('')
}

/** Lỗi gửi tin của một người không dừng cả từ khoá (chính sách riêng của tiktok_search cho bước tiếp tục). */
const MESSAGE_PERSON_ERRORS = new Set<string>([TIKTOK_MESSAGE_ERRORS.notAllowed, TIKTOK_MESSAGE_ERRORS.suspended, TIKTOK_MESSAGE_ERRORS.self,
  TIKTOK_MESSAGE_ERRORS.duplicate, TIKTOK_ERRORS.targetNotFound])

export async function runTiktokSearchTarget(deps: TiktokSearchTargetDeps): Promise<WorkflowTargetEnd> {
  const { api, settings } = deps
  const commentOn = tiktokSearchCommentActive(settings)
  const messageOn = tiktokSearchMessageActive(settings)
  const collectOn = tiktokSearchCollectActive(settings)
  const aiOn = tiktokSearchAiFilterActive(settings)
  // Chỉ tìm (không comment / nhắn tin / Nhóm data): vẫn mở trang tài khoản lấy thông tin cho tab "Data tìm được" (anh chốt 17/12/2026).
  const searchOnly = tiktokSearchOnly(settings)
  const left = (code: string): number => {
    const gate = api.actions[code]
    return gate?.decision === 'allow' ? Math.min(finite(gate.remainingDaily), finite(gate.remainingWindow)) : 0
  }
  let commentsLeft = commentOn ? left(TIKTOK_COMMENT_ACTION_CODE) : 0
  let messagesLeft = messageOn ? left(TIKTOK_MESSAGE_ACTION_CODE) : 0
  let likesLeft = commentOn && deps.enablePostLike === true ? left(TIKTOK_LIKE_ACTION_CODE) : 0
  const keywordsFilter = captionKeywordList(settings.captionKeywords)
  const log: TiktokSearchLogEntry[] = []
  const owners: TiktokOwnerRecord[] = []
  /** Kết quả tìm được của data này (tab "Data tìm được"), ghi một dòng lịch sử khi data xong. */
  const found: TiktokSearchFoundRecord[] = []
  let currentKeyword = ''
  let reported = 0
  let commented = 0
  let messaged = 0
  let accountsFound = 0
  let videosFound = 0
  let lastBlock: string | null = null
  let lastSendAt: number | null = null
  let lastPageOpenAt: number | null = null
  let videoLoadFailures = 0
  /** Trong data: người đã xét nhắn tin (bỏ trùng giữa tài khoản tìm được và chủ video), tài khoản / video đã xét. */
  const messagedHandles = new Set<string>()
  const seenAccounts = new Set<string>()
  const seenVideos = new Set<string>()
  let selfHandle = ''

  const interrupted = (): boolean => api.signal.aborted || api.shouldStop()
  const stopNow = (): never => { throw new LeaseStop({ stop: true, reason: api.signal.aborted ? 'cancelled' : 'stopped' }) }
  /** Không còn việc gì làm được ở data này (hết lượt cả hai bên và không gom Nhóm data). */
  const nothingLeft = (): boolean => commentsLeft <= 0 && messagesLeft <= 0 && !collectOn && !searchOnly

  const videoLinks = new Map<string, string>()
  const report = async (step: WorkflowMilestone, raw: RawOutcome): Promise<ReportSuccess> => {
    const link = videoLinks.get(step.key.slice(step.key.indexOf(':') + 1))
    const res = await api.reportMilestone(step, link ? { ...raw, data: { postUrl: link, ...raw.data } } : raw)
    if ('stop' in res) throw new LeaseStop(res)
    reported += 1
    return res
  }

  const failure = async (stop: Stop): Promise<RawOutcome> => {
    const raw: RawOutcome = { ok: false, phase: stop.phase,
      signal: { kind: 'block', code: stop.code, errorCode: stop.errorCode, ...(stop.message ? { message: stop.message.slice(0, 500) } : {}) },
      ...(stop.phase === 'in_flight' ? { evidence: { deliveryState: 'unknown' as const } } : {}) }
    const block = stop.block ?? lastBlock
    if (!deps.captureEvidence || !block || api.signal.aborted || NO_EVIDENCE.has(stop.errorCode)) return raw
    const screenshotId = await deps.captureEvidence({ block, code: stop.errorCode, message: stop.message }).catch(() => null)
    return screenshotId && !raw.ok ? { ...raw, signal: { ...raw.signal, screenshotId } } : raw
  }

  const read = async (block: string, input: Record<string, unknown>): Promise<Record<string, unknown>> => {
    if (interrupted()) stopNow()
    if (PAGE_OPEN_BLOCKS.has(block)) {
      if (lastPageOpenAt !== null) {
        const { min, max } = TIKTOK_SEARCH_PAGE_GAP_MS
        const random = Math.min(1, Math.max(0, (deps.random ?? Math.random)()))
        const wait = lastPageOpenAt + min + Math.round(random * (max - min)) - monotonicNow()
        if (wait > 0 && !(await deps.sleep(wait))) stopNow()
        if (interrupted()) stopNow()
      }
      lastPageOpenAt = monotonicNow()
    }
    lastBlock = block
    const result = await deps.runBlock(block, input)
    if (!result.ok) {
      if (api.signal.aborted) throw new LeaseStop({ stop: true, reason: 'cancelled' })
      if (result.hang) throw new Stop(TIKTOK_ERRORS.pageError, result.error, 'before_send', block, 'tiktok:hang')
      if (isNetworkError(result.error)) throw new Stop(TIKTOK_ERRORS.network, result.error, 'before_send', block, 'tiktok:network')
      throw new Stop(TIKTOK_ERRORS.undefined, result.error, 'before_send', block, 'tiktok:block_failed')
    }
    const out = obj(result.output)
    if (out.state === 'challenge' || out.challenge === true) throw new Stop(TIKTOK_ERRORS.challenge, null, 'before_send', block, 'tiktok:challenge')
    if (out.self === '' || out.state === 'login_required') throw new Stop(TIKTOK_ERRORS.loggedOut, null, 'before_send', block, 'tiktok:logged_out')
    const self = handleOf(out.self)
    if (self) selfHandle = self
    return out
  }

  const pageNotReady = (out: Record<string, unknown>, block: string, what: string): Stop | null => {
    if (out.state === 'error_page') return new Stop(TIKTOK_ERRORS.pageError, `TikTok báo lỗi khi tải ${what}`, 'before_send', block, 'tiktok:error_page')
    if (out.timedOut === true && out.state !== 'ok') return new Stop(TIKTOK_ERRORS.pageError, `TikTok chưa tải xong ${what}`, 'before_send', block, 'tiktok:timeout')
    return null
  }

  const logEntry = (entry: Omit<TiktokSearchLogEntry, 'index'>): void => { log.push({ index: log.length + 1, ...entry }) }
  const skipVideo = (video: VideoCandidate, reason: string, extra: Partial<TiktokSearchLogEntry> = {}): void =>
    logEntry({ videoId: video.id, url: video.url, author: video.username, caption: video.caption, status: 'skipped', reason, ...extra })
  const skipAccount = (username: string, reason: string, caption = ''): void =>
    logEntry({ videoId: '', url: `https://www.tiktok.com/@${username}`, author: username, caption, status: 'skipped', reason })

  /** Nghỉ giữa hai lần gửi trong data (lần đầu không nghỉ; nghỉ giữa hai data do lõi lo). false = bị dừng. */
  const pace = async (): Promise<boolean> => {
    if (lastSendAt === null) return !interrupted()
    const wait = lastSendAt + deps.sleepSeconds * 1000 - monotonicNow()
    if (wait > 0 && !(await deps.sleep(wait))) return false
    return !interrupted()
  }

  /** AI lọc theo câu mô tả: true = giữ; lỗi AI thì dừng data như Comment seeding (FB53). */
  const aiKeep = async (kind: TiktokSearchAiKind, text: string, onLog: (ai: NonNullable<TiktokSearchLogEntry['ai']>, reason: string | null) => void):
    Promise<boolean> => {
    if (!aiOn) return true
    const check = await deps.checkText(kind, text)
    if (!check.ok) {
      onLog({ prompt: settings.description, result: 'error', raw: '', reason: check.error }, null)
      throw new Stop(TIKTOK_ERRORS.aiUnavailable, `AI lọc kết quả tạm thời không dùng được: ${check.error}`, 'before_send', null, 'tiktok:ai')
    }
    const ai = { prompt: settings.description, result: check.matched ? 'matched' as const : 'not_matched' as const, raw: check.raw, reason: check.reason }
    onLog(ai, check.matched ? null : 'Không đúng mô tả (AI)')
    return check.matched
  }

  // --- Nhắn tin ------------------------------------------------------------------------------------------------------------------------

  /** Nhắn một người (tài khoản tìm được hoặc chủ video). true = dừng cả data. */
  const sendMessage = async (username: string): Promise<boolean> => {
    if (messagesLeft <= 0 || !validHandle(username) || username === selfHandle || messagedHandles.has(username)) return false
    messagedHandles.add(username)
    if (!(await pace())) return true
    const target = normalizeTiktokMessageTarget(`@${username}`)
    if (!target.ok) return false
    const step: WorkflowMilestone = { key: `message:@${username}`, actionCode: TIKTOK_MESSAGE_ACTION_CODE, actionName: TIKTOK_MESSAGE_ACTION_NAME,
      quietOk: true }
    deps.resetMessageVars()
    lastBlock = null
    const sent = await deliverTiktokMessage({
      runBlock: deps.runBlock, wasMessaged: deps.wasMessaged, markMessaged: deps.markMessaged, prepareMessage: deps.prepareMessage
    }, api, target, step)
    const { result } = sent
    if ('stop' in result) {
      // Chưa ghi dấu mà lõi không cho ghi (hết lượt / bị khoá giữa chừng): bỏ phần nhắn tin, comment / gom data chạy tiếp.
      if (!sent.marked && result.reason === 'stopped' && !interrupted()) { messagesLeft = 0; return false }
      throw new LeaseStop(result)
    }
    if (sent.skippedNote && !sent.marked) {
      // Chính tài khoản đang gửi / đã nhắn người này trong chiến dịch: không có gì để báo, bỏ qua.
      return false
    }
    if (sent.marked) lastSendAt = monotonicNow()
    const errorCode = result.ok ? undefined : result.signal.errorCode
    const delivery = result.ok ? 'sent' : errorCode === TIKTOK_MESSAGE_ERRORS.partial || errorCode === TIKTOK_MESSAGE_ERRORS.partialRateLimited
      ? 'partial' : errorCode === TIKTOK_MESSAGE_ERRORS.unknown ? 'unknown' : undefined
    result.data = { tiktok: { recipientUid: sent.recipientUid, username: sent.username, nickname: sent.nickname, source: 'search',
      sentText: delivery ? sent.text : '', images: sent.images, ...(delivery ? { delivery } : {}) } }
    const res = await report(step, result)
    if (result.ok) {
      messaged += 1
      messagesLeft -= 1
      api.progress(`💬 Đã nhắn tin cho @${sent.username}: ${sent.text ? `"${shortText(sent.text)}"` : `${sent.images} ảnh`}`, 'success')
    } else if (errorCode === TIKTOK_MESSAGE_ERRORS.rateLimited || errorCode === TIKTOK_MESSAGE_ERRORS.partialRateLimited) {
      // TikTok báo nhắn quá nhanh: DB khoá thao tác nhắn tin; phần còn lại của data không nhắn nữa.
      messagesLeft = 0
    }
    if (res.target.done) return true
    if (!result.ok && errorCode && !MESSAGE_PERSON_ERRORS.has(errorCode) && delivery === undefined) messagesLeft = 0
    return false
  }

  // --- Comment ----------------------------------------------------------------------------------------------------------------------

  /** Thả tim video đang mở sau khi comment thành công. true = dừng cả data. */
  const likeVideo = async (video: VideoCandidate): Promise<boolean> => {
    const step: WorkflowMilestone = { key: `like:${video.id}`, actionCode: TIKTOK_LIKE_ACTION_CODE, actionName: TIKTOK_LIKE_ACTION_NAME, quietOk: true }
    const begin = await api.beginMilestone(step)
    if (begin !== 'ok') {
      if ('stop' in begin) throw new LeaseStop(begin)
      likesLeft = 0
      return false
    }
    lastBlock = TIKTOK_BLOCKS.like
    const result = await deps.runBlock(TIKTOK_BLOCKS.like, { resultWaitMs: 10_000 })
    let res: ReportSuccess
    if (!result.ok) {
      res = await report(step, await failure(new Stop(api.signal.aborted ? 'err_engine_interrupted_while_sending' : TIKTOK_ERRORS.likeUnknown,
        result.error, 'in_flight', TIKTOK_BLOCKS.like, 'tiktok:like_failed')))
      return res.target.done
    }
    const out = obj(result.output)
    if (out.liked === true) {
      const line = `👍 Đã thả tim video của @${video.username}`
      api.progress(line, 'success')
      likesLeft -= 1
      res = await report(step, { ok: true, customerLog: line, data: { tiktok: { videoId: video.id, url: video.url, owner: video.username,
        alreadyLiked: out.already === true } } })
      return res.target.done
    }
    if (out.challenge === true) {
      await report(step, await failure(new Stop(TIKTOK_ERRORS.challenge, 'TikTok bắt giải captcha sau khi bấm thả tim', 'in_flight', TIKTOK_BLOCKS.like,
        'tiktok:challenge')))
      return true
    }
    if (out.notClicked === true) {
      res = await report(step, await failure(new Stop(TIKTOK_ERRORS.likeFailed, `Không bấm được nút thả tim (${str(out.reason) || 'không thấy nút'})`,
        'before_send', TIKTOK_BLOCKS.like, 'tiktok:like_not_clicked')))
      return res.target.done
    }
    if (out.rejected === true) {
      res = await report(step, await failure(new Stop(TIKTOK_ERRORS.likeFailed, `TikTok trả lỗi ${str(out.statusCode)}${out.statusMsg ? `: ${str(out.statusMsg)}` : ''}`,
        'before_send', TIKTOK_BLOCKS.like, `tiktok:like_rejected:${str(out.statusCode)}`)))
      return res.target.done
    }
    res = await report(step, await failure(new Stop(TIKTOK_ERRORS.likeUnknown, 'Không thấy TikTok trả lời sau khi bấm thả tim', 'in_flight',
      TIKTOK_BLOCKS.like, 'tiktok:like_timeout')))
    return res.target.done
  }

  /** Comment video đang mở. 'done' = dừng cả data; 'skip' = video không comment được (chạy tiếp). */
  const commentVideo = async (video: VideoCandidate, authorName: string, authorId: string, caption: string, digged: boolean,
    logBase: Partial<TiktokSearchLogEntry>): Promise<'ok' | 'skip' | 'done'> => {
    const text = normalizeTiktokCommentText(await deps.prepareComment({ authorName, authorId }), deps.commentMaxChars)
    if (!text) throw new Stop(TIKTOK_ERRORS.undefined, 'Nội dung comment trống', 'before_send', null, 'tiktok:empty_content')
    if (!(await pace())) return 'done'
    const typed = await read(TIKTOK_BLOCKS.type, { text })
    if (typed.state === 'disabled') {
      logEntry({ videoId: video.id, url: video.url, author: video.username, caption, status: 'skipped',
        reason: 'Video tắt bình luận hoặc chỉ cho bạn bè bình luận', ...logBase })
      return 'skip'
    }
    if (typed.ready !== true) {
      throw new Stop(TIKTOK_ERRORS.boxNotFound, `Không gõ được comment (${str(typed.reason) || 'không thấy ô bình luận'})`, 'before_send',
        TIKTOK_BLOCKS.type, 'tiktok:comment_box')
    }
    if (interrupted()) return 'done'
    const step: WorkflowMilestone = { key: `comment:${video.id}`, actionCode: TIKTOK_COMMENT_ACTION_CODE, actionName: TIKTOK_COMMENT_ACTION_NAME,
      quietOk: true }
    videoLinks.set(video.id, video.url)
    const begin = await api.beginMilestone(step)
    if (begin !== 'ok') {
      if ('stop' in begin) throw new LeaseStop(begin)
      // Hết lượt / bị khoá comment giữa chừng: bỏ phần comment, nhắn tin / gom data chạy tiếp.
      commentsLeft = 0
      return 'skip'
    }
    lastSendAt = monotonicNow()
    try {
      await deps.markCommented(video.id, video.url)
    } catch (error) {
      await report(step, await failure(ledgerStop(error)))
      throw new LeaseStop({ stop: true, reason: 'stopped' })
    }
    lastBlock = TIKTOK_BLOCKS.submit
    const result = await deps.runBlock(TIKTOK_BLOCKS.submit, { resultWaitMs: 20_000 })
    const entry = { videoId: video.id, url: video.url, author: video.username, caption, ...logBase }
    if (!result.ok) {
      logEntry({ ...entry, status: 'failed', reason: 'Không xác nhận được comment' })
      const res = await report(step, await failure(new Stop(api.signal.aborted ? 'err_engine_interrupted_while_sending' : TIKTOK_ERRORS.unknown,
        result.error, 'in_flight', TIKTOK_BLOCKS.submit, 'tiktok:submit_failed')))
      return res.target.done ? 'done' : 'skip'
    }
    const sent = obj(result.output)
    if (sent.notClicked === true) {
      logEntry({ ...entry, status: 'failed', reason: 'Không bấm được nút Đăng' })
      await report(step, await failure(new Stop(TIKTOK_ERRORS.boxNotFound, 'Không bấm được nút Đăng comment', 'before_send', TIKTOK_BLOCKS.submit,
        'tiktok:not_clicked')))
      return 'done'
    }
    if (sent.posted === true) {
      commented += 1
      commentsLeft -= 1
      const commentStatus = Number(sent.commentStatus)
      // TT14: TikTok trả status 2 là comment bị ẩn với người khác (anh chốt 14/12/2026), như Comment seeding.
      const hidden = commentStatus === 2
      const line = `💬 Đã comment vào video của @${video.username}: "${shortText(text)}"`
      logEntry({ ...entry, status: hidden ? 'failed' : 'success', reason: hidden ? 'Comment bị TikTok ẩn' : 'Đã comment' })
      if (!hidden) api.progress(line, 'success')
      api.progress(`🔗 ${video.url}`, 'info')
      const data = { tiktok: { videoId: video.id, url: video.url, owner: video.username, ownerName: authorName, cid: str(sent.cid) || null,
        commentStatus: Number.isFinite(commentStatus) ? commentStatus : null, ...(hidden ? { hidden: true } : {}), text, caption: caption.slice(0, 1000) } }
      const res = hidden
        ? await report(step, { ...(await failure(new Stop(TIKTOK_ERRORS.hidden, 'TikTok trả comment.status 2: comment chỉ tài khoản đăng thấy',
          'after_send', TIKTOK_BLOCKS.submit, 'tiktok:hidden'))), data })
        : await report(step, { ok: true, customerLog: line, data })
      if (res.target.done) return 'done'
      if (likesLeft > 0 && !digged && !interrupted() && await likeVideo(video)) return 'done'
      return 'ok'
    }
    if (sent.rejected === true) {
      const code = classifyTiktokRejection(sent.statusMsg)
      logEntry({ ...entry, status: 'failed', reason: `TikTok từ chối: ${str(sent.statusMsg) || `mã ${str(sent.statusCode)}`}` })
      const res = await report(step, await failure(new Stop(code, `TikTok trả lỗi ${str(sent.statusCode)}${sent.statusMsg ? `: ${str(sent.statusMsg)}` : ''}`,
        'before_send', TIKTOK_BLOCKS.submit, `tiktok:rejected:${str(sent.statusCode)}`)))
      if (res.target.done) return 'done'
      // Quá nhanh / tài khoản bị hạn chế comment: DB khoá thao tác comment; phần còn lại của data không comment nữa.
      if (code !== TIKTOK_ERRORS.rejected) commentsLeft = 0
      return 'skip'
    }
    if (sent.challenge === true) {
      logEntry({ ...entry, status: 'failed', reason: 'TikTok bắt giải captcha sau khi bấm Đăng' })
      await report(step, await failure(new Stop(TIKTOK_ERRORS.challenge, 'TikTok bắt giải captcha sau khi bấm Đăng', 'in_flight', TIKTOK_BLOCKS.submit,
        'tiktok:challenge')))
      return 'done'
    }
    logEntry({ ...entry, status: 'failed', reason: 'Không xác nhận được comment' })
    const res = await report(step, await failure(new Stop(TIKTOK_ERRORS.unknown, 'Không thấy TikTok trả lời sau khi bấm Đăng', 'in_flight',
      TIKTOK_BLOCKS.submit, 'tiktok:timeout')))
    return res.target.done ? 'done' : 'skip'
  }

  // --- Xét kết quả ------------------------------------------------------------------------------------------------------------------

  /**
   * Một tài khoản (tìm được, hoặc link tài khoản). Mở trang tài khoản khi cần thông tin chủ tài khoản (AI lọc, Nhóm data, người theo dõi chưa có
   * trên thẻ tìm kiếm). true = dừng cả data.
   */
  const processAccount = async (username: string, cardFollowers: number | null, fromSearch: boolean): Promise<boolean> => {
    if (!validHandle(username) || username === selfHandle || seenAccounts.has(username)) return false
    seenAccounts.add(username)
    const needFollowers = fromSearch && settings.minFollowers > 0
    if (needFollowers && cardFollowers !== null && cardFollowers < settings.minFollowers) {
      skipAccount(username, `Ít hơn ${settings.minFollowers} người theo dõi`)
      return false
    }
    let owner: Record<string, unknown> = {}
    if ((fromSearch && aiOn) || collectOn || searchOnly || (needFollowers && cardFollowers === null)) {
      const profile = await read(TIKTOK_BLOCKS.profile, { username })
      if (profile.state === 'not_found') { skipAccount(username, 'Tài khoản không tồn tại'); return false }
      if (profile.state !== 'private') {
        const notReady = pageNotReady(profile, TIKTOK_BLOCKS.profile, 'trang tài khoản')
        if (notReady) throw notReady
      }
      owner = obj(profile.owner)
    }
    const followers = count(owner.followerCount) ?? cardFollowers
    if (needFollowers && followers !== null && followers < settings.minFollowers) {
      skipAccount(username, `Ít hơn ${settings.minFollowers} người theo dõi`)
      return false
    }
    const nickname = str(owner.nickname)
    const bio = str(owner.signature)
    if (fromSearch) {
      let ai: TiktokSearchLogEntry['ai'] = null
      let aiReason: string | null = null
      const keep = await aiKeep('account', [nickname, bio].filter(Boolean).join('\n') || `@${username}`, (value, reason) => { ai = value; aiReason = reason })
      if (!keep) {
        logEntry({ videoId: '', url: `https://www.tiktok.com/@${username}`, author: username, caption: bio, status: 'skipped',
          reason: aiReason ?? 'Không đúng mô tả (AI)', ai })
        return false
      }
      if (ai) logEntry({ videoId: '', url: `https://www.tiktok.com/@${username}`, author: username, caption: bio, status: 'success', reason: 'Tài khoản phù hợp', ai })
    }
    accountsFound += 1
    const accountRecord: TiktokOwnerRecord = { username, nickname, bio, bioLink: tiktokBioLinks(str(owner.bioLink), bio), followers,
      videoCount: count(owner.videoCount), videoUrl: '', caption: '', commentText: '' }
    owners.push(accountRecord)
    found.push({ ...accountRecord, kind: 'account', keyword: currentKeyword })
    return sendMessage(username)
  }

  /** Một video (tìm được, hoặc link video). stop = dừng cả data; kept = video đạt điều kiện. */
  const processVideo = async (video: VideoCandidate, fromSearch: boolean, commentedBefore: ReadonlySet<string>): Promise<{ stop: boolean; kept: boolean }> => {
    if (seenVideos.has(video.id)) return { stop: false, kept: false }
    seenVideos.add(video.id)
    const maxAgeSeconds = fromSearch && settings.maxVideoAgeDays > 0 ? settings.maxVideoAgeDays * 86_400 : null
    const nowSeconds = Math.floor(deps.now() / 1000)
    if (fromSearch && settings.minViews > 0 && video.views !== null && video.views < settings.minViews) {
      skipVideo(video, `Ít hơn ${settings.minViews} lượt xem`); return { stop: false, kept: false }
    }
    const posted = tiktokIdUnixSeconds(video.id)
    if (maxAgeSeconds !== null && posted !== null && nowSeconds - posted > maxAgeSeconds) {
      skipVideo(video, `Đăng quá ${settings.maxVideoAgeDays} ngày`); return { stop: false, kept: false }
    }
    const alreadyCommented = commentedBefore.has(video.id)
    // Video đã comment trong chiến dịch mà không còn việc khác với video này: không mở trang.
    if (alreadyCommented && messagesLeft <= 0 && !collectOn && !searchOnly) {
      skipVideo(video, 'Đã comment video này trong chiến dịch'); return { stop: false, kept: false }
    }
    // Bài ảnh mở bằng /video/<mã> (trang /photo/ không có dữ liệu nhúng, như Comment seeding).
    const out = await read(TIKTOK_BLOCKS.video, { url: video.url.replace(/\/photo\/(\d+)/, '/video/$1'), videoId: video.id })
    if (out.state === 'not_found' || out.state === 'private') {
      videoLoadFailures = 0
      skipVideo(video, 'Video không còn hoặc để riêng tư')
      return { stop: false, kept: false }
    }
    const notReady = pageNotReady(out, TIKTOK_BLOCKS.video, 'trang video')
    if (notReady) {
      videoLoadFailures += 1
      if (videoLoadFailures >= 2) throw notReady
      skipVideo(video, 'TikTok chưa tải được video')
      return { stop: false, kept: false }
    }
    videoLoadFailures = 0
    const page = obj(out.video)
    const author = obj(page.author)
    const caption = str(page.desc) || video.caption
    const ownerName = handleOf(author.uniqueId) || video.username.toLowerCase()
    // Thẻ tìm kiếm có thể ghi mã số thay tên tài khoản trong link: lấy tên thật của trang video.
    const resolved: VideoCandidate = { ...video, username: ownerName || video.username, caption }
    if (fromSearch) {
      if (page.isAd === true) { skipVideo(resolved, 'Video quảng cáo'); return { stop: false, kept: false } }
      if (settings.minViews > 0 && video.views === null && page.views !== undefined && Number(page.views) < settings.minViews) {
        skipVideo(resolved, `Ít hơn ${settings.minViews} lượt xem`); return { stop: false, kept: false }
      }
      const createTime = Number(page.createTime)
      if (maxAgeSeconds !== null && Number.isFinite(createTime) && createTime > 0 && nowSeconds - createTime > maxAgeSeconds) {
        skipVideo(resolved, `Đăng quá ${settings.maxVideoAgeDays} ngày`); return { stop: false, kept: false }
      }
    }
    let keywordLog: TiktokSearchLogEntry['keyword'] = null
    let aiLog: TiktokSearchLogEntry['ai'] = null
    if (fromSearch && keywordsFilter.length > 0) {
      const text = normalizeForKeywordMatch(caption)
      const matched = keywordsFilter.some(keyword => text.includes(keyword))
      keywordLog = { value: settings.captionKeywords, matched }
      if (!matched) { skipVideo(resolved, 'Caption không chứa từ khoá', { keyword: keywordLog }); return { stop: false, kept: false } }
    }
    if (fromSearch) {
      let aiReason: string | null = null
      const keep = await aiKeep('video', caption, (value, reason) => { aiLog = value; aiReason = reason })
      if (!keep) { skipVideo(resolved, aiReason ?? 'Không đúng mô tả (AI)', { keyword: keywordLog, ai: aiLog }); return { stop: false, kept: false } }
    }
    videosFound += 1
    const bio = str(author.signature)
    const videoRecord: TiktokOwnerRecord = { username: resolved.username, nickname: str(author.nickname), bio, bioLink: tiktokBioLinks(str(author.bioLink), bio),
      followers: count(author.followerCount), videoCount: count(author.videoCount), videoUrl: video.url, caption, commentText: '' }
    owners.push(videoRecord)
    found.push({ ...videoRecord, kind: 'video', keyword: currentKeyword })
    const logBase = { keyword: keywordLog, ai: aiLog }
    if (commentsLeft > 0) {
      if (alreadyCommented) {
        skipVideo(resolved, 'Đã comment video này trong chiến dịch', logBase)
      } else {
        const authorName = str(author.nickname) || resolved.username
        const state = await commentVideo(resolved, authorName, resolved.username, caption, page.digged === true, logBase)
        if (state === 'done') return { stop: true, kept: true }
      }
    } else if (!messageOn || messagesLeft <= 0) {
      logEntry({ videoId: video.id, url: video.url, author: resolved.username, caption, status: 'success', reason: 'Video phù hợp', ...logBase })
    }
    // Chủ video vừa được comment cũng được nhắn ngay sau đó (câu anh duyệt 17/12/2026); chủ video khác cũng nhắn nếu bật Kiêm nhắn tin.
    if (await sendMessage(resolved.username)) return { stop: true, kept: true }
    return { stop: false, kept: true }
  }

  const readVideos = (value: unknown): VideoCandidate[] => {
    const out: VideoCandidate[] = []
    const seen = new Set<string>()
    for (const item of Array.isArray(value) ? value : []) {
      const row = obj(item)
      const id = str(row.id)
      const url = str(row.url)
      if (!/^\d{8,25}$/.test(id) || !/^https:\/\/www\.tiktok\.com\/@[^/]+\/(video|photo)\/\d+/.test(url) || seen.has(id)) continue
      seen.add(id)
      const views = row.views === null || row.views === undefined ? null : Number(row.views)
      out.push({ id, url, username: str(row.username).replace(/^@+/, ''), views: views !== null && Number.isFinite(views) ? views : null,
        caption: str(row.caption) })
    }
    return out
  }

  const loadCommentedSafe = async (ids: readonly string[]): Promise<ReadonlySet<string>> => {
    if (!commentOn || ids.length === 0) return new Set()
    try {
      return await deps.loadCommented(ids)
    } catch (error) {
      throw ledgerStop(error)
    }
  }

  // --- Nguồn ------------------------------------------------------------------------------------------------------------------------

  /** Từ khoá của data + từ TikTok gợi ý. Không lấy được gợi ý thì chỉ tìm từ khoá gốc. */
  const expandKeywords = async (keyword: string): Promise<string[]> => {
    const list = [keyword]
    if (settings.suggestCount <= 0) return list
    try {
      const out = await read(TIKTOK_SEARCH_SUGGEST_BLOCK, { keyword, max: settings.suggestCount })
      const seen = new Set([keyword.toLowerCase()])
      for (const raw of Array.isArray(out.suggestions) ? out.suggestions : []) {
        const value = normalizeTiktokKeyword(str(raw))
        if (!value || seen.has(value.toLowerCase())) continue
        seen.add(value.toLowerCase())
        list.push(value)
        if (list.length > settings.suggestCount) break
      }
      logEntry({ videoId: '', url: `https://www.tiktok.com/search?q=${encodeURIComponent(keyword)}`, author: '', caption: list.slice(1).join(', '),
        status: list.length > 1 ? 'success' : 'skipped', reason: list.length > 1 ? 'Từ TikTok gợi ý' : 'TikTok không gợi ý thêm từ khoá' })
    } catch (error) {
      if (error instanceof LeaseStop) throw error
      if (error instanceof Stop && (error.errorCode === TIKTOK_ERRORS.challenge || error.errorCode === TIKTOK_ERRORS.loggedOut)) throw error
      logEntry({ videoId: '', url: `https://www.tiktok.com/search?q=${encodeURIComponent(keyword)}`, author: '', caption: '', status: 'failed',
        reason: 'Không lấy được từ TikTok gợi ý' })
    }
    return list
  }

  const runKeyword = async (keyword: string): Promise<boolean> => {
    currentKeyword = keyword
    if (settings.findAccounts) {
      const want = Math.min(100, settings.accountsPerKeyword * 2 + 10)
      const out = await read(TIKTOK_BLOCKS.searchAccounts, { keyword, want, maxScrolls: Math.min(8, Math.ceil(want / 10)) })
      const notReady = pageNotReady(out, TIKTOK_BLOCKS.searchAccounts, 'trang tìm tài khoản')
      if (notReady) throw notReady
      let taken = 0
      for (const item of Array.isArray(out.accounts) ? out.accounts : []) {
        if (taken >= settings.accountsPerKeyword || interrupted() || nothingLeft()) break
        const row = obj(item)
        const username = handleOf(row.username)
        if (!validHandle(username) || username === selfHandle || seenAccounts.has(username)) continue
        const before = accountsFound
        if (await processAccount(username, count(row.followers), true)) return true
        if (accountsFound > before) taken += 1
      }
    }
    if (settings.findVideos && !interrupted() && !nothingLeft()) {
      const want = Math.min(60, Math.max(20, settings.videosPerKeyword * 4))
      const out = await read(TIKTOK_BLOCKS.search, { keyword, want, maxScrolls: 5 })
      const notReady = pageNotReady(out, TIKTOK_BLOCKS.search, 'trang tìm kiếm')
      if (notReady) throw notReady
      const videos = readVideos(out.videos).filter(video => !seenVideos.has(video.id))
      const commentedBefore = await loadCommentedSafe(videos.map(video => video.id))
      const maxOpen = Math.min(videos.length, Math.max(settings.videosPerKeyword * 4, settings.videosPerKeyword + 6), 40)
      let kept = 0
      let opened = 0
      for (const video of videos) {
        if (kept >= settings.videosPerKeyword || opened >= maxOpen || interrupted() || nothingLeft()) break
        opened += 1
        const result = await processVideo(video, true, commentedBefore)
        if (result.kept) kept += 1
        if (result.stop) return true
      }
    }
    return false
  }

  const runLink = async (): Promise<void> => {
    const parsed = normalizeTiktokMessageTarget(api.target.uid || api.target.name)
    if (!parsed.ok) throw new Stop(TIKTOK_ERRORS.targetNotFound, 'Link TikTok trong data không hợp lệ', 'before_send', null, 'tiktok:invalid_target')
    if (parsed.target.kind === 'account') {
      await processAccount(handleOf(parsed.target.uid), null, false)
      return
    }
    const url = parsed.target.uid
    const id = url.match(/\/(?:video|photo)\/(\d{8,25})/)?.[1] ?? ''
    const username = url.match(/tiktok\.com\/@([^/]+)/)?.[1] ?? ''
    if (!id) throw new Stop(TIKTOK_ERRORS.targetNotFound, 'Link video TikTok trong data không hợp lệ', 'before_send', null, 'tiktok:invalid_target')
    const commentedBefore = await loadCommentedSafe([id])
    const result = await processVideo({ id, url, username, views: null, caption: '' }, false, commentedBefore)
    if (!result.kept && !result.stop && reported === 0) {
      throw new Stop(TIKTOK_ERRORS.targetNotFound, 'Video không còn hoặc để riêng tư', 'before_send', null, 'tiktok:not_found')
    }
  }

  let finished = false
  const finish = async (): Promise<void> => {
    if (finished) return
    finished = true
    if (owners.length > 0 && collectOn) await deps.pushOwners(owners.splice(0)).catch(() => undefined)
    const label = str(api.target.name) || str(api.target.uid)
    const parts = [settings.findAccounts || settings.source === 'links' ? `${accountsFound} tài khoản` : '',
      settings.findVideos || settings.source === 'links' ? `${videosFound} video` : ''].filter(Boolean)
    const actions = [commentOn ? `comment ${commented}` : '', messageOn ? `nhắn tin ${messaged}` : ''].filter(Boolean)
    await deps.logSearch(log, `${label}: tìm được ${parts.join(', ')}${actions.length ? `, ${actions.join(', ')}` : ''}`).catch(() => undefined)
  }

  /**
   * Một dòng lịch sử "Tìm kiếm TikTok" (không tính lượt) ghi mọi kết quả tìm được của data này vào data.tiktok.found, để tab "Data tìm được"
   * và file Excel đọc lại (như Tìm kiếm data Facebook). Có kết quả thì luôn ghi, kể cả khi đã comment / nhắn tin.
   */
  const reportFound = async (): Promise<void> => {
    if (found.length === 0 || interrupted()) return
    const records = found.slice(0, TIKTOK_SEARCH_FOUND_MAX).map(compactTiktokSearchFound)
    await report({ key: 'found', actionCode: '', actionName: TIKTOK_SEARCH_RESULT_NAME }, { ok: true,
      customerLog: `🔎 Tìm được ${found.length} kết quả`,
      data: { tiktok: { accounts: accountsFound, videos: videosFound, found: records } } })
  }

  /** Data chạy xong mà chưa có dòng Lịch sử hành động nào (không tìm được gì): báo một kết quả để lõi chốt data. */
  const closeWithoutAction = async (): Promise<void> => {
    if (reported > 0 || interrupted()) return
    const actionCode = commentOn && commentsLeft > 0 ? TIKTOK_COMMENT_ACTION_CODE : messageOn && messagesLeft > 0 ? TIKTOK_MESSAGE_ACTION_CODE
      : commentOn ? TIKTOK_COMMENT_ACTION_CODE : messageOn ? TIKTOK_MESSAGE_ACTION_CODE : ''
    const step: WorkflowMilestone = actionCode ? { key: 'search', actionCode } : { key: 'search', actionCode: '', actionName: TIKTOK_SEARCH_RESULT_NAME }
    await report(step, { ok: false, phase: 'before_send', signal: { kind: 'block', code: 'tiktok:no_result', errorCode: TIKTOK_ERRORS.noVideo,
      // Như Comment seeding: nêu từ khoá của data (nguồn link thì câu chung).
      message: settings.source === 'keywords' && str(api.target.name)
        ? `Không tìm thấy tài khoản, video phù hợp cho từ khoá "${str(api.target.name)}"` : 'Không tìm thấy kết quả phù hợp' } })
  }

  try {
    if (settings.source === 'keywords') {
      const keyword = normalizeTiktokKeyword(api.target.name) ?? normalizeTiktokKeyword(api.target.uid)
      if (!keyword) throw new Stop(TIKTOK_ERRORS.noVideo, 'Data không có từ khoá', 'before_send', null, 'tiktok:no_keyword')
      const keywords = await expandKeywords(keyword)
      for (const value of keywords) {
        if (interrupted() || nothingLeft()) break
        if (await runKeyword(value)) break
      }
    } else {
      await runLink()
    }
    await finish()
    await reportFound()
    await closeWithoutAction()
    return { done: true }
  } catch (error) {
    if (error instanceof LeaseStop) {
      await finish()
      return error.stop.reason === 'stopped' || error.stop.reason === 'cancelled' ? { done: true } : error.stop
    }
    if (!(error instanceof Stop)) throw error
    await finish()
    try {
      await reportFound()
      const actionCode = commentOn ? TIKTOK_COMMENT_ACTION_CODE : messageOn ? TIKTOK_MESSAGE_ACTION_CODE : ''
      await report(actionCode ? { key: 'stop', actionCode } : { key: 'stop', actionCode: '', actionName: TIKTOK_SEARCH_RESULT_NAME }, await failure(error))
    } catch (inner) {
      if (inner instanceof LeaseStop) return inner.stop.reason === 'stopped' || inner.stop.reason === 'cancelled' ? { done: true } : inner.stop
      throw inner
    }
    return { done: true }
  }
}

function ledgerStop(error: unknown): Stop {
  const message = error instanceof Error ? error.message : String(error)
  const reason = (error as { reason?: unknown })?.reason
  if (reason === 'ownership_lost' || reason === 'run_closed') return new Stop('err_engine_cancelled', message, 'before_send', null, 'tiktok:ledger_lost')
  if (typeof reason === 'string') return new Stop(TIKTOK_ERRORS.undefined, message, 'before_send', null, 'tiktok:ledger_refused')
  return new Stop(isNetworkError(message) || /timeout|aborted/i.test(message) ? TIKTOK_ERRORS.network : TIKTOK_ERRORS.undefined, message,
    'before_send', null, 'tiktok:ledger')
}

/** Lời gửi AI lọc kết quả: lời dặn + mô hình của bộ lọc bài Comment seeding (như tiktokCaptionAiPayload), điều kiện là câu mô tả. */
export const TIKTOK_SEARCH_AI_ENTITY: Readonly<Record<TiktokSearchAiKind, string>> = {
  video: 'video TikTok, phần chữ dưới đây là caption của video',
  account: 'tài khoản TikTok, phần chữ dưới đây là tên và phần giới thiệu của tài khoản'
}
