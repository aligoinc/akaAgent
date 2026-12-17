import { ipcMain, type BrowserWindow } from 'electron'
import { CAMPAIGN_SET_RUN_PRIORITY_IPC, type CampaignPriorityResult } from '../../../shared/campaignAccountActions'
import { setCampaignRunPriority } from '../../data/repositories/campaignRunPriorityRepository'

export function registerCampaignRunPriorityHandlers(window: BrowserWindow): void {
  const pending = new Set<number>()
  ipcMain.handle(CAMPAIGN_SET_RUN_PRIORITY_IPC, async (event, input): Promise<CampaignPriorityResult> => {
    const { campaignId, runPriority } = input ?? {}
    if (event.sender !== window.webContents || event.senderFrame !== window.webContents.mainFrame
      || !Number.isSafeInteger(campaignId) || campaignId <= 0 || ![-1, 0, 1].includes(runPriority)) {
      return { ok: false, code: 'invalid', message: 'Mức ưu tiên không hợp lệ.' }
    }
    if (pending.has(campaignId)) return { ok: false, code: 'failed', message: 'Đang đổi mức ưu tiên. Vui lòng chờ.' }
    pending.add(campaignId)
    try {
      return await setCampaignRunPriority({ campaignId, runPriority })
    } catch (error) {
      if (['PGRST202', 'PGRST204', '42703', '42883'].includes((error as { code?: string })?.code ?? '')) {
        return { ok: false, code: 'not_ready', message: 'Chức năng đổi mức ưu tiên chưa sẵn sàng.' }
      }
      return { ok: false, code: 'failed', message: 'Chưa xác định được kết quả đổi mức ưu tiên. Vui lòng tải lại.' }
    } finally { pending.delete(campaignId) }
  })
}
