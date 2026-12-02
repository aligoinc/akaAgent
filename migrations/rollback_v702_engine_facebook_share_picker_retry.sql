-- Gỡ V702: trả block "[engine] fb_select_native_share_group" (2920) về bản trước V702. Chỉ chạy khi block đang đúng bản V702 (đã ai sửa sau V702 thì dừng, không
-- ghi đè). SINH TỪ scripts/build-v702-sql.cjs.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

DO $pre$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = 2920 AND md5(code) = 'd020e96c885e816a11c4d71cac95237f') THEN
    RAISE EXCEPTION 'Gỡ V702: block 2920 không phải bản V702 (md5 d020e96c885e816a11c4d71cac95237f), không ghi đè';
  END IF;
END $pre$;

UPDATE public.auto_blocks SET updated_at = now(), code = replace(
    replace(
    replace(
    code,
    $v702$return { selected: false, ...(pickerRetries.length ? { pickerRetries } : {}), actionResult: { actionCode: 'fb_post_group',
$v702$,
    $v702$return { selected: false, actionResult: { actionCode: 'fb_post_group',
$v702$),
    $v702$  return { selected: true, groupName: target.name, ...(pickerRetries.length ? { pickerRetries } : {}) };
$v702$,
    $v702$  return { selected: true, groupName: target.name };
$v702$),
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
$v702$,
    $v702$await page.navigate(vars.groupShareSourceUrl);
await helpers.sleep(stepMs + 2000, signal);
await page.waitForSelector(shareXPath, { timeout: 10000 });
await clickUnique(shareXPath);
await helpers.sleep(stepMs + 2000, signal);
await page.waitForSelector(toGroupXPath, { timeout: 10000 });
await clickUnique(toGroupXPath);
await page.waitForSelector(searchXPath, { timeout: 10000 });
signal.throwIfAborted();
$v702$)
 WHERE id = 2920 AND md5(code) = 'd020e96c885e816a11c4d71cac95237f';

DO $post$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = 2920 AND md5(code) = '6e915411019a6b09db768797c406b743') THEN
    RAISE EXCEPTION 'Gỡ V702 postflight: code block 2920 chưa về bản trước V702';
  END IF;
END $post$;

COMMIT;
