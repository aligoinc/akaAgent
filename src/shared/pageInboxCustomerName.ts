// Khách inbox Page mà app chắc chắn không tìm được trong hộp thư Page.
//
// Chiến dịch "Nhắn tin khách inbox page" tìm khách bằng cách gõ TÊN vào ô tìm kiếm
// của hộp thư Page (block 2885 / 2679), không mở được đoạn chat theo mã khách.
// Hai kiểu tên dưới đây không bao giờ tìm ra ai (đo 04/12/2026, 30.860 lượt / 7 ngày:
// 677 lượt "Người dùng Facebook" / "Facebook User" và 3 lượt tên toàn chữ số, 0 lượt
// gửi được), nên bỏ ngay lúc chọn khách vào chiến dịch:
// - nhãn chung Facebook hiện cho tài khoản không còn hiện tên;
// - tên toàn chữ số: lúc quét hộp thư Facebook không trả tên nên app lưu mã khách
//   (PSID) làm tên (`contactLoader.ts`, `customer.name || customerPsid`).

const GENERIC_PAGE_INBOX_CUSTOMER_NAMES = new Set(['người dùng facebook', 'facebook user'])

export const normalizePageInboxCustomerName = (value: unknown): string =>
  String(value ?? '')
    .normalize('NFC')
    .replace(/[​-‍⁠﻿]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase()

export const isUnreachablePageInboxCustomerName = (value: unknown): boolean => {
  const name = normalizePageInboxCustomerName(value)
  if (!name) return false
  if (GENERIC_PAGE_INBOX_CUSTOMER_NAMES.has(name)) return true
  return /^[0-9]+$/.test(name)
}

export const splitReachablePageInboxCustomers = <T extends { name?: unknown }>(contacts: T[]): { kept: T[]; skipped: T[] } => {
  const kept: T[] = []
  const skipped: T[] = []
  for (const contact of contacts) {
    if (isUnreachablePageInboxCustomerName(contact.name)) skipped.push(contact)
    else kept.push(contact)
  }
  return { kept, skipped }
}

// Câu cho khách anh duyệt 04/12/2026.
export const pageInboxUnreachableSkippedNote = (count: number): string =>
  count > 0
    ? ` Bỏ ${count.toLocaleString('vi-VN')} khách có tài khoản Facebook không còn tồn tại hoặc bị lỗi.`
    : ''

export const PAGE_INBOX_ALL_UNREACHABLE_MESSAGE =
  'Các khách đã chọn có tài khoản Facebook không còn tồn tại hoặc bị lỗi nên không thêm vào chiến dịch.'

// Ô chọn của chiến dịch "Nhắn tin khách inbox page" (`extraSettings.pageInboxSendSameName`; anh duyệt câu 15/12/2026).
// Không tích: ô tìm kiếm của hộp thư Page ra từ 2 người trùng nguyên tên với khách mà app không xác định được ai là khách thì không gửi
// (mã trùng tên FB61, từ V799). Tích: bấm người đầu như trước. Bản app chưa có ô này chạy như trước.
export const PAGE_INBOX_SEND_SAME_NAME_LABEL = 'Vẫn gửi khi Page có nhiều người trùng tên với khách'
export const PAGE_INBOX_SEND_SAME_NAME_HINT = 'Tin có thể đến nhầm người cùng tên.'
