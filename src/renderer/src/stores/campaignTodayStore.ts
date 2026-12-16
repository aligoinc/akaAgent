import { create } from 'zustand'

/** Tổng lượt hôm nay của các chiến dịch đang hiện (cộng từ cột giới hạn lượt, không đọc thêm DB). */
export interface TodayLimitTotals {
  used: number
  limit: number
  /** Danh sách có nhiều trang: số chỉ tính trang đang xem. */
  partial: boolean
}

interface CampaignTodayState {
  limits: TodayLimitTotals | null
  setLimits: (limits: TodayLimitTotals | null) => void
  /** Chiến dịch được nhắc trong tin "Cần xử lý" của Trợ lý aka. */
  proactiveCampaignIds: ReadonlySet<number>
  setProactiveCampaignIds: (ids: ReadonlySet<number>) => void
}

const EMPTY: ReadonlySet<number> = new Set()
const sameIds = (a: ReadonlySet<number>, b: ReadonlySet<number>) => a.size === b.size && Array.from(a).every(id => b.has(id))

/** Khối "Hôm nay" và danh sách chiến dịch báo số cho nhau qua đây để khỏi đọc hai lần. */
export const useCampaignTodayStore = create<CampaignTodayState>((set, get) => ({
  limits: null,
  setLimits: limits => {
    const old = get().limits
    if (old === limits || (old && limits && old.used === limits.used && old.limit === limits.limit && old.partial === limits.partial)) return
    set({ limits })
  },
  proactiveCampaignIds: EMPTY,
  setProactiveCampaignIds: ids => { if (!sameIds(get().proactiveCampaignIds, ids)) set({ proactiveCampaignIds: ids }) }
}))
