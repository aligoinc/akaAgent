#!/usr/bin/env node
// Sinh migration V684 (29/11/2026; anh yêu cầu chỉ sửa lỗi đã có ảnh + DOM ở nhiều lượt; docs/ENGINE_V2_FACEBOOK_ERROR_REVIEW_20261129.md mục 7).
// Hai block "[engine]" đăng bài (bộ cũ 28 / 30 không đổi):
//   * 2847 fb_click_post_button (workflow 321 đăng nhóm, 328 trang cá nhân):
//       - FB42 "Form đăng bài chưa đóng" (ảnh + DOM yêu cầu 46, 4 lượt ngày 28/11): hộp Tạo bài viết còn nguyên nội dung + ảnh, nút Đăng bấm
//         được, không chữ nào của Facebook, không "Đang đăng" ⇒ Facebook không nhận cú bấm. Nay: chờ nút hết khoá / hộp hết tải trước khi bấm
//         (quá trần vẫn bấm như cũ); sau mỗi cú bấm chờ tối đa 8 giây xem hộp có đổi không, không đổi thì bấm lại, tối đa 3 lần bấm.
//       - Trang cá nhân "waitForSelector timeout: {fb_post_button}" (ảnh + DOM yêu cầu 47, 3 lượt ngày 28/11): sau nút Tiếp, bảng
//         "Cài đặt bài viết" còn khung xám khi hết 2 + 10 giây. Nay chờ nút Đăng 45 giây khi đã bấm Tiếp.
//   * 2845 fb_type_post_content: FB44 "Facebook không nhận nội dung HTML đã paste" (ảnh + DOM yêu cầu 23 / 24, 2 tổ chức): nội dung đã vào ô
//     (lặp đôi vì block dán lần hai) nhưng bước kiểm 750 ms của pageController báo sai. Nay trước khi dán lại / trước khi báo lỗi, chờ tối đa
//     8 giây xem nội dung đã vào ô chưa.
// Chỉ dữ liệu (không DDL, không nạp lại schema PostgREST), có hiệu lực mọi bản app chạy engine (block đọc từ DB mỗi lượt). Dòng danh mục bước
// của 2847 (id 2, 3) ghi md5 mới, nếu không Desktop hạ cú bấm Đăng về mức 1.
//   node scripts/build-v684-sql.cjs            ghi migration + bản gỡ
//   node scripts/build-v684-sql.cjs --check    chỉ kiểm file đang có khớp bộ sinh
'use strict'
const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')

const ROOT = path.resolve(__dirname, '..')
const NAME = 'migration_v684_engine_facebook_post_click_paste_verify'
const ROLLBACK_NAME = 'rollback_v684_engine_facebook_post_click_paste_verify'
const md5 = text => crypto.createHash('md5').update(text, 'utf8').digest('hex')
const lit = text => text == null ? 'NULL' : `'${String(text).replace(/'/g, "''")}'`
const LIVE = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures/engine-v2-facebook/v684-live-20261129.json'), 'utf8'))
const fragment = name => fs.readFileSync(path.join(__dirname, 'engine-v2-facebook', name), 'utf8')

const BLOCKS = {
  paste: { id: 2845, name: '[engine] fb_type_post_content', sourceId: 28, oldMd5: 'd6c5e9a59ac466b0ba8101bf3f74d4a2',
    sourceMd5: 'd6c5e9a59ac466b0ba8101bf3f74d4a2' },
  click: { id: 2847, name: '[engine] fb_click_post_button', sourceId: 30, oldMd5: '4389c339487296b488aa010edb3ddcef',
    sourceMd5: '4389c339487296b488aa010edb3ddcef' }
}
const STEP_IDS = [2, 3]

for (const block of Object.values(BLOCKS)) {
  const live = LIVE.blocks.find(b => b.id === block.id)
  if (!live || live.name !== block.name || md5(live.code) !== block.oldMd5) throw new Error(`Fixture block ${block.id} lệch`)
  const source = LIVE.sourceBlocks.find(b => b.id === block.sourceId)
  if (!source || source.md5 !== block.sourceMd5) throw new Error(`Fixture block bộ cũ ${block.sourceId} lệch`)
  block.oldCode = live.code
}
if (LIVE.steps.length !== 2 || LIVE.steps.some(s => !STEP_IDS.includes(s.id) || s.block_id !== BLOCKS.click.id
  || s.reviewed_code_md5 !== BLOCKS.click.oldMd5 || s.commit_level !== 2)) throw new Error('Fixture dòng danh mục bước lệch')
const nodeKeys = LIVE.nodes.map(n => `${n.wf}:${n.node}:${n.blockId}`).sort()
if (JSON.stringify(nodeKeys) !== JSON.stringify(['321:click_post:2847', '321:type_content:2845', '328:click_post:2847', '328:type_content:2845'])) {
  throw new Error('Fixture: block 2845 / 2847 phải chỉ ở node type_content / click_post của workflow 321 và 328')
}

const EDITS = {
  paste: [{
    from: [
      '  try {',
      "    await page.paste(dialog, text, { mimeType: 'text/html' })",
      '  } catch (e) {',
      '    if (signal && signal.aborted) throw e',
      "    await page.paste(dialog, text, { mimeType: 'text/html' })",
      '  }',
      ''
    ].join('\n'),
    to: fragment('v684-paste.fragment.js')
  }, {
    from: 'return { typed: true, content: text, rewrittenContent: shouldRewriteContentEachRun }\n',
    to: 'return { typed: true, content: text, rewrittenContent: shouldRewriteContentEachRun, pasteCheck: vars.facebookPasteCheck || null }\n'
  }],
  click: [{
    from: [
      "const btn = await helpers.element('fb_post_button')",
      'await page.waitForSelector(btn, { timeout: 10000 })',
      'await page.click(btn)',
      'vars.facebookPostPublishStartedAt = Date.now()',
      ''
    ].join('\n'),
    to: fragment('v684-click-post.fragment.js')
  }, {
    from: '      return { ok: true, posted: true, submitClosed: true, publishTimeoutMs }\n',
    to: '      return { ok: true, posted: true, submitClosed: true, publishTimeoutMs, postClicks }\n'
  }, {
    from: 'return { posted: true }\n',
    to: 'return { posted: true, postClicks }\n'
  }]
}

const Q = '$v684$'
for (const [key, block] of Object.entries(BLOCKS)) {
  let code = block.oldCode
  for (const edit of EDITS[key]) {
    if (code.split(edit.from).length !== 2) throw new Error(`Block ${block.id}: đoạn code cần sửa phải xuất hiện đúng một lần`)
    code = code.replace(edit.from, () => edit.to)
  }
  for (const edit of EDITS[key]) if (code.split(edit.to).length !== 2) throw new Error(`Block ${block.id}: đoạn code mới phải xuất hiện đúng một lần`)
  for (const text of [block.oldCode, code, ...EDITS[key].flatMap(e => [e.from, e.to])]) if (text.includes(Q)) throw new Error('Code chứa $v684$')
  block.newCode = code
  block.newMd5 = md5(code)
}
const dq = text => `${Q}${text}${Q}`
const allBlocks = Object.entries(BLOCKS)

const migration = `-- ${NAME}: đăng bài Facebook (engine v2) chờ nút Đăng bấm được, bấm lại khi Facebook không nhận cú bấm, chờ bảng "Cài đặt bài viết"
-- tải xong, và không dán nội dung định dạng lần hai khi nội dung đã vào ô. Anh yêu cầu 29/11/2026 chỉ sửa lỗi đã có ảnh + DOM ở nhiều lượt
-- (docs/ENGINE_V2_FACEBOOK_ERROR_REVIEW_20261129.md mục 7). Sinh bằng scripts/build-v684-sql.cjs (nguồn kiểm
-- scripts/fixtures/engine-v2-facebook/v684-live-20261129.json), không sửa tay. Chỉ dữ liệu, không DDL (không nạp lại schema PostgREST).
--   * Block ${BLOCKS.click.id} (bộ cũ ${BLOCKS.click.sourceId} không đổi): FB42 đăng nhóm (ảnh + DOM yêu cầu 46) và trang cá nhân hết giờ chờ nút Đăng
--     (ảnh + DOM yêu cầu 47). Dòng danh mục bước ${STEP_IDS.join(', ')} ghi md5 mới.
--   * Block ${BLOCKS.paste.id} (bộ cũ ${BLOCKS.paste.sourceId} không đổi): FB44 dán nội dung định dạng (ảnh + DOM yêu cầu 23 / 24).
-- Gỡ: ${ROLLBACK_NAME}.sql.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

DO $pre$
DECLARE v_n integer;
BEGIN
  IF to_regclass('supabase_migrations.schema_migrations') IS NOT NULL THEN
    IF EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE name LIKE 'migration_v684_%') THEN
      RAISE EXCEPTION 'V684: sổ migration đã có migration_v684_%%, không chạy lại';
    END IF;
  END IF;
${allBlocks.map(([, b]) => `  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = ${b.id} AND name = ${lit(b.name)} AND md5(code) = '${b.oldMd5}') THEN
    RAISE EXCEPTION 'V684: block ${b.id} khác bản đã đọc (md5 ${b.oldMd5}), đọc lại và sinh lại';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = ${b.sourceId} AND md5(code) = '${b.sourceMd5}') THEN
    RAISE EXCEPTION 'V684: block bộ cũ ${b.sourceId} khác bản đã đọc';
  END IF;`).join('\n')}
  SELECT count(*) INTO v_n FROM public.auto_engine_block_steps WHERE block_id = ${BLOCKS.click.id};
  IF v_n <> ${STEP_IDS.length} THEN RAISE EXCEPTION 'V684: block ${BLOCKS.click.id} có % dòng danh mục bước, cần ${STEP_IDS.length}', v_n; END IF;
  SELECT count(*) INTO v_n FROM public.auto_engine_block_steps
   WHERE id IN (${STEP_IDS.join(', ')}) AND block_id = ${BLOCKS.click.id} AND commit_level = 2 AND reviewed_code_md5 = '${BLOCKS.click.oldMd5}';
  IF v_n <> ${STEP_IDS.length} THEN RAISE EXCEPTION 'V684: dòng danh mục bước ${STEP_IDS.join(' / ')} khác bản đã đọc'; END IF;
  IF EXISTS (SELECT 1 FROM public.auto_engine_block_steps WHERE block_id = ${BLOCKS.paste.id}) THEN
    RAISE EXCEPTION 'V684: block ${BLOCKS.paste.id} đã có dòng danh mục bước, đọc lại';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_elements WHERE name = 'fb_post_button')
     OR NOT EXISTS (SELECT 1 FROM public.auto_elements WHERE name = 'fb_composer_dialog') THEN
    RAISE EXCEPTION 'V684: thiếu element fb_post_button / fb_composer_dialog';
  END IF;
END $pre$;

${allBlocks.map(([key, b]) => EDITS[key].map(e => `UPDATE public.auto_blocks SET code = replace(code, ${dq(e.from)}, ${dq(e.to)}), updated_at = now()
 WHERE id = ${b.id} AND strpos(code, ${dq(e.to)}) = 0;`).join('\n')).join('\n')}
UPDATE public.auto_engine_block_steps SET reviewed_code_md5 = '${BLOCKS.click.newMd5}', updated_at = now()
 WHERE id IN (${STEP_IDS.join(', ')}) AND block_id = ${BLOCKS.click.id} AND reviewed_code_md5 = '${BLOCKS.click.oldMd5}';

DO $post$
BEGIN
${allBlocks.map(([, b]) => `  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = ${b.id} AND md5(code) = '${b.newMd5}') THEN
    RAISE EXCEPTION 'V684 postflight: code block ${b.id} không ra đúng bản mong đợi (md5 ${b.newMd5})';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = ${b.sourceId} AND md5(code) = '${b.sourceMd5}') THEN
    RAISE EXCEPTION 'V684 postflight: block bộ cũ ${b.sourceId} bị đổi';
  END IF;`).join('\n')}
  IF EXISTS (SELECT 1 FROM public.auto_engine_block_steps WHERE block_id = ${BLOCKS.click.id} AND reviewed_code_md5 IS DISTINCT FROM '${BLOCKS.click.newMd5}') THEN
    RAISE EXCEPTION 'V684 postflight: danh mục bước của block ${BLOCKS.click.id} chưa ghi md5 mới';
  END IF;
END $post$;

COMMIT;
`

const rollback = `-- Gỡ ${NAME}: trả block ${allBlocks.map(([, b]) => b.id).join(' / ')} và dòng danh mục bước ${STEP_IDS.join(' / ')} về bản trước V684. Chỉ chạy khi cả hai
-- block đang đúng bản V684 (đã ai sửa sau V684 thì dừng, không ghi đè). Sinh bằng scripts/build-v684-sql.cjs.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

DO $pre$
BEGIN
${allBlocks.map(([, b]) => `  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = ${b.id} AND md5(code) = '${b.newMd5}') THEN
    RAISE EXCEPTION 'Gỡ V684: block ${b.id} khác bản V684 (md5 ${b.newMd5})';
  END IF;`).join('\n')}
END $pre$;

${allBlocks.map(([key, b]) => [...EDITS[key]].reverse().map(e => `UPDATE public.auto_blocks SET code = replace(code, ${dq(e.to)}, ${dq(e.from)}), updated_at = now()
 WHERE id = ${b.id};`).join('\n')).join('\n')}
UPDATE public.auto_engine_block_steps SET reviewed_code_md5 = '${BLOCKS.click.oldMd5}', updated_at = now()
 WHERE id IN (${STEP_IDS.join(', ')}) AND block_id = ${BLOCKS.click.id} AND reviewed_code_md5 = '${BLOCKS.click.newMd5}';

DO $post$
BEGIN
  IF ${allBlocks.map(([, b]) => `NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = ${b.id} AND md5(code) = '${b.oldMd5}')`).join('\n     OR ')}
     OR EXISTS (SELECT 1 FROM public.auto_engine_block_steps WHERE block_id = ${BLOCKS.click.id} AND reviewed_code_md5 IS DISTINCT FROM '${BLOCKS.click.oldMd5}') THEN
    RAISE EXCEPTION 'Gỡ V684: dữ liệu chưa về bản trước V684';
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
    } else {
      fs.writeFileSync(target, sql)
    }
    console.log(`${check ? 'khớp' : 'đã ghi'} ${file} (md5 ${md5(sql)})`)
  }
  for (const [, b] of allBlocks) console.log(`block ${b.id}: ${b.oldMd5} -> ${b.newMd5}`)
}

module.exports = { NAME, ROLLBACK_NAME, BLOCKS, STEP_IDS, EDITS, LIVE, migration, rollback }
