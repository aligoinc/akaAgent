-- V782: Bot từ khoá cho tin nhắn TikTok (kênh tiktok_dm). Phương án: docs/KEYWORD_BOT_TIKTOK_PLAN.md. Sinh bằng node scripts/build-v782-sql.cjs; không sửa tay.
-- 1. CHECK kênh của auto_keyword_bot_targets thêm tiktok_dm (DDL: PostgREST nạp lại schema, apply ngoài giờ làm việc).
-- 2. Kênh tiktok_dm mở khi công tắc keyword_bot.channels.tiktok_dm mở + tổ chức bật tiktok.campaigns + còn gói akaAgent; tài khoản TikTok của nhân viên.
-- 3. Công tắc tiktok_dm thêm ở "off" (bật dần như Facebook). 4. Block [bot] tiktok_dm_listen / _reply, 7 element; dùng lại tiktok_captcha.
-- 5. Câu lỗi account_not_found dùng chung: "Không tìm thấy tài khoản." (anh duyệt 14/12/2026).
-- App Desktop cũ chỉ báo hiểu facebook_messenger nên không bao giờ được giao nơi áp dụng TikTok. Gỡ: migrations/rollback_v782_keyword_bot_tiktok.sql.

BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

DO $preflight$
DECLARE v_bad text;
BEGIN
  IF EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE name LIKE 'migration_v782\_%') THEN
    RAISE EXCEPTION 'v782 already recorded in the migration ledger';
  END IF;
  IF to_regprocedure('public.aka_agent_tiktok_org_enabled(bigint)') IS NULL THEN
    RAISE EXCEPTION 'v782 needs V758 (aka_agent_tiktok_org_enabled)';
  END IF;
  SELECT string_agg(t.name, ', ') INTO v_bad FROM (VALUES ('aka_agent_keyword_bot_channels', '4481f2b903a4ca354537a92d8c0f19df'), ('aka_agent_keyword_bot_owned_account', 'f3a594d1c31d9c563f4350836ee1eba0'), ('aka_agent_keyword_bot_error_message', '845fe1d7a02af0ede79c33b505dc064a')) AS t(name, src_md5)
  WHERE NOT EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'private' AND p.proname = t.name AND md5(p.prosrc) = t.src_md5);
  IF v_bad IS NOT NULL THEN RAISE EXCEPTION 'v782: functions changed since V692: %', v_bad; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'auto_keyword_bot_targets_channel_check' AND pg_get_constraintdef(oid) LIKE '%facebook_messenger%' AND pg_get_constraintdef(oid) NOT LIKE '%tiktok_dm%') THEN
    RAISE EXCEPTION 'v782: channel check is not the V692 one';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_system_settings s WHERE s.key = 'keyword_bot') THEN
    RAISE EXCEPTION 'v782: keyword_bot setting missing';
  END IF;
  SELECT string_agg(name, ', ') INTO v_bad FROM public.auto_blocks WHERE name IN ('[bot] tiktok_dm_listen', '[bot] tiktok_dm_reply');
  IF v_bad IS NOT NULL THEN RAISE EXCEPTION 'v782 blocks already exist: %', v_bad; END IF;
  SELECT string_agg(name, ', ') INTO v_bad FROM public.auto_elements WHERE name IN ('TiktokDmTextbox', 'TiktokDmAcceptButton', 'TiktokDmMediaButton', 'TiktokDmMediaSendButton', 'TiktokDmBlockedNotice', 'TiktokDmSuspendedNotice', 'TiktokDmCannotMessageNotice');
  IF v_bad IS NOT NULL THEN RAISE EXCEPTION 'v782 elements already exist: %', v_bad; END IF;
  SELECT string_agg(n, ', ') INTO v_bad FROM unnest(ARRAY['tiktok_captcha']) n
  WHERE NOT EXISTS (SELECT 1 FROM public.auto_elements e WHERE e.name = n);
  IF v_bad IS NOT NULL THEN RAISE EXCEPTION 'v782 needs elements: %', v_bad; END IF;
END
$preflight$;

ALTER TABLE public.auto_keyword_bot_targets DROP CONSTRAINT auto_keyword_bot_targets_channel_check;
ALTER TABLE public.auto_keyword_bot_targets ADD CONSTRAINT auto_keyword_bot_targets_channel_check CHECK (channel IN ('facebook_messenger', 'tiktok_dm'));

CREATE OR REPLACE FUNCTION private.aka_agent_keyword_bot_channels(p_organization_id bigint, p_staff_id bigint)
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
    -- V782: TikTok không có gói riêng: tổ chức bật tiktok.campaigns (như TikTok - Comment seeding) và còn gói akaAgent.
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
$function$;

CREATE OR REPLACE FUNCTION private.aka_agent_keyword_bot_owned_account(p_staff_id bigint, p_organization_id bigint, p_account_id bigint, p_channel text)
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
$function$;

CREATE OR REPLACE FUNCTION private.aka_agent_keyword_bot_error_message(p_code text)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
  SELECT CASE p_code
    WHEN 'not_enabled' THEN 'Bot từ khoá chưa được mở cho tài khoản của bạn.'
    WHEN 'invalid_request' THEN 'Yêu cầu không hợp lệ.'
    WHEN 'bot_not_found' THEN 'Không tìm thấy bot. Tải lại trang rồi thử lại.'
    WHEN 'bot_limit' THEN 'Mỗi nhân viên tối đa 50 bot.'
    WHEN 'name_invalid' THEN 'Cần đặt tên bot, tối đa 200 ký tự.'
    WHEN 'name_taken' THEN 'Đã có bot dùng tên này.'
    WHEN 'revision_conflict' THEN 'Bot vừa được sửa ở nơi khác. Tải lại rồi sửa lại.'
    WHEN 'accounts_conflict' THEN 'Danh sách tài khoản của bot vừa thay đổi ở nơi khác. Tải lại rồi sửa lại.'
    WHEN 'update_required' THEN 'Cập nhật app để dùng bot này.'
    WHEN 'rule_invalid' THEN 'Quy tắc chưa hợp lệ.'
    WHEN 'media_invalid' THEN 'Có ảnh không dùng được.'
    WHEN 'account_not_found' THEN 'Không tìm thấy tài khoản.'
    WHEN 'account_required' THEN 'Bot cần ít nhất một tài khoản. Muốn bỏ hết, hãy xoá bot ở danh sách bot.'
    WHEN 'run_not_found' THEN 'Không tìm thấy lần chạy này.'
    WHEN 'exclusion_limit' THEN 'Mỗi tài khoản tối đa 5.000 khách không trả lời.'
    WHEN 'range_invalid' THEN 'Khoảng thời gian tối đa 90 ngày.'
    ELSE 'Có lỗi xảy ra, vui lòng thử lại.'
  END;
$function$;

-- Công tắc kênh TikTok ở "off"; giữ nguyên kênh Facebook đang chạy.
UPDATE public.auto_system_settings s SET value = jsonb_set(s.value::jsonb, '{channels,tiktok_dm}', '{"audience":"off","organizationIds":[]}'::jsonb, true)::text
WHERE s.key = 'keyword_bot' AND jsonb_typeof(s.value::jsonb->'channels') = 'object' AND NOT (s.value::jsonb->'channels' ? 'tiktok_dm');

INSERT INTO public.auto_elements (name, xpath, description, category, is_builtin) VALUES
  ('TiktokDmTextbox', '//*[@data-e2e=''dm-new-input-editor'']//*[@contenteditable=''true'']', 'Bot từ khoá TikTok: ô nhập tin nhắn (Draft.js)', 'tiktok', true),
  ('TiktokDmAcceptButton', '//*[@data-e2e=''dm-new-chatbox'' or @id=''main-content-messages'']//button[normalize-space(.)=''Chấp nhận'' or normalize-space(.)=''Accept'']', 'Bot từ khoá TikTok: nút Chấp nhận yêu cầu tin nhắn của người lạ', 'tiktok', true),
  ('TiktokDmMediaButton', '//*[@data-e2e=''dm-new-media-btn'']//label', 'Bot từ khoá TikTok: nút gửi tệp (mở hộp chọn tệp khi bấm thật)', 'tiktok', true),
  ('TiktokDmMediaSendButton', '//*[@data-e2e=''dm-new-select-media-modal'' or @role=''dialog'']//button[starts-with(normalize-space(.),''Gửi ('') or starts-with(normalize-space(.),''Send ('') or normalize-space(.)=''Gửi'' or normalize-space(.)=''Send'']', 'Bot từ khoá TikTok: nút Gửi (n) của hộp Gửi tập tin', 'tiktok', true),
  ('TiktokDmBlockedNotice', '//*[@data-e2e=''dm-new-chatbox'' or @id=''main-content-messages'']//*[contains(., ''vi phạm Nguyên tắc Cộng đồng'') or contains(., ''violates our Community Guidelines'')][not(*)]', 'Bot từ khoá TikTok: câu tin nhắn bị chặn vì vi phạm Nguyên tắc Cộng đồng', 'tiktok', true),
  ('TiktokDmSuspendedNotice', '//*[@data-e2e=''dm-new-chatbox'' or @id=''main-content-messages'']//*[contains(., ''đã bị đình chỉ'') or contains(., ''has been suspended'')][not(*)]', 'Bot từ khoá TikTok: câu tài khoản của khách bị đình chỉ', 'tiktok', true),
  ('TiktokDmCannotMessageNotice', '//*[@data-e2e=''dm-new-chatbox'' or @id=''main-content-messages'']//*[contains(., ''Không thể gửi tin nhắn'') or contains(., ''không thể gửi tin nhắn'') or contains(., ''Bạn đã chặn tài khoản này'') or contains(., ''Cannot send message'') or contains(., "can''t send messages")][not(*)]', 'Bot từ khoá TikTok: câu không nhắn được cho người này (quyền riêng tư, đã chặn)', 'tiktok', true);

-- staff_id / organization_id như hai block Bot từ khoá Facebook (chủ là quản trị akaBiz).
INSERT INTO public.auto_blocks (name, description, icon, category, kind, code, config_schema, output_schema, default_config, is_builtin, staff_id, organization_id) VALUES
  ('[bot] tiktok_dm_listen', 'Bot từ khoá: cấu hình nghe tin nhắn TikTok mới (app tự đọc gói tin của trang).', 'MessageSquare', 'tiktok', 'js', $ttkwbot0$// Bot từ khoá TikTok: cấu hình nghe tin nhắn mới. App đọc block này rồi tự nghe khung websocket / phản hồi tải tin của trang bằng debugger
// (block không đụng trang). Sửa khi TikTok đổi địa chỉ, số lệnh, số trường của gói tin hoặc giao diện danh sách; giữ khuôn trả về.
const captcha = await helpers.element('tiktok_captcha')
return {
  version: 1,
  url: 'https://www.tiktok.com/messages?lang=vi-VN',
  ws: '^wss://im-ws(-[a-z0-9]+)?\\.tiktok\\.com/',
  rest: '^https://im-api(-[a-z0-9]+)?\\.tiktok\\.com/v\\d+/message/get',
  // 500: tin mới đẩy tới.
  pushCommands: [500],
  fields: { conv: 1, serverId: 3, type: 6, sender: 7, content: 8, ext: 9, createMs: 10 },
  state: "(() => {\n  // Trang tin nhắn TikTok của cửa sổ nghe: địa chỉ, uid của chính tài khoản (dữ liệu nhúng), captcha, danh sách đã dựng chưa. Chỉ đọc.\n  const CAPTCHA = __CAPTCHA__;\n  const visible = el => {\n    if (!el || el.nodeType !== 1) return false;\n    const style = window.getComputedStyle(el);\n    if (style.display === 'none' || style.visibility === 'hidden') return false;\n    const rect = el.getBoundingClientRect();\n    return rect.width > 0 && rect.height > 0;\n  };\n  let uid = '';\n  try {\n    const node = document.getElementById('__UNIVERSAL_DATA_FOR_REHYDRATION__');\n    const user = JSON.parse(node.textContent).__DEFAULT_SCOPE__['webapp.app-context'].user;\n    uid = user && user.uid ? String(user.uid) : '';\n  } catch (e) { uid = ''; }\n  let challenge = /captcha|verify to continue|xác minh để tiếp tục/i.test(document.title || '');\n  try {\n    const found = document.evaluate(CAPTCHA, document, null, XPathResult.ORDERED_NODE_SNAPSHOT_TYPE, null);\n    for (let i = 0; i < found.snapshotLength && !challenge; i += 1) challenge = visible(found.snapshotItem(i));\n  } catch (e) { /* chỗ tìm hỏng: bỏ */ }\n  for (const media of document.querySelectorAll('video, audio')) { media.muted = true; media.volume = 0; }\n  return { href: location.href, uid, challenge, list: !!document.querySelector('[data-e2e=\"dm-new-conversation-list\"]'), ready: document.readyState };\n})()\n".split('__CAPTCHA__').join(JSON.stringify(captcha)),
  probe: "(() => {\n  // Đoạn chat 1-1 đang có dấu chưa đọc (số tin + dòng xem trước), để bộ chạy biết kênh còn nghe được không. Chỉ đọc, không bấm.\n  const rows = Array.from(document.querySelectorAll('[data-e2e=\"dm-new-conversation-item\"]'));\n  const unread = [];\n  for (const row of rows) {\n    const badge = row.querySelector('[data-e2e=\"dm-new-conversation-unread\"]');\n    const conv = row.getAttribute('data-conv-id') || '';\n    if (!badge || !/^0:1:\\d+:\\d+$/.test(conv)) continue;\n    unread.push({ path: conv, hash: (badge.textContent || '').trim() + '|' + (row.innerText || '').replace(/\\s+/g, ' ').trim().slice(0, 200) });\n  }\n  return { threads: rows.length, unread: unread.slice(0, 100) };\n})()\n"
}
$ttkwbot0$, '[]'::jsonb, '[{"name":"url","type":"string","label":"Trang tin nhắn"},{"name":"state","type":"string","label":"Đoạn đọc trang"},{"name":"probe","type":"string","label":"Đoạn đối chiếu"}]'::jsonb, '{}'::jsonb, true, 1, 1),
  ('[bot] tiktok_dm_reply', 'Bot từ khoá: mở đoạn chat TikTok với khách, gửi câu trả lời và kiểm tin đã đi.', 'MessageSquare', 'tiktok', 'js', $ttkwbot1$// Bot từ khoá TikTok: mở đoạn chat với khách theo uid, đọc lại tin cuối, gửi chữ rồi ảnh, kiểm tin đã đi. Chỉ bộ chạy bot của app gọi.
// input: { uid, render(name) => chữ, files: [đường dẫn ảnh], questionText, replyWhenStaffAnswered, botTexts: [chữ bot vừa gửi], botImages: số ảnh bot vừa gửi }
// vars.phase cho biết đang ở đâu khi bị ngắt: opening | ready | text_commit | text_done | image_commit | done. Từ *_commit trở đi có thể đã gửi.
// Trả { outcome: 'sent'|'partial'|'failed'|'unknown'|'staff_answered', reason, customerName, steps, route }.
// Mở bằng tiktok.com/messages?u=<uid> (không bấm chọn trong danh sách: bấm chọn làm khách thấy "Đã xem" trước khi bot biết có gửi hay không).
vars.phase = 'opening'
const result = { outcome: 'failed', reason: null, customerName: null, steps: [], route: { accepted: false, trace: [] } }
// App đọc vars.result khi block bị ngắt giữa chừng.
vars.result = result
const finish = (outcome, reason) => { result.outcome = outcome; result.reason = reason || null; return result }

const textbox = await helpers.element('TiktokDmTextbox')
const acceptButton = await helpers.element('TiktokDmAcceptButton')
const mediaButton = await helpers.element('TiktokDmMediaButton')
const mediaSendButton = await helpers.element('TiktokDmMediaSendButton')
const blockedNotice = await helpers.element('TiktokDmBlockedNotice')
const suspendedNotice = await helpers.element('TiktokDmSuspendedNotice')
const cannotNotice = await helpers.element('TiktokDmCannotMessageNotice')
const captcha = await helpers.element('tiktok_captcha')

const readState = async () => await page.evaluate(`
  const visible = el => {
    if (!el || el.nodeType !== 1) return false;
    const style = window.getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden') return false;
    const rect = el.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0;
  };
  const all = xpath => {
    const out = [];
    try {
      const found = document.evaluate(xpath, document, null, XPathResult.ORDERED_NODE_SNAPSHOT_TYPE, null);
      for (let i = 0; i < found.snapshotLength; i += 1) out.push(found.snapshotItem(i));
    } catch (e) { /* chỗ tìm hỏng */ }
    return out;
  };
  let own = '';
  try {
    const user = JSON.parse(document.getElementById('__UNIVERSAL_DATA_FOR_REHYDRATION__').textContent).__DEFAULT_SCOPE__['webapp.app-context'].user;
    own = user && user.uniqueId ? String(user.uniqueId).toLowerCase() : '';
  } catch (e) { own = ''; }
  for (const media of document.querySelectorAll('video, audio')) { media.muted = true; media.volume = 0; }
  const rows = [];
  for (const item of document.querySelectorAll('[data-e2e="dm-new-chat-item"]')) {
    const link = item.querySelector('a[href^="/@"]');
    let who = '';
    try { who = link ? decodeURIComponent((link.getAttribute('href') || '').slice(2).split(/[/?#]/)[0]).toLowerCase() : ''; } catch (e) { who = ''; }
    const idNode = item.querySelector('[id^="more-action-icon-msg-"]');
    const id = idNode ? idNode.id.slice('more-action-icon-msg-'.length) : '';
    const text = item.querySelector('[data-e2e="dm-new-message-text"]');
    const warn = item.querySelector('[data-e2e="dm-warning"]');
    rows.push({
      id: /^\\d+$/.test(id) ? id : '', own: own !== '' && who === own, who,
      text: text ? (text.innerText || '').normalize('NFC').replace(/\\s+/g, ' ').trim().slice(0, 300) : null,
      warn: warn ? (warn.innerText || '').replace(/\\s+/g, ' ').trim().slice(0, 200) : ''
    });
  }
  let box = null;
  for (const node of all(__args[0])) {
    if (visible(node)) { box = { text: (node.innerText || '').trim() }; break; }
  }
  const selected = document.querySelector('[data-e2e="dm-new-conversation-item"][aria-selected="true"]');
  const name = document.querySelector('[data-e2e="dm-new-chat-nickname"]');
  const shown = list => all(list).some(visible);
  return {
    href: location.href, own, conv: selected ? selected.getAttribute('data-conv-id') : null,
    name: name ? (name.innerText || '').trim().slice(0, 200) : null, rows: rows.slice(-60), box,
    accept: shown(__args[1]), challenge: shown(__args[2]) || /captcha|xác minh để tiếp tục/i.test(document.title || ''),
    blocked: shown(__args[3]), suspended: shown(__args[4]), cannot: shown(__args[5]), sendMedia: shown(__args[6])
  };
`, textbox, acceptButton, captcha, blockedNotice, suspendedNotice, cannotNotice, mediaSendButton)

const squash = value => String(value || '').normalize('NFC').replace(/\s+/g, ' ').trim()
const sameText = (a, b) => { const x = squash(a).slice(0, 80); const y = squash(b).slice(0, 80); return x !== '' && x === y }
const uid = String(input.uid)
// Đúng đoạn chat 1-1 với khách: mã đoạn chat "0:1:<uid>:<uid>" có uid khách.
const rightChat = state => !!state && typeof state.conv === 'string' && /^0:1:\d+:\d+$/.test(state.conv) && state.conv.split(':').slice(2).includes(uid)

const openChat = async () => await page.navigate('https://www.tiktok.com/messages?lang=vi-VN&u=' + encodeURIComponent(uid))
await openChat()

let ready = null
let acceptedAt = 0
let acceptClicks = 0
let reopens = 0
const openedAt = Date.now()
let deadline = openedAt + 30000
const mark = step => { if (result.route.trace.length < 20) result.route.trace.push(Math.round((Date.now() - openedAt) / 1000) + ' ' + step) }
let last = null
while (Date.now() < deadline) {
  if (signal.aborted) throw new Error('Block bị huỷ')
  last = await readState().catch(() => null)
  if (last && last.challenge) { mark('captcha'); return finish('failed', 'conversation_unavailable') }
  if (last && rightChat(last) && last.box) { ready = last; mark('box'); break }
  if (last && rightChat(last) && last.accept && acceptClicks < 3 && Date.now() - acceptedAt >= 4000) {
    // Tin chờ của người lạ: phải Chấp nhận mới có ô nhập. Nút còn hiện sau 4 giây là cú bấm trước chưa ăn: bấm lại.
    mark('accept')
    await page.click(acceptButton)
    acceptClicks += 1
    result.route.accepted = true
    if (!acceptedAt) deadline = Date.now() + 45000
    acceptedAt = Date.now()
    await helpers.sleep(1000, signal)
  } else if (acceptedAt && reopens < 3 && Date.now() - acceptedAt >= 6000 + reopens * 12000) {
    // Đã chấp nhận mà chưa có ô nhập (Messenger từng bị vậy, V695): mở lại đoạn chat. Chưa gõ gì nên không thể gửi trùng.
    mark('reopen')
    reopens += 1
    await openChat().catch(() => null)
  }
  await helpers.sleep(500, signal)
}
if (!ready) {
  mark('timeout ' + (last ? String(last.conv || '-') : '?'))
  if (last && last.suspended) return finish('failed', 'recipient_suspended')
  if (last && last.cannot) return finish('failed', 'cannot_message')
  if (!last || !rightChat(last)) return finish('failed', 'conversation_unavailable')
  return finish('failed', 'no_textbox')
}
result.customerName = ready.name || null

// Tin cũ hiện sau ô nhập một lúc: chờ tới khi thấy tin khách hỏi (tối đa 6 giây).
const isQuestion = row => !row.own && sameText(row.text, input.questionText)
const historyAt = Date.now()
while (!ready.rows.some(isQuestion) && Date.now() - historyAt < 6000) {
  await helpers.sleep(500, signal)
  const next = await readState().catch(() => null)
  if (next && rightChat(next)) ready = next
}

if (!input.replyWhenStaffAnswered) {
  let anchor = -1
  ready.rows.forEach((row, index) => { if (isQuestion(row)) anchor = index })
  if (anchor < 0) ready.rows.forEach((row, index) => { if (!row.own) anchor = index })
  if (anchor >= 0) {
    let images = 0
    const staff = ready.rows.slice(anchor + 1).some(row => {
      if (!row.own) return false
      if (row.text === null) { images += 1; return images > Number(input.botImages || 0) }
      return !(input.botTexts || []).some(text => sameText(text, row.text))
    })
    if (staff) return finish('staff_answered', 'staff_answered')
  }
}

const text = String(input.render(result.customerName) || '').trim()
const files = Array.isArray(input.files) ? input.files : []
vars.phase = 'ready'
if (!text && files.length === 0) return finish('failed', 'media_failed')

const ownIds = state => new Set(state.rows.filter(row => row.own && row.id).map(row => row.id))
// Tin mới của mình sau lần đọc trước: đã có mã tin máy chủ (đã lên máy chủ) và không có cảnh báo dưới tin.
const confirm = async (before, accept, timeoutMs) => {
  const seen = ownIds(before)
  const startedAt = Date.now()
  let state = null
  while (Date.now() - startedAt < timeoutMs) {
    await helpers.sleep(700, signal)
    state = await readState().catch(() => null)
    if (!state || !rightChat(state)) continue
    const fresh = state.rows.filter(row => row.own && !seen.has(row.id) && accept(row))
    if (fresh.some(row => row.warn) || state.blocked) return { status: 'failed', state }
    if (fresh.some(row => row.id)) return { status: 'sent', state }
  }
  return { status: 'unknown', state }
}
const failReason = state => state && state.blocked ? 'blocked_by_tiktok' : state && state.suspended ? 'recipient_suspended'
  : state && state.cannot ? 'cannot_message' : 'send_failed'
const guard = async () => {
  const now = await readState()
  return rightChat(now) && now.box && !now.challenge ? now : null
}

let textStatus = null
if (text) {
  const before = await guard()
  if (!before) {
    result.steps.push({ kind: 'text', status: 'failed', text })
    files.forEach(() => result.steps.push({ kind: 'image', status: 'skipped' }))
    return finish('failed', 'conversation_unavailable')
  }
  // Enter (cả Shift+Enter, thử thật 14/12/2026) là gửi, nên không gõ xuống dòng bằng phím. Một dòng: gõ bằng bàn phím của trình duyệt (insertText;
  // chèn bằng script làm sập ô Draft.js của TikTok). Nhiều dòng: dán cả đoạn (Draft.js tự tách dòng); dán không ăn thì xoá ô rồi gõ bản gộp một dòng.
  const lineKey = value => String(value || '').normalize('NFC').split(/\r?\n/).map(line => line.replace(/\s+/g, ' ').trim()).filter(Boolean).join('\n')
  const lines = text.split(/\r?\n/).map(line => line.trim()).filter(Boolean)
  const joined = lines.join(' ')
  const clearBox = async () => {
    await page.focus(textbox)
    await page.sendKey('SelectAll')
    await page.sendKey('Backspace')
    await helpers.sleep(300, signal)
    const now = await readState().catch(() => null)
    return !!now && !!now.box && now.box.text.trim() === ''
  }
  let sendText = text
  await page.focus(textbox)
  await helpers.sleep(200, signal)
  if (lines.length > 1) {
    await page.paste(textbox, lines.join('\n')).catch(() => null)
    await helpers.sleep(600, signal)
    const pasted = await readState().catch(() => null)
    result.route.multiline = pasted && pasted.box && lineKey(pasted.box.text) === lineKey(text) ? 'paste' : 'joined'
    if (result.route.multiline === 'joined') {
      if (pasted && pasted.box && pasted.box.text.trim() !== '' && !(await clearBox())) {
        mark('clear failed')
        result.steps.push({ kind: 'text', status: 'failed', text })
        files.forEach(() => result.steps.push({ kind: 'image', status: 'skipped' }))
        return finish('failed', 'no_textbox')
      }
      sendText = joined
      await page.focus(textbox)
      await page.insertText(joined)
    }
  } else {
    sendText = joined || text
    await page.insertText(sendText)
  }
  await helpers.sleep(700, signal)
  const typed = await guard().catch(() => null)
  if (!typed || !typed.box || lineKey(typed.box.text) !== lineKey(sendText)) {
    mark('typed ' + (typed && typed.box ? squash(typed.box.text).slice(0, 40) : '-'))
    if (typed && typed.box && typed.box.text.trim() !== '') await clearBox().catch(() => false)
    result.steps.push({ kind: 'text', status: 'failed', text })
    files.forEach(() => result.steps.push({ kind: 'image', status: 'skipped' }))
    return finish('failed', typed ? 'no_textbox' : 'conversation_unavailable')
  }
  await page.focus(textbox)
  vars.phase = 'text_commit'
  await page.sendKey('Enter')
  const check = await confirm(before, row => sameText(row.text, sendText), 20000)
  if (check.status === 'unknown' && check.state && check.state.box && sameText(check.state.box.text, sendText)) {
    // Chữ còn nguyên trong ô nhập, không có tin mới: Enter không gửi đi.
    textStatus = 'failed'
  } else textStatus = check.status
  result.steps.push({ kind: 'text', status: textStatus, text: sendText })
  vars.phase = 'text_done'
  if (textStatus !== 'sent') {
    files.forEach(() => result.steps.push({ kind: 'image', status: 'skipped' }))
    if (textStatus === 'unknown') return finish('unknown', 'send_unknown')
    return finish('failed', failReason(check.state))
  }
}

// Ảnh: nút gửi tệp chỉ mở hộp chọn tệp với cú bấm thật (page.chooseFiles); TikTok cho chọn tối đa 9 tệp một lần.
let sentImages = 0
for (let start = 0; start < files.length; start += 9) {
  const batch = files.slice(start, start + 9)
  const before = await guard().catch(() => null)
  if (!before) {
    files.slice(start).forEach(() => result.steps.push({ kind: 'image', status: 'skipped' }))
    return finish(textStatus === 'sent' || sentImages > 0 ? 'partial' : 'failed', 'conversation_unavailable')
  }
  const chosen = await page.chooseFiles(mediaButton, batch).catch(() => ({ fileCount: 0 }))
  const count = Number(chosen && chosen.fileCount) || 0
  let dialog = null
  const shownAt = Date.now()
  while (count > 0 && Date.now() - shownAt < 10000) {
    dialog = await readState().catch(() => null)
    if (dialog && dialog.sendMedia) break
    await helpers.sleep(500, signal)
  }
  if (count === 0 || !dialog || !dialog.sendMedia) {
    files.slice(start).forEach(() => result.steps.push({ kind: 'image', status: 'failed' }))
    return finish(textStatus === 'sent' || sentImages > 0 ? 'partial' : 'failed', 'media_failed')
  }
  vars.phase = 'image_commit'
  await page.click(mediaSendButton)
  const check = await confirm(before, row => row.text === null, 45000 + batch.length * 5000)
  batch.forEach((_file, index) => result.steps.push({ kind: 'image', status: index < count ? check.status : 'failed' }))
  vars.phase = 'done'
  if (check.status === 'unknown') return finish('unknown', 'send_unknown')
  if (check.status === 'failed') return finish(textStatus === 'sent' || sentImages > 0 ? 'partial' : 'failed', failReason(check.state))
  sentImages += count
  if (count < batch.length) return finish('partial', 'media_failed')
}
vars.phase = 'done'
return finish('sent', null)
$ttkwbot1$, '[{"name":"uid","type":"string","label":"UID khách","required":true}]'::jsonb, '[{"name":"outcome","type":"string","label":"Kết quả"},{"name":"reason","type":"string","label":"Lý do"}]'::jsonb, '{}'::jsonb, true, 1, 1);

DO $postflight$
DECLARE v_bad text;
BEGIN
  SELECT string_agg(t.name, ', ') INTO v_bad FROM (VALUES ('[bot] tiktok_dm_listen', '0f87a70afb1a69cd1e4da1917bfcf3a0'), ('[bot] tiktok_dm_reply', '92676aa7218e5d08b44df5e266e31c06')) AS t(name, code_md5)
  WHERE NOT EXISTS (SELECT 1 FROM public.auto_blocks b WHERE b.name = t.name AND md5(b.code) = t.code_md5);
  IF v_bad IS NOT NULL THEN RAISE EXCEPTION 'v782 postflight blocks: %', v_bad; END IF;
  IF (SELECT s.value::jsonb->'channels'->'tiktok_dm'->>'audience' FROM public.auto_system_settings s WHERE s.key = 'keyword_bot') IS DISTINCT FROM 'off' THEN
    RAISE EXCEPTION 'v782 postflight: tiktok_dm must start off';
  END IF;
  IF has_function_privilege('aka_agent_desktop', 'private.aka_agent_keyword_bot_channels(bigint,bigint)', 'EXECUTE')
     OR has_function_privilege('anon', 'private.aka_agent_keyword_bot_owned_account(bigint,bigint,bigint,text)', 'EXECUTE')
     OR has_function_privilege('aka_agent_desktop', 'private.aka_agent_keyword_bot_error_message(text)', 'EXECUTE') THEN
    RAISE EXCEPTION 'v782 postflight: function privileges wrong';
  END IF;
END
$postflight$;

COMMIT;
