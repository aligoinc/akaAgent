#!/usr/bin/env node
// Sinh migration V754 + bản gỡ: "Nhắn tin theo SĐT" không gửi cho người tài khoản đã chặn, tầng 2 (sau khi tra số; phương án
// docs/ZALO_BLOCKED_BY_ACCOUNT_PHONE_PLAN.md mục 3.2, anh chốt 10/12/2026 "Theo đề xuất" rồi "làm tầng 2 luôn đi").
//  - RPC mới public.aka_agent_engine_blocked_people_v1(target_run, lease): danh sách Zalo ID / Global ID tài khoản gửi (cùng các tài khoản
//    cùng nick, cộng bảng Chat) đang chặn, xác thực bằng lease engine như V504. Lõi đọc một lần mỗi lượt rồi so trên máy sau bước Tìm SĐT.
//    Có bật hay không do DB quyết (private.aka_agent_blocked_phone_on của V753: loại SĐT, có nhắn tin, ô đang tích, công tắc
//    campaign.skip_blocked_by_account không tắt, tài khoản có người bị chặn).
//  - Mã EXC07 err_engine_blocked_by_account (tên cho khách anh duyệt 10/12/2026), chính sách chép nguyên từ EXC01 err_engine_send_excluded
//    (data "tạm dừng" kèm câu, không ghi lịch sử, không tính lượt, không cộng chuỗi, không nghỉ, chạy data kế), luật tín hiệu engine
//    'blocked_by_account'.
// Cần V753 (hàm private.aka_agent_blocked_phone_on). Tạo hàm làm PostgREST nạp lại schema: apply ngoài giờ làm việc.
// Chưa có V754 thì lõi mới đọc danh sách lỗi (thiếu hàm) và gửi như cũ; tín hiệu blocked_by_account chỉ phát khi đọc được danh sách.
// Chạy: node scripts/build-v754-sql.cjs   Kiểm: scripts/zalo-blocked-phone/v754-smoke.cjs
'use strict'
const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')
const ROOT = path.resolve(__dirname, '..')
const md5 = s => crypto.createHash('md5').update(s).digest('hex')

const NUMBER = 754
const NAME = 'migration_v754_zalo_blocked_phone_after_lookup'
const ROLLBACK_NAME = 'rollback_v754_zalo_blocked_phone_after_lookup'
const SOURCE = 'v754'
const BASE = 'err_engine_send_excluded'
const SIGNAL = 'blocked_by_account'
const RPC_SIG = 'public.aka_agent_engine_blocked_people_v1(bigint,uuid)'
const CODE = {
  code: 'err_engine_blocked_by_account', publicCode: 'EXC07', name: 'Người nhận đã bị tài khoản chặn',
  // Câu cho khách: anh duyệt 10/12/2026 (mục 8 của phương án); không có câu bước tiếp theo.
  title: 'Bỏ qua vì tài khoản đã chặn người này',
  help: null,
  desc: `V${NUMBER} (engine v2): Nhắn tin theo SĐT, sau bước Tìm SĐT người nhận là người tài khoản gửi đã chặn; data tạm dừng, không gửi.`
}
/** Lõi đặt câu này vào tín hiệu; chính sách chép từ EXC01 ghi '{message}' vào ghi chú data (câu anh duyệt 07/12/2026, như V729 / V753). */
const NOTE = 'Không gửi vì tài khoản đã chặn người này.'
/** Mỗi danh sách trả tối đa bấy nhiêu (đo 10/12/2026: một tài khoản chặn nhiều nhất vài chục người). */
const MAX_PEOPLE = 5000

const sqlText = s => (s === null ? 'NULL' : `'${String(s).replace(/'/g, "''")}'`)
const COLS = `error_code, error_class, status_id, action_code, campaign_action_id, runtime_target, detail_mode, detail_status_id, sub_status_id,
  log_template, campaign_note_template, quota_effect, target_streak_effect, streak_threshold, target_effect, requeue_after_minutes, remaining_steps,
  lock_action_codes, lock_mode, lock_minutes, lock_days, lock_time, run_effect, pace_mode, pace_seconds, campaign_effect, campaign_hold_minutes,
  account_effect, login_effect, description, source`
const BASE_ROWS = `p.error_code = '${BASE}' AND p.status_id IS NULL AND p.error_class IS NULL AND p.campaign_action_id IS NULL
     AND p.runtime_target IS NULL AND p.is_active AND NOT p.is_delete`
const ACTIONS = `(SELECT code FROM public.auto_account_actions WHERE flatform_type = 'zalo')`
const POLICY_KEYS = `'revisions' - 'policy_ids'`

const RPC = `CREATE FUNCTION public.aka_agent_engine_blocked_people_v1(p_target_run_id bigint, p_lease_token uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' SET statement_timeout = '15s' AS $f$
-- V${NUMBER}: người tài khoản gửi đã chặn, cho bước kiểm sau Tìm SĐT của lõi engine v2 ("Nhắn tin theo SĐT"). Lõi đọc một lần mỗi lượt và
-- so Zalo ID / Global ID của người vừa tra được với hai danh sách này. Người bị chặn như V729 / V753: zalo_users.is_blocked = 1 của tài khoản
-- gửi và các tài khoản cùng nick (Global ID chỉ lấy khi tin được, V668), cộng chat_zalo_account_user.is_blocked của nick đó trong tổ chức.
-- enabled = false (loại khác, không nhắn tin, bỏ tích, công tắc tắt, tài khoản không chặn ai) thì không trả danh sách, lõi không kiểm.
DECLARE
  v_now timestamptz := clock_timestamp();
  r public.auto_engine_target_runs%ROWTYPE;
  c public.auto_campaigns%ROWTYPE;
  v_nick bigint[];
  v_uids jsonb;
  v_gids jsonb;
BEGIN
  IF p_target_run_id IS NULL OR p_lease_token IS NULL THEN RETURN jsonb_build_object('ok', false, 'reason', 'invalid_request'); END IF;
  -- Xác thực bằng lease engine (như V504 aka_agent_engine_send_exclusion_v1): lượt data còn mở, lease còn hạn, đúng nhân viên với Desktop.
  SELECT * INTO r FROM public.auto_engine_target_runs WHERE id = p_target_run_id;
  IF NOT FOUND OR r.completed_at IS NOT NULL THEN RETURN jsonb_build_object('ok', false, 'reason', 'run_closed'); END IF;
  IF r.lease_token IS DISTINCT FROM p_lease_token OR NOT EXISTS (
       SELECT 1 FROM public.auto_engine_leases l WHERE l.account_id = r.account_id AND l.lease_token = p_lease_token AND l.expires_at > v_now) THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'ownership_lost');
  END IF;
  SELECT * INTO c FROM public.auto_campaigns WHERE id = r.campaign_id AND NOT coalesce(is_delete, false);
  IF NOT FOUND OR NOT public.aka_agent_engine_scope_ok(c.staff_id) THEN RETURN jsonb_build_object('ok', false, 'reason', 'ownership_lost'); END IF;
  IF NOT coalesce(private.aka_agent_blocked_phone_on(c, r.account_id), false) THEN
    RETURN jsonb_build_object('ok', true, 'enabled', false, 'uids', '[]'::jsonb, 'globalIds', '[]'::jsonb);
  END IF;
  v_nick := private.aka_agent_zalo_same_nick_accounts(r.account_id);
  WITH people AS (
    SELECT private.aka_agent_uid_guard_norm(z.zalo_uid) AS uid,
           CASE WHEN private.aka_agent_zalo_user_gid_trusted(z.raw_payload, z.global_id) THEN NULLIF(btrim(coalesce(z.global_id, '')), '') END AS gid
      FROM public.zalo_users z
     WHERE z.account_id = ANY (v_nick) AND z.is_blocked = 1
    UNION ALL
    SELECT private.aka_agent_uid_guard_norm(u.zalo_id), NULLIF(btrim(coalesce(u.global_id, '')), '')
      FROM public.chat_zalo_account_organization ao
      JOIN public.chat_zalo_account_user u ON u.chat_zalo_account_id = ao.chat_zalo_account_id AND u.is_blocked = true
     WHERE ao.auto_account_id = ANY (v_nick) AND ao.organization_id = c.organization_id
  )
  SELECT coalesce((SELECT jsonb_agg(x.uid ORDER BY x.uid) FROM (SELECT DISTINCT p.uid FROM people p WHERE p.uid IS NOT NULL LIMIT ${MAX_PEOPLE}) x), '[]'::jsonb),
         coalesce((SELECT jsonb_agg(x.gid ORDER BY x.gid) FROM (SELECT DISTINCT p.gid FROM people p WHERE p.gid IS NOT NULL LIMIT ${MAX_PEOPLE}) x), '[]'::jsonb)
    INTO v_uids, v_gids;
  RETURN jsonb_build_object('ok', true, 'enabled', true, 'uids', v_uids, 'globalIds', v_gids);
END;
$f$`

const migration = `-- V${NUMBER} (10/12/2026): Nhắn tin theo SĐT không gửi cho người tài khoản đã chặn, tầng 2 (sau bước Tìm SĐT của lõi engine v2).
-- Phương án: docs/ZALO_BLOCKED_BY_ACCOUNT_PHONE_PLAN.md mục 3.2. Sinh bằng: node scripts/build-v${NUMBER}-sql.cjs (không sửa tay).
--   * Hàm mới ${RPC_SIG}: danh sách người tài khoản gửi đã chặn, xác thực bằng lease engine; cần V753.
--   * Mã ${CODE.publicCode} ${CODE.code} "${CODE.title}", chính sách chép nguyên từ EXC01 ${BASE}, luật tín hiệu engine '${SIGNAL}'.
-- Không thay hàm nào. Tạo hàm làm PostgREST nạp lại schema: apply ngoài giờ làm việc. Kiểm: scripts/zalo-blocked-phone/v754-smoke.cjs
-- Gỡ: migrations/${ROLLBACK_NAME}.sql
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';
DO $pre$
DECLARE n integer; v_fn text;
BEGIN
  -- Hai IF lồng: một biểu thức AND vẫn phân tích bảng sổ cả khi to_regclass trả NULL (DB không có sổ).
  IF to_regclass('supabase_migrations.schema_migrations') IS NOT NULL THEN
    IF EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE name LIKE 'migration\\_v${NUMBER}\\_%') THEN
      RAISE EXCEPTION 'V${NUMBER} đã có trong sổ migration, không chạy lại';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE name = 'migration_v753_zalo_blocked_phone_precheck') THEN
      RAISE EXCEPTION 'V${NUMBER} cần V753 (apply V753 trước)';
    END IF;
  END IF;
  FOREACH v_fn IN ARRAY ARRAY['private.aka_agent_blocked_phone_on(public.auto_campaigns,bigint)', 'private.aka_agent_zalo_same_nick_accounts(bigint)',
    'private.aka_agent_uid_guard_norm(text)', 'private.aka_agent_zalo_user_gid_trusted(jsonb,text)', 'public.aka_agent_engine_scope_ok(bigint)',
    'public.aka_agent_engine_classify_signal(text,text,text,jsonb)'] LOOP
    IF to_regprocedure(v_fn) IS NULL THEN RAISE EXCEPTION 'V${NUMBER}: thiếu hàm %', v_fn; END IF;
  END LOOP;
  IF to_regprocedure('${RPC_SIG}') IS NOT NULL THEN RAISE EXCEPTION 'V${NUMBER}: hàm danh sách người bị chặn đã có'; END IF;
  IF EXISTS (SELECT 1 FROM public.auto_error WHERE (error_code = '${CODE.code}' OR public_code = '${CODE.publicCode}') AND NOT is_delete) THEN
    RAISE EXCEPTION 'Đã có mã ${CODE.code} / ${CODE.publicCode}, dừng';
  END IF;
  IF EXISTS (SELECT 1 FROM public.auto_outcome_policies WHERE error_code = '${CODE.code}' AND NOT is_delete)
     OR EXISTS (SELECT 1 FROM public.auto_outcome_signal_rules WHERE signal_kind = 'engine' AND pattern = '${SIGNAL}') THEN
    RAISE EXCEPTION 'Đã có chính sách hoặc luật cho mã mới, dừng';
  END IF;
  SELECT count(*) INTO n FROM public.auto_outcome_policies p WHERE ${BASE_ROWS};
  IF n < 1 THEN RAISE EXCEPTION 'Không thấy dòng chính sách của ${BASE} để chép'; END IF;
END $pre$;

CREATE TEMP TABLE v${NUMBER}_lint ON COMMIT DROP AS SELECT issue, subject FROM public.aka_agent_engine_policy_lint;

INSERT INTO public.auto_error (error_type, error_code, error_name, error_desc, noti_running_process, noti_campaign,
  disable_action_codes, counts_toward_limit, counts_toward_bad_target, disable_action_mode, zalo_error_codes, zalo_action_codes,
  is_active, is_delete, public_code, error_class, customer_title, customer_help)
VALUES ('engine v2', '${CODE.code}', ${sqlText(CODE.name)}, ${sqlText(CODE.desc)}, NULL, NULL, '{}', false, false, 'fixed_minutes', '{}', '{}',
  true, false, '${CODE.publicCode}', (SELECT error_class FROM public.auto_error WHERE error_code = '${BASE}'), ${sqlText(CODE.title)}, ${sqlText(CODE.help)})
ON CONFLICT (error_code) DO UPDATE SET is_active = true, is_delete = false, public_code = EXCLUDED.public_code, error_class = EXCLUDED.error_class,
  error_name = EXCLUDED.error_name, error_desc = EXCLUDED.error_desc, customer_title = EXCLUDED.customer_title, customer_help = EXCLUDED.customer_help
  WHERE public.auto_error.error_type = 'engine v2';

INSERT INTO public.auto_outcome_policies (${COLS})
SELECT '${CODE.code}', p.error_class, p.status_id, p.action_code, p.campaign_action_id, p.runtime_target, p.detail_mode, p.detail_status_id, p.sub_status_id,
       p.log_template, p.campaign_note_template, p.quota_effect, p.target_streak_effect, p.streak_threshold, p.target_effect, p.requeue_after_minutes,
       p.remaining_steps, p.lock_action_codes, p.lock_mode, p.lock_minutes, p.lock_days, p.lock_time, p.run_effect, p.pace_mode, p.pace_seconds,
       p.campaign_effect, p.campaign_hold_minutes, p.account_effect, p.login_effect,
       '[V${NUMBER}] Chép nguyên từ ${BASE} (id ' || p.id || '): người nhận đã bị tài khoản gửi chặn (Nhắn tin theo SĐT, sau Tìm SĐT). Data tạm dừng kèm câu, không gửi.', '${SOURCE}'
  FROM public.auto_outcome_policies p WHERE ${BASE_ROWS};

INSERT INTO public.auto_outcome_signal_rules (platform, action_code, phase, signal_kind, pattern, priority, error_code, source, note) VALUES
  ('zalo', NULL, NULL, 'engine', '${SIGNAL}', 10, '${CODE.code}', '${SOURCE}',
   '[V${NUMBER}] Lõi: Nhắn tin theo SĐT, người vừa tra được là người tài khoản gửi đã chặn (danh sách từ aka_agent_engine_blocked_people_v1).');

${RPC};
REVOKE ALL ON FUNCTION ${RPC_SIG} FROM PUBLIC;
DO $grant$
DECLARE v_role text;
BEGIN
  FOREACH v_role IN ARRAY ARRAY['anon', 'authenticated'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = v_role) THEN EXECUTE format('REVOKE ALL ON FUNCTION ${RPC_SIG} FROM %I', v_role); END IF;
  END LOOP;
  FOREACH v_role IN ARRAY ARRAY['service_role', 'aka_agent_chat_api', 'aka_agent_desktop'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = v_role) THEN EXECUTE format('GRANT EXECUTE ON FUNCTION ${RPC_SIG} TO %I', v_role); END IF;
  END LOOP;
END $grant$;

DO $post$
DECLARE n integer;
BEGIN
  SELECT count(*) INTO n FROM ${ACTIONS} a(code), (VALUES ('before_send'), ('in_flight'), ('after_send')) ph(p)
   WHERE (SELECT cs.error_code FROM public.aka_agent_engine_classify_signal('zalo', a.code, ph.p, '{"kind": "engine", "code": "${SIGNAL}"}'::jsonb) cs)
         IS DISTINCT FROM '${CODE.code}';
  IF n > 0 THEN RAISE EXCEPTION 'Tín hiệu ${SIGNAL}: % cặp (thao tác, pha) không ra ${CODE.code}', n; END IF;
  SELECT count(*) INTO n FROM ${ACTIONS} a(code), (VALUES ('desktop'), ('fly'), ('server')) rt(t), (VALUES ('before_send'), ('after_send')) ph(p)
   WHERE (public.aka_agent_engine_resolve_policy('${CODE.code}', NULL, a.code, NULL, rt.t, ph.p) - ${POLICY_KEYS})
         IS DISTINCT FROM (public.aka_agent_engine_resolve_policy('${BASE}', NULL, a.code, NULL, rt.t, ph.p) - ${POLICY_KEYS});
  IF n > 0 THEN RAISE EXCEPTION '% cặp (thao tác, nơi chạy, pha) có chính sách khác ${BASE}', n; END IF;
  SELECT count(*) INTO n FROM (VALUES ('desktop'), ('fly'), ('server')) rt(t),
       LATERAL public.aka_agent_engine_resolve_policy('${CODE.code}', NULL, 'zalo_message_stranger', NULL, rt.t, 'before_send') r
   WHERE r ->> 'target_effect' IS DISTINCT FROM 'hold' OR r ->> 'quota_effect' IS DISTINCT FROM 'no_count'
      OR r ->> 'target_streak_effect' IS DISTINCT FROM 'ignore' OR r ->> 'campaign_effect' IS DISTINCT FROM 'none';
  IF n > 0 THEN RAISE EXCEPTION 'Bước nhắn tin: % nơi chạy chưa giữ data / còn tính lượt / cộng chuỗi / dừng chiến dịch', n; END IF;
  SELECT count(*) INTO n FROM public.aka_agent_engine_policy_lint l
   WHERE NOT EXISTS (SELECT 1 FROM v${NUMBER}_lint b WHERE b.issue IS NOT DISTINCT FROM l.issue AND b.subject IS NOT DISTINCT FROM l.subject);
  IF n > 0 THEN RAISE EXCEPTION '% dòng lint mới', n; END IF;
  IF has_function_privilege('anon', '${RPC_SIG}', 'EXECUTE') OR has_function_privilege('authenticated', '${RPC_SIG}', 'EXECUTE') THEN
    RAISE EXCEPTION 'V${NUMBER}: anon / authenticated còn gọi được hàm mới';
  END IF;
END $post$;
COMMIT;
`

const rollback = `-- Gỡ V${NUMBER}: bỏ hàm danh sách người bị chặn, luật và chính sách của mã ${CODE.code}, tắt mã. Lõi đọc danh sách lỗi (thiếu hàm) thì
-- gửi như trước V${NUMBER}; tín hiệu ${SIGNAL} không còn ai phát. Tạo / xoá hàm làm PostgREST nạp lại schema: chạy ngoài giờ làm việc.
BEGIN;
SET LOCAL lock_timeout = '3s';
DO $pre$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.auto_outcome_signal_rules WHERE source = '${SOURCE}') OR to_regprocedure('${RPC_SIG}') IS NULL THEN
    RAISE EXCEPTION 'Chưa có V${NUMBER}, không gỡ';
  END IF;
END $pre$;
DROP FUNCTION ${RPC_SIG};
DELETE FROM public.auto_outcome_signal_rules WHERE source = '${SOURCE}';
DELETE FROM public.auto_outcome_policies WHERE source = '${SOURCE}';
UPDATE public.auto_error SET is_active = false, is_delete = true WHERE error_type = 'engine v2' AND error_code = '${CODE.code}';
DO $post$
BEGIN
  IF (SELECT cs.error_code FROM public.aka_agent_engine_classify_signal('zalo', 'zalo_message_stranger', 'before_send', '{"kind": "engine", "code": "${SIGNAL}"}'::jsonb) cs)
     = '${CODE.code}' THEN RAISE EXCEPTION 'Gỡ V${NUMBER}: tín hiệu vẫn ra mã mới'; END IF;
  IF to_regclass('supabase_migrations.schema_migrations') IS NOT NULL THEN
    DELETE FROM supabase_migrations.schema_migrations WHERE name = '${NAME}';
  END IF;
END $post$;
COMMIT;
`

module.exports = { NUMBER, NAME, ROLLBACK_NAME, SOURCE, SIGNAL, CODE, BASE, NOTE, RPC_SIG, RPC, MAX_PEOPLE, migration, rollback }

if (require.main === module) {
  const check = process.argv.includes('--check')
  for (const [file, body] of [[NAME, migration], [ROLLBACK_NAME, rollback]]) {
    const target = path.join(ROOT, 'migrations', file + '.sql')
    if (check) {
      if (fs.readFileSync(target, 'utf8') !== body) { console.error(`${file}.sql khác bản sinh`); process.exit(1) }
    } else fs.writeFileSync(target, body)
  }
  console.log(`V${NUMBER}: migration md5 ${md5(migration)}, gỡ md5 ${md5(rollback)}`)
}
