import { UPDATE_STARTUP_CHECK_MAX_WAIT_MS } from '../../shared/uiSpeed'

type GateState = 'idle' | 'checking' | 'prompt' | 'open'
type Clock = Pick<typeof globalThis, 'setTimeout' | 'clearTimeout' | 'performance'>

/** One gate per Desktop process. Only the first startup check owns its result. */
export class StartupUpdateGate {
  private state: GateState = 'idle'
  private readonly waiters = new Set<() => void>()
  private timer?: ReturnType<typeof setTimeout>
  private deadline = Infinity

  constructor(private readonly clock: Clock = globalThis) {}

  beginCheck(): boolean {
    if (this.state !== 'idle') return false
    this.state = 'checking'
    return true
  }

  finishCheck(promptOnStartup: boolean): void {
    if (this.state !== 'checking') return
    // A late response can arrive before the timer callback after an event loop stall.
    if (!promptOnStartup || this.clock.performance.now() >= this.deadline) {
      this.open()
      return
    }
    this.state = 'prompt'
    this.clearTimer()
  }

  wait(signal?: AbortSignal): Promise<void> {
    if (this.state === 'open' || signal?.aborted) return Promise.resolve()
    if (this.state !== 'prompt' && !this.timer) {
      this.deadline = this.clock.performance.now() + UPDATE_STARTUP_CHECK_MAX_WAIT_MS
      this.timer = this.clock.setTimeout(() => this.open(), UPDATE_STARTUP_CHECK_MAX_WAIT_MS)
      this.timer.unref?.()
    }
    // Cancelling a login releases only its waiter. It never answers the update prompt.
    return new Promise(resolve => {
      const done = () => {
        signal?.removeEventListener('abort', done)
        this.waiters.delete(done)
        resolve()
      }
      this.waiters.add(done)
      signal?.addEventListener('abort', done, { once: true })
    })
  }

  open(): void {
    if (this.state === 'open') return
    this.state = 'open'
    this.clearTimer()
    for (const done of this.waiters) done()
  }

  private clearTimer(): void {
    if (this.timer) this.clock.clearTimeout(this.timer)
    this.timer = undefined
  }
}
