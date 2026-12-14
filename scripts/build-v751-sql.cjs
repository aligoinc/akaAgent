#!/usr/bin/env node
// V751: Đăng tin BĐS: AI đọc tin hiểu diện tích ghi kèm số tầng ("90 m2 x3 tầng 270 m2", "DT 45m2 x 5 tầng, tổng sàn 225m2"): area là số
// trước "x", tổng các sàn / diện tích sử dụng không ghi thêm thành một dòng area khác. Chạy thật Copy từ nguồn 09/12/2026: tin Mua Bán
// "85 m2 x2 tầng 170 m2" được đọc thành hai diện tích 85 và 170 (AI điều phối có lần hỏi lại, có lần bỏ trống), "100m² x 4 tầng" kèm
// "Diện tích đất: 323 m²" thành area 323 và 100. Anh: "Sửa lời dặn AI" (09/12/2026).
//
// Chỉ dữ liệu: lời dặn (prompt_system) của một dòng ai_form_configs (listing.post.read), từ bản V749 (scripts/listing-post/prompts/read.system.v749.md)
// sang bản hiện tại (scripts/listing-post/prompts/read.system.md). Khuôn JSON không đổi (kiểm bằng nhau trước và sau). Không DDL, không nạp lại schema
// PostgREST, mọi bản app đọc được.
// Chạy: node scripts/build-v751-sql.cjs (ghi migration + bản gỡ). Không sửa tay các file sinh ra.
'use strict'
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const crypto = require('node:crypto')
const { buildSync } = require('esbuild')

const ROOT = path.resolve(__dirname, '..')
const md5 = text => crypto.createHash('md5').update(text, 'utf8').digest('hex')
const NAME = 'migration_v751_listing_post_read_area_floors'
const ROLLBACK = 'rollback_v751_listing_post_read_area_floors'
// Bản đang chạy trên production (đọc 09/12/2026, sau V749): md5(prompt_system).
const OLD_PROMPT_MD5 = '0e84231e733f98f6f0033b5d834aec97'
// Dòng thêm vào lời dặn (bản gỡ bỏ đúng dòng này để ra bản cũ).
const ADDED = /\n- Diện tích ghi kèm số tầng \([^\n]*/

function loadShared() {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'build-v751-'))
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
const OLD_PROMPT = fs.readFileSync(path.join(ROOT, 'scripts/listing-post/prompts/read.system.v749.md'), 'utf8').trim()
if (md5(OLD_PROMPT) !== OLD_PROMPT_MD5) throw new Error(`read.system.v749.md không phải bản đang chạy (${md5(OLD_PROMPT)})`)
const NEW_PROMPT = fs.readFileSync(path.join(ROOT, 'scripts/listing-post/prompts/read.system.md'), 'utf8').trim()
if (!ADDED.test(NEW_PROMPT)) throw new Error('lời dặn chưa có dòng diện tích kèm số tầng')
if (NEW_PROMPT.replace(ADDED, '') !== OLD_PROMPT) throw new Error('lời dặn mới khác bản V749 ở chỗ khác ngoài dòng diện tích kèm số tầng')
// Khuôn JSON của V749 = khuôn trong code (không đổi ở bản này).
const SCHEMA = m.LISTING_READ_AI_SCHEMA

const header = (name, lines) => [`-- ${name.replace(/^migration_|^rollback_/, '').toUpperCase().replace(/_/g, ' ')}. SINH TỪ scripts/build-v751-sql.cjs, không sửa tay.`, ...lines.map(line => `-- ${line}`)].join('\n')

function body({ name, label, fromPrompt, toPrompt, ledger }) {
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
` : ''}  SELECT count(*), max(md5(prompt_system)), bool_and(output_schema = ${dollar('schema', JSON.stringify(SCHEMA))}::jsonb) INTO v_count, v_prompt_md5, v_schema_ok
    FROM public.ai_form_configs WHERE code = 'app_listing_post_read' AND desktop_section_id = 'listing.post.read';
  IF v_count <> 1 THEN RAISE EXCEPTION '${label} preflight: cần đúng một cấu hình AI listing.post.read (đang có %)', v_count; END IF;
  IF v_prompt_md5 <> '${md5(fromPrompt)}' THEN RAISE EXCEPTION '${label} preflight: lời dặn khác bản đã đọc (md5 %)', v_prompt_md5; END IF;
  IF v_schema_ok IS NOT TRUE THEN RAISE EXCEPTION '${label} preflight: khuôn JSON khác bản đã đọc'; END IF;
END
$pre$;

UPDATE public.ai_form_configs
   SET prompt_system = ${dollar('prompt', toPrompt)}
 WHERE code = 'app_listing_post_read' AND desktop_section_id = 'listing.post.read';

DO $post$
DECLARE
  v_ok boolean;
BEGIN
  SELECT md5(prompt_system) = '${md5(toPrompt)}' AND output_schema = ${dollar('schema', JSON.stringify(SCHEMA))}::jsonb INTO v_ok
    FROM public.ai_form_configs WHERE code = 'app_listing_post_read' AND desktop_section_id = 'listing.post.read';
  IF v_ok IS NOT TRUE THEN RAISE EXCEPTION '${label} postflight: cấu hình AI sau khi sửa không đúng'; END IF;
END
$post$;

COMMIT;
`
}

const migration = `${header(NAME, [
  'Đăng tin BĐS: AI đọc tin hiểu diện tích ghi kèm số tầng ("90 m2 x3 tầng 270 m2"): area là số trước "x", tổng sàn / diện tích sử dụng',
  'không ghi thêm thành dòng area khác. Chỉ dữ liệu: lời dặn của ai_form_configs listing.post.read; khuôn JSON giữ nguyên. Không DDL.',
  `Lời dặn md5 ${OLD_PROMPT_MD5} → ${md5(NEW_PROMPT)}. Gỡ: ${ROLLBACK}.sql.`
])}
${body({ name: NAME, label: 'V751', fromPrompt: OLD_PROMPT, toPrompt: NEW_PROMPT, ledger: true })}`

const rollback = `${header(ROLLBACK, [
  'Gỡ V751: trả lời dặn của listing.post.read về bản V749 (md5 ' + OLD_PROMPT_MD5 + ').',
  'Xoá dòng sổ migration_v751_listing_post_read_area_floors bằng tay nếu muốn apply lại.'
])}
${body({ name: ROLLBACK, label: 'Gỡ V751', fromPrompt: NEW_PROMPT, toPrompt: OLD_PROMPT, ledger: false })}`

fs.writeFileSync(path.join(ROOT, 'migrations', `${NAME}.sql`), migration)
fs.writeFileSync(path.join(ROOT, 'migrations', `${ROLLBACK}.sql`), rollback)
console.log(`${NAME}.sql md5 ${md5(migration)}`)
console.log(`${ROLLBACK}.sql md5 ${md5(rollback)}`)
module.exports = { NAME, ROLLBACK, OLD_PROMPT, NEW_PROMPT, OLD_PROMPT_MD5 }
