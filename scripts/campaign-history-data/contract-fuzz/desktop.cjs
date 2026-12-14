// Target 4: Desktop IPC handler src/main/data/filters/campaignHistoryData.ts (IPC campaign-history:read).
// Fake supabase client (scripted RPC outcomes) + fake current user. Real FilterReadCoordinator.
// The fake RPC models a real statement: it finishes at its own pace and never ends early because the client aborted.
'use strict'
const fs = require('fs')
const path = require('path')
const { ROOT, SCRATCH, bundle, show } = require('./lib.cjs')

const DB_TEXTS = ['relation "private.x" does not exist', 'syntax error at or near', 'invalid input syntax for type bigint', 'SELECT', 'private.campaign_history_read_v1']

// Independent model of the error table (plan C1): only SQLSTATE + the leading token of the message are read.
const DB_RAISED = new Set(['campaign_history_scope', 'campaign_history_account', 'campaign_history_campaign', 'campaign_history_mode', 'campaign_history_dates',
  'campaign_history_campaigns', 'campaign_history_customer_account', 'campaign_history_cursor', 'campaign_history_request'])
function expectedDbCode(e) {
  if (e.code === 'PGRST202' || e.code === '42883') return 'campaign_history_not_ready'
  const head = String(typeof e.message === 'string' ? e.message : '').split(/[^A-Za-z0-9_]/)[0]
  if (DB_RAISED.has(head)) return head
  if (e.code === '42501') return 'campaign_history_denied'
  if (e.code === '22023') return 'campaign_history_request'
  if (e.code === '57014') return 'campaign_history_timeout'
  return 'campaign_history_failed'
}

const RESULTS = ['pending', 'held', 'success', 'no_zalo', 'failed', 'unknown', 'closed']
const validData = mode => ({
  catalog: { accounts: [], campaigns: [], campaignTotal: 0 },
  summary: { results: Object.fromEntries(RESULTS.map(k => [k, 0])), codes: [], total: 0, campaigns: 0 },
  page: { rows: [], cursor: null },
  ids: { rows: [], truncated: false },
}[mode])
const wrongData = mode => (mode === 'catalog' ? validData('summary') : validData('catalog'))

async function run(r, F, opts) {
  const counts = { cases: 0, ok: 0, codes: {} }
  const C = await bundle(path.join(ROOT, 'src/shared/campaignHistoryData.ts'), 'desktopHistoryContract')
  const H = globalThis.__chhd = { user: { staffId: 77, organizationId: 9 }, calls: [], outcome: null, listeners: [] }
  const stubs = {
    '../currentUser': `module.exports.requireCurrentUser = () => { const u = globalThis.__chhd.user; if (!u) throw new Error('Chưa đăng nhập. Vui lòng đăng nhập trước khi thao tác dữ liệu.'); return u }
      module.exports.onCurrentUserSessionChanged = (l) => { globalThis.__chhd.listeners.push(l); return () => {} }`,
    '../supabaseClient': `module.exports.getSupabaseClient = () => ({ rpc(name, args) { return { abortSignal(signal) {
        const H = globalThis.__chhd; H.calls.push({ name, args, at: Date.now(), signal })
        const o = typeof H.outcome === 'function' ? H.outcome({ name, args, signal }) : H.outcome
        return Promise.resolve(o) } } } })`,
  }
  // Long coordinator timers (65 s deadline, 60 s server budget) must not keep the round alive.
  const realSetTimeout = globalThis.setTimeout
  globalThis.setTimeout = (fn, ms, ...a) => { const t = realSetTimeout(fn, ms, ...a); if (ms > 5000 && t && t.unref) t.unref(); return t }
  await bundle(path.join(ROOT, 'src/main/data/filters/campaignHistoryData.ts'), 'desktopHistory', stubs)
  const bundled = path.join(SCRATCH, 'desktopHistory.cjs')
  // Same bundle with a 300 ms server budget, for the "status 0 keeps the slot" check.
  const shortBudget = path.join(SCRATCH, 'desktopHistoryShortBudget.cjs')
  const src = fs.readFileSync(bundled, 'utf8')
  const patched = src.replace(/(var reads = new FilterReadCoordinator\(\{[^}]*serverBudgetMs: )[0-9e_]+/, '$1300')
  if (patched === src) F.add('harness.desktop_budget_patch', 'could not shorten serverBudgetMs in the bundle', {})
  fs.writeFileSync(shortBudget, patched)
  // Fresh module (fresh FilterReadCoordinator) per case: a transport failure legitimately pins a slot for 60 s.
  const fresh = (file = bundled) => { delete require.cache[file]; H.listeners = []; return require(file) }
  let M
  const origWarn = console.warn; console.warn = () => {}
  const sleep = ms => new Promise(res => realSetTimeout(res, ms))

  const bodies = () => {
    const base = { mode: r.pick(['catalog', 'summary', 'page', 'ids']), from: '2026-11-20', to: '2026-12-10' }
    if (r.chance(0.5)) base.accountIds = [r.int(1, 5)]
    if (r.chance(0.3)) Object.assign(base, { p_staff_id: 1, p_organization_id: 1, staffId: 1, organizationId: 1 })
    if (r.chance(0.1)) return r.pick([null, 1, 'x', [], { mode: 'drop' }, { mode: 'page', from: 'bad' }, { mode: 'page', from: '2026-11-20', to: '2026-12-10', cursor: 'abc' }])
    return base
  }
  // [make(mode) → RPC result, expected code (null = ok)]
  const outcomes = [
    [m => ({ data: validData(m), error: null, status: 200 }), null],
    [() => ({ data: [1, 2], error: null, status: 200 }), 'campaign_history_failed'],
    [() => ({ data: null, error: null, status: 200 }), 'campaign_history_failed'],
    [() => ({ data: 'x', error: null, status: 200 }), 'campaign_history_failed'],
    [m => ({ data: wrongData(m), error: null, status: 200 }), 'campaign_history_failed'],
    ...[
      { code: 'PGRST202', message: 'Could not find the function' },
      { code: '42883', message: 'function does not exist' },
      { code: '42501', message: 'permission denied for function aka_agent_campaign_history_v1' },
      { code: '42501', message: 'campaign_history_account' },
      { code: '42501', message: 'campaign_history_campaign: chiến dịch không thuộc nhân viên' },
      { code: '22023', message: 'campaign_history_dates' },
      { code: '22023', message: 'campaign_history_cursor' },
      { code: '22023', message: 'campaign_history_campaigns' },
      { code: '22023', message: 'campaign_history_requestx' },
      { code: '22P02', message: 'invalid input syntax for type bigint' },
      { code: '42P01', message: 'relation "private.x" does not exist' },
      { code: '42P01', message: 'campaign_history_v1 does not exist' },
      { code: 'XX000', message: 'x', details: 'context campaign_history_failedish_zzz' },
      { code: 'P0001', message: 'Some text mentioning campaign_history_denied in the middle' },
      { code: 'P0001', message: 'campaign_history_denied' }, // not a DB-raised name: never read from the message
      { code: '57014', message: 'canceling statement due to statement timeout' },
    ].map(e => [() => ({ data: null, error: e, status: 400 }), expectedDbCode(e)]),
    [() => ({ data: null, error: { message: 'TypeError: fetch failed' }, status: 0 }), 'campaign_history_timeout'],
    [() => ({ data: null, error: { message: 'FetchError' }, status: 500 }), 'campaign_history_timeout'], // error without code = transport
    [() => { throw new Error('boom ' + r.pick(DB_TEXTS)) }, 'campaign_history_failed'],
  ]
  const cases = Math.min(opts.cases ?? 1500, 1500)
  for (let i = 0; i < cases; i++) {
    counts.cases++
    const body = bodies()
    const oi = r.int(0, outcomes.length - 1)
    const [make, outcomeCode] = outcomes[oi]
    H.calls = []
    H.user = r.chance(0.05) ? null : { staffId: 77, organizationId: 9 }
    let normalized = null
    let expected
    try {
      normalized = C.normalizeCampaignHistoryRequest(body)
      expected = H.user ? outcomeCode : 'campaign_history_failed'
    } catch (error) {
      expected = error.code
    }
    H.outcome = () => make(normalized ? normalized.mode : 'catalog')
    let res
    M = fresh()
    try { res = await M.readCampaignHistory(r.int(1, 3), body) } catch (e) { F.add('desktop.throws', 'handler rejected instead of returning a result', { body: show(body), oi, e: String(e) }); continue }
    if (!res || typeof res.ok !== 'boolean') { F.add('desktop.shape', 'result without ok flag', { res: show(res) }); continue }
    if (res.ok) {
      counts.ok++
      if (expected !== null) F.add('desktop.ok_unexpected', 'handler returned ok:true where the model expects an error', { body: show(body), oi, expected, res: show(res) })
      else if (show(res.data) !== show(C.parseCampaignHistoryResponse(normalized.mode, validData(normalized.mode)))) F.add('desktop.ok_data', 'ok data is not the parsed response', { res: show(res) })
      if (res.data && res.data.mode !== (normalized && normalized.mode)) F.add('desktop.mode_override', 'mode not forced to request mode', { res: show(res) })
    } else {
      counts.codes[res.code] = (counts.codes[res.code] || 0) + 1
      if (res.code !== expected) F.add('desktop.code_model', 'error code differs from the independent table model', { body: show(body), oi, expected, actual: res.code })
      if (res.message !== C.campaignHistoryErrorMessage(res.code)) F.add('desktop.message', 'message is not the contract text of the code', { res: show(res) })
      if (!/^campaign_history_[a-z_]+$/.test(res.code)) F.add('desktop.code_format', 'error code outside campaign_history_*', { res: show(res) })
      for (const t of DB_TEXTS) if (String(res.message).includes(t)) F.add('desktop.db_text_leak', 'DB/PostgREST text leaked into message', { res: show(res) })
    }
    for (const c of H.calls) {
      if (c.args.p_staff_id !== 77 || c.args.p_organization_id !== 9) F.add('desktop.identity', 'staff/org not taken from session', { args: show(c.args) })
      const req = c.args.p_request || {}
      for (const k of ['p_staff_id', 'p_organization_id', 'staffId', 'organizationId']) if (k in req) F.add('desktop.payload_extra_key', `request payload forwards ${k}`, { req: show(req) })
    }
    if ((H.user === null || !normalized) && H.calls.length) F.add('desktop.no_user_call', 'RPC called without a user / with a rejected request', {})
  }

  // ---- Slot after cancel: a superseded read frees its slot when its statement ends (not 60 s later) ---------------------
  {
    M = fresh()
    H.user = { staffId: 77, organizationId: 9 }
    H.calls = []
    const STATEMENT_MS = 400
    // Statement time: the first two calls take 400 ms, later ones 50 ms; resolves at its own pace, abort is ignored.
    H.outcome = () => new Promise(res => realSetTimeout(() => res({ data: validData('page'), error: null, status: 200 }), H.calls.length <= 2 ? STATEMENT_MS : 50))
    const body = { mode: 'page', from: '2026-11-20', to: '2026-12-10', accountIds: [1], groupBy: 'data' }
    const t0 = Date.now()
    const first = [101, 102].map(sender => M.readCampaignHistory(sender, body))
    await sleep(20)
    const second = [101, 102].map(sender => M.readCampaignHistory(sender, body)) // supersedes both
    await sleep(10)
    const third = M.readCampaignHistory(103, { mode: 'summary', from: '2026-11-20', to: '2026-12-10' })
    const firstRes = await Promise.all(first)
    for (const x of firstRes) if (x.ok || x.code !== C.CAMPAIGN_HISTORY_CANCELLED) F.add('desktop.superseded_not_cancelled', 'superseded read does not end as campaign_history_cancelled', { res: show(x) })
    const thirdRes = await Promise.race([third, sleep(5000).then(() => 'pending')])
    const call = H.calls.find(c => c.args.p_request && c.args.p_request.mode === 'summary')
    const startedAfter = call ? call.at - t0 : null
    counts.slot_after_cancel = { startedAfter }
    if (thirdRes === 'pending' || startedAfter === null || startedAfter > STATEMENT_MS + 50 + 300) {
      F.add('desktop.slot_pinned_by_cancel', 'a read queued behind superseded reads does not start within statement time + margin', { startedAfter, thirdRes: show(thirdRes) })
    }
    if (call && call.at - t0 < STATEMENT_MS - 30) F.add('desktop.slot_freed_early', 'a superseded read freed its slot before its statement ended (the DB would run more than 2 statements)', { startedAfter })
    await Promise.all(second)
  }

  // ---- Status 0 (no answer) keeps the slot for the server budget (300 ms in this bundle), then frees it -----------------
  {
    M = fresh(shortBudget)
    H.user = { staffId: 77, organizationId: 9 }
    H.calls = []
    H.outcome = ({ args }) => (args.p_request.mode === 'page' ? { data: null, error: { message: 'TypeError: fetch failed' }, status: 0 } : { data: validData('summary'), error: null, status: 200 })
    const t0 = Date.now()
    const lost = await Promise.all([101, 102].map(sender => M.readCampaignHistory(sender, { mode: 'page', from: '2026-11-20', to: '2026-12-10', accountIds: [1] })))
    for (const x of lost) if (x.ok || x.code !== 'campaign_history_timeout') F.add('desktop.status0_code', 'status 0 does not map to campaign_history_timeout', { res: show(x) })
    const next = await M.readCampaignHistory(103, { mode: 'summary', from: '2026-11-20', to: '2026-12-10' })
    const call = H.calls.find(c => c.args.p_request.mode === 'summary')
    const startedAfter = call ? call.at - t0 : null
    counts.slot_after_status0 = { startedAfter, ok: next.ok }
    if (startedAfter === null || startedAfter < 280) F.add('desktop.status0_slot_released', 'a read without an answer released its slot before the server budget (the DB may still run it)', { startedAfter })
    if (startedAfter !== null && startedAfter > 300 + 400) F.add('desktop.status0_slot_held_too_long', 'slot held well past the server budget', { startedAfter })
  }

  // ---- Status 0 when the request never left the machine (connect refused): timeout text, slot freed at once ------------------
  {
    M = fresh()
    H.user = { staffId: 77, organizationId: 9 }
    H.calls = []
    const details = 'TypeError: fetch failed\n    at node:internal/deps/undici/undici:13510:13\n\nCaused by: Error: connect ECONNREFUSED 127.0.0.1:59321 (ECONNREFUSED)\nError: connect ECONNREFUSED 127.0.0.1:59321\n    at TCPConnectWrap.afterConnect [as oncomplete] (node:net:1611:16)'
    H.outcome = ({ args }) => (args.p_request.mode === 'page' ? { data: null, error: { message: 'TypeError: fetch failed', details, hint: '', code: '' }, status: 0 } : { data: validData('summary'), error: null, status: 200 })
    const t0 = Date.now()
    const lost = await Promise.all([101, 102].map(sender => M.readCampaignHistory(sender, { mode: 'page', from: '2026-11-20', to: '2026-12-10', accountIds: [1] })))
    for (const x of lost) if (x.ok || x.code !== 'campaign_history_timeout') F.add('desktop.not_sent_code', 'never-sent status 0 does not map to campaign_history_timeout', { res: show(x) })
    const next = await M.readCampaignHistory(103, { mode: 'summary', from: '2026-11-20', to: '2026-12-10' })
    const call = H.calls.find(c => c.args.p_request.mode === 'summary')
    const startedAfter = call ? call.at - t0 : null
    counts.slot_after_not_sent = { startedAfter, ok: next.ok }
    if (startedAfter === null || startedAfter > 200) F.add('desktop.not_sent_slot_held', 'a request that never left the machine kept its slot', { startedAfter })
  }

  // ---- Queue full → campaign_history_busy -------------------------------------------------------------------------------
  {
    M = fresh()
    H.user = { staffId: 77, organizationId: 9 }
    H.calls = []
    H.outcome = () => new Promise(res => realSetTimeout(() => res({ data: validData('summary'), error: null, status: 200 }), 200))
    const all = []
    for (let s = 0; s < 14; s++) all.push(M.readCampaignHistory(1000 + s, { mode: 'summary', from: '2026-11-20', to: '2026-12-10' }))
    const res = await Promise.all(all)
    const busy = res.filter(x => !x.ok && x.code === 'campaign_history_busy').length
    counts.busy = busy
    if (busy !== 14 - 2 - 8) F.add('desktop.busy', 'queue overflow (2 running + 8 pending) does not answer campaign_history_busy', { busy, codes: res.map(x => x.ok ? 'ok' : x.code) })
  }

  console.warn = origWarn
  globalThis.setTimeout = realSetTimeout
  return counts
}

module.exports = { run }
