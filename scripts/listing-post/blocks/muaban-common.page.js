// Mua Bán: hàm chạy trong trang, ghép sau post-common.page.js (bộ sinh nối chuỗi, không sửa tay trong DB).
// Form React (Next.js), không có form.submit. Nội dung đang nhập nằm ở localStorage "mbn_posting_classified" (.record): đọc lại để biết trang đã
// nhận giá trị chưa. Ô chọn là khối #<tên ô> có ô ẩn input[name] (mã), chữ .value và một nút: ô trống thì nút mở hộp chọn, ô có giá trị thì nút
// là xoá. Hộp chọn: .modal-content, tiêu đề h6 (danh mục: h3), ô tìm, mỗi mục là div > p. Ô chữ / số chỉ ghi vào bản nháp của trang khi rời ô
// (blur); số lẻ dùng dấu phẩy ("62,5"), dấu chấm bị bỏ (62.5 thành 625).
function mbRecord() {
  try {
    const raw = JSON.parse(localStorage.getItem('mbn_posting_classified') || 'null');
    return raw && raw.record && typeof raw.record === 'object' ? raw.record : {};
  } catch (error) {
    return {};
  }
}
function mbForm() { return document.querySelector('form'); }
function mbModal() { return Array.from(document.querySelectorAll('.modal-content')).find(visible) || null; }
function mbBox(name) { return document.getElementById(name); }
function mbValueText(name) { const box = mbBox(name); const el = box && box.querySelector('.value'); return el ? norm(el.textContent) : ''; }
function mbCode(name) {
  const box = mbBox(name);
  const input = box && (box.querySelector('input[name="' + name + '"]') || box.querySelector('input[type="hidden"]'));
  return input ? String(input.value || '') : '';
}
function mbButton(text) {
  const want = fold(text);
  return Array.from(document.querySelectorAll('button')).find(btn => visible(btn) && fold(btn.textContent) === want) || null;
}
// Tên địa danh để so: bỏ dấu, bỏ tiền tố hành chính, bỏ số 0 đầu ("Phường 07" = "7").
function mbPlace(value) { return place(norm(value)).replace(/\b0+(\d)/g, '$1'); }
// Tỉnh: danh sách của trang là 63 tỉnh cũ, TP.HCM ghi "TP.HCM"; "Huế" (tỉnh mới) là "Thừa Thiên Huế".
function mbProvinceKey(value) {
  const key = mbPlace(value);
  if (/^(hcm|tphcm|tp hcm|sai gon|ho chi minh)$/.test(key)) return 'ho chi minh';
  if (/^(hn|ha noi)$/.test(key)) return 'ha noi';
  if (key === 'hue') return 'thua thien hue';
  return key.replace(/^(dak|dac) ?lak$/, 'dak lak').replace(/^(dak|dac) ?nong$/, 'dak nong');
}
// Quận: TP.HCM có "TP. Thủ Đức - Quận 2" (tin ghi "Quận 2" hoặc "Thủ Đức").
function mbDistrictKey(value) { return mbPlace(String(value).replace(/^.*-\s*/, '')); }
async function mbCloseModal() {
  const modal = mbModal();
  if (!modal) return true;
  const head = modal.querySelector('h6, h3');
  const close = head && head.nextElementSibling && head.nextElementSibling.tagName === 'BUTTON' ? head.nextElementSibling : null;
  if (close) pointerClick(close);
  return !!(await waitFor(() => !mbModal(), 3000));
}
// Các mục đang hiện trong hộp chọn (div > p, bỏ tiêu đề và câu "Không có bất kỳ … nào" trang hiện lúc danh sách chưa tải xong / trống).
function mbItems(modal) {
  return Array.from(modal.querySelectorAll('p')).filter(p => p.parentElement && p.parentElement.tagName === 'DIV' && norm(p.textContent)
    && !p.closest('h6, h3, label') && !/^không có bất kỳ/i.test(norm(p.textContent)));
}
// Chọn trong ô chọn #name mục khớp `wanted` (keyOf để so; khớp hẳn trước rồi tới kết thúc bằng tên). Ô đang có đúng giá trị thì giữ.
// Trả { ok, text, code, kept? } | { notFound, options } | { loadError } (hộp chọn trống) | { layoutChanged, field }.
async function mbPick(name, wanted, keyOf) {
  const key = keyOf || mbPlace;
  const box = mbBox(name);
  if (!box) return { layoutChanged: true, field: name };
  const target = key(wanted);
  if (!target) return { notFound: true, options: [] };
  const current = mbValueText(name);
  if (current && key(current) === target) return { ok: true, text: current, code: mbCode(name), kept: true };
  await mbCloseModal();
  if (current) {
    // Ô có giá trị khác: nút là xoá; trang xoá luôn các ô phía sau.
    const clear = box.querySelector('button');
    if (clear) pointerClick(clear);
    await waitFor(() => !mbValueText(name), 3000);
  }
  const opener = box.querySelector('button') || box.querySelector('.value');
  if (!opener) return { layoutChanged: true, field: name };
  pointerClick(opener);
  const modal = await waitFor(() => mbModal(), 5000);
  if (!modal) return { layoutChanged: true, field: name };
  // Danh sách tải sau khi mở (quận theo tỉnh, kiểu BĐS theo danh mục): chờ tới khi có mục khớp, tối đa 10 giây.
  const match = list => {
    const exact = list.filter(p => key(p.textContent) === target);
    if (exact.length) return exact.length === 1 ? exact[0] : null;
    const tail = list.filter(p => key(p.textContent).endsWith(' ' + target));
    return tail.length === 1 ? tail[0] : null;
  };
  let items = [], found = null;
  const end = Date.now() + 10000;
  for (;;) {
    items = mbItems(mbModal() || modal);
    found = match(items);
    if (found || Date.now() >= end) break;
    await delay(300);
  }
  if (!items.length) { await mbCloseModal(); return { loadError: name }; }
  if (!found) {
    const options = items.map(p => norm(p.textContent)).filter(Boolean).slice(0, 300);
    await mbCloseModal();
    return { notFound: true, options };
  }
  pointerClick(found.parentElement);
  const done = await waitFor(() => !mbModal() && mbValueText(name) ? true : null, 5000);
  if (!done) { await mbCloseModal(); return { layoutChanged: true, field: name }; }
  return { ok: true, text: mbValueText(name), code: mbCode(name) };
}
// Gõ vào ô chữ / số của form: trang chỉ nhận khi rời ô.
function mbInput(name) {
  const form = mbForm();
  return form ? form.querySelector('input[name="' + name + '"], textarea[name="' + name + '"]') : null;
}
function mbFill(el, text) {
  el.focus();
  el.dispatchEvent(new FocusEvent('focus'));
  el.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
  setNative(el, String(text));
  el.dispatchEvent(new FocusEvent('blur'));
  el.dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
  el.blur();
}
// Câu lỗi trang đang báo dưới ô (khối aria-invalid="true"), kèm tên ô.
function mbErrors() {
  const out = [];
  for (const box of document.querySelectorAll('form [aria-invalid="true"]')) {
    if (!visible(box) || box.tagName === 'INPUT' || box.tagName === 'TEXTAREA') continue;
    const label = norm((box.querySelector('span, p') || {}).textContent).replace(/\*$/, '').trim();
    const text = norm(box.innerText).replace(label, '').replace(/^\*/, '').trim();
    const line = (label ? label + ': ' : '') + (text || 'chưa hợp lệ');
    if (!out.includes(line)) out.push(line.slice(0, 200));
    if (out.length >= 5) break;
  }
  return out.concat(visibleErrors(mbForm()).filter(t => !out.some(o => o.includes(t)))).slice(0, 6);
}
// Ghi lại các lượt gọi API của trang (fetch / XHR tới /listing/, /payment/…) để đọc kết quả sau khi bấm Tiếp tục: chỉ giữ mã tin, mã / câu trả
// lời, đường dẫn tin (không giữ SĐT, tên). Bản chép ở sessionStorage cho trường hợp trang chuyển hẳn.
function mbNet() {
  if (Array.isArray(window.__akaMbNet)) return window.__akaMbNet;
  try { return JSON.parse(sessionStorage.getItem('akaMbNet') || '[]'); } catch (error) { return []; }
}
function mbHook() {
  if (window.__akaMbHooked) return;
  window.__akaMbHooked = true;
  window.__akaMbNet = Array.isArray(window.__akaMbNet) ? window.__akaMbNet : [];
  const watched = url => /\/(listing|payment|payments|order|orders|checkout)\//i.test(String(url));
  const keep = (method, url, status, text) => {
    let json = null;
    try { json = JSON.parse(text); } catch (error) { json = null; }
    const o = json && typeof json === 'object' && !Array.isArray(json) ? json : {};
    const data = o.data && typeof o.data === 'object' ? o.data : {};
    let path = String(url);
    try { const u = new URL(String(url), location.href); path = u.pathname + u.search; } catch (error) { /* giữ nguyên */ }
    const link = [o.url, o.redirect_url, o.link, data.url, data.redirect_url].find(x => typeof x === 'string' && x) || null;
    window.__akaMbNet.push({
      at: Date.now(), method: String(method || 'GET').toUpperCase(), url: path.slice(0, 200), status: Number(status) || 0,
      id: o.id != null ? String(o.id) : data.id != null ? String(data.id) : null, code: typeof o.code === 'string' ? o.code : null,
      message: o.message ? norm(o.message).slice(0, 200) : null,
      errors: Array.isArray(o.errors) ? o.errors.map(e => norm(e && typeof e === 'object' ? e.message : e)).filter(Boolean).slice(0, 5) : [],
      link: link ? String(link).slice(0, 300) : null
    });
    try { sessionStorage.setItem('akaMbNet', JSON.stringify(window.__akaMbNet.slice(-40))); } catch (error) { /* trang chặn */ }
  };
  const origFetch = window.fetch;
  window.fetch = async function (input, init) {
    const url = String(input && input.url || input);
    const method = (init && init.method) || (input && input.method) || 'GET';
    const res = await origFetch.apply(this, arguments);
    if (watched(url)) { try { res.clone().text().then(t => keep(method, url, res.status, t), () => {}); } catch (error) { /* bỏ qua */ } }
    return res;
  };
  const X = XMLHttpRequest.prototype, open = X.open, send = X.send;
  X.open = function (method, url) { this.__akaMb = { method, url }; return open.apply(this, arguments); };
  X.send = function () {
    const info = this.__akaMb;
    if (info && watched(info.url)) this.addEventListener('loadend', () => { try { keep(info.method, info.url, this.status, this.responseText); } catch (error) { /* bỏ qua */ } });
    return send.apply(this, arguments);
  };
}
// Bước 2 "Chọn dịch vụ". Hai giao diện: cũ (.name, .total-value, nút Tiếp tục bị khoá tới khi chọn) và buy-service-v2 (đọc 08/12/2026 khi đăng
// thật: tên dịch vụ span.title, ô chọn là ảnh /icons/form/radio-*.svg (đang chọn: radio-active-*), tổng ở span.label "Tổng cộng:" + span.amount,
// nút Tiếp tục luôn bấm được, nên "đã chọn" xét theo ảnh ô chọn).
function mbNames() { return Array.from(document.querySelectorAll('.name, span.title')).filter(visible); }
function mbFreeRow() {
  const name = mbNames().find(el => fold(el.textContent) === 'tin mien phi');
  if (!name) return null;
  let row = name;
  for (let i = 0; i < 6 && row.parentElement; i++) {
    row = row.parentElement;
    if (/\d\s*đ/.test(row.innerText || '') && row.querySelectorAll('.name, span.title').length === 1) return row;
  }
  return null;
}
// Hàng đã được chọn chưa: null khi giao diện không có ảnh ô chọn (giao diện cũ: xét nút Tiếp tục).
function mbRowChosen(row) {
  const radio = row && row.querySelector('img[src*="/radio"]');
  return radio ? /radio-active/.test(radio.getAttribute('src') || '') : null;
}
function mbTotalEl() {
  const old = document.querySelector('.total-value');
  if (old) return old;
  const label = Array.from(document.querySelectorAll('span.label')).find(el => visible(el) && /^tong cong:?$/.test(fold(el.textContent)));
  return label && label.parentElement ? label.parentElement.querySelector('.amount') : null;
}
function mbTotal() { const el = mbTotalEl(); return el ? parseMoney(el.textContent) : null; }
function mbStep2Button() {
  let box = mbTotalEl();
  for (let i = 0; i < 6 && box; i++) {
    box = box.parentElement;
    const btn = box && Array.from(box.querySelectorAll('button')).find(b => fold(b.textContent) === 'tiep tuc');
    if (btn) return btn;
  }
  return null;
}
