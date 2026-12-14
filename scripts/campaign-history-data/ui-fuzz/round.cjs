// Randomized UI fuzz for the form "Lấy data từ chiến dịch cũ" (Desktop renderer + Web), real rendered UI on Chromium.
//   node scripts/campaign-history-data/ui-fuzz/round.cjs --seed 1 [--platform desktop|web|electron|all] [--sequences 8] [--steps 18]
//   WEBAPP_REPO=../akaAgentWebApp (default) ; CHD_FUZZ_SHOTS=<dir> for screenshots ; electron needs ELECTRON_DISABLE_SANDBOX=1 xvfb-run -a
// Exit code 1 when any invariant failed. Report JSON: <shots>/report-seed-<N>-<platform>.json
const { mkdtempSync, mkdirSync, writeFileSync, rmSync, existsSync } = require('node:fs')
const { join, resolve } = require('node:path')
const { tmpdir } = require('node:os')
const { chromium } = require('playwright')
const B = require('./fake-backend.cjs')
const A = require('./adapters.cjs')
const { buildAll } = require('./build.cjs')

const argv = process.argv.slice(2)
const arg = (name, def) => { const i = argv.indexOf(`--${name}`); return i >= 0 ? argv[i + 1] : def }
const SEED = Number(arg('seed', '1'))
const PLATFORM = arg('platform', 'all')
const SEQUENCES = Number(arg('sequences', '8'))
const STEPS = Number(arg('steps', '18'))
const ONLY_SEQ = arg('only-seq', null)
const WEIGHTS = Object.fromEntries(String(process.env.CHD_FUZZ_WEIGHTS || '').split(',').filter(Boolean).map(x => x.split(':')).map(([k, v]) => [k, Number(v)]))
const WEBAPP = resolve(process.env.WEBAPP_REPO || join(__dirname, '../../../../akaAgentWebApp'))
const SHOTS = process.env.CHD_FUZZ_SHOTS || '/tmp/claude-0/s/121971223991/scratchpad/campaign-history-ui-shots'
const CHROMIUM = process.env.CHD_UI_CHROMIUM || (existsSync('/opt/pw-browsers/chromium') ? '/opt/pw-browsers/chromium' : '')
mkdirSync(SHOTS, { recursive: true })

const sleep = ms => new Promise(r => setTimeout(r, ms))
const digits = s => { const m = String(s || '').match(/[\d.]+/g); return m ? Number(m.join('').replace(/\./g, '')) : null }
const qkey = req => { const { cursor, limit, mode, catalogSearch, ...rest } = req; return JSON.stringify(rest) }
const norm = s => String(s ?? '').replace(/\s+/g, ' ').trim()

class SeqAbort extends Error {}
const STATS = { sequences: 0, steps: 0, checks: 0, rowsCompared: 0, confirms: 0, selectAlls: 0, errorsInjected: 0 }

// ---------------------------------------------------------------- per-sequence context
function makeCtx(page, P, platform, seed, seqIndex, findings) {
  const r = B.rng(seed * 1000 + seqIndex * 17 + (platform === 'web' ? 5 : platform === 'electron' ? 9 : 1))
  const ctx = { page, P, platform, seed, seqIndex, r, steps: [], findings, model: { sel: new Map(), truncated: false } }
  ctx.fail = async (kind, detail, opts = {}) => {
    const shot = join(SHOTS, `fail-${platform}-s${seed}-q${seqIndex}-${ctx.steps.length}-${kind}.png`)
    try { await page.screenshot({ path: shot }) } catch { /* page gone */ }
    findings.push({ platform, seed, seq: seqIndex, step: ctx.steps.length, kind, detail, steps: [...ctx.steps], shot, scenario: ctx.scenarioLabel })
    console.log(`  FAIL [${platform} s${seed} q${seqIndex} step ${ctx.steps.length}] ${kind}: ${typeof detail === 'string' ? detail : JSON.stringify(detail).slice(0, 400)}`)
    if (!opts.soft) throw new SeqAbort(kind)
  }
  return ctx
}

const state = page => page.evaluate(() => window.fuzz.state && { log: window.fuzz.state.log, confirmed: window.fuzz.state.confirmed, closed: window.fuzz.state.closed,
  inflight: window.fuzz.state.inflight, errors: [...(window.__fuzzErrors || [])], xss: window.__xss })
const markAction = page => page.evaluate(() => { if (window.fuzz.state) window.fuzz.state.lastActionAt = Date.now() })

async function settle(page, _quiet, max = 30_000) {
  if (process.env.CHD_FUZZ_OLD_SETTLE) return settleOld(page)
  const start = Date.now()
  let prev = null
  let stable = 0
  for (;;) {
    const s = await page.evaluate(() => window.FuzzCore.probe())
    if (!s) return
    const idle = s.inflight === 0 && s.timers === 0
    stable = idle && prev !== null && s.epoch === prev ? stable + 1 : 0
    prev = s.epoch
    if (idle && stable >= 2) return
    if (Date.now() - start > max) { settle.last = s; return 'timeout' }
    await sleep(60)
  }
}
async function settleOld(page, quiet = 750, max = 25_000) {
  const start = Date.now()
  for (;;) {
    const s = await page.evaluate(() => { const st = window.fuzz.state; return st ? { inflight: st.inflight, last: Math.max(st.lastEventAt, st.lastActionAt), now: Date.now() } : null })
    if (!s) return
    if (s.inflight === 0 && s.now - s.last >= quiet) return
    if (Date.now() - start > max) return 'timeout'
    await sleep(80)
  }
}

// ---------------------------------------------------------------- model helpers
// Mirrors campaignHistorySelectable (same rule on Desktop and Web): result not disabled, valid key, same account when locked.
function selectable(ctx, row) {
  if (ctx.target !== 'zalo_message_phone' && row.result === 'no_zalo') return false
  if (ctx.target === 'zalo_message_phone') return !!B.oraclePhone(row.phone)
  const locked = ctx.accounts.length === 1 ? ctx.accounts[0] : null
  return !!B.oracleUid(row.uid) && (locked === null || row.accountId === locked)
}
// A malformed response the shared parser still accepts (row fields defaulted, extra fields dropped) counts as ok; one it rejects as an error.
function effective(e) {
  // The UI sent a request the server rejects (e.g. a number over the server cap): the UI receives an error.
  if (e && e.outcome === 'invalid_request') return 'reject'
  if (!e || e.outcome !== 'malformed') return e ? e.outcome : null
  if (e.how === 'missing_rows' && (e.mode === 'page' || e.mode === 'ids')) return 'error'
  if (e.how === 'missing_accounts' && e.mode === 'catalog') return 'error'
  if (e.how === 'missing_results' && e.mode === 'summary') return 'error'
  return 'ok'
}
const failed = e => ['error', 'reject'].includes(effective(e))

function currentView(ctx, log) {
  const pages = log.filter(e => e.mode === 'page' && (e.req || e.outcome === 'invalid_request'))
  let base = null
  for (const e of pages) if (!(e.req || e.raw).cursor) base = e
  if (!base) return null
  if (!base.req) return { base, more: [], rows: [], error: base, moreError: null, uncertain: false, req: base.raw, nextCursor: null }
  const key = qkey(base.req)
  const more = pages.filter(e => e.i > base.i && e.req && e.req.cursor && qkey(e.req) === key)
  let uncertain = false
  let rows = []
  let error = null
  const baseOutcome = effective(base)
  if (baseOutcome === 'ok') rows = ctx.backend.read(base.req).rows
  else if (baseOutcome === 'error' || baseOutcome === 'reject') error = base
  else if (base.outcome === 'cancelled' || base.outcome === 'aborted') uncertain = true
  let moreError = null
  if (error) uncertain = false
  for (const m of more) {
    const o = effective(m)
    if (o === 'ok') {
      const seen = new Set(rows.map(x => x.key))
      for (const x of ctx.backend.read(m.req).rows) if (!seen.has(x.key)) rows.push(x)
    } else if (o === 'error' || o === 'reject') moreError = m
    else if (o === 'cancelled' || o === 'aborted') uncertain = true
  }
  const nextCursor = baseOutcome === 'ok' ? (more.length ? (effective(more[more.length - 1]) === 'ok' ? ctx.backend.read(more[more.length - 1].req).cursor : null) : ctx.backend.read(base.req).cursor) : null
  return { base, more, rows, error, moreError, uncertain, req: base.req, nextCursor }
}

const lastOf = (log, mode) => { let e = null; for (const x of log) if (x.mode === mode && (x.req || x.outcome === 'invalid_request')) e = x; return e }

async function domRows(ctx) {
  return ctx.page.evaluate(sel => [...document.querySelectorAll(`${sel} tbody tr`)].map(tr => {
    const box = tr.querySelector('input[type="checkbox"]')
    return { cells: [...tr.querySelectorAll('td')].map(td => td.textContent || ''), checked: !!box?.checked, disabled: !!box?.disabled }
  }), ctx.P.table)
}
async function headerState(ctx) {
  return ctx.page.evaluate(sel => { const h = document.querySelector(`${sel} thead input`); return h ? { checked: h.checked, disabled: h.disabled } : null }, ctx.P.table)
}
const rowTuple = (row, customer) => customer
  ? { name: norm(row.name), contact: norm([row.phone, row.uid].filter(Boolean).join(' · ')) }
  : { name: norm(row.name), phone: norm(row.phone), uid: norm(row.uid) }
const domTuple = (d, customer) => customer
  ? { name: norm(d.cells[1]), contact: norm(d.cells[2]) }
  : { name: norm(d.cells[1]), phone: norm(d.cells[2]), uid: norm(d.cells[3]) }
const tupleMatch = (exp, dom, customer) => customer
  ? dom.name.startsWith(exp.name) && dom.contact === exp.contact
  : dom.name === exp.name && dom.phone === exp.phone && dom.uid === exp.uid

const isSelected = (ctx, row) => ctx.model.sel.has(row.key)
const expectedFooterCount = ctx => ctx.model.sel.size

// ---------------------------------------------------------------- invariants after settle
async function checkAll(ctx, where) {
  const { page, P } = ctx
  const st = await state(page)
  if (!st) return
  ctx.lastState = st
  if (st.errors.length > ctx.errorsSeen) {
    const fresh = st.errors.slice(ctx.errorsSeen)
    ctx.errorsSeen = st.errors.length
    await ctx.fail('uncaught_error', fresh.join(' | ').slice(0, 900))
  }
  if (st.xss) await ctx.fail('html_injection_executed', `window.__xss=${st.xss}`)
  const invalid = st.log.filter(e => e.outcome === 'invalid_request' && !ctx.invalidSeen.has(e.i))
  for (const e of invalid) { ctx.invalidSeen.add(e.i); await ctx.fail('ui_sent_invalid_request', { code: e.code, raw: e.raw }, { soft: true }) }
  const empty = st.log.find(e => e.req && e.mode !== 'catalog' && Array.isArray(e.req.results) && e.req.results.length === 0)
  if (empty && !ctx.flagged.has('empty_results')) { ctx.flagged.add('empty_results'); await ctx.fail('empty_results_sent', `${empty.mode} request with results [] (every Kết quả box unticked)`, { soft: true }) }
  const dialog = P.dialog(page)
  if (!(await dialog.count())) return
  const text = await dialog.innerText()
  if (await page.locator(P.confirm).count()) return // confirm step checked separately
  if (text.includes('Chọn một tài khoản cho chiến dịch trước.')) return
  // 1. Never stuck in loading once nothing is in flight.
  const stuck = []
  if (text.includes('Đang đọc số đếm…')) stuck.push('Đang đọc số đếm… (counts)')
  if (text.includes('Đang đọc…')) stuck.push('Đang đọc…')
  if (stuck.length) await ctx.fail('stuck_loading', `${stuck.join(', ')} still shown with 0 requests in flight; last outcomes: ${['catalog', 'summary', 'page', 'ids'].map(m => `${m}=${lastOf(st.log, m)?.outcome ?? '-'}`).join(' ')}`, { soft: true })
  // 2. Errors: latest read of a mode failed -> readable Vietnamese message must be visible.
  const alerts = await dialog.getByRole('alert').allInnerTexts()
  for (const mode of ['catalog', 'summary', 'page']) {
    const e = lastOf(st.log, mode)
    if (!e || !failed(e)) continue
    if (e.backendError && e.code === 'campaign_history_campaign' && !ctx.flagged.has('stale_campaign_ids')) {
      ctx.flagged.add('stale_campaign_ids')
      await ctx.fail('selected_campaign_outside_scope', `UI sent campaignIds ${JSON.stringify(e.req.campaignIds)} that are no longer in the account/kind/date scope -> backend error ${e.code} on every ${mode} read`, { soft: true })
    }
    const ok = alerts.some(a => /Vui lòng thử lại|đang được cập nhật|Đọc data quá lâu|không có quyền đọc/.test(a))
    if (!ok && !ctx.flagged.has(`error_hidden_${mode}`)) {
      ctx.flagged.add(`error_hidden_${mode}`)
      await ctx.fail('error_not_shown', `${mode} read failed (${e.outcome}${e.how ? ` ${e.how}` : ''} ${e.code || ''}) but no error message is visible; alerts=${JSON.stringify(alerts)}`, { soft: true })
    }
  }
  if (alerts.some(a => /campaign_history_|undefined|\[object/.test(a))) await ctx.fail('raw_error_text', alerts.join(' | '), { soft: true })
  // 3. Table rows equal the current filter's rows (no stale page / no lost page).
  const view = currentView(ctx, st.log)
  ctx.view = view
  if (!view) return
  const customer = view.req.groupBy === 'customer'
  const dom = await domRows(ctx)
  ctx.domRows = dom
  if (!view.uncertain) {
    STATS.checks++
    STATS.rowsCompared += view.rows.length
    const exp = view.rows.map(r => rowTuple(r, customer))
    const got = dom.map(d => domTuple(d, customer))
    let diff = -1
    if (exp.length !== got.length) diff = Math.min(exp.length, got.length)
    else for (let i = 0; i < exp.length; i++) if (!tupleMatch(exp[i], got[i], customer)) { diff = i; break }
    if (diff >= 0) {
      await ctx.fail('table_mismatch', { where, expectedCount: exp.length, shownCount: got.length, firstDiff: diff, expected: exp[diff], shown: got[diff],
        pageOutcome: view.base.outcome, moreOutcomes: view.more.map(m => m.outcome) })
    }
    // 4. Checkbox states follow the selection model.
    for (let i = 0; i < dom.length; i++) {
      const row = view.rows[i]
      if (dom[i].checked !== isSelected(ctx, row)) {
        await ctx.fail('row_check_state', { row: i, name: row.name, shownChecked: dom[i].checked, modelSelected: isSelected(ctx, row) })
      }
      if (dom[i].disabled !== !selectable(ctx, row)) {
        await ctx.fail('row_disabled_state', { row: i, phone: row.phone, uid: row.uid, result: row.result, shownDisabled: dom[i].disabled })
      }
    }
  }
  // 5. Header checkbox: checked <=> every enabled row checkbox is checked.
  const head = await headerState(ctx)
  const enabled = dom.filter(d => !d.disabled)
  if (head && enabled.length && head.checked !== enabled.every(d => d.checked) && !ctx.flagged.has('header_state')) {
    ctx.flagged.add('header_state')
    await ctx.fail('header_checkbox_inconsistent', { headerChecked: head.checked, rowsChecked: enabled.filter(d => d.checked).length, rows: enabled.length }, { soft: true })
  }
  // 6. Footer "Đã chọn N".
  const shown = digits(await page.locator(P.selectedText).innerText())
  if (shown !== expectedFooterCount(ctx)) await ctx.fail('selected_count', { shown, expected: expectedFooterCount(ctx) })
  // 7. Result counts equal the backend summary for the current filter (no counts at all after a failed read).
  const s = lastOf(st.log, 'summary')
  if (s && (s.req || failed(s))) {
    let truth = null
    try { truth = ctx.backend.read(s.req).results } catch { truth = null } // backend rejects the filter: nothing to compare
    const counts = await P.resultCounts(page)
    const shownCounts = counts.filter(c => c.n !== null)
    const outcome = effective(s)
    if (truth && outcome === 'ok' && shownCounts.length) {
      const bad = shownCounts.filter(c => c.n !== truth[c.result])
      if (bad.length) await ctx.fail('result_counts', { bad: bad.map(c => ({ result: c.result, shown: c.n, expected: truth[c.result] })) })
    } else if (failed(s) && shownCounts.length && !ctx.flagged.has('stale_counts')) {
      ctx.flagged.add('stale_counts')
      await ctx.fail('stale_counts_after_error', { shown: shownCounts.slice(0, 3).map(c => ({ result: c.result, shown: c.n, current: truth && truth[c.result] })) }, { soft: true })
    }
  }
}

// ---------------------------------------------------------------- actions
async function clickCheckbox(ctx, locator) {
  await locator.click({ timeout: 4000 })
}

async function actRow(ctx) {
  const dom = await domRows(ctx)
  if (!dom.length || !ctx.view || ctx.view.uncertain) return false
  const i = ctx.r.int(0, dom.length - 1)
  const row = ctx.view.rows[i]
  ctx.steps.push(`click row checkbox #${i} (${norm(row.name).slice(0, 20) || '∅'} ${row.phone || ''}/${row.uid || ''}, ${row.result})`)
  if (dom[i].disabled) return true
  const before = dom.map(d => d.checked)
  await clickCheckbox(ctx, ctx.page.locator(`${ctx.P.table} tbody tr`).nth(i).locator('input[type="checkbox"]'))
  await sleep(120)
  const after = (await domRows(ctx)).map(d => d.checked)
  const flips = after.map((v, k) => (v !== before[k] ? k : -1)).filter(k => k >= 0)
  if (flips.length !== 1 || flips[0] !== i) {
    await ctx.fail('row_click_side_effect', { clicked: i, flipped: flips.slice(0, 10), flippedCount: flips.length })
  }
  ctx.model.truncated = false
  const m = ctx.model.sel
  if (m.has(row.key)) m.delete(row.key); else m.set(row.key, row)
  return true
}

async function actHeader(ctx) {
  const head = await headerState(ctx)
  if (!head || head.disabled || !ctx.view || ctx.view.uncertain) return false
  ctx.steps.push('toggle header (page) checkbox')
  const rows = ctx.view.rows.filter(r => selectable(ctx, r))
  const m = ctx.model.sel
  const all = rows.length > 0 && rows.every(r => m.has(r.key))
  if (all) rows.forEach(r => m.delete(r.key)); else rows.forEach(r => m.set(r.key, r))
  ctx.model.truncated = false
  await ctx.page.locator(`${ctx.P.table} thead input`).click()
  return true
}

async function actLoadMore(ctx) {
  const btn = ctx.P.dialog(ctx.page).getByRole('button', { name: 'Tải thêm', exact: true })
  if (!(await btn.count()) || (await btn.isDisabled())) return false
  ctx.steps.push('click "Tải thêm"')
  await btn.click()
  return true
}

async function actSelectAll(ctx) {
  const btn = ctx.page.locator(ctx.P.footer).getByRole('button', { name: /^Chọn cả/ })
  if (!(await btn.count()) || (await btn.isDisabled())) return false
  const label = await btn.innerText()
  const n = digits(label)
  STATS.selectAlls++
  // N must be the number of rows (data view) / customers (customer view) matching the current filter.
  const st0 = await state(ctx.page)
  const view0 = currentView(ctx, st0.log)
  if (view0) {
    let expected = null
    try { expected = ctx.backend.matchCount({ ...view0.req, mode: 'ids', cursor: null }) } catch { expected = null }
    if (expected !== null && expected !== n && !ctx.flagged.has('selectall_label')) {
      ctx.flagged.add('selectall_label')
      await ctx.fail('select_all_count_mismatch', { label, labelN: n, filterMatches: expected, groupBy: view0.req.groupBy, results: view0.req.results, codes: view0.req.codes })
    }
  }
  ctx.steps.push(`click "${label}"`)
  await btn.click()
  await markAction(ctx.page)
  await settle(ctx.page)
  const st = await state(ctx.page)
  const e = lastOf(st.log, 'ids')
  if (!e || effective(e) !== 'ok') {
    ctx.lastIdsFailed = true
    if (e && failed(e)) {
      const alerts = await ctx.P.dialog(ctx.page).getByRole('alert').allInnerTexts()
      if (!alerts.length) await ctx.fail('error_not_shown', `select-all ids read failed (${e.outcome}${e.how ? ` ${e.how}` : ''} ${e.code || ''}) but no message`, { soft: true })
    }
    return true
  }
  const res = ctx.backend.read(e.req)
  const rows = res.rows.filter(r => selectable(ctx, r))
  ctx.model.sel = new Map(rows.map(r => [r.key, r]))
  ctx.model.truncated = res.truncated
  if (res.truncated && !(await ctx.P.truncatedVisible(ctx.page))) await ctx.fail('truncation_not_shown', 'ids returned truncated=true but no "Chỉ lấy 10.000 dòng" note', { soft: true })
  if (res.rows.length > rows.length && !(await ctx.page.locator(ctx.P.footer).innerText()).includes('dòng không chọn được') && !ctx.flagged.has('skip_note')) {
    ctx.flagged.add('skip_note')
    await ctx.fail('select_all_skip_not_shown', { matched: res.rows.length, selected: rows.length }, { soft: true })
  }
  return true
}

async function actClear(ctx) {
  const btn = ctx.page.locator(ctx.P.footer).getByRole('button', { name: 'Bỏ chọn', exact: true })
  if (!(await btn.count())) return false
  ctx.steps.push('click "Bỏ chọn"')
  await btn.click()
  ctx.model.sel = new Map(); ctx.model.truncated = false
  return true
}

async function toggleIn(ctx, section, what) {
  const labels = ctx.page.locator(`${section} label`)
  const n = await labels.count()
  if (!n) return false
  const i = ctx.r.int(0, n - 1)
  const input = labels.nth(i).locator('input')
  if (await input.isDisabled()) { ctx.steps.push(`(skip disabled ${what} #${i})`); return true }
  ctx.steps.push(`toggle ${what} "${norm(await labels.nth(i).innerText()).slice(0, 40)}"`)
  await input.click()
  return true
}
// Kết quả: the only ticked box must be locked (the UI never sends results: []).
async function actResult(ctx) {
  const labels = ctx.page.locator(`${ctx.P.resultsSection} label`)
  const n = await labels.count()
  if (!n) return false
  const i = ctx.r.int(0, n - 1)
  const input = labels.nth(i).locator('input')
  const states = await ctx.page.evaluate(sel => [...document.querySelectorAll(`${sel} label input`)].map(x => ({ checked: x.checked, disabled: x.disabled })), ctx.P.resultsSection)
  const ticked = states.filter(x => x.checked)
  if (states[i] && states[i].checked && ticked.length === 1) {
    ctx.steps.push(`(only ticked result #${i}: must be locked)`)
    if (!states[i].disabled && !ctx.flagged.has('last_result')) { ctx.flagged.add('last_result'); await ctx.fail('last_result_not_locked', 'the only ticked Kết quả box can be unticked', { soft: true }) }
    return true
  }
  if (await input.isDisabled()) { ctx.steps.push(`(skip disabled result #${i})`); return true }
  ctx.steps.push(`toggle result "${norm(await labels.nth(i).innerText()).slice(0, 40)}"`)
  await input.click()
  return true
}
const actEngagement = ctx => toggleIn(ctx, ctx.P.engagementSection, 'engagement')
const actCode = async ctx => (await ctx.page.locator(`${ctx.P.codesSection} label`).count()) ? toggleIn(ctx, ctx.P.codesSection, 'code') : false

async function actCampaign(ctx) {
  const items = ctx.page.locator(ctx.P.campaignItem)
  const n = await items.count()
  if (ctx.r.chance(0.2) || !n) {
    const all = ctx.page.locator(ctx.P.allCampaigns).first()
    if (!(await all.count())) return false
    ctx.steps.push('click "Mọi chiến dịch đang lọc"')
    await all.locator('input').click()
    return true
  }
  const i = ctx.r.int(0, Math.min(n, 30) - 1)
  const input = items.nth(i).locator('input')
  if (await input.isDisabled()) return false
  ctx.steps.push(`toggle campaign #${i} "${norm(await items.nth(i).innerText()).slice(0, 40)}"`)
  await input.scrollIntoViewIfNeeded()
  await input.click()
  return true
}

function searchToken(ctx) {
  const pool = ctx.backend.dataset.rows
  const r = ctx.r
  const roll = r.next()
  if (roll < 0.15) return ''
  if (roll < 0.25) return r.pick(['zzz', ' ', '%', "'", 'NGUYỄN', 'nguyễn', '<b>', '😀', '0', '84'])
  if (!pool.length) return 'x'
  const row = r.pick(pool)
  const src = r.pick([row.name, row.phone, row.uid].filter(Boolean)) || 'x'
  const a = r.int(0, Math.max(0, src.length - 3))
  return src.slice(a, a + r.int(2, 8))
}
async function actSearch(ctx) {
  const token = searchToken(ctx)
  ctx.steps.push(`type search ${JSON.stringify(token)}`)
  await ctx.P.dialog(ctx.page).getByPlaceholder('Tìm tên, SĐT, UID', { exact: true }).fill(token)
  return true
}
async function actCampaignSearch(ctx) {
  const token = ctx.r.chance(0.3) ? '' : ctx.r.pick(['Chiến', 'Tết', 'sale', '1', 'zzz', 'ĐẬM', '<b>', '😀', 'chiến dịch 2'])
  ctx.steps.push(`type campaign search ${JSON.stringify(token)}`)
  await ctx.P.dialog(ctx.page).getByPlaceholder('Tìm chiến dịch', { exact: true }).fill(token)
  return true
}
async function actDate(ctx) {
  const [from, to] = await ctx.P.dateInputs(ctx.page)
  const which = ctx.r.chance(0.5) ? 'from' : 'to'
  const day = B.vnDate(ctx.now - ctx.r.int(-3, 160) * 86_400_000)
  ctx.steps.push(`set ${which} date ${day}`)
  await (which === 'from' ? from : to).fill(day)
  return true
}
async function actMulti(ctx, which) {
  const m = await ctx.P.openMulti(ctx.page, which)
  if (!m) return false
  const n = await m.options.count()
  if (!n) { await m.close(); return false }
  const i = ctx.r.int(0, n - 1)
  ctx.steps.push(`toggle ${which} option "${norm(await m.options.nth(i).innerText()).slice(0, 30)}"`)
  await m.options.nth(i).locator('input').click()
  await m.close().catch(() => {})
  return true
}
async function actRequire(ctx) {
  const label = ctx.r.chance(0.5) ? 'Có SĐT' : 'Có UID'
  const input = ctx.P.dialog(ctx.page).locator('label', { hasText: label }).locator('input[type="checkbox"]').first()
  if (!(await input.count()) || (await input.isDisabled())) return false
  ctx.steps.push(`toggle "${label}"`)
  await input.click()
  return true
}
async function actGroupBy(ctx) {
  const d = ctx.P.dialog(ctx.page)
  const btn = d.getByRole('button', { name: ctx.r.chance(0.5) ? 'Theo khách' : 'Theo data', exact: true })
  if (!(await btn.count())) return false
  const name = await btn.innerText()
  const current = ctx.view?.req?.groupBy
  ctx.steps.push(`click "${name}"`)
  await btn.click()
  if ((name === 'Theo khách' && current !== 'customer') || (name === 'Theo data' && current === 'customer')) { ctx.model.sel = new Map(); ctx.model.truncated = false }
  return true
}
async function actCustomer(ctx) {
  const c = await ctx.P.customerInputs(ctx.page)
  if (!c) return false
  const limits = await ctx.page.evaluate(() => window.fuzz.limits || null)
  if (!limits) { await ctx.fail('harness_or_ui_exception', 'window.fuzz.limits missing in the fixture'); return false }
  const roll = ctx.r.next()
  if (roll < 0.7) {
    const days = roll < 0.35
    const max = days ? limits.maxDays : limits.maxSends
    const input = days ? c.minDays : c.maxSends
    const v = ctx.r.pick(['', '0', '1', '7', '30', String(max), String(max + 1), '99999', '-5', '2.5', '1e3', '007', 'abc', '1.000', ' 30 ngày', '1'.repeat(25)])
    const how = ctx.r.chance(0.5) ? 'fill' : 'type'
    ctx.steps.push(`${days ? 'min days' : 'max sends'} ${how} ${JSON.stringify(v)}`)
    if (how === 'fill') await input.fill(v)
    else { await input.fill(''); if (v) await input.pressSequentially(v) }
    const expected = B.expectedCustomerNumber(v, max)
    ctx.pendingCustomer = { input, field: days ? 'minDaysSinceLast' : 'maxSends', typed: v, expected, text: expected === null ? '' : String(expected) }
  } else { const v = ctx.r.pick([null, 'yes', 'no']); ctx.steps.push(`friend ${v}`); await c.setFriend(v) }
  return true
}
// After a number box changed and the form settled: the box shows the oracle value and the last read sent exactly it.
async function checkCustomerNumber(ctx) {
  const p = ctx.pendingCustomer
  ctx.pendingCustomer = null
  if (!p || !(await p.input.count())) return
  const shown = await p.input.inputValue()
  const log = await ctx.page.evaluate(() => window.fuzz.state.log.map(e => ({ mode: e.raw && e.raw.mode, groupBy: e.raw && e.raw.groupBy, minDaysSinceLast: e.raw && e.raw.minDaysSinceLast, maxSends: e.raw && e.raw.maxSends })))
  const last = [...log].reverse().find(e => (e.mode === 'page' || e.mode === 'summary') && e.groupBy === 'customer')
  const sent = last ? last[p.field] : undefined
  if (shown !== p.text || (last && (sent ?? null) !== p.expected)) {
    await ctx.fail('customer_number_mismatch', { typed: p.typed, field: p.field, expected: p.expected, shown, sent: sent === undefined ? '(no read)' : sent }, { soft: true })
  }
}

// Load more, then immediately change a filter; sample the table while it settles (stale rows must not show).
async function actLoadMoreThenFilter(ctx) {
  const btn = ctx.P.dialog(ctx.page).getByRole('button', { name: 'Tải thêm', exact: true })
  if (!(await btn.count()) || (await btn.isDisabled())) return false
  const token = searchToken(ctx) || 'a'
  ctx.steps.push(`click "Tải thêm" then immediately search ${JSON.stringify(token)} (sample table during settle)`)
  await btn.click()
  await sleep(ctx.r.int(0, 60))
  await ctx.P.dialog(ctx.page).getByPlaceholder('Tìm tên, SĐT, UID', { exact: true }).fill(token)
  await markAction(ctx.page)
  const samples = []
  const t0 = Date.now()
  while (Date.now() - t0 < 2500) {
    samples.push({ t: Date.now() - t0, rows: (await domRows(ctx)).map(d => d.cells.slice(1, 4).map(norm).join('|')) })
    await sleep(40)
  }
  await settle(ctx.page)
  const st = await state(ctx.page)
  const view = currentView(ctx, st.log)
  if (!view || view.uncertain || view.error) return true
  const allowed = new Set(ctx.backend.read({ ...view.req, mode: 'ids', cursor: null }).rows.map(r => [r.name, r.phone, r.uid].map(norm).join('|')))
  // Rows shown before the new filter's request was even sent are expected to linger briefly; flag rows of the OLD filter
  // that appear AFTER the table was emptied for the new filter (i.e., a late response re-populating it).
  let emptied = false
  for (const s of samples) {
    if (!s.rows.length) emptied = true
    if (emptied && view.req.groupBy !== 'customer') {
      const stale = s.rows.filter(x => !allowed.has(x))
      if (stale.length) {
        await ctx.fail('stale_rows_after_filter_change', { atMs: s.t, staleRows: stale.length, example: stale[0], search: token }, { soft: true })
        break
      }
    }
  }
  return true
}

async function quickFire(ctx) {
  ctx.steps.push('quick-fire: two filter changes without waiting')
  const pool = [actResult, actSearch, actEngagement, actDate, actCampaign]
  await ctx.r.pick(pool)(ctx)
  await sleep(ctx.r.int(0, 350))
  await ctx.r.pick(pool)(ctx)
  return true
}

// ---------------------------------------------------------------- confirm / close
async function actConfirm(ctx) {
  const { page, P } = ctx
  const footer = page.locator(P.footer)
  const cont = footer.getByRole('button', { name: /Tiếp tục/ })
  if (!(await cont.count()) || (await cont.isDisabled())) return false
  ctx.steps.push('click "Tiếp tục"')
  await cont.click()
  await markAction(page)
  await settle(page)
  const st = await state(page)
  const picked = [...ctx.model.sel.values()]
  ctx.pickedTruncated = ctx.model.truncated
  const confirm = page.locator(P.confirm)
  if (!(await confirm.count())) await ctx.fail('confirm_not_shown', 'confirm step did not open')
  let dropUnknown = false
  const check = async () => {
    const plan = B.oraclePlan(ctx.target, picked.map(r => ({ name: r.name, phone: r.phone, uid: r.uid, accountId: r.accountId, result: r.result })),
      ctx.accounts, { phones: ctx.form.phones, uids: ctx.form.uids }, dropUnknown)
    const text = await confirm.innerText()
    const sel = digits((text.match(/Đã chọn: [\d.]+/) || [''])[0])
    const add = digits((text.match(/Sẽ thêm: [\d.]+/) || [''])[0])
    if (sel !== plan.selected || add !== plan.rows.length) await ctx.fail('confirm_numbers', { shownSelected: sel, expectedSelected: plan.selected, shownAdd: add, expectedAdd: plan.rows.length, text: text.slice(0, 400) })
    if (/thiếu SĐT/.test(text) && picked.some(r => r.phone && !B.oraclePhone(r.phone)) && !ctx.flagged.has('missing_wording')) {
      ctx.flagged.add('missing_wording')
      await ctx.fail('confirm_wording_invalid_phone', `rows with an invalid (non-mobile) phone are counted as "thiếu SĐT": ${JSON.stringify(picked.filter(r => r.phone && !B.oraclePhone(r.phone)).slice(0, 2).map(r => r.phone))}`, { soft: true })
    }
    if (ctx.platform === 'web' && ctx.pickedTruncated && !text.includes('Chỉ lấy')) await ctx.fail('truncation_not_shown', 'Web confirm: ids truncated but no note', { soft: true })
    return plan
  }
  let plan = await check()
  const drop = confirm.getByLabel('Bỏ các data này')
  if ((await drop.count()) && ctx.r.chance(0.5)) {
    ctx.steps.push('tick "Bỏ các data này"')
    await drop.check()
    dropUnknown = true
    await sleep(100)
    plan = await check()
  }
  if (ctx.r.chance(0.15)) {
    ctx.steps.push('click "Quay lại"')
    await page.getByRole('button', { name: 'Quay lại', exact: true }).click()
    await markAction(page); await settle(page)
    return 'back'
  }
  const addBtn = page.getByRole('button', { name: 'Thêm vào chiến dịch', exact: true })
  if (plan.rows.length === 0) {
    if (!(await addBtn.isDisabled())) await ctx.fail('add_enabled_with_nothing', 'Sẽ thêm: 0 but the add button is enabled', { soft: true })
    ctx.steps.push('(nothing to add) close')
    await closeVia(ctx, 'x')
    return 'end'
  }
  STATS.confirms++
  ctx.steps.push(`click "Thêm vào chiến dịch" (expect ${plan.rows.length})`)
  await addBtn.click()
  await sleep(150)
  const after = await state(page)
  const got = after.confirmed[after.confirmed.length - 1]
  if (!got) await ctx.fail('confirm_no_callback', 'onConfirm/onAdd not called')
  const key = x => `${x.phone}|${x.uid}|${x.sourceAccountId}|${x.name}`
  const exp = plan.rows.map(key).sort()
  const act = got.map(key).sort()
  if (JSON.stringify(exp) !== JSON.stringify(act)) {
    const missing = exp.filter(x => !act.includes(x)).slice(0, 3)
    const extra = act.filter(x => !exp.includes(x)).slice(0, 3)
    await ctx.fail('confirmed_rows_mismatch', { expected: exp.length, got: act.length, missing, extra })
  }
  if (await P.dialog(page).count()) await ctx.fail('modal_not_closed_after_add', 'dialog still open after add')
  // The "form": append, and check no duplicate data ever enters it.
  const byPhoneKey = ctx.target === 'zalo_message_phone'
  const formKeyOf = v => (byPhoneKey ? B.oraclePhone(v) : String(v || '').trim())
  const prior = new Set((byPhoneKey ? ctx.form.phones : ctx.form.uids).map(formKeyOf).filter(Boolean))
  const newKeys = got.map(row => formKeyOf(byPhoneKey ? row.phone : row.uid)).filter(Boolean)
  for (const row of got) {
    if (byPhoneKey) ctx.form.phones.push(row.phone)
    else ctx.form.uids.push(row.uid)
  }
  if (new Set(newKeys).size !== newKeys.length || newKeys.some(k => prior.has(k))) await ctx.fail('duplicate_in_form', `the same ${ctx.target === 'zalo_message_phone' ? 'phone' : 'uid'} entered the form twice across picks`)
  return 'end'
}

async function closeVia(ctx, how) {
  const { page, P } = ctx
  const isOpen = async () => (await P.dialog(page).count()) > 0
  if (how === 'escape') {
    ctx.steps.push('press Escape')
    await P.dialog(page).click({ position: { x: 20, y: 10 } }).catch(() => {})
    await page.keyboard.press('Escape')
    await sleep(300)
    if (await isOpen()) {
      if (!ctx.flagged.has('escape')) { ctx.flagged.add('escape'); await ctx.fail('escape_does_not_close', 'Escape left the dialog open', { soft: true }) }
      how = 'x'
    } else return
  }
  if (how === 'footer') {
    const b = page.locator(P.footer).getByRole('button', { name: 'Đóng', exact: true })
    if (await b.count()) { ctx.steps.push('click footer "Đóng"'); await b.click() } else how = 'x'
  }
  if (how === 'x') { ctx.steps.push('click X'); await page.locator(P.closeX).click() }
  await sleep(300)
  if (await isOpen()) await ctx.fail('close_failed', `close via ${how} did not close`)
}

// ---------------------------------------------------------------- scenarios
function pickScenario(r, platform, seq) {
  const targets = [
    { target: 'zalo_message_phone', accounts: [11] },
    { target: 'zalo_message_phone', accounts: [11, 22] },
    { target: 'zalo_message_phone', accounts: [11] },
    { target: 'zalo_message_friend', accounts: [11] },
    { target: 'zalo_message_remarketing_customer', accounts: [22] },
    { target: 'zalo_message_remarketing_customer', accounts: [11] },
  ]
  const t = targets[(seq + r.int(0, 5)) % targets.length]
  const shape = r.pick(['normal', 'normal', 'normal', 'normal', 'tiny', 'zero_rows', 'empty_catalog', 'exact200', 'over200', 'big'])
  const faultRoll = r.next()
  const faults = faultRoll < 0.45 ? { delay: [10, 450] }
    : faultRoll < 0.7 ? { delay: [10, 900], errorRate: { all: 0.18 } }
      : faultRoll < 0.8 ? { delay: [5, 1200] }
        : faultRoll < 0.88 ? { delay: [10, 300], malformedRate: 0.12 }
          : faultRoll < 0.93 ? { notReady: true, delay: [10, 100] }
            : { delay: [10, 200], errorRate: { summary: 0.6, catalog: 0.4 } }
  return { ...t, shape, faults }
}

async function runSequence(page, P, platform, seed, seq, findings, forms) {
  const sr = B.rng(seed * 7777 + seq * 13 + (platform === 'web' ? 3 : 0))
  const sc = pickScenario(sr, platform, seq)
  const now = Date.now()
  const datasetSeed = seed * 100 + seq
  const backend = B.createBackend(B.buildDataset(datasetSeed, { shape: sc.shape, now }))
  const formKey = `${sc.target}:${sc.accounts.join(',')}`
  if (!forms[formKey]) {
    // Pre-existing data in the target form: a few phones / uids from the dataset.
    const rows = backend.dataset.rows
    forms[formKey] = { phones: rows.slice(0, 6).map(r => r.phone).filter(Boolean), uids: rows.slice(3, 8).map(r => r.uid).filter(Boolean) }
  }
  const ctx = makeCtx(page, P, platform, seed, seq, findings)
  Object.assign(ctx, { target: sc.target, accounts: sc.accounts, backend, now, form: forms[formKey], errorsSeen: 0, invalidSeen: new Set(), flagged: ctx.flagged || new Set() })
  ctx.flagged = forms.__flagged
  ctx.scenarioLabel = `${sc.target} accounts=${sc.accounts} shape=${sc.shape} faults=${JSON.stringify(sc.faults)}`
  const errorsBefore = (await page.evaluate(() => (window.__fuzzErrors || []).length))
  ctx.errorsSeen = errorsBefore
  forms.__lastSteps = ctx.steps
  ctx.steps.push(`mount ${ctx.scenarioLabel} datasetSeed=${datasetSeed} existing=${JSON.stringify(ctx.form).slice(0, 160)}`)
  await page.evaluate(cfg => window.fuzz.mount(cfg), { seed: datasetSeed, scenario: { shape: sc.shape }, now, faults: sc.faults, target: sc.target,
    accounts: sc.accounts, existingPhones: [...ctx.form.phones], existingUids: [...ctx.form.uids] })
  await markAction(page)
  await settle(page)
  try {
    await checkAll(ctx, 'mount')
    const acts = [
      [actRow, 14], [actHeader, 3], [actLoadMore, 4], [actSelectAll, 4], [actClear, 2], [actResult, 6], [actEngagement, 3], [actCode, 3],
      [actCampaign, 5], [actSearch, 5], [actCampaignSearch, 2], [actDate, 3], [c => actMulti(c, 'accounts'), 3], [c => actMulti(c, 'kinds'), 3],
      [actRequire, 2], [actGroupBy, 3], [actCustomer, 3], [quickFire, 3], [actLoadMoreThenFilter, 2],
    ]
    // CHD_FUZZ_WEIGHTS=actCustomer:40,actGroupBy:10 overrides weights by function name (selfcheck uses it to reach rare actions).
    for (const a of acts) if (WEIGHTS[a[0].name] !== undefined) a[1] = WEIGHTS[a[0].name]
    const total = acts.reduce((s, a) => s + a[1], 0)
    let step = 0
    while (step < STEPS) {
      step++
      if (ctx.r.chance(0.07)) {
        const res = await actConfirm(ctx)
        if (res === 'end') return
        if (res) { await checkAll(ctx, 'after-back'); continue }
      }
      let x = ctx.r.next() * total, fn = acts[0][0]
      for (const [f, w] of acts) { if ((x -= w) < 0) { fn = f; break } }
      const did = await fn(ctx)
      if (!did) continue
      // Any filter change drops the "select all" note (selection itself stays).
      if (![actRow, actHeader, actLoadMore, actSelectAll, actClear].includes(fn)) ctx.model.truncated = false
      STATS.steps++
      await markAction(page)
      const t = await settle(page)
      if (t === 'timeout') await ctx.fail('never_settles', 'not idle 30s after one action: ' + JSON.stringify(settle.last), { soft: true })
      await checkAll(ctx, ctx.steps[ctx.steps.length - 1])
      if (ctx.pendingCustomer) await checkCustomerNumber(ctx)
      if (!(await P.dialog(page).count())) return
    }
    // End of sequence: confirm (if possible) or close.
    const roll = ctx.r.next()
    if (roll < 0.6) {
      if (!ctx.model.sel.size) { await actRow(ctx); await markAction(page); await settle(page); await checkAll(ctx, 'pre-confirm') }
      const res = await actConfirm(ctx)
      if (res === 'end') return
      if (res === 'back' || res === 'stay') {
        const r2 = await actConfirm(ctx)
        if (r2 === 'end') return
      }
    }
    await closeVia(ctx, roll < 0.75 ? 'escape' : roll < 0.9 ? 'footer' : 'x')
  } catch (error) {
    if (!(error instanceof SeqAbort)) {
      await ctx.fail('harness_or_ui_exception', String(error && error.stack || error).slice(0, 600), { soft: true })
    }
    // The next mount unmounts this React root; removing the portal DOM by hand here made React throw removeChild errors.
  }
}

// ---------------------------------------------------------------- layout
async function layoutCheck(browser, dir, platformName, P, findings) {
  for (const [w, h] of [[1280, 720], [1024, 640]]) {
    const context = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 1, timezoneId: 'Asia/Ho_Chi_Minh', locale: 'vi-VN' })
    const page = await context.newPage()
    await page.goto(`file://${join(dir, `${platformName}.html`)}`)
    await page.waitForFunction(() => window.fuzz && window.FuzzCore)
    for (const target of ['zalo_message_phone', 'zalo_message_remarketing_customer']) {
      await page.evaluate(cfg => window.fuzz.mount(cfg), { seed: 4242, scenario: { shape: 'normal' }, now: Date.now(), faults: { delay: [5, 20] }, target,
        accounts: target === 'zalo_message_phone' ? [11] : [11], existingPhones: [], existingUids: [] })
      await markAction(page); await settle(page)
      const shot = join(SHOTS, `layout-${platformName}-${target === 'zalo_message_phone' ? 'phone' : 'remarketing'}-${w}x${h}.png`)
      await page.screenshot({ path: shot })
      const vis = async (locator, label) => {
        if (!(await locator.count())) return `${label}: missing`
        const box = await locator.first().boundingBox()
        if (!box) return `${label}: no box`
        const inside = box.x >= 0 && box.y >= 0 && box.x + box.width <= w + 0.5 && box.y + box.height <= h + 0.5
        const hit = await locator.first().evaluate(el => { const r = el.getBoundingClientRect(); const t = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); return !!t && (t === el || el.contains(t)) })
        return inside && hit ? null : `${label}: box=${JSON.stringify({ x: Math.round(box.x), y: Math.round(box.y), w: Math.round(box.width), h: Math.round(box.height) })} insideViewport=${inside} topmostAtCenter=${hit}`
      }
      const problems = []
      const cont = page.locator(P.footer).getByRole('button', { name: /Tiếp tục/ })
      problems.push(await vis(cont, '"Tiếp tục" button'))
      const tbl = page.locator(`${P.table} tbody tr`).first()
      if (await tbl.count()) {
        await tbl.locator('input[type="checkbox"]').click().catch(() => {})
        await sleep(150)
        if (!(await cont.isDisabled())) {
          await cont.click(); await markAction(page); await settle(page)
          const addShot = join(SHOTS, `layout-${platformName}-${target === 'zalo_message_phone' ? 'phone' : 'remarketing'}-${w}x${h}-confirm.png`)
          await page.screenshot({ path: addShot })
          problems.push(await vis(page.getByRole('button', { name: 'Thêm vào chiến dịch', exact: true }), '"Thêm vào chiến dịch" button'))
        }
      }
      const overflow = await page.evaluate(() => { const m = document.querySelector('[role="dialog"]'); if (!m) return null; const r = m.getBoundingClientRect(); return { right: r.right, bottom: r.bottom, w: innerWidth, h: innerHeight } })
      if (overflow && (overflow.right > overflow.w + 1 || overflow.bottom > overflow.h + 1)) problems.push(`dialog exceeds viewport: ${JSON.stringify(overflow)}`)
      for (const p of problems.filter(Boolean)) {
        findings.push({ platform: platformName, seed: 'layout', seq: `${w}x${h}`, step: 0, kind: 'layout_hidden_control', detail: `${target}: ${p}`, steps: [`viewport ${w}x${h}`, `mount ${target}`], shot })
        console.log(`  FAIL [${platformName} layout ${w}x${h}] ${target}: ${p}`)
      }
      await page.evaluate(() => { document.querySelector('[role="dialog"]')?.closest('.modal-overlay')?.remove() })
    }
    // Long names must not squeeze the other columns (plan item: fixed column widths + ellipsis).
    await page.evaluate(cfg => window.fuzz.mount(cfg), { seed: 4242, scenario: { shape: 'normal', longName: true }, now: Date.now(), faults: { delay: [5, 20] }, target: 'zalo_message_phone',
      accounts: [11], existingPhones: [], existingUids: [] })
    await markAction(page); await settle(page)
    const geo = await page.evaluate(sel => {
      const t = document.querySelector(sel)
      if (!t) return null
      const heads = [...t.querySelectorAll('thead th')].map(th => ({ text: (th.textContent || '').trim().slice(0, 30), w: th.getBoundingClientRect().width }))
      const rows = [...t.querySelectorAll('tbody tr')].map(tr => tr.getBoundingClientRect().height)
      const longRows = [...t.querySelectorAll('tbody tr')].filter(tr => (tr.textContent || '').includes('ĐĐĐĐĐĐĐĐĐĐ')).length
      return { heads, maxRow: rows.length ? Math.max(...rows) : 0, rows: rows.length, longRows }
    }, P.table)
    const squeeze = []
    if (!geo) squeeze.push('table missing')
    else {
      if (!geo.longRows) squeeze.push('long-name rows not rendered (harness)')
      geo.heads.forEach((h, i) => { const min = i === 0 ? 24 : 60; if (h.w < min) squeeze.push(`column ${i} "${h.text}" width ${Math.round(h.w)} < ${min}`) })
      if (geo.maxRow > 64) squeeze.push(`row height ${Math.round(geo.maxRow)} > 64`)
    }
    if (squeeze.length) {
      const shot = join(SHOTS, `layout-${platformName}-longname-${w}x${h}.png`)
      await page.screenshot({ path: shot })
      for (const p of squeeze) {
        findings.push({ platform: platformName, seed: 'layout', seq: `${w}x${h}`, step: 0, kind: 'column_squeezed', detail: p, steps: [`viewport ${w}x${h}`, 'mount zalo_message_phone longName'], shot })
        console.log(`  FAIL [${platformName} layout ${w}x${h}] column_squeezed: ${p}`)
      }
    }
    await context.close()
  }
}

// ---------------------------------------------------------------- main
async function runPlatform(browser, dir, platform, findings) {
  const P = A[platform]
  const context = await browser.newContext({ viewport: { width: 1400, height: 900 }, deviceScaleFactor: 1, acceptDownloads: true, timezoneId: 'Asia/Ho_Chi_Minh', locale: 'vi-VN' })
  await context.route(/^https?:/, route => route.abort())
  const page = await context.newPage()
  page.setDefaultTimeout(6000)
  page.on('pageerror', e => page.evaluate(m => window.__fuzzErrors.push(`pageerror: ${m}`), String(e.message).slice(0, 400)).catch(() => {}))
  page.on('console', m => {
    if (m.type() !== 'error') return
    const text = m.text()
    if (/Failed to load resource|net::ERR_/.test(text)) return
    page.evaluate(t => window.__fuzzErrors.push(`console.error: ${t}`), text.slice(0, 400)).catch(() => {})
  })
  await page.goto(`file://${join(dir, `${platform}.html`)}`)
  await page.waitForFunction(() => window.fuzz && window.FuzzCore)
  const forms = { __flagged: new Set() }
  for (let seq = 0; seq < SEQUENCES; seq++) {
    if (ONLY_SEQ !== null && String(seq) !== ONLY_SEQ) continue
    const before = findings.length
    STATS.sequences++
    await runSequence(page, P, platform, SEED, seq, findings, forms)
    STATS.errorsInjected += await page.evaluate(() => (window.fuzz.state?.log || []).filter(e => ['error', 'reject', 'malformed'].includes(e.outcome)).length)
    console.log(`  [${platform} seed ${SEED}] sequence ${seq} done (${findings.length - before} finding(s))`)
    if (process.env.CHD_FUZZ_VERBOSE) console.log(forms.__lastSteps.map(x => `      - ${x}`).join('\n'))
  }
  await context.close()
}

async function main() {
  const dir = mkdtempSync(join(tmpdir(), 'chd-ui-fuzz-'))
  const platforms = PLATFORM === 'all' ? ['desktop', 'web'] : PLATFORM === 'electron' ? [] : [PLATFORM]
  const findings = []
  try {
    await buildAll(dir, { webRepo: platforms.includes('web') ? WEBAPP : null, electron: PLATFORM === 'electron' || process.env.CHD_FUZZ_ELECTRON === '1' })
    if (platforms.length) {
      const browser = await chromium.launch(CHROMIUM ? { executablePath: CHROMIUM, args: ['--no-sandbox'] } : {})
      try {
        for (const platform of platforms) {
          console.log(`== ${platform} seed ${SEED}`)
          if (!process.env.CHD_FUZZ_NO_LAYOUT && ONLY_SEQ === null) await layoutCheck(browser, dir, platform, A[platform], findings)
          await runPlatform(browser, dir, platform, findings)
        }
      } finally { await browser.close() }
    }
    if (PLATFORM === 'electron' || process.env.CHD_FUZZ_ELECTRON === '1') {
      const { runElectron } = require('./electron-run.cjs')
      await runElectron(dir, SEED, findings, { SHOTS, STEPS })
    }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
  const report = join(SHOTS, `report-seed-${SEED}-${PLATFORM}.json`)
  writeFileSync(report, JSON.stringify(findings, null, 2))
  const kinds = {}
  for (const f of findings) kinds[`${f.platform}:${f.kind}`] = (kinds[`${f.platform}:${f.kind}`] || 0) + 1
  console.log(`\nstats ${JSON.stringify(STATS)}`)
  console.log(`\nseed ${SEED} platform ${PLATFORM}: ${findings.length} finding(s) ${JSON.stringify(kinds)}\nreport: ${report}`)
  process.exit(findings.length ? 1 : 0)
}

module.exports = { checkAll, actConfirm, actRow, actSelectAll, settle, markAction, state, makeCtx, SeqAbort, closeVia, currentView, runSequence }
if (require.main === module) main().catch(e => { console.error(e); process.exit(2) })
