// V775 (12/12/2026). Dựng trên V774 đang chạy ở khối 2885. Chỉ dữ liệu. Anh duyệt 12/12 ("Sửa chỗ chụp").
// Desktop 11.8.0 chụp ảnh + DOM của lượt FB24 được lấy mẫu sau khi khối kết thúc, mà khối xoá ô tìm kiếm trước bước xác minh tên, nên ảnh chỉ
// thấy danh sách đầy đủ và khung chat cũ, không thấy danh sách đã lọc lúc chọn dòng (yêu cầu chẩn đoán 110: không biết hai dòng trùng tên là ai).
// Lượt FB24 được lấy mẫu (đúng như V773: 1/3 theo mã data, tới EVIDENCE_UNTIL, chỉ Desktop chưa tự chụp) gõ lại đúng chữ đã tìm và bấm lại kết
// quả tìm kiếm trước khi trả kết quả. Kết quả đã chốt là FB24: không bấm dòng, không nhập, không gửi gì thêm; bước này lỗi thì bỏ qua. Lượt sau tự
// xoá ô tìm kiếm trước khi tìm (như mẫu FB23). Mọi lượt khác không đổi.
'use strict'
const { createHash } = require('node:crypto')
const fs = require('node:fs')
const path = require('node:path')
const assert = require('node:assert/strict')
const { NEW_CODE: OLD_CODE, NEW_MD5: OLD_MD5 } = require('./build-v774-sql.cjs')
const { BLOCK: base, EVIDENCE_UNTIL } = require('./build-v773-sql.cjs')
const BLOCK = { ...base, oldMd5: OLD_MD5 }
const NAME = 'migration_v775_facebook_page_inbox_fb24_evidence'
const ROLLBACK_NAME = NAME.replace('migration_', 'rollback_')
const md5 = s => createHash('md5').update(s).digest('hex')
assert.equal(OLD_MD5, 'd8aae106be2ab1f2cddf924567fd773f')

const edits = [
  ['  if (!verified) return stopUnverified()\n', `  // Lượt lấy mẫu FB24 ở Desktop 11.8.0 (chụp sau khi khối kết thúc): gõ lại đúng chữ đã tìm và bấm lại kết quả tìm kiếm để ảnh thấy danh sách
  // đang lọc như lúc chọn dòng (khối đã xoá ô tìm kiếm trước bước xác minh tên). Kết quả đã chốt là FB24: không bấm dòng, không nhập, không gửi gì
  // thêm; lỗi ở bước này bỏ qua. Lượt sau tự xoá ô tìm kiếm trước khi tìm.
  async function refilterForEvidence() {
    try {
      const text = searchExtra.searchRetry && searchExtra.searchRetry.kind === 'short'
        ? nameWords[0] + ' ' + nameWords[nameWords.length - 1] : customerName
      const typed = await dom('setSearchText', { selector: searchInputXpath, text })
      if (!typed || typed.found !== true) return
      await helpers.sleep(stepMs + 3000, signal)
      await dom('clickExactSearchResult', { ...searchQuery, unique: !!searchExtra.searchRetry })
      await helpers.sleep(stepMs + 6000, signal)
    } catch (error) {}
  }
  if (!verified) {
    const unverified = stopUnverified()
    if (unverified.evidenceSample) await refilterForEvidence()
    return unverified
  }
`]
]
const apply = (code, changes) => changes.reduce((s, [from, to]) => {
  assert.equal(s.split(from).length, 2, 'Đoạn thay phải xuất hiện đúng một lần: ' + from.slice(0, 90))
  assert.ok(!(from + to).includes('$v775$'))
  return s.replace(from, () => to)
}, code)
const reverse = [...edits].reverse().map(([from, to]) => [to, from])
const NEW_CODE = apply(OLD_CODE, edits)
const NEW_MD5 = md5(NEW_CODE)
assert.equal(apply(NEW_CODE, reverse), OLD_CODE)
new (Object.getPrototypeOf(async function () {}).constructor)('page', 'helpers', 'vars', 'input', 'signal', NEW_CODE)

function sql(undo) {
  const [before, after] = undo ? [NEW_MD5, BLOCK.oldMd5] : [BLOCK.oldMd5, NEW_MD5]
  const change = (undo ? reverse : edits).reduce((expr, [from, to]) =>
    `replace(${expr},\n$v775$${from}$v775$,\n$v775$${to}$v775$)`, 'code')
  return `-- ${undo ? 'Gỡ ' : ''}V775. Sinh bằng scripts/build-v775-sql.cjs. Chỉ dữ liệu, không đổi RPC hoặc tải lại schema.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';
DO $patch$
BEGIN
  ${undo ? '' : `IF to_regclass('supabase_migrations.schema_migrations') IS NOT NULL THEN
    IF EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE name LIKE 'migration\\_v775\\_%') THEN
      RAISE EXCEPTION 'V775 đã có trong sổ';
    END IF;
  END IF;`}
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks b JOIN public.auto_engine_block_copies c ON c.engine_block_id=b.id
      JOIN public.auto_blocks orig ON orig.id=c.source_block_id
      WHERE b.id=2885 AND b.name='[engine] fb_send_page_inbox_message' AND md5(b.code)='${before}'
        AND orig.id=2679 AND md5(orig.code)='${BLOCK.sourceMd5}' FOR UPDATE OF b, orig, c)
    OR (SELECT count(*) FROM public.auto_engine_block_steps WHERE block_id=2885) <> 1
    OR NOT EXISTS (SELECT 1 FROM public.auto_engine_block_steps WHERE block_id=2885 AND id=20
      AND action_code='fb_message_page_inbox_customer' AND commit_level=1 AND reviewed_code_md5='${before}' FOR UPDATE)
    THEN RAISE EXCEPTION 'V775: block hoặc bước đã thay đổi'; END IF;

  UPDATE public.auto_blocks SET updated_at=now(), code=${change}
    WHERE id=2885 AND md5(code)='${before}';
  UPDATE public.auto_engine_block_steps SET updated_at=now(), reviewed_code_md5='${after}'
    WHERE id=20 AND block_id=2885 AND reviewed_code_md5='${before}';
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks b JOIN public.auto_engine_block_steps s ON b.id=s.block_id
      WHERE b.id=2885 AND s.id=20 AND md5(b.code)='${after}' AND s.reviewed_code_md5=md5(b.code))
    THEN RAISE EXCEPTION 'V775: hậu kiểm block hoặc bước không khớp'; END IF;${undo ? `
  IF to_regclass('supabase_migrations.schema_migrations') IS NOT NULL THEN
    DELETE FROM supabase_migrations.schema_migrations WHERE name='${NAME}';
  END IF;` : ''}
END $patch$;
COMMIT;
`.replace(/\n +\n/g, '\n\n')
}

const migration = sql(false)
const rollback = sql(true)
if (require.main === module) {
  for (const [name, body] of [[NAME, migration], [ROLLBACK_NAME, rollback]]) {
    const file = path.join(__dirname, '..', 'migrations', name + '.sql')
    if (process.argv.includes('--check')) assert.equal(fs.readFileSync(file, 'utf8'), body)
    else fs.writeFileSync(file, body)
  }
  console.log('V775', NEW_MD5, md5(migration), md5(rollback))
}
module.exports = { NAME, ROLLBACK_NAME, OLD_CODE, NEW_CODE, NEW_MD5, BLOCK, EVIDENCE_UNTIL, edits, migration, rollback }
