/**
 * Kiểm trên trang lúc khách soạn tin (Đăng tin BĐS, src/shared/listingPostPrecheck.ts): mở trang đăng tin của trang bằng hồ sơ trình duyệt của tài
 * khoản Website (cửa sổ ẩn, áp proxy của tài khoản trước), chạy block "[engine] web_post_<trang>_precheck" của DB rồi đóng cửa sổ. Block chỉ chọn
 * địa chỉ / đọc liên hệ, không gửi gì.
 *
 * Tài khoản đang chạy chiến dịch thì không mở (trang của hai cửa sổ dùng chung bản nháp trên máy, ví dụ Mua Bán): trả "không kiểm được".
 * Mỗi tài khoản một lượt kiểm một lúc, toàn app tối đa hai cửa sổ kiểm cùng lúc.
 *
 * Không phụ thuộc Electron ở phần logic: bài kiểm chạy runListingPrecheck với deps giả (scripts/listing-post/precheck-smoke.cjs).
 */
import {
  LISTING_PRECHECK_BLOCKS, listingPrecheckResultOf, type ListingPrecheckRequest, type ListingPrecheckResult
} from '../../shared/listingPostPrecheck'
import { isListingSite } from '../../shared/listingPost'
import type { AutoAccount } from '../../shared/types'

export class ListingPrecheckError extends Error {}

export interface ListingPrecheckPage {
  run(code: string, name: string, input: Record<string, unknown>, signal: AbortSignal): Promise<{ ok: boolean; output?: Record<string, unknown>; error?: string }>
  close(): void
}

export interface ListingPrecheckDeps {
  staffId: () => number | null
  getAccount(id: number, signal: AbortSignal): Promise<AutoAccount | null>
  loadBlock(name: string, signal: AbortSignal): Promise<string | null>
  /** Áp proxy của tài khoản rồi mở cửa sổ ẩn với hồ sơ trình duyệt của tài khoản. */
  openPage(account: AutoAccount, signal: AbortSignal): Promise<ListingPrecheckPage>
  timeoutMs?: number
}

const MAX_WINDOWS = 2
let openWindows = 0
const windowWaiters: Array<() => void> = []
const accountLocks = new Map<number, Promise<unknown>>()

async function acquireWindow(signal: AbortSignal): Promise<() => void> {
  while (openWindows >= MAX_WINDOWS) {
    await new Promise<void>((resolve, reject) => {
      const onAbort = () => reject(signal.reason ?? new Error('Đã huỷ.'))
      windowWaiters.push(() => { signal.removeEventListener('abort', onAbort); resolve() })
      signal.addEventListener('abort', onAbort, { once: true })
    })
  }
  openWindows++
  return () => {
    openWindows--
    windowWaiters.shift()?.()
  }
}

function validRequest(raw: ListingPrecheckRequest): ListingPrecheckRequest {
  if (!raw || !isListingSite(raw.site)) throw new ListingPrecheckError('Trang không hợp lệ.')
  const accountId = Math.floor(Number(raw.accountId))
  if (!Number.isSafeInteger(accountId) || accountId <= 0) throw new ListingPrecheckError('Tài khoản không hợp lệ.')
  const values = raw.values && typeof raw.values === 'object' && !Array.isArray(raw.values) ? raw.values : {}
  if (JSON.stringify(values).length > 20_000) throw new ListingPrecheckError('Dữ liệu kiểm quá lớn.')
  return { site: raw.site, accountId, values, poster: typeof raw.poster === 'string' ? raw.poster.slice(0, 60) : null }
}

export async function runListingPrecheck(raw: ListingPrecheckRequest, signal: AbortSignal, deps: ListingPrecheckDeps): Promise<ListingPrecheckResult> {
  const request = validRequest(raw)
  const account = await deps.getAccount(request.accountId, signal)
  const staffId = deps.staffId()
  if (!account || account.flatformType !== 'web' || account.webSite !== request.site || (account.staffId != null && staffId != null && account.staffId !== staffId)) {
    throw new ListingPrecheckError('Tài khoản không phải tài khoản của trang này.')
  }
  if (account.status === 'đang chạy') return { status: 'unchecked', reason: 'busy' }

  // Một lượt kiểm mỗi tài khoản một lúc (cùng hồ sơ trình duyệt).
  const previous = accountLocks.get(account.id) || Promise.resolve()
  let releaseLock!: () => void
  const lock = new Promise<void>(resolve => { releaseLock = resolve })
  const chained = previous.catch(() => undefined).then(() => lock)
  accountLocks.set(account.id, chained)
  try {
    await previous.catch(() => undefined)
    signal.throwIfAborted()
    const code = await deps.loadBlock(LISTING_PRECHECK_BLOCKS[request.site], signal)
    if (!code) return { status: 'unchecked', reason: 'error', message: 'chưa tải được bước kiểm' }
    const releaseWindow = await acquireWindow(signal)
    let page: ListingPrecheckPage | null = null
    const timeout = new AbortController()
    const timer = setTimeout(() => timeout.abort(new Error('Kiểm trên trang quá lâu')), deps.timeoutMs ?? 120_000)
    const onAbort = () => timeout.abort(signal.reason)
    signal.addEventListener('abort', onAbort, { once: true })
    try {
      page = await deps.openPage(account, timeout.signal)
      const result = await page.run(code, LISTING_PRECHECK_BLOCKS[request.site], { values: request.values, poster: request.poster || '', waitMs: 30_000 }, timeout.signal)
      signal.throwIfAborted()
      return result.ok ? listingPrecheckResultOf(result.output || {}) : listingPrecheckResultOf(null, result.error)
    } finally {
      clearTimeout(timer)
      signal.removeEventListener('abort', onAbort)
      try { page?.close() } catch { /* cửa sổ đã đóng */ }
      releaseWindow()
    }
  } finally {
    releaseLock()
    if (accountLocks.get(account.id) === chained) accountLocks.delete(account.id)
  }
}

/** Phần Electron: hồ sơ trình duyệt + proxy của tài khoản, cửa sổ ẩn, block của DB. */
export async function createDesktopListingPrecheckDeps(options: {
  proxyRuntime: import('./proxyRuntimeService').ProxyRuntimeService
}): Promise<ListingPrecheckDeps> {
  const { BrowserWindow } = await import('electron')
  const { PageController } = await import('../v2/runtime/pageController')
  const { BlockExecutor } = await import('../v2/runtime/blockExecutor')
  const { loadWebScanBlocks } = await import('../data/repositories/webScanRepository')
  const { getAccount } = await import('../data/repositories/accountRepository')
  const { getCurrentUser } = await import('../data/currentUser')
  const executor = new BlockExecutor()
  return {
    staffId: () => getCurrentUser()?.staffId ?? null,
    getAccount: (id, signal) => getAccount(id, signal),
    loadBlock: async (name, signal) => (await loadWebScanBlocks([name], signal)).get(name) ?? null,
    openPage: async (account, signal) => {
      // Tài khoản có proxy: áp proxy vào hồ sơ trình duyệt trước khi mở trang (không đọc được proxy thì dừng, không chạy bằng mạng của máy).
      await options.proxyRuntime.prepareAccountSession(account, { reuseApplied: true })
      signal.throwIfAborted()
      // Giữ UA thật của Electron như cửa sổ chạy ngầm của tài khoản Website (Cloudflare của batdongsan bắt xác minh mãi với UA giả).
      const win = new BrowserWindow({
        width: 1366, height: 900, show: false, skipTaskbar: true, frame: false, paintWhenInitiallyHidden: true,
        webPreferences: {
          partition: options.proxyRuntime.getAccountPartition(account.id), sandbox: true, contextIsolation: true, nodeIntegration: false,
          backgroundThrottling: false, offscreen: true
        }
      })
      const wc = win.webContents
      wc.setAudioMuted(true)
      wc.setWindowOpenHandler(() => ({ action: 'deny' }))
      const ses = wc.session
      const noDownload = (event: Electron.Event, _item: Electron.DownloadItem, contents: Electron.WebContents) => { if (contents === wc) event.preventDefault() }
      ses.on('will-download', noDownload)
      const page = new PageController(wc, { immediateScripts: true })
      return {
        run: async (code, name, input, runSignal) => {
          // Electron 33: lời gọi đang chờ trên trang không tự kết thúc khi cửa sổ bị huỷ, nên thôi chờ ngay khi huỷ / hết giờ.
          const aborted = new Promise<{ ok: false; error: string }>(resolve => {
            if (runSignal.aborted) resolve({ ok: false, error: 'Đã huỷ.' })
            runSignal.addEventListener('abort', () => resolve({ ok: false, error: runSignal.reason instanceof Error ? runSignal.reason.message : 'Đã huỷ.' }), { once: true })
          })
          const executed = executor.execute({ code, blockName: name, timeoutMs: 110_000 }, { input, page, vars: {}, signal: runSignal })
            .then(result => result.success
              ? { ok: true, output: (result.output || {}) as Record<string, unknown> }
              : { ok: false, error: result.error || 'Bước kiểm lỗi không rõ' })
          return Promise.race([executed, aborted])
        },
        close: () => {
          ses.removeListener('will-download', noDownload)
          if (!win.isDestroyed()) win.destroy()
        }
      }
    }
  }
}
