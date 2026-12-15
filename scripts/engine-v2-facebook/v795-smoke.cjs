#!/usr/bin/env node
// Kiểm V795 (anh chốt 15/12/2026 "Làm đi", "Làm cả hai"): danh sách hội thoại đã lọc chia mục thì bỏ dòng dưới mục bình luận; chỉ lấy
// dòng nằm trong danh sách hội thoại (không lấy bình luận trong bài viết đang mở ở khung giữa). Chỉ bỏ mục nhận ra chắc là bình luận /
// Instagram / WhatsApp; mục lạ giữ như V779. Không chạm DB thật, không vào Facebook.
// A. PostgreSQL 17 cục bộ: nguyên văn migration / bản gỡ (như bài kiểm V779).
// B. Chromium, hộp thư giả của bài kiểm V773 (thêm mục, bài viết ở khung giữa theo ảnh chẩn đoán yêu cầu 120):
//    mọi ca V773 + ca V779 như V779 từng bước; một dòng Messenger kèm dòng bình luận cùng tên thì gửi được (V779 báo FB61);
//    chỉ có dòng bình luận thì FB23 (V779 bấm dòng bình luận, mở bài viết, báo FB24); hai dòng Messenger trùng tên vẫn FB61.
// C. Cố tình làm hỏng: mỗi bản hỏng phải bị ít nhất một ca bắt được.
//   CHROMIUM_PATH=<Chrome> LC_ALL=C node scripts/engine-v2-facebook/v795-smoke.cjs        (V795_ONLY=sql | chromium)
'use strict'
const assert = require('node:assert/strict')
const { createHash } = require('node:crypto')
const fs = require('node:fs')
const path = require('node:path')
const { ROOT, startCluster } = require('../fixtures/campaign-outcome-engine/pg-fixture.cjs')
const { LIVE } = require('../build-v591-sql.cjs')
const V774 = require('../build-v774-sql.cjs')
const V779 = require('../build-v779-sql.cjs')
const V = require('../build-v795-sql.cjs')

const md5 = text => createHash('md5').update(text, 'utf8').digest('hex')
const only = process.env.V795_ONLY || ''

// ---------------------------------------------------------------- A. PostgreSQL
async function sqlPart() {
  for (const [name, body] of [[V.NAME, V.migration], [V.ROLLBACK_NAME, V.rollback]]) {
    assert.equal(fs.readFileSync(path.join(ROOT, 'migrations', name + '.sql'), 'utf8'), body, 'tệp SQL = bản sinh')
  }
  const { connect, stop } = startCluster({ port: Number(process.env.V795_TEST_PORT || 55795), label: 'aka-v795-', timeoutMs: 90000 })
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
      ["INSERT INTO supabase_migrations.schema_migrations VALUES ('migration_v795_other')", /trong sổ/],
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
  const { A, B, NAME } = T
  const steps = r => ({ error: r.error, typed: r.typed, sent: r.sent, rowClicks: r.rowClicks, navigations: r.navigations, reads: r.reads,
    searches: r.searches, picks: r.picks })
  // Kết quả V795 chỉ thêm hai số đếm vào rowPick; bỏ đi thì phải trùng V779.
  const plain = result => {
    if (!result?.rowPick) return result
    const { otherSection, outsideList, ...rowPick } = result.rowPick
    const out = { ...result, rowPick }
    if (result.actionResult?.data?.rowPick) out.actionResult = { ...result.actionResult, data: { ...result.actionResult.data, rowPick } }
    return out
  }
  let passed = 0
  const show = r => ({ ...steps(r), result: r.result, searchText: r.searchText, shots: r.shots, log: r.log })
  const fail = (label, old, now, error) => { throw new Error(`[${label}] ${error.message}\n${JSON.stringify({ old: show(old), now: show(now) })}`) }
  const V779_CASES = [
    ['danh sách đã lọc trống', { emptyList: true }],
    ['danh sách trống, lọc chậm 4 giây', { emptyList: true, filterDelay: 4000, recent: [] }],
    ['danh sách trống, Desktop tự chụp', { emptyList: true, capture: true }],
    ['danh sách chưa lọc, không đúng tên', { filterDelay: 'never', recent: [A.id, '100000000000003'] }],
    ['danh sách chỉ có khách trước', { filterDelay: 'never', recent: [A.id] }]
  ]
  try {
    const tab = await T.openTab(browser)
    // Không có tiêu đề mục, không có bài viết ở khung giữa: mọi bước như V779.
    for (const [label, scenario] of [...T.CASES, ...V779_CASES]) {
      const old = await T.run(tab, V779.NEW_CODE, scenario)
      const now = await T.run(tab, V.NEW_CODE, scenario)
      try {
        assert.deepEqual(plain(now.result), old.result, 'kết quả như V779')
        assert.deepEqual(steps(now), steps(old), 'nhập, gửi, bấm dòng, mở lại, đọc tên như V779')
        assert.deepEqual([now.searchText, now.shots], [old.searchText, old.shots])
        if (now.result?.rowPick) assert.deepEqual([now.result.rowPick.otherSection, now.result.rowPick.outsideList], [0, 0])
      } catch (error) { fail(label, old, now, error) }
    }
    passed++
    console.log(`PASS Chromium: ${T.CASES.length} ca V773 + ${V779_CASES.length} ca V779 như V779 từng bước`)

    const sent = r => {
      assert.equal(r.error, null, r.error)
      assert.equal(r.result?.ok, true, JSON.stringify(r.result))
      assert.deepEqual([r.typed, r.sent], [[`type:${B.id}:Xin chào`], [`send:${B.id}`]], 'nhập và gửi đúng một lần, đúng khách')
    }
    const notFound = (r, scenario) => {
      assert.equal(r.error, null)
      assert.equal(r.result.reason, 'not_found')
      assert.equal(r.result.error, 'Không tìm thấy khách hàng trong inbox page', 'đúng câu FB23')
      assert.deepEqual([r.result.ok, r.result.evidenceSample, r.result.emptyList], [false, true, true])
      assert.deepEqual([r.result.rowPick.rows, r.result.rowPick.matches, r.result.rowPick.clicks], [0, 0, 0])
      assert.deepEqual([r.typed, r.sent, r.rowClicks, r.navigations, r.reads], [[], [], 0, [], []], 'không bấm dòng, không mở lại, không đọc tên')
      assert.equal(r.searchText, scenario.name || NAME, 'giữ ô tìm kiếm có tên khách cho ảnh')
      assert.equal(r.result.actionResult, undefined)
    }
    const fb61 = r => {
      assert.equal(r.result?.reason, 'duplicate_name', JSON.stringify(r.result))
      assert.equal(r.result.actionResult.errorCode, 'err_fb_page_inbox_duplicate_name')
      assert.deepEqual([r.typed, r.sent, r.rowClicks], [[], [], 0])
    }
    const noPostClick = r => assert.ok(!r.log.includes('post-comment'), 'không bấm vào bình luận trong bài viết ở khung giữa')
    // [tên, kịch bản, kiểm]
    const CASES = [
      ['1 dòng Messenger + 1 dòng bình luận cùng tên: gửi được (V779 FB61)', { sections: { messenger: 1, comments: 1 } }, (old, now) => {
        fb61(old)
        assert.equal(old.result.rowPick.matches, 2)
        sent(now)
        assert.deepEqual([now.result.rowPick.rows, now.result.rowPick.matches, now.result.rowPick.otherSection, now.result.rowPick.clicks], [1, 1, 1, 1])
        assert.equal(now.rowClicks, 1)
      }],
      ['1 dòng Messenger + 3 dòng bình luận: gửi được', { sections: { messenger: 1, comments: 3 } }, (old, now) => {
        fb61(old)
        sent(now)
        assert.equal(now.result.rowPick.otherSection, 3)
      }],
      ['chỉ 1 dòng bình luận: FB23 (V779 mở bài viết, FB24)', { sections: { messenger: 0, comments: 1 } }, (old, now, sc) => {
        assert.equal(old.result.reason, 'wrong_conversation', 'V779 bấm dòng bình luận rồi báo FB24')
        assert.equal(old.rowClicks >= 1, true)
        assert.deepEqual([old.typed, old.sent], [[], []])
        notFound(now, sc)
        assert.equal(now.result.rowPick.otherSection, 1)
      }],
      ['chỉ 2 dòng bình luận: FB23 (V779 FB61)', { sections: { messenger: 0, comments: 2 } }, (old, now, sc) => {
        fb61(old)
        notFound(now, sc)
        assert.equal(now.result.rowPick.otherSection, 2)
      }],
      ['chỉ bình luận, Desktop tự chụp', { sections: { messenger: 0, comments: 1 }, capture: true }, (old, now, sc) => {
        notFound(now, sc)
        assert.deepEqual(now.shots, [NAME], 'chụp lúc ô tìm kiếm còn tên khách')
      }],
      ['2 dòng Messenger trùng tên + bình luận: vẫn FB61', { sections: { messenger: 2, comments: 1 } }, (old, now) => {
        fb61(old)
        fb61(now)
        assert.deepEqual([now.result.rowPick.matches, now.result.rowPick.otherSection], [2, 1])
      }],
      ['khung giữa đang mở bài viết, khách có 1 dòng Messenger: gửi được (V779 đếm cả bình luận trong bài)', { postDetail: 40, sections: { messenger: 1 } }, (old, now) => {
        assert.notEqual(old.result.ok, true, 'V779 không gửi được')
        assert.ok(old.result.rowPick.rows >= 41)
        sent(now)
        noPostClick(now)
        assert.deepEqual([now.result.rowPick.rows, now.result.rowPick.outsideList], [1, 40])
      }],
      ['khung giữa đang mở bài viết, danh sách chưa lọc chỉ có khách trước: như khi không có bài viết', { postDetail: 40, filterDelay: 'never', recent: [A.id] }, async (old, now) => {
        assert.ok(old.log.includes('post-comment'), 'V779 bấm vào bình luận trong bài viết')
        noPostClick(now)
        const base = await T.run(tab, V779.NEW_CODE, { filterDelay: 'never', recent: [A.id] })
        assert.deepEqual(plain(now.result), base.result)
        assert.deepEqual(steps(now), steps(base))
        assert.equal(now.result.rowPick.outsideList, 40)
      }],
      ['tiêu đề mục lạ ("Chats", "Posts and comments"): 1 Messenger + 1 bình luận gửi được',
        { sections: { messenger: 1, comments: 1, messengerLabel: 'Chats', commentLabel: 'Posts and comments' } }, (old, now) => {
          fb61(old)
          sent(now)
          assert.equal(now.result.rowPick.otherSection, 1)
        }],
      ['tiêu đề bình luận viết hoa, chỉ bình luận: FB23', { sections: { messenger: 0, comments: 1, commentLabel: 'BÀI VIẾT & BÌNH LUẬN TRÊN FACEBOOK' } },
        (old, now, sc) => notFound(now, sc)],
      ['Messenger + WhatsApp cùng tên: gửi vào Messenger', { sections: { messenger: 1, other: { label: 'Cuộc trò chuyện trên WhatsApp' } } }, (old, now) => {
        fb61(old)
        sent(now)
        assert.equal(now.result.rowPick.otherSection, 1)
      }],
      ['chỉ WhatsApp cùng tên: FB23, không mở hội thoại WhatsApp', { sections: { messenger: 0, other: { label: 'Cuộc trò chuyện trên WhatsApp' } } },
        (old, now, sc) => {
          assert.ok(old.rowClicks >= 1, 'V779 bấm dòng WhatsApp')
          notFound(now, sc)
        }],
      ['mục lạ không nhận ra: giữ như V779', { sections: { messenger: 0, other: { label: 'Mục mới của Facebook' } } }, (old, now) => {
        assert.deepEqual([plain(now.result), steps(now)], [old.result, steps(old)])
        assert.equal(now.result.rowPick.otherSection, 0)
      }],
      ['gửi được', {}, (old, now) => {
        assert.deepEqual([plain(now.result), steps(now), now.searchText], [old.result, steps(old), old.searchText])
        sent(now)
      }]
    ]
    for (const [label, scenario, check] of CASES) {
      const old = await T.run(tab, V779.NEW_CODE, scenario)
      const now = await T.run(tab, V.NEW_CODE, scenario)
      try { await check(old, now, scenario) } catch (error) { fail(label, old, now, error) }
      passed++
      console.log('PASS', label)
    }

    const MUTATIONS = [
      ['không lọc theo mục', "      const rows = topRows.filter((row, i) => !/bình luận|comment|instagram|whatsapp/.test(labels[i].normalize('NFC').toLocaleLowerCase()));", '      const rows = topRows;'],
      ['chỉ giữ mục có chữ messenger', "!/bình luận|comment|instagram|whatsapp/.test(labels[i].normalize('NFC').toLocaleLowerCase())", "!labels[i] || /messenger/i.test(labels[i])"],
      ['không nhận ra "bình luận"', '/bình luận|comment|instagram|whatsapp/', '/comment|instagram|whatsapp/'],
      ['không nhận ra WhatsApp', '/bình luận|comment|instagram|whatsapp/', '/bình luận|comment|instagram/'],
      ['không đổi chữ thường', "labels[i].normalize('NFC').toLocaleLowerCase()", "labels[i].normalize('NFC')"],
      ['không đọc được tiêu đề mục', '          if (text) return text;', "          if (text) return '';"],
      ['lấy cả bình luận trong bài viết', '      const scoped = listBody ? found.filter(el => listBody.contains(el)) : found;', '      const scoped = found;'],
      ['không ghi số dòng ở mục khác', '    rowPick.otherSection = Number(picked.skipped) || 0\n', ''],
      ['không ghi số dòng ngoài danh sách', '    rowPick.outsideList = Number(picked.outside) || 0', '']
    ]
    for (const [label, from, to] of MUTATIONS) {
      assert.equal(V.NEW_CODE.split(from).length, 2, label)
      const code = V.NEW_CODE.replace(from, () => to)
      let caught = null
      for (const [name, scenario, check] of CASES) {
        const old = await T.run(tab, V779.NEW_CODE, scenario)
        const now = await T.run(tab, code, scenario)
        try { await check(old, now, scenario) } catch { caught = name; break }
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
  console.log(`V795 đạt (migration md5 ${md5(V.migration)}, khối 2885 ${V.BLOCK.oldMd5} → ${V.NEW_MD5})`)
  process.exit(0)
})().catch(error => { console.error(error); process.exit(1) })
