// Fixture cho run-option-ui-smoke.cjs: ô "Không gửi tin đến Zalo đã bị tài khoản chặn" (V729) bản Desktop với IPC giả,
// đặt trong thẻ "Không gửi cho" như form thật.
import '../../src/renderer/src/styles/global.css'
import '../../src/renderer/src/components/CampaignPanels/CampaignSendExclusions.css'
import {createRoot} from 'react-dom/client'
import {useState} from 'react'
import CampaignBlockedTargetsOption from '../../src/renderer/src/components/CampaignPanels/CampaignBlockedTargetsOption'
import type {BlockedTargetsIpcRequest} from '../../src/shared/campaignBlockedTargetsIpc'

const blocked = ['1000000000000002', '1000000000000003']
const state = {calls: [] as BlockedTargetsIpcRequest[], mode: (new URLSearchParams(location.search).get('mode') ?? 'ok') as 'ok' | 'error' | 'off', checked: true, refreshed: [] as number[]}
Object.assign(window, {optionSmoke: state})
Object.assign(window, {electronAPI: {
  campaignBlockedTargets: async (request: BlockedTargetsIpcRequest) => {
    state.calls.push(structuredClone(request))
    if (state.mode === 'error') return {ok: false, message: 'Không kiểm được người bị chặn.'}
    if (state.mode === 'off') return {ok: true, data: {available: false, accounts: [], campaign: null}}
    if ('campaignId' in request) return {ok: true, data: {available: true, accounts: [], campaign: {campaignId: request.campaignId, skipEnabled: true, checkedRows: 9,
      truncated: false, blockedRows: 2, account: {accountId: 100, accountName: 'Zalo Minh Thư', known: true, blockedTotal: 2, blockedUids: [], blocked: blocked.map((uid, i) => ({uid, name: `Khách ${i + 1}`}))}}}}
    const hits = request.uids.filter((uid): uid is string => !!uid && blocked.includes(uid))
    return {ok: true, data: {available: true, campaign: null, accounts: request.accountIds.map(id => ({accountId: id, accountName: id === 100 ? 'Zalo Minh Thư' : 'Zalo Shop',
      known: true, blockedTotal: id === 100 ? 2 : 0, blockedUids: id === 100 ? hits : [], blocked: id === 100 ? hits.map((uid, i) => ({uid, name: `Khách ${i + 1}`})) : []}))}}
  }
}})

function App() {
  const params = new URLSearchParams(location.search)
  const [checked, setChecked] = useState(true)
  const uids = params.get('uids')?.split(',').filter(Boolean) ?? []
  const accounts = (params.get('accounts') ?? '100').split(',').map(Number).map(id => ({id, name: id === 100 ? 'Zalo Minh Thư' : 'Zalo Shop'}))
  return <section className="send-exclusions sx-card" aria-label="Không gửi cho" style={{maxWidth: 720, margin: 24}}>
    <CampaignBlockedTargetsOption variant={params.get('variant') === 'classic' ? 'classic' : 'card'} actionId={params.get('action') ?? 'zalo_message_group_member'}
      checked={checked} onChange={next => { setChecked(next); state.checked = next }} accounts={accounts} uids={uids} split={params.get('split') === '1'}
      atRun={params.get('atRun') === '1'} campaignId={params.get('campaign') ? Number(params.get('campaign')) : null}
      onRefresh={async id => { state.refreshed.push(id) }} />
  </section>
}
createRoot(document.getElementById('root')!).render(<App />)
