/**
 * Bot từ khoá trên Desktop: nối `KeywordBotRuntime` với DB, cửa sổ Messenger, thư viện ảnh và giao diện.
 */
import { randomUUID } from 'crypto'
import { app } from 'electron'
import { getBlockByName } from '../../data/repositories/blockRepository'
import {
  KeywordBotError, callKeywordBotRpc, isKeywordBotRpcMissing, runKeywordBotAction, type KeywordBotClientInfo
} from '../../data/repositories/keywordBotRepository'
import { monotonicNow } from '../../../shared/monotonicNow'
import {
  KEYWORD_BOT_RELOAD_ACTIONS, KEYWORD_BOT_UI_ACTIONS, isKeywordBotTiktok,
  type KeywordBotCallResult, type KeywordBotMedia, type KeywordBotReserveResult, type KeywordBotRunnerConfig, type KeywordBotRunnerTarget, type KeywordBotStates
} from '../../../shared/keywordBot'
import { cleanupCampaignMediaTempFiles, downloadCampaignMediaUrl } from '../campaignMediaSource'
import type { ProxyRuntimeService } from '../proxyRuntimeService'
import { captureKeywordBotEvidence } from './keywordBotEvidence'
import { KeywordBotRuntime } from './keywordBotRuntime'
import { ElectronMessengerSession, MESSENGER_LISTEN_BLOCK, MESSENGER_REPLY_BLOCK, readMessengerScripts, type MessengerBlockSource, type MessengerScripts } from './messengerSession'
import type { LoadedKeywordBotMedia } from './keywordBotTypes'
import { readTiktokDmListenConfig, TiktokDmSession, TIKTOK_DM_LISTEN_BLOCK, TIKTOK_DM_REPLY_BLOCK, type TiktokDmBlockSource, type TiktokDmListenConfig } from './tiktokDmSession'

const BLOCK_TTL_MS = 10 * 60_000

function createBlockSource(): MessengerBlockSource & { invalidate(): void } {
  let scripts: { at: number; value: MessengerScripts } | null = null
  let reply: { at: number; value: string } | null = null
  const code = async (name: string): Promise<string> => {
    const block = await getBlockByName(name)
    if (!block?.code) throw new Error(`Không đọc được block ${name}`)
    return block.code
  }
  return {
    async listenScripts() {
      if (!scripts || monotonicNow() - scripts.at > BLOCK_TTL_MS) scripts = { at: monotonicNow(), value: await readMessengerScripts(await code(MESSENGER_LISTEN_BLOCK)) }
      return scripts.value
    },
    async replyCode() {
      if (!reply || monotonicNow() - reply.at > BLOCK_TTL_MS) reply = { at: monotonicNow(), value: await code(MESSENGER_REPLY_BLOCK) }
      return reply.value
    },
    invalidate() {
      scripts = null
      reply = null
    }
  }
}

function createTiktokBlockSource(): TiktokDmBlockSource & { invalidate(): void } {
  let listen: { at: number; value: TiktokDmListenConfig } | null = null
  let reply: { at: number; value: string } | null = null
  const code = async (name: string): Promise<string> => {
    const block = await getBlockByName(name)
    if (!block?.code) throw new Error(`Không đọc được block ${name}`)
    return block.code
  }
  return {
    async listenConfig() {
      if (!listen || monotonicNow() - listen.at > BLOCK_TTL_MS) listen = { at: monotonicNow(), value: await readTiktokDmListenConfig(await code(TIKTOK_DM_LISTEN_BLOCK)) }
      return listen.value
    },
    async replyCode() {
      if (!reply || monotonicNow() - reply.at > BLOCK_TTL_MS) reply = { at: monotonicNow(), value: await code(TIKTOK_DM_REPLY_BLOCK) }
      return reply.value
    },
    invalidate() {
      listen = null
      reply = null
    }
  }
}

/** Tải ảnh trả lời từ thư viện về máy; ảnh nào lỗi thì bỏ ảnh đó. */
export async function loadKeywordBotMedia(media: KeywordBotMedia[]): Promise<LoadedKeywordBotMedia> {
  const temps: string[] = []
  const files: string[] = []
  const items: KeywordBotMedia[] = []
  const failed: KeywordBotMedia[] = []
  for (const item of media) {
    try {
      if (!item.url) throw new Error('Ảnh không có địa chỉ')
      files.push(await downloadCampaignMediaUrl(item.url, item.fileName || 'image', temps))
      items.push(item)
    } catch {
      failed.push(item)
    }
  }
  return { files, items, failed, cleanup: () => cleanupCampaignMediaTempFiles(temps) }
}

export interface DesktopKeywordBot {
  runtime: KeywordBotRuntime
  call(action: unknown, payload: unknown): Promise<KeywordBotCallResult>
  states(): KeywordBotStates
}

export function createDesktopKeywordBot(options: {
  proxyRuntime: Pick<ProxyRuntimeService, 'isAccountSessionPrepared'>
  canStartWork: () => boolean
  active: () => boolean
  onStates: (states: KeywordBotStates) => void
}): DesktopKeywordBot {
  const client: KeywordBotClientInfo = { kind: 'desktop', version: app.getVersion() }
  const runnerId = `desktop:${randomUUID()}`
  const blocks = createBlockSource()
  const tiktokBlocks = createTiktokBlockSource()
  const lastWarnAt = new Map<string, number>()

  const runtime = new KeywordBotRuntime({
    active: options.active,
    canStartWork: options.canStartWork,
    mono: monotonicNow,
    sleep: ms => new Promise(resolve => setTimeout(resolve, ms)),
    loadConfig: () => runKeywordBotAction<KeywordBotRunnerConfig>('runner_config', {}, client),
    reserve: payload => runKeywordBotAction<KeywordBotReserveResult>('runner_reserve', { ...payload, runner: runnerId }, client),
    report: payload => runKeywordBotAction('runner_report', payload as unknown as Record<string, unknown>, client),
    log: items => runKeywordBotAction('runner_log', { items, runner: runnerId }, client),
    isRpcMissing: isKeywordBotRpcMissing,
    createSession: (target: KeywordBotRunnerTarget) => {
      const isSessionPrepared = (): boolean => options.proxyRuntime.isAccountSessionPrepared({ id: target.accountId, proxyId: target.proxyId ?? undefined })
      return isKeywordBotTiktok(target.channel)
        ? new TiktokDmSession(target.accountId, { blocks: tiktokBlocks, isSessionPrepared, evidence: captureKeywordBotEvidence })
        : new ElectronMessengerSession(target.accountId, { blocks, isSessionPrepared, evidence: captureKeywordBotEvidence })
    },
    loadMedia: loadKeywordBotMedia,
    newRequestKey: () => randomUUID(),
    onStates: options.onStates,
    warn: (kind, detail) => {
      if (kind === 'open_failed' || kind === 'channel_silent') {
        blocks.invalidate()
        tiktokBlocks.invalidate()
      }
      const key = `${kind}:${String(detail?.accountId ?? '')}`
      if (monotonicNow() - (lastWarnAt.get(key) ?? -Infinity) < 60_000) return
      lastWarnAt.set(key, monotonicNow())
      console.warn('[KeywordBot]', kind, detail ?? {})
    }
  })

  return {
    runtime,
    states: () => runtime.states(),
    async call(action, payload) {
      const name = String(action ?? '')
      if (!(KEYWORD_BOT_UI_ACTIONS as readonly string[]).includes(name)) return { ok: false, code: 'invalid_request', message: 'Yêu cầu không hợp lệ.' }
      if (name === 'states') return { ok: true, data: runtime.states() }
      const body = payload && typeof payload === 'object' && !Array.isArray(payload) ? payload as Record<string, unknown> : {}
      try {
        const result = await callKeywordBotRpc(name, body, client)
        if (result.ok && KEYWORD_BOT_RELOAD_ACTIONS.includes(name)) void runtime.reload().catch(() => undefined)
        return result
      } catch (error) {
        if (isKeywordBotRpcMissing(error)) return { ok: false, code: 'not_installed', message: 'Bot từ khoá đang được cập nhật.' }
        if (error instanceof KeywordBotError) return { ok: false, code: error.code, message: error.message, detail: error.detail }
        return { ok: false, code: 'network', message: 'Không kết nối được máy chủ. Vui lòng thử lại.' }
      }
    }
  }
}
