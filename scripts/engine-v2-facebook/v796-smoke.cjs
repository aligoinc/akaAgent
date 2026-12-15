#!/usr/bin/env node
// Kiểm V796 (anh chốt 15/12/2026 "cứ code đi… lỗi thì cũng về như hiện tại"): hộp thư Page có nhiều người trùng nguyên tên với khách thì khối nhận
// đúng người bằng số trong mã cuộc trò chuyện (t_...) app đưa vào lượt; không xác định được thì chạy y như V797 (bản đang chạy, dựng trên V795).
// Không chạm DB thật, không vào Facebook.
// A. PostgreSQL 17 cục bộ: nguyên văn migration / bản gỡ (như bài kiểm V795); V796 chỉ chạy khi khối đang đúng bản V797.
// B. Chromium, hộp thư giả của bài kiểm V773 (thêm: mã người gắn vào kết quả tìm kiếm / dòng, mã trang có bản ghi cuộc trò chuyện, trả lời yêu cầu
//    tải mã trang): mọi ca V773 / V779 / V795 / V797 như V797 từng bước, cả khi lượt có số t_; các ca trùng tên mới.
// C. Cố tình làm hỏng: mỗi bản hỏng phải bị ít nhất một ca bắt được.
//   CHROMIUM_PATH=<Chrome> LC_ALL=C node scripts/engine-v2-facebook/v796-smoke.cjs        (V796_ONLY=sql | chromium | new | mutate)
'use strict'
const assert = require('node:assert/strict')
const { createHash } = require('node:crypto')
const fs = require('node:fs')
const path = require('node:path')
const { ROOT, startCluster } = require('../fixtures/campaign-outcome-engine/pg-fixture.cjs')
const { LIVE } = require('../build-v591-sql.cjs')
const V774 = require('../build-v774-sql.cjs')
const V795 = require('../build-v795-sql.cjs')
const V797 = require('../build-v797-sql.cjs')
const V = require('../build-v796-sql.cjs')

const md5 = text => createHash('md5').update(text, 'utf8').digest('hex')
const only = process.env.V796_ONLY || ''

// ---------------------------------------------------------------- A. PostgreSQL
async function sqlPart() {
  for (const [name, body] of [[V.NAME, V.migration], [V.ROLLBACK_NAME, V.rollback]]) {
    assert.equal(fs.readFileSync(path.join(ROOT, 'migrations', name + '.sql'), 'utf8'), body, 'tệp SQL = bản sinh')
  }
  assert.equal(V.OLD_CODE, V797.NEW_CODE, 'dựng trên V797')
  assert.equal(V.BLOCK.oldMd5, V797.NEW_MD5)
  const { connect, stop } = startCluster({ port: Number(process.env.V796_TEST_PORT || 55796), label: 'aka-v796-', timeoutMs: 1500000 }) // đồng hồ canh của cụm tính cả phần Chromium phía sau
  const db = await connect()
  try {
    await db.query(`CREATE SCHEMA supabase_migrations;
      CREATE TABLE supabase_migrations.schema_migrations (name text);
      CREATE TABLE auto_blocks (id bigint PRIMARY KEY, name text, code text, updated_at timestamptz);
      CREATE TABLE auto_engine_block_copies (engine_block_id bigint PRIMARY KEY, source_block_id bigint);
      CREATE TABLE auto_engine_block_steps (id bigint PRIMARY KEY, block_id bigint, action_code text, commit_level int, reviewed_code_md5 text, updated_at timestamptz);
      INSERT INTO auto_engine_block_copies VALUES (2885, 2679);
      INSERT INTO auto_engine_block_steps VALUES (20,2885,'fb_message_page_inbox_customer',1,'${V795.BLOCK.oldMd5}'),(21,1,'khac',3,'x')`)
    await db.query("INSERT INTO auto_blocks VALUES (2679,'fb_send_page_inbox_message',$1),(2885,$2,$3),(1,'khac','return 1')",
      [LIVE.block.code, V.BLOCK.name, V795.OLD_CODE])
    const state = async () => (await db.query(`SELECT b.id::int, md5(b.code) code, (SELECT json_agg(s.reviewed_code_md5) FROM auto_engine_block_steps s
      WHERE s.block_id=b.id) steps FROM auto_blocks b ORDER BY b.id`)).rows
    const refused = async (script, pattern) => {
      await assert.rejects(db.query(script), pattern)
      await db.query('ROLLBACK')
    }
    // Khối còn ở V779 (chưa có V795): V796 từ chối, không đổi gì.
    const v779 = await state()
    await refused(V.migration, /block hoặc bước/)
    assert.deepEqual(await state(), v779)
    await db.query(V795.migration)
    // Khối ở V795 (chưa có V797): V796 vẫn từ chối.
    const v795 = await state()
    await refused(V.migration, /cần V797 trước/)
    assert.deepEqual(await state(), v795)
    // V797 đổi thêm mã lỗi và chính sách (bài kiểm V797 lo phần đó); ở đây chỉ cần khối và bước ở đúng bản V797.
    await db.query('UPDATE auto_blocks SET code=$1 WHERE id=2885', [V797.NEW_CODE])
    await db.query('UPDATE auto_engine_block_steps SET reviewed_code_md5=$1 WHERE id=20', [V797.NEW_MD5])
    const before = await state()
    assert.equal(before.find(b => b.id === 2885).code, V.BLOCK.oldMd5)
    await refused(V.rollback, /block hoặc bước/)
    for (const [update, pattern] of [
      ["INSERT INTO supabase_migrations.schema_migrations VALUES ('migration_v796_other')", /trong sổ/],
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
    // Gỡ V797 hay V795 khi V796 còn: bị từ chối (phải gỡ V796 trước).
    const applied = await state()
    await refused(V797.rollback, /khác bản V797/)
    await refused(V795.rollback, /block hoặc bước/)
    assert.deepEqual(await state(), applied)
    await db.query('INSERT INTO supabase_migrations.schema_migrations VALUES ($1)', [V.NAME])
    await db.query(V.rollback)
    assert.deepEqual(await state(), before)
    assert.equal((await db.query('SELECT code FROM auto_blocks WHERE id=2885')).rows[0].code, V.OLD_CODE)
    assert.equal((await db.query('SELECT * FROM supabase_migrations.schema_migrations')).rowCount, 0)
    await refused(V.rollback, /block hoặc bước/)
    await db.query(V.migration)
    assert.equal((await state()).find(b => b.id === 2885).code, V.NEW_MD5)
    console.log('PASS PostgreSQL: cần V797 trước, từ chối nguồn lệch và chạy lặp, chạy thử ROLLBACK, áp dụng, không gỡ được V797 / V795 khi còn V796, gỡ về đúng từng byte, áp dụng lại')
  } finally { await db.end().catch(() => {}); stop() }
}

// ---------------------------------------------------------------- B. Hộp thư giả
const TB = '3100000000000001', TD = '1600000000000002', TE = '2400000000000005', TX = '2200000000000009'
async function chromiumPart() {
  const T = require('./v773-smoke.cjs')
  const { chromium } = require('playwright')
  const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH, args: ['--no-sandbox'] } : {})
  for (const e of V774.LIVE.elements) if (!T.elements.has(e.name)) T.elements.set(e.name, e.xpath)
  T.elements.set(V774.ELEMENT.name, V774.ELEMENT.xpath)
  const { A, B, C, D, M, M2, NAME } = T
  const E = { id: '100000000000005', name: NAME }
  const ROW2 = '100000000000091' // người thứ hai của danh sách đã lọc chia mục (bài kiểm V795)
  const TWO = [A, B, D, C]
  const THREADS = { [B.id]: TB, [D.id]: TD }
  const SHORT = { id: B.id, name: 'Khách Nhắn' }
  const RELOAD_URL = `${T.BASE}?asset_id=${T.PAGE_UID}`
  // Lần tải đầu ô tìm kiếm không hiện gì (cả lần tìm lại), các lần tải sau theo tham số.
  const stuckLoads = (...after) => [{ search: ['blank', 'blank'] }, ...after]
  const steps = r => ({ error: r.error, typed: r.typed, sent: r.sent, rowClicks: r.rowClicks, navigations: r.navigations, reads: r.reads,
    searches: r.searches, picks: r.picks })
  // Kết quả V796 chỉ thêm số đo sameName; bỏ đi thì phải trùng V797.
  const plain = result => {
    if (!result || !('sameName' in result)) return result
    const { sameName, ...rest } = result
    return rest
  }
  const show = r => ({ ...steps(r), result: r.result, check: r.check, searchText: r.searchText, shots: r.shots, fetches: r.fetches, log: r.log })
  const fail = (label, old, now, error) => { throw new Error(`[${label}] ${error.message}\n${JSON.stringify({ old: show(old), now: show(now) })}`) }
  const same = (old, now) => {
    assert.deepEqual(plain(now.result), old.result, 'kết quả như V797')
    assert.deepEqual(steps(now), steps(old), 'nhập, gửi, bấm, mở lại, đọc tên như V797')
    assert.deepEqual([now.searchText, now.shots, now.check], [old.searchText, old.shots, old.check])
  }
  const SECRETS = [NAME, A.name, C.name, B.id, D.id, E.id, ROW2, TB, TD, TE, TX, T.PAGE_UID, 'Xin chào']
  const noSecrets = r => { for (const secret of SECRETS) assert.ok(!JSON.stringify(r.result?.sameName ?? null).includes(secret), 'số đo không được có tên hay mã') }
  const sentTo = (person, r) => {
    assert.equal(r.error, null, r.error)
    assert.equal(r.result?.ok, true, JSON.stringify(r.result))
    assert.deepEqual([r.typed, r.sent], [[`type:${person.id}:Xin chào`], [`send:${person.id}`]], 'nhập và gửi đúng một lần, đúng người')
    assert.equal(r.check.state, 'match')
    noSecrets(r)
  }
  const fb61 = r => {
    assert.equal(r.result?.reason, 'duplicate_name', JSON.stringify(r.result))
    assert.equal(r.result.actionResult.errorCode, 'err_fb_page_inbox_duplicate_name')
    assert.deepEqual([r.typed, r.sent, r.rowClicks], [[], [], 0])
  }
  const fb24 = r => {
    assert.equal(r.error, null, r.error)
    assert.equal(r.result?.reason, 'wrong_conversation', JSON.stringify(r.result))
    assert.deepEqual([r.typed, r.sent], [[], []], 'không được nhập hay gửi')
  }
  let passed = 0
  try {
    const tab = await T.openTab(browser)

    if (only !== 'new' && only !== 'mutate') {
      // Không có người trùng tên cần phân biệt, hoặc lượt không có số t_: mọi bước như V797. Có số t_ mà không tải được mã trang cũng vậy.
      const V779_CASES = [
        ['danh sách đã lọc trống', { emptyList: true }],
        ['danh sách trống, lọc chậm 4 giây', { emptyList: true, filterDelay: 4000, recent: [] }],
        ['danh sách trống, Desktop tự chụp', { emptyList: true, capture: true }],
        ['danh sách chưa lọc, không đúng tên', { filterDelay: 'never', recent: [A.id, '100000000000003'] }],
        ['danh sách chỉ có khách trước', { filterDelay: 'never', recent: [A.id] }]
      ]
      const V795_CASES = [
        ['1 Messenger + 1 bình luận', { sections: { messenger: 1, comments: 1 } }],
        ['1 Messenger + 3 bình luận', { sections: { messenger: 1, comments: 3 } }],
        ['chỉ 1 bình luận', { sections: { messenger: 0, comments: 1 } }],
        ['chỉ 2 bình luận', { sections: { messenger: 0, comments: 2 } }],
        ['chỉ bình luận, Desktop tự chụp', { sections: { messenger: 0, comments: 1 }, capture: true }],
        ['2 Messenger trùng tên + bình luận', { sections: { messenger: 2, comments: 1 } }],
        ['khung giữa mở bài viết, 1 Messenger', { postDetail: 40, sections: { messenger: 1 } }],
        ['khung giữa mở bài viết, danh sách chưa lọc', { postDetail: 40, filterDelay: 'never', recent: [A.id] }],
        ['tiêu đề mục lạ', { sections: { messenger: 1, comments: 1, messengerLabel: 'Chats', commentLabel: 'Posts and comments' } }],
        ['Messenger + WhatsApp', { sections: { messenger: 1, other: { label: 'Cuộc trò chuyện trên WhatsApp' } } }],
        ['mục lạ không nhận ra', { sections: { messenger: 0, other: { label: 'Mục mới của Facebook' } } }]
      ]
      // Các ca của bài kiểm V797: ô tìm kiếm không hiện gì thì tải lại hộp thư, vẫn không hiện thì FB62.
      const V797_CASES = [
        ['kẹt rồi tải lại thì tìm ra', { loads: stuckLoads({}) }],
        ['tên có tên đệm, kẹt rồi tải lại', { people: [A, M, C], loads: stuckLoads({}) }],
        ['tải lại xong kết quả hiện chậm', { loads: stuckLoads({ search: ['late'] }) }],
        ['tên 2 chữ, kẹt rồi tải lại', { name: SHORT.name, people: [A, SHORT, C], loads: stuckLoads({}) }],
        ['tải lại vẫn không hiện gì (FB62)', { loads: stuckLoads({ search: ['blank'] }) }],
        ['FB62, Desktop tự chụp', { loads: stuckLoads({ search: ['blank'] }), capture: true }],
        ['tên 2 chữ, FB62', { name: SHORT.name, people: [A, SHORT, C], loads: stuckLoads({ search: ['blank'] }) }],
        ['tải lại xong Facebook báo không có kết quả', { loads: stuckLoads({ search: ['none'] }) }],
        ['tải lại xong chỉ ra người khác', { loads: stuckLoads({ search: ['others'] }) }],
        ['tìm lại chỉ ra người khác', { search: ['blank', 'others'] }],
        ['Facebook báo không có kết quả ngay', { search: ['none'] }],
        ['tên 2 chữ, Facebook báo không có kết quả ngay', { name: SHORT.name, people: [A, SHORT, C], search: ['none'] }],
        ['lỗi mạng khi tải lại', { loads: stuckLoads({}), nav: { fail: true } }],
        ['huỷ lúc tải lại', { loads: stuckLoads({}), abortOnNavigate: true, capture: true }]
      ]
      let count = 0
      let reloads = 0
      for (const [label, scenario] of [...T.CASES, ...V779_CASES, ...V795_CASES, ...V797_CASES]) {
        const old = await T.run(tab, V.OLD_CODE, scenario)
        if (old.navigations.includes(RELOAD_URL)) reloads++
        for (const [kind, extra] of [['không có số t_', {}], ['có số t_, không tải được mã trang', { thread: TD }]]) {
          const now = await T.run(tab, V.NEW_CODE, { ...scenario, ...extra })
          try {
            same(old, now)
            if (!extra.thread) {
              assert.deepEqual(now.fetches, [])
              assert.ok(!now.actions.includes('threadRecord'), 'không có số t_ thì không đọc bản ghi nào')
            }
            noSecrets(now)
          } catch (error) { fail(label + ' / ' + kind, old, now, error) }
          count++
        }
      }
      assert.ok(reloads >= 10, 'phải có ca đi qua nhánh tải lại hộp thư của V797: ' + reloads)
      passed++
      console.log(`PASS Chromium: ${T.CASES.length} ca V773 + ${V779_CASES.length} ca V779 + ${V795_CASES.length} ca V795 + ${V797_CASES.length} ca V797, mỗi ca 2 kiểu (${count} lượt, ${reloads} ca tải lại hộp thư), như V797 từng bước`)
    }

    // [tên, kịch bản, kiểm(old = V797, now = V796)]
    const CASES = [
      ['hai người trùng tên ở kết quả tìm kiếm, khách là người thứ hai: gửi đúng người (V797 gửi người đầu)', { people: TWO, thread: TD, threads: THREADS }, (old, now) => {
        sentTo(B, old)
        sentTo(D, now)
        assert.deepEqual(now.picks, ['pick:' + D.id])
        // Mã trang tải theo người đầu có cả bản ghi của người thứ hai: không được tính cho người đầu.
        assert.deepEqual(now.fetches, [B.id, D.id])
        assert.deepEqual(now.result.sameName, { search: { people: 2, checked: 2, matched: true, ms: now.result.sameName.search.ms, source: 'fetch' } })
      }],
      ['khách là người thứ nhất: gửi người thứ nhất, dừng tải sau khi khớp', { people: TWO, thread: TB, threads: THREADS }, (old, now) => {
        sentTo(B, now)
        assert.deepEqual([now.fetches, now.result.sameName.search.checked, now.result.sameName.search.matched], [[B.id], 1, true])
        assert.deepEqual(steps(now), steps(old))
      }],
      ['số của khách có tiền tố t_', { people: TWO, thread: 't_' + TD, threads: THREADS }, (old, now) => sentTo(D, now)],
      ['ba người trùng tên, khách là người thứ ba', { people: [A, B, D, E, C], thread: TE, threads: { ...THREADS, [E.id]: TE } }, (old, now) => {
        sentTo(B, old)
        sentTo(E, now)
        assert.deepEqual([now.fetches, now.result.sameName.search.people], [[B.id, D.id, E.id], 3])
      }],
      ['lượt không có số của khách (bản app cũ): như V797, chỉ ghi số người trùng tên', { people: TWO, threads: THREADS }, (old, now) => {
        same(old, now)
        sentTo(B, now)
        assert.deepEqual([now.fetches, now.result.sameName], [[], { search: { people: 2, skip: 'no_thread' } }])
        assert.ok(!now.actions.includes('threadRecord'))
      }],
      ['số của khách sai dạng: bỏ qua, như V797', { people: TWO, thread: '12345', threads: THREADS }, (old, now) => {
        same(old, now)
        assert.deepEqual([now.fetches, now.result.sameName], [[], { search: { people: 2, skip: 'no_thread' } }])
        assert.ok(!now.actions.includes('threadRecord'))
      }],
      ['không đọc được mã người (trang không gắn dữ liệu): như V797', { people: TWO, thread: TD, threads: THREADS, uidMode: 'none' }, (old, now) => {
        same(old, now)
        assert.deepEqual([now.fetches, now.result.sameName.search.skip], [[], 'uid'])
      }],
      ['mã người không phải số: như V797', { people: TWO, thread: TD, threads: THREADS, uidMode: 'bad' }, (old, now) => {
        same(old, now)
        assert.deepEqual([now.fetches, now.result.sameName.search.skip], [[], 'uid'])
      }],
      ['dữ liệu nằm quá sâu: như V797', { people: TWO, thread: TD, threads: THREADS, uidMode: 'deep' }, (old, now) => {
        same(old, now)
        assert.deepEqual([now.fetches, now.result.sameName.search.skip], [[], 'uid'])
      }],
      ['hai người cùng một mã (đọc nhầm dữ liệu chung): không tin, như V797', { people: TWO, thread: TB, threads: THREADS, uidMode: 'same' }, (old, now) => {
        same(old, now)
        assert.deepEqual([now.fetches, now.result.sameName.search.skip], [[], 'uid'])
      }],
      ['tải mã trang lỗi mạng: như V797', { people: TWO, thread: TD, threads: { [B.id]: 'hang', [D.id]: 'hang' } }, (old, now) => {
        same(old, now)
        assert.deepEqual([now.result.sameName.search.matched, now.result.sameName.search.unread], [false, 2])
      }],
      ['tải mã trang HTTP 500: như V797', { people: TWO, thread: TD, threads: { [B.id]: 'http', [D.id]: 'http' } }, (old, now) => {
        same(old, now)
        assert.deepEqual([now.result.sameName.search.matched, now.result.sameName.search.unread], [false, 2])
      }],
      ['mã trang không có bản ghi của người đó: như V797', { people: TWO, thread: TD, threads: { [B.id]: null, [D.id]: null } }, (old, now) => {
        same(old, now)
        assert.deepEqual([now.result.sameName.search.matched, now.result.sameName.search.unread], [false, 2])
      }],
      ['không ai có số của khách: như V797', { people: TWO, thread: TX, threads: THREADS }, (old, now) => {
        same(old, now)
        assert.deepEqual([now.fetches, now.result.sameName.search.matched, now.result.sameName.search.checked, now.result.sameName.search.unread], [[B.id, D.id], false, 2, undefined])
      }],
      ['bảy người trùng tên: không thử, như V797', { people: [A, B, D, E, ...[6, 7, 8, 9].map(i => ({ id: '10000000000000' + i, name: NAME })), C], thread: TD, threads: THREADS }, (old, now) => {
        same(old, now)
        assert.deepEqual([now.fetches, now.result.sameName.search], [[], { people: 7, checked: 0, matched: false, ms: now.result.sameName.search.ms, skip: 'count' }])
      }],
      ['Facebook đổi vị trí tham số trong bản ghi: vẫn nhận đúng', { people: TWO, thread: TD, threads: THREADS, threadShape: 'moved' }, (old, now) => sentTo(D, now)],
      ['số trong bản ghi ở dạng chuỗi thường: vẫn nhận đúng', { people: TWO, thread: TD, threads: THREADS, threadShape: 'plain' }, (old, now) => sentTo(D, now)],
      ['bản ghi của khách có sẵn trong mã trang đang mở: không tải thêm cho người đó', { people: TWO, thread: TD, threads: { [B.id]: TB }, pageThreads: [[D.id, TD]] }, (old, now) => {
        sentTo(D, now)
        assert.deepEqual([now.fetches, now.result.sameName.search.source], [[B.id], 'page'])
      }],
      ['dữ liệu gắn sai người (khung của người này mang mã người kia): không gửi (V797 gửi người đầu)', { people: TWO, thread: TD, threads: THREADS, uidMode: 'swap' }, (old, now) => {
        sentTo(B, old)
        fb24(now)
        assert.equal(now.check.otherPerson, true)
      }],
      ['bấm đúng người mà trang mở người trùng tên khác: không gửi', { people: TWO, thread: TD, threads: THREADS, rowOpens: B.id }, (old, now) => {
        sentTo(B, old)
        fb24(now)
        // Lượt FB24 lọc lại danh sách cho ảnh: cũng phải bấm đúng người đã xác định.
        assert.ok(now.picks.length >= 1 && now.picks.every(pick => pick === 'pick:' + D.id), JSON.stringify(now.picks))
        assert.equal(now.check.otherPerson, true)
      }],
      ['lúc chuẩn bị nội dung trang chuyển sang người trùng tên khác: không gõ (V797 gõ và gửi người kia)', { people: TWO, thread: TD, threads: THREADS, on: { prepare: B.id } }, (old, now) => {
        assert.deepEqual([old.typed, old.sent], [[`type:${B.id}:Xin chào`], [`send:${B.id}`]])
        fb24(now)
      }],
      ['tên rút gọn ra hai người trùng tên, khách là người thứ hai: gửi đúng người (V797 FB23)', { people: [A, M, M2, C], thread: TD, threads: THREADS }, (old, now) => {
        assert.equal(old.result.reason, 'not_found')
        assert.equal(old.retry.ambiguous, true)
        sentTo(D, now)
        assert.deepEqual([now.retry.found, now.retry.ambiguous, now.picks, now.result.sameName.retry.matched], [true, false, ['pick:' + D.id], true])
      }],
      ['tên rút gọn, không đọc được mã người: FB23 như V797', { people: [A, M, M2, C], thread: TD, threads: THREADS, uidMode: 'none' }, (old, now) => {
        same(old, now)
        assert.equal(now.result.reason, 'not_found')
      }],
      ['tên rút gọn, không ai có số của khách: FB23 như V797', { people: [A, M, M2, C], thread: TX, threads: THREADS }, (old, now) => {
        same(old, now)
        assert.deepEqual([now.result.reason, now.result.sameName.retry.matched], ['not_found', false])
      }],
      ['danh sách chưa lọc có hai dòng trùng tên, khách là người thứ hai: bấm đúng dòng (V797 FB61)',
        { people: TWO, thread: TD, threads: THREADS, filterDelay: 'never', recent: [B.id, D.id, A.id] }, (old, now) => {
          fb61(old)
          sentTo(D, now)
          assert.deepEqual([now.result.rowPick.matches, now.result.rowPick.byUid, now.result.rowPick.opened, now.rowClicks], [2, true, 'row', 1])
          assert.deepEqual([now.fetches, now.result.sameName.rows.source, now.result.sameName.rows.checked], [[B.id, D.id], 'resolved', 0])
        }],
      ['hai dòng trùng tên, không ai có số của khách: FB61 như V797, không tải lại mã trang đã đọc',
        { people: TWO, thread: TX, threads: THREADS, filterDelay: 'never', recent: [B.id, D.id, A.id] }, (old, now) => {
          same(old, now)
          fb61(now)
          assert.deepEqual([now.fetches, now.result.sameName.rows.matched, now.result.sameName.rows.checked], [[B.id, D.id], false, 2])
        }],
      ['danh sách đã lọc có hai dòng Messenger của hai người trùng tên, khách là người thứ hai: bấm đúng dòng (V797 FB61)',
        { sections: { messenger: 2 }, thread: TX, threads: { [B.id]: TB, [ROW2]: TX } }, (old, now) => {
          fb61(old)
          sentTo({ id: ROW2 }, now)
          assert.deepEqual([now.fetches, now.result.rowPick.byUid, now.result.sameName.rows.matched, now.result.sameName.search], [[B.id, ROW2], true, true, undefined])
        }],
      ['hai dòng Messenger trùng tên, khách là người thứ nhất', { sections: { messenger: 2 }, thread: TB, threads: { [B.id]: TB, [ROW2]: TX } }, (old, now) => {
        fb61(old)
        sentTo(B, now)
        assert.deepEqual(now.fetches, [B.id])
      }],
      ['hai dòng Messenger trùng tên, không đọc được mã người: FB61 như V797', { sections: { messenger: 2 }, thread: TX, threads: { [B.id]: TB, [ROW2]: TX }, uidMode: 'none' }, (old, now) => {
        same(old, now)
        fb61(now)
      }],
      ['hai dòng Messenger trùng tên, không ai có số của khách: FB61 như V797', { sections: { messenger: 2 }, thread: TE, threads: { [B.id]: TB, [ROW2]: TX } }, (old, now) => {
        same(old, now)
        fb61(now)
      }],
      ['hai dòng Messenger trùng tên + bình luận: chỉ xét dòng Messenger', { sections: { messenger: 2, comments: 2 }, thread: TX, threads: { [B.id]: TB, [ROW2]: TX } }, (old, now) => {
        fb61(old)
        sentTo({ id: ROW2 }, now)
        assert.deepEqual([now.result.sameName.rows.people, now.result.rowPick.otherSection], [2, 2])
      }],
      ['bấm dòng theo mã người mà trang mở người khác: bấm lại rồi không gửi', { sections: { messenger: 2 }, thread: TX, threads: { [B.id]: TB, [ROW2]: TX }, rowOpens: B.id }, (old, now) => {
        fb24(now)
        assert.deepEqual([now.rowClicks, now.result.rowPick.opened, now.check.otherPerson], [2, 'other', true])
      }],
      ['ô tìm kiếm kẹt, tải lại hộp thư xong ra hai người trùng tên, khách là người thứ hai: gửi đúng người (V797 FB23)',
        { people: TWO, thread: TD, threads: THREADS, loads: stuckLoads({}) }, (old, now) => {
          assert.deepEqual([old.result.reason, old.result.searchReload.result, old.navigations], ['not_found', 'answered', [RELOAD_URL]])
          sentTo(D, now)
          assert.deepEqual([now.result.searchReload.result, now.picks, now.navigations], ['found', ['pick:' + D.id], [RELOAD_URL]])
          assert.deepEqual(now.result.sameName, { reload: { people: 2, checked: 2, matched: true, ms: now.result.sameName.reload.ms, source: 'fetch' } })
        }],
      ['tải lại hộp thư xong ra hai người trùng tên, không ai có số của khách: FB23 như V797', { people: TWO, thread: TX, threads: THREADS, loads: stuckLoads({}) }, (old, now) => {
        same(old, now)
        assert.deepEqual([now.result.reason, now.result.searchReload.result, now.result.sameName.reload.matched], ['not_found', 'answered', false])
      }],
      ['tải lại hộp thư xong ra hai người trùng tên, lượt không có số của khách: như V797', { people: TWO, threads: THREADS, loads: stuckLoads({}) }, (old, now) => {
        same(old, now)
        assert.deepEqual([now.result.reason, now.result.sameName, now.fetches], ['not_found', undefined, []])
      }],
      ['bị dừng lúc đang đối chiếu (người đầu khớp): thoát ngay, không bấm ai, không nhập không gửi', { people: TWO, thread: TB, threads: THREADS, abortOnAction: 'threadRecord' }, (old, now) => {
        sentTo(B, old)
        assert.match(now.error || '', /Aborted|huỷ/)
        assert.deepEqual([now.picks, now.rowClicks, now.typed, now.sent], [[], 0, [], []])
      }]
    ]
    for (const [label, scenario, check] of CASES) {
      const old = await T.run(tab, V.OLD_CODE, scenario)
      const now = await T.run(tab, V.NEW_CODE, scenario)
      try {
        await check(old, now, scenario)
        assert.ok(now.sent.length <= 1 && now.typed.length <= 1, 'không bao giờ nhập hay gửi hai lần')
        assert.deepEqual(now.log.filter(l => l.startsWith('log:') && !old.log.includes(l)), [], 'không thêm dòng tiến trình mới so với V797')
        noSecrets(now)
      } catch (error) { fail(label, old, now, error) }
      passed++
      console.log('PASS', label)
    }

    if (only !== 'new') {
      const MUTATIONS = [
        ['coi mọi bản ghi là khớp', 'match: numbers.indexOf(thread) >= 0', 'match: true'],
        ['tính cả bản ghi của người khác', '.filter(values => values.indexOf(uid) >= 0)', '.filter(values => true)'],
        ['không bấm theo mã người ở kết quả tìm kiếm', 'const mine = payload.personUid && same.length >= 2 ? same.filter(el => personUid(personOf(el)) === String(payload.personUid)) : [];', 'const mine = [];'],
        ['không bấm theo mã người ở dòng', "const mine = payload.rowUid && named.length >= 2 ? named.filter(row => rowUid(row) === String(payload.rowUid)) : [];", 'const mine = [];'],
        ['không đòi mã người khác nhau', ' || new Set(uids).size !== people', ''],
        ['không giới hạn số người', "      if (people > 6) { info.skip = 'count'; return '' }\n", ''],
        ['không cần số của khách', "(/^(?:t_)?([0-9]{10,20})$/.exec(String(vars.inputDataConversationId || '').trim()) || [])[1] || ''", `'${TD}'`],
        ['nhận số sai dạng', '/^(?:t_)?([0-9]{10,20})$/', '/^(?:t_)?([0-9]{1,20})$/'],
        ['không kiểm mã người lúc xác minh khung chat', ' &&\n        (!resolvedItem || header.itemId === resolvedItem) ?', ' ?'],
        ['không kiểm mã người trước khi gõ', 'itemId: reopenedItem || resolvedItem })', 'itemId: reopenedItem })'],
        ['không xử lý tên rút gọn', '        if (retry.ambiguous && customerThread) {', '        if (false) {'],
        ['không xử lý trùng tên sau khi tải lại hộp thư', '        if (again.ambiguous === true && customerThread) {', '        if (false) {'],
        ['không xử lý nhiều dòng trùng tên', '  if (!picked && rowPick.matches >= 2 && customerThread) {', '  if (false) {'],
        ['đọc dữ liệu sâu không giới hạn', 'fiber && i < 8;', 'fiber && i < 80;'],
        ['không tải mã trang', "        if (!response.ok) return { found: false, match: false, reason: 'http_' + response.status, ms: Date.now() - startedAt };", "        if (response) return { found: false, match: false, reason: 'off' };"],
        ['ảnh FB24 lọc theo người đầu', ', personUid: resolvedItem })', ' })'],
        ['bỏ qua lệnh dừng lúc đối chiếu', '        throwIfCancelled()\n        info.checked++', '        info.checked++']
      ]
      for (const [label, from, to] of MUTATIONS) {
        assert.equal(V.NEW_CODE.split(from).length, 2, 'đoạn làm hỏng phải có đúng một lần: ' + label)
        const code = V.NEW_CODE.replace(from, () => to)
        let caught = null
        for (const [name, scenario, check] of CASES) {
          const old = await T.run(tab, V.OLD_CODE, scenario)
          const now = await T.run(tab, code, scenario)
          try { await check(old, now, scenario) } catch { caught = name; break }
        }
        assert.ok(caught, 'không ca nào bắt được bản hỏng: ' + label)
        passed++
        console.log(`PASS bắt được bản hỏng "${label}" ← ${caught}`)
      }
    }
  } finally { await Promise.race([browser.close(), new Promise(resolve => setTimeout(resolve, 5000))]) }
  return passed
}

;(async () => {
  if (!only || only === 'sql') await sqlPart()
  if (only !== 'sql') await chromiumPart()
  console.log(`V796 đạt (migration md5 ${md5(V.migration)}, khối 2885 ${V.BLOCK.oldMd5} → ${V.NEW_MD5})`)
  process.exit(0)
})().catch(error => { console.error(error); process.exit(1) })
