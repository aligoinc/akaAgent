-- V768. Sinh bằng scripts/build-v768-sql.cjs. Chỉ dữ liệu, không đổi RPC hoặc tải lại schema.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';
DO $patch$
BEGIN
  IF to_regclass('supabase_migrations.schema_migrations') IS NOT NULL THEN
    IF EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE name LIKE 'migration\_v768\_%') THEN
      RAISE EXCEPTION 'V768 đã có trong sổ';
    END IF;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks b JOIN public.auto_engine_block_copies c ON c.engine_block_id=b.id
      JOIN public.auto_blocks orig ON orig.id=c.source_block_id
      WHERE b.id=2885 AND b.name='[engine] fb_send_page_inbox_message' AND md5(b.code)='bf38ca1e679545d7d8c54108634a4c99'
        AND orig.id=2679 AND md5(orig.code)='86217720edd3c1c04495c7c061d26bea' FOR UPDATE OF b, orig, c)
    OR (SELECT count(*) FROM public.auto_engine_block_steps WHERE block_id=2885) <> 1
    OR NOT EXISTS (SELECT 1 FROM public.auto_engine_block_steps WHERE block_id=2885 AND id=20
      AND action_code='fb_message_page_inbox_customer' AND commit_level=1 AND reviewed_code_md5='bf38ca1e679545d7d8c54108634a4c99' FOR UPDATE)
    THEN RAISE EXCEPTION 'V768: block hoặc bước đã thay đổi'; END IF;

  UPDATE public.auto_blocks SET updated_at=now(), code=replace(replace(replace(replace(replace(replace(code,
$v768$    if (action === 'searchTextMatches') {
      const el = firstVisible(payload.selector);
      return { ok: !!el && String(el.value || '') === stripEmoji(payload.text || '') };
    }

$v768$,
$v768$    if (action === 'inspectSearch' || action === 'clickExactSearchResult') {
      function shown(el) {
        if (!isVisible(el) || el.closest('[aria-hidden="true"],[inert]')) return false;
        const win = el.ownerDocument.defaultView;
        for (let node = el; node; node = node.parentElement) {
          if (win.getComputedStyle(node).opacity === '0') return false;
        }
        return !win.frameElement || shown(win.frameElement);
      }
      const fields = all(payload.inputSelector).filter(shown);
      const unknown = { state: 'unreadable', count: 0, visible: 0, exact: 0 };
      if (fields.length !== 1) return unknown;
      if (fields[0].value !== stripEmoji(payload.name)) return { ...unknown, invalidInput: true };
      const roots = all(payload.resultsRoot).filter(shown);
      if (roots.length !== 1 || roots[0].ownerDocument !== fields[0].ownerDocument) return unknown;
      const root = roots[0];
      const busy = '[role="progressbar"],[aria-busy="true"]';
      const loading = root.matches(busy) || Array.from(root.querySelectorAll(busy)).some(shown);
      const wanted = normalizeText(payload.name);
      const items = all(payload.selector).filter(el => root.contains(el));
      const visible = items.filter(shown);
      const matches = visible.filter(el => normalizeText(el.innerText) === wanted);
      const empty = /^(không tìm thấy kết quả|no results found)[.!]?$/i.test(normalizeText(root.innerText));
      const generic = /^(messenger user|facebook user|người dùng facebook)$/i.test(wanted);
      const state = loading ? 'loading' : empty ? 'empty' : matches.length > 1 ? 'ambiguous'
        : !wanted ? 'unreadable' : matches.length === 1 ? (generic ? 'generic' : 'match')
        : visible.some(el => normalizeText(el.innerText)) ? 'different' : 'unreadable';
      const info = { state, count: items.length, visible: visible.length, exact: matches.length };
      if (action !== 'clickExactSearchResult' || state !== 'match') return info;
      if (!(performance.timeOrigin + performance.now() < payload.until)) return unknown;
      return { ...info, clicked: clickSearchResult(matches[0]).ok };
    }

$v768$),
$v768$    if (action === 'clickExactSearchResult') {
      const wanted = normalizeText(payload.name || '');
      const items = all(payload.selector);
      const match = items.find(el => normalizeText(el.innerText || el.textContent || '') === wanted) || null;
      const clickResult = clickSearchResult(match);
      return { ok: clickResult.ok, found: !!match, count: items.length, clickedTag: clickResult.clickedTag, clickedText: clickResult.clickedText };
    }

$v768$,
$v768$    // Đã kiểm tra ô tìm và chọn đúng tên ở trên.

$v768$),
$v768$      setText(el, stripEmoji(payload.text || ''));
      return { ok: true, found: true };$v768$,
$v768$      setText(el, stripEmoji(payload.text || ''));
      return { ok: true, found: true, until: performance.timeOrigin + performance.now() + 10000 };$v768$),
$v768$  await helpers.sleep(stepMs + 3000, signal)
  const searchText = await dom('searchTextMatches', { selector: searchInputXpath, text: customerName })
  if (!searchText || searchText.ok !== true) {
    throw new Error('Lỗi khi nhập tên vào ô tìm kiếm: tên tìm kiếm chưa khớp khách hiện tại')
  }

  const searchResult = await dom('clickExactSearchResult', { selector: searchResultXpath, name: customerName })
  if (!searchResult || searchResult.found !== true) {
    return { error: 'Không tìm thấy khách hàng trong inbox page', reason: 'not_found', customerName, customerPsid }
  }
$v768$,
$v768$  const startedSearch = Date.now()
  const deadlineSearch = startedSearch + 10000
  const query = { selector: searchResultXpath, inputSelector: searchInputXpath, name: customerName,
    resultsRoot: "//*[@class='_7znk']", until: searched.until }
  const searchCheck = { state: 'unreadable', count: 0, visible: 0, exact: 0, reads: 0, elapsedMs: 0, foundAtMs: null }
  const recordSearch = row => {
    searchCheck.state = row.state
    searchCheck.count = row.count
    searchCheck.visible = row.visible
    searchCheck.exact = row.exact
  }
  let nextSearch = startedSearch + Math.min(9500, stepMs + 3000)
  let selected = false
  while (Date.now() < deadlineSearch) {
    throwIfCancelled()
    const delay = Math.min(nextSearch, deadlineSearch) - Date.now()
    if (delay > 0) await helpers.sleep(delay, signal)
    throwIfCancelled()
    if (Date.now() >= deadlineSearch) break
    const row = await dom('inspectSearch', query)
    throwIfCancelled()
    if (Date.now() >= deadlineSearch || !row) {
      recordSearch({ state: 'unreadable', count: 0, visible: 0, exact: 0 })
      break
    }
    searchCheck.reads++
    recordSearch(row)
    if (row.invalidInput) break
    if (row.state === 'match') {
      // Kiểm lại trong cùng lệnh DOM với cú bấm. Không bấm lần thứ hai.
      const pick = await dom('clickExactSearchResult', query)
      throwIfCancelled()
      if (pick && pick.clicked && Date.now() < deadlineSearch) {
        recordSearch(pick)
        searchCheck.foundAtMs = Date.now() - startedSearch
        selected = true
      } else {
        recordSearch(pick && pick.state !== 'match' && Date.now() < deadlineSearch
          ? pick : { state: 'unreadable', count: 0, visible: 0, exact: 0 })
      }
      break
    }
    const now = Date.now()
    nextSearch = nextSearch >= deadlineSearch - 50 ? deadlineSearch : Math.min(now + 1000, deadlineSearch - 50)
  }
  searchCheck.elapsedMs = Date.now() - startedSearch
  if (!selected) {
    throwIfCancelled()
    if (typeof helpers.captureInboxSearchMiss === 'function') {
      try { await helpers.captureInboxSearchMiss() } catch { /* thiếu ảnh không đổi kết quả */ }
    }
    throwIfCancelled()
    return { error: 'Không tìm thấy khách hàng trong inbox page', reason: 'not_found', customerName, customerPsid, searchCheck }
  }
$v768$),
$v768$      openedName,
      headerCheck$v768$,
$v768$      openedName,
      searchCheck,
      headerCheck$v768$),
$v768$imageCount: images.length, headerCheck }$v768$,
$v768$imageCount: images.length, searchCheck, headerCheck }$v768$)
    WHERE id=2885 AND md5(code)='bf38ca1e679545d7d8c54108634a4c99';
  UPDATE public.auto_engine_block_steps SET updated_at=now(), reviewed_code_md5='c5d65586024ea13cc9b5dc9751f618b6'
    WHERE id=20 AND block_id=2885 AND reviewed_code_md5='bf38ca1e679545d7d8c54108634a4c99';
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks b JOIN public.auto_engine_block_steps s ON b.id=s.block_id
      WHERE b.id=2885 AND s.id=20 AND md5(b.code)='c5d65586024ea13cc9b5dc9751f618b6' AND s.reviewed_code_md5=md5(b.code))
    THEN RAISE EXCEPTION 'V768: hậu kiểm block hoặc bước không khớp'; END IF;
END $patch$;
COMMIT;
