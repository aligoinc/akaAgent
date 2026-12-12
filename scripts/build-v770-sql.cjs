#!/usr/bin/env node
// Sinh migration V770 + bản gỡ: chiến dịch Zalo theo UID bật loại trừ gửi mà Zalo giới hạn đọc hồ sơ người nhận.
// 12/12/2026 (chiến dịch 75214): Zalo trả mã 221 "Vượt quá số request cho phép" khi đọc hồ sơ, bước loại trừ cần Zalo global ID nên mọi data ra EXC06
// "Chưa đọc được hồ sơ Zalo…", bị giữ "tạm dừng", 4 data là dừng chiến dịch. Hai việc sai:
//   1. Nhóm data loại trừ quét bằng chính tài khoản gửi: so thẳng Zalo ID riêng là đủ (như danh sách Zalo ID từ V676), không cần đọc hồ sơ.
//   2. Zalo giới hạn tài khoản bị báo như hồ sơ của từng người, nên giữ từng người thay vì cho tài khoản nghỉ rồi thử lại.
// Số đo 14 ngày của Fly (chat_zalo_action get_user_profile): 18 tài khoản bị 221, 177 đợt, đợt từ 3 lần trở lên kéo dài trung vị 79 phút, 1/4 trên 4
// giờ; khoảng 1/4 số chuỗi chỉ có đúng 1 lần rồi đọc lại được, nên một lần chưa phải là bị giới hạn.
// Anh chốt 12/12/2026 (qua hộp chọn): sửa cả hai; nghỉ 60 phút rồi tự chạy tiếp, không dừng chiến dịch; câu nói rõ vì loại trừ. Anh hỏi lỗi lẻ tẻ thì
// sao ⇒ đủ 3 lần liền mới nghỉ 60 phút, trước đó nghỉ 5 phút rồi thử lại (như NET01). EXC06 (giữ data, 4 data liền thì dừng; anh chốt 27/11)
// giữ nguyên cho trường hợp thật sự không có hồ sơ.
// Đổi:
//   1. private.aka_agent_send_exclusion_match: chỉ đòi Global ID vì Nhóm data khi nhóm còn người không phải do Zalo đang gửi quét (xét lúc p_final).
//      Đo 12/12/2026: 66 / 2.657 tài khoản đã đổi sang Zalo khác sau khi tạo, hơn nửa trong mẫu còn danh bạ của Zalo cũ ⇒ người lưu trước khi Zalo đang gửi
//      xuất hiện (zalo_accounts / chat_zalo_account.created_at) không tính là so được, vẫn đòi Global ID như cũ.
//   2. aka_agent_engine_classify_signal: tín hiệu profile_unavailable mang câu giới hạn của Zalo → mã mới err_engine_zalo_profile_limited; lỗi mạng / HTTP 5xx → NET01, proxy →
//      NET02, như mọi bước đọc Zalo khác. Hết phiên → Z600 (V698) và "Zalo không trả hồ sơ" → EXC06 như cũ.
//   3. auto_error + auto_outcome_policies của mã mới: data về hàng đợi, không tính lượt, không dừng chiến dịch; nghỉ 60 phút dùng cơ chế "đủ ngưỡng
//      thì nghỉ" của V762 (campaign_effect hold + streak_threshold + campaign_hold_minutes), không sửa aka_agent_engine_report_v1.
// Chỉ khoá thao tác nhắn tin: loại trừ gửi chỉ áp khi chiến dịch bật nhắn tin (supportsSendExclusion), và bước nhận data kiểm khoá trước hạn mức, nên chiến
// dịch vừa nhắn tin vừa kết bạn cũng chờ; chiến dịch chỉ kết bạn không kiểm loại trừ nên không liên quan.
// Không cần build Desktop / App Server hay deploy Fly.
// Nguồn: thân production đọc 12/12/2026 (match = bản V676, classify = bản V759; md5 kiểm trước khi thay).
// Chạy: node scripts/build-v770-sql.cjs
// Kiểm: CHAT_REPO=<akaAgentChatApi> LC_ALL=C V770_CATALOG=<tệp export-engine-catalog.cjs> node scripts/engine-v2-profile-limit-v770-smoke.cjs
'use strict'
const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')
const ROOT = path.resolve(__dirname, '..')
const md5 = s => crypto.createHash('md5').update(s, 'utf8').digest('hex')
const V676 = require('./build-v676-sql.cjs')
const V759 = require('./build-v759-sql.cjs')

const NUMBER = 770
const NAME = `migration_v${NUMBER}_zalo_profile_limit_exclusion`
const ROLLBACK_NAME = `rollback_v${NUMBER}_zalo_profile_limit_exclusion`
const SOURCE = `v${NUMBER}`
const READ = '12/12/2026'
const SIGNAL = 'profile_unavailable'
const CODE = 'err_engine_zalo_profile_limited'
const OLD_CODE = 'err_engine_zalo_profile_unavailable'
const NET01 = 'err_network_offline'
const NET02 = 'err_proxy_failed'
/** Số lần liền Zalo báo giới hạn mới nghỉ lâu; số phút nghỉ lâu; số phút nghỉ giữa các lần thử trước đó. */
const THRESHOLD = 3
const REST_MINUTES = 60
const RETRY_MINUTES = 5
// Câu cho khách (anh duyệt 12/12/2026): tên mã dùng cho câu chờ "⏳ …, chạy tiếp lúc HH:MM (Z221)"; câu từng người không ghi giờ vì giờ chạy tiếp tuỳ số lần
// liền (5 hay 60 phút), câu chờ ngay sau đó ghi giờ thật.
const TITLE = 'Zalo đang giới hạn tài khoản nên chưa kiểm tra được danh sách loại trừ'
const LOG = 'Zalo đang giới hạn tài khoản nên chưa kiểm tra được người này có thuộc danh sách loại trừ không'
/** Thao tác của bước nhắn tin → thao tác khoá ở mỗi lần hỏng. */
const LOCKS = { zalo_message_stranger: ['zalo_message_stranger'], zalo_message_friend: ['zalo_message_friend'] }
const ACTIONS = Object.keys(LOCKS)

const MATCH_SIG = V676.SIG
const MATCH_META = { owner: 'postgres', secdef: true, volatility: 's', config: 'search_path=pg_catalog, public', acl: '{postgres=X/postgres}' }
const SIG = V759.SIG
const META = V759.META

const sqlText = s => s === null ? 'NULL' : `'${String(s).replace(/'/g, "''")}'`
const sqlArr = a => `ARRAY[${a.map(sqlText).join(', ')}]`
const once = (text, from, to, label) => {
  const n = text.split(from).length - 1
  if (n !== 1) throw new Error(`${label}: chỗ thay phải xuất hiện đúng 1 lần (thấy ${n})`)
  return text.replace(from, () => to)
}

// ---- private.aka_agent_send_exclusion_match ------------------------------------------------------------------------------------------
const MATCH_OLD = V676.NEW
const MATCH_OLD_MD5 = V676.NEW_MD5
const MATCH_FROM = '   IF v_match IS NULL AND v_has_person AND v_gid IS NULL THEN v_need:=true; END IF;\n'
const MATCH_TO = [
  `   -- V${NUMBER}: mọi người trong nhóm đều quét bằng chính Zalo đang gửi (hoặc tài khoản cùng nick): đã so thẳng Zalo ID riêng ở trên, không khớp là`,
  '   -- không có trong nhóm. Chỉ cần Global ID khi nhóm còn người khác: của tài khoản khác, không ghi tài khoản, Zalo ID không phải dãy số, hoặc lưu từ',
  '   -- trước khi Zalo đang gửi xuất hiện (tài khoản đã đổi Zalo: Zalo ID quét bằng Zalo cũ không so được). Xét ở lần kết luận (p_final) vì phải đọc cả nhóm.',
  '   IF v_match IS NULL AND v_has_person AND v_gid IS NULL AND NOT v_need THEN',
  "    IF NOT COALESCE(p_final,false) OR COALESCE(v_uid,'') !~ '^[0-9]+$' THEN v_need:=true;",
  '    ELSE',
  '     v_need:=EXISTS(WITH me AS MATERIALIZED (SELECT COALESCE(za.created_at, ca.created_at) since FROM public.auto_accounts a',
  '         LEFT JOIN public.zalo_accounts za ON za.id=a.zalo_account_id',
  '         LEFT JOIN public.chat_zalo_account_organization ao ON ao.auto_account_id=a.id',
  '         LEFT JOIN public.chat_zalo_account ca ON ca.id=ao.chat_zalo_account_id WHERE a.id=p_account LIMIT 1)',
  '      SELECT 1 FROM public.auto_account_contact_groups g',
  "       JOIN public.category_item ci ON ci.id=g.data_type_category_item_id AND ci.code='zalo_person'",
  '       CROSS JOIN LATERAL (SELECT m.contact_id FROM public.auto_account_contact_group_members m WHERE m.group_id=g.id AND NOT m.is_delete OFFSET 0) m',
  '       CROSS JOIN LATERAL (SELECT ct.account_id, ct.organization_id, ct.contact_type, ct.uid, ct.created_at FROM public.auto_account_contacts ct',
  '         WHERE ct.id=m.contact_id AND NOT ct.is_delete OFFSET 0) ct',
  "      WHERE g.id=ANY(v_groups) AND NOT COALESCE(ct.account_id=ANY(v_nick) AND ct.contact_type='person'",
  "        AND ct.organization_id=p_campaign.organization_id AND ct.uid ~ '^[0-9]+$' AND ct.created_at>=(SELECT me.since FROM me), false));",
  '    END IF;',
  '   END IF;',
  ''
].join('\n')
const MATCH_NEW = once(MATCH_OLD, MATCH_FROM, MATCH_TO, 'match')
const MATCH_NEW_MD5 = md5(MATCH_NEW)

// ---- aka_agent_engine_classify_signal ------------------------------------------------------------------------------------------------
const OLD = V759.NEW
const OLD_MD5 = V759.NEW_MD5
const LIMIT_TEXT = 'Vượt quá số request cho phép'
const PROXY_TEXT = 'Proxy connection ended before receiving CONNECT response'
// Câu lỗi đường truyền / HTTP tạm thời của zca-js và Node, như classifyZaloError của lõi (bước đọc: chưa gửi gì).
const NETWORK_RE = '(fetch failed|terminated|socket hang up|other side closed|network error|\\m(ECONNRESET|ECONNREFUSED|ECONNABORTED|ETIMEDOUT|ENOTFOUND|EAI_AGAIN|EHOSTUNREACH|ENETUNREACH|EPIPE)\\M|Failed to parse response data|Request failed with status code (408|425|429|5[0-9][0-9]))'
const ANCHOR = `  -- Thứ tự: mã chính xác > câu lỗi (message_like) > mọi mã của đúng loại tín hiệu ('*') > bắt-tất-cả (engine '*').\n`
const INSERT = `  -- V${NUMBER}: cần hồ sơ của người nhận để kiểm loại trừ gửi mà đọc không được vì tài khoản / đường truyền, không phải vì người nhận: Zalo giới hạn tài khoản
  -- (mã 221) thì nghỉ rồi thử lại; lỗi mạng, proxy như mọi bước đọc Zalo khác. Zalo không trả hồ sơ thì theo luật bên dưới (EXC06).
  IF v_kind = 'engine' AND v_code = '${SIGNAL}' THEN
    v_direct := CASE WHEN position('${LIMIT_TEXT}' IN v_msg) > 0 THEN '${CODE}'
                     WHEN position('${PROXY_TEXT}' IN v_msg) > 0 THEN '${NET02}'
                     WHEN v_msg ~ '${NETWORK_RE}' THEN '${NET01}' END;
    IF v_direct IS NOT NULL AND EXISTS (SELECT 1 FROM public.auto_error e WHERE e.error_code = v_direct AND e.is_active AND NOT e.is_delete) THEN
      RETURN QUERY SELECT v_direct, NULL::bigint, 'profile_read'::text, false;
      RETURN;
    END IF;
  END IF;
`
const NEW = once(OLD, ANCHOR, INSERT + ANCHOR, 'classify')
const NEW_MD5 = md5(NEW)
if (MATCH_NEW.replace(MATCH_TO, () => MATCH_FROM) !== MATCH_OLD || NEW.replace(INSERT + ANCHOR, () => ANCHOR) !== OLD) throw new Error('bản gỡ không ra đúng thân cũ')

// ---- khối SQL ------------------------------------------------------------------------------------------------------------------------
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
const ledgerGuard = `DO $ledger$
BEGIN
  -- Hai IF lồng: một biểu thức AND vẫn phân tích bảng sổ cả khi to_regclass trả NULL (DB không có sổ).
  IF to_regclass('supabase_migrations.schema_migrations') IS NOT NULL THEN
    IF EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE name LIKE 'migration\\_v${NUMBER}\\_%') THEN
      RAISE EXCEPTION 'V${NUMBER} đã có trong sổ migration, không chạy lại';
    END IF;
  END IF;
END $ledger$;`

const PREFIX = 'Không đọc được hồ sơ Zalo của người nhận: '
const profile = text => ({ kind: 'engine', code: SIGNAL, message: PREFIX + text })
/** [tín hiệu, mã phải ra] ở bước nhắn tin, pha chưa gửi: phân loại chạy ngay trong migration (và trong bài kiểm). */
const SAMPLES = [
  [profile('Vượt quá số request cho phép'), CODE],
  [profile('Zalo trả lỗi: Vượt quá số request cho phép (221)'), CODE],
  [profile('fetch failed'), NET01],
  [profile('request to https://profile-wpa.chat.zalo.me/api/social/friend/getprofiles/v2 failed, reason: read ECONNRESET'), NET01],
  [profile('connect ETIMEDOUT 10.0.0.1:443'), NET01],
  [profile('socket hang up'), NET01],
  [profile('Request failed with status code 502'), NET01],
  [profile('Failed to parse response data'), NET01],
  [profile('Proxy connection ended before receiving CONNECT response'), NET02],
  // Giữ như cũ: hết phiên (V698), Zalo không trả hồ sơ, Zalo báo lỗi khác, HTTP từ chối, không có câu.
  [profile('zpw_sek bị thiếu hoặc không đúng'), 'err_zalo_session_invalid'],
  [profile('Chưa có session Zalo'), 'err_zalo_session_invalid'],
  [profile('Zalo không trả hồ sơ'), OLD_CODE],
  [profile('Stop retry'), OLD_CODE],
  [profile('Lỗi không xác định'), OLD_CODE],
  [profile('Request failed with status code 403'), OLD_CODE],
  [{ kind: 'engine', code: SIGNAL }, OLD_CODE],
  // Chỉ tín hiệu đọc hồ sơ để loại trừ: 221 của lệnh khác và tín hiệu loại trừ khác không đổi.
  [{ kind: 'engine', code: 'send_exclusion_unknown', message: 'Chưa xác định được khách để kiểm tra loại trừ.' }, 'err_engine_send_exclusion_unknown'],
  [{ kind: 'engine', code: 'send_exclusion_unknown', message: LIMIT_TEXT }, 'err_engine_send_exclusion_unknown'],
  [{ kind: 'engine', code: 'uid_other_account', message: 'UID được quét bằng tài khoản Zalo khác' }, 'err_engine_zalo_uid_other_account']
]
const sampleChecks = ACTIONS.flatMap(action => SAMPLES.map(([signal, expected]) =>
  `  SELECT cs.error_code INTO v FROM public.aka_agent_engine_classify_signal('zalo', '${action}', 'before_send', ${sqlText(JSON.stringify(signal))}::jsonb) cs;
  IF v IS DISTINCT FROM '${expected}' THEN RAISE EXCEPTION 'Phân loại mẫu sai: ${action} ra %, cần ${expected}', coalesce(v, 'không có'); END IF;`)).join('\n')

/** Chính sách đã gộp phải đúng các trường đã chốt ở mọi nơi chạy. */
const EXPECTED = action => ({ log_template: LOG, campaign_note_template: TITLE, detail_mode: 'suppress', quota_effect: 'no_count', target_streak_effect: 'increment',
  streak_threshold: THRESHOLD, target_effect: 'requeue', remaining_steps: 'skip', lock_action_codes: LOCKS[action], lock_mode: 'fixed_minutes',
  lock_minutes: RETRY_MINUTES, run_effect: 'end_unit', pace_mode: 'none', campaign_effect: 'hold', campaign_hold_minutes: REST_MINUTES, account_effect: 'none',
  login_effect: 'none' })
const policyChecks = ACTIONS.map(action => `  FOREACH t IN ARRAY ARRAY['desktop', 'fly', 'server'] LOOP
    p := public.aka_agent_engine_resolve_policy('${CODE}', NULL, '${action}', NULL, t, 'before_send');
    IF NOT (p @> ${sqlText(JSON.stringify(EXPECTED(action)))}::jsonb) THEN RAISE EXCEPTION 'Chính sách ${action} × % chưa đúng: %', t, p; END IF;
  END LOOP;`).join('\n')

// Chỉ thêm dòng của mã mới nên chính sách mã khác không thể đổi; ở đây so hai thao tác có dòng mới cho nhanh, bài kiểm so mọi thao tác × pha.
const SNAPSHOT = `CREATE TEMP TABLE v${NUMBER}_before ON COMMIT DROP AS
SELECT e.error_code, a.code AS action_code, rt.t AS runtime_target, ph.p AS phase,
       public.aka_agent_engine_resolve_policy(e.error_code, NULL, a.code, NULL, rt.t, ph.p) - 'revisions' AS p
  FROM public.auto_error e CROSS JOIN unnest(${sqlArr(ACTIONS)}) a(code)
 CROSS JOIN (VALUES ('desktop'), ('fly'), ('server')) rt(t) CROSS JOIN (VALUES ('before_send')) ph(p)
 WHERE e.is_active AND NOT e.is_delete AND e.error_code <> '${CODE}';
CREATE TEMP TABLE v${NUMBER}_lint ON COMMIT DROP AS SELECT issue, subject FROM public.aka_agent_engine_policy_lint;`

const insertError = `INSERT INTO public.auto_error (error_type, error_code, error_name, error_desc, noti_running_process, noti_campaign,
  disable_action_codes, counts_toward_limit, counts_toward_bad_target, disable_action_mode, zalo_error_codes, zalo_action_codes,
  is_active, is_delete, public_code, error_class, customer_title, customer_help)
VALUES ('engine v2', '${CODE}', 'Zalo giới hạn đọc hồ sơ người nhận (221)',
  ${sqlText(`V${NUMBER} (engine v2): chiến dịch theo UID cần hồ sơ Zalo của người nhận để kiểm loại trừ gửi mà Zalo trả "${LIMIT_TEXT}" (221). Giới hạn của tài khoản, không phải của người nhận: data về hàng đợi, không tính lượt, không dừng chiến dịch; nghỉ ${RETRY_MINUTES} phút rồi thử lại, ${THRESHOLD} lần liền thì nghỉ ${REST_MINUTES} phút (anh chốt ${READ}).`)},
  NULL, NULL, '{}', false, false, 'fixed_minutes', '{}', '{}', true, false, 'Z221', 'quota', ${sqlText(TITLE)}, NULL)
-- Gỡ chỉ tắt dòng (is_delete): apply lại sau khi gỡ bật lại đúng dòng đó.
ON CONFLICT (error_code) DO UPDATE SET is_active = true, is_delete = false, public_code = EXCLUDED.public_code, error_class = EXCLUDED.error_class,
  error_name = EXCLUDED.error_name, error_desc = EXCLUDED.error_desc, customer_title = EXCLUDED.customer_title, customer_help = EXCLUDED.customer_help
  WHERE public.auto_error.error_type = 'engine v2';`
const insertPolicies = `INSERT INTO public.auto_outcome_policies (error_code, action_code, detail_mode, log_template, campaign_note_template, quota_effect, target_streak_effect,
  streak_threshold, target_effect, remaining_steps, lock_action_codes, lock_mode, lock_minutes, run_effect, pace_mode, campaign_effect, campaign_hold_minutes,
  account_effect, login_effect, description, source) VALUES
${ACTIONS.map(action => `  ('${CODE}', '${action}', 'suppress', ${sqlText(LOG)}, ${sqlText(TITLE)}, 'no_count', 'increment',
   ${THRESHOLD}, 'requeue', 'skip', ${sqlArr(LOCKS[action])}, 'fixed_minutes', ${RETRY_MINUTES}, 'end_unit', 'none', 'hold', ${REST_MINUTES},
   'none', 'none', ${sqlText(`[V${NUMBER}] Zalo giới hạn đọc hồ sơ (221) khi kiểm loại trừ gửi: data về hàng đợi, nghỉ ${RETRY_MINUTES} phút rồi thử lại; ${THRESHOLD} lần liền thì nghỉ ${REST_MINUTES} phút (cơ chế V762), không dừng chiến dịch (anh chốt ${READ}).`)}, '${SOURCE}')`).join(',\n')};`

const pre = `DO $pre$
DECLARE v_report text;
BEGIN
  IF EXISTS (SELECT 1 FROM public.auto_error WHERE error_code = '${CODE}' AND NOT is_delete)
     OR EXISTS (SELECT 1 FROM public.auto_outcome_policies WHERE (error_code = '${CODE}' OR source = '${SOURCE}') AND NOT is_delete) THEN
    RAISE EXCEPTION 'Đã có mã hoặc chính sách của V${NUMBER}, dừng';
  END IF;
  IF (SELECT count(*) FROM public.auto_error WHERE error_code IN ('${OLD_CODE}', '${NET01}', '${NET02}', 'err_zalo_session_invalid') AND is_active AND NOT is_delete) <> 4 THEN
    RAISE EXCEPTION 'Thiếu mã EXC06 / NET01 / NET02 / Z600 đang dùng, dừng';
  END IF;
  -- Thân so khớp mới đọc các cột này; PL/pgSQL chỉ báo thiếu cột lúc chạy nên kiểm ở đây.
  IF (SELECT count(*) FROM information_schema.columns WHERE table_schema = 'public' AND column_name = 'created_at'
        AND table_name IN ('auto_account_contacts', 'zalo_accounts', 'chat_zalo_account')) <> 3 THEN
    RAISE EXCEPTION 'Thiếu cột created_at của danh bạ / Zalo đăng nhập, dừng';
  END IF;
  -- Nghỉ khi đủ ngưỡng mà không dừng chiến dịch là cơ chế của V762 trong aka_agent_engine_report_v1: không có thì đủ ngưỡng sẽ thành câu "Dừng sau N data".
  SELECT prosrc INTO v_report FROM pg_proc WHERE oid = 'public.aka_agent_engine_report_v1(bigint, uuid, jsonb, boolean, boolean)'::regprocedure;
  IF position('v_thr_effect = ''hold'' AND coalesce(v_thr_hold, 0) > 0 AND v_thr_action IS NOT NULL' IN v_report) = 0 THEN
    RAISE EXCEPTION 'aka_agent_engine_report_v1 chưa có cơ chế nghỉ khi đủ ngưỡng của V762, dừng';
  END IF;
END $pre$;`

const migration = `-- V${NUMBER} (${READ}): chiến dịch Zalo theo UID bật loại trừ gửi mà Zalo giới hạn đọc hồ sơ người nhận ("${LIMIT_TEXT}", mã 221).
--   * Loại trừ bằng Nhóm data mà mọi người trong nhóm đều quét bằng chính tài khoản gửi (hoặc tài khoản cùng nick): so thẳng Zalo ID riêng, không cần đọc
--     hồ sơ, như danh sách Zalo ID từ V676. Nhóm còn người của tài khoản khác, nhóm Số điện thoại, chiến dịch đã gửi vẫn cần Global ID như cũ.
--   * Vẫn phải đọc hồ sơ mà Zalo giới hạn tài khoản: mã mới ${CODE} (Z221) thay EXC06: người nhận về hàng đợi, không tính lượt, không
--     dừng chiến dịch; nghỉ ${RETRY_MINUTES} phút rồi thử lại, ${THRESHOLD} lần liền thì nghỉ ${REST_MINUTES} phút rồi tự chạy tiếp. Lỗi mạng / proxy lúc đọc hồ sơ ra NET01 / NET02 như bước khác.
--   * EXC06 giữ nguyên cho trường hợp Zalo không trả hồ sơ.
-- Thay thân private.aka_agent_send_exclusion_match (md5 ${MATCH_OLD_MD5} → ${MATCH_NEW_MD5}) và aka_agent_engine_classify_signal
-- (md5 ${OLD_MD5} → ${NEW_MD5}); thêm 1 dòng auto_error, ${ACTIONS.length} dòng auto_outcome_policies. Không đụng aka_agent_engine_report_v1.
-- Có hiệu lực ngay ở mọi bản app chạy engine v2. Sinh bằng: node scripts/build-v${NUMBER}-sql.cjs   Kiểm: scripts/engine-v2-profile-limit-v${NUMBER}-smoke.cjs
-- Gỡ: migrations/${ROLLBACK_NAME}.sql. Thay thân hàm làm PostgREST nạp lại schema: apply ngoài giờ làm việc.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

${ledgerGuard}

${guard('prematch', MATCH_SIG, MATCH_META, MATCH_OLD_MD5, `Thân ${MATCH_SIG} khác bản đã đọc ${READ}, dừng`)}
${guard('pre1', SIG, META, OLD_MD5, `Thân ${SIG} khác bản đã đọc ${READ}, dừng`)}

${pre}

${SNAPSHOT}

${insertError}

${insertPolicies}

${MATCH_NEW};

${NEW};

${guard('postmatch', MATCH_SIG, MATCH_META, MATCH_NEW_MD5, 'Thân so khớp loại trừ mới không như bản sinh')}
${guard('post1', SIG, META, NEW_MD5, 'Thân phân loại mới không như bản sinh')}

DO $post$
DECLARE
  v text;
  n integer;
  t text;
  p jsonb;
BEGIN
${sampleChecks}
${policyChecks}
  v := public.aka_agent_engine_wait_note('${CODE}', timestamptz '2026-12-12 05:36:00+00');
  IF v NOT LIKE ${sqlText(`⏳ ${TITLE}, chạy tiếp lúc %12:36% (Z221)`)} THEN RAISE EXCEPTION 'Câu chờ sai: %', v; END IF;
  SELECT count(*) INTO n FROM v${NUMBER}_before b
   WHERE (public.aka_agent_engine_resolve_policy(b.error_code, NULL, b.action_code, NULL, b.runtime_target, b.phase) - 'revisions') IS DISTINCT FROM b.p;
  IF n > 0 THEN RAISE EXCEPTION '% cặp (mã, thao tác, nơi chạy, pha) của mã khác bị đổi chính sách', n; END IF;
  SELECT count(*) INTO n FROM public.aka_agent_engine_policy_lint l
   WHERE NOT EXISTS (SELECT 1 FROM v${NUMBER}_lint b WHERE b.issue IS NOT DISTINCT FROM l.issue AND b.subject IS NOT DISTINCT FROM l.subject);
  IF n > 0 THEN RAISE EXCEPTION '% dòng lint mới', n; END IF;
END $post$;

COMMIT;
`

const rollback = `-- Gỡ V${NUMBER}: trả private.aka_agent_send_exclusion_match và aka_agent_engine_classify_signal về thân đọc ${READ}, bỏ chính sách và tắt mã ${CODE}.
-- Khoá thao tác đang mang mã này tự hết theo giờ của nó. Sinh bằng scripts/build-v${NUMBER}-sql.cjs. Thay thân hàm làm PostgREST nạp lại schema: chạy ngoài giờ làm việc.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';
${guard('prematch', MATCH_SIG, MATCH_META, MATCH_NEW_MD5, `Thân ${MATCH_SIG} không phải bản V${NUMBER}, dừng`)}
${guard('pre1', SIG, META, NEW_MD5, `Thân ${SIG} không phải bản V${NUMBER}, dừng`)}

${MATCH_OLD};

${OLD};

DELETE FROM public.auto_outcome_policies WHERE source = '${SOURCE}' AND error_code = '${CODE}';
UPDATE public.auto_error SET is_active = false, is_delete = true WHERE error_type = 'engine v2' AND error_code = '${CODE}';

${guard('postmatch', MATCH_SIG, MATCH_META, MATCH_OLD_MD5, 'Thân so khớp loại trừ sau khi gỡ không như bản đã đọc')}
${guard('post1', SIG, META, OLD_MD5, 'Thân phân loại sau khi gỡ không như bản đã đọc')}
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
  console.log(`${NAME}.sql md5 ${md5(migration)}: so khớp ${MATCH_OLD_MD5} -> ${MATCH_NEW_MD5}, phân loại ${OLD_MD5} -> ${NEW_MD5}`)
  console.log(`${ROLLBACK_NAME}.sql md5 ${md5(rollback)}`)
}
module.exports = { NUMBER, NAME, ROLLBACK_NAME, SOURCE, READ, SIGNAL, CODE, OLD_CODE, NET01, NET02, THRESHOLD, REST_MINUTES, RETRY_MINUTES, TITLE, LOG, LOCKS, ACTIONS,
  MATCH_SIG, MATCH_OLD, MATCH_NEW, MATCH_OLD_MD5, MATCH_NEW_MD5, SIG, OLD, NEW, OLD_MD5, NEW_MD5, SAMPLES, PREFIX, LIMIT_TEXT, migration, rollback }
