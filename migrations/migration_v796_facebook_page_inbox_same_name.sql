-- V796. Sinh bằng scripts/build-v796-sql.cjs. Chỉ dữ liệu, không đổi RPC hoặc tải lại schema. Dựng trên V797.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';
DO $patch$
BEGIN
  IF to_regclass('supabase_migrations.schema_migrations') IS NOT NULL THEN
    IF EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE name LIKE 'migration\_v796\_%') THEN
      RAISE EXCEPTION 'V796 đã có trong sổ';
    END IF;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks b JOIN public.auto_engine_block_copies c ON c.engine_block_id=b.id
      JOIN public.auto_blocks orig ON orig.id=c.source_block_id
      WHERE b.id=2885 AND b.name='[engine] fb_send_page_inbox_message' AND md5(b.code)='e8614bb1674ffece15dc8355acdd72f0'
        AND orig.id=2679 AND md5(orig.code)='86217720edd3c1c04495c7c061d26bea' FOR UPDATE OF b, orig, c)
    OR (SELECT count(*) FROM public.auto_engine_block_steps WHERE block_id=2885) <> 1
    OR NOT EXISTS (SELECT 1 FROM public.auto_engine_block_steps WHERE block_id=2885 AND id=20
      AND action_code='fb_message_page_inbox_customer' AND commit_level=1 AND reviewed_code_md5='e8614bb1674ffece15dc8355acdd72f0' FOR UPDATE)
    THEN RAISE EXCEPTION 'V796: block hoặc bước đã thay đổi (cần V797 trước)'; END IF;

  UPDATE public.auto_blocks SET updated_at=now(), code=replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(code,
$v796$    function selectedItem() {$v796$,
$v796$    // Người trùng tên: trang gắn dữ liệu của từng người / từng dòng vào phần tử. Đọc mã người (UID Facebook) từ đó, không bấm gì.
    function attachedUid(el, read) {
      try {
        const key = Object.keys(el).find(name => name.indexOf('__reactFiber') === 0);
        let fiber = key ? el[key] : null;
        for (let i = 0; fiber && i < 8; i++, fiber = fiber.return) {
          let value = '';
          try { value = read(fiber.memoizedProps || {}); } catch (e) {}
          value = value == null ? '' : String(value);
          if (/^[0-9]{5,20}$/.test(value)) return value;
        }
      } catch (e) {}
      return '';
    }

    function personUid(el) {
      return attachedUid(el, props => props.entry.messengerThreadID);
    }

    function rowUid(row) {
      const id = String(row.getAttribute('data-maiba-contact-id') || '');
      return /^[0-9]{5,20}$/.test(id) ? id : attachedUid(row, props => props.customerComm.target_id);
    }

    function selectedItem() {$v796$),
$v796$    if (action === 'searchState') {$v796$,
$v796$    // Người trùng tên: mã trang của hộp thư mở theo một người có sẵn bản ghi cuộc trò chuyện của người đó (lời gọi deleteThenInsertThread), chứa mã
    // người và số trong mã cuộc trò chuyện (t_...) app đã lưu lúc quét. Chỉ tải mã trang để đọc: không mở cuộc trò chuyện, không bấm, không gõ.
    if (action === 'threadRecord') {
      const uid = String(payload.uid || '');
      const thread = String(payload.thread || '');
      const pageUid = String(payload.pageUid || '');
      if (!/^[0-9]{5,20}$/.test(uid) || !/^[0-9]{10,20}$/.test(thread) || !/^[0-9]{5,20}$/.test(pageUid)) return { found: false, match: false, reason: 'input' };
      if (document.location.hostname !== 'business.facebook.com') return { found: false, match: false, reason: 'host' };
      // Các số dài trong bản ghi của người này; không có bản ghi thì null.
      const numbersIn = doc => {
        const texts = [];
        const collect = (value, depth) => {
          if (value == null || depth > 40) return;
          if (typeof value === 'string') {
            if (value.length > 200 && value.indexOf('"step"') >= 0 && value.indexOf('deleteThenInsertThread') >= 0) texts.push(value);
            return;
          }
          if (typeof value === 'object') Object.keys(value).forEach(key => collect(value[key], depth + 1));
        };
        Array.from(doc.querySelectorAll('script[type="application/json"]')).forEach(script => {
          const text = script.textContent || '';
          if (text.indexOf('deleteThenInsertThread') < 0) return;
          try { collect(JSON.parse(text), 0); } catch (e) {}
        });
        const calls = [];
        const walk = (value, depth) => {
          if (!Array.isArray(value) || depth > 60) return;
          if (value[0] === 5 && value[1] === 'deleteThenInsertThread') calls.push(value);
          value.forEach(child => walk(child, depth + 1));
        };
        texts.forEach(text => { try { walk(JSON.parse(text).step, 0); } catch (e) {} });
        const plain = arg => Array.isArray(arg) && arg[0] === 19 ? String(arg[1]) : (typeof arg === 'string' || typeof arg === 'number') ? String(arg) : '';
        const mine = calls.map(call => call.slice(2).map(plain)).filter(values => values.indexOf(uid) >= 0);
        if (mine.length === 0) return null;
        const numbers = [];
        mine.forEach(values => values.forEach(value => { if (/^[0-9]{10,20}$/.test(value) && numbers.indexOf(value) === -1) numbers.push(value); }));
        return numbers;
      };
      const win = window;
      const known = win.__akaPageInboxThreads || (win.__akaPageInboxThreads = {});
      const key = pageUid + ':' + uid;
      const answer = (numbers, source, extra) => Object.assign({ found: true, match: numbers.indexOf(thread) >= 0, source }, extra || {});
      if (Array.isArray(known[key])) return answer(known[key], 'known');
      let numbers = null;
      try { numbers = numbersIn(document); } catch (e) {}
      if (numbers) { known[key] = numbers; return answer(numbers, 'page'); }
      const startedAt = Date.now();
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 15000);
      try {
        const response = await fetch('/latest/inbox/all?asset_id=' + pageUid + '&selected_item_id=' + uid + '&thread_type=FB_MESSAGE',
          { credentials: 'include', headers: { Accept: 'text/html' }, signal: controller.signal });
        if (!response.ok) return { found: false, match: false, reason: 'http_' + response.status, ms: Date.now() - startedAt };
        numbers = numbersIn(new DOMParser().parseFromString(await response.text(), 'text/html'));
        if (!numbers) return { found: false, match: false, reason: 'no_record', ms: Date.now() - startedAt };
        known[key] = numbers;
        return answer(numbers, 'fetch', { ms: Date.now() - startedAt });
      } catch (e) {
        return { found: false, match: false, reason: 'fetch', ms: Date.now() - startedAt };
      } finally {
        clearTimeout(timer);
      }
    }

    if (action === 'searchState') {$v796$),
$v796$      const itemBefore = selectedItem();
      // Dòng duy nhất mà là hội thoại đang mở (danh sách chưa lọc, chỉ có khách trước) thì không bấm.$v796$,
$v796$      const itemBefore = selectedItem();
      // Nhiều dòng đúng tên: chỉ đọc mã người của từng dòng, không bấm.
      if (payload.listSameName) return { count: named.length, uids: named.map(rowUid) };
      // Dòng duy nhất mà là hội thoại đang mở (danh sách chưa lọc, chỉ có khách trước) thì không bấm.$v796$),
$v796$      const target = named.length === 1 ? named[0] : single ? rows[0] : null;
      if (!target) return { ok: false, rows: rows.length, matches: named.length, itemBefore, skipped, outside };
      const rowId = String(target.getAttribute('data-maiba-contact-id') || '');
      return { ok: clickSynthetic(target), rows: rows.length, matches: named.length, itemBefore, skipped, outside,
        rowId: /^[0-9]{5,20}$/.test(rowId) ? rowId : '', single: named.length === 0 };$v796$,
$v796$      // Nhiều dòng đúng tên mà đã biết mã người của khách (đối chiếu mã cuộc trò chuyện): chỉ bấm dòng mang đúng mã đó.
      const mine = payload.rowUid && named.length >= 2 ? named.filter(row => rowUid(row) === String(payload.rowUid)) : [];
      const byUid = mine.length === 1;
      const target = byUid ? mine[0] : named.length === 1 ? named[0] : single ? rows[0] : null;
      if (!target) return { ok: false, rows: rows.length, matches: named.length, itemBefore, skipped, outside };
      const rowId = byUid ? String(payload.rowUid) : String(target.getAttribute('data-maiba-contact-id') || '');
      return { ok: clickSynthetic(target), rows: rows.length, matches: named.length, itemBefore, skipped, outside,
        rowId: /^[0-9]{5,20}$/.test(rowId) ? rowId : '', single: named.length === 0, byUid };$v796$),
$v796$      // Tìm bằng tên rút gọn: hai người trở lên trùng nguyên cả tên thì không chọn ai.
      if (payload.unique && match) {$v796$,
$v796$      // Những người đúng tên đang hiện, mỗi người một khung kết quả.
      const personOf = el => el.closest('._7znk') || el;
      const same = [];
      items.forEach(el => {
        if (!isVisible(el) || normalizeText(el.innerText || el.textContent || '') !== wanted) return;
        if (!same.some(other => personOf(other) === personOf(el))) same.push(el);
      });
      // Chỉ đọc mã người của từng người đúng tên, không bấm.
      if (payload.listSameName) return { count: same.length, uids: same.map(el => personUid(personOf(el))) };
      // Nhiều người trùng nguyên tên mà đã biết mã người của khách (đối chiếu mã cuộc trò chuyện): bấm đúng người đó.
      const mine = payload.personUid && same.length >= 2 ? same.filter(el => personUid(personOf(el)) === String(payload.personUid)) : [];
      if (mine.length === 1) {
        const byUid = clickSearchResult(mine[0]);
        return { ok: byUid.ok, found: true, byUid: true, people: same.length, count: items.length, itemBefore, noResultText, clickedTag: byUid.clickedTag, clickedText: byUid.clickedText };
      }
      // Tìm bằng tên rút gọn: hai người trở lên trùng nguyên cả tên thì không chọn ai.
      if (payload.unique && match) {$v796$),
$v796$      return { ok: clickResult.ok, found: !!match, count: items.length, itemBefore, noResultText, clickedTag: clickResult.clickedTag, clickedText: clickResult.clickedText };$v796$,
$v796$      return { ok: clickResult.ok, found: !!match, people: same.length, count: items.length, itemBefore, noResultText, clickedTag: clickResult.clickedTag, clickedText: clickResult.clickedText };$v796$),
$v796$  let searchResult = await dom('clickExactSearchResult', searchQuery)
  const searchExtra = {}$v796$,
$v796$  const searchExtra = {}
  // Người trùng tên. Số trong mã cuộc trò chuyện của khách (t_...) do app đưa vào lượt khi kho khách trên máy có. Không có số này thì mọi bước
  // dưới đây bỏ qua và khối chạy như trước.
  const customerThread = (/^(?:t_)?([0-9]{10,20})$/.exec(String(vars.inputDataConversationId || '').trim()) || [])[1] || ''
  // Mã người của khách, chỉ đặt khi bản ghi của người đó chứa đúng số trên. Đã đặt thì chỉ gõ khi trang đang chọn đúng người này.
  let resolvedItem = ''
  let wantedRowUid = ''
  // Từ 2 đến 6 người / dòng trùng nguyên tên: tìm người có bản ghi cuộc trò chuyện chứa số của khách. Không đọc được mã người, không ai khớp
  // hay lỗi tải thì trả '' và bước gọi làm như trước. Chỉ đọc, không bấm, không gõ.
  async function resolveSameName(stage, listed) {
    const people = Number(listed && listed.count) || 0
    if (people < 2) return ''
    const info = { people, checked: 0, matched: false, ms: 0 }
    ;(searchExtra.sameName = searchExtra.sameName || {})[stage] = info
    const resolveStarted = Date.now()
    try {
      const uids = Array.isArray(listed.uids) ? listed.uids.map(String) : []
      if (people > 6) { info.skip = 'count'; return '' }
      if (uids.length !== people || uids.some(uid => !/^[0-9]{5,20}$/.test(uid)) || new Set(uids).size !== people) { info.skip = 'uid'; return '' }
      if (resolvedItem) {
        info.source = 'resolved'
        info.matched = uids.includes(resolvedItem)
        return info.matched ? resolvedItem : ''
      }
      for (const uid of uids) {
        throwIfCancelled()
        if (Date.now() - resolveStarted > 30000) { info.skip = 'time'; break }
        const record = await dom('threadRecord', { uid, thread: customerThread, pageUid: inboxPageUid }).catch(() => null)
        throwIfCancelled()
        info.checked++
        if (!record || record.found !== true) info.unread = (info.unread || 0) + 1
        if (record && record.found === true && record.match === true) {
          info.matched = true
          info.source = String(record.source || '')
          resolvedItem = uid
          return uid
        }
      }
      return ''
    } finally {
      info.ms = Date.now() - resolveStarted
    }
  }
  const knownPerson = customerThread
    ? await resolveSameName('search', await dom('clickExactSearchResult', { ...searchQuery, listSameName: true }).catch(() => null))
    : ''
  let searchResult = await dom('clickExactSearchResult', knownPerson ? { ...searchQuery, personUid: knownPerson } : searchQuery)
  // Chưa có số của khách (bản app cũ, máy khác máy đã quét): chỉ ghi lại để theo dõi.
  if (!customerThread && searchResult && Number(searchResult.people) >= 2) searchExtra.sameName = { search: { people: Number(searchResult.people), skip: 'no_thread' } }$v796$),
$v796$        retry.noResultText = !!searchResult && searchResult.noResultText === true
        if (retry.found || retry.ambiguous || retry.noResultText) break$v796$,
$v796$        retry.noResultText = !!searchResult && searchResult.noResultText === true
        // Tên rút gọn ra nhiều người trùng nguyên tên: biết số của khách thì bấm đúng người có bản ghi chứa số đó, không thì không chọn ai như trước.
        if (retry.ambiguous && customerThread) {
          const person = await resolveSameName('retry', await dom('clickExactSearchResult', { ...searchQuery, listSameName: true }).catch(() => null))
          const byUid = person ? await dom('clickExactSearchResult', { ...searchQuery, unique: true, personUid: person }).catch(() => null) : null
          throwIfCancelled()
          if (byUid && byUid.found === true && byUid.byUid === true) {
            searchResult = byUid
            retry.found = true
            retry.ambiguous = false
          }
        }
        if (retry.found || retry.ambiguous || retry.noResultText) break$v796$),
$v796$        if (again.found === true) { reload.result = 'found'; break }
        if (reload.count > 0 || reload.noResultText || again.ambiguous === true) { reload.result = 'answered'; break }$v796$,
$v796$        if (again.found === true) { reload.result = 'found'; break }
        // Tải lại xong ra nhiều người trùng nguyên tên: biết số của khách thì bấm đúng người có bản ghi chứa số đó, không thì không chọn ai như trước.
        if (again.ambiguous === true && customerThread) {
          const person = await resolveSameName('reload', await dom('clickExactSearchResult', { ...searchQuery, listSameName: true }).catch(() => null))
          const byUid = person ? await dom('clickExactSearchResult', { ...searchQuery, unique: true, personUid: person }).catch(() => null) : null
          throwIfCancelled()
          if (byUid && byUid.found === true && byUid.byUid === true) {
            searchResult = byUid
            reload.result = 'found'
            break
          }
        }
        if (reload.count > 0 || reload.noResultText || again.ambiguous === true) { reload.result = 'answered'; break }$v796$),
$v796$    const picked = await dom('pickConversationRow', { ...rowQuery, allowSingle }).catch(() => null)$v796$,
$v796$    const picked = await dom('pickConversationRow', { ...rowQuery, allowSingle, rowUid: wantedRowUid }).catch(() => null)$v796$),
$v796$    rowPick.single = picked.single === true
    return picked$v796$,
$v796$    rowPick.single = picked.single === true
    if (picked.byUid === true) rowPick.byUid = true
    return picked$v796$),
$v796$  rowPick.waitMs = Date.now() - pickStarted$v796$,
$v796$  rowPick.waitMs = Date.now() - pickStarted
  // Từ 2 dòng đúng tên khách: biết số của khách thì chỉ bấm dòng của người có bản ghi chứa số đó. Không xác định được thì dừng như trước.
  if (!picked && rowPick.matches >= 2 && customerThread) {
    wantedRowUid = await resolveSameName('rows', await dom('pickConversationRow', { ...rowQuery, listSameName: true }).catch(() => null))
    throwIfCancelled()
    if (wantedRowUid) picked = await pickRow(false)
  }$v796$),
$v796$      : isSameInboxName(openedName, customerName) && (!reopenedItem || header.itemId === reopenedItem) ? 'match' : 'different'$v796$,
$v796$      : isSameInboxName(openedName, customerName) && (!reopenedItem || header.itemId === reopenedItem) &&
        (!resolvedItem || header.itemId === resolvedItem) ? 'match' : 'different'
    // Khung chat đúng tên nhưng là người khác với người đã xác định theo mã cuộc trò chuyện.
    if (resolvedItem && openedName && isSameInboxName(openedName, customerName) && header.itemId !== resolvedItem) headerCheck.otherPerson = true$v796$),
$v796$    if (!header.itemId || card === 'different' || (reopen.selected === 'same' && card !== 'match')) return$v796$,
$v796$    if (!header.itemId || card === 'different' || (reopen.selected === 'same' && card !== 'match') || (resolvedItem && header.itemId !== resolvedItem)) return$v796$),
$v796$      await dom('clickExactSearchResult', { ...searchQuery, unique: !!searchExtra.searchRetry })$v796$,
$v796$      await dom('clickExactSearchResult', { ...searchQuery, unique: !!searchExtra.searchRetry, personUid: resolvedItem })$v796$),
$v796$pageUid: inboxPageUid, itemId: reopenedItem })$v796$,
$v796$pageUid: inboxPageUid, itemId: reopenedItem || resolvedItem })$v796$)
    WHERE id=2885 AND md5(code)='e8614bb1674ffece15dc8355acdd72f0';
  UPDATE public.auto_engine_block_steps SET updated_at=now(), reviewed_code_md5='f30be95b7623693a23012d2d4c56af81'
    WHERE id=20 AND block_id=2885 AND reviewed_code_md5='e8614bb1674ffece15dc8355acdd72f0';
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks b JOIN public.auto_engine_block_steps s ON b.id=s.block_id
      WHERE b.id=2885 AND s.id=20 AND md5(b.code)='f30be95b7623693a23012d2d4c56af81' AND s.reviewed_code_md5=md5(b.code))
    THEN RAISE EXCEPTION 'V796: hậu kiểm block hoặc bước không khớp'; END IF;
END $patch$;
COMMIT;
