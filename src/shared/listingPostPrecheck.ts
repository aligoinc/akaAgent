/**
 * Kiểm trên trang lúc khách soạn tin (Đăng tin BĐS): app mở trang đăng tin bằng tài khoản Website khách đã chọn (cửa sổ ẩn, hồ sơ trình duyệt của
 * tài khoản), kiểm tài khoản đã có tên / SĐT liên hệ và địa chỉ của tin có trong danh sách của trang, rồi dừng (không gửi gì). Thiếu thì chặn lưu
 * ngay ở form thay vì để lúc đăng mới báo. Không kiểm được (chưa đăng nhập, trang đòi xác minh, tài khoản đang đăng tin khác…) thì không chặn:
 * lúc đăng bộ chạy vẫn kiểm lại.
 *
 * Việc trên trang nằm ở block "[engine] web_post_<trang>_precheck" (V740, sinh từ scripts/listing-post/blocks/<trang>-precheck.block.js).
 */
import { LISTING_SITE_LABELS, type ListingIssue, type ListingSite } from './listingPost'

export const LISTING_PRECHECK_BLOCKS: Readonly<Record<ListingSite, string>> = {
  batdongsan: '[engine] web_post_batdongsan_precheck',
  nhatot: '[engine] web_post_nhatot_precheck',
  alonhadat: '[engine] web_post_alonhadat_precheck',
  cafeland: '[engine] web_post_cafeland_precheck',
  guland: '[engine] web_post_guland_precheck',
  muaban: '[engine] web_post_muaban_precheck'
}

/** Ô của trang block kiểm đọc: đổi ô nào thì kiểm lại (đổi tiêu đề, giá… không cần mở trang lại). */
export const LISTING_PRECHECK_KEYS: Readonly<Record<ListingSite, readonly string[]>> = {
  batdongsan: ['demand', 'province', 'district', 'oldWard', 'newWard', 'street', 'project', 'address'],
  nhatot: ['category', 'want', 'province', 'district', 'ward', 'street'],
  alonhadat: ['province', 'district', 'oldWard', 'newWard', 'street', 'project', 'projectOther'],
  // Tiêu đề / mô tả: Cafeland kiểm tin trùng (tương đồng từ 70% với tin cùng loại trong tỉnh), đổi thì kiểm lại.
  cafeland: ['deal', 'category', 'province', 'title', 'description'],
  guland: ['deal', 'category', 'province', 'district', 'oldWard', 'ward', 'street'],
  muaban: ['deal', 'category', 'province', 'district', 'oldWard', 'street']
}

export type ListingPrecheckValues = Record<string, { value: string | number; code?: string }>

export interface ListingPrecheckRequest {
  site: ListingSite
  accountId: number
  values: ListingPrecheckValues
  poster?: string | null
}

export type ListingPrecheckCheck = 'contact' | 'address' | 'duplicate'

export type ListingPrecheckResult =
  /** quota = câu trang báo tài khoản hết lượt đăng (Mua Bán hết "Tin miễn phí", Alonhadat chưa chứng thực): không chặn lưu, chỉ báo. */
  | { status: 'ok'; checked: ListingPrecheckCheck[]; quota?: string }
  | { status: 'contact_missing' }
  /** Trang báo tiêu đề / mô tả tương đồng với tin khác (Cafeland: từ 70%, tin cùng loại trong tỉnh). */
  | { status: 'duplicate'; matches: Array<{ title: string; percent: number }> }
  /** field = khoá ô của trang; options = tên trong danh sách của trang (cho khách chọn). street = trang bắt buộc chọn đường trong danh sách. */
  | { status: 'address_not_found'; field: string; value: string; options: string[]; street?: boolean }
  /** Không kiểm được, không chặn lưu. */
  | { status: 'unchecked'; reason: 'login' | 'challenge' | 'busy' | 'error'; message?: string }

/** Chỉ lấy ô block cần, theo thứ tự cố định (dùng làm khoá: cùng ô cùng giá trị thì không mở trang lại). */
export function listingPrecheckValues(site: ListingSite, values: Record<string, { value: string | number; code?: string } | undefined>): ListingPrecheckValues {
  const out: ListingPrecheckValues = {}
  for (const key of LISTING_PRECHECK_KEYS[site]) {
    const item = values[key]
    if (!item || item.value === null || item.value === undefined || String(item.value).trim() === '') continue
    out[key] = item.code !== undefined ? { value: item.value, code: item.code } : { value: item.value }
  }
  return out
}

export function listingPrecheckKey(request: ListingPrecheckRequest): string {
  return JSON.stringify([request.site, request.accountId, request.values, request.poster || ''])
}

const str = (value: unknown): string => typeof value === 'string' ? value.trim() : value == null ? '' : String(value).trim()
const strings = (value: unknown): string[] => Array.isArray(value)
  ? Array.from(new Set(value.map(str).filter(Boolean))).slice(0, 300)
  : []

/** Kết quả block → kết quả kiểm. Block lỗi / trang đổi giao diện thì "không kiểm được" (không chặn lưu). */
export function listingPrecheckResultOf(output: Record<string, unknown> | null, error?: string): ListingPrecheckResult {
  if (!output) return { status: 'unchecked', reason: 'error', ...(error ? { message: error.slice(0, 200) } : {}) }
  if (output.ok === true) {
    const checked = Array.isArray(output.checked)
      ? output.checked.filter((item): item is ListingPrecheckCheck => item === 'contact' || item === 'address' || item === 'duplicate') : []
    const quota = str(output.quota).slice(0, 200)
    return quota ? { status: 'ok', checked, quota } : { status: 'ok', checked }
  }
  if (Array.isArray(output.duplicate) && output.duplicate.length) {
    const matches = output.duplicate.slice(0, 5).map(item => {
      const row = item && typeof item === 'object' ? item as Record<string, unknown> : {}
      return { title: str(row.title).slice(0, 150), percent: Math.round(Number(row.percent) || 0) }
    })
    return { status: 'duplicate', matches }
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

/**
 * Lỗi chặn lưu từ kết quả kiểm trên trang. Câu anh duyệt 09/12/2026.
 * fieldLabel: nhãn ô của trang (lấy từ bộ trường); không có thì dùng khoá.
 */
export function listingPrecheckIssues(site: ListingSite, result: ListingPrecheckResult | null | undefined, fieldLabel: (key: string) => string): ListingIssue[] {
  if (!result) return []
  const name = LISTING_SITE_LABELS[site]
  if (result.status === 'contact_missing') {
    return [{ site, field: 'precheck.contact', listingField: null, code: 'site_check', message:
      `Tài khoản ${name} chưa có tên hoặc số điện thoại liên hệ. Cập nhật thông tin cá nhân trên ${name} trong tab Trình duyệt của tài khoản rồi bấm "Kiểm tra lại".` }]
  }
  if (result.status === 'duplicate') {
    const top = [...result.matches].sort((a, b) => b.percent - a.percent)[0]
    return [{ site, field: 'title', listingField: 'title', code: 'site_check', message: top && top.title
      ? `${name} không nhận tin có tiêu đề giống tin khác từ 70%: tin "${top.title}" giống ${top.percent}%. Sửa tiêu đề hoặc mô tả của tin.`
      : `${name} không nhận tin có tiêu đề giống tin khác từ 70%. Sửa tiêu đề hoặc mô tả của tin.` }]
  }
  if (result.status === 'address_not_found') {
    const label = fieldLabel(result.field)
    const message = result.street
      ? `${name} bắt buộc chọn đường trong danh sách của khu vực này, không có đường "${result.value}". ${result.options.length ? `Chọn đường ở phần ${name}.` : 'Sửa tên đường của tin.'}`
      : `${name} không có ${label} "${result.value}" trong danh sách. ${result.options.length ? `Chọn ở phần ${name}.` : 'Sửa địa chỉ của tin.'}`
    return [{ site, field: result.field, listingField: null, code: 'site_check', message }]
  }
  return []
}

/** Câu một dòng ở phần của trang (không chặn lưu). Câu anh duyệt 09/12/2026. */
export function listingPrecheckNote(site: ListingSite, state: { checking: boolean; result: ListingPrecheckResult | null }): string | null {
  const name = LISTING_SITE_LABELS[site]
  if (state.checking) return `Đang kiểm tra tin trên ${name}…`
  const result = state.result
  if (!result) return null
  if (result.status === 'ok') {
    return result.quota ? `${name} đang báo ${result.quota}: tin chưa đăng được ngay, app thử lại mỗi ngày tới khi trang cho đăng.` : `Đã kiểm tra trên ${name}.`
  }
  if (result.status !== 'unchecked') return null
  if (result.reason === 'login') return `Tài khoản chưa đăng nhập ${name}. Đăng nhập trong tab Trình duyệt của tài khoản rồi bấm "Kiểm tra lại".`
  if (result.reason === 'challenge') return `${name} đang đòi xác minh. Mở tab Trình duyệt của tài khoản để kiểm tra rồi bấm "Kiểm tra lại".`
  if (result.reason === 'busy') return `Tài khoản đang đăng tin khác, chưa kiểm tra được trên ${name}. App kiểm lại khi đăng.`
  return `Chưa kiểm tra được tin trên ${name}. App kiểm lại khi đăng.`
}
