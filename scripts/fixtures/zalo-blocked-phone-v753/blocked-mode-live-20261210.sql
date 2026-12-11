CREATE OR REPLACE FUNCTION private.aka_agent_campaign_blocked_mode()
 RETURNS text
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE v text; j jsonb;
BEGIN
  SELECT s.value INTO v FROM public.auto_system_settings s
   WHERE s.key = 'campaign.skip_blocked_by_account' AND s.is_active IS TRUE LIMIT 1;
  v := lower(regexp_replace(coalesce(v, ''), '^[[:space:]]+|[[:space:]]+$', '', 'g'));
  IF v IN ('off', 'false') THEN RETURN 'off'; END IF;
  IF left(v, 1) IN ('{', '"') THEN
    BEGIN
      j := v::jsonb;
    EXCEPTION WHEN others THEN
      RETURN 'on';
    END;
    IF jsonb_typeof(j) = 'string' AND (j #>> '{}') IN ('off', 'false') THEN RETURN 'off'; END IF;
    IF jsonb_typeof(j) = 'object' AND (j->'enabled' = 'false'::jsonb OR j->>'mode' = 'off' OR j->>'audience' = 'off') THEN RETURN 'off'; END IF;
  END IF;
  RETURN 'on';
END
$function$
