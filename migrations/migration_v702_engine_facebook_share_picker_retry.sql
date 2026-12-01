-- V702: engine v2 Facebook, block "[engine] fb_select_native_share_group" (2920): hộp chia sẻ tự đóng mà hộp chọn nhóm không mở thì làm lại, tối đa 3 lần
-- (nghỉ 3 giây rồi 10 giây; câu 17235 của bộ kiểm lỗi, 01/12/2026). Chưa gửi gì ở bước này nên không đăng trùng; cả 3 lần hỏng thì câu lỗi như cũ (FB44).
-- Chỉ sửa code block engine; bộ cũ (block 2835), element, chính sách không đổi. SINH TỪ scripts/build-v702-sql.cjs, không sửa tay.
-- Chỉ dữ liệu, không DDL (không nạp lại schema PostgREST). Gỡ: rollback_v702_engine_facebook_share_picker_retry.sql.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

DO $pre$
DECLARE v_n integer;
BEGIN
  IF to_regclass('supabase_migrations.schema_migrations') IS NOT NULL THEN
    IF EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE name LIKE 'migration_v702_%') THEN
      RAISE EXCEPTION 'V702 đã có trong sổ migration, không chạy lại';
    END IF;
  END IF;
  SELECT count(*) INTO v_n FROM public.auto_blocks b JOIN public.auto_engine_block_copies c ON c.engine_block_id = b.id
   WHERE b.id = 2920 AND b.name = '[engine] fb_select_native_share_group' AND c.source_block_id = 2835 AND md5(b.code) = '6e915411019a6b09db768797c406b743';
  IF v_n <> 1 THEN RAISE EXCEPTION 'V702: block 2920 không còn đúng bản đã đọc (md5 6e915411019a6b09db768797c406b743), đọc lại và sinh lại'; END IF;
  IF EXISTS (SELECT 1 FROM public.auto_engine_block_steps WHERE block_id = 2920) THEN
    RAISE EXCEPTION 'V702: block 2920 đã có dòng danh mục bước, đọc lại và sinh lại';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = 2835 AND md5(code) = '6e915411019a6b09db768797c406b743') THEN
    RAISE EXCEPTION 'V702: block bộ cũ 2835 khác bản đã đọc';
  END IF;
END $pre$;

UPDATE public.auto_blocks SET updated_at = now(), code = replace(
    replace(
    replace(
    code,
    $v702$await page.navigate(vars.groupShareSourceUrl);
await helpers.sleep(stepMs + 2000, signal);
await page.waitForSelector(shareXPath, { timeout: 10000 });
await clickUnique(shareXPath);
await helpers.sleep(stepMs + 2000, signal);
await page.waitForSelector(toGroupXPath, { timeout: 10000 });
await clickUnique(toGroupXPath);
await page.waitForSelector(searchXPath, { timeout: 10000 });
signal.throwIfAborted();
$v702$,
    $v702$// Bấm "Chia sẻ lên nhóm" xong Facebook mới lấy danh sách nhóm của tài khoản; có lúc hộp chia sẻ tự đóng mà hộp chọn nhóm không mở (28/11–01/12/2026:
// 9–63% số lượt tùy tài khoản, lúc được lúc không). Chưa gửi gì nên làm lại từ đầu, tối đa 3 lần, nghỉ 3 giây rồi 10 giây. Mở lại bài nguồn thay vì bấm
// tiếp trên trang cũ để chắc vẫn đúng bài. Hộp vẫn mở mà không có ô tìm thì báo lỗi như trước, không làm lại.
const pickerRests = [3000, 10000];
const pickerRetries = [];
// Hộp chia sẻ (đánh dấu lúc bấm, giữ nguyên phần tử khi Facebook chuyển sang hộp chọn nhóm) không còn, và không có hộp modal nào mở thêm từ lúc bấm Chia sẻ.
const closedXPath = "/html/body[not(.//*[@role='dialog' and (@data-aka-share-dialog or (@aria-modal='true' and not(@data-aka-dialog-before)))])]";
async function readPicker() {
  return await page.evaluate(`
    const [searchXPath, closedXPath] = __args;
    const all = xpath => {
      const rows = document.evaluate(xpath, document, null, XPathResult.ORDERED_NODE_SNAPSHOT_TYPE, null);
      return Array.from({ length: rows.snapshotLength }, (_, i) => rows.snapshotItem(i));
    };
    const visible = el => {
      const style = window.getComputedStyle(el);
      return style.display !== 'none' && style.visibility !== 'hidden' && style.opacity !== '0' && el.offsetWidth > 0 && el.offsetHeight > 0;
    };
    return {
      search: all(searchXPath).some(visible),
      closed: all(closedXPath).length > 0,
      notice: all("//*[@role='alert']").some(el => /Đã xảy ra lỗi|Something went wrong/.test(el.textContent || ''))
    };
  `, searchXPath, closedXPath);
}
// null: ô tìm nhóm đã hiện; { closedMs, notice }: hộp chia sẻ đã đóng.
async function openGroupPicker() {
  await page.navigate(vars.groupShareSourceUrl);
  await helpers.sleep(stepMs + 2000, signal);
  await page.waitForSelector(shareXPath, { timeout: 10000 });
  await page.evaluate(`document.querySelectorAll('[role="dialog"]').forEach(el => el.setAttribute('data-aka-dialog-before', '1'));`);
  await clickUnique(shareXPath);
  await helpers.sleep(stepMs + 2000, signal);
  await page.waitForSelector(toGroupXPath, { timeout: 10000 });
  await page.evaluate(`
    const rows = document.evaluate(__args[0], document, null, XPathResult.ORDERED_NODE_SNAPSHOT_TYPE, null);
    for (let i = 0; i < rows.snapshotLength; i++) {
      const dialog = rows.snapshotItem(i).closest('[role="dialog"]');
      if (dialog) dialog.setAttribute('data-aka-share-dialog', '1');
    }
  `, toGroupXPath);
  await clickUnique(toGroupXPath);
  const clickedAt = Date.now();
  for (;;) {
    const left = clickedAt + 10000 - Date.now();
    if (left > 0) {
      try {
        await page.waitForSelector(searchXPath + ' | ' + closedXPath, { timeout: left });
      } catch (error) {
        if (!/^waitForSelector timeout:/.test(String((error && error.message) || ''))) throw error;
      }
    }
    signal.throwIfAborted();
    const state = await readPicker();
    if (state.search) return null;
    if (state.closed) {
      const closedMs = Date.now() - clickedAt;
      // Facebook hiện câu báo lỗi ngay sau khi đóng hộp; đọc lại lần nữa để chắc hộp đã đóng hẳn.
      await helpers.sleep(500, signal);
      const again = await readPicker();
      if (again.search) return null;
      if (again.closed) return { closedMs, notice: state.notice || again.notice };
    } else if (clickedAt + 10000 <= Date.now()) {
      await page.waitForSelector(searchXPath, { timeout: 1000 });
      return null;
    }
  }
}
for (let attempt = 0; ; attempt++) {
  const closed = await openGroupPicker();
  if (!closed) break;
  pickerRetries.push(closed);
  if (attempt >= pickerRests.length) {
    // Hết 3 lần: ra đúng câu lỗi chờ ô tìm nhóm như trước.
    await page.waitForSelector(searchXPath, { timeout: 1000 });
    break;
  }
  await helpers.sleep(pickerRests[attempt], signal);
}
signal.throwIfAborted();
$v702$),
    $v702$  return { selected: true, groupName: target.name };
$v702$,
    $v702$  return { selected: true, groupName: target.name, ...(pickerRetries.length ? { pickerRetries } : {}) };
$v702$),
    $v702$return { selected: false, actionResult: { actionCode: 'fb_post_group',
$v702$,
    $v702$return { selected: false, ...(pickerRetries.length ? { pickerRetries } : {}), actionResult: { actionCode: 'fb_post_group',
$v702$)
 WHERE id = 2920 AND md5(code) = '6e915411019a6b09db768797c406b743';

DO $post$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = 2920 AND md5(code) = 'd020e96c885e816a11c4d71cac95237f') THEN
    RAISE EXCEPTION 'V702 postflight: code block 2920 không phải bản mới (md5 d020e96c885e816a11c4d71cac95237f)';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = 2835 AND md5(code) = '6e915411019a6b09db768797c406b743') THEN
    RAISE EXCEPTION 'V702 postflight: block bộ cũ 2835 đã đổi (không được đụng bộ cũ)';
  END IF;
END $post$;

COMMIT;
