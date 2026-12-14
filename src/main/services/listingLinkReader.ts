/**
 * Đọc link cho AI nhập liệu của form Đăng tin BĐS (phương án mục 3.5 "Đọc link", đợt 3): mở link trong cửa sổ ẩn chỉ đọc web, đọc tiêu đề,
 * chữ của tin và ảnh (script ở listingLinkPage.ts), tải ảnh về để AI đọc như ảnh khách gửi. Link thuộc trang khách đã chọn tài khoản Website
 * trong form thì mở bằng hồ sơ của tài khoản đó (cookie đã qua Cloudflare của trang); link khác mở trong phiên tạm không có cookie nào.
 * Không bấm gì trên trang, không tải tệp, không mở cửa sổ mới.
 */
import { BrowserWindow, type Session } from 'electron'
import {
  LISTING_LINK_MAX_IMAGES, isListingSite, listingLinkRefusal, listingLinkSite, type ListingLinkImage, type ListingLinkReadRequest,
  type ListingLinkReadResult, type ListingSite
} from '../../shared/listingPost'
import { LISTING_LINK_PAGE_SCRIPT } from './listingLinkPage'
import { LISTING_SOURCE_PAGE_SCRIPT } from './listingSourcePage'
import { getAccount } from '../data/repositories/accountRepository'
import { requireCurrentUser } from '../data/currentUser'

export class ListingLinkError extends Error {}

/** Phiên tạm cho link không thuộc tài khoản nào (giữ trong RAM tới khi tắt app: Cloudflare chỉ hỏi một lần). */
export const LISTING_LINK_PARTITION = 'listing-link-read'
const PAGE_TIMEOUT_MS = 45_000
const POLL_MS = 800
const IMAGE_TIMEOUT_MS = 20_000
const MAX_IMAGE_BYTES = 6 * 1024 * 1024
const MAX_TOTAL_IMAGE_BYTES = 30 * 1024 * 1024

interface PageRead {
  ok?: boolean
  pending?: boolean
  challenge?: boolean
  generic?: boolean
  site?: ListingSite | null
  title?: string
  text?: string
  images?: string[]
  posted?: string | number | null
  description?: string | null
}

export interface ListingLinkReaderOptions {
  /** Bài kiểm: phiên riêng (máy chủ giả), bỏ bước tìm tài khoản. */
  partition?: string
  pageTimeoutMs?: number
  /** Trang nguồn: tài khoản Website của trang đó (khách đã chọn làm tài khoản đăng), mở bằng hồ sơ đã qua Cloudflare. */
  accountId?: number | null
}

// Gỡ bộ nghe huỷ khi hết giờ: một lượt Copy từ nguồn dùng chung một tín hiệu cho nhiều trang, mỗi trang chờ hàng chục lần.
const delay = (ms: number, signal: AbortSignal) => new Promise<void>((resolve, reject) => {
  if (signal.aborted) { reject(signal.reason ?? new Error('Đã huỷ.')); return }
  const onAbort = () => { clearTimeout(timer); reject(signal.reason ?? new Error('Đã huỷ.')) }
  const timer = setTimeout(() => { signal.removeEventListener('abort', onAbort); resolve() }, ms)
  signal.addEventListener('abort', onAbort, { once: true })
})

/** Hồ sơ mở link: tài khoản Website của đúng trang mà nhân viên đang dùng, không thì phiên tạm. */
async function partitionFor(url: string, accountId: number | null | undefined, signal: AbortSignal): Promise<string> {
  const site = listingLinkSite(url)
  const id = Math.floor(Number(accountId))
  if (!site || !Number.isSafeInteger(id) || id <= 0) return LISTING_LINK_PARTITION
  const account = await getAccount(id, signal).catch(() => null)
  const user = requireCurrentUser()
  if (!account || account.flatformType !== 'web' || account.webSite !== site || (account.staffId != null && account.staffId !== user.staffId)) return LISTING_LINK_PARTITION
  return `persist:account_${id}`
}

function imageType(bytes: Uint8Array): { mime: string; ext: string } | null {
  if (bytes.length > 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return { mime: 'image/jpeg', ext: 'jpg' }
  if (bytes.length > 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return { mime: 'image/png', ext: 'png' }
  if (bytes.length > 12 && String.fromCharCode(...bytes.slice(0, 4)) === 'RIFF' && String.fromCharCode(...bytes.slice(8, 12)) === 'WEBP') return { mime: 'image/webp', ext: 'webp' }
  return null
}

function refererFor(url: string, page: string): string {
  try {
    const target = new URL(url), from = new URL(page)
    return target.origin === from.origin ? from.href.split('#')[0] : `${from.origin}/`
  } catch {
    return ''
  }
}

async function downloadImages(ses: Session, urls: string[], referer: string, signal: AbortSignal): Promise<{ images: ListingLinkImage[]; skipped: number }> {
  const images: ListingLinkImage[] = []
  let skipped = Math.max(0, urls.length - LISTING_LINK_MAX_IMAGES)
  let total = 0
  for (const url of urls.slice(0, LISTING_LINK_MAX_IMAGES)) {
    signal.throwIfAborted()
    if (!/^https?:\/\//i.test(url) || listingLinkRefusal(url)) { skipped += 1; continue }
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), IMAGE_TIMEOUT_MS)
    const stop = () => controller.abort()
    signal.addEventListener('abort', stop, { once: true })
    try {
      // Như trình duyệt (strict-origin-when-cross-origin): ảnh khác tên miền chỉ gửi tên miền của trang; gửi cả đường dẫn thì Chromium huỷ lượt tải.
      const res = await ses.fetch(url, { signal: controller.signal, headers: { Referer: refererFor(url, referer) }, redirect: 'follow' })
      const length = Number(res.headers.get('content-length') || 0)
      if (!res.ok || length > MAX_IMAGE_BYTES) { skipped += 1; continue }
      const bytes = new Uint8Array(await res.arrayBuffer())
      const type = imageType(bytes)
      if (!type || bytes.length > MAX_IMAGE_BYTES || total + bytes.length > MAX_TOTAL_IMAGE_BYTES) { skipped += 1; continue }
      total += bytes.length
      images.push({ name: `Ảnh ${images.length + 1}.${type.ext}`, dataUrl: `data:${type.mime};base64,${Buffer.from(bytes).toString('base64')}` })
    } catch {
      signal.throwIfAborted()
      skipped += 1
    } finally {
      clearTimeout(timer)
      signal.removeEventListener('abort', stop)
    }
  }
  return { images, skipped }
}

interface ReadOnlyPage {
  wc: Electron.WebContents
  ses: Session
  /** Lỗi điều hướng đã thấy (trang lỗi, chuyển sang link không mở): ném ListingLinkError. challenge: trang đang ở bước xác minh. */
  check(challenge?: boolean): void
  close(): void
}

/** Mở link trong cửa sổ ẩn chỉ đọc (không cửa sổ mới, không tải tệp, chặn chuyển sang link không mở). */
function openReadOnlyPage(url: string, partition: string): ReadOnlyPage {
  const win = new BrowserWindow({
    width: 1366, height: 900, show: false, skipTaskbar: true, frame: false, paintWhenInitiallyHidden: true,
    webPreferences: { partition, sandbox: true, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false, offscreen: true }
  })
  const wc = win.webContents
  wc.setAudioMuted(true)
  wc.setWindowOpenHandler(() => ({ action: 'deny' }))
  let status = 0
  let failed = ''
  let blocked = ''
  // Trang tự chuyển sang link không được mở (máy trong mạng nội bộ, Facebook / Zalo, file://...): chặn, báo đúng lý do.
  const guard = (event: Electron.Event, target: string, _inPlace?: boolean, isMainFrame = true) => {
    const refusal = listingLinkRefusal(target)
    if (!refusal) return
    event.preventDefault()
    if (isMainFrame) blocked ||= `Trang chuyển sang link aka không mở: ${refusal}`
  }
  wc.on('will-navigate', (event, target) => guard(event, target))
  wc.on('will-redirect', (event, target, inPlace, isMainFrame) => guard(event, target, inPlace, isMainFrame))
  const ses = wc.session
  const noDownload = (event: Electron.Event, _item: Electron.DownloadItem, contents: Electron.WebContents) => { if (contents === wc) event.preventDefault() }
  ses.on('will-download', noDownload)
  wc.on('did-navigate', (_event, _url, code) => { status = code })
  wc.on('did-fail-load', (_event, code, description, _url, isMainFrame) => { if (isMainFrame && code !== -3) failed = description || String(code) })
  // loadURL chỉ xong khi mọi tài nguyên tải xong (trang có quảng cáo treo rất lâu): không chờ, đọc trang theo nhịp.
  wc.loadURL(url).catch(() => undefined)
  return {
    wc, ses,
    // challenge: trang đang ở bước xác minh của Cloudflare. Bước này trả mã 403 / 503 rồi tự chuyển sang trang thật khi qua (Batdongsan, đọc
    // 09/12/2026), nên chưa coi mã đó là lỗi.
    check: (challenge = false) => {
      if (blocked) throw new ListingLinkError(blocked)
      if (failed) throw new ListingLinkError(`Không mở được link (${failed}).`)
      if (status >= 400 && !challenge) throw new ListingLinkError(`Trang báo lỗi ${status} khi mở link.`)
    },
    close: () => {
      ses.removeListener('will-download', noDownload)
      if (!win.isDestroyed()) win.destroy()
    }
  }
}

const CHALLENGE_MESSAGE = 'Trang đang đòi xác minh (Cloudflare). Bạn mở link trong tab Trình duyệt của tài khoản trang đó, qua bước xác minh rồi gửi lại link.'

/** Mở link, đọc tin. Ném ListingLinkError với câu cho khách khi không đọc được. */
export async function readListingLink(request: ListingLinkReadRequest, signal: AbortSignal, options: ListingLinkReaderOptions = {}): Promise<ListingLinkReadResult> {
  const url = String(request?.url || '').trim()
  const refusal = listingLinkRefusal(url)
  if (refusal) throw new ListingLinkError(refusal)
  const partition = options.partition || await partitionFor(url, request.accountId, signal)
  const page = openReadOnlyPage(url, partition)
  const { wc, ses } = page
  try {
    const timeout = options.pageTimeoutMs ?? PAGE_TIMEOUT_MS
    const started = Date.now()
    let read: PageRead | null = null
    let challenge = false
    let genericSince = 0
    while (Date.now() - started < timeout) {
      await delay(POLL_MS, signal)
      const result = await wc.mainFrame.executeJavaScript(LISTING_LINK_PAGE_SCRIPT).catch(() => null) as PageRead | null
      // Trang chưa đọc được (đang tải / đang xác minh): chưa xét mã lỗi, bước xác minh Cloudflare tự chuyển sang trang thật.
      page.check(!result || !!result.pending || !!result.challenge)
      if (!result || result.pending) { challenge = !!result?.challenge; continue }
      // Trang của 6 trang mà đọc theo cách chung: chờ thêm một lúc (khối của tin có thể vẽ muộn) rồi mới nhận.
      if (result.generic && listingLinkSite(url) && Date.now() - (genericSince ||= Date.now()) < 6_000) { read = result; continue }
      read = result
      break
    }
    if (!read?.ok) {
      throw new ListingLinkError(challenge ? CHALLENGE_MESSAGE : 'Không đọc được nội dung link trong 45 giây.')
    }
    const text = String(read.text || '').trim()
    if (text.length < 40 && !read.images?.length) throw new ListingLinkError('Link không có nội dung tin để đọc.')
    const { images, skipped } = await downloadImages(ses, (read.images || []).map(String), wc.getURL() || url, signal)
    const posted = typeof read.posted === 'number' || typeof read.posted === 'string' ? read.posted : null
    return {
      url, site: read.site && isListingSite(read.site) ? read.site : listingLinkSite(url), title: String(read.title || '').slice(0, 300), text,
      images, skippedImages: skipped, posted, description: read.description ? String(read.description).trim().slice(0, 11000) : null
    }
  } finally {
    page.close()
  }
}

export interface ListingSourceListEntry { url: string; posted: string | number | null }

/**
 * Copy từ nguồn: mở trang nguồn (trang cá nhân / trang danh sách tin), đọc link tin của 6 trang kèm chữ ngày đăng trên thẻ tin
 * (script ở listingSourcePage.ts). Mở bằng hồ sơ tài khoản Website của trang đó nếu có (options.accountId), không thì phiên tạm không cookie.
 * Ném ListingLinkError khi không đọc được.
 */
export async function readListingSourceList(url: string, signal: AbortSignal, options: ListingLinkReaderOptions = {}):
  Promise<{ site: ListingSite | null; entries: ListingSourceListEntry[] }> {
  const refusal = listingLinkRefusal(url)
  if (refusal) throw new ListingLinkError(refusal)
  const page = openReadOnlyPage(url, options.partition || await partitionFor(url, options.accountId, signal))
  try {
    const timeout = options.pageTimeoutMs ?? PAGE_TIMEOUT_MS
    const started = Date.now()
    let challenge = false
    let last: { site?: unknown; entries?: unknown } | null = null
    let emptySince = 0
    while (Date.now() - started < timeout) {
      await delay(POLL_MS, signal)
      const result = await page.wc.mainFrame.executeJavaScript(LISTING_SOURCE_PAGE_SCRIPT).catch(() => null) as
        { ok?: boolean; pending?: boolean; challenge?: boolean; site?: unknown; entries?: unknown } | null
      // Trang chưa đọc được (đang tải / đang xác minh): chưa xét mã lỗi, bước xác minh Cloudflare tự chuyển sang trang thật.
      page.check(!result || !!result.pending || !!result.challenge)
      if (!result || result.pending) { challenge = !!result?.challenge; continue }
      last = result
      // Danh sách tin có thể vẽ muộn (trang Next.js, trang tải thêm bằng JS): chưa thấy tin thì chờ thêm một lúc.
      if (!Array.isArray(result.entries) || !result.entries.length) {
        if (Date.now() - (emptySince ||= Date.now()) < 8_000) continue
      }
      break
    }
    if (!last) throw new ListingLinkError(challenge ? CHALLENGE_MESSAGE : 'Không đọc được trang nguồn trong 45 giây.')
    const entries: ListingSourceListEntry[] = []
    for (const raw of Array.isArray(last.entries) ? last.entries : []) {
      const item = raw as { url?: unknown; posted?: unknown }
      if (typeof item?.url !== 'string') continue
      entries.push({ url: item.url, posted: typeof item.posted === 'number' || typeof item.posted === 'string' ? item.posted : null })
    }
    return { site: isListingSite(last.site) ? last.site : listingLinkSite(url), entries }
  } finally {
    page.close()
  }
}
