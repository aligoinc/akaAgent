-- V772. Sinh bằng scripts/build-v772-sql.cjs. Chỉ dữ liệu, không đổi RPC hoặc tải lại schema.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';
DO $patch$
BEGIN
  IF to_regclass('supabase_migrations.schema_migrations') IS NOT NULL THEN
    IF EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE name LIKE 'migration\_v772\_%') THEN
      RAISE EXCEPTION 'V772 đã có trong sổ';
    END IF;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks b JOIN public.auto_engine_block_copies c ON c.engine_block_id=b.id
      JOIN public.auto_blocks orig ON orig.id=c.source_block_id
      WHERE b.id=2885 AND b.name='[engine] fb_send_page_inbox_message' AND md5(b.code)='bf38ca1e679545d7d8c54108634a4c99'
        AND orig.id=2679 AND md5(orig.code)='86217720edd3c1c04495c7c061d26bea' FOR UPDATE OF b, orig, c)
    OR (SELECT count(*) FROM public.auto_engine_block_steps WHERE block_id=2885) <> 1
    OR NOT EXISTS (SELECT 1 FROM public.auto_engine_block_steps WHERE block_id=2885 AND id=20
      AND action_code='fb_message_page_inbox_customer' AND commit_level=1 AND reviewed_code_md5='bf38ca1e679545d7d8c54108634a4c99' FOR UPDATE)
    THEN RAISE EXCEPTION 'V772: block hoặc bước đã thay đổi'; END IF;

  UPDATE public.auto_blocks SET updated_at=now(), code=replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(code,
$v772$    function changedHeader() {$v772$,
$v772$    function selectedItem() {
      try {
        const url = new URL(document.location.href);
        const id = url.searchParams.get('selected_item_id') || '';
        return url.hostname === 'business.facebook.com' && url.pathname.startsWith('/latest/inbox') && !!payload.pageUid &&
          url.searchParams.get('asset_id') === payload.pageUid && url.searchParams.get('thread_type') === 'FB_MESSAGE' &&
          /^[0-9]{5,20}$/.test(id) ? id : '';
      } catch (e) { return ''; }
    }

    function readConversation() {
      const card = firstVisible("//*[@data-pagelet='BusinessCometInboxContextCardInnerContainer']//*[@role='heading' and @aria-level='3']");
      return Object.assign(readHeader(payload.headerSelector || payload.selector), {
        itemId: selectedItem(),
        card: card ? String(card.innerText || '').replace(/\\s+/g, ' ').trim() : ''
      });
    }

    function changedHeader() {$v772$),
$v772$      const current = readHeader(payload.headerSelector);
      return current.ok && !current.loading && current.text === payload.expectedName ? null : { changed: current };$v772$,
$v772$      const current = readConversation();
      return current.ok && !current.loading && current.text === payload.expectedName &&
        (!payload.itemId || current.itemId === payload.itemId) ? null : { changed: current };$v772$),
$v772$    if (action === 'readText') return readHeader(payload.selector);$v772$,
$v772$    if (action === 'readText') return readConversation();$v772$),
$v772$      const clickResult = clickSearchResult(match);
      return { ok: clickResult.ok, found: !!match, count: items.length, clickedTag: clickResult.clickedTag, clickedText: clickResult.clickedText };$v772$,
$v772$      const itemBefore = selectedItem();
      const noResultText = !!firstVisible("//text()[starts-with(normalize-space(.),'Không tìm thấy kết quả') or starts-with(normalize-space(.),'No results found')]/..");
      // Tìm bằng tên rút gọn: hai người trở lên trùng nguyên cả tên thì không chọn ai.
      if (payload.unique && match) {
        const person = el => el.closest('._7znk') || el;
        const people = items.filter(el => isVisible(el) && normalizeText(el.innerText) === wanted).map(person);
        if (people.length === 0 || people.some(el => el !== person(match))) return { ok: false, found: false, ambiguous: true, count: items.length, itemBefore, noResultText };
      }
      const clickResult = clickSearchResult(match);
      return { ok: clickResult.ok, found: !!match, count: items.length, itemBefore, noResultText, clickedTag: clickResult.clickedTag, clickedText: clickResult.clickedText };$v772$),
$v772$let searchNeedsCleanup = true$v772$,
$v772$const inboxPageUid = String(vars.pageInboxPageUid || input.pageInboxPageUid || '').trim()
// Desktop mới tự chụp. Desktop 11.8.0 chỉ chụp khi thấy ok:false: lấy mẫu có hạn, mã lỗi và chính sách không đổi.
const canCapture = typeof helpers.captureInboxSearchMiss === 'function'
const evidenceSample = every => !canCapture && Date.now() < 1797267600000 && Number(vars.inputDataId) % every === 0
  ? { ok: false, evidenceSample: true } : {}

let searchNeedsCleanup = true$v772$),
$v772$  const searchResult = await dom('clickExactSearchResult', { selector: searchResultXpath, name: customerName })$v772$,
$v772$  const searchQuery = { selector: searchResultXpath, name: customerName, pageUid: inboxPageUid }
  let searchResult = await dom('clickExactSearchResult', searchQuery)
  const searchExtra = {}
  // Chưa bấm gì nên tìm lại được một lần. Facebook không nhận tên đệm: tên từ 3 chữ thì chỉ gõ chữ đầu và chữ cuối.
  // Tên ngắn gõ lại y nguyên, chỉ khi danh sách trống trơn, không có cả câu báo của Facebook.
  const nameWords = normalizeInboxName(customerName).split(' ')
  const shortName = nameWords.length >= 3
  if (searchResult && searchResult.found !== true && searchResult.count === 0 && (shortName || searchResult.noResultText !== true)) {
    const text = shortName ? nameWords[0] + ' ' + nameWords[nameWords.length - 1] : customerName
    const retry = { kind: shortName ? 'short' : 'same', found: false, reads: 0, count: 0, ambiguous: false, noResultText: false, ms: 0 }
    searchExtra.searchRetry = retry
    const retryStarted = Date.now()
    try {
      await prepareInboxSearch()
      await dom('setSearchText', { selector: searchInputXpath, text })
      await helpers.sleep(stepMs + 3000, signal)
      for (let read = 0; read < 2; read++) {
        if (read > 0) await helpers.sleep(2000, signal)
        throwIfCancelled()
        const typed = await dom('searchTextMatches', { selector: searchInputXpath, text })
        if (!typed || typed.ok !== true) break
        searchResult = await dom('clickExactSearchResult', { ...searchQuery, unique: true })
        retry.reads++
        retry.found = !!searchResult && searchResult.found === true
        retry.count = Number(searchResult && searchResult.count) || 0
        retry.ambiguous = !!searchResult && searchResult.ambiguous === true
        retry.noResultText = !!searchResult && searchResult.noResultText === true
        if (retry.found || retry.ambiguous || retry.noResultText) break
      }
    } catch (error) {
      throwIfCancelled()
      retry.failed = true
    }
    retry.ms = Date.now() - retryStarted
  }$v772$),
$v772$    return { error: 'Không tìm thấy khách hàng trong inbox page', reason: 'not_found', customerName, customerPsid }$v772$,
$v772$    if (canCapture) await helpers.captureInboxSearchMiss().catch(() => null)
    throwIfCancelled()
    const sample = evidenceSample(shortName ? 10 : 3)
    // Ảnh phải thấy ô tìm kiếm lúc lỗi. Lượt sau tự xóa ô này trước khi tìm.
    if (sample.evidenceSample) searchNeedsCleanup = false
    return { error: 'Không tìm thấy khách hàng trong inbox page', reason: 'not_found', customerName, customerPsid, ...searchExtra, ...sample }$v772$),
$v772$  // Một hạn từ khi đã xóa ô tìm kiếm. Chỉ đọc, không bấm lại kết quả hoặc mở lại trang.$v772$,
$v772$  // Một hạn từ khi đã xóa ô tìm kiếm. Khung chat kẹt thì mở lại đúng hội thoại đó một lần, có hạn riêng.$v772$),
$v772$  const deadline = started + 15000
$v772$,
$v772$  let deadline = started + 15000
$v772$),
$v772$  let verified = false
  function recordHeader(header) {$v772$,
$v772$  let verified = false
  let reopenedItem = ''
  let settledReads = 2
  let stuck = null
  function recordHeader(header) {$v772$),
$v772$      : isSameInboxName(openedName, customerName) ? 'match' : 'different'
  }
$v772$,
$v772$      : isSameInboxName(openedName, customerName) && (!reopenedItem || header.itemId === reopenedItem) ? 'match' : 'different'
  }
  // Trang đã chọn xong khách mà khung giữa không tải: chờ thêm không hết, phải tải lại trang. Chưa nhập hay gửi gì ở bước này.
  async function reopenStuckConversation(header) {
    const card = !header.card ? 'unknown' : isSameInboxName(header.card, customerName) ? 'match' : 'different'
    const reopen = { result: 'skipped', atMs: Date.now() - started, card, selected: !header.itemId ? 'none'
      : header.itemId === searchResult.itemBefore ? 'same' : 'changed' }
    headerCheck.reopen = reopen
    // Phải chắc địa chỉ đang chọn là của khách vừa bấm, không phải hội thoại trước đó.
    if (!header.itemId || card === 'different' || (reopen.selected === 'same' && card !== 'match')) return
    stuck = { openedName, state: headerCheck.state, loading: headerCheck.loading }
    const inboxBaseUrl = String(vars.pageInboxUrl || input.pageInboxUrl || 'https://business.facebook.com/latest/inbox/all').trim()
    const reopenStarted = Date.now()
    let loaded = false
    let failed = false
    throwIfCancelled()
    page.navigate(inboxBaseUrl + '?asset_id=' + encodeURIComponent(inboxPageUid) + '&selected_item_id=' + header.itemId + '&thread_type=FB_MESSAGE')
      .then(() => { loaded = true }, () => { loaded = true; failed = true })
    while (!loaded && Date.now() - reopenStarted < 15000) await helpers.sleep(250, signal)
    throwIfCancelled()
    reopen.result = failed ? 'navigate_failed' : 'failed'
    reopen.loadMs = Date.now() - reopenStarted
    if (failed) return
    await helpers.sleep(stepMs + 5000, signal)
    await dom('clickFirst', { selector: closeButtonXpath }).catch(() => null)
    await helpers.sleep(2000, signal)
    throwIfCancelled()
    reopenedItem = header.itemId
    settledReads = headerCheck.reads + 2
    next = Date.now()
    deadline = next + 15000
  }
$v772$),
$v772$    const header = await dom('readText', { selector: headerNameXpath })
$v772$,
$v772$    const reading = dom('readText', { selector: headerNameXpath, pageUid: inboxPageUid })
    const header = reopenedItem ? await reading.catch(() => null) : await reading
$v772$),
$v772$      if (headerCheck.state === 'different' && headerCheck.reads >= 2) break
    }
$v772$,
$v772$      if (headerCheck.state === 'different' && headerCheck.reads >= settledReads) break
    }
    if (!stuck && headerCheck.loading && headerCheck.reads >= 2 && now - started >= 7000 &&
      (headerCheck.state === 'empty' || headerCheck.state === 'generic' || headerCheck.state === 'different')) {
      await reopenStuckConversation(header)
      if (headerCheck.reopen.result === 'navigate_failed') break
      if (reopenedItem) continue
    }
$v772$),
$v772$  headerCheck.recovered = verified && headerCheck.reads > 2
$v772$,
$v772$  headerCheck.recovered = verified && headerCheck.reads > 2
  if (reopenedItem) {
    Object.assign(headerCheck.reopen, { result: verified ? 'saved' : 'failed', state: headerCheck.state, loading: headerCheck.loading,
      ms: headerCheck.elapsedMs - headerCheck.reopen.atMs })
    // Mở lại mà trang vẫn chưa hiện được tên thì kết quả như lúc kẹt, không thành loại lỗi khác.
    if (!verified && (headerCheck.state === 'empty' || headerCheck.state === 'match')) {
      openedName = stuck.openedName
      headerCheck.state = stuck.state
      headerCheck.loading = stuck.loading
    }
  }
$v772$),
$v772$      openedName,
      headerCheck
$v772$,
$v772$      openedName,
      headerCheck,
      ...searchExtra,
      ...(headerCheck.reopen && !changed ? evidenceSample(3) : {})
$v772$),
$v772$    return dom(action, { ...payload, headerSelector: headerNameXpath, expectedName: normalizeInboxName(customerName) })$v772$,
$v772$    return dom(action, { ...payload, headerSelector: headerNameXpath, expectedName: normalizeInboxName(customerName), pageUid: inboxPageUid, itemId: reopenedItem })$v772$),
$v772$imageCount: images.length, headerCheck }$v772$,
$v772$imageCount: images.length, headerCheck, ...searchExtra }$v772$)
    WHERE id=2885 AND md5(code)='bf38ca1e679545d7d8c54108634a4c99';
  UPDATE public.auto_engine_block_steps SET updated_at=now(), reviewed_code_md5='e653b7c1a5b98a3b94acd30862a2d0fa'
    WHERE id=20 AND block_id=2885 AND reviewed_code_md5='bf38ca1e679545d7d8c54108634a4c99';
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks b JOIN public.auto_engine_block_steps s ON b.id=s.block_id
      WHERE b.id=2885 AND s.id=20 AND md5(b.code)='e653b7c1a5b98a3b94acd30862a2d0fa' AND s.reviewed_code_md5=md5(b.code))
    THEN RAISE EXCEPTION 'V772: hậu kiểm block hoặc bước không khớp'; END IF;
END $patch$;
COMMIT;
