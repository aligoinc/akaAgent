// Fixture cho scripts/run-campaign-history-data-ui-smoke.cjs: dựng form "Lấy data từ chiến dịch cũ" với IPC giả.
import { createRoot, type Root } from 'react-dom/client'
import '../src/renderer/src/styles/global.css'
import CampaignHistoryDataModal, { type CampaignHistoryPickedRow } from '../src/renderer/src/components/CampaignHistoryData/CampaignHistoryDataModal'
import {
  CAMPAIGN_HISTORY_RESULTS,
  campaignHistoryErrorMessage,
  normalizeCampaignHistoryRequest,
  type CampaignHistoryRequest,
  type CampaignHistoryRow,
  type CampaignHistoryTarget,
} from '../src/shared/campaignHistoryData'
import type { CampaignHistoryIpcResult } from '../src/shared/campaignHistoryDataDesktop'

interface Options {
  accounts?: number[]
  existingPhones?: string[]
  existingUids?: string[]
  notReady?: boolean
  // Lượt "page" có search rỗng trả chậm (kiểm bỏ câu trả lời cũ).
  slowEmptySearch?: number
  // N lượt đầu của từng chế độ báo lỗi (hết giờ).
  fail?: Partial<Record<CampaignHistoryRequest['mode'], number>>
  // Chế độ trả phản hồi sai khuôn (trang không có rows, danh mục không có accounts, số đếm không có results).
  malformed?: CampaignHistoryRequest['mode'][]
  // Tên khách + tên chiến dịch dài 260 ký tự liền.
  longName?: boolean
  // Thêm một dòng SĐT sai (không chọn được ở chiến dịch SĐT).
  invalidPhone?: boolean
}

const row = (i: number, patch: Partial<CampaignHistoryRow>): CampaignHistoryRow => ({
  key: `d${i}`, dataId: i, campaignId: 900 + (i % 2), campaignName: `Chiến dịch ${900 + (i % 2)}`,
  campaignKind: 'zalo_message_phone', accountId: 11, name: `Khách ${i}`, phone: `09000000${String(i).padStart(2, '0')}`,
  uid: `7000000000000000${String(i).padStart(2, '0')}`, dataStatus: 'hoàn thành', result: 'success', code: '', codeTitle: '',
  lastAt: '2026-12-10T03:00:00Z', engagement: ['none'], ...patch,
})

// d1 cùng tài khoản 11, d2 tài khoản 22, d3 trùng SĐT d1, d4 không rõ kết quả, d5 đã có trong chiến dịch.
const ROWS: CampaignHistoryRow[] = [
  row(1, {}),
  row(2, { accountId: 22 }),
  row(3, { phone: '0900000001', uid: '700000000000000003', accountId: 22 }),
  row(4, { result: 'unknown', code: 'UNK01', codeTitle: 'Không rõ đã gửi' }),
  row(5, { phone: '0900000099' }),
]

const state = {
  requests: [] as CampaignHistoryRequest[],
  // Yêu cầu bị bộ kiểm từ chối (form gửi yêu cầu sai): ghi lại để bài kiểm thấy, rồi ném lỗi như tiến trình chính.
  rejected: [] as { raw: unknown; code: string }[],
  // Đặt từ bài kiểm: N lượt kế tiếp của chế độ đó báo lỗi.
  failNext: {} as Partial<Record<CampaignHistoryRequest['mode'], number>>,
  confirmed: null as CampaignHistoryPickedRow[] | null,
  closed: 0,
}
let root: Root | null = null

function mount(target: CampaignHistoryTarget, options: Options = {}) {
  state.requests = []
  state.rejected = []
  state.confirmed = null
  state.failNext = { ...(options.fail ?? {}) }
  const LONG = 'Đ'.repeat(260)
  const base = [
    ...ROWS.map(r => (options.longName && r.dataId === 1 ? { ...r, name: LONG, campaignName: LONG } : r)),
    ...(options.invalidPhone ? [row(6, { phone: '12345', name: 'Khách số sai' })] : []),
  ]
  const container = document.getElementById('root')!
  root?.unmount()
  root = createRoot(container)
  const read = async (raw: CampaignHistoryRequest): Promise<CampaignHistoryIpcResult> => {
    // Giống tiến trình chính: chuẩn hoá lại, yêu cầu sai thì ném lỗi để bài kiểm thấy.
    let request: CampaignHistoryRequest
    try { request = normalizeCampaignHistoryRequest(raw) } catch (error) {
      state.rejected.push({ raw: JSON.parse(JSON.stringify(raw)), code: String((error as { code?: string })?.code ?? error) })
      throw error
    }
    state.requests.push(request)
    if (options.notReady) return { ok: false, code: 'campaign_history_not_ready', message: campaignHistoryErrorMessage('campaign_history_not_ready') }
    if ((state.failNext[request.mode] ?? 0) > 0) {
      state.failNext[request.mode] = (state.failNext[request.mode] ?? 0) - 1
      return { ok: false, code: 'campaign_history_timeout', message: campaignHistoryErrorMessage('campaign_history_timeout') }
    }
    if (options.malformed?.includes(request.mode)) {
      return { ok: true, data: { mode: request.mode, cursor: null, truncated: false } as never }
    }
    const customer = request.groupBy === 'customer'
    const rows = base.map(r => customer ? { ...r, key: r.uid, sends: 2, campaignCount: 2, isFriend: r.dataId === 1 } : r)
    if (request.mode === 'catalog') {
      return { ok: true, data: { mode: 'catalog', accounts: [{ id: 11, name: 'Zalo A', deleted: false }, { id: 22, name: 'Zalo B', deleted: true }],
        campaigns: [{ id: 900, name: 'Chiến dịch 900', accountId: 11, kind: 'zalo_message_phone', createdAt: '2026-12-01T00:00:00Z', size: 3, deleted: false },
          { id: 901, name: 'Chiến dịch 901', accountId: 22, kind: 'zalo_message_phone', createdAt: '2026-12-02T00:00:00Z', size: 2, deleted: false }],
        campaignTotal: 2 } }
    }
    if (request.mode === 'summary') {
      const results = Object.fromEntries(CAMPAIGN_HISTORY_RESULTS.map(r => [r, base.filter(x => x.result === r).length])) as Record<typeof CAMPAIGN_HISTORY_RESULTS[number], number>
      return { ok: true, data: { mode: 'summary', results, codes: [{ code: 'UNK01', title: 'Không rõ đã gửi', count: 1 }], total: base.length, campaigns: 2 } }
    }
    // Theo khách: DB trả tổng số khách khớp bộ lọc (page lẫn ids).
    const total = customer ? { total: 37 } : {}
    if (request.mode === 'ids') return { ok: true, data: { mode: 'ids', rows, truncated: false, ...total } }
    if (options.slowEmptySearch && !request.search) {
      await new Promise(resolve => setTimeout(resolve, options.slowEmptySearch))
      return { ok: true, data: { mode: 'page', rows: [row(77, { name: 'Dòng cũ' })], cursor: null } }
    }
    if (request.search) return { ok: true, data: { mode: 'page', rows: rows.filter(r => r.name.includes(request.search) || r.phone.includes(request.search)), cursor: null } }
    // Trang 1: 3 dòng + con trỏ, trang 2: phần còn lại.
    return request.cursor
      ? { ok: true, data: { mode: 'page', rows: rows.slice(3), cursor: null, ...total } }
      : { ok: true, data: { mode: 'page', rows: rows.slice(0, 3), cursor: customer ? '3' : '900:3', ...total } } // dạng con trỏ thật của V786
  }
  root.render(
    <CampaignHistoryDataModal
      open
      target={target}
      campaignName="Chiến dịch đích"
      campaignAccountIds={options.accounts ?? [11]}
      existingPhones={options.existingPhones ?? ['0900000099']}
      existingUids={options.existingUids ?? []}
      read={read}
      onClose={() => { state.closed += 1 }}
      onConfirm={rows => { state.confirmed = rows }}
    />,
  )
}

;(window as unknown as { chdSmoke: unknown }).chdSmoke = { mount, state }
