#!/usr/bin/env node
// Sinh migration V782 (Bot từ khoá cho tin nhắn TikTok, kênh tiktok_dm) từ scripts/keyword-bot/tiktok/*. Chạy: node scripts/build-v782-sql.cjs
// SỐ TẠM: lấy lại ngay trước khi apply (kiểm sổ akachat và mọi nhánh), đổi tên file + chuỗi 'v782' ở đây rồi sinh lại.
'use strict'
const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')
const ROOT = path.resolve(__dirname, '..')
const VERSION = 'v782'
const read = file => fs.readFileSync(path.join(ROOT, 'scripts/keyword-bot/tiktok', file), 'utf8').trim() + '\n'
const md5 = value => crypto.createHash('md5').update(value).digest('hex')

// Bản hàm đang chạy ở akachat (md5 prosrc đo 14/12/2026 = bản V692): khác thì dừng, không đè bản lạ.
const EXPECTED = {
  aka_agent_keyword_bot_channels: '4481f2b903a4ca354537a92d8c0f19df',
  aka_agent_keyword_bot_owned_account: 'f3a594d1c31d9c563f4350836ee1eba0',
  aka_agent_keyword_bot_error_message: '845fe1d7a02af0ede79c33b505dc064a'
}

const LISTEN_CODE = [
  '// Bot từ khoá TikTok: cấu hình nghe tin nhắn mới. App đọc block này rồi tự nghe khung websocket / phản hồi tải tin của trang bằng debugger',
  '// (block không đụng trang). Sửa khi TikTok đổi địa chỉ, số lệnh, số trường của gói tin hoặc giao diện danh sách; giữ khuôn trả về.',
  "const captcha = await helpers.element('tiktok_captcha')",
  'return {',
  '  version: 1,',
  "  url: 'https://www.tiktok.com/messages?lang=vi-VN',",
  "  ws: '^wss://im-ws(-[a-z0-9]+)?\\\\.tiktok\\\\.com/',",
  "  rest: '^https://im-api(-[a-z0-9]+)?\\\\.tiktok\\\\.com/v\\\\d+/message/get',",
  '  // 500: tin mới đẩy tới.',
  '  pushCommands: [500],',
  '  fields: { conv: 1, serverId: 3, type: 6, sender: 7, content: 8, ext: 9, createMs: 10 },',
  "  state: " + JSON.stringify(read('listen-state.page.js')) + ".split('__CAPTCHA__').join(JSON.stringify(captcha)),",
  '  probe: ' + JSON.stringify(read('listen-probe.page.js')),
  '}',
  ''
].join('\n')
const REPLY_CODE = read('tiktok-dm-reply.block.js')

const BLOCKS = [
  {
    name: '[bot] tiktok_dm_listen',
    description: 'Bot từ khoá: cấu hình nghe tin nhắn TikTok mới (app tự đọc gói tin của trang).',
    code: LISTEN_CODE,
    config: [],
    output: [
      { name: 'url', type: 'string', label: 'Trang tin nhắn' },
      { name: 'state', type: 'string', label: 'Đoạn đọc trang' },
      { name: 'probe', type: 'string', label: 'Đoạn đối chiếu' }
    ]
  },
  {
    name: '[bot] tiktok_dm_reply',
    description: 'Bot từ khoá: mở đoạn chat TikTok với khách, gửi câu trả lời và kiểm tin đã đi.',
    code: REPLY_CODE,
    config: [{ name: 'uid', type: 'string', label: 'UID khách', required: true }],
    output: [
      { name: 'outcome', type: 'string', label: 'Kết quả' },
      { name: 'reason', type: 'string', label: 'Lý do' }
    ]
  }
]

// Đo trên TikTok web 14/12/2026 (docs/KEYWORD_BOT_TIKTOK_PLAN.md mục 1.3, 1.5).
const ELEMENTS = [
  { name: 'TiktokDmTextbox', xpath: "//*[@data-e2e='dm-new-input-editor']//*[@contenteditable='true']", description: 'Bot từ khoá TikTok: ô nhập tin nhắn (Draft.js)' },
  { name: 'TiktokDmAcceptButton', xpath: "//*[@data-e2e='dm-new-chatbox' or @id='main-content-messages']//button[normalize-space(.)='Chấp nhận' or normalize-space(.)='Accept']", description: 'Bot từ khoá TikTok: nút Chấp nhận yêu cầu tin nhắn của người lạ' },
  { name: 'TiktokDmMediaButton', xpath: "//*[@data-e2e='dm-new-media-btn']//label", description: 'Bot từ khoá TikTok: nút gửi tệp (mở hộp chọn tệp khi bấm thật)' },
  { name: 'TiktokDmMediaSendButton', xpath: "//*[@data-e2e='dm-new-select-media-modal' or @role='dialog']//button[starts-with(normalize-space(.),'Gửi (') or starts-with(normalize-space(.),'Send (') or normalize-space(.)='Gửi' or normalize-space(.)='Send']", description: 'Bot từ khoá TikTok: nút Gửi (n) của hộp Gửi tập tin' },
  { name: 'TiktokDmBlockedNotice', xpath: "//*[@data-e2e='dm-new-chatbox' or @id='main-content-messages']//*[contains(., 'vi phạm Nguyên tắc Cộng đồng') or contains(., 'violates our Community Guidelines')][not(*)]", description: 'Bot từ khoá TikTok: câu tin nhắn bị chặn vì vi phạm Nguyên tắc Cộng đồng' },
  { name: 'TiktokDmSuspendedNotice', xpath: "//*[@data-e2e='dm-new-chatbox' or @id='main-content-messages']//*[contains(., 'đã bị đình chỉ') or contains(., 'has been suspended')][not(*)]", description: 'Bot từ khoá TikTok: câu tài khoản của khách bị đình chỉ' },
  { name: 'TiktokDmCannotMessageNotice', xpath: "//*[@data-e2e='dm-new-chatbox' or @id='main-content-messages']//*[contains(., 'Không thể gửi tin nhắn') or contains(., 'không thể gửi tin nhắn') or contains(., 'Bạn đã chặn tài khoản này') or contains(., 'Cannot send message') or contains(., \"can't send messages\")][not(*)]", description: 'Bot từ khoá TikTok: câu không nhắn được cho người này (quyền riêng tư, đã chặn)' }
]
const REUSED = ['tiktok_captcha']

const q = value => "'" + String(value).split("'").join("''") + "'"
const dollar = (value, tag) => {
  const mark = '$' + tag + '$'
  if (value.includes(mark)) throw new Error('trùng thẻ ' + mark)
  return mark + value + mark
}
const json = value => q(JSON.stringify(value)) + '::jsonb'
const names = list => list.map(item => q(item.name)).join(', ')

const CHANNELS_FN = `CREATE OR REPLACE FUNCTION private.aka_agent_keyword_bot_channels(p_organization_id bigint, p_staff_id bigint)
RETURNS text[]
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
DECLARE
  v_raw text;
  v jsonb;
  v_channel text;
  v_cfg jsonb;
  v_admin boolean;
  v_open boolean;
  v_out text[] := ARRAY[]::text[];
BEGIN
  IF p_organization_id IS NULL OR p_staff_id IS NULL THEN
    RETURN v_out;
  END IF;
  SELECT COALESCE(s.is_admin_akabiz, false) INTO v_admin FROM public.org_staff s
  WHERE s.id = p_staff_id AND s.organization_id = p_organization_id AND COALESCE(s.is_active, true) AND s.deleted_at IS NULL;
  IF NOT FOUND THEN
    RETURN v_out;
  END IF;
  SELECT s.value INTO v_raw FROM public.auto_system_settings s WHERE s.key = 'keyword_bot' AND s.is_active ORDER BY s.id LIMIT 1;
  BEGIN
    v := v_raw::jsonb;
  EXCEPTION WHEN OTHERS THEN
    v := NULL;
  END;
  IF v IS NULL OR jsonb_typeof(v->'channels') IS DISTINCT FROM 'object' THEN
    RETURN v_out;
  END IF;
  FOREACH v_channel IN ARRAY ARRAY['facebook_messenger', 'tiktok_dm'] LOOP
    v_cfg := v->'channels'->v_channel;
    CONTINUE WHEN jsonb_typeof(v_cfg) IS DISTINCT FROM 'object';
    v_open := CASE v_cfg->>'audience'
      WHEN 'all' THEN true
      WHEN 'admin_akabiz' THEN v_admin
      WHEN 'orgs' THEN EXISTS (
        SELECT 1 FROM jsonb_array_elements(CASE WHEN jsonb_typeof(v_cfg->'organizationIds') = 'array' THEN v_cfg->'organizationIds' ELSE '[]'::jsonb END) x
        WHERE jsonb_typeof(x) IN ('number', 'string') AND btrim(x #>> '{}') = p_organization_id::text)
      ELSE false
    END;
    IF v_open AND v_channel = 'facebook_messenger' THEN
      v_open := EXISTS (SELECT 1 FROM private.app_access_packages(p_organization_id, 'akaAgent', 'facebook'));
    END IF;
    -- ${VERSION.toUpperCase()}: TikTok không có gói riêng: tổ chức bật tiktok.campaigns (như TikTok - Comment seeding) và còn gói akaAgent.
    IF v_open AND v_channel = 'tiktok_dm' THEN
      v_open := public.aka_agent_tiktok_org_enabled(p_organization_id)
        AND EXISTS (SELECT 1 FROM private.app_access_packages(p_organization_id, 'akaAgent', 'tiktok'));
    END IF;
    IF v_open THEN
      v_out := v_out || v_channel;
    END IF;
  END LOOP;
  RETURN v_out;
END;
$function$;`

const OWNED_FN = `CREATE OR REPLACE FUNCTION private.aka_agent_keyword_bot_owned_account(p_staff_id bigint, p_organization_id bigint, p_account_id bigint, p_channel text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
  SELECT EXISTS (
    SELECT 1 FROM public.auto_accounts a
    WHERE a.id = p_account_id AND a.staff_id = p_staff_id
      AND (a.organization_id IS NULL OR a.organization_id = p_organization_id)
      AND NOT COALESCE(a.is_delete, false)
      AND CASE p_channel
        WHEN 'facebook_messenger' THEN lower(btrim(COALESCE(a.flatform_type, ''))) = 'facebook'
        WHEN 'tiktok_dm' THEN lower(btrim(COALESCE(a.flatform_type, ''))) = 'tiktok'
        ELSE false END);
$function$;`

// Câu lỗi dùng chung Facebook / TikTok (anh duyệt 14/12/2026: "Không tìm thấy tài khoản.").
const ERROR_FN = (() => {
  const original = v692Function('aka_agent_keyword_bot_error_message')
  const next = original.replace("WHEN 'account_not_found' THEN 'Không tìm thấy tài khoản Facebook.'", "WHEN 'account_not_found' THEN 'Không tìm thấy tài khoản.'")
  if (next === original) throw new Error('không thấy câu account_not_found trong bản V692')
  return next
})()

const up = [
  `-- ${VERSION.toUpperCase()}: Bot từ khoá cho tin nhắn TikTok (kênh tiktok_dm). Phương án: docs/KEYWORD_BOT_TIKTOK_PLAN.md. Sinh bằng node scripts/build-v782-sql.cjs; không sửa tay.`,
  '-- 1. CHECK kênh của auto_keyword_bot_targets thêm tiktok_dm (DDL: PostgREST nạp lại schema, apply ngoài giờ làm việc).',
  '-- 2. Kênh tiktok_dm mở khi công tắc keyword_bot.channels.tiktok_dm mở + tổ chức bật tiktok.campaigns + còn gói akaAgent; tài khoản TikTok của nhân viên.',
  '-- 3. Công tắc tiktok_dm thêm ở "off" (bật dần như Facebook). 4. Block [bot] tiktok_dm_listen / _reply, 7 element; dùng lại ' + REUSED.join(', ') + '.',
  '-- 5. Câu lỗi account_not_found dùng chung: "Không tìm thấy tài khoản." (anh duyệt 14/12/2026).',
  `-- App Desktop cũ chỉ báo hiểu facebook_messenger nên không bao giờ được giao nơi áp dụng TikTok. Gỡ: migrations/rollback_${VERSION}_keyword_bot_tiktok.sql.`,
  '',
  'BEGIN;',
  "SET LOCAL lock_timeout = '3s';",
  "SET LOCAL statement_timeout = '60s';",
  '',
  'DO $preflight$',
  'DECLARE v_bad text;',
  'BEGIN',
  `  IF EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE name LIKE 'migration_${VERSION}\\_%') THEN`,
  `    RAISE EXCEPTION '${VERSION} already recorded in the migration ledger';`,
  '  END IF;',
  "  IF to_regprocedure('public.aka_agent_tiktok_org_enabled(bigint)') IS NULL THEN",
  `    RAISE EXCEPTION '${VERSION} needs V758 (aka_agent_tiktok_org_enabled)';`,
  '  END IF;',
  '  SELECT string_agg(t.name, \', \') INTO v_bad FROM (VALUES ' + Object.entries(EXPECTED).map(([name, hash]) => '(' + q(name) + ', ' + q(hash) + ')').join(', ') + ') AS t(name, src_md5)',
  "  WHERE NOT EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'private' AND p.proname = t.name AND md5(p.prosrc) = t.src_md5);",
  `  IF v_bad IS NOT NULL THEN RAISE EXCEPTION '${VERSION}: functions changed since V692: %', v_bad; END IF;`,
  "  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'auto_keyword_bot_targets_channel_check' AND pg_get_constraintdef(oid) LIKE '%facebook_messenger%' AND pg_get_constraintdef(oid) NOT LIKE '%tiktok_dm%') THEN",
  `    RAISE EXCEPTION '${VERSION}: channel check is not the V692 one';`,
  '  END IF;',
  "  IF NOT EXISTS (SELECT 1 FROM public.auto_system_settings s WHERE s.key = 'keyword_bot') THEN",
  `    RAISE EXCEPTION '${VERSION}: keyword_bot setting missing';`,
  '  END IF;',
  '  SELECT string_agg(name, \', \') INTO v_bad FROM public.auto_blocks WHERE name IN (' + names(BLOCKS) + ');',
  `  IF v_bad IS NOT NULL THEN RAISE EXCEPTION '${VERSION} blocks already exist: %', v_bad; END IF;`,
  '  SELECT string_agg(name, \', \') INTO v_bad FROM public.auto_elements WHERE name IN (' + names(ELEMENTS) + ');',
  `  IF v_bad IS NOT NULL THEN RAISE EXCEPTION '${VERSION} elements already exist: %', v_bad; END IF;`,
  '  SELECT string_agg(n, \', \') INTO v_bad FROM unnest(ARRAY[' + REUSED.map(q).join(', ') + ']) n',
  '  WHERE NOT EXISTS (SELECT 1 FROM public.auto_elements e WHERE e.name = n);',
  `  IF v_bad IS NOT NULL THEN RAISE EXCEPTION '${VERSION} needs elements: %', v_bad; END IF;`,
  'END',
  '$preflight$;',
  '',
  'ALTER TABLE public.auto_keyword_bot_targets DROP CONSTRAINT auto_keyword_bot_targets_channel_check;',
  "ALTER TABLE public.auto_keyword_bot_targets ADD CONSTRAINT auto_keyword_bot_targets_channel_check CHECK (channel IN ('facebook_messenger', 'tiktok_dm'));",
  '',
  CHANNELS_FN,
  '',
  OWNED_FN,
  '',
  ERROR_FN,
  '',
  '-- Công tắc kênh TikTok ở "off"; giữ nguyên kênh Facebook đang chạy.',
  "UPDATE public.auto_system_settings s SET value = jsonb_set(s.value::jsonb, '{channels,tiktok_dm}', '{\"audience\":\"off\",\"organizationIds\":[]}'::jsonb, true)::text",
  "WHERE s.key = 'keyword_bot' AND jsonb_typeof(s.value::jsonb->'channels') = 'object' AND NOT (s.value::jsonb->'channels' ? 'tiktok_dm');",
  '',
  'INSERT INTO public.auto_elements (name, xpath, description, category, is_builtin) VALUES',
  ELEMENTS.map(e => '  (' + [q(e.name), q(e.xpath), q(e.description), "'tiktok'", 'true'].join(', ') + ')').join(',\n') + ';',
  '',
  '-- staff_id / organization_id như hai block Bot từ khoá Facebook (chủ là quản trị akaBiz).',
  'INSERT INTO public.auto_blocks (name, description, icon, category, kind, code, config_schema, output_schema, default_config, is_builtin, staff_id, organization_id) VALUES',
  BLOCKS.map((b, i) => '  (' + [q(b.name), q(b.description), "'MessageSquare'", "'tiktok'", "'js'", dollar(b.code, 'ttkwbot' + i), json(b.config), json(b.output), "'{}'::jsonb", 'true', '1', '1'].join(', ') + ')').join(',\n') + ';',
  '',
  'DO $postflight$',
  'DECLARE v_bad text;',
  'BEGIN',
  '  SELECT string_agg(t.name, \', \') INTO v_bad FROM (VALUES ' + BLOCKS.map(b => '(' + q(b.name) + ', ' + q(md5(b.code)) + ')').join(', ') + ') AS t(name, code_md5)',
  '  WHERE NOT EXISTS (SELECT 1 FROM public.auto_blocks b WHERE b.name = t.name AND md5(b.code) = t.code_md5);',
  `  IF v_bad IS NOT NULL THEN RAISE EXCEPTION '${VERSION} postflight blocks: %', v_bad; END IF;`,
  "  IF (SELECT s.value::jsonb->'channels'->'tiktok_dm'->>'audience' FROM public.auto_system_settings s WHERE s.key = 'keyword_bot') IS DISTINCT FROM 'off' THEN",
  `    RAISE EXCEPTION '${VERSION} postflight: tiktok_dm must start off';`,
  '  END IF;',
  "  IF has_function_privilege('aka_agent_desktop', 'private.aka_agent_keyword_bot_channels(bigint,bigint)', 'EXECUTE')",
  "     OR has_function_privilege('anon', 'private.aka_agent_keyword_bot_owned_account(bigint,bigint,bigint,text)', 'EXECUTE')",
  "     OR has_function_privilege('aka_agent_desktop', 'private.aka_agent_keyword_bot_error_message(text)', 'EXECUTE') THEN",
  `    RAISE EXCEPTION '${VERSION} postflight: function privileges wrong';`,
  '  END IF;',
  'END',
  '$postflight$;',
  '',
  'COMMIT;',
  ''
].join('\n')

// Bản V692 nguyên văn (cho bản gỡ), md5 phần thân phải đúng như EXPECTED.
function v692Function(name) {
  const text = fs.readFileSync(path.join(ROOT, 'migrations/migration_v692_keyword_bot.sql'), 'utf8')
  const match = new RegExp('CREATE FUNCTION (private\\.' + name + '\\([\\s\\S]*?AS \\$function\\$([\\s\\S]*?)\\$function\\$;)').exec(text)
  if (!match || md5(match[2]) !== EXPECTED[name]) throw new Error('không đọc được bản V692 của ' + name)
  return 'CREATE OR REPLACE FUNCTION ' + match[1]
}

const down = [
  `-- Gỡ ${VERSION.toUpperCase()}: còn nơi áp dụng kênh tiktok_dm thì dừng (tắt bằng công tắc). Trả ba hàm về bản V692, bỏ công tắc kênh, block, element.`,
  'BEGIN;',
  "SET LOCAL lock_timeout = '3s';",
  'DO $pre$',
  'BEGIN',
  "  IF EXISTS (SELECT 1 FROM public.auto_keyword_bot_targets WHERE channel = 'tiktok_dm') THEN",
  `    RAISE EXCEPTION 'Gỡ ${VERSION}: còn tài khoản TikTok trong bot; tắt bằng công tắc (audience off) thay vì gỡ';`,
  '  END IF;',
  'END',
  '$pre$;',
  'ALTER TABLE public.auto_keyword_bot_targets DROP CONSTRAINT auto_keyword_bot_targets_channel_check;',
  "ALTER TABLE public.auto_keyword_bot_targets ADD CONSTRAINT auto_keyword_bot_targets_channel_check CHECK (channel IN ('facebook_messenger'));",
  v692Function('aka_agent_keyword_bot_channels'),
  v692Function('aka_agent_keyword_bot_owned_account'),
  v692Function('aka_agent_keyword_bot_error_message'),
  "UPDATE public.auto_system_settings s SET value = (s.value::jsonb #- '{channels,tiktok_dm}')::text WHERE s.key = 'keyword_bot';",
  'DELETE FROM public.auto_blocks WHERE name IN (' + names(BLOCKS) + ');',
  'DELETE FROM public.auto_elements WHERE name IN (' + names(ELEMENTS) + ');',
  'COMMIT;',
  ''
].join('\n')

if (require.main === module) {
  fs.writeFileSync(path.join(ROOT, `migrations/migration_${VERSION}_keyword_bot_tiktok.sql`), up)
  fs.writeFileSync(path.join(ROOT, `migrations/rollback_${VERSION}_keyword_bot_tiktok.sql`), down)
  for (const block of BLOCKS) console.log(block.name, md5(block.code), block.code.length)
}
module.exports = { BLOCKS, ELEMENTS, REUSED, up, down, CHANNELS_FN, OWNED_FN }
