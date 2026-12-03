// V688 (engine v2 Facebook, 30/11/2026, câu 17364 của bộ kiểm lỗi): comment seeding comment đúng bài đã chọn.
//   1. Code block mới chạy được; gỡ đúng các chỗ sửa thì ra đúng code V572 (md5 production đọc 30/11); script trong trang không có ${.
//   2. Chạy đúng code block (bản đang chạy và V688) trong Chromium trên trang nhóm giả (fb-group-fake.cjs, seeding: khung bài có mà nội dung bài
//      lướt qua chưa hiện, cuộn tới thì hiện, mở thẳng link bài: theo hành vi đo trên Facebook thật 30/11). Trang giả ghi comment thật rơi vào bài nào.
//   3. SQL trên PG17: preflight từ chối khi lệch; apply đổi đúng block engine + md5 đã duyệt; block khác không đổi; gỡ về đúng bản trước.
// Vòng comment của đăng nhóm: V572_CODE=v688 node scripts/engine-v2-facebook/v572-smoke.cjs (chạy mọi ca V572 trên code V688).
// Chạy: CHROMIUM_PATH=<Chrome> LC_ALL=C node scripts/engine-v2-facebook/v688-smoke.cjs [--live]   (--live: chỉ in kết quả code đang chạy)
'use strict'
const assert = require('node:assert/strict')
const crypto = require('node:crypto')
const vm = require('node:vm')
const { openFakeGroup, createPageAdapter, BASE, GROUP } = require('./fb-group-fake.cjs')
const V572 = require('../build-v572-sql.cjs')

const LIVE_ONLY = process.argv.includes('--live')
const V = LIVE_ONLY ? null : require('../build-v688-sql.cjs')
// V688_CODE=v710: chạy các ca comment seeding trên code block sau V710 (chỉ phần Chromium; phải ra y như V688).
const NOW_CODE = process.env.V688_CODE === 'v710' ? require('../build-v710-sql.cjs').NEW_CODE : (V && V.NEW_CODE)
const PORT = Number(process.env.FB_V688_TEST_PORT || 55688)
const md5 = text => crypto.createHash('md5').update(text, 'utf8').digest('hex')
let checks = 0, failed = 0
async function check(name, fn) {
  try { await fn(); checks++; console.log(`PASS ${name}`) } catch (error) { failed++; console.log(`FAIL ${name}: ${error.stack || error.message}`) }
}

const ELEMENTS = {
  ...V572.LIVE.elements,
  fb_post_in_uid: "//*[@role='feed']//*[@class='x1yztbdb x1n2onr6 xh8yej3 x1ja2u2z' or @class='x1n2onr6 x1ja2u2z']|//*[@class='x1yztbdb x1n2onr6 xh8yej3 x1ja2u2z']"
}
const P = {
  P1: { id: '111000444', author: 'Lee Danh', comments: 2 },
  P2: { id: '222000555', author: 'Lee Danh' },
  P3: { id: '333000666', author: 'Flyby', comments: 1 },
  P4: { id: '444000777', author: 'Lee Danh' },
  P5: { id: '555000888', author: 'Lee Danh' },
  P6: { id: '666000999', author: 'Flyby' },
  N: { id: '777000222', author: 'Flyby' },
  Q: { id: '888000333', author: 'Flyby', text: '' }
}
const NAME = Object.fromEntries([...Object.entries(P).map(([k, p]) => [p.id, k]), ['888000999', 'ngoài nhóm']])
const ALL = ['P1', 'P2', 'P3', 'P4', 'P5', 'P6']
const feed = keys => keys.map(k => P[k])
const link = key => `${BASE}/groups/${GROUP}/posts/${P[key].id}/`
/** Lượt comment như bước chọn bài trả ra: vị trí khung bài + link bài (url === null: không lấy được link). */
const iter = (position, key, url) => ({ position, postUrl: url === undefined ? link(key) : url || '' })

async function runLoop(browser, code, cfg, iterations, vars = {}) {
  const { pw, comments, close } = await openFakeGroup(browser, { seeding: true, own: null, initialMounted: 99, maxMounted: 3, ...cfg })
  const ops = []
  const page = createPageAdapter(pw, ops)
  const logs = []
  let seq = 0
  const helpers = {
    async elementWith(name, values) { return ELEMENTS[name].replace(/\$\{(\w+)\}/g, (_, k) => String(values[k] ?? '')) },
    async element(name) { return ELEMENTS[name] },
    async prepareCampaignContent() { seq++; return { content: `Nội dung thử ${seq}`, media: [], variantIndex: 0 } },
    async sleep(ms) {
      try { await pw.evaluate(add => { window.__akaClock = (window.__akaClock || 0) + add }, ms) } catch {}
      await new Promise(r => setTimeout(r, Math.min(ms / 10, 300))) // đồng hồ nhanh gấp 10: hộp thoại đổi 80 ms ở trang giả = 0,8 giây thật
    },
    log(message) { logs.push(String(message)) }
  }
  const shared = { ...vars }
  const outs = []
  for (const item of iterations) {
    shared.loopItem = item
    const sandbox = vm.createContext({ input: {}, page, vars: shared, helpers, signal: { aborted: false }, console, setTimeout, clearTimeout })
    try {
      outs.push(await vm.runInContext(`(async () => {\n${code}\n})()`, sandbox))
    } catch (error) {
      outs.push({ thrown: String(error && error.message || error) })
    }
  }
  await close()
  return { outs, comments: comments.map(c => ({ ...c, name: NAME[c.postId] || c.postId })), logs, ops, contents: seq }
}
const names = r => r.comments.map(c => c.name)
const modes = r => r.outs.map(o => o.thrown ? 'ném lỗi' : o.commentFailed ? 'hỏng' : o.commentTarget || (o.commented ? 'cũ' : '-'))
const isBoxMissing = o => o.commentFailed === true && /^waitForSelector timeout:/.test(o.error)

/** Ca: cấu hình trang, các lượt, kết quả phải có; oldWrong = bản đang chạy phải sai ở ca này. */
const SCENARIOS = [
  { name: 'trang hiện đủ ô bình luận: comment đúng P1, P3, P5 ngay trên trang nhóm', cfg: { posts: feed(ALL), maxMounted: 99 },
    iters: [iter(1, 'P1'), iter(3, 'P3'), iter(5, 'P5')], want: ['P1', 'P3', 'P5'], modes: ['feed', 'feed', 'feed'] },
  { name: 'trang chỉ hiện nội dung bài 4–6: vẫn comment đúng P1, P4 (bản đang chạy comment bài khác)', cfg: { posts: feed(ALL), mounted: [3, 4, 5] },
    iters: [iter(1, 'P1'), iter(4, 'P4')], want: ['P1', 'P4'], modes: ['feed', 'feed'], oldWrong: true },
  { name: 'trang chỉ hiện nội dung bài 1–3, bài chọn ở vị trí 6: comment đúng P6 (bản đang chạy báo không thấy ô / comment nhầm)', cfg: { posts: feed(ALL), mounted: [0, 1, 2] },
    iters: [iter(6, 'P6')], want: ['P6'], modes: ['feed'], oldWrong: true },
  { name: 'nội dung bài không hiện khi cuộn tới: mở thẳng link, comment đúng P1 rồi P4', cfg: { posts: feed(ALL), mounted: [3, 4, 5], neverMount: [P.P1.id] },
    iters: [iter(1, 'P1'), iter(4, 'P4')], want: ['P1', 'P4'], modes: ['link', 'link'], oldWrong: true },
  { name: 'hộp thoại đang mở thì trang nền không hiện thêm nội dung: bài sau mở thẳng link', cfg: { posts: feed(ALL), mounted: [0, 1, 2], frozenRender: false },
    iters: [iter(1, 'P1'), iter(5, 'P5')], want: ['P1', 'P5'], modes: ['feed', 'link'], oldWrong: true },
  { name: 'có bài mới chen lên đầu sau khi chọn (khung bài lệch một): không comment bài mới, mở thẳng link P1, P2', cfg: { posts: feed(['N', ...ALL]), maxMounted: 99 },
    iters: [iter(1, 'P1'), iter(2, 'P2')], want: ['P1', 'P2'], modes: ['link', 'link'], oldWrong: true },
  { name: 'bấm ô thì hộp thoại đã sang bài khác mà link trang không đổi: không tin, mở thẳng link', cfg: { posts: feed(ALL), maxMounted: 99, urlStays: [P.P2.id] },
    iters: [iter(1, 'P1'), iter(2, 'P2')], want: ['P1', 'P2'], modes: ['feed', 'link'] },
  { name: 'link trang đã đổi mà hộp thoại vẫn là bài cũ: không gõ vào bài cũ, mở thẳng link', cfg: { posts: feed(ALL), maxMounted: 99, neverLoads: [P.P2.id] },
    iters: [iter(1, 'P1'), iter(2, 'P2')], want: ['P1', 'P2'], modes: ['feed', 'link'], oldWrong: true },
  { name: 'link trang đúng bài mà hộp thoại hiện bài khác (chữ khác): không gõ, mở thẳng link', cfg: { posts: feed(ALL), maxMounted: 99, dialogShows: { [P.P2.id]: P.P3.id } },
    iters: [iter(2, 'P2')], want: ['P2'], modes: ['link'], oldWrong: true },
  { name: 'hộp thoại đổi bài chậm (0,4 giây, cùng người đăng giữ ô nhập): chờ đổi xong rồi mới gõ', cfg: { posts: feed(ALL), maxMounted: 99, swapDelayMs: 400 },
    iters: [iter(1, 'P1'), iter(2, 'P2'), iter(4, 'P4')], want: ['P1', 'P2', 'P4'], modes: ['feed', 'feed', 'feed'] },
  { name: 'chữ trong hộp thoại bị rút gọn "… Xem thêm": vẫn nhận là đúng bài', cfg: { posts: feed(ALL), maxMounted: 99, dialogText: { [P.P2.id]: 'Nội dung… Xem thêm' } },
    iters: [iter(2, 'P2')], want: ['P2'], modes: ['feed'] },
  { name: 'bài chỉ có ảnh (không có chữ để so): nhận theo link trang và hộp thoại đã đổi', cfg: { posts: feed(['P1', 'Q', 'P3']), maxMounted: 99 },
    iters: [iter(1, 'P1'), iter(2, 'Q')], want: ['P1', 'Q'], modes: ['feed', 'feed'] },
  { name: 'bài chọn hai lượt liền cùng một bài (link trang không đổi ở cú bấm): mở thẳng link, không gõ theo link cũ', cfg: { posts: feed(ALL), maxMounted: 99 },
    iters: [iter(1, 'P1'), iter(1, 'P1')], want: ['P1', 'P1'], modes: ['feed', 'link'] },
  { name: 'trang nhóm vừa tải, bấm ô thì Facebook chuyển hẳn sang trang riêng của bài: vẫn đúng bài', cfg: { posts: feed(ALL), maxMounted: 99, readyMs: 600000 },
    iters: [iter(1, 'P1'), iter(3, 'P3')], want: ['P1', 'P3'] },
  { name: 'link bài không mở được: FB41 như hôm nay, không comment bài nào khác, bài sau vẫn comment', cfg: { posts: feed(ALL), mounted: [3, 4, 5], neverMount: [P.P1.id], deadLinks: [P.P1.id] },
    iters: [iter(1, 'P1'), iter(3, 'P3')], want: ['P3'], also: r => assert.ok(isBoxMissing(r.outs[0]), JSON.stringify(r.outs[0])) },
  { name: 'link bài nhảy sang bài khác: không comment, FB41', cfg: { posts: feed(ALL), mounted: [3, 4, 5], neverMount: [P.P1.id], linkGoes: { [P.P1.id]: `/groups/${GROUP}/posts/${P.P6.id}/` } },
    iters: [iter(1, 'P1')], want: [], also: r => assert.ok(isBoxMissing(r.outs[0]), JSON.stringify(r.outs[0])) },
  { name: 'link bài ra trang xác minh: trả FB04 chưa gửi đúng một lần, không comment, các bài sau của data bỏ qua', cfg: { posts: feed(ALL), mounted: [3, 4, 5], neverMount: [P.P1.id], linkGoes: { [P.P1.id]: '/checkpoint/123/' } },
    iters: [iter(1, 'P1'), iter(4, 'P4')], want: [], contents: 1, also: r => {
      assert.deepEqual([r.outs[0].actionResult.errorCode, r.outs[0].actionResult.operationState, r.outs[0].actionResult.actionCode], ['err_fb_checkpoint', 'not_committed', 'fb_comment'])
      assert.equal(JSON.stringify(r.outs[1]), JSON.stringify({ commented: false, position: 4, text: '', imageCount: 0 }))
      assert.ok(!r.ops.some(o => o.op === 'press' && o.label === 'Enter'))
    } },
  { name: 'link bài ra trang đăng nhập: trả FB43 chưa gửi', cfg: { posts: feed(ALL), mounted: [3, 4, 5], neverMount: [P.P1.id], linkGoes: { [P.P1.id]: '/login/?next=x' } },
    iters: [iter(1, 'P1')], want: [], also: r => assert.equal(r.outs[0].actionResult.errorCode, 'err_engine_fb_logged_out') },
  { name: 'comment được bài đầu rồi link bài sau ra trang xác minh: bài đầu giữ thành công, FB04 ở bài sau', cfg: { posts: feed(ALL), mounted: [0, 1, 2], neverMount: [P.P4.id], linkGoes: { [P.P4.id]: '/checkpoint/123/' } },
    iters: [iter(1, 'P1'), iter(4, 'P4'), iter(2, 'P2')], want: ['P1'], contents: 2, also: r => assert.equal(r.outs[1].actionResult.errorCode, 'err_fb_checkpoint') }
]

async function chromiumChecks() {
  const { chromium } = require('playwright')
  const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH, args: ['--no-sandbox'] } : {})
  try {
    for (const s of SCENARIOS) {
      if (LIVE_ONLY) {
        const old = await runLoop(browser, V572.NEW_CODE, s.cfg, s.iters)
        const right = JSON.stringify(names(old)) === JSON.stringify(s.want)
        console.log(`${right ? 'ĐÚNG' : 'SAI '} ${s.name}\n     đang chạy: [${names(old).join(', ')}] ${modes(old).join(', ')}; phải là [${s.want.join(', ')}]`)
        continue
      }
      await check(s.name, async () => {
        const now = await runLoop(browser, NOW_CODE, s.cfg, s.iters)
        console.log(`    V688 [${names(now).join(', ')}] ${modes(now).join(', ')}`)
        assert.deepEqual(names(now), s.want)
        if (s.modes) assert.deepEqual(modes(now), s.modes)
        const claimed = now.outs.filter(o => o.commented === true).map(o => o.commentPostId)
        assert.deepEqual(claimed, now.comments.map(c => c.postId), 'mã bài block ghi lại khác bài thật sự nhận comment')
        assert.equal(now.contents, s.contents ?? s.iters.length, 'mỗi lượt lấy nội dung đúng một lần như hôm nay')
        if (s.also) s.also(now)
        if (s.oldWrong) {
          const old = await runLoop(browser, V572.NEW_CODE, s.cfg, s.iters)
          assert.notDeepEqual(names(old), s.want, 'bản đang chạy phải sai ở ca này')
        }
      })
    }
    if (LIVE_ONLY) return
    await check('bài chọn không có link (tổ chức 328): bấm và comment y bản đang chạy', async () => {
      const cfg = { posts: feed(ALL), maxMounted: 99 }
      const iters = [iter(1, 'P1', null), iter(3, 'P3', null)]
      const old = await runLoop(browser, V572.NEW_CODE, cfg, iters)
      const now = await runLoop(browser, NOW_CODE, cfg, iters)
      assert.deepEqual(names(now), names(old))
      assert.deepEqual(now.ops, old.ops)
    })
    await check('link chờ duyệt / link ngoài Facebook: coi như không có link, y bản đang chạy', async () => {
      const cfg = { posts: feed(ALL), maxMounted: 99 }
      const iters = [iter(1, 'P1', `${BASE}/groups/${GROUP}/pending_posts/${P.P1.id}/`), iter(2, 'P2', `https://vidu.vn/posts/${P.P2.id}/`)]
      const old = await runLoop(browser, V572.NEW_CODE, cfg, iters)
      const now = await runLoop(browser, NOW_CODE, cfg, iters)
      assert.deepEqual(names(now), names(old))
      assert.deepEqual(now.ops, old.ops)
    })
    await check('vòng comment của đăng nhóm không vào nhánh mới kể cả khi lượt có link bài', async () => {
      const cfg = { posts: feed(ALL), maxMounted: 99 }
      const iters = [iter(1, 'P6'), iter(2, 'P6')]
      for (const vars of [{ groupPostSubmitted: true, groupPostIsPending: true, commentType: 'others', groupPostPostUrl: '' },
        { groupPostSubmitted: false, groupPostSkippedByKnownApproval: true, groupPostIsPending: true, commentType: 'others' }]) {
        const old = await runLoop(browser, V572.NEW_CODE, cfg, iters, vars)
        const now = await runLoop(browser, NOW_CODE, cfg, iters, vars)
        assert.deepEqual(names(now), names(old))
        assert.deepEqual(now.ops, old.ops)
      }
    })
  } finally {
    await browser.close()
  }
}

async function sqlChecks() {
  const { startCluster } = require('../fixtures/campaign-outcome-engine/pg-fixture.cjs')
  const { buildFacebookFixture, applyFacebookMigrations, FACEBOOK_POLICY_MIGRATIONS, applyV563, readMigration } = require('./fixture.cjs')
  const cluster = startCluster({ port: PORT, label: 'aka-fb-v688-', timeoutMs: 600_000 })
  const db = await cluster.connect()
  const q = async (sql, args = []) => (await db.query(sql, args)).rows
  const one = async (sql, args = []) => (await q(sql, args))[0]
  const migration = readMigration(`${V.NAME}.sql`)
  const rollback = readMigration(`${V.ROLLBACK_NAME}.sql`)
  const refused = async (sql, pattern) => {
    let error = null
    try { await db.query(sql) } catch (e) { error = e }
    await db.query('ROLLBACK').catch(() => {})
    assert.ok(error, 'phải bị từ chối')
    assert.match(error.message, pattern)
  }
  const ID = V.LIVE.block.id, SOURCE = V.LIVE.source.id
  const blockMd5 = async id => (await one('SELECT md5(code) AS m FROM public.auto_blocks WHERE id = $1', [id])).m
  const steps = () => q('SELECT id::int, commit_level, send_ops, reviewed_code_md5 FROM public.auto_engine_block_steps WHERE block_id = $1', [ID])
  const allOther = async () => (await one(`SELECT md5(string_agg(id || ':' || md5(code), ',' ORDER BY id)) AS m FROM public.auto_blocks WHERE id <> $1`, [ID])).m
  try {
    await buildFacebookFixture(db)
    await applyFacebookMigrations(db)
    await applyFacebookMigrations(db, FACEBOOK_POLICY_MIGRATIONS)
    await applyV563(db)
    await db.query(readMigration(`${V572.NAME}.sql`))
    const others = await allOther()
    await check('DB thử sau V572 có đúng block comment production (md5 đọc 30/11) và danh mục bước', async () => {
      assert.equal(await blockMd5(ID), V.LIVE.block.md5)
      assert.deepEqual(await steps(), [{ id: V.LIVE.steps[0].id, commit_level: 2, send_ops: ['press:Enter'], reviewed_code_md5: V.OLD_MD5 }])
    })
    await check('preflight: block / danh mục bước / block bộ cũ / block chọn bài lệch thì từ chối, không đổi gì', async () => {
      await db.query(`UPDATE public.auto_blocks SET code = code || ' ' WHERE id = $1`, [ID])
      await refused(migration, /không còn đúng bản đã đọc/)
      await db.query('UPDATE public.auto_blocks SET code = $1 WHERE id = $2', [V.OLD_CODE, ID])
      await db.query('UPDATE public.auto_engine_block_steps SET commit_level = 1 WHERE block_id = $1', [ID])
      await refused(migration, /danh mục bước .* khác bản đã đọc/)
      await db.query('UPDATE public.auto_engine_block_steps SET commit_level = 2 WHERE block_id = $1', [ID])
      const source = (await one('SELECT code FROM public.auto_blocks WHERE id = $1', [SOURCE])).code
      await db.query(`UPDATE public.auto_blocks SET code = code || ' ' WHERE id = $1`, [SOURCE])
      await refused(migration, /block bộ cũ 34 khác bản đã đọc/)
      await db.query('UPDATE public.auto_blocks SET code = $1 WHERE id = $2', [source, SOURCE])
      assert.equal(await blockMd5(ID), V.OLD_MD5)
      assert.equal(await allOther(), others)
    })
    await check('apply: block = đúng code bộ sinh, danh mục bước ghi md5 mới, block khác không đổi; apply lại bị từ chối', async () => {
      await db.query(migration)
      assert.equal((await one('SELECT code FROM public.auto_blocks WHERE id = $1', [ID])).code, V.NEW_CODE)
      assert.deepEqual(await steps(), [{ id: V.LIVE.steps[0].id, commit_level: 2, send_ops: ['press:Enter'], reviewed_code_md5: V.NEW_MD5 }])
      assert.equal(await allOther(), others)
      await refused(migration, /không còn đúng bản đã đọc/)
    })
    await check('gỡ: về đúng code + md5 đã duyệt trước V688; gỡ lại bị từ chối; apply lại được', async () => {
      await db.query(rollback)
      assert.equal((await one('SELECT code FROM public.auto_blocks WHERE id = $1', [ID])).code, V.OLD_CODE)
      assert.equal((await steps())[0].reviewed_code_md5, V.OLD_MD5)
      assert.equal(await allOther(), others)
      await refused(rollback, /không phải bản V688/)
      await db.query(migration)
      assert.equal(await blockMd5(ID), V.NEW_MD5)
    })
    await check('migration dán kiểu CRLF vẫn ra đúng code hoặc bị từ chối, không để lại code lệch', async () => {
      await db.query(rollback)
      await db.query(migration.replace(/\n/g, '\r\n')).catch(() => db.query('ROLLBACK').catch(() => {}))
      const got = await blockMd5(ID)
      assert.ok([V.OLD_MD5, V.NEW_MD5].includes(got), got)
      if (got === V.OLD_MD5) await db.query(migration)
      assert.equal(await blockMd5(ID), V.NEW_MD5)
    })
  } finally {
    await db.end().catch(() => {})
    cluster.stop()
  }
}

async function main() {
  if (LIVE_ONLY) { await chromiumChecks(); return }
  await check('code block V688 chạy được; gỡ các chỗ sửa ra đúng code V572 (md5 production 30/11); script trong trang không có ${', async () => {
    const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor
    new AsyncFunction('page', 'helpers', 'vars', 'input', 'signal', V.NEW_CODE)
    let back = V.NEW_CODE
    for (const edit of [...V.EDITS].reverse()) back = back.replace(edit.to, () => edit.from)
    assert.equal(md5(back), V.LIVE.block.md5)
    assert.equal(V.OLD_CODE, V572.NEW_CODE)
    for (const match of V.NEW_CODE.matchAll(/String\.raw`([\s\S]*?)`/g)) assert.ok(!match[1].includes('${'))
  })
  await chromiumChecks()
  if (!process.argv.includes('--no-sql')) await sqlChecks()
  console.log(`\n${checks} nhóm kiểm tra đạt${failed ? `, ${failed} lỗi` : ''}`)
  process.exit(failed ? 1 : 0)
}
main().catch(error => { console.error(error); process.exit(1) })
