#!/usr/bin/env python3
"""Kiểm V717–V721 + rollback trên PostgreSQL 17 cục bộ dựng từ capture production. Không đụng production.

Fixture: đủ role, ~940 relation public (bảng giả cột id), ACL/RLS đúng capture, hàm trong phạm vi dựng lại bằng
định nghĩa production thật (md5 pg_get_functiondef phải khớp để preflight qua), event trigger pgrst_ddl_watch/
pgrst_drop_watch như production để đo NOTIFY pgrst.

Cần:
  PGBIN               thư mục bin PostgreSQL 17 (mặc định /opt/homebrew/opt/postgresql@17/bin)
  ANON_LOCKDOWN_DEFS  định nghĩa hàm production (ngoài Git), tạo bằng scripts/anon-lockdown/capture-defs.sql
                      (mặc định ~/.codex/audits/anon-lockdown-20261204/function-defs.json)
Ghi biên nhận: migrations/snapshots/anon-lockdown-20261204/local-test.json
"""
import hashlib
import json
import os
import pathlib
import re
import shutil
import socket
import subprocess
import sys
import tempfile
import time

os.environ['LC_ALL'] = 'C'  # postmaster trên macOS cần locale hợp lệ, nếu không dừng với 'became multithreaded'
ROOT = pathlib.Path(__file__).resolve().parents[2]
SNAP = ROOT / 'migrations/snapshots/anon-lockdown-20261204'
MIG = ROOT / 'migrations'
PGBIN = pathlib.Path(os.environ.get('PGBIN', '/opt/homebrew/opt/postgresql@17/bin'))
DEFS = pathlib.Path(os.environ.get('ANON_LOCKDOWN_DEFS',
                                   os.path.expanduser('~/.codex/audits/anon-lockdown-20261204/function-defs.json')))
cap = json.loads((SNAP / 'capture.json').read_text())
plan = json.loads((SNAP / 'plan.json').read_text())
scope = json.loads((SNAP / 'scope.json').read_text())
defs = json.loads(DEFS.read_text())

FILES = {k: MIG / v for k, v in {
    'v717': 'migration_v717_anon_lockdown_p1_unused.sql', 'rb717': 'rollback_v717_anon_lockdown_p1_unused.sql',
    'v718': 'migration_v718_anon_default_privileges.sql', 'rb718': 'rollback_v718_anon_default_privileges.sql',
    'v719': 'migration_v719_legacy_rest_roles.sql', 'rb719': 'rollback_v719_legacy_rest_roles.sql',
    'v720': 'migration_v720_anon_lockdown_p2_used.sql', 'rb720': 'rollback_v720_anon_lockdown_p2_used.sql',
    'v721': 'migration_v721_draft_tables_archive.sql', 'rb721': 'rollback_v721_draft_tables_archive.sql'}.items()}

tmp = pathlib.Path(tempfile.mkdtemp(prefix='anon-lockdown-'))
with socket.socket() as s:
    s.bind(('127.0.0.1', 0))
    PORT = str(s.getsockname()[1])
results = []


def ident(x):
    return '"' + x.replace('"', '""') + '"'


def check(name, cond, detail=''):
    results.append({'test': name, 'ok': bool(cond), 'detail': detail})
    print(('PASS ' if cond else 'FAIL ') + name + (f' — {detail}' if detail and not cond else ''))
    return cond


_n = [0]


def psql(*parts, db='fixture', user='fixture_admin', flags=()):
    """parts: ('c', sql) | ('f', path), chạy tuần tự trong MỘT phiên. Trả (rc, stdout+stderr).
    SQL dài được ghi ra tệp tạm để không vượt giới hạn dòng lệnh."""
    cmd = [str(PGBIN / 'psql'), '-X', '-q', '-v', 'ON_ERROR_STOP=1', *flags, '-h', str(tmp), '-p', PORT, '-U', user, '-d', db]
    for kind, val in parts:
        if kind == 'c' and len(val) > 4000:
            _n[0] += 1
            path = tmp / f'stmt_{_n[0]}.sql'
            path.write_text(val)
            kind, val = 'f', path
        cmd += ['-c' if kind == 'c' else '-f', str(val)]
    p = subprocess.run(cmd, capture_output=True, text=True)
    return p.returncode, p.stdout + p.stderr


def must(*parts, **kw):
    rc, out = psql(*parts, **kw)
    if rc != 0:
        raise SystemExit(f'psql thất bại:\n{out[-4000:]}')
    return out


def q(sql_text, **kw):
    return must(('c', sql_text), flags=('-A', '-t'), **kw).strip()


def split_acl(text):
    if text is None:
        return None
    body = text[1:-1]
    items, cur, quoted = [], '', False
    for ch in body:
        if ch == '"':
            quoted = not quoted
        if ch == ',' and not quoted:
            items.append(cur)
            cur = ''
        else:
            cur += ch
    if cur:
        items.append(cur)
    out = []
    for it in items:
        m = re.match(r'^((?:"(?:[^"]|"")*")|[^=]*)=([A-Za-z*]*)/(.*)$', it)
        unq = lambda s: s[1:-1].replace('""', '"') if s.startswith('"') else s
        out.append((unq(m.group(1)), m.group(2), unq(m.group(3))))
    return out


PRIV = {'a': 'INSERT', 'r': 'SELECT', 'w': 'UPDATE', 'd': 'DELETE', 'D': 'TRUNCATE', 'x': 'REFERENCES',
        't': 'TRIGGER', 'm': 'MAINTAIN', 'X': 'EXECUTE', 'U': 'USAGE', 'C': 'CREATE'}


def grants_sql(kind, obj, acl, owner, default_owner_privs):
    """Dựng lại ACL capture bằng GRANT/REVOKE chạy với quyền owner (grantor = owner như production)."""
    out = []
    items = split_acl(acl)
    if items is None:
        return out
    if kind == 'FUNCTION' and not any(g == '' for g, _, _ in items):
        out.append(f'REVOKE ALL ON FUNCTION {obj} FROM PUBLIC;')
    for grantee, privs, grantor in items:
        assert grantor == owner, (obj, grantor)
        letters = re.findall(r'[A-Za-z]\*?', privs)
        if grantee == owner:
            missing = set(default_owner_privs) - {l[0] for l in letters}
            if missing:
                out.append(f"REVOKE {', '.join(PRIV[m] for m in sorted(missing))} ON {kind} {obj} FROM {ident(owner)};")
            continue
        plain = [PRIV[l[0]] for l in letters if not l.endswith('*')]
        opt = [PRIV[l[0]] for l in letters if l.endswith('*')]
        who = 'PUBLIC' if grantee == '' else ident(grantee)
        if plain:
            out.append(f"GRANT {', '.join(plain)} ON {kind} {obj} TO {who};")
        if opt:
            out.append(f"GRANT {', '.join(opt)} ON {kind} {obj} TO {who} WITH GRANT OPTION;")
    return out


def snapshot():
    """Tập ACL + RLS + schema của mọi relation/hàm public, private, archive (để so trước/sau)."""
    out = q("""SELECT coalesce(jsonb_object_agg(k, v), '{}') FROM (
      SELECT 'r:' || n.nspname || '.' || c.relname AS k, jsonb_build_object('rls', c.relrowsecurity,
        'acl', (SELECT coalesce(jsonb_agg(x ORDER BY x COLLATE "C"), '[]') FROM (SELECT format('%s|%s|%s|%s',
          CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee) END, a.privilege_type,
          pg_get_userbyid(a.grantor), a.is_grantable) AS x
          FROM aclexplode(coalesce(c.relacl, acldefault((CASE WHEN c.relkind = 'S' THEN 's' ELSE 'r' END)::"char", c.relowner))) a) s)) AS v
      FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname NOT IN ('pg_catalog', 'information_schema', 'pg_toast') AND c.relkind IN ('r','p','v','m','S')
      UNION ALL
      SELECT 'f:' || p.oid::regprocedure::text, jsonb_build_object('acl', (SELECT coalesce(jsonb_agg(x ORDER BY x COLLATE "C"), '[]') FROM (
          SELECT format('%s|%s|%s|%s', CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee) END,
          a.privilege_type, pg_get_userbyid(a.grantor), a.is_grantable) AS x
          FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a) s))
      FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname IN ('public', 'private')
      UNION ALL
      SELECT 'd:' || d.defaclobjtype::text, to_jsonb(d.defaclacl::text) FROM pg_default_acl d
       WHERE d.defaclrole = 'postgres'::regrole AND d.defaclnamespace = 'public'::regnamespace) t""")
    return json.loads(out)


def fn_rights(sigs):
    rows = q("SELECT string_agg(r.rolname || ' ' || s || ' ' || has_function_privilege(r.oid, s::regprocedure, 'EXECUTE'), E'\\n') "
             "FROM pg_roles r CROSS JOIN unnest(ARRAY[" + ','.join("'" + x + "'" for x in sorted(sigs)) + "]) s "
             "WHERE r.rolname NOT IN ('anon', 'authenticated')")
    return dict((l.rsplit(' ', 1)[0], l.rsplit(' ', 1)[1]) for l in rows.splitlines())


def has_notify(out):
    return 'Asynchronous notification "pgrst"' in out


def main():
    t0 = time.time()
    subprocess.run([str(PGBIN / 'initdb'), '-D', str(tmp / 'data'), '-U', 'fixture_admin', '-A', 'trust',
                    '-E', 'UTF8', '--locale=C'], check=True, capture_output=True)
    subprocess.run([str(PGBIN / 'pg_ctl'), '-D', str(tmp / 'data'), '-l', str(tmp / 'log'), '-w', '-o',
                    f"-k {tmp} -p {PORT} -c listen_addresses=''", 'start'], check=True, capture_output=True)
    try:
        run_tests(t0)
    finally:
        subprocess.run([str(PGBIN / 'pg_ctl'), '-D', str(tmp / 'data'), '-m', 'immediate', 'stop'], capture_output=True)
        shutil.rmtree(tmp, ignore_errors=True)


def build_fixture():
    ver = q('SHOW server_version', db='postgres')
    roles = []
    for r in cap['roles']:
        n = r['name']
        if n.startswith('pg_'):
            continue
        attrs = ['SUPERUSER' if r['super'] else 'NOSUPERUSER', 'BYPASSRLS' if r['bypassrls'] else 'NOBYPASSRLS',
                 'INHERIT' if r['inherit'] else 'NOINHERIT', 'LOGIN' if r['login'] else 'NOLOGIN']
        if n == 'postgres':
            attrs += ['CREATEROLE', 'CREATEDB']
        roles.append(f"CREATE ROLE {ident(n)} {' '.join(attrs)};")
    members = [f"GRANT {ident(m)} TO authenticator;" for m in cap['authenticator_members']]
    must(('c', '\n'.join(roles + members)), ('c', 'CREATE DATABASE fixture OWNER postgres'), db='postgres')
    base = ["CREATE SCHEMA private AUTHORIZATION postgres;", "CREATE SCHEMA extensions AUTHORIZATION postgres;",
            "CREATE EXTENSION pgcrypto WITH SCHEMA extensions;"]
    for sch in cap['schemas']:
        if sch['name'] not in ('private', 'extensions', 'public'):
            continue
        for grantee, privs, _ in split_acl(sch['acl']):
            if grantee in ('', 'postgres', 'pg_database_owner'):
                continue
            ps = [{'U': 'USAGE', 'C': 'CREATE'}[l] for l in privs if l in 'UC']
            base.append(f"GRANT {', '.join(ps)} ON SCHEMA {sch['name']} TO {ident(grantee)};")
    base.append("CREATE DOMAIN public.vector AS double precision[];  -- thay kiểu pgvector cho chữ ký hàm")
    must(('c', '\n'.join(base)))

    # relation giả: đúng tên/loại/owner/RLS/ACL
    extra_cols = {}
    for spec in scope['dedicated_roles']:
        for t, cols in spec.get('column_privileges', {}).items():
            for cs in cols.values():
                extra_cols.setdefault(t, set()).update(cs)
    stmts = ['SET ROLE postgres;']
    for r in cap['relations']:
        obj = 'public.' + ident(r['name'])
        if r['kind'] == 'r':
            cols = ['id bigint'] + [f'{ident(c)} text' for c in sorted(extra_cols.get(r['name'], ()))]
            stmts.append(f"CREATE TABLE {obj} ({', '.join(cols)});")
        elif r['kind'] == 'S':
            stmts.append(f"CREATE SEQUENCE {obj};")
    for r in cap['relations']:
        if r['kind'] == 'v':
            opts = f" WITH ({', '.join(r['options'])})" if r['options'] else ''
            stmts.append(f"CREATE VIEW public.{ident(r['name'])}{opts} AS SELECT 1 AS x;")
    for r in cap['relations']:
        obj = 'public.' + ident(r['name'])
        if r['kind'] == 'r' and r['rls']:
            stmts.append(f"ALTER TABLE {obj} ENABLE ROW LEVEL SECURITY;")
        if r['kind'] == 'r' and r['force_rls']:
            stmts.append(f"ALTER TABLE {obj} FORCE ROW LEVEL SECURITY;")
        kind = 'SEQUENCE' if r['kind'] == 'S' else 'TABLE'
        stmts += grants_sql(kind, obj, r['acl'], r['owner'], 'rwU' if r['kind'] == 'S' else 'arwdDxtm')
    stmts.append('RESET ROLE;')
    must(('c', '\n'.join(stmts)))

    # hàm: định nghĩa production thật (trừ gen_random_bytes do pgcrypto cung cấp)
    fn = ["SET check_function_bodies = off;", "SET search_path = public, extensions;"]
    for d in defs:
        if d['signature'] == 'extensions.gen_random_bytes(integer)':
            continue
        body = d['def'].rstrip() + '\n;'
        if d['owner'] == 'postgres':
            fn += ['SET ROLE postgres;', body, 'RESET ROLE;']
            fn += ['SET ROLE postgres;'] + grants_sql('FUNCTION', d['signature'], d['acl'], 'postgres', 'X') + ['RESET ROLE;']
        else:
            fn += [body, f"ALTER FUNCTION {d['signature']} OWNER TO {ident(d['owner'])};"]
    fn += ["CREATE EVENT TRIGGER pgrst_ddl_watch ON ddl_command_end EXECUTE FUNCTION extensions.pgrst_ddl_watch();",
           "CREATE EVENT TRIGGER pgrst_drop_watch ON sql_drop EXECUTE FUNCTION extensions.pgrst_drop_watch();"]
    for dacl in cap['default_acls']:
        if dacl['role'] != 'postgres' or dacl['schema'] != 'public':
            continue
        kw = {'r': 'TABLES', 'S': 'SEQUENCES', 'f': 'FUNCTIONS'}[dacl['type']]
        for grantee, privs, _ in split_acl(dacl['acl']):
            fn.append(f"ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT "
                      f"{', '.join(PRIV[l] for l in privs)} ON {kw} TO {ident(grantee)};")
    must(('c', '\n'.join(fn)))
    # md5 phải khớp production (preflight V717/V720 so md5)
    vals = ','.join(f"('{d['signature']}','{d['md5']}')" for d in defs if not d['signature'].startswith('extensions.'))
    bad = q("SET search_path = public, extensions; SELECT coalesce(string_agg(s, ','), '') FROM (VALUES " + vals +
            ") v(s, m) WHERE md5(pg_get_functiondef(s::regprocedure)) <> m").splitlines()[-1:]
    check('fixture: md5 định nghĩa hàm khớp production', bad in ([], ['']), str(bad))
    return ver


def run_tests(t0):
    ver = build_fixture()
    s0 = snapshot()
    print(f'fixture PostgreSQL {ver}: {len(s0)} đối tượng trong snapshot')

    # 1. drift → V717 dừng, không đổi gì
    must(('c', 'GRANT SELECT ON public."_bench_chat" TO crm_interest_worker;'))
    rc, out = psql(('f', FILES['v717']))
    check('V717 từ chối khi metadata lệch capture', rc != 0 and 'V717 preflight' in out, out[-300:])
    must(('c', 'REVOKE SELECT ON public."_bench_chat" FROM crm_interest_worker;'))
    check('V717 lệch: không đổi gì', snapshot() == s0)

    # 2. apply V717 + không NOTIFY pgrst
    fx_all = {f['signature'] for f in plan['v717']['functions']}
    before = fn_rights(fx_all)
    t = time.time()
    rc, out = psql(('c', 'LISTEN pgrst'), ('f', FILES['v717']), ('c', 'SELECT 1'))
    check('V717 apply', rc == 0, out[-600:])
    check('V717 không làm PostgREST nạp lại schema (0 NOTIFY pgrst)', rc == 0 and not has_notify(out), out[-300:])
    t717 = round(time.time() - t, 2)
    s1 = snapshot()

    # 3. hành vi sau V717
    probes = {
        'anon đọc bảng nháp': ('anon', 'SELECT count(*) FROM public."_kmm_phone_20260920"', False),
        'anon đọc bảng thật không ai dùng (api_keys)': ('anon', 'SELECT count(*) FROM public.api_keys', False),
        'anon đọc bảng ngân hàng (aka_bank_account)': ('anon', 'SELECT count(*) FROM public.aka_bank_account', False),
        'anon đọc view SECURITY DEFINER (recent_conversations)': ('anon', 'SELECT count(*) FROM public.recent_conversations', False),
        'authenticated sửa aka_notifications': ('authenticated', 'UPDATE public.aka_notifications SET id = id', False),
        'anon vẫn đọc messages (đợt 2 mới thu)': ('anon', 'SELECT count(*) FROM public.messages', True),
        'anon vẫn ghi contacts (đợt 2 mới thu)': ('anon', 'INSERT INTO public.contacts (id) VALUES (1)', True),
        'service_role vẫn đọc bảng nháp': ('service_role', 'SELECT count(*) FROM public."_kmm_phone_20260920"', True),
        'crm_interest_worker vẫn đọc aka_customer': ('crm_interest_worker', 'SELECT count(*) FROM public.aka_customer', True),
    }
    for name, (role, stmt, allowed) in probes.items():
        rc, out = psql(('c', f'BEGIN; SET LOCAL ROLE {role}; {stmt}; ROLLBACK;'))
        ok = (rc == 0) if allowed else (rc != 0 and 'permission denied' in out)
        check(f'sau V717: {name} → {"được" if allowed else "bị chặn"}', ok, out[-200:])
    fx = {f['signature'] for f in plan['v717']['functions']}
    kept = set(plan['kept_functions_anon'])
    rows = q("SELECT string_agg(s || '=' || has_function_privilege('anon', s::regprocedure, 'EXECUTE') || ':' || "
             "has_function_privilege('authenticated', s::regprocedure, 'EXECUTE') || ':' || "
             "has_function_privilege('service_role', s::regprocedure, 'EXECUTE') || ':' || "
             "has_function_privilege('crm_interest_worker', s::regprocedure, 'EXECUTE'), E'\\n') FROM unnest(ARRAY[" +
             ','.join("'" + s + "'" for s in sorted(fx | kept)) + "]) s")
    st = dict(line.split('=', 1) for line in rows.splitlines())
    check('sau V717: anon/authenticated hết EXECUTE 50 hàm SECURITY DEFINER',
          all(st[s].split(':')[:2] == ['false', 'false'] for s in fx), str([s for s in fx if st[s].split(':')[0] != 'false'][:3]))
    after = fn_rights(fx)
    check('sau V717: quyền EXECUTE của mọi role khác anon/authenticated trên 50 hàm giữ nguyên', after == before,
          str(sorted(set(after.items()) ^ set(before.items()))[:4]))
    check('sau V717: service_role vẫn EXECUTE cả 50 hàm', all(st[s].split(':')[2] == 'true' for s in fx))
    check('sau V717: anon vẫn EXECUTE 11 RPC đăng nhập công khai', all(st[s].split(':')[0] == 'true' for s in kept))
    hook = q("SELECT has_function_privilege('anon','public.aka_agent_block_denied_ip_request()','EXECUTE')")
    check('sau V717: hàm chặn IP pre-request vẫn chạy được với anon', hook.endswith('t'))
    changed = {k for k in s0 if s0[k] != s1.get(k)}
    only_target = all(all(t.split('|')[0] in ('anon', 'authenticated', 'PUBLIC') for t in set(s0[k]['acl']) - set(s1[k]['acl']))
                      for k in changed)
    check('sau V717: chỉ mất tuple của anon/authenticated/PUBLIC', only_target)

    # 4. rollback V717: cổng + trả đúng nguyên trạng + apply lại
    rc, out = psql(('f', FILES['rb717']))
    check('hoàn nguyên V717 từ chối khi thiếu cổng', rc != 0 and 'aka_agent.v717_rollback' in out)
    rc, out = psql(('c', "SET aka_agent.v717_rollback = 'approved-reopen-anon'"), ('c', 'LISTEN pgrst'),
                   ('f', FILES['rb717']), ('c', 'SELECT 1'))
    check('hoàn nguyên V717 chạy được, 0 NOTIFY', rc == 0 and not has_notify(out), out[-400:])
    check('hoàn nguyên V717 trả đúng ACL trước V717 (so cả cluster)', snapshot() == s0)
    rc, out = psql(('f', FILES['v717']))
    check('apply lại V717 sau hoàn nguyên', rc == 0 and snapshot() == s1, out[-300:])

    # 5. V718 quyền mặc định
    rc, out = psql(('c', 'LISTEN pgrst'), ('f', FILES['v718']), ('c', 'SELECT 1'))
    check('V718 apply, 0 NOTIFY', rc == 0 and not has_notify(out), out[-300:])
    must(('c', 'SET ROLE postgres; CREATE TABLE public.v718_probe (id bigint); CREATE FUNCTION public.v718_fn() RETURNS int LANGUAGE sql AS $$select 1$$;'))
    r = q("SELECT has_table_privilege('anon','public.v718_probe','SELECT')||':'||has_table_privilege('service_role','public.v718_probe','SELECT')"
          "||':'||(SELECT proacl::text FROM pg_proc WHERE oid='public.v718_fn()'::regprocedure)")
    check('sau V718: bảng mới không cấp cho anon, vẫn cấp service_role', r.startswith('false:true'), r)
    check('sau V718: hàm mới không còn grant anon/authenticated riêng (PUBLIC mặc định vẫn còn)',
          'anon=' not in r and 'authenticated=' not in r, r)
    must(('c', 'DROP TABLE public.v718_probe; DROP FUNCTION public.v718_fn();'))
    rc, out = psql(('c', "SET aka_agent.v718_rollback = 'approved-reopen-anon-defaults'"), ('f', FILES['rb718']))
    check('hoàn nguyên V718', rc == 0 and snapshot() == s1, out[-300:])
    must(('f', FILES['v718']))
    s2 = snapshot()

    # 6. V719 role riêng
    rc, out = psql(('c', 'LISTEN pgrst'), ('f', FILES['v719']), ('c', 'SELECT 1'))
    check('V719 apply, 0 NOTIFY', rc == 0 and not has_notify(out), out[-400:])
    hdr = "SELECT set_config('request.headers', '{\"cf-connecting-ip\":\"203.0.113.7\"}', false);"
    for spec in scope['dedicated_roles']:
        rn = spec['role']
        rc, out = psql(('c', f"BEGIN; {hdr} SET LOCAL ROLE authenticator; SET LOCAL ROLE {rn}; "
                             "SELECT public.aka_agent_block_denied_ip_request(); ROLLBACK;"), user='fixture_admin')
        check(f'V719 {rn}: authenticator SET ROLE được + chạy hàm chặn IP', rc == 0, out[-300:])
        t, ps = next(iter(sorted(spec['tables'].items())))
        rc, out = psql(('c', f'BEGIN; SET LOCAL ROLE {rn}; SELECT count(*) FROM public.{ident(t)}; ROLLBACK;'))
        check(f'V719 {rn}: đọc bảng được cấp ({t})', rc == 0, out[-200:])
        rc, out = psql(('c', f'BEGIN; SET LOCAL ROLE {rn}; SELECT count(*) FROM public."_kmm_phone_20260920"; ROLLBACK;'))
        check(f'V719 {rn}: không đọc được bảng ngoài phạm vi', rc != 0 and 'permission denied' in out)
        if any('INSERT' in v for v in spec['tables'].values()):
            rc, out = psql(('c', f'BEGIN; SET LOCAL ROLE {rn}; SELECT public.uuid_generate_v7(); ROLLBACK;'))
            check(f'V719 {rn}: chạy được uuid_generate_v7() (mặc định id khi INSERT)', rc == 0, out[-300:])
    rc, out = psql(('f', FILES['v719']))
    check('V719 không tạo lại khi role đã có', rc != 0 and 'role đã tồn tại' in out)
    rc, out = psql(('c', "SET aka_agent.v719_rollback = 'approved-drop-rest-roles'"), ('f', FILES['rb719']))
    check('hoàn nguyên V719 bỏ role, ACL về như trước V719', rc == 0 and snapshot() == s2, out[-300:])
    must(('f', FILES['v719']))
    s3 = snapshot()

    # 7. V720 đợt 2
    rc, out = psql(('f', FILES['v720']))
    check('V720 từ chối khi chưa xác nhận đã chuyển key', rc != 0 and 'v720_callers_migrated' in out)
    rc, out = psql(('c', "SET aka_agent.v720_callers_migrated = 'confirmed-zero-anon-traffic'"), ('c', 'LISTEN pgrst'),
                   ('f', FILES['v720']), ('c', 'SELECT 1'))
    check('V720 apply, 0 NOTIFY', rc == 0 and not has_notify(out), out[-400:])
    for role, stmt in (('anon', 'SELECT count(*) FROM public.messages'), ('anon', 'INSERT INTO public.contacts (id) VALUES (1)'),
                       ('authenticated', 'SELECT count(*) FROM public.staffs')):
        rc, out = psql(('c', f'BEGIN; SET LOCAL ROLE {role}; {stmt}; ROLLBACK;'))
        check(f'sau V720: {role} bị chặn: {stmt}', rc != 0 and 'permission denied' in out)
    for spec in scope['dedicated_roles']:
        rc, out = psql(('c', f"BEGIN; SET LOCAL ROLE {spec['role']}; SELECT count(*) FROM public.accounts; ROLLBACK;")) \
            if 'accounts' in spec['tables'] else psql(('c', f"BEGIN; SET LOCAL ROLE {spec['role']}; SELECT count(*) FROM public.messages; ROLLBACK;"))
        check(f"sau V720: {spec['role']} vẫn đọc bảng của nó", rc == 0, out[-200:])
    left = q("SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = 'public' "
             "AND c.relkind IN ('r','p','v','m') AND (has_table_privilege('anon', c.oid, 'SELECT,INSERT,UPDATE,DELETE') "
             "OR has_table_privilege('authenticated', c.oid, 'SELECT,INSERT,UPDATE,DELETE'))")
    check('sau V720: không còn bảng/view public nào anon/authenticated đọc/ghi được', left.endswith('0'), left)
    rc, out = psql(('c', "SET aka_agent.v720_rollback = 'approved-reopen-anon-used'"), ('f', FILES['rb720']))
    check('hoàn nguyên V720 trả đúng ACL trước V720', rc == 0 and snapshot() == s3, out[-300:])
    must(('c', "SET aka_agent.v720_callers_migrated = 'confirmed-zero-anon-traffic'"), ('f', FILES['v720']))
    s4 = snapshot()

    # 8. V721 chuyển bảng nháp
    rc, out = psql(('c', 'LISTEN pgrst'), ('f', FILES['v721']), ('c', 'SELECT 1'))
    check('V721 apply (DDL ngoài giờ)', rc == 0, out[-400:])
    check('V721 có NOTIFY pgrst (đúng dự kiến: phải chạy ngoài giờ)', has_notify(out))
    r = q("SELECT (to_regclass('public._kmm_phone_20260920') IS NULL)::text || ':' || "
          f"(to_regclass('{scope['draft_archive_schema']}._kmm_phone_20260920') IS NOT NULL)::text || ':' || "
          f"has_schema_privilege('anon', '{scope['draft_archive_schema']}', 'USAGE')::text")
    check('V721: bảng nháp rời public, anon không USAGE schema lưu trữ', r == 'true:true:false', r)
    rc, out = psql(('c', "SET aka_agent.v721_rollback = 'approved-restore-drafts'"), ('f', FILES['rb721']))
    check('hoàn nguyên V721 đưa bảng nháp về public', rc == 0 and snapshot() == s4, out[-300:])

    receipt = {
        'run_at': time.strftime('%Y-%m-%dT%H:%M:%S%z'), 'postgres': ver, 'capture_at': cap['captured_at'],
        'objects_in_snapshot': len(s0), 'v717_seconds': t717, 'total_seconds': round(time.time() - t0, 1),
        'files_sha256': {k: hashlib.sha256(v.read_bytes()).hexdigest() for k, v in FILES.items()},
        'passed': sum(r['ok'] for r in results), 'failed': sum(not r['ok'] for r in results), 'results': results,
        'limits': ['Bảng giả chỉ có cột id (và cột được cấp riêng): kiểm quyền và chặn/cho phép, không kiểm trigger nghiệp vụ.',
                   'Không chạy PostgREST: lỗi 42501 ở đây tương ứng HTTP 401/403 của PostgREST.',
                   'Storage (bucket outbox-attachments) và JWT của role riêng chưa kiểm.'],
    }
    (SNAP / 'local-test.json').write_text(json.dumps(receipt, ensure_ascii=False, indent=1) + '\n')
    print(f"\n{receipt['passed']} đạt, {receipt['failed']} hỏng; {receipt['total_seconds']} s")
    if receipt['failed']:
        sys.exit(1)


if __name__ == '__main__':
    main()
