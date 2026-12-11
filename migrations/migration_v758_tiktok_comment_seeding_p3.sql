-- V758 p3: dữ liệu TikTok - Comment seeding (setting, loại mẫu nội dung, mã thao tác, loại chiến dịch, block, element, mã lỗi, chính sách). SINH TỪ scripts/build-v758-sql.cjs, không sửa tay.
-- Chỉ dữ liệu, không DDL. Loại chiến dịch chèn is_active = false (Desktop đang phát hành coi nền tảng lạ là Facebook); Desktop mới đọc riêng
-- loại này khi tổ chức bật tiktok.campaigns. Câu cho khách của TT01–TT11 anh duyệt 11/12/2026, TT12 / TT13 anh duyệt 11/12/2026. Gỡ: rollback_v758_tiktok_comment_seeding_p3.sql.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '120s';

DO $pre$
BEGIN
  IF to_regclass('supabase_migrations.schema_migrations') IS NOT NULL THEN
    IF EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE name = 'migration_v758_tiktok_comment_seeding_p3') THEN
      RAISE EXCEPTION 'V758 p3 đã có trong sổ migration, không chạy lại';
    END IF;
  END IF;
  IF to_regprocedure('public.aka_agent_tiktok_org_enabled(bigint)') IS NULL THEN RAISE EXCEPTION 'V758 p3: chưa apply p2'; END IF;
  IF EXISTS (SELECT 1 FROM public.auto_system_settings WHERE key LIKE 'tiktok.%')
     OR EXISTS (SELECT 1 FROM public.auto_campaign_actions WHERE id = 'tiktok_comment_seeding')
     OR EXISTS (SELECT 1 FROM public.auto_account_actions WHERE code LIKE 'tiktok\_%')
     OR EXISTS (SELECT 1 FROM public.auto_blocks WHERE name LIKE '[engine] tiktok\_%')
     OR EXISTS (SELECT 1 FROM public.auto_elements WHERE name LIKE 'tiktok\_%')
     OR EXISTS (SELECT 1 FROM public.aka_crm_status WHERE type = 'content_type' AND name = 'tiktok_comment')
     OR EXISTS (SELECT 1 FROM public.auto_error WHERE error_code LIKE 'err\_tiktok\_%' OR public_code LIKE 'TT%')
     OR EXISTS (SELECT 1 FROM public.category_item ci JOIN public.category_type t ON t.id = ci.category_type_id
                WHERE t.namespace = 'common' AND t.code = 'data_type' AND ci.code LIKE 'tiktok\_%') THEN
    RAISE EXCEPTION 'V758 p3: đã có dữ liệu TikTok (lần chạy trước để lại?)';
  END IF;
  IF (SELECT count(*) FROM public.auto_status WHERE component_type = 'campaign_detail' AND code IN ('campaign_detail_failed', 'campaign_detail_not_found')) <> 2 THEN
    RAISE EXCEPTION 'V758 p3: thiếu trạng thái campaign_detail_failed / campaign_detail_not_found';
  END IF;
END $pre$;

-- 1. Setting (anh chốt 11/12/2026: bật bằng setting như Đăng tin BĐS, lúc đầu tổ chức 1).
INSERT INTO public.auto_system_settings (key, value, description, is_secret, is_active) VALUES
  ('tiktok.campaigns', '{"organizationIds":[1]}', 'TikTok - Comment seeding: organizationIds = tổ chức thấy tài khoản TikTok + loại chiến dịch (hoặc "mode": "all"). Desktop đọc lúc đăng nhập; claim kiểm lại mỗi lượt.', false, true),
  ('tiktok.max_comments', '20', 'TikTok - Comment seeding: trần ô "Số video cần comment trên mỗi tài khoản / từ khoá" (như facebook.max_comments).', false, true),
  ('tiktok.comment_max_chars', '2200', 'TikTok - Comment seeding: độ dài comment tối đa (ký tự) để form hỏi "Sửa giúp / Vẫn lưu" và bộ chạy cắt bớt. TikTok web đếm tới 2200 (đợt 0, 11/12/2026).', false, true);

-- 2. Loại mẫu nội dung "Comment TikTok" (kênh riêng, anh chốt 11/12/2026; bảng dùng chung với CRM, Desktop đọc danh sách kênh ở đây).
INSERT INTO public.aka_crm_status (type, name, description, stt_by_type, is_active)
VALUES ('content_type', 'tiktok_comment', 'TikTok Comment', (SELECT coalesce(max(stt_by_type), 0) + 1 FROM public.aka_crm_status WHERE type = 'content_type'), true);

-- 3. Mã thao tác (delivery: comment / thả tim là gửi đi).
INSERT INTO public.auto_account_actions (flatform_type, name, code, is_active, is_delete, operation_class) VALUES
  ('tiktok', 'Comment TikTok', 'tiktok_comment', true, false, 'delivery'),
  ('tiktok', 'Thả tim TikTok', 'tiktok_like', true, false, 'delivery');

-- 4. Loại chiến dịch (tắt sẵn, xem đầu file; nhiều tài khoản như Comment seeding Facebook, không tài khoản phụ).
INSERT INTO public.auto_campaign_actions (id, name, flatform_type, is_active, is_delete, workflow_id, limit_check_action_codes, allow_multiple_accounts,
  allow_secondary_account, show_staff_delivery_cooldown) VALUES
  ('tiktok_comment_seeding', 'TikTok - Comment seeding', 'tiktok', false, false, NULL, ARRAY['tiktok_comment', 'tiktok_like']::text[], true, false, false);

-- 4b. Loại Nhóm data TikTok (mục 2.7): "TikTok · Tài khoản" (chủ video đã comment), "TikTok · Link video" (video đã comment).
INSERT INTO public.category_item (category_type_id, code, name, managed_by, description, sort_order, external_id, metadata, is_active)
SELECT t.id, v.code, v.name, 'system', v.description, v.sort_order, v.code, '{"transportCodes": []}'::jsonb, true
FROM public.category_type t
CROSS JOIN (VALUES
  ('tiktok_person', 'TikTok · Tài khoản', 'Tài khoản TikTok (chủ video đã comment).', 110),
  ('tiktok_video_url', 'TikTok · Link video', 'Link video TikTok đã comment.', 120)
) AS v(code, name, description, sort_order)
WHERE t.namespace = 'common' AND t.code = 'data_type';

-- 5. Block (code ở scripts/tiktok/blocks; TikTok đổi giao diện thì sửa ở đó rồi viết migration mới).
INSERT INTO public.auto_blocks (name, description, icon, category, kind, code, config_schema, output_schema, default_config, is_builtin)
VALUES ('[engine] tiktok_profile_videos', 'Mở trang một tài khoản TikTok, đọc thông tin chủ tài khoản và lưới video mới nhất (chỉ đọc).', 'User', 'tiktok', 'js', $ttblock$// Sinh từ scripts/tiktok/blocks/profile-videos.block.js (+ block-common.js, profile.page.js), không sửa tay trong DB.
async function evaluateReady(script, waitMs, ...args) {
  const started = Date.now();
  for (;;) {
    let result;
    try {
      result = await page.evaluate(script, ...args);
    } catch (error) {
      if (Date.now() - started >= waitMs) throw error;
      await helpers.sleep(700, signal);
      continue;
    }
    if (!result || !result.pending) return result || {};
    if (Date.now() - started >= waitMs) {
      const out = Object.assign({}, result, { timedOut: true });
      delete out.pending;
      return out;
    }
    await helpers.sleep(700, signal);
  }
}
async function openReady(url, script, waitMs, ...args) {
  for (let attempt = 0; ; attempt++) {
    await page.open(url, waitMs);
    const started = Date.now();
    let blankSince = 0;
    for (;;) {
      let result;
      try {
        result = await page.evaluate(script, ...args);
      } catch (error) {
        if (Date.now() - started >= waitMs) throw error;
        await helpers.sleep(700, signal);
        continue;
      }
      if (!result || !result.pending) return result || {};
      if (attempt === 0) {
        let blank = false;
        try {
          blank = await page.evaluate("return document.readyState === 'complete' && !(document.body && document.body.childElementCount) && document.documentElement.outerHTML.length < 300;");
        } catch (error) {
          blank = false;
        }
        if (!blank) blankSince = 0;
        else if (!blankSince) blankSince = Date.now();
        else if (Date.now() - blankSince >= 5000) break;
      }
      if (Date.now() - started >= waitMs) {
        const out = Object.assign({}, result, { timedOut: true });
        delete out.pending;
        return out;
      }
      await helpers.sleep(700, signal);
    }
  }
}
async function scrollToBottom() {
  await page.evaluate("let n = document.querySelector('main'); while (n) { const st = getComputedStyle(n); if (/(auto|scroll)/.test(st.overflowY) && n.scrollHeight > n.clientHeight + 10) n.scrollTop = n.scrollHeight; n = n.parentElement; } window.scrollTo(0, document.body.scrollHeight); return true;");
}
async function tiktokSelectors() {
  const names = ['tiktok_captcha', 'tiktok_comment_icon', 'tiktok_comment_editor', 'tiktok_comment_post', 'tiktok_profile_video_item',
    'tiktok_search_video_item', 'tiktok_search_user_results', 'tiktok_like_icon'];
  const out = {};
  for (const name of names) out[name] = await helpers.element(name);
  return out;
}

// Mở trang một tài khoản TikTok và đọc lưới video mới nhất (chỉ đọc). input: username (có hoặc không @), waitMs.
const username = String(input.username || '').replace(/^@+/, '').trim().toLowerCase();
if (!/^[a-z0-9_.]{2,24}$/.test(username)) throw new Error('Tên tài khoản TikTok không hợp lệ');
const waitMs = Number(input.waitMs) || 30000;
const sel = await tiktokSelectors();
const result = await openReady('https://www.tiktok.com/@' + username, "const SEL = (__args && __args[0]) || {};\nfunction delay(ms) { return new Promise(resolve => setTimeout(resolve, ms)); }\nfunction norm(value) { return value == null ? '' : String(value).replace(/\\s+/g, ' ').trim(); }\nfunction isXpath(selector) { return /^\\s*(\\/|\\(|\\.\\/)/.test(String(selector || '')); }\nfunction findAll(selector, context) {\n  const root = context || document;\n  if (!selector) return [];\n  if (isXpath(selector)) {\n    const out = [];\n    const snap = document.evaluate(selector, root, null, XPathResult.ORDERED_NODE_SNAPSHOT_TYPE, null);\n    for (let i = 0; i < snap.snapshotLength; i++) out.push(snap.snapshotItem(i));\n    return out;\n  }\n  return Array.from(root.querySelectorAll(selector));\n}\nfunction findOne(selector, context) { return findAll(selector, context)[0] || null; }\nfunction visible(el) {\n  if (!el) return false;\n  const style = window.getComputedStyle(el);\n  if (style.display === 'none' || style.visibility === 'hidden') return false;\n  const rect = el.getBoundingClientRect();\n  return rect.width > 0 && rect.height > 0;\n}\nfunction inViewport(el) {\n  if (!visible(el)) return false;\n  const rect = el.getBoundingClientRect();\n  return rect.bottom > 0 && rect.top < (window.innerHeight || 800);\n}\nfunction scope() {\n  const node = document.getElementById('__UNIVERSAL_DATA_FOR_REHYDRATION__');\n  if (!node) return null;\n  try { return JSON.parse(node.textContent || '{}').__DEFAULT_SCOPE__ || null; } catch (e) { return null; }\n}\nfunction loggedInUser(data) {\n  const ctx = data && data['webapp.app-context'];\n  if (!ctx) return null;\n  return ctx.user && ctx.user.uniqueId ? String(ctx.user.uniqueId) : '';\n}\nfunction isChallenge() {\n  if (findAll(SEL.tiktok_captcha).some(visible)) return true;\n  return /captcha|verify to continue|xác minh để tiếp tục/i.test(document.title || '');\n}\nfunction isErrorPage() {\n  const main = document.querySelector('main') || document.body;\n  const text = norm(main && main.innerText).slice(0, 4000);\n  return /Something went wrong|Đã xảy ra lỗi|Có lỗi xảy ra/i.test(text) && !!Array.from(document.querySelectorAll('button')).find(b => /Thử lại|Refresh|Try again|Làm mới/i.test(norm(b.innerText)));\n}\nfunction parseCount(text) {\n  const raw = norm(text).replace(/\\s/g, '').toUpperCase();\n  const match = raw.match(/^([\\d.,]+)(K|M|B|N|TR|T|TỶ)?/);\n  if (!match) return null;\n  let num = match[1];\n  if (match[2]) num = num.replace(',', '.');\n  else num = num.replace(/[.,]/g, '');\n  const value = Number(num);\n  if (!Number.isFinite(value)) return null;\n  const mult = { K: 1e3, N: 1e3, M: 1e6, TR: 1e6, B: 1e9, T: 1e9, 'TỶ': 1e9 }[match[2] || ''] || 1;\n  return Math.round(value * mult);\n}\nfunction videoRef(href) {\n  const match = String(href || '').match(/\\/@([^/?#]+)\\/(video|photo)\\/(\\d{8,25})/);\n  return match ? { username: decodeURIComponent(match[1]).toLowerCase(), id: match[3], kind: match[2] } : null;\n}\n\nconst want = String(__args[1] || '').toLowerCase();\nif (isChallenge()) return { state: 'challenge' };\nconst data = scope();\nif (!data) return { pending: true };\nconst self = loggedInUser(data);\nconst detail = data['webapp.user-detail'];\nif (!detail) return isErrorPage() ? { state: 'error_page', self } : { pending: true, self };\nif (detail.statusCode && detail.statusCode !== 0) return { state: 'not_found', statusCode: detail.statusCode, self };\nconst info = detail.userInfo || {};\nconst user = info.user || {};\nconst stats = info.stats || info.statsV2 || {};\nif (!user.uniqueId) return { state: 'not_found', self };\nconst owner = {\n  uniqueId: String(user.uniqueId), nickname: norm(user.nickname), signature: String(user.signature || '').slice(0, 1000),\n  followerCount: Number(stats.followerCount) || 0, videoCount: Number(stats.videoCount) || 0,\n  bioLink: String((user.bioLink && user.bioLink.link) || '').slice(0, 500),\n  privateAccount: user.privateAccount === true, secUid: String(user.secUid || '')\n};\nif (want && owner.uniqueId.toLowerCase() !== want) return { pending: true, self, owner };\nconst items = findAll(SEL.tiktok_profile_video_item);\nif (!items.length) {\n  if (owner.videoCount === 0) return { state: 'ok', self, owner, videos: [] };\n  if (owner.privateAccount) return { state: 'private', self, owner };\n  if (isErrorPage()) return { state: 'error_page', self, owner };\n  return { pending: true, self, owner };\n}\nconst videos = [];\nconst seen = new Set();\nfor (const item of items) {\n  const link = item.querySelector('a[href*=\"/video/\"], a[href*=\"/photo/\"]');\n  const ref = link ? videoRef(link.getAttribute('href')) : null;\n  if (!ref || seen.has(ref.id)) continue;\n  seen.add(ref.id);\n  const badge = norm(Array.from(item.querySelectorAll('[data-e2e=\"video-card-badge\"]')).map(el => el.innerText).join(' '));\n  const viewsEl = item.querySelector('[data-e2e=\"video-views\"]');\n  const img = item.querySelector('img[alt]');\n  videos.push({ id: ref.id, kind: ref.kind, username: ref.username, url: 'https://www.tiktok.com/@' + ref.username + '/' + ref.kind + '/' + ref.id,\n    pinned: /ghim|pinned/i.test(badge), views: viewsEl ? parseCount(viewsEl.innerText) : null, caption: img ? norm(img.getAttribute('alt')).slice(0, 500) : '' });\n}\nreturn { state: 'ok', self, owner, videos };\n", waitMs, sel, username);
return Object.assign({ username }, result);
$ttblock$, '[]'::jsonb, '[]'::jsonb, '{}'::jsonb, true);
INSERT INTO public.auto_blocks (name, description, icon, category, kind, code, config_schema, output_schema, default_config, is_builtin)
VALUES ('[engine] tiktok_search_videos', 'Tìm video TikTok theo từ khoá và đọc các thẻ video (chỉ đọc).', 'Search', 'tiktok', 'js', $ttblock$// Sinh từ scripts/tiktok/blocks/search-videos.block.js (+ block-common.js, search.page.js), không sửa tay trong DB.
async function evaluateReady(script, waitMs, ...args) {
  const started = Date.now();
  for (;;) {
    let result;
    try {
      result = await page.evaluate(script, ...args);
    } catch (error) {
      if (Date.now() - started >= waitMs) throw error;
      await helpers.sleep(700, signal);
      continue;
    }
    if (!result || !result.pending) return result || {};
    if (Date.now() - started >= waitMs) {
      const out = Object.assign({}, result, { timedOut: true });
      delete out.pending;
      return out;
    }
    await helpers.sleep(700, signal);
  }
}
async function openReady(url, script, waitMs, ...args) {
  for (let attempt = 0; ; attempt++) {
    await page.open(url, waitMs);
    const started = Date.now();
    let blankSince = 0;
    for (;;) {
      let result;
      try {
        result = await page.evaluate(script, ...args);
      } catch (error) {
        if (Date.now() - started >= waitMs) throw error;
        await helpers.sleep(700, signal);
        continue;
      }
      if (!result || !result.pending) return result || {};
      if (attempt === 0) {
        let blank = false;
        try {
          blank = await page.evaluate("return document.readyState === 'complete' && !(document.body && document.body.childElementCount) && document.documentElement.outerHTML.length < 300;");
        } catch (error) {
          blank = false;
        }
        if (!blank) blankSince = 0;
        else if (!blankSince) blankSince = Date.now();
        else if (Date.now() - blankSince >= 5000) break;
      }
      if (Date.now() - started >= waitMs) {
        const out = Object.assign({}, result, { timedOut: true });
        delete out.pending;
        return out;
      }
      await helpers.sleep(700, signal);
    }
  }
}
async function scrollToBottom() {
  await page.evaluate("let n = document.querySelector('main'); while (n) { const st = getComputedStyle(n); if (/(auto|scroll)/.test(st.overflowY) && n.scrollHeight > n.clientHeight + 10) n.scrollTop = n.scrollHeight; n = n.parentElement; } window.scrollTo(0, document.body.scrollHeight); return true;");
}
async function tiktokSelectors() {
  const names = ['tiktok_captcha', 'tiktok_comment_icon', 'tiktok_comment_editor', 'tiktok_comment_post', 'tiktok_profile_video_item',
    'tiktok_search_video_item', 'tiktok_search_user_results', 'tiktok_like_icon'];
  const out = {};
  for (const name of names) out[name] = await helpers.element(name);
  return out;
}

// Tìm video theo từ khoá (trang /search/video của TikTok) và đọc thẻ video; cuộn thêm tới khi đủ `want` thẻ hoặc hết lượt cuộn. Chỉ đọc.
// input: keyword, want, maxScrolls, waitMs.
const keyword = String(input.keyword || '').replace(/\s+/g, ' ').trim();
if (!keyword) throw new Error('Thiếu từ khoá');
const waitMs = Number(input.waitMs) || 30000;
const want = Math.max(1, Math.min(Number(input.want) || 12, 60));
const maxScrolls = Math.max(0, Math.min(Number(input.maxScrolls) || 3, 8));
const sel = await tiktokSelectors();
let result = await openReady('https://www.tiktok.com/search/video?q=' + encodeURIComponent(keyword), "const SEL = (__args && __args[0]) || {};\nfunction delay(ms) { return new Promise(resolve => setTimeout(resolve, ms)); }\nfunction norm(value) { return value == null ? '' : String(value).replace(/\\s+/g, ' ').trim(); }\nfunction isXpath(selector) { return /^\\s*(\\/|\\(|\\.\\/)/.test(String(selector || '')); }\nfunction findAll(selector, context) {\n  const root = context || document;\n  if (!selector) return [];\n  if (isXpath(selector)) {\n    const out = [];\n    const snap = document.evaluate(selector, root, null, XPathResult.ORDERED_NODE_SNAPSHOT_TYPE, null);\n    for (let i = 0; i < snap.snapshotLength; i++) out.push(snap.snapshotItem(i));\n    return out;\n  }\n  return Array.from(root.querySelectorAll(selector));\n}\nfunction findOne(selector, context) { return findAll(selector, context)[0] || null; }\nfunction visible(el) {\n  if (!el) return false;\n  const style = window.getComputedStyle(el);\n  if (style.display === 'none' || style.visibility === 'hidden') return false;\n  const rect = el.getBoundingClientRect();\n  return rect.width > 0 && rect.height > 0;\n}\nfunction inViewport(el) {\n  if (!visible(el)) return false;\n  const rect = el.getBoundingClientRect();\n  return rect.bottom > 0 && rect.top < (window.innerHeight || 800);\n}\nfunction scope() {\n  const node = document.getElementById('__UNIVERSAL_DATA_FOR_REHYDRATION__');\n  if (!node) return null;\n  try { return JSON.parse(node.textContent || '{}').__DEFAULT_SCOPE__ || null; } catch (e) { return null; }\n}\nfunction loggedInUser(data) {\n  const ctx = data && data['webapp.app-context'];\n  if (!ctx) return null;\n  return ctx.user && ctx.user.uniqueId ? String(ctx.user.uniqueId) : '';\n}\nfunction isChallenge() {\n  if (findAll(SEL.tiktok_captcha).some(visible)) return true;\n  return /captcha|verify to continue|xác minh để tiếp tục/i.test(document.title || '');\n}\nfunction isErrorPage() {\n  const main = document.querySelector('main') || document.body;\n  const text = norm(main && main.innerText).slice(0, 4000);\n  return /Something went wrong|Đã xảy ra lỗi|Có lỗi xảy ra/i.test(text) && !!Array.from(document.querySelectorAll('button')).find(b => /Thử lại|Refresh|Try again|Làm mới/i.test(norm(b.innerText)));\n}\nfunction parseCount(text) {\n  const raw = norm(text).replace(/\\s/g, '').toUpperCase();\n  const match = raw.match(/^([\\d.,]+)(K|M|B|N|TR|T|TỶ)?/);\n  if (!match) return null;\n  let num = match[1];\n  if (match[2]) num = num.replace(',', '.');\n  else num = num.replace(/[.,]/g, '');\n  const value = Number(num);\n  if (!Number.isFinite(value)) return null;\n  const mult = { K: 1e3, N: 1e3, M: 1e6, TR: 1e6, B: 1e9, T: 1e9, 'TỶ': 1e9 }[match[2] || ''] || 1;\n  return Math.round(value * mult);\n}\nfunction videoRef(href) {\n  const match = String(href || '').match(/\\/@([^/?#]+)\\/(video|photo)\\/(\\d{8,25})/);\n  return match ? { username: decodeURIComponent(match[1]).toLowerCase(), id: match[3], kind: match[2] } : null;\n}\n\nif (isChallenge()) return { state: 'challenge' };\nconst data = scope();\nconst self = loggedInUser(data);\nconst cards = findAll(SEL.tiktok_search_video_item);\nif (!cards.length) {\n  const text = norm((document.querySelector('main') || document.body).innerText).slice(0, 3000);\n  if (/Không tìm thấy kết quả|No results found|Không có kết quả/i.test(text)) return { state: 'ok', self, videos: [] };\n  if (isErrorPage()) return { state: 'error_page', self };\n  return { pending: true, self };\n}\nconst videos = [];\nconst seen = new Set();\nfor (const card of cards) {\n  const link = card.querySelector('a[href*=\"/video/\"], a[href*=\"/photo/\"]');\n  const ref = link ? videoRef(link.getAttribute('href')) : null;\n  if (!ref || seen.has(ref.id)) continue;\n  seen.add(ref.id);\n  const caption = card.querySelector('[data-e2e=\"search-card-video-caption\"]');\n  const views = card.querySelector('[data-e2e=\"video-views\"]');\n  videos.push({ id: ref.id, kind: ref.kind, username: ref.username, url: 'https://www.tiktok.com/@' + ref.username + '/' + ref.kind + '/' + ref.id,\n    caption: caption ? norm(caption.innerText).slice(0, 500) : '', views: views ? parseCount(views.innerText) : null });\n}\nreturn { state: 'ok', self, videos };\n", waitMs, sel);
for (let i = 0; i < maxScrolls && result.state === 'ok' && (result.videos || []).length < want && (result.videos || []).length > 0; i++) {
  const before = result.videos.length;
  await scrollToBottom();
  await helpers.sleep(2500, signal);
  result = await evaluateReady("const SEL = (__args && __args[0]) || {};\nfunction delay(ms) { return new Promise(resolve => setTimeout(resolve, ms)); }\nfunction norm(value) { return value == null ? '' : String(value).replace(/\\s+/g, ' ').trim(); }\nfunction isXpath(selector) { return /^\\s*(\\/|\\(|\\.\\/)/.test(String(selector || '')); }\nfunction findAll(selector, context) {\n  const root = context || document;\n  if (!selector) return [];\n  if (isXpath(selector)) {\n    const out = [];\n    const snap = document.evaluate(selector, root, null, XPathResult.ORDERED_NODE_SNAPSHOT_TYPE, null);\n    for (let i = 0; i < snap.snapshotLength; i++) out.push(snap.snapshotItem(i));\n    return out;\n  }\n  return Array.from(root.querySelectorAll(selector));\n}\nfunction findOne(selector, context) { return findAll(selector, context)[0] || null; }\nfunction visible(el) {\n  if (!el) return false;\n  const style = window.getComputedStyle(el);\n  if (style.display === 'none' || style.visibility === 'hidden') return false;\n  const rect = el.getBoundingClientRect();\n  return rect.width > 0 && rect.height > 0;\n}\nfunction inViewport(el) {\n  if (!visible(el)) return false;\n  const rect = el.getBoundingClientRect();\n  return rect.bottom > 0 && rect.top < (window.innerHeight || 800);\n}\nfunction scope() {\n  const node = document.getElementById('__UNIVERSAL_DATA_FOR_REHYDRATION__');\n  if (!node) return null;\n  try { return JSON.parse(node.textContent || '{}').__DEFAULT_SCOPE__ || null; } catch (e) { return null; }\n}\nfunction loggedInUser(data) {\n  const ctx = data && data['webapp.app-context'];\n  if (!ctx) return null;\n  return ctx.user && ctx.user.uniqueId ? String(ctx.user.uniqueId) : '';\n}\nfunction isChallenge() {\n  if (findAll(SEL.tiktok_captcha).some(visible)) return true;\n  return /captcha|verify to continue|xác minh để tiếp tục/i.test(document.title || '');\n}\nfunction isErrorPage() {\n  const main = document.querySelector('main') || document.body;\n  const text = norm(main && main.innerText).slice(0, 4000);\n  return /Something went wrong|Đã xảy ra lỗi|Có lỗi xảy ra/i.test(text) && !!Array.from(document.querySelectorAll('button')).find(b => /Thử lại|Refresh|Try again|Làm mới/i.test(norm(b.innerText)));\n}\nfunction parseCount(text) {\n  const raw = norm(text).replace(/\\s/g, '').toUpperCase();\n  const match = raw.match(/^([\\d.,]+)(K|M|B|N|TR|T|TỶ)?/);\n  if (!match) return null;\n  let num = match[1];\n  if (match[2]) num = num.replace(',', '.');\n  else num = num.replace(/[.,]/g, '');\n  const value = Number(num);\n  if (!Number.isFinite(value)) return null;\n  const mult = { K: 1e3, N: 1e3, M: 1e6, TR: 1e6, B: 1e9, T: 1e9, 'TỶ': 1e9 }[match[2] || ''] || 1;\n  return Math.round(value * mult);\n}\nfunction videoRef(href) {\n  const match = String(href || '').match(/\\/@([^/?#]+)\\/(video|photo)\\/(\\d{8,25})/);\n  return match ? { username: decodeURIComponent(match[1]).toLowerCase(), id: match[3], kind: match[2] } : null;\n}\n\nif (isChallenge()) return { state: 'challenge' };\nconst data = scope();\nconst self = loggedInUser(data);\nconst cards = findAll(SEL.tiktok_search_video_item);\nif (!cards.length) {\n  const text = norm((document.querySelector('main') || document.body).innerText).slice(0, 3000);\n  if (/Không tìm thấy kết quả|No results found|Không có kết quả/i.test(text)) return { state: 'ok', self, videos: [] };\n  if (isErrorPage()) return { state: 'error_page', self };\n  return { pending: true, self };\n}\nconst videos = [];\nconst seen = new Set();\nfor (const card of cards) {\n  const link = card.querySelector('a[href*=\"/video/\"], a[href*=\"/photo/\"]');\n  const ref = link ? videoRef(link.getAttribute('href')) : null;\n  if (!ref || seen.has(ref.id)) continue;\n  seen.add(ref.id);\n  const caption = card.querySelector('[data-e2e=\"search-card-video-caption\"]');\n  const views = card.querySelector('[data-e2e=\"video-views\"]');\n  videos.push({ id: ref.id, kind: ref.kind, username: ref.username, url: 'https://www.tiktok.com/@' + ref.username + '/' + ref.kind + '/' + ref.id,\n    caption: caption ? norm(caption.innerText).slice(0, 500) : '', views: views ? parseCount(views.innerText) : null });\n}\nreturn { state: 'ok', self, videos };\n", 8000, sel);
  if ((result.videos || []).length <= before) break;
}
return Object.assign({ keyword }, result);
$ttblock$, '[]'::jsonb, '[]'::jsonb, '{}'::jsonb, true);
INSERT INTO public.auto_blocks (name, description, icon, category, kind, code, config_schema, output_schema, default_config, is_builtin)
VALUES ('[engine] tiktok_like_video', 'Thả tim video TikTok đang mở (bỏ qua nếu đã thả tim), chờ phản hồi của TikTok.', 'Heart', 'tiktok', 'js', $ttblock$// Sinh từ scripts/tiktok/blocks/like-video.block.js (+ block-common.js, like.page.js, like-result.page.js), không sửa tay trong DB.
async function evaluateReady(script, waitMs, ...args) {
  const started = Date.now();
  for (;;) {
    let result;
    try {
      result = await page.evaluate(script, ...args);
    } catch (error) {
      if (Date.now() - started >= waitMs) throw error;
      await helpers.sleep(700, signal);
      continue;
    }
    if (!result || !result.pending) return result || {};
    if (Date.now() - started >= waitMs) {
      const out = Object.assign({}, result, { timedOut: true });
      delete out.pending;
      return out;
    }
    await helpers.sleep(700, signal);
  }
}
async function openReady(url, script, waitMs, ...args) {
  for (let attempt = 0; ; attempt++) {
    await page.open(url, waitMs);
    const started = Date.now();
    let blankSince = 0;
    for (;;) {
      let result;
      try {
        result = await page.evaluate(script, ...args);
      } catch (error) {
        if (Date.now() - started >= waitMs) throw error;
        await helpers.sleep(700, signal);
        continue;
      }
      if (!result || !result.pending) return result || {};
      if (attempt === 0) {
        let blank = false;
        try {
          blank = await page.evaluate("return document.readyState === 'complete' && !(document.body && document.body.childElementCount) && document.documentElement.outerHTML.length < 300;");
        } catch (error) {
          blank = false;
        }
        if (!blank) blankSince = 0;
        else if (!blankSince) blankSince = Date.now();
        else if (Date.now() - blankSince >= 5000) break;
      }
      if (Date.now() - started >= waitMs) {
        const out = Object.assign({}, result, { timedOut: true });
        delete out.pending;
        return out;
      }
      await helpers.sleep(700, signal);
    }
  }
}
async function scrollToBottom() {
  await page.evaluate("let n = document.querySelector('main'); while (n) { const st = getComputedStyle(n); if (/(auto|scroll)/.test(st.overflowY) && n.scrollHeight > n.clientHeight + 10) n.scrollTop = n.scrollHeight; n = n.parentElement; } window.scrollTo(0, document.body.scrollHeight); return true;");
}
async function tiktokSelectors() {
  const names = ['tiktok_captcha', 'tiktok_comment_icon', 'tiktok_comment_editor', 'tiktok_comment_post', 'tiktok_profile_video_item',
    'tiktok_search_video_item', 'tiktok_search_user_results', 'tiktok_like_icon'];
  const out = {};
  for (const name of names) out[name] = await helpers.element(name);
  return out;
}

// Thả tim video đang mở (sau tiktok_open_video). Đã thả tim từ trước thì không bấm. input: resultWaitMs.
// Trả liked (+ already), rejected (TikTok trả lỗi), challenge, notClicked (không thấy nút), timedOut (bấm rồi mà chưa thấy phản hồi).
const resultWaitMs = Math.max(4000, Number(input.resultWaitMs) || 10000);
const sel = await tiktokSelectors();
const clicked = await evaluateReady("const SEL = (__args && __args[0]) || {};\nfunction delay(ms) { return new Promise(resolve => setTimeout(resolve, ms)); }\nfunction norm(value) { return value == null ? '' : String(value).replace(/\\s+/g, ' ').trim(); }\nfunction isXpath(selector) { return /^\\s*(\\/|\\(|\\.\\/)/.test(String(selector || '')); }\nfunction findAll(selector, context) {\n  const root = context || document;\n  if (!selector) return [];\n  if (isXpath(selector)) {\n    const out = [];\n    const snap = document.evaluate(selector, root, null, XPathResult.ORDERED_NODE_SNAPSHOT_TYPE, null);\n    for (let i = 0; i < snap.snapshotLength; i++) out.push(snap.snapshotItem(i));\n    return out;\n  }\n  return Array.from(root.querySelectorAll(selector));\n}\nfunction findOne(selector, context) { return findAll(selector, context)[0] || null; }\nfunction visible(el) {\n  if (!el) return false;\n  const style = window.getComputedStyle(el);\n  if (style.display === 'none' || style.visibility === 'hidden') return false;\n  const rect = el.getBoundingClientRect();\n  return rect.width > 0 && rect.height > 0;\n}\nfunction inViewport(el) {\n  if (!visible(el)) return false;\n  const rect = el.getBoundingClientRect();\n  return rect.bottom > 0 && rect.top < (window.innerHeight || 800);\n}\nfunction scope() {\n  const node = document.getElementById('__UNIVERSAL_DATA_FOR_REHYDRATION__');\n  if (!node) return null;\n  try { return JSON.parse(node.textContent || '{}').__DEFAULT_SCOPE__ || null; } catch (e) { return null; }\n}\nfunction loggedInUser(data) {\n  const ctx = data && data['webapp.app-context'];\n  if (!ctx) return null;\n  return ctx.user && ctx.user.uniqueId ? String(ctx.user.uniqueId) : '';\n}\nfunction isChallenge() {\n  if (findAll(SEL.tiktok_captcha).some(visible)) return true;\n  return /captcha|verify to continue|xác minh để tiếp tục/i.test(document.title || '');\n}\nfunction isErrorPage() {\n  const main = document.querySelector('main') || document.body;\n  const text = norm(main && main.innerText).slice(0, 4000);\n  return /Something went wrong|Đã xảy ra lỗi|Có lỗi xảy ra/i.test(text) && !!Array.from(document.querySelectorAll('button')).find(b => /Thử lại|Refresh|Try again|Làm mới/i.test(norm(b.innerText)));\n}\nfunction parseCount(text) {\n  const raw = norm(text).replace(/\\s/g, '').toUpperCase();\n  const match = raw.match(/^([\\d.,]+)(K|M|B|N|TR|T|TỶ)?/);\n  if (!match) return null;\n  let num = match[1];\n  if (match[2]) num = num.replace(',', '.');\n  else num = num.replace(/[.,]/g, '');\n  const value = Number(num);\n  if (!Number.isFinite(value)) return null;\n  const mult = { K: 1e3, N: 1e3, M: 1e6, TR: 1e6, B: 1e9, T: 1e9, 'TỶ': 1e9 }[match[2] || ''] || 1;\n  return Math.round(value * mult);\n}\nfunction videoRef(href) {\n  const match = String(href || '').match(/\\/@([^/?#]+)\\/(video|photo)\\/(\\d{8,25})/);\n  return match ? { username: decodeURIComponent(match[1]).toLowerCase(), id: match[3], kind: match[2] } : null;\n}\n\nif (isChallenge()) return { state: 'challenge' };\nconst icon = findAll(SEL.tiktok_like_icon).find(inViewport);\nif (!icon) return { pending: true, reason: 'no_like_button' };\nif (icon.getAttribute('aria-pressed') === 'true') return { state: 'ok', already: true };\nwindow.__akaTtDigg = { results: [], clickedAt: Date.now() };\nif (!window.__akaTtDiggHooked) {\n  window.__akaTtDiggHooked = true;\n  const isDigg = url => /\\/api\\/commit\\/item\\/digg\\//.test(String(url || ''));\n  const pick = (text, via, status) => {\n    const store = window.__akaTtDigg;\n    if (!store) return;\n    let json = null;\n    try { json = JSON.parse(text); } catch (e) { json = null; }\n    store.results.push({ via, http: status, parsed: !!json, statusCode: json ? Number(json.status_code) : null,\n      statusMsg: json ? String(json.status_msg || '').slice(0, 300) : String(text || '').slice(0, 300) });\n  };\n  const nativeFetch = window.fetch;\n  window.fetch = async function (resource, init) {\n    const url = typeof resource === 'string' ? resource : (resource && resource.url) || '';\n    const res = await nativeFetch.apply(this, arguments);\n    if (isDigg(url)) res.clone().text().then(t => pick(t, 'fetch', res.status)).catch(() => undefined);\n    return res;\n  };\n  const open = XMLHttpRequest.prototype.open;\n  const send = XMLHttpRequest.prototype.send;\n  XMLHttpRequest.prototype.open = function (method, url) { this.__akaTtDiggUrl = String(url || ''); return open.apply(this, arguments); };\n  XMLHttpRequest.prototype.send = function () {\n    if (isDigg(this.__akaTtDiggUrl)) this.addEventListener('loadend', () => pick(String(this.responseText || ''), 'xhr', this.status));\n    return send.apply(this, arguments);\n  };\n}\n(icon.closest('button') || icon).click();\nreturn { state: 'ok', clicked: true };\n", 8000, sel);
if (clicked.state === 'challenge') return { challenge: true };
if (clicked.already === true) return { liked: true, already: true };
if (clicked.clicked !== true) return Object.assign({ notClicked: true }, clicked);
const started = Date.now();
let last = {};
while (Date.now() - started < resultWaitMs) {
  await helpers.sleep(500, signal);
  last = await page.evaluate("const SEL = (__args && __args[0]) || {};\nfunction delay(ms) { return new Promise(resolve => setTimeout(resolve, ms)); }\nfunction norm(value) { return value == null ? '' : String(value).replace(/\\s+/g, ' ').trim(); }\nfunction isXpath(selector) { return /^\\s*(\\/|\\(|\\.\\/)/.test(String(selector || '')); }\nfunction findAll(selector, context) {\n  const root = context || document;\n  if (!selector) return [];\n  if (isXpath(selector)) {\n    const out = [];\n    const snap = document.evaluate(selector, root, null, XPathResult.ORDERED_NODE_SNAPSHOT_TYPE, null);\n    for (let i = 0; i < snap.snapshotLength; i++) out.push(snap.snapshotItem(i));\n    return out;\n  }\n  return Array.from(root.querySelectorAll(selector));\n}\nfunction findOne(selector, context) { return findAll(selector, context)[0] || null; }\nfunction visible(el) {\n  if (!el) return false;\n  const style = window.getComputedStyle(el);\n  if (style.display === 'none' || style.visibility === 'hidden') return false;\n  const rect = el.getBoundingClientRect();\n  return rect.width > 0 && rect.height > 0;\n}\nfunction inViewport(el) {\n  if (!visible(el)) return false;\n  const rect = el.getBoundingClientRect();\n  return rect.bottom > 0 && rect.top < (window.innerHeight || 800);\n}\nfunction scope() {\n  const node = document.getElementById('__UNIVERSAL_DATA_FOR_REHYDRATION__');\n  if (!node) return null;\n  try { return JSON.parse(node.textContent || '{}').__DEFAULT_SCOPE__ || null; } catch (e) { return null; }\n}\nfunction loggedInUser(data) {\n  const ctx = data && data['webapp.app-context'];\n  if (!ctx) return null;\n  return ctx.user && ctx.user.uniqueId ? String(ctx.user.uniqueId) : '';\n}\nfunction isChallenge() {\n  if (findAll(SEL.tiktok_captcha).some(visible)) return true;\n  return /captcha|verify to continue|xác minh để tiếp tục/i.test(document.title || '');\n}\nfunction isErrorPage() {\n  const main = document.querySelector('main') || document.body;\n  const text = norm(main && main.innerText).slice(0, 4000);\n  return /Something went wrong|Đã xảy ra lỗi|Có lỗi xảy ra/i.test(text) && !!Array.from(document.querySelectorAll('button')).find(b => /Thử lại|Refresh|Try again|Làm mới/i.test(norm(b.innerText)));\n}\nfunction parseCount(text) {\n  const raw = norm(text).replace(/\\s/g, '').toUpperCase();\n  const match = raw.match(/^([\\d.,]+)(K|M|B|N|TR|T|TỶ)?/);\n  if (!match) return null;\n  let num = match[1];\n  if (match[2]) num = num.replace(',', '.');\n  else num = num.replace(/[.,]/g, '');\n  const value = Number(num);\n  if (!Number.isFinite(value)) return null;\n  const mult = { K: 1e3, N: 1e3, M: 1e6, TR: 1e6, B: 1e9, T: 1e9, 'TỶ': 1e9 }[match[2] || ''] || 1;\n  return Math.round(value * mult);\n}\nfunction videoRef(href) {\n  const match = String(href || '').match(/\\/@([^/?#]+)\\/(video|photo)\\/(\\d{8,25})/);\n  return match ? { username: decodeURIComponent(match[1]).toLowerCase(), id: match[3], kind: match[2] } : null;\n}\n\nconst store = window.__akaTtDigg || null;\nconst icon = findAll(SEL.tiktok_like_icon).find(inViewport);\nreturn { results: store ? store.results : null, challenge: isChallenge(), pressed: icon ? icon.getAttribute('aria-pressed') === 'true' : null };\n", sel).catch(() => ({}));
  const done = (Array.isArray(last.results) ? last.results : []).find(r => r && r.parsed);
  if (done) {
    if (done.statusCode === 0) return { liked: true };
    return { rejected: true, statusCode: done.statusCode, statusMsg: done.statusMsg, http: done.http };
  }
  if (last.challenge) return { challenge: true };
}
return { timedOut: true, pressed: last.pressed ?? null };
$ttblock$, '[]'::jsonb, '[]'::jsonb, '{}'::jsonb, true);
INSERT INTO public.auto_blocks (name, description, icon, category, kind, code, config_schema, output_schema, default_config, is_builtin)
VALUES ('[engine] tiktok_search_accounts', 'Tìm tài khoản TikTok theo từ khoá và đọc các thẻ tài khoản (chỉ đọc).', 'Users', 'tiktok', 'js', $ttblock$// Sinh từ scripts/tiktok/blocks/search-accounts.block.js (+ block-common.js, search-users.page.js), không sửa tay trong DB.
async function evaluateReady(script, waitMs, ...args) {
  const started = Date.now();
  for (;;) {
    let result;
    try {
      result = await page.evaluate(script, ...args);
    } catch (error) {
      if (Date.now() - started >= waitMs) throw error;
      await helpers.sleep(700, signal);
      continue;
    }
    if (!result || !result.pending) return result || {};
    if (Date.now() - started >= waitMs) {
      const out = Object.assign({}, result, { timedOut: true });
      delete out.pending;
      return out;
    }
    await helpers.sleep(700, signal);
  }
}
async function openReady(url, script, waitMs, ...args) {
  for (let attempt = 0; ; attempt++) {
    await page.open(url, waitMs);
    const started = Date.now();
    let blankSince = 0;
    for (;;) {
      let result;
      try {
        result = await page.evaluate(script, ...args);
      } catch (error) {
        if (Date.now() - started >= waitMs) throw error;
        await helpers.sleep(700, signal);
        continue;
      }
      if (!result || !result.pending) return result || {};
      if (attempt === 0) {
        let blank = false;
        try {
          blank = await page.evaluate("return document.readyState === 'complete' && !(document.body && document.body.childElementCount) && document.documentElement.outerHTML.length < 300;");
        } catch (error) {
          blank = false;
        }
        if (!blank) blankSince = 0;
        else if (!blankSince) blankSince = Date.now();
        else if (Date.now() - blankSince >= 5000) break;
      }
      if (Date.now() - started >= waitMs) {
        const out = Object.assign({}, result, { timedOut: true });
        delete out.pending;
        return out;
      }
      await helpers.sleep(700, signal);
    }
  }
}
async function scrollToBottom() {
  await page.evaluate("let n = document.querySelector('main'); while (n) { const st = getComputedStyle(n); if (/(auto|scroll)/.test(st.overflowY) && n.scrollHeight > n.clientHeight + 10) n.scrollTop = n.scrollHeight; n = n.parentElement; } window.scrollTo(0, document.body.scrollHeight); return true;");
}
async function tiktokSelectors() {
  const names = ['tiktok_captcha', 'tiktok_comment_icon', 'tiktok_comment_editor', 'tiktok_comment_post', 'tiktok_profile_video_item',
    'tiktok_search_video_item', 'tiktok_search_user_results', 'tiktok_like_icon'];
  const out = {};
  for (const name of names) out[name] = await helpers.element(name);
  return out;
}

// Tìm tài khoản TikTok theo từ khoá (trang /search/user của TikTok) và đọc thẻ tài khoản; cuộn thêm tới khi đủ `want` tài khoản hoặc hết lượt
// cuộn. Chỉ đọc. input: keyword, want, maxScrolls, waitMs.
const keyword = String(input.keyword || '').replace(/\s+/g, ' ').trim();
if (!keyword) throw new Error('Thiếu từ khoá');
const waitMs = Number(input.waitMs) || 30000;
const want = Math.max(1, Math.min(Number(input.want) || 10, 100));
const maxScrolls = Math.max(0, Math.min(Number(input.maxScrolls) || 3, 8));
const sel = await tiktokSelectors();
let result = await openReady('https://www.tiktok.com/search/user?q=' + encodeURIComponent(keyword), "const SEL = (__args && __args[0]) || {};\nfunction delay(ms) { return new Promise(resolve => setTimeout(resolve, ms)); }\nfunction norm(value) { return value == null ? '' : String(value).replace(/\\s+/g, ' ').trim(); }\nfunction isXpath(selector) { return /^\\s*(\\/|\\(|\\.\\/)/.test(String(selector || '')); }\nfunction findAll(selector, context) {\n  const root = context || document;\n  if (!selector) return [];\n  if (isXpath(selector)) {\n    const out = [];\n    const snap = document.evaluate(selector, root, null, XPathResult.ORDERED_NODE_SNAPSHOT_TYPE, null);\n    for (let i = 0; i < snap.snapshotLength; i++) out.push(snap.snapshotItem(i));\n    return out;\n  }\n  return Array.from(root.querySelectorAll(selector));\n}\nfunction findOne(selector, context) { return findAll(selector, context)[0] || null; }\nfunction visible(el) {\n  if (!el) return false;\n  const style = window.getComputedStyle(el);\n  if (style.display === 'none' || style.visibility === 'hidden') return false;\n  const rect = el.getBoundingClientRect();\n  return rect.width > 0 && rect.height > 0;\n}\nfunction inViewport(el) {\n  if (!visible(el)) return false;\n  const rect = el.getBoundingClientRect();\n  return rect.bottom > 0 && rect.top < (window.innerHeight || 800);\n}\nfunction scope() {\n  const node = document.getElementById('__UNIVERSAL_DATA_FOR_REHYDRATION__');\n  if (!node) return null;\n  try { return JSON.parse(node.textContent || '{}').__DEFAULT_SCOPE__ || null; } catch (e) { return null; }\n}\nfunction loggedInUser(data) {\n  const ctx = data && data['webapp.app-context'];\n  if (!ctx) return null;\n  return ctx.user && ctx.user.uniqueId ? String(ctx.user.uniqueId) : '';\n}\nfunction isChallenge() {\n  if (findAll(SEL.tiktok_captcha).some(visible)) return true;\n  return /captcha|verify to continue|xác minh để tiếp tục/i.test(document.title || '');\n}\nfunction isErrorPage() {\n  const main = document.querySelector('main') || document.body;\n  const text = norm(main && main.innerText).slice(0, 4000);\n  return /Something went wrong|Đã xảy ra lỗi|Có lỗi xảy ra/i.test(text) && !!Array.from(document.querySelectorAll('button')).find(b => /Thử lại|Refresh|Try again|Làm mới/i.test(norm(b.innerText)));\n}\nfunction parseCount(text) {\n  const raw = norm(text).replace(/\\s/g, '').toUpperCase();\n  const match = raw.match(/^([\\d.,]+)(K|M|B|N|TR|T|TỶ)?/);\n  if (!match) return null;\n  let num = match[1];\n  if (match[2]) num = num.replace(',', '.');\n  else num = num.replace(/[.,]/g, '');\n  const value = Number(num);\n  if (!Number.isFinite(value)) return null;\n  const mult = { K: 1e3, N: 1e3, M: 1e6, TR: 1e6, B: 1e9, T: 1e9, 'TỶ': 1e9 }[match[2] || ''] || 1;\n  return Math.round(value * mult);\n}\nfunction videoRef(href) {\n  const match = String(href || '').match(/\\/@([^/?#]+)\\/(video|photo)\\/(\\d{8,25})/);\n  return match ? { username: decodeURIComponent(match[1]).toLowerCase(), id: match[3], kind: match[2] } : null;\n}\n\nif (isChallenge()) return { state: 'challenge' };\nconst data = scope();\nconst self = loggedInUser(data);\nconst box = findOne(SEL.tiktok_search_user_results);\nconst links = box ? Array.from(box.querySelectorAll('a[href]')) : [];\nconst accounts = [];\nconst seen = new Set();\nfor (const link of links) {\n  const match = String(link.getAttribute('href') || '').match(/^(?:https:\\/\\/www\\.tiktok\\.com)?\\/@([^/?#]+)\\/?(?:[?#].*)?$/);\n  if (!match) continue;\n  let username = '';\n  try { username = decodeURIComponent(match[1]).toLowerCase(); } catch (e) { continue; }\n  if (!/^[a-z0-9_.]{2,24}$/.test(username) || seen.has(username)) continue;\n  seen.add(username);\n  const text = norm(link.innerText);\n  const followers = text.match(/([\\d.,]+\\s*(?:K|M|B|N|Tr)?)\\s*(?:Follower|người theo dõi)/i);\n  accounts.push({ username, url: 'https://www.tiktok.com/@' + username, text: text.slice(0, 200), followers: followers ? parseCount(followers[1]) : null });\n}\nif (!accounts.length) {\n  const text = norm((document.querySelector('main') || document.body).innerText).slice(0, 3000);\n  if (/Không tìm thấy kết quả|No results found|Không có kết quả/i.test(text)) return { state: 'ok', self, accounts: [] };\n  if (isErrorPage()) return { state: 'error_page', self };\n  return { pending: true, self };\n}\nreturn { state: 'ok', self, accounts };\n", waitMs, sel);
for (let i = 0; i < maxScrolls && result.state === 'ok' && (result.accounts || []).length < want && (result.accounts || []).length > 0; i++) {
  const before = result.accounts.length;
  await scrollToBottom();
  await helpers.sleep(2500, signal);
  result = await evaluateReady("const SEL = (__args && __args[0]) || {};\nfunction delay(ms) { return new Promise(resolve => setTimeout(resolve, ms)); }\nfunction norm(value) { return value == null ? '' : String(value).replace(/\\s+/g, ' ').trim(); }\nfunction isXpath(selector) { return /^\\s*(\\/|\\(|\\.\\/)/.test(String(selector || '')); }\nfunction findAll(selector, context) {\n  const root = context || document;\n  if (!selector) return [];\n  if (isXpath(selector)) {\n    const out = [];\n    const snap = document.evaluate(selector, root, null, XPathResult.ORDERED_NODE_SNAPSHOT_TYPE, null);\n    for (let i = 0; i < snap.snapshotLength; i++) out.push(snap.snapshotItem(i));\n    return out;\n  }\n  return Array.from(root.querySelectorAll(selector));\n}\nfunction findOne(selector, context) { return findAll(selector, context)[0] || null; }\nfunction visible(el) {\n  if (!el) return false;\n  const style = window.getComputedStyle(el);\n  if (style.display === 'none' || style.visibility === 'hidden') return false;\n  const rect = el.getBoundingClientRect();\n  return rect.width > 0 && rect.height > 0;\n}\nfunction inViewport(el) {\n  if (!visible(el)) return false;\n  const rect = el.getBoundingClientRect();\n  return rect.bottom > 0 && rect.top < (window.innerHeight || 800);\n}\nfunction scope() {\n  const node = document.getElementById('__UNIVERSAL_DATA_FOR_REHYDRATION__');\n  if (!node) return null;\n  try { return JSON.parse(node.textContent || '{}').__DEFAULT_SCOPE__ || null; } catch (e) { return null; }\n}\nfunction loggedInUser(data) {\n  const ctx = data && data['webapp.app-context'];\n  if (!ctx) return null;\n  return ctx.user && ctx.user.uniqueId ? String(ctx.user.uniqueId) : '';\n}\nfunction isChallenge() {\n  if (findAll(SEL.tiktok_captcha).some(visible)) return true;\n  return /captcha|verify to continue|xác minh để tiếp tục/i.test(document.title || '');\n}\nfunction isErrorPage() {\n  const main = document.querySelector('main') || document.body;\n  const text = norm(main && main.innerText).slice(0, 4000);\n  return /Something went wrong|Đã xảy ra lỗi|Có lỗi xảy ra/i.test(text) && !!Array.from(document.querySelectorAll('button')).find(b => /Thử lại|Refresh|Try again|Làm mới/i.test(norm(b.innerText)));\n}\nfunction parseCount(text) {\n  const raw = norm(text).replace(/\\s/g, '').toUpperCase();\n  const match = raw.match(/^([\\d.,]+)(K|M|B|N|TR|T|TỶ)?/);\n  if (!match) return null;\n  let num = match[1];\n  if (match[2]) num = num.replace(',', '.');\n  else num = num.replace(/[.,]/g, '');\n  const value = Number(num);\n  if (!Number.isFinite(value)) return null;\n  const mult = { K: 1e3, N: 1e3, M: 1e6, TR: 1e6, B: 1e9, T: 1e9, 'TỶ': 1e9 }[match[2] || ''] || 1;\n  return Math.round(value * mult);\n}\nfunction videoRef(href) {\n  const match = String(href || '').match(/\\/@([^/?#]+)\\/(video|photo)\\/(\\d{8,25})/);\n  return match ? { username: decodeURIComponent(match[1]).toLowerCase(), id: match[3], kind: match[2] } : null;\n}\n\nif (isChallenge()) return { state: 'challenge' };\nconst data = scope();\nconst self = loggedInUser(data);\nconst box = findOne(SEL.tiktok_search_user_results);\nconst links = box ? Array.from(box.querySelectorAll('a[href]')) : [];\nconst accounts = [];\nconst seen = new Set();\nfor (const link of links) {\n  const match = String(link.getAttribute('href') || '').match(/^(?:https:\\/\\/www\\.tiktok\\.com)?\\/@([^/?#]+)\\/?(?:[?#].*)?$/);\n  if (!match) continue;\n  let username = '';\n  try { username = decodeURIComponent(match[1]).toLowerCase(); } catch (e) { continue; }\n  if (!/^[a-z0-9_.]{2,24}$/.test(username) || seen.has(username)) continue;\n  seen.add(username);\n  const text = norm(link.innerText);\n  const followers = text.match(/([\\d.,]+\\s*(?:K|M|B|N|Tr)?)\\s*(?:Follower|người theo dõi)/i);\n  accounts.push({ username, url: 'https://www.tiktok.com/@' + username, text: text.slice(0, 200), followers: followers ? parseCount(followers[1]) : null });\n}\nif (!accounts.length) {\n  const text = norm((document.querySelector('main') || document.body).innerText).slice(0, 3000);\n  if (/Không tìm thấy kết quả|No results found|Không có kết quả/i.test(text)) return { state: 'ok', self, accounts: [] };\n  if (isErrorPage()) return { state: 'error_page', self };\n  return { pending: true, self };\n}\nreturn { state: 'ok', self, accounts };\n", 8000, sel);
  if ((result.accounts || []).length <= before) break;
}
return Object.assign({ keyword }, result);
$ttblock$, '[]'::jsonb, '[]'::jsonb, '{}'::jsonb, true);
INSERT INTO public.auto_blocks (name, description, icon, category, kind, code, config_schema, output_schema, default_config, is_builtin)
VALUES ('[engine] tiktok_open_video', 'Mở trang một video TikTok, đọc caption, thời điểm đăng, trạng thái comment và chủ video (chỉ đọc).', 'Video', 'tiktok', 'js', $ttblock$// Sinh từ scripts/tiktok/blocks/open-video.block.js (+ block-common.js, video.page.js), không sửa tay trong DB.
async function evaluateReady(script, waitMs, ...args) {
  const started = Date.now();
  for (;;) {
    let result;
    try {
      result = await page.evaluate(script, ...args);
    } catch (error) {
      if (Date.now() - started >= waitMs) throw error;
      await helpers.sleep(700, signal);
      continue;
    }
    if (!result || !result.pending) return result || {};
    if (Date.now() - started >= waitMs) {
      const out = Object.assign({}, result, { timedOut: true });
      delete out.pending;
      return out;
    }
    await helpers.sleep(700, signal);
  }
}
async function openReady(url, script, waitMs, ...args) {
  for (let attempt = 0; ; attempt++) {
    await page.open(url, waitMs);
    const started = Date.now();
    let blankSince = 0;
    for (;;) {
      let result;
      try {
        result = await page.evaluate(script, ...args);
      } catch (error) {
        if (Date.now() - started >= waitMs) throw error;
        await helpers.sleep(700, signal);
        continue;
      }
      if (!result || !result.pending) return result || {};
      if (attempt === 0) {
        let blank = false;
        try {
          blank = await page.evaluate("return document.readyState === 'complete' && !(document.body && document.body.childElementCount) && document.documentElement.outerHTML.length < 300;");
        } catch (error) {
          blank = false;
        }
        if (!blank) blankSince = 0;
        else if (!blankSince) blankSince = Date.now();
        else if (Date.now() - blankSince >= 5000) break;
      }
      if (Date.now() - started >= waitMs) {
        const out = Object.assign({}, result, { timedOut: true });
        delete out.pending;
        return out;
      }
      await helpers.sleep(700, signal);
    }
  }
}
async function scrollToBottom() {
  await page.evaluate("let n = document.querySelector('main'); while (n) { const st = getComputedStyle(n); if (/(auto|scroll)/.test(st.overflowY) && n.scrollHeight > n.clientHeight + 10) n.scrollTop = n.scrollHeight; n = n.parentElement; } window.scrollTo(0, document.body.scrollHeight); return true;");
}
async function tiktokSelectors() {
  const names = ['tiktok_captcha', 'tiktok_comment_icon', 'tiktok_comment_editor', 'tiktok_comment_post', 'tiktok_profile_video_item',
    'tiktok_search_video_item', 'tiktok_search_user_results', 'tiktok_like_icon'];
  const out = {};
  for (const name of names) out[name] = await helpers.element(name);
  return out;
}

// Mở trang một video TikTok và đọc thông tin của video + chủ video (chỉ đọc). input: url, videoId, waitMs.
const url = String(input.url || '').trim();
if (!/^https:\/\/www\.tiktok\.com\/@[^/]+\/(video|photo)\/\d+/.test(url)) throw new Error('Link video TikTok không hợp lệ');
const waitMs = Number(input.waitMs) || 30000;
const sel = await tiktokSelectors();
const result = await openReady(url, "const SEL = (__args && __args[0]) || {};\nfunction delay(ms) { return new Promise(resolve => setTimeout(resolve, ms)); }\nfunction norm(value) { return value == null ? '' : String(value).replace(/\\s+/g, ' ').trim(); }\nfunction isXpath(selector) { return /^\\s*(\\/|\\(|\\.\\/)/.test(String(selector || '')); }\nfunction findAll(selector, context) {\n  const root = context || document;\n  if (!selector) return [];\n  if (isXpath(selector)) {\n    const out = [];\n    const snap = document.evaluate(selector, root, null, XPathResult.ORDERED_NODE_SNAPSHOT_TYPE, null);\n    for (let i = 0; i < snap.snapshotLength; i++) out.push(snap.snapshotItem(i));\n    return out;\n  }\n  return Array.from(root.querySelectorAll(selector));\n}\nfunction findOne(selector, context) { return findAll(selector, context)[0] || null; }\nfunction visible(el) {\n  if (!el) return false;\n  const style = window.getComputedStyle(el);\n  if (style.display === 'none' || style.visibility === 'hidden') return false;\n  const rect = el.getBoundingClientRect();\n  return rect.width > 0 && rect.height > 0;\n}\nfunction inViewport(el) {\n  if (!visible(el)) return false;\n  const rect = el.getBoundingClientRect();\n  return rect.bottom > 0 && rect.top < (window.innerHeight || 800);\n}\nfunction scope() {\n  const node = document.getElementById('__UNIVERSAL_DATA_FOR_REHYDRATION__');\n  if (!node) return null;\n  try { return JSON.parse(node.textContent || '{}').__DEFAULT_SCOPE__ || null; } catch (e) { return null; }\n}\nfunction loggedInUser(data) {\n  const ctx = data && data['webapp.app-context'];\n  if (!ctx) return null;\n  return ctx.user && ctx.user.uniqueId ? String(ctx.user.uniqueId) : '';\n}\nfunction isChallenge() {\n  if (findAll(SEL.tiktok_captcha).some(visible)) return true;\n  return /captcha|verify to continue|xác minh để tiếp tục/i.test(document.title || '');\n}\nfunction isErrorPage() {\n  const main = document.querySelector('main') || document.body;\n  const text = norm(main && main.innerText).slice(0, 4000);\n  return /Something went wrong|Đã xảy ra lỗi|Có lỗi xảy ra/i.test(text) && !!Array.from(document.querySelectorAll('button')).find(b => /Thử lại|Refresh|Try again|Làm mới/i.test(norm(b.innerText)));\n}\nfunction parseCount(text) {\n  const raw = norm(text).replace(/\\s/g, '').toUpperCase();\n  const match = raw.match(/^([\\d.,]+)(K|M|B|N|TR|T|TỶ)?/);\n  if (!match) return null;\n  let num = match[1];\n  if (match[2]) num = num.replace(',', '.');\n  else num = num.replace(/[.,]/g, '');\n  const value = Number(num);\n  if (!Number.isFinite(value)) return null;\n  const mult = { K: 1e3, N: 1e3, M: 1e6, TR: 1e6, B: 1e9, T: 1e9, 'TỶ': 1e9 }[match[2] || ''] || 1;\n  return Math.round(value * mult);\n}\nfunction videoRef(href) {\n  const match = String(href || '').match(/\\/@([^/?#]+)\\/(video|photo)\\/(\\d{8,25})/);\n  return match ? { username: decodeURIComponent(match[1]).toLowerCase(), id: match[3], kind: match[2] } : null;\n}\n\nconst wantId = String(__args[1] || '');\nif (isChallenge()) return { state: 'challenge' };\nconst data = scope();\nif (!data) return { pending: true };\nconst self = loggedInUser(data);\nconst detail = data['webapp.video-detail'];\nif (!detail) return isErrorPage() ? { state: 'error_page', self } : { pending: true, self };\nif (detail.statusCode && detail.statusCode !== 0) return { state: 'not_found', statusCode: detail.statusCode, self };\nconst item = detail.itemInfo && detail.itemInfo.itemStruct;\nif (!item || !item.id) return { state: 'not_found', self };\nif (wantId && String(item.id) !== wantId) return { pending: true, self };\nconst author = item.author || {};\nconst stats = item.stats || item.statsV2 || {};\nconst authorStats = item.authorStats || item.authorStatsV2 || {};\nreturn {\n  state: item.privateItem === true ? 'private' : 'ok', self,\n  video: {\n    id: String(item.id), desc: String(item.desc || '').slice(0, 2000), createTime: Number(item.createTime) || null,\n    views: Number(stats.playCount) || 0, comments: Number(stats.commentCount) || 0,\n    commentStatus: Number(item.itemCommentStatus) || 0, isAd: item.isAd === true, forFriend: item.forFriend === true, digged: item.digged === true,\n    author: { uniqueId: String(author.uniqueId || ''), nickname: norm(author.nickname), signature: String(author.signature || '').slice(0, 1000),\n      commentSetting: Number(author.commentSetting) || 0, followerCount: Number(authorStats.followerCount) || 0,\n      videoCount: authorStats.videoCount == null ? null : Number(authorStats.videoCount) || 0,\n      bioLink: String((author.bioLink && author.bioLink.link) || '').slice(0, 500) }\n  }\n};\n", waitMs, sel, String(input.videoId || ''));
return Object.assign({ url }, result);
$ttblock$, '[]'::jsonb, '[]'::jsonb, '{}'::jsonb, true);
INSERT INTO public.auto_blocks (name, description, icon, category, kind, code, config_schema, output_schema, default_config, is_builtin)
VALUES ('[engine] tiktok_comment_type', 'Mở khung comment của video đang xem và gõ nội dung (chưa bấm Đăng).', 'MessageSquare', 'tiktok', 'js', $ttblock$// Sinh từ scripts/tiktok/blocks/comment-type.block.js (+ block-common.js, comment-open.page.js, comment-read.page.js), không sửa tay trong DB.
async function evaluateReady(script, waitMs, ...args) {
  const started = Date.now();
  for (;;) {
    let result;
    try {
      result = await page.evaluate(script, ...args);
    } catch (error) {
      if (Date.now() - started >= waitMs) throw error;
      await helpers.sleep(700, signal);
      continue;
    }
    if (!result || !result.pending) return result || {};
    if (Date.now() - started >= waitMs) {
      const out = Object.assign({}, result, { timedOut: true });
      delete out.pending;
      return out;
    }
    await helpers.sleep(700, signal);
  }
}
async function openReady(url, script, waitMs, ...args) {
  for (let attempt = 0; ; attempt++) {
    await page.open(url, waitMs);
    const started = Date.now();
    let blankSince = 0;
    for (;;) {
      let result;
      try {
        result = await page.evaluate(script, ...args);
      } catch (error) {
        if (Date.now() - started >= waitMs) throw error;
        await helpers.sleep(700, signal);
        continue;
      }
      if (!result || !result.pending) return result || {};
      if (attempt === 0) {
        let blank = false;
        try {
          blank = await page.evaluate("return document.readyState === 'complete' && !(document.body && document.body.childElementCount) && document.documentElement.outerHTML.length < 300;");
        } catch (error) {
          blank = false;
        }
        if (!blank) blankSince = 0;
        else if (!blankSince) blankSince = Date.now();
        else if (Date.now() - blankSince >= 5000) break;
      }
      if (Date.now() - started >= waitMs) {
        const out = Object.assign({}, result, { timedOut: true });
        delete out.pending;
        return out;
      }
      await helpers.sleep(700, signal);
    }
  }
}
async function scrollToBottom() {
  await page.evaluate("let n = document.querySelector('main'); while (n) { const st = getComputedStyle(n); if (/(auto|scroll)/.test(st.overflowY) && n.scrollHeight > n.clientHeight + 10) n.scrollTop = n.scrollHeight; n = n.parentElement; } window.scrollTo(0, document.body.scrollHeight); return true;");
}
async function tiktokSelectors() {
  const names = ['tiktok_captcha', 'tiktok_comment_icon', 'tiktok_comment_editor', 'tiktok_comment_post', 'tiktok_profile_video_item',
    'tiktok_search_video_item', 'tiktok_search_user_results', 'tiktok_like_icon'];
  const out = {};
  for (const name of names) out[name] = await helpers.element(name);
  return out;
}

// Gõ nội dung comment vào video đang mở (chưa bấm Đăng). Gõ bằng bàn phím của trình duyệt (page.insertText) sau khi focus ô nhập:
// document.execCommand / page.type làm sập khung comment của TikTok (đợt 0, 11/12/2026). input: text (một dòng), waitMs.
const text = String(input.text || '').replace(/\s+/g, ' ').trim();
if (!text) throw new Error('Thiếu nội dung comment');
const waitMs = Number(input.waitMs) || 20000;
const sel = await tiktokSelectors();
// TikTok có lúc tự tải lại trang video ngay sau khi mở (đo 11/12/2026: "Execution context was destroyed" lúc đọc lại ô nhập): làm lại từ
// bước mở khung comment, tối đa một lần. Lần làm lại thấy ô đã có đúng nội dung (trang không tải lại chữ) thì không gõ thêm.
const navigationError = error => /Execution context was destroyed|Cannot find context|context.*destroyed|navigat/i.test(String((error && error.message) || error));
async function typeOnce(retry) {
  const opened = await evaluateReady("const SEL = (__args && __args[0]) || {};\nfunction delay(ms) { return new Promise(resolve => setTimeout(resolve, ms)); }\nfunction norm(value) { return value == null ? '' : String(value).replace(/\\s+/g, ' ').trim(); }\nfunction isXpath(selector) { return /^\\s*(\\/|\\(|\\.\\/)/.test(String(selector || '')); }\nfunction findAll(selector, context) {\n  const root = context || document;\n  if (!selector) return [];\n  if (isXpath(selector)) {\n    const out = [];\n    const snap = document.evaluate(selector, root, null, XPathResult.ORDERED_NODE_SNAPSHOT_TYPE, null);\n    for (let i = 0; i < snap.snapshotLength; i++) out.push(snap.snapshotItem(i));\n    return out;\n  }\n  return Array.from(root.querySelectorAll(selector));\n}\nfunction findOne(selector, context) { return findAll(selector, context)[0] || null; }\nfunction visible(el) {\n  if (!el) return false;\n  const style = window.getComputedStyle(el);\n  if (style.display === 'none' || style.visibility === 'hidden') return false;\n  const rect = el.getBoundingClientRect();\n  return rect.width > 0 && rect.height > 0;\n}\nfunction inViewport(el) {\n  if (!visible(el)) return false;\n  const rect = el.getBoundingClientRect();\n  return rect.bottom > 0 && rect.top < (window.innerHeight || 800);\n}\nfunction scope() {\n  const node = document.getElementById('__UNIVERSAL_DATA_FOR_REHYDRATION__');\n  if (!node) return null;\n  try { return JSON.parse(node.textContent || '{}').__DEFAULT_SCOPE__ || null; } catch (e) { return null; }\n}\nfunction loggedInUser(data) {\n  const ctx = data && data['webapp.app-context'];\n  if (!ctx) return null;\n  return ctx.user && ctx.user.uniqueId ? String(ctx.user.uniqueId) : '';\n}\nfunction isChallenge() {\n  if (findAll(SEL.tiktok_captcha).some(visible)) return true;\n  return /captcha|verify to continue|xác minh để tiếp tục/i.test(document.title || '');\n}\nfunction isErrorPage() {\n  const main = document.querySelector('main') || document.body;\n  const text = norm(main && main.innerText).slice(0, 4000);\n  return /Something went wrong|Đã xảy ra lỗi|Có lỗi xảy ra/i.test(text) && !!Array.from(document.querySelectorAll('button')).find(b => /Thử lại|Refresh|Try again|Làm mới/i.test(norm(b.innerText)));\n}\nfunction parseCount(text) {\n  const raw = norm(text).replace(/\\s/g, '').toUpperCase();\n  const match = raw.match(/^([\\d.,]+)(K|M|B|N|TR|T|TỶ)?/);\n  if (!match) return null;\n  let num = match[1];\n  if (match[2]) num = num.replace(',', '.');\n  else num = num.replace(/[.,]/g, '');\n  const value = Number(num);\n  if (!Number.isFinite(value)) return null;\n  const mult = { K: 1e3, N: 1e3, M: 1e6, TR: 1e6, B: 1e9, T: 1e9, 'TỶ': 1e9 }[match[2] || ''] || 1;\n  return Math.round(value * mult);\n}\nfunction videoRef(href) {\n  const match = String(href || '').match(/\\/@([^/?#]+)\\/(video|photo)\\/(\\d{8,25})/);\n  return match ? { username: decodeURIComponent(match[1]).toLowerCase(), id: match[3], kind: match[2] } : null;\n}\n\nif (isChallenge()) return { state: 'challenge' };\nconst data = scope();\nconst self = loggedInUser(data);\nif (self === '') return { state: 'login_required' };\nconst disabledText = () => {\n  const text = norm((document.querySelector('[class*=\"CommentList\"], [class*=\"comment-list\"], main') || document.body).innerText).slice(0, 6000);\n  return /Bình luận (?:đã bị|bị) tắt|đã tắt bình luận|Comments are turned off|turned off commenting|Chỉ bạn bè mới có thể bình luận|Only friends can comment/i.test(text);\n};\nlet editor = findAll(SEL.tiktok_comment_editor).find(visible);\nif (!editor) {\n  if (disabledText()) return { state: 'disabled' };\n  const icon = findAll(SEL.tiktok_comment_icon).find(inViewport);\n  if (!icon) return { pending: true, reason: 'no_button' };\n  if (!window.__akaTtOpenedAt || Date.now() - window.__akaTtOpenedAt > 4000) {\n    window.__akaTtOpenedAt = Date.now();\n    const button = icon.tagName === 'BUTTON' ? icon : (icon.querySelector('button') || icon);\n    button.click();\n  }\n  return { pending: true, reason: 'no_editor' };\n}\nif (norm(editor.innerText)) return { state: 'ok', ready: false, reason: 'not_empty', text: norm(editor.innerText).slice(0, 200) };\nconst focused = () => document.activeElement === editor || editor.contains(document.activeElement);\neditor.focus();\nif (!focused()) { editor.click(); editor.focus(); }\nif (!focused()) return { pending: true, reason: 'not_focused' };\nreturn { state: 'ok', ready: true, self };\n", waitMs, sel);
  const alreadyTyped = retry && opened.state === 'ok' && opened.reason === 'not_empty' && opened.text === text.slice(0, 200);
  if (!alreadyTyped) {
    if (opened.state !== 'ok' || opened.ready !== true) return Object.assign({ ready: false }, opened);
    await page.insertText(text);
  }
  let read = {};
  for (let i = 0; i < 6; i++) {
    await helpers.sleep(400, signal);
    read = await page.evaluate("const SEL = (__args && __args[0]) || {};\nfunction delay(ms) { return new Promise(resolve => setTimeout(resolve, ms)); }\nfunction norm(value) { return value == null ? '' : String(value).replace(/\\s+/g, ' ').trim(); }\nfunction isXpath(selector) { return /^\\s*(\\/|\\(|\\.\\/)/.test(String(selector || '')); }\nfunction findAll(selector, context) {\n  const root = context || document;\n  if (!selector) return [];\n  if (isXpath(selector)) {\n    const out = [];\n    const snap = document.evaluate(selector, root, null, XPathResult.ORDERED_NODE_SNAPSHOT_TYPE, null);\n    for (let i = 0; i < snap.snapshotLength; i++) out.push(snap.snapshotItem(i));\n    return out;\n  }\n  return Array.from(root.querySelectorAll(selector));\n}\nfunction findOne(selector, context) { return findAll(selector, context)[0] || null; }\nfunction visible(el) {\n  if (!el) return false;\n  const style = window.getComputedStyle(el);\n  if (style.display === 'none' || style.visibility === 'hidden') return false;\n  const rect = el.getBoundingClientRect();\n  return rect.width > 0 && rect.height > 0;\n}\nfunction inViewport(el) {\n  if (!visible(el)) return false;\n  const rect = el.getBoundingClientRect();\n  return rect.bottom > 0 && rect.top < (window.innerHeight || 800);\n}\nfunction scope() {\n  const node = document.getElementById('__UNIVERSAL_DATA_FOR_REHYDRATION__');\n  if (!node) return null;\n  try { return JSON.parse(node.textContent || '{}').__DEFAULT_SCOPE__ || null; } catch (e) { return null; }\n}\nfunction loggedInUser(data) {\n  const ctx = data && data['webapp.app-context'];\n  if (!ctx) return null;\n  return ctx.user && ctx.user.uniqueId ? String(ctx.user.uniqueId) : '';\n}\nfunction isChallenge() {\n  if (findAll(SEL.tiktok_captcha).some(visible)) return true;\n  return /captcha|verify to continue|xác minh để tiếp tục/i.test(document.title || '');\n}\nfunction isErrorPage() {\n  const main = document.querySelector('main') || document.body;\n  const text = norm(main && main.innerText).slice(0, 4000);\n  return /Something went wrong|Đã xảy ra lỗi|Có lỗi xảy ra/i.test(text) && !!Array.from(document.querySelectorAll('button')).find(b => /Thử lại|Refresh|Try again|Làm mới/i.test(norm(b.innerText)));\n}\nfunction parseCount(text) {\n  const raw = norm(text).replace(/\\s/g, '').toUpperCase();\n  const match = raw.match(/^([\\d.,]+)(K|M|B|N|TR|T|TỶ)?/);\n  if (!match) return null;\n  let num = match[1];\n  if (match[2]) num = num.replace(',', '.');\n  else num = num.replace(/[.,]/g, '');\n  const value = Number(num);\n  if (!Number.isFinite(value)) return null;\n  const mult = { K: 1e3, N: 1e3, M: 1e6, TR: 1e6, B: 1e9, T: 1e9, 'TỶ': 1e9 }[match[2] || ''] || 1;\n  return Math.round(value * mult);\n}\nfunction videoRef(href) {\n  const match = String(href || '').match(/\\/@([^/?#]+)\\/(video|photo)\\/(\\d{8,25})/);\n  return match ? { username: decodeURIComponent(match[1]).toLowerCase(), id: match[3], kind: match[2] } : null;\n}\n\nconst editor = findAll(SEL.tiktok_comment_editor).find(visible);\nif (!editor) return { found: false };\nconst post = findAll(SEL.tiktok_comment_post).find(visible);\nreturn { found: true, text: norm(editor.innerText), postEnabled: !!post && !post.disabled && post.getAttribute('aria-disabled') !== 'true' };\n", sel);
    if (read.found && read.text === text) break;
  }
  // Chữ không vào ô (ô vẫn trống, gặp 11/12/2026 khi trang vừa dựng lại khung comment): mở lại khung, gõ thêm một lần.
  if (!alreadyTyped && read.found && !read.text) {
    const again = await evaluateReady("const SEL = (__args && __args[0]) || {};\nfunction delay(ms) { return new Promise(resolve => setTimeout(resolve, ms)); }\nfunction norm(value) { return value == null ? '' : String(value).replace(/\\s+/g, ' ').trim(); }\nfunction isXpath(selector) { return /^\\s*(\\/|\\(|\\.\\/)/.test(String(selector || '')); }\nfunction findAll(selector, context) {\n  const root = context || document;\n  if (!selector) return [];\n  if (isXpath(selector)) {\n    const out = [];\n    const snap = document.evaluate(selector, root, null, XPathResult.ORDERED_NODE_SNAPSHOT_TYPE, null);\n    for (let i = 0; i < snap.snapshotLength; i++) out.push(snap.snapshotItem(i));\n    return out;\n  }\n  return Array.from(root.querySelectorAll(selector));\n}\nfunction findOne(selector, context) { return findAll(selector, context)[0] || null; }\nfunction visible(el) {\n  if (!el) return false;\n  const style = window.getComputedStyle(el);\n  if (style.display === 'none' || style.visibility === 'hidden') return false;\n  const rect = el.getBoundingClientRect();\n  return rect.width > 0 && rect.height > 0;\n}\nfunction inViewport(el) {\n  if (!visible(el)) return false;\n  const rect = el.getBoundingClientRect();\n  return rect.bottom > 0 && rect.top < (window.innerHeight || 800);\n}\nfunction scope() {\n  const node = document.getElementById('__UNIVERSAL_DATA_FOR_REHYDRATION__');\n  if (!node) return null;\n  try { return JSON.parse(node.textContent || '{}').__DEFAULT_SCOPE__ || null; } catch (e) { return null; }\n}\nfunction loggedInUser(data) {\n  const ctx = data && data['webapp.app-context'];\n  if (!ctx) return null;\n  return ctx.user && ctx.user.uniqueId ? String(ctx.user.uniqueId) : '';\n}\nfunction isChallenge() {\n  if (findAll(SEL.tiktok_captcha).some(visible)) return true;\n  return /captcha|verify to continue|xác minh để tiếp tục/i.test(document.title || '');\n}\nfunction isErrorPage() {\n  const main = document.querySelector('main') || document.body;\n  const text = norm(main && main.innerText).slice(0, 4000);\n  return /Something went wrong|Đã xảy ra lỗi|Có lỗi xảy ra/i.test(text) && !!Array.from(document.querySelectorAll('button')).find(b => /Thử lại|Refresh|Try again|Làm mới/i.test(norm(b.innerText)));\n}\nfunction parseCount(text) {\n  const raw = norm(text).replace(/\\s/g, '').toUpperCase();\n  const match = raw.match(/^([\\d.,]+)(K|M|B|N|TR|T|TỶ)?/);\n  if (!match) return null;\n  let num = match[1];\n  if (match[2]) num = num.replace(',', '.');\n  else num = num.replace(/[.,]/g, '');\n  const value = Number(num);\n  if (!Number.isFinite(value)) return null;\n  const mult = { K: 1e3, N: 1e3, M: 1e6, TR: 1e6, B: 1e9, T: 1e9, 'TỶ': 1e9 }[match[2] || ''] || 1;\n  return Math.round(value * mult);\n}\nfunction videoRef(href) {\n  const match = String(href || '').match(/\\/@([^/?#]+)\\/(video|photo)\\/(\\d{8,25})/);\n  return match ? { username: decodeURIComponent(match[1]).toLowerCase(), id: match[3], kind: match[2] } : null;\n}\n\nif (isChallenge()) return { state: 'challenge' };\nconst data = scope();\nconst self = loggedInUser(data);\nif (self === '') return { state: 'login_required' };\nconst disabledText = () => {\n  const text = norm((document.querySelector('[class*=\"CommentList\"], [class*=\"comment-list\"], main') || document.body).innerText).slice(0, 6000);\n  return /Bình luận (?:đã bị|bị) tắt|đã tắt bình luận|Comments are turned off|turned off commenting|Chỉ bạn bè mới có thể bình luận|Only friends can comment/i.test(text);\n};\nlet editor = findAll(SEL.tiktok_comment_editor).find(visible);\nif (!editor) {\n  if (disabledText()) return { state: 'disabled' };\n  const icon = findAll(SEL.tiktok_comment_icon).find(inViewport);\n  if (!icon) return { pending: true, reason: 'no_button' };\n  if (!window.__akaTtOpenedAt || Date.now() - window.__akaTtOpenedAt > 4000) {\n    window.__akaTtOpenedAt = Date.now();\n    const button = icon.tagName === 'BUTTON' ? icon : (icon.querySelector('button') || icon);\n    button.click();\n  }\n  return { pending: true, reason: 'no_editor' };\n}\nif (norm(editor.innerText)) return { state: 'ok', ready: false, reason: 'not_empty', text: norm(editor.innerText).slice(0, 200) };\nconst focused = () => document.activeElement === editor || editor.contains(document.activeElement);\neditor.focus();\nif (!focused()) { editor.click(); editor.focus(); }\nif (!focused()) return { pending: true, reason: 'not_focused' };\nreturn { state: 'ok', ready: true, self };\n", waitMs, sel);
    if (again.state === 'ok' && again.ready === true) {
      await page.insertText(text);
      for (let i = 0; i < 6; i++) {
        await helpers.sleep(400, signal);
        read = await page.evaluate("const SEL = (__args && __args[0]) || {};\nfunction delay(ms) { return new Promise(resolve => setTimeout(resolve, ms)); }\nfunction norm(value) { return value == null ? '' : String(value).replace(/\\s+/g, ' ').trim(); }\nfunction isXpath(selector) { return /^\\s*(\\/|\\(|\\.\\/)/.test(String(selector || '')); }\nfunction findAll(selector, context) {\n  const root = context || document;\n  if (!selector) return [];\n  if (isXpath(selector)) {\n    const out = [];\n    const snap = document.evaluate(selector, root, null, XPathResult.ORDERED_NODE_SNAPSHOT_TYPE, null);\n    for (let i = 0; i < snap.snapshotLength; i++) out.push(snap.snapshotItem(i));\n    return out;\n  }\n  return Array.from(root.querySelectorAll(selector));\n}\nfunction findOne(selector, context) { return findAll(selector, context)[0] || null; }\nfunction visible(el) {\n  if (!el) return false;\n  const style = window.getComputedStyle(el);\n  if (style.display === 'none' || style.visibility === 'hidden') return false;\n  const rect = el.getBoundingClientRect();\n  return rect.width > 0 && rect.height > 0;\n}\nfunction inViewport(el) {\n  if (!visible(el)) return false;\n  const rect = el.getBoundingClientRect();\n  return rect.bottom > 0 && rect.top < (window.innerHeight || 800);\n}\nfunction scope() {\n  const node = document.getElementById('__UNIVERSAL_DATA_FOR_REHYDRATION__');\n  if (!node) return null;\n  try { return JSON.parse(node.textContent || '{}').__DEFAULT_SCOPE__ || null; } catch (e) { return null; }\n}\nfunction loggedInUser(data) {\n  const ctx = data && data['webapp.app-context'];\n  if (!ctx) return null;\n  return ctx.user && ctx.user.uniqueId ? String(ctx.user.uniqueId) : '';\n}\nfunction isChallenge() {\n  if (findAll(SEL.tiktok_captcha).some(visible)) return true;\n  return /captcha|verify to continue|xác minh để tiếp tục/i.test(document.title || '');\n}\nfunction isErrorPage() {\n  const main = document.querySelector('main') || document.body;\n  const text = norm(main && main.innerText).slice(0, 4000);\n  return /Something went wrong|Đã xảy ra lỗi|Có lỗi xảy ra/i.test(text) && !!Array.from(document.querySelectorAll('button')).find(b => /Thử lại|Refresh|Try again|Làm mới/i.test(norm(b.innerText)));\n}\nfunction parseCount(text) {\n  const raw = norm(text).replace(/\\s/g, '').toUpperCase();\n  const match = raw.match(/^([\\d.,]+)(K|M|B|N|TR|T|TỶ)?/);\n  if (!match) return null;\n  let num = match[1];\n  if (match[2]) num = num.replace(',', '.');\n  else num = num.replace(/[.,]/g, '');\n  const value = Number(num);\n  if (!Number.isFinite(value)) return null;\n  const mult = { K: 1e3, N: 1e3, M: 1e6, TR: 1e6, B: 1e9, T: 1e9, 'TỶ': 1e9 }[match[2] || ''] || 1;\n  return Math.round(value * mult);\n}\nfunction videoRef(href) {\n  const match = String(href || '').match(/\\/@([^/?#]+)\\/(video|photo)\\/(\\d{8,25})/);\n  return match ? { username: decodeURIComponent(match[1]).toLowerCase(), id: match[3], kind: match[2] } : null;\n}\n\nconst editor = findAll(SEL.tiktok_comment_editor).find(visible);\nif (!editor) return { found: false };\nconst post = findAll(SEL.tiktok_comment_post).find(visible);\nreturn { found: true, text: norm(editor.innerText), postEnabled: !!post && !post.disabled && post.getAttribute('aria-disabled') !== 'true' };\n", sel);
        if (read.found && read.text === text) break;
      }
    }
  }
  if (!read.found) return { ready: false, reason: 'no_editor' };
  if (read.text !== text) return { ready: false, reason: 'typed_mismatch', typed: String(read.text || '').slice(0, 200) };
  if (!read.postEnabled) return { ready: false, reason: 'post_disabled' };
  return { ready: true, typed: read.text.length };
}
for (let attempt = 0; ; attempt++) {
  try {
    return await typeOnce(attempt > 0);
  } catch (error) {
    if (attempt >= 1 || !navigationError(error)) throw error;
    await helpers.sleep(1500, signal);
  }
}
$ttblock$, '[]'::jsonb, '[]'::jsonb, '{}'::jsonb, true);
INSERT INTO public.auto_blocks (name, description, icon, category, kind, code, config_schema, output_schema, default_config, is_builtin)
VALUES ('[engine] tiktok_comment_submit', 'Bấm Đăng comment đã gõ và chờ TikTok trả lời (một lượt "Comment TikTok"). Chỉ chạy sau khi bộ chạy đã ghi dấu "sắp gửi".', 'Send', 'tiktok', 'js', $ttblock$// Sinh từ scripts/tiktok/blocks/comment-submit.block.js (+ block-common.js, comment-submit.page.js, comment-result.page.js), không sửa tay trong DB.
async function evaluateReady(script, waitMs, ...args) {
  const started = Date.now();
  for (;;) {
    let result;
    try {
      result = await page.evaluate(script, ...args);
    } catch (error) {
      if (Date.now() - started >= waitMs) throw error;
      await helpers.sleep(700, signal);
      continue;
    }
    if (!result || !result.pending) return result || {};
    if (Date.now() - started >= waitMs) {
      const out = Object.assign({}, result, { timedOut: true });
      delete out.pending;
      return out;
    }
    await helpers.sleep(700, signal);
  }
}
async function openReady(url, script, waitMs, ...args) {
  for (let attempt = 0; ; attempt++) {
    await page.open(url, waitMs);
    const started = Date.now();
    let blankSince = 0;
    for (;;) {
      let result;
      try {
        result = await page.evaluate(script, ...args);
      } catch (error) {
        if (Date.now() - started >= waitMs) throw error;
        await helpers.sleep(700, signal);
        continue;
      }
      if (!result || !result.pending) return result || {};
      if (attempt === 0) {
        let blank = false;
        try {
          blank = await page.evaluate("return document.readyState === 'complete' && !(document.body && document.body.childElementCount) && document.documentElement.outerHTML.length < 300;");
        } catch (error) {
          blank = false;
        }
        if (!blank) blankSince = 0;
        else if (!blankSince) blankSince = Date.now();
        else if (Date.now() - blankSince >= 5000) break;
      }
      if (Date.now() - started >= waitMs) {
        const out = Object.assign({}, result, { timedOut: true });
        delete out.pending;
        return out;
      }
      await helpers.sleep(700, signal);
    }
  }
}
async function scrollToBottom() {
  await page.evaluate("let n = document.querySelector('main'); while (n) { const st = getComputedStyle(n); if (/(auto|scroll)/.test(st.overflowY) && n.scrollHeight > n.clientHeight + 10) n.scrollTop = n.scrollHeight; n = n.parentElement; } window.scrollTo(0, document.body.scrollHeight); return true;");
}
async function tiktokSelectors() {
  const names = ['tiktok_captcha', 'tiktok_comment_icon', 'tiktok_comment_editor', 'tiktok_comment_post', 'tiktok_profile_video_item',
    'tiktok_search_video_item', 'tiktok_search_user_results', 'tiktok_like_icon'];
  const out = {};
  for (const name of names) out[name] = await helpers.element(name);
  return out;
}

// Bấm Đăng comment đã gõ (comment-type) rồi chờ phản hồi /api/comment/publish/ của trang. Chỉ gọi sau khi bộ chạy đã ghi dấu "sắp gửi".
// input: resultWaitMs. Trả notClicked (chưa bấm, chưa gửi gì), posted + cid + commentStatus, rejected (TikTok trả lỗi), timedOut (không rõ).
const resultWaitMs = Math.max(5000, Number(input.resultWaitMs) || 20000);
const sel = await tiktokSelectors();
const clicked = await page.evaluate("const SEL = (__args && __args[0]) || {};\nfunction delay(ms) { return new Promise(resolve => setTimeout(resolve, ms)); }\nfunction norm(value) { return value == null ? '' : String(value).replace(/\\s+/g, ' ').trim(); }\nfunction isXpath(selector) { return /^\\s*(\\/|\\(|\\.\\/)/.test(String(selector || '')); }\nfunction findAll(selector, context) {\n  const root = context || document;\n  if (!selector) return [];\n  if (isXpath(selector)) {\n    const out = [];\n    const snap = document.evaluate(selector, root, null, XPathResult.ORDERED_NODE_SNAPSHOT_TYPE, null);\n    for (let i = 0; i < snap.snapshotLength; i++) out.push(snap.snapshotItem(i));\n    return out;\n  }\n  return Array.from(root.querySelectorAll(selector));\n}\nfunction findOne(selector, context) { return findAll(selector, context)[0] || null; }\nfunction visible(el) {\n  if (!el) return false;\n  const style = window.getComputedStyle(el);\n  if (style.display === 'none' || style.visibility === 'hidden') return false;\n  const rect = el.getBoundingClientRect();\n  return rect.width > 0 && rect.height > 0;\n}\nfunction inViewport(el) {\n  if (!visible(el)) return false;\n  const rect = el.getBoundingClientRect();\n  return rect.bottom > 0 && rect.top < (window.innerHeight || 800);\n}\nfunction scope() {\n  const node = document.getElementById('__UNIVERSAL_DATA_FOR_REHYDRATION__');\n  if (!node) return null;\n  try { return JSON.parse(node.textContent || '{}').__DEFAULT_SCOPE__ || null; } catch (e) { return null; }\n}\nfunction loggedInUser(data) {\n  const ctx = data && data['webapp.app-context'];\n  if (!ctx) return null;\n  return ctx.user && ctx.user.uniqueId ? String(ctx.user.uniqueId) : '';\n}\nfunction isChallenge() {\n  if (findAll(SEL.tiktok_captcha).some(visible)) return true;\n  return /captcha|verify to continue|xác minh để tiếp tục/i.test(document.title || '');\n}\nfunction isErrorPage() {\n  const main = document.querySelector('main') || document.body;\n  const text = norm(main && main.innerText).slice(0, 4000);\n  return /Something went wrong|Đã xảy ra lỗi|Có lỗi xảy ra/i.test(text) && !!Array.from(document.querySelectorAll('button')).find(b => /Thử lại|Refresh|Try again|Làm mới/i.test(norm(b.innerText)));\n}\nfunction parseCount(text) {\n  const raw = norm(text).replace(/\\s/g, '').toUpperCase();\n  const match = raw.match(/^([\\d.,]+)(K|M|B|N|TR|T|TỶ)?/);\n  if (!match) return null;\n  let num = match[1];\n  if (match[2]) num = num.replace(',', '.');\n  else num = num.replace(/[.,]/g, '');\n  const value = Number(num);\n  if (!Number.isFinite(value)) return null;\n  const mult = { K: 1e3, N: 1e3, M: 1e6, TR: 1e6, B: 1e9, T: 1e9, 'TỶ': 1e9 }[match[2] || ''] || 1;\n  return Math.round(value * mult);\n}\nfunction videoRef(href) {\n  const match = String(href || '').match(/\\/@([^/?#]+)\\/(video|photo)\\/(\\d{8,25})/);\n  return match ? { username: decodeURIComponent(match[1]).toLowerCase(), id: match[3], kind: match[2] } : null;\n}\n\nif (isChallenge()) return { notClicked: true, state: 'challenge' };\nconst post = findAll(SEL.tiktok_comment_post).find(visible);\nif (!post) return { notClicked: true, reason: 'no_post_button' };\nif (post.disabled || post.getAttribute('aria-disabled') === 'true') return { notClicked: true, reason: 'post_disabled' };\nconst store = window.__akaTtPublish = { results: [], clickedAt: Date.now() };\nconst pick = (text, via, status) => {\n  let json = null;\n  try { json = JSON.parse(text); } catch (e) { json = null; }\n  const comment = json && json.comment || {};\n  store.results.push({ via, http: status, parsed: !!json, statusCode: json ? Number(json.status_code) : null,\n    statusMsg: json ? String(json.status_msg || '').slice(0, 300) : String(text || '').slice(0, 300),\n    cid: comment.cid ? String(comment.cid) : '', commentStatus: comment.status == null ? null : Number(comment.status) });\n};\nif (!window.__akaTtHooked) {\n  window.__akaTtHooked = true;\n  const isPublish = url => /\\/api\\/comment\\/publish\\//.test(String(url || ''));\n  const nativeFetch = window.fetch;\n  window.fetch = async function (resource, init) {\n    const url = typeof resource === 'string' ? resource : (resource && resource.url) || '';\n    const res = await nativeFetch.apply(this, arguments);\n    if (isPublish(url) && window.__akaTtPublish) {\n      res.clone().text().then(t => pick(t, 'fetch', res.status)).catch(e => window.__akaTtPublish.results.push({ via: 'fetch', error: String(e) }));\n    }\n    return res;\n  };\n  const open = XMLHttpRequest.prototype.open;\n  const send = XMLHttpRequest.prototype.send;\n  XMLHttpRequest.prototype.open = function (method, url) { this.__akaTtUrl = String(url || ''); return open.apply(this, arguments); };\n  XMLHttpRequest.prototype.send = function () {\n    if (isPublish(this.__akaTtUrl)) this.addEventListener('loadend', () => { if (window.__akaTtPublish) pick(String(this.responseText || ''), 'xhr', this.status); });\n    return send.apply(this, arguments);\n  };\n}\npost.click();\nreturn { clicked: true };\n", sel);
if (!clicked || clicked.clicked !== true) return Object.assign({ notClicked: true }, clicked || {});
const started = Date.now();
let last = {};
while (Date.now() - started < resultWaitMs) {
  await helpers.sleep(500, signal);
  last = await page.evaluate("const SEL = (__args && __args[0]) || {};\nfunction delay(ms) { return new Promise(resolve => setTimeout(resolve, ms)); }\nfunction norm(value) { return value == null ? '' : String(value).replace(/\\s+/g, ' ').trim(); }\nfunction isXpath(selector) { return /^\\s*(\\/|\\(|\\.\\/)/.test(String(selector || '')); }\nfunction findAll(selector, context) {\n  const root = context || document;\n  if (!selector) return [];\n  if (isXpath(selector)) {\n    const out = [];\n    const snap = document.evaluate(selector, root, null, XPathResult.ORDERED_NODE_SNAPSHOT_TYPE, null);\n    for (let i = 0; i < snap.snapshotLength; i++) out.push(snap.snapshotItem(i));\n    return out;\n  }\n  return Array.from(root.querySelectorAll(selector));\n}\nfunction findOne(selector, context) { return findAll(selector, context)[0] || null; }\nfunction visible(el) {\n  if (!el) return false;\n  const style = window.getComputedStyle(el);\n  if (style.display === 'none' || style.visibility === 'hidden') return false;\n  const rect = el.getBoundingClientRect();\n  return rect.width > 0 && rect.height > 0;\n}\nfunction inViewport(el) {\n  if (!visible(el)) return false;\n  const rect = el.getBoundingClientRect();\n  return rect.bottom > 0 && rect.top < (window.innerHeight || 800);\n}\nfunction scope() {\n  const node = document.getElementById('__UNIVERSAL_DATA_FOR_REHYDRATION__');\n  if (!node) return null;\n  try { return JSON.parse(node.textContent || '{}').__DEFAULT_SCOPE__ || null; } catch (e) { return null; }\n}\nfunction loggedInUser(data) {\n  const ctx = data && data['webapp.app-context'];\n  if (!ctx) return null;\n  return ctx.user && ctx.user.uniqueId ? String(ctx.user.uniqueId) : '';\n}\nfunction isChallenge() {\n  if (findAll(SEL.tiktok_captcha).some(visible)) return true;\n  return /captcha|verify to continue|xác minh để tiếp tục/i.test(document.title || '');\n}\nfunction isErrorPage() {\n  const main = document.querySelector('main') || document.body;\n  const text = norm(main && main.innerText).slice(0, 4000);\n  return /Something went wrong|Đã xảy ra lỗi|Có lỗi xảy ra/i.test(text) && !!Array.from(document.querySelectorAll('button')).find(b => /Thử lại|Refresh|Try again|Làm mới/i.test(norm(b.innerText)));\n}\nfunction parseCount(text) {\n  const raw = norm(text).replace(/\\s/g, '').toUpperCase();\n  const match = raw.match(/^([\\d.,]+)(K|M|B|N|TR|T|TỶ)?/);\n  if (!match) return null;\n  let num = match[1];\n  if (match[2]) num = num.replace(',', '.');\n  else num = num.replace(/[.,]/g, '');\n  const value = Number(num);\n  if (!Number.isFinite(value)) return null;\n  const mult = { K: 1e3, N: 1e3, M: 1e6, TR: 1e6, B: 1e9, T: 1e9, 'TỶ': 1e9 }[match[2] || ''] || 1;\n  return Math.round(value * mult);\n}\nfunction videoRef(href) {\n  const match = String(href || '').match(/\\/@([^/?#]+)\\/(video|photo)\\/(\\d{8,25})/);\n  return match ? { username: decodeURIComponent(match[1]).toLowerCase(), id: match[3], kind: match[2] } : null;\n}\n\nconst store = window.__akaTtPublish || null;\nconst editor = findAll(SEL.tiktok_comment_editor).find(visible);\nreturn { results: store ? store.results : null, challenge: isChallenge(), editorText: editor ? norm(editor.innerText).slice(0, 200) : null,\n  elapsedMs: store ? Date.now() - store.clickedAt : null };\n", sel).catch(() => ({}));
  const results = Array.isArray(last.results) ? last.results : [];
  const done = results.find(r => r && r.parsed);
  if (done) {
    if (done.statusCode === 0 && done.cid) return { posted: true, cid: done.cid, commentStatus: done.commentStatus, statusMsg: done.statusMsg };
    return { rejected: true, statusCode: done.statusCode, statusMsg: done.statusMsg, http: done.http };
  }
  if (last.challenge) return { challenge: true };
}
return { timedOut: true, editorText: last.editorText ?? null, results: last.results ?? null };
$ttblock$, '[]'::jsonb, '[]'::jsonb, '{}'::jsonb, true);

-- 6. Element (chỗ tìm phần tử; sửa ở màn Element khi TikTok đổi giao diện).
INSERT INTO public.auto_elements (name, xpath, description, category, is_builtin) VALUES
  ('tiktok_captcha', '//*[@id=''captcha-verify-container'' or @id=''captcha-verify-container-main-page'' or contains(@class,''captcha-verify'') or contains(@class,''captcha_verify'')] | //iframe[contains(@src,''captcha'')]', 'TikTok: khung xác minh / captcha', 'tiktok', true),
  ('tiktok_comment_icon', '//*[@data-e2e=''comment-icon'']', 'TikTok: nút mở khung comment cạnh video', 'tiktok', true),
  ('tiktok_comment_editor', '//*[@data-e2e=''comment-input'']//*[@contenteditable=''true'']', 'TikTok: ô nhập comment (Draft.js)', 'tiktok', true),
  ('tiktok_comment_post', '//*[@data-e2e=''comment-post'']', 'TikTok: nút Đăng comment', 'tiktok', true),
  ('tiktok_profile_video_item', '//*[@data-e2e=''user-post-item'']', 'TikTok: ô video ở lưới trang tài khoản', 'tiktok', true),
  ('tiktok_search_video_item', '//*[@data-e2e=''search_video-item'']', 'TikTok: thẻ video ở trang tìm video', 'tiktok', true),
  ('tiktok_like_icon', '//*[@data-e2e=''like-icon'']', 'TikTok: nút thả tim cạnh video', 'tiktok', true),
  ('tiktok_search_user_results', '//*[@data-e2e=''search-user-results'']', 'TikTok: khung kết quả ở trang tìm tài khoản', 'tiktok', true);

-- 7. Mã lỗi (câu cho khách anh duyệt 11/12/2026).
INSERT INTO public.auto_error (error_type, error_name, error_desc, error_code, noti_running_process, noti_campaign, public_code, customer_title, customer_help,
  detail_status, counts_toward_limit, counts_toward_bad_target, error_class) VALUES
  ('engine', 'TikTok yêu cầu giải captcha', 'V758: Trang xác minh / captcha: tài khoản sang "checkpoint", data về hàng đợi, mọi chiến dịch của tài khoản chờ (như FB04).', 'err_tiktok_challenge', 'TikTok yêu cầu giải captcha để xác minh tài khoản', 'TikTok yêu cầu giải captcha để xác minh tài khoản', 'TT01', 'TikTok yêu cầu giải captcha để xác minh tài khoản', 'Mở trình duyệt của tài khoản, giải captcha trên TikTok rồi bấm Kiểm tra đăng nhập', NULL, false, false, 'auth'),
  ('engine', 'Tài khoản TikTok bị đăng xuất', 'V758: Phiên TikTok hết / chưa đăng nhập: hạ tài khoản "chưa đăng nhập", data về hàng đợi (như FB43).', 'err_tiktok_logged_out', 'Tài khoản TikTok đã bị đăng xuất', 'Tài khoản TikTok đã bị đăng xuất', 'TT02', 'Tài khoản TikTok đã bị đăng xuất', 'Mở trình duyệt của tài khoản và đăng nhập lại TikTok', NULL, false, false, 'auth'),
  ('engine', 'TikTok báo bình luận quá nhanh', 'V758: Bình luận quá nhanh / bị chặn comment tạm thời: khoá "Comment TikTok" của tài khoản 24 giờ, data về hàng đợi.', 'err_tiktok_comment_rate_limited', 'TikTok báo tài khoản bình luận quá nhanh', 'TikTok báo tài khoản bình luận quá nhanh', 'TT03', 'TikTok báo tài khoản bình luận quá nhanh', NULL, NULL, false, false, 'account_restricted'),
  ('engine', 'Tài khoản / video TikTok không còn', 'V758: Tài khoản trong danh sách không còn / riêng tư: data hoàn thành "không tồn tại", không tính lượt.', 'err_tiktok_target_not_found', 'Tài khoản TikTok không tồn tại hoặc đang để riêng tư', 'Tài khoản TikTok không tồn tại hoặc đang để riêng tư', 'TT05', 'Tài khoản TikTok không tồn tại hoặc đang để riêng tư', NULL, 'không tồn tại', false, false, 'target_permanent'),
  ('engine', 'Tài khoản TikTok bị hạn chế bình luận', 'V758: Tài khoản bị hạn chế comment: khoá "Comment TikTok" 24 giờ, data về hàng đợi, hết khoá tự chạy tiếp (anh chốt 11/12).', 'err_tiktok_comment_restricted', 'TikTok đang hạn chế tài khoản bình luận', 'TikTok đang hạn chế tài khoản bình luận', 'TT06', 'TikTok đang hạn chế tài khoản bình luận', NULL, NULL, false, false, 'account_restricted'),
  ('engine', 'Không thấy ô comment TikTok', 'V758: Không thấy nút / ô comment / nút Đăng, hoặc gõ không vào: thất bại, 4 lần liền thì tạm dừng chiến dịch (như FB41).', 'err_tiktok_comment_box_not_found', 'Không thấy ô bình luận dưới video', 'Không thấy ô bình luận dưới video', 'TT07', 'Không thấy ô bình luận dưới video', NULL, 'thất bại', false, false, 'ui_changed'),
  ('engine', 'Không xác nhận được comment TikTok', 'V758: Đã bấm Đăng mà không thấy TikTok trả lời: không rõ đã gửi, không gửi lại (video đã vào sổ trước cú bấm).', 'err_tiktok_comment_unknown', 'Chưa xác nhận được comment đã lên video này, không comment lại để tránh trùng', 'Chưa xác nhận được comment đã lên video này, không comment lại để tránh trùng', 'TT08', 'Chưa xác nhận được comment đã lên video này, không comment lại để tránh trùng', NULL, 'thất bại', false, false, 'unknown_delivery'),
  ('engine', 'TikTok từ chối comment', 'V758: TikTok trả lỗi cho lệnh đăng comment (không phải bình luận quá nhanh / bị hạn chế): thất bại, 4 lần liền thì tạm dừng chiến dịch.', 'err_tiktok_comment_rejected', 'TikTok từ chối comment này', 'TikTok từ chối comment này', 'TT09', 'TikTok từ chối comment này', NULL, 'thất bại', false, false, 'target_temporary'),
  ('engine', 'TikTok không tải được trang', 'V758: Trang trả "Đã xảy ra lỗi" / trống: data về hàng đợi, khoá "Comment TikTok" 60 phút.', 'err_tiktok_page_error', 'TikTok không tải được trang', 'TikTok không tải được trang', 'TT10', 'TikTok không tải được trang', NULL, NULL, false, false, 'transient'),
  ('engine', 'Không có video phù hợp', 'V758: Data không có video nào hợp điều kiện (đã comment hết, quá số ngày, tắt comment…): data hoàn thành, không ghi dòng, không tính lượt.', 'err_tiktok_no_video', 'Không có video mới phù hợp để comment', 'Không có video mới phù hợp để comment', 'TT11', 'Không có video mới phù hợp để comment', NULL, NULL, false, false, 'target_temporary'),
  ('engine', 'Không thả tim được video TikTok', 'V758: TikTok từ chối thả tim / không thấy nút thả tim: dòng "Thả tim TikTok" thất bại, comment vẫn chạy tiếp, không tính lượt.', 'err_tiktok_like_failed', 'Không thả tim được video này', 'Không thả tim được video này', 'TT12', 'Không thả tim được video này', NULL, 'thất bại', false, false, 'target_temporary'),
  ('engine', 'Không xác nhận được thả tim TikTok', 'V758: Đã bấm thả tim mà không thấy TikTok trả lời: không rõ đã thả, không bấm lại; comment vẫn chạy tiếp.', 'err_tiktok_like_unknown', 'Chưa xác nhận được đã thả tim video này', 'Chưa xác nhận được đã thả tim video này', 'TT13', 'Chưa xác nhận được đã thả tim video này', NULL, 'thất bại', false, false, 'unknown_delivery');

-- 8. Chính sách theo mã lỗi (mã chỉ do bộ chạy TikTok phát).
INSERT INTO public.auto_outcome_policies (error_code, detail_status_id, detail_mode, log_template, campaign_note_template, quota_effect, target_streak_effect,
  streak_threshold, target_effect, remaining_steps, lock_action_codes, lock_mode, lock_minutes, run_effect, pace_mode, campaign_effect, account_effect, login_effect,
  description, source) VALUES
  ('err_tiktok_challenge', NULL, 'suppress', 'TikTok yêu cầu giải captcha để xác minh tài khoản', 'TikTok yêu cầu giải captcha để xác minh tài khoản (TT01). Mở trình duyệt của tài khoản, giải captcha trên TikTok rồi bấm Kiểm tra đăng nhập', 'no_count', 'ignore', NULL, 'requeue', 'skip', '{}'::text[], 'fixed_minutes', NULL, 'stop_account', 'none', 'none', 'none', 'checkpoint', '[V758] Trang xác minh / captcha: tài khoản sang "checkpoint", data về hàng đợi, mọi chiến dịch của tài khoản chờ (như FB04).', 'v758'),
  ('err_tiktok_logged_out', NULL, 'suppress', 'Tài khoản TikTok đã bị đăng xuất', 'Tài khoản TikTok đã bị đăng xuất (TT02). Mở trình duyệt của tài khoản và đăng nhập lại TikTok', 'no_count', 'ignore', NULL, 'requeue', 'skip', '{}'::text[], 'fixed_minutes', NULL, 'stop_account', 'none', 'none', 'none', 'logged_out', '[V758] Phiên TikTok hết / chưa đăng nhập: hạ tài khoản "chưa đăng nhập", data về hàng đợi (như FB43).', 'v758'),
  ('err_tiktok_comment_rate_limited', NULL, 'suppress', 'TikTok báo tài khoản bình luận quá nhanh', 'TikTok báo tài khoản bình luận quá nhanh (TT03).', 'no_count', 'ignore', NULL, 'requeue', 'skip', ARRAY['tiktok_comment']::text[], 'fixed_minutes', 1440, 'end_unit', 'none', 'none', 'none', 'none', '[V758] Bình luận quá nhanh / bị chặn comment tạm thời: khoá "Comment TikTok" của tài khoản 24 giờ, data về hàng đợi.', 'v758'),
  ('err_tiktok_target_not_found', (SELECT id FROM public.auto_status WHERE code = 'campaign_detail_not_found' AND component_type = 'campaign_detail' ORDER BY id LIMIT 1), 'write', 'Tài khoản TikTok không tồn tại hoặc đang để riêng tư', 'Tài khoản TikTok không tồn tại hoặc đang để riêng tư (TT05).', 'no_count', 'ignore', NULL, 'complete', 'skip', '{}'::text[], 'fixed_minutes', NULL, 'continue', 'none', 'none', 'none', 'none', '[V758] Tài khoản trong danh sách không còn / riêng tư: data hoàn thành "không tồn tại", không tính lượt.', 'v758'),
  ('err_tiktok_comment_restricted', NULL, 'suppress', 'TikTok đang hạn chế tài khoản bình luận', 'TikTok đang hạn chế tài khoản bình luận (TT06).', 'no_count', 'ignore', NULL, 'requeue', 'skip', ARRAY['tiktok_comment']::text[], 'fixed_minutes', 1440, 'end_unit', 'none', 'none', 'none', 'none', '[V758] Tài khoản bị hạn chế comment: khoá "Comment TikTok" 24 giờ, data về hàng đợi, hết khoá tự chạy tiếp (anh chốt 11/12).', 'v758'),
  ('err_tiktok_comment_box_not_found', (SELECT id FROM public.auto_status WHERE code = 'campaign_detail_failed' AND component_type = 'campaign_detail' ORDER BY id LIMIT 1), 'write', 'Không thấy ô bình luận dưới video', 'Không thấy ô bình luận dưới video (TT07).', 'no_count', 'increment', 4, 'complete', 'skip', '{}'::text[], 'fixed_minutes', NULL, 'continue', 'full', 'pause', 'none', 'none', '[V758] Không thấy nút / ô comment / nút Đăng, hoặc gõ không vào: thất bại, 4 lần liền thì tạm dừng chiến dịch (như FB41).', 'v758'),
  ('err_tiktok_comment_unknown', (SELECT id FROM public.auto_status WHERE code = 'campaign_detail_failed' AND component_type = 'campaign_detail' ORDER BY id LIMIT 1), 'write', 'Chưa xác nhận được comment đã lên video này, không comment lại để tránh trùng', 'Chưa xác nhận được comment đã lên video này, không comment lại để tránh trùng (TT08).', 'count_if_committed', 'ignore', NULL, 'complete', 'skip', '{}'::text[], 'fixed_minutes', NULL, 'continue', 'full', 'none', 'none', 'none', '[V758] Đã bấm Đăng mà không thấy TikTok trả lời: không rõ đã gửi, không gửi lại (video đã vào sổ trước cú bấm).', 'v758'),
  ('err_tiktok_comment_rejected', (SELECT id FROM public.auto_status WHERE code = 'campaign_detail_failed' AND component_type = 'campaign_detail' ORDER BY id LIMIT 1), 'write', 'TikTok từ chối comment này', 'TikTok từ chối comment này (TT09).', 'no_count', 'increment', 4, 'complete', 'skip', '{}'::text[], 'fixed_minutes', NULL, 'continue', 'full', 'pause', 'none', 'none', '[V758] TikTok trả lỗi cho lệnh đăng comment (không phải bình luận quá nhanh / bị hạn chế): thất bại, 4 lần liền thì tạm dừng chiến dịch.', 'v758'),
  ('err_tiktok_page_error', NULL, 'suppress', 'TikTok không tải được trang', 'TikTok không tải được trang (TT10).', 'no_count', 'ignore', NULL, 'requeue', 'skip', ARRAY['tiktok_comment']::text[], 'fixed_minutes', 60, 'end_unit', 'none', 'none', 'none', 'none', '[V758] Trang trả "Đã xảy ra lỗi" / trống: data về hàng đợi, khoá "Comment TikTok" 60 phút.', 'v758'),
  ('err_tiktok_no_video', NULL, 'suppress', 'Không có video mới phù hợp để comment', 'Không có video mới phù hợp để comment (TT11).', 'no_count', 'ignore', NULL, 'complete', 'skip', '{}'::text[], 'fixed_minutes', NULL, 'continue', 'none', 'none', 'none', 'none', '[V758] Data không có video nào hợp điều kiện (đã comment hết, quá số ngày, tắt comment…): data hoàn thành, không ghi dòng, không tính lượt.', 'v758'),
  ('err_tiktok_like_failed', (SELECT id FROM public.auto_status WHERE code = 'campaign_detail_failed' AND component_type = 'campaign_detail' ORDER BY id LIMIT 1), 'write', 'Không thả tim được video này', 'Không thả tim được video này (TT12).', 'no_count', 'ignore', NULL, 'complete', 'continue', '{}'::text[], 'fixed_minutes', NULL, 'continue', 'none', 'none', 'none', 'none', '[V758] TikTok từ chối thả tim / không thấy nút thả tim: dòng "Thả tim TikTok" thất bại, comment vẫn chạy tiếp, không tính lượt.', 'v758'),
  ('err_tiktok_like_unknown', (SELECT id FROM public.auto_status WHERE code = 'campaign_detail_failed' AND component_type = 'campaign_detail' ORDER BY id LIMIT 1), 'write', 'Chưa xác nhận được đã thả tim video này', 'Chưa xác nhận được đã thả tim video này (TT13).', 'count_if_committed', 'ignore', NULL, 'complete', 'continue', '{}'::text[], 'fixed_minutes', NULL, 'continue', 'none', 'none', 'none', 'none', '[V758] Đã bấm thả tim mà không thấy TikTok trả lời: không rõ đã thả, không bấm lại; comment vẫn chạy tiếp.', 'v758');

DO $post$
BEGIN
  IF (SELECT count(*) FROM public.auto_blocks WHERE name LIKE '[engine] tiktok\_%') <> 7 THEN RAISE EXCEPTION 'V758 p3 postflight: block'; END IF;
  IF (SELECT count(*) FROM public.auto_elements WHERE name LIKE 'tiktok\_%') <> 8 THEN RAISE EXCEPTION 'V758 p3 postflight: element'; END IF;
  IF (SELECT count(*) FROM public.auto_outcome_policies WHERE source = 'v758') <> 12 THEN RAISE EXCEPTION 'V758 p3 postflight: chính sách'; END IF;
  IF (SELECT count(*) FROM public.category_item ci JOIN public.category_type t ON t.id = ci.category_type_id
      WHERE t.namespace = 'common' AND t.code = 'data_type' AND t.managed_by = 'system' AND ci.code IN ('tiktok_person', 'tiktok_video_url')
        AND ci.managed_by = 'system' AND ci.is_active) <> 2 THEN RAISE EXCEPTION 'V758 p3 postflight: loại Nhóm data TikTok'; END IF;
  IF EXISTS (SELECT 1 FROM public.auto_outcome_policies WHERE source = 'v758' AND detail_mode = 'write' AND detail_status_id IS NULL) THEN
    RAISE EXCEPTION 'V758 p3 postflight: chính sách ghi dòng thiếu trạng thái';
  END IF;
  IF (SELECT md5(code) FROM public.auto_blocks WHERE name = '[engine] tiktok_profile_videos') IS DISTINCT FROM '7c5d6f66ad6ab0c357debdec6cc3a065' THEN RAISE EXCEPTION 'V758 p3 postflight: code [engine] tiktok_profile_videos'; END IF;
  IF (SELECT md5(code) FROM public.auto_blocks WHERE name = '[engine] tiktok_search_videos') IS DISTINCT FROM 'fa9d29946fa15c0d4f3c56d0080e79c6' THEN RAISE EXCEPTION 'V758 p3 postflight: code [engine] tiktok_search_videos'; END IF;
  IF (SELECT md5(code) FROM public.auto_blocks WHERE name = '[engine] tiktok_like_video') IS DISTINCT FROM 'bce424d83ec03dff0b6ed6bccc6438e0' THEN RAISE EXCEPTION 'V758 p3 postflight: code [engine] tiktok_like_video'; END IF;
  IF (SELECT md5(code) FROM public.auto_blocks WHERE name = '[engine] tiktok_search_accounts') IS DISTINCT FROM 'a542cd9b477282440648a683840b5401' THEN RAISE EXCEPTION 'V758 p3 postflight: code [engine] tiktok_search_accounts'; END IF;
  IF (SELECT md5(code) FROM public.auto_blocks WHERE name = '[engine] tiktok_open_video') IS DISTINCT FROM '7d04b0053740a3939dd5d3193a16487a' THEN RAISE EXCEPTION 'V758 p3 postflight: code [engine] tiktok_open_video'; END IF;
  IF (SELECT md5(code) FROM public.auto_blocks WHERE name = '[engine] tiktok_comment_type') IS DISTINCT FROM '06af915984ed61e643d138d5ebddb506' THEN RAISE EXCEPTION 'V758 p3 postflight: code [engine] tiktok_comment_type'; END IF;
  IF (SELECT md5(code) FROM public.auto_blocks WHERE name = '[engine] tiktok_comment_submit') IS DISTINCT FROM '6786a8b3cd1327e101907d58de3c90e5' THEN RAISE EXCEPTION 'V758 p3 postflight: code [engine] tiktok_comment_submit'; END IF;
END $post$;

COMMIT;
