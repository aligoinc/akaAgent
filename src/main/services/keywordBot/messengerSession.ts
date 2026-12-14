/**
 * Trang Messenger ẩn của một tài khoản Facebook cho Bot từ khoá.
 *
 * Hai cửa sổ ẩn, cùng phân vùng `persist:account_<id>` (cookie, proxy) với tab Trình duyệt, tắt tiếng, không bao giờ nhận focus:
 *   - cửa sổ nghe: mở facebook.com/messages/ và không điều hướng nữa. Mở đoạn chat ở đây thì trang tải lại 4–5 giây và mất tin tới trong
 *     lúc đó, nên việc gửi làm ở cửa sổ khác;
 *   - cửa sổ gửi: mở khi cần trả lời, rảnh một lúc thì đóng.
 * Đoạn nghe và đoạn gửi là block trong DB (`[bot] fb_messenger_listen`, `[bot] fb_messenger_reply`). Trạng thái đăng nhập / danh tính Page đọc
 * từ cookie của phiên, không đọc DB. Không gọi prepare phiên (áp lại proxy là cắt mọi request đang chạy của chiến dịch), chỉ hỏi đã sẵn sàng chưa.
 */
import { BrowserWindow, session as electronSession } from 'electron'
import { BlockExecutor } from '../../v2/runtime/blockExecutor'
import { DEFAULT_USER_AGENT } from '../../v2/runtime/backgroundPageManager'
import { PageController } from '../../v2/runtime/pageController'
import { monotonicNow } from '../../../shared/monotonicNow'
import { keywordDbText, type KeywordBotLogStep } from '../../../shared/keywordBot'
import type { MessengerDrain, MessengerIdentity, MessengerProbe, MessengerSendInput, MessengerSendOutput, MessengerSession } from './keywordBotTypes'
import type { KeywordBotEvidenceInput } from './keywordBotEvidence'
import type { MessengerRawItem } from './keywordBotGather'

export const MESSENGER_LISTEN_BLOCK = '[bot] fb_messenger_listen'
export const MESSENGER_REPLY_BLOCK = '[bot] fb_messenger_reply'

export interface MessengerScripts {
  url: string
  install: string
  drain: string
  probe: string
}

export interface MessengerBlockSource {
  listenScripts(): Promise<MessengerScripts>
  replyCode(): Promise<string>
}

/** Đọc đoạn nghe từ block (block trả các đoạn script, không đụng trang). */
export async function readMessengerScripts(code: string): Promise<MessengerScripts> {
  const result = await new BlockExecutor().execute({ code, blockName: MESSENGER_LISTEN_BLOCK, timeoutMs: 5_000 }, {
    input: {}, page: null, vars: {}, signal: new AbortController().signal
  })
  const output = result.output as Partial<Record<'url' | 'install' | 'drain' | 'probe', unknown>> & { version?: unknown }
  const url = String(output.url ?? '')
  if (!result.success || output.version !== 1 || !/^https:\/\/([a-z]+\.)?facebook\.com\/messages/.test(url)
    || [output.install, output.drain, output.probe].some(item => typeof item !== 'string' || !item.trim())) {
    throw new Error(`Block ${MESSENGER_LISTEN_BLOCK} không hợp lệ${result.error ? `: ${result.error}` : ''}`)
  }
  return { url, install: String(output.install), drain: String(output.drain), probe: String(output.probe) }
}

/** `userAgent` null: giữ UA gốc của app (cửa sổ TikTok dùng như chiến dịch TikTok, không giả Chrome Windows). */
export function createHiddenWindow(partition: string, userAgent: string | null = DEFAULT_USER_AGENT): BrowserWindow {
  const win = new BrowserWindow({
    width: 1920,
    height: 1080,
    show: false,
    skipTaskbar: true,
    frame: false,
    paintWhenInitiallyHidden: true,
    webPreferences: {
      partition,
      sandbox: false,
      contextIsolation: true,
      nodeIntegration: false,
      backgroundThrottling: false,
      offscreen: true
    }
  })
  win.setMenuBarVisibility(false)
  const wc = win.webContents
  if (userAgent) wc.setUserAgent(userAgent)
  wc.setBackgroundThrottling(false)
  wc.setAudioMuted(true)
  wc.setWindowOpenHandler(() => ({ action: 'deny' }))
  const guard = (event: Electron.Event, url: string): void => { if (!/^https?:\/\//i.test(url)) event.preventDefault() }
  wc.on('will-navigate', guard)
  wc.on('will-redirect', guard)
  wc.on('render-process-gone', () => { if (!win.isDestroyed()) win.destroy() })
  return win
}

/** Trang đưa cho block, khoá lại được: lượt đã chốt kết quả thì block chạy dở không bấm thêm gì. */
export function gatedPage(page: PageController, gate: { stopped: boolean }): PageController {
  return new Proxy(page, {
    get(target, prop) {
      const value: unknown = Reflect.get(target, prop, target)
      if (typeof value !== 'function') return value
      return (...args: unknown[]): unknown => {
        if (gate.stopped) throw new Error('Block bị huỷ')
        return value.apply(target, args)
      }
    }
  })
}

export function destroyWindow(win: BrowserWindow | null): void {
  if (!win || win.isDestroyed()) return
  try { win.destroy() } catch { /* đã đóng */ }
}

export class ElectronMessengerSession implements MessengerSession {
  protected readonly partition: string
  protected listener: BrowserWindow | null = null
  protected listenerReady = false
  private scripts: MessengerScripts | null = null
  protected sender: BrowserWindow | null = null
  private senderPage: PageController | null = null
  private senderBusy = false
  private senderIdleAt = 0
  protected destroyed = false
  /** Tên block nghe / gửi (ghi kèm ảnh lỗi); kênh khác đổi ở lớp con. */
  protected listenBlockName = MESSENGER_LISTEN_BLOCK
  protected replyBlockName = MESSENGER_REPLY_BLOCK
  /** UA của cửa sổ ẩn; null = UA gốc của app. */
  protected userAgent: string | null = DEFAULT_USER_AGENT

  constructor(
    protected readonly accountId: number,
    protected readonly options: {
      blocks: MessengerBlockSource
      isSessionPrepared: () => boolean
      /** Chụp ảnh + DOM trang lúc lỗi, trả mã ảnh. */
      evidence?: (wc: Electron.WebContents, input: KeywordBotEvidenceInput) => Promise<string | null>
    }
  ) {
    this.partition = `persist:account_${accountId}`
  }

  async identity(): Promise<MessengerIdentity> {
    if (!this.options.isSessionPrepared()) return 'session_not_ready'
    const cookies = await electronSession.fromPartition(this.partition).cookies.get({ url: 'https://www.facebook.com/' })
    const has = (name: string): boolean => cookies.some(cookie => cookie.name === name && cookie.value !== '')
    if (!has('c_user') || !has('xs')) return 'not_logged_in'
    return has('i_user') ? 'page' : 'ok'
  }

  isListenerOpen(): boolean {
    return this.listenerReady && this.listener !== null && !this.listener.isDestroyed()
  }

  async openListener(): Promise<void> {
    this.closeListener()
    if (this.destroyed) throw new Error('Phiên đã đóng')
    const scripts = await this.options.blocks.listenScripts()
    this.scripts = scripts
    const win = createHiddenWindow(this.partition, this.userAgent)
    this.listener = win
    win.on('closed', () => {
      if (this.listener !== win) return
      this.listener = null
      this.listenerReady = false
    })
    // Gắn ngay khi DOM xong (cả khi trang tự tải lại) để không sót gói phát lại lúc mở trang.
    win.webContents.on('dom-ready', () => { void this.run(win, scripts.install).catch(() => undefined) })
    await new PageController(win.webContents).open(scripts.url, 45_000)
    if (this.listener !== win) throw new Error('Cửa sổ Messenger đã đóng')
    this.listenerReady = true
  }

  /** Chạy trên khung chính, không đợi trang hết "đang tải" (trang Messenger tải tài nguyên liên tục). */
  protected async run(win: BrowserWindow, code: string): Promise<unknown> {
    if (win.isDestroyed()) throw new Error('Cửa sổ Messenger đã đóng')
    const frame = win.webContents.mainFrame
    if (!frame) throw new Error('Cửa sổ Messenger chưa có trang')
    return frame.executeJavaScript(code, true)
  }

  async drain(): Promise<MessengerDrain> {
    const win = this.listener
    const scripts = this.scripts
    if (!win || !scripts) throw new Error('Cửa sổ Messenger chưa mở')
    const raw = await this.run(win, scripts.drain) as Partial<MessengerDrain> | null
    if (!raw || typeof raw !== 'object') throw new Error('Đoạn lấy tin trả kết quả lạ')
    if (!raw.installed) await this.run(win, scripts.install).catch(() => undefined)
    return {
      href: String(raw.href ?? ''),
      ready: String(raw.ready ?? ''),
      installed: raw.installed === true,
      packets: Number(raw.packets) || 0,
      items: Array.isArray(raw.items) ? raw.items.slice(0, 1000) as MessengerRawItem[] : []
    }
  }

  async probe(): Promise<MessengerProbe | null> {
    const win = this.listener
    const scripts = this.scripts
    if (!win || !scripts) return null
    const raw = await this.run(win, scripts.probe) as { threads?: unknown; unread?: unknown } | null
    if (!raw || !Array.isArray(raw.unread)) return null
    return {
      threads: Number(raw.threads) || 0,
      unread: raw.unread.slice(0, 100).map(row => ({ path: String((row as { path?: unknown })?.path ?? ''), hash: String((row as { hash?: unknown })?.hash ?? '') }))
        .filter(row => row.path !== '')
    }
  }

  closeListener(): void {
    const win = this.listener
    this.listener = null
    this.listenerReady = false
    destroyWindow(win)
  }

  async captureListener(code: string, message: string | null): Promise<void> {
    await this.capture(this.listener, { accountId: this.accountId, step: 'listen', code, message, blockName: this.listenBlockName })
  }

  protected async capture(win: BrowserWindow | null, input: KeywordBotEvidenceInput): Promise<string | null> {
    if (!this.options.evidence || !win || win.isDestroyed()) return null
    return this.options.evidence(win.webContents, input).catch(() => null)
  }

  /** Lượt trả lời lỗi: chụp trang đang mở, mã ảnh đi kèm kết quả lượt. */
  private async withEvidence(output: MessengerSendOutput): Promise<MessengerSendOutput> {
    if (output.outcome === 'sent' || output.outcome === 'staff_answered' || output.reason === 'app_stopped') return output
    const trace = Array.isArray(output.route?.trace) ? Array.from(output.route.trace as unknown[]).map(String).join(' > ') : ''
    const screenshotId = await this.capture(this.sender, {
      accountId: this.accountId, step: 'reply', code: output.reason ?? output.outcome,
      message: [output.errorMessage, trace].filter(Boolean).join(' | ') || null, blockName: this.replyBlockName
    })
    return screenshotId ? { ...output, route: { ...output.route, screenshotId } } : output
  }

  private openSender(): PageController {
    if (this.sender && !this.sender.isDestroyed() && this.senderPage) return this.senderPage
    const win = createHiddenWindow(this.partition, this.userAgent)
    this.sender = win
    this.senderPage = new PageController(win.webContents)
    win.on('closed', () => {
      if (this.sender !== win) return
      this.sender = null
      this.senderPage = null
    })
    return this.senderPage
  }

  private closeSender(): void {
    const win = this.sender
    this.sender = null
    this.senderPage = null
    destroyWindow(win)
  }

  async send(input: MessengerSendInput, signal: AbortSignal): Promise<MessengerSendOutput> {
    const vars: { phase?: string; result?: Partial<MessengerSendOutput> } = {}
    if (signal.aborted || this.destroyed) return { outcome: 'failed', reason: 'app_stopped', customerName: null, steps: [] }
    const code = await this.options.blocks.replyCode()
    this.senderBusy = true
    try {
      const gate = { stopped: false }
      const page = gatedPage(this.openSender(), gate)
      const aborted = new Promise<'aborted'>(resolve => signal.addEventListener('abort', () => resolve('aborted'), { once: true }))
      const execution = new BlockExecutor().execute({ code, blockName: this.replyBlockName }, {
        input: { ...input }, page, vars: vars as Record<string, unknown>, signal
      })
      const raced = await Promise.race([execution, aborted])
      // Từ đây block không chạm trang được nữa, kể cả trong lúc chụp ảnh lỗi: kết quả chốt theo bước đang đứng.
      gate.stopped = true
      const output = raced === 'aborted' ? null : raced.output as Partial<MessengerSendOutput>
      if (raced !== 'aborted' && raced.success && output?.outcome) return await this.withEvidence(normalizeOutput(output))
      const message = raced === 'aborted' ? 'Dừng giữa lúc gửi' : raced.error ?? 'Đoạn gửi trả kết quả lạ'
      try {
        return await this.withEvidence(interruptedOutput(vars, signal, message))
      } finally {
        this.closeSender()
      }
    } finally {
      this.senderBusy = false
      this.senderIdleAt = monotonicNow()
    }
  }

  closeIdleSender(idleMs: number): void {
    if (!this.sender || this.senderBusy || monotonicNow() - this.senderIdleAt < idleMs) return
    this.closeSender()
  }

  destroy(): void {
    this.destroyed = true
    this.closeListener()
    this.closeSender()
  }
}

function normalizeSteps(value: unknown): KeywordBotLogStep[] {
  if (!Array.isArray(value)) return []
  // Array.from: mảng do block trả thuộc ngữ cảnh vm, chép sang mảng thường.
  return Array.from(value).slice(0, 30).map(raw => {
    const step = raw as Partial<KeywordBotLogStep>
    const status = ['planned', 'queued', 'sent', 'failed', 'unknown', 'skipped'].includes(String(step.status)) ? step.status! : 'unknown'
    return { kind: step.kind === 'image' ? 'image' : 'text', status, ...(step.text ? { text: keywordDbText(step.text, 500) } : {}) }
  })
}

function normalizeOutput(output: Partial<MessengerSendOutput>): MessengerSendOutput {
  return {
    outcome: ['sent', 'partial', 'failed', 'unknown', 'staff_answered'].includes(String(output.outcome)) ? output.outcome! : 'unknown',
    reason: output.reason ? String(output.reason) : null,
    customerName: output.customerName ? keywordDbText(output.customerName, 200).trim() || null : null,
    steps: normalizeSteps(output.steps),
    route: output.route && typeof output.route === 'object' ? { ...output.route } : undefined
  }
}

/** Block bị ngắt hoặc ném lỗi: chưa bấm gửi thì chắc chắn chưa gửi; đã bấm thì không rõ, không gửi lại. */
export function interruptedOutput(vars: { phase?: string; result?: Partial<MessengerSendOutput> }, signal: AbortSignal, message: string): MessengerSendOutput {
  const phase = String(vars.phase ?? 'opening')
  const partial = normalizeOutput({ ...(vars.result ?? {}), outcome: 'failed' })
  const committed = /_commit$/.test(phase)
  const textSent = partial.steps.some(step => step.kind === 'text' && step.status === 'sent')
  const steps = phase === 'text_commit' ? [...partial.steps, { kind: 'text' as const, status: 'unknown' as const }]
    : phase === 'image_commit' ? [...partial.steps, { kind: 'image' as const, status: 'unknown' as const }] : partial.steps
  return {
    ...partial,
    outcome: committed ? 'unknown' : textSent || phase === 'done' ? (phase === 'done' ? 'unknown' : 'partial') : 'failed',
    reason: signal.aborted && signal.reason !== 'timeout' ? 'app_stopped' : committed ? 'send_unknown' : 'send_failed',
    steps,
    errorMessage: keywordDbText(message, 300)
  }
}
