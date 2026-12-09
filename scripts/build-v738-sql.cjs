#!/usr/bin/env node
// V738: Đăng tin BĐS, đợt 1 (form + AI nhập liệu, chưa tự đăng). Phương án: docs/BDS_LISTING_POST_PLAN.md (anh duyệt 06/12/2026);
// form thật của từng trang: docs/BDS_LISTING_POST_DOT0.md. Anh giao code đợt 1 ngày 08/12/2026.
//
// Hai phần, apply đúng thứ tự, mỗi phần một giao dịch (có DDL: apply ngoài giờ làm việc):
//   p1 (DDL ngắn trên bảng nóng): cột auto_accounts.web_site (trang của tài khoản Website; trống = tài khoản Website chung dùng quét data),
//       ràng buộc NOT VALID + quyền ghi cột cho Desktop. Giữ giao dịch vài mili giây (bảng tài khoản bị đọc liên tục).
//   p2: VALIDATE ràng buộc; bảng private.auto_listing_posts (tin gốc), private.auto_listing_site_specs (bộ trường từng trang),
//       private.auto_listing_post_drafts (nháp form); RPC theo phiên Desktop aka_agent_listing_post_v1; công tắc web_post.campaigns
//       (tổ chức 1); 6 mã thao tác + 6 loại chiến dịch web_post_* (is_active = false như V618); 2 cấu hình AI (listing.post.read,
//       listing.post.coordinator). Không vá hàm có sẵn nào.
//
// Bộ trường và khuôn JSON AI lấy từ src/shared/listingPost.ts (DB và app cùng một bản). Lời dặn AI ở scripts/listing-post/prompts/.
// Chạy: node scripts/build-v738-sql.cjs (ghi 2 migration + 2 bản gỡ). Không sửa tay các file sinh ra.
'use strict'
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const crypto = require('node:crypto')
const { buildSync } = require('esbuild')

const ROOT = path.resolve(__dirname, '..')
const md5 = text => crypto.createHash('md5').update(text, 'utf8').digest('hex')
const VERSION = 'v738'
const NAMES = {
  p1: `migration_${VERSION}_listing_post_p1`,
  p2: `migration_${VERSION}_listing_post_p2`,
  r1: `rollback_${VERSION}_listing_post_p1`,
  r2: `rollback_${VERSION}_listing_post_p2`
}

function loadShared() {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'build-v738-'))
  try {
    buildSync({ stdin: { contents: `export * from './src/shared/listingPost'\nexport * from './src/shared/listingPostReview'`, resolveDir: ROOT }, outfile: path.join(tmp, 'm.cjs'), bundle: true, platform: 'node', logLevel: 'silent' })
    return require(path.join(tmp, 'm.cjs'))
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true })
  }
}

const m = loadShared()
const SITES = m.LISTING_SITES
const quote = text => `'${String(text).replace(/'/g, "''")}'`
const dollar = (tag, text) => {
  if (text.includes(`$${tag}$`)) throw new Error(`nội dung chứa $${tag}$`)
  return `$${tag}$${text}$${tag}$`
}
const json = value => JSON.stringify(value)
const prompt = name => fs.readFileSync(path.join(ROOT, 'scripts/listing-post/prompts', name), 'utf8').trim()

const SITE_CHECK = `web_site IS NULL OR web_site IN (${SITES.map(quote).join(', ')})`
// Theo dõi trạng thái duyệt (đợt 3): trạng thái, lịch đọc lại lấy từ src/shared/listingPostReview.ts.
const REVIEW_STATUSES = m.LISTING_REVIEW_STATUSES.map(quote).join(', ')
const REVIEW_FINAL = m.LISTING_REVIEW_FINAL.map(quote).join(', ')
const REVIEW_SITES = m.LISTING_REVIEW_SITES.map(quote).join(', ')
const REVIEW_DELAYS = m.LISTING_REVIEW_DELAYS_MINUTES.join(',')
const REVIEW_MAX_DAYS = m.LISTING_REVIEW_MAX_DAYS
const ACTION_IDS = SITES.map(site => m.listingPostActionId(site))
const SETTING_VALUE = json({ organizationIds: [1], limits: m.LISTING_POST_DEFAULT_LIMITS })
// V738 đã apply: bộ trường lấy đúng bản đã gieo (bộ trường trong code có thể đã sửa sau, đi bằng migration riêng); V738_REWRITE=1 thì lấy từ code.
const SEEDED = process.env.V738_REWRITE === '1' ? null : require('./listing-post/spec-fix-sql.cjs').seededSpecs()
const SPECS = SITES.filter(site => (SEEDED || m.DEFAULT_LISTING_SITE_SPECS)[site]).map(site => (SEEDED || m.DEFAULT_LISTING_SITE_SPECS)[site])
for (const spec of SPECS) {
  if (!m.parseListingSiteSpec(JSON.parse(json(spec)))) throw new Error(`bộ trường ${spec.site} không qua bộ đọc của app`)
}

const AI_CONFIGS = [
  {
    code: 'app_listing_post_read',
    name: 'Đăng tin BĐS: AI đọc dữ liệu (chữ, tệp, ảnh)',
    section: 'listing.post.read',
    system: prompt('read.system.md'),
    user: '{{listingContext}}',
    schema: m.LISTING_READ_AI_SCHEMA,
    options: { output_config: { effort: 'medium' } }
  },
  {
    code: 'app_listing_post_coordinator',
    name: 'Đăng tin BĐS: AI điều phối',
    section: 'listing.post.coordinator',
    system: prompt('coordinator.system.md'),
    user: '{{listingContext}}',
    schema: m.LISTING_COORDINATOR_AI_SCHEMA,
    options: { output_config: { effort: 'medium' } }
  }
]
// Sonnet 5.5 qua /v1/messages (đọc được ảnh, khuôn JSON). Chọn lại mô hình khi có bộ mẫu thật (phương án mục 3.5).
const AI_MODEL_ID = 39

const header = (name, lines) => [`-- ${name.replace(/^migration_|^rollback_/, '').toUpperCase().replace(/_/g, ' ')}. SINH TỪ scripts/build-v738-sql.cjs, không sửa tay.`, ...lines.map(line => `-- ${line}`)].join('\n')
const ledgerGuard = (name, label) => `  IF to_regclass('supabase_migrations.schema_migrations') IS NOT NULL THEN
    IF EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE name = ${quote(name)}) THEN
      RAISE EXCEPTION '${label} đã có trong sổ migration, không chạy lại';
    END IF;
  END IF;`

// ---------------------------------------------------------------------------
const p1 = `${header(NAMES.p1, [
  'Đăng tin BĐS đợt 1, phần 1: cột auto_accounts.web_site (trang của tài khoản Website) + quyền ghi cột cho Desktop.',
  'Giao dịch ngắn (bảng tài khoản bị đọc liên tục); ràng buộc NOT VALID, p2 mới VALIDATE. Gỡ: rollback_v738_listing_post_p1.sql (gỡ p2 trước).'
])}
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '30s';

DO $pre$
BEGIN
${ledgerGuard(NAMES.p1, 'V738 p1')}
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'auto_accounts' AND column_name = 'web_site') THEN
    RAISE EXCEPTION 'V738 p1: auto_accounts.web_site đã có';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'aka_agent_desktop') THEN RAISE EXCEPTION 'V738 p1: thiếu vai trò aka_agent_desktop'; END IF;
END $pre$;

ALTER TABLE public.auto_accounts ADD COLUMN web_site text;
ALTER TABLE public.auto_accounts ADD CONSTRAINT auto_accounts_web_site_check
  CHECK ((${SITE_CHECK}) AND (web_site IS NULL OR flatform_type = 'web')) NOT VALID;
COMMENT ON COLUMN public.auto_accounts.web_site IS 'Trang BĐS của tài khoản Website (batdongsan, nhatot…); trống = tài khoản Website chung (quét data). V738.';
GRANT INSERT (web_site), UPDATE (web_site) ON public.auto_accounts TO aka_agent_desktop;

DO $post$
BEGIN
  IF NOT has_column_privilege('aka_agent_desktop', 'public.auto_accounts', 'web_site', 'UPDATE')
     OR NOT has_column_privilege('aka_agent_desktop', 'public.auto_accounts', 'web_site', 'INSERT')
     OR NOT has_column_privilege('aka_agent_desktop', 'public.auto_accounts', 'web_site', 'SELECT') THEN
    RAISE EXCEPTION 'V738 p1 postflight: quyền cột web_site của Desktop';
  END IF;
END $post$;

COMMIT;
`

const r1 = `${header(NAMES.r1, ['Gỡ V738 p1. Chạy sau khi đã gỡ p2. Dữ liệu cột web_site bị xoá.'])}
BEGIN;
SET LOCAL lock_timeout = '3s';
DO $pre$
BEGIN
  IF to_regprocedure('public.aka_agent_listing_post_v1(text,jsonb)') IS NOT NULL THEN RAISE EXCEPTION 'Gỡ p2 trước'; END IF;
END $pre$;
ALTER TABLE public.auto_accounts DROP CONSTRAINT IF EXISTS auto_accounts_web_site_check;
ALTER TABLE public.auto_accounts DROP COLUMN IF EXISTS web_site;
DELETE FROM supabase_migrations.schema_migrations WHERE name = ${quote(NAMES.p1)};
COMMIT;
`

// ---------------------------------------------------------------------------
const specRows = SPECS.map(spec => `  (${quote(spec.site)}, ${spec.version}, ${dollar('spec', json(spec))}::jsonb)`).join(',\n')
const accountActionRows = SITES.map(site => `  ('web', ${quote(m.LISTING_POST_ACTION_NAMES[site])}, ${quote(m.listingPostActionId(site))}, true, false, 'delivery')`).join(',\n')
const campaignActionRows = SITES.map(site => `  (${quote(m.listingPostActionId(site))}, ${quote(m.LISTING_POST_ACTION_NAMES[site])}, 'web', false, false, NULL, ARRAY[${quote(m.listingPostActionId(site))}]::text[], false, false, false)`).join(',\n')
const aiRows = AI_CONFIGS.map(config => `  (${quote(config.code)}, ${quote(config.name)}, ${quote(config.section)}, ${AI_MODEL_ID},
   ${dollar('sys', config.system)},
   ${quote(config.user)}, ${dollar('schema', json(config.schema))}::jsonb, 'selected', ARRAY[${ACTION_IDS.map(quote).join(', ')}]::text[],
   true, false, 120000, 'auto', NULL, ${quote(json(config.options))}::jsonb)`).join(',\n')

const RPC = `
-- Desktop: nhân viên lấy từ phiên. Mọi đọc / ghi tin gốc, bộ trường, nháp của form Đăng tin BĐS đi qua đây.
CREATE FUNCTION public.aka_agent_listing_post_v1(p_action text, p_payload jsonb DEFAULT '{}'::jsonb)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public SET statement_timeout = '15s' AS $fn$
DECLARE
  v_staff bigint := private.aka_agent_staff_scope_for_request();
  v_org bigint;
  v_setting jsonb;
  v_enabled boolean := false;
  v_payload jsonb := coalesce(p_payload, '{}'::jsonb);
  v_row private.auto_listing_posts%ROWTYPE;
  v_id bigint;
  v_request uuid;
  v_group uuid;
  v_draft uuid;
  v_listing jsonb;
  v_media jsonb;
  v_review private.auto_listing_post_reviews%ROWTYPE;
  v_account bigint;
  v_campaign bigint;
  v_site text;
  v_listing_id text;
  v_status text;
  v_link text;
  v_ids bigint[];
  v_prev text;
BEGIN
  IF coalesce(v_staff, 0) <= 0 THEN RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'listing_post_no_session'; END IF;
  SELECT organization_id INTO v_org FROM public.org_staff WHERE id = v_staff AND is_active IS TRUE AND deleted_at IS NULL;
  IF v_org IS NULL THEN RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'listing_post_no_session'; END IF;
  BEGIN
    SELECT value::jsonb INTO v_setting FROM public.auto_system_settings WHERE key = 'web_post.campaigns' AND is_active IS TRUE;
  EXCEPTION WHEN invalid_text_representation THEN v_setting := NULL;
  END;
  v_enabled := coalesce(jsonb_typeof(v_setting) = 'object' AND (v_setting->>'mode' = 'all'
    OR (jsonb_typeof(v_setting->'organizationIds') = 'array' AND v_setting->'organizationIds' @> to_jsonb(v_org))), false);

  IF p_action = 'access' THEN
    RETURN jsonb_build_object('ok', true, 'enabled', v_enabled, 'limits', coalesce(v_setting->'limits', '{}'::jsonb),
      'autoPost', coalesce(v_enabled AND v_setting->'autoPost' = 'true'::jsonb, false),
      'specs', CASE WHEN v_enabled THEN coalesce((SELECT jsonb_agg(jsonb_build_object('site', s.site, 'version', s.version, 'spec', s.spec) ORDER BY s.site)
        FROM private.auto_listing_site_specs s), '[]'::jsonb) ELSE '[]'::jsonb END);
  END IF;
  IF NOT v_enabled THEN RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'listing_post_not_enabled'; END IF;

  IF p_action = 'create' THEN
    BEGIN
      v_request := (v_payload->>'requestId')::uuid;
      v_group := (v_payload->>'groupId')::uuid;
    EXCEPTION WHEN invalid_text_representation THEN RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'listing_post_invalid_payload';
    END;
    v_listing := v_payload->'listing';
    v_media := coalesce(v_payload->'media', '[]'::jsonb);
    IF v_request IS NULL OR v_group IS NULL OR jsonb_typeof(v_listing) IS DISTINCT FROM 'object' OR jsonb_typeof(v_media) IS DISTINCT FROM 'array'
       OR octet_length(v_listing::text) > 200000 OR jsonb_array_length(v_media) > 60 OR octet_length(v_media::text) > 100000 THEN
      RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'listing_post_invalid_payload';
    END IF;
    -- Bấm Lưu lại sau khi lưu dở: cùng mã yêu cầu thì trả tin đã tạo.
    SELECT * INTO v_row FROM private.auto_listing_posts WHERE staff_id = v_staff AND request_id = v_request;
    IF FOUND THEN
      RETURN jsonb_build_object('ok', true, 'id', v_row.id, 'groupId', v_row.group_id, 'existing', true);
    END IF;
    INSERT INTO private.auto_listing_posts (organization_id, staff_id, group_id, request_id, source, listing, media, title)
    VALUES (v_org, v_staff, v_group, v_request, 'manual', v_listing, v_media, left(coalesce(v_payload->>'title', ''), 300))
    ON CONFLICT (staff_id, request_id) DO NOTHING
    RETURNING id INTO v_id;
    IF v_id IS NULL THEN
      SELECT id INTO v_id FROM private.auto_listing_posts WHERE staff_id = v_staff AND request_id = v_request;
    END IF;
    RETURN jsonb_build_object('ok', true, 'id', v_id, 'groupId', v_group, 'existing', false);
  END IF;

  IF p_action = 'get' THEN
    BEGIN
      v_id := (v_payload->>'id')::bigint;
    EXCEPTION WHEN invalid_text_representation THEN v_id := NULL;
    END;
    SELECT * INTO v_row FROM private.auto_listing_posts WHERE id = v_id AND staff_id = v_staff AND NOT is_delete;
    IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'reason', 'not_found'); END IF;
    RETURN jsonb_build_object('ok', true, 'id', v_row.id, 'groupId', v_row.group_id, 'listing', v_row.listing, 'media', v_row.media,
      'title', v_row.title, 'createdAt', v_row.created_at);
  END IF;

  IF p_action = 'draft_latest' THEN
    RETURN jsonb_build_object('ok', true, 'draft', (SELECT jsonb_build_object('id', d.id, 'data', d.data, 'updatedAt', d.updated_at)
      FROM private.auto_listing_post_drafts d WHERE d.staff_id = v_staff ORDER BY d.updated_at DESC LIMIT 1));
  END IF;

  IF p_action = 'draft_save' THEN
    IF jsonb_typeof(v_payload->'data') IS DISTINCT FROM 'object' OR octet_length((v_payload->'data')::text) > 300000 THEN
      RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'listing_post_invalid_payload';
    END IF;
    BEGIN
      v_draft := nullif(v_payload->>'id', '')::uuid;
    EXCEPTION WHEN invalid_text_representation THEN RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'listing_post_invalid_payload';
    END;
    IF v_draft IS NOT NULL THEN
      UPDATE private.auto_listing_post_drafts SET data = v_payload->'data', updated_at = clock_timestamp()
       WHERE id = v_draft AND staff_id = v_staff;
      IF NOT FOUND THEN v_draft := NULL; END IF;
    END IF;
    IF v_draft IS NULL THEN
      INSERT INTO private.auto_listing_post_drafts (staff_id, organization_id, data) VALUES (v_staff, v_org, v_payload->'data') RETURNING id INTO v_draft;
      -- Mỗi nhân viên giữ 5 nháp mới nhất.
      DELETE FROM private.auto_listing_post_drafts d WHERE d.staff_id = v_staff
        AND d.id NOT IN (SELECT x.id FROM private.auto_listing_post_drafts x WHERE x.staff_id = v_staff ORDER BY x.updated_at DESC LIMIT 5);
    END IF;
    RETURN jsonb_build_object('ok', true, 'id', v_draft, 'updatedAt', clock_timestamp());
  END IF;

  IF p_action = 'draft_delete' THEN
    BEGIN
      v_draft := nullif(v_payload->>'id', '')::uuid;
    EXCEPTION WHEN invalid_text_representation THEN v_draft := NULL;
    END;
    DELETE FROM private.auto_listing_post_drafts WHERE id = v_draft AND staff_id = v_staff;
    RETURN jsonb_build_object('ok', true, 'deleted', FOUND);
  END IF;


  -- Trạng thái duyệt (đợt 3). review_add: bộ chạy ghi tin vừa gửi (tài khoản + chiến dịch của chính nhân viên); review_due: tin tới lượt đọc lại;
  -- review_save: kết quả đọc Quản lý tin của trang (error = không đọc được, đọc lại theo lịch); review_list: theo chiến dịch (form, tab kết quả).
  IF p_action = 'review_add' THEN
    BEGIN
      v_account := (v_payload->>'accountId')::bigint;
      v_campaign := (v_payload->>'campaignId')::bigint;
      v_id := nullif(v_payload->>'listingPostId', '')::bigint;
    EXCEPTION WHEN invalid_text_representation OR numeric_value_out_of_range THEN RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'listing_post_invalid_payload';
    END;
    v_site := v_payload->>'site';
    v_listing_id := btrim(coalesce(v_payload->>'listingId', ''));
    v_status := coalesce(nullif(v_payload->>'status', ''), 'pending');
    v_link := nullif(btrim(coalesce(v_payload->>'link', '')), '');
    IF v_site IS NULL OR v_site NOT IN (${REVIEW_SITES}) OR v_listing_id !~ '^[0-9A-Za-z_-]{1,40}$' OR v_status NOT IN (${REVIEW_STATUSES})
       OR (v_link IS NOT NULL AND (v_link !~ '^https://' OR length(v_link) > 500)) THEN
      RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'listing_post_invalid_payload';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM public.auto_accounts a WHERE a.id = v_account AND a.staff_id = v_staff AND a.flatform_type = 'web' AND a.web_site = v_site
                     AND a.is_delete IS NOT TRUE)
       OR NOT EXISTS (SELECT 1 FROM public.auto_campaigns c WHERE c.id = v_campaign AND c.staff_id = v_staff AND c.account_id = v_account
                        AND c.action_id = 'web_post_' || v_site) THEN
      RETURN jsonb_build_object('ok', false, 'reason', 'not_found');
    END IF;
    INSERT INTO private.auto_listing_post_reviews (organization_id, staff_id, account_id, campaign_id, listing_post_id, site, site_listing_id, title, link,
      status, site_status, next_check_at)
    VALUES (v_org, v_staff, v_account, v_campaign, v_id, v_site, v_listing_id, left(coalesce(v_payload->>'title', ''), 300), v_link, v_status,
      nullif(left(btrim(coalesce(v_payload->>'siteStatus', '')), 120), ''), private.aka_agent_listing_review_next(0, clock_timestamp(), v_status))
    ON CONFLICT (account_id, site, site_listing_id) DO NOTHING
    RETURNING id INTO v_id;
    IF v_id IS NULL THEN
      SELECT id INTO v_id FROM private.auto_listing_post_reviews WHERE account_id = v_account AND site = v_site AND site_listing_id = v_listing_id;
      RETURN jsonb_build_object('ok', true, 'id', v_id, 'existing', true);
    END IF;
    RETURN jsonb_build_object('ok', true, 'id', v_id, 'existing', false);
  END IF;

  IF p_action = 'review_due' THEN
    -- Tài khoản đã xoá / không còn của nhân viên: thôi theo dõi.
    UPDATE private.auto_listing_post_reviews r SET next_check_at = NULL, last_error = 'Tài khoản đã xoá', updated_at = clock_timestamp()
     WHERE r.staff_id = v_staff AND r.next_check_at <= clock_timestamp()
       AND NOT EXISTS (SELECT 1 FROM public.auto_accounts a WHERE a.id = r.account_id AND a.staff_id = v_staff AND a.is_delete IS NOT TRUE);
    RETURN jsonb_build_object('ok', true,
      'items', coalesce((SELECT jsonb_agg(private.aka_agent_listing_review_json(r) ORDER BY r.next_check_at, r.id)
        FROM private.auto_listing_post_reviews r WHERE r.id IN (SELECT x.id FROM private.auto_listing_post_reviews x
          WHERE x.staff_id = v_staff AND x.next_check_at <= clock_timestamp() ORDER BY x.next_check_at, x.id LIMIT 30)), '[]'::jsonb),
      'nextAt', (SELECT min(x.next_check_at) FROM private.auto_listing_post_reviews x WHERE x.staff_id = v_staff AND x.next_check_at > clock_timestamp()));
  END IF;

  IF p_action = 'review_save' THEN
    BEGIN
      v_id := (v_payload->>'id')::bigint;
    EXCEPTION WHEN invalid_text_representation OR numeric_value_out_of_range THEN v_id := NULL;
    END;
    SELECT * INTO v_review FROM private.auto_listing_post_reviews WHERE id = v_id AND staff_id = v_staff FOR UPDATE;
    IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'reason', 'not_found'); END IF;
    IF nullif(btrim(coalesce(v_payload->>'error', '')), '') IS NOT NULL THEN
      UPDATE private.auto_listing_post_reviews SET check_count = check_count + 1, checked_at = clock_timestamp(),
        last_error = left(btrim(v_payload->>'error'), 300), next_check_at = private.aka_agent_listing_review_next(check_count + 1, posted_at, status),
        updated_at = clock_timestamp()
      WHERE id = v_id RETURNING * INTO v_review;
      RETURN jsonb_build_object('ok', true, 'changed', false, 'status', v_review.status, 'nextCheckAt', v_review.next_check_at);
    END IF;
    v_status := v_payload->>'status';
    v_link := nullif(btrim(coalesce(v_payload->>'link', '')), '');
    IF v_status IS NULL OR v_status NOT IN (${REVIEW_STATUSES}) OR (v_link IS NOT NULL AND (v_link !~ '^https://' OR length(v_link) > 500)) THEN
      RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'listing_post_invalid_payload';
    END IF;
    v_prev := v_review.status;
    UPDATE private.auto_listing_post_reviews SET status = v_status,
      site_status = nullif(left(btrim(coalesce(v_payload->>'siteStatus', '')), 120), ''),
      reason = nullif(left(btrim(coalesce(v_payload->>'reason', '')), 500), ''),
      link = coalesce(v_link, link), check_count = check_count + 1, checked_at = clock_timestamp(), last_error = NULL,
      changed_at = CASE WHEN v_status IS DISTINCT FROM v_review.status THEN clock_timestamp() ELSE changed_at END,
      next_check_at = private.aka_agent_listing_review_next(check_count + 1, posted_at, v_status), updated_at = clock_timestamp()
    WHERE id = v_id RETURNING * INTO v_review;
    RETURN jsonb_build_object('ok', true, 'changed', v_status IS DISTINCT FROM v_prev, 'previous', v_prev, 'item', private.aka_agent_listing_review_json(v_review));
  END IF;

  IF p_action = 'review_list' THEN
    IF jsonb_typeof(v_payload->'campaignIds') IS DISTINCT FROM 'array' OR jsonb_array_length(v_payload->'campaignIds') > 50 THEN
      RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'listing_post_invalid_payload';
    END IF;
    BEGIN
      SELECT array_agg(x::bigint) INTO v_ids FROM jsonb_array_elements_text(v_payload->'campaignIds') x;
    EXCEPTION WHEN invalid_text_representation OR numeric_value_out_of_range THEN RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'listing_post_invalid_payload';
    END;
    RETURN jsonb_build_object('ok', true, 'items', coalesce((SELECT jsonb_agg(private.aka_agent_listing_review_json(r) ORDER BY r.id)
      FROM private.auto_listing_post_reviews r WHERE r.staff_id = v_staff AND r.campaign_id = ANY (coalesce(v_ids, '{}'))), '[]'::jsonb));
  END IF;

  RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'listing_post_invalid_action';
END
$fn$;
`

const p2 = `${header(NAMES.p2, [
  'Đăng tin BĐS đợt 1, phần 2: bảng tin gốc / bộ trường / nháp (schema private), RPC Desktop, công tắc web_post.campaigns (tổ chức 1),',
  '6 mã thao tác + 6 loại chiến dịch web_post_* (is_active = false: Desktop cũ coi nền tảng lạ là Facebook), 2 cấu hình AI.',
  'Không vá hàm có sẵn. CREATE FUNCTION làm PostgREST nạp lại schema: apply ngoài giờ làm việc. Gỡ: rollback_v738_listing_post_p2.sql.'
])}
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '120s';

DO $pre$
BEGIN
${ledgerGuard(NAMES.p2, 'V738 p2')}
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'auto_accounts' AND column_name = 'web_site') THEN
    RAISE EXCEPTION 'V738 p2: chưa apply p1';
  END IF;
  IF to_regprocedure('private.aka_agent_staff_scope_for_request()') IS NULL THEN RAISE EXCEPTION 'V738 p2: thiếu private.aka_agent_staff_scope_for_request()'; END IF;
  IF to_regclass('private.auto_listing_posts') IS NOT NULL OR to_regclass('private.auto_listing_post_reviews') IS NOT NULL
     OR to_regprocedure('public.aka_agent_listing_post_v1(text,jsonb)') IS NOT NULL
     OR EXISTS (SELECT 1 FROM public.auto_system_settings WHERE key = 'web_post.campaigns')
     OR EXISTS (SELECT 1 FROM public.auto_campaign_actions WHERE id LIKE 'web\\_post\\_%')
     OR EXISTS (SELECT 1 FROM public.auto_account_actions WHERE code LIKE 'web\\_post\\_%')
     OR EXISTS (SELECT 1 FROM public.ai_form_configs WHERE desktop_section_id LIKE 'listing.post.%' OR code LIKE 'app\\_listing\\_post\\_%') THEN
    RAISE EXCEPTION 'V738 p2: đã có dữ liệu đăng tin (lần chạy trước để lại?)';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.ai_model WHERE id = ${AI_MODEL_ID} AND is_active IS TRUE AND organization_id IS NULL AND provider = 'claude'
                   AND endpoint LIKE 'https://api.anthropic.com/v1/messages%') THEN
    RAISE EXCEPTION 'V738 p2: ai_model ${AI_MODEL_ID} không còn là mô hình Claude dùng chung';
  END IF;
END $pre$;

ALTER TABLE public.auto_accounts VALIDATE CONSTRAINT auto_accounts_web_site_check;

-- Tin gốc (thông tin chung của một tin, không phụ thuộc trang). Mỗi lần lưu form một dòng; các chiến dịch của lần lưu cùng group_id.
CREATE TABLE private.auto_listing_posts (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  organization_id bigint NOT NULL,
  staff_id bigint NOT NULL,
  group_id uuid NOT NULL,
  request_id uuid NOT NULL,
  source text NOT NULL DEFAULT 'manual' CHECK (source IN ('manual', 'copy')),
  source_key text CHECK (source_key IS NULL OR length(source_key) BETWEEN 1 AND 300),
  listing jsonb NOT NULL CHECK (jsonb_typeof(listing) = 'object'),
  media jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(media) = 'array'),
  title text NOT NULL DEFAULT '',
  is_delete boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE (staff_id, request_id)
);
CREATE INDEX idx_auto_listing_posts_staff_created ON private.auto_listing_posts (staff_id, created_at DESC);
CREATE INDEX idx_auto_listing_posts_group ON private.auto_listing_posts (group_id);

-- Bộ trường của từng trang (sửa ở đây khi trang đổi form, không cần phát hành app). Khuôn ở src/shared/listingPost.ts (ListingSiteSpec).
CREATE TABLE private.auto_listing_site_specs (
  site text PRIMARY KEY CHECK (site IN (${SITES.map(quote).join(', ')})),
  version integer NOT NULL CHECK (version > 0),
  spec jsonb NOT NULL CHECK (jsonb_typeof(spec) = 'object' AND spec->>'site' = site),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp()
);

-- Nháp của form Đăng tin BĐS (mỗi nhân viên 5 nháp mới nhất).
CREATE TABLE private.auto_listing_post_drafts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  staff_id bigint NOT NULL,
  organization_id bigint NOT NULL,
  data jsonb NOT NULL CHECK (jsonb_typeof(data) = 'object'),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX idx_auto_listing_post_drafts_staff ON private.auto_listing_post_drafts (staff_id, updated_at DESC);

-- Trạng thái duyệt của tin đã gửi lên từng trang (đợt 3): Desktop đọc Quản lý tin của trang theo lịch (src/main/services/listingReviewWatcher.ts),
-- mỗi tin một dòng theo (tài khoản, trang, mã tin của trang). next_check_at trống = thôi đọc lại (trạng thái kết thúc / quá ${REVIEW_MAX_DAYS} ngày / tài khoản đã xoá).
CREATE TABLE private.auto_listing_post_reviews (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  organization_id bigint NOT NULL,
  staff_id bigint NOT NULL,
  account_id bigint NOT NULL,
  campaign_id bigint NOT NULL,
  listing_post_id bigint,
  site text NOT NULL CHECK (site IN (${REVIEW_SITES})),
  site_listing_id text NOT NULL CHECK (site_listing_id ~ '^[0-9A-Za-z_-]{1,40}$'),
  title text NOT NULL DEFAULT '' CHECK (length(title) <= 300),
  link text CHECK (link IS NULL OR (length(link) <= 500 AND link ~ '^https://')),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN (${REVIEW_STATUSES})),
  site_status text CHECK (site_status IS NULL OR length(site_status) <= 120),
  reason text CHECK (reason IS NULL OR length(reason) <= 500),
  check_count integer NOT NULL DEFAULT 0 CHECK (check_count >= 0),
  last_error text CHECK (last_error IS NULL OR length(last_error) <= 300),
  posted_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  checked_at timestamptz,
  changed_at timestamptz,
  next_check_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE (account_id, site, site_listing_id)
);
CREATE INDEX idx_auto_listing_post_reviews_due ON private.auto_listing_post_reviews (staff_id, next_check_at) WHERE next_check_at IS NOT NULL;
CREATE INDEX idx_auto_listing_post_reviews_campaign ON private.auto_listing_post_reviews (campaign_id);

-- Lần đọc lại kế tiếp: giãn dần theo số lần đã đọc (phút: ${REVIEW_DELAYS}), thôi khi trạng thái kết thúc hoặc quá ${REVIEW_MAX_DAYS} ngày từ lúc đăng.
CREATE FUNCTION private.aka_agent_listing_review_next(p_check_count integer, p_posted_at timestamptz, p_status text)
RETURNS timestamptz LANGUAGE sql VOLATILE SET search_path = pg_catalog AS $fn$
  SELECT CASE
    WHEN p_status IN (${REVIEW_FINAL}) THEN NULL
    WHEN clock_timestamp() >= p_posted_at + interval '${REVIEW_MAX_DAYS} days' THEN NULL
    ELSE clock_timestamp() + make_interval(mins => (ARRAY[${REVIEW_DELAYS}])[least(greatest(coalesce(p_check_count, 0), 0), ${m.LISTING_REVIEW_DELAYS_MINUTES.length - 1}) + 1])
  END
$fn$;

CREATE FUNCTION private.aka_agent_listing_review_json(r private.auto_listing_post_reviews)
RETURNS jsonb LANGUAGE sql STABLE SET search_path = pg_catalog AS $fn$
  SELECT jsonb_build_object('id', r.id, 'accountId', r.account_id, 'campaignId', r.campaign_id, 'listingPostId', r.listing_post_id, 'site', r.site,
    'listingId', r.site_listing_id, 'title', r.title, 'link', r.link, 'status', r.status, 'siteStatus', r.site_status, 'reason', r.reason,
    'checkCount', r.check_count, 'lastError', r.last_error, 'postedAt', r.posted_at, 'checkedAt', r.checked_at, 'changedAt', r.changed_at,
    'nextCheckAt', r.next_check_at)
$fn$;

ALTER TABLE private.auto_listing_posts ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.auto_listing_site_specs ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.auto_listing_post_drafts ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.auto_listing_post_reviews ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE private.auto_listing_posts, private.auto_listing_site_specs, private.auto_listing_post_drafts, private.auto_listing_post_reviews FROM PUBLIC;
REVOKE ALL ON FUNCTION private.aka_agent_listing_review_next(integer, timestamptz, text), private.aka_agent_listing_review_json(private.auto_listing_post_reviews) FROM PUBLIC;
DO $grants$
DECLARE r text;
BEGIN
  FOREACH r IN ARRAY ARRAY['anon', 'authenticated', 'service_role', 'aka_agent_desktop', 'aka_agent_chat_api'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
      EXECUTE format('REVOKE ALL ON TABLE private.auto_listing_posts, private.auto_listing_site_specs, private.auto_listing_post_drafts, private.auto_listing_post_reviews FROM %I', r);
      EXECUTE format('REVOKE ALL ON SEQUENCE private.auto_listing_posts_id_seq, private.auto_listing_post_reviews_id_seq FROM %I', r);
      EXECUTE format('REVOKE ALL ON FUNCTION private.aka_agent_listing_review_next(integer, timestamptz, text), private.aka_agent_listing_review_json(private.auto_listing_post_reviews) FROM %I', r);
    END IF;
  END LOOP;
END $grants$;

INSERT INTO private.auto_listing_site_specs (site, version, spec) VALUES
${specRows};
${RPC}
REVOKE ALL ON FUNCTION public.aka_agent_listing_post_v1(text, jsonb) FROM PUBLIC;
DO $fgrants$
DECLARE r text;
BEGIN
  FOREACH r IN ARRAY ARRAY['anon', 'authenticated', 'service_role', 'aka_agent_desktop', 'aka_agent_chat_api'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
      EXECUTE format('REVOKE ALL ON FUNCTION public.aka_agent_listing_post_v1(text, jsonb) FROM %I', r);
    END IF;
  END LOOP;
END $fgrants$;
GRANT EXECUTE ON FUNCTION public.aka_agent_listing_post_v1(text, jsonb) TO aka_agent_desktop;

-- Công tắc: tổ chức thấy loại tài khoản theo trang + form Đăng tin BĐS (hoặc "mode": "all"); limits = mặc định / trần tin mỗi ngày, nghỉ tối thiểu.
INSERT INTO public.auto_system_settings (key, value, description, is_secret, is_active)
VALUES ('web_post.campaigns', ${quote(SETTING_VALUE)},
  'Đăng tin BĐS (V738): organizationIds = tổ chức thấy tài khoản theo trang (Batdongsan, Nhà Tốt…) và form Đăng tin BĐS (hoặc "mode": "all"); limits = mặc định / trần số tin mỗi ngày, nghỉ tối thiểu giữa hai tin (giây).',
  false, true);

-- Mã thao tác tính hạn mức: mỗi tin gửi đi một lượt (đợt 2 mới có bộ chạy).
INSERT INTO public.auto_account_actions (flatform_type, name, code, is_active, is_delete, operation_class) VALUES
${accountActionRows};

-- Loại chiến dịch (tắt sẵn; Desktop mới đọc riêng khi tổ chức bật web_post.campaigns).
INSERT INTO public.auto_campaign_actions (id, name, flatform_type, is_active, is_delete, workflow_id, limit_check_action_codes, allow_multiple_accounts,
  allow_secondary_account, show_staff_delivery_cooldown) VALUES
${campaignActionRows};

-- Cấu hình AI của form (lời dặn ở scripts/listing-post/prompts/; khuôn trả về ở src/shared/listingPost.ts).
INSERT INTO public.ai_form_configs (code, name, desktop_section_id, model_id, prompt_system, prompt_user, output_schema, campaign_scope, campaign_action_ids,
  is_active, is_reasoning, timeout_ms, response_parser, response_path, request_options) VALUES
${aiRows};

DO $post$
BEGIN
  IF (SELECT count(*) FROM private.auto_listing_site_specs) <> ${SPECS.length} THEN RAISE EXCEPTION 'V738 p2 postflight: bộ trường'; END IF;
  IF (SELECT count(*) FROM public.auto_campaign_actions WHERE id LIKE 'web\\_post\\_%' AND is_active IS FALSE) <> ${SITES.length} THEN RAISE EXCEPTION 'V738 p2 postflight: loại chiến dịch'; END IF;
  IF (SELECT count(*) FROM public.auto_account_actions WHERE code LIKE 'web\\_post\\_%') <> ${SITES.length} THEN RAISE EXCEPTION 'V738 p2 postflight: mã thao tác'; END IF;
  IF (SELECT count(*) FROM public.ai_form_configs WHERE desktop_section_id LIKE 'listing.post.%' AND is_active) <> 2 THEN RAISE EXCEPTION 'V738 p2 postflight: cấu hình AI'; END IF;
  IF NOT has_function_privilege('aka_agent_desktop', 'public.aka_agent_listing_post_v1(text,jsonb)', 'EXECUTE')
     OR has_function_privilege('anon', 'public.aka_agent_listing_post_v1(text,jsonb)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.aka_agent_listing_post_v1(text,jsonb)', 'EXECUTE')
     OR has_table_privilege('aka_agent_desktop', 'private.auto_listing_posts', 'SELECT')
     OR has_table_privilege('anon', 'private.auto_listing_posts', 'SELECT')
     OR has_table_privilege('aka_agent_desktop', 'private.auto_listing_post_reviews', 'SELECT')
     OR has_function_privilege('aka_agent_desktop', 'private.aka_agent_listing_review_next(integer,timestamptz,text)', 'EXECUTE') THEN
    RAISE EXCEPTION 'V738 p2 postflight: quyền';
  END IF;
${SPECS.map(spec => `  IF (SELECT md5(spec::text) FROM private.auto_listing_site_specs WHERE site = ${quote(spec.site)}) IS DISTINCT FROM md5(${dollar('spec', json(spec))}::jsonb::text) THEN
    RAISE EXCEPTION 'V738 p2 postflight: bộ trường ${spec.site}';
  END IF;`).join('\n')}
END $post$;

COMMIT;
`

const r2 = `${header(NAMES.r2, ['Gỡ V738 p2: xoá tin gốc, nháp, bộ trường, RPC, công tắc, mã thao tác, loại chiến dịch, cấu hình AI.',
  'Từ chối khi đã có chiến dịch web_post_* (xoá / chuyển các chiến dịch đó trước).'])}
BEGIN;
SET LOCAL lock_timeout = '3s';
DO $pre$
BEGIN
  IF EXISTS (SELECT 1 FROM public.auto_campaigns WHERE action_id LIKE 'web\\_post\\_%') THEN
    RAISE EXCEPTION 'Còn chiến dịch web_post_*: xử lý trước khi gỡ';
  END IF;
END $pre$;
DELETE FROM public.ai_form_configs WHERE desktop_section_id LIKE 'listing.post.%' AND code LIKE 'app\\_listing\\_post\\_%';
DELETE FROM public.auto_campaign_actions WHERE id LIKE 'web\\_post\\_%';
DELETE FROM public.auto_account_actions WHERE code LIKE 'web\\_post\\_%';
DELETE FROM public.auto_system_settings WHERE key = 'web_post.campaigns';
DROP FUNCTION IF EXISTS public.aka_agent_listing_post_v1(text, jsonb);
DROP FUNCTION IF EXISTS private.aka_agent_listing_review_json(private.auto_listing_post_reviews);
DROP FUNCTION IF EXISTS private.aka_agent_listing_review_next(integer, timestamptz, text);
DROP TABLE IF EXISTS private.auto_listing_post_reviews;
DROP TABLE IF EXISTS private.auto_listing_post_drafts;
DROP TABLE IF EXISTS private.auto_listing_site_specs;
DROP TABLE IF EXISTS private.auto_listing_posts;
DELETE FROM supabase_migrations.schema_migrations WHERE name = ${quote(NAMES.p2)};
COMMIT;
`

const out = { p1, p2, r1, r2 }
// V738 đã apply 09/12/2026 (sổ = file): không ghi đè; bộ trường sửa sau V738 đi bằng migration riêng (scripts/listing-post/spec-fix-sql.cjs).
if (!process.argv.includes('--check') && process.env.V738_REWRITE !== '1') {
  console.error('V738 đã apply, không ghi đè migration. Sửa bộ trường: viết bản sửa mới bằng scripts/listing-post/spec-fix-sql.cjs (như build-v744-sql.cjs)')
  process.exit(1)
}
const written = []
for (const [key, sql] of Object.entries(out)) {
  const file = path.join(ROOT, 'migrations', `${NAMES[key]}.sql`)
  if (process.argv.includes('--check')) {
    if (!fs.existsSync(file) || fs.readFileSync(file, 'utf8') !== sql) { console.error(`khác bản sinh: ${file}`); process.exitCode = 1 }
    continue
  }
  fs.writeFileSync(file, sql)
  written.push(`${path.relative(ROOT, file)} ${md5(sql)}`)
}
if (written.length) console.log(written.join('\n'))
