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
CREATE TABLE public.auto_accounts (id bigserial PRIMARY KEY, name text, flatform_type text NOT NULL, staff_id bigint, organization_id bigint, is_delete boolean DEFAULT false);
GRANT SELECT ON public.auto_accounts TO aka_agent_desktop;
GRANT INSERT (name, flatform_type, staff_id, organization_id), UPDATE (name) ON public.auto_accounts TO aka_agent_desktop;
GRANT USAGE ON SEQUENCE public.auto_accounts_id_seq TO aka_agent_desktop;
CREATE TABLE public.auto_system_settings (id bigserial PRIMARY KEY, key text UNIQUE, value text, description text, is_secret boolean, is_active boolean);
CREATE TABLE public.auto_account_actions (id bigserial PRIMARY KEY, flatform_type text, name text, code text UNIQUE, is_active boolean, is_delete boolean, operation_class text);
CREATE TABLE public.auto_campaign_actions (id text PRIMARY KEY, name text, flatform_type text, is_active boolean, is_delete boolean, workflow_id bigint,
  limit_check_action_codes text[], allow_multiple_accounts boolean, allow_secondary_account boolean, show_staff_delivery_cooldown boolean);
CREATE TABLE public.auto_campaigns (id bigserial PRIMARY KEY, action_id text, staff_id bigint, account_id bigint, is_delete boolean DEFAULT false);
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
  buildSync({ stdin: { contents: `export * from './src/shared/listingPost'\nexport * from './src/shared/listingPostReview'`, resolveDir: ROOT }, outfile: path.join(tmp, 'm.cjs'), bundle: true, platform: 'node', logLevel: 'silent' })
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
    eq([access.ok, access.enabled, access.specs.length], [true, true, 6])
    eq(access.limits, m.LISTING_POST_DEFAULT_LIMITS)
    for (const row of access.specs) {
      const parsed = m.parseListingSiteSpec(row.spec)
      ok(parsed, `bộ trường ${row.site} trong DB qua bộ đọc của app`)
      // V738 p2 đã apply: so với bản V738 gieo (bộ trường sửa sau V738 đi bằng migration riêng, scripts/listing-post/spec-fix-sql.cjs).
      eq(parsed, require('./spec-fix-sql.cjs').seededSpecs()[row.site], `bộ trường ${row.site} trong DB = bản V738 gieo`)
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

    // Trạng thái duyệt (đợt 3): ghi tin vừa đăng, tin tới lượt đọc lại, lưu kết quả, đọc theo chiến dịch.
    const webAccount = Number((await db.query(`INSERT INTO public.auto_accounts (name, flatform_type, staff_id, organization_id, web_site) VALUES ('bds', 'web', 11, 1, 'batdongsan') RETURNING id`)).rows[0].id)
    const otherAccount = Number((await db.query(`INSERT INTO public.auto_accounts (name, flatform_type, staff_id, organization_id, web_site) VALUES ('bds2', 'web', 12, 1, 'batdongsan') RETURNING id`)).rows[0].id)
    const campaign = Number((await db.query(`INSERT INTO public.auto_campaigns (action_id, staff_id, account_id) VALUES ('web_post_batdongsan', 11, $1) RETURNING id`, [webAccount])).rows[0].id)
    const add = (staff, extra = {}) => asStaff(staff, 'review_add', { accountId: webAccount, campaignId: campaign, listingPostId: created.id, site: 'batdongsan',
      listingId: '46655680', title: 'Bán nhà', link: 'https://batdongsan.com.vn/nha-dat/tin-pr46655680', siteStatus: 'Chờ duyệt', ...extra })
    const added = await add(11)
    eq([added.ok, added.existing], [true, false], 'ghi tin vừa đăng')
    eq((await add(11)).id, added.id, 'ghi lại cùng tin trả dòng cũ')
    eq((await add(11)).existing, true)
    eq(await add(12), { ok: false, reason: 'not_found' }, 'tài khoản / chiến dịch của nhân viên khác')
    eq(await add(11, { accountId: otherAccount }), { ok: false, reason: 'not_found' }, 'tài khoản không thuộc nhân viên')
    eq(await add(11, { site: 'nhatot' }), { ok: false, reason: 'not_found' }, 'trang khác trang của tài khoản')
    await rejects(add(11, { listingId: '' }), /listing_post_invalid_payload/, 'thiếu mã tin')
    eq(await add(11, { site: 'alonhadat' }), { ok: false, reason: 'not_found' }, 'Alonhadat nhận được, nhưng phải đúng trang của tài khoản')
    await rejects(add(11, { site: 'abc' }), /listing_post_invalid_payload/, 'trang không theo dõi được')
    await rejects(add(11, { listingId: '1; drop' }), /listing_post_invalid_payload/, 'mã tin lạ')
    await rejects(add(11, { link: 'javascript:alert(1)', listingId: '2' }), /listing_post_invalid_payload/, 'link không https')
    const firstNext = (await db.query(`SELECT extract(epoch FROM next_check_at - posted_at)::int AS s FROM private.auto_listing_post_reviews WHERE id = $1`, [added.id])).rows[0].s
    ok(firstNext >= 590 && firstNext <= 610, `lần đọc đầu sau 10 phút (${firstNext} giây)`)
    eq((await asStaff(11, 'review_due')).items, [], 'chưa tới giờ đọc')
    ok((await asStaff(11, 'review_due')).nextAt, 'có giờ đọc kế tiếp')
    await db.query(`UPDATE private.auto_listing_post_reviews SET next_check_at = clock_timestamp() - interval '1 second' WHERE id = $1`, [added.id])
    const due = await asStaff(11, 'review_due')
    eq(due.items.map(r => [r.id, r.site, r.listingId, r.status, r.siteStatus, r.accountId, r.campaignId, r.listingPostId]),
      [[added.id, 'batdongsan', '46655680', 'pending', 'Chờ duyệt', webAccount, campaign, created.id]])
    eq((await asStaff(12, 'review_due')).items, [], 'nhân viên khác không thấy')
    // Không đọc được (chưa đăng nhập…): giữ trạng thái, đọc lại sau 30 phút.
    const failed = await asStaff(11, 'review_save', { id: added.id, error: 'Chưa đăng nhập' })
    eq([failed.ok, failed.changed, failed.status], [true, false, 'pending'])
    const afterError = (await db.query(`SELECT check_count, last_error, extract(epoch FROM next_check_at - clock_timestamp())::int AS s FROM private.auto_listing_post_reviews WHERE id = $1`, [added.id])).rows[0]
    ok(afterError.check_count === 1 && afterError.last_error === 'Chưa đăng nhập' && afterError.s >= 1790 && afterError.s <= 1800, JSON.stringify(afterError))
    // Vẫn chờ duyệt: không đổi, giãn lịch.
    const same = await asStaff(11, 'review_save', { id: added.id, status: 'pending', siteStatus: 'Chờ duyệt' })
    eq([same.changed, same.item.checkCount, same.item.lastError], [false, 2, null])
    ok(new Date(same.item.nextCheckAt) - Date.now() > 55 * 60000, 'lần thứ 3 sau 60 phút')
    // Đã duyệt: đổi trạng thái, thôi đọc lại, giữ link.
    const shown = await asStaff(11, 'review_save', { id: added.id, status: 'shown', siteStatus: 'Đang hiển thị' })
    eq([shown.changed, shown.previous, shown.item.status, shown.item.nextCheckAt, shown.item.link], [true, 'pending', 'shown', null, 'https://batdongsan.com.vn/nha-dat/tin-pr46655680'])
    ok(shown.item.changedAt, 'ghi lúc đổi trạng thái')
    await rejects(asStaff(11, 'review_save', { id: added.id, status: 'duyệt' }), /listing_post_invalid_payload/, 'trạng thái lạ')
    eq(await asStaff(12, 'review_save', { id: added.id, status: 'rejected' }), { ok: false, reason: 'not_found' }, 'không sửa dòng của người khác')
    // Lịch đọc lại theo số lần đọc / trạng thái / số ngày từ lúc đăng.
    const next = async (count, days, status) => (await db.query(`SELECT extract(epoch FROM private.aka_agent_listing_review_next($1, clock_timestamp() - make_interval(days => $2), $3) - clock_timestamp())::int AS s`, [count, days, status])).rows[0].s
    eq([await next(0, 0, 'pending'), await next(1, 0, 'pending'), await next(6, 0, 'missing'), await next(40, 0, 'unpaid')],
      m.LISTING_REVIEW_DELAYS_MINUTES.length === 7 ? [600, 1800, 43200, 43200] : null, 'giãn dần, tối đa 12 giờ')
    eq([await next(1, 8, 'pending'), await next(1, 0, 'rejected'), await next(1, 0, 'hidden')], [null, null, null], 'thôi đọc khi quá 7 ngày / trạng thái kết thúc')
    // Theo chiến dịch.
    eq((await asStaff(11, 'review_list', { campaignIds: [campaign, 999] })).items.map(r => [r.id, r.status]), [[added.id, 'shown']])
    eq((await asStaff(12, 'review_list', { campaignIds: [campaign] })).items, [], 'nhân viên khác không thấy')
    await rejects(asStaff(11, 'review_list', { campaignIds: 'x' }), /listing_post_invalid_payload/)
    // Tài khoản đã xoá: thôi theo dõi ở lượt hỏi kế tiếp.
    const second = await add(11, { listingId: '46655681', link: null })
    await db.query(`UPDATE private.auto_listing_post_reviews SET next_check_at = clock_timestamp() - interval '1 second' WHERE id = $1`, [second.id])
    await db.query(`UPDATE public.auto_accounts SET is_delete = true WHERE id = $1`, [webAccount])
    eq((await asStaff(11, 'review_due')).items, [], 'tài khoản đã xoá không còn tới lượt')
    eq((await db.query(`SELECT next_check_at, last_error FROM private.auto_listing_post_reviews WHERE id = $1`, [second.id])).rows[0], { next_check_at: null, last_error: 'Tài khoản đã xoá' })
    await db.query(`UPDATE public.auto_accounts SET is_delete = false WHERE id = $1`, [webAccount])
    await db.query(`DELETE FROM public.auto_campaigns`)

    // Quyền: Desktop / anon không đọc thẳng bảng private, anon không gọi RPC.
    for (const [role, sql] of [['aka_agent_desktop', 'SELECT * FROM private.auto_listing_posts'], ['anon', 'SELECT public.aka_agent_listing_post_v1(\'access\')'],
      ['authenticated', 'SELECT * FROM private.auto_listing_site_specs'], ['aka_agent_chat_api', 'SELECT * FROM private.auto_listing_post_drafts'],
      ['aka_agent_desktop', 'SELECT * FROM private.auto_listing_post_reviews'], ['aka_agent_desktop', "SELECT private.aka_agent_listing_review_next(0, now(), 'pending')"]]) {
      await db.query('BEGIN')
      await db.query(`SET LOCAL ROLE ${role}`)
      await rejects(db.query(sql), /permission denied/, `${role}: ${sql}`)
      await db.query('ROLLBACK')
    }

    // Cấu hình AI: khuôn trong DB = khuôn trong app; loại chiến dịch / mã thao tác.
    const ai = (await db.query(`SELECT desktop_section_id, output_schema, campaign_action_ids, prompt_user FROM public.ai_form_configs ORDER BY desktop_section_id`)).rows
    eq(ai.map(row => row.desktop_section_id), ['listing.post.coordinator', 'listing.post.read'])
    eq(ai[0].output_schema, JSON.parse(JSON.stringify(m.LISTING_COORDINATOR_AI_SCHEMA)))
    // Khuôn AI đọc trong app đã thêm field ô riêng của trang (V749 đưa lên DB): khuôn V738 = khuôn hiện tại bỏ các field đó.
    const readV738 = JSON.parse(JSON.stringify(m.LISTING_READ_AI_SCHEMA))
    readV738.properties.facts.items.properties.field.enum = readV738.properties.facts.items.properties.field.enum.filter(f => !m.LISTING_SITE_FACT_FIELDS.includes(f))
    eq(ai[1].output_schema, readV738)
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
      to_regclass('private.auto_listing_post_reviews') AS rv,
      (SELECT count(*)::int FROM information_schema.columns WHERE table_name = 'auto_accounts' AND column_name = 'web_site') AS c,
      (SELECT count(*)::int FROM public.ai_form_configs) AS ai, (SELECT count(*)::int FROM supabase_migrations.schema_migrations) AS ledger`)).rows[0]
    eq(left, { t: null, f: null, rv: null, c: 0, ai: 0, ledger: 0 }, 'gỡ sạch')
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
