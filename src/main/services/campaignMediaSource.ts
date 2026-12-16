/**
 * Biến một mục media của chiến dịch (đường dẫn trên máy, URL, data:, hoặc ảnh chụp { name, localPath, cloudUrl }) thành tệp
 * gửi được, đúng như bộ chạy Desktop/VPS. Tách nguyên văn từ campaignScheduler.ts (resolveCampaignMediaSource,
 * downloadCampaignMediaUrl, getMediaDownloadExtension, getCampaignMediaName, cleanupCampaignMediaTempFiles) để bộ lập lịch cũ
 * và engine v2 (cổng Zalo Desktop) dùng chung một bản. Sửa ở đây là đổi cả hai.
 */
import { copyFileSync, existsSync, unlinkSync, writeFileSync } from 'fs'
import { extname, join } from 'path'
import { tmpdir } from 'os'
import type { CampaignMediaInput } from '../../shared/types'
import { getRuntimeMediaDownloadExtensionForMimeType } from '../../shared/mediaTypes'

/**
 * Vì sao không dùng được tệp (engine v2 chọn mã theo đây, anh chốt 18/11/2026): tệp chỉ có trên máy mà không còn (CFG20), tải từ kho lưu trữ
 * không được hoặc mục không có nguồn nào (CFG01). Bộ chạy cũ chỉ đọc câu lỗi, không đọc trường này.
 */
export type CampaignMediaResolveFailure = 'local_missing' | 'download_failed' | 'no_source'

export class CampaignMediaResolveError extends Error {
  constructor(
    public readonly mediaName: string,
    public readonly reason: string,
    public readonly failure: CampaignMediaResolveFailure = 'no_source'
  ) {
    super(`Không dùng được media "${mediaName}": ${reason}`)
    this.name = 'CampaignMediaResolveError'
  }
}

export function isCampaignMediaResolveError(err: unknown): err is CampaignMediaResolveError {
  return err instanceof CampaignMediaResolveError
}

/** Mã engine v2 của lỗi tệp (V575): tệp không còn trên máy → CFG20, còn lại (tải không được, không có nguồn) → CFG01. */
export const MEDIA_LOCAL_FILE_MISSING_ERROR_CODE = 'err_media_local_file_missing'
export const MEDIA_FILE_MISSING_ERROR_CODE = 'err_media_file_missing'
export function campaignMediaErrorCode(error: CampaignMediaResolveError): string {
  return error.failure === 'local_missing' ? MEDIA_LOCAL_FILE_MISSING_ERROR_CODE : MEDIA_FILE_MISSING_ERROR_CODE
}

export function hasDeclaredMediaSource(item: CampaignMediaInput): boolean {
  if (typeof item === 'string') {
    const value = item.trim()
    return Boolean(value)
  }
  if (!item || typeof item !== 'object') return false
  const localPath = String(item.localPath || '').trim()
  const cloudUrl = String(item.cloudUrl || '').trim()
  return Boolean(localPath || cloudUrl)
}

export function getCampaignMediaName(item: CampaignMediaInput): string {
  if (typeof item === 'string') return item.split(/[\\/]/).pop() || item || 'media'
  return item?.name ||
    item?.localPath?.split(/[\\/]/).pop() ||
    item?.cloudUrl?.split('/').pop()?.split('?')[0] ||
    'media'
}

/** Đuôi zca-js 2.1.2 gửi như ảnh và cho chữ làm chú thích (sendMessage.js:433), so phân biệt hoa thường. */
const ZCA_PHOTO_EXTENSIONS = new Set(['.jpg', '.jpeg', '.png', '.webp'])

/**
 * Đuôi ảnh viết hoa (.JPG, .PNG…) đổi về chữ thường, các đuôi khác giữ nguyên. zca-js tải ảnh lên theo đuôi đã viết thường
 * (uploadAttachment.js:58) nhưng chỉ ghép chữ làm chú thích khi đuôi viết thường đúng 4 loại trên, nên ảnh .JPG kèm chữ thành hai tin
 * (chữ trước, ảnh sau) còn .jpg là một tin (anh chốt 07/12/2026 gộp thành một tin). Runtime Fly làm y như vậy (campaignMediaUploadFileName).
 */
export function zaloPhotoExtension(ext: string): string {
  const lower = ext.toLowerCase()
  return ZCA_PHOTO_EXTENSIONS.has(lower) ? lower : ext
}

/**
 * Tệp trên máy có đuôi ảnh viết hoa: chép sang tệp tạm đuôi chữ thường (xoá cùng tệp tạm khác của lượt); chép lỗi thì gửi tệp gốc như
 * trước. Chỉ dùng ở đường gửi Zalo (cổng engine Desktop, ZaloRuntimeService.sendMessage): resolveCampaignMediaSource dùng chung cho tệp
 * đính kèm email (người nhận thấy tên tệp) và Facebook nên giữ nguyên tệp gốc. Không phải tệp trên máy (data:, URL) thì trả nguyên.
 */
export function zaloSendablePath(path: string, mediaTempPaths: string[]): string {
  const ext = extname(path)
  const lower = zaloPhotoExtension(ext)
  if (lower === ext || path.startsWith('data:') || /^https?:\/\//i.test(path) || !existsSync(path)) return path
  try {
    const tempPath = join(tmpdir(), `campaign-media-${Date.now()}-${Math.floor(Math.random() * 1e6)}${lower}`)
    copyFileSync(path, tempPath)
    mediaTempPaths.push(tempPath)
    return tempPath
  } catch {
    return path
  }
}

export function getMediaDownloadExtension(url: string, contentType: string, mediaName: string): string {
  try {
    const ext = extname(new URL(url).pathname)
    if (ext) return zaloPhotoExtension(ext)
  } catch {}

  const nameExt = extname(mediaName)
  if (nameExt) return zaloPhotoExtension(nameExt)

  return getRuntimeMediaDownloadExtensionForMimeType(contentType) || '.bin'
}

export async function downloadCampaignMediaUrl(url: string, mediaName: string, mediaTempPaths: string[] = [], signal?: AbortSignal): Promise<string> {
  signal?.throwIfAborted()
  const timeout = AbortSignal.timeout(60000)
  try {
    const response = await fetch(url, {
      method: 'GET',
      redirect: 'follow',
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout
    })
    if (!response.ok) throw new Error(`HTTP ${response.status}`)
    const contentType = response.headers.get('content-type') || 'application/octet-stream'
    const buf = Buffer.from(await response.arrayBuffer())
    signal?.throwIfAborted()
    const ext = getMediaDownloadExtension(url, contentType, mediaName)
    const tempPath = join(tmpdir(), `campaign-media-${Date.now()}-${Math.floor(Math.random() * 1e6)}${ext}`)
    writeFileSync(tempPath, buf)
    mediaTempPaths.push(tempPath)
    return tempPath
  } catch (err) {
    signal?.throwIfAborted()
    const message = err instanceof Error ? err.message : String(err)
    throw new CampaignMediaResolveError(mediaName, `cloud URL không tải được (${message})`, 'download_failed')
  }
}

export async function resolveCampaignMediaSource(item: CampaignMediaInput, mediaTempPaths: string[] = [], signal?: AbortSignal): Promise<string> {
  signal?.throwIfAborted()
  const mediaName = getCampaignMediaName(item)

  if (typeof item === 'string') {
    const value = item.trim()
    if (!value) throw new CampaignMediaResolveError(mediaName, 'không có local path hoặc cloud URL hợp lệ')
    if (value.startsWith('data:')) return value
    if (/^https?:\/\//i.test(value)) return downloadCampaignMediaUrl(value, mediaName, mediaTempPaths, signal)
    if (existsSync(value)) return value
    throw new CampaignMediaResolveError(mediaName, 'local path không tồn tại và không có cloud URL fallback', 'local_missing')
  }

  const localPath = String(item?.localPath || '').trim()
  const localMissingReason = localPath ? 'local path không tồn tại' : 'không có local path'
  if (localPath) {
    if (localPath.startsWith('data:') || existsSync(localPath)) return localPath
  }

  const cloudUrl = String(item?.cloudUrl || '').trim()
  if (cloudUrl) {
    try {
      return await downloadCampaignMediaUrl(cloudUrl, mediaName, mediaTempPaths, signal)
    } catch (err) {
      if (isCampaignMediaResolveError(err)) {
        throw new CampaignMediaResolveError(mediaName, `${localMissingReason} và ${err.reason}`, err.failure)
      }
      throw err
    }
  }

  if (localPath) {
    throw new CampaignMediaResolveError(mediaName, `${localMissingReason} và không có cloud URL fallback`, 'local_missing')
  }
  throw new CampaignMediaResolveError(mediaName, 'không có local path hoặc cloud URL hợp lệ')
}

export function cleanupCampaignMediaTempFiles(paths: string[]): void {
  const uniquePaths = Array.from(new Set(paths.map(path => String(path || '').trim()).filter(Boolean)))
  paths.length = 0
  for (const path of uniquePaths) {
    try {
      unlinkSync(path)
    } catch {}
  }
}
