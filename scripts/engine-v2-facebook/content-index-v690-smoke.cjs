// Lấy câu nội dung xoay vòng của data Facebook hỏng vì mạng (V690). PostgreSQL 17 cục bộ + Chromium, không chạm DB thật.
// A. Bản sao danh mục production (26/11/2026 + V659 + hàm phân loại V687 + luật V689) chạy nguyên văn migration V690: phân loại, code block 2885, gỡ, chặn chạy lại.
// B. Chromium: nguyên code block 2885 trước / sau V690 trên hộp thư Page giả: lấy câu hỏng vì mạng thì trả "chưa gửi" và không gõ, không gửi gì; mọi trường hợp khác như cũ.
// Đường engine qua bộ lập lịch Desktop thật: desktop-fb-smoke.cjs (FB_DESKTOP_ONLY=V690). Phát lại kết quả thật: tham số là tệp ngoài repo.
//   CHROMIUM_PATH=<Chrome> CHAT_REPO=<akaAgentChatApi> LC_ALL=C node scripts/engine-v2-facebook/content-index-v690-smoke.cjs [ket-qua.json]
'use strict'
const assert = require('node:assert/strict')
const crypto = require('node:crypto')
const fs = require('node:fs')
const path = require('node:path')
const { ROOT, startCluster } = require('../fixtures/campaign-outcome-engine/pg-fixture.cjs')
const { makeReplicaBuilder } = require('./catalog-replica.cjs')
const V591 = require('../build-v591-sql.cjs')
const V659 = require('../build-v659-sql.cjs')
const V687 = require('../build-v687-sql.cjs')
const V689 = require('../build-v689-sql.cjs')
const V690 = require('../build-v690-sql.cjs')

const PORT = Number(process.env.V690_TEST_PORT || 55690)
const read = file => fs.readFileSync(path.join(ROOT, file), 'utf8')
const md5 = text => crypto.createHash('md5').update(text, 'utf8').digest('hex')
let checks = 0
const pass = label => { checks++; console.log('PASS', label) }
const PHASES = ['before_send', 'in_flight', 'after_send']
const M = V690.MESSAGE

/** [nền tảng, thao tác, tín hiệu, mã ở before_send sau V690 (null = như trước)]. */
const CASES = []
for (const message of [M, `Lỗi đăng bài vào Nhóm A: ${M}`, 'aka_agent_engine_take_content_index_v1: fetch failed', 'aka_agent_engine_take_content_index_v2: TypeError: fetch failed']) {
  for (const action of V690.ACTIONS) CASES.push(['facebook', action, { kind: 'exception', message }, V690.NET01])
}
for (const [platform, action, signal] of [
  ['facebook', '', { kind: 'exception', message: M }],
  ['facebook', V690.INBOX, { kind: 'block', code: 'err_undefined', errorCode: 'err_undefined', message: `Lỗi nhắn tin khách inbox page đến B: ${M}` }],
  ['facebook', 'fb_post_group', { kind: 'exception', message: 'Không lấy được nội dung xoay vòng: ownership_lost' }],
  ['facebook', 'fb_post_group', { kind: 'exception', message: 'Không lấy được nội dung xoay vòng: run_closed' }],
  ['facebook', 'fb_post_group', { kind: 'exception', message: 'aka_agent_engine_take_content_index_v1: permission denied for function aka_agent_engine_take_content_index_v1' }],
  ['facebook', 'fb_post_group', { kind: 'exception', message: V689.MESSAGE }],
  ['facebook', 'fb_post_group', { kind: 'exception', message: 'Failed to list campaign input data: TypeError: fetch failed' }],
  ['facebook', 'fb_comment', { kind: 'exception', message: 'Form đăng bài chưa đóng sau 60 giây' }],
  ['zalo', 'zalo_message_stranger', { kind: 'exception', message: M }]
]) CASES.push([platform, action, signal, null])

async function catalogPart(realFile) {
  const { connect, stop } = startCluster({ port: PORT, label: 'aka-v690-', timeoutMs: 600_000 })
  const db = await connect()
  try {
    assert.equal(read(`migrations/${V690.NAME}.sql`), V690.migration, 'file migration = bản sinh')
    assert.equal(read(`migrations/${V690.ROLLBACK_NAME}.sql`), V690.rollback, 'file gỡ = bản sinh')
    await makeReplicaBuilder(JSON.parse(read('scripts/fixtures/engine-v2-facebook/engine-catalog-20261126.json')))(db)
    await db.query('SET check_function_bodies = off')
    await db.query(read(`migrations/${V659.NAME}.sql`))
    await db.query(V687.migration.slice(V687.migration.indexOf('INSERT INTO public.auto_error'), V687.migration.indexOf('CREATE OR REPLACE FUNCTION')))
    await db.query(V687.NEW)
    await db.query(V689.migration.slice(V689.migration.indexOf('INSERT INTO public.auto_outcome_signal_rules'), V689.migration.indexOf('DO $post$')))
    // Phần bảng block mà V690 đọc / ghi, theo production 30/11/2026.
    await db.query(`CREATE TABLE IF NOT EXISTS public.auto_blocks (id bigint PRIMARY KEY, name text NOT NULL UNIQUE, code text, updated_at timestamptz);
      CREATE TABLE IF NOT EXISTS public.auto_engine_block_copies (engine_block_id bigint PRIMARY KEY, source_block_id bigint, source_md5_at_copy text, engine_md5_at_copy text);
      CREATE TABLE IF NOT EXISTS public.auto_engine_block_steps (id bigint PRIMARY KEY, block_id bigint, commit_level int, reviewed_code_md5 text, updated_at timestamptz)`)
    await db.query(`INSERT INTO public.auto_blocks (id, name, code) VALUES ($1, 'fb_send_page_inbox_message', $2), ($3, $4, $5), (1, 'khac', 'return 1')`,
      [V690.BLOCK.sourceId, V591.LIVE.block.code, V690.BLOCK.id, V690.BLOCK.name, V690.OLD_CODE])
    await db.query(`INSERT INTO public.auto_engine_block_copies VALUES ($1, $2, $3, $3)`, [V690.BLOCK.id, V690.BLOCK.sourceId, V690.BLOCK.sourceMd5])
    await db.query(`INSERT INTO public.auto_engine_block_steps VALUES ($1, $2, $3, $4)`, [V690.STEP.id, V690.BLOCK.id, V690.STEP.commitLevel, V690.BLOCK.oldMd5])

    const classify = async cases => {
      const { rows } = await db.query(`SELECT (c->>'i')::int i, s.error_code code FROM jsonb_array_elements($1::jsonb) c
        LEFT JOIN LATERAL public.aka_agent_engine_classify_signal(c->>'platform', c->>'action', c->>'phase', c->'signal') s ON true`,
      [JSON.stringify(cases.map((c, i) => ({ ...c, i })))])
      const out = []; for (const r of rows) out[r.i] = r.code; return out
    }
    const combos = CASES.flatMap(([platform, action, signal, expected]) => PHASES.map(phase => ({ platform, action, phase, signal, expected: phase === 'before_send' ? expected : null })))
    const dump = async () => {
      const out = {}
      for (const t of ['auto_error', 'auto_outcome_policies', 'auto_outcome_signal_rules', 'auto_system_settings']) {
        out[t] = md5(JSON.stringify((await db.query(`SELECT to_jsonb(t) r FROM public.${t} t ${t === 'auto_outcome_signal_rules' ? "WHERE source <> 'v690'" : ''} ORDER BY id`)).rows))
      }
      return out
    }
    const blocks = async () => (await db.query(`SELECT b.id::int, md5(b.code) m, (SELECT reviewed_code_md5 FROM public.auto_engine_block_steps s WHERE s.block_id = b.id) r
      FROM public.auto_blocks b ORDER BY b.id`)).rows
    const before = await classify(combos)
    combos.forEach((c, i) => { if (c.expected) assert.equal(before[i], 'err_undefined', `trước V690: ${c.action}`) })
    pass('trước V690: câu lấy nội dung hỏng ở mọi thao tác Facebook ra SYS99 (data bị đóng)')

    await db.query(`INSERT INTO supabase_migrations.schema_migrations (version, name) VALUES ('1', '${V690.NAME}')`)
    await assert.rejects(db.query(V690.migration), /V690 đã có trong sổ migration/)
    await db.query('ROLLBACK')
    await db.query(`DELETE FROM supabase_migrations.schema_migrations WHERE version = '1'`)
    const changed = async (sql, undo, pattern) => {
      await db.query(sql)
      await assert.rejects(db.query(V690.migration), pattern)
      await db.query('ROLLBACK')
      await db.query(undo)
    }
    await changed(`UPDATE public.auto_outcome_policies SET streak_threshold = 9 WHERE error_code = '${V690.NET01}' AND action_code = 'fb_comment'`,
      `UPDATE public.auto_outcome_policies SET streak_threshold = 4 WHERE error_code = '${V690.NET01}' AND action_code = 'fb_comment'`, /Chính sách NET01 của fb_comment khác bản đã đọc/)
    await changed(`UPDATE public.auto_blocks SET code = code || ' ' WHERE id = ${V690.BLOCK.id}`,
      `UPDATE public.auto_blocks SET code = left(code, length(code) - 1) WHERE id = ${V690.BLOCK.id}`, /block 2885 không đúng bản cần/)
    await changed(`UPDATE public.auto_engine_block_steps SET commit_level = 2 WHERE id = ${V690.STEP.id}`,
      `UPDATE public.auto_engine_block_steps SET commit_level = ${V690.STEP.commitLevel} WHERE id = ${V690.STEP.id}`, /dòng danh mục bước của block 2885 khác bản đã đọc/)
    await changed(`UPDATE public.auto_blocks SET code = code || ' ' WHERE id = ${V690.BLOCK.sourceId}`,
      `UPDATE public.auto_blocks SET code = left(code, length(code) - 1) WHERE id = ${V690.BLOCK.sourceId}`, /block bộ cũ 2679 khác bản đã đọc/)
    const tables = await dump(), blocksBefore = await blocks()
    await db.query(V690.migration.replace(/COMMIT;\s*$/, 'ROLLBACK;'))
    assert.deepEqual([await classify(combos), await dump(), await blocks()], [before, tables, blocksBefore], 'apply rồi ROLLBACK không đổi gì')
    await assert.rejects(db.query(V690.rollback), /Gỡ V690: block 2885 không đúng bản cần/)
    await db.query('ROLLBACK')
    pass('kiểm trước khi chạy: đã có trong sổ / chính sách NET01, block, danh mục bước, block bộ cũ khác thì từ chối; chạy thử rồi huỷ không đổi gì; chưa apply thì không gỡ được')

    await db.query(V690.migration)
    const after = await classify(combos)
    let n = 0
    combos.forEach((c, i) => {
      if (c.expected) { assert.equal(after[i], c.expected, JSON.stringify(c)); n++ } else assert.equal(after[i], before[i], `giữ nguyên: ${JSON.stringify(c)}`)
    })
    assert.deepEqual(await dump(), tables, 'chỉ thêm luật, không đổi dòng nào khác')
    pass(`sau V690: ${n} cặp (câu, thao tác) trước lúc gửi ra NET01; ${combos.length - n} cặp khác giữ nguyên (đang gửi / đã gửi, không gắn thao tác, mất quyền lượt, lỗi khác, Zalo)`)
    assert.deepEqual(await blocks(), blocksBefore.map(b => b.id === V690.BLOCK.id ? { ...b, m: V690.NEW_MD5, r: V690.NEW_MD5 } : b))
    assert.equal((await db.query('SELECT code FROM public.auto_blocks WHERE id = $1', [V690.BLOCK.id])).rows[0].code, V690.NEW_CODE)
    await assert.rejects(db.query(V690.migration), /Đã có luật của V690/)
    await db.query('ROLLBACK')
    pass('code block 2885 và md5 đã duyệt của bước 20 đúng bản mới, block khác không đổi; apply lần hai bị từ chối')

    if (realFile) {
      const t = fs.readFileSync(realFile, 'utf8')
      const real = Object.values(JSON.parse(t.slice(t.indexOf('{'), t.lastIndexOf('}') + 1)).rows[0])[0].map(r => ({ platform: 'facebook', action: r.ac, phase: r.ph, current: r.ec,
        signal: { kind: r.kind, ...(r.code ? { code: r.code, errorCode: r.code } : {}), message: r.m } }))
      const now = await classify(real)
      const count = {}
      real.forEach((r, i) => { const k = `${r.action} ${r.phase}: ${r.current} → ${now[i]}`; count[k] = (count[k] ?? 0) + 1; if (now[i] !== r.current) assert.deepEqual([now[i], r.phase], [V690.NET01, 'before_send']) })
      console.log('     kết quả thật:', JSON.stringify(count))
      pass(`phát lại ${real.length} kết quả thật: luật chỉ đổi dòng trước lúc gửi; dòng inbox Page do code block mới báo "chưa gửi"`)
    }

    await db.query(V690.rollback)
    assert.deepEqual([await classify(combos), await dump(), await blocks()], [before, tables, blocksBefore])
    await assert.rejects(db.query(V690.rollback), /Gỡ V690: block 2885 không đúng bản cần/)
    await db.query('ROLLBACK')
    await db.query(V690.migration)
    pass('bản gỡ trả phân loại, luật, code block, md5 bước như trước; gỡ lần hai bị từ chối; apply lại được')
  } finally { await db.end().catch(() => {}); await stop() }
}

const PAGE_HTML = `<!doctype html><html><head><meta charset="utf-8"></head><body>
<i class="img sp_eC3AlU9C1ar_1_5x sx_122ae6" id="searchBtn"></i><input placeholder="Tìm kiếm" id="search"><div aria-label="Xóa" id="clear" style="display:none">x</div>
<div class="_7znk" id="results"></div><div class="uiScrollableAreaContent"><div role="presentation">Hội thoại</div></div>
<div data-pagelet="BizInboxDetailViewHeaderSectionWrapper"><span class="_4ik4 _4ik5" id="header"></span></div><div id="thread"></div><div id="composer"></div>
<script>(() => {
  window.__sent = []; window.__typed = []; const name = 'Khách Thử'
  const search = document.getElementById('search'), clear = document.getElementById('clear'), results = document.getElementById('results')
  const render = () => { clear.style.display = search.value ? 'block' : 'none'; results.innerHTML = search.value && name.includes(search.value) ? '<span>' + name + '</span>' : '' }
  search.addEventListener('input', render); clear.addEventListener('click', () => { search.value = ''; render() })
  results.addEventListener('mouseup', () => {
    document.getElementById('header').textContent = name
    document.getElementById('thread').innerHTML = '<div><span class="x193iq5w">hi</span></div>'
    document.getElementById('composer').innerHTML = '<div role="textbox" contenteditable="true" id="box"></div><div role="button" id="send">Gửi</div>'
    document.getElementById('box').addEventListener('paste', e => window.__typed.push(e.clipboardData.getData('text/plain')))
    document.getElementById('send').addEventListener('click', () => window.__sent.push(window.__typed.at(-1)))
  })
})()</script></body></html>`

async function runBlock(pw, code, { prepare, signal }) {
  await pw.setContent(PAGE_HTML)
  const elements = new Map([...V591.LIVE.elements.map(e => [e.name, e.xpath]), ...V591.ELEMENTS.map(e => [e.name, e.xpath])])
  const page = { evaluate: (body, ...args) => pw.evaluate(`(async function() { var __args = ${JSON.stringify(args)}; ${body} })()`),
    navigate: async () => { throw new Error('không được tải lại trang trong bài kiểm') } }
  const helpers = { element: async n => { if (!elements.has(n)) throw new Error(`Element không tìm thấy: ${n}`); return elements.get(n) },
    sleep: ms => new Promise(r => setTimeout(r, Math.min(Number(ms) || 0, 30))), log: () => undefined, ...(prepare ? { prepareCampaignContent: prepare } : {}) }
  const vars = { inputDataId: 77, inputDataName: 'Khách Thử', inputDataUid: '123', facebookStepMs: 0, pageInboxPageUid: '1', campaignContent: 'Xin chào' }
  let out = null, error = null
  try { out = await new (Object.getPrototypeOf(async function () {}).constructor)('page', 'helpers', 'vars', 'input', 'signal', code)(page, helpers, vars, {}, signal) } catch (e) { error = e.message }
  return { out, error, ...(await pw.evaluate(() => ({ sent: window.__sent, typed: window.__typed, search: document.getElementById('search').value }))) }
}

async function chromiumPart() {
  const { chromium } = require('playwright')
  const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH, args: ['--no-sandbox'] } : {})
  const pw = await browser.newPage()
  const both = async kase => [await runBlock(pw, V690.OLD_CODE, kase), await runBlock(pw, V690.NEW_CODE, kase)]
  const fails = message => async () => { throw new Error(message) }
  try {
    for (const [label, kase] of [
      ['gửi được', { prepare: async () => ({ content: 'Xin chào', media: [], variantIndex: 1 }) }],
      ['không có bước lấy câu kiểu mới', {}],
      ['lấy câu bị DB từ chối (mất quyền lượt)', { prepare: fails('Không lấy được nội dung xoay vòng: ownership_lost') }],
      ['lỗi khác lúc dựng nội dung', { prepare: fails('Media Facebook chỉ hỗ trợ ảnh hoặc video') }],
      ['lỗi quyền gọi hàm', { prepare: fails('aka_agent_engine_take_content_index_v1: permission denied') }],
      ['lượt đã bị ngắt', { prepare: fails(M), signal: AbortSignal.abort() }]
    ]) {
      const [a, b] = await both(kase)
      assert.deepEqual(b, a, label)
      if (label === 'gửi được' || label.startsWith('không có')) assert.deepEqual([b.sent, b.out.ok], [['Xin chào'], true], label)
      else assert.ok(b.error && b.sent.length === 0, `${label}: ${JSON.stringify(b)}`)
    }
    pass('block 2885 trước / sau V690 giống hệt nhau khi gửi được, không có bước lấy câu, lỗi khác, lượt bị ngắt')
    const [a, b] = await both({ prepare: fails(M) })
    assert.equal(a.error, M)
    assert.deepEqual([b.error, b.sent, b.typed, b.search], [null, [], [], ''], JSON.stringify(b))
    assert.deepEqual(b.out.actionResult, { actionCode: V690.INBOX, statusCode: 'campaign_detail_error', errorCode: V690.NET01, inputDataId: 77, operationState: 'not_committed',
      message: `Lỗi nhắn tin khách inbox page đến Khách Thử: ${M}`, data: { source: 'fb_send_page_inbox_message', reason: 'content_index_unavailable' } })
    assert.notEqual(b.out.ok, true)
    pass('lấy câu hỏng vì mạng: block mới trả NET01 "chưa gửi", không gõ chữ nào, không gửi, đã dọn ô tìm kiếm; block cũ ném lỗi')
  } finally { await browser.close() }
}

;(async () => {
  await catalogPart(process.argv[2])
  await chromiumPart()
  console.log(`\n${checks} nhóm kiểm tra đạt (md5 migration ${md5(V690.migration)})`)
})().catch(error => { console.error(error); process.exit(1) })
