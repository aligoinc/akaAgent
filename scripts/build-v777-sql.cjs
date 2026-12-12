// V777 (12/12/2026). Dựng trên V776 đang chạy ở khối 2885. Chỉ dữ liệu. Anh chốt 12/12 ("Chụp mọi lỗi").
// App chỉ chụp ảnh (khách bấm "Xem" ở tab Lịch sử chạy) khi khối báo lỗi hoặc trả ok:false. Tới V776, ba kết quả của khối trả về bình thường nên
// phần lớn không có ảnh: FB23 (không tìm thấy khách) và FB24 (không mở được đúng cuộc trò chuyện) chỉ có ảnh ở lượt lấy mẫu 1/3, hết hạn 00:00 VN
// 15/12; FB61 (trùng tên) không bao giờ có ảnh. V777: cả ba luôn trả ok:false, không còn lấy mẫu. ok:false không đổi mã, trạng thái, lịch sử,
// chuỗi lỗi (đã kiểm ở V772). Ảnh phải thấy đúng chỗ khách cần xem: FB23 và FB61 giữ ô tìm kiếm (lượt sau tự xoá trước khi tìm), FB24 gõ lại tên
// như lượt mẫu V775. Lượt gửi được, lỗi khối ném ra, upload / gửi thất bại không đổi.
'use strict'
const { createHash } = require('node:crypto')
const fs = require('node:fs')
const path = require('node:path')
const assert = require('node:assert/strict')
const { NEW_CODE: OLD_CODE, NEW_MD5: OLD_MD5 } = require('./build-v776-sql.cjs')
const { BLOCK: base } = require('./build-v773-sql.cjs')
const BLOCK = { ...base, oldMd5: OLD_MD5 }
const NAME = 'migration_v777_facebook_page_inbox_always_capture'
const ROLLBACK_NAME = NAME.replace('migration_', 'rollback_')
const md5 = s => createHash('md5').update(s).digest('hex')
assert.equal(OLD_MD5, 'e43d2545c61d468f104ba5a1c5cb3a53')

const edits = [
  [`// Desktop mới tự chụp. Desktop 11.8.0 chỉ chụp khi thấy ok:false: lấy mẫu có hạn, mã lỗi và chính sách không đổi.
const canCapture = typeof helpers.captureInboxSearchMiss === 'function'
const evidenceSample = every => !canCapture && Date.now() < 1797267600000 && Number(vars.inputDataId) % every === 0
  ? { ok: false, evidenceSample: true } : {}
`, `// Mọi lượt không gửi được (FB23, FB24, FB61) trả ok:false để app chụp ảnh sau khi khối kết thúc, khách bấm "Xem" ở tab Lịch sử chạy.
// ok:false không đổi mã, trạng thái, lịch sử, chuỗi lỗi.
const canCapture = typeof helpers.captureInboxSearchMiss === 'function'
const evidenceSample = () => ({ ok: false, evidenceSample: true })
`],
  ['    const sample = evidenceSample(shortName ? 10 : 3)\n', '    const sample = evidenceSample()\n'],
  [`    const duplicateMessage = 'Page có nhiều cuộc trò chuyện cùng tên với khách này, chưa gửi để tránh gửi nhầm người'
    return {
      error: duplicateMessage,`, `    const duplicateMessage = 'Page có nhiều cuộc trò chuyện cùng tên với khách này, chưa gửi để tránh gửi nhầm người'
    // Ảnh phải thấy các dòng trùng tên: giữ ô tìm kiếm. Lượt sau tự xoá ô này trước khi tìm.
    searchNeedsCleanup = false
    return {
      ...evidenceSample(), error: duplicateMessage,`],
  ['      ...(!changed ? evidenceSample(3) : {})\n', '      ...evidenceSample()\n'],
  ['  // Lượt lấy mẫu FB24 ở Desktop 11.8.0 (chụp sau khi khối kết thúc): gõ lại đúng chữ', '  // Lượt FB24 (app chụp sau khi khối kết thúc): gõ lại đúng chữ']
]
const apply = (code, changes) => changes.reduce((s, [from, to]) => {
  assert.equal(s.split(from).length, 2, 'Đoạn thay phải xuất hiện đúng một lần: ' + from.slice(0, 90))
  assert.ok(!(from + to).includes('$v777$'))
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
    `replace(${expr},\n$v777$${from}$v777$,\n$v777$${to}$v777$)`, 'code')
  return `-- ${undo ? 'Gỡ ' : ''}V777. Sinh bằng scripts/build-v777-sql.cjs. Chỉ dữ liệu, không đổi RPC hoặc tải lại schema.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';
DO $patch$
BEGIN
  ${undo ? '' : `IF to_regclass('supabase_migrations.schema_migrations') IS NOT NULL THEN
    IF EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE name LIKE 'migration\\_v777\\_%') THEN
      RAISE EXCEPTION 'V777 đã có trong sổ';
    END IF;
  END IF;`}
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks b JOIN public.auto_engine_block_copies c ON c.engine_block_id=b.id
      JOIN public.auto_blocks orig ON orig.id=c.source_block_id
      WHERE b.id=2885 AND b.name='[engine] fb_send_page_inbox_message' AND md5(b.code)='${before}'
        AND orig.id=2679 AND md5(orig.code)='${BLOCK.sourceMd5}' FOR UPDATE OF b, orig, c)
    OR (SELECT count(*) FROM public.auto_engine_block_steps WHERE block_id=2885) <> 1
    OR NOT EXISTS (SELECT 1 FROM public.auto_engine_block_steps WHERE block_id=2885 AND id=20
      AND action_code='fb_message_page_inbox_customer' AND commit_level=1 AND reviewed_code_md5='${before}' FOR UPDATE)
    THEN RAISE EXCEPTION 'V777: block hoặc bước đã thay đổi'; END IF;

  UPDATE public.auto_blocks SET updated_at=now(), code=${change}
    WHERE id=2885 AND md5(code)='${before}';
  UPDATE public.auto_engine_block_steps SET updated_at=now(), reviewed_code_md5='${after}'
    WHERE id=20 AND block_id=2885 AND reviewed_code_md5='${before}';
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks b JOIN public.auto_engine_block_steps s ON b.id=s.block_id
      WHERE b.id=2885 AND s.id=20 AND md5(b.code)='${after}' AND s.reviewed_code_md5=md5(b.code))
    THEN RAISE EXCEPTION 'V777: hậu kiểm block hoặc bước không khớp'; END IF;${undo ? `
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
  console.log('V777', NEW_MD5, md5(migration), md5(rollback))
}
module.exports = { NAME, ROLLBACK_NAME, OLD_CODE, NEW_CODE, NEW_MD5, BLOCK, edits, migration, rollback }
