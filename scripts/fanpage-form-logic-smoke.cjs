#!/usr/bin/env node
// Kiểm phần logic form đăng fanpage (docs/FANPAGE_PLAN.md bản 3, anh chốt 04/12/2026), không cần Electron:
//   node scripts/fanpage-form-logic-smoke.cjs
// - Chia Page theo nick (assignPagesToAccounts, resolvePagePostAssignment: thiếu danh sách Page, Page không thuộc nick nào, nick không có Page,
//   hỏi một lần rồi nhớ lựa chọn). Phần video / Reels đã bỏ 07/12/2026 (anh chốt bỏ video, giữ việc 1 và 3).
'use strict'
const assert = require('node:assert/strict')
const path = require('node:path')

const ROOT = path.resolve(__dirname, '..')
let passed = 0
let failed = 0
async function check(name, fn) {
  try { await fn(); passed++; console.log(`PASS ${name}`) } catch (error) { failed++; console.log(`FAIL ${name}: ${error.stack || error.message}`) }
}

async function load(entry) {
  const esbuild = require(path.join(ROOT, 'node_modules/esbuild'))
  const out = await esbuild.build({ entryPoints: [path.join(ROOT, entry)], bundle: true, platform: 'node', format: 'cjs', write: false,
    target: 'node20', logLevel: 'silent' })
  const mod = { exports: {} }
  new Function('module', 'exports', 'require', out.outputFiles[0].text)(mod, mod.exports, require)
  return mod.exports
}

async function main() {
  const shared = await load('src/shared/facebookPagePost.ts')
  const assign = await load('src/renderer/src/components/CampaignPanels/pagePostAssignment.ts')
  const names = { 1: 'Ngọc Anh', 2: 'Minh Hà', 3: 'Lan' }
  const nameOf = id => names[id] || `Tài khoản ${id}`
  const page = (uid, name) => ({ contactType: 'page', uid, name })
  const row = (uid, name) => ({ uid, name, status: 'chờ xử lý' })

  await check('assignPagesToAccounts: mỗi nick chỉ nhận Page nó quản lý; Page chung giao nick đứng trước; Page lạ ra ngoài; giữ thứ tự', async () => {
    const rows = [row('p1', 'A'), row('p2', 'B'), row('p3', 'C'), row('p4', 'D'), row(' p5 ', 'E')]
    const sets = new Map([[1, new Set(['p1', 'p3'])], [2, new Set(['p2', 'p3', 'p5'])]])
    const r = shared.assignPagesToAccounts(rows, [1, 2], sets)
    assert.deepEqual(r.rowsByAccount.get(1).map(x => x.uid), ['p1', 'p3'])
    assert.deepEqual(r.rowsByAccount.get(2).map(x => x.uid), ['p2', ' p5 '])
    assert.deepEqual(r.unassigned.map(x => x.uid), ['p4'])
    assert.deepEqual([...r.alsoManagedBy.entries()], [['p3', [2]]])
    // Đảo thứ tự nick thì Page chung đổi nick đăng.
    const swapped = shared.assignPagesToAccounts(rows, [2, 1], sets)
    assert.deepEqual(swapped.rowsByAccount.get(2).map(x => x.uid), ['p2', 'p3', ' p5 '])
  })

  await check('câu cho khách: Page không thuộc nick nào (tối đa 3 tên)', async () => {
    const one = shared.unassignedPagesMessage(['Shop Hoa Mai'], ['Ngọc Anh', 'Minh Hà'])
    assert.equal(one.title, '1 Page không thuộc nick nào đã chọn')
    assert.equal(one.message, '"Shop Hoa Mai" không có trong danh sách Page của Ngọc Anh, Minh Hà nên sẽ bị bỏ ra. Muốn giữ Page này, thêm nick quản lý nó vào ô Tài khoản.')
    const many = shared.unassignedPagesMessage(['A', 'B', 'C', 'D', 'E'], ['X'])
    assert.match(many.message, /^"A", "B", "C" và 2 Page khác không có trong danh sách Page của X/)
    // Cùng Page nhập hai lần chỉ nêu một lần.
    assert.equal(shared.unassignedPagesMessage(['A', 'A'], ['X']).title, '1 Page không thuộc nick nào đã chọn')
    // Video / Reels đã bỏ: không còn hàm nào của phần đó.
    for (const name of ['pageVideoTooLargeMessage', 'formatVideoDuration', 'checkPageReelsVideo', 'pagePostMediaCompositionError']) {
      assert.equal(shared[name], undefined, name)
    }
  })

  const lists = { 1: [page('p1', 'A'), page('p3', 'C')], 2: [page('p2', 'B'), page('p3', 'C'), { contactType: 'group', uid: 'p4' }], 3: [] }
  const listPages = async id => {
    if (id === 9) throw new Error('mất mạng')
    return lists[id] || []
  }
  const resolve = (accountIds, rows, acceptedSignature = null) =>
    assign.resolvePagePostAssignment({ accountIds, rows, nameOf, acceptedSignature, listPages })

  await check('lưu: chia đúng theo nick, không hỏi khi mọi Page đều có nick quản lý', async () => {
    const r = await resolve([1, 2], [row('p1', 'A'), row('p2', 'B'), row('p3', 'C')])
    assert.equal(r.kind, 'ok')
    assert.deepEqual([...r.rowsByAccount.entries()].map(([id, rs]) => [id, rs.map(x => x.uid)]), [[1, ['p1', 'p3']], [2, ['p2']]])
  })

  await check('lưu: Page không thuộc nick nào → hỏi "Bỏ Page và lưu"; đồng ý rồi lưu lại thì không hỏi nữa, Page đó bị bỏ', async () => {
    const rows = [row('p1', 'A'), row('p2', 'B'), row('p4', 'Shop lạ')]
    const r = await resolve([1, 2], rows)
    assert.equal(r.kind, 'confirm')
    assert.equal(r.title, '1 Page không thuộc nick nào đã chọn')
    assert.equal(r.confirmText, 'Bỏ Page và lưu')
    assert.match(r.message, /"Shop lạ" không có trong danh sách Page của Ngọc Anh, Minh Hà/)
    const again = await resolve([1, 2], rows, r.signature)
    assert.equal(again.kind, 'ok')
    assert.deepEqual([...again.rowsByAccount.values()].flat().map(x => x.uid), ['p1', 'p2'])
    // Danh sách đổi thì hỏi lại.
    const changed = await resolve([1, 2], [...rows, row('p9', 'Khác')], r.signature)
    assert.equal(changed.kind, 'confirm')
  })

  await check('lưu: nick không quản lý Page nào trong danh sách → hỏi, không tạo chiến dịch cho nick đó; mọi Page lạ → báo lỗi', async () => {
    const r = await resolve([1, 2], [row('p1', 'A')])
    assert.equal(r.kind, 'confirm')
    assert.equal(r.title, 'Có nick không quản lý Page nào')
    assert.equal(r.confirmText, 'Vẫn lưu')
    assert.match(r.message, /Nick "Minh Hà" không quản lý Page nào trong danh sách nên không tạo chiến dịch cho nick này/)
    const ok = await resolve([1, 2], [row('p1', 'A')], r.signature)
    assert.deepEqual([...ok.rowsByAccount.entries()].map(([id, rs]) => [id, rs.length]), [[1, 1], [2, 0]])
    const none = await resolve([1, 2], [row('p8', 'X')])
    assert.deepEqual(none, { kind: 'error', message: 'Không Page nào trong danh sách thuộc nick đã chọn. Thêm nick quản lý các Page này vào ô Tài khoản.' })
  })

  await check('lưu: nick chưa có danh sách Page / không đọc được danh sách → báo lỗi, không lưu', async () => {
    assert.deepEqual(await resolve([1, 3], [row('p1', 'A')]), { kind: 'error',
      message: 'Nick "Lan" chưa có danh sách Page. Bấm "Chọn page" để lấy danh sách Page của nick này rồi lưu lại.' })
    assert.deepEqual(await resolve([1, 9], [row('p1', 'A')]), { kind: 'error',
      message: 'Không đọc được danh sách Page của nick "Tài khoản 9". Vui lòng thử lại.' })
    // Một nick thì không đọc danh sách Page (giữ như trước), nên ca huỷ giữa chừng phải dùng từ hai nick.
    const controller = new AbortController()
    controller.abort()
    assert.deepEqual(await assign.resolvePagePostAssignment({ accountIds: [1, 2], rows: [row('p1')], nameOf, acceptedSignature: null, listPages,
      signal: controller.signal }), { kind: 'aborted' })
  })

  console.log(`\n${passed} nhóm kiểm tra đạt${failed ? `, ${failed} hỏng` : ''}`)
  if (failed) process.exitCode = 1
}
main().catch(error => { console.error(error); process.exitCode = 1 })
