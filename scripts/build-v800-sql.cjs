#!/usr/bin/env node
// TikTok - Nhắn tin. Sinh từ pg_get_functiondef do anh bàn giao 16/12/2026.
// node scripts/build-v800-sql.cjs [--check]. Đối chiếu số trước khi apply, gộp DDL ngoài giờ.
// p1 → p2 → p3. Gỡ theo thứ tự ngược khi chiến dịch chưa được sử dụng.
'use strict'
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { createHash } = require('node:crypto')

const ROOT = path.resolve(__dirname, '..')
const DIR = path.join(ROOT, '.handoff/prod-functions')
const md5 = s => createHash('md5').update(s).digest('hex')
const q = s => s == null ? 'NULL' : `'${s.replaceAll("'", "''")}'`
const list = a => a.map(q).join(', ')
const version = 'v800'
const NAMES = {}
for (const n of [1, 2, 3]) {
  NAMES['p' + n] = `migration_${version}_tiktok_message_p${n}`
  NAMES['r' + n] = `rollback_${version}_tiktok_message_p${n}`
}
const table = 'private.auto_tiktok_messaged_users'
const roles = 'PUBLIC, anon, authenticated, service_role, aka_agent_desktop, aka_agent_chat_api'
const readSig = 'public.aka_agent_tiktok_messaged_v1(bigint,uuid,text[])'
const markSig = 'public.aka_agent_tiktok_message_mark_v1(bigint,uuid,text,text)'
const rpcExists = `to_regprocedure('${readSig}') IS NOT NULL OR to_regprocedure('${markSig}') IS NOT NULL`

const index = JSON.parse(fs.readFileSync(path.join(DIR, 'INDEX.json'), 'utf8'))
assert.equal(index.project, 'cgjbsmqtfhqvttudyjzq')
// Chốt đúng bộ quyền được duyệt ngày 16/12. Không lấy quyền đang có trên DB làm chuẩn.
const access = JSON.parse(fs.readFileSync(path.join(DIR, 'OWNER_ACL.json'), 'utf8'))
assert.equal(access.project, index.project)
assert.equal(createHash('sha256').update(JSON.stringify(access.functions)).digest('hex'),
  '46106764ff0336f041521dac1adb23856350b26f38d9a64de854a1d25f97332b', 'OWNER_ACL.json khác bản đã duyệt')
const approved = new Map(access.functions.map(entry => [entry.sig, entry]))
assert.equal(approved.size, index.functions.length)
const sources = index.functions.map(item => {
  const body = fs.readFileSync(path.join(DIR, item.file), 'utf8')
  const sig = item.sig.startsWith('private.') ? item.sig : 'public.' + item.sig
  assert.equal(md5(body), item.md5, item.file)
  assert.ok(body.startsWith('CREATE OR REPLACE FUNCTION ' + sig.split('(')[0] + '('))
  const rights = approved.get(sig)
  assert.ok(rights, 'Thiếu quyền ' + sig)
  return { ...item, sig, body, rights }
})
const source = name => sources.find(s => s.file === name + '.sql').body
const header = part => `-- ${NAMES[part]} · Sinh bằng scripts/build-v800-sql.cjs. DDL chỉ chạy ngoài giờ.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';
SET LOCAL search_path = pg_catalog, public;
`
const ledgerGuard = part => `  IF to_regclass('supabase_migrations.schema_migrations') IS NOT NULL THEN
    IF EXISTS (SELECT FROM supabase_migrations.schema_migrations
               WHERE name = '${NAMES[part]}' OR (name ~ '^migration_${version}_' AND name NOT IN (${list([NAMES.p1, NAMES.p2, NAMES.p3])}))) THEN
      RAISE EXCEPTION '${NAMES[part]} đã có trong sổ hoặc trùng số migration';
    END IF;
  END IF;`
const undoLedger = part => `DO $ledger$
BEGIN
  IF to_regclass('supabase_migrations.schema_migrations') IS NOT NULL THEN
    DELETE FROM supabase_migrations.schema_migrations WHERE name = '${NAMES[part]}';
  END IF;
END $ledger$;
COMMIT;
`
const p1 = header('p1') + `DO $pre$
BEGIN
${ledgerGuard('p1')}
  IF to_regclass('${table}') IS NOT NULL THEN RAISE EXCEPTION 'V800 p1 đã có bảng'; END IF;
END $pre$;

CREATE TABLE ${table} (
  campaign_id bigint NOT NULL,
  account_id bigint NOT NULL,
  recipient_uid text NOT NULL CHECK (recipient_uid ~ '^[1-9][0-9]{0,24}$'),
  username text,
  target_run_id bigint NOT NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (campaign_id, account_id, recipient_uid)
);
ALTER TABLE ${table} ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE ${table} FROM ${roles};
DO $post$
BEGIN
  IF NOT (SELECT relrowsecurity FROM pg_class WHERE oid = '${table}'::regclass)
     OR EXISTS (SELECT FROM pg_class c, aclexplode(c.relacl) a WHERE c.oid = '${table}'::regclass AND a.grantee <> c.relowner) THEN
    RAISE EXCEPTION 'V800 p1 sai quyền sổ đã nhắn';
  END IF;
END $post$;
COMMIT;
`
const r1 = header('r1') + `DO $pre$
BEGIN
  IF ${rpcExists} THEN RAISE EXCEPTION 'Gỡ V800 p2 trước'; END IF;
  IF EXISTS (SELECT FROM ${table}) THEN RAISE EXCEPTION 'Không xoá sổ đã có người nhận'; END IF;
END $pre$;
DROP TABLE ${table};
${undoLedger('p1')}`

// Chỉ thay các đoạn duy nhất, gỡ dùng chính cặp ngược. Không ghi lại cả thân production vào hai bản SQL.
const allow = ["'tiktok_comment_seeding'", "'tiktok_comment_seeding', 'tiktok_message'"]
const allowList = allow.map(x => '    ' + x + ',')
const journey = [
  ["v_action IS DISTINCT FROM 'tiktok_comment_seeding'", "v_action IS NULL OR v_action NOT IN ('tiktok_comment_seeding', 'tiktok_message')"],
  [`coalesce(nullif(btrim(d.data #>> '{tiktok,owner}'), ''),
           CASE WHEN btrim(coalesce(i.uid, '')) LIKE '@%' THEN btrim(i.uid) END, '')`,
   `CASE WHEN v_action = 'tiktok_message' THEN d.data #>> '{tiktok,username}'
         ELSE coalesce(nullif(btrim(d.data #>> '{tiktok,owner}'), ''),
           CASE WHEN btrim(coalesce(i.uid, '')) LIKE '@%' THEN btrim(i.uid) END, '') END`],
  [`coalesce(nullif(d.data #>> '{tiktok,author,nickname}', ''), d.data #>> '{tiktok,ownerName}', '')`,
   `CASE WHEN v_action = 'tiktok_message' THEN d.data #>> '{tiktok,nickname}'
         ELSE coalesce(nullif(d.data #>> '{tiktok,author,nickname}', ''), d.data #>> '{tiktok,ownerName}', '') END`]
]
// Cùng một cách chuẩn hoá cho preview / route / snapshot. Không dùng nhánh từ khoá của V778 cho link video.
function messageBranch(indent, withInput) {
  const anchor = indent + "ELSIF v_action = 'tiktok_comment_seeding' THEN"
  const body = String.raw`ELSIF v_action = 'tiktok_message' THEN
  v_scope := 'portable';
  IF v_platform = 'tiktok' AND v_contact_type = 'campaign_input' THEN
    SELECT 'tiktok_video_url', 'https://www.tiktok.com/@' || m[1] || '/video/' || m[2]
    INTO v_target_kind, v_target_value
    FROM unnest(ARRAY[v_uid, v_url]) WITH ORDINALITY AS links(link, ord)
    CROSS JOIN LATERAL regexp_match(lower(btrim(link)),
      '^(?:https?://)?(?!(?:vt|vm)\.tiktok\.com)(?:[a-z0-9-]+\.)*tiktok\.com/@([a-z0-9_.]{1,23}[a-z0-9_])/(?:video|photo)/([0-9]{8,25})/?(?:[?#].*)?$') AS m
    WHERE m IS NOT NULL ORDER BY ord LIMIT 1;
  ELSE
    SELECT target.kind, target.value INTO v_target_kind, v_target_value
    FROM private.aka_agent_tiktok_group_target('accounts', v_platform, v_contact_type, v_uid, v_url) AS target;
  END IF;` + (withInput ? `
  v_input_uid := v_target_value;
  v_name := CASE WHEN v_target_kind = 'tiktok_video_url' THEN
    split_part(v_target_value, '/', 4) || ' · video ' || split_part(v_target_value, '/', 6)
    ELSE v_target_value END;` : '')
  return [anchor, body.split('\n').map(l => indent + l).join('\n') + '\n' + anchor]
}
const edits = {
  aka_agent_bind_campaign_data_group_source: [allowList],
  aka_agent_preflight_campaign_data_group_change: [allowList],
  aka_agent_preview_data_group_campaign_targets: [allowList],
  aka_agent_internal_preview_data_group_target_key: [messageBranch('  ', false)],
  aka_agent_internal_route_data_group_member_v186_internal: [messageBranch('  ', true)],
  aka_agent_snapshot_data_group_to_direct_campaign_v205_internal: [
    allowList, messageBranch('    ', true),
    ["WHEN v_target_kind IN ('tiktok_account', 'tiktok_keyword')", "WHEN v_target_kind IN ('tiktok_account', 'tiktok_keyword', 'tiktok_video_url')"]
  ],
  aka_agent_engine_finish_campaign_v2: [allow],
  'private.aka_agent_campaign_repeat_config': [allow],
  'private.aka_agent_journey_non_person_action': [allow],
  'private.aka_agent_journey_tiktok_group_row': journey
}
const once = (s, [from, to]) => {
  assert.equal(s.split(from).length - 1, 1, from)
  return s.replace(from, () => to)
}
const reverse = pairs => [...pairs].reverse().map(([a, b]) => [b, a])
const patches = sources.filter(f => f.body.includes("'tiktok_comment_seeding'")).map(f => {
  const pairs = edits[f.file.replace(/\.sql$/, '')]
  const next = pairs.reduce(once, f.body)
  assert.equal(reverse(pairs).reduce(once, next), f.body)
  return { ...f, pairs, next, after: md5(next) }
})
assert.equal(patches.length, 10)

function patchSql(undo) {
  const cases = patches.map(({ sig, md5, after, pairs, rights }) => {
    const changes = undo ? reverse(pairs) : pairs
    const steps = changes.map(([from, to]) => `[$src$${from}$src$, $dst$${to}$dst$]`).join(',\n        ')
    return `    (${q(sig)}, '${undo ? after : md5}', '${undo ? md5 : after}',
     ${q(rights.owner)}, ${q(rights.acl)}, ${rights.security_definer}, ARRAY[${list(rights.config)}]::text[], ARRAY[${steps}])`
  })
  return `-- So với OWNER_ACL.json (${access.readAt}) trước khi chạy từng phép thay và kiểm lại ngay sau đó.
-- So nguyên ACL gồm cả người cấp quyền, quyền cấp tiếp và thứ tự. MD5 bao gồm cả volatility và SET.
DO $patch$
DECLARE
  f record;
  fn oid;
  def text;
  attrs jsonb;
  access_ok boolean;
  pair text[];
BEGIN
  FOR f IN SELECT * FROM (VALUES
${cases.join(',\n')}
  ) AS plan(sig, before_md5, after_md5, expected_owner, expected_acl, expected_definer, expected_config, edits) LOOP
    fn := to_regprocedure(f.sig);
    SELECT pg_get_functiondef(p.oid), jsonb_build_array(p.proowner, p.proacl, p.prosecdef, p.provolatile, p.proconfig),
           pg_get_userbyid(p.proowner) = f.expected_owner AND p.proacl::text = f.expected_acl
             AND p.prosecdef = f.expected_definer AND p.proconfig = f.expected_config
      INTO def, attrs, access_ok FROM pg_proc p WHERE p.oid = fn;
    IF md5(def) IS DISTINCT FROM f.before_md5 THEN
      RAISE EXCEPTION 'V800 sai thân hàm % trước khi vá (% thay vì %)', f.sig, md5(def), f.before_md5;
    END IF;
    IF access_ok IS NOT TRUE THEN
      RAISE EXCEPTION 'V800 sai owner, ACL, SECURITY hoặc config đã duyệt của %', f.sig;
    END IF;
    FOREACH pair SLICE 1 IN ARRAY f.edits LOOP
      IF cardinality(string_to_array(def, pair[1])) <> 2 THEN RAISE EXCEPTION 'V800 sai điểm vá %', f.sig; END IF;
      def := replace(def, pair[1], pair[2]);
    END LOOP;
    IF md5(def) <> f.after_md5 THEN RAISE EXCEPTION 'V800 sai bản vá %', f.sig; END IF;
    EXECUTE def;
    IF NOT EXISTS (SELECT FROM pg_proc p WHERE p.oid = fn AND p.oid = to_regprocedure(f.sig)
         AND md5(pg_get_functiondef(p.oid)) = f.after_md5
         AND jsonb_build_array(p.proowner, p.proacl, p.prosecdef, p.provolatile, p.proconfig) = attrs) THEN
      RAISE EXCEPTION 'V800 sai thân hàm hoặc quyền sau khi vá %', f.sig;
    END IF;
  END LOOP;
END $patch$;
`
}

// Giữ nguyên phép kiểm run và lease của cả hai hàm sổ video. Chỉ đổi khuôn lỗi trả về theo hợp đồng.
function leaseGuard(fn) {
  const guard = source(fn).match(/  SELECT \* INTO r FROM public\.auto_engine_target_runs[\s\S]*?  END IF;\n/)[0]
  return guard.replaceAll(/'reason', '(?:run_closed|ownership_lost)'/g, "'code', 'lease_invalid'")
}
const lease = leaseGuard('aka_agent_tiktok_commented_v1')
assert.equal(lease, leaseGuard('aka_agent_tiktok_comment_mark_v1'))
// TT20 là lần duy nhất đã ghi sổ nhưng TikTok xác nhận không giao và engine đưa data về hàng đợi.
// Thiếu bằng chứng (kể cả lượt cũ đã dọn), kết quả không rõ hoặc chỉ gửi được chữ đều giữ dấu.
const rejected = `EXISTS (
      SELECT FROM public.auto_engine_target_runs prev
       WHERE prev.id = m.target_run_id AND prev.campaign_id = m.campaign_id AND prev.account_id = m.account_id
         AND prev.completed_at IS NOT NULL AND prev.close_reason = 'reported'
         AND prev.final_target_status = 'chờ xử lý' AND prev.final_error_code = 'err_tiktok_message_rate_limited')`
const readFn = `CREATE OR REPLACE FUNCTION public.aka_agent_tiktok_messaged_v1(p_target_run_id bigint, p_lease_token uuid, p_recipient_uids text[])
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
 SET statement_timeout TO '10s'
AS $function$
DECLARE
  r public.auto_engine_target_runs%ROWTYPE;
BEGIN
${lease}  IF cardinality(p_recipient_uids) > 200 THEN RETURN jsonb_build_object('ok', false, 'code', 'too_many'); END IF;
  RETURN jsonb_build_object('ok', true, 'messaged', coalesce((
    SELECT jsonb_agg(m.recipient_uid ORDER BY m.recipient_uid) FROM ${table} m
     WHERE m.campaign_id = r.campaign_id AND m.account_id = r.account_id AND m.recipient_uid = ANY(p_recipient_uids)
       AND NOT ${rejected}
  ), '[]'::jsonb));
END $function$
`
const markFn = `CREATE OR REPLACE FUNCTION public.aka_agent_tiktok_message_mark_v1(p_target_run_id bigint, p_lease_token uuid, p_recipient_uid text, p_username text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
 SET statement_timeout TO '10s'
AS $function$
DECLARE
  r public.auto_engine_target_runs%ROWTYPE;
BEGIN
  IF p_recipient_uid IS NULL OR p_recipient_uid !~ '^[1-9][0-9]{0,24}$' THEN
    RETURN jsonb_build_object('ok', false, 'code', 'invalid_uid');
  END IF;
${lease}  INSERT INTO ${table} AS m (campaign_id, account_id, recipient_uid, username, target_run_id)
  VALUES (r.campaign_id, r.account_id, p_recipient_uid, CASE WHEN length(p_username) BETWEEN 1 AND 25 THEN p_username END, r.id)
  ON CONFLICT (campaign_id, account_id, recipient_uid) DO UPDATE
     SET target_run_id = excluded.target_run_id, username = excluded.username, created_at = excluded.created_at
   WHERE ${rejected};
  RETURN jsonb_build_object('ok', true, 'existed', NOT FOUND);
END $function$
`
// Hai RPC mới kế thừa đúng quyền của từng RPC sổ video tương ứng, kể cả khi kiểm trước DROP.
const rpcs = [
  { sig: readSig, def: readFn, rights: approved.get('public.aka_agent_tiktok_commented_v1(bigint,uuid,text[])') },
  { sig: markSig, def: markFn, rights: approved.get('public.aka_agent_tiktok_comment_mark_v1(bigint,uuid,text,text)') }
]
const verifyRpcs = rpcs.map(({ sig, def, rights }) => `  IF NOT EXISTS (
    SELECT FROM pg_proc p WHERE p.oid = to_regprocedure('${sig}') AND md5(pg_get_functiondef(p.oid)) = '${md5(def)}'
      AND pg_get_userbyid(p.proowner) = ${q(rights.owner)} AND p.proacl::text = ${q(rights.acl)}
      AND p.prosecdef = ${rights.security_definer} AND p.proconfig = ARRAY[${list(rights.config)}]::text[]
      AND has_function_privilege('aka_agent_desktop', p.oid, 'EXECUTE') AND has_function_privilege('service_role', p.oid, 'EXECUTE')
      AND NOT has_function_privilege('anon', p.oid, 'EXECUTE') AND NOT has_function_privilege('authenticated', p.oid, 'EXECUTE')
      AND NOT has_function_privilege('aka_agent_chat_api', p.oid, 'EXECUTE')
      AND NOT EXISTS (SELECT FROM aclexplode(p.proacl) a
        WHERE a.grantee NOT IN (p.proowner, 'aka_agent_desktop'::regrole, 'service_role'::regrole))
  ) THEN RAISE EXCEPTION 'V800 sai thân hoặc quyền ${sig}'; END IF;`).join('\n')
const p2 = header('p2') + `-- Nguồn pg_get_functiondef của ${index.project} lúc ${index.readAt}. MD5 trước → sau
${patches.map(f => `-- ${f.sig}  ${f.md5} → ${f.after}`).join('\n')}
${rpcs.map(f => `-- ${f.sig}  mới → ${md5(f.def)}`).join('\n')}
DO $pre$
BEGIN
${ledgerGuard('p2')}
  IF to_regclass('${table}') IS NULL THEN RAISE EXCEPTION 'V800 chưa có p1'; END IF;
  IF ${rpcExists} THEN RAISE EXCEPTION 'V800 p2 đã có RPC'; END IF;
END $pre$;

${patchSql(false)}
-- Sổ ghi trước Enter. Chỉ cho ghi lại sau TT20 đã chốt trả data về hàng đợi.
${rpcs.map(({ sig, def }) => `${def.trimEnd().replace('CREATE OR REPLACE FUNCTION', 'CREATE FUNCTION')};
REVOKE ALL ON FUNCTION ${sig} FROM ${roles};
GRANT EXECUTE ON FUNCTION ${sig} TO service_role, aka_agent_desktop;`).join('\n\n')}

DO $post$
BEGIN
${verifyRpcs}
END $post$;
COMMIT;
`
const r2 = header('r2') + `DO $pre$
BEGIN
  IF EXISTS (SELECT FROM public.auto_campaign_actions WHERE id = 'tiktok_message') THEN RAISE EXCEPTION 'Gỡ V800 p3 trước'; END IF;
${verifyRpcs}
END $pre$;

${patchSql(true)}
DROP FUNCTION ${readSig};
DROP FUNCTION ${markSig};
${undoLedger('p2')}`

// V793 chỉ thêm mã và chính sách, không ghi engine.error_watch.knownCodes.
// Hai ghi chú dùng tín hiệu riêng vì engine lấy note từ log của outcome không thành công.
const errors = [
  { public: 'TT15', key: 'not_allowed', title: 'Người này không nhận tin nhắn từ tài khoản của bạn', cls: 'target_permanent' },
  { public: 'TT16', key: 'recipient_suspended', title: 'Tài khoản người nhận đã bị đình chỉ', cls: 'target_permanent', notFound: true },
  { public: 'TT17', key: 'blocked', title: 'TikTok chặn tin nhắn này vì nội dung', cls: 'content_config', count: true, pause: true },
  { public: 'TT18', key: 'unknown', title: 'Chưa xác nhận được tin đã gửi', cls: 'unknown_delivery', count: true },
  { public: 'TT19', key: 'box_not_found', title: 'Không mở được khung tin nhắn với người này', cls: 'ui_changed', pause: true },
  { public: 'TT20', key: 'rate_limited', title: 'TikTok đang giới hạn gửi tin nhắn của tài khoản', cls: 'account_restricted', lock: true, requeue: true, suppress: true },
  { public: 'TT21', key: 'partial', title: 'Đã gửi chữ, chưa gửi được ảnh', cls: 'target_temporary', count: true },
  // Đã gửi chữ nên giữ sổ, tính lượt và chốt data ngay cả khi ảnh bị giới hạn.
  { public: 'TT21', key: 'partial_rate_limited', title: 'Đã gửi chữ, chưa gửi được ảnh', cls: 'target_temporary', count: true, lock: true },
  { key: 'self', title: 'Đây là chính tài khoản đang gửi.', cls: 'already_done', suppress: true },
  { key: 'duplicate', title: 'Đã nhắn người này trong chiến dịch.', cls: 'already_done', suppress: true }
].map(e => ({ ...e, code: 'err_tiktok_message_' + e.key }))
const errorCodes = list(errors.map(e => e.code))
const publicCodes = list([...new Set(errors.map(e => e.public).filter(Boolean))])
const policyRows = errors.map(e => {
  const status = e.suppress ? 'NULL' : `(SELECT id FROM public.auto_status WHERE code = 'campaign_detail_${e.notFound ? 'not_found' : 'failed'}' AND component_type = 'campaign_detail' ORDER BY id LIMIT 1)`
  return `  (${q(e.code)}, ${status}, '${e.suppress ? 'suppress' : 'write'}', ${q(e.title)}, ${q(e.public ? e.title + ' (' + e.public + ').' : null)},
    '${e.count ? 'count' : 'no_count'}', '${e.pause ? 'increment' : 'ignore'}', ${e.pause ? 4 : 'NULL'}, '${e.requeue ? 'requeue' : 'complete'}', 'skip',
    ${e.lock ? "ARRAY['tiktok_message']::text[], 'fixed_minutes', 60, 'end_unit'" : "'{}'::text[], 'fixed_minutes', NULL, 'continue'"},
    '${e.count || e.pause ? 'full' : 'none'}', '${e.pause ? 'pause' : 'none'}', 'none', 'none', ${q('[V800] ' + e.title)}, '${version}')`
}).join(',\n')
const policies = `INSERT INTO public.auto_error (error_type, error_name, error_desc, error_code, noti_running_process, noti_campaign,
  public_code, customer_title, customer_help, detail_status, counts_toward_limit, counts_toward_bad_target, error_class) VALUES
${errors.map(e => `  ('engine', ${q(e.title)}, ${q('V800: ' + e.title)}, ${q(e.code)}, ${q(e.title)}, ${q(e.title)}, ${q(e.public)}, ${q(e.title)}, NULL,
    ${q(e.suppress ? null : e.notFound ? 'không tồn tại' : 'thất bại')}, false, false, ${q(e.cls)})`).join(',\n')};

INSERT INTO public.auto_outcome_policies (error_code, detail_status_id, detail_mode, log_template, campaign_note_template, quota_effect,
  target_streak_effect, streak_threshold, target_effect, remaining_steps, lock_action_codes, lock_mode, lock_minutes, run_effect,
  pace_mode, campaign_effect, account_effect, login_effect, description, source) VALUES
${policyRows};

-- TT10 của V758 khoá Comment TikTok. Chỉ đổi đích khoá khi đang nhắn tin.
INSERT INTO public.auto_outcome_policies (error_code, action_code, lock_action_codes, description, source)
VALUES ('err_tiktok_page_error', 'tiktok_message', ARRAY['tiktok_message']::text[], '[V800] Lỗi trang khi nhắn tin TikTok', '${version}');
`

function dataSql({ BLOCKS, ELEMENTS, REUSED }) {
  assert.equal(BLOCKS.length, 5)
  const blocks = list(BLOCKS.map(b => b.name))
  const elements = list(ELEMENTS.map(e => e.name))
  const verifyAssets = [
    ...BLOCKS.map(b => `(SELECT md5(code) FROM public.auto_blocks WHERE name = ${q(b.name)} AND is_builtin) IS DISTINCT FROM '${md5(b.code)}'`),
    ...ELEMENTS.map(e => `(SELECT md5(xpath) FROM public.auto_elements WHERE name = ${q(e.name)} AND is_builtin) IS DISTINCT FROM '${md5(e.xpath)}'`)
  ].join('\n     OR ')
  const p3 = header('p3') + `DO $pre$
BEGIN
${ledgerGuard('p3')}
${verifyRpcs}
  IF EXISTS (SELECT FROM public.auto_campaign_actions WHERE id = 'tiktok_message')
     OR EXISTS (SELECT FROM public.auto_account_actions WHERE code = 'tiktok_message')
     OR EXISTS (SELECT FROM public.auto_system_settings WHERE key = 'tiktok.message_max_chars')
     OR EXISTS (SELECT FROM public.aka_crm_status WHERE type = 'content_type' AND name = 'tiktok_message')
     OR EXISTS (SELECT FROM public.auto_blocks WHERE name IN (${blocks}))
     OR EXISTS (SELECT FROM public.auto_elements WHERE name IN (${elements}))
     OR EXISTS (SELECT FROM public.auto_error WHERE public_code IN (${publicCodes}) OR error_code IN (${errorCodes}))
     OR EXISTS (SELECT FROM public.auto_outcome_policies WHERE source = '${version}' OR error_code IN (${errorCodes})) THEN
    RAISE EXCEPTION 'V800 p3 đã có dữ liệu';
  END IF;
  IF NOT EXISTS (SELECT FROM public.auto_error WHERE error_code = 'err_tiktok_page_error' AND public_code = 'TT10' AND is_active AND NOT is_delete)
     OR (SELECT count(*) FROM public.auto_elements WHERE name IN (${list(REUSED)}) AND is_builtin AND btrim(xpath) <> '') <> ${REUSED.length} THEN
    RAISE EXCEPTION 'V800 cần mã TT10 và element của V758 / V782';
  END IF;
END $pre$;

INSERT INTO public.auto_system_settings (key, value, description, is_secret, is_active)
VALUES ('tiktok.message_max_chars', '1000', 'Độ dài tin nhắn TikTok để hỏi khi lưu (tạm thời, chờ đo trên TikTok web).', false, true);
INSERT INTO public.aka_crm_status (type, name, description, stt_by_type, is_active)
VALUES ('content_type', 'tiktok_message', 'Tin nhắn TikTok', (SELECT coalesce(max(stt_by_type), 0) + 1 FROM public.aka_crm_status WHERE type = 'content_type'), true);
INSERT INTO public.auto_account_actions (flatform_type, name, code, is_active, is_delete, operation_class)
VALUES ('tiktok', 'Nhắn tin TikTok', 'tiktok_message', true, false, 'delivery');
INSERT INTO public.auto_campaign_actions (id, name, flatform_type, is_active, is_delete, workflow_id, limit_check_action_codes,
  allow_multiple_accounts, allow_secondary_account, show_staff_delivery_cooldown)
VALUES ('tiktok_message', 'TikTok - Nhắn tin', 'tiktok', false, false, NULL, ARRAY['tiktok_message']::text[], true, false, false);

-- facebook_uid là mã danh mục chung cũ bắt buộc như V778. Loại thật do category_item quyết định.
INSERT INTO public.auto_campaign_action_data_types (campaign_action_id, data_type_category_item_id, data_type_code, target_contact_type,
  can_source, can_target, sort_order, is_active, is_delete)
SELECT 'tiktok_message', i.id, 'facebook_uid', v.contact_type, false, true, v.sort_order, true, false
FROM public.category_item i JOIN public.category_type t ON t.id = i.category_type_id
JOIN (VALUES ('tiktok_person', 'person', 110), ('tiktok_video_url', 'campaign_input', 120)) v(code, contact_type, sort_order) ON i.code = v.code
WHERE t.namespace = 'common' AND t.code = 'data_type' AND t.is_active AND i.is_active;

${BLOCKS.map(b => {
    assert.ok(!b.code.includes('$ttblock$'))
    return `INSERT INTO public.auto_blocks (name, description, icon, category, kind, code, config_schema, output_schema, default_config, is_builtin)
VALUES (${q(b.name)}, ${q(b.description)}, ${q(b.icon)}, 'tiktok', 'js', $ttblock$${b.code}$ttblock$, '[]'::jsonb, '[]'::jsonb, '{}'::jsonb, true);`
  }).join('\n')}
INSERT INTO public.auto_elements (name, xpath, description, category, is_builtin) VALUES
${ELEMENTS.map(e => `  (${q(e.name)}, ${q(e.xpath)}, ${q(e.description)}, 'tiktok', true)`).join(',\n')};

${policies}
DO $post$
BEGIN
  IF ${verifyAssets} THEN RAISE EXCEPTION 'V800 p3 sai block / element'; END IF;
  IF (SELECT count(*) FROM public.auto_campaign_action_data_types WHERE campaign_action_id = 'tiktok_message' AND can_target AND is_active AND NOT is_delete) <> 2
     OR (SELECT count(*) FROM public.auto_error WHERE error_code IN (${errorCodes}) AND is_active AND NOT is_delete) <> ${errors.length}
     OR (SELECT count(*) FROM public.auto_outcome_policies WHERE source = '${version}' AND is_active AND NOT is_delete
         AND (detail_mode IS DISTINCT FROM 'write' OR detail_status_id IS NOT NULL)) <> ${errors.length + 1} THEN
    RAISE EXCEPTION 'V800 p3 thiếu loại data, mã lỗi hoặc chính sách';
  END IF;
END $post$;
COMMIT;
`
  const r3 = header('r3') + `DO $pre$
BEGIN
  IF NOT EXISTS (SELECT FROM public.auto_campaign_actions WHERE id = 'tiktok_message' AND NOT is_active) THEN
    RAISE EXCEPTION 'V800 p3 chưa chạy hoặc đã thay đổi';
  END IF;
  IF EXISTS (SELECT FROM public.auto_campaigns WHERE action_id = 'tiktok_message') OR EXISTS (SELECT FROM ${table}) THEN
    RAISE EXCEPTION 'Không gỡ V800 khi đã có chiến dịch hoặc người nhận';
  END IF;
  IF ${verifyAssets} THEN RAISE EXCEPTION 'Không gỡ block / element đã thay đổi'; END IF;
END $pre$;
DELETE FROM public.auto_outcome_policies WHERE source = '${version}' AND error_code IN (${errorCodes}, 'err_tiktok_page_error');
DELETE FROM public.auto_error WHERE error_code IN (${errorCodes});
DELETE FROM public.auto_elements WHERE name IN (${elements});
DELETE FROM public.auto_blocks WHERE name IN (${blocks});
DELETE FROM public.auto_campaign_action_data_types WHERE campaign_action_id = 'tiktok_message';
DELETE FROM public.auto_campaign_actions WHERE id = 'tiktok_message';
DELETE FROM public.auto_account_actions WHERE code = 'tiktok_message';
DELETE FROM public.aka_crm_status WHERE type = 'content_type' AND name = 'tiktok_message';
DELETE FROM public.auto_system_settings WHERE key = 'tiktok.message_max_chars';
${undoLedger('p3')}`
  return { p3, r3 }
}

const sql = { p1, p2, r1, r2, ...dataSql(require('./tiktok-message/blocks/index.cjs')) }
module.exports = { sql, NAMES, sources, patches, rpcs, policies, errors }
if (require.main === module) {
  for (const [key, name] of Object.entries(NAMES)) {
    const file = path.join(ROOT, 'migrations', name + '.sql')
    if (process.argv.includes('--check')) assert.ok(fs.readFileSync(file, 'utf8') === sql[key], 'Khác ' + name)
    else fs.writeFileSync(file, sql[key])
    console.log(name, md5(sql[key]))
  }
  for (const f of patches) console.log(f.sig, f.md5, '→', f.after)
  for (const rpc of rpcs) console.log(rpc.sig, md5(rpc.def))
}
