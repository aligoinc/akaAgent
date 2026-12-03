#!/usr/bin/env node
// Sinh migration V709 + bản gỡ (03/12/2026; câu 26488 của bộ kiểm lỗi, anh duyệt "phần 1 + A"; docs/ENGINE_V2_FACEBOOK_PAGE_INBOX_SEARCH_CHECK_V709.md).
// Chỉ để điều tra FB23 (khách inbox Page không tìm thấy), không sửa gì cho khách: mã, câu, chính sách 356 giữ nguyên.
// Block "[engine] fb_send_page_inbox_message" (2885; bộ cũ 2679 không đổi), nhánh không tìm thấy khách:
//  1. Ghi `searchCheck` vào kết quả bước (auto_run_steps.output): số kết quả tìm kiếm ngay lúc đó và 2 giây sau, số kết quả trùng tên khi bỏ dấu / emoji /
//     khoảng trắng, số kết quả chứa tên, vòng tải đang hiện, tên có phải nhãn chung "Người dùng Facebook". Chỉ số đếm, không ghi tên ai. Không bấm gì thêm.
//  2. Lấy mẫu 1/10 lượt (mã data chia hết cho 10): trả thêm ok:false (app chụp ảnh + DOM như lỗi khác, cùng trần) và để nguyên ô tìm kiếm cho ảnh thấy kết quả
//     tìm; lượt data sau tự xoá ô tìm kiếm (prepareInboxSearch). Bộ dựng lịch sử Desktop vẫn ra 'không tồn tại' (out.ok !== true) nên vẫn FB23.
// Chỉ dữ liệu (không DDL, không nạp lại schema PostgREST), có hiệu lực mọi bản app chạy engine. Code block không ghi số migration.
// Code cũ = bản V690 (md5 trùng production đọc 03/12/2026).
//   node scripts/build-v709-sql.cjs   Kiểm: scripts/engine-v2-facebook/v709-smoke.cjs, desktop-fb-smoke.cjs (FB_DESKTOP_ONLY=V709)
'use strict'
const crypto = require('node:crypto')
const fs = require('node:fs')
const path = require('node:path')
const V690 = require('./build-v690-sql.cjs')

const ROOT = path.resolve(__dirname, '..')
const md5 = s => crypto.createHash('md5').update(s, 'utf8').digest('hex')
const NUMBER = 709
const NAME = 'migration_v709_engine_facebook_page_inbox_search_check'
const ROLLBACK_NAME = 'rollback_v709_engine_facebook_page_inbox_search_check'
const BLOCK = { id: V690.BLOCK.id, name: V690.BLOCK.name, sourceId: V690.BLOCK.sourceId, sourceMd5: V690.BLOCK.sourceMd5, oldMd5: V690.NEW_MD5 }
const STEP = V690.STEP
const OLD_CODE = V690.NEW_CODE
const LIVE_MD5 = '060031f3fb3c622b00db614169865a56' // block 2885 production đọc 03/12/2026 (= bản V690)
if (md5(OLD_CODE) !== LIVE_MD5) throw new Error(`Code V690 (${md5(OLD_CODE)}) khác block ${BLOCK.id} production (${LIVE_MD5})`)
/** Lấy mẫu theo mã data: 1 / SAMPLE_EVERY lượt không tìm thấy khách. */
const SAMPLE_EVERY = 10

const EDITS = [
  {
    why: 'trang: thêm thao tác đếm kết quả tìm kiếm (không bấm, không trả chữ)',
    from: `    if (action === 'clickExactSearchResult') {
`,
    to: `    if (action === 'searchStats') {
      const looseText = text => {
        let out = '';
        for (const ch of String(text || '').normalize('NFD').toLocaleLowerCase()) {
          const code = ch.codePointAt(0);
          if (code >= 0x300 && code <= 0x36f) continue;
          if (ch === 'đ') { out += 'd'; continue; }
          if ((ch >= '0' && ch <= '9') || ch.toLocaleUpperCase() !== ch.toLocaleLowerCase()) out += ch;
          else if (out && out[out.length - 1] !== ' ') out += ' ';
        }
        return out.trim();
      };
      const shown = el => !!el && el.isConnected && typeof el.getClientRects === 'function' && el.getClientRects().length > 0;
      const wanted = normalizeText(payload.name || '');
      const loose = looseText(payload.name || '');
      const items = all(payload.selector);
      const texts = items.map(el => String(el.innerText || el.textContent || ''));
      const looseItems = texts.map(looseText);
      return {
        count: items.length,
        visible: items.filter(shown).length,
        exact: texts.filter(text => normalizeText(text) === wanted).length,
        looseMatch: loose ? looseItems.filter(text => text === loose).length : 0,
        contains: loose ? looseItems.filter(text => text.length >= 3 && text !== loose && (text.includes(loose) || loose.includes(text))).length : 0,
        progressbars: all("//*[@role='progressbar']").filter(shown).length
      };
    }

    if (action === 'clickExactSearchResult') {
`
  },
  {
    why: 'không tìm thấy khách: ghi số kết quả tìm kiếm, lấy mẫu 1/10 lượt để có ảnh + DOM',
    from: `  if (!searchResult || searchResult.found !== true) {
    return { error: 'Không tìm thấy khách hàng trong inbox page', reason: 'not_found', customerName, customerPsid }
  }
`,
    to: `  if (!searchResult || searchResult.found !== true) {
    // Không thấy khách: ghi số kết quả tìm kiếm ngay lúc đó và 2 giây sau (chỉ số đếm, không ghi tên ai); không bấm gì thêm, vẫn báo không tìm thấy.
    const statsOf = stats => stats && typeof stats === 'object' ? { count: stats.count, visible: stats.visible, exact: stats.exact,
      looseMatch: stats.looseMatch, contains: stats.contains, progressbars: stats.progressbars } : null
    const searchCheck = { waitMs: stepMs + 3000,
      genericName: /^(người dùng facebook|facebook user)$/.test(normalizeInboxName(customerName).normalize('NFC').toLocaleLowerCase()) }
    searchCheck.now = statsOf(await dom('searchStats', { selector: searchResultXpath, name: customerName }).catch(() => null))
    try {
      await helpers.sleep(2000, signal)
      searchCheck.late = statsOf(await dom('searchStats', { selector: searchResultXpath, name: customerName }).catch(() => null))
    } catch (error) {
      if (!(signal && signal.aborted)) throw error
    }
    // Lấy mẫu theo mã data: báo bước lỗi để app chụp ảnh + DOM, và để nguyên ô tìm kiếm cho ảnh thấy kết quả tìm (lượt data sau tự xoá).
    const evidenceSample = Number(vars.inputDataId) % ${SAMPLE_EVERY} === 0
    if (evidenceSample) searchNeedsCleanup = false
    return { ...(evidenceSample ? { ok: false, evidenceSample: true } : {}),
      error: 'Không tìm thấy khách hàng trong inbox page', reason: 'not_found', customerName, customerPsid, searchCheck }
  }
`
  }
]

let code = OLD_CODE
for (const edit of EDITS) {
  const count = code.split(edit.from).length - 1
  if (count !== 1) throw new Error(`Sửa "${edit.why}": tìm thấy ${count} chỗ, cần đúng 1`)
  if (code.includes(edit.to)) throw new Error(`Sửa "${edit.why}": đoạn mới đã có`)
  code = code.replace(edit.from, () => edit.to)
}
const NEW_CODE = code
const NEW_MD5 = md5(NEW_CODE)
let back = NEW_CODE
for (const edit of [...EDITS].reverse()) {
  if (back.split(edit.to).length - 1 !== 1) throw new Error(`Gỡ "${edit.why}": đoạn mới không xuất hiện đúng một lần`)
  back = back.replace(edit.to, () => edit.from)
}
if (back !== OLD_CODE) throw new Error('Gỡ các chỗ sửa không ra đúng code cũ')
new (Object.getPrototypeOf(async function () {}).constructor)('page', 'helpers', 'vars', 'input', 'signal', NEW_CODE)
// Đoạn thêm vào script trong trang (template literal của page.evaluate): không có ${ hay dấu \ (template nuốt mất).
if (EDITS[0].to.includes('${') || EDITS[0].to.includes('\\')) throw new Error('Script trong trang có ${ hoặc dấu \\')
if (/v709/i.test(NEW_CODE)) throw new Error('Code block không được ghi số migration')
const TAG = '$v709$'
if (EDITS.some(e => e.from.includes(TAG) || e.to.includes(TAG))) throw new Error('Đoạn sửa chứa thẻ dollar-quote')

const sqlText = s => `'${String(s).replace(/'/g, "''")}'`
const quote = text => `${TAG}${text}${TAG}`
const nested = pairs => pairs.reduce((sql, [a, b]) => `replace(\n    ${sql},\n    ${quote(a)},\n    ${quote(b)})`, 'code')
const forward = nested(EDITS.map(e => [e.from, e.to]))
const backward = nested([...EDITS].reverse().map(e => [e.to, e.from]))
const blockGuard = (wantMd5, what) => `  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks b JOIN public.auto_engine_block_copies c ON c.engine_block_id = b.id
                  WHERE b.id = ${BLOCK.id} AND b.name = ${sqlText(BLOCK.name)} AND c.source_block_id = ${BLOCK.sourceId} AND md5(b.code) = '${wantMd5}') THEN
    RAISE EXCEPTION '${what}: block ${BLOCK.id} không đúng bản cần (md5 ${wantMd5})';
  END IF;
  IF (SELECT count(*) FROM public.auto_engine_block_steps WHERE block_id = ${BLOCK.id}) <> 1 OR NOT EXISTS (SELECT 1 FROM public.auto_engine_block_steps
       WHERE id = ${STEP.id} AND block_id = ${BLOCK.id} AND commit_level = ${STEP.commitLevel} AND reviewed_code_md5 = '${wantMd5}') THEN
    RAISE EXCEPTION '${what}: dòng danh mục bước của block ${BLOCK.id} khác bản đã đọc';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = ${BLOCK.sourceId} AND md5(code) = '${BLOCK.sourceMd5}') THEN
    RAISE EXCEPTION '${what}: block bộ cũ ${BLOCK.sourceId} khác bản đã đọc';
  END IF;`
const swap = (expr, fromMd5, toMd5) => `UPDATE public.auto_blocks SET updated_at = now(), code = ${expr}
 WHERE id = ${BLOCK.id} AND md5(code) = '${fromMd5}';
UPDATE public.auto_engine_block_steps SET reviewed_code_md5 = '${toMd5}', updated_at = now()
 WHERE id = ${STEP.id} AND block_id = ${BLOCK.id} AND reviewed_code_md5 = '${fromMd5}';`

const migration = `-- V${NUMBER} (03/12/2026): engine v2 Facebook, block "${BLOCK.name}" (${BLOCK.id}), nhánh không tìm thấy khách trong hộp thư Page (FB23): ghi số kết
-- quả tìm kiếm vào kết quả bước (chỉ số đếm, không tên) và lấy mẫu 1/${SAMPLE_EVERY} lượt để app chụp ảnh + DOM đúng lúc còn kết quả tìm. Chỉ để điều tra câu
-- 26488: mã lỗi, câu cho khách, chính sách giữ nguyên. Chỉ dữ liệu: code block ${BLOCK.id} và md5 đã duyệt của bước ${STEP.id}; bộ cũ (block ${BLOCK.sourceId}) không đổi.
-- Không DDL (PostgREST không nạp lại schema), có hiệu lực ngay ở mọi bản app chạy engine.
-- Sinh bằng: node scripts/build-v${NUMBER}-sql.cjs   Kiểm: scripts/engine-v2-facebook/v${NUMBER}-smoke.cjs   Gỡ: migrations/${ROLLBACK_NAME}.sql
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';
DO $pre$
BEGIN
  -- Hai IF lồng: một biểu thức AND vẫn phân tích bảng sổ cả khi to_regclass trả NULL (DB không có sổ).
  IF to_regclass('supabase_migrations.schema_migrations') IS NOT NULL THEN
    IF EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE name LIKE 'migration\\_v${NUMBER}\\_%') THEN
      RAISE EXCEPTION 'V${NUMBER} đã có trong sổ migration, không chạy lại';
    END IF;
  END IF;
${blockGuard(BLOCK.oldMd5, `V${NUMBER}`)}
END $pre$;

${swap(forward, BLOCK.oldMd5, NEW_MD5)}

DO $post$
BEGIN
${blockGuard(NEW_MD5, `V${NUMBER} sau khi sửa`)}
END $post$;
COMMIT;
`

const rollback = `-- Gỡ V${NUMBER}: trả code block ${BLOCK.id} và md5 bước ${STEP.id} về bản trước V${NUMBER} (bản V690). Chỉ chạy khi block đang đúng bản V${NUMBER} (ai sửa
-- sau V${NUMBER} thì dừng, không ghi đè). Chỉ dữ liệu. Sinh bằng scripts/build-v${NUMBER}-sql.cjs.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';
DO $pre$
BEGIN
${blockGuard(NEW_MD5, `Gỡ V${NUMBER}`)}
END $pre$;

${swap(backward, NEW_MD5, BLOCK.oldMd5)}

DO $done$
BEGIN
${blockGuard(BLOCK.oldMd5, `Gỡ V${NUMBER} xong`)}
  IF to_regclass('supabase_migrations.schema_migrations') IS NOT NULL THEN
    DELETE FROM supabase_migrations.schema_migrations WHERE name = '${NAME}';
  END IF;
END $done$;
COMMIT;
`

if (require.main === module) {
  if (process.argv.includes('--check')) {
    const same = fs.readFileSync(path.join(ROOT, `migrations/${NAME}.sql`), 'utf8') === migration
      && fs.readFileSync(path.join(ROOT, `migrations/${ROLLBACK_NAME}.sql`), 'utf8') === rollback
    console.log(same ? 'Khớp bộ sinh' : 'KHÁC bộ sinh')
    process.exit(same ? 0 : 1)
  }
  fs.writeFileSync(path.join(ROOT, `migrations/${NAME}.sql`), migration)
  fs.writeFileSync(path.join(ROOT, `migrations/${ROLLBACK_NAME}.sql`), rollback)
  console.log(`${NAME}.sql md5 ${md5(migration)}; ${ROLLBACK_NAME}.sql md5 ${md5(rollback)}; block ${BLOCK.id} ${BLOCK.oldMd5} → ${NEW_MD5}`)
}
module.exports = { NUMBER, NAME, ROLLBACK_NAME, BLOCK, STEP, SAMPLE_EVERY, EDITS, OLD_CODE, NEW_CODE, NEW_MD5, migration, rollback }
