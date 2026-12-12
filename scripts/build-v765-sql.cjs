#!/usr/bin/env node
// Sinh migration V765 + bản gỡ: Zalo trả 114 "Tham số không hợp lệ" lúc gửi thì tra danh bạ đã quét để nói đúng nguyên nhân (docs/ZALO_114_CAUSE_V765.md).
// V500 xếp 114 như lỗi của từng người nhận (không tính lượt, không cộng chuỗi) nên một danh sách sai làm chiến dịch gửi hỏng tới hết, đóng hết data mà
// không dừng. Đo mọi lượt 114 lúc gửi từ 14/11 tới 12/12/2026 (cặp data × thao tác), ba nguyên nhân, không ca nào nằm giữa:
//   * Nhắn nhóm, 704 lượt / 3 chiến dịch: 677 là mã NGƯỜI, 27 là mã nhóm quét bằng tài khoản Zalo khác; 0 lượt có mã trong danh sách nhóm của chính tài
//     khoản. Khách sửa chiến dịch trên Web đổi loại / tài khoản mà danh sách cũ giữ nguyên.
//   * Nhắn tin / kết bạn theo danh sách, 385 lượt / 3 chiến dịch: tài khoản đăng nhập sang Zalo khác. UID Zalo gắn với Zalo đã quét nên danh sách cũ
//     hỏng hết từ giây đăng nhập (UID vẫn nằm trong danh bạ của tài khoản, Zalo không trả hồ sơ).
//   * 42 lượt lẻ: người nhận là chính tài khoản đang gửi.
// Anh chốt 12/12/2026 (qua hộp chọn): hai nhóm đầu 4 data liền thì tạm dừng chiến dịch, nhóm ba chỉ đổi câu; duyệt nguyên văn các câu bên dưới.
// Chỉ tra SAU KHI Zalo đã trả 114: danh sách nhóm trong DB có thể thiếu nên không chặn trước khi gửi.
// Đổi:
//   1. Hàm mới private.aka_agent_engine_zalo_114_cause: từ tài khoản, thao tác, loại chiến dịch, mã người nhận → mã lỗi, hoặc NULL (giữ Z114).
//   2. aka_agent_engine_report_v1: gọi hàm đó ngay sau bước phân loại (không áp cho giao một phần); câu dừng của DAT05 / DAT06.
//   3. auto_error + auto_outcome_policies: DAT05, DAT06 (mới); DAT04 × nhắn nhóm (câu "Nhóm này…").
//   4. private.aka_agent_uid_account_release (V679): chiến dịch nhắn nhóm đổi về đúng tài khoản thì data giữ vì DAT04 cũng tự về hàng đợi.
// Nguồn: thân report_v1 sau V762 (build-v762-sql.cjs), thân hàm V679 đọc production 12/12/2026.
// Chạy: node scripts/build-v765-sql.cjs   Kiểm: CHAT_REPO=<akaAgentChatApi> LC_ALL=C node scripts/campaign-outcome-engine-v765-smoke.cjs
'use strict'
const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')
const ROOT = path.resolve(__dirname, '..')
const md5 = s => crypto.createHash('md5').update(s, 'utf8').digest('hex')
const V762 = require('./build-v762-sql.cjs')

const NUMBER = 765
const NAME = `migration_v${NUMBER}_zalo_114_cause`
const ROLLBACK_NAME = `rollback_v${NUMBER}_zalo_114_cause`
const SOURCE = `v${NUMBER}`
const READ = '12/12/2026'
const THRESHOLD = 4
const Z114 = 'err_zalo_invalid_param'
const OTHER_ACCOUNT = 'err_engine_zalo_uid_other_account'
const SELF = 'err_engine_zalo_target_is_self'
const PERSON = 'err_engine_zalo_group_target_is_person'
const OLD_NICK = 'err_engine_zalo_uid_previous_login'
const GROUP = 'zalo_message_group'
const PEOPLE = ['zalo_message_stranger', 'zalo_message_friend', 'zalo_add_friend']
/** Câu anh duyệt nguyên văn 12/12/2026. `log` = từng dòng, `title` + `help` = ghi chú dừng. */
const CODES = {
  [PERSON]: {
    publicCode: 'DAT05', name: 'Nhắn nhóm: data là một người', actions: [GROUP], target: 'complete',
    log: 'Đây là một người, không phải nhóm Zalo',
    title: 'Danh sách của chiến dịch là người, không phải nhóm Zalo',
    help: 'Hãy chọn lại danh sách nhóm rồi bấm Tiếp tục.',
    desc: 'Nhắn tin vào nhóm: Zalo trả 114 và mã của data là một người trong danh bạ của tổ chức, không phải nhóm'
  },
  [OLD_NICK]: {
    publicCode: 'DAT06', name: 'Danh sách quét lúc tài khoản đăng nhập Zalo khác', actions: PEOPLE, target: 'requeue',
    log: 'Danh sách này quét lúc tài khoản đăng nhập Zalo khác nên Zalo hiện tại không gửi được',
    title: 'Danh sách này quét lúc tài khoản đăng nhập Zalo khác nên Zalo hiện tại không gửi được',
    help: 'Hãy đăng nhập lại đúng Zalo đã quét danh sách, hoặc quét lại danh sách, rồi bấm Tiếp tục.',
    desc: 'Zalo trả 114, không trả hồ sơ, mà UID nằm trong danh bạ của chính tài khoản: danh sách quét trước khi tài khoản đăng nhập sang Zalo khác'
  }
}
const GROUP_OTHER_LOG = 'Nhóm này nằm trong danh sách quét bằng tài khoản Zalo khác nên tài khoản này không gửi được. Hãy chọn lại tài khoản đã quét danh sách, hoặc quét lại danh sách bằng tài khoản này'
const REPORT_SIG = V762.REPORT.sig
const REPORT_META = V762.REPORT.meta
const sqlText = s => s === null ? 'NULL' : `'${String(s).replace(/'/g, "''")}'`
const count = (text, part) => text.split(part).length - 1
const once = (text, from, to, label) => {
  if (count(text, from) !== 1) throw new Error(`report_v1: chỗ thay "${label}" phải xuất hiện đúng 1 lần (thấy ${count(text, from)})`)
  return text.replace(from, () => to)
}

// ---- Hàm tra nguyên nhân ------------------------------------------------------------------------------------------------------------
const HELPER_SIG = 'private.aka_agent_engine_zalo_114_cause(bigint, text, text, text, boolean)'
const HELPER = `CREATE OR REPLACE FUNCTION private.aka_agent_engine_zalo_114_cause(p_account_id bigint, p_action text, p_campaign_action text, p_uid text, p_has_profile boolean)
 RETURNS text
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog'
AS $fn$
-- V${NUMBER}: Zalo trả 114 "Tham số không hợp lệ" cho một lần gửi: mã người nhận sai ở chỗ nào. Trả mã lỗi, NULL = không rõ (giữ Z114).
-- UID người và mã nhóm của Zalo đều riêng theo từng Zalo đăng nhập, nên danh bạ / danh sách nhóm đã quét cho biết mã là của ai.
DECLARE
  v_uid text := private.aka_agent_uid_guard_norm(p_uid);
  v_org bigint;
  v_nick bigint[];
  v_code text;
BEGIN
  IF v_uid IS NULL OR p_action IS NULL OR p_action NOT IN ('${GROUP}', ${PEOPLE.map(a => `'${a}'`).join(', ')}) THEN RETURN NULL; END IF;
  SELECT a.organization_id INTO v_org FROM public.auto_accounts a WHERE a.id = p_account_id;
  IF NOT FOUND THEN RETURN NULL; END IF;
  v_nick := private.aka_agent_zalo_same_nick_accounts(p_account_id);
  IF p_action = '${GROUP}' THEN
    -- Nhóm của chính Zalo này: mã đúng, 114 do chuyện khác. Xét trước vì có mã nhóm cũng nằm trong zalo_users.
    IF EXISTS (SELECT 1 FROM public.zalo_groups g WHERE g.account_id = ANY (v_nick) AND g.zalo_group_id = v_uid) THEN RETURN NULL; END IF;
    -- zalo_groups chỉ có chỉ mục (account_id, zalo_group_id): tra theo từng tài khoản của tổ chức.
    IF EXISTS (SELECT 1 FROM public.org_staff s JOIN public.auto_accounts a ON a.staff_id = s.id
                CROSS JOIN LATERAL (SELECT 1 FROM public.zalo_groups g WHERE g.account_id = a.id AND g.zalo_group_id = v_uid LIMIT 1) x
               WHERE s.organization_id = v_org AND a.organization_id = v_org) THEN
      v_code := '${OTHER_ACCOUNT}';
    ELSIF EXISTS (SELECT 1 FROM public.zalo_users z JOIN public.auto_accounts a ON a.id = z.account_id
                   WHERE z.zalo_uid IN (v_uid, v_uid || '_0') AND a.organization_id = v_org) THEN
      v_code := '${PERSON}';
    END IF;
  ELSIF EXISTS (SELECT 1 FROM public.auto_accounts a
                  LEFT JOIN public.zalo_accounts za ON za.id = a.zalo_account_id
                  LEFT JOIN public.chat_zalo_account_organization ao ON ao.auto_account_id = a.id
                  LEFT JOIN public.chat_zalo_account ca ON ca.id = ao.chat_zalo_account_id
                 WHERE a.id = p_account_id
                   AND v_uid IN (private.aka_agent_uid_guard_norm(za.zalo_uid), private.aka_agent_uid_guard_norm(ca.zalo_id))) THEN
    v_code := '${SELF}';
  ELSIF p_campaign_action IS DISTINCT FROM 'zalo_message_phone' AND NOT coalesce(p_has_profile, false)
        -- Nhắn theo SĐT tra UID mới ở mỗi lượt nên không có danh sách cũ; Zalo còn trả hồ sơ thì UID vẫn đúng với Zalo hiện tại.
        AND EXISTS (SELECT 1 FROM public.zalo_users z WHERE z.account_id = ANY (v_nick) AND z.zalo_uid IN (v_uid, v_uid || '_0')) THEN
    v_code := '${OLD_NICK}';
  END IF;
  RETURN (SELECT e.error_code FROM public.auto_error e WHERE e.error_code = v_code AND e.is_active AND NOT e.is_delete);
END
$fn$`
const HELPER_ACL = `REVOKE ALL ON FUNCTION ${HELPER_SIG} FROM PUBLIC;
DO $acl$
DECLARE r text;
BEGIN
  FOREACH r IN ARRAY ARRAY['anon', 'authenticated', 'service_role', 'aka_agent_desktop', 'aka_agent_chat_api'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN EXECUTE format('REVOKE ALL ON FUNCTION ${HELPER_SIG} FROM %I', r); END IF;
  END LOOP;
END $acl$;`

// ---- report_v1 ----------------------------------------------------------------------------------------------------------------------
const REPORT_OLD_DEF = V762.REPORT.newDef
const REPORT_OLD_MD5 = V762.REPORT.newMd5
const CAUSE_FROM = `        IF coalesce(v_catch_all, true) AND NOT p_dry_run THEN\n`
const CAUSE_TO = `        -- V${NUMBER} (anh chốt ${READ}): Zalo trả 114 lúc gửi thì tra danh bạ / danh sách nhóm đã quét để nói đúng nguyên nhân (mã là người chứ không
        -- phải nhóm, danh sách của tài khoản khác, danh sách quét trước khi đổi Zalo, gửi cho chính mình); không rõ thì giữ Z114. Giao một phần là người
        -- nhận đã nhận được tin nên mã đúng, không xét.
        IF v_error_code = '${Z114}' AND v_signal->>'kind' = 'zalo_code' AND v_signal->>'code' = '114'
           AND coalesce(v_evidence->>'partialDelivery', '') <> 'true' THEN
          v_error_code := coalesce(private.aka_agent_engine_zalo_114_cause(r.account_id, v_action, c.action_id,
            coalesce(nullif(btrim(coalesce(o->'data'->'target'->>'uid', '')), ''), t.uid),
            nullif(btrim(coalesce(o->'data'->'target'->>'globalId', '')), '') IS NOT NULL), v_error_code);
          IF v_error_code <> '${Z114}' THEN v_matched_by := 'v${NUMBER}_114_cause'; END IF;
        END IF;
` + CAUSE_FROM
const STOP_FROM = `             FROM public.auto_error e WHERE 'err_zalo_add_friend_failed' IN (v_thr_source, v_last_error_code) AND e.error_code = 'err_zalo_add_friend_failed'),\n`
const STOP_TO = STOP_FROM + `          -- V${NUMBER}: danh sách là người chứ không phải nhóm (DAT05), danh sách quét trước khi tài khoản đổi Zalo (DAT06): tên mã kèm bước tiếp theo.
          (SELECT e.customer_title || ' (' || e.public_code || ')' || coalesce('. ' || nullif(btrim(e.customer_help), ''), '')
             FROM public.auto_error e WHERE v_thr_source IN ('${PERSON}', '${OLD_NICK}') AND e.error_code = v_thr_source),\n`
const REPORT_PAIRS = [['nguyên nhân 114', CAUSE_FROM, CAUSE_TO], ['câu dừng', STOP_FROM, STOP_TO]]
const REPORT_NEW_DEF = REPORT_PAIRS.reduce((text, [label, from, to]) => once(text, from, to, label), REPORT_OLD_DEF)
const REPORT_NEW_MD5 = md5(REPORT_NEW_DEF)
for (const [label, , to] of REPORT_PAIRS) if (count(REPORT_NEW_DEF, to) !== 1) throw new Error(`bản gỡ không thay lại được đúng một chỗ: ${label}`)
if (REPORT_PAIRS.reduceRight((text, [, from, to]) => text.replace(to, () => from), REPORT_NEW_DEF) !== REPORT_OLD_DEF) throw new Error('bản gỡ không ra đúng thân cũ')

// ---- Trả data DAT04 về hàng đợi khi đổi về đúng tài khoản (V679) ----------------------------------------------------------------------
const RELEASE_SIG = 'private.aka_agent_uid_account_release()'
const RELEASE_META = { owner: 'postgres', secdef: true, volatility: 'v', config: 'search_path=pg_catalog, public', acl: '{postgres=X/postgres}' }
const RELEASE_OLD = fs.readFileSync(path.join(ROOT, 'scripts/fixtures/zalo-114-cause/uid-account-release-20261212.sql'), 'utf8')
const RELEASE_OLD_MD5 = '688b6e2b7589b480a5b1aec2c5fc2398'
if (md5(RELEASE_OLD) !== RELEASE_OLD_MD5) throw new Error(`thân ${RELEASE_SIG} trong repo không khớp production (${md5(RELEASE_OLD)})`)
const RELEASE_PAIRS = [
  ['loại chiến dịch', `  IF NEW.account_id IS NULL OR coalesce(NEW.is_delete, false) OR NOT private.aka_agent_uid_guard_action(NEW.action_id) THEN RETURN NULL; END IF;\n`,
    `  -- V${NUMBER}: nhắn tin vào nhóm cũng có data giữ vì DAT04 (mã nhóm của tài khoản khác); tra zalo_groups. Không thêm vào aka_agent_uid_guard_action vì hàm
  -- đó còn quyết định việc chặn lúc lưu.
  IF NEW.account_id IS NULL OR coalesce(NEW.is_delete, false)
     OR (NOT private.aka_agent_uid_guard_action(NEW.action_id) AND NEW.action_id IS DISTINCT FROM '${GROUP}') THEN RETURN NULL; END IF;\n`],
  ['tra người / nhóm', `     AND EXISTS (SELECT 1 FROM public.zalo_users z
                  WHERE z.account_id = ANY (v_nick)
                    AND z.zalo_uid IN (private.aka_agent_uid_guard_norm(d.uid), private.aka_agent_uid_guard_norm(d.uid) || '_0'));\n`,
  `     AND CASE WHEN NEW.action_id = '${GROUP}' THEN EXISTS (SELECT 1 FROM public.zalo_groups g
                  WHERE g.account_id = ANY (v_nick) AND g.zalo_group_id = private.aka_agent_uid_guard_norm(d.uid))
              ELSE EXISTS (SELECT 1 FROM public.zalo_users z
                  WHERE z.account_id = ANY (v_nick)
                    AND z.zalo_uid IN (private.aka_agent_uid_guard_norm(d.uid), private.aka_agent_uid_guard_norm(d.uid) || '_0')) END;\n`]
]
const RELEASE_NEW = RELEASE_PAIRS.reduce((text, [label, from, to]) => once(text, from, to, `release: ${label}`), RELEASE_OLD)
const RELEASE_NEW_MD5 = md5(RELEASE_NEW)

// ---- Dữ liệu --------------------------------------------------------------------------------------------------------------------------
const insertCode = code => {
  const c = CODES[code]
  return `INSERT INTO public.auto_error (error_type, error_code, error_name, error_desc, noti_running_process, noti_campaign,
  disable_action_codes, counts_toward_limit, counts_toward_bad_target, disable_action_mode, zalo_error_codes, zalo_action_codes,
  is_active, is_delete, public_code, error_class, customer_title, customer_help)
VALUES ('engine v2', '${code}', ${sqlText(c.name)},
  ${sqlText(`V${NUMBER} (engine v2): ${c.desc}. Không tính lượt, ${THRESHOLD} data liền thì tạm dừng chiến dịch (anh chốt ${READ}).`)},
  NULL, NULL, '{}', false, false, 'fixed_minutes', '{}', '{}', true, false, '${c.publicCode}', 'target_permanent', ${sqlText(c.title)}, ${sqlText(c.help)})
-- Gỡ chỉ tắt dòng (is_delete): apply lại sau khi gỡ bật lại đúng dòng đó.
ON CONFLICT (error_code) DO UPDATE SET is_active = true, is_delete = false, public_code = EXCLUDED.public_code, error_class = EXCLUDED.error_class,
  error_name = EXCLUDED.error_name, error_desc = EXCLUDED.error_desc, customer_title = EXCLUDED.customer_title, customer_help = EXCLUDED.customer_help
  WHERE public.auto_error.error_type = 'engine v2';`
}
/** Dòng chung của mã (mọi trường, không cộng chuỗi, không dừng) và dòng của từng thao tác phát mã (cộng chuỗi, ngưỡng, dừng). */
const insertPolicies = code => {
  const c = CODES[code]
  return `INSERT INTO public.auto_outcome_policies (error_code, description, source, detail_mode, detail_status_id, log_template, campaign_note_template, quota_effect,
  target_streak_effect, target_effect, remaining_steps, lock_action_codes, lock_mode, run_effect, pace_mode, campaign_effect, account_effect, login_effect)
VALUES ('${code}', ${sqlText(`[V${NUMBER}] ${c.desc} (anh chốt ${READ}).`)}, '${SOURCE}', 'write',
  (SELECT s.id FROM public.auto_status s WHERE s.code = 'campaign_detail_failed' AND s.component_type = 'campaign_detail' AND s.is_active AND NOT s.is_delete),
  ${sqlText(c.log)}, ${sqlText(c.log)}, 'no_count', 'ignore', '${c.target}', 'continue', '{}', 'fixed_minutes', 'continue', 'full', 'none', 'none', 'none');
INSERT INTO public.auto_outcome_policies (error_code, action_code, description, source, target_streak_effect, streak_threshold, remaining_steps, campaign_effect)
VALUES ${c.actions.map(a => `('${code}', '${a}', ${sqlText(`[V${NUMBER}] ${c.publicCode} × ${a}: ${THRESHOLD} data liền thì tạm dừng, bỏ bước còn lại (anh chốt ${READ}).`)}, '${SOURCE}', 'increment', ${THRESHOLD}, 'skip', 'pause')`).join(',\n  ')};`
}
const GROUP_OTHER_SQL = `INSERT INTO public.auto_outcome_policies (error_code, action_code, description, source, log_template, campaign_note_template, quota_effect, target_streak_effect,
  streak_threshold, remaining_steps, campaign_effect)
VALUES ('${OTHER_ACCOUNT}', '${GROUP}', ${sqlText(`[V${NUMBER}] DAT04 × nhắn nhóm: như nhắn người (V581), câu nói "Nhóm này"; data giữ lại (anh chốt ${READ}).`)}, '${SOURCE}',
  ${sqlText(GROUP_OTHER_LOG)},
  ${sqlText(GROUP_OTHER_LOG)},
  'no_count', 'increment', ${THRESHOLD}, 'skip', 'pause');`
const DATA_SQL = [...Object.keys(CODES).map(insertCode), ...Object.keys(CODES).map(insertPolicies), GROUP_OTHER_SQL].join('\n\n')

// ---- Khối SQL -------------------------------------------------------------------------------------------------------------------------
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
const patchReport = (pairs, before, after) => `DO $report$
DECLARE v_def text := pg_get_functiondef('${REPORT_SIG}'::regprocedure);
BEGIN
  IF md5(v_def) IS DISTINCT FROM '${before}' THEN RAISE EXCEPTION 'aka_agent_engine_report_v1 khác bản đã đọc ${READ} (md5 %)', md5(v_def); END IF;
${pairs.map(([from, to]) => `  v_def := replace(v_def, ${sqlText(from)},
    ${sqlText(to)});`).join('\n')}
  EXECUTE v_def;
  v_def := pg_get_functiondef('${REPORT_SIG}'::regprocedure);
  IF md5(v_def) IS DISTINCT FROM '${after}' THEN RAISE EXCEPTION 'aka_agent_engine_report_v1 sau khi thay không như bản sinh (md5 %)', md5(v_def); END IF;
END $report$;`
const ledgerGuard = `DO $ledger$
BEGIN
  -- Hai IF lồng: một biểu thức AND vẫn phân tích bảng sổ cả khi to_regclass trả NULL (DB không có sổ).
  IF to_regclass('supabase_migrations.schema_migrations') IS NOT NULL THEN
    IF EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE name LIKE 'migration\\_v${NUMBER}\\_%') THEN
      RAISE EXCEPTION 'V${NUMBER} đã có trong sổ migration, không chạy lại';
    END IF;
  END IF;
END $ledger$;`
/** Hàm / chỉ mục hàm tra dựa vào: thiếu chỉ mục thì mỗi lượt 114 quét cả bảng. */
const needs = `DO $needs$
DECLARE n integer;
BEGIN
  IF to_regprocedure('private.aka_agent_uid_guard_norm(text)') IS NULL OR to_regprocedure('private.aka_agent_zalo_same_nick_accounts(bigint)') IS NULL THEN
    RAISE EXCEPTION 'V${NUMBER}: thiếu hàm của V679 / V657';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_index i WHERE i.indrelid = 'public.zalo_groups'::regclass AND i.indisvalid AND pg_get_indexdef(i.indexrelid) LIKE '%(account_id, zalo_group_id)')
     OR NOT EXISTS (SELECT 1 FROM pg_index i WHERE i.indrelid = 'public.zalo_users'::regclass AND i.indisvalid AND pg_get_indexdef(i.indexrelid) LIKE '%(account_id, zalo_uid)')
     OR NOT EXISTS (SELECT 1 FROM pg_index i WHERE i.indrelid = 'public.zalo_users'::regclass AND i.indisvalid AND pg_get_indexdef(i.indexrelid) LIKE '%(zalo_uid)') THEN
    RAISE EXCEPTION 'V${NUMBER}: thiếu chỉ mục của zalo_groups / zalo_users mà hàm tra dùng';
  END IF;
  IF EXISTS (SELECT 1 FROM public.auto_error WHERE (error_code IN ('${PERSON}', '${OLD_NICK}') OR public_code IN ('DAT05', 'DAT06')) AND NOT is_delete)
     OR EXISTS (SELECT 1 FROM public.auto_outcome_policies WHERE (error_code IN ('${PERSON}', '${OLD_NICK}') OR source = '${SOURCE}'
                  OR (error_code = '${OTHER_ACCOUNT}' AND action_code = '${GROUP}')) AND NOT is_delete) THEN
    RAISE EXCEPTION 'Đã có mã hoặc chính sách của V${NUMBER}, dừng';
  END IF;
  SELECT count(*) INTO n FROM public.auto_error WHERE error_code IN ('${Z114}', '${OTHER_ACCOUNT}', '${SELF}') AND public_code IN ('Z114', 'DAT04', 'DAT03')
     AND is_active AND NOT is_delete;
  IF n <> 3 THEN RAISE EXCEPTION 'V${NUMBER}: mã Z114 / DAT03 / DAT04 khác bản đã đọc ${READ}'; END IF;
END $needs$;`
/**
 * Chính sách đã gộp trước / sau: chỉ DAT04 × nhắn nhóm được đổi. So bốn mã liên quan ở mọi thao tác và mọi mã ở thao tác nhắn nhóm (mọi mã × mọi thao tác
 * mất ~16 giây mỗi lần trên production nên phần so đủ nằm ở bài kiểm).
 */
const SNAPSHOT = name => `CREATE TEMP TABLE ${name} ON COMMIT DROP AS
SELECT e.error_code, a.code AS action_code, rt.t AS runtime_target, ph.p AS phase,
       public.aka_agent_engine_resolve_policy(e.error_code, NULL, a.code, NULL, rt.t, ph.p) - 'revisions' AS p
  FROM public.auto_error e CROSS JOIN public.auto_account_actions a
 CROSS JOIN (VALUES ('desktop'), ('fly'), ('server')) rt(t) CROSS JOIN (VALUES ('before_send'), ('in_flight'), ('after_send')) ph(p)
 WHERE e.is_active AND NOT e.is_delete AND e.error_code NOT IN ('${PERSON}', '${OLD_NICK}')
   AND (e.error_code IN ('${Z114}', '${OTHER_ACCOUNT}', '${SELF}') OR a.code = '${GROUP}')
   AND NOT (e.error_code = '${OTHER_ACCOUNT}' AND a.code = '${GROUP}');
CREATE TEMP TABLE ${name}_lint ON COMMIT DROP AS SELECT issue, subject FROM public.aka_agent_engine_policy_lint;`
const sameAsBefore = (name, label) => `  SELECT count(*) INTO n FROM ${name} b
   WHERE (public.aka_agent_engine_resolve_policy(b.error_code, NULL, b.action_code, NULL, b.runtime_target, b.phase) - 'revisions') IS DISTINCT FROM b.p;
  IF n > 0 THEN RAISE EXCEPTION '${label}: % cặp (mã, thao tác, nơi chạy, pha) khác bị đổi chính sách', n; END IF;
  SELECT count(*) INTO n FROM public.aka_agent_engine_policy_lint l
   WHERE NOT EXISTS (SELECT 1 FROM ${name}_lint b WHERE b.issue IS NOT DISTINCT FROM l.issue AND b.subject IS NOT DISTINCT FROM l.subject);
  IF n > 0 THEN RAISE EXCEPTION '${label}: % dòng lint mới', n; END IF;`
/** Chính sách mong đợi: [mã, thao tác, chuỗi, ngưỡng, hiệu ứng chiến dịch, data đi đâu, bước còn lại, câu]. */
const EXPECT = [
  [PERSON, GROUP, 'increment', THRESHOLD, 'pause', 'complete', 'skip', CODES[PERSON].log],
  ...PEOPLE.map(a => [OLD_NICK, a, 'increment', THRESHOLD, 'pause', 'requeue', 'skip', CODES[OLD_NICK].log]),
  [OTHER_ACCOUNT, GROUP, 'increment', THRESHOLD, 'pause', 'hold', 'skip', GROUP_OTHER_LOG],
  ...PEOPLE.map(a => [SELF, a, 'ignore', null, 'none', 'complete', 'continue', 'Không gửi cho chính tài khoản đang gửi'])
]
const expectCheck = label => `  FOR x IN SELECT * FROM (VALUES
${EXPECT.map(([code, action, streak, threshold, camp, target, rest, log]) => `      ('${code}', '${action}', '${streak}', ${threshold === null ? 'NULL' : `'${threshold}'`}, '${camp}', '${target}', '${rest}', ${sqlText(log)})`).join(',\n')}
    ) v(code, action, streak, threshold, camp, target, rest, log) CROSS JOIN (VALUES ('desktop'), ('fly'), ('server')) rt(t)
    CROSS JOIN (VALUES ('before_send'), ('in_flight'), ('after_send')) ph(p) LOOP
    p := public.aka_agent_engine_resolve_policy(x.code, NULL, x.action, NULL, x.t, x.p);
    IF p->>'target_streak_effect' IS DISTINCT FROM x.streak OR p->>'streak_threshold' IS DISTINCT FROM x.threshold OR p->>'campaign_effect' IS DISTINCT FROM x.camp
       OR p->>'target_effect' IS DISTINCT FROM x.target OR p->>'remaining_steps' IS DISTINCT FROM x.rest OR p->>'log_template' IS DISTINCT FROM x.log
       OR p->>'quota_effect' IS DISTINCT FROM 'no_count' OR p->>'detail_mode' IS DISTINCT FROM 'write' OR p->>'run_effect' IS DISTINCT FROM 'continue'
       OR p->>'account_effect' IS DISTINCT FROM 'none' OR p->>'login_effect' IS DISTINCT FROM 'none' OR p->'lock_action_codes' IS DISTINCT FROM '[]'::jsonb THEN
      RAISE EXCEPTION '${label}: chính sách % × % (%, %) chưa đúng: %', x.code, x.action, x.t, x.p, p;
    END IF;
  END LOOP;`

const migration = `-- V${NUMBER} (${READ}): Zalo trả 114 "Tham số không hợp lệ" lúc gửi thì nói đúng nguyên nhân và dừng chiến dịch khi cả danh sách sai. SINH TỪ
-- scripts/build-v${NUMBER}-sql.cjs, không sửa tay. Chạy sau V762. Trước đây 114 là lỗi của từng người nhận nên danh sách sai làm chiến dịch gửi hỏng tới hết,
-- đóng hết data mà không dừng, không báo khách (14/11 → 12/12/2026: 6 chiến dịch, hơn 1.000 lượt).
-- Chỉ tra danh bạ / danh sách nhóm đã quét SAU KHI Zalo trả 114, không chặn trước khi gửi:
--   * Nhắn nhóm mà mã là một người: ${PERSON} (DAT05), "${CODES[PERSON].log}", data đóng.
--   * Nhắn nhóm mà mã là nhóm của tài khoản khác: DAT04 (mã có sẵn, câu "Nhóm này…"), data giữ lại; đổi về đúng tài khoản thì tự về hàng đợi.
--   * Nhắn người / kết bạn theo danh sách mà UID nằm trong danh bạ của chính tài khoản, Zalo không trả hồ sơ: ${OLD_NICK} (DAT06),
--     tài khoản đã đăng nhập sang Zalo khác, data về hàng đợi.
--     Ba trường hợp trên: không tính lượt, ${THRESHOLD} data liền thì tạm dừng chiến dịch.
--   * Người nhận là chính tài khoản đang gửi: DAT03 có sẵn, chạy tiếp như cũ. Không rõ nguyên nhân: giữ Z114 như cũ.
-- Thay thân aka_agent_engine_report_v1 (md5 ${REPORT_OLD_MD5} → ${REPORT_NEW_MD5}) và
-- private.aka_agent_uid_account_release (md5 ${RELEASE_OLD_MD5} → ${RELEASE_NEW_MD5}); thêm hàm private.aka_agent_engine_zalo_114_cause.
-- Có hiệu lực ngay ở mọi bản app chạy engine v2, không cần build hay deploy. Gỡ: ${ROLLBACK_NAME}.sql.
-- Thay thân hàm nên PostgREST nạp lại schema: apply ngoài giờ làm việc.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

${ledgerGuard}

${needs}

${guard('prereport', REPORT_SIG, REPORT_META, REPORT_OLD_MD5, `Thân ${REPORT_SIG} khác bản sau V762, dừng`)}
${guard('prerelease', RELEASE_SIG, RELEASE_META, RELEASE_OLD_MD5, `Thân ${RELEASE_SIG} khác bản đã đọc ${READ}, dừng`)}

${SNAPSHOT(`v${NUMBER}_before`)}

${DATA_SQL}

${HELPER};
${HELPER_ACL}

${patchReport(REPORT_PAIRS.map(([, from, to]) => [from, to]), REPORT_OLD_MD5, REPORT_NEW_MD5)}

${RELEASE_NEW.trimEnd()};

${guard('postreport', REPORT_SIG, REPORT_META, REPORT_NEW_MD5, 'Thân report_v1 mới không như bản sinh')}
${guard('postrelease', RELEASE_SIG, RELEASE_META, RELEASE_NEW_MD5, `Thân ${RELEASE_SIG} mới không như bản sinh`)}

DO $post$
DECLARE n integer; p jsonb; x record;
BEGIN
  IF has_function_privilege('service_role', '${HELPER_SIG}', 'EXECUTE') THEN RAISE EXCEPTION 'Hàm tra nguyên nhân 114 còn quyền gọi'; END IF;
${expectCheck(`V${NUMBER} postflight`)}
${sameAsBefore(`v${NUMBER}_before`, `V${NUMBER} postflight`)}
END $post$;

COMMIT;
`

const rollback = `-- Gỡ V${NUMBER}: 114 lúc gửi về lại Z114 cho mọi trường hợp (thân aka_agent_engine_report_v1 về bản sau V762, md5 ${REPORT_NEW_MD5} → ${REPORT_OLD_MD5}),
-- thân private.aka_agent_uid_account_release về bản V679, bỏ chính sách và tắt mã DAT05 / DAT06, bỏ hàm tra. SINH TỪ scripts/build-v${NUMBER}-sql.cjs.
-- Chiến dịch V${NUMBER} đã tạm dừng thì vẫn tạm dừng tới khi khách bấm Tiếp tục; dòng lịch sử đã ghi giữ nguyên câu.
-- Thay thân hàm: PostgREST nạp lại schema, chạy ngoài giờ làm việc.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

${guard('prereport', REPORT_SIG, REPORT_META, REPORT_NEW_MD5, `Thân ${REPORT_SIG} không phải bản V${NUMBER}, dừng`)}
${guard('prerelease', RELEASE_SIG, RELEASE_META, RELEASE_NEW_MD5, `Thân ${RELEASE_SIG} không phải bản V${NUMBER}, dừng`)}

${SNAPSHOT(`v${NUMBER}_rollback_before`)}

${patchReport([...REPORT_PAIRS].reverse().map(([, from, to]) => [to, from]), REPORT_NEW_MD5, REPORT_OLD_MD5)}

${RELEASE_OLD.trimEnd()};

DROP FUNCTION ${HELPER_SIG};
DELETE FROM public.auto_outcome_policies WHERE source = '${SOURCE}' AND error_code IN ('${PERSON}', '${OLD_NICK}', '${OTHER_ACCOUNT}');
UPDATE public.auto_error SET is_active = false, is_delete = true WHERE error_type = 'engine v2' AND error_code IN ('${PERSON}', '${OLD_NICK}');

${guard('postreport', REPORT_SIG, REPORT_META, REPORT_OLD_MD5, 'Thân report_v1 sau khi gỡ không về bản sau V762')}
${guard('postrelease', RELEASE_SIG, RELEASE_META, RELEASE_OLD_MD5, `Thân ${RELEASE_SIG} sau khi gỡ không về bản V679`)}

DO $post$
DECLARE n integer;
BEGIN
${sameAsBefore(`v${NUMBER}_rollback_before`, `Gỡ V${NUMBER} postflight`)}
END $post$;

-- Bỏ dòng sổ để apply lại được.
DO $ledger$
BEGIN
  IF to_regclass('supabase_migrations.schema_migrations') IS NOT NULL THEN
    DELETE FROM supabase_migrations.schema_migrations WHERE name = '${NAME}';
  END IF;
END $ledger$;

COMMIT;
`

if (require.main === module) {
  fs.writeFileSync(path.join(ROOT, 'migrations', `${NAME}.sql`), migration)
  fs.writeFileSync(path.join(ROOT, 'migrations', `${ROLLBACK_NAME}.sql`), rollback)
  console.log(`${NAME}.sql md5 ${md5(migration)}, ${ROLLBACK_NAME}.sql md5 ${md5(rollback)}; report_v1 ${REPORT_OLD_MD5} -> ${REPORT_NEW_MD5}; release ${RELEASE_OLD_MD5} -> ${RELEASE_NEW_MD5}`)
}

module.exports = { NUMBER, NAME, ROLLBACK_NAME, SOURCE, READ, THRESHOLD, Z114, OTHER_ACCOUNT, SELF, PERSON, OLD_NICK, GROUP, PEOPLE, CODES, GROUP_OTHER_LOG, EXPECT,
  HELPER, HELPER_SIG, HELPER_ACL, REPORT_SIG, REPORT_META, REPORT_OLD_DEF, REPORT_NEW_DEF, REPORT_OLD_MD5, REPORT_NEW_MD5, REPORT_PAIRS, RELEASE_SIG, RELEASE_META,
  RELEASE_OLD, RELEASE_NEW, RELEASE_OLD_MD5, RELEASE_NEW_MD5, DATA_SQL, migration, rollback }
