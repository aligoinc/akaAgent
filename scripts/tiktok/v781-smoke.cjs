// V781: khối [engine] tiktok_comment_type thật (bản V758 và bản V781) chạy trên trang TikTok giả trong Chromium.
// Trang giả làm theo DOM thật 14/12/2026: khung comment hiện "Đã xảy ra lỗi" trong khối DivErrorContainer thay cho ô nhập.
// Phần SQL: migration + bản gỡ trên PG17 cục bộ (bảng auto_blocks / auto_elements tối giản, có sổ migration).
//   CHROMIUM_PATH=<Chrome> LC_ALL=C node scripts/tiktok/v781-smoke.cjs [--no-sql]
'use strict'
const assert = require('node:assert/strict')
const { chromium } = require('playwright')
const v758 = require('../build-v758-sql.cjs')
const v781 = require('../build-v781-sql.cjs')

const ELEMENTS = Object.fromEntries([...v758.ELEMENTS, v781.ELEMENT].map(e => [e.name, e.xpath]))
const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor

function html(panel) {
  const scope = { __DEFAULT_SCOPE__: { 'webapp.app-context': { user: { uniqueId: 'tester' } } } }
  const panels = {
    ok: `<div data-e2e="comment-input"><div contenteditable="true" id="ed"></div></div><button data-e2e="comment-post" id="post" aria-disabled="true">Đăng</button>`,
    error: `<div class="css-1f0azt7-7937d88b--DivErrorContainer ewerbqq0"><svg></svg><p>Đã xảy ra lỗi</p><p>Chúng tôi rất xin lỗi về sự cố! Vui lòng thử lại sau.</p></div>`,
    emptyError: `<div class="css-1f0azt7-7937d88b--DivErrorContainer ewerbqq0"><p>Không có gì</p></div>`,
    disabled: `<div class="css-CommentList">Bình luận đã bị tắt</div>`
  }
  return `<!doctype html><html><head><meta charset="utf-8"><title>TikTok</title></head><body><main>
<script id="__UNIVERSAL_DATA_FOR_REHYDRATION__" type="application/json">${JSON.stringify(scope)}</script>
<video muted></video><button data-e2e="comment-icon" id="icon">💬</button><aside id="panel"></aside></main>
<script>
document.getElementById('icon').addEventListener('click', () => {
  document.getElementById('panel').innerHTML = ${JSON.stringify(panels[panel])};
  const ed = document.getElementById('ed');
  if (ed) ed.addEventListener('input', () => document.getElementById('post').setAttribute('aria-disabled', ed.innerText.trim() ? 'false' : 'true'));
});
</script></body></html>`
}

async function sqlChecks(ok) {
  const { startCluster } = require('../fixtures/campaign-outcome-engine/pg-fixture.cjs')
  const cluster = startCluster({ port: 55781, label: 'aka-tiktok-v781-' })
  const db = await cluster.connect()
  const one = async (sql, params = []) => (await db.query(sql, params)).rows[0]
  const rejects = async (sql, pattern) => {
    let error = null
    try { await db.query(sql) } catch (e) { error = e }
    await db.query('ROLLBACK').catch(() => undefined)
    assert.ok(error, 'phải bị từ chối'); assert.match(String(error.message), pattern)
  }
  try {
    await db.query(`CREATE SCHEMA supabase_migrations;
      CREATE TABLE supabase_migrations.schema_migrations (version text PRIMARY KEY, name text, statements text[]);
      CREATE TABLE public.auto_blocks (id bigint PRIMARY KEY, name text UNIQUE, code text, updated_at timestamptz);
      CREATE TABLE public.auto_elements (id bigserial PRIMARY KEY, name text UNIQUE, xpath text, description text, category text, is_builtin boolean);`)
    await db.query(`INSERT INTO public.auto_blocks VALUES (2974, '[engine] tiktok_comment_type', $1, now()), (2973, '[engine] tiktok_open_video', 'x', now())`, [v781.OLD_CODE])
    const state = async () => one(`SELECT (SELECT md5(code) FROM public.auto_blocks WHERE id=2974) AS m,
      (SELECT count(*)::int FROM public.auto_elements WHERE name='tiktok_comment_panel_error') AS e,
      (SELECT md5(code) FROM public.auto_blocks WHERE id=2973) AS other`)
    await db.query(v781.migration)
    let st = await state()
    assert.equal(st.m, v781.NEW_MD5); assert.equal(st.e, 1); assert.equal(st.other, require('node:crypto').createHash('md5').update('x').digest('hex'))
    const fromDb = await one(`SELECT code FROM public.auto_blocks WHERE id=2974`)
    assert.equal(fromDb.code, v781.NEW_CODE)
    ok('SQL: apply đổi đúng code block (trùng từng byte) và thêm element, không đụng block khác')
    await rejects(v781.migration, /V781: block|element đã có/)
    await db.query(`INSERT INTO supabase_migrations.schema_migrations VALUES ('1', '${v781.NAME}', ARRAY['x'])`)
    await rejects(v781.migration, /V781 đã có trong sổ/)
    ok('SQL: apply lại bị từ chối (block đã đổi, có trong sổ)')
    await db.query(v781.rollback)
    st = await state()
    assert.equal(st.m, v781.OLD_MD5); assert.equal(st.e, 0)
    assert.equal(Number((await one(`SELECT count(*) AS c FROM supabase_migrations.schema_migrations`)).c), 0)
    ok('SQL: bản gỡ trả code V758, xoá element và dòng sổ')
    await db.query(`UPDATE public.auto_blocks SET code = code || ' ' WHERE id=2974`)
    await rejects(v781.migration, /V781: block \[engine\] tiktok_comment_type đã thay đổi/)
    assert.equal((await state()).e, 0)
    ok('SQL: block trên DB khác bản V758 thì dừng, không thêm element')
  } finally {
    await db.end().catch(() => undefined)
    cluster.stop()
  }
}

async function main() {
  const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {})
  let pass = 0
  const ok = name => { pass++; console.log('PASS', name) }
  try {
    async function run(code, plan, startUrl) {
      const context = await browser.newContext()
      const pw = await context.newPage()
      const loads = []
      await context.route('https://www.tiktok.com/**', route => {
        const panel = plan[Math.min(loads.length, plan.length - 1)]
        loads.push(route.request().url())
        return route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: html(panel) })
      })
      await pw.goto(startUrl)
      const page = {
        evaluate: (script, ...args) => pw.evaluate(`(async function() { var __args = ${JSON.stringify(args)}; ${script} })()`),
        insertText: text => pw.keyboard.insertText(text),
        open: url => pw.goto(url).then(() => undefined),
        getURL: () => pw.url()
      }
      const helpers = {
        sleep: ms => new Promise(resolve => setTimeout(resolve, Math.min(ms, 400))),
        element: async name => { if (!ELEMENTS[name]) throw new Error('Không có element ' + name); return ELEMENTS[name] },
        log: () => {}
      }
      const started = Date.now()
      const out = await new AsyncFunction('page', 'helpers', 'vars', 'input', 'signal', code)(page, helpers, {}, { text: 'Nhìn ngon quá', waitMs: 2500 }, new AbortController().signal)
      const typed = await pw.evaluate(() => document.getElementById('ed')?.innerText || '')
      await context.close()
      return { out, loads, typed, ms: Date.now() - started }
    }
    const video = 'https://www.tiktok.com/@shop.abc/video/7718255333919001863'
    const photo = 'https://www.tiktok.com/@shop.abc/photo/7718255333919001863'

    // 1. Trang bình thường: hai bản như nhau, gõ được, không mở lại.
    for (const [label, code] of [['V758', v781.OLD_CODE], ['V781', v781.NEW_CODE]]) {
      const r = await run(code, ['ok'], video)
      assert.equal(r.out.ready, true, label + JSON.stringify(r.out))
      assert.equal(r.typed, 'Nhìn ngon quá')
      assert.equal(r.loads.length, 1)
      assert.equal(r.out.panelRetry, undefined)
    }
    ok('khung comment bình thường: gõ được, không mở lại trang (hai bản như nhau)')

    // 2. Khung báo lỗi lần đầu, mở lại thì được: V758 ra no_editor (TT07), V781 mở lại bằng /video/ rồi gõ được.
    const oldErr = await run(v781.OLD_CODE, ['error', 'ok'], video)
    assert.equal(oldErr.out.ready, false)
    assert.equal(oldErr.out.reason, 'no_editor')
    assert.equal(oldErr.loads.length, 1)
    const newErr = await run(v781.NEW_CODE, ['error', 'ok'], video)
    assert.equal(newErr.out.ready, true, JSON.stringify(newErr.out))
    assert.equal(newErr.out.panelRetry, 'recovered')
    assert.equal(newErr.typed, 'Nhìn ngon quá')
    assert.deepEqual(newErr.loads, [video, video])
    ok('khung báo lỗi rồi hết: V758 báo no_editor, V781 mở lại video và gõ được')

    // 3. Bài ảnh: mở lại bằng /video/<mã>, không mở /photo/ (trang ảnh không có dữ liệu nhúng).
    const photoErr = await run(v781.NEW_CODE, ['error', 'ok'], photo)
    assert.equal(photoErr.out.ready, true, JSON.stringify(photoErr.out))
    assert.deepEqual(photoErr.loads, [photo, video])
    ok('bài ảnh: mở lại bằng link /video/<mã>')

    // 4. Lỗi mãi: V781 chỉ mở lại một lần rồi báo như cũ (no_editor → TT07), không gõ gì.
    const always = await run(v781.NEW_CODE, ['error'], video)
    assert.equal(always.out.ready, false)
    assert.equal(always.out.reason, 'no_editor')
    assert.equal(always.out.panelRetry, 'failed')
    assert.equal(always.loads.length, 2)
    assert.equal(always.typed, '')
    ok('lỗi mãi: mở lại đúng một lần rồi báo no_editor, không gõ gì')

    // 5. Khối DivErrorContainer không có chữ lỗi: không coi là khung lỗi, giữ như cũ (không mở lại).
    const other = await run(v781.NEW_CODE, ['emptyError'], video)
    assert.equal(other.out.ready, false)
    assert.equal(other.out.reason, 'no_editor')
    assert.equal(other.out.panelRetry, undefined)
    assert.equal(other.loads.length, 1)
    ok('khối lỗi không có chữ "Đã xảy ra lỗi": giữ như cũ, không mở lại')

    // 6. Video tắt bình luận: vẫn trả disabled như cũ.
    const disabled = await run(v781.NEW_CODE, ['disabled'], video)
    assert.equal(disabled.out.state, 'disabled')
    assert.equal(disabled.loads.length, 1)
    ok('video tắt bình luận: vẫn báo disabled')
  } finally {
    await browser.close()
  }
  if (!process.argv.includes('--no-sql')) await sqlChecks(ok)
  console.log(`\n${pass} đạt`)
}
main().catch(error => { console.error(error); process.exit(1) })
