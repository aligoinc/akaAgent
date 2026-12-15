#!/usr/bin/env node
// Kiểm V799 (anh chốt 15/12/2026: "chuyển mã đó lên bước tìm đầu và cái này sẽ có 1 checkbox…", rồi "Cách 2, app cũ giữ"): chiến dịch có ô
// "Vẫn gửi khi Page có nhiều người trùng tên với khách". App đưa lựa chọn vào lượt bằng biến pageInboxSendSameName.
// - false (không tích): ô tìm kiếm ra từ 2 người đang hiện trùng nguyên tên mà không xác định được ai là khách thì không bấm, không gõ, không gửi,
//   trả mã trùng tên FB61. Xác định được nhờ số của khách (V796) thì vẫn gửi đúng người.
// - true (tích) hoặc không có biến (bản app chưa có ô): mọi bước như V796 (bản đang chạy).
// Không chạm DB thật, không vào Facebook.
// A. PostgreSQL 17 cục bộ: nguyên văn migration / bản gỡ; V799 chỉ chạy khi khối đang đúng bản V796 và có mã FB61.
// B. Chromium, hộp thư giả của bài kiểm V773: mọi ca cũ (V773 / V779 / V795 / V797 / trùng tên V796) chạy 3 kiểu (không biến, tích, không tích).
// C. Ca mới của ô không tích. D. Cố tình làm hỏng: mỗi bản hỏng phải bị ít nhất một ca bắt được.
//   CHROMIUM_PATH=<Chrome> LC_ALL=C node scripts/engine-v2-facebook/v799-smoke.cjs        (V799_ONLY=sql | chromium | new | mutate)
'use strict'
const assert = require('node:assert/strict')
const { createHash } = require('node:crypto')
const fs = require('node:fs')
const path = require('node:path')
const { ROOT, startCluster } = require('../fixtures/campaign-outcome-engine/pg-fixture.cjs')
const { LIVE } = require('../build-v591-sql.cjs')
const V774 = require('../build-v774-sql.cjs')
const V797 = require('../build-v797-sql.cjs')
const V796 = require('../build-v796-sql.cjs')
const V = require('../build-v799-sql.cjs')

const md5 = text => createHash('md5').update(text, 'utf8').digest('hex')
const only = process.env.V799_ONLY || ''
const MESSAGE = 'Page có nhiều cuộc trò chuyện cùng tên với khách này, chưa gửi để tránh gửi nhầm người'

// ---------------------------------------------------------------- A. PostgreSQL
async function sqlPart() {
  for (const [name, body] of [[V.NAME, V.migration], [V.ROLLBACK_NAME, V.rollback]]) {
    assert.equal(fs.readFileSync(path.join(ROOT, 'migrations', name + '.sql'), 'utf8'), body, 'tệp SQL = bản sinh')
  }
  assert.equal(V.OLD_CODE, V796.NEW_CODE, 'dựng trên V796')
  assert.equal(V.BLOCK.oldMd5, V796.NEW_MD5)
  assert.equal(V.LEGACY_SENDS, true, 'anh chốt cách 2: bản app chưa có ô chạy như cũ')
  const { connect, stop } = startCluster({ port: Number(process.env.V799_TEST_PORT || 55799), label: 'aka-v799-', timeoutMs: 2400000 }) // đồng hồ canh của cụm tính cả phần Chromium phía sau
  const db = await connect()
  try {
    await db.query(`CREATE SCHEMA supabase_migrations;
      CREATE TABLE supabase_migrations.schema_migrations (name text);
      CREATE TABLE auto_blocks (id bigint PRIMARY KEY, name text, code text, updated_at timestamptz);
      CREATE TABLE auto_engine_block_copies (engine_block_id bigint PRIMARY KEY, source_block_id bigint);
      CREATE TABLE auto_engine_block_steps (id bigint PRIMARY KEY, block_id bigint, action_code text, commit_level int, reviewed_code_md5 text, updated_at timestamptz);
      CREATE TABLE auto_error (id bigint PRIMARY KEY, error_code text, public_code text, is_active boolean, is_delete boolean);
      INSERT INTO auto_engine_block_copies VALUES (2885, 2679);
      INSERT INTO auto_engine_block_steps VALUES (20,2885,'fb_message_page_inbox_customer',1,'${V797.NEW_MD5}'),(21,1,'khac',3,'x')`)
    await db.query("INSERT INTO auto_blocks VALUES (2679,'fb_send_page_inbox_message',$1),(2885,$2,$3),(1,'khac','return 1')",
      [LIVE.block.code, V.BLOCK.name, V797.NEW_CODE])
    const state = async () => (await db.query(`SELECT b.id::int, md5(b.code) code, (SELECT json_agg(s.reviewed_code_md5) FROM auto_engine_block_steps s
      WHERE s.block_id=b.id) steps FROM auto_blocks b ORDER BY b.id`)).rows
    const refused = async (script, pattern) => {
      await assert.rejects(db.query(script), pattern)
      await db.query('ROLLBACK')
    }
    // Khối còn ở V797 (chưa có V796): V799 từ chối, không đổi gì.
    const v797 = await state()
    await refused(V.migration, /cần V796 trước/)
    assert.deepEqual(await state(), v797)
    await db.query(V796.migration)
    const before = await state()
    assert.equal(before.find(b => b.id === 2885).code, V.BLOCK.oldMd5)
    // Chưa có mã trùng tên FB61 (hoặc mã đã tắt): từ chối.
    await refused(V.migration, /thiếu mã trùng tên FB61/)
    await db.query("INSERT INTO auto_error VALUES (263,'err_fb_page_inbox_duplicate_name','FB61',false,false)")
    await refused(V.migration, /thiếu mã trùng tên FB61/)
    await db.query('UPDATE auto_error SET is_active=true WHERE id=263')
    assert.deepEqual(await state(), before)
    await refused(V.rollback, /block hoặc bước/)
    for (const [update, pattern] of [
      ["INSERT INTO supabase_migrations.schema_migrations VALUES ('migration_v799_other')", /trong sổ/],
      ["UPDATE auto_blocks SET code=code||' ' WHERE id=2885", /block hoặc bước/],
      ["UPDATE auto_blocks SET code=code||' ' WHERE id=2679", /block hoặc bước/],
      ['UPDATE auto_engine_block_steps SET commit_level=2 WHERE id=20', /block hoặc bước/],
      ["UPDATE auto_engine_block_steps SET reviewed_code_md5='x' WHERE id=20", /block hoặc bước/],
      ["INSERT INTO auto_engine_block_steps VALUES (22,2885,'khac',1,'x')", /block hoặc bước/],
      ['UPDATE auto_error SET is_delete=true WHERE id=263', /thiếu mã trùng tên FB61/]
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
    // Gỡ V796 khi V799 còn: bị từ chối (phải gỡ V799 trước).
    const applied = await state()
    await refused(V796.rollback, /block hoặc bước/)
    assert.deepEqual(await state(), applied)
    await db.query('INSERT INTO supabase_migrations.schema_migrations VALUES ($1)', [V.NAME])
    await db.query(V.rollback)
    assert.deepEqual(await state(), before)
    assert.equal((await db.query('SELECT code FROM auto_blocks WHERE id=2885')).rows[0].code, V.OLD_CODE)
    assert.equal((await db.query("SELECT * FROM supabase_migrations.schema_migrations WHERE name LIKE 'migration_v799%'")).rowCount, 0)
    await refused(V.rollback, /block hoặc bước/)
    await db.query(V.migration)
    assert.equal((await state()).find(b => b.id === 2885).code, V.NEW_MD5)
    console.log('PASS PostgreSQL: cần V796 và mã FB61 trước, từ chối nguồn lệch và chạy lặp, chạy thử ROLLBACK, áp dụng, không gỡ được V796 khi còn V799, gỡ về đúng từng byte, áp dụng lại')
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
  const ROW2 = '100000000000091'
  const TWO = [A, B, D, C]
  const SEVEN = [A, B, D, E, ...[6, 7, 8, 9].map(i => ({ id: '10000000000000' + i, name: NAME })), C]
  const THREADS = { [B.id]: TB, [D.id]: TD }
  const SHORT = { id: B.id, name: 'Khách Nhắn' }
  const RELOAD_URL = `${T.BASE}?asset_id=${T.PAGE_UID}`
  const stuckLoads = (...after) => [{ search: ['blank', 'blank'] }, ...after]
  const steps = r => ({ error: r.error, typed: r.typed, sent: r.sent, rowClicks: r.rowClicks, navigations: r.navigations, reads: r.reads,
    searches: r.searches, picks: r.picks })
  // Thời gian đối chiếu (ms) đo theo đồng hồ thật của trang: bỏ khi so.
  const noMs = result => {
    if (!result || !result.sameName) return result
    return { ...result, sameName: Object.fromEntries(Object.entries(result.sameName).map(([stage, info]) =>
      [stage, info && typeof info === 'object' && 'ms' in info ? { ...info, ms: 0 } : info])) }
  }
  const show = r => ({ ...steps(r), result: r.result, check: r.check, searchText: r.searchText, shots: r.shots, fetches: r.fetches, log: r.log })
  const fail = (label, old, now, error) => { throw new Error(`[${label}] ${error.message}\n${JSON.stringify({ old: show(old), now: show(now) })}`) }
  // Mọi thứ khối trả về và mọi thứ nó làm trên trang đều như V796.
  const same = (old, now) => {
    assert.deepEqual(noMs(now.result), noMs(old.result), 'kết quả như V796')
    assert.deepEqual(steps(now), steps(old), 'nhập, gửi, bấm, mở lại, đọc tên như V796')
    assert.deepEqual([now.searchText, now.shots, now.check, now.fetches], [old.searchText, old.shots, old.check, old.fetches])
    assert.deepEqual(now.log, old.log, 'dòng tiến trình như V796')
  }
  const SECRETS = [NAME, A.name, C.name, B.id, D.id, E.id, ROW2, TB, TD, TE, TX, T.PAGE_UID, 'Xin chào']
  const noSecrets = r => {
    for (const secret of SECRETS) {
      assert.ok(!JSON.stringify(r.result?.sameName ?? null).includes(secret), 'số đo không được có tên hay mã')
      assert.ok(!JSON.stringify(r.result?.actionResult?.data ?? null).includes(secret), 'dữ liệu kết quả không được có tên hay mã')
    }
  }
  const sentTo = (person, r) => {
    assert.equal(r.error, null, r.error)
    assert.equal(r.result?.ok, true, JSON.stringify(r.result))
    assert.deepEqual([r.typed, r.sent], [[`type:${person.id}:Xin chào`], [`send:${person.id}`]], 'nhập và gửi đúng một lần, đúng người')
    assert.equal(r.check.state, 'match')
    noSecrets(r)
  }
  // Không gửi vì trùng tên, dừng ngay ở ô tìm kiếm: không bấm kết quả nào, không bấm dòng nào, không gõ, không gửi; giữ ô tìm kiếm cho ảnh.
  const stopped = (stage, r, name = NAME) => {
    assert.equal(r.error, null, r.error)
    assert.equal(r.result?.reason, 'duplicate_name', JSON.stringify(r.result))
    assert.deepEqual([r.result.ok, r.result.evidenceSample, r.result.error], [false, true, MESSAGE])
    const action = r.result.actionResult
    assert.deepEqual([action.actionCode, action.statusCode, action.errorCode, action.operationState, action.message],
      ['fb_message_page_inbox_customer', 'campaign_detail_failed', 'err_fb_page_inbox_duplicate_name', 'not_committed', MESSAGE])
    assert.deepEqual([action.data.source, action.data.reason, action.data.stage], ['fb_send_page_inbox_message', 'duplicate_name', stage])
    const info = r.result.sameName?.[stage]
    assert.ok(info && info.stopped === true && info.people >= 2, 'số đo phải ghi lượt dừng và số người trùng tên: ' + JSON.stringify(r.result.sameName))
    assert.deepEqual(action.data.sameName, r.result.sameName)
    assert.equal(r.result.rowPick, undefined, 'chưa tới bước chọn dòng')
    assert.deepEqual([r.typed, r.sent, r.rowClicks, r.picks], [[], [], 0, []], 'không bấm, không gõ, không gửi')
    assert.ok(typeof r.searchText === 'string' && r.searchText.length > 0, 'giữ ô tìm kiếm cho ảnh')
    if (stage === 'search') assert.equal(r.searchText, name)
    noSecrets(r)
  }
  // Ô không tích thì lượt V796 này có phải dừng không, suy từ kịch bản và kết quả V796 (không đọc code V799).
  const visibleSameName = scenario => (scenario.people || T.PEOPLE).filter(p => p.name === (scenario.name || NAME) && !p.hidden).length
  const expectedStop = (scenario, old) => {
    const first = old.result?.sameName?.search
    if (first && first.people >= 2 && first.matched !== true) return 'search'
    if (old.result?.reason !== 'not_found' || visibleSameName(scenario) < 2) return null
    if (old.result.searchReload) return old.result.searchReload.result === 'answered' && old.result.searchReload.noResultText !== true && old.result.searchReload.count > 0 ? 'reload' : null
    return old.retry?.ambiguous === true ? 'retry' : null
  }
  let passed = 0
  try {
    const tab = await T.openTab(browser)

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
    // Các kịch bản trùng tên của bài kiểm V796.
    const V796_CASES = [
      ['hai người trùng tên, khách là người thứ hai', { people: TWO, thread: TD, threads: THREADS }],
      ['hai người trùng tên, khách là người thứ nhất', { people: TWO, thread: TB, threads: THREADS }],
      ['số của khách có tiền tố t_', { people: TWO, thread: 't_' + TD, threads: THREADS }],
      ['ba người trùng tên, khách là người thứ ba', { people: [A, B, D, E, C], thread: TE, threads: { ...THREADS, [E.id]: TE } }],
      ['hai người trùng tên, lượt không có số của khách', { people: TWO, threads: THREADS }],
      ['số của khách sai dạng', { people: TWO, thread: '12345', threads: THREADS }],
      ['không đọc được mã người', { people: TWO, thread: TD, threads: THREADS, uidMode: 'none' }],
      ['mã người không phải số', { people: TWO, thread: TD, threads: THREADS, uidMode: 'bad' }],
      ['dữ liệu nằm quá sâu', { people: TWO, thread: TD, threads: THREADS, uidMode: 'deep' }],
      ['hai người cùng một mã', { people: TWO, thread: TB, threads: THREADS, uidMode: 'same' }],
      ['tải mã trang lỗi mạng', { people: TWO, thread: TD, threads: { [B.id]: 'hang', [D.id]: 'hang' } }],
      ['tải mã trang HTTP 500', { people: TWO, thread: TD, threads: { [B.id]: 'http', [D.id]: 'http' } }],
      ['mã trang không có bản ghi của người đó', { people: TWO, thread: TD, threads: { [B.id]: null, [D.id]: null } }],
      ['không ai có số của khách', { people: TWO, thread: TX, threads: THREADS }],
      ['bảy người trùng tên', { people: SEVEN, thread: TD, threads: THREADS }],
      ['bản ghi của khách có sẵn trong mã trang đang mở', { people: TWO, thread: TD, threads: { [B.id]: TB }, pageThreads: [[D.id, TD]] }],
      ['dữ liệu gắn sai người', { people: TWO, thread: TD, threads: THREADS, uidMode: 'swap' }],
      ['bấm đúng người mà trang mở người trùng tên khác', { people: TWO, thread: TD, threads: THREADS, rowOpens: B.id }],
      ['tên rút gọn ra hai người trùng tên, khách là người thứ hai', { people: [A, M, M2, C], thread: TD, threads: THREADS }],
      ['tên rút gọn, không đọc được mã người', { people: [A, M, M2, C], thread: TD, threads: THREADS, uidMode: 'none' }],
      ['tên rút gọn, không ai có số của khách', { people: [A, M, M2, C], thread: TX, threads: THREADS }],
      ['tên rút gọn ra hai người trùng tên, lượt không có số của khách', { people: [A, M, M2, C] }],
      ['danh sách chưa lọc có hai dòng trùng tên, khách là người thứ hai', { people: TWO, thread: TD, threads: THREADS, filterDelay: 'never', recent: [B.id, D.id, A.id] }],
      ['hai dòng Messenger của hai người trùng tên, khách là người thứ hai', { sections: { messenger: 2 }, thread: TX, threads: { [B.id]: TB, [ROW2]: TX } }],
      ['hai dòng Messenger trùng tên, không đọc được mã người', { sections: { messenger: 2 }, thread: TX, threads: { [B.id]: TB, [ROW2]: TX }, uidMode: 'none' }],
      ['hai dòng Messenger trùng tên, lượt không có số của khách', { sections: { messenger: 2 } }],
      ['tải lại hộp thư xong ra hai người trùng tên, khách là người thứ hai', { people: TWO, thread: TD, threads: THREADS, loads: stuckLoads({}) }],
      ['tải lại hộp thư xong ra hai người trùng tên, không ai có số của khách', { people: TWO, thread: TX, threads: THREADS, loads: stuckLoads({}) }],
      ['tải lại hộp thư xong ra hai người trùng tên, lượt không có số của khách', { people: TWO, threads: THREADS, loads: stuckLoads({}) }]
    ]

    if (only !== 'new' && only !== 'mutate') {
      let count = 0
      const stops = { search: 0, retry: 0, reload: 0 }
      const all = [...T.CASES, ...V779_CASES, ...V795_CASES, ...V797_CASES, ...V796_CASES]
      for (const [label, scenario] of all) {
        const old = await T.run(tab, V.OLD_CODE, scenario)
        for (const [kind, extra] of [['bản app chưa có ô', {}], ['ô có tích', { sendSameName: true }], ['ô không tích', { sendSameName: false }]]) {
          const now = await T.run(tab, V.NEW_CODE, { ...scenario, ...extra })
          try {
            const stage = extra.sendSameName === false ? expectedStop(scenario, old) : null
            if (stage) {
              stopped(stage, now, scenario.name)
              stops[stage]++
              // Phần đối chiếu số của khách chạy y như V796 rồi mới dừng; không thêm dòng tiến trình nào.
              assert.deepEqual(now.fetches, old.fetches)
              assert.deepEqual(now.log.filter(l => l.startsWith('log:') && !old.log.includes(l)), [])
            } else same(old, now)
            noSecrets(now)
          } catch (error) { fail(label + ' / ' + kind, old, now, error) }
          count++
        }
      }
      assert.ok(stops.search >= 8 && stops.retry >= 3 && stops.reload >= 2, 'phải có ca dừng ở cả ba lần tìm: ' + JSON.stringify(stops))
      passed++
      console.log(`PASS Chromium: ${all.length} ca cũ (${T.CASES.length} V773, ${V779_CASES.length} V779, ${V795_CASES.length} V795, ${V797_CASES.length} V797, ${V796_CASES.length} trùng tên V796), mỗi ca 3 kiểu (${count} lượt): bản app chưa có ô và ô có tích như V796 từng bước; ô không tích dừng ${stops.search} lượt ở lần tìm đầu, ${stops.retry} ở tên rút gọn, ${stops.reload} sau tải lại, còn lại như V796`)
    }

    // [tên, kịch bản, kiểm(old = V796, now = V799)]
    const OFF = { sendSameName: false }
    const CASES = [
      ['không tích, hai người trùng tên, lượt không có số của khách: không gửi (V796 gửi người đầu)', { ...OFF, people: TWO, threads: THREADS }, (old, now) => {
        sentTo(B, old)
        stopped('search', now)
        assert.deepEqual([now.result.sameName, now.fetches, now.searches, now.navigations], [{ search: { people: 2, skip: 'no_thread', stopped: true } }, [], 1, []])
        assert.ok(!now.actions.includes('threadRecord') && !now.actions.includes('pickConversationRow'))
      }],
      ['không tích, khách là người thứ hai: vẫn gửi đúng người', { ...OFF, people: TWO, thread: TD, threads: THREADS }, (old, now) => {
        same(old, now)
        sentTo(D, now)
        assert.deepEqual([now.picks, now.result.sameName.search.matched, now.result.sameName.search.stopped], [['pick:' + D.id], true, undefined])
      }],
      ['không tích, khách là người thứ nhất: vẫn gửi đúng người', { ...OFF, people: TWO, thread: TB, threads: THREADS }, (old, now) => {
        same(old, now)
        sentTo(B, now)
      }],
      ['không tích, không ai có số của khách: không gửi (V796 gửi người đầu)', { ...OFF, people: TWO, thread: TX, threads: THREADS }, (old, now) => {
        sentTo(B, old)
        stopped('search', now)
        const info = now.result.sameName.search
        assert.deepEqual([now.fetches, info.people, info.checked, info.matched, info.stopped], [[B.id, D.id], 2, 2, false, true])
      }],
      ['không tích, bảy người trùng tên (quá mức đối chiếu): không gửi', { ...OFF, people: SEVEN, thread: TD, threads: THREADS }, (old, now) => {
        sentTo(B, old)
        stopped('search', now)
        assert.deepEqual([now.fetches, now.result.sameName.search.people, now.result.sameName.search.skip], [[], 7, 'count'])
      }],
      ['không tích, không đọc được mã người: không gửi', { ...OFF, people: TWO, thread: TD, threads: THREADS, uidMode: 'none' }, (old, now) => {
        sentTo(B, old)
        stopped('search', now)
        assert.equal(now.result.sameName.search.skip, 'uid')
      }],
      ['không tích, tải mã trang lỗi: không gửi', { ...OFF, people: TWO, thread: TD, threads: { [B.id]: 'http', [D.id]: 'http' } }, (old, now) => {
        sentTo(B, old)
        stopped('search', now)
        assert.equal(now.result.sameName.search.unread, 2)
      }],
      ['không tích, Desktop tự chụp: không chụp trong khối, giữ ô tìm kiếm để app chụp sau', { ...OFF, people: TWO, threads: THREADS, capture: true }, (old, now) => {
        stopped('search', now)
        assert.deepEqual([now.shots, now.searchText], [[], NAME])
      }],
      ['không tích, chỉ một người đúng tên: gửi như V796', { ...OFF }, (old, now) => {
        same(old, now)
        sentTo(B, now)
        assert.equal(now.result.sameName, undefined)
      }],
      ['không tích, người trùng tên thứ hai đang bị ẩn: gửi người đang hiện như V796', { ...OFF, people: [A, B, { ...D, hidden: true }, C], threads: THREADS }, (old, now) => {
        same(old, now)
        sentTo(B, now)
      }],
      ['không tích, một người hiện tên hai lần trong khung của mình: gửi như V796', { ...OFF, people: [A, { ...B, twice: true }, C] }, (old, now) => {
        same(old, now)
        sentTo(B, now)
      }],
      ['không tích, tên rút gọn ra hai người trùng tên, lượt không có số: mã trùng tên (V796 báo không tìm thấy)', { ...OFF, people: [A, M, M2, C] }, (old, now) => {
        assert.deepEqual([old.result.reason, old.retry.ambiguous], ['not_found', true])
        stopped('retry', now)
        assert.deepEqual([now.result.sameName, now.retry.ambiguous, now.searches], [{ retry: { people: 2, stopped: true } }, true, 2])
      }],
      ['không tích, tên rút gọn, khách là người thứ hai: vẫn gửi đúng người', { ...OFF, people: [A, M, M2, C], thread: TD, threads: THREADS }, (old, now) => {
        same(old, now)
        sentTo(D, now)
      }],
      ['không tích, tên rút gọn, không ai có số của khách: mã trùng tên', { ...OFF, people: [A, M, M2, C], thread: TX, threads: THREADS }, (old, now) => {
        assert.equal(old.result.reason, 'not_found')
        stopped('retry', now)
        assert.deepEqual([now.result.sameName.retry.matched, now.result.sameName.retry.stopped], [false, true])
      }],
      ['không tích, tên rút gọn, người trùng tên đứng trước đang bị ẩn: báo không tìm thấy như V796', { ...OFF, people: [A, { ...M2, hidden: true }, M] }, (old, now) => {
        same(old, now)
        assert.deepEqual([now.result.reason, now.retry.ambiguous, now.picks], ['not_found', true, []])
      }],
      ['không tích, tải lại hộp thư xong ra hai người trùng tên, lượt không có số: mã trùng tên (V796 báo không tìm thấy)', { ...OFF, people: TWO, threads: THREADS, loads: stuckLoads({}) }, (old, now) => {
        assert.deepEqual([old.result.reason, old.result.searchReload.result], ['not_found', 'answered'])
        stopped('reload', now)
        assert.deepEqual([now.result.sameName, now.result.searchReload.result, now.navigations], [{ reload: { people: 2, stopped: true } }, 'answered', [RELOAD_URL]])
      }],
      ['không tích, tải lại hộp thư xong, khách là người thứ hai: vẫn gửi đúng người', { ...OFF, people: TWO, thread: TD, threads: THREADS, loads: stuckLoads({}) }, (old, now) => {
        same(old, now)
        sentTo(D, now)
      }],
      ['không tích, tải lại vẫn không hiện gì: FB62 như V796', { ...OFF, people: TWO, threads: THREADS, loads: stuckLoads({ search: ['blank'] }) }, (old, now) => {
        same(old, now)
        assert.equal(now.result.reason, 'search_not_responding')
      }],
      ['không tích, hai dòng Messenger trùng tên ở danh sách đã lọc: mã trùng tên ở bước chọn dòng như V796', { ...OFF, sections: { messenger: 2 } }, (old, now) => {
        same(old, now)
        assert.deepEqual([now.result.reason, now.result.actionResult.errorCode, now.result.actionResult.data.stage], ['duplicate_name', 'err_fb_page_inbox_duplicate_name', undefined])
      }],
      ['không tích, bị dừng lúc đang đối chiếu: thoát ngay, không bấm, không gõ, không gửi', { ...OFF, people: TWO, thread: TX, threads: THREADS, abortOnAction: 'threadRecord' }, (old, now) => {
        assert.match(now.error || '', /Aborted|huỷ/)
        assert.deepEqual([now.picks, now.rowClicks, now.typed, now.sent], [[], 0, [], []])
      }],
      ['tích, hai người trùng tên, lượt không có số của khách: gửi người đầu như V796', { sendSameName: true, people: TWO, threads: THREADS }, (old, now) => {
        same(old, now)
        sentTo(B, now)
        assert.deepEqual(now.result.sameName, { search: { people: 2, skip: 'no_thread' } })
      }],
      ['bản app chưa có ô (không có biến), hai người trùng tên: gửi người đầu như V796', { people: TWO, threads: THREADS }, (old, now) => {
        same(old, now)
        sentTo(B, now)
      }],
      ['biến không phải true / false (chuỗi "false"): coi như không có, chạy như V796', { sendSameName: 'false', people: TWO, threads: THREADS }, (old, now) => {
        same(old, now)
        sentTo(B, now)
      }],
      ['tích, tên rút gọn ra hai người trùng tên: báo không tìm thấy như V796', { sendSameName: true, people: [A, M, M2, C] }, (old, now) => {
        same(old, now)
        assert.deepEqual([now.result.reason, now.result.sameName], ['not_found', undefined])
      }],
      ['bản app chưa có ô, tải lại hộp thư xong ra hai người trùng tên: báo không tìm thấy như V796', { people: TWO, threads: THREADS, loads: stuckLoads({}) }, (old, now) => {
        same(old, now)
        assert.equal(now.result.reason, 'not_found')
      }]
    ]
    for (const [label, scenario, check] of CASES) {
      const old = await T.run(tab, V.OLD_CODE, scenario)
      const now = await T.run(tab, V.NEW_CODE, scenario)
      try {
        await check(old, now, scenario)
        assert.ok(now.sent.length <= 1 && now.typed.length <= 1, 'không bao giờ nhập hay gửi hai lần')
        assert.deepEqual(now.log.filter(l => l.startsWith('log:') && !old.log.includes(l)), [], 'không thêm dòng tiến trình mới so với V796')
        noSecrets(now)
      } catch (error) { fail(label, old, now, error) }
      passed++
      console.log('PASS', label)
    }

    if (only !== 'new') {
      const MUTATIONS = [
        ['bản app chưa có ô cũng bị chặn (cách 1)', 'const sameNameBlocked = vars.pageInboxSendSameName === false', 'const sameNameBlocked = vars.pageInboxSendSameName !== true'],
        ['đảo nghĩa ô chọn', 'const sameNameBlocked = vars.pageInboxSendSameName === false', 'const sameNameBlocked = vars.pageInboxSendSameName === true'],
        ['lần tìm đầu vẫn bấm người đầu', ', ...(sameNameBlocked ? { stopSameName: true } : {}) })', ' })'],
        ['dừng cả khi chỉ có một người đúng tên', 'if (payload.stopSameName && same.length >= 2) return', 'if (payload.stopSameName && same.length >= 1) return'],
        ['không bấm theo mã người khi ô không tích', '{ ...searchQuery, ...(knownPerson ? { personUid: knownPerson } : {}), ...(sameNameBlocked', '{ ...searchQuery, ...(sameNameBlocked'],
        ['trả mã trùng tên cả khi ô có tích / bản app cũ', '  if (sameNameBlocked && searchResult && searchResult.found !== true && searchResult.ambiguous === true && Number(searchResult.people) >= 2) {', '  if (searchResult && searchResult.found !== true && searchResult.ambiguous === true && Number(searchResult.people) >= 2) {'],
        ['không đòi từ hai người đang hiện', "searchResult.ambiguous === true && Number(searchResult.people) >= 2) {", 'searchResult.ambiguous === true) {'],
        ['không trả mã trùng tên ở tên rút gọn / sau tải lại', "    const stopStage = searchExtra.searchReload ? 'reload' : searchExtra.searchRetry ? 'retry' : 'search'", "    const stopStage = 'search'"],
        ['không ghi lượt dừng vào số đo', '    stopInfo.stopped = true\n', ''],
        ['xoá ô tìm kiếm trước khi app chụp', "    searchNeedsCleanup = false\n    return {\n      ...evidenceSample(), error: sameNameMessage", "    return {\n      ...evidenceSample(), error: sameNameMessage"],
        ['không báo lượt lỗi cho app chụp ảnh', '      ...evidenceSample(), error: sameNameMessage,', '      error: sameNameMessage,'],
        ['không ghi số người trùng tên ở tên rút gọn / sau tải lại', 'return { ok: false, found: false, ambiguous: true, people: same.length, count: items.length, itemBefore, noResultText };\n      }', 'return { ok: false, found: false, ambiguous: true, count: items.length, itemBefore, noResultText };\n      }']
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
  console.log(`V799 đạt (migration md5 ${md5(V.migration)}, khối 2885 ${V.BLOCK.oldMd5} → ${V.NEW_MD5})`)
  process.exit(0)
})().catch(error => { console.error(error); process.exit(1) })
