import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { useCampaignStore } from '../../stores/campaignStore'
import { useCampaignTodayStore } from '../../stores/campaignTodayStore'
import { campaignShortReason } from '../../../../shared/campaignShortReason'
import { buildVietnamReportRange } from '../../../../shared/campaignEffectiveness'
import { monotonicNow } from '../../../../shared/monotonicNow'
import { effectivenessRequest } from '../EffectivenessReports/effectivenessApi'
import { useProactiveState } from '../AkaAssistant/AssistantProactive'
import type { AutoAccount, CampaignListItem } from '../../../../shared/types'

/** Đọc lại số Hôm nay / tin Cần xử lý khi trang hoặc cửa sổ được chọn lại, tối đa một lần mỗi 5 phút
 * (mỗi lần là một lượt đọc DB / API Web; hơn 100 máy cùng mở). Sau thao tác của khách thì đọc lại ngay. */
const TODAY_MIN_REFRESH_MS = 5 * 60_000

export interface TodayNumbers { success: number; failure: number; responded: number; readAt: number }

function useWindowFocusKey(enabled: boolean): number {
  const [key, setKey] = useState(0)
  useEffect(() => {
    if (!enabled) return
    const bump = () => { if (document.visibilityState !== 'hidden') setKey(value => value + 1) }
    window.addEventListener('focus', bump)
    document.addEventListener('visibilitychange', bump)
    return () => { window.removeEventListener('focus', bump); document.removeEventListener('visibilitychange', bump) }
  }, [enabled])
  return key
}

/** Khoá chỉ đổi khi `key` đổi và đã qua `minMs` từ lần đổi trước. */
function useThrottledKey(key: number, minMs: number): number {
  const [throttled, setThrottled] = useState(key)
  const lastAt = useRef(monotonicNow())
  useEffect(() => {
    if (key === throttled || monotonicNow() - lastAt.current < minMs) return
    lastAt.current = monotonicNow()
    setThrottled(key)
  }, [key, throttled, minMs])
  return throttled
}

function useTodayNumbers(active: boolean, focusKey: number): TodayNumbers | null {
  const [numbers, setNumbers] = useState<TodayNumbers | null>(null)
  const lastReadAt = useRef(Number.NEGATIVE_INFINITY)
  const seq = useRef(0)
  useEffect(() => {
    if (!active || monotonicNow() - lastReadAt.current < TODAY_MIN_REFRESH_MS) return
    lastReadAt.current = monotonicNow()
    const mine = ++seq.current
    const range = buildVietnamReportRange('today')
    void effectivenessRequest({ kind: 'overview', query: { startIso: range.startIso, endIso: range.endIso } })
      .then(overview => {
        if (mine !== seq.current) return
        setNumbers({ success: overview.totals.success, failure: overview.totals.failure, responded: overview.message.responded, readAt: Date.now() })
      }, () => { if (mine === seq.current) lastReadAt.current = Number.NEGATIVE_INFINITY })
  }, [active, focusKey])
  return numbers
}

export interface CampaignAttentionRow {
  campaign: CampaignListItem
  account: AutoAccount | undefined
  text: string
  /** Lý do lấy từ ghi chú của chiến dịch: dòng hiện kèm ghi chú (lý do khác thì kèm tên tài khoản). */
  fromNote: boolean
}

/** Số hôm nay + việc cần xử lý, dùng chung cho thanh của giao diện cũ và thẻ của giao diện mới. */
export function useCampaignToday(isActive: boolean) {
  const { campaigns, accounts, runningCount } = useCampaignStore(useShallow(state => ({
    campaigns: state.campaigns,
    accounts: state.accounts,
    runningCount: state.campaignPage?.runningCampaigns.length ?? null
  })))
  const focusKey = useWindowFocusKey(isActive)
  const [refreshKey, setRefreshKey] = useState(0)
  const today = useTodayNumbers(isActive, focusKey + refreshKey)
  const proactiveKey = useThrottledKey(focusKey, TODAY_MIN_REFRESH_MS)
  const [proactive, reloadProactive] = useProactiveState(isActive, `${proactiveKey}:${refreshKey}`)

  const attention = useMemo(() => {
    const accountById = new Map(accounts.map(account => [account.id, account]))
    const now = Date.now()
    const rows: CampaignAttentionRow[] = []
    for (const campaign of campaigns) {
      const account = accountById.get(campaign.accountId)
      const reason = campaignShortReason(campaign, account, now)
      if (reason?.needsAction) rows.push({ campaign, account, text: reason.text, fromNote: !!reason.fromNote })
    }
    return rows
  }, [campaigns, accounts])

  // Tin chủ động đã nói về chiến dịch nào thì dòng cục bộ của chiến dịch đó không lặp lại.
  const proactiveCampaignIds = useMemo(() => new Set(proactive.todo.map(item => item.campaignId).filter((id): id is number => !!id)), [proactive.todo])
  useEffect(() => { useCampaignTodayStore.getState().setProactiveCampaignIds(proactiveCampaignIds) }, [proactiveCampaignIds])
  const localRows = useMemo(() => attention.filter(row => !proactiveCampaignIds.has(row.campaign.id)), [attention, proactiveCampaignIds])
  const afterAction = useCallback(() => { setRefreshKey(value => value + 1); reloadProactive() }, [reloadProactive])
  return { today, runningCount, proactive, localRows, attentionCount: proactive.todo.length + localRows.length, afterAction }
}
