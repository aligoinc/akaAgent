import type { Campaign } from '../../shared/types'
import type { RunStepV2, WorkflowDef } from '../../shared/v2Types'
import type { PageController } from '../v2/runtime/pageController'
import type { RunContext, RunResult } from '../v2/runtime/workflowEngine'

export const PAGE_IDENTITY_NODE_PREFIX = 'page_identity_'
const REQUIRED_NODES: Record<string, string> = {
  restore_only: 'if_else', needs_switch: 'if_else', original: 'fb_get_current_identity_name',
  switch: 'fb_switch_identity_by_name', ready: 'fb_campaign_page_identity_state', enter: 'merge',
  capture_result: 'fb_campaign_page_identity_state', restore_join: 'merge', needs_restore: 'if_else',
  restore: 'fb_switch_identity_by_name', restored: 'fb_campaign_page_identity_state',
  result_join: 'merge', result: 'fb_campaign_page_identity_state'
}

export function assertPageIdentityWorkflow(workflow: WorkflowDef | null): asserts workflow is WorkflowDef {
  if (!workflow || Object.entries(REQUIRED_NODES).some(([id, blockName]) => !workflow.nodes.some(node =>
    node.id === PAGE_IDENTITY_NODE_PREFIX + id && node.blockName === blockName
  ))) throw new Error('Workflow chưa có đầy đủ các bước chạy bằng Page. Vui lòng cập nhật workflow trước khi chạy.')
  const restore = workflow.nodes.find(node => node.id === PAGE_IDENTITY_NODE_PREFIX + 'restore')!
  if (restore.config.useOriginalIdentity !== true) throw new Error('Workflow thiếu cấu hình chuyển về danh tính ban đầu.')
  const node = (id: string) => workflow.nodes.find(item => item.id === PAGE_IDENTITY_NODE_PREFIX + id)!
  const validConditions = {
    restore_only: 'vars.runAsPage === true && vars.pageIdentityRestoreOnly === true',
    needs_switch: 'vars.runAsPage === true && vars.pageIdentityReady !== true',
    needs_restore: 'vars.runAsPage === true && !!vars.originalIdentityName && (vars.pageIdentityRestoreOnly === true || vars.pageIdentityRestoreAfterTarget !== false)'
  }
  const invalidConfig = Object.entries(validConditions).some(([id, condition]) =>
    node(id).systemType !== 'ifElse' || node(id).config.condition !== condition
  ) || ['enter', 'restore_join', 'result_join'].some(id => node(id).systemType !== 'merge' || node(id).config.mode !== 'any') ||
    ['ready', 'capture_result', 'restored', 'result'].some(id => node(id).config.pageIdentityStateOperation !== id) ||
    node('switch').config.identityNameFromVars !== 'runAsPageName'
  const expectedEdges = [
    'restore_only:restore_join:true', 'restore_only:needs_switch:false',
    'needs_switch:original:true', 'needs_switch:enter:false', 'original:switch:', 'switch:ready:', 'ready:enter:',
    'original:restore_join:', 'capture_result:restore_join:', 'restore_join:needs_restore:',
    'needs_restore:restore:true', 'needs_restore:result_join:false', 'restore:restored:',
    'restored:result_join:', 'result_join:result:'
  ].sort()
  const internalEdges = workflow.edges.filter(edge => edge.source.startsWith(PAGE_IDENTITY_NODE_PREFIX) && edge.target.startsWith(PAGE_IDENTITY_NODE_PREFIX))
    .map(edge => `${edge.source.slice(PAGE_IDENTITY_NODE_PREFIX.length)}:${edge.target.slice(PAGE_IDENTITY_NODE_PREFIX.length)}:${edge.sourceHandle || ''}`).sort()
  const bodyEdges = workflow.edges.filter(edge => edge.source.startsWith(PAGE_IDENTITY_NODE_PREFIX) !== edge.target.startsWith(PAGE_IDENTITY_NODE_PREFIX))
  // A disconnected or partially edited wrapper must not let restore-only enter
  // the action, or let a failed switch reach the original workflow root.
  if (invalidConfig || JSON.stringify(expectedEdges) !== JSON.stringify(internalEdges) || bodyEdges.length !== 2 ||
    !bodyEdges.some(edge => edge.source === node('enter').id && !edge.sourceHandle) ||
    !bodyEdges.some(edge => edge.target === node('capture_result').id && !edge.sourceHandle) ||
    workflow.nodes.filter(item => !workflow.edges.some(edge => edge.target === item.id)).some(item => item.id !== node('restore_only').id)) {
    throw new Error('Workflow có nhánh chạy bằng Page chưa hợp lệ. Vui lòng cập nhật đầy đủ các kết nối và cấu hình phiên Page.')
  }
}

/**
 * Thời gian tối đa cho một lần chuyển về danh tính ban đầu, tính theo lúc máy THỨC (29/11/2026, khách 2538 trên Mac):
 *  - Hạn cũ 45 giây đo bằng setTimeout: máy đi ngủ giữa lúc chuyển về thì lúc thức dậy hạn đã hết từ lâu, lần chuyển về bị huỷ ngay
 *    ("Block bị huỷ trước khi sleep" sau 100–900 giây), tài khoản nằm lại ở Page.
 *  - Block chuyển danh tính từ V663 chờ từng phần tử (menu 10 giây, mục tên 8 giây, đọc lại sau khi chọn): lúc Facebook tải chậm một lần
 *    chuyển về mất 40–60 giây khi máy vẫn thức, quá hạn 45 giây (đo 28–29/11: lần đạt 14–28 giây, lần hỏng bị cắt ở 37–46 giây).
 */
export const PAGE_IDENTITY_RESTORE_BUDGET_MS = 120_000
/** App đang thoát / bộ lập lịch đã dừng: giữ hạn ngắn như trước để không kéo dài lúc thoát (dấu trên máy lo phần chuyển về ở lần mở sau). */
export const PAGE_IDENTITY_RESTORE_SHUTDOWN_BUDGET_MS = 45_000
export const PAGE_IDENTITY_RESTORE_TIMEOUT_MESSAGE = 'Facebook phản hồi quá chậm.'
const AWAKE_TICK_MS = 1_000
/** Nhịp đếm trễ hơn mức này là máy vừa ngủ / đứng: khoảng đó không tính là thời gian đã chạy. */
const AWAKE_TICK_CAP_MS = 2_000

export interface PageIdentityRestoreOptions {
  /** Hạn một lần thử, tính theo thời gian máy thức. */
  budgetMs?: number
  /** Số lần thử (mặc định 1). Lượt khôi phục từ dấu lúc mở lượt thử 2 lần trước khi báo FB07. */
  attempts?: number
  /** Đồng hồ đơn điệu (kiểm thử truyền đồng hồ giả). */
  now?: () => number
}

/**
 * Hẹn giờ theo thời gian máy thức: cộng dồn từng nhịp 1 giây, nhịp bị trễ (máy ngủ, tiến trình đứng) chỉ tính tối đa AWAKE_TICK_CAP_MS.
 * Trả hàm huỷ hẹn giờ.
 */
export function startAwakeTimer(budgetMs: number, onExpire: () => void, now: () => number = () => performance.now()): () => void {
  let used = 0
  let last = now()
  let done = false
  const timer = setInterval(() => {
    if (done) return
    const current = now()
    used += Math.min(Math.max(0, current - last), AWAKE_TICK_CAP_MS)
    last = current
    if (used < budgetMs) return
    done = true
    clearInterval(timer)
    onExpire()
  }, AWAKE_TICK_MS)
  return () => { done = true; clearInterval(timer) }
}

/**
 * Bọc trang để kết thúc được lời gọi đang chờ: navigate (loadURL chờ mọi tài nguyên) và evaluate (chờ trang hết "đang tải") không nghe
 * tín hiệu huỷ, block chỉ thấy tín hiệu ở lần helpers.sleep kế tiếp nên lần chuyển về từng treo tới 15 phút sau khi hết hạn.
 */
function abandonablePage(page: PageController): { page: PageController; abandon(error: Error): void } {
  const pending = new Set<(error: Error) => void>()
  let abandoned: Error | null = null
  const proxy = new Proxy(page, {
    get(target, property, receiver) {
      const value = Reflect.get(target, property, receiver)
      if (typeof value !== 'function') return value
      return (...args: unknown[]) => {
        const result = (value as (...input: unknown[]) => unknown).apply(target, args)
        if (!result || typeof (result as Promise<unknown>).then !== 'function') return result
        const call = result as Promise<unknown>
        if (abandoned) { call.catch(() => undefined); return Promise.reject(abandoned) }
        return new Promise<unknown>((resolve, reject) => {
          pending.add(reject)
          call.then(resolve, reject).finally(() => pending.delete(reject))
        })
      }
    }
  })
  return {
    page: proxy,
    abandon(error: Error): void {
      abandoned = error
      const rejects = [...pending]
      pending.clear()
      for (const reject of rejects) reject(error)
    }
  }
}

/** Per-execution state only. All Facebook interactions run in the saved workflow. */
export class FacebookCampaignPageIdentity {
  originalIdentityName = ''
  /** Danh tính ban đầu là Page (cookie i_user lúc block đọc tên, V663); null khi block chưa trả (code block trước V663). */
  originalIdentityIsPage: boolean | null = null
  ready = false
  switchAttempted = false
  targetStarted = false
  page: PageController | null = null
  restoreError: Error | null = null
  private restorePromise: Promise<void> | null = null
  private restored = false

  constructor(readonly campaign: Campaign, readonly workflow: WorkflowDef) {
    assertPageIdentityWorkflow(workflow)
  }

  variables(): Record<string, unknown> {
    return {
      runAsPage: true,
      runAsPageUid: this.campaign.extraSettings!.runAsPageUid,
      runAsPageName: this.campaign.extraSettings!.runAsPageName,
      originalIdentityName: this.originalIdentityName,
      // V663: block chuyển danh tính cần biết danh tính ban đầu là Page hay trang cá nhân (trang cá nhân và Page có thể cùng tên).
      ...(this.originalIdentityIsPage === null ? {} : { originalIdentityIsPage: this.originalIdentityIsPage }),
      pageIdentityReady: this.ready,
      pageIdentityRestoreOnly: false,
      pageIdentityRestoreAfterTarget: false
    }
  }

  observe(step: RunStepV2): void {
    const id = step.nodeId
    if (!id.startsWith(PAGE_IDENTITY_NODE_PREFIX)) {
      if (step.status === 'running') this.targetStarted = true
      return
    }
    if (id === PAGE_IDENTITY_NODE_PREFIX + 'original' && step.status === 'success') {
      this.originalIdentityName = String(step.output.identityName || '').trim()
      this.originalIdentityIsPage = typeof step.output.isPage === 'boolean' ? step.output.isPage : null
    }
    if (id === PAGE_IDENTITY_NODE_PREFIX + 'switch' && step.status === 'running') this.switchAttempted = true
    if (id === PAGE_IDENTITY_NODE_PREFIX + 'ready' && step.status === 'success' && step.output.ok === true) this.ready = true
    if (id === PAGE_IDENTITY_NODE_PREFIX + 'restored' && step.status === 'success' && step.output.ok === true) {
      this.ready = false; this.restored = true
    }
  }

  /**
   * Lượt này đã chuyển sang Page, chưa chuyển về và chưa bắt đầu chuyển về: nơi gọi có thể hoãn việc chuyển về (máy sắp ngủ) và để dấu
   * trên máy cho lượt kế tiếp của tài khoản lo.
   */
  get restoreDeferrable(): boolean {
    return this.switchAttempted && !this.restored && !this.restorePromise && !!this.originalIdentityName
  }

  restore(
    run: (workflow: WorkflowDef, variables: Record<string, unknown>, page: PageController, context: RunContext) => Promise<RunResult>,
    context: RunContext,
    options: PageIdentityRestoreOptions = {}
  ): Promise<void> {
    if (this.restorePromise) return this.restorePromise
    if (!this.switchAttempted || this.restored) return Promise.resolve()
    this.restorePromise = this.performRestore(run, context, options).catch(error => {
      this.restoreError = error instanceof Error ? error : new Error(String(error))
      throw this.restoreError
    })
    return this.restorePromise
  }

  private async performRestore(
    run: (workflow: WorkflowDef, variables: Record<string, unknown>, page: PageController, context: RunContext) => Promise<RunResult>,
    context: RunContext,
    options: PageIdentityRestoreOptions
  ): Promise<void> {
    if (!this.originalIdentityName) throw new Error('Không còn tên danh tính ban đầu để chuyển về.')
    const attempts = Math.max(1, Math.floor(options.attempts ?? 1))
    let lastError: unknown = null
    for (let attempt = 1; attempt <= attempts; attempt++) {
      if (!this.page?.isConnected()) throw new Error('Trình duyệt đã đóng, không chuyển về được danh tính ban đầu.')
      try {
        await this.restoreOnce(run, context, this.page, options)
        return
      } catch (error) {
        lastError = error
      }
    }
    throw lastError
  }

  private async restoreOnce(
    run: (workflow: WorkflowDef, variables: Record<string, unknown>, page: PageController, context: RunContext) => Promise<RunResult>,
    context: RunContext,
    page: PageController,
    options: PageIdentityRestoreOptions
  ): Promise<void> {
    const cleanup = new AbortController()
    const guarded = abandonablePage(page)
    // Never race a still-running block against resource release. The fresh
    // signal bounds sleeps/navigation retries while the awaited engine drains.
    // Hết hạn: bật tín hiệu huỷ rồi kết thúc lời gọi đang chờ trên trang, block ném lại lỗi (tín hiệu đã bật) và lượt kết thúc ngay.
    const budgetMs = typeof options.budgetMs === 'number' && options.budgetMs > 0 ? options.budgetMs : PAGE_IDENTITY_RESTORE_BUDGET_MS
    const stopTimer = startAwakeTimer(budgetMs, () => {
      cleanup.abort()
      guarded.abandon(new Error(PAGE_IDENTITY_RESTORE_TIMEOUT_MESSAGE))
    }, typeof options.now === 'function' ? options.now : undefined)
    try {
      const result = await run(this.workflow, { ...this.variables(), pageIdentityRestoreOnly: true }, guarded.page, {
        ...context, signal: cleanup.signal,
        onStepProgress: step => { this.observe(step); context.onStepProgress?.(step) }
      })
      if (result.status !== 'completed' || !this.restored) {
        // Hết hạn: câu của block lúc bị huỷ ("Block bị huỷ trước khi sleep"…) không nói gì với khách.
        if (cleanup.signal.aborted) throw new Error(PAGE_IDENTITY_RESTORE_TIMEOUT_MESSAGE)
        const failed = result.steps.find(step => step.status === 'error')
        throw new Error(failed?.error || result.error || 'Không chuyển về được danh tính ban đầu.')
      }
    } finally { stopTimer() }
  }
}
