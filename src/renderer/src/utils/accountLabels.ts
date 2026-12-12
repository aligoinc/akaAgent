import type { AutoAccount } from '../../../shared/types'
import { LISTING_SITE_LABELS } from '../../../shared/listingPost'

export const isZaloWebAccount = (account: Pick<AutoAccount, 'flatformType' | 'isZaloShowWeb'>): boolean => (
  account.flatformType === 'zalo' && account.isZaloShowWeb === true
)

export const isZaloServerAccount = (
  account: Pick<AutoAccount, 'flatformType' | 'isZaloShowWeb' | 'isZaloServer'>
): boolean => (
  account.flatformType === 'zalo' &&
  account.isZaloShowWeb !== true &&
  account.isZaloServer === true
)

export const getAccountPlatformLabel = (
  account: Pick<AutoAccount, 'flatformType' | 'isZaloShowWeb' | 'isZaloServer'> & { webSite?: AutoAccount['webSite'] }
): string => {
  switch (account.flatformType) {
    case 'facebook': return 'Facebook'
    case 'web': return account.webSite ? LISTING_SITE_LABELS[account.webSite] : 'Website'
    case 'zalo': return isZaloServerAccount(account)
      ? 'Zalo (web) - Chạy trên server'
      : isZaloWebAccount(account)
        ? 'Zalo (trình duyệt)'
        : 'Zalo (mã QR)'
    case 'zalo_oa': return 'Zalo OA'
    case 'email': return 'Email'
    case 'sms': return 'SMS'
    default: return account.flatformType
  }
}
