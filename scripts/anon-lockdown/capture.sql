-- Chụp metadata quyền của schema public để dựng V717–V720 (chỉ đọc).
-- Không lấy dữ liệu khách, không lấy thân hàm (chỉ md5 của pg_get_functiondef).
-- Chạy: supabase db query --linked --workdir <checkout akaAgent> -f <đường dẫn tuyệt đối tới file này> -o json
WITH
rel AS (
  SELECT c.oid, c.relname, c.relkind, pg_catalog.pg_get_userbyid(c.relowner) AS owner,
         c.relacl, c.relrowsecurity, c.relforcerowsecurity, c.reloptions,
         pg_catalog.pg_total_relation_size(c.oid) AS bytes, greatest(c.reltuples, 0)::bigint AS est_rows
  FROM pg_catalog.pg_class c
  JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'public' AND c.relkind IN ('r','p','v','m','f','S')
),
fn AS (
  SELECT p.oid, p.proname, p.prokind, pg_catalog.pg_get_userbyid(p.proowner) AS owner, p.prosecdef,
         p.provolatile, p.proconfig, p.proacl, p.prorettype = 'pg_catalog.trigger'::pg_catalog.regtype AS is_trigger,
         EXISTS (SELECT 1 FROM pg_catalog.pg_depend d
                 WHERE d.classid = 'pg_catalog.pg_proc'::pg_catalog.regclass AND d.objid = p.oid AND d.deptype = 'e') AS extension
  FROM pg_catalog.pg_proc p
  JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname = 'public' AND p.prokind IN ('f','p')
)
SELECT pg_catalog.jsonb_build_object(
  'captured_at', pg_catalog.statement_timestamp(),
  'server_version', pg_catalog.current_setting('server_version'),
  'database', pg_catalog.current_database(),
  'roles', (SELECT pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
              'name', r.rolname, 'super', r.rolsuper, 'bypassrls', r.rolbypassrls, 'inherit', r.rolinherit,
              'login', r.rolcanlogin, 'config', r.rolconfig) ORDER BY r.rolname)
            FROM pg_catalog.pg_roles r),
  'authenticator_members', (SELECT pg_catalog.jsonb_agg(pg_catalog.pg_get_userbyid(m.roleid) ORDER BY 1)
            FROM pg_catalog.pg_auth_members m WHERE m.member = 'authenticator'::pg_catalog.regrole),
  'schemas', (SELECT pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('name', n.nspname, 'acl', n.nspacl::text) ORDER BY n.nspname)
            FROM pg_catalog.pg_namespace n WHERE n.nspname IN ('public','private','extensions','aka_message_private')),
  'default_acls', (SELECT pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
              'role', pg_catalog.pg_get_userbyid(d.defaclrole), 'schema', n.nspname, 'type', d.defaclobjtype, 'acl', d.defaclacl::text)
              ORDER BY pg_catalog.pg_get_userbyid(d.defaclrole), n.nspname, d.defaclobjtype)
            FROM pg_catalog.pg_default_acl d LEFT JOIN pg_catalog.pg_namespace n ON n.oid = d.defaclnamespace),
  'pre_request', (SELECT pg_catalog.jsonb_build_object('signature', p.oid::pg_catalog.regprocedure::text,
              'md5', pg_catalog.md5(pg_catalog.pg_get_functiondef(p.oid)), 'acl', p.proacl::text, 'secdef', p.prosecdef)
            FROM pg_catalog.pg_proc p WHERE p.oid = 'public.aka_agent_block_denied_ip_request()'::pg_catalog.regprocedure),
  'relations', (SELECT pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
              'name', rel.relname, 'kind', rel.relkind, 'owner', rel.owner, 'acl', rel.relacl::text,
              'rls', rel.relrowsecurity, 'force_rls', rel.relforcerowsecurity, 'options', rel.reloptions,
              'bytes', rel.bytes, 'est_rows', rel.est_rows,
              'anon', (SELECT pg_catalog.jsonb_object_agg(x.p, CASE WHEN rel.relkind = 'S'
                         THEN pg_catalog.has_sequence_privilege('anon', rel.oid, x.p)
                         ELSE pg_catalog.has_table_privilege('anon', rel.oid, x.p) END)
                       FROM unnest(CASE WHEN rel.relkind = 'S' THEN ARRAY['SELECT','UPDATE','USAGE']
                         ELSE ARRAY['SELECT','INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER','MAINTAIN'] END) AS x(p)),
              'authenticated', (SELECT pg_catalog.jsonb_object_agg(x.p, CASE WHEN rel.relkind = 'S'
                         THEN pg_catalog.has_sequence_privilege('authenticated', rel.oid, x.p)
                         ELSE pg_catalog.has_table_privilege('authenticated', rel.oid, x.p) END)
                       FROM unnest(CASE WHEN rel.relkind = 'S' THEN ARRAY['SELECT','UPDATE','USAGE']
                         ELSE ARRAY['SELECT','INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER','MAINTAIN'] END) AS x(p)),
              'column_acls', (SELECT COALESCE(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('column', a.attname, 'acl', a.attacl::text) ORDER BY a.attnum), '[]')
                       FROM pg_catalog.pg_attribute a WHERE a.attrelid = rel.oid AND a.attnum > 0 AND NOT a.attisdropped AND a.attacl IS NOT NULL),
              'sequence_users', CASE WHEN rel.relkind = 'S' THEN (
                       SELECT COALESCE(pg_catalog.jsonb_agg(DISTINCT t.relname), '[]')
                       FROM pg_catalog.pg_depend d JOIN pg_catalog.pg_class t ON t.oid = d.refobjid
                       WHERE d.classid = 'pg_catalog.pg_class'::pg_catalog.regclass AND d.objid = rel.oid AND d.deptype IN ('a','i')) END,
              'default_sequence_users', CASE WHEN rel.relkind = 'S' THEN (
                       SELECT COALESCE(pg_catalog.jsonb_agg(DISTINCT t.relname), '[]')
                       FROM pg_catalog.pg_attrdef ad JOIN pg_catalog.pg_class t ON t.oid = ad.adrelid
                       JOIN pg_catalog.pg_depend d ON d.classid = 'pg_catalog.pg_attrdef'::pg_catalog.regclass AND d.objid = ad.oid AND d.refobjid = rel.oid) END,
              'policies', (SELECT COALESCE(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('name', p.policyname, 'cmd', p.cmd, 'roles', p.roles,
                         'permissive', p.permissive, 'qual', p.qual, 'with_check', p.with_check) ORDER BY p.policyname), '[]')
                       FROM pg_catalog.pg_policies p WHERE p.schemaname = 'public' AND p.tablename = rel.relname),
              'view_md5', CASE WHEN rel.relkind IN ('v','m') THEN pg_catalog.md5(pg_catalog.pg_get_viewdef(rel.oid, true)) END,
              'in_realtime_publication', EXISTS (SELECT 1 FROM pg_catalog.pg_publication_tables pt
                       WHERE pt.schemaname = 'public' AND pt.tablename = rel.relname)
            ) ORDER BY rel.relname) FROM rel),
  'functions', (SELECT pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
              'name', fn.proname, 'signature', 'public.' || fn.proname || '(' || pg_catalog.pg_get_function_identity_arguments(fn.oid) || ')',
              'regprocedure', fn.oid::pg_catalog.regprocedure::text,
              'result', pg_catalog.pg_get_function_result(fn.oid), 'kind', fn.prokind, 'owner', fn.owner,
              'secdef', fn.prosecdef, 'volatility', fn.provolatile, 'config', fn.proconfig, 'acl', fn.proacl::text,
              'md5', pg_catalog.md5(pg_catalog.pg_get_functiondef(fn.oid)), 'is_trigger', fn.is_trigger, 'extension', fn.extension,
              'anon_execute', pg_catalog.has_function_privilege('anon', fn.oid, 'EXECUTE'),
              'authenticated_execute', pg_catalog.has_function_privilege('authenticated', fn.oid, 'EXECUTE')
            ) ORDER BY fn.proname, fn.oid::pg_catalog.regprocedure::text) FROM fn)
) AS capture;
