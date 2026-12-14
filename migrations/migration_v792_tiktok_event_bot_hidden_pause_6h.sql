-- V792 (số tạm, lấy lại ngay trước khi apply): Bot sự kiện TikTok bị TikTok ẩn 3 câu trả lời liền thì nghỉ 6 giờ (trước 24 giờ).
-- Anh chốt 14/12/2026. Chỉ thay hàm public.aka_agent_desktop_tiktok_event_bot_report_v1 của V788 (CREATE OR REPLACE giữ quyền). Sinh bằng node scripts/build-v792-sql.cjs --write.
-- CREATE OR REPLACE FUNCTION là DDL: PostgREST nạp lại schema. Gỡ: migrations/rollback_v792_tiktok_event_bot_hidden_pause_6h.sql.

BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

DO $preflight$
DECLARE v_md5 text;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE name = 'migration_v788_tiktok_event_bot') THEN
    RAISE EXCEPTION 'v792 needs migration_v788_tiktok_event_bot';
  END IF;
  SELECT md5(p.prosrc) INTO v_md5 FROM pg_proc p WHERE p.oid = to_regprocedure('public.aka_agent_desktop_tiktok_event_bot_report_v1(bigint,uuid,jsonb)');
  IF v_md5 IS DISTINCT FROM '8b76f06927aae4f3065a1d4de040e817' THEN RAISE EXCEPTION 'v792 preflight (thân V788): public.aka_agent_desktop_tiktok_event_bot_report_v1 md5 %', v_md5; END IF;
END
$preflight$;

CREATE OR REPLACE FUNCTION public.aka_agent_desktop_tiktok_event_bot_report_v1(p_job_id bigint, p_claim_token uuid, p_result jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'pg_temp'
SET lock_timeout TO '2s'
SET statement_timeout TO '5s'
AS $function$
DECLARE
  v_staff bigint := private.aka_agent_event_bot_desktop_staff();
  v_now timestamptz := clock_timestamp();
  j public.auto_tiktok_event_bot_jobs%ROWTYPE;
  v_in text := p_result->>'status';
  v_reply text := left(NULLIF(btrim(COALESCE(p_result->>'replyId', '')), ''), 60);
  v_cstatus integer := private.aka_agent_event_bot_int(p_result->'commentStatus');
  v_code text := left(NULLIF(btrim(COALESCE(p_result->>'code', '')), ''), 40);
  v_err text := left(NULLIF(btrim(COALESCE(p_result->>'errorMessage', '')), ''), 300);
  v_status text;
  v_reason text;
  v_pause_min integer;
  v_pause_code text;
  v_until timestamptz;
  v_streak integer;
BEGIN
  IF p_job_id IS NULL OR p_claim_token IS NULL OR p_result IS NULL OR jsonb_typeof(p_result) <> 'object'
     OR v_in IS NULL OR v_in NOT IN ('sent', 'failed', 'unknown', 'skipped') THEN
    RETURN jsonb_build_object('ok', false, 'code', 'invalid_result', 'message', 'Kết quả trả lời không hợp lệ.');
  END IF;
  SELECT * INTO j FROM public.auto_tiktok_event_bot_jobs x WHERE x.id = p_job_id FOR UPDATE;
  IF j.id IS NULL OR j.staff_id <> v_staff THEN
    RETURN jsonb_build_object('ok', false, 'code', 'job_not_found', 'message', 'Không tìm thấy việc của bot.');
  END IF;
  IF j.claim_token IS DISTINCT FROM p_claim_token OR j.claimed_by IS DISTINCT FROM 'desktop:' || v_staff::text THEN
    RETURN jsonb_build_object('ok', false, 'code', 'claim_lost', 'message', 'Việc này không còn do máy này giữ.');
  END IF;
  IF NOT (j.status = 'sending' OR (j.status = 'unknown' AND COALESCE(j.reason_code, '') = 'runner_lost')) THEN
    SELECT CASE WHEN st.paused_until > v_now THEN st.paused_until END INTO v_until
    FROM public.auto_tiktok_event_bot_settings st WHERE st.account_id = j.account_id;
    RETURN jsonb_build_object('ok', true, 'status', j.status, 'pausedUntil', v_until, 'replay', true);
  END IF;

  IF v_in = 'sent' AND v_reply IS NOT NULL THEN
    v_status := 'sent';
    IF v_cstatus = 2 THEN v_reason := 'hidden'; END IF;
  ELSIF v_in = 'sent' THEN
    v_status := 'unknown'; v_reason := 'no_reply_id';
  ELSIF v_in = 'skipped' THEN
    v_status := 'skipped'; v_reason := CASE WHEN v_code IN ('comment_gone', 'already_replied') THEN v_code ELSE 'comment_gone' END;
  ELSIF v_in = 'failed' THEN
    v_status := 'failed';
    v_reason := COALESCE(v_code, 'send_error');
    IF v_code = 'challenge' THEN v_pause_min := 60; v_pause_code := 'challenge';
    ELSIF v_code = 'login_required' THEN v_pause_min := 30; v_pause_code := 'login_required';
    ELSIF v_code = 'restricted' THEN v_pause_min := 24 * 60; v_pause_code := 'restricted';
    END IF;
  ELSE
    v_status := 'unknown'; v_reason := v_code;
  END IF;

  UPDATE public.auto_tiktok_event_bot_jobs
  SET status = v_status, reason_code = v_reason, error_code = CASE WHEN v_status IN ('failed', 'unknown') THEN v_code END,
      error_message = v_err, sent_at = CASE WHEN v_status = 'sent' THEN v_now END,
      reply_id = CASE WHEN v_status = 'sent' THEN v_reply END, reply_status = CASE WHEN v_status = 'sent' THEN v_cstatus END,
      updated_at = v_now
  WHERE id = j.id;

  IF v_status = 'sent' THEN
    UPDATE public.auto_tiktok_event_bot_settings
    SET hidden_streak = CASE WHEN v_cstatus = 2 THEN hidden_streak + 1 ELSE 0 END
    WHERE account_id = j.account_id
    RETURNING hidden_streak INTO v_streak;
    IF v_streak >= 3 THEN
      -- Anh chốt 14/12/2026: nghỉ 6 giờ (trước là 24 giờ).
      v_pause_min := 6 * 60; v_pause_code := 'hidden';
    END IF;
  END IF;

  IF v_pause_min IS NOT NULL THEN
    UPDATE public.auto_tiktok_event_bot_settings
    SET paused_until = GREATEST(COALESCE(paused_until, v_now), v_now + make_interval(mins => v_pause_min)),
        pause_code = v_pause_code,
        pause_reason = CASE v_pause_code
          WHEN 'challenge' THEN 'TikTok yêu cầu xác minh tài khoản'
          WHEN 'login_required' THEN 'Tài khoản TikTok chưa đăng nhập trong app'
          WHEN 'restricted' THEN 'TikTok đang hạn chế bình luận của tài khoản'
          ELSE 'TikTok ẩn 3 câu trả lời liền của bot' END,
        hidden_streak = CASE WHEN v_pause_code = 'hidden' THEN 0 ELSE hidden_streak END
    WHERE account_id = j.account_id
    RETURNING paused_until INTO v_until;
  ELSE
    SELECT CASE WHEN st.paused_until > v_now THEN st.paused_until END INTO v_until
    FROM public.auto_tiktok_event_bot_settings st WHERE st.account_id = j.account_id;
  END IF;
  RETURN jsonb_build_object('ok', true, 'status', v_status, 'pausedUntil', v_until);
END;
$function$;

DO $postflight$
DECLARE v_md5 text;
BEGIN
  SELECT md5(p.prosrc) INTO v_md5 FROM pg_proc p WHERE p.oid = to_regprocedure('public.aka_agent_desktop_tiktok_event_bot_report_v1(bigint,uuid,jsonb)');
  IF v_md5 IS DISTINCT FROM '747f54a9b0c83622a1f1118f919fd87e' THEN RAISE EXCEPTION 'v792 postflight: public.aka_agent_desktop_tiktok_event_bot_report_v1 md5 %', v_md5; END IF;
  IF NOT has_function_privilege('aka_agent_desktop', 'public.aka_agent_desktop_tiktok_event_bot_report_v1(bigint,uuid,jsonb)', 'EXECUTE')
     OR has_function_privilege('anon', 'public.aka_agent_desktop_tiktok_event_bot_report_v1(bigint,uuid,jsonb)', 'EXECUTE') OR has_function_privilege('service_role', 'public.aka_agent_desktop_tiktok_event_bot_report_v1(bigint,uuid,jsonb)', 'EXECUTE') THEN
    RAISE EXCEPTION 'v792 postflight: privileges wrong';
  END IF;
END
$postflight$;

COMMIT;
