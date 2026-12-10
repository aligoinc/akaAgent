import { ipcMain, type BrowserWindow, type IpcMainInvokeEvent } from 'electron'
import { parseFindDataSourcesReadRequest } from '../../../shared/findDataSources'
import { FIND_DATA_SOURCES_IPC, type FindDataSourcesIpcResult } from '../../../shared/findDataSourcesDesktop'
import {
  FindDataSourcesError,
  getFindDataCampaignValueSourceDetail,
  getFindDataCampaignValueSources,
  getFindDataMemberSourceDetail,
  getFindDataMemberSources
} from '../../data/repositories/findDataSourcesRepository'

/**
 * Nguồn data tìm được (V755): cột "Nguồn bài", bảng "Nguồn data", cột Excel ở Nhóm data và tab "Data tìm được". Chỉ đọc; trả
 * `FindDataSourcesIpcResult` thay vì ném lỗi. Không giữ cache: giao diện chỉ hỏi khi tải trang danh sách / mở bảng / xuất Excel.
 */
export function registerFindDataSourcesHandlers(mainWindow: BrowserWindow): void {
  ipcMain.handle(FIND_DATA_SOURCES_IPC, async (event: IpcMainInvokeEvent, raw: unknown): Promise<FindDataSourcesIpcResult<unknown>> => {
    if (event.sender !== mainWindow.webContents) throw new Error('Yêu cầu không hợp lệ.')
    const req = parseFindDataSourcesReadRequest(raw)
    if (!req) return { ok: false, code: 'invalid_request', message: 'Yêu cầu không hợp lệ' }
    try {
      switch (req.action) {
        case 'members':
          if (req.memberIds.length === 0) return { ok: true, data: { items: [], restricted: false } }
          return { ok: true, data: await getFindDataMemberSources(req.groupId, req.memberIds, req.includeContent === true) }
        case 'member_detail':
          return { ok: true, data: await getFindDataMemberSourceDetail(req.groupId, req.memberId) }
        case 'campaign_values': {
          if (req.values.length === 0) return { ok: true, data: { items: [] } }
          const items = await getFindDataCampaignValueSources(req.campaignId, req.values, req.includeContent === true)
          return { ok: true, data: items === null ? null : { items } }
        }
        case 'campaign_detail': {
          const sources = await getFindDataCampaignValueSourceDetail(req.campaignId, req.kind, req.value)
          return { ok: true, data: sources === null ? null : { sources, restricted: false } }
        }
      }
    } catch (error) {
      if (error instanceof FindDataSourcesError) return { ok: false, code: error.code, message: error.message }
      console.warn('[FindDataSources] lỗi đọc nguồn data:', error instanceof Error ? error.message : String(error))
      return { ok: false, code: null, message: 'Không đọc được nguồn data, thử lại sau' }
    }
  })
}
