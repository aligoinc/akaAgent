import {
  WorkflowDef, WorkflowNode, WorkflowEdge,
  BlockDef, RunV2, RunStepV2, StepStatus, RunStatus, BlockResult,
  ScreenshotCaptureOn, ScreenshotCaptureTiming
} from '../../../shared/v2Types'
import { PageController } from './pageController'
import { BlockExecutor } from './blockExecutor'
import type { BlockRuntimeHelpers } from './blockHelpers'
import * as blockRepo from '../../data/repositories/blockRepository'
import * as workflowV2Repo from '../../data/repositories/workflowV2Repository'
import * as runV2Repo from '../../data/repositories/runV2Repository'

/**
 * Biến lớn chỉ để block đọc, không cần lưu vào auto_runs.variables (bảng nhiều GB): ghi số phần tử thay vì cả danh sách.
 * findDataSeenPostKeys: bài đã đọc khi tìm từ khóa trong group (V755, tới 5.000 khoá).
 */
const RUN_VARIABLES_STORED_AS_COUNT = ['findDataSeenPostKeys']
export function compactRunVariablesForStorage(variables: Record<string, unknown>): Record<string, unknown> {
  let out: Record<string, unknown> | null = null
  for (const key of RUN_VARIABLES_STORED_AS_COUNT) {
    const value = variables[key]
    if (!Array.isArray(value)) continue
    if (!out) out = { ...variables }
    out[key] = { count: value.length }
  }
  return out ?? variables
}

export interface RunContext {
  organizationId?: number | null
  accountId?: number
  campaignId?: number
  campaignInputId?: number | null
  campaignInputDataId?: number
  signal?: AbortSignal
  /** Realtime callback cho mỗi step transition (running → success/error/skipped) */
  onStepProgress?: (step: RunStepV2) => void
  /** Realtime callback cho log từ helpers.log() */
  onLog?: (entry: { nodeId: string; line: string }) => void
  /** Optional helper implementations exposed to JS blocks. */
  runtimeHelpers?: BlockRuntimeHelpers
  /** Best-effort screenshot hook for node-level runtime capture settings. */
  onBlockScreenshot?: (request: BlockScreenshotCaptureRequest, page: PageController) => Promise<void>
  /** Có persist run + run_steps vào DB không. Test runs có thể skip. */
  persist?: boolean
  /** Optional synchronous VM budget for bounded auxiliary workflows. */
  blockTimeoutMs?: number
  /** Main-only immutable cache for optional, non-persisted workflows. Never used by campaigns. */
  preparedBlocks?: ReadonlyMap<number, BlockDef>
  /**
   * Engine v2 (Facebook): hook có await ngay trước khi một block JS bắt đầu. 'stop' = dừng workflow trước block này (ranh giới mốc):
   * block không chạy, các node còn lại không chạy, run kết thúc 'cancelled' kèm stopped = true. Hook ném lỗi thì block không chạy và
   * workflow dừng (lỗi của nơi chạy, không làm hỏng run()). Không có hook thì như cũ (bộ cũ, trình sửa workflow).
   */
  beforeNode?: (info: WorkflowNodeHookInfo) => Promise<'run' | 'stop'>
  /** Engine v2 (Facebook): hook có await sau khi block JS có kết quả (trước khi ghi bước). Ném lỗi thì workflow dừng. */
  afterNode?: (info: WorkflowNodeHookInfo & { result: BlockResult }) => Promise<void>
  /**
   * Engine v2 (Facebook): đọc block hỏng (mạng, quá giờ) sau các lần thử lại thì run() ném WorkflowBlocksUnavailableError trước khi chạy bước
   * nào. Không đặt (bộ cũ, quét data, trình sửa workflow): vẫn chạy, tới bước thiếu block mới lỗi như cũ.
   */
  requireBlocks?: boolean
}

/** Chờ trước mỗi lần đọc lại một block hỏng. */
export const BLOCK_READ_RETRY_MS: readonly number[] = [1_000, 3_000]

/** Không đọc được block của workflow từ cơ sở dữ liệu (mạng, quá giờ): chưa bước nào chạy. */
export class WorkflowBlocksUnavailableError extends Error {
  constructor(readonly detail: string) {
    super('Kết nối mạng bị gián đoạn')
    this.name = 'WorkflowBlocksUnavailableError'
  }
}

export interface WorkflowNodeHookInfo {
  nodeId: string
  blockId: number
  blockName: string
  /** Khoá mốc của lần chạy này: nodeId, trong vòng lặp thêm #i (lồng nhau #i.j). */
  stepKey: string
  loopPath: readonly number[]
  input: Record<string, unknown>
  vars: Record<string, unknown>
  config: Record<string, unknown>
  /** Code block thật sự chạy (codeOverride của node nếu có): engine so md5 với lúc duyệt danh mục bước. */
  blockCode?: string
  runId?: number
  runStepId?: number
}

/** true khi đã chờ đủ; false khi tín hiệu huỷ bật trước đó. */
export function waitOrAbort(ms: number, signal?: AbortSignal): Promise<boolean> {
  if (signal?.aborted) return Promise.resolve(false)
  return new Promise(resolve => {
    const done = (value: boolean): void => {
      clearTimeout(timer)
      signal?.removeEventListener('abort', onAbort)
      resolve(value)
    }
    const onAbort = (): void => done(false)
    const timer = setTimeout(() => done(true), ms)
    signal?.addEventListener('abort', onAbort, { once: true })
  })
}

/** Khoá mốc ổn định trong một lượt: nodeId (+ #chỉ số vòng lặp). */
export function workflowStepKey(nodeId: string, loopPath: readonly number[]): string {
  return loopPath.length ? `${nodeId}#${loopPath.join('.')}` : nodeId
}

interface RunState { stopRequested: boolean; hookError?: string }

export interface BlockScreenshotCaptureRequest {
  organizationId?: number | null
  accountId?: number
  campaignId?: number
  campaignInputId?: number | null
  campaignInputDataId?: number
  workflowId?: number
  runId?: number
  runStepId?: number
  nodeId: string
  blockId?: number
  blockName?: string
  stepStatus: StepStatus
  captureTiming: ScreenshotCaptureTiming
  captureOn: ScreenshotCaptureOn
  captureReason: 'success' | 'failure'
  error?: string
  output: Record<string, unknown>
  startedAt?: string
  completedAt?: string
}

export interface RunResult {
  runId?: number
  status: RunStatus
  output: Record<string, unknown>
  error?: string
  steps: RunStepV2[]
  /** Engine v2: beforeNode trả 'stop' (dừng ở ranh giới mốc) hoặc hook lỗi. */
  stopped?: boolean
}

interface NodeState {
  status: StepStatus
  output: Record<string, unknown>
  error?: string
  startedAt?: string
  completedAt?: string
  durationMs?: number
  stepDbId?: number
  actionResultSourceKeys?: (string | null)[]
}

const RUNTIME_NODE_CONFIG_KEYS = new Set([
  'screenshotCaptureTiming',
  'screenshotCaptureOn'
])

const SCREENSHOT_CAPTURE_TIMINGS = new Set<ScreenshotCaptureTiming>(['before', 'after', 'both'])
const SCREENSHOT_CAPTURE_ON = new Set<ScreenshotCaptureOn>(['off', 'success', 'failure', 'always'])

async function drainWorkflowCohort(tasks: Promise<void>[]): Promise<void> {
  try {
    await Promise.all(tasks)
  } catch (error) {
    // A sibling may still be sending when another node/callback throws. The
    // scheduler must not receive the failure and release its unit until every
    // already-started node has stopped, including nodes inside loop bodies.
    await Promise.allSettled(tasks)
    throw error
  }
}

/**
 * WorkflowEngineV2 — DAG executor với parallel + AND/OR join.
 *
 * Algorithm: cohort-based topological sort.
 *   ready = nodes có in-degree 0
 *   while ready not empty:
 *     await Promise.all(ready.map(executeNode))
 *     compute nextReady = các successors có tất cả parents đã complete
 *     ready = nextReady
 *
 * System blocks runtime:
 *   - ifElse: eval `config.condition` với scope {input, vars}. Edges có
 *     sourceHandle 'true'|'false'. Nhánh không trúng → mark skipped đệ quy
 *     (BFS) cho tới khi gặp merge node.
 *   - loop: config {loopType: count|while|forEach, count, items, condition}.
 *     Edges 'body' (body subgraph), 'done' (after loop). Body subgraph chạy
 *     N iterations, mỗi iteration với loopIndex+loopItem inject vào input.
 *   - merge: config {mode: 'all'|'any'}. 'all' = AND (default). 'any' = OR.
 *   - parallel: no-op (DAG natural đã split).
 */
export class WorkflowEngineV2 {
  private executor = new BlockExecutor()

  async run(
    workflowOrId: number | WorkflowDef,
    variables: Record<string, unknown>,
    page: PageController | null,
    ctx: RunContext = {}
  ): Promise<RunResult> {
    // Resolve workflow
    const workflow = typeof workflowOrId === 'number'
      ? await workflowV2Repo.getWorkflow(workflowOrId)
      : workflowOrId
    if (!workflow) throw new Error(`Workflow không tồn tại: ${workflowOrId}`)

    // Pre-load tất cả block definitions cần thiết để tránh round-trip DB trong vòng lặp
    const blockMap = ctx.persist === false && ctx.preparedBlocks
      ? new Map(ctx.preparedBlocks) : await this.loadBlocks(workflow.nodes, ctx)

    // Tạo run record
    const persist = ctx.persist ?? true
    let runId: number | undefined
    if (persist) {
      try {
        runId = await runV2Repo.createRun({
          workflowId: workflow.id,
          campaignId: ctx.campaignId,
          campaignInputDataId: ctx.campaignInputDataId,
          accountId: ctx.accountId,
          status: 'running',
          variables: compactRunVariablesForStorage(variables),
          output: {},
          startedAt: new Date().toISOString()
        })
      } catch (err) {
        console.error('[engineV2] createRun failed:', err)
      }
    }

    // Build graph
    const graph = this.buildGraph(workflow.nodes, workflow.edges)
    const nodeStates = new Map<string, NodeState>()
    for (const node of workflow.nodes) {
      nodeStates.set(node.id, { status: 'pending', output: {} })
    }

    // allSteps: track MỌI lần execute của mọi node (loop body có thể chạy lại nhiều lần
    // → cần history đầy đủ cho scheduler logging, không chỉ snapshot cuối)
    const allSteps: RunStepV2[] = []
    const resultSources = new WorkflowActionResultSources()

    const signal = ctx.signal ?? new AbortController().signal
    const runState: RunState = { stopRequested: false }

    // ===== Main DAG loop =====
    let cancelled = false
    let failed = false
    // R3: lỗi ném ra giữa vòng (callback của nơi chạy…) không được để dòng auto_runs kẹt 'running': ghi trạng thái rồi ném lại.
    let loopError: unknown = null

    try {
      while (true) {
        if (signal.aborted || runState.stopRequested) { cancelled = true; break }
        const ready = this.computeReady(workflow, graph, nodeStates)
        if (ready.length === 0) break

        // Run cohort song song
        await drainWorkflowCohort(ready.map(node => this.executeNode({
          node, blockMap, workflow, graph, nodeStates, variables,
          page, signal, runId, ctx, allSteps, resultSources, loopPath: [], runState
        })))

        if (signal.aborted || runState.stopRequested) { cancelled = true; break }
      }
    } catch (err) {
      loopError = err
    }

    // ===== Determine overall status =====
    let overallStatus: RunStatus = 'completed'
    let overallError: string | undefined
    let lastError: string | undefined
    for (const [, state] of nodeStates) {
      if (state.status === 'error') { failed = true; lastError = state.error }
    }
    if (loopError) { overallStatus = 'failed'; overallError = loopError instanceof Error ? loopError.message : String(loopError) }
    else if (cancelled) { overallStatus = 'cancelled'; if (runState.hookError) overallError = runState.hookError }
    else if (failed) { overallStatus = 'failed'; overallError = lastError }

    // Aggregate output (concatenate outputs của leaf nodes — node không có successor)
    const output: Record<string, unknown> = {}
    for (const node of workflow.nodes) {
      const childEdges = graph.children.get(node.id) ?? []
      const state = nodeStates.get(node.id)!
      if (childEdges.length === 0 && state.status === 'success') {
        Object.assign(output, state.output)
      }
    }

    // Build steps result: ưu tiên allSteps (đã accumulate đủ cho loop body),
    // fallback về snapshot từ nodeStates cho nodes nằm ngoài loop (đảm bảo đủ độ phủ).
    const seenNodeIds = new Set(allSteps.map(s => s.nodeId))
    const snapshotSteps: RunStepV2[] = workflow.nodes
      .filter(node => !seenNodeIds.has(node.id))
      .map(node => {
        const s = nodeStates.get(node.id)!
        return {
          runId,
          nodeId: node.id,
          blockId: node.blockId,
          blockName: node.blockName,
          status: s.status,
          input: {},
          output: s.output,
          actionResultSourceKeys: s.actionResultSourceKeys,
          error: s.error,
          durationMs: s.durationMs,
          startedAt: s.startedAt,
          completedAt: s.completedAt
        }
      })
    const steps: RunStepV2[] = [...allSteps, ...snapshotSteps]

    // Update run record
    if (persist && runId) {
      try {
        await runV2Repo.updateRun(runId, {
          status: overallStatus,
          output,
          error: overallError,
          completedAt: new Date().toISOString()
        })
      } catch (err) {
        console.error('[engineV2] updateRun failed:', err)
      }
    }

    if (loopError) throw loopError
    return { runId, status: overallStatus, output, error: overallError, steps, ...(runState.stopRequested ? { stopped: true } : {}) }
  }

  // =========== EXECUTION CORE ===========

  private async executeNode(args: {
    node: WorkflowNode
    blockMap: Map<number, BlockDef>
    workflow: WorkflowDef
    graph: Graph
    nodeStates: Map<string, NodeState>
    variables: Record<string, unknown>
    page: PageController | null
    signal: AbortSignal
    runId?: number
    ctx: RunContext
    allSteps: RunStepV2[]
    resultSources: WorkflowActionResultSources
    /** Chỉ số các vòng lặp bao quanh (engine v2: khoá mốc). */
    loopPath: number[]
    runState: RunState
  }): Promise<void> {
    const { node, blockMap, workflow, graph, nodeStates, variables, page, signal, runId, ctx, allSteps, resultSources, loopPath, runState } = args
    const state = nodeStates.get(node.id)!
    // Engine v2: workflow đã dừng ở ranh giới mốc (node khác trong cùng cụm vừa trả 'stop'): không bắt đầu node mới.
    if (runState.stopRequested) { state.status = 'skipped'; return }
    state.status = 'running'
    state.startedAt = new Date().toISOString()

    // Build input (merge node.config + outputs từ parents)
    const input = resultSources.copyInput(this.buildInput(node, graph, nodeStates))

    // Persist running step
    let stepDbId: number | undefined
    if ((ctx.persist ?? true) && runId) {
      try {
        stepDbId = await runV2Repo.createRunStep(runId, {
          nodeId: node.id,
          blockId: node.blockId,
          blockName: node.blockName,
          status: 'running',
          input,
          output: {},
          startedAt: state.startedAt
        })
        state.stepDbId = stepDbId
      } catch (err) {
        console.error('[engineV2] createRunStep failed:', err)
      }
    }
    const stepKey = workflowStepKey(node.id, loopPath)
    ctx.onStepProgress?.({
      runId, nodeId: node.id, blockId: node.blockId, blockName: node.blockName,
      status: 'running', input, output: {}, startedAt: state.startedAt, stepKey
    })

    // ===== Dispatch theo systemType =====
    const block = blockMap.get(node.blockId)
    let result: BlockResult
    const hookInfo = (): WorkflowNodeHookInfo => ({ nodeId: node.id, blockId: node.blockId, blockName: node.blockName, stepKey, loopPath,
      input, vars: variables, config: (node.config ?? {}) as Record<string, unknown>,
      ...(block ? { blockCode: node.codeOverride ?? block.code } : {}), runId, runStepId: stepDbId })
    let hookStopped = false

    try {
      if (node.systemType === 'ifElse') {
        result = await this.execIfElse(node, input, variables)
      } else if (node.systemType === 'loop') {
        result = await this.execLoop(node, input, variables, workflow, graph, nodeStates, blockMap, page, signal, runId, ctx, allSteps, resultSources,
          loopPath, runState)
      } else if (node.systemType === 'merge' || node.systemType === 'parallel') {
        result = await this.execMergeOrParallel(node, input)
      } else {
        // JS block
        if (!block) {
          // requireBlocks: mọi yêu cầu đọc đã thành công nên block thật sự không có; câu khác câu dưới để luật "đọc hỏng" của DB (V689) không bắt.
          throw new Error(`${ctx.requireBlocks ? 'Block không tồn tại' : 'Block không tìm thấy'}: blockId=${node.blockId} blockName="${node.blockName}"`)
        }
        // Engine v2: ghi dấu "sắp gửi" / dừng ở ranh giới mốc trước khi block bắt đầu. Hook lỗi thì không chạy block.
        let decision: 'run' | 'stop' = 'run'
        if (ctx.beforeNode) {
          try {
            decision = await ctx.beforeNode(hookInfo())
          } catch (err: any) {
            runState.stopRequested = true
            runState.hookError = `Lỗi engine trước block ${node.blockName}: ${err?.message ? String(err.message) : String(err)}`
            throw new Error(runState.hookError)
          }
        }
        if (decision === 'stop') {
          runState.stopRequested = true
          hookStopped = true
          result = { success: true, output: {}, durationMs: 0, logs: [] }
        } else {
          const code = node.codeOverride ?? block.code
          result = await this.executor.execute(
            { code, blockName: block.name, timeoutMs: ctx.blockTimeoutMs },
            {
              input, page, vars: variables, signal,
              runtimeHelpers: ctx.runtimeHelpers,
              runtimeMetadata: {
                accountId: ctx.accountId,
                organizationId: ctx.organizationId,
                campaignId: ctx.campaignId,
                campaignInputId: ctx.campaignInputId,
                campaignInputDataId: ctx.campaignInputDataId,
                workflowId: workflow.id,
                runId,
                runStepId: stepDbId,
                nodeId: node.id,
                blockId: node.blockId,
                blockName: node.blockName,
                stepKey
              },
              onLog: (line) => ctx.onLog?.({ nodeId: node.id, line })
            }
          )
          if (ctx.afterNode) {
            try {
              await ctx.afterNode({ ...hookInfo(), result })
            } catch (err: any) {
              runState.stopRequested = true
              runState.hookError = `Lỗi engine sau block ${node.blockName}: ${err?.message ? String(err.message) : String(err)}`
              console.error('[engineV2] afterNode failed:', err)
            }
          }
        }
      }
    } catch (err: any) {
      result = {
        success: false,
        output: {},
        error: err?.message ? String(err.message) : String(err),
        durationMs: 0,
        logs: []
      }
    }
    if (hookStopped) {
      // Ranh giới mốc: block không chạy; bước ghi 'skipped' để lịch sử lượt workflow đúng sự thật.
      state.status = 'skipped'
      state.completedAt = new Date().toISOString()
      if ((ctx.persist ?? true) && stepDbId) {
        try {
          await runV2Repo.updateRunStep(stepDbId, { status: 'skipped', output: {}, durationMs: 0, completedAt: state.completedAt })
        } catch (err) {
          console.error('[engineV2] updateRunStep failed:', err)
        }
      }
      ctx.onStepProgress?.({ runId, nodeId: node.id, blockId: node.blockId, blockName: node.blockName, status: 'skipped', input, output: {},
        startedAt: state.startedAt, completedAt: state.completedAt, stepKey })
      return
    }

    state.completedAt = new Date().toISOString()
    state.durationMs = result.durationMs
    const captured = resultSources.capture(result.output)
    state.output = captured.output
    state.actionResultSourceKeys = captured.keys
    if (result.success) {
      state.status = 'success'
    } else {
      state.status = 'error'
      state.error = result.error
    }

    // Persist step update
    if ((ctx.persist ?? true) && stepDbId) {
      try {
        await runV2Repo.updateRunStep(stepDbId, {
          status: state.status,
          output: state.output,
          error: state.error,
          durationMs: state.durationMs,
          completedAt: state.completedAt
        })
      } catch (err) {
        console.error('[engineV2] updateRunStep failed:', err)
      }
    }

    const screenshotCapture = this.resolveAfterScreenshotCapture(node, result)
    if (screenshotCapture && ctx.onBlockScreenshot && page) {
      try {
        await ctx.onBlockScreenshot({
          organizationId: ctx.organizationId,
          accountId: ctx.accountId,
          campaignId: ctx.campaignId,
          campaignInputId: ctx.campaignInputId,
          campaignInputDataId: ctx.campaignInputDataId,
          workflowId: workflow.id,
          runId,
          runStepId: stepDbId,
          nodeId: node.id,
          blockId: node.blockId,
          blockName: node.blockName,
          stepStatus: state.status,
          captureTiming: screenshotCapture.captureTiming,
          captureOn: screenshotCapture.captureOn,
          captureReason: screenshotCapture.captureReason,
          error: state.error,
          output: state.output,
          startedAt: state.startedAt,
          completedAt: state.completedAt
        }, page)
      } catch (err) {
        console.warn('[engineV2] block screenshot capture failed:', err)
      }
    }

    ctx.onStepProgress?.({
      runId, nodeId: node.id, blockId: node.blockId, blockName: node.blockName,
      status: state.status, input, output: state.output,
      actionResultSourceKeys: state.actionResultSourceKeys,
      error: state.error, durationMs: state.durationMs,
      startedAt: state.startedAt, completedAt: state.completedAt, stepKey
    })

    // Accumulate step vào allSteps (loop body có thể chạy nhiều lần — mỗi lần 1 row)
    allSteps.push({
      runId,
      nodeId: node.id,
      blockId: node.blockId,
      blockName: node.blockName,
      status: state.status,
      input,
      output: state.output,
      actionResultSourceKeys: state.actionResultSourceKeys,
      error: state.error,
      durationMs: state.durationMs,
      startedAt: state.startedAt,
      completedAt: state.completedAt,
      stepKey
    })

    // ===== Skip propagation cho ifElse =====
    if (node.systemType === 'ifElse' && state.status === 'success') {
      const branch = state.output.branch === 'true' ? 'true' : 'false'
      this.skipBranchOfIfElse(node, branch, workflow, graph, nodeStates)
    }
  }

  // =========== SYSTEM BLOCKS ===========

  private async execIfElse(node: WorkflowNode, input: Record<string, unknown>, vars: Record<string, unknown>): Promise<BlockResult> {
    const startTime = Date.now()
    const condition = String(node.config?.condition ?? 'false')
    try {
      // Eval condition trong sandbox vm (an toàn hơn new Function)
      const sandbox = require('vm').createContext({ input, vars, Math, JSON })
      const result: unknown = require('vm').runInContext(`(${condition})`, sandbox, { timeout: 5000 })
      const branch = !!result ? 'true' : 'false'
      return {
        success: true,
        output: { branch, conditionResult: !!result },
        durationMs: Date.now() - startTime,
        logs: []
      }
    } catch (err: any) {
      return {
        success: false,
        output: { branch: 'false' },
        error: `ifElse condition lỗi: ${err.message}`,
        durationMs: Date.now() - startTime,
        logs: []
      }
    }
  }

  private async execMergeOrParallel(node: WorkflowNode, input: Record<string, unknown>): Promise<BlockResult> {
    void node
    // Merge passthrough: output = merged input từ parents (đã merge sẵn trong buildInput)
    return {
      success: true,
      output: input,
      durationMs: 0,
      logs: []
    }
  }

  /**
   * Loop execution.
   *   loopType=count: chạy `count` lần. loopItem = undefined.
   *   loopType=forEach: chạy mỗi item trong `items`. items có thể là array literal
   *     hoặc tham chiếu input.X (đặt trong config.itemsExpr).
   *   loopType=while: lặp tới khi `condition` (JS expr) === false. Hard cap 1000 vòng.
   *
   * Mỗi iteration chạy body subgraph (BFS từ outgoing edge handle='body').
   * Body subgraph nhận input.loopIndex + input.loopItem qua việc inject vào
   * vars tạm thời cho duration của iteration.
   */
  private async execLoop(
    node: WorkflowNode,
    input: Record<string, unknown>,
    vars: Record<string, unknown>,
    workflow: WorkflowDef,
    graph: Graph,
    nodeStates: Map<string, NodeState>,
    blockMap: Map<number, BlockDef>,
    page: PageController | null,
    signal: AbortSignal,
    runId: number | undefined,
    ctx: RunContext,
    allSteps: RunStepV2[],
    resultSources: WorkflowActionResultSources,
    loopPath: number[] = [],
    runState: RunState = { stopRequested: false }
  ): Promise<BlockResult> {
    const startTime = Date.now()
    const cfg = node.config ?? {}
    const loopType = (cfg.loopType as string) ?? 'count'
    void blockMap
    void runId

    // Determine iterations
    let iterations: { index: number; item?: unknown }[] = []
    try {
      if (loopType === 'count') {
        const count = Number(cfg.count ?? input.count ?? 0)
        for (let i = 0; i < count; i++) iterations.push({ index: i })
      } else if (loopType === 'forEach') {
        let items: unknown[]
        if (Array.isArray(cfg.items)) items = cfg.items as unknown[]
        else if (typeof cfg.itemsExpr === 'string') {
          const sandbox = require('vm').createContext({ input, vars, Math, JSON })
          const v = require('vm').runInContext(`(${cfg.itemsExpr})`, sandbox, { timeout: 5000 })
          items = Array.isArray(v) ? v : []
        } else if (Array.isArray(input.items)) items = input.items as unknown[]
        else items = []
        items.forEach((item, i) => iterations.push({ index: i, item }))
      } else if (loopType === 'while') {
        // Lazy iteration; xử lý trong loop chạy bên dưới
        iterations = []
      }
    } catch (err: any) {
      return {
        success: false, output: {},
        error: `Loop config lỗi: ${err.message}`,
        durationMs: Date.now() - startTime, logs: []
      }
    }

    // Body subgraph
    const bodyEdges = (graph.children.get(node.id) ?? []).filter(e => e.sourceHandle === 'body')
    const bodyStartIds = bodyEdges.map(e => e.target)
    if (bodyStartIds.length === 0) {
      // Loop không có body → no-op
      return { success: true, output: { iterations: 0 }, durationMs: Date.now() - startTime, logs: [] }
    }
    const bodyNodeIds = this.collectBodySubgraph(bodyStartIds, node.id, graph)
    const markPendingBodySkipped = () => {
      for (const id of bodyNodeIds) {
        const s = nodeStates.get(id)
        if (s?.status === 'pending') s.status = 'skipped'
      }
    }

    // Helper: chạy 1 iteration body. 'stopped' = engine v2 dừng ở ranh giới mốc (không phải lỗi của vòng lặp).
    const runIteration = async (iterIdx: number, item: unknown | undefined): Promise<'ok' | 'error' | 'stopped'> => {
      // Reset body node states
      for (const id of bodyNodeIds) {
        nodeStates.set(id, { status: 'pending', output: {} })
      }
      const iterVars = { ...vars, loopIndex: iterIdx, loopItem: item, loopIteration: iterIdx + 1 }
      const iterPath = [...loopPath, iterIdx]
      // Mini DAG loop trên body subgraph
      while (true) {
        if (signal.aborted) return 'error'
        if (runState.stopRequested) return 'stopped'
        const ready = this.computeReadyInSubgraph(workflow, graph, nodeStates, bodyNodeIds, bodyStartIds, node.id)
        if (ready.length === 0) break
        await drainWorkflowCohort(ready.map(n => this.executeNode({
          node: n, blockMap, workflow, graph, nodeStates,
          variables: iterVars, page, signal, runId, ctx, allSteps, resultSources, loopPath: iterPath, runState
        })))
      }
      if (runState.stopRequested) return 'stopped'
      // Iteration coi như completed nếu không có body node nào lỗi
      for (const id of bodyNodeIds) {
        const s = nodeStates.get(id)!
        if (s.status === 'error') return 'error'
      }
      return 'ok'
    }

    if (loopType === 'while') {
      const conditionExpr = String(cfg.condition ?? 'false')
      const cap = Number(cfg.maxIterations ?? 1000)
      let i = 0
      let lastSuccess = true
      while (i < cap) {
        if (signal.aborted || runState.stopRequested) break
        // Eval condition
        try {
          const sandbox = require('vm').createContext({ input, vars, iter: i, Math, JSON })
          const v = require('vm').runInContext(`(${conditionExpr})`, sandbox, { timeout: 5000 })
          if (!v) break
        } catch (err: any) {
          return {
            success: false, output: { iterations: i },
            error: `while condition lỗi: ${err.message}`,
            durationMs: Date.now() - startTime, logs: []
          }
        }
        const outcome = await runIteration(i, undefined)
        lastSuccess = outcome !== 'error'
        if (outcome === 'stopped') {
          markPendingBodySkipped()
          return { success: true, output: { iterations: i, stopped: true }, durationMs: Date.now() - startTime, logs: [] }
        }
        if (!lastSuccess) {
          return {
            success: false, output: { iterations: i + 1 },
            error: 'Body iteration lỗi',
            durationMs: Date.now() - startTime, logs: []
          }
        }
        i++
      }
      if (i === 0) markPendingBodySkipped()
      return { success: true, output: { iterations: i, ...(runState.stopRequested ? { stopped: true } : {}) }, durationMs: Date.now() - startTime, logs: [] }
    } else {
      let completed = 0
      for (const it of iterations) {
        if (signal.aborted || runState.stopRequested) break
        const outcome = await runIteration(it.index, it.item)
        if (outcome === 'stopped') {
          markPendingBodySkipped()
          return { success: true, output: { iterations: completed, stopped: true }, durationMs: Date.now() - startTime, logs: [] }
        }
        if (outcome === 'error') {
          return {
            success: false, output: { iterations: completed },
            error: `Body iteration #${it.index + 1} lỗi`,
            durationMs: Date.now() - startTime, logs: []
          }
        }
        completed++
      }
      if (completed === 0) markPendingBodySkipped()
      return { success: true, output: { iterations: completed, ...(runState.stopRequested ? { stopped: true } : {}) }, durationMs: Date.now() - startTime, logs: [] }
    }
  }

  // =========== HELPERS ===========

  /**
   * Đọc block của workflow. Đọc hỏng (mạng, quá giờ) thì đọc lại theo BLOCK_READ_RETRY_MS; vẫn hỏng thì ném lỗi khi ctx.requireBlocks, còn không
   * thì bỏ block đó như trước và không chờ đọc lại cho các block sau (mất mạng thì block nào cũng hỏng).
   */
  private async loadBlocks(nodes: WorkflowNode[], ctx: RunContext): Promise<Map<number, BlockDef>> {
    const ids = Array.from(new Set(nodes.map(n => n.blockId).filter(Boolean)))
    const map = new Map<number, BlockDef>()
    let retry = true
    for (const id of ids) {
      for (let attempt = 0; ; attempt++) {
        try {
          const b = await blockRepo.getBlock(id, { throwOnError: true })
          if (b) map.set(id, b)
          break
        } catch (err) {
          const detail = `Không đọc được block ${id}: ${err instanceof Error ? err.message : String(err)}`
          if (retry && attempt < BLOCK_READ_RETRY_MS.length && await waitOrAbort(BLOCK_READ_RETRY_MS[attempt], ctx.signal)) continue
          if (ctx.requireBlocks) throw new WorkflowBlocksUnavailableError(detail)
          console.warn('[engineV2]', detail)
          retry = false
          break
        }
      }
    }
    return map
  }

  private buildGraph(nodes: WorkflowNode[], edges: WorkflowEdge[]): Graph {
    const children = new Map<string, WorkflowEdge[]>()
    const parents = new Map<string, WorkflowEdge[]>()
    for (const node of nodes) {
      children.set(node.id, [])
      parents.set(node.id, [])
    }
    for (const edge of edges) {
      const cs = children.get(edge.source) ?? []
      cs.push(edge)
      children.set(edge.source, cs)
      const ps = parents.get(edge.target) ?? []
      ps.push(edge)
      parents.set(edge.target, ps)
    }
    return { nodes: new Map(nodes.map(n => [n.id, n])), children, parents }
  }

  /**
   * Tìm các node có thể chạy ngay:
   *   - status === pending
   *   - tất cả parents đã hoàn thành (success | error | skipped)
   *   - đặc biệt: merge mode='any' → chạy khi ít nhất 1 parent success
   *   - default: chạy khi tất cả parents success. Nếu có parent error/skipped
   *     → node này cũng skipped.
   *
   * Side effect: nodes mà có parent error/skipped sẽ được mark skipped trong
   * `nodeStates` (để loop trên không re-evaluate).
   */
  private computeReady(
    workflow: WorkflowDef,
    graph: Graph,
    nodeStates: Map<string, NodeState>
  ): WorkflowNode[] {
    return this.computeReadyInSubgraph(workflow, graph, nodeStates, null, null, null)
  }

  private computeReadyInSubgraph(
    workflow: WorkflowDef,
    graph: Graph,
    nodeStates: Map<string, NodeState>,
    subset: Set<string> | string[] | null,
    rootNodeIds: string[] | null,
    excludeFromParents: string | null
  ): WorkflowNode[] {
    const subsetSet = subset ? (Array.isArray(subset) ? new Set(subset) : subset) : null
    const topLevelLoopBodyNodes = subsetSet ? null : this.collectAllLoopBodySubgraphs(workflow, graph)
    const ready: WorkflowNode[] = []
    let propagatedSkip = false
    for (const node of workflow.nodes) {
      if (subsetSet && !subsetSet.has(node.id)) continue
      if (topLevelLoopBodyNodes?.has(node.id)) continue
      const state = nodeStates.get(node.id)!
      if (state.status !== 'pending') continue

      const parentEdges = (graph.parents.get(node.id) ?? []).filter(e => {
        // Subset mode: chỉ tính edges từ parents trong subset hoặc từ rootNodeIds
        if (!subsetSet) return true
        if (excludeFromParents && e.source === excludeFromParents) {
          return rootNodeIds ? rootNodeIds.includes(node.id) : true
        }
        return subsetSet.has(e.source)
      })

      // Subset mode + rootNodeIds: nếu node là root của body subgraph → coi như không có parents
      if (subsetSet && rootNodeIds && rootNodeIds.includes(node.id)) {
        ready.push(node)
        continue
      }

      if (parentEdges.length === 0) {
        ready.push(node)
        continue
      }

      const parentStates = parentEdges.map(e => this.getParentStateForEdge(e, graph, nodeStates))
      const allDone = parentStates.every(p => p.status === 'success' || p.status === 'error' || p.status === 'skipped')
      if (!allDone) continue

      // System merge node: kiểm tra mode
      if (node.systemType === 'merge') {
        const mode = ((node.config?.mode as string) ?? 'all')
        if (mode === 'any') {
          const anySuccess = parentStates.some(p => p.status === 'success')
          if (anySuccess) ready.push(node)
          else { state.status = 'skipped'; propagatedSkip = true }
          continue
        }
      }

      // Default behavior
      const allSuccess = parentStates.every(p => p.status === 'success')
      if (allSuccess) {
        ready.push(node)
      } else {
        // 1+ parent error/skipped → node này cũng skip
        state.status = 'skipped'
        propagatedSkip = true
      }
    }
    // Node array order is editor layout/history, not a topological ordering.
    // A skip discovered late in this scan can unblock an earlier merge. Reach
    // a fixed point before reporting that no work remains (including loops).
    if (ready.length === 0 && propagatedSkip) {
      return this.computeReadyInSubgraph(workflow, graph, nodeStates, subset, rootNodeIds, excludeFromParents)
    }
    return ready
  }

  /**
   * Build input cho 1 node:
   *   - Bắt đầu với node.config (user-set qua UI)
   *   - Merge các parent outputs (object spread theo thứ tự edges)
   *   - Edge sourceHandle (true/false từ ifElse, body/done từ loop) không lan
   *     vào input — chỉ control flow.
   */
  private buildInput(node: WorkflowNode, graph: Graph, nodeStates: Map<string, NodeState>): Record<string, unknown> {
    const input: Record<string, unknown> = {}
    for (const [key, value] of Object.entries(node.config ?? {})) {
      if (!RUNTIME_NODE_CONFIG_KEYS.has(key)) input[key] = value
    }
    const parents = graph.parents.get(node.id) ?? []
    for (const edge of parents) {
      const parentState = this.getParentStateForEdge(edge, graph, nodeStates)
      if (parentState?.status === 'success' && parentState.output) {
        Object.assign(input, parentState.output)
      }
    }
    return input
  }

  private getParentStateForEdge(edge: WorkflowEdge, graph: Graph, nodeStates: Map<string, NodeState>): NodeState {
    const state = nodeStates.get(edge.source)!
    if (graph.nodes.get(edge.source)?.systemType === 'ifElse' && state.status === 'success' &&
      (edge.sourceHandle === 'true' || edge.sourceHandle === 'false') && edge.sourceHandle !== state.output.branch) {
      // An unselected direct edge to a merge is skipped even though the
      // condition node itself succeeded. It cannot unlock or supply that merge.
      return { status: 'skipped', output: {} }
    }
    return state
  }

  private resolveAfterScreenshotCapture(
    node: WorkflowNode,
    result: BlockResult
  ): { captureTiming: ScreenshotCaptureTiming; captureOn: ScreenshotCaptureOn; captureReason: 'success' | 'failure' } | null {
    const captureOn = normalizeScreenshotCaptureOn(node.config?.screenshotCaptureOn)
    if (captureOn === 'off') return null

    const captureTiming = normalizeScreenshotCaptureTiming(node.config?.screenshotCaptureTiming)
    if (captureTiming !== 'after' && captureTiming !== 'both') return null

    const captureReason = getBlockResultCaptureReason(result)
    if (captureOn !== 'always' && captureOn !== captureReason) return null

    return { captureTiming, captureOn, captureReason }
  }

  /**
   * Khi ifElse complete với branch X, mark skipped tất cả nodes downstream qua
   * sourceHandle != X. BFS dừng khi gặp merge node (vì merge có thể converge
   * cả 2 nhánh).
   */
  private skipBranchOfIfElse(
    ifNode: WorkflowNode,
    activeBranch: 'true' | 'false',
    workflow: WorkflowDef,
    graph: Graph,
    nodeStates: Map<string, NodeState>
  ): void {
    void workflow
    const skipBranch = activeBranch === 'true' ? 'false' : 'true'
    const startEdges = (graph.children.get(ifNode.id) ?? []).filter(e => e.sourceHandle === skipBranch)
    const queue: string[] = startEdges.map(e => e.target)
    const visited = new Set<string>()
    while (queue.length > 0) {
      const id = queue.shift()!
      if (visited.has(id)) continue
      visited.add(id)
      const node = graph.nodes.get(id)
      if (!node) continue
      // Dừng tại merge — merge tự handle skip qua computeReady
      if (node.systemType === 'merge') continue
      const state = nodeStates.get(id)!
      if (state.status === 'pending') state.status = 'skipped'
      const childEdges = graph.children.get(id) ?? []
      for (const e of childEdges) queue.push(e.target)
    }
  }

  /**
   * BFS từ body start nodes, thu hết nodes có thể reach mà không qua node loop
   * gốc. Dùng để identify body subgraph cho loop iteration.
   */
  private collectBodySubgraph(bodyStartIds: string[], loopNodeId: string, graph: Graph): Set<string> {
    const result = new Set<string>()
    const queue: string[] = [...bodyStartIds]
    while (queue.length > 0) {
      const id = queue.shift()!
      if (id === loopNodeId) continue
      if (result.has(id)) continue
      result.add(id)
      const childEdges = graph.children.get(id) ?? []
      for (const e of childEdges) {
        if (e.target !== loopNodeId) queue.push(e.target)
      }
    }
    return result
  }

  private collectAllLoopBodySubgraphs(workflow: WorkflowDef, graph: Graph): Set<string> {
    const result = new Set<string>()
    for (const node of workflow.nodes) {
      if (node.systemType !== 'loop') continue
      const bodyStartIds = (graph.children.get(node.id) ?? [])
        .filter(e => e.sourceHandle === 'body')
        .map(e => e.target)
      for (const id of this.collectBodySubgraph(bodyStartIds, node.id, graph)) {
        result.add(id)
      }
    }
    return result
  }
}

function normalizeScreenshotCaptureTiming(value: unknown): ScreenshotCaptureTiming {
  return typeof value === 'string' && SCREENSHOT_CAPTURE_TIMINGS.has(value as ScreenshotCaptureTiming)
    ? value as ScreenshotCaptureTiming
    : 'after'
}

function normalizeScreenshotCaptureOn(value: unknown): ScreenshotCaptureOn {
  return typeof value === 'string' && SCREENSHOT_CAPTURE_ON.has(value as ScreenshotCaptureOn)
    ? value as ScreenshotCaptureOn
    : 'off'
}

function getBlockResultCaptureReason(result: BlockResult): 'success' | 'failure' {
  if (!result.success) return 'failure'
  if (result.output?.ok === false || result.output?.success === false) return 'failure'
  return 'success'
}

interface Graph {
  nodes: Map<string, WorkflowNode>
  children: Map<string, WorkflowEdge[]>
  parents: Map<string, WorkflowEdge[]>
}

// Re-export type for consumer
export type { RunV2 }

// Serializable origin markers survive merge, object spread and JSON copies.
// Only markers issued by this run are inherited; equal fresh results remain
// separate operations. A producer must return a fresh result for a new action.
let workflowResultRunSequence = 0
class WorkflowActionResultSources {
  private readonly runKey = `workflow:${++workflowResultRunSequence}`
  private readonly issued = new Set<string>()
  private sequence = 0

  copyInput(input: Record<string, unknown>): Record<string, unknown> {
    // Result rows are JSON contracts. Isolate them from downstream in-place
    // edits so a relay cannot rewrite an earlier progress/finalization snapshot.
    if (Array.isArray(input.actionResults)) {
      return { ...input, actionResults: JSON.parse(JSON.stringify(input.actionResults)) }
    }
    if (input.actionResult && typeof input.actionResult === 'object') {
      return { ...input, actionResult: JSON.parse(JSON.stringify(input.actionResult)) }
    }
    if ('actionCode' in input && 'statusCode' in input && input.data && typeof input.data === 'object') {
      return { ...input, data: JSON.parse(JSON.stringify(input.data)) }
    }
    return input
  }

  capture(output: Record<string, unknown>): { output: Record<string, unknown>; keys?: (string | null)[] } {
    const batch = 'actionResults' in output
    const envelope = 'actionResult' in output
    if (!batch && !envelope && !('actionCode' in output && 'statusCode' in output)) return { output }
    const rows = batch ? output.actionResults : [output.actionResult ?? output]
    // Keep invalid contracts intact for the existing validation/cleanup path.
    if (!Array.isArray(rows)) return { output }
    const keys: (string | null)[] = []
    const captured = rows.map(row => {
      if (!row || typeof row !== 'object' || Array.isArray(row)) { keys.push(null); return row }
      const inherited = row.__akaActionResultSource
      const key = typeof inherited === 'string' && this.issued.has(inherited)
        ? inherited : `${this.runKey}:${++this.sequence}`
      this.issued.add(key)
      keys.push(key)
      return { ...row, __akaActionResultSource: key }
    })
    return { output: batch ? { ...output, actionResults: captured }
      : envelope ? { ...output, actionResult: captured[0] } : captured[0], keys }
  }
}
