import type {
  KeywordBotLogInput, KeywordBotLogStep, KeywordBotMedia, KeywordBotReportInput, KeywordBotReserveResult, KeywordBotRunnerConfig,
  KeywordBotRunnerTarget, KeywordBotStates
} from '../../../shared/keywordBot'
import type { MessengerEvent, MessengerRawItem } from './keywordBotGather'

export type MessengerIdentity = 'ok' | 'not_logged_in' | 'page' | 'session_not_ready'

/** Trang nghe đang đứng ở đâu (kênh tự xác định; Messenger thì bộ chạy đọc từ địa chỉ). */
export type ListenerLocation = 'ok' | 'checkpoint' | 'not_logged_in' | 'elsewhere'

export interface MessengerDrain {
  href: string
  ready: string
  installed: boolean
  packets: number
  /** Gói kênh Messenger, bộ chạy tự đọc. */
  items: MessengerRawItem[]
  /** Kênh khác (TikTok): cửa sổ nghe đã đổi gói thành sự kiện. */
  events?: Array<{ event: MessengerEvent; realtime: boolean }>
  location?: ListenerLocation
}

export interface MessengerProbe {
  threads: number
  unread: Array<{ path: string; hash: string }>
}

export interface MessengerSendInput {
  uid: string
  questionText: string
  replyWhenStaffAnswered: boolean
  /** Chữ bot vừa gửi trong đoạn chat này, để không coi là nhân viên đã trả lời. */
  botTexts: string[]
  botImages: number
  files: string[]
  render(displayName: string | null): string
}

export interface MessengerSendOutput {
  outcome: 'sent' | 'partial' | 'failed' | 'unknown' | 'staff_answered'
  reason: string | null
  customerName: string | null
  steps: KeywordBotLogStep[]
  route?: Record<string, unknown>
  errorMessage?: string | null
}

/** Trang tin nhắn của một tài khoản (Messenger, TikTok): một cửa sổ nghe (không điều hướng) và một cửa sổ gửi mở khi cần. */
export interface MessengerSession {
  identity(): Promise<MessengerIdentity>
  /** Lỗi thì ném; cửa sổ còn để nơi gọi chụp rồi `closeListener`. */
  openListener(): Promise<void>
  isListenerOpen(): boolean
  drain(): Promise<MessengerDrain>
  probe(): Promise<MessengerProbe | null>
  closeListener(): void
  /** Chụp trang nghe lúc lỗi, gọi trước khi đóng trang. Không ném lỗi. */
  captureListener(code: string, message: string | null): Promise<void>
  send(input: MessengerSendInput, signal: AbortSignal): Promise<MessengerSendOutput>
  /** Đóng cửa sổ gửi đã rảnh quá `idleMs`. */
  closeIdleSender(idleMs: number): void
  destroy(): void
}

export interface LoadedKeywordBotMedia {
  files: string[]
  /** Ảnh đã tải được, cùng thứ tự với `files`. */
  items: KeywordBotMedia[]
  failed: KeywordBotMedia[]
  cleanup(): void
}

export interface KeywordBotRuntimeDeps {
  /** Còn phiên đăng nhập và còn quyền Facebook. */
  active(): boolean
  /** Máy vừa thức tạm thì chưa làm việc mới. */
  canStartWork(): boolean
  /** Đồng hồ đơn điệu (ms). */
  mono(): number
  sleep(ms: number): Promise<void>
  loadConfig(): Promise<KeywordBotRunnerConfig>
  reserve(payload: Record<string, unknown>): Promise<KeywordBotReserveResult>
  report(payload: KeywordBotReportInput): Promise<{ status: string; applied: boolean; pausedUntil?: string | null }>
  log(items: KeywordBotLogInput[]): Promise<unknown>
  isRpcMissing(error: unknown): boolean
  createSession(target: KeywordBotRunnerTarget): MessengerSession
  loadMedia(media: KeywordBotMedia[]): Promise<LoadedKeywordBotMedia>
  newRequestKey(): string
  onStates(states: KeywordBotStates): void
  random?: () => number
  warn?(kind: string, detail?: Record<string, unknown>): void
}
