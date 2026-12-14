-- V767. Sinh bằng scripts/build-v767-sql.cjs. Chỉ dữ liệu, không đổi RPC hoặc tải lại schema.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';
DO $patch$
DECLARE
  m record;
  n integer;
BEGIN
  IF to_regclass('supabase_migrations.schema_migrations') IS NOT NULL THEN
    IF EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE name LIKE 'migration\_v767\_%') THEN
      RAISE EXCEPTION 'V767 đã có trong sổ';
    END IF;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks b JOIN public.auto_engine_block_copies c ON c.engine_block_id=b.id
      JOIN public.auto_blocks orig ON orig.id=c.source_block_id
      WHERE b.id=2885 AND b.name='[engine] fb_send_page_inbox_message' AND md5(b.code)='060031f3fb3c622b00db614169865a56'
        AND orig.id=2679 AND md5(orig.code)='86217720edd3c1c04495c7c061d26bea' FOR UPDATE OF b)
    OR (SELECT count(*) FROM public.auto_engine_block_steps WHERE block_id=2885) <> 1
    OR NOT EXISTS (SELECT 1 FROM public.auto_engine_block_steps WHERE block_id=2885 AND id=20
      AND action_code='fb_message_page_inbox_customer' AND commit_level=1 AND reviewed_code_md5='060031f3fb3c622b00db614169865a56' FOR UPDATE)
    THEN RAISE EXCEPTION 'V767: block hoặc bước đã thay đổi'; END IF;

  FOR m IN SELECT * FROM (VALUES
    ('err_fb_page_inbox_customer_not_found', 'Không tồn tại', 'Không tìm thấy tên khách trong hộp thư Page'),
    ('err_fb_page_inbox_wrong_conversation', 'Không tìm đúng cuộc trò chuyện với khách này trên Page', 'Chưa xác minh được người nhận trên Page')
  ) AS t(code, old_text, new_text) LOOP
    UPDATE public.auto_error SET customer_title=m.new_text, updated_at=now()
      WHERE error_code=m.code AND is_active AND NOT is_delete AND customer_title=m.old_text;
    GET DIAGNOSTICS n = ROW_COUNT;
    IF n <> 1 THEN RAISE EXCEPTION 'V767: mã lỗi % khác bản đã đọc', m.code; END IF;
    UPDATE public.auto_outcome_policies SET log_template=m.new_text, campaign_note_template=m.new_text
      WHERE error_code=m.code AND source='v559_fb_draft' AND is_active AND NOT is_delete AND action_code IS NULL
        AND campaign_action_id IS NULL AND runtime_target IS NULL
        AND log_template=m.old_text AND campaign_note_template=m.old_text;
    GET DIAGNOSTICS n = ROW_COUNT;
    IF n <> 1 OR (SELECT count(*) FROM public.auto_outcome_policies WHERE error_code=m.code AND is_active AND NOT is_delete) <> 1
      OR NOT EXISTS (SELECT 1 FROM public.auto_error e JOIN public.auto_outcome_policies p USING (error_code)
        WHERE e.error_code=m.code AND e.customer_title=m.new_text AND p.is_active AND NOT p.is_delete
          AND p.log_template=m.new_text AND p.campaign_note_template=m.new_text)
      THEN RAISE EXCEPTION 'V767: chính sách % khác bản đã đọc', m.code; END IF;
  END LOOP;

  UPDATE public.auto_blocks SET updated_at=now(), code=replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(code,
$v767$    function firstVisible(selector) {
      return all(selector).find(el => {
        if (!el.isConnected || typeof el.getClientRects !== 'function' || el.getClientRects().length === 0) return false;
        const win = (el.ownerDocument && el.ownerDocument.defaultView) || window;
        const style = win.getComputedStyle(el);
        return style.display !== 'none' && style.visibility !== 'hidden';
      }) || null;
    }$v767$,
$v767$    function isVisible(el) {
      if (!el.isConnected || typeof el.getClientRects !== 'function' || el.getClientRects().length === 0) return false;
      const win = (el.ownerDocument && el.ownerDocument.defaultView) || window;
      const style = win.getComputedStyle(el);
      return style.display !== 'none' && style.visibility !== 'hidden';
    }

    function firstVisible(selector) {
      return all(selector).find(isVisible) || null;
    }

    function readHeader(selector) {
      const names = all(selector).filter(isVisible);
      const loading = !!firstVisible("//*[@data-pagelet='BizInboxDetailSectionWrapper']//*[@role='progressbar' or @aria-busy='true']");
      const text = names.length === 1 ? String(names[0].innerText || '').replace(/\\s+/g, ' ').trim() : '';
      return { ok: !!text, text, loading, ambiguous: names.length > 1 };
    }

    function changedHeader() {
      const current = readHeader(payload.headerSelector);
      return current.ok && !current.loading && current.text === payload.expectedName ? null : { changed: current };
    }$v767$),
$v767$    if (action === 'readText') {
      const el = first(payload.selector);
      return { ok: !!el, text: el ? String(el.innerText || el.textContent || '').trim() : '' };
    }$v767$,
$v767$    if (action === 'readText') return readHeader(payload.selector);$v767$),
$v767$    if (action === 'setMessageText') {$v767$,
$v767$    if (action === 'setMessageText' || action === 'firstAvailableInputSelector' || action === 'clickSend') {
      const changed = changedHeader();
      if (changed) return changed;
    }

    if (action === 'setMessageText') {$v767$),
$v767$      await sleep(500);
      doc.execCommand('selectAll', false, null);$v767$,
$v767$      await sleep(500);
      const changed = changedHeader();
      if (changed) return changed;
      if (!el.isConnected) return { found: false };
      doc.execCommand('selectAll', false, null);$v767$),
$v767$      await deleteContent(el);
      dispatchPaste(el, payload.text || '');$v767$,
$v767$      const cleared = await deleteContent(el);
      if (cleared !== true) return cleared;
      const changed = changedHeader();
      if (changed) return changed;
      if (!el.isConnected) return { found: false };
      dispatchPaste(el, payload.text || '');$v767$),
$v767$  await helpers.sleep(stepMs + 4000, signal)

  const headerMatchesCustomer = header => !!(
    header && header.ok === true && normalizeInboxName(header.text) &&
    isSameInboxName(header.text, customerName)
  )
  let headerName = await dom('readText', { selector: headerNameXpath })
  if (!headerMatchesCustomer(headerName)) {
    await helpers.sleep(stepMs + 1000, signal)
    headerName = await dom('readText', { selector: headerNameXpath })
  }
  if (!headerMatchesCustomer(headerName)) {
    const openedName = normalizeInboxName(headerName && headerName.text)
    if (!headerName || headerName.ok !== true || !openedName) {
      throw new Error('Không đọc được tên khách trong inbox page để xác minh người nhận')
    }
    return {
      error: 'Không tìm thấy đúng khách hàng trong inbox page',
      reason: 'wrong_conversation',
      customerName,
      customerPsid,
      openedName
    }
  }

$v767$,
$v767$  // Một hạn từ khi đã xóa ô tìm kiếm. Chỉ đọc, không bấm lại kết quả hoặc mở lại trang.
  const started = Date.now()
  const deadline = started + 15000
  const headerCheck = { elapsedMs: 0, reads: 0, state: 'empty', loading: false, recovered: false }
  vars.pageInboxHeaderCheck = headerCheck
  let next = started + stepMs + 4000
  let openedName = ''
  let verified = false
  function recordHeader(header) {
    openedName = header && header.ok === true ? normalizeInboxName(header.text) : ''
    const generic = /^(messenger user|facebook user|người dùng facebook)$/i.test(openedName)
    headerCheck.loading = !!(header && header.loading)
    headerCheck.state = header && header.ambiguous ? 'ambiguous' : !openedName ? 'empty' : generic ? 'generic'
      : isSameInboxName(openedName, customerName) ? 'match' : 'different'
  }
  while (Date.now() < deadline) {
    throwIfCancelled()
    const delay = Math.min(next, deadline) - Date.now()
    if (delay > 0) await helpers.sleep(delay, signal)
    throwIfCancelled()
    if (Date.now() >= deadline || next >= deadline) break
    const header = await dom('readText', { selector: headerNameXpath })
    throwIfCancelled()
    headerCheck.reads++
    const now = Date.now()
    if (now > deadline) break
    recordHeader(header)
    if (!headerCheck.loading) {
      if (headerCheck.state === 'match') {
        verified = true
        break
      }
      if (headerCheck.state === 'different' && headerCheck.reads >= 2) break
    }
    // Giữ hai khoảng chờ cũ. Chừa 50 ms cho lần đọc cuối, bỏ mốc bị trễ.
    next = headerCheck.reads === 1 ? now + stepMs + 1000
      : now >= deadline - 50 ? deadline : Math.min(now + 1000, deadline - 50)
  }
  throwIfCancelled()
  headerCheck.elapsedMs = Date.now() - started
  headerCheck.recovered = verified && headerCheck.reads > 2
  function stopUnverified(changed) {
    if (changed) {
      recordHeader(changed)
      if (headerCheck.loading) throw new Error('Hội thoại đang tải lại trước khi gửi')
    }
    if (headerCheck.state === 'ambiguous') throw new Error('Hội thoại đang hiển thị nhiều tên')
    if (!openedName || headerCheck.state === 'match') {
      if (changed) throw new Error('Không đọc được tên khách trong inbox page để xác minh người nhận')
      throw new Error(headerCheck.loading ? 'Hội thoại chưa tải xong sau 15 giây' : 'Không xác minh được người nhận sau 15 giây')
    }
    return {
      error: 'Không tìm thấy đúng khách hàng trong inbox page',
      reason: 'wrong_conversation',
      customerName,
      customerPsid,
      openedName,
      headerCheck
    }
  }
  if (!verified) return stopUnverified()

  function guardedDom(action, payload) {
    throwIfCancelled()
    return dom(action, { ...payload, headerSelector: headerNameXpath, expectedName: normalizeInboxName(customerName) })
  }

$v767$),
$v767$const typed = await dom('setMessageText'$v767$,
$v767$const typed = await guardedDom('setMessageText'$v767$),
$v767$  if (!typed || typed.found !== true) {$v767$,
$v767$  throwIfCancelled()
  if (typed && typed.changed) return stopUnverified(typed.changed)
  if (!typed || typed.found !== true) {$v767$),
$v767$const inputSelector = await dom('firstAvailableInputSelector'$v767$,
$v767$const inputSelector = await guardedDom('firstAvailableInputSelector'$v767$),
$v767$    const dropSelector = String(inputSelector.selector || messageInputXpath)$v767$,
$v767$    throwIfCancelled()
    if (inputSelector && inputSelector.changed) return stopUnverified(inputSelector.changed)
    const dropSelector = String(inputSelector.selector || messageInputXpath)$v767$),
$v767$  const sent = await dom('clickSend', { selector: sendButtonXpath })$v767$,
$v767$  const sent = await guardedDom('clickSend', { selector: sendButtonXpath })
  if (sent && sent.changed) return stopUnverified(sent.changed)$v767$),
$v767$return { ok: true, customerName, customerPsid, imageCount: images.length }$v767$,
$v767$return { ok: true, customerName, customerPsid, imageCount: images.length, headerCheck }$v767$)
    WHERE id=2885 AND md5(code)='060031f3fb3c622b00db614169865a56';
  UPDATE public.auto_engine_block_steps SET updated_at=now(), reviewed_code_md5='bf38ca1e679545d7d8c54108634a4c99'
    WHERE id=20 AND block_id=2885 AND reviewed_code_md5='060031f3fb3c622b00db614169865a56';
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks b JOIN public.auto_engine_block_steps s ON b.id=s.block_id
      WHERE b.id=2885 AND s.id=20 AND md5(b.code)='bf38ca1e679545d7d8c54108634a4c99' AND s.reviewed_code_md5=md5(b.code))
    THEN RAISE EXCEPTION 'V767: hậu kiểm block hoặc bước không khớp'; END IF;
END $patch$;
COMMIT;
