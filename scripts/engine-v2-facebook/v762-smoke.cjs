#!/usr/bin/env node
// Kiểm V762 (đăng nhóm: bấm được ô đăng bài mà ô viết bài không hiện thì báo mã riêng FB59), không chạm DB thật:
//   CHAT_REPO=<akaAgentChatApi> CHROMIUM_PATH=<Chrome> LC_ALL=C node scripts/engine-v2-facebook/v762-smoke.cjs
//   V762_ONLY=code|signs|chromium|sql chạy một phần. V762_OLD_CODE=1: chạy kỳ vọng mới trên code đang chạy (phải hỏng).
// 1. Code block 2844 trong sandbox như BlockExecutor, page giả: so bản đang chạy (V711) với V762 ở mọi nhánh; chỉ nhánh "đã bấm mà ô viết bài không
//    hiện" của đăng nhóm đổi.
// 2. Dấu hiệu (errorSigns.ts thật + dòng facebook.error_signs production): câu mới ra FB59, dấu hiệu trang FB11 / FB14 vẫn xét trước, danh sách dấu
//    hiệu cũ (lượt đang mở lúc apply) vẫn ra FB40.
// 3. Chromium: chạy nguyên code block trên trang nhóm giả có URL facebook.com (hộp hiện nhanh / chậm, không hiện, trang đổi sang xác minh, nhóm chưa
//    tham gia, nhóm không có ô đăng bài), đọc chữ trên trang bằng đúng script của Desktop rồi suy ra mã cuối.
// 4. PostgreSQL 17 cục bộ: apply nguyên văn trên đúng hai thân hàm production, chính sách / tín hiệu / câu chờ / mọi quyết định khác, từ chối apply lại, gỡ.
//    Chạy thật thân report_v1 production + V762: hỏng 4 nhóm liền thì khoá đăng nhóm 3 giờ, hết giờ thử 1 nhóm, mã khác vẫn dừng như cũ.
'use strict'
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const vm = require('node:vm')
const { createPageAdapter, BASE } = require('./fb-group-fake.cjs')
const V = require('../build-v762-sql.cjs')
const V711 = require('../build-v711-sql.cjs')

const ROOT = path.resolve(__dirname, '../..')
const ONLY = process.env.V762_ONLY || ''
const NEW_CODE = process.env.V762_OLD_CODE === '1' ? V.LIVE.block.code : V.NEW_CODE
let passed = 0
let failed = 0
async function check(name, fn) {
  try { await fn(); passed++; console.log(`PASS ${name}`) } catch (error) { failed++; console.log(`FAIL ${name}: ${error.stack || error.message}`) }
}
const plain = value => JSON.parse(JSON.stringify(value))

async function loadSigns() {
  const { build } = require('esbuild')
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aka-fb-v762-'))
  const outfile = path.join(dir, 'signs.cjs')
  await build({ entryPoints: [path.join(ROOT, 'src/main/engineAdapters/facebook/errorSigns.ts')], outfile, bundle: true, platform: 'node', format: 'cjs', logLevel: 'warning' })
  const mod = require(outfile)
  fs.rmSync(dir, { recursive: true, force: true })
  return mod
}

// ---------------------------------------------------------------- 1. Code block 2844 trong sandbox
const G = 'https://www.facebook.com/groups/123456789012345'
const CHECKPOINT = 'https://www.facebook.com/checkpoint/828281030927956/?next=x'
const LOGIN = 'https://www.facebook.com/login/?next=x'

// button / dialog: 'ok' | 'timeout' | 'closed' (lỗi khác). urlAfterClick: địa chỉ trang sau khi bấm ô đăng bài.
async function runSandbox(code, { actionCode = 'fb_post_group', button = 'ok', dialog = 'ok', url = G, urlAfterClick = null, aborted = false } = {}) {
  const ops = []
  let clicked = false
  const signal = { aborted: false }
  const page = {
    getURL() { return clicked && urlAfterClick ? urlAfterClick : url },
    async waitForSelector(selector, opts = {}) {
      ops.push(['wait', selector, opts.timeout])
      const mode = selector.includes('fb_composer_dialog') ? dialog : button
      if (mode === 'ok') return true
      if (aborted) signal.aborted = true
      throw new Error(mode === 'timeout' ? `waitForSelector timeout: ${selector}` : 'Browser page is not connected')
    },
    async click(selector) { clicked = true; ops.push(['click', selector]) }
  }
  const helpers = { async element(name) { return `//*[@data-el='${name}']` }, async sleep(ms) { ops.push(['sleep', ms]) } }
  const sandbox = vm.createContext({ input: { composerActionCode: actionCode }, vars: { inputDataId: 777 }, page, helpers, signal, console, URL, URLSearchParams })
  try {
    return { output: plain(await vm.runInContext(`(async () => {\n${code}\n})()`, sandbox, { timeout: 5000 })), ops }
  } catch (error) {
    return { thrown: String(error && error.message || error), ops }
  }
}
const DIALOG_XPATH = "//*[@data-el='fb_composer_dialog']"
const NEW_RESULT = onGroup => ({
  ...(onGroup ? { ok: false, error: V.FB59.title } : {}),
  opened: false,
  actionResult: { actionCode: 'fb_post_group', statusCode: 'campaign_detail_error', errorCode: V.FB40.code, inputDataId: 777, operationState: 'not_committed',
    message: V.FB59.title, data: { error: `waitForSelector timeout: ${DIALOG_XPATH}`, selector: DIALOG_XPATH, stage: 'composer_dialog', source: 'fb_open_composer' } }
})

async function codeChecks() {
  await check('bộ sinh: file migration / bản gỡ khớp; code mới chỉ thêm một nhánh, bỏ nhánh đó ra đúng code đang chạy; bản đang chạy đúng là V711', async () => {
    const { execFileSync } = require('node:child_process')
    execFileSync(process.execPath, [require.resolve('../build-v762-sql.cjs'), '--check'], { stdio: 'pipe' })
    assert.equal(V.NEW_CODE.split(V.BRANCH).join(''), V.LIVE.block.code)
    assert.equal(V.LIVE.block.code, V711.NEW_CODE)
    assert.equal(V.BRANCH, V.BRANCH.normalize('NFC'))
    assert.ok(!V.migration.includes('\r') && !V.rollback.includes('\r'))
    assert.ok(!/V762|v762/.test(V.BRANCH), 'chú thích trong code block không ghi số migration')
  })

  await check('mọi nhánh khác ra y hệt bản đang chạy, cùng thao tác và thời gian chờ (hộp hiện; nhóm không có ô đăng bài; đăng trang cá nhân; lỗi khác; lượt bị huỷ; không phải trang nhóm)', async () => {
    const same = [
      { why: 'hộp hiện', opts: {}, output: { opened: true } },
      { why: 'nhóm không có ô đăng bài (composer_button)', opts: { button: 'timeout' } },
      { why: 'đăng trang cá nhân, hộp không hiện (FB35)', opts: { actionCode: 'fb_post_my_profile', dialog: 'timeout', url: 'https://www.facebook.com/ai.do' } },
      { why: 'đăng trang cá nhân, không có ô đăng bài', opts: { actionCode: 'fb_post_my_profile', button: 'timeout', url: 'https://www.facebook.com/ai.do' } },
      { why: 'đăng trang cá nhân, hộp hiện', opts: { actionCode: 'fb_post_my_profile', url: 'https://www.facebook.com/ai.do' }, output: { opened: true } },
      { why: 'mất kết nối trang lúc chờ hộp', opts: { dialog: 'closed' }, thrown: 'Browser page is not connected' },
      { why: 'lượt bị huỷ lúc chờ hộp', opts: { dialog: 'timeout', aborted: true }, thrown: `waitForSelector timeout: ${DIALOG_XPATH}` },
      { why: 'không phải trang nhóm (FB57)', opts: { url: 'https://www.facebook.com/' } }
    ]
    for (const c of same) {
      const now = await runSandbox(V.LIVE.block.code, c.opts)
      const next = await runSandbox(NEW_CODE, c.opts)
      assert.deepEqual(next, now, c.why)
      if (c.output) assert.deepEqual(next.output, c.output, c.why)
      if (c.thrown) assert.equal(next.thrown, c.thrown, c.why)
    }
    const button = await runSandbox(NEW_CODE, { button: 'timeout' })
    assert.deepEqual([button.output.actionResult.errorCode, button.output.actionResult.message, button.output.actionResult.data.stage, 'ok' in button.output],
      [V.FB40.code, 'Không tìm thấy ô đăng bài', 'composer_button', false])
  })

  await check('đã bấm mà ô viết bài không hiện: câu mới + ok:false; mã, trạng thái, data chi tiết và thao tác trên trang như bản đang chạy', async () => {
    const now = await runSandbox(V.LIVE.block.code, { dialog: 'timeout' })
    const next = await runSandbox(NEW_CODE, { dialog: 'timeout' })
    assert.deepEqual(next.ops, now.ops)
    assert.deepEqual(next.output, NEW_RESULT(true))
    const { message: _a, ...restNow } = now.output.actionResult
    const { message: _b, ...restNew } = next.output.actionResult
    assert.deepEqual(restNew, restNow)
  })

  await check('sau cú bấm trang chuyển sang xác minh / đăng nhập / trang khác: không trả ok:false để Desktop đổi theo trang (V607)', async () => {
    for (const urlAfterClick of [CHECKPOINT, LOGIN, 'https://www.facebook.com/', 'https://www.facebook.com/groups/feed/']) {
      const r = await runSandbox(NEW_CODE, { dialog: 'timeout', urlAfterClick })
      assert.deepEqual(r.output, NEW_RESULT(false), urlAfterClick)
    }
  })
}

// ---------------------------------------------------------------- 2. Dấu hiệu
const codeFor = (S, signsJson, { message = V.FB59.title, pageTexts = [], actionCode = 'fb_post_group', phase = 'before_send', current = V.FB40.code } = {}) =>
  S.pickFacebookErrorSign(S.parseFacebookErrorSigns(signsJson), { actionCode, phase, currentErrorCode: current }, { pageTexts, messages: [message] })?.code ?? current

async function signChecks(S) {
  await check('dấu hiệu: thêm đúng một mục ở cuối, mọi mục cũ giữ nguyên và đọc được', async () => {
    const before = JSON.parse(V.LIVE.signs.value)
    const after = JSON.parse(V.SIGNS_AFTER_JSON)
    assert.deepEqual(after.slice(0, -1), before)
    assert.deepEqual(after[after.length - 1], V.NEW_SIGN)
    assert.equal(S.parseFacebookErrorSigns(V.SIGNS_AFTER_JSON).length, after.length)
  })

  await check('câu mới ra FB59; trang có "Tham gia nhóm" vẫn FB11, "Bạn hiện không xem được nội dung này" vẫn FB14; câu FB40 cũ vẫn FB40', async () => {
    assert.equal(codeFor(S, V.SIGNS_AFTER_JSON), V.FB59.code)
    assert.equal(codeFor(S, V.SIGNS_AFTER_JSON, { pageTexts: ['Nhóm thử', 'Bạn viết gì đi...', 'Đã tham gia'] }), V.FB59.code)
    for (const [text, code] of [['Tham gia nhóm', 'err_fb_group_cannot_post_not_member'], ['Join group', 'err_fb_group_cannot_post_not_member'],
      ['Bạn hiện không xem được nội dung này', 'err_fb_group_cannot_post_unavailable']]) {
      assert.equal(codeFor(S, V.SIGNS_AFTER_JSON, { pageTexts: ['Nhóm thử', text] }), code, text)
      // Cùng kết quả với hôm nay (câu cũ + danh sách dấu hiệu cũ).
      assert.equal(codeFor(S, V.LIVE.signs.value, { message: V.OLD_FB40_MESSAGE, pageTexts: ['Nhóm thử', text] }), code, text)
    }
    assert.equal(codeFor(S, V.SIGNS_AFTER_JSON, { message: V.OLD_FB40_MESSAGE }), V.FB40.code)
  })

  await check('lượt đang mở lúc apply (danh sách dấu hiệu cũ) gặp câu mới vẫn FB40; thao tác / pha / mã khác không bị đổi', async () => {
    assert.equal(codeFor(S, V.LIVE.signs.value), V.FB40.code)
    assert.equal(codeFor(S, V.SIGNS_AFTER_JSON, { actionCode: 'fb_post_my_profile' }), V.FB40.code)
    for (const phase of ['in_flight', 'after_send']) assert.equal(codeFor(S, V.SIGNS_AFTER_JSON, { phase }), V.FB40.code, phase)
    for (const current of [null, 'err_fb_checkpoint', 'err_engine_fb_logged_out', V.FB57.code]) assert.equal(codeFor(S, V.SIGNS_AFTER_JSON, { current }), current, String(current))
  })
}

// ---------------------------------------------------------------- 3. Chromium: trang nhóm giả
// Theo trang nhóm Facebook: ô đăng bài là <div role="button"> có chữ "Bạn viết gì đi..."; bấm thì hộp <div role="dialog"> "Tạo bài viết" có ô soạn
// contenteditable. openAfterMs = null: bấm mà không hộp nào hiện. Thời gian của trang thật rút 20 lần (xem runChromium).
function groupHtml({ composer = true, openAfterMs = null, joinButton = false, goto = null, skeletonDialog = false } = {}) {
  return `<!doctype html><html><head><meta charset="utf-8"><title>Nhóm thử | Facebook</title></head><body>
  <div role="navigation"><div role="button">Menu</div></div>
  <div role="main"><h1><a href="#">Nhóm thử</a></h1>${joinButton ? '<div role="button" aria-label="Tham gia nhóm">Tham gia nhóm</div>' : '<div role="button">Đã tham gia</div>'}
  ${composer ? '<div role="button" tabindex="0" id="composer"><span>Bạn viết gì đi...</span></div>' : '<div role="button" tabindex="0" id="composer"><span>Bán gì đó</span></div>'}
  <div role="article"><p>Bài cũ trong nhóm</p></div></div>
  <script>
    window.__clicks = 0;
    document.getElementById('composer').addEventListener('click', () => {
      window.__clicks++;
      ${goto ? `history.pushState({}, '', ${JSON.stringify(goto)});` : ''}
      ${skeletonDialog ? `document.body.insertAdjacentHTML('beforeend', '<div role="dialog" aria-label="Đang tải..."><div role="progressbar" style="height:40px"></div></div>');` : ''}
      ${openAfterMs === null ? '' : `setTimeout(() => {
        document.body.insertAdjacentHTML('beforeend', '<div role="dialog"><h2>Tạo bài viết</h2><form method="POST"><div contenteditable="true" role="textbox" aria-label="Tạo bài viết công khai..." style="min-height:24px"></div><div role="button">Đăng</div></form></div>');
      }, ${openAfterMs});`}
    });
  </script></body></html>`
}
const ELEMENTS = {
  fb_composer_button: "//*[@role='button' and (contains(.,'đang nghĩ gì') or contains(.,'on your mind') or contains(.,'Write something') or contains(.,'Bạn viết gì đi'))]",
  fb_composer_dialog: "//*[@role='dialog']//*[@contenteditable='true'] | //form[@method='POST']//*[contains(@class,'notranslate')]"
}
const SPEED = 20 // 5 giây chờ + 15 giây tìm hộp của block thành 250 ms + 750 ms

async function runChromium(S, browser, code, html) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } })
  await context.route('https://**/*', route => route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: html }))
  const pw = await context.newPage()
  await pw.goto(`${BASE}/groups/123456789012345/`)
  const page = createPageAdapter(pw, [])
  const waitFor = page.waitForSelector
  page.waitForSelector = (selector, opts = {}) => waitFor(selector, { ...opts, timeout: (opts.timeout ?? 30000) / SPEED })
  const helpers = {
    async element(name) { if (!ELEMENTS[name]) throw new Error(`thiếu element ${name}`); return ELEMENTS[name] },
    async sleep(ms) { await new Promise(r => setTimeout(r, ms / SPEED)) }
  }
  const sandbox = vm.createContext({ input: { composerActionCode: 'fb_post_group' }, vars: { inputDataId: 777 }, page, helpers, signal: { aborted: false }, console, URL })
  const output = plain(await vm.runInContext(`(async () => {\n${code}\n})()`, sandbox))
  const pageTexts = await page.evaluate(S.PAGE_SIGN_TEXTS_SCRIPT)
  const clicks = await pw.evaluate(() => window.__clicks)
  await context.close()
  const r = output.actionResult
  // Mã cuối như Desktop suy ra: dấu hiệu trang rồi câu lỗi, bắt đầu từ mã block trả.
  const finalCode = signs => (r ? codeFor(S, signs, { message: r.message, pageTexts, current: r.errorCode }) : null)
  return { output, clicks, pageTexts, after: finalCode(V.SIGNS_AFTER_JSON), before: finalCode(V.LIVE.signs.value) }
}

async function chromiumChecks(S) {
  let playwright
  try { playwright = require('playwright') } catch { playwright = require(require.resolve('playwright', { paths: [process.env.CHAT_REPO || ROOT] })) }
  const browser = await playwright.chromium.launch({ headless: true, ...(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {}) })
  const NOT_MEMBER = 'err_fb_group_cannot_post_not_member'
  try {
    const CASES = [
      { why: 'hộp hiện ngay', html: { openAfterMs: 0 }, opened: true },
      { why: 'hộp hiện sau khoảng 12 giây (máy chậm): vẫn kịp trong 20 giây', html: { openAfterMs: 12000 / SPEED }, opened: true },
      { why: 'bấm mà không có gì hiện', html: {}, old: V.FB40.code, new: V.FB59.code, ok: false },
      { why: 'hộp chỉ có khung đang tải, không có ô viết bài', html: { skeletonDialog: true }, old: V.FB40.code, new: V.FB59.code, ok: false },
      { why: 'chưa vào nhóm (trang có nút "Tham gia nhóm"): FB11 như hôm nay', html: { joinButton: true }, old: NOT_MEMBER, new: NOT_MEMBER, ok: false },
      { why: 'nhóm mua bán, không có ô đăng bài: FB40 như hôm nay', html: { composer: false }, old: V.FB40.code, new: V.FB40.code, clicks: 0 },
      { why: 'bấm xong trang chuyển sang xác minh: không ok:false, Desktop đổi ra FB04 theo trang', html: { goto: '/checkpoint/828281030927956/' }, new: V.FB59.code, old: V.FB40.code }
    ]
    for (const c of CASES) {
      await check(`Chromium: ${c.why}`, async () => {
        const now = await runChromium(S, browser, V.LIVE.block.code, groupHtml(c.html))
        const next = await runChromium(S, browser, NEW_CODE, groupHtml(c.html))
        assert.equal(next.clicks, c.clicks ?? 1)
        assert.equal(next.clicks, now.clicks)
        if (c.opened) {
          assert.deepEqual(next.output, { opened: true })
          assert.deepEqual(now.output, { opened: true })
          return
        }
        assert.equal(now.before, c.old, 'bản đang chạy')
        assert.equal(next.after, c.new, 'bản mới, dấu hiệu mới')
        assert.equal(next.before, c.old, 'bản mới, dấu hiệu cũ (lượt đang mở lúc apply)')
        assert.equal(next.output.ok, c.ok)
        assert.equal(next.output.opened, false)
        if (c.clicks === 0) assert.deepEqual(next.output, now.output)
      })
    }
  } finally {
    await browser.close()
  }
}

// ---------------------------------------------------------------- 4. SQL trên PostgreSQL 17
const FB_ACTIONS = [['fb_post_group', 'facebook_group_post'], ['fb_comment', 'facebook_group_post'], ['fb_comment', 'facebook_comment_seeding'],
  ['fb_message_friend', 'facebook_message_friend'], ['fb_message_stranger', 'facebook_message_uid'], ['fb_message_page_inbox_customer', 'facebook_page_to_message'],
  ['fb_add_friend', 'facebook_add_friend'], ['fb_post_page', 'facebook_page_post'], ['fb_join_group', 'facebook_join_group'], ['fb_post_my_profile', 'facebook_timeline_post']]

async function sqlChecks() {
  const { startCluster } = require('../fixtures/campaign-outcome-engine/pg-fixture.cjs')
  const { buildFacebookFixture, applyFacebookMigrations, FACEBOOK_POLICY_MIGRATIONS, applyV563, applyV575, applyV591, applyV597, readMigration } = require('./fixture.cjs')
  const MIGRATION = readMigration(`${V.NAME}.sql`)
  const ROLLBACK = readMigration(`${V.ROLLBACK_NAME}.sql`)
  const cluster = startCluster({ port: Number(process.env.ENGINE_FB_V762_PORT || 55762), label: 'aka-fb-v762-', timeoutMs: 600_000 })
  const db = await cluster.connect()
  const rejects = async (sql, pattern) => {
    try { await db.query(sql) } catch (error) {
      await db.query('ROLLBACK').catch(() => undefined)
      assert.match(String(error.message), pattern)
      return
    }
    assert.fail('câu lệnh phải bị từ chối')
  }
  const dump = async () => {
    const q = async sql => (await db.query(sql)).rows.map(r => r.row)
    return {
      blocks: await q(`SELECT jsonb_build_object('id', id, 'md5', md5(code)) AS row FROM public.auto_blocks ORDER BY id`),
      steps: await q(`SELECT to_jsonb(t) - 'updated_at' AS row FROM public.auto_engine_block_steps t ORDER BY id`),
      settings: await q(`SELECT jsonb_build_object('key', key, 'value', value) AS row FROM public.auto_system_settings ORDER BY key`),
      auto_error: await q(`SELECT to_jsonb(t) - 'updated_at' AS row FROM public.auto_error t ORDER BY id`),
      auto_outcome_policies: await q(`SELECT to_jsonb(t) - 'updated_at' - 'updated_by' - 'revision' AS row FROM public.auto_outcome_policies t ORDER BY id`)
    }
  }
  // Mọi mã × thao tác × pha, có và không có trạng thái kết quả gửi lên (21 = "thất bại", 22 = "lỗi").
  const policyGrid = async () => {
    const codes = (await db.query(`SELECT error_code FROM public.auto_error WHERE is_active AND NOT is_delete ORDER BY error_code`)).rows.map(r => r.error_code)
    const combos = codes.flatMap(code => FB_ACTIONS.flatMap(([a, ca]) => V.PHASES.flatMap(ph => [null, 21, 22].map(st => [code, st, a, ca, 'desktop', ph]))))
    const { rows } = await db.query(`SELECT c->>0 AS code, c->>1 AS st, c->>2 AS action, c->>3 AS ca, c->>5 AS phase,
        public.aka_agent_engine_resolve_policy(c->>0, (c->>1)::bigint, c->>2, c->>3, c->>4, c->>5) - 'policy_ids' - 'revisions' AS p
      FROM jsonb_array_elements($1::jsonb) c`, [JSON.stringify(combos)])
    return new Map(rows.map(r => [`${r.code}|${r.action}|${r.ca}|${r.st}|${r.phase}`, r.p]))
  }
  const resolve = async (code, phase, status = null) => (await db.query(`SELECT public.aka_agent_engine_resolve_policy($1, $2::bigint, $3, $4, 'desktop', $5)
    - 'policy_ids' - 'revisions' AS p`, [code, status, V.ACTION, V.CAMPAIGN_ACTION, phase])).rows[0].p
  const classify = async sig => (await db.query(`SELECT c.error_code FROM public.aka_agent_engine_classify_signal('facebook', 'fb_post_group', 'before_send', $1::jsonb) c`,
    [JSON.stringify(sig)])).rows[0]?.error_code ?? null
  try {
    await buildFacebookFixture(db)
    await applyFacebookMigrations(db)
    for (const name of FACEBOOK_POLICY_MIGRATIONS) await db.query(readMigration(name))
    await applyV563(db)
    await applyV575(db)
    await applyV591(db)
    await applyV597(db)
    // DB thử chưa có block mở ô đăng bài: thêm bản production trước V711 rồi chạy nguyên văn V711 như production (mã FB57 + chính sách), sau đó đặt
    // dòng dấu hiệu đúng bản production đọc 12/12.
    const live = V711.LIVE
    await db.query(`INSERT INTO public.auto_blocks (id, name, code, category) VALUES ($1, $2, $3, 'facebook'), ($4, $5, $3, 'facebook')`,
      [V711.BLOCK.sourceId, live.sourceBlock.name, live.block.code, V711.BLOCK.id, V711.BLOCK.name])
    await db.query(`INSERT INTO public.auto_engine_block_copies (engine_block_id, source_block_id, source_md5_at_copy, engine_md5_at_copy) VALUES ($1, $2, $3, $3)`,
      [V711.BLOCK.id, V711.BLOCK.sourceId, V711.BLOCK.oldMd5])
    const s = live.step
    await db.query(`INSERT INTO public.auto_engine_block_steps (id, block_id, step_kind, action_code, commit_level, send_ops, result_mode, reviewed_code_md5, note)
      VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7, $8, $9)`,
      [s.id, s.block_id, s.step_kind, s.action_code, s.commit_level, JSON.stringify(s.send_ops), s.result_mode, s.reviewed_code_md5, s.note])
    await db.query(readMigration(`${V711.NAME}.sql`))
    await db.query(`UPDATE public.auto_system_settings SET value = $1 WHERE key = $2`, [V.LIVE.signs.value, V.SIGNS_KEY])
    // Hai thân hàm V762 vá: đúng nguyên văn production (report_v1 sau V764, câu chờ sau V575), cùng chủ / quyền.
    await db.query(`DO $r$ DECLARE r text; BEGIN FOREACH r IN ARRAY ARRAY['service_role', 'aka_agent_chat_api', 'aka_agent_desktop'] LOOP
      IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN EXECUTE format('CREATE ROLE %I', r); END IF; END LOOP; END $r$`)
    await db.query('SET check_function_bodies = off')
    for (const f of [V.REPORT, V.WAIT]) {
      await db.query(f.oldDef)
      await db.query(`REVOKE ALL ON FUNCTION ${f.sig} FROM PUBLIC, service_role, aka_agent_chat_api, aka_agent_desktop; GRANT EXECUTE ON FUNCTION ${f.sig} TO service_role`)
    }
    await db.query(`GRANT EXECUTE ON FUNCTION ${V.REPORT.sig} TO aka_agent_chat_api; GRANT EXECUTE ON FUNCTION ${V.REPORT.sig} TO aka_agent_desktop`)
    const defs = async () => Promise.all([V.REPORT, V.WAIT].map(async f => (await db.query('SELECT pg_get_functiondef($1::regprocedure) AS d', [f.sig])).rows[0].d))

    await check('DB thử khớp production đọc 12/12: block 2844, bộ cũ 27, bước 1, chính sách gộp FB40 và FB57 ở đăng nhóm, dòng dấu hiệu', async () => {
      assert.equal((await db.query(`SELECT code FROM public.auto_blocks WHERE id = $1`, [V.BLOCK.id])).rows[0].code, V.LIVE.block.code)
      assert.equal((await db.query(`SELECT md5(code) AS m FROM public.auto_blocks WHERE id = $1`, [V.BLOCK.sourceId])).rows[0].m, V.BLOCK.sourceMd5)
      assert.equal((await db.query(`SELECT reviewed_code_md5 AS m FROM public.auto_engine_block_steps WHERE id = $1`, [V.STEP.id])).rows[0].m, V.BLOCK.oldMd5)
      for (const phase of V.PHASES) {
        assert.deepEqual(await resolve(V.FB40.code, phase), V.LIVE.resolvedFb40[phase], phase)
        assert.deepEqual(await resolve(V.FB57.code, phase), V.LIVE.resolvedFb57[phase], phase)
      }
    })

    const before = await dump()
    const gridBefore = await policyGrid()
    const codeBefore = await classify(V.SIGNAL)
    await check('bản gỡ từ chối khi V762 chưa apply', async () => { await rejects(ROLLBACK, /Gỡ V762: block 2844 khác bản V762/) })

    await check('apply từ chối khi có thứ đã đổi từ lúc đọc (block, danh mục bước, dấu hiệu, mã FB59 đã có), không để lại gì', async () => {
      const cases = [
        [`UPDATE public.auto_blocks SET code = code || ' ' WHERE id = ${V.BLOCK.id}`, `UPDATE public.auto_blocks SET code = left(code, -1) WHERE id = ${V.BLOCK.id}`, /V762: block 2844 khác bản đã đọc/],
        [`UPDATE public.auto_engine_block_steps SET commit_level = 2 WHERE id = ${V.STEP.id}`, `UPDATE public.auto_engine_block_steps SET commit_level = 1 WHERE id = ${V.STEP.id}`, /V762: dòng danh mục bước 1 khác/],
        [`UPDATE public.auto_system_settings SET value = value || ' ' WHERE key = '${V.SIGNS_KEY}'`, `UPDATE public.auto_system_settings SET value = left(value, -1) WHERE key = '${V.SIGNS_KEY}'`, /V762: dòng facebook\.error_signs đã đổi/],
        [`UPDATE public.auto_error SET public_code = 'FB59' WHERE public_code = 'FB48'`, `UPDATE public.auto_error SET public_code = 'FB48' WHERE public_code = 'FB59'`, /V762: đã có mã FB59/],
        [V.REPORT.oldDef.replace('v_run_rank integer := 0;', () => 'v_run_rank integer := 0; -- ai đó sửa'), V.REPORT.oldDef, /V762: thân public\.aka_agent_engine_report_v1.* khác bản cần/],
        [V.WAIT.oldDef.replace("'Tạm chờ'", () => "'Tạm đợi'"), V.WAIT.oldDef, /V762: thân public\.aka_agent_engine_wait_note.* khác bản cần/],
        [`GRANT EXECUTE ON FUNCTION ${V.WAIT.sig} TO aka_agent_desktop`, `REVOKE EXECUTE ON FUNCTION ${V.WAIT.sig} FROM aka_agent_desktop`, /V762: chủ \/ quyền \/ cấu hình của public\.aka_agent_engine_wait_note/],
        [`UPDATE public.auto_outcome_policies SET campaign_effect = 'hold', streak_threshold = 9, campaign_hold_minutes = 5 WHERE id = (SELECT min(id) FROM public.auto_outcome_policies WHERE is_active AND campaign_effect IS NULL AND streak_threshold IS NULL)`,
          `UPDATE public.auto_outcome_policies SET campaign_effect = NULL, streak_threshold = NULL, campaign_hold_minutes = NULL WHERE streak_threshold = 9 AND campaign_hold_minutes = 5`, /V762: đã có chính sách khác dùng hold kèm ngưỡng/]
      ]
      for (const [change, undo, pattern] of cases) {
        await db.query(change)
        await rejects(MIGRATION, pattern)
        await db.query(undo)
      }
      const now = await dump()
      for (const key of Object.keys(before)) assert.deepEqual(now[key], before[key], key)
      assert.deepEqual(await defs(), [V.REPORT.oldDef, V.WAIT.oldDef])
    })

    await db.query(MIGRATION)
    const after = await dump()
    const gridAfter = await policyGrid()
    await check('apply: chỉ đổi block 2844, bước 1, dòng dấu hiệu; thêm mã FB59 và một chính sách; bộ cũ 27 và mọi dòng khác giữ nguyên', async () => {
      assert.deepEqual(after.blocks.filter(b => b.id !== V.BLOCK.id), before.blocks.filter(b => b.id !== V.BLOCK.id))
      assert.equal((await db.query(`SELECT code FROM public.auto_blocks WHERE id = $1`, [V.BLOCK.id])).rows[0].code, V.NEW_CODE)
      assert.equal(after.steps.find(x => x.id === V.STEP.id).reviewed_code_md5, V.NEW_MD5)
      assert.deepEqual(after.steps.filter(x => x.id !== V.STEP.id), before.steps.filter(x => x.id !== V.STEP.id))
      assert.deepEqual(after.settings.filter(x => x.key !== V.SIGNS_KEY), before.settings.filter(x => x.key !== V.SIGNS_KEY))
      assert.equal(after.settings.find(x => x.key === V.SIGNS_KEY).value, V.SIGNS_AFTER_JSON)
      assert.deepEqual(after.auto_error.slice(0, before.auto_error.length), before.auto_error)
      assert.deepEqual(after.auto_error.slice(before.auto_error.length).map(e => [e.error_code, e.public_code, e.error_class, e.customer_title,
        e.customer_help, e.counts_toward_limit, e.counts_toward_bad_target, e.is_active]),
      [[V.FB59.code, 'FB59', 'transient', V.FB59.title, V.FB59.help, false, false, true]])
      assert.deepEqual(after.auto_outcome_policies.slice(0, before.auto_outcome_policies.length), before.auto_outcome_policies)
      assert.deepEqual(after.auto_outcome_policies.slice(before.auto_outcome_policies.length).map(p => [p.error_code, p.action_code, p.source, p.is_active]),
        [[V.FB59.code, V.ACTION, V.SOURCE, true]])
    })

    await check(`chính sách: mọi quyết định có sẵn giữ nguyên (${gridBefore.size} tổ hợp); FB59 ở đăng nhóm = FB57 (về hàng đợi, thất bại, không tính lượt, cộng chuỗi) + 4 data liền thì nghỉ 180 phút`, async () => {
      for (const [key, p] of gridBefore) assert.deepEqual(gridAfter.get(key), p, key)
      assert.equal([...gridAfter.keys()].filter(k => !gridBefore.has(k)).every(k => k.startsWith(`${V.FB59.code}|`)), true)
      for (const phase of V.PHASES) {
        for (const status of [null, 21, 22]) assert.deepEqual(await resolve(V.FB59.code, phase, status), { ...await resolve(V.FB57.code, phase, status), ...V.REST_FIELDS }, `${phase} ${status}`)
        const p = await resolve(V.FB59.code, phase)
        assert.deepEqual({ target_effect: p.target_effect, detail_status_id: p.detail_status_id, quota_effect: p.quota_effect,
          target_streak_effect: p.target_streak_effect, campaign_effect: p.campaign_effect, streak_threshold: p.streak_threshold,
          campaign_hold_minutes: p.campaign_hold_minutes, account_effect: p.account_effect, run_effect: p.run_effect },
        { target_effect: 'requeue', detail_status_id: 21, quota_effect: 'no_count', target_streak_effect: 'increment', campaign_effect: 'hold', streak_threshold: 4,
          campaign_hold_minutes: 180, account_effect: 'none', run_effect: 'continue' }, phase)
      }
    })

    await check('tín hiệu Desktop gửi sau khi dấu hiệu đổi mã ra FB59 (trước V762 mã chưa có); tín hiệu FB40 vẫn FB40', async () => {
      assert.notEqual(codeBefore, V.FB59.code)
      assert.equal(await classify(V.SIGNAL), V.FB59.code)
      assert.equal(await classify({ kind: 'block', code: V.FB40.code, errorCode: V.FB40.code, message: V.OLD_FB40_MESSAGE }), V.FB40.code)
    })

    await check('hai hàm: thân đúng bản sinh; câu nghỉ FB59 đúng từng chữ anh duyệt 12/12; câu chờ của mã khác giữ nguyên', async () => {
      assert.deepEqual(await defs(), [V.REPORT.newDef, V.WAIT.newDef])
      const note = async (code, at) => (await db.query('SELECT public.aka_agent_engine_wait_note($1, $2::timestamptz) AS n', [code, at])).rows[0].n
      assert.equal(await note(V.FB59.code, '2026-12-12 18:30:00+07'), '⏳ Facebook không mở khung viết bài cho tài khoản này ở nhiều nhóm liên tiếp. Lỗi ở tài khoản Facebook, '
        + 'không phải do nhóm hay nội dung bài. Tạm nghỉ đăng nhóm, chạy tiếp lúc 18:30 12/12 (FB59). Mở tab trình duyệt của tài khoản, vào nhóm và bấm thử ô viết bài.')
      assert.equal(await note(V.FB57.code, '2026-12-12 18:30:00+07'), '⏳ Không mở được trang nhóm, chưa đăng bài, chạy tiếp lúc 18:30 12/12 (FB57)')
    })

    // Thân report_v1 production (sau V764) + V762 chạy thật trên DB thử: nhận lượt, báo kết quả, nghỉ, hết giờ chạy tiếp.
    const REST_SQL = `SELECT is_disable, date_enable, disabled_error_code, disabled_reason, round(extract(epoch FROM date_enable - disabled_at) / 60)::int AS minutes
      FROM public.auto_account_action_status WHERE account_id = $1 AND action_code = 'fb_post_group'`
    const row = async (sql, params) => (await db.query(sql, params)).rows[0]
    const ACC = 95762, CAMP = 96762
    const insert = async (table, rows) => {
      const cols = (await db.query(`SELECT column_name FROM information_schema.columns WHERE table_schema = 'public' AND table_name = $1`, [table])).rows.map(r => r.column_name)
      const keys = [...new Set(rows.flatMap(r => Object.keys(r)))].filter(k => cols.includes(k))
      const list = keys.map(k => `"${k}"`).join(', ')
      await db.query(`INSERT INTO public."${table}" (${list}) OVERRIDING SYSTEM VALUE SELECT ${list} FROM jsonb_populate_recordset(NULL::public."${table}", $1::jsonb)`, [JSON.stringify(rows)])
    }
    await db.query(`INSERT INTO public.org_organization (id, name) VALUES (576, 'FB thử V762') ON CONFLICT DO NOTHING`)
    await db.query(`INSERT INTO public.org_staff (id, organization_id, username, password) VALUES (9762, 576, 'v762', 'pw')`)
    await db.query(`INSERT INTO public.org_organization_product (organization_id, product_id, package_type, expiration_date) VALUES (576, 3, 'paid', now() + interval '30 days')`)
    await db.query(`UPDATE public.auto_system_settings SET value = '{"mode":"all"}' WHERE key = 'engine.facebook'`)
    const sched = new Date(Date.now() - 60_000).toISOString()
    const account = id => ({ id, name: `FB ${id}`, flatform_type: 'facebook', login_status: 'đã đăng nhập', status: 'chờ xử lý', is_active: true, is_delete: false,
      staff_id: 9762, organization_id: 576, is_zalo_server: false, is_zalo_show_web: false })
    const campaign = (id, accountId) => ({ id, name: `Đăng nhóm ${id}`, action_id: 'facebook_group_post', account_id: accountId, status: 'chờ xử lý', is_delete: false, staff_id: 9762,
      organization_id: 576, schedule: sched, schedule_type: 'daily', extra_settings: { actionLimits: { dailyLimit: 500, rateLimitCount: 500, rateLimitMinutes: 60 } } })
    let nextInput = 9762000
    const inputs = (campaignId, n) => insert('auto_campaign_input_data', Array.from({ length: n }, () => ({ id: ++nextInput, campaign_id: campaignId, status: 'chờ xử lý', uid: `g${nextInput}`, name: `Nhóm ${nextInput}`, is_delete: false })))
    await insert('auto_accounts', [account(ACC), account(ACC + 1)])
    await insert('auto_campaigns', [campaign(CAMP, ACC), campaign(CAMP + 1, ACC), campaign(CAMP + 2, ACC + 1)])
    for (const id of [CAMP, CAMP + 1, CAMP + 2]) await inputs(id, 12)
    // Kịch bản của một lượt: kết quả từng nhóm theo thứ tự; trả về các câu trả lời của report_v1 và lý do lượt dừng.
    const FAIL = run => ({ resultKey: `v2:${run}:open_composer`, actionCode: 'fb_post_group', stepKey: 'open_composer', ok: false, phase: 'before_send', signal: V.SIGNAL })
    const OTHER = run => ({ ...FAIL(run), signal: { kind: 'block', code: V.FB57.code, errorCode: V.FB57.code, message: V.LIVE.fb57.customer_title } })
    const OK = run => ({ resultKey: `v2:${run}:post`, actionCode: 'fb_post_group', stepKey: 'post', ok: true, phase: 'after_send', statusCode: 'campaign_detail_success' })
    const unit = async (campaignId, accountId, plan) => {
      const out = { responses: [], end: null }
      let lease = null
      for (const step of plan) {
        const claim = (await row('SELECT public.aka_agent_engine_claim_target_v1($1) AS r', [{ staffId: 9762, accountId, campaignId, runnerId: 'desktop:v762', runtimeTarget: 'desktop',
          actions: [{ code: 'fb_post_group' }], ...(lease ? { leaseToken: lease } : {}) }])).r
        lease = claim.leaseToken ?? lease
        if (claim.status !== 'claimed') { out.end = claim; break }
        const run = Number(claim.targetRunId)
        if (step === OK) await db.query('SELECT public.aka_agent_engine_mark_sending_v1($1, $2, $3, $4)', [run, lease, 'fb_post_group', 'post'])
        const res = (await row('SELECT public.aka_agent_engine_report_v1($1, $2, $3::jsonb, true, false) AS r', [run, lease, JSON.stringify([step(run)])])).r
        assert.equal(res.ok, true, JSON.stringify(res))
        out.responses.push(res)
        if (res.next !== 'next_target') { out.end = res; break }
      }
      if (lease) await db.query('SELECT public.aka_agent_engine_release_v1($1, $2)', [accountId, lease])
      return out
    }
    const state = async campaignId => ({ ...(await row('SELECT status, note FROM public.auto_campaigns WHERE id = $1', [campaignId])),
      streak: (await row('SELECT coalesce(max(count_consecutive_bad_targets), 0)::int AS n FROM public.auto_campaign_error_state WHERE campaign_id = $1', [campaignId])).n,
      pending: (await row(`SELECT count(*)::int AS n FROM public.auto_campaign_input_data WHERE campaign_id = $1 AND status = 'chờ xử lý'`, [campaignId])).n })
    const expire = accountId => db.query(`UPDATE public.auto_account_action_status SET date_enable = now() - interval '1 second' WHERE account_id = $1 AND action_code = 'fb_post_group'`, [accountId])

    await check('nghỉ: hỏng 3 nhóm liền vẫn chạy tiếp, nhóm thứ 4 thì khoá đăng nhóm 3 giờ và kết thúc lượt; chiến dịch không dừng, data còn đủ', async () => {
      const r = await unit(CAMP, ACC, [FAIL, FAIL, FAIL, FAIL, FAIL, FAIL])
      assert.deepEqual(r.responses.map(x => [x.next, x.target.status, x.streak.count, x.campaign.effect]),
        [['next_target', 'chờ xử lý', 1, 'none'], ['next_target', 'chờ xử lý', 2, 'none'], ['next_target', 'chờ xử lý', 3, 'none'], ['end_unit', 'chờ xử lý', 4, 'none']])
      const lock = await row(REST_SQL, [ACC])
      assert.deepEqual([lock.is_disable, lock.disabled_error_code, lock.minutes], [true, V.FB59.code, 180])
      assert.match(lock.disabled_reason, /^Facebook không mở khung viết bài cho tài khoản này ở nhiều nhóm liên tiếp\. .*chạy tiếp lúc .* \(FB59\)\. Mở tab trình duyệt/)
      const s = await state(CAMP)
      assert.deepEqual([s.status === 'tạm dừng', s.streak, s.pending], [false, 4, 12])
    })

    await check('nghỉ: trong 3 giờ cả hai chiến dịch đăng nhóm của tài khoản đều chờ, ghi chú là câu anh duyệt; tài khoản khác chạy bình thường', async () => {
      for (const id of [CAMP, CAMP + 1]) {
        const r = await unit(id, ACC, [FAIL])
        assert.deepEqual([r.responses.length, r.end.status, r.end.wait.gate, r.end.wait.errorCode], [0, 'wait', 'action_lock', V.FB59.code])
        const s = await state(id)
        assert.equal(s.status, 'chờ xử lý')
        assert.match(s.note, /^⏳ Facebook không mở khung viết bài cho tài khoản này ở nhiều nhóm liên tiếp\. Lỗi ở tài khoản Facebook, không phải do nhóm hay nội dung bài\. Tạm nghỉ đăng nhóm, chạy tiếp (lúc \d\d:\d\d|vào ngày) \d\d\/\d\d \(FB59\)\. Mở tab trình duyệt của tài khoản, vào nhóm và bấm thử ô viết bài\.$/)
      }
      const other = await unit(CAMP + 2, ACC + 1, [OK])
      assert.equal(other.responses[0].outcomes[0].ok, true)
      assert.equal((await row(REST_SQL, [ACC + 1]))?.is_disable ?? false, false)
    })

    await check('nghỉ: hết 3 giờ thì thử lại đúng 1 nhóm, vẫn hỏng thì nghỉ thêm 3 giờ; được thì chuỗi về 0 và chạy tiếp, hỏng lẻ sau đó không nghỉ', async () => {
      await expire(ACC)
      const again = await unit(CAMP, ACC, [FAIL, FAIL])
      assert.deepEqual(again.responses.map(x => [x.next, x.streak.count]), [['end_unit', 5]])
      assert.equal((await row(REST_SQL, [ACC])).minutes, 180)
      assert.equal((await unit(CAMP, ACC, [FAIL])).end.status, 'wait')
      await expire(ACC)
      const ok = await unit(CAMP, ACC, [OK, FAIL, FAIL, OK, FAIL])
      assert.deepEqual(ok.responses.map(x => [x.next, x.streak.count]), [['next_target', 0], ['next_target', 1], ['next_target', 2], ['next_target', 0], ['next_target', 1]])
      const s = await state(CAMP)
      assert.deepEqual([s.status === 'tạm dừng', s.pending], [false, 10])
    })

    await check('nghỉ: khoá đang có dài hơn hoặc không thời hạn thì giữ nguyên; khoá ngắn hơn thì thay bằng 3 giờ', async () => {
      const cases = [[`now() + interval '10 hours'`, true], ['NULL', true], [`now() + interval '5 minutes'`, false]]
      for (const [until, keep] of cases) {
        // Khoá do nơi khác đặt ngay trước lúc báo nhóm thứ 4 (lượt đã nhận data trước đó).
        await db.query('UPDATE public.auto_campaign_error_state SET count_consecutive_bad_targets = 3 WHERE campaign_id = $1', [CAMP])
        await db.query(`UPDATE public.auto_account_action_status SET is_disable = false, date_enable = NULL, disabled_error_code = NULL WHERE account_id = $1`, [ACC])
        const claim = (await row('SELECT public.aka_agent_engine_claim_target_v1($1) AS r', [{ staffId: 9762, accountId: ACC, campaignId: CAMP, runnerId: 'desktop:v762', runtimeTarget: 'desktop', actions: [{ code: 'fb_post_group' }] }])).r
        assert.equal(claim.status, 'claimed', JSON.stringify(claim))
        await db.query(`INSERT INTO public.auto_account_action_status (account_id, action_code, is_disable, date_enable, disabled_error_code, disabled_at) VALUES ($1, 'fb_post_group', true, ${until}, '${V.FB40.code}', now())
          ON CONFLICT (account_id, action_code) DO UPDATE SET is_disable = true, date_enable = EXCLUDED.date_enable, disabled_error_code = '${V.FB40.code}', disabled_at = now()`, [ACC])
        const res = (await row('SELECT public.aka_agent_engine_report_v1($1, $2, $3::jsonb, true, false) AS r', [Number(claim.targetRunId), claim.leaseToken, JSON.stringify([FAIL(claim.targetRunId)])])).r
        assert.deepEqual([res.next, res.streak.count], ['end_unit', 4])
        assert.equal((await row(REST_SQL, [ACC])).disabled_error_code, keep ? V.FB40.code : V.FB59.code, until)
        await db.query('SELECT public.aka_agent_engine_release_v1($1, $2)', [ACC, claim.leaseToken])
      }
      await expire(ACC)
    })

    await check('mã khác đủ 4 data liền vẫn dừng chiến dịch như cũ (FB57); chuỗi lẫn FB59 thì theo mã của nhóm vừa hỏng', async () => {
      await db.query('UPDATE public.auto_campaign_error_state SET count_consecutive_bad_targets = 0 WHERE campaign_id = $1', [CAMP + 2])
      const r = await unit(CAMP + 2, ACC + 1, [OTHER, OTHER, OTHER, OTHER, OTHER])
      assert.deepEqual(r.responses.map(x => [x.next, x.campaign.effect]), [['next_target', 'none'], ['next_target', 'none'], ['next_target', 'none'], ['stop_campaign', 'pause']])
      assert.equal((await state(CAMP + 2)).status, 'tạm dừng')
      assert.match((await state(CAMP + 2)).note, /^Dừng sau 4 data lỗi\/thất bại liên tiếp \(ngưỡng 4\): Không mở được trang nhóm, chưa đăng bài \(FB57\)/)
      assert.equal((await row(REST_SQL, [ACC + 1]))?.is_disable ?? false, false)
      await db.query(`UPDATE public.auto_campaigns SET status = 'chờ xử lý', note = NULL WHERE id = $1`, [CAMP + 2])
      await db.query('UPDATE public.auto_campaign_error_state SET count_consecutive_bad_targets = 0 WHERE campaign_id = $1', [CAMP + 2])
      const mix = await unit(CAMP + 2, ACC + 1, [OTHER, OTHER, OTHER, FAIL])
      assert.deepEqual([mix.responses.at(-1).next, mix.responses.at(-1).campaign.effect], ['end_unit', 'none'])
      assert.equal((await row(REST_SQL, [ACC + 1])).disabled_error_code, V.FB59.code)
      await expire(ACC + 1)
    })

    await check('mô phỏng (p_dry_run) báo end_unit mà không khoá gì', async () => {
      await db.query('UPDATE public.auto_campaign_error_state SET count_consecutive_bad_targets = 3 WHERE campaign_id = $1', [CAMP])
      await db.query('DELETE FROM public.auto_account_action_status WHERE account_id = $1', [ACC])
      const claim = (await row('SELECT public.aka_agent_engine_claim_target_v1($1) AS r', [{ staffId: 9762, accountId: ACC, campaignId: CAMP, runnerId: 'desktop:v762', runtimeTarget: 'desktop', actions: [{ code: 'fb_post_group' }] }])).r
      const res = (await row('SELECT public.aka_agent_engine_report_v1($1, $2, $3::jsonb, true, true) AS r', [Number(claim.targetRunId), claim.leaseToken, JSON.stringify([FAIL(claim.targetRunId)])])).r
      assert.deepEqual([res.dryRun, res.next], [true, 'end_unit'])
      assert.equal((await row(REST_SQL, [ACC]))?.is_disable ?? false, false)
    })

    await check('apply lần hai bị từ chối; sổ migration có V762 cũng bị từ chối', async () => {
      await rejects(MIGRATION, /V762: block 2844 khác bản đã đọc/)
      await db.query(`CREATE SCHEMA IF NOT EXISTS supabase_migrations; CREATE TABLE IF NOT EXISTS supabase_migrations.schema_migrations (version text PRIMARY KEY, name text, statements text[])`)
      await db.query(`INSERT INTO supabase_migrations.schema_migrations (version, name) VALUES ('20261212999997', 'migration_v762_cua_phien_khac')`)
      await rejects(MIGRATION, /V762: sổ migration đã có/)
      await db.query(`DELETE FROM supabase_migrations.schema_migrations WHERE version = '20261212999997'`)
    })

    await db.query(ROLLBACK)
    const restored = await dump()
    await check('bản gỡ: block, bước, dấu hiệu về đúng bản trước; mã FB59 và chính sách nguồn v762 tắt, không xoá; mọi quyết định khác như trước; gỡ lần hai bị từ chối', async () => {
      for (const key of ['blocks', 'steps']) assert.deepEqual(restored[key], before[key], key)
      const noSwitch = list => list.filter(x => x.key !== 'engine.facebook')
      assert.deepEqual(noSwitch(restored.settings), noSwitch(before.settings), 'settings')
      assert.deepEqual(await defs(), [V.REPORT.oldDef, V.WAIT.oldDef])
      assert.deepEqual(restored.auto_error.slice(0, before.auto_error.length), before.auto_error)
      assert.deepEqual(restored.auto_error.slice(before.auto_error.length).map(e => [e.error_code, e.is_active]), [[V.FB59.code, false]])
      assert.deepEqual(restored.auto_outcome_policies.slice(before.auto_outcome_policies.length).map(p => [p.error_code, p.is_active]), [[V.FB59.code, false]])
      const gridRestored = await policyGrid()
      for (const [key, p] of gridBefore) assert.deepEqual(gridRestored.get(key), p, key)
      await rejects(ROLLBACK, /Gỡ V762: block 2844 khác bản V762/)
      await rejects(MIGRATION, /V762: đã có mã FB59/)
    })
  } finally {
    await db.end().catch(() => undefined)
    cluster.stop()
  }
}

async function main() {
  const S = !ONLY || ONLY === 'signs' || ONLY === 'chromium' ? await loadSigns() : null
  if (!ONLY || ONLY === 'code') await codeChecks()
  if (!ONLY || ONLY === 'signs') await signChecks(S)
  if (!ONLY || ONLY === 'chromium') await chromiumChecks(S)
  if (!ONLY || ONLY === 'sql') await sqlChecks()
  console.log(`\n${passed} nhóm kiểm tra đạt${failed ? `, ${failed} hỏng` : ''}`)
  if (failed) process.exitCode = 1
}
main().catch(error => { console.error(error); process.exitCode = 1 })
