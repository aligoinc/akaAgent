-- V795. Sinh bằng scripts/build-v795-sql.cjs. Chỉ dữ liệu, không đổi RPC hoặc tải lại schema.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';
DO $patch$
BEGIN
  IF to_regclass('supabase_migrations.schema_migrations') IS NOT NULL THEN
    IF EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE name LIKE 'migration\_v795\_%') THEN
      RAISE EXCEPTION 'V795 đã có trong sổ';
    END IF;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks b JOIN public.auto_engine_block_copies c ON c.engine_block_id=b.id
      JOIN public.auto_blocks orig ON orig.id=c.source_block_id
      WHERE b.id=2885 AND b.name='[engine] fb_send_page_inbox_message' AND md5(b.code)='b9306b92d1e9460b5d68b4b5ccdf73e5'
        AND orig.id=2679 AND md5(orig.code)='86217720edd3c1c04495c7c061d26bea' FOR UPDATE OF b, orig, c)
    OR (SELECT count(*) FROM public.auto_engine_block_steps WHERE block_id=2885) <> 1
    OR NOT EXISTS (SELECT 1 FROM public.auto_engine_block_steps WHERE block_id=2885 AND id=20
      AND action_code='fb_message_page_inbox_customer' AND commit_level=1 AND reviewed_code_md5='b9306b92d1e9460b5d68b4b5ccdf73e5' FOR UPDATE)
    THEN RAISE EXCEPTION 'V795: block hoặc bước đã thay đổi'; END IF;

  UPDATE public.auto_blocks SET updated_at=now(), code=replace(replace(replace(replace(replace(code,
$v795$      const found = all(payload.selector).filter(isVisible);
      const rows = found.filter(row => !found.some(other => other !== row && other.contains(row)));$v795$,
$v795$      const found = all(payload.selector).filter(isVisible);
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
      const outside = found.length - scoped.length;$v795$),
$v795$      if (!target) return { ok: false, rows: rows.length, matches: named.length, itemBefore };$v795$,
$v795$      if (!target) return { ok: false, rows: rows.length, matches: named.length, itemBefore, skipped, outside };$v795$),
$v795$      return { ok: clickSynthetic(target), rows: rows.length, matches: named.length, itemBefore,$v795$,
$v795$      return { ok: clickSynthetic(target), rows: rows.length, matches: named.length, itemBefore, skipped, outside,$v795$),
$v795$  const rowPick = { rows: 0, matches: 0, clicks: 0, waitMs: 0, single: false, opened: 'none' }$v795$,
$v795$  const rowPick = { rows: 0, matches: 0, clicks: 0, waitMs: 0, single: false, opened: 'none', otherSection: 0, outsideList: 0 }$v795$),
$v795$    rowPick.matches = Number(picked.matches) || 0$v795$,
$v795$    rowPick.matches = Number(picked.matches) || 0
    rowPick.otherSection = Number(picked.skipped) || 0
    rowPick.outsideList = Number(picked.outside) || 0$v795$)
    WHERE id=2885 AND md5(code)='b9306b92d1e9460b5d68b4b5ccdf73e5';
  UPDATE public.auto_engine_block_steps SET updated_at=now(), reviewed_code_md5='6d8d4815553de21bb222ac009328b96e'
    WHERE id=20 AND block_id=2885 AND reviewed_code_md5='b9306b92d1e9460b5d68b4b5ccdf73e5';
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks b JOIN public.auto_engine_block_steps s ON b.id=s.block_id
      WHERE b.id=2885 AND s.id=20 AND md5(b.code)='6d8d4815553de21bb222ac009328b96e' AND s.reviewed_code_md5=md5(b.code))
    THEN RAISE EXCEPTION 'V795: hậu kiểm block hoặc bước không khớp'; END IF;
END $patch$;
COMMIT;
