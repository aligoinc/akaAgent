CREATE OR REPLACE FUNCTION private.aka_agent_notification_clean_email(p_email text)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'pg_catalog'
AS $function$
  select nullif(lower(btrim(p_email, E' \t\n\r ​')), '')
$function$
