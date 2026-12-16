import { useEffect } from 'react'
import { useCampaignStore } from '../stores/campaignStore'
import { pickUiSnapshotAccount, UI_SNAPSHOT_SAVE_INTERVAL_MS } from '../../../shared/uiSpeed'
import type { DesktopCampaignPageQuery } from '../../../shared/desktopUiReads'
import { monotonicNow } from '../../../shared/monotonicNow'

/** Trang đầu, không lọc (chỉ cho phép đổi cách sắp): đây là trang khách thấy khi mở app. */
function isDefaultFirstPage(query: DesktopCampaignPageQuery | null): boolean {
  if (!query || query.page !== 1) return false
  const { search, dateFrom, dateTo, statuses, accountIds, filterAccountId, actionIds, platforms } = query.filters || {}
  return !search?.trim() && !dateFrom && !dateTo && !statuses?.length && !accountIds?.length && !filterAccountId && !actionIds?.length && !platforms?.length
}

/**
 * Lưu danh sách lần trước trên máy (phương án tốc độ, mục A4) để lần mở app sau hiện ngay trong lúc đăng nhập.
 * Chỉ lưu trang đầu không lọc; tối đa một lần mỗi 20 giây (phần nền cũng giới hạn). Không gọi DB.
 */
export function useUiSnapshotSync(enabled: boolean): void {
  useEffect(() => {
    const api = window.electronAPI
    if (!enabled || !api?.uiSnapshot) return
    let timer: ReturnType<typeof setTimeout> | null = null
    let lastSentAt = Number.NEGATIVE_INFINITY
    const send = () => {
      timer = null
      const state = useCampaignStore.getState()
      if (!state.campaignPage || !isDefaultFirstPage(state.campaignPageQuery) || state.accounts.length === 0) return
      lastSentAt = monotonicNow()
      void api.uiSnapshot({ action: 'save', data: {
        campaignPage: state.campaignPage,
        accounts: state.accounts.map(account => pickUiSnapshotAccount(account))
      } })
    }
    const schedule = () => {
      if (timer) return
      timer = setTimeout(send, Math.min(UI_SNAPSHOT_SAVE_INTERVAL_MS, Math.max(1500, lastSentAt + UI_SNAPSHOT_SAVE_INTERVAL_MS - monotonicNow())))
    }
    const unsubscribe = useCampaignStore.subscribe((state, previous) => {
      if (state.campaignPage !== previous.campaignPage || state.accounts !== previous.accounts) schedule()
    })
    return () => { unsubscribe(); if (timer) clearTimeout(timer) }
  }, [enabled])
}
