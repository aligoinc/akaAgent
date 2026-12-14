CREATE OR REPLACE FUNCTION private.aka_agent_zalo_same_nick_accounts(p_account bigint)
 RETURNS bigint[]
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
 -- V657: tài khoản cùng tổ chức đăng nhập cùng nick Zalo với p_account (kể cả chính nó). Zalo ID riêng chỉ có nghĩa trong một nick, nên
 -- hai tài khoản cùng nick so thẳng Zalo ID riêng được (không cần Global ID). Nick: zalo_accounts.zalo_uid (Desktop) / chat_zalo_account.zalo_id (Fly).
 WITH me AS (
  SELECT a.organization_id org, za.zalo_uid zuid, ca.zalo_id czid FROM public.auto_accounts a
   LEFT JOIN public.zalo_accounts za ON za.id=a.zalo_account_id
   LEFT JOIN public.chat_zalo_account_organization ao ON ao.auto_account_id=a.id
   LEFT JOIN public.chat_zalo_account ca ON ca.id=ao.chat_zalo_account_id
  WHERE a.id=p_account)
 SELECT COALESCE(array_agg(DISTINCT x.id ORDER BY x.id),ARRAY[p_account]) FROM (
  SELECT p_account id
  UNION ALL
  SELECT a.id FROM me JOIN public.zalo_accounts za ON za.zalo_uid IN (NULLIF(btrim(me.zuid),''),NULLIF(btrim(me.czid),''))
   JOIN public.auto_accounts a ON a.zalo_account_id=za.id AND a.organization_id=me.org
  UNION ALL
  SELECT ao.auto_account_id FROM me JOIN public.chat_zalo_account ca ON ca.zalo_id IN (NULLIF(btrim(me.zuid),''),NULLIF(btrim(me.czid),''))
   JOIN public.chat_zalo_account_organization ao ON ao.chat_zalo_account_id=ca.id AND ao.organization_id=me.org
 ) x WHERE x.id IS NOT NULL;
$function$
