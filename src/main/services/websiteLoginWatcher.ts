/**
 * Kiểm đăng nhập định kỳ của tài khoản Website đăng tin BĐS (tài khoản có web_site). Trước đây không ai kiểm lại, nên khách chỉ biết bị
 * đăng xuất khi chiến dịch báo WP01 (anh chốt 09/12/2026 làm phần kiểm này). Tài khoản theo trang tạo ra "chưa đăng nhập" (từ 10/12/2026;
 * trước đó ghi "đã đăng nhập" nên sai vài phút đầu tới khi vòng kiểm này hạ xuống), vòng kiểm nâng lên khi khách đã đăng nhập trong tab.
 *
 * Mở trang quản lý tin của trang BĐS trong cửa sổ ẩn bằng hồ sơ trình duyệt của tài khoản (cùng cookie với tab Trình duyệt, áp proxy của tài khoản),
 * chạy script chỉ đọc (listingLoginScript), không bấm gì. Kết quả ghi vào auto_accounts.login_status qua updateAccount (nhật ký tài khoản, thông báo
 * "tài khoản bị đăng xuất" và tin nhắc của Trợ lý aka do trigger DB có sẵn lo); bộ lập lịch không chạy chiến dịch của tài khoản chưa đăng nhập,
 * khách đăng nhập lại trong tab Trình duyệt thì lần kiểm sau nâng lại "đã đăng nhập" và chiến dịch chạy tiếp.
 *
 * Nhịp: tài khoản đã đăng nhập 30 phút một lần, chưa đăng nhập 5 phút một lần; tối đa MAX_PER_TICK tài khoản mỗi phút, lần lượt. Hạ xuống
 * "chưa đăng nhập" chỉ khi LOGOUT_CONFIRM lần kiểm liền đều thấy trang đòi đăng nhập (lần thứ hai kiểm lại ngay phút sau); trang đòi xác minh
 * (Cloudflare), chưa tải xong, lỗi mạng thì không đổi gì. Tài khoản đang chạy chiến dịch thì bỏ qua (bộ chạy tự kiểm đăng nhập, WP01).
 * Gọi DB: listAccounts khi có tài khoản tới hạn kiểm, chậm nhất 5 phút một lần (mọi tài khoản đã đăng nhập: 5 phút một lần), updateAccount khi
 * trạng thái đổi.
 */
import { isListingSite, type ListingSite } from '../../shared/listingPost'
import type { AutoAccount } from '../../shared/types'
import type { ListingLoginRead } from './listingReviewWatcher'

export const WEBSITE_LOGIN_TICK_MS = 60_000
/** Đọc lại danh sách tài khoản (tài khoản mới, trạng thái đổi ở nơi khác) ít nhất 5 phút một lần dù chưa tài khoản nào tới hạn kiểm. */
export const WEBSITE_LOGIN_IDLE_MS = 5 * 60_000
export const WEBSITE_LOGIN_FIRST_DELAY_MS = 60_000
export const WEBSITE_LOGIN_EVERY_MS = 30 * 60_000
export const WEBSITE_LOGOUT_EVERY_MS = 5 * 60_000
const MAX_PER_TICK = 3
const LOGOUT_CONFIRM = 2

export type WebsiteLoginStatus = 'đã đăng nhập' | 'chưa đăng nhập'

export interface WebsiteLoginPage {
  checkLogin(signal: AbortSignal): Promise<ListingLoginRead>
  close(): void
}

export interface WebsiteLoginWatcherDeps {
  /** Tổ chức bật đăng tin (web_post.campaigns, chốt lúc đăng nhập). */
  enabled(): boolean
  /** Máy vừa thức sau khi ngủ (bộ giữ máy ngủ): chưa nhận việc mới. */
  canStartWork(): boolean
  listAccounts(): Promise<AutoAccount[]>
  openPage(account: AutoAccount, site: ListingSite, signal: AbortSignal): Promise<WebsiteLoginPage>
  setLoginStatus(account: AutoAccount, status: WebsiteLoginStatus): Promise<void>
  now?(): number
}

/** Tài khoản cần kiểm: tài khoản Website của một trang đăng tin, đang bật, không phải tài khoản Website chung (không web_site). */
export function websiteLoginSite(account: AutoAccount): ListingSite | null {
  if (account.flatformType !== 'web' || account.isActive === false || account.isDelete === true) return null
  return isListingSite(account.webSite) ? account.webSite : null
}

export class WebsiteLoginWatcher {
  private timer: NodeJS.Timeout | null = null
  private controller: AbortController | null = null
  private running: Promise<void> | null = null
  private active = false
  /** Lần kiểm gần nhất và số lần liền thấy trang đòi đăng nhập, theo tài khoản (trong RAM, mất khi thoát app: lần đầu sau khi mở app kiểm ngay). */
  private readonly checkedAt = new Map<number, number>()
  private readonly misses = new Map<number, number>()

  constructor(private readonly deps: WebsiteLoginWatcherDeps) {}

  sync(): void {
    if (this.deps.enabled()) this.start()
    else this.stop()
  }

  start(): void {
    if (this.active) return
    this.active = true
    this.checkedAt.clear()
    this.misses.clear()
    this.schedule(WEBSITE_LOGIN_FIRST_DELAY_MS)
  }

  stop(): void {
    this.active = false
    if (this.timer) clearTimeout(this.timer)
    this.timer = null
    this.controller?.abort()
    this.controller = null
  }

  /**
   * Khách bấm "Kiểm tra đăng nhập" ở menu tài khoản: kiểm ngay một lần, đổi trạng thái theo kết quả (không cần kiểm lại lần hai vì khách chủ động hỏi).
   * Trả kết quả để giao diện báo. Không phụ thuộc vòng kiểm đang bật hay không.
   */
  async checkNow(account: AutoAccount): Promise<{ result: 'logged_in' | 'logged_out' | 'challenge' | 'unknown'; site: ListingSite | null }> {
    const site = websiteLoginSite(account)
    if (!site) return { result: 'unknown', site: null }
    const controller = new AbortController()
    const read = await this.read(account, site, controller.signal)
    this.checkedAt.set(account.id, this.deps.now ? this.deps.now() : Date.now())
    this.misses.delete(account.id)
    if (read.loggedIn) {
      if (account.loginStatus !== 'đã đăng nhập') await this.deps.setLoginStatus(account, 'đã đăng nhập')
      return { result: 'logged_in', site }
    }
    if (read.loginRequired) {
      if (account.loginStatus !== 'chưa đăng nhập') await this.deps.setLoginStatus(account, 'chưa đăng nhập')
      return { result: 'logged_out', site }
    }
    return { result: read.challenge ? 'challenge' : 'unknown', site }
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
      if (!this.deps.canStartWork()) { this.schedule(WEBSITE_LOGIN_TICK_MS); return }
      let next = WEBSITE_LOGIN_IDLE_MS
      this.running = this.runOnce().then(ms => { next = ms }, error => {
        console.warn('[WebsiteLogin] lượt kiểm đăng nhập lỗi:', error instanceof Error ? error.message : error)
      }).finally(() => {
        this.running = null
        this.schedule(next)
      })
    }, ms)
  }

  /** Mốc tới hạn kiểm của tài khoản (ms). */
  private dueAt(account: AutoAccount): number {
    const last = this.checkedAt.get(account.id)
    if (last === undefined) return -Infinity
    // Vừa thấy trang đòi đăng nhập một lần: kiểm lại ngay lượt sau để xác nhận.
    if ((this.misses.get(account.id) || 0) > 0) return last + WEBSITE_LOGIN_TICK_MS
    return last + (account.loginStatus === 'đã đăng nhập' ? WEBSITE_LOGIN_EVERY_MS : WEBSITE_LOGOUT_EVERY_MS)
  }

  private async pass(signal: AbortSignal): Promise<number> {
    const now = () => (this.deps.now ? this.deps.now() : Date.now())
    const accounts = (await this.deps.listAccounts()).filter(account => websiteLoginSite(account) !== null)
    const live = new Set(accounts.map(account => account.id))
    for (const id of Array.from(this.checkedAt.keys())) if (!live.has(id)) { this.checkedAt.delete(id); this.misses.delete(id) }
    const idle = accounts.filter(account => account.status !== 'đang chạy')
    const due = idle.filter(account => this.dueAt(account) <= now())
      .sort((a, b) => (this.checkedAt.get(a.id) ?? -1) - (this.checkedAt.get(b.id) ?? -1))
    for (const account of due.slice(0, MAX_PER_TICK)) {
      if (signal.aborted) break
      await this.checkAccount(account, websiteLoginSite(account)!, signal, now)
    }
    if (due.length > MAX_PER_TICK) return WEBSITE_LOGIN_TICK_MS
    // Lượt kế: lúc tài khoản sớm nhất tới hạn, không quá 5 phút (tài khoản đang chạy chiến dịch xét lại ở lượt 5 phút).
    let next = WEBSITE_LOGIN_IDLE_MS
    for (const account of idle) next = Math.min(next, this.dueAt(account) - now())
    return Math.max(WEBSITE_LOGIN_TICK_MS, next)
  }

  private async read(account: AutoAccount, site: ListingSite, signal: AbortSignal): Promise<ListingLoginRead> {
    let page: WebsiteLoginPage | null = null
    try {
      page = await this.deps.openPage(account, site, signal)
      return await page.checkLogin(signal)
    } catch (error) {
      return { error: error instanceof Error && error.message ? error.message : 'không mở được trang' }
    } finally {
      try { page?.close() } catch { /* cửa sổ đã đóng */ }
    }
  }

  private async checkAccount(account: AutoAccount, site: ListingSite, signal: AbortSignal, now: () => number): Promise<void> {
    const read = await this.read(account, site, signal)
    if (signal.aborted) return
    this.checkedAt.set(account.id, now())
    if (read.loggedIn) {
      this.misses.delete(account.id)
      if (account.loginStatus !== 'đã đăng nhập') await this.deps.setLoginStatus(account, 'đã đăng nhập')
      return
    }
    if (read.loginRequired) {
      const misses = (this.misses.get(account.id) || 0) + 1
      if (misses < LOGOUT_CONFIRM) { this.misses.set(account.id, misses); return }
      this.misses.delete(account.id)
      if (account.loginStatus === 'đã đăng nhập') await this.deps.setLoginStatus(account, 'chưa đăng nhập')
      return
    }
    // Chưa tải xong / đòi xác minh / lỗi: không đổi trạng thái; bỏ lần thấy trang đòi đăng nhập trước đó (chưa xác nhận được), kiểm lại theo nhịp
    // thường để trang lỗi không bị mở mỗi phút.
    this.misses.delete(account.id)
  }
}
