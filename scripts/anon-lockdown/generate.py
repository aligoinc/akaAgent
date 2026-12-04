#!/usr/bin/env python3
"""Sinh các migration thu quyền anon/authenticated (V717–V721) và rollback.

Đầu vào (không kết nối DB):
  migrations/snapshots/anon-lockdown-20261204/capture.json  (scripts/anon-lockdown/capture.sql, chỉ đọc)
  migrations/snapshots/anon-lockdown-20261204/scope.json    (quyết định giữ / thu, có lý do)
Đầu ra: migrations/{migration,rollback}_v71{7,8,9}_*.sql, v720, v721 và plan.json.

Quy tắc:
  - Chỉ đổi ACL của anon, authenticated và PUBLIC; quyền hữu hiệu của mọi role khác giữ nguyên
    (hàm đang cho PUBLIC EXECUTE thì cấp EXECUTE rõ cho từng role khác trước khi bỏ PUBLIC, như V435).
  - Không CREATE/ALTER/DROP bảng, hàm, view (trừ V721 chạy ngoài giờ): GRANT/REVOKE/ALTER DEFAULT PRIVILEGES
    không làm trigger pgrst_ddl_watch gửi NOTIFY nên PostgREST không nạp lại schema.
  - Preflight so từng đối tượng với capture (loại, owner, RLS, tập ACL; với hàm thêm SECURITY DEFINER,
    volatility, config, md5 pg_get_functiondef). Lệch là dừng, không đổi gì.
"""
import json
import pathlib
import re

ROOT = pathlib.Path(__file__).resolve().parents[2]
SNAP = ROOT / 'migrations/snapshots/anon-lockdown-20261204'
MIG = ROOT / 'migrations'
cap = json.loads((SNAP / 'capture.json').read_text())
scope = json.loads((SNAP / 'scope.json').read_text())

PRIV = {'a': 'INSERT', 'r': 'SELECT', 'w': 'UPDATE', 'd': 'DELETE', 'D': 'TRUNCATE', 'x': 'REFERENCES',
        't': 'TRIGGER', 'm': 'MAINTAIN', 'X': 'EXECUTE', 'U': 'USAGE', 'C': 'CREATE', 'c': 'CONNECT',
        'T': 'TEMPORARY', 's': 'SET', 'A': 'ALTER SYSTEM'}
TABLE_PRIVS = ['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER', 'MAINTAIN']
SEQ_PRIVS = ['SELECT', 'UPDATE', 'USAGE']
TARGET = ('anon', 'authenticated')
ROLES = {r['name']: r for r in cap['roles']}


def ident(s):
    return '"' + s.replace('"', '""') + '"'


def lit(s):
    return "'" + str(s).replace("'", "''") + "'"


def dollar(tag, body):
    assert f'${tag}$' not in body
    return f'${tag}${body}${tag}$'


def split_acl(text):
    """Tách aclitem[] dạng chữ thành list (grantee, privs, grantor); grantee '' là PUBLIC."""
    if text is None:
        return None
    assert text.startswith('{') and text.endswith('}'), text
    body, items, cur, quoted = text[1:-1], [], '', False
    for ch in body:
        if ch == '"':
            quoted = not quoted
            cur += ch
        elif ch == ',' and not quoted:
            items.append(cur)
            cur = ''
        else:
            cur += ch
    if cur:
        items.append(cur)
    out = []
    for it in items:
        it = it.strip('"') if it.startswith('"') and it.endswith('"') and '=' not in it[1:-1] else it
        m = re.match(r'^((?:"(?:[^"]|"")*")|[^=]*)=([A-Za-z*]*)/((?:"(?:[^"]|"")*")|.*)$', it)
        assert m, it
        unq = lambda s: s[1:-1].replace('""', '"') if s.startswith('"') else s
        out.append((unq(m.group(1)), m.group(2), unq(m.group(3))))
    return out


def default_acl(kind, owner):
    if kind == 'f':
        return [(owner, 'X', owner), ('', 'X', owner)]
    if kind == 'S':
        return [(owner, 'rwU', owner)]
    return [(owner, 'arwdDxtm', owner)]


def tuples(acl, kind, owner):
    items = split_acl(acl)
    if items is None:
        items = default_acl(kind, owner)
    res = set()
    for grantee, privs, grantor in items:
        i = 0
        while i < len(privs):
            p = privs[i]
            g = i + 1 < len(privs) and privs[i + 1] == '*'
            res.add(f"{grantee or 'PUBLIC'}|{PRIV[p]}|{grantor}|{'G' if g else '-'}")
            i += 2 if g else 1
    return res


LETTER = {v: k for k, v in PRIV.items()}
ORDER = 'arwdDxtXUCTcsAm'


def acl_text(tset):
    """Tập tuple 'grantee|PRIV|grantor|G/-' -> aclitem[] dạng chữ (thứ tự không quan trọng, so bằng aclexplode)."""
    groups = {}
    for t in tset:
        grantee, priv, grantor, g = t.split('|')
        groups.setdefault((grantee, grantor), []).append(LETTER[priv] + ('*' if g == 'G' else ''))
    q = lambda r: r if re.fullmatch(r'[a-z_][a-z0-9_]*', r) else '"' + r.replace('"', '""') + '"'
    items = []
    for (grantee, grantor), ps in sorted(groups.items()):
        ps.sort(key=lambda x: ORDER.index(x[0]))
        items.append(('' if grantee == 'PUBLIC' else q(grantee)) + '=' + ''.join(ps) + '/' + q(grantor))
    return '{' + ','.join(items) + '}'


def privs_of(tset, grantee):
    return sorted({t.split('|')[1] for t in tset if t.split('|')[0] == grantee})


def is_draft(name):
    return bool(re.match(scope['draft_name_regex'], name))


rels = {r['name']: r for r in cap['relations']}
funcs = [f for f in cap['functions'] if not f['extension']]
for f in funcs:
    f['qual'] = f['regprocedure'] if f['regprocedure'].startswith('public.') else 'public.' + f['regprocedure']

keep_tables = {t['name']: t for t in scope['keep_tables_until_callers_migrated']}
keep_functions = {f['name']: f for f in scope['keep_functions_anon']}
for n in keep_tables:
    assert n in rels, f'keep table missing in capture: {n}'
for n in keep_functions:
    assert any(f['name'] == n for f in funcs), f'keep function missing in capture: {n}'


def any_priv(d):
    return bool(d) and any(d.values())


def target_has(r):
    return any_priv(r['anon']) or any_priv(r['authenticated'])


# ---------- phân đợt ----------
p1_rel, p2_rel = [], []
for r in cap['relations']:
    if r['kind'] == 'S' or not target_has(r):
        continue
    assert r['kind'] in ('r', 'p', 'v', 'm', 'f'), r['name']
    assert not any(c['acl'] and re.search(r'(^|[{,])(anon|authenticated)?=', c['acl'])
                   for c in r['column_acls']), f"column ACL for anon/auth/PUBLIC: {r['name']}"
    (p2_rel if r['name'] in keep_tables else p1_rel).append(r)
p1_seq, p2_seq = [], []
for r in cap['relations']:
    if r['kind'] != 'S' or not target_has(r):
        continue
    users = set(r['sequence_users'] or []) | set(r['default_sequence_users'] or [])
    (p2_seq if users & set(keep_tables) else p1_seq).append(r)
for r in p1_rel + p2_rel + p1_seq + p2_seq:
    assert not any(t.startswith('PUBLIC|') for t in tuples(r['acl'], r['kind'], r['owner'])), r['name']
p1_fn = [f for f in funcs if f['secdef'] and (f['anon_execute'] or f['authenticated_execute'])
         and f['name'] not in keep_functions]
kept_fn = [f for f in funcs if f['secdef'] and (f['anon_execute'] or f['authenticated_execute'])
           and f['name'] in keep_functions]
superusers = {n for n, r in ROLES.items() if r['super']}


def rel_entry(r, post_drop=TARGET):
    pre = tuples(r['acl'], r['kind'], r['owner'])
    post = {t for t in pre if t.split('|')[0] not in post_drop}
    return {'t': 'r', 'n': 'public.' + ident(r['name']), 'name': r['name'], 'k': r['kind'], 'o': r['owner'],
            'rls': r['rls'], 'pre': sorted(pre), 'post': sorted(post)}


def fn_entry(f):
    pre = tuples(f['acl'], 'f', f['owner'])
    public_exec = any(t.startswith('PUBLIC|EXECUTE|') for t in pre)
    explicit = {t.split('|')[0] for t in pre if t.split('|')[1] == 'EXECUTE'}
    post = {t for t in pre if t.split('|')[0] not in ('PUBLIC',) + TARGET}
    preserve = []
    if public_exec:
        preserve = sorted(n for n in ROLES if n not in TARGET and n != f['owner']
                          and n not in superusers and n not in explicit)
        post |= {f"{n}|EXECUTE|{f['owner']}|-" for n in preserve}
    return {'t': 'f', 'n': f['qual'], 'name': f['name'], 'o': f['owner'], 'sd': f['secdef'],
            'v': f['volatility'], 'cfg': f['config'], 'md5': f['md5'], 'pre': sorted(pre),
            'post': sorted(post), 'public_exec': public_exec, 'preserve': preserve,
            'is_trigger': f['is_trigger']}


# ---------- khối SQL dùng chung ----------
ACL_JSON = ("(SELECT coalesce(jsonb_agg(format('%s|%s|%s|%s', CASE WHEN x.grantee = 0 THEN 'PUBLIC' "
            "ELSE pg_catalog.pg_get_userbyid(x.grantee) END, x.privilege_type, pg_catalog.pg_get_userbyid(x.grantor), "
            "CASE WHEN x.is_grantable THEN 'G' ELSE '-' END)), '[]'::jsonb) FROM pg_catalog.aclexplode({acl}) x{filt})")


def compare_block(tag, label, entries, which, message, ignore=()):
    """DO-block: mọi đối tượng phải khớp đúng metadata + tập ACL `which` ('pre' hoặc 'post').
    `ignore`: role không xét (role riêng V719 có thể đã được cấp quyền trên cùng bảng)."""
    filt = (" WHERE x.grantee = 0 OR pg_catalog.pg_get_userbyid(x.grantee) <> ALL (ARRAY[" +
            ','.join(lit(r) for r in ignore) + "]::text[])") if ignore else ''
    assert not any(t.split('|')[0] in ignore for e in entries for t in e[which])
    data = json.dumps([{**{k: e[k] for k in ('t', 'n', 'k', 'o', 'rls', 'sd', 'v', 'cfg', 'md5') if k in e},
                        'acl': acl_text(set(e[which]))} for e in entries], ensure_ascii=False, separators=(',', ':'))
    exp_acl = ACL_JSON.format(acl="(e->>'acl')::aclitem[]", filt='')
    rel_acl = ACL_JSON.format(acl="coalesce(c.relacl, pg_catalog.acldefault((CASE WHEN c.relkind = 'S' THEN 's' ELSE 'r' END)::\"char\", c.relowner))", filt=filt)
    fn_acl = ACL_JSON.format(acl="coalesce(p.proacl, pg_catalog.acldefault('f', p.proowner))", filt=filt)
    return f"""DO {dollar(tag, f'''
DECLARE
  v_expect jsonb := {dollar('j', data)}::jsonb;
  v_bad text[];
BEGIN
  SELECT array_agg(e->>'n' ORDER BY e->>'n') INTO v_bad
  FROM jsonb_array_elements(v_expect) e
  LEFT JOIN LATERAL (
    SELECT c.relkind::text AS k, pg_catalog.pg_get_userbyid(c.relowner) AS o, c.relrowsecurity AS rls, {rel_acl} AS acl
    FROM pg_catalog.pg_class c WHERE e->>'t' = 'r' AND c.oid = pg_catalog.to_regclass(e->>'n')
  ) r ON true
  LEFT JOIN LATERAL (
    SELECT pg_catalog.pg_get_userbyid(p.proowner) AS o, p.prosecdef AS sd, p.provolatile::text AS v,
           coalesce(pg_catalog.to_jsonb(p.proconfig), 'null'::jsonb) AS cfg,
           pg_catalog.md5(pg_catalog.pg_get_functiondef(p.oid)) AS md5, {fn_acl} AS acl
    FROM pg_catalog.pg_proc p WHERE e->>'t' = 'f' AND p.oid = pg_catalog.to_regprocedure(e->>'n')
  ) f ON true
  WHERE NOT coalesce(CASE e->>'t'
    WHEN 'r' THEN r.k = e->>'k' AND r.o = e->>'o' AND r.rls = (e->>'rls')::boolean
                  AND r.acl @> {exp_acl} AND {exp_acl} @> r.acl
    ELSE f.o = e->>'o' AND f.sd = (e->>'sd')::boolean AND f.v = e->>'v' AND f.cfg = e->'cfg' AND f.md5 = e->>'md5'
                  AND f.acl @> {exp_acl} AND {exp_acl} @> f.acl
  END, false);
  IF v_bad IS NOT NULL THEN
    RAISE EXCEPTION '{label}: {message} (% đối tượng, ví dụ %)', cardinality(v_bad), v_bad[1:8]
      USING ERRCODE = '55000';
  END IF;
END
''')};"""


def rights_digest_sql(entries):
    rel_names = [e['n'] for e in entries if e['t'] == 'r' and e['k'] != 'S']
    seq_names = [e['n'] for e in entries if e['t'] == 'r' and e['k'] == 'S']
    fn_names = [e['n'] for e in entries if e['t'] == 'f']
    arr = lambda xs: 'ARRAY[' + ','.join(lit(x) for x in xs) + ']::text[]' if xs else "ARRAY[]::text[]"
    return f"""(SELECT pg_catalog.md5(string_agg(x, ',' ORDER BY x)) FROM (
    SELECT r.rolname || ':t:' || c.n || ':' || p.p || ':' || pg_catalog.has_table_privilege(r.oid, pg_catalog.to_regclass(c.n), p.p) AS x
      FROM pg_catalog.pg_roles r CROSS JOIN unnest({arr(rel_names)}) c(n)
      CROSS JOIN unnest(ARRAY['{"','".join(TABLE_PRIVS)}']) p(p)
     WHERE r.rolname NOT IN ('anon', 'authenticated')
    UNION ALL
    SELECT r.rolname || ':s:' || c.n || ':' || p.p || ':' || pg_catalog.has_sequence_privilege(r.oid, pg_catalog.to_regclass(c.n), p.p)
      FROM pg_catalog.pg_roles r CROSS JOIN unnest({arr(seq_names)}) c(n)
      CROSS JOIN unnest(ARRAY['{"','".join(SEQ_PRIVS)}']) p(p)
     WHERE r.rolname NOT IN ('anon', 'authenticated')
    UNION ALL
    SELECT r.rolname || ':f:' || c.n || ':' || pg_catalog.has_function_privilege(r.oid, pg_catalog.to_regprocedure(c.n), 'EXECUTE')
      FROM pg_catalog.pg_roles r CROSS JOIN unnest({arr(fn_names)}) c(n)
     WHERE r.rolname NOT IN ('anon', 'authenticated')
  ) s)"""


def no_target_access_block(tag, label, entries):
    rel_names = [e['n'] for e in entries if e['t'] == 'r' and e['k'] != 'S']
    seq_names = [e['n'] for e in entries if e['t'] == 'r' and e['k'] == 'S']
    fn_names = [e['n'] for e in entries if e['t'] == 'f']
    arr = lambda xs: 'ARRAY[' + ','.join(lit(x) for x in xs) + ']::text[]' if xs else "ARRAY[]::text[]"
    return f"""DO {dollar(tag, f'''
DECLARE v_left text[];
BEGIN
  SELECT array_agg(x ORDER BY x) INTO v_left FROM (
    SELECT r.r || ' ' || c.n AS x FROM unnest(ARRAY['anon','authenticated']) r(r) CROSS JOIN unnest({arr(rel_names)}) c(n)
     WHERE pg_catalog.has_table_privilege(r.r, pg_catalog.to_regclass(c.n), '{",".join(TABLE_PRIVS)}')
        OR pg_catalog.has_any_column_privilege(r.r, pg_catalog.to_regclass(c.n), 'SELECT,INSERT,UPDATE,REFERENCES')
    UNION ALL
    SELECT r.r || ' ' || c.n FROM unnest(ARRAY['anon','authenticated']) r(r) CROSS JOIN unnest({arr(seq_names)}) c(n)
     WHERE pg_catalog.has_sequence_privilege(r.r, pg_catalog.to_regclass(c.n), '{",".join(SEQ_PRIVS)}')
    UNION ALL
    SELECT r.r || ' ' || c.n FROM unnest(ARRAY['anon','authenticated']) r(r) CROSS JOIN unnest({arr(fn_names)}) c(n)
     WHERE pg_catalog.has_function_privilege(r.r, pg_catalog.to_regprocedure(c.n), 'EXECUTE')
  ) s;
  IF v_left IS NOT NULL THEN
    RAISE EXCEPTION '{label}: anon/authenticated vẫn còn quyền (% chỗ, ví dụ %)', cardinality(v_left), v_left[1:8];
  END IF;
END
''')};"""


def keep_unchanged_block(tag, label, rel_keep, fn_keep):
    """Đối tượng cố ý giữ cho anon phải giữ đúng quyền như lúc chụp."""
    checks = []
    for r in rel_keep:
        for role in TARGET:
            for p, v in r[role].items():
                if r['kind'] == 'S':
                    checks.append(f"pg_catalog.has_sequence_privilege({lit(role)}, {lit('public.' + ident(r['name']))}::regclass, {lit(p)}) IS DISTINCT FROM {str(v).lower()}")
                else:
                    checks.append(f"pg_catalog.has_table_privilege({lit(role)}, {lit('public.' + ident(r['name']))}::regclass, {lit(p)}) IS DISTINCT FROM {str(v).lower()}")
    for f in fn_keep:
        for role, key in (('anon', 'anon_execute'), ('authenticated', 'authenticated_execute')):
            checks.append(f"pg_catalog.has_function_privilege({lit(role)}, {lit(f['qual'])}::regprocedure, 'EXECUTE') IS DISTINCT FROM {str(f[key]).lower()}")
    cond = '\n     OR '.join(checks) if checks else 'false'
    return f"""DO {dollar(tag, f'''
BEGIN
  IF {cond} THEN
    RAISE EXCEPTION '{label}: quyền anon/authenticated trên đối tượng cố ý giữ đã bị đổi';
  END IF;
END
''')};"""


def header(lines):
    return '\n'.join('-- ' + l if l else '--' for l in lines) + '\n'


def write(path, text):
    path.write_text(text)
    return path


# ---------- V717: thu quyền phần không client hợp lệ nào dùng ----------
p1_entries = [rel_entry(r) for r in p1_rel] + [rel_entry(r) for r in p1_seq] + [fn_entry(f) for f in p1_fn]
p2_entries = [rel_entry(r) for r in p2_rel] + [rel_entry(r) for r in p2_seq]
n_draft = sum(1 for r in p1_rel if r['kind'] in ('r', 'p') and is_draft(r['name']))
n_real = sum(1 for r in p1_rel if r['kind'] in ('r', 'p') and not is_draft(r['name']))
n_view = sum(1 for r in p1_rel if r['kind'] in ('v', 'm'))
cap_at = cap['captured_at']

stmts = []
for e in p1_entries:
    if e['t'] == 'r':
        kw = 'SEQUENCE' if e['k'] == 'S' else 'TABLE'
        stmts.append(f"REVOKE ALL PRIVILEGES ON {kw} {e['n']} FROM anon, authenticated;")
    else:
        if e['preserve']:
            stmts.append(f"GRANT EXECUTE ON FUNCTION {e['n']} TO {', '.join(ident(n) for n in e['preserve'])};")
        stmts.append(f"REVOKE ALL PRIVILEGES ON FUNCTION {e['n']} FROM PUBLIC, anon, authenticated;")

v717 = header([
    'V717 — Đợt 1 thu quyền anon/authenticated trên đối tượng public không client hợp lệ nào dùng.',
    f'Sinh bằng scripts/anon-lockdown/generate.py từ capture production {cap_at} (snapshot anon-lockdown-20261204).',
    f'Phạm vi: {n_draft} bảng nháp, {n_real} bảng thật, {n_view} view, {len(p1_seq)} sequence, {len(p1_fn)} hàm SECURITY DEFINER.',
    'Chỉ GRANT/REVOKE: không nạp lại schema PostgREST, không khoá bảng. Quyền hữu hiệu của mọi role khác giữ nguyên.',
    'Giữ nguyên cho anon: bảng máy chủ/trang web đang dùng (V720 thu sau khi chuyển key) và RPC đăng nhập công khai.',
    'Lệch capture là dừng, không đổi gì: chụp lại (capture.sql) và sinh lại. Hoàn nguyên: rollback_v717_anon_lockdown_p1_unused.sql.',
]) + f"""BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '120s';
-- md5(pg_get_functiondef) phụ thuộc search_path (tên kiểu không schema): giống phiên chụp capture.
SET LOCAL search_path = public, extensions;
{compare_block('v717_pre', 'V717 preflight', p1_entries, 'pre', 'metadata khác capture, chụp lại rồi sinh lại; chưa đổi gì')}
DO $v717_rights$ BEGIN
  PERFORM pg_catalog.set_config('aka_agent.v717_rights_before', {rights_digest_sql(p1_entries)}, true);
END $v717_rights$;
{chr(10).join(stmts)}
{compare_block('v717_post', 'V717 hậu kiểm', p1_entries, 'post', 'ACL sau khi thu khác dự kiến')}
DO $v717_rights_after$ BEGIN
  IF {rights_digest_sql(p1_entries)} IS DISTINCT FROM pg_catalog.current_setting('aka_agent.v717_rights_before') THEN
    RAISE EXCEPTION 'V717: quyền hữu hiệu của role khác anon/authenticated bị đổi';
  END IF;
END $v717_rights_after$;
{no_target_access_block('v717_none', 'V717', p1_entries)}
{keep_unchanged_block('v717_keep', 'V717', p2_rel + p2_seq, kept_fn)}
COMMIT;
"""
write(MIG / 'migration_v717_anon_lockdown_p1_unused.sql', v717)

# rollback V717: trả đúng quyền anon/authenticated/PUBLIC như capture
rb = []
for e in p1_entries:
    pre = set(e['pre'])
    if e['t'] == 'r':
        kw = 'SEQUENCE' if e['k'] == 'S' else 'TABLE'
        for role in TARGET:
            ps = privs_of(pre, role)
            assert not any(t.split('|')[3] == 'G' for t in pre if t.split('|')[0] == role)
            if ps:
                rb.append(f"GRANT {', '.join(ps)} ON {kw} {e['n']} TO {role};")
    else:
        for role in ('PUBLIC',) + TARGET:
            if privs_of(pre, role):
                rb.append(f"GRANT EXECUTE ON FUNCTION {e['n']} TO {role};")
        if e['preserve']:
            rb.append(f"REVOKE EXECUTE ON FUNCTION {e['n']} FROM {', '.join(ident(n) for n in e['preserve'])};")
rb717 = header([
    'Hoàn nguyên V717: mở lại đúng quyền anon/authenticated/PUBLIC như capture trước V717.',
    'MỞ LẠI LỖ HỔNG anon đọc/ghi bảng. Chỉ chạy khi anh yêu cầu rõ, trong transaction, sau khi đặt:',
    "  SET LOCAL aka_agent.v717_rollback = 'approved-reopen-anon';",
    'Preflight đòi trạng thái đúng như ngay sau V717; ACL đã đổi thêm thì dừng, phải chụp và đối chiếu lại.',
]) + f"""BEGIN;
DO $v717_rb_gate$ BEGIN
  IF coalesce(pg_catalog.current_setting('aka_agent.v717_rollback', true), '') <> 'approved-reopen-anon' THEN
    RAISE EXCEPTION 'Hoàn nguyên V717 cần SET LOCAL aka_agent.v717_rollback = ''approved-reopen-anon''';
  END IF;
END $v717_rb_gate$;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '120s';
-- md5(pg_get_functiondef) phụ thuộc search_path (tên kiểu không schema): giống phiên chụp capture.
SET LOCAL search_path = public, extensions;
{compare_block('v717_rb_pre', 'Hoàn nguyên V717 preflight', p1_entries, 'post', 'trạng thái khác ngay sau V717; chưa đổi gì')}
{chr(10).join(rb)}
{compare_block('v717_rb_post', 'Hoàn nguyên V717 hậu kiểm', p1_entries, 'pre', 'ACL sau hoàn nguyên khác capture')}
COMMIT;
"""
write(MIG / 'rollback_v717_anon_lockdown_p1_unused.sql', rb717)

# ---------- V718: quyền mặc định cho đối tượng mới do postgres tạo trong public ----------
dacl = {(d['role'], d['schema'], d['type']): d['acl'] for d in cap['default_acls']}
v718_items = []
for typ, kw in (('r', 'TABLES'), ('S', 'SEQUENCES'), ('f', 'FUNCTIONS')):
    acl = dacl.get(('postgres', 'public', typ))
    assert acl, typ
    pre = tuples(acl, typ, 'postgres')
    post = {t for t in pre if t.split('|')[0] not in TARGET}
    v718_items.append({'type': typ, 'kw': kw, 'pre': sorted(pre), 'post': sorted(post)})
data718 = json.dumps([{k: i[k] for k in ('type', 'pre', 'post')} for i in v718_items], separators=(',', ':'))
DEF_ACL = ("(SELECT coalesce(jsonb_agg(format('%s|%s|%s|%s', CASE WHEN x.grantee = 0 THEN 'PUBLIC' ELSE pg_catalog.pg_get_userbyid(x.grantee) END, "
           "x.privilege_type, pg_catalog.pg_get_userbyid(x.grantor), CASE WHEN x.is_grantable THEN 'G' ELSE '-' END)), '[]'::jsonb) "
           "FROM pg_catalog.pg_default_acl d CROSS JOIN LATERAL pg_catalog.aclexplode(d.defaclacl) x "
           "WHERE d.defaclrole = 'postgres'::regrole AND d.defaclnamespace = 'public'::regnamespace AND d.defaclobjtype = (i->>'type')::\"char\")")


def def_compare(tag, which, msg):
    return f"""DO {dollar(tag, f'''
DECLARE v_items jsonb := {dollar('j', data718)}::jsonb; v_bad text[];
BEGIN
  SELECT array_agg(i->>'type') INTO v_bad FROM jsonb_array_elements(v_items) i
   WHERE NOT coalesce({DEF_ACL} @> (i->'{which}') AND (i->'{which}') @> {DEF_ACL}, false);
  IF v_bad IS NOT NULL THEN RAISE EXCEPTION 'V718: {msg} (loại %)', v_bad USING ERRCODE = '55000'; END IF;
END
''')};"""


v718 = header([
    'V718 — Đợt 1b: đối tượng MỚI do postgres tạo trong public không còn tự cấp quyền cho anon/authenticated.',
    'Hiện default ACL của postgres trong public cấp ALL cho anon và authenticated: mọi bảng nháp/hàm mới đều lộ qua PostgREST.',
    'Không đổi quyền của đối tượng đã có. Hàm mới vẫn có EXECUTE cho PUBLIC theo mặc định của PostgreSQL (chưa đổi ở đây,',
    'xem mục quyết định trong docs/ANON_RLS_LOCKDOWN_20261204.md); migration tạo hàm vẫn phải REVOKE PUBLIC/anon/authenticated rõ ràng.',
    'Không nạp lại schema PostgREST. Hoàn nguyên: rollback_v718_anon_default_privileges.sql.',
]) + f"""BEGIN;
SET LOCAL lock_timeout = '3s';
{def_compare('v718_pre', 'pre', 'default ACL khác capture, chưa đổi gì')}
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE ALL ON TABLES FROM anon, authenticated;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE ALL ON SEQUENCES FROM anon, authenticated;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE ALL ON FUNCTIONS FROM anon, authenticated;
{def_compare('v718_post', 'post', 'default ACL sau khi đổi khác dự kiến')}
COMMIT;
"""
write(MIG / 'migration_v718_anon_default_privileges.sql', v718)
rb718 = header([
    'Hoàn nguyên V718: đối tượng mới do postgres tạo trong public lại tự cấp quyền cho anon/authenticated như trước.',
    "Cần: SET LOCAL aka_agent.v718_rollback = 'approved-reopen-anon-defaults';",
]) + f"""BEGIN;
DO $v718_rb_gate$ BEGIN
  IF coalesce(pg_catalog.current_setting('aka_agent.v718_rollback', true), '') <> 'approved-reopen-anon-defaults' THEN
    RAISE EXCEPTION 'Hoàn nguyên V718 cần SET LOCAL aka_agent.v718_rollback = ''approved-reopen-anon-defaults''';
  END IF;
END $v718_rb_gate$;
{def_compare('v718_rb_pre', 'post', 'trạng thái khác ngay sau V718, chưa đổi gì')}
""" + '\n'.join(
    f"ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT {', '.join(privs_of(set(i['pre']), role))} ON {i['kw']} TO {role};"
    for i in v718_items for role in TARGET if privs_of(set(i['pre']), role)) + f"""
{def_compare('v718_rb_post', 'pre', 'default ACL sau hoàn nguyên khác capture')}
COMMIT;
"""
write(MIG / 'migration_v718_anon_default_privileges.sql'.replace('migration_', 'rollback_'), rb718)

# ---------- V719: role riêng cho máy chủ đang dùng anon (chuẩn bị Đợt 2) ----------
role_specs = scope['dedicated_roles']
assert role_specs, 'scope.json: dedicated_roles trống'
pre_hook = 'public.aka_agent_block_denied_ip_request()'
v719_lines = []
v719_check = []
for spec in role_specs:
    rn = spec['role']
    assert rn not in ROLES, f'role đã tồn tại: {rn}'
    v719_lines += [
        f"CREATE ROLE {ident(rn)} NOLOGIN NOINHERIT NOBYPASSRLS;",
        f"COMMENT ON ROLE {ident(rn)} IS {lit(spec['comment'])};",
        f"ALTER ROLE {ident(rn)} SET statement_timeout = {lit(spec['statement_timeout'])};",
        f"GRANT {ident(rn)} TO authenticator;",
        f"GRANT USAGE ON SCHEMA public TO {ident(rn)};",
        f"GRANT EXECUTE ON FUNCTION {pre_hook} TO {ident(rn)};",
    ]
    for sch in spec.get('schemas', []):
        v719_lines.append(f"GRANT USAGE ON SCHEMA {ident(sch)} TO {ident(rn)};")
    for t, ps in sorted(spec['tables'].items()):
        assert t in rels and rels[t]['kind'] in ('r', 'p', 'v'), t
        cols = spec.get('column_privileges', {}).get(t)
        v719_lines.append(f"GRANT {', '.join(ps)} ON TABLE public.{ident(t)} TO {ident(rn)};")
        for p in ps:
            v719_check.append(f"NOT pg_catalog.has_table_privilege({lit(rn)}, {lit('public.' + ident(t))}::regclass, {lit(p)})")
    for t, cols in sorted(spec.get('column_privileges', {}).items()):
        for p, cs in cols.items():
            v719_lines.append(f"GRANT {p} ({', '.join(ident(c) for c in cs)}) ON TABLE public.{ident(t)} TO {ident(rn)};")
    seqs = sorted({s['name'] for s in cap['relations'] if s['kind'] == 'S'
                   and (set(s['sequence_users'] or []) | set(s['default_sequence_users'] or []))
                   & {t for t, ps in spec['tables'].items() if 'INSERT' in ps}})
    for s in seqs:
        v719_lines.append(f"GRANT USAGE, SELECT ON SEQUENCE public.{ident(s)} TO {ident(rn)};")
    for fsig in spec.get('functions', []):
        v719_lines.append(f"GRANT EXECUTE ON FUNCTION {fsig} TO {ident(rn)};")
        v719_check.append(f"NOT pg_catalog.has_function_privilege({lit(rn)}, {lit(fsig)}::regprocedure, 'EXECUTE')")
    v719_check.append(f"NOT pg_catalog.has_function_privilege({lit(rn)}, {lit(pre_hook)}::regprocedure, 'EXECUTE')")
    v719_check.append(f"NOT pg_catalog.pg_has_role('authenticator', {lit(rn)}, 'MEMBER')")
    spec['sequences'] = seqs
roles_csv = ', '.join(lit(s['role']) for s in role_specs)
v719 = header([
    'V719 — Đợt 2 (chuẩn bị): role PostgREST riêng cho từng máy chủ còn dùng anon, chỉ đúng bảng/thao tác đang dùng.',
    'Role NOLOGIN, không BYPASSRLS, statement_timeout như anon (3s). authenticator được SET ROLE sang để PostgREST',
    'nhận JWT có claim role tương ứng. Cấp EXECUTE hàm chặn IP pre-request (thiếu là mọi request của role lỗi).',
    'KHÔNG tự tạo/xoay key: JWT cho role do anh ký bằng JWT secret của project (xem tài liệu). Không thu quyền anon ở đây.',
    "CREATE ROLE/GRANT không làm PostgREST nạp lại schema, nhưng thiết lập statement_timeout của role mới chỉ có hiệu lực sau",
    "NOTIFY pgrst, 'reload config' (chạy ngoài giờ làm việc, cùng đợt DDL khác). Hoàn nguyên: rollback_v719_legacy_rest_roles.sql.",
]) + f"""BEGIN;
SET LOCAL lock_timeout = '3s';
DO $v719_pre$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname IN ({roles_csv})) THEN
    RAISE EXCEPTION 'V719: role đã tồn tại, không tạo lại' USING ERRCODE = '55000';
  END IF;
  IF pg_catalog.md5(pg_catalog.pg_get_functiondef({lit(pre_hook)}::regprocedure)) <> {lit(cap['pre_request']['md5'])} THEN
    RAISE EXCEPTION 'V719: hàm pre-request đã đổi so với capture' USING ERRCODE = '55000';
  END IF;
END $v719_pre$;
{chr(10).join(v719_lines)}
DO $v719_post$ BEGIN
  IF {(' OR '.join(v719_check)) or 'false'} THEN
    RAISE EXCEPTION 'V719: thiếu quyền dự kiến cho role mới';
  END IF;
END $v719_post$;
COMMIT;
"""
write(MIG / 'migration_v719_legacy_rest_roles.sql', v719)
rb719_lines = []
for spec in role_specs:
    rn = ident(spec['role'])
    rb719_lines += [f"REVOKE {rn} FROM authenticator;", f"DROP OWNED BY {rn};", f"DROP ROLE {rn};"]
rb719 = header([
    'Hoàn nguyên V719: bỏ các role riêng. Máy chủ đang dùng JWT của role này sẽ bị từ chối ngay (401/42501).',
    "Chỉ chạy sau khi máy chủ đã thôi dùng role. Cần: SET LOCAL aka_agent.v719_rollback = 'approved-drop-rest-roles';",
]) + f"""BEGIN;
DO $v719_rb_gate$ BEGIN
  IF coalesce(pg_catalog.current_setting('aka_agent.v719_rollback', true), '') <> 'approved-drop-rest-roles' THEN
    RAISE EXCEPTION 'Hoàn nguyên V719 cần SET LOCAL aka_agent.v719_rollback = ''approved-drop-rest-roles''';
  END IF;
END $v719_rb_gate$;
{chr(10).join(rb719_lines)}
COMMIT;
"""
write(MIG / 'rollback_v719_legacy_rest_roles.sql', rb719)

# ---------- V720: thu nốt phần máy chủ/trang web đang dùng, sau khi đã chuyển key ----------
V719_ROLES = tuple(spec['role'] for spec in role_specs)
stmts720 = [f"REVOKE ALL PRIVILEGES ON {'SEQUENCE' if e['k'] == 'S' else 'TABLE'} {e['n']} FROM anon, authenticated;" for e in p2_entries]
v720 = header([
    'V720 — Đợt 2: thu quyền anon/authenticated trên các bảng máy chủ/trang web còn dùng anon lúc chụp.',
    'CHỈ apply khi: (1) mọi máy chủ/trang web trong docs/ANON_RLS_LOCKDOWN_20261204.md đã chuyển sang role riêng',
    '(V719) hoặc backend; (2) câu kiểm edge_logs trong tài liệu cho 0 request anon/publishable tới các bảng này ít nhất 48 giờ.',
    "Cần đặt: SET LOCAL aka_agent.v720_callers_migrated = 'confirmed-zero-anon-traffic';",
    'Chỉ REVOKE: không nạp lại schema PostgREST, không khoá bảng. Hoàn nguyên: rollback_v720_anon_lockdown_p2_used.sql.',
]) + f"""BEGIN;
DO $v720_gate$ BEGIN
  IF coalesce(pg_catalog.current_setting('aka_agent.v720_callers_migrated', true), '') <> 'confirmed-zero-anon-traffic' THEN
    RAISE EXCEPTION 'V720 cần SET LOCAL aka_agent.v720_callers_migrated = ''confirmed-zero-anon-traffic'' sau khi đã kiểm edge_logs';
  END IF;
END $v720_gate$;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '120s';
-- md5(pg_get_functiondef) phụ thuộc search_path (tên kiểu không schema): giống phiên chụp capture.
SET LOCAL search_path = public, extensions;
{compare_block('v720_pre', 'V720 preflight', p2_entries, 'pre', 'metadata khác capture, chụp lại rồi sinh lại; chưa đổi gì', ignore=V719_ROLES)}
DO $v720_rights$ BEGIN
  PERFORM pg_catalog.set_config('aka_agent.v720_rights_before', {rights_digest_sql(p2_entries)}, true);
END $v720_rights$;
{chr(10).join(stmts720)}
{compare_block('v720_post', 'V720 hậu kiểm', p2_entries, 'post', 'ACL sau khi thu khác dự kiến', ignore=V719_ROLES)}
DO $v720_rights_after$ BEGIN
  IF {rights_digest_sql(p2_entries)} IS DISTINCT FROM pg_catalog.current_setting('aka_agent.v720_rights_before') THEN
    RAISE EXCEPTION 'V720: quyền hữu hiệu của role khác anon/authenticated bị đổi';
  END IF;
END $v720_rights_after$;
{no_target_access_block('v720_none', 'V720', p2_entries)}
COMMIT;
"""
write(MIG / 'migration_v720_anon_lockdown_p2_used.sql', v720)
rb720 = header([
    'Hoàn nguyên V720: trả quyền anon/authenticated trên các bảng máy chủ cũ dùng. MỞ LẠI LỖ HỔNG.',
    "Chỉ dùng khi một máy chủ chưa chuyển được bị gãy. Cần: SET LOCAL aka_agent.v720_rollback = 'approved-reopen-anon-used';",
]) + f"""BEGIN;
DO $v720_rb_gate$ BEGIN
  IF coalesce(pg_catalog.current_setting('aka_agent.v720_rollback', true), '') <> 'approved-reopen-anon-used' THEN
    RAISE EXCEPTION 'Hoàn nguyên V720 cần SET LOCAL aka_agent.v720_rollback = ''approved-reopen-anon-used''';
  END IF;
END $v720_rb_gate$;
SET LOCAL lock_timeout = '3s';
SET LOCAL search_path = public, extensions;
{compare_block('v720_rb_pre', 'Hoàn nguyên V720 preflight', p2_entries, 'post', 'trạng thái khác ngay sau V720; chưa đổi gì', ignore=V719_ROLES)}
""" + '\n'.join(
    f"GRANT {', '.join(privs_of(set(e['pre']), role))} ON {'SEQUENCE' if e['k'] == 'S' else 'TABLE'} {e['n']} TO {role};"
    for e in p2_entries for role in TARGET if privs_of(set(e['pre']), role)) + f"""
{compare_block('v720_rb_post', 'Hoàn nguyên V720 hậu kiểm', p2_entries, 'pre', 'ACL sau hoàn nguyên khác capture', ignore=V719_ROLES)}
COMMIT;
"""
write(MIG / 'rollback_v720_anon_lockdown_p2_used.sql', rb720)

# ---------- V721: chuyển bảng nháp sang schema không expose (DDL, ngoài giờ) ----------
archive = scope['draft_archive_schema']
drafts = sorted(r['name'] for r in p1_rel if r['kind'] in ('r', 'p') and is_draft(r['name']))
draft_views = sorted(r['name'] for r in cap['relations'] if r['kind'] in ('v', 'm') and is_draft(r['name']))
moves = [f"ALTER TABLE public.{ident(t)} SET SCHEMA {ident(archive)};" for t in drafts]
moves += [f"ALTER VIEW public.{ident(v)} SET SCHEMA {ident(archive)};" for v in draft_views]
v721 = header([
    f'V721 — Đợt 3: chuyển {len(drafts)} bảng nháp + {len(draft_views)} view nháp từ public sang schema {archive} (không expose qua API).',
    'DDL làm PostgREST nạp lại schema: CHỈ apply ngoài giờ làm việc, gộp với DDL khác (luật 03/12/2026).',
    'Cần V717 đã apply (bảng nháp đã hết quyền anon). Không xoá dữ liệu; xoá hẳn là quyết định riêng sau 30 ngày.',
    'Đo 04/12: 0 hàm/cron đang chạy tham chiếu các bảng này; 0 request REST tới chúng trong 24 giờ.',
    'Hoàn nguyên: rollback_v721_draft_tables_archive.sql (chuyển ngược về public, cũng ngoài giờ).',
]) + f"""BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '120s';
DO $v721_pre$ DECLARE v_missing text[]; BEGIN
  IF pg_catalog.to_regnamespace({lit(archive)}) IS NOT NULL THEN
    RAISE EXCEPTION 'V721: schema {archive} đã tồn tại' USING ERRCODE = '55000';
  END IF;
  SELECT array_agg(n) INTO v_missing FROM unnest(ARRAY[{','.join(lit(t) for t in drafts + draft_views)}]::text[]) n
   WHERE pg_catalog.to_regclass('public.' || pg_catalog.quote_ident(n)) IS NULL
      OR pg_catalog.has_table_privilege('anon', ('public.' || pg_catalog.quote_ident(n))::regclass, 'SELECT');
  IF v_missing IS NOT NULL THEN
    RAISE EXCEPTION 'V721: thiếu bảng hoặc anon còn quyền (chưa chạy V717?): %', v_missing[1:8] USING ERRCODE = '55000';
  END IF;
END $v721_pre$;
CREATE SCHEMA {ident(archive)} AUTHORIZATION postgres;
REVOKE ALL ON SCHEMA {ident(archive)} FROM PUBLIC;
GRANT USAGE ON SCHEMA {ident(archive)} TO service_role;
{chr(10).join(moves)}
COMMIT;
"""
write(MIG / 'migration_v721_draft_tables_archive.sql', v721)
back = [f"ALTER TABLE {ident(archive)}.{ident(t)} SET SCHEMA public;" for t in drafts]
back += [f"ALTER VIEW {ident(archive)}.{ident(v)} SET SCHEMA public;" for v in draft_views]
rb721 = header([
    'Hoàn nguyên V721: đưa bảng/view nháp về public (quyền anon vẫn đã thu bởi V717). Ngoài giờ làm việc.',
    "Cần: SET LOCAL aka_agent.v721_rollback = 'approved-restore-drafts';",
]) + f"""BEGIN;
DO $v721_rb_gate$ BEGIN
  IF coalesce(pg_catalog.current_setting('aka_agent.v721_rollback', true), '') <> 'approved-restore-drafts' THEN
    RAISE EXCEPTION 'Hoàn nguyên V721 cần SET LOCAL aka_agent.v721_rollback = ''approved-restore-drafts''';
  END IF;
END $v721_rb_gate$;
SET LOCAL lock_timeout = '3s';
{chr(10).join(back)}
DROP SCHEMA {ident(archive)};
COMMIT;
"""
write(MIG / 'rollback_v721_draft_tables_archive.sql', rb721)

# ---------- plan.json ----------
plan = {
    'captured_at': cap_at,
    'v717': {
        'draft_tables': sorted(r['name'] for r in p1_rel if r['kind'] in ('r', 'p') and is_draft(r['name'])),
        'real_tables': sorted(r['name'] for r in p1_rel if r['kind'] in ('r', 'p') and not is_draft(r['name'])),
        'views': sorted(r['name'] for r in p1_rel if r['kind'] in ('v', 'm')),
        'sequences': sorted(r['name'] for r in p1_seq),
        'functions': [{'signature': e['n'], 'trigger': e['is_trigger'], 'public_exec_before': e['public_exec'],
                       'preserve_grants': len(e['preserve'])} for e in p1_entries if e['t'] == 'f'],
    },
    'v720': {
        'tables': sorted(r['name'] for r in p2_rel),
        'sequences': sorted(r['name'] for r in p2_seq),
    },
    'kept_functions_anon': sorted(f['qual'] for f in kept_fn),
    'v719_roles': [{k: s[k] for k in ('role', 'tables', 'sequences', 'functions', 'schemas') if k in s} for s in role_specs],
    'v721': {'schema': archive, 'tables': drafts, 'views': draft_views},
}
(SNAP / 'plan.json').write_text(json.dumps(plan, ensure_ascii=False, indent=1) + '\n')
print(json.dumps({'v717': {k: len(v) for k, v in plan['v717'].items()}, 'v720': {k: len(v) for k, v in plan['v720'].items()},
                  'kept_functions': len(kept_fn), 'v721_tables': len(drafts), 'v721_views': len(draft_views)}, ensure_ascii=False))
