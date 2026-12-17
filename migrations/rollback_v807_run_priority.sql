-- Gỡ V807 ngoài giờ. Kiểm toàn bộ định nghĩa trước khi trả ba hàm về V670 và V806.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';
DO $new$
DECLARE f record;
BEGIN
  FOR f IN SELECT * FROM (VALUES
    ('private.aka_agent_run_priority_enabled(bigint,bigint)', '99a3a75faf9d3846b067d5f6b1ffbab7',false),
    ('public.aka_agent_control_set_campaign_run_priority(bigint,bigint,bigint,smallint)', 'afb269e117291dd7500abd520d624862',true)
  ) t(sig,checksum,entrypoint) LOOP
    IF NOT EXISTS (
      SELECT FROM pg_proc p WHERE p.oid = to_regprocedure(f.sig)
        AND md5(pg_get_functiondef(p.oid)) = f.checksum AND p.proowner = current_user::regrole
        AND p.prosecdef = f.entrypoint AND 'statement_timeout=10s' = ANY(p.proconfig)
        AND has_function_privilege('service_role',p.oid,'EXECUTE') = f.entrypoint
        AND NOT has_function_privilege('anon',p.oid,'EXECUTE')
        AND NOT has_function_privilege('authenticated',p.oid,'EXECUTE')
        AND NOT has_function_privilege('aka_agent_desktop',p.oid,'EXECUTE')
        AND NOT EXISTS (SELECT FROM aclexplode(p.proacl) a WHERE a.grantee <> p.proowner
                        AND (NOT f.entrypoint OR a.grantee <> 'service_role'::regrole OR a.is_grantable))
    ) THEN RAISE EXCEPTION 'V807 sai hàm hoặc quyền %', f.sig; END IF;
  END LOOP;
END $new$;
DO $patch$
DECLARE
  sig text; fn oid; old_def text; body text; needle text; replacement text; attrs text; actual text;
BEGIN

  sig := 'public.create_control_campaign_v2(bigint,bigint,text,jsonb,jsonb,text)';
  fn := to_regprocedure(sig);
  SELECT pg_get_functiondef(oid), concat_ws('|',proowner,proacl,proconfig,prosecdef,provolatile)
    INTO STRICT old_def, attrs FROM pg_proc WHERE oid = fn;
  IF md5(old_def) IS DISTINCT FROM '19d07ff5ef65592a477cd02c2eb9801c' THEN
    RAISE EXCEPTION 'V807 sai md5 nguồn %: %', sig, md5(old_def);
  END IF;
  body := old_def;
  needle := $old$    IF p_campaign->>'runPriority' IN ('-1','1') THEN
      UPDATE public.auto_campaigns SET run_priority = (p_campaign->>'runPriority')::smallint
      WHERE id = v_campaign_id AND staff_id = p_staff_id AND organization_id = p_organization_id
        AND NOT coalesce(is_delete,false) AND action_id NOT IN ('sms_send','voice_call');
    END IF;
    -- "Chạy cùng lúc" từ form Web$old$;
  replacement := $new$    -- "Chạy cùng lúc" từ form Web$new$;
  IF array_length(string_to_array(body,needle),1) IS DISTINCT FROM 2 THEN RAISE EXCEPTION 'V807 sai điểm vá %',sig; END IF;
  body := replace(body,needle,replacement);
  EXECUTE body;
  SELECT concat_ws('|',proowner,proacl,proconfig,prosecdef,provolatile) INTO STRICT actual FROM pg_proc WHERE oid = fn;
  IF actual IS DISTINCT FROM attrs OR md5(pg_get_functiondef(fn)) IS DISTINCT FROM md5(body)
     OR md5(body) <> '532953944687fe2ee6a50612f97418ec' THEN
    RAISE EXCEPTION 'V807 sai hậu kiểm %',sig;
  END IF;

  sig := 'public.update_control_campaign_atomic(bigint,bigint,bigint,timestamp with time zone,jsonb,jsonb,boolean,text,integer,jsonb)';
  fn := to_regprocedure(sig);
  SELECT pg_get_functiondef(oid), concat_ws('|',proowner,proacl,proconfig,prosecdef,provolatile)
    INTO STRICT old_def, attrs FROM pg_proc WHERE oid = fn;
  IF md5(old_def) IS DISTINCT FROM '795cd0bbade68ee498066e51b73fff0f' THEN
    RAISE EXCEPTION 'V807 sai md5 nguồn %: %', sig, md5(old_def);
  END IF;
  body := old_def;
  needle := $old$    parallel_run_enabled = CASE WHEN p_campaign_patch ? 'parallel_run_enabled' THEN COALESCE((p_campaign_patch->>'parallel_run_enabled')::boolean, false) ELSE campaign.parallel_run_enabled END,
    run_priority = CASE WHEN v_account_platform = 'sms' OR v_target_action_id IN ('sms_send','voice_call') THEN 0
                        WHEN p_campaign_patch ? 'runPriority' THEN (p_campaign_patch->>'runPriority')::smallint
                        ELSE campaign.run_priority END,$old$;
  replacement := $new$    parallel_run_enabled = CASE WHEN p_campaign_patch ? 'parallel_run_enabled' THEN COALESCE((p_campaign_patch->>'parallel_run_enabled')::boolean, false) ELSE campaign.parallel_run_enabled END,$new$;
  IF array_length(string_to_array(body,needle),1) IS DISTINCT FROM 2 THEN RAISE EXCEPTION 'V807 sai điểm vá %',sig; END IF;
  body := replace(body,needle,replacement);
  EXECUTE body;
  SELECT concat_ws('|',proowner,proacl,proconfig,prosecdef,provolatile) INTO STRICT actual FROM pg_proc WHERE oid = fn;
  IF actual IS DISTINCT FROM attrs OR md5(pg_get_functiondef(fn)) IS DISTINCT FROM md5(body)
     OR md5(body) <> '5e2c0fdaee6a786a05e3724fa2ea35e4' THEN
    RAISE EXCEPTION 'V807 sai hậu kiểm %',sig;
  END IF;

  sig := 'private.aka_agent_account_campaign_load_core(bigint,bigint,bigint[],bigint)';
  fn := to_regprocedure(sig);
  SELECT pg_get_functiondef(oid), concat_ws('|',proowner,proacl,proconfig,prosecdef,provolatile)
    INTO STRICT old_def, attrs FROM pg_proc WHERE oid = fn;
  IF md5(old_def) IS DISTINCT FROM 'e9ac9daaed538d592bf19694eb2f8397' THEN
    RAISE EXCEPTION 'V807 sai md5 nguồn %: %', sig, md5(old_def);
  END IF;
  body := old_def;
  needle := $old$c.name, c.action_id, c.status, c.schedule, c.run_priority, c.parallel_run$old$;
  replacement := $new$c.name, c.action_id, c.status, c.schedule, c.parallel_run$new$;
  IF array_length(string_to_array(body,needle),1) IS DISTINCT FROM 2 THEN RAISE EXCEPTION 'V807 sai điểm vá %',sig; END IF;
  body := replace(body,needle,replacement);
  needle := $old$c.account_id, c.secondary_account_id, c.run_priority, coalesce$old$;
  replacement := $new$c.account_id, c.secondary_account_id, coalesce$new$;
  IF array_length(string_to_array(body,needle),1) IS DISTINCT FROM 2 THEN RAISE EXCEPTION 'V807 sai điểm vá %',sig; END IF;
  body := replace(body,needle,replacement);
  needle := $old$'runPriority', run_priority$old$;
  replacement := $new$'runPriority', 0$new$;
  IF array_length(string_to_array(body,needle),1) IS DISTINCT FROM 2 THEN RAISE EXCEPTION 'V807 sai điểm vá %',sig; END IF;
  body := replace(body,needle,replacement);
  needle := $old$'runPriorityEnabled', private.aka_agent_run_priority_enabled(p_staff_id, p_organization_id)$old$;
  replacement := $new$'runPriorityEnabled', false$new$;
  IF array_length(string_to_array(body,needle),1) IS DISTINCT FROM 2 THEN RAISE EXCEPTION 'V807 sai điểm vá %',sig; END IF;
  body := replace(body,needle,replacement);
  needle := $old$'priorityCampaigns', coalesce((
      SELECT jsonb_agg(jsonb_build_object('id', pc.id, 'runPriority', pc.run_priority) ORDER BY pc.id)
      FROM (SELECT id, run_priority FROM public.auto_campaigns
            WHERE staff_id = p_staff_id AND organization_id = p_organization_id AND run_priority <> 0
              AND coalesce(is_delete,false) = false ORDER BY id LIMIT 2000) pc
    ), '[]'::jsonb)$old$;
  replacement := $new$'priorityCampaigns', '[]'::jsonb$new$;
  IF array_length(string_to_array(body,needle),1) IS DISTINCT FROM 2 THEN RAISE EXCEPTION 'V807 sai điểm vá %',sig; END IF;
  body := replace(body,needle,replacement);
  EXECUTE body;
  SELECT concat_ws('|',proowner,proacl,proconfig,prosecdef,provolatile) INTO STRICT actual FROM pg_proc WHERE oid = fn;
  IF actual IS DISTINCT FROM attrs OR md5(pg_get_functiondef(fn)) IS DISTINCT FROM md5(body)
     OR md5(body) <> 'ff51612553bd6ded6cdc94b464a798c7' THEN
    RAISE EXCEPTION 'V807 sai hậu kiểm %',sig;
  END IF;
END $patch$;
DROP FUNCTION public.aka_agent_control_set_campaign_run_priority(bigint,bigint,bigint,smallint);
DROP FUNCTION private.aka_agent_run_priority_enabled(bigint,bigint);
DELETE FROM public.auto_system_settings WHERE key = 'campaign.run_priority';
COMMIT;

-- Gỡ chỉ mục và cột trong giao dịch DDL ngắn riêng.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '10s';
DROP INDEX public.idx_auto_campaigns_run_priority;
ALTER TABLE public.auto_campaigns DROP COLUMN run_priority;
COMMIT;
