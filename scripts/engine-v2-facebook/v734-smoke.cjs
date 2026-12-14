// V734 (engine v2 Facebook, 08/12/2026, câu 20205 của bộ kiểm lỗi): bước kết bạn (block 2856) mở trang cá nhân mà Facebook chuyển sang trang
// xác minh (/checkpoint/…) hoặc trang đăng nhập (/login).
//   1. Bộ sinh: code mới dựng được thành hàm async; gỡ đúng chỗ sửa ra đúng code production (md5 e8712f55…, đọc 08/12); nhánh bản cũ (CRLF) giữ
//      nguyên từng byte; migration / bản gỡ không chứa CR; mọi dòng cũ còn nguyên.
//   2. Chạy đúng code block 2856 (bản production và bản V734) trên trang giả trong vm (như workflowEngine): trang xác minh / đăng nhập → bản
//      production trả FB22 sau 5 giây chờ (tái hiện), bản V734 trả err_fb_checkpoint (FB04) / err_engine_fb_logged_out (FB43) chưa gửi, không đọc
//      element, không bấm; trang cá nhân thật (có nút, đã gửi, chờ chấp nhận, đã là bạn, không có nút, chữ login / checkpoint trong tên hay query,
//      đọc địa chỉ lỗi) ra y hệt bản production; trang chuyển sang trang xác minh trong lúc chờ nút → FB04; nhánh bản cũ y hệt.
//   3. SQL trên PG17: preflight từ chối khi block / danh mục bước / bộ cũ / mã / chính sách / sổ lệch; apply đổi đúng block 2856 và md5 đã duyệt
//      của bước 17, bộ cũ 39 và sổ chép block không đổi; apply lại bị từ chối; gỡ về đúng bản production; DB nhận thẳng hai mã (direct).
// Chạy: CHAT_REPO=<akaAgentChatApi> LC_ALL=C node scripts/engine-v2-facebook/v734-smoke.cjs   (V734_ONLY=block | sql: chỉ chạy một phần)
'use strict'
const assert = require('node:assert/strict')
const crypto = require('node:crypto')
const vm = require('node:vm')
const V = require('../build-v734-sql.cjs')

const LIVE = V.LIVE
const OLD_CODE = LIVE.blockCode
const PORT = Number(process.env.FB_V734_TEST_PORT || 55734)
const ONLY = process.env.V734_ONLY || ''
const md5 = text => crypto.createHash('md5').update(text, 'utf8').digest('hex')
let checks = 0, failed = 0
async function check(name, fn) {
  try { await fn(); checks++; console.log(`PASS ${name}`) } catch (error) { failed++; console.log(`FAIL ${name}: ${error.stack || error.message}`) }
}

// ------------------------------------------------------------------------------------------------ chạy block trên trang giả
const BASE = 'https://www.facebook.com'
const PROFILE = `${BASE}/profile.php?id=100001`
const next = encodeURIComponent(PROFILE)
const ELEMENT_NAMES = ['fb_add_friend_button', 'fb_friend_request_sent_button', 'fb_accept_friend_request_button', 'fb_already_friend_button']
const xpathOf = name => `//x-${name}`
const nameOf = xpath => String(xpath).replace(/^\(/, '').replace(/\)\[1\]$/, '').replace('//x-', '')

/** Trang giả: url, nút đang có (tên element), hàm onWait chạy trong lượt chờ nút (giả lập Facebook chuyển trang), hrefThrows. */
async function runBlock(code, scenario, { version = 1, aborted = false } = {}) {
  const state = { url: scenario.url, present: new Set(scenario.present || []) }
  const ops = []
  const page = {
    async evaluate(script, ...args) {
      const text = String(script)
      if (text.includes('location.href')) {
        ops.push(['href'])
        if (scenario.hrefThrows) throw new Error('Browser page is not connected')
        return state.url
      }
      if (text.includes('document.evaluate(__args[0]')) { ops.push(['probe', nameOf(args[0])]); return state.present.has(nameOf(args[0])) }
      throw new Error(`evaluate lạ: ${text.slice(0, 60)}`)
    },
    async waitForSelector(selector, opts) {
      ops.push(['wait', nameOf(selector), opts && opts.timeout])
      if (scenario.onWait) scenario.onWait(state)
      if (state.present.has(nameOf(selector))) return true
      throw new Error(`waitForSelector timeout ${opts && opts.timeout}`)
    },
    async click(selector) { ops.push(['click', nameOf(selector)]) }
  }
  const logs = []
  const elementCalls = []
  const helpers = {
    async element(name) { elementCalls.push(name); if (!ELEMENT_NAMES.includes(name)) throw new Error(`thiếu element ${name}`); return xpathOf(name) },
    async sleep() {},
    log(message) { logs.push(String(message)) }
  }
  const vars = { inputDataId: 77, facebookFriendOutcomeVersion: version }
  const sandbox = vm.createContext({ input: {}, page, vars, helpers, signal: { aborted }, console, setTimeout, clearTimeout })
  let out
  try { out = await vm.runInContext(`(async () => {\n${code}\n})()`, sandbox) } catch (error) { out = { thrown: String(error && error.message || error) } }
  return { out: JSON.parse(JSON.stringify(out)), ops, logs, elementCalls, state }
}

const FB04 = ['err_fb_checkpoint', 'checkpoint']
const FB43 = ['err_engine_fb_logged_out', 'logged_out']
const LOGIN_PAGES = [
  { key: 'checkpoint_next', why: 'trang xác minh có next (như vết 29/11)', url: `${BASE}/checkpoint/1501092823525282/?next=${next}`, want: FB04, path: '/checkpoint/1501092823525282/' },
  { key: 'checkpoint_bare', why: 'trang /checkpoint/ không có next', url: `${BASE}/checkpoint/`, want: FB04, path: '/checkpoint/' },
  { key: 'checkpoint_noslash', why: 'trang /checkpoint không có dấu / cuối', url: `${BASE}/checkpoint?next=${next}`, want: FB04, path: '/checkpoint' },
  { key: 'two_step', why: 'xác minh hai bước', url: `${BASE}/two_step_verification/two_factor/?next=${next}`, want: FB04, path: '/two_step_verification/two_factor/' },
  { key: 'mobile', why: 'tên miền con m.facebook.com', url: 'https://m.facebook.com/checkpoint/828281030927956/', want: FB04, path: '/checkpoint/828281030927956/' },
  { key: 'challenge', why: '/challenge/', url: `${BASE}/challenge/?next=${next}`, want: FB04, path: '/challenge/' },
  { key: 'login', why: 'trang đăng nhập /login/', url: `${BASE}/login/?next=${next}`, want: FB43, path: '/login/' },
  { key: 'login_php', why: 'trang đăng nhập /login.php', url: `${BASE}/login.php?next=${next}`, want: FB43, path: '/login.php' }
]
const PROFILE_PAGES = [
  { key: 'add', why: 'có nút Thêm bạn bè: bấm một lần', url: PROFILE, present: ['fb_add_friend_button'], outcome: 'request_sent', clicks: 1 },
  { key: 'sent', why: 'đã gửi lời mời', url: PROFILE, present: ['fb_friend_request_sent_button'], outcome: 'already_requested', clicks: 0 },
  { key: 'accept', why: 'người này đã mời mình: chấp nhận', url: PROFILE, present: ['fb_accept_friend_request_button'], outcome: 'accepted', clicks: 1 },
  { key: 'friend', why: 'đã là bạn bè', url: `${BASE}/someone.name`, present: ['fb_already_friend_button'], outcome: 'already_friend', clicks: 0 },
  { key: 'none', why: 'trang cá nhân thật không có nút (FB22 đúng thiết kế)', url: PROFILE, present: [], outcome: 'unavailable', clicks: 0 },
  { key: 'login_word', why: 'tên trang bắt đầu bằng login (/loginhelper)', url: `${BASE}/loginhelper`, present: [], outcome: 'unavailable', clicks: 0 },
  { key: 'query_words', why: 'chữ checkpoint / login chỉ ở query', url: `${PROFILE}&ref=checkpoint&next=%2Flogin%2F`, present: ['fb_add_friend_button'], outcome: 'request_sent', clicks: 1 },
  { key: 'other_host', why: 'trang không phải facebook.com (đường dẫn /checkpoint/ của tên miền khác)', url: 'https://example.com/checkpoint/1/', present: [], outcome: 'unavailable', clicks: 0 },
  { key: 'href_throws', why: 'đọc địa chỉ trang lỗi: chạy như cũ', url: `${BASE}/checkpoint/1/`, present: [], hrefThrows: true, outcome: 'unavailable', clicks: 0 }
]

async function blockChecks() {
  for (const pageCase of LOGIN_PAGES) {
    await check(`V734 · ${pageCase.key}: ${pageCase.why} → ${pageCase.want[0]} chưa gửi, không đọc element, không bấm`, async () => {
      const r = await runBlock(V.NEW_CODE, pageCase)
      assert.ok(!r.out.thrown, r.out.thrown)
      assert.equal(r.out.ok, false); assert.equal(r.out.clicked, false)
      assert.equal(r.out.errorCode, pageCase.want[0]); assert.equal(r.out.outcome, pageCase.want[1])
      const ar = r.out.actionResult
      assert.deepEqual([ar.actionCode, ar.statusCode, ar.errorCode, ar.operationState, ar.inputDataId], ['fb_add_friend', 'campaign_detail_error', pageCase.want[0], 'not_committed', 77])
      assert.deepEqual(ar.data, { reason: pageCase.want[1], path: pageCase.path, source: 'fb_add_friend' })
      assert.ok(!('error' in ar.data), 'data không có khoá error')
      assert.deepEqual(r.elementCalls, [], 'không đọc element')
      assert.deepEqual(r.ops, [['href']], 'chỉ đọc địa chỉ trang, không chờ nút, không bấm')
      assert.deepEqual(r.logs, [`⚠️ ${ar.message}`])
    })
    await check(`production · ${pageCase.key}: tái hiện FB22 sau lượt chờ nút 5 giây, không đọc địa chỉ trang`, async () => {
      const r = await runBlock(OLD_CODE, pageCase)
      assert.equal(r.out.errorCode, 'err_fb_add_friend_unavailable'); assert.equal(r.out.actionResult, undefined)
      assert.ok(r.ops.some(op => op[0] === 'wait' && op[2] === 5000)); assert.ok(!r.ops.some(op => op[0] === 'href'))
    })
  }
  for (const pageCase of PROFILE_PAGES) {
    await check(`V734 · trang cá nhân ${pageCase.key}: ${pageCase.why} → y hệt bản production`, async () => {
      const a = await runBlock(OLD_CODE, pageCase)
      const b = await runBlock(V.NEW_CODE, pageCase)
      assert.ok(!b.out.thrown, b.out.thrown)
      assert.deepEqual(b.out, a.out)
      assert.equal(b.out.outcome, pageCase.outcome)
      assert.deepEqual(b.ops.filter(op => op[0] !== 'href'), a.ops, 'thao tác trên trang (ngoài đọc địa chỉ) y hệt')
      assert.equal(b.ops.filter(op => op[0] === 'click').length, pageCase.clicks)
      assert.deepEqual(b.elementCalls, a.elementCalls); assert.deepEqual(b.logs, a.logs)
      assert.equal(b.ops.filter(op => op[0] === 'href').length, pageCase.outcome === 'unavailable' ? 2 : 1, 'đọc địa chỉ đầu bước (+ lần nữa khi không thấy nút)')
    })
  }
  await check('V734 · trang chuyển sang trang xác minh trong lúc chờ nút → FB04 (lần đọc thứ hai), không bấm; bản production ra FB22', async () => {
    const scenario = { url: PROFILE, present: [], onWait: state => { state.url = `${BASE}/checkpoint/1/?next=${next}` } }
    const b = await runBlock(V.NEW_CODE, scenario)
    assert.equal(b.out.errorCode, 'err_fb_checkpoint'); assert.equal(b.out.actionResult.operationState, 'not_committed')
    assert.equal(b.ops.filter(op => op[0] === 'href').length, 2); assert.equal(b.ops.filter(op => op[0] === 'click').length, 0)
    const a = await runBlock(OLD_CODE, scenario)
    assert.equal(a.out.errorCode, 'err_fb_add_friend_unavailable')
  })
  await check('V734 · đã huỷ trước khi bắt đầu: cancelled, không đọc địa chỉ (như bản production)', async () => {
    const a = await runBlock(OLD_CODE, { url: `${BASE}/checkpoint/1/` }, { aborted: true })
    const b = await runBlock(V.NEW_CODE, { url: `${BASE}/checkpoint/1/` }, { aborted: true })
    assert.deepEqual(b.out, a.out); assert.equal(b.out.outcome, 'cancelled'); assert.deepEqual(b.ops, [])
  })
  await check('V734 · nhánh bản cũ (facebookFriendOutcomeVersion khác 1) y hệt bản production trên mọi trang', async () => {
    for (const pageCase of [...LOGIN_PAGES, ...PROFILE_PAGES]) {
      const a = await runBlock(OLD_CODE, pageCase, { version: 0 })
      const b = await runBlock(V.NEW_CODE, pageCase, { version: 0 })
      assert.deepEqual(b.out, a.out, pageCase.key); assert.deepEqual(b.ops, a.ops, pageCase.key); assert.deepEqual(b.logs, a.logs, pageCase.key)
    }
  })
}

// ------------------------------------------------------------------------------------------------ SQL trên PG17
async function sqlChecks() {
  const { startCluster } = require('../fixtures/campaign-outcome-engine/pg-fixture.cjs')
  const { buildFacebookFixture, applyFacebookMigrations, FACEBOOK_POLICY_MIGRATIONS, readMigration } = require('./fixture.cjs')
  const cluster = startCluster({ port: PORT, label: 'aka-fb-v734-', timeoutMs: 600_000 })
  const db = await cluster.connect()
  const q = async (sql, args = []) => (await db.query(sql, args)).rows
  const one = async (sql, args = []) => (await q(sql, args))[0]
  const migration = readMigration(`${V.NAME}.sql`)
  const rollback = readMigration(`${V.ROLLBACK_NAME}.sql`)
  const expectRefused = async (sql, pattern) => {
    let error = null
    try { await db.query(sql) } catch (e) { error = e }
    await db.query('ROLLBACK').catch(() => {})
    assert.ok(error, 'phải bị từ chối')
    assert.match(error.message, pattern)
  }
  const blockMd5 = async id => (await one(`SELECT md5(code) AS m FROM public.auto_blocks WHERE id = $1`, [id])).m
  const stepMd5 = async () => (await one(`SELECT reviewed_code_md5 AS m FROM public.auto_engine_block_steps WHERE id = 17`)).m
  const ID = LIVE.block.id
  const SOURCE = LIVE.source.id
  try {
    await buildFacebookFixture(db)
    await applyFacebookMigrations(db)
    await applyFacebookMigrations(db, FACEBOOK_POLICY_MIGRATIONS)
    await db.query(`CREATE SCHEMA IF NOT EXISTS supabase_migrations;
      CREATE TABLE IF NOT EXISTS supabase_migrations.schema_migrations (version text PRIMARY KEY, statements text[], name text, created_by text)`)
    // Cặp block như production (V560 chép 39 → 2856, hai bản cùng code), dòng danh mục bước 17, thêm một block khác để kiểm không bị đụng.
    await db.query(`INSERT INTO public.auto_blocks (id, name, code, category) VALUES ($1, $2, $3, 'facebook'), ($4, $5, $3, 'facebook'),
      (2851, '[engine] fb_comment_at_position', 'return 1', 'facebook')`, [SOURCE, LIVE.source.name, OLD_CODE, ID, LIVE.block.name])
    await db.query(`INSERT INTO public.auto_engine_block_copies (engine_block_id, source_block_id, source_md5_at_copy, engine_md5_at_copy)
      VALUES ($1, $2, $3, $3)`, [ID, SOURCE, V.OLD_MD5])
    await db.query(`DELETE FROM public.auto_engine_block_steps WHERE id = 17 OR block_id = $1`, [ID])
    await db.query(`INSERT INTO public.auto_engine_block_steps (id, block_id, step_kind, action_code, commit_level, send_ops, result_mode, reviewed_code_md5)
      VALUES (17, $1, 'delivery', 'fb_add_friend', 1, '[]'::jsonb, 'action_result', $2)`, [ID, V.OLD_MD5])
    const other = await blockMd5(2851)

    await check('DB thử có đúng cặp block production (2856 = 39 = e8712f55…) và bước 17 duyệt md5 đó; code lưu giữ nguyên CR', async () => {
      assert.equal(await blockMd5(ID), V.OLD_MD5); assert.equal(await blockMd5(SOURCE), V.OLD_MD5); assert.equal(await stepMd5(), V.OLD_MD5)
      assert.equal((await one(`SELECT code FROM public.auto_blocks WHERE id = $1`, [ID])).code, OLD_CODE)
    })

    await check('DB nhận thẳng mã block trả (direct) cho fb_add_friend: FB04 / FB43; chính sách hiệu lực về hàng đợi, dừng tài khoản, đổi đăng nhập', async () => {
      for (const [code, publicCode, login] of [[V.CHECKPOINT_CODE, 'FB04', 'checkpoint'], [V.LOGGED_OUT_CODE, 'FB43', 'logged_out']]) {
        const row = await one(`SELECT c.error_code, c.matched_by, e.public_code FROM public.aka_agent_engine_classify_signal('facebook', 'fb_add_friend',
          'before_send', $1::jsonb) c JOIN public.auto_error e ON e.error_code = c.error_code`, [JSON.stringify({ kind: 'block', code, errorCode: code })])
        assert.deepEqual([row.error_code, row.matched_by, row.public_code], [code, 'direct', publicCode])
        const p = (await one(`SELECT to_jsonb(p) AS j FROM public.aka_agent_engine_resolve_policy($1, NULL, 'fb_add_friend', NULL, 'desktop', 'before_send') p`, [code])).j
        assert.deepEqual([p.target_effect, p.login_effect, p.run_effect, p.target_streak_effect, p.quota_effect],
          ['requeue', login, 'stop_account', 'ignore', 'no_count'])
      }
    })

    await check('preflight: block / danh mục bước / bộ cũ / mã / chính sách riêng / sổ lệch thì từ chối, không đổi gì', async () => {
      await db.query(`UPDATE public.auto_blocks SET code = code || ' ' WHERE id = $1`, [ID])
      await expectRefused(migration, /không còn đúng bản production/)
      await db.query(`UPDATE public.auto_blocks SET code = $1 WHERE id = $2`, [OLD_CODE, ID])
      await db.query(`UPDATE public.auto_engine_block_steps SET reviewed_code_md5 = md5('x') WHERE id = 17`)
      await expectRefused(migration, /dòng danh mục bước 17 của block 2856 khác bản đã đọc/)
      await db.query(`UPDATE public.auto_engine_block_steps SET reviewed_code_md5 = $1 WHERE id = 17`, [V.OLD_MD5])
      await db.query(`UPDATE public.auto_blocks SET code = code || ' ' WHERE id = $1`, [SOURCE])
      await expectRefused(migration, /block bộ cũ 39 khác bản đã đọc/)
      await db.query(`UPDATE public.auto_blocks SET code = $1 WHERE id = $2`, [OLD_CODE, SOURCE])
      await db.query(`UPDATE public.auto_error SET is_active = false WHERE error_code = $1`, [V.LOGGED_OUT_CODE])
      await expectRefused(migration, /chưa có hoặc đang tắt trong auto_error/)
      await db.query(`UPDATE public.auto_error SET is_active = true WHERE error_code = $1`, [V.LOGGED_OUT_CODE])
      const pol = await one(`SELECT id FROM public.auto_outcome_policies WHERE error_code = $1 AND is_active AND action_code IS NULL AND campaign_action_id IS NULL`, [V.CHECKPOINT_CODE])
      await db.query(`UPDATE public.auto_outcome_policies SET run_effect = 'continue' WHERE id = $1`, [pol.id])
      await expectRefused(migration, /chính sách chung .* khác bản đã đọc/)
      await db.query(`UPDATE public.auto_outcome_policies SET run_effect = 'stop_account' WHERE id = $1`, [pol.id])
      await db.query(`INSERT INTO supabase_migrations.schema_migrations (version, name) VALUES ('29990101000000', 'migration_v734_thu')`)
      await expectRefused(migration, /V734 đã có trong sổ migration/)
      await db.query(`DELETE FROM supabase_migrations.schema_migrations WHERE version = '29990101000000'`)
      assert.equal(await blockMd5(ID), V.OLD_MD5); assert.equal(await blockMd5(SOURCE), V.OLD_MD5); assert.equal(await stepMd5(), V.OLD_MD5)
    })

    await check('apply: block 2856 = bản V734 (giữ CR nhánh bản cũ), bước 17 duyệt md5 mới; bộ cũ 39, sổ chép, block khác không đổi; apply lại bị từ chối', async () => {
      await db.query(migration)
      assert.equal(await blockMd5(ID), V.NEW_MD5)
      assert.equal((await one(`SELECT code FROM public.auto_blocks WHERE id = $1`, [ID])).code, V.NEW_CODE)
      assert.equal(await stepMd5(), V.NEW_MD5)
      assert.equal(await blockMd5(SOURCE), V.OLD_MD5, 'bộ cũ không đổi')
      assert.equal(await blockMd5(2851), other, 'block khác không đổi')
      assert.deepEqual(await one(`SELECT source_md5_at_copy, engine_md5_at_copy FROM public.auto_engine_block_copies WHERE engine_block_id = $1`, [ID]),
        { source_md5_at_copy: V.OLD_MD5, engine_md5_at_copy: V.OLD_MD5 })
      await expectRefused(migration, /không còn đúng bản production/)
    })

    await check('gỡ: về đúng code production (cả CR) và md5 bước 17 cũ; gỡ lại bị từ chối; apply lại được', async () => {
      await db.query(rollback)
      assert.equal(await blockMd5(ID), V.OLD_MD5); assert.equal(await stepMd5(), V.OLD_MD5)
      assert.equal((await one(`SELECT code FROM public.auto_blocks WHERE id = $1`, [ID])).code, OLD_CODE)
      await expectRefused(rollback, /không phải bản V734/)
      await db.query(migration)
      assert.equal(await blockMd5(ID), V.NEW_MD5); assert.equal(await stepMd5(), V.NEW_MD5)
    })
  } finally {
    await db.end().catch(() => {})
    cluster.stop()
  }
}

async function main() {
  await check('bộ sinh: code mới dựng được; gỡ chỗ sửa ra đúng code production; nhánh bản cũ (CRLF) giữ nguyên; migration / bản gỡ không có CR', async () => {
    assert.equal(md5(OLD_CODE), 'e8712f551ee23df11353fca29c15525a')
    assert.equal(V.OLD_CODE, OLD_CODE)
    let back = V.NEW_CODE
    for (const edit of [...V.EDITS].reverse()) back = back.replace(edit.to, () => edit.from)
    assert.equal(back, OLD_CODE)
    assert.equal(md5(V.NEW_CODE), V.NEW_MD5)
    assert.equal(V.NEW_CODE.normalize('NFC'), V.NEW_CODE)
    new Function('page', 'helpers', 'vars', 'input', 'signal', `return (async () => {\n${V.NEW_CODE}\n})`)
    const oldLines = OLD_CODE.split('\n'), newLines = V.NEW_CODE.split('\n')
    assert.deepEqual(oldLines.filter(line => !newLines.includes(line)), [], 'không dòng cũ nào bị đổi / bỏ')
    const legacyEnd = OLD_CODE.indexOf('\nconst cancelled = ')
    assert.equal(V.NEW_CODE.slice(0, legacyEnd), OLD_CODE.slice(0, legacyEnd))
    assert.equal((V.NEW_CODE.match(/\r/g) || []).length, 18)
    assert.ok(!V.migration.includes('\r') && !V.rollback.includes('\r'))
    const at = V.NEW_CODE.indexOf('const atStart = await loginPageState()')
    assert.ok(at > 0 && at < V.NEW_CODE.indexOf("await helpers.element('fb_add_friend_button')", V.NEW_CODE.indexOf('\nconst cancelled = ')), 'đọc trang trước lần đọc element đầu tiên')
    assert.ok(V.NEW_CODE.indexOf('const afterWait = await loginPageState()') < V.NEW_CODE.indexOf("outcome: 'unavailable'"), 'đọc lại trang trước khi trả FB22')
  })
  if (ONLY !== 'sql') await blockChecks()
  if (ONLY !== 'block') await sqlChecks()
  console.log(`\n${checks} kiểm tra đạt${failed ? `, ${failed} lỗi` : ''}`)
  process.exit(failed ? 1 : 0)
}

main().catch(error => { console.error(error); process.exit(1) })
