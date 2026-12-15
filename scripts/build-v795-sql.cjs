// V795 (15/12/2026). Dựng trên V779 đang chạy ở khối 2885. Chỉ dữ liệu. Anh chốt 15/12 ("Làm đi").
// Ảnh + DOM chẩn đoán yêu cầu 120 / 121 (15/12): sau khi bấm kết quả tìm kiếm, danh sách hội thoại đã lọc chia mục "Cuộc trò chuyện trên Messenger"
// và "Bài viết & bình luận trên Facebook" (cuộc trò chuyện bình luận dưới bài của Page). Tới V779 khối đếm cả dòng bình luận:
// - khách có 1 cuộc trò chuyện Messenger và từng bình luận dưới bài: thấy 2–4 dòng đúng tên nên báo FB61 "trùng tên", không gửi (113 lượt 12–15/12);
// - khách chỉ có bình luận: danh sách còn 1 dòng, khối bấm vào, mở ra bài viết (ô nhập là "Bình luận dưới tên <Page>"), so tên không khớp nên FB24.
// Thêm: khung giữa đang mở bài viết thì đường dẫn tìm dòng khớp cả 32–43 bình luận trong bài (BizP13NInboxFBPostDetailView).
// V795: chỉ lấy dòng nằm trong danh sách hội thoại; bỏ dòng dưới mục bình luận / Instagram / WhatsApp (chỉ bỏ mục nhận ra chắc, mục lạ giữ
// như trước để giao diện tiếng Anh hay tiêu đề đổi chữ không làm mất hết dòng). Khách có 1 dòng Messenger thì gửi như thường; khách chỉ có bình
// luận thì không còn dòng, đi đường V779 (FB23 "Không tồn tại", có ảnh). Bước so tên khung chat vẫn là chốt cuối trước khi gửi.
'use strict'
const { createHash } = require('node:crypto')
const fs = require('node:fs')
const path = require('node:path')
const assert = require('node:assert/strict')
const { NEW_CODE: OLD_CODE, NEW_MD5: OLD_MD5 } = require('./build-v779-sql.cjs')
const { BLOCK: base } = require('./build-v773-sql.cjs')
const BLOCK = { ...base, oldMd5: OLD_MD5 }
const NAME = 'migration_v795_facebook_page_inbox_messenger_section'
const ROLLBACK_NAME = NAME.replace('migration_', 'rollback_')
const md5 = s => createHash('md5').update(s).digest('hex')
assert.equal(OLD_MD5, 'b9306b92d1e9460b5d68b4b5ccdf73e5')

const edits = [
  // Trong trang: chọn dòng.
  [`      const found = all(payload.selector).filter(isVisible);
      const rows = found.filter(row => !found.some(other => other !== row && other.contains(row)));`,
  `      const found = all(payload.selector).filter(isVisible);
      // Chỉ lấy dòng trong danh sách hội thoại: khung giữa đang mở một bài viết thì đường dẫn khớp cả các bình luận trong bài.
      const listBody = firstVisible("//*[@data-pagelet='GenericBizInboxThreadListViewBody']");
      const scoped = listBody ? found.filter(el => listBody.contains(el)) : found;
      const topRows = scoped.filter(row => !scoped.some(other => other !== row && other.contains(row)));
      // Danh sách đã lọc chia mục ("Cuộc trò chuyện trên Messenger", "Bài viết & bình luận trên Facebook"): tiêu đề mục là phần tử có chữ đứng đầu
      // khung cha của các dòng. Bỏ dòng dưới mục bình luận / Instagram / WhatsApp: mở ra bài viết hoặc hội thoại kênh khác, không nhắn Messenger được.
      // Mục khác và danh sách không có tiêu đề mục (chưa lọc) giữ như trước: tiêu đề đổi chữ thì tệ nhất như cũ, không bỏ hết dòng.
      const sectionOf = row => {
        for (const child of Array.from(row.parentElement ? row.parentElement.children : [])) {
          if (child === row) break;
          if (topRows.some(other => other === child || child.contains(other))) continue;
          const text = String(child.innerText || child.textContent || '').trim();
          if (text) return text;
        }
        return '';
      };
      const labels = topRows.map(sectionOf);
      const rows = topRows.filter((row, i) => !/bình luận|comment|instagram|whatsapp/.test(labels[i].normalize('NFC').toLocaleLowerCase()));
      const skipped = topRows.length - rows.length;
      const outside = found.length - scoped.length;`],
  [`      if (!target) return { ok: false, rows: rows.length, matches: named.length, itemBefore };`,
   `      if (!target) return { ok: false, rows: rows.length, matches: named.length, itemBefore, skipped, outside };`],
  [`      return { ok: clickSynthetic(target), rows: rows.length, matches: named.length, itemBefore,`,
   `      return { ok: clickSynthetic(target), rows: rows.length, matches: named.length, itemBefore, skipped, outside,`],
  // Khối: ghi số dòng bị bỏ để theo dõi.
  [`  const rowPick = { rows: 0, matches: 0, clicks: 0, waitMs: 0, single: false, opened: 'none' }`,
   `  const rowPick = { rows: 0, matches: 0, clicks: 0, waitMs: 0, single: false, opened: 'none', otherSection: 0, outsideList: 0 }`],
  [`    rowPick.matches = Number(picked.matches) || 0`,
   `    rowPick.matches = Number(picked.matches) || 0
    rowPick.otherSection = Number(picked.skipped) || 0
    rowPick.outsideList = Number(picked.outside) || 0`]
]
const apply = (code, changes) => changes.reduce((s, [from, to]) => {
  assert.equal(s.split(from).length, 2, 'Đoạn thay phải xuất hiện đúng một lần: ' + from.slice(0, 90))
  assert.ok(!(from + to).includes('$v795$'))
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
    `replace(${expr},\n$v795$${from}$v795$,\n$v795$${to}$v795$)`, 'code')
  return `-- ${undo ? 'Gỡ ' : ''}V795. Sinh bằng scripts/build-v795-sql.cjs. Chỉ dữ liệu, không đổi RPC hoặc tải lại schema.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';
DO $patch$
BEGIN
  ${undo ? '' : `IF to_regclass('supabase_migrations.schema_migrations') IS NOT NULL THEN
    IF EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE name LIKE 'migration\\_v795\\_%') THEN
      RAISE EXCEPTION 'V795 đã có trong sổ';
    END IF;
  END IF;`}
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks b JOIN public.auto_engine_block_copies c ON c.engine_block_id=b.id
      JOIN public.auto_blocks orig ON orig.id=c.source_block_id
      WHERE b.id=2885 AND b.name='[engine] fb_send_page_inbox_message' AND md5(b.code)='${before}'
        AND orig.id=2679 AND md5(orig.code)='${BLOCK.sourceMd5}' FOR UPDATE OF b, orig, c)
    OR (SELECT count(*) FROM public.auto_engine_block_steps WHERE block_id=2885) <> 1
    OR NOT EXISTS (SELECT 1 FROM public.auto_engine_block_steps WHERE block_id=2885 AND id=20
      AND action_code='fb_message_page_inbox_customer' AND commit_level=1 AND reviewed_code_md5='${before}' FOR UPDATE)
    THEN RAISE EXCEPTION 'V795: block hoặc bước đã thay đổi'; END IF;

  UPDATE public.auto_blocks SET updated_at=now(), code=${change}
    WHERE id=2885 AND md5(code)='${before}';
  UPDATE public.auto_engine_block_steps SET updated_at=now(), reviewed_code_md5='${after}'
    WHERE id=20 AND block_id=2885 AND reviewed_code_md5='${before}';
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks b JOIN public.auto_engine_block_steps s ON b.id=s.block_id
      WHERE b.id=2885 AND s.id=20 AND md5(b.code)='${after}' AND s.reviewed_code_md5=md5(b.code))
    THEN RAISE EXCEPTION 'V795: hậu kiểm block hoặc bước không khớp'; END IF;${undo ? `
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
  console.log('V795', NEW_MD5, md5(migration), md5(rollback))
}
module.exports = { NAME, ROLLBACK_NAME, OLD_CODE, NEW_CODE, NEW_MD5, BLOCK, edits, migration, rollback }
