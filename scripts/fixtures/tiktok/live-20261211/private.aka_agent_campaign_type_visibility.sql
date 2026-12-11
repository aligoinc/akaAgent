CREATE OR REPLACE FUNCTION private.aka_agent_campaign_type_visibility(p_staff_id bigint, p_organization_id bigint, p_access jsonb, p_surface text, p_operation text, p_changes jsonb, p_include_catalog boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
 SET statement_timeout TO '10s'
 SET lock_timeout TO '5s'
AS $function$
DECLARE
  v_staff public.org_staff%ROWTYPE;
  v_result jsonb;
  v_catalog jsonb;
BEGIN
  SELECT * INTO v_staff FROM public.org_staff
    WHERE id=p_staff_id AND organization_id=p_organization_id AND is_active=true AND deleted_at IS NULL;
  IF NOT FOUND OR NOT public.aka_agent_staff_time_allowed(p_staff_id) THEN RAISE EXCEPTION 'visibility_access_denied'; END IF;
  IF p_operation IS NULL OR p_operation NOT IN ('get','patch') OR p_surface NOT IN ('desktop','web')
    OR jsonb_typeof(p_access) IS DISTINCT FROM 'object' OR p_include_catalog IS NULL
  THEN RAISE EXCEPTION 'visibility_invalid_request'; END IF;
  IF p_operation='patch' THEN
    IF v_staff.is_admin IS DISTINCT FROM true THEN RAISE EXCEPTION 'visibility_access_denied'; END IF;
    IF jsonb_typeof(p_changes) IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'visibility_invalid_changes'; END IF;
    IF jsonb_array_length(p_changes) NOT BETWEEN 1 AND 1000 THEN RAISE EXCEPTION 'visibility_invalid_changes'; END IF;
    IF EXISTS(SELECT 1 FROM jsonb_array_elements(p_changes) x WHERE jsonb_typeof(x)<>'object'
      OR jsonb_typeof(x->'actionId') IS DISTINCT FROM 'string' OR jsonb_typeof(x->'visible') IS DISTINCT FROM 'boolean'
      OR length(x->>'actionId')>100 OR (x->>'actionId') !~ '^[a-z][a-z0-9_]*$')
    THEN RAISE EXCEPTION 'visibility_invalid_changes'; END IF;
    IF EXISTS(SELECT 1 FROM jsonb_array_elements(p_changes) x CROSS JOIN LATERAL jsonb_object_keys(x) k
      WHERE k NOT IN ('actionId','visible'))
      OR (SELECT count(DISTINCT x->>'actionId') FROM jsonb_array_elements(p_changes) x)<>jsonb_array_length(p_changes)
      OR EXISTS(SELECT 1 FROM jsonb_array_elements(p_changes) x WHERE NOT EXISTS(
        SELECT 1 FROM private.aka_agent_campaign_visibility_actions(p_access,p_surface) a WHERE a.id=x->>'actionId'))
    THEN RAISE EXCEPTION 'visibility_invalid_action'; END IF;
    INSERT INTO public.auto_campaign_type_visibility(organization_id) VALUES(p_organization_id) ON CONFLICT DO NOTHING;
    -- The UPDATE's row lock merges each patch against the latest committed array.
    UPDATE public.auto_campaign_type_visibility v SET hidden_action_ids=ARRAY(
      SELECT DISTINCT id FROM (
        SELECT unnest(v.hidden_action_ids) id
        UNION ALL SELECT x->>'actionId' FROM jsonb_array_elements(p_changes) x WHERE x->'visible'='false'::jsonb
      ) ids WHERE NOT EXISTS(SELECT 1 FROM jsonb_array_elements(p_changes) x
        WHERE x->>'actionId'=ids.id AND x->'visible'='true'::jsonb) ORDER BY id
    ),revision=v.revision+1,updated_by=p_staff_id,updated_at=clock_timestamp()
    WHERE v.organization_id=p_organization_id;
  END IF;
  v_result:=private.aka_agent_campaign_visibility_snapshot(p_staff_id,p_organization_id);
  IF p_include_catalog THEN
    WITH actions AS MATERIALIZED (
      SELECT * FROM private.aka_agent_campaign_visibility_actions(p_access,p_surface)
    ), counts AS (
      SELECT c.action_id,count(*) n FROM public.auto_campaigns c
      JOIN actions act ON act.id=c.action_id
      JOIN public.auto_accounts a ON a.id=c.account_id AND a.staff_id=p_staff_id AND a.organization_id=p_organization_id
      WHERE c.staff_id=p_staff_id AND c.organization_id=p_organization_id AND c.is_delete=false
        AND (p_surface<>'web' OR a.flatform_type='sms' OR
          (a.flatform_type='zalo' AND a.is_zalo_show_web=false AND a.is_zalo_server=true))
        AND (p_surface<>'desktop' OR a.flatform_type<>'zalo'
          OR coalesce((p_access->>CASE WHEN a.is_zalo_show_web IS TRUE THEN 'web' WHEN a.is_zalo_server IS TRUE THEN 'server' ELSE 'qr' END)::boolean,false))
      GROUP BY c.action_id
    )
    SELECT coalesce(jsonb_agg(jsonb_build_object('id',a.id,'name',a.name,'platform',a.platform,
      'campaignCount',coalesce(c.n,0)) ORDER BY a.platform,a.id),'[]'::jsonb) INTO v_catalog
    FROM actions a LEFT JOIN counts c ON c.action_id=a.id;
    v_result:=v_result||jsonb_build_object('catalog',v_catalog);
  END IF;
  RETURN v_result;
END;
$function$
