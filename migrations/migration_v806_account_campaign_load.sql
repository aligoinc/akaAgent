-- V806. Số chiến dịch của từng tài khoản. Ba hàm mới, không thay thân hàm đang chạy.
-- Chỉ áp ngoài giờ làm việc. Gỡ bằng rollback_v806_account_campaign_load.sql.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '10s';

DO $pre$
DECLARE
  existing record;
  col record;
BEGIN
  IF to_regclass('supabase_migrations.schema_migrations') IS NOT NULL THEN
    IF EXISTS (SELECT FROM supabase_migrations.schema_migrations WHERE name LIKE 'migration\_v806\_%') THEN
      RAISE EXCEPTION 'V806 đã có trong sổ migration';
    END IF;
  END IF;
  -- Nguồn hợp lệ duy nhất là chưa có cả ba hàm, kể cả overload.
  SELECT p.oid::regprocedure AS signature, md5(pg_get_functiondef(p.oid)) AS checksum INTO existing
  FROM pg_proc p
  WHERE (p.pronamespace = 'public'::regnamespace AND p.proname IN
           ('aka_agent_control_account_campaign_load', 'aka_agent_desktop_account_campaign_load'))
     OR (p.pronamespace = 'private'::regnamespace AND p.proname = 'aka_agent_account_campaign_load_core')
  LIMIT 1;
  IF FOUND THEN
    RAISE EXCEPTION 'V806 đã có hàm % (md5 %)', existing.signature, existing.checksum;
  END IF;
  IF to_regprocedure('private.aka_agent_desktop_data_context()') IS NULL THEN
    RAISE EXCEPTION 'V806 thiếu hàm xác định phiên Desktop';
  END IF;
  FOR col IN SELECT * FROM (VALUES
    ('schedule_type', 'text'), ('schedule_end_date', 'timestamptz'), ('schedule', 'timestamptz'),
    ('secondary_account_id', 'bigint'), ('parallel_run_enabled', 'boolean')
  ) AS cols(name, typ) LOOP
    IF NOT EXISTS (SELECT FROM pg_attribute WHERE attrelid = 'public.auto_campaigns'::regclass
                   AND attname = col.name AND NOT attisdropped AND atttypid = col.typ::regtype) THEN
      RAISE EXCEPTION 'V806 thiếu hoặc sai kiểu auto_campaigns.%', col.name;
    END IF;
  END LOOP;
END $pre$;

CREATE FUNCTION private.aka_agent_account_campaign_load_core(
  p_staff_id bigint, p_organization_id bigint, p_account_ids bigint[], p_exclude_campaign_id bigint
) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY INVOKER
SET search_path TO pg_catalog, pg_temp
SET statement_timeout TO '10s'
SET timezone TO 'UTC'
AS $function$
DECLARE
  v_now timestamptz := statement_timestamp();
  v_today date := (v_now AT TIME ZONE 'Asia/Ho_Chi_Minh')::date;
  v_accounts jsonb;
BEGIN
  IF cardinality(p_account_ids) > 500 THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'account_campaign_load_too_many_accounts';
  END IF;

  IF cardinality(p_account_ids) > 0 THEN
    WITH owned AS MATERIALIZED (
      SELECT a.id FROM public.auto_accounts a
      WHERE a.id = ANY(p_account_ids) AND a.staff_id = p_staff_id
        AND a.organization_id = p_organization_id AND a.is_delete = false
    ), staff_campaigns AS MATERIALIZED (
      -- Một lần theo auto_campaigns_staff_id_idx, sau đó mới tách vai và ghép với nick.
      SELECT c.id, c.name, coalesce(c.action_id, '') AS action_id, c.status, c.schedule,
             c.account_id, c.secondary_account_id, coalesce(c.parallel_run_enabled, false) AS parallel_run,
             CASE c.status WHEN 'đang chạy' THEN 1 WHEN 'chờ xử lý' THEN 2
                           WHEN 'hoàn thành' THEN 3 ELSE 4 END AS bucket
      FROM public.auto_campaigns c
      WHERE c.staff_id = p_staff_id AND c.organization_id = p_organization_id
        AND c.is_delete = false AND c.id IS DISTINCT FROM p_exclude_campaign_id
        AND EXISTS (SELECT FROM owned)
        AND (c.status IN ('đang chạy', 'chờ xử lý', 'tạm dừng', 'lỗi')
          OR (c.status = 'hoàn thành' AND c.schedule_type IN ('weekly', 'monthly')
            AND (c.schedule_end_date IS NULL OR (c.schedule_end_date AT TIME ZONE 'Asia/Ho_Chi_Minh')::date >= v_today)))
    ), matches AS MATERIALIZED (
      SELECT o.id AS nick, r.is_primary, c.id, c.name, c.action_id, c.status, c.schedule, c.parallel_run, c.bucket
      FROM staff_campaigns c
      CROSS JOIN LATERAL (VALUES (c.account_id, true), (c.secondary_account_id, false)) r(id, is_primary)
      JOIN owned o ON o.id = r.id
    ), actions AS (
      SELECT nick, jsonb_agg(jsonb_build_object(
        'actionId', action_id, 'active', active, 'activeExclusive', exclusive_count
      ) ORDER BY action_id COLLATE "C") AS by_action
      FROM (
        SELECT nick, action_id, count(*) AS active, count(*) FILTER (WHERE NOT parallel_run) AS exclusive_count
        FROM matches WHERE is_primary AND bucket <= 2 GROUP BY nick, action_id
      ) counts GROUP BY nick
    ), totals AS (
      SELECT nick,
        count(*) FILTER (WHERE is_primary AND bucket = 1) AS running,
        count(*) FILTER (WHERE is_primary AND bucket = 2) AS waiting,
        count(*) FILTER (WHERE is_primary AND bucket = 3) AS between_periods,
        count(*) FILTER (WHERE is_primary AND bucket = 4) AS paused,
        count(*) FILTER (WHERE NOT is_primary AND bucket <= 2) AS secondary,
        count(*) AS total,
        jsonb_agg(jsonb_build_object(
          'id', id, 'name', name, 'actionId', action_id, 'status', status, 'schedule', schedule,
          'role', CASE WHEN is_primary THEN 'primary' ELSE 'secondary' END,
          'parallelRun', parallel_run, 'runPriority', 0
        ) ORDER BY position) FILTER (WHERE position <= 5) AS campaigns
      FROM (
        SELECT m.*, row_number() OVER (PARTITION BY nick ORDER BY bucket, schedule NULLS LAST, id) AS position
        FROM matches m
      ) ranked GROUP BY nick
    )
    SELECT jsonb_agg(jsonb_build_object(
      'accountId', o.id, 'running', coalesce(t.running, 0), 'waiting', coalesce(t.waiting, 0),
      'paused', coalesce(t.paused, 0), 'betweenPeriods', coalesce(t.between_periods, 0),
      'secondary', coalesce(t.secondary, 0), 'byAction', coalesce(a.by_action, '[]'::jsonb),
      'campaigns', coalesce(t.campaigns, '[]'::jsonb), 'campaignsTotal', coalesce(t.total, 0)
    ) ORDER BY o.id) INTO v_accounts
    FROM owned o LEFT JOIN totals t ON t.nick = o.id LEFT JOIN actions a ON a.nick = o.id;
  END IF;

  RETURN jsonb_build_object('version', 1, 'generatedAt', v_now, 'runPriorityEnabled', false,
    'accounts', coalesce(v_accounts, '[]'::jsonb), 'priorityCampaigns', '[]'::jsonb);
END
$function$;

CREATE FUNCTION public.aka_agent_control_account_campaign_load(
  p_staff_id bigint, p_organization_id bigint, p_account_ids bigint[], p_exclude_campaign_id bigint DEFAULT NULL
) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path TO pg_catalog, pg_temp
SET statement_timeout TO '10s'
AS $function$
  SELECT private.aka_agent_account_campaign_load_core(p_staff_id, p_organization_id, p_account_ids, p_exclude_campaign_id);
$function$;

CREATE FUNCTION public.aka_agent_desktop_account_campaign_load(
  p_account_ids bigint[], p_exclude_campaign_id bigint DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path TO pg_catalog, pg_temp
SET statement_timeout TO '10s'
AS $function$
DECLARE
  v_staff bigint;
  v_org bigint;
BEGIN
  SELECT ctx.staff_id, ctx.organization_id INTO v_staff, v_org
  FROM private.aka_agent_desktop_data_context() AS ctx LIMIT 1;
  IF v_staff IS NULL OR v_staff <= 0 OR v_org IS NULL THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'account_campaign_load_identity_required';
  END IF;
  RETURN private.aka_agent_account_campaign_load_core(v_staff, v_org, p_account_ids, p_exclude_campaign_id);
END
$function$;

REVOKE ALL ON FUNCTION private.aka_agent_account_campaign_load_core(bigint,bigint,bigint[],bigint),
  public.aka_agent_control_account_campaign_load(bigint,bigint,bigint[],bigint),
  public.aka_agent_desktop_account_campaign_load(bigint[],bigint)
  FROM PUBLIC, anon, authenticated, service_role, aka_agent_desktop;
GRANT EXECUTE ON FUNCTION public.aka_agent_control_account_campaign_load(bigint,bigint,bigint[],bigint) TO service_role;
GRANT EXECUTE ON FUNCTION public.aka_agent_desktop_account_campaign_load(bigint[],bigint) TO aka_agent_desktop, service_role;

DO $post$
DECLARE
  spec record;
  fn pg_proc%ROWTYPE;
BEGIN
  FOR spec IN SELECT * FROM (VALUES
    ('private.aka_agent_account_campaign_load_core(bigint,bigint,bigint[],bigint)', 'ff51612553bd6ded6cdc94b464a798c7', false, false),
    ('public.aka_agent_control_account_campaign_load(bigint,bigint,bigint[],bigint)', '5756201d6cbc61e3e7b2a0b57a88f982', true, false),
    ('public.aka_agent_desktop_account_campaign_load(bigint[],bigint)', '60098ebbaada67b890b126a73755c3c7', true, true)
  ) AS specs(signature, checksum, entrypoint, desktop) LOOP
    SELECT * INTO STRICT fn FROM pg_proc WHERE oid = to_regprocedure(spec.signature);
    IF md5(pg_get_functiondef(fn.oid)) IS DISTINCT FROM spec.checksum
       OR fn.proowner <> current_user::regrole OR fn.prosecdef <> spec.entrypoint OR fn.provolatile <> 's'
       OR NOT coalesce('statement_timeout=10s' = ANY(fn.proconfig), false)
       OR has_function_privilege('anon', fn.oid, 'EXECUTE')
       OR has_function_privilege('authenticated', fn.oid, 'EXECUTE')
       OR has_function_privilege('service_role', fn.oid, 'EXECUTE') <> spec.entrypoint
       OR has_function_privilege('aka_agent_desktop', fn.oid, 'EXECUTE') <> spec.desktop
       OR EXISTS (SELECT FROM aclexplode(fn.proacl) a WHERE a.grantee <> fn.proowner
                  AND (a.is_grantable OR NOT ((spec.entrypoint AND a.grantee = 'service_role'::regrole)
                    OR (spec.desktop AND a.grantee = 'aka_agent_desktop'::regrole)))) THEN
      RAISE EXCEPTION 'V806 sai định nghĩa hoặc quyền của %', spec.signature;
    END IF;
  END LOOP;
END $post$;
COMMIT;
