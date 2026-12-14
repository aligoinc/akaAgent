#!/usr/bin/env node
// Kiểm V756 (nguồn data của "Tìm kiếm data bằng search", block engine 2904 / 2905 / 2910), không chạm DB thật:
//   CHAT_REPO=<akaAgentChatApi> LC_ALL=C node scripts/find-data-sources/v756-smoke.cjs
// 1. Bộ sinh: migration / bản gỡ khớp file.
// 2. PostgreSQL 17 cục bộ, bảng tối thiểu nạp từ bản đọc production (block 2904 / 2905 / 2910, bộ cũ 2718 / 2719 / 2724, workflow 319):
//    migration chạy được, block đúng bản mới, bộ cũ / workflow không đổi, không chạy lại được; bản gỡ trả đúng như cũ, apply lại được;
//    sổ đã có V756 / block đã sửa / bộ cũ đã đổi / workflow không còn dùng block / có dòng danh mục bước thì từ chối, không đổi gì;
//    bản gỡ từ chối khi block đã bị sửa sau V756.
'use strict'
const assert = require('node:assert/strict')
const path = require('node:path')
const { execFileSync } = require('node:child_process')

const ROOT = path.resolve(__dirname, '../..')
const V = require('../build-v756-sql.cjs')
let passed = 0
let failed = 0
async function check(name, fn) {
  try { await fn(); passed++; console.log(`PASS ${name}`) } catch (error) { failed++; console.log(`FAIL ${name}: ${error.stack || error.message}`) }
}

async function sqlChecks() {
  const { startCluster } = require('../fixtures/campaign-outcome-engine/pg-fixture.cjs')
  const cluster = startCluster({ port: 55756, label: 'aka-v756-', timeoutMs: 180000 })
  try {
    const setup = async () => {
      const db = await cluster.connect()
      await db.query(`DROP SCHEMA IF EXISTS public CASCADE; DROP SCHEMA IF EXISTS supabase_migrations CASCADE; CREATE SCHEMA public;
        CREATE SCHEMA supabase_migrations; CREATE TABLE supabase_migrations.schema_migrations (version text PRIMARY KEY, name text, statements text[]);
        CREATE TABLE public.auto_blocks (id bigint PRIMARY KEY, name text NOT NULL UNIQUE, code text NOT NULL DEFAULT '', updated_at timestamptz DEFAULT now());
        CREATE TABLE public.auto_workflows (id bigint PRIMARY KEY, name text, nodes jsonb, edges jsonb);
        CREATE TABLE public.auto_engine_workflows (purpose text PRIMARY KEY, workflow_id bigint, is_active boolean DEFAULT true);
        CREATE TABLE public.auto_engine_block_steps (id bigserial PRIMARY KEY, block_id bigint REFERENCES public.auto_blocks(id) ON DELETE RESTRICT);`)
      for (const block of [...V.LIVE.blocks, ...V.LIVE.legacy]) {
        await db.query('INSERT INTO public.auto_blocks (id, name, code) VALUES ($1, $2, $3)', [block.id, block.name, block.code])
      }
      const wf = V.LIVE.workflow
      await db.query('INSERT INTO public.auto_workflows VALUES ($1, $2, $3::jsonb, $4::jsonb)', [wf.id, wf.name, JSON.stringify(wf.nodes), JSON.stringify(wf.edges)])
      await db.query(`INSERT INTO public.auto_engine_workflows VALUES ('facebook_find_data_search', ${wf.id}, true)`)
      return db
    }
    const state = async db => (await db.query(`SELECT
      (SELECT json_object_agg(id, md5(code) ORDER BY id) FROM public.auto_blocks) AS blocks,
      (SELECT md5(nodes::text || edges::text) FROM public.auto_workflows) AS wf`)).rows[0]

    await check('dữ liệu nạp khớp md5 production (block engine, bộ cũ)', async () => {
      const db = await setup()
      const s = await state(db)
      for (const block of [...V.LIVE.blocks, ...V.LIVE.legacy]) assert.equal(s.blocks[block.id], block.md5, `block ${block.id}`)
      await db.end()
    })

    await check('migration chạy được: block đúng bản mới, bộ cũ / workflow không đổi, không chạy lại được; bản gỡ trả đúng như cũ, apply lại được', async () => {
      const db = await setup()
      const original = await state(db)
      await db.query(V.migration)
      const after = await state(db)
      for (const block of V.CHANGED) assert.equal(after.blocks[block.id], block.md5, `block ${block.id}`)
      for (const block of V.LEGACY) assert.equal(after.blocks[block.id], original.blocks[block.id], `bộ cũ ${block.id}`)
      assert.equal(after.wf, original.wf)
      await assert.rejects(db.query(V.migration), /khác bản đã đọc/)
      await db.query('ROLLBACK').catch(() => {})
      await db.query(V.rollback)
      assert.deepEqual(await state(db), original)
      await assert.rejects(db.query(V.rollback), /không phải bản V756/)
      await db.query('ROLLBACK').catch(() => {})
      await db.query(V.migration)
      const again = await state(db)
      for (const block of V.CHANGED) assert.equal(again.blocks[block.id], block.md5, `apply lại: block ${block.id}`)
      await db.end()
    })

    await check('preflight: sổ đã có V756 / block đã sửa / bộ cũ đã đổi / workflow không còn dùng block / có danh mục bước thì từ chối, không đổi gì', async () => {
      const cases = [
        [`INSERT INTO supabase_migrations.schema_migrations VALUES ('1', 'migration_v756_x', '{}')`, /đã có trong sổ/],
        [`UPDATE public.auto_blocks SET code = code || ' ' WHERE id = 2905`, /block 2905 khác bản/],
        [`UPDATE public.auto_blocks SET code = code || ' ' WHERE id = 2719`, /bộ cũ/],
        [`UPDATE public.auto_workflows SET nodes = (SELECT jsonb_agg(n) FROM jsonb_array_elements(nodes) n WHERE n->>'blockId' IS DISTINCT FROM '2910')`, /không còn dùng đủ block/],
        [`UPDATE public.auto_engine_workflows SET is_active = false`, /không còn dùng đủ block/],
        [`INSERT INTO public.auto_engine_block_steps (block_id) VALUES (2904)`, /danh mục bước/]
      ]
      for (const [mutate, expected] of cases) {
        const db = await setup()
        await db.query(mutate)
        const snapshot = await state(db)
        await assert.rejects(db.query(V.migration), expected, mutate)
        await db.query('ROLLBACK').catch(() => {})
        assert.deepEqual(await state(db), snapshot, mutate)
        await db.end()
      }
    })

    await check('bản gỡ từ chối khi block đã bị sửa sau V756', async () => {
      const db = await setup()
      await db.query(V.migration)
      await db.query(`UPDATE public.auto_blocks SET code = code || ' ' WHERE id = 2910`)
      const snapshot = await state(db)
      await assert.rejects(db.query(V.rollback), /block 2910 không phải bản V756/)
      await db.query('ROLLBACK').catch(() => {})
      assert.deepEqual(await state(db), snapshot)
      await db.end()
    })
  } finally {
    cluster.stop()
  }
}

async function main() {
  await check('bộ sinh: migration / bản gỡ khớp file, không có CR', async () => {
    execFileSync(process.execPath, [path.join(ROOT, 'scripts/build-v756-sql.cjs'), '--check'], { stdio: 'pipe' })
    assert.ok(!V.migration.includes('\r') && !V.rollback.includes('\r'))
  })
  await sqlChecks()
  console.log(`\n${passed} đạt, ${failed} lỗi`)
  process.exit(failed > 0 ? 1 : 0)
}
main().catch(error => { console.error(error); process.exit(1) })
