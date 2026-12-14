-- V780. New readers only. Run with postgres in one transaction outside business hours.
DO $preflight$
BEGIN
  IF EXISTS (SELECT FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
    WHERE (n.nspname='public' AND p.proname IN ('aka_agent_old_phone_campaigns_v1','aka_agent_old_phone_batch_v1'))
       OR (n.nspname='private' AND p.proname='old_phone_sources_v1'))
    OR md5(pg_get_functiondef(to_regprocedure('public.normalize_phone(text)'))) IS DISTINCT FROM 'f6ccb574895043480e6523193f7be007'
    OR md5(pg_get_functiondef(to_regprocedure('private.aka_agent_staff_scope_for_request()'))) IS DISTINCT FROM 'd417807fa9dc08cfecbd6cd0aab7df3e'
    OR md5(pg_get_functiondef(to_regprocedure('public.aka_agent_app_access_separate(bigint)'))) IS DISTINCT FROM '38a487450a871d167f9df67f9a9c393e'
    OR NOT EXISTS (SELECT FROM pg_index WHERE indexrelid=to_regclass('public.idx_auto_campaign_details_automation_status')
                   AND indrelid='public.auto_campaign_details'::regclass AND indisvalid)
  THEN RAISE EXCEPTION 'old_phone_preflight'; END IF;
END
$preflight$;

-- Never take the user's identity from the filter. Desktop also retains table RLS.
CREATE FUNCTION private.old_phone_sources_v1(p_staff_id bigint, p_organization_id bigint, p_request jsonb)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY INVOKER
SET search_path = pg_catalog, pg_temp SET statement_timeout = '60s' SET jit = off
AS $fn$
DECLARE
  first_day date := (p_request->>'from')::date;
  last_day date := (p_request->>'to')::date;
  accounts jsonb;
BEGIN
  IF current_user NOT IN ('aka_agent_desktop','service_role')
     OR (current_user='aka_agent_desktop' AND private.aka_agent_staff_scope_for_request() IS DISTINCT FROM p_staff_id)
     OR coalesce(p_staff_id,0)<=0 OR coalesce(p_organization_id,0)<=0 THEN
    RAISE EXCEPTION 'old_phone_scope' USING ERRCODE='42501';
  END IF;
  IF first_day IS NULL OR last_day IS NULL OR last_day-first_day NOT BETWEEN 0 AND 89
     OR last_day > (now() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date THEN
    RAISE EXCEPTION 'old_phone_dates' USING ERRCODE='22023';
  END IF;
  SELECT coalesce(jsonb_agg(jsonb_build_object('id',a.id,'name',coalesce(a.name,'')) ORDER BY a.id),'[]')
    INTO accounts
  FROM public.auto_accounts a
  WHERE a.staff_id=p_staff_id AND a.organization_id=p_organization_id AND a.flatform_type='zalo'
    AND a.is_delete IS NOT TRUE AND (a.is_aka_agent_enabled OR NOT public.aka_agent_app_access_separate(p_organization_id))
    AND (NOT (p_request ? 'accountIds') OR a.id IN (SELECT x::bigint FROM jsonb_array_elements_text(p_request->'accountIds') x));
  IF p_request ? 'accountIds' AND (accounts='[]' OR jsonb_array_length(accounts) IS DISTINCT FROM jsonb_array_length(p_request->'accountIds')) THEN
    RAISE EXCEPTION 'old_phone_account' USING ERRCODE='42501';
  END IF;
  RETURN accounts;
END
$fn$;

CREATE FUNCTION public.aka_agent_old_phone_campaigns_v1(p_staff_id bigint, p_organization_id bigint, p_request jsonb)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY INVOKER
SET search_path = pg_catalog, pg_temp SET statement_timeout = '60s' SET jit = off
AS $fn$
DECLARE
  accounts jsonb := private.old_phone_sources_v1(p_staff_id,p_organization_id,p_request);
  result jsonb;
BEGIN
  WITH matches AS MATERIALIZED (
    SELECT c.id,c.name,c.account_id,c.action_id,c.created_at,c.status,c.is_delete
    FROM public.auto_campaigns c
    WHERE c.staff_id=p_staff_id AND c.organization_id=p_organization_id
      AND c.account_id IN (SELECT (x->>'id')::bigint FROM jsonb_array_elements(accounts) x)
      AND c.action_id LIKE 'zalo\_message\_%'
      AND c.created_at >= (p_request->>'from')::date::timestamp AT TIME ZONE 'Asia/Ho_Chi_Minh'
      AND c.created_at < ((p_request->>'to')::date+1)::timestamp AT TIME ZONE 'Asia/Ho_Chi_Minh'
      AND strpos(lower(coalesce(c.name,'')),lower(coalesce(p_request->>'search','')))>0
      AND CASE coalesce(p_request->>'kind','all')
        WHEN 'all' THEN true WHEN 'deleted' THEN c.is_delete
        WHEN 'other' THEN c.action_id IN ('zalo_message_group_member','zalo_message_stranger')
        ELSE c.action_id=p_request->>'kind' END
      AND (coalesce(p_request->>'status','')='' OR
        (CASE WHEN c.is_delete THEN 'đã xoá' ELSE c.status END)=p_request->>'status')
  ), page AS (
    SELECT * FROM matches ORDER BY created_at DESC,id DESC OFFSET coalesce((p_request->>'offset')::int,0) LIMIT 50
  )
  SELECT jsonb_build_object('accounts',accounts,'total',(SELECT count(*) FROM matches),
    'rows',coalesce(jsonb_agg(jsonb_build_object('id',p.id,'name',coalesce(p.name,''),'accountId',p.account_id,
      'kind',p.action_id,'status',CASE WHEN p.is_delete THEN 'đã xoá' ELSE p.status END,
      'size',(SELECT count(*) FROM public.auto_campaign_input_data i WHERE i.campaign_id=p.id AND i.is_delete=false))
      ORDER BY p.created_at DESC,p.id DESC),'[]')) INTO result
  FROM page p;
  RETURN result;
END
$fn$;

CREATE FUNCTION public.aka_agent_old_phone_batch_v1(p_staff_id bigint, p_organization_id bigint, p_request jsonb)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY INVOKER
SET search_path = pg_catalog, pg_temp SET statement_timeout = '60s' SET jit = off
AS $fn$
DECLARE
  accounts jsonb := private.old_phone_sources_v1(p_staff_id,p_organization_id,p_request);
  sources bigint[] := ARRAY(SELECT (x->>'id')::bigint FROM jsonb_array_elements(accounts) x);
  chosen bigint[] := ARRAY(SELECT x::bigint FROM jsonb_array_elements_text(p_request->'campaignIds') x);
  cur jsonb := p_request->'cursor';
  snapshot_at timestamptz := coalesce((cur->>'snapshot')::timestamptz,now());
  after_campaign bigint := (cur->>'campaign')::bigint;
  after_date timestamptz := (cur->>'created')::timestamptz;
  next_cursor jsonb;
  c record;
  parts jsonb[] := '{}';
  part jsonb;
  remaining int := 5000;
  total int := 0;
  done int := coalesce((cur->>'done')::int,0);
  customer_campaigns int := coalesce((cur->>'customerCampaigns')::int,0);
  counted boolean;
  has_more boolean;
  result jsonb;
BEGIN
  -- Only campaigns are date-filtered. Keep the (campaign, detail) keyset at microsecond precision.
  FOR c IN
    SELECT cp.id,cp.name,cp.created_at,count(*) OVER () AS n FROM public.auto_campaigns cp
    WHERE cp.staff_id=p_staff_id AND cp.organization_id=p_organization_id
      AND cp.account_id=ANY(sources) AND cp.action_id LIKE 'zalo\_message\_%'
      AND cp.created_at >= (p_request->>'from')::date::timestamp AT TIME ZONE 'Asia/Ho_Chi_Minh'
      AND cp.created_at < ((p_request->>'to')::date+1)::timestamp AT TIME ZONE 'Asia/Ho_Chi_Minh'
      AND cp.created_at <= snapshot_at AND (cardinality(chosen)=0 OR cp.id=ANY(chosen))
    ORDER BY cp.created_at DESC,cp.id DESC
  LOOP
    total := c.n;
    CONTINUE WHEN after_campaign IS NOT NULL AND (c.created_at,c.id)>(after_date,after_campaign);
    -- The leading key is always campaign_id. The sender is checked after the index lookup.
    WITH sent AS MATERIALIZED (
      SELECT d.id,d.created_at,d.account_id,d.input_data_id,d.data->'target' AS target
      FROM public.auto_campaign_details d
      WHERE d.campaign_id=c.id AND d.status='thành công' AND d.is_delete=false
        AND d.action_code IN ('zalo_message_friend','zalo_message_stranger')
        AND d.account_id+0=ANY(sources)
        AND d.created_at<=snapshot_at
        AND (c.id IS DISTINCT FROM after_campaign OR (d.created_at,d.id)<((cur->>'at')::timestamptz,(cur->>'id')::bigint))
      ORDER BY d.created_at DESC,d.id DESC LIMIT remaining+1
    )
    SELECT jsonb_agg(jsonb_build_object('id',s.id,'at',s.created_at,'sender',s.account_id,
      'campaign',coalesce(c.name,''),'phone',public.normalize_phone(coalesce(nullif(trim(s.target->>'phone'),''),
        nullif(trim(s.target#>>'{raw,inputData,phone}'),''),nullif(trim(i.phone),''),ct.phone)),
      'name',coalesce(nullif(trim(s.target->>'displayName'),''),nullif(trim(i.name),''),ct.name,
                      s.target->>'originalName',s.target#>>'{raw,inputData,name}',''),
      'tags',CASE WHEN jsonb_typeof(ct.extra_data->'zaloTagNames')='array' THEN ct.extra_data->'zaloTagNames' ELSE '[]'::jsonb END)
      ORDER BY s.created_at DESC,s.id DESC) INTO part
    FROM sent s
    LEFT JOIN LATERAL (
      SELECT inp.phone,inp.name FROM public.auto_campaign_input_data inp
      WHERE inp.id=s.input_data_id AND inp.campaign_id=c.id
        AND (nullif(trim(s.target->>'phone'),'') IS NULL OR nullif(trim(s.target->>'displayName'),'') IS NULL)
      LIMIT 1
    ) i ON true
    LEFT JOIN LATERAL (
      SELECT a.phone,a.name,a.extra_data FROM public.auto_account_contacts a
      WHERE a.staff_id+0=p_staff_id AND a.organization_id+0=p_organization_id AND a.account_id=s.account_id
        AND a.contact_type='person' AND a.is_delete=false AND a.uid=s.target->>'uid' LIMIT 1
    ) ct ON true;
    -- Count a source as soon as it contributes a valid phone, even across a mid-campaign cursor.
    -- Discard the lookahead row first. Empty campaigns only advance the progress counter.
    has_more := jsonb_array_length(part)>remaining;
    IF has_more THEN part := part - remaining; END IF;
    counted := coalesce(c.id=after_campaign AND (cur->>'counted')::boolean,false);
    IF NOT counted AND EXISTS (SELECT FROM jsonb_array_elements(part) v WHERE v->>'phone' ~ '^0[35789][0-9]{8}$') THEN
      counted := true;
      customer_campaigns := customer_campaigns+1;
    END IF;
    IF has_more THEN
      next_cursor := jsonb_build_object('campaign',c.id,'created',c.created_at,'snapshot',snapshot_at,
        'at',part->-1->>'at','id',part->-1->>'id','done',done);
      parts := array_append(parts,part);
      EXIT;
    END IF;
    done := done+1;
    IF part IS NOT NULL THEN
      parts := array_append(parts,part);
      remaining := remaining-jsonb_array_length(part);
    END IF;
    IF remaining=0 THEN
      IF done<total THEN
        next_cursor := jsonb_build_object('campaign',c.id,'created',c.created_at,'snapshot',snapshot_at,
          'at',part->-1->>'at','id',part->-1->>'id','done',done-1);
      END IF;
      EXIT;
    END IF;
  END LOOP;
  IF cardinality(chosen)>0 AND total<>cardinality(chosen) THEN
    RAISE EXCEPTION 'old_phone_campaign' USING ERRCODE='42501';
  END IF;
  IF next_cursor IS NOT NULL THEN
    next_cursor := next_cursor || jsonb_build_object('customerCampaigns',customer_campaigns,'counted',counted);
  END IF;
  WITH hits AS MATERIALIZED (
    SELECT x->>'phone' phone,x->>'name' AS name,(x->>'at')::timestamptz AS at,(x->>'id')::bigint AS id,
      (x->>'sender')::bigint AS sender,x->>'campaign' AS campaign,x->'tags' AS tags
    FROM unnest(parts) p CROSS JOIN LATERAL jsonb_array_elements(p) x
  ), grouped AS (
    SELECT phone,count(*) AS count,array_agg(DISTINCT sender) AS senders,
      max(at) AS last_at,(array_agg(id ORDER BY at DESC,id DESC))[1] AS last_id,
      (array_agg(campaign ORDER BY at DESC,id DESC))[1] AS campaign,
      coalesce((array_agg(name ORDER BY at DESC,id DESC) FILTER (WHERE name<>''))[1],'') AS name,
      array_agg(tags) AS labels
    FROM hits WHERE phone ~ '^0[35789][0-9]{8}$' GROUP BY phone
  )
  SELECT jsonb_build_object('accounts',accounts,'total',total,'done',done,'cursor',next_cursor,
    'asOf',snapshot_at,'customerCampaigns',customer_campaigns,'messages',(SELECT count(*) FROM hits),
    'missing',(SELECT count(*) FROM hits WHERE phone IS NULL OR phone !~ '^0[35789][0-9]{8}$'),
    'rows',coalesce(jsonb_agg(jsonb_build_object('phone',phone,'name',name,'count',count,'senderIds',senders,
      'lastAt',last_at,'lastId',last_id::text,'campaign',campaign,
      'tags',ARRAY(SELECT DISTINCT tag FROM unnest(labels) j CROSS JOIN LATERAL jsonb_array_elements_text(j) tag))
      ORDER BY last_at DESC,last_id DESC),'[]')) INTO result FROM grouped;
  RETURN result;
END
$fn$;

REVOKE ALL ON FUNCTION private.old_phone_sources_v1(bigint,bigint,jsonb) FROM PUBLIC, anon, authenticated, aka_agent_chat_api;
GRANT EXECUTE ON FUNCTION private.old_phone_sources_v1(bigint,bigint,jsonb) TO aka_agent_desktop, service_role;
REVOKE ALL ON FUNCTION public.aka_agent_old_phone_campaigns_v1(bigint,bigint,jsonb) FROM PUBLIC, anon, authenticated, aka_agent_chat_api;
GRANT EXECUTE ON FUNCTION public.aka_agent_old_phone_campaigns_v1(bigint,bigint,jsonb) TO aka_agent_desktop, service_role;
REVOKE ALL ON FUNCTION public.aka_agent_old_phone_batch_v1(bigint,bigint,jsonb) FROM PUBLIC, anon, authenticated, aka_agent_chat_api;
GRANT EXECUTE ON FUNCTION public.aka_agent_old_phone_batch_v1(bigint,bigint,jsonb) TO aka_agent_desktop, service_role;

DO $verify$
DECLARE f record; p pg_proc;
BEGIN
  FOR f IN SELECT * FROM (VALUES
    ('private.old_phone_sources_v1(bigint,bigint,jsonb)','9e855922c51b42c95761a439ae99e1dd'),
    ('public.aka_agent_old_phone_campaigns_v1(bigint,bigint,jsonb)','3ad09b27766ed5aa0c0749f7c558ddc1'),
    ('public.aka_agent_old_phone_batch_v1(bigint,bigint,jsonb)','3480867c84171ab50a980d998baca20c')
  ) AS t(sig,checksum) LOOP
    SELECT * INTO STRICT p FROM pg_proc WHERE oid=to_regprocedure(f.sig);
    IF md5(pg_get_functiondef(p.oid)) IS DISTINCT FROM f.checksum OR p.prosecdef OR p.provolatile<>'s'
       OR pg_get_userbyid(p.proowner)<>'postgres'
       OR p.proconfig IS DISTINCT FROM ARRAY['search_path=pg_catalog, pg_temp','statement_timeout=60s','jit=off']
       OR NOT has_function_privilege('aka_agent_desktop',p.oid,'execute')
       OR NOT has_function_privilege('service_role',p.oid,'execute')
       OR EXISTS (SELECT FROM aclexplode(p.proacl) a WHERE a.grantee NOT IN
         ('postgres'::regrole,'aka_agent_desktop'::regrole,'service_role'::regrole) OR a.is_grantable)
       OR has_function_privilege('anon',p.oid,'execute') OR has_function_privilege('authenticated',p.oid,'execute')
       OR has_function_privilege('aka_agent_chat_api',p.oid,'execute')
    THEN RAISE EXCEPTION 'old_phone_drift %',f.sig; END IF;
  END LOOP;
END
$verify$;
