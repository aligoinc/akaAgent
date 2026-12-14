-- V754 (10/12/2026): Nhắn tin theo SĐT không gửi cho người tài khoản đã chặn, tầng 2 (sau bước Tìm SĐT của lõi engine v2).
-- Phương án: docs/ZALO_BLOCKED_BY_ACCOUNT_PHONE_PLAN.md mục 3.2. Sinh bằng: node scripts/build-v754-sql.cjs (không sửa tay).
--   * Hàm mới public.aka_agent_engine_blocked_people_v1(bigint,uuid): danh sách người tài khoản gửi đã chặn, xác thực bằng lease engine; cần V753.
--   * Mã EXC07 err_engine_blocked_by_account "Bỏ qua vì tài khoản đã chặn người này", chính sách chép nguyên từ EXC01 err_engine_send_excluded, luật tín hiệu engine 'blocked_by_account'.
-- Không thay hàm nào. Tạo hàm làm PostgREST nạp lại schema: apply ngoài giờ làm việc. Kiểm: scripts/zalo-blocked-phone/v754-smoke.cjs
-- Gỡ: migrations/rollback_v754_zalo_blocked_phone_after_lookup.sql
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';
DO $pre$
DECLARE n integer; v_fn text;
BEGIN
  -- Hai IF lồng: một biểu thức AND vẫn phân tích bảng sổ cả khi to_regclass trả NULL (DB không có sổ).
  IF to_regclass('supabase_migrations.schema_migrations') IS NOT NULL THEN
    IF EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE name LIKE 'migration\_v754\_%') THEN
      RAISE EXCEPTION 'V754 đã có trong sổ migration, không chạy lại';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE name = 'migration_v753_zalo_blocked_phone_precheck') THEN
      RAISE EXCEPTION 'V754 cần V753 (apply V753 trước)';
    END IF;
  END IF;
  FOREACH v_fn IN ARRAY ARRAY['private.aka_agent_blocked_phone_on(public.auto_campaigns,bigint)', 'private.aka_agent_zalo_same_nick_accounts(bigint)',
    'private.aka_agent_uid_guard_norm(text)', 'private.aka_agent_zalo_user_gid_trusted(jsonb,text)', 'public.aka_agent_engine_scope_ok(bigint)',
    'public.aka_agent_engine_classify_signal(text,text,text,jsonb)'] LOOP
    IF to_regprocedure(v_fn) IS NULL THEN RAISE EXCEPTION 'V754: thiếu hàm %', v_fn; END IF;
  END LOOP;
  IF to_regprocedure('public.aka_agent_engine_blocked_people_v1(bigint,uuid)') IS NOT NULL THEN RAISE EXCEPTION 'V754: hàm danh sách người bị chặn đã có'; END IF;
  IF EXISTS (SELECT 1 FROM public.auto_error WHERE (error_code = 'err_engine_blocked_by_account' OR public_code = 'EXC07') AND NOT is_delete) THEN
    RAISE EXCEPTION 'Đã có mã err_engine_blocked_by_account / EXC07, dừng';
  END IF;
  IF EXISTS (SELECT 1 FROM public.auto_outcome_policies WHERE error_code = 'err_engine_blocked_by_account' AND NOT is_delete)
     OR EXISTS (SELECT 1 FROM public.auto_outcome_signal_rules WHERE signal_kind = 'engine' AND pattern = 'blocked_by_account') THEN
    RAISE EXCEPTION 'Đã có chính sách hoặc luật cho mã mới, dừng';
  END IF;
  SELECT count(*) INTO n FROM public.auto_outcome_policies p WHERE p.error_code = 'err_engine_send_excluded' AND p.status_id IS NULL AND p.error_class IS NULL AND p.campaign_action_id IS NULL
     AND p.runtime_target IS NULL AND p.is_active AND NOT p.is_delete;
  IF n < 1 THEN RAISE EXCEPTION 'Không thấy dòng chính sách của err_engine_send_excluded để chép'; END IF;
END $pre$;

CREATE TEMP TABLE v754_lint ON COMMIT DROP AS SELECT issue, subject FROM public.aka_agent_engine_policy_lint;

INSERT INTO public.auto_error (error_type, error_code, error_name, error_desc, noti_running_process, noti_campaign,
  disable_action_codes, counts_toward_limit, counts_toward_bad_target, disable_action_mode, zalo_error_codes, zalo_action_codes,
  is_active, is_delete, public_code, error_class, customer_title, customer_help)
VALUES ('engine v2', 'err_engine_blocked_by_account', 'Người nhận đã bị tài khoản chặn', 'V754 (engine v2): Nhắn tin theo SĐT, sau bước Tìm SĐT người nhận là người tài khoản gửi đã chặn; data tạm dừng, không gửi.', NULL, NULL, '{}', false, false, 'fixed_minutes', '{}', '{}',
  true, false, 'EXC07', (SELECT error_class FROM public.auto_error WHERE error_code = 'err_engine_send_excluded'), 'Bỏ qua vì tài khoản đã chặn người này', NULL)
ON CONFLICT (error_code) DO UPDATE SET is_active = true, is_delete = false, public_code = EXCLUDED.public_code, error_class = EXCLUDED.error_class,
  error_name = EXCLUDED.error_name, error_desc = EXCLUDED.error_desc, customer_title = EXCLUDED.customer_title, customer_help = EXCLUDED.customer_help
  WHERE public.auto_error.error_type = 'engine v2';

INSERT INTO public.auto_outcome_policies (error_code, error_class, status_id, action_code, campaign_action_id, runtime_target, detail_mode, detail_status_id, sub_status_id,
  log_template, campaign_note_template, quota_effect, target_streak_effect, streak_threshold, target_effect, requeue_after_minutes, remaining_steps,
  lock_action_codes, lock_mode, lock_minutes, lock_days, lock_time, run_effect, pace_mode, pace_seconds, campaign_effect, campaign_hold_minutes,
  account_effect, login_effect, description, source)
SELECT 'err_engine_blocked_by_account', p.error_class, p.status_id, p.action_code, p.campaign_action_id, p.runtime_target, p.detail_mode, p.detail_status_id, p.sub_status_id,
       p.log_template, p.campaign_note_template, p.quota_effect, p.target_streak_effect, p.streak_threshold, p.target_effect, p.requeue_after_minutes,
       p.remaining_steps, p.lock_action_codes, p.lock_mode, p.lock_minutes, p.lock_days, p.lock_time, p.run_effect, p.pace_mode, p.pace_seconds,
       p.campaign_effect, p.campaign_hold_minutes, p.account_effect, p.login_effect,
       '[V754] Chép nguyên từ err_engine_send_excluded (id ' || p.id || '): người nhận đã bị tài khoản gửi chặn (Nhắn tin theo SĐT, sau Tìm SĐT). Data tạm dừng kèm câu, không gửi.', 'v754'
  FROM public.auto_outcome_policies p WHERE p.error_code = 'err_engine_send_excluded' AND p.status_id IS NULL AND p.error_class IS NULL AND p.campaign_action_id IS NULL
     AND p.runtime_target IS NULL AND p.is_active AND NOT p.is_delete;

INSERT INTO public.auto_outcome_signal_rules (platform, action_code, phase, signal_kind, pattern, priority, error_code, source, note) VALUES
  ('zalo', NULL, NULL, 'engine', 'blocked_by_account', 10, 'err_engine_blocked_by_account', 'v754',
   '[V754] Lõi: Nhắn tin theo SĐT, người vừa tra được là người tài khoản gửi đã chặn (danh sách từ aka_agent_engine_blocked_people_v1).');

CREATE FUNCTION public.aka_agent_engine_blocked_people_v1(p_target_run_id bigint, p_lease_token uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' SET statement_timeout = '15s' AS $f$
-- V754: người tài khoản gửi đã chặn, cho bước kiểm sau Tìm SĐT của lõi engine v2 ("Nhắn tin theo SĐT"). Lõi đọc một lần mỗi lượt và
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
  SELECT coalesce((SELECT jsonb_agg(x.uid ORDER BY x.uid) FROM (SELECT DISTINCT p.uid FROM people p WHERE p.uid IS NOT NULL LIMIT 5000) x), '[]'::jsonb),
         coalesce((SELECT jsonb_agg(x.gid ORDER BY x.gid) FROM (SELECT DISTINCT p.gid FROM people p WHERE p.gid IS NOT NULL LIMIT 5000) x), '[]'::jsonb)
    INTO v_uids, v_gids;
  RETURN jsonb_build_object('ok', true, 'enabled', true, 'uids', v_uids, 'globalIds', v_gids);
END;
$f$;
REVOKE ALL ON FUNCTION public.aka_agent_engine_blocked_people_v1(bigint,uuid) FROM PUBLIC;
DO $grant$
DECLARE v_role text;
BEGIN
  FOREACH v_role IN ARRAY ARRAY['anon', 'authenticated'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = v_role) THEN EXECUTE format('REVOKE ALL ON FUNCTION public.aka_agent_engine_blocked_people_v1(bigint,uuid) FROM %I', v_role); END IF;
  END LOOP;
  FOREACH v_role IN ARRAY ARRAY['service_role', 'aka_agent_chat_api', 'aka_agent_desktop'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = v_role) THEN EXECUTE format('GRANT EXECUTE ON FUNCTION public.aka_agent_engine_blocked_people_v1(bigint,uuid) TO %I', v_role); END IF;
  END LOOP;
END $grant$;

DO $post$
DECLARE n integer;
BEGIN
  SELECT count(*) INTO n FROM (SELECT code FROM public.auto_account_actions WHERE flatform_type = 'zalo') a(code), (VALUES ('before_send'), ('in_flight'), ('after_send')) ph(p)
   WHERE (SELECT cs.error_code FROM public.aka_agent_engine_classify_signal('zalo', a.code, ph.p, '{"kind": "engine", "code": "blocked_by_account"}'::jsonb) cs)
         IS DISTINCT FROM 'err_engine_blocked_by_account';
  IF n > 0 THEN RAISE EXCEPTION 'Tín hiệu blocked_by_account: % cặp (thao tác, pha) không ra err_engine_blocked_by_account', n; END IF;
  SELECT count(*) INTO n FROM (SELECT code FROM public.auto_account_actions WHERE flatform_type = 'zalo') a(code), (VALUES ('desktop'), ('fly'), ('server')) rt(t), (VALUES ('before_send'), ('after_send')) ph(p)
   WHERE (public.aka_agent_engine_resolve_policy('err_engine_blocked_by_account', NULL, a.code, NULL, rt.t, ph.p) - 'revisions' - 'policy_ids')
         IS DISTINCT FROM (public.aka_agent_engine_resolve_policy('err_engine_send_excluded', NULL, a.code, NULL, rt.t, ph.p) - 'revisions' - 'policy_ids');
  IF n > 0 THEN RAISE EXCEPTION '% cặp (thao tác, nơi chạy, pha) có chính sách khác err_engine_send_excluded', n; END IF;
  SELECT count(*) INTO n FROM (VALUES ('desktop'), ('fly'), ('server')) rt(t),
       LATERAL public.aka_agent_engine_resolve_policy('err_engine_blocked_by_account', NULL, 'zalo_message_stranger', NULL, rt.t, 'before_send') r
   WHERE r ->> 'target_effect' IS DISTINCT FROM 'hold' OR r ->> 'quota_effect' IS DISTINCT FROM 'no_count'
      OR r ->> 'target_streak_effect' IS DISTINCT FROM 'ignore' OR r ->> 'campaign_effect' IS DISTINCT FROM 'none';
  IF n > 0 THEN RAISE EXCEPTION 'Bước nhắn tin: % nơi chạy chưa giữ data / còn tính lượt / cộng chuỗi / dừng chiến dịch', n; END IF;
  SELECT count(*) INTO n FROM public.aka_agent_engine_policy_lint l
   WHERE NOT EXISTS (SELECT 1 FROM v754_lint b WHERE b.issue IS NOT DISTINCT FROM l.issue AND b.subject IS NOT DISTINCT FROM l.subject);
  IF n > 0 THEN RAISE EXCEPTION '% dòng lint mới', n; END IF;
  IF has_function_privilege('anon', 'public.aka_agent_engine_blocked_people_v1(bigint,uuid)', 'EXECUTE') OR has_function_privilege('authenticated', 'public.aka_agent_engine_blocked_people_v1(bigint,uuid)', 'EXECUTE') THEN
    RAISE EXCEPTION 'V754: anon / authenticated còn gọi được hàm mới';
  END IF;
END $post$;
COMMIT;
