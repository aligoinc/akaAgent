#!/usr/bin/env node
// V778: chiến dịch TikTok - Comment seeding lấy danh sách từ Nhóm data (phương án docs/TIKTOK_COMMENT_SEEDING_PLAN.md mục 2.3).
// Số migration chọn 12/12/2026 là V768, đổi thành V778 ngày 13/12 vì V768–V777 đã thuộc nhánh dev_3 (sổ tới V777); KIỂM LẠI SỔ NGAY TRƯỚC KHI APPLY, trùng thì đổi VERSION rồi sinh lại.
//
// Một giao dịch:
//   - loại Nhóm data mới "TikTok · Từ khoá" (tiktok_search_keyword) + hai dòng khai báo loại chiến dịch TikTok nhận "TikTok · Tài khoản" và
//     "TikTok · Từ khoá";
//   - hàm private.aka_agent_tiktok_group_target: một thành viên nhóm → tài khoản `@username` hoặc từ khoá, theo nguồn của chiến dịch;
//   - vá thân production của 6 hàm Nhóm data: gắn nhóm / kiểm trước / xem trước / khoá đích xem trước / đẩy thành viên vào chiến dịch /
//     chép nhóm vào chiến dịch nhập trực tiếp. Kiểm md5 pg_get_functiondef trước / sau, giữ chủ sở hữu + quyền.
//
// Thân hàm production đọc chỉ đọc 12/12/2026 ở scripts/fixtures/tiktok/live-20261212/ (md5 khớp production lúc đọc).
// Chạy: node scripts/build-v778-sql.cjs [--check] (ghi migration + bản gỡ). Không sửa tay các file sinh ra.
'use strict'
const crypto = require('node:crypto')
const fs = require('node:fs')
const path = require('node:path')

const ROOT = path.resolve(__dirname, '..')
const LIVE_DIR = path.join(ROOT, 'scripts/fixtures/tiktok/live-20261212')
const md5 = text => crypto.createHash('md5').update(text, 'utf8').digest('hex')
const q = value => `'${String(value).replaceAll("'", "''")}'`

const VERSION = 'v778'
const V = VERSION.toUpperCase()
const NAMES = { up: `migration_${VERSION}_tiktok_data_group_source`, down: `rollback_${VERSION}_tiktok_data_group_source` }
const ACTION_ID = 'tiktok_comment_seeding'
const KEYWORD_TYPE = { code: 'tiktok_search_keyword', name: 'TikTok · Từ khoá', sort: 115,
  description: 'Từ khoá đầu vào cho chiến dịch TikTok - Comment seeding.' }
// data_type_code (danh mục của Tự động hoá cũ) bắt buộc có giá trị trong 4 mã; như các dòng Facebook từ khoá / link bài. can_source = false:
// màn Tự động hoá cũ không lấy kết quả của loại này làm nguồn.
const MAPPINGS = [
  { type: 'tiktok_person', contactType: 'person', sort: 110 },
  { type: KEYWORD_TYPE.code, contactType: 'campaign_input', sort: KEYWORD_TYPE.sort }
]
const TARGET_FN = 'private.aka_agent_tiktok_group_target(text,text,text,text,text)'

// ---------------------------------------------------------------------------------------------------------------------------------------
// Thân hàm production

const LIVE = {
  bind: { sig: 'public.aka_agent_bind_campaign_data_group_source(bigint,bigint,text,bigint,bigint,bigint)',
    file: 'aka_agent_bind_campaign_data_group_source.sql', md5: 'ce799127008afc8f72edd31ef2042a39' },
  preflight: { sig: 'public.aka_agent_preflight_campaign_data_group_change(bigint,bigint,bigint,bigint)',
    file: 'aka_agent_preflight_campaign_data_group_change.sql', md5: '77e3d34f6abe5bfb2803a138c5daf715' },
  preview: { sig: 'public.aka_agent_preview_data_group_campaign_targets(bigint,bigint,bigint,text,bigint[])',
    file: 'aka_agent_preview_data_group_campaign_targets.sql', md5: '7617681f6baf14b768885934aa6f2e1e' },
  targetKey: { sig: 'public.aka_agent_internal_preview_data_group_target_key(bigint,bigint,bigint,bigint,text,bigint)',
    file: 'aka_agent_internal_preview_data_group_target_key.sql', md5: '2ad6c67e8bcaf7267aaa1fecf25b4415' },
  route: { sig: 'public.aka_agent_internal_route_data_group_member_v186_internal(bigint,bigint,bigint,bigint)',
    file: 'aka_agent_internal_route_data_group_member_v186_internal.sql', md5: 'efa9c1cfc197ec4d6fd7d61713a146a8' },
  snapshot: { sig: 'public.aka_agent_snapshot_data_group_to_direct_campaign_v205_internal(bigint,bigint,text,bigint,bigint,timestamptz,text,text,text)',
    file: 'aka_agent_snapshot_data_group_to_direct_campaign_v205_internal.sql', md5: '204efa3c945d032b72d12ca700498a33' }
}
const ORDER = Object.keys(LIVE)

function readLive(key) {
  const item = LIVE[key]
  const text = fs.readFileSync(path.join(LIVE_DIR, item.file), 'utf8')
  if (md5(text) !== item.md5) throw new Error(`${item.file}: md5 ${md5(text)} khác bản production đã đọc (${item.md5})`)
  return text
}
function patch(text, from, to, label) {
  const n = text.split(from).length - 1
  if (n !== 1) throw new Error(`${label}: cần đúng 1 chỗ, thấy ${n}`)
  return text.replace(from, () => to)
}

// Danh sách loại chiến dịch nhận Nhóm data (chép ở bind / preflight / preview / snapshot).
const LIST_FROM = `    'facebook_comment_seeding', 'facebook_comment_seeding_post',\n`
const LIST_TO = `    'facebook_comment_seeding', 'facebook_comment_seeding_post',\n    '${ACTION_ID}',\n`
const EMAIL_FROM = `ELSIF v_target_kind = 'email' THEN\n`
const EMAIL_TO = `ELSIF v_target_kind IN ('email', 'tiktok_keyword') THEN\n`
// Nguồn của chiến dịch: thiếu / lạ thì như app (normalizeTiktokSeedingSettings): danh sách tài khoản.
const CAMPAIGN_SOURCE = `COALESCE(v_campaign.extra_settings #>> '{tiktokSeeding,source}', 'accounts')`

/** Nhánh TikTok đặt ngay trước nhánh zalo_message_phone; không ra đích thì v_target_value NULL, các bước sau coi là không phù hợp. */
const branch = (pad, source, withInput) => `${pad}ELSIF v_action = '${ACTION_ID}' THEN
${pad}  -- ${V}: ${withInput ? 'nguồn "danh sách tài khoản" nhận tài khoản, nguồn tìm theo từ khoá nhận từ khoá' : 'xem trước chưa có chiến dịch nên nhận cả tài khoản lẫn từ khoá'}.
${pad}  SELECT target.kind, target.value INTO v_target_kind, v_target_value
${pad}  FROM private.aka_agent_tiktok_group_target(
${pad}    ${source},
${pad}    v_platform, v_contact_type, v_uid, v_url
${pad}  ) AS target;
${pad}  v_scope := 'portable';
${withInput ? `${pad}  v_input_uid := v_target_value;
${pad}  IF v_target_kind = 'tiktok_keyword' THEN v_name := v_target_value; END IF;
` : ''}`
const phoneAnchor = pad => `${pad}ELSIF v_action = 'zalo_message_phone' THEN\n`

// Chép nhóm vào chiến dịch nhập trực tiếp: loại chiến dịch TikTok để is_active = false (Desktop cũ không biết nền tảng này), tổ chức bật bằng
// tiktok.campaigns thì vẫn nhận.
const ACTIVE_FROM = `      AND action.is_active = true
      AND COALESCE(action.is_delete, false) = false
`
const ACTIVE_TO = `      AND (
        action.is_active = true
        OR (action.flatform_type = 'tiktok' AND public.aka_agent_tiktok_org_enabled(p_organization_id))
      )
      AND COALESCE(action.is_delete, false) = false
`
// Dòng nhập trực tiếp chưa có khoá đích: so theo uid; tài khoản / từ khoá TikTok không phân biệt HOA / thường.
const LEGACY_FROM = `          ELSE
            btrim(COALESCE(input_data.uid, '')) = v_identity_value
`
const LEGACY_TO = `          WHEN v_target_kind IN ('tiktok_account', 'tiktok_keyword') THEN
            lower(btrim(COALESCE(input_data.uid, ''))) = v_identity_value
          ELSE
            btrim(COALESCE(input_data.uid, '')) = v_identity_value
`

const live = Object.fromEntries(ORDER.map(key => [key, readLive(key)]))
const apply = (key, ...edits) => edits.reduce((text, [from, to, label]) => patch(text, from, to, `${key}: ${label}`), live[key])
const next = {
  bind: apply('bind', [LIST_FROM, LIST_TO, 'danh sách loại chiến dịch']),
  preflight: apply('preflight', [LIST_FROM, LIST_TO, 'danh sách loại chiến dịch']),
  preview: apply('preview', [LIST_FROM, LIST_TO, 'danh sách loại chiến dịch']),
  targetKey: apply('targetKey', [phoneAnchor('  '), branch('  ', 'NULL', false) + phoneAnchor('  '), 'nhánh TikTok'],
    [EMAIL_FROM, EMAIL_TO, 'khoá từ khoá']),
  route: apply('route', [phoneAnchor('  '), branch('  ', CAMPAIGN_SOURCE, true) + phoneAnchor('  '), 'nhánh TikTok'],
    [EMAIL_FROM, EMAIL_TO, 'khoá từ khoá']),
  snapshot: apply('snapshot', [LIST_FROM, LIST_TO, 'danh sách loại chiến dịch'], [ACTIVE_FROM, ACTIVE_TO, 'loại chiến dịch đang tắt'],
    [phoneAnchor('    '), branch('    ', CAMPAIGN_SOURCE, true) + phoneAnchor('    '), 'nhánh TikTok'],
    [EMAIL_FROM, EMAIL_TO, 'khoá từ khoá'], [LEGACY_FROM, LEGACY_TO, 'dòng nhập trực tiếp'])
}
const LIVE_MD5 = Object.fromEntries(ORDER.map(key => [key, LIVE[key].md5]))
const NEXT_MD5 = Object.fromEntries(ORDER.map(key => [key, md5(next[key])]))

// ---------------------------------------------------------------------------------------------------------------------------------------
// Hàm mới: luật trùng src/shared/tiktok.ts (normalizeTiktokUsername / normalizeTiktokKeyword).

const TARGET_SQL = String.raw`-- Một thành viên Nhóm data → đích của chiến dịch TikTok - Comment seeding. Không ra dòng nào = không phù hợp.
-- p_source: accounts (danh sách tài khoản) | keyword_videos / keyword_accounts (tìm theo từ khoá) | NULL (xem trước, nhận cả hai).
CREATE FUNCTION private.aka_agent_tiktok_group_target(p_source text, p_platform text, p_contact_type text, p_uid text, p_url text)
 RETURNS TABLE(kind text, value text)
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO 'pg_catalog'
AS $function$
DECLARE
  v_type text := lower(btrim(COALESCE(p_contact_type, '')));
  v_keywords boolean := p_source IN ('keyword_videos', 'keyword_accounts');
  v_text text;
BEGIN
  IF lower(btrim(COALESCE(p_platform, ''))) <> 'tiktok' THEN RETURN; END IF;

  IF v_type = 'person' AND v_keywords IS NOT TRUE THEN
    FOREACH v_text IN ARRAY ARRAY[p_uid, p_url] LOOP
      v_text := lower(btrim(COALESCE(v_text, '')));
      v_text := COALESCE(substring(v_text FROM '^(?:https?://)?(?:[a-z0-9-]+\.)*tiktok\.com/@([^/?#]+)'), ltrim(v_text, '@'));
      IF v_text ~ '^[a-z0-9_.]{2,24}$' AND v_text !~ '\.$' THEN
        kind := 'tiktok_account';
        value := '@' || v_text;
        RETURN NEXT;
        RETURN;
      END IF;
    END LOOP;
  ELSIF v_type = 'campaign_input' AND v_keywords IS NOT FALSE THEN
    -- Link (video đã lấy về…) không phải từ khoá.
    v_text := btrim(regexp_replace(COALESCE(p_uid, ''), '[[:space:]  -  　﻿]+', ' ', 'g'));
    IF v_text <> '' AND v_text !~* '^[a-z][a-z0-9+.-]*://' AND v_text !~* 'tiktok\.com' THEN
      kind := 'tiktok_keyword';
      value := btrim(left(v_text, 100));
      RETURN NEXT;
    END IF;
  END IF;
END;
$function$;
`

// ---------------------------------------------------------------------------------------------------------------------------------------
// Vỏ migration

const ledgerGuard = `  IF to_regclass('supabase_migrations.schema_migrations') IS NOT NULL THEN
    IF EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE name = '${NAMES.up}') THEN
      RAISE EXCEPTION '${V} đã có trong sổ migration, không chạy lại';
    END IF;
  END IF;`
const preflightFns = (from, label) => ORDER.map(key => `  v_oid := to_regprocedure('${LIVE[key].sig}');
  IF v_oid IS NULL THEN RAISE EXCEPTION '${label}: không có ${LIVE[key].sig}'; END IF;
  IF md5(pg_get_functiondef(v_oid)) IS DISTINCT FROM '${from[key]}' THEN
    RAISE EXCEPTION '${label}: ${key} khác bản đã đọc (%)', md5(pg_get_functiondef(v_oid));
  END IF;
  SELECT coalesce(p.proacl::text, '') || '|' || pg_get_userbyid(p.proowner) INTO v_acl FROM pg_catalog.pg_proc p WHERE p.oid = v_oid;
  PERFORM set_config('aka.${VERSION}_acl_${key.toLowerCase()}', v_acl, true);`).join('\n')
const postflightFns = (to, label) => ORDER.map(key => `  v_oid := '${LIVE[key].sig}'::regprocedure;
  IF md5(pg_get_functiondef(v_oid)) IS DISTINCT FROM '${to[key]}' THEN
    RAISE EXCEPTION '${label} postflight: ${key} %', md5(pg_get_functiondef(v_oid));
  END IF;
  SELECT coalesce(p.proacl::text, '') || '|' || pg_get_userbyid(p.proowner) INTO v_acl FROM pg_catalog.pg_proc p WHERE p.oid = v_oid;
  IF v_acl IS DISTINCT FROM current_setting('aka.${VERSION}_acl_${key.toLowerCase()}', true) THEN RAISE EXCEPTION '${label} postflight: quyền / chủ sở hữu ${key} bị đổi'; END IF;`).join('\n')
const TYPE_ID = code => `(SELECT ci.id FROM public.category_item ci JOIN public.category_type t ON t.id = ci.category_type_id
    WHERE t.namespace = 'common' AND t.code = 'data_type' AND ci.code = ${q(code)})`

const UP = `-- ${V}: chiến dịch TikTok - Comment seeding lấy danh sách từ Nhóm data. SINH TỪ scripts/build-${VERSION}-sql.cjs, không sửa tay.
-- Nguồn = pg_get_functiondef production 12/12/2026 (md5 trước → sau):
${ORDER.map(key => `--   ${key}: ${LIVE_MD5[key]} → ${NEXT_MD5[key]}`).join('\n')}
-- Đổi thân hàm nên PostgREST nạp lại schema: apply ngoài giờ làm việc. Cần V758 (đã apply). Gỡ: ${NAMES.down}.sql.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '120s';

DO $pre$
DECLARE v_oid oid; v_acl text;
BEGIN
${ledgerGuard}
  IF NOT EXISTS (SELECT 1 FROM public.auto_campaign_actions WHERE id = '${ACTION_ID}')
    OR to_regprocedure('public.aka_agent_tiktok_org_enabled(bigint)') IS NULL
    OR ${TYPE_ID('tiktok_person')} IS NULL
  THEN RAISE EXCEPTION '${V}: chưa apply V758'; END IF;
  IF to_regprocedure('${TARGET_FN}') IS NOT NULL
    OR EXISTS (SELECT 1 FROM public.auto_campaign_action_data_types WHERE campaign_action_id = '${ACTION_ID}')
  THEN RAISE EXCEPTION '${V} đã chạy (lần trước để lại?)'; END IF;
${preflightFns(LIVE_MD5, V)}
END $pre$;

${TARGET_SQL}
REVOKE ALL ON FUNCTION ${TARGET_FN} FROM PUBLIC;
DO $grants$
DECLARE r text;
BEGIN
  -- Chỉ các hàm Nhóm data (SECURITY DEFINER, chủ postgres) gọi hàm này.
  FOREACH r IN ARRAY ARRAY['anon', 'authenticated', 'service_role', 'aka_agent_desktop', 'aka_agent_chat_api'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
      EXECUTE format('REVOKE ALL ON FUNCTION ${TARGET_FN} FROM %I', r);
    END IF;
  END LOOP;
END $grants$;

-- Loại Nhóm data mới (lần gỡ trước chỉ tắt vì còn nhóm dùng thì bật lại), rồi khai báo hai loại mà chiến dịch TikTok nhận.
INSERT INTO public.category_item (category_type_id, code, name, description, sort_order, external_id, metadata, managed_by, is_active)
SELECT t.id, ${q(KEYWORD_TYPE.code)}, ${q(KEYWORD_TYPE.name)}, ${q(KEYWORD_TYPE.description)}, ${KEYWORD_TYPE.sort}, ${q(KEYWORD_TYPE.code)},
  '{"transportCodes": []}'::jsonb, 'system', true
FROM public.category_type t WHERE t.namespace = 'common' AND t.code = 'data_type' AND t.managed_by = 'system'
ON CONFLICT (category_type_id, code) DO UPDATE SET is_active = true;

INSERT INTO public.auto_campaign_action_data_types (campaign_action_id, data_type_category_item_id, data_type_code, target_contact_type,
  can_source, can_target, sort_order, is_active, is_delete)
VALUES
${MAPPINGS.map(m => `  ('${ACTION_ID}', ${TYPE_ID(m.type)}, 'facebook_uid', '${m.contactType}', false, true, ${m.sort}, true, false)`).join(',\n')};

${ORDER.map(key => next[key].trimEnd() + ';').join('\n\n')}

DO $post$
DECLARE v_oid oid; v_acl text;
BEGIN
${postflightFns(NEXT_MD5, V)}
  IF (SELECT count(*) FROM public.auto_campaign_action_data_types m JOIN public.category_item ci ON ci.id = m.data_type_category_item_id AND ci.is_active
      WHERE m.campaign_action_id = '${ACTION_ID}' AND m.can_target AND m.is_active AND NOT m.is_delete) <> ${MAPPINGS.length} THEN
    RAISE EXCEPTION '${V} postflight: thiếu khai báo loại dữ liệu';
  END IF;
END $post$;

COMMIT;
`

const DOWN = `-- Gỡ ${V}: trả 6 hàm Nhóm data về bản production 12/12/2026, bỏ khai báo loại dữ liệu của chiến dịch TikTok.
-- SINH TỪ scripts/build-${VERSION}-sql.cjs. Loại "TikTok · Từ khoá" chỉ xoá khi chưa nhóm / data nào dùng, đang dùng thì chỉ tắt.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '120s';

DO $pre$
DECLARE v_oid oid; v_acl text;
BEGIN
  IF EXISTS (SELECT 1 FROM public.auto_campaigns c WHERE c.action_id = '${ACTION_ID}' AND c.data_target_source_mode = 'data_group' AND COALESCE(c.is_delete, false) = false) THEN
    RAISE EXCEPTION 'Gỡ ${V}: còn chiến dịch TikTok chạy bằng Nhóm data';
  END IF;
${preflightFns(NEXT_MD5, `Gỡ ${V}`)}
END $pre$;

${ORDER.map(key => live[key].trimEnd() + ';').join('\n\n')}

DROP FUNCTION ${TARGET_FN};
DELETE FROM public.auto_campaign_action_data_types WHERE campaign_action_id = '${ACTION_ID}';
DO $type$
DECLARE v_id bigint := ${TYPE_ID(KEYWORD_TYPE.code)};
BEGIN
  BEGIN
    DELETE FROM public.category_item WHERE id = v_id
      AND NOT EXISTS (SELECT 1 FROM public.auto_account_contact_groups g WHERE g.data_type_category_item_id = v_id);
  EXCEPTION WHEN foreign_key_violation THEN NULL;
  END;
  UPDATE public.category_item SET is_active = false WHERE id = v_id;
END $type$;

DO $post$
DECLARE v_oid oid; v_acl text;
BEGIN
${postflightFns(LIVE_MD5, `Gỡ ${V}`)}
END $post$;

COMMIT;
`

module.exports = { VERSION, NAMES, ACTION_ID, KEYWORD_TYPE, MAPPINGS, LIVE, LIVE_MD5, NEXT_MD5, TARGET_FN, texts: { live, next }, sql: { up: UP, down: DOWN } }

if (require.main === module) {
  const check = process.argv.includes('--check')
  let bad = 0
  for (const [key, text] of Object.entries({ up: UP, down: DOWN })) {
    const file = path.join(ROOT, 'migrations', `${NAMES[key]}.sql`)
    if (check) {
      const same = fs.existsSync(file) && fs.readFileSync(file, 'utf8') === text
      if (!same) bad++
      console.log(`${NAMES[key]}.sql`, same ? 'khớp' : 'KHÁC')
    } else {
      fs.writeFileSync(file, text)
      console.log(`${NAMES[key]}.sql`, md5(text), Buffer.byteLength(text))
    }
  }
  for (const key of ORDER) console.log(key, LIVE_MD5[key], '->', NEXT_MD5[key])
  if (bad) process.exit(1)
}
