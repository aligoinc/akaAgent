#!/usr/bin/env node
// Sinh migration V686 (30/11/2026): bản sửa tìm ra bằng kiểm thử lặp scripts/engine-v2-facebook/v684-v685-fuzz.cjs trên V684 + V685 đang chạy.
// Chỉ dữ liệu, không DDL. Chỗ sửa nằm ở scripts/engine-v2-facebook/v686-fix.cjs (bộ kiểm dùng đúng file đó với --code fixed).
//   * Block 2845 (dán nội dung định dạng): đọc đúng ô đang hiện; khoá so nội dung không phụ thuộc dạng chữ tổ hợp (NFD / NFC); nội dung chỉ
//     có emoji / ký hiệu vẫn so được; ô có sẵn bản nháp cùng nội dung thì đếm số lần trước / sau lần dán. Bản V684 dán lần hai ở cả 4 ca.
//   * Block 2847 (bấm Đăng): chữ số đổi trong hộp (vd "Đang tải 37%") không tính là Facebook đã nhận cú bấm.
//   * Element fb_post_button / GroupPostSubmitButtonAfterClick: nhánh nút "Gửi" chỉ trong hộp có đúng công tắc "Đăng ẩn danh" (bản V685 nhận
//     hộp có công tắc bất kỳ, nên nút "Gửi" của hộp khác có công tắc cũng khớp).
//   node scripts/build-v686-sql.cjs            ghi migration + bản gỡ
//   node scripts/build-v686-sql.cjs --check    chỉ kiểm file đang có khớp bộ sinh
'use strict'
const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')
const V684 = require('./build-v684-sql.cjs')
const V685 = require('./build-v685-sql.cjs')
const FIX = require('./engine-v2-facebook/v686-fix.cjs')

const ROOT = path.resolve(__dirname, '..')
const NAME = 'migration_v686_engine_facebook_paste_click_fuzz_fixes'
const ROLLBACK_NAME = 'rollback_v686_engine_facebook_paste_click_fuzz_fixes'
const md5 = text => crypto.createHash('md5').update(text, 'utf8').digest('hex')
const lit = text => text == null ? 'NULL' : `'${String(text).replace(/'/g, "''")}'`
const Q = '$v686$'
const dq = text => { if (String(text).includes(Q)) throw new Error('Code chứa $v686$'); return `${Q}${text}${Q}` }

// Bản production đọc 30/11/2026 (chỉ đọc): 2845 = V684, 2847 = V685, element = V685, bộ cũ 28 / 30 không đổi.
const BLOCKS = {
  paste: { id: 2845, name: '[engine] fb_type_post_content', oldCode: V684.BLOCKS.paste.newCode, sourceId: 28, sourceMd5: 'd6c5e9a59ac466b0ba8101bf3f74d4a2' },
  click: { id: 2847, name: '[engine] fb_click_post_button', oldCode: V685.BLOCKS.click.newCode, sourceId: 30, sourceMd5: '4389c339487296b488aa010edb3ddcef' }
}
const EXPECT_OLD = { paste: 'cddbe17babe1a5cc3b63d346f6469246', click: '0394ac6695215fee0b03f55fec958a9f' }
const STEP_IDS = [2, 3]
for (const [k, b] of Object.entries(BLOCKS)) {
  b.oldMd5 = md5(b.oldCode)
  if (b.oldMd5 !== EXPECT_OLD[k]) throw new Error(`Block ${b.id}: bản gốc lệch bản production đã đọc`)
  b.edits = FIX.EDITS[k]
  b.newCode = FIX.applyEdits(b.oldCode, b.edits, `block ${b.id}`)
  for (const e of b.edits) if (b.newCode.split(e.to).length !== 2) throw new Error(`Block ${b.id}: đoạn mới phải có đúng một lần`)
  b.newMd5 = md5(b.newCode)
}
const ELEMENTS = V685.ELEMENT_UPDATES.map(u => ({ name: u.name, from: u.to, to: FIX.applyXPath(u.name, u.to) }))
const EXPECT_EL = { fb_post_button: '563a21b3f31824e14cf1a0ba32673640', GroupPostSubmitButtonAfterClick: '39f5c603ca657d8ac95ac9246c398d22' }
for (const e of ELEMENTS) if (md5(e.from) !== EXPECT_EL[e.name]) throw new Error(`Element ${e.name} lệch bản production đã đọc`)
const all = Object.values(BLOCKS)

const migration = `-- ${NAME}: sửa 4 chỗ block 2845 (dán nội dung) / 2847 (bấm Đăng) và nhánh nút "Gửi" của 2 element, tìm ra bằng kiểm thử lặp V684 + V685
-- (scripts/engine-v2-facebook/v684-v685-fuzz.cjs: DOM lỗi thật + nội dung bài thật + mô phỏng Facebook, có dữ liệu sai cố ý). Sinh bằng
-- scripts/build-v686-sql.cjs từ scripts/engine-v2-facebook/v686-fix.cjs, không sửa tay. Chỉ dữ liệu, không DDL. Bộ cũ 28 / 30 không đổi.
--   * Block 2845: đọc ô soạn đang hiện; khoá so nội dung không phụ thuộc NFD / NFC; nội dung chỉ có emoji vẫn so được; ô có sẵn bản nháp cùng nội
--     dung thì đếm số lần. Bản V684 dán lần hai (nội dung lặp đôi) ở cả 4 ca dù Facebook đã nhận lần đầu.
--   * Block 2847: chữ số đổi trong hộp không tính là Facebook nhận cú bấm (bản V685 không bấm lại khi hộp có bộ đếm % chạy).
--   * fb_post_button / GroupPostSubmitButtonAfterClick: nút "Gửi" chỉ trong hộp có công tắc "Đăng ẩn danh" (bản V685: hộp có công tắc bất kỳ).
-- Gỡ: ${ROLLBACK_NAME}.sql.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

DO $pre$
DECLARE v_n integer;
BEGIN
  IF to_regclass('supabase_migrations.schema_migrations') IS NOT NULL THEN
    IF EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE name LIKE 'migration_v686_%') THEN
      RAISE EXCEPTION 'V686: sổ migration đã có migration_v686_%%, không chạy lại';
    END IF;
  END IF;
${all.map(b => `  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = ${b.id} AND name = ${lit(b.name)} AND md5(code) = '${b.oldMd5}') THEN
    RAISE EXCEPTION 'V686: block ${b.id} khác bản đã đọc (md5 ${b.oldMd5}), đọc lại và sinh lại';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = ${b.sourceId} AND md5(code) = '${b.sourceMd5}') THEN
    RAISE EXCEPTION 'V686: block bộ cũ ${b.sourceId} khác bản đã đọc';
  END IF;`).join('\n')}
${ELEMENTS.map(e => `  IF NOT EXISTS (SELECT 1 FROM public.auto_elements WHERE name = ${lit(e.name)} AND md5(xpath) = '${md5(e.from)}') THEN
    RAISE EXCEPTION 'V686: element ${e.name} khác bản V685';
  END IF;`).join('\n')}
  SELECT count(*) INTO v_n FROM public.auto_engine_block_steps
   WHERE id IN (${STEP_IDS.join(', ')}) AND block_id = ${BLOCKS.click.id} AND reviewed_code_md5 = '${BLOCKS.click.oldMd5}';
  IF v_n <> ${STEP_IDS.length} THEN RAISE EXCEPTION 'V686: dòng danh mục bước ${STEP_IDS.join(' / ')} khác bản đã đọc'; END IF;
  SELECT count(*) INTO v_n FROM public.auto_engine_block_steps WHERE block_id IN (${BLOCKS.click.id}, ${BLOCKS.paste.id});
  IF v_n <> ${STEP_IDS.length} THEN RAISE EXCEPTION 'V686: số dòng danh mục bước của block ${BLOCKS.click.id} / ${BLOCKS.paste.id} khác bản đã đọc'; END IF;
END $pre$;

${all.map(b => b.edits.map(e => `UPDATE public.auto_blocks SET code = replace(code, ${dq(e.from)}, ${dq(e.to)}), updated_at = now()
 WHERE id = ${b.id} AND strpos(code, ${dq(e.to)}) = 0;`).join('\n')).join('\n')}
${ELEMENTS.map(e => `UPDATE public.auto_elements SET xpath = ${lit(e.to)} WHERE name = ${lit(e.name)} AND xpath = ${lit(e.from)};`).join('\n')}
UPDATE public.auto_engine_block_steps SET reviewed_code_md5 = '${BLOCKS.click.newMd5}', updated_at = now()
 WHERE id IN (${STEP_IDS.join(', ')}) AND block_id = ${BLOCKS.click.id} AND reviewed_code_md5 = '${BLOCKS.click.oldMd5}';

DO $post$
BEGIN
${all.map(b => `  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = ${b.id} AND md5(code) = '${b.newMd5}') THEN
    RAISE EXCEPTION 'V686 postflight: block ${b.id} không ra đúng bản mong đợi (md5 ${b.newMd5})';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = ${b.sourceId} AND md5(code) = '${b.sourceMd5}') THEN
    RAISE EXCEPTION 'V686 postflight: block bộ cũ ${b.sourceId} bị đổi';
  END IF;`).join('\n')}
${ELEMENTS.map(e => `  IF NOT EXISTS (SELECT 1 FROM public.auto_elements WHERE name = ${lit(e.name)} AND md5(xpath) = '${md5(e.to)}') THEN
    RAISE EXCEPTION 'V686 postflight: element ${e.name} không ra đúng bản mong đợi';
  END IF;`).join('\n')}
  IF EXISTS (SELECT 1 FROM public.auto_engine_block_steps WHERE block_id = ${BLOCKS.click.id} AND reviewed_code_md5 IS DISTINCT FROM '${BLOCKS.click.newMd5}') THEN
    RAISE EXCEPTION 'V686 postflight: danh mục bước của block ${BLOCKS.click.id} chưa ghi md5 mới';
  END IF;
END $post$;

COMMIT;
`

const rollback = `-- Gỡ ${NAME}: trả block ${all.map(b => b.id).join(' / ')}, 2 element và dòng danh mục bước ${STEP_IDS.join(' / ')} về bản V684 / V685. Chỉ chạy khi
-- đang đúng bản V686 (đã ai sửa sau V686 thì dừng). Sinh bằng scripts/build-v686-sql.cjs.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

DO $pre$
BEGIN
${all.map(b => `  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = ${b.id} AND md5(code) = '${b.newMd5}') THEN
    RAISE EXCEPTION 'Gỡ V686: block ${b.id} khác bản V686';
  END IF;`).join('\n')}
${ELEMENTS.map(e => `  IF NOT EXISTS (SELECT 1 FROM public.auto_elements WHERE name = ${lit(e.name)} AND md5(xpath) = '${md5(e.to)}') THEN
    RAISE EXCEPTION 'Gỡ V686: element ${e.name} khác bản V686';
  END IF;`).join('\n')}
END $pre$;

${all.map(b => [...b.edits].reverse().map(e => `UPDATE public.auto_blocks SET code = replace(code, ${dq(e.to)}, ${dq(e.from)}), updated_at = now()
 WHERE id = ${b.id};`).join('\n')).join('\n')}
${ELEMENTS.map(e => `UPDATE public.auto_elements SET xpath = ${lit(e.from)} WHERE name = ${lit(e.name)} AND xpath = ${lit(e.to)};`).join('\n')}
UPDATE public.auto_engine_block_steps SET reviewed_code_md5 = '${BLOCKS.click.oldMd5}', updated_at = now()
 WHERE id IN (${STEP_IDS.join(', ')}) AND block_id = ${BLOCKS.click.id} AND reviewed_code_md5 = '${BLOCKS.click.newMd5}';

DO $post$
BEGIN
  IF ${all.map(b => `NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = ${b.id} AND md5(code) = '${b.oldMd5}')`).join('\n     OR ')}
${ELEMENTS.map(e => `     OR NOT EXISTS (SELECT 1 FROM public.auto_elements WHERE name = ${lit(e.name)} AND md5(xpath) = '${md5(e.from)}')`).join('\n')}
     OR EXISTS (SELECT 1 FROM public.auto_engine_block_steps WHERE block_id = ${BLOCKS.click.id} AND reviewed_code_md5 IS DISTINCT FROM '${BLOCKS.click.oldMd5}') THEN
    RAISE EXCEPTION 'Gỡ V686: dữ liệu chưa về bản trước V686';
  END IF;
END $post$;

COMMIT;
`

const outputs = [[`migrations/${NAME}.sql`, migration], [`migrations/${ROLLBACK_NAME}.sql`, rollback]]
if (require.main === module) {
  const check = process.argv.includes('--check')
  for (const [file, sql] of outputs) {
    const target = path.join(ROOT, file)
    if (check) {
      if (!fs.existsSync(target) || fs.readFileSync(target, 'utf8') !== sql) throw new Error(`${file} lệch bộ sinh, chạy lại bộ sinh`)
    } else fs.writeFileSync(target, sql)
    console.log(`${check ? 'khớp' : 'đã ghi'} ${file} (md5 ${md5(sql)}, ${sql.length} byte)`)
  }
  for (const b of all) console.log(`block ${b.id}: ${b.oldMd5} -> ${b.newMd5}`)
  for (const e of ELEMENTS) console.log(`element ${e.name}: ${md5(e.from)} -> ${md5(e.to)}`)
}

module.exports = { NAME, ROLLBACK_NAME, BLOCKS, ELEMENTS, STEP_IDS, migration, rollback }
