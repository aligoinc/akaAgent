#!/usr/bin/env node
/**
 * Kiểm V755 (nguồn data tìm được trên Facebook + nhớ bài đã đọc) trên PostgreSQL 17 cục bộ.
 *
 *   CHAT_REPO=<akaAgentChatApi> LC_ALL=C node scripts/find-data-sources/v755-smoke.cjs
 *
 * Bảng có sẵn chỉ dựng đúng các cột V755 đọc; hai hàm phiên Desktop chép nguyên văn production (10/12/2026).
 */
'use strict'
const fs = require('node:fs')
const path = require('node:path')
const assert = require('node:assert/strict')
const { startCluster } = require('../fixtures/campaign-outcome-engine/pg-fixture.cjs')

const ROOT = path.join(__dirname, '..', '..')
const MIGRATION = fs.readFileSync(path.join(ROOT, 'migrations/migration_v755_find_data_sources.sql'), 'utf8')
const ROLLBACK = fs.readFileSync(path.join(ROOT, 'migrations/rollback_v755_find_data_sources.sql'), 'utf8')
const PORT = Number(process.env.V755_PORT || 55755)

const SCHEMA = `
CREATE ROLE anon NOLOGIN; CREATE ROLE authenticated NOLOGIN; CREATE ROLE service_role NOLOGIN BYPASSRLS;
CREATE ROLE aka_agent_desktop NOLOGIN; CREATE ROLE aka_agent_chat_api NOLOGIN;
CREATE SCHEMA private; CREATE SCHEMA supabase_migrations;
GRANT USAGE ON SCHEMA public, private TO anon, authenticated, service_role, aka_agent_desktop, aka_agent_chat_api;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON FUNCTIONS TO anon, authenticated, service_role;
CREATE TABLE supabase_migrations.schema_migrations (version text PRIMARY KEY, name text, statements text[]);
CREATE TABLE public.org_staff (id bigint PRIMARY KEY, organization_id bigint, is_admin_akabiz boolean DEFAULT false,
  is_active boolean DEFAULT true, deleted_at timestamptz);
CREATE TABLE private.aka_agent_desktop_users (auth_user_id uuid PRIMARY KEY, staff_id bigint);
CREATE TABLE public.auto_campaigns (id bigint PRIMARY KEY, staff_id bigint, organization_id bigint, name text, action_id text);
CREATE TABLE public.auto_account_contact_groups (id bigint PRIMARY KEY, staff_id bigint, organization_id bigint, name text,
  is_delete boolean DEFAULT false);
CREATE TABLE public.auto_account_contacts (id bigint PRIMARY KEY, contact_type text, flatform_type text, uid text, phone text,
  name text, staff_id bigint, organization_id bigint);
CREATE TABLE public.auto_account_contact_group_members (id bigint PRIMARY KEY, group_id bigint, contact_id bigint,
  is_delete boolean DEFAULT false);
CREATE TABLE public.auto_data_ingest_batches (id bigint PRIMARY KEY, request_id text);
CREATE TABLE public.auto_account_contact_group_member_origins (id bigserial PRIMARY KEY, membership_id bigint, kind text,
  batch_id bigint);
-- Nguyên văn production (10/12/2026).
CREATE OR REPLACE FUNCTION private.aka_agent_staff_scope_for_request()
 RETURNS bigint LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'pg_catalog'
AS $function$
DECLARE v_claims jsonb; v_user uuid; v_staff bigint;
BEGIN
 IF current_setting('role',true) IS DISTINCT FROM 'aka_agent_desktop' THEN RETURN NULL; END IF;
 BEGIN
  v_claims := NULLIF(current_setting('request.jwt.claims',true),'')::jsonb;
  IF v_claims->>'role' IS DISTINCT FROM 'aka_agent_desktop' THEN RETURN 0; END IF;
  v_user := NULLIF(v_claims->>'sub','')::uuid;
 EXCEPTION WHEN invalid_text_representation THEN RETURN 0;
 END;
 SELECT staff_id INTO v_staff FROM private.aka_agent_desktop_users WHERE auth_user_id=v_user;
 RETURN COALESCE(v_staff,0);
END;
$function$;
CREATE OR REPLACE FUNCTION private.aka_agent_desktop_data_context()
 RETURNS TABLE(staff_id bigint, organization_id bigint, system_admin boolean)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
 SELECT s.id, s.organization_id,
   COALESCE(s.is_admin_akabiz AND s.is_active AND s.deleted_at IS NULL,false)
 FROM public.org_staff s
 WHERE current_setting('role',true)='aka_agent_desktop'
   AND s.id=(SELECT private.aka_agent_staff_scope_for_request());
$function$;
INSERT INTO public.org_staff (id, organization_id) VALUES (10, 1), (11, 1), (20, 2);
INSERT INTO private.aka_agent_desktop_users VALUES ('00000000-0000-0000-0000-000000000010', 10),
  ('00000000-0000-0000-0000-000000000011', 11), ('00000000-0000-0000-0000-000000000020', 20);
INSERT INTO public.auto_campaigns VALUES
  (100, 10, 1, 'Tìm data BĐS', 'facebook_find_data_group'),
  (101, 10, 1, 'Tìm data search', 'facebook_find_data_search'),
  (110, 11, 1, 'Của đồng nghiệp', 'facebook_find_data_group'),
  (200, 20, 2, 'Tổ chức 2', 'facebook_find_data_group');
INSERT INTO public.auto_account_contact_groups VALUES (500, 10, 1, 'SĐT', false), (501, 11, 1, 'Đồng nghiệp', false);
INSERT INTO public.auto_account_contacts VALUES
  (1, 'phone', NULL, '0901234567', '0901 234 567', 'A', 10, 1),
  (2, 'person', 'facebook', 'https://www.facebook.com/profile.php?id=100012345', NULL, 'B', 10, 1),
  (3, 'phone', NULL, '0911111111', '0911111111', 'Upload', 10, 1),
  (4, 'group', 'facebook', 'https://www.facebook.com/groups/bds.hanoi/', NULL, 'Group BĐS', 10, 1),
  (5, 'phone', NULL, '0901234567', '0901234567', 'Đồng nghiệp', 11, 1);
INSERT INTO public.auto_account_contact_group_members VALUES (900, 500, 1, false), (901, 500, 2, false), (902, 500, 3, false),
  (903, 500, 4, false), (904, 501, 5, false);
INSERT INTO public.auto_data_ingest_batches VALUES
  (1, 'find-data:100:55:7:500:phone:0:abc:v1'), (2, 'find-data:101:56:8:500:phone:0:def:v1'),
  (3, 'upload:xyz'), (4, 'find-data:100:55:7:500:facebook_uid:0:ghi:v1'), (5, 'find-data:101:56:8:500:facebook_group:0:j:v1'),
  (6, 'find-data:110:60:9:501:phone:0:k:v1');
INSERT INTO public.auto_account_contact_group_member_origins (membership_id, kind, batch_id) VALUES
  (900, 'scan', 1), (900, 'scan', 2), (901, 'scan', 4), (902, 'upload', 3), (903, 'scan', 5), (904, 'scan', 6);
`

let passed = 0
async function check(name, fn) {
  try { await fn(); passed++; console.log(`PASS ${name}`) } catch (err) { console.error(`FAIL ${name}`); throw err }
}
const LEDGER = `INSERT INTO supabase_migrations.schema_migrations VALUES ('20261210000000', 'migration_v755_find_data_sources', ARRAY['x'])`

async function asDesktop(db, staff, sql, params) {
  await db.query('BEGIN')
  try {
    await db.query(`SELECT set_config('request.jwt.claims', $1, true)`,
      [JSON.stringify({ role: 'aka_agent_desktop', sub: `00000000-0000-0000-0000-0000000000${String(staff).padStart(2, '0')}` })])
    await db.query('SET LOCAL ROLE aka_agent_desktop')
    const r = await db.query(sql, params)
    await db.query('COMMIT')
    return r
  } catch (err) { await db.query('ROLLBACK'); throw err }
}
const call = (db, staff, action, payload) => asDesktop(db, staff, 'SELECT public.aka_agent_find_data_sources($1, $2::jsonb) r',
  [action, JSON.stringify(payload)]).then(r => r.rows[0].r)
const control = async (db, staff, org, action, payload) => {
  await db.query('BEGIN')
  try {
    await db.query('SET LOCAL ROLE service_role')
    const r = await db.query('SELECT public.aka_agent_control_find_data_sources($1, $2, $3, $4::jsonb) r', [staff, org, action, JSON.stringify(payload)])
    await db.query('COMMIT')
    return r.rows[0].r
  } catch (err) { await db.query('ROLLBACK'); throw err }
}
const rejects = async (promise, pattern) => {
  let error
  try { await promise } catch (err) { error = err }
  assert.ok(error, 'phải lỗi')
  assert.match(String(error.message), pattern)
}

const SOURCES = [
  {
    kind: 'post', postKey: 'p1', postUrl: 'https://www.facebook.com/groups/bds.hanoi/posts/111/', containerKind: 'group',
    containerName: 'BĐS Hà Nội', containerUrl: 'https://www.facebook.com/groups/bds.hanoi', authorName: 'Chị A',
    authorUid: '100012345', authorUrl: 'https://www.facebook.com/profile.php?id=100012345',
    postContent: 'Cần mua nhà 3 tỷ, gọi 0901.234.567 ' + 'x'.repeat(400), searchKeyword: 'mua nhà',
    aiPrompt: 'người cần mua nhà', aiMatched: true, aiReason: 'Người đăng cần mua nhà', aiLogId: 99887766,
    values: { phone: ['0901.234.567'], uid: ['https://facebook.com/profile.php?id=100012345'] }
  },
  {
    kind: 'comment', postKey: 'p2', commentKey: 'c9', postUrl: 'https://www.facebook.com/groups/bds.hanoi/posts/222/',
    commentUrl: 'https://www.facebook.com/groups/bds.hanoi/posts/222/?comment_id=9', containerKind: 'group',
    containerName: 'BĐS Hà Nội', containerUrl: 'https://www.facebook.com/groups/bds.hanoi', postContent: 'Bán đất',
    commentContent: 'Inbox em +84 901 234 567', values: { phone: ['+84901234567'] }
  },
  { kind: 'post', postContent: 'Bài không có link', values: { phone: ['0988888888'] } },
  { kind: 'nope', values: { phone: ['0977777777'] } }
]

async function main() {
  const { connect, stop } = startCluster({ port: PORT, label: 'aka-v755-' })
  const db = await connect()
  try {
    await db.query(SCHEMA)

    await check('apply', async () => {
      await db.query(MIGRATION)
      await db.query(LEDGER)
    })

    await check('apply lại bị từ chối', async () => {
      await rejects(db.query(MIGRATION), /v755 already recorded/)
      await db.query('ROLLBACK')
    })

    await check('quyền: anon / authenticated không gọi được, service_role không gọi bản Desktop', async () => {
      for (const role of ['anon', 'authenticated', 'service_role']) {
        const r = await db.query(`SELECT has_function_privilege($1, 'public.aka_agent_find_data_sources(text, jsonb)', 'EXECUTE') ok`, [role])
        assert.equal(r.rows[0].ok, false, role)
      }
      const r = await db.query(`SELECT has_function_privilege('aka_agent_desktop', 'public.aka_agent_control_find_data_sources(bigint, bigint, text, jsonb)', 'EXECUTE') ok`)
      assert.equal(r.rows[0].ok, false)
      for (const t of ['auto_find_data_sources', 'auto_find_data_value_sources', 'auto_find_data_seen_posts']) {
        for (const role of ['anon', 'service_role', 'aka_agent_desktop']) {
          const q = await db.query(`SELECT has_table_privilege($1, $2, 'SELECT') ok`, [role, `private.${t}`])
          assert.equal(q.rows[0].ok, false, `${role} ${t}`)
        }
      }
      for (const fn of ['private.aka_agent_find_data_sources_core(bigint, bigint, text, jsonb, boolean)', 'private.aka_agent_find_data_value_key(text, text)']) {
        const q = await db.query(`SELECT has_function_privilege('aka_agent_desktop', $1, 'EXECUTE') ok`, [fn])
        assert.equal(q.rows[0].ok, false, fn)
      }
    })

    await check('chuẩn hoá khoá', async () => {
      const cases = [
        ['phone', '+84 901 234 567', '0901234567'], ['phone', '84901234567', '0901234567'], ['phone', '0901.234.567', '0901234567'],
        ['uid', 'https://www.facebook.com/profile.php?id=100012345&ref=x', '100012345'], ['uid', '100012345', '100012345'],
        ['uid', 'https://m.facebook.com/groups/abc/user/777/', '777'], ['uid', 'https://facebook.com/Some.Name/', 'some.name'],
        ['facebook_group', 'https://www.facebook.com/groups/bds.hanoi/?ref=share', 'facebook.com/groups/bds.hanoi'],
        ['zalo_group', 'https://zalo.me/g/ABC123', 'zalo.me/g/abc123'], ['phone', '   ', null], ['other', 'x', null]
      ]
      for (const [kind, value, expected] of cases) {
        const r = await db.query('SELECT private.aka_agent_find_data_value_key($1, $2) k', [kind, value])
        assert.equal(r.rows[0].k, expected, `${kind} ${value}`)
      }
    })

    await check('record ghi nguồn + liên kết, bỏ loại lạ', async () => {
      const r = await call(db, 10, 'record', { campaignId: 100, runId: 7, inputDataId: 55, accountId: 3, sources: SOURCES })
      assert.deepEqual(r, { sources: 3, links: 4 })
      const s = await db.query(`SELECT source_kind, source_key, ai_log_id, length(post_content) len FROM private.auto_find_data_sources ORDER BY id`)
      assert.equal(s.rows.length, 3)
      assert.equal(s.rows[0].source_key, 'post:p1')
      assert.equal(s.rows[1].source_key, 'comment:p2:c9')
      assert.match(s.rows[2].source_key, /^post:h:[0-9a-f]{32}$/)
      assert.equal(Number(s.rows[0].ai_log_id), 99887766)
    })

    await check('record gọi lại không thêm trùng, cập nhật lần gặp', async () => {
      const before = await db.query('SELECT max(last_found_at) t FROM private.auto_find_data_sources')
      await new Promise(resolve => setTimeout(resolve, 20))
      const r = await call(db, 10, 'record', { campaignId: 100, runId: 8, sources: SOURCES.slice(0, 2) })
      assert.deepEqual(r, { sources: 2, links: 0 })
      const c = await db.query('SELECT (SELECT count(*) FROM private.auto_find_data_sources)::int s, (SELECT count(*) FROM private.auto_find_data_value_sources)::int l, max(last_run_id) run, max(last_found_at) t FROM private.auto_find_data_sources')
      assert.equal(c.rows[0].s, 3)
      assert.equal(c.rows[0].l, 4)
      assert.equal(Number(c.rows[0].run), 8)
      assert.ok(c.rows[0].t > before.rows[0].t)
    })

    await check('record chiến dịch thứ hai cùng SĐT + nguồn kiểu group', async () => {
      const r = await call(db, 10, 'record', { campaignId: 101, runId: 9, sources: [
        { kind: 'post', postKey: 'q1', containerKind: 'profile', containerName: 'Trang anh B', postContent: 'Bán căn hộ 0901234567',
          values: { phone: ['0901234567'] } },
        { kind: 'group', containerKind: 'group', containerName: 'BĐS Hà Nội', containerUrl: 'https://facebook.com/groups/bds.hanoi/',
          searchKeyword: 'bất động sản', values: { facebook_group: ['https://www.facebook.com/groups/bds.hanoi'] } },
        { kind: 'group_admin', containerKind: 'group', containerName: 'BĐS Hà Nội', containerUrl: 'https://facebook.com/groups/bds.hanoi/',
          values: { uid: ['100099999'], phone: ['0933333333'] } }
      ] })
      assert.deepEqual(r, { sources: 3, links: 4 })
    })

    await check('chiến dịch của người khác / tổ chức khác bị từ chối', async () => {
      await rejects(call(db, 10, 'record', { campaignId: 110, sources: [] }), /campaign_not_found/)
      await rejects(call(db, 10, 'record', { campaignId: 200, sources: [] }), /campaign_not_found/)
      await rejects(call(db, 10, 'record', { campaignId: 100, sources: Array.from({ length: 501 }, () => ({})) }), /invalid_sources/)
    })

    await check('phiên không phải Desktop bị từ chối', async () => {
      await db.query('BEGIN')
      await db.query('SET LOCAL ROLE aka_agent_desktop')
      await rejects(db.query(`SELECT public.aka_agent_find_data_sources('members', '{}'::jsonb)`), /identity_required/)
      await db.query('ROLLBACK')
    })

    await check('members: nguồn mới nhất + tổng, qua lô find-data; upload không có nguồn', async () => {
      const r = await call(db, 10, 'members', { groupId: 500, memberIds: [900, 901, 902, 903, 904] })
      const byId = new Map(r.items.map(item => [item.memberId, item]))
      assert.equal(byId.get(900).total, 3, 'SĐT gặp ở 2 bài chiến dịch 100 + 1 bài chiến dịch 101')
      assert.equal(byId.get(900).latest.campaignId, 101)
      assert.equal(byId.get(900).latest.postContent, 'Bán căn hộ 0901234567')
      assert.equal(byId.get(900).latest.aiLogId, undefined)
      assert.equal(byId.get(901).total, 1)
      assert.equal(byId.get(901).latest.kind, 'post')
      assert.equal(byId.get(901).latest.postContent.length, 300, 'preview 300 ký tự')
      assert.equal(byId.get(901).latest.contentTruncated, true)
      assert.equal(byId.has(902), false)
      assert.equal(byId.get(903).latest.kind, 'group')
      assert.equal(byId.get(903).latest.searchKeyword, 'bất động sản')
      assert.equal(byId.has(904), false, 'thành viên nhóm khác không trả')
    })

    await check('members: includeContent trả đủ nội dung', async () => {
      const r = await call(db, 10, 'members', { groupId: 500, memberIds: [901], includeContent: true })
      assert.equal(r.items[0].latest.postContent.length, SOURCES[0].postContent.length)
      assert.equal(r.items[0].latest.contentTruncated, undefined)
      assert.equal(r.items[0].latest.aiReason, 'Người đăng cần mua nhà')
      assert.equal(r.items[0].latest.aiMatched, true)
    })

    await check('member_detail: mọi nguồn, đủ nội dung, có tên chiến dịch', async () => {
      const r = await call(db, 10, 'member_detail', { groupId: 500, memberId: 900 })
      assert.equal(r.sources.length, 3)
      assert.deepEqual(new Set(r.sources.map(s => s.campaignName)), new Set(['Tìm data BĐS', 'Tìm data search']))
      assert.ok(r.sources.some(s => s.kind === 'comment' && s.commentContent === 'Inbox em +84 901 234 567'))
    })

    await check('nhóm của người khác: không trả nguồn (restricted)', async () => {
      const r = await call(db, 10, 'members', { groupId: 501, memberIds: [904] })
      assert.deepEqual(r, { items: [], restricted: true })
      const d = await call(db, 11, 'member_detail', { groupId: 500, memberId: 900 })
      assert.deepEqual(d, { sources: [], restricted: true })
    })

    await check('campaign_values + campaign_detail', async () => {
      const r = await call(db, 10, 'campaign_values', { campaignId: 100, values: [
        { kind: 'phone', value: '0901 234 567' }, { kind: 'uid', value: '100012345' }, { kind: 'phone', value: '0999999999' },
        { kind: 'bad', value: 'x' }] })
      const byValue = new Map(r.items.map(item => [`${item.kind}:${item.value}`, item]))
      assert.equal(byValue.get('phone:0901 234 567').total, 2)
      assert.equal(byValue.get('uid:100012345').total, 1)
      assert.equal(byValue.size, 2)
      const d = await call(db, 10, 'campaign_detail', { campaignId: 100, kind: 'phone', value: '+84901234567' })
      assert.equal(d.sources.length, 2)
      assert.equal(d.sources[0].campaignName, 'Tìm data BĐS')
    })

    await check('API Web (service_role): đọc được, không ghi được', async () => {
      const r = await control(db, 10, 1, 'members', { groupId: 500, memberIds: [900] })
      assert.equal(r.items[0].total, 3)
      await rejects(control(db, 10, 1, 'record', { campaignId: 100, sources: [] }), /action_not_allowed/)
      await rejects(control(db, 10, 2, 'members', { groupId: 500, memberIds: [900] }), /identity_required/)
      const other = await control(db, 20, 2, 'members', { groupId: 500, memberIds: [900] })
      assert.deepEqual(other, { items: [], restricted: true })
    })

    await check('nhớ bài: theo chiến dịch + group + điều kiện, 30 ngày, dọn', async () => {
      const groupKey = 'https://www.facebook.com/groups/bds.hanoi/'
      const rec = await call(db, 10, 'seen_record', { campaignId: 100, groupKey, conditionHash: 'h1', postKeys: ['a', 'b', 'b', ' '] })
      assert.equal(rec.recorded, 2)
      let list = await call(db, 10, 'seen_list', { campaignId: 100, groupKey: 'facebook.com/groups/bds.hanoi', conditionHash: 'h1' })
      assert.deepEqual(new Set(list.postKeys), new Set(['a', 'b']))
      list = await call(db, 10, 'seen_list', { campaignId: 100, groupKey, conditionHash: 'h2' })
      assert.deepEqual(list.postKeys, [])
      list = await call(db, 10, 'seen_list', { campaignId: 101, groupKey, conditionHash: 'h1' })
      assert.deepEqual(list.postKeys, [])
      await db.query(`UPDATE private.auto_find_data_seen_posts SET last_seen_at = now() - interval '31 days' WHERE post_key = 'a'`)
      list = await call(db, 10, 'seen_list', { campaignId: 100, groupKey, conditionHash: 'h1' })
      assert.deepEqual(list.postKeys, ['b'])
      await call(db, 10, 'seen_record', { campaignId: 100, groupKey, conditionHash: 'h1', postKeys: ['a'] })
      list = await call(db, 10, 'seen_list', { campaignId: 100, groupKey, conditionHash: 'h1' })
      assert.equal(list.postKeys.length, 2, 'gặp lại thì làm mới')
      await db.query(`UPDATE private.auto_find_data_seen_posts SET last_seen_at = now() - interval '40 days' WHERE post_key = 'b'`)
      const cleaned = await db.query('SELECT private.aka_agent_find_data_seen_cleanup() n')
      assert.equal(cleaned.rows[0].n, 1)
      await rejects(control(db, 10, 1, 'seen_list', { campaignId: 100, groupKey, conditionHash: 'h1' }), /action_not_allowed/)
    })

    await check('gỡ rồi apply lại', async () => {
      await db.query(ROLLBACK)
      const t = await db.query(`SELECT to_regclass('private.auto_find_data_sources') t, to_regprocedure('public.aka_agent_find_data_sources(text, jsonb)') f`)
      assert.equal(t.rows[0].t, null)
      assert.equal(t.rows[0].f, null)
      await db.query(MIGRATION)
      const r = await call(db, 10, 'members', { groupId: 500, memberIds: [900] })
      assert.deepEqual(r, { items: [] })
    })

    console.log(`\n${passed} nhóm kiểm tra đạt`)
  } finally {
    await db.end().catch(() => {})
    stop()
  }
}

main().catch(err => { console.error(err); process.exitCode = 1 })
