// Kiểm V709 (câu 26488, 03/12/2026): block 2885 nhánh không tìm thấy khách trong hộp thư Page ghi số kết quả tìm kiếm, lấy mẫu 1/10 lượt cho ảnh + DOM.
// Không chạm DB thật, không vào Facebook.
// A. PostgreSQL 17 cục bộ: chạy nguyên văn migration / bản gỡ trên bảng block, bản sao chép block, danh mục bước như production 03/12/2026.
// B. Chromium: nguyên code block 2885 trước (bản V690 = production) / sau V709 trên hộp thư Page giả (tìm kiếm không phân biệt dấu như Facebook):
//    gửi được thì y hệt; không tìm thấy thì cùng câu, cùng reason, chỉ thêm searchCheck (chỉ số đếm); lượt lấy mẫu thêm ok:false và để nguyên ô tìm kiếm.
//   CHROMIUM_PATH=<Chrome> CHAT_REPO=<akaAgentChatApi> LC_ALL=C node scripts/engine-v2-facebook/v709-smoke.cjs
// Đường Desktop (ok:false vẫn ra FB23, có mã ảnh lỗi): desktop-fb-smoke.cjs với FB_DESKTOP_ONLY=V709.
'use strict'
const assert = require('node:assert/strict')
const crypto = require('node:crypto')
const fs = require('node:fs')
const path = require('node:path')
const { ROOT, startCluster } = require('../fixtures/campaign-outcome-engine/pg-fixture.cjs')
const V591 = require('../build-v591-sql.cjs')
const V709 = require('../build-v709-sql.cjs')

const PORT = Number(process.env.V709_TEST_PORT || 55709)
const md5 = text => crypto.createHash('md5').update(text, 'utf8').digest('hex')
const read = file => fs.readFileSync(path.join(ROOT, file), 'utf8')
let checks = 0
const pass = label => { checks++; console.log('PASS', label) }

// ---------------------------------------------------------------- A. PostgreSQL
async function sqlPart() {
  assert.equal(read(`migrations/${V709.NAME}.sql`), V709.migration, 'file migration = bản sinh')
  assert.equal(read(`migrations/${V709.ROLLBACK_NAME}.sql`), V709.rollback, 'file gỡ = bản sinh')
  const { connect, stop } = startCluster({ port: PORT, label: 'aka-v709-', timeoutMs: 300_000 })
  const db = await connect()
  try {
    await db.query(`CREATE SCHEMA supabase_migrations;
      CREATE TABLE supabase_migrations.schema_migrations (version text PRIMARY KEY, name text, statements text[]);
      CREATE TABLE public.auto_blocks (id bigint PRIMARY KEY, name text NOT NULL UNIQUE, code text, updated_at timestamptz);
      CREATE TABLE public.auto_engine_block_copies (engine_block_id bigint PRIMARY KEY, source_block_id bigint, source_md5_at_copy text, engine_md5_at_copy text);
      CREATE TABLE public.auto_engine_block_steps (id bigint PRIMARY KEY, block_id bigint, commit_level int, reviewed_code_md5 text, updated_at timestamptz)`)
    const B = V709.BLOCK
    await db.query(`INSERT INTO public.auto_blocks (id, name, code) VALUES ($1, 'fb_send_page_inbox_message', $2), ($3, $4, $5), (1, 'khac', 'return 1')`,
      [B.sourceId, V591.LIVE.block.code, B.id, B.name, V709.OLD_CODE])
    assert.equal(md5(V591.LIVE.block.code), B.sourceMd5, 'block bộ cũ trong bài kiểm = production')
    await db.query(`INSERT INTO public.auto_engine_block_copies VALUES ($1, $2, $3, $3)`, [B.id, B.sourceId, B.sourceMd5])
    await db.query(`INSERT INTO public.auto_engine_block_steps VALUES ($1, $2, $3, $4), (21, 1, 3, 'x')`, [V709.STEP.id, B.id, V709.STEP.commitLevel, B.oldMd5])
    const state = async () => (await db.query(`SELECT b.id::int, md5(b.code) m, (SELECT json_agg(s.reviewed_code_md5 ORDER BY s.id) FROM public.auto_engine_block_steps s
      WHERE s.block_id = b.id) r FROM public.auto_blocks b ORDER BY b.id`)).rows
    const before = await state()

    const refused = async (sql, undo, script, pattern) => {
      if (sql) await db.query(sql)
      await assert.rejects(db.query(script), pattern)
      await db.query('ROLLBACK')
      if (undo) await db.query(undo)
    }
    await refused(`INSERT INTO supabase_migrations.schema_migrations (version, name) VALUES ('1', '${V709.NAME}')`,
      `DELETE FROM supabase_migrations.schema_migrations WHERE version = '1'`, V709.migration, /V709 đã có trong sổ migration/)
    await refused(`UPDATE public.auto_blocks SET code = code || ' ' WHERE id = ${B.id}`,
      `UPDATE public.auto_blocks SET code = left(code, length(code) - 1) WHERE id = ${B.id}`, V709.migration, /block 2885 không đúng bản cần/)
    await refused(`UPDATE public.auto_engine_block_steps SET commit_level = 2 WHERE id = ${V709.STEP.id}`,
      `UPDATE public.auto_engine_block_steps SET commit_level = ${V709.STEP.commitLevel} WHERE id = ${V709.STEP.id}`, V709.migration, /dòng danh mục bước của block 2885/)
    await refused(`UPDATE public.auto_blocks SET code = code || ' ' WHERE id = ${B.sourceId}`,
      `UPDATE public.auto_blocks SET code = left(code, length(code) - 1) WHERE id = ${B.sourceId}`, V709.migration, /block bộ cũ 2679 khác bản đã đọc/)
    await refused(null, null, V709.rollback, /Gỡ V709: block 2885 không đúng bản cần/)
    await db.query(V709.migration.replace(/COMMIT;\s*$/, 'ROLLBACK;'))
    assert.deepEqual(await state(), before, 'chạy thử rồi huỷ không đổi gì')
    pass('kiểm trước khi chạy: đã có trong sổ / block, danh mục bước, block bộ cũ khác bản đã đọc thì từ chối; chạy thử rồi huỷ không đổi gì; chưa apply thì không gỡ được')

    await db.query(V709.migration)
    assert.equal((await db.query('SELECT code FROM public.auto_blocks WHERE id = $1', [B.id])).rows[0].code, V709.NEW_CODE)
    assert.deepEqual(await state(), before.map(b => b.id === B.id ? { ...b, m: V709.NEW_MD5, r: [V709.NEW_MD5] } : b))
    await refused(null, null, V709.migration, /block 2885 không đúng bản cần/)
    pass('sau V709: code block 2885 = bản mới, md5 đã duyệt của bước 20 theo bản mới; block / bước khác không đổi; apply lần hai bị từ chối')

    await db.query(`INSERT INTO supabase_migrations.schema_migrations (version, name) VALUES ('2', '${V709.NAME}')`)
    await db.query(V709.rollback)
    assert.deepEqual(await state(), before)
    assert.equal((await db.query('SELECT code FROM public.auto_blocks WHERE id = $1', [B.id])).rows[0].code, V709.OLD_CODE)
    assert.equal((await db.query(`SELECT count(*)::int n FROM supabase_migrations.schema_migrations WHERE name = '${V709.NAME}'`)).rows[0].n, 0)
    await refused(null, null, V709.rollback, /Gỡ V709: block 2885 không đúng bản cần/)
    await db.query(V709.migration)
    assert.equal((await state()).find(b => b.id === B.id).m, V709.NEW_MD5)
    pass('bản gỡ trả code block và md5 bước về bản V690, xoá dòng sổ; gỡ lần hai bị từ chối; apply lại được')
  } finally { await db.end().catch(() => {}); stop() }
}

// ---------------------------------------------------------------- B. Chromium
// Hộp thư Page giả theo các element production (V591): ô tìm kiếm, nút xoá, kết quả trong ._7znk là span không class; tìm không phân biệt hoa / dấu như
// Facebook. scenario.inbox: tên khách có trong hộp thư; hold: kết quả chỉ hiện khi bài kiểm gọi __late (giả kết quả hiện chậm); progress: vòng tải đang hiện.
function pageHtml(scenario) {
  return `<!doctype html><html><head><meta charset="utf-8"></head><body>
<i class="img sp_eC3AlU9C1ar_1_5x sx_122ae6" id="searchBtn"></i><input placeholder="Tìm kiếm" id="search"><div aria-label="Xóa" id="clear" style="display:none">x</div>
<div class="_7znk" id="results"></div><div class="uiScrollableAreaContent"><div role="presentation">Hội thoại</div></div>
${scenario.progress ? '<div role="progressbar" style="width:10px;height:10px">.</div>' : ''}
<div data-pagelet="BizInboxDetailViewHeaderSectionWrapper"><span class="_4ik4 _4ik5" id="header"></span></div><div id="thread"></div><div id="composer"></div>
<script>(() => {
  window.__sent = []; window.__typed = []
  const inbox = ${JSON.stringify(scenario.inbox || [])}
  let hold = ${scenario.hold ? 'true' : 'false'}
  const fold = s => String(s).normalize('NFD').replace(/[\\u0300-\\u036f]/g, '').replace(/đ/gi, 'd').replace(/[^\\p{L}\\p{N} ]/gu, '').replace(/ +/g, ' ').toLowerCase()
  const search = document.getElementById('search'), clear = document.getElementById('clear'), results = document.getElementById('results')
  const render = () => {
    clear.style.display = search.value ? 'block' : 'none'
    const q = fold(search.value).trim()
    results.innerHTML = !q || hold ? '' : inbox.filter(n => fold(n).includes(q)).map(n => '<div><span>' + n + '</span></div>').join('')
  }
  window.__late = () => { hold = false; render() }
  search.addEventListener('input', render); clear.addEventListener('click', () => { search.value = ''; render() })
  results.addEventListener('mouseup', e => {
    const span = e.target.closest('span'); if (!span) return
    document.getElementById('header').textContent = span.textContent
    document.getElementById('thread').innerHTML = '<div><span class="x193iq5w">hi</span></div>'
    document.getElementById('composer').innerHTML = '<div role="textbox" contenteditable="true" id="box"></div><div role="button" id="send">Gửi</div>'
    document.getElementById('box').addEventListener('paste', ev => window.__typed.push(ev.clipboardData.getData('text/plain')))
    document.getElementById('send').addEventListener('click', () => window.__sent.push(window.__typed.at(-1)))
  })
})()</script></body></html>`
}

const ELEMENTS = new Map([...V591.LIVE.elements.map(e => [e.name, e.xpath]), ...V591.ELEMENTS.map(e => [e.name, e.xpath])])
async function runBlock(pw, code, scenario, { keepPage = false } = {}) {
  if (!keepPage) await pw.setContent(pageHtml(scenario))
  const ctrl = new AbortController()
  const sleeps = []
  const page = { evaluate: (body, ...args) => pw.evaluate(`(async function() { var __args = ${JSON.stringify(args)}; ${body} })()`),
    navigate: async () => { throw new Error('không được tải lại trang trong bài kiểm') } }
  const helpers = {
    element: async n => { if (!ELEMENTS.has(n)) throw new Error(`Element không tìm thấy: ${n}`); return ELEMENTS.get(n) },
    sleep: async (ms, signal) => {
      sleeps.push(ms)
      // Lần chờ 2 giây sau khi không thấy khách (chỉ V709): kết quả hiện chậm thì hiện lúc này; ca bị ngắt thì ngắt lúc này.
      if (ms === 2000 && scenario.abortOnLate && sleeps.includes(4000)) ctrl.abort()
      if (ms === 2000 && scenario.hold) await pw.evaluate(() => window.__late())
      if (signal && signal.aborted) throw new Error('Block bị huỷ trong khi sleep')
      await new Promise(r => setTimeout(r, Math.min(Number(ms) || 0, 30)))
    },
    log: () => undefined,
    prepareCampaignContent: async () => ({ content: 'Xin chào', media: [], variantIndex: 1 })
  }
  const vars = { inputDataId: scenario.id ?? 77, inputDataName: scenario.name, inputDataUid: '123', facebookStepMs: 0, pageInboxPageUid: '1' }
  let out = null, error = null
  try {
    out = await new (Object.getPrototypeOf(async function () {}).constructor)('page', 'helpers', 'vars', 'input', 'signal', code)(page, helpers, vars, {}, ctrl.signal)
  } catch (e) { error = e.message }
  const dom = await pw.evaluate(() => ({ sent: window.__sent, search: document.getElementById('search').value }))
  return { out, error, sleeps, ...dom }
}

const NUMS = ['count', 'visible', 'exact', 'looseMatch', 'contains', 'progressbars']
function assertCountsOnly(check, names) {
  const text = JSON.stringify(check)
  for (const n of names.filter(Boolean)) assert.ok(!text.toLowerCase().includes(String(n).toLowerCase().slice(0, 3)), `searchCheck không được chứa tên: ${text}`)
  assert.deepEqual(Object.keys(check).sort(), ['genericName', 'late', 'now', 'waitMs'].filter(k => k in check).sort())
  for (const part of [check.now, check.late].filter(Boolean)) {
    assert.deepEqual(Object.keys(part).sort(), [...NUMS].sort())
    for (const k of NUMS) assert.equal(typeof part[k], 'number', `${k} là số`)
  }
}

async function chromiumPart() {
  const { chromium } = require('playwright')
  const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH, args: ['--no-sandbox'] } : {})
  const pw = await browser.newPage()
  const both = async scenario => [await runBlock(pw, V709.OLD_CODE, scenario), await runBlock(pw, V709.NEW_CODE, scenario)]
  const stripNew = out => { const { searchCheck, ok, evidenceSample, ...rest } = out; void searchCheck; void ok; void evidenceSample; return rest }
  try {
    for (const id of [77, 70]) {
      const [a, b] = await both({ id, name: 'Khách Thử', inbox: ['Khách Thử', 'Người Khác'] })
      assert.deepEqual(b, a, `gửi được, mã data ${id}`)
      assert.deepEqual([b.out.ok, b.sent, b.search], [true, ['Xin chào'], ''])
    }
    pass('tìm thấy khách (cả lượt rơi vào mẫu): bản V709 y hệt bản đang chạy, gửi một tin, ô tìm kiếm đã xoá')

    const notFound = async (label, scenario, expect) => {
      const [a, b] = await both(scenario)
      assert.equal(a.out?.reason, 'not_found', `${label}: bản cũ ${JSON.stringify(a)}`)
      assert.deepEqual(stripNew(b.out), a.out, `${label}: cùng câu, cùng reason, cùng tên / mã khách`)
      assert.deepEqual([b.sent, a.sent, b.error], [[], [], null], label)
      assert.notEqual(b.out.ok, true, label)
      assertCountsOnly(b.out.searchCheck, [scenario.name, ...(scenario.inbox || [])].filter(n => !/^Người dùng/.test(n)))
      expect(b.out.searchCheck, b, a)
      return b
    }
    await notFound('không có kết quả', { name: 'Khách Cũ', inbox: ['Người Khác'] }, (c, b, a) => {
      assert.deepEqual([c.waitMs, c.genericName, c.now.count, c.late.count, c.now.exact, c.late.exact], [4000, false, 0, 0, 0, 0])
      assert.deepEqual([b.out.ok, b.out.evidenceSample, b.search, a.search], [undefined, undefined, '', ''], 'không trong mẫu: không ok:false, đã xoá ô tìm kiếm như cũ')
      assert.equal(b.sleeps.filter(ms => ms === 2000).length, 1, 'chờ thêm đúng một lần 2 giây')
    })
    await notFound('lệch dấu', { name: 'Nguyen Van An', inbox: ['Nguyễn Văn An'] }, c => {
      assert.deepEqual([c.now.count, c.now.exact, c.now.looseMatch, c.now.contains], [1, 0, 1, 0])
    })
    await notFound('tên ngắn hơn tên trên Facebook', { name: 'Lan', inbox: ['Lan Anh', 'Ngọc Lan Vy', 'Hùng'] }, c => {
      assert.deepEqual([c.now.count, c.now.exact, c.now.looseMatch, c.now.contains], [2, 0, 0, 2])
    })
    await notFound('emoji có ký tự biến thể trong tên data, Facebook hiện tên không emoji', { name: 'Hoa ❤️', inbox: ['Hoa'] }, c => {
      assert.deepEqual([c.now.count, c.now.exact, c.now.looseMatch], [1, 0, 1])
    })
    await notFound('kết quả hiện chậm (sau lần đọc đầu)', { name: 'Khách Chậm', inbox: ['Khách Chậm'], hold: true }, c => {
      assert.deepEqual([c.now.count, c.late.count, c.late.exact], [0, 1, 1], 'ghi lại, vẫn báo không tìm thấy như cũ')
    })
    await notFound('vòng tải đang hiện', { name: 'Khách Cũ', inbox: [], progress: true }, c => assert.deepEqual([c.now.progressbars, c.late.progressbars], [1, 1]))
    for (const generic of ['Người dùng Facebook', 'Người dùng Facebook'.normalize('NFD'), 'Facebook User']) {
      await notFound(`nhãn chung ${JSON.stringify(generic)}`, { name: generic, inbox: [] }, c => assert.equal(c.genericName, true))
    }
    pass('không tìm thấy khách: cùng câu / reason / tên / mã khách như bản đang chạy, không gửi gì; thêm searchCheck chỉ có số đếm (không tên): 0 kết quả, lệch dấu, chứa tên, emoji, kết quả chậm, vòng tải, nhãn chung')

    const sampled = await notFound('lượt rơi vào mẫu (mã data chia hết cho 10)', { id: 70, name: 'Khách Cũ', inbox: ['Khách Mới'] }, (c, b, a) => {
      assert.deepEqual([b.out.ok, b.out.evidenceSample, b.search, a.search], [false, true, 'Khách Cũ', ''], 'ok:false, để nguyên ô tìm kiếm')
    })
    void sampled
    const next = await runBlock(pw, V709.NEW_CODE, { id: 71, name: 'Khách Mới', inbox: ['Khách Cũ', 'Khách Mới'] }, { keepPage: true })
    assert.deepEqual([next.out?.ok, next.sent, next.search], [true, ['Xin chào'], ''], `lượt data sau tự xoá ô tìm kiếm rồi gửi được: ${JSON.stringify(next)}`)
    pass('lượt lấy mẫu: ok:false + evidenceSample, ô tìm kiếm còn nguyên cho ảnh lỗi; lượt data kế tiếp trên cùng trang tự xoá ô tìm kiếm và gửi bình thường')

    const [a, b] = await both({ name: 'Khách Cũ', inbox: [], abortOnLate: true })
    assert.equal(a.out.reason, 'not_found')
    assert.deepEqual([b.error, b.out.reason, b.out.error, 'late' in b.out.searchCheck, b.sent], [null, 'not_found', a.out.error, false, []], JSON.stringify(b))
    pass('lượt bị ngắt trong 2 giây chờ đọc lại: vẫn trả "không tìm thấy" như bản đang chạy, không ném lỗi, không có số đọc lại')
  } finally { await browser.close() }
}

module.exports = { pageHtml, ELEMENTS }
if (require.main === module) (async () => {
  if (process.env.V709_ONLY !== 'chromium') await sqlPart()
  if (process.env.V709_ONLY !== 'sql') await chromiumPart()
  console.log(`\n${checks} nhóm kiểm tra đạt (migration md5 ${md5(V709.migration)}, block 2885 ${V709.BLOCK.oldMd5} → ${V709.NEW_MD5})`)
})().catch(error => { console.error(error); process.exit(1) })
