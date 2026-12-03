// V710 (engine v2 Facebook, 03/12/2026; anh chốt "không xác định chính xác bài của mình thì không comment, vì khách rất sợ comment nhầm"):
// block 2851, nhánh comment "bài của mình" trong vòng comment của đăng nhóm chỉ gõ khi link trang là đúng mã bài vừa đăng.
//   1. Code block mới chạy được; gỡ đúng các chỗ sửa thì ra đúng code V688 (md5 production đọc 03/12); script trong trang không có ${.
//   2. Chạy đúng code block (bản đang chạy V688 và V710) trong Chromium trên trang nhóm giả (fb-group-fake.cjs, làm theo Facebook thật 18/11).
//      Trang giả ghi comment thật rơi vào bài nào. Mỗi đường hở của bản đang chạy có một ca: bản đang chạy comment nhầm bài, V710 không comment.
//      Ca bình thường (link đổi ngay): hai bản comment như nhau.
//   3. SQL trên PG17: preflight từ chối khi block / danh mục bước / block bộ cũ lệch; apply đổi đúng block engine + md5 đã duyệt; block khác không
//      đổi; apply lại bị từ chối; gỡ về đúng V688 rồi apply lại được; bản dán kiểu CRLF không để lại code lệch.
// Vòng comment của đăng nhóm (ca V572) trên code V710: V572_CODE=v710 node scripts/engine-v2-facebook/v572-smoke.cjs
// Comment seeding (ca V688) trên code V710: V688_CODE=v710 node scripts/engine-v2-facebook/v688-smoke.cjs --no-sql
// Chạy: CHROMIUM_PATH=<Chrome> LC_ALL=C node scripts/engine-v2-facebook/v710-smoke.cjs [--no-sql]
'use strict'
const assert = require('node:assert/strict')
const crypto = require('node:crypto')
const vm = require('node:vm')
const { openFakeGroup, createPageAdapter, BASE, GROUP } = require('./fb-group-fake.cjs')
const V = require('../build-v710-sql.cjs')
const V688 = require('../build-v688-sql.cjs')

const PORT = Number(process.env.FB_V710_TEST_PORT || 55710)
const md5 = text => crypto.createHash('md5').update(text, 'utf8').digest('hex')
let checks = 0, failed = 0
async function check(name, fn) {
  try { await fn(); checks++; console.log(`PASS ${name}`) } catch (error) { failed++; console.log(`FAIL ${name}: ${error.stack || error.message}`) }
}

// ------------------------------------------------------------------------------------------------ bài trên trang giả
const OWN = { id: '777000111', author: 'Tài khoản thử' }
const OWN_SAME = { id: '777000111', author: 'Lee Danh' } // bài vừa đăng cùng tên người đăng với P2 (ô nhập hộp thoại giữ nguyên khi đổi bài)
const P = {
  P1: { id: '111000444', author: 'Lee Danh', comments: 2 },
  P2: { id: '222000555', author: 'Lee Danh' },
  P3: { id: '333000666', author: 'Flyby', comments: 1 },
  P4: { id: '444000777', author: 'Lee Danh' }
}
const FEATURED = { id: '999000333', author: 'Quản trị viên' }
const NAME = Object.fromEntries([...Object.entries(P).map(([k, p]) => [p.id, k]), [OWN.id, 'own'], [FEATURED.id, 'F'], ['888000999', 'ngoài nhóm']])
const OWN_URL = `${BASE}/groups/${GROUP}/posts/${OWN.id}/`
const feed = keys => keys.map(k => P[k])

/**
 * Chạy code block lần lượt các vị trí trên cùng một trang nhóm giả (vars dùng chung như một lượt data).
 * hooks: preClick (bấm ô của bài này trước khi chạy block: có hộp thoại bài khác đang mở), clickFailOnce (cú bấm ô đã đánh dấu đầu tiên báo lỗi
 * nhưng không bấm), afterFill (bấm ô bình luận của bài này ngay sau khi block dán nội dung: hộp thoại đổi sang bài khác trước khi gửi).
 */
async function runLoop(browser, code, cfg, vars, positions, hooks = {}) {
  const { pw, comments, close } = await openFakeGroup(browser, cfg)
  const ops = []
  const base = createPageAdapter(pw, ops)
  const clickPost = id => pw.evaluate(postId => {
    const button = document.querySelector('[data-post="' + postId + '"] [aria-label^="Bình luận về bài viết của"]')
    if (!button) throw new Error('không thấy ô của bài ' + postId)
    button.click()
    return true
  }, id)
  let clickFailed = false
  const page = {
    ...base,
    async click(selector) {
      if (hooks.clickFailOnce && !clickFailed && selector.includes('data-aka-comment-target')) {
        clickFailed = true
        ops.push({ op: 'click-failed' })
        throw new Error('Element not clickable (giả lập)')
      }
      return base.click(selector)
    },
    async fill(selector, value) {
      await base.fill(selector, value)
      if (hooks.afterFill) {
        await clickPost(hooks.afterFill)
        // Facebook giữ con trỏ trong ô nhập khi hộp thoại đổi bài (trang giả gỡ rồi gắn lại ô nên phải đặt lại).
        await new Promise(r => setTimeout(r, 60))
        await pw.evaluate(() => { const input = document.querySelector('[role=dialog] [role=textbox]'); if (input) input.focus() })
      }
    }
  }
  if (hooks.preClick) {
    await clickPost(hooks.preClick)
    await new Promise(r => setTimeout(r, 300))
  }
  const logs = []
  let seq = 0
  const helpers = {
    async elementWith(name, values) { return V.ELEMENTS[name].replace(/\$\{(\w+)\}/g, (_, k) => String(values[k] ?? '')) },
    async element(name) { return V.ELEMENTS[name] },
    async prepareCampaignContent() { seq++; return { content: `Nội dung thử ${seq}`, media: [], variantIndex: 0 } },
    // Đồng hồ ảo: nghỉ của block cộng vào performance.now() của trang (trang tính "đã mở bao lâu" theo đồng hồ này).
    async sleep(ms) {
      try { await pw.evaluate(add => { window.__akaClock = (window.__akaClock || 0) + add }, ms) } catch {}
      await new Promise(r => setTimeout(r, Math.min(ms, 20)))
    },
    log(message) { logs.push(String(message)) }
  }
  const shared = { ...vars }
  const outs = []
  for (const position of positions) {
    shared.loopItem = { position }
    const sandbox = vm.createContext({ input: {}, page, vars: shared, helpers, signal: { aborted: false }, console, setTimeout, clearTimeout })
    try {
      outs.push(await vm.runInContext(`(async () => {\n${code}\n})()`, sandbox))
    } catch (error) {
      outs.push({ thrown: String(error && error.message || error) })
    }
  }
  await close()
  return { outs, comments: comments.map(c => ({ ...c, name: NAME[c.postId] || c.postId })), logs, ops, vars: shared }
}
const groupVars = (extra = {}) => ({ groupPostSubmitted: true, groupPostIsPending: false, commentType: 'own', groupPostPostUrl: OWN_URL, ...extra })
const names = r => r.comments.map(c => c.name)
const show = r => `V688 [${names(r.old).join(', ')}] / V710 [${names(r.now).join(', ')}]`
/** Mã bài block ghi trong kết quả bước = bài trang ghi nhận comment (theo thứ tự). */
function assertIdsMatch(r) {
  const claimed = r.outs.filter(o => o && o.commented === true).map(o => o.commentPostId)
  assert.deepEqual(claimed, r.comments.map(c => c.postId), 'mã bài block ghi lại khác bài thật sự nhận comment')
}

async function chromiumChecks() {
  const { chromium } = require('playwright')
  const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH, args: ['--no-sandbox'] } : {})
  const both = async (cfg, vars, positions, hooks) => ({
    old: await runLoop(browser, V.OLD_CODE, cfg, vars, positions, hooks),
    now: await runLoop(browser, V.NEW_CODE, cfg, vars, positions, hooks)
  })
  try {
    await check('bình thường (bấm ô thì link đổi ngay sang bài vừa đăng): hai bản comment đúng bài mình; V710 ghi đã xác nhận đúng bài', async () => {
      const r = await both({ own: OWN, posts: feed(['P1', 'P2', 'P3']) }, groupVars(), [1])
      console.log('   ', show(r))
      assert.deepEqual(names(r.old), ['own'])
      assert.deepEqual(names(r.now), ['own'])
      assert.equal(r.now.outs[0].ownPostVerified, true)
      assertIdsMatch(r.now)
    })
    await check('"Comment tất cả" 3 (bình thường): hai bản comment bài mình rồi P1, P2', async () => {
      const r = await both({ own: OWN, posts: feed(['P1', 'P2', 'P3']) }, groupVars({ commentType: 'all' }), [1, 2, 3])
      console.log('   ', show(r))
      assert.deepEqual(names(r.old), ['own', 'P1', 'P2'])
      assert.deepEqual(names(r.now), ['own', 'P1', 'P2'])
      assertIdsMatch(r.now)
    })
    await check('trang nhóm vừa tải (bấm sớm thì Facebook chuyển hẳn sang trang riêng của bài): V710 vẫn comment bài mình', async () => {
      const r = await both({ own: OWN, posts: feed(['P1', 'P2']), readyMs: 5000 }, groupVars(), [1])
      console.log('   ', show(r))
      assert.deepEqual(names(r.now), ['own'])
      assert.equal(r.now.outs[0].ownPostVerified, true)
      assertIdsMatch(r.now)
    })
    await check('đường hở 1: ô chọn nhầm sang bài nổi bật (mã bài trong khung gán nhầm) và link trang không đổi: V688 comment nhầm bài nổi bật, V710 bỏ qua', async () => {
      const r = await both({ own: OWN, featured: [FEATURED], posts: feed(['P2', 'P4']), urlStays: [FEATURED.id] }, groupVars(), [1])
      console.log('   ', show(r))
      assert.deepEqual(names(r.old), ['F'], 'V688 comment nhầm bài nổi bật')
      assert.deepEqual(names(r.now), [])
      assert.deepEqual([r.now.outs[0].ownPostSkipped, r.now.outs[0].ownCheck], [true, 'no_post_id'])
    })
    await check('đường hở 1, bài đúng nhưng link không đổi (giá phải trả): V688 comment bài mình, V710 bỏ qua vì không đọc được mã bài', async () => {
      const r = await both({ own: OWN, posts: feed(['P1', 'P2']), urlStays: [OWN.id] }, groupVars(), [1])
      console.log('   ', show(r))
      assert.deepEqual(names(r.old), ['own'])
      assert.deepEqual(names(r.now), [])
      assert.equal(r.now.outs[0].ownCheck, 'no_post_id')
    })
    await check('đường hở 2: cú bấm báo lỗi, ô đã chọn nhầm bài nổi bật: V688 bấm lại rồi comment nhầm, V710 bỏ qua không bấm lại', async () => {
      const r = await both({ own: OWN, featured: [FEATURED], posts: feed(['P2', 'P4']) }, groupVars(), [1], { clickFailOnce: true })
      console.log('   ', show(r))
      assert.deepEqual(names(r.old), ['F'], 'V688 comment nhầm bài nổi bật')
      assert.deepEqual(names(r.now), [])
      assert.equal(r.now.outs[0].ownCheck, 'click_failed')
      assert.equal(r.now.ops.filter(o => o.op === 'click').length, 0, 'V710 không bấm lại')
    })
    await check('đường hở 3: đang mở hộp thoại bài khác cùng người đăng, không có mã theo dõi, hộp thoại đổi chậm: V688 gõ vào bài cũ, V710 bỏ qua', async () => {
      const r = await both({ own: OWN_SAME, posts: feed(['P1', 'P2']), dialogNoToken: true, swapDelayMs: 3000 }, groupVars(), [1], { preClick: P.P2.id })
      console.log('   ', show(r))
      assert.deepEqual(names(r.old), ['P2'], 'V688 comment nhầm vào bài của hộp thoại cũ')
      assert.deepEqual(names(r.now), [])
      assert.equal(r.now.outs[0].ownCheck, 'dialog_not_switched')
    })
    await check('hộp thoại đổi sang bài khác sau khi đã dán nội dung: V688 gửi vào bài khác, V710 đọc lại mã bài trước khi gửi và bỏ qua', async () => {
      const r = await both({ own: OWN_SAME, posts: feed(['P1', 'P2']), swapDelayMs: 5 }, groupVars(), [1], { afterFill: P.P2.id })
      console.log('   ', show(r))
      assert.deepEqual(names(r.old), ['P2'], 'V688 gửi comment vào P2')
      assert.deepEqual(names(r.now), [])
      assert.equal(r.now.outs[0].ownCheck, 'changed_before_send')
      assert.ok(!r.now.ops.some(o => o.op === 'press' && o.label === 'Enter'), 'V710 không nhấn Enter')
    })
    await check('ô không thấy trên trang / link trang ra bài khác: hai bản bỏ qua; V710 ghi lý do', async () => {
      const gone = await both({ own: OWN, ownVisible: false, posts: feed(['P1', 'P2']) }, groupVars(), [1])
      assert.deepEqual(names(gone.old), [])
      assert.deepEqual([names(gone.now), gone.now.outs[0].ownCheck], [[], 'not_on_page'])
      const other = await both({ own: OWN, featured: [FEATURED], posts: feed(['P2', 'P4']) }, groupVars(), [1])
      assert.deepEqual(names(other.old), [])
      assert.deepEqual([names(other.now), other.now.outs[0].ownCheck], [[], 'other_post'])
    })
    await check('comment bài khác ("Không comment vào post của mình"): hai bản bấm và comment y nhau', async () => {
      const r = await both({ own: OWN, posts: feed(['P1', 'P2', 'P3', 'P4']) }, groupVars({ commentType: 'others' }), [2, 3, 4])
      console.log('   ', show(r))
      assert.deepEqual(names(r.now), names(r.old))
      assert.deepEqual(r.now.ops, r.old.ops)
    })
  } finally {
    await browser.close()
  }
}

async function sqlChecks() {
  const { startCluster } = require('../fixtures/campaign-outcome-engine/pg-fixture.cjs')
  const { buildFacebookFixture, applyFacebookMigrations, FACEBOOK_POLICY_MIGRATIONS, applyV563, readMigration } = require('./fixture.cjs')
  const V572 = require('../build-v572-sql.cjs')
  const cluster = startCluster({ port: PORT, label: 'aka-fb-v710-', timeoutMs: 600_000 })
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
  const stepRows = async id => q('SELECT id::int, commit_level, send_ops, reviewed_code_md5 FROM public.auto_engine_block_steps WHERE block_id = $1', [id])
  try {
    await buildFacebookFixture(db)
    await applyFacebookMigrations(db)
    await applyFacebookMigrations(db, FACEBOOK_POLICY_MIGRATIONS)
    await applyV563(db)
    await db.query(readMigration(`${V572.NAME}.sql`))
    await db.query(readMigration(`${V688.NAME}.sql`))
    const others = Object.fromEntries(await Promise.all((await q('SELECT id::int FROM public.auto_blocks WHERE id <> $1 ORDER BY id', [ID]))
      .map(async r => [r.id, await blockMd5(r.id)])))

    await check('DB thử sau V688 có đúng block comment production (md5 đọc 03/12) và danh mục bước', async () => {
      assert.equal(await blockMd5(ID), V.OLD_MD5)
      assert.equal(await blockMd5(SOURCE), V.LIVE.source.md5)
      assert.deepEqual(await stepRows(ID), [{ id: V.LIVE.steps[0].id, commit_level: 2, send_ops: ['press:Enter'], reviewed_code_md5: V.OLD_MD5 }])
    })
    await check('preflight: block / danh mục bước / block bộ cũ lệch thì từ chối, không đổi gì', async () => {
      await db.query('UPDATE public.auto_blocks SET code = code || $1 WHERE id = $2', [' ', ID])
      await refused(migration, /không còn đúng bản đã đọc/)
      await db.query('UPDATE public.auto_blocks SET code = $1 WHERE id = $2', [V.OLD_CODE, ID])
      await db.query('UPDATE public.auto_engine_block_steps SET commit_level = 1 WHERE block_id = $1', [ID])
      await refused(migration, /danh mục bước .* khác bản đã đọc/)
      await db.query('UPDATE public.auto_engine_block_steps SET commit_level = 2 WHERE block_id = $1', [ID])
      const source = (await one('SELECT code FROM public.auto_blocks WHERE id = $1', [SOURCE])).code
      await db.query('UPDATE public.auto_blocks SET code = code || $1 WHERE id = $2', [' ', SOURCE])
      await refused(migration, /block bộ cũ 34 khác bản đã đọc/)
      await db.query('UPDATE public.auto_blocks SET code = $1 WHERE id = $2', [source, SOURCE])
      assert.equal(await blockMd5(ID), V.OLD_MD5)
      assert.equal((await stepRows(ID))[0].reviewed_code_md5, V.OLD_MD5)
    })
    await check('apply: block = đúng code bộ sinh, danh mục bước ghi md5 mới, block khác không đổi; apply lại bị từ chối', async () => {
      await db.query(migration)
      assert.equal((await one('SELECT code FROM public.auto_blocks WHERE id = $1', [ID])).code, V.NEW_CODE)
      assert.deepEqual(await stepRows(ID), [{ id: V.LIVE.steps[0].id, commit_level: 2, send_ops: ['press:Enter'], reviewed_code_md5: V.NEW_MD5 }])
      for (const [id, m] of Object.entries(others)) assert.equal(await blockMd5(Number(id)), m, `block ${id} không đổi`)
      await refused(migration, /không còn đúng bản đã đọc/)
    })
    await check('gỡ: về đúng code + md5 đã duyệt của V688; gỡ lại bị từ chối; apply lại được', async () => {
      await db.query(rollback)
      assert.equal((await one('SELECT code FROM public.auto_blocks WHERE id = $1', [ID])).code, V.OLD_CODE)
      assert.equal((await stepRows(ID))[0].reviewed_code_md5, V.OLD_MD5)
      await refused(rollback, /không phải bản V710/)
      await db.query(migration)
      assert.equal(await blockMd5(ID), V.NEW_MD5)
    })
    await check('migration dán kiểu CRLF vẫn ra đúng code hoặc bị từ chối, không để lại code lệch', async () => {
      await db.query(rollback)
      await db.query(migration.replace(/\n/g, '\r\n')).catch(() => db.query('ROLLBACK').catch(() => {}))
      const got = await blockMd5(ID)
      assert.ok(got === V.NEW_MD5 || got === V.OLD_MD5, `code lệch sau khi dán CRLF (${got})`)
      if (got === V.OLD_MD5) await db.query(migration)
      assert.equal(await blockMd5(ID), V.NEW_MD5)
    })
  } finally {
    await db.end().catch(() => {})
    cluster.stop()
  }
}

async function main() {
  await check('code block V710 chạy được; gỡ các chỗ sửa ra đúng code V688 (md5 production 03/12); script trong trang không có ${', async () => {
    const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor
    new AsyncFunction('page', 'helpers', 'vars', 'input', 'signal', V.NEW_CODE)
    let back = V.NEW_CODE
    for (const edit of [...V.EDITS].reverse()) back = back.replace(edit.to, () => edit.from)
    assert.equal(back, V688.NEW_CODE)
    assert.equal(md5(back), V.LIVE.block.md5)
    assert.equal(md5(V.NEW_CODE), V.NEW_MD5)
    for (const match of V.NEW_CODE.matchAll(/String\.raw`([\s\S]*?)`/g)) assert.ok(!match[1].includes('${'))
  })
  await chromiumChecks()
  if (!process.argv.includes('--no-sql')) await sqlChecks()
  console.log(`\n${checks} nhóm kiểm tra đạt${failed ? `, ${failed} lỗi` : ''}`)
  process.exit(failed ? 1 : 0)
}

main().catch(error => { console.error(error); process.exit(1) })
