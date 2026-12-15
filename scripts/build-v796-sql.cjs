// V796 (15/12/2026). Dựng trên V797 (đang chạy trên production từ 16:22 VN 15/12, V797 dựng trên V795) ở khối 2885. Chỉ dữ liệu. Anh chốt 15/12 ("cứ code đi… lỗi thì cũng về như hiện tại").
// Hộp thư Page có nhiều người trùng nguyên tên với khách:
// - ở danh sách kết quả tìm kiếm, tới V795 khối bấm người ĐẦU TIÊN đúng tên (tên rút gọn thì báo FB23), không biết người nào là khách trong data;
// - ở danh sách cuộc trò chuyện có từ 2 dòng đúng tên thì báo FB61, không gửi.
// App Desktop lưu lúc quét mã cuộc trò chuyện của từng khách (t_<số>) ở kho trên máy và từ bản có biến `inputDataConversationId` thì đưa số đó vào
// lượt gửi. Trang hộp thư chỉ dùng mã người (UID Facebook). Cầu nối (thử thật trên Page Flyby 15/12, khớp 7/7): mã trang mở theo một người có sẵn
// bản ghi cuộc trò chuyện của người đó (lời gọi deleteThenInsertThread) chứa cả mã người lẫn số t_ đã lưu. Mã người của từng kết quả / từng dòng đọc
// được từ dữ liệu trang gắn vào phần tử, không cần bấm.
// V796: khi có từ 2 người / 2 dòng đúng tên VÀ lượt có số t_ của khách, khối đọc mã người của từng ứng viên, tải mã trang theo từng người (không mở
// cuộc trò chuyện, không bấm, không gõ) và chỉ khi có đúng bản ghi chứa số t_ của khách mới bấm người / dòng đó; trước khi gõ còn đòi địa chỉ trang
// đang chọn đúng mã người đó. Mọi trường hợp khác (không có số t_, không đọc được mã người, tải lỗi, không ai khớp, quá 6 người) chạy y như V797.
// Số V796 giữ từ lúc viết trên V795; V797 (phiên khác, ô tìm kiếm không hiện gì thì tải lại hộp thư, FB62) apply trước nên bản này dựng lại trên V797.
'use strict'
const { createHash } = require('node:crypto')
const fs = require('node:fs')
const path = require('node:path')
const assert = require('node:assert/strict')
const { NEW_CODE: OLD_CODE, NEW_MD5: OLD_MD5, BLOCK: base } = require('./build-v797-sql.cjs')
const BLOCK = { ...base, oldMd5: OLD_MD5 }
const NAME = 'migration_v796_facebook_page_inbox_same_name'
const ROLLBACK_NAME = NAME.replace('migration_', 'rollback_')
const md5 = s => createHash('md5').update(s).digest('hex')
assert.equal(OLD_MD5, 'e8614bb1674ffece15dc8355acdd72f0')

const edits = [
  // Trong trang: đọc mã người gắn với phần tử.
  [String.raw`    function selectedItem() {`,
   String.raw`    // Người trùng tên: trang gắn dữ liệu của từng người / từng dòng vào phần tử. Đọc mã người (UID Facebook) từ đó, không bấm gì.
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

    function selectedItem() {`],
  // Trong trang: bản ghi cuộc trò chuyện của một người, đọc từ mã trang.
  [String.raw`    if (action === 'searchState') {`,
   String.raw`    // Người trùng tên: mã trang của hộp thư mở theo một người có sẵn bản ghi cuộc trò chuyện của người đó (lời gọi deleteThenInsertThread), chứa mã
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

    if (action === 'searchState') {`],
  // Trong trang: chọn dòng theo mã người.
  [String.raw`      const itemBefore = selectedItem();
      // Dòng duy nhất mà là hội thoại đang mở (danh sách chưa lọc, chỉ có khách trước) thì không bấm.`,
   String.raw`      const itemBefore = selectedItem();
      // Nhiều dòng đúng tên: chỉ đọc mã người của từng dòng, không bấm.
      if (payload.listSameName) return { count: named.length, uids: named.map(rowUid) };
      // Dòng duy nhất mà là hội thoại đang mở (danh sách chưa lọc, chỉ có khách trước) thì không bấm.`],
  [String.raw`      const target = named.length === 1 ? named[0] : single ? rows[0] : null;
      if (!target) return { ok: false, rows: rows.length, matches: named.length, itemBefore, skipped, outside };
      const rowId = String(target.getAttribute('data-maiba-contact-id') || '');
      return { ok: clickSynthetic(target), rows: rows.length, matches: named.length, itemBefore, skipped, outside,
        rowId: /^[0-9]{5,20}$/.test(rowId) ? rowId : '', single: named.length === 0 };`,
   String.raw`      // Nhiều dòng đúng tên mà đã biết mã người của khách (đối chiếu mã cuộc trò chuyện): chỉ bấm dòng mang đúng mã đó.
      const mine = payload.rowUid && named.length >= 2 ? named.filter(row => rowUid(row) === String(payload.rowUid)) : [];
      const byUid = mine.length === 1;
      const target = byUid ? mine[0] : named.length === 1 ? named[0] : single ? rows[0] : null;
      if (!target) return { ok: false, rows: rows.length, matches: named.length, itemBefore, skipped, outside };
      const rowId = byUid ? String(payload.rowUid) : String(target.getAttribute('data-maiba-contact-id') || '');
      return { ok: clickSynthetic(target), rows: rows.length, matches: named.length, itemBefore, skipped, outside,
        rowId: /^[0-9]{5,20}$/.test(rowId) ? rowId : '', single: named.length === 0, byUid };`],
  // Trong trang: bấm kết quả tìm kiếm theo mã người.
  [String.raw`      // Tìm bằng tên rút gọn: hai người trở lên trùng nguyên cả tên thì không chọn ai.
      if (payload.unique && match) {`,
   String.raw`      // Những người đúng tên đang hiện, mỗi người một khung kết quả.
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
      if (payload.unique && match) {`],
  [String.raw`      return { ok: clickResult.ok, found: !!match, count: items.length, itemBefore, noResultText, clickedTag: clickResult.clickedTag, clickedText: clickResult.clickedText };`,
   String.raw`      return { ok: clickResult.ok, found: !!match, people: same.length, count: items.length, itemBefore, noResultText, clickedTag: clickResult.clickedTag, clickedText: clickResult.clickedText };`],
  // Khối: tìm kiếm.
  [String.raw`  let searchResult = await dom('clickExactSearchResult', searchQuery)
  const searchExtra = {}`,
   String.raw`  const searchExtra = {}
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
  if (!customerThread && searchResult && Number(searchResult.people) >= 2) searchExtra.sameName = { search: { people: Number(searchResult.people), skip: 'no_thread' } }`],
  [String.raw`        retry.noResultText = !!searchResult && searchResult.noResultText === true
        if (retry.found || retry.ambiguous || retry.noResultText) break`,
   String.raw`        retry.noResultText = !!searchResult && searchResult.noResultText === true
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
        if (retry.found || retry.ambiguous || retry.noResultText) break`],
  // Khối: tìm lại sau khi tải lại hộp thư (V797) cũng ra nhiều người trùng nguyên tên.
  [String.raw`        if (again.found === true) { reload.result = 'found'; break }
        if (reload.count > 0 || reload.noResultText || again.ambiguous === true) { reload.result = 'answered'; break }`,
   String.raw`        if (again.found === true) { reload.result = 'found'; break }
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
        if (reload.count > 0 || reload.noResultText || again.ambiguous === true) { reload.result = 'answered'; break }`],
  // Khối: chọn dòng.
  [String.raw`    const picked = await dom('pickConversationRow', { ...rowQuery, allowSingle }).catch(() => null)`,
   String.raw`    const picked = await dom('pickConversationRow', { ...rowQuery, allowSingle, rowUid: wantedRowUid }).catch(() => null)`],
  [String.raw`    rowPick.single = picked.single === true
    return picked`,
   String.raw`    rowPick.single = picked.single === true
    if (picked.byUid === true) rowPick.byUid = true
    return picked`],
  [String.raw`  rowPick.waitMs = Date.now() - pickStarted`,
   String.raw`  rowPick.waitMs = Date.now() - pickStarted
  // Từ 2 dòng đúng tên khách: biết số của khách thì chỉ bấm dòng của người có bản ghi chứa số đó. Không xác định được thì dừng như trước.
  if (!picked && rowPick.matches >= 2 && customerThread) {
    wantedRowUid = await resolveSameName('rows', await dom('pickConversationRow', { ...rowQuery, listSameName: true }).catch(() => null))
    throwIfCancelled()
    if (wantedRowUid) picked = await pickRow(false)
  }`],
  // Khối: xác minh trước khi gõ.
  [String.raw`      : isSameInboxName(openedName, customerName) && (!reopenedItem || header.itemId === reopenedItem) ? 'match' : 'different'`,
   String.raw`      : isSameInboxName(openedName, customerName) && (!reopenedItem || header.itemId === reopenedItem) &&
        (!resolvedItem || header.itemId === resolvedItem) ? 'match' : 'different'
    // Khung chat đúng tên nhưng là người khác với người đã xác định theo mã cuộc trò chuyện.
    if (resolvedItem && openedName && isSameInboxName(openedName, customerName) && header.itemId !== resolvedItem) headerCheck.otherPerson = true`],
  [String.raw`    if (!header.itemId || card === 'different' || (reopen.selected === 'same' && card !== 'match')) return`,
   String.raw`    if (!header.itemId || card === 'different' || (reopen.selected === 'same' && card !== 'match') || (resolvedItem && header.itemId !== resolvedItem)) return`],
  // Ảnh của lượt FB24: lọc lại danh sách theo đúng người đã bấm.
  [String.raw`      await dom('clickExactSearchResult', { ...searchQuery, unique: !!searchExtra.searchRetry })`,
   String.raw`      await dom('clickExactSearchResult', { ...searchQuery, unique: !!searchExtra.searchRetry, personUid: resolvedItem })`],
  [String.raw`pageUid: inboxPageUid, itemId: reopenedItem })`,
   String.raw`pageUid: inboxPageUid, itemId: reopenedItem || resolvedItem })`]
]
const apply = (code, changes) => changes.reduce((s, [from, to]) => {
  assert.equal(s.split(from).length, 2, 'Đoạn thay phải xuất hiện đúng một lần: ' + from.slice(0, 90))
  assert.ok(!(from + to).includes('$v796$'))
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
    `replace(${expr},\n$v796$${from}$v796$,\n$v796$${to}$v796$)`, 'code')
  return `-- ${undo ? 'Gỡ ' : ''}V796. Sinh bằng scripts/build-v796-sql.cjs. Chỉ dữ liệu, không đổi RPC hoặc tải lại schema. Dựng trên V797.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';
DO $patch$
BEGIN
  ${undo ? '' : `IF to_regclass('supabase_migrations.schema_migrations') IS NOT NULL THEN
    IF EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE name LIKE 'migration\\_v796\\_%') THEN
      RAISE EXCEPTION 'V796 đã có trong sổ';
    END IF;
  END IF;`}
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks b JOIN public.auto_engine_block_copies c ON c.engine_block_id=b.id
      JOIN public.auto_blocks orig ON orig.id=c.source_block_id
      WHERE b.id=2885 AND b.name='[engine] fb_send_page_inbox_message' AND md5(b.code)='${before}'
        AND orig.id=2679 AND md5(orig.code)='${BLOCK.sourceMd5}' FOR UPDATE OF b, orig, c)
    OR (SELECT count(*) FROM public.auto_engine_block_steps WHERE block_id=2885) <> 1
    OR NOT EXISTS (SELECT 1 FROM public.auto_engine_block_steps WHERE block_id=2885 AND id=20
      AND action_code='fb_message_page_inbox_customer' AND commit_level=1 AND reviewed_code_md5='${before}' FOR UPDATE)
    THEN RAISE EXCEPTION 'V796: block hoặc bước đã thay đổi (cần V797 trước)'; END IF;

  UPDATE public.auto_blocks SET updated_at=now(), code=${change}
    WHERE id=2885 AND md5(code)='${before}';
  UPDATE public.auto_engine_block_steps SET updated_at=now(), reviewed_code_md5='${after}'
    WHERE id=20 AND block_id=2885 AND reviewed_code_md5='${before}';
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks b JOIN public.auto_engine_block_steps s ON b.id=s.block_id
      WHERE b.id=2885 AND s.id=20 AND md5(b.code)='${after}' AND s.reviewed_code_md5=md5(b.code))
    THEN RAISE EXCEPTION 'V796: hậu kiểm block hoặc bước không khớp'; END IF;${undo ? `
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
  console.log('V796', NEW_MD5, md5(migration), md5(rollback))
}
module.exports = { NAME, ROLLBACK_NAME, OLD_CODE, NEW_CODE, NEW_MD5, BLOCK, edits, migration, rollback }
