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
  /** Máy chủ thư báo gửi quá nhanh / quá nhiều trong giờ (SendGrid "throttled"): chưa gửi, thử lại sau 1 giờ. */
  | 'rate_limit'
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

/**
 * auth: sai đăng nhập; certificate: chứng chỉ TLS không hợp lệ; not_configured: chưa cài SMTP;
 * server_refused: máy chủ thư từ chối kết nối của app (chặn IP, không nhận EHLO / STARTTLS);
 * sender_refused: máy chủ không cho gửi bằng địa chỉ người gửi này (MAIL FROM bị từ chối).
 */
export type EmailSenderConfigReason = 'auth' | 'certificate' | 'not_configured' | 'server_refused' | 'sender_refused'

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

const DAILY_LIMIT_PATTERN = /\b5\.4\.5\b|daily (user )?sending (limit|quota)|sending limit exceeded|daily (sending )?quota exceeded|exceeded (the )?(daily|maximum).{0,40}(limit|quota)|SubmissionQuotaExceeded|unusual sending activity|maximum credits exceeded/i
/** Máy chủ gửi thư (SendGrid, Mailgun…) giới hạn số thư theo giờ. */
const RATE_LIMIT_PATTERN = /too many recipients received this hour|\(throttled\)|hourly (sending )?(limit|quota)/i
/** SendGrid khoá vài phút sau nhiều lệnh lỗi liên tiếp: lỗi của tài khoản gửi, không phải của người nhận. */
const TEMPORARY_BLOCK_PATTERN = /temporarily blocked from sending/i
/** Địa chỉ người gửi chưa được máy chủ gửi thư cho phép (SendGrid: chưa xác minh người gửi / tên miền). */
const SENDER_IDENTITY_PATTERN = /verified sender identity|not authorized to send from (that|this) (email )?address/i
/** Gửi mà chưa đăng nhập (SendGrid: Username / Password trống hoặc sai kiểu). */
const UNAUTHENTICATED_PATTERN = /unauthenticated senders? not allowed/i
/** Bước trước khi bắt đầu lá thư (kết nối, chào, EHLO / HELO, STARTTLS). */
const CONNECTION_COMMANDS = new Set(['CONN', 'EHLO', 'HELO', 'LHLO', 'STARTTLS'])
const CERTIFICATE_PATTERN = /self[- ]signed certificate|unable to verify the first certificate|certificate has expired|unable to get (local )?issuer certificate|hostname\/ip does not match|altnames|DEPTH_ZERO_SELF_SIGNED_CERT|CERT_HAS_EXPIRED|ERR_TLS_CERT_ALTNAME_INVALID/i
const NOT_CONFIGURED_PATTERN = /chưa được cấu hình SMTP|Không tìm thấy tài khoản email/i

function text(value: unknown): string {
  return typeof value === 'string' ? value : value == null ? '' : String(value)
}

/**
 * @param err lỗi gốc (nodemailer hoặc lỗi của bước chuẩn bị)
 * @param envelopeStarted true khi app đã gửi lệnh DATA của lá thư. Từ thời điểm đó, kết nối đứt mà máy chủ không trả
 *   lời bằng mã SMTP thì không biết thư đã đi hay chưa. Không rõ thì truyền true (an toàn: không gửi lại).
 */
export function classifyEmailSendFailure(err: unknown, envelopeStarted: boolean): EmailSendFailure {
  if (err instanceof EmailSendError) return err.failure
  const shape = (err && typeof err === 'object' ? err : {}) as EmailSendErrorShape
  const message = text(err instanceof Error ? err.message : shape.message ?? err)
  const code = text(shape.code)
  const command = text(shape.command)
  const response = text(shape.response)
  // Chỉ tin mã trả lời SMTP thật (số nguyên 100–599); giá trị khác coi như máy chủ chưa trả lời.
  const responseCode = typeof shape.responseCode === 'number' && Number.isInteger(shape.responseCode)
    && shape.responseCode >= 100 && shape.responseCode <= 599
    ? shape.responseCode
    : undefined
  const combined = `${message}\n${response}`

  // Máy chủ thư đã trả lời bằng mã SMTP: chắc chắn lá thư không được nhận.
  if (responseCode !== undefined && responseCode >= 400) {
    if (DAILY_LIMIT_PATTERN.test(combined)) return { kind: 'daily_limit', responseCode }
    // Câu của máy chủ gửi thư nói rõ lỗi thuộc tài khoản gửi, ở bước nào và mã gì cũng vậy (SendGrid trả 403 / 550
    // cho người gửi chưa xác minh, 550 cho khoá tạm): xét trước để không ghi "thất bại" cho người nhận.
    if (SENDER_IDENTITY_PATTERN.test(combined)) return { kind: 'sender_config', configReason: 'sender_refused', responseCode }
    if (UNAUTHENTICATED_PATTERN.test(combined)) return { kind: 'sender_config', configReason: 'auth', responseCode }
    if (RATE_LIMIT_PATTERN.test(combined)) return { kind: 'rate_limit', responseCode }
    if (TEMPORARY_BLOCK_PATTERN.test(combined)) return { kind: 'transient', responseCode }
    // 4xx là lỗi tạm thời ở mọi bước, kể cả đăng nhập ("454 4.7.0 Too many login attempts, please try again later").
    if (responseCode < 500) return { kind: 'transient', responseCode }
    if (code === 'EAUTH' || /^AUTH\b/.test(command) || [530, 534, 535].includes(responseCode)) {
      return { kind: 'sender_config', configReason: 'auth', responseCode }
    }
    if (command === 'RCPT TO') return { kind: 'recipient', responseCode }
    if (CONNECTION_COMMANDS.has(command)) return { kind: 'sender_config', configReason: 'server_refused', responseCode }
    if (command === 'MAIL FROM') return { kind: 'sender_config', configReason: 'sender_refused', responseCode }
    return { kind: 'rejected', responseCode }
  }

  // Đã gửi lệnh DATA mà máy chủ không trả lời bằng mã: không biết thư đã đi hay chưa, bất kể câu lỗi nói gì.
  if (envelopeStarted) {
    if (code === 'ESTREAM') return { kind: 'rejected' }
    return { kind: 'unknown_delivery' }
  }

  if (code === 'EAUTH') return { kind: 'sender_config', configReason: 'auth' }
  if (CERTIFICATE_PATTERN.test(combined)) return { kind: 'sender_config', configReason: 'certificate' }
  if (NOT_CONFIGURED_PATTERN.test(message)) return { kind: 'sender_config', configReason: 'not_configured' }

  // Thư viện tự từ chối lá thư trước khi gửi (không có người nhận, địa chỉ sai định dạng, thư rỗng, quá dung lượng):
  // chưa gửi, gửi lại cũng vậy.
  if (code === 'EENVELOPE' && command === 'API') return { kind: 'rejected' }
  if (code === 'EMESSAGE' && (command === 'API' || command === 'MAIL FROM')) return { kind: 'rejected' }
  // Tệp đính kèm đọc lỗi giữa chừng: lá thư không có dấu kết thúc nên máy chủ không nhận; gửi lại cũng hỏng.
  if (code === 'ESTREAM') return { kind: 'rejected' }

  // Không có trả lời của máy chủ, lỗi xảy ra trước lúc gửi lệnh DATA (đọc cấu hình, tạo dòng theo dõi, kết nối, TLS,
  // đăng nhập, MAIL FROM, RCPT TO): chưa gửi.
  return { kind: 'transient' }
}

/** Lỗi phía người gửi mà chắc chắn chưa có thư nào đi: người nhận được trả về hàng đợi. */
export function isEmailSenderSideFailure(failure: EmailSendFailure): boolean {
  return failure.kind === 'daily_limit' || failure.kind === 'rate_limit' || failure.kind === 'transient'
    || failure.kind === 'sender_config'
}

/** Hết hạn mức ngày của máy chủ thư: thử lại sau 3 giờ (hạn mức của Gmail tính cuốn chiếu 24 giờ, không theo ngày lịch). */
export const EMAIL_DAILY_LIMIT_RETRY_MINUTES = 180
/** Máy chủ gửi thư giới hạn số thư trong giờ: thử lại sau 60 phút. */
export const EMAIL_RATE_LIMIT_RETRY_MINUTES = 60
/** Lỗi kết nối thoáng qua: thử lại sau 5 phút. */
export const EMAIL_TRANSIENT_RETRY_MINUTES = 5
/** Lỗi kết nối liên tiếp tới lần thứ mấy thì tạm dừng chiến dịch. */
export const EMAIL_TRANSIENT_PAUSE_THRESHOLD = 4

const SENDER_CONFIG_TEXTS: Record<EmailSenderConfigReason, { shortReason: string; note: string }> = {
  auth: {
    shortReason: 'máy chủ thư từ chối đăng nhập',
    note: 'Máy chủ thư từ chối đăng nhập tài khoản email. Vui lòng kiểm tra lại Username và Password (Gmail cần mật khẩu ứng dụng; SendGrid dùng Username là apikey, Password là API key) rồi bấm Tiếp tục.'
  },
  certificate: {
    shortReason: 'chứng chỉ bảo mật của máy chủ thư không hợp lệ',
    note: 'Máy chủ thư dùng chứng chỉ bảo mật không hợp lệ nên app không kết nối. Vui lòng kiểm tra lại máy chủ và cổng trong cài đặt tài khoản email rồi bấm Tiếp tục.'
  },
  not_configured: {
    shortReason: 'tài khoản email chưa có cài đặt máy chủ gửi thư',
    note: 'Tài khoản email chưa có cài đặt máy chủ gửi thư. Vui lòng cài đặt lại tài khoản email rồi bấm Tiếp tục.'
  },
  server_refused: {
    shortReason: 'máy chủ thư từ chối kết nối của app',
    note: 'Máy chủ thư từ chối kết nối của app. Vui lòng kiểm tra lại máy chủ, cổng và mạng trong cài đặt tài khoản email rồi bấm Tiếp tục.'
  },
  sender_refused: {
    shortReason: 'máy chủ thư không cho gửi bằng địa chỉ người gửi này',
    note: 'Máy chủ thư không cho gửi bằng địa chỉ người gửi của tài khoản email. Vui lòng kiểm tra lại email người gửi trong cài đặt tài khoản email (SendGrid: email gửi phải được xác minh trong mục Sender Authentication) rồi bấm Tiếp tục.'
  }
}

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
  if (failure.kind === 'rate_limit') {
    return {
      lockMinutes: EMAIL_RATE_LIMIT_RETRY_MINUTES,
      pauseCampaign: false,
      shortReason: 'máy chủ thư báo tài khoản đã gửi quá số thư cho phép trong giờ',
      note: until => `Máy chủ thư báo tài khoản đã gửi quá số thư cho phép trong giờ. App sẽ tự gửi tiếp${until ? ` lúc ${until}` : ' sau'}.`
    }
  }
  if (failure.kind === 'sender_config') {
    const texts = SENDER_CONFIG_TEXTS[failure.configReason ?? 'auth'] ?? SENDER_CONFIG_TEXTS.auth
    return { pauseCampaign: true, shortReason: texts.shortReason, note: () => texts.note }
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
