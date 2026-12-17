'use strict'
// Kiểm thử ngẫu nhiên thứ tự chạy theo mức ưu tiên của bộ lập lịch Desktop / App Server (hàng đợi một nick).
// Dùng nguyên văn runAccountCampaignQueue + takeParallelRunLanes của campaignScheduler.ts (như scripts/run-priority/scheduler-smoke.cjs).
// Bất biến (phương án mục 3): khi bắt đầu một chiến dịch, không còn chiến dịch đủ điều kiện nào chưa chạy có mức cao hơn;
// cùng mức thì theo thứ tự giờ hẹn / ngày tạo / mã; mỗi chiến dịch chạy tối đa một lần mỗi lượt; mức 0 hết thì y như bản cũ.
// Chạy: node scripts/test-loop/tim-kiem-uu-tien/scheduler-fuzz.cjs --seed 1 [--cases 2000] [--out <tệp ca lỗi>]
const assert = require('node:assert/strict')
const { execFileSync } = require('node:child_process')
const { readFileSync, writeFileSync } = require('node:fs')
const { resolve } = require('node:path')
const ts = require('typescript')

const args = process.argv.slice(2)
const arg = (name, fallback) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : fallback }
const seed = Number(arg('--seed', '1'))
const CASES = Number(arg('--cases', '2000'))
const outFile = arg('--out')

const root = resolve(__dirname, '../../..')
const source = file => readFileSync(resolve(root, file), 'utf8')
const scheduler = 'src/main/services/campaignScheduler.ts'
const before = 'bd373d2a9ad414309daa5a80f1cb3dcb4a7910da'
const transpile = value => ts.transpileModule(value, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } }).outputText
function load(file) { const out = {}; new Function('require', 'exports', transpile(source(file)))(() => ({}), out); return out }
const { campaignRunLane, PARALLEL_RUN_MAIN_LANE } = load('packages/campaign-engine/src/parallelRun.ts')
function methods(text) {
  const method = (start, end) => {
    const i = text.indexOf('  private async ' + start + '(')
    const j = text.indexOf('  private async ' + end + '(', i)
    assert(i >= 0 && j > i)
    return text.slice(i, j)
  }
  const code = transpile('class Harness {\n' + method('runAccountCampaignQueue', 'browseAfterCampaign') +
    method('takeParallelRunLanes', 'dispatchParallelRunLanes') + '\n}')
  return new Function('isWebAccountPlatform', 'isTiktokPlatform', 'campaignRunLane', 'PARALLEL_RUN_MAIN_LANE', code + '\nreturn Harness')(
    () => false, () => false, campaignRunLane, PARALLEL_RUN_MAIN_LANE)
}
const oldQueue = methods(execFileSync('git', ['show', before + ':' + scheduler], { cwd: root, encoding: 'utf8' }))
const newQueue = methods(source(scheduler))

function mulberry32(a) {
  return () => { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296 }
}
const rnd = mulberry32(seed * 7919 + 11)
const int = (a, b) => a + Math.floor(rnd() * (b - a + 1))
const pick = xs => xs[Math.floor(rnd() * xs.length)]
const chance = p => rnd() < p

const NOW_WINDOW = 1000
const dbOrder = (a, b) => a.schedule - b.schedule || a.created - b.created || a.id - b.id
// Làn riêng chỉ tách khi Desktop chạy bộ mới (engine) — App Server và bộ cũ chạy chung hàng.
const eligible = (c, opts = {}) => c.status === 'chờ xử lý' && c.accountId === 7 && c.schedule <= NOW_WINDOW && !c.limited && !c.isDelete
  && !(opts.engine && !opts.server && c.parallelRunEnabled && c.actionId === 'parallel')

async function simulate(rows, opts, Queue) {
  const trace = []
  const violations = []
  const list = () => rows.filter(c => c.status === 'chờ xử lý' && c.accountId === 7 && !c.isDelete).sort(dbOrder)
  const firstOf = id => rows.find(c => c.id === id)
  const run = async (_, c) => {
    if (trace.includes(c.id)) violations.push({ kind: 'twice', id: c.id })
    if (opts.check) {
      // Ở thời điểm bắt đầu: chiến dịch đủ điều kiện chưa chạy có mức cao hơn, hoặc cùng mức mà đứng trước.
      const seen = new Set()
      for (const other of [...rows].sort(dbOrder)) {
        if (seen.has(other.id) || other.id === c.id) continue
        seen.add(other.id)
        const live = firstOf(other.id)
        if (live !== other || !eligible(live, opts) || trace.includes(live.id)) continue
        const mine = firstOf(c.id)
        if ((live.runPriority ?? 0) > (mine.runPriority ?? 0)) violations.push({ kind: 'higher_waiting', ran: c.id, waiting: live.id })
        else if ((live.runPriority ?? 0) === (mine.runPriority ?? 0) && dbOrder(live, mine) < 0 && !opts.skipOrder)
          violations.push({ kind: 'earlier_waiting', ran: c.id, waiting: live.id })
      }
    }
    trace.push(c.id)
    await opts.change?.(c, rows)
    return { reason: c.locked ? 'busy' : 'end_unit' }
  }
  const state = Object.assign(new Queue(), {
    running: true, runtimeTarget: opts.server ? 'server' : 'desktop', parallelLaneCampaigns: new Map(),
    runtimeCampaignByAccount: new Map(), legacyRunAccounts: new Set(), activeCampaignRunUnits: new Map(),
    boundaryStoppedAccountQueues: new Set(), shouldProcessAccountForRuntime: () => true,
    shouldSkipPreclaimLimitedCampaign: (_, c) => !!c.limited, enginePaceHeld: () => false,
    hasActiveLaneRun: () => false, hasFailedAccountRun: () => false, engineWaitNote: () => null,
    isRealtimeCampaignDisabledForRuntime: () => false, isWithinCampaignDispatchSchedule: c => c.schedule <= NOW_WINDOW,
    getReadyRuntimeClock: async () => ({ dbNow: '2026-12-17T04:00:00Z' }),
    finalizeDataGroupCampaignAtHardEnd: async () => false, loadParallelRunActionIds: async () => new Set(['parallel']),
    supabase: { getCampaign: async id => firstOf(id), getPendingCampaigns: async () => list() },
    observeEngineResult() {}, runFacebookRandomQueue: async () => {},
    executeCampaign: run, engineRunner: opts.engine ? { support: () => ({ ok: true }), run } : undefined
  })
  const main = list()
  await state.takeParallelRunLanes({ id: 7, flatformType: 'zalo', status: 'chờ xử lý' }, main)
  await state.runAccountCampaignQueue({ id: 7, flatformType: 'zalo', status: 'chờ xử lý' }, main)
  if (state.runtimeCampaignByAccount.size || state.legacyRunAccounts.size) violations.push({ kind: 'account_not_released' })
  return { trace, violations }
}

const failures = []
const counts = { S3: { run: 0, fail: 0 } }
let nextId = 1
function genRows(zeroOnly) {
  const n = int(1, 25)
  const rows = []
  for (let i = 0; i < n; i++) {
    rows.push({
      id: nextId++,
      runPriority: zeroOnly ? 0 : pick([-1, 0, 0, 1, 1]),
      schedule: chance(0.85) ? int(0, NOW_WINDOW) : int(NOW_WINDOW + 1, 1500),
      created: int(0, 5), status: chance(0.92) ? 'chờ xử lý' : pick(['tạm dừng', 'đang chạy', 'hoàn thành']),
      accountId: chance(0.97) ? 7 : 8, actionId: chance(0.1) ? 'parallel' : 'zalo_message_friend',
      parallelRunEnabled: chance(0.1), limited: chance(0.08), locked: chance(0.08), isDelete: chance(0.03),
    })
  }
  return rows
}
function genChange() {
  if (chance(0.4)) return undefined
  const changes = int(1, 3)
  const plan = Array.from({ length: changes }, () => ({ at: int(0, 6), kind: pick(['add', 'raise', 'lower', 'pause', 'move', 'dup', 'delete']) }))
  return (c, rows) => {
    const step = c.__step = (c.__step ?? 0)
    for (const p of plan) {
      if (p.done || rnd() > 0.5) continue
      p.done = true
      const target = pick(rows)
      if (p.kind === 'add') rows.push({ id: nextId++, runPriority: pick([-1, 0, 1]), schedule: int(0, NOW_WINDOW), created: int(0, 5),
        status: 'chờ xử lý', accountId: 7, actionId: 'zalo_message_friend' })
      else if (p.kind === 'raise') target.runPriority = 1
      else if (p.kind === 'lower') target.runPriority = -1
      else if (p.kind === 'pause') target.status = 'tạm dừng'
      else if (p.kind === 'move') target.accountId = 8
      else if (p.kind === 'delete') target.isDelete = true
      else if (p.kind === 'dup') rows.push(target) // DB đọc trùng một dòng (phân trang chồng): cùng nội dung, không phải bản sao riêng
    }
    return step
  }
}
const clone = rows => rows.map(r => ({ ...r }))

async function main() {
  for (let k = 0; k < CASES; k++) {
    counts.S3.run++
    const zeroOnly = chance(0.25)
    const rows = genRows(zeroOnly)
    const opts = pick([{}, { engine: true }, { engine: true, server: true }])
    const changeSeed = Math.floor(rnd() * 1e9)
    const mkChange = () => { const saved = rnd; return genChange() }
    const change = zeroOnly ? undefined : mkChange()
    const input = { rows: clone(rows), opts, zeroOnly, hasChange: !!change }
    let res
    try { res = await simulate(clone(rows), { ...opts, change, check: true }, newQueue) }
    catch (e) { counts.S3.fail++; failures.push({ kind: 'exception', input, got: String(e.stack || e) }); continue }
    if (res.violations.length) { counts.S3.fail++; failures.push({ kind: res.violations[0].kind, input, got: res.trace, want: res.violations }) ; continue }
    // Mọi chiến dịch đủ điều kiện lúc bắt đầu (không bị đổi giữa lượt) phải được chạy.
    if (!change) {
      const want = [...new Set(rows.filter(c => eligible(c, opts)).map(c => c.id))]
      const missing = want.filter(id => !res.trace.includes(id))
      if (missing.length) { counts.S3.fail++; failures.push({ kind: 'not_run', input, got: res.trace, want: missing }); continue }
    }
    // Mức 0 hết, không đổi giữa lượt: y hệt bản trước tính năng.
    if (zeroOnly) {
      const old = await simulate(clone(rows), opts, oldQueue)
      if (JSON.stringify(old.trace) !== JSON.stringify(res.trace)) { counts.S3.fail++; failures.push({ kind: 'compat', input, got: res.trace, want: old.trace }) }
    }
  }
  console.log(`seed ${seed}: S3 ${counts.S3.fail ? 'LỖI' : 'đạt'} (${counts.S3.run} ca, ${counts.S3.fail} sai)`)
  const byKind = new Map()
  for (const f of failures) byKind.set(f.kind, [...(byKind.get(f.kind) ?? []), f])
  for (const [k, list] of byKind) {
    console.log(`\nS3/${k}: ${list.length} ca. Ví dụ:`)
    for (const f of list.slice(0, 2)) console.log('  ', JSON.stringify({ input: f.input, got: f.got, want: f.want }).slice(0, 1500))
  }
  if (outFile) writeFileSync(outFile, JSON.stringify(failures, null, 1))
  process.exitCode = failures.length ? 1 : 0
}
main().catch(e => { console.error(e); process.exitCode = 2 })
