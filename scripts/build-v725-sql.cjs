#!/usr/bin/env node
// Sinh migration V725 + bản gỡ: Zalo 112 khi nhắn người lạ / bạn bè không còn dừng chiến dịch ở lần đầu (anh: "ok làm bản sửa đi", 05/12/2026).
//
// Vì sao: từ V509 (12/11/2026) mọi lỗi 112 "Lỗi không xác định" khi nhắn người lạ / bạn bè được coi là "Nội dung quá dài" (Z112) và tạm dừng chiến
// dịch ngay lần đầu, vì đo 12/11 có 741 / 743 lượt 112 / 118 là chữ dài hơn 2.000 ký tự. Chiều 04/12/2026 Zalo trả 112 hàng loạt trong ba đợt
// ~40 giây (14:00:53–14:00:55, 14:24:30–14:25:11, 14:36:05–14:36:32 VN): 76 lượt, 73 chiến dịch, 56 tổ chức, cả Desktop, Fly lẫn VPS, nội dung
// chỉ vài trăm ký tự (có chiến dịch không có chữ), ngoài các đợt đó vẫn gửi được ~400–500 tin / 4 phút. Cả 73 chiến dịch bị dừng với câu "Nội dung
// quá dài, vui lòng rút ngắn nội dung chiến dịch…".
//
// Sửa (chỉ engine v2; bộ chạy cũ không có mã này):
//   1. Hai dòng chính sách Z112 × nhắn người lạ / nhắn bạn bè (source v509): bỏ qua data đó (data hoàn thành, ghi lịch sử "thất bại" theo dòng
//      theo mã, không tính lượt, không thử lại; anh: "ít bị thì gặp thì bỏ qua", 05/12), cộng chuỗi data lỗi, ngưỡng 4, lượt chạy tiếp người sau
//      (trước: data về hàng đợi, không ghi lịch sử, dừng chiến dịch ngay). Giữ: bỏ bước còn lại (kết bạn, đổi tên), tạm dừng chiến dịch khi đủ
//      ngưỡng (chữ dài thật thì data nào cũng 112: dừng sau 4 data thay vì bỏ qua cả danh sách).
//   2. aka_agent_engine_report_v1, nhánh giao một phần (album ảnh đã tới rồi chữ bị từ chối): lỗi nhóm content_config áp hiệu ứng chiến dịch ngay, bỏ
//      ngưỡng. Không có chỗ này thì bước 1 làm chiến dịch chữ dài thật kèm từ 2 ảnh gửi ảnh không kèm chữ cho cả danh sách mà không bao giờ dừng
//      (nhánh này đặt không cộng chuỗi). Hôm nay không mã content_config nào có ngưỡng, nên chỉ Z112 đổi.
//   3. aka_agent_engine_report_v1, câu dừng khi đủ ngưỡng: Z112 nối câu bước tiếp theo đã có (auto_error.customer_help của V509), như mã Facebook /
//      NET02, để câu dừng vẫn có lời dặn rút ngắn như câu dừng ngay trước đây.
// Hàm thay bằng CREATE OR REPLACE nên PostgREST nạp lại schema: apply ngoài giờ làm việc.
// Nguồn: thân report_v1 sau V698 (build-v698-sql.cjs; md5 trùng production đọc 05/12/2026).
// Chạy: node scripts/build-v725-sql.cjs   Kiểm: CHAT_REPO=<akaAgentChatApi> LC_ALL=C node scripts/campaign-outcome-engine-v725-smoke.cjs
'use strict'
const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')
const ROOT = path.resolve(__dirname, '..')
const md5 = s => crypto.createHash('md5').update(s, 'utf8').digest('hex')
const V698 = require('./build-v698-sql.cjs')
const V687 = require('./build-v687-sql.cjs')

const NUMBER = 725
const NAME = `migration_v${NUMBER}_zalo_112_pause_after_streak`
const ROLLBACK_NAME = `rollback_v${NUMBER}_zalo_112_pause_after_streak`
const READ = '05/12/2026'
const CODE = 'err_engine_zalo_112_message_too_long'
const ACTIONS = ['zalo_message_stranger', 'zalo_message_friend']
const THRESHOLD = 4
const SUFFIX = ` [V${NUMBER}] 112 lẻ (Zalo trả hàng loạt 04/12/2026) không dừng chiến dịch: bỏ qua data đó (ghi thất bại, không tính lượt), ${THRESHOLD} data liền mới tạm dừng.`
const sqlText = s => `'${s.replace(/'/g, "''")}'`
const sqlArr = a => `ARRAY[${a.map(sqlText).join(', ')}]`
const count = (text, part) => text.split(part).length - 1
const once = (text, from, to, label) => {
  if (count(text, from) !== 1) throw new Error(`report_v1: chỗ thay "${label}" phải xuất hiện đúng 1 lần (thấy ${count(text, from)})`)
  return text.replace(from, () => to)
}

// ---- report_v1 ----------------------------------------------------------------------------------------------------------------------
const REPORT_SIG = V698.REPORT_SIG
const REPORT_META = V687.REPORT_META
const REPORT_OLD_DEF = V698.REPORT_NEW_DEF
const REPORT_OLD_MD5 = V698.REPORT_NEW_MD5
const REPORT_PAIRS = [
  ['giao một phần: lỗi nội dung áp ngay',
    `          'campaign_effect', CASE WHEN v_signal->>'code' IS DISTINCT FROM 'campaign_media_timeout' AND (v_policy->>'streak_threshold') IS NOT NULL
                                  THEN 'none' ELSE v_policy->>'campaign_effect' END,
          'target_effect', 'complete');`,
    `          -- V${NUMBER}: lỗi do nội dung (content_config, ví dụ Z112: album ảnh đã tới rồi Zalo từ chối chữ) thì áp ngay, bỏ ngưỡng: data nào
          -- cũng lỗi như nhau, chạy tiếp thì người nhận nào cũng chỉ nhận được ảnh.
          'campaign_effect', CASE WHEN v_signal->>'code' IS DISTINCT FROM 'campaign_media_timeout' AND (v_policy->>'streak_threshold') IS NOT NULL
                                       AND v_policy->>'error_class' IS DISTINCT FROM 'content_config'
                                  THEN 'none' ELSE v_policy->>'campaign_effect' END,
          'streak_threshold', CASE WHEN v_signal->>'code' IS DISTINCT FROM 'campaign_media_timeout' AND v_policy->>'error_class' = 'content_config'
                                   THEN NULL ELSE v_policy->'streak_threshold' END,
          'target_effect', 'complete');`],
  ['câu dừng đủ ngưỡng: Z112 nối câu bước tiếp theo',
    `        -- V659: NET02 (proxy của tài khoản, Facebook lẫn Zalo) cũng nối câu bước tiếp theo (anh chốt 26/11).
        || coalesce('. ' || nullif(btrim((SELECT e.customer_help FROM public.auto_error e
                                          WHERE e.error_code = v_last_error_code
                                            AND (e.public_code LIKE 'FB%' OR e.error_code = 'err_proxy_failed'))), ''), ''));`,
    `        -- V659: NET02 (proxy của tài khoản, Facebook lẫn Zalo) cũng nối câu bước tiếp theo (anh chốt 26/11).
        -- V${NUMBER}: Z112 (Zalo từ chối chữ khi nhắn người lạ / bạn bè, dừng sau ${THRESHOLD} data liền) cũng nối, như câu dừng ngay trước V${NUMBER}.
        || coalesce('. ' || nullif(btrim((SELECT e.customer_help FROM public.auto_error e
                                          WHERE e.error_code = v_last_error_code
                                            AND (e.public_code LIKE 'FB%' OR e.error_code IN ('err_proxy_failed', '${CODE}')))), ''), ''));`]
]
const REPORT_NEW_DEF = REPORT_PAIRS.reduce((text, [label, from, to]) => once(text, from, to, label), REPORT_OLD_DEF)
const REPORT_NEW_MD5 = md5(REPORT_NEW_DEF)
for (const [label, , to] of REPORT_PAIRS) if (count(REPORT_NEW_DEF, to) !== 1) throw new Error(`bản gỡ không thay lại được đúng một chỗ: ${label}`)
if (REPORT_PAIRS.reduce((text, [, from, to]) => text.replace(to, () => from), REPORT_NEW_DEF) !== REPORT_OLD_DEF) throw new Error('bản gỡ không ra đúng thân cũ')

// ---- chính sách ---------------------------------------------------------------------------------------------------------------------
const ROW_WHERE = `error_code = '${CODE}' AND action_code = ANY (${sqlArr(ACTIONS)}) AND status_id IS NULL AND error_class IS NULL
   AND campaign_action_id IS NULL AND runtime_target IS NULL AND is_active AND NOT is_delete`
const BASE_WHERE = `error_code = '${CODE}' AND action_code IS NULL AND status_id IS NULL AND error_class IS NULL
   AND campaign_action_id IS NULL AND runtime_target IS NULL AND is_active AND NOT is_delete`
/** Dòng V509 đang chạy: kiểm đúng giá trị trước khi đổi. */
const V509_ROW = `target_streak_effect = 'ignore' AND streak_threshold IS NULL AND run_effect = 'stop_campaign' AND target_effect = 'requeue'
     AND quota_effect = 'no_count' AND remaining_steps = 'skip' AND detail_mode = 'suppress' AND campaign_effect IS NULL AND source = 'v509'`
const V725_ROW = `target_streak_effect = 'increment' AND streak_threshold = ${THRESHOLD} AND run_effect = 'continue' AND target_effect = 'complete'
     AND quota_effect = 'no_count' AND remaining_steps = 'skip' AND detail_mode = 'write' AND campaign_effect IS NULL AND source = 'v509'`
const POLICY_SQL = `UPDATE public.auto_outcome_policies
   SET target_streak_effect = 'increment', streak_threshold = ${THRESHOLD}, run_effect = 'continue', target_effect = 'complete', detail_mode = 'write',
       description = description || ${sqlText(SUFFIX)}
 WHERE ${ROW_WHERE} AND ${V509_ROW};`
const POLICY_ROLLBACK_SQL = `UPDATE public.auto_outcome_policies
   SET target_streak_effect = 'ignore', streak_threshold = NULL, run_effect = 'stop_campaign', target_effect = 'requeue', detail_mode = 'suppress',
       description = replace(description, ${sqlText(SUFFIX)}, '')
 WHERE ${ROW_WHERE} AND ${V725_ROW};`

// ---- khối SQL dùng chung ------------------------------------------------------------------------------------------------------------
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
/** Chính sách đã gộp của mọi mã × mọi thao tác Zalo × nơi chạy × pha, trước / sau; chỉ hai cặp Z112 × nhắn người lạ / bạn bè được đổi.
 *  Chỉ thao tác Zalo (dòng chính sách đổi chỉ là Zalo) để giao dịch ngắn: đo trên bản sao 26/11 cả 28 thao tác mất ~18 giây. */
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
  SELECT count(*) INTO n FROM public.aka_agent_engine_policy_lint l
   WHERE NOT EXISTS (SELECT 1 FROM ${name}_lint b WHERE b.issue IS NOT DISTINCT FROM l.issue AND b.subject IS NOT DISTINCT FROM l.subject);
  IF n > 0 THEN RAISE EXCEPTION '${label}: % dòng lint mới', n; END IF;`
/** Chính sách đã gộp của Z112 × nhắn người lạ / bạn bè ở mọi nơi chạy và pha. */
const policyCheck = (label, expect) => `  FOREACH a IN ARRAY ${sqlArr(ACTIONS)} LOOP
    FOREACH t IN ARRAY ARRAY['desktop', 'fly', 'server'] LOOP
      FOREACH ph IN ARRAY ARRAY['before_send', 'in_flight', 'after_send'] LOOP
        p := public.aka_agent_engine_resolve_policy('${CODE}', NULL, a, NULL, t, ph);
        IF ${Object.entries(expect).map(([k, v]) => `p->>'${k}' IS DISTINCT FROM ${v === null ? 'NULL' : sqlText(String(v))}`).join('\n           OR ')} THEN
          RAISE EXCEPTION '${label}: chính sách Z112 × % (%, %) chưa đúng: %', a, t, ph, p;
        END IF;
      END LOOP;
    END LOOP;
  END LOOP;`
const SAME = { campaign_effect: 'pause', quota_effect: 'no_count', remaining_steps: 'skip', error_class: 'content_config' }
const NEW_POLICY = { ...SAME, target_streak_effect: 'increment', streak_threshold: THRESHOLD, run_effect: 'continue', target_effect: 'complete', detail_mode: 'write' }
const OLD_POLICY = { ...SAME, target_streak_effect: 'ignore', streak_threshold: null, run_effect: 'stop_campaign', target_effect: 'requeue', detail_mode: 'suppress' }

const migration = `-- V${NUMBER} (${READ}): Zalo 112 khi nhắn người lạ / bạn bè không dừng chiến dịch ở lần đầu (anh: "ok làm bản sửa đi").
-- SINH TỪ scripts/build-v${NUMBER}-sql.cjs, không sửa tay.
--
-- Chiều 04/12/2026 Zalo trả 112 "Lỗi không xác định" hàng loạt trong ba đợt ~40 giây (76 lượt, 73 chiến dịch, 56 tổ chức, cả Desktop / Fly / VPS,
-- nội dung chỉ vài trăm ký tự); chính sách V509 coi mọi 112 là "Nội dung quá dài" và dừng chiến dịch ngay nên cả 73 chiến dịch bị dừng.
--   * Hai dòng chính sách Z112 × zalo_message_stranger / zalo_message_friend: bỏ qua data đó (data hoàn thành, ghi "thất bại", không tính lượt,
--     không thử lại), cộng chuỗi data lỗi, ngưỡng ${THRESHOLD}, lượt chạy tiếp (trước: data về hàng đợi, không ghi lịch sử, dừng ngay).
--     Giữ: bỏ bước còn lại, tạm dừng chiến dịch khi đủ ngưỡng.
--   * aka_agent_engine_report_v1 (md5 ${REPORT_OLD_MD5} → ${REPORT_NEW_MD5}): giao một phần (album đã tới rồi chữ bị từ chối) mà lỗi
--     thuộc nhóm content_config thì vẫn dừng chiến dịch ngay, bỏ ngưỡng; câu dừng đủ ngưỡng của Z112 nối câu bước tiếp theo (customer_help V509).
-- Thay thân hàm (CREATE OR REPLACE) nên PostgREST nạp lại schema: apply ngoài giờ làm việc. Bộ chạy cũ không có mã này nên không đổi.
-- Gỡ: ${ROLLBACK_NAME}.sql.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

${ledgerGuard}

DO $pre$
DECLARE n integer;
BEGIN
  SELECT count(*) INTO n FROM public.auto_outcome_policies WHERE ${ROW_WHERE};
  IF n <> 2 THEN RAISE EXCEPTION 'V${NUMBER}: cần đúng 2 dòng chính sách Z112 × nhắn người lạ / bạn bè (thấy %)', n; END IF;
  SELECT count(*) INTO n FROM public.auto_outcome_policies WHERE ${ROW_WHERE} AND ${V509_ROW};
  IF n <> 2 THEN RAISE EXCEPTION 'V${NUMBER}: dòng chính sách Z112 × nhắn người lạ / bạn bè khác bản V509, không tự đổi'; END IF;
  SELECT count(*) INTO n FROM public.auto_outcome_policies WHERE ${BASE_WHERE} AND campaign_effect = 'pause' AND source = 'v509'
     AND detail_mode = 'write' AND detail_status_id = (SELECT s.id FROM public.auto_status s WHERE s.code = 'campaign_detail_failed'
                                                        AND s.component_type = 'campaign_detail' ORDER BY s.id LIMIT 1);
  IF n <> 1 THEN RAISE EXCEPTION 'V${NUMBER}: dòng chính sách theo mã của Z112 (tạm dừng chiến dịch, ghi "thất bại") khác bản V509'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_error WHERE error_code = '${CODE}' AND error_class = 'content_config' AND public_code = 'Z112'
                   AND is_active AND NOT is_delete AND nullif(btrim(customer_help), '') IS NOT NULL) THEN
    RAISE EXCEPTION 'V${NUMBER}: mã ${CODE} khác bản V509 (nhóm content_config, Z112, có câu bước tiếp theo)';
  END IF;
END $pre$;

${guard('prereport', REPORT_OLD_MD5, `Thân ${REPORT_SIG} khác bản đã đọc ${READ}, dừng`)}

${SNAPSHOT('v725_before')}

${patchReport('report', REPORT_PAIRS, REPORT_OLD_MD5, REPORT_NEW_MD5)}

${POLICY_SQL}

${guard('postreport', REPORT_NEW_MD5, 'Thân report_v1 mới không như bản sinh')}

DO $post$
DECLARE n integer; a text; t text; ph text; p jsonb;
BEGIN
${policyCheck(`V${NUMBER} postflight`, NEW_POLICY)}
${sameAsBefore('v725_before', `V${NUMBER} postflight`)}
END $post$;

COMMIT;
`

const rollback = `-- Gỡ V${NUMBER}: chính sách Z112 × nhắn người lạ / bạn bè về bản V509 (dừng chiến dịch ngay), thân aka_agent_engine_report_v1 về bản sau V698
-- (md5 ${REPORT_NEW_MD5} → ${REPORT_OLD_MD5}). SINH TỪ scripts/build-v${NUMBER}-sql.cjs. Thay thân hàm: chạy ngoài giờ làm việc.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

DO $pre$
DECLARE n integer;
BEGIN
  SELECT count(*) INTO n FROM public.auto_outcome_policies WHERE ${ROW_WHERE} AND ${V725_ROW};
  IF n <> 2 THEN RAISE EXCEPTION 'Gỡ V${NUMBER}: chưa có V${NUMBER} (cần 2 dòng chính sách bản V${NUMBER}, thấy %)', n; END IF;
END $pre$;

${guard('prereport', REPORT_NEW_MD5, `Thân ${REPORT_SIG} không phải bản V${NUMBER}, dừng`)}

${SNAPSHOT('v725_rollback_before')}

${patchReport('report', REPORT_PAIRS.map(([label, from, to]) => [label, to, from]).reverse(), REPORT_NEW_MD5, REPORT_OLD_MD5)}

${POLICY_ROLLBACK_SQL}

${guard('postreport', REPORT_OLD_MD5, 'Thân report_v1 sau khi gỡ không về bản sau V698')}

DO $post$
DECLARE n integer; a text; t text; ph text; p jsonb;
BEGIN
${policyCheck(`Gỡ V${NUMBER} postflight`, OLD_POLICY)}
${sameAsBefore('v725_rollback_before', `Gỡ V${NUMBER} postflight`)}
END $post$;

COMMIT;
`

if (require.main === module) {
  fs.writeFileSync(path.join(ROOT, 'migrations', `${NAME}.sql`), migration)
  fs.writeFileSync(path.join(ROOT, 'migrations', `${ROLLBACK_NAME}.sql`), rollback)
  console.log(`${NAME}.sql md5 ${md5(migration)}, ${ROLLBACK_NAME}.sql md5 ${md5(rollback)}; report_v1 ${REPORT_OLD_MD5} -> ${REPORT_NEW_MD5}`)
}

module.exports = { NUMBER, NAME, ROLLBACK_NAME, READ, CODE, ACTIONS, THRESHOLD, SUFFIX, REPORT_SIG, REPORT_OLD_DEF, REPORT_NEW_DEF, REPORT_OLD_MD5,
  REPORT_NEW_MD5, REPORT_PAIRS, POLICY_SQL, POLICY_ROLLBACK_SQL, NEW_POLICY, OLD_POLICY, migration, rollback }
