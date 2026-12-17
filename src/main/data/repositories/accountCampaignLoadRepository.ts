import {
  ACCOUNT_CAMPAIGN_LOAD_MAX_CAMPAIGNS_PER_ACCOUNT,
  parseAccountCampaignLoad, type AccountCampaignLoad, type AccountCampaignLoadRequest
} from '../../../shared/accountCampaignLoad'
import { requireCurrentUser } from '../currentUser'
import { getSupabaseClient } from '../supabaseClient'

// V806 lấy danh tính từ phiên Desktop. Không gửi mã nhân viên, tổ chức hoặc thông tin đăng nhập.
export async function readAccountCampaignLoad(input: AccountCampaignLoadRequest, signal: AbortSignal): Promise<AccountCampaignLoad> {
  signal.throwIfAborted()
  requireCurrentUser()
  const { data, error } = await getSupabaseClient().rpc('aka_agent_desktop_account_campaign_load', {
    p_account_ids: input.accountIds,
    p_exclude_campaign_id: input.excludeCampaignId ?? null
  }).abortSignal(signal)
  signal.throwIfAborted()
  if (error) throw error
  const result = parseAccountCampaignLoad(data)
  const requested = new Set(input.accountIds)
  for (const account of result.accounts) {
    if (!requested.delete(account.accountId) || account.campaigns.length > ACCOUNT_CAMPAIGN_LOAD_MAX_CAMPAIGNS_PER_ACCOUNT) {
      throw new Error('Danh sách chiến dịch không hợp lệ.')
    }
  }
  return result
}
