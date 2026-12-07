/**
 * Hỏi đáp chiến dịch, bản "khách tự xử lý" (docs/AI_CHAT_HOI_DAP_TU_XU_LY_PLAN.md, chốt 29/11/2026): phần của `answerJson` mà
 * app hiện thành BỘ ĐIỀU KHIỂN và video dưới câu trả lời. Một nguồn cho API (chốt chặn ở `/answer`), Web, iOS và Desktop.
 *
 * Bộ trả lời chỉ ĐỀ XUẤT điều khiển kèm giá trị điền sẵn. App thực hiện khi khách bấm, bằng quyền của chính khách và qua đúng
 * lệnh của nút tương ứng trong app; máy chủ kiểm lại mọi giá trị như khi khách tự sửa trong form.
 *
 * Tệp này tách khỏi `aiChat.ts` vì Desktop giữ một bản chép nguyên văn của `aiChat.ts` (smoke so md5). Desktop cũng chép nguyên văn
 * tệp này sang `src/shared/aiChatGuide.ts` (sửa ở đây trước rồi chép lại); không trải `Set` / `Map` vì tsconfig.web.json của Desktop không đặt target.
 */

/** Nơi khách hỏi (`thread.source`). `api` là nhân viên CSKH hỏi hộ: không có điều khiển. */
export type AiChatGuideSource = 'web' | 'ios' | 'desktop' | 'api'
/** Nền tảng tài khoản của chiến dịch như `/data/campaign` trả (`account.platform`). */
export type AiChatGuidePlatform = 'zalo' | 'zalo-desktop' | 'sms' | 'facebook' | 'email'

export const AI_CHAT_GUIDE_CONTROL_KINDS = [
  'dang_nhap_lai', 'tiep_tuc', 'chay_ngay', 'lich_chay', 'gioi_han', 'trang_thai_hanh_dong', 'tam_dung_chien_dich_khac',
  'huy_loi_moi_ket_ban', 'sua_chien_dich', 'them_data', 'nhan_ban', 'xuat_excel',
  // Đầu ra theo loại câu hỏi (docs/AI_CHAT_ANSWER_TYPES_PLAN.md mục 5.2, 07/12/2026). Bản app cũ bỏ qua các loại này.
  'xem_bao_cao', 'xem_ket_qua', 'noi_dung', 'tam_dung', 'tai_khoan_chay_tiep', 'mo_trang'
] as const
export type AiChatGuideControlKind = (typeof AI_CHAT_GUIDE_CONTROL_KINDS)[number]

export const AI_CHAT_GUIDE_MAX_CONTROLS = 3
export const AI_CHAT_GUIDE_MAX_STEPS = 3
export const AI_CHAT_GUIDE_MAX_CAUSES = 2
export const AI_CHAT_GUIDE_MAX_SUMMARY = 300
export const AI_CHAT_GUIDE_MAX_STEP = 240
export const AI_CHAT_GUIDE_MAX_ANSWER = 1_400
/** Điều khiển chỉ bấm được trong khoảng này sau câu trả lời; quá hạn app đổi thành "Hỏi lại". */
export const AI_CHAT_GUIDE_CONTROL_TTL_MS = 2 * 60 * 60_000
/** Mỗi lần đề xuất tăng giới hạn ngày không quá tỉ lệ này so với mức đang cài. */
export const AI_CHAT_GUIDE_MAX_LIMIT_RAISE = 0.2
/** Mã nguyên nhân khi không mục nào của sổ tay khớp. */
export const AI_CHAT_GUIDE_OTHER_CAUSE = 'khac'

/** Tên nút của từng điều khiển (app hiện; bộ trả lời không tự đặt tên nút). Nhãn riêng theo nền tảng ở `aiChatGuideControlLabel`. */
export const AI_CHAT_GUIDE_CONTROL_LABELS: Readonly<Record<AiChatGuideControlKind, string>> = {
  dang_nhap_lai: 'Đăng nhập lại',
  tiep_tuc: 'Tiếp tục chạy',
  chay_ngay: 'Chạy ngay',
  lich_chay: 'Cập nhật lịch chạy',
  gioi_han: 'Cập nhật giới hạn gửi',
  trang_thai_hanh_dong: 'Trạng thái hành động',
  tam_dung_chien_dich_khac: 'Tạm dừng chiến dịch đang giữ tài khoản',
  huy_loi_moi_ket_ban: 'Tạo chiến dịch hủy lời mời kết bạn',
  sua_chien_dich: 'Sửa chiến dịch',
  them_data: 'Thêm người nhận',
  nhan_ban: 'Nhân bản',
  xuat_excel: 'Xuất Excel',
  xem_bao_cao: 'Xem báo cáo',
  xem_ket_qua: 'Xem kết quả chạy',
  noi_dung: 'Cập nhật nội dung',
  tam_dung: 'Dừng chiến dịch',
  tai_khoan_chay_tiep: 'Cho tài khoản chạy tiếp',
  mo_trang: 'Mở trang'
}

/** Trang `mo_trang` mở được: Tài khoản, Nhóm khách hàng, Lấy danh bạ Zalo, Mẫu nội dung, Nâng cấp và mua gói. */
export const AI_CHAT_GUIDE_PAGES = ['tai_khoan', 'nhom_khach_hang', 'lay_danh_ba', 'mau_noi_dung', 'nang_cap'] as const
export type AiChatGuidePage = (typeof AI_CHAT_GUIDE_PAGES)[number]
export const AI_CHAT_GUIDE_PAGE_LABELS: Readonly<Record<AiChatGuidePage, string>> = {
  tai_khoan: 'Mở trang Tài khoản',
  nhom_khach_hang: 'Mở Nhóm khách hàng',
  lay_danh_ba: 'Mở Lấy danh bạ Zalo',
  mau_noi_dung: 'Mở Mẫu nội dung',
  nang_cap: 'Mở Nâng cấp và mua gói'
}
/** Tên trang trên app Desktop (menu của Desktop). */
const DESKTOP_PAGE_LABELS: Readonly<Partial<Record<AiChatGuidePage, string>>> = { nhom_khach_hang: 'Mở Nhóm data', lay_danh_ba: 'Mở Quét data' }
/** Kết quả lọc sẵn khi mở tab Kết quả chạy. */
export const AI_CHAT_GUIDE_RESULT_FILTERS = ['thanh_cong', 'chua_gui_duoc'] as const
export type AiChatGuideResultFilter = (typeof AI_CHAT_GUIDE_RESULT_FILTERS)[number]

/** Nhãn khác đi trên một nền tảng, đúng chữ của nút tương ứng trong app đó (đọc code 29/11/2026). */
const SOURCE_LABELS: Readonly<Partial<Record<AiChatGuideSource, Partial<Record<AiChatGuideControlKind, string>>>>> = {
  ios: { tiep_tuc: 'Chạy tiếp', gioi_han: 'Sửa giới hạn', nhan_ban: 'Nhân bản chiến dịch', xuat_excel: 'Xuất kết quả', xem_ket_qua: 'Xem kết quả', tam_dung: 'Tạm dừng' },
  desktop: { them_data: 'Thêm data', huy_loi_moi_ket_ban: 'Tạo chiến dịch huỷ lời mời kết bạn' }
}

export function aiChatGuideControlLabel(kind: AiChatGuideControlKind, source: AiChatGuideSource | null): string {
  return (source ? SOURCE_LABELS[source]?.[kind] : undefined) ?? AI_CHAT_GUIDE_CONTROL_LABELS[kind]
}

/** Tên nút của một điều khiển cụ thể: `mo_trang` theo trang được mở, còn lại như `aiChatGuideControlLabel`. */
export function aiChatGuideControlText(control: AiChatGuideControl, source: AiChatGuideSource | null): string {
  if (control.loai === 'mo_trang') return (source === 'desktop' ? DESKTOP_PAGE_LABELS[control.gia_tri.trang] : undefined) ?? AI_CHAT_GUIDE_PAGE_LABELS[control.gia_tri.trang]
  return aiChatGuideControlLabel(control.loai, source)
}

/**
 * Cách app thực hiện khi khách bấm (chốt 29/11/2026): `ngay` = một chạm, làm luôn; `form` = mở form điền sẵn, khách xem rồi Lưu;
 * `hoi_lai` = hỏi lại một lần rồi làm; `mo_man` = chỉ mở đúng màn của app.
 */
export type AiChatGuideControlMode = 'ngay' | 'form' | 'hoi_lai' | 'mo_man'
export const AI_CHAT_GUIDE_CONTROL_MODES: Readonly<Record<AiChatGuideControlKind, AiChatGuideControlMode>> = {
  dang_nhap_lai: 'ngay',
  tiep_tuc: 'ngay',
  chay_ngay: 'form',
  lich_chay: 'form',
  gioi_han: 'form',
  trang_thai_hanh_dong: 'form',
  tam_dung_chien_dich_khac: 'hoi_lai',
  huy_loi_moi_ket_ban: 'form',
  sua_chien_dich: 'mo_man',
  them_data: 'mo_man',
  nhan_ban: 'mo_man',
  xuat_excel: 'mo_man',
  xem_bao_cao: 'mo_man',
  xem_ket_qua: 'mo_man',
  noi_dung: 'form',
  tam_dung: 'hoi_lai',
  tai_khoan_chay_tiep: 'mo_man',
  mo_trang: 'mo_man'
}

export interface AiChatGuideScheduleValue {
  /** `HH:MM` giờ Việt Nam. */
  gio_bat_dau?: string
  /** `HH:MM`, hoặc null để bỏ giờ dừng. */
  gio_dung?: string | null
  chay_tiep_hom_sau?: boolean
  kieu_lich?: 'daily' | 'weekly' | 'monthly'
  /** Thứ trong tuần cho lịch tuần: 1 (Thứ Hai) … 7 (Chủ Nhật). */
  thu_trong_tuan?: number[]
  /** `YYYY-MM-DD`. */
  ngay_ket_thuc?: string
}

export interface AiChatGuideLimitValue {
  /** `giam` / `gian` (nghỉ lâu hơn) luôn được; `tang` bị cấm khi nền tảng vừa hạn chế tài khoản. */
  huong: 'tang' | 'giam' | 'gian'
  hanh_dong?: Array<{ ma: string; moi_ngay?: number; moi_khung?: number; so_phut_khung?: number }>
  /** Giây nghỉ giữa 2 lần gửi. */
  nghi_giua_2_lan?: number
}

export interface AiChatGuideActionStateValue {
  /** Mã hành động của tài khoản (ví dụ `zalo_message_stranger`), lấy từ `/data/campaign/actions`. */
  hanh_dong: string
  /** `mo_lai_ngay` chỉ cho khóa do giới hạn khách tự cài; `giu_khoa` = để nguyên tới giờ mở; `tam_khoa` = khóa tới `den`. */
  de_xuat: 'mo_lai_ngay' | 'giu_khoa' | 'tam_khoa'
  /** `HH:MM DD/MM/YYYY` giờ Việt Nam, bắt buộc với `tam_khoa`. */
  den?: string
}

export type AiChatGuideControl =
  | { loai: 'lich_chay' | 'chay_ngay'; gia_tri?: AiChatGuideScheduleValue }
  | { loai: 'gioi_han'; gia_tri: AiChatGuideLimitValue }
  | { loai: 'trang_thai_hanh_dong'; gia_tri: AiChatGuideActionStateValue }
  | { loai: 'tam_dung_chien_dich_khac'; gia_tri: { chien_dich_id: number } }
  | { loai: 'huy_loi_moi_ket_ban'; gia_tri?: { so_moi_luot?: number } }
  | { loai: 'xem_ket_qua'; gia_tri?: { loc?: AiChatGuideResultFilter } }
  | { loai: 'mo_trang'; gia_tri: { trang: AiChatGuidePage } }
  | { loai: 'dang_nhap_lai' | 'tiep_tuc' | 'sua_chien_dich' | 'them_data' | 'nhan_ban' | 'xuat_excel' | 'xem_bao_cao' | 'noi_dung' | 'tam_dung' | 'tai_khoan_chay_tiep' }

export interface AiChatGuideVideo { tieu_de: string; url: string }

type Row = Record<string, unknown>
const isRow = (value: unknown): value is Row => !!value && typeof value === 'object' && !Array.isArray(value)
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/
const DATE = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/
export const AI_CHAT_GUIDE_MOMENT = /^([01]\d|2[0-3]):[0-5]\d (0[1-9]|[12]\d|3[01])\/(0[1-9]|1[0-2])\/\d{4}$/
const ACTION_CODE = /^[a-z][a-z0-9_]{2,60}$/
const int = (value: unknown, min: number, max: number): value is number => typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max

/**
 * Điều khiển nào làm được ở đâu. Chiến dịch Facebook chỉ sửa trên app Desktop (V476); đăng nhập Zalo quét QR, Zalo trình duyệt và
 * Facebook chỉ làm được trên app Desktop; chiến dịch Email chạy và sửa trên app Desktop như Facebook; nhân viên CSKH hỏi hộ (`api`)
 * không có điều khiển.
 */
export function aiChatGuideControlAvailable(kind: AiChatGuideControlKind, source: AiChatGuideSource | null, platform: AiChatGuidePlatform | null): boolean {
  if (source === null || source === 'api') return false
  if (kind === 'huy_loi_moi_ket_ban') return platform === 'zalo' || (platform === 'zalo-desktop' && source === 'desktop')
  if (kind === 'tiep_tuc' || kind === 'tam_dung_chien_dich_khac' || kind === 'trang_thai_hanh_dong' || kind === 'tam_dung') return true
  if (kind === 'dang_nhap_lai') return source === 'desktop' ? platform !== 'sms' : platform === 'zalo'
  if (kind === 'xuat_excel' || kind === 'xem_bao_cao' || kind === 'xem_ket_qua' || kind === 'mo_trang') return true
  // Tài khoản Zalo chạy trên máy chủ và SMS bật lại được ở Web / iOS; tài khoản chạy trên app Desktop thì trên app Desktop.
  if (kind === 'tai_khoan_chay_tiep') return source === 'desktop' || platform === 'zalo' || platform === 'sms'
  // Sửa lịch, giới hạn, nội dung, thêm người nhận, nhân bản.
  return source === 'desktop' || (platform !== 'facebook' && platform !== 'email')
}

/**
 * Điều khiển làm được ở nơi khách hỏi, xét cả giá trị: iOS không có nút hay link mua gói (`mo_trang` trang `nang_cap`) và không có
 * trang Lấy danh bạ Zalo.
 * Dùng ở app khi hiện nút và ở chốt chặn khi nhận câu trả lời.
 */
export function aiChatGuideControlUsable(control: AiChatGuideControl, source: AiChatGuideSource | null, platform: AiChatGuidePlatform | null): boolean {
  if (!aiChatGuideControlAvailable(control.loai, source, platform)) return false
  if (control.loai === 'mo_trang') {
    const page = control.gia_tri.trang
    if (source === 'ios' && (page === 'nang_cap' || page === 'lay_danh_ba')) return false
    return !(page === 'lay_danh_ba' && platform !== 'zalo' && platform !== 'zalo-desktop')
  }
  return true
}

/** Lỗi dạng của một điều khiển (null khi đúng dạng). Chỉ kiểm dạng; luật của form được kiểm lại khi khách bấm Lưu. */
export function aiChatGuideControlShapeError(value: unknown): string | null {
  if (!isRow(value) || typeof value.loai !== 'string') return 'mỗi điều khiển là một object có "loai"'
  const kind = value.loai as AiChatGuideControlKind
  if (!AI_CHAT_GUIDE_CONTROL_KINDS.includes(kind)) return `"loai" không có trong danh sách cho phép: ${value.loai}`
  const data = value.gia_tri
  if (kind === 'lich_chay' || kind === 'chay_ngay') {
    if (kind === 'chay_ngay' && (data === undefined || data === null)) return null
    if (!isRow(data)) return 'lich_chay cần "gia_tri"'
    if (data.gio_bat_dau !== undefined && !(typeof data.gio_bat_dau === 'string' && TIME.test(data.gio_bat_dau))) return 'gio_bat_dau phải dạng HH:MM'
    if (data.gio_dung !== undefined && data.gio_dung !== null && !(typeof data.gio_dung === 'string' && TIME.test(data.gio_dung))) return 'gio_dung phải dạng HH:MM hoặc null'
    if (data.chay_tiep_hom_sau !== undefined && typeof data.chay_tiep_hom_sau !== 'boolean') return 'chay_tiep_hom_sau phải là true hoặc false'
    if (data.kieu_lich !== undefined && !['daily', 'weekly', 'monthly'].includes(data.kieu_lich as string)) return 'kieu_lich phải là daily, weekly hoặc monthly'
    if (data.thu_trong_tuan !== undefined && !(Array.isArray(data.thu_trong_tuan) && data.thu_trong_tuan.length > 0 && data.thu_trong_tuan.every(day => int(day, 1, 7)))) return 'thu_trong_tuan là mảng số 1 đến 7'
    if (data.ngay_ket_thuc !== undefined && !(typeof data.ngay_ket_thuc === 'string' && DATE.test(data.ngay_ket_thuc))) return 'ngay_ket_thuc phải dạng YYYY-MM-DD'
    if (kind === 'lich_chay' && !Object.keys(data).length) return 'lich_chay cần ít nhất một giá trị đề xuất'
    return null
  }
  if (kind === 'gioi_han') {
    if (!isRow(data) || !['tang', 'giam', 'gian'].includes(data.huong as string)) return 'gioi_han cần "gia_tri.huong" là tang, giam hoặc gian'
    if (data.nghi_giua_2_lan !== undefined && !int(data.nghi_giua_2_lan, 0, 3_600)) return 'nghi_giua_2_lan là số giây từ 0 đến 3600'
    const actions = data.hanh_dong === undefined ? [] : data.hanh_dong
    if (!Array.isArray(actions) || actions.length > 6) return 'hanh_dong là mảng tối đa 6 mục'
    for (const action of actions) {
      if (!isRow(action) || typeof action.ma !== 'string' || !ACTION_CODE.test(action.ma)) return 'mỗi mục hanh_dong cần "ma" là mã hành động'
      if (action.moi_ngay !== undefined && !int(action.moi_ngay, 1, 5_000)) return 'moi_ngay là số từ 1 đến 5000'
      if (action.moi_khung !== undefined && !int(action.moi_khung, 1, 5_000)) return 'moi_khung là số từ 1 đến 5000'
      if (action.so_phut_khung !== undefined && !int(action.so_phut_khung, 1, 1_440)) return 'so_phut_khung là số phút từ 1 đến 1440'
    }
    if (!actions.length && data.nghi_giua_2_lan === undefined) return 'gioi_han cần ít nhất một giá trị đề xuất'
    return null
  }
  if (kind === 'trang_thai_hanh_dong') {
    if (!isRow(data) || typeof data.hanh_dong !== 'string' || !ACTION_CODE.test(data.hanh_dong)) return 'trang_thai_hanh_dong cần "gia_tri.hanh_dong" là mã hành động'
    if (!['mo_lai_ngay', 'giu_khoa', 'tam_khoa'].includes(data.de_xuat as string)) return 'de_xuat phải là mo_lai_ngay, giu_khoa hoặc tam_khoa'
    if (data.de_xuat === 'tam_khoa' && !(typeof data.den === 'string' && AI_CHAT_GUIDE_MOMENT.test(data.den))) return 'tam_khoa cần "den" dạng HH:MM DD/MM/YYYY'
    return null
  }
  if (kind === 'tam_dung_chien_dich_khac') return isRow(data) && int(data.chien_dich_id, 1, Number.MAX_SAFE_INTEGER) ? null : 'tam_dung_chien_dich_khac cần "gia_tri.chien_dich_id"'
  if (kind === 'huy_loi_moi_ket_ban') {
    if (data === undefined || data === null) return null
    return isRow(data) && (data.so_moi_luot === undefined || int(data.so_moi_luot, 1, 500)) ? null : 'so_moi_luot là số từ 1 đến 500'
  }
  if (kind === 'xem_ket_qua') {
    if (data === undefined || data === null) return null
    return isRow(data) && (data.loc === undefined || AI_CHAT_GUIDE_RESULT_FILTERS.indexOf(data.loc as AiChatGuideResultFilter) >= 0) ? null : 'xem_ket_qua: "loc" là thanh_cong hoặc chua_gui_duoc'
  }
  if (kind === 'mo_trang') {
    return isRow(data) && AI_CHAT_GUIDE_PAGES.indexOf(data.trang as AiChatGuidePage) >= 0 ? null : `mo_trang cần "gia_tri.trang" là một trong: ${AI_CHAT_GUIDE_PAGES.join(', ')}`
  }
  return null
}

/** Các điều khiển đúng dạng của một câu trả lời (app dùng để hiện; mục sai dạng bị bỏ, không làm hỏng cả câu). */
export function aiChatGuideControls(answerJson: unknown): AiChatGuideControl[] {
  const list = isRow(answerJson) && Array.isArray(answerJson.dieu_khien) ? answerJson.dieu_khien : []
  return list.filter(item => aiChatGuideControlShapeError(item) === null).slice(0, AI_CHAT_GUIDE_MAX_CONTROLS) as AiChatGuideControl[]
}

/** Video của câu trả lời (null khi không có hoặc sai dạng). */
export function aiChatGuideVideo(answerJson: unknown): AiChatGuideVideo | null {
  const video = isRow(answerJson) ? answerJson.video : null
  if (!isRow(video) || typeof video.url !== 'string' || typeof video.tieu_de !== 'string') return null
  const url = video.url.trim(), title = video.tieu_de.trim()
  return /^https:\/\/www\.youtube\.com\/(watch\?v=|shorts\/)[\w-]{11}$/.test(url) && title ? { tieu_de: title, url } : null
}

/**
 * Điều khiển còn bấm được không: trong hạn và chiến dịch còn đúng trạng thái lúc trả lời. `campaignStatus` null = app không biết
 * trạng thái hiện tại (iOS trong màn hội thoại): chỉ xét hạn, máy chủ kiểm lại khi khách bấm.
 */
export function aiChatGuideControlLive(kind: AiChatGuideControlKind, answeredAtMs: number, nowMs: number, campaignStatus: string | null): boolean {
  if (nowMs - answeredAtMs > AI_CHAT_GUIDE_CONTROL_TTL_MS) return false
  if (campaignStatus === null) return true
  if (kind === 'tiep_tuc') return campaignStatus === 'tạm dừng'
  if (kind === 'chay_ngay') return campaignStatus === 'chờ xử lý' || campaignStatus === 'tạm dừng'
  if (kind === 'tam_dung') return campaignStatus === 'đang chạy' || campaignStatus === 'chờ xử lý'
  return true
}

/** Câu trả lời theo khuôn "khách tự xử lý" (có `ma_nguyen_nhan`): app hiện điều khiển, video và câu "Đã xử lý được chưa?". */
export function isAiChatGuideAnswer(answerJson: unknown): boolean {
  return isRow(answerJson) && typeof answerJson.ma_nguyen_nhan === 'string' && answerJson.ma_nguyen_nhan.trim() !== ''
}

/**
 * Câu trả lời có việc khách cần làm không (có bước hoặc có nút). Không có (chiến dịch dừng / chờ đúng như hệ thống quy định, chỉ
 * thông báo, chốt 29/11/2026) thì app không hỏi "Đã xử lý được chưa?" mà chỉ để hai nút đánh giá như câu thường.
 */
export function aiChatGuideNeedsAction(answerJson: unknown): boolean {
  if (!isRow(answerJson)) return false
  const steps = Array.isArray(answerJson.cach_xu_ly) ? answerJson.cach_xu_ly.filter(step => typeof step === 'string' && step.trim()) : []
  return steps.length > 0 || aiChatGuideControls(answerJson).length > 0
}

/** Giờ chiến dịch tự chạy lại (`HH:MM DD/MM/YYYY`, giờ Việt Nam); null khi không có hoặc sai dạng. */
export function aiChatGuideResumeAt(answerJson: unknown): string | null {
  const value = isRow(answerJson) && typeof answerJson.tu_chay_lai_luc === 'string' ? answerJson.tu_chay_lai_luc.trim() : ''
  return AI_CHAT_GUIDE_MOMENT.test(value) ? value : null
}

/** Mã video YouTube của một link đã qua `aiChatGuideVideo`. */
export function aiChatGuideYoutubeId(url: string): string | null {
  return /^https:\/\/www\.youtube\.com\/(?:watch\?v=|shorts\/)([\w-]{11})$/.exec(url)?.[1] ?? null
}

const WEEKDAYS = ['Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy', 'Chủ Nhật']
const SCHEDULE_KINDS = { daily: 'Hàng ngày', weekly: 'Hàng tuần', monthly: 'Hàng tháng' } as const

/** Các dòng "đề xuất" của lịch chạy, để form hiện cho khách xem trước khi Lưu. */
export function aiChatGuideScheduleLines(value: AiChatGuideScheduleValue | undefined): string[] {
  if (!value) return []
  const lines: string[] = []
  if (value.kieu_lich) lines.push(`Kiểu lịch: ${SCHEDULE_KINDS[value.kieu_lich]}`)
  if (value.thu_trong_tuan?.length) lines.push(`Chạy vào: ${value.thu_trong_tuan.filter((day, index, all) => all.indexOf(day) === index).sort((a, b) => a - b).map(day => WEEKDAYS[day - 1]).join(', ')}`)
  if (value.gio_bat_dau) lines.push(`Giờ chạy: ${value.gio_bat_dau}`)
  if (value.gio_dung === null) lines.push('Bỏ giờ dừng trong ngày')
  else if (value.gio_dung) lines.push(`Giờ dừng trong ngày: ${value.gio_dung}`)
  if (value.chay_tiep_hom_sau !== undefined) lines.push(value.chay_tiep_hom_sau ? 'Hôm sau tiếp tục chạy theo giờ hẹn' : 'Hôm sau không chạy tiếp')
  if (value.ngay_ket_thuc) lines.push(`Ngày kết thúc: ${value.ngay_ket_thuc.slice(8, 10)}/${value.ngay_ket_thuc.slice(5, 7)}/${value.ngay_ket_thuc.slice(0, 4)}`)
  return lines
}

/**
 * Giới hạn đề xuất cho MỘT hành động, đã áp luật an toàn: không vượt trần gói, và khi tăng thì giới hạn ngày không quá
 * `AI_CHAT_GUIDE_MAX_LIMIT_RAISE` so với mức đang cài (form vẫn cho khách sửa tay sau đó).
 */
export function aiChatGuideSuggestedDailyLimit(current: number, suggested: number, direction: AiChatGuideLimitValue['huong'], cap: number | null): number {
  let next = Math.max(1, Math.floor(suggested))
  if (direction === 'tang') next = Math.min(next, Math.max(current + 1, Math.floor(current * (1 + AI_CHAT_GUIDE_MAX_LIMIT_RAISE))))
  else next = Math.min(next, current)
  return cap && cap > 0 ? Math.min(next, cap) : next
}
