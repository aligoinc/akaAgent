-- V771. Sinh bằng scripts/build-v771-sql.cjs. Chỉ dữ liệu, không đổi policy hoặc RPC.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';
DO $patch$
DECLARE
  v_code text;
  v_before text;
  v_after text;
  v_marker text;
BEGIN
  SELECT b.code INTO v_code
    FROM public.auto_blocks b JOIN public.auto_engine_block_copies c ON c.engine_block_id=b.id
    JOIN public.auto_blocks orig ON orig.id=c.source_block_id
    WHERE b.id=2885 AND b.name='[engine] fb_send_page_inbox_message'
      AND orig.id=2679 AND md5(orig.code)='86217720edd3c1c04495c7c061d26bea' FOR UPDATE OF b, orig, c;
  v_before := md5(v_code);
  IF v_code IS NULL OR (SELECT count(*) FROM public.auto_engine_block_steps WHERE block_id=2885) <> 1
    OR NOT EXISTS (SELECT 1 FROM public.auto_engine_block_steps WHERE block_id=2885 AND id=20
      AND action_code='fb_message_page_inbox_customer' AND commit_level=1 AND is_active
      AND reviewed_code_md5=v_before FOR UPDATE)
    THEN RAISE EXCEPTION 'V771: block hoặc bước đã thay đổi'; END IF;
  IF v_before IS DISTINCT FROM 'bf38ca1e679545d7d8c54108634a4c99'
    THEN RAISE EXCEPTION 'V771: sai bản V767'; END IF;
  IF to_regclass('supabase_migrations.schema_migrations') IS NOT NULL THEN
    IF EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE name LIKE 'migration\_v771\_%')
      THEN RAISE EXCEPTION 'V771 đã có trong sổ'; END IF;
  END IF;

  v_code := replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(v_code,
$v771$    if (action === 'clickExactSearchResult') {$v771$,
$v771$    function measureSearch(items, selected) {
      try {
        function shown(el) {
          if (!isVisible(el) || el.closest('[aria-hidden="true"],[inert]')) return false;
          const win = el.ownerDocument.defaultView;
          for (let node = el; node; node = node.parentElement) {
            if (win.getComputedStyle(node).opacity === '0') return false;
          }
          return !win.frameElement || shown(win.frameElement);
        }
        const inputs = all(payload.observe.inputSelector);
        const containers = all("//*[@class='_7znk']");
        const fields = inputs.filter(shown);
        const roots = containers.filter(shown);
        const sameDocument = fields.length === 1 && roots.length === 1 && fields[0].ownerDocument === roots[0].ownerDocument;
        const inputMatches = fields.length === 1 && fields[0].value === stripEmoji(payload.name);
        const wanted = normalizeText(payload.name);
        const visible = items.filter(shown);
        const matches = visible.filter(el => normalizeText(el.innerText) === wanted);
        const exact = matches.length;
        const nested = matches.filter(el => el.parentElement && el.parentElement.closest('span:not([class])') &&
          matches.includes(el.parentElement.closest('span:not([class])'))).length;
        const generic = /^(messenger user|facebook user|người dùng facebook)$/i.test(wanted);
        const busy = '[role="progressbar"],[aria-busy="true"]';
        const loading = roots.some(root => root.matches(busy) || Array.from(root.querySelectorAll(busy)).some(shown));
        const empty = roots.length === 1 && /^(không tìm thấy kết quả|no results found)[.!]?$/i.test(normalizeText(roots[0].innerText));
        const shadow = !sameDocument || !inputMatches ? 'unreadable'
          : loading ? 'loading' : empty ? 'empty' : exact > 1 ? 'ambiguous'
          : !wanted ? 'unreadable' : exact === 1 ? (generic ? 'generic' : 'match')
          : visible.some(el => normalizeText(el.innerText)) ? 'different' : 'unreadable';
        return { fields: fields.length, roots: roots.length, totalFields: inputs.length, totalRoots: containers.length,
          sameDocument, inputMatches, count: items.length, visible: visible.length, exact, nested,
          selectedVisible: !!selected && matches.includes(selected), loading, empty, generic, shadow };
      } catch (_) { return null; }
    }
    if (action === 'observeSearch') return measureSearch(all(payload.selector), null);

    if (action === 'clickExactSearchResult') {$v771$),
$v771$      const clickResult = clickSearchResult(match);$v771$,
$v771$      const observed = payload.observe ? measureSearch(items, match) : null;
      const clickResult = clickSearchResult(match);$v771$),
$v771$      return { ok: clickResult.ok, found: !!match,$v771$,
$v771$      return { observed, ok: clickResult.ok, found: !!match,$v771$),
$v771$let searchNeedsCleanup = true$v771$,
$v771$const fb23StartMs = 1000000000000
const fb23EndMs = fb23StartMs + 48 * 60 * 60 * 1000
const observing = () => Date.now() >= fb23StartMs && Date.now() < fb23EndMs
let searchNeedsCleanup = true$v771$),
$v771$  await helpers.sleep(stepMs + 3000, signal)$v771$,
$v771$  const searchStarted = Date.now()
  await helpers.sleep(stepMs + 3000, signal)$v771$),
$v771$  const searchResult = await dom('clickExactSearchResult', { selector: searchResultXpath, name: customerName })$v771$,
$v771$  const measure = observing()
  const observation = measure ? { version: 771, first: null, late: [], captureAvailable: typeof helpers.captureInboxSearchMiss === 'function' } : null
  const extra = observation ? { searchObservation: observation } : {}
  const searchArgs = { selector: searchResultXpath, name: customerName }
  if (measure) searchArgs.observe = { inputSelector: searchInputXpath }
  const searchResult = await dom('clickExactSearchResult', searchArgs)
  if (measure && searchResult && searchResult.observed) {
    observation.first = { ...searchResult.observed, elapsedMs: Date.now() - searchStarted }
  }$v771$),
$v771$    return { error: 'Không tìm thấy khách hàng trong inbox page', reason: 'not_found', customerName, customerPsid }$v771$,
$v771$    if (measure && observing() && !(signal && signal.aborted)) {
      // V767 đã quyết định FB23. Không dùng kết quả đọc thêm để bấm hay gửi lại.
      for (const atMs of [6000, 8000, 10000]) {
        const due = searchStarted + atMs
        const delay = due - Date.now()
        if (delay <= 0) continue
        if (due >= fb23EndMs || (signal && signal.aborted)) break
        try {
          await helpers.sleep(delay, signal)
          if (!observing() || (signal && signal.aborted)) break
          const row = await dom('observeSearch', searchArgs)
          if (row) observation.late.push({ ...row, atMs, elapsedMs: Date.now() - searchStarted })
        } catch (_) { break }
      }
      if (observation.captureAvailable && observing() && !(signal && signal.aborted)) {
        try { await helpers.captureInboxSearchMiss() } catch (_) { /* không thay kết quả */ }
      }
    }
    return { error: 'Không tìm thấy khách hàng trong inbox page', reason: 'not_found', customerName, customerPsid, ...extra }$v771$),
$v771$      openedName,
      headerCheck$v771$,
$v771$      ...extra,
      openedName,
      headerCheck$v771$),
$v771$        error: failureMessage, customerName, customerPsid,$v771$,
$v771$        error: failureMessage, customerName, customerPsid, ...extra,$v771$),
$v771$reason: 'upload_timeout', customerName, customerPsid,$v771$,
$v771$reason: 'upload_timeout', customerName, customerPsid, ...extra,$v771$),
$v771$reason: 'send_failed', customerName, customerPsid,$v771$,
$v771$reason: 'send_failed', customerName, customerPsid, ...extra,$v771$),
$v771$imageCount: images.length, headerCheck }$v771$,
$v771$imageCount: images.length, headerCheck, ...extra }$v771$);
  IF md5(v_code) IS DISTINCT FROM 'e5a8e56db45d63bfc31af7a6ebf00232'
    THEN RAISE EXCEPTION 'V771: sai checksum sau khi thay'; END IF;
  v_marker := 'const fb23StartMs = ' || floor(extract(epoch from clock_timestamp()) * 1000)::bigint::text;
  v_code := replace(v_code, 'const fb23StartMs = 1000000000000', v_marker);
  IF substring(v_code from 'const fb23StartMs = [0-9]{13}') IS DISTINCT FROM v_marker
    THEN RAISE EXCEPTION 'V771: thiếu mốc thời gian'; END IF;
  v_after := md5(v_code);
  UPDATE public.auto_blocks SET updated_at=now(), code=v_code WHERE id=2885 AND md5(code)=v_before;
  UPDATE public.auto_engine_block_steps SET updated_at=now(), reviewed_code_md5=v_after
    WHERE id=20 AND block_id=2885 AND reviewed_code_md5=v_before;
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks b JOIN public.auto_engine_block_steps s ON b.id=s.block_id
      WHERE b.id=2885 AND s.id=20 AND md5(b.code)=v_after AND s.reviewed_code_md5=v_after)
    THEN RAISE EXCEPTION 'V771: hậu kiểm không khớp'; END IF;
END $patch$;
COMMIT;
