// Bài kiểm V751 (AI đọc tin hiểu diện tích kèm số tầng) trên PostgreSQL 17 cục bộ: apply V738 → V749 → V751, chặn chạy lại, gỡ về bản V749,
// chặn khi lời dặn / khuôn khác bản đã đọc; chỉ đổi lời dặn, khuôn JSON và cấu hình điều phối giữ nguyên.
// Chạy: LC_ALL=C CHAT_REPO=<akaAgentChatApi> node scripts/listing-post/v751-smoke.cjs
'use strict'
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')
const { startCluster } = require('../fixtures/campaign-outcome-engine/pg-fixture.cjs')

const ROOT = path.resolve(__dirname, '../..')
const md5 = text => crypto.createHash('md5').update(text, 'utf8').digest('hex')
const read = name => fs.readFileSync(path.join(ROOT, 'migrations', `${name}.sql`), 'utf8')
const P1 = read('migration_v738_listing_post_p1'), P2 = read('migration_v738_listing_post_p2')
const V749 = read('migration_v749_listing_post_read_site_facts')
const V751 = read('migration_v751_listing_post_read_area_floors'), R751 = read('rollback_v751_listing_post_read_area_floors')
const v738Smoke = fs.readFileSync(path.join(__dirname, 'v738-smoke.cjs'), 'utf8')
const BASE = v738Smoke.slice(v738Smoke.indexOf('const BASE = `') + 'const BASE = `'.length, v738Smoke.indexOf('`\n\nlet checks'))
const NEW_PROMPT = fs.readFileSync(path.join(__dirname, 'prompts', 'read.system.md'), 'utf8').trim()
const V749_PROMPT_MD5 = '0e84231e733f98f6f0033b5d834aec97'
const COORDINATOR_MD5 = '4d5675fb51457f57c401563a611ac585'

let checks = 0
const ok = (value, label) => { assert.ok(value, label); checks++ }
const eq = (actual, expected, label) => { assert.deepEqual(actual, expected, label); checks++ }

async function main() {
  const cluster = startCluster({ port: 55751, label: 'aka-v751-', timeoutMs: 120000 })
  const db = await cluster.connect()
  const row = async () => (await db.query(`SELECT md5(prompt_system) p, output_schema s, model_id m, request_options o FROM public.ai_form_configs WHERE code = 'app_listing_post_read'`)).rows[0]
  try {
    await db.query(BASE)
    await db.query(P1)
    await db.query(P2)
    await db.query(V749)
    const before = await row()
    eq(before.p, V749_PROMPT_MD5, 'V738 → V749 ra đúng lời dặn đang chạy trên production')

    // Lời dặn khác bản đã đọc thì dừng.
    await db.query(`UPDATE public.ai_form_configs SET prompt_system = prompt_system || ' ' WHERE code = 'app_listing_post_read'`)
    await assert.rejects(db.query(V751), /lời dặn khác bản đã đọc/); checks++
    await db.query('ROLLBACK')
    await db.query(`UPDATE public.ai_form_configs SET prompt_system = rtrim(prompt_system) WHERE code = 'app_listing_post_read'`)
    eq((await row()).p, V749_PROMPT_MD5, 'trả lời dặn')

    // Khuôn khác bản đã đọc thì dừng.
    await db.query(`UPDATE public.ai_form_configs SET output_schema = jsonb_set(output_schema, '{required}', '["facts","images"]') WHERE code = 'app_listing_post_read'`)
    await assert.rejects(db.query(V751), /khuôn JSON khác bản đã đọc/); checks++
    await db.query('ROLLBACK')
    await db.query(`UPDATE public.ai_form_configs SET output_schema = $1::jsonb WHERE code = 'app_listing_post_read'`, [JSON.stringify(before.s)])

    // Apply: chỉ lời dặn đổi.
    await db.query(V751)
    const after = await row()
    eq(after.p, md5(NEW_PROMPT), 'lời dặn mới')
    eq(after.s, before.s, 'khuôn JSON giữ nguyên')
    eq([after.m, after.o], [before.m, before.o], 'mô hình, tuỳ chọn giữ nguyên')
    eq((await db.query(`SELECT count(*)::int n FROM public.ai_form_configs WHERE code = 'app_listing_post_coordinator' AND md5(prompt_system) = '${COORDINATOR_MD5}'`)).rows[0].n, 1, 'điều phối giữ nguyên')
    ok(NEW_PROMPT.includes('area là số đứng trước "x"'), 'lời dặn có luật diện tích kèm số tầng')

    // Ghi sổ rồi chạy lại: dừng.
    await db.query(`INSERT INTO supabase_migrations.schema_migrations (version, name, statements) VALUES ('20261209999999', 'migration_v751_listing_post_read_area_floors', ARRAY[$1])`, [V751])
    await assert.rejects(db.query(V751), /đã có trong sổ migration/); checks++
    await db.query('ROLLBACK')

    // Gỡ: về đúng bản V749; gỡ lần nữa thì dừng.
    await db.query(R751)
    const back = await row()
    eq(back.p, V749_PROMPT_MD5, 'gỡ: lời dặn V749')
    eq(back.s, before.s, 'gỡ: khuôn giữ nguyên')
    await assert.rejects(db.query(R751), /lời dặn khác bản đã đọc/); checks++
    await db.query('ROLLBACK')
  } finally {
    await db.end().catch(() => {})
    cluster.stop()
  }
  console.log(`v751-smoke: ${checks} phép kiểm đạt`)
}

main().catch(error => { console.error(error); process.exit(1) })
