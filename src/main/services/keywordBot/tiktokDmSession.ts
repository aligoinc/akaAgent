/**
 * Trang tin nhắn TikTok ẩn của một tài khoản cho Bot từ khoá (kênh `tiktok_dm`, docs/KEYWORD_BOT_TIKTOK_PLAN.md).
 *
 * Như Messenger: cửa sổ nghe mở `tiktok.com/messages` rồi không điều hướng nữa, cửa sổ gửi mở khi cần (dùng lại phần gửi của
 * `ElectronMessengerSession` với block `[bot] tiktok_dm_reply`). Khác Messenger:
 *   - tin mới không có kênh trong trang để đọc bằng script: cửa sổ nghe gắn `webContents.debugger` từ `about:blank` (gửi lệnh CDP khi cửa sổ
 *     chưa có trang là treo) và đọc khung websocket / phản hồi tải tin mà trang tự nhận, giải ở `tiktokDmDecode.ts`;
 *   - cửa sổ giữ UA gốc của app như chiến dịch TikTok (không giả Chrome Windows như cửa sổ Facebook);
 *   - đăng nhập đọc từ cookie `sessionid`; captcha nằm ngay trên trang tin nhắn nên trang tự báo (đoạn `state` của block).
 * Chỉ đứng ở danh sách: bấm chọn đoạn chat làm khách thấy "Đã xem" (lệnh 304), nên cửa sổ nghe không bấm gì.
 */
import { BlockExecutor } from '../../v2/runtime/blockExecutor'
import { PageController } from '../../v2/runtime/pageController'
import { TIKTOK_WEB_ORIGIN } from '../../../shared/tiktok'
import { session as electronSession } from 'electron'
import type { KeywordBotEvidenceInput } from './keywordBotEvidence'
import type { MessengerEvent } from './keywordBotGather'
import type { MessengerDrain, MessengerIdentity, MessengerProbe } from './keywordBotTypes'
import { createHiddenWindow, destroyWindow, ElectronMessengerSession } from './messengerSession'
import {
  decodeTiktokFrame, findTiktokDmMessages, tiktokDmEvent, tiktokListenerLocation, TIKTOK_DM_DEFAULT_FIELDS, type TiktokDmFields, type TiktokDmRawMessage
} from './tiktokDmDecode'

export const TIKTOK_DM_LISTEN_BLOCK = '[bot] tiktok_dm_listen'
export const TIKTOK_DM_REPLY_BLOCK = '[bot] tiktok_dm_reply'
const TIKTOK_SESSION_COOKIE = 'sessionid'

/** Cấu hình nghe do block `[bot] tiktok_dm_listen` trả (block không đụng trang). */
export interface TiktokDmListenConfig {
  url: string
  /** Biểu thức chính quy (chuỗi) cho địa chỉ websocket tin nhắn và địa chỉ tải tin. */
  ws: RegExp
  rest: RegExp
  pushCommands: number[]
  fields: TiktokDmFields
  /** Script trong trang: { href, uid, challenge, list, ready }. */
  state: string
  /** Script trong trang: { threads, unread: [{ path, hash }] }. */
  probe: string
}

export interface TiktokDmBlockSource {
  listenConfig(): Promise<TiktokDmListenConfig>
  replyCode(): Promise<string>
}

/** Đọc cấu hình nghe từ block. Sai khuôn thì ném lỗi (bộ chạy báo "Không mở được Tin nhắn TikTok"). */
export async function readTiktokDmListenConfig(code: string): Promise<TiktokDmListenConfig> {
  const result = await new BlockExecutor().execute({ code, blockName: TIKTOK_DM_LISTEN_BLOCK, timeoutMs: 10_000 }, {
    input: {}, page: null, vars: {}, signal: new AbortController().signal
  })
  const output = (result.output ?? {}) as Record<string, unknown>
  const url = String(output.url ?? '')
  const scripts = [output.state, output.probe]
  let ws: RegExp | null = null
  let rest: RegExp | null = null
  try {
    ws = new RegExp(String(output.ws ?? ''))
    rest = new RegExp(String(output.rest ?? ''))
  } catch {
    ws = null
  }
  const rawFields = output.fields && typeof output.fields === 'object' ? output.fields as Record<string, unknown> : {}
  const fields = { ...TIKTOK_DM_DEFAULT_FIELDS }
  for (const key of Object.keys(fields) as Array<keyof TiktokDmFields>) {
    const value = Number(rawFields[key])
    if (Number.isInteger(value) && value > 0 && value < 1000) fields[key] = value
  }
  const push = Array.isArray(output.pushCommands) ? Array.from(output.pushCommands as unknown[]).map(Number).filter(n => Number.isInteger(n) && n > 0) : []
  if (!result.success || output.version !== 1 || !/^https:\/\/www\.tiktok\.com\/messages/.test(url) || !ws || !rest || !String(output.ws ?? '')
    || !String(output.rest ?? '') || push.length === 0 || scripts.some(item => typeof item !== 'string' || !item.trim())) {
    throw new Error(`Block ${TIKTOK_DM_LISTEN_BLOCK} không hợp lệ${result.error ? `: ${result.error}` : ''}`)
  }
  return { url, ws, rest, pushCommands: push, fields, state: String(output.state), probe: String(output.probe) }
}

interface PageState {
  href: string
  uid: string
  challenge: boolean
  list: boolean
  ready: string
}

const SEEN_MAX = 5000
const QUEUE_MAX = 3000

export class TiktokDmSession extends ElectronMessengerSession {
  private config: TiktokDmListenConfig | null = null
  private ownUid = ''
  private queue: TiktokDmRawMessage[] = []
  private readonly seen = new Set<string>()
  private packets = 0
  private sockets = new Map<string, string>()
  private restRequests = new Set<string>()
  private attachedTo: Electron.WebContents | null = null
  /** Trang đã tải được tin (phản hồi tải tin đọc được) từ lần mở này; lúc nào thì chưa. */
  private restLoaded = false
  private openedAt = 0

  constructor(
    accountId: number,
    private readonly tiktok: {
      blocks: TiktokDmBlockSource
      isSessionPrepared: () => boolean
      evidence?: (wc: Electron.WebContents, input: KeywordBotEvidenceInput) => Promise<string | null>
    }
  ) {
    super(accountId, {
      blocks: { listenScripts: () => Promise.reject(new Error('Không dùng cho TikTok')), replyCode: () => tiktok.blocks.replyCode() },
      isSessionPrepared: tiktok.isSessionPrepared,
      evidence: tiktok.evidence
    })
    this.listenBlockName = TIKTOK_DM_LISTEN_BLOCK
    this.replyBlockName = TIKTOK_DM_REPLY_BLOCK
    this.userAgent = null
  }

  private async hasSessionCookie(): Promise<boolean> {
    const cookies = await electronSession.fromPartition(this.partition).cookies.get({ url: TIKTOK_WEB_ORIGIN, name: TIKTOK_SESSION_COOKIE })
    const now = Date.now()
    return cookies.some(cookie => String(cookie.value || '') !== '' && (!cookie.expirationDate || cookie.expirationDate * 1000 > now))
  }

  override async identity(): Promise<MessengerIdentity> {
    if (!this.tiktok.isSessionPrepared()) return 'session_not_ready'
    return await this.hasSessionCookie() ? 'ok' : 'not_logged_in'
  }

  override async openListener(): Promise<void> {
    this.closeListener()
    if (this.destroyed) throw new Error('Phiên đã đóng')
    const config = await this.tiktok.blocks.listenConfig()
    this.config = config
    const win = createHiddenWindow(this.partition, null)
    this.listener = win
    win.on('closed', () => {
      if (this.listener !== win) return
      this.listener = null
      this.listenerReady = false
    })
    const wc = win.webContents
    await wc.loadURL('about:blank')
    if (this.listener !== win) throw new Error('Cửa sổ TikTok đã đóng')
    const dbg = wc.debugger
    dbg.attach('1.3')
    this.attachedTo = wc
    dbg.on('message', (_event, method, params) => this.onDebuggerMessage(wc, method, params))
    dbg.on('detach', () => { if (this.attachedTo === wc) this.attachedTo = null })
    await dbg.sendCommand('Network.enable', { maxResourceBufferSize: 8 * 1024 * 1024, maxTotalBufferSize: 32 * 1024 * 1024 })
    this.restLoaded = false
    this.openedAt = Date.now()
    await new PageController(wc).open(config.url, 45_000)
    if (this.listener !== win) throw new Error('Cửa sổ TikTok đã đóng')
    this.listenerReady = true
  }

  private push(messages: TiktokDmRawMessage[]): void {
    for (const message of messages) {
      if (this.seen.has(message.serverId)) continue
      this.queue.push(message)
    }
    if (this.queue.length > QUEUE_MAX) this.queue.splice(0, this.queue.length - QUEUE_MAX)
  }

  private onDebuggerMessage(wc: Electron.WebContents, method: string, params: any): void {
    const config = this.config
    if (!config || this.attachedTo !== wc) return
    try {
      if (method === 'Network.webSocketCreated') {
        if (config.ws.test(String(params?.url ?? ''))) this.sockets.set(String(params.requestId), String(params.url))
        return
      }
      if (method === 'Network.webSocketClosed') {
        this.sockets.delete(String(params?.requestId ?? ''))
        return
      }
      if (method === 'Network.webSocketFrameReceived') {
        if (!this.sockets.has(String(params?.requestId ?? ''))) return
        const response = params?.response
        if (!response || response.opcode !== 2 || typeof response.payloadData !== 'string' || response.payloadData.length > 4_000_000) return
        const decoded = decodeTiktokFrame(Buffer.from(response.payloadData, 'base64'), { fields: config.fields, pushCommands: config.pushCommands })
        if (decoded.messages.length && decoded.messages.some(message => message.realtime)) this.packets += 1
        this.push(decoded.messages)
        return
      }
      if (method === 'Network.requestWillBeSent') {
        if (params?.request?.method === 'POST' && config.rest.test(String(params.request.url ?? ''))) this.restRequests.add(String(params.requestId))
        if (this.restRequests.size > 200) this.restRequests.clear()
        return
      }
      if (method === 'Network.loadingFinished' || method === 'Network.loadingFailed') {
        const id = String(params?.requestId ?? '')
        if (!this.restRequests.delete(id) || method === 'Network.loadingFailed') return
        void wc.debugger.sendCommand('Network.getResponseBody', { requestId: id }).then((body: { body: string; base64Encoded: boolean }) => {
          if (this.attachedTo !== wc || !body || typeof body.body !== 'string' || body.body.length > 16_000_000) return
          this.push(findTiktokDmMessages(Buffer.from(body.body, body.base64Encoded ? 'base64' : 'utf8'), config.fields, false))
          this.restLoaded = true
        }).catch(() => undefined)
      }
    } catch {
      // Gói lạ: bỏ, không làm hỏng cửa sổ nghe.
    }
  }

  private async readState(): Promise<PageState> {
    const win = this.listener
    const config = this.config
    if (!win || !config) throw new Error('Cửa sổ TikTok chưa mở')
    const raw = await this.run(win, config.state) as Partial<PageState> | null
    if (!raw || typeof raw !== 'object') throw new Error('Đoạn đọc trang trả kết quả lạ')
    return {
      href: String(raw.href ?? ''), uid: /^\d{1,25}$/.test(String(raw.uid ?? '')) ? String(raw.uid) : '', challenge: raw.challenge === true,
      list: raw.list === true, ready: String(raw.ready ?? '')
    }
  }

  override async drain(): Promise<MessengerDrain> {
    const state = await this.readState()
    if (state.uid) this.ownUid = state.uid
    let location = tiktokListenerLocation(state, await this.hasSessionCookie().catch(() => true))
    // Mở trang lúc mất mạng: trang không tải được tin nào, websocket nối lại sau cũng không đẩy lại tin đã lỡ. 20 giây chưa tải được thì coi là mở
    // hỏng (bộ chạy chụp, mở lại theo nhịp chờ), để tin khách nhắn trong lúc đó vẫn được tải lại.
    if (location === 'ok' && !this.restLoaded && Date.now() - this.openedAt > 20_000) location = 'elsewhere'
    const events: Array<{ event: MessengerEvent; realtime: boolean }> = []
    if (this.ownUid) {
      const queue = this.queue
      this.queue = []
      queue.sort((a, b) => a.createMs - b.createMs)
      for (const message of queue) {
        if (this.seen.has(message.serverId)) continue
        this.seen.add(message.serverId)
        const event = tiktokDmEvent(message, this.ownUid)
        if (event) events.push({ event, realtime: message.realtime })
      }
      while (this.seen.size > SEEN_MAX) {
        const oldest = this.seen.values().next().value
        if (oldest === undefined) break
        this.seen.delete(oldest)
      }
    }
    return {
      href: state.href, ready: state.ready, installed: this.attachedTo !== null && this.ownUid !== '' && state.list,
      packets: this.packets, items: [], events, location
    }
  }

  override async probe(): Promise<MessengerProbe | null> {
    const win = this.listener
    const config = this.config
    if (!win || !config) return null
    const raw = await this.run(win, config.probe) as { threads?: unknown; unread?: unknown } | null
    if (!raw || !Array.isArray(raw.unread)) return null
    return {
      threads: Number(raw.threads) || 0,
      unread: Array.from(raw.unread as unknown[]).slice(0, 100)
        .map(row => ({ path: String((row as { path?: unknown })?.path ?? ''), hash: String((row as { hash?: unknown })?.hash ?? '') }))
        .filter(row => row.path !== '')
    }
  }

  override closeListener(): void {
    const win = this.listener
    const wc = this.attachedTo
    this.attachedTo = null
    if (wc && !wc.isDestroyed()) {
      try { wc.debugger.detach() } catch { /* đã gỡ */ }
    }
    this.listener = null
    this.listenerReady = false
    // Mở lại trang thì TikTok tải lại các tin mới: bộ gom đã quên mã tin của lượt đang gom nên phải nhận lại được.
    this.queue = []
    this.seen.clear()
    this.restLoaded = false
    this.sockets.clear()
    this.restRequests.clear()
    this.packets = 0
    destroyWindow(win)
  }
}
