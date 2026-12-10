CREATE OR REPLACE FUNCTION private.aka_agent_uid_guard_norm(p_uid text)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'pg_catalog'
AS $function$
  -- Bỏ mọi khoảng trắng (bộ ký tự như \s của JavaScript, cộng zero-width space) và một đuôi "_0" (một số dòng zalo_users ghi UID kèm đuôi này).
  SELECT NULLIF(regexp_replace(regexp_replace(coalesce(p_uid, ''), E'[\\s\u00a0\u1680\u2000-\u200b\u2028\u2029\u202f\u205f\u3000\ufeff]+', '', 'g'), '_0$', ''), '')
$function$
