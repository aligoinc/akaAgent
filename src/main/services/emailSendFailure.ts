/**
 * Phân loại lỗi gửi email của chiến dịch `email_send` (module thuần, không import Electron / DB).
 *
 * Mục đích: tách lỗi phía người gửi (mạng, hạn mức ngày của máy chủ thư, sai cấu hình) khỏi lỗi của từng người nhận.
 * Lỗi phía người gửi mà CHẮC CHẮN chưa có thư nào đi thì người nhận được trả về hàng đợi, không ghi "thất bại".
 * Không chắc thư đã đi hay chưa thì giữ cách cũ (ghi "thất bại", không gửi lại) để không gửi trùng.
 */

export type EmailSendFailureKind =
  /** Máy chủ thư báo hết hạn mức gửi trong ngày: chưa gửi, thử lại sau vài giờ. */
  | 'daily_limit'
  /** Mạng / máy chủ thư / DB lỗi thoáng qua trước khi thư đi: chưa gửi, thử lại sau vài phút. */
  | 'transient'
  /** Sai đăng nhập hoặc cấu hình tài khoản gửi: chưa gửi, phải có người sửa. */
  | 'sender_config'
  /** Máy chủ từ chối đúng người nhận này. */
  | 'recipient'
  /** Máy chủ từ chối lá thư (nội dung, dung lượng…): chưa gửi, không gửi lại. */
  | 'rejected'
  /** Kết nối đứt sau khi đã bắt đầu gửi: không rõ thư đã đi hay chưa. */
  | 'unknown_delivery'

export type EmailSenderConfigReason = 'auth' | 'certificate' | 'not_configured'

export interface EmailSendFailure {
  kind: EmailSendFailureKind
  /** Chỉ có khi kind = 'sender_config'. */
  configReason?: EmailSenderConfigReason
  /** Mã trả lời SMTP của máy chủ, nếu máy chủ có trả lời. */
  responseCode?: number
}

export interface EmailSendErrorShape {
  message?: unknown
  code?: unknown
  command?: unknown
  responseCode?: unknown
  response?: unknown
}

/** Lỗi do `EmailRuntimeService.sendEmail` ném, đã kèm phân loại. */
export class EmailSendError extends Error {
  readonly failure: EmailSendFailure
  readonly code?: string
  readonly responseCode?: number

  constructor(message: string, failure: EmailSendFailure, source?: EmailSendErrorShape) {
    super(message)
    this.name = 'EmailSendError'
    this.failure = failure
    if (typeof source?.code === 'string') this.code = source.code
    if (typeof source?.responseCode === 'number') this.responseCode = source.responseCode
  }
}

const DAILY_LIMIT_PATTERN = /\b5\.4\.5\b|daily (user )?sending (limit|quota)|sending limit exceeded|daily (sending )?quota exceeded|exceeded (the )?(daily|maximum).{0,40}(limit|quota)/i
const CERTIFICATE_PATTERN = /self[- ]signed certificate|unable to verify the first certificate|certificate has expired|unable to get (local )?issuer certificate|hostname\/ip does not match|altnames|DEPTH_ZERO_SELF_SIGNED_CERT|CERT_HAS_EXPIRED|ERR_TLS_CERT_ALTNAME_INVALID/i
const NOT_CONFIGURED_PATTERN = /chưa được cấu hình SMTP|Không tìm thấy tài khoản email/i

function text(value: unknown): string {
  return typeof value === 'string' ? value : value == null ? '' : String(value)
}

/**
 * @param err lỗi gốc (nodemailer hoặc lỗi của bước chuẩn bị)
 * @param envelopeStarted true khi lần gửi này đã qua bước đăng nhập và bắt đầu gửi lá thư (MAIL FROM trở đi).
 *   Từ thời điểm đó, kết nối đứt mà không có trả lời của máy chủ thì không biết thư đã đi hay chưa.
 */
export function classifyEmailSendFailure(err: unknown, envelopeStarted: boolean): EmailSendFailure {
  if (err instanceof EmailSendError) return err.failure
  const shape = (err && typeof err === 'object' ? err : {}) as EmailSendErrorShape
  const message = text(err instanceof Error ? err.message : shape.message ?? err)
  const code = text(shape.code)
  const command = text(shape.command)
  const response = text(shape.response)
  const responseCode = typeof shape.responseCode === 'number' && Number.isFinite(shape.responseCode)
    ? shape.responseCode
    : undefined
  const combined = `${message}\n${response}`

  // Máy chủ thư đã trả lời bằng mã SMTP: chắc chắn lá thư không được nhận.
  if (responseCode !== undefined && responseCode >= 400) {
    if (DAILY_LIMIT_PATTERN.test(combined)) return { kind: 'daily_limit', responseCode }
    if (code === 'EAUTH' || /^AUTH\b/.test(command) || [530, 534, 535].includes(responseCode)) {
      return { kind: 'sender_config', configReason: 'auth', responseCode }
    }
    if (responseCode < 500) return { kind: 'transient', responseCode }
    if (command === 'RCPT TO') return { kind: 'recipient', responseCode }
    return { kind: 'rejected', responseCode }
  }

  if (code === 'EAUTH') return { kind: 'sender_config', configReason: 'auth' }
  if (CERTIFICATE_PATTERN.test(combined)) return { kind: 'sender_config', configReason: 'certificate' }
  if (NOT_CONFIGURED_PATTERN.test(message)) return { kind: 'sender_config', configReason: 'not_configured' }

  // Thư viện tự từ chối lá thư (người nhận sai định dạng, tệp đính kèm đọc lỗi…): chưa gửi, gửi lại cũng vậy.
  if (code === 'EENVELOPE' || code === 'EMESSAGE' || code === 'ESTREAM') return { kind: 'rejected' }

  // Không có trả lời của máy chủ. Chỉ coi là "chưa gửi" khi lỗi xảy ra trước lúc bắt đầu gửi lá thư
  // (đọc cấu hình, tạo dòng theo dõi, kết nối, TLS, đăng nhập).
  return { kind: envelopeStarted ? 'unknown_delivery' : 'transient' }
}

/** Lỗi phía người gửi mà chắc chắn chưa có thư nào đi: người nhận được trả về hàng đợi. */
export function isEmailSenderSideFailure(failure: EmailSendFailure): boolean {
  return failure.kind === 'daily_limit' || failure.kind === 'transient' || failure.kind === 'sender_config'
}

/** Hết hạn mức ngày của máy chủ thư: thử lại sau 3 giờ (hạn mức của Gmail tính cuốn chiếu 24 giờ, không theo ngày lịch). */
export const EMAIL_DAILY_LIMIT_RETRY_MINUTES = 180
/** Lỗi kết nối thoáng qua: thử lại sau 5 phút. */
export const EMAIL_TRANSIENT_RETRY_MINUTES = 5
/** Lỗi kết nối liên tiếp tới lần thứ mấy thì tạm dừng chiến dịch. */
export const EMAIL_TRANSIENT_PAUSE_THRESHOLD = 4

export interface EmailSenderFailurePlan {
  /** Khoá thao tác "Gửi email" của tài khoản bao nhiêu phút; undefined = không khoá. */
  lockMinutes?: number
  /** true = tạm dừng chiến dịch, chờ khách sửa rồi bấm Tiếp tục. */
  pauseCampaign: boolean
  /** Lý do ngắn cho dòng tiến trình ("⚠️ Gửi email: Chưa gửi được email đến …: <lý do>"). */
  shortReason: string
  /** Ghi chú chiến dịch / người nhận; `until` là giờ Việt Nam dạng "HH:mm dd/MM" khi có khoá. */
  note(until?: string): string
}

/**
 * Cách xử lý một lỗi phía người gửi. Người nhận luôn được trả về hàng đợi; hàm này chỉ quyết định chờ bao lâu
 * hay phải dừng.
 * @param consecutiveTransient số lỗi kết nối liên tiếp của chiến dịch, đã tính lỗi này
 */
export function planEmailSenderFailure(failure: EmailSendFailure, consecutiveTransient: number): EmailSenderFailurePlan {
  if (failure.kind === 'daily_limit') {
    return {
      lockMinutes: EMAIL_DAILY_LIMIT_RETRY_MINUTES,
      pauseCampaign: false,
      shortReason: 'máy chủ thư báo tài khoản đã hết hạn mức gửi trong ngày',
      note: until => `Máy chủ thư báo tài khoản đã hết hạn mức gửi trong ngày. App sẽ tự gửi tiếp${until ? ` lúc ${until}` : ' sau'}.`
    }
  }
  if (failure.kind === 'sender_config') {
    const note = failure.configReason === 'certificate'
      ? 'Máy chủ thư dùng chứng chỉ bảo mật không hợp lệ nên app không kết nối. Vui lòng kiểm tra lại máy chủ và cổng trong cài đặt tài khoản email rồi bấm Tiếp tục.'
      : failure.configReason === 'not_configured'
        ? 'Tài khoản email chưa có cài đặt máy chủ gửi thư. Vui lòng cài đặt lại tài khoản email rồi bấm Tiếp tục.'
        : 'Máy chủ thư từ chối đăng nhập tài khoản email. Vui lòng kiểm tra lại mật khẩu (Gmail cần mật khẩu ứng dụng) rồi bấm Tiếp tục.'
    return {
      pauseCampaign: true,
      shortReason: failure.configReason === 'certificate'
        ? 'chứng chỉ bảo mật của máy chủ thư không hợp lệ'
        : failure.configReason === 'not_configured'
          ? 'tài khoản email chưa có cài đặt máy chủ gửi thư'
          : 'máy chủ thư từ chối đăng nhập',
      note: () => note
    }
  }
  if (consecutiveTransient >= EMAIL_TRANSIENT_PAUSE_THRESHOLD) {
    return {
      pauseCampaign: true,
      shortReason: 'chưa kết nối được tới máy chủ gửi thư',
      note: () => `Không kết nối được tới máy chủ gửi thư sau ${EMAIL_TRANSIENT_PAUSE_THRESHOLD} lần thử liên tiếp. Vui lòng kiểm tra mạng và cài đặt tài khoản email rồi bấm Tiếp tục.`
    }
  }
  return {
    lockMinutes: EMAIL_TRANSIENT_RETRY_MINUTES,
    pauseCampaign: false,
    shortReason: 'chưa kết nối được tới máy chủ gửi thư',
    note: until => `Chưa kết nối được tới máy chủ gửi thư. App sẽ tự thử lại${until ? ` lúc ${until}` : ' sau ít phút'}.`
  }
}
