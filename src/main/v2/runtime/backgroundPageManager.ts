import { BrowserWindow } from 'electron'
import { PageController, isNavigationAbortError } from './pageController'

const PLATFORM_URLS: Record<string, string> = {
  facebook: 'https://www.facebook.com',
  tiktok: 'https://www.tiktok.com',
  shopee: 'https://banhang.shopee.vn',
  instagram: 'https://www.instagram.com'
}

/** UA của cửa sổ ẩn Facebook (chiến dịch, quét data, bot từ khoá). */
export const DEFAULT_USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'

interface BackgroundPageEntry {
  win: BrowserWindow
  page: PageController
}

interface TemporaryPageEntry {
  page: PageController
  destroy: () => void
  navigationFailed?: () => boolean
  onClosed?: (listener: () => void) => () => void
}

/**
 * Hidden offscreen pages for scheduler runs.
 * They share the same persistent partition as the visible webview tabs, so login/session state stays intact
 * while the main app window can remain minimized.
 */
export class BackgroundPageManager {
  private pages = new Map<number, BackgroundPageEntry>()
  private temporaryPages = new Set<BrowserWindow>()

  getOrCreate(accountId: number, platformType: string): PageController {
    if (String(platformType || '').toLowerCase() === 'zalo') {
      throw new Error('Zalo chỉ chạy qua API của phiên tài khoản; không được mở trang nền thứ hai')
    }
    const existing = this.pages.get(accountId)
    if (existing && !existing.win.isDestroyed() && existing.page.isConnected()) {
      return existing.page
    }

    const win = new BrowserWindow({
      width: 1920,
      height: 1080,
      show: false,
      skipTaskbar: true,
      frame: false,
      paintWhenInitiallyHidden: true,
      webPreferences: {
        partition: `persist:account_${accountId}`,
        sandbox: false,
        contextIsolation: true,
        nodeIntegration: false,
        backgroundThrottling: false,
        offscreen: true
      }
    })

    win.setMenuBarVisibility(false)
    // V618: tài khoản Website giữ UA thật của Electron (Cloudflare của batdongsan bắt xác minh mãi với UA giả; cookie xác minh gắn với UA).
    // V758: tài khoản TikTok cũng giữ UA thật (UA giả lệch dấu vân tay trình duyệt; tab Trình duyệt của tài khoản dùng cùng UA).
    if (platformType !== 'web' && platformType !== 'tiktok') win.webContents.setUserAgent(DEFAULT_USER_AGENT)
    win.webContents.setBackgroundThrottling(false)
    // Cửa sổ ẩn không ai xem: tắt tiếng để video tự phát trong feed không phát ra loa máy khách.
    // Tắt ở cấp app, trang không thấy (video vẫn phát, video.muted vẫn false).
    win.webContents.setAudioMuted(true)
    win.webContents.on('render-process-gone', () => this.destroy(accountId))
    win.on('closed', () => this.pages.delete(accountId))

    // Tài khoản Website: script chạy ngay, không đợi trang tải xong hẳn (xem PageControllerOptions.immediateScripts).
    const page = new PageController(win.webContents, { immediateScripts: platformType === 'web' || platformType === 'tiktok' })
    this.pages.set(accountId, { win, page })

    const initialUrl = PLATFORM_URLS[platformType] || 'about:blank'
    page.navigate(initialUrl).catch((err) => {
      if (isNavigationAbortError(err)) return
      console.warn(`[BackgroundPageManager] Failed to load ${initialUrl}:`, err)
    })

    return page
  }

  createTemporary(accountId: number, platformType: string, webOnly = false): TemporaryPageEntry {
    if (String(platformType || '').toLowerCase() === 'zalo') {
      throw new Error('Zalo chỉ chạy qua API của phiên tài khoản; không được mở trang tạm thứ hai')
    }
    const win = new BrowserWindow({
      width: 1920,
      height: 1080,
      show: false,
      skipTaskbar: true,
      frame: false,
      paintWhenInitiallyHidden: true,
      webPreferences: {
        partition: `persist:account_${accountId}`,
        sandbox: false,
        contextIsolation: true,
        nodeIntegration: false,
        backgroundThrottling: false,
        offscreen: true
      }
    })

    win.setMenuBarVisibility(false)
    win.webContents.setUserAgent(DEFAULT_USER_AGENT)
    win.webContents.setBackgroundThrottling(false)
    win.webContents.setAudioMuted(true)
    win.on('closed', () => this.temporaryPages.delete(win))
    this.temporaryPages.add(win)

    const page = new PageController(win.webContents)
    const destroy = () => {
      this.temporaryPages.delete(win)
      if (win.isDestroyed()) return
      try {
        win.destroy()
      } catch {}
    }
    let navigationFailed = false

    if (webOnly) {
      win.webContents.on('did-navigate', (_event, _url, code) => { navigationFailed = code >= 400 })
      win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
      const guard = (event: Electron.Event, url: string) => { if (!/^https?:\/\//i.test(url)) event.preventDefault() }
      win.webContents.on('will-navigate', guard)
      win.webContents.on('will-redirect', guard)
      const download = (event: Electron.Event, _item: Electron.DownloadItem, contents: Electron.WebContents) => {
        if (contents === win.webContents) event.preventDefault()
      }
      const ses = win.webContents.session
      ses.on('will-download', download)
      win.once('closed', () => ses.removeListener('will-download', download))
    }

    win.webContents.on('render-process-gone', destroy)
    return { page, destroy, navigationFailed: () => navigationFailed,
      onClosed: listener => { win.once('closed', listener); return () => { win.removeListener('closed', listener) } } }
  }

  destroy(accountId: number): void {
    const entry = this.pages.get(accountId)
    this.pages.delete(accountId)
    if (!entry || entry.win.isDestroyed()) return
    try {
      entry.win.destroy()
    } catch {}
  }

  destroyAll(): void {
    for (const accountId of Array.from(this.pages.keys())) {
      this.destroy(accountId)
    }
    for (const win of Array.from(this.temporaryPages)) {
      this.temporaryPages.delete(win)
      if (win.isDestroyed()) continue
      try {
        win.destroy()
      } catch {}
    }
  }
}
