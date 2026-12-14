// Real-Electron part of the UI fuzz: the real campaign forms (create / Agent / "Thêm data") open the picker through their
// entry buttons, a few random actions run on the picker, then the data the form actually saves is checked end to end.
// Called from round.cjs (--platform electron). Needs ELECTRON_DISABLE_SANDBOX=1 xvfb-run -a in the cloud container.
const { writeFileSync } = require('node:fs')
const { join, resolve } = require('node:path')
const { _electron } = require('playwright')
const B = require('./fake-backend.cjs')
const A = require('./adapters.cjs')
const R = require('./round.cjs')

const sleep = ms => new Promise(r => setTimeout(r, ms))
const digits = s => { const m = String(s || '').match(/[\d.]+/g); return m ? Number(m.join('').replace(/\./g, '')) : null }

const SCENARIOS = [
  { kind: 'form', target: 'zalo_message_phone', accounts: [11], open: 'other' },
  { kind: 'form', target: 'zalo_message_phone', accounts: [11, 22], open: 'other' },
  { kind: 'form', target: 'zalo_message_friend', accounts: [11], open: 'history' },
  { kind: 'form', target: 'zalo_message_remarketing_customer', accounts: [11], open: 'remarketing' },
  { kind: 'agent', target: 'zalo_message_phone', accounts: [11], open: 'other' },
  { kind: 'adddata', target: 'zalo_message_phone', accounts: [11], open: 'history' },
  { kind: 'adddata', target: 'zalo_message_remarketing_customer', accounts: [22], open: 'remarketing' },
]

async function runElectron(dir, seed, findings, { SHOTS, STEPS }) {
  writeFileSync(join(dir, 'main.cjs'), `const { app, BrowserWindow } = require('electron'); app.whenReady().then(() => {
    const win = new BrowserWindow({ show: true, width: 1500, height: 1000, webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false } });
    win.webContents.session.webRequest.onBeforeRequest((details, callback) => callback({ cancel: /^https?:/.test(details.url) }));
    win.loadFile(${JSON.stringify(join(dir, 'electron.html'))});
  });`)
  const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE
  const app = await _electron.launch({ executablePath: require('electron'), args: [join(dir, 'main.cjs')], cwd: resolve(__dirname, '../../..'), env })
  const page = await app.firstWindow()
  page.setDefaultTimeout(8000)
  page.on('pageerror', e => page.evaluate(m => window.__fuzzErrors.push(`pageerror: ${m}`), String(e.message).slice(0, 400)).catch(() => {}))
  page.on('console', m => { if (m.type() === 'error' && !/Failed to load resource|net::ERR_/.test(m.text())) page.evaluate(t => window.__fuzzErrors.push(`console.error: ${t}`), m.text().slice(0, 400)).catch(() => {}) })
  await page.waitForFunction(() => window.fuzz && window.FuzzCore)
  const P = A.desktop
  const r0 = B.rng(seed * 4099 + 3)
  try {
    for (let i = 0; i < SCENARIOS.length; i++) {
      const sc = SCENARIOS[i]
      const now = Date.now()
      const datasetSeed = seed * 100 + 50 + i
      const shape = r0.pick(['normal', 'normal', 'tiny'])
      const backend = B.createBackend(B.buildDataset(datasetSeed, { shape, now }))
      // pre-existing data in the form: a few rows of the dataset (to check they are not added twice)
      const preKey = x => (sc.target === 'zalo_message_phone' ? B.oraclePhone(x.phone) : x.uid.trim())
      const preSeen = new Set()
      const pre = backend.dataset.rows.filter(x => { const k = preKey(x); if (!k || preSeen.has(k)) return false; preSeen.add(k); return true }).slice(0, 4)
      const rows = pre.map(x => ({ name: x.name, phone: sc.target === 'zalo_message_phone' ? B.oraclePhone(x.phone) : x.phone, uid: sc.target === 'zalo_message_phone' ? '' : x.uid.trim(), status: 'chờ xử lý' }))
      const ctx = R.makeCtx(page, P, 'electron', seed, i, findings)
      Object.assign(ctx, { target: sc.target, accounts: sc.accounts, backend, now, form: { phones: rows.map(x => x.phone).filter(Boolean), uids: rows.map(x => x.uid).filter(Boolean) },
        errorsSeen: 0, invalidSeen: new Set(), flagged: new Set() })
      ctx.scenarioLabel = `${sc.kind} ${sc.target} accounts=${sc.accounts} datasetSeed=${datasetSeed}`
      ctx.steps.push(`open real ${sc.kind} form: ${ctx.scenarioLabel}; pre-existing rows ${rows.length}`)
      try {
        ctx.errorsSeen = await page.evaluate(() => (window.__fuzzErrors || []).length)
        await page.evaluate(v => window.fuzz.open(v), { kind: sc.kind, target: sc.target, accounts: sc.accounts, rows,
          core: { seed: datasetSeed, scenario: { shape }, now, faults: { delay: [10, 250] } } })
        // the fixture rebuilds the dataset itself from seed + shape: keep them identical
        await page.evaluate(() => 0)
        await openPicker(ctx, sc)
        await R.markAction(page); await R.settle(page)
        await R.checkAll(ctx, 'open')
        const acts = ['row', 'row', 'row', 'selectAll', 'result', 'search', 'loadMore']
        for (let s = 0; s < Math.min(STEPS, 8); s++) {
          const a = ctx.r.pick(acts)
          let did = false
          if (a === 'row') did = await R.actRow(ctx)
          else if (a === 'selectAll') did = await R.actSelectAll(ctx)
          else if (a === 'result') did = await toggle(ctx, `${P.resultsSection} label`, 'result')
          else if (a === 'search') { const t = ctx.r.chance(0.5) ? '' : ctx.r.pick(backend.dataset.rows.map(x => x.name.slice(0, 4)).filter(Boolean).concat(['zz'])); ctx.steps.push(`search ${JSON.stringify(t)}`); await P.dialog(page).getByPlaceholder('Tìm tên, SĐT, UID', { exact: true }).fill(t); did = true }
          else if (a === 'loadMore') { const b = P.dialog(page).getByRole('button', { name: 'Tải thêm', exact: true }); if (await b.count()) { ctx.steps.push('Tải thêm'); await b.click(); did = true } }
          if (!did) continue
          await R.markAction(page); await R.settle(page)
          await R.checkAll(ctx, ctx.steps[ctx.steps.length - 1])
        }
        if (!ctx.model.sel.size) { await R.actSelectAll(ctx); await R.markAction(page); await R.settle(page) }
        if (!ctx.model.sel.size) { ctx.steps.push('(nothing selectable) close'); await R.closeVia(ctx, 'x'); continue }
        await confirmAndVerify(ctx, sc, rows)
      } catch (error) {
        if (!(error instanceof R.SeqAbort)) await ctx.fail('harness_or_ui_exception', String(error && error.stack || error).slice(0, 600), { soft: true })
      }
      console.log(`  [electron seed ${seed}] scenario ${i} (${ctx.scenarioLabel}) done`)
    }
  } finally {
    await app.close()
  }
}

async function toggle(ctx, sel, what) {
  const labels = ctx.page.locator(sel)
  const n = await labels.count()
  if (!n) return false
  const i = ctx.r.int(0, n - 1)
  const input = labels.nth(i).locator('input')
  if (await input.isDisabled()) return false
  ctx.steps.push(`toggle ${what} #${i}`)
  await input.click()
  return true
}

async function openPicker(ctx, sc) {
  const { page } = ctx
  if (sc.kind === 'adddata') {
    const modal = page.locator('.modal').filter({ hasText: 'Thêm data' }).first()
    await modal.waitFor()
    const name = sc.open === 'remarketing' ? 'Chọn khách hàng cũ Zalo' : 'Từ chiến dịch cũ'
    ctx.steps.push(`AddData: click "${name}"`)
    await page.getByRole('button', { name, exact: false }).first().click()
  } else {
    const form = page.locator('.campaign-full-modal')
    await form.waitFor()
    if (sc.open === 'other') {
      ctx.steps.push('form: click "Nguồn khác" -> "Từ chiến dịch cũ"')
      await form.getByRole('button', { name: 'Nguồn khác' }).click()
      await form.getByRole('button', { name: 'Từ chiến dịch cũ', exact: true }).click()
    } else if (sc.open === 'history') {
      ctx.steps.push('form: click "Từ chiến dịch cũ"')
      await form.getByRole('button', { name: 'Từ chiến dịch cũ', exact: true }).click()
    } else {
      ctx.steps.push('form: click "Chọn khách hàng cũ Zalo"')
      await form.getByRole('button', { name: 'Chọn khách hàng cũ Zalo' }).click()
    }
  }
  await ctx.P.dialog(page).waitFor()
}

async function confirmAndVerify(ctx, sc, preRows) {
  const { page, P } = ctx
  const picked = [...ctx.model.sel.values()]
  const plan = B.oraclePlan(ctx.target, picked.map(r => ({ name: r.name, phone: r.phone, uid: r.uid, accountId: r.accountId, result: r.result })),
    ctx.accounts, ctx.form, false)
  ctx.steps.push(`click "Tiếp tục" (selected ${picked.length}, oracle will add ${plan.rows.length})`)
  await page.locator(P.footer).getByRole('button', { name: 'Tiếp tục' }).click()
  const confirm = page.locator(P.confirm)
  await confirm.waitFor()
  const text = await confirm.innerText()
  const add = digits((text.match(/Sẽ thêm: [\d.]+/) || [''])[0])
  if (add !== plan.rows.length) await ctx.fail('confirm_numbers', { shownAdd: add, expectedAdd: plan.rows.length, text: text.slice(0, 300) })
  if (!plan.rows.length) { await R.closeVia(ctx, 'x'); return }
  ctx.steps.push('click "Thêm vào chiến dịch"')
  await page.getByRole('button', { name: 'Thêm vào chiến dịch', exact: true }).click()
  await P.dialog(page).waitFor({ state: 'detached' })
  await sleep(300)
  let saved
  if (sc.kind === 'adddata') {
    const submit = page.locator('.modal').filter({ hasText: 'Thêm data' }).getByRole('button', { name: /^Thêm [\d.]+ data$/ })
    await submit.first().waitFor({ timeout: 8000 }).catch(() => {})
    if (!(await submit.count())) {
      const alerts = (await page.evaluate(() => window.fuzz.app.alerts)).map(a => a.message)
      await ctx.fail('adddata_no_submit', `no "Thêm N data" button after picking; alerts=${JSON.stringify(alerts)}`)
    }
    ctx.steps.push(`click "${await submit.innerText()}"`)
    await submit.click()
    await page.waitForFunction(() => window.fuzz.app.submitted.length > 0, null, { timeout: 8000 }).catch(() => {})
    const sub = await page.evaluate(() => window.fuzz.app.submitted)
    if (!sub.length) await ctx.fail('adddata_not_submitted', 'onSubmit not called')
    saved = sub[0].rows.map(x => ({ ...x, accountId: sc.accounts[0] }))
  } else {
    const label = /^Tạo chiến dịch$/
    const save = page.locator('.campaign-full-modal').getByRole('button', { name: label }).first()
    ctx.steps.push('click "Tạo chiến dịch"')
    await save.click()
    await page.waitForFunction(() => window.fuzz.app.calls.some(c => c.method === 'createCampaignInputDataBatch'), null, { timeout: 10000 }).catch(() => {})
    const app = await page.evaluate(() => window.fuzz.app)
    const batches = app.calls.filter(c => c.method === 'createCampaignInputDataBatch')
    if (!batches.length) {
      await ctx.fail('form_save_no_rows', `form did not write data; alerts=${JSON.stringify(app.alerts.map(a => a.message).slice(-3))} calls=${JSON.stringify(app.calls.map(c => c.method).slice(-12))}`, { soft: true })
      return
    }
    const accountOf = new Map(app.created.map(c => [c.id, c.accountId]))
    saved = batches.flatMap(c => c.args[0].map(x => ({ ...x, accountId: accountOf.get(x.campaignId) })))
  }
  // End-to-end checks on what the form really saves.
  const byPhone = sc.target === 'zalo_message_phone'
  const keyOf = x => (byPhone ? B.oraclePhone(x.phone) : String(x.uid || '').trim())
  const keys = saved.map(keyOf)
  const dup = keys.filter((k, i) => k && keys.indexOf(k) !== i)
  if (dup.length) await ctx.fail('duplicate_saved', { duplicates: [...new Set(dup)].slice(0, 5) }, { soft: true })
  const expectedKeys = new Set([...preRows.map(keyOf), ...plan.rows.map(keyOf)])
  const savedKeys = new Set(keys)
  const missing = [...expectedKeys].filter(k => !savedKeys.has(k))
  const extra = [...savedKeys].filter(k => !expectedKeys.has(k))
  if (missing.length || extra.length) await ctx.fail('saved_rows_mismatch', { missing: missing.slice(0, 5), extra: extra.slice(0, 5), saved: saved.length, expected: expectedKeys.size }, { soft: true })
  if (byPhone) {
    // UID kept only when the row ends up on the account that ran it.
    const src = new Map(plan.rows.map(x => [x.phone, x]))
    const origin = new Map(picked.map(r => [B.oraclePhone(r.phone), r]))
    for (const row of saved) {
      const p = src.get(B.oraclePhone(row.phone))
      if (!p) continue
      const o = origin.get(B.oraclePhone(row.phone))
      const want = o && o.accountId === row.accountId ? String(o.uid || '').trim() : ''
      if (String(row.uid || '') !== want) { await ctx.fail('saved_uid_rule', { phone: row.phone, savedOn: row.accountId, sourceAccount: o && o.accountId, savedUid: row.uid, expectedUid: want }, { soft: true }); break }
    }
  } else {
    for (const row of saved) if (!String(row.uid || '').trim()) { await ctx.fail('saved_without_uid', { row }, { soft: true }); break }
  }
  ctx.steps.push(`verified ${saved.length} saved rows`)
  console.log(`  [electron] ${ctx.scenarioLabel}: saved ${saved.length} rows (pre ${preRows.length} + added ${plan.rows.length}) verified`)
}

module.exports = { runElectron }
