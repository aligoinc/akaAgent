// PostgreSQL riêng + hộp thư mô phỏng bằng Chromium. Không vào Facebook, không cần kết nối Supabase.
'use strict'
const assert = require('node:assert/strict')
const { startCluster } = require('../fixtures/campaign-outcome-engine/pg-fixture.cjs')
const { pageHtml, ELEMENTS } = require('./v709-smoke.cjs')
const V730 = require('../../migrations/snapshots/fb-page-inbox-conversation-xpath-v730/apply-receipt.json')
const elements = new Map(ELEMENTS).set('FbPageInboxConversationResult', V730.postflight_live.element.xpath)
const V767 = require('../build-v767-sql.cjs')
const search = process.argv.includes('--v768')
// --v772: chỉ phần Chromium, chạy các ca xác minh của V767 trên khối V772 (trang giả không có địa chỉ hội thoại nên không mở lại).
// --v773: như --v772 trên khối V773. Dòng hội thoại của trang giả không ghi tên nên V773 chờ đủ 8 giây rồi mới bấm dòng duy nhất.
const rowPick = process.argv.includes('--v773')
const reopen = rowPick || process.argv.includes('--v772')
const V = search ? require('../build-v768-sql.cjs') : rowPick ? require('../build-v773-sql.cjs') : reopen ? require('../build-v772-sql.cjs') : V767
const { LIVE } = require('../build-v591-sql.cjs')

async function sqlPart() {
  const { connect, stop } = startCluster({ port: Number(process.env.V767_TEST_PORT || 55767), label: 'aka-v767-', timeoutMs: 90000 })
  const db = await connect()
  try {
    await db.query(`CREATE SCHEMA supabase_migrations;
      CREATE TABLE supabase_migrations.schema_migrations (name text);
      CREATE TABLE auto_blocks (id bigint PRIMARY KEY, name text, code text, updated_at timestamptz);
      CREATE TABLE auto_engine_block_copies (engine_block_id bigint PRIMARY KEY, source_block_id bigint);
      CREATE TABLE auto_engine_block_steps (id bigint PRIMARY KEY, block_id bigint, action_code text, commit_level int, reviewed_code_md5 text, updated_at timestamptz);
      CREATE TABLE auto_error (error_code text PRIMARY KEY, customer_title text, updated_at timestamptz, is_active boolean DEFAULT true, is_delete boolean DEFAULT false);
      CREATE TABLE auto_outcome_policies (error_code text, source text, log_template text, campaign_note_template text,
        action_code text, campaign_action_id text, runtime_target text, is_active boolean DEFAULT true, is_delete boolean DEFAULT false);
      INSERT INTO auto_engine_block_copies VALUES (2885, 2679);
      INSERT INTO auto_engine_block_steps VALUES (20,2885,'fb_message_page_inbox_customer',1,'${V.BLOCK.oldMd5}')`)
    await db.query("INSERT INTO auto_blocks VALUES (2679,'fb_send_page_inbox_message',$1),(2885,$2,$3)", [LIVE.block.code, V.BLOCK.name, V.OLD_CODE])
    const messages = [...V767.messages.map(([code, old, current]) => [code, search ? current : old, current]),
      ['err_undefined', 'Có lỗi xảy ra', 'Có lỗi xảy ra']]
    for (const [code, title] of messages) {
      await db.query('INSERT INTO auto_error VALUES ($1,$2)', [code, title])
      await db.query("INSERT INTO auto_outcome_policies VALUES ($1,'v559_fb_draft',$2,$2)", [code, title])
    }
    const verify = async applied => {
      const block = (await db.query('SELECT code, md5(code)=reviewed_code_md5 AS ok FROM auto_blocks b JOIN auto_engine_block_steps s ON b.id=s.block_id')).rows[0]
      assert.ok(block.ok)
      assert.equal(block.code, applied ? V.NEW_CODE : V.OLD_CODE)
      assert.equal((await db.query('SELECT code FROM auto_blocks WHERE id=2679')).rows[0].code, LIVE.block.code)
      const rows = (await db.query('SELECT error_code,customer_title,log_template,campaign_note_template FROM auto_error JOIN auto_outcome_policies USING(error_code) ORDER BY error_code')).rows
      assert.deepEqual(rows.map(Object.values), messages.map(m => [m[0], ...Array(3).fill(m[applied ? 2 : 1])]))
    }
    const refused = async (script, pattern) => {
      await assert.rejects(db.query(script), pattern)
      await db.query('ROLLBACK')
    }
    await verify(false)
    await refused(V.rollback, /block hoặc bước/)
    for (const [update, pattern] of [
      [`INSERT INTO supabase_migrations.schema_migrations VALUES ('migration_v${search ? 768 : 767}_other')`, /trong sổ/],
      ["UPDATE auto_blocks SET code='x' WHERE id=2885", /block hoặc bước/],
      ["UPDATE auto_blocks SET code='x' WHERE id=2679", /block hoặc bước/],
      ['UPDATE auto_engine_block_steps SET commit_level=2', /block hoặc bước/],
      ...(search ? [["UPDATE auto_engine_block_steps SET reviewed_code_md5='x'", /block hoặc bước/]] : [
        ["UPDATE auto_outcome_policies SET log_template='x' WHERE error_code='err_fb_page_inbox_wrong_conversation'", /chính sách/],
        ["UPDATE auto_error SET customer_title='x' WHERE error_code='err_fb_page_inbox_wrong_conversation'", /mã lỗi/]
      ])
    ]) {
      await refused(V.migration.replace('BEGIN;', `BEGIN; ${update};`), pattern)
      await verify(false)
    }
    await db.query(V.migration.replace(/COMMIT;\s*$/, 'ROLLBACK;'))
    await verify(false)
    await db.query(V.migration)
    await verify(true)
    await refused(V.migration, /block hoặc bước/)
    await refused(V.rollback.replace('BEGIN;', "BEGIN; UPDATE auto_blocks SET code='x' WHERE id=2885;"), /block hoặc bước/)
    if (!search) await refused(V.rollback.replace('BEGIN;', "BEGIN; UPDATE auto_outcome_policies SET log_template='x';"), /chính sách/)
    await verify(true)
    await db.query('INSERT INTO supabase_migrations.schema_migrations VALUES ($1)', [V.NAME])
    await db.query(V.rollback)
    await verify(false)
    assert.equal((await db.query('SELECT * FROM supabase_migrations.schema_migrations')).rowCount, 0)
    await refused(V.rollback, /block hoặc bước/)
    console.log('PASS PostgreSQL: giữ nguồn, chặn thay đổi và chạy lặp, chạy thử ROLLBACK, áp dụng và gỡ')
  } finally { await db.end().catch(() => {}); stop() }
}

const block = new (Object.getPrototypeOf(async function () {}).constructor)('page', 'helpers', 'vars', 'input', 'signal', 'Date', V.NEW_CODE)
async function run(pw, scenario) {
  const customer = scenario.name || 'Khách thử'
  await pw.setContent(pageHtml({ inbox: scenario.notFound ? [] : [customer], progress: true }))
  await pw.evaluate(({ name, legacy }) => {
    const list = document.querySelector('.uiScrollableAreaContent')
    if (!legacy) {
      list.className = ''
      list.dataset.pagelet = 'GenericBizInboxThreadListViewBody'
    }
    window.selections = 0
    list.addEventListener('mouseup', () => { window.selections++ })
    const wrapper = document.createElement('div')
    wrapper.dataset.pagelet = 'BizInboxDetailSectionWrapper'
    document.body.append(wrapper)
    const header = document.getElementById('header')
    wrapper.append(header.parentElement)
    wrapper.insertAdjacentHTML('beforeend', '<div role="progressbar" id="progress">...</div><div aria-busy="true" id="busy">...</div>')
    const profile = document.createElement('aside')
    profile.textContent = name
    document.body.append(profile)
    window.opens = 0
    document.getElementById('results').addEventListener('mouseup', () => { window.opens++ })
  }, { name: customer, legacy: scenario.legacy })
  const vars = { inputDataName: customer, inputDataUid: '123', pageInboxPageUid: '1', facebookStepMs: scenario.stepMs }
  const ctrl = new AbortController()
  let now = 0, start, prepared = 0, result, error
  const times = []
  const helpers = {
    element: async key => { assert.ok(elements.has(key), key); return elements.get(key) },
    sleep: async ms => {
      if (vars.pageInboxHeaderCheck && start === undefined) start = now
      now += ms
      if (now - start >= scenario.abortAt) ctrl.abort()
    },
    log: () => {},
    prepareCampaignContent: async () => { prepared++; return { content: 'Xin chào', media: [], variantIndex: 1 } }
  }
  const page = { evaluate: async (body, ...args) => {
    if (args[0]?.action === 'readText') {
      const ms = now - start
      times.push(ms)
      await pw.evaluate(({ text, busy, hidden }) => {
        const header = document.getElementById('header')
        header.textContent = text
        header.hidden = !!hidden
        document.getElementById('progress').hidden = busy !== 'progress'
        document.getElementById('busy').hidden = busy !== 'busy'
      }, { text: ms >= (scenario.readyAt ?? 0) ? customer : scenario.initial ?? '',
        busy: ms < scenario.loadedAt ? scenario.marker ?? 'progress' : null, hidden: scenario.hidden })
      if (ms >= scenario.slowAt) now += 200
      if (ms >= scenario.cancelDuringRead) ctrl.abort()
    }
    return pw.evaluate(`(async function() { var __args = ${JSON.stringify(args)}; ${body} })()`)
  } }
  try { result = await block(page, helpers, vars, {}, ctrl.signal, { now: () => now }) } catch (e) { error = e.message }
  const dom = await pw.evaluate(() => ({ sent: window.__sent, typed: window.__typed, opens: window.opens,
    selections: window.selections, search: document.getElementById('search').value }))
  const noSelection = scenario.notFound || (search && customer === 'Messenger User')
  assert.equal(dom.selections, noSelection ? 0 : 1, JSON.stringify({ scenario, result, error, dom }))
  const check = vars.pageInboxHeaderCheck
  const count = scenario.successAt ? 1 : 0
  assert.deepEqual([prepared, dom.typed.length, dom.sent.length, dom.opens, dom.search], [count, count, count, noSelection ? 0 : 1, ''],
    JSON.stringify({ scenario, result, error, dom, times }))
  if (count) {
    assert.ok(result.ok)
    assert.equal(check.elapsedMs, scenario.successAt)
    assert.equal(check.recovered, times.length > 2)
    assert.deepEqual(dom.sent, ['Xin chào'])
  } else if (scenario.error) assert.match(error || '', scenario.error)
  else {
    assert.equal(error, undefined)
    assert.equal(result.reason, noSelection ? 'not_found' : 'wrong_conversation')
    assert.equal(result.ok, undefined)
  }
  if (noSelection) assert.equal(check, undefined)
  else {
    if (reopen && check.reopen) assert.equal(check.reopen.result, 'skipped')
    assert.deepEqual(Object.keys(check).filter(key => !reopen || key !== 'reopen').sort(), ['elapsedMs', 'loading', 'reads', 'recovered', 'state'])
    assert.ok(!JSON.stringify(check).includes(customer))
    if (scenario.stopAt) assert.equal(check.elapsedMs, scenario.stopAt)
    if (scenario.times) assert.deepEqual(times, scenario.times)
    assert.ok(times.every(t => t < 15000))
  }
}

async function chromiumPart() {
  const { chromium } = require('playwright')
  const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {})
  try {
    const pw = await browser.newPage()
    const cases = [
      { successAt: 5000, times: [5000] },
      { legacy: true, successAt: 5000, times: [5000] },
      { initial: 'Tên khác', readyAt: 7000, successAt: 7000, times: [5000, 7000] },
      { initial: 'Messenger User', readyAt: 11000, successAt: 11000 },
      { readyAt: 11000, successAt: 11000 },
      { loadedAt: 13000, successAt: 13000 },
      { initial: 'Tên khác', loadedAt: 10000, marker: 'busy', readyAt: 10000, successAt: 10000 },
      { readyAt: 14950, successAt: 14950 },
      { readyAt: Infinity, initial: 'Khach thu', stopAt: 7000, times: [5000, 7000] },
      { readyAt: Infinity, initial: 'Messenger User', stopAt: 15000 },
      { name: 'Messenger User', stopAt: 15000 },
      { readyAt: Infinity, initial: 'Tên khác', loadedAt: Infinity, stopAt: 15000 },
      { readyAt: Infinity, stopAt: 15000, error: /Không xác minh được người nhận sau 15 giây/ },
      { hidden: true, stopAt: 15000, error: /Không xác minh được người nhận/ },
      { loadedAt: Infinity, marker: 'busy', stopAt: 15000, error: /Hội thoại chưa tải xong sau 15 giây/ },
      { readyAt: 14950, slowAt: 14950, stopAt: 15150, error: /Không xác minh được người nhận/ },
      { readyAt: Infinity, abortAt: 8000, times: [5000, 7000], error: /Aborted/ },
      { cancelDuringRead: 5000, times: [5000], error: /Aborted/ },
      { stepMs: 12000, times: [], stopAt: 15000, error: /Không xác minh được người nhận/ },
      { notFound: true }
    ]
    for (const scenario of cases) await run(pw, scenario)
    console.log('PASS Chromium:', cases.length, 'ca, một lần chọn, không nhập hoặc gửi khi chưa xác minh')
  } finally { await browser.close() }
}

;(async () => {
  if (!reopen) await sqlPart()
  await chromiumPart()
})().catch(error => { console.error(error); process.exitCode = 1 })
