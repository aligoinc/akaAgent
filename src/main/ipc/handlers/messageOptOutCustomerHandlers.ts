import { ipcMain, type BrowserWindow } from 'electron'
import { MESSAGE_OPT_OUT_CUSTOMERS_IPC, type MessageOptOutCustomerQuery } from '../../../shared/messageOptOutCustomers'
import { listMessageOptOutCustomers } from '../../data/repositories/messageOptOutCustomerRepository'
import { EMAIL_SUPPRESSIONS_LIST_IPC, EMAIL_SUPPRESSIONS_REMOVE_IPC, type EmailSuppressionQuery } from '../../../shared/emailSuppressions'
import { listEmailSuppressions, removeEmailSuppression } from '../../data/repositories/emailSuppressionRepository'

export function registerMessageOptOutCustomerHandlers(mainWindow: BrowserWindow): void {
  ipcMain.handle(MESSAGE_OPT_OUT_CUSTOMERS_IPC, (event, query?: MessageOptOutCustomerQuery) => {
    if (event.sender !== mainWindow.webContents || event.senderFrame !== mainWindow.webContents.mainFrame) {
      throw new Error('Không có quyền truy cập danh sách.')
    }
    return listMessageOptOutCustomers(query && typeof query === 'object' ? query : {})
  })
  const fromMainWindow = (event: Electron.IpcMainInvokeEvent) =>
    event.sender === mainWindow.webContents && event.senderFrame === mainWindow.webContents.mainFrame
  ipcMain.handle(EMAIL_SUPPRESSIONS_LIST_IPC, (event, query?: EmailSuppressionQuery) => {
    if (!fromMainWindow(event)) throw new Error('Không có quyền truy cập danh sách.')
    return listEmailSuppressions(query && typeof query === 'object' ? query : {})
  })
  ipcMain.handle(EMAIL_SUPPRESSIONS_REMOVE_IPC, (event, id: unknown) => {
    if (!fromMainWindow(event)) throw new Error('Không có quyền truy cập danh sách.')
    return removeEmailSuppression(Number(id))
  })
}
