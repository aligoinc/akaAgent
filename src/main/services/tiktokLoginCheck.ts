/**
 * Trạng thái đăng nhập tài khoản TikTok (V758). TikTok không có trang "quản lý" để đọc như các trang BĐS: phiên đăng nhập nằm ở cookie
 * `sessionid` (HttpOnly) của tiktok.com trong vùng dữ liệu riêng của tài khoản (persist:account_<id>), có khi đăng nhập, mất khi đăng xuất
 * (đo 11/12/2026 trên tài khoản thử). Đọc cookie không mở trang, không gọi TikTok; cookie còn mà TikTok đã thu phiên thì bộ chạy thấy
 * trang báo chưa đăng nhập và báo TT02 (hạ "chưa đăng nhập").
 *
 * Kiểm khi tab Trình duyệt của tài khoản chuyển trang (chờ TAB_CHECK_DELAY_MS sau lần chuyển cuối, mỗi tài khoản cách nhau ít nhất
 * TAB_CHECK_MIN_GAP_MS) và khi khách bấm "Kiểm tra đăng nhập". Gọi DB: đọc lại tài khoản mỗi lượt kiểm, ghi trạng thái khi đổi.
 *
 * Tài khoản "checkpoint" (TikTok bắt giải captcha, TT01): cookie phiên vẫn còn lúc bị captcha nên cookie không đủ để gỡ. Chỉ gỡ khi trang
 * TikTok đang mở trong tab Trình duyệt của tài khoản đã tải xong, đúng là đang đăng nhập và không có khung captcha (mục 2.13 của phương án).
 */
import type { AutoAccount } from '../../shared/types'
import { isTiktokPlatform, TIKTOK_WEB_ORIGIN } from '../../shared/tiktok'

export const TIKTOK_SESSION_COOKIE = 'sessionid'
export const TAB_CHECK_DELAY_MS = 3_000
export const TAB_CHECK_MIN_GAP_MS = 15_000

export type TiktokLoginResult = 'logged_in' | 'logged_out' | 'challenge' | 'unknown'
/** Trang TikTok đang mở trong tab của tài khoản: còn captcha / không còn / chưa xác định (chưa mở tab, trang khác, chưa tải xong). */
export type TiktokChallengeState = 'challenge' | 'clear' | 'unknown'

export interface TiktokCookieStore {
  get(filter: { url: string; name: string }): Promise<Array<{ value?: string; expirationDate?: number }>>
}

export interface TiktokLoginDeps {
  enabled(): boolean
  getAccount(id: number): Promise<AutoAccount | null>
  cookies(accountId: number): TiktokCookieStore
  setLoginStatus(account: AutoAccount, status: 'đã đăng nhập' | 'chưa đăng nhập'): Promise<void>
  /** Đọc trang TikTok trong tab Trình duyệt của tài khoản; chỉ gọi khi tài khoản đang "checkpoint". */
  readChallenge(accountId: number): Promise<TiktokChallengeState>
  now?(): number
  setTimer?(fn: () => void, ms: number): unknown
  clearTimer?(handle: unknown): void
}

export interface TiktokLoginTab {
  on(event: 'did-navigate', listener: (...args: unknown[]) => void): unknown
  on(event: 'did-navigate-in-page', listener: (event: unknown, url: string, isMainFrame: boolean) => void): unknown
  once(event: 'destroyed', listener: () => void): unknown
}

export async function readTiktokLogin(store: TiktokCookieStore, nowMs = Date.now()): Promise<TiktokLoginResult> {
  try {
    const rows = await store.get({ url: TIKTOK_WEB_ORIGIN, name: TIKTOK_SESSION_COOKIE })
    const live = rows.some(row => String(row.value || '').length > 0 && (!row.expirationDate || row.expirationDate * 1000 > nowMs))
    return live ? 'logged_in' : 'logged_out'
  } catch {
    return 'unknown'
  }
}

/**
 * Script chỉ đọc chạy trong trang của tab. `captchaXpath` là element `tiktok_captcha` trong DB (cùng chỗ tìm với bộ chạy). Trang trắng lúc
 * TikTok chặn tạm (HTTP 403) không có dữ liệu đăng nhập nên ra "unknown", không gỡ nhầm.
 */
export function tiktokChallengeScript(captchaXpath: string): string {
  return `(function () {
    function visible(el) {
      var style = window.getComputedStyle(el); var rect = el.getBoundingClientRect();
      return style.display !== 'none' && style.visibility !== 'hidden' && rect.width > 0 && rect.height > 0;
    }
    if (!/(^|\\.)tiktok\\.com$/.test(location.hostname)) return 'unknown';
    var xpath = ${JSON.stringify(String(captchaXpath || ''))};
    if (xpath) {
      var snap = document.evaluate(xpath, document, null, XPathResult.ORDERED_NODE_SNAPSHOT_TYPE, null);
      for (var i = 0; i < snap.snapshotLength; i++) if (visible(snap.snapshotItem(i))) return 'challenge';
    }
    if (/captcha|verify to continue|xác minh để tiếp tục/i.test(document.title || '')) return 'challenge';
    if (document.readyState === 'loading') return 'unknown';
    var node = document.getElementById('__UNIVERSAL_DATA_FOR_REHYDRATION__');
    if (!node) return 'unknown';
    var context = JSON.parse(node.textContent || '{}').__DEFAULT_SCOPE__;
    context = context && context['webapp.app-context'];
    return context && context.user && context.user.uniqueId ? 'clear' : 'unknown';
  })()`
}

export class TiktokLoginCheck {
  private readonly attached = new WeakSet<object>()
  private readonly timers = new Map<number, unknown>()
  private readonly lastAt = new Map<number, number>()
  private readonly running = new Set<number>()

  constructor(private readonly deps: TiktokLoginDeps) {}

  private now(): number { return this.deps.now ? this.deps.now() : Date.now() }

  /** Kiểm ngay (nút "Kiểm tra đăng nhập"); đang chạy chiến dịch thì chỉ đọc, không đổi trạng thái. */
  async checkNow(account: AutoAccount): Promise<{ result: TiktokLoginResult }> {
    if (!isTiktokPlatform(account.flatformType)) return { result: 'unknown' }
    const result = await readTiktokLogin(this.deps.cookies(account.id), this.now())
    if (result === 'logged_in' && account.loginStatus === 'checkpoint') {
      // Chưa mở tab hoặc trang chưa tải xong cũng giữ "checkpoint": khách phải mở trình duyệt của tài khoản để giải captcha.
      const challenge = await this.deps.readChallenge(account.id).catch(() => 'unknown' as const)
      if (challenge !== 'clear') return { result: 'challenge' }
    }
    if (result === 'logged_in' && account.loginStatus !== 'đã đăng nhập') await this.deps.setLoginStatus(account, 'đã đăng nhập')
    if (result === 'logged_out' && account.loginStatus !== 'chưa đăng nhập' && account.status !== 'đang chạy') {
      await this.deps.setLoginStatus(account, 'chưa đăng nhập')
    }
    return { result }
  }

  /** Gắn vào tab TikTok của tài khoản. Tab được đăng ký lại nhiều lần: mỗi WebContents chỉ gắn một lần. */
  attach(accountId: number, tab: TiktokLoginTab): void {
    if (!Number.isSafeInteger(accountId) || accountId <= 0 || this.attached.has(tab)) return
    this.attached.add(tab)
    tab.on('did-navigate', () => this.schedule(accountId))
    tab.on('did-navigate-in-page', (_event, _url, isMainFrame) => { if (isMainFrame) this.schedule(accountId) })
    tab.once('destroyed', () => this.cancel(accountId))
  }

  cancel(accountId: number): void {
    const handle = this.timers.get(accountId)
    if (handle !== undefined) {
      if (this.deps.clearTimer) this.deps.clearTimer(handle)
      else clearTimeout(handle as ReturnType<typeof setTimeout>)
    }
    this.timers.delete(accountId)
  }

  private schedule(accountId: number): void {
    if (!this.deps.enabled()) return
    this.cancel(accountId)
    const last = this.lastAt.get(accountId)
    const wait = Math.max(TAB_CHECK_DELAY_MS, last === undefined ? 0 : last + TAB_CHECK_MIN_GAP_MS - this.now())
    const fn = () => { this.timers.delete(accountId); void this.run(accountId) }
    this.timers.set(accountId, this.deps.setTimer ? this.deps.setTimer(fn, wait) : setTimeout(fn, wait))
  }

  private async run(accountId: number): Promise<void> {
    if (!this.deps.enabled()) return
    if (this.running.has(accountId)) { this.schedule(accountId); return }
    this.running.add(accountId)
    this.lastAt.set(accountId, this.now())
    try {
      const account = await this.deps.getAccount(accountId)
      if (account) await this.checkNow(account)
    } catch (error) {
      console.warn('[TiktokLogin] kiểm đăng nhập theo tab lỗi:', error instanceof Error ? error.message : error)
    } finally {
      this.running.delete(accountId)
    }
  }
}
