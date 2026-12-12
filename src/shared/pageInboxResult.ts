/** Chỉ đổi câu hiển thị. Giữ mã, giá trị lọc, trạng thái giao tin và các mẫu riêng của chính sách. */
export const PAGE_INBOX_ACTION_CODE = 'fb_message_page_inbox_customer'
export const INBOX_WRONG_CONVERSATION = 'err_fb_page_inbox_wrong_conversation'
export const INBOX_UNVERIFIED_FILTER_LABEL = 'Không tìm thấy / chưa xác minh'

const SEARCH_MISS = 'Không tìm thấy tên khách trong hộp thư Page'
const UNVERIFIED = 'Chưa xác minh được người nhận trên Page'
const STILL_LOADING = 'Hội thoại chưa tải xong sau 15 giây'
const GENERIC_NAME = 'Tiêu đề hội thoại chưa hiện tên khách'
const NAME_MISMATCH = 'Tên hội thoại không khớp với tên khách'
const TIMEOUT = 'Không xác minh được người nhận sau 15 giây'
const EMPTY_HEADER = 'Chưa đọc được tên khách sau 15 giây'
const UNREADABLE = 'Chưa đọc được tên khách trong hội thoại'
const RELOADING = 'Hội thoại đang tải lại trước khi gửi'
const AMBIGUOUS = 'Hội thoại đang hiển thị nhiều tên'
const VERIFICATION_ERRORS = [STILL_LOADING, EMPTY_HEADER, TIMEOUT, UNREADABLE, RELOADING, AMBIGUOUS]

interface InboxResult {
  actionCode?: string | null
  errorCode?: string | null
  status?: string
  log?: string | null
  data?: Record<string, unknown>
  errorMessage?: string | null
}

/** Chế độ gộp chỉ đọc data.errorMessage. Dùng câu cố định, không đưa tên, nội dung chat hoặc lỗi kỹ thuật vào đó. */
export function pageInboxVerificationMessage(data: Record<string, unknown>): string | undefined {
  const check = data.headerCheck as { state?: string; loading?: boolean; elapsedMs?: number; reads?: number } | undefined
  if (data.reason === 'wrong_conversation') {
    if (check?.loading && Number(check.elapsedMs) >= 15000) return STILL_LOADING
    if (check?.state === 'generic' || data.openedName === 'Messenger User') return GENERIC_NAME
    if (check?.state === 'different' && !check.loading) return NAME_MISMATCH
    return UNVERIFIED
  }
  switch (data.error) {
    case 'Không đọc được tên khách trong inbox page để xác minh người nhận': return UNREADABLE
    case STILL_LOADING: return STILL_LOADING
    case RELOADING: return RELOADING
    case AMBIGUOUS: return AMBIGUOUS
    case TIMEOUT: return check?.state === 'empty' && Number(check.reads) > 0 ? EMPTY_HEADER : TIMEOUT
    default: return undefined
  }
}

export function pageInboxFailure(row: InboxResult): { label: string; log: string } | null {
  if (row.actionCode !== PAGE_INBOX_ACTION_CODE) return null
  if (row.status && row.status !== 'không tồn tại' && row.status !== 'lỗi') return null
  const { data, errorCode } = row
  const log = row.log?.trim() || ''
  const show = (label: string, code: string, message: string, defaults: string[]) => {
    const suffix = ` (${code})`
    const title = log.endsWith(suffix) ? log.slice(0, -suffix.length) : log
    return { label, log: !title || defaults.includes(title) ? message + suffix : log }
  }
  if (errorCode === 'err_fb_page_inbox_customer_not_found' || (!errorCode && data?.reason === 'not_found')) {
    return show('Không tìm thấy', 'FB23', SEARCH_MISS, ['Không tồn tại', SEARCH_MISS])
  }
  const message = (data && pageInboxVerificationMessage(data)) || row.errorMessage
  if (errorCode === INBOX_WRONG_CONVERSATION || (!errorCode && data?.reason === 'wrong_conversation')) {
    const text = message && [STILL_LOADING, GENERIC_NAME, NAME_MISMATCH].includes(message) ? message : UNVERIFIED
    return show('Chưa xác minh', 'FB24', text, ['Không tìm đúng cuộc trò chuyện với khách này trên Page', UNVERIFIED])
  }
  // SYS99 còn dùng cho nhiều lỗi khác. Không suy diễn nguyên nhân từ mã chung.
  if ((!errorCode || errorCode === 'err_undefined') && message && VERIFICATION_ERRORS.includes(message)) {
    return show('Lỗi xác minh', 'SYS99', message, ['Có lỗi xảy ra'])
  }
  return null
}
