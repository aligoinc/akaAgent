/** UI-only orchestration. Refresh is driven by the existing page reader/events, never a timer here. */
export type CampaignSaveStatus = 'tạm dừng' | 'chờ xử lý'
export interface EditableCampaign { id: number; status: string; editReady?: boolean }
export type CampaignEditDialog = {
  kind: 'closed' | 'checking' | 'confirm' | 'waiting' | 'error' | 'save-status' | 'save-confirm'
  campaignId?: number
  error?: string
  /** Lưu sau khi sửa (tạm dừng lúc lưu): hộp hỏi và bước chờ thuộc lần lưu, không phải lần mở form. */
  saving?: boolean
  /** Trạng thái đọc được ngay trước hộp hỏi lúc lưu. */
  currentStatus?: string
  /** Nút mặc định của hộp hỏi lúc lưu: đưa chiến dịch về trạng thái trước khi sửa. */
  defaultStatus?: CampaignSaveStatus
}
/** Kết quả bước tạm dừng lúc lưu. `pauseSent`: form đã gửi lệnh tạm dừng (đóng form mà chưa lưu thì hỏi cho chạy tiếp). */
export type CampaignSaveStep<T> =
  | { kind: 'ready'; campaign: T; status: CampaignSaveStatus; pauseSent: boolean }
  | { kind: 'cancelled'; pauseSent: boolean }

const EDITABLE_STATUSES = ['chờ xử lý', 'đang chạy', 'tạm dừng']

type Operation<T> = {
  id: number
  controller: AbortController
  dispose: () => void
  finish: (campaign: T) => void
  abandon: () => void
  reading: boolean
  queued: boolean
  pausing: boolean
  save?: { priorStatus?: string; status?: CampaignSaveStatus; currentStatus?: string; pauseSent: boolean }
}

export class CampaignEditFlow<T extends EditableCampaign> {
  private state: CampaignEditDialog = { kind: 'closed' }
  private listeners = new Set<() => void>()
  private operation?: Operation<T>
  private saveChoice?: { resolve: (value: CampaignSaveStatus | null) => void; dispose: () => void }

  constructor(private readonly read: (id: number, signal: AbortSignal) => Promise<T | null>, private readonly pause: (id: number) => Promise<unknown>) {}
  getSnapshot = (): CampaignEditDialog => this.state
  subscribe = (listener: () => void): (() => void) => { this.listeners.add(listener); return () => { this.listeners.delete(listener) } }
  private publish(state: CampaignEditDialog): void { this.state = state; this.listeners.forEach(listener => listener()) }
  private statePatch(operation: Operation<T>): Pick<CampaignEditDialog, 'campaignId' | 'saving'> {
    return operation.save ? { campaignId: operation.id, saving: true } : { campaignId: operation.id }
  }
  cancel = (): void => {
    const operation = this.operation
    const choice = this.saveChoice
    this.operation = undefined
    this.saveChoice = undefined
    operation?.controller.abort()
    operation?.dispose()
    choice?.dispose()
    this.publish({ kind: 'closed' })
    operation?.abandon()
    choice?.resolve(null)
  }
  private start(id: number, signal: AbortSignal | undefined, operation: Omit<Operation<T>, 'id' | 'controller' | 'dispose' | 'reading' | 'queued' | 'pausing'>): void {
    const onAbort = () => this.cancel()
    signal?.addEventListener('abort', onAbort, { once: true })
    this.operation = { ...operation, id, controller: new AbortController(), dispose: () => signal?.removeEventListener('abort', onAbort), reading: false, queued: false, pausing: false }
    this.publish({ kind: 'checking', ...this.statePatch(this.operation) })
    void this.check(true)
  }
  /** Mở form sửa sau khi chiến dịch đã tạm dừng (sửa nhanh). Trả cấu hình đọc lại lúc đã "tạm dừng", hoặc null khi khách hủy. */
  prepare = (id: number, signal?: AbortSignal): Promise<T | null> => {
    if (this.operation || this.saveChoice || signal?.aborted) return Promise.resolve(null)
    return new Promise(resolve => this.start(id, signal, { finish: resolve, abandon: () => resolve(null) }))
  }
  /**
   * Tạm dừng lúc lưu: đọc trạng thái, hỏi một lần (Không / Lưu, để tạm dừng / Lưu và chạy tiếp), gửi lệnh tạm dừng nếu chiến
   * dịch chưa dừng, chờ tới khi đọc lại thấy "tạm dừng" rồi trả cấu hình vừa đọc (D) để ghép ba bản.
   * `priorStatus`: trạng thái lúc khách bấm Sửa, quyết định nút mặc định.
   * `status`: trạng thái sau khi lưu khách đã chọn ở nơi khác (hộp Xem lại của Form 2): không hỏi lại, tạm dừng luôn.
   */
  prepareSave = (id: number, options: { priorStatus?: string; status?: CampaignSaveStatus; signal?: AbortSignal } = {}): Promise<CampaignSaveStep<T>> => {
    const { signal, priorStatus, status } = options
    if (this.operation || this.saveChoice || signal?.aborted) return Promise.resolve({ kind: 'cancelled', pauseSent: false })
    return new Promise(resolve => {
      const save: NonNullable<Operation<T>['save']> = { priorStatus, status, pauseSent: false }
      this.start(id, signal, {
        save,
        finish: campaign => resolve({ kind: 'ready', campaign, status: save.status || 'tạm dừng', pauseSent: save.pauseSent }),
        abandon: () => resolve({ kind: 'cancelled', pauseSent: save.pauseSent }),
      })
    })
  }
  private settle(operation: Operation<T>, campaign: T): void {
    this.operation = undefined
    operation.dispose()
    this.publish({ kind: 'closed' })
    operation.finish(campaign)
  }
  private async check(initial = false): Promise<void> {
    const operation = this.operation
    if (!operation || operation.pausing) return
    if (operation.reading) { operation.queued = true; return }
    operation.reading = true
    try {
      const campaign = await this.read(operation.id, operation.controller.signal)
      if (this.operation !== operation) return
      if (!campaign) throw new Error('Không tìm thấy chiến dịch.')
      // `read` must return a fresh API/IPC snapshot, never optimistic UI state.
      // Follow the existing pause status contract; runtime claims are not an edit lock.
      if (!EDITABLE_STATUSES.includes(campaign.status)) {
        throw new Error('Chiến dịch đã đổi trạng thái và không còn có thể chỉnh sửa.')
      }
      const save = operation.save
      if (save && !save.status) {
        save.currentStatus = campaign.status
        const prior = save.priorStatus && EDITABLE_STATUSES.includes(save.priorStatus) ? save.priorStatus : campaign.status
        this.publish({
          kind: 'save-confirm', campaignId: operation.id, saving: true, currentStatus: campaign.status,
          defaultStatus: prior === 'tạm dừng' ? 'tạm dừng' : 'chờ xử lý',
        })
      } else if (campaign.status === 'tạm dừng') {
        this.settle(operation, campaign)
      } else if (save) {
        // Đã chọn trạng thái sau khi lưu mà chiến dịch chưa dừng: chờ (đã gửi lệnh), hoặc gửi lệnh (vừa được chạy lại ở nơi khác).
        save.currentStatus = campaign.status
        if (save.pauseSent) this.publish({ kind: 'waiting', campaignId: operation.id, saving: true })
        else void this.pauseForSave(operation)
      } else {
        this.publish({ kind: initial ? 'confirm' : 'waiting', campaignId: operation.id })
      }
    } catch (error) {
      if (this.operation === operation) this.publish({ kind: 'error', ...this.statePatch(operation), error: error instanceof Error ? error.message : 'Không thể kiểm tra chiến dịch.' })
    } finally {
      operation.reading = false
      if (this.operation === operation && operation.queued && this.state.kind === 'waiting') {
        operation.queued = false
        void this.check()
      }
    }
  }
  refresh = (): void => { if (this.state.kind === 'waiting') void this.check() }
  retry = (): void => {
    const operation = this.operation
    if (!operation || this.state.kind !== 'error') return
    if (operation.save?.status) { void this.pauseForSave(operation); return }
    this.publish({ kind: 'checking', ...this.statePatch(operation) })
    void this.check(true)
  }
  private async pauseOperation(operation: Operation<T>, beforePause: () => void, failure: string): Promise<void> {
    operation.pausing = true
    this.publish({ kind: 'waiting', ...this.statePatch(operation) })
    try {
      beforePause()
      await this.pause(operation.id)
      if (this.operation !== operation) return
      operation.pausing = false
      await this.check()
    } catch (error) {
      if (this.operation === operation) this.publish({ kind: 'error', ...this.statePatch(operation), error: error instanceof Error ? error.message : failure })
    } finally { operation.pausing = false }
  }
  confirmPause = async (): Promise<void> => {
    const operation = this.operation
    if (!operation || operation.save || this.state.kind !== 'confirm') return
    await this.pauseOperation(operation, () => undefined, 'Không thể tạm dừng chiến dịch.')
  }
  private async pauseForSave(operation: Operation<T>): Promise<void> {
    const save = operation.save
    if (!save) return
    if (save.currentStatus === 'tạm dừng') {
      // Đang tạm dừng sẵn: không gửi lệnh, chỉ đọc lại cấu hình mới nhất.
      this.publish({ kind: 'checking', campaignId: operation.id, saving: true })
      await this.check()
      return
    }
    // Đánh dấu trước khi gửi: lệnh có thể đã tới DB dù câu trả lời lỗi.
    await this.pauseOperation(operation, () => { save.pauseSent = true }, 'Không thể tạm dừng chiến dịch.')
  }
  chooseSaveStatus = (signal?: AbortSignal): Promise<CampaignSaveStatus | null> => {
    if (this.operation || this.saveChoice || signal?.aborted) return Promise.resolve(null)
    return new Promise(resolve => {
      const onAbort = () => this.cancel()
      signal?.addEventListener('abort', onAbort, { once: true })
      this.saveChoice = { resolve, dispose: () => signal?.removeEventListener('abort', onAbort) }
      this.publish({ kind: 'save-status' })
    })
  }
  selectSaveStatus = (status: CampaignSaveStatus): void => {
    const operation = this.operation
    if (operation?.save && this.state.kind === 'save-confirm') {
      operation.save.status = status
      void this.pauseForSave(operation)
      return
    }
    const choice = this.saveChoice
    if (!choice) return
    this.saveChoice = undefined
    choice.dispose()
    this.publish({ kind: 'closed' })
    choice.resolve(status)
  }
}

/** Never restart completed/running campaigns after an ambiguous resume response. */
export async function resumeSavedCampaigns<T extends EditableCampaign>(
  ids: number[], read: (id: number) => Promise<T | null>, resume: (id: number) => Promise<unknown>, signal: AbortSignal
): Promise<void> {
  for (const id of ids) {
    if (signal.aborted) throw new Error('Phiên sửa chiến dịch đã đóng.')
    const current = await read(id)
    if (signal.aborted) throw new Error('Phiên sửa chiến dịch đã đóng.')
    if (!current) throw new Error('Không tìm thấy chiến dịch đã lưu.')
    if (current.status === 'tạm dừng') {
      await resume(id)
    } else if (!['chờ xử lý', 'đang chạy', 'hoàn thành'].includes(current.status)) {
      throw new Error('Trạng thái chiến dịch đã thay đổi. Vui lòng kiểm tra lại.')
    }
  }
}
