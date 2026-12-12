-- V773. Sinh bằng scripts/build-v773-sql.cjs. Chỉ dữ liệu, không đổi RPC hoặc tải lại schema.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';
DO $patch$
BEGIN
  IF to_regclass('supabase_migrations.schema_migrations') IS NOT NULL THEN
    IF EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE name LIKE 'migration\_v773\_%') THEN
      RAISE EXCEPTION 'V773 đã có trong sổ';
    END IF;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks b JOIN public.auto_engine_block_copies c ON c.engine_block_id=b.id
      JOIN public.auto_blocks orig ON orig.id=c.source_block_id
      WHERE b.id=2885 AND b.name='[engine] fb_send_page_inbox_message' AND md5(b.code)='e653b7c1a5b98a3b94acd30862a2d0fa'
        AND orig.id=2679 AND md5(orig.code)='86217720edd3c1c04495c7c061d26bea' FOR UPDATE OF b, orig, c)
    OR (SELECT count(*) FROM public.auto_engine_block_steps WHERE block_id=2885) <> 1
    OR NOT EXISTS (SELECT 1 FROM public.auto_engine_block_steps WHERE block_id=2885 AND id=20
      AND action_code='fb_message_page_inbox_customer' AND commit_level=1 AND reviewed_code_md5='e653b7c1a5b98a3b94acd30862a2d0fa' FOR UPDATE)
    THEN RAISE EXCEPTION 'V773: block hoặc bước đã thay đổi'; END IF;

  UPDATE public.auto_blocks SET updated_at=now(), code=replace(replace(replace(replace(replace(code,
$v773$const isSameInboxName = (left, right) => normalizeInboxName(left) === normalizeInboxName(right)$v773$,
$v773$// Ô tìm kiếm không phân biệt chữ hoa / thường, tên trên khung chat cũng vậy.
const isSameInboxName = (left, right) => normalizeInboxName(left).toLocaleLowerCase() === normalizeInboxName(right).toLocaleLowerCase()$v773$),
$v773$      return current.ok && !current.loading && current.text === payload.expectedName &&$v773$,
$v773$      return current.ok && !current.loading && current.text.toLocaleLowerCase() === String(payload.expectedName || '').toLocaleLowerCase() &&$v773$),
$v773$    if (action === 'clickFirst') {$v773$,
$v773$    // Dòng hội thoại có đúng tên khách (bỏ emoji, không phân biệt hoa thường). Chỉ bấm khi đúng một dòng khớp, hoặc danh sách chỉ còn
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

    if (action === 'clickFirst') {$v773$),
$v773$  await helpers.sleep(3000, signal)

  await dom('clickFirst', { selector: conversationResultXpath }).catch(() => null)
  await helpers.sleep(3000, signal)
$v773$,
$v773$  // Bấm đúng dòng có tên khách, không bấm dòng đầu: danh sách chưa lọc xong thì dòng đầu là khách vừa nhắn. Chưa nhập hay gửi gì ở bước này.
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
$v773$),
$v773$      ...(headerCheck.reopen && !changed ? evidenceSample(3) : {})$v773$,
$v773$      ...(!changed ? evidenceSample(3) : {})$v773$)
    WHERE id=2885 AND md5(code)='e653b7c1a5b98a3b94acd30862a2d0fa';
  UPDATE public.auto_engine_block_steps SET updated_at=now(), reviewed_code_md5='ebbb9b3f2a3882515859022f1d3b9281'
    WHERE id=20 AND block_id=2885 AND reviewed_code_md5='e653b7c1a5b98a3b94acd30862a2d0fa';
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks b JOIN public.auto_engine_block_steps s ON b.id=s.block_id
      WHERE b.id=2885 AND s.id=20 AND md5(b.code)='ebbb9b3f2a3882515859022f1d3b9281' AND s.reviewed_code_md5=md5(b.code))
    THEN RAISE EXCEPTION 'V773: hậu kiểm block hoặc bước không khớp'; END IF;
END $patch$;
COMMIT;
