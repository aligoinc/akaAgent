#!/usr/bin/env node
// Sinh migration V698 + bản gỡ: ba chỗ engine Zalo xử lý sai nguyên nhân, tìm ra khi kiểm sức khoẻ sáng 01/12/2026 (anh: "Làm bản sửa").
//
// 1. "Thêm thành viên vào group" ra Z114 "Tham số không hợp lệ" cho ba nguyên nhân khác nhau, chiến dịch chạy hết danh sách mà không dừng
//    (chính sách Z114 của thao tác này không cộng chuỗi). Đo 819 lượt (277 lượt bộ cũ có vị trí lỗi, 542 lượt engine):
//      * không lấy được link của group đích vì tài khoản không ở trong group: hỏng mọi data, 29 / 29 chiến dịch không lần nào tự hết
//        (63328: Zalo báo tài khoản rời group 05:45:48 VN 27/11, từ đó 416 / 416 lượt hỏng). Mã mới CFG21: tạm dừng ngay, data về hàng đợi
//        (anh chốt 01/12/2026 "Dừng ngay, giữ data"; câu anh chọn);
//      * UID quét bằng tài khoản Zalo khác (65686: 388 / 388 UID): DAT04, 4 data liền thì tạm dừng, data giữ lại, câu riêng anh duyệt; loại này
//        vào danh sách chặn lúc lưu (private.aka_agent_uid_guard_action của V679) và tự trả data khi đổi về đúng tài khoản;
//      * data là chính tài khoản đang chạy (luôn lẻ một data mỗi chiến dịch): DAT03, chính sách cho thao tác này đã có từ V581.
//    Tín hiệu của ba mã do lõi mới phát (packages/campaign-engine/src/zalo/addGroupMember.ts); lõi cũ vẫn ra Z114 như trước.
// 2. Gửi dạng chia sẻ: lô có người nhận được (target_only) hoặc data thứ hai trở đi của lô hỏng cả (batch_followup) không khoá thao tác nên câu
//    "… tạm ngưng tài khoản tới {until}" mất giờ, khách thấy "tạm ngưng tài khoản tới (NET01)" (62795; từ V659). Nay: lô hỏng cả thì in giờ khoá của
//    lô; data được hẹn lại thì in giờ hẹn; không khoá, không hẹn thì in tên mã ("Kết nối mạng bị gián đoạn (NET01)", câu đã duyệt).
// 3. EXC06 "Chưa đọc được hồ sơ Zalo của người nhận" che mất lỗi hết phiên: đọc hồ sơ bị Zalo trả "zpw_sek bị thiếu hoặc không đúng" (mã 600) mà vẫn
//    ra EXC06, data bị giữ, chiến dịch dừng sai câu và tài khoản vẫn "đã đăng nhập" (63841, tài khoản 13042). Nay ra Z600 như mọi bước khác.
// Nguồn: thân hai hàm sau V687 (build-v687-sql.cjs; md5 trùng production đọc 01/12/2026).
// Chạy: node scripts/build-v698-sql.cjs   Kiểm: CHAT_REPO=<akaAgentChatApi> LC_ALL=C node scripts/engine-v2-wrong-cause-v698-smoke.cjs
'use strict'
const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')
const ROOT = path.resolve(__dirname, '..')
const md5 = s => crypto.createHash('md5').update(s, 'utf8').digest('hex')
const V687 = require('./build-v687-sql.cjs')

const NUMBER = 698
const NAME = `migration_v${NUMBER}_engine_zalo_wrong_cause`
const ROLLBACK_NAME = `rollback_v${NUMBER}_engine_zalo_wrong_cause`
const SOURCE = `v${NUMBER}`
const READ = '01/12/2026'
const sqlText = s => (s === null ? 'NULL' : `'${String(s).replace(/'/g, "''")}'`)
const count = (text, part) => text.split(part).length - 1
const once = (text, from, to, label) => {
  if (count(text, from) !== 1) throw new Error(`không thấy đúng một chỗ: ${label}`)
  return text.replace(from, () => to)
}

const ADD_MEMBER = 'zalo_add_group_member'
/** Câu anh chọn 01/12/2026 ("Nói việc hỏng" kèm bước cần làm). */
const GROUP_LINK = {
  code: 'err_engine_zalo_group_link_unavailable', publicCode: 'CFG21', signal: 'add_member_group_link',
  name: 'Không lấy được link của group đích (Thêm thành viên vào group)',
  title: 'Không lấy được link của group cần thêm thành viên',
  help: 'Kiểm tra tài khoản còn trong group không hoặc chọn lại group, rồi bấm Tiếp tục chiến dịch.',
  desc: `V${NUMBER} (engine v2): Zalo trả 114 ở bước lấy link của group đích, chưa gửi cho ai; tài khoản không ở trong group nên mọi data đều hỏng. Cách xử lý như CFG01 (anh chốt ${READ}: dừng ngay, giữ data).`
}
const CFG_BASE = 'err_media_file_missing'
const OTHER_ACCOUNT = 'err_engine_zalo_uid_other_account'
const SELF = 'err_engine_zalo_target_is_self'
const SESSION = 'err_zalo_session_invalid'
const PROFILE = 'err_engine_zalo_profile_unavailable'
/** Câu anh duyệt 01/12/2026 (khuôn câu DAT04 của V679, đổi "không gửi được"). */
const OTHER_ACCOUNT_TEXT = 'Người này nằm trong danh sách quét bằng tài khoản Zalo khác nên tài khoản này không thêm vào group được. '
  + 'Hãy chọn lại tài khoản đã quét danh sách, hoặc quét lại danh sách bằng tài khoản này'

// ---- Phân loại: đọc hồ sơ hỏng vì hết phiên -----------------------------------------------------------------------------------------
const SIG = V687.SIG
const OLD = V687.NEW
const OLD_MD5 = V687.NEW_MD5
/** Câu hết phiên của Zalo (mã 600; 836 / 836 lượt trong nhật ký lỗi Zalo tới 27/11) và của Desktop khi chưa có phiên (luật 74 của V500). */
const SESSION_MESSAGE = '(zpw_sek bị thiếu hoặc không đúng|Chưa có session Zalo)'
const CLASSIFY_ANCHOR = `  -- Thứ tự: mã chính xác > câu lỗi (message_like)`
const CLASSIFY_INSERT = `  -- Cần hồ sơ của người nhận để kiểm loại trừ gửi mà Zalo trả lời là tài khoản đã hết phiên: báo hết phiên như mọi bước khác (data về hàng đợi, tài
  -- khoản "chưa đăng nhập"), không giữ data với mã không đọc được hồ sơ.
  IF v_kind = 'engine' AND v_code = 'profile_unavailable' AND v_msg ~ '${SESSION_MESSAGE}'
     AND EXISTS (SELECT 1 FROM public.auto_error e WHERE e.error_code = '${SESSION}' AND e.is_active AND NOT e.is_delete) THEN
    RETURN QUERY SELECT '${SESSION}'::text, NULL::bigint, 'profile_session'::text, false;
    RETURN;
  END IF;
`
const NEW = once(OLD, CLASSIFY_ANCHOR, CLASSIFY_INSERT + CLASSIFY_ANCHOR, 'thứ tự phân loại')
const NEW_MD5 = md5(NEW)

// ---- report_v1: giờ in trong câu cho khách --------------------------------------------------------------------------------------------
const REPORT_SIG = V687.REPORT_SIG
const REPORT_OLD_DEF = V687.REPORT_NEW_DEF
const REPORT_OLD_MD5 = V687.REPORT_NEW_MD5
const REPORT_PAIRS = [
  ['khai báo', `  v_until timestamptz;\n`, `  v_until timestamptz;\n  v_text_until timestamptz;\n  v_batch_lock boolean;\n`],
  ['bỏ khoá theo lô', `      IF NOT v_ok AND v_scope IN ('target_only', 'batch_followup') THEN
        v_policy := v_policy ||`, `      v_batch_lock := NOT v_ok AND v_scope = 'batch_followup' AND jsonb_array_length(coalesce(v_policy->'lock_action_codes', '[]'::jsonb)) > 0;
      IF NOT v_ok AND v_scope IN ('target_only', 'batch_followup') THEN
        v_policy := v_policy ||`],
  ['giờ in trong câu', `          (v_policy->>'lock_days')::integer, (v_policy->>'lock_time')::time, v_now);
      END IF;

      v_log := CASE`, `          (v_policy->>'lock_days')::integer, (v_policy->>'lock_time')::time, v_now);
      END IF;
      -- V698: giờ in trong câu cho khách. Lô gửi dạng chia sẻ bỏ khoá thao tác của từng data (V503) nên v_until trống dù câu có {until}: data được
      -- hẹn lại thì là giờ hẹn (v_schedule bên dưới), cả lô hỏng thì là giờ khoá mà data đứng đầu lô đặt cho tài khoản; không khoá, không hẹn thì không có giờ.
      v_text_until := coalesce(v_until,
        CASE WHEN v_policy->>'target_effect' = 'requeue_after' THEN v_now + make_interval(mins => (v_policy->>'requeue_after_minutes')::integer) END,
        CASE WHEN v_batch_lock THEN public.aka_agent_engine_lock_until(v_policy->>'lock_mode', (v_policy->>'lock_minutes')::integer,
          (v_policy->>'lock_days')::integer, (v_policy->>'lock_time')::time, v_now) END);

      v_log := CASE`],
  ['câu lịch sử', `                  public.aka_agent_engine_render(v_policy->>'log_template',
                    jsonb_build_object('name', coalesce(t.name, ''), 'action', v_action_name, 'message', coalesce(v_signal->>'message', ''),
                      'until', public.aka_agent_engine_format_vn(v_until), 'code', v_err.public_code)),
                  public.aka_agent_engine_render(coalesce(v_err.customer_title, v_err.noti_running_process, v_err.error_name),
                    jsonb_build_object('name', coalesce(t.name, ''), 'action', v_action_name, 'message', coalesce(v_signal->>'message', ''),
                      'until', public.aka_agent_engine_format_vn(v_until), 'code', v_err.public_code)),`,
  `                  -- V698: câu cần giờ mà không có giờ thì dùng tên của mã (đã duyệt), không in câu thiếu giờ.
                  public.aka_agent_engine_render(CASE WHEN v_text_until IS NULL AND position('{until}' IN coalesce(v_policy->>'log_template', '')) > 0
                                                      THEN NULL ELSE v_policy->>'log_template' END,
                    jsonb_build_object('name', coalesce(t.name, ''), 'action', v_action_name, 'message', coalesce(v_signal->>'message', ''),
                      'until', public.aka_agent_engine_format_vn(v_text_until), 'code', v_err.public_code)),
                  public.aka_agent_engine_render(coalesce(v_err.customer_title, v_err.noti_running_process, v_err.error_name),
                    jsonb_build_object('name', coalesce(t.name, ''), 'action', v_action_name, 'message', coalesce(v_signal->>'message', ''),
                      'until', public.aka_agent_engine_format_vn(v_text_until), 'code', v_err.public_code)),`]
]
const REPORT_NEW_DEF = REPORT_PAIRS.reduce((text, [label, from, to]) => once(text, from, to, label), REPORT_OLD_DEF)
const REPORT_NEW_MD5 = md5(REPORT_NEW_DEF)
for (const [label, , to] of REPORT_PAIRS) if (count(REPORT_NEW_DEF, to) !== 1) throw new Error(`bản gỡ không thay lại được đúng một chỗ: ${label}`)

// ---- Danh sách loại chiến dịch chặn lúc lưu (V679) ------------------------------------------------------------------------------------
const GUARD_SIG = 'private.aka_agent_uid_guard_action(text)'
const GUARD_OLD_MD5 = 'a0b95d3e1268df0f40f5af5b572684c3'
const GUARD_META = { owner: 'postgres', secdef: false, volatility: 'i', config: 'search_path=pg_catalog', acl: '{postgres=X/postgres}' }
const guardDef = list => `CREATE OR REPLACE FUNCTION private.aka_agent_uid_guard_action(p_action text)
 RETURNS boolean
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'pg_catalog'
AS $function$
  SELECT p_action IN (${list})
$function$
`
const GUARD_LIST = `'zalo_message_group_member', 'zalo_message_friend', 'zalo_message_remarketing_customer',
                      'zalo_cancel_sent_friend_request'`
const GUARD_OLD = guardDef(GUARD_LIST)
const GUARD_NEW = guardDef(`${GUARD_LIST}, '${ADD_MEMBER}'`)
const GUARD_NEW_MD5 = md5(GUARD_NEW)
if (md5(GUARD_OLD) !== GUARD_OLD_MD5) throw new Error(`thân aka_agent_uid_guard_action không khớp production (${md5(GUARD_OLD)})`)

// ---- Dữ liệu --------------------------------------------------------------------------------------------------------------------------
const POLICY_COLS = ['error_class', 'status_id', 'action_code', 'campaign_action_id', 'runtime_target', 'detail_mode', 'detail_status_id', 'sub_status_id',
  'log_template', 'campaign_note_template', 'quota_effect', 'target_streak_effect', 'streak_threshold', 'target_effect', 'requeue_after_minutes',
  'remaining_steps', 'lock_action_codes', 'lock_mode', 'lock_minutes', 'lock_days', 'lock_time', 'run_effect', 'pace_mode', 'pace_seconds',
  'campaign_effect', 'campaign_hold_minutes', 'account_effect', 'login_effect']
const copyRow = ({ target, where, set, description }) => `INSERT INTO public.auto_outcome_policies (error_code, description, source, ${POLICY_COLS.join(', ')})
SELECT '${target}', ${sqlText(description)}, '${SOURCE}', ${POLICY_COLS.map(c => (set[c] !== undefined ? sqlText(set[c]) : `p.${c}`)).join(', ')}
  FROM public.auto_outcome_policies p WHERE ${where};`
const BASE_WHERE = code => `p.error_code = '${code}' AND p.status_id IS NULL AND p.error_class IS NULL AND p.campaign_action_id IS NULL
   AND p.runtime_target IS NULL AND p.is_active AND NOT p.is_delete`
const CFG_WHERE = `${BASE_WHERE(CFG_BASE)} AND p.action_code IS NULL`
const DAT_WHERE = `${BASE_WHERE(OTHER_ACCOUNT)} AND p.action_code = 'zalo_message_stranger'`
const CFG_NOTE = `${GROUP_LINK.title} (${GROUP_LINK.publicCode}). ${GROUP_LINK.help}`

const guard = (label, sig, meta, expected, err) => `DO $${label}$
DECLARE
  v_oid regprocedure := to_regprocedure('${sig}');
  v_md5 text := md5(pg_get_functiondef(v_oid));
  p record;
BEGIN
  IF v_md5 IS DISTINCT FROM '${expected}' THEN
    RAISE EXCEPTION '${err} (md5 %, cần ${expected})', coalesce(v_md5, 'không có hàm');
  END IF;
  SELECT pg_get_userbyid(proowner) AS owner, prosecdef, provolatile, proconfig, proacl::text AS acl INTO p FROM pg_proc WHERE oid = v_oid;
  IF p.owner IS DISTINCT FROM '${meta.owner}' OR p.prosecdef IS DISTINCT FROM ${meta.secdef} OR p.provolatile IS DISTINCT FROM '${meta.volatility}'
     OR p.proconfig IS DISTINCT FROM ARRAY['${meta.config}']::text[] OR p.acl IS DISTINCT FROM '${meta.acl}' THEN
    RAISE EXCEPTION 'Chủ / quyền / cấu hình của ${sig} khác bản đã đọc ${READ}: %', row_to_json(p);
  END IF;
END $${label}$;`
const patchReport = (label, pairs, before, after) => `DO $${label}$
DECLARE v_def text := pg_get_functiondef('${REPORT_SIG}'::regprocedure);
BEGIN
  IF md5(v_def) IS DISTINCT FROM '${before}' THEN RAISE EXCEPTION 'aka_agent_engine_report_v1 khác bản đã đọc ${READ} (md5 %)', md5(v_def); END IF;
${pairs.map(([, from, to]) => `  v_def := replace(v_def, ${sqlText(from)},
    ${sqlText(to)});`).join('\n')}
  EXECUTE v_def;
  v_def := pg_get_functiondef('${REPORT_SIG}'::regprocedure);
  IF md5(v_def) IS DISTINCT FROM '${after}' THEN RAISE EXCEPTION 'aka_agent_engine_report_v1 sau khi thay không như bản sinh (md5 %)', md5(v_def); END IF;
END $${label}$;`
const ledgerGuard = `DO $ledger$
BEGIN
  -- Hai IF lồng: một biểu thức AND vẫn phân tích bảng sổ cả khi to_regclass trả NULL (DB không có sổ).
  IF to_regclass('supabase_migrations.schema_migrations') IS NOT NULL THEN
    IF EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE name LIKE 'migration\\_v${NUMBER}\\_%') THEN
      RAISE EXCEPTION 'V${NUMBER} đã có trong sổ migration, không chạy lại';
    END IF;
  END IF;
END $ledger$;`

/** Phân loại mẫu chạy ngay trong migration: [thao tác, pha, tín hiệu, mã phải ra]. */
const profile = message => ({ kind: 'engine', code: 'profile_unavailable', message: `Không đọc được hồ sơ Zalo của người nhận: ${message}` })
const SAMPLES = [
  ['zalo_message_stranger', 'before_send', profile('zpw_sek bị thiếu hoặc không đúng'), SESSION],
  ['zalo_message_friend', 'before_send', profile('Chưa có session Zalo'), SESSION],
  ['zalo_message_stranger', 'before_send', profile('Zalo không trả hồ sơ'), PROFILE],
  ['zalo_message_stranger', 'before_send', profile('fetch failed'), PROFILE],
  [ADD_MEMBER, 'before_send', { kind: 'engine', code: GROUP_LINK.signal, message: 'Tham số không hợp lệ' }, GROUP_LINK.code],
  [ADD_MEMBER, 'after_send', { kind: 'engine', code: 'uid_other_account', message: 'UID được quét bằng tài khoản Zalo khác' }, OTHER_ACCOUNT],
  [ADD_MEMBER, 'before_send', { kind: 'engine', code: 'target_is_self', message: 'Không gửi cho chính tài khoản đang gửi' }, SELF],
  [ADD_MEMBER, 'after_send', { kind: 'zalo_code', code: '114', message: 'Tham số không hợp lệ' }, 'err_zalo_invalid_param'],
  ['zalo_message_stranger', 'after_send', { kind: 'zalo_code', code: '600', message: 'zpw_sek bị thiếu hoặc không đúng' }, SESSION]
]
const sampleChecks = SAMPLES.map(([action, phase, signal, expected]) =>
  `  SELECT cs.error_code INTO v FROM public.aka_agent_engine_classify_signal('zalo', '${action}', '${phase}', ${sqlText(JSON.stringify(signal))}::jsonb) cs;
  IF v IS DISTINCT FROM '${expected}' THEN RAISE EXCEPTION 'Phân loại mẫu sai: ${action} ${phase} ${signal.code} ra %, cần ${expected}', coalesce(v, 'không có'); END IF;`).join('\n')
const TEXT_KEYS = `'revisions' - 'policy_ids' - 'log_template' - 'campaign_note_template'`
/** Mọi chính sách đã gộp của mã KHÁC phải y nguyên trước / sau. */
const SNAPSHOT = name => `CREATE TEMP TABLE ${name} ON COMMIT DROP AS
SELECT e.error_code, a.code AS action_code, rt.t AS runtime_target, ph.p AS phase,
       public.aka_agent_engine_resolve_policy(e.error_code, NULL, a.code, NULL, rt.t, ph.p) - 'revisions' AS p
  FROM public.auto_error e CROSS JOIN (SELECT code FROM public.auto_account_actions WHERE flatform_type = 'zalo') a
 CROSS JOIN (VALUES ('desktop'), ('fly'), ('server')) rt(t) CROSS JOIN (VALUES ('before_send'), ('after_send')) ph(p)
 WHERE e.is_active AND NOT e.is_delete AND e.error_code <> '${GROUP_LINK.code}';`

const migration = `-- V${NUMBER} (${READ}): ba chỗ engine Zalo xử lý sai nguyên nhân (anh: "Làm bản sửa").
--   * "Thêm thành viên vào group": mã mới ${GROUP_LINK.publicCode} "${GROUP_LINK.title}" (tạm dừng ngay, data về hàng đợi; như CFG01); DAT04 cho thao tác này
--     (4 data liền thì tạm dừng, data giữ lại, câu riêng); loại này vào danh sách chặn lúc lưu của V679. Tín hiệu do lõi mới phát; lõi cũ vẫn ra Z114.
--   * Gửi dạng chia sẻ: câu "… tạm ngưng tài khoản tới {until}" không còn mất giờ (có hiệu lực ngay ở mọi bản app).
--   * Đọc hồ sơ hỏng vì hết phiên (zpw_sek) ra Z600 thay EXC06 (có hiệu lực ngay ở mọi bản app).
-- Câu cho khách anh duyệt ${READ}. Thay thân aka_agent_engine_classify_signal (md5 ${OLD_MD5} → ${NEW_MD5}), bốn chỗ trong
-- aka_agent_engine_report_v1 (md5 ${REPORT_OLD_MD5} → ${REPORT_NEW_MD5}), private.aka_agent_uid_guard_action (md5 ${GUARD_OLD_MD5} → ${GUARD_NEW_MD5});
-- thêm 1 dòng auto_error, 2 dòng chính sách, 1 luật tín hiệu. Sinh bằng: node scripts/build-v${NUMBER}-sql.cjs
-- Kiểm: scripts/engine-v2-wrong-cause-v${NUMBER}-smoke.cjs   Gỡ: migrations/${ROLLBACK_NAME}.sql
-- Thay thân hàm làm PostgREST nạp lại schema: apply ngoài giờ cao điểm. Áp trước khi phát hành bản app có lõi mới.
BEGIN;
SET LOCAL lock_timeout = '3s';
${ledgerGuard}
${guard('pre', SIG, V687.META, OLD_MD5, `Thân ${SIG} khác bản đã đọc ${READ}, dừng`)}
${guard('prereport', REPORT_SIG, V687.REPORT_META, REPORT_OLD_MD5, `Thân ${REPORT_SIG} khác bản đã đọc ${READ}, dừng`)}
${guard('preguard', GUARD_SIG, GUARD_META, GUARD_OLD_MD5, `Thân ${GUARD_SIG} khác bản đã đọc ${READ}, dừng`)}
DO $data$
DECLARE n integer;
BEGIN
  IF EXISTS (SELECT 1 FROM public.auto_error WHERE (error_code = '${GROUP_LINK.code}' OR public_code = '${GROUP_LINK.publicCode}') AND NOT is_delete) THEN
    RAISE EXCEPTION 'Đã có mã ${GROUP_LINK.code} / ${GROUP_LINK.publicCode}, dừng';
  END IF;
  IF EXISTS (SELECT 1 FROM public.auto_outcome_signal_rules WHERE platform = 'zalo' AND signal_kind = 'engine' AND pattern = '${GROUP_LINK.signal}')
     OR EXISTS (SELECT 1 FROM public.auto_outcome_policies WHERE (error_code = '${GROUP_LINK.code}' OR source = '${SOURCE}') AND NOT is_delete)
     OR EXISTS (SELECT 1 FROM public.auto_outcome_policies WHERE error_code = '${OTHER_ACCOUNT}' AND action_code = '${ADD_MEMBER}' AND NOT is_delete) THEN
    RAISE EXCEPTION 'Đã có chính sách hoặc luật của V${NUMBER}, dừng';
  END IF;
  SELECT count(*) INTO n FROM public.auto_outcome_policies p WHERE ${CFG_WHERE};
  IF n <> 1 THEN RAISE EXCEPTION 'Cần đúng một dòng chính sách chung của ${CFG_BASE}, thấy %', n; END IF;
  SELECT count(*) INTO n FROM public.auto_outcome_policies p WHERE ${DAT_WHERE};
  IF n <> 1 THEN RAISE EXCEPTION 'Cần đúng một dòng ${OTHER_ACCOUNT} × zalo_message_stranger, thấy %', n; END IF;
  SELECT count(*) INTO n FROM public.auto_outcome_policies p WHERE p.error_code = '${SELF}' AND p.action_code = '${ADD_MEMBER}' AND p.is_active AND NOT p.is_delete;
  IF n <> 1 THEN RAISE EXCEPTION 'Cần đúng một dòng ${SELF} × ${ADD_MEMBER} (V581), thấy %', n; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_error WHERE error_code = '${SESSION}' AND public_code = 'Z600' AND is_active AND NOT is_delete) THEN
    RAISE EXCEPTION 'Không thấy mã Z600 (${SESSION})';
  END IF;
END $data$;

CREATE TEMP TABLE v${NUMBER}_lint ON COMMIT DROP AS SELECT issue, subject FROM public.aka_agent_engine_policy_lint;
${SNAPSHOT(`v${NUMBER}_before`)}

INSERT INTO public.auto_error (error_type, error_code, error_name, error_desc, noti_running_process, noti_campaign,
  disable_action_codes, counts_toward_limit, counts_toward_bad_target, disable_action_mode, zalo_error_codes, zalo_action_codes,
  is_active, is_delete, public_code, error_class, customer_title, customer_help)
VALUES ('engine v2', '${GROUP_LINK.code}', ${sqlText(GROUP_LINK.name)}, ${sqlText(GROUP_LINK.desc)}, NULL, NULL, '{}', false, false, 'fixed_minutes', '{}', '{}',
  true, false, '${GROUP_LINK.publicCode}', (SELECT error_class FROM public.auto_error WHERE error_code = '${CFG_BASE}'), ${sqlText(GROUP_LINK.title)}, ${sqlText(GROUP_LINK.help)})
ON CONFLICT (error_code) DO UPDATE SET is_active = true, is_delete = false, public_code = EXCLUDED.public_code, error_class = EXCLUDED.error_class,
  error_name = EXCLUDED.error_name, error_desc = EXCLUDED.error_desc, customer_title = EXCLUDED.customer_title, customer_help = EXCLUDED.customer_help
  WHERE public.auto_error.error_type = 'engine v2';

${copyRow({ target: GROUP_LINK.code, where: CFG_WHERE, set: { log_template: GROUP_LINK.title, campaign_note_template: CFG_NOTE },
    description: `[V${NUMBER}] Chép từ ${CFG_BASE} (CFG01): không lấy được link của group đích thì tạm dừng ngay, data về hàng đợi (anh chốt ${READ}).` })}
${copyRow({ target: OTHER_ACCOUNT, where: DAT_WHERE, set: { action_code: ADD_MEMBER, log_template: OTHER_ACCOUNT_TEXT, campaign_note_template: OTHER_ACCOUNT_TEXT },
    description: `[V${NUMBER}] Chép từ ${OTHER_ACCOUNT} × zalo_message_stranger, câu riêng cho Thêm thành viên (anh duyệt ${READ}): 4 data liền thì tạm dừng chiến dịch, data giữ lại.` })}

INSERT INTO public.auto_outcome_signal_rules (platform, signal_kind, pattern, action_code, phase, error_code, priority, note, source)
VALUES ('zalo', 'engine', '${GROUP_LINK.signal}', NULL, NULL, '${GROUP_LINK.code}', 10,
  '[V${NUMBER}] Lõi: Zalo trả 114 ở bước lấy link của group đích (Thêm thành viên vào group).', '${SOURCE}');

${NEW};

${patchReport('report', REPORT_PAIRS, REPORT_OLD_MD5, REPORT_NEW_MD5)}

${GUARD_NEW};

${guard('post', SIG, V687.META, NEW_MD5, 'Thân phân loại mới không như bản sinh')}
${guard('postreport', REPORT_SIG, V687.REPORT_META, REPORT_NEW_MD5, 'Thân report_v1 mới không như bản sinh')}
${guard('postguard', GUARD_SIG, GUARD_META, GUARD_NEW_MD5, 'Thân aka_agent_uid_guard_action mới không như bản sinh')}
${SNAPSHOT(`v${NUMBER}_after`)}
DO $sample$
DECLARE
  v text;
  n integer;
  p jsonb;
BEGIN
${sampleChecks}
  -- Chỉ đúng cặp (DAT04 × Thêm thành viên) đổi chính sách.
  SELECT count(*) INTO n FROM v${NUMBER}_before b JOIN v${NUMBER}_after a USING (error_code, action_code, runtime_target, phase)
   WHERE a.p IS DISTINCT FROM b.p AND NOT (b.error_code = '${OTHER_ACCOUNT}' AND b.action_code = '${ADD_MEMBER}');
  IF n > 0 THEN RAISE EXCEPTION '% cặp chính sách khác bị đổi', n; END IF;
  SELECT count(*) INTO n FROM (VALUES ('desktop'), ('fly'), ('server')) rt(t), (VALUES ('before_send')) ph(p)
   WHERE (public.aka_agent_engine_resolve_policy('${GROUP_LINK.code}', NULL, '${ADD_MEMBER}', NULL, rt.t, ph.p) - ${TEXT_KEYS})
         IS DISTINCT FROM (public.aka_agent_engine_resolve_policy('${CFG_BASE}', NULL, '${ADD_MEMBER}', NULL, rt.t, ph.p) - ${TEXT_KEYS});
  IF n > 0 THEN RAISE EXCEPTION '% nơi chạy có chính sách ${GROUP_LINK.publicCode} khác CFG01', n; END IF;
  p := public.aka_agent_engine_resolve_policy('${GROUP_LINK.code}', NULL, '${ADD_MEMBER}', NULL, 'server', 'before_send');
  IF p->>'campaign_effect' IS DISTINCT FROM 'pause' OR p->>'target_effect' IS DISTINCT FROM 'requeue' OR p->>'streak_threshold' IS NOT NULL
     OR p->>'campaign_note_template' IS DISTINCT FROM ${sqlText(CFG_NOTE)} THEN
    RAISE EXCEPTION 'Chính sách ${GROUP_LINK.publicCode} không như đã chốt: %', p;
  END IF;
  SELECT count(*) INTO n FROM (VALUES ('desktop'), ('fly'), ('server')) rt(t)
   WHERE (public.aka_agent_engine_resolve_policy('${OTHER_ACCOUNT}', NULL, '${ADD_MEMBER}', NULL, rt.t, 'after_send') - ${TEXT_KEYS})
         IS DISTINCT FROM (public.aka_agent_engine_resolve_policy('${OTHER_ACCOUNT}', NULL, 'zalo_message_stranger', NULL, rt.t, 'after_send') - ${TEXT_KEYS});
  IF n > 0 THEN RAISE EXCEPTION 'Chính sách DAT04 × ${ADD_MEMBER} khác nhắn tin theo UID'; END IF;
  IF NOT private.aka_agent_uid_guard_action('${ADD_MEMBER}') OR private.aka_agent_uid_guard_action('zalo_message_phone') THEN
    RAISE EXCEPTION 'Danh sách loại chặn lúc lưu sai';
  END IF;
  SELECT count(*) INTO n FROM public.aka_agent_engine_policy_lint l
   WHERE NOT EXISTS (SELECT 1 FROM v${NUMBER}_lint b WHERE b.issue IS NOT DISTINCT FROM l.issue AND b.subject IS NOT DISTINCT FROM l.subject);
  IF n > 0 THEN RAISE EXCEPTION '% dòng lint mới', n; END IF;
END $sample$;
COMMIT;
`

const rollback = `-- Gỡ V${NUMBER}: trả ba hàm về thân đọc ${READ}, bỏ chính sách, luật và tắt mã ${GROUP_LINK.code}. Sinh bằng scripts/build-v${NUMBER}-sql.cjs.
-- Bản app có lõi mới còn chạy thì gỡ xong tín hiệu '${GROUP_LINK.signal}' rơi vào luật chung (data về hàng đợi). Nạp lại schema: chạy ngoài giờ cao điểm.
BEGIN;
SET LOCAL lock_timeout = '3s';
${guard('pre', SIG, V687.META, NEW_MD5, `Thân ${SIG} không phải bản V${NUMBER}, dừng`)}
${guard('preguard', GUARD_SIG, GUARD_META, GUARD_NEW_MD5, `Thân ${GUARD_SIG} không phải bản V${NUMBER}, dừng`)}

${OLD};

${patchReport('report', REPORT_PAIRS.map(([label, from, to]) => [label, to, from]).reverse(), REPORT_NEW_MD5, REPORT_OLD_MD5)}

${GUARD_OLD};

DELETE FROM public.auto_outcome_signal_rules WHERE source = '${SOURCE}';
DELETE FROM public.auto_outcome_policies WHERE source = '${SOURCE}';
UPDATE public.auto_error SET is_active = false, is_delete = true WHERE error_type = 'engine v2' AND error_code = '${GROUP_LINK.code}';

${guard('post', SIG, V687.META, OLD_MD5, 'Thân phân loại sau khi gỡ không như bản đã đọc')}
${guard('postguard', GUARD_SIG, GUARD_META, GUARD_OLD_MD5, 'Thân aka_agent_uid_guard_action sau khi gỡ không như bản đã đọc')}
DO $ledger$
BEGIN
  IF to_regclass('supabase_migrations.schema_migrations') IS NOT NULL THEN
    DELETE FROM supabase_migrations.schema_migrations WHERE name = '${NAME}';
  END IF;
END $ledger$;
COMMIT;
`

if (require.main === module) {
  fs.writeFileSync(path.join(ROOT, `migrations/${NAME}.sql`), migration)
  fs.writeFileSync(path.join(ROOT, `migrations/${ROLLBACK_NAME}.sql`), rollback)
  console.log(`${NAME}.sql md5 ${md5(migration)}: phân loại ${OLD_MD5} -> ${NEW_MD5}, report_v1 ${REPORT_OLD_MD5} -> ${REPORT_NEW_MD5}, chặn lưu ${GUARD_OLD_MD5} -> ${GUARD_NEW_MD5}`)
  console.log(`${ROLLBACK_NAME}.sql`)
}
module.exports = { NUMBER, NAME, ROLLBACK_NAME, SOURCE, SIG, OLD, NEW, OLD_MD5, NEW_MD5, REPORT_SIG, REPORT_OLD_DEF, REPORT_NEW_DEF, REPORT_OLD_MD5, REPORT_NEW_MD5,
  REPORT_PAIRS, GUARD_SIG, GUARD_OLD, GUARD_NEW, GUARD_OLD_MD5, GUARD_NEW_MD5, GROUP_LINK, OTHER_ACCOUNT, OTHER_ACCOUNT_TEXT, SELF, SESSION, PROFILE, ADD_MEMBER,
  CFG_BASE, CFG_NOTE, SAMPLES, migration, rollback }
