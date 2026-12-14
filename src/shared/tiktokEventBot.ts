// Bot sự kiện TikTok (tự trả lời comment mới trên video của tài khoản): hợp đồng dùng chung giữa API Web, trang Web và Desktop.
// Đặc tả: akaAgent docs/TIKTOK_EVENT_BOT_TECH.md. Bản này là gốc; WebApp packages/control-api/src/tiktokEventBot.ts chép NGUYÊN VĂN.
// File này không import gì để chép được sang mọi nơi. Câu cho khách anh duyệt từng câu (docs/TIKTOK_COMMENT_REPLY_BOT_PLAN.md mục 8).

export const TIKTOK_EVENT_BOT_JOB_STATUSES = ['pending', 'sending', 'sent', 'skipped', 'expired', 'failed', 'unknown'] as const;
export type TiktokEventBotJobStatus = (typeof TIKTOK_EVENT_BOT_JOB_STATUSES)[number];

export const TIKTOK_EVENT_BOT_LIMITS = {
  rulesPerAccount: 50,
  conditionsPerRule: 10,
  keywordsPerCondition: 50,
  keywordMaxChars: 100,
  messageMaxChars: 2000,
  nameMaxChars: 80,
  exclusionsPerAccount: 5000,
  delayMaxSeconds: 600,
  minGapMaxMinutes: 60 * 24 * 30,
  logMaxDays: 90,
  /** Comment cũ hơn chừng này (giờ) không trả lời nữa, kể cả khi app vừa mở lại (anh chốt 14/12/2026: trả lời bù trong 24 giờ). */
  catchUpHours: 24,
  /** Comment máy gửi lên DB mỗi lần. */
  commentsPerScan: 200,
} as const;

export const TIKTOK_EVENT_BOT_DEFAULTS = {
  delay: { minSeconds: 20, maxSeconds: 60 },
  minGapMinutes: 720,
  /** Nghỉ ít nhất giữa hai câu trả lời của cùng tài khoản (giây). */
  replyGapSeconds: 30,
  /** Máy đọc trang TikTok Studio → Bình luận mỗi chừng này giây. */
  scanSeconds: 180,
} as const;

export type TiktokEventBotDelay = { minSeconds: number; maxSeconds: number };

export type TiktokEventBotConfig = {
  defaultReply: { enabled: boolean; message: string };
  delay: TiktokEventBotDelay;
  minGapMinutes: number;
};

export type TiktokKeywordJoin = 'and' | 'or';
export type TiktokKeywordOperator = 'contains' | 'not_contains';
export type TiktokKeywordQuantifier = 'any' | 'all';

/** Cùng khuôn KeywordCondition của Bot từ khoá (src/shared/keywordBotMatch.ts) để dùng chung bộ so khớp. */
export type TiktokKeywordCondition = {
  join: TiktokKeywordJoin;
  field: 'message';
  operator: TiktokKeywordOperator;
  quantifier: TiktokKeywordQuantifier;
  keywords: string[];
};

export type TiktokEventBotRule = {
  id?: number;
  name: string;
  enabled: boolean;
  position: number;
  conditions: TiktokKeywordCondition[];
  matchWholeWord: boolean;
  matchIgnoreAccents: boolean;
  message: string;
  revision?: number;
};

export type TiktokEventBotSettings = {
  enabled: boolean;
  config: TiktokEventBotConfig;
  revision: number;
  defaultRevision: number;
  enabledAt: string | null;
  pausedUntil: string | null;
  pauseCode: string | null;
  pauseReason: string | null;
  lastScanAt: string | null;
  lastClaimAt: string | null;
  updatedAt: string | null;
};

export type TiktokEventBotAccountRow = {
  accountId: number;
  name: string;
  avatarUrl: string | null;
  username: string | null;
  loginStatus: string;
  botEnabled: boolean;
  ruleCount: number;
  defaultEnabled: boolean;
  pausedUntil: string | null;
  pauseCode: string | null;
  lastScanAt: string | null;
  lastClaimAt: string | null;
};

export type TiktokEventBotExclusion = {
  id: number;
  kind: 'uid' | 'username';
  value: string;
  name: string | null;
  source: 'manual' | 'log';
  createdAt: string;
};

export type TiktokEventBotDesktopPresence = {
  online: boolean;
  lastSeenAt: string | null;
  appVersion: string | null;
  /** Ảnh chụp bộ chạy có khối `tiktokEventBot` (app đã có Bot sự kiện TikTok). null = không biết. */
  supportsTiktokEventBot: boolean | null;
};

export type TiktokEventBotDetail = {
  account: TiktokEventBotAccountRow;
  settings: TiktokEventBotSettings;
  rules: TiktokEventBotRule[];
  exclusions: TiktokEventBotExclusion[];
  desktop?: TiktokEventBotDesktopPresence | null;
  /** Chỉ có trong kết quả `save` / `stop`: số việc đang chờ vừa bị đóng. */
  closedJobs?: number;
};

export type TiktokEventBotSaveRequest = {
  accountId: number;
  revision: number;
  enabled: boolean;
  config: TiktokEventBotConfig;
  rules: TiktokEventBotRule[];
};

export type TiktokEventBotJobRow = {
  id: number;
  ruleId: number | null;
  ruleName: string | null;
  videoId: string | null;
  commentId: string | null;
  commentText: string | null;
  recipientName: string | null;
  recipientUid: string | null;
  recipientUsername: string | null;
  status: TiktokEventBotJobStatus;
  reasonCode: string | null;
  errorCode: string | null;
  replyStatus: number | null;
  sendAfter: string | null;
  sentAt: string | null;
  createdAt: string;
};

export type TiktokEventBotJobDetail = TiktokEventBotJobRow & {
  ruleRevision: number | null;
  messageTemplate: string | null;
  errorMessage: string | null;
  commentAt: string | null;
  expiresAt: string | null;
  claimedBy: string | null;
  replyId: string | null;
};

export type TiktokEventBotLogPage = { items: TiktokEventBotJobRow[]; nextBefore: number | null };

export type TiktokEventBotReport = {
  totals: { matched: number; sent: number; skipped: number; expired: number; failed: number; unknown: number; hidden: number };
  byDay: Array<{ date: string; sent: number; skipped: number; expired: number; failed: number }>;
  byRule: Array<{ ruleId: number | null; name: string; matched: number; sent: number }>;
  byReason: Array<{ code: string; count: number }>;
};

export const TIKTOK_EVENT_BOT_CONTROL_ACTIONS = [
  'access', 'accounts', 'get', 'save', 'stop', 'exclusion_add', 'exclusion_remove', 'log', 'log_detail', 'report',
] as const;
export type TiktokEventBotControlAction = (typeof TIKTOK_EVENT_BOT_CONTROL_ACTIONS)[number];

export type TiktokEventBotAccess = { enabled: boolean };

// ── Câu cho khách ─────────────────────────────────────────────────────────────────────────────────────────────

export const TIKTOK_EVENT_BOT_STATUS_LABELS: Record<TiktokEventBotJobStatus, string> = {
  pending: 'Chờ trả lời',
  sending: 'Đang trả lời',
  sent: 'Đã trả lời',
  skipped: 'Bỏ qua',
  expired: 'Hết hạn',
  failed: 'Không trả lời được',
  unknown: 'Chưa rõ kết quả',
};

/** Lý do bot không trả lời (reason_code của việc). */
export const TIKTOK_EVENT_BOT_REASON_LABELS: Record<string, string> = {
  excluded: 'Người này nằm trong danh sách loại trừ',
  min_gap: 'Bot vừa trả lời người này',
  no_match: 'Comment không khớp quy tắc nào, câu trả lời chung đang tắt',
  rule_changed: 'Quy tắc đã được sửa sau lúc có comment',
  rule_off: 'Quy tắc đã tắt',
  bot_off: 'Bot đã tắt',
  expired: 'Quá 24 giờ kể từ lúc khách comment (app hoặc máy đang tắt)',
  comment_gone: 'Comment đã bị xoá hoặc ẩn',
  already_replied: 'Comment đã có câu trả lời của bạn',
  hidden: 'TikTok ẩn câu trả lời, người khác không thấy',
  challenge: 'TikTok yêu cầu xác minh tài khoản',
  login_required: 'Tài khoản TikTok chưa đăng nhập trong app',
  restricted: 'TikTok đang hạn chế bình luận của tài khoản',
  rejected: 'TikTok không nhận câu trả lời',
  no_reply_id: 'Đã bấm gửi nhưng TikTok không trả kết quả, bot không gửi lại',
  runner_lost: 'App dừng giữa lúc trả lời, không rõ đã gửi chưa',
  send_error: 'Trả lời không thành công',
};

export function tiktokEventBotReasonLabel(code: string | null | undefined): string {
  if (!code) return '';
  return TIKTOK_EVENT_BOT_REASON_LABELS[code] ?? TIKTOK_EVENT_BOT_REASON_LABELS.send_error;
}

/** Bot tự tạm dừng (phút) theo mã máy báo. Giữ khớp với aka_agent_desktop_tiktok_event_bot_report_v1. */
export const TIKTOK_EVENT_BOT_PAUSE_MINUTES: Record<string, number> = {
  challenge: 60,
  login_required: 30,
  restricted: 24 * 60,
  // Anh chốt 14/12/2026: 6 giờ (trước 24 giờ), V792.
  hidden: 6 * 60,
};

/** Số lần liền TikTok ẩn câu trả lời thì bot tạm dừng (anh duyệt 14/12/2026: 3 lần, nghỉ 6 giờ). */
export const TIKTOK_EVENT_BOT_HIDDEN_STREAK = 3;

export const TIKTOK_EVENT_BOT_PAUSE_LABELS: Record<string, string> = {
  challenge: 'TikTok yêu cầu xác minh tài khoản. Mở tài khoản trong tab Trình duyệt của app để xác minh.',
  login_required: 'Tài khoản TikTok chưa đăng nhập trong app.',
  restricted: 'TikTok đang hạn chế bình luận của tài khoản.',
  hidden: 'TikTok ẩn 3 câu trả lời liền của bot.',
};

export const TIKTOK_EVENT_BOT_ERROR_MESSAGES: Record<string, string> = {
  tiktok_event_bot_not_ready: 'Tính năng Bot sự kiện TikTok đang được cập nhật. Vui lòng thử lại sau.',
  not_enabled: 'Bot sự kiện chưa mở cho tài khoản của bạn.',
  tiktok_off: 'Tổ chức của bạn chưa bật TikTok.',
  invalid_request: 'Yêu cầu không hợp lệ. Vui lòng tải lại trang rồi thử lại.',
  unknown_action: 'Yêu cầu không hợp lệ. Vui lòng tải lại trang rồi thử lại.',
  account_not_found: 'Không tìm thấy tài khoản TikTok này hoặc tài khoản không thuộc bạn.',
  revision_conflict: 'Cài đặt bot đã được sửa ở nơi khác. Tải lại để xem bản mới nhất rồi sửa tiếp.',
  rule_invalid: 'Có quy tắc chưa hợp lệ. Vui lòng kiểm tra lại.',
  rule_not_found: 'Quy tắc đã bị xoá ở nơi khác. Tải lại để xem bản mới nhất.',
  config_invalid: 'Cài đặt chung chưa hợp lệ. Vui lòng kiểm tra lại.',
  exclusion_invalid: 'UID hoặc tên người dùng TikTok không hợp lệ.',
  exclusion_limit: `Mỗi tài khoản tối đa ${TIKTOK_EVENT_BOT_LIMITS.exclusionsPerAccount} người trong danh sách loại trừ.`,
  job_not_found: 'Không tìm thấy dòng nhật ký này.',
  tiktok_event_bot_invalid: 'Yêu cầu không hợp lệ. Vui lòng tải lại trang rồi thử lại.',
  tiktok_event_bot_busy: 'Hệ thống đang bận. Vui lòng thử lại sau ít giây.',
  tiktok_event_bot_timeout: 'Xử lý quá thời gian. Vui lòng thử lại.',
  tiktok_event_bot_failed: 'Không xử lý được yêu cầu Bot sự kiện TikTok. Vui lòng thử lại sau.',
};

export function tiktokEventBotErrorMessage(code: string | null | undefined): string {
  return (code && TIKTOK_EVENT_BOT_ERROR_MESSAGES[code]) || TIKTOK_EVENT_BOT_ERROR_MESSAGES.tiktok_event_bot_failed;
}

// ── Kiểm trước khi lưu (API Web và DB kiểm lại cùng luật) ──────────────────────────────────────────────────────

export type TiktokEventBotIssue = { index: number; field: string; message: string };

function checkMessage(index: number, field: string, message: unknown, out: TiktokEventBotIssue[]): void {
  const text = String(message ?? '');
  if (!text.trim()) { out.push({ index, field, message: 'Nhập nội dung trả lời' }); return; }
  if (text.length > TIKTOK_EVENT_BOT_LIMITS.messageMaxChars) {
    out.push({ index, field, message: `Nội dung tối đa ${TIKTOK_EVENT_BOT_LIMITS.messageMaxChars} ký tự` });
  }
  if (/#\{\s*INPUT_/i.test(text)) out.push({ index, field, message: 'Bot không điền được biến cột file (#{INPUT_…})' });
}

export function validateTiktokEventBotConfig(config: TiktokEventBotConfig): TiktokEventBotIssue[] {
  const out: TiktokEventBotIssue[] = [];
  if (!config || typeof config !== 'object') return [{ index: -1, field: 'config', message: 'Cài đặt chung không hợp lệ' }];
  if (typeof config.defaultReply?.enabled !== 'boolean') out.push({ index: -1, field: 'defaultReply', message: 'Cài đặt câu trả lời chung không hợp lệ' });
  if (config.defaultReply?.enabled) checkMessage(-1, 'defaultReply', config.defaultReply.message, out);
  else if (String(config.defaultReply?.message ?? '').length > TIKTOK_EVENT_BOT_LIMITS.messageMaxChars) {
    out.push({ index: -1, field: 'defaultReply', message: `Nội dung tối đa ${TIKTOK_EVENT_BOT_LIMITS.messageMaxChars} ký tự` });
  }
  const min = Number(config.delay?.minSeconds);
  const max = Number(config.delay?.maxSeconds);
  if (!Number.isInteger(min) || !Number.isInteger(max) || min < 0 || max < min || max > TIKTOK_EVENT_BOT_LIMITS.delayMaxSeconds) {
    out.push({ index: -1, field: 'delay', message: `Thời gian chờ phải từ 0 đến ${TIKTOK_EVENT_BOT_LIMITS.delayMaxSeconds} giây, số đầu không lớn hơn số sau` });
  }
  const gap = Number(config.minGapMinutes);
  if (!Number.isInteger(gap) || gap < 0 || gap > TIKTOK_EVENT_BOT_LIMITS.minGapMaxMinutes) {
    out.push({ index: -1, field: 'minGapMinutes', message: 'Khoảng cách tối thiểu không hợp lệ' });
  }
  return out;
}

export function validateTiktokEventBotRule(rule: TiktokEventBotRule, index: number): TiktokEventBotIssue[] {
  const out: TiktokEventBotIssue[] = [];
  if (!rule || typeof rule !== 'object') return [{ index, field: 'rule', message: 'Quy tắc không hợp lệ' }];
  if (String(rule.name ?? '').length > TIKTOK_EVENT_BOT_LIMITS.nameMaxChars) {
    out.push({ index, field: 'name', message: `Tên tối đa ${TIKTOK_EVENT_BOT_LIMITS.nameMaxChars} ký tự` });
  }
  const conditions = Array.isArray(rule.conditions) ? rule.conditions : [];
  if (conditions.length === 0 || conditions.length > TIKTOK_EVENT_BOT_LIMITS.conditionsPerRule) {
    out.push({ index, field: 'conditions', message: `Mỗi quy tắc có từ 1 đến ${TIKTOK_EVENT_BOT_LIMITS.conditionsPerRule} điều kiện` });
  }
  let keywordTotal = 0;
  let hasContains = false;
  conditions.forEach((condition, position) => {
    const keywords = Array.isArray(condition?.keywords) ? condition.keywords : [];
    const bad = condition?.field !== 'message' || !['contains', 'not_contains'].includes(condition?.operator)
      || !['any', 'all'].includes(condition?.quantifier) || (position > 0 && !['and', 'or'].includes(condition?.join))
      || keywords.length > TIKTOK_EVENT_BOT_LIMITS.keywordsPerCondition
      || keywords.some(keyword => typeof keyword !== 'string' || !keyword.trim() || keyword.length > TIKTOK_EVENT_BOT_LIMITS.keywordMaxChars);
    if (bad) out.push({ index, field: 'conditions', message: `Điều kiện ${position + 1} chưa hợp lệ` });
    keywordTotal += keywords.length;
    if (condition?.operator === 'contains' && keywords.length > 0) hasContains = true;
  });
  if (conditions.length > 0 && keywordTotal === 0) out.push({ index, field: 'conditions', message: 'Nhập ít nhất một từ khoá' });
  else if (conditions.length > 0 && !hasContains) out.push({ index, field: 'conditions', message: 'Cần ít nhất một điều kiện "Chứa"' });
  if (typeof rule.matchWholeWord !== 'boolean' || typeof rule.matchIgnoreAccents !== 'boolean') {
    out.push({ index, field: 'match', message: 'Cách so từ khoá không hợp lệ' });
  }
  checkMessage(index, 'message', rule.message, out);
  return out;
}

export function validateTiktokEventBotSave(request: Pick<TiktokEventBotSaveRequest, 'config' | 'rules'>): TiktokEventBotIssue[] {
  const out = validateTiktokEventBotConfig(request.config);
  const rules = Array.isArray(request.rules) ? request.rules : [];
  if (rules.length > TIKTOK_EVENT_BOT_LIMITS.rulesPerAccount) {
    out.push({ index: -1, field: 'rules', message: `Tối đa ${TIKTOK_EVENT_BOT_LIMITS.rulesPerAccount} quy tắc từ khoá` });
  }
  rules.forEach((rule, index) => out.push(...validateTiktokEventBotRule(rule, index)));
  return out;
}

/** Chuẩn hoá một dòng loại trừ: UID TikTok (chữ số) hoặc tên người dùng (@abc, link tiktok.com/@abc). */
export function parseTiktokEventBotExclusionInput(text: string): Array<{ kind: 'uid' | 'username'; value: string }> {
  const out: Array<{ kind: 'uid' | 'username'; value: string }> = [];
  const seen = new Set<string>();
  for (const raw of String(text ?? '').split(/[\n,;]+/)) {
    const v = raw.trim();
    if (!v) continue;
    const link = v.match(/tiktok\.com\/@([^/?#\s]+)/i);
    const name = (link ? link[1] : v).replace(/^@/, '').toLowerCase();
    const item = /^\d{5,25}$/.test(v) ? { kind: 'uid' as const, value: v }
      : /^[a-z0-9._]{2,24}$/.test(name) ? { kind: 'username' as const, value: name } : null;
    if (!item) continue;
    const key = item.kind + ':' + item.value;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(item);
  }
  return out;
}

// ── Desktop ↔ DB (mục 3 của TIKTOK_EVENT_BOT_TECH.md) ─────────────────────────────────────────────────────────

export type TiktokEventBotSyncRule = {
  id: number;
  revision: number;
  position: number;
  conditions: TiktokKeywordCondition[];
  matchWholeWord: boolean;
  matchIgnoreAccents: boolean;
};

export type TiktokEventBotSyncAccount = {
  accountId: number;
  revision: number;
  /** Comment tạo trước mốc này không trả lời (ISO). */
  since: string;
  pausedUntil: string | null;
  pauseCode: string | null;
  selfUsername: string | null;
  defaultReply: { enabled: boolean; revision: number };
  rules: TiktokEventBotSyncRule[];
};

export type TiktokEventBotSyncResult = {
  ok: true;
  enabled: boolean;
  pollSeconds: number;
  scanSeconds: number;
  accounts: TiktokEventBotSyncAccount[];
};

/** Một comment máy đọc ở Studio, đã so từ khoá (ruleId null = không khớp quy tắc nào). */
export type TiktokEventBotScannedComment = {
  commentId: string;
  videoId: string;
  uid: string;
  username: string | null;
  name: string | null;
  text: string;
  createTime: number;
  ruleId: number | null;
  ruleRevision: number | null;
};

export type TiktokEventBotClaimedJob = {
  jobId: number;
  claimToken: string;
  accountId: number;
  videoId: string;
  commentId: string;
  commentText: string | null;
  recipientUid: string | null;
  recipientUsername: string | null;
  recipientName: string | null;
  selfUsername: string | null;
  message: string;
};

export type TiktokEventBotClaimResult = {
  ok: true;
  enabled: boolean;
  pollSeconds: number;
  jobs: TiktokEventBotClaimedJob[];
  paused: Array<{ accountId: number; until: string; code: string | null }>;
};

/** Kết quả máy báo về (p_result của aka_agent_desktop_tiktok_event_bot_report_v1). */
export type TiktokEventBotReplyResult =
  | { status: 'sent'; replyId: string | null; commentStatus: number | null }
  | { status: 'skipped'; code: 'comment_gone' | 'already_replied'; errorMessage?: string }
  | { status: 'failed'; code: string; errorMessage: string }
  | { status: 'unknown'; code?: string; errorMessage: string };
