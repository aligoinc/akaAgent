// App đọc block Facebook hỏng (mạng, quá giờ). PostgreSQL 17 cục bộ, không chạm DB thật.
// A. Bản sao danh mục production (26/11/2026 + V659 + hàm phân loại V687) chạy nguyên văn migration V689: phân loại trước / sau, gỡ, chặn chạy lại.
// B. Bộ chạy workflow thật (WorkflowEngineV2 + BlockExecutor) + blockRepository thật với Supabase giả: đọc hỏng thì đọc lại, vẫn hỏng thì engine ném
//    lỗi trước khi chạy bước nào; nơi không đặt requireBlocks (bộ cũ, quét data) giữ như cũ; block thật sự không có thì câu khác.
// Đường engine qua bộ lập lịch Desktop thật: desktop-fb-smoke.cjs (FB_DESKTOP_ONLY=V689). Phát lại câu lỗi thật: tham số là tệp tín hiệu ngoài repo.
//   CHAT_REPO=<akaAgentChatApi> LC_ALL=C node scripts/engine-v2-facebook/block-read-v689-smoke.cjs [signals.json]
'use strict'
const assert = require('node:assert/strict')
const crypto = require('node:crypto')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { build } = require('esbuild')
const { ROOT, startCluster } = require('../fixtures/campaign-outcome-engine/pg-fixture.cjs')
const { makeReplicaBuilder } = require('./catalog-replica.cjs')
const V659 = require('../build-v659-sql.cjs')
const V687 = require('../build-v687-sql.cjs')
const V689 = require('../build-v689-sql.cjs')

const PORT = Number(process.env.V689_TEST_PORT || 55689)
const read = file => fs.readFileSync(path.join(ROOT, file), 'utf8')
const md5 = text => crypto.createHash('md5').update(text, 'utf8').digest('hex')
let checks = 0
const pass = label => { checks++; console.log('PASS', label) }
const PHASES = ['before_send', 'in_flight', 'after_send']

/** [nền tảng, thao tác, tín hiệu, mã ở before_send sau V689 (null = như trước)]. */
const CASES = []
for (const block of ['fb_resolve_url', 'nav_to_url', 'wait_for_selector', 'fb_click_post_button', 'fb_get_first_group_post_link', 'fb_campaign_page_identity_state', 'sleep']) {
  for (const action of V689.ACTIONS) CASES.push(['facebook', action, { kind: 'exception', message: `Block không tìm thấy: blockId=${2800 + block.length} blockName="${block}"` }, V689.NET01])
}
for (const [platform, action, signal] of [
  ['facebook', '', { kind: 'exception', message: V689.MESSAGE }],
  ['facebook', '', { kind: 'block', code: 'status:campaign_detail_error', message: V689.MESSAGE }],
  ['facebook', 'fb_join_group', { kind: 'block', code: 'err_undefined', errorCode: 'err_undefined', message: `Lỗi tham gia group A: ${V689.MESSAGE}` }],
  ['facebook', 'fb_message_page_inbox_customer', { kind: 'block', code: 'err_undefined', errorCode: 'err_undefined', message: `Lỗi nhắn tin khách inbox page đến B: ${V689.MESSAGE}` }],
  ['facebook', 'fb_post_group', { kind: 'exception', message: 'Block không tồn tại: blockId=2841 blockName="fb_resolve_url"' }],
  ['facebook', 'fb_post_group', { kind: 'exception', message: 'Block không tìm thấy' }],
  ['facebook', 'fb_post_group', { kind: 'exception', message: 'aka_agent_engine_take_content_index_v1: TypeError: fetch failed' }],
  ['facebook', 'fb_comment', { kind: 'exception', message: 'Body iteration #1 lỗi' }],
  ['facebook', 'fb_post_group', { kind: 'block', code: 'wait:fb_post_button', message: 'waitForSelector timeout: //div' }],
  ['facebook', 'fb_post_group', { kind: 'engine', code: 'fb_checkpoint', message: V689.MESSAGE, errorCode: 'err_fb_checkpoint' }],
  ['facebook', 'fb_post_group', { kind: 'engine', code: 'blocks_unavailable', errorCode: 'err_network_offline', message: 'Không đọc được block 2841: TypeError: fetch failed' }],
  ['zalo', 'zalo_message_stranger', { kind: 'exception', message: V689.MESSAGE }]
]) CASES.push([platform, action, signal, null])

async function catalogPart(signalFile) {
  const { connect, stop } = startCluster({ port: PORT, label: 'aka-v689-', timeoutMs: 600_000 })
  const db = await connect()
  try {
    assert.equal(read(`migrations/${V689.NAME}.sql`), V689.migration, 'file migration = bản sinh')
    assert.equal(read(`migrations/${V689.ROLLBACK_NAME}.sql`), V689.rollback, 'file gỡ = bản sinh')
    await makeReplicaBuilder(JSON.parse(read('scripts/fixtures/engine-v2-facebook/engine-catalog-20261126.json')))(db)
    await db.query('SET check_function_bodies = off')
    await db.query(read(`migrations/${V659.NAME}.sql`))
    await db.query(V687.migration.slice(V687.migration.indexOf('INSERT INTO public.auto_error'), V687.migration.indexOf('CREATE OR REPLACE FUNCTION')))
    await db.query(V687.NEW)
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
        out[t] = md5(JSON.stringify((await db.query(`SELECT to_jsonb(t) r FROM public.${t} t ${t === 'auto_outcome_signal_rules' ? "WHERE source <> 'v689'" : ''} ORDER BY id`)).rows))
      }
      return out
    }
    const before = await classify(combos)
    combos.forEach((c, i) => { if (c.expected) assert.equal(before[i], 'err_undefined', `trước V689: ${c.action}`) })
    pass('trước V689: câu "Block không tìm thấy" ở mọi thao tác Facebook ra SYS99 (data bị đóng)')

    await db.query(`INSERT INTO supabase_migrations.schema_migrations (version, name) VALUES ('1', '${V689.NAME}')`)
    await assert.rejects(db.query(V689.migration), /V689 đã có trong sổ migration/)
    await db.query('ROLLBACK')
    await db.query(`DELETE FROM supabase_migrations.schema_migrations WHERE version = '1'`)
    await db.query(`UPDATE public.auto_outcome_policies SET streak_threshold = 9 WHERE error_code = '${V689.NET01}' AND action_code = 'fb_comment'`)
    await assert.rejects(db.query(V689.migration), /Chính sách NET01 của fb_comment khác bản đã đọc/)
    await db.query('ROLLBACK')
    await db.query(`UPDATE public.auto_outcome_policies SET streak_threshold = 4 WHERE error_code = '${V689.NET01}' AND action_code = 'fb_comment'`)
    const tables = await dump()
    await db.query(V689.migration.replace(/COMMIT;\s*$/, 'ROLLBACK;'))
    assert.deepEqual(await classify(combos), before, 'apply rồi ROLLBACK không đổi gì')
    pass('kiểm trước khi chạy: đã có trong sổ / chính sách NET01 khác thì từ chối; chạy thử rồi huỷ không đổi gì')

    await db.query(V689.migration)
    const after = await classify(combos)
    let changed = 0
    combos.forEach((c, i) => {
      if (c.expected) { assert.equal(after[i], c.expected, JSON.stringify(c)); changed++ } else assert.equal(after[i], before[i], `giữ nguyên: ${JSON.stringify(c)}`)
    })
    assert.deepEqual(await dump(), tables, 'chỉ thêm luật, không đổi dòng nào khác')
    await assert.rejects(db.query(V689.migration), /Đã có luật của V689/)
    await db.query('ROLLBACK')
    pass(`sau V689: ${changed} cặp (câu, thao tác) trước lúc gửi ra NET01; ${combos.length - changed} cặp khác giữ nguyên (đang gửi / đã gửi, không gắn thao tác, dòng của block có mã sẵn, "Block không tồn tại", Zalo)`)

    if (signalFile) {
      const t = fs.readFileSync(signalFile, 'utf8')
      const real = JSON.parse(t).map(r => ({ platform: 'facebook', action: r.act, phase: r.ph, signal: { ...r.sig, message: r.m }, current: r.code, delivered: r.all.some(x => x[1]), marks: r.marks }))
      const now = await classify(real)
      const count = {}
      real.forEach((r, i) => { const k = `${r.current} → ${now[i]}${r.phase !== 'before_send' ? ' (đang gửi)' : ''}${r.delivered ? ' (data đã có thao tác thành công)' : ''}`; count[k] = (count[k] ?? 0) + 1 })
      console.log('     câu lỗi thật:', JSON.stringify(count, null, 1))
      real.forEach((r, i) => { if (now[i] !== r.current) assert.deepEqual([now[i], r.phase], [V689.NET01, 'before_send']) })
      pass(`phát lại ${real.length} kết quả thật: chỉ đổi sang NET01 ở pha chưa gửi`)
    }

    await db.query(V689.rollback)
    assert.deepEqual(await classify(combos), before)
    assert.deepEqual(await dump(), tables)
    await assert.rejects(db.query(V689.rollback), /không phải DB sau V689/)
    await db.query('ROLLBACK')
    await db.query(V689.migration)
    pass('bản gỡ trả mọi phân loại như trước, gỡ lần hai bị từ chối, apply lại được')
  } finally { await db.end().catch(() => {}); await stop() }
}

async function enginePart() {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'aka-fb-block-read-'))
  const STUBS = {
    supabaseClient: `module.exports = { getSupabaseClient: () => ({ from: () => { const q = { select: () => q, eq: (_c, id) => { q.id = id; return q },
      maybeSingle: async () => globalThis.__read(q.id) }; return q } }) }`,
    currentUser: 'module.exports = { requireCurrentUser: () => ({}) }',
    workflowV2Repository: 'module.exports = { getWorkflow: async () => null }',
    runV2Repository: 'module.exports = { createRun: async () => { globalThis.__runs++; return globalThis.__runs }, updateRun: async () => {}, createRunStep: async () => 1, updateRunStep: async () => {} }',
    elementV2Repository: 'module.exports = { resolveXpathByName: async () => null }', electron: 'module.exports = {}'
  }
  await build({ stdin: { contents: `export * from './src/main/v2/runtime/workflowEngine'\nexport { getBlock } from './src/main/data/repositories/blockRepository'`, resolveDir: ROOT, loader: 'ts' },
    outfile: path.join(out, 'e.cjs'), bundle: true, platform: 'node', format: 'cjs', logLevel: 'warning',
    plugins: [{ name: 'stubs', setup(plugin) {
      plugin.onResolve({ filter: /(supabaseClient|currentUser|workflowV2Repository|runV2Repository|elementV2Repository|^electron)$/ }, args => ({ path: args.path.split('/').pop(), namespace: 'stub' }))
      plugin.onLoad({ filter: /.*/, namespace: 'stub' }, args => ({ contents: STUBS[args.path], loader: 'js' }))
    } }] })
  const E = require(path.join(out, 'e.cjs'))
  const row = (id, code = `return { ran: ${id} }`) => ({ id, name: `b${id}`, category: 'facebook', kind: 'js', code })
  const ok = id => ({ data: row(id), error: null })
  const fail = { data: null, error: { message: 'TypeError: fetch failed' } }
  const workflow = { id: 1, name: 'w', nodes: [1, 2, 3].map(i => ({ id: `n${i}`, blockId: i, blockName: `b${i}`, config: {} })),
    edges: [{ id: 'a', source: 'n1', target: 'n2' }, { id: 'b', source: 'n2', target: 'n3' }] }
  const engine = new E.WorkflowEngineV2()
  const run = (ctx = {}) => { globalThis.__runs = 0; reads = []; return engine.run(workflow, {}, null, { persist: true, ...ctx }) }
  let reads = []
  const warn = console.warn; console.warn = () => {}
  try {
    globalThis.__read = async () => fail
    assert.equal(await E.getBlock(1), null)
    await assert.rejects(E.getBlock(1, { throwOnError: true }), /fetch failed/)
    globalThis.__read = async () => ({ data: null, error: null })
    assert.equal(await E.getBlock(1, { throwOnError: true }), null, 'không có block thì null, không ném')
    pass('getBlock: đọc hỏng chỉ ném khi được yêu cầu, không có block vẫn trả null')

    // Hỏng hai lần rồi được: chạy đủ ba bước.
    let left = 2
    globalThis.__read = async id => { reads.push(id); return id === 2 && left-- > 0 ? fail : ok(id) }
    let t0 = Date.now()
    let r = await run({ requireBlocks: true })
    assert.deepEqual([r.status, r.steps.map(s => [s.nodeId, s.status])], ['completed', [['n1', 'success'], ['n2', 'success'], ['n3', 'success']]])
    assert.deepEqual(reads, [1, 2, 2, 2, 3])
    assert.ok(Date.now() - t0 >= 3900 && Date.now() - t0 < 6000)
    pass('đọc hỏng hai lần rồi được (đọc lại sau 1 và 3 giây): workflow chạy đủ, không lỗi')

    // Hỏng mãi, engine: ném lỗi trước khi chạy bước nào, không tạo dòng lượt chạy.
    globalThis.__read = async id => { reads.push(id); return id === 3 ? fail : ok(id) }
    await assert.rejects(run({ requireBlocks: true }), error => error instanceof E.WorkflowBlocksUnavailableError
      && error.message === 'Kết nối mạng bị gián đoạn' && error.detail === 'Không đọc được block 3: TypeError: fetch failed')
    assert.deepEqual([globalThis.__runs, reads], [0, [1, 2, 3, 3, 3]])
    pass('engine: vẫn không đọc được block nào đó của workflow → báo trước khi chạy bước nào, không tạo lượt chạy (không còn đăng xong mới thiếu block)')

    // Huỷ giữa lúc chờ đọc lại: dừng ngay.
    const abort = new AbortController()
    t0 = Date.now()
    setTimeout(() => abort.abort(), 200)
    await assert.rejects(run({ requireBlocks: true, signal: abort.signal }), error => error instanceof E.WorkflowBlocksUnavailableError)
    assert.ok(Date.now() - t0 < 900)
    pass('thoát app / tạm dừng giữa lúc chờ đọc lại: dừng ngay, không chờ hết 4 giây')

    // Không đặt requireBlocks (bộ cũ, quét data): như trước, chỉ block đầu tiên hỏng được đọc lại.
    globalThis.__read = async id => { reads.push(id); return id === 1 ? ok(id) : fail }
    t0 = Date.now()
    r = await run()
    assert.equal(r.status, 'failed')
    assert.equal(r.steps.find(s => s.status === 'error').error, 'Block không tìm thấy: blockId=2 blockName="b2"')
    assert.deepEqual(reads, [1, 2, 2, 2, 3])
    assert.ok(Date.now() - t0 < 6000)
    pass('bộ cũ / quét data: đọc lại block hỏng đầu tiên, vẫn hỏng thì chạy tới bước đó mới lỗi, câu lỗi như cũ')

    // Block thật sự không có.
    globalThis.__read = async id => (id === 2 ? { data: null, error: null } : ok(id))
    r = await run({ requireBlocks: true })
    assert.equal(r.steps.find(s => s.status === 'error').error, 'Block không tồn tại: blockId=2 blockName="b2"')
    pass('block thật sự không có trong DB: câu khác, không bị coi là lỗi mạng')
  } finally { console.warn = warn }
}

async function main() {
  await catalogPart(process.argv[2])
  await enginePart()
  console.log(`V689: ${checks} nhóm đạt`)
}
main().catch(error => { console.error(error); process.exit(1) })
