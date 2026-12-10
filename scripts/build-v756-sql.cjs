#!/usr/bin/env node
// V756: "Tìm kiếm data bằng search" (facebook_find_data_search) ghi kèm nguồn của data (10/12/2026, anh chốt: lưu nguồn theo bài,
// cả tìm bằng search). Ba block engine của workflow 319 đổi code, không đổi hành vi tìm data:
//   2904 "[engine] fb_extract_data_from_search_posts": mỗi bài đã ra data thêm một mục vào vars.findDataResults.sources (nơi đăng, link bài,
//        người đăng, nội dung bài, từ khóa tìm, bộ lọc từ khóa, điều kiện AI, AI khớp / lý do, mã ai_log, data ra từ bài);
//   2905 "[engine] fb_collect_search_post_comments": như trên cho mỗi comment đã ra data (kèm nội dung bài của comment);
//   2910 "[engine] fb_find_search_data_summary": trả thêm `sources` trong đầu ra của bước tổng kết.
// Desktop (bản có phần nguồn data) đọc `sources` từ bước tổng kết rồi ghi DB bằng V755 (aka_agent_find_data_sources 'record'); Desktop bản cũ
// bỏ qua khoá lạ. Nguồn kiểu group / quản trị viên group do Desktop dựng từ facebookGroups, không ở block.
// Bộ cũ (block 2718 / 2719 / 2724) không đổi ("engine cũ đừng đụng vào").
//
// Nguồn guard: scripts/fixtures/engine-v2-facebook/v756-live-20261210.json (đọc chỉ đọc production 10/12 17:36 VN).
// Code block: scripts/find-data-sources/blocks/*.js. Code block không ghi số migration.
// Số chỉ thật sự giữ được khi đã có dòng trong sổ: kiểm lại sổ ngay trước khi apply.
// Chạy: node scripts/build-v756-sql.cjs (ghi migration + bản gỡ); --check: so với file đang có, không ghi.
'use strict'
const crypto = require('node:crypto')
const fs = require('node:fs')
const path = require('node:path')

const ROOT = path.resolve(__dirname, '..')
const LIVE = JSON.parse(fs.readFileSync(path.join(ROOT, 'scripts/fixtures/engine-v2-facebook/v756-live-20261210.json'), 'utf8'))
const BLOCK_DIR = path.join(ROOT, 'scripts/find-data-sources/blocks')
const md5 = text => crypto.createHash('md5').update(text, 'utf8').digest('hex')
const { checkBlockCode } = require('./build-v752-sql.cjs')

const NAME = 'migration_v756_find_data_search_sources'
const ROLLBACK_NAME = 'rollback_v756_find_data_search_sources'
const PURPOSE = 'facebook_find_data_search'
const TAG = '$v756_block$'

const CHANGED = [2904, 2905, 2910].map(id => {
  const live = LIVE.blocks.find(block => block.id === id)
  if (!live || md5(live.code) !== live.md5) throw new Error(`Fixture: block ${id} thiếu hoặc md5 không khớp`)
  if (!live.name.startsWith('[engine] ')) throw new Error(`Fixture: block ${id} không phải bản engine`)
  const file = live.name.slice('[engine] '.length) + '.js'
  const code = fs.readFileSync(path.join(BLOCK_DIR, file), 'utf8')
  if (code === live.code) throw new Error(`Block ${id}: code mới trùng code đang chạy`)
  if (code.includes(TAG)) throw new Error(`Block ${id}: code chứa thẻ dollar-quote`)
  checkBlockCode(live.name, code)
  if (!code.includes('sources')) throw new Error(`Block ${id}: không thấy phần nguồn data`)
  return { id, name: live.name, oldCode: live.code, oldMd5: live.md5, code, md5: md5(code) }
})
const LEGACY = LIVE.legacy
if (!Array.isArray(LEGACY) || LEGACY.length !== 3) throw new Error('Fixture: thiếu md5 block bộ cũ')

const sqlText = value => `'${String(value).replace(/'/g, "''")}'`
const legacyCheck = `  IF (SELECT count(*) FROM public.auto_blocks WHERE ${LEGACY.map(block => `(id = ${block.id} AND md5(code) = '${block.md5}')`).join(' OR ')}) <> ${LEGACY.length} THEN
    RAISE EXCEPTION 'V756: block bộ cũ ${LEGACY.map(block => block.id).join(' / ')} đã đổi (V756 không đụng bộ cũ)';
  END IF;`

const migration = `-- V756: "Tìm kiếm data bằng search" (Facebook) ghi kèm nguồn của data: block ${CHANGED.map(block => block.id).join(' / ')} trả thêm \`sources\`
-- (mỗi bài / comment đã ra data: nơi đăng, link bài, người đăng, nội dung, từ khóa, bộ lọc, điều kiện AI, AI khớp / lý do, mã ai_log, data ra từ đó).
-- Không đổi hành vi tìm data. Desktop bản có phần nguồn data ghi vào DB bằng V755; bản cũ bỏ qua khoá lạ. Bộ cũ (block ${LEGACY.map(block => block.id).join(' / ')}) không đổi.
-- SINH TỪ scripts/build-v756-sql.cjs (nguồn guard: scripts/fixtures/engine-v2-facebook/v756-live-20261210.json), không sửa tay.
-- Chỉ dữ liệu, không DDL (không nạp lại schema PostgREST). Desktop đọc code block khi chạy. Gỡ: ${ROLLBACK_NAME}.sql.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

DO $pre$
BEGIN
  IF to_regclass('supabase_migrations.schema_migrations') IS NOT NULL THEN
    IF EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE name LIKE 'migration_v756_%') THEN
      RAISE EXCEPTION 'V756 đã có trong sổ migration, không chạy lại';
    END IF;
  END IF;
  IF to_regclass('public.auto_engine_workflows') IS NULL THEN RAISE EXCEPTION 'V756 cần V556–V560 (workflow engine Facebook)'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_engine_workflows ew JOIN public.auto_workflows w ON w.id = ew.workflow_id
                  WHERE ew.purpose = ${sqlText(PURPOSE)} AND ew.is_active
                    AND (SELECT count(DISTINCT n->>'blockId') FROM jsonb_array_elements(w.nodes) n WHERE n->>'blockId' IN (${CHANGED.map(block => `'${block.id}'`).join(', ')})) = ${CHANGED.length}) THEN
    RAISE EXCEPTION 'V756: workflow engine của ${PURPOSE} không còn dùng đủ block ${CHANGED.map(block => block.id).join(' / ')}';
  END IF;
${CHANGED.map(block => `  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = ${block.id} AND name = ${sqlText(block.name)} AND md5(code) = '${block.oldMd5}') THEN
    RAISE EXCEPTION 'V756: block ${block.id} khác bản đã đọc (md5 ${block.oldMd5}), đọc lại và sinh lại';
  END IF;`).join('\n')}
  IF EXISTS (SELECT 1 FROM public.auto_engine_block_steps WHERE block_id IN (${CHANGED.map(block => block.id).join(', ')})) THEN
    RAISE EXCEPTION 'V756: block tìm data bằng search đã có dòng danh mục bước, xem lại trước khi chạy';
  END IF;
${legacyCheck}
END $pre$;

${CHANGED.map(block => `UPDATE public.auto_blocks SET code = ${TAG}${block.code}${TAG}, updated_at = now()
 WHERE id = ${block.id} AND md5(code) = '${block.oldMd5}';`).join('\n')}

DO $post$
BEGIN
${CHANGED.map(block => `  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = ${block.id} AND md5(code) = '${block.md5}') THEN
    RAISE EXCEPTION 'V756 postflight: block ${block.id} không phải bản mới (md5 ${block.md5})';
  END IF;`).join('\n')}
${legacyCheck}
END $post$;

COMMIT;
`

const rollback = `-- Gỡ V756: block ${CHANGED.map(block => block.id).join(' / ')} về code trước V756 (không trả \`sources\`). Chỉ chạy khi các block đang đúng bản V756
-- (đã ai sửa sau V756 thì dừng, không ghi đè). Nguồn data đã ghi trong DB (V755) giữ nguyên. SINH TỪ scripts/build-v756-sql.cjs.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

DO $pre$
BEGIN
${CHANGED.map(block => `  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = ${block.id} AND md5(code) = '${block.md5}') THEN
    RAISE EXCEPTION 'Gỡ V756: block ${block.id} không phải bản V756 (md5 ${block.md5}), không ghi đè';
  END IF;`).join('\n')}
END $pre$;

${CHANGED.map(block => `UPDATE public.auto_blocks SET code = ${TAG}${block.oldCode}${TAG}, updated_at = now()
 WHERE id = ${block.id} AND md5(code) = '${block.md5}';`).join('\n')}

DO $post$
BEGIN
${CHANGED.map(block => `  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = ${block.id} AND md5(code) = '${block.oldMd5}') THEN
    RAISE EXCEPTION 'Gỡ V756 postflight: block ${block.id} chưa về code cũ';
  END IF;`).join('\n')}
END $post$;

COMMIT;
`

module.exports = { NAME, ROLLBACK_NAME, LIVE, CHANGED, LEGACY, migration, rollback }
if (require.main === module) {
  const files = [[`migrations/${NAME}.sql`, migration], [`migrations/${ROLLBACK_NAME}.sql`, rollback]]
  if (process.argv.includes('--check')) {
    for (const [file, text] of files) {
      if (fs.readFileSync(path.join(ROOT, file), 'utf8') !== text) { console.error(`${file} khác bản sinh, chạy lại bộ sinh`); process.exit(1) }
    }
    console.log('V756: migration / bản gỡ khớp bộ sinh')
  } else {
    for (const [file, text] of files) fs.writeFileSync(path.join(ROOT, file), text)
    console.log(`V756: ${CHANGED.map(block => `${block.id} ${block.oldMd5.slice(0, 8)} → ${block.md5.slice(0, 8)}`).join(', ')}; migration ${md5(migration)}, rollback ${md5(rollback)}`)
  }
}
