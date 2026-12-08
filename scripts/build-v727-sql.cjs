#!/usr/bin/env node
// Sinh migration V727 + bản gỡ: câu cho khách của Z112 (anh, 05/12/2026: "nếu chưa đủ số lần thì báo: Zalo báo lỗi không xác định, chưa rõ
// nguyên nhân … khi nào dừng thì mới báo nội dung quá dài").
//
// Sau V725 (apply 05/12/2026), mỗi lần Zalo trả 112 khi nhắn người lạ / bạn bè (data bị bỏ qua, chiến dịch chạy tiếp) dòng tiến trình, dòng lịch
// sử và ghi chú data đều ghi "Nội dung quá dài (Z112)", dù 112 lẻ thường do Zalo trả hàng loạt với chữ ngắn (04/12/2026). V727:
//   1. Hai dòng chính sách Z112 × nhắn người lạ / bạn bè (id 273 / 274 trên production): log_template "Zalo báo lỗi không xác định, chưa rõ
//      nguyên nhân" (câu từng lần; trước để trống nên lấy "Nội dung quá dài" của dòng theo mã).
//   2. aka_agent_engine_report_v1, câu dừng khi đủ ngưỡng (4 data liền): Z112 dùng tên mã (customer_title "Nội dung quá dài") kèm câu bước tiếp
//      theo (customer_help), như CFG01 của V687, nên câu dừng giữ nguyên như sau V725. Chỗ V725 nối câu bước tiếp theo của Z112 vào câu chung
//      không còn dùng tới nên trả về như trước V725.
//   Không đổi: album đã tới rồi chữ bị 112 vẫn dừng ngay với câu "Nội dung quá dài, vui lòng rút ngắn…" (campaign_note_template của dòng theo mã).
// Hàm thay bằng CREATE OR REPLACE nên PostgREST nạp lại schema.
// Nguồn: thân report_v1 sau V725 (build-v725-sql.cjs; md5 trùng production sau khi apply V725 lúc 11:21 VN 05/12/2026).
// Chạy: node scripts/build-v727-sql.cjs   Kiểm: CHAT_REPO=<akaAgentChatApi> LC_ALL=C node scripts/campaign-outcome-engine-v727-smoke.cjs
'use strict'
const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')
const ROOT = path.resolve(__dirname, '..')
const md5 = s => crypto.createHash('md5').update(s, 'utf8').digest('hex')
const V725 = require('./build-v725-sql.cjs')
const V687 = require('./build-v687-sql.cjs')

const NUMBER = 727
const NAME = `migration_v${NUMBER}_zalo_112_unknown_error_text`
const ROLLBACK_NAME = `rollback_v${NUMBER}_zalo_112_unknown_error_text`
const READ = '05/12/2026'
const { CODE, ACTIONS, THRESHOLD, REPORT_SIG } = V725
const TEXT = 'Zalo báo lỗi không xác định, chưa rõ nguyên nhân'
const TITLE = 'Nội dung quá dài'
const BASE_NOTE = 'Nội dung quá dài, vui lòng rút ngắn nội dung chiến dịch (gửi kèm 1 ảnh thì chữ dưới 2.000 ký tự)'
const SUFFIX = ` [V${NUMBER}] Câu từng lần: "${TEXT}"; câu dừng (${THRESHOLD} data liền) vẫn là "${TITLE}".`
const sqlText = s => `'${s.replace(/'/g, "''")}'`
const sqlArr = a => `ARRAY[${a.map(sqlText).join(', ')}]`
const count = (text, part) => text.split(part).length - 1
const once = (text, from, to, label) => {
  if (count(text, from) !== 1) throw new Error(`report_v1: chỗ thay "${label}" phải xuất hiện đúng 1 lần (thấy ${count(text, from)})`)
  return text.replace(from, () => to)
}

// ---- report_v1 ----------------------------------------------------------------------------------------------------------------------
const REPORT_META = V687.REPORT_META
const REPORT_OLD_DEF = V725.REPORT_NEW_DEF
const REPORT_OLD_MD5 = V725.REPORT_NEW_MD5
const MEDIA_END = `             FROM public.auto_error e WHERE v_last_error_code = 'err_engine_media_unreachable' AND e.error_code = 'err_media_file_missing'),
          coalesce(v_note, 'Lỗi không xác định')`
const REPORT_PAIRS = [
  ['câu dừng đủ ngưỡng: Z112 dùng tên mã kèm bước tiếp theo', MEDIA_END,
    `             FROM public.auto_error e WHERE v_last_error_code = 'err_engine_media_unreachable' AND e.error_code = 'err_media_file_missing'),
          -- V${NUMBER}: Z112 ghi từng lần "${TEXT}" (log_template); đủ ngưỡng thì câu dừng nói nguyên nhân hay gặp
          -- (customer_title) kèm bước tiếp theo, như CFG01 ở trên (anh chốt 05/12/2026).
          (SELECT e.customer_title || ' (' || e.public_code || ')' || coalesce('. ' || nullif(btrim(e.customer_help), ''), '')
             FROM public.auto_error e WHERE v_last_error_code = '${CODE}' AND e.error_code = v_last_error_code),
          coalesce(v_note, 'Lỗi không xác định')`],
  // Chỗ V725 nối câu bước tiếp theo của Z112 vào câu chung: Z112 đã có nhánh riêng ở trên, trả về như trước V725.
  ['câu dừng đủ ngưỡng: bỏ chỗ nối của V725', V725.REPORT_PAIRS[1][2], V725.REPORT_PAIRS[1][1]]
]
const REPORT_NEW_DEF = REPORT_PAIRS.reduce((text, [label, from, to]) => once(text, from, to, label), REPORT_OLD_DEF)
const REPORT_NEW_MD5 = md5(REPORT_NEW_DEF)
for (const [label, , to] of REPORT_PAIRS) if (count(REPORT_NEW_DEF, to) !== 1) throw new Error(`bản gỡ không thay lại được đúng một chỗ: ${label}`)
if ([...REPORT_PAIRS].reverse().reduce((text, [, from, to]) => text.replace(to, () => from), REPORT_NEW_DEF) !== REPORT_OLD_DEF) throw new Error('bản gỡ không ra đúng thân cũ')

// ---- chính sách ---------------------------------------------------------------------------------------------------------------------
const ROW_WHERE = `error_code = '${CODE}' AND action_code = ANY (${sqlArr(ACTIONS)}) AND status_id IS NULL AND error_class IS NULL
   AND campaign_action_id IS NULL AND runtime_target IS NULL AND is_active AND NOT is_delete`
const BASE_WHERE = `error_code = '${CODE}' AND action_code IS NULL AND status_id IS NULL AND error_class IS NULL
   AND campaign_action_id IS NULL AND runtime_target IS NULL AND is_active AND NOT is_delete`
/** Dòng V725 đang chạy: kiểm đúng giá trị trước khi đổi. */
const V725_ROW = `target_streak_effect = 'increment' AND streak_threshold = ${THRESHOLD} AND run_effect = 'continue' AND target_effect = 'complete'
     AND quota_effect = 'no_count' AND remaining_steps = 'skip' AND detail_mode = 'write' AND campaign_effect IS NULL AND source = 'v509'`
const POLICY_SQL = `UPDATE public.auto_outcome_policies
   SET log_template = ${sqlText(TEXT)}, description = description || ${sqlText(SUFFIX)}
 WHERE ${ROW_WHERE} AND ${V725_ROW} AND log_template IS NULL;`
const POLICY_ROLLBACK_SQL = `UPDATE public.auto_outcome_policies
   SET log_template = NULL, description = replace(description, ${sqlText(SUFFIX)}, '')
 WHERE ${ROW_WHERE} AND ${V725_ROW} AND log_template = ${sqlText(TEXT)};`

// ---- khối SQL dùng chung (như V725) --------------------------------------------------------------------------------------------------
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
/** Chính sách đã gộp của mọi mã × thao tác Zalo × nơi chạy × pha, trước / sau; chỉ hai cặp Z112 × nhắn người lạ / bạn bè được đổi. */
const SNAPSHOT = name => `CREATE TEMP TABLE ${name} ON COMMIT DROP AS
SELECT e.error_code, a.code AS action_code, rt.t AS runtime_target, ph.p AS phase,
       public.aka_agent_engine_resolve_policy(e.error_code, NULL, a.code, NULL, rt.t, ph.p) - 'revisions' AS p
  FROM public.auto_error e CROSS JOIN (SELECT code FROM public.auto_account_actions WHERE flatform_type = 'zalo') a
 CROSS JOIN (VALUES ('desktop'), ('fly'), ('server')) rt(t) CROSS JOIN (VALUES ('before_send'), ('in_flight'), ('after_send')) ph(p)
 WHERE e.is_active AND NOT e.is_delete;
CREATE TEMP TABLE ${name}_lint ON COMMIT DROP AS SELECT issue, subject FROM public.aka_agent_engine_policy_lint;`
const sameAsBefore = (name, label) => `  SELECT count(*) INTO n FROM ${name} b
   WHERE NOT (b.error_code = '${CODE}' AND b.action_code = ANY (${sqlArr(ACTIONS)}))
     AND (public.aka_agent_engine_resolve_policy(b.error_code, NULL, b.action_code, NULL, b.runtime_target, b.phase) - 'revisions') IS DISTINCT FROM b.p;
  IF n > 0 THEN RAISE EXCEPTION '${label}: % cặp (mã, thao tác, nơi chạy, pha) khác bị đổi chính sách', n; END IF;
  SELECT count(*) INTO n FROM ${name} b
   WHERE b.error_code = '${CODE}' AND b.action_code = ANY (${sqlArr(ACTIONS)})
     AND ((public.aka_agent_engine_resolve_policy(b.error_code, NULL, b.action_code, NULL, b.runtime_target, b.phase) - 'revisions' - 'log_template' - 'policy_ids')
          IS DISTINCT FROM (b.p - 'log_template' - 'policy_ids'));
  IF n > 0 THEN RAISE EXCEPTION '${label}: % cặp Z112 đổi ngoài câu từng lần', n; END IF;
  SELECT count(*) INTO n FROM public.aka_agent_engine_policy_lint l
   WHERE NOT EXISTS (SELECT 1 FROM ${name}_lint b WHERE b.issue IS NOT DISTINCT FROM l.issue AND b.subject IS NOT DISTINCT FROM l.subject);
  IF n > 0 THEN RAISE EXCEPTION '${label}: % dòng lint mới', n; END IF;`
const policyCheck = (label, logTemplate) => `  FOREACH a IN ARRAY ${sqlArr(ACTIONS)} LOOP
    FOREACH t IN ARRAY ARRAY['desktop', 'fly', 'server'] LOOP
      FOREACH ph IN ARRAY ARRAY['before_send', 'in_flight', 'after_send'] LOOP
        p := public.aka_agent_engine_resolve_policy('${CODE}', NULL, a, NULL, t, ph);
        IF p->>'log_template' IS DISTINCT FROM ${sqlText(logTemplate)} OR p->>'campaign_note_template' IS DISTINCT FROM ${sqlText(BASE_NOTE)}
           OR p->>'target_streak_effect' IS DISTINCT FROM 'increment' OR p->>'streak_threshold' IS DISTINCT FROM '${THRESHOLD}'
           OR p->>'target_effect' IS DISTINCT FROM 'complete' OR p->>'campaign_effect' IS DISTINCT FROM 'pause' THEN
          RAISE EXCEPTION '${label}: chính sách Z112 × % (%, %) chưa đúng: %', a, t, ph, p;
        END IF;
      END LOOP;
    END LOOP;
  END LOOP;`

const pre = `DO $pre$
DECLARE n integer;
BEGIN
  SELECT count(*) INTO n FROM public.auto_outcome_policies WHERE ${ROW_WHERE};
  IF n <> 2 THEN RAISE EXCEPTION 'V${NUMBER}: cần đúng 2 dòng chính sách Z112 × nhắn người lạ / bạn bè (thấy %)', n; END IF;
  SELECT count(*) INTO n FROM public.auto_outcome_policies WHERE ${ROW_WHERE} AND ${V725_ROW} AND log_template IS NULL;
  IF n <> 2 THEN RAISE EXCEPTION 'V${NUMBER}: dòng chính sách Z112 × nhắn người lạ / bạn bè khác bản V725, không tự đổi'; END IF;
  SELECT count(*) INTO n FROM public.auto_outcome_policies WHERE ${BASE_WHERE} AND source = 'v509'
     AND log_template = ${sqlText(TITLE)} AND campaign_note_template = ${sqlText(BASE_NOTE)};
  IF n <> 1 THEN RAISE EXCEPTION 'V${NUMBER}: dòng chính sách theo mã của Z112 khác bản V509 (câu "${TITLE}")'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_error WHERE error_code = '${CODE}' AND error_class = 'content_config' AND public_code = 'Z112'
                   AND customer_title = ${sqlText(TITLE)} AND is_active AND NOT is_delete AND nullif(btrim(customer_help), '') IS NOT NULL) THEN
    RAISE EXCEPTION 'V${NUMBER}: mã ${CODE} khác bản V509 (Z112 "${TITLE}", có câu bước tiếp theo)';
  END IF;
END $pre$;`

const migration = `-- V${NUMBER} (${READ}): câu cho khách của Z112 (anh: "nếu chưa đủ số lần thì báo: ${TEXT} … khi nào dừng thì mới
-- báo nội dung quá dài"). SINH TỪ scripts/build-v${NUMBER}-sql.cjs, không sửa tay. Chạy sau V725.
--   * Hai dòng chính sách Z112 × zalo_message_stranger / zalo_message_friend: log_template "${TEXT}" (tiến trình, lịch sử, ghi chú data
--     của mỗi lần 112; trước lấy "${TITLE}" của dòng theo mã).
--   * aka_agent_engine_report_v1 (md5 ${REPORT_OLD_MD5} → ${REPORT_NEW_MD5}): câu dừng khi đủ ngưỡng của Z112 là tên mã kèm bước tiếp
--     theo ("Dừng sau ${THRESHOLD} data lỗi/thất bại liên tiếp (ngưỡng ${THRESHOLD}): ${TITLE} (Z112). Rút ngắn nội dung tin nhắn…"), như sau V725.
--   Không đổi: album đã tới rồi chữ bị 112 vẫn dừng ngay với câu "${BASE_NOTE}".
-- Thay thân hàm (CREATE OR REPLACE) nên PostgREST nạp lại schema. Gỡ: ${ROLLBACK_NAME}.sql.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

${ledgerGuard}

${pre}

${guard('prereport', REPORT_OLD_MD5, `Thân ${REPORT_SIG} khác bản sau V725, dừng`)}

${SNAPSHOT('v727_before')}

${patchReport('report', REPORT_PAIRS, REPORT_OLD_MD5, REPORT_NEW_MD5)}

${POLICY_SQL}

${guard('postreport', REPORT_NEW_MD5, 'Thân report_v1 mới không như bản sinh')}

DO $post$
DECLARE n integer; a text; t text; ph text; p jsonb;
BEGIN
  SELECT count(*) INTO n FROM public.auto_outcome_policies WHERE ${ROW_WHERE} AND log_template = ${sqlText(TEXT)};
  IF n <> 2 THEN RAISE EXCEPTION 'V${NUMBER} postflight: % / 2 dòng có câu mới', n; END IF;
${policyCheck(`V${NUMBER} postflight`, TEXT)}
${sameAsBefore('v727_before', `V${NUMBER} postflight`)}
END $post$;

COMMIT;
`

const rollback = `-- Gỡ V${NUMBER}: câu từng lần của Z112 về "${TITLE}" (log_template trống, lấy của dòng theo mã), thân aka_agent_engine_report_v1 về bản
-- sau V725 (md5 ${REPORT_NEW_MD5} → ${REPORT_OLD_MD5}). SINH TỪ scripts/build-v${NUMBER}-sql.cjs. Thay thân hàm: PostgREST nạp lại schema.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

DO $pre$
DECLARE n integer;
BEGIN
  SELECT count(*) INTO n FROM public.auto_outcome_policies WHERE ${ROW_WHERE} AND ${V725_ROW} AND log_template = ${sqlText(TEXT)};
  IF n <> 2 THEN RAISE EXCEPTION 'Gỡ V${NUMBER}: chưa có V${NUMBER} (cần 2 dòng chính sách có câu mới, thấy %)', n; END IF;
END $pre$;

${guard('prereport', REPORT_NEW_MD5, `Thân ${REPORT_SIG} không phải bản V${NUMBER}, dừng`)}

${SNAPSHOT('v727_rollback_before')}

${patchReport('report', [...REPORT_PAIRS].reverse().map(([label, from, to]) => [label, to, from]), REPORT_NEW_MD5, REPORT_OLD_MD5)}

${POLICY_ROLLBACK_SQL}

${guard('postreport', REPORT_OLD_MD5, 'Thân report_v1 sau khi gỡ không về bản sau V725')}

DO $post$
DECLARE n integer; a text; t text; ph text; p jsonb;
BEGIN
${policyCheck(`Gỡ V${NUMBER} postflight`, TITLE)}
${sameAsBefore('v727_rollback_before', `Gỡ V${NUMBER} postflight`)}
END $post$;

COMMIT;
`

if (require.main === module) {
  fs.writeFileSync(path.join(ROOT, 'migrations', `${NAME}.sql`), migration)
  fs.writeFileSync(path.join(ROOT, 'migrations', `${ROLLBACK_NAME}.sql`), rollback)
  console.log(`${NAME}.sql md5 ${md5(migration)}, ${ROLLBACK_NAME}.sql md5 ${md5(rollback)}; report_v1 ${REPORT_OLD_MD5} -> ${REPORT_NEW_MD5}`)
}

module.exports = { NUMBER, NAME, ROLLBACK_NAME, READ, CODE, ACTIONS, THRESHOLD, TEXT, TITLE, BASE_NOTE, SUFFIX, REPORT_SIG, REPORT_OLD_DEF,
  REPORT_NEW_DEF, REPORT_OLD_MD5, REPORT_NEW_MD5, REPORT_PAIRS, POLICY_SQL, POLICY_ROLLBACK_SQL, migration, rollback }
