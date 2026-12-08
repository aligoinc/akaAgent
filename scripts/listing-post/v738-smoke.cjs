// Bài kiểm V738 (Đăng tin BĐS đợt 1) trên PostgreSQL 17 cục bộ: apply p1 → p2, RPC dưới vai trò Desktop (nhân viên lấy từ phiên),
// quyền, ràng buộc cột web_site, bộ trường trong DB = bản trong app, chặn chạy lại, gỡ rồi apply lại.
// Bảng nền là bản rút gọn chỉ có các cột migration đọc / ghi; private.aka_agent_staff_scope_for_request chép nguyên văn production (08/12/2026).
// Chạy: LC_ALL=C CHAT_REPO=<akaAgentChatApi> node scripts/listing-post/v738-smoke.cjs
'use strict'
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')
const { buildSync } = require('esbuild')
const { startCluster } = require('../fixtures/campaign-outcome-engine/pg-fixture.cjs')

const ROOT = path.resolve(__dirname, '../..')
const read = name => fs.readFileSync(path.join(ROOT, 'migrations', `${name}.sql`), 'utf8')
const P1 = read('migration_v738_listing_post_p1'), P2 = read('migration_v738_listing_post_p2')
const R1 = read('rollback_v738_listing_post_p1'), R2 = read('rollback_v738_listing_post_p2')

const BASE = `
DO $$ BEGIN
  CREATE ROLE anon NOLOGIN; CREATE ROLE authenticated NOLOGIN; CREATE ROLE service_role NOLOGIN;
  CREATE ROLE aka_agent_desktop NOLOGIN; CREATE ROLE aka_agent_chat_api NOLOGIN;
END $$;
CREATE SCHEMA private; CREATE SCHEMA supabase_migrations;
GRANT USAGE ON SCHEMA private TO anon, authenticated, aka_agent_desktop, aka_agent_chat_api;
GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role, aka_agent_desktop, aka_agent_chat_api;
CREATE TABLE supabase_migrations.schema_migrations (version text, name text, statements text[]);
CREATE TABLE public.org_staff (id bigint PRIMARY KEY, organization_id bigint, is_active boolean DEFAULT true, deleted_at timestamptz);
CREATE TABLE public.auto_accounts (id bigserial PRIMARY KEY, name text, flatform_type text NOT NULL, staff_id bigint, organization_id bigint);
GRANT SELECT ON public.auto_accounts TO aka_agent_desktop;
GRANT INSERT (name, flatform_type, staff_id, organization_id), UPDATE (name) ON public.auto_accounts TO aka_agent_desktop;
GRANT USAGE ON SEQUENCE public.auto_accounts_id_seq TO aka_agent_desktop;
CREATE TABLE public.auto_system_settings (id bigserial PRIMARY KEY, key text UNIQUE, value text, description text, is_secret boolean, is_active boolean);
CREATE TABLE public.auto_account_actions (id bigserial PRIMARY KEY, flatform_type text, name text, code text UNIQUE, is_active boolean, is_delete boolean, operation_class text);
CREATE TABLE public.auto_campaign_actions (id text PRIMARY KEY, name text, flatform_type text, is_active boolean, is_delete boolean, workflow_id bigint,
  limit_check_action_codes text[], allow_multiple_accounts boolean, allow_secondary_account boolean, show_staff_delivery_cooldown boolean);
CREATE TABLE public.auto_campaigns (id bigserial PRIMARY KEY, action_id text);
CREATE TABLE public.ai_model (id bigint PRIMARY KEY, provider text, endpoint text, is_active boolean, organization_id bigint);
INSERT INTO public.ai_model VALUES (39, 'claude', 'https://api.anthropic.com/v1/messages', true, NULL);
CREATE TABLE public.ai_form_configs (id bigserial PRIMARY KEY, code text UNIQUE CHECK (code ~ '^[a-z][a-z0-9_]{0,119}$'), name text NOT NULL,
  desktop_section_id text UNIQUE, web_section_id text UNIQUE, mobile_section_id text UNIQUE, prompt_system text, prompt_user text,
  output_schema jsonb NOT NULL CHECK (jsonb_typeof(output_schema) = 'object'), model_id bigint REFERENCES public.ai_model(id),
  campaign_scope text CHECK (campaign_scope IN ('all', 'selected')), campaign_action_ids text[] NOT NULL DEFAULT '{}',
  is_active boolean, is_reasoning boolean, timeout_ms integer CHECK (timeout_ms BETWEEN 1000 AND 120000), response_parser text, response_path text,
  request_options jsonb CHECK (jsonb_typeof(request_options) = 'object'), nguyen_tac_bo_sung text, updated_at timestamptz,
  CHECK ((campaign_scope = 'all' AND cardinality(campaign_action_ids) = 0) OR (campaign_scope = 'selected' AND cardinality(campaign_action_ids) > 0)));
-- Trigger kiểm cấu hình AI: chép nguyên văn production (validate_ai_form_config).
CREATE FUNCTION public.validate_ai_form_config() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM unnest(NEW.campaign_action_ids) a(id)
    LEFT JOIN public.auto_campaign_actions c ON c.id=a.id
    WHERE c.id IS NULL OR c.is_delete IS TRUE) THEN
    RAISE EXCEPTION 'Unknown campaign action in AI configuration' USING ERRCODE='23514';
  END IF;
  IF cardinality(NEW.campaign_action_ids) <> (SELECT count(DISTINCT id) FROM unnest(NEW.campaign_action_ids) a(id)) THEN
    RAISE EXCEPTION 'Duplicate campaign action in AI configuration' USING ERRCODE='23514';
  END IF;
  IF EXISTS (SELECT 1 FROM public.ai_model WHERE id=NEW.model_id AND organization_id IS NOT NULL) THEN
    RAISE EXCEPTION 'Form AI requires a global model' USING ERRCODE='23514';
  END IF;
  NEW.updated_at := now();
  RETURN NEW;
END $$;
CREATE TRIGGER ai_form_configs_validate BEFORE INSERT OR UPDATE ON public.ai_form_configs FOR EACH ROW EXECUTE FUNCTION public.validate_ai_form_config();
CREATE TABLE private.aka_agent_desktop_users (auth_user_id uuid PRIMARY KEY, staff_id bigint);
-- Chép nguyên văn production (pg_get_functiondef 08/12/2026).
CREATE OR REPLACE FUNCTION private.aka_agent_staff_scope_for_request()
 RETURNS bigint
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog'
AS $function$
DECLARE v_claims jsonb; v_user uuid; v_staff bigint;
BEGIN
 -- SET ROLE is retained across SECURITY DEFINER calls; current_user is not.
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
INSERT INTO public.org_staff (id, organization_id) VALUES (11, 1), (12, 1), (21, 2);
INSERT INTO private.aka_agent_desktop_users VALUES ('00000000-0000-0000-0000-000000000011', 11), ('00000000-0000-0000-0000-000000000012', 12),
  ('00000000-0000-0000-0000-000000000021', 21);
`

let checks = 0
const ok = (value, label) => { assert.ok(value, label); checks++ }
const eq = (actual, expected, label) => { assert.deepEqual(actual, expected, label); checks++ }

async function main() {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'v738-shared-'))
  buildSync({ stdin: { contents: `export * from './src/shared/listingPost'`, resolveDir: ROOT }, outfile: path.join(tmp, 'm.cjs'), bundle: true, platform: 'node', logLevel: 'silent' })
  const m = require(path.join(tmp, 'm.cjs'))
  fs.rmSync(tmp, { recursive: true, force: true })
  const cluster = startCluster({ port: 55738, label: 'aka-v738-', timeoutMs: 120000 })
  const db = await cluster.connect()
  const ledger = name => db.query(`INSERT INTO supabase_migrations.schema_migrations VALUES ('x', $1, NULL)`, [name])
  const rejects = async (promise, pattern, label) => {
    await assert.rejects(promise, error => { assert.match(String(error.message), pattern, label); return true })
    checks++
  }
  // Tệp migration lỗi giữa BEGIN / COMMIT để giao dịch ở trạng thái hỏng.
  const rejectsFile = async (sql, pattern, label) => {
    await rejects(db.query(sql), pattern, label)
    await db.query('ROLLBACK')
  }
  // Gọi RPC như Desktop: SET ROLE + claim phiên trong một giao dịch.
  const asStaff = async (staff, action, payload = {}) => {
    await db.query('BEGIN')
    try {
      await db.query(`SET LOCAL ROLE aka_agent_desktop`)
      if (staff !== null) await db.query(`SELECT set_config('request.jwt.claims', $1, true)`, [JSON.stringify({ role: 'aka_agent_desktop', sub: `00000000-0000-0000-0000-0000000000${String(staff).padStart(2, '0')}` })])
      const { rows } = await db.query(`SELECT public.aka_agent_listing_post_v1($1, $2::jsonb) AS r`, [action, JSON.stringify(payload)])
      await db.query('COMMIT')
      return rows[0].r
    } catch (error) {
      await db.query('ROLLBACK')
      throw error
    }
  }
  try {
    await db.query(BASE)
    await rejectsFile(P2, /chưa apply p1/, 'p2 trước p1')
    await db.query(P1)
    await ledger('migration_v738_listing_post_p1')
    await rejectsFile(P1, /đã có trong sổ|đã có/, 'chạy lại p1')
    await db.query(P2)
    await ledger('migration_v738_listing_post_p2')
    await rejectsFile(P2, /đã có trong sổ/, 'chạy lại p2')

    // Cột web_site
    const insertAccount = async (platform, site) => {
      await db.query('BEGIN')
      try {
        await db.query('SET LOCAL ROLE aka_agent_desktop')
        const { rows } = await db.query(`INSERT INTO public.auto_accounts (name, flatform_type, staff_id, organization_id, web_site) VALUES ('x', $1, 11, 1, $2) RETURNING id`, [platform, site])
        await db.query('COMMIT')
        return rows[0].id
      } catch (error) { await db.query('ROLLBACK'); throw error }
    }
    ok(await insertAccount('web', 'batdongsan'), 'Desktop ghi được web_site')
    ok(await insertAccount('web', null), 'tài khoản Website chung')
    await rejects(insertAccount('facebook', 'nhatot'), /auto_accounts_web_site_check/, 'web_site chỉ cho nền tảng web')
    await rejects(insertAccount('web', 'chotot'), /auto_accounts_web_site_check/, 'trang lạ')
    eq((await db.query(`SELECT convalidated FROM pg_constraint WHERE conname = 'auto_accounts_web_site_check'`)).rows[0].convalidated, true, 'ràng buộc đã VALIDATE')

    // access
    const access = await asStaff(11, 'access')
    eq([access.ok, access.enabled, access.specs.length], [true, true, 5])
    eq(access.limits, m.LISTING_POST_DEFAULT_LIMITS)
    for (const row of access.specs) {
      const parsed = m.parseListingSiteSpec(row.spec)
      ok(parsed, `bộ trường ${row.site} trong DB qua bộ đọc của app`)
      eq(parsed, JSON.parse(JSON.stringify(m.DEFAULT_LISTING_SITE_SPECS[row.site])), `bộ trường ${row.site} trong DB = bản trong app`)
    }
    const off = await asStaff(21, 'access')
    eq([off.enabled, off.specs], [false, []], 'tổ chức chưa bật')
    // autoPost (V740 bật): chỉ true khi tổ chức bật và công tắc có autoPost = true.
    eq([access.autoPost, off.autoPost], [false, false], 'autoPost mặc định tắt')
    const rawSetting = (await db.query(`SELECT value FROM public.auto_system_settings WHERE key = 'web_post.campaigns'`)).rows[0].value
    await db.query(`UPDATE public.auto_system_settings SET value = jsonb_set(value::jsonb, '{autoPost}', 'true')::text WHERE key = 'web_post.campaigns'`)
    eq([(await asStaff(11, 'access')).autoPost, (await asStaff(21, 'access')).autoPost], [true, false], 'autoPost theo công tắc, chỉ tổ chức bật')
    await db.query(`UPDATE public.auto_system_settings SET value = $1 WHERE key = 'web_post.campaigns'`, [rawSetting])
    await rejects(asStaff(21, 'create', {}), /listing_post_not_enabled/)
    await rejects(asStaff(null, 'access'), /listing_post_no_session/, 'không có phiên')
    await rejects(asStaff(99, 'access'), /listing_post_no_session/, 'phiên không gắn nhân viên')
    await db.query(`UPDATE public.org_staff SET is_active = false WHERE id = 12`)
    await rejects(asStaff(12, 'access'), /listing_post_no_session/, 'nhân viên bị khoá')
    await db.query(`UPDATE public.org_staff SET is_active = true WHERE id = 12`)

    // create / get
    const request = 'aaaaaaaa-0000-4000-8000-000000000001', group = 'bbbbbbbb-0000-4000-8000-000000000001'
    const listing = { version: 1, fields: { deal: { value: 'sell', source: { kind: 'user' } } }, photos: [] }
    const created = await asStaff(11, 'create', { requestId: request, groupId: group, listing, media: [{ id: 'p1' }], title: 'Bán nhà' })
    eq([created.ok, created.existing, created.groupId], [true, false, group])
    const again = await asStaff(11, 'create', { requestId: request, groupId: group, listing, media: [], title: 'khác' })
    eq([again.id, again.existing], [created.id, true], 'lưu lại cùng mã yêu cầu trả tin đã tạo')
    const other = await asStaff(12, 'create', { requestId: request, groupId: group, listing, media: [] })
    ok(other.id !== created.id, 'mã yêu cầu tính theo nhân viên')
    await rejects(asStaff(11, 'create', { requestId: 'rác', groupId: group, listing }), /listing_post_invalid_payload/)
    await rejects(asStaff(11, 'create', { requestId: request.replace('1', '2'), groupId: group, listing: [] }), /listing_post_invalid_payload/)
    await rejects(asStaff(11, 'create', { requestId: request.replace('1', '3'), groupId: group, listing: { big: 'x'.repeat(210000) } }), /listing_post_invalid_payload/)
    const got = await asStaff(11, 'get', { id: created.id })
    eq([got.ok, got.title, got.listing, got.media], [true, 'Bán nhà', listing, [{ id: 'p1' }]])
    eq(await asStaff(12, 'get', { id: created.id }), { ok: false, reason: 'not_found' }, 'nhân viên khác không đọc được')
    eq((await asStaff(11, 'get', { id: 'x' })).ok, false)

    // Nháp: giữ 5 mới nhất, sửa theo id, xoá
    const ids = []
    for (let i = 0; i < 7; i++) ids.push((await asStaff(11, 'draft_save', { data: { i } })).id)
    eq((await db.query(`SELECT count(*)::int AS n FROM private.auto_listing_post_drafts WHERE staff_id = 11`)).rows[0].n, 5)
    eq((await asStaff(11, 'draft_latest')).draft.data, { i: 6 })
    eq((await asStaff(11, 'draft_save', { id: ids[6], data: { i: 'sửa' } })).id, ids[6])
    eq((await asStaff(11, 'draft_latest')).draft.data, { i: 'sửa' })
    eq((await asStaff(12, 'draft_save', { id: ids[6], data: { lạ: 1 } })).id === ids[6], false, 'không sửa nháp của người khác')
    eq((await asStaff(11, 'draft_delete', { id: ids[6] })).deleted, true)
    eq((await asStaff(12, 'draft_latest')).draft.data, { lạ: 1 })
    await rejects(asStaff(11, 'draft_save', { data: [] }), /listing_post_invalid_payload/)
    await rejects(asStaff(11, 'nope'), /listing_post_invalid_action/)

    // Quyền: Desktop / anon không đọc thẳng bảng private, anon không gọi RPC.
    for (const [role, sql] of [['aka_agent_desktop', 'SELECT * FROM private.auto_listing_posts'], ['anon', 'SELECT public.aka_agent_listing_post_v1(\'access\')'],
      ['authenticated', 'SELECT * FROM private.auto_listing_site_specs'], ['aka_agent_chat_api', 'SELECT * FROM private.auto_listing_post_drafts']]) {
      await db.query('BEGIN')
      await db.query(`SET LOCAL ROLE ${role}`)
      await rejects(db.query(sql), /permission denied/, `${role}: ${sql}`)
      await db.query('ROLLBACK')
    }

    // Cấu hình AI: khuôn trong DB = khuôn trong app; loại chiến dịch / mã thao tác.
    const ai = (await db.query(`SELECT desktop_section_id, output_schema, campaign_action_ids, prompt_user FROM public.ai_form_configs ORDER BY desktop_section_id`)).rows
    eq(ai.map(row => row.desktop_section_id), ['listing.post.coordinator', 'listing.post.read'])
    eq(ai[0].output_schema, JSON.parse(JSON.stringify(m.LISTING_COORDINATOR_AI_SCHEMA)))
    eq(ai[1].output_schema, JSON.parse(JSON.stringify(m.LISTING_READ_AI_SCHEMA)))
    eq(ai[0].campaign_action_ids, m.LISTING_SITES.map(m.listingPostActionId))
    eq(ai.map(row => row.prompt_user), ['{{listingContext}}', '{{listingContext}}'])
    eq((await db.query(`SELECT id, is_active, limit_check_action_codes FROM public.auto_campaign_actions ORDER BY id`)).rows.map(r => [r.id, r.is_active, r.limit_check_action_codes[0]]),
      m.LISTING_SITES.map(site => [m.listingPostActionId(site), false, m.listingPostActionId(site)]).sort())
    eq(m.parseListingPostSetting((await db.query(`SELECT value FROM public.auto_system_settings WHERE key = 'web_post.campaigns'`)).rows[0].value).organizationIds, [1])

    // Gỡ: từ chối khi còn chiến dịch web_post_*, gỡ sạch, apply lại được.
    await db.query(`INSERT INTO public.auto_campaigns (action_id) VALUES ('web_post_nhatot')`)
    await rejectsFile(R2, /Còn chiến dịch web_post_/)
    await db.query(`DELETE FROM public.auto_campaigns`)
    await rejectsFile(R1, /Gỡ p2 trước/)
    await db.query(R2)
    await db.query(R1)
    const left = (await db.query(`SELECT to_regclass('private.auto_listing_posts') AS t, to_regprocedure('public.aka_agent_listing_post_v1(text,jsonb)') AS f,
      (SELECT count(*)::int FROM information_schema.columns WHERE table_name = 'auto_accounts' AND column_name = 'web_site') AS c,
      (SELECT count(*)::int FROM public.ai_form_configs) AS ai, (SELECT count(*)::int FROM supabase_migrations.schema_migrations) AS ledger`)).rows[0]
    eq(left, { t: null, f: null, c: 0, ai: 0, ledger: 0 }, 'gỡ sạch')
    await db.query(P1)
    await db.query(P2)
    eq((await asStaff(11, 'access')).enabled, true, 'apply lại sau khi gỡ')
    console.log(`V738 smoke: ${checks} kiểm tra đạt`)
  } finally {
    await db.end().catch(() => {})
    cluster.stop()
  }
}

main().catch(error => { console.error(error); process.exit(1) })
