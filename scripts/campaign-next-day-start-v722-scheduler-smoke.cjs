#!/usr/bin/env node
// V722 với bộ chạy thật: bộ lập lịch App Server (src/main/services/campaignScheduler.ts, cùng mã với Desktop, runtimeTarget 'server') + bộ
// chạy engine v2 thật + cổng Zalo giả, trên PostgreSQL cục bộ có hai hàm nhận lượt production (04/12/2026) và migration V722 thật
// (scripts/fixtures/campaign-next-day-start/db.cjs). Không giờ giả: giờ X của chiến dịch thử đặt sau / trước giờ hiện tại.
// Kiểm chiến dịch Hằng ngày bỏ tích "hôm sau tiếp tục" mở lại giữa đêm (lịch còn của hôm qua):
//   1. chưa tới X: bộ chạy kết thúc lượt lặng lẽ (không gửi, không dòng tiến trình, không giữ lease, tài khoản / chiến dịch về chờ xử lý),
//      lịch dời sang X hôm nay, lượt quét sau không lấy chiến dịch;
//   2. đã quá X: chạy như trước;
//   3. có tích: như trước V722 (chờ cập nhật lịch ngày mới, không gửi, lịch giữ nguyên);
//   4. hàm nhận lượt bộ cũ gọi bằng vai trò service_role (như App Server; hàm chạy bằng quyền người gọi): chưa tới X thì 'claim_rejected' và
//      lịch dời; gọi lại vẫn từ chối; đã quá X thì nhận lượt.
// Chạy: CHAT_REPO=<thư mục có node_modules/pg> LC_ALL=C node scripts/campaign-next-day-start-v722-scheduler-smoke.cjs (tự chạy lại dưới Electron);
// V722_SMOKE_WITHOUT=1 để đối chứng trên DB trước V722 (hai ca "chưa tới X" phải hỏng).
'use strict'
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { spawnSync } = require('node:child_process')

const ROOT = path.resolve(__dirname, '..')
if (!process.versions.electron) {
  const electron = require(path.join(ROOT, 'node_modules/electron'))
  const r = spawnSync(electron, [__filename], { stdio: 'inherit', env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' } })
  process.exit(r.status ?? 1)
}

const { build } = require('esbuild')
const { openDb } = require('./fixtures/campaign-next-day-start/db.cjs')
const { fakeClient } = require('./engine-v2-facebook/desktop-harness.cjs')
const V667 = require('./build-v667-sql.cjs')

let passed = 0
let failed = 0
let skipped = 0
let currentDb = null
async function check(name, fn) {
  try { await fn(); passed++; console.log(`PASS ${name}`) } catch (e) {
    failed++; console.log(`FAIL ${name}: ${e.stack || e.message}`)
    await currentDb?.query('ROLLBACK').catch(() => {})
  }
}
const skip = (name, why) => { skipped++; console.log(`SKIP ${name}: ${why}`) }

// ------------------------------------------------------------------ dựng bộ lập lịch thật bằng esbuild (như engine-v2-server-runtime-scheduler-smoke.cjs)
const SRC = rel => path.join(ROOT, rel)
const NOEXT = p => p.replace(/\.(ts|tsx|js)$/, '')
const WRAP_TARGETS = {
  aiwrap: SRC('src/main/services/aiRuntimeService.ts'),
  campaignwrap: SRC('src/main/data/repositories/campaignRepository.ts'),
  errorwrap: SRC('src/main/data/repositories/errorPolicyRepository.ts'),
  engagementwrap: SRC('src/main/services/zaloCampaignEngagement.ts')
}
const STUB_TARGETS = {
  supabaseClient: SRC('src/main/data/supabaseClient.ts'),
  workflowV2Repository: SRC('src/main/data/repositories/workflowV2Repository.ts'),
  blockRepository: SRC('src/main/data/repositories/blockRepository.ts'),
  runV2Repository: SRC('src/main/data/repositories/runV2Repository.ts'),
  elementV2Repository: SRC('src/main/data/repositories/elementV2Repository.ts'),
  facebookPageIdentityRepository: SRC('src/main/data/repositories/facebookPageIdentityRepository.ts')
}
const STUBS = {
  electron: `
const handler = { get(target, key) { if (key === '__esModule') return false; return target[key] ?? (target[key] = new Proxy(function Stub() {}, handler)) },
  apply() { return new Proxy(function Stub() {}, handler) }, construct() { return new Proxy(function Stub() {}, handler) } }
const stub = () => new Proxy(function Stub() {}, handler)
const names = ['BrowserWindow', 'webContents', 'ipcMain', 'powerMonitor', 'session', 'net', 'dialog', 'shell', 'Notification', 'screen',
  'nativeImage', 'clipboard', 'Menu', 'Tray', 'systemPreferences', 'protocol', 'crashReporter', 'nativeTheme', 'safeStorage', 'contentTracing',
  'desktopCapturer', 'globalShortcut', 'inAppPurchase', 'MessageChannelMain', 'powerSaveBlocker', 'utilityProcess', 'WebContentsView', 'BaseWindow']
const electron = { app: { getPath: () => globalThis.__ndTest.userData, getVersion: () => '0.0.0-v722-smoke', isPackaged: false, getName: () => 'aka-v722-smoke',
  on() {}, once() {}, whenReady: () => Promise.resolve(), getAppPath: () => globalThis.__ndTest.userData } }
for (const name of names) electron[name] = stub()
module.exports = electron`,
  supabaseClient: `module.exports = { getSupabaseClient: () => globalThis.__ndTest.client, desktopFetch: fetch,
    desktopSession: { clear() {}, matches: () => true }, isTrustedServerSupabaseConfigured: () => true }`,
  workflowV2Repository: `module.exports = { getWorkflow: async () => null, getWorkflowByName: async () => null }`,
  blockRepository: `module.exports = { getBlock: async () => null }`,
  runV2Repository: `module.exports = { createRun: async () => 1, updateRun: async () => {}, createRunStep: async () => 1, updateRunStep: async () => {} }`,
  elementV2Repository: `module.exports = { resolveXpathByName: async name => '//smoke-' + name }`,
  facebookPageIdentityRepository: `module.exports = { validateCampaignPageIdentity: async () => undefined }`,
  aiwrap: `export * from ${JSON.stringify(WRAP_TARGETS.aiwrap)}
export async function callAiUsing() { return { ok: false, error: 'AI không bật khi kiểm' } }`,
  campaignwrap: `export * from ${JSON.stringify(WRAP_TARGETS.campaignwrap)}
export async function checkZaloMessageOptOut() { return { isOptedOut: false, matchedBy: null } }
export async function prepareZaloMessageOptOut() { return { id: '0b5d2f8e-1c2a-4d3b-8e4f-5a6b7c8d9e0f', isOptedOut: false } }
export async function updateCampaignInputData(id, updates) { return globalThis.__ndTest.updateInput(id, updates) }`,
  errorwrap: `export * from ${JSON.stringify(WRAP_TARGETS.errorwrap)}
export async function getZaloErrorPolicyByCode() { return null }`,
  engagementwrap: `export * from ${JSON.stringify(WRAP_TARGETS.engagementwrap)}
export function campaignEngagementEnabled() { return false }
export function beginCampaignEngagementSend() { return { revision: '', sentAt: '' } }
export function abandonCampaignEngagementSend() {}
export function stageCampaignEngagementSource() {}
export function recordCampaignEngagementDetail() {}`,
  entry: `export * from ${JSON.stringify(SRC('src/main/services/campaignScheduler.ts'))}
export { mapAccountFromDB, mapCampaignFromDB } from ${JSON.stringify(SRC('src/main/data/mappers.ts'))}
export { serverEngineGate } from ${JSON.stringify(SRC('src/main/engineAdapters/serverEngineGate.ts'))}
export { runWithCurrentUser } from ${JSON.stringify(SRC('src/main/data/currentUser.ts'))}`
}

async function loadScheduler() {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'aka-v722-scheduler-'))
  const outfile = path.join(out, 'scheduler.cjs')
  const byAbs = new Map([...Object.entries(WRAP_TARGETS), ...Object.entries(STUB_TARGETS)].map(([name, file]) => [NOEXT(file), name]))
  await build({
    entryPoints: ['entry'], outfile, bundle: true, platform: 'node', format: 'cjs', logLevel: 'error', packages: 'external',
    banner: { js: `require = require('node:module').createRequire(${JSON.stringify(path.join(ROOT, 'package.json'))});` },
    plugins: [{ name: 'v722-scheduler-smoke', setup(plugin) {
      plugin.onResolve({ filter: /^entry$/ }, () => ({ path: 'entry', namespace: 'stub' }))
      plugin.onResolve({ filter: /^electron$/ }, () => ({ path: 'electron', namespace: 'stub' }))
      plugin.onResolve({ filter: /^\.\.?\// }, args => {
        if (args.namespace === 'stub') return undefined
        const name = byAbs.get(NOEXT(path.resolve(args.resolveDir, args.path)))
        return name ? { path: name, namespace: 'stub' } : undefined
      })
      plugin.onLoad({ filter: /.*/, namespace: 'stub' }, args => ({
        contents: STUBS[args.path], loader: args.path in WRAP_TARGETS || args.path === 'entry' ? 'ts' : 'js', resolveDir: ROOT }))
    } }]
  })
  return require(outfile)
}

function makePool(clients) {
  const idle = [...clients], waiters = []
  const acquire = () => idle.length ? Promise.resolve(idle.pop()) : new Promise(resolve => waiters.push(resolve))
  const release = c => { const w = waiters.shift(); if (w) w(c); else idle.push(c) }
  return { async query(sql, params) { const c = await acquire(); try { return await c.query(sql, params) } finally { release(c) } } }
}

// ------------------------------------------------------------------ giờ VN
const MIN = 60_000
const vnNow = () => {
  const s = new Date(Date.now() + 7 * 3_600_000).toISOString()
  return { date: s.slice(0, 10), minute: Number(s.slice(11, 13)) * 60 + Number(s.slice(14, 16)) }
}
const hhmm = minute => `${String(Math.floor(minute / 60)).padStart(2, '0')}:${String(minute % 60).padStart(2, '0')}`
const vnIso = (date, minute) => new Date(Date.parse(`${date}T${hhmm(minute)}:00+07:00`)).toISOString()
const yesterday = date => new Date(Date.parse(`${date}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10)

const ORG = 7221
const STAFF = 72211

async function main() {
  const mod = await loadScheduler()
  // V722_SMOKE_WITHOUT=1: DB như production trước V722 (đối chứng: hai ca "chưa tới X" phải hỏng).
  const withV722 = process.env.V722_SMOKE_WITHOUT !== '1'
  const T = await openDb({ withV722, fakeClock: false, label: 'aka-v722-scheduler-' })
  const { db, one, q } = T
  currentDb = db
  console.log(withV722 ? `DB: hai hàm nhận lượt production + V722 (luật giờ X SQL = TS ở ${T.parity.cases} đầu vào)` : 'DB: như production trước V722 (đối chứng)')
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'aka-v722-scheduler-userdata-'))
  const unknownCalls = []
  const extraClients = []
  try {
    for (let i = 0; i < 4; i++) {
      const c = await T.connect()
      await c.query(`SET request.jwt.claims='{"role":"service_role"}'`)
      extraClients.push(c)
    }
    const client = fakeClient(makePool(extraClients), unknownCalls)
    globalThis.__ndTest = {
      userData, client,
      updateInput: async (id, updates) => { await db.query(`UPDATE public.auto_campaign_input_data SET name = coalesce($2, name), uid = coalesce($3, uid) WHERE id = $1`,
        [id, updates.name ?? null, updates.uid ?? null]) }
    }
    await db.query(`DELETE FROM public.auto_system_settings WHERE key = $1`, [V667.SETTING_KEY])
    await db.query(`INSERT INTO public.auto_system_settings (key, value, is_active) VALUES ($1, $2, true)`, [V667.SETTING_KEY, JSON.stringify({ mode: 'orgs', organizationIds: [ORG] })])
    const gate = mod.serverEngineGate()
    await gate.refresh()

    const progress = []
    const facade = new Proxy({
      getRuntimeClock: async () => {
        const now = new Date()
        const vn = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' }).format(now)
        return { dbNow: now.toISOString(), vietnamDateKey: vn, nextVietnamMidnight: new Date(Date.parse(`${vn}T00:00:00+07:00`) + 24 * 60 * MIN).toISOString() }
      },
      getCampaign: async id => { const r = await one('SELECT * FROM public.auto_campaigns WHERE id = $1', [id]); return r ? mod.mapCampaignFromDB(r) : null },
      getPendingCampaigns: async accountId => (await q(`SELECT * FROM public.auto_campaigns WHERE account_id = $1 AND status = 'chờ xử lý'
        AND is_delete = false AND schedule <= now() ORDER BY schedule, id`, [accountId])).map(mod.mapCampaignFromDB),
      getAccount: async id => { const r = await one('SELECT * FROM public.auto_accounts WHERE id = $1', [id]); return r ? mod.mapAccountFromDB(r) : null },
      appendCampaignLog: async (id, message) => {
        progress.push({ campaignId: Number(id), message })
        const r = await one('SELECT id, name, account_id FROM public.auto_campaigns WHERE id = $1', [id])
        return { id: Number(r.id), name: r.name, accountId: Number(r.account_id), accountName: 'Zalo Server' }
      },
      updatePendingUnclaimedCampaignNote: async (id, _updatedAt, note) => {
        const r = await one(`UPDATE public.auto_campaigns SET note = $2 WHERE id = $1 AND status = 'chờ xử lý' RETURNING *`, [id, note])
        return r ? mod.mapCampaignFromDB(r) : null
      }
    }, { get(target, key) {
      if (key in target) return target[key]
      if (key === 'then') return undefined
      return async () => null
    } })
    const makeScheduler = runtime => {
      const realtime = []
      const mainWindow = { webContents: { send() {} }, isDestroyed: () => false }
      const webviewRegistry = { isRegistered: () => true, listRegistered: () => [], getWebContentsId: () => null }
      const scheduler = new mod.CampaignScheduler(facade, webviewRegistry, mainWindow, undefined, runtime, undefined,
        { runtimeTarget: 'server', logSink: entry => { realtime.push(entry) } })
      scheduler.running = true
      const legacy = []
      scheduler.executeCampaign = async (_account, campaign) => { legacy.push(Number(campaign.id)); return 'done' }
      return { scheduler, legacy, realtime }
    }
    const user = { staffId: STAFF, organizationId: ORG, name: 'NV', username: 'nv', isAdminAkabiz: false, campaignEngineV2: false, isZaloServer: true,
      isZaloShowWeb: false, zaloAccountCapabilities: { qr: true, web: false, server: true },
      entitlements: { zalo: true, facebookCore: false, facebookFanpage: false, email: false, sms: false } }
    const runQueue = (scheduler, account, campaigns) => mod.runWithCurrentUser(user, () => scheduler.runAccountCampaignQueue(account, campaigns))
    const fakeRuntime = () => {
      const sent = []
      return {
        sent,
        findUserByPhoneOnce: async (_accountId, phone) => {
          sent.push(`find:${phone}`)
          return { uid: `uid-${phone}`, displayName: `Khách ${phone.slice(-2)}`, originalName: `Khách ${phone.slice(-2)}`, globalId: `g-${phone}`, gender: 0, raw: {} }
        },
        sendMessageToUser: async (_accountId, uid) => { sent.push(`text:${uid}`); return { message: { msgId: `m-${uid}-${sent.length}` }, attachment: [] } }
      }
    }

    await db.query(`INSERT INTO public.org_organization (id, name, use_new_zalo_runtime) VALUES ($1, 'VPS V722', false) ON CONFLICT (id) DO UPDATE SET use_new_zalo_runtime = false`, [ORG])
    await db.query(`INSERT INTO public.org_staff (id, organization_id, username, password, is_active) VALUES ($1, $2, 'nv', 'pw', true) ON CONFLICT (id) DO NOTHING`, [STAFF, ORG])
    await db.query(`UPDATE public.org_staff SET is_active = true, deleted_at = NULL, expiration_date = NULL WHERE id = $1`, [STAFF])
    await db.query(`INSERT INTO public.org_organization_product (organization_id, product_id, is_deleted, expiration_date) VALUES ($1, 16, false, now() + interval '30 days')`, [ORG])
    let nextId = 9_722_000
    const makeAccount = async () => {
      const id = ++nextId
      await db.query(`INSERT INTO public.auto_accounts(id, name, flatform_type, login_status, status, is_active, is_delete, staff_id, organization_id, is_zalo_server, is_zalo_show_web)
        OVERRIDING SYSTEM VALUE VALUES ($1, 'Zalo Server', 'zalo', 'đã đăng nhập', 'chờ xử lý', true, false, $2, $3, true, false)`, [id, STAFF, ORG])
      return mod.mapAccountFromDB(await one('SELECT * FROM public.auto_accounts WHERE id = $1', [id]))
    }
    // Chiến dịch Hằng ngày mở lại giữa đêm: "chờ xử lý", lịch 16:00 hôm qua (bước cập nhật lịch đầu ngày đã chạy khi nó còn tạm dừng).
    const makeCampaign = async (account, phones, { continueNextDay = false, nextDayStartTime = null, name = 'Mở lại giữa đêm' } = {}) => {
      const id = ++nextId
      const schedule = vnIso(yesterday(vnNow().date), 16 * 60)
      const extra = { enableMessage: true, actionLimits: { sleepBetweenActions: 0 }, ...(nextDayStartTime ? { nextDayStartTime } : {}) }
      await db.query(`INSERT INTO public.auto_campaigns(id, name, action_id, account_id, status, schedule, original_schedule, schedule_type, continue_next_day,
          is_delete, staff_id, organization_id, content, extra_settings, provisioning_state, data_target_source_mode)
        OVERRIDING SYSTEM VALUE VALUES ($1, $2, 'zalo_message_phone', $3, 'chờ xử lý', $4, $4, 'daily', $5, false, $6, $7, 'Chào #{FULL_NAME}', $8::jsonb, 'ready', 'direct')`,
        [id, name, account.id, schedule, continueNextDay, STAFF, ORG, JSON.stringify(extra)])
      const ids = {}
      for (const phone of phones) {
        const rid = ++nextId
        await db.query(`INSERT INTO public.auto_campaign_input_data(id, campaign_id, name, phone, status, is_delete) OVERRIDING SYSTEM VALUE
          VALUES ($1, $2, $3, $4, 'chờ xử lý', false)`, [rid, id, `Data ${phone.slice(-2)}`, phone])
        ids[phone] = rid
      }
      return { campaign: mod.mapCampaignFromDB(await one('SELECT * FROM public.auto_campaigns WHERE id = $1', [id])), ids, schedule }
    }
    const row = id => one(`SELECT c.status, c.schedule, c.note, a.status AS account_status FROM public.auto_campaigns c JOIN public.auto_accounts a ON a.id = c.account_id
      WHERE c.id = $1`, [id])
    const inputStatus = async id => (await one(`SELECT status FROM public.auto_campaign_input_data WHERE id = $1`, [id])).status
    const liveLeases = accountId => one(`SELECT count(*)::int n FROM public.auto_engine_leases WHERE account_id = $1 AND expires_at > now()`, [accountId]).then(r => r.n)
    const openRuns = campaignId => one(`SELECT count(*)::int n FROM public.auto_engine_target_runs WHERE campaign_id = $1 AND completed_at IS NULL`, [campaignId]).then(r => r.n)

    const now = vnNow()
    const later = now.minute + 60 <= 23 * 60 + 50 ? now.minute + 60 : null
    const earlier = now.minute >= 70 ? now.minute - 60 : null

    if (later === null) skip('engine, chưa tới X', 'giờ hiện tại quá muộn để đặt X sau 60 phút')
    else await check(`engine, chưa tới X (${hhmm(later)}): không gửi, không dòng tiến trình, nhả lease, lịch dời sang X, lượt quét sau không lấy`, async () => {
      const runtime = fakeRuntime()
      const { scheduler, legacy, realtime } = makeScheduler(runtime)
      const acc = await makeAccount()
      const { campaign, ids } = await makeCampaign(acc, ['0944722001', '0944722002'], { nextDayStartTime: hhmm(later) })
      progress.length = 0
      await runQueue(scheduler, acc, [campaign])
      assert.deepEqual(runtime.sent, [], 'không gọi Zalo')
      assert.deepEqual(legacy, [], 'không đi bộ cũ')
      const r = await row(campaign.id)
      assert.equal(new Date(r.schedule).toISOString(), vnIso(now.date, later), 'lịch dời sang X hôm nay')
      assert.equal(r.status, 'chờ xử lý')
      assert.equal(r.note, null)
      assert.equal(r.account_status, 'chờ xử lý')
      for (const id of Object.values(ids)) assert.equal(await inputStatus(id), 'chờ xử lý')
      assert.equal(await liveLeases(acc.id), 0, 'lease đã nhả')
      assert.equal(await openRuns(campaign.id), 0, 'không lượt data nào mở')
      assert.deepEqual(progress.filter(p => p.campaignId === Number(campaign.id)).map(p => p.message), [], 'không dòng tiến trình')
      assert.deepEqual(realtime.filter(e => Number(e.campaignId) === Number(campaign.id)).map(e => e.message), [], 'không dòng realtime')
      assert.deepEqual((await facade.getPendingCampaigns(acc.id)).map(c => c.id), [], 'lượt quét sau không lấy chiến dịch')
    })

    if (earlier === null) skip('engine, đã quá X', 'giờ hiện tại quá sớm để đặt X trước 60 phút')
    else await check(`engine, đã quá X (${hhmm(earlier)}): chạy như trước`, async () => {
      const runtime = fakeRuntime()
      const { scheduler } = makeScheduler(runtime)
      const acc = await makeAccount()
      const { campaign, ids } = await makeCampaign(acc, ['0944722011', '0944722012'], { nextDayStartTime: hhmm(earlier) })
      await runQueue(scheduler, acc, [campaign])
      assert.deepEqual(runtime.sent, ['find:0944722011', 'text:uid-0944722011', 'find:0944722012', 'text:uid-0944722012'])
      for (const id of Object.values(ids)) assert.equal(await inputStatus(id), 'hoàn thành')
      assert.equal(await liveLeases(acc.id), 0)
    })

    await check('engine, có tích "hôm sau tiếp tục": như trước V722 (chờ cập nhật lịch ngày mới, không gửi, lịch giữ nguyên)', async () => {
      const runtime = fakeRuntime()
      const { scheduler } = makeScheduler(runtime)
      const acc = await makeAccount()
      const { campaign, ids, schedule } = await makeCampaign(acc, ['0944722021'], { continueNextDay: true, nextDayStartTime: later ? hhmm(later) : null })
      progress.length = 0
      await runQueue(scheduler, acc, [campaign])
      assert.deepEqual(runtime.sent, [])
      assert.equal(new Date((await row(campaign.id)).schedule).toISOString(), schedule, 'lịch giữ nguyên')
      assert.equal(await inputStatus(ids['0944722021']), 'chờ xử lý')
      assert.equal(await liveLeases(acc.id), 0)
      assert.ok(progress.some(p => p.campaignId === Number(campaign.id) && /chờ cập nhật lịch ngày mới/.test(p.message)),
        progress.map(p => p.message).join('\n'))
    })

    // Hàm nhận lượt bộ cũ chạy bằng quyền người gọi: gọi như App Server (service_role) trên một kết nối riêng.
    const asServiceRole = async (sql, params) => {
      const c = await T.connect()
      try {
        await c.query(`SET ROLE service_role`)
        await c.query(`SET request.jwt.claims='{"role":"service_role"}'`)
        return (await c.query(sql, params)).rows[0]
      } finally { await c.end().catch(() => {}) }
    }
    const legacyClaim = (campaign, account) => asServiceRole(`SELECT ok, reason FROM public.aka_agent_claim_campaign_runtime_v2($1, $2, $3, 'server', gen_random_uuid())`,
      [campaign.id, account.id, STAFF])

    if (later === null) skip('bộ cũ, chưa tới X', 'giờ hiện tại quá muộn')
    else await check(`bộ cũ (service_role), chưa tới X (${hhmm(later)}): claim_rejected, lịch dời sang X, gọi lại vẫn từ chối`, async () => {
      const acc = await makeAccount()
      const { campaign } = await makeCampaign(acc, ['0944722031'], { nextDayStartTime: hhmm(later), name: 'Bộ cũ mở lại' })
      const first = await legacyClaim(campaign, acc)
      assert.deepEqual({ ...first }, { ok: false, reason: 'claim_rejected' })
      const r = await row(campaign.id)
      assert.equal(new Date(r.schedule).toISOString(), vnIso(now.date, later))
      assert.equal(r.status, 'chờ xử lý')
      assert.equal(r.account_status, 'chờ xử lý')
      const second = await legacyClaim(campaign, acc)
      assert.deepEqual({ ...second }, { ok: false, reason: 'claim_rejected' }, 'lịch chưa tới giờ: hàm nhận lượt cũ từ chối như trước')
      assert.equal(new Date((await row(campaign.id)).schedule).toISOString(), vnIso(now.date, later), 'lịch không đổi thêm')
    })

    if (earlier === null) skip('bộ cũ, đã quá X', 'giờ hiện tại quá sớm')
    else await check(`bộ cũ (service_role), đã quá X (${hhmm(earlier)}): nhận lượt như trước`, async () => {
      const acc = await makeAccount()
      const { campaign, schedule } = await makeCampaign(acc, ['0944722041'], { nextDayStartTime: hhmm(earlier), name: 'Bộ cũ quá X' })
      const r = await legacyClaim(campaign, acc)
      assert.equal(r.ok, true, JSON.stringify(r))
      assert.equal(new Date((await row(campaign.id)).schedule).toISOString(), schedule, 'không dời lịch')
    })

    const rpcErrors = unknownCalls.filter(c => c[0] === 'rpc_error')
    if (rpcErrors.length) console.log('Lỗi RPC trong lúc chạy (để soi):', JSON.stringify(rpcErrors.slice(0, 10)))
  } finally {
    for (const c of extraClients) await c.end().catch(() => {})
    await T.stop()
  }
  console.log(`\n${passed} PASS, ${failed} FAIL${skipped ? `, ${skipped} SKIP` : ''}`)
  process.exit(failed ? 1 : 0)
}

main().catch(err => { console.error(err); process.exitCode = 1 })
