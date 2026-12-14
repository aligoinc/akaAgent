// Target 2: engine UID reuse for "Nhắn tin theo SĐT" (packages/campaign-engine/src/zalo/phoneReuseUid.ts, buildZaloPhoneReuseUidStep in
// messagePhone.ts) with random / hostile port behaviour, plus the Desktop pieces: campaignPhoneReuseUidSetting.ts (setting cache) and
// isZaloUidOfAccount (accountContactRepository.ts) behind desktopZaloPort.uidBelongsToAccount.
// The step loop mirrors runTargetSteps + runStep of packages/campaign-engine/src/runUnit.ts (requires, enabled, gate steps produce no
// outcome, claim decisions skip / wait, a throwing step becomes a failed outcome of its action).
'use strict'
const fs = require('node:fs')
const path = require('node:path')
const { spawnSync } = require('node:child_process')
const { pathToFileURL } = require('node:url')
const { ROOT, SCRATCH, bundle, show } = require('./lib.cjs')

// The compiled constants are patched for speed: each question 40 ms, the step margin 20 ms (the mirror step timeout is 300 ms;
// with the real 1 s margin the gate would never have time and always pass).
const PATCHES = { PHONE_REUSE_UID_CHECK_TIMEOUT_MS: 40, PHONE_REUSE_UID_PROFILE_TIMEOUT_MS: 40, PHONE_REUSE_UID_MARGIN_MS: 20 }

async function loadEngine() {
  // Inside the repo so the compiled ESM resolves the repo's node_modules (htmlparser2 ...).
  const out = path.join(ROOT, 'node_modules', '.cache', 'ch-contract-fuzz-engine')
  fs.rmSync(out, { recursive: true, force: true })
  const tsc = require.resolve('typescript/bin/tsc', { paths: [ROOT] })
  const r = spawnSync(process.execPath, [tsc, '-p', path.join(ROOT, 'packages/campaign-engine/tsconfig.json'), '--outDir', out], { encoding: 'utf8' })
  if (r.status !== 0) throw new Error('tsc: ' + (r.stdout || r.stderr))
  fs.writeFileSync(path.join(out, 'package.json'), '{"type":"module"}')
  const file = path.join(out, 'zalo/phoneReuseUid.js')
  let src = fs.readFileSync(file, 'utf8')
  for (const [name, value] of Object.entries(PATCHES)) {
    const next = src.replace(new RegExp(`${name} = [0-9_]+`), `${name} = ${value}`)
    if (next === src) throw new Error(`could not patch ${name}`)
    src = next
  }
  fs.writeFileSync(file, src)
  return import(pathToFileURL(path.join(out, 'index.js')).href)
}

const OWN = '7700000000000000001'
const NEVER = () => new Promise(() => {})
const STEP_TIMEOUT_MS = 300 // stands in for cfg.stepTimeoutMs of runUnit

/** Behaviour of a port call: value | throw | hang. */
function behave(r, values) {
  const roll = r.next()
  if (roll < 0.1) return { kind: 'throw' }
  if (roll < 0.15) return { kind: 'hang' }
  return { kind: 'value', value: r.pick(values) }
}
const exec = async (b, make) => {
  if (b.kind === 'throw') throw new Error('fetch failed')
  if (b.kind === 'hang') return NEVER()
  return typeof make === 'function' ? make(b.value) : b.value
}

function genCase(r) {
  const uidBase = '42' + r.digits(17)
  const dataUid = r.pick([uidBase, `${uidBase}_0`, ` ${uidBase} `, OWN, `${OWN}_0`, '0912345678', '84912345678', '912345678', '', '   ', null, undefined,
    'abc', '12345678901', '123456789012', '0' + r.digits(11), '84' + r.digits(10), r.digits(26), '4213006823217895530x', `${uidBase}​`, Number(uidBase), uidBase + '_1'])
  const phone = r.pick(['0912345678', '', '  ', null, '84987654321'])
  const ownBeh = r.chance(0.2) ? { kind: 'missing' } : behave(r, [OWN, null, '', `${OWN}_0`, uidBase, 12345])
  const settingBeh = r.chance(0.08) ? { kind: 'missing' } : behave(r, [true, true, true, false, 'true', 1, undefined, null, {}])
  const belongsBeh = r.chance(0.08) ? { kind: 'missing' } : behave(r, [true, true, true, false, 'yes', 1, undefined, null])
  const profileBeh = behave(r, ['same', 'same', 'same', 'other', null, 'junk_string', 'junk_number', 'empty_obj', 'no_global', 'uid_null'])
  const findBeh = behave(r, ['found', 'found', null])
  const optBeh = behave(r, [false, false, false, true])
  const claimLookup = r.pick([undefined, undefined, undefined, { decision: 'skip', gate: 'target_check' }, { decision: 'wait', note: 'x' }])
  const claimMessage = r.pick([undefined, undefined, { decision: 'skip', gate: 'target_check' }])
  const c = { uidBase, dataUid, phone, ownBeh, settingBeh, belongsBeh, profileBeh, findBeh, optBeh, claimLookup, claimMessage, abort: r.chance(0.03) }
  if (r.chance(0.4)) {
    // Mostly-valid case so the resolved path is exercised; then break at most one condition.
    Object.assign(c, { dataUid: r.pick([uidBase, `${uidBase}_0`]), phone: '0912345678', ownBeh: { kind: 'value', value: OWN },
      settingBeh: { kind: 'value', value: true }, belongsBeh: { kind: 'value', value: true }, profileBeh: { kind: 'value', value: 'same' }, claimLookup: undefined })
    const breakOne = r.pick([null, null, 'own', 'setting', 'belongs', 'profile', 'phone', 'uid'])
    if (breakOne === 'own') c.ownBeh = r.chance(0.3) ? { kind: 'missing' } : behave(r, [null, '', 12345, uidBase, `${uidBase}_0`, `${OWN}_0`, '0' + OWN.slice(1)])
    if (breakOne === 'setting') c.settingBeh = r.chance(0.2) ? { kind: 'missing' } : behave(r, [false, 'true', 1, null, {}])
    if (breakOne === 'belongs') c.belongsBeh = r.chance(0.2) ? { kind: 'missing' } : behave(r, [false, 'yes', 1, null])
    if (breakOne === 'profile') c.profileBeh = behave(r, ['other', null, 'junk_string', 'junk_number', 'empty_obj', 'no_global', 'uid_null', 'blank_global', 'numeric_uid'])
    if (breakOne === 'phone') c.phone = r.pick(['', '  ', null])
    if (breakOne === 'uid') c.dataUid = r.pick(['0' + uidBase.slice(1), Number(uidBase), '84912345678', OWN])
  }
  return c
}

function makePort(c, log) {
  const profileOf = (uid, kind) => {
    switch (kind) {
      case 'same': return { uid, globalId: 'G-UID', displayName: 'Lan', raw: { userId: uid } }
      case 'other': return { uid: '4999999999999999999', globalId: 'G-OTHER', displayName: 'Someone else', raw: {} }
      case 'junk_string': return 'oops'
      case 'junk_number': return 42
      case 'empty_obj': return {}
      case 'no_global': return { uid, displayName: 'Lan', raw: {} }
      case 'uid_null': return { uid: null, globalId: 'G-NULLUID', raw: {} }
      case 'blank_global': return { uid, globalId: '   ', raw: {} }
      case 'numeric_uid': return { uid: Number(String(uid).replace(/_0$/, '')), globalId: 'G-NUM', raw: {} }
      default: return kind
    }
  }
  const port = {
    findUser: async (_ctx, phone) => { log.push(['findUser', phone]); return exec(c.findBeh, v => (v === 'found' ? { uid: '9999000000000000999', phone, globalId: 'G-PHONE', displayName: 'Tra so', raw: {} } : v)) },
    phoneSearchLimitScope: async () => null,
    saveFoundUser: async () => { log.push(['saveFound']) },
    getUserProfile: async (_ctx, uid) => { log.push(['profile', uid]); return exec(c.profileBeh, v => profileOf(uid, v)) },
    saveResolvedProfile: async () => {},
    isOptedOut: async (_ctx, identity) => { log.push(['optOut', identity]); return exec(c.optBeh) },
    prepareOptOutLink: async () => ({ id: 'link', isOptedOut: false }),
    takeContentIndex: async () => 0,
    businessNow: async () => new Date('2026-12-14T03:00:00Z'),
    sendText: async (_ctx, uid) => { log.push(['send', uid]); return { response: { msgId: 'm1' }, msgId: 'm1' } },
    sendFriendRequest: async (_ctx, uid) => { log.push(['friend', uid]); return {} },
    prepareMedia: async () => [],
    sendMedia: async () => ({ response: {}, msgId: 'm2' }),
    trace: e => log.push(['trace', e.type]),
  }
  if (c.ownBeh.kind !== 'missing') port.ownZaloUid = async () => { log.push(['own']); return exec(c.ownBeh) }
  if (c.settingBeh.kind !== 'missing') port.phoneReuseUidEnabled = async () => { log.push(['setting']); return exec(c.settingBeh) }
  if (c.belongsBeh.kind !== 'missing') port.uidBelongsToAccount = async (_ctx, uid) => { log.push(['belongs', uid]); return exec(c.belongsBeh) }
  return port
}

/** runTargetSteps + runStep of runUnit.ts, without DB: a failed outcome ends the data (DB closes it). */
async function runSteps(steps, target, actions, abortEarly) {
  const state = {}
  const succeeded = new Set()
  const reports = []
  const ac = new AbortController()
  if (abortEarly) setTimeout(() => ac.abort(new Error('stopped')), 5)
  for (const step of steps) {
    const gate = step.gate ? undefined : actions[step.actionCode]
    const ctx = { targetRunId: 1, leaseToken: 'l', target, state, signal: ac.signal, gate, gateSettings: {}, progress: () => {} }
    if (step.requires?.some(key => !succeeded.has(key))) continue
    if (step.enabled && !step.enabled(ctx)) continue
    if (gate?.decision === 'wait') { if (step.onGateWait !== 'requeue') continue; reports.push({ key: step.key, actionCode: step.actionCode, ok: false, waiting: true }); break }
    let raw
    if (gate?.decision === 'skip') raw = { ok: true, statusCode: 'campaign_detail_skipped' }
    else {
      // runStep: the whole step runs under the step deadline; a timeout or throw becomes a failed outcome of the step's action.
      let timer
      const started = Date.now()
      const deadline = new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(`step:${step.key} timeout`)), STEP_TIMEOUT_MS) })
      try { raw = await Promise.race([step.run({ ...ctx, remainingMs: () => STEP_TIMEOUT_MS - (Date.now() - started) }), deadline]) } catch (error) { raw = { ok: false, thrown: String(error && error.message || error) } } finally { clearTimeout(timer) }
    }
    if (raw.ok && raw.state) Object.assign(state, raw.state)
    if (raw.ok && raw.noOutcome && !step.gate) continue
    if (step.gate && raw.ok) { succeeded.add(step.key); continue }
    reports.push({ key: step.key, actionCode: step.actionCode, ok: raw.ok, thrown: raw.thrown, signal: raw.signal })
    if (raw.ok && gate?.decision !== 'skip') succeeded.add(step.key)
    if (!raw.ok) break
  }
  return { reports, state, aborted: ac.signal.aborted }
}

function settingModel(row) {
  const off = { mode: 'off', organizationIds: [] }
  if (!row || row.is_active !== true || row.is_secret !== false) return off
  let v = row.value
  if (typeof v === 'string') { try { v = JSON.parse(v) } catch { return off } }
  if (!v || typeof v !== 'object' || Array.isArray(v)) return off
  if (v.mode === 'all') return { mode: 'all', organizationIds: [] }
  if (v.mode !== 'orgs' || !Array.isArray(v.organizationIds)) return off
  const ids = []
  for (const x of v.organizationIds) {
    if (typeof x === 'number' && Number.isSafeInteger(x) && x > 0) { if (!ids.includes(x)) ids.push(x) }
    else if (typeof x === 'string' && /^[1-9][0-9]{0,15}$/.test(x) && Number.isSafeInteger(Number(x))) { if (!ids.includes(Number(x))) ids.push(Number(x)) }
  }
  return ids.length ? { mode: 'orgs', organizationIds: ids } : off
}

async function run(r, F, opts) {
  const E = await loadEngine()
  const stats = {}
  const inc = k => { stats[k] = (stats[k] || 0) + 1 }
  const campaign = extra => ({ id: 1, actionId: 'zalo_message_phone', accountId: 7, content: 'Chào #{FULL_NAME}',
    extraSettings: { enableMessage: true, ...extra }, images: [], dataTargetSourceMode: null })

  // ---- 2a. phoneReuseUidCandidate vs independent model --------------------------------------------------------------
  for (let i = 0; i < 4000; i++) {
    const v = r.chance(0.5) ? r.digits(r.int(0, 28)) : r.pick(['+', '0', '84', ' ', '_0', 'a', '​', '٣']) + r.digits(r.int(5, 22)) + r.pick(['', '_0', ' ', '_00', 'x'])
    const got = E.phoneReuseUidCandidate(v)
    const t = v.trim()
    const digits = t.replace(/_0$/, '')
    const looksPhone = /^(?:84|0)?[35789]\d{8}$/.test(digits) || /^(?:84|0)\d{8,10}$/.test(digits)
    const model = /^[1-9]\d{11,24}$/.test(digits) && !looksPhone ? t : null
    inc('candidate')
    if (got !== model) F.add('engine.candidate_model', 'phoneReuseUidCandidate differs from model (12–25 digits, no leading 0, optional _0, not phone-shaped)', { input: v, got, model })
    if (got && /^0/.test(got)) F.add('engine.candidate_leading_zero', 'a 12–25 digit value with a leading 0 is accepted as a UID candidate (real Zalo UIDs never start with 0); it costs a belongs check per data', { input: v })
  }

  for (const v of [Number('4213006823217895530'), 4213006823217895, null, undefined, ['4213006823217895530'], { uid: '4213006823217895530' }, true]) {
    if (E.phoneReuseUidCandidate(v) !== null) F.add('engine.candidate_non_string', 'a non-string UID is accepted as a candidate', { input: show(v) })
  }

  // ---- 2b. parsePhoneReuseUidSetting / phoneReuseUidEnabledFor ------------------------------------------------------
  const junkValues = [null, undefined, '', 'x', '{"mode":"all"}', '{"mode":"orgs","organizationIds":[5]}', { mode: 'all' }, { mode: 'ALL' }, { mode: 'orgs' },
    { mode: 'orgs', organizationIds: [] }, { mode: 'orgs', organizationIds: [5, '6', -1, 0, 1.5, 'x', 2 ** 60, true, null, '7 '] }, { mode: 'off' }, [], ['all'], 5, true,
    '{"mode":"orgs","organizationIds":"5"}', { mode: 'orgs', organizationIds: { 0: 5, length: 1 } }]
  for (let i = 0; i < 2000; i++) {
    const row = r.chance(0.1) ? r.pick([null, undefined]) : { value: r.pick(junkValues), is_active: r.pick([true, false, undefined, null, 'false']), is_secret: r.pick([false, true, undefined, 'true']) }
    let s
    try { s = E.parsePhoneReuseUidSetting(row) } catch (error) { F.add('engine.setting_parse_throw', 'parsePhoneReuseUidSetting threw', { row: show(row), error: String(error) }); continue }
    inc('setting_parse')
    if (!['off', 'orgs', 'all'].includes(s.mode) || !Array.isArray(s.organizationIds)) F.add('engine.setting_shape', 'setting shape invalid', { row: show(row), s })
    if (s.mode === 'orgs' && (!s.organizationIds.length || !s.organizationIds.every(n => Number.isSafeInteger(n) && n > 0))) F.add('engine.setting_ids', 'orgs mode with bad ids', { row: show(row), s })
    if (s.organizationIds.includes(1) && s.mode === 'orgs') {
      const raw = row && row.value
      if (raw && typeof raw === 'object' && Array.isArray(raw.organizationIds) && raw.organizationIds.includes(true)) F.add('engine.setting_true_is_org1', 'organizationIds:[true] enables organization 1 (Number(true) = 1)', { row: show(row) })
    }
    if (row && row.is_active === 'false' && s.mode !== 'off') F.add('engine.setting_is_active_string', 'is_active "false" (string) is treated as active', { row: show(row), s })
    // Strict model: on only for is_active === true and is_secret === false; ids only safe positive numbers or ^[1-9][0-9]{0,15}$ strings.
    const model = settingModel(row)
    if (show(model) !== show({ mode: s.mode, organizationIds: [...s.organizationIds] })) F.add('engine.setting_model', 'parsePhoneReuseUidSetting differs from the strict model', { row: show(row), got: s, model })
    for (const org of [5, 6, 7, null, undefined, 0, '5', NaN]) {
      const on = E.phoneReuseUidEnabledFor(s, org)
      if (s.mode === 'off' && on) F.add('engine.setting_off_on', 'off but enabled', { s, org })
      if (s.mode === 'orgs' && on && !s.organizationIds.includes(Number(org))) F.add('engine.setting_orgs_leak', 'orgs mode enables an org not listed', { s, org })
    }
  }

  // ---- 2c. The step sequence with random port behaviour --------------------------------------------------------------
  const N = opts.engineCases ?? 2500
  for (let i = 0; i < N; i++) {
    const c = genCase(r)
    const log = []
    const port = makePort(c, log)
    const extra = r.chance(0.3) ? { enableAddFriend: true, friendRequestMessage: 'Kết bạn nhé' } : {}
    let steps
    try { steps = E.buildZaloMessagePhoneSteps(campaign(extra), port) } catch (error) { F.add('engine.build_throw', 'buildZaloMessagePhoneSteps threw', { error: String(error) }); continue }
    const hasGate = steps.some(s => s.key === 'reuse_uid')
    const expectGate = typeof port.phoneReuseUidEnabled === 'function' && typeof port.uidBelongsToAccount === 'function' && typeof port.ownZaloUid === 'function'
    if (hasGate !== expectGate) F.add('engine.gate_presence', 'reuse gate present iff all three port functions exist', { hasGate, expectGate })
    const target = { id: 101, name: 'Lan', phone: c.phone, uid: c.dataUid }
    const actions = {}
    if (c.claimLookup) actions.zalo_find_phone_user = c.claimLookup
    if (c.claimMessage) actions.zalo_message_stranger = c.claimMessage
    let res
    try { res = await runSteps(steps, target, actions, c.abort) } catch (error) {
      if (!c.abort) F.add('engine.run_throw', 'step loop threw outside of an abort', { case: show(c), error: String(error) })
      inc('aborted_throw')
      continue
    }
    inc(res.state.phoneResolvedByUid ? 'resolved_by_uid' : 'not_resolved')
    const cand = E.phoneReuseUidCandidate(c.dataUid)
    const settingVal = c.settingBeh.kind === 'value' ? c.settingBeh.value : undefined
    const belongsVal = c.belongsBeh.kind === 'value' ? c.belongsBeh.value : undefined
    const ownVal = c.ownBeh.kind === 'value' ? c.ownBeh.value : undefined
    const profileOk = c.profileBeh.kind === 'value' && c.profileBeh.value === 'same' // the only kind with uid = data UID and a globalId
    const sends = log.filter(x => x[0] === 'send' || x[0] === 'friend')
    // I1: the gate never produces an outcome / history row.
    const gateReport = res.reports.find(x => x.key === 'reuse_uid')
    if (gateReport) {
      // An abort during the gate rethrows like an abort during the lookup: a failed outcome that ends the data, nothing after it.
      const abortShape = res.aborted && gateReport.ok === false && typeof gateReport.thrown === 'string' && res.reports[res.reports.length - 1] === gateReport
      if (!abortShape) F.add('engine.gate_reported', 'reuse_uid gate produced an outcome (would write a history row / close the data)', { case: show(c), reports: show(res.reports) })
      else inc('gate_abort')
    }
    if (res.aborted) {
      const last = res.reports[res.reports.length - 1]
      if (last && last.ok === false && last.thrown && !['reuse_uid', 'lookup'].includes(last.key) && !log.some(x => x[0] === 'send' || x[0] === 'friend')) inc('abort_other_step')
    }
    if (res.state.phoneResolvedByUid) {
      // I2: resolution only when every condition was proven.
      const why = []
      if (!cand) why.push('candidate')
      if (!String(c.phone ?? '').trim()) why.push('phone')
      if (settingVal !== true) why.push(`setting=${show(settingVal)}`)
      if (belongsVal !== true) why.push(`belongs=${show(belongsVal)}`)
      if (!profileOk) why.push('profile')
      if (c.ownBeh.kind !== 'value') why.push(`own=${c.ownBeh.kind}`)
      else if (typeof ownVal !== 'string' || !/^[1-9][0-9]{4,29}$/.test(ownVal.trim().replace(/_0$/, ''))) why.push('own_invalid')
      else if (E.sameZaloUid(ownVal, String(cand))) why.push('own_uid')
      const keyWhy = why.filter(w => !w.startsWith('own='))
      if (keyWhy.length) F.add('engine.resolved_without_proof', 'data resolved by UID although a condition was not proven', { why: keyWhy, case: show(c) })
      else if (why.length) F.add(`engine.resolved_own_unknown.${c.ownBeh.kind}`, 'data resolved by UID although the "not the sender itself" check could not run (ownZaloUid missing / threw / hung); the doc says any error → normal lookup', { case: show({ dataUid: c.dataUid, own: c.ownBeh }) })
      if (c.ownBeh.kind === 'value' && (ownVal === null || ownVal === '' || ownVal === 12345)) F.add('engine.resolved_own_empty', 'resolved while ownZaloUid returned an empty / junk value (cannot exclude the sender itself)', { own: ownVal })
      if (log.some(x => x[0] === 'findUser')) F.add('engine.lookup_after_resolve', 'Tìm SĐT still called after UID resolution', { case: show(c) })
      // I3: send target = data UID.
      for (const s of sends) if (s[1] !== cand) F.add('engine.wrong_send_target', 'send went to a UID other than the data UID after UID resolution', { sent: s[1], dataUid: c.dataUid })
      // I5: profile of another user accepted.
      if (c.profileBeh.value === 'other') F.add('engine.profile_uid_mismatch', 'getUserProfile returned a different user (profile.uid ≠ data UID) and the gate still resolved: opt-out / send exclusion use that other user\'s globalId while the message goes to the data UID', { dataUid: c.dataUid, profileUid: '4999999999999999999' })
      if (['junk_string', 'junk_number', 'empty_obj', 'uid_null', 'no_global', 'blank_global', 'numeric_uid'].includes(c.profileBeh.value)) F.add(`engine.profile_junk_accepted.${c.profileBeh.value}`, 'gate resolved with a junk profile (no uid / not an object): opt-out by globalId is silently skipped', { profile: c.profileBeh.value })
    } else {
      // Not resolved: normal lookup unless claim skipped / is waiting.
      const lookupExpected = !c.claimLookup && !c.abort
      if (lookupExpected && !log.some(x => x[0] === 'findUser') && !(res.reports[0] && res.reports[0].key === 'lookup')) {
        F.add('engine.no_fallback', 'gate did not resolve but Tìm SĐT did not run (data lost?)', { case: show(c), reports: show(res.reports) })
      }
      for (const s of sends) if (c.findBeh.kind === 'value' && c.findBeh.value === 'found' && s[1] !== '9999000000000000999') F.add('engine.fallback_wrong_target', 'after fallback, send went to a UID that is not the looked-up UID', { sent: s[1], case: show(c) })
    }
    // I4: every send is preceded by an opt-out check, and never happens when opted out / check unavailable-closed.
    if (sends.length) {
      const firstSend = log.findIndex(x => x[0] === 'send' || x[0] === 'friend')
      const optIdx = log.findIndex(x => x[0] === 'optOut')
      if (optIdx < 0 && String(c.phone || '').trim()) F.add('engine.send_without_optout', 'send without an opt-out check', { case: show(c) })
      if (optIdx > firstSend) F.add('engine.optout_after_send', 'opt-out checked after send', { case: show(c) })
      if (optIdx >= 0 && c.optBeh.kind === 'value' && c.optBeh.value === true) F.add('engine.send_when_opted_out', 'send although isOptedOut returned true', { case: show(c) })
      if (optIdx < 0 && !String(c.phone || '').trim()) F.add('engine.no_optout_identity', 'resolved by UID with no phone and no usable profile globalId: message sent without any opt-out check (isOptedOut never called)', { case: show(c) })
    }
    // Hang must not stall forever (bounded by TIMEOUT_MS per question; the loop finished, so fine) – record timing class.
    if ([c.settingBeh, c.belongsBeh, c.ownBeh].some(b => b.kind === 'hang')) inc('with_hang')
  }

  // ---- 2d. Desktop setting cache (campaignPhoneReuseUidSetting.ts) ---------------------------------------------------
  {
    let nowMs = 0
    const reads = []
    globalThis.__chfz = { now: () => nowMs, behaviour: () => ({ kind: 'ok', rows: [] }), reads }
    const stubs = {
      '../data/supabaseClient': `module.exports.getSupabaseClient = () => ({ from: (t) => { const q = { _t: t,
        select() { return q }, eq(k, v) { q.k = v; return q }, abortSignal(s) { q.s = s; return q },
        then(res, rej) { const b = globalThis.__chfz.behaviour(); globalThis.__chfz.reads.push(q.k);
          if (b.kind === 'throw') return Promise.reject(new Error('boom')).then(res, rej)
          if (b.kind === 'hang') return new Promise((resolve, reject) => { q.s && q.s.addEventListener('abort', () => reject(new Error('aborted'))) }).then(res, rej)
          return Promise.resolve(b.kind === 'error' ? { data: null, error: { message: 'x' } } : { data: b.rows, error: null }).then(res, rej) } }; return q } })`,
      '../../shared/monotonicNow': 'module.exports.monotonicNow = () => globalThis.__chfz.now()',
    }
    const S = await bundle(path.join(ROOT, 'src/main/services/campaignPhoneReuseUidSetting.ts'), 'phoneReuseSetting', stubs)
    const origWarn = console.warn
    console.warn = () => {}
    try {
      for (let i = 0; i < 400; i++) {
        S.setPhoneReuseUidSettingForTest(null)
        reads.length = 0
        nowMs = r.int(0, 1e6)
        const rowsFor = () => r.pick([[], [{ key: 'campaign.phone_reuse_uid', value: '{"mode":"all"}', is_active: true }],
          [{ value: { mode: 'orgs', organizationIds: [5] }, is_active: true }], [{ value: 'bad' }], null, 'junk'])
        const seq = []
        let prev = null // last successfully applied setting
        for (let k = 0; k < 8; k++) {
          const b = r.pick([{ kind: 'ok', rows: rowsFor() }, { kind: 'ok', rows: rowsFor() }, { kind: 'throw' }, { kind: 'error' }])
          globalThis.__chfz.behaviour = () => b
          const advance = r.pick([0, 1000, 59_999, 60_000, 61_000, 3_600_000])
          nowMs += advance
          const org = r.pick([5, 6, null])
          const before = reads.length
          // concurrency: two parallel asks should share one read
          const [a1, a2] = await Promise.all([S.isPhoneReuseUidEnabled(org), S.isPhoneReuseUidEnabled(org)])
          if (a1 !== a2) F.add('desktop.setting_parallel_disagree', 'two concurrent asks disagree', { b })
          if (reads.length - before > 1) F.add('desktop.setting_parallel_reads', 'concurrent asks issued more than one read', { n: reads.length - before })
          if (reads.length > before && b.kind === 'ok') prev = E.parsePhoneReuseUidSetting(Array.isArray(b.rows) ? b.rows[0] ?? null : null)
          const expect = prev ? E.phoneReuseUidEnabledFor(prev, org) : false
          if (a1 !== expect) F.add('desktop.setting_model', 'isPhoneReuseUidEnabled differs from "last successful read (or off)" model', { b, org, got: a1, expect })
          seq.push(a1)
          inc('setting_asks')
        }
      }
      // hang: the read is bounded (5 s AbortSignal.timeout); fake clock does not move AbortSignal.timeout, so just check it settles.
      S.setPhoneReuseUidSettingForTest(null)
      globalThis.__chfz.behaviour = () => ({ kind: 'hang' })
      const t0 = Date.now()
      const v = await Promise.race([S.isPhoneReuseUidEnabled(5), new Promise(res => setTimeout(() => res('still-pending'), 6500))])
      if (v === 'still-pending') F.add('desktop.setting_hang', 'setting read never settles when the DB hangs', {})
      else stats.setting_hang_ms = Date.now() - t0
    } finally {
      console.warn = origWarn
    }
  }

  // ---- 2e. isZaloUidOfAccount (desktopZaloPort.uidBelongsToAccount) ---------------------------------------------------
  {
    const queries = []
    globalThis.__chuid = { queries, behaviour: () => ({ data: [], error: null }) }
    const entry = path.join(SCRATCH, 'uidOfAccountEntry.ts')
    fs.writeFileSync(entry, `export { isZaloUidOfAccount } from ${JSON.stringify(path.join(ROOT, 'src/main/data/repositories/accountContactRepository.ts'))}\n`)
    const clientStub = `module.exports.getSupabaseClient = () => ({ from: (t) => { const q = { t, f: [],
        select() { return q }, eq(k, v) { q.f.push(['eq', k, v]); return q }, in(k, v) { q.f.push(['in', k, v]); return q }, limit(n) { q.n = n; return q },
        abortSignal(s) { q.s = s; return q }, then(res, rej) { globalThis.__chuid.queries.push(q); return Promise.resolve(globalThis.__chuid.behaviour(q)).then(res, rej) } }; return q } })`
    let U
    try {
      U = await bundle(entry, 'uidOfAccount', { '../supabaseClient': clientStub })
    } catch (error) {
      F.add('harness.uid_bundle', 'could not bundle accountContactRepository for isZaloUidOfAccount (harness limitation)', { error: String(error).slice(0, 300) })
    }
    if (U) {
      const db = new Map() // accountId -> Set(zalo_uid as stored)
      for (let i = 0; i < 600; i++) {
        const acc = r.pick([7, 8])
        const base = '42' + r.digits(17)
        const stored = r.pick([base, `${base}_0`])
        db.set(acc, new Set([...(db.get(acc) || []), stored]))
        globalThis.__chuid.behaviour = q => {
          const a = q.f.find(x => x[0] === 'eq' && x[1] === 'account_id')[2]
          const list = q.f.find(x => x[0] === 'in')[2]
          return { data: list.some(u => db.get(a)?.has(u)) ? [{ account_id: a }] : [], error: null }
        }
        const askUid = r.pick([base, `${base}_0`, ` ${base} `, `${base}_0_0`, `${base}​`, ''])
        const askAcc = r.pick([acc, acc === 7 ? 8 : 7, NaN, 0, '7'])
        let got
        try { got = await U.isZaloUidOfAccount(askAcc, askUid) } catch (error) { F.add('desktop.uid_of_account_throw', 'isZaloUidOfAccount threw on a non-error DB answer', { error: String(error) }); continue }
        inc('uid_of_account')
        const accN = Number(askAcc)
        const norm = String(askUid).trim().replace(/_0$/, '')
        const model = Number.isFinite(accN) && accN > 0 && !!norm && (db.get(accN)?.has(norm) || db.get(accN)?.has(`${norm}_0`) || false)
        if (got !== model) F.add('desktop.uid_of_account_model', 'isZaloUidOfAccount differs from model', { askAcc, askUid, got, model })
      }
      globalThis.__chuid.behaviour = () => ({ data: null, error: { message: 'boom' } })
      const thrown = await U.isZaloUidOfAccount(7, '4213006823217895530').then(() => false, () => true)
      if (!thrown) F.add('desktop.uid_of_account_error_swallowed', 'DB error does not throw (engine would treat as "not in account" – still safe)', {})
    }
  }
  return stats
}

module.exports = { run }
