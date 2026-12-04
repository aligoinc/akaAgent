#!/usr/bin/env node
// V717 (chỉ mục cho claim engine v2): kiểm trên PostgreSQL 17 CỤC BỘ dùng một lần (không chạm DB thật, không mạng).
//   1. Dựng 3 bảng auto_campaign_input_data / auto_campaign_details / auto_engine_target_runs đúng cột + đủ chỉ mục production (đọc chỉ đọc
//      04/12/2026, scripts/fixtures/engine-claim-cost/live-20261204.json), dữ liệu sinh theo phân bố production (data "chờ xử lý" ~45%,
//      chiến dịch đông tới 12.000 data chờ, tài khoản lịch sử lệch tới 60.000 dòng, có dòng is_delete = true trong khung giờ).
//   2. Hai câu thử là NGUYÊN VĂN 2 câu của thân claim production (md5 8d45e070…): chọn data đầu hàng đợi (dòng 460–466) và đếm hạn mức
//      theo khung giờ (dòng 597–607), chạy trong hàm plpgsql cùng tên biến / kiểu như claim (kế hoạch theo tham số như production).
//   3. Trước V717: ghi kết quả của ma trận tham số, kế hoạch và số khối (auto_explain lồng trong hàm) ở cả custom plan và generic plan.
//   4. Apply p1 + p2 bằng psql như trên production: kết quả giống hệt, cả hai câu đi chỉ mục mới ở cả hai loại kế hoạch, số khối giảm.
//   5. Chạy lại bị chặn (đã có chỉ mục / sổ migration); bản gỡ bỏ sạch, kết quả vẫn giống; apply lại sau khi gỡ.
// Chạy: LC_ALL=C node scripts/engine-claim-cost/v717-smoke.cjs   (PostgreSQL 17 Homebrew; module pg của akaAgentChatApi qua CHAT_REPO)
//   V717_SCALE=0.3 để dữ liệu nhỏ hơn (~2 phút). Mặc định 1: ~1,2 triệu data, ~1,3 triệu dòng lịch sử, ~0,8 triệu lượt (~12 phút trên M-series).
'use strict'
const assert = require('node:assert/strict')
const crypto = require('node:crypto')
const fs = require('node:fs')
const path = require('node:path')
const { spawnSync } = require('node:child_process')
const { ROOT, startCluster } = require('../fixtures/campaign-outcome-engine/pg-fixture.cjs')

const PORT = Number(process.env.V717_TEST_PORT || 55717)
const SCALE = Number(process.env.V717_SCALE || 1)
const BIN = process.env.PG17_BIN || ['/opt/homebrew/opt/postgresql@17/bin', '/usr/lib/postgresql/17/bin'].find(d => fs.existsSync(path.join(d, 'psql')))
const FIX = JSON.parse(fs.readFileSync(path.join(ROOT, 'scripts/fixtures/engine-claim-cost/live-20261204.json'), 'utf8'))
const M = name => path.join(ROOT, 'migrations', `${name}.sql`)
const P1 = 'migration_v717_engine_claim_cost_p1_details_window_index'
const P2 = 'migration_v717_engine_claim_cost_p2_input_pending_head_index'
const IDX1 = 'idx_campaign_details_account_action_created_v717'
const IDX2 = 'idx_campaign_input_data_pending_head_v717'
const md5 = s => crypto.createHash('md5').update(s, 'utf8').digest('hex')
let checks = 0
const pass = label => { checks++; console.log('PASS', label) }

// ---- Hai câu nguyên văn của claim production ----------------------------------------------------------------------------------
const CLAIM = FIX.functions['public.aka_agent_engine_claim_target_v1(jsonb)']
assert.equal(md5(CLAIM.def), '8d45e070990c03a5a98884f5660a19e6', 'fixture claim = bản production 04/12 (md5 pg_get_functiondef)')
const LINES = CLAIM.def.split('\n')
const lines = (a, b) => LINES.slice(a - 1, b).join('\n')
const HEAD_SQL = lines(460, 466)
const WIN_SQL = lines(597, 607)
assert.ok(HEAD_SQL.trimStart().startsWith('SELECT d.* INTO t FROM public.auto_campaign_input_data d') && HEAD_SQL.includes('ORDER BY d.id + 0 LIMIT 1 FOR UPDATE SKIP LOCKED;'), 'dòng 460–466 là câu chọn data đầu hàng đợi')
assert.ok(WIN_SQL.trimStart().startsWith('SELECT count(*), min(x.at) INTO v_used, v_oldest FROM (') && WIN_SQL.trimEnd().endsWith(') x;'), 'dòng 597–607 là câu đếm hạn mức theo khung giờ')

function psql(file) {
  return spawnSync(path.join(BIN, 'psql'), ['-h', cluster.temp, '-p', String(PORT), '-U', 'postgres', '-d', 'postgres', '-X', '-q',
    '-v', 'ON_ERROR_STOP=1', '-f', file], { encoding: 'utf8', env: { ...process.env, LC_ALL: 'C', PGCLIENTENCODING: 'UTF8' } })
}

let cluster
async function main() {
  cluster = startCluster({ port: PORT, label: 'aka-v717-', timeoutMs: 1_800_000 })
  const db = await cluster.connect()
  try {
    await schema(db)
    pass(`dựng 3 bảng đúng cột production + ${await db.query(`SELECT count(*)::int n FROM pg_indexes WHERE schemaname = 'public'`).then(r => r.rows[0].n)} chỉ mục production`)
    const t0 = Date.now()
    await seed(db)
    const sizes = (await db.query(`SELECT (SELECT count(*) FROM auto_campaign_input_data)::int AS data,
      (SELECT count(*) FROM auto_campaign_input_data WHERE status = 'chờ xử lý')::int AS pending,
      (SELECT count(*) FROM auto_campaign_details)::int AS details, (SELECT count(*) FROM auto_engine_target_runs)::int AS runs`)).rows[0]
    pass(`sinh dữ liệu ${JSON.stringify(sizes)} trong ${Math.round((Date.now() - t0) / 1000)} giây`)
    await functions(db)

    const matrix = await buildMatrix(db)
    pass(`ma trận: ${matrix.head.length} lần chọn data đầu hàng đợi, ${matrix.win.length} lần đếm khung giờ`)

    const before = await runPhase(db, matrix, 'trước V717')
    assert.ok(before.plans.head.auto.every(p => p.nodes.includes('Sort')), 'trước V717 câu chọn data đọc hết data chờ rồi sắp')
    assert.ok(before.plans.win.auto.some(p => p.indexes.includes('idx_campaign_details_rate_limit')), 'trước V717 câu đếm đi idx_campaign_details_rate_limit như production')
    pass('trước V717: câu đếm đi idx_campaign_details_rate_limit, câu chọn data đọc hết data chờ rồi sắp (như production)')

    // ---- apply p1 + p2 như production (psql, từng câu một giao dịch) ----------------------------------------------------------
    for (const name of [P1, P2]) {
      const r = psql(M(name))
      assert.equal(r.status, 0, `${name}: ${r.stderr}`)
    }
    const defs = (await db.query(`SELECT c.relname, pg_get_indexdef(x.indexrelid) def, x.indisvalid FROM pg_index x JOIN pg_class c ON c.oid = x.indexrelid
      WHERE c.relname IN ($1, $2) ORDER BY 1`, [IDX1, IDX2])).rows
    assert.equal(defs.length, 2); assert.ok(defs.every(d => d.indisvalid))
    pass(`apply p1 + p2 bằng psql đạt postflight: ${defs.map(d => d.def).join(' | ')}`)

    const after = await runPhase(db, matrix, 'sau V717')
    assert.deepEqual(after.results, before.results, 'kết quả mọi lần gọi giống hệt trước V717')
    pass(`kết quả ${before.results.head.length + before.results.win.length} lần gọi giống hệt trước V717 (cùng data được chọn, cùng số lượt / mốc cũ nhất)`)
    // Câu đếm: mọi loại kế hoạch đi chỉ mục mới. Câu chọn data: phiên mới ở chế độ mặc định (auto) và custom plan đi chỉ mục mới, không còn
    // bước sắp; generic plan ép buộc vẫn đi đường cũ (planner ước "1 dòng đủ điều kiện" nên coi sắp là rẻ), nhưng ở chế độ auto plpgsql không
    // bao giờ chọn generic vì custom plan có chỉ mục mới rẻ hơn (kiểm ở ca "phiên cũ" bên dưới cho phiên đã chuyển generic trước V717).
    for (const mode of ['auto', 'custom', 'generic']) {
      assert.ok(after.plans.win[mode].every(p => p.indexes.includes(IDX1)), `câu đếm (${mode}) đi ${IDX1}: ${JSON.stringify(after.plans.win[mode].slice(0, 2))}`)
    }
    for (const mode of ['auto', 'custom']) {
      assert.ok(after.plans.head[mode].every(p => p.indexes.includes(IDX2) && !p.nodes.includes('Sort')), `câu chọn data (${mode}) đi ${IDX2}, không sắp: ${JSON.stringify(after.plans.head[mode].filter(p => !p.indexes.includes(IDX2)).slice(0, 2))}`)
    }
    assert.ok(after.plans.head.generic.every(p => !p.indexes.includes(IDX2) && p.nodes.includes('Sort')), 'generic plan ép buộc của câu chọn data vẫn là đường cũ (đúng như đã đo)')
    pass('sau V717: câu đếm đi chỉ mục mới ở cả 3 chế độ; câu chọn data đi chỉ mục mới, không còn bước sắp ở chế độ mặc định và custom plan (generic plan ép buộc vẫn đường cũ)')
    const cmp = (label, b, a) => {
      console.log(`     ${label}: khối / lần trước ${b.avg.toFixed(1)} (p90 ${b.p90}, max ${b.max}) → sau ${a.avg.toFixed(1)} (p90 ${a.p90}, max ${a.max})`)
      assert.ok(a.avg < b.avg, `${label} giảm số khối`)
    }
    cmp('chọn data đầu hàng đợi', before.blocks.head, after.blocks.head)
    cmp('đếm hạn mức khung giờ', before.blocks.win, after.blocks.win)
    assert.ok(after.blocks.head.max <= 120, `chọn data: lần đắt nhất sau V717 ${after.blocks.head.max} khối`)
    assert.ok(after.blocks.win.p90 * 3 < before.blocks.win.p90, 'đếm khung giờ: p90 giảm hơn 3 lần')
    pass('số khối mỗi lần gọi (chế độ mặc định) giảm (chi tiết ở dòng trên)')

    // ---- Phiên cũ: đã chuyển generic plan TRƯỚC khi có chỉ mục thì giữ đường cũ tới khi mở phiên mới --------------------------------
    // (plancache giữ số liệu custom / generic cũ qua lần làm mới kế hoạch). Production: PostgREST mở lại mọi kết nối sau tối đa 30 phút
    // (db-pool-max-lifetime 1800 giây), nên Desktop / App Server dùng chỉ mục mới chậm nhất 30 phút sau khi dựng; kết nối ChatApi theo pg.Pool.
    {
      const r0 = psql(M('rollback_v717_engine_claim_cost_p2_input_pending_head_index')); assert.equal(r0.status, 0, r0.stderr)
      const big = matrix.head.filter(p => p[3].length === 0).slice(0, 40)
      const old = await cluster.connect()
      try {
        for (const p of big) await old.query(`SELECT public.v717_head($1, $2, $3, $4)`, p)
        const r1 = psql(M(P2)); assert.equal(r1.status, 0, r1.stderr)
        const stale = (await capturePlans(old, 'phien-cu', async () => { for (const p of big) await old.query(`SELECT public.v717_head($1, $2, $3, $4)`, p) }))
          .filter(x => x.text.includes('FROM public.auto_campaign_input_data d'))
        const fresh = await cluster.connect()
        let renewed
        try {
          renewed = (await capturePlans(fresh, 'phien-moi', async () => { for (const p of big) await fresh.query(`SELECT public.v717_head($1, $2, $3, $4)`, p) }))
            .filter(x => x.text.includes('FROM public.auto_campaign_input_data d'))
        } finally { await fresh.end() }
        const staleOld = stale.filter(x => !x.indexes.includes(IDX2)).length
        console.log(`     phiên đã chạy 40 lần trước khi có chỉ mục: ${staleOld}/${stale.length} lần sau đó vẫn đi đường cũ; phiên mới: ${renewed.filter(x => x.indexes.includes(IDX2)).length}/${renewed.length} lần đi chỉ mục mới`)
        assert.ok(staleOld > 0, 'tái hiện được phiên cũ giữ generic plan')
        assert.ok(renewed.every(x => x.indexes.includes(IDX2)))
        // Cách của p3: ALTER FUNCTION giữ nguyên chi phí ghi lại dòng pg_proc → phiên cũ biên dịch lại hàm ở lần gọi kế tiếp.
        await db.query(`ALTER FUNCTION public.v717_head(bigint, timestamptz, uuid, bigint[]) COST 100`)
        const touched = (await capturePlans(old, 'phien-cu-sau-cham', async () => { for (const p of big) await old.query(`SELECT public.v717_head($1, $2, $3, $4)`, p) }))
          .filter(x => x.text.includes('FROM public.auto_campaign_input_data d'))
        console.log(`     cùng phiên cũ sau ALTER FUNCTION … COST 100 (cách của p3): ${touched.filter(x => x.indexes.includes(IDX2)).length}/${touched.length} lần đi chỉ mục mới`)
        assert.ok(touched.length === big.length && touched.every(x => x.indexes.includes(IDX2)))
      } finally { await old.end() }
      pass('phiên mở sau khi dựng chỉ mục luôn đi chỉ mục mới; phiên cũ đã chuyển generic giữ đường cũ cho tới khi hàm được ghi lại (p3) hoặc mở lại kết nối')
    }

    // ---- chạy lại / sổ migration / gỡ / apply lại ---------------------------------------------------------------------------
    for (const name of [P1, P2]) {
      const r = psql(M(name))
      assert.notEqual(r.status, 0); assert.match(r.stderr, /đã có public\.idx_/)
    }
    pass('chạy lại p1 / p2 khi đã có chỉ mục bị chặn trước lệnh CREATE')
    await db.query(`CREATE SCHEMA supabase_migrations; CREATE TABLE supabase_migrations.schema_migrations (version text PRIMARY KEY, statements text[], name text)`)
    for (const [i, name] of [[1, P1], [2, P2]].map(x => x)) {
      await db.query(`INSERT INTO supabase_migrations.schema_migrations VALUES ($1, ARRAY['x'], $2)`, [`2026120400000${i}`, name])
      const r = psql(M(name))
      assert.notEqual(r.status, 0); assert.match(r.stderr, /đã có trong sổ migration/)
    }
    pass('sổ migration chặn chạy lại p1 / p2')
    for (const name of ['rollback_v717_engine_claim_cost_p2_input_pending_head_index', 'rollback_v717_engine_claim_cost_p1_details_window_index']) {
      const r = psql(M(name)); assert.equal(r.status, 0, r.stderr)
    }
    assert.equal((await db.query(`SELECT count(*)::int n FROM pg_class WHERE relname IN ($1, $2)`, [IDX1, IDX2])).rows[0].n, 0)
    const back = await runPhase(db, matrix, 'sau khi gỡ', { plans: false })
    assert.deepEqual(back.results, before.results)
    pass('bản gỡ bỏ sạch 2 chỉ mục (chạy lại bản gỡ vẫn đạt), kết quả vẫn giống hệt')
    for (const name of ['rollback_v717_engine_claim_cost_p2_input_pending_head_index', 'rollback_v717_engine_claim_cost_p1_details_window_index']) {
      const r = psql(M(name)); assert.equal(r.status, 0, r.stderr)
    }
    await db.query(`DELETE FROM supabase_migrations.schema_migrations`)
    // ---- p3: chạm claim (ALTER FUNCTION … COST 100) trên bản claim nguyên văn production -------------------------------------------
    {
      const P3 = 'migration_v717_engine_claim_cost_p3_claim_plan_refresh'
      const q = sql => db.query(sql).then(r => r.rows[0])
      const before3 = await q(`SELECT md5(pg_get_functiondef(p.oid)) m, p.xmin::text x, p.proacl::text acl FROM pg_proc p WHERE p.oid = 'public.aka_agent_engine_claim_target_v1(jsonb)'::regprocedure`)
      assert.equal(before3.m, '8d45e070990c03a5a98884f5660a19e6')
      // Lúc này hai chỉ mục đã gỡ (bước trên) và sổ trống.
      await db.query(`INSERT INTO supabase_migrations.schema_migrations VALUES ('20261204000003', ARRAY['x'], $1)`, [P3])
      let r = psql(M(P3)); assert.notEqual(r.status, 0); assert.match(r.stderr, /đã có trong sổ migration/)
      await db.query(`DELETE FROM supabase_migrations.schema_migrations`)
      r = psql(M(P3)); assert.notEqual(r.status, 0); assert.match(r.stderr, /apply p2 trước/)
      r = psql(M(P2)); assert.equal(r.status, 0, r.stderr)
      r = psql(M(P3)); assert.equal(r.status, 0, r.stderr)
      const after3 = await q(`SELECT md5(pg_get_functiondef(p.oid)) m, p.xmin::text x, p.proacl::text acl FROM pg_proc p WHERE p.oid = 'public.aka_agent_engine_claim_target_v1(jsonb)'::regprocedure`)
      assert.equal(after3.m, before3.m); assert.equal(after3.acl, before3.acl); assert.notEqual(after3.x, before3.x)
      r = psql(M('rollback_v717_engine_claim_cost_p3_claim_plan_refresh')); assert.equal(r.status, 0, r.stderr)
      // Thân claim khác bản đọc 04/12 → dừng.
      await db.query(`SET check_function_bodies = off`)
      await db.query(FIX.functions['public.aka_agent_engine_claim_target_v1(jsonb)'].def.replace('-- V666:', '-- V666 (khác):'))
      r = psql(M(P3)); assert.notEqual(r.status, 0); assert.match(r.stderr, /không còn là bản đọc 04\/12/)
      await db.query(FIX.functions['public.aka_agent_engine_claim_target_v1(jsonb)'].def)
      await db.query(`RESET check_function_bodies`)
      r = psql(M('rollback_v717_engine_claim_cost_p2_input_pending_head_index')); assert.equal(r.status, 0, r.stderr)
      pass('p3 trên claim nguyên văn production: chặn khi sổ đã có / chưa có p2 / thân claim khác; apply giữ nguyên thân (md5 8d45e070…), quyền, chỉ ghi lại dòng pg_proc; bản gỡ chạy được')
    }
    // Chỉ mục INVALID do lần dựng bị ngắt: tạo một bản INVALID giả (đánh dấu indisvalid = false) → chạy lại bị chặn, gỡ rồi chạy lại được.
    await db.query(`CREATE INDEX ${IDX2} ON public.auto_campaign_input_data (campaign_id, (id + 0)) WHERE status = 'chờ xử lý' AND COALESCE(is_delete, false) = false`)
    await db.query(`UPDATE pg_index SET indisvalid = false WHERE indexrelid = '${IDX2}'::regclass`)
    let r = psql(M(P2)); assert.notEqual(r.status, 0); assert.match(r.stderr, /INVALID/)
    r = psql(M('rollback_v717_engine_claim_cost_p2_input_pending_head_index')); assert.equal(r.status, 0, r.stderr)
    for (const name of [P1, P2]) { r = psql(M(name)); assert.equal(r.status, 0, `${name}: ${r.stderr}`) }
    pass('chỉ mục INVALID (lần dựng bị ngắt) bị chặn, gỡ rồi apply lại p1 + p2 đạt')
    console.log(`XONG: ${checks} nhóm đạt`)
  } finally {
    await db.end().catch(() => {})
    if (process.env.V717_KEEP) { console.log(`GIỮ CỤM: psql -h ${cluster.temp} -p ${PORT} -U postgres`); await new Promise(r => setTimeout(r, Number(process.env.V717_KEEP) * 1000)) }
    cluster.stop()
  }
}

// ---- Lược đồ ------------------------------------------------------------------------------------------------------------------
async function schema(db) {
  const tables = ['auto_campaign_input_data', 'auto_campaign_details', 'auto_engine_target_runs']
  for (const t of tables) {
    const cols = FIX.columns.filter(c => c.t === t).sort((a, b) => a.pos - b.pos)
    const defs = cols.map(c => {
      let d = c.def
      if (d && /^nextval\(/.test(d)) return `"${c.n}" bigserial`
      return `"${c.n}" ${c.ty}` + (c.nn ? ' NOT NULL' : '') + (d ? ` DEFAULT ${d}` : '')
    })
    await db.query(`CREATE TABLE public.${t} (${defs.join(', ')})`)
  }
  // normalize_phone của production không nằm trong fixture: chỉ mục md5(normalize_phone(phone)) (chống gửi lặp) bỏ qua, không liên quan 2 câu thử.
  const skipped = []
  for (const i of FIX.indexes) {
    try { await db.query(i.def) } catch (e) { skipped.push(`${i.name}: ${e.message}`) }
  }
  assert.deepEqual(skipped.map(s => s.split(':')[0]), ['idx_campaign_input_cooldown_phone'], `chỉ bỏ qua chỉ mục cần normalize_phone: ${skipped}`)
  await db.query(`ALTER TABLE public.auto_campaign_input_data ADD PRIMARY KEY USING INDEX auto_campaign_input_data_pkey`)
  await db.query(`ALTER TABLE public.auto_campaign_details ADD PRIMARY KEY USING INDEX auto_campaign_details_pkey`)
  await db.query(`ALTER TABLE public.auto_engine_target_runs ADD PRIMARY KEY USING INDEX auto_engine_target_runs_pkey`)
  // Bản claim nguyên văn production (chỉ để kiểm p3 trên đúng md5 / quyền; không gọi): roles + quyền như production.
  await db.query(`CREATE ROLE service_role NOLOGIN; CREATE ROLE aka_agent_chat_api NOLOGIN; CREATE ROLE aka_agent_desktop NOLOGIN`)
  await db.query(`SET check_function_bodies = off`)
  await db.query(CLAIM.def)
  await db.query(`RESET check_function_bodies`)
  await db.query(`REVOKE ALL ON FUNCTION public.aka_agent_engine_claim_target_v1(jsonb) FROM PUBLIC;
    GRANT EXECUTE ON FUNCTION public.aka_agent_engine_claim_target_v1(jsonb) TO service_role, aka_agent_chat_api, aka_agent_desktop`)
  const m = (await db.query(`SELECT md5(pg_get_functiondef(p.oid)) m, p.proacl::text acl FROM pg_proc p WHERE p.oid = 'public.aka_agent_engine_claim_target_v1(jsonb)'::regprocedure`)).rows[0]
  assert.equal(m.m, '8d45e070990c03a5a98884f5660a19e6', 'claim cục bộ = md5 production')
  assert.equal(m.acl, '{postgres=X/postgres,service_role=X/postgres,aka_agent_chat_api=X/postgres,aka_agent_desktop=X/postgres}')
}

// ---- Dữ liệu ------------------------------------------------------------------------------------------------------------------
async function seed(db) {
  const S = SCALE
  await db.query(`SELECT setseed(0.717)`)
  // Chiến dịch: 2.600 cỡ thường (lệch: phần lớn 50–1.500 data), 60 chiến dịch đông 4.000–14.000 data; data mỗi chiến dịch nạp liền một khối
  // id (như nạp lô trên production, tương quan campaign_id ~ id 0,94). Trong mỗi chiến dịch, phần đầu đã chạy ("hoàn thành" / "tạm dừng"),
  // phần sau "chờ xử lý"; 15% chiến dịch chưa chạy (toàn bộ chờ); 4% data chờ có lịch tương lai; 0,17% đã xoá.
  await db.query(`CREATE TEMP TABLE camp AS
    SELECT c AS campaign_id,
           CASE WHEN c <= ${Math.round(60 * S)} THEN 4000 + (random() * 10000)::int ELSE (50 + exp(random() * 7.3))::int END AS n,
           CASE WHEN random() < 0.15 THEN 0.0 ELSE random() END AS done_frac
      FROM generate_series(1, ${Math.round(2660 * S)}) c ORDER BY random()`)
  await db.query(`INSERT INTO public.auto_campaign_input_data (campaign_id, phone, uid, status, schedule, is_delete, created_at, name)
    SELECT c.campaign_id, '09' || lpad((random() * 99999999)::int::text, 8, '0'), NULL,
           CASE WHEN g <= c.n * c.done_frac THEN (CASE WHEN random() < 0.98 THEN 'hoàn thành' ELSE 'tạm dừng' END) ELSE 'chờ xử lý' END,
           CASE WHEN g > c.n * c.done_frac AND random() < 0.04 THEN now() + interval '2 hours' WHEN random() < 0.1 THEN now() - interval '3 days' END,
           random() < 0.0017, now() - interval '20 days', 'Khách ' || g
      FROM camp c, generate_series(1, c.n) g ORDER BY c.campaign_id, g`)
  // Lượt: mỗi data đã chạy có một lượt đã đóng của một lease cũ. 300 chiến dịch đang có lease: một số data chờ đã thử trong lease này (về
  // hàng đợi), nằm rải ở đầu hàng đợi.
  await db.query(`INSERT INTO public.auto_engine_target_runs (input_data_id, campaign_id, account_id, lease_token, runner_id, runtime_target, started_at, completed_at, final_target_status)
    SELECT d.id, d.campaign_id, 1 + d.campaign_id % 900, md5(d.campaign_id::text || '-' || (d.id / 200)::text)::uuid, 'r', 'fly', now() - interval '5 days', now() - interval '5 days', d.status
      FROM public.auto_campaign_input_data d WHERE d.status <> 'chờ xử lý'`)
  await db.query(`CREATE TABLE public.v717_leases AS
    SELECT campaign_id, md5('live-' || campaign_id)::uuid AS lease_token, (random() < 0.5) AS has_tried
      FROM (SELECT DISTINCT campaign_id FROM public.auto_campaign_input_data WHERE status = 'chờ xử lý') x ORDER BY random() LIMIT ${Math.round(300 * S)}`)
  await db.query(`INSERT INTO public.auto_engine_target_runs (input_data_id, campaign_id, account_id, lease_token, runner_id, runtime_target, started_at, completed_at, final_target_status)
    SELECT d.id, d.campaign_id, 1 + d.campaign_id % 900, l.lease_token, 'r', 'fly', now() - interval '10 minutes', now() - interval '9 minutes', 'chờ xử lý'
      FROM public.v717_leases l
      JOIN LATERAL (SELECT id, campaign_id FROM public.auto_campaign_input_data d WHERE d.campaign_id = l.campaign_id AND d.status = 'chờ xử lý'
                     ORDER BY d.id LIMIT (1 + random() * 25)::int) d ON true
     WHERE l.has_tried`)
  // Lịch sử: 900 tài khoản, số dòng lệch (Pareto: phần lớn 300–3.000, 15 tài khoản 25.000–60.000), rải 120 ngày, dày hơn gần đây; mã thao
  // tác / trạng thái / counts_toward_limit theo tỉ lệ production (pg_stats 04/12); 0,3% is_delete = true (cả trong khung giờ) để kiểm câu
  // đếm vẫn tính cả dòng đã xoá như production.
  await db.query(`CREATE TEMP TABLE acct AS SELECT a AS account_id,
      CASE WHEN a <= ${Math.round(15 * S)} THEN 25000 + (random() * 35000)::int ELSE (300 + exp(random() * 8))::int END AS n
      FROM generate_series(1, ${Math.round(900 * S)}) a`)
  await db.query(`INSERT INTO public.auto_campaign_details (input_data_id, campaign_id, account_id, action_name, action_code, status, is_delete, created_at, counts_toward_limit)
    SELECT NULL, 1 + (random() * 2600)::int, a.account_id, k.name, k.code,
           CASE WHEN r2 < 0.82 THEN 'thành công' WHEN r2 < 0.905 THEN 'thất bại' WHEN r2 < 0.988 THEN 'không tồn tại' ELSE 'bỏ qua' END,
           random() < 0.003,
           now() - make_interval(secs => (power(random(), 2.2) * 120 * 86400)),
           CASE WHEN r3 < 0.673 THEN true WHEN r3 < 0.944 THEN false END
      FROM acct a, generate_series(1, a.n) g,
           LATERAL (SELECT random() AS r1, random() AS r2, random() AS r3 WHERE g IS NOT NULL OFFSET 0) r,
           LATERAL (SELECT * FROM (VALUES (0.30, 'zalo_find_phone_user', 'Tìm SĐT'), (0.56, 'zalo_message_stranger', 'Nhắn tin người lạ'),
                                          (0.72, 'zalo_change_alias', 'Đổi tên Zalo'), (0.78, 'fb_post_group', 'Đăng bài group'),
                                          (0.84, 'zalo_add_friend', 'Kết bạn'), (0.88, 'zalo_tag_contact', 'Gắn tag Zalo'),
                                          (0.92, 'zalo_message_friend', 'Nhắn tin bạn bè'), (0.95, 'zalo_message_group', 'Nhắn tin group'),
                                          (1.01, 'fb_message_page_inbox_customer', 'Nhắn tin khách inbox page')) v(p, code, name)
                     WHERE r.r1 < v.p ORDER BY v.p LIMIT 1) k
     ORDER BY 8`)
  await db.query(`VACUUM ANALYZE public.auto_campaign_input_data, public.auto_campaign_details, public.auto_engine_target_runs`)
}

// ---- Hàm thử: nguyên văn 2 câu của claim, cùng tên biến / kiểu như claim -------------------------------------------------------
async function functions(db) {
  await db.query(`CREATE FUNCTION public.v717_head(p_campaign_id bigint, p_now timestamptz, p_token uuid, p_skip bigint[]) RETURNS bigint
    LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $f$
DECLARE
  v_campaign_id bigint := p_campaign_id; v_now timestamptz := p_now; v_token uuid := p_token; v_cd_skip bigint[] := p_skip;
  v_only_ids bigint[]; t public.auto_campaign_input_data%ROWTYPE;
BEGIN
${HEAD_SQL}
  RETURN t.id;
END $f$`)
  await db.query(`CREATE FUNCTION public.v717_win(p_account_id bigint, p_code text, p_now timestamptz, p_minutes numeric) RETURNS text
    LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $f$
DECLARE
  v_account_id bigint := p_account_id; v_code text := p_code; v_now timestamptz := p_now; v_window_minutes numeric := p_minutes;
  v_used integer; v_oldest timestamptz;
BEGIN
${WIN_SQL}
  RETURN v_used || '|' || coalesce(v_oldest::text, '-');
END $f$`)
}

async function buildMatrix(db) {
  const now = (await db.query(`SELECT now() + interval '1 minute' AS t`)).rows[0].t.toISOString()
  // Mọi chiến dịch có lease (có / không data đã thử) + 120 chiến dịch không lease; kèm danh sách bỏ qua như vòng chống gửi lặp (3 id đầu).
  const head = []
  const camps = (await db.query(`SELECT l.campaign_id, l.lease_token::text tok FROM public.v717_leases l
     UNION ALL (SELECT DISTINCT campaign_id, md5(random()::text)::uuid::text FROM public.auto_campaign_input_data WHERE status = 'chờ xử lý' LIMIT 120)`)).rows
  for (const c of camps) {
    head.push([c.campaign_id, now, c.tok, []])
    const first = (await db.query(`SELECT array_agg(id) a FROM (SELECT id FROM public.auto_campaign_input_data WHERE campaign_id = $1 AND status = 'chờ xử lý' ORDER BY id LIMIT 3) x`, [c.campaign_id])).rows[0].a || []
    if (first.length) head.push([c.campaign_id, now, c.tok, first.map(Number)])
  }
  const win = []
  const accts = (await db.query(`SELECT account_id FROM (SELECT DISTINCT account_id FROM public.auto_campaign_details) x ORDER BY account_id LIMIT 150`)).rows
  for (const a of accts) for (const code of ['zalo_message_stranger', 'zalo_find_phone_user', 'zalo_add_friend']) for (const mins of [65, 60, 1440]) {
    win.push([a.account_id, code, now, mins])
  }
  return { head, win }
}

// Chạy cả ma trận 3 lượt: auto (6 lần mỗi tham số đầu để plpgsql chuyển sang generic plan nếu rẻ hơn), force_custom_plan, force_generic_plan.
// Kế hoạch + số khối lấy từ auto_explain (log_nested_statements) trong log của cụm.
async function runPhase(db, matrix, label, { plans = true } = {}) {
  const out = { results: { head: [], win: [] }, plans: { head: {}, win: {} }, blocks: {} }
  const c0 = await cluster.connect()
  try {
    for (const p of matrix.head) out.results.head.push((await c0.query(`SELECT public.v717_head($1, $2, $3, $4) r`, p)).rows[0].r)
    for (const p of matrix.win) out.results.win.push((await c0.query(`SELECT public.v717_win($1, $2, $3, $4) r`, p)).rows[0].r)
  } finally { await c0.end() }
  if (!plans) return out
  // auto = như một phiên PostgREST / ChatApi mới mở (plan_cache_mode mặc định: 5 lần đầu custom plan, sau đó plpgsql tự chọn generic nếu
  // rẻ hơn trung bình custom); custom / generic = ép từng loại để thấy cả hai đường.
  for (const mode of ['auto', 'custom', 'generic']) {
    const c = await cluster.connect()
    try {
      if (mode !== 'auto') await c.query(`SET plan_cache_mode = force_${mode}_plan`)
      const plansLogged = await capturePlans(c, `${label}-${mode}`, async () => {
        for (const p of matrix.head) await c.query(`SELECT public.v717_head($1, $2, $3, $4)`, p)
        for (const p of matrix.win) await c.query(`SELECT public.v717_win($1, $2, $3, $4)`, p)
      })
      out.plans.head[mode] = plansLogged.filter(x => x.text.includes('FROM public.auto_campaign_input_data d'))
      out.plans.win[mode] = plansLogged.filter(x => x.text.includes('FROM public.auto_campaign_details d'))
      assert.equal(out.plans.head[mode].length, matrix.head.length, `${label} ${mode}: đủ kế hoạch câu chọn data`)
      assert.equal(out.plans.win[mode].length, matrix.win.length, `${label} ${mode}: đủ kế hoạch câu đếm`)
    } finally { await c.end() }
  }
  const stat = arr => { const v = arr.map(x => x.blocks).sort((a, b) => a - b); return { avg: v.reduce((s, x) => s + x, 0) / v.length, p90: v[Math.floor(v.length * 0.9)], max: v[v.length - 1] } }
  out.blocks.head = stat(out.plans.head.auto)
  out.blocks.win = stat(out.plans.win.auto)
  const used = (k, m) => [...new Set(out.plans[k][m].flatMap(x => x.indexes))].join(', ')
  for (const m of ['auto', 'custom', 'generic']) console.log(`  ${label} [${m}]: câu chọn data đi {${used('head', m)}}; câu đếm đi {${used('win', m)}}`)
  return out
}

// Bật auto_explain lồng trong hàm cho phiên c, chạy fn, rồi đọc đúng đoạn log giữa hai dấu RAISE LOG (log có thể ghi trễ hơn kết quả câu).
async function capturePlans(c, label, fn) {
  const logFile = path.join(cluster.temp, 'pg.log')
  await c.query(`LOAD 'auto_explain'`)
  await c.query(`SET auto_explain.log_min_duration = 0; SET auto_explain.log_analyze = on; SET auto_explain.log_buffers = on;
    SET auto_explain.log_timing = off; SET auto_explain.log_format = json; SET auto_explain.log_nested_statements = on`)
  const tag = `v717-${label.replace(/\W+/g, '_')}-${Date.now()}`
  await c.query(`DO $m$ BEGIN RAISE LOG '%', '${tag}-start'; END $m$`)
  await fn()
  await c.query(`DO $m$ BEGIN RAISE LOG '%', '${tag}-end'; END $m$`)
  let seg = ''
  for (let i = 0; i < 100 && !seg; i++) {
    const all = fs.readFileSync(logFile, 'utf8')
    const a = all.indexOf(`${tag}-start`), b = all.indexOf(`${tag}-end`)
    if (a >= 0 && b > a) seg = all.slice(a, b); else await new Promise(r => setTimeout(r, 100))
  }
  assert.ok(seg, `${label}: không thấy dấu log`)
  if (process.env.V717_DEBUG_DIR) fs.writeFileSync(path.join(process.env.V717_DEBUG_DIR, `${label.replace(/\W+/g, '_')}.log`), seg)
  return parseAutoExplain(seg)
}

function parseAutoExplain(text) {
  // Mỗi bản ghi log bắt đầu bằng mốc giờ (log_line_prefix mặc định '%m [%p] '); kế hoạch JSON nằm sau "plan:", mỗi dòng thụt một tab.
  const res = []
  for (const rec of text.split(/\n(?=\d{4}-\d\d-\d\d \d\d:\d\d:\d\d)/)) {
    const k = rec.indexOf('plan:')
    if (k < 0) continue
    let j
    try { j = JSON.parse(rec.slice(k + 5).split('\n').map(l => l.replace(/^\t/, '')).join('\n')) } catch { continue }
    const nodes = [], indexes = []
    const walk = n => { nodes.push(n['Node Type']); if (n['Index Name']) indexes.push(n['Index Name']); (n.Plans || []).forEach(walk) }
    walk(j.Plan)
    res.push({ text: j['Query Text'] || '', nodes, indexes, blocks: (j.Plan['Shared Hit Blocks'] || 0) + (j.Plan['Shared Read Blocks'] || 0) })
  }
  // plpgsql bỏ phần INTO khỏi câu khi chạy, nên nhận câu theo bảng + đoạn đặc trưng; bỏ dòng log của câu gọi hàm ngoài cùng.
  return res.filter(x => (x.text.includes('FROM public.auto_campaign_input_data d') && x.text.includes('ORDER BY d.id + 0'))
    || (x.text.includes('FROM public.auto_campaign_details d') && x.text.includes('jsonb_array_elements(rr.marks)')))
}

main().catch(e => { console.error(e); try { cluster && cluster.stop() } catch {} process.exit(1) })
