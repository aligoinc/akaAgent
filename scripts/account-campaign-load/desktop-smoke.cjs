// node scripts/account-campaign-load/desktop-smoke.cjs
// Chạy bộ đọc, giới hạn thời gian và IPC thật với Electron, đồng hồ và Supabase giả lập.
'use strict'
const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const { resolve } = require('node:path')
const ts = require('typescript')

const source = file => readFileSync(resolve(__dirname, '../..', file), 'utf8')
function load(file, imports = {}, globals = {}) {
  const code = ts.transpileModule(source(file), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 }
  }).outputText
  const mod = { exports: {} }
  new Function('require', 'exports', 'module', ...Object.keys(globals), code)(name => {
    assert.ok(Object.hasOwn(imports, name), 'Thiếu mô phỏng ' + name)
    return imports[name]
  }, mod.exports, mod, ...Object.values(globals))
  return mod.exports
}

const shared = load('src/shared/accountCampaignLoad.ts')
const ipc = load('src/shared/campaignAccountActions.ts')
let user = { staffId: 7, organizationId: 9 }
let session = {}
const auth = {
  getCurrentUser: () => user,
  getCurrentUserCredentials: () => session,
  requireCurrentUser: () => { assert.ok(user); return user }
}
const calls = []
const client = {
  rpc(name, args) {
    return { abortSignal: signal => new Promise((resolve, reject) => calls.push({ name, args, signal, resolve, reject })) }
  }
}
const repo = load('src/main/data/repositories/accountCampaignLoadRepository.ts', {
  '../currentUser': auth, '../supabaseClient': { getSupabaseClient: () => client },
  '../../../shared/accountCampaignLoad': shared
})
const timers = new Set()
const deadline = load('src/main/services/requestDeadline.ts', {}, {
  setTimeout(callback, ms) {
    assert.equal(ms, 20_000)
    timers.add(callback)
    return callback
  },
  clearTimeout(callback) { timers.delete(callback) }
})
const contents = { mainFrame: {} }
const event = { sender: contents, senderFrame: contents.mainFrame }
let handler
const ipcMain = { handle(channel, callback) { assert.equal(channel, 'account:campaign-load'); handler = callback } }
load('src/main/ipc/handlers/accountCampaignLoadHandlers.ts', {
  electron: { ipcMain }, '../../../shared/campaignAccountActions': ipc, '../../../shared/accountCampaignLoad': shared,
  '../../data/currentUser': auth, '../../data/repositories/accountCampaignLoadRepository': repo,
  '../../services/requestDeadline': deadline
}).registerAccountCampaignLoadHandlers({ webContents: contents })

const call = (accountIds, excludeCampaignId) => handler(event, { accountIds, excludeCampaignId })
const data = { version: 1, generatedAt: '2026-12-17T09:00:00Z', accounts: [], runPriorityEnabled: false, priorityCampaigns: [] }
const flush = () => new Promise(resolve => setImmediate(resolve))
async function expectError(promise, code) {
  const result = await promise
  assert.equal(result.ok, false)
  assert.equal(result.code, code)
  assert.ok(result.message)
  assert.doesNotMatch(result.message, /technical|PGRST|42883|42501|invalid_shape|Error/)
}

async function run() {
  assert.match(source('src/main/ipc/handlers.ts'), /registerAccountCampaignLoadHandlers\(mainWindow\)/)
  assert.match(source('src/preload/index.ts'), /getAccountCampaignLoad:[^\n]+\n\s*ipcRenderer.invoke\(ACCOUNT_CAMPAIGN_LOAD_IPC, input\)/)
  await expectError(handler({ ...event, senderFrame: {} }, { accountIds: [1] }), 'invalid_request')
  await expectError(handler({ ...event, sender: {} }, { accountIds: [1] }), 'invalid_request')
  for (const ids of [null, [1.1], ['1'], [0], [false], Array(501).fill(1)]) await expectError(call(ids), 'invalid_request')
  await expectError(call([1], -1), 'invalid_request')
  session = null
  await expectError(call([1]), 'failed')
  session = {}
  assert.equal(calls.length, 0)

  const first = call([2, 1, 2])
  const repeated = Array.from({ length: 30 }, () => call([1, 2], null))
  const second = call([1, 2], 3)
  await expectError(call([4]), 'failed')
  await flush()
  assert.equal(calls.length, 2)
  assert.equal(calls[0].name, 'aka_agent_desktop_account_campaign_load')
  assert.deepEqual(calls[0].args, { p_account_ids: [1, 2], p_exclude_campaign_id: null })
  assert.equal(calls[1].args.p_exclude_campaign_id, 3)
  calls[1].resolve({ data: { ...data, extra: 'technical' } })
  assert.deepEqual(await second, { ok: true, data })
  calls[0].resolve({ data })
  for (const read of [first, ...repeated]) assert.deepEqual(await read, { ok: true, data })
  assert.equal(timers.size, 0)

  for (const code of ['PGRST202', '42883', '42501', 'network', 'shape']) {
    const request = call([1])
    await flush()
    const op = calls.at(-1)
    if (code === 'network') op.reject(new Error('technical'))
    else if (code === 'shape') op.resolve({ data: { ...data, accounts: [{}] } })
    else op.resolve({ error: { code, message: 'technical' } })
    await expectError(request, ['PGRST202', '42883'].includes(code) ? 'not_ready' : 'failed')
  }

  const row = { accountId: 1, running: 0, waiting: 0, paused: 0, betweenPeriods: 0, secondary: 0,
    campaigns: [], campaignsTotal: 0, byAction: [] }
  const campaign = { id: 1, name: 'Mẫu', actionId: 'zalo_message_phone', status: 'chờ xử lý',
    schedule: null, role: 'primary', parallelRun: false, runPriority: 0 }
  for (const accounts of [[{ ...row, accountId: 3 }], [row, row],
    [{ ...row, waiting: 6, campaignsTotal: 6, campaigns: Array(6).fill(campaign) }]]) {
    const invalid = call([1])
    await flush()
    calls.at(-1).resolve({ data: { ...data, accounts } })
    await expectError(invalid, 'failed')
  }

  const old = call([8])
  await flush()
  const stale = calls.at(-1)
  session = {}
  const fresh = call([8])
  await flush()
  assert.notEqual(calls.at(-1), stale)
  await expectError(call([9]), 'failed')
  stale.resolve({ data })
  await expectError(old, 'failed')
  calls.at(-1).resolve({ data })
  assert.deepEqual(await fresh, { ok: true, data })

  const slow = call(Array.from({ length: 500 }, (_, i) => i + 1))
  await flush()
  const timed = calls.at(-1)
  assert.equal(timers.size, 1)
  for (const abort of timers) abort()
  await expectError(slow, 'failed')
  assert.equal(timed.signal.aborted, true)
  timed.reject(new Error('technical'))
  const next = call([])
  await flush()
  calls.at(-1).resolve({ data })
  assert.deepEqual(await next, { ok: true, data })
  assert.equal(timers.size, 0)
  console.log('Desktop OK · IPC, phiên, gộp, tối đa 2 lượt, 20 giây, huỷ, kiểm khuôn, lỗi và khôi phục')
}
run().catch(error => { console.error(error); process.exitCode = 1 })
