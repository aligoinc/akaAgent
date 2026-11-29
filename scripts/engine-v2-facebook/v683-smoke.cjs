#!/usr/bin/env node
// Kiểm V683 (đăng nhóm: Facebook từ chối bài bằng chữ đỏ FB48 mà trang nhóm có băng "Quản trị viên đã giới hạn để bạn…" → mã mới FB54; anh chốt
// 29/11/2026, câu 11742 của hộp thư lỗi), không chạm DB thật:
//   CHROMIUM_PATH="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" LC_ALL=C node scripts/engine-v2-facebook/v683-smoke.cjs
//   (V683_ONLY=sql|chromium chạy một phần; V683_DOM=<trang .html giải nén từ DOM lỗi thật> chạy thêm XPath + block trên DOM đó, không đưa vào repo)
// 1. PostgreSQL 17 cục bộ: DB engine như production (bootstrap + V556–V559, V563, V575, V591, V597, V673, dòng facebook.error_signs đọc 29/11) →
//    block 2871 đúng bản production; chạy nguyên văn migration: chỉ element mới / block 2871 / bước 4 / dấu hiệu / mã FB54 / một chính sách đổi,
//    FB54 ra đúng chính sách (như FB48, không tính lượt, không cộng chuỗi), FB48 giữ nguyên, không apply lại được, bản gỡ trả về như cũ.
// 2. Chromium: chạy nguyên code block 2871 (bản V673 đang chạy và bản V683) trên trang nhóm giả dựng theo ảnh + DOM yêu cầu 42 (26/11), đồng hồ ảo.
'use strict'
const assert = require('node:assert/strict')
const crypto = require('node:crypto')
const fs = require('node:fs')
const { startCluster } = require('../fixtures/campaign-outcome-engine/pg-fixture.cjs')
const { buildFacebookFixture, applyFacebookMigrations, FACEBOOK_POLICY_MIGRATIONS, applyV563, applyV575, applyV591, applyV597, readMigration } = require('./fixture.cjs')
const V = require('../build-v683-sql.cjs')

const PORT = Number(process.env.ENGINE_FB_V683_PORT || 55683)
const md5 = text => crypto.createHash('md5').update(text, 'utf8').digest('hex')
const MIGRATION = readMigration(`${V.NAME}.sql`)
const ROLLBACK = readMigration(`${V.ROLLBACK_NAME}.sql`)
const V673_MIGRATION = readMigration('migration_v673_engine_facebook_group_post_frequency_early.sql')
const LIVE = V.LIVE
let passed = 0
let failed = 0
async function check(name, fn) {
  try { await fn(); passed++; console.log(`PASS ${name}`) } catch (error) { failed++; console.log(`FAIL ${name}: ${error.stack || error.message}`) }
}
async function rejects(db, sql, pattern) {
  try { await db.query(sql) } catch (error) {
    await db.query('ROLLBACK').catch(() => undefined)
    assert.match(String(error.message), pattern)
    return
  }
  assert.fail('câu lệnh phải bị từ chối')
}

async function dump(db) {
  const q = async sql => (await db.query(sql)).rows.map(r => r.row)
  return {
    auto_elements: await q(`SELECT jsonb_build_object('name', name, 'xpath', xpath, 'description', description) AS row FROM public.auto_elements ORDER BY name`),
    blocks: await q(`SELECT jsonb_build_object('id', id, 'md5', md5(code)) AS row FROM public.auto_blocks ORDER BY id`),
    steps: await q(`SELECT to_jsonb(t) - 'updated_at' AS row FROM public.auto_engine_block_steps t ORDER BY id`),
    signs: await q(`SELECT jsonb_build_object('value', value) AS row FROM public.auto_system_settings WHERE key = 'facebook.error_signs'`),
    auto_error: await q(`SELECT to_jsonb(t) - 'updated_at' AS row FROM public.auto_error t ORDER BY id`),
    auto_outcome_policies: await q(`SELECT to_jsonb(t) - 'updated_at' - 'updated_by' - 'revision' AS row FROM public.auto_outcome_policies t ORDER BY id`)
  }
}

const resolve = async (db, code, phase) => (await db.query(`SELECT public.aka_agent_engine_resolve_policy($1, NULL, $2, $3, 'desktop', $4)
  - 'policy_ids' - 'revisions' AS p`, [code, V.ACTION, V.CAMPAIGN_ACTION, phase])).rows[0].p
// Tín hiệu Desktop gửi khi dấu hiệu "message" khớp (dòng "Đăng bài thất bại vào <nhóm>: <câu>", pha after_send, dấu hiệu đổi thành mã).
const signal = c => ({ kind: 'block', code: c.code, errorCode: c.code, message: V.rowMessage(c.title) })
async function classify(db, sig) {
  return (await db.query(`SELECT c.error_code FROM public.aka_agent_engine_classify_signal('facebook', 'fb_post_group', 'after_send', $1::jsonb) c`,
    [JSON.stringify(sig)])).rows[0]?.error_code ?? null
}

async function sqlChecks() {
  const cluster = startCluster({ port: PORT, label: 'aka-fb-v683-', timeoutMs: 600_000 })
  const db = await cluster.connect()
  try {
    await buildFacebookFixture(db)
    await applyFacebookMigrations(db)
    for (const name of FACEBOOK_POLICY_MIGRATIONS) await db.query(readMigration(name))
    await applyV563(db)
    await applyV575(db)
    await applyV591(db)
    await applyV597(db)
    await db.query(V673_MIGRATION)
    // Dòng dấu hiệu production 29/11 (sau V597 còn V598 / V603 / V658… thêm dấu hiệu; V683 chỉ thêm một dòng vào cuối).
    await db.query(`UPDATE public.auto_system_settings SET value = $1 WHERE key = 'facebook.error_signs'`, [LIVE.signs.value])

    await check('DB thử (sau V673) khớp production đọc 29/11: block 2871, bước 4, element GroupPost*, dấu hiệu, chính sách gộp FB48', async () => {
      assert.equal((await db.query(`SELECT code FROM public.auto_blocks WHERE id = $1`, [V.BLOCK.id])).rows[0].code, LIVE.block.code)
      assert.equal((await db.query(`SELECT md5(code) AS m FROM public.auto_blocks WHERE id = $1`, [V.BLOCK.sourceId])).rows[0].m, V.BLOCK.sourceMd5)
      const step = (await db.query(`SELECT reviewed_code_md5, commit_level FROM public.auto_engine_block_steps WHERE id = $1`, [V.STEP.id])).rows[0]
      assert.deepEqual(step, { reviewed_code_md5: V.BLOCK.oldMd5, commit_level: V.STEP.commitLevel })
      const names = LIVE.elements.map(e => e.name)
      const { rows } = await db.query(`SELECT name, xpath FROM public.auto_elements WHERE name = ANY($1::text[]) ORDER BY name`, [names])
      assert.deepEqual(rows, LIVE.elements.map(e => ({ name: e.name, xpath: e.xpath })).sort((a, b) => a.name.localeCompare(b.name)))
      assert.equal((await db.query(`SELECT md5(value) AS m FROM public.auto_system_settings WHERE key = 'facebook.error_signs'`)).rows[0].m, V.SIGNS_BEFORE_MD5)
      for (const phase of V.PHASES) assert.deepEqual(await resolve(db, V.FB48.code, phase), LIVE.resolved.FB48[phase], phase)
    })

    const before = await dump(db)
    const fb48Before = await classify(db, signal(V.FB48))
    const fb54Before = await classify(db, signal(V.FB54))
    const resolved48Before = {}
    for (const phase of V.PHASES) resolved48Before[phase] = await resolve(db, V.FB48.code, phase)
    await check('bản gỡ từ chối khi V683 chưa apply', async () => { await rejects(db, ROLLBACK, /Gỡ V683: block 2871 khác bản V683/) })

    await db.query(MIGRATION)
    const after = await dump(db)

    await check('apply: chỉ thêm element / mã FB54 / một chính sách, đổi block 2871, bước 4, dòng dấu hiệu; bộ cũ 2624 và mọi dòng khác giữ nguyên', async () => {
      assert.deepEqual(after.auto_elements.filter(e => !before.auto_elements.some(b => b.name === e.name)),
        [{ name: V.ELEMENT.name, xpath: V.ELEMENT.xpath, description: V.ELEMENT.description }])
      assert.equal(after.auto_elements.length, before.auto_elements.length + 1)
      assert.deepEqual(after.blocks.filter(b => b.id !== V.BLOCK.id), before.blocks.filter(b => b.id !== V.BLOCK.id))
      assert.equal(after.blocks.find(b => b.id === V.BLOCK.id).md5, V.NEW_MD5)
      assert.equal((await db.query(`SELECT code FROM public.auto_blocks WHERE id = $1`, [V.BLOCK.id])).rows[0].code, V.NEW_CODE)
      assert.equal(after.steps.find(s => s.id === V.STEP.id).reviewed_code_md5, V.NEW_MD5)
      assert.deepEqual(after.steps.filter(s => s.id !== V.STEP.id), before.steps.filter(s => s.id !== V.STEP.id))
      assert.deepEqual(after.signs, [{ value: V.SIGNS_AFTER_JSON }])
      assert.deepEqual(JSON.parse(V.SIGNS_AFTER_JSON).slice(0, -1), JSON.parse(LIVE.signs.value), 'dấu hiệu cũ giữ nguyên thứ tự')
      assert.deepEqual(after.auto_error.slice(0, before.auto_error.length), before.auto_error)
      assert.deepEqual(after.auto_error.slice(before.auto_error.length).map(e => [e.error_code, e.public_code, e.error_class, e.customer_title,
        e.customer_help, e.counts_toward_limit, e.counts_toward_bad_target, e.is_active]),
      [[V.FB54.code, 'FB54', 'target_permanent', V.FB54.title, null, false, false, true]])
      assert.deepEqual(after.auto_outcome_policies.slice(0, before.auto_outcome_policies.length), before.auto_outcome_policies)
      assert.deepEqual(after.auto_outcome_policies.slice(before.auto_outcome_policies.length).map(p => [p.error_code, p.action_code, p.source, p.is_active]),
        [[V.FB54.code, V.ACTION, V.SOURCE, true]])
    })

    await check('chính sách FB54 (mọi pha): thất bại, data đóng, không tính lượt, không cộng chuỗi, chiến dịch chạy tiếp, tài khoản không khoá', async () => {
      for (const phase of V.PHASES) {
        const p = await resolve(db, V.FB54.code, phase)
        assert.deepEqual({ target_effect: p.target_effect, detail_status_id: p.detail_status_id, quota_effect: p.quota_effect,
          target_streak_effect: p.target_streak_effect, campaign_effect: p.campaign_effect, account_effect: p.account_effect,
          login_effect: p.login_effect, run_effect: p.run_effect, lock_action_codes: p.lock_action_codes, log_template: p.log_template },
        { target_effect: 'complete', detail_status_id: 21, quota_effect: 'no_count', target_streak_effect: 'ignore', campaign_effect: 'none',
          account_effect: 'none', login_effect: 'none', run_effect: 'continue', lock_action_codes: [], log_template: '{message}' }, phase)
        const same = { ...p }; const base = { ...resolved48Before[phase] }
        for (const k of Object.keys(V.CHANGED)) { delete same[k]; delete base[k] }
        assert.deepEqual(same, base, `FB54 = FB48 trừ hai trường đổi (${phase})`)
        assert.deepEqual(await resolve(db, V.FB48.code, phase), resolved48Before[phase], `FB48 giữ nguyên (${phase})`)
      }
    })

    await check('tín hiệu: câu FB54 ra FB54 (trước V683 mã chưa có), câu FB48 vẫn FB48', async () => {
      assert.equal(fb48Before, V.FB48.code)
      assert.notEqual(fb54Before, V.FB54.code)
      assert.equal(await classify(db, signal(V.FB54)), V.FB54.code)
      assert.equal(await classify(db, signal(V.FB48)), V.FB48.code)
    })

    await check('apply lần hai bị từ chối (block đã khác bản đã đọc), sổ migration có V683 cũng bị từ chối', async () => {
      await rejects(db, MIGRATION, /V683: block 2871 khác bản đã đọc/)
      await db.query(`INSERT INTO supabase_migrations.schema_migrations (version, name) VALUES ('20261129999997', '${V.NAME}')`)
      await rejects(db, MIGRATION, /V683: sổ migration đã có/)
      await db.query(`DELETE FROM supabase_migrations.schema_migrations WHERE version = '20261129999997'`)
    })

    await db.query(ROLLBACK)
    const restored = await dump(db)
    await check('bản gỡ: block, bước, dấu hiệu, element về bản trước (V673); mã FB54 và chính sách nguồn v683 tắt, không xoá', async () => {
      for (const key of ['blocks', 'steps', 'signs', 'auto_elements']) assert.deepEqual(restored[key], before[key], key)
      assert.equal((await db.query(`SELECT code FROM public.auto_blocks WHERE id = $1`, [V.BLOCK.id])).rows[0].code, LIVE.block.code)
      assert.deepEqual(restored.auto_error.slice(0, before.auto_error.length), before.auto_error)
      assert.deepEqual(restored.auto_error.slice(before.auto_error.length).map(e => [e.error_code, e.is_active]), [[V.FB54.code, false]])
      assert.deepEqual(restored.auto_outcome_policies.slice(0, before.auto_outcome_policies.length), before.auto_outcome_policies)
      assert.deepEqual(restored.auto_outcome_policies.slice(before.auto_outcome_policies.length).map(p => [p.error_code, p.is_active]), [[V.FB54.code, false]])
      assert.equal(await classify(db, signal(V.FB48)), V.FB48.code)
    })
  } finally {
    await db.end().catch(() => undefined)
    cluster.stop()
  }
}

// ---------------------------------------------------------------- Chromium: chạy code block 2871 thật trên trang nhóm giả
// Dựng theo ảnh + DOM yêu cầu 42 (26/11): hộp "Tạo bài viết" (role=dialog + form) còn mở, chữ đỏ "Chúng tôi gặp sự cố…" dưới nút Đăng (nút không
// aria-disabled, không có lớp "Đang đăng"); trang nhóm phía sau nằm trong <div aria-hidden="true"> (Facebook ẩn nền khi hộp mở) → role=main, băng
// "Hoạt động của bạn bị giới hạn" + câu quản trị viên giới hạn trong một <span> kèm link "Tìm hiểu thêm".
const RED = 'style="color:#e41e3f"'
const LIMIT_TEXT = 'Quản trị viên đã giới hạn để bạn chỉ được đăng 2 bài viết mỗi ngày cho đến Tháng 12 19, 2026, 9:17 SA. '
const BANNER = `<div><span dir="auto">Hoạt động của bạn bị giới hạn</span><div><span dir="auto">${LIMIT_TEXT} <a aria-label="Tìm hiểu thêm về các hạn chế đối với việc đăng bài trong nhóm" href="/help/www/158630788063039" role="link">Tìm hiểu thêm</a></span></div></div>`
const RATE_TEXT = 'Để bảo vệ cộng đồng khỏi spam, chúng tôi giới hạn tần suất bạn đăng bài, bình luận hoặc làm các việc khác trong khoảng thời gian nhất định. Bạn có thể thử lại sau.'
const NOTICES = {
  request: `<div><span ${RED}>Chúng tôi gặp sự cố khi hoàn tất yêu cầu của bạn. Vui lòng thử lại.</span></div>`,
  upload: `<div ${RED}><span>Không thể tải file của bạn lên:</span><div>anh-1.jpg</div></div>`,
  rate: `<div ${RED}><div><span><div style="display: inline;">${RATE_TEXT}</div> <a href="#">Tìm hiểu thêm</a></span></div></div>`
}
const POSTING = `<div role="alert" style="position:absolute;inset:0;background:rgba(0,0,0,.5)"><span>Đang đăng</span></div>`
function pageHtml({ closed = false, notice = '', body = 'Nội dung bài', overlay = '', banner = '', feed = '', disabled = false }) {
  const bannerHtml = banner === 'shown' ? BANNER : banner === 'hidden' ? `<div style="display:none">${BANNER}</div>` : ''
  const main = `<div role="main">${bannerHtml}<div role="feed">${feed}</div></div>`
  const dialog = closed ? '' : `<div role="dialog"><form>
  <h2>Tạo bài viết</h2><div role="button" aria-label="Đóng">x</div>
  <div contenteditable="true" role="textbox">${body}</div>
  <div role="button" aria-label="Đăng"${disabled ? ' aria-disabled="true"' : ''} tabindex="0"><span>Đăng</span></div>
  ${notice}
</form>${overlay}</div>`
  return `<!doctype html><html><head><meta charset="utf-8"></head><body>${closed ? main : `<div aria-hidden="true">${main}</div>`}${dialog}</body></html>`
}

const FB48_MSG = V.FB48.title
const FB54_MSG = V.FB54.title
const STUCK = 'Form đăng bài chưa đóng sau 60 giây'
const CLICK_MS = 3_000
const CASES = [
  { id: 'lượt 802185 (ảnh + DOM yêu cầu 42): chữ đỏ "gặp sự cố" + băng quản trị viên giới hạn → bản cũ FB48, bản mới FB54',
    timeline: [[0, { notice: NOTICES.request, banner: 'shown' }]], expectOld: [FB48_MSG, 60_000], expectNew: [FB54_MSG, 60_000] },
  { id: 'chữ đỏ "gặp sự cố", không có băng: vẫn FB48 như V597',
    timeline: [[0, { notice: NOTICES.request }]], expectOld: [FB48_MSG, 60_000], expectNew: [FB48_MSG, 60_000] },
  { id: 'bài có video (hạn 180 giây) + chữ đỏ + băng: FB54 khi hết 180 giây',
    timeline: [[0, { notice: NOTICES.request, banner: 'shown' }]], video: true, expectOld: [FB48_MSG, 180_000], expectNew: [FB54_MSG, 180_000] },
  { id: 'chữ đỏ hiện ở giây 8, băng có từ đầu: FB54',
    timeline: [[0, { banner: 'shown' }], [8_000, { notice: NOTICES.request, banner: 'shown' }]], expectOld: [FB48_MSG, 60_000], expectNew: [FB54_MSG, 60_000] },
  { id: 'có băng nhưng bài đăng được (form đóng ở giây 5): thành công như cũ, không báo gì',
    timeline: [[0, { banner: 'shown' }], [5_000, { closed: true, banner: 'shown' }]], expectOld: ['ok', 5_000], expectNew: ['ok', 5_000] },
  { id: 'có băng + vòng quay "Đang đăng", không chữ đỏ: vẫn FB42 (chỉ báo FB54 khi Facebook đã từ chối bài)',
    timeline: [[0, { overlay: POSTING, banner: 'shown' }]], expectOld: [STUCK, 60_000], expectNew: [STUCK, 60_000] },
  { id: 'có băng + "Không thể tải file" + "Đang đăng": vẫn FB49',
    timeline: [[0, { notice: NOTICES.upload, overlay: POSTING, disabled: true, banner: 'shown' }]],
    expectOld: ['Facebook không tải được ảnh hoặc video lên', 60_000], expectNew: ['Facebook không tải được ảnh hoặc video lên', 60_000] },
  { id: 'có băng + chữ giới hạn tần suất: vẫn FB02 sớm như V673',
    timeline: [[0, { notice: NOTICES.rate, banner: 'shown' }]],
    expectOld: ['throw:Facebook báo giới hạn tần suất bạn đăng bài', 3_500], expectNew: ['throw:Facebook báo giới hạn tần suất bạn đăng bài', 3_500] },
  { id: 'câu "Quản trị viên đã giới hạn để bạn…" nằm trong một bài trên trang nhóm (role=article) + chữ đỏ: vẫn FB48',
    timeline: [[0, { notice: NOTICES.request, feed: `<div role="article"><div>${LIMIT_TEXT}</div></div>` }]],
    expectOld: [FB48_MSG, 60_000], expectNew: [FB48_MSG, 60_000] },
  { id: 'câu đó trong nội dung bài khách gõ (ô soạn, trong hộp) + chữ đỏ: vẫn FB48',
    timeline: [[0, { notice: NOTICES.request, body: `Lưu ý: ${LIMIT_TEXT}` }]], expectOld: [FB48_MSG, 60_000], expectNew: [FB48_MSG, 60_000] },
  { id: 'băng bị ẩn (display:none) + chữ đỏ: vẫn FB48',
    timeline: [[0, { notice: NOTICES.request, banner: 'hidden' }]], expectOld: [FB48_MSG, 60_000], expectNew: [FB48_MSG, 60_000] }
]

function blockRunner(pw, elements) {
  return async (code, kase, html = pageHtml) => {
    const t0 = 1_800_000_000_000
    const clock = { now: t0 + CLICK_MS }
    const timeline = kase.timeline.map(([at, page]) => [t0 + at, page])
    let shown = null
    const render = async () => {
      let next = null
      for (const [at, page] of timeline) if (at <= clock.now) next = page
      if (next && next !== shown) { await pw.setContent(html(next)); shown = next }
    }
    await render()
    const signal = { aborted: false }
    const page = { evaluate: (body, ...args) => pw.evaluate(`(async function() { var __args = ${JSON.stringify(args)}; ${body} })()`) }
    const helpers = {
      element: async n => { if (!elements.has(n)) throw new Error(`Element không tìm thấy: ${n}`); return elements.get(n) },
      sleep: async (ms, sig) => {
        if (sig?.aborted) throw new Error('Block bị huỷ trước khi sleep')
        clock.now += Number(ms)
        await render()
      },
      log: () => undefined
    }
    const FakeDate = { now: () => clock.now }
    const vars = { images: kase.video ? ['C:/video/clip.mp4'] : [], facebookPostPublishStartedAt: t0 }
    const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor
    const at = () => clock.now - t0
    try {
      const out = await new AsyncFunction('page', 'helpers', 'vars', 'input', 'signal', 'Date', code)(page, helpers, vars, {}, signal, FakeDate)
      return { result: out.ok === true ? 'ok' : out.message, at: at(), out, vars }
    } catch (error) {
      return { result: `throw:${error.message}`, at: at(), vars }
    }
  }
}

async function chromiumChecks() {
  const { chromium } = require('playwright')
  const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH, args: ['--no-sandbox'] } : {})
  const pw = await browser.newPage()
  const elements = new Map([...LIVE.elements.map(e => [e.name, e.xpath]), [V.ELEMENT.name, V.ELEMENT.xpath]])
  const runBlock = blockRunner(pw, elements)
  const count = async (html, xpath) => {
    await pw.setContent(html)
    return pw.evaluate(x => document.evaluate(x, document, null, XPathResult.ORDERED_NODE_SNAPSHOT_TYPE, null).snapshotLength, xpath)
  }
  try {
    await check('XPath mới khớp băng trên trang nhóm (dựng theo DOM 42), không khớp bài trên trang / ô soạn / hộp thoại', async () => {
      assert.equal(await count(pageHtml({ banner: 'shown', notice: NOTICES.request }), V.ELEMENT.xpath), 1)
      assert.equal(await count(pageHtml({ notice: NOTICES.request }), V.ELEMENT.xpath), 0)
      assert.equal(await count(pageHtml({ feed: `<div role="article"><div>${LIMIT_TEXT}</div></div>` }), V.ELEMENT.xpath), 0)
      assert.equal(await count(pageHtml({ body: LIMIT_TEXT }), V.ELEMENT.xpath), 0)
      assert.equal(await count(pageHtml({ notice: `<div>${LIMIT_TEXT}</div>` }), V.ELEMENT.xpath), 0)
    })
    for (const kase of CASES) {
      await check(`block 2871: ${kase.id}`, async () => {
        const oldRun = await runBlock(LIVE.block.code, kase)
        const newRun = await runBlock(V.NEW_CODE, kase)
        assert.deepEqual([oldRun.result, oldRun.at], kase.expectOld, 'bản V673 (đang chạy)')
        assert.deepEqual([newRun.result, newRun.at], kase.expectNew, 'bản V683')
        if (newRun.result === 'ok') assert.equal(newRun.vars.groupPostSubmitted, true)
        if (newRun.result === FB54_MSG) {
          assert.equal(newRun.out.ok, false, 'trả ok:false (không ném) như FB48 để có dòng "thất bại" + ảnh lỗi')
          assert.equal(newRun.vars.groupPostSubmitted, false)
        }
      })
    }
    const domFile = process.env.V683_DOM
    if (domFile) {
      // DOM thật của lượt lỗi (giải nén ở scratchpad, có dữ liệu khách nên không đưa vào repo). Không có CSS của Facebook nên mọi phần tử đều hiện.
      const real = fs.readFileSync(domFile, 'utf8')
      await check(`DOM thật (${domFile.split('/').pop()}): XPath mới khớp đúng 1 băng, chữ đỏ FB48 khớp 1; block bản cũ FB48, bản mới FB54`, async () => {
        assert.equal(await count(real, V.ELEMENT.xpath), 1)
        assert.equal(await count(real, elements.get('GroupPostRequestFailedNotice')), 1)
        const kase = { timeline: [[0, {}]] }
        const oldRun = await runBlock(LIVE.block.code, kase, () => real)
        const newRun = await runBlock(V.NEW_CODE, kase, () => real)
        assert.deepEqual([oldRun.result, oldRun.at], [FB48_MSG, 60_000])
        assert.deepEqual([newRun.result, newRun.at], [FB54_MSG, 60_000])
      })
    }
  } finally {
    await browser.close()
  }
}

async function main() {
  const only = process.env.V683_ONLY
  if (only !== 'chromium') await sqlChecks()
  if (only !== 'sql') await chromiumChecks()
  console.log(`\n${passed} đạt, ${failed} lỗi (md5 migration ${md5(MIGRATION)})`)
  if (failed) process.exit(1)
}

main().catch(error => { console.error(error); process.exit(1) })
