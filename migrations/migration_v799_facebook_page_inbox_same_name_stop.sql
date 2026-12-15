-- V799. Sinh bằng scripts/build-v799-sql.cjs. Chỉ dữ liệu, không đổi RPC hoặc tải lại schema. Dựng trên V796.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';
DO $patch$
BEGIN
  IF to_regclass('supabase_migrations.schema_migrations') IS NOT NULL THEN
    IF EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE name LIKE 'migration\_v799\_%') THEN
      RAISE EXCEPTION 'V799 đã có trong sổ';
    END IF;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks b JOIN public.auto_engine_block_copies c ON c.engine_block_id=b.id
      JOIN public.auto_blocks orig ON orig.id=c.source_block_id
      WHERE b.id=2885 AND b.name='[engine] fb_send_page_inbox_message' AND md5(b.code)='f30be95b7623693a23012d2d4c56af81'
        AND orig.id=2679 AND md5(orig.code)='86217720edd3c1c04495c7c061d26bea' FOR UPDATE OF b, orig, c)
    OR (SELECT count(*) FROM public.auto_engine_block_steps WHERE block_id=2885) <> 1
    OR NOT EXISTS (SELECT 1 FROM public.auto_engine_block_steps WHERE block_id=2885 AND id=20
      AND action_code='fb_message_page_inbox_customer' AND commit_level=1 AND reviewed_code_md5='f30be95b7623693a23012d2d4c56af81' FOR UPDATE)
    THEN RAISE EXCEPTION 'V799: block hoặc bước đã thay đổi (cần V796 trước)'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_error WHERE error_code='err_fb_page_inbox_duplicate_name' AND public_code='FB61' AND is_active AND NOT is_delete)
    THEN RAISE EXCEPTION 'V799: thiếu mã trùng tên FB61 (V776)'; END IF;

  UPDATE public.auto_blocks SET updated_at=now(), code=replace(replace(replace(replace(code,
$v799$      // Tìm bằng tên rút gọn: hai người trở lên trùng nguyên cả tên thì không chọn ai.
      if (payload.unique && match) {$v799$,
$v799$      // Chiến dịch không cho gửi người trùng tên: từ hai người đúng nguyên tên mà chưa biết ai là khách thì không chọn ai.
      if (payload.stopSameName && same.length >= 2) return { ok: false, found: false, ambiguous: true, people: same.length, count: items.length, itemBefore, noResultText };
      // Tìm bằng tên rút gọn: hai người trở lên trùng nguyên cả tên thì không chọn ai.
      if (payload.unique && match) {$v799$),
$v799$        if (people.length === 0 || people.some(el => el !== person(match))) return { ok: false, found: false, ambiguous: true, count: items.length, itemBefore, noResultText };$v799$,
$v799$        if (people.length === 0 || people.some(el => el !== person(match))) return { ok: false, found: false, ambiguous: true, people: same.length, count: items.length, itemBefore, noResultText };$v799$),
$v799$  const knownPerson = customerThread
    ? await resolveSameName('search', await dom('clickExactSearchResult', { ...searchQuery, listSameName: true }).catch(() => null))
    : ''
  let searchResult = await dom('clickExactSearchResult', knownPerson ? { ...searchQuery, personUid: knownPerson } : searchQuery)$v799$,
$v799$  // Ô "Vẫn gửi khi Page có nhiều người trùng tên với khách" của chiến dịch, app đưa vào lượt (true / false). Không tích: ô tìm kiếm ra từ 2 người
  // trùng nguyên tên mà không xác định được ai là khách thì không bấm ai, không gửi. Tích: bấm người đầu như trước.
  // Bản app chưa có ô này không đưa biến: chạy như trước.
  const sameNameBlocked = vars.pageInboxSendSameName === false
  const knownPerson = customerThread
    ? await resolveSameName('search', await dom('clickExactSearchResult', { ...searchQuery, listSameName: true }).catch(() => null))
    : ''
  let searchResult = await dom('clickExactSearchResult',
    { ...searchQuery, ...(knownPerson ? { personUid: knownPerson } : {}), ...(sameNameBlocked ? { stopSameName: true } : {}) })$v799$),
$v799$  if (!searchResult || searchResult.found !== true) {
    if (canCapture) await helpers.captureInboxSearchMiss().catch(() => null)
    throwIfCancelled()
    const sample = evidenceSample()$v799$,
$v799$  // Nhiều người trùng nguyên tên mà không xác định được ai là khách, chiến dịch không cho gửi người trùng tên: không bấm ai, không đọc khung chat,
  // không gửi. Trả mã trùng tên thẳng như bước chọn dòng, không qua dấu hiệu lỗi. Chưa nhập hay gửi gì.
  if (sameNameBlocked && searchResult && searchResult.found !== true && searchResult.ambiguous === true && Number(searchResult.people) >= 2) {
    const stopStage = searchExtra.searchReload ? 'reload' : searchExtra.searchRetry ? 'retry' : 'search'
    const sameNameInfo = searchExtra.sameName = searchExtra.sameName || {}
    const stopInfo = sameNameInfo[stopStage] = sameNameInfo[stopStage] || { people: Number(searchResult.people) || 0 }
    stopInfo.stopped = true
    const sameNameMessage = 'Page có nhiều cuộc trò chuyện cùng tên với khách này, chưa gửi để tránh gửi nhầm người'
    // Ảnh phải thấy những người trùng tên ở ô tìm kiếm: giữ ô tìm kiếm. Lượt sau tự xoá ô này trước khi tìm.
    searchNeedsCleanup = false
    return {
      ...evidenceSample(), error: sameNameMessage, reason: 'duplicate_name', customerName, customerPsid, ...searchExtra,
      actionResult: {
        actionCode: 'fb_message_page_inbox_customer', statusCode: 'campaign_detail_failed', errorCode: 'err_fb_page_inbox_duplicate_name',
        inputDataId: vars.inputDataId ?? null, operationState: 'not_committed', message: sameNameMessage,
        data: { source: 'fb_send_page_inbox_message', reason: 'duplicate_name', stage: stopStage, sameName: sameNameInfo }
      }
    }
  }
  if (!searchResult || searchResult.found !== true) {
    if (canCapture) await helpers.captureInboxSearchMiss().catch(() => null)
    throwIfCancelled()
    const sample = evidenceSample()$v799$)
    WHERE id=2885 AND md5(code)='f30be95b7623693a23012d2d4c56af81';
  UPDATE public.auto_engine_block_steps SET updated_at=now(), reviewed_code_md5='4362d7db35535a24229d74ccb8fd4c6b'
    WHERE id=20 AND block_id=2885 AND reviewed_code_md5='f30be95b7623693a23012d2d4c56af81';
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks b JOIN public.auto_engine_block_steps s ON b.id=s.block_id
      WHERE b.id=2885 AND s.id=20 AND md5(b.code)='4362d7db35535a24229d74ccb8fd4c6b' AND s.reviewed_code_md5=md5(b.code))
    THEN RAISE EXCEPTION 'V799: hậu kiểm block hoặc bước không khớp'; END IF;
END $patch$;
COMMIT;
