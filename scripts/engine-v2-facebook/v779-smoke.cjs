#!/usr/bin/env node
// Kiểm V779 (anh chốt 13/12/2026 "Làm đi"): tìm ra người mà danh sách hội thoại đã lọc trống thì báo như không tìm thấy khách (FB23) ngay ở bước
// chọn dòng, giữ ô tìm kiếm cho ảnh; trước đây đi tiếp tới bước đọc tên khung chat rồi báo FB24. Không chạm DB thật, không vào Facebook.
// A. PostgreSQL 17 cục bộ: nguyên văn migration / bản gỡ (như bài kiểm V777).
// B. Chromium, hộp thư giả của bài kiểm V773: mọi ca V773 như V777 từng bước; ca danh sách trống ra not_found; danh sách có dòng mà không đúng tên
//    vẫn ra FB24 như V777.
// C. Cố tình làm hỏng: mỗi bản hỏng phải bị ít nhất một ca bắt được.
//   CHROMIUM_PATH=<Chrome> LC_ALL=C node scripts/engine-v2-facebook/v779-smoke.cjs        (V779_ONLY=sql | chromium)
'use strict'
const assert = require('node:assert/strict')
const { createHash } = require('node:crypto')
const fs = require('node:fs')
const path = require('node:path')
const { ROOT, startCluster } = require('../fixtures/campaign-outcome-engine/pg-fixture.cjs')
const { LIVE } = require('../build-v591-sql.cjs')
const V774 = require('../build-v774-sql.cjs')
const V777 = require('../build-v777-sql.cjs')
const V = require('../build-v779-sql.cjs')

const md5 = text => createHash('md5').update(text, 'utf8').digest('hex')
const only = process.env.V779_ONLY || ''

// ---------------------------------------------------------------- A. PostgreSQL
async function sqlPart() {
  for (const [name, body] of [[V.NAME, V.migration], [V.ROLLBACK_NAME, V.rollback]]) {
    assert.equal(fs.readFileSync(path.join(ROOT, 'migrations', name + '.sql'), 'utf8'), body, 'tệp SQL = bản sinh')
  }
  const { connect, stop } = startCluster({ port: Number(process.env.V779_TEST_PORT || 55779), label: 'aka-v779-', timeoutMs: 90000 })
  const db = await connect()
  try {
    await db.query(`CREATE SCHEMA supabase_migrations;
      CREATE TABLE supabase_migrations.schema_migrations (name text);
      CREATE TABLE auto_blocks (id bigint PRIMARY KEY, name text, code text, updated_at timestamptz);
      CREATE TABLE auto_engine_block_copies (engine_block_id bigint PRIMARY KEY, source_block_id bigint);
      CREATE TABLE auto_engine_block_steps (id bigint PRIMARY KEY, block_id bigint, action_code text, commit_level int, reviewed_code_md5 text, updated_at timestamptz);
      INSERT INTO auto_engine_block_copies VALUES (2885, 2679);
      INSERT INTO auto_engine_block_steps VALUES (20,2885,'fb_message_page_inbox_customer',1,'${V.BLOCK.oldMd5}'),(21,1,'khac',3,'x')`)
    await db.query("INSERT INTO auto_blocks VALUES (2679,'fb_send_page_inbox_message',$1),(2885,$2,$3),(1,'khac','return 1')",
      [LIVE.block.code, V.BLOCK.name, V.OLD_CODE])
    const state = async () => (await db.query(`SELECT b.id::int, md5(b.code) code, (SELECT json_agg(s.reviewed_code_md5) FROM auto_engine_block_steps s
      WHERE s.block_id=b.id) steps FROM auto_blocks b ORDER BY b.id`)).rows
    const before = await state()
    const refused = async (script, pattern) => {
      await assert.rejects(db.query(script), pattern)
      await db.query('ROLLBACK')
    }
    await refused(V.rollback, /block hoặc bước/)
    for (const [update, pattern] of [
      ["INSERT INTO supabase_migrations.schema_migrations VALUES ('migration_v779_other')", /trong sổ/],
      ["UPDATE auto_blocks SET code=code||' ' WHERE id=2885", /block hoặc bước/],
      ["UPDATE auto_blocks SET code=code||' ' WHERE id=2679", /block hoặc bước/],
      ['UPDATE auto_engine_block_steps SET commit_level=2 WHERE id=20', /block hoặc bước/],
      ["UPDATE auto_engine_block_steps SET reviewed_code_md5='x' WHERE id=20", /block hoặc bước/],
      ["INSERT INTO auto_engine_block_steps VALUES (22,2885,'khac',1,'x')", /block hoặc bước/]
    ]) {
      await refused(V.migration.replace('BEGIN;', `BEGIN; ${update};`), pattern)
      assert.deepEqual(await state(), before)
    }
    await db.query(V.migration.replace(/COMMIT;\s*$/, 'ROLLBACK;'))
    assert.deepEqual(await state(), before)
    await db.query(V.migration)
    assert.deepEqual(await state(), before.map(b => b.id === 2885 ? { ...b, code: V.NEW_MD5, steps: [V.NEW_MD5] } : b))
    assert.equal((await db.query('SELECT code FROM auto_blocks WHERE id=2885')).rows[0].code, V.NEW_CODE)
    await refused(V.migration, /block hoặc bước/)
    await db.query('INSERT INTO supabase_migrations.schema_migrations VALUES ($1)', [V.NAME])
    await db.query(V.rollback)
    assert.deepEqual(await state(), before)
    assert.equal((await db.query('SELECT code FROM auto_blocks WHERE id=2885')).rows[0].code, V.OLD_CODE)
    assert.equal((await db.query('SELECT * FROM supabase_migrations.schema_migrations')).rowCount, 0)
    await refused(V.rollback, /block hoặc bước/)
    await db.query(V.migration)
    assert.equal((await state()).find(b => b.id === 2885).code, V.NEW_MD5)
    console.log('PASS PostgreSQL: từ chối nguồn lệch và chạy lặp, chạy thử ROLLBACK, áp dụng, gỡ về đúng từng byte, áp dụng lại')
  } finally { await db.end().catch(() => {}); stop() }
}

// ---------------------------------------------------------------- B. Hộp thư giả
async function chromiumPart() {
  const T = require('./v773-smoke.cjs')
  const { chromium } = require('playwright')
  const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH, args: ['--no-sandbox'] } : {})
  for (const e of V774.LIVE.elements) if (!T.elements.has(e.name)) T.elements.set(e.name, e.xpath)
  T.elements.set(V774.ELEMENT.name, V774.ELEMENT.xpath)
  const { A, B, C, NAME } = T
  const steps = r => ({ error: r.error, typed: r.typed, sent: r.sent, rowClicks: r.rowClicks, navigations: r.navigations, reads: r.reads,
    searches: r.searches, picks: r.picks })
  let passed = 0
  const show = r => ({ ...steps(r), result: r.result, searchText: r.searchText, shots: r.shots, log: r.log })
  const fail = (label, old, now, error) => { throw new Error(`[${label}] ${error.message}\n${JSON.stringify({ old: show(old), now: show(now) })}`) }
  try {
    const tab = await T.openTab(browser)
    // Mọi ca V773: không ca nào có danh sách đã lọc trống, nên kết quả và mọi bước phải như V777.
    let emptyInOld = 0
    for (const [label, scenario] of T.CASES) {
      const old = await T.run(tab, V777.NEW_CODE, scenario)
      const now = await T.run(tab, V.NEW_CODE, scenario)
      try {
        if (old.result?.rowPick?.rows === 0 && !old.result?.rowPick?.clicks) { emptyInOld++; continue }
        assert.deepEqual(now.result, old.result, 'kết quả như V777')
        assert.deepEqual(steps(now), steps(old), 'nhập, gửi, bấm dòng, mở lại, đọc tên như V777')
        assert.deepEqual([now.searchText, now.shots], [old.searchText, old.shots])
      } catch (error) { fail(label, old, now, error) }
    }
    passed++
    console.log(`PASS Chromium: ${T.CASES.length - emptyInOld} ca V773 như V777 từng bước (${emptyInOld} ca danh sách trống kiểm riêng bên dưới)`)

    const notFound = (label, now, scenario) => {
      assert.equal(now.error, null)
      assert.equal(now.result.reason, 'not_found')
      assert.equal(now.result.error, 'Không tìm thấy khách hàng trong inbox page', 'đúng câu FB23 để app ra mã FB23')
      assert.deepEqual([now.result.ok, now.result.evidenceSample, now.result.emptyList], [false, true, true])
      assert.deepEqual([now.result.rowPick.rows, now.result.rowPick.matches, now.result.rowPick.clicks], [0, 0, 0])
      assert.deepEqual([now.typed, now.sent, now.rowClicks, now.navigations, now.reads], [[], [], 0, [], []], 'không bấm dòng, không mở lại, không đọc tên')
      assert.equal(now.searchText, scenario.name || NAME, 'giữ ô tìm kiếm có tên khách cho ảnh')
      assert.equal(now.result.actionResult, undefined, 'không trả mã thẳng: app ra FB23 theo câu như lượt không tìm thấy')
    }
    // [tên, kịch bản, kiểm]
    const CASES = [
      ['danh sách đã lọc trống: FB23 thay FB24', { emptyList: true }, (old, now, sc) => {
        assert.equal(old.result.reason, 'wrong_conversation', 'V777 báo FB24')
        assert.equal(old.result.rowPick.rows, 0)
        notFound('', now, sc)
        assert.ok(now.searches <= old.searches && now.log.length < old.log.length, 'dừng sớm hơn V777')
      }],
      ['danh sách trống, lọc chậm 4 giây', { emptyList: true, filterDelay: 4000, recent: [] }, (old, now, sc) => notFound('', now, sc)],
      ['danh sách trống, Desktop tự chụp', { emptyList: true, capture: true }, (old, now, sc) => {
        notFound('', now, sc)
        assert.deepEqual(now.shots, [NAME], 'chụp lúc ô tìm kiếm còn tên khách')
      }],
      ['danh sách trống, chụp lỗi vẫn báo FB23', { emptyList: true, capture: 'fail' }, (old, now, sc) => notFound('', now, sc)],
      ['danh sách trống, huỷ lúc chụp', { emptyList: true, capture: 'abort' }, (old, now) => {
        assert.match(now.error || '', /huỷ|Aborted/)
        assert.deepEqual([now.typed, now.sent], [[], []])
      }],
      ['danh sách trống, huỷ lúc đang chờ', { emptyList: true, abortOnPick: 2 }, (old, now) => {
        assert.deepEqual([now.error, now.result, now.rowClicks, now.typed, now.sent], [old.error, old.result, 0, [], []])
        assert.match(now.error || '', /huỷ|Aborted/)
      }],
      ['danh sách có dòng nhưng không đúng tên (chưa lọc): vẫn FB24 như V777', { filterDelay: 'never', recent: [A.id, C.id] }, (old, now) => {
        assert.deepEqual([now.result, steps(now), now.searchText], [old.result, steps(old), old.searchText])
        assert.equal(now.result.reason, 'wrong_conversation')
        assert.equal(now.result.rowPick.rows, 2)
      }],
      ['danh sách chỉ có khách trước: vẫn FB24 như V777', { filterDelay: 'never', recent: [A.id] }, (old, now) => {
        assert.deepEqual([now.result, steps(now)], [old.result, steps(old)])
        assert.equal(now.result.rowPick.rows, 1)
      }],
      ['gửi được', {}, (old, now) => {
        assert.deepEqual([now.result, steps(now), now.searchText], [old.result, steps(old), old.searchText])
        assert.equal(now.result.ok, true)
      }]
    ]
    for (const [label, scenario, check] of CASES) {
      const old = await T.run(tab, V777.NEW_CODE, scenario)
      const now = await T.run(tab, V.NEW_CODE, scenario)
      try { check(old, now, scenario) } catch (error) { fail(label, old, now, error) }
      passed++
      console.log('PASS', label)
    }

    const MUTATIONS = [
      ['bỏ nhánh danh sách trống', '  if (!picked && rowPick.rows === 0) {', '  if (false) {'],
      ['nhận cả danh sách có một dòng', '  if (!picked && rowPick.rows === 0) {', '  if (!picked && rowPick.rows <= 1) {'],
      ['xoá ô tìm kiếm', "    searchNeedsCleanup = false\n    return { error: 'Không tìm thấy khách hàng trong inbox page', reason: 'not_found', emptyList",
        "    return { error: 'Không tìm thấy khách hàng trong inbox page', reason: 'not_found', emptyList"],
      ['không ok:false', ' ...searchExtra, ...evidenceSample() }\n  }\n  if (picked) {', ' ...searchExtra }\n  }\n  if (picked) {'],
      ['câu khác câu FB23', "return { error: 'Không tìm thấy khách hàng trong inbox page', reason: 'not_found', emptyList",
        "return { error: 'Danh sách trống', reason: 'not_found', emptyList"],
      ['không chụp ở Desktop mới', '    if (canCapture) await helpers.captureInboxSearchMiss().catch(() => null)\n    throwIfCancelled()\n    searchNeedsCleanup = false\n    return { error',
        '    throwIfCancelled()\n    searchNeedsCleanup = false\n    return { error']
    ]
    for (const [label, from, to] of MUTATIONS) {
      assert.equal(V.NEW_CODE.split(from).length, 2, label)
      const code = V.NEW_CODE.replace(from, () => to)
      let caught = null
      for (const [name, scenario, check] of CASES) {
        const old = await T.run(tab, V777.NEW_CODE, scenario)
        const now = await T.run(tab, code, scenario)
        try { check(old, now, scenario) } catch { caught = name; break }
      }
      assert.ok(caught, 'không ca nào bắt được bản hỏng: ' + label)
      passed++
      console.log(`PASS bắt được bản hỏng "${label}" ← ${caught}`)
    }
  } finally { await Promise.race([browser.close(), new Promise(resolve => setTimeout(resolve, 5000))]) }
  return passed
}

;(async () => {
  if (!only || only === 'sql') await sqlPart()
  if (only !== 'sql') await chromiumPart()
  console.log(`V779 đạt (migration md5 ${md5(V.migration)}, khối 2885 ${V.BLOCK.oldMd5} → ${V.NEW_MD5})`)
  process.exit(0)
})().catch(error => { console.error(error); process.exit(1) })
