#!/usr/bin/env node
// Kiểm hàm tra số của mã cuộc trò chuyện (t_<số>) của khách inbox Page trong kho trên máy (SQLite): getPageInboxConversationNumber.
// Khối gửi tin hộp thư Page dùng số này để nhận đúng người khi Page có nhiều người trùng tên (V796). Dùng kho tạm, không chạm kho thật.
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
        : `module.exports = { requireCurrentUser: () => ({ staffId: 7, organizationId: 3 }), getCurrentUserCredentials: () => ({ username: 'u', password: 'p' }) }` }))
    } }]
  })
  const repo = require(outfile)
  const number = repo.getPageInboxConversationNumber
  let passed = 0
  const check = (name, fn) => { fn(); passed++; console.log('PASS', name) }

  // Kho trống (lần gọi đầu tự tạo bảng).
  check('kho chưa có khách nào: trả rỗng', () => assert.equal(number(135, '900', '5500000000000003'), ''))

  const Database = require('better-sqlite3')
  const db = new Database(repo.getLocalDataDbPath())
  const add = (accountId, uid, extra, isDelete = 0) => db.prepare(`INSERT INTO auto_account_contacts
    (account_id, contact_type, name, uid, extra_data, is_delete, staff_id, organization_id) VALUES (?, 'page_inbox_customer', 'Khách', ?, ?, ?, 7, 3)`)
    .run(accountId, uid, extra === null ? null : JSON.stringify(extra), isDelete)
  add(135, '5500000000000003', { pageUid: '900', conversationId: 't_3100000000000001', lastMessageText: 'xin chào' })
  add(135, '5600000000000004', { pageUid: '900', conversationId: 't_1600000000000002' })
  add(135, '1000000000000001', { pageUid: '901', conversationId: 't_2000000000000001' })
  add(136, '5500000000000003', { pageUid: '900', conversationId: 't_4000000000000001' })
  add(135, '1000000000000002', { pageUid: '900' })
  add(135, '1000000000000003', { pageUid: '900', conversationId: '3101783120054399' })
  add(135, '1000000000000004', { pageUid: '900', conversationId: 't_12345' })
  add(135, '1000000000000005', { pageUid: '900', conversationId: 't_31017831200543a0' })
  add(135, '1000000000000006', { pageUid: '900', conversationId: 12345678901234 })
  add(135, '1000000000000007', null)
  add(135, '1000000000000008', { pageUid: '900', conversationId: 't_5000000000000008' }, 1)
  db.prepare(`INSERT INTO auto_account_contacts (account_id, contact_type, name, uid, extra_data) VALUES (135, 'friend', 'Bạn', '1000000000000009', ?)`)
    .run(JSON.stringify({ pageUid: '900', conversationId: 't_6000000000000009' }))
  db.close()

  check('đúng tài khoản, Page, mã khách: trả số, bỏ tiền tố t_', () => {
    assert.equal(number(135, '900', '5500000000000003'), '3100000000000001')
    assert.equal(number(135, '900', '5600000000000004'), '1600000000000002')
    assert.equal(number(135, ' 900 ', ' 5500000000000003 '), '3100000000000001')
  })
  check('hai khách trùng tên ra hai số khác nhau', () => assert.notEqual(number(135, '900', '5500000000000003'), number(135, '900', '5600000000000004')))
  check('tài khoản khác quét cùng khách: mỗi tài khoản lấy bản của mình', () => assert.equal(number(136, '900', '5500000000000003'), '4000000000000001'))
  check('khác Page, khác tài khoản, không có khách: trả rỗng', () => {
    assert.equal(number(135, '900', '1000000000000001'), '')
    assert.equal(number(135, '901', '5500000000000003'), '')
    assert.equal(number(137, '900', '5500000000000003'), '')
    assert.equal(number(135, '900', '9999999999999999'), '')
  })
  check('mã cuộc trò chuyện thiếu hoặc sai dạng: trả rỗng', () => {
    for (const uid of ['1000000000000002', '1000000000000003', '1000000000000004', '1000000000000005', '1000000000000006', '1000000000000007']) {
      assert.equal(number(135, '900', uid), '', uid)
    }
  })
  check('khách đã bị xoá khỏi danh sách vẫn tra được (mã cuộc trò chuyện không đổi)', () => assert.equal(number(135, '900', '1000000000000008'), '5000000000000008'))
  check('loại liên hệ khác không tính', () => assert.equal(number(135, '900', '1000000000000009'), ''))
  check('tham số trống hoặc sai kiểu: trả rỗng, không ném lỗi', () => {
    assert.equal(number(135, '', '5500000000000003'), '')
    assert.equal(number(135, '900', ''), '')
    assert.equal(number(NaN, '900', '5500000000000003'), '')
    assert.equal(number(135.5, '900', '5500000000000003'), '')
    assert.equal(number(135, null, undefined), '')
    assert.equal(number(135, '900', "5500000000000003' OR '1'='1"), '')
  })
  check('chỉ đọc: kho không đổi sau các lần tra', () => {
    const again = new Database(repo.getLocalDataDbPath(), { readonly: true })
    try { assert.equal(again.prepare('SELECT count(*) AS n FROM auto_account_contacts').get().n, 12) } finally { again.close() }
  })
  fs.rmSync(dir, { recursive: true, force: true })
  console.log(`Đạt ${passed} nhóm`)
  process.exit(0)
})().catch(error => { console.error(error); process.exit(1) })
