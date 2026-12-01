/**
 * Phân loại câu trả lời đầu tiên của khách sau tin chiến dịch (Trợ lý aka "việc bán hàng hôm nay", V700).
 * Chạy trên máy (Desktop / App Server; Fly sau) lúc nhận tin: chỉ lưu MÃ loại, không lưu nội dung tin.
 * Cùng luật với private.aka_agent_reply_kind trong DB (đọc tin của tổ chức có Chat); sửa ở đây thì sửa cả migration và
 * chạy scripts/assistant-sales-today/reply-kind-parity.cjs.
 */
export type ZaloReplyKind = 'interest' | 'short' | 'refusal' | 'auto' | 'media' | 'other' | 'system'

export const REPLY_KIND_SYSTEM_TYPES = ['chat.ecard', 'chat.delete', 'chat.undo'] as const
export const REPLY_KIND_MEDIA_TYPES = ['chat.photo', 'chat.sticker', 'chat.video.msg', 'chat.voice', 'share.file', 'chat.gif', 'chat.doodle'] as const
/** Biểu thức chung cho JS và PostgreSQL (ARE): chỉ dùng cú pháp cả hai cùng hiểu, không dùng \b. */
export const REPLY_KIND_PATTERNS = {
  auto: '(cảm ơn|cám ơn|cam on)[^.!?]{0,30}(đã|da) (liên hệ|nhắn tin|quan tâm|lien he|nhan tin|quan tam)|tin nhắn tự động|tin nhan tu dong|trả lời tự động|tra loi tu dong|hiện (không|ko) (thể )?(trả lời|online)|sẽ (phản hồi|liên hệ lại|trả lời) (bạn|anh|chị|quý khách|sớm|ngay)|se (phan hoi|lien he lai|tra loi) (ban|anh|chi|som|ngay)|auto ?reply',
  refusal: '(không|khong|ko|hông|hong|(^|[ ,.!?])k) (cần|can|có nhu cầu|co nhu cau|quan tâm|quan tam|mua|vay|thích|thich)|(đừng|dung) (nhắn|gửi|nhan|gui)|làm phiền|lam phien|spam|(xóa|xoá|xoa) (kết bạn|ket ban|số|so)|nhầm số|nham so|sai số|không đăng ký|khong dang ky',
  interest: 'giá|gia bao|bao nhiêu|bao nhieu|tư vấn|tu van|thông tin|thong tin|chi tiết|chi tiet|(còn|con) (không|khong|ko|hàng|hang|phòng|phong|căn|can)|địa chỉ|dia chi|ở đâu|o dau|xem (nhà|nha|hàng|hang|mẫu|mau|thử|thu)|mua|(đặt|dat) (hàng|hang|cọc|coc|lịch|lich)|quan tâm|quan tam|lãi suất|lai suat|vay|hồ sơ|ho so|(^|[ ,.!?])(ib|inbox|sđt|sdt)($|[ ,.!?])|số điện thoại|liên hệ|lien he|báo giá|bao gia|gọi (lại|cho|em|anh|chị)|goi (lai|cho)|ship|[?]'
} as const

const compiled = {
  auto: new RegExp(REPLY_KIND_PATTERNS.auto),
  refusal: new RegExp(REPLY_KIND_PATTERNS.refusal),
  interest: new RegExp(REPLY_KIND_PATTERNS.interest)
}

export function zaloReplyKind(msgType: unknown, text: unknown): ZaloReplyKind {
  const type = typeof msgType === 'string' ? msgType.trim().toLowerCase() : ''
  const body = typeof text === 'string' ? text.toLowerCase() : ''
  if ((REPLY_KIND_SYSTEM_TYPES as readonly string[]).includes(type)) return 'system'
  if ((REPLY_KIND_MEDIA_TYPES as readonly string[]).includes(type) && body.trim() === '') return 'media'
  if (compiled.auto.test(body)) return 'auto'
  if (compiled.refusal.test(body)) return 'refusal'
  if (compiled.interest.test(body)) return 'interest'
  if (body.trim().length <= 12) return 'short'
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
