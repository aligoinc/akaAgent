/**
 * Một data của chiến dịch "TikTok - Comment seeding" (phương án docs/TIKTOK_COMMENT_SEEDING_PLAN.md mục 1.2): một tài khoản TikTok
 * (nguồn "theo tài khoản") hoặc một từ khoá (nguồn "tìm tài khoản" / "tìm video"). Nguồn "tìm tài khoản": tìm tài khoản theo từ khoá, lấy
 * tối đa accountsPerKeyword tài khoản chưa xét (sổ V758, 90 ngày) rồi xét từng tài khoản như nguồn "theo tài khoản".
 *
 * Việc trên trang nằm ở các block "[engine] tiktok_*" trong DB (sửa khi TikTok đổi giao diện không cần phát hành app). Ở đây: đọc danh sách
 * video, bỏ video đã comment trong chiến dịch (sổ V758), lọc ngày / ghim / lượt xem / từ khoá caption / AI caption, lấy nội dung comment, gõ,
 * ghi dấu "sắp gửi" + ghi sổ video, bấm Đăng, báo kết quả từng comment (mỗi comment một dòng Lịch sử hành động). Đã bấm Đăng mà không rõ kết
 * quả thì không comment lại (video đã vào sổ trước cú bấm).
 *
 * Không phụ thuộc Electron: bài kiểm chạy hàm này với block giả (scripts/tiktok/runner-smoke.cjs).
 */
import {
  TIKTOK_COMMENT_ACTION_CODE, TIKTOK_LIKE_ACTION_CODE, normalizeTiktokCommentText, normalizeTiktokKeyword, normalizeTiktokUsername, tiktokIdUnixSeconds,
  type TiktokSeedingSettings
} from '../../../shared/tiktok'
import { monotonicNow } from '../../../shared/monotonicNow'
import { tiktokBioLinks, type TiktokOwnerRecord } from '../../../shared/tiktokCollect'
import type { RawOutcome, ReportSuccess, WorkflowMilestone, WorkflowStop, WorkflowTargetApi, WorkflowTargetEnd } from '../../../../packages/campaign-engine/src/index'
import type { WebBlockRun } from '../web/webScanTarget'

export const TIKTOK_BLOCKS = {
  profile: '[engine] tiktok_profile_videos',
  search: '[engine] tiktok_search_videos',
  searchAccounts: '[engine] tiktok_search_accounts',
  video: '[engine] tiktok_open_video',
  type: '[engine] tiktok_comment_type',
  submit: '[engine] tiktok_comment_submit',
  like: '[engine] tiktok_like_video'
} as const
export const TIKTOK_BLOCK_NAMES: readonly string[] = Object.values(TIKTOK_BLOCKS)

export const TIKTOK_COMMENT_ACTION_NAME = 'Comment TikTok'
export const TIKTOK_LIKE_ACTION_NAME = 'Thả tim TikTok'

/** Mã lỗi V758 (TT01–TT11) + mã dùng chung. */
export const TIKTOK_ERRORS = {
  challenge: 'err_tiktok_challenge',
  loggedOut: 'err_tiktok_logged_out',
  rateLimited: 'err_tiktok_comment_rate_limited',
  targetNotFound: 'err_tiktok_target_not_found',
  restricted: 'err_tiktok_comment_restricted',
  boxNotFound: 'err_tiktok_comment_box_not_found',
  unknown: 'err_tiktok_comment_unknown',
  rejected: 'err_tiktok_comment_rejected',
  pageError: 'err_tiktok_page_error',
  noVideo: 'err_tiktok_no_video',
  /** TT12: TikTok từ chối thả tim / không thấy nút thả tim (chỉ dòng thả tim, comment chạy tiếp). */
  likeFailed: 'err_tiktok_like_failed',
  /** TT13: đã bấm thả tim mà không thấy TikTok trả lời. */
  likeUnknown: 'err_tiktok_like_unknown',
  /** TT14 (V793): TikTok trả `comment.status` 2 lúc đăng: comment đã lên nhưng chỉ tài khoản đăng thấy (anh chốt 14/12/2026). */
  hidden: 'err_tiktok_comment_hidden',
  /** FB53 (V640): AI lọc nội dung lỗi cả mô hình chính lẫn dự phòng; tạm dừng chiến dịch, data về hàng đợi. */
  aiUnavailable: 'err_fb_ai_filter_unavailable',
  network: 'err_network_offline',
  undefined: 'err_undefined'
} as const

export type TiktokCaptionCheck =
  | { ok: true; matched: boolean; reason: string; raw: string }
  | { ok: false; error: string }

/** Một video đã xét, cho tab "Log tìm video". */
export interface TiktokSearchLogEntry {
  index: number
  videoId: string
  url: string
  author: string
  caption: string
  status: 'success' | 'skipped' | 'failed'
  reason: string
  keyword?: { value: string; matched: boolean } | null
  ai?: { prompt: string; result: 'matched' | 'not_matched' | 'error'; raw: string; reason: string } | null
}

export interface TiktokSeedingTargetDeps {
  api: WorkflowTargetApi
  settings: TiktokSeedingSettings
  /** "Số video cần comment trên mỗi tài khoản / từ khoá" (đã kẹp theo tiktok.max_comments). */
  postsPerTarget: number
  /** Từ khoá caption (cách nhau dấu phẩy); '' = không lọc. */
  captionKeywords: string
  /** "Ý nghĩa caption là (dùng AI)"; '' = không lọc. */
  captionAiPrompt: string
  /** Độ dài comment tối đa (tiktok.comment_max_chars). */
  commentMaxChars: number
  /** Nghỉ giữa hai comment trong cùng data (giây). */
  sleepSeconds: number
  /** "Thả tim video khi comment" (extraSettings.enablePostLike): thả tim video vừa comment thành công. */
  enablePostLike?: boolean
  /** "Lấy data đẩy vào Nhóm data" bật: nhận chủ các video đã comment của data này (gọi một lần ở cuối data, lỗi chỉ ghi cảnh báo). */
  pushOwners?(owners: readonly TiktokOwnerRecord[]): Promise<void>
  runBlock(name: string, input: Record<string, unknown>): Promise<WebBlockRun>
  /** Trong các mã video: video tài khoản của lượt đã comment trong chiến dịch (sổ V758). */
  loadCommented(videoIds: readonly string[]): Promise<ReadonlySet<string>>
  /** Ghi video vào sổ ngay trước cú bấm Đăng (sau dấu "sắp gửi"). */
  markCommented(videoId: string, url: string): Promise<void>
  /** Nguồn "tìm tài khoản": trong các tài khoản vừa tìm được, tài khoản đã xét trong chiến dịch (sổ V758, 90 ngày). */
  loadSeenAccounts(usernames: readonly string[]): Promise<ReadonlySet<string>>
  /** Ghi tài khoản vào sổ "đã xét" (sau khi xét xong, kể cả không có video hợp điều kiện). */
  markSeenAccount(username: string): Promise<void>
  /** AI đọc caption (đã thử lại + mô hình dự phòng ở nơi gọi). */
  checkCaption(caption: string): Promise<TiktokCaptionCheck>
  /** Nội dung comment cho video này (xoay vòng, spin, biến, AI viết lại như Comment seeding Facebook). */
  prepareComment(video: { authorName: string; authorId: string }): Promise<string>
  /** Ghi tab "Log tìm video"; không ném lỗi. */
  logSearch(entries: readonly TiktokSearchLogEntry[], summary: string): Promise<void>
  /** false = lượt đã bị dừng trong lúc nghỉ. */
  sleep(ms: number): Promise<boolean>
  /** Đồng hồ (ms) để xét tuổi video. */
  now(): number
  /** Ảnh + DOM lúc lỗi (như Đăng tin BĐS / quét data website); trả mã ảnh hoặc null. */
  captureEvidence?(failure: { block: string; code: string; message: string | null }): Promise<string | null>
}

/** Video lấy từ lưới trang tài khoản / thẻ tìm kiếm. */
interface Candidate { id: string; url: string; username: string; pinned: boolean; views: number | null; caption: string }

class Stop {
  constructor(readonly errorCode: string, readonly message: string | null, readonly phase: 'before_send' | 'in_flight' | 'after_send' = 'before_send',
    readonly block: string | null = null, readonly code = 'tiktok') {}
}
class LeaseStop { constructor(readonly stop: WorkflowStop) {} }

const NO_EVIDENCE = new Set<string>([TIKTOK_ERRORS.noVideo, TIKTOK_ERRORS.aiUnavailable, TIKTOK_ERRORS.hidden, 'err_engine_cancelled', 'err_engine_interrupted_while_sending'])

const str = (value: unknown): string => typeof value === 'string' ? value.trim() : value == null ? '' : String(value).trim()
const obj = (value: unknown): Record<string, unknown> => value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {}
const finite = (value: unknown): number => {
  const n = typeof value === 'number' ? value : Number(value)
  return Number.isFinite(n) && n >= 0 ? Math.floor(n) : Number.POSITIVE_INFINITY
}
const isNetworkError = (message: string): boolean => /\bERR_[A-Z_]+\b|net::|ECONNRESET|ETIMEDOUT|ENOTFOUND|fetch failed|Mở trang quá \d+ giây/i.test(message)

/** Như bộ lọc từ khoá của Comment seeding Facebook (block fb_prepare_seeding_iterations): bỏ dấu, chữ thường, khớp chuỗi con. */
export function normalizeForKeywordMatch(value: unknown): string {
  return String(value ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[đĐ]/g, 'd')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

export function captionKeywordList(raw: string): string[] {
  return String(raw || '').split(',').map(normalizeForKeywordMatch).filter(Boolean)
}

/** TikTok trả lỗi cho lệnh đăng comment: quá nhanh → TT03, tài khoản bị hạn chế → TT06, còn lại TT09. */
export function classifyTiktokRejection(statusMsg: unknown): string {
  const text = str(statusMsg)
  if (/quá nhanh|nhanh quá|too fast|too frequent|frequently|thường xuyên|slow down|chậm lại|try again later|thử lại sau/i.test(text)) return TIKTOK_ERRORS.rateLimited
  if (/hạn chế|bị cấm|restricted|banned|suspended|tạm thời không thể bình luận|can'?t comment|cannot comment|unable to comment|violat/i.test(text)) return TIKTOK_ERRORS.restricted
  return TIKTOK_ERRORS.rejected
}

const shortText = (text: string, max = 80): string => {
  const chars = Array.from(text)
  return chars.length > max ? `${chars.slice(0, max).join('')}…` : text
}

export async function runTiktokSeedingTarget(deps: TiktokSeedingTargetDeps): Promise<WorkflowTargetEnd> {
  const { api, settings } = deps
  const gate = api.actions[TIKTOK_COMMENT_ACTION_CODE]
  const remaining = Math.min(finite(gate?.remainingDaily), finite(gate?.remainingWindow))
  const perTarget = Math.max(1, Math.floor(deps.postsPerTarget) || 1)
  // Nguồn "tìm tài khoản": postsPerTarget là số video mỗi tài khoản, cả từ khoá tối đa accountsPerKeyword × postsPerTarget (anh chốt 11/12/2026);
  // không vượt số comment còn được trong ngày / khung giờ.
  const accountsWanted = settings.source === 'keyword_accounts' ? Math.max(1, Math.floor(settings.accountsPerKeyword) || 1) : 1
  const want = Math.max(1, Math.min(perTarget * accountsWanted, remaining))
  const keywords = captionKeywordList(deps.captionKeywords)
  const aiPrompt = str(deps.captionAiPrompt)
  const log: TiktokSearchLogEntry[] = []
  let commented = 0
  /** Số video đã ghi dấu "sắp gửi" (đã báo một mốc comment, thành công hay lỗi). */
  let attempted = 0
  let examined = 0
  /** Nguồn "tìm tài khoản": số tài khoản đã mở trang. */
  let accountsExamined = 0
  let lastBlock: string | null = null
  let lastCommentAt: number | null = null
  /** Số video liền nhau không tải được trang (block đã mở lại một lần); tới 2 thì coi là trang TikTok lỗi (TT10). */
  let videoLoadFailures = 0
  /** Chủ các video đã comment (đẩy Nhóm data ở cuối data). */
  const owners: TiktokOwnerRecord[] = []
  // Thả tim: thao tác không bắt buộc của claim (hết lượt / bị khoá thì DB vẫn giao data, chỉ không thả tim).
  const likeGate = api.actions[TIKTOK_LIKE_ACTION_CODE]
  let likesLeft = deps.enablePostLike === true && likeGate?.decision === 'allow'
    ? Math.min(finite(likeGate.remainingDaily), finite(likeGate.remainingWindow)) : 0

  const commentStep = (videoId: string): WorkflowMilestone =>
    ({ key: `comment:${videoId}`, actionCode: TIKTOK_COMMENT_ACTION_CODE, actionName: TIKTOK_COMMENT_ACTION_NAME, quietOk: true })
  const endStep = (key: string): WorkflowMilestone => ({ key, actionCode: TIKTOK_COMMENT_ACTION_CODE, actionName: TIKTOK_COMMENT_ACTION_NAME })
  const likeStep = (videoId: string): WorkflowMilestone =>
    ({ key: `like:${videoId}`, actionCode: TIKTOK_LIKE_ACTION_CODE, actionName: TIKTOK_LIKE_ACTION_NAME, quietOk: true })

  const interrupted = (): boolean => api.signal.aborted || api.shouldStop()

  // Link video của từng mốc (`comment:<mã>` / `like:<mã>`): ghi vào cột link của dòng Lịch sử hành động như link bài của Facebook, cả khi lỗi.
  const videoLinks = new Map<string, string>()
  const report = async (step: WorkflowMilestone, raw: RawOutcome): Promise<ReportSuccess> => {
    const link = videoLinks.get(step.key.slice(step.key.indexOf(':') + 1))
    const res = await api.reportMilestone(step, link ? { ...raw, data: { postUrl: link, ...raw.data } } : raw)
    if ('stop' in res) throw new LeaseStop(res)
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

  /** Chạy một block đọc trang; lỗi của trang thành Stop (trước khi gửi). */
  const read = async (block: string, input: Record<string, unknown>): Promise<Record<string, unknown>> => {
    if (interrupted()) throw new LeaseStop({ stop: true, reason: api.signal.aborted ? 'cancelled' : 'stopped' })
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
    return out
  }

  const pageNotReady = (out: Record<string, unknown>, block: string, what: string): Stop | null => {
    if (out.state === 'error_page') return new Stop(TIKTOK_ERRORS.pageError, `TikTok báo lỗi khi tải ${what}`, 'before_send', block, 'tiktok:error_page')
    if (out.timedOut === true && out.state !== 'ok') return new Stop(TIKTOK_ERRORS.pageError, `TikTok chưa tải xong ${what}`, 'before_send', block, 'tiktok:timeout')
    return null
  }

  const skip = (candidate: Candidate, reason: string, extra: Partial<TiktokSearchLogEntry> = {}): void => {
    log.push({ index: log.length + 1, videoId: candidate.id, url: candidate.url, author: candidate.username, caption: candidate.caption,
      status: 'skipped', reason, ...extra })
  }

  const skipAccount = (username: string, reason: string): void => {
    log.push({ index: log.length + 1, videoId: '', url: `https://www.tiktok.com/@${username}`, author: username, caption: '', status: 'skipped', reason })
  }

  const label = str(api.target.name) || str(api.target.uid)
  const finishLog = async (): Promise<void> => {
    if (owners.length > 0 && deps.pushOwners) await deps.pushOwners(owners.splice(0)).catch(() => undefined)
    const summary = settings.source === 'keyword_accounts'
      ? `${label}: xét ${accountsExamined} tài khoản, ${examined} video, comment ${commented}`
      : `${label}: xét ${examined} video, comment ${commented}`
    await deps.logSearch(log, summary).catch(() => undefined)
  }

  /**
   * Thả tim video đang mở, ngay sau khi comment thành công (mỗi lần thả tim một dòng Lịch sử hành động "Thả tim TikTok"). Lỗi thả tim không
   * dừng data (chính sách TT12 / TT13 cho chạy tiếp), trừ captcha (TT01) và lượt bị dừng. true = dừng cả data.
   */
  const likeVideo = async (candidate: Candidate): Promise<boolean> => {
    const step = likeStep(candidate.id)
    const begin = await api.beginMilestone(step)
    if (begin !== 'ok') {
      if ('stop' in begin) throw new LeaseStop(begin)
      // DB không cho ghi dấu thả tim (hết lượt / bị khoá giữa chừng): bỏ thả tim, comment chạy tiếp.
      likesLeft = 0
      return false
    }
    lastBlock = TIKTOK_BLOCKS.like
    const result = await deps.runBlock(TIKTOK_BLOCKS.like, { resultWaitMs: 10_000 })
    const who = `@${candidate.username}`
    let res: ReportSuccess
    if (!result.ok) {
      res = await report(step, await failure(new Stop(api.signal.aborted ? 'err_engine_interrupted_while_sending' : TIKTOK_ERRORS.likeUnknown,
        result.error, 'in_flight', TIKTOK_BLOCKS.like, 'tiktok:like_failed')))
      return res.target.done
    }
    const out = obj(result.output)
    if (out.liked === true) {
      const line = `👍 Đã thả tim video của ${who}`
      api.progress(line, 'success')
      res = await report(step, { ok: true, customerLog: line, data: { tiktok: { videoId: candidate.id, url: candidate.url, owner: candidate.username,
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

  /**
   * Lọc rồi comment các video của một danh sách (lưới trang tài khoản hoặc thẻ tìm kiếm), dừng khi đủ `target` comment. true = dừng cả data
   * (lượt bị dừng, lõi báo data đã xong, lỗi sau cú bấm Đăng); lỗi trên trang trước khi gửi thì ném Stop như cũ.
   */
  const commentVideos = async (candidates: Candidate[], target: number, profileGrid: boolean,
    profileOwner: Record<string, unknown> = {}): Promise<boolean> => {
    // 2. Lọc nhanh trên danh sách (không mở trang)
    let commentedBefore: ReadonlySet<string>
    try {
      commentedBefore = await deps.loadCommented(candidates.map(c => c.id))
    } catch (error) {
      throw ledgerStop(error)
    }
    const maxAgeSeconds = settings.maxVideoAgeDays > 0 ? settings.maxVideoAgeDays * 86_400 : null
    const nowSeconds = Math.floor(deps.now() / 1000)
    const queue: Candidate[] = []
    for (const candidate of profileGrid ? withPinnedByOrder(candidates) : candidates) {
      if (commentedBefore.has(candidate.id)) { skip(candidate, 'Đã comment video này trong chiến dịch'); continue }
      if (profileGrid && settings.skipPinned && candidate.pinned) { skip(candidate, 'Video ghim'); continue }
      if (!profileGrid && settings.minViews > 0 && candidate.views !== null && candidate.views < settings.minViews) {
        skip(candidate, `Ít hơn ${settings.minViews} lượt xem`); continue
      }
      const posted = tiktokIdUnixSeconds(candidate.id)
      if (maxAgeSeconds !== null && posted !== null && nowSeconds - posted > maxAgeSeconds) {
        skip(candidate, `Đăng quá ${settings.maxVideoAgeDays} ngày`); continue
      }
      queue.push(candidate)
    }

    // 3. Mở từng video, lọc caption, comment
    const startCommented = commented
    const maxOpen = Math.min(queue.length, Math.max(target * 4, target + 6), 40)
    for (let i = 0; i < maxOpen && commented - startCommented < target; i++) {
      const candidate = queue[i]
      if (interrupted()) return true
      // Nghỉ giữa hai comment (lần đầu của data không nghỉ; nghỉ giữa hai data do lõi lo).
      if (lastCommentAt !== null) {
        const wait = lastCommentAt + deps.sleepSeconds * 1000 - monotonicNow()
        if (wait > 0 && !(await deps.sleep(wait))) return true
        if (interrupted()) return true
      }
      examined += 1
      // Bài ảnh mở bằng link /photo/ thì trang không có dữ liệu nhúng webapp.video-detail (block chờ tới hết hạn, ra TT10 oan; chạy thật
      // 12/12/2026). Mở /video/<mã> thì TikTok trả đủ dữ liệu và vẫn hiện bài ảnh đó. Link ghi lịch sử giữ nguyên.
      const out = await read(TIKTOK_BLOCKS.video, { url: candidate.url.replace(/\/photo\/(\d+)/, '/video/$1'), videoId: candidate.id })
      if (out.state === 'not_found' || out.state === 'private') { videoLoadFailures = 0; skip(candidate, 'Video không còn hoặc để riêng tư'); continue }
      const notReady = pageNotReady(out, TIKTOK_BLOCKS.video, 'trang video')
      if (notReady) {
        // Một video không tải được thì bỏ video đó; hai video liền nhau thì dừng data (trang TikTok lỗi chung, không phải riêng video).
        videoLoadFailures += 1
        if (videoLoadFailures >= 2) throw notReady
        skip(candidate, 'TikTok chưa tải được video')
        continue
      }
      videoLoadFailures = 0
      const video = obj(out.video)
      const author = obj(video.author)
      const caption = str(video.desc) || candidate.caption
      const entry = { caption }
      if (video.isAd === true) { skip(candidate, 'Video quảng cáo', entry); continue }
      // Thẻ tìm kiếm không ghi lượt xem thì xét theo số của trang video.
      if (!profileGrid && settings.minViews > 0 && candidate.views === null && video.views !== undefined && Number(video.views) < settings.minViews) {
        skip(candidate, `Ít hơn ${settings.minViews} lượt xem`, entry); continue
      }
      const createTime = Number(video.createTime)
      if (maxAgeSeconds !== null && Number.isFinite(createTime) && createTime > 0 && nowSeconds - createTime > maxAgeSeconds) {
        skip(candidate, `Đăng quá ${settings.maxVideoAgeDays} ngày`, entry); continue
      }
      let keywordLog: TiktokSearchLogEntry['keyword'] = null
      if (keywords.length > 0) {
        const text = normalizeForKeywordMatch(caption)
        const matched = keywords.some(keyword => text.includes(keyword))
        keywordLog = { value: deps.captionKeywords, matched }
        if (!matched) { skip(candidate, 'Caption không chứa từ khoá', { ...entry, keyword: keywordLog }); continue }
      }
      let aiLog: TiktokSearchLogEntry['ai'] = null
      if (aiPrompt) {
        const check = await deps.checkCaption(caption)
        if (!check.ok) {
          log.push({ index: log.length + 1, videoId: candidate.id, url: candidate.url, author: candidate.username, caption, status: 'failed',
            reason: 'AI lọc caption lỗi', keyword: keywordLog, ai: { prompt: aiPrompt, result: 'error', raw: '', reason: check.error } })
          throw new Stop(TIKTOK_ERRORS.aiUnavailable, `AI lọc bài tạm thời không dùng được: ${check.error}`, 'before_send', null, 'tiktok:ai')
        }
        aiLog = { prompt: aiPrompt, result: check.matched ? 'matched' : 'not_matched', raw: check.raw, reason: check.reason }
        if (!check.matched) { skip(candidate, 'Caption không đúng ý nghĩa (AI)', { ...entry, keyword: keywordLog, ai: aiLog }); continue }
      }

      // Nội dung comment
      const authorName = str(author.nickname) || str(author.uniqueId) || candidate.username
      const text = normalizeTiktokCommentText(await deps.prepareComment({ authorName, authorId: str(author.uniqueId) || candidate.username }),
        deps.commentMaxChars)
      if (!text) throw new Stop(TIKTOK_ERRORS.undefined, 'Nội dung comment trống', 'before_send', null, 'tiktok:empty_content')

      // Mở khung comment + gõ (chưa gửi gì)
      const typed = await read(TIKTOK_BLOCKS.type, { text })
      if (typed.state === 'disabled') {
        skip(candidate, 'Video tắt bình luận hoặc chỉ cho bạn bè bình luận', { ...entry, keyword: keywordLog, ai: aiLog }); continue
      }
      if (typed.ready !== true) {
        throw new Stop(TIKTOK_ERRORS.boxNotFound, `Không gõ được comment (${str(typed.reason) || 'không thấy ô bình luận'})`, 'before_send',
          TIKTOK_BLOCKS.type, 'tiktok:comment_box')
      }

      // Ghi dấu "sắp gửi" + ghi sổ video rồi mới bấm Đăng
      if (interrupted()) return true
      const step = commentStep(candidate.id)
      if (candidate.url) videoLinks.set(candidate.id, candidate.url)
      attempted += 1
      const begin = await api.beginMilestone(step)
      if (begin !== 'ok') {
        if ('stop' in begin) throw new LeaseStop(begin)
        await report(step, { ok: false, phase: 'before_send', signal: { kind: 'engine', code: `mark_${begin.refused}`, message: begin.refused } })
        throw new LeaseStop({ stop: true, reason: 'stopped' })
      }
      try {
        await deps.markCommented(candidate.id, candidate.url)
      } catch (error) {
        const stop = ledgerStop(error)
        await report(step, await failure(stop))
        throw new LeaseStop({ stop: true, reason: 'stopped' })
      }
      lastBlock = TIKTOK_BLOCKS.submit
      const result = await deps.runBlock(TIKTOK_BLOCKS.submit, { resultWaitMs: 20_000 })
      const logBase = { videoId: candidate.id, url: candidate.url, author: candidate.username, caption, keyword: keywordLog, ai: aiLog }
      if (!result.ok) {
        log.push({ index: log.length + 1, ...logBase, status: 'failed', reason: 'Không xác nhận được comment' })
        const res = await report(step, await failure(new Stop(api.signal.aborted ? 'err_engine_interrupted_while_sending' : TIKTOK_ERRORS.unknown,
          result.error, 'in_flight', TIKTOK_BLOCKS.submit, 'tiktok:submit_failed')))
        if (res.target.done) return true
        continue
      }
      const sent = obj(result.output)
      if (sent.notClicked === true) {
        log.push({ index: log.length + 1, ...logBase, status: 'failed', reason: 'Không bấm được nút Đăng' })
        await report(step, await failure(new Stop(TIKTOK_ERRORS.boxNotFound, 'Không bấm được nút Đăng comment', 'before_send', TIKTOK_BLOCKS.submit,
          'tiktok:not_clicked')))
        return true
      }
      if (sent.posted === true) {
        commented += 1
        lastCommentAt = monotonicNow()
        const cid = str(sent.cid)
        const commentStatus = Number(sent.commentStatus)
        // TT14 (anh chốt 14/12/2026): TikTok trả status 2 lúc đăng là comment bị ẩn với người khác (chỉ tài khoản đăng thấy). Comment đã lên
        // nên vẫn tính lượt, video vẫn ở sổ (không comment lại); dòng lịch sử "thất bại", 3 data liền thì tài khoản nghỉ comment 6 giờ.
        // status 7 (đang xét) tới nay luôn thành công khai (đo 14/12/2026, mục 3.5) nên coi như đã comment.
        const hidden = commentStatus === 2
        const line = `💬 Đã comment vào video của @${candidate.username}: "${shortText(text)}"`
        log.push({ index: log.length + 1, ...logBase, status: hidden ? 'failed' : 'success', reason: hidden ? 'Comment bị TikTok ẩn' : 'Đã comment' })
        if (!hidden) api.progress(line, 'success')
        // Anh chốt 11/12: dòng tiến trình kèm link video.
        if (candidate.url) api.progress(`🔗 ${candidate.url}`, 'info')
        // Chủ video (mục 2.7): trang video có giới thiệu / người theo dõi / số video; trang tài khoản (nguồn theo tài khoản) có thêm link
        // giới thiệu. Ghi vào dòng Lịch sử hành động (tab "Data tìm được") và đẩy Nhóm data ở cuối data.
        const ownerName = str(author.uniqueId).replace(/^@+/, '').toLowerCase() || candidate.username.toLowerCase()
        const bio = str(author.signature) || str(profileOwner.signature)
        const count = (value: unknown): number | null => value === null || value === undefined || value === '' || !Number.isFinite(Number(value))
          ? null : Number(value)
        const owner: TiktokOwnerRecord = {
          username: ownerName, nickname: str(author.nickname) || str(profileOwner.nickname), bio,
          bioLink: tiktokBioLinks(str(author.bioLink) || str(profileOwner.bioLink), bio),
          followers: count(author.followerCount ?? profileOwner.followerCount), videoCount: count(author.videoCount ?? profileOwner.videoCount),
          videoUrl: candidate.url, caption, commentText: text
        }
        owners.push(owner)
        const tiktokData = { tiktok: {
          videoId: candidate.id, url: candidate.url, owner: candidate.username, ownerName: authorName, cid: cid || null,
          commentStatus: Number.isFinite(commentStatus) ? commentStatus : null, ...(hidden ? { hidden: true } : {}), text, caption: caption.slice(0, 1000),
          author: { username: owner.username, nickname: owner.nickname, bio: owner.bio, bioLink: owner.bioLink, followers: owner.followers,
            videoCount: owner.videoCount } } }
        const res = hidden
          ? await report(step, { ...(await failure(new Stop(TIKTOK_ERRORS.hidden, 'TikTok trả comment.status 2: comment chỉ tài khoản đăng thấy',
            'after_send', TIKTOK_BLOCKS.submit, 'tiktok:hidden'))), data: tiktokData })
          : await report(step, { ok: true, customerLog: line, data: tiktokData })
        if (res.target.done) return true
        if (likesLeft > 0 && video.digged !== true && !interrupted()) {
          likesLeft -= 1
          if (await likeVideo(candidate)) return true
        }
        continue
      }
      if (sent.rejected === true) {
        const code = classifyTiktokRejection(sent.statusMsg)
        log.push({ index: log.length + 1, ...logBase, status: 'failed', reason: `TikTok từ chối: ${str(sent.statusMsg) || `mã ${str(sent.statusCode)}`}` })
        // TikTok đã trả lời từ chối: comment không lên, coi như chưa gửi.
        const res = await report(step, await failure(new Stop(code, `TikTok trả lỗi ${str(sent.statusCode)}${sent.statusMsg ? `: ${str(sent.statusMsg)}` : ''}`,
          'before_send', TIKTOK_BLOCKS.submit, `tiktok:rejected:${str(sent.statusCode)}`)))
        if (code !== TIKTOK_ERRORS.rejected || res.target.done) return true
        continue
      }
      if (sent.challenge === true) {
        log.push({ index: log.length + 1, ...logBase, status: 'failed', reason: 'TikTok bắt giải captcha sau khi bấm Đăng' })
        await report(step, await failure(new Stop(TIKTOK_ERRORS.challenge, 'TikTok bắt giải captcha sau khi bấm Đăng', 'in_flight', TIKTOK_BLOCKS.submit,
          'tiktok:challenge')))
        return true
      }
      log.push({ index: log.length + 1, ...logBase, status: 'failed', reason: 'Không xác nhận được comment' })
      const res = await report(step, await failure(new Stop(TIKTOK_ERRORS.unknown, 'Không thấy TikTok trả lời sau khi bấm Đăng', 'in_flight',
        TIKTOK_BLOCKS.submit, 'tiktok:timeout')))
      if (res.target.done) return true
    }
    return false
  }

  try {
    if (settings.source === 'keyword_videos') {
      const keyword = normalizeTiktokKeyword(api.target.name) ?? normalizeTiktokKeyword(api.target.uid)
      if (!keyword) throw new Stop(TIKTOK_ERRORS.noVideo, 'Data không có từ khoá', 'before_send', null, 'tiktok:no_keyword')
      // Tìm kiếm của TikTok xếp theo độ liên quan, nhiều video cũ (đo 11/12/2026: 10/12 video quá 30 ngày): lấy dư để còn đủ video mới.
      const out = await read(TIKTOK_BLOCKS.search, { keyword, want: Math.min(60, Math.max(24, want * 8)), maxScrolls: 5 })
      const notReady = pageNotReady(out, TIKTOK_BLOCKS.search, 'trang tìm kiếm')
      if (notReady) throw notReady
      const candidates = readCandidates(out.videos)
      if (candidates.length === 0) throw new Stop(TIKTOK_ERRORS.noVideo, `Không tìm thấy video cho từ khoá "${keyword}"`, 'before_send', null, 'tiktok:no_video')
      await commentVideos(candidates, want, false)
    } else if (settings.source === 'keyword_accounts') {
      const keyword = normalizeTiktokKeyword(api.target.name) ?? normalizeTiktokKeyword(api.target.uid)
      if (!keyword) throw new Stop(TIKTOK_ERRORS.noVideo, 'Data không có từ khoá', 'before_send', null, 'tiktok:no_keyword')
      // Lấy dư để còn đủ tài khoản chưa xét (trang tải thêm 10 tài khoản mỗi lần cuộn).
      const searchWant = Math.min(100, accountsWanted * 3 + 10)
      const out = await read(TIKTOK_BLOCKS.searchAccounts, { keyword, want: searchWant, maxScrolls: Math.min(8, Math.ceil(searchWant / 10)) })
      const notReady = pageNotReady(out, TIKTOK_BLOCKS.searchAccounts, 'trang tìm tài khoản')
      if (notReady) throw notReady
      const self = str(out.self).replace(/^@+/, '').toLowerCase()
      const found = readAccounts(out.accounts).filter(name => name !== self)
      if (found.length === 0) throw new Stop(TIKTOK_ERRORS.noVideo, `Không tìm thấy tài khoản cho từ khoá "${keyword}"`, 'before_send', null, 'tiktok:no_account')
      let seen: ReadonlySet<string>
      try {
        seen = await deps.loadSeenAccounts(found)
      } catch (error) {
        throw ledgerStop(error)
      }
      const picked = found.filter(name => !seen.has(name)).slice(0, accountsWanted)
      if (picked.length === 0) {
        throw new Stop(TIKTOK_ERRORS.noVideo, `Đã xét hết ${found.length} tài khoản tìm được cho từ khoá "${keyword}"`, 'before_send', null, 'tiktok:no_new_account')
      }
      const markSeen = async (username: string): Promise<void> => {
        try {
          await deps.markSeenAccount(username)
        } catch (error) {
          throw ledgerStop(error)
        }
      }
      for (const username of picked) {
        if (commented >= want || interrupted()) break
        accountsExamined += 1
        const profile = await read(TIKTOK_BLOCKS.profile, { username })
        if (profile.state === 'not_found' || profile.state === 'private') {
          skipAccount(username, 'Tài khoản không tồn tại hoặc để riêng tư')
          await markSeen(username)
          continue
        }
        const profileNotReady = pageNotReady(profile, TIKTOK_BLOCKS.profile, 'trang tài khoản')
        if (profileNotReady) throw profileNotReady
        const candidates = readCandidates(profile.videos)
        if (candidates.length === 0) {
          skipAccount(username, 'Tài khoản chưa có video')
          await markSeen(username)
          continue
        }
        const attemptedBefore = attempted
        if (await commentVideos(candidates, Math.min(perTarget, want - commented), true, obj(profile.owner))) {
          // Dừng giữa tài khoản: đã comment / thử comment video của tài khoản này thì vẫn ghi đã xét (không xét lại ở lượt sau).
          if (attempted > attemptedBefore && !api.signal.aborted) await deps.markSeenAccount(username).catch(() => undefined)
          break
        }
        await markSeen(username)
      }
    } else {
      const parsed = normalizeTiktokUsername(api.target.uid || api.target.name)
      if (!parsed.ok) throw new Stop(TIKTOK_ERRORS.targetNotFound, 'Tài khoản TikTok trong data không hợp lệ', 'before_send', null, 'tiktok:invalid_target')
      const out = await read(TIKTOK_BLOCKS.profile, { username: parsed.username })
      if (out.state === 'not_found') throw new Stop(TIKTOK_ERRORS.targetNotFound, `Không có tài khoản ${parsed.username}`, 'before_send', TIKTOK_BLOCKS.profile, 'tiktok:not_found')
      if (out.state === 'private') throw new Stop(TIKTOK_ERRORS.targetNotFound, `Tài khoản ${parsed.username} để riêng tư`, 'before_send', TIKTOK_BLOCKS.profile, 'tiktok:private')
      const notReady = pageNotReady(out, TIKTOK_BLOCKS.profile, 'trang tài khoản')
      if (notReady) throw notReady
      const candidates = readCandidates(out.videos)
      if (candidates.length === 0) throw new Stop(TIKTOK_ERRORS.noVideo, `${parsed.username} chưa có video`, 'before_send', null, 'tiktok:no_video')
      await commentVideos(candidates, want, true, obj(out.owner))
    }

    await finishLog()
    if (attempted === 0 && !interrupted()) {
      const reason = settings.source === 'keyword_accounts'
        ? `Đã xét ${accountsExamined} tài khoản, ${examined} video, không có video phù hợp`
        : examined > 0 ? `Đã xét ${examined} video, không có video phù hợp` : 'Không có video mới phù hợp'
      await report(endStep('pick'), { ok: false, phase: 'before_send', signal: { kind: 'block', code: 'tiktok:no_video', errorCode: TIKTOK_ERRORS.noVideo, message: reason } })
    }
    return { done: true }
  } catch (error) {
    if (error instanceof LeaseStop) {
      await finishLog()
      return error.stop.reason === 'stopped' || error.stop.reason === 'cancelled' ? { done: true } : error.stop
    }
    if (!(error instanceof Stop)) throw error
    await finishLog()
    try {
      await report(endStep('stop'), await failure(error))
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

/** Tài khoản từ thẻ trang tìm tài khoản (tên viết thường, bỏ trùng, giữ thứ tự của TikTok). */
function readAccounts(value: unknown): string[] {
  const out: string[] = []
  for (const item of Array.isArray(value) ? value : []) {
    const name = str(obj(item).username).replace(/^@+/, '').toLowerCase()
    if (/^[a-z0-9_.]{2,24}$/.test(name) && !out.includes(name)) out.push(name)
  }
  return out
}

/** Video đăng hẹn giờ có mã tạo lúc tải lên, sớm hơn lúc đăng tới 10 ngày: lệch thứ tự trong khoảng này chưa chắc là ghim. */
const SCHEDULED_POST_SECONDS = 10 * 86_400

/**
 * Video ghim theo thứ tự lưới trang tài khoản. Nhãn "Đã ghim" hiện sau lưới 0,2–0,5 giây (đo 12/12/2026) nên block có lúc đọc mất nhãn. Lưới
 * xếp mới nhất trước, TikTok cho ghim tối đa 3 và luôn để ở đầu: trong 3 ô đầu, ô có nhãn hoặc cũ hơn hẳn một video phía sau là video ghim,
 * các ô đứng trước nó cũng là video ghim.
 */
export function withPinnedByOrder<T extends { id: string; pinned: boolean }>(candidates: readonly T[]): T[] {
  const times = candidates.map(c => tiktokIdUnixSeconds(c.id))
  let pinnedCount = 0
  for (let index = 0; index < Math.min(3, candidates.length); index += 1) {
    const own = times[index]
    const outOfOrder = own !== null && times.slice(index + 1).some(time => time !== null && time - own > SCHEDULED_POST_SECONDS)
    if (candidates[index].pinned || outOfOrder) pinnedCount = index + 1
  }
  return candidates.map((candidate, index) => index < pinnedCount && !candidate.pinned ? { ...candidate, pinned: true } : candidate)
}

function readCandidates(value: unknown): Candidate[] {
  const out: Candidate[] = []
  const seen = new Set<string>()
  for (const item of Array.isArray(value) ? value : []) {
    const row = obj(item)
    const id = str(row.id)
    const url = str(row.url)
    if (!/^\d{8,25}$/.test(id) || !/^https:\/\/www\.tiktok\.com\/@[^/]+\/(video|photo)\/\d+/.test(url) || seen.has(id)) continue
    seen.add(id)
    const views = row.views === null || row.views === undefined ? null : Number(row.views)
    out.push({ id, url, username: str(row.username).replace(/^@+/, ''), pinned: row.pinned === true,
      views: views !== null && Number.isFinite(views) ? views : null, caption: str(row.caption) })
  }
  return out
}

// ---------------------------------------------------------------------------------------------------------------------------------------
// AI lọc caption: dùng chung lời dặn + mô hình với bộ lọc bài của Comment seeding Facebook (V640 / V641 / V646: mã chính
// fb_prepare_seeding_iterations_ai_filter_v2 thử 3 lần, mô hình dự phòng fb_ai_content_filter_fallback thử 2 lần).

export const TIKTOK_CAPTION_AI_CODE = 'fb_prepare_seeding_iterations_ai_filter_v2'
export const TIKTOK_CAPTION_AI_FALLBACK_CODE = 'fb_ai_content_filter_fallback'
export const TIKTOK_CAPTION_AI_PLAN: ReadonlyArray<readonly [string, number]> = [[TIKTOK_CAPTION_AI_CODE, 3], [TIKTOK_CAPTION_AI_FALLBACK_CODE, 2]]
/** Nghỉ trước lần thử lại thứ 2, thứ 3… của cùng một mã (như block Facebook). */
export const TIKTOK_CAPTION_AI_RETRY_MS: readonly number[] = [2000, 5000]

/** Nói rõ đây là video: ghi "post" thì AI coi caption là bài chữ, điều kiện có chữ "video" chỉ "khớp một phần" (chạy thật 12/12/2026). */
export const TIKTOK_CAPTION_AI_ENTITY = 'video TikTok, phần chữ dưới đây là caption của video'

/** Tham số gửi AI, như block fb_prepare_seeding_iterations (lời dặn đọc [prompt], [entity_type], [content]). */
export function tiktokCaptionAiPayload(prompt: string, caption: string): Record<string, unknown> {
  const lines = String(prompt || '').split(/\r?\n/).map(line => line.replace(/^\s*(?:[-*•]|\d+[.)])\s*/, '').trim()).filter(Boolean)
  const traits = lines.length > 0 ? lines : [String(prompt || '').trim()].filter(Boolean)
  return {
    prompt,
    criteria: traits.map((trait, index) => `${index + 1}. ${trait}`).join('\n'),
    entity_type: TIKTOK_CAPTION_AI_ENTITY,
    entityType: TIKTOK_CAPTION_AI_ENTITY,
    content: JSON.stringify(String(caption || '')),
    contentText: String(caption || '')
  }
}

/** Câu trả lời của AI (JSON có "matched"); sai khuôn thì null. */
export function parseTiktokCaptionAiResult(content: unknown): { matched: boolean; reason: string; raw: string } | null {
  const raw = typeof content === 'string' ? content.trim() : content == null ? '' : JSON.stringify(content)
  const fenced = raw.match(/```(?:json)?\s*([\s\S]*?)```/i)
  const body = (fenced ? fenced[1] : raw).trim()
  const start = body.indexOf('{')
  const end = body.lastIndexOf('}')
  if (start < 0 || end <= start) return null
  try {
    const parsed = JSON.parse(body.slice(start, end + 1)) as Record<string, unknown>
    const matched = typeof parsed.matched === 'boolean' ? parsed.matched : typeof parsed.match === 'boolean' ? parsed.match : null
    if (matched === null) return null
    return { matched, reason: str(parsed.reason), raw }
  } catch {
    return null
  }
}

/** Lỗi không thử lại được (hết tiền, sai khoá, thiếu cấu hình): chuyển ngay sang mô hình dự phòng. */
export function isHopelessAiError(message: string): boolean {
  return /lỗi (?:400|401|402|403|404)\b|Không tìm thấy cấu hình AI|Thiếu mã cấu hình AI|no credits|insufficient|credit_balance/i.test(message)
}
