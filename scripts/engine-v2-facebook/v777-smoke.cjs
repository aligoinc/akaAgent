#!/usr/bin/env node
// Kiểm V777 (anh chốt 12/12/2026 "Chụp mọi lỗi"): mọi lượt hộp thư Page không gửi được (FB23, FB24, FB61) trả ok:false để app chụp ảnh khách bấm "Xem".
// Không chạm DB thật, không vào Facebook.
// A. PostgreSQL 17 cục bộ: nguyên văn migration / bản gỡ (như bài kiểm V775).
// B. Chromium, hộp thư giả của bài kiểm V773: mọi ca V773 chạy như V776, chỉ khác ok:false ở lượt không gửi được (kèm ô tìm kiếm còn tên / gõ lại tên
//    để ảnh thấy đúng chỗ); lượt gửi được và lượt khối ném lỗi y như V776 từng bước. Không còn phụ thuộc mã data, hạn lấy mẫu hay Desktop tự chụp.
// C. Cố tình làm hỏng: mỗi bản hỏng phải bị ít nhất một ca bắt được.
//   CHROMIUM_PATH=<Chrome> LC_ALL=C node scripts/engine-v2-facebook/v777-smoke.cjs        (V777_ONLY=sql | chromium)
'use strict'
const assert = require('node:assert/strict')
const { createHash } = require('node:crypto')
const fs = require('node:fs')
const path = require('node:path')
const { ROOT, startCluster } = require('../fixtures/campaign-outcome-engine/pg-fixture.cjs')
const { LIVE } = require('../build-v591-sql.cjs')
const V774 = require('../build-v774-sql.cjs')
const V776 = require('../build-v776-sql.cjs')
const V = require('../build-v777-sql.cjs')

const md5 = text => createHash('md5').update(text, 'utf8').digest('hex')
const only = process.env.V777_ONLY || ''

// ---------------------------------------------------------------- A. PostgreSQL
async function sqlPart() {
  for (const [name, body] of [[V.NAME, V.migration], [V.ROLLBACK_NAME, V.rollback]]) {
    assert.equal(fs.readFileSync(path.join(ROOT, 'migrations', name + '.sql'), 'utf8'), body, 'tệp SQL = bản sinh')
  }
  const { connect, stop } = startCluster({ port: Number(process.env.V777_TEST_PORT || 55777), label: 'aka-v777-', timeoutMs: 90000 })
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
      ["INSERT INTO supabase_migrations.schema_migrations VALUES ('migration_v777_other')", /trong sổ/],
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
  const D = { id: '100000000000004', name: NAME }
  const late = Date.UTC(2026, 11, 16) // sau hạn lấy mẫu của V773–V776
  const steps = r => ({ error: r.error, typed: r.typed, sent: r.sent, rowClicks: r.rowClicks, navigations: r.navigations, reads: r.reads })
  const withoutEvidence = result => { if (!result) return result; const { ok, evidenceSample, ...rest } = result; return rest }
  // Lượt FB24 dừng ở bước xác minh tên (chưa tới bước chuẩn bị nội dung; khung chat đổi lúc đang gửi thì không): gõ lại tên và bấm lại kết quả
  // tìm kiếm, như lượt mẫu V775.
  const refilters = r => r.result?.reason === 'wrong_conversation' && !r.log.includes('prepare')
  // Ô tìm kiếm lúc chụp: FB23 và FB61 giữ chữ đã tìm, FB24 gõ lại chữ đã tìm ra khách.
  const typedText = scenario => scenario.name || NAME
  let passed = 0
  const fail = (label, old, now, error) => {
    throw new Error(`[${label}] ${error.message}\n${JSON.stringify({ old: { ...steps(old), result: old.result, searchText: old.searchText, searches: old.searches, picks: old.picks, log: old.log }, now: { ...steps(now), result: now.result, searchText: now.searchText, searches: now.searches, picks: now.picks, log: now.log } })}`)
  }
  try {
    const tab = await T.openTab(browser)
    // Mọi ca V773 (cùng mã data 77, ngoài mẫu 1/3 của V776): kết quả và mọi bước như V776, chỉ thêm ok:false ở lượt không gửi được.
    const counts = { fail: 0, sent: 0, thrown: 0 }
    for (const [label, scenario] of T.CASES) {
      const old = await T.run(tab, V776.NEW_CODE, scenario)
      const now = await T.run(tab, V.NEW_CODE, scenario)
      try {
        assert.deepEqual(withoutEvidence(now.result), withoutEvidence(old.result), 'kết quả (trừ ok:false) như V776')
        assert.deepEqual(steps(now), steps(old), 'nhập, gửi, bấm dòng, mở lại, đọc tên như V776')
        if (now.error) { counts.thrown++; assert.deepEqual([now.searchText, now.searches, now.picks], [old.searchText, old.searches, old.picks]) }
        else if (now.result.ok === true) { counts.sent++; assert.deepEqual([now.searchText, now.searches, now.picks, now.log], [old.searchText, old.searches, old.picks, old.log]) }
        else {
          counts.fail++
          assert.deepEqual([now.result.ok, now.result.evidenceSample], [false, true], 'lượt không gửi được trả ok:false')
          const reason = now.result.reason
          if (reason === 'not_found' || reason === 'duplicate_name') {
            // Tìm lại bị lỗi trang sau khi đã xoá ô tìm kiếm thì ô trống (như lượt mẫu V772); còn lại giữ chữ đã tìm.
            if (!scenario.abortOnSearch && !now.result.searchRetry?.failed) assert.notEqual(now.searchText, '', 'giữ ô tìm kiếm cho ảnh')
          } else if (refilters(now)) {
            assert.equal(now.searches, old.searches + (old.result.evidenceSample ? 0 : 1), 'gõ lại tên một lần')
          }
        }
      } catch (error) { fail(label, old, now, error) }
    }
    passed++
    console.log(`PASS Chromium: ${T.CASES.length} ca V773 như V776 (${counts.sent} gửi được, ${counts.thrown} lỗi khối, ${counts.fail} không gửi được thêm ok:false)`)

    // [tên, kịch bản, lý do mong đợi]
    const SCENARIOS = [
      ['FB23 ngoài mẫu (mã data 77)', { id: 77, search: ['blank'] }, 'not_found'],
      ['FB23 tên 3 chữ, ngoài mẫu 1/10', { id: 72, search: ['blank'], name: 'Khách Cần Nhắn Thử' }, 'not_found'],
      ['FB23 sau hạn lấy mẫu', { id: 75, search: ['blank'], epoch: late }, 'not_found'],
      ['FB23 Desktop tự chụp', { id: 75, search: ['blank'], capture: true }, 'not_found'],
      ['FB61 hai dòng cùng tên khách', { id: 77, people: [A, B, D], filterDelay: 'never', recent: [B.id, D.id] }, 'duplicate_name'],
      ['FB61 khung chat đang là khách trước cùng tên', { id: 77, people: [{ ...A, name: NAME }, B, D], before: A.id, filterDelay: 'never' }, 'duplicate_name'],
      ['FB24 danh sách lọc không ra dòng, ngoài mẫu', { id: 77, filterDelay: 'never', recent: [A.id, C.id] }, 'wrong_conversation'],
      ['FB24 bấm dòng xong khung chat là người khác, sau hạn', { id: 77, rowOpens: A.id, epoch: late }, 'wrong_conversation'],
      ['FB24 đổi khung chat lúc đang gõ tin', { id: 77, on: { typed: A.id } }, 'wrong_conversation'],
      ['gửi được', { id: 77 }, null]
    ]
    for (const [label, scenario, reason] of SCENARIOS) {
      const old = await T.run(tab, V776.NEW_CODE, scenario)
      const now = await T.run(tab, V.NEW_CODE, scenario)
      try {
        assert.deepEqual(steps(now), steps(old))
        assert.deepEqual(withoutEvidence(now.result), withoutEvidence(old.result))
        if (!reason) {
          assert.deepEqual([now.result.ok, now.sent.length, now.searchText, now.log], [true, 1, old.searchText, old.log])
        } else {
          assert.equal(now.result.reason, reason)
          assert.deepEqual([now.result.ok, now.result.evidenceSample], [false, true])
          assert.deepEqual([old.result.ok, old.result.evidenceSample], [undefined, undefined], 'V776 không có ảnh ở lượt này')
          assert.deepEqual([now.sent, now.typed.length === old.typed.length], [[], true])
          if (reason === 'not_found' || reason === 'duplicate_name') {
            assert.equal(old.searchText, '', 'V776 xoá ô tìm kiếm')
            // Ô còn đúng chữ đã tìm lần cuối: tên từ 3 chữ tìm lại bằng chữ đầu + chữ cuối.
            const words = typedText(scenario).split(' ')
            const last = now.result.searchRetry?.kind === 'short' ? words[0] + ' ' + words[words.length - 1] : typedText(scenario)
            assert.equal(now.searchText, last, 'V777 giữ ô tìm kiếm còn chữ đã tìm')
            assert.notEqual(now.searchText, '')
            assert.equal(now.searches, old.searches, 'không gõ thêm')
          } else if (refilters(now)) {
            assert.equal(now.searchText, typedText(scenario), 'FB24 gõ lại tên để ảnh thấy danh sách đã lọc')
            assert.equal(now.searches, old.searches + 1)
            assert.equal(now.picks.length, old.picks.length + 1)
          } else {
            assert.deepEqual([now.searchText, now.searches, now.picks], [old.searchText, old.searches, old.picks], 'đổi khung chat lúc gửi: chỉ thêm ok:false')
          }
          if (reason === 'duplicate_name') assert.deepEqual(now.result.actionResult, old.result.actionResult, 'mã FB61 như V776')
        }
        passed++
        console.log('PASS', label)
      } catch (error) { fail(label, old, now, error) }
    }

    const MUTATIONS = [
      ['vẫn lấy mẫu theo mã data', 'const evidenceSample = () => ({ ok: false, evidenceSample: true })',
        'const evidenceSample = every => Number(vars.inputDataId) % (every || 3) === 0 ? { ok: false, evidenceSample: true } : {}'],
      ['FB61 không ok:false', '      ...evidenceSample(), error: duplicateMessage,', '      error: duplicateMessage,'],
      ['FB61 xoá ô tìm kiếm', '    searchNeedsCleanup = false\n    return {\n      ...evidenceSample(), error: duplicateMessage,', '    return {\n      ...evidenceSample(), error: duplicateMessage,'],
      ['FB24 đổi khung chat không ok:false', '      ...evidenceSample()\n    }', '      ...(!changed ? evidenceSample() : {})\n    }'],
      ['ok:false cả lượt gửi được', "  return { ok: true, customerName, customerPsid, imageCount: images.length, headerCheck, ...searchExtra }",
        "  return { ok: true, customerName, customerPsid, imageCount: images.length, headerCheck, ...searchExtra, ...evidenceSample() }"]
    ]
    for (const [label, from, to] of MUTATIONS) {
      assert.equal(V.NEW_CODE.split(from).length, 2, label)
      const code = V.NEW_CODE.replace(from, () => to)
      let caught = null
      for (const [name, scenario, reason] of SCENARIOS) {
        const now = await T.run(tab, code, scenario)
        const good = await T.run(tab, V.NEW_CODE, scenario)
        const same = JSON.stringify({ ...steps(now), result: now.result, searchText: now.searchText }) ===
          JSON.stringify({ ...steps(good), result: good.result, searchText: good.searchText })
        if (!same || (reason && now.result?.ok !== false) || (!reason && now.result?.ok !== true)) { caught = name; break }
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
  console.log(`V777 đạt (migration md5 ${md5(V.migration)}, khối 2885 ${V.BLOCK.oldMd5} → ${V.NEW_MD5})`)
  process.exit(0)
})().catch(error => { console.error(error); process.exit(1) })
