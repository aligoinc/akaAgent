/**
 * Đồng bộ Nhóm data trong chiến dịch (anh chốt 04/12/2026; akaAgent docs/DATA_GROUP_SYNC_END_PLAN.md, migration V723).
 *
 * Chiến dịch "Chọn nhóm data để chạy" có ô tích "Liên tục đồng bộ data mới từ nhóm vào chiến dịch" (mặc định tích) và ô
 * "Ngày kết thúc đồng bộ" (chỉ chọn ngày, bắt buộc khi tích, mọi lịch). Hết ngày đó (giờ Việt Nam) DB ngừng đẩy data mới vào
 * chiến dịch; chiến dịch gửi nốt data còn lại rồi tự "Hoàn thành". Bỏ tích lúc tạo = chỉ lấy data đang có trong nhóm.
 *
 * Hợp đồng dùng chung Web, iOS và Desktop: câu chữ (đã duyệt), giá trị ô lúc mở form, giới hạn ô chọn ngày, kiểm tra lúc lưu,
 * dòng trạng thái và câu lỗi của RPC aka_agent_set_campaign_data_group_sync. Không import file khác để chép được nguyên văn.
 * Bản gốc: akaAgentWebApp packages/control-api/src/dataGroupSync.ts. Desktop chép nguyên văn sang src/shared/dataGroupSync.ts
 * (sửa ở WebApp trước rồi chép lại; bài kiểm so md5 hai bản).
 */

/** Lịch Hàng ngày: ngày kết thúc đồng bộ đặt sẵn = hôm nay + số ngày này. */
export const DATA_GROUP_SYNC_DEFAULT_DAYS = 30
/** Ngày kết thúc đồng bộ tối đa = hôm nay + số ngày này (ô chọn ngày chặn ngay, DB kiểm lại). */
export const DATA_GROUP_SYNC_MAX_DAYS = 365

/** Desktop ghi "data", "nhóm"; Web và iOS ghi "người", "nhóm khách hàng". */
export type DataGroupSyncWording = 'desktop' | 'web'

export interface DataGroupSyncTexts {
  checkbox: string
  dateLabel: string
  onceHint: string
  receiving: string
  stopped: string
  reopenTitle: string
  reopenBody: string
  reopenConfirm: string
  reopenCancel: string
}

const TEXTS: Record<DataGroupSyncWording, DataGroupSyncTexts> = {
  desktop: {
    checkbox: 'Liên tục đồng bộ data mới từ nhóm vào chiến dịch',
    dateLabel: 'Ngày kết thúc đồng bộ',
    onceHint: 'Chỉ lấy data đang có trong nhóm lúc tạo chiến dịch. Data thêm vào nhóm sau đó không vào chiến dịch.',
    receiving: 'Đang nhận data mới',
    stopped: 'Đã dừng nhận data mới',
    reopenTitle: 'Nhận data mới trở lại',
    reopenBody: 'Chọn ngày kết thúc đồng bộ mới.',
    reopenConfirm: 'Nhận data mới',
    reopenCancel: 'Huỷ'
  },
  web: {
    checkbox: 'Liên tục đồng bộ người mới từ nhóm khách hàng vào chiến dịch',
    dateLabel: 'Ngày kết thúc đồng bộ',
    onceHint: 'Chỉ lấy người đang có trong nhóm khách hàng lúc tạo chiến dịch. Người thêm vào nhóm khách hàng sau đó không vào chiến dịch.',
    receiving: 'Đang nhận người mới',
    stopped: 'Đã dừng nhận người mới',
    reopenTitle: 'Nhận người mới trở lại',
    reopenBody: 'Chọn ngày kết thúc đồng bộ mới.',
    reopenConfirm: 'Nhận người mới',
    reopenCancel: 'Huỷ'
  }
}

export function dataGroupSyncTexts(wording: DataGroupSyncWording): DataGroupSyncTexts {
  return TEXTS[wording]
}

export const DATA_GROUP_SYNC_PAST_ERROR = 'Ngày kết thúc đồng bộ phải từ hôm nay trở đi.'
export const DATA_GROUP_SYNC_TOO_FAR_ERROR = 'Ngày kết thúc đồng bộ tối đa sau 365 ngày kể từ hôm nay.'
export const DATA_GROUP_SYNC_REQUIRED_ERROR = 'Vui lòng chọn ngày kết thúc đồng bộ.'

/** Mã lỗi RPC aka_agent_set_campaign_data_group_sync → câu cho khách; mã khác trả null (nơi gọi dùng câu chung của mình). */
export function dataGroupSyncErrorMessage(raw: unknown): string | null {
  const text = String(raw ?? '')
  if (text.includes('data_group_sync_end_date_past')) return DATA_GROUP_SYNC_PAST_ERROR
  if (text.includes('data_group_sync_end_date_too_far')) return DATA_GROUP_SYNC_TOO_FAR_ERROR
  if (text.includes('data_group_sync_end_date_required')) return DATA_GROUP_SYNC_REQUIRED_ERROR
  return null
}

/** RPC chưa có trên DB (chưa apply V723): app bỏ qua phần đồng bộ và chạy như trước. */
export function isDataGroupSyncRpcMissing(raw: unknown): boolean {
  const text = String(raw ?? '')
  if (text.includes('PGRST202')) return true
  return text.includes('aka_agent_set_campaign_data_group_sync')
    && (text.includes('Could not find the function') || text.includes('does not exist'))
}

const DATE_KEY = /^\d{4}-\d{2}-\d{2}$/
const DAY_MS = 86_400_000
const VN_OFFSET_MS = 7 * 3_600_000

/** yyyy-mm-dd là một ngày có thật trên lịch (năm 1000–9999). */
export function isDataGroupSyncDateKey(value: unknown): value is string {
  if (typeof value !== 'string' || !DATE_KEY.test(value)) return false
  const [year, month, day] = value.split('-').map(Number)
  if (year < 1000 || month < 1 || month > 12 || day < 1) return false
  const date = new Date(Date.UTC(year, month - 1, day))
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
}

function keyOfUtcMs(ms: number): string {
  if (!Number.isFinite(ms)) return ''
  const date = new Date(ms)
  const year = date.getUTCFullYear()
  if (year < 1000 || year > 9999) return ''
  return `${year}-${String(date.getUTCMonth() + 1).padStart(2, '0')}-${String(date.getUTCDate()).padStart(2, '0')}`
}

/** Hôm nay theo giờ Việt Nam (UTC+7 cố định), yyyy-mm-dd. */
export function dataGroupSyncToday(now: Date = new Date()): string {
  return keyOfUtcMs(now.getTime() + VN_OFFSET_MS)
}

/** Ngày yyyy-mm-dd của một mốc (chuỗi ngày, ISO hoặc Date) theo giờ Việt Nam; không đọc được thì chuỗi rỗng. */
export function dataGroupSyncDateKey(value: string | Date | null | undefined): string {
  if (typeof value === 'string') {
    if (DATE_KEY.test(value)) return isDataGroupSyncDateKey(value) ? value : ''
    if (!value.trim()) return ''
    return keyOfUtcMs(Date.parse(value) + VN_OFFSET_MS)
  }
  if (value instanceof Date) return keyOfUtcMs(value.getTime() + VN_OFFSET_MS)
  return ''
}

/** `key` + `days` ngày; key sai thì chuỗi rỗng. */
export function addDataGroupSyncDays(key: string, days: number): string {
  if (!isDataGroupSyncDateKey(key)) return ''
  const [year, month, day] = key.split('-').map(Number)
  return keyOfUtcMs(Date.UTC(year, month - 1, day) + days * DAY_MS)
}

/** Giới hạn ô chọn ngày: từ hôm nay tới hôm nay + 365. */
export function dataGroupSyncDateBounds(today: string): { min: string; max: string } {
  return { min: today, max: addDataGroupSyncDays(today, DATA_GROUP_SYNC_MAX_DAYS) }
}

function clampToBounds(key: string, today: string): string {
  const { min, max } = dataGroupSyncDateBounds(today)
  if (!isDataGroupSyncDateKey(key)) return ''
  if (key < min) return min
  if (max && key > max) return max
  return key
}

export interface DataGroupSyncDefaultInput {
  /** 'daily' | 'weekly' | 'monthly' | khác. */
  scheduleType: string | null | undefined
  /** Ngày kết thúc của chiến dịch (lịch tuần / tháng), yyyy-mm-dd hoặc ISO. */
  scheduleEndDate?: string | null
  /** Hôm nay theo giờ Việt Nam, yyyy-mm-dd. */
  today: string
}

/**
 * Ngày kết thúc đồng bộ đặt sẵn (câu 1 đã chốt): lịch tuần / tháng = ngày kết thúc của chiến dịch; lịch Hàng ngày (và khi lịch
 * tuần / tháng chưa có ngày kết thúc) = hôm nay + 30 ngày. Luôn nằm trong khoảng ô chọn ngày cho phép.
 */
export function defaultDataGroupSyncEndDate(input: DataGroupSyncDefaultInput): string {
  const type = String(input.scheduleType || '')
  if (type === 'weekly' || type === 'monthly') {
    const end = dataGroupSyncDateKey(input.scheduleEndDate ?? null)
    if (end) return clampToBounds(end, input.today)
  }
  return clampToBounds(addDataGroupSyncDays(input.today, DATA_GROUP_SYNC_DEFAULT_DAYS), input.today)
}

/** Lỗi của ô ngày kết thúc đồng bộ lúc lưu (chỉ khi đang tích); null khi hợp lệ. Không so với ngày kết thúc của chiến dịch. */
export function dataGroupSyncEndDateError(date: string, today: string): string | null {
  if (!isDataGroupSyncDateKey(date)) return DATA_GROUP_SYNC_REQUIRED_ERROR
  const { min, max } = dataGroupSyncDateBounds(today)
  if (date < min) return DATA_GROUP_SYNC_PAST_ERROR
  if (max && date > max) return DATA_GROUP_SYNC_TOO_FAR_ERROR
  return null
}

/** dd/mm/yyyy từ yyyy-mm-dd. */
export function formatDataGroupSyncDate(key: string | null | undefined): string {
  if (!key || !isDataGroupSyncDateKey(key)) return ''
  const [year, month, day] = key.split('-')
  return `${day}/${month}/${year}`
}

/** Phần nguồn Nhóm data app cần để hiện trạng thái (khớp cột của auto_campaign_data_group_sources). */
export interface DataGroupSyncSourceState {
  status: 'baselining' | 'active' | 'stopped' | string
  stopReason?: string | null
  syncEndDate?: string | null
  syncOnce?: boolean | null
}

/**
 * Dòng trạng thái "Nhận data mới" trong chi tiết chiến dịch (câu 4 và 5 đã duyệt). Nguồn đang nạp dữ liệu ban đầu trả null
 * (nơi gọi hiện câu riêng của mình).
 */
export function describeDataGroupSync(source: DataGroupSyncSourceState, wording: DataGroupSyncWording): string | null {
  const texts = TEXTS[wording]
  const end = formatDataGroupSyncDate(source.syncEndDate ?? null)
  if (source.status === 'active') {
    if (source.syncOnce) return texts.receiving
    return end ? `${texts.receiving} đến hết ngày ${end}` : texts.receiving
  }
  if (source.status === 'stopped') {
    if (source.stopReason === 'sync_ended' && end) return `${texts.stopped} (hết ngày đồng bộ ${end})`
    return texts.stopped
  }
  return null
}

/** Ô tích ở form Sửa theo trạng thái thật của nguồn (câu 10 đã chốt): đang nhận / đang nạp → tích, đã dừng → không tích. */
export function dataGroupSyncCheckedForSource(source: DataGroupSyncSourceState | null | undefined): boolean {
  if (!source) return true
  return source.status !== 'stopped'
}
