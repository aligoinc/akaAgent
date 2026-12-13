import { getCampaignInputDataRequirement, isValidEmailInputDataValue } from './types'
import type { CampaignImportDataRow, CampaignImportPlatform } from './types'
import { getVietnamMobileCarrier, normalizeVietnamMobilePhone } from './phone'
import { TIKTOK_TARGET_REJECTION_TEXT, normalizeTiktokKeyword, normalizeTiktokUsername } from './tiktok'
import { isZaloUidImportAction, normalizeZaloImportUid, zaloImportUidIssue } from './zaloUidImport'
import { classifyImportPhoneFailure, importReason, importReasonFix, isExcelRoundedNumber, type ImportReasonCode } from './campaignImportReasons'
import { formatVietnamDate, formatVietnamTime, inputDuplicateStatusLabel, type InputDuplicateItem } from './campaignInputDuplicates'

export const IMPORT_MAX_ROWS = 10_000
export const IMPORT_LIMIT_MESSAGE = 'Mỗi lần chỉ được nhập tối đa 10.000 dòng dữ liệu. Vui lòng chia nhỏ dữ liệu rồi thử lại.'
export const IMPORT_FIELDS = ['name', 'uid', 'phone', 'email', 'info1', 'info2', 'info3', 'info4', 'info5'] as const
export type ImportField = typeof IMPORT_FIELDS[number]
export type ImportSourceKind = 'textbox' | 'image' | 'sheet' | 'akabizTemplate' | 'excel'
export type ImportPhonePolicy = 'discard' | 'first' | 'all'
export type ImportResultGroup = 'valid' | 'rejected' | 'duplicates'
export type ImportValue = string | number | boolean | null
/** `date`: Excel cell formatted as a date/time, so a phone there is a date serial, not digits. */
export interface ImportCell { value: ImportValue; text: string; error?: string; date?: boolean }
export interface ImportTable { name: string; rows: ImportCell[][]; rowNumbers: number[] }
export interface ImportTableSource { tables: ImportTable[] }
export type ImportColumnMap = Partial<Record<ImportField, number>>
export interface ImportRowLocation { source: string; sheet: string; row: number; item: number }
export interface ImportSourceRow {
  data: Partial<Record<ImportField, ImportValue>>
  display?: Partial<Record<ImportField, string>>
  /** Excel error cells must not become blank rows or literal recipient identifiers. */
  errors?: Partial<Record<ImportField, string>>
  /** Fields whose source cell was a date-formatted Excel cell. */
  dates?: Partial<Record<ImportField, boolean>>
  /** Evidence for nonempty AI records whose recipient field is missing/unrecognized. */
  rawRecord?: string
  location: ImportRowLocation
}
export interface ImportImageSource { rows: ImportSourceRow[] }
export interface ImportVerificationEntry {
  id: number
  location: ImportRowLocation
  original: CampaignImportDataRow
  row: CampaignImportDataRow
  originalValue: string
  displayValue: string
  normalizedValue: string
  reason: string
  /** Mã lý do (bảng `campaignImportReasons`); trống với dòng hợp lệ. */
  reasonCode?: ImportReasonCode
  duplicateOf?: ImportRowLocation
}
export interface ImportVerificationResult {
  valid: ImportVerificationEntry[]
  rejected: ImportVerificationEntry[]
  duplicates: ImportVerificationEntry[]
  sourceRowCount: number
  itemCount: number
  limitExceeded: boolean
}
export interface ImportVerificationOptions {
  platform: CampaignImportPlatform
  actionId: string
  kind: ImportSourceKind
  phonePolicy?: ImportPhonePolicy
}

/** Nhập file vào Nhóm data TikTok (mục 2.3 của docs/TIKTOK_COMMENT_SEEDING_PLAN.md): mỗi dòng một tài khoản hoặc một từ khoá. */
export const DATA_GROUP_TIKTOK_PERSON_ACTION = 'data_group_tiktok_person'
export const DATA_GROUP_TIKTOK_KEYWORD_ACTION = 'data_group_tiktok_keyword'
const isKeywordImport = (actionId: string): boolean => actionId === 'facebook_find_data_search' || actionId === DATA_GROUP_TIKTOK_KEYWORD_ACTION

export const importText = (value: unknown): string => value == null ? '' : String(value).trim()
export const importTargetField = (platform: CampaignImportPlatform, actionId: string): 'phone' | 'uid' | 'email' => {
  if (actionId === 'zalo_add_group_member') return 'phone'
  if (actionId === 'data_group_zalo_person_uid' || actionId === DATA_GROUP_TIKTOK_PERSON_ACTION || actionId === DATA_GROUP_TIKTOK_KEYWORD_ACTION) return 'uid'
  const field = getCampaignInputDataRequirement(actionId)?.field
  if (field === 'phone' || field === 'uid' || field === 'email') return field
  return platform === 'zalo' || platform === 'sms' ? 'phone' : platform === 'email' ? 'email' : 'uid'
}

/** Expand only digits present in the source; never round a long identifier through Number. */
function exactScientificInteger(text: string): { value: string; reason: string; code?: ImportReasonCode } | null {
  const scientific = text.match(/^([+-]?)(\d+)(?:\.(\d+))?e([+-]?\d+)$/i)
  if (!scientific) return null
  const digits = scientific[2] + (scientific[3] || '')
  const shift = Number(scientific[4]) - (scientific[3]?.length || 0)
  if (!Number.isSafeInteger(shift) || shift > 0) {
    return { value: '', reason: importReason('PHONE_SCIENTIFIC').message, code: 'PHONE_SCIENTIFIC' }
  }
  if (scientific[1] === '-' || -shift >= digits.length || (shift < 0 && !/^0+$/.test(digits.slice(shift)))) {
    return { value: '', reason: 'Số dạng khoa học không phải số nguyên không âm.', code: 'PHONE_SCIENTIFIC' }
  }
  const integer = shift < 0 ? digits.slice(0, shift) : digits
  // These zeros belong to the mantissa, not to a text identifier supplied as digits.
  return { value: integer.replace(/^0+(?=\d)/, ''), reason: '' }
}

/** Import-only adapter. Runtime, SQL, and background Sheet sync keep their current normalizer. */
export function normalizeImportPhone(raw: unknown, options: { isDate?: boolean } = {}): { value: string; reason: string; code?: ImportReasonCode } {
  const fail = (): { value: string; reason: string; code: ImportReasonCode } => {
    const reason = classifyImportPhoneFailure(raw, options)
    return { value: '', reason: reason.message, code: reason.code }
  }
  if (options.isDate) return fail()
  if (typeof raw === 'number' && (!Number.isSafeInteger(raw) || raw < 0)) return fail()
  let text = importText(raw).replace(/^'/, '').trim()
  if (!text) return fail()
  const scientific = exactScientificInteger(text)
  if (scientific) {
    if (!scientific.value) return { value: '', reason: importReason('PHONE_SCIENTIFIC').message, code: 'PHONE_SCIENTIFIC' }
    text = scientific.value
  } else if (/^[+-]?\d+(?:\.\d+)?e/i.test(text)) {
    return fail()
  }
  if (/^\+?\d+\.0+$/.test(text)) text = text.replace(/\.0+$/, '')
  // Labels outside the phone are harmless; words between numeric groups are not a phone.
  const numericSpan = text.match(/\d[\s\S]*\d/)?.[0] || text
  if (/[^\d\s().+\-\u200b-\u200d\ufeff]/.test(numericSpan)) return fail()
  let digits = text.replace(/\D+/g, '')
  if (/^840\d{9}$/.test(digits)) digits = digits.slice(2)
  else if (/^084\d{9}$/.test(digits)) digits = `0${digits.slice(3)}`
  const value = normalizeVietnamMobilePhone(digits)
  return value ? { value, reason: '' } : fail()
}

/** Một ô có thể chứa nhiều SĐT: tách theo , ; xuống dòng, và theo / khi mọi phần đều đủ dài. */
export function splitImportPhoneParts(text: string): string[] {
  const parts = text.split(/[,;\n\r]/).flatMap(part => {
    const slashParts = part.split('/')
    return slashParts.length > 1 && slashParts.every(piece => piece.replace(/\D/g, '').length >= 9) ? slashParts : [part]
  })
  return parts.map(part => part.trim()).filter(Boolean)
}

export const normalizeImportGroupLink = (value: unknown): string => {
  const raw = importText(value)
  if (!raw) return ''
  try {
    const url = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`)
    const host = url.hostname.replace(/^www\./i, '').toLowerCase()
    const parts = url.pathname.split('/').filter(Boolean)
    const code = (host === 'zalo.me' || host.endsWith('.zalo.me')) && parts[0]?.toLowerCase() === 'g'
      ? parts[1]
      : (host === 'zaloapp.com' || host.endsWith('.zaloapp.com')) && parts[0]?.toLowerCase() === 'qr' && parts[1]?.toLowerCase() === 'g'
        ? parts[2] : ''
    return code ? `https://zalo.me/g/${code}` : ''
  } catch { return '' }
}

const normalizeUid = (value: unknown): { value: string; reason: string; code?: ImportReasonCode } => {
  if (typeof value === 'number' && (!Number.isSafeInteger(value) || value < 0 || isExcelRoundedNumber(value))) {
    return { value: '', reason: importReason('UID_ROUNDED').message, code: 'UID_ROUNDED' }
  }
  const text = importText(value).replace(/\s+/g, '').replace(/\/+$/, '')
  const scientific = exactScientificInteger(text)
  if (scientific) return scientific.value ? scientific : { value: '', reason: importReason('UID_SCIENTIFIC').message, code: 'UID_SCIENTIFIC' }
  return { value: ['uid', 'url', 'link', 'group', 'profile', 'facebook', 'facebookuid'].includes(text.toLowerCase()) ? '' : text, reason: '' }
}
const keyword = (value: unknown): string => {
  const text = importText(value).replace(/\s+/g, ' ')
  return ['keyword', 'keywords', 'tu khoa', 'từ khóa', 'search', 'tìm kiếm'].includes(text.toLowerCase()) ? '' : text
}
const isBlankRow = (row: ImportCell[]) => row.every(cell => !importText(cell.value) && !cell.text.trim())
export const importHeader = (value: unknown): string => importText(value).toLowerCase().normalize('NFD')
  .replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/[^a-z0-9]/g, '')
const ALIASES: Record<ImportField, string[]> = {
  name: ['ten', 'hoten', 'hovaten', 'tenkh', 'tenkhach', 'tenkhachhang', 'hotenkhachhang', 'fullname', 'name'],
  uid: ['uid', 'zalouid', 'uidzalo', 'url', 'link', 'userid', 'groupid', 'profile', 'facebookuid'],
  phone: ['sdt', 'phone', 'mobile', 'sodienthoai', 'dienthoai', 'phonenumber'],
  email: ['email', 'emailaddress', 'mail'],
  info1: ['info1'], info2: ['info2'], info3: ['info3'], info4: ['info4'], info5: ['info5']
}
const targetAliases = (actionId: string, field: ImportField): string[] => isKeywordImport(actionId)
  ? ['keyword', 'keywords', 'tukhoa', 'search', 'timkiem']
  : actionId === DATA_GROUP_TIKTOK_PERSON_ACTION
    ? [...ALIASES[field], 'tiktok', 'taikhoan', 'taikhoantiktok', 'linktiktok', 'idtiktok', 'tiktokid', 'username', 'account']
  : actionId === 'zalo_join_group_link' || actionId === 'facebook_join_group'
    ? [...ALIASES[field], 'group', 'grouplink', 'groupurl', 'linkgroup', 'linknhom', 'linkgroupzalo'] : ALIASES[field]

/** Shared header vocabulary for CSV structure detection; does not choose or skip data columns. */
export function importHeaderField(value: unknown): ImportField | undefined {
  const label = importHeader(value)
  return IMPORT_FIELDS.find(field => ALIASES[field].includes(label))
    ?? (targetAliases('facebook_find_data_search', 'uid').includes(label)
      || targetAliases('zalo_join_group_link', 'uid').includes(label) ? 'uid' : undefined)
}

export function hasImportTextHeader(text: string, platform: CampaignImportPlatform, actionId: string): boolean {
  const firstLine = text.replace(/\r\n?/g, '\n').split('\n')[0]
  return targetAliases(actionId, importTargetField(platform, actionId)).includes(importHeader(firstLine))
}

export function detectImportColumns(table: ImportTable, platform: CampaignImportPlatform, actionId: string): { mapping: ImportColumnMap; hasHeader: boolean; headerIndex: number } {
  const target = importTargetField(platform, actionId)
  const matches = (row: ImportCell[] | undefined, index: number): boolean => {
    if (!row || row[index]?.error) return false
    const value = row[index]?.value
    if (target === 'phone') return splitImportPhoneParts(importText(value)).some(part => normalizeImportPhone(part).value)
    if (target === 'email') return isValidEmailInputDataValue(importText(value).toLowerCase())
    if (isZaloUidImportAction(actionId) || actionId === 'data_group_zalo_person_uid') return !!normalizeZaloImportUid(value)
    if (actionId === 'zalo_join_group_link') return !!normalizeImportGroupLink(value)
    if (actionId === DATA_GROUP_TIKTOK_PERSON_ACTION) return normalizeTiktokUsername(value).ok
    return !!importText(value) && (isKeywordImport(actionId) || !/\s/.test(importText(value)))
  }
  const aliases = targetAliases(actionId, target)
  const width = table.rows.reduce((max, row) => Math.max(max, row.length), 0)
  // The header usually is row 1; a title block above it (merged cells, report name) pushes it down.
  // Accept a lower header only when no row above it already holds a recipient.
  let headerIndex = -1
  for (let index = 0; index < Math.min(20, table.rows.length); index++) {
    if ((table.rows[index] || []).some(cell => aliases.includes(importHeader(cell.text)))) { headerIndex = index; break }
    if (Array.from({ length: width }, (_, column) => matches(table.rows[index], column)).some(Boolean)) break
  }
  const hasHeader = headerIndex >= 0
  const mapping: ImportColumnMap = {}
  if (hasHeader) {
    const header = (table.rows[headerIndex] || []).map(cell => importHeader(cell.text))
    for (const field of IMPORT_FIELDS) {
      const fieldAliases = field === target ? aliases : ALIASES[field]
      const indexes = header.flatMap((label, index) => fieldAliases.includes(label) ? [index] : [])
      if (indexes.length === 1) mapping[field] = indexes[0]
    }
  } else {
    const scores = Array.from({ length: width }, (_, index) => table.rows.slice(0, 10).filter(row => matches(row, index)).length)
    const best = Math.max(0, ...scores)
    if (best > 0 && scores.filter(score => score === best).length === 1) mapping[target] = scores.indexOf(best)
  }
  return { mapping, hasHeader, headerIndex: Math.max(0, headerIndex) }
}

export function templateImportSchema(table: ImportTable): { headerIndex: number; mapping: ImportColumnMap } | null {
  for (let index = 0; index < Math.min(20, table.rows.length); index++) {
    const row = table.rows[index]
    if (IMPORT_FIELDS.every((field, col) => ALIASES[field].includes(importHeader(row[col]?.text)))) {
      return { headerIndex: index, mapping: Object.fromEntries(IMPORT_FIELDS.map((field, col) => [field, col])) }
    }
  }
  return null
}

export function mapImportTable(table: ImportTable, mapping: ImportColumnMap, startIndex: number, source: string): ImportSourceRow[] {
  const result: ImportSourceRow[] = []
  for (let index = startIndex; index < table.rows.length; index++) {
    const cells = table.rows[index]
    if (isBlankRow(cells)) continue
    const data: ImportSourceRow['data'] = {}, display: ImportSourceRow['display'] = {}, errors: ImportSourceRow['errors'] = {}, dates: ImportSourceRow['dates'] = {}
    for (const field of IMPORT_FIELDS) {
      const column = mapping[field]
      if (column === undefined) continue
      const cell = cells[column]
      data[field] = field === 'phone' || field === 'uid' ? cell?.value ?? '' : cell?.text ?? ''
      display[field] = cell?.text ?? ''
      if (cell?.error) errors[field] = cell.error
      if (cell?.date) dates[field] = true
    }
    result.push({ data, display, errors, dates, location: { source, sheet: table.name, row: table.rowNumbers[index] ?? index + 1, item: 1 } })
    if (result.length > IMPORT_MAX_ROWS) throw new Error(IMPORT_LIMIT_MESSAGE)
  }
  return result
}

export function textImportRows(text: string, platform: CampaignImportPlatform, actionId: string, source: string,
  skipHeader = hasImportTextHeader(text, platform, actionId)): ImportSourceRow[] {
  const target = importTargetField(platform, actionId)
  return text.replace(/\r\n?/g, '\n').split('\n').flatMap((line, row) => (skipHeader && row === 0 ? [] : line.split(target === 'phone' ? /[,;]/ : /,/).flatMap(part => target === 'phone' ? splitImportPhoneParts(part) : [part]))
    .map(part => part.trim()).filter(Boolean).map((value, item) => ({
      data: { [target]: value }, location: { source, sheet: '', row: row + 1, item: item + 1 }
    })))
}

export function imageImportRows(rows: unknown[], platform: CampaignImportPlatform, actionId: string): ImportSourceRow[] {
  const first = (...values: unknown[]): ImportValue => {
    const value = values.find(value => importText(value))
    return typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean' ? value : value == null ? '' : JSON.stringify(value)
  }
  const target = importTargetField(platform, actionId)
  return rows.flatMap((value, index) => {
    const row = value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : { value }
    // Match the legacy action-specific alias order without normalizing or dropping rows here.
    const uid = actionId === 'zalo_join_group_link'
      ? first(row.uid, row.url, row.link, row.groupLink, row.zaloGroupLink, row.zalo_group_link, row.value, row.name)
      : actionId === 'facebook_join_group'
        ? first(row.uid, row.url, row.link, row.group, row.groupLink, row.facebookGroupLink, row.facebook_group_link,
          row.group_id, row.groupId, row.value, row.name)
        : isKeywordImport(actionId)
          ? first(row.uid, row.keyword, row.keywords, row.search, row.query, row.tuKhoa, row['tu khoa'], row['từ khóa'], row.value, row.name)
          : first(row.uid, row.userId, row.user_id, row.url, row.link, row.groupLink, row.groupId, row.group_id,
            row.profileUrl, row.facebookUrl, ...(actionId === DATA_GROUP_TIKTOK_PERSON_ACTION ? [row.username, row.account, row.tiktok] : []),
            target === 'uid' ? row.value : '')
    const data: ImportSourceRow['data'] = {
      name: first(row.name, row.fullname, row.fullName, row.ten, row.contactName),
      phone: first(row.phone, row.mobile, row.sdt, row.soDienThoai, target === 'phone' ? row.value : ''),
      uid,
      email: first(row.email, row.mail, target === 'email' ? row.value : '')
    }
    for (const key of IMPORT_FIELDS.filter(key => key.startsWith('info'))) data[key] = first(row[key], row[`I${key.slice(1)}`])
    return Object.values(row).some(value => importText(value))
      ? [{ data, rawRecord: JSON.stringify(value), location: { source: 'Ảnh (dữ liệu AI trả về)', sheet: '', row: index + 1, item: 1 } }] : []
  })
}

export function verifyImportRows(rows: ImportSourceRow[], options: ImportVerificationOptions): ImportVerificationResult {
  const { actionId, platform, kind } = options
  const target = importTargetField(platform, actionId)
  const sourceRowCount = new Set(rows.map(row => JSON.stringify([row.location.source, row.location.sheet, row.location.row]))).size
  if (sourceRowCount > IMPORT_MAX_ROWS) throw new Error(IMPORT_LIMIT_MESSAGE)
  const result: ImportVerificationResult = { valid: [], rejected: [], duplicates: [], sourceRowCount, itemCount: 0, limitExceeded: false }
  const seen = new Map<string, ImportVerificationEntry>()
  const tablePolicy = ['excel', 'akabizTemplate', 'sheet'].includes(kind) ? options.phonePolicy || 'first' : 'all'
  for (const source of rows) {
    const original = Object.fromEntries(IMPORT_FIELDS.map(field => [field, source.display?.[field] ?? importText(source.data[field])])) as CampaignImportDataRow
    let raw = source.data[target]
    let sourceField: ImportField = target
    if (!source.errors?.[target] && !importText(raw) && (actionId === 'facebook_join_group' || isKeywordImport(actionId) || actionId === 'data_group_zalo_person_uid' || actionId === DATA_GROUP_TIKTOK_PERSON_ACTION
      || (kind === 'akabizTemplate' && ['zalo_join_group_link', 'facebook_comment_seeding_post', 'zalo_add_group_member'].includes(actionId)))) {
      raw = source.data.name
      sourceField = 'name'
    }
    const cellError = source.errors?.[sourceField]
    const isDate = !!source.dates?.[sourceField]
    const parts: unknown[] = !cellError && !isDate && target === 'phone' && typeof raw === 'string'
      ? splitImportPhoneParts(raw) : [raw]
    if (!parts.length) parts.push('')
    let tookFirst = false
    for (let partIndex = 0; partIndex < parts.length; partIndex++) {
      const part = parts[partIndex]
      const row: CampaignImportDataRow = { ...original }
      let normalizedValue = '', reason = '', key = ''
      let reasonCode: ImportReasonCode | undefined
      if (cellError) {
        reasonCode = 'CELL_FORMULA_ERROR'
        reason = importReason('CELL_FORMULA_ERROR', { error: cellError }).message
        row[target] = ''
      } else if (target === 'phone') {
        const phone = normalizeImportPhone(part, { isDate })
        normalizedValue = phone.value
        reason = phone.reason
        reasonCode = phone.code
        row.phone = phone.value
        row.phoneCarrier = getVietnamMobileCarrier(phone.value) || null
        if (kind !== 'akabizTemplate' || actionId === 'zalo_add_group_member') { row.uid = ''; row.email = '' }
        if (actionId === 'zalo_add_group_member' && normalizeImportPhone(row.name).value === phone.value) row.name = ''
        if (parts.length > 1 && tablePolicy === 'discard') { reasonCode = 'PHONE_POLICY_DISCARD'; reason = importReason(reasonCode).message }
        else if (phone.value && tablePolicy === 'first') {
          if (tookFirst) { reasonCode = 'PHONE_POLICY_FIRST'; reason = importReason(reasonCode).message }
          else tookFirst = true
        }
      } else if (target === 'email') {
        normalizedValue = importText(part).toLowerCase()
        if (!isValidEmailInputDataValue(normalizedValue)) {
          reasonCode = normalizedValue ? 'EMAIL_FORMAT' : 'EMAIL_EMPTY'
          normalizedValue = ''; reason = importReason(reasonCode).message
        }
        row.email = normalizedValue
        if (kind !== 'akabizTemplate') { row.uid = ''; row.phone = '' }
      } else {
        if (isZaloUidImportAction(actionId) || actionId === 'data_group_zalo_person_uid') {
          // Excel keeps 15 digits: a numeric cell from 10^15 up already lost its last digits.
          const issue = isExcelRoundedNumber(part) ? 'UID_ROUNDED' : zaloImportUidIssue(part)
          normalizedValue = issue ? '' : normalizeZaloImportUid(part)
          if (issue) { reasonCode = issue; reason = importReason(issue).message }
        } else if (actionId === 'zalo_join_group_link') {
          normalizedValue = normalizeImportGroupLink(part)
          if (!normalizedValue && importText(part)) { reasonCode = 'GROUP_LINK_FORMAT'; reason = importReason(reasonCode).message }
        } else if (actionId === DATA_GROUP_TIKTOK_PERSON_ACTION) {
          const account = normalizeTiktokUsername(part)
          if (account.ok) normalizedValue = account.username
          else if (account.reason === 'empty') { reasonCode = 'TARGET_MISSING'; reason = importReason('TARGET_MISSING', { label: 'tài khoản TikTok' }).message }
          else { const text = TIKTOK_TARGET_REJECTION_TEXT[account.reason]; reason = `${text.charAt(0).toUpperCase()}${text.slice(1)}.` }
        } else if (isKeywordImport(actionId)) {
          normalizedValue = keyword(part)
          if (actionId === DATA_GROUP_TIKTOK_KEYWORD_ACTION) normalizedValue = normalizeTiktokKeyword(normalizedValue) || ''
          if (!normalizedValue) { reasonCode = 'KEYWORD_EMPTY'; reason = importReason(reasonCode).message }
        } else {
          const uid = normalizeUid(part)
          normalizedValue = uid.value
          reason = uid.reason
          reasonCode = uid.code
        }
        if (!normalizedValue && !reason) {
          reasonCode = 'TARGET_MISSING'
          reason = importReason('TARGET_MISSING', { label: getCampaignInputDataRequirement(actionId)?.label || 'UID' }).message
        }
        row.uid = normalizedValue
        if (kind !== 'akabizTemplate' || isZaloUidImportAction(actionId) || ['data_group_zalo_person_uid', DATA_GROUP_TIKTOK_PERSON_ACTION, DATA_GROUP_TIKTOK_KEYWORD_ACTION, 'zalo_join_group_link', 'facebook_join_group', 'facebook_find_data_search', 'facebook_comment_seeding_post'].includes(actionId)) { row.phone = ''; row.email = '' }
        if (isKeywordImport(actionId) || (actionId === 'facebook_comment_seeding_post' && kind === 'akabizTemplate')) row.name = ''
        else if (['data_group_zalo_person_uid', DATA_GROUP_TIKTOK_PERSON_ACTION, 'zalo_join_group_link', 'facebook_join_group'].includes(actionId) && importText(row.name) === importText(part)) row.name = ''
      }
      key = isKeywordImport(actionId) || target === 'email' || kind === 'akabizTemplate' ? normalizedValue.toLowerCase() : normalizedValue
      const entry: ImportVerificationEntry = {
        id: ++result.itemCount,
        location: { ...source.location, item: parts.length > 1 ? partIndex + 1 : source.location.item },
        original: { ...original, [target]: importText(part) }, row,
        originalValue: importText(raw) || source.rawRecord || '', displayValue: source.display?.[target] ?? importText(raw), normalizedValue, reason,
        ...(reasonCode && reason ? { reasonCode } : {})
      }
      if (reason || !key) {
        if (!entry.reason) { entry.reasonCode = 'TARGET_MISSING'; entry.reason = importReason('TARGET_MISSING', { label: getCampaignInputDataRequirement(actionId)?.label || 'người nhận' }).message }
        result.rejected.push(entry)
      } else if (seen.has(key)) {
        entry.reasonCode = 'DUPLICATE_IN_FILE'
        entry.reason = importReason('DUPLICATE_IN_FILE').message
        entry.duplicateOf = seen.get(key)!.location
        result.duplicates.push(entry)
      } else { seen.set(key, entry); result.valid.push(entry) }
    }
  }
  result.limitExceeded = result.valid.length > IMPORT_MAX_ROWS
  return result
}

export function importLocationLabel(location: ImportRowLocation): string {
  return `${location.source}${location.sheet ? ` · ${location.sheet}` : ''} · dòng ${location.row}${location.item > 1 ? ` · mục ${location.item}` : ''}`
}

export function importExportMatrix(report: ImportVerificationResult, group: ImportResultGroup): string[][] {
  return [
    ['Fullname', 'Uid', 'Mobile', 'Email', 'Info1', 'Info2', 'Info3', 'Info4', 'Info5', 'Nguồn', 'Sheet', 'Dòng gốc', 'Mục trong dòng', 'Giá trị gốc', 'Giá trị hiển thị ban đầu', 'Giá trị chuẩn hóa', ...(group === 'valid' ? [] : ['Lý do', 'Cách sửa']), ...(group === 'duplicates' ? ['Trùng với dòng'] : [])],
    ...report[group].map(entry => [
      ...IMPORT_FIELDS.map(field => importText((group === 'valid' ? entry.row : entry.original)[field])),
      entry.location.source, entry.location.sheet, String(entry.location.row), String(entry.location.item), entry.originalValue, entry.displayValue, entry.normalizedValue,
      ...(group === 'valid' ? [] : [entry.reason, importReasonFix(entry.reasonCode)]), ...(group === 'duplicates' ? [entry.duplicateOf ? importLocationLabel(entry.duplicateOf) : ''] : [])
    ])
  ]
}

/** Mục hợp lệ nhưng đã có ở chiến dịch khác (V491): nhóm thứ tư khi khách chọn lọc trùng với chiến dịch khác. Như WebApp campaign-core. */
export interface ImportExistingEntry extends ImportVerificationEntry {
  existing: InputDuplicateItem
}

/** Tách khỏi danh sách hợp lệ các SĐT máy chủ báo đã có; giữ thứ tự, không đổi nhóm lỗi/trùng trong file. */
export function splitExistingImportEntries(report: ImportVerificationResult, items: readonly InputDuplicateItem[]):
  { report: ImportVerificationResult; existing: ImportExistingEntry[] } {
  const byPhone = new Map(items.map(item => [item.phone, item]))
  const valid: ImportVerificationEntry[] = []
  const existing: ImportExistingEntry[] = []
  for (const entry of report.valid) {
    const item = byPhone.get(entry.row.phone || entry.normalizedValue)
    if (item) existing.push({ ...entry, reason: 'Đã có ở chiến dịch khác trong khoảng thời gian đã chọn.', existing: item })
    else valid.push(entry)
  }
  return { report: { ...report, valid, limitExceeded: valid.length > IMPORT_MAX_ROWS }, existing }
}

/** File "Đã có ở chiến dịch khác": 9 cột template đầu (nhập lại được) + nơi đã có. */
export function importExistingExportMatrix(entries: readonly ImportExistingEntry[]): string[][] {
  return [
    ['Fullname', 'Uid', 'Mobile', 'Email', 'Info1', 'Info2', 'Info3', 'Info4', 'Info5', 'Nguồn', 'Sheet', 'Dòng gốc', 'Mục trong dòng',
      'Đã có ở chiến dịch (gần nhất)', 'Tài khoản', 'Ngày tải lên', 'Trạng thái', 'Số chiến dịch có số này', 'Số lần đã tải lên'],
    ...entries.map(entry => {
      const latest = entry.existing.latest
      return [
        ...IMPORT_FIELDS.map(field => importText(entry.row[field])),
        entry.location.source, entry.location.sheet, String(entry.location.row), String(entry.location.item),
        latest.campaignDeleted ? `${latest.campaignName} (đã xóa)` : latest.campaignName,
        latest.accountName,
        `${formatVietnamDate(latest.uploadedAt)} ${formatVietnamTime(latest.uploadedAt)}`.trim(),
        inputDuplicateStatusLabel(latest),
        String(entry.existing.campaignCount),
        String(entry.existing.matchCount)
      ]
    })
  ]
}

const IMPORT_TEMPLATE_HEADERS = ['Fullname', 'Uid', 'Mobile', 'Email', 'Info1', 'Info2', 'Info3', 'Info4', 'Info5']

/** "Thêm data" → danh sách chờ thêm: 9 cột template (nhập lại được), dùng cho file "Đã có trong chiến dịch này". Như WebApp campaign-core. */
export function pendingRowsExportMatrix(rows: readonly Partial<Record<ImportField, unknown>>[]): string[][] {
  return [IMPORT_TEMPLATE_HEADERS, ...rows.map(row => IMPORT_FIELDS.map(field => importText(row[field])))]
}

/** "Thêm data" → Kiểm tra trùng: 9 cột template + nơi số đó đã có (dòng chờ thêm không còn vị trí nguồn). Như WebApp campaign-core. */
export function pendingExistingExportMatrix(entries: readonly { row: Partial<Record<ImportField, unknown>>; existing: InputDuplicateItem }[]): string[][] {
  return [
    [...IMPORT_TEMPLATE_HEADERS, 'Đã có ở chiến dịch (gần nhất)', 'Tài khoản', 'Ngày tải lên', 'Trạng thái', 'Số chiến dịch có số này', 'Số lần đã tải lên'],
    ...entries.map(({ row, existing }) => {
      const latest = existing.latest
      return [
        ...IMPORT_FIELDS.map(field => importText(row[field])),
        latest.campaignDeleted ? `${latest.campaignName} (đã xóa)` : latest.campaignName,
        latest.accountName,
        `${formatVietnamDate(latest.uploadedAt)} ${formatVietnamTime(latest.uploadedAt)}`.trim(),
        inputDuplicateStatusLabel(latest),
        String(existing.campaignCount),
        String(existing.matchCount)
      ]
    })
  ]
}
