#!/usr/bin/env node
// Kiểm hàm tra số của mã cuộc trò chuyện (t_<số>) của khách inbox Page trong kho trên máy (SQLite): findPageInboxConversation.
// Khối gửi tin hộp thư Page dùng số này để nhận đúng người khi Page có nhiều người trùng tên (V796). Chiến dịch nhân bản sang tài khoản chưa
// quét vẫn lấy được số do tài khoản khác cùng tổ chức quét trên máy này. Dùng kho tạm, không chạm kho thật.
//   node scripts/page-inbox-conversation-number-smoke.cjs      (tự chạy lại bằng Electron vì better-sqlite3 dựng cho Electron)
'use strict'
const assert = require('node:assert/strict')
const { spawnSync } = require('node:child_process')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const ROOT = path.join(__dirname, '..')
if (!process.versions.electron) {
  const electron = path.join(ROOT, 'node_modules/.bin/electron')
  const run = spawnSync(electron, [__filename], { stdio: 'inherit', env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' } })
  process.exit(run.status ?? 1)
}

;(async () => {
  const { build } = require('esbuild')
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aka-page-inbox-thread-'))
  const outfile = path.join(dir, 'repo.cjs')
  await build({
    entryPoints: [path.join(ROOT, 'src/main/data/repositories/localAccountContactRepository.ts')], outfile, bundle: true, platform: 'node', format: 'cjs',
    logLevel: 'error', packages: 'external',
    banner: { js: `require = require('node:module').createRequire(${JSON.stringify(path.join(ROOT, 'package.json'))});` },
    plugins: [{ name: 'stubs', setup(plugin) {
      plugin.onResolve({ filter: /^electron$/ }, () => ({ path: 'electron', namespace: 'stub' }))
      plugin.onResolve({ filter: /\/currentUser$/ }, () => ({ path: 'currentUser', namespace: 'stub' }))
      plugin.onLoad({ filter: /.*/, namespace: 'stub' }, args => ({ contents: args.path === 'electron'
        ? `module.exports = { app: { getPath: () => ${JSON.stringify(dir)} } }`
        : `module.exports = { requireCurrentUser: () => { globalThis.__userReads = (globalThis.__userReads || 0) + 1; if (globalThis.__signedOut) throw new Error('Chưa đăng nhập'); return { staffId: 7, organizationId: 3 } }, getCurrentUserCredentials: () => ({ username: 'u', password: 'p' }) }` }))
    } }]
  })
  const repo = require(outfile)
  const find = (...args) => { const r = repo.findPageInboxConversation(...args); return [r.number, r.lookup] }
  let passed = 0
  const check = (name, fn) => { fn(); passed++; console.log('PASS', name) }

  // Kho trống (lần gọi đầu tự tạo bảng).
  check('kho chưa có khách nào: không có số, lý do empty_store', () => assert.deepEqual(find(135, '900', '5500000000000003'), ['', 'empty_store']))

  const Database = require('better-sqlite3')
  const db = new Database(repo.getLocalDataDbPath())
  const insert = db.prepare(`INSERT INTO auto_account_contacts
    (account_id, contact_type, name, uid, extra_data, is_delete, staff_id, organization_id) VALUES (?, ?, 'Khách', ?, ?, ?, ?, ?)`)
  const add = (accountId, uid, extra, { isDelete = 0, org = 3, staff = 7, type = 'page_inbox_customer' } = {}) =>
    insert.run(accountId, type, uid, extra === null ? null : JSON.stringify(extra), isDelete, staff, org)
  add(135, '1000000000000009', { pageUid: '900', conversationId: 't_6000000000000009' }, { type: 'friend' })
  check('loại liên hệ khác không tính, kho vẫn là chưa có khách inbox Page', () => assert.deepEqual(find(135, '900', '1000000000000009'), ['', 'empty_store']))

  add(135, '5500000000000003', { pageUid: '900', conversationId: 't_3100000000000001', lastMessageText: 'xin chào' })
  add(135, '5600000000000004', { pageUid: '900', conversationId: 't_1600000000000002' })
  add(135, '1000000000000001', { pageUid: '901', conversationId: 't_2000000000000001' })
  add(136, '5500000000000003', { pageUid: '900', conversationId: 't_4000000000000001' })
  add(135, '1000000000000002', { pageUid: '900' })
  add(135, '1000000000000003', { pageUid: '900', conversationId: '3100000000000009' })
  add(135, '1000000000000004', { pageUid: '900', conversationId: 't_12345' })
  add(135, '1000000000000005', { pageUid: '900', conversationId: 't_31000000000000a0' })
  add(135, '1000000000000006', { pageUid: '900', conversationId: 12345678901234 })
  add(135, '1000000000000008', { pageUid: '900', conversationId: 't_5000000000000008' }, { isDelete: 1 })
  add(135, '1000000000000007', null)
  // Danh sách quét bằng tài khoản 140, chiến dịch nhân bản sang 141 (chưa quét) và 142 (quét Page khác).
  add(140, '2000000000000001', { pageUid: '900', conversationId: 't_7000000000000001' })
  add(142, '2000000000000001', { pageUid: '902', conversationId: 't_7000000000000099' })
  // Hai tài khoản cùng ra một số; hai tài khoản ra hai số khác nhau.
  add(140, '2000000000000002', { pageUid: '900', conversationId: 't_7000000000000002' })
  add(143, '2000000000000002', { pageUid: '900', conversationId: 't_7000000000000002' }, { staff: 8 })
  add(140, '2000000000000003', { pageUid: '900', conversationId: 't_7000000000000003' })
  add(143, '2000000000000003', { pageUid: '900', conversationId: 't_7000000000000004' })
  // Bản của tài khoản đang chạy hỏng mã, tài khoản khác có mã tốt; một bản hỏng và một bản tốt không tính là lệch nhau.
  add(141, '2000000000000004', { pageUid: '900' })
  add(140, '2000000000000004', { pageUid: '900', conversationId: 't_7000000000000005' })
  // Khách chỉ do tổ chức khác quét trên cùng máy.
  add(150, '2000000000000005', { pageUid: '900', conversationId: 't_7000000000000006' }, { org: 4 })
  add(150, '2000000000000002', { pageUid: '900', conversationId: 't_7000000000000077' }, { org: 4 })
  add(151, '2000000000000006', { pageUid: '900', conversationId: 't_7000000000000007' }, { org: null })
  // Mã Page lưu dạng số.
  add(140, '2000000000000007', { pageUid: 900, conversationId: 't_7000000000000008' })
  const total = db.prepare('SELECT count(*) AS n FROM auto_account_contacts').get().n
  db.close()

  check('tài khoản đang chạy có bản ghi: lấy bản của mình, bỏ tiền tố t_', () => {
    assert.deepEqual(find(135, '900', '5500000000000003'), ['3100000000000001', 'account'])
    assert.deepEqual(find(135, '900', '5600000000000004'), ['1600000000000002', 'account'])
    assert.deepEqual(find(135, ' 900 ', ' 5500000000000003 '), ['3100000000000001', 'account'])
  })
  check('tài khoản khác cũng quét khách này: mỗi tài khoản vẫn lấy bản của mình', () => assert.deepEqual(find(136, '900', '5500000000000003'), ['4000000000000001', 'account']))
  check('chiến dịch nhân bản sang tài khoản chưa quét: lấy số do tài khoản khác trên máy quét', () => {
    assert.deepEqual(find(141, '900', '2000000000000001'), ['7000000000000001', 'machine'])
    assert.deepEqual(find(999, '900', '2000000000000001'), ['7000000000000001', 'machine'])
    assert.deepEqual(find(142, '900', '2000000000000001'), ['7000000000000001', 'machine'], 'bản của mình ở Page khác không chặn')
    assert.deepEqual(find(141, '900', '2000000000000007'), ['7000000000000008', 'machine'], 'mã Page lưu dạng số')
    assert.deepEqual(find(141, '900', '1000000000000008'), ['5000000000000008', 'machine'], 'khách đã xoá khỏi danh sách vẫn tra được')
  })
  check('nhiều tài khoản cùng ra một số thì dùng, ra hai số khác nhau thì không dùng số nào', () => {
    assert.deepEqual(find(141, '900', '2000000000000002'), ['7000000000000002', 'machine'])
    assert.deepEqual(find(141, '900', '2000000000000003'), ['', 'conflict'])
    assert.deepEqual(find(141, '900', '5500000000000003'), ['', 'conflict'])
    assert.deepEqual(find(140, '900', '2000000000000003'), ['7000000000000003', 'account'], 'lệch nhau không ảnh hưởng tài khoản có bản của mình')
  })
  check('bản của tài khoản đang chạy thiếu mã thì dùng bản tốt của tài khoản khác', () => assert.deepEqual(find(141, '900', '2000000000000004'), ['7000000000000005', 'machine']))
  check('không lấy dữ liệu tổ chức khác quét trên cùng máy', () => {
    assert.deepEqual(find(141, '900', '2000000000000005'), ['', 'no_customer'])
    assert.deepEqual(find(141, '900', '2000000000000006'), ['', 'no_customer'])
  })
  check('khách đã xoá khỏi danh sách của chính tài khoản vẫn tra được', () => assert.deepEqual(find(135, '900', '1000000000000008'), ['5000000000000008', 'account']))
  check('không có khách, hoặc khách chỉ ở Page khác: không có số, ghi đúng lý do', () => {
    assert.deepEqual(find(135, '900', '9999999999999999'), ['', 'no_customer'])
    assert.deepEqual(find(135, '900', '1000000000000001'), ['', 'other_page'])
    assert.deepEqual(find(135, '901', '5500000000000003'), ['', 'other_page'])
    assert.deepEqual(find(141, '900', '1000000000000001'), ['', 'other_page'])
    assert.deepEqual(find(135, '900', '1000000000000007'), ['', 'other_page'], 'bản ghi không có mã Page')
  })
  check('mã cuộc trò chuyện thiếu hoặc sai dạng: không có số, lý do bad_thread', () => {
    for (const uid of ['1000000000000002', '1000000000000003', '1000000000000004', '1000000000000005', '1000000000000006']) {
      assert.deepEqual(find(135, '900', uid), ['', 'bad_thread'], uid)
      assert.deepEqual(find(141, '900', uid), ['', 'bad_thread'], uid)
    }
  })
  check('tham số trống hoặc sai kiểu: không có số, không ném lỗi', () => {
    for (const args of [[135, '', '5500000000000003'], [135, '900', ''], [NaN, '900', '5500000000000003'], [135.5, '900', '5500000000000003'], [135, null, undefined]]) {
      assert.deepEqual(find(...args), ['', 'no_input'])
    }
    assert.deepEqual(find(135, '900', "5500000000000003' OR '1'='1"), ['', 'no_customer'])
  })
  check('phiên vừa đăng xuất: bản của chính tài khoản vẫn đọc được như trước, phần tài khoản khác báo lỗi cho nơi gọi', () => {
    globalThis.__signedOut = true
    try {
      assert.deepEqual(find(135, '900', '5500000000000003'), ['3100000000000001', 'account'])
      assert.throws(() => find(141, '900', '2000000000000001'), /Chưa đăng nhập/)
    } finally { globalThis.__signedOut = false }
  })

  // So với một bản tính độc lập (đọc cả bảng, không dùng SQL của hàm) trên kho sinh ngẫu nhiên, có mã hỏng, Page khác, tổ chức khác.
  check('kho ngẫu nhiên: trùng bản tính độc lập ở mọi cặp tài khoản, Page, khách', () => {
    const open = new Database(repo.getLocalDataDbPath())
    let seed = 20261216
    const rnd = n => { seed = (seed * 1103515245 + 12345) % 2147483648; return Math.floor(seed / 65536) % n }
    const write = open.prepare(`INSERT OR IGNORE INTO auto_account_contacts (account_id, contact_type, name, uid, extra_data, is_delete, staff_id, organization_id)
      VALUES (?, 'page_inbox_customer', 'Khách', ?, ?, ?, 7, ?)`)
    const accounts = [201, 202, 203, 205, 209, 230], pages = ['910', '911'], uids = Array.from({ length: 60 }, (_, i) => String(3000000000000000 + i))
    open.transaction(() => { for (const acc of accounts) for (const uid of uids) {
      if (rnd(3) === 0) continue
      const thread = [`t_${8000000000000000 + Number(uid.slice(-2))}`, `t_${8000000000000000 + Number(uid.slice(-2))}`, `t_${9000000000000000 + rnd(3)}`, '', 't_xyz'][rnd(5)]
      write.run(acc, uid, JSON.stringify({ pageUid: pages[rnd(4) === 0 ? 1 : 0], conversationId: thread }), rnd(2), [3, 3, 3, 4][rnd(4)])
    } })()
    const all = open.prepare("SELECT * FROM auto_account_contacts WHERE contact_type = 'page_inbox_customer' AND account_id BETWEEN 200 AND 299").all()
      .map(r => ({ ...r, extra: JSON.parse(r.extra_data) }))
    open.close()
    const tally = {}
    for (const acc of [...accounts, 299]) for (const page of pages) for (const uid of uids) {
      const good = r => /^t_\d{10,20}$/.test(r.extra.conversationId || '')
      const mine = all.filter(r => r.account_id === acc && r.uid === uid), seen = all.filter(r => r.uid === uid && (r.account_id === acc || r.organization_id === 3))
      const here = seen.filter(r => r.extra.pageUid === page), values = [...new Set(here.filter(good).map(r => r.extra.conversationId.slice(2)))]
      const own = mine.filter(r => r.extra.pageUid === page && good(r))[0]
      const expected = own ? [own.extra.conversationId.slice(2), 'account'] : values.length === 1 ? [values[0], 'machine'] : values.length > 1 ? ['', 'conflict']
        : ['', here.length ? 'bad_thread' : seen.length ? 'other_page' : 'no_customer']
      const actual = find(acc, page, uid)
      assert.deepEqual(actual, expected, JSON.stringify([acc, page, uid]))
      tally[actual[1]] = (tally[actual[1]] || 0) + 1
    }
    for (const kind of ['account', 'machine', 'conflict', 'bad_thread', 'other_page', 'no_customer']) assert.ok(tally[kind] > 0, kind + ' ' + JSON.stringify(tally))
    console.log('     ', JSON.stringify(tally))
    const clean = new Database(repo.getLocalDataDbPath())
    clean.prepare('DELETE FROM auto_account_contacts WHERE account_id BETWEEN 200 AND 299').run()
    clean.close()
  })

  check('chỉ đọc: kho không đổi sau các lần tra, không thêm chỉ mục', () => {
    const again = new Database(repo.getLocalDataDbPath(), { readonly: true })
    try {
      assert.equal(again.prepare('SELECT count(*) AS n FROM auto_account_contacts').get().n, total)
      assert.equal(again.prepare("SELECT count(*) AS n FROM sqlite_master WHERE type = 'index' AND name NOT LIKE 'sqlite_%' AND tbl_name = 'auto_account_contacts'").get().n, 3)
    } finally { again.close() }
  })

  // Kho lớn (30.000 khách × 2 KB, 12 tài khoản): mỗi data tra một lần ở tiến trình chính nên phải đi chỉ mục, kể cả khi không có khách.
  check('kho lớn: có khách hay không đều tra qua chỉ mục, không quét bảng', () => {
    const big = new Database(repo.getLocalDataDbPath())
    const write = big.prepare(`INSERT INTO auto_account_contacts (account_id, contact_type, name, uid, extra_data, staff_id, organization_id) VALUES (?, 'page_inbox_customer', 'Khách', ?, ?, 7, 3)`)
    const filler = 'x'.repeat(2000)
    big.transaction(() => { for (let i = 0; i < 30000; i++) write.run(300 + (i % 12), String(4000000000000000 + i),
      JSON.stringify({ pageUid: '900', conversationId: 't_' + (5000000000000000 + i), lastMessageText: filler })) })()
    big.close()
    const time = (acc, uid, expected) => {
      const ms = []
      for (let i = 0; i < 40; i++) { const t = process.hrtime.bigint(); const r = find(acc, '900', uid); ms.push(Number(process.hrtime.bigint() - t) / 1e6); assert.deepEqual(r, expected) }
      return ms.sort((x, y) => x - y)[20]
    }
    const own = time(300, '4000000000000000', ['5000000000000000', 'account'])
    const other = time(311, '4000000000000000', ['5000000000000000', 'machine'])
    const none = time(311, '4999999999999999', ['', 'no_customer'])
    console.log(`      trung vị mỗi lần tra: của mình ${own.toFixed(2)} ms, tài khoản khác ${other.toFixed(2)} ms, không có ${none.toFixed(2)} ms`)
    for (const ms of [own, other, none]) assert.ok(ms < 5, String(ms))
  })
  fs.rmSync(dir, { recursive: true, force: true })
  console.log(`Đạt ${passed} nhóm`)
  process.exit(0)
})().catch(error => { console.error(error); process.exit(1) })
