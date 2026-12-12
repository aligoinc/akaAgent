// V773 (12/12/2026). Dựng trên V772 đang chạy ở khối 2885. Chỉ dữ liệu. Anh duyệt 12/12 ("Làm đi").
// 1. Mở hội thoại bằng dòng có đúng tên khách thay vì bấm mù dòng đầu danh sách. Số đo từ lúc áp dụng V772: 6 / 10 lượt FB24 là khung chat
//    vẫn là khách của lượt ngay trước. Danh sách xếp theo tin mới nhất nên khách vừa được nhắn nằm trên cùng; danh sách chưa lọc xong thì
//    dòng đầu là người đó. Thử trên Page thật 12/12: dòng của danh sách đầy đủ có tên và data-maiba-contact-id (= selected_item_id khi mở),
//    dòng sau khi lọc chỉ có tên; bấm đúng dòng thì 0,1 giây sau địa chỉ trang và tên khung chat đều đổi.
//    Bấm xong mà địa chỉ trang chưa sang hội thoại khác thì bấm lại đúng dòng đó một lần. Không có dòng nào đúng tên thì không bấm, trừ khi
//    danh sách chỉ còn đúng một dòng (đã lọc). Bước xác minh tên sau đó giữ nguyên.
// 2. So tên khung chat không phân biệt chữ hoa / thường, như ô tìm kiếm (1 / 10 lượt FB24 chỉ khác hoa thường). Áp cả cho chốt trước khi
//    nhập / gửi, không thì lượt đã xác minh xong sẽ báo lỗi ở chốt sau.
// 3. Desktop 11.8.0: lấy mẫu ảnh + DOM cho mọi FB24 (V772 chỉ lấy khi đã mở lại khung chat), cùng hạn EVIDENCE_UNTIL. Desktop mới tự chụp FB24.
'use strict'
const { createHash } = require('node:crypto')
const fs = require('node:fs')
const path = require('node:path')
const assert = require('node:assert/strict')
const { NEW_CODE: OLD_CODE, BLOCK: base, EVIDENCE_UNTIL } = require('./build-v772-sql.cjs')
const BLOCK = { ...base, oldMd5: 'e653b7c1a5b98a3b94acd30862a2d0fa' }
const NAME = 'migration_v773_facebook_page_inbox_row_pick'
const ROLLBACK_NAME = NAME.replace('migration_', 'rollback_')
const md5 = s => createHash('md5').update(s).digest('hex')
assert.equal(md5(OLD_CODE), BLOCK.oldMd5)

const insert = (anchor, prefix) => [anchor, prefix + anchor]

const edits = [
  // ---- So tên không phân biệt hoa thường.
  ['const isSameInboxName = (left, right) => normalizeInboxName(left) === normalizeInboxName(right)',
    `// Ô tìm kiếm không phân biệt chữ hoa / thường, tên trên khung chat cũng vậy.
const isSameInboxName = (left, right) => normalizeInboxName(left).toLocaleLowerCase() === normalizeInboxName(right).toLocaleLowerCase()`],
  ['      return current.ok && !current.loading && current.text === payload.expectedName &&',
    "      return current.ok && !current.loading && current.text.toLocaleLowerCase() === String(payload.expectedName || '').toLocaleLowerCase() &&"],

  // ---- Trong trang: tìm và bấm dòng hội thoại theo tên.
  insert("    if (action === 'clickFirst') {", String.raw`    // Dòng hội thoại có đúng tên khách (bỏ emoji, không phân biệt hoa thường). Chỉ bấm khi đúng một dòng khớp, hoặc danh sách chỉ còn
    // một dòng (đã lọc) và bước gọi cho phép. Danh sách chưa lọc xong thì dòng đầu là khách vừa nhắn, không được bấm mù.
    if (action === 'pickConversationRow') {
      const wanted = normalizeText(payload.name || '');
      const found = all(payload.selector).filter(isVisible);
      const rows = found.filter(row => !found.some(other => other !== row && other.contains(row)));
      const named = rows.filter(row => [row].concat(Array.from(row.querySelectorAll('*')))
        .some(el => normalizeText(el.innerText || el.textContent || '') === wanted));
      const itemBefore = selectedItem();
      // Dòng duy nhất mà là hội thoại đang mở (danh sách chưa lọc, chỉ có khách trước) thì không bấm.
      const onlyId = rows.length === 1 ? String(rows[0].getAttribute('data-maiba-contact-id') || '') : '';
      const single = named.length === 0 && rows.length === 1 && payload.allowSingle && (!onlyId || onlyId !== itemBefore);
      const target = named.length === 1 ? named[0] : single ? rows[0] : null;
      if (!target) return { ok: false, rows: rows.length, matches: named.length, itemBefore };
      const rowId = String(target.getAttribute('data-maiba-contact-id') || '');
      return { ok: clickSynthetic(target), rows: rows.length, matches: named.length, itemBefore,
        rowId: /^[0-9]{5,20}$/.test(rowId) ? rowId : '', single: named.length === 0 };
    }

    if (action === 'selectedItem') return { itemId: selectedItem() };

`),

  // ---- Mở hội thoại.
  [`  await helpers.sleep(3000, signal)

  await dom('clickFirst', { selector: conversationResultXpath }).catch(() => null)
  await helpers.sleep(3000, signal)
`, `  // Bấm đúng dòng có tên khách, không bấm dòng đầu: danh sách chưa lọc xong thì dòng đầu là khách vừa nhắn. Chưa nhập hay gửi gì ở bước này.
  const rowPick = { rows: 0, matches: 0, clicks: 0, waitMs: 0, single: false, opened: 'none' }
  searchExtra.rowPick = rowPick
  const rowQuery = { selector: conversationResultXpath, name: customerName, pageUid: inboxPageUid }
  const pickStarted = Date.now()
  async function pickRow(allowSingle) {
    const picked = await dom('pickConversationRow', { ...rowQuery, allowSingle }).catch(() => null)
    throwIfCancelled()
    if (!picked) return null
    rowPick.rows = Number(picked.rows) || 0
    rowPick.matches = Number(picked.matches) || 0
    if (picked.ok !== true) return null
    rowPick.clicks++
    rowPick.single = picked.single === true
    return picked
  }
  // Địa chỉ trang đổi theo hội thoại vừa mở. Dòng của danh sách đầy đủ mang mã người trùng selected_item_id.
  async function openedState(picked) {
    const now = await dom('selectedItem', rowQuery).catch(() => null)
    throwIfCancelled()
    const id = now && now.itemId ? String(now.itemId) : ''
    return !id ? 'unknown' : picked.rowId ? (id === picked.rowId ? 'row' : 'other') : id === picked.itemBefore ? 'same' : 'changed'
  }
  await helpers.sleep(3000, signal)
  let picked = null
  for (;;) {
    throwIfCancelled()
    const late = Date.now() - pickStarted >= 8000
    picked = await pickRow(late)
    if (picked || late) break
    await helpers.sleep(500, signal)
  }
  rowPick.waitMs = Date.now() - pickStarted
  if (picked) {
    await helpers.sleep(3000, signal)
    rowPick.opened = await openedState(picked)
    // Cú bấm chưa mở được hội thoại của dòng đó: bấm lại đúng dòng có tên khách một lần.
    if (rowPick.opened === 'same' || rowPick.opened === 'other') {
      const again = await pickRow(rowPick.single)
      if (again) {
        await helpers.sleep(3000, signal)
        rowPick.opened = await openedState(again)
      }
    }
  }
`],

  // ---- Lấy mẫu ảnh + DOM cho mọi FB24 ở Desktop 11.8.0.
  ['      ...(headerCheck.reopen && !changed ? evidenceSample(3) : {})', '      ...(!changed ? evidenceSample(3) : {})']
]
const apply = (code, changes) => changes.reduce((s, [from, to]) => {
  assert.equal(s.split(from).length, 2, 'Đoạn thay phải xuất hiện đúng một lần: ' + from.slice(0, 90))
  assert.ok(!(from + to).includes('$v773$'))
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
    `replace(${expr},\n$v773$${from}$v773$,\n$v773$${to}$v773$)`, 'code')
  return `-- ${undo ? 'Gỡ ' : ''}V773. Sinh bằng scripts/build-v773-sql.cjs. Chỉ dữ liệu, không đổi RPC hoặc tải lại schema.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';
DO $patch$
BEGIN
  ${undo ? '' : `IF to_regclass('supabase_migrations.schema_migrations') IS NOT NULL THEN
    IF EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE name LIKE 'migration\\_v773\\_%') THEN
      RAISE EXCEPTION 'V773 đã có trong sổ';
    END IF;
  END IF;`}
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks b JOIN public.auto_engine_block_copies c ON c.engine_block_id=b.id
      JOIN public.auto_blocks orig ON orig.id=c.source_block_id
      WHERE b.id=2885 AND b.name='[engine] fb_send_page_inbox_message' AND md5(b.code)='${before}'
        AND orig.id=2679 AND md5(orig.code)='${BLOCK.sourceMd5}' FOR UPDATE OF b, orig, c)
    OR (SELECT count(*) FROM public.auto_engine_block_steps WHERE block_id=2885) <> 1
    OR NOT EXISTS (SELECT 1 FROM public.auto_engine_block_steps WHERE block_id=2885 AND id=20
      AND action_code='fb_message_page_inbox_customer' AND commit_level=1 AND reviewed_code_md5='${before}' FOR UPDATE)
    THEN RAISE EXCEPTION 'V773: block hoặc bước đã thay đổi'; END IF;

  UPDATE public.auto_blocks SET updated_at=now(), code=${change}
    WHERE id=2885 AND md5(code)='${before}';
  UPDATE public.auto_engine_block_steps SET updated_at=now(), reviewed_code_md5='${after}'
    WHERE id=20 AND block_id=2885 AND reviewed_code_md5='${before}';
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks b JOIN public.auto_engine_block_steps s ON b.id=s.block_id
      WHERE b.id=2885 AND s.id=20 AND md5(b.code)='${after}' AND s.reviewed_code_md5=md5(b.code))
    THEN RAISE EXCEPTION 'V773: hậu kiểm block hoặc bước không khớp'; END IF;${undo ? `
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
  console.log('V773', NEW_MD5, md5(migration), md5(rollback))
}
module.exports = { NAME, ROLLBACK_NAME, OLD_CODE, NEW_CODE, NEW_MD5, BLOCK, EVIDENCE_UNTIL, edits, migration, rollback }
