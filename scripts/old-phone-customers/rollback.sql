DO $verify$
DECLARE f record; p pg_proc;
BEGIN
  FOR f IN SELECT * FROM (VALUES
    ('private.old_phone_sources_v1(bigint,bigint,jsonb)','9e855922c51b42c95761a439ae99e1dd'),
    ('public.aka_agent_old_phone_campaigns_v1(bigint,bigint,jsonb)','3ad09b27766ed5aa0c0749f7c558ddc1'),
    ('public.aka_agent_old_phone_batch_v1(bigint,bigint,jsonb)','cc213b46e9593367b5bb87bc8411d3ef')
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
DROP FUNCTION public.aka_agent_old_phone_batch_v1(bigint,bigint,jsonb);
DROP FUNCTION public.aka_agent_old_phone_campaigns_v1(bigint,bigint,jsonb);
DROP FUNCTION private.old_phone_sources_v1(bigint,bigint,jsonb);
