// Desktop fixture: the real CampaignHistoryDataModal with the fuzz backend as `read` (in place of IPC).
import { createRoot, type Root } from 'react-dom/client'
import '../../../src/renderer/src/styles/global.css'
import CampaignHistoryDataModal from '../../../src/renderer/src/components/CampaignHistoryData/CampaignHistoryDataModal'
import { CAMPAIGN_HISTORY_CUSTOMER_MAX_DAYS, CAMPAIGN_HISTORY_CUSTOMER_MAX_SENDS, campaignHistoryErrorMessage, normalizeCampaignHistoryRequest } from '../../../src/shared/campaignHistoryData'
import { CAMPAIGN_HISTORY_CANCELLED } from '../../../src/shared/campaignHistoryDataDesktop'

let root: Root | null = null
let mountIndex = 0
const w = window as any

function mount(config: any) {
  root?.unmount()
  // Fresh container per mount: a deferred unmount of the previous root must not touch the new tree.
  const host = document.getElementById('root')!
  host.querySelectorAll(':scope > div[data-fuzz-mount]').forEach(el => el.remove())
  const container = document.createElement('div')
  container.setAttribute('data-fuzz-mount', String(mountIndex))
  host.appendChild(container)
  root = createRoot(container)
  const core = w.FuzzCore.create({ ...config, mountIndex: mountIndex++, platform: 'desktop', normalize: normalizeCampaignHistoryRequest,
    errorMessage: campaignHistoryErrorMessage, cancelledCode: CAMPAIGN_HISTORY_CANCELLED })
  w.fuzz.state = core.state
  const unmount = () => { root?.unmount(); root = null }
  root.render(
    <CampaignHistoryDataModal open target={config.target} campaignName={config.campaignName ?? 'Chiến dịch đích'}
      campaignAccountIds={config.accounts} existingPhones={config.existingPhones ?? []} existingUids={config.existingUids ?? []}
      read={core.readDesktop}
      onClose={() => { core.state.closed += 1; unmount() }}
      onConfirm={rows => { core.state.confirmed.push(rows); unmount() }} />,
  )
}
w.fuzz = { mount, state: null, limits: { maxDays: CAMPAIGN_HISTORY_CUSTOMER_MAX_DAYS, maxSends: CAMPAIGN_HISTORY_CUSTOMER_MAX_SENDS } }
