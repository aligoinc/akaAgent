#!/usr/bin/env node
// Sinh migration V764 + bản gỡ: Zalo từ chối lời mời kết bạn (mã 311) 4 data liền thì tạm dừng chiến dịch.
// Zalo chỉ trả "Yêu cầu kết bạn không thành công", không nói lý do. Đo 12/12/2026: Zalo lọc theo chữ trong "Nội dung kết bạn" (84 chiến dịch / 19 tổ
// chức có chữ "chương trình" hoặc "thông báo": 82 bị từ chối hết); nội dung bị lọc thì hỏng với mọi người nhận. V500 xếp 311 như lỗi của từng người
// nhận (không tính lượt, không cộng chuỗi) nên app gửi hỏng tới hết danh sách: 27/11 → 12/12 có 40 chiến dịch / 11 tổ chức, 6.769 lời mời hỏng sau
// lần thứ 4. Lần 311 lẻ là do tên người nhận chèn vào nội dung ("Tài khoản bị khóa", "… May Mắn"): 14 chiến dịch đang gửi tốt, nên không dừng ngay.
// Anh chốt 12/12/2026: 4 data liền mới dừng như các mã khác; không tính lượt, không gửi lại (như cũ); câu từng lần và câu dừng bên dưới.
// Đổi:
//   1. auto_outcome_policies, dòng 311 × zalo_add_friend (V500): cộng chuỗi data lỗi, ngưỡng 4, đủ ngưỡng thì tạm dừng, câu từng lần mới.
//   2. auto_error của mã: customer_title / customer_help (bộ chạy cũ không đọc hai cột này).
//   3. aka_agent_engine_report_v1: câu dừng khi đủ ngưỡng là tên mã kèm bước tiếp theo (như Z112 V727), kể cả khi bước sau của data đó cũng lỗi.
// Nguồn: thân report_v1 sau V759 (build-v759-sql.cjs; md5 trùng production đọc 12/12/2026).
// Chạy: node scripts/build-v764-sql.cjs   Kiểm: CHAT_REPO=<akaAgentChatApi> LC_ALL=C node scripts/campaign-outcome-engine-v764-smoke.cjs
'use strict'
const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')
const ROOT = path.resolve(__dirname, '..')
const md5 = s => crypto.createHash('md5').update(s, 'utf8').digest('hex')
const V759 = require('./build-v759-sql.cjs')

const NUMBER = 764
const NAME = `migration_v${NUMBER}_zalo_friend_request_rejected_pause`
const ROLLBACK_NAME = `rollback_v${NUMBER}_zalo_friend_request_rejected_pause`
const READ = '12/12/2026'
const CODE = 'err_zalo_add_friend_failed'
const ACTION = 'zalo_add_friend'
const THRESHOLD = 4
const OLD_TITLE = 'Yêu cầu kết bạn không thành công'
const TITLE = 'Zalo từ chối nội dung lời mời kết bạn'
const HELP = 'Hãy sửa ô "Nội dung kết bạn" rồi bấm Tiếp tục.'
const SUFFIX = ` [V${NUMBER}] Cộng chuỗi data lỗi, ${THRESHOLD} data liền thì tạm dừng; câu từng lần "${TITLE}" (anh chốt ${READ}).`
const REPORT_SIG = V759.REPORT_SIG
const REPORT_META = V759.REPORT_META
const sqlText = s => `'${s.replace(/'/g, "''")}'`
const count = (text, part) => text.split(part).length - 1
const once = (text, from, to, label) => {
  if (count(text, from) !== 1) throw new Error(`report_v1: chỗ thay "${label}" phải xuất hiện đúng 1 lần (thấy ${count(text, from)})`)
  return text.replace(from, () => to)
}

// ---- report_v1 ----------------------------------------------------------------------------------------------------------------------
const REPORT_OLD_DEF = V759.REPORT_NEW_DEF
const REPORT_OLD_MD5 = V759.REPORT_NEW_MD5
const STOP_FROM = `             FROM public.auto_error e WHERE v_last_error_code = 'err_engine_media_unreachable' AND e.error_code = 'err_media_file_missing'),\n`
const STOP_TO = STOP_FROM + `          -- V${NUMBER}: Zalo từ chối lời mời kết bạn (311) đủ ngưỡng thì câu dừng là tên mã kèm bước tiếp theo (anh chốt ${READ}); xét cả mã làm đủ
          -- ngưỡng vì bước sau của cùng data (gắn tag, đổi tên) có thể cũng lỗi.
          (SELECT e.customer_title || ' (' || e.public_code || ')' || coalesce('. ' || nullif(btrim(e.customer_help), ''), '')
             FROM public.auto_error e WHERE '${CODE}' IN (v_thr_source, v_last_error_code) AND e.error_code = '${CODE}'),\n`
const REPORT_PAIRS = [['câu dừng', STOP_FROM, STOP_TO]]
const REPORT_NEW_DEF = REPORT_PAIRS.reduce((text, [label, from, to]) => once(text, from, to, label), REPORT_OLD_DEF)
const REPORT_NEW_MD5 = md5(REPORT_NEW_DEF)
if (REPORT_NEW_DEF.replace(STOP_TO, () => STOP_FROM) !== REPORT_OLD_DEF) throw new Error('bản gỡ không ra đúng thân cũ')

// ---- dữ liệu ------------------------------------------------------------------------------------------------------------------------
const ROW_WHERE = `error_code = '${CODE}' AND action_code = '${ACTION}' AND status_id IS NULL AND error_class IS NULL
   AND campaign_action_id IS NULL AND runtime_target IS NULL AND is_active AND NOT is_delete`
/** Dòng V500 đang chạy: kiểm đúng giá trị trước khi đổi. */
const SAME = `quota_effect = 'no_count' AND source = 'v500_review' AND target_effect IS NULL AND run_effect IS NULL AND remaining_steps IS NULL
   AND detail_mode IS NULL AND lock_action_codes IS NULL AND streak_after_delivery IS NULL`
const OLD_ROW = `${SAME} AND target_streak_effect = 'ignore' AND streak_threshold IS NULL AND campaign_effect IS NULL AND log_template IS NULL`
const NEW_ROW = `${SAME} AND target_streak_effect = 'increment' AND streak_threshold = ${THRESHOLD} AND campaign_effect = 'pause' AND log_template = ${sqlText(TITLE)}`
const POLICY_SQL = `UPDATE public.auto_outcome_policies
   SET target_streak_effect = 'increment', streak_threshold = ${THRESHOLD}, campaign_effect = 'pause', log_template = ${sqlText(TITLE)},
       description = description || ${sqlText(SUFFIX)}
 WHERE ${ROW_WHERE}
   AND ${OLD_ROW};`
const POLICY_ROLLBACK_SQL = `UPDATE public.auto_outcome_policies
   SET target_streak_effect = 'ignore', streak_threshold = NULL, campaign_effect = NULL, log_template = NULL,
       description = replace(description, ${sqlText(SUFFIX)}, '')
 WHERE ${ROW_WHERE}
   AND ${NEW_ROW};`
const ERROR_WHERE = `error_code = '${CODE}' AND public_code = 'Z311' AND error_class = 'target_permanent' AND is_active AND NOT is_delete`
const ERROR_SQL = `UPDATE public.auto_error SET customer_title = ${sqlText(TITLE)}, customer_help = ${sqlText(HELP)}
 WHERE ${ERROR_WHERE} AND customer_title = ${sqlText(OLD_TITLE)} AND customer_help IS NULL;`
const ERROR_ROLLBACK_SQL = `UPDATE public.auto_error SET customer_title = ${sqlText(OLD_TITLE)}, customer_help = NULL
 WHERE ${ERROR_WHERE} AND customer_title = ${sqlText(TITLE)} AND customer_help = ${sqlText(HELP)};`

// ---- khối SQL -----------------------------------------------------------------------------------------------------------------------
const guard = (label, expected, err) => `DO $${label}$
DECLARE
  v_oid regprocedure := to_regprocedure('${REPORT_SIG}');
  v_md5 text := md5(pg_get_functiondef(v_oid));
  p record;
BEGIN
  IF v_md5 IS DISTINCT FROM '${expected}' THEN
    RAISE EXCEPTION '${err} (md5 %, cần ${expected})', coalesce(v_md5, 'không có hàm');
  END IF;
  SELECT pg_get_userbyid(proowner) AS owner, prosecdef, provolatile, proconfig, proacl::text AS acl INTO p FROM pg_proc WHERE oid = v_oid;
  IF p.owner IS DISTINCT FROM '${REPORT_META.owner}' OR p.prosecdef IS DISTINCT FROM ${REPORT_META.secdef} OR p.provolatile IS DISTINCT FROM '${REPORT_META.volatility}'
     OR p.proconfig IS DISTINCT FROM ARRAY['${REPORT_META.config}']::text[] OR p.acl IS DISTINCT FROM '${REPORT_META.acl}' THEN
    RAISE EXCEPTION 'Chủ / quyền / cấu hình của ${REPORT_SIG} khác bản đã đọc ${READ}: %', row_to_json(p);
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
/**
 * Chính sách đã gộp trước / sau, chỉ cặp 311 × kết bạn được đổi: mã 311 ở mọi thao tác và mọi mã ở thao tác kết bạn (× nơi chạy × pha). Mọi mã × mọi
 * thao tác Zalo mất ~16 giây mỗi lần trên production (đo 12/12/2026) nên phần so đủ nằm ở bài kiểm, chạy trên danh mục đọc từ production.
 */
const SNAPSHOT = name => `CREATE TEMP TABLE ${name} ON COMMIT DROP AS
SELECT e.error_code, a.code AS action_code, rt.t AS runtime_target, ph.p AS phase,
       public.aka_agent_engine_resolve_policy(e.error_code, NULL, a.code, NULL, rt.t, ph.p) - 'revisions' AS p
  FROM public.auto_error e CROSS JOIN public.auto_account_actions a
 CROSS JOIN (VALUES ('desktop'), ('fly'), ('server')) rt(t) CROSS JOIN (VALUES ('before_send'), ('in_flight'), ('after_send')) ph(p)
 WHERE e.is_active AND NOT e.is_delete AND (e.error_code = '${CODE}' OR a.code = '${ACTION}');
CREATE TEMP TABLE ${name}_lint ON COMMIT DROP AS SELECT issue, subject FROM public.aka_agent_engine_policy_lint;`
const CHANGED = `'target_streak_effect' - 'streak_threshold' - 'campaign_effect' - 'log_template' - 'policy_ids'`
const sameAsBefore = (name, label) => `  SELECT count(*) INTO n FROM ${name} b
   WHERE NOT (b.error_code = '${CODE}' AND b.action_code = '${ACTION}')
     AND (public.aka_agent_engine_resolve_policy(b.error_code, NULL, b.action_code, NULL, b.runtime_target, b.phase) - 'revisions') IS DISTINCT FROM b.p;
  IF n > 0 THEN RAISE EXCEPTION '${label}: % cặp (mã, thao tác, nơi chạy, pha) khác bị đổi chính sách', n; END IF;
  SELECT count(*) INTO n FROM ${name} b
   WHERE b.error_code = '${CODE}' AND b.action_code = '${ACTION}'
     AND (public.aka_agent_engine_resolve_policy(b.error_code, NULL, b.action_code, NULL, b.runtime_target, b.phase) - 'revisions' - ${CHANGED})
         IS DISTINCT FROM (b.p - ${CHANGED});
  IF n > 0 THEN RAISE EXCEPTION '${label}: % cặp 311 đổi ngoài chuỗi lỗi, ngưỡng, dừng và câu', n; END IF;
  SELECT count(*) INTO n FROM public.aka_agent_engine_policy_lint l
   WHERE NOT EXISTS (SELECT 1 FROM ${name}_lint b WHERE b.issue IS NOT DISTINCT FROM l.issue AND b.subject IS NOT DISTINCT FROM l.subject);
  IF n > 0 THEN RAISE EXCEPTION '${label}: % dòng lint mới', n; END IF;`
/** [chuỗi, ngưỡng, hiệu ứng chiến dịch, câu]. */
const policyCheck = (label, [streak, threshold, effect, log]) => `  FOREACH t IN ARRAY ARRAY['desktop', 'fly', 'server'] LOOP
    FOREACH ph IN ARRAY ARRAY['before_send', 'in_flight', 'after_send'] LOOP
      p := public.aka_agent_engine_resolve_policy('${CODE}', NULL, '${ACTION}', NULL, t, ph);
      IF p->>'target_streak_effect' IS DISTINCT FROM '${streak}' OR p->>'streak_threshold' IS DISTINCT FROM ${threshold === null ? 'NULL' : `'${threshold}'`}
         OR p->>'campaign_effect' IS DISTINCT FROM '${effect}' OR p->>'log_template' IS DISTINCT FROM ${sqlText(log)}
         OR p->>'quota_effect' IS DISTINCT FROM 'no_count' OR p->>'target_effect' IS DISTINCT FROM 'complete' OR p->>'detail_mode' IS DISTINCT FROM 'write'
         OR p->>'remaining_steps' IS DISTINCT FROM 'continue' OR p->>'run_effect' IS DISTINCT FROM 'continue' THEN
        RAISE EXCEPTION '${label}: chính sách 311 × kết bạn (%, %) chưa đúng: %', t, ph, p;
      END IF;
    END LOOP;
  END LOOP;`
const OLD_POLICY = ['ignore', null, 'none', OLD_TITLE]
const NEW_POLICY = ['increment', THRESHOLD, 'pause', TITLE]
const countCheck = (label, where, table, message) => `  SELECT count(*) INTO n FROM public.${table} WHERE ${where};
  IF n <> 1 THEN RAISE EXCEPTION '${label}: ${message} (thấy %)', n; END IF;`

const migration = `-- V${NUMBER} (${READ}): Zalo từ chối lời mời kết bạn (mã 311) ${THRESHOLD} data liền thì tạm dừng chiến dịch. SINH TỪ scripts/build-v${NUMBER}-sql.cjs, không
-- sửa tay. Chạy sau V759. Zalo lọc theo chữ trong "Nội dung kết bạn" nhưng chỉ trả "${OLD_TITLE}"; trước đây app coi là lỗi
-- của từng người nhận nên gửi hỏng tới hết danh sách, không dừng, không báo khách (27/11 → 12/12/2026: 40 chiến dịch / 11 tổ chức).
--   * Dòng chính sách ${CODE} × ${ACTION}: cộng chuỗi data lỗi, ngưỡng ${THRESHOLD}, đủ ngưỡng thì tạm dừng; vẫn không tính lượt, data vẫn
--     đóng (không gửi lại); câu từng lần "${TITLE}".
--   * Mã ${CODE}: customer_title / customer_help (bộ chạy cũ không đọc hai cột này).
--   * aka_agent_engine_report_v1 (md5 ${REPORT_OLD_MD5} → ${REPORT_NEW_MD5}): câu dừng "Dừng sau ${THRESHOLD} data lỗi/thất bại liên
--     tiếp (ngưỡng ${THRESHOLD}): ${TITLE} (Z311). ${HELP}"
-- Có hiệu lực ngay ở mọi bản app chạy engine v2, không cần build hay deploy. Gỡ: ${ROLLBACK_NAME}.sql.
-- Thay thân hàm (CREATE OR REPLACE) nên PostgREST nạp lại schema: apply ngoài giờ làm việc.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

${ledgerGuard}

DO $pre$
DECLARE n integer;
BEGIN
${countCheck(`V${NUMBER}`, `${ROW_WHERE}
   AND ${OLD_ROW}`, 'auto_outcome_policies', 'dòng chính sách 311 × kết bạn khác bản V500, không tự đổi')}
${countCheck(`V${NUMBER}`, `${ERROR_WHERE} AND customer_title = ${sqlText(OLD_TITLE)} AND customer_help IS NULL`, 'auto_error', `mã ${CODE} khác bản đã đọc ${READ}`)}
END $pre$;

${guard('prereport', REPORT_OLD_MD5, `Thân ${REPORT_SIG} khác bản sau V759, dừng`)}

${SNAPSHOT(`v${NUMBER}_before`)}

${patchReport(REPORT_PAIRS.map(([, from, to]) => [from, to]), REPORT_OLD_MD5, REPORT_NEW_MD5)}

${POLICY_SQL}

${ERROR_SQL}

${guard('postreport', REPORT_NEW_MD5, 'Thân report_v1 mới không như bản sinh')}

DO $post$
DECLARE n integer; t text; ph text; p jsonb;
BEGIN
${countCheck(`V${NUMBER} postflight`, `${ROW_WHERE}
   AND ${NEW_ROW}`, 'auto_outcome_policies', 'dòng chính sách 311 × kết bạn chưa đổi đúng')}
${countCheck(`V${NUMBER} postflight`, `${ERROR_WHERE} AND customer_title = ${sqlText(TITLE)} AND customer_help = ${sqlText(HELP)}`, 'auto_error', 'câu của mã 311 chưa đổi đúng')}
${policyCheck(`V${NUMBER} postflight`, NEW_POLICY)}
${sameAsBefore(`v${NUMBER}_before`, `V${NUMBER} postflight`)}
END $post$;

COMMIT;
`

const rollback = `-- Gỡ V${NUMBER}: chính sách 311 × kết bạn về bản V500 (không cộng chuỗi, không dừng), câu của mã về "${OLD_TITLE}", thân
-- aka_agent_engine_report_v1 về bản sau V759 (md5 ${REPORT_NEW_MD5} → ${REPORT_OLD_MD5}). SINH TỪ scripts/build-v${NUMBER}-sql.cjs.
-- Thay thân hàm: PostgREST nạp lại schema, chạy ngoài giờ làm việc. Chiến dịch V${NUMBER} đã tạm dừng thì vẫn tạm dừng tới khi khách bấm Tiếp tục.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

DO $pre$
DECLARE n integer;
BEGIN
${countCheck(`Gỡ V${NUMBER}`, `${ROW_WHERE}
   AND ${NEW_ROW}`, 'auto_outcome_policies', `chưa có V${NUMBER}`)}
${countCheck(`Gỡ V${NUMBER}`, `${ERROR_WHERE} AND customer_title = ${sqlText(TITLE)} AND customer_help = ${sqlText(HELP)}`, 'auto_error', `câu của mã 311 khác bản V${NUMBER}`)}
END $pre$;

${guard('prereport', REPORT_NEW_MD5, `Thân ${REPORT_SIG} không phải bản V${NUMBER}, dừng`)}

${SNAPSHOT(`v${NUMBER}_rollback_before`)}

${patchReport(REPORT_PAIRS.map(([, from, to]) => [to, from]), REPORT_NEW_MD5, REPORT_OLD_MD5)}

${POLICY_ROLLBACK_SQL}

${ERROR_ROLLBACK_SQL}

${guard('postreport', REPORT_OLD_MD5, 'Thân report_v1 sau khi gỡ không về bản sau V759')}

DO $post$
DECLARE n integer; t text; ph text; p jsonb;
BEGIN
${policyCheck(`Gỡ V${NUMBER} postflight`, OLD_POLICY)}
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
  console.log(`${NAME}.sql md5 ${md5(migration)}, ${ROLLBACK_NAME}.sql md5 ${md5(rollback)}; report_v1 ${REPORT_OLD_MD5} -> ${REPORT_NEW_MD5}`)
}

module.exports = { NUMBER, NAME, ROLLBACK_NAME, READ, CODE, ACTION, THRESHOLD, OLD_TITLE, TITLE, HELP, SUFFIX, REPORT_SIG, REPORT_META, REPORT_OLD_DEF,
  REPORT_NEW_DEF, REPORT_OLD_MD5, REPORT_NEW_MD5, REPORT_PAIRS, POLICY_SQL, POLICY_ROLLBACK_SQL, ERROR_SQL, ERROR_ROLLBACK_SQL, OLD_POLICY, NEW_POLICY,
  migration, rollback }
