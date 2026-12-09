// Bài kiểm V749 (AI đọc tin ghi thêm dữ kiện ô riêng của trang) trên PostgreSQL 17 cục bộ: apply V738 → V749, chặn chạy lại, gỡ, chặn khi
// lời dặn / khuôn khác bản đã đọc; khuôn mới qua được bộ so khuôn của app (src/main/services/formAiSchema.ts) và nhận dữ kiện ô riêng.
// Chạy: LC_ALL=C CHAT_REPO=<akaAgentChatApi> node scripts/listing-post/v749-smoke.cjs
'use strict'
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const crypto = require('node:crypto')
const { buildSync } = require('esbuild')
const { startCluster } = require('../fixtures/campaign-outcome-engine/pg-fixture.cjs')

const ROOT = path.resolve(__dirname, '../..')
const md5 = text => crypto.createHash('md5').update(text, 'utf8').digest('hex')
const read = name => fs.readFileSync(path.join(ROOT, 'migrations', `${name}.sql`), 'utf8')
const P1 = read('migration_v738_listing_post_p1'), P2 = read('migration_v738_listing_post_p2')
const V749 = read('migration_v749_listing_post_read_site_facts'), R749 = read('rollback_v749_listing_post_read_site_facts')
const v738Smoke = fs.readFileSync(path.join(__dirname, 'v738-smoke.cjs'), 'utf8')
const BASE = v738Smoke.slice(v738Smoke.indexOf('const BASE = `') + 'const BASE = `'.length, v738Smoke.indexOf('`\n\nlet checks'))
const NEW_PROMPT = fs.readFileSync(path.join(ROOT, 'scripts/listing-post/prompts/read.system.v749.md'), 'utf8').trim()
const OLD_PROMPT_MD5 = '8fc305514f477ad8687933822c0ce979'

let checks = 0
const ok = (value, label) => { assert.ok(value, label); checks++ }
const eq = (actual, expected, label) => { assert.deepEqual(actual, expected, label); checks++ }

function loadApp() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'v749-app-'))
  const out = path.join(dir, 'm.cjs')
  buildSync({ stdin: { contents: `export { compileFormAiSchema } from './src/main/services/formAiSchema'\nexport * from './src/shared/listingPost'\nexport { FORM_AI_SECTIONS } from './src/shared/campaignFormAiConfig'`, resolveDir: ROOT },
    outfile: out, bundle: true, platform: 'node', format: 'cjs', logLevel: 'silent', external: ['electron'] })
  return require(out)
}

async function main() {
  const app = loadApp()
  const cluster = startCluster({ port: 55749, label: 'aka-v749-', timeoutMs: 120000 })
  const db = await cluster.connect()
  const row = async () => (await db.query(`SELECT md5(prompt_system) p, output_schema s FROM public.ai_form_configs WHERE code = 'app_listing_post_read'`)).rows[0]
  try {
    await db.query(BASE)
    await db.query(P1)
    await db.query(P2)
    const before = await row()
    eq(before.p, OLD_PROMPT_MD5, 'V738 gieo đúng lời dặn đang chạy trên production')

    // Lời dặn khác bản đã đọc thì dừng.
    await db.query(`UPDATE public.ai_form_configs SET prompt_system = prompt_system || ' ' WHERE code = 'app_listing_post_read'`)
    await assert.rejects(db.query(V749), /lời dặn khác bản đã đọc/); checks++
    await db.query('ROLLBACK')
    await db.query(`UPDATE public.ai_form_configs SET prompt_system = rtrim(prompt_system) WHERE code = 'app_listing_post_read'`)
    eq((await row()).p, OLD_PROMPT_MD5, 'trả lời dặn')

    // Khuôn khác bản đã đọc thì dừng.
    const saved = before.s
    await db.query(`UPDATE public.ai_form_configs SET output_schema = jsonb_set(output_schema, '{required}', '["facts","images"]') WHERE code = 'app_listing_post_read'`)
    await assert.rejects(db.query(V749), /khuôn JSON khác bản đã đọc/); checks++
    await db.query('ROLLBACK')
    await db.query(`UPDATE public.ai_form_configs SET output_schema = $1::jsonb WHERE code = 'app_listing_post_read'`, [JSON.stringify(saved)])

    // Apply.
    await db.query(V749)
    const after = await row()
    eq(after.p, md5(NEW_PROMPT), 'lời dặn mới')
    const enumValues = after.s.properties.facts.items.properties.field.enum
    for (const field of app.LISTING_SITE_FACT_FIELDS) ok(enumValues.includes(field), `khuôn có ${field}`)
    eq(enumValues.length, app.LISTING_FACT_FIELDS.length + app.LISTING_SITE_FACT_FIELDS.length, 'đủ field')
    // Không đổi gì khác của dòng (mô hình, tuỳ chọn, cấu hình điều phối).
    eq((await db.query(`SELECT count(*)::int n FROM public.ai_form_configs WHERE code = 'app_listing_post_coordinator' AND md5(prompt_system) = '4d5675fb51457f57c401563a611ac585'`)).rows[0].n, 1, 'điều phối giữ nguyên')

    // Khuôn mới qua bộ so khuôn của app; nhận dữ kiện ô riêng, từ chối field lạ.
    const validate = app.compileFormAiSchema(after.s, app.FORM_AI_SECTIONS.listingRead)
    const answer = facts => JSON.stringify({ facts, images: [], notListing: false })
    ok(validate(answer([{ field: 'landArea', value: '50', source: 'Link', quote: 'Diện tích đất 50 m²' }, { field: 'area', value: '50', source: 'Link', quote: 'DT 50' }])), 'nhận landArea')
    ok(validate(answer([{ field: 'builtYear', value: '2018', source: 'Link', quote: 'xây 2018' }])), 'nhận builtYear')
    ok(!validate(answer([{ field: 'bogus', value: '1', source: 'Link', quote: 'x' }])), 'từ chối field lạ')
    // Khuôn cũ vẫn qua bộ so khuôn của app mới (app so khoá, không so danh sách giá trị).
    ok(typeof app.compileFormAiSchema(saved, app.FORM_AI_SECTIONS.listingRead) === 'function', 'khuôn cũ vẫn dùng được với app mới')

    // Ghi sổ rồi chạy lại: dừng.
    await db.query(`INSERT INTO supabase_migrations.schema_migrations (version, name, statements) VALUES ('20261209999999', 'migration_v749_listing_post_read_site_facts', ARRAY[$1])`, [V749])
    await assert.rejects(db.query(V749), /đã có trong sổ migration/); checks++
    await db.query('ROLLBACK')

    // Gỡ: về đúng bản cũ; gỡ lần nữa thì dừng.
    await db.query(R749)
    const back = await row()
    eq(back.p, OLD_PROMPT_MD5, 'gỡ: lời dặn cũ')
    eq(back.s, saved, 'gỡ: khuôn cũ')
    await assert.rejects(db.query(R749), /lời dặn khác bản đã đọc/); checks++
    await db.query('ROLLBACK')
  } finally {
    await db.end().catch(() => {})
    cluster.stop()
  }
  console.log(`v749-smoke: ${checks} phép kiểm đạt`)
}

main().catch(error => { console.error(error); process.exit(1) })
