#!/usr/bin/env node
// V749: Đăng tin BĐS, Copy từ nguồn: AI đọc tin ghi thêm dữ kiện ô riêng của trang (diện tích đất, năm xây / số năm đã xây, thời hạn thuê
// tối thiểu, số người ở tối đa) khi dữ liệu ghi rõ. Anh chốt 09/12/2026 ("AI lấy khi nguồn ghi rõ"): Copy từ nguồn điền ô riêng của trang đích
// (Mua Bán Diện tích đất, Guland Thời gian đã xây, Cafeland Thời hạn thuê tối thiểu / Số người tối đa), không có thì không đăng lên trang đó.
//
// Chỉ dữ liệu: một dòng ai_form_configs (listing.post.read): lời dặn (scripts/listing-post/prompts/read.system.v749.md) và khuôn JSON
// (LISTING_READ_AI_SCHEMA, thêm 5 giá trị vào danh sách field). Không DDL, không nạp lại schema PostgREST. App cũ (trước bản này) và app mới
// đều đọc được khuôn mới (app so khuôn theo khoá, không so danh sách giá trị); app cũ bỏ qua dữ kiện lạ.
// Chạy: node scripts/build-v749-sql.cjs (ghi migration + bản gỡ). Không sửa tay các file sinh ra.
'use strict'
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const crypto = require('node:crypto')
const { buildSync } = require('esbuild')

const ROOT = path.resolve(__dirname, '..')
const md5 = text => crypto.createHash('md5').update(text, 'utf8').digest('hex')
const NAME = 'migration_v749_listing_post_read_site_facts'
const ROLLBACK = 'rollback_v749_listing_post_read_site_facts'
// Bản đang chạy trên production (đọc 09/12/2026): md5(prompt_system), md5(output_schema::text).
const OLD_PROMPT_MD5 = '8fc305514f477ad8687933822c0ce979'
const OLD_SCHEMA_MD5 = 'dcd22f61b093ed77e2b4fcd31641d049'
// Dòng thêm vào lời dặn (bản gỡ bỏ đúng đoạn này để ra bản cũ).
const ADDED = /\n- Ô riêng của vài trang, cũng ghi vào facts[^\n]*\n {2}landArea[^\n]*/

function loadShared() {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'build-v749-'))
  try {
    buildSync({ stdin: { contents: `export * from './src/shared/listingPost'`, resolveDir: ROOT }, outfile: path.join(tmp, 'm.cjs'), bundle: true, platform: 'node', logLevel: 'silent' })
    return require(path.join(tmp, 'm.cjs'))
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true })
  }
}

const m = loadShared()
const dollar = (tag, text) => {
  if (text.includes(`$${tag}$`)) throw new Error(`nội dung chứa $${tag}$`)
  return `$${tag}$${text}$${tag}$`
}
// V749 đã apply 09/12/2026: lời dặn lấy bản đóng băng (read.system.v749.md); lời dặn sửa sau đi bằng migration riêng (build-v751-sql.cjs).
const NEW_PROMPT = fs.readFileSync(path.join(ROOT, 'scripts/listing-post/prompts/read.system.v749.md'), 'utf8').trim()
if (!ADDED.test(NEW_PROMPT)) throw new Error('lời dặn chưa có đoạn ô riêng của trang')
const OLD_PROMPT = NEW_PROMPT.replace(ADDED, '')
if (md5(OLD_PROMPT) !== OLD_PROMPT_MD5) throw new Error(`lời dặn bỏ đoạn mới không ra bản đang chạy (${md5(OLD_PROMPT)})`)
const NEW_SCHEMA = m.LISTING_READ_AI_SCHEMA
const OLD_SCHEMA = JSON.parse(JSON.stringify(NEW_SCHEMA))
OLD_SCHEMA.properties.facts.items.properties.field.enum = [...m.LISTING_FACT_FIELDS]
const enumOf = schema => schema.properties.facts.items.properties.field.enum
if (enumOf(NEW_SCHEMA).length !== enumOf(OLD_SCHEMA).length + m.LISTING_SITE_FACT_FIELDS.length) throw new Error('danh sách field mới không đúng')

const header = (name, lines) => [`-- ${name.replace(/^migration_|^rollback_/, '').toUpperCase().replace(/_/g, ' ')}. SINH TỪ scripts/build-v749-sql.cjs, không sửa tay.`, ...lines.map(line => `-- ${line}`)].join('\n')

function body({ name, label, fromPrompt, fromSchema, toPrompt, toSchema, ledger }) {
  return `BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '30s';

DO $pre$
DECLARE
  v_count integer;
  v_prompt_md5 text;
  v_schema_ok boolean;
BEGIN
${ledger ? `  IF to_regclass('supabase_migrations.schema_migrations') IS NOT NULL THEN
    IF EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE name = '${name}') THEN
      RAISE EXCEPTION '${label} đã có trong sổ migration, không chạy lại';
    END IF;
  END IF;
` : ''}  SELECT count(*), max(md5(prompt_system)), bool_and(output_schema = ${dollar('schema', JSON.stringify(fromSchema))}::jsonb) INTO v_count, v_prompt_md5, v_schema_ok
    FROM public.ai_form_configs WHERE code = 'app_listing_post_read' AND desktop_section_id = 'listing.post.read';
  IF v_count <> 1 THEN RAISE EXCEPTION '${label} preflight: cần đúng một cấu hình AI listing.post.read (đang có %)', v_count; END IF;
  IF v_prompt_md5 <> '${md5(fromPrompt)}' THEN RAISE EXCEPTION '${label} preflight: lời dặn khác bản đã đọc (md5 %)', v_prompt_md5; END IF;
  IF v_schema_ok IS NOT TRUE THEN RAISE EXCEPTION '${label} preflight: khuôn JSON khác bản đã đọc'; END IF;
END
$pre$;

UPDATE public.ai_form_configs
   SET prompt_system = ${dollar('prompt', toPrompt)},
       output_schema = ${dollar('schema', JSON.stringify(toSchema))}::jsonb
 WHERE code = 'app_listing_post_read' AND desktop_section_id = 'listing.post.read';

DO $post$
DECLARE
  v_ok boolean;
BEGIN
  SELECT md5(prompt_system) = '${md5(toPrompt)}' AND output_schema = ${dollar('schema', JSON.stringify(toSchema))}::jsonb INTO v_ok
    FROM public.ai_form_configs WHERE code = 'app_listing_post_read' AND desktop_section_id = 'listing.post.read';
  IF v_ok IS NOT TRUE THEN RAISE EXCEPTION '${label} postflight: cấu hình AI sau khi sửa không đúng'; END IF;
END
$post$;

COMMIT;
`
}

const migration = `${header(NAME, [
  'Đăng tin BĐS, Copy từ nguồn: AI đọc tin ghi thêm dữ kiện ô riêng của trang (landArea, builtYear, builtYears, minLeaseTerm, maxOccupants)',
  'khi dữ liệu ghi rõ (anh chốt 09/12/2026). Chỉ dữ liệu: lời dặn + khuôn JSON của ai_form_configs listing.post.read. Không DDL.',
  `Lời dặn md5 ${OLD_PROMPT_MD5} → ${md5(NEW_PROMPT)}. Gỡ: ${ROLLBACK}.sql.`
])}
${body({ name: NAME, label: 'V749', fromPrompt: OLD_PROMPT, fromSchema: OLD_SCHEMA, toPrompt: NEW_PROMPT, toSchema: NEW_SCHEMA, ledger: true })}`

const rollback = `${header(ROLLBACK, [
  'Gỡ V749: trả lời dặn + khuôn JSON của listing.post.read về bản V738 (khuôn cũ md5 ' + OLD_SCHEMA_MD5 + ').',
  'Xoá dòng sổ migration_v749_listing_post_read_site_facts bằng tay nếu muốn apply lại.'
])}
${body({ name: ROLLBACK, label: 'Gỡ V749', fromPrompt: NEW_PROMPT, fromSchema: NEW_SCHEMA, toPrompt: OLD_PROMPT, toSchema: OLD_SCHEMA, ledger: false })}`

fs.writeFileSync(path.join(ROOT, 'migrations', `${NAME}.sql`), migration)
fs.writeFileSync(path.join(ROOT, 'migrations', `${ROLLBACK}.sql`), rollback)
console.log(`${NAME}.sql md5 ${md5(migration)}`)
console.log(`${ROLLBACK}.sql md5 ${md5(rollback)}`)
module.exports = { NAME, ROLLBACK, OLD_PROMPT, NEW_PROMPT, OLD_SCHEMA, NEW_SCHEMA, OLD_PROMPT_MD5, OLD_SCHEMA_MD5 }
