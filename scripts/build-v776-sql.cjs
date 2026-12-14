#!/usr/bin/env node
// Sinh migration V776 (anh chốt 12/12/2026 qua hộp chọn, docs/ENGINE_V2_FACEBOOK_PAGE_INBOX_FB24_TEXT_V776.md): FB24 ghi "Không tồn tại" dù khách vẫn
// có trên Page nên khách hỏi lại. Đo từ lúc áp V773: 10 lượt FB24 = 5 Page có 2 cuộc trò chuyện đúng y tên khách (không bấm dòng nào), 3 mở ra cuộc
// trò chuyện không phải tin nhắn, 2 Facebook không hiện cuộc trò chuyện nào khi tìm tên.
//   1. Ca trùng tên ra mã mới FB61 "Page có nhiều cuộc trò chuyện cùng tên với khách này, chưa gửi để tránh gửi nhầm người": khối 2885 dừng ngay
//      sau bước chọn dòng (không đọc tên khung chat, không gửi), trả mã thẳng bằng actionResult (như V690), không qua dấu hiệu lỗi. Chính sách như
//      FB26: đóng data, ghi thất bại, không tính lượt, không cộng chuỗi, chạy tiếp.
//   2. FB24 còn lại: câu "Không mở được đúng cuộc trò chuyện của khách này trên Page nên chưa gửi", trạng thái "Thất bại" thay "Không tồn tại"
//      (dòng chính sách riêng cho hộp thư Page; đóng data, không tính lượt, không cộng chuỗi, chạy tiếp như hôm nay).
// Trước V776, khi Page có 2 cuộc trò chuyện trùng tên mà khung chat đang mở là khách trước cùng tên thì bước đọc tên coi là đúng người và gửi
// (306 / 306 lượt gửi được từ lúc áp V773 đều đã bấm đúng dòng nên chưa xảy ra); V776 dừng trước bước đó.
// Chỉ dữ liệu (không DDL, không nạp lại schema PostgREST), chỉ bản "[engine]" của khối 2885 (bộ cũ 2679 không đổi), dựng trên bản V775 đang chạy.
//   node scripts/build-v776-sql.cjs            ghi migration + bản gỡ
//   node scripts/build-v776-sql.cjs --check    chỉ kiểm file đang có khớp bộ sinh
'use strict'
const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')
const V775 = require('./build-v775-sql.cjs')

const ROOT = path.resolve(__dirname, '..')
const NAME = 'migration_v776_facebook_page_inbox_fb24_text'
const ROLLBACK_NAME = 'rollback_v776_facebook_page_inbox_fb24_text'
const SOURCE = 'v776'
const md5 = text => crypto.createHash('md5').update(text, 'utf8').digest('hex')
const lit = text => text == null ? 'NULL' : `'${String(text).replace(/'/g, "''")}'`
const LIVE = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures/engine-v2-facebook/v776-live-20261212.json'), 'utf8'))

const ACTION = 'fb_message_page_inbox_customer'
const BLOCK = { id: 2885, name: '[engine] fb_send_page_inbox_message', sourceId: 2679, oldMd5: V775.NEW_MD5 }
const STEP = { id: 20, commitLevel: 1, sendOps: [] }
const SIGNS_MD5 = '819aaddca8f24b6b4e7aab08f927f4ac'
if (LIVE.block.id !== BLOCK.id || LIVE.block.name !== BLOCK.name || LIVE.block.md5 !== BLOCK.oldMd5) throw new Error('Fixture khối 2885 lệch bản V775')
if (LIVE.step.id !== STEP.id || LIVE.step.reviewed_code_md5 !== BLOCK.oldMd5 || LIVE.step.commit_level !== STEP.commitLevel
  || JSON.stringify(LIVE.step.send_ops) !== '[]') throw new Error('Fixture danh mục bước lệch')
if (LIVE.signs.md5 !== SIGNS_MD5) throw new Error('Fixture dấu hiệu lệch')
if (LIVE.pubMax !== 'FB60') throw new Error('Fixture: mã FB lớn nhất không phải FB60')

// Câu anh duyệt qua hộp chọn 12/12/2026; không có câu bước tiếp theo.
const FB61 = { code: 'err_fb_page_inbox_duplicate_name', pub: 'FB61', cls: 'target_permanent',
  title: 'Page có nhiều cuộc trò chuyện cùng tên với khách này, chưa gửi để tránh gửi nhầm người' }
const FB24 = { code: 'err_fb_page_inbox_wrong_conversation', pub: 'FB24', id: 83,
  title: 'Không mở được đúng cuộc trò chuyện của khách này trên Page nên chưa gửi',
  oldTitle: 'Chưa xác minh được người nhận trên Page', oldNoti: 'Chưa xác minh được đúng hội thoại khách trên Page' }
const FB26 = { code: 'err_fb_page_inbox_cannot_reply_blocked_by_user', pub: 'FB26', title: 'Page không gửi được tin cho người này nữa' }
const FB60 = { code: 'err_fb_page_inbox_conversation_load_failed', pub: 'FB60', title: 'Facebook báo lỗi khi mở cuộc trò chuyện với người này' }
const note = c => `${c.title} (${c.pub}).`
const FB24_ERROR = LIVE.errors.find(e => e.error_code === FB24.code)
if (!FB24_ERROR || FB24_ERROR.id !== FB24.id || FB24_ERROR.public_code !== FB24.pub || FB24_ERROR.customer_title !== FB24.oldTitle
  || FB24_ERROR.noti_campaign !== FB24.oldNoti || FB24_ERROR.noti_running_process !== FB24.oldNoti) throw new Error('Fixture mã FB24 lệch')
const FB26_POLICY = LIVE.policies.find(p => p.error_code === FB26.code && p.action_code === ACTION)
if (!FB26_POLICY || FB26_POLICY.id !== 430 || FB26_POLICY.source !== 'v591') throw new Error('Fixture chính sách FB26 lệch')
const FB24_GENERIC = LIVE.policies.find(p => p.error_code === FB24.code)
if (!FB24_GENERIC || FB24_GENERIC.id !== 357 || FB24_GENERIC.action_code !== null || FB24_GENERIC.detail_mode !== 'inherit'
  || LIVE.policies.some(p => p.error_code === FB24.code && p.action_code === ACTION)) throw new Error('Fixture chính sách FB24 lệch')

// Khối: dừng ngay sau bước chọn dòng khi Page có từ 2 dòng đúng y tên khách. Trả mã thẳng (Desktop ghi theo actionResult như V690).
const EDITS = [{
  from: '  rowPick.waitMs = Date.now() - pickStarted\n  if (picked) {\n',
  to: [
    '  rowPick.waitMs = Date.now() - pickStarted',
    '  // Page có từ 2 cuộc trò chuyện đúng y tên khách: không biết người nào là khách nên không bấm, không đọc tên khung chat (khung có thể đang là',
    '  // khách trước cùng tên), không gửi. Trả mã thẳng, không qua dấu hiệu lỗi. Chưa nhập hay gửi gì.',
    '  if (!picked && rowPick.matches >= 2) {',
    `    const duplicateMessage = '${FB61.title}'`,
    '    return {',
    "      error: duplicateMessage, reason: 'duplicate_name', customerName, customerPsid, ...searchExtra,",
    '      actionResult: {',
    `        actionCode: '${ACTION}', statusCode: 'campaign_detail_failed', errorCode: '${FB61.code}',`,
    "        inputDataId: vars.inputDataId ?? null, operationState: 'not_committed', message: duplicateMessage,",
    "        data: { source: 'fb_send_page_inbox_message', reason: 'duplicate_name', rowPick }",
    '      }',
    '    }',
    '  }',
    '  if (picked) {',
    ''
  ].join('\n')
}]
let NEW_CODE = V775.NEW_CODE
for (const edit of EDITS) {
  if (NEW_CODE.split(edit.from).length !== 2) throw new Error('Đoạn code cần sửa phải xuất hiện đúng một lần')
  NEW_CODE = NEW_CODE.replace(edit.from, () => edit.to)
}
for (const edit of EDITS) if (NEW_CODE.split(edit.to).length !== 2) throw new Error('Đoạn code mới phải xuất hiện đúng một lần')
const NEW_MD5 = md5(NEW_CODE)
new (Object.getPrototypeOf(async function () {}).constructor)('page', 'helpers', 'vars', 'input', 'signal', NEW_CODE)
const Q = '$v776$'
for (const text of [V775.NEW_CODE, NEW_CODE, ...EDITS.flatMap(e => [e.from, e.to])]) if (text.includes(Q)) throw new Error('Code chứa dấu nháy $v776$')
const dq = text => `${Q}${text}${Q}`

const POLICY_COLUMNS = ['error_code', 'action_code', 'campaign_action_id', 'detail_status_id', 'detail_mode', 'log_template', 'campaign_note_template',
  'quota_effect', 'target_streak_effect', 'streak_threshold', 'target_effect', 'remaining_steps', 'lock_action_codes', 'lock_mode', 'run_effect',
  'pace_mode', 'campaign_effect', 'account_effect', 'login_effect', 'description', 'source']
// FB61: chép mọi cột hành vi của dòng FB26 hộp thư Page (V591), như FB60 (V774).
const FB61_POLICY = {
  ...Object.fromEntries(POLICY_COLUMNS.map(col => [col, FB26_POLICY[col]])),
  error_code: FB61.code, log_template: FB61.title, campaign_note_template: note(FB61), source: SOURCE,
  description: '[anh chốt 12/12] FB61 hộp thư Page: có từ 2 cuộc trò chuyện đúng y tên khách, không biết ai là khách nên không gửi; như FB26: đóng data, ghi thất bại, không tính lượt, không cộng chuỗi, chạy tiếp.'
}
// FB24 ở hộp thư Page: trạng thái "Thất bại" thay "Không tồn tại"; các hiệu ứng ghi rõ đúng như kết quả FB24 hôm nay (đóng data, không tính lượt,
// không cộng chuỗi, chạy tiếp, nghỉ đủ, bước còn lại chạy tiếp như dòng chung 357).
const FB24_POLICY = {
  error_code: FB24.code, action_code: ACTION, campaign_action_id: null, detail_status_id: 21, detail_mode: 'write',
  log_template: FB24.title, campaign_note_template: note(FB24), quota_effect: 'no_count', target_streak_effect: 'ignore', streak_threshold: null,
  target_effect: 'complete', remaining_steps: FB24_GENERIC.remaining_steps, lock_action_codes: [], lock_mode: 'fixed_minutes',
  run_effect: FB24_GENERIC.run_effect, pace_mode: FB24_GENERIC.pace_mode, campaign_effect: FB24_GENERIC.campaign_effect,
  account_effect: FB24_GENERIC.account_effect, login_effect: FB24_GENERIC.login_effect, source: SOURCE,
  description: '[anh chốt 12/12] FB24 hộp thư Page: câu mới, ghi thất bại thay không tồn tại (khách vẫn có trên Page); đóng data, không tính lượt, không cộng chuỗi, chạy tiếp như trước.'
}
if (FB24_POLICY.remaining_steps !== 'continue' || FB24_POLICY.run_effect !== 'continue' || FB24_POLICY.pace_mode !== 'full'
  || FB24_POLICY.campaign_effect !== 'none' || FB24_POLICY.account_effect !== 'none' || FB24_POLICY.login_effect !== 'none') {
  throw new Error('Chính sách chung FB24 khác bản đã đọc')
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
VALUES ('engine v2', ${lit(FB61.code)}, ${lit(FB61.title)}, ${lit(`V776 (engine v2): ${FB61.title}`)}, NULL, NULL, '{}', false, false, 'fixed_minutes',
  '{}', '{}', true, false, ${lit(FB61.pub)}, ${lit(FB61.cls)}, ${lit(FB61.title)}, NULL);

UPDATE public.auto_error SET customer_title = ${lit(FB24.title)}, noti_campaign = ${lit(FB24.title)}, noti_running_process = ${lit(FB24.title)},
  updated_at = now()
 WHERE error_code = ${lit(FB24.code)} AND customer_title = ${lit(FB24.oldTitle)};

INSERT INTO public.auto_outcome_policies (${POLICY_COLUMNS.join(', ')}) VALUES
${policyValue(FB61_POLICY)},
${policyValue(FB24_POLICY)};`

// Kết quả phải ra sau khi apply (chính sách gộp ở hộp thư Page, mọi pha; FB26 / FB60 không đổi).
const SAME_AS_FB26 = { target_effect: 'complete', target_streak_effect: 'ignore', campaign_effect: 'none', quota_effect: 'no_count',
  detail_status_id: '21', run_effect: 'continue', streak_threshold: null }
const EXPECT = [
  [FB61.code, { ...SAME_AS_FB26, remaining_steps: 'skip', detail_mode: 'write', log_template: FB61.title }],
  [FB24.code, { ...SAME_AS_FB26, remaining_steps: 'continue', detail_mode: 'write', log_template: FB24.title }],
  [FB26.code, { ...SAME_AS_FB26, log_template: FB26.title }],
  [FB60.code, { ...SAME_AS_FB26, log_template: FB60.title }]
]
const policyChecks = EXPECT.flatMap(([code, fields]) => ['before_send', 'in_flight', 'after_send'].map(phase => `
  v_p := public.aka_agent_engine_resolve_policy(${lit(code)}, NULL, ${lit(ACTION)}, 'facebook_page_to_message', 'desktop', ${lit(phase)});
  IF ${Object.entries(fields).map(([k, v]) => `v_p->>${lit(k)} IS DISTINCT FROM ${v === null ? 'NULL' : lit(v)}`).join('\n     OR ')} THEN
    RAISE EXCEPTION 'V776 postflight: chính sách % (%) ra %', ${lit(code)}, ${lit(phase)}, v_p;
  END IF;`)).join('')
// Tín hiệu đúng dạng Desktop gửi: FB61 do khối trả mã thẳng; FB24 là dòng "không tồn tại" kèm mã.
const CLASSIFY = [
  [FB61.code, { kind: 'block', code: FB61.code, errorCode: FB61.code, message: FB61.title }],
  [FB24.code, { kind: 'block', code: FB24.code, errorCode: FB24.code, message: 'Không tìm thấy khách inbox page A: Không tìm thấy đúng khách hàng trong inbox page' }]
]
const classifyChecks = CLASSIFY.map(([code, signal]) => `
  SELECT c.error_code INTO v_text FROM public.aka_agent_engine_classify_signal('facebook', ${lit(ACTION)}, 'before_send',
    ${lit(JSON.stringify(signal))}::jsonb) c;
  IF v_text IS DISTINCT FROM ${lit(code)} THEN RAISE EXCEPTION 'V776 postflight: tín hiệu % ra %', ${lit(code)}, v_text; END IF;`).join('')

const migration = `-- ${NAME}: hộp thư Page, FB24 ghi rõ vì sao chưa gửi và trạng thái "Thất bại"; ca Page có nhiều cuộc trò chuyện trùng tên khách ra mã riêng FB61.
-- Anh chốt 12/12/2026 qua hộp chọn (docs/ENGINE_V2_FACEBOOK_PAGE_INBOX_FB24_TEXT_V776.md). Sinh bằng scripts/build-v776-sql.cjs (nguồn kiểm
-- scripts/fixtures/engine-v2-facebook/v776-live-20261212.json, khối dựng từ scripts/build-v775-sql.cjs), không sửa tay. Chỉ dữ liệu, không DDL
-- (không nạp lại schema PostgREST).
--   * Bản "[engine]" của khối gửi tin hộp thư Page (2885; bộ cũ 2679 không đổi): Page có từ 2 cuộc trò chuyện đúng y tên khách thì dừng ngay sau
--     bước chọn dòng, không gửi, trả mã FB61 thẳng (actionResult).
--   * Mã mới FB61 "${FB61.title}", chính sách hộp thư Page chép từ FB26: đóng data, ghi thất bại, không tính lượt, không cộng chuỗi, chạy tiếp.
--   * FB24: câu "${FB24.title}"; dòng chính sách riêng cho hộp thư Page ghi "Thất bại" thay "Không tồn tại", hiệu ứng như trước.
--   * Thêm FB61 vào engine.error_watch.knownCodes như FB24 / FB26 (bộ kiểm lỗi không mở ca "mã chưa có kết luận").
-- Gỡ: ${ROLLBACK_NAME}.sql.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

DO $pre$
DECLARE v_n integer;
BEGIN
  IF to_regclass('supabase_migrations.schema_migrations') IS NOT NULL THEN
    IF EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE name LIKE 'migration_v776_%') THEN
      RAISE EXCEPTION 'V776: sổ migration đã có migration_v776_%%, không chạy lại';
    END IF;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = ${BLOCK.id} AND name = ${lit(BLOCK.name)} AND md5(code) = '${BLOCK.oldMd5}') THEN
    RAISE EXCEPTION 'V776: khối ${BLOCK.id} khác bản V775 đã đọc (md5 ${BLOCK.oldMd5}), đọc lại và sinh lại';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_engine_block_copies WHERE engine_block_id = ${BLOCK.id} AND source_block_id = ${BLOCK.sourceId}) THEN
    RAISE EXCEPTION 'V776: thiếu sổ chép khối ${BLOCK.id}';
  END IF;
  SELECT count(*) INTO v_n FROM public.auto_engine_block_steps WHERE block_id = ${BLOCK.id};
  IF v_n <> 1 THEN RAISE EXCEPTION 'V776: khối ${BLOCK.id} có % dòng danh mục bước, cần 1', v_n; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_engine_block_steps WHERE id = ${STEP.id} AND block_id = ${BLOCK.id} AND commit_level = ${STEP.commitLevel}
                   AND send_ops = '${JSON.stringify(STEP.sendOps)}'::jsonb AND reviewed_code_md5 = '${BLOCK.oldMd5}') THEN
    RAISE EXCEPTION 'V776: dòng danh mục bước ${STEP.id} khác bản đã đọc';
  END IF;
  IF EXISTS (SELECT 1 FROM public.auto_error WHERE error_code = ${lit(FB61.code)} OR public_code = ${lit(FB61.pub)}) THEN
    RAISE EXCEPTION 'V776: đã có mã ${FB61.pub}';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_error WHERE error_code = ${lit(FB24.code)} AND public_code = ${lit(FB24.pub)}
                   AND is_active AND NOT is_delete AND customer_title = ${lit(FB24.oldTitle)} AND noti_campaign = ${lit(FB24.oldNoti)}
                   AND noti_running_process = ${lit(FB24.oldNoti)}) THEN
    RAISE EXCEPTION 'V776: mã FB24 khác bản đã đọc';
  END IF;
  IF EXISTS (SELECT 1 FROM public.auto_outcome_policies WHERE source = ${lit(SOURCE)}) THEN
    RAISE EXCEPTION 'V776: đã có dòng chính sách nguồn ${SOURCE}';
  END IF;
  IF EXISTS (SELECT 1 FROM public.auto_outcome_policies WHERE error_code = ${lit(FB24.code)} AND action_code IS NOT NULL AND is_active) THEN
    RAISE EXCEPTION 'V776: đã có dòng chính sách FB24 theo thao tác';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_outcome_policies WHERE error_code = ${lit(FB24.code)} AND action_code IS NULL AND is_active
                   AND source = 'v559_fb_draft'
                   AND detail_mode = 'inherit' AND remaining_steps = 'continue' AND run_effect = 'continue' AND pace_mode = 'full'
                   AND campaign_effect = 'none' AND account_effect = 'none' AND login_effect = 'none') THEN
    RAISE EXCEPTION 'V776: dòng chính sách chung FB24 khác bản đã đọc';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_outcome_policies WHERE error_code = ${lit(FB26.code)} AND action_code = ${lit(ACTION)}
                   AND source = 'v591' AND is_active AND NOT is_delete AND detail_status_id = 21 AND quota_effect = 'no_count'
                   AND target_streak_effect = 'ignore' AND target_effect = 'complete' AND campaign_effect = 'none' AND run_effect = 'continue') THEN
    RAISE EXCEPTION 'V776: dòng chính sách FB26 hộp thư Page khác bản đã đọc';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_status WHERE id = 21 AND code = 'campaign_detail_failed' AND status_value = 'thất bại') THEN
    RAISE EXCEPTION 'V776: trạng thái 21 không phải "thất bại"';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_system_settings WHERE key = 'engine.error_watch' AND jsonb_typeof(value::jsonb->'knownCodes') = 'array') THEN
    RAISE EXCEPTION 'V776: dòng engine.error_watch không có knownCodes';
  END IF;
END $pre$;

${CODES_POLICIES_SQL}

${EDITS.map(e => `UPDATE public.auto_blocks SET code = replace(code, ${dq(e.from)}, ${dq(e.to)}), updated_at = now()
 WHERE id = ${BLOCK.id} AND strpos(code, ${dq(e.to)}) = 0;`).join('\n')}
UPDATE public.auto_engine_block_steps SET reviewed_code_md5 = '${NEW_MD5}', updated_at = now()
 WHERE id = ${STEP.id} AND block_id = ${BLOCK.id} AND reviewed_code_md5 = '${BLOCK.oldMd5}';

UPDATE public.auto_system_settings
   SET value = jsonb_set(value::jsonb, '{knownCodes}', (value::jsonb->'knownCodes') || jsonb_build_array(${lit(FB61.code)}::text))::text, updated_at = now()
 WHERE key = 'engine.error_watch' AND NOT ((value::jsonb->'knownCodes') ? ${lit(FB61.code)});

DO $post$
DECLARE v_p jsonb; v_text text; v_n integer;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = ${BLOCK.id} AND md5(code) = '${NEW_MD5}') THEN
    RAISE EXCEPTION 'V776 postflight: code khối ${BLOCK.id} không ra đúng bản mong đợi (md5 ${NEW_MD5})';
  END IF;
  IF EXISTS (SELECT 1 FROM public.auto_engine_block_steps WHERE block_id = ${BLOCK.id} AND reviewed_code_md5 IS DISTINCT FROM '${NEW_MD5}') THEN
    RAISE EXCEPTION 'V776 postflight: danh mục bước của khối ${BLOCK.id} chưa ghi md5 mới';
  END IF;
  IF (SELECT md5(value) FROM public.auto_system_settings WHERE key = 'facebook.error_signs') IS DISTINCT FROM '${SIGNS_MD5}' THEN
    RAISE EXCEPTION 'V776 postflight: dòng facebook.error_signs đã đổi';
  END IF;
  SELECT count(*) INTO v_n FROM public.auto_outcome_policies WHERE source = ${lit(SOURCE)} AND is_active AND NOT is_delete;
  IF v_n <> 2 THEN RAISE EXCEPTION 'V776 postflight: % dòng chính sách mới', v_n; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_error WHERE error_code = ${lit(FB61.code)} AND public_code = ${lit(FB61.pub)} AND is_active
                   AND customer_title = ${lit(FB61.title)} AND customer_help IS NULL AND error_class = ${lit(FB61.cls)}) THEN
    RAISE EXCEPTION 'V776 postflight: mã ${FB61.pub}';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_error WHERE error_code = ${lit(FB24.code)} AND customer_title = ${lit(FB24.title)} AND noti_campaign = ${lit(FB24.title)}
                   AND noti_running_process = ${lit(FB24.title)}) THEN
    RAISE EXCEPTION 'V776 postflight: câu mã FB24';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_system_settings WHERE key = 'engine.error_watch' AND (value::jsonb->'knownCodes') ? ${lit(FB61.code)}) THEN
    RAISE EXCEPTION 'V776 postflight: knownCodes chưa có ${FB61.pub}';
  END IF;
${policyChecks}
${classifyChecks}
END $post$;

COMMIT;
`

const rollback = `-- Gỡ ${NAME}: trả khối 2885 và danh mục bước 20 về bản V775; tắt FB61 và hai dòng chính sách nguồn ${SOURCE} (không xoá: auto_engine_outcomes
-- có thể đã giữ mã); trả câu mã FB24; bỏ FB61 khỏi engine.error_watch.knownCodes. Chỉ chạy khi khối đang đúng bản V776 (đã ai sửa sau V776 thì
-- dừng, không ghi đè). Dòng lịch sử đã ghi giữ nguyên. Sinh bằng scripts/build-v776-sql.cjs.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

DO $pre$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = ${BLOCK.id} AND md5(code) = '${NEW_MD5}') THEN
    RAISE EXCEPTION 'Gỡ V776: khối ${BLOCK.id} khác bản V776 (md5 ${NEW_MD5})';
  END IF;
END $pre$;

${[...EDITS].reverse().map(e => `UPDATE public.auto_blocks SET code = replace(code, ${dq(e.to)}, ${dq(e.from)}), updated_at = now()
 WHERE id = ${BLOCK.id};`).join('\n')}
UPDATE public.auto_engine_block_steps SET reviewed_code_md5 = '${BLOCK.oldMd5}', updated_at = now()
 WHERE id = ${STEP.id} AND block_id = ${BLOCK.id} AND reviewed_code_md5 = '${NEW_MD5}';
UPDATE public.auto_outcome_policies SET is_active = false WHERE source = ${lit(SOURCE)} AND is_active;
UPDATE public.auto_error SET is_active = false, updated_at = now() WHERE error_code = ${lit(FB61.code)};
UPDATE public.auto_error SET customer_title = ${lit(FB24.oldTitle)}, noti_campaign = ${lit(FB24.oldNoti)}, noti_running_process = ${lit(FB24.oldNoti)},
  updated_at = now()
 WHERE error_code = ${lit(FB24.code)} AND customer_title = ${lit(FB24.title)};
UPDATE public.auto_system_settings
   SET value = jsonb_set(value::jsonb, '{knownCodes}', (value::jsonb->'knownCodes') - ${lit(FB61.code)})::text, updated_at = now()
 WHERE key = 'engine.error_watch' AND (value::jsonb->'knownCodes') ? ${lit(FB61.code)};

DO $post$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = ${BLOCK.id} AND md5(code) = '${BLOCK.oldMd5}')
     OR EXISTS (SELECT 1 FROM public.auto_engine_block_steps WHERE block_id = ${BLOCK.id} AND reviewed_code_md5 IS DISTINCT FROM '${BLOCK.oldMd5}')
     OR EXISTS (SELECT 1 FROM public.auto_outcome_policies WHERE source = ${lit(SOURCE)} AND is_active)
     OR EXISTS (SELECT 1 FROM public.auto_error WHERE error_code = ${lit(FB61.code)} AND is_active)
     OR NOT EXISTS (SELECT 1 FROM public.auto_error WHERE error_code = ${lit(FB24.code)} AND customer_title = ${lit(FB24.oldTitle)} AND noti_campaign = ${lit(FB24.oldNoti)})
     OR EXISTS (SELECT 1 FROM public.auto_system_settings WHERE key = 'engine.error_watch' AND (value::jsonb->'knownCodes') ? ${lit(FB61.code)}) THEN
    RAISE EXCEPTION 'Gỡ V776: dữ liệu chưa về bản V775';
  END IF;
END $post$;

COMMIT;
`

module.exports = { NAME, ROLLBACK_NAME, SOURCE, ACTION, BLOCK, STEP, LIVE, FB61, FB24, FB26, FB60, NEW_CODE, NEW_MD5, SIGNS_MD5,
  FB61_POLICY, FB24_POLICY, CODES_POLICIES_SQL, EDITS, migration, rollback }

const outputs = [[`migrations/${NAME}.sql`, migration], [`migrations/${ROLLBACK_NAME}.sql`, rollback]]
if (require.main === module) {
  const check = process.argv.includes('--check')
  for (const [file, sql] of outputs) {
    const target = path.join(ROOT, file)
    if (check) {
      if (!fs.existsSync(target) || fs.readFileSync(target, 'utf8') !== sql) throw new Error(`${file} lệch bộ sinh, chạy lại bộ sinh`)
    } else {
      fs.writeFileSync(target, sql)
    }
    console.log(`${check ? 'khớp' : 'đã ghi'} ${file} (md5 ${md5(sql)})`)
  }
  console.log(`khối ${BLOCK.id}: ${BLOCK.oldMd5} -> ${NEW_MD5}`)
}
