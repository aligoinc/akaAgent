// Browser-side core of the UI fuzz fixture: fake backend + seeded faults + request log.
// Bundled as an IIFE exposing window.FuzzCore (see round.cjs). Used by the Desktop, Web and Electron fixtures.
const B = require('./fake-backend.cjs')

// ---- activity tracking (installed before the app bundle loads): pending one-shot timers + DOM mutations + requests.
const nativeSetTimeout = window.setTimeout.bind(window)
const nativeClearTimeout = window.clearTimeout.bind(window)
const ACT = (window.__fuzzActivity = { timers: new Map(), epoch: 0, min: 50, max: 10000, seen: {} })
window.setTimeout = function (fn, delay, ...args) {
  const d = Number(delay) || 0
  const tracked = typeof fn === 'function' && d >= ACT.min && d <= ACT.max
  let id = 0
  id = nativeSetTimeout(function () { if (tracked && ACT.timers.delete(id)) ACT.epoch++; return typeof fn === 'function' ? fn.apply(this, args) : undefined }, delay)
  if (tracked) { ACT.timers.set(id, d); ACT.epoch++; ACT.seen[d] = (ACT.seen[d] || 0) + 1 }
  return id
}
window.clearTimeout = function (id) { if (ACT.timers.delete(id)) ACT.epoch++; return nativeClearTimeout(id) }
new MutationObserver(() => { ACT.epoch++ }).observe(document.documentElement, { subtree: true, childList: true, attributes: true, characterData: true })
const turn = () => new Promise(res => { const c = new MessageChannel(); c.port1.onmessage = () => { c.port1.close(); res() }; c.port2.postMessage(0) })
async function probe() {
  for (let i = 0; i < 3; i++) await turn()
  await new Promise(res => nativeSetTimeout(res, 0))
  const st = window.fuzz && window.fuzz.state
  return st ? { inflight: st.inflight, timers: ACT.timers.size, delays: [...ACT.timers.values()], epoch: ACT.epoch } : null
}

function create(config) {
  // config: { seed, scenario, now, faults, platform: 'desktop'|'web', normalize, errorMessage, cancelledCode }
  const dataset = B.buildDataset(config.seed, { ...config.scenario, now: config.now })
  const backend = B.createBackend(dataset)
  const faults = config.faults || {}
  const r = B.rng(config.seed * 31 + 7 + (config.mountIndex || 0) * 101)
  const state = {
    log: [], inflight: 0, lastEventAt: Date.now(), lastActionAt: Date.now(), confirmed: [], closed: 0, errors: window.__fuzzErrors || [],
  }
  const inflightByMode = {}
  const delay = () => {
    if (faults.slowAll) return faults.slowAll
    const [a, b] = faults.delay || [20, 400]
    return r.int(a, b)
  }
  const sleep = ms => new Promise(res => nativeSetTimeout(res, ms))

  // Decide fault for one request. Returns null | { kind: 'error', code } | { kind: 'reject' } | { kind: 'malformed', how }
  const decide = mode => {
    if (faults.notReady) return { kind: 'error', code: 'campaign_history_not_ready' }
    const rate = (faults.errorRate && (faults.errorRate[mode] ?? faults.errorRate.all)) || 0
    if (rate && r.chance(rate)) {
      const roll = r.next()
      if (roll < 0.25) return { kind: 'reject' }
      if (roll < 0.45) return { kind: 'error', code: 'campaign_history_not_ready' }
      if (roll < 0.6) return { kind: 'error', code: 'campaign_history_denied' }
      return { kind: 'error', code: 'campaign_history_failed' }
    }
    if (faults.malformedRate && r.chance(faults.malformedRate)) {
      return { kind: 'malformed', how: r.pick(['drop_row_field', 'extra_fields', 'null_engagement', 'missing_rows', 'missing_accounts', 'missing_results']) }
    }
    return null
  }
  const malform = (data, how) => {
    const d = JSON.parse(JSON.stringify(data))
    if (how === 'extra_fields') { d.__extra = { nested: [1, 2] }; (d.rows || []).forEach(x => { x.extraField = 'x' }); return d }
    if (how === 'drop_row_field') { (d.rows || []).forEach((x, i) => { if (i % 3 === 0) delete x.engagement }); return d }
    if (how === 'null_engagement') { (d.rows || []).forEach(x => { x.engagement = null }); return d }
    if (how === 'missing_rows' && d.rows) { delete d.rows; return d }
    if (how === 'missing_accounts' && d.accounts) { delete d.accounts; return d }
    if (how === 'missing_results' && d.results) { delete d.results; return d }
    d.__extra = true
    return d
  }

  // Core: normalize like the server/main, apply faults, answer from backend.
  async function serve(raw, signal) {
    const entry = { i: state.log.length, at: Date.now(), raw: JSON.parse(JSON.stringify(raw)), outcome: 'pending' }
    state.log.push(entry)
    state.inflight += 1
    ACT.epoch++
    state.lastEventAt = Date.now()
    let token = null
    try {
      let req
      try { req = config.normalize(raw) } catch (error) {
        entry.outcome = 'invalid_request'; entry.code = error && error.code
        entry.mode = raw && typeof raw.mode === 'string' ? raw.mode : undefined
        return { error: { code: (error && error.code) || 'campaign_history_failed' } }
      }
      entry.req = req
      entry.mode = req.mode
      // Desktop main: a newer read of the same mode in the same window replaces the older one (FilterReadCoordinator).
      if (config.platform === 'desktop') {
        const prev = inflightByMode[req.mode]
        if (prev) prev.cancel()
        token = { cancelled: false, cancel: null }
        token.promise = new Promise(res => { token.cancel = () => { token.cancelled = true; res() } })
        inflightByMode[req.mode] = token
      }
      const fault = decide(req.mode)
      const wait = sleep(delay())
      if (token) await Promise.race([wait, token.promise]); else await wait
      if (token && token.cancelled) { entry.outcome = 'cancelled'; return { cancelled: true } }
      if (signal && signal.aborted) { entry.outcome = 'aborted'; return { aborted: true } }
      if (fault && fault.kind === 'error') { entry.outcome = 'error'; entry.code = fault.code; return { error: { code: fault.code } } }
      if (fault && fault.kind === 'reject') { entry.outcome = 'reject'; return { reject: true } }
      let data
      try { data = backend.read(req) } catch (error) {
        entry.outcome = 'error'; entry.code = error.code || 'campaign_history_failed'; entry.backendError = true
        return { error: { code: entry.code } }
      }
      if (fault && fault.kind === 'malformed') { entry.outcome = 'malformed'; entry.how = fault.how; return { data: malform(data, fault.how) } }
      entry.outcome = 'ok'
      return { data }
    } finally {
      if (token && inflightByMode[entry.mode] === token) delete inflightByMode[entry.mode]
      state.inflight -= 1
      ACT.epoch++
      entry.end = Date.now()
      state.lastEventAt = Date.now()
    }
  }

  // Desktop IPC shape: { ok: true, data } | { ok: false, code, message }; network failure = rejected promise.
  async function readDesktop(raw) {
    const res = await serve(raw)
    if (res.cancelled) return { ok: false, code: config.cancelledCode, message: '' }
    if (res.reject) throw new Error('IPC failed')
    if (res.error) return { ok: false, code: res.error.code, message: config.errorMessage(res.error.code) }
    return { ok: true, data: { ...res.data, mode: res.data.mode } }
  }
  // Web port: (body, signal) => Promise<response>; errors thrown with { code }; abort -> AbortError.
  function requestWeb(body, signal) {
    return new Promise((resolve, reject) => {
      const onAbort = () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' }))
      if (signal) signal.addEventListener('abort', onAbort, { once: true })
      serve(body, signal).then(res => {
        if (signal && signal.aborted) return
        if (res.reject) return reject(new TypeError('Failed to fetch'))
        if (res.error) return reject(Object.assign(new Error(res.error.code), { code: res.error.code, status: 400 }))
        resolve(res.data)
      })
    })
  }
  return { state, readDesktop, requestWeb, dataset }
}

window.addEventListener('error', e => (window.__fuzzErrors = window.__fuzzErrors || []).push(`error: ${e.message}`))
window.addEventListener('unhandledrejection', e => (window.__fuzzErrors = window.__fuzzErrors || []).push(`unhandledrejection: ${String(e.reason && (e.reason.stack || e.reason))}`.slice(0, 500)))
window.__fuzzErrors = window.__fuzzErrors || []
window.FuzzCore = { create, probe }
