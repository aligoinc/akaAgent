-- V718: Tên / Họ / Tên đệm (#{FIRST_NAME} / #{LAST_NAME} / #{MIDDLE_NAME}) chỉ bộ chạy bản mới điền được
-- (docs/NAME_PERSONALIZATION_PLAN.md). Bộ chạy báo phiên bản qua header x-aka-send-exclusion-runner (Desktop / App Server)
-- hoặc ctx.sendExclusionRunner (engine v2); bản biết điền tên báo 2 (SEND_EXCLUSION_RUNNER_VERSION).
--   1. Chiến dịch: bộ chạy < 2 nhận lượt chiến dịch có biến tên thì chiến dịch tạm dừng kèm ghi chú (cùng chốt V666).
--   2. Bot sự kiện / bot từ khoá: không tạm dừng; bộ chạy < 2 nhận tin đã đổi #{FIRST_NAME} -> #{FULL_NAME} và bỏ
--      #{LAST_NAME} / #{MIDDLE_NAME}, nên bản cũ gửi cả họ tên thay vì để lộ chữ #{FIRST_NAME}.
-- Chỉ thay thân 4 hàm (kiểm md5 bản đang chạy) và thêm 3 hàm private. DDL: apply ngoài giờ làm việc.
BEGIN;
SET LOCAL lock_timeout = '3s';

DO $pre$
BEGIN
  IF EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE name LIKE 'migration_v718_%') THEN
    RAISE EXCEPTION 'V718 đã có trong sổ migration, không chạy lại';
  END IF;
  IF md5(pg_get_functiondef('private.aka_agent_send_exclusion_claim_check(bigint,bigint,text)'::regprocedure)) <> '9a29d0950420e48b98858e44e819e055'
     OR md5(pg_get_functiondef('public.aka_agent_event_bot_claim_v1(text,text,bigint[],integer)'::regprocedure)) <> '5b2c855557192a45cb200aa90a71afcb'
     OR md5(pg_get_functiondef('public.aka_agent_desktop_event_bot_claim_v1(text,bigint[],integer)'::regprocedure)) <> 'dd08cdc0340daae8da5f463ccd9de9e4'
     OR md5(pg_get_functiondef('public.aka_agent_desktop_keyword_bot(text,jsonb)'::regprocedure)) <> '6414628e856d779edc24f2150d7865d8' THEN
    RAISE EXCEPTION 'V718: hàm đích khác bản đã đọc 04/12/2026, dựng lại migration từ bản đang chạy';
  END IF;
END
$pre$;

-- Phiên bản bộ chạy: tham số (engine) hoặc header PostgREST; không đọc được = 0.
CREATE OR REPLACE FUNCTION private.aka_agent_client_runner_version(p_runner text)
RETURNS integer LANGUAGE plpgsql STABLE SET search_path TO 'pg_catalog'
AS $function$
DECLARE v_runner text := btrim(COALESCE(p_runner, ''));
BEGIN
  IF v_runner = '' THEN
    BEGIN
      v_runner := btrim(COALESCE((NULLIF(current_setting('request.headers', true), '')::jsonb)->>'x-aka-send-exclusion-runner', ''));
    EXCEPTION WHEN OTHERS THEN v_runner := '';
    END;
  END IF;
  RETURN CASE WHEN v_runner ~ '^[0-9]{1,3}$' THEN v_runner::integer ELSE 0 END;
END;
$function$;

-- Nhận cả biến viết thường / có dấu cách (#{ first_name }) như Facebook điền (LOOSE_NAME_TOKEN_PATTERN của app, cùng tập dấu cách
-- \s của JavaScript); bot chỉ điền biến viết đúng nên bản đổi cho bộ chạy cũ bên dưới chỉ đổi biến viết đúng.
CREATE OR REPLACE FUNCTION private.aka_agent_has_name_tokens(p_text text)
RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path TO 'pg_catalog'
AS $function$ SELECT COALESCE(p_text ~* '#\{[\t\n\v\f\r \u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000\ufeff]*(FIRST_NAME|LAST_NAME|MIDDLE_NAME)[\t\n\v\f\r \u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000\ufeff]*\}', false) $function$;

-- Bản cũ không điền được biến tên: #{FIRST_NAME} -> #{FULL_NAME} (bản cũ điền), bỏ #{LAST_NAME} / #{MIDDLE_NAME} kèm một dấu cách.
CREATE OR REPLACE FUNCTION private.aka_agent_name_tokens_for_old_runner(p_text text)
RETURNS text LANGUAGE sql IMMUTABLE SET search_path TO 'pg_catalog'
AS $function$
  SELECT CASE WHEN p_text IS NULL OR NOT private.aka_agent_has_name_tokens(p_text) THEN p_text
    ELSE regexp_replace(replace(p_text, '#{FIRST_NAME}', '#{FULL_NAME}'), '#\{(LAST_NAME|MIDDLE_NAME)\} ?', '', 'g') END
$function$;

REVOKE ALL ON FUNCTION private.aka_agent_client_runner_version(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION private.aka_agent_has_name_tokens(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION private.aka_agent_name_tokens_for_old_runner(text) FROM PUBLIC;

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
-- V718: bộ chạy < 2 chưa điền được Tên / Họ / Tên đệm: chiến dịch có các biến này cũng tạm dừng.
DECLARE v_version integer:=private.aka_agent_client_runner_version(p_runner); v_sel jsonb; v_server boolean; v_note text;
 v_content text; v_extra jsonb;
BEGIN
 IF v_version>=2 THEN RETURN NULL; END IF;
 SELECT COALESCE(a.is_zalo_server,false) AND NOT COALESCE(a.is_zalo_show_web,false) INTO v_server FROM public.auto_accounts a WHERE a.id=p_account_id;
 SELECT c.extra_settings->'zaloSendExclusionsByAccountId'->(p_account_id::text), c.content, c.extra_settings
   INTO v_sel, v_content, v_extra FROM public.auto_campaigns c WHERE c.id=p_campaign_id;
 IF v_version<1 AND jsonb_typeof(v_sel)='object' AND COALESCE(private.aka_agent_send_exclusion_needs_v2(v_sel,p_account_id),false) THEN
  v_note:=CASE WHEN COALESCE(v_server,false)
    THEN 'Loại trừ theo Nhóm data, chiến dịch đã gửi hoặc nhiều Zalo chưa dùng được với tài khoản Zalo Server.'
    ELSE 'akaAgent trên máy này là bản cũ nên chưa chạy được loại trừ theo Nhóm data, chiến dịch đã gửi hoặc nhiều Zalo. Hãy cập nhật akaAgent rồi bấm Tiếp tục.' END;
 ELSIF private.aka_agent_has_name_tokens(v_content) OR private.aka_agent_has_name_tokens(v_extra::text) THEN
  v_note:=CASE WHEN COALESCE(v_server,false)
    THEN 'Tên, Họ, Tên đệm chưa dùng được với tài khoản Zalo Server. Hãy dùng Họ tên hoặc chờ cập nhật máy chủ rồi bấm Tiếp tục.'
    ELSE 'akaAgent trên máy này là bản cũ nên chưa điền được Tên, Họ, Tên đệm. Hãy cập nhật akaAgent rồi bấm Tiếp tục.' END;
 ELSE
  RETURN NULL;
 END IF;
 UPDATE public.auto_campaigns SET status='tạm dừng', note=v_note, updated_at=clock_timestamp()
  WHERE id=p_campaign_id AND status IN ('chờ xử lý','đang chạy') AND runtime_claim_token IS NULL AND runtime_unit_token IS NULL;
 RETURN v_note;
END;
$function$;

-- Bot sự kiện: bộ chạy < 2 nhận tin đã đổi biến tên.
CREATE OR REPLACE FUNCTION private.aka_agent_event_bot_jobs_for_runner(p_result jsonb)
RETURNS jsonb LANGUAGE plpgsql STABLE SET search_path TO 'pg_catalog'
AS $function$
BEGIN
  IF private.aka_agent_client_runner_version(NULL) >= 2 OR jsonb_typeof(p_result->'jobs') IS DISTINCT FROM 'array'
     OR jsonb_array_length(p_result->'jobs') = 0 THEN
    RETURN p_result;
  END IF;
  RETURN jsonb_set(p_result, '{jobs}', (SELECT COALESCE(jsonb_agg(CASE WHEN jsonb_typeof(j->'message') = 'string'
      THEN jsonb_set(j, '{message}', to_jsonb(private.aka_agent_name_tokens_for_old_runner(j->>'message'))) ELSE j END ORDER BY n), '[]'::jsonb)
    FROM jsonb_array_elements(p_result->'jobs') WITH ORDINALITY AS x(j, n)));
END;
$function$;
REVOKE ALL ON FUNCTION private.aka_agent_event_bot_jobs_for_runner(jsonb) FROM PUBLIC;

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
  RETURN private.aka_agent_event_bot_jobs_for_runner(private.aka_agent_event_bot_claim_core(p_source, NULL, p_runner_id, p_account_ids, p_limit));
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
  RETURN private.aka_agent_event_bot_jobs_for_runner(
    private.aka_agent_event_bot_claim_core('desktop', private.aka_agent_event_bot_desktop_staff(), p_runner_id, p_account_ids, p_limit));
END;
$function$;

-- Bot từ khoá: lượt xin gửi (runner_reserve) của bộ chạy < 2 nhận câu trả lời đã đổi biến tên.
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
  v_data jsonb;
BEGIN
  SELECT ctx.staff_id, ctx.organization_id INTO v_staff, v_org FROM private.aka_agent_desktop_data_context() AS ctx LIMIT 1;
  IF v_staff IS NULL OR v_staff <= 0 OR v_org IS NULL THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'keyword_bot_desktop_identity_required';
  END IF;
  v_data := private.aka_agent_keyword_bot(v_staff, v_org, p_action, p_payload);
  IF p_action = 'runner_reserve' AND jsonb_typeof(v_data->'replyText') = 'string'
     AND private.aka_agent_client_runner_version(NULL) < 2 THEN
    v_data := jsonb_set(v_data, '{replyText}', to_jsonb(private.aka_agent_name_tokens_for_old_runner(v_data->>'replyText')));
  END IF;
  RETURN jsonb_build_object('ok', true, 'data', v_data);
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

DO $post$
BEGIN
  IF NOT has_function_privilege('aka_agent_desktop', 'public.aka_agent_desktop_keyword_bot(text,jsonb)', 'EXECUTE')
     OR NOT has_function_privilege('aka_agent_desktop', 'public.aka_agent_desktop_event_bot_claim_v1(text,bigint[],integer)', 'EXECUTE')
     OR NOT has_function_privilege('aka_agent_chat_api', 'public.aka_agent_event_bot_claim_v1(text,text,bigint[],integer)', 'EXECUTE')
     OR NOT has_function_privilege('aka_agent_chat_api', 'private.aka_agent_send_exclusion_claim_check(bigint,bigint,text)', 'EXECUTE')
     OR has_function_privilege('anon', 'public.aka_agent_desktop_keyword_bot(text,jsonb)', 'EXECUTE') THEN
    RAISE EXCEPTION 'V718: quyền hàm sau khi thay khác bản cũ';
  END IF;
  IF private.aka_agent_name_tokens_for_old_runner('Chào #{LAST_NAME} #{MIDDLE_NAME} #{FIRST_NAME}, ') <> 'Chào #{FULL_NAME}, '
     OR private.aka_agent_name_tokens_for_old_runner('Chào anh #{FIRST_NAME} nhé') <> 'Chào anh #{FULL_NAME} nhé'
     OR NOT private.aka_agent_has_name_tokens('Chào #{ first_name }') OR NOT private.aka_agent_has_name_tokens(E'Chào #{\u00a0Last_Name\t}')
     OR private.aka_agent_has_name_tokens('#{FIRST NAME} #{FIRST_NAMES} #{{FIRST_NAME} #{FULL_NAME}') THEN
    RAISE EXCEPTION 'V718: đổi biến tên cho bộ chạy cũ sai';
  END IF;
END
$post$;
COMMIT;
