/**
 * Bot sự kiện TikTok: cửa sổ ẩn của một tài khoản TikTok (cùng phân vùng `persist:account_<id>` với tab Trình duyệt, tắt tiếng, không nhận
 * focus, không đổi UA: như cửa sổ chạy chiến dịch TikTok).
 *   - Đọc: mở TikTok Studio → Bình luận, đọc phản hồi `/tiktokstudio/api/web/commentsV2` (mỗi comment có mã, video, người comment, chữ, giờ)
 *     và `/tiktokstudio/api/web/user` (UID của chính tài khoản) bằng `webContents.debugger`. Không bấm gì. Đo thật 14/12/2026.
 *   - Trả lời: chạy block DB "[bot] tiktok_comment_reply" trên cùng cửa sổ (mở trang video, tìm đúng comment, bấm Trả lời, gõ, bấm Đăng).
 *     Block có chốt chặn trong trang: lệnh trả lời không mang đúng mã comment bị chặn trước khi tới TikTok.
 */
import { BrowserWindow } from 'electron'
import { BlockExecutor } from '../../v2/runtime/blockExecutor'
import { PageController } from '../../v2/runtime/pageController'
import type { TiktokEventBotReplyResult } from '../../../shared/tiktokEventBot'
import type { TiktokCommentSession, TiktokReplyInput, TiktokScanResult, TiktokStudioComment } from './tiktokEventBotRuntime'

export const TIKTOK_REPLY_BLOCK = '[bot] tiktok_comment_reply'
const STUDIO_COMMENT_URL = 'https://www.tiktok.com/tiktokstudio/comment'
const SCAN_WAIT_MS = 25_000
const REPLY_TIMEOUT_MS = 150_000

export interface TiktokSessionOptions {
  partition: string
  /** Áp proxy của tài khoản cho phân vùng (dùng lại nếu đã áp). */
  prepare(): Promise<void>
  /** Code block trả lời (đọc từ DB, có bộ đệm). */
  replyCode(): Promise<string>
}

function createHiddenWindow(partition: string): BrowserWindow {
  const win = new BrowserWindow({
    width: 1440,
    height: 900,
    show: false,
    skipTaskbar: true,
    frame: false,
    paintWhenInitiallyHidden: true,
    webPreferences: { partition, sandbox: false, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false, offscreen: true }
  })
  win.setMenuBarVisibility(false)
  const wc = win.webContents
  wc.setBackgroundThrottling(false)
  wc.setAudioMuted(true)
  wc.setWindowOpenHandler(() => ({ action: 'deny' }))
  const guard = (event: Electron.Event, url: string): void => { if (!/^https?:\/\//i.test(url)) event.preventDefault() }
  wc.on('will-navigate', guard)
  wc.on('will-redirect', guard)
  wc.on('render-process-gone', () => { if (!win.isDestroyed()) win.destroy() })
  return win
}

/** Trang đưa cho block, khoá lại được: lượt đã chốt kết quả thì block chạy dở không bấm thêm gì. */
function gatedPage(page: PageController, gate: { stopped: boolean }): PageController {
  return new Proxy(page, {
    get(target, prop) {
      const value: unknown = Reflect.get(target, prop, target)
      if (typeof value !== 'function') return value
      return (...args: unknown[]): unknown => {
        if (gate.stopped) throw new Error('Block bị huỷ')
        return value.apply(target, args)
      }
    }
  })
}

const str = (value: unknown): string => value == null ? '' : String(value)

/** Phản hồi commentsV2 → comment (bỏ dòng thiếu mã / video / giờ). */
export function parseStudioComments(json: unknown): { comments: TiktokStudioComment[]; hasMore: boolean } {
  const root = json && typeof json === 'object' ? json as Record<string, unknown> : {}
  const list = Array.isArray(root.comments) ? root.comments : []
  const comments: TiktokStudioComment[] = []
  for (const raw of list) {
    const c = raw && typeof raw === 'object' ? raw as Record<string, unknown> : {}
    const user = c.user && typeof c.user === 'object' ? c.user as Record<string, unknown> : {}
    const item = c.item && typeof c.item === 'object' ? c.item as Record<string, unknown> : {}
    const commentId = str(c.commentId)
    const videoId = str(item.itemId)
    const createTime = Math.floor(Number(c.createTime))
    if (!/^\d{5,30}$/.test(commentId) || !/^\d{5,30}$/.test(videoId) || !Number.isFinite(createTime) || createTime <= 0) continue
    comments.push({
      commentId, videoId, createTime,
      uid: str(user.uid),
      username: str(user.uniqueId).toLowerCase() || null,
      name: str(user.nickname).slice(0, 200) || null,
      text: str(c.text).slice(0, 500)
    })
  }
  return { comments, hasMore: root.hasMore === true }
}

/** Tên người dùng của chính tài khoản trong phản hồi /tiktokstudio/api/web/user (khoá UniqueId / uniqueId / unique_id, tìm sâu tối đa 6 tầng). */
export function findUniqueId(json: unknown, depth = 0): string | null {
  if (!json || typeof json !== 'object' || depth > 6) return null
  for (const [key, value] of Object.entries(json as Record<string, unknown>)) {
    if (/^unique_?id$/i.test(key) && typeof value === 'string' && /^[A-Za-z0-9._]{2,24}$/.test(value)) return value.toLowerCase()
  }
  for (const value of Object.values(json as Record<string, unknown>)) {
    const found = findUniqueId(value, depth + 1)
    if (found) return found
  }
  return null
}

export class ElectronTiktokCommentSession implements TiktokCommentSession {
  private win: BrowserWindow | null = null
  private page: PageController | null = null
  private destroyed = false
  private prepared = false
  private responses: Array<{ url: string; body: string }> = []
  private pending = new Map<string, string>()

  constructor(private readonly options: TiktokSessionOptions) {}

  private async open(): Promise<{ win: BrowserWindow; page: PageController }> {
    if (this.destroyed) throw new Error('Phiên đã đóng')
    if (this.win && !this.win.isDestroyed() && this.page) return { win: this.win, page: this.page }
    if (!this.prepared) { await this.options.prepare(); this.prepared = true }
    const win = createHiddenWindow(this.options.partition)
    this.win = win
    this.page = new PageController(win.webContents)
    win.on('closed', () => { if (this.win === win) { this.win = null; this.page = null } })
    // Gửi lệnh CDP khi cửa sổ chưa có trang là treo (đo 11/12/2026): mở trang trắng trước.
    await win.loadURL('about:blank')
    const dbg = win.webContents.debugger
    dbg.attach('1.3')
    dbg.on('message', (_event, method, params) => {
      if (method === 'Network.requestWillBeSent') {
        const url = String(params?.request?.url ?? '')
        if (/\/tiktokstudio\/api\/web\/(commentsV2|user)\b/.test(url)) this.pending.set(String(params.requestId), url)
      } else if (method === 'Network.loadingFinished' && this.pending.has(String(params?.requestId))) {
        const requestId = String(params.requestId)
        const url = this.pending.get(requestId) ?? ''
        this.pending.delete(requestId)
        dbg.sendCommand('Network.getResponseBody', { requestId })
          .then((res: { body: string; base64Encoded: boolean }) => {
            this.responses.push({ url, body: res.base64Encoded ? Buffer.from(res.body, 'base64').toString('utf8') : res.body })
          })
          .catch(() => undefined)
      }
    })
    await dbg.sendCommand('Network.enable', { maxResourceBufferSize: 10_000_000, maxTotalBufferSize: 50_000_000 })
    return { win, page: this.page }
  }

  async scan(sinceSec: number, signal: AbortSignal): Promise<TiktokScanResult> {
    try {
      const { win, page } = await this.open()
      this.responses = []
      await page.open(STUDIO_COMMENT_URL, SCAN_WAIT_MS)
      const started = Date.now()
      let pages = 0
      const seen = new Set<string>()
      const comments: TiktokStudioComment[] = []
      let self: { uid: string | null; username: string | null } = { uid: null, username: null }
      let consumed = 0
      let hasMore = false
      let waitingSince = 0
      let pagesAtScroll = 0
      while (Date.now() - started < SCAN_WAIT_MS + pages * 10_000) {
        if (signal.aborted) return { state: 'error', message: 'Bot dừng' }
        await new Promise(resolve => setTimeout(resolve, 700))
        const url = win.webContents.getURL()
        if (/\/login\b/.test(url)) return { state: 'login_required', message: 'TikTok chuyển sang trang đăng nhập' }
        const challenge = await page.evaluate<boolean>(
          "return !!document.querySelector('#captcha-verify-container, #captcha-verify-container-main-page, [class*=\"captcha-verify\"], [class*=\"captcha_verify\"], iframe[src*=\"captcha\"]')"
        ).catch(() => false)
        if (challenge) return { state: 'challenge', message: 'TikTok yêu cầu xác minh' }
        while (consumed < this.responses.length) {
          const response = this.responses[consumed++]
          let json: unknown = null
          try { json = JSON.parse(response.body) } catch { json = null }
          if (/\/user\b/.test(response.url)) {
            const root = json && typeof json === 'object' ? json as Record<string, unknown> : {}
            const uid = str(root.userId)
            if (/^\d{5,30}$/.test(uid)) self = { uid, username: findUniqueId(root) ?? self.username }
            continue
          }
          const parsed = parseStudioComments(json)
          pages += 1
          hasMore = parsed.hasMore
          for (const comment of parsed.comments) {
            if (seen.has(comment.commentId)) continue
            seen.add(comment.commentId)
            comments.push(comment)
          }
        }
        if (pages === 0) continue
        // /tiktokstudio/api/web/user không có tên người dùng (đo 14/12/2026): lấy từ comment của chính tài khoản nếu có.
        if (self.uid && !self.username) self.username = comments.find(comment => comment.uid === self.uid)?.username ?? null
        if (waitingSince) {
          // Vừa cuộn: chờ trang sau tới (tối đa 8 giây), không tới thì dùng những gì đã có.
          if (pages > pagesAtScroll) waitingSince = 0
          else if (Date.now() - waitingSince < 8_000) continue
          else return { state: 'ok', self, comments }
        }
        const oldest = comments.reduce((min, comment) => Math.min(min, comment.createTime), Infinity)
        // Danh sách mới nhất trước, 20 comment mỗi trang: còn trang sau mà comment cũ nhất vẫn sau mốc thì cuộn tải thêm (tối đa 10 trang).
        if (!hasMore || oldest < sinceSec || pages >= 10) return { state: 'ok', self, comments }
        await page.evaluate("document.querySelectorAll('*').forEach(n => { const st = getComputedStyle(n); if (/(auto|scroll)/.test(st.overflowY) && n.scrollHeight > n.clientHeight + 10) n.scrollTop = n.scrollHeight; }); window.scrollTo(0, document.body.scrollHeight); return true;")
          .catch(() => undefined)
        waitingSince = Date.now()
        pagesAtScroll = pages
      }
      return pages > 0 ? { state: 'ok', self, comments } : { state: 'error', message: 'Không đọc được danh sách bình luận ở TikTok Studio' }
    } catch (error) {
      return { state: 'error', message: error instanceof Error ? error.message : String(error) }
    }
  }

  async reply(input: TiktokReplyInput, signal: AbortSignal): Promise<TiktokEventBotReplyResult> {
    const vars: { phase?: string; sent?: { replyId?: unknown; commentStatus?: unknown } } = {}
    let code: string
    try {
      code = await this.options.replyCode()
    } catch (error) {
      return { status: 'failed', code: 'no_block', errorMessage: `Không đọc được block ${TIKTOK_REPLY_BLOCK}` }
    }
    let page: PageController
    try {
      page = (await this.open()).page
    } catch (error) {
      return { status: 'failed', code: 'open_failed', errorMessage: (error instanceof Error ? error.message : String(error)).slice(0, 300) }
    }
    const gate = { stopped: false }
    const aborted = new Promise<'aborted'>(resolve => {
      if (signal.aborted) resolve('aborted')
      else signal.addEventListener('abort', () => resolve('aborted'), { once: true })
    })
    const execution = new BlockExecutor().execute({ code, blockName: TIKTOK_REPLY_BLOCK, timeoutMs: REPLY_TIMEOUT_MS }, {
      input: { ...input }, page: gatedPage(page, gate), vars: vars as Record<string, unknown>, signal
    })
    const raced = await Promise.race([execution, aborted])
    gate.stopped = true
    if (raced !== 'aborted' && raced.success) {
      const out = raced.output as Record<string, unknown>
      const outcome = str(out.outcome)
      const codeOut = str(out.code) || null
      const message = str(out.errorMessage).slice(0, 300)
      if (outcome === 'sent') {
        const status = Number(out.commentStatus)
        return { status: 'sent', replyId: str(out.replyId) || null, commentStatus: Number.isFinite(status) ? status : null }
      }
      if (outcome === 'skipped') return { status: 'skipped', code: codeOut === 'already_replied' ? 'already_replied' : 'comment_gone', errorMessage: message }
      if (outcome === 'failed') return { status: 'failed', code: codeOut || 'send_error', errorMessage: message || 'Trả lời không thành công' }
      return { status: 'unknown', code: codeOut || 'unknown', errorMessage: message || 'Không rõ đã trả lời chưa' }
    }
    // Block bị ngắt hoặc ném lỗi: chưa bấm Đăng thì chắc chắn chưa gửi; đã bấm thì không rõ, không gửi lại.
    const message = raced === 'aborted' ? 'Bot dừng giữa lúc trả lời' : raced.error ?? 'Block trả kết quả lạ'
    this.close()
    // Đã gửi xong, bị ngắt lúc đọc lại trạng thái (TikTok báo "đang xét"): vẫn là đã trả lời, trạng thái theo lần đọc gần nhất.
    if (vars.sent && str(vars.sent.replyId)) {
      const status = Number(vars.sent.commentStatus)
      return { status: 'sent', replyId: str(vars.sent.replyId), commentStatus: Number.isFinite(status) ? status : null }
    }
    if (vars.phase === 'reply_commit') return { status: 'unknown', code: 'interrupted', errorMessage: message.slice(0, 300) }
    return { status: 'failed', code: raced === 'aborted' ? 'app_stopped' : 'block_error', errorMessage: message.slice(0, 300) }
  }

  private close(): void {
    const win = this.win
    this.win = null
    this.page = null
    if (win && !win.isDestroyed()) { try { win.destroy() } catch { /* đã đóng */ } }
  }

  destroy(): void {
    this.destroyed = true
    this.close()
  }
}
