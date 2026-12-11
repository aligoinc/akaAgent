/**
 * TikTok - Comment seeding: lấy chủ các video đã comment đẩy vào Nhóm data (phương án docs/TIKTOK_COMMENT_SEEDING_PLAN.md mục 2.7, anh chốt
 * 10/12/2026 "lấy tài khoản" là chủ video). Cài đặt ở `extraSettings.tiktokSeeding.collect`; dùng chung cho form, bộ chạy và tab
 * "Data tìm được".
 */
import { normalizeVietnamMobilePhone } from './phone'

const tiktokProfileUrl = (username: string): string => `https://www.tiktok.com/@${String(username).replace(/^@+/, '')}`

/** SĐT trong phần giới thiệu: số viết liền hoặc ngăn bằng dấu cách / chấm / gạch, có thể +84. */
const BIO_PHONE_SPAN = /(?<![\d.,])\(?(?:\+84|84|0)[\s.\-()]{0,2}[1-9](?:[\s.\-()]{0,2}\d){7,9}(?!\d)/g
const BIO_EMAIL = /[a-z0-9._%+-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,}/gi

export type TiktokBioContacts = { phones: string[]; emails: string[] }

/** SĐT di động Việt Nam và email chủ tài khoản tự ghi trong giới thiệu (mục 2.7); bỏ trùng, giữ thứ tự xuất hiện. */
export function extractTiktokBioContacts(bio: unknown): TiktokBioContacts {
  const text = String(bio ?? '')
  const phones: string[] = []
  for (const match of Array.from(text.matchAll(BIO_PHONE_SPAN))) {
    const phone = normalizeVietnamMobilePhone(match[0])
    if (phone && !phones.includes(phone)) phones.push(phone)
  }
  const emails: string[] = []
  for (const match of Array.from(text.matchAll(BIO_EMAIL))) {
    const email = match[0].replace(/\.+$/, '').toLowerCase()
    if (!emails.includes(email)) emails.push(email)
  }
  return { phones, emails }
}


/** Bốn nơi nhận: tài khoản TikTok, SĐT, email (chủ tài khoản tự ghi trong giới thiệu), link video đã comment. */
export type TiktokCollectDestination = 'account' | 'phone' | 'email' | 'video'
export const TIKTOK_COLLECT_DESTINATIONS: readonly TiktokCollectDestination[] = ['account', 'phone', 'email', 'video']

/** Loại Nhóm data (category_item common/data_type, V758) của từng nơi nhận. */
export const TIKTOK_COLLECT_DATA_TYPE: Readonly<Record<TiktokCollectDestination, 'tiktok_person' | 'phone' | 'email' | 'tiktok_video_url'>> = {
  account: 'tiktok_person', phone: 'phone', email: 'email', video: 'tiktok_video_url'
}

export type TiktokCollectField =
  | 'nickname' | 'username' | 'profileUrl' | 'bio' | 'bioLink' | 'followers' | 'videoCount' | 'videoUrl' | 'caption' | 'commentText'

/** "Thông tin lấy thêm" theo thứ tự của form; nhãn là câu của bản thiết kế anh duyệt. */
export const TIKTOK_COLLECT_FIELDS: ReadonlyArray<{ key: TiktokCollectField; label: string }> = [
  { key: 'nickname', label: 'Tên hiển thị' },
  { key: 'username', label: '@username' },
  { key: 'profileUrl', label: 'Link tài khoản' },
  { key: 'bio', label: 'Giới thiệu' },
  { key: 'bioLink', label: 'Link trong giới thiệu' },
  { key: 'followers', label: 'Người theo dõi' },
  { key: 'videoCount', label: 'Số video' },
  { key: 'videoUrl', label: 'Link video đã comment' },
  { key: 'caption', label: 'Caption' },
  { key: 'commentText', label: 'Nội dung đã comment' }
]
const FIELD_KEYS = new Set<string>(TIKTOK_COLLECT_FIELDS.map(field => field.key))
export const TIKTOK_COLLECT_DEFAULT_FIELDS: readonly TiktokCollectField[] = ['nickname', 'username', 'profileUrl', 'bio', 'followers', 'videoUrl']

export type TiktokCollectInfoKey = 'info1' | 'info2' | 'info3' | 'info4' | 'info5'
export const TIKTOK_COLLECT_INFO_KEYS: readonly TiktokCollectInfoKey[] = ['info1', 'info2', 'info3', 'info4', 'info5']
export type TiktokCollectInfoMap = Record<TiktokCollectInfoKey, TiktokCollectField | ''>
export const TIKTOK_COLLECT_DEFAULT_INFO_MAP: TiktokCollectInfoMap = {
  info1: 'username', info2: 'profileUrl', info3: 'followers', info4: 'videoUrl', info5: ''
}

export interface TiktokCollectGroup { groupId: number; groupName: string }

export interface TiktokCollectSettings {
  enabled: boolean
  /** Nhóm data nhận theo nơi nhận; thiếu = không đẩy loại đó. */
  groups: Partial<Record<TiktokCollectDestination, TiktokCollectGroup>>
  fields: TiktokCollectField[]
  infoMap: TiktokCollectInfoMap
}

export function defaultTiktokCollectSettings(): TiktokCollectSettings {
  return { enabled: false, groups: {}, fields: [...TIKTOK_COLLECT_DEFAULT_FIELDS], infoMap: { ...TIKTOK_COLLECT_DEFAULT_INFO_MAP } }
}

const object = (value: unknown): Record<string, unknown> =>
  value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {}

export function normalizeTiktokCollectSettings(raw: unknown): TiktokCollectSettings {
  const value = object(raw)
  const groups: TiktokCollectSettings['groups'] = {}
  const rawGroups = object(value.groups)
  for (const destination of TIKTOK_COLLECT_DESTINATIONS) {
    const group = object(rawGroups[destination])
    const groupId = Number(group.groupId)
    if (Number.isSafeInteger(groupId) && groupId > 0) {
      groups[destination] = { groupId, groupName: String(group.groupName ?? '').trim().slice(0, 255) }
    }
  }
  const fields = Array.isArray(value.fields)
    ? Array.from(new Set(value.fields.map(String).filter(key => FIELD_KEYS.has(key)))) as TiktokCollectField[]
    : [...TIKTOK_COLLECT_DEFAULT_FIELDS]
  const rawInfo = value.infoMap === undefined ? TIKTOK_COLLECT_DEFAULT_INFO_MAP : object(value.infoMap)
  const infoMap = { ...TIKTOK_COLLECT_DEFAULT_INFO_MAP }
  for (const key of TIKTOK_COLLECT_INFO_KEYS) {
    const field = String(rawInfo[key] ?? '')
    infoMap[key] = FIELD_KEYS.has(field) ? field as TiktokCollectField : ''
  }
  return { enabled: value.enabled === true, groups, fields, infoMap }
}

/** Câu chặn lưu của form (mục 2.12); null = được lưu. */
export function tiktokCollectSaveIssue(settings: TiktokCollectSettings): string | null {
  if (!settings.enabled) return null
  return TIKTOK_COLLECT_DESTINATIONS.some(destination => settings.groups[destination]) ? null : 'Chọn ít nhất một Nhóm data để đẩy data'
}

/** Chủ một video vừa comment thành công (bộ chạy ghi vào `data.tiktok.owner` của dòng Lịch sử hành động). */
export interface TiktokOwnerRecord {
  /** Tên tài khoản không có @, chữ thường. */
  username: string
  nickname: string
  bio: string
  /** Link chủ tài khoản đặt ở phần giới thiệu (trang tài khoản) hoặc ghi trong chữ giới thiệu. */
  bioLink: string
  followers: number | null
  videoCount: number | null
  videoUrl: string
  caption: string
  commentText: string
}

const URL_IN_TEXT = /\bhttps?:\/\/[^\s<>"']+|\b(?:www\.)[a-z0-9-]+(?:\.[a-z0-9-]+)+[^\s<>"']*/gi

/** Link trong giới thiệu: link TikTok cho đặt riêng (nếu đọc được) rồi các link ghi trong chữ, bỏ trùng. */
export function tiktokBioLinks(bioLink: unknown, bio: unknown): string {
  const links: string[] = []
  const add = (value: string): void => {
    const link = value.trim().replace(/[).,;]+$/, '')
    if (link && !links.includes(link)) links.push(link)
  }
  if (typeof bioLink === 'string' && bioLink.trim()) add(bioLink)
  for (const match of Array.from(String(bio ?? '').matchAll(URL_IN_TEXT))) add(match[0])
  return links.join(' ')
}

/** Giá trị chữ của một trường (cột Excel, ô Info). */
export function tiktokCollectFieldValue(record: TiktokOwnerRecord, field: TiktokCollectField): string {
  switch (field) {
    case 'nickname': return record.nickname
    case 'username': return record.username ? `@${record.username}` : ''
    case 'profileUrl': return record.username ? tiktokProfileUrl(record.username) : ''
    case 'bio': return record.bio
    case 'bioLink': return record.bioLink
    case 'followers': return record.followers === null ? '' : String(record.followers)
    case 'videoCount': return record.videoCount === null ? '' : String(record.videoCount)
    case 'videoUrl': return record.videoUrl
    case 'caption': return record.caption
    case 'commentText': return record.commentText
  }
}

export function tiktokCollectInfoValues(record: TiktokOwnerRecord, infoMap: TiktokCollectInfoMap): Partial<Record<TiktokCollectInfoKey, string>> {
  const out: Partial<Record<TiktokCollectInfoKey, string>> = {}
  for (const key of TIKTOK_COLLECT_INFO_KEYS) {
    const field = infoMap[key]
    if (!field) continue
    const value = tiktokCollectFieldValue(record, field).slice(0, 1000)
    if (value) out[key] = value
  }
  return out
}

/** Các trường đã chọn (ghi vào extra_data của dòng Nhóm data). */
export function tiktokCollectFieldValues(record: TiktokOwnerRecord, fields: readonly TiktokCollectField[]): Record<string, string> {
  const out: Record<string, string> = {}
  for (const field of fields) {
    const value = tiktokCollectFieldValue(record, field)
    if (value) out[field] = value.slice(0, 2000)
  }
  return out
}

/** Dòng đẩy vào Nhóm data (khớp DataGroupIngestRow của Desktop). */
export interface TiktokCollectRow {
  contactType: 'person' | 'phone' | 'email' | 'campaign_input'
  flatformType: string | null
  name: string
  uid: string
  url?: string | null
  phone?: string | null
  email?: string | null
  info1?: string; info2?: string; info3?: string; info4?: string; info5?: string
  extraData: Record<string, unknown>
}

/**
 * Dòng của từng nơi nhận từ các chủ video của một lượt: tài khoản bỏ trùng theo username (giữ video đầu), SĐT / email bỏ trùng theo giá trị,
 * link video bỏ trùng theo link. SĐT / email chỉ có khi chủ tài khoản tự ghi trong giới thiệu.
 */
export function tiktokCollectRows(settings: TiktokCollectSettings, records: readonly TiktokOwnerRecord[],
  source: Record<string, unknown> = {}): Record<TiktokCollectDestination, TiktokCollectRow[]> {
  const out: Record<TiktokCollectDestination, TiktokCollectRow[]> = { account: [], phone: [], email: [], video: [] }
  const seen: Record<TiktokCollectDestination, Set<string>> = { account: new Set(), phone: new Set(), email: new Set(), video: new Set() }
  for (const record of records) {
    const username = String(record.username || '').replace(/^@+/, '').toLowerCase()
    if (!/^[a-z0-9_.]{2,24}$/.test(username)) continue
    const rec = { ...record, username }
    const name = (rec.nickname || `@${username}`).slice(0, 255)
    const info = tiktokCollectInfoValues(rec, settings.infoMap)
    const extraData = { ...source, tiktok: tiktokCollectFieldValues(rec, settings.fields) }
    if (!seen.account.has(username)) {
      seen.account.add(username)
      out.account.push({ contactType: 'person', flatformType: 'tiktok', name, uid: `@${username}`, url: tiktokProfileUrl(username), ...info, extraData })
    }
    const contacts = extractTiktokBioContacts(rec.bio)
    for (const phone of contacts.phones) {
      if (seen.phone.has(phone)) continue
      seen.phone.add(phone)
      out.phone.push({ contactType: 'phone', flatformType: null, name, uid: phone, phone, email: contacts.emails[0] ?? null, ...info, extraData })
    }
    for (const email of contacts.emails) {
      if (seen.email.has(email)) continue
      seen.email.add(email)
      out.email.push({ contactType: 'email', flatformType: 'email', name, uid: email, email, phone: contacts.phones[0] ?? null, ...info, extraData })
    }
    const videoUrl = String(rec.videoUrl || '').trim()
    if (/^https:\/\/www\.tiktok\.com\/@[^/]+\/(?:video|photo)\/\d{8,25}$/.test(videoUrl) && !seen.video.has(videoUrl)) {
      seen.video.add(videoUrl)
      out.video.push({ contactType: 'campaign_input', flatformType: 'tiktok', name: (rec.caption || `Video của @${username}`).slice(0, 255),
        uid: videoUrl, url: videoUrl, ...info, extraData })
    }
  }
  return out
}

/** Chủ video đọc lại từ `data.tiktok` của dòng Lịch sử hành động (tab "Data tìm được"); sai khuôn thì null. */
export function readTiktokOwnerRecord(data: unknown): TiktokOwnerRecord | null {
  const tiktok = object(object(data).tiktok)
  // Dòng comment thành công: tiktok.author (chủ video) + tiktok.owner (tên tài khoản). Dòng thả tim không có author: không phải data.
  if (!tiktok.author || typeof tiktok.author !== 'object') return null
  const owner = object(tiktok.author)
  const username = String(owner.username ?? tiktok.owner ?? '').replace(/^@+/, '').toLowerCase()
  if (!/^[a-z0-9_.]{2,24}$/.test(username)) return null
  const num = (value: unknown): number | null => {
    const n = Number(value)
    return value === null || value === undefined || value === '' || !Number.isFinite(n) ? null : n
  }
  const text = (value: unknown): string => typeof value === 'string' ? value : ''
  return {
    username,
    nickname: text(owner.nickname) || text(tiktok.ownerName),
    bio: text(owner.bio),
    bioLink: text(owner.bioLink),
    followers: num(owner.followers),
    videoCount: num(owner.videoCount),
    videoUrl: text(tiktok.url),
    caption: text(tiktok.caption),
    commentText: text(tiktok.text)
  }
}
