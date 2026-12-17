/**
 * Quyết định khi nào Desktop chuyển máy chủ dữ liệu (xem src/main/data/serverTarget.ts).
 *
 * Kiểm lúc mở app và khi request DB lỗi mạng / 5xx (không thêm hỏi định kỳ). Mỗi lần kiểm:
 * 1. Hỏi máy chủ đang dùng. Trả lời rõ (`cloud` / `viettel`) thì làm theo: khác máy đang dùng là chuyển.
 * 2. Không trả lời rõ (lỗi mạng, 404, 5xx, null…) thì chờ 30 giây, hỏi lại; vẫn không rõ mới hỏi máy còn lại,
 *    và chỉ chuyển khi máy đó trả lời rõ là phải dùng nó. Máy đang dùng chập chờn vài giây không làm app chuyển.
 * Chuyển = ghi file lựa chọn (đọc lại để chắc) rồi khởi động lại app; không đổi địa chỉ khi đang chạy.
 * Ghi file lỗi thì không khởi động lại (tránh vòng lặp). Vừa chuyển dưới 10 phút thì không chuyển tiếp.
 * Module không import electron để kiểm thử bằng node (scripts/server-switch-smoke-test.ts).
 */
import { mkdir, readFile, rename, rm, writeFile } from 'fs/promises'
import { join } from 'path'
import {
  otherServerTarget,
  parseServerTargetAnswer,
  parseStoredServerTarget,
  serializeStoredServerTarget,
  SERVER_ENDPOINTS,
  SERVER_TARGET_FILE,
  SERVER_TARGET_RPC,
  type ServerTarget
} from '../data/serverTarget'

export const SERVER_SWITCH_ASK_TIMEOUT_MS = 5_000
export const SERVER_SWITCH_RECHECK_MS = 30_000
export const SERVER_SWITCH_MIN_TRIGGER_GAP_MS = 60_000
export const SERVER_SWITCH_FLAP_GUARD_MS = 10 * 60_000

export type ServerSwitchResult = 'unchanged' | 'unclear' | 'switching' | 'held' | 'persist_failed' | 'done'

export interface ServerSwitchDeps {
  current: ServerTarget
  /** Lúc lựa chọn hiện tại được ghi (ms), null nếu chưa từng chuyển. */
  lastChangedAt: number | null
  ask(target: ServerTarget): Promise<ServerTarget | null>
  persist(target: ServerTarget): Promise<boolean>
  relaunch(target: ServerTarget): void
  now(): number
  schedule(run: () => void, delayMs: number): void
  log(message: string): void
}

export class ServerSwitchMonitor {
  private running: Promise<ServerSwitchResult> | null = null
  private finished = false
  private unclearSince: number | null = null
  private lastTriggerAt = Number.NEGATIVE_INFINITY
  private recheckPending = false

  constructor(private readonly deps: ServerSwitchDeps) {}

  /** Request DB lỗi mạng / 5xx: kiểm lại, tối đa mỗi phút một lần. */
  trigger(): void {
    const now = this.deps.now()
    if (this.finished || now - this.lastTriggerAt < SERVER_SWITCH_MIN_TRIGGER_GAP_MS) return
    this.lastTriggerAt = now
    void this.check()
  }

  check(): Promise<ServerSwitchResult> {
    if (this.finished) return Promise.resolve('done')
    if (!this.running) this.running = this.run().finally(() => { this.running = null })
    return this.running
  }

  private async ask(target: ServerTarget): Promise<ServerTarget | null> {
    try { return await this.deps.ask(target) } catch { return null }
  }

  private async run(): Promise<ServerSwitchResult> {
    const { current } = this.deps
    const answer = await this.ask(current)
    if (answer) {
      this.unclearSince = null
      return answer === current ? 'unchanged' : this.switchTo(answer)
    }
    const now = this.deps.now()
    if (this.unclearSince === null) this.unclearSince = now
    const waited = now - this.unclearSince
    if (waited < SERVER_SWITCH_RECHECK_MS) {
      this.scheduleRecheck(SERVER_SWITCH_RECHECK_MS - waited)
      return 'unclear'
    }
    const otherAnswer = await this.ask(otherServerTarget(current))
    if (otherAnswer && otherAnswer !== current) return this.switchTo(otherAnswer)
    return 'unclear'
  }

  private scheduleRecheck(delayMs: number): void {
    if (this.recheckPending) return
    this.recheckPending = true
    this.deps.schedule(() => {
      this.recheckPending = false
      void this.check()
    }, delayMs)
  }

  private async switchTo(target: ServerTarget): Promise<ServerSwitchResult> {
    const { lastChangedAt } = this.deps
    // Giờ máy bị chỉnh lùi (mốc ghi nằm ở tương lai) thì bỏ qua chốt, không thì bị giữ tới khi đồng hồ vượt mốc.
    const sinceChange = lastChangedAt === null ? Number.POSITIVE_INFINITY : this.deps.now() - lastChangedAt
    if (sinceChange >= 0 && sinceChange < SERVER_SWITCH_FLAP_GUARD_MS) {
      this.deps.log(`[ServerSwitch] giữ ${this.deps.current}: vừa chuyển chưa tới 10 phút, máy chủ báo ${target}`)
      return 'held'
    }
    let saved = false
    try { saved = await this.deps.persist(target) } catch { saved = false }
    if (!saved) {
      this.deps.log(`[ServerSwitch] không ghi được lựa chọn ${target}, chưa khởi động lại`)
      return 'persist_failed'
    }
    this.finished = true
    this.deps.log(`[ServerSwitch] ${this.deps.current} → ${target}, khởi động lại app`)
    this.deps.relaunch(target)
    return 'switching'
  }
}

/** Hỏi một máy chủ (chỉ apikey công khai, như RPC bootstrap). Không trả lời rõ = null, không ném lỗi. */
export async function askServerTarget(
  target: ServerTarget,
  publishableKey: string,
  send: typeof fetch = fetch
): Promise<ServerTarget | null> {
  try {
    const response = await send(`${SERVER_ENDPOINTS[target]}/rest/v1/rpc/${SERVER_TARGET_RPC}`, {
      method: 'POST',
      headers: { apikey: publishableKey, 'Content-Type': 'application/json', Accept: 'application/json' },
      body: '{}',
      signal: AbortSignal.timeout(SERVER_SWITCH_ASK_TIMEOUT_MS)
    })
    const body = response.status === 200 ? await response.json().catch(() => null) : null
    return parseServerTargetAnswer(response.status, body)
  } catch {
    return null
  }
}

/** Ghi file lựa chọn qua file tạm + rename, rồi đọc lại; chỉ trả true khi đọc lại đúng. */
export async function persistServerTarget(directory: string, target: ServerTarget, now: Date): Promise<boolean> {
  const file = join(directory, SERVER_TARGET_FILE)
  const temporary = `${file}.tmp`
  try {
    await mkdir(directory, { recursive: true })
    await writeFile(temporary, serializeStoredServerTarget(target, now), 'utf8')
    await rename(temporary, file)
    return parseStoredServerTarget(await readFile(file, 'utf8'))?.target === target
  } catch {
    await rm(temporary, { force: true }).catch(() => {})
    return false
  }
}
