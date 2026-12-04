/** Direct campaign uploads use Zalo UIDs, independently of the group-member picker. */
export const isZaloUidImportAction = (actionId?: string | null): boolean =>
  actionId === 'zalo_message_group_member'

/** A Vietnamese mobile number (with or without the leading 0 / 84) typed into a UID column. */
export const looksLikeVietnamMobileDigits = (digits: string): boolean =>
  /^(?:0|84)?(?:[35789]\d{8}|1[2689]\d{8})$/.test(digits)

export type ZaloImportUidIssue = 'UID_EMPTY' | 'UID_ROUNDED' | 'UID_LOOKS_PHONE' | 'UID_INVALID'

/** Why a value is not a usable Zalo UID; null when it is. */
export const zaloImportUidIssue = (value: unknown): ZaloImportUidIssue | null => {
  // A rounded Excel/JSON number cannot be recovered into the original recipient.
  if (typeof value === 'number' && (!Number.isSafeInteger(value) || value < 0)) return 'UID_ROUNDED'
  if (typeof value !== 'string' && typeof value !== 'number') return 'UID_EMPTY'
  const uid = String(value).replace(/\s+/g, '')
  if (!uid) return 'UID_EMPTY'
  if (!/^\d{5,30}$/.test(uid)) return 'UID_INVALID'
  // Zalo UIDs are 16–19 digits; a phone here would only fail later at send time (DAT02).
  if (looksLikeVietnamMobileDigits(uid)) return 'UID_LOOKS_PHONE'
  return null
}

export const normalizeZaloImportUid = (value: unknown): string =>
  zaloImportUidIssue(value) ? '' : String(value).replace(/\s+/g, '')
