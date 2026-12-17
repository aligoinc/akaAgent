'use strict'
// Cùng dữ liệu và đồng hồ, chạy trực tiếp hai phiên bản hàm của scheduler.
const assert = require('node:assert/strict')
const { execFileSync } = require('node:child_process')
const { readFileSync } = require('node:fs')
const { resolve } = require('node:path')
const ts = require('typescript')
const root = resolve(__dirname, '../..')
const source = file => readFileSync(resolve(root, file), 'utf8')
const scheduler = 'src/main/services/campaignScheduler.ts'
const before = 'bd373d2a9ad414309daa5a80f1cb3dcb4a7910da'
const transpile = value => ts.transpileModule(value, {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS }
}).outputText
function load(file, imports = {}) {
  const out = {}
  new Function('require', 'exports', transpile(source(file)))(name => imports[name] ?? {}, out)
  return out
}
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
  return new Function('isWebAccountPlatform', 'isTiktokPlatform', 'campaignRunLane', 'PARALLEL_RUN_MAIN_LANE',
    code + '\nreturn Harness')(() => false, () => false, campaignRunLane, PARALLEL_RUN_MAIN_LANE)
}
const oldQueue = methods(execFileSync('git', ['show', before + ':' + scheduler], { cwd: root, encoding: 'utf8' }))
const newQueue = methods(source(scheduler))
const row = (id, runPriority = 0, schedule = id, extra = {}) => ({
  id, runPriority, schedule, created: id, status: 'chờ xử lý', accountId: 7, actionId: 'zalo_message_friend', ...extra
})
const account = { id: 7, flatformType: 'zalo', status: 'chờ xử lý' }
async function simulate(rows, opts = {}, Queue = newQueue) {
  const trace = []
  let random = false
  const list = () => [...rows].sort((a,b) => a.schedule - b.schedule || a.created - b.created || a.id - b.id)
  const run = async (_, c) => {
    assert(!trace.includes(c.id), 'Trùng lượt ' + c.id)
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
    isRealtimeCampaignDisabledForRuntime: () => false, isWithinCampaignDispatchSchedule: c => c.schedule <= 1000,
    getReadyRuntimeClock: async () => ({dbNow: '2026-12-17T04:00:00Z'}),
    finalizeDataGroupCampaignAtHardEnd: async () => false, loadParallelRunActionIds: async () => new Set(['parallel']),
    supabase: {
      getCampaign: async id => rows.find(c => c.id === id),
      getPendingCampaigns: async () => {
        if (opts.networkFailure) throw Error('offline')
        return list()
      }
    },
    observeEngineResult() {}, runFacebookRandomQueue: async () => { random = true },
    executeCampaign: run, engineRunner: opts.engine ? { support: () => ({ok:true}), run } : undefined
  })
  try {
    const main = list()
    await state.takeParallelRunLanes(account, main)
    await state.runAccountCampaignQueue(opts.random ? { ...account, flatformType: 'facebook', facebookRandomRunEnabled: true } : account, main)
    assert.equal(random, !!opts.random)
  } finally {
    assert.equal(state.runtimeCampaignByAccount.size, 0)
    assert.equal(state.legacyRunAccounts.size, 0)
  }
  return trace
}
async function ipc() {
  const { mapCampaignFromDB } = load('src/main/data/mappers.ts')
  for (const v of [1, 0, -1, undefined, '1', 9, null]) {
    assert.equal(mapCampaignFromDB({run_priority:v}).runPriority, v === 1 || v === -1 ? v : 0)
  }
  let handler, done
  const webContents = { mainFrame: {} }
  const event = { sender: webContents, senderFrame: webContents.mainFrame }
  const mod = load('src/main/ipc/handlers/campaignRunPriorityHandlers.ts', {
    electron: {ipcMain: {handle: (name, cb) => { assert.equal(name, 'campaign:set-run-priority'); handler = cb }}},
    '../../../shared/campaignAccountActions': load('src/shared/campaignAccountActions.ts'),
    '../../data/repositories/campaignRunPriorityRepository': {
      setCampaignRunPriority: ({ campaignId }) => {
        if (campaignId === 2) throw { code:'42703' }
        return new Promise(resolve => { done = resolve })
      }
    }
  })
  mod.registerCampaignRunPriorityHandlers({webContents})
  const input = { campaignId:1, runPriority:-1 }
  for (const v of ['1', 2, true, null, undefined]) assert.equal((await handler(event, { ...input, runPriority:v })).code, 'invalid')
  assert.equal((await handler({}, input)).code, 'invalid')
  assert.equal((await handler(event, {...input, campaignId:2})).code, 'not_ready')
  const first = handler(event, input)
  assert.equal((await handler(event, input)).code, 'failed')
  done({ok:true})
  assert.deepEqual(await first, {ok:true})
}
async function diagnostics() {
  let busy = { id:2, status:'đang chạy', name:'Mẫu', run_priority:1, is_delete:false }
  let result
  const request = new Proxy({}, { get: (_, key) => key === 'abortSignal' ? () => result ?? {data:[busy]} : () => request })
  const reads = load('src/main/data/repositories/campaignPendingReasonRepository.ts', {
    '../currentUser': {requireCurrentUser: () => ({staffId:1, organizationId:1})},
    '../supabaseClient': {getSupabaseClient: () => request}
  })
  const read = c => reads.readBusyCampaign(c, new AbortController().signal, [], true)
  assert.deepEqual(await read(row(1)), { higherPriority:'Mẫu' })
  assert.equal(await read(row(1,1)), 'Mẫu')
  assert.equal(await read(row(1,0,1,{parallelRunEnabled:true})), 'Mẫu')
  busy.parallel_run_enabled = true
  assert.equal(await read(row(1)), 'Mẫu')
  busy = {...busy, parallel_run_enabled:false, run_priority:0}
  assert.deepEqual(await read(row(1,-1)), { higherPriority:'Mẫu' })
  result = {data:[]}
  assert.equal(await read(row(1)), null)
}
async function writes() {
  const { getCampaignEditVersion: version } = load('src/main/data/campaignEditVersion.ts', { 'node:crypto': require('node:crypto') })
  assert.equal(version({}), version({run_priority:0}))
  assert.notEqual(version({run_priority:1}), version({run_priority:-1}))
  assert.notEqual(version({run_priority:1}), version({}))
  const session = {}
  let current = session
  let enabled = false, expired = false, action = 'zalo_message_friend'
  const writes = []
  const client = {from(table) {
    assert.equal(table, 'auto_campaigns')
    const filters = {}
    let payload
    return {
      update(value) { payload = value; return this },
      select() { return this },
      eq(key, value) { filters[key] = value; return this },
      abortSignal() { return this },
      async maybeSingle() {
        if (payload) {
          assert.deepEqual(filters, { id:42, staff_id:7, organization_id:9, action_id:action, is_delete:false })
          writes.push(payload)
          return { data:{id:42} }
        }
        return { data:filters.id === 42 ? {action_id:action, run_priority:0} : null }
      }
    }
  }}
  const repo = load('src/main/data/repositories/campaignRunPriorityRepository.ts', {
    '../supabaseClient': {getSupabaseClient: () => client},
    '../currentUser': {
      getCurrentUserCredentials: () => current, requireCurrentUserCredentials: () => session,
      requireCurrentUser: () => ({staffId:7, organizationId:9})
    },
    './accountCampaignLoadRepository': { readAccountCampaignLoad: async () => ({runPriorityEnabled:enabled}) },
    './entitlementRepository': { ensureCurrentUserCanUseCampaignAction: async () => { if (expired) current = null } }
  })
  const set = (campaignId = 42) => repo.setCampaignRunPriority({campaignId, runPriority:1})
  assert.equal((await set()).code, 'disabled')
  enabled = true
  assert.equal((await set(43)).code, 'not_found')
  for (action of ['sms_send','voice_call']) assert.equal((await set()).code, 'invalid')
  action = 'zalo_message_friend'
  expired = true
  assert.equal((await set()).code, 'not_found')
  assert.equal(writes.length, 0)
  current = session
  expired = false
  assert.deepEqual(await set(), {ok:true})
  assert.equal(writes.length, 1)
  assert.equal(writes[0].run_priority, 1)
  assert.deepEqual(Object.keys(writes[0]).sort(), ['run_priority', 'updated_at'])
  console.log('PASS đổi nhanh Desktop: cờ, SMS/voice, hết phiên, phạm vi ghi, trường được ghi, xung đột bản sửa cũ')
}
async function pendingReads() {
  const src = source('src/main/data/repositories/campaignRepository.ts')
  const block = src.slice(src.indexOf('export async function getPendingCampaigns('),
    src.indexOf('export async function getPendingCampaignsForRandomAi('))
  const {mapCampaignFromDB} = load('src/main/data/mappers.ts')
  const read = {}
  let data, columns = []
  const query = new Proxy({}, { get: (_, key) => {
    if (key === 'then') return resolve => resolve({data})
    if (key === 'order') return col => { columns.push(col); return query }
    return () => query
  }})
  const db = {client: () => query, requireCurrentUser: () => ({staffId:7}), mapCampaignFromDB,
    parseDatabaseNow: value => new Date(value), formatVietnamTimeForQuery: () => '11:00:00',
    MOBILE_MANAGED_SMS_ACTION_IDS:['sms_send','voice_call'], CAMPAIGN_SELECT:'*' }
  new Function('exports', ...Object.keys(db), transpile(block))(read, ...Object.values(db))
  const now = '2026-12-17T04:00:00Z'
  const ids = list => list.map(c => c.id)
  data = [{id:4, account_id:7}, {id:2, account_id:7}, {id:6, account_id:7}]
  assert.deepEqual(ids(await read.getPendingCampaigns(7, now)), [4,2,6])
  assert.deepEqual(columns, ['schedule','created_at','id'])
  data[0].run_priority = -1
  data[2].run_priority = 1
  assert.deepEqual(ids(await read.getPendingCampaigns(7, now)), [6,2,4])
  assert.deepEqual(ids(await read.getPendingCampaigns(7, now, false)), [4,2,6])
  data.push({id:8, account_id:8, run_priority:-1},{id:9, account_id:8, run_priority:1})
  const byAccount = await read.getPendingCampaignsForAccounts([7,8], now)
  assert.deepEqual(ids(byAccount.get(7)), [6,2,4])
  assert.deepEqual(ids(byAccount.get(8)), [9,8])
  data = Array(500).fill(data[0])
  assert.equal(await read.getPendingCampaignsForAccounts([7], now), null)
  console.log('PASS repository: thiếu cột, thứ tự cũ, từng nick, Facebook ngẫu nhiên thủ công, ngưỡng 500')
}
async function main() {
  const sample = Array.from({length:100}, (_, i) => row(100-i, 0, i % 7, {created: i % 4}))
  for (const opts of [{}, {engine:true}, {engine:true,server:true}]) {
    const old = await simulate(sample, opts, oldQueue)
    assert.equal(old.length, 100)
    assert.deepEqual(await simulate(sample, opts), old)
    assert.deepEqual(await simulate([row(1,-1,2), row(2,0,1), row(3,1,6), row(4,1,5)], opts), [4,3,2,1])
    assert.deepEqual(await simulate([row(1,1,1001), row(2,1,3,{limited:true}), row(3)], opts), [3])
    assert.deepEqual(await simulate([row(1),row(2)], {...opts, change(c, rows) {
      if (c.id === 1) rows.push(row(3,1),row(3,1))
    }}), [1,3,2])
    assert.deepEqual(await simulate([row(1),row(2),row(3,-1)], {...opts, change(c, rows) {
      if (c.id === 1) { c.runPriority = 1; rows[2].runPriority = 1 }
    }}), [1,3,2])
    await assert.rejects(simulate([row(1)], {...opts, networkFailure:true}), /offline/)
  }
  console.log('PASS Desktop legacy, engine, App Server: 100 mức 0 so với ' + before + ', ba mức, lịch, giới hạn, thêm/đổi giữa lượt, mất mạng, không trùng, nhả tài khoản')
  assert.deepEqual(await simulate([row(1),row(2,1,2,{locked:true})], {engine:true}), [2,1])
  assert.deepEqual(await simulate([row(1),row(2)], {engine:true, change(c, rows) {
    if (c.id === 1) rows.push(row(3,1,3,{parallelRunEnabled:true, actionId:'parallel'}))
  }}), [1,2])
  assert.deepEqual(await simulate([row(1,1)], {random:true}), [])
  await pendingReads()
  await writes()
  await ipc()
  await diagnostics()
  console.log('PASS khoá, làn riêng, Facebook ngẫu nhiên, mapper, IPC sai mức/phiên/trùng/thiếu cột, lý do chờ')
}
main().catch(error => { console.error(error); process.exitCode = 1 })
