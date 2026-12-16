import { create } from 'zustand'
import type { CampaignLogEntry } from '../../../shared/types'
import { CAMPAIGN_EVENTS_BATCH_INTERVAL_MS, type CampaignEventsBatch } from '../../../shared/uiSpeed'
import { monotonicNow } from '../../../shared/monotonicNow'

/** Dòng tiến trình kèm số thứ tự để làm khoá ổn định khi vẽ. */
export interface CampaignLogRow extends CampaignLogEntry {
  seq: number
}

export const CAMPAIGN_LOG_KEEP = 500

interface CampaignLogState {
  logs: CampaignLogRow[]
  clear: () => void
}

// Dòng tiến trình ở kho riêng (trước nằm trong campaignStore): mỗi dòng mới chỉ làm vẽ lại khung Tiến trình,
// không làm vẽ lại trang Chiến dịch, form và các trang đang ẩn.
export const useCampaignLogStore = create<CampaignLogState>(set => ({
  logs: [],
  clear: () => {
    pending = []
    set({ logs: [] })
  }
}))

let seq = 0
let pending: CampaignLogRow[] = []
let flushTimer: ReturnType<typeof setTimeout> | null = null
// Đo bằng đồng hồ đơn điệu: giờ máy bị chỉnh lùi không làm khung tiến trình đứng (vòng kiểm thử 16/12/2026).
let lastFlushAt = Number.NEGATIVE_INFINITY

function flush(): void {
  flushTimer = null
  lastFlushAt = monotonicNow()
  if (pending.length === 0) return
  const incoming = pending
  pending = []
  useCampaignLogStore.setState(state => {
    const next = state.logs.length + incoming.length > CAMPAIGN_LOG_KEEP
      ? state.logs.concat(incoming).slice(-CAMPAIGN_LOG_KEEP)
      : state.logs.concat(incoming)
    return { logs: next }
  })
}

/** Nhận dòng tiến trình; vẽ tối đa 4 lần mỗi giây dù phần nền gửi theo lô hay từng dòng. */
export function appendCampaignLogs(entries: CampaignLogEntry[]): void {
  if (entries.length === 0) return
  for (const entry of entries) pending.push({ ...entry, seq: ++seq })
  if (pending.length > CAMPAIGN_LOG_KEEP) pending = pending.slice(-CAMPAIGN_LOG_KEEP)
  if (flushTimer) return
  const wait = Math.min(CAMPAIGN_EVENTS_BATCH_INTERVAL_MS, Math.max(0, lastFlushAt + CAMPAIGN_EVENTS_BATCH_INTERVAL_MS - monotonicNow()))
  flushTimer = setTimeout(flush, wait)
}

type CampaignEventsApi = {
  onCampaignEventsBatch?: (callback: (batch: CampaignEventsBatch) => void) => () => void
  onCampaignLog?: (callback: (log: CampaignLogEntry) => void) => () => void
}

let feedRefs = 0
let stopFeed: (() => void) | null = null

/**
 * Nghe dòng tiến trình cho cả app (một lần, dù nhiều nơi gọi). Phần nền mới gửi theo lô (campaign:events-batch);
 * preload cũ chỉ có onCampaignLog thì nghe từng dòng.
 */
export function startCampaignLogFeed(): () => void {
  feedRefs += 1
  if (!stopFeed) {
    const api = (typeof window !== 'undefined' ? window.electronAPI : undefined) as CampaignEventsApi | undefined
    if (api?.onCampaignEventsBatch) {
      stopFeed = api.onCampaignEventsBatch(batch => appendCampaignLogs(batch.logs))
    } else if (api?.onCampaignLog) {
      stopFeed = api.onCampaignLog(log => appendCampaignLogs([log]))
    }
  }
  return () => {
    feedRefs = Math.max(0, feedRefs - 1)
    if (feedRefs === 0 && stopFeed) {
      stopFeed()
      stopFeed = null
    }
  }
}
