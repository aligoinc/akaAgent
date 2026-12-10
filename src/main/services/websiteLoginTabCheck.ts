/**
 * Kiểm đăng nhập tài khoản Website đăng tin BĐS ngay khi tab Trình duyệt của tài khoản chuyển trang (anh: "Làm cả hai" 10/12/2026). Vòng kiểm
 * định kỳ (websiteLoginWatcher.ts) chỉ kiểm tài khoản chưa đăng nhập 5 phút một lần, nên khách đăng nhập xong trong tab phải chờ tới 5 phút
 * trạng thái mới lên "đã đăng nhập". Đăng nhập xong các trang này đều chuyển trang / tải lại, nên nghe sự kiện chuyển trang của tab rồi kiểm.
 *
 * Mỗi tài khoản: chờ TAB_CHECK_DELAY_MS sau lần chuyển trang cuối (trang thường chuyển vài lần liền), mỗi lần kiểm cách nhau ít nhất
 * TAB_CHECK_MIN_GAP_MS (chuyển trang trong lúc đó thì hẹn lại tới khi hết khoảng cách, không bỏ). Chỉ kiểm tài khoản có trang, đang "chưa đăng
 * nhập" (hoặc checkpoint) và không chạy chiến dịch; kiểm bằng WebsiteLoginWatcher.checkNow (cửa sổ ẩn, chỉ đọc), như nút "Kiểm tra đăng nhập".
 * Gọi DB: đọc lại tài khoản một lần mỗi lượt kiểm (tối đa một lần mỗi TAB_CHECK_MIN_GAP_MS mỗi tài khoản, chỉ khi tab chuyển trang).
 */
import type { AutoAccount } from '../../shared/types'
import { websiteLoginSite } from './websiteLoginWatcher'

export const TAB_CHECK_DELAY_MS = 3_000
export const TAB_CHECK_MIN_GAP_MS = 20_000

/** Phần của WebContents mà bộ kiểm dùng (bài kiểm truyền bản giả). */
export interface WebsiteLoginTab {
  on(event: 'did-navigate', listener: (...args: unknown[]) => void): unknown
  on(event: 'did-navigate-in-page', listener: (event: unknown, url: string, isMainFrame: boolean) => void): unknown
  once(event: 'destroyed', listener: () => void): unknown
}

export interface WebsiteLoginTabCheckDeps {
  /** Tổ chức bật đăng tin (web_post.campaigns, chốt lúc đăng nhập). */
  enabled(): boolean
  getAccount(id: number): Promise<AutoAccount | null>
  checkNow(account: AutoAccount): Promise<unknown>
  now?(): number
  setTimer?(fn: () => void, ms: number): unknown
  clearTimer?(handle: unknown): void
}

export class WebsiteLoginTabCheck {
  private readonly attached = new WeakSet<object>()
  private readonly timers = new Map<number, unknown>()
  private readonly lastAt = new Map<number, number>()
  private readonly running = new Set<number>()

  constructor(private readonly deps: WebsiteLoginTabCheckDeps) {}

  /** Gắn vào tab của tài khoản Website. Tab được đăng ký lại nhiều lần: mỗi WebContents chỉ gắn một lần. */
  attach(accountId: number, tab: WebsiteLoginTab): void {
    if (!Number.isSafeInteger(accountId) || accountId <= 0 || this.attached.has(tab)) return
    this.attached.add(tab)
    tab.on('did-navigate', () => this.schedule(accountId))
    tab.on('did-navigate-in-page', (_event, _url, isMainFrame) => { if (isMainFrame) this.schedule(accountId) })
    tab.once('destroyed', () => this.cancel(accountId))
  }

  cancel(accountId: number): void {
    const handle = this.timers.get(accountId)
    if (handle !== undefined) this.clear(handle)
    this.timers.delete(accountId)
  }

  private now(): number {
    return this.deps.now ? this.deps.now() : Date.now()
  }

  private clear(handle: unknown): void {
    if (this.deps.clearTimer) this.deps.clearTimer(handle)
    else clearTimeout(handle as ReturnType<typeof setTimeout>)
  }

  private schedule(accountId: number): void {
    if (!this.deps.enabled()) return
    this.cancel(accountId)
    const last = this.lastAt.get(accountId)
    const wait = Math.max(TAB_CHECK_DELAY_MS, last === undefined ? 0 : last + TAB_CHECK_MIN_GAP_MS - this.now())
    const fn = () => {
      this.timers.delete(accountId)
      void this.run(accountId)
    }
    this.timers.set(accountId, this.deps.setTimer ? this.deps.setTimer(fn, wait) : setTimeout(fn, wait))
  }

  private async run(accountId: number): Promise<void> {
    if (!this.deps.enabled()) return
    // Lượt trước chưa xong (trang tải chậm): hẹn lại thay vì bỏ, để lần chuyển trang này vẫn được kiểm.
    if (this.running.has(accountId)) { this.schedule(accountId); return }
    this.running.add(accountId)
    this.lastAt.set(accountId, this.now())
    try {
      const account = await this.deps.getAccount(accountId)
      if (!account || !websiteLoginSite(account)) return
      if (account.loginStatus === 'đã đăng nhập' || account.status === 'đang chạy') return
      await this.deps.checkNow(account)
    } catch (error) {
      console.warn('[WebsiteLogin] kiểm đăng nhập theo tab lỗi:', error instanceof Error ? error.message : error)
    } finally {
      this.running.delete(accountId)
    }
  }
}
