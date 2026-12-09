/**
 * Bộ hẹn giờ của Copy từ nguồn (Đăng tin BĐS đợt 4): hỏi DB nguồn nào đến giờ lấy tin (RPC due, đã giữ chỗ 20 phút), chạy lần lượt từng nguồn
 * (listingSourceService.runListingSourceOnce), lượt kế theo giờ DB trả (1–30 phút). Chỉ chạy khi app mở và tổ chức bật đăng tin.
 * Gọi DB: một lần due mỗi lượt; lưu nguồn / bấm "Lấy tin ngay" thì gọi wake() để hỏi lại sau vài giây.
 */
import type { DueListingSource } from '../data/repositories/listingSourceRepository'

const MIN_DELAY_MS = 60_000
const MAX_DELAY_MS = 30 * 60_000
const FAIL_DELAY_MS = 5 * 60_000
const FIRST_DELAY_MS = 2 * 60_000
const WAKE_DELAY_MS = 3_000

export interface ListingSourceWatcherDeps {
  enabled(): boolean
  /** Máy vừa thức sau khi ngủ (bộ giữ máy ngủ): chưa nhận việc mới. */
  canStartWork(): boolean
  due(): Promise<{ items: DueListingSource[]; nextAt: string | null }>
  run(source: DueListingSource, signal: AbortSignal): Promise<unknown>
  /** Lỗi không phải tạm thời (tính năng tắt / chưa có trên DB / hết phiên): ngừng tới lần start sau. */
  isFatal(error: unknown): boolean
  now?(): number
}

export class ListingSourceWatcher {
  private timer: NodeJS.Timeout | null = null
  private controller: AbortController | null = null
  private running: Promise<void> | null = null
  private active = false

  constructor(private readonly deps: ListingSourceWatcherDeps) {}

  sync(): void {
    if (this.deps.enabled()) this.start()
    else this.stop()
  }

  start(): void {
    if (this.active) return
    this.active = true
    this.schedule(FIRST_DELAY_MS)
  }

  stop(): void {
    this.active = false
    if (this.timer) clearTimeout(this.timer)
    this.timer = null
    this.controller?.abort()
    this.controller = null
  }

  /** Nguồn vừa lưu / bấm "Lấy tin ngay": hỏi lại sớm (không chen vào lượt đang chạy). */
  wake(): void {
    if (!this.active || this.running) return
    this.schedule(WAKE_DELAY_MS)
  }

  /** Chạy một lượt ngay (bài kiểm). Trả số ms tới lượt kế. */
  async runOnce(): Promise<number> {
    const controller = new AbortController()
    this.controller = controller
    try {
      return await this.pass(controller.signal)
    } finally {
      if (this.controller === controller) this.controller = null
    }
  }

  private schedule(ms: number): void {
    if (this.timer) clearTimeout(this.timer)
    if (!this.active) return
    this.timer = setTimeout(() => {
      this.timer = null
      const controller = new AbortController()
      this.controller = controller
      this.running = this.pass(controller.signal).then(next => this.schedule(next), error => {
        if (controller.signal.aborted) return
        if (this.deps.isFatal(error)) { this.stop(); return }
        console.warn('[listing-source] lượt hỏi nguồn lỗi:', error instanceof Error ? error.message : error)
        this.schedule(FAIL_DELAY_MS)
      }).finally(() => {
        if (this.controller === controller) this.controller = null
        this.running = null
      })
    }, ms)
  }

  private async pass(signal: AbortSignal): Promise<number> {
    const now = this.deps.now?.() ?? Date.now()
    if (!this.deps.enabled()) return MAX_DELAY_MS
    if (!this.deps.canStartWork()) return MIN_DELAY_MS
    const { items, nextAt } = await this.deps.due()
    for (const source of items) {
      signal.throwIfAborted()
      await this.deps.run(source, signal)
    }
    if (items.length) return MIN_DELAY_MS
    const at = nextAt ? Date.parse(nextAt) : NaN
    if (!Number.isFinite(at)) return MAX_DELAY_MS
    return Math.min(MAX_DELAY_MS, Math.max(MIN_DELAY_MS, at - now + 1_000))
  }
}
