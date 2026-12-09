/**
 * Block "[engine] web_post_<trang>_precheck" (V740, sinh từ scripts/listing-post/blocks/<trang>-precheck.block.js): mở trang đăng tin bằng tài khoản
 * Website, kiểm tài khoản đã có tên / SĐT liên hệ và địa chỉ của tin có trong danh sách của trang, rồi dừng (không gửi gì).
 *
 * App không còn gọi các block này: anh chốt 09/12/2026 form chỉ chặn luật biết sẵn, thứ phải hỏi trang mới biết để lúc chạy báo (bỏ bước kiểm trên
 * trang lúc soạn tin). Block vẫn nằm trong DB; file này giữ cho bộ sinh V740 (đã apply, phải sinh lại đúng file) và bài kiểm block Electron.
 */
import type { ListingSite } from '../../src/shared/listingPost'

export const LISTING_PRECHECK_BLOCKS: Readonly<Record<ListingSite, string>> = {
  batdongsan: '[engine] web_post_batdongsan_precheck',
  nhatot: '[engine] web_post_nhatot_precheck',
  alonhadat: '[engine] web_post_alonhadat_precheck',
  cafeland: '[engine] web_post_cafeland_precheck',
  guland: '[engine] web_post_guland_precheck',
  muaban: '[engine] web_post_muaban_precheck'
}

/** Ô của trang block kiểm đọc. */
export const LISTING_PRECHECK_KEYS: Readonly<Record<ListingSite, readonly string[]>> = {
  batdongsan: ['demand', 'province', 'district', 'oldWard', 'newWard', 'street', 'project', 'address'],
  nhatot: ['category', 'want', 'province', 'district', 'ward', 'street'],
  alonhadat: ['province', 'district', 'oldWard', 'newWard', 'street', 'project', 'projectOther'],
  cafeland: ['deal'],
  guland: ['deal', 'category', 'province', 'district', 'oldWard', 'ward', 'street'],
  muaban: ['deal', 'category', 'province', 'district', 'oldWard', 'street']
}

export type ListingPrecheckValues = Record<string, { value: string | number; code?: string }>

export type ListingPrecheckResult =
  | { status: 'ok'; checked: Array<'contact' | 'address'> }
  | { status: 'contact_missing' }
  /** field = khoá ô của trang; options = tên trong danh sách của trang (cho khách chọn). street = trang bắt buộc chọn đường trong danh sách. */
  | { status: 'address_not_found'; field: string; value: string; options: string[]; street?: boolean }
  /** Không kiểm được. */
  | { status: 'unchecked'; reason: 'login' | 'challenge' | 'busy' | 'error'; message?: string }

/** Chỉ lấy ô block cần, theo thứ tự cố định. */
export function listingPrecheckValues(site: ListingSite, values: Record<string, { value: string | number; code?: string } | undefined>): ListingPrecheckValues {
  const out: ListingPrecheckValues = {}
  for (const key of LISTING_PRECHECK_KEYS[site]) {
    const item = values[key]
    if (!item || item.value === null || item.value === undefined || String(item.value).trim() === '') continue
    out[key] = item.code !== undefined ? { value: item.value, code: item.code } : { value: item.value }
  }
  return out
}

const str = (value: unknown): string => typeof value === 'string' ? value.trim() : value == null ? '' : String(value).trim()
const strings = (value: unknown): string[] => Array.isArray(value)
  ? Array.from(new Set(value.map(str).filter(Boolean))).slice(0, 300)
  : []

/** Kết quả block → kết quả kiểm. Block lỗi / trang đổi giao diện thì "không kiểm được". */
export function listingPrecheckResultOf(output: Record<string, unknown> | null, error?: string): ListingPrecheckResult {
  if (!output) return { status: 'unchecked', reason: 'error', ...(error ? { message: error.slice(0, 200) } : {}) }
  if (output.ok === true) {
    const checked = Array.isArray(output.checked) ? output.checked.filter((item): item is 'contact' | 'address' => item === 'contact' || item === 'address') : []
    return { status: 'ok', checked }
  }
  if (output.loginRequired === true) return { status: 'unchecked', reason: 'login' }
  if (output.challenge === true) return { status: 'unchecked', reason: 'challenge' }
  if (output.contactMissing === true) return { status: 'contact_missing' }
  const field = str(output.field)
  if (typeof output.streetNotInList === 'string' && field) {
    return { status: 'address_not_found', field, value: str(output.streetNotInList), options: strings(output.options), street: true }
  }
  if (output.addressNotFound !== undefined && field) {
    return { status: 'address_not_found', field, value: str(output.addressNotFound), options: strings(output.options) }
  }
  return { status: 'unchecked', reason: 'error', message: str(output.loadError) || (output.layoutChanged ? `trang đổi giao diện (${field || 'form'})` : 'không rõ') }
}
