#!/usr/bin/env node
// Sinh migration V769 + bản gỡ: HTTP 5xx lúc TẢI TỆP LÊN Zalo, khi chưa có yêu cầu gửi tin nào, xử lý như lỗi mạng (NET01) thay vì "không rõ đã gửi" (UNK01).
// Máy chủ tệp (hoặc proxy của tài khoản) trả 500 / 502 / 503 cho yêu cầu tải tệp lên thì người nhận chưa nhận gì. classifyZaloError của lõi coi mọi HTTP
// 5xx của thao tác gửi là "không rõ đã tới" nên data bị đóng, tính một lượt, không gửi lại. Số đo của hàng rào media (signal.media, có từ Desktop / App
// Server / Fly bản 07/12/2026) nói rõ bước nào đã chạy: uploads ≥ 1 và zaloRequestStarted = false nghĩa là mới có yêu cầu tải tệp lên.
// Đo 08 → 12/12/2026: ~110 lượt ở một tổ chức dùng proxy riêng cho từng tài khoản.
// Đổi: chỉ thân aka_agent_engine_report_v1. Trước bước phân loại, kết quả như trên được coi là lỗi trước khi gửi (before_send, bỏ "không rõ đã gửi"), nên
//   luật sẵn có (engine * × before_send) ra err_network_offline: data về hàng đợi, không tính lượt, khoá thao tác 5 phút, 4 lần liền mới dừng.
//   zaloRequestStarted = true, hoặc không có số đo: giữ nguyên UNK01, vì gửi lại có thể trùng.
//   Đã giao một phần (chữ tới rồi, tệp hỏng) vẫn đóng data, không gửi lại, như lỗi mạng ở cùng bước.
// Nguồn: thân report_v1 đang chạy trên production (bản V765) ở fixture bên dưới. Có migration khác thay hàm này trước thì đọc lại fixture rồi sinh lại.
// Chạy: node scripts/build-v769-sql.cjs   Kiểm: CHAT_REPO=<akaAgentChatApi> LC_ALL=C node scripts/campaign-outcome-engine-v769-smoke.cjs
'use strict'
const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')
const ROOT = path.resolve(__dirname, '..')
const md5 = s => crypto.createHash('md5').update(s, 'utf8').digest('hex')

const NUMBER = 769
const NAME = `migration_v${NUMBER}_zalo_upload_http_5xx_not_sent`
const ROLLBACK_NAME = `rollback_v${NUMBER}_zalo_upload_http_5xx_not_sent`
const READ = '12/12/2026'
const FIXTURE = 'scripts/fixtures/engine-v2-upload-5xx-v769/report-v1-live-20261212.sql'
const BASE = 'V765'
const CODE = 'err_network_offline'
const OLD_CODE = 'err_engine_unknown_delivery'
const REPORT_SIG = 'public.aka_agent_engine_report_v1(bigint,uuid,jsonb,boolean,boolean)'
const REPORT_META = require('./build-v759-sql.cjs').REPORT_META
const sqlText = s => `'${s.replace(/'/g, "''")}'`
const count = (text, part) => text.split(part).length - 1
const once = (text, from, to, label) => {
  if (count(text, from) !== 1) throw new Error(`report_v1: chỗ thay "${label}" phải xuất hiện đúng 1 lần (thấy ${count(text, from)})`)
  return text.replace(from, () => to)
}

// ---- report_v1 ----------------------------------------------------------------------------------------------------------------------
const REPORT_OLD_DEF = fs.readFileSync(path.join(ROOT, FIXTURE), 'utf8')
const REPORT_OLD_MD5 = md5(REPORT_OLD_DEF)
if (REPORT_OLD_MD5 !== 'e23b7abdbf4991c257c07077ac1dde03') throw new Error(`fixture khác bản đã đọc ${READ} (md5 ${REPORT_OLD_MD5})`)
const CLASSIFY_FROM = `      ELSE
        SELECT cs.error_code, cs.rule_id, cs.matched_by, cs.is_catch_all INTO v_error_code, v_rule_id, v_matched_by, v_catch_all\n`
const CLASSIFY_TO = `      ELSE
        -- V${NUMBER} (anh chốt ${READ}): HTTP 5xx khi mới có yêu cầu tải tệp lên (số đo hàng rào media: uploads ≥ 1, zaloRequestStarted = false) thì người
        -- nhận chưa nhận gì từ lần gửi tệp đó: lỗi trước khi gửi, không phải "không rõ đã gửi". Đã có yêu cầu gửi tin, hoặc không có số đo, thì giữ nguyên
        -- vì gửi lại có thể trùng. Đã giao một phần thì nhánh giao một phần ở dưới vẫn đóng data.
        IF v_platform = 'zalo' AND v_signal->>'kind' = 'http_status' AND v_signal->>'code' ~ '^5[0-9][0-9]$'
           AND v_signal->'media'->>'zaloRequestStarted' = 'false' AND v_signal->'media'->>'uploads' ~ '^[1-9][0-9]{0,5}$' THEN
          v_phase := 'before_send';
          v_evidence := v_evidence - 'deliveryState';
        END IF;
        SELECT cs.error_code, cs.rule_id, cs.matched_by, cs.is_catch_all INTO v_error_code, v_rule_id, v_matched_by, v_catch_all\n`
const REPORT_PAIRS = [['pha của HTTP 5xx lúc tải tệp lên', CLASSIFY_FROM, CLASSIFY_TO]]
const REPORT_NEW_DEF = REPORT_PAIRS.reduce((text, [label, from, to]) => once(text, from, to, label), REPORT_OLD_DEF)
const REPORT_NEW_MD5 = md5(REPORT_NEW_DEF)
if (once(REPORT_NEW_DEF, CLASSIFY_TO, CLASSIFY_FROM, 'gỡ') !== REPORT_OLD_DEF) throw new Error('bản gỡ không ra đúng thân cũ')

/** DB thử không có danh bạ Zalo: hàm tra nguyên nhân Z114 mà report_v1 (V765) gọi luôn trả "không rõ". Chỉ dùng trong bài kiểm. */
const CAUSE_STUB = `CREATE SCHEMA IF NOT EXISTS private;
CREATE OR REPLACE FUNCTION private.aka_agent_engine_zalo_114_cause(p_account_id bigint, p_action text, p_campaign_action text, p_uid text, p_has_profile boolean)
 RETURNS text LANGUAGE sql STABLE AS $stub$ SELECT NULL::text $stub$`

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
/** Bốn thao tác nhắn tin Zalo có tệp: HTTP 5xx ở pha trước khi gửi phải ra NET01 với đúng cách xử lý đang dùng cho lỗi mạng. */
const ACTIONS = ['zalo_message_stranger', 'zalo_message_friend', 'zalo_message_group']
const ruleCheck = label => `DO $rule$
DECLARE a text; st text; rt text; v_code text; p jsonb;
BEGIN
  FOREACH a IN ARRAY ARRAY[${ACTIONS.map(sqlText).join(', ')}] LOOP
    FOREACH st IN ARRAY ARRAY['500', '502', '503', '504'] LOOP
      SELECT cs.error_code INTO v_code FROM public.aka_agent_engine_classify_signal('zalo', a, 'before_send',
        jsonb_build_object('kind', 'http_status', 'code', st, 'message', 'Request failed with status code ' || st)) cs;
      IF v_code IS DISTINCT FROM '${CODE}' THEN RAISE EXCEPTION '${label}: HTTP % × % trước khi gửi ra % thay vì ${CODE}', st, a, v_code; END IF;
    END LOOP;
    FOREACH rt IN ARRAY ARRAY['desktop', 'fly', 'server'] LOOP
      p := public.aka_agent_engine_resolve_policy('${CODE}', NULL, a, NULL, rt, 'before_send');
      IF p->>'target_effect' IS DISTINCT FROM 'requeue' OR p->>'quota_effect' IS DISTINCT FROM 'no_count' OR p->>'lock_minutes' IS DISTINCT FROM '5'
         OR p->>'target_streak_effect' IS DISTINCT FROM 'increment' OR p->>'streak_threshold' IS DISTINCT FROM '4' OR p->>'campaign_effect' IS DISTINCT FROM 'pause' THEN
        RAISE EXCEPTION '${label}: chính sách NET01 × % (%) khác bản đã đọc ${READ}: %', a, rt, p;
      END IF;
    END LOOP;
  END LOOP;
END $rule$;`

const migration = `-- V${NUMBER} (${READ}): HTTP 5xx lúc tải tệp lên Zalo, khi chưa có yêu cầu gửi tin nào, xử lý như lỗi mạng (NET01). SINH TỪ scripts/build-v${NUMBER}-sql.cjs, không
-- sửa tay. Chạy sau ${BASE}. Trước đây data bị đóng "không rõ đã gửi" (UNK01), tính một lượt và không gửi lại, dù người nhận chưa nhận gì.
--   * aka_agent_engine_report_v1 (md5 ${REPORT_OLD_MD5} → ${REPORT_NEW_MD5}): tín hiệu http_status 5xx có số đo media uploads ≥ 1 và
--     zaloRequestStarted = false được phân loại như lỗi trước khi gửi: data về hàng đợi, không tính lượt, khoá thao tác 5 phút, 4 lần liền mới dừng.
--   * zaloRequestStarted = true hoặc không có số đo: giữ nguyên, vì gửi lại có thể trùng. Đã giao một phần: data vẫn đóng.
--   * Không thêm mã, câu hay dòng chính sách nào.
-- Có hiệu lực ngay ở mọi bản app đã gửi số đo media (từ 07/12/2026), không cần build hay deploy. Gỡ: ${ROLLBACK_NAME}.sql.
-- Thay thân hàm (CREATE OR REPLACE) nên PostgREST nạp lại schema: apply ngoài giờ làm việc.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

${ledgerGuard}

${guard('prereport', REPORT_OLD_MD5, `Thân ${REPORT_SIG} khác bản ${BASE}, dừng`)}

${ruleCheck(`V${NUMBER}`)}

${patchReport(REPORT_PAIRS.map(([, from, to]) => [from, to]), REPORT_OLD_MD5, REPORT_NEW_MD5)}

${guard('postreport', REPORT_NEW_MD5, 'Thân report_v1 mới không như bản sinh')}

COMMIT;
`

const rollback = `-- Gỡ V${NUMBER}: thân aka_agent_engine_report_v1 về bản ${BASE} (md5 ${REPORT_NEW_MD5} → ${REPORT_OLD_MD5}). SINH TỪ scripts/build-v${NUMBER}-sql.cjs.
-- Thay thân hàm: PostgREST nạp lại schema, chạy ngoài giờ làm việc.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

${guard('prereport', REPORT_NEW_MD5, `Thân ${REPORT_SIG} không phải bản V${NUMBER}, dừng`)}

${patchReport(REPORT_PAIRS.map(([, from, to]) => [to, from]), REPORT_NEW_MD5, REPORT_OLD_MD5)}

${guard('postreport', REPORT_OLD_MD5, `Thân report_v1 sau khi gỡ không về bản ${BASE}`)}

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

module.exports = { NUMBER, NAME, ROLLBACK_NAME, READ, BASE, CODE, OLD_CODE, ACTIONS, REPORT_SIG, REPORT_META, REPORT_OLD_DEF, REPORT_NEW_DEF, REPORT_OLD_MD5,
  REPORT_NEW_MD5, REPORT_PAIRS, CAUSE_STUB, migration, rollback }
