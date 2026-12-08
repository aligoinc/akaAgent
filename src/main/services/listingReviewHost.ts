/**
 * Nối bộ theo dõi trạng thái duyệt tin (listingReviewWatcher.ts) với DB thật và hồ sơ trình duyệt của tài khoản Website trên Desktop.
 * Bật khi tổ chức bật đăng tin (AuthUser.webPostEnabled, chốt lúc đăng nhập); DB chưa có bảng theo dõi / tính năng tắt / hết phiên thì
 * ngừng tới lần đăng nhập sau.
 */
import type { BrowserWindow } from 'electron'
import { getCurrentUser } from '../data/currentUser'
import { getAccount } from '../data/repositories/accountRepository'
import { appendCampaignLog } from '../data/repositories/campaignRepository'
import { ListingPostError, dueListingReviews, saveListingReview } from '../data/repositories/listingPostRepository'
import { formatCampaignLogMessage } from '../../shared/campaignLogFormat'
import { IPC_EVENTS } from '../../shared/types'
import { ListingReviewWatcher, openListingReviewPage } from './listingReviewWatcher'
import type { ProxyRuntimeService } from './proxyRuntimeService'

export function createDesktopListingReviewWatcher(mainWindow: BrowserWindow, options: {
  proxyRuntime: ProxyRuntimeService
  canStartWork: () => boolean
}): ListingReviewWatcher {
  return new ListingReviewWatcher({
    enabled: () => getCurrentUser()?.webPostEnabled === true,
    canStartWork: options.canStartWork,
    due: dueListingReviews,
    save: saveListingReview,
    log: async (campaignId, text) => {
      const updated = await appendCampaignLog(campaignId, text)
      if (mainWindow.isDestroyed()) return
      try {
        mainWindow.webContents.send(IPC_EVENTS.CAMPAIGN_LOG_UPDATED, { id: campaignId })
        const context = { accountId: updated.accountId, accountName: updated.accountName, campaignId: updated.id, campaignName: updated.name }
        mainWindow.webContents.send(IPC_EVENTS.CAMPAIGN_LOG, { timestamp: new Date().toISOString(), message: formatCampaignLogMessage(text, context), ...context })
      } catch { /* cửa sổ đã đóng */ }
    },
    getAccount: id => getAccount(id),
    openPage: async (account, site, signal) => {
      // Tài khoản có proxy: áp proxy vào hồ sơ trình duyệt trước khi mở trang (không đọc được proxy thì dừng, không chạy bằng mạng của máy).
      await options.proxyRuntime.prepareAccountSession(account, { reuseApplied: true })
      signal.throwIfAborted()
      return openListingReviewPage(options.proxyRuntime.getAccountPartition(account.id), site)
    },
    isFatal: error => error instanceof ListingPostError && (error.code === 'not_installed' || error.code === 'not_enabled' || error.code === 'no_session')
  })
}
