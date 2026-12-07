-- Gỡ V718: trả 4 hàm về bản trước V718 (md5 9a29d095… / 5b2c8555… / dd08cdc0… / 6414628e…) rồi bỏ 4 hàm private mới.
-- Gỡ trong khi máy đã chạy bản điền được tên vẫn an toàn (bản mới tự điền); bản cũ thì in nguyên chữ #{FIRST_NAME}.
BEGIN;
SET LOCAL lock_timeout = '3s';

CREATE OR REPLACE FUNCTION private.aka_agent_send_exclusion_claim_check(p_campaign_id bigint, p_account_id bigint, p_runner text)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
-- V666 (anh chốt 26/11: chặn lúc nhận lượt): bộ chạy bản mới báo đã chạy được cấu hình loại trừ mới (engine: ctx.sendExclusionRunner;
-- bộ cũ Desktop / App Server: header x-aka-send-exclusion-runner qua PostgREST). Bộ chạy không báo (Desktop / App Server <= 10.7.0, bộ cũ
-- ChatApi) mà lựa chọn của tài khoản này cần bản mới (aka_agent_send_exclusion_needs_v2) thì chiến dịch chuyển tạm dừng kèm ghi chú, trả
-- ghi chú; ngược lại trả NULL. Bản <= 10.6 bỏ qua hẳn Nhóm data / chiến dịch đã gửi nên đây là chốt cuối trước khi gửi nhầm.
DECLARE v_runner text:=btrim(COALESCE(p_runner,'')); v_headers text; v_sel jsonb; v_server boolean; v_note text;
BEGIN
 IF v_runner='' THEN
  BEGIN
   v_headers:=NULLIF(current_setting('request.headers',true),'');
   v_runner:=btrim(COALESCE((v_headers::jsonb)->>'x-aka-send-exclusion-runner',''));
  EXCEPTION WHEN OTHERS THEN v_runner:='';
  END;
 END IF;
 IF v_runner ~ '^[0-9]{1,3}$' AND v_runner::integer>=1 THEN RETURN NULL; END IF;
 SELECT c.extra_settings->'zaloSendExclusionsByAccountId'->(p_account_id::text) INTO v_sel FROM public.auto_campaigns c WHERE c.id=p_campaign_id;
 IF jsonb_typeof(v_sel) IS DISTINCT FROM 'object' OR NOT COALESCE(private.aka_agent_send_exclusion_needs_v2(v_sel,p_account_id),false) THEN RETURN NULL; END IF;
 SELECT COALESCE(a.is_zalo_server,false) AND NOT COALESCE(a.is_zalo_show_web,false) INTO v_server FROM public.auto_accounts a WHERE a.id=p_account_id;
 v_note:=CASE WHEN COALESCE(v_server,false)
   THEN 'Loại trừ theo Nhóm data, chiến dịch đã gửi hoặc nhiều Zalo chưa dùng được với tài khoản Zalo Server.'
   ELSE 'akaAgent trên máy này là bản cũ nên chưa chạy được loại trừ theo Nhóm data, chiến dịch đã gửi hoặc nhiều Zalo. Hãy cập nhật akaAgent rồi bấm Tiếp tục.' END;
 UPDATE public.auto_campaigns SET status='tạm dừng', note=v_note, updated_at=clock_timestamp()
  WHERE id=p_campaign_id AND status IN ('chờ xử lý','đang chạy') AND runtime_claim_token IS NULL AND runtime_unit_token IS NULL;
 RETURN v_note;
END;
$function$;

CREATE OR REPLACE FUNCTION public.aka_agent_event_bot_claim_v1(p_source text, p_runner_id text, p_account_ids bigint[], p_limit integer DEFAULT 5)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
 SET lock_timeout TO '3s'
 SET statement_timeout TO '15s'
AS $function$
BEGIN
  IF p_source IS NULL OR p_source NOT IN ('server', 'fly') THEN
    RETURN jsonb_build_object('ok', false, 'code', 'invalid_source', 'message', 'Nơi chạy không hợp lệ.');
  END IF;
  IF session_user = 'aka_agent_chat_api' AND p_source <> 'fly' THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'event_bot_source_not_allowed';
  END IF;
  RETURN private.aka_agent_event_bot_claim_core(p_source, NULL, p_runner_id, p_account_ids, p_limit);
END;
$function$;

CREATE OR REPLACE FUNCTION public.aka_agent_desktop_event_bot_claim_v1(p_runner_id text, p_account_ids bigint[], p_limit integer DEFAULT 5)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
 SET lock_timeout TO '2s'
 SET statement_timeout TO '3s'
AS $function$
BEGIN
  RETURN private.aka_agent_event_bot_claim_core('desktop', private.aka_agent_event_bot_desktop_staff(), p_runner_id, p_account_ids, p_limit);
END;
$function$;

CREATE OR REPLACE FUNCTION public.aka_agent_desktop_keyword_bot(p_action text, p_payload jsonb DEFAULT '{}'::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
 SET lock_timeout TO '5s'
 SET statement_timeout TO '15s'
AS $function$
DECLARE
  v_staff bigint;
  v_org bigint;
  v_msg text;
  v_detail text;
  v_d jsonb;
  v_code text;
BEGIN
  SELECT ctx.staff_id, ctx.organization_id INTO v_staff, v_org FROM private.aka_agent_desktop_data_context() AS ctx LIMIT 1;
  IF v_staff IS NULL OR v_staff <= 0 OR v_org IS NULL THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'keyword_bot_desktop_identity_required';
  END IF;
  RETURN jsonb_build_object('ok', true, 'data', private.aka_agent_keyword_bot(v_staff, v_org, p_action, p_payload));
EXCEPTION WHEN raise_exception THEN
  GET STACKED DIAGNOSTICS v_msg = MESSAGE_TEXT, v_detail = PG_EXCEPTION_DETAIL;
  IF v_msg NOT LIKE 'keyword_bot:%' THEN
    RAISE;
  END IF;
  v_code := substr(v_msg, length('keyword_bot:') + 1);
  BEGIN
    v_d := NULLIF(v_detail, '')::jsonb;
  EXCEPTION WHEN OTHERS THEN
    v_d := '{}'::jsonb;
  END;
  RETURN jsonb_build_object('ok', false, 'code', v_code, 'message', private.aka_agent_keyword_bot_error_message(v_code), 'detail', COALESCE(v_d, '{}'::jsonb));
END;
$function$;

DROP FUNCTION IF EXISTS private.aka_agent_event_bot_jobs_for_runner(jsonb);
DROP FUNCTION IF EXISTS private.aka_agent_name_tokens_for_old_runner(text);
DROP FUNCTION IF EXISTS private.aka_agent_has_name_tokens(text);
DROP FUNCTION IF EXISTS private.aka_agent_client_runner_version(text);

DO $post$
BEGIN
  IF md5(pg_get_functiondef('private.aka_agent_send_exclusion_claim_check(bigint,bigint,text)'::regprocedure)) <> '9a29d0950420e48b98858e44e819e055'
     OR md5(pg_get_functiondef('public.aka_agent_event_bot_claim_v1(text,text,bigint[],integer)'::regprocedure)) <> '5b2c855557192a45cb200aa90a71afcb'
     OR md5(pg_get_functiondef('public.aka_agent_desktop_event_bot_claim_v1(text,bigint[],integer)'::regprocedure)) <> 'dd08cdc0340daae8da5f463ccd9de9e4'
     OR md5(pg_get_functiondef('public.aka_agent_desktop_keyword_bot(text,jsonb)'::regprocedure)) <> '6414628e856d779edc24f2150d7865d8' THEN
    RAISE EXCEPTION 'Gỡ V718: hàm không về đúng bản trước V718';
  END IF;
END
$post$;
DELETE FROM supabase_migrations.schema_migrations WHERE name = 'migration_v718_name_tokens_runner_guard';
COMMIT;
