/**
 * Một lượt chạy của một tài khoản trên một chiến dịch, dùng chung cho Desktop và Fly:
 * gửi bù nhật ký → nhận data → kiểm cấu hình (lần đầu) → các bước → báo kết quả → làm theo chỉ thị → nghỉ.
 *
 * Bất biến:
 * - Bước gửi chỉ gọi nền tảng sau khi DB xác nhận dấu "sắp gửi" (deliver). Không ghi được dấu thì không gửi.
 * - Mỗi data kết thúc bằng ít nhất một kết quả; không có kết quả nào thì báo no_outcome (không "thành công giả").
 * - DB/mạng lỗi tạm thời: chờ và thử lại, kết quả nằm trong nhật ký; không đổi trạng thái chiến dịch.
 * - Mất quyền giữ chỗ (lease): dừng ngay, không nhả lease của người khác.
 * - Mọi lời gọi ra ngoài có hạn giờ; ngoại lệ của bước được bọc thành kết quả.
 */
import type {
  BatchClaimResponse, BatchReportSuccess, ClaimContext, ClaimResponse, EngineClock, EngineDataPort, EngineEvents, GateDecision, GateSetting,
  HeartbeatResponse, LocalJournal, OutcomeDecision, ProgressLevel, RawOutcome, ReportOutcome, ReportResponse, ReportSuccess, RuntimeTarget,
  StepResume, TargetRow, TraceEvent
} from './contracts.js'
import { CancelledError, errorMessage, stepFailure, STEP_RESUME_LATE_MS, withDeadline } from './boundary.js'
import { callUntilAvailable, DEFAULT_RETRY, OutcomeReporter, type OutageHandler, type RetryPolicy } from './reporter.js'
import { paceDelayMs, type PaceSettings } from './pacing.js'
import {
  accountStopProgress, campaignNoteProgress, cooldownPauseProgress, campaignPausedProgress, campaignWaitProgress, configIssueProgress, dailyBoundaryProgress,
  finishProgress, formatVietnamDateTime, gateSkipProgress, NO_HISTORY_ERROR_CODE, outageProgress, outcomeProgress, paceProgress, policyPausedProgress,
  recoveredProgress, shuffleProgress, targetDoneProgress, targetSkippedProgress, targetStartProgress, unitStartProgress
} from './progress.js'
import type { ConfigIssue } from './validation.js'
import { SEND_EXCLUSION_RUNNER_VERSION } from './zalo/sendExclusionRules.js'

/** Hạn giờ cho host viết lại câu dừng chiến dịch (Facebook: một lần gọi AI đọc ảnh, như bộ cũ không có hạn riêng). */
const REVISE_NOTE_TIMEOUT_MS = 60_000
/** Chờ gửi nốt phần còn thiếu (StepResume): nhịp kiểm yêu cầu dừng. */
const RESUME_CHECK_MS = 1_000

export interface StepContext {
  /** Lượt chạy data (auto_engine_target_runs.id): khoá idempotency cho lệnh gửi của adapter. */
  targetRunId: number
  /** Lease đang giữ: RPC phụ của adapter (ví dụ lấy nội dung xoay vòng) xác thực bằng lease này. */
  leaseToken: string
  target: TargetRow
  /** Trạng thái chia sẻ giữa các bước của cùng data (RawOutcome.state của bước trước được gộp vào đây). */
  state: Record<string, unknown>
  signal: AbortSignal
  gate: GateDecision | undefined
  /** Cấu hình cổng kiểm từ DB (on_error); bước cổng đọc để quyết định khi kiểm bị lỗi. */
  gateSettings: Readonly<Record<string, GateSetting>>
  /** Một dòng tiến trình cho khách gắn với data này (cảnh báo của cổng kiểm…). */
  progress(text: string, level?: ProgressLevel): void
  /**
   * Số mili giây còn lại trước hạn của bước đang chạy (đồng hồ đơn điệu). Bước gửi tệp dùng để chỉ thử lại tại chỗ khi còn đủ hạn cho trọn
   * lần thử (T5): hết hạn bước giữa lúc gửi là "không rõ đã tới" (stepFailure), đóng người nhận.
   */
  remainingMs?(): number
}

export interface EngineStep {
  key: string
  actionCode: string
  /** Tên thao tác ghi vào lịch sử và câu tiến trình, như actionName của helper Desktop ("Tìm SĐT"…). */
  actionName?: string
  /** Bước giao tới người nhận: phải ghi dấu "sắp gửi" trước khi gọi nền tảng. */
  delivery: boolean
  /**
   * Cổng kiểm (từ chối nhận tin, loại trừ gửi…): qua thì không báo kết quả nào; chặn thì trả RawOutcome lỗi
   * và DB quyết định data đi đâu. Cổng tự xử lý lỗi kiểm theo on_error (mở khi lỗi như hiện nay).
   */
  gate?: boolean
  /** Các bước phải thành công trước; không đạt thì bỏ qua bước này (không báo kết quả). */
  requires?: readonly string[]
  /** Bước bị tắt trong cấu hình chiến dịch thì bỏ qua. */
  enabled?(ctx: StepContext): boolean
  /** Hạn giờ riêng của bước (gửi tệp: tải tệp + 180 giây gửi + gửi chữ); không có thì dùng stepTimeoutMs của lượt. */
  timeoutMs?: number
  /**
   * Thao tác không bắt buộc của bước đang bị khoá / hết lượt: 'skip' (mặc định) bỏ qua bước cho data này; 'requeue' trả data về
   * hàng đợi và dừng lượt (tín hiệu engine `action_waiting`, như Desktop kiểm khoá "Tìm SĐT" lúc chạy cho data chỉ có SĐT).
   */
  onGateWait?: 'skip' | 'requeue'
  run(ctx: StepContext): Promise<RawOutcome>
}

export interface UnitDeps { data: EngineDataPort; journal: LocalJournal; clock: EngineClock; events: EngineEvents }

/** Một data của lô (gửi dạng chia sẻ). ctx: ngữ cảnh như một bước, để dùng lại cổng của lõi (lượt data, lease, tín hiệu huỷ). */
export interface BatchItem {
  targetRunId: number
  target: TargetRow
  targetKey: string | null
  actions: Record<string, GateDecision>
  ctx: StepContext
}

/** Bước của kết quả trong lô (khoá kết quả, mã thao tác, tên ghi lịch sử). */
export interface BatchStep { key: string; actionCode: string; actionName?: string }

export type BatchStop = { stop: true; reason: UnitEndReason; detail?: Record<string, unknown> }

/** Những gì lõi cho một lô (cfg.batch.run): ghi dấu "sắp gửi", báo riêng một data, báo cả lô, dòng tiến trình. */
export interface BatchApi {
  readonly leaseToken: string
  readonly items: readonly BatchItem[]
  readonly gateSettings: Readonly<Record<string, GateSetting>>
  readonly signal: AbortSignal
  /**
   * Ghi dấu "sắp gửi" của data (bất biến: chỉ gọi nền tảng sau khi DB xác nhận). { refused }: DB không cho gửi data này (không gửi);
   * BatchStop: mất lease, lượt dừng ngay.
   */
  markSending(item: BatchItem, step: BatchStep): Promise<'ok' | { refused: string } | BatchStop>
  /** Báo và chốt riêng một data (chế độ thường: chính sách áp đủ). */
  reportOne(item: BatchItem, step: BatchStep, raw: RawOutcome): Promise<ReportSuccess | BatchStop>
  /**
   * Báo và chốt cả lô; DB chọn chế độ cho từng data (report_batch_v1). batchSize: cỡ lô cho câu tạm dừng. alreadyStopped: lô đã dừng theo
   * chính sách khi gửi tệp, không ai áp thêm chính sách, không tạm dừng "toàn bộ thất bại".
   */
  reportBatch(entries: ReadonlyArray<{ item: BatchItem; step: BatchStep; raw: RawOutcome }>, batchSize: number,
    options?: { alreadyStopped?: boolean }): Promise<BatchReportSuccess | BatchStop>
  progress(text: string, level?: ProgressLevel, inputDataId?: number | null): void
  trace(event: { type: string; [key: string]: unknown }): void
}

export type BatchEnd = { stop: false; paceMs: number } | BatchStop

/** Gửi dạng chia sẻ: nhận cả lô (claim_batch_v1) và chạy cả lô một lần thay cho các bước của từng data. */
export interface BatchUnitConfig {
  /** Tối đa số data mỗi lô (Desktop: 50). */
  maxTargets: number
  run(api: BatchApi): Promise<BatchEnd>
}

/** Một mốc không đảo được của workflow (đăng bài, từng comment, tin nhắn, kết bạn…): khoá kết quả, mã thao tác, tên ghi lịch sử. */
export interface WorkflowMilestone {
  key: string
  actionCode: string
  actionName?: string
  /** Thành công thì lõi không in dòng tiến trình (nơi chạy đã in câu riêng của loại chiến dịch, như bộ cũ); lỗi vẫn in kèm mã. */
  quietOk?: boolean
}

export type WorkflowStop = { stop: true; reason: UnitEndReason; detail?: Record<string, unknown> }

/** Một data nhận thêm vào lượt workflow đang chạy (claimExtraTargets): lượt data riêng, cùng lease với data chính. */
export interface WorkflowExtraTarget { targetRunId: number; target: TargetRow }

/**
 * Những gì lõi cho một lượt workflow (cfg.workflow.runTarget): workflow vẫn chạy từ DB trên máy (Desktop), lõi giữ lease, nhật ký, dấu
 * "sắp gửi" theo mốc và chỉ thị của DB. Bất biến: chỉ bấm gửi sau khi beginMilestone trả 'ok'.
 */
export interface WorkflowTargetApi {
  readonly targetRunId: number
  readonly leaseToken: string
  /** Data đang chạy; lượt theo lịch (loại không có data) thì id = null, name = tên chiến dịch, slotAt = mốc lịch. */
  readonly target: TargetRow
  readonly actions: Readonly<Record<string, GateDecision>>
  readonly gateSettings: Readonly<Record<string, GateSetting>>
  readonly signal: AbortSignal
  /**
   * Ghi dấu "sắp gửi" của mốc (mark_sending). 'ok' = được bấm; { refused } = DB không cho (không bấm, báo mốc lỗi trước khi gửi);
   * WorkflowStop = mất lease (dừng ngay, không bấm).
   */
  beginMilestone(step: WorkflowMilestone): Promise<'ok' | { refused: string } | WorkflowStop>
  /** Báo kết quả một mốc (chốt luôn nếu workflow.finalMilestone). Trả quyết định của DB, hoặc WorkflowStop khi mất lease / DB từ chối. */
  reportMilestone(step: WorkflowMilestone, raw: RawOutcome): Promise<ReportSuccess | WorkflowStop>
  /** Báo nhiều mốc của cùng một block trong một lần (mời vào nhóm theo lô, chia sẻ vào nhiều nhóm). */
  reportMilestones(entries: ReadonlyArray<{ step: WorkflowMilestone; raw: RawOutcome }>): Promise<ReportSuccess | WorkflowStop>
  /**
   * Nhận thêm các data cụ thể của cùng chiến dịch vào lượt đang chạy (đăng nhóm kèm chia sẻ sang nhóm đã tham gia: bộ cũ giữ chỗ các nhóm
   * chia sẻ cùng data chính). Gọi claim_batch_v1 cùng lease, chỉ nhận đúng các data này (inputDataIds); trả những data nhận được, có thể ít
   * hơn hoặc không có. Mỗi data nhận thêm có lượt data riêng; data nào chưa được báo thì lõi chốt trước khi data chính kết thúc (đã ghi dấu
   * "sắp gửi" thì không rõ kết quả, không gửi lại; chưa ghi dấu thì về hàng đợi).
   */
  claimExtraTargets(inputDataIds: readonly number[]): Promise<{ items: readonly WorkflowExtraTarget[] } | WorkflowStop>
  /** Ghi dấu "sắp gửi" cho một data nhận thêm, trước cú bấm chung với data chính. */
  beginExtraMilestone(targetRunId: number, step: WorkflowMilestone): Promise<'ok' | { refused: string } | WorkflowStop>
  /**
   * Báo và chốt một data nhận thêm. Không đổi data chính, không dùng chỉ thị của DB cho lượt (data chính quyết định). quiet: không in dòng
   * tiến trình nào cho kết quả này. Mất lease thì dừng lượt; DB từ chối thì trả { stop, reason: 'report_rejected' } nhưng lượt chạy tiếp.
   */
  reportExtra(targetRunId: number, step: WorkflowMilestone, raw: RawOutcome, options?: { quiet?: boolean }): Promise<ReportSuccess | WorkflowStop>
  /**
   * Có dừng trước mốc gửi kế tiếp không: DB đã chốt data (chính sách bỏ các bước còn lại), dừng lượt / tạm dừng chiến dịch từ ngoài,
   * thoát app, mất lease (anh chốt Q2: tạm dừng giữa data thì dừng sau mốc đang chạy).
   */
  shouldStop(): boolean
  progress(text: string, level?: ProgressLevel): void
  trace(event: TraceEvent): void
}

/**
 * Kết thúc một lượt workflow: chạy hết (hoặc dừng ở ranh giới mốc) thì lõi tự chốt data; stop = dừng cả lượt. skippedNote: data chạy xong
 * mà bị bỏ qua (đăng nhóm kèm chia sẻ, như bộ cũ) thì in "ℹ️ Bỏ qua" thay cho "✅ Hoàn thành".
 */
export type WorkflowTargetEnd = { done: true; skippedNote?: string | null } | WorkflowStop

/** Chế độ workflow (Facebook): chạy workflow từ DB cho mỗi data / mỗi mốc lịch thay cho các bước TypeScript. */
export interface WorkflowUnitConfig {
  /** Workflow chỉ có một kết quả cho mỗi data. Ghi kết quả và chốt data trong cùng báo cáo, kể cả khi gửi bù. */
  finalMilestone?: boolean
  /** Loại không có dòng data (trang cá nhân, newsfeed): nhận lượt theo lịch (claim mode campaign_slot), mỗi mốc lịch một lượt. */
  slotMode?: boolean
  /**
   * Loại chiến dịch không có thao tác nào (tìm data Facebook): tên ghi lịch sử cho kết quả không gắn thao tác (bộ cũ ghi "Tìm data" không
   * mã thao tác). Có tên này thì lượt chạy không cần thao tác nào; kết quả mặc định của lõi (dừng, không có kết quả…) dùng tên này.
   */
  resultName?: string
  runTarget(api: WorkflowTargetApi): Promise<WorkflowTargetEnd>
  /**
   * Data vừa chốt làm chiến dịch tạm dừng: host được viết lại câu dừng trước khi in (Facebook: AI đọc ảnh lỗi khi dừng theo chuỗi lỗi chưa
   * phân loại SYS99, như bộ cũ, Q11) và tự ghi câu mới vào DB; trả câu mới, null thì giữ câu của DB. Có hạn giờ; lỗi chỉ ghi vết.
   */
  reviseCampaignNote?(info: { targetRunId: number; inputDataId: number; response: ReportSuccess }, signal: AbortSignal): Promise<string | null>
}

export interface PrepareTargetsApi {
  leaseToken: string
  signal: AbortSignal
  /** Chiến dịch còn dòng data nào (kể cả đã xong) theo claim. */
  hasTargets: boolean
  sleep(ms: number, signal?: AbortSignal): Promise<boolean>
  progress(text: string, level?: ProgressLevel): void
  trace(event: TraceEvent): void
  /** In "🚀 Bắt đầu chiến dịch …" (một lần mỗi lượt) trước câu lấy data, như Desktop in trước executeCampaignV2. */
  markStarted(): void
}

/** Kết quả một bước vừa được DB ghi (kiêm SMS đọc dòng lịch sử vừa tạo, như pushZaloMilestoneToSms của Desktop). */
export interface AfterReportInfo {
  targetRunId: number
  leaseToken: string
  target: TargetRow
  actionCode: string
  raw: RawOutcome
  decisions: readonly OutcomeDecision[]
  signal: AbortSignal
  /** Một dòng tiến trình gắn với data này. */
  progress(text: string, level?: ProgressLevel): void
  /** Vết cho người vận hành (không hiện cho khách); runUnit gắn targetRunId. */
  trace?(event: TraceEvent): void
}

export type PrepareTargetsResult =
  | { kind: 'retry' }
  | { kind: 'none'; note?: string | null }
  | { kind: 'end'; reason: UnitEndReason; detail?: Record<string, unknown> }

export interface UnitConfig {
  runnerId: string
  runtimeTarget: RuntimeTarget
  staffId: number
  accountId: number
  campaignId: number
  /** Loại chiến dịch (action_id): chọn nhãn data trong câu "⏸️ Bỏ qua" của chống gửi lặp như Desktop. */
  actionId?: string
  /** Tên chiến dịch, tài khoản cho câu tiến trình "🚀 Bắt đầu chiến dịch ..." như Desktop. */
  campaignName: string
  accountName: string
  /** Ghi chú hiện tại của chiến dịch: không in lại "Chưa thể chạy chiến dịch" khi lý do chờ không đổi. */
  campaignNote?: string | null
  /** Nhãn data trong câu tiến trình (getInputDataDisplayName của Desktop); mặc định tên → UID → SĐT. */
  targetLabel?(target: TargetRow): string
  actions: ClaimContext['actions']
  /**
   * Cần ít nhất một thao tác trong nhóm không phải chờ (thao tác gửi khi "tiếp tục khi chạm giới hạn"); cả nhóm chờ thì DB không
   * nhận data, hẹn lại theo thao tác mở sớm nhất (như preflight của Desktop: hết lượt mọi thao tác gửi thì không chạy data).
   */
  requireAny?: ClaimContext['requireAny']
  buildSteps(target: TargetRow): readonly EngineStep[]
  /** Kiểm cấu hình cấp chiến dịch; chạy một lần ngay sau lần nhận data đầu. */
  validateCampaign?(): readonly ConfigIssue[] | Promise<readonly ConfigIssue[]>
  pacing: PaceSettings
  stepTimeoutMs: number
  heartbeatMs: number
  retry?: RetryPolicy
  /** Hạn giờ báo kết quả khi đang dừng (không chờ DB). */
  drainTimeoutMs?: number
  /**
   * Dừng mềm: kiểm giữa hai data (yêu cầu tạm dừng còn trong RAM của nơi chạy, nơi chạy ngừng nhận việc…).
   * Data đang xử lý chạy xong rồi mới dừng, như Desktop.
   */
  shouldStopAfterTarget?(): boolean
  maxTargets?: number
  /**
   * Hết data khi còn giữ lease: host quyết định kết thúc / hẹn lại chiến dịch (ví dụ aka_agent_engine_finish_campaign_v1).
   * Lỗi được ghi vết, không làm hỏng lượt; lease vẫn được nhả sau đó.
   */
  onNoTarget?(info: { leaseToken: string; nextSchedule: string | null; runningTargets: number; hasTargets: boolean; dueTried: number; dataGroup: boolean;
    note?: string | null }, signal: AbortSignal): Promise<Record<string, unknown> | undefined>
  /**
   * Lấy data đầu lượt (bạn bè toàn bộ / theo tag, sinh nhật, đề xuất Zalo, huỷ lời mời): gọi khi claim đầu tiên của lượt không còn data
   * nào để chạy, lúc còn giữ lease (heartbeat chạy trong lúc đọc Zalo). 'retry': đã thêm data, claim lại một lần; 'none': không thêm
   * gì, kết thúc lượt như thường (note: ghi chú khi kết thúc chiến dịch); 'end': host đã tự xử lý chiến dịch, dừng lượt.
   */
  prepareTargets?(api: PrepareTargetsApi): Promise<PrepareTargetsResult>
  /**
   * Sau khi DB ghi kết quả của một bước (từng data, không dùng cho lô chia sẻ): việc kèm theo dòng lịch sử vừa tạo, ví dụ kiêm SMS.
   * Lỗi chỉ ghi vết, không đổi kết quả của data; có hạn giờ.
   */
  afterReport?(info: AfterReportInfo): Promise<void>
  resultKeyPrefix?: string
  actionName?(actionCode: string): string
  formatTime?(iso: string): string
  /** Ngày giờ trong câu kết thúc lượt ("HH:mm dd/MM/yyyy" như Desktop); mặc định formatVietnamDateTime. */
  formatDateTime?(iso: string): string
  /**
   * Data kết thúc (xong, lỗi hoặc bị dừng): host dọn tài nguyên giữ theo data (ngữ cảnh tag Zalo, tệp media tạm…).
   * Chạy cả khi lượt đang dừng; lỗi chỉ ghi vết.
   */
  onTargetEnd?(info: { targetRunId: number; inputDataId: number }, signal: AbortSignal): Promise<void>
  /**
   * Gửi dạng chia sẻ: chạy theo lô (nhận cả lô, chạy lô, báo cả lô) thay cho buildSteps. Nghỉ giữa hai lô không in "⏳ Nghỉ"
   * (như Desktop).
   */
  batch?: BatchUnitConfig
  /** Chế độ workflow (Facebook): mỗi data / mốc lịch chạy cfg.workflow.runTarget thay cho buildSteps. */
  workflow?: WorkflowUnitConfig
}

export type UnitEndReason =
  | 'no_target' | 'not_due' | 'wait' | 'end_unit' | 'stop_account' | 'stop_campaign' | 'ownership_lost' | 'cancelled'
  | 'config_invalid' | 'max_targets' | 'campaign_paused' | 'campaign_not_runnable' | 'busy' | 'legacy_busy' | 'not_enabled' | 'not_found'
  | 'account_mismatch' | 'account_not_found' | 'invalid_request' | 'app_access_denied' | 'report_rejected' | 'error'
  | 'daily_boundary' | 'runtime_not_owner' | 'staff_time_blocked' | 'account_logged_out' | 'stopped'
  | 'maintenance_required' | 'campaign_not_ready' | 'data_group_hard_end' | 'data_group_waiting' | 'account_paused' | 'entitlement_denied'
  | 'concurrency_limit' | 'parallel_wait'
  | 'gate_unavailable' | 'cooldown_scan'

export interface UnitResult {
  reason: UnitEndReason
  targets: number
  leaseToken: string | null
  released: boolean
  detail?: Record<string, unknown>
  /**
   * Lượt dừng (tạm dừng, dừng từ ngoài) giữa khoảng nghỉ giữa hai data: phần nghỉ còn lại (ms). Nơi chạy giữ nhịp khi chiến dịch được
   * chạy tiếp ngay (sửa chiến dịch: dừng → lưu → chạy tiếp), để người kế tiếp không bị gửi sớm hơn khoảng nghỉ.
   */
  paceRemainingMs?: number
}

type Claimed = Extract<ClaimResponse, { status: 'claimed' }>
type TargetEnd = { stop: false; paceMs: number } | { stop: true; reason: UnitEndReason; detail?: Record<string, unknown> }

export async function runUnit(deps: UnitDeps, cfg: UnitConfig, signal: AbortSignal): Promise<UnitResult> {
  const retry = cfg.retry ?? DEFAULT_RETRY
  const unit = new AbortController()
  const onParentAbort = () => unit.abort(signal.reason)
  if (signal.aborted) unit.abort(signal.reason)
  signal.addEventListener('abort', onParentAbort, { once: true })

  let outageShown = false
  const outage: OutageHandler = {
    onOutage(label, attempt, err) {
      if (!outageShown) { outageShown = true; deps.events.progress(outageProgress(cfg.campaignId)) }
      deps.events.trace({ type: 'db_outage', label, attempt, error: errorMessage(err) })
    },
    onRecovered(label, attempts) {
      if (outageShown) { outageShown = false; deps.events.progress(recoveredProgress(cfg.campaignId)) }
      deps.events.trace({ type: 'db_recovered', label, attempts })
    }
  }
  const reporter = new OutcomeReporter(deps, retry, outage)

  let leaseToken: string | null = null
  let ownershipLost = false
  let stopAfterTarget: UnitEndReason | null = null
  /** Lý do dừng do điều khiển từ ngoài (heartbeat), để in đúng câu của Desktop/VPS sau data đang xử lý. */
  let controlStop: { kind: 'campaign_paused' } | { kind: 'account'; reason: 'logged_out' | 'paused'; status: string | null } | null = null
  let targets = 0
  let validated = false
  let prepared = false
  let paceMs = 0
  /** Phần nghỉ còn lại khi lượt bị dừng giữa khoảng nghỉ (UnitResult.paceRemainingMs; dừng trước khi nghỉ thì là paceMs). */
  let cutPaceMs = 0
  const heartbeatStop = new AbortController()
  let heartbeat: Promise<void> | null = null

  /** Điều khiển từ ngoài (tạm dừng trên Web, xoá, đăng xuất): dừng sau data đang xử lý, giống Desktop hiện nay khi tạm dừng từ Web. */
  const applyControl = (hb: HeartbeatResponse): void => {
    const c = hb.control
    if (c?.campaignDeleted || c?.campaignStatus === 'tạm dừng') {
      stopAfterTarget ??= 'campaign_paused'
      if (!c?.campaignDeleted) controlStop ??= { kind: 'campaign_paused' }
    }
    if (c?.accountDeleted || c?.accountStatus === 'tạm dừng' || c?.loginStatus === 'chưa đăng nhập' || c?.loginStatus === 'checkpoint') {
      stopAfterTarget ??= 'stop_account'
      if (!c?.accountDeleted) {
        controlStop ??= { kind: 'account', reason: c?.loginStatus === 'chưa đăng nhập' || c?.loginStatus === 'checkpoint' ? 'logged_out' : 'paused',
          status: c?.accountStatus ?? null }
      }
    }
  }

  const startHeartbeat = (): void => {
    if (heartbeat) return
    heartbeat = (async () => {
      while (!heartbeatStop.signal.aborted) {
        if (!(await deps.clock.sleep(cfg.heartbeatMs, heartbeatStop.signal))) return
        const token = leaseToken
        if (!token) continue
        try {
          const hb = await withDeadline('heartbeat', retry.callTimeoutMs, heartbeatStop.signal,
            s => deps.data.heartbeat(cfg.accountId, token, { signal: s, timeoutMs: retry.callTimeoutMs }))
          if (!hb.ok) {
            ownershipLost = true
            deps.events.trace({ type: 'ownership_lost', via: 'heartbeat', reason: hb.reason })
            unit.abort(new CancelledError('ownership_lost'))
            return
          }
          applyControl(hb)
        } catch (err) {
          // DB tạm lỗi: lease còn tới hạn; lần sau thử lại. Hết hạn thì mark/report sẽ báo mất quyền.
          if (!heartbeatStop.signal.aborted) deps.events.trace({ type: 'heartbeat_failed', error: errorMessage(err) })
        }
      }
    })()
  }

  const finish = async (reason: UnitEndReason, detail?: Record<string, unknown>): Promise<UnitResult> => {
    heartbeatStop.abort()
    await heartbeat?.catch(() => undefined)
    let released = false
    if (leaseToken && !ownershipLost && reason !== 'ownership_lost') {
      try {
        const res = await withDeadline('release', retry.callTimeoutMs, undefined,
          s => deps.data.release(cfg.accountId, leaseToken as string, { signal: s, timeoutMs: retry.callTimeoutMs }))
        released = res.ok
        if (!res.ok) deps.events.trace({ type: 'release_refused', reason: res.reason, openRuns: res.openRuns })
      } catch (err) {
        deps.events.trace({ type: 'release_failed', error: errorMessage(err) }) // lease tự hết hạn, pg_cron dọn
      }
    }
    // Dừng trước khi nghỉ (khoảng nghỉ còn nguyên) hoặc giữa lúc nghỉ (phần còn lại).
    const paceRemainingMs = cutPaceMs > 0 ? cutPaceMs : paceMs
    return { reason, targets, leaseToken, released, ...(detail ? { detail } : {}), ...(paceRemainingMs > 0 ? { paceRemainingMs } : {}) }
  }

  const resultKey = (claim: Claimed, stepKey: string): string => `${cfg.resultKeyPrefix ?? 'v2'}:${claim.targetRunId}:${stepKey}`
  const formatTime = cfg.formatTime ?? ((iso: string) => iso)
  const formatDateTime = cfg.formatDateTime ?? formatVietnamDateTime
  /** Câu dừng do điều khiển từ ngoài: chỉ khi lượt đã thật sự chạy data (đã in "🚀 Bắt đầu chiến dịch"). */
  const printControlStop = (): void => {
    if (!started || !controlStop) return
    deps.events.progress(controlStop.kind === 'campaign_paused'
      ? campaignPausedProgress(cfg.campaignId, cfg.campaignName, cfg.runtimeTarget)
      : accountStopProgress(cfg.campaignId, cfg.campaignName, cfg.runtimeTarget, controlStop.reason, controlStop.status))
    controlStop = null
  }
  const actionNameOf = (code: string): string => cfg.actionName?.(code) ?? code
  const labelOf = (target: TargetRow): string => {
    if (cfg.targetLabel) return cfg.targetLabel(target)
    for (const value of [target.name, target.uid, target.phone]) {
      const text = String(value ?? '').trim()
      if (text) return text
    }
    return 'N/A'
  }
  let started = false
  let shuffleLogged = false
  const skipLogged = new Set<string>()
  const markStarted = (): void => {
    if (started) return
    started = true
    deps.events.progress(unitStartProgress(cfg.campaignId, cfg.campaignName, cfg.accountName))
    deps.events.trace({ type: 'unit_started', campaignId: cfg.campaignId, accountId: cfg.accountId })
  }
  /** V564: như Desktop, "🔀 Đã xáo trộn danh sách N group" một lần mỗi lượt, ngay sau "🚀", khi DB đã xáo (N > 1). */
  const markShuffled = (shuffle: { count: number } | undefined): void => {
    if (!shuffle || shuffleLogged) return
    shuffleLogged = true
    const count = Number(shuffle.count)
    if (Number.isFinite(count) && count > 1) deps.events.progress(shuffleProgress(cfg.campaignId, count))
  }

  const toReport = (claim: Claimed, step: Pick<EngineStep, 'key' | 'actionCode' | 'actionName'>, raw: RawOutcome): ReportOutcome => {
    const named = step.actionName ? { actionName: step.actionName } : {}
    return raw.ok
      ? { resultKey: resultKey(claim, step.key), actionCode: step.actionCode, ...named, stepKey: step.key, ok: true, phase: 'after_send',
          ...(raw.statusCode ? { statusCode: raw.statusCode } : {}), ...(raw.evidence ? { evidence: raw.evidence } : {}),
          ...(raw.data ? { data: raw.data } : {}), ...(raw.customerLog ? { customerLog: raw.customerLog } : {}) }
      : { resultKey: resultKey(claim, step.key), actionCode: step.actionCode, ...named, stepKey: step.key, ok: false, phase: raw.phase,
          signal: raw.signal, ...(raw.statusCode ? { statusCode: raw.statusCode } : {}), ...(raw.evidence ? { evidence: raw.evidence } : {}),
          ...(raw.data ? { data: raw.data } : {}) }
  }

  /** Báo kết quả; đang dừng thì chỉ thử một lần, phần còn lại nằm trong nhật ký. */
  const send = async (claim: Claimed, outcomes: ReportOutcome[], final: boolean): Promise<ReportResponse | null> => {
    if (unit.signal.aborted) return reporter.reportOnce(claim.targetRunId, claim.leaseToken, outcomes, final, cfg.drainTimeoutMs ?? 10_000)
    return reporter.report(claim.targetRunId, claim.leaseToken, outcomes, final, unit.signal)
  }

  const isRawOutcome = (value: unknown): value is RawOutcome => {
    if (!value || typeof value !== 'object') return false
    const v = value as { ok?: unknown; phase?: unknown; signal?: unknown }
    if (v.ok === true) return true
    return v.ok === false && typeof v.phase === 'string' && !!v.signal && typeof v.signal === 'object'
  }

  const runStep = async (step: EngineStep, ctx: StepContext): Promise<RawOutcome> => {
    try {
      const timeoutMs = step.timeoutMs ?? cfg.stepTimeoutMs
      const deadlineAt = performance.now() + timeoutMs
      const raw = await withDeadline(`step:${step.key}`, timeoutMs, unit.signal,
        s => step.run({ ...ctx, signal: s, remainingMs: () => deadlineAt - performance.now() }))
      return isRawOutcome(raw) ? raw : stepFailure(new Error(`Bước ${step.key} trả kết quả không hợp lệ`), step.delivery)
    } catch (err) {
      return stepFailure(err, step.delivery)
    }
  }

  /** Lượt đang dừng hoặc sẽ dừng sau data này: như điều kiện nhận data kế tiếp. */
  const halting = (): boolean => unit.signal.aborted || ownershipLost || stopAfterTarget !== null || (cfg.shouldStopAfterTarget?.() ?? false)

  /**
   * Chờ rồi gửi nốt phần còn thiếu của bước (StepResume), giữ lease bằng nhịp tim như mọi lúc. Dừng (tạm dừng, thoát app, mất quyền), máy vừa ngủ
   * dậy hay DB không xác nhận còn quyền: không gửi, trả kết quả ban đầu. run chỉ được gọi một lần.
   */
  const resumeStep = async (claim: Claimed, step: EngineStep, raw: RawOutcome, resume: StepResume): Promise<RawOutcome> => {
    const note = (result: string): Record<string, unknown> => ({ kind: resume.kind, waitMs: resume.waitMs, result })
    const annotate = (outcome: RawOutcome, result: string): RawOutcome => ({ ...outcome, data: { ...(outcome.data ?? {}), resume: note(result) } })
    const skip = (reason: string): RawOutcome => {
      deps.events.trace({ type: 'step_resume_skipped', targetRunId: claim.targetRunId, step: step.key, kind: resume.kind, reason })
      return annotate(raw, `skipped_${reason}`)
    }
    let sending = false
    try {
      if (halting()) return skip('stopping')
      deps.events.progress({ campaignId: cfg.campaignId, inputDataId: claim.target.id, text: resume.notice, code: null, level: 'info' })
      deps.events.trace({ type: 'step_resume_wait', targetRunId: claim.targetRunId, step: step.key, kind: resume.kind, waitMs: resume.waitMs })
      const startedAt = deps.clock.now()
      const late = (): boolean => deps.clock.now() - startedAt > resume.waitMs + STEP_RESUME_LATE_MS
      for (let left = resume.waitMs; left > 0; left -= RESUME_CHECK_MS) {
        if (!(await deps.clock.sleep(Math.min(left, RESUME_CHECK_MS), unit.signal)) || halting()) return skip('stopping')
        if (late()) return skip('late')
      }
      // Hỏi lại DB ngay trước khi gửi: lease còn của lượt này, khách chưa tạm dừng (nhịp tim 60 giây có thể chưa thấy), lượt data còn mở.
      const hb = await callUntilAvailable('heartbeat', opts => deps.data.heartbeat(cfg.accountId, claim.leaseToken, opts), deps.clock, retry, unit.signal, outage)
      if (!hb.ok) return skip('ownership_lost')
      applyControl(hb)
      if (halting()) return skip('stopping')
      const mark = await callUntilAvailable('mark_sending', opts => deps.data.markSending(claim.targetRunId, claim.leaseToken, step.actionCode, step.key, opts),
        deps.clock, retry, unit.signal, outage)
      if (!mark.ok) return skip(mark.reason)
      if (halting()) return skip('stopping')
      if (late()) return skip('late')
      sending = true
      const resumed = await withDeadline(`step:${step.key}:resume`, cfg.stepTimeoutMs, unit.signal, s => resume.run(s))
      if (!isRawOutcome(resumed)) throw new Error(`Bước ${step.key} trả kết quả không hợp lệ`)
      deps.events.trace({ type: 'step_resume_done', targetRunId: claim.targetRunId, step: step.key, kind: resume.kind, ok: resumed.ok })
      return annotate(resumed, resumed.ok ? 'sent' : 'failed')
    } catch (err) {
      if (!sending) return skip(unit.signal.aborted ? 'stopping' : 'check_failed')
      // Đang gửi phần còn thiếu thì hết hạn / bị ngắt: không rõ phần đó đã tới. Phần đầu đã tới nên vẫn là giao một phần, không gửi lại.
      const failure = stepFailure(err, true)
      deps.events.trace({ type: 'step_resume_done', targetRunId: claim.targetRunId, step: step.key, kind: resume.kind, ok: false, error: errorMessage(err) })
      return annotate(failure.ok ? raw : { ...failure, evidence: { ...(raw.evidence ?? {}), deliveryState: 'unknown' }, ...(raw.data ? { data: raw.data } : {}) }, 'failed')
    } finally {
      try { resume.dispose?.() } catch (err) {
        deps.events.trace({ type: 'step_resume_dispose_failed', targetRunId: claim.targetRunId, error: errorMessage(err) })
      }
    }
  }

  /** Data có thao tác gửi lỗi mà đã giao một phần / không rõ đã tới: Desktop đóng data không in "✅ Hoàn thành" (CS:4732-4741). */
  const uncertainTargets = new Set<number>()
  /**
   * DB đã tạm dừng chiến dịch ở một lần báo trong data đang chạy. Lần báo đó có thể là một bước giữa chừng (gửi thường: bước gửi lỗi
   * CFG01 tạm dừng chiến dịch, data chỉ chốt ở lần báo cuối, lúc đó hiệu ứng là 'none'), nên ghi lại rồi in một lần ở afterTarget.
   */
  let pausedByPolicy = false
  const afterTarget = (claim: Claimed, res: ReportSuccess, skippedNote?: string | null): TargetEnd => {
    // Như Desktop: data chạy xong (kể cả thao tác lỗi) in "✅ Hoàn thành" (bị bỏ qua thì "ℹ️ Bỏ qua"); về hàng đợi, tạm dừng, hay đóng
    // vì không gửi lại được (giao một phần, không rõ kết quả) thì không.
    if (res.target.done && res.target.status === 'hoàn thành' && !uncertainTargets.delete(claim.targetRunId)) {
      const note = String(skippedNote ?? '').trim()
      deps.events.progress(note ? targetSkippedProgress(cfg.campaignId, claim.target.id, labelOf(claim.target), note)
        : targetDoneProgress(cfg.campaignId, claim.target.id, labelOf(claim.target)))
    }
    if (res.campaign.note) deps.events.progress(campaignNoteProgress(cfg.campaignId, res.campaign.note))
    // Dòng lý do không nói chiến dịch đã dừng: chính sách tạm dừng thì in thêm dòng riêng kèm tên (anh chốt 18/11/2026).
    if (pausedByPolicy || res.campaign.effect === 'pause') {
      pausedByPolicy = false
      deps.events.progress(policyPausedProgress(cfg.campaignId, cfg.campaignName))
    }
    const paceMs = res.next === 'next_target' && res.target.morePending ? paceDelayMs(res.pace, cfg.pacing) : 0
    deps.events.trace({ type: 'target_done', targetRunId: claim.targetRunId, inputDataId: claim.target.id, status: res.target.status,
      next: res.next, safety: res.safety, streak: res.streak ?? null, paceMs })
    switch (res.next) {
      case 'next_target':
        return { stop: false, paceMs }
      case 'next_step':
        // DB chưa chốt data dù runtime đã hết bước: coi là lỗi hợp đồng, dừng lượt để lease/pg_cron xử lý.
        return { stop: true, reason: 'error', detail: { error: 'target_not_closed' } }
      case 'ownership_lost':
        ownershipLost = true
        return { stop: true, reason: 'ownership_lost' }
      default:
        return { stop: true, reason: res.next }
    }
  }

  const handleResponse = (claim: Claimed, res: ReportResponse | null, quietOk?: ReadonlySet<string>): ReportSuccess | TargetEnd => {
    if (res === null) return { stop: true, reason: ownershipLost ? 'ownership_lost' : 'cancelled' }
    if (!res.ok) return { stop: true, reason: 'report_rejected', detail: { reason: res.reason, targetRunId: claim.targetRunId } }
    for (const decision of res.outcomes) {
      // FB45 (bước không ghi lịch sử, như bộ cũ): chỉ giải dấu im lặng, không phải "không rõ đã gửi"; bộ cũ vẫn in "✅ Hoàn thành".
      if (!decision.ok && decision.errorCode !== NO_HISTORY_ERROR_CODE
        && (decision.deliveryState === 'partial' || decision.deliveryState === 'unknown')) uncertainTargets.add(claim.targetRunId)
      if (decision.ok && quietOk?.has(decision.resultKey)) continue
      const progress = outcomeProgress(cfg.campaignId, claim.target.id, decision,
        { actionName: actionNameOf(decision.actionCode), targetLabel: labelOf(claim.target) })
      if (progress) deps.events.progress(progress)
    }
    if (res.campaign?.effect === 'pause') pausedByPolicy = true
    return res
  }

  const runTarget = async (claim: Claimed): Promise<TargetEnd> => {
    pausedByPolicy = false
    try {
      return await runTargetSteps(claim)
    } finally {
      const onTargetEnd = cfg.onTargetEnd
      if (onTargetEnd) {
        // Tín hiệu riêng: dọn dẹp chạy cả khi lượt đang dừng (thoát app, đăng xuất), có hạn giờ.
        try {
          await withDeadline('on_target_end', retry.callTimeoutMs, new AbortController().signal,
            s => onTargetEnd({ targetRunId: claim.targetRunId, inputDataId: Number(claim.target.id) }, s))
        } catch (err) {
          deps.events.trace({ type: 'on_target_end_failed', targetRunId: claim.targetRunId, error: errorMessage(err) })
        }
      }
    }
  }

  const runTargetSteps = async (claim: Claimed): Promise<TargetEnd> => {
    deps.events.progress(targetStartProgress(cfg.campaignId, claim.target.id, labelOf(claim.target), cfg.campaignName))
    const steps = cfg.buildSteps(claim.target)
    const state: Record<string, unknown> = {}
    const progress = (text: string, level: ProgressLevel = 'warning'): void =>
      deps.events.progress({ campaignId: cfg.campaignId, inputDataId: claim.target.id, text, code: /\(([A-Z]{1,4}[0-9]{2,4})\)\s*$/.exec(text)?.[1] ?? null, level })
    const succeeded = new Set<string>()
    let reported = 0
    for (const step of steps) {
      // Cổng kiểm không chịu khoá/hạn mức của thao tác: nó chỉ quyết định có cho gửi hay không.
      const gate = step.gate ? undefined : claim.actions[step.actionCode]
      const ctx: StepContext = { targetRunId: claim.targetRunId, leaseToken: claim.leaseToken, target: claim.target, state,
        signal: unit.signal, gate, gateSettings: claim.gates ?? {}, progress }
      if (step.requires?.some(key => !succeeded.has(key))) continue
      if (step.enabled && !step.enabled(ctx)) continue
      let waitRequeue = false
      if (gate?.decision === 'wait') {
        // Thao tác không bắt buộc đang bị khoá/hết lượt: bỏ qua bước này cho data này; mỗi thao tác báo một lần trong lượt.
        if (!skipLogged.has(step.actionCode)) {
          skipLogged.add(step.actionCode)
          deps.events.progress(gateSkipProgress(cfg.campaignId, claim.target.id, step.actionName ?? actionNameOf(step.actionCode), gate, formatTime))
        }
        if (step.onGateWait !== 'requeue') continue
        waitRequeue = true
      }
      if (unit.signal.aborted) {
        // Đang dừng trước một bước: báo "đã dừng" cho bước đó để DB chốt data đúng (chưa giao thì trả về
        // hàng đợi, đã giao thì hoàn thành), thay vì chốt như thể các bước còn lại đã chạy.
        if (ownershipLost) return { stop: true, reason: 'ownership_lost' }
        const res = handleResponse(claim, await send(claim, [toReport(claim, step,
          { ok: false, phase: 'before_send', signal: { kind: 'engine', code: 'cancelled', errorCode: 'err_engine_cancelled' } })], true))
        if (!('ok' in res)) return res
        return afterTarget(claim, res)
      }

      let raw: RawOutcome | null = null
      if (waitRequeue) {
        // Chưa gọi nền tảng: data về hàng đợi, dừng lượt (DB: luật engine action_waiting).
        raw = { ok: false, phase: 'before_send', signal: { kind: 'engine', code: 'action_waiting', message: gate?.note ?? '' },
          data: { gate: gate?.gate ?? null, until: gate?.until ?? null, errorCode: gate?.errorCode ?? null } }
      } else if (gate?.decision === 'skip') {
        raw = { ok: true, statusCode: 'campaign_detail_skipped', data: { gate: gate.gate ?? null, rememberedErrorCode: gate.errorCode ?? null } }
      } else if (step.delivery && !step.gate) {
        const mark = await callUntilAvailable('mark_sending',
          opts => deps.data.markSending(claim.targetRunId, claim.leaseToken, step.actionCode, step.key, opts),
          deps.clock, retry, unit.signal, outage)
        if (!mark.ok) {
          if (mark.reason === 'ownership_lost' || mark.reason === 'run_closed') {
            ownershipLost = true
            deps.events.trace({ type: 'ownership_lost', via: 'mark_sending', reason: mark.reason, step: step.key })
            return { stop: true, reason: 'ownership_lost' }
          }
          raw = { ok: false, phase: 'before_send', signal: { kind: 'engine', code: `mark_${mark.reason}`, message: mark.reason } }
        }
      }
      raw ??= await runStep(step, ctx)
      if (!raw.ok && raw.resume && step.delivery) raw = await resumeStep(claim, step, raw, raw.resume)
      if (raw.ok && raw.state) Object.assign(state, raw.state)
      // Bước không tạo kết quả (bỏ qua im lặng như helper Desktop): không báo DB, không tính là đã thành công.
      if (raw.ok && raw.noOutcome && !step.gate) continue
      if (step.gate && raw.ok) {
        // Cổng qua: không tạo kết quả, không ghi lịch sử; bước sau chạy như bình thường.
        succeeded.add(step.key)
        continue
      }

      const res = handleResponse(claim, await send(claim, [toReport(claim, step, raw)], false))
      if (!('ok' in res)) return res
      reported++
      const afterReport = cfg.afterReport
      if (afterReport && !unit.signal.aborted) {
        // Như pushZaloMilestoneToSms của Desktop: ngay sau dòng lịch sử của bước, trước "✅ Hoàn thành" của data. Hết hạn thì lõi đi tiếp
        // nhưng lời gọi cổng đã gửi (akaBiz) vẫn chạy: việc sau của cùng data phải tự tránh làm chồng (smsPush.ts).
        try {
          await withDeadline('after_report', retry.callTimeoutMs * 2, unit.signal, s => afterReport({ targetRunId: claim.targetRunId,
            leaseToken: claim.leaseToken, target: claim.target, actionCode: step.actionCode, raw, decisions: res.outcomes, signal: s, progress,
            trace: event => deps.events.trace({ ...event, targetRunId: claim.targetRunId }) }))
        } catch (err) {
          deps.events.trace({ type: 'after_report_failed', targetRunId: claim.targetRunId, actionCode: step.actionCode, error: errorMessage(err) })
        }
      }
      // Bước bị bỏ qua do cổng (mục tiêu đã biết là hỏng) không tạo đầu ra: bước phụ thuộc cũng bỏ qua.
      if (raw.ok && gate?.decision !== 'skip') succeeded.add(step.key)
      if (res.next === 'ownership_lost') { ownershipLost = true; return { stop: true, reason: 'ownership_lost' } }
      if (res.target.done) return afterTarget(claim, res)
    }

    // Hết bước mà DB chưa chốt data: chốt (các bước còn lại bị bỏ), hoặc báo no_outcome nếu chưa có kết quả nào.
    const firstAction = steps[0]?.actionCode ?? cfg.actions[0]?.code
    if (!firstAction) return { stop: true, reason: 'error', detail: { error: 'no_steps' } }
    const outcomes = reported > 0 ? [] : [toReport(claim, { key: '__no_outcome', actionCode: firstAction },
      { ok: false, phase: 'before_send', signal: { kind: 'engine', code: 'no_outcome', errorCode: 'err_engine_no_outcome' } })]
    const res = handleResponse(claim, await send(claim, outcomes, true))
    if (!('ok' in res)) return res
    return afterTarget(claim, res)
  }

  // ---- Gửi dạng chia sẻ: một lô ------------------------------------------------------------------------------------------
  type BatchClaimed = Extract<BatchClaimResponse, { status: 'claimed' }>
  /** Data của lô dưới dạng một lần nhận (để dùng lại toReport / send của lượt thường). */
  const claimOf = new Map<number, Claimed>()
  const batchItems = (claim: BatchClaimed): BatchItem[] => claim.items.map(item => {
    const claimed: Claimed = { status: 'claimed', targetRunId: item.targetRunId, leaseToken: claim.leaseToken, leaseExpiresAt: claim.leaseExpiresAt,
      target: item.target, targetKey: item.targetKey, actions: item.actions, ...(claim.gates ? { gates: claim.gates } : {}), campaign: claim.campaign }
    claimOf.set(item.targetRunId, claimed)
    const progress = (text: string, level: ProgressLevel = 'warning'): void =>
      deps.events.progress({ campaignId: cfg.campaignId, inputDataId: item.target.id, text, code: /\(([A-Z]{1,4}[0-9]{2,4})\)\s*$/.exec(text)?.[1] ?? null, level })
    return { targetRunId: item.targetRunId, target: item.target, targetKey: item.targetKey, actions: item.actions,
      ctx: { targetRunId: item.targetRunId, leaseToken: claim.leaseToken, target: item.target, state: {}, signal: unit.signal,
        gate: item.actions[cfg.actions[0]?.code ?? ''], gateSettings: claim.gates ?? {}, progress } }
  })
  const stopFrom = (res: ReportResponse | null, targetRunId: number): BatchStop | null => {
    if (res === null) return { stop: true, reason: ownershipLost ? 'ownership_lost' : 'cancelled' }
    if (!res.ok) return { stop: true, reason: 'report_rejected', detail: { reason: res.reason, targetRunId } }
    if (res.next === 'ownership_lost') { ownershipLost = true; return { stop: true, reason: 'ownership_lost' } }
    return null
  }
  /** onPaused: DB vừa tạm dừng chiến dịch trong lô (chính sách của một data, hoặc "Toàn bộ N target … đều thất bại"). */
  const batchApi = (claim: BatchClaimed, items: BatchItem[], onPaused?: () => void): BatchApi => ({
    leaseToken: claim.leaseToken,
    items,
    gateSettings: claim.gates ?? {},
    signal: unit.signal,
    markSending: async (item, step) => {
      const mark = await callUntilAvailable('mark_sending',
        opts => deps.data.markSending(item.targetRunId, claim.leaseToken, step.actionCode, step.key, opts), deps.clock, retry, unit.signal, outage)
      if (mark.ok) return 'ok'
      if (mark.reason === 'ownership_lost' || mark.reason === 'run_closed') {
        ownershipLost = true
        deps.events.trace({ type: 'ownership_lost', via: 'mark_sending', reason: mark.reason, step: step.key, targetRunId: item.targetRunId })
        return { stop: true, reason: 'ownership_lost' }
      }
      deps.events.trace({ type: 'mark_refused', reason: mark.reason, targetRunId: item.targetRunId })
      return { refused: mark.reason }
    },
    reportOne: async (item, step, raw) => {
      const claimed = claimOf.get(item.targetRunId)!
      const res = await send(claimed, [toReport(claimed, step, raw)], true)
      const out = stopFrom(res, item.targetRunId) ?? (res as ReportSuccess)
      if (!('stop' in out) && out.campaign?.effect === 'pause') onPaused?.()
      return out
    },
    reportBatch: async (entries, batchSize, options = {}) => {
      const items = entries.map(entry => {
        const claimed = claimOf.get(entry.item.targetRunId)!
        return { targetRunId: entry.item.targetRunId, outcomes: [toReport(claimed, entry.step, entry.raw)] }
      })
      if (unit.signal.aborted) {
        // Đang dừng: không chờ DB; từng data còn trong nhật ký để gửi bù.
        for (const item of items) await reporter.reportOnce(item.targetRunId, claim.leaseToken, item.outcomes, true, cfg.drainTimeoutMs ?? 10_000)
        return { stop: true, reason: ownershipLost ? 'ownership_lost' : 'cancelled' }
      }
      const res = await reporter.reportBatch(claim.leaseToken, items, batchSize, options.alreadyStopped === true, unit.signal)
      if (!res.ok) return { stop: true, reason: 'report_rejected', detail: { ...res } }
      if (res.next === 'ownership_lost') { ownershipLost = true; return { stop: true, reason: 'ownership_lost' } }
      if (res.summary?.paused || res.items.some(item => item.response.campaign?.effect === 'pause')) onPaused?.()
      return res
    },
    progress: (text, level = 'info', inputDataId = null) =>
      deps.events.progress({ campaignId: cfg.campaignId, inputDataId, text, code: /\(([A-Z]{1,4}[0-9]{2,4})\)\s*$/.exec(text)?.[1] ?? null, level }),
    trace: event => deps.events.trace(event)
  })
  /** Data của lô bị dừng trước khi gửi (chưa ghi dấu "sắp gửi"): về hàng đợi. Data đã ghi dấu thì để aka_agent_engine_close_stale_v1 đóng. */
  const cancelOutcome: RawOutcome = { ok: false, phase: 'before_send', signal: { kind: 'engine', code: 'cancelled', errorCode: 'err_engine_cancelled' } }

  const runBatch = async (claim: BatchClaimed, batch: BatchUnitConfig): Promise<BatchEnd> => {
    const items = batchItems(claim)
    try {
      if (!validated) {
        validated = true
        const issue = (await cfg.validateCampaign?.())?.find(item => item.scope === 'campaign')
        if (issue) {
          deps.events.progress(configIssueProgress(cfg.campaignId, issue))
          const action = cfg.actions[0]?.code ?? 'unknown'
          const api = batchApi(claim, items)
          const first = await api.reportOne(items[0]!, { key: '__config', actionCode: action },
            { ok: false, phase: 'before_send', signal: { kind: 'engine', code: issue.publicCode, errorCode: issue.errorCode, message: issue.message } })
          if ('stop' in first) return first
          for (const item of items.slice(1)) {
            const res = await api.reportOne(item, { key: '__cancelled', actionCode: action }, cancelOutcome)
            if ('stop' in res) return res
          }
          if (first.campaign.note) deps.events.progress(campaignNoteProgress(cfg.campaignId, first.campaign.note))
          if (first.campaign.effect === 'pause') deps.events.progress(policyPausedProgress(cfg.campaignId, cfg.campaignName))
          return { stop: true, reason: 'config_invalid', detail: { issue } }
        }
      }
      targets += items.length
      // Dòng tạm dừng in sau khi lô xong, tức sau các dòng lý do của lô ("⚠️ …", "⏸ Dừng gửi: …").
      let paused = false
      const end = await batch.run(batchApi(claim, items, () => { paused = true }))
      if (paused) deps.events.progress(policyPausedProgress(cfg.campaignId, cfg.campaignName))
      return end
    } finally {
      const onTargetEnd = cfg.onTargetEnd
      if (onTargetEnd) {
        for (const item of items) {
          try {
            await withDeadline('on_target_end', retry.callTimeoutMs, new AbortController().signal,
              s => onTargetEnd({ targetRunId: item.targetRunId, inputDataId: Number(item.target.id) }, s))
          } catch (err) {
            deps.events.trace({ type: 'on_target_end_failed', targetRunId: item.targetRunId, error: errorMessage(err) })
          }
        }
      }
    }
  }

  // ---- Chế độ workflow: một data / một mốc lịch -------------------------------------------------------------------------
  /**
   * Chiến dịch vừa tạm dừng theo data này: host viết lại câu dừng (workflow.reviseCampaignNote, Facebook Q11) trước khi in; lỗi / quá hạn giờ
   * giữ câu của DB. Lượt đang dừng (thoát app, đăng xuất) thì không gọi.
   */
  const withRevisedNote = async (claim: Claimed, res: ReportSuccess, workflow: WorkflowUnitConfig): Promise<ReportSuccess> => {
    const revise = workflow.reviseCampaignNote
    if (!revise || res.campaign?.effect !== 'pause' || !res.campaign.note || unit.signal.aborted) return res
    try {
      const note = await withDeadline('revise_campaign_note', REVISE_NOTE_TIMEOUT_MS, unit.signal, s =>
        revise({ targetRunId: claim.targetRunId, inputDataId: Number(claim.target.id ?? 0), response: res }, s))
      return note ? { ...res, campaign: { ...res.campaign, note } } : res
    } catch (err) {
      deps.events.trace({ type: 'revise_campaign_note_failed', targetRunId: claim.targetRunId, error: errorMessage(err) })
      return res
    }
  }

  const runWorkflowTarget = async (claim: Claimed, workflow: WorkflowUnitConfig): Promise<TargetEnd> => {
    const inputDataId = claim.target.id == null ? null : Number(claim.target.id)
    deps.events.progress(targetStartProgress(cfg.campaignId, inputDataId as number, labelOf(claim.target), cfg.campaignName))
    // Loại không có thao tác (tìm data, newsfeed chỉ lướt của Facebook): kết quả mặc định của lõi không gắn thao tác, ghi tên
    // workflow.resultName. Thiếu cả hai (cấu hình không lường trước) vẫn chạy và chốt bằng tên chung, KHÔNG bỏ lượt đang mở (thử thật
    // 17/11: lượt bị bỏ không nhả được lease, chiến dịch / tài khoản kẹt "đang chạy" tới khi hàm dọn đóng lượt sau 10 phút).
    const firstAction = cfg.actions[0]?.code ?? ''
    const resultName = workflow.resultName ?? (firstAction ? undefined : 'Chạy chiến dịch')
    if (!firstAction && !workflow.resultName) deps.events.trace({ type: 'workflow_no_actions_error', targetRunId: claim.targetRunId })
    const fallbackStep = (key: string): WorkflowMilestone =>
      firstAction || !resultName ? { key, actionCode: firstAction } : { key, actionCode: '', actionName: resultName }
    let reported = 0
    let finalReportStarted = false
    let closed: ReportSuccess | null = null
    let stopped: WorkflowStop | null = null
    /** Mốc đã ghi dấu "sắp gửi" mà chưa báo kết quả (block đang chạy, hoặc nơi chạy quên báo). */
    const openMarks = new Map<string, WorkflowMilestone>()
    const progress = (text: string, level: ProgressLevel = 'warning'): void =>
      deps.events.progress({ campaignId: cfg.campaignId, inputDataId, text, code: /\(([A-Z]{1,4}[0-9]{2,4})\)\s*$/.exec(text)?.[1] ?? null, level })
    const asStop = (end: TargetEnd): WorkflowStop => end.stop ? end : { stop: true, reason: 'error', detail: { error: 'unexpected_continue' } }

    const reportEntries = async (entries: ReadonlyArray<{ step: WorkflowMilestone; raw: RawOutcome }>): Promise<ReportSuccess | WorkflowStop> => {
      if (stopped) return asStop(stopped)
      // DB đã chốt data (chính sách bỏ các bước còn lại): kết quả báo thêm không còn tác dụng, trả lại quyết định đã chốt.
      if (closed) {
        deps.events.trace({ type: 'report_after_close', targetRunId: claim.targetRunId, steps: entries.map(e => e.step.key) })
        return closed
      }
      const quiet = new Set(entries.filter(e => e.step.quietOk).map(e => resultKey(claim, e.step.key)))
      const outcomes = entries.map(e => toReport(claim, e.step, e.raw))
      finalReportStarted = workflow.finalMilestone === true
      const res = handleResponse(claim, await send(claim, outcomes, finalReportStarted), quiet)
      if (!('ok' in res)) { stopped = asStop(res); return stopped }
      for (const e of entries) openMarks.delete(e.step.key)
      reported += entries.length
      if (res.next === 'ownership_lost') { ownershipLost = true; stopped = { stop: true, reason: 'ownership_lost' }; return asStop(stopped) }
      const afterReport = cfg.afterReport
      if (afterReport && !unit.signal.aborted) {
        for (const e of entries) {
          // Việc kèm theo dòng lịch sử (đẩy data tìm được, sinh lượt Up tin…): có hạn giờ, lỗi chỉ ghi vết, không đổi kết quả của data.
          try {
            await withDeadline('after_report', retry.callTimeoutMs * 2, unit.signal, s => afterReport({ targetRunId: claim.targetRunId,
              leaseToken: claim.leaseToken, target: claim.target, actionCode: e.step.actionCode, raw: e.raw,
              decisions: res.outcomes.filter(d => d.actionCode === e.step.actionCode), signal: s, progress,
              trace: event => deps.events.trace({ ...event, targetRunId: claim.targetRunId }) }))
          } catch (err) {
            deps.events.trace({ type: 'after_report_failed', targetRunId: claim.targetRunId, actionCode: e.step.actionCode, error: errorMessage(err) })
          }
        }
      }
      if (res.target.done) closed = res
      return res
    }

    /** Data nhận thêm trong lượt (chia sẻ sang nhóm khác): lượt data riêng cùng lease, chốt trước khi data chính kết thúc. */
    const extras = new Map<number, { claim: Claimed; marks: Map<string, WorkflowMilestone>; done: boolean }>()
    /** Chốt data nhận thêm chưa được báo: đã ghi dấu "sắp gửi" → không rõ kết quả (không gửi lại); chưa ghi dấu → về hàng đợi. */
    const closeExtras = async (): Promise<void> => {
      for (const extra of extras.values()) {
        if (extra.done || ownershipLost) continue
        extra.done = true
        const outcomes = extra.marks.size > 0
          ? [...extra.marks.values()].map(step => toReport(extra.claim, step, { ok: false, phase: 'in_flight',
              signal: { kind: 'engine', code: 'interrupted_while_sending', errorCode: 'err_engine_interrupted_while_sending' } }))
          : [toReport(extra.claim, fallbackStep('__unused'), { ok: false, phase: 'before_send',
              signal: { kind: 'engine', code: 'cancelled', errorCode: 'err_engine_cancelled' } })]
        const res = await send(extra.claim, outcomes, true)
        if (res === null || !res.ok) {
          deps.events.trace({ type: 'extra_close_failed', targetRunId: extra.claim.targetRunId, reason: res && !res.ok ? res.reason : 'no_response' })
          continue
        }
        handleResponse(extra.claim, res)
      }
    }

    const api: WorkflowTargetApi = {
      targetRunId: claim.targetRunId,
      leaseToken: claim.leaseToken,
      target: claim.target,
      actions: claim.actions,
      gateSettings: claim.gates ?? {},
      signal: unit.signal,
      shouldStop: () => closed !== null || stopped !== null || unit.signal.aborted || stopAfterTarget !== null
        || (cfg.shouldStopAfterTarget?.() ?? false),
      beginMilestone: async step => {
        if (stopped) return asStop(stopped)
        if (closed || unit.signal.aborted) return { refused: closed ? 'target_closed' : 'cancelled' }
        const mark = await callUntilAvailable('mark_sending',
          opts => deps.data.markSending(claim.targetRunId, claim.leaseToken, step.actionCode, step.key, opts), deps.clock, retry, unit.signal, outage)
        if (mark.ok) { openMarks.set(step.key, step); return 'ok' }
        if (mark.reason === 'ownership_lost' || mark.reason === 'run_closed') {
          ownershipLost = true
          deps.events.trace({ type: 'ownership_lost', via: 'mark_sending', reason: mark.reason, step: step.key })
          stopped = { stop: true, reason: 'ownership_lost' }
          return asStop(stopped)
        }
        deps.events.trace({ type: 'mark_refused', reason: mark.reason, targetRunId: claim.targetRunId, step: step.key })
        return { refused: mark.reason }
      },
      reportMilestone: (step, raw) => reportEntries([{ step, raw }]),
      reportMilestones: entries => reportEntries(entries),
      claimExtraTargets: async ids => {
        if (stopped) return asStop(stopped)
        const wanted = [...new Set(ids.map(Number).filter(id => Number.isSafeInteger(id) && id > 0 && id !== inputDataId))].slice(0, 50)
        const claimBatch = deps.data.claimBatch
        if (wanted.length === 0 || closed || unit.signal.aborted || !claimBatch) return { items: [] }
        const ctx = { staffId: cfg.staffId, accountId: cfg.accountId, campaignId: cfg.campaignId, runnerId: cfg.runnerId,
          runtimeTarget: cfg.runtimeTarget, leaseToken: claim.leaseToken, actions: [], inputDataIds: wanted, maxTargets: wanted.length }
        const res = await callUntilAvailable('claim_extra', opts => claimBatch(ctx, opts), deps.clock, retry, unit.signal, outage)
        // Chống gửi lặp N ngày: data đã gửi gần đây bị tạm dừng ngay trong claim, như lần nhận data chính.
        const paused = 'cooldownPaused' in res && Array.isArray(res.cooldownPaused) ? res.cooldownPaused : []
        for (const entry of paused) deps.events.progress(cooldownPauseProgress(cfg.campaignId, cfg.actionId, entry))
        if (res.status !== 'claimed') {
          deps.events.trace({ type: 'claim_extra_none', targetRunId: claim.targetRunId, status: res.status })
          return { items: [] }
        }
        const items: WorkflowExtraTarget[] = res.items.map(item => {
          const extraClaim: Claimed = { status: 'claimed', targetRunId: item.targetRunId, leaseToken: res.leaseToken, leaseExpiresAt: res.leaseExpiresAt,
            target: item.target, targetKey: item.targetKey, actions: item.actions, ...(res.gates ? { gates: res.gates } : {}), campaign: res.campaign }
          extras.set(item.targetRunId, { claim: extraClaim, marks: new Map(), done: false })
          return { targetRunId: item.targetRunId, target: item.target }
        })
        if (res.leaseToken !== claim.leaseToken) {
          // Lease của lượt đã hết hạn và DB cấp lease mới: data chính không còn thuộc lượt này. Trả các data vừa nhận về hàng đợi (theo
          // lease mới), nhả lease mới, dừng lượt.
          await closeExtras()
          await withDeadline('release', retry.callTimeoutMs, undefined,
            s => deps.data.release(cfg.accountId, res.leaseToken, { signal: s, timeoutMs: retry.callTimeoutMs })).catch(() => undefined)
          ownershipLost = true
          deps.events.trace({ type: 'ownership_lost', via: 'claim_extra', targetRunId: claim.targetRunId })
          stopped = { stop: true, reason: 'ownership_lost' }
          return asStop(stopped)
        }
        deps.events.trace({ type: 'claim_extra', targetRunId: claim.targetRunId, inputDataIds: wanted, targetRunIds: items.map(i => i.targetRunId) })
        return { items }
      },
      beginExtraMilestone: async (targetRunId, step) => {
        if (stopped) return asStop(stopped)
        const extra = extras.get(targetRunId)
        if (!extra || extra.done) return { refused: 'extra_unknown' }
        if (unit.signal.aborted) return { refused: 'cancelled' }
        const mark = await callUntilAvailable('mark_sending',
          opts => deps.data.markSending(targetRunId, extra.claim.leaseToken, step.actionCode, step.key, opts), deps.clock, retry, unit.signal, outage)
        if (mark.ok) { extra.marks.set(step.key, step); return 'ok' }
        if (mark.reason === 'ownership_lost') {
          ownershipLost = true
          deps.events.trace({ type: 'ownership_lost', via: 'mark_sending_extra', reason: mark.reason, step: step.key })
          stopped = { stop: true, reason: 'ownership_lost' }
          return asStop(stopped)
        }
        deps.events.trace({ type: 'mark_refused', reason: mark.reason, targetRunId, step: step.key })
        return { refused: mark.reason }
      },
      reportExtra: async (targetRunId, step, raw, options = {}) => {
        if (stopped) return asStop(stopped)
        const extra = extras.get(targetRunId)
        if (!extra || extra.done) return { stop: true, reason: 'report_rejected', detail: { reason: 'extra_unknown', targetRunId } }
        const outcome = toReport(extra.claim, step, raw)
        const res = await send(extra.claim, [outcome], true)
        if (res === null) {
          if (!ownershipLost) return { stop: true, reason: 'cancelled' }
          stopped = { stop: true, reason: 'ownership_lost' }
          return asStop(stopped)
        }
        if (!res.ok) return { stop: true, reason: 'report_rejected', detail: { reason: res.reason, targetRunId } }
        extra.marks.delete(step.key)
        extra.done = res.target.done
        if (res.next === 'ownership_lost') { ownershipLost = true; stopped = { stop: true, reason: 'ownership_lost' }; return asStop(stopped) }
        if (!options.quiet) handleResponse(extra.claim, res, step.quietOk ? new Set([outcome.resultKey]) : undefined)
        return res
      },
      progress,
      trace: event => deps.events.trace({ ...event, targetRunId: claim.targetRunId })
    }

    let crashed: unknown = null
    let skippedNote: string | null = null
    try {
      const end = await workflow.runTarget(api)
      if ('stop' in end && !stopped) stopped = end
      if ('done' in end) skippedNote = end.skippedNote ?? null
    } catch (err) {
      // Lỗi của nơi chạy (không phải của block: block lỗi đã thành kết quả có mã): không để data treo, chốt bên dưới.
      crashed = err
      deps.events.trace({ type: 'workflow_target_failed', targetRunId: claim.targetRunId, error: errorMessage(err) })
    }
    // Data nhận thêm chưa được nơi chạy báo: chốt trước data chính (nhả lease cần mọi lượt data đã đóng).
    if (extras.size > 0 && !ownershipLost) await closeExtras()
    if (stopped && (stopped.reason === 'ownership_lost' || ownershipLost)) return { stop: true, reason: 'ownership_lost' }
    if (closed) {
      const end = afterTarget(claim, await withRevisedNote(claim, closed, workflow), skippedNote)
      return stopped && !end.stop ? stopped : end
    }
    if (stopped && stopped.reason === 'report_rejected') return stopped
    // Nếu bị ngắt khi báo mốc cuối, nhật ký sẽ gửi bù chính kết quả đó. Không báo đè cùng resultKey
    // bằng “không rõ đã gửi”, hoặc chốt data bằng một kết quả “đã dừng” trước khi gửi bù.
    if (finalReportStarted) {
      if (crashed) throw crashed
      return stopped ?? { stop: true, reason: 'error', detail: { error: 'final_report_incomplete' } }
    }

    // DB chưa chốt data: chốt ở đây. Mốc đã ghi dấu mà chưa có kết quả thì không rõ đã gửi chưa (block bị ngắt giữa chừng, cửa sổ ẩn chết,
    // nơi chạy lỗi): báo "không rõ kết quả", data đóng, không gửi lại. Chưa có mốc nào: dừng giữa chừng thì "đã dừng" (về hàng đợi),
    // lỗi nơi chạy thì lỗi trước khi gửi, chạy hết mà không có kết quả thì no_outcome (không "thành công giả").
    // Bị dừng từ ngoài (tạm dừng, thoát app, đăng xuất) hay tự dừng: tính một lần (shouldStopAfterTarget của nơi chạy có thể đổi giữa hai lần gọi).
    const interrupted = unit.signal.aborted || stopAfterTarget !== null || (cfg.shouldStopAfterTarget?.() ?? false) || stopped !== null
    const outcomes: ReportOutcome[] = []
    for (const step of openMarks.values()) {
      outcomes.push(toReport(claim, step, { ok: false, phase: 'in_flight',
        signal: { kind: 'engine', code: 'interrupted_while_sending', errorCode: 'err_engine_interrupted_while_sending',
          ...(crashed ? { message: errorMessage(crashed) } : {}) } }))
    }
    if (outcomes.length === 0 && reported === 0) {
      outcomes.push(toReport(claim, fallbackStep(crashed ? '__workflow' : interrupted ? '__stopped' : '__no_outcome'),
        crashed ? stepFailure(crashed, false)
          : interrupted ? { ok: false, phase: 'before_send', signal: { kind: 'engine', code: 'cancelled', errorCode: 'err_engine_cancelled' } }
            : { ok: false, phase: 'before_send', signal: { kind: 'engine', code: 'no_outcome', errorCode: 'err_engine_no_outcome' } }))
    }
    const res = handleResponse(claim, await send(claim, outcomes, true))
    if (!('ok' in res)) return res
    const end = afterTarget(claim, await withRevisedNote(claim, res, workflow), skippedNote)
    if (stopped && !end.stop) return stopped
    // Dừng từ ngoài trước khi gửi gì: DB trả end_unit cho kết quả "đã dừng"; lý do kết thúc của lượt là đã dừng (như runTargetSteps).
    if (interrupted && !stopped && end.stop && end.reason === 'end_unit') return { stop: true, reason: unit.signal.aborted ? 'cancelled' : 'stopped' }
    return end
  }

  const runWorkflowTargetWithCleanup = async (claim: Claimed, workflow: WorkflowUnitConfig): Promise<TargetEnd> => {
    pausedByPolicy = false
    try {
      return await runWorkflowTarget(claim, workflow)
    } finally {
      const onTargetEnd = cfg.onTargetEnd
      if (onTargetEnd) {
        // Như runTarget: dọn tài nguyên giữ theo data cả khi lượt đang dừng. Lượt theo lịch không có data: inputDataId = 0.
        try {
          await withDeadline('on_target_end', retry.callTimeoutMs, new AbortController().signal,
            s => onTargetEnd({ targetRunId: claim.targetRunId, inputDataId: Number(claim.target.id ?? 0) }, s))
        } catch (err) {
          deps.events.trace({ type: 'on_target_end_failed', targetRunId: claim.targetRunId, error: errorMessage(err) })
        }
      }
    }
  }

  try {
    const flushed = await reporter.flush(unit.signal)
    if (flushed.sent || flushed.rejected) deps.events.trace({ type: 'journal_flushed', ...flushed })

    for (;;) {
      if (unit.signal.aborted) return await finish(ownershipLost ? 'ownership_lost' : 'cancelled')
      if (stopAfterTarget) { printControlStop(); return await finish(stopAfterTarget) }
      if (cfg.shouldStopAfterTarget?.()) return await finish('stopped')
      if (cfg.maxTargets && targets >= cfg.maxTargets) return await finish('max_targets')
      if (paceMs > 0) {
        const delay = paceMs
        paceMs = 0
        // Gửi dạng chia sẻ: Desktop nghỉ giữa hai lô không in dòng nào.
        if (!cfg.batch) deps.events.progress(paceProgress(cfg.campaignId, Math.round(delay / 1000)))
        // Như sleepBetweenTargets của Desktop: yêu cầu tạm dừng / dừng trong lúc nghỉ có hiệu lực ngay (kiểm mỗi 500 ms),
        // không chạy thêm data nào. Nơi chạy không khai shouldStopAfterTarget thì nghỉ một lần (dừng từ heartbeat kiểm sau nghỉ).
        if (cfg.shouldStopAfterTarget) {
          let left = delay
          while (left > 0 && !unit.signal.aborted && !stopAfterTarget && !cfg.shouldStopAfterTarget()) {
            const chunk = Math.min(left, 500)
            if (!(await deps.clock.sleep(chunk, unit.signal))) break
            left -= chunk
          }
          cutPaceMs = left > 0 ? left : 0
        } else {
          await deps.clock.sleep(delay, unit.signal)
        }
        continue
      }

      cutPaceMs = 0
      const claimCtx: ClaimContext = {
        staffId: cfg.staffId, accountId: cfg.accountId, campaignId: cfg.campaignId, runnerId: cfg.runnerId,
        runtimeTarget: cfg.runtimeTarget, leaseToken, actions: cfg.actions, ...(cfg.requireAny?.length ? { requireAny: cfg.requireAny } : {}),
        // V666: lõi này chạy được cấu hình loại trừ mới (DB tạm dừng chiến dịch có cấu hình mới khi lõi cũ nhận lượt).
        sendExclusionRunner: SEND_EXCLUSION_RUNNER_VERSION,
        ...(cfg.workflow?.slotMode ? { mode: 'campaign_slot' as const } : {}),
        // V564: lượt workflow chưa nhận data nào (kể cả sau cooldown_scan đã cấp lease): DB trả shuffle.count cho dòng 🔀.
        ...(cfg.workflow && !started ? { unitStarted: false } : {})
      }
      const batch = cfg.batch
      const claim: ClaimResponse | BatchClaimResponse = batch
        ? await callUntilAvailable('claim_batch', opts => {
            if (!deps.data.claimBatch) throw new Error('Nơi chạy chưa hỗ trợ nhận cả lô (claim_batch_v1)')
            return deps.data.claimBatch({ ...claimCtx, maxTargets: batch.maxTargets }, opts)
          }, deps.clock, retry, unit.signal, outage)
        : await callUntilAvailable('claim', opts => deps.data.claimTarget(claimCtx, opts), deps.clock, retry, unit.signal, outage)
      if ('leaseToken' in claim && claim.leaseToken) leaseToken = claim.leaseToken
      // Chống gửi lặp N ngày: data đã gửi gần đây bị tạm dừng ngay trong claim (trước "▶️ Xử lý", không nghỉ), như Desktop.
      const cooldownPaused = 'cooldownPaused' in claim && Array.isArray(claim.cooldownPaused) ? claim.cooldownPaused : []
      for (const entry of cooldownPaused) deps.events.progress(cooldownPauseProgress(cfg.campaignId, cfg.actionId, entry))
      if (claim.status === 'cooldown_scan') continue
      // Như Desktop: "🚀 Bắt đầu chiến dịch" chỉ khi thật sự nhận được data để chạy.
      if (claim.status === 'claimed') {
        markStarted()
        markShuffled('shuffle' in claim ? claim.shuffle : undefined)
      }
      if (claim.status !== 'claimed') {
        if (claim.status === 'gate_unavailable') {
          // Như Desktop: "⚠️ Không thể kiểm tra giới hạn gửi/đăng lặp; …"; chỉ in khi câu chờ đổi (ghi chú chiến dịch).
          const note = claim.note?.trim()
          if (note && String(cfg.campaignNote ?? '').trim() !== note) deps.events.progress(campaignNoteProgress(cfg.campaignId, note))
        }
        if (claim.status === 'wait') {
          deps.events.trace({ type: 'claim_wait', wait: claim.wait })
          const note = claim.wait.note?.trim()
          if (note && String(cfg.campaignNote ?? '').replace(/^⏳ /, '').trim() !== note) {
            deps.events.progress(campaignWaitProgress(cfg.campaignId, note))
          }
        }
        let finished: Record<string, unknown> | undefined
        const heldToken = leaseToken
        let noTargetNote: string | null = null
        const prepareTargets = cfg.prepareTargets
        if (claim.status === 'no_target' && prepareTargets && heldToken && !prepared && targets === 0 && !unit.signal.aborted) {
          // Lấy data đầu lượt (Desktop: trước vòng data của executeCampaignV2), một lần mỗi lượt, khi lượt chưa chạy data nào.
          prepared = true
          startHeartbeat()
          let prep: PrepareTargetsResult
          try {
            prep = await prepareTargets({ leaseToken: heldToken, signal: unit.signal, hasTargets: claim.hasTargets ?? true,
              sleep: (ms, s) => deps.clock.sleep(ms, s ?? unit.signal),
              progress: (text, level = 'info') => deps.events.progress({ campaignId: cfg.campaignId, inputDataId: null, text,
                code: /\(([A-Z]{1,4}[0-9]{2,4})\)\s*$/.exec(text)?.[1] ?? null, level }),
              trace: event => deps.events.trace(event), markStarted })
          } catch (err) {
            if (err instanceof CancelledError || unit.signal.aborted) return await finish(ownershipLost ? 'ownership_lost' : 'cancelled')
            deps.events.trace({ type: 'prepare_targets_failed', error: errorMessage(err) })
            return await finish('error', { error: errorMessage(err) })
          }
          if (prep.kind === 'retry') continue
          if (prep.kind === 'end') return await finish(prep.reason, prep.detail)
          noTargetNote = prep.note ?? null
        }
        const onNoTarget = cfg.onNoTarget
        if (claim.status === 'no_target' && onNoTarget && heldToken && !unit.signal.aborted) {
          // Còn giữ lease: host kết thúc / hẹn lại chiến dịch trước khi nhả.
          const info = { leaseToken: heldToken, nextSchedule: claim.nextSchedule, runningTargets: claim.runningTargets,
            hasTargets: claim.hasTargets ?? true, dueTried: Number(claim.dueTried ?? 0), dataGroup: claim.dataGroup === true,
            ...(noTargetNote ? { note: noTargetNote } : {}) }
          try {
            finished = await withDeadline('on_no_target', retry.callTimeoutMs, unit.signal, s => onNoTarget(info, s))
            const done = finished ? finishProgress(cfg.campaignId, cfg.campaignName, finished, cfg.runtimeTarget, formatDateTime) : null
            // Kết thúc lượt mà chiến dịch vẫn chờ với cùng ghi chú (ví dụ bạn bè tự lấy data nhưng chưa có data): không in lại mỗi
            // lần quét, như câu chờ của claim.
            const unchangedNote = finished?.reason === 'friend_auto_no_data'
              && String(cfg.campaignNote ?? '').trim() === 'Chiến dịch đã lấy data bạn bè Zalo một lần nhưng chưa có data để chạy'
            if (done && !unchangedNote) deps.events.progress(done)
          } catch (err) {
            deps.events.trace({ type: 'on_no_target_failed', error: errorMessage(err) })
          }
        }
        // Câu dừng như Desktop/VPS, chỉ khi lượt đã chạy data (nhận lượt ngay lúc vượt mốc thì không có gì để báo).
        if (started && claim.status === 'daily_boundary') deps.events.progress(dailyBoundaryProgress(cfg.campaignId, claim.stopTime))
        // Như finalizeDataGroupCampaignAtHardEnd: chỉ in khi hàm kết thúc Nhóm data đã hoàn thành chiến dịch.
        if (claim.status === 'data_group_hard_end' && claim.finalize?.completed === true) {
          deps.events.progress({ campaignId: cfg.campaignId, inputDataId: null, text: '⏹ Chiến dịch đã hết thời hạn nhận và chạy data mới', code: null, level: 'info' })
        }
        if (claim.status === 'campaign_paused') { controlStop ??= { kind: 'campaign_paused' }; printControlStop() }
        if (claim.status === 'account_paused' || claim.status === 'account_logged_out') {
          controlStop ??= { kind: 'account', reason: claim.status === 'account_logged_out' ? 'logged_out' : 'paused',
            status: claim.status === 'account_paused' ? claim.accountStatus ?? null : null }
          printControlStop()
        }
        return await finish(claim.status, { claim, ...(finished ? { finished } : {}) })
      }

      startHeartbeat()
      if ('items' in claim) {
        // Gửi dạng chia sẻ: chạy cả lô (claim_batch_v1 chỉ trả items khi nơi chạy gọi chế độ lô).
        if (!batch) return await finish('error', { error: 'batch_claim_without_batch_config' })
        const end = await runBatch(claim, batch)
        if (end.stop) {
          if (!unit.signal.aborted && (end.reason === 'stop_account' || end.reason === 'campaign_paused')) printControlStop()
          return await finish(unit.signal.aborted && !ownershipLost ? 'cancelled' : end.reason, end.detail)
        }
        paceMs = end.paceMs
        continue
      }
      if (!validated) {
        validated = true
        const issue = (await cfg.validateCampaign?.())?.find(item => item.scope === 'campaign')
        if (issue) {
          deps.events.progress(configIssueProgress(cfg.campaignId, issue))
          // Loại không có thao tác (tìm data, newsfeed chỉ lướt): kết quả không gắn thao tác, ghi tên workflow.resultName; chế độ workflow
          // thiếu cả thao tác lẫn tên vẫn chốt được lượt bằng tên chung (như runWorkflowTarget), không để lượt mở.
          const resultName = cfg.workflow?.resultName ?? (cfg.workflow && !cfg.actions[0]?.code ? 'Chạy chiến dịch' : undefined)
          const action = cfg.actions[0]?.code ?? (resultName ? '' : 'unknown')
          const res = handleResponse(claim, await send(claim, [toReport(claim, { key: '__config', actionCode: action,
            ...(!action && resultName ? { actionName: resultName } : {}) },
            { ok: false, phase: 'before_send', signal: { kind: 'engine', code: issue.publicCode, errorCode: issue.errorCode, message: issue.message } })], true))
          if (!('ok' in res)) return await finish(res.stop ? res.reason : 'error', res.stop ? res.detail : undefined)
          afterTarget(claim, res)
          return await finish('config_invalid', { issue })
        }
      }

      targets++
      const end = cfg.workflow ? await runWorkflowTargetWithCleanup(claim, cfg.workflow) : await runTarget(claim)
      // Bị dừng từ ngoài thì lý do kết thúc là "đã dừng", dù DB chỉ thị end_unit cho data đang dở.
      if (end.stop) {
        if (!unit.signal.aborted && (end.reason === 'stop_account' || end.reason === 'campaign_paused')) printControlStop()
        return await finish(unit.signal.aborted && !ownershipLost ? 'cancelled' : end.reason, end.detail)
      }
      paceMs = end.paceMs
    }
  } catch (err) {
    if (err instanceof CancelledError) return await finish(ownershipLost ? 'ownership_lost' : 'cancelled')
    deps.events.trace({ type: 'unit_error', error: errorMessage(err) })
    return await finish('error', { error: errorMessage(err) })
  } finally {
    heartbeatStop.abort()
    signal.removeEventListener('abort', onParentAbort)
  }
}
