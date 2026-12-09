// Chỉ để kiểm thử (máy dev, AKA_LISTING_POST_AUDIT_SCRIPT, cùng AKA_LISTING_POST_STOP_BEFORE_SUBMIT=1): chạy trên trang đăng tin vừa điền xong, trước nút
// đăng. Đọc các ô đang hiện mà trang đánh dấu bắt buộc (dấu *, required, aria-required) còn trống, và lỗi trang đang hiện. Chỉ đọc, không bấm, không gõ.
// __args[0]: mã trang. Trả { required: [nhãn], errors: [câu], checked: số ô đã xem }.
const site = String(__args[0] || '');
const norm = s => String(s || '').replace(/\s+/g, ' ').trim();
const visible = el => {
  if (!el || !el.isConnected) return false;
  const st = getComputedStyle(el);
  if (st.display === 'none' || st.visibility === 'hidden') return false;
  const r = el.getBoundingClientRect();
  return r.width > 0 && r.height > 0;
};
const shown = el => { for (let n = el; n && n !== document.body; n = n.parentElement) { const st = getComputedStyle(n); if (st.display === 'none' || st.visibility === 'hidden') return false; } return true; };
const labelOf = el => {
  if (el.id) { const l = document.querySelector('label[for="' + CSS.escape(el.id) + '"]'); if (l && norm(l.textContent)) return norm(l.textContent); }
  const wrap = el.closest('label'); if (wrap && norm(wrap.textContent)) return norm(wrap.textContent);
  for (let n = el.parentElement, i = 0; n && i < 5; n = n.parentElement, i++) {
    const l = n.querySelector(':scope > label, :scope > .form-label, :scope > .control-label, :scope > [class*="label" i]:not(input):not(select)');
    if (l && !l.contains(el) && norm(l.textContent) && norm(l.textContent).length < 80) return norm(l.textContent);
  }
  return norm(el.getAttribute('aria-label') || el.getAttribute('placeholder') || el.name || el.id);
};
const empty = el => {
  if (el.type === 'checkbox' || el.type === 'radio') {
    if (!el.name) return !el.checked;
    return !Array.from(document.getElementsByName(el.name)).some(x => x.checked);
  }
  const v = norm(el.value);
  return v === '' || (el.tagName === 'SELECT' && (v === '0' || v === '-1'));
};
const required = [];
const seen = new Set();
let checked = 0;
for (const el of document.querySelectorAll('input, select, textarea')) {
  if (['hidden', 'file', 'submit', 'button', 'search', 'image', 'reset'].includes(el.type)) continue;
  // select2 / ô chọn tự vẽ: ô gốc ẩn, xét ô có hiện ở khung cha không.
  const control = visible(el) ? el : (el.tagName === 'SELECT' && el.nextElementSibling && visible(el.nextElementSibling)) ? el.nextElementSibling : null;
  if (!control || !shown(el.tagName === 'SELECT' ? control : el)) continue;
  checked++;
  const label = labelOf(el);
  const mark = el.required || el.getAttribute('aria-required') === 'true' || /\*/.test(label);
  if (!mark || !empty(el)) continue;
  const key = (el.name || el.id || label) + '|' + label;
  if (seen.has(key)) continue;
  seen.add(key);
  required.push((label || el.name || el.id || el.tagName).slice(0, 80) + (el.name ? ' [' + el.name + ']' : ''));
}
// Ô chọn tự vẽ (combobox) có nhãn *, chưa chọn: nhãn có * mà ô bên trong không có giá trị.
for (const l of document.querySelectorAll('label, [class*="label" i]')) {
  const text = norm(l.textContent);
  if (!/\*/.test(text) || text.length > 80 || !visible(l)) continue;
  const box = l.parentElement;
  if (!box) continue;
  const combo = box.querySelector('[role="combobox"], [aria-haspopup="listbox"]');
  if (!combo || !visible(combo)) continue;
  const value = norm(combo.getAttribute('aria-valuetext') || combo.value || combo.textContent);
  if (value && !/^(chọn|chon|--)/i.test(value)) continue;
  const key = 'combo|' + text;
  if (seen.has(key)) continue;
  seen.add(key);
  required.push(text.slice(0, 80) + ' [combobox]');
}
const errors = [];
for (const el of document.querySelectorAll('.invalid-feedback, .error, .text-danger, .help-block, .field-error, [role="alert"], [class*="error" i], [class*="Error"]')) {
  if (!visible(el)) continue;
  const text = norm(el.textContent);
  if (!text || text.length > 200 || /^\*$/.test(text)) continue;
  if (!errors.includes(text)) errors.push(text);
}
// Guland: hàm kiểm của chính trang (chỉ kiểm và hiện lỗi, không gửi gì: đã đọc thân hàm 09/12/2026), chạy rồi đọc lỗi trang hiện.
let siteCheck = null;
if (site === 'guland' && typeof window.validatePropertyConsignmentForm === 'function') {
  let ok = null;
  try { ok = window.validatePropertyConsignmentForm(); } catch (error) { ok = 'error: ' + String(error && error.message || error).slice(0, 120); }
  const shownErrors = Array.from(document.querySelectorAll('.help-block-error, .has-error .help-block, .text-danger')).filter(visible)
    .map(el => norm(el.textContent)).filter(Boolean);
  siteCheck = { ok, errors: Array.from(new Set(shownErrors)).slice(0, 10) };
  // Hỏi máy chủ tin trùng như trang làm trước khi gửi (/post/check-dup, chỉ kiểm, không tạo tin), với form đang có.
  const form = document.getElementById('form-create-post');
  if (form && window.jQuery) {
    siteCheck.dup = await new Promise(done => {
      window.jQuery.ajax({ url: 'https://guland.vn/post/check-dup', type: 'post', data: window.jQuery(form).serialize(), dataType: 'json',
        success: r => done({ status: r && r.status, message: norm(r && r.message).replace(/<[^>]+>/g, ' ').slice(0, 300) }),
        error: x => done({ http: x && x.status }) });
      setTimeout(() => done({ timedOut: true }), 15000);
    });
  }
}
return { site, required: required.slice(0, 40), errors: errors.slice(0, 20), checked, ...(siteCheck ? { siteCheck } : {}) };
