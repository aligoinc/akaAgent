import {
  checkZaloMediaForm,
  zaloFormMediaItems,
  zaloMediaSaveBlockMessage,
  ZALO_BROWSER_MEDIA_ERROR_CODE,
  ZALO_MEDIA_MESSAGE_ACTION_IDS,
  type ZaloMediaFormCheckInput
} from '../../shared/zaloMediaFormCheck'

/**
 * Chặn lưu chiến dịch Zalo gửi video / tệp bằng tài khoản Zalo trình duyệt ở đường lưu từ giao diện (IPC tạo / sửa chiến dịch), V8 của
 * docs/ZALO_VIDEO_SEND_PLAN.md: tài khoản này chỉ gửi được ảnh, lúc chạy engine tạm dừng chiến dịch (CFG10) còn bộ chạy cũ đóng từng người
 * nhận. Cùng luật với API Web (`zaloMediaFormGuard.ts` của WebApp). Sửa chiến dịch chỉ chặn khi lần lưu đổi tệp sẽ gửi, loại chiến dịch hoặc
 * tài khoản, nên chiến dịch cũ đang lưu sẵn video vẫn sửa được lịch, giới hạn. Chỉ đọc tài khoản khi chiến dịch có tệp sẽ gửi.
 */

type AccountKind = { isZaloShowWeb?: boolean | null; isZaloServer?: boolean | null } | null | undefined

export class CampaignZaloMediaError extends Error {
  readonly code = ZALO_BROWSER_MEDIA_ERROR_CODE
  constructor(message: string, readonly files: string[]) {
    super(message)
    this.name = 'CampaignZaloMediaError'
  }
}

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {}
}

export function isZaloBrowserAccount(account: AccountKind): boolean {
  return account?.isZaloShowWeb === true && account.isZaloServer !== true
}

export function zaloMediaFormInput(actionId: unknown, browserAccount: boolean, images: unknown, extraSettings: unknown): ZaloMediaFormCheckInput {
  const extra = record(extraSettings)
  const id = typeof actionId === 'string' ? actionId : ''
  return {
    actionId: id,
    browserAccount,
    imageOption: typeof extra.imageOption === 'string' ? extra.imageOption : null,
    images: Array.isArray(images) ? images : [],
    advancedContentEnabled: extra.advancedContentEnabled === true,
    advancedContentItems: Array.isArray(extra.advancedContentItems) ? extra.advancedContentItems as ZaloMediaFormCheckInput['advancedContentItems'] : [],
    enableMessage: id === 'zalo_message_phone' ? extra.enableMessage === true : null
  }
}

/** Chiến dịch có tệp sẽ gửi ở loại chiến dịch nhắn tin Zalo không (không có thì khỏi đọc tài khoản). */
function hasZaloMedia(input: ZaloMediaFormCheckInput): boolean {
  if (!ZALO_MEDIA_MESSAGE_ACTION_IDS.has(String(input.actionId || ''))) return false
  if (input.actionId === 'zalo_message_phone' && input.enableMessage === false) return false
  return zaloFormMediaItems(input).length > 0
}

function throwIfBlocked(input: ZaloMediaFormCheckInput, before: ZaloMediaFormCheckInput | null): void {
  const message = zaloMediaSaveBlockMessage(input, before)
  if (message) throw new CampaignZaloMediaError(message, checkZaloMediaForm(input).browserUnsupported.slice(0, 50))
}

export async function assertZaloMediaOnCreate(
  campaign: { actionId?: unknown; accountId?: unknown; images?: unknown; extraSettings?: unknown } | null | undefined,
  loadAccount: (id: number) => Promise<AccountKind>
): Promise<void> {
  const input = zaloMediaFormInput(campaign?.actionId, false, campaign?.images, campaign?.extraSettings)
  const accountId = Number(campaign?.accountId)
  if (!hasZaloMedia(input) || !Number.isSafeInteger(accountId) || accountId <= 0) return
  throwIfBlocked({ ...input, browserAccount: isZaloBrowserAccount(await loadAccount(accountId)) }, null)
}

export async function assertZaloMediaOnUpdate(
  updates: { actionId?: unknown; accountId?: unknown; images?: unknown; extraSettings?: unknown },
  before: { actionId?: unknown; accountId?: unknown; images?: unknown; extraSettings?: unknown } | null | undefined,
  loadAccount: (id: number) => Promise<AccountKind>
): Promise<void> {
  if (!before) return
  const touches = updates.actionId !== undefined || updates.accountId !== undefined || updates.images !== undefined || updates.extraSettings !== undefined
  if (!touches) return
  const actionId = typeof updates.actionId === 'string' ? updates.actionId : before.actionId
  const images = Array.isArray(updates.images) ? updates.images : before.images
  const extra = updates.extraSettings && typeof updates.extraSettings === 'object' ? updates.extraSettings : before.extraSettings
  const next = zaloMediaFormInput(actionId, false, images, extra)
  if (!hasZaloMedia(next)) return
  const beforeAccountId = Number(before.accountId)
  const nextAccountId = updates.accountId !== undefined && updates.accountId !== null ? Number(updates.accountId) : beforeAccountId
  if (!Number.isSafeInteger(nextAccountId) || nextAccountId <= 0) return
  const nextBrowser = isZaloBrowserAccount(await loadAccount(nextAccountId))
  const beforeBrowser = nextAccountId === beforeAccountId
    ? nextBrowser
    : Number.isSafeInteger(beforeAccountId) && beforeAccountId > 0 ? isZaloBrowserAccount(await loadAccount(beforeAccountId)) : false
  throwIfBlocked({ ...next, browserAccount: nextBrowser }, zaloMediaFormInput(before.actionId, beforeBrowser, before.images, before.extraSettings))
}
