-- V781. Sinh bằng scripts/build-v781-sql.cjs. Chỉ dữ liệu, không đổi RPC hoặc tải lại schema.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';
DO $patch$
BEGIN
  IF to_regclass('supabase_migrations.schema_migrations') IS NOT NULL THEN
    IF EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE name LIKE 'migration\_v781\_%') THEN
      RAISE EXCEPTION 'V781 đã có trong sổ';
    END IF;
  END IF;
  IF (SELECT count(*) FROM public.auto_blocks WHERE name='[engine] tiktok_comment_type') <> 1
    OR NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE name='[engine] tiktok_comment_type' AND md5(code)='06af915984ed61e643d138d5ebddb506' FOR UPDATE)
    THEN RAISE EXCEPTION 'V781: block [engine] tiktok_comment_type đã thay đổi'; END IF;
  IF EXISTS (SELECT 1 FROM public.auto_elements WHERE name='tiktok_comment_panel_error') THEN RAISE EXCEPTION 'V781: element đã có'; END IF;
  INSERT INTO public.auto_elements (name, xpath, description, category, is_builtin)
    VALUES ('tiktok_comment_panel_error', '//*[contains(@class,''DivErrorContainer'')]', 'TikTok: khung báo lỗi "Đã xảy ra lỗi" thay cho danh sách comment', 'tiktok', true);

  UPDATE public.auto_blocks SET updated_at=now(), code=$v781$// Sinh từ scripts/tiktok/blocks/comment-type.block.js (+ block-common.js, comment-open.page.js, comment-read.page.js), không sửa tay trong DB.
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
sel.tiktok_comment_panel_error = await helpers.element('tiktok_comment_panel_error');
// TikTok có lúc tự tải lại trang video ngay sau khi mở (đo 11/12/2026: "Execution context was destroyed" lúc đọc lại ô nhập): làm lại từ
// bước mở khung comment, tối đa một lần. Lần làm lại thấy ô đã có đúng nội dung (trang không tải lại chữ) thì không gõ thêm.
const navigationError = error => /Execution context was destroyed|Cannot find context|context.*destroyed|navigat/i.test(String((error && error.message) || error));
async function typeOnce(retry) {
  const opened = await evaluateReady("const SEL = (__args && __args[0]) || {};\nfunction delay(ms) { return new Promise(resolve => setTimeout(resolve, ms)); }\nfunction norm(value) { return value == null ? '' : String(value).replace(/\\s+/g, ' ').trim(); }\nfunction isXpath(selector) { return /^\\s*(\\/|\\(|\\.\\/)/.test(String(selector || '')); }\nfunction findAll(selector, context) {\n  const root = context || document;\n  if (!selector) return [];\n  if (isXpath(selector)) {\n    const out = [];\n    const snap = document.evaluate(selector, root, null, XPathResult.ORDERED_NODE_SNAPSHOT_TYPE, null);\n    for (let i = 0; i < snap.snapshotLength; i++) out.push(snap.snapshotItem(i));\n    return out;\n  }\n  return Array.from(root.querySelectorAll(selector));\n}\nfunction findOne(selector, context) { return findAll(selector, context)[0] || null; }\nfunction visible(el) {\n  if (!el) return false;\n  const style = window.getComputedStyle(el);\n  if (style.display === 'none' || style.visibility === 'hidden') return false;\n  const rect = el.getBoundingClientRect();\n  return rect.width > 0 && rect.height > 0;\n}\nfunction inViewport(el) {\n  if (!visible(el)) return false;\n  const rect = el.getBoundingClientRect();\n  return rect.bottom > 0 && rect.top < (window.innerHeight || 800);\n}\nfunction scope() {\n  const node = document.getElementById('__UNIVERSAL_DATA_FOR_REHYDRATION__');\n  if (!node) return null;\n  try { return JSON.parse(node.textContent || '{}').__DEFAULT_SCOPE__ || null; } catch (e) { return null; }\n}\nfunction loggedInUser(data) {\n  const ctx = data && data['webapp.app-context'];\n  if (!ctx) return null;\n  return ctx.user && ctx.user.uniqueId ? String(ctx.user.uniqueId) : '';\n}\nfunction isChallenge() {\n  if (findAll(SEL.tiktok_captcha).some(visible)) return true;\n  return /captcha|verify to continue|xác minh để tiếp tục/i.test(document.title || '');\n}\nfunction isErrorPage() {\n  const main = document.querySelector('main') || document.body;\n  const text = norm(main && main.innerText).slice(0, 4000);\n  return /Something went wrong|Đã xảy ra lỗi|Có lỗi xảy ra/i.test(text) && !!Array.from(document.querySelectorAll('button')).find(b => /Thử lại|Refresh|Try again|Làm mới/i.test(norm(b.innerText)));\n}\nfunction parseCount(text) {\n  const raw = norm(text).replace(/\\s/g, '').toUpperCase();\n  const match = raw.match(/^([\\d.,]+)(K|M|B|N|TR|T|TỶ)?/);\n  if (!match) return null;\n  let num = match[1];\n  if (match[2]) num = num.replace(',', '.');\n  else num = num.replace(/[.,]/g, '');\n  const value = Number(num);\n  if (!Number.isFinite(value)) return null;\n  const mult = { K: 1e3, N: 1e3, M: 1e6, TR: 1e6, B: 1e9, T: 1e9, 'TỶ': 1e9 }[match[2] || ''] || 1;\n  return Math.round(value * mult);\n}\nfunction videoRef(href) {\n  const match = String(href || '').match(/\\/@([^/?#]+)\\/(video|photo)\\/(\\d{8,25})/);\n  return match ? { username: decodeURIComponent(match[1]).toLowerCase(), id: match[3], kind: match[2] } : null;\n}\n\nif (isChallenge()) return { state: 'challenge' };\nconst data = scope();\nconst self = loggedInUser(data);\nif (self === '') return { state: 'login_required' };\nconst disabledText = () => {\n  const text = norm((document.querySelector('[class*=\"CommentList\"], [class*=\"comment-list\"], main') || document.body).innerText).slice(0, 6000);\n  return /Bình luận (?:đã bị|bị) tắt|đã tắt bình luận|Comments are turned off|turned off commenting|Chỉ bạn bè mới có thể bình luận|Only friends can comment/i.test(text);\n};\nconst panelError = () => findAll(SEL.tiktok_comment_panel_error).some(el => visible(el) && /Đã xảy ra lỗi|Something went wrong|Có lỗi xảy ra/i.test(norm(el.innerText)));\nlet editor = findAll(SEL.tiktok_comment_editor).find(visible);\nif (!editor) {\n  if (disabledText()) return { state: 'disabled' };\n  if (panelError()) return { pending: true, reason: 'panel_error' };\n  const icon = findAll(SEL.tiktok_comment_icon).find(inViewport);\n  if (!icon) return { pending: true, reason: 'no_button' };\n  if (!window.__akaTtOpenedAt || Date.now() - window.__akaTtOpenedAt > 4000) {\n    window.__akaTtOpenedAt = Date.now();\n    const button = icon.tagName === 'BUTTON' ? icon : (icon.querySelector('button') || icon);\n    button.click();\n  }\n  return { pending: true, reason: 'no_editor' };\n}\nif (norm(editor.innerText)) return { state: 'ok', ready: false, reason: 'not_empty', text: norm(editor.innerText).slice(0, 200) };\nconst focused = () => document.activeElement === editor || editor.contains(document.activeElement);\neditor.focus();\nif (!focused()) { editor.click(); editor.focus(); }\nif (!focused()) return { pending: true, reason: 'not_focused' };\nreturn { state: 'ok', ready: true, self };\n", waitMs, sel);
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
    const again = await evaluateReady("const SEL = (__args && __args[0]) || {};\nfunction delay(ms) { return new Promise(resolve => setTimeout(resolve, ms)); }\nfunction norm(value) { return value == null ? '' : String(value).replace(/\\s+/g, ' ').trim(); }\nfunction isXpath(selector) { return /^\\s*(\\/|\\(|\\.\\/)/.test(String(selector || '')); }\nfunction findAll(selector, context) {\n  const root = context || document;\n  if (!selector) return [];\n  if (isXpath(selector)) {\n    const out = [];\n    const snap = document.evaluate(selector, root, null, XPathResult.ORDERED_NODE_SNAPSHOT_TYPE, null);\n    for (let i = 0; i < snap.snapshotLength; i++) out.push(snap.snapshotItem(i));\n    return out;\n  }\n  return Array.from(root.querySelectorAll(selector));\n}\nfunction findOne(selector, context) { return findAll(selector, context)[0] || null; }\nfunction visible(el) {\n  if (!el) return false;\n  const style = window.getComputedStyle(el);\n  if (style.display === 'none' || style.visibility === 'hidden') return false;\n  const rect = el.getBoundingClientRect();\n  return rect.width > 0 && rect.height > 0;\n}\nfunction inViewport(el) {\n  if (!visible(el)) return false;\n  const rect = el.getBoundingClientRect();\n  return rect.bottom > 0 && rect.top < (window.innerHeight || 800);\n}\nfunction scope() {\n  const node = document.getElementById('__UNIVERSAL_DATA_FOR_REHYDRATION__');\n  if (!node) return null;\n  try { return JSON.parse(node.textContent || '{}').__DEFAULT_SCOPE__ || null; } catch (e) { return null; }\n}\nfunction loggedInUser(data) {\n  const ctx = data && data['webapp.app-context'];\n  if (!ctx) return null;\n  return ctx.user && ctx.user.uniqueId ? String(ctx.user.uniqueId) : '';\n}\nfunction isChallenge() {\n  if (findAll(SEL.tiktok_captcha).some(visible)) return true;\n  return /captcha|verify to continue|xác minh để tiếp tục/i.test(document.title || '');\n}\nfunction isErrorPage() {\n  const main = document.querySelector('main') || document.body;\n  const text = norm(main && main.innerText).slice(0, 4000);\n  return /Something went wrong|Đã xảy ra lỗi|Có lỗi xảy ra/i.test(text) && !!Array.from(document.querySelectorAll('button')).find(b => /Thử lại|Refresh|Try again|Làm mới/i.test(norm(b.innerText)));\n}\nfunction parseCount(text) {\n  const raw = norm(text).replace(/\\s/g, '').toUpperCase();\n  const match = raw.match(/^([\\d.,]+)(K|M|B|N|TR|T|TỶ)?/);\n  if (!match) return null;\n  let num = match[1];\n  if (match[2]) num = num.replace(',', '.');\n  else num = num.replace(/[.,]/g, '');\n  const value = Number(num);\n  if (!Number.isFinite(value)) return null;\n  const mult = { K: 1e3, N: 1e3, M: 1e6, TR: 1e6, B: 1e9, T: 1e9, 'TỶ': 1e9 }[match[2] || ''] || 1;\n  return Math.round(value * mult);\n}\nfunction videoRef(href) {\n  const match = String(href || '').match(/\\/@([^/?#]+)\\/(video|photo)\\/(\\d{8,25})/);\n  return match ? { username: decodeURIComponent(match[1]).toLowerCase(), id: match[3], kind: match[2] } : null;\n}\n\nif (isChallenge()) return { state: 'challenge' };\nconst data = scope();\nconst self = loggedInUser(data);\nif (self === '') return { state: 'login_required' };\nconst disabledText = () => {\n  const text = norm((document.querySelector('[class*=\"CommentList\"], [class*=\"comment-list\"], main') || document.body).innerText).slice(0, 6000);\n  return /Bình luận (?:đã bị|bị) tắt|đã tắt bình luận|Comments are turned off|turned off commenting|Chỉ bạn bè mới có thể bình luận|Only friends can comment/i.test(text);\n};\nconst panelError = () => findAll(SEL.tiktok_comment_panel_error).some(el => visible(el) && /Đã xảy ra lỗi|Something went wrong|Có lỗi xảy ra/i.test(norm(el.innerText)));\nlet editor = findAll(SEL.tiktok_comment_editor).find(visible);\nif (!editor) {\n  if (disabledText()) return { state: 'disabled' };\n  if (panelError()) return { pending: true, reason: 'panel_error' };\n  const icon = findAll(SEL.tiktok_comment_icon).find(inViewport);\n  if (!icon) return { pending: true, reason: 'no_button' };\n  if (!window.__akaTtOpenedAt || Date.now() - window.__akaTtOpenedAt > 4000) {\n    window.__akaTtOpenedAt = Date.now();\n    const button = icon.tagName === 'BUTTON' ? icon : (icon.querySelector('button') || icon);\n    button.click();\n  }\n  return { pending: true, reason: 'no_editor' };\n}\nif (norm(editor.innerText)) return { state: 'ok', ready: false, reason: 'not_empty', text: norm(editor.innerText).slice(0, 200) };\nconst focused = () => document.activeElement === editor || editor.contains(document.activeElement);\neditor.focus();\nif (!focused()) { editor.click(); editor.focus(); }\nif (!focused()) return { pending: true, reason: 'not_focused' };\nreturn { state: 'ok', ready: true, self };\n", waitMs, sel);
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
async function typeWithRetry() {
  for (let attempt = 0; ; attempt++) {
    try {
      return await typeOnce(attempt > 0);
    } catch (error) {
      if (attempt >= 1 || !navigationError(error)) throw error;
      await helpers.sleep(1500, signal);
    }
  }
}
// Khung comment báo lỗi (comment-open trả panel_error tới hết hạn): mở lại video bằng link /video/<mã> (bài ảnh cũng vậy: trang /photo/
// không có dữ liệu nhúng) rồi làm lại một lần. Vẫn lỗi thì báo như không thấy ô bình luận (TT07), chưa gõ gì nên không gửi trùng.
const first = await typeWithRetry();
if (first.ready === true || first.reason !== 'panel_error') return first;
const path = await page.evaluate('return location.pathname;');
const match = String(path || '').match(/^\/@([^/]+)\/(?:video|photo)\/(\d+)/);
if (!match) return { ready: false, reason: 'no_editor', panelError: true, panelRetry: 'no_url' };
await page.open('https://www.tiktok.com/@' + match[1] + '/video/' + match[2], waitMs);
await helpers.sleep(1500, signal);
const second = await typeWithRetry();
if (second.ready === true) return Object.assign({}, second, { panelRetry: 'recovered' });
if (second.reason === 'panel_error') return { ready: false, reason: 'no_editor', panelError: true, panelRetry: 'failed' };
return Object.assign({}, second, { panelRetry: 'other' });
$v781$
    WHERE name='[engine] tiktok_comment_type' AND md5(code)='06af915984ed61e643d138d5ebddb506';
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE name='[engine] tiktok_comment_type' AND md5(code)='6b5a3b151c987f524f33c510ad455bf7')
    OR (SELECT count(*) FROM public.auto_elements WHERE name='tiktok_comment_panel_error') <> 1
    THEN RAISE EXCEPTION 'V781: hậu kiểm không khớp'; END IF;
END $patch$;
COMMIT;
