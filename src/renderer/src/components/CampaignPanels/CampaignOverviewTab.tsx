import { useEffect, useState, type ReactNode } from 'react'
import { Loader2 } from 'lucide-react'
import type { AutoAccount, CampaignConfig, CampaignListItem } from '../../../../shared/types'
import type { CampaignLimitProgressItem } from '../../../../shared/campaignLimitProgress'
import { mainLimitAction, type CampaignRowView } from '../../../../shared/campaignRowView'
import { describeCampaignLimits, describeCampaignSchedule } from '../../../../shared/campaignOverviewText'
import { monotonicNow } from '../../../../shared/monotonicNow'

export type CampaignOverviewEdit = 'account' | 'schedule' | 'limits' | 'data' | 'after'

interface ResultCounts { success: number; failed: number }

/** Số thành công / không gửi được đọc một lần khi dừng ở một chiến dịch, giữ trong RAM; chiến dịch lớn thì để khách mở Báo cáo. */
const COUNTS_TTL_MS = 5 * 60_000
const COUNTS_DWELL_MS = 700
export const OVERVIEW_COUNTS_MAX_DATA = 5_000
const countsCache = new Map<string, { at: number; value: ResultCounts }>()

function useResultCounts(campaign: CampaignListItem, active: boolean, sessionKey: string): ResultCounts | 'loading' | 'large' | null {
  const key = `${sessionKey}:${campaign.id}:${campaign.inputDataCompletedCount ?? 0}`
  const large = (campaign.inputDataCompletedCount ?? 0) > OVERVIEW_COUNTS_MAX_DATA
  const [state, setState] = useState<{ key: string; value: ResultCounts | null } | null>(null)
  useEffect(() => {
    if (!active || large) return
    const cached = countsCache.get(key)
    if (cached && monotonicNow() - cached.at < COUNTS_TTL_MS) { setState({ key, value: cached.value }); return }
    let disposed = false
    const timer = window.setTimeout(() => {
      void window.electronAPI.campaignRunReport({ campaignId: campaign.id }).then(result => {
        if (disposed) return
        if (!result?.ok) { setState({ key, value: null }); return }
        const report = result.data
        const outcome = (name: string) => report.inputs.completedOutcomes.find(item => item.outcome === name)?.count ?? 0
        const value = report.usesInputData
          ? { success: outcome('success'), failed: outcome('failure') }
          : { success: report.results.groups.success, failed: report.results.groups.failure }
        if (countsCache.size > 60) countsCache.clear()
        countsCache.set(key, { at: monotonicNow(), value })
        setState({ key, value })
      }, () => { if (!disposed) setState({ key, value: null }) })
    }, COUNTS_DWELL_MS)
    return () => { disposed = true; window.clearTimeout(timer) }
  }, [active, campaign.id, key, large])
  if (large) return 'large'
  if (state?.key === key) return state.value
  // Vừa có thêm data chạy xong: giữ số cũ trong lúc đọc lại, khỏi nháy.
  if (state?.value && state.key.startsWith(`${sessionKey}:${campaign.id}:`)) return state.value
  return 'loading'
}

interface CampaignOverviewTabProps {
  campaign: CampaignListItem
  config: CampaignConfig | null
  configFailed: boolean
  account: AutoAccount | null
  accountLabel: string
  accountState: string
  view: CampaignRowView
  note: string | null
  limitItem: CampaignLimitProgressItem | null | undefined
  dataText: string
  afterText: string
  active: boolean
  sessionKey: string
  done: number
  total: number
  canEdit: boolean
  onEdit: (part: CampaignOverviewEdit) => void
  onOpenReport: () => void
  onOpenLimits: () => void
  /** Nút việc chính trên thẻ trạng thái (đăng nhập lại, chạy tiếp…). */
  action?: ReactNode
  onRetryConfig: () => void
}

const number = new Intl.NumberFormat('vi-VN')

export default function CampaignOverviewTab(props: CampaignOverviewTabProps) {
  const { campaign, config, view, note } = props
  const counts = useResultCounts(campaign, props.active, props.sessionKey)
  const sleep = config?.extraSettings?.actionLimits?.sleepBetweenActions
  const detail = note
    || (campaign.status === 'đang chạy'
      ? `${campaign.lastRunAt ? `Vừa chạy lúc ${new Date(campaign.lastRunAt).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Asia/Ho_Chi_Minh' })}.` : 'Đang xử lý từng data.'}${sleep ? ` Nghỉ ${sleep} giây giữa hai lần.` : ''}`
      : view.reason?.text || view.todayText)
  const resultTile = (value: number | null) => counts === 'loading'
    ? <strong className="is-loading"><Loader2 size={14} className="spin" aria-label="Đang đếm" /></strong>
    : counts === 'large' ? <button type="button" className="link-button" onClick={props.onOpenReport}>Xem báo cáo</button>
      : value === null ? <strong>—</strong> : <strong>{number.format(value)}</strong>
  const rows: Array<{ key: CampaignOverviewEdit; label: string; value: ReactNode; edit?: string }> = [
    { key: 'account', label: 'Tài khoản', value: `${props.accountLabel}${props.accountState ? `, ${props.accountState}` : ''}`, edit: props.canEdit ? 'Sửa' : undefined },
    { key: 'schedule', label: 'Lịch chạy', value: config ? describeCampaignSchedule(config) : null, edit: props.canEdit ? 'Sửa' : undefined },
    { key: 'limits', label: 'Giới hạn', value: config ? describeCampaignLimits(config, props.limitItem) : null, edit: props.canEdit ? 'Sửa' : undefined },
    { key: 'data', label: 'Data', value: props.dataText, edit: 'Xem' },
    { key: 'after', label: 'Sau khi chạy', value: props.afterText, edit: 'Xem' }
  ]
  return (
    <div className="campaign-overview">
      <div className={`campaign-overview-status tone-${view.statusTone}`} role="status">
        <strong>{view.statusWord}</strong>
        {detail && <span>{detail}</span>}
        {props.action}
      </div>
      <div className="campaign-overview-tiles">
        <div><span>Đã chạy</span><strong>{number.format(props.done)}{props.total > 0 ? `/${number.format(props.total)}` : ''}</strong></div>
        <button type="button" onClick={props.onOpenLimits} title="Xem giới hạn của từng việc"><span>Hôm nay</span><strong>{limitTile(props.limitItem, view)}</strong></button>
        <div><span>Thành công</span>{resultTile(counts && typeof counts === 'object' ? counts.success : null)}</div>
        <div><span>Không gửi được</span>{resultTile(counts && typeof counts === 'object' ? counts.failed : null)}</div>
      </div>
      <dl className="campaign-overview-rows">
        {rows.map(row => (
          <div key={row.key}>
            <dt>{row.label}</dt>
            <dd>{row.value ?? (props.configFailed
              ? <button type="button" className="link-button" onClick={props.onRetryConfig}>Chưa tải được, thử lại</button>
              : <span className="campaign-overview-wait">Đang tải…</span>)}</dd>
            {row.edit ? <button type="button" className="link-button" aria-label={`${row.edit} ${row.label}`} onClick={() => props.onEdit(row.key)}>{row.edit}</button> : <span />}
          </div>
        ))}
      </dl>
    </div>
  )
}

function limitTile(item: CampaignLimitProgressItem | null | undefined, view: CampaignRowView): string {
  // Cột "Hôm nay" đã có số lượt thì dùng lại; còn lại (mất đăng nhập, đã xong) không có số để hiện.
  if (/^\d+\/\d+/.test(view.todayText)) return view.todayText.split(',')[0]
  const action = mainLimitAction(item)
  return action ? `${action.dayUsed ?? 0}/${action.dayLimit}` : '—'
}
