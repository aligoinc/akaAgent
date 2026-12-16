// Hợp đồng giữa phần nền (main / preload) và giao diện cho đợt 1–2 của phương án tốc độ (docs/UI_UX_SPEED_PLAN.md).
// Chỉ giao diện (Claude) sửa tệp này. Phần nền làm đúng theo đây, xem docs/ui-ux-x10/API_CONTRACT.md.
import type { AutoAccount, CampaignLogEntry, CampaignSummaryRefreshSignal } from './types'
import type { DesktopCampaignPage } from './desktopUiReads'

// ---------------------------------------------------------------------------
// 1. Gộp sự kiện tiến trình gửi lên cửa sổ chính
// ---------------------------------------------------------------------------

/** Kênh main gửi lên cửa sổ chính, thay cho từng sự kiện campaign:log / campaign:log-updated / campaign:status-updated. */
export const CAMPAIGN_EVENTS_BATCH = 'campaign:events-batch'
/** Hai lần gửi cách nhau ít nhất chừng này (tối đa 4 lần mỗi giây). */
export const CAMPAIGN_EVENTS_BATCH_INTERVAL_MS = 250
/** Một lô giữ tối đa chừng này dòng tiến trình; dư thì bỏ dòng cũ nhất và đếm ở droppedLogs. */
export const CAMPAIGN_EVENTS_BATCH_MAX_LOGS = 500

export interface CampaignEventsBatch {
  /** Dòng tiến trình theo đúng thứ tự main nhận được. */
  logs: CampaignLogEntry[]
  /** Số dòng bị bỏ vì lô vượt CAMPAIGN_EVENTS_BATCH_MAX_LOGS. */
  droppedLogs: number
  /** Chiến dịch có lịch sử chạy mới (campaign:log-updated), mỗi id một lần, theo thứ tự xuất hiện đầu tiên. */
  logUpdatedIds: number[]
  /**
   * Tín hiệu trạng thái chiến dịch (campaign:status-updated). Cùng id thì gộp làm một, trường sau đè trường trước,
   * riêng invalidateConfig giữ true nếu có ít nhất một tín hiệu mang true. Tín hiệu không có id (yêu cầu tải lại trang)
   * giữ đúng một cái. Thứ tự theo lần xuất hiện đầu tiên của từng id.
   */
  statusSignals: CampaignSummaryRefreshSignal[]
}

export function emptyCampaignEventsBatch(): CampaignEventsBatch {
  return { logs: [], droppedLogs: 0, logUpdatedIds: [], statusSignals: [] }
}

// ---------------------------------------------------------------------------
// 2. Danh sách lần trước (mở app là thấy ngay)
// ---------------------------------------------------------------------------

export const UI_SNAPSHOT_IPC = 'ui-snapshot:call'
/** Dữ liệu lưu quá dung lượng này (sau khi lọc) thì main không lưu. */
export const UI_SNAPSHOT_MAX_BYTES = 3 * 1024 * 1024
/** Main ghi đĩa tối đa một lần trong khoảng này cho mỗi nhân viên, giữ bản mới nhất. */
export const UI_SNAPSHOT_SAVE_INTERVAL_MS = 20_000
/** Ảnh chụp cũ hơn chừng này thì coi như không có. */
export const UI_SNAPSHOT_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000

/** Các trường tài khoản được lưu. Trường khác (mật khẩu, proxy, phiên, thiết bị…) main bỏ trước khi ghi. */
export const UI_SNAPSHOT_ACCOUNT_FIELDS = [
  'id', 'name', 'flatformType', 'webSite', 'isZaloShowWeb', 'isZaloServer', 'loginStatus', 'status', 'isActive',
  'hasDisabledActions', 'accountGroupId', 'accountGroupName', 'zaloDisplayName', 'isDelete', 'staffId', 'organizationId',
  'updatedAt', 'isAkaAgentEnabled', 'isAkachatEnabled'
] as const satisfies ReadonlyArray<keyof AutoAccount>

export type UiSnapshotAccount = Pick<AutoAccount, typeof UI_SNAPSHOT_ACCOUNT_FIELDS[number]>

export interface UiSnapshotData {
  /** Trang chiến dịch đang hiện (trang đầu, bộ lọc mặc định). */
  campaignPage: DesktopCampaignPage | null
  accounts: UiSnapshotAccount[] | null
}

export interface UiSnapshot {
  /** Giờ máy lúc giao diện gửi lưu (ISO). */
  savedAt: string
  organizationId: number
  staffId: number
  data: UiSnapshotData
}

export type UiSnapshotRequest =
  /** Lúc đang tự đăng nhập: ảnh chụp của tài khoản đang được nhớ để tự đăng nhập; không có thì null. */
  | { action: 'peek' }
  /** Sau khi đăng nhập: ảnh chụp của nhân viên đang đăng nhập; không có thì null. */
  | { action: 'get' }
  /** Lưu cho nhân viên đang đăng nhập. */
  | { action: 'save'; data: UiSnapshotData }
  /** Xoá ảnh chụp của nhân viên đang đăng nhập. */
  | { action: 'clear' }

export type UiSnapshotErrorCode = 'not_logged_in' | 'invalid_request' | 'too_large' | 'io_error'

export type UiSnapshotResponse =
  | { ok: true; snapshot: UiSnapshot | null }
  | { ok: false; code: UiSnapshotErrorCode; message: string }

/** Lọc một tài khoản về các trường được phép lưu. Dùng chung ở main (khi ghi) và giao diện (khi gửi). */
export function pickUiSnapshotAccount(account: Partial<AutoAccount>): UiSnapshotAccount {
  const out: Record<string, unknown> = {}
  for (const key of UI_SNAPSHOT_ACCOUNT_FIELDS) {
    if (Object.prototype.hasOwnProperty.call(account, key)) out[key] = (account as Record<string, unknown>)[key]
  }
  return out as UiSnapshotAccount
}

// ---------------------------------------------------------------------------
// 3. Kiểm cập nhật song song với đăng nhập (A3)
// ---------------------------------------------------------------------------

/**
 * Giao diện gọi khi khách đã trả lời bảng nhắc cập nhật lúc mở app (đóng bảng / để sau). Không tham số, không trả gì.
 * Bấm "Cập nhật" thì app tải bộ cài rồi thoát nên không gọi kênh này.
 */
export const UPDATE_STARTUP_CONTINUE_IPC = 'update:startup-continue'
/** Đăng nhập tự động chờ kết quả kiểm cập nhật nhiều nhất chừng này rồi chạy tiếp (mạng chậm không giữ app). */
export const UPDATE_STARTUP_CHECK_MAX_WAIT_MS = 8_000
