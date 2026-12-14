/**
 * Nối bộ hẹn giờ Copy từ nguồn (listingSourceWatcher.ts) với DB thật và dịch vụ lấy tin. Bật khi tổ chức bật đăng tin (AuthUser.webPostEnabled,
 * chốt lúc đăng nhập); DB chưa có V748 / tính năng tắt / hết phiên thì ngừng tới lần đăng nhập sau.
 */
import { getCurrentUser } from '../data/currentUser'
import { ListingPostError } from '../data/repositories/listingPostRepository'
import { dueListingSources } from '../data/repositories/listingSourceRepository'
import { runListingSourceOnce } from './listingSourceService'
import { ListingSourceWatcher } from './listingSourceWatcher'

let current: ListingSourceWatcher | null = null

/** Nguồn vừa lưu / bấm "Lấy tin ngay": bộ hẹn giờ hỏi lại sau vài giây. */
export function wakeListingSourceWatcher(): void {
  current?.wake()
}

export function createDesktopListingSourceWatcher(options: { canStartWork: () => boolean }): ListingSourceWatcher {
  current = new ListingSourceWatcher({
    enabled: () => getCurrentUser()?.webPostEnabled === true,
    canStartWork: options.canStartWork,
    due: dueListingSources,
    run: (source, signal) => runListingSourceOnce(source, signal),
    isFatal: error => error instanceof ListingPostError && (error.code === 'not_installed' || error.code === 'not_enabled' || error.code === 'no_session')
  })
  return current
}
