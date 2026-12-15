#!/usr/bin/env node
// V797 (15/12/2026). Dựng trên V795 đang chạy ở khối 2885. Chỉ dữ liệu (không DDL, không nạp lại schema PostgREST). Anh chốt 15/12 ("Làm V796",
// câu và chính sách qua hộp chọn; số đổi thành V797 vì phiên "người cùng tên" đang giữ V796 cho cùng khối).
// Chiến dịch 77118 (15/12, ảnh + DOM chẩn đoán yêu cầu 122): từ một lúc, mọi khách đều ra FB23 "Không tìm thấy tên khách trong hộp thư Page" và bị
// đóng dù khách có trên Page. Gõ tên vào ô tìm kiếm thì ô không mở danh sách nào (aria-expanded false, không "Mọi người", không câu "Không tìm thấy
// kết quả"): trang hộp thư chạy ngầm trên máy đã kẹt, lần tìm lại của V772 cũng không hiện gì. 3 ngày tới 15/12 chỉ chiến dịch này có kiểu lượt đó.
// V797: sau lần tìm lại của V772 mà ô vẫn không hiện gì (0 kết quả, không có câu báo không tìm thấy) thì tải lại hộp thư một lần rồi tìm lại.
//   * Tìm ra khách: chạy tiếp như thường.
//   * Facebook trả lời (có người khác / câu "Không tìm thấy kết quả" / nhiều người trùng tên): như trước (FB23).
//   * Vẫn không hiện gì: trả mã mới FB62 thẳng (actionResult) "Hộp thư Page trên máy không tìm được khách": khách về hàng đợi, thử lại sau 30
//     phút, không tính lượt, cộng chuỗi; 4 khách liền thì tạm dừng chiến dịch kèm câu bước tiếp theo (câu B anh duyệt 15/12).
// Chỗ sửa có đúng một lần cả trong V795 lẫn bản V796 đang viết ở worktree page-inbox-same-name, nên bản sửa áp được lên bản nào lên trước.
//   node scripts/build-v797-sql.cjs            ghi migration + bản gỡ
//   node scripts/build-v797-sql.cjs --check    chỉ kiểm file đang có khớp bộ sinh
'use strict'
const { createHash } = require('node:crypto')
const fs = require('node:fs')
const path = require('node:path')
const assert = require('node:assert/strict')
const { NEW_CODE: OLD_CODE, NEW_MD5: OLD_MD5, BLOCK: base } = require('./build-v795-sql.cjs')

const NAME = 'migration_v797_facebook_page_inbox_search_reload'
const ROLLBACK_NAME = NAME.replace('migration_', 'rollback_')
const SOURCE = 'v797'
const ACTION = 'fb_message_page_inbox_customer'
const BLOCK = { ...base, oldMd5: OLD_MD5 }
const STEP = { id: 20, commitLevel: 1 }
const SIGNS_MD5 = '819aaddca8f24b6b4e7aab08f927f4ac'
const md5 = s => createHash('md5').update(s, 'utf8').digest('hex')
const lit = text => text == null ? 'NULL' : `'${String(text).replace(/'/g, "''")}'`
assert.equal(OLD_MD5, '6d8d4815553de21bb222ac009328b96e')
assert.equal(BLOCK.sourceMd5, '86217720edd3c1c04495c7c061d26bea')

// Câu anh duyệt qua hộp chọn 15/12/2026: câu 1 bỏ đuôi "nên chưa gửi" (anh sửa), bước tiếp theo là câu B (câu ghi chú lúc tạm dừng 77118).
const FB62 = {
  code: 'err_fb_page_inbox_search_not_responding', pub: 'FB62', cls: 'transient',
  title: 'Hộp thư Page trên máy không tìm được khách',
  help: 'Vui lòng mở tab Trình duyệt của tài khoản, vào hộp thư Page và thử tìm tên một khách; tìm được thì tắt hẳn app, mở lại rồi bấm Tiếp tục.'
}
const REQUEUE_MINUTES = 30
const STREAK = 4

const edits = [
  [`    retry.ms = Date.now() - retryStarted
  }
  if (!searchResult || searchResult.found !== true) {`,
  `    retry.ms = Date.now() - retryStarted
  }
  // Ô tìm kiếm vẫn không hiện gì sau lần tìm lại (không người nào, không có câu "Không tìm thấy kết quả"): trang hộp thư trên máy thường đã kẹt
  // (chiến dịch 77118 ngày 15/12). Tải lại hộp thư một lần rồi tìm lại. Vẫn không hiện gì thì không báo "không tìm thấy khách" (đóng khách) mà trả
  // mã ${FB62.pub} thẳng để khách về hàng đợi. Tới đây chưa bấm, chưa nhập hay gửi gì.
  if (searchExtra.searchRetry && searchResult && searchResult.found !== true && (Number(searchResult.count) || 0) === 0
      && searchResult.noResultText !== true && searchResult.ambiguous !== true) {
    const reloadText = searchExtra.searchRetry.kind === 'short' ? nameWords[0] + ' ' + nameWords[nameWords.length - 1] : customerName
    const reload = { result: 'stuck', reads: 0, count: 0, noResultText: false, ms: 0 }
    searchExtra.searchReload = reload
    const reloadStarted = Date.now()
    try {
      if (!/^\\d+$/.test(inboxPageUid)) throw new Error('Thiếu Page ID hợp lệ để khôi phục Business Inbox')
      const inboxBaseUrl = String(vars.pageInboxUrl || input.pageInboxUrl || 'https://business.facebook.com/latest/inbox/all').trim()
      helpers.log('Ô tìm kiếm inbox page không hiện kết quả; đang tải lại hộp thư')
      throwIfCancelled()
      await page.navigate(inboxBaseUrl + '?asset_id=' + encodeURIComponent(inboxPageUid))
      await helpers.sleep(stepMs + 5000, signal)
      await prepareInboxSearch()
      await dom('setSearchText', { selector: searchInputXpath, text: reloadText })
      await helpers.sleep(stepMs + 3000, signal)
      for (let read = 0; read < 3; read++) {
        if (read > 0) await helpers.sleep(2000, signal)
        throwIfCancelled()
        const typed = await dom('searchTextMatches', { selector: searchInputXpath, text: reloadText })
        if (!typed || typed.ok !== true) break
        const again = await dom('clickExactSearchResult', { ...searchQuery, unique: true })
        reload.reads++
        if (!again) continue
        searchResult = again
        reload.count = Number(again.count) || 0
        reload.noResultText = again.noResultText === true
        if (again.found === true) { reload.result = 'found'; break }
        if (reload.count > 0 || reload.noResultText || again.ambiguous === true) { reload.result = 'answered'; break }
      }
    } catch (error) {
      throwIfCancelled()
      // Lỗi mạng khi mở trang giữ đường cũ (luật lỗi mạng của engine), không đổi thành ${FB62.pub}.
      if (/ERR_[A-Z_]+ \\(-\\d+\\)/.test(String((error && error.message) || error))) throw error
      reload.failed = true
    }
    reload.ms = Date.now() - reloadStarted
    if (reload.result === 'stuck') {
      if (canCapture) await helpers.captureInboxSearchMiss().catch(() => null)
      throwIfCancelled()
      // Ảnh phải thấy ô tìm kiếm lúc lỗi. Lượt sau tự xóa ô này trước khi tìm.
      searchNeedsCleanup = false
      const stuckMessage = '${FB62.title}'
      return {
        ...evidenceSample(), error: stuckMessage, reason: 'search_not_responding', customerName, customerPsid, ...searchExtra,
        actionResult: {
          actionCode: '${ACTION}', statusCode: 'campaign_detail_failed', errorCode: '${FB62.code}',
          inputDataId: vars.inputDataId ?? null, operationState: 'not_committed', message: stuckMessage,
          data: { source: 'fb_send_page_inbox_message', reason: 'search_not_responding', searchRetry: searchExtra.searchRetry, searchReload: reload }
        }
      }
    }
  }
  if (!searchResult || searchResult.found !== true) {`]
]
const apply = (code, changes) => changes.reduce((s, [from, to]) => {
  assert.equal(s.split(from).length, 2, 'Đoạn thay phải xuất hiện đúng một lần: ' + from.slice(0, 90))
  assert.ok(!(from + to).includes('$v797$'))
  return s.replace(from, () => to)
}, code)
const reverse = [...edits].reverse().map(([from, to]) => [to, from])
const NEW_CODE = apply(OLD_CODE, edits)
const NEW_MD5 = md5(NEW_CODE)
assert.equal(apply(NEW_CODE, reverse), OLD_CODE)
assert.ok(!OLD_CODE.includes('$v797$'))
new (Object.getPrototypeOf(async function () {}).constructor)('page', 'helpers', 'vars', 'input', 'signal', NEW_CODE)
// Các tên đoạn chèn dùng phải đã có trong phạm vi đó của V795.
for (const name of ['const nameWords', 'const searchQuery', 'const inboxPageUid', 'async function prepareInboxSearch', 'const evidenceSample',
  'const canCapture', 'let searchNeedsCleanup', 'searchInputXpath']) assert.ok(OLD_CODE.includes(name), name)

const POLICY_COLUMNS = ['error_code', 'action_code', 'campaign_action_id', 'detail_status_id', 'detail_mode', 'log_template', 'campaign_note_template',
  'quota_effect', 'target_streak_effect', 'streak_threshold', 'target_effect', 'requeue_after_minutes', 'remaining_steps', 'lock_action_codes',
  'lock_mode', 'run_effect', 'pace_mode', 'campaign_effect', 'account_effect', 'login_effect', 'description', 'source']
// Khách về hàng đợi (hẹn 30 phút để lượt chạy tiếp khách sau), không ghi dòng lịch sử (như NET01), không tính lượt; cộng chuỗi, đủ 4 khách liền thì
// tạm dừng chiến dịch (câu dừng nối câu bước tiếp theo của mã FB). Chưa gửi gì nên không nghỉ giữa hai khách.
const POLICY = {
  error_code: FB62.code, action_code: ACTION, campaign_action_id: null, detail_status_id: null, detail_mode: 'suppress',
  log_template: FB62.title, campaign_note_template: `${FB62.title} (${FB62.pub}).`, quota_effect: 'no_count', target_streak_effect: 'increment',
  streak_threshold: STREAK, target_effect: 'requeue_after', requeue_after_minutes: REQUEUE_MINUTES, remaining_steps: 'skip', lock_action_codes: [],
  lock_mode: 'fixed_minutes', run_effect: 'continue', pace_mode: 'none', campaign_effect: 'pause', account_effect: 'none', login_effect: 'none',
  description: `[anh chốt 15/12] ${FB62.pub} hộp thư Page: ô tìm kiếm không hiện gì kể cả sau khi tải lại hộp thư; khách về hàng đợi ${REQUEUE_MINUTES} phút, không tính lượt, cộng chuỗi, ${STREAK} khách liền thì tạm dừng chiến dịch.`,
  source: SOURCE
}
const policyValue = policy => `  (${POLICY_COLUMNS.map(col => {
  const v = policy[col]
  if (v === undefined || v === null) return 'NULL'
  if (Array.isArray(v)) return `ARRAY[${v.map(lit).join(', ')}]::text[]`
  return typeof v === 'number' ? String(v) : lit(v)
}).join(', ')})`

// Phần mã + chính sách (bài kiểm bộ lập lịch Desktop chạy riêng phần này trên DB thử của nó).
const CODES_POLICIES_SQL = `INSERT INTO public.auto_error (error_type, error_code, error_name, error_desc, noti_running_process, noti_campaign,
  disable_action_codes, counts_toward_limit, counts_toward_bad_target, disable_action_mode, zalo_error_codes, zalo_action_codes,
  is_active, is_delete, public_code, error_class, customer_title, customer_help)
VALUES ('engine v2', ${lit(FB62.code)}, ${lit(FB62.title)}, ${lit(`V797 (engine v2): ${FB62.title}`)}, NULL, NULL, '{}', false, false, 'fixed_minutes',
  '{}', '{}', true, false, ${lit(FB62.pub)}, ${lit(FB62.cls)}, ${lit(FB62.title)}, ${lit(FB62.help)});

INSERT INTO public.auto_outcome_policies (${POLICY_COLUMNS.join(', ')}) VALUES
${policyValue(POLICY)};`

const EXPECT = { target_effect: 'requeue_after', requeue_after_minutes: String(REQUEUE_MINUTES), target_streak_effect: 'increment',
  streak_threshold: String(STREAK), campaign_effect: 'pause', quota_effect: 'no_count', detail_mode: 'suppress', run_effect: 'continue',
  remaining_steps: 'skip', pace_mode: 'none', log_template: FB62.title }
const policyChecks = ['before_send', 'in_flight', 'after_send'].map(phase => `
  v_p := public.aka_agent_engine_resolve_policy(${lit(FB62.code)}, NULL, ${lit(ACTION)}, 'facebook_page_to_message', 'desktop', ${lit(phase)});
  IF ${Object.entries(EXPECT).map(([k, v]) => `v_p->>${lit(k)} IS DISTINCT FROM ${lit(v)}`).join('\n     OR ')} THEN
    RAISE EXCEPTION 'V797 postflight: chính sách ${FB62.pub} (%) ra %', ${lit(phase)}, v_p;
  END IF;`).join('')
const SIGNAL = { kind: 'block', code: FB62.code, errorCode: FB62.code, message: FB62.title }

const Q = '$v797$'
const dq = text => `${Q}${text}${Q}`
const change = list => list.reduce((expr, [from, to]) => `replace(${expr},\n${dq(from)},\n${dq(to)})`, 'code')

const migration = `-- ${NAME}: hộp thư Page, ô tìm kiếm không hiện gì (trang trên máy kẹt) thì tải lại hộp thư rồi tìm lại; vẫn không hiện thì mã mới ${FB62.pub}
-- (khách về hàng đợi, ${STREAK} khách liền thì tạm dừng chiến dịch) thay FB23 đóng khách. Anh chốt 15/12/2026 qua hộp chọn
-- (docs/ENGINE_V2_FACEBOOK_PAGE_INBOX_SEARCH_RELOAD_V797.md). Sinh bằng scripts/build-v797-sql.cjs (khối dựng từ scripts/build-v795-sql.cjs),
-- không sửa tay. Chỉ dữ liệu, không DDL (không nạp lại schema PostgREST).
--   * Bản "[engine]" của khối gửi tin hộp thư Page (2885; bộ cũ 2679 không đổi): md5 ${OLD_MD5} -> ${NEW_MD5}.
--   * Mã mới ${FB62.pub} "${FB62.title}", câu bước tiếp theo "${FB62.help}"
--   * Chính sách hộp thư Page: khách về hàng đợi hẹn ${REQUEUE_MINUTES} phút, không ghi dòng lịch sử, không tính lượt, cộng chuỗi; ${STREAK} khách liền thì tạm
--     dừng chiến dịch; chạy tiếp khách sau, không nghỉ.
--   * Thêm ${FB62.pub} vào engine.error_watch.knownCodes như FB61 (bộ kiểm lỗi không mở ca "mã chưa có kết luận").
-- Gỡ: ${ROLLBACK_NAME}.sql.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

DO $pre$
DECLARE v_n integer;
BEGIN
  IF to_regclass('supabase_migrations.schema_migrations') IS NOT NULL THEN
    IF EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE name LIKE 'migration\\_v797\\_%') THEN
      RAISE EXCEPTION 'V797: sổ migration đã có migration_v797_%%, không chạy lại';
    END IF;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks b JOIN public.auto_engine_block_copies c ON c.engine_block_id = b.id
      JOIN public.auto_blocks orig ON orig.id = c.source_block_id
      WHERE b.id = 2885 AND b.name = '[engine] fb_send_page_inbox_message' AND md5(b.code) = '${OLD_MD5}'
        AND orig.id = 2679 AND md5(orig.code) = '${BLOCK.sourceMd5}' FOR UPDATE OF b, orig, c) THEN
    RAISE EXCEPTION 'V797: khối 2885 khác bản V795 đã đọc (md5 ${OLD_MD5}), đọc lại và sinh lại';
  END IF;
  SELECT count(*) INTO v_n FROM public.auto_engine_block_steps WHERE block_id = 2885;
  IF v_n <> 1 THEN RAISE EXCEPTION 'V797: khối 2885 có % dòng danh mục bước, cần 1', v_n; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_engine_block_steps WHERE id = ${STEP.id} AND block_id = 2885 AND action_code = ${lit(ACTION)}
                   AND commit_level = ${STEP.commitLevel} AND reviewed_code_md5 = '${OLD_MD5}' FOR UPDATE) THEN
    RAISE EXCEPTION 'V797: dòng danh mục bước ${STEP.id} khác bản đã đọc';
  END IF;
  IF EXISTS (SELECT 1 FROM public.auto_error WHERE error_code = ${lit(FB62.code)} OR public_code = ${lit(FB62.pub)}) THEN
    RAISE EXCEPTION 'V797: đã có mã ${FB62.pub}';
  END IF;
  IF EXISTS (SELECT 1 FROM public.auto_outcome_policies WHERE source = ${lit(SOURCE)}) THEN
    RAISE EXCEPTION 'V797: đã có dòng chính sách nguồn ${SOURCE}';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_system_settings WHERE key = 'engine.error_watch' AND jsonb_typeof(value::jsonb->'knownCodes') = 'array') THEN
    RAISE EXCEPTION 'V797: dòng engine.error_watch không có knownCodes';
  END IF;
END $pre$;

${CODES_POLICIES_SQL}

UPDATE public.auto_blocks SET updated_at = now(), code = ${change(edits)}
 WHERE id = 2885 AND md5(code) = '${OLD_MD5}';
UPDATE public.auto_engine_block_steps SET reviewed_code_md5 = '${NEW_MD5}', updated_at = now()
 WHERE id = ${STEP.id} AND block_id = 2885 AND reviewed_code_md5 = '${OLD_MD5}';

UPDATE public.auto_system_settings
   SET value = jsonb_set(value::jsonb, '{knownCodes}', (value::jsonb->'knownCodes') || jsonb_build_array(${lit(FB62.code)}::text))::text, updated_at = now()
 WHERE key = 'engine.error_watch' AND NOT ((value::jsonb->'knownCodes') ? ${lit(FB62.code)});

DO $post$
DECLARE v_p jsonb; v_text text; v_n integer;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks b JOIN public.auto_engine_block_steps s ON b.id = s.block_id
      WHERE b.id = 2885 AND s.id = ${STEP.id} AND md5(b.code) = '${NEW_MD5}' AND s.reviewed_code_md5 = md5(b.code)) THEN
    RAISE EXCEPTION 'V797 postflight: khối hoặc bước không ra đúng bản mong đợi (md5 ${NEW_MD5})';
  END IF;
  IF (SELECT md5(value) FROM public.auto_system_settings WHERE key = 'facebook.error_signs') IS DISTINCT FROM '${SIGNS_MD5}' THEN
    RAISE EXCEPTION 'V797 postflight: dòng facebook.error_signs đã đổi';
  END IF;
  SELECT count(*) INTO v_n FROM public.auto_outcome_policies WHERE source = ${lit(SOURCE)} AND is_active AND NOT is_delete;
  IF v_n <> 1 THEN RAISE EXCEPTION 'V797 postflight: % dòng chính sách mới', v_n; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_error WHERE error_code = ${lit(FB62.code)} AND public_code = ${lit(FB62.pub)} AND is_active AND NOT is_delete
                   AND customer_title = ${lit(FB62.title)} AND customer_help = ${lit(FB62.help)} AND error_class = ${lit(FB62.cls)}) THEN
    RAISE EXCEPTION 'V797 postflight: mã ${FB62.pub}';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_system_settings WHERE key = 'engine.error_watch' AND (value::jsonb->'knownCodes') ? ${lit(FB62.code)}) THEN
    RAISE EXCEPTION 'V797 postflight: knownCodes chưa có ${FB62.pub}';
  END IF;
${policyChecks}
  SELECT c.error_code INTO v_text FROM public.aka_agent_engine_classify_signal('facebook', ${lit(ACTION)}, 'before_send',
    ${lit(JSON.stringify(SIGNAL))}::jsonb) c;
  IF v_text IS DISTINCT FROM ${lit(FB62.code)} THEN RAISE EXCEPTION 'V797 postflight: tín hiệu ${FB62.pub} ra %', v_text; END IF;
END $post$;

COMMIT;
`

const rollback = `-- Gỡ ${NAME}: trả khối 2885 và danh mục bước ${STEP.id} về bản V795; tắt ${FB62.pub} và dòng chính sách nguồn ${SOURCE} (không xoá:
-- auto_engine_outcomes có thể đã giữ mã); bỏ ${FB62.pub} khỏi engine.error_watch.knownCodes. Chỉ chạy khi khối đang đúng bản V797 (đã ai sửa sau
-- V797 thì dừng, không ghi đè). Khách đang về hàng đợi vì ${FB62.pub} giữ nguyên, tới hẹn thì chạy như thường. Sinh bằng scripts/build-v797-sql.cjs.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

DO $pre$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = 2885 AND md5(code) = '${NEW_MD5}' FOR UPDATE)
    OR NOT EXISTS (SELECT 1 FROM public.auto_engine_block_steps WHERE id = ${STEP.id} AND block_id = 2885 AND reviewed_code_md5 = '${NEW_MD5}' FOR UPDATE) THEN
    RAISE EXCEPTION 'Gỡ V797: khối hoặc bước khác bản V797 (md5 ${NEW_MD5})';
  END IF;
END $pre$;

UPDATE public.auto_blocks SET updated_at = now(), code = ${change(reverse)}
 WHERE id = 2885 AND md5(code) = '${NEW_MD5}';
UPDATE public.auto_engine_block_steps SET reviewed_code_md5 = '${OLD_MD5}', updated_at = now()
 WHERE id = ${STEP.id} AND block_id = 2885 AND reviewed_code_md5 = '${NEW_MD5}';
UPDATE public.auto_outcome_policies SET is_active = false WHERE source = ${lit(SOURCE)} AND is_active;
UPDATE public.auto_error SET is_active = false, updated_at = now() WHERE error_code = ${lit(FB62.code)};
UPDATE public.auto_system_settings
   SET value = jsonb_set(value::jsonb, '{knownCodes}', (value::jsonb->'knownCodes') - ${lit(FB62.code)})::text, updated_at = now()
 WHERE key = 'engine.error_watch' AND (value::jsonb->'knownCodes') ? ${lit(FB62.code)};

DO $post$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = 2885 AND md5(code) = '${OLD_MD5}')
     OR EXISTS (SELECT 1 FROM public.auto_engine_block_steps WHERE block_id = 2885 AND reviewed_code_md5 IS DISTINCT FROM '${OLD_MD5}')
     OR EXISTS (SELECT 1 FROM public.auto_outcome_policies WHERE source = ${lit(SOURCE)} AND is_active)
     OR EXISTS (SELECT 1 FROM public.auto_error WHERE error_code = ${lit(FB62.code)} AND is_active)
     OR EXISTS (SELECT 1 FROM public.auto_system_settings WHERE key = 'engine.error_watch' AND (value::jsonb->'knownCodes') ? ${lit(FB62.code)}) THEN
    RAISE EXCEPTION 'Gỡ V797: dữ liệu chưa về bản V795';
  END IF;
  IF to_regclass('supabase_migrations.schema_migrations') IS NOT NULL THEN
    DELETE FROM supabase_migrations.schema_migrations WHERE name = '${NAME}';
  END IF;
END $post$;

COMMIT;
`

module.exports = { NAME, ROLLBACK_NAME, SOURCE, ACTION, BLOCK, STEP, FB62, POLICY, REQUEUE_MINUTES, STREAK, SIGNS_MD5,
  OLD_CODE, NEW_CODE, NEW_MD5, edits, CODES_POLICIES_SQL, migration, rollback }

if (require.main === module) {
  for (const [name, body] of [[NAME, migration], [ROLLBACK_NAME, rollback]]) {
    const file = path.join(__dirname, '..', 'migrations', name + '.sql')
    if (process.argv.includes('--check')) assert.equal(fs.readFileSync(file, 'utf8'), body, `${name}.sql lệch bộ sinh`)
    else fs.writeFileSync(file, body)
  }
  console.log('V797', `${OLD_MD5} -> ${NEW_MD5}`, md5(migration), md5(rollback))
}
