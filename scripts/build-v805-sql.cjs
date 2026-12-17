#!/usr/bin/env node
// V805 (17/12/2026). Chiến dịch "TikTok - Tìm kiếm & tương tác" (tiktok_search). Phương án: docs/TIKTOK_SEARCH_CAMPAIGN_PLAN.md.
// node scripts/build-v805-sql.cjs [--check]. Nguồn pg_get_functiondef đọc 17/12 ở .handoff/v805-functions (không vào git).
// p1 vá 11 hàm (DDL, PostgREST nạp lại schema: chỉ apply ngoài giờ làm việc). p2 chỉ dữ liệu. Gỡ: r2 rồi r1, khi chưa có chiến dịch.
// Kiểm lại sổ migration và số V805 ngay trước khi apply.
'use strict'
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { createHash } = require('node:crypto')

const ROOT = path.resolve(__dirname, '..')
const DIR = path.join(ROOT, '.handoff/v805-functions')
const md5 = s => createHash('md5').update(s).digest('hex')
const q = s => s == null ? 'NULL' : `'${String(s).replaceAll("'", "''")}'`
const list = a => a.map(q).join(', ')
const version = 'v805'
const ACTION = 'tiktok_search'
const NAMES = {}
for (const n of [1, 2]) {
  NAMES['p' + n] = `migration_${version}_tiktok_search_p${n}`
  NAMES['r' + n] = `rollback_${version}_tiktok_search_p${n}`
}

const index = JSON.parse(fs.readFileSync(path.join(DIR, 'INDEX.json'), 'utf8'))
assert.equal(index.project, 'cgjbsmqtfhqvttudyjzq')
const access = JSON.parse(fs.readFileSync(path.join(DIR, 'OWNER_ACL.json'), 'utf8'))
const approved = new Map(access.functions.map(entry => [entry.sig, entry]))
const sources = index.functions.map(item => {
  const body = fs.readFileSync(path.join(DIR, item.file), 'utf8')
  assert.equal(md5(body), item.md5, item.file)
  assert.ok(body.startsWith('CREATE OR REPLACE FUNCTION ' + item.sig.split('(')[0] + '('), item.sig)
  const rights = approved.get(item.sig)
  assert.ok(rights, 'Thiếu quyền ' + item.sig)
  return { ...item, rights }
}).map(item => ({ ...item, body: fs.readFileSync(path.join(DIR, item.file), 'utf8') }))

const header = part => `-- ${NAMES[part]} · Sinh bằng scripts/build-v805-sql.cjs.${part.endsWith('1') ? ' DDL chỉ chạy ngoài giờ làm việc.' : ''}
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';
SET LOCAL search_path = pg_catalog, public;
`
const ledgerGuard = part => `  IF to_regclass('supabase_migrations.schema_migrations') IS NOT NULL THEN
    IF EXISTS (SELECT FROM supabase_migrations.schema_migrations
               WHERE name = '${NAMES[part]}' OR (name ~ '^migration_${version}_' AND name NOT IN (${list([NAMES.p1, NAMES.p2])}))) THEN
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

// ---------- p1: vá hàm ----------
// Danh sách loại chiến dịch: chỉ thêm tiktok_search ngay sau tiktok_message.
const allowBlock = ["    'tiktok_comment_seeding', 'tiktok_message',", "    'tiktok_comment_seeding', 'tiktok_message', 'tiktok_search',"]
const allowInline = ["'tiktok_comment_seeding', 'tiktok_message')", "'tiktok_comment_seeding', 'tiktok_message', 'tiktok_search')"]
const allowArray = ["'tiktok_comment_seeding', 'tiktok_message'])", "'tiktok_comment_seeding', 'tiktok_message', 'tiktok_search'])"]
// Nguồn của chiến dịch tìm kiếm: "Link có sẵn" nhận tài khoản + link video, "Tìm theo từ khoá" chỉ nhận từ khoá. Xem trước (chưa có
// chiến dịch) nhận cả ba như V778 làm với Comment seeding.
const SOURCE_OF_CAMPAIGN = `CASE WHEN coalesce(v_campaign.extra_settings #>> '{tiktokSearch,source}', 'links') = 'keywords' THEN 'keyword_videos' ELSE 'accounts' END`
function searchBranch(indent, mode, withInput) {
  const anchor = indent + "ELSIF v_action = 'tiktok_message' THEN"
  const body = String.raw`ELSIF v_action = 'tiktok_search' THEN
  -- V805: TikTok - Tìm kiếm & tương tác. Link video (chỉ nguồn "Link có sẵn"), rồi tài khoản / từ khoá theo nguồn.
  v_scope := 'portable';
  v_target_kind := NULL;
  v_target_value := NULL;
  IF coalesce(${mode}, '') <> 'keyword_videos' AND v_platform = 'tiktok' AND v_contact_type = 'campaign_input' THEN
    SELECT 'tiktok_video_url', 'https://www.tiktok.com/@' || m[1] || '/video/' || m[2]
    INTO v_target_kind, v_target_value
    FROM unnest(ARRAY[v_uid, v_url]) WITH ORDINALITY AS links(link, ord)
    CROSS JOIN LATERAL regexp_match(lower(btrim(link)),
      '^(?:https?://)?(?!(?:vt|vm)\.tiktok\.com)(?:[a-z0-9-]+\.)*tiktok\.com/@([a-z0-9_.]{1,23}[a-z0-9_])/(?:video|photo)/([0-9]{8,25})/?(?:[?#].*)?$') AS m
    WHERE m IS NOT NULL ORDER BY ord LIMIT 1;
  END IF;
  IF v_target_kind IS NULL THEN
    SELECT target.kind, target.value INTO v_target_kind, v_target_value
    FROM private.aka_agent_tiktok_group_target(${mode}, v_platform, v_contact_type, v_uid, v_url) AS target;
  END IF;` + (withInput ? `
  v_input_uid := v_target_value;
  v_name := CASE WHEN v_target_kind = 'tiktok_video_url' THEN
    split_part(v_target_value, '/', 4) || ' · video ' || split_part(v_target_value, '/', 6)
    WHEN v_target_kind = 'tiktok_keyword' THEN v_target_value
    ELSE v_target_value END;` : '')
  return [anchor, body.split('\n').map(l => indent + l).join('\n') + '\n' + anchor]
}
// Chi tiết nhắn tin của chiến dịch tìm kiếm ghi tiktok.username / nickname như "TikTok - Nhắn tin"; chi tiết comment ghi như Comment seeding.
const journeyMessage = "v_action = 'tiktok_message' OR (v_action = 'tiktok_search' AND d.action_code = 'tiktok_message')"
const journey = [
  ["v_action NOT IN ('tiktok_comment_seeding', 'tiktok_message')", "v_action NOT IN ('tiktok_comment_seeding', 'tiktok_message', 'tiktok_search')"],
  ["CASE WHEN v_action = 'tiktok_message' THEN d.data #>> '{tiktok,username}'", `CASE WHEN ${journeyMessage} THEN d.data #>> '{tiktok,username}'`],
  ["CASE WHEN v_action = 'tiktok_message' THEN d.data #>> '{tiktok,nickname}'", `CASE WHEN ${journeyMessage} THEN d.data #>> '{tiktok,nickname}'`]
]
// Kết quả không gắn thao tác (chỉ lấy data vào Nhóm data, không comment / nhắn tin) cho chiến dịch TikTok như tìm data Facebook / web.
const reportNoAction = ["lower(btrim(coalesce(xa.flatform_type, ''))) IN ('facebook', 'web')", "lower(btrim(coalesce(xa.flatform_type, ''))) IN ('facebook', 'web', 'tiktok')"]
const edits = {
  'public.aka_agent_bind_campaign_data_group_source(bigint,bigint,text,bigint,bigint,bigint)': [allowBlock],
  'public.aka_agent_preflight_campaign_data_group_change(bigint,bigint,bigint,bigint)': [allowBlock],
  'public.aka_agent_preview_data_group_campaign_targets(bigint,bigint,bigint,text,bigint[])': [allowBlock],
  'public.aka_agent_internal_preview_data_group_target_key(bigint,bigint,bigint,bigint,text,bigint)': [searchBranch('  ', 'NULL::text', false)],
  'public.aka_agent_internal_route_data_group_member_v186_internal(bigint,bigint,bigint,bigint)': [searchBranch('  ', SOURCE_OF_CAMPAIGN, true)],
  'public.aka_agent_snapshot_data_group_to_direct_campaign_v205_internal(bigint,bigint,text,bigint,bigint,timestamp with time zone,text,text,text)':
    [allowBlock, searchBranch('    ', SOURCE_OF_CAMPAIGN, true)],
  'public.aka_agent_engine_finish_campaign_v2(bigint,uuid,text)': [allowInline],
  'private.aka_agent_campaign_repeat_config(auto_campaigns)': [allowInline],
  'private.aka_agent_journey_non_person_action(text)': [allowArray],
  'private.aka_agent_journey_tiktok_group_row(bigint,text,bigint)': journey,
  'public.aka_agent_engine_report_v1(bigint,uuid,jsonb,boolean,boolean)': [reportNoAction]
}
const once = (s, [from, to]) => {
  assert.equal(s.split(from).length - 1, 1, from)
  return s.replace(from, () => to)
}
const reverse = pairs => [...pairs].reverse().map(([a, b]) => [b, a])
const patches = Object.entries(edits).map(([sig, pairs]) => {
  const f = sources.find(s => s.sig === sig)
  assert.ok(f, 'Thiếu nguồn ' + sig)
  assert.ok(!f.body.includes("'tiktok_search'"), 'Đã có tiktok_search ' + sig)
  const next = pairs.reduce(once, f.body)
  assert.equal(reverse(pairs).reduce(once, next), f.body)
  return { ...f, pairs, next, after: md5(next) }
})
assert.equal(patches.length, 11)
// Ba bản nhận tên tài khoản / mật khẩu chỉ bọc bản đã vá, không chứa danh sách loại chiến dịch.
for (const s of sources) if (!edits[s.sig]) assert.ok(!s.body.includes("'tiktok_message'"), s.sig)

function patchSql(undo) {
  const cases = patches.map(({ sig, md5: before, after, pairs, rights }) => {
    const changes = undo ? reverse(pairs) : pairs
    const steps = changes.map(([from, to]) => `[$src$${from}$src$, $dst$${to}$dst$]`).join(',\n        ')
    return `    (${q(sig)}, '${undo ? after : before}', '${undo ? before : after}',
     ${q(rights.owner)}, ${q(rights.acl)}, ${rights.security_definer}, ${rights.config ? `ARRAY[${list(rights.config)}]::text[]` : 'NULL::text[]'}, ARRAY[${steps}])`
  })
  return `-- So với OWNER_ACL.json (${access.readAt}) trước mỗi phép thay, kiểm lại ngay sau đó.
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
           pg_get_userbyid(p.proowner) = f.expected_owner AND p.proacl::text IS NOT DISTINCT FROM f.expected_acl
             AND p.prosecdef = f.expected_definer AND p.proconfig IS NOT DISTINCT FROM f.expected_config
      INTO def, attrs, access_ok FROM pg_proc p WHERE p.oid = fn;
    IF md5(def) IS DISTINCT FROM f.before_md5 THEN
      RAISE EXCEPTION 'V805 sai thân hàm % trước khi vá (% thay vì %)', f.sig, md5(def), f.before_md5;
    END IF;
    IF access_ok IS NOT TRUE THEN
      RAISE EXCEPTION 'V805 sai owner, ACL, SECURITY hoặc config đã đọc của %', f.sig;
    END IF;
    FOREACH pair SLICE 1 IN ARRAY f.edits LOOP
      IF cardinality(string_to_array(def, pair[1])) <> 2 THEN RAISE EXCEPTION 'V805 sai điểm vá %', f.sig; END IF;
      def := replace(def, pair[1], pair[2]);
    END LOOP;
    IF md5(def) <> f.after_md5 THEN RAISE EXCEPTION 'V805 sai bản vá %', f.sig; END IF;
    EXECUTE def;
    IF NOT EXISTS (SELECT FROM pg_proc p WHERE p.oid = fn AND p.oid = to_regprocedure(f.sig)
         AND md5(pg_get_functiondef(p.oid)) = f.after_md5
         AND jsonb_build_array(p.proowner, p.proacl, p.prosecdef, p.provolatile, p.proconfig) = attrs) THEN
      RAISE EXCEPTION 'V805 sai thân hàm hoặc quyền sau khi vá %', f.sig;
    END IF;
  END LOOP;
END $patch$;
`
}

const p1 = header('p1') + `-- Nguồn pg_get_functiondef của ${index.project} lúc ${index.readAt}. MD5 trước → sau
${patches.map(f => `-- ${f.sig}  ${f.md5} → ${f.after}`).join('\n')}
DO $pre$
BEGIN
${ledgerGuard('p1')}
END $pre$;

${patchSql(false)}COMMIT;
`
const r1 = header('r1') + `DO $pre$
BEGIN
  IF EXISTS (SELECT FROM public.auto_campaign_actions WHERE id = '${ACTION}') THEN RAISE EXCEPTION 'Gỡ V805 p2 trước'; END IF;
END $pre$;

${patchSql(true)}${undoLedger('p1')}`

// ---------- p2: dữ liệu ----------
// Khối gợi ý từ khoá của TikTok (chỉ đọc, không bấm Enter, không bấm gợi ý).
const BLOCK_DIR = path.join(__dirname, 'tiktok/blocks')
const stripComments = text => text.split('\n').filter(line => !/^\s*\/\//.test(line)).join('\n')
const readBlock = name => fs.readFileSync(path.join(BLOCK_DIR, name), 'utf8')
function buildBlock({ name, file, pages, icon, description }) {
  const common = stripComments(readBlock('page-common.js'))
  const pageScript = page => JSON.stringify(common + '\n' + stripComments(readBlock(`${page}.page.js`)))
  let code = `// Sinh từ scripts/tiktok/blocks/${file}.block.js (+ block-common.js, ${Object.values(pages).map(p => `${p}.page.js`).join(', ')}), không sửa tay trong DB.\n`
    + stripComments(readBlock('block-common.js')) + '\n' + readBlock(`${file}.block.js`)
  for (const [slot, page] of Object.entries(pages)) code = code.split(`__PAGE_${slot}__`).join(pageScript(page))
  assert.ok(!/__PAGE_[A-Z]+__/.test(code))
  assert.ok(!code.includes('$ttblock$'))
  new (Object.getPrototypeOf(async function () {}).constructor)('page', 'helpers', 'vars', 'input', 'signal', code)
  return { name, icon, description, code, md5: md5(code) }
}
const BLOCKS = [buildBlock({
  name: '[engine] tiktok_search_suggest', file: 'search-suggest', pages: { SCRIPT: 'search-suggest' }, icon: 'Search',
  description: 'Đọc các từ khoá TikTok gợi ý khi gõ một từ khoá vào ô tìm kiếm (không bấm tìm, không bấm gợi ý).'
})]
// Đọc trên tiktok.com bằng tài khoản thật 17/12/2026: nút tìm kiếm ở thanh bên, hai ô nhập (một ẩn), khung gợi ý có "Xem tất cả kết quả…".
const ELEMENTS = [
  { name: 'tiktok_search_nav', xpath: "//*[@data-e2e='nav-search']", description: 'TikTok: nút Tìm kiếm ở thanh bên (mở khung tìm kiếm)' },
  { name: 'tiktok_search_input', xpath: "//input[@data-e2e='search-user-input']", description: 'TikTok: ô nhập của khung tìm kiếm' },
  { name: 'tiktok_search_suggestion_box', xpath: "//*[@data-e2e='sug-container']", description: 'TikTok: khung từ khoá gợi ý dưới ô tìm kiếm' }
]
const REUSED = ['tiktok_captcha', 'tiktok_comment_icon', 'tiktok_comment_editor', 'tiktok_comment_post', 'tiktok_profile_video_item',
  'tiktok_search_video_item', 'tiktok_search_user_results', 'tiktok_like_icon']

// Một data của chiến dịch tìm kiếm là một từ khoá / một link, có nhiều người nhận và nhiều video. Lỗi riêng của một người / một video
// không kết thúc cả data (V758 / V800 đặt remaining_steps = skip cho "TikTok - Nhắn tin" và Comment seeding, mỗi data một người).
// Bị TikTok giới hạn thì chỉ khoá thao tác đó (khoá giữ nguyên) và làm tiếp việc còn lại của data, không trả data về hàng đợi.
const CONTINUE = ['err_tiktok_target_not_found', 'err_tiktok_comment_unknown', 'err_tiktok_comment_rejected', 'err_tiktok_comment_box_not_found',
  'err_tiktok_comment_hidden', 'err_tiktok_message_not_allowed', 'err_tiktok_message_recipient_suspended', 'err_tiktok_message_blocked',
  'err_tiktok_message_unknown', 'err_tiktok_message_box_not_found', 'err_tiktok_message_partial', 'err_tiktok_message_self',
  'err_tiktok_message_duplicate']
const LIMITED = ['err_tiktok_comment_rate_limited', 'err_tiktok_comment_restricted', 'err_tiktok_message_rate_limited',
  'err_tiktok_message_partial_rate_limited']
const policyCodes = [...CONTINUE, ...LIMITED]
const policyRows = [
  ...CONTINUE.map(code => `  (${q(code)}, '${ACTION}', NULL, 'continue', NULL, ${q('[V805] Tìm kiếm TikTok: làm tiếp người / video khác')}, '${version}')`),
  ...LIMITED.map(code => `  (${q(code)}, '${ACTION}', 'complete', 'continue', 'continue', ${q('[V805] Tìm kiếm TikTok: khoá thao tác bị giới hạn, làm tiếp việc còn lại')}, '${version}')`)
].join(',\n')

const AI = {
  code: 'app_tiktok_search_keywords',
  name: 'Gợi ý từ khoá TikTok (aka gợi ý từ khoá)',
  section: 'campaign.tiktok.search_keywords',
  model: 21,
  system: fs.readFileSync(path.join(__dirname, 'tiktok-search/keywords.system.md'), 'utf8').trim(),
  user: '{{tiktokKeywordsContext}}',
  schema: {
    type: 'object', additionalProperties: false, required: ['status', 'reason', 'question', 'groups'],
    properties: {
      status: { type: 'string', enum: ['ok', 'unclear', 'unsupported'] },
      reason: { type: 'string' },
      question: {
        type: 'object', additionalProperties: false, required: ['text', 'options'],
        properties: { text: { type: 'string' }, options: { type: 'array', items: { type: 'string' } } }
      },
      groups: {
        type: 'object', additionalProperties: false, required: ['close', 'broad', 'unaccented'],
        properties: {
          close: { type: 'array', items: { type: 'string' } },
          broad: { type: 'array', items: { type: 'string' } },
          unaccented: { type: 'array', items: { type: 'string' } }
        }
      }
    }
  }
}
assert.ok(!AI.system.includes('$aisys$'))

const verifyAssets = [
  ...BLOCKS.map(b => `(SELECT md5(code) FROM public.auto_blocks WHERE name = ${q(b.name)} AND is_builtin) IS DISTINCT FROM '${b.md5}'`),
  ...ELEMENTS.map(e => `(SELECT md5(xpath) FROM public.auto_elements WHERE name = ${q(e.name)} AND is_builtin) IS DISTINCT FROM '${md5(e.xpath)}'`)
].join('\n     OR ')
const blocks = list(BLOCKS.map(b => b.name))
const elements = list(ELEMENTS.map(e => e.name))

const p2 = header('p2') + `-- Khối ${BLOCKS.map(b => `${b.name} ${b.md5}`).join(', ')}
DO $pre$
BEGIN
${ledgerGuard('p2')}
  IF to_regprocedure('private.aka_agent_journey_non_person_action(text)') IS NULL
     OR NOT private.aka_agent_journey_non_person_action('${ACTION}') THEN
    RAISE EXCEPTION 'V805 p2 cần p1 (hàm chưa vá)';
  END IF;
  IF EXISTS (SELECT FROM public.auto_campaign_actions WHERE id = '${ACTION}')
     OR EXISTS (SELECT FROM public.auto_blocks WHERE name IN (${blocks}))
     OR EXISTS (SELECT FROM public.auto_elements WHERE name IN (${elements}))
     OR EXISTS (SELECT FROM public.auto_outcome_policies WHERE source = '${version}' OR campaign_action_id = '${ACTION}')
     OR EXISTS (SELECT FROM public.ai_form_configs WHERE code = '${AI.code}' OR desktop_section_id = '${AI.section}') THEN
    RAISE EXCEPTION 'V805 p2 đã có dữ liệu';
  END IF;
  IF (SELECT count(*) FROM public.auto_account_actions WHERE code IN ('tiktok_comment', 'tiktok_like', 'tiktok_message') AND is_active AND NOT is_delete) <> 3
     OR (SELECT count(*) FROM public.auto_error WHERE error_code IN (${list(policyCodes)}) AND is_active AND NOT is_delete) <> ${policyCodes.length}
     OR (SELECT count(*) FROM public.auto_elements WHERE name IN (${list(REUSED)}) AND is_builtin AND btrim(xpath) <> '') <> ${REUSED.length}
     OR NOT EXISTS (SELECT FROM public.ai_model WHERE id = ${AI.model} AND is_active AND organization_id IS NULL) THEN
    RAISE EXCEPTION 'V805 cần thao tác, mã lỗi, element của V758 / V800 và model AI ${AI.model}';
  END IF;
END $pre$;

-- Ẩn tới khi bản Desktop có chiến dịch này phát hành; chỉ hiện theo tiktok.campaigns như hai chiến dịch TikTok kia.
INSERT INTO public.auto_campaign_actions (id, name, flatform_type, is_active, is_delete, workflow_id, limit_check_action_codes,
  allow_multiple_accounts, allow_secondary_account, show_staff_delivery_cooldown)
VALUES ('${ACTION}', 'TikTok - Tìm kiếm & tương tác', 'tiktok', false, false, NULL,
  ARRAY['tiktok_comment', 'tiktok_like', 'tiktok_message']::text[], true, false, false);

-- facebook_uid là mã danh mục chung cũ bắt buộc như V778 / V800. Loại thật do category_item quyết định.
INSERT INTO public.auto_campaign_action_data_types (campaign_action_id, data_type_category_item_id, data_type_code, target_contact_type,
  can_source, can_target, sort_order, is_active, is_delete)
SELECT '${ACTION}', i.id, 'facebook_uid', v.contact_type, false, true, v.sort_order, true, false
FROM public.category_item i JOIN public.category_type t ON t.id = i.category_type_id
JOIN (VALUES ('tiktok_person', 'person', 110), ('tiktok_search_keyword', 'campaign_input', 115), ('tiktok_video_url', 'campaign_input', 120))
  v(code, contact_type, sort_order) ON i.code = v.code
WHERE t.namespace = 'common' AND t.code = 'data_type' AND t.is_active AND i.is_active;

${BLOCKS.map(b => `INSERT INTO public.auto_blocks (name, description, icon, category, kind, code, config_schema, output_schema, default_config, is_builtin)
VALUES (${q(b.name)}, ${q(b.description)}, ${q(b.icon)}, 'tiktok', 'js', $ttblock$${b.code}$ttblock$, '[]'::jsonb, '[]'::jsonb, '{}'::jsonb, true);`).join('\n')}
INSERT INTO public.auto_elements (name, xpath, description, category, is_builtin) VALUES
${ELEMENTS.map(e => `  (${q(e.name)}, ${q(e.xpath)}, ${q(e.description)}, 'tiktok', true)`).join(',\n')};

INSERT INTO public.auto_outcome_policies (error_code, campaign_action_id, target_effect, remaining_steps, run_effect, description, source) VALUES
${policyRows};

INSERT INTO public.ai_form_configs (code, name, desktop_section_id, model_id, prompt_system, prompt_user, output_schema, campaign_scope, campaign_action_ids,
  is_active, is_reasoning, timeout_ms, response_parser, response_path, request_options) VALUES
  (${q(AI.code)}, ${q(AI.name)}, ${q(AI.section)}, ${AI.model}, $aisys$${AI.system}$aisys$, ${q(AI.user)}, ${q(JSON.stringify(AI.schema))}::jsonb,
   'selected', ARRAY['${ACTION}']::text[], true, false, 120000, 'auto', NULL, '{}'::jsonb);

DO $post$
BEGIN
  IF ${verifyAssets} THEN RAISE EXCEPTION 'V805 p2 sai block / element'; END IF;
  IF (SELECT count(*) FROM public.auto_campaign_action_data_types WHERE campaign_action_id = '${ACTION}' AND can_target AND is_active AND NOT is_delete) <> 3
     OR (SELECT count(*) FROM public.auto_outcome_policies WHERE source = '${version}' AND campaign_action_id = '${ACTION}' AND is_active AND NOT is_delete) <> ${policyCodes.length}
     OR (SELECT md5(prompt_system) FROM public.ai_form_configs WHERE code = '${AI.code}') IS DISTINCT FROM '${md5(AI.system)}' THEN
    RAISE EXCEPTION 'V805 p2 thiếu loại data, chính sách hoặc cấu hình AI';
  END IF;
END $post$;
COMMIT;
`
const r2 = header('r2') + `DO $pre$
BEGIN
  IF NOT EXISTS (SELECT FROM public.auto_campaign_actions WHERE id = '${ACTION}' AND NOT is_active) THEN
    RAISE EXCEPTION 'V805 p2 chưa chạy hoặc chiến dịch đã được bật';
  END IF;
  IF EXISTS (SELECT FROM public.auto_campaigns WHERE action_id = '${ACTION}') THEN RAISE EXCEPTION 'Không gỡ V805 khi đã có chiến dịch'; END IF;
  IF ${verifyAssets} THEN RAISE EXCEPTION 'Không gỡ block / element đã thay đổi'; END IF;
END $pre$;
DELETE FROM public.ai_form_configs WHERE code = '${AI.code}';
DELETE FROM public.auto_outcome_policies WHERE source = '${version}' AND campaign_action_id = '${ACTION}';
DELETE FROM public.auto_elements WHERE name IN (${elements});
DELETE FROM public.auto_blocks WHERE name IN (${blocks});
DELETE FROM public.auto_campaign_action_data_types WHERE campaign_action_id = '${ACTION}';
DELETE FROM public.auto_campaign_actions WHERE id = '${ACTION}';
${undoLedger('p2')}`

const sql = { p1, r1, p2, r2 }
module.exports = { sql, NAMES, patches, BLOCKS, ELEMENTS, AI, CONTINUE, LIMITED, ACTION }
if (require.main === module) {
  for (const [key, name] of Object.entries(NAMES)) {
    const file = path.join(ROOT, 'migrations', name + '.sql')
    if (process.argv.includes('--check')) assert.ok(fs.readFileSync(file, 'utf8') === sql[key], 'Khác ' + name)
    else fs.writeFileSync(file, sql[key])
    console.log(name, md5(sql[key]))
  }
  for (const f of patches) console.log(f.sig, f.md5, '→', f.after)
  for (const b of BLOCKS) console.log(b.name, b.md5)
}
