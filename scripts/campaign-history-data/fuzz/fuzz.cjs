'use strict'
// Differential runner: node fuzz.cjs <seed> [<real-sample-dir>]  (started by round.sh with PGHOST/PGUSER set).
const path = require('path')
const fs = require('fs')
const pgDir = process.env.PG_MODULE_DIR || '/tmp/claude-0/s/121971223991/scratchpad/pgmod'
let pg
try { pg = require('pg') } catch { pg = require(path.join(pgDir, 'node_modules', 'pg')) }
const { Model, micros, normalizePhone, RESULTS } = require('./model.cjs')
const { rng, genDataset, genRequest, malformed } = require('./gen.cjs')
const { loadReal } = require('./real.cjs')

const seed = Number(process.argv[2] || 1)
const realDir = process.argv[3] || ''
const CASES = Number(process.env.CASES || 600)
const MAX_PAGES = Number(process.env.MAX_PAGES || 40)
const isFrBoolean = (process.env.ZU_IS_FR_TYPE || 'integer') === 'boolean'

const findings = new Map() // signature -> {count, examples}
let cases = 0, calls = 0
const slow = []
let ties = 0
function report(sig, kind, example) {
  if (!findings.has(sig)) findings.set(sig, { sig, kind, count: 0, examples: [] })
  const f = findings.get(sig)
  f.count++
  if (f.examples.length < 3) f.examples.push(example)
}

const short = (v) => { const s = JSON.stringify(v, (k, x) => (typeof x === 'bigint' ? x.toString() : x)); return s && s.length > 400 ? s.slice(0, 400) + '…' : s }

async function main() {
  const client = new pg.Client()
  await client.connect()
  await client.query("SET TIME ZONE 'UTC'")
  const ds = realDir ? loadReal(realDir) : genDataset(seed, Number(process.env.SCALE || 1))
  await load(client, ds)
  const literal = process.env.MODEL === 'literal'
  const model = new Model(ds, { literal, cutById: process.env.CUT === 'id' })

  // normalize_phone cross-check (model's reimplementation vs SQL)
  const phones = new Set()
  for (const d of ds.data) if (d.phone != null) phones.add(d.phone)
  for (const x of ds.details) if (x.target && x.target.phone != null && typeof x.target.phone !== 'object') phones.add(String(x.target.phone))
  const { rows: np } = await client.query('SELECT p, public.normalize_phone(p) n FROM unnest($1::text[]) p', [[...phones]])
  for (const { p, n } of np) if (normalizePhone(p) !== n) report('normalize_phone/model-vs-sql', 'harness', { p, sql: n, model: normalizePhone(p) })

  await client.query('SET ROLE service_role')
  const r = rng(seed * 104729 + 7)
  const codes = [...new Set(ds.errors.map((e) => e.public_code).filter(Boolean))]
  const main = ds.staff.reduce((best, s) => {
    const n = ds.campaigns.filter((c) => c.staff_id === s.id).length
    return n > best.n ? { s, n } : best
  }, { s: ds.staff[0], n: -1 }).s
  const staffWeights = realDir ? null : [[1, 80], [2, 6], [3, 10], [4, 4]]
  const ctx = { staffWeights, codes }

  for (let i = 0; i < CASES; i++) {
    const { staffId, orgId, req } = genRequest(r, ds, model, ctx)
    cases++
    await runCase(client, model, staffId, orgId, req, { seed, i })
  }

  // malformed requests: must succeed or raise campaign_history_*
  const acctCount = (a) => ds.campaigns.filter((c) => c.account_id === a.id && c.staff_id === main.id).length
  const acct = ds.accounts.filter((a) => a.staff_id === main.id && a.organization_id === main.organization_id && a.flatform_type === 'zalo' && a.is_delete !== true)
    .sort((x, y) => acctCount(y) - acctCount(x))[0].id
  const inMal = (c) => { const t = Date.parse(c.created_at) + 7 * 3600000; return t >= Date.parse('2026-11-20T00:00:00Z') && t < Date.parse('2026-12-15T00:00:00Z') }
  const { KINDS } = require('./model.cjs')
  const campOwn = (ds.campaigns.find((c) => c.staff_id === main.id && c.is_delete !== true && c.account_id === acct && KINDS.includes(c.action_id) && inMal(c))
    || ds.campaigns.find((c) => c.staff_id === main.id && c.is_delete !== true && c.account_id === acct) || { id: 1 }).id
  const campOther = ds.campaigns.find((c) => c.staff_id !== main.id)?.id ?? 999999
  for (const [label, req] of malformed({ acct, campOwn, campOther })) {
    cases++
    const res = await call(client, main.id, main.organization_id, req)
    if (!res.error && /^groupBy (missing|null)$/.test(label) && res.value && 'total' in res.value) {
      report(`malformed/groupBy-missing-runs-customer-view/${label}`, 'bug', { label, req: short(req), got: 'customer-view result (has total, keys are UIDs)', firstKey: res.value.rows[0] && res.value.rows[0].key })
    }
    if (res.error && !/^campaign_history_/.test(res.error.message)) {
      report(`malformed/internal-error/${res.error.code}/${label}`, 'bug', { label, staff: main.id, org: main.organization_id, req: short(req), error: `${res.error.code} ${res.error.message}` })
    }
    // sanitized-meaning checks (what normalizeCampaignHistoryRequest would have sent)
    const sanitized = { 'engagements unknown': { engagements: [] }, 'results unknown': { results: [] }, 'friend maybe': { friend: null },
      'accountIds dup': { accountIds: [acct] }, 'campaignIds dup': { campaignIds: [campOwn] } }[label]
    if (sanitized && !res.error) {
      const s = { ...req, ...sanitized }
      const exp = model.run(normalizeReq(s), main.id, main.organization_id, res.now)
      const got = res.value.rows ? res.value.rows.length : null
      const want = exp.value ? (exp.value.rows ? Math.min(exp.value.rows.length, 200) : Math.min(exp.value.customers.length, 200)) : 'error ' + exp.error
      if (got !== want) report(`malformed/sanitize/${label}`, 'bug', { label, req: short(req), dbRows: got, sanitizedRows: want })
    } else if (sanitized && res.error) {
      const exp = model.run(normalizeReq({ ...req, ...sanitized }), main.id, main.organization_id, 0n)
      if (!exp.error) report(`malformed/sanitize/${label}`, 'bug', { label, req: short(req), dbError: res.error.message, sanitizedExpected: 'rows' })
    }
  }

  // desktop role: same answer as service_role for the mapped staff
  const desk = ds.desktopUsers[0]
  const deskStaff = ds.staff.find((s) => s.id === desk[1])
  for (let i = 0; i < 15; i++) {
    let g
    do g = genRequest(r, ds, model, { ...ctx, staffWeights: [[deskStaff.id, 1]] }); while (g.orgId !== deskStaff.organization_id)
    cases++
    const a = await call(client, g.staffId, g.orgId, g.req)
    await client.query('RESET ROLE; SET ROLE aka_agent_desktop')
    await client.query("SELECT set_config('request.jwt.claims', $1, false)", [JSON.stringify({ role: 'aka_agent_desktop', sub: desk[0] })])
    const b = await call(client, g.staffId, g.orgId, g.req)
    await client.query('RESET ROLE; SET ROLE service_role')
    const strip = (x) => short(x.error ? x.error.message : x.value)
    if (strip(a) !== strip(b) && !(a.value && a.value.customers)) report('desktop-vs-service', 'bug', { req: short(g.req), service: strip(a), desktop: strip(b) })
  }

  await client.end()
  if (ties) report('customer/name-or-phone-tie (several rows share the latest lastAt; SQL orders name/phone by last_at only)', 'ambiguity', { groups: ties })
  const list = [...findings.values()].sort((a, b) => b.count - a.count)
  const out = { seed, real: realDir || null, model: process.env.MODEL || 'intent', isFr: isFrBoolean ? 'boolean' : 'integer', cases, calls, customerNameOrPhoneTies: ties,
    slowest: slow.sort((a, b) => b.ms - a.ms).slice(0, 5), findings: list }
  const outPath = process.env.FUZZ_OUT || path.join(require('os').tmpdir(), `chd-fuzz-${realDir ? 'real' : 'syn'}-${seed}.json`)
  fs.writeFileSync(outPath, JSON.stringify(out, null, 2))
  console.log(`seed ${seed} ${realDir ? 'real' : 'synthetic'} is_fr=${out.isFr} model=${out.model}: cases ${cases}, db calls ${calls}, data ${ds.data.length}, details ${ds.details.length}, campaigns ${ds.campaigns.length}`)
  console.log(`slowest: ${out.slowest.map((s) => `${s.ms}ms ${s.mode}${s.view ? '/' + s.view : ''}`).join(', ')}`)
  console.log(`customer name/phone tie groups (nondeterministic pick): ${ties}`)
  for (const f of list) console.log(`  [${f.kind}] x${f.count} ${f.sig}\n      e.g. ${short(f.examples[0])}`)
  console.log(`findings: ${list.length} signatures; details in ${outPath}`)
  process.exit(list.some((f) => f.kind !== 'ambiguity') ? 1 : 0)
}

function normalizeReq(req) {
  return { ...req, accountIds: [...new Set(req.accountIds || [])], campaignIds: [...new Set(req.campaignIds || [])] }
}

async function call(client, staffId, orgId, req) {
  calls++
  await client.query('BEGIN')
  try {
    const { rows: [{ now }] } = await client.query('SELECT now()::text AS now')
    const t0 = process.hrtime.bigint()
    const { rows } = await client.query('SELECT public.aka_agent_campaign_history_v1($1,$2,$3) r', [staffId, orgId, JSON.stringify(req)])
    const ms = Number((process.hrtime.bigint() - t0) / 1000000n)
    slow.push({ ms, mode: req.mode, view: req.groupBy, staffId, req: short(req) })
    if (slow.length > 50) { slow.sort((a, b) => b.ms - a.ms); slow.length = 10 }
    await client.query('COMMIT')
    return { value: rows[0].r, now: micros(now) }
  } catch (e) {
    await client.query('ROLLBACK')
    return { error: { code: e.code, message: e.message } }
  }
}

const eqSet = (a, b) => a.length === b.length && [...a].sort().join('|') === [...b].sort().join('|')

async function runCase(client, model, staffId, orgId, req, where) {
  const first = await call(client, staffId, orgId, req)
  const exp = model.run(req, staffId, orgId, first.now ?? 0n)
  const ex = { seed: where.seed, case: where.i, staff: staffId, org: orgId, req: short(req) }
  const view = req.groupBy === 'customer' ? 'customer' : 'data'
  if (exp.error || first.error) {
    if (first.error && !/^campaign_history_/.test(first.error.message)) return report(`${req.mode}/${view}/internal-error/${first.error.code}/${first.error.message.slice(0, 60)}`, 'bug', { ...ex, error: first.error.message })
    if (exp.error !== (first.error && first.error.message)) {
      return report(`${req.mode}/${view}/error-mismatch/${exp.error || 'ok'}->${first.error ? first.error.message : 'ok'}`,
        classifyErr(exp.error, first.error), { ...ex, expected: exp.error || 'ok', actual: first.error ? first.error.message : 'ok' })
    }
    return
  }
  const v = exp.value
  if (req.mode === 'catalog') return checkCatalog(first.value, v, ex)
  if (req.mode === 'summary') return checkSummary(first.value, v, ex)
  if (view === 'data') return checkDataRows(client, staffId, orgId, req, first, v, ex)
  return checkCustomer(client, staffId, orgId, req, first, v, ex)
}

function classifyErr(expected, actual) {
  return 'bug'
}

function checkCatalog(got, exp, ex) {
  if (got.campaignTotal !== exp.campaignTotal) report('catalog/campaignTotal', 'bug', { ...ex, expected: exp.campaignTotal, actual: got.campaignTotal })
  const gAcc = JSON.stringify(got.accounts), eAcc = JSON.stringify(exp.accounts)
  if (gAcc !== eAcc) report('catalog/accounts', 'bug', { ...ex, expected: eAcc.slice(0, 300), actual: gAcc.slice(0, 300) })
  const gi = got.campaigns.map((c) => c.id), ei = exp.campaigns.map((c) => c.id)
  if (gi.join(',') !== ei.join(',')) return report('catalog/campaign-list', 'bug', { ...ex, expectedFirst: ei.slice(0, 8), actualFirst: gi.slice(0, 8), expectedLen: ei.length, actualLen: gi.length })
  got.campaigns.forEach((c, k) => {
    const e = exp.campaigns[k]
    for (const f of ['name', 'accountId', 'kind', 'size', 'deleted']) if (c[f] !== e[f]) report(`catalog/campaign.${f}`, 'bug', { ...ex, id: c.id, expected: e[f], actual: c[f] })
    if (micros(c.createdAt) !== e.createdAtMicros) report('catalog/campaign.createdAt', 'bug', { ...ex, id: c.id, actual: c.createdAt })
  })
}

function checkSummary(got, exp, ex) {
  if (got.total !== exp.total) report('summary/total', 'bug', { ...ex, expected: exp.total, actual: got.total })
  if (got.campaigns !== exp.campaigns) report('summary/campaigns', 'bug', { ...ex, expected: exp.campaigns, actual: got.campaigns })
  for (const k of RESULTS) if ((got.results || {})[k] !== exp.results[k]) report(`summary/results.${k}`, 'bug', { ...ex, expected: exp.results, actual: got.results })
  const gm = new Map((got.codes || []).map((c) => [c.code, c]))
  if (gm.size !== exp.codes.length) report('summary/codes.set', 'bug', { ...ex, expected: exp.codes.map((c) => c.code), actual: [...gm.keys()] })
  for (const e of exp.codes) {
    const g = gm.get(e.code)
    if (!g) continue
    if (g.count !== e.count) report('summary/codes.count', 'bug', { ...ex, code: e.code, expected: e.count, actual: g.count })
    if (!e.titles.has(g.title)) report('summary/codes.title', 'bug', { ...ex, code: e.code, expected: [...e.titles], actual: g.title })
    else if (e.titles.size > 1) report('summary/codes.title-merged (one public code, several titles; SQL shows max())', 'ambiguity', { ...ex, code: e.code, titles: [...e.titles], shown: g.title })
  }
  for (let k = 1; k < (got.codes || []).length; k++) if (got.codes[k - 1].count < got.codes[k].count) report('summary/codes.order', 'bug', { ...ex })
}

function cmpRow(g, e, ex, prefix) {
  const fields = ['dataId', 'campaignId', 'campaignName', 'campaignKind', 'accountId', 'name', 'phone', 'uid', 'dataStatus', 'result', 'code', 'codeTitle']
  for (const f of fields) if (g[f] !== e[f]) report(`${prefix}/row.${f}`, fieldKind(f, g, e), { ...ex, dataId: e.dataId, expected: e[f], actual: g[f] })
  if (String(g.key) !== String(e.dataId)) report(`${prefix}/row.key`, 'bug', { ...ex, dataId: e.dataId, actual: g.key })
  const gl = g.lastAt == null ? null : micros(g.lastAt)
  if (gl !== e.lastAtMicros) report(`${prefix}/row.lastAt`, 'bug', { ...ex, dataId: e.dataId, expected: String(e.lastAtMicros), actual: g.lastAt })
  if (!eqSet(g.engagement || [], e.eng)) report(`${prefix}/row.engagement`, 'bug', { ...ex, dataId: e.dataId, expected: e.eng, actual: g.engagement })
}

// Fields where the model encodes an AMBIG reading (whitespace / garbage handling) are tagged so the report separates them.
function fieldKind(f, g, e) {
  if (['name', 'phone', 'uid'].includes(f)) return 'ambiguity-or-bug'
  return 'bug'
}

async function checkDataRows(client, staffId, orgId, req, first, exp, ex) {
  const want = exp.rows
  if (req.mode === 'ids') {
    const rows = first.value.rows || []
    const trunc = want.length > 10000
    if (first.value.truncated !== trunc) report('ids/data/truncated', 'bug', { ...ex, expected: trunc, actual: first.value.truncated })
    return compareList(rows, want.slice(0, 10000), ex, 'ids/data')
  }
  const limit = Math.min(Math.max(req.limit ?? 200, 20), 500)
  const all = []
  let res = first, pages = 0
  for (;;) {
    const rows = res.value.rows || []
    pages++
    if (res.value.cursor != null && rows.length !== limit) report('page/data/short-page-with-cursor', 'bug', { ...ex, page: pages, len: rows.length, limit })
    all.push(...rows)
    if (res.value.cursor == null) break
    if (pages >= MAX_PAGES) break
    const next = { ...req, cursor: res.value.cursor }
    res = await call(client, staffId, orgId, next)
    if (res.error) return report(`page/data/cursor-error/${res.error.code}`, 'bug', { ...ex, cursor: next.cursor, error: res.error.message })
  }
  const complete = res.value.cursor == null
  const exp2 = complete ? want : want.slice(0, all.length)
  if (complete && all.length !== want.length) report('page/data/count', 'bug', { ...ex, expected: want.length, actual: all.length })
  if (!complete && want.length <= all.length) report('page/data/cursor-past-end', 'bug', { ...ex, expected: want.length, actual: all.length })
  const ids = new Set()
  for (const g of all) { if (ids.has(g.dataId)) report('page/data/duplicate-row', 'bug', { ...ex, dataId: g.dataId }); ids.add(g.dataId) }
  compareList(all, exp2, ex, 'page/data')
}

function compareList(got, want, ex, prefix) {
  const gi = got.map((g) => g.dataId).join(','), wi = want.map((w) => w.dataId).join(',')
  if (gi !== wi) {
    const gs = new Set(got.map((g) => g.dataId)), ws = new Set(want.map((w) => w.dataId))
    const missing = want.filter((w) => !gs.has(w.dataId)).slice(0, 5).map((w) => w.dataId)
    const extra = got.filter((g) => !ws.has(g.dataId)).slice(0, 5).map((g) => g.dataId)
    return report(`${prefix}/row-set-or-order`, 'bug', { ...ex, expectedLen: want.length, actualLen: got.length, missing, extra, orderOnly: !missing.length && !extra.length })
  }
  got.forEach((g, k) => cmpRow(g, want[k], ex, prefix))
}

async function checkCustomer(client, staffId, orgId, req, first, exp, ex) {
  const want = exp.customers
  const byUid = new Map(want.map((c) => [c.uid, c]))
  const total = want.length
  if (first.value.total !== total) report(`${req.mode}/customer/total`, 'bug', { ...ex, expected: total, actual: first.value.total })
  let all = []
  if (req.mode === 'ids') {
    all = first.value.rows || []
    if (first.value.truncated !== total > 10000) report('ids/customer/truncated', 'bug', { ...ex })
    if (all.length !== Math.min(total, 10000)) report('ids/customer/count', 'bug', { ...ex, expected: total, actual: all.length })
  } else {
    const limit = Math.min(Math.max(req.limit ?? 200, 20), 500)
    let res = first, pages = 0
    for (;;) {
      const rows = res.value.rows || []
      pages++
      if (res.value.cursor != null && rows.length !== limit) report('page/customer/short-page-with-cursor', 'bug', { ...ex, page: pages })
      all.push(...rows)
      if (res.value.cursor == null || pages >= MAX_PAGES) break
      res = await call(client, staffId, orgId, { ...req, cursor: res.value.cursor })
      if (res.error) return report(`page/customer/cursor-error/${res.error.code}`, 'bug', { ...ex, error: res.error.message })
    }
    if (res.value.cursor == null && all.length !== total) report('page/customer/count', 'bug', { ...ex, expected: total, actual: all.length })
  }
  const seenU = new Set()
  let prev = null
  for (const g of all) {
    if (seenU.has(g.key)) report(`${req.mode}/customer/duplicate`, 'bug', { ...ex, uid: g.key })
    seenU.add(g.key)
    const la = g.lastAt == null ? null : micros(g.lastAt)
    if (prev !== null && ((prev === 'null' && la !== null) || (prev !== 'null' && la !== null && la > prev))) report(`${req.mode}/customer/order`, 'bug', { ...ex, uid: g.key })
    prev = la === null ? 'null' : la
    const e = byUid.get(g.key)
    if (!e) { report(`${req.mode}/customer/unexpected-customer`, 'bug', { ...ex, uid: g.key, row: short(g) }); continue }
    const L = e.latest
    for (const [f, ev] of [['dataId', L.dataId], ['campaignId', L.campaignId], ['campaignName', L.campaignName], ['campaignKind', L.campaignKind],
      ['accountId', L.accountId], ['dataStatus', L.dataStatus], ['result', L.result], ['code', L.code], ['codeTitle', L.codeTitle],
      ['uid', e.uid], ['sends', e.sends], ['campaignCount', e.campaignCount], ['isFriend', e.isFriend]]) {
      if (g[f] !== ev) report(`${req.mode}/customer/${f}`, f === 'isFriend' ? 'bug' : 'bug', { ...ex, uid: g.key, expected: ev, actual: g[f] })
    }
    if (!e.nameSet.has(g.name)) report(`${req.mode}/customer/name`, 'ambiguity-or-bug', { ...ex, uid: g.key, expected: [...e.nameSet], actual: g.name })
    if (!e.phoneSet.has(g.phone)) report(`${req.mode}/customer/phone`, 'ambiguity-or-bug', { ...ex, uid: g.key, expected: [...e.phoneSet], actual: g.phone })
    if (e.nameTie || e.phoneTie) ties++
    if ((g.lastAt == null ? null : micros(g.lastAt)) !== e.lastAt) report(`${req.mode}/customer/lastAt`, 'bug', { ...ex, uid: g.key })
    if (!eqSet(g.engagement || [], e.eng)) report(`${req.mode}/customer/engagement`, 'bug', { ...ex, uid: g.key, expected: e.eng, actual: g.engagement })
    if (JSON.stringify(g.dataIds) !== JSON.stringify(e.dataIds)) report(`${req.mode}/customer/dataIds`, 'bug', { ...ex, uid: g.key, expected: e.dataIds, actual: g.dataIds })
  }
  if (req.mode === 'page' && first.value.total === total && all.length === total) {
    for (const c of want) if (!seenU.has(c.uid)) report('page/customer/missing', 'bug', { ...ex, uid: c.uid })
  }
}

async function load(client, ds) {
  const ins = async (table, cols, rows) => {
    for (let i = 0; i < rows.length; i += 2000) {
      const chunk = rows.slice(i, i + 2000)
      await client.query(`INSERT INTO ${table}(${cols.join(',')}) SELECT ${cols.join(',')} FROM jsonb_to_recordset($1::jsonb) AS t(${cols.map((c) => `${c} ${types[c] || 'text'}`).join(',')})`, [JSON.stringify(chunk)])
    }
  }
  const types = { id: 'bigint', staff_id: 'bigint', organization_id: 'bigint', account_id: 'bigint', campaign_id: 'bigint', input_data_id: 'bigint',
    campaign_detail_id: 'bigint', product_id: 'bigint', is_delete: 'boolean', is_aka_agent_enabled: 'boolean', created_at: 'timestamptz',
    date_action: 'timestamptz', seen_at: 'timestamptz', responded_at: 'timestamptz', friended_at: 'timestamptz', rejected_at: 'timestamptz',
    data: 'jsonb', is_fr: isFrBoolean ? 'boolean' : 'integer' }
  await ins('public.org_staff', ['id', 'organization_id'], ds.staff)
  await ins('public.org_organization_product', ['organization_id', 'product_id'], ds.products)
  for (const [u, s] of ds.desktopUsers) await client.query('INSERT INTO private.aka_agent_desktop_users VALUES ($1,$2)', [u, s])
  await ins('public.auto_accounts', ['id', 'staff_id', 'organization_id', 'flatform_type', 'name', 'is_delete', 'is_aka_agent_enabled'], ds.accounts)
  await ins('public.auto_campaigns', ['id', 'staff_id', 'organization_id', 'account_id', 'action_id', 'created_at', 'name', 'status', 'is_delete'], ds.campaigns)
  await ins('public.auto_campaign_input_data', ['id', 'campaign_id', 'name', 'phone', 'uid', 'status', 'date_action', 'is_delete'], ds.data)
  const det = ds.details.map((x) => {
    let data
    if (x.dataShape === 'null') { data = null; x.target = undefined }
    else if (x.dataShape === 'array') { data = [x.target ?? null]; x.target = undefined }
    else if (x.dataShape === 'scalar') { data = 'x'; x.target = undefined }
    else data = x.target === undefined ? {} : { target: x.target, other: 1 }
    return { ...x, data }
  })
  await ins('public.auto_campaign_details', ['id', 'campaign_id', 'account_id', 'input_data_id', 'action_code', 'created_at', 'status', 'report_group', 'error_code', 'data', 'is_delete'], det)
  await ins('public.auto_error', ['error_code', 'error_name', 'error_class', 'public_code', 'customer_title'], ds.errors)
  await ins('public.auto_campaign_detail_zalo_engagement', ['campaign_detail_id', 'seen_at', 'responded_at', 'friended_at', 'rejected_at'], ds.engagement)
  const zu = ds.zalo_users.map((z) => ({ ...z, is_fr: isFrBoolean ? (z.is_fr == null ? null : z.is_fr === 1 || z.is_fr === true) : (z.is_fr === true ? 1 : z.is_fr === false ? 0 : z.is_fr) }))
  await ins('public.zalo_users', ['account_id', 'zalo_uid', 'is_fr'], zu)
  await client.query('ANALYZE')
}

main().catch((e) => { console.error(e); process.exit(2) })
