// Hàm chạy TRONG TRANG, ghép đầu mỗi script page.evaluate của block đăng tin BĐS (bộ sinh nối chuỗi, không sửa tay trong DB).
// Mỗi script chạy ngắn (vài giây); việc gõ chữ thật (tiêu đề, mô tả, số) do block làm bằng page.type trên phần tử script đã đánh dấu.
function delay(ms) { return new Promise(resolve => setTimeout(resolve, ms)); }
function norm(value) { return value == null ? '' : String(value).replace(/\s+/g, ' ').trim(); }
// Chữ so khớp: bỏ dấu, chữ thường, mọi ký tự khác chữ / số thành một khoảng trắng ("Sổ đỏ/ Sổ hồng" = "sổ đỏ / sổ hồng").
function fold(value) {
  return norm(value).normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D')
    .toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}
// Bỏ tiền tố hành chính để so tên địa danh ("Quận 7" = "7", "TP. Hồ Chí Minh" = "ho chi minh", "Đường Nguyễn Thị Thập" = "nguyen thi thap").
function place(value) {
  return fold(value).replace(/^(thanh pho|tp|tinh|quan|huyen|thi xa|thi tran|phuong|xa|duong|pho|tx|q|p)\s+/, '').trim();
}
function visible(el) {
  if (!el) return false;
  const style = window.getComputedStyle(el);
  if (style.display === 'none' || style.visibility === 'hidden') return false;
  const rect = el.getBoundingClientRect();
  return rect.width > 0 && rect.height > 0;
}
// Khung xác minh Cloudflare nhận theo tên máy của khung: khung quảng cáo có thể mang "challenges.cloudflare.com" trong tham số địa chỉ (Nhà Tốt).
function isChallenge() {
  return /Chờ một chút|Just a moment|Attention Required|Một chút thôi/i.test(document.title || '')
    || Array.from(document.querySelectorAll('iframe[src]')).some(f => { try { return new URL(f.src, location.href).hostname === 'challenges.cloudflare.com'; } catch (e) { return false; } })
    || !!document.querySelector('[name="cf-turnstile-response"], #challenge-form');
}
// Ô đòi đăng nhập đang hiện (ô mật khẩu nhìn thấy được).
function hasLoginForm() {
  return Array.from(document.querySelectorAll('input[type="password"]')).some(visible);
}
function setNative(el, value) {
  const proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  const desc = Object.getOwnPropertyDescriptor(proto, 'value');
  if (desc && desc.set) desc.set.call(el, value); else el.value = value;
  el.dispatchEvent(new Event('input', { bubbles: true }));
  el.dispatchEvent(new Event('change', { bubbles: true }));
}
function pointerClick(el) {
  el.scrollIntoView({ block: 'center', inline: 'center' });
  const rect = el.getBoundingClientRect();
  const init = { bubbles: true, cancelable: true, view: window, clientX: rect.left + rect.width / 2, clientY: rect.top + rect.height / 2 };
  el.dispatchEvent(new PointerEvent('pointerdown', Object.assign({}, init, { pointerId: 1, pointerType: 'mouse' })));
  el.dispatchEvent(new MouseEvent('mousedown', init));
  el.dispatchEvent(new PointerEvent('pointerup', Object.assign({}, init, { pointerId: 1, pointerType: 'mouse' })));
  el.dispatchEvent(new MouseEvent('mouseup', init));
  el.click();
}
// Đánh dấu phần tử để block gõ chữ thật bằng page.type; trả bộ chọn CSS.
function mark(el, key) {
  document.querySelectorAll('[data-aka-post="' + key + '"]').forEach(old => { if (old !== el) old.removeAttribute('data-aka-post'); });
  el.setAttribute('data-aka-post', key);
  return '[data-aka-post="' + key + '"]';
}
async function waitFor(fn, ms, step) {
  const end = Date.now() + ms;
  for (;;) {
    let value = null;
    try { value = fn(); } catch (error) { value = null; }
    if (value) return value;
    if (Date.now() >= end) return null;
    await delay(step || 200);
  }
}
// Câu lỗi đang hiện trên trang (ô sai, thông báo đỏ), bỏ trùng và bỏ thông báo thành công, tối đa 8 câu.
function visibleErrors(root) {
  const out = [];
  const seen = new Set();
  const nodes = (root || document).querySelectorAll('[role="alert"], .invalid-feedback, [class*="error-message"], [class*="ErrorMessage"], [class*="helper-text"][class*="error"], [class*="errorText"], [class*="error-text"]');
  for (const el of nodes) {
    if (!visible(el)) continue;
    const text = norm(el.innerText || el.textContent).slice(0, 200);
    // Thông báo thành công cũng là role="alert" ("Đã thêm ảnh thành công"): không phải lỗi.
    if (!text || seen.has(text) || /thành công|đã lưu/i.test(text)) continue;
    seen.add(text);
    out.push(text);
    if (out.length >= 8) break;
  }
  return out;
}
// Chọn mục khớp nhất trong danh sách theo chữ: trùng hẳn > trùng sau khi bỏ tiền tố hành chính > kết thúc bằng tên.
function bestMatch(items, label, wanted) {
  const target = fold(wanted);
  const bare = place(wanted);
  if (!target) return null;
  let found = items.find(item => fold(label(item)) === target);
  if (!found && bare) found = items.find(item => place(label(item)) === bare);
  if (!found && bare) found = items.find(item => fold(label(item)).endsWith(' ' + bare));
  return found || null;
}
// Số tiền trong chữ ("35.000 đ", "1,2 triệu") → đồng; không đọc được thì null.
function parseMoney(text) {
  const t = fold(text);
  const m = t.match(/(\d[\d\s]*(?:[.,]\d+)?)\s*(ty|trieu|nghin|ngan|k|d|vnd|dong)?\b/);
  if (!m) return null;
  const raw = norm(text);
  const digits = raw.replace(/[^\d,.]/g, '');
  let n = 0;
  if (/ty|trieu|nghin|ngan|\bk\b/.test(t)) {
    n = Number(digits.replace(/\./g, '').replace(',', '.'));
    if (/ty/.test(t)) n *= 1e9; else if (/trieu/.test(t)) n *= 1e6; else n *= 1e3;
  } else {
    n = Number(digits.replace(/[.,]/g, ''));
  }
  return Number.isFinite(n) ? Math.round(n) : null;
}

// Ô chọn ảnh: CDP (DOM.setFileInputFiles) đã tự báo input / change cho trang, page.uploadFile báo thêm một lần nữa. Trang nghe các sự kiện đó thì
// tải ảnh hai lần: chặn sự kiện lặp lại cùng bộ tệp trong 3 giây (nghe ở pha bắt trên chính ô, chạy trước mọi trình nghe của trang ở ô / ở trên).
function guardFileEvents(input) {
  if (!input || input.__akaFileGuard) return;
  input.__akaFileGuard = true;
  const last = {};
  const stop = event => {
    const key = Array.from(input.files || []).map(f => f.name + ':' + f.size + ':' + f.lastModified).join('|');
    const now = Date.now();
    const prev = last[event.type];
    if (key && prev && prev.key === key && now - prev.at < 3000) { event.stopImmediatePropagation(); return; }
    last[event.type] = { key, at: now };
  };
  input.addEventListener('change', stop, true);
  input.addEventListener('input', stop, true);
}
