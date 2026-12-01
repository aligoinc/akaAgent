#!/usr/bin/env node
/*
 * Nút của tin chủ động Trợ lý aka trên Desktop (đợt 3, docs WebApp AKA_ASSISTANT_SALES_TODAY_PLAN.md mục 11): chạy mã thật (dựng
 * bằng esbuild) của bộ đọc chi tiết thông báo (src/shared/notificationCenter.ts), đích nút
 * (src/renderer/src/components/Notifications/notificationTargets.ts) và địa chỉ hội thoại của trang Chat.
 * Dùng: node scripts/assistant-sales-today/desktop-actions-smoke.cjs
 */
const path = require('path'), os = require('os'), fs = require('fs'), assert = require('assert/strict'), esbuild = require('esbuild')
const ROOT = path.resolve(__dirname, '../..')
const out = fs.mkdtempSync(path.join(os.tmpdir(), 'assistant-actions-'))
function load(entry, external = []) {
  const file = path.join(out, path.basename(entry).replace(/\.tsx?$/, '.cjs'))
  esbuild.buildSync({ entryPoints: [path.join(ROOT, entry)], bundle: true, platform: 'node', format: 'cjs', outfile: file, logLevel: 'silent',
    external, jsx: 'automatic' })
  return require(file)
}
const center = load('src/shared/notificationCenter.ts')
const targets = load('src/renderer/src/components/Notifications/notificationTargets.ts')
// ChatPage dựng cả React (chỉ gọi hàm địa chỉ).
const chat = load('src/renderer/src/pages/ChatPage.tsx')
let passed = 0
function ok(name, fn) { fn(); passed += 1; console.log(`ok  - ${name}`) }

const UUID = '5d41402a-bc4b-2a76-b971-9d911017c592'
const detail = (actions) => center.parseNotificationDetail({
  id: 7, eventType: 'assistant.proactive', severity: 'warning', title: 'Khách đang chờ bạn trả lời', body: 'x',
  occurredAt: '2026-12-01T03:00:00Z', createdAt: '2026-12-01T03:00:00Z', readAt: null, emailState: 'none', pushState: 'none',
  campaignId: null, accountId: null, dataGroupId: null, entityKey: 'assistant:staff',
  content: { kind: 'assistant', headline: 'Khách đang chờ bạn trả lời', sections: [], actions }
})

ok('đọc nút open_chat (mã công khai Chat Web)', () => {
  const d = detail([{ kind: 'open_chat', label: 'Trả lời khách', conversationId: UUID, chatConversationId: 51006 }])
  assert.deepEqual(d.content.actions, [{ kind: 'open_chat', label: 'Trả lời khách', campaignId: null, campaignIds: [], accountId: null, conversationId: UUID }])
})
ok('bỏ nút thiếu đối tượng, loại lạ, mã hội thoại sai dạng; tối đa 3 nút', () => {
  const d = detail([
    { kind: 'open_chat', label: 'Trả lời', conversationId: '../x' },
    { kind: 'open_campaign', label: 'Xem' },
    { kind: 'delete_everything', label: 'Xoá', campaignId: 1 },
    { kind: 'open_campaign', label: 'Xem chiến dịch', campaignId: '12' },
    { kind: 'resume_campaign', label: 'Tiếp tục chạy', campaignId: 13 },
    { kind: 'relogin_account', label: 'Đăng nhập lại', accountId: 5 },
    { kind: 'add_data', label: 'Thêm data', campaignId: 14 }
  ])
  assert.deepEqual(d.content.actions.map(a => a.kind), ['open_campaign', 'resume_campaign', 'relogin_account'])
  assert.equal(d.content.actions[0].campaignId, 12)
})
ok('thông báo không có nút: không có actions', () => {
  assert.equal(detail(undefined).content.actions, undefined)
})
ok('đích nút: Trả lời khách mở trang Chat khi có Chat', () => {
  const d = detail([{ kind: 'open_chat', label: 'Trả lời người đầu tiên', conversationId: UUID }])
  assert.deepEqual(targets.notificationActionTargets(d.content, true), [{ target: { kind: 'chat', conversationId: UUID }, label: 'Trả lời người đầu tiên' }])
  assert.deepEqual(targets.notificationActionTargets(d.content, false), [], 'không có trang Chat: không hiện nút')
  assert.equal(targets.notificationTargetLabel({ kind: 'chat', conversationId: UUID }), 'Trả lời khách')
})
ok('đích nút: lệnh ghi thành Mở chiến dịch, đăng nhập lại thành Mở tài khoản, trùng đích giữ nút đầu', () => {
  const d = detail([
    { kind: 'resume_campaign', label: 'Tiếp tục chạy', campaignId: 9 },
    { kind: 'open_campaign', label: 'Xem lý do', campaignId: 9 },
    { kind: 'relogin_account', label: 'Đăng nhập lại', accountId: 4 }
  ])
  assert.deepEqual(targets.notificationActionTargets(d.content, true), [
    { target: { kind: 'campaign', id: 9 }, label: 'Mở chiến dịch' },
    { target: { kind: 'account', id: 4 }, label: 'Mở tài khoản' }
  ])
})
ok('đích nút: Xem các chiến dịch mở chiến dịch đầu, Xem chiến dịch (A5 không Chat)', () => {
  const d = detail([{ kind: 'open_campaigns', label: 'Xem 3 chiến dịch', campaignIds: [21, 22, 23] }])
  assert.deepEqual(targets.notificationActionTargets(d.content, false), [{ target: { kind: 'campaign', id: 21 }, label: 'Xem 3 chiến dịch' }])
  const a5 = detail([{ kind: 'open_campaign', label: 'Xem chiến dịch', campaignId: 7504 }])
  assert.deepEqual(targets.notificationActionTargets(a5.content, true), [{ target: { kind: 'campaign', id: 7504 }, label: 'Xem chiến dịch' }])
})
ok('địa chỉ hội thoại Chat Web: cùng gốc trang Chat, chặn mã sai dạng', () => {
  assert.equal(chat.chatConversationUrl('https://chat.akabiz.biz/', UUID), `https://chat.akabiz.biz/c/${UUID}`)
  assert.equal(chat.chatConversationUrl('https://chat.akabiz.biz/inbox?x=1', 'abcDEF_123-x'), 'https://chat.akabiz.biz/c/abcDEF_123-x')
  assert.equal(chat.chatConversationUrl('https://chat.akabiz.biz/', '../../evil'), null)
  assert.equal(chat.chatConversationUrl('https://chat.akabiz.biz/', 'short'), null)
})

fs.rmSync(out, { recursive: true, force: true })
console.log(`desktop-actions-smoke: đạt (${passed} nhóm)`)
