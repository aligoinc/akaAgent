export type ZaloFriendshipStatusCode = 'friend' | 'request_sent' | 'request_received' | 'stranger'

export interface ZaloLookupFriendship {
  isFriend: boolean
  /** Tài khoản đang được người này mời kết bạn (akaChat hiện "Đã nhận lời mời"). */
  isRequested: boolean
  /** Tài khoản đã gửi lời mời cho người này (akaChat hiện "Đã gửi lời mời"). */
  isRequesting: boolean
  canSendFriendRequest: boolean
}

/**
 * Kết quả tra số cho akaChat, dựng từ `getFriendRequestStatus`. Hai cờ của Zalo mô tả NGƯỜI ĐƯỢC TRA, không phải tài
 * khoản: `is_requested = 1` là người đó đã được tài khoản mời, `is_requesting = 1` là người đó đang mời tài khoản
 * (production 03/12/2026: tài khoản gửi lời mời 10:41, khách không mời lại, tra số 15:33 trả `is_requested = 1`).
 * Kết quả trả cho Chat thì mô tả TÀI KHOẢN, nên hai cờ đổi chỗ. Giữ giống `friendshipFromRequestStatus` của Chat API
 * (`packages/zalo-zca-adapter/src/index.ts`).
 */
export function zaloLookupFriendship(status: { isFriend: boolean; isRequested: boolean; isRequesting: boolean }): {
  friendship: ZaloLookupFriendship
  friendshipStatusCode: ZaloFriendshipStatusCode
} {
  const isFriend = status.isFriend === true
  const isRequesting = !isFriend && status.isRequested === true
  const isRequested = !isFriend && status.isRequesting === true
  return {
    friendship: { isFriend, isRequested, isRequesting, canSendFriendRequest: !isFriend && !isRequested && !isRequesting },
    friendshipStatusCode: isFriend ? 'friend' : isRequesting ? 'request_sent' : isRequested ? 'request_received' : 'stranger'
  }
}
