import { ipcMain, type BrowserWindow } from 'electron'
import { ACCOUNT_CAMPAIGN_LOAD_IPC, type AccountCampaignLoadResult } from '../../../shared/campaignAccountActions'
import { parseAccountCampaignLoadRequest } from '../../../shared/accountCampaignLoad'
import { getCurrentUser, getCurrentUserCredentials } from '../../data/currentUser'
import { readAccountCampaignLoad } from '../../data/repositories/accountCampaignLoadRepository'
import { withRequestDeadline } from '../../services/requestDeadline'

const failed = (): AccountCampaignLoadResult => ({
  ok: false, code: 'failed', message: 'Chưa tải được số chiến dịch. Vui lòng thử lại.'
})

export function registerAccountCampaignLoadHandlers(window: BrowserWindow): void {
  // Hai phiên có thể cùng đọc một danh sách, không thay thế lượt cũ và làm mất dấu số lượt đang chạy.
  const pending = new Set<{ key: string; session: object; promise: Promise<AccountCampaignLoadResult> }>()

  ipcMain.handle(ACCOUNT_CAMPAIGN_LOAD_IPC, async (event, body: unknown): Promise<AccountCampaignLoadResult> => {
    const input = parseAccountCampaignLoadRequest(body)
    if (!input || event.sender !== window.webContents || event.senderFrame !== window.webContents.mainFrame) {
      return { ok: false, code: 'invalid_request', message: 'Yêu cầu xem số chiến dịch không hợp lệ.' }
    }
    const user = getCurrentUser()
    const session = getCurrentUserCredentials()
    if (!user || !session) return failed()
    const { staffId, organizationId } = user
    const current = () => getCurrentUserCredentials() === session && getCurrentUser()?.staffId === staffId
      && getCurrentUser()?.organizationId === organizationId
    const key = JSON.stringify([staffId, organizationId, input.accountIds, input.excludeCampaignId])
    for (const item of pending) {
      if (item.key === key && item.session === session) return item.promise
    }
    if (pending.size >= 2) return failed()

    const promise = withRequestDeadline(new AbortController().signal, signal => {
      if (!current()) throw new Error('Phiên đã thay đổi.')
      return readAccountCampaignLoad(input, signal)
    }, 20_000).then((data): AccountCampaignLoadResult => current() ? { ok: true, data } : failed())
      .catch((error: unknown): AccountCampaignLoadResult => {
        const code = (error as { code?: unknown } | null)?.code
        if (current() && (code === 'PGRST202' || code === '42883')) {
          return { ok: false, code: 'not_ready', message: 'Chức năng xem số chiến dịch chưa sẵn sàng.' }
        }
        return failed()
      })
    const request = { key, session, promise }
    pending.add(request)
    try { return await promise } finally { pending.delete(request) }
  })
}
