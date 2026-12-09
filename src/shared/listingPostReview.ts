/**
 * Theo dõi trạng thái duyệt của tin đã gửi lên trang BĐS (đợt 3): sau khi đăng, Desktop đọc lại Quản lý tin của trang theo lịch, ghi trạng thái
 * vào private.auto_listing_post_reviews (RPC aka_agent_listing_post_v1 'review_*', V738), báo khách khi trạng thái đổi. Cách đọc từng trang
 * (thử trên tin thật 09/12/2026): src/main/services/listingReviewPage.ts. Alonhadat không trả mã tin lúc đăng: bộ đăng tìm mã trong Quản lý tin
 * theo tiêu đề; không tìm được thì không theo dõi tin đó.
 */
import { LISTING_SITE_LABELS, type ListingSite } from './listingPost'

/**
 * pending: chờ trang duyệt; approved: đã duyệt, chờ tới giờ hiển thị; shown: đang hiển thị; rejected: trang không duyệt;
 * hidden: đã ẩn / hạ / ngưng bán; expired: hết hạn; unpaid: chờ thanh toán / mua dịch vụ; deleted: đã xoá; missing: không thấy tin trong Quản lý tin.
 */
export type ListingReviewStatus = 'pending' | 'approved' | 'shown' | 'rejected' | 'hidden' | 'expired' | 'unpaid' | 'deleted' | 'missing'
export const LISTING_REVIEW_STATUSES: readonly ListingReviewStatus[] = ['pending', 'approved', 'shown', 'rejected', 'hidden', 'expired', 'unpaid', 'deleted', 'missing']
/** Trạng thái kết thúc: không đọc lại nữa. */
export const LISTING_REVIEW_FINAL: readonly ListingReviewStatus[] = ['shown', 'rejected', 'hidden', 'expired', 'deleted']
/** Trang đọc được trạng thái (có mã tin sau khi đăng). */
export const LISTING_REVIEW_SITES: readonly ListingSite[] = ['batdongsan', 'nhatot', 'cafeland', 'muaban', 'guland', 'alonhadat']

export const LISTING_REVIEW_STATUS_LABELS: Readonly<Record<ListingReviewStatus, string>> = {
  pending: 'Chờ duyệt', approved: 'Đã duyệt, chờ hiển thị', shown: 'Đang hiển thị', rejected: 'Không được duyệt', hidden: 'Đã ẩn',
  expired: 'Hết hạn', unpaid: 'Chờ thanh toán', deleted: 'Đã xoá', missing: 'Không thấy tin'
}

/** Trang mở để đọc trạng thái (trong hồ sơ trình duyệt của tài khoản Website; script đọc bằng lệnh của chính trang). */
export const LISTING_REVIEW_PAGE_URLS: Readonly<Record<ListingSite, string>> = {
  batdongsan: 'https://batdongsan.com.vn/nguoi-ban/quan-ly-tin-rao-ban-cho-thue',
  nhatot: 'https://www.chotot.com/my-ads',
  cafeland: 'https://id.cafeland.vn/tai-khoan/tin-dang.html',
  muaban: 'https://muaban.net/',
  guland: 'https://guland.vn/',
  alonhadat: 'https://alonhadat.com.vn/quan-ly-ca-nhan.html'
}

/** Ngừng đọc lại sau ngần ấy ngày kể từ lúc đăng (tin vẫn chờ thì giữ trạng thái cuối cùng đọc được). */
export const LISTING_REVIEW_MAX_DAYS = 7
/** Lần đọc đầu sau khi đăng; các lần sau giãn dần (bản chép ở hàm DB private.aka_agent_listing_review_next, V738). */
export const LISTING_REVIEW_DELAYS_MINUTES: readonly number[] = [10, 30, 60, 120, 240, 480, 720]

export function listingReviewDelayMinutes(checkCount: number): number {
  const i = Math.max(0, Math.min(LISTING_REVIEW_DELAYS_MINUTES.length - 1, Math.floor(checkCount)))
  return LISTING_REVIEW_DELAYS_MINUTES[i]
}

export function isListingReviewStatus(value: unknown): value is ListingReviewStatus {
  return typeof value === 'string' && (LISTING_REVIEW_STATUSES as readonly string[]).includes(value)
}

/** Dòng theo dõi (RPC review_due / review_list). */
export interface ListingReviewRow {
  id: number
  accountId: number
  campaignId: number
  listingPostId: number | null
  site: ListingSite
  listingId: string
  title: string
  link: string | null
  status: ListingReviewStatus
  siteStatus: string | null
  reason: string | null
  checkCount: number
  postedAt: string
  checkedAt: string | null
  nextCheckAt: string | null
}

/** Kết quả script đọc trang cho một tin. */
export interface ListingReviewRead {
  pending?: boolean
  challenge?: boolean
  loginRequired?: boolean
  error?: string
  found?: boolean
  status?: ListingReviewStatus
  siteStatus?: string
  reason?: string
  link?: string
}

/** Câu tiến trình báo khách khi trạng thái đổi (bản nháp, chờ anh duyệt). */
export function listingReviewText(site: ListingSite, listingId: string, status: ListingReviewStatus, opts: { link?: string | null; reason?: string | null; siteStatus?: string | null } = {}): string {
  const name = LISTING_SITE_LABELS[site]
  const link = opts.link ? `: ${opts.link}` : ''
  const reason = opts.reason ? ` Lý do: ${opts.reason}` : ''
  switch (status) {
    case 'shown': return `✅ ${name} đã duyệt tin ${listingId}, tin đang hiển thị${link}`
    case 'approved': return `✅ ${name} đã duyệt tin ${listingId}, tin sẽ hiển thị theo lịch${link}`
    case 'rejected': return `❌ ${name} không duyệt tin ${listingId}.${reason}`
    case 'hidden': return `ℹ️ Tin ${listingId} trên ${name} đang ẩn${opts.siteStatus ? ` (${opts.siteStatus})` : ''}`
    case 'expired': return `ℹ️ Tin ${listingId} trên ${name} đã hết hạn`
    case 'unpaid': return `⚠️ Tin ${listingId} trên ${name} đang chờ thanh toán, chưa hiển thị`
    case 'deleted': return `ℹ️ Tin ${listingId} trên ${name} đã bị xoá`
    case 'missing': return `⚠️ Không thấy tin ${listingId} trong trang quản lý tin của ${name}`
    default: return `⏳ Tin ${listingId} trên ${name} vẫn đang chờ duyệt`
  }
}

/** Câu báo khi khách bấm "Kiểm tra đăng nhập" ở menu tài khoản Website đăng tin (site là tên trang, ví dụ "Batdongsan"). */
export function websiteLoginCheckText(accountName: string, site: string, result: 'logged_in' | 'logged_out' | 'challenge' | 'unknown'): string {
  if (result === 'logged_in') return `✅ ${accountName}: Đã đăng nhập ${site}`
  if (result === 'logged_out') return `❌ ${accountName}: Chưa đăng nhập ${site}. Mở tab Trình duyệt của tài khoản, đăng nhập ${site} rồi kiểm tra lại.`
  if (result === 'challenge') return `❌ ${accountName}: ${site} đang đòi xác minh. Mở tab Trình duyệt của tài khoản để xác minh rồi kiểm tra lại.`
  return `❌ ${accountName}: Chưa kiểm tra được đăng nhập ${site}. Vui lòng thử lại sau.`
}
