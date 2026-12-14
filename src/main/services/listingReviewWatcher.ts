/**
 * Theo dõi trạng thái duyệt của tin đã đăng (đợt 3). Theo lịch của DB (RPC review_due: lần đầu 10 phút sau khi đăng, giãn dần, thôi khi tin đã
 * hiển thị / bị từ chối / quá 7 ngày), mở trang quản lý tin của trang BĐS trong cửa sổ ẩn bằng hồ sơ trình duyệt của tài khoản Website (cookie,
 * proxy của tài khoản), đọc trạng thái bằng script chỉ đọc (listingReviewPage.ts), lưu kết quả (review_save) và ghi một dòng vào lịch sử chạy của
 * chiến dịch khi trạng thái đổi. Không bấm gì trên trang.
 *
 * Gọi DB: một lần review_due mỗi lượt (lượt kế tiếp theo giờ DB trả, 1–30 phút), một lần review_save cho mỗi tin đã đọc.
 */
import { BrowserWindow } from 'electron'
import type { AutoAccount } from '../../shared/types'
import {
  LISTING_REVIEW_PAGE_URLS, listingReviewText, type ListingReviewRead, type ListingReviewRow, type ListingReviewStatus
} from '../../shared/listingPostReview'
import { LISTING_SITE_LABELS, type ListingSite } from '../../shared/listingPost'
import { listingLoginScript, listingReviewScript } from './listingReviewPage'

const MIN_DELAY_MS = 60_000
const MAX_DELAY_MS = 30 * 60_000
const FAIL_DELAY_MS = 5 * 60_000
const FIRST_DELAY_MS = 90_000
const PAGE_TIMEOUT_MS = 45_000
const SCRIPT_TIMEOUT_MS = 30_000
const POLL_MS = 1_000
/** Chưa thấy tin trong Quản lý tin ngay sau khi đăng (trang chưa kịp liệt kê): chỉ ghi "không thấy tin" từ lần đọc thứ ba. */
const MISSING_AFTER_CHECKS = 2

/** Kết quả kiểm đăng nhập trang (listingLoginScript). */
export type ListingLoginRead = { loggedIn?: boolean; loginRequired?: boolean; pending?: boolean; challenge?: boolean; error?: string }

export interface ListingReviewPage {
  read(listingId: string, signal: AbortSignal): Promise<ListingReviewRead>
  /** Tài khoản còn đăng nhập trang không (vòng kiểm đăng nhập tài khoản Website). */
  checkLogin(signal: AbortSignal): Promise<ListingLoginRead>
  close(): void
}

export interface ListingReviewWatcherDeps {
  /** Tổ chức bật đăng tin (web_post.campaigns, chốt lúc đăng nhập). */
  enabled(): boolean
  /** Máy vừa thức sau khi ngủ (bộ giữ máy ngủ): chưa nhận việc mới. */
  canStartWork(): boolean
  due(): Promise<{ items: ListingReviewRow[]; nextAt: string | null }>
  save(id: number, result: { error: string } | { status: ListingReviewStatus; siteStatus?: string; reason?: string; link?: string }):
    Promise<{ changed: boolean; previous: ListingReviewStatus | null; item: ListingReviewRow | null }>
  log(campaignId: number, text: string): Promise<void>
  getAccount(accountId: number): Promise<AutoAccount | null>
  openPage(account: AutoAccount, site: ListingSite, signal: AbortSignal): Promise<ListingReviewPage>
  /** Lỗi không phải tạm thời (tính năng tắt / chưa có trên DB / hết phiên): ngừng tới lần start sau. */
  isFatal(error: unknown): boolean
  now?(): number
}

export class ListingReviewWatcher {
  private timer: NodeJS.Timeout | null = null
  private controller: AbortController | null = null
  private running: Promise<void> | null = null
  private active = false

  constructor(private readonly deps: ListingReviewWatcherDeps) {}

  /** Bật theo phiên đăng nhập: tổ chức không bật đăng tin thì không làm gì (không gọi DB). */
  sync(): void {
    if (this.deps.enabled()) this.start()
    else this.stop()
  }

  start(): void {
    if (this.active) return
    this.active = true
    this.schedule(FIRST_DELAY_MS)
  }

  stop(): void {
    this.active = false
    if (this.timer) clearTimeout(this.timer)
    this.timer = null
    this.controller?.abort()
    this.controller = null
  }

  /** Chạy một lượt ngay (bài kiểm). Trả số ms tới lượt kế. */
  async runOnce(): Promise<number> {
    const controller = new AbortController()
    this.controller = controller
    try {
      return await this.pass(controller.signal)
    } finally {
      if (this.controller === controller) this.controller = null
    }
  }

  private schedule(ms: number): void {
    if (!this.active) return
    if (this.timer) clearTimeout(this.timer)
    this.timer = setTimeout(() => {
      this.timer = null
      if (!this.active || this.running) return
      if (!this.deps.canStartWork()) { this.schedule(MIN_DELAY_MS); return }
      this.running = this.runOnce().then(next => this.schedule(next), error => {
        if (this.deps.isFatal(error)) { this.stop(); return }
        console.warn('[ListingReview] lượt đọc trạng thái lỗi:', error instanceof Error ? error.message : error)
        this.schedule(FAIL_DELAY_MS)
      }).finally(() => { this.running = null })
    }, ms)
  }

  private async pass(signal: AbortSignal): Promise<number> {
    const now = () => (this.deps.now ? this.deps.now() : Date.now())
    const { items, nextAt } = await this.deps.due()
    const byAccount = new Map<number, ListingReviewRow[]>()
    for (const row of items) byAccount.set(row.accountId, [...(byAccount.get(row.accountId) || []), row])
    for (const [accountId, rows] of byAccount) {
      if (signal.aborted) break
      await this.readAccount(accountId, rows, signal)
    }
    if (items.length >= 30) return MIN_DELAY_MS
    const next = nextAt ? Date.parse(nextAt) - now() : MAX_DELAY_MS
    return Math.min(MAX_DELAY_MS, Math.max(MIN_DELAY_MS, Number.isFinite(next) ? next + 2_000 : MAX_DELAY_MS))
  }

  private async readAccount(accountId: number, rows: ListingReviewRow[], signal: AbortSignal): Promise<void> {
    const account = await this.deps.getAccount(accountId).catch(() => null)
    if (!account || account.flatformType !== 'web') {
      for (const row of rows) await this.deps.save(row.id, { error: 'Không đọc được tài khoản Website' })
      return
    }
    // Một tài khoản chỉ đăng lên một trang: mở trang quản lý tin một lần cho mọi tin tới lượt của tài khoản.
    const bySite = new Map<ListingSite, ListingReviewRow[]>()
    for (const row of rows) bySite.set(row.site, [...(bySite.get(row.site) || []), row])
    for (const [site, siteRows] of bySite) {
      let page: ListingReviewPage | null = null
      try {
        page = await this.deps.openPage(account, site, signal)
        for (const row of siteRows) {
          if (signal.aborted) return
          await this.readRow(page, row, signal)
        }
      } catch (error) {
        if (signal.aborted) return
        const message = error instanceof Error && error.message ? error.message : 'không mở được trang quản lý tin'
        for (const row of siteRows) await this.deps.save(row.id, { error: message.slice(0, 280) }).catch(() => undefined)
      } finally {
        try { page?.close() } catch { /* cửa sổ đã đóng */ }
      }
    }
  }

  private async readRow(page: ListingReviewPage, row: ListingReviewRow, signal: AbortSignal): Promise<void> {
    const name = LISTING_SITE_LABELS[row.site]
    let read: ListingReviewRead
    try {
      read = await page.read(row.listingId, signal)
    } catch (error) {
      read = { error: error instanceof Error && error.message ? error.message : 'không đọc được trang' }
    }
    if (signal.aborted) return
    const error = read.loginRequired ? `Tài khoản chưa đăng nhập ${name}` : read.challenge ? `${name} đang đòi xác minh (Cloudflare)`
      : read.pending ? `Trang quản lý tin của ${name} chưa tải xong` : read.error ? read.error
      : !read.status ? 'Không đọc được trạng thái tin' : ''
    if (error) { await this.deps.save(row.id, { error: error.slice(0, 280) }); return }
    // Tin vừa đăng chưa có trong danh sách của trang: chờ thêm vài lần đọc rồi mới ghi "không thấy tin".
    if (read.status === 'missing' && row.status !== 'missing' && row.checkCount < MISSING_AFTER_CHECKS) {
      await this.deps.save(row.id, { error: 'Chưa thấy tin trong trang quản lý tin' })
      return
    }
    const saved = await this.deps.save(row.id, { status: read.status!, siteStatus: read.siteStatus || undefined, reason: read.reason || undefined,
      link: read.link || undefined })
    if (!saved.changed || !saved.item) return
    const item = saved.item
    await this.deps.log(item.campaignId, listingReviewText(item.site, item.listingId, item.status, { link: item.link, reason: item.reason, siteStatus: item.siteStatus }))
      .catch(error => console.warn('[ListingReview] ghi lịch sử chiến dịch lỗi:', error instanceof Error ? error.message : error))
  }
}

/**
 * Trang đọc trạng thái thật: cửa sổ ẩn, hồ sơ trình duyệt của tài khoản (persist:account_<id>, cùng cookie với tab Trình duyệt), mở trang quản lý
 * tin rồi chạy script đọc cho từng tin. Không cho mở cửa sổ mới, không tải tệp, tắt tiếng.
 */
export function openListingReviewPage(partition: string, site: ListingSite, options: { pageTimeoutMs?: number; url?: string } = {}): ListingReviewPage {
  const win = new BrowserWindow({
    width: 1366, height: 900, show: false, skipTaskbar: true, frame: false, paintWhenInitiallyHidden: true,
    webPreferences: { partition, sandbox: true, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false, offscreen: true }
  })
  const wc = win.webContents
  wc.setAudioMuted(true)
  wc.setWindowOpenHandler(() => ({ action: 'deny' }))
  const ses = wc.session
  const noDownload = (event: Electron.Event, _item: Electron.DownloadItem, contents: Electron.WebContents) => { if (contents === wc) event.preventDefault() }
  ses.on('will-download', noDownload)
  let failed = ''
  wc.on('did-fail-load', (_event, code, description, _url, isMainFrame) => { if (isMainFrame && code !== -3) failed = description || String(code) })
  // loadURL chỉ xong khi mọi tài nguyên tải xong (trang có quảng cáo treo lâu): không chờ, đọc theo nhịp.
  wc.loadURL(options.url || LISTING_REVIEW_PAGE_URLS[site]).catch(() => undefined)
  const timeout = options.pageTimeoutMs ?? PAGE_TIMEOUT_MS
  const closed = new Promise<null>(resolve => win.once('closed', () => resolve(null)))
  const run = <T extends { pending?: boolean }>(script: string) => async (signal: AbortSignal): Promise<T> => {
    const started = Date.now()
    const aborted = new Promise<null>(resolve => signal.addEventListener('abort', () => resolve(null), { once: true }))
    let last = { pending: true } as T
    while (Date.now() - started < timeout) {
      if (signal.aborted) throw signal.reason ?? new Error('Đã huỷ.')
      if (win.isDestroyed()) throw new Error('Cửa sổ đọc trạng thái đã đóng')
      if (failed) throw new Error(`Không mở được trang quản lý tin (${failed})`)
      let timer: NodeJS.Timeout | undefined
      // Electron 33: lời gọi executeJavaScript đang chờ không tự kết thúc khi cửa sổ bị huỷ, nên tự đặt hạn và thôi chờ khi dừng / đóng cửa sổ.
      const result = await Promise.race([
        wc.mainFrame.executeJavaScript(script).catch(() => null) as Promise<T | null>,
        new Promise<null>(resolve => { timer = setTimeout(() => resolve(null), SCRIPT_TIMEOUT_MS) }),
        aborted, closed
      ]).finally(() => clearTimeout(timer))
      if (result && !result.pending) return result
      if (result) last = result
      if (signal.aborted || win.isDestroyed()) continue
      await Promise.race([new Promise(resolve => setTimeout(resolve, POLL_MS)), aborted, closed])
    }
    return last
  }
  return {
    read: (listingId, signal) => run<ListingReviewRead>(listingReviewScript(site, listingId))(signal),
    checkLogin: signal => run<ListingLoginRead>(listingLoginScript(site))(signal),
    close: () => {
      ses.removeListener('will-download', noDownload)
      if (!win.isDestroyed()) win.destroy()
    }
  }
}
