/**
 * Phân loại câu trả lời đầu tiên của khách sau tin chiến dịch (Trợ lý aka "việc bán hàng hôm nay", V700; luật bản 2 V706).
 * Chạy trên máy (Desktop / App Server; Fly sau) lúc nhận tin: chỉ lưu MÃ loại, không lưu nội dung tin.
 * Cùng luật với private.aka_agent_reply_kind trong DB (đọc tin của tổ chức có Chat); sửa ở đây thì chạy lại
 * node scripts/build-v706-sql.cjs (sinh hàm DB từ chính các biểu thức dưới) và scripts/assistant-sales-today/reply-kind-parity.cjs.
 *
 * Bản 2 (02/12/2026, đo trên câu trả lời thật trong Chat 14–20 ngày): bản 1 coi mọi câu có "tư vấn", "liên hệ", "quan tâm", "mua",
 * "vay" hay dấu "?" là hỏi giá, nên chỉ khoảng 27% câu "hỏi giá" là khách hỏi thật (tin chào tự động của shop bên kia, bài đăng
 * dài, câu từ chối có chữ "mua"). Bản 2 khoảng 90% trên mẫu khác mẫu viết luật: bắt thêm tin chào tự động, từ chối kiểu
 * "không có tiền / mua rồi", câu dài quá 150 ký tự là "other", chỉ tính "hỏi giá" khi có ý hỏi rõ.
 */
export type ZaloReplyKind = 'interest' | 'short' | 'refusal' | 'auto' | 'media' | 'other' | 'system'

export const REPLY_KIND_SYSTEM_TYPES = ['chat.ecard', 'chat.delete', 'chat.undo'] as const
export const REPLY_KIND_MEDIA_TYPES = ['chat.photo', 'chat.sticker', 'chat.video.msg', 'chat.voice', 'share.file', 'chat.gif', 'chat.doodle'] as const
/** Câu dài hơn chừng này ký tự (sau khi bỏ khoảng trắng hai đầu) là bài đăng / chào hàng, không xét là hỏi giá. */
export const REPLY_KIND_LONG = 150
export const REPLY_KIND_SHORT = 12
/** Biểu thức chung cho JS và PostgreSQL (ARE): chỉ dùng cú pháp cả hai cùng hiểu, không dùng \b, không dùng "." (khác nhau ở xuống dòng). */
export const REPLY_KIND_PATTERNS = {
  system: '^(bạn vừa kết bạn với|bạn và .{1,60} (đã|vừa) trở thành bạn)|đã (bỏ )?ghim tin nhắn|đã đồng ý kết bạn|đã thu hồi (một )?tin nhắn',
  auto: '(cảm ơn|cám ơn|cam on)[^.!?]{0,30}(đã|da) (liên hệ|nhắn tin|quan tâm|ghé|lien he|nhan tin|quan tam)|tin nhắn tự động|tin nhan tu dong|trả lời tự động|tra loi tu dong|hiện (không|ko) (thể )?(trả lời|online)|sẽ (phản hồi|liên hệ lại|trả lời) (bạn|anh|chị|quý khách|sớm|ngay)|se (phan hoi|lien he lai|tra loi) (ban|anh|chi|som|ngay)|auto ?reply|(bạn|anh|chị|quý khách|anh/chị|a/c) (đang )?(cần|muốn) (tư vấn|hỗ trợ|tìm hiểu)|bạn đang tìm hiểu|(tôi|mình|em|chúng tôi|shop) có thể giúp gì|giúp gì (cho|được) (bạn|anh|chị|quý khách)|đang quan tâm (tới|đến|về) (sản phẩm|dịch vụ|chương trình|dự án)|quan tâm (tới|đến) (sản phẩm|dịch vụ|chương trình|dự án) (nào|gì)|xin chào quý khách|kính chào quý|kính chào (các )?bạn|vui lòng để lại|để lại (sđt|sdt|số điện thoại|thông tin)|(shop|cửa hàng|công ty)[^.!?]{0,40}xin chào|cần (mình|em|tôi|chúng tôi) hỗ trợ|rất vui được (hỗ trợ|tư vấn|phục vụ)|hỗ trợ gì (ạ|cho)|(chào|cảm ơn) (bạn|anh|chị|quý khách) đã liên hệ|bạn đã liên hệ với|đang quan tâm (chương trình|sản phẩm|dịch vụ)',
  refusal: '(không|khong|ko|hông|hong|(^|[ ,.!?])k) (cần|can|có nhu cầu|co nhu cau|quan tâm|quan tam|mua|vay|thích|thich)|(đừng|dung) (nhắn|gửi|nhan|gui)|làm phiền|lam phien|spam|(xóa|xoá|xoa) (kết bạn|ket ban|số|so)|nhầm số|nham so|sai số|không đăng ký|khong dang ky|(không|ko|khong|đâu|chả|chẳng|làm gì|lấy đâu) (có )?tiền|tiền (đâu|không có|ko có)|tien (ko|khong) co|(đã|vừa) mua|mua (rồi|xong)|mua (ở|bên|chỗ) [^.!?]{0,20} rồi|mua (nhà|đất|xe|căn)[^.!?]{0,20} rồi|bán (lâu )?rồi|(giàu|có tiền) rồi|vay làm gì|giới thiệu hoài|lộn (số|địa chỉ|người)|nhầm (người|địa chỉ)',
  interest: 'giá([^a-zà-ỹ]|$)|bao nhiêu|bao nhieu|bnhiu|lãi suất|lai suat|địa chỉ|dia chi|ở đâu|o dau|giấy tờ|giay to|thủ tục|thu tuc|hồ sơ|ho so|ưu đãi|khuyến mãi|khuyen mai|chiết khấu|còn (không|khong|ko|hàng|hang|phòng|phong|căn|can|chỗ|xe)|xem (nhà|nha|hàng|hang|mẫu|mau|thử|thu|căn|đất)|(đặt|dat) (hàng|hang|cọc|coc|lịch|lich|mua)|gửi mẫu|(cho|gửi) (mình|em|tôi|anh|chị|mk|e) (xin )?(thông tin|thong tin|sđt|sdt|số|giá|địa chỉ|mẫu|chi tiết|báo giá)|gửi (thông tin|thong tin|bảng giá|chi tiết)|xin (thông tin|thong tin|giá|gia|chi tiết|sđt|sdt|địa chỉ)|tư vấn (giúp|giùm|dùm|cho|thêm|thử|với|nha|nhé|đi)|tu van (giup|cho|them)|(cho|được|đc|có) vay|vay (được|đc|bao|tối đa|bn|ít|nhiều|như thế nào|thế nào)|(hàng|sản phẩm|loại|mẫu) (gì|nào)|nhập (nước|từ|hàng|ở) |(^|[ ,.!?])(ib|inbox|sđt|sdt)($|[ ,.!?])|ship|(mình|tôi|em|anh|chị|cũng|đang|rất) quan tâm|quan tâm (ạ|nhé|nha|em|anh|chị)|mua (thế nào|như thế nào|ở đâu|được không|đc không|ko|không)|muốn (mua|thuê|vay|đặt|xem|tìm hiểu)|cần (mua|thuê|vay|tìm)|gọi (lại|cho) (mình|em|anh|chị|tôi)|goi lai|(có|còn) (không|ko|hông)|(^|[ ,.!?])(có|còn) [^.!?]{1,30} (không|ko|k|hông)( |$|[?.!])|(có|còn) k( |$|[?.!])|bên (em|e|mình|bạn|anh|chị|shop) (có|còn|nhận|làm|bán)|mua gì|vay [0-9]|vay (sao|ntn)|nhiêu|nhiu|bnh|(khu|chỗ|dự án|căn) nào|khi nào (giao|ra|nhận|có|bán|mở)|nhờ tư vấn|(mình|tôi|em|anh|chị|cô|chú) (cần|muốn) tư vấn|mua góp|trả góp|pháp lý|sổ hồng|sổ đỏ|tiến độ|diện tích|bao gia|bảng giá|bang gia|cho (em|mình|tôi|chị|anh|cô|chú) hỏi|lương (thưởng|bao|thế nào|ntn)'
} as const

const compiled = {
  system: new RegExp(REPLY_KIND_PATTERNS.system),
  auto: new RegExp(REPLY_KIND_PATTERNS.auto),
  refusal: new RegExp(REPLY_KIND_PATTERNS.refusal),
  interest: new RegExp(REPLY_KIND_PATTERNS.interest)
}

/** Bỏ khoảng trắng hai đầu như btrim(x, E' \t\n\r') của hàm DB (String.trim bỏ cả ký tự khác nên không dùng). */
export function replyKindTrim(text: string): string {
  return text.replace(/^[ \t\n\r]+|[ \t\n\r]+$/g, '')
}
/** Độ dài theo ký tự Unicode như char_length của PostgreSQL (emoji tính 1). */
const charLength = (text: string) => Array.from(text).length

export function zaloReplyKind(msgType: unknown, text: unknown): ZaloReplyKind {
  const type = typeof msgType === 'string' ? msgType.trim().toLowerCase() : ''
  const body = typeof text === 'string' ? text.toLowerCase() : ''
  const trimmed = replyKindTrim(body)
  if ((REPLY_KIND_SYSTEM_TYPES as readonly string[]).includes(type)) return 'system'
  if ((REPLY_KIND_MEDIA_TYPES as readonly string[]).includes(type) && trimmed === '') return 'media'
  if (compiled.system.test(trimmed)) return 'system'
  if (compiled.auto.test(body)) return 'auto'
  if (compiled.refusal.test(body)) return 'refusal'
  if (charLength(trimmed) > REPLY_KIND_LONG) return 'other'
  if (compiled.interest.test(body)) return 'interest'
  if (charLength(trimmed) <= REPLY_KIND_SHORT) return 'short'
  return 'other'
}

/** Chữ của một tin zca-js (tin chữ là chuỗi; tin có tiêu đề / mô tả lấy tiêu đề). Không bao giờ ghi ra DB. */
export function zaloMessageText(content: unknown): string {
  if (typeof content === 'string') return content
  if (content && typeof content === 'object') {
    const row = content as Record<string, unknown>
    for (const key of ['title', 'description', 'msg']) if (typeof row[key] === 'string') return row[key] as string
  }
  return ''
}
