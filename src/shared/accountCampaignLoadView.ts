/**
 * Cách hiện số chiến dịch của mỗi nick (docs/TIM_KIEM_UU_TIEN_CHIEN_DICH_PLAN.md mục 5 và 2): nhãn "Chưa có chiến dịch",
 * "Chờ kỳ sau", "{N} chiến dịch", nhãn "Trùng {N} chiến dịch" và câu nhắc trong form. Dùng chung Web, iOS, Desktop.
 * Bản gốc: akaAgentWebApp packages/control-api/src/accountCampaignLoadView.ts. Desktop chép nguyên văn sang
 * src/shared/accountCampaignLoadView.ts (sửa ở WebApp trước rồi chép lại). Không import gì: kiểu tối thiểu khai tại chỗ,
 * khớp AccountCampaignLoadAccount của accountCampaignLoad.ts.
 *
 * Chỉ hiển thị và nhắc, không chặn lưu, không đổi cách chạy.
 */

export interface AccountLoadActionLike {
  actionId: string
  active: number
  activeExclusive: number
}

export interface AccountLoadCampaignLike {
  id: number
  name: string
  actionId: string
  status: string
  schedule: string | null
  role: 'primary' | 'secondary'
  parallelRun: boolean
}

export interface AccountLoadLike {
  accountId: number
  running: number
  waiting: number
  paused: number
  betweenPeriods: number
  secondary: number
  byAction: readonly AccountLoadActionLike[]
  campaigns: readonly AccountLoadCampaignLike[]
  campaignsTotal: number
}

/** busy: có chiến dịch đang chạy / chờ (kể cả vai phụ); between: chỉ còn chiến dịch tuần / tháng chờ kỳ sau;
 *  paused: chỉ còn chiến dịch tạm dừng; free: chưa có chiến dịch nào. */
export type AccountLoadKind = 'busy' | 'between' | 'paused' | 'free'

export const ACCOUNT_LOAD_FREE_LABEL = 'Chưa có chiến dịch'
export const ACCOUNT_LOAD_BETWEEN_LABEL = 'Chờ kỳ sau'
export const ACCOUNT_LOAD_OVERLAP_FILTER = 'Đang trùng chiến dịch'
export const ACCOUNT_LOAD_SELECT_FREE = 'Chọn nick chưa có chiến dịch'
export const ACCOUNT_LOAD_OVERLAP_HINT =
  'Các chiến dịch của cùng một nick chạy lần lượt và dùng chung giới hạn mỗi ngày, nên chiến dịch mới có thể chạy chậm hơn.'

const ACTIVE_STATUSES = new Set(['đang chạy', 'chờ xử lý'])

/** Số chiến dịch nick đang phải làm: đang chạy + chờ (vai chính) + đang chạy / chờ ở vai tài khoản phụ. */
export function accountLoadActiveCount(load: AccountLoadLike): number {
  return load.running + load.waiting + load.secondary
}

export function accountLoadKind(load: AccountLoadLike): AccountLoadKind {
  if (accountLoadActiveCount(load) > 0) return 'busy'
  if (load.betweenPeriods > 0) return 'between'
  if (load.paused > 0) return 'paused'
  return 'free'
}

export function accountLoadLabel(load: AccountLoadLike): { kind: AccountLoadKind; text: string } {
  const kind = accountLoadKind(load)
  if (kind === 'busy') return { kind, text: `${accountLoadActiveCount(load)} chiến dịch` }
  if (kind === 'between') return { kind, text: ACCOUNT_LOAD_BETWEEN_LABEL }
  if (kind === 'paused') return { kind, text: `${load.paused} chiến dịch tạm dừng` }
  return { kind, text: ACCOUNT_LOAD_FREE_LABEL }
}

/** Số chiến dịch đang trùng trên nick: cộng các loại có từ 2 chiến dịch đang chạy / chờ không bật "Chạy cùng lúc". */
export function accountOverlapCount(load: AccountLoadLike): number {
  return load.byAction.reduce((sum, action) => action.activeExclusive >= 2 ? sum + action.activeExclusive : sum, 0)
}

export function accountOverlapLabel(load: AccountLoadLike): string | null {
  const count = accountOverlapCount(load)
  return count >= 2 ? `Trùng ${count} chiến dịch` : null
}

/** Nick sắp được giao thêm một chiến dịch loại `actionId`: số chiến dịch cùng loại đang chạy / chờ và tên của chúng.
 *  Chiến dịch mới bật "Chạy cùng lúc" thì không nhắc. Khi sửa, gọi API với excludeCampaignId để không tính chính nó. */
export function accountOverlapForCampaign(load: AccountLoadLike, actionId: string, parallelRun = false): { count: number; names: string[] } | null {
  if (parallelRun || !actionId) return null
  const count = load.byAction.find(action => action.actionId === actionId)?.activeExclusive ?? 0
  if (count < 1) return null
  const names = load.campaigns
    .filter(campaign => campaign.role === 'primary' && campaign.actionId === actionId && !campaign.parallelRun
      && ACTIVE_STATUSES.has(campaign.status))
    .map(campaign => campaign.name.trim() || `#${campaign.id}`)
  return { count, names: names.slice(0, count) }
}

/** "Nick {tên} đang có {N} chiến dịch cùng loại chưa xong: {tên chiến dịch}." */
export function accountOverlapMessage(accountName: string, overlap: { count: number; names: readonly string[] }): string {
  const nick = accountName.trim() || 'này'
  const shown = overlap.names.slice(0, 3)
  const more = overlap.count - shown.length
  const list = shown.length === 0 ? '' : `: ${shown.join(', ')}${more > 0 ? ` và ${more} chiến dịch khác` : ''}`
  return `Nick ${nick} đang có ${overlap.count} chiến dịch cùng loại chưa xong${list}.`
}

/** Khung nhắc dưới ô chọn nick: tối đa `max` dòng, các nick còn lại gộp "và {k} nick khác". */
export function accountOverlapSummary(
  items: readonly { accountName: string; count: number; names: readonly string[] }[], max = 3,
): { lines: string[]; more: string | null } {
  const lines = items.slice(0, max).map(item => accountOverlapMessage(item.accountName, item))
  const rest = items.length - lines.length
  return { lines, more: rest > 0 ? `Và ${rest} nick khác.` : null }
}

// ---------- Mức ưu tiên chiến dịch (mục 3 của docs/TIM_KIEM_UU_TIEN_CHIEN_DICH_PLAN.md) ----------

export type RunPriorityValue = -1 | 0 | 1

export const RUN_PRIORITY_LABEL = 'Mức ưu tiên'
export const RUN_PRIORITY_MENU = 'Đặt mức ưu tiên'
export const RUN_PRIORITY_OPTIONS: ReadonlyArray<{ value: RunPriorityValue; label: string }> = [
  { value: 1, label: 'Cao' },
  { value: 0, label: 'Bình thường' },
  { value: -1, label: 'Thấp' },
]
export const RUN_PRIORITY_HELP =
  'Khi một nick có nhiều chiến dịch cùng tới giờ, chiến dịch ưu tiên cao chạy trước. Chiến dịch đang chạy không bị dừng giữa chừng.'
export const RUN_PRIORITY_LIMIT_HELP =
  'Các chiến dịch dùng chung giới hạn mỗi ngày của nick, nên chiến dịch ưu tiên thấp có thể phải chờ sang hôm sau.'
export const RUN_PRIORITY_OLD_APP_NOTE = 'Máy tính dùng app akaAgent bản cũ chỉ xếp theo mức ưu tiên sau khi cập nhật.'
export const RUN_PRIORITY_SAVED = 'Đã đổi mức ưu tiên.'

/** SMS và gọi tự động không xếp theo mức ưu tiên (luôn lưu 0). */
export function runPriorityApplies(actionId: string | null | undefined): boolean {
  return Boolean(actionId) && actionId !== 'sms_send' && actionId !== 'voice_call'
}

export function normalizeRunPriority(value: unknown): RunPriorityValue {
  return value === 1 || value === -1 ? value : 0
}

/** Nhãn trên danh sách chiến dịch; mức Bình thường không hiện gì. */
export function runPriorityTag(value: unknown): string | null {
  const priority = normalizeRunPriority(value)
  return priority === 1 ? 'Ưu tiên cao' : priority === -1 ? 'Ưu tiên thấp' : null
}
