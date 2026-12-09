/**
 * Trạng thái form Đăng tin BĐS (đợt 1) và nháp. Logic tin gốc / trường theo trang / bộ kiểm ở src/shared/listingPost.ts.
 */
import {
  LISTING_REVIEW_KINDS, LISTING_SITE_LABELS, emptyListingDraft, isListingFieldKey, isListingSite,
  type ListingDraft, type ListingEditScope, type ListingGroupInfo, type ListingGroupMember, type ListingReviewItem, type ListingSite,
  type ListingSiteOverrides, type ListingSiteSettings, type ListingTarget, type ListingTurnUndo, type ListingUpdateResult
} from '../../../../shared/listingPost'

export interface ListingChatEntry {
  id: string
  role: 'user' | 'aka'
  text: string
  /** Tên ảnh / tệp gửi kèm (chỉ để hiện; nội dung không lưu vào nháp). */
  attachments?: string[]
  /** Lượt AI của dòng này (để Hoàn tác). */
  turn?: number
  undone?: boolean
  error?: boolean
}

export interface ListingFormState {
  draft: ListingDraft
  /** Trang → tài khoản đăng (một tài khoản mỗi trang trong một lần lưu). */
  accounts: Partial<Record<ListingSite, number>>
  overrides: Partial<Record<ListingSite, ListingSiteOverrides>>
  settings: Partial<Record<ListingSite, ListingSiteSettings>>
  schedule: { mode: 'now' | 'at'; at: string }
  /** Mục aka cần khách xem, còn mở. */
  items: ListingReviewItem[]
  /** Mục khách đã trả lời / bỏ qua: lượt AI sau hỏi lại đúng câu đó thì không hiện. */
  dismissed: string[]
  answered: Array<{ question: string; answer: string }>
  turns: ListingTurnUndo[]
  turnCounter: number
  chat: ListingChatEntry[]
  /** Khách sửa ô sau lượt AI gần nhất (bấm Lưu thì aka xem lại một lượt trước khi lưu). */
  reviewPending: boolean
  /** Đã dùng AI ít nhất một lượt thành công. */
  aiUsed: boolean
}

export const LISTING_FORM_DRAFT_KIND = 'listing_post_form'
const CHAT_KEEP = 40

export function newListingId(): string {
  return crypto.randomUUID()
}

/** `YYYY-MM-DDTHH:mm` theo giờ máy (ô datetime-local). */
export function toDateTimeInput(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`
}

/**
 * Form sửa tin đã lưu: tin gốc giữ nguyên (đã đọc từ chiến dịch mở), tài khoản / sửa riêng / cài đặt lấy từ các chiến dịch sửa được
 * (sửa một: chỉ chiến dịch mở; cả nhóm: mọi chiến dịch chưa chạy tin). Giờ hẹn còn ở tương lai thì giữ, đã qua thì "Ngay khi lưu".
 */
export function listingEditFormState(base: ListingFormState, group: ListingGroupInfo, scope: ListingEditScope, now = new Date()): ListingFormState {
  const opened = group.members.find(member => member.campaignId === group.campaignId)
  const members = scope === 'one' ? (opened ? [opened] : []) : group.members.filter(member => member.state === 'editable')
  const accounts: ListingFormState['accounts'] = {}
  const overrides: ListingFormState['overrides'] = {}
  const settings: ListingFormState['settings'] = {}
  for (const member of members) {
    accounts[member.site] = member.accountId
    overrides[member.site] = { ...(member.overrides || {}) }
    settings[member.site] = member.settings
  }
  const reference = (opened && members.includes(opened) ? opened : members[0])?.schedule
  const at = reference ? new Date(reference) : null
  const future = !!at && !Number.isNaN(at.getTime()) && at.getTime() > now.getTime() + 60_000
  return {
    ...base,
    accounts,
    overrides,
    settings,
    schedule: future ? { mode: 'at', at: toDateTimeInput(at!) } : { mode: 'now', at: base.schedule.at },
    items: [],
    reviewPending: false
  }
}

/** Chiến dịch trong nhóm không đổi theo khi sửa (đã chạy tin / đang đăng). */
export function listingEditSkipped(group: ListingGroupInfo, scope: ListingEditScope): ListingGroupMember[] {
  return scope === 'one' ? [] : group.members.filter(member => member.state !== 'editable')
}

/** Câu báo sau khi Lưu thay đổi (bản nháp, chờ anh duyệt). */
export function listingUpdateMessage(result: ListingUpdateResult): { text: string; ok: boolean } {
  const updated = result.campaigns.filter(item => item.result === 'updated').length
  const created = result.campaigns.filter(item => item.result === 'created').length
  const resumeFailed = result.campaigns.filter(item => item.result === 'updated' && item.reason).length
  const skipped = result.campaigns.filter(item => item.result === 'locked' || item.result === 'busy')
  const parts: string[] = []
  if (updated) parts.push(`Đã lưu thay đổi cho ${updated} chiến dịch.`)
  if (created) parts.push(`Đã thêm ${created} chiến dịch.`)
  if (resumeFailed) parts.push(`${resumeFailed} chiến dịch chưa bật lại được, bấm Tiếp tục ở chiến dịch đó.`)
  for (const item of skipped) parts.push(`${LISTING_SITE_LABELS[item.site]} không đổi: ${item.reason ?? ''}`.trim())
  return { text: parts.join(' ') || 'Không có chiến dịch nào được sửa.', ok: updated + created > 0 }
}

export function newListingFormState(): ListingFormState {
  const at = new Date(Date.now() + 60 * 60 * 1000)
  at.setMinutes(0, 0, 0)
  return {
    draft: emptyListingDraft(),
    accounts: {},
    overrides: {},
    settings: {},
    schedule: { mode: 'now', at: toDateTimeInput(at) },
    items: [],
    dismissed: [],
    answered: [],
    turns: [],
    turnCounter: 0,
    chat: [],
    reviewPending: false,
    aiUsed: false
  }
}

export function listingTargets(state: Pick<ListingFormState, 'accounts'>): ListingTarget[] {
  const out: ListingTarget[] = []
  for (const [site, accountId] of Object.entries(state.accounts)) {
    if (isListingSite(site) && Number.isSafeInteger(accountId) && Number(accountId) > 0) out.push({ site, accountId: Number(accountId) })
  }
  return out
}

export function listingFormHasContent(state: ListingFormState): boolean {
  return Object.keys(state.draft.fields).length > 0 || state.draft.photos.length > 0 || state.chat.length > 0
}

export function serializeListingForm(state: ListingFormState): Record<string, unknown> {
  return {
    kind: LISTING_FORM_DRAFT_KIND,
    version: 1,
    state: { ...state, chat: state.chat.slice(-CHAT_KEEP), turns: state.turns.slice(-20), answered: state.answered.slice(-40) }
  }
}

function plain(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}

/** Nháp đọc từ DB → trạng thái form (sai khuôn thì null; phần nào sai thì về mặc định). */
export function parseListingFormDraft(data: unknown): ListingFormState | null {
  if (!plain(data) || data.kind !== LISTING_FORM_DRAFT_KIND || !plain(data.state)) return null
  const raw = data.state
  const base = newListingFormState()
  const draft = plain(raw.draft) && raw.draft.version === 1 && plain(raw.draft.fields) && Array.isArray(raw.draft.photos)
    ? raw.draft as unknown as ListingDraft : null
  if (!draft) return null
  const fields: ListingDraft['fields'] = {}
  for (const [key, state] of Object.entries(draft.fields)) {
    if (isListingFieldKey(key) && plain(state) && (typeof state.value === 'string' || typeof state.value === 'number') && plain(state.source)) {
      fields[key] = state as ListingDraft['fields'][typeof key]
    }
  }
  const photos = draft.photos.filter(photo => plain(photo) && typeof photo.id === 'string' && typeof photo.name === 'string')
  const accounts: ListingFormState['accounts'] = {}
  if (plain(raw.accounts)) {
    for (const [site, id] of Object.entries(raw.accounts)) if (isListingSite(site) && Number.isSafeInteger(id)) accounts[site] = Number(id)
  }
  const items = Array.isArray(raw.items) ? (raw.items as ListingReviewItem[]).filter(item => plain(item) && typeof item.id === 'string'
    && (LISTING_REVIEW_KINDS as readonly string[]).includes(item.kind) && typeof item.question === 'string' && Array.isArray(item.options)) : []
  const schedule = plain(raw.schedule) && (raw.schedule.mode === 'now' || raw.schedule.mode === 'at') && typeof raw.schedule.at === 'string'
    ? { mode: raw.schedule.mode as 'now' | 'at', at: raw.schedule.at } : base.schedule
  return {
    ...base,
    draft: { version: 1, fields, photos },
    accounts,
    overrides: plain(raw.overrides) ? raw.overrides as ListingFormState['overrides'] : {},
    settings: plain(raw.settings) ? raw.settings as ListingFormState['settings'] : {},
    schedule,
    items,
    dismissed: Array.isArray(raw.dismissed) ? raw.dismissed.filter((id): id is string => typeof id === 'string') : [],
    answered: Array.isArray(raw.answered) ? (raw.answered as ListingFormState['answered']).filter(entry => plain(entry) && typeof entry.question === 'string') : [],
    turns: Array.isArray(raw.turns) ? (raw.turns as ListingTurnUndo[]).filter(turn => plain(turn) && Number.isInteger(turn.turn) && plain(turn.before)) : [],
    turnCounter: Number.isInteger(raw.turnCounter) ? Number(raw.turnCounter) : 0,
    chat: Array.isArray(raw.chat) ? (raw.chat as ListingChatEntry[]).filter(entry => plain(entry) && typeof entry.text === 'string'
      && (entry.role === 'user' || entry.role === 'aka')).slice(-CHAT_KEEP) : [],
    reviewPending: raw.reviewPending === true,
    aiUsed: raw.aiUsed === true
  }
}

/** Chuỗi để biết form đã đổi so với lần lưu nháp / lưu trước (không tính khung chat). */
export function listingFormFingerprint(state: ListingFormState): string {
  return JSON.stringify([state.draft, state.accounts, state.overrides, state.settings, state.schedule])
}
