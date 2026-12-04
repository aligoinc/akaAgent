#!/usr/bin/env node
// Kiểm phần logic form đăng fanpage (docs/FANPAGE_PLAN.md bản 3, anh chốt 04/12/2026), không cần Electron:
//   node scripts/fanpage-form-logic-smoke.cjs
// - Chia Page theo nick (assignPagesToAccounts, resolvePagePostAssignment: thiếu danh sách Page, Page không thuộc nick nào, nick không có Page,
//   hỏi một lần rồi nhớ lựa chọn); - luật 1 video của bài fanpage (planPagePostMediaAddition); - quy cách Reels (checkPageReelsVideo);
// - giới hạn 100 MB khi chọn tệp (selectLocalCampaignMedia với electronAPI giả).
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
  const media = await load('src/renderer/src/components/CampaignPanels/pagePostMedia.ts')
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

  await check('câu cho khách: Page không thuộc nick nào (tối đa 3 tên), video quá 100 MB, thời lượng', async () => {
    const one = shared.unassignedPagesMessage(['Shop Hoa Mai'], ['Ngọc Anh', 'Minh Hà'])
    assert.equal(one.title, '1 Page không thuộc nick nào đã chọn')
    assert.equal(one.message, '"Shop Hoa Mai" không có trong danh sách Page của Ngọc Anh, Minh Hà nên sẽ bị bỏ ra. Muốn giữ Page này, thêm nick quản lý nó vào ô Tài khoản.')
    const many = shared.unassignedPagesMessage(['A', 'B', 'C', 'D', 'E'], ['X'])
    assert.match(many.message, /^"A", "B", "C" và 2 Page khác không có trong danh sách Page của X/)
    assert.equal(shared.pageVideoTooLargeMessage('quang-cao.mp4', 236 * 1024 * 1024), 'Video "quang-cao.mp4" nặng 236 MB. Video đăng fanpage tối đa 100 MB.')
    assert.equal(shared.pageVideoTooLargeMessage('a.mov', 48.6 * 1024 * 1024), 'Video "a.mov" nặng 48,6 MB. Video đăng fanpage tối đa 100 MB.')
    assert.equal(shared.formatVideoDuration(135), '2:15')
  })

  await check('Reels: chặn thời lượng / kích thước / khung hình Facebook từ chối, nhắc video ngang, không đọc được thì không chặn', async () => {
    const c = (durationSeconds, width, height) => shared.checkPageReelsVideo({ durationSeconds, width, height }, 'x.mp4')
    assert.deepEqual(c(30, 1080, 1920), { error: null, warning: null })
    assert.match(c(135, 1080, 1920).error, /dài 2:15\. Reels chỉ nhận video dài 3–90 giây/)
    assert.match(c(2, 1080, 1920).error, /3–90 giây/)
    assert.equal(c(3, 1080, 1920).error, null)
    assert.equal(c(90.3, 1080, 1920).error, null)
    assert.match(c(30, 480, 854).error, /tối thiểu 540×960/)
    assert.match(c(30, 1080, 2400).error, /khung hình từ 16:9 tới 9:16/)
    assert.deepEqual(c(30, 1920, 1080), { error: null, warning: 'Video ngang vẫn đăng Reels được. Reels hiện đẹp nhất với video dọc 9:16.' })
    assert.deepEqual(shared.checkPageReelsVideo(null, 'x'), { error: null, warning: null })
    assert.equal(shared.pagePostMediaCompositionError(3, 1), 'Facebook không cho đăng ảnh cùng video trong một bài fanpage.')
    assert.equal(shared.pagePostMediaCompositionError(0, 2), 'Mỗi bài đăng fanpage chỉ có 1 video.')
    assert.equal(shared.pagePostMediaCompositionError(5, 0), null)
  })

  await check('luật 1 video: thêm video vào ảnh thì hỏi (dùng video / giữ ảnh); thêm ảnh vào video thì hỏi; "gửi tất cả" chỉ giữ 1 video', async () => {
    const isVideo = item => /\.(mp4|mov)$/i.test(item)
    const plan = media.planPagePostMediaAddition
    assert.deepEqual(plan(['a.jpg', 'b.jpg'], ['c.jpg'], 'all', isVideo), { kind: 'ok', list: ['a.jpg', 'b.jpg', 'c.jpg'], randomOne: false })
    assert.deepEqual(plan(['a.jpg', 'b.jpg', 'c.png'], ['v.mp4'], 'all', isVideo),
      { kind: 'video_over_images', imageCount: 3, useVideo: ['v.mp4'], keepImages: ['a.jpg', 'b.jpg', 'c.png'] })
    assert.deepEqual(plan([], ['a.jpg', 'v.mp4'], 'all', isVideo),
      { kind: 'video_over_images', imageCount: 1, useVideo: ['v.mp4'], keepImages: ['a.jpg'] })
    assert.deepEqual(plan(['v.mp4'], ['a.jpg'], 'all', isVideo), { kind: 'images_over_video', useImages: ['a.jpg'], keepVideo: ['v.mp4'] })
    assert.deepEqual(plan(['v.mp4'], ['w.mov'], 'all', isVideo), { kind: 'ok', list: ['w.mov'], randomOne: true })
    assert.deepEqual(plan(['v.mp4'], ['w.mov'], 'random', isVideo), { kind: 'ok', list: ['v.mp4', 'w.mov'], randomOne: true })
    assert.deepEqual(plan([], ['v.mp4', 'w.mov'], 'all', isVideo), { kind: 'ok', list: ['v.mp4'], randomOne: true })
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

  await check('chọn tệp: video đăng fanpage quá 100 MB bị từ chối bằng câu riêng; ảnh và video ≤ 100 MB qua; không bật giới hạn thì như cũ', async () => {
    const files = {}
    global.window = { electronAPI: { platform: 'linux', getPathForFile: f => `/tmp/${f.name}`, fileExists: () => true } }
    const local = await load('src/renderer/src/components/CampaignPanels/localCampaignMedia.ts')
    const f = (name, size, type) => (files[name] = { name, size, type })
    const pick = (list, videoMaxBytes) => local.selectLocalCampaignMedia(list, { mode: 'image-video', actionId: 'facebook_page_post', target: 'post', videoMaxBytes })
    const big = f('lon.mp4', 236 * 1024 * 1024, 'video/mp4')
    const ok = f('vua.mp4', 100 * 1024 * 1024, 'video/mp4')
    const img = f('a.jpg', 2 * 1024 * 1024, 'image/jpeg')
    const r = pick([big, ok, img], 100 * 1024 * 1024)
    assert.deepEqual(r.failures, ['Video "lon.mp4" nặng 236 MB. Video đăng fanpage tối đa 100 MB.'])
    assert.deepEqual(r.snapshots.map(s => s.name), ['vua.mp4', 'a.jpg'])
    const old = pick([big], undefined)
    assert.deepEqual(old.failures, [])
    assert.equal(old.snapshots.length, 1)
  })

  console.log(`\n${passed} nhóm kiểm tra đạt${failed ? `, ${failed} hỏng` : ''}`)
  if (failed) process.exitCode = 1
}
main().catch(error => { console.error(error); process.exitCode = 1 })
