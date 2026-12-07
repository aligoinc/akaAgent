/**
 * Hỏi đáp chiến dịch: đầu ra theo loại câu hỏi (docs/AI_CHAT_ANSWER_TYPES_PLAN.md, người dùng đồng ý cả phương án 07/12/2026).
 *
 * Khóa `loai` của `answerJson` chọn MỘT trong bảy cách hiển thị theo câu khách hỏi; các khóa mới (`so_lieu`, `ly_do`, `luu_y`,
 * `can_chu_y`, `lua_chon`, `ma_tham_chieu`, `bang_de_xuat`) và hàm dựng khối hiển thị dùng chung cho API (chốt chặn ở `/answer`),
 * Web, iOS và Desktop. Câu trả lời cũ (không có `loai`) được suy loại để hiện gọn hơn.
 *
 * Bản app cũ chỉ hiểu `tom_tat`, `nguyen_nhan`, `cach_xu_ly`, `cau_hoi_lam_ro`, `dieu_khien` của khuôn 29/11: các khóa đó luôn tự
 * đủ nghĩa, khóa mới chỉ làm câu trả lời gọn và rõ hơn ở bản app mới.
 *
 * Tệp tách khỏi `aiChat.ts` vì Desktop chép nguyên văn `aiChat.ts` (smoke so md5). Desktop chép nguyên văn tệp này cùng
 * `aiChatGuide.ts` (sửa ở đây trước rồi chép lại); không trải `Set` / `Map`, không dùng cú pháp cần target ES2015.
 */
import {
  AI_CHAT_GUIDE_MOMENT, aiChatGuideControlShapeError, aiChatGuideControls, aiChatGuideResumeAt, isAiChatGuideAnswer, type AiChatGuideControl
} from './aiChatGuide.js'

export const AI_CHAT_ANSWER_KINDS = ['tinh_trang', 'can_xu_ly', 'ket_qua', 'cach_lam', 'giai_dap', 'goi_y_cai_dat', 'hoi_lai'] as const
export type AiChatAnswerKind = (typeof AI_CHAT_ANSWER_KINDS)[number]

/** Tên loại (cho CSKH, bảng đo; khách không thấy tên loại). */
export const AI_CHAT_ANSWER_KIND_LABELS: Readonly<Record<AiChatAnswerKind, string>> = {
  tinh_trang: 'Tình trạng', can_xu_ly: 'Cần xử lý', ket_qua: 'Kết quả chạy', cach_lam: 'Cách làm', giai_dap: 'Giải đáp',
  goi_y_cai_dat: 'Gợi ý cài đặt', hoi_lai: 'Hỏi lại'
}

/** Tiêu đề khối bước theo loại. */
const STEP_TITLES: Readonly<Record<AiChatAnswerKind, string>> = {
  tinh_trang: 'Việc cần làm', can_xu_ly: 'Việc cần làm', ket_qua: 'Việc nên làm', cach_lam: 'Cách làm', giai_dap: 'Cách làm',
  goi_y_cai_dat: 'Cách làm', hoi_lai: 'Việc cần làm'
}
export const AI_CHAT_ANSWER_CAUSE_TITLE = 'Vì sao'

export const AI_CHAT_ANSWER_MAX_METRICS = 4
export const AI_CHAT_ANSWER_MAX_REASONS = 3
export const AI_CHAT_ANSWER_MAX_REASON = 200
export const AI_CHAT_ANSWER_MAX_NOTE = 160
export const AI_CHAT_ANSWER_MAX_ATTENTION = 200
export const AI_CHAT_ANSWER_MIN_CHOICES = 2
export const AI_CHAT_ANSWER_MAX_CHOICES = 4
export const AI_CHAT_ANSWER_MAX_CHOICE = 40
export const AI_CHAT_ANSWER_MAX_REF_CODES = 2
/** Tỷ lệ chỉ hiện khi có từ chừng này lượt (như báo cáo hiệu quả). */
export const AI_CHAT_ANSWER_MIN_RATE_SAMPLE = 30

/**
 * Khối nào được có theo loại (mục 3.2 của phương án). `[min, max]` là số mục. Chốt chặn ở `/answer` kiểm bảng này; app không
 * cần bảng này để hiện.
 */
export interface AiChatAnswerBlockRule {
  causes: readonly [number, number]
  steps: readonly [number, number]
  controls: readonly [number, number]
  metrics: boolean
  reasons: number
  note: boolean
  video: boolean
  choices: readonly [number, number]
  attention: boolean
}
const NONE = [0, 0] as const
export const AI_CHAT_ANSWER_BLOCKS: Readonly<Record<AiChatAnswerKind, AiChatAnswerBlockRule>> = {
  tinh_trang: { causes: [0, 1], steps: NONE, controls: NONE, metrics: false, reasons: 0, note: false, video: false, choices: NONE, attention: true },
  can_xu_ly: { causes: [1, 2], steps: [1, 3], controls: [0, 3], metrics: false, reasons: 0, note: true, video: true, choices: NONE, attention: false },
  ket_qua: { causes: NONE, steps: [0, 1], controls: [0, 2], metrics: true, reasons: AI_CHAT_ANSWER_MAX_REASONS, note: true, video: false, choices: NONE, attention: true },
  cach_lam: { causes: NONE, steps: [1, 4], controls: [0, 2], metrics: false, reasons: 0, note: true, video: true, choices: NONE, attention: true },
  giai_dap: { causes: NONE, steps: [0, 1], controls: [0, 1], metrics: false, reasons: 0, note: true, video: false, choices: NONE, attention: true },
  goi_y_cai_dat: { causes: [0, 1], steps: [0, 2], controls: [1, 2], metrics: false, reasons: 0, note: true, video: true, choices: NONE, attention: true },
  hoi_lai: { causes: NONE, steps: NONE, controls: NONE, metrics: false, reasons: 0, note: false, video: false, choices: [AI_CHAT_ANSWER_MIN_CHOICES, AI_CHAT_ANSWER_MAX_CHOICES], attention: false }
}

/**
 * Nút chỉ mở một màn để xem (không làm thay đổi gì): không cần một bước tương ứng trong `cach_xu_ly` và được gắn với mọi mục sổ
 * tay không phải "chỉ thông báo".
 */
export const AI_CHAT_ANSWER_VIEW_CONTROLS: readonly string[] = ['xem_bao_cao', 'xem_ket_qua', 'mo_trang', 'xuat_excel']

// ---------------------------------------------------------------------------------------------------------------------
// Ô số liệu của `ket_qua`: bộ trả lời chỉ chọn mã ô và kỳ; máy chủ điền nhãn và số từ báo cáo câu đó vừa đọc.
// ---------------------------------------------------------------------------------------------------------------------

export const AI_CHAT_ANSWER_METRIC_PERIODS = ['hom_nay', 'tu_dau'] as const
export type AiChatAnswerMetricPeriod = (typeof AI_CHAT_ANSWER_METRIC_PERIODS)[number]
export const AI_CHAT_ANSWER_METRICS = [
  'tong_nguoi_nhan', 'da_gui', 'thanh_cong', 'chua_gui_duoc', 'con_cho', 'ty_le', 'con_duoc_gui', 'loi_moi_ket_ban', 'da_xem',
  'da_tra_loi', 'da_dong_y_ket_ban', 'du_kien_xong'
] as const
export type AiChatAnswerMetricCode = (typeof AI_CHAT_ANSWER_METRICS)[number]

/** Nhãn khách đọc của từng ô theo kỳ (một nguồn cho máy chủ khi điền và cho lời dặn của bộ trả lời). */
export const AI_CHAT_ANSWER_METRIC_LABELS: Readonly<Record<AiChatAnswerMetricCode, Readonly<Record<AiChatAnswerMetricPeriod, string>>>> = {
  tong_nguoi_nhan: { hom_nay: 'Tổng người nhận', tu_dau: 'Tổng người nhận' },
  da_gui: { hom_nay: 'Đã gửi hôm nay', tu_dau: 'Đã gửi' },
  thanh_cong: { hom_nay: 'Gửi thành công hôm nay', tu_dau: 'Gửi thành công' },
  chua_gui_duoc: { hom_nay: 'Chưa gửi được hôm nay', tu_dau: 'Chưa gửi được' },
  con_cho: { hom_nay: 'Còn chờ gửi', tu_dau: 'Còn chờ gửi' },
  ty_le: { hom_nay: 'Tỷ lệ gửi thành công hôm nay', tu_dau: 'Tỷ lệ gửi thành công' },
  con_duoc_gui: { hom_nay: 'Hôm nay còn gửi được', tu_dau: 'Hôm nay còn gửi được' },
  loi_moi_ket_ban: { hom_nay: 'Lời mời kết bạn đã gửi', tu_dau: 'Lời mời kết bạn đã gửi' },
  da_xem: { hom_nay: 'Đã xem tin', tu_dau: 'Đã xem tin' },
  da_tra_loi: { hom_nay: 'Đã trả lời', tu_dau: 'Đã trả lời' },
  da_dong_y_ket_ban: { hom_nay: 'Đã đồng ý kết bạn', tu_dau: 'Đã đồng ý kết bạn' },
  du_kien_xong: { hom_nay: 'Dự kiến gửi xong (ước tính)', tu_dau: 'Dự kiến gửi xong (ước tính)' }
}

/** Một ô đã điền (máy chủ ghi vào `so_lieu.o`). `gia_tri` là chữ hiện sẵn ("42", "86%"). */
export interface AiChatAnswerMetric { ma: AiChatAnswerMetricCode; nhan: string; gia_tri: string; don_vi?: string; ghi_chu?: string }
export interface AiChatAnswerMetrics { ky: AiChatAnswerMetricPeriod; o: AiChatAnswerMetric[] }

export interface AiChatAnswerReason { noi_dung: string; so_luong?: number; can_lam?: string }
export interface AiChatAnswerAttention { noi_dung: string; dieu_khien: AiChatGuideControl | null }
/** Một dòng bảng "Đang cài → Nên cài" (máy chủ ghi khi nhận câu `goi_y_cai_dat`). */
export interface AiChatAnswerSettingRow { nhan: string; dang_cai: string; nen_cai: string }

type Row = Record<string, unknown>
const isRow = (value: unknown): value is Row => !!value && typeof value === 'object' && !Array.isArray(value)
const text = (value: unknown): string => typeof value === 'string' ? value.trim() : ''
const includes = (list: readonly string[], value: unknown): boolean => typeof value === 'string' && list.indexOf(value) >= 0

/** `loai` ghi trong câu trả lời (null khi không có hoặc sai). */
export function aiChatAnswerDeclaredKind(answerJson: unknown): AiChatAnswerKind | null {
  return isRow(answerJson) && includes(AI_CHAT_ANSWER_KINDS, answerJson.loai) ? answerJson.loai as AiChatAnswerKind : null
}

/**
 * Loại của một câu trả lời: `loai` nếu có; câu cũ thì suy ra (mục 6 của phương án): không bước, không nút → `tinh_trang`, còn
 * lại → `can_xu_ly`. Câu không theo khuôn của Hỏi đáp chiến dịch: null.
 */
export function aiChatAnswerKind(answerJson: unknown): AiChatAnswerKind | null {
  const declared = aiChatAnswerDeclaredKind(answerJson)
  if (declared) return declared
  if (!isAiChatGuideAnswer(answerJson)) return null
  const json = answerJson as Row
  const steps = Array.isArray(json.cach_xu_ly) ? json.cach_xu_ly.filter(step => text(step)) : []
  return steps.length || aiChatGuideControls(json).length ? 'can_xu_ly' : 'tinh_trang'
}

/** Ô số liệu đã điền (bỏ mã chưa điền: khi máy chủ chưa xử lý thì không có ô nào). */
export function aiChatAnswerMetrics(answerJson: unknown): AiChatAnswerMetrics | null {
  const value = isRow(answerJson) ? answerJson.so_lieu : null
  if (!isRow(value) || !includes(AI_CHAT_ANSWER_METRIC_PERIODS, value.ky)) return null
  const items = (Array.isArray(value.o) ? value.o : []).filter(isRow)
    .filter(item => includes(AI_CHAT_ANSWER_METRICS, item.ma) && text(item.nhan) && text(item.gia_tri))
    .slice(0, AI_CHAT_ANSWER_MAX_METRICS)
    .map(item => ({
      ma: item.ma as AiChatAnswerMetricCode, nhan: text(item.nhan), gia_tri: text(item.gia_tri),
      ...(text(item.don_vi) ? { don_vi: text(item.don_vi) } : {}), ...(text(item.ghi_chu) ? { ghi_chu: text(item.ghi_chu) } : {})
    }))
  return items.length ? { ky: value.ky as AiChatAnswerMetricPeriod, o: items } : null
}

export function aiChatAnswerReasons(answerJson: unknown): AiChatAnswerReason[] {
  const list = isRow(answerJson) && Array.isArray(answerJson.ly_do) ? answerJson.ly_do : []
  return list.filter(isRow).filter(item => text(item.noi_dung)).slice(0, AI_CHAT_ANSWER_MAX_REASONS).map(item => ({
    noi_dung: text(item.noi_dung),
    ...(typeof item.so_luong === 'number' && Number.isInteger(item.so_luong) && item.so_luong >= 0 ? { so_luong: item.so_luong } : {}),
    ...(text(item.can_lam) ? { can_lam: text(item.can_lam) } : {})
  }))
}

export function aiChatAnswerNote(answerJson: unknown): string | null {
  return isRow(answerJson) ? text(answerJson.luu_y) || null : null
}

export function aiChatAnswerAttention(answerJson: unknown): AiChatAnswerAttention | null {
  const value = isRow(answerJson) ? answerJson.can_chu_y : null
  if (!isRow(value) || !text(value.noi_dung)) return null
  const control = value.dieu_khien !== undefined && value.dieu_khien !== null && aiChatGuideControlShapeError(value.dieu_khien) === null
    ? value.dieu_khien as AiChatGuideControl : null
  return { noi_dung: text(value.noi_dung), dieu_khien: control }
}

export function aiChatAnswerChoices(answerJson: unknown): string[] {
  const list = isRow(answerJson) && Array.isArray(answerJson.lua_chon) ? answerJson.lua_chon : []
  return list.map(text).filter(Boolean).filter((item, index, all) => all.indexOf(item) === index).slice(0, AI_CHAT_ANSWER_MAX_CHOICES)
}

export function aiChatAnswerRefCodes(answerJson: unknown): string[] {
  const list = isRow(answerJson) && Array.isArray(answerJson.ma_tham_chieu) ? answerJson.ma_tham_chieu : []
  return list.map(text).filter(code => AI_CHAT_REF_CODE.test(code)).slice(0, AI_CHAT_ANSWER_MAX_REF_CODES)
}

export function aiChatAnswerSettingRows(answerJson: unknown): AiChatAnswerSettingRow[] {
  const list = isRow(answerJson) && Array.isArray(answerJson.bang_de_xuat) ? answerJson.bang_de_xuat : []
  return list.filter(isRow).filter(item => text(item.nhan) && text(item.nen_cai)).slice(0, 3)
    .map(item => ({ nhan: text(item.nhan), dang_cai: text(item.dang_cai) || '—', nen_cai: text(item.nen_cai) }))
}

// ---------------------------------------------------------------------------------------------------------------------
// Dựng khối hiển thị
// ---------------------------------------------------------------------------------------------------------------------

export interface AiChatAnswerView {
  kind: AiChatAnswerKind
  /** `loai` do bộ trả lời ghi (false = câu cũ, app tự suy). */
  declared: boolean
  summary: string
  /** Giờ tự chạy lại (`HH:MM DD/MM/YYYY`), hiện một lần ở nhãn trạng thái. */
  resumeAt: string | null
  /** "Vì sao": không hiện ở `tinh_trang` (đã đưa vào Chi tiết). */
  causes: { title: string; items: Array<{ text: string; evidence: string | null }> } | null
  steps: { title: string; items: string[] } | null
  metrics: AiChatAnswerMetrics | null
  reasons: AiChatAnswerReason[]
  settingRows: AiChatAnswerSettingRow[]
  note: string | null
  attention: AiChatAnswerAttention | null
  question: string | null
  choices: string[]
  /** Mục "Chi tiết" đóng sẵn: bằng chứng, mã tham chiếu, thời điểm dữ liệu. */
  details: { lines: string[]; refCodes: string[]; dataAt: string | null }
  /** Câu chỉ thông báo, không có việc khách cần làm (không hỏi "Đã xử lý được chưa?"). */
  informational: boolean
}

/**
 * Các khối hiển thị của một câu trả lời Hỏi đáp chiến dịch theo loại. null khi câu không theo khuôn (app hiện như cũ bằng
 * `aiChatAnswerSections`).
 */
export function aiChatAnswerView(message: { answer?: string | null; answerJson: unknown }): AiChatAnswerView | null {
  const kind = aiChatAnswerKind(message.answerJson)
  if (!kind || !isRow(message.answerJson)) return null
  const json = message.answerJson
  const summary = text(json.tom_tat) || text(message.answer)
  // Không có chữ nào để hiện (dữ liệu hỏng): app hiện như câu cũ.
  if (!summary) return null
  const causeItems = (Array.isArray(json.nguyen_nhan) ? json.nguyen_nhan : []).map(item => {
    if (typeof item === 'string') return { text: item.trim(), evidence: null as string | null }
    const row = isRow(item) ? item : {}
    return { text: text(row.noi_dung), evidence: text(row.bang_chung) || null }
  }).filter(item => item.text)
  const steps = (Array.isArray(json.cach_xu_ly) ? json.cach_xu_ly : []).map(text).filter(Boolean)
  // "Chỉ thông báo" đưa nguyên nhân vào Chi tiết; loại không có khối nguyên nhân (câu cũ, câu lệch khuôn) cũng vậy.
  const hidesCauses = kind === 'tinh_trang' || AI_CHAT_ANSWER_BLOCKS[kind].causes[1] === 0
  const details: string[] = []
  for (const cause of causeItems) {
    if (hidesCauses) details.push(cause.text)
    if (cause.evidence) details.push(cause.evidence)
  }
  const choices = kind === 'hoi_lai' ? aiChatAnswerChoices(json) : []
  return {
    kind,
    declared: aiChatAnswerDeclaredKind(json) !== null,
    summary,
    resumeAt: aiChatGuideResumeAt(json),
    causes: causeItems.length && !hidesCauses ? { title: AI_CHAT_ANSWER_CAUSE_TITLE, items: causeItems.map(item => ({ text: item.text, evidence: null })) } : null,
    steps: steps.length ? { title: STEP_TITLES[kind], items: steps } : null,
    metrics: kind === 'ket_qua' ? aiChatAnswerMetrics(json) : null,
    reasons: kind === 'ket_qua' ? aiChatAnswerReasons(json) : [],
    settingRows: kind === 'goi_y_cai_dat' ? aiChatAnswerSettingRows(json) : [],
    note: aiChatAnswerNote(json),
    attention: aiChatAnswerAttention(json),
    question: text(json.cau_hoi_lam_ro) || null,
    choices,
    details: { lines: details, refCodes: aiChatAnswerRefCodes(json), dataAt: text(json.thoi_diem_du_lieu) || null },
    informational: !steps.length && !aiChatGuideControls(json).length
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// Cách viết cho khách: không từ ngữ kỹ thuật (mục 4 của phương án). Chốt chặn ở `/answer` dùng các luật này.
// ---------------------------------------------------------------------------------------------------------------------

/** Mã lỗi công khai: chữ in hoa liền số (Z120, LIM02, FB02, NET01). */
export const AI_CHAT_REF_CODE = /^[A-Z]{1,5}\d{2,4}$/
/** Chữ cái tiếng Việt (Latin mở rộng) và chữ số: ranh giới của một từ. Không dùng cờ `u` / lookbehind (Desktop không đặt target). */
const W = 'A-Za-z0-9\u00C0-\u1EFF'
const word = (source: string, flags = 'i') => new RegExp(`(^|[^${W}])(?:${source})(?=$|[^${W}])`, flags)
const CODE_IN_TEXT = new RegExp(`(^|[^${W}])([A-Z]{1,5}\\d{2,4})(?=$|[^${W}])`, 'g')
const NUMERIC_CODE = /mã( lỗi)?\s*(\d{2,4})(?!\d)/gi
const CLOCK_WITH_SECONDS = /\b\d{1,2}:\d{2}:\d{2}\b/
const TEMPLATE_VARIABLE = /#\{[^}]*\}/
const SECONDS = /(\d+)\s*giây/gi

function allMatches(pattern: RegExp, value: string, group: number): string[] {
  const out: string[] = []
  const copy = new RegExp(pattern.source, pattern.flags)
  let match = copy.exec(value)
  while (match) {
    out.push(match[group] ?? '')
    if (match[0] === '') copy.lastIndex++
    match = copy.exec(value)
  }
  return out
}

export interface AiChatPlainTextRule { pattern: RegExp; word: string; write: string }
/**
 * Từ kỹ thuật không viết cho khách (so ngoài ngoặc kép, không phân biệt hoa thường). `write` là cách viết thay. Tên nút, tên
 * chiến dịch, tên tài khoản đúng nguyên văn trong ngoặc kép không bị xét (ví dụ nút "Thêm data" của Desktop).
 */
export const AI_CHAT_PLAIN_TEXT_RULES: readonly AiChatPlainTextRule[] = [
  { pattern: word('data'), word: 'data', write: '"người nhận", "danh sách người nhận"' },
  { pattern: word('input'), word: 'input', write: '"người nhận"' },
  { pattern: /thất bại/i, word: 'thất bại', write: '"chưa gửi được", "chưa nhận được"' },
  { pattern: word('phiên đăng nhập|mất phiên|session'), word: 'phiên đăng nhập', write: '"tài khoản bị đăng xuất"' },
  { pattern: word('window|khung \\d+ phút'), word: 'window / khung N phút', write: '"mỗi N phút gửi tối đa M tin"' },
  { pattern: word('nhật ký|logs?'), word: 'nhật ký / log', write: '"theo mục Tiến trình", hoặc bỏ' },
  { pattern: word('máy chủ|server'), word: 'máy chủ / server', write: 'điều khách thấy trong app' },
  { pattern: word('bộ chạy|hàng đợi|api|token|cache|queue|worker'), word: 'bộ chạy / hàng đợi / API / token / cache', write: 'điều khách thấy và việc khách làm' },
  { pattern: /đồng bộ lại phiên/i, word: 'đồng bộ lại phiên', write: 'việc khách làm, ví dụ "đăng nhập lại"' },
  { pattern: /[A-Z]{2,}_[A-Z0-9_]{2,}/, word: 'mã ô chèn', write: 'tên ô chèn đúng như trên form, ví dụ "Họ tên (Excel)"' }
]
const UID_WORD = word('uid')

export interface AiChatPlainTextIssue { rule: 'ma_loi' | 'gio_giay' | 'bien' | 'giay' | 'tu_ky_thuat' | 'cho_xu_ly' | 'uid'; detail: string }

/** Bỏ link, các đoạn trong ngoặc kép (tên nút, tên chiến dịch, tên tài khoản nguyên văn) và tên sản phẩm "Zalo Server". */
function outsideQuotes(value: string): string {
  return value.replace(/https?:\/\/[^\s"'<>)\]]+/g, ' ').replace(/"[^"\n]*"|“[^”\n]*”/g, ' ').replace(/zalo server/gi, 'Zalo')
}

/**
 * Chỗ chưa đạt "không từ ngữ kỹ thuật" trong một đoạn chữ khách đọc. `question` là câu khách hỏi: mã lỗi, "UID" khách đã gõ thì
 * được nhắc lại. `source` là nơi khách hỏi: Web và iOS hiện "Chờ chạy" thay "chờ xử lý".
 */
export function aiChatPlainTextIssues(value: string, options: { question?: string | null; source?: string | null } = {}): AiChatPlainTextIssue[] {
  const out: AiChatPlainTextIssue[] = []
  const asked = (options.question ?? '').toUpperCase()
  // Mã ô chèn `#{…}` báo riêng một lần (luật "bien"), không tính thêm là từ kỹ thuật.
  const plain = outsideQuotes(value).replace(/#\{[^}]*\}/g, ' ')
  const codes = allMatches(CODE_IN_TEXT, plain, 2).filter(code => asked.indexOf(code) < 0)
  const numeric = allMatches(NUMERIC_CODE, plain, 2).filter(code => asked.indexOf(code) < 0)
  if (codes.length || numeric.length) out.push({ rule: 'ma_loi', detail: (codes.length ? codes : numeric.map(code => `mã ${code}`)).slice(0, 3).join(', ') })
  const clock = CLOCK_WITH_SECONDS.exec(value)
  if (clock) out.push({ rule: 'gio_giay', detail: clock[0] })
  const variable = TEMPLATE_VARIABLE.exec(value)
  if (variable) out.push({ rule: 'bien', detail: variable[0] })
  const longSeconds = allMatches(SECONDS, plain, 1).filter(seconds => Number(seconds) >= 120)[0]
  if (longSeconds) out.push({ rule: 'giay', detail: `${longSeconds} giây` })
  for (const rule of AI_CHAT_PLAIN_TEXT_RULES) if (rule.pattern.test(plain)) out.push({ rule: 'tu_ky_thuat', detail: rule.word })
  if (UID_WORD.test(plain) && asked.indexOf('UID') < 0) out.push({ rule: 'uid', detail: 'UID' })
  if ((options.source === 'web' || options.source === 'ios') && /chờ xử lý/i.test(value)) out.push({ rule: 'cho_xu_ly', detail: 'chờ xử lý' })
  return out
}

/** Viết thay cho từng loại chỗ chưa đạt (chốt chặn gửi lại cho bộ trả lời). */
export function aiChatPlainTextAdvice(issue: AiChatPlainTextIssue): string {
  switch (issue.rule) {
    case 'ma_loi': return `Bỏ mã lỗi khỏi chữ khách đọc (${issue.detail}); ghi mã vào ma_tham_chieu. Chỉ nhắc lại mã khi chính khách đã gõ mã đó.`
    case 'gio_giay': return `Giờ viết HH:MM, không có giây (${issue.detail}); cùng ngày thì ghi "hôm nay", "sáng nay".`
    case 'bien': return `Không viết mã ô chèn (${issue.detail}): dùng tên hiển thị của ô chèn, ví dụ "Họ tên (Excel)".`
    case 'giay': return `Thời gian từ 120 giây trở lên đổi sang phút (${issue.detail} → "khoảng N phút").`
    case 'uid': return 'Không viết "UID": viết "mã Zalo của người nhận" (chỉ dùng "UID" khi khách đã dùng).'
    case 'cho_xu_ly': return 'Web và iOS hiện trạng thái này là "Chờ chạy": viết đúng chữ trên màn hình của khách.'
    default: {
      const rule = AI_CHAT_PLAIN_TEXT_RULES.filter(item => item.word === issue.detail)[0]
      return `Không dùng từ kỹ thuật "${issue.detail}"${rule ? `: viết ${rule.write}` : ''}.`
    }
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// Câu điền sẵn và câu gợi ý theo trạng thái chiến dịch (mục 8 của phương án)
// ---------------------------------------------------------------------------------------------------------------------

/** Câu điền sẵn "vì sao không chạy" của agent (`ai_project.default_question`); câu này vẫn trả lời theo nguyên nhân. */
export const AI_CHAT_WHY_NOT_RUNNING_QUESTION = 'Tại sao chiến dịch không chạy?'
/** Agent Hỏi đáp chiến dịch dùng câu gợi ý theo trạng thái. */
export const AI_CHAT_STATUS_QUESTION_PROJECTS: readonly string[] = ['hoi-dap-chien-dich', 'hoi-dap-chien-dich-desktop']

const STATUS_QUESTIONS = {
  stopped: { prefill: null, suggestions: ['Khi nào chiến dịch chạy tiếp?'] },
  running: { prefill: 'Hôm nay chiến dịch đã gửi được bao nhiêu?', suggestions: ['Khi nào gửi xong?', 'Vì sao có người chưa nhận được?'] },
  done: { prefill: 'Kết quả chiến dịch thế nào?', suggestions: ['Gửi tiếp cho người mới thế nào?', 'Ai đã xem tin?'] }
} as const
/** Nhóm "Tôi muốn…" ở mọi trạng thái: nhãn ngắn trên nút và câu gửi đi. */
export const AI_CHAT_WANT_QUESTIONS: ReadonlyArray<{ label: string; question: string }> = [
  { label: 'Thêm người nhận', question: 'Tôi muốn thêm người nhận vào chiến dịch này.' },
  { label: 'Đổi nội dung', question: 'Tôi muốn đổi nội dung tin nhắn của chiến dịch này.' },
  { label: 'Đổi giờ chạy', question: 'Tôi muốn đổi giờ chạy của chiến dịch này.' }
]

export interface AiChatStatusQuestions { prefill: string; suggestions: string[]; wants: ReadonlyArray<{ label: string; question: string }> }

/**
 * Câu điền sẵn và câu gợi ý cho cửa sổ hỏi, theo trạng thái của chiến dịch đang hỏi. Agent ngoài Hỏi đáp chiến dịch hoặc không
 * rõ trạng thái: giữ câu của agent (`defaultQuestion`, `suggestedQuestions`), không có nhóm "Tôi muốn…".
 */
export function aiChatStatusQuestions(project: { code: string; defaultQuestion: string; suggestedQuestions: readonly string[] }, campaignStatus: string | null): AiChatStatusQuestions {
  const own = { prefill: project.defaultQuestion, suggestions: project.suggestedQuestions.slice(), wants: [] as Array<{ label: string; question: string }> }
  if (!includes(AI_CHAT_STATUS_QUESTION_PROJECTS, project.code) || !campaignStatus) return own
  const set = campaignStatus === 'đang chạy' ? STATUS_QUESTIONS.running : campaignStatus === 'hoàn thành' ? STATUS_QUESTIONS.done
    : ['chờ xử lý', 'tạm dừng', 'lỗi'].indexOf(campaignStatus) >= 0 ? STATUS_QUESTIONS.stopped : null
  if (!set) return own
  const prefill = set.prefill ?? project.defaultQuestion
  const suggestions = ([] as string[]).concat(set.suggestions, set === STATUS_QUESTIONS.stopped ? project.suggestedQuestions : [])
    .filter((item, index, all) => item !== prefill && all.indexOf(item) === index)
  return { prefill, suggestions, wants: AI_CHAT_WANT_QUESTIONS }
}

/** Mọi câu gợi ý theo trạng thái (bộ điều phối coi là câu gợi ý sẵn, không gọi model). */
export const AI_CHAT_STATUS_PRESET_QUESTIONS: readonly string[] = ([] as string[]).concat(
  [STATUS_QUESTIONS.running.prefill, STATUS_QUESTIONS.done.prefill], STATUS_QUESTIONS.stopped.suggestions, STATUS_QUESTIONS.running.suggestions,
  STATUS_QUESTIONS.done.suggestions, AI_CHAT_WANT_QUESTIONS.map(item => item.question))

/** Câu khách hỏi có phải câu điền sẵn "vì sao không chạy" không (so không dấu câu, không hoa thường). */
export function isAiChatWhyNotRunningQuestion(question: string | null | undefined): boolean {
  const normalize = (value: string) => value.toLocaleLowerCase('vi').replace(/[?.!…\s]+/g, ' ').trim()
  return !!question && normalize(question) === normalize(AI_CHAT_WHY_NOT_RUNNING_QUESTION)
}

/** Thời điểm dạng `HH:MM DD/MM/YYYY` (giờ Việt Nam) dùng chung với `tu_chay_lai_luc`. */
export const AI_CHAT_ANSWER_MOMENT = AI_CHAT_GUIDE_MOMENT
