#!/usr/bin/env node
// Kiểm V686 trên PostgreSQL cục bộ (không chạm DB thật): CHAT_REPO=<thư mục có node_modules/pg> LC_ALL=C node scripts/engine-v2-facebook/v686-smoke.cjs
// Bảng tối thiểu nạp đúng bản production đọc 30/11/2026 (2845 = V684, 2847 = V685, element = V685), chạy nguyên văn migration: chỉ 2 block,
// 2 element và md5 dòng bước 2 / 3 đổi; không apply lại được; bản gỡ trả về như cũ; DB lệch thì dừng không ghi gì.
// Hành vi của code mới kiểm ở v684-v685-fuzz.cjs --code fixed và V686_CODE=1 với v684-smoke / v685-smoke (phần Chromium).
'use strict'
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { startCluster } = require('../fixtures/campaign-outcome-engine/pg-fixture.cjs')
const V = require('../build-v686-sql.cjs')

const ROOT = path.resolve(__dirname, '../..')
const MIGRATION = fs.readFileSync(path.join(ROOT, 'migrations', `${V.NAME}.sql`), 'utf8')
const ROLLBACK = fs.readFileSync(path.join(ROOT, 'migrations', `${V.ROLLBACK_NAME}.sql`), 'utf8')
if (MIGRATION !== V.migration || ROLLBACK !== V.rollback) throw new Error('File migration lệch bộ sinh')
let passed = 0
let failed = 0
async function check(name, fn) {
  try { await fn(); passed++; console.log(`PASS ${name}`) } catch (error) { failed++; console.log(`FAIL ${name}: ${error.stack || error.message}`) }
}
async function rejects(db, sql, pattern) {
  try { await db.query(sql) } catch (error) { await db.query('ROLLBACK').catch(() => undefined); assert.match(String(error.message), pattern); return }
  assert.fail('câu lệnh phải bị từ chối')
}

async function main() {
  const cluster = startCluster({ port: Number(process.env.ENGINE_FB_V686_PORT || 55686), label: 'aka-fb-v686-', timeoutMs: 300_000 })
  const db = await cluster.connect()
  try {
    await db.query(`CREATE SCHEMA supabase_migrations;
      CREATE TABLE supabase_migrations.schema_migrations (version text PRIMARY KEY, name text);
      CREATE TABLE public.auto_blocks (id bigint PRIMARY KEY, name text NOT NULL, code text NOT NULL, updated_at timestamptz);
      CREATE TABLE public.auto_engine_block_steps (id bigint PRIMARY KEY, block_id bigint NOT NULL, commit_level integer NOT NULL, reviewed_code_md5 text, updated_at timestamptz);
      CREATE TABLE public.auto_elements (name text PRIMARY KEY, xpath text)`)
    const V684 = require('../build-v684-sql.cjs')
    const src = id => V684.LIVE.blocks.find(b => b.id === id) || V684.LIVE.sourceBlocks.find(b => b.id === id)
    for (const b of Object.values(V.BLOCKS)) {
      await db.query(`INSERT INTO public.auto_blocks (id, name, code) VALUES ($1, $2, $3)`, [b.id, b.name, b.oldCode])
      const s = V684.LIVE.blocks.find(x => x.id === b.id)
      await db.query(`INSERT INTO public.auto_blocks (id, name, code) VALUES ($1, $2, $3)`, [b.sourceId, b.name.replace('[engine] ', ''), s.code])
    }
    await db.query(`INSERT INTO public.auto_blocks (id, name, code) VALUES (2871, '[engine] fb_verify_group_post_form_closed', 'khác')`)
    for (const id of V.STEP_IDS) await db.query(`INSERT INTO public.auto_engine_block_steps VALUES ($1, 2847, 2, $2, NULL)`, [id, V.BLOCKS.click.oldMd5])
    await db.query(`INSERT INTO public.auto_engine_block_steps VALUES (4, 2871, 1, 'x', NULL)`)
    for (const e of V.ELEMENTS) await db.query(`INSERT INTO public.auto_elements VALUES ($1, $2)`, [e.name, e.from])
    await db.query(`INSERT INTO public.auto_elements VALUES ('fb_composer_dialog', 'x')`)
    void src
    const dump = async () => ({
      blocks: (await db.query(`SELECT id, md5(code) AS m FROM public.auto_blocks ORDER BY id`)).rows,
      steps: (await db.query(`SELECT id, reviewed_code_md5 FROM public.auto_engine_block_steps ORDER BY id`)).rows,
      elements: (await db.query(`SELECT * FROM public.auto_elements ORDER BY name`)).rows
    })
    const before = await dump()
    await check('bản gỡ từ chối khi V686 chưa apply', async () => { await rejects(db, ROLLBACK, /Gỡ V686: block 2845 khác bản V686/) })
    await db.query(MIGRATION)
    const after = await dump()
    await check('apply: 2 block, 2 element, md5 dòng bước 2 / 3 ra đúng bản V686; phần khác giữ nguyên', async () => {
      for (const b of Object.values(V.BLOCKS)) assert.equal((await db.query(`SELECT code FROM public.auto_blocks WHERE id = $1`, [b.id])).rows[0].code, b.newCode)
      for (const e of V.ELEMENTS) assert.equal((await db.query(`SELECT xpath FROM public.auto_elements WHERE name = $1`, [e.name])).rows[0].xpath, e.to)
      const changed = new Set(Object.values(V.BLOCKS).map(b => b.id))
      assert.deepEqual(after.blocks.filter(x => !changed.has(Number(x.id))), before.blocks.filter(x => !changed.has(Number(x.id))))
      assert.deepEqual(after.steps.map(s => [Number(s.id), s.reviewed_code_md5]),
        before.steps.map(s => [Number(s.id), V.STEP_IDS.includes(Number(s.id)) ? V.BLOCKS.click.newMd5 : s.reviewed_code_md5]))
      assert.equal(after.elements.find(e => e.name === 'fb_composer_dialog').xpath, 'x')
    })
    await check('apply lần hai bị từ chối; sổ đã có V686 cũng bị từ chối', async () => {
      await rejects(db, MIGRATION, /V686: block 2845 khác bản đã đọc/)
      await db.query(`INSERT INTO supabase_migrations.schema_migrations VALUES ('20261130999999', '${V.NAME}')`)
      await rejects(db, MIGRATION, /V686: sổ migration đã có/)
      await db.query(`DELETE FROM supabase_migrations.schema_migrations`)
    })
    await db.query(ROLLBACK)
    await check('bản gỡ: block, element, dòng bước về đúng bản V684 / V685', async () => { assert.deepEqual(await dump(), before) })
    await db.query(`UPDATE public.auto_elements SET xpath = xpath || ' ' WHERE name = 'fb_post_button'`)
    await check('element đã bị sửa khác V685: migration dừng, không ghi gì', async () => {
      await rejects(db, MIGRATION, /V686: element fb_post_button khác bản V685/)
      assert.equal((await db.query(`SELECT md5(code) AS m FROM public.auto_blocks WHERE id = 2845`)).rows[0].m, V.BLOCKS.paste.oldMd5)
    })
  } finally {
    await db.end().catch(() => undefined)
    cluster.stop()
  }
  console.log(`\n${passed} đạt, ${failed} lỗi`)
  if (failed) process.exit(1)
}
main().catch(error => { console.error(error); process.exit(1) })
