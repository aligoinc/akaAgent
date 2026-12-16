import { getCampaignInputDataRequirement, type CampaignListItem } from '../../../../shared/types'

// Loại chiến dịch không nhận "Thêm data". Tách khỏi AddDataToCurrentCampaignModal để bảng chiến dịch hỏi được mà không phải tải cả cửa sổ.
const ADD_DATA_UNSUPPORTED_ACTION_IDS = new Set(['zalo_message_group_realtime', 'zalo_cancel_sent_friend_request'])

export const isAddDataSupportedForCampaign = (campaign?: Pick<CampaignListItem, 'actionId'> | null): boolean => (
  !!campaign &&
  !!getCampaignInputDataRequirement(campaign.actionId) &&
  !ADD_DATA_UNSUPPORTED_ACTION_IDS.has(campaign.actionId)
)
