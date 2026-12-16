import type { BrowserWindow } from 'electron'
import { IPC_EVENTS, type CampaignLogEntry, type CampaignSummaryRefreshSignal } from '../../shared/types'
import {
  CAMPAIGN_EVENTS_BATCH, CAMPAIGN_EVENTS_BATCH_INTERVAL_MS, CAMPAIGN_EVENTS_BATCH_MAX_LOGS,
  emptyCampaignEventsBatch, type CampaignEventsBatch
} from '../../shared/uiSpeed'

const { CAMPAIGN_LOG, CAMPAIGN_LOG_UPDATED, CAMPAIGN_STATUS_UPDATED } = IPC_EVENTS
type CampaignEvent =
  | { channel: typeof CAMPAIGN_LOG; payload: CampaignLogEntry }
  | { channel: typeof CAMPAIGN_LOG_UPDATED; payload: { id: number } }
  | { channel: typeof CAMPAIGN_STATUS_UPDATED; payload: CampaignSummaryRefreshSignal }

function validId(id: unknown): id is number {
  return typeof id === 'number' && Number.isInteger(id) && id > 0
}

export function mergeCampaignEvents(events: readonly CampaignEvent[]): CampaignEventsBatch {
  const batch = emptyCampaignEventsBatch()
  const ids = new Set<number>()
  const signals = new Map<number | null, CampaignSummaryRefreshSignal>()
  for (const { channel, payload } of events) {
    if (channel === CAMPAIGN_LOG) {
      batch.logs.push(payload)
    } else if (channel === CAMPAIGN_LOG_UPDATED) {
      if (validId(payload?.id)) ids.add(payload.id)
    } else if (!validId(payload?.id)) {
      // A page refresh keeps its first position but only its last payload.
      signals.set(null, payload ?? {})
    } else {
      const previous = signals.get(payload.id)
      if (!previous) {
        signals.set(payload.id, payload)
        continue
      }
      const defined = Object.fromEntries(Object.entries(payload).filter(([, value]) => value !== undefined))
      const merged = { ...previous, ...defined }
      if (previous.invalidateConfig === true) merged.invalidateConfig = true
      signals.set(payload.id, merged)
    }
  }
  if (batch.logs.length > CAMPAIGN_EVENTS_BATCH_MAX_LOGS) {
    batch.droppedLogs = batch.logs.length - CAMPAIGN_EVENTS_BATCH_MAX_LOGS
    batch.logs = batch.logs.slice(batch.droppedLogs)
  }
  batch.logUpdatedIds = [...ids]
  batch.statusSignals = [...signals.values()]
  return batch
}

export class CampaignEventsBatcher {
  private pending: CampaignEvent[] = []
  private timer: ReturnType<typeof setTimeout> | undefined
  private nextSend = 0

  constructor(private readonly send: (batch: CampaignEventsBatch) => void) {}

  intercept(channel: string, payload: unknown): boolean {
    if (channel !== CAMPAIGN_LOG && channel !== CAMPAIGN_LOG_UPDATED && channel !== CAMPAIGN_STATUS_UPDATED) return false
    if (channel === CAMPAIGN_LOG_UPDATED && !validId((payload as { id?: unknown })?.id)) return true
    this.pending.push({ channel, payload } as CampaignEvent)
    if (!this.timer) this.schedule()
    return true
  }

  private schedule(): void {
    const delay = Math.max(0, Math.ceil(this.nextSend - performance.now()))
    this.timer = setTimeout(() => {
      this.timer = undefined
      if (performance.now() < this.nextSend) return this.schedule()
      const batch = mergeCampaignEvents(this.pending)
      this.pending = []
      this.nextSend = performance.now() + CAMPAIGN_EVENTS_BATCH_INTERVAL_MS
      this.send(batch)
    }, delay)
  }

  clear(): void {
    clearTimeout(this.timer)
    this.timer = undefined
    this.pending = []
  }
}

/** Only the Desktop window owns this wrapper. App Server has its own scheduler window. */
export function attachCampaignEventsBatcher(window: BrowserWindow): void {
  const contents = window.webContents
  const send = contents.send.bind(contents)
  const batcher = new CampaignEventsBatcher(batch => {
    if (window.isDestroyed() || contents.isDestroyed()) return
    try { send(CAMPAIGN_EVENTS_BATCH, batch) } catch { /* Renderer closed during delivery. */ }
  })
  contents.send = (channel, ...args) => {
    if (!batcher.intercept(channel, args[0])) send(channel, ...args)
  }
  window.once('closed', () => batcher.clear())
}
