#!/usr/bin/env node
// Kiểm V775 (12/12/2026): lượt FB24 được lấy mẫu ở Desktop 11.8.0 gõ lại tên và bấm lại kết quả tìm kiếm trước khi trả kết quả, để ảnh chụp sau khi
// khối kết thúc thấy danh sách đang lọc. Không chạm DB thật, không vào Facebook.
// A. PostgreSQL 17 cục bộ: nguyên văn migration / bản gỡ (như bài kiểm V773).
// B. Chromium, hộp thư giả của bài kiểm V773: mọi ca V773 vẫn đạt với khối V775; lượt FB24 được lấy mẫu có kết quả y như V774 và để lại ô tìm
//    kiếm đã gõ tên; lượt ngoài mẫu, hết hạn, Desktop tự chụp, lượt gửi được thì y như V774 từng bước.
// C. Cố tình làm hỏng: mỗi bản hỏng phải bị ít nhất một ca bắt được.
//   CHROMIUM_PATH=<Chrome> LC_ALL=C node scripts/engine-v2-facebook/v775-smoke.cjs        (V775_ONLY=sql | chromium)
'use strict'
const assert = require('node:assert/strict')
const { createHash } = require('node:crypto')
const fs = require('node:fs')
const path = require('node:path')
const { ROOT, startCluster } = require('../fixtures/campaign-outcome-engine/pg-fixture.cjs')
const { LIVE } = require('../build-v591-sql.cjs')
const V774 = require('../build-v774-sql.cjs')
const V = require('../build-v775-sql.cjs')

const md5 = text => createHash('md5').update(text, 'utf8').digest('hex')
const only = process.env.V775_ONLY || ''

// ---------------------------------------------------------------- A. PostgreSQL
async function sqlPart() {
  for (const [name, body] of [[V.NAME, V.migration], [V.ROLLBACK_NAME, V.rollback]]) {
    assert.equal(fs.readFileSync(path.join(ROOT, 'migrations', name + '.sql'), 'utf8'), body, 'tệp SQL = bản sinh')
  }
  const { connect, stop } = startCluster({ port: Number(process.env.V775_TEST_PORT || 55775), label: 'aka-v775-', timeoutMs: 90000 })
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
      ["INSERT INTO supabase_migrations.schema_migrations VALUES ('migration_v775_other')", /trong sổ/],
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
  const inWindow = V.EVIDENCE_UNTIL - 3600_000
  const stuck = { ready: null }
  // [tên, kịch bản, lượt V775 có gõ lại tên không]
  const SCENARIOS = [
    ['FB24 mẫu: hai dòng cùng tên khách, không bấm dòng nào', { id: 75, people: [A, B, D], filterDelay: 'never', epoch: inWindow }, true],
    ['FB24 mẫu: danh sách lọc không ra dòng', { id: 75, filterDelay: 'never', recent: [A.id], epoch: inWindow }, true],
    ['FB24 mẫu: bấm dòng xong khung chat là người khác', { id: 75, rowOpens: A.id, epoch: inWindow }, true],
    ['FB24 mẫu: tìm lại bằng tên rút gọn, khung chat mở người khác', { id: 75, people: [A, { ...B, middle: true }, C], rowOpens: A.id, epoch: inWindow }, true],
    ['FB24 mẫu: khung chat kẹt, mở lại vẫn kẹt', { id: 75, loads: [stuck], epoch: inWindow }, true],
    ['FB24 ngoài mẫu', { id: 76, people: [A, B, D], filterDelay: 'never', epoch: inWindow }, false],
    ['FB24 hết hạn lấy mẫu', { id: 75, people: [A, B, D], filterDelay: 'never', epoch: V.EVIDENCE_UNTIL + 1 }, false],
    ['FB24 Desktop tự chụp', { id: 75, people: [A, B, D], filterDelay: 'never', capture: true, epoch: inWindow }, false],
    ['lượt gửi được trong mẫu', { id: 75, epoch: inWindow }, false],
    ['FB23 mẫu (không đổi)', { id: 70, search: ['blank'], epoch: inWindow }, false]
  ]
  // Lúc chụp ô tìm kiếm còn tên khách: bấm lại kết quả tìm kiếm thì trang ghi đúng tên người vào ô (như Facebook). Đã tìm bằng tên rút gọn mà
  // gõ lại nguyên tên thì Facebook không ra kết quả nào, không bấm lại được (ca hỏng bắt bằng số lần bấm kết quả).
  const typedText = scenario => scenario.name || NAME
  const strip = r => ({ result: r.result, error: r.error, typed: r.typed, sent: r.sent, rowClicks: r.rowClicks, navigations: r.navigations, reads: r.reads })
  let passed = 0
  try {
    const tab = await T.openTab(browser)
    for (const item of T.CASES) await T.runCase(tab, V.NEW_CODE, item)
    console.log('PASS Chromium:', T.CASES.length, 'ca của bài kiểm V773 vẫn đạt với khối V775')

    for (const [label, scenario, refilter] of SCENARIOS) {
      const old = await T.run(tab, V774.NEW_CODE, scenario)
      const now = await T.run(tab, V.NEW_CODE, scenario)
      try {
        assert.deepEqual(strip(now), strip(old), 'kết quả, nhập, gửi, bấm dòng, mở lại, đọc tên y như V774')
        assert.ok(now.sent.length === 0 || label.startsWith('lượt gửi được'))
        if (refilter) {
          assert.equal(now.result?.reason, 'wrong_conversation')
          assert.deepEqual([now.result.ok, now.result.evidenceSample], [false, true])
          assert.equal(old.searchText, '', 'V774 để ô tìm kiếm trống khi chụp')
          assert.equal(now.searchText, typedText(scenario), 'V775 để lại ô tìm kiếm đã gõ tên lúc chụp')
          assert.equal(now.searches, old.searches + 1, 'gõ lại đúng một lần')
          assert.equal(now.picks.length, old.picks.length + 1, 'bấm lại kết quả tìm kiếm đúng một lần')
          assert.equal(now.rowClicks, old.rowClicks, 'không bấm thêm dòng hội thoại')
        } else {
          assert.deepEqual([now.searchText, now.searches, now.picks], [old.searchText, old.searches, old.picks], 'y như V774')
          assert.deepEqual(now.log, old.log)
        }
        passed++
        console.log('PASS', label)
      } catch (error) {
        error.message = `[${label}] ${error.message}\n${JSON.stringify({ old: { ...strip(old), searchText: old.searchText }, now: { ...strip(now), searchText: now.searchText } })}`
        throw error
      }
    }

    // Lỗi ở bước gõ lại / bị huỷ giữa chừng: vẫn trả đúng kết quả FB24, không ném lỗi.
    const base = SCENARIOS[0][1]
    const broken = await T.run(tab, V.NEW_CODE.replace("const typed = await dom('setSearchText', { selector: searchInputXpath, text })",
      () => "const typed = await (async () => { throw new Error('Script failed to execute') })()"), base)
    assert.deepEqual([broken.error, broken.result?.reason, broken.result?.evidenceSample], [null, 'wrong_conversation', true])
    const aborted = await T.run(tab, V.NEW_CODE, { ...base, abortOnSearch: 2 })
    assert.deepEqual([aborted.error, aborted.result?.reason, aborted.typed, aborted.sent], [null, 'wrong_conversation', [], []])
    passed += 2
    console.log('PASS lỗi hoặc huỷ lúc gõ lại: vẫn trả FB24, không nhập, không gửi')

    const MUTATIONS = [
      ['không gõ lại', 'if (unverified.evidenceSample) await refilterForEvidence()', 'if (false) await refilterForEvidence()'],
      ['gõ lại cả lượt ngoài mẫu', 'if (unverified.evidenceSample) await refilterForEvidence()', 'await refilterForEvidence()'],
      ['không bấm lại kết quả tìm kiếm', "await dom('clickExactSearchResult', { ...searchQuery, unique: !!searchExtra.searchRetry })", 'null'],
      ['gõ lại nguyên tên khi đã tìm bằng tên rút gọn', "searchExtra.searchRetry.kind === 'short'", "searchExtra.searchRetry.kind === 'x'"],
      ['lỗi lúc gõ lại làm hỏng kết quả', '    } catch (error) {}\n  }\n  if (!verified) {', '    } catch (error) { throw error }\n  }\n  if (!verified) {']
    ]
    for (const [label, from, to] of MUTATIONS) {
      assert.equal(V.NEW_CODE.split(from).length, 2, label)
      const code = V.NEW_CODE.replace(from, () => to)
      let caught = null
      for (const [name, scenario, refilter] of [...SCENARIOS, ['huỷ lúc gõ lại', { ...base, abortOnSearch: 2 }, true]]) {
        const old = await T.run(tab, V774.NEW_CODE, scenario)
        const now = await T.run(tab, code, scenario)
        const same = JSON.stringify(strip(now)) === JSON.stringify(strip(old))
        const want = refilter ? name === 'huỷ lúc gõ lại' ? now.error === null : now.searchText !== '' && now.searches === old.searches + 1
            && now.picks.length === old.picks.length + 1 && now.searchText === typedText(scenario)
          : now.searchText === old.searchText && now.searches === old.searches
        if (!same || !want) { caught = name; break }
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
  console.log(`V775 đạt (migration md5 ${md5(V.migration)}, khối 2885 ${V.BLOCK.oldMd5} → ${V.NEW_MD5})`)
  process.exit(0)
})().catch(error => { console.error(error); process.exit(1) })
