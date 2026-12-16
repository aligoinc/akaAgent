import type { AuthEntitlementFeature, AuthEntitlements, CampaignAction } from '../../../shared/types'
import { isWebAccountPlatform, isWebFindDataAction, isWebScanActionCode } from '../../../shared/webScan'
import { isTiktokActionCode, isTiktokPlatform } from '../../../shared/tiktok'
import { isTiktokCampaignAction } from '../../../shared/tiktokMessage'
import { isListingPostAction } from '../../../shared/listingPost'
import { useAuthStore } from '../stores/authStore'

/** Quét data website (V618): tổ chức bật web_scan.campaigns, chốt lúc đăng nhập (AuthUser.webScanEnabled); không theo gói. */
export function isWebScanEnabled(): boolean {
  return useAuthStore.getState().user?.webScanEnabled === true
}

/** TikTok - Comment seeding (V758): tổ chức bật tiktok.campaigns, chốt lúc đăng nhập (AuthUser.tiktokEnabled); không theo gói. */
export function isTiktokEnabled(): boolean {
  return useAuthStore.getState().user?.tiktokEnabled === true
}

/** Đăng tin BĐS (V738): tổ chức bật web_post.campaigns, chốt lúc đăng nhập (AuthUser.webPostEnabled). */
export function isWebPostEnabled(): boolean {
  return useAuthStore.getState().user?.webPostEnabled === true
}

const DEFAULT_DAILY_SEND_LIMITS: AuthEntitlements['dailySendLimits'] = {
  facebookCore: null,
  facebookFanpage: null,
  email: null,
  zalo: null,
  sms: null
}

const DEFAULT_ACCOUNT_LIMITS: AuthEntitlements['accountLimits'] = {
  facebookCore: null,
  facebookFanpage: null,
  email: null,
  zalo: null,
  sms: null
}

export const FACEBOOK_FANPAGE_CAMPAIGN_ACTION_IDS = new Set([
  'facebook_page_post',
  'facebook_page_to_message'
])

export const ZALO_CAMPAIGN_ACTION_IDS = new Set([
  'zalo_message_phone',
  'zalo_message_friend',
  'zalo_message_birthday',
  'zalo_message_group_member',
  'zalo_message_group_realtime',
  'zalo_message_remarketing_customer',
  'zalo_message_friend_recommendation',
  'zalo_message_group',
  'zalo_add_group_member',
  'zalo_join_group_link',
  'zalo_cancel_sent_friend_request'
])

export const FACEBOOK_FANPAGE_ACCOUNT_ACTION_CODES = new Set([
  'fb_post_page',
  'fb_message_page_inbox_customer'
])

export const ZALO_ACCOUNT_ACTION_CODES = new Set([
  'zalo_find_phone_user',
  'zalo_message_friend',
  'zalo_message_group',
  'zalo_message_stranger',
  'zalo_add_friend',
  'zalo_add_group_member',
  'zalo_join_group_link',
  'zalo_cancel_sent_friend_request',
  'zalo_tag_contact',
  'zalo_change_alias'
])

const ZALO_FIND_PHONE_ACTION_CODE = 'zalo_find_phone_user'
const SMS_SEND_ACTION_ID = 'sms_send'
const VOICE_CALL_ACTION_ID = 'voice_call'

export function normalizeEntitlements(entitlements?: Partial<AuthEntitlements> | null): AuthEntitlements {
  const facebookEnabled = !!(entitlements?.facebookCore || entitlements?.facebookFanpage)
  const facebookDailySendLimit = getMergedFacebookSnapshotLimit(
    entitlements?.facebookCore,
    entitlements?.dailySendLimits?.facebookCore,
    entitlements?.facebookFanpage,
    entitlements?.dailySendLimits?.facebookFanpage
  )
  const facebookAccountLimit = getMergedFacebookSnapshotLimit(
    entitlements?.facebookCore,
    entitlements?.accountLimits?.facebookCore,
    entitlements?.facebookFanpage,
    entitlements?.accountLimits?.facebookFanpage
  )
  return {
    facebookCore: facebookEnabled,
    facebookFanpage: facebookEnabled,
    email: !!entitlements?.email,
    zalo: !!entitlements?.zalo,
    sms: !!entitlements?.sms,
    dailySendLimits: {
      ...DEFAULT_DAILY_SEND_LIMITS,
      ...(entitlements?.dailySendLimits || {}),
      facebookCore: facebookEnabled ? facebookDailySendLimit : null,
      facebookFanpage: facebookEnabled ? facebookDailySendLimit : null
    },
    accountLimits: {
      ...DEFAULT_ACCOUNT_LIMITS,
      ...(entitlements?.accountLimits || {}),
      facebookCore: facebookEnabled ? facebookAccountLimit : null,
      facebookFanpage: facebookEnabled ? facebookAccountLimit : null
    }
  }
}

function normalizePositiveInteger(value: unknown): number | null {
  const parsed = Math.floor(Number(value))
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null
}

function getMaximumLimitWithUnlimited(values: unknown[]): number | null {
  if (values.length === 0) return null
  const normalizedValues = values
    .map(normalizePositiveInteger)
  if (normalizedValues.some(value => value === null)) return null
  return Math.max(...normalizedValues as number[])
}

function getMergedFacebookSnapshotLimit(
  facebookCoreEnabled: boolean | undefined,
  facebookCoreValue: unknown,
  facebookFanpageEnabled: boolean | undefined,
  facebookFanpageValue: unknown
): number | null {
  const enabledValues: unknown[] = []
  if (facebookCoreEnabled) enabledValues.push(facebookCoreValue)
  if (facebookFanpageEnabled) enabledValues.push(facebookFanpageValue)
  return getMaximumLimitWithUnlimited(enabledValues)
}

export function canUsePlatform(
  platform: string | null | undefined,
  entitlements?: Partial<AuthEntitlements> | null
): boolean {
  if (isWebAccountPlatform(platform)) return isWebScanEnabled() || isWebPostEnabled()
  if (isTiktokPlatform(platform)) return isTiktokEnabled()
  const normalized = normalizeEntitlements(entitlements)
  switch (String(platform || '').trim().toLowerCase()) {
    case 'email':
      return normalized.email
    case 'zalo':
      return normalized.zalo
    case 'sms':
      return normalized.sms
    case 'facebook':
      return normalized.facebookCore || normalized.facebookFanpage
    default:
      return false
  }
}

export function canUseCampaignAction(
  action: Pick<CampaignAction, 'id' | 'flatformType'> | null | undefined,
  entitlements?: Partial<AuthEntitlements> | null
): boolean {
  if (!action) return false
  if (isListingPostAction(action.id)) return isWebPostEnabled()
  if (isTiktokCampaignAction(action.id) || isTiktokPlatform(action.flatformType)) return isTiktokEnabled()
  if (isWebFindDataAction(action.id) || isWebAccountPlatform(action.flatformType)) return isWebScanEnabled()
  const normalized = normalizeEntitlements(entitlements)
  if (action.id === SMS_SEND_ACTION_ID || action.id === VOICE_CALL_ACTION_ID || action.flatformType === 'sms') return normalized.sms
  if (action.id === 'email_send' || action.flatformType === 'email') return normalized.email
  if (ZALO_CAMPAIGN_ACTION_IDS.has(action.id) || action.flatformType === 'zalo') return normalized.zalo
  if (FACEBOOK_FANPAGE_CAMPAIGN_ACTION_IDS.has(action.id)) return normalized.facebookFanpage
  return normalized.facebookCore
}

export function getCampaignActionFeature(
  action: Pick<CampaignAction, 'id' | 'flatformType'> | null | undefined
): AuthEntitlementFeature {
  const actionId = String(action?.id || '').trim()
  const flatformType = String(action?.flatformType || '').trim().toLowerCase()
  if (actionId === SMS_SEND_ACTION_ID || actionId === VOICE_CALL_ACTION_ID || flatformType === 'sms') return 'sms'
  if (actionId === 'email_send' || flatformType === 'email') return 'email'
  if (ZALO_CAMPAIGN_ACTION_IDS.has(actionId) || flatformType === 'zalo') return 'zalo'
  if (FACEBOOK_FANPAGE_CAMPAIGN_ACTION_IDS.has(actionId)) return 'facebookFanpage'
  return 'facebookCore'
}

export function getAccountActionFeature(
  actionCode?: string | null,
  flatformType?: string | null
): AuthEntitlementFeature {
  const normalizedActionCode = String(actionCode || '').trim()
  const normalizedPlatform = String(flatformType || '').trim().toLowerCase()
  if (normalizedPlatform === 'sms' || normalizedActionCode === SMS_SEND_ACTION_ID || normalizedActionCode === VOICE_CALL_ACTION_ID) return 'sms'
  if (normalizedPlatform === 'email' || normalizedActionCode === 'email_send') return 'email'
  if (normalizedPlatform === 'zalo' || ZALO_ACCOUNT_ACTION_CODES.has(normalizedActionCode)) return 'zalo'
  if (FACEBOOK_FANPAGE_ACCOUNT_ACTION_CODES.has(normalizedActionCode)) return 'facebookFanpage'
  return 'facebookCore'
}

export function getFeatureDailySendLimit(
  entitlements?: Partial<AuthEntitlements> | null,
  feature?: AuthEntitlementFeature | null
): number | null {
  if (!feature) return null
  const normalized = normalizeEntitlements(entitlements)
  return normalizePositiveInteger(normalized.dailySendLimits[feature])
}

export function getCampaignActionDailySendLimit(
  action: Pick<CampaignAction, 'id' | 'flatformType'> | null | undefined,
  entitlements?: Partial<AuthEntitlements> | null
): number | null {
  if (!action) return null
  if (isWebFindDataAction(action.id)) return useAuthStore.getState().user?.webScanLimits?.maxDaily ?? null
  if (isTiktokCampaignAction(action.id) || isTiktokPlatform(action.flatformType)) return null
  return getFeatureDailySendLimit(entitlements, getCampaignActionFeature(action))
}

export function getAccountActionDailySendLimit(
  actionCode?: string | null,
  flatformType?: string | null,
  entitlements?: Partial<AuthEntitlements> | null
): number | null {
  const normalizedActionCode = String(actionCode || '').trim()
  if (normalizedActionCode === ZALO_FIND_PHONE_ACTION_CODE) return null
  if (isWebScanActionCode(normalizedActionCode)) return useAuthStore.getState().user?.webScanLimits?.maxDaily ?? null
  if (isTiktokActionCode(normalizedActionCode) || isTiktokPlatform(flatformType)) return null
  return getFeatureDailySendLimit(entitlements, getAccountActionFeature(normalizedActionCode, flatformType))
}

export function clampDailyLimitToEntitlement(value: number, dailyLimitCap?: number | null): number {
  const normalizedCap = normalizePositiveInteger(dailyLimitCap)
  if (!normalizedCap) return value
  return Math.min(value, normalizedCap)
}

export function getFirstAllowedPlatform(
  entitlements?: Partial<AuthEntitlements> | null,
  platforms: string[] = ['facebook', 'zalo', 'email']
): string {
  return platforms.find(platform => canUsePlatform(platform, entitlements)) || ''
}
