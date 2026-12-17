-- migration_v800_tiktok_message_p3 · Sinh bằng scripts/build-v800-sql.cjs. DDL chỉ chạy ngoài giờ.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';
SET LOCAL search_path = pg_catalog, public;
DO $pre$
BEGIN
  IF to_regclass('supabase_migrations.schema_migrations') IS NOT NULL THEN
    IF EXISTS (SELECT FROM supabase_migrations.schema_migrations
               WHERE name = 'migration_v800_tiktok_message_p3' OR (name ~ '^migration_v800_' AND name NOT IN ('migration_v800_tiktok_message_p1', 'migration_v800_tiktok_message_p2', 'migration_v800_tiktok_message_p3'))) THEN
      RAISE EXCEPTION 'migration_v800_tiktok_message_p3 đã có trong sổ hoặc trùng số migration';
    END IF;
  END IF;
  IF NOT EXISTS (
    SELECT FROM pg_proc p WHERE p.oid = to_regprocedure('public.aka_agent_tiktok_messaged_v1(bigint,uuid,text[])') AND md5(pg_get_functiondef(p.oid)) = 'bc7a2992fc95862f4f47478c7ba659c1'
      AND pg_get_userbyid(p.proowner) = 'postgres' AND p.proacl::text = '{postgres=X/postgres,service_role=X/postgres,aka_agent_desktop=X/postgres}'
      AND p.prosecdef = true AND p.proconfig = ARRAY['search_path=""', 'statement_timeout=10s']::text[]
      AND has_function_privilege('aka_agent_desktop', p.oid, 'EXECUTE') AND has_function_privilege('service_role', p.oid, 'EXECUTE')
      AND NOT has_function_privilege('anon', p.oid, 'EXECUTE') AND NOT has_function_privilege('authenticated', p.oid, 'EXECUTE')
      AND NOT has_function_privilege('aka_agent_chat_api', p.oid, 'EXECUTE')
      AND NOT EXISTS (SELECT FROM aclexplode(p.proacl) a
        WHERE a.grantee NOT IN (p.proowner, 'aka_agent_desktop'::regrole, 'service_role'::regrole))
  ) THEN RAISE EXCEPTION 'V800 sai thân hoặc quyền public.aka_agent_tiktok_messaged_v1(bigint,uuid,text[])'; END IF;
  IF NOT EXISTS (
    SELECT FROM pg_proc p WHERE p.oid = to_regprocedure('public.aka_agent_tiktok_message_mark_v1(bigint,uuid,text,text)') AND md5(pg_get_functiondef(p.oid)) = 'bdbb1a71d16fd86bddfe27ba6ae4b3e6'
      AND pg_get_userbyid(p.proowner) = 'postgres' AND p.proacl::text = '{postgres=X/postgres,service_role=X/postgres,aka_agent_desktop=X/postgres}'
      AND p.prosecdef = true AND p.proconfig = ARRAY['search_path=""', 'statement_timeout=10s']::text[]
      AND has_function_privilege('aka_agent_desktop', p.oid, 'EXECUTE') AND has_function_privilege('service_role', p.oid, 'EXECUTE')
      AND NOT has_function_privilege('anon', p.oid, 'EXECUTE') AND NOT has_function_privilege('authenticated', p.oid, 'EXECUTE')
      AND NOT has_function_privilege('aka_agent_chat_api', p.oid, 'EXECUTE')
      AND NOT EXISTS (SELECT FROM aclexplode(p.proacl) a
        WHERE a.grantee NOT IN (p.proowner, 'aka_agent_desktop'::regrole, 'service_role'::regrole))
  ) THEN RAISE EXCEPTION 'V800 sai thân hoặc quyền public.aka_agent_tiktok_message_mark_v1(bigint,uuid,text,text)'; END IF;
  IF EXISTS (SELECT FROM public.auto_campaign_actions WHERE id = 'tiktok_message')
     OR EXISTS (SELECT FROM public.auto_account_actions WHERE code = 'tiktok_message')
     OR EXISTS (SELECT FROM public.auto_system_settings WHERE key = 'tiktok.message_max_chars')
     OR EXISTS (SELECT FROM public.aka_crm_status WHERE type = 'content_type' AND name = 'tiktok_message')
     OR EXISTS (SELECT FROM public.auto_blocks WHERE name IN ('[engine] tiktok_dm_resolve', '[engine] tiktok_dm_open', '[engine] tiktok_dm_type', '[engine] tiktok_dm_submit', '[engine] tiktok_dm_images'))
     OR EXISTS (SELECT FROM public.auto_elements WHERE name IN ('TiktokDmChallengeTitle', 'TiktokDmErrorPage', 'TiktokDmRateLimitedNotice'))
     OR EXISTS (SELECT FROM public.auto_error WHERE public_code IN ('TT15', 'TT16', 'TT17', 'TT18', 'TT19', 'TT20', 'TT21') OR error_code IN ('err_tiktok_message_not_allowed', 'err_tiktok_message_recipient_suspended', 'err_tiktok_message_blocked', 'err_tiktok_message_unknown', 'err_tiktok_message_box_not_found', 'err_tiktok_message_rate_limited', 'err_tiktok_message_partial', 'err_tiktok_message_partial_rate_limited', 'err_tiktok_message_self', 'err_tiktok_message_duplicate'))
     OR EXISTS (SELECT FROM public.auto_outcome_policies WHERE source = 'v800' OR error_code IN ('err_tiktok_message_not_allowed', 'err_tiktok_message_recipient_suspended', 'err_tiktok_message_blocked', 'err_tiktok_message_unknown', 'err_tiktok_message_box_not_found', 'err_tiktok_message_rate_limited', 'err_tiktok_message_partial', 'err_tiktok_message_partial_rate_limited', 'err_tiktok_message_self', 'err_tiktok_message_duplicate')) THEN
    RAISE EXCEPTION 'V800 p3 đã có dữ liệu';
  END IF;
  IF NOT EXISTS (SELECT FROM public.auto_error WHERE error_code = 'err_tiktok_page_error' AND public_code = 'TT10' AND is_active AND NOT is_delete)
     OR (SELECT count(*) FROM public.auto_elements WHERE name IN ('tiktok_captcha', 'TiktokDmTextbox', 'TiktokDmSuspendedNotice', 'TiktokDmCannotMessageNotice', 'TiktokDmMediaSendButton', 'TiktokDmBlockedNotice', 'TiktokDmMediaButton') AND is_builtin AND btrim(xpath) <> '') <> 7 THEN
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

INSERT INTO public.auto_blocks (name, description, icon, category, kind, code, config_schema, output_schema, default_config, is_builtin)
VALUES ('[engine] tiktok_dm_resolve', 'Đọc người nhận tin nhắn từ trang tài khoản hoặc chủ video TikTok.', 'User', 'tiktok', 'js', $ttblock$// Sinh từ scripts/tiktok-message/blocks/resolve.block.js và các đoạn dùng chung.
const sel = {}
for (const name of ["tiktok_captcha","TiktokDmChallengeTitle","TiktokDmErrorPage"]) sel[name] = await helpers.element(name)
const readPage = "// Chỉ đọc dữ liệu của đúng trang TikTok.\nconst [sel, expected] = __args\nconst all = name => {\n  if (!sel[name]) return []\n  const list = document.evaluate(sel[name], document, null, XPathResult.ORDERED_NODE_SNAPSHOT_TYPE, null)\n  return Array.from({ length: list.snapshotLength }, (_, i) => list.snapshotItem(i))\n}\nconst visible = el => {\n  const style = window.getComputedStyle(el)\n  const rect = el.getBoundingClientRect()\n  return style.display !== 'none' && style.visibility !== 'hidden' && rect.width > 0 && rect.height > 0\n}\nconst shown = name => all(name).filter(visible)\nconst norm = value => String(value || '').normalize('NFC').replace(/\\s+/g, ' ').trim()\nconst uidOf = value => {\n  if (typeof value === 'number' && !Number.isSafeInteger(value)) return ''\n  return /^[1-9]\\d{0,24}$/.test(String(value)) ? String(value) : ''\n}\nif (location.origin !== 'https://www.tiktok.com') return { state: 'error_page' }\nfor (const media of document.querySelectorAll('video, audio')) media.muted = true\nif (shown('tiktok_captcha').length || all('TiktokDmChallengeTitle').length) return { state: 'challenge' }\nif (/^\\/login(?:\\/|$)/.test(location.pathname)) return { state: 'logged_out' }\nif (shown('TiktokDmErrorPage').length) return { state: 'error_page' }\nconst node = document.getElementById('__UNIVERSAL_DATA_FOR_REHYDRATION__')\nlet data\ntry { data = node && JSON.parse(node.textContent).__DEFAULT_SCOPE__ } catch { /* đang tải */ }\nconst context = data && data['webapp.app-context']\nif (!context) return { state: 'pending', blank: document.readyState === 'complete' && !document.body?.childElementCount }\nif (!context.user?.uniqueId) return { state: 'logged_out' }\nconst self = { uid: uidOf(context.user.uid || context.user.id), username: String(context.user.uniqueId).toLowerCase() }\nif (!self.uid) return { state: 'error_page' }\nconst video = Boolean(expected.videoId)\nconst detail = data[video ? 'webapp.video-detail' : 'webapp.user-detail']\nif (!detail) return { state: 'pending' }\nif (Number(detail.statusCode)) return { state: 'not_found' }\nconst item = detail.itemInfo?.itemStruct\nif (video && !item?.id) return { state: 'not_found' }\nif (video && uidOf(item.id) !== expected.videoId) return { state: 'pending' }\nconst user = video ? item.author : detail.userInfo?.user\nif (item?.privateItem || user?.privateAccount) return { state: 'private' }\nif (!user?.uniqueId) return { state: 'not_found' }\nconst username = String(user.uniqueId).toLowerCase()\nif (!video && username !== expected.username) return { state: 'pending' }\nconst uid = uidOf(user.id)\nif (!uid) return { state: 'error_page' }\nreturn { state: 'ok', recipient: { uid, username, nickname: norm(user.nickname) }, self }\n"
// Như openReady của V758, đọc nhiều lần ngắn. TikTok thỉnh thoảng trả tài liệu 200 rỗng.
// Chỉ tải lại một lần ở bước mở trang, trước khi gõ hoặc gửi.
async function openReady(url, expected) {
  const wait = Number(input.waitMs) || 30000
  for (let attempt = 0; attempt < 2; attempt++) {
    if (signal.aborted) throw new Error('Đã dừng')
    await page.open(url, wait)
    const start = Date.now()
    do {
      if (signal.aborted) throw new Error('Đã dừng')
      const view = await page.evaluate(readPage, sel, expected).catch(() => null)
      if (view && view.state !== 'pending') return view
      if (!attempt && view && view.blank && Date.now() - start > 5000) break
      if (Date.now() - start >= wait) return { state: view && view.chatPage ? 'no_textbox' : 'error_page' }
      await helpers.sleep(500, signal)
    } while (true)
  }
}

// Chỉ mở đường dẫn đã chuẩn hoá. Bài ảnh phải đọc qua /video/ để có dữ liệu nhúng.
const origin = 'https://www.tiktok.com/@'
let result
if (input.kind === 'video') {
  const match = String(input.videoUrl || '').match(/^https:\/\/www\.tiktok\.com\/@([a-z0-9_.]{2,24})\/(?:photo|video)\/(\d{8,25})\/?$/i)
  if (!match) return { state: 'not_found' }
  result = await openReady(origin + match[1] + '/video/' + match[2], { videoId: match[2] })
} else {
  const username = String(input.username || '').replace(/^@/, '').toLowerCase()
  if (input.kind !== 'account' || !/^[a-z0-9_.]{2,24}$/.test(username)) return { state: 'not_found' }
  result = await openReady(origin + username, { username })
}
if (result.state === 'ok') vars.tiktokDmSelfUid = result.self.uid
return result
$ttblock$, '[]'::jsonb, '[]'::jsonb, '{}'::jsonb, true);
INSERT INTO public.auto_blocks (name, description, icon, category, kind, code, config_schema, output_schema, default_config, is_builtin)
VALUES ('[engine] tiktok_dm_open', 'Mở đoạn chat TikTok bằng mã người nhận và kiểm tra ô nhập.', 'MessageSquare', 'tiktok', 'js', $ttblock$// Sinh từ scripts/tiktok-message/blocks/open.block.js và các đoạn dùng chung.
const sel = {}
for (const name of ["tiktok_captcha","TiktokDmChallengeTitle","TiktokDmErrorPage","TiktokDmTextbox","TiktokDmSuspendedNotice","TiktokDmCannotMessageNotice","TiktokDmMediaSendButton"]) sel[name] = await helpers.element(name)
const readPage = "// Chỉ đọc dữ liệu của đúng trang TikTok.\nconst [sel, expected] = __args\nconst all = name => {\n  if (!sel[name]) return []\n  const list = document.evaluate(sel[name], document, null, XPathResult.ORDERED_NODE_SNAPSHOT_TYPE, null)\n  return Array.from({ length: list.snapshotLength }, (_, i) => list.snapshotItem(i))\n}\nconst visible = el => {\n  const style = window.getComputedStyle(el)\n  const rect = el.getBoundingClientRect()\n  return style.display !== 'none' && style.visibility !== 'hidden' && rect.width > 0 && rect.height > 0\n}\nconst shown = name => all(name).filter(visible)\nconst norm = value => String(value || '').normalize('NFC').replace(/\\s+/g, ' ').trim()\nconst uidOf = value => {\n  if (typeof value === 'number' && !Number.isSafeInteger(value)) return ''\n  return /^[1-9]\\d{0,24}$/.test(String(value)) ? String(value) : ''\n}\nif (location.origin !== 'https://www.tiktok.com') return { state: 'error_page' }\nfor (const media of document.querySelectorAll('video, audio')) media.muted = true\nif (shown('tiktok_captcha').length || all('TiktokDmChallengeTitle').length) return { state: 'challenge' }\nif (/^\\/login(?:\\/|$)/.test(location.pathname)) return { state: 'logged_out' }\nif (shown('TiktokDmErrorPage').length) return { state: 'error_page' }\nconst node = document.getElementById('__UNIVERSAL_DATA_FOR_REHYDRATION__')\nlet data\ntry { data = node && JSON.parse(node.textContent).__DEFAULT_SCOPE__ } catch { /* đang tải */ }\nconst context = data && data['webapp.app-context']\nif (!context) return { state: 'pending', blank: document.readyState === 'complete' && !document.body?.childElementCount }\nif (!context.user?.uniqueId) return { state: 'logged_out' }\nconst self = { uid: uidOf(context.user.uid || context.user.id), username: String(context.user.uniqueId).toLowerCase() }\nif (!self.uid) return { state: 'error_page' }\n// Kiểm tra lại cả hai đầu của cuộc trò chuyện ngay cả khi đã gõ xong.\nif (!/^\\/messages\\/?$/.test(location.pathname)) return { state: 'pending' }\nif (expected.selfUid && self.uid !== expected.selfUid) return { state: 'logged_out' }\nconst uid = expected.uid\nconst selected = document.querySelector('[data-e2e=\"dm-new-conversation-item\"][aria-selected=\"true\"]')\nconst conv = selected?.getAttribute('data-conv-id')\nconst rightChat = uid && uid !== self.uid && (conv === '0:1:' + uid + ':' + self.uid || conv === '0:1:' + self.uid + ':' + uid)\nconst pending = { state: 'pending', chatPage: true }\nif (!rightChat && (selected || new URLSearchParams(location.search).get('u') !== uid)) return pending\n\n// Các XPath V782 nhận cả nội dung trong tin nhắn. Không dùng tin cũ hoặc tin khách làm thông báo của TikTok.\nconst notice = name => shown(name).filter(el => !el.closest('[data-e2e=\"dm-new-message-text\"],[data-e2e=\"dm-new-conversation-item\"]'))\nif (notice('TiktokDmSuspendedNotice').length) return { state: 'suspended' }\nif (notice('TiktokDmCannotMessageNotice').length && !expected.confirm) return { state: 'not_allowed' }\nif (!rightChat) return pending\nconst box = shown('TiktokDmTextbox')[0]\nif (!box && !expected.confirm) return pending\nconst buttons = shown('TiktokDmMediaSendButton')\nconst send = buttons.length === 1 ? buttons[0] : null\nconst count = send?.innerText.match(/\\((\\d+)\\)/)\nconst sendMedia = Boolean(send && !send.disabled && send.getAttribute('aria-disabled') !== 'true')\n// Đánh dấu đúng nút của lần chọn tệp này. Không đưa tên hay đường dẫn tệp vào trang.\nconst prepared = Symbol.for('akaAgent.tiktokDm.prepared')\nif (expected.bindMedia && sendMedia && Number(count?.[1]) === expected.bindMedia.count) {\n  send[prepared] = expected.bindMedia.token\n}\n\nconst rows = []\nif (expected.track) {\n  const itemSelector = '[data-e2e=\"dm-new-chat-item\"]'\n  // Chỉ dùng cảnh báo trong chính bong bóng, tuyệt đối không gán toast ngoài trang cho lượt gửi.\n  const owners = name => new Set(notice(name).map(el => el.closest(itemSelector)).filter(Boolean))\n  const blocked = owners('TiktokDmBlockedNotice')\n  const limited = owners('TiktokDmRateLimitedNotice')\n  let pastAnchor = !expected.anchor\n  for (const item of document.querySelectorAll(itemSelector)) {\n    const id = item.querySelector('[id^=\"more-action-icon-msg-\"]')?.id.slice('more-action-icon-msg-'.length)\n    // Giữ thứ tự toàn bộ lịch sử, kể cả tin đến và tin khác nội dung. Không chuyển nội dung tin cũ ra khỏi trang.\n    const row = { id: uidOf(id), match: false }\n    rows.push(row)\n    if (!expected.confirm) continue\n    if (!pastAnchor) {\n      if (row.id === expected.anchor) pastAnchor = true\n      continue\n    }\n    const link = item.querySelector('a[href^=\"/@\"]')\n    const username = link?.getAttribute('href')?.slice(2).split(/[/?#]/)[0]\n    if (!username || username.toLowerCase() !== self.username) continue\n    const text = item.querySelector('[data-e2e=\"dm-new-message-text\"]')\n    if (expected.track === 'text') {\n      // TikTok có thể hiển thị các dòng trong cùng một đoạn và gộp khoảng trắng.\n      row.match = Boolean(text && norm(text.innerText) === norm(expected.text))\n    } else if (!text && !item.querySelector('video, audio')) {\n      // Không nhận ảnh đại diện, biểu tượng hay hình xem trước của bài chia sẻ là ảnh đã gửi.\n      const pictures = Array.from(item.querySelectorAll('img')).filter(pic =>\n        visible(pic) && !pic.closest('a,button,[data-e2e=\"chat-avatar\"],[data-e2e*=\"sticker\"],[data-e2e*=\"emoji\"],[data-e2e*=\"share\"],[data-e2e=\"dm-warning\"]'))\n      row.match = pictures.length === 1\n    }\n    const warning = item.querySelector('[data-e2e=\"dm-warning\"]')\n    row.warn = Boolean(norm(warning?.innerText)) || blocked.has(item) || limited.has(item)\n    if (blocked.has(item) !== limited.has(item)) row.rejection = limited.has(item) ? 'rate_limited' : 'blocked'\n  }\n}\nconst view = {\n  state: 'ready', selfUid: self.uid, nickname: norm(document.querySelector('[data-e2e=\"dm-new-chat-nickname\"]')?.innerText),\n  text: (box?.innerText || '').trim(), focused: box && document.activeElement === box, rows,\n  anchor: rows.length ? rows[rows.length - 1].id || null : '',\n  mediaDialog: buttons.length > 0, mediaCount: count ? Number(count[1]) : null,\n  sendMedia, boundMedia: Boolean(expected.mediaToken && send?.[prepared] === expected.mediaToken)\n}\nreturn view\n"
// Như openReady của V758, đọc nhiều lần ngắn. TikTok thỉnh thoảng trả tài liệu 200 rỗng.
// Chỉ tải lại một lần ở bước mở trang, trước khi gõ hoặc gửi.
async function openReady(url, expected) {
  const wait = Number(input.waitMs) || 30000
  for (let attempt = 0; attempt < 2; attempt++) {
    if (signal.aborted) throw new Error('Đã dừng')
    await page.open(url, wait)
    const start = Date.now()
    do {
      if (signal.aborted) throw new Error('Đã dừng')
      const view = await page.evaluate(readPage, sel, expected).catch(() => null)
      if (view && view.state !== 'pending') return view
      if (!attempt && view && view.blank && Date.now() - start > 5000) break
      if (Date.now() - start >= wait) return { state: view && view.chatPage ? 'no_textbox' : 'error_page' }
      await helpers.sleep(500, signal)
    } while (true)
  }
}

// Không bấm chọn cuộc trò chuyện trong danh sách vì thao tác đó đánh dấu đã xem.
const uid = String(input.uid || '')
vars.tiktokDmUid = null
if (!/^[1-9]\d{0,24}$/.test(uid) || uid === vars.tiktokDmSelfUid) return { state: 'no_textbox' }
const view = await openReady('https://www.tiktok.com/messages?lang=vi-VN&u=' + uid, { uid, selfUid: vars.tiktokDmSelfUid })
if (view.state !== 'ready') return { state: view.state }
// Cả lượt chỉ gửi ảnh cũng phải kiểm nháp trước khi bộ chạy ghi sổ.
if (view.text || view.mediaDialog) return { state: 'no_textbox' }
vars.tiktokDmUid = uid
vars.tiktokDmSelfUid = view.selfUid
return { state: 'ready', nickname: view.nickname }
$ttblock$, '[]'::jsonb, '[]'::jsonb, '{}'::jsonb, true);
INSERT INTO public.auto_blocks (name, description, icon, category, kind, code, config_schema, output_schema, default_config, is_builtin)
VALUES ('[engine] tiktok_dm_type', 'Gõ và kiểm tra tin nhắn TikTok trong ô nhập, chưa gửi.', 'MessageSquare', 'tiktok', 'js', $ttblock$// Sinh từ scripts/tiktok-message/blocks/type.block.js và các đoạn dùng chung.
const sel = {}
for (const name of ["tiktok_captcha","TiktokDmChallengeTitle","TiktokDmErrorPage","TiktokDmTextbox","TiktokDmSuspendedNotice","TiktokDmCannotMessageNotice","TiktokDmMediaSendButton"]) sel[name] = await helpers.element(name)
const readPage = "// Chỉ đọc dữ liệu của đúng trang TikTok.\nconst [sel, expected] = __args\nconst all = name => {\n  if (!sel[name]) return []\n  const list = document.evaluate(sel[name], document, null, XPathResult.ORDERED_NODE_SNAPSHOT_TYPE, null)\n  return Array.from({ length: list.snapshotLength }, (_, i) => list.snapshotItem(i))\n}\nconst visible = el => {\n  const style = window.getComputedStyle(el)\n  const rect = el.getBoundingClientRect()\n  return style.display !== 'none' && style.visibility !== 'hidden' && rect.width > 0 && rect.height > 0\n}\nconst shown = name => all(name).filter(visible)\nconst norm = value => String(value || '').normalize('NFC').replace(/\\s+/g, ' ').trim()\nconst uidOf = value => {\n  if (typeof value === 'number' && !Number.isSafeInteger(value)) return ''\n  return /^[1-9]\\d{0,24}$/.test(String(value)) ? String(value) : ''\n}\nif (location.origin !== 'https://www.tiktok.com') return { state: 'error_page' }\nfor (const media of document.querySelectorAll('video, audio')) media.muted = true\nif (shown('tiktok_captcha').length || all('TiktokDmChallengeTitle').length) return { state: 'challenge' }\nif (/^\\/login(?:\\/|$)/.test(location.pathname)) return { state: 'logged_out' }\nif (shown('TiktokDmErrorPage').length) return { state: 'error_page' }\nconst node = document.getElementById('__UNIVERSAL_DATA_FOR_REHYDRATION__')\nlet data\ntry { data = node && JSON.parse(node.textContent).__DEFAULT_SCOPE__ } catch { /* đang tải */ }\nconst context = data && data['webapp.app-context']\nif (!context) return { state: 'pending', blank: document.readyState === 'complete' && !document.body?.childElementCount }\nif (!context.user?.uniqueId) return { state: 'logged_out' }\nconst self = { uid: uidOf(context.user.uid || context.user.id), username: String(context.user.uniqueId).toLowerCase() }\nif (!self.uid) return { state: 'error_page' }\n// Kiểm tra lại cả hai đầu của cuộc trò chuyện ngay cả khi đã gõ xong.\nif (!/^\\/messages\\/?$/.test(location.pathname)) return { state: 'pending' }\nif (expected.selfUid && self.uid !== expected.selfUid) return { state: 'logged_out' }\nconst uid = expected.uid\nconst selected = document.querySelector('[data-e2e=\"dm-new-conversation-item\"][aria-selected=\"true\"]')\nconst conv = selected?.getAttribute('data-conv-id')\nconst rightChat = uid && uid !== self.uid && (conv === '0:1:' + uid + ':' + self.uid || conv === '0:1:' + self.uid + ':' + uid)\nconst pending = { state: 'pending', chatPage: true }\nif (!rightChat && (selected || new URLSearchParams(location.search).get('u') !== uid)) return pending\n\n// Các XPath V782 nhận cả nội dung trong tin nhắn. Không dùng tin cũ hoặc tin khách làm thông báo của TikTok.\nconst notice = name => shown(name).filter(el => !el.closest('[data-e2e=\"dm-new-message-text\"],[data-e2e=\"dm-new-conversation-item\"]'))\nif (notice('TiktokDmSuspendedNotice').length) return { state: 'suspended' }\nif (notice('TiktokDmCannotMessageNotice').length && !expected.confirm) return { state: 'not_allowed' }\nif (!rightChat) return pending\nconst box = shown('TiktokDmTextbox')[0]\nif (!box && !expected.confirm) return pending\nconst buttons = shown('TiktokDmMediaSendButton')\nconst send = buttons.length === 1 ? buttons[0] : null\nconst count = send?.innerText.match(/\\((\\d+)\\)/)\nconst sendMedia = Boolean(send && !send.disabled && send.getAttribute('aria-disabled') !== 'true')\n// Đánh dấu đúng nút của lần chọn tệp này. Không đưa tên hay đường dẫn tệp vào trang.\nconst prepared = Symbol.for('akaAgent.tiktokDm.prepared')\nif (expected.bindMedia && sendMedia && Number(count?.[1]) === expected.bindMedia.count) {\n  send[prepared] = expected.bindMedia.token\n}\n\nconst rows = []\nif (expected.track) {\n  const itemSelector = '[data-e2e=\"dm-new-chat-item\"]'\n  // Chỉ dùng cảnh báo trong chính bong bóng, tuyệt đối không gán toast ngoài trang cho lượt gửi.\n  const owners = name => new Set(notice(name).map(el => el.closest(itemSelector)).filter(Boolean))\n  const blocked = owners('TiktokDmBlockedNotice')\n  const limited = owners('TiktokDmRateLimitedNotice')\n  let pastAnchor = !expected.anchor\n  for (const item of document.querySelectorAll(itemSelector)) {\n    const id = item.querySelector('[id^=\"more-action-icon-msg-\"]')?.id.slice('more-action-icon-msg-'.length)\n    // Giữ thứ tự toàn bộ lịch sử, kể cả tin đến và tin khác nội dung. Không chuyển nội dung tin cũ ra khỏi trang.\n    const row = { id: uidOf(id), match: false }\n    rows.push(row)\n    if (!expected.confirm) continue\n    if (!pastAnchor) {\n      if (row.id === expected.anchor) pastAnchor = true\n      continue\n    }\n    const link = item.querySelector('a[href^=\"/@\"]')\n    const username = link?.getAttribute('href')?.slice(2).split(/[/?#]/)[0]\n    if (!username || username.toLowerCase() !== self.username) continue\n    const text = item.querySelector('[data-e2e=\"dm-new-message-text\"]')\n    if (expected.track === 'text') {\n      // TikTok có thể hiển thị các dòng trong cùng một đoạn và gộp khoảng trắng.\n      row.match = Boolean(text && norm(text.innerText) === norm(expected.text))\n    } else if (!text && !item.querySelector('video, audio')) {\n      // Không nhận ảnh đại diện, biểu tượng hay hình xem trước của bài chia sẻ là ảnh đã gửi.\n      const pictures = Array.from(item.querySelectorAll('img')).filter(pic =>\n        visible(pic) && !pic.closest('a,button,[data-e2e=\"chat-avatar\"],[data-e2e*=\"sticker\"],[data-e2e*=\"emoji\"],[data-e2e*=\"share\"],[data-e2e=\"dm-warning\"]'))\n      row.match = pictures.length === 1\n    }\n    const warning = item.querySelector('[data-e2e=\"dm-warning\"]')\n    row.warn = Boolean(norm(warning?.innerText)) || blocked.has(item) || limited.has(item)\n    if (blocked.has(item) !== limited.has(item)) row.rejection = limited.has(item) ? 'rate_limited' : 'blocked'\n  }\n}\nconst view = {\n  state: 'ready', selfUid: self.uid, nickname: norm(document.querySelector('[data-e2e=\"dm-new-chat-nickname\"]')?.innerText),\n  text: (box?.innerText || '').trim(), focused: box && document.activeElement === box, rows,\n  anchor: rows.length ? rows[rows.length - 1].id || null : '',\n  mediaDialog: buttons.length > 0, mediaCount: count ? Number(count[1]) : null,\n  sendMedia, boundMedia: Boolean(expected.mediaToken && send?.[prepared] === expected.mediaToken)\n}\nreturn view\n"
// vars chỉ sống trong một lượt data. Thiếu mã đã xác nhận ở bước mở thì không thao tác với trang.
async function readChat(options = {}) {
  if (signal.aborted || !vars.tiktokDmUid || !vars.tiktokDmSelfUid) return null
  const state = await page.evaluate(readPage, sel, { ...options, uid: vars.tiktokDmUid, selfUid: vars.tiktokDmSelfUid })
  if (signal.aborted) return null
  if (!options.confirm && (state.state === 'challenge' || state.state === 'logged_out')) throw new Error('tiktok_dm_' + state.state)
  return state.state === 'ready' ? state : null
}
// Chỉ chuẩn hoá để đối chiếu với cách Draft.js hiển thị. Vẫn gõ nguyên văn tin đã chuẩn bị.
const cleanText = value => value.normalize('NFC').replace(/\s+/g, ' ').trim()
const same = (a, b) => cleanText(a) === cleanText(b)

// Như bot V782, lịch sử có thể đến sau ô nhập vài giây. Chờ trước khi gõ / chọn tệp,
// yêu cầu 1,5 giây cuối giữ nguyên danh sách mã. Dòng cuối thiếu mã thì chưa có mốc đáng tin.
async function settleHistory() {
  const start = Date.now()
  let changed = start
  let prior
  while (!signal.aborted && Date.now() - start < 12000) {
    const view = await readChat({ track: 'history' })
    if (!view || view.text || view.mediaDialog) return false
    const ids = view.rows.map(row => row.id).join(',')
    if (ids !== prior) {
      changed = Date.now()
      prior = ids
    }
    if (view.anchor !== null && Date.now() - start >= 6000 && Date.now() - changed >= 1500) {
      vars.tiktokDmAnchor = view.anchor
      return true
    }
    await helpers.sleep(500, signal)
  }
  return false
}

// Draft.js chỉ nhận gõ từ trình duyệt. Không bấm Enter để xuống dòng và không ghi đè nháp có sẵn.
const text = String(input.text || '').trim()
const failed = { ok: false, typed: '' }
if (!text || vars.tiktokDmTyped || !(await settleHistory())) return failed
await page.focus(sel.TiktokDmTextbox)
await helpers.sleep(200, signal)
const focused = await readChat()
if (!focused?.focused || focused.text || focused.mediaDialog) return failed
await page.insertText(text)
for (let i = 0; i < 6; i++) {
  await helpers.sleep(400, signal)
  const view = await readChat({ track: 'history' })
  if (!view?.focused || view.mediaDialog || view.anchor !== vars.tiktokDmAnchor) return failed
  if (same(view.text, text)) {
    vars.tiktokDmTyped = text
    return { ok: true, typed: text }
  }
}
return failed
$ttblock$, '[]'::jsonb, '[]'::jsonb, '{}'::jsonb, true);
INSERT INTO public.auto_blocks (name, description, icon, category, kind, code, config_schema, output_schema, default_config, is_builtin)
VALUES ('[engine] tiktok_dm_submit', 'Gửi chữ đã gõ và kiểm tra tin mới của mình trên TikTok.', 'Send', 'tiktok', 'js', $ttblock$// Sinh từ scripts/tiktok-message/blocks/submit.block.js và các đoạn dùng chung.
const sel = {}
for (const name of ["tiktok_captcha","TiktokDmChallengeTitle","TiktokDmErrorPage","TiktokDmTextbox","TiktokDmSuspendedNotice","TiktokDmCannotMessageNotice","TiktokDmMediaSendButton","TiktokDmBlockedNotice","TiktokDmRateLimitedNotice"]) sel[name] = await helpers.element(name)
const readPage = "// Chỉ đọc dữ liệu của đúng trang TikTok.\nconst [sel, expected] = __args\nconst all = name => {\n  if (!sel[name]) return []\n  const list = document.evaluate(sel[name], document, null, XPathResult.ORDERED_NODE_SNAPSHOT_TYPE, null)\n  return Array.from({ length: list.snapshotLength }, (_, i) => list.snapshotItem(i))\n}\nconst visible = el => {\n  const style = window.getComputedStyle(el)\n  const rect = el.getBoundingClientRect()\n  return style.display !== 'none' && style.visibility !== 'hidden' && rect.width > 0 && rect.height > 0\n}\nconst shown = name => all(name).filter(visible)\nconst norm = value => String(value || '').normalize('NFC').replace(/\\s+/g, ' ').trim()\nconst uidOf = value => {\n  if (typeof value === 'number' && !Number.isSafeInteger(value)) return ''\n  return /^[1-9]\\d{0,24}$/.test(String(value)) ? String(value) : ''\n}\nif (location.origin !== 'https://www.tiktok.com') return { state: 'error_page' }\nfor (const media of document.querySelectorAll('video, audio')) media.muted = true\nif (shown('tiktok_captcha').length || all('TiktokDmChallengeTitle').length) return { state: 'challenge' }\nif (/^\\/login(?:\\/|$)/.test(location.pathname)) return { state: 'logged_out' }\nif (shown('TiktokDmErrorPage').length) return { state: 'error_page' }\nconst node = document.getElementById('__UNIVERSAL_DATA_FOR_REHYDRATION__')\nlet data\ntry { data = node && JSON.parse(node.textContent).__DEFAULT_SCOPE__ } catch { /* đang tải */ }\nconst context = data && data['webapp.app-context']\nif (!context) return { state: 'pending', blank: document.readyState === 'complete' && !document.body?.childElementCount }\nif (!context.user?.uniqueId) return { state: 'logged_out' }\nconst self = { uid: uidOf(context.user.uid || context.user.id), username: String(context.user.uniqueId).toLowerCase() }\nif (!self.uid) return { state: 'error_page' }\n// Kiểm tra lại cả hai đầu của cuộc trò chuyện ngay cả khi đã gõ xong.\nif (!/^\\/messages\\/?$/.test(location.pathname)) return { state: 'pending' }\nif (expected.selfUid && self.uid !== expected.selfUid) return { state: 'logged_out' }\nconst uid = expected.uid\nconst selected = document.querySelector('[data-e2e=\"dm-new-conversation-item\"][aria-selected=\"true\"]')\nconst conv = selected?.getAttribute('data-conv-id')\nconst rightChat = uid && uid !== self.uid && (conv === '0:1:' + uid + ':' + self.uid || conv === '0:1:' + self.uid + ':' + uid)\nconst pending = { state: 'pending', chatPage: true }\nif (!rightChat && (selected || new URLSearchParams(location.search).get('u') !== uid)) return pending\n\n// Các XPath V782 nhận cả nội dung trong tin nhắn. Không dùng tin cũ hoặc tin khách làm thông báo của TikTok.\nconst notice = name => shown(name).filter(el => !el.closest('[data-e2e=\"dm-new-message-text\"],[data-e2e=\"dm-new-conversation-item\"]'))\nif (notice('TiktokDmSuspendedNotice').length) return { state: 'suspended' }\nif (notice('TiktokDmCannotMessageNotice').length && !expected.confirm) return { state: 'not_allowed' }\nif (!rightChat) return pending\nconst box = shown('TiktokDmTextbox')[0]\nif (!box && !expected.confirm) return pending\nconst buttons = shown('TiktokDmMediaSendButton')\nconst send = buttons.length === 1 ? buttons[0] : null\nconst count = send?.innerText.match(/\\((\\d+)\\)/)\nconst sendMedia = Boolean(send && !send.disabled && send.getAttribute('aria-disabled') !== 'true')\n// Đánh dấu đúng nút của lần chọn tệp này. Không đưa tên hay đường dẫn tệp vào trang.\nconst prepared = Symbol.for('akaAgent.tiktokDm.prepared')\nif (expected.bindMedia && sendMedia && Number(count?.[1]) === expected.bindMedia.count) {\n  send[prepared] = expected.bindMedia.token\n}\n\nconst rows = []\nif (expected.track) {\n  const itemSelector = '[data-e2e=\"dm-new-chat-item\"]'\n  // Chỉ dùng cảnh báo trong chính bong bóng, tuyệt đối không gán toast ngoài trang cho lượt gửi.\n  const owners = name => new Set(notice(name).map(el => el.closest(itemSelector)).filter(Boolean))\n  const blocked = owners('TiktokDmBlockedNotice')\n  const limited = owners('TiktokDmRateLimitedNotice')\n  let pastAnchor = !expected.anchor\n  for (const item of document.querySelectorAll(itemSelector)) {\n    const id = item.querySelector('[id^=\"more-action-icon-msg-\"]')?.id.slice('more-action-icon-msg-'.length)\n    // Giữ thứ tự toàn bộ lịch sử, kể cả tin đến và tin khác nội dung. Không chuyển nội dung tin cũ ra khỏi trang.\n    const row = { id: uidOf(id), match: false }\n    rows.push(row)\n    if (!expected.confirm) continue\n    if (!pastAnchor) {\n      if (row.id === expected.anchor) pastAnchor = true\n      continue\n    }\n    const link = item.querySelector('a[href^=\"/@\"]')\n    const username = link?.getAttribute('href')?.slice(2).split(/[/?#]/)[0]\n    if (!username || username.toLowerCase() !== self.username) continue\n    const text = item.querySelector('[data-e2e=\"dm-new-message-text\"]')\n    if (expected.track === 'text') {\n      // TikTok có thể hiển thị các dòng trong cùng một đoạn và gộp khoảng trắng.\n      row.match = Boolean(text && norm(text.innerText) === norm(expected.text))\n    } else if (!text && !item.querySelector('video, audio')) {\n      // Không nhận ảnh đại diện, biểu tượng hay hình xem trước của bài chia sẻ là ảnh đã gửi.\n      const pictures = Array.from(item.querySelectorAll('img')).filter(pic =>\n        visible(pic) && !pic.closest('a,button,[data-e2e=\"chat-avatar\"],[data-e2e*=\"sticker\"],[data-e2e*=\"emoji\"],[data-e2e*=\"share\"],[data-e2e=\"dm-warning\"]'))\n      row.match = pictures.length === 1\n    }\n    const warning = item.querySelector('[data-e2e=\"dm-warning\"]')\n    row.warn = Boolean(norm(warning?.innerText)) || blocked.has(item) || limited.has(item)\n    if (blocked.has(item) !== limited.has(item)) row.rejection = limited.has(item) ? 'rate_limited' : 'blocked'\n  }\n}\nconst view = {\n  state: 'ready', selfUid: self.uid, nickname: norm(document.querySelector('[data-e2e=\"dm-new-chat-nickname\"]')?.innerText),\n  text: (box?.innerText || '').trim(), focused: box && document.activeElement === box, rows,\n  anchor: rows.length ? rows[rows.length - 1].id || null : '',\n  mediaDialog: buttons.length > 0, mediaCount: count ? Number(count[1]) : null,\n  sendMedia, boundMedia: Boolean(expected.mediaToken && send?.[prepared] === expected.mediaToken)\n}\nreturn view\n"
// vars chỉ sống trong một lượt data. Thiếu mã đã xác nhận ở bước mở thì không thao tác với trang.
async function readChat(options = {}) {
  if (signal.aborted || !vars.tiktokDmUid || !vars.tiktokDmSelfUid) return null
  const state = await page.evaluate(readPage, sel, { ...options, uid: vars.tiktokDmUid, selfUid: vars.tiktokDmSelfUid })
  if (signal.aborted) return null
  if (!options.confirm && (state.state === 'challenge' || state.state === 'logged_out')) throw new Error('tiktok_dm_' + state.state)
  return state.state === 'ready' ? state : null
}
// Chỉ chuẩn hoá để đối chiếu với cách Draft.js hiển thị. Vẫn gõ nguyên văn tin đã chuẩn bị.
const cleanText = value => value.normalize('NFC').replace(/\s+/g, ' ').trim()
const same = (a, b) => cleanText(a) === cleanText(b)

// Như bot V782, lịch sử có thể đến sau ô nhập vài giây. Chờ trước khi gõ / chọn tệp,
// yêu cầu 1,5 giây cuối giữ nguyên danh sách mã. Dòng cuối thiếu mã thì chưa có mốc đáng tin.
async function settleHistory() {
  const start = Date.now()
  let changed = start
  let prior
  while (!signal.aborted && Date.now() - start < 12000) {
    const view = await readChat({ track: 'history' })
    if (!view || view.text || view.mediaDialog) return false
    const ids = view.rows.map(row => row.id).join(',')
    if (ids !== prior) {
      changed = Date.now()
      prior = ids
    }
    if (view.anchor !== null && Date.now() - start >= 6000 && Date.now() - changed >= 1500) {
      vars.tiktokDmAnchor = view.anchor
      return true
    }
    await helpers.sleep(500, signal)
  }
  return false
}

// Sau cú bấm chỉ đọc. Cần đúng số bong bóng của mình sau mốc cuối, đúng nội dung, không có tin xen vào.
// Tin có sẵn mã tải muộn có thể là lịch sử. Phải thấy cả pha đang gửi, trừ khi nhận được mã ngay
// lần đọc đầu sau cú bấm, đã có mốc từ trước và ô nhập / hộp ảnh đã được dọn.
async function confirmDelivery(before, options, count, waitMs) {
  const seen = new Set(before.rows.map(row => row.id).filter(Boolean))
  const start = Date.now()
  let pending = false
  let first = true
  let direct = false
  let sawId = false
  let sent = 0
  let receipt = ''
  let rejection = ''
  let rejectedAt = 0
  const unknown = () => ({ status: 'unknown', sent })
  while (Date.now() - start < waitMs && !signal.aborted) {
    // Đọc sớm để bắt bong bóng chưa có mã máy chủ, sau đó giãn nhịp.
    await helpers.sleep(!receipt && Date.now() - start < 1000 ? 80 : 700, signal)
    const view = await readChat({ ...options, confirm: true, anchor: before.anchor }).catch(() => null)
    if (!view || signal.aborted) return unknown()
    if (options.track === 'text' && view.mediaDialog) return unknown()
    // TikTok có thể dựng lại cả danh sách khi nhận mã. Đối chiếu theo mốc và thứ tự tin.
    const boundary = before.anchor ? view.rows.findIndex(row => row.id === before.anchor) : -1
    if (before.anchor && boundary < 0) return unknown()
    const tail = view.rows.slice(boundary + 1)
    if (tail.length > count || tail.some(row => !row.match || seen.has(row.id))) return unknown()
    const cleared = options.track === 'text' ? view.text === '' : !view.mediaDialog
    if (first) {
      direct = Boolean(before.anchor && cleared && tail.length === count && tail.every(row => row.id && !row.warn))
      first = false
    }
    // Kể cả lô chưa hiện đủ, không được quên ảnh đã có mã khi giao diện dựng lại.
    if (tail.some(row => row.id)) sawId = true
    if (tail.length !== count) {
      if (pending || receipt || rejection) return unknown()
      continue
    }
    const confirmed = tail.filter(row => row.id && !row.warn)
    const ids = new Set(confirmed.map(row => row.id))
    if (ids.size !== confirmed.length) return unknown()
    if (pending || direct) sent = ids.size
    if (tail.every(row => !row.id && !row.warn)) {
      if (sawId || rejection) return unknown()
      pending = true
      continue
    }
    // Khoá và trả lại hàng đợi chỉ an toàn nếu chính các bong bóng đang gửi vừa bị từ chối.
    // Một mã máy chủ, cảnh báo trái nhau hoặc chỉ một phần bị từ chối đều không cho phép thử lại.
    if (tail.some(row => row.warn)) {
      const cause = tail[0].rejection
      if (!pending || sawId || !cause || (rejection && rejection !== cause) ||
          tail.some(row => row.id || row.rejection !== cause)) return unknown()
      if (!rejection) rejectedAt = Date.now()
      rejection = cause
      continue
    }
    if (rejection) return unknown()
    if (!pending && !direct) return unknown()
    if (ids.size !== count || !cleared) {
      receipt = ''
      continue
    }
    // Hai lần đọc liên tiếp cùng tập mã. Không cộng dồn ảnh từ các lần dựng lại khung chat.
    // TikTok không xếp các bong bóng ảnh theo mã tin và có thể đổi chỗ chúng (đo trên trang thật 16/12/2026), nên không xét thứ tự.
    const key = [...ids].sort().join(',')
    if (receipt) {
      if (receipt !== key) return unknown()
      vars.tiktokDmAnchor = view.anchor
      return { status: 'sent', sent: count }
    }
    receipt = key
  }
  // Đợi hết thời gian xác nhận, phòng trường hợp cảnh báo biến mất và TikTok mới trả mã tin.
  if (!signal.aborted && rejection && Date.now() - rejectedAt >= 1400) return { status: rejection, sent: 0 }
  return unknown()
}

// Bộ chạy đã ghi dấu và ghi sổ. Xác minh lại ô nhập ngay trước Enter.
const text = String(input.text || '').trim()
const options = { track: 'text', text }
const unknown = { status: 'unknown' }
if (!text || signal.aborted || vars.tiktokDmTyped !== text || vars.tiktokDmTextStarted || vars.tiktokDmMedia) return unknown
const ready = view => view && !view.mediaDialog && same(view.text, text) && view.anchor === vars.tiktokDmAnchor
if (!ready(await readChat(options))) return unknown
await page.focus(sel.TiktokDmTextbox)
const before = await readChat(options)
if (!before?.focused || !ready(before) || signal.aborted) return unknown
vars.tiktokDmTextStarted = true
try {
  await page.sendKey('Enter')
  const result = await confirmDelivery(before, options, 1, 20000)
  vars.tiktokDmTextSent = result.status === 'sent'
  return { status: result.status }
} catch { return unknown }
$ttblock$, '[]'::jsonb, '[]'::jsonb, '{}'::jsonb, true);
INSERT INTO public.auto_blocks (name, description, icon, category, kind, code, config_schema, output_schema, default_config, is_builtin)
VALUES ('[engine] tiktok_dm_images', 'Chọn ảnh, gửi và kiểm tra tin ảnh trong đoạn chat TikTok.', 'Image', 'tiktok', 'js', $ttblock$// Sinh từ scripts/tiktok-message/blocks/images.block.js và các đoạn dùng chung.
const sel = {}
for (const name of ["tiktok_captcha","TiktokDmChallengeTitle","TiktokDmErrorPage","TiktokDmTextbox","TiktokDmSuspendedNotice","TiktokDmCannotMessageNotice","TiktokDmMediaSendButton","TiktokDmBlockedNotice","TiktokDmRateLimitedNotice","TiktokDmMediaButton"]) sel[name] = await helpers.element(name)
const readPage = "// Chỉ đọc dữ liệu của đúng trang TikTok.\nconst [sel, expected] = __args\nconst all = name => {\n  if (!sel[name]) return []\n  const list = document.evaluate(sel[name], document, null, XPathResult.ORDERED_NODE_SNAPSHOT_TYPE, null)\n  return Array.from({ length: list.snapshotLength }, (_, i) => list.snapshotItem(i))\n}\nconst visible = el => {\n  const style = window.getComputedStyle(el)\n  const rect = el.getBoundingClientRect()\n  return style.display !== 'none' && style.visibility !== 'hidden' && rect.width > 0 && rect.height > 0\n}\nconst shown = name => all(name).filter(visible)\nconst norm = value => String(value || '').normalize('NFC').replace(/\\s+/g, ' ').trim()\nconst uidOf = value => {\n  if (typeof value === 'number' && !Number.isSafeInteger(value)) return ''\n  return /^[1-9]\\d{0,24}$/.test(String(value)) ? String(value) : ''\n}\nif (location.origin !== 'https://www.tiktok.com') return { state: 'error_page' }\nfor (const media of document.querySelectorAll('video, audio')) media.muted = true\nif (shown('tiktok_captcha').length || all('TiktokDmChallengeTitle').length) return { state: 'challenge' }\nif (/^\\/login(?:\\/|$)/.test(location.pathname)) return { state: 'logged_out' }\nif (shown('TiktokDmErrorPage').length) return { state: 'error_page' }\nconst node = document.getElementById('__UNIVERSAL_DATA_FOR_REHYDRATION__')\nlet data\ntry { data = node && JSON.parse(node.textContent).__DEFAULT_SCOPE__ } catch { /* đang tải */ }\nconst context = data && data['webapp.app-context']\nif (!context) return { state: 'pending', blank: document.readyState === 'complete' && !document.body?.childElementCount }\nif (!context.user?.uniqueId) return { state: 'logged_out' }\nconst self = { uid: uidOf(context.user.uid || context.user.id), username: String(context.user.uniqueId).toLowerCase() }\nif (!self.uid) return { state: 'error_page' }\n// Kiểm tra lại cả hai đầu của cuộc trò chuyện ngay cả khi đã gõ xong.\nif (!/^\\/messages\\/?$/.test(location.pathname)) return { state: 'pending' }\nif (expected.selfUid && self.uid !== expected.selfUid) return { state: 'logged_out' }\nconst uid = expected.uid\nconst selected = document.querySelector('[data-e2e=\"dm-new-conversation-item\"][aria-selected=\"true\"]')\nconst conv = selected?.getAttribute('data-conv-id')\nconst rightChat = uid && uid !== self.uid && (conv === '0:1:' + uid + ':' + self.uid || conv === '0:1:' + self.uid + ':' + uid)\nconst pending = { state: 'pending', chatPage: true }\nif (!rightChat && (selected || new URLSearchParams(location.search).get('u') !== uid)) return pending\n\n// Các XPath V782 nhận cả nội dung trong tin nhắn. Không dùng tin cũ hoặc tin khách làm thông báo của TikTok.\nconst notice = name => shown(name).filter(el => !el.closest('[data-e2e=\"dm-new-message-text\"],[data-e2e=\"dm-new-conversation-item\"]'))\nif (notice('TiktokDmSuspendedNotice').length) return { state: 'suspended' }\nif (notice('TiktokDmCannotMessageNotice').length && !expected.confirm) return { state: 'not_allowed' }\nif (!rightChat) return pending\nconst box = shown('TiktokDmTextbox')[0]\nif (!box && !expected.confirm) return pending\nconst buttons = shown('TiktokDmMediaSendButton')\nconst send = buttons.length === 1 ? buttons[0] : null\nconst count = send?.innerText.match(/\\((\\d+)\\)/)\nconst sendMedia = Boolean(send && !send.disabled && send.getAttribute('aria-disabled') !== 'true')\n// Đánh dấu đúng nút của lần chọn tệp này. Không đưa tên hay đường dẫn tệp vào trang.\nconst prepared = Symbol.for('akaAgent.tiktokDm.prepared')\nif (expected.bindMedia && sendMedia && Number(count?.[1]) === expected.bindMedia.count) {\n  send[prepared] = expected.bindMedia.token\n}\n\nconst rows = []\nif (expected.track) {\n  const itemSelector = '[data-e2e=\"dm-new-chat-item\"]'\n  // Chỉ dùng cảnh báo trong chính bong bóng, tuyệt đối không gán toast ngoài trang cho lượt gửi.\n  const owners = name => new Set(notice(name).map(el => el.closest(itemSelector)).filter(Boolean))\n  const blocked = owners('TiktokDmBlockedNotice')\n  const limited = owners('TiktokDmRateLimitedNotice')\n  let pastAnchor = !expected.anchor\n  for (const item of document.querySelectorAll(itemSelector)) {\n    const id = item.querySelector('[id^=\"more-action-icon-msg-\"]')?.id.slice('more-action-icon-msg-'.length)\n    // Giữ thứ tự toàn bộ lịch sử, kể cả tin đến và tin khác nội dung. Không chuyển nội dung tin cũ ra khỏi trang.\n    const row = { id: uidOf(id), match: false }\n    rows.push(row)\n    if (!expected.confirm) continue\n    if (!pastAnchor) {\n      if (row.id === expected.anchor) pastAnchor = true\n      continue\n    }\n    const link = item.querySelector('a[href^=\"/@\"]')\n    const username = link?.getAttribute('href')?.slice(2).split(/[/?#]/)[0]\n    if (!username || username.toLowerCase() !== self.username) continue\n    const text = item.querySelector('[data-e2e=\"dm-new-message-text\"]')\n    if (expected.track === 'text') {\n      // TikTok có thể hiển thị các dòng trong cùng một đoạn và gộp khoảng trắng.\n      row.match = Boolean(text && norm(text.innerText) === norm(expected.text))\n    } else if (!text && !item.querySelector('video, audio')) {\n      // Không nhận ảnh đại diện, biểu tượng hay hình xem trước của bài chia sẻ là ảnh đã gửi.\n      const pictures = Array.from(item.querySelectorAll('img')).filter(pic =>\n        visible(pic) && !pic.closest('a,button,[data-e2e=\"chat-avatar\"],[data-e2e*=\"sticker\"],[data-e2e*=\"emoji\"],[data-e2e*=\"share\"],[data-e2e=\"dm-warning\"]'))\n      row.match = pictures.length === 1\n    }\n    const warning = item.querySelector('[data-e2e=\"dm-warning\"]')\n    row.warn = Boolean(norm(warning?.innerText)) || blocked.has(item) || limited.has(item)\n    if (blocked.has(item) !== limited.has(item)) row.rejection = limited.has(item) ? 'rate_limited' : 'blocked'\n  }\n}\nconst view = {\n  state: 'ready', selfUid: self.uid, nickname: norm(document.querySelector('[data-e2e=\"dm-new-chat-nickname\"]')?.innerText),\n  text: (box?.innerText || '').trim(), focused: box && document.activeElement === box, rows,\n  anchor: rows.length ? rows[rows.length - 1].id || null : '',\n  mediaDialog: buttons.length > 0, mediaCount: count ? Number(count[1]) : null,\n  sendMedia, boundMedia: Boolean(expected.mediaToken && send?.[prepared] === expected.mediaToken)\n}\n// Chỉ ghép vào block gửi ảnh. Giữ thứ tự sự kiện của PageController.click trên chính nút đã kiểm.\nif (expected.sendFiles) {\n  if (!view.boundMedia || !view.sendMedia || view.text || view.mediaCount !== expected.sendFiles ||\n      view.anchor !== expected.anchor) return view\n  send.scrollIntoView({ block: 'center', inline: 'center' })\n  const mouse = { bubbles: true, cancelable: true, view: window }\n  const pointer = { ...mouse, pointerId: 1, pointerType: 'mouse' }\n  send.dispatchEvent(new PointerEvent('pointerdown', pointer))\n  send.dispatchEvent(new MouseEvent('mousedown', mouse))\n  send.dispatchEvent(new PointerEvent('pointerup', pointer))\n  send.dispatchEvent(new MouseEvent('mouseup', mouse))\n  if (!send.isConnected || send.disabled || send.getAttribute('aria-disabled') === 'true' ||\n    Number(send.innerText.match(/\\((\\d+)\\)/)?.[1]) !== expected.sendFiles ||\n    !selected.isConnected || selected.getAttribute('aria-selected') !== 'true'\n    || selected.getAttribute('data-conv-id') !== conv) return view\n  send.click()\n  view.clicked = true\n}\nreturn view\n"
// vars chỉ sống trong một lượt data. Thiếu mã đã xác nhận ở bước mở thì không thao tác với trang.
async function readChat(options = {}) {
  if (signal.aborted || !vars.tiktokDmUid || !vars.tiktokDmSelfUid) return null
  const state = await page.evaluate(readPage, sel, { ...options, uid: vars.tiktokDmUid, selfUid: vars.tiktokDmSelfUid })
  if (signal.aborted) return null
  if (!options.confirm && (state.state === 'challenge' || state.state === 'logged_out')) throw new Error('tiktok_dm_' + state.state)
  return state.state === 'ready' ? state : null
}
// Chỉ chuẩn hoá để đối chiếu với cách Draft.js hiển thị. Vẫn gõ nguyên văn tin đã chuẩn bị.
const cleanText = value => value.normalize('NFC').replace(/\s+/g, ' ').trim()
const same = (a, b) => cleanText(a) === cleanText(b)

// Như bot V782, lịch sử có thể đến sau ô nhập vài giây. Chờ trước khi gõ / chọn tệp,
// yêu cầu 1,5 giây cuối giữ nguyên danh sách mã. Dòng cuối thiếu mã thì chưa có mốc đáng tin.
async function settleHistory() {
  const start = Date.now()
  let changed = start
  let prior
  while (!signal.aborted && Date.now() - start < 12000) {
    const view = await readChat({ track: 'history' })
    if (!view || view.text || view.mediaDialog) return false
    const ids = view.rows.map(row => row.id).join(',')
    if (ids !== prior) {
      changed = Date.now()
      prior = ids
    }
    if (view.anchor !== null && Date.now() - start >= 6000 && Date.now() - changed >= 1500) {
      vars.tiktokDmAnchor = view.anchor
      return true
    }
    await helpers.sleep(500, signal)
  }
  return false
}

// Sau cú bấm chỉ đọc. Cần đúng số bong bóng của mình sau mốc cuối, đúng nội dung, không có tin xen vào.
// Tin có sẵn mã tải muộn có thể là lịch sử. Phải thấy cả pha đang gửi, trừ khi nhận được mã ngay
// lần đọc đầu sau cú bấm, đã có mốc từ trước và ô nhập / hộp ảnh đã được dọn.
async function confirmDelivery(before, options, count, waitMs) {
  const seen = new Set(before.rows.map(row => row.id).filter(Boolean))
  const start = Date.now()
  let pending = false
  let first = true
  let direct = false
  let sawId = false
  let sent = 0
  let receipt = ''
  let rejection = ''
  let rejectedAt = 0
  const unknown = () => ({ status: 'unknown', sent })
  while (Date.now() - start < waitMs && !signal.aborted) {
    // Đọc sớm để bắt bong bóng chưa có mã máy chủ, sau đó giãn nhịp.
    await helpers.sleep(!receipt && Date.now() - start < 1000 ? 80 : 700, signal)
    const view = await readChat({ ...options, confirm: true, anchor: before.anchor }).catch(() => null)
    if (!view || signal.aborted) return unknown()
    if (options.track === 'text' && view.mediaDialog) return unknown()
    // TikTok có thể dựng lại cả danh sách khi nhận mã. Đối chiếu theo mốc và thứ tự tin.
    const boundary = before.anchor ? view.rows.findIndex(row => row.id === before.anchor) : -1
    if (before.anchor && boundary < 0) return unknown()
    const tail = view.rows.slice(boundary + 1)
    if (tail.length > count || tail.some(row => !row.match || seen.has(row.id))) return unknown()
    const cleared = options.track === 'text' ? view.text === '' : !view.mediaDialog
    if (first) {
      direct = Boolean(before.anchor && cleared && tail.length === count && tail.every(row => row.id && !row.warn))
      first = false
    }
    // Kể cả lô chưa hiện đủ, không được quên ảnh đã có mã khi giao diện dựng lại.
    if (tail.some(row => row.id)) sawId = true
    if (tail.length !== count) {
      if (pending || receipt || rejection) return unknown()
      continue
    }
    const confirmed = tail.filter(row => row.id && !row.warn)
    const ids = new Set(confirmed.map(row => row.id))
    if (ids.size !== confirmed.length) return unknown()
    if (pending || direct) sent = ids.size
    if (tail.every(row => !row.id && !row.warn)) {
      if (sawId || rejection) return unknown()
      pending = true
      continue
    }
    // Khoá và trả lại hàng đợi chỉ an toàn nếu chính các bong bóng đang gửi vừa bị từ chối.
    // Một mã máy chủ, cảnh báo trái nhau hoặc chỉ một phần bị từ chối đều không cho phép thử lại.
    if (tail.some(row => row.warn)) {
      const cause = tail[0].rejection
      if (!pending || sawId || !cause || (rejection && rejection !== cause) ||
          tail.some(row => row.id || row.rejection !== cause)) return unknown()
      if (!rejection) rejectedAt = Date.now()
      rejection = cause
      continue
    }
    if (rejection) return unknown()
    if (!pending && !direct) return unknown()
    if (ids.size !== count || !cleared) {
      receipt = ''
      continue
    }
    // Hai lần đọc liên tiếp cùng tập mã. Không cộng dồn ảnh từ các lần dựng lại khung chat.
    // TikTok không xếp các bong bóng ảnh theo mã tin và có thể đổi chỗ chúng (đo trên trang thật 16/12/2026), nên không xét thứ tự.
    const key = [...ids].sort().join(',')
    if (receipt) {
      if (receipt !== key) return unknown()
      vars.tiktokDmAnchor = view.anchor
      return { status: 'sent', sent: count }
    }
    receipt = key
  }
  // Đợi hết thời gian xác nhận, phòng trường hợp cảnh báo biến mất và TikTok mới trả mã tin.
  if (!signal.aborted && rejection && Date.now() - rejectedAt >= 1400) return { status: rejection, sent: 0 }
  return unknown()
}

// Hai pha dùng chung vars của một data. Không đưa files vào pha chuẩn bị vì block cũ sẽ gửi ngay.
const preparing = input.phase === 'prepare'
const files = preparing ? input.prepareFiles : input.files
const failed = { status: 'failed', sent: 0 }
const unknown = { status: 'unknown', sent: 0 }
if (!Array.isArray(files) || !files.length || files.length > 9 || files.some(f => typeof f !== 'string' || !f.trim())) return failed
if (preparing) {
  const text = String(input.text || '').trim()
  if (vars.tiktokDmMedia || vars.tiktokDmImagesStarted || text !== (vars.tiktokDmTyped || '')) return failed
  // Có chữ thì mốc mới là biên nhận chữ. Chỉ ảnh thì lấy mốc lịch sử trước khi ghi sổ.
  if (text) {
    if (!vars.tiktokDmTextSent || !vars.tiktokDmAnchor) return failed
  } else if (!(await settleHistory())) return failed
  const valid = view => view && !view.text && view.anchor === vars.tiktokDmAnchor
  const initial = await readChat({ track: 'history' })
  if (!valid(initial) || initial.mediaDialog) return failed
  // PageController.chooseFiles dùng chuột thật qua CDP và DOM.setFileInputFiles.
  const chosen = await page.chooseFiles(sel.TiktokDmMediaButton, files).catch(() => null)
  if (chosen?.fileCount !== files.length || signal.aborted) return failed
  const token = String(Date.now()) + '-' + Math.random()
  const start = Date.now()
  while (Date.now() - start < 10000 && !signal.aborted) {
    const dialog = await readChat({ track: 'history', mediaToken: token, bindMedia: { token, count: files.length } })
    if (!valid(dialog)) return failed
    if (dialog.boundMedia) {
      await helpers.sleep(300, signal)
      const ready = await readChat({ track: 'history', mediaToken: token })
      if (!valid(ready) || !ready.boundMedia || !ready.sendMedia || ready.mediaCount !== files.length) return failed
      vars.tiktokDmMedia = { token, files: [...files], text, uid: vars.tiktokDmUid, selfUid: vars.tiktokDmSelfUid }
      return { status: 'ready', sent: 0 }
    }
    await helpers.sleep(500, signal)
  }
  return failed
}

const media = vars.tiktokDmMedia
if (input.phase !== 'send' || !media || media.uid !== vars.tiktokDmUid || media.selfUid !== vars.tiktokDmSelfUid ||
    media.files.length !== files.length || files.some((file, i) => file !== media.files[i]) ||
    (media.text && !vars.tiktokDmTextSent) || signal.aborted) return failed
const options = { track: 'image', mediaToken: media.token }
// Tiêu thụ quyền bấm ngay trước evaluate. Mất phản hồi cũng không thực hiện lại.
vars.tiktokDmMedia = null
vars.tiktokDmImagesStarted = true
let result
try {
  const before = await page.evaluate(readPage, sel, {
    ...options, uid: media.uid, selfUid: media.selfUid, sendFiles: files.length, anchor: vars.tiktokDmAnchor
  })
  if (!before?.clicked) return unknown
  result = await confirmDelivery(before, options, files.length, 45000 + files.length * 5000)
} catch { return unknown }
if (result.status === 'blocked' || result.status === 'rate_limited') throw new Error('tiktok_dm_' + result.status)
return result
$ttblock$, '[]'::jsonb, '[]'::jsonb, '{}'::jsonb, true);
INSERT INTO public.auto_elements (name, xpath, description, category, is_builtin) VALUES
  ('TiktokDmChallengeTitle', '//title[contains(translate(., ''ABCDEFGHIJKLMNOPQRSTUVWXYZ'', ''abcdefghijklmnopqrstuvwxyz''), ''captcha'') or contains(., ''Xác minh để tiếp tục'') or contains(., ''Verify to continue'')]', 'TikTok - Nhắn tin, tiêu đề trang yêu cầu xác minh', 'tiktok', true),
  ('TiktokDmErrorPage', '//button[normalize-space(.)=''Thử lại'' or normalize-space(.)=''Làm mới'' or normalize-space(.)=''Try again'' or normalize-space(.)=''Refresh''][ancestor::body[contains(., ''Something went wrong'') or contains(., ''Đã xảy ra lỗi'') or contains(., ''Có lỗi xảy ra'')]]', 'TikTok - Nhắn tin, trang lỗi có nút thử lại', 'tiktok', true),
  ('TiktokDmRateLimitedNotice', '//*[@data-e2e=''dm-warning'' or @role=''alert'' or @role=''status'' or @data-e2e=''toast-message''][contains(., ''gửi tin nhắn quá nhanh'') or contains(., ''gửi quá nhiều tin nhắn'') or contains(., ''giới hạn gửi tin nhắn'') or contains(., ''sending messages too fast'') or contains(., ''sending messages too quickly'') or contains(., ''sent too many messages'')]', 'TikTok - Nhắn tin, cảnh báo gửi quá nhanh hoặc đã đạt giới hạn gửi tin (chờ xác nhận câu thực tế)', 'tiktok', true);

INSERT INTO public.auto_error (error_type, error_name, error_desc, error_code, noti_running_process, noti_campaign,
  public_code, customer_title, customer_help, detail_status, counts_toward_limit, counts_toward_bad_target, error_class) VALUES
  ('engine', 'Người này không nhận tin nhắn từ tài khoản của bạn', 'V800: Người này không nhận tin nhắn từ tài khoản của bạn', 'err_tiktok_message_not_allowed', 'Người này không nhận tin nhắn từ tài khoản của bạn', 'Người này không nhận tin nhắn từ tài khoản của bạn', 'TT15', 'Người này không nhận tin nhắn từ tài khoản của bạn', NULL,
    'thất bại', false, false, 'target_permanent'),
  ('engine', 'Tài khoản người nhận đã bị đình chỉ', 'V800: Tài khoản người nhận đã bị đình chỉ', 'err_tiktok_message_recipient_suspended', 'Tài khoản người nhận đã bị đình chỉ', 'Tài khoản người nhận đã bị đình chỉ', 'TT16', 'Tài khoản người nhận đã bị đình chỉ', NULL,
    'không tồn tại', false, false, 'target_permanent'),
  ('engine', 'TikTok chặn tin nhắn này vì nội dung', 'V800: TikTok chặn tin nhắn này vì nội dung', 'err_tiktok_message_blocked', 'TikTok chặn tin nhắn này vì nội dung', 'TikTok chặn tin nhắn này vì nội dung', 'TT17', 'TikTok chặn tin nhắn này vì nội dung', NULL,
    'thất bại', false, false, 'content_config'),
  ('engine', 'Chưa xác nhận được tin đã gửi', 'V800: Chưa xác nhận được tin đã gửi', 'err_tiktok_message_unknown', 'Chưa xác nhận được tin đã gửi', 'Chưa xác nhận được tin đã gửi', 'TT18', 'Chưa xác nhận được tin đã gửi', NULL,
    'thất bại', false, false, 'unknown_delivery'),
  ('engine', 'Không mở được khung tin nhắn với người này', 'V800: Không mở được khung tin nhắn với người này', 'err_tiktok_message_box_not_found', 'Không mở được khung tin nhắn với người này', 'Không mở được khung tin nhắn với người này', 'TT19', 'Không mở được khung tin nhắn với người này', NULL,
    'thất bại', false, false, 'ui_changed'),
  ('engine', 'TikTok đang giới hạn gửi tin nhắn của tài khoản', 'V800: TikTok đang giới hạn gửi tin nhắn của tài khoản', 'err_tiktok_message_rate_limited', 'TikTok đang giới hạn gửi tin nhắn của tài khoản', 'TikTok đang giới hạn gửi tin nhắn của tài khoản', 'TT20', 'TikTok đang giới hạn gửi tin nhắn của tài khoản', NULL,
    NULL, false, false, 'account_restricted'),
  ('engine', 'Đã gửi chữ, chưa gửi được ảnh', 'V800: Đã gửi chữ, chưa gửi được ảnh', 'err_tiktok_message_partial', 'Đã gửi chữ, chưa gửi được ảnh', 'Đã gửi chữ, chưa gửi được ảnh', 'TT21', 'Đã gửi chữ, chưa gửi được ảnh', NULL,
    'thất bại', false, false, 'target_temporary'),
  ('engine', 'Đã gửi chữ, chưa gửi được ảnh', 'V800: Đã gửi chữ, chưa gửi được ảnh', 'err_tiktok_message_partial_rate_limited', 'Đã gửi chữ, chưa gửi được ảnh', 'Đã gửi chữ, chưa gửi được ảnh', 'TT21', 'Đã gửi chữ, chưa gửi được ảnh', NULL,
    'thất bại', false, false, 'target_temporary'),
  ('engine', 'Đây là chính tài khoản đang gửi.', 'V800: Đây là chính tài khoản đang gửi.', 'err_tiktok_message_self', 'Đây là chính tài khoản đang gửi.', 'Đây là chính tài khoản đang gửi.', NULL, 'Đây là chính tài khoản đang gửi.', NULL,
    NULL, false, false, 'already_done'),
  ('engine', 'Đã nhắn người này trong chiến dịch.', 'V800: Đã nhắn người này trong chiến dịch.', 'err_tiktok_message_duplicate', 'Đã nhắn người này trong chiến dịch.', 'Đã nhắn người này trong chiến dịch.', NULL, 'Đã nhắn người này trong chiến dịch.', NULL,
    NULL, false, false, 'already_done');

INSERT INTO public.auto_outcome_policies (error_code, detail_status_id, detail_mode, log_template, campaign_note_template, quota_effect,
  target_streak_effect, streak_threshold, target_effect, remaining_steps, lock_action_codes, lock_mode, lock_minutes, run_effect,
  pace_mode, campaign_effect, account_effect, login_effect, description, source) VALUES
  ('err_tiktok_message_not_allowed', (SELECT id FROM public.auto_status WHERE code = 'campaign_detail_failed' AND component_type = 'campaign_detail' ORDER BY id LIMIT 1), 'write', 'Người này không nhận tin nhắn từ tài khoản của bạn', 'Người này không nhận tin nhắn từ tài khoản của bạn (TT15).',
    'no_count', 'ignore', NULL, 'complete', 'skip',
    '{}'::text[], 'fixed_minutes', NULL, 'continue',
    'none', 'none', 'none', 'none', '[V800] Người này không nhận tin nhắn từ tài khoản của bạn', 'v800'),
  ('err_tiktok_message_recipient_suspended', (SELECT id FROM public.auto_status WHERE code = 'campaign_detail_not_found' AND component_type = 'campaign_detail' ORDER BY id LIMIT 1), 'write', 'Tài khoản người nhận đã bị đình chỉ', 'Tài khoản người nhận đã bị đình chỉ (TT16).',
    'no_count', 'ignore', NULL, 'complete', 'skip',
    '{}'::text[], 'fixed_minutes', NULL, 'continue',
    'none', 'none', 'none', 'none', '[V800] Tài khoản người nhận đã bị đình chỉ', 'v800'),
  ('err_tiktok_message_blocked', (SELECT id FROM public.auto_status WHERE code = 'campaign_detail_failed' AND component_type = 'campaign_detail' ORDER BY id LIMIT 1), 'write', 'TikTok chặn tin nhắn này vì nội dung', 'TikTok chặn tin nhắn này vì nội dung (TT17).',
    'count', 'increment', 4, 'complete', 'skip',
    '{}'::text[], 'fixed_minutes', NULL, 'continue',
    'full', 'pause', 'none', 'none', '[V800] TikTok chặn tin nhắn này vì nội dung', 'v800'),
  ('err_tiktok_message_unknown', (SELECT id FROM public.auto_status WHERE code = 'campaign_detail_failed' AND component_type = 'campaign_detail' ORDER BY id LIMIT 1), 'write', 'Chưa xác nhận được tin đã gửi', 'Chưa xác nhận được tin đã gửi (TT18).',
    'count', 'ignore', NULL, 'complete', 'skip',
    '{}'::text[], 'fixed_minutes', NULL, 'continue',
    'full', 'none', 'none', 'none', '[V800] Chưa xác nhận được tin đã gửi', 'v800'),
  ('err_tiktok_message_box_not_found', (SELECT id FROM public.auto_status WHERE code = 'campaign_detail_failed' AND component_type = 'campaign_detail' ORDER BY id LIMIT 1), 'write', 'Không mở được khung tin nhắn với người này', 'Không mở được khung tin nhắn với người này (TT19).',
    'no_count', 'increment', 4, 'complete', 'skip',
    '{}'::text[], 'fixed_minutes', NULL, 'continue',
    'full', 'pause', 'none', 'none', '[V800] Không mở được khung tin nhắn với người này', 'v800'),
  ('err_tiktok_message_rate_limited', NULL, 'suppress', 'TikTok đang giới hạn gửi tin nhắn của tài khoản', 'TikTok đang giới hạn gửi tin nhắn của tài khoản (TT20).',
    'no_count', 'ignore', NULL, 'requeue', 'skip',
    ARRAY['tiktok_message']::text[], 'fixed_minutes', 60, 'end_unit',
    'none', 'none', 'none', 'none', '[V800] TikTok đang giới hạn gửi tin nhắn của tài khoản', 'v800'),
  ('err_tiktok_message_partial', (SELECT id FROM public.auto_status WHERE code = 'campaign_detail_failed' AND component_type = 'campaign_detail' ORDER BY id LIMIT 1), 'write', 'Đã gửi chữ, chưa gửi được ảnh', 'Đã gửi chữ, chưa gửi được ảnh (TT21).',
    'count', 'ignore', NULL, 'complete', 'skip',
    '{}'::text[], 'fixed_minutes', NULL, 'continue',
    'full', 'none', 'none', 'none', '[V800] Đã gửi chữ, chưa gửi được ảnh', 'v800'),
  ('err_tiktok_message_partial_rate_limited', (SELECT id FROM public.auto_status WHERE code = 'campaign_detail_failed' AND component_type = 'campaign_detail' ORDER BY id LIMIT 1), 'write', 'Đã gửi chữ, chưa gửi được ảnh', 'Đã gửi chữ, chưa gửi được ảnh (TT21).',
    'count', 'ignore', NULL, 'complete', 'skip',
    ARRAY['tiktok_message']::text[], 'fixed_minutes', 60, 'end_unit',
    'full', 'none', 'none', 'none', '[V800] Đã gửi chữ, chưa gửi được ảnh', 'v800'),
  ('err_tiktok_message_self', NULL, 'suppress', 'Đây là chính tài khoản đang gửi.', NULL,
    'no_count', 'ignore', NULL, 'complete', 'skip',
    '{}'::text[], 'fixed_minutes', NULL, 'continue',
    'none', 'none', 'none', 'none', '[V800] Đây là chính tài khoản đang gửi.', 'v800'),
  ('err_tiktok_message_duplicate', NULL, 'suppress', 'Đã nhắn người này trong chiến dịch.', NULL,
    'no_count', 'ignore', NULL, 'complete', 'skip',
    '{}'::text[], 'fixed_minutes', NULL, 'continue',
    'none', 'none', 'none', 'none', '[V800] Đã nhắn người này trong chiến dịch.', 'v800');

-- TT10 của V758 khoá Comment TikTok. Chỉ đổi đích khoá khi đang nhắn tin.
INSERT INTO public.auto_outcome_policies (error_code, action_code, lock_action_codes, description, source)
VALUES ('err_tiktok_page_error', 'tiktok_message', ARRAY['tiktok_message']::text[], '[V800] Lỗi trang khi nhắn tin TikTok', 'v800');

DO $post$
BEGIN
  IF (SELECT md5(code) FROM public.auto_blocks WHERE name = '[engine] tiktok_dm_resolve' AND is_builtin) IS DISTINCT FROM '2d97d6bfbeb33870edac156252578cbf'
     OR (SELECT md5(code) FROM public.auto_blocks WHERE name = '[engine] tiktok_dm_open' AND is_builtin) IS DISTINCT FROM '74b2f43763d7aa65de06421e79fd4e4f'
     OR (SELECT md5(code) FROM public.auto_blocks WHERE name = '[engine] tiktok_dm_type' AND is_builtin) IS DISTINCT FROM '5db6cd9903e98ad80f8f313c6170879d'
     OR (SELECT md5(code) FROM public.auto_blocks WHERE name = '[engine] tiktok_dm_submit' AND is_builtin) IS DISTINCT FROM '2560bf9f933e5bd614f8986490786e69'
     OR (SELECT md5(code) FROM public.auto_blocks WHERE name = '[engine] tiktok_dm_images' AND is_builtin) IS DISTINCT FROM 'fe859ed8bb3fed1a1fef864552244d9e'
     OR (SELECT md5(xpath) FROM public.auto_elements WHERE name = 'TiktokDmChallengeTitle' AND is_builtin) IS DISTINCT FROM 'e44a349fbef7a03fe07a545946cdf9e0'
     OR (SELECT md5(xpath) FROM public.auto_elements WHERE name = 'TiktokDmErrorPage' AND is_builtin) IS DISTINCT FROM '9537a584c355e3adaeb9d2eb60a4c2f5'
     OR (SELECT md5(xpath) FROM public.auto_elements WHERE name = 'TiktokDmRateLimitedNotice' AND is_builtin) IS DISTINCT FROM '79505dd4d7bcde338ac5ba08ee991d7f' THEN RAISE EXCEPTION 'V800 p3 sai block / element'; END IF;
  IF (SELECT count(*) FROM public.auto_campaign_action_data_types WHERE campaign_action_id = 'tiktok_message' AND can_target AND is_active AND NOT is_delete) <> 2
     OR (SELECT count(*) FROM public.auto_error WHERE error_code IN ('err_tiktok_message_not_allowed', 'err_tiktok_message_recipient_suspended', 'err_tiktok_message_blocked', 'err_tiktok_message_unknown', 'err_tiktok_message_box_not_found', 'err_tiktok_message_rate_limited', 'err_tiktok_message_partial', 'err_tiktok_message_partial_rate_limited', 'err_tiktok_message_self', 'err_tiktok_message_duplicate') AND is_active AND NOT is_delete) <> 10
     OR (SELECT count(*) FROM public.auto_outcome_policies WHERE source = 'v800' AND is_active AND NOT is_delete
         AND (detail_mode IS DISTINCT FROM 'write' OR detail_status_id IS NOT NULL)) <> 11 THEN
    RAISE EXCEPTION 'V800 p3 thiếu loại data, mã lỗi hoặc chính sách';
  END IF;
END $post$;
COMMIT;
