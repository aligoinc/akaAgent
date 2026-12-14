// Target 4: Desktop IPC handler src/main/data/filters/campaignHistoryData.ts (IPC campaign-history:read).
// Fake supabase client (scripted RPC outcomes) + fake current user. Real FilterReadCoordinator.
'use strict'
const path = require('path')
const { ROOT, SCRATCH, bundle, show } = require('./lib.cjs')

const DB_TEXTS = ['relation "private.x" does not exist', 'syntax error at or near', 'invalid input syntax for type bigint', 'SELECT', 'private.campaign_history_read_v1']

async function run(r, F, opts) {
  const counts = { cases: 0, ok: 0, codes: {} }
  const H = globalThis.__chhd = { user: { staffId: 77, organizationId: 9 }, calls: [], outcome: null, listeners: [] }
  const stubs = {
    '../currentUser': `module.exports.requireCurrentUser = () => { const u = globalThis.__chhd.user; if (!u) throw new Error('Chưa đăng nhập. Vui lòng đăng nhập trước khi thao tác dữ liệu.'); return u }
      module.exports.onCurrentUserSessionChanged = (l) => { globalThis.__chhd.listeners.push(l); return () => {} }`,
    '../supabaseClient': `module.exports.getSupabaseClient = () => ({ rpc(name, args) { return { abortSignal(signal) {
        const H = globalThis.__chhd; H.calls.push({ name, args, at: Date.now() })
        const o = typeof H.outcome === 'function' ? H.outcome({ name, args, signal }) : H.outcome
        return Promise.resolve(o) } } } })`,
  }
  // Long coordinator timers (65 s deadline, 60 s server budget) must not keep the round alive.
  const realSetTimeout = globalThis.setTimeout
  globalThis.setTimeout = (fn, ms, ...a) => { const t = realSetTimeout(fn, ms, ...a); if (ms > 5000 && t && t.unref) t.unref(); return t }
  await bundle(path.join(ROOT, 'src/main/data/filters/campaignHistoryData.ts'), 'desktopHistory', stubs)
  // Fresh module (fresh FilterReadCoordinator) per case: a transport failure legitimately pins a slot for 60 s.
  const fresh = () => { const f = path.join(SCRATCH, 'desktopHistory.cjs'); delete require.cache[f]; H.listeners = []; return require(f) }
  let M
  const origWarn = console.warn; console.warn = () => {}

  const bodies = () => {
    const base = { mode: r.pick(['catalog', 'summary', 'page', 'ids']), from: '2026-11-20', to: '2026-12-10' }
    if (r.chance(0.5)) base.accountIds = [r.int(1, 5)]
    if (r.chance(0.3)) Object.assign(base, { p_staff_id: 1, p_organization_id: 1, staffId: 1, organizationId: 1 })
    if (r.chance(0.1)) return r.pick([null, 1, 'x', [], { mode: 'drop' }, { mode: 'page', from: 'bad' }])
    return base
  }
  const outcomes = [
    () => ({ data: { campaigns: [], totals: {} }, error: null, status: 200 }),
    () => ({ data: [1, 2], error: null, status: 200 }),
    () => ({ data: null, error: null, status: 200 }),
    () => ({ data: 'x', error: null, status: 200 }),
    () => ({ data: { mode: 'other', rows: [] }, error: null, status: 200 }),
    () => ({ data: null, error: { code: 'PGRST202', message: 'Could not find the function' }, status: 404 }),
    () => ({ data: null, error: { code: '42883', message: 'function does not exist' }, status: 404 }),
    () => ({ data: null, error: { code: '42501', message: 'permission denied for function aka_agent_campaign_history_v1' }, status: 403 }),
    () => ({ data: null, error: { code: '42501', message: 'campaign_history_account' }, status: 403 }),
    () => ({ data: null, error: { code: '22023', message: r.pick(['campaign_history_dates', 'campaign_history_cursor', 'campaign_history_campaigns']) }, status: 400 }),
    () => ({ data: null, error: { code: '22P02', message: r.pick(DB_TEXTS) }, status: 400 }),
    () => ({ data: null, error: { code: 'XX000', message: 'x', details: 'context campaign_history_failedish_zzz' }, status: 500 }),
    () => ({ data: null, error: { code: 'P0001', message: 'Some text mentioning campaign_history_denied in the middle' }, status: 400 }),
    () => ({ data: null, error: { message: 'TypeError: fetch failed' }, status: 0 }),
    () => { throw new Error('boom ' + r.pick(DB_TEXTS)) },
  ]
  const cases = Math.min(opts.cases ?? 1500, 1500)
  for (let i = 0; i < cases; i++) {
    counts.cases++
    const body = bodies()
    const oi = r.int(0, outcomes.length - 1)
    H.outcome = () => { const o = outcomes[oi](); H.lastError = o && o.error; return o }
    H.calls = []
    H.user = r.chance(0.05) ? null : { staffId: 77, organizationId: 9 }
    let res
    M = fresh()
    try { res = await M.readCampaignHistory(r.int(1, 3), body) } catch (e) { F.add('desktop.throws', 'handler rejected instead of returning a result', { body: show(body), oi, e: String(e) }); continue }
    if (!res || typeof res.ok !== 'boolean') { F.add('desktop.shape', 'result without ok flag', { res: show(res) }); continue }
    if (res.ok) {
      counts.ok++
      if (!res.data || typeof res.data !== 'object' || Array.isArray(res.data)) F.add('desktop.ok_data_shape', 'ok result without object data', { res: show(res) })
      if (oi === 1) F.add('desktop.ok_on_array', 'RPC returned an array (not the documented object) and the handler returned ok:true with array indexes spread into data', { body: show(body), res: show(res) })
      if (oi === 4 && res.data.mode !== body.mode) F.add('desktop.mode_override', 'mode not forced to request mode', { res: show(res) })
    } else {
      counts.codes[res.code] = (counts.codes[res.code] || 0) + 1
      if (H.calls.length && /^campaign_history_[a-z_]*_v$/.test(res.code)) F.add('desktop.code_truncated_identifier', 'error code cut from a DB identifier (regex [a-z_]+ stops at the digit of campaign_history_read_v1)', { code: res.code, oi })
      if (!/^campaign_history_[a-z_]+$/.test(res.code)) F.add('desktop.code_format', 'error code outside campaign_history_*', { res: show(res) })
      for (const t of DB_TEXTS) if (String(res.message).includes(t)) F.add('desktop.db_text_leak', 'DB/PostgREST text leaked into message', { res: show(res) })
      if (H.calls.length && oi >= 5 && oi <= 12) {
        const e = H.lastError
        const m = [e.message, e.details, e.hint].map(x => typeof x === 'string' ? x.match(/campaign_history_[a-z_]+/) : null).find(Boolean)
        const expected = (e.code === 'PGRST202' || e.code === '42883') ? 'campaign_history_not_ready' : m ? m[0] : e.code === '42501' ? 'campaign_history_denied' : 'campaign_history_failed'
        if (res.code !== expected) F.add('desktop.db_error_code_lost', 'PostgREST returns result.error as a plain object (not an Error); the handler throws it inside the FilterReadCoordinator run(), whose catch replaces non-Error values with new Error("Không thể đọc dữ liệu đã lọc.") — so every DB error code (not_ready, denied, campaign_history_*) becomes campaign_history_failed on Desktop', { error: show(e), expected, actual: res.code })
      }
      if (H.calls.length && oi === 8 && res.code !== 'campaign_history_denied') F.add('desktop.account_code_diverges_from_web', 'DB 42501 "campaign_history_account" → Desktop returns campaign_history_account while Web maps every 42501 to campaign_history_denied (403)', { code: res.code })
      if (H.calls.length && oi === 11 && res.code !== 'campaign_history_failed') F.add('desktop.code_from_details', 'campaign_history_* code taken from unanchored substring of details/hint (unrelated text can select an arbitrary code)', { code: res.code })
      if (H.calls.length && oi === 12 && res.code === 'campaign_history_denied') F.add('desktop.code_unanchored_message', 'code extracted from the middle of an unrelated DB message', { code: res.code })
    }
    for (const c of H.calls) {
      if (c.args.p_staff_id !== 77 || c.args.p_organization_id !== 9) F.add('desktop.identity', 'staff/org not taken from session', { args: show(c.args) })
      const req = c.args.p_request || {}
      for (const k of ['p_staff_id', 'p_organization_id', 'staffId', 'organizationId']) if (k in req) F.add('desktop.payload_extra_key', `request payload forwards ${k}`, { req: show(req) })
    }
    if (H.user === null && H.calls.length) F.add('desktop.no_user_call', 'RPC called without a user', {})
  }

  // ---- Slot pinning: superseded (logically cancelled) reads keep the 2 concurrency slots for 60 s ---------------------
  {
    M = fresh()
    H.user = { staffId: 77, organizationId: 9 }
    H.calls = []
    // Slow RPC that honours abort (like postgrest-js: resolves with status 0 when aborted).
    H.outcome = ({ signal }) => new Promise(res => {
      const t = realSetTimeout(() => res({ data: { campaigns: [] }, error: null, status: 200 }), 300)
      signal.addEventListener('abort', () => { clearTimeout(t); res({ data: null, error: { message: 'AbortError: The operation was aborted.' }, status: 0 }) })
    })
    const body = { mode: 'page', from: '2026-11-20', to: '2026-12-10', accountIds: [1], groupBy: 'data' }
    const results = []
    // Window 1 and window 2 each start a page read and supersede it right away (user typed a search / changed filter).
    // Window 101 and 102 each start a page read; 20 ms later each window supersedes it (user typed a search / changed a filter).
    for (const sender of [101, 102]) results.push(M.readCampaignHistory(sender, body))
    await new Promise(res => realSetTimeout(res, 20))
    for (const sender of [101, 102]) results.push(M.readCampaignHistory(sender, body))
    await new Promise(res => realSetTimeout(res, 1000)) // superseded reads have settled (queued ones may never start)
    // A fresh read from a third window: does its RPC start promptly?
    const before = H.calls.length
    const startedAt = Date.now()
    const third = M.readCampaignHistory(103, { mode: 'summary', from: '2026-11-20', to: '2026-12-10' })
    await new Promise(res => realSetTimeout(res, 2000))
    const started = H.calls.length > before
    counts.slot_pinning = { thirdStartedWithin2s: started, waitedMs: Date.now() - startedAt }
    if (!started) F.add('desktop.slot_pinned_by_cancel', 'Logically superseded reads (signal.aborted → FilterTransportTimeoutError) pin both Desktop slots for the 60 s server budget; an unrelated read from another window waits up to 60 s', { superseded: 2, concurrency: 2, thirdStartedWithin2s: started })
    for (const l of H.listeners) l() // session change cancels the queued third read
    await third.catch(() => null)
    await Promise.all(results.map(p => p.catch(() => null)))
  }

  console.warn = origWarn
  globalThis.setTimeout = realSetTimeout
  return counts
}

module.exports = { run }
