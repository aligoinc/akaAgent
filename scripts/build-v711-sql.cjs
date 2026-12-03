#!/usr/bin/env node
// Sinh migration V711 (03/12/2026; lướt newsfeed Facebook làm đứng app, đợt 1 của docs/FB_NEWSFEED_LAG_PLAN.md, anh: "Hãy thực thi theo phương án
// của bạn ở như đợt 1 ... Đồng ý với tất cả phương án của bạn trong đợt 1").
// Thay code 5 block lướt newsfeed, cả bản "[engine]" (workflow 325) lẫn bộ cũ (workflow 238; hai bộ đang giống hệt nhau từng byte):
//   - khởi tạo: thêm phiên lướt (12–30 bài hoặc 8–20 phút, nghỉ 20–90 giây giữa hai phiên, mọi số ngẫu nhiên);
//   - chọn bài: theo dấu gắn trên bài + nhớ khoá bài cả lượt (không theo số thứ tự cộng dồn), cuộn dần tới bài kế, hết bài mới thì cuộn thêm
//     1–3 lần (chờ 3–8 giây) rồi báo hết phiên;
//   - thích: không bấm khi bài đã được thích;
//   - cuối vòng: không bật lại cờ chạy tiếp; hết phiên thì nghỉ rồi tải lại trang chủ; hai phiên liền không có bài mới thì kết thúc lượt;
//   - kết thúc lượt: tải lại trang chủ.
// Chỉ dữ liệu (không DDL, không nạp lại schema PostgREST); block đọc từ DB mỗi lượt nên có hiệu lực ở lượt kế tiếp trên mọi bản app.
// Code block ở scripts/engine-v2-facebook/newsfeed-v711/*.block.js (không ghi số migration trong code block).
//   node scripts/build-v711-sql.cjs            ghi migration + bản gỡ
//   node scripts/build-v711-sql.cjs --check    chỉ kiểm file đang có khớp bộ sinh
'use strict'
const crypto = require('node:crypto')
const fs = require('node:fs')
const path = require('node:path')

const ROOT = path.resolve(__dirname, '..')
const NAME = 'migration_v711_engine_facebook_newsfeed_sessions'
const ROLLBACK_NAME = 'rollback_v711_engine_facebook_newsfeed_sessions'
const LIVE = JSON.parse(fs.readFileSync(path.join(ROOT, 'scripts/fixtures/engine-v2-facebook/v711-live-20261203.json'), 'utf8'))
const CODE_DIR = path.join(ROOT, 'scripts/engine-v2-facebook/newsfeed-v711')
const md5 = text => crypto.createHash('md5').update(text, 'utf8').digest('hex')

const BLOCKS = LIVE.blocks.map(b => {
  if (md5(b.code) !== b.md5) throw new Error(`Fixture: md5 code block ${b.engineId} không khớp`)
  const code = fs.readFileSync(path.join(CODE_DIR, `${b.key}.block.js`), 'utf8')
  if (/V711|v711/.test(code)) throw new Error(`Code block ${b.key} không được ghi số migration`)
  if (code.includes('$v711$')) throw new Error(`Code block ${b.key} chứa thẻ dollar-quote`)
  for (const m of code.matchAll(/String\.raw`([\s\S]*?)`/g)) if (m[1].includes('${')) throw new Error(`Script trong trang của ${b.key} có \${`)
  try {
    new Function('page', 'helpers', 'vars', 'input', 'signal', `return (async () => {\n${code}\n})`)
  } catch (error) {
    throw new Error(`Code block ${b.key} không hợp lệ: ${error.message}`)
  }
  return { ...b, oldMd5: b.md5, newCode: code, newMd5: md5(code) }
})
const byKey = Object.fromEntries(BLOCKS.map(b => [b.key, b]))
const LIKE = byKey.like_post
const STEP = LIVE.likeStep
if (STEP.blockId !== LIKE.engineId || STEP.reviewedMd5 !== LIKE.oldMd5) throw new Error('Fixture: dòng danh mục bước của block thích khác code đã đọc')

const TAG = '$v711$'
const quote = text => `${TAG}${text}${TAG}`
const lit = value => `'${String(value).replace(/'/g, "''")}'`
const ids = list => list.join(', ')
const ENGINE_IDS = BLOCKS.map(b => b.engineId)
const SOURCE_IDS = BLOCKS.map(b => b.sourceId)

function blockChecks(field, label) {
  return BLOCKS.map(b => `  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = ${b.engineId} AND name = ${lit(b.engineName)} AND md5(code) = '${b[field]}')
     OR NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = ${b.sourceId} AND name = ${lit(b.sourceName)} AND md5(code) = '${b[field]}') THEN
    RAISE EXCEPTION '${label}: block ${b.engineId} / ${b.sourceId} (${b.key}) không đúng bản cần có (md5 ${b[field]})';
  END IF;`).join('\n')
}

function updates(codeField, md5Field, fromMd5Field) {
  return BLOCKS.map(b => `UPDATE public.auto_blocks SET updated_at = now(), code = ${quote(b[codeField])}
 WHERE id = ${b.engineId} AND md5(code) = '${b[fromMd5Field]}';
UPDATE public.auto_blocks s SET updated_at = now(), code = e.code FROM public.auto_blocks e
 WHERE s.id = ${b.sourceId} AND e.id = ${b.engineId} AND md5(s.code) = '${b[fromMd5Field]}';
UPDATE public.auto_engine_block_copies SET source_md5_at_copy = '${b[md5Field]}', engine_md5_at_copy = '${b[md5Field]}'
 WHERE engine_block_id = ${b.engineId} AND source_block_id = ${b.sourceId};`).join('\n')
}

const migration = `-- V711: lướt newsfeed Facebook (đợt 1 của docs/FB_NEWSFEED_LAG_PLAN.md, 03/12/2026): lượt lướt chia thành phiên lướt ngắn ngẫu nhiên, nghỉ rồi tải
-- lại trang chủ; chọn bài theo dấu trên bài thay cho số thứ tự (hết lỗi "hết bài" giả ở bài thứ 22–41 rồi quay rỗng tới hết giờ); cuộn dần;
-- không bấm Thích bài đã thích; xong lượt tải lại trang chủ. Sửa cả bản "[engine]" (${ids(ENGINE_IDS)}, workflow ${LIVE.workflows.engine}) lẫn bộ cũ
-- (${ids(SOURCE_IDS)}, workflow ${LIVE.workflows.legacy}), hai bộ giống hệt nhau; md5 đã duyệt của dòng danh mục bước block thích (id ${STEP.id}).
-- SINH TỪ scripts/build-v711-sql.cjs, không sửa tay. Chỉ dữ liệu, không DDL (không nạp lại schema PostgREST). Gỡ: ${ROLLBACK_NAME}.sql.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

DO $pre$
BEGIN
  IF to_regclass('supabase_migrations.schema_migrations') IS NOT NULL THEN
    IF EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE name LIKE 'migration_v711_%') THEN
      RAISE EXCEPTION 'V711 đã có trong sổ migration, không chạy lại';
    END IF;
  END IF;
${blockChecks('oldMd5', 'V711')}
  IF (SELECT count(*) FROM public.auto_engine_block_copies WHERE (engine_block_id, source_block_id) IN (${BLOCKS.map(b => `(${b.engineId}, ${b.sourceId})`).join(', ')})) <> ${BLOCKS.length} THEN
    RAISE EXCEPTION 'V711: sổ chép block engine khác bản đã đọc';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_engine_block_steps WHERE id = ${STEP.id} AND block_id = ${STEP.blockId} AND commit_level = ${STEP.commitLevel}
      AND send_ops = '${JSON.stringify(STEP.sendOps)}'::jsonb AND reviewed_code_md5 = '${STEP.reviewedMd5}')
     OR EXISTS (SELECT 1 FROM public.auto_engine_block_steps WHERE block_id IN (${ids(ENGINE_IDS)}) AND id <> ${STEP.id}) THEN
    RAISE EXCEPTION 'V711: danh mục bước của các block newsfeed khác bản đã đọc';
  END IF;
END $pre$;

${updates('newCode', 'newMd5', 'oldMd5')}
UPDATE public.auto_engine_block_steps SET reviewed_code_md5 = '${LIKE.newMd5}', updated_at = now()
 WHERE id = ${STEP.id} AND block_id = ${STEP.blockId} AND reviewed_code_md5 = '${STEP.reviewedMd5}';

DO $post$
BEGIN
${blockChecks('newMd5', 'V711 postflight')}
  IF EXISTS (SELECT 1 FROM public.auto_engine_block_steps WHERE id = ${STEP.id} AND reviewed_code_md5 IS DISTINCT FROM '${LIKE.newMd5}') THEN
    RAISE EXCEPTION 'V711 postflight: danh mục bước của block thích chưa ghi md5 bản mới';
  END IF;
END $post$;

COMMIT;
`

const rollback = `-- Gỡ V711: trả 5 block lướt newsfeed (bản "[engine]" ${ids(ENGINE_IDS)} và bộ cũ ${ids(SOURCE_IDS)}) cùng md5 đã duyệt của dòng danh mục bước
-- block thích về bản trước V711. Chỉ chạy khi các block đang đúng bản V711 (đã ai sửa sau V711 thì dừng). SINH TỪ scripts/build-v711-sql.cjs.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

DO $pre$
BEGIN
${blockChecks('newMd5', 'Gỡ V711')}
END $pre$;

${updates('code', 'oldMd5', 'newMd5')}
UPDATE public.auto_engine_block_steps SET reviewed_code_md5 = '${STEP.reviewedMd5}', updated_at = now()
 WHERE id = ${STEP.id} AND block_id = ${STEP.blockId} AND reviewed_code_md5 = '${LIKE.newMd5}';

DO $post$
BEGIN
${blockChecks('oldMd5', 'Gỡ V711 postflight')}
  IF EXISTS (SELECT 1 FROM public.auto_engine_block_steps WHERE id = ${STEP.id} AND reviewed_code_md5 IS DISTINCT FROM '${STEP.reviewedMd5}') THEN
    RAISE EXCEPTION 'Gỡ V711 postflight: danh mục bước của block thích chưa về md5 trước V711';
  END IF;
END $post$;

COMMIT;
`
module.exports = { NAME, ROLLBACK_NAME, LIVE, BLOCKS, STEP, migration, rollback }

if (require.main === module) {
  const files = [[`migrations/${NAME}.sql`, migration], [`migrations/${ROLLBACK_NAME}.sql`, rollback]]
  if (process.argv.includes('--check')) {
    for (const [file, text] of files) {
      if (fs.readFileSync(path.join(ROOT, file), 'utf8') !== text) { console.error(`${file} khác bộ sinh`); process.exit(1) }
    }
    console.log('V711: file khớp bộ sinh')
  } else {
    for (const [file, text] of files) fs.writeFileSync(path.join(ROOT, file), text)
    for (const b of BLOCKS) console.log(`${b.engineId}/${b.sourceId} ${b.key}: ${b.oldMd5} -> ${b.newMd5}`)
    console.log(`V711 ${md5(migration)} (${Buffer.byteLength(migration)} byte), gỡ ${md5(rollback)}`)
  }
}
