// V779 (13/12/2026). Dựng trên V777 đang chạy ở khối 2885. Chỉ dữ liệu. Anh chốt 13/12 ("Làm đi").
// Tìm tên khách ra người trong mục "Mọi người", nhưng bấm vào thì danh sách hội thoại trống: Page không còn cuộc trò chuyện nào để mở với người này
// (ảnh chẩn đoán yêu cầu 117, chiến dịch 75212). Tới V777 khối vẫn đi tiếp tới bước đọc tên khung chat, khung chat còn là khách trước nên báo FB24
// "Không mở được đúng cuộc trò chuyện", trạng thái "Thất bại". V779: danh sách trống thì dừng ngay ở bước chọn dòng và báo như không tìm thấy khách
// (FB23, trạng thái "Không tồn tại": không tính lượt, không cộng chuỗi lỗi, như FB24), giữ ô tìm kiếm để ảnh thấy tên khách cạnh danh sách trống.
// Danh sách có dòng mà không dòng nào đúng tên khách vẫn là FB24 như cũ. Từ V773 tới 13/12, 19/19 lượt danh sách trống không gửi được.
'use strict'
const { createHash } = require('node:crypto')
const fs = require('node:fs')
const path = require('node:path')
const assert = require('node:assert/strict')
const { NEW_CODE: OLD_CODE, NEW_MD5: OLD_MD5 } = require('./build-v777-sql.cjs')
const { BLOCK: base } = require('./build-v773-sql.cjs')
const BLOCK = { ...base, oldMd5: OLD_MD5 }
const NAME = 'migration_v779_facebook_page_inbox_empty_list_not_found'
const ROLLBACK_NAME = NAME.replace('migration_', 'rollback_')
const md5 = s => createHash('md5').update(s).digest('hex')
assert.equal(OLD_MD5, '0f83af6ee4520a7012111c25ca70f26d')

const edits = [
  [`  if (picked) {
    await helpers.sleep(3000, signal)
    rowPick.opened = await openedState(picked)`, `  // Tìm ra người mà bấm vào thì danh sách không có cuộc trò chuyện nào: Page không còn cuộc trò chuyện với người này. Báo như không tìm thấy khách
  // (FB23, trạng thái "Không tồn tại"). Ảnh phải thấy tên khách trong ô tìm kiếm cạnh danh sách trống: giữ ô tìm kiếm, lượt sau tự xoá trước khi tìm.
  // Chưa nhập hay gửi gì. Danh sách có dòng mà không dòng nào đúng tên khách thì đi tiếp như cũ.
  if (!picked && rowPick.rows === 0) {
    if (canCapture) await helpers.captureInboxSearchMiss().catch(() => null)
    throwIfCancelled()
    searchNeedsCleanup = false
    return { error: 'Không tìm thấy khách hàng trong inbox page', reason: 'not_found', emptyList: true, customerName, customerPsid, ...searchExtra, ...evidenceSample() }
  }
  if (picked) {
    await helpers.sleep(3000, signal)
    rowPick.opened = await openedState(picked)`]
]
const apply = (code, changes) => changes.reduce((s, [from, to]) => {
  assert.equal(s.split(from).length, 2, 'Đoạn thay phải xuất hiện đúng một lần: ' + from.slice(0, 90))
  assert.ok(!(from + to).includes('$v779$'))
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
    `replace(${expr},\n$v779$${from}$v779$,\n$v779$${to}$v779$)`, 'code')
  return `-- ${undo ? 'Gỡ ' : ''}V779. Sinh bằng scripts/build-v779-sql.cjs. Chỉ dữ liệu, không đổi RPC hoặc tải lại schema.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';
DO $patch$
BEGIN
  ${undo ? '' : `IF to_regclass('supabase_migrations.schema_migrations') IS NOT NULL THEN
    IF EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE name LIKE 'migration\\_v779\\_%') THEN
      RAISE EXCEPTION 'V779 đã có trong sổ';
    END IF;
  END IF;`}
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks b JOIN public.auto_engine_block_copies c ON c.engine_block_id=b.id
      JOIN public.auto_blocks orig ON orig.id=c.source_block_id
      WHERE b.id=2885 AND b.name='[engine] fb_send_page_inbox_message' AND md5(b.code)='${before}'
        AND orig.id=2679 AND md5(orig.code)='${BLOCK.sourceMd5}' FOR UPDATE OF b, orig, c)
    OR (SELECT count(*) FROM public.auto_engine_block_steps WHERE block_id=2885) <> 1
    OR NOT EXISTS (SELECT 1 FROM public.auto_engine_block_steps WHERE block_id=2885 AND id=20
      AND action_code='fb_message_page_inbox_customer' AND commit_level=1 AND reviewed_code_md5='${before}' FOR UPDATE)
    THEN RAISE EXCEPTION 'V779: block hoặc bước đã thay đổi'; END IF;

  UPDATE public.auto_blocks SET updated_at=now(), code=${change}
    WHERE id=2885 AND md5(code)='${before}';
  UPDATE public.auto_engine_block_steps SET updated_at=now(), reviewed_code_md5='${after}'
    WHERE id=20 AND block_id=2885 AND reviewed_code_md5='${before}';
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks b JOIN public.auto_engine_block_steps s ON b.id=s.block_id
      WHERE b.id=2885 AND s.id=20 AND md5(b.code)='${after}' AND s.reviewed_code_md5=md5(b.code))
    THEN RAISE EXCEPTION 'V779: hậu kiểm block hoặc bước không khớp'; END IF;${undo ? `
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
  console.log('V779', NEW_MD5, md5(migration), md5(rollback))
}
module.exports = { NAME, ROLLBACK_NAME, OLD_CODE, NEW_CODE, NEW_MD5, BLOCK, edits, migration, rollback }
