/**
 * Không gửi tin đến Zalo đã bị tài khoản chặn. Phương án: akaAgent docs/ZALO_BLOCKED_BY_ACCOUNT_EXCLUSION_PLAN.md; luật nằm ở DB
 * (akaAgent V729: aka_agent_control_campaign_blocked_check / aka_agent_campaign_blocked_check_v1). Module này chỉ lo: loại chiến dịch
 * áp dụng, đọc ô chọn trong extra_settings, chia lượt Zalo ID, đọc kết quả của DB, bỏ dòng trùng và câu cho khách.
 * Bản gốc: akaAgentWebApp packages/control-api/src/campaignBlockedTargets.ts. Desktop chép nguyên văn sang
 * src/shared/campaignBlockedTargets.ts (sửa ở WebApp trước rồi chép lại; bài kiểm so md5 hai bản).
 *
 * Không kiểm được (DB chưa có hàm, lỗi, hết giờ, công tắc `campaign.skip_blocked_by_account` = off) thì lưu như cũ, không lọc.
 * Nhắn tin bạn bè "toàn bộ" / "theo tag" không có danh sách lúc lưu: bộ chạy bỏ người bị chặn ở bước lấy danh sách bạn bè đầu lượt.
 * Nhắn tin theo SĐT (akaAgent V753 / V754, docs/ZALO_BLOCKED_BY_ACCOUNT_PHONE_PLAN.md; anh chốt 10/12/2026: không lọc lúc lưu, chỉ lúc
 * chạy): bộ chạy engine v2 bỏ người bị chặn trước bước Tìm SĐT (người app đã biết SĐT) và ngay sau khi tìm thấy.
 */
import { normalizeGuardUid } from './campaignUidAccountGuard.js'

export const BLOCKED_TARGETS_CONTROL_RPC = 'aka_agent_control_campaign_blocked_check'
export const BLOCKED_TARGETS_DESKTOP_RPC = 'aka_agent_campaign_blocked_check_v1'
/** Khoá trong extra_settings. Chưa có khoá = đang tích (anh chốt 07/12/2026: chiến dịch cũ mở ra sửa cũng tích sẵn). */
export const BLOCKED_TARGETS_SETTING_KEY = 'zaloSkipBlockedByAccount'
export const BLOCKED_TARGETS_MAX_UIDS_PER_CALL = 2000
export const BLOCKED_TARGETS_MAX_ACCOUNTS = 50
/** Hạn chờ cả lượt kiểm ở bên gọi (hàm DB tự dừng ở 15 giây). */
export const BLOCKED_TARGETS_DEADLINE_MS = 20_000

/** Loại chiến dịch lọc lúc lưu (cùng danh sách với private.aka_agent_blocked_target_action). */
export const BLOCKED_TARGETS_ACTIONS: readonly string[] = [
  'zalo_message_group_member',
  'zalo_message_friend',
  'zalo_message_remarketing_customer',
]
/** Loại chiến dịch chỉ lọc lúc chạy (lúc lưu chưa có Zalo ID): ô chọn hiện cả khi chạy bằng Nhóm data. */
export const BLOCKED_TARGETS_RUN_ACTIONS: readonly string[] = [
  'zalo_message_phone',
]

export const BLOCKED_TARGETS_LABEL = 'Không gửi tin đến Zalo đã bị tài khoản chặn'
export const BLOCKED_TARGETS_NOTE = 'Không gửi vì tài khoản đã chặn người này.'
export const BLOCKED_TARGETS_CHECK_FAILED = 'Chưa kiểm được người bị chặn. Chiến dịch vẫn lưu được nhưng lần lưu này chưa lọc.'
export const BLOCKED_TARGETS_AT_RUN = 'Danh sách bạn bè được lấy lúc bắt đầu chạy. Người tài khoản đã chặn sẽ được bỏ ở bước đó.'
/** Dòng dưới ô ở Nhắn tin theo SĐT (câu anh duyệt 10/12/2026). */
export const BLOCKED_TARGETS_AT_RUN_PHONE = 'Người tài khoản đã chặn sẽ được bỏ lúc chạy, trước khi tìm SĐT hoặc ngay sau khi tìm thấy.'

/** Loại chiến dịch có ô chọn (lọc lúc lưu hoặc chỉ lúc chạy). */
export function blockedTargetsHasOption(actionId: unknown): boolean {
  return typeof actionId === 'string' && (BLOCKED_TARGETS_ACTIONS.includes(actionId) || BLOCKED_TARGETS_RUN_ACTIONS.includes(actionId))
}

/**
 * Ô chọn hiện ở loại chiến dịch này không. Loại lọc lúc lưu: chạy bằng Nhóm data thì không (data không qua bước lưu của form). Loại chỉ
 * lọc lúc chạy: hiện cả khi chạy bằng Nhóm data.
 */
export function blockedTargetsVisible(actionId: unknown, dataTargetSourceMode?: unknown): boolean {
  if (typeof actionId === 'string' && BLOCKED_TARGETS_RUN_ACTIONS.includes(actionId)) return true
  if (typeof actionId !== 'string' || !BLOCKED_TARGETS_ACTIONS.includes(actionId)) return false
  const mode = typeof dataTargetSourceMode === 'string' && dataTargetSourceMode.trim() ? dataTargetSourceMode.trim() : 'direct'
  return mode === 'direct'
}

/** Nhắn tin bạn bè "toàn bộ" / "theo tag" (danh sách có lúc chạy) và loại chỉ lọc lúc chạy: không lọc lúc lưu. */
export function blockedTargetsAtRun(actionId: unknown, friendTargetMode: unknown): boolean {
  if (typeof actionId === 'string' && BLOCKED_TARGETS_RUN_ACTIONS.includes(actionId)) return true
  return actionId === 'zalo_message_friend' && (friendTargetMode === 'all_friends' || friendTargetMode === 'tagged_friends')
}

/** Dòng dưới ô khi chỉ lọc lúc chạy. */
export function blockedTargetsAtRunNote(actionId: unknown): string {
  return typeof actionId === 'string' && BLOCKED_TARGETS_RUN_ACTIONS.includes(actionId) ? BLOCKED_TARGETS_AT_RUN_PHONE : BLOCKED_TARGETS_AT_RUN
}

/** Ô đang tích: mọi giá trị trừ `false` (chưa có khoá = tích). */
export function blockedTargetsEnabled(extraSettings: unknown): boolean {
  if (!extraSettings || typeof extraSettings !== 'object' || Array.isArray(extraSettings)) return true
  return (extraSettings as Record<string, unknown>)[BLOCKED_TARGETS_SETTING_KEY] !== false
}

/** Có lọc lúc lưu không: loại áp dụng, data nhập thẳng, không phải bạn bè lấy lúc chạy, ô đang tích. */
export function blockedTargetsApplyOnSave(input: { actionId: unknown; dataTargetSourceMode?: unknown; extraSettings?: unknown }): boolean {
  if (!blockedTargetsVisible(input.actionId, input.dataTargetSourceMode)) return false
  const extra = input.extraSettings && typeof input.extraSettings === 'object' ? input.extraSettings as Record<string, unknown> : {}
  if (blockedTargetsAtRun(input.actionId, extra.zaloFriendTargetMode)) return false
  return blockedTargetsEnabled(extra)
}

/** Zalo ID khác nhau (đã chuẩn hoá như V679) của các dòng data, theo thứ tự gặp. */
export function collectBlockedCheckUids(rows: readonly { uid?: unknown }[]): string[] {
  const seen = new Set<string>()
  for (const row of rows) {
    const uid = normalizeGuardUid(row?.uid)
    if (uid) seen.add(uid)
  }
  return Array.from(seen)
}

export function chunkBlockedCheckUids(uids: readonly string[], size = BLOCKED_TARGETS_MAX_UIDS_PER_CALL): string[][] {
  const chunks: string[][] = []
  for (let offset = 0; offset < uids.length; offset += size) chunks.push(uids.slice(offset, offset + size))
  return chunks
}

export interface BlockedPerson {
  uid: string
  name: string
}

export interface BlockedAccountResult {
  accountId: number
  accountName: string
  /** Đã từng đọc danh sách bạn bè / hồ sơ có cờ chặn chưa. */
  known: boolean
  /** Số người tài khoản (và các tài khoản cùng nick) đang chặn. */
  blockedTotal: number
  /** Zalo ID trong danh sách gửi lên mà tài khoản đang chặn. */
  blockedUids: string[]
  blocked: BlockedPerson[]
}

export interface BlockedCampaignResult {
  campaignId: number
  skipEnabled: boolean
  checkedRows: number
  truncated: boolean
  /** Dòng data đang chờ trùng người bị chặn (hai dòng cùng người tính hai). */
  blockedRows: number
  account: BlockedAccountResult | null
}

const num = (value: unknown): number => {
  const parsed = Number(value)
  return Number.isFinite(parsed) ? parsed : 0
}
const str = (value: unknown): string => (typeof value === 'string' ? value : '')

function parseAccount(value: unknown): BlockedAccountResult | null {
  if (!value || typeof value !== 'object') return null
  const row = value as Record<string, unknown>
  const accountId = num(row.accountId)
  if (accountId <= 0) return null
  const blocked = Array.isArray(row.blocked) ? row.blocked : []
  return {
    accountId,
    accountName: str(row.accountName),
    known: row.known === true,
    blockedTotal: num(row.blockedTotal),
    blockedUids: Array.isArray(row.blockedUids) ? row.blockedUids.filter((uid): uid is string => typeof uid === 'string') : [],
    blocked: blocked.flatMap(item => {
      if (!item || typeof item !== 'object') return []
      const person = item as Record<string, unknown>
      const uid = str(person.uid)
      return uid ? [{ uid, name: str(person.name) }] : []
    }),
  }
}

/** Kết quả chế độ `uids`. Công tắc tắt (`enabled: false`) thì trả null: không lọc. */
export function parseBlockedUidsResult(data: unknown): BlockedAccountResult[] | null {
  if (!data || typeof data !== 'object') return null
  const row = data as Record<string, unknown>
  if (row.ok !== true || row.enabled === false) return null
  const accounts = Array.isArray(row.accounts) ? row.accounts : []
  return accounts.flatMap(item => {
    const parsed = parseAccount(item)
    return parsed ? [parsed] : []
  })
}

/** Kết quả chế độ `campaign`. Không áp dụng hoặc công tắc tắt thì trả null. */
export function parseBlockedCampaignResult(data: unknown): BlockedCampaignResult | null {
  if (!data || typeof data !== 'object') return null
  const row = data as Record<string, unknown>
  if (row.ok !== true || row.applies !== true || row.enabled === false) return null
  return {
    campaignId: num(row.campaignId),
    skipEnabled: row.skipEnabled !== false,
    checkedRows: num(row.checkedRows),
    truncated: row.truncated === true,
    blockedRows: num(row.blockedRows),
    account: parseAccount(row.account),
  }
}

/** Kết quả chế độ `apply`: số dòng đã chuyển "tạm dừng". */
export function parseBlockedApplyResult(data: unknown): number {
  if (!data || typeof data !== 'object') return 0
  const row = data as Record<string, unknown>
  return row.ok === true ? Math.max(0, Math.floor(num(row.held))) : 0
}

/** Gộp kết quả nhiều lượt (chia 2.000 Zalo ID) của cùng các tài khoản. */
export function mergeBlockedAccountResults(parts: readonly (readonly BlockedAccountResult[])[]): BlockedAccountResult[] {
  const byId = new Map<number, BlockedAccountResult>()
  for (const part of parts) {
    for (const item of part) {
      const prev = byId.get(item.accountId)
      if (!prev) {
        byId.set(item.accountId, { ...item, blockedUids: [...item.blockedUids], blocked: [...item.blocked] })
        continue
      }
      const uids = new Set(prev.blockedUids)
      for (const uid of item.blockedUids) uids.add(uid)
      const people = new Map(prev.blocked.map(person => [person.uid, person]))
      for (const person of item.blocked) if (!people.has(person.uid)) people.set(person.uid, person)
      byId.set(item.accountId, {
        ...prev,
        known: prev.known || item.known,
        blockedTotal: Math.max(prev.blockedTotal, item.blockedTotal),
        blockedUids: Array.from(uids),
        blocked: Array.from(people.values()),
      })
    }
  }
  return Array.from(byId.values())
}

/** Bỏ các dòng trùng người bị chặn (so Zalo ID đã chuẩn hoá). Trả dòng giữ lại và số dòng đã bỏ. */
export function removeBlockedRows<T extends { uid?: unknown }>(rows: readonly T[], blockedUids: readonly string[]): { kept: T[]; removed: number } {
  if (blockedUids.length === 0) return { kept: [...rows], removed: 0 }
  const blocked = new Set(blockedUids)
  const kept: T[] = []
  let removed = 0
  for (const row of rows) {
    const uid = normalizeGuardUid(row?.uid)
    if (uid && blocked.has(uid)) removed++
    else kept.push(row)
  }
  return { kept, removed }
}

/** Số dòng (không phải số người) trong danh sách trùng người bị chặn: dòng báo trước đếm như lúc lưu sẽ bỏ. */
export function countBlockedRows(rows: readonly { uid?: unknown }[], blockedUids: readonly string[]): number {
  return removeBlockedRows(rows, blockedUids).removed
}

/** Số người / dòng cho câu cho khách: số không hữu hạn hay âm thành 0 (không bao giờ hiện "NaN"). */
const vn = (value: number): string => (Number.isFinite(value) ? Math.max(0, Math.floor(value)) : 0).toLocaleString('vi-VN')

/**
 * Dòng báo dưới ô chọn cho một tài khoản gửi. `rowsToRemove`: số dòng trong danh sách sẽ bỏ. `atRun`: chỉ lọc lúc chạy (danh sách không được
 * kiểm lúc soạn) thì chỉ báo tài khoản đang chặn bao nhiêu người.
 */
export function describeBlockedPreview(account: BlockedAccountResult, rowsToRemove: number, atRun = false): string {
  const name = account.accountName || `#${account.accountId}`
  if (!account.known && account.blockedTotal === 0) {
    return `Chưa đọc danh sách bạn bè của tài khoản ${name} nên chưa biết ai đang bị chặn.`
  }
  if (account.blockedTotal === 0) return `Tài khoản ${name} chưa chặn ai.`
  const head = `Tài khoản ${name} đang chặn ${vn(account.blockedTotal)} người.`
  if (atRun) return head
  return rowsToRemove > 0
    ? `${head} ${vn(rowsToRemove)} người trong danh sách sẽ không được đưa vào chiến dịch.`
    : `${head} Không ai trong danh sách nhận tin bị chặn.`
}

/** Ô bỏ tích mà danh sách có người bị chặn. */
export function describeBlockedUnchecked(rowsToRemove: number): string {
  return `${vn(rowsToRemove)} người tài khoản đã chặn vẫn sẽ được đưa vào chiến dịch.`
}

/** Sau khi lưu / Thêm data. */
export function describeBlockedRemoved(removed: number): string {
  return `Đã bỏ ${vn(removed)} người tài khoản đã chặn.`
}

/** Hỏi lại trước khi lưu bản sửa: dòng đang chờ sẽ chuyển "tạm dừng". */
export function describeBlockedHoldTitle(rows: number): string {
  return `${vn(rows)} người đang chờ gửi đã bị tài khoản chặn`
}
export function describeBlockedHoldBody(rows: number): string {
  return `Khi lưu, ${vn(rows)} dòng này chuyển sang Tạm dừng với ghi chú “${BLOCKED_TARGETS_NOTE}” Nếu sau này bỏ chặn, bạn có thể chạy lại các dòng đó trong tab Data.`
}
