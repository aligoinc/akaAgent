// Trang giả của form đăng tin Batdongsan / Nhà Tốt cho bài kiểm block bằng Electron (blocks-electron-smoke). Dựng theo DOM thật xem 08/12/2026
// (docs/BDS_LISTING_POST_DOT2.md): đúng bộ chọn, nút, ô mà script trang dò; Batdongsan chỉ hiện "Thông tin khác", tiêu đề, mô tả sau khi ô
// giá có số; hộp địa chỉ Nhà Tốt là Drawer, ô đã có giá trị thì chỉ mở danh sách sau khi bấm nút xoá; sau khi chọn ảnh Nhà Tốt dựng lại ô
// chọn tệp. Mọi giá trị khách điền được ghi vào sessionStorage "fake" lúc bấm gửi để bài kiểm so.
'use strict'

const COMMON_JS = `
const S = {};
const save = () => sessionStorage.setItem('fake', JSON.stringify(S));
const $ = (sel, root) => (root || document).querySelector(sel);
const fold = v => String(v || '').normalize('NFD').replace(/[\\u0300-\\u036f]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase();
`

// Sau bước 3 (đăng thật 09/12/2026): warn = hộp "Tin đăng cần chỉnh sửa" (bấm "Không, tiếp tục"), rồi bước Thanh toán ngay trong trang
// (payTotal = tổng tiền, khuyến mãi tin thường là 0 đ), bấm Thanh toán thì hiện "Kết quả giao dịch | Tin đăng đã được ghi nhận | Mã tin".
// noLegal: loại BĐS không có ô "Pháp lý" (thuê văn phòng, phòng trọ: trang thật 09/12/2026).
// slowDistricts: danh sách quận chỉ có đủ 1,5 giây sau khi chọn tỉnh (trang thật 09/12/2026: lần đầu báo không có "Quận Cầu Giấy").
function batdongsan({ mode = 'normal', fee = 0, warn = false, payTotal = 0, noLegal = false, slowDistricts = false } = {}) {
  if (mode === 'login') {
    return `<!doctype html><html><head><meta charset="utf-8"><title>Đăng nhập</title></head><body><form><input name="u"><input type="password" name="p"></form></body></html>`
  }
  return `<!doctype html><html><head><meta charset="utf-8"><title>Đăng tin</title><style>
.dropdown-menu{display:none}.dropdown-menu.show{display:block}.hidden{display:none}.modal{display:none}.modal.show{display:block}
.invalid-feedback{display:block;color:red} input,textarea{display:block;width:300px;height:24px;margin:2px}
</style></head><body>
<div id="step1">
  <div>Bước 1. Thông tin BĐS</div>
  <button data-tracking-id="click-choose-need" data-tracking-label="type=Sell" class="card">Bán</button>
  <button data-tracking-id="click-choose-need" data-tracking-label="type=Rent" class="card">Cho thuê</button>
  <input name="searchLocationInput" placeholder="Nhập địa chỉ">
  <div class="modal" id="addr"><div class="modal-title">Địa chỉ</div>
    <button data-tracking-id="click-choose-location">Chọn địa chỉ</button>
    <div id="addr-fields" class="hidden">
      <div id="lcp-city-input" class="dd" data-key="city" data-items="Hà Nội|Hồ Chí Minh" data-search="1"></div>
      <div id="lcp-district-input" class="dd" data-key="district" data-items="Quận 1|Quận 7" data-search="1"></div>
      <div id="lcp-ward-input" class="dd" data-key="ward" data-items="Phường Bến Nghé|Phường Tân Phong|Phường Tân Hưng" data-search="1"></div>
      <div class="dd" data-key="street" data-ph="Chọn đường/phố" data-items="Nguyễn Văn Linh|Nguyễn Thị Thập" data-search="1"></div>
      <input placeholder="Nhập số nhà, tên toà nhà" id="detail">
      <button data-tracking-id="click-confirm">Xác nhận</button>
    </div>
  </div>
  <div class="dd" data-key="category" data-input-id="lcp-category-input" data-items="51:Nhà mặt phố|41:Nhà riêng|324:Căn hộ chung cư"></div>
  <input id="lcp-acreage-input" placeholder="Nhập diện tích">
  <input id="lcp-price-input" placeholder="Nhập giá">
  <div class="dd" data-key="unit" data-tracking="click-choose-currency" data-items="1:VND|2:Giá / m²|0:Thoả thuận"></div>
  <div id="more" class="hidden">
    ${noLegal ? '' : '<div id="lcp-legality-input" class="dd" data-key="legal" data-items="Sổ đỏ/ Sổ hồng|Hợp đồng mua bán|Đang chờ sổ"></div>'}
    <div id="lcp-furniture-input" class="dd" data-key="furniture" data-items="Đầy đủ|Cơ bản|Không nội thất"></div>
    <div id="lcp-bedroom-input" class="counter" data-key="bedrooms"></div>
    <div id="lcp-bathroom-input" class="counter" data-key="bathrooms"></div>
    <div id="lcp-floor-input" class="counter" data-key="floors"></div>
    <div id="lcp-house-direction-input" class="dd" data-key="direction" data-items="1:Đông|2:Tây|3:Nam|4:Bắc|5:Đông Bắc|6:Tây Bắc|7:Tây Nam|8:Đông Nam"></div>
    <div id="lcp-road-width-input"><input placeholder="Nhập đường vào"></div>
    <div id="lcp-house-width-input"><input placeholder="Nhập mặt tiền"></div>
    <div id="lcp-title-input"><textarea placeholder="Mô tả ngắn gọn"></textarea></div>
    <div id="lcp-description-input"><textarea placeholder="Mô tả chi tiết"></textarea></div>
  </div>
  <div id="err1"></div>
  <button data-tracking-label="product_type=normal_listing" id="next1">Tiếp tục</button>
</div>
<template id="t2"><div id="step2">
  <div>Bước 2. Hình ảnh &amp; video</div>
  <input type="file" style="display:none" accept=".png, .jpg, .jpeg, .jpe, .gif" multiple id="files">
  <span id="count">(0/25)</span><div id="toast"></div><div id="err2"></div>
  <button data-tracking-label="product_type=normal_listing" id="next2">Tiếp tục</button>
</div></template>
<template id="t3"><div id="step3">
  <div>Bước 3. Cấu hình &amp; thanh toán</div>
  <div data-tracking-id="click-choose-VIP" data-tracking-label="flow=new,type=0" class="vip">VIP Kim Cương</div>
  <div data-tracking-id="click-choose-VIP" data-tracking-label="flow=new,type=3" class="vip">VIP Bạc</div>
  <div data-tracking-id="click-choose-VIP" data-tracking-label="flow=new,type=5" class="vip x_selected">Tin Thường</div>
  <div data-tracking-id="click-choose-duration"><label><input type="radio" name="dur" value="15" checked> 15 ngày</label></div>
  <div data-tracking-id="click-choose-duration"><label><input type="radio" name="dur" value="30"> 30 ngày</label></div>
  <div data-tracking-id="click-choose-duration"><label><input type="radio" name="dur" value="60"> 60 ngày</label></div>
  <div>Tổng tiền</div><div id="total"></div>
  <button data-tracking-id="click_continue">Tiếp tục</button>
</div></template>
<script>
${COMMON_JS}
const FEE = ${Number(fee)};
const WARN = ${warn ? 'true' : 'false'};
const PAY_TOTAL = ${Number(payTotal)};
// Bước 2 / 3 chỉ có trong trang khi tới bước đó (như trang thật).
const mount = id => document.body.appendChild(document.getElementById(id).content.cloneNode(true));
// Danh sách thả xuống kiểu react-bootstrap: nút chọn (radio) trong mục [data-rr-ui-dropdown-item]; Escape đóng mọi danh sách.
let n = 0;
document.querySelectorAll('.dd').forEach(box => {
  const id = 'tgl' + (++n);
  const items = box.dataset.items.split('|').map(x => x.includes(':') ? { code: x.split(':')[0], label: x.split(':')[1] } : { code: x, label: x });
  box.innerHTML = '<div class="dropdown-toggle" id="' + id + '"><input readonly placeholder="' + (box.dataset.ph || 'Chọn') + '"' +
    (box.dataset.inputId ? ' id="' + box.dataset.inputId + '"' : '') + (box.dataset.tracking ? ' data-tracking-id="' + box.dataset.tracking + '"' : '') + '></div>' +
    '<div class="dropdown-menu" aria-labelledby="' + id + '">' + (box.dataset.search ? '<input placeholder="Tìm kiếm">' : '') +
    items.map(it => '<div data-rr-ui-dropdown-item><label><input type="radio" name="' + id + '" value="' + it.code + '"><span>' + it.label + '</span></label></div>').join('') + '</div>';
  const input = box.querySelector('.dropdown-toggle input');
  const menu = box.querySelector('.dropdown-menu');
  input.addEventListener('click', () => menu.classList.toggle('show'));
  const search = menu.querySelector('input[placeholder="Tìm kiếm"]');
  if (search) search.addEventListener('input', () => menu.querySelectorAll('[data-rr-ui-dropdown-item]').forEach(el => {
    el.style.display = !search.value || fold(el.innerText).includes(fold(search.value)) ? '' : 'none';
  }));
  menu.querySelectorAll('input[type=radio]').forEach(r => r.addEventListener('change', () => {
    input.value = r.closest('label').innerText.trim();
    S[box.dataset.key] = { code: r.value, label: input.value };
  }));
});
document.addEventListener('keydown', e => { if (e.key === 'Escape') document.querySelectorAll('.dropdown-menu.show').forEach(m => m.classList.remove('show')); });
if (${slowDistricts ? 'true' : 'false'}) {
  const dmenu = $('#lcp-district-input .dropdown-menu');
  const late = Array.from(dmenu.querySelectorAll('[data-rr-ui-dropdown-item]')).find(el => el.textContent.includes('Quận 7'));
  late.remove();
  $('#lcp-city-input').addEventListener('change', () => setTimeout(() => dmenu.appendChild(late), 1500));
}
document.querySelectorAll('.counter').forEach(box => {
  box.innerHTML = '<p>' + box.dataset.key + '</p><div><button type="button"><div class="hui-svgicon hui-svgicon--minus-large-o"></div></button>' +
    '<p class="text-center">0</p><button type="button"><div class="hui-svgicon hui-svgicon--plus-2-o"></div></button></div>';
  const [minus, plus] = box.querySelectorAll('button');
  const p = box.querySelector('p.text-center');
  minus.addEventListener('click', () => { p.textContent = String(Math.max(0, Number(p.textContent) - 1)); });
  plus.addEventListener('click', () => { p.textContent = String(Number(p.textContent) + 1); });
});
document.querySelectorAll('[data-tracking-id="click-choose-need"]').forEach(b => b.addEventListener('click', () => {
  document.querySelectorAll('[data-tracking-id="click-choose-need"]').forEach(x => x.classList.remove('selection-card-checked'));
  b.classList.add('selection-card-checked'); S.need = b.dataset.trackingLabel;
}));
const search = $('input[name=searchLocationInput]');
search.addEventListener('click', () => $('#addr').classList.add('show'));
$('[data-tracking-id="click-choose-location"]').addEventListener('click', e => { e.target.classList.add('hidden'); $('#addr-fields').classList.remove('hidden'); });
$('[data-tracking-id="click-confirm"]').addEventListener('click', () => {
  S.detail = $('#detail').value; $('#addr').classList.remove('show');
  search.value = [S.detail, S.street && S.street.label, S.ward && S.ward.label, S.district && S.district.label, S.city && S.city.label].filter(Boolean).join(', ');
});
$('#lcp-price-input').addEventListener('input', e => { if (/\\d/.test(e.target.value)) $('#more').classList.remove('hidden'); });
$('#next1').addEventListener('click', () => {
  const title = $('#lcp-title-input textarea').value, desc = $('#lcp-description-input textarea').value;
  const errors = [];
  if (!S.need) errors.push('Vui lòng chọn nhu cầu');
  if (!$('#lcp-acreage-input').value) errors.push('Vui lòng nhập diện tích');
  if (title.length < 30) errors.push('Tiêu đề tối thiểu 30 ký tự');
  if (desc.length < 30) errors.push('Mô tả tối thiểu 30 ký tự');
  $('#err1').innerHTML = errors.map(t => '<div class="invalid-feedback">' + t + '</div>').join('');
  if (errors.length) return;
  setTimeout(() => { $('#step1').classList.add('hidden'); mount('t2'); bindStep2(); }, 300);
});
let photos = 0;
function bindStep2() {
$('#files').addEventListener('change', e => {
  const count = e.target.files.length;
  if (!count || photos) return;
  setTimeout(() => { photos = count; $('#count').textContent = '(' + photos + '/25)';
    $('#toast').innerHTML = '<div role="alert">Đã thêm ảnh thành công</div>'; }, 400);
});
$('#next2').addEventListener('click', () => {
  if (photos < 3) { $('#err2').innerHTML = '<div class="invalid-feedback">Đăng tối thiểu 3 ảnh</div>'; return; }
  setTimeout(() => { $('#step2').classList.add('hidden'); mount('t3'); bindStep3(); }, 300);
});
}
function bindStep3() {
document.getElementById('total').textContent = FEE ? FEE.toLocaleString('vi-VN') + ' đ' : '0 đ';
document.querySelectorAll('.vip').forEach(v => v.addEventListener('click', () => {
  document.querySelectorAll('.vip').forEach(x => x.classList.remove('x_selected')); v.classList.add('x_selected');
}));
document.querySelector('[data-tracking-id="click_continue"]').addEventListener('click', () => {
  const counter = id => Number($('#' + id + ' p.text-center').textContent);
  Object.assign(S, {
    area: $('#lcp-acreage-input').value, price: $('#lcp-price-input').value, bedrooms: counter('lcp-bedroom-input'),
    bathrooms: counter('lcp-bathroom-input'), floors: counter('lcp-floor-input'), roadWidth: $('#lcp-road-width-input input').value,
    frontage: $('#lcp-house-width-input input').value, title: $('#lcp-title-input textarea').value, description: $('#lcp-description-input textarea').value,
    photos, package: $('.vip.x_selected').dataset.trackingLabel, days: Number(document.querySelector('input[name=dur]:checked').value), submitted: true
  });
  save();
  const showPay = () => {
    $('#step3').classList.add('hidden');
    const box = document.createElement('div');
    box.id = 'pay';
    box.innerHTML = '<h2>Thanh toán</h2><div><span>Tổng tiền</span> <b>' + (PAY_TOTAL ? PAY_TOTAL.toLocaleString('vi-VN') : '0') + ' đ</b></div>'
      + '<button data-tracking-id="click-payment-with-coupon">Thanh toán</button>';
    document.body.appendChild(box);
    box.querySelector('button').addEventListener('click', () => {
      S.paid = true; save();
      setTimeout(() => { box.innerHTML = '<h2>Kết quả giao dịch</h2><p>Tin đăng đã được ghi nhận</p><p>Trạng thái tin Chờ duyệt</p><p>Mã tin 45678901</p>'; }, 300);
    });
  };
  if (!WARN) return setTimeout(showPay, 300);
  const modal = document.createElement('div');
  modal.className = 'modal show';
  modal.innerHTML = '<div>Tin đăng cần chỉnh sửa</div><p>Giá thấp hơn khu vực</p><button>Chỉnh sửa tin</button><button>Không, tiếp tục</button>';
  document.body.appendChild(modal);
  modal.querySelectorAll('button')[1].addEventListener('click', () => { S.warned = (S.warned || 0) + 1; save(); modal.remove(); setTimeout(showPay, 300); });
});
}
</script></body></html>`
}

// lostClicks: ô địa chỉ bỏ qua N cú bấm đầu và không mở khi chỉ được focus (như trang thật: cú bấm lúc trang đang dựng lại sau khi đổi loại BĐS bị mất).
function nhatot({ mode = 'normal', lostClicks = 0 } = {}) {
  const pre = mode === 'prefill' ? { province: 'Tp Hồ Chí Minh', district: 'Quận 1', ward: 'Phường Bến Nghé' }
    : mode === 'stepdrawer' ? { province: 'Tp Hồ Chí Minh', district: 'Quận 7', ward: 'Phường Tân Phong' } : {}
  const field = (label, opts = {}) => `<div data-clad="Input"><div><${opts.textarea ? 'textarea' : 'input'} ${opts.readonly ? 'readonly' : ''} data-label="${label}"
    ${opts.list ? `data-list="${opts.list}"` : ''} ${opts.value ? `value="${opts.value}"` : ''}>${opts.textarea ? '</textarea>' : ''}<label>${label}${opts.required ? ' *' : ''}</label>
    ${opts.clear ? '<button tabindex="-1" type="button">x</button>' : ''}${opts.list ? '<ul role="listbox" class="hidden"></ul>' : ''}</div></div>`
  return `<!doctype html><html><head><meta charset="utf-8"><title>Chợ Tốt - Đăng tin</title><style>
.hidden{display:none} .active{font-weight:bold} input,textarea{display:block;width:300px;height:24px;margin:2px} [data-clad="Drawer"]{border:1px solid #999}
</style></head><body>
<div>Danh mục</div>
<button data-clad="Chip" class="chip cat">Căn hộ/Chung cư</button><button data-clad="Chip" class="chip cat">Nhà ở</button><button data-clad="Chip" class="chip cat">Đất</button>
<button data-clad="Chip" class="chip want">Bán</button><button data-clad="Chip" class="chip want">Cho thuê</button>
<textarea placeholder="Chọn địa chỉ" id="addr"></textarea>
<div data-clad="Drawer" class="hidden" id="drawer"><span>Chọn địa chỉ</span>
  ${field('Tỉnh, thành phố', { required: true, readonly: true, clear: true, value: pre.province })}
  ${field('Quận, huyện, thị xã', { required: true, readonly: true, clear: true, value: pre.district })}
  ${field('Phường, xã, thị trấn', { required: true, readonly: true, clear: true, value: pre.ward })}
  <div id="levels" class="hidden"></div>
  ${field('Tên đường', { required: true })}
  <ul role="listbox" class="hidden" id="streets"></ul>
  ${field('Số nhà')}
  <button data-clad="Button" type="button" id="done">Xong</button>
</div>
<div data-clad="Drawer" class="hidden" id="step"></div>
${field('Loại hình', { required: true, readonly: true, list: 'Nhà mặt phố, mặt tiền|Nhà ngõ, hẻm|Nhà biệt thự|Nhà phố liền kề' })}
${field('Số phòng ngủ', { required: true, readonly: true, list: '1|2|3|4|5|6|7|8|9|10|Nhiều hơn 10' })}
${field('Số phòng vệ sinh', { readonly: true, list: '1|2|3|4|5|6|Nhiều hơn 6' })}
${field('Hướng cửa chính', { readonly: true, list: 'Đông|Tây|Nam|Bắc|Đông Bắc|Tây Bắc|Tây Nam|Đông Nam' })}
${field('Giấy tờ pháp lý', { readonly: true, list: 'Đã có sổ|Đang chờ sổ|Giấy tờ khác' })}
${field('Tình trạng nội thất', { readonly: true, list: 'Nội thất cao cấp|Nội thất đầy đủ|Hoàn thiện cơ bản|Bàn giao thô' })}
${field('Diện tích đất', { required: true })}${field('Diện tích sử dụng')}${field('Chiều ngang')}${field('Chiều dài')}${field('Tổng số tầng')}
${field('Tiêu đề tin đăng', { required: true })}${field('Giá bán', { required: true })}${field('Mô tả chi tiết', { required: true, textarea: true })}
<div>Bạn là</div><button data-clad="Chip" class="chip poster">Cá nhân</button><button data-clad="Chip" class="chip poster">Môi giới</button>
<div id="media"><input type="file" style="display:none" accept="video/*,image/*" multiple id="files"></div>
<div id="err"></div>
<button type="button">Xem trước</button><button type="button">Lưu nháp</button><button type="submit" id="submit">Đăng tin</button>
<script>
${COMMON_JS}
const byLabel = label => document.querySelector('[data-label="' + label + '"]');
document.querySelectorAll('.chip').forEach(c => c.addEventListener('click', () => {
  const group = ['cat', 'want', 'poster'].find(g => c.classList.contains(g));
  document.querySelectorAll('.chip.' + group).forEach(x => x.classList.remove('active')); c.classList.add('active'); S[group] = c.innerText.trim();
}));
const addr = $('#addr');
const openDrawer = () => $('#drawer').classList.remove('hidden');
let lost = ${Number(lostClicks)};
addr.addEventListener('click', () => { if (lost > 0) { lost--; S.lostClicks = (S.lostClicks || 0) + 1; save(); return; } openDrawer(); });
if (!${Number(lostClicks)}) addr.addEventListener('focus', openDrawer);
// Danh sách địa chỉ: chỉ mở khi ô trống (như trang thật); nút x xoá ô.
const LEVELS = { 'Tỉnh, thành phố': 'Tp Hồ Chí Minh|Hà Nội', 'Quận, huyện, thị xã': 'Quận 1|Quận 7', 'Phường, xã, thị trấn': 'Phường Bến Nghé|Phường Tân Phong|Phường Tân Hưng' };
// mode 'stepdrawer' theo trang thật 09/12/2026 khi hộp nhớ địa chỉ lần trước: xoá một cấp thì xoá luôn các cấp dưới; mở một cấp thì hộp "Chọn địa chỉ"
// ẩn đi, hiện drawer riêng "Chọn tỉnh/thành phố" (…) chỉ có danh sách; danh sách vừa mở chưa nhận cú bấm trong 500 ms (hiệu ứng mở).
const STEP = ${JSON.stringify(mode === 'stepdrawer')};
const HEAD = { 'Tỉnh, thành phố': 'Chọn tỉnh/thành phố', 'Quận, huyện, thị xã': 'Chọn quận/huyện', 'Phường, xã, thị trấn': 'Chọn phường/xã' };
const ORDER = Object.keys(LEVELS);
const openStep = label => {
  const st = $('#step');
  st.innerHTML = '<div>' + HEAD[label] + '</div>' + LEVELS[label].split('|').map(t => '<div data-clad="List Item">' + t + '</div>').join('');
  $('#drawer').classList.add('hidden'); st.classList.remove('hidden');
  const at = Date.now();
  st.querySelectorAll('[data-clad="List Item"]').forEach(it => it.addEventListener('click', () => {
    if (Date.now() - at < 500) { S.earlyClicks = (S.earlyClicks || 0) + 1; save(); return; }
    byLabel(label).value = it.innerText.trim(); st.classList.add('hidden'); $('#drawer').classList.remove('hidden');
  }));
};
Object.keys(LEVELS).forEach(label => {
  const input = byLabel(label);
  input.addEventListener('click', () => {
    if (input.value) return;
    if (STEP) return openStep(label);
    const box = $('#levels');
    box.innerHTML = LEVELS[label].split('|').map(t => '<div data-clad="List Item">' + t + '</div>').join('');
    box.classList.remove('hidden');
    box.querySelectorAll('[data-clad="List Item"]').forEach(it => it.addEventListener('click', () => { input.value = it.innerText.trim(); box.classList.add('hidden'); }));
  });
  input.parentElement.querySelector('button').addEventListener('click', () => {
    input.value = '';
    if (STEP) ORDER.slice(ORDER.indexOf(label) + 1).forEach(l => { byLabel(l).value = ''; });
  });
});
const street = byLabel('Tên đường');
street.addEventListener('input', () => {
  const list = $('#streets');
  const q = street.value.trim();
  list.innerHTML = ['Đường ' + q + ', Phường Tân Phong, Quận 7, Thành phố Hồ Chí Minh, Việt Nam', '+ Thêm tên đường "' + q + '"']
    .map(t => '<li role="menuitem">' + t + '</li>').join('');
  list.classList.remove('hidden');
  list.querySelectorAll('li').forEach(li => li.addEventListener('click', () => { street.value = li.innerText.split(',')[0]; list.classList.add('hidden'); }));
});
$('#done').addEventListener('click', () => {
  $('#drawer').classList.add('hidden');
  addr.value = [street.value, byLabel('Phường, xã, thị trấn').value, byLabel('Quận, huyện, thị xã').value, byLabel('Tỉnh, thành phố').value].filter(Boolean).join(', ');
});
document.querySelectorAll('[data-list]').forEach(input => {
  const list = input.parentElement.querySelector('ul[role=listbox]');
  list.innerHTML = input.dataset.list.split('|').map(t => '<li role="menuitem">' + t + '</li>').join('');
  input.addEventListener('focus', () => list.classList.remove('hidden'));
  input.addEventListener('blur', () => setTimeout(() => list.classList.add('hidden'), 150));
  list.querySelectorAll('li').forEach(li => li.addEventListener('click', () => { input.value = li.innerText.trim(); }));
});
let photos = 0;
function bindFiles(input) {
  input.addEventListener('change', () => {
    const count = input.files.length;
    if (!count || photos) return;
    photos = count;
    // Trang thật dựng lại ô chọn tệp sau khi chọn ảnh.
    const fresh = input.cloneNode(); input.replaceWith(fresh); bindFiles(fresh);
    setTimeout(() => { for (let i = 0; i < count; i++) { const img = document.createElement('img'); img.src = 'https://cdn.chotot.com/raw/fake-' + i; $('#media').appendChild(img); } }, 400);
  });
}
bindFiles($('#files'));
$('#submit').addEventListener('click', () => {
  const v = label => byLabel(label).value;
  const errors = [];
  if (v('Tiêu đề tin đăng').length < 20) errors.push('Tiêu đề tối thiểu 20 ký tự');
  if (!photos) errors.push('Vui lòng đăng ít nhất 1 hình ảnh');
  $('#err').innerHTML = errors.map(t => '<div role="alert">' + t + '</div>').join('');
  if (errors.length) return;
  Object.assign(S, { address: addr.value, houseNumber: v('Số nhà'), houseType: v('Loại hình'), bedrooms: v('Số phòng ngủ'), bathrooms: v('Số phòng vệ sinh'),
    direction: v('Hướng cửa chính'), legal: v('Giấy tờ pháp lý'), furniture: v('Tình trạng nội thất'), area: v('Diện tích đất'), width: v('Chiều ngang'),
    length: v('Chiều dài'), floors: v('Tổng số tầng'), title: v('Tiêu đề tin đăng'), price: v('Giá bán'), description: v('Mô tả chi tiết'), photos, submitted: true });
  save();
  // Trang thật chuyển sang nhatot.com (khác tên miền): ghi lại các ô lên máy chủ giả để bài kiểm đọc.
  fetch('/__fake-state', { method: 'POST', body: JSON.stringify(S) }).finally(() => {
    location.href = 'https://www.nhatot.com/dashboard/pos/new/123456789?created=yes';
  });
});
</script></body></html>`
}

// Nhà Tốt sau khi gửi form (đăng thật 09/12/2026): nhatot.com/dashboard/pos/new/<mã tin>?created=yes "Chọn hạng tin đăng", hạng Cơ Bản đang chọn
// (pkgPrice), "Tiếp tục" mở hộp "Xác nhận đơn hàng" TỔNG GIÁ (confirmTotal), "Xác nhận" thì trang tải lại báo "Chúc mừng … tặng tin đăng miễn phí".
function nhatotPos({ pkgPrice = 0, confirmTotal = 0 } = {}) {
  return `<!doctype html><html><head><meta charset="utf-8"><title>Đăng tin - Nhà Tốt</title><style>.dlg{border:1px solid #888;padding:8px}</style></head><body>
<div id="root"></div><script>
const money = n => n ? n.toLocaleString('vi-VN') + ' ₫' : '0 ₫';
const root = document.getElementById('root');
if (sessionStorage.getItem('ntPaid')) {
  root.innerHTML = '<h2>Chúc mừng, bạn được Nhà Tốt tặng tin đăng miễn phí!</h2><p>Tin sẽ được duyệt trong chốc lát.</p><div>Đợi duyệt</div>';
} else {
  root.innerHTML = '<h1>Chọn hạng tin đăng</h1><div class="pkg"><b>Cơ Bản</b><span>ĐANG CHỌN</span><p>Ưu đãi từ Chợ Tốt</p><span>' + money(${Number(pkgPrice)}) + '</span></div>'
    + '<button class="desktopCTAButton" id="next">Tiếp tục</button>';
  document.getElementById('next').addEventListener('click', () => {
    if (document.querySelector('.dlg')) return;
    const d = document.createElement('div');
    d.className = 'dlg'; d.setAttribute('role', 'dialog');
    d.innerHTML = '<div><div>Xác nhận đơn hàng</div></div><div>Tin đăng Cơ Bản</div><div><span>TỔNG GIÁ</span> <span>' + money(${Number(confirmTotal)}) + '</span></div>'
      + '<button>Huỷ</button><button id="ok">Xác nhận</button>';
    document.body.appendChild(d);
    d.querySelector('#ok').addEventListener('click', () => {
      fetch('/__fake-state', { method: 'POST', body: JSON.stringify({ confirmed: true }) }).finally(() => { sessionStorage.setItem('ntPaid', '1'); location.reload(); });
    });
  });
}
</script></body></html>`
}

// Alonhadat: form thường (theo trang thật đọc 08/12/2026): chọn tỉnh / quận gọi Handler.ashx nạp danh sách, "Đăng tin" chạy AddProperty (kiểm
// đăng nhập, quyền đăng, cam kết, ô, mã an toàn) rồi gửi form vào khung ẩn; khung ẩn gọi finish_post. Máy chủ giả ở blocks-electron-smoke.
function alonhadat({ contact = true } = {}) {
  return `<!doctype html><html><head><meta charset="utf-8"><title>Đăng tin nhà đất</title><style>
.require{display:none;color:red}.submit-result-box{display:none}.member-inform-popup{display:none}.member-inform-popup.show{display:block}
input,textarea,select{display:block;margin:2px}</style></head><body>
<div class="post-content"><form id="form1" action="/publish/handler/AddPropertyHandler.ashx" method="post" enctype="multipart/form-data" target="post_target">
<input type="hidden" id="matin" name="matin" value="">
<input type="text" id="tieude" name="tieude" class="tieude"><div class="value"><span class="require"></span></div>
<textarea id="noidung" name="noidung" class="noidung"></textarea>
<input type="text" id="lienhe" name="lienhe" value="${contact ? 'Lan' : ''}"><input type="text" id="dienthoai" name="dienthoai" value="${contact ? '0900000000' : ''}">
<select id="loaitin" name="loaitin"><option value="0">---- Loại tin ----</option><option value="1">Cần bán</option><option value="2">Cho thuê</option><option value="3">Cần mua</option></select>
<select id="loaibds" name="loaibds"><option value="0">---- Loại BĐS ----</option><option value="1">Nhà mặt tiền</option><option value="2">Nhà trong hẻm</option><option value="3">Biệt thự, nhà liền kề</option><option value="4">Căn hộ chung cư</option><option value="11">Đất thổ cư</option><option value="14">Khác</option></select>
<select id="tinh" name="tinh" onchange="GetDistricts()"><option value="0">---- Tỉnh/Thành ----</option><option value="1">Hà Nội</option><option value="2">Hồ Chí Minh</option><option value="7">- Bà Rịa Vũng Tàu</option><option value="14">- Bình Dương</option><option value="5">Cần Thơ</option></select>
<select id="huyen" name="huyen" onchange="GetWards();GetStreets();GetProjects()"><option value="0">---- Tất cả ----</option></select>
<input type="text" id="diachi" name="diachi">
<select id="duong" name="duong"><option value="">---- Đường/Phố ----</option></select><input type="text" id="street_acp_text" value="---- Đường/Phố ----">
<select id="phuong" name="phuong"><option value="">---- Phường/Xã ----</option></select>
<select id="project" name="project"><option value="">---- Chọn dự án ----</option></select><input type="text" id="project_acp_text">
<input type="text" id="dientich" name="dientich"><input type="text" id="gia" name="gia">
<select id="cachtinh" name="cachtinh"><option value="1">tổng diện tích</option><option value="2">m2</option></select>
<input type="text" id="chieungang" name="chieungang"><input type="text" id="chieudai" name="chieudai">
<select id="huong" name="huong"><option value="0">Không xác định</option><option value="1">Đông</option><option value="2">Tây</option><option value="3">Nam</option><option value="4">Bắc</option><option value="5">Đông Nam</option><option value="6">Đông Bắc</option><option value="7">Tây Nam</option><option value="8">Tây Bắc</option></select>
<input type="text" id="duongrong" name="duongrong">
<select id="phaply" name="phaply"><option value="0">Chọn</option><option value="1">Sổ đỏ/ Sổ hồng</option><option value="2">Giấy tờ hợp lệ</option></select>
<input type="text" id="solau" name="solau"><input type="text" id="sophongngu" name="sophongngu">
<input type="file" style="display:none" id="img" name="img" class="inputimage" multiple accept="image/png, image/gif, image/jpeg, image/jpg"><div class="lst-upload-image"></div>
<input type="radio" id="htd_tin_thuong" name="hinhthucdang" class="hinhthucdang" value="0" checked><input type="radio" id="htd_vip_ngay" name="hinhthucdang" class="hinhthucdang" value="1">
<div class="dvagree"><input type="checkbox" id="agree"></div>
<div class="row"><img class="captchagenerator" src="/CaptchaGenerator.ashx?t=1"><input type="text" id="captcha" name="captcha" class="captcha" maxlength="7"></div>
<input type="button" value="Lưu nháp" onclick="Draft()"><input type="button" value="Đăng tin" onclick="AddProperty()"><input type="button" value="Nhập lại">
</form>
<div class="submit-result-box"><p class="message">Đăng tin thành công.<br>Tin của bạn sẽ được đăng sau khi kiểm duyệt.</p><a href="/quan-ly-ca-nhan.html">Xem tin vừa đăng</a></div>
</div>
<div class="member-inform-popup"><div class="title"></div><div class="content"></div></div>
<iframe id="post_target" name="post_target"></iframe>
<script>
${COMMON_JS}
const post = async u => (await (await fetch(u, { method: 'POST' })).text()).trim();
const F = id => document.querySelector('.post-content #' + id);
async function GetDistricts() { F('phuong').innerHTML = '<option value="">---- Phường/Xã ----</option>'; F('duong').innerHTML = '<option value="">---- Đường/Phố ----</option>';
  F('huyen').innerHTML = await post('/handler/Handler.ashx?command=2&matinh=' + F('tinh').value); }
async function GetWards() { F('phuong').innerHTML = await post('/handler/Handler.ashx?command=3&mahuyen=' + F('huyen').value); }
async function GetStreets() { F('duong').innerHTML = await post('/handler/Handler.ashx?command=4&mahuyen=' + F('huyen').value); }
async function GetProjects() { F('project').innerHTML = await post('/handler/Handler.ashx?command=16&mahuyen=' + F('huyen').value); }
function Draft() { S.draftClicked = true; save(); }
function ShowPostError(title, content) { $('.member-inform-popup .content').innerHTML = content; $('.member-inform-popup').classList.add('show'); }
function FindPhoneInString(str) { str = String(str || '').replace(/[^a-zA-Z0-9]/g, ''); let i = str.indexOf('0');
  while (i !== -1) { if (str.length - i > 9) { if (/^\\d{10}$/.test(str.substring(i, i + 10))) return true; i = str.indexOf('0', i + 1); } else return false; } return false; }
let selectedFiles = [];
F('img').addEventListener('change', event => {
  selectedFiles = [...selectedFiles, ...Array.from(event.target.files)];
  for (const file of event.target.files) { const reader = new FileReader(); reader.onload = () => { const item = document.createElement('div'); item.className = 'item'; item.textContent = file.name; $('.lst-upload-image').appendChild(item); }; reader.readAsDataURL(file); }
});
function GetImageSize() { const input = F('img'); let size = 0; for (let i = 0; i < input.files.length; i++) size += input.files[0].size; return size / (1024 * 1024); }
async function AddProperty() {
  if (await post('/handler/Handler.ashx?command=10') !== '1') { const box = document.createElement('div'); box.innerHTML = '<input type="password">'; document.body.appendChild(box); return; }
  if (await post('/publish/handler/Handler.ashx?command=14&status=1') != 1) { ShowPostError('Xảy ra lỗi', 'Tài khoản của bạn chưa được chứng thực, bạn chỉ có thể đăng được 2 tin.'); return; }
  if (!F('agree').checked) { ShowPostError('Xảy ra lỗi', 'Bạn chưa cam kết thông tin mô tả về tài sản là đúng sự thật.'); return; }
  const v = id => F(id).value; let err = '';
  if (v('tieude').length < 30 || v('tieude').length > 90) err += '- Tiêu đề từ 30 - 90 ký tự.';
  if (v('noidung').length < 200) err += '- Nội dung từ 200 - 40000 ký tự.';
  if (FindPhoneInString(v('noidung'))) err += '- Nội dung không được để số điện thoại.';
  if (v('duong') === '') err += '- Chưa chọn đường/phố.';
  if (!/^\\d+$/.test(v('dientich'))) err += '- Diện tích chỉ nhập số nguyên.';
  if (!/^\\d+$/.test(v('gia'))) err += '- Số tiền chỉ nhập số nguyên.';
  if (['1','2','3','4'].includes(v('loaibds')) && (!v('solau') || !v('sophongngu'))) err += '- Chưa nhập số lầu / phòng ngủ';
  if (!v('captcha')) err += '- Chưa nhập mã an toàn.';
  if (err) { ShowPostError('Xảy ra lỗi', err); return; }
  if (await post('/handler/Handler.ashx?command=11&captcha=' + v('captcha')) == 1) {
    Object.assign(S, { loaitin: v('loaitin'), loaibds: v('loaibds'), tinh: v('tinh'), huyen: v('huyen'), phuong: v('phuong'), duong: v('duong'),
      diachi: v('diachi'), project: v('project'), dientich: v('dientich'), gia: v('gia'), cachtinh: v('cachtinh'), chieungang: v('chieungang'),
      chieudai: v('chieudai'), huong: v('huong'), duongrong: v('duongrong'), phaply: v('phaply'), solau: v('solau'), sophongngu: v('sophongngu'),
      tieude: v('tieude'), noidung: v('noidung'), captcha: v('captcha'), photos: F('img').files.length, agree: F('agree').checked,
      hinhthucdang: document.querySelector('input[name=hinhthucdang]:checked').value, submitted: true });
    save();
    F('form1').submit();
  } else { alert('Mã an toàn không đúng.'); $('img.captchagenerator').src = '/CaptchaGenerator.ashx?t=' + Math.random(); }
}
function finish_post(result, message) {
  if (result == 1) { F('form1').style.display = 'none'; $('.submit-result-box').style.display = 'block'; }
  else { alert(message || 'Thông tin nhập không hợp lệ.'); $('img.captchagenerator').src = '/CaptchaGenerator.ashx?t=' + Math.random(); }
}
</script></body></html>`
}

// Cafeland: form 6 bước (theo trang thật đọc 08/12/2026): chọn loại tin thì trang tự sang bước Vị trí; vị trí chọn trong hộp #locationModal
// (tỉnh → phường / xã → đường, danh sách tải chậm, đường không có thì gõ tay); ảnh tải lên ngay khi chọn (mỗi ảnh có mã, nhóm ảnh); bước 6 trang
// chọn sẵn gói trả tiền; "Đồng ý đăng tin" gửi form thường (POST) sang /tai-khoan/dang-tin/ban-mua. Máy chủ giả ở blocks-electron-smoke.
// Chế độ: ai (hiện hộp AI khi chọn loại), noStreet (đường không có trong danh sách), loadError (không tải được phường / xã), dup (nội dung trùng),
// photoFail (một ảnh tải lỗi), fee (phí tin thường miễn phí khác 0), contact (false = chưa có tên / SĐT liên hệ).
function cafeland({ rent = false, ai = false, noStreet = false, loadError = false, dup = false, photoFail = false, fee = 0, contact = true, lateList = false } = {}) {
  const sale = [['1-2', 'Bán nhà riêng', '1'], ['1-1', 'Bán nhà phố dự án', '1'], ['1-5', 'Bán căn hộ chung cư', '1'], ['2-11', 'Bán đất', '2']]
  const lease = [['3-2', 'Cho thuê nhà riêng', '3'], ['3-5', 'Cho thuê căn hộ', '3'], ['3-6', 'Cho thuê văn phòng', '3'], ['3-15', 'Cho thuê phòng trọ', '3']]
  const cats = (rent ? lease : sale).map(([code, label, group]) => `<div class="cat" data-group="${group}"><input type="radio" name="listingCategory"
    id="listingType-${code}" value="${code}" data-cat-id="${code.split('-')[0]}" data-type-id="${code.split('-')[1]}" style="opacity:0;position:absolute"><label for="listingType-${code}">${label}</label></div>`).join('')
  const opts = (pairs) => pairs.map(([v, t]) => `<option value="${v}">${t}</option>`).join('')
  const nums = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => [String(a + i), String(a + i)])
  return `<!doctype html><html><head><meta charset="utf-8"><title>Đăng tin nhà đất | CafeLand</title><style>
.cl-section{display:none}.cl-section.is-active-step{display:block}.d-none{display:none!important}
.modal{display:none}.modal.show{display:block}#stepError{display:none}#stepError.is-visible{display:block}
input,select,textarea,button{display:block;margin:2px}#locationManualStreetMount{display:none}</style></head><body>
<form id="propertyForm" method="post" action="/tai-khoan/dang-tin/ban-mua" data-duplicate-content-check-url="/tai-khoan/dang-tin/kiem-tra-noi-dung-trung">
<input type="hidden" name="purpose" value="${rent ? 'rent' : 'sale'}">
<section class="cl-section is-active-step" data-step="0">
${rent ? '' : `<input type="radio" name="listingSaleCategory" id="saleCategory1" value="1" checked><label for="saleCategory1">Nhà bán</label>
<input type="radio" name="listingSaleCategory" id="saleCategory2" value="2"><label for="saleCategory2">Đất bán</label>`}
<div id="cats">${cats}</div></section>
<section class="cl-section" data-step="1">
<button type="button" id="provinceControl">Chọn tỉnh</button><button type="button" id="wardControl" disabled>Chọn phường</button>
<button type="button" id="streetControl" disabled>Chọn đường</button>
<select id="province" name="province"><option value="">--</option></select><select id="ward" name="ward"><option value="">--</option></select>
<select id="street" name="street"><option value="">--</option></select>
<input type="text" id="houseNumber" name="house_number" maxlength="100"></section>
<section class="cl-section" data-step="2">
<input type="text" id="landArea" name="land_area"><input type="text" id="floorArea" name="floor_area">
<input type="text" id="price" name="price"><input type="checkbox" id="negotiable" name="negotiable" value="1">
<input type="text" id="width" name="width"><input type="text" id="depth" name="depth">
<input type="text" id="bedrooms" name="bedrooms"><input type="text" id="bathrooms" name="bathrooms">
<input type="number" id="maxOccupants" name="max_occupants" min="1"><input type="number" id="minimumLeaseTerm" name="minimum_lease_term" min="1">
<select id="minimumLeaseTermUnit" name="minimum_lease_term_unit"><option value="month">Tháng</option><option value="year" selected>Năm</option></select>
<select id="floors" name="floors"><option value="">--</option>${opts(nums(1, 50))}</select>
<select id="houseDirection" name="house_direction"><option value="">--</option>${opts([['1', 'Đông'], ['2', 'Tây'], ['3', 'Nam'], ['4', 'Bắc'], ['5', 'Đông Bắc'], ['6', 'Đông Nam'], ['7', 'Tây Bắc'], ['8', 'Tây Nam']])}</select>
<select id="legal" name="legal"><option value="">--</option>${opts([['1', 'Sổ hồng'], ['3', 'Giấy tay'], ['5', 'Đang hợp thức hóa'], ['7', 'Hợp đồng']])}</select>
<select id="furniture" name="furniture"><option value="">--</option>${opts([['1', 'Không'], ['2', 'Cơ bản'], ['3', 'Đầy đủ']])}</select>
<select id="roadWidth" name="road_width"><option value="">--</option>${opts(nums(2, 18))}</select></section>
<section class="cl-section" data-step="3">
<input type="text" id="listingTitle" name="title" maxlength="100"><textarea id="description" name="description" maxlength="2000"></textarea>
<input type="text" id="contactName" name="contact_name" value="${contact ? 'Lan' : ''}"><input type="text" id="contactMobile" name="contact_mobile" value="${contact ? '0900000000' : ''}">
<div id="duplicateContentWarning" class="d-none" data-block-checking="Đang đối chiếu tiêu đề và mô tả. Vui lòng chờ kết quả trước khi tiếp tục."></div></section>
<section class="cl-section" data-step="4">
<div id="previewGrid"></div><select id="bulkImageRoleSelect"><option value="">Chọn nhóm</option><option value="plan">Hình ảnh chung</option><option value="front">Mặt tiền</option></select>
<button type="button" id="applyBulkImageRole">Áp dụng</button><input type="hidden" name="images" id="imagesField"></section>
<section class="cl-section" data-step="5">
<input type="radio" name="listing_package_choice" id="listingPackage_standard" value="standard" checked><label for="listingPackage_standard">Tin thường 33.000 đ/tuần</label>
<input type="radio" name="listing_package_choice" id="listingPackage_standard_free" value="standard_free"><label for="listingPackage_standard_free">Tin Thường (miễn phí)</label>
<select id="listingPackageWeeks" name="listing_package_weeks"><option value="1">1 tuần</option><option value="2" selected>2 tuần</option></select>
<input type="hidden" name="listing_package_id" value="standard"><input type="hidden" name="listing_package_total" value="66000"></section>
</form>
<input type="file" style="display:none" id="imageInput" multiple accept="image/*">
<div id="stepError"><span></span></div><button type="button" id="nextStepBtn">Tiếp tục</button>
<div class="modal" id="aiEntryModal"><button type="button" id="chooseManualBtn">Tự nhập</button></div>
<div class="modal" id="locationModal"><button type="button" class="btn-close" data-bs-dismiss="modal" aria-label="Đóng"></button><strong id="locationModalCurrent"></strong>
<label id="locationManualStreetToggle"><input type="checkbox" id="locationManualStreetCheckbox"> Nhập tên đường, phố khác</label>
<div class="cl-location-modal-options" id="locationModalOptions"></div>
<div id="locationManualStreetMount"><input type="text" id="locationManualStreetInput" maxlength="100"><button type="button" class="cl-location-manual-street-submit">Dùng tên đường này</button></div></div>
<script>
${COMMON_JS}
S.nextClicks = 0; save();
const FEE = ${Number(fee)};
const MODE = ${JSON.stringify({ ai, noStreet, loadError, dup, photoFail, lateList })};
const CHECKING = 'Đang đối chiếu tiêu đề và mô tả. Vui lòng chờ kết quả trước khi tiếp tục.';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const form = $('#propertyForm'), btn = $('#nextStepBtn'), stepError = $('#stepError'), modal = $('#locationModal');
const sections = Array.from(document.querySelectorAll('.cl-section'));
const active = () => sections.findIndex(s => s.classList.contains('is-active-step'));
function go(i) { sections.forEach((s, j) => s.classList.toggle('is-active-step', j === i)); btn.textContent = i === 5 ? 'Đồng ý đăng tin' : 'Tiếp tục'; hideError(); }
function showError(t) { stepError.querySelector('span').textContent = t; stepError.classList.add('is-visible'); }
function hideError() { stepError.classList.remove('is-visible'); }
// 1. Loại tin: chọn xong trang tự sang bước Vị trí (có khi hỏi "dùng AI hay tự nhập" trước).
const syncCats = () => { const g = (document.querySelector('input[name=listingSaleCategory]:checked') || {}).value;
  document.querySelectorAll('#cats .cat').forEach(c => { c.style.display = !g || c.dataset.group === g || c.dataset.group === '3' ? 'block' : 'none'; }); };
document.querySelectorAll('input[name=listingSaleCategory]').forEach(r => r.addEventListener('change', syncCats)); syncCats();
document.querySelectorAll('input[name=listingCategory]').forEach(r => r.addEventListener('change', async () => {
  S.category = r.value; save();
  const land = ['1-1', '1-2', '2-11'].includes(r.value);
  $('#landArea').style.display = land ? 'block' : 'none'; $('#landArea').required = land; $('#floorArea').style.display = land ? 'none' : 'block'; $('#floorArea').required = !land;
  // Ô bắt buộc theo loại (form thật 09/12/2026): căn hộ cần phòng ngủ, phòng trọ cần số người tối đa, nhà / văn phòng cho thuê cần thời hạn thuê
  // tối thiểu. Trang giả để sẵn đơn vị Năm (trang thật để Tháng) để kiểm block chọn Tháng.
  const show = (id, on) => { $('#' + id).style.display = on ? 'block' : 'none'; $('#' + id).required = on && id !== 'minimumLeaseTermUnit'; };
  show('bedrooms', !['3-6', '3-15'].includes(r.value)); $('#bedrooms').required = ['1-5', '3-5'].includes(r.value);
  show('maxOccupants', r.value === '3-15');
  show('minimumLeaseTerm', ['3-1', '3-2', '3-3', '3-6'].includes(r.value)); show('minimumLeaseTermUnit', ['3-1', '3-2', '3-3', '3-6'].includes(r.value));
  // Nhóm ảnh theo loại (form thật 09/12/2026): văn phòng có bộ nhóm riêng, "Hình ảnh chung" mã office_amenities.
  $('#bulkImageRoleSelect').innerHTML = r.value === '3-6'
    ? '<option value="">Chọn nhóm</option><option value="office_amenities">Hình ảnh chung</option><option value="office_space">Không gian văn phòng</option>'
    : '<option value="">Chọn nhóm</option><option value="plan">Hình ảnh chung</option><option value="front">Mặt tiền</option>';
  await sleep(300);
  if (MODE.ai && !S.aiDone) { $('#aiEntryModal').classList.add('show'); return; }
  go(1);
}));
$('#chooseManualBtn').addEventListener('click', () => { S.aiDone = true; save(); $('#aiEntryModal').classList.remove('show'); go(1); });
// 2. Vị trí
const LOC = { provinces: ['Hà Nội', 'TP. Hồ Chí Minh', 'Đà Nẵng'], wards: { 'TP. Hồ Chí Minh': ['Tân Hưng', 'Tân Mỹ', 'Bến Thành', 'Thủ Dầu Một'], 'Hà Nội': ['Hoàn Kiếm'] },
  streets: { 'Tân Hưng': MODE.noStreet ? ['Bác sĩ Yersin', 'Lê Văn Lương'] : ['Bác sĩ Yersin', 'Lê Văn Lương', 'Nguyễn Thị Thập', 'Cầu vượt Nguyễn Thị Thập'] } };
let stage = '';
// lateList: danh sách tỉnh về sau 2 giây; hộp mở trước lúc đó thì đứng "Đang tải" mãi (trang thật không vẽ lại), mở lại sau mới có.
let provincesReady = !MODE.lateList;
if (MODE.lateList) setTimeout(() => { provincesReady = true; }, 2000);
$('#locationModal .btn-close').addEventListener('click', () => { modal.classList.remove('show'); S.modalClosed = (S.modalClosed || 0) + 1; save(); });
const choose = (id, value) => { const sel = $('#' + id); if (!Array.from(sel.options).some(o => o.value === value)) sel.add(new Option(value, value)); sel.value = value; };
async function render() {
  $('#locationModalCurrent').textContent = stage === 'province' ? 'Tỉnh/Thành phố' : stage === 'ward' ? 'Phường/Xã' : 'Đường';
  $('#locationManualStreetToggle').style.display = stage === 'street' ? 'flex' : 'none';
  $('#locationManualStreetCheckbox').checked = false; $('#locationManualStreetMount').style.display = 'none';
  const box = $('#locationModalOptions'); box.classList.remove('d-none');
  box.innerHTML = '<div class="cl-location-modal-empty">Đang tải dữ liệu...</div>';
  if (stage === 'province' && !provincesReady) { box.innerHTML = '<div class="cl-location-modal-empty">Đang tải danh sách địa điểm Vui lòng đợi trong giây lát.</div>'; return; }
  const mine = stage;
  await sleep(stage === 'street' ? 1500 : 500);
  if (stage !== mine) return;
  if (stage === 'ward' && MODE.loadError) { box.innerHTML = '<div class="cl-location-modal-empty"><strong>Không tải được danh sách phường/xã</strong> Vui lòng thử lại</div>'; return; }
  const list = stage === 'province' ? LOC.provinces : stage === 'ward' ? (LOC.wards[$('#province').value] || []) : (LOC.streets[$('#ward').value] || []);
  if (!list.length) { box.innerHTML = '<div class="cl-location-modal-empty">Không tìm thấy dữ liệu</div>'; return; }
  box.innerHTML = list.map(t => '<button type="button" class="cl-location-modal-option"><span class="cl-location-option-label">' + t + '</span></button>').join('');
  box.querySelectorAll('.cl-location-modal-option').forEach(b => b.addEventListener('click', () => pick(b.innerText.trim())));
}
function pick(label) {
  if (stage === 'province') { choose('province', label); $('#ward').value = ''; $('#street').value = ''; $('#wardControl').disabled = false; $('#streetControl').disabled = true; stage = 'ward'; render(); return; }
  if (stage === 'ward') { choose('ward', label); $('#street').value = ''; $('#streetControl').disabled = false; stage = 'street'; render(); return; }
  choose('street', label); S.manualStreet = false; save(); modal.classList.remove('show');
}
$('#locationManualStreetCheckbox').addEventListener('change', e => { $('#locationModalOptions').classList.toggle('d-none', e.target.checked); $('#locationManualStreetMount').style.display = e.target.checked ? 'block' : 'none'; });
document.querySelector('.cl-location-manual-street-submit').addEventListener('click', () => {
  const v = $('#locationManualStreetInput').value.trim(); if (!v) return; choose('street', v); S.manualStreet = true; save(); modal.classList.remove('show');
});
for (const [id, st] of [['provinceControl', 'province'], ['wardControl', 'ward'], ['streetControl', 'street']]) {
  $('#' + id).addEventListener('click', () => { stage = st; modal.classList.add('show'); render(); });
}
// 3. Giá: trang tự thêm dấu chấm ngăn nghìn.
$('#price').addEventListener('input', e => { const d = e.target.value.replace(/[^0-9]/g, ''); e.target.value = d.replace(/\\B(?=(\\d{3})+(?!\\d))/g, '.'); });
// 5. Ảnh: tải lên ngay khi chọn, mỗi ảnh có mã; trang gán nhóm "Ảnh đại diện" cho mọi ảnh, chỉ ảnh đầu là ảnh bìa.
let photoIndex = 0;
$('#imageInput').addEventListener('change', e => {
  for (const file of Array.from(e.target.files)) {
    const i = photoIndex++; const item = document.createElement('div'); item.className = 'cl-preview-item is-uploading'; item.dataset.filename = file.name;
    item.innerHTML = '<input type="checkbox" class="cl-preview-select">' + file.name; $('#previewGrid').appendChild(item);
    setTimeout(() => {
      item.classList.remove('is-uploading');
      if (MODE.photoFail && i === 1) { item.classList.add('is-error'); showError('Ảnh ' + file.name + ' không tải lên được, vui lòng chọn ảnh khác.'); return; }
      item.dataset.token = 'tok' + i; item.dataset.role = 'cover'; item.dataset.isCover = i === 0 ? '1' : '0'; item.classList.add('is-assigned');
    }, 400 + i * 200);
  }
  e.target.value = '';
});
$('#applyBulkImageRole').addEventListener('click', () => { const role = $('#bulkImageRoleSelect').value; if (!role) return;
  document.querySelectorAll('#previewGrid .cl-preview-item').forEach(it => { const box = it.querySelector('.cl-preview-select'); if (box.checked) { it.dataset.role = role; box.checked = false; } }); S.roleApplied = (S.roleApplied || 0) + 1; save(); });
// 6. Gói: chọn Tin Thường miễn phí thì chỉ còn 1 tuần.
document.querySelectorAll('input[name=listing_package_choice]').forEach(r => r.addEventListener('change', () => {
  const free = r.value === 'standard_free';
  form.querySelector('[name=listing_package_id]').value = r.value;
  form.querySelector('[name=listing_package_total]').value = String(free ? FEE : 66000);
  $('#listingPackageWeeks').innerHTML = free ? '<option value="1">1 tuần</option>' : '<option value="1">1 tuần</option><option value="2" selected>2 tuần</option>';
}));
function validate(i) {
  if (i === 1 && (!$('#province').value || !$('#ward').value || !$('#street').value)) return 'Vui lòng chọn đầy đủ vị trí.';
  if (i === 2) { const area = $('#landArea').required ? $('#landArea') : $('#floorArea'); if (!(Number(area.value) > 0)) return 'Vui lòng nhập diện tích.';
    if (!$('#price').value && !$('#negotiable').checked) return 'Vui lòng nhập giá hoặc chọn thỏa thuận.';
    if ($('#bedrooms').required && !$('#bedrooms').value) return 'Số phòng ngủ là thông tin bắt buộc.';
    if ($('#maxOccupants').required && !$('#maxOccupants').value) return 'Số người tối đa là thông tin bắt buộc.';
    if ($('#minimumLeaseTerm').required && !$('#minimumLeaseTerm').value) return 'Thời hạn thuê tối thiểu là thông tin bắt buộc.'; }
  if (i === 3) { if ($('#listingTitle').value.trim().length < 10) return 'Tiêu đề tối thiểu 10 ký tự.'; if (!$('#description').value.trim()) return 'Vui lòng nhập mô tả.';
    if (!$('#contactName').value || !$('#contactMobile').value) return 'Vui lòng nhập thông tin liên hệ.'; }
  if (i === 4) { const items = Array.from(document.querySelectorAll('#previewGrid .cl-preview-item')); if (!items.length) return 'Vui lòng tải lên ít nhất 1 ảnh.';
    if (items.some((it, k) => !it.dataset.token || (k > 0 && it.dataset.role === 'cover'))) return 'Vui lòng gán nhóm cho từng ảnh.'; }
  return '';
}
btn.addEventListener('click', async () => {
  const i = active(); S.nextClicks += 1; save();
  const err = validate(i); if (err) { showError(err); return; }
  if (i === 3) {
    showError(CHECKING); btn.disabled = true; await sleep(1200); btn.disabled = false;
    if (MODE.dup) { showError('Phát hiện tin tương đồng 86% trong khu vực đã chọn. Bạn cần chỉnh nội dung để tiếp tục.'); return; }
  }
  if (i === 5) {
    $('#imagesField').value = JSON.stringify(Array.from(document.querySelectorAll('#previewGrid .cl-preview-item')).map(it => ({ token: it.dataset.token, role: it.dataset.role, cover: it.dataset.isCover })));
    S.submitted = true; save();
    window.CAFELAND_REALPOST_SUBMITTING = true;
    HTMLFormElement.prototype.submit.call(form);
    return;
  }
  go(i + 1);
});
</script></body></html>`
}

const CAFELAND_LOGIN = `<!doctype html><html><head><meta charset="utf-8"><title>Đăng nhập | CafeLand</title></head><body>
<form><input type="text" name="email"><input type="password" name="password"><button>Đăng nhập</button></form></body></html>`
// Trang sau khi gửi: thành công, trang từ chối, hoặc thiếu số dư.
function cafelandResult(kind) {
  const body = kind === 'reject' ? '<div class="alert alert-danger">Đăng tin thất bại: Tiêu đề trùng với tin bạn đã đăng.</div>'
    : kind === 'topUp' ? '<p>Số dư ví không đủ để thanh toán gói tin. Vui lòng nạp tiền.</p>'
    : '<p>Đang chuyển trang…</p><script>setTimeout(() => location.replace("/tai-khoan/tin-dang.html"), 300)</script>'
  return `<!doctype html><html><head><meta charset="utf-8"><title>Quản lý tin đăng | CafeLand</title></head><body>${body}</body></html>`
}
// Quản lý tin Cafeland (đọc 09/12/2026): mỗi tin một hàng <tr>, trạng thái ở td.listing-status-column, link sửa / xem theo listing_id; tin mới
// đăng không chắc đứng đầu (bộ chạy chọn hàng theo tiêu đề), nên trang giả để một tin cũ khác tiêu đề lên trước.
const CAFELAND_MANAGE = `<!doctype html><html><head><meta charset="utf-8"><title>Tin đăng | CafeLand</title></head><body>
<h1>Tin đăng</h1><div class="app-toast-modal"><div class="toast-body">Thao tác đã được ghi nhận.</div></div>
<table><tbody>
<tr><td><a href="https://nhadat.cafeland.vn/cho-thue-can-ho-quan-1-2140000.html">Cho thuê căn hộ Quận 1 view sông</a> Mã 26122140000</td>
  <td class="listing-status-column">Đang hiển thị</td><td><a href="/tai-khoan/tin-dang/xem?listing_id=2140000">Xem</a></td></tr>
<tr><td><a href="https://nhadat.cafeland.vn/ban-nha-hem-xe-hoi-nguyen-thi-thap-quan-7-62m2-4-phong-ngu-so-hong-rieng-2145678.html">Bán nhà hẻm xe hơi Nguyễn Thị Thập Quận 7, 62m2, 4 phòng ngủ, sổ hồng riêng</a> Mã 26122145678</td>
  <td class="listing-status-column">Chờ duyệt</td><td><a href="/tai-khoan/tin-dang/xem?listing_id=2145678">Xem</a> <a href="/tai-khoan/chinh-sua/2145678">Sửa</a></td></tr>
</tbody></table></body></html>`

// jQuery tối giản cho trang Guland giả: chỉ những gì script đăng tin và trang dùng (val, trigger, append, ajax, ajaxSend / ajaxComplete).
const GL_JQUERY = `(function () {
  const sendHooks = [], doneHooks = [];
  function W(nodes) { this.nodes = nodes; this.length = nodes.length; nodes.forEach((n, i) => { this[i] = n; }); }
  W.prototype.val = function (v) { if (v === undefined) return this.nodes[0] ? this.nodes[0].value : undefined; this.nodes.forEach(n => { n.value = v; }); return this; };
  W.prototype.trigger = function (t) {
    const type = typeof t === 'string' ? t : t.type;
    const params = typeof t === 'object' ? t.params : undefined;
    this.nodes.forEach(n => n.dispatchEvent(params !== undefined ? new CustomEvent(type, { bubbles: true, detail: params }) : new Event(type, { bubbles: true })));
    return this;
  };
  W.prototype.append = function (x) { this.nodes.forEach(n => n.appendChild(x)); return this; };
  W.prototype.ajaxSend = function (fn) { sendHooks.push(fn); return this; };
  W.prototype.ajaxComplete = function (fn) { doneHooks.push(fn); return this; };
  function jq(x) {
    if (typeof x === 'string') return new W(Array.from(document.querySelectorAll(x)));
    if (x instanceof W) return x;
    return new W(x ? [x] : []);
  }
  jq.ajax = async function (s) {
    const xhr = { status: 0, responseText: '', responseJSON: undefined };
    sendHooks.forEach(f => f({}, xhr, s));
    try {
      const body = s.data == null ? undefined : s.data instanceof FormData ? s.data : new URLSearchParams(s.data);
      const r = await fetch(s.url, { method: s.type || 'GET', body });
      xhr.status = r.status; xhr.responseText = await r.text();
      try { xhr.responseJSON = JSON.parse(xhr.responseText); } catch (e) { /* không phải JSON */ }
    } catch (e) { xhr.status = 0; }
    doneHooks.forEach(f => f({}, xhr, s));
    return xhr.responseJSON;
  };
  window.jQuery = jq;
})();`

// Guland (guland.vn/ky-gui) giả theo trang thật 08/12/2026: một trang, các phần hiện / ẩn theo loại và nhu cầu, danh sách quận / phường tải sau
// khi chọn, đường bắt buộc chọn trong danh sách ở TP.HCM / Hà Nội, ảnh tải lên ngay khi chọn, nút "Đăng bán ngay" hỏi tin trùng rồi kiểm form
// rồi gửi tin (create-3), thành công thì chuyển trang sau 2 giây. mode: loadError (danh sách quận không về), contact (false = chưa có liên hệ).
function guland({ loadError = false, contact = true } = {}) {
  const opts = pairs => pairs.map(([v, t]) => `<option value="${v}">${t}</option>`).join('')
  const PROVINCES = [['01', 'Hà Nội'], ['79', 'Hồ Chí Minh'], ['48', 'Đà Nẵng'], ['31', 'Hải Phòng'], ['92', 'Cần Thơ'], ['74', 'Bình Dương'], ['75', 'Đồng Nai'],
    ['56', 'Khánh Hòa'], ['46', 'Thừa Thiên Huế'], ['66', 'Đắk Lắk']]
  const DIRS = opts([['1', 'Đông'], ['2', 'Tây'], ['3', 'Nam'], ['4', 'Bắc'], ['5', 'Đông Bắc'], ['6', 'Đông Nam'], ['7', 'Tây Bắc'], ['8', 'Tây Nam']])
  return `<!doctype html><html><head><meta charset="utf-8"><title>Đăng tin ký gửi nhà đất Guland</title><style>
.d-none{display:none!important}.help-block-error{display:none;color:red}.help-block-error.show{display:block}
.sweet-alert{display:none}.sweet-alert.visible{display:block}input,select,textarea,button{display:block;margin:2px}</style>
<script>${GL_JQUERY}</script></head><body>
<a href="/tin-da-dang-1/mua-ban-bat-dong-san">tin đăng bán</a>
<form id="form-create-post" onsubmit="return false">
<label><input type="radio" name="is_public" value="1"> Đăng công khai</label><label><input type="radio" name="is_public" value="0" checked> Lưu riêng tư</label>
<label><input type="radio" name="method" value="1" checked> Cần bán</label><label><input type="radio" name="method" value="2"> Cho thuê</label>
<select id="province_id_create_post" name="province_id"><option value="">Vui lòng chọn</option>${opts(PROVINCES)}</select>
<span class="help-block-error" data-for="province_id">Vui lòng chọn tỉnh / thành phố</span>
<select id="district_id" name="district_id"><option value="">Vui lòng chọn</option></select>
<span class="help-block-error" data-for="district_id">Vui lòng chọn quận / huyện</span>
<select id="ward_id" name="ward_id"><option value="">Vui lòng chọn</option></select>
<span class="help-block-error" data-for="ward_id">Vui lòng chọn phường / xã</span>
<span class="js-hcm-road-id-required-mark">(*)</span><select id="road_id_create_post" name="road_id"><option value="">Chọn đường</option></select>
<span class="help-block-error" data-for="road_id">Vui lòng chọn đường</span>
<input type="text" name="address" placeholder="Số nhà">
<select id="Form__SelectPropertyType" name="bds_type"><option value="">Chọn loại</option>${opts([['34', 'Nhà riêng'], ['1', 'Đất'], ['18', 'Căn hộ chung cư'],
    ['26', 'Kho, nhà xưởng'], ['25', 'Nhà trọ'], ['52', 'Văn phòng']])}</select>
<span class="help-block-error" data-for="bds_type">Vui lòng chọn loại bất động sản</span>
<div id="info-dat" class="d-none"><input name="size"><input name="size_with_people"><input name="horizontal"><input name="long">
<select name="direction"><option value="">--</option>${DIRS}</select></div>
<div id="info-xay-dung" class="d-none"><input name="size_floor" class="js-size-floor-building"><input name="number_floor" class="js-number-floor">
<input name="built_years"><span class="help-block-error" data-for="built_years">Vui lòng nhập số năm xây dựng</span>
<input name="number_bed_room"><input name="number_bath_room"><select name="direction_door"><option value="">--</option>${DIRS}</select>
<select name="furniture_status"><option value="">--</option>${opts([['day-du', 'Đầy đủ'], ['co-ban', 'Cơ bản'], ['khong-co', 'Không có']])}</select>
<select name="construction_type"><option value="">--</option>${opts([['cap4-mai-bang-btct', 'Cấp 4'], ['nha-pho-2-3-tang', 'Nhà phố 2 - 3 tầng'],
    ['nha-pho-4-5-tang', 'Nhà phố 4 - 5 tầng']])}</select></div>
<div id="info-can-ho" class="d-none"><input name="size_floor_apartment" class="js-size-floor-apartment">
<input name="number_bed_room_apartment" class="js-number-bed-room-apartment"><input name="number_bath_room">
<select name="direction"><option value="">--</option>${DIRS}</select></div>
<div id="info-duong" class="d-none"><input name="road"><select name="road_position"><option value="">--</option>${opts([['mat-tien', 'Mặt tiền'],
    ['hem-rat-lon', 'Hẻm rất lớn'], ['hem-o-to-lon', 'Hẻm ô tô lớn'], ['hem-thong', 'Hẻm thông'], ['hem-xe-may', 'Hẻm xe máy'], ['hem-nho-cut', 'Hẻm nhỏ, cụt']])}</select></div>
<div id="info-gia-ban" class="d-none"><input name="price"><span class="help-block-error" data-for="price-ban">Vui lòng nhập giá bán</span></div>
<div id="info-gia-thue" class="d-none"><input name="price"><span class="help-block-error" data-for="price-thue">Vui lòng nhập giá thuê</span></div>
<div id="info-phap-ly" class="d-none">${['so-hong', 'so-chung', 'cho-lay-so', 'chua-co-so'].map(v => `<label><input type="radio" name="legal_book_type" value="${v}"> ${v}</label>`).join('')}
<label class="form-label">Tình trạng sổ</label><label><input type="radio" name="legal_book_status" value="so-san" checked> Sổ sẵn</label><label><input type="radio" name="legal_book_status" value="cam-ngan-hang"> Đang cầm ngân hàng</label>
<span class="help-block-error" data-for="legal">Vui lòng chọn pháp lý</span></div>
<span class="help-block-error" data-for="area">Vui lòng nhập diện tích</span>
<textarea name="title"></textarea><span class="help-block-error" data-for="title">Tiêu đề tối thiểu 30 ký tự</span>
<textarea name="amenity"></textarea><span class="help-block-error" data-for="amenity">Mô tả tối thiểu 60 ký tự</span>
<input type="file" style="display:none" id="file_real" multiple accept="image/*"><div id="image_reals"></div>
<span class="help-block-error" data-for="images">Vui lòng bổ sung hình ảnh thực tế</span>
<label><input type="radio" name="user_type" value="1"> Môi giới</label><label><input type="radio" name="user_type" value="2"> Chính chủ</label>
<input name="user_create_name" value="${contact ? 'Lan' : ''}"><input name="user_create_phone" value="${contact ? '0900000000' : ''}">
<label><input type="radio" name="post_type_vip" value="1"> Tin thường</label><label><input type="radio" name="post_type_vip" value="2" checked> Tin VIP</label>
</form>
<button type="button" id="btn-save">Đăng bán ngay</button>
<div class="sweet-alert" id="swal"><h2></h2><p></p><button type="button" class="confirm">OK</button></div>
<script>
${COMMON_JS}
S.saveClicks = 0; save();
const MODE = ${JSON.stringify({ loadError })};
const form = $('#form-create-post');
const sleep = ms => new Promise(r => setTimeout(r, ms));
const field = (name, root) => (root || form).querySelector('[name="' + name + '"]');
const checked = name => { const r = form.querySelector('input[name="' + name + '"]:checked'); return r ? r.value : ''; };
const shown = id => !$('#' + id).classList.contains('d-none');
function swal(title, text) { $('#swal h2').textContent = title; $('#swal p').textContent = text || ''; $('#swal').classList.add('visible'); }
$('#swal .confirm').addEventListener('click', () => $('#swal').classList.remove('visible'));
// Phần hiện / ẩn theo loại + nhu cầu.
const LAND = ['1'], BUILD = ['34', '26', '25', '52'], APT = ['18'];
function sync() {
  const t = $('#Form__SelectPropertyType').value, sell = checked('method') === '1';
  $('#Form__SelectPropertyType').querySelector('option[value="52"]').disabled = sell;
  $('#btn-save').textContent = sell ? 'Đăng bán ngay' : 'Cho thuê ngay';
  const on = { 'info-dat': LAND.includes(t) || (BUILD.includes(t) && sell), 'info-xay-dung': BUILD.includes(t), 'info-can-ho': APT.includes(t),
    'info-duong': LAND.includes(t) || BUILD.includes(t), 'info-gia-ban': !!t && sell, 'info-gia-thue': !!t && !sell, 'info-phap-ly': !!t && sell };
  for (const [id, v] of Object.entries(on)) $('#' + id).classList.toggle('d-none', !v);
}
form.querySelectorAll('input[name=method]').forEach(r => r.addEventListener('change', sync));
$('#Form__SelectPropertyType').addEventListener('change', () => { S.bdsType = $('#Form__SelectPropertyType').value; save(); sync(); });
// Danh sách quận (cũ, mã ngắn) + phường (mới, mã dài) theo tỉnh; phường cũ theo quận cũ. Tải sau khi chọn.
const DIST = { '79': [['760', 'Quận 1'], ['778', 'Quận 7'], ['26734', 'Phường Tân Hưng'], ['26737', 'Phường Tân Mỹ']],
  '01': [['005', 'Quận Cầu Giấy'], ['00166', 'Phường Cầu Giấy'], ['00004', 'Phường Ba Đình']] };
const WARD = { '778': [['27487', 'Phường Tân Hưng'], ['27490', 'Phường Tân Phong']], '005': [['00160', 'Phường Dịch Vọng']] };
const fill = (sel, list) => { sel.innerHTML = '<option value="">Vui lòng chọn</option>' + list.map(([v, t]) => '<option value="' + v + '">' + t + '</option>').join(''); };
$('#province_id_create_post').addEventListener('change', async e => {
  fill($('#district_id'), []); fill($('#ward_id'), []); fill($('#road_id_create_post'), []);
  if (MODE.loadError) return;
  await sleep(300); fill($('#district_id'), DIST[e.target.value] || []);
});
$('#district_id').addEventListener('change', async e => {
  fill($('#ward_id'), []); fill($('#road_id_create_post'), []);
  const v = e.target.value; const big = ['79', '01'].includes($('#province_id_create_post').value);
  document.querySelector('.js-hcm-road-id-required-mark').classList.remove('is-required');
  await sleep(300);
  if (v.length < 5) fill($('#ward_id'), WARD[v] || []);
  document.querySelector('.js-hcm-road-id-required-mark').classList.toggle('is-required', big);
});
$('#road_id_create_post').addEventListener('select2:select', e => { S.roadEvent = e.detail && e.detail.text; save(); });
// Giá: trang thêm dấu chấm; số tầng: trang gợi ý loại công trình.
form.querySelectorAll('input[name=price]').forEach(el => el.addEventListener('input', () => { const d = el.value.replace(/[^0-9]/g, ''); el.value = d.replace(/\\B(?=(\\d{3})+(?!\\d))/g, '.'); }));
const suggest = () => { const n = Number(field('number_floor').value); if (!n) return; field('construction_type').value = n <= 1 ? 'cap4-mai-bang-btct' : n <= 3 ? 'nha-pho-2-3-tang' : 'nha-pho-4-5-tang'; };
field('number_floor').addEventListener('keyup', suggest); field('number_floor').addEventListener('change', suggest);
// Ảnh: tải lên ngay khi chọn.
$('#file_real').addEventListener('change', async e => {
  const files = Array.from(e.target.files); window.__kyGuiImageUploadInFlight = true;
  for (const file of files) {
    const data = new FormData(); data.append('file', file);
    const res = await (await fetch('/post/upload-images', { method: 'POST', body: data })).json();
    if (String(res.status) !== '1') { window.__kyGuiImageUploadInFlight = false; swal('Lỗi', res.message || 'Không thể tải ảnh lên'); e.target.value = ''; return; }
    const box = document.createElement('div'); box.className = 'h-rectangle'; box.dataset.image = res.image;
    box.innerHTML = '<img src="https://guland.vn/fake.jpg"><a href="#" class="btn-delete-image">Xóa</a>'; $('#image_reals').appendChild(box);
  }
  window.__kyGuiImageUploadInFlight = false; e.target.value = '';
});
// Kiểm form (như validatePropertyConsignmentForm của trang): hiện câu lỗi dưới ô, không gửi gì.
function showErr(key, on) { const el = form.querySelector('.help-block-error[data-for="' + key + '"]'); if (el) el.classList.toggle('show', on); return !on; }
window.validatePropertyConsignmentForm = function () {
  form.querySelectorAll('.help-block-error').forEach(el => el.classList.remove('show'));
  const sell = checked('method') === '1', dist = $('#district_id').value;
  let ok = true;
  const need = (key, bad) => { if (bad) { showErr(key, true); ok = false; } };
  need('province_id', !$('#province_id_create_post').value);
  need('district_id', !dist);
  need('ward_id', dist && dist.length < 5 && !$('#ward_id').value);
  need('road_id', document.querySelector('.js-hcm-road-id-required-mark').classList.contains('is-required') && !$('#road_id_create_post').value);
  need('bds_type', !$('#Form__SelectPropertyType').value);
  const area = shown('info-dat') ? field('size', $('#info-dat')) : shown('info-can-ho') ? field('size_floor_apartment') : field('size_floor');
  need('area', !(Number(area.value) > 0));
  need(sell ? 'price-ban' : 'price-thue', !field('price', $(sell ? '#info-gia-ban' : '#info-gia-thue')).value);
  need('built_years', sell && shown('info-xay-dung') && !field('built_years').value);
  need('legal', shown('info-phap-ly') && !checked('legal_book_type'));
  need('title', field('title').value.trim().length < 30);
  need('amenity', field('amenity').value.trim().length < 60);
  need('images', !$('#image_reals').querySelectorAll('.h-rectangle').length);
  return ok;
};
function collect() {
  const out = { is_public: checked('is_public'), method: checked('method'), user_type: checked('user_type'), post_type_vip: checked('post_type_vip'),
    bds_type: $('#Form__SelectPropertyType').value, province_id: $('#province_id_create_post').value, district_id: $('#district_id').value, ward_id: $('#ward_id').value,
    road_id: $('#road_id_create_post').value, address: field('address').value, title: field('title').value, amenity: field('amenity').value,
    images: Array.from(document.querySelectorAll('#image_reals .h-rectangle')).map(b => b.dataset.image).join(','),
    user_create_phone: field('user_create_phone').value };
  for (const id of ['info-dat', 'info-xay-dung', 'info-can-ho', 'info-duong', 'info-gia-ban', 'info-gia-thue']) {
    if (!shown(id)) continue;
    $('#' + id).querySelectorAll('input[name], select[name]').forEach(el => { if (el.value !== '') out[el.name] = el.name === 'price' ? el.value.replace(/\\./g, '') : el.value; });
  }
  if (shown('info-phap-ly')) { out.legal_book_type = checked('legal_book_type'); out.legal_book_status = checked('legal_book_status'); }
  return out;
}
// Nút đăng: hỏi tin trùng, kiểm form, rồi mới gửi tin.
$('#btn-save').addEventListener('click', async () => {
  S.saveClicks += 1; save();
  const dup = await jQuery.ajax({ url: '/post/check-dup', type: 'POST', data: { title: field('title').value } });
  if (!dup || String(dup.status) !== '1') { swal('Thông báo', (dup && dup.message) || 'Có lỗi xảy ra'); return; }
  if (!window.validatePropertyConsignmentForm()) return;
  const res = await jQuery.ajax({ url: '/post/create-3', type: 'POST', data: collect() });
  if (res && String(res.status) === '1') { S.posted = true; save(); swal('Thành công', res.message); setTimeout(() => { location.href = res.redirect_url; }, 2000); return; }
  swal('Lỗi', (res && res.message) || 'Có lỗi xảy ra');
});
sync();
</script></body></html>`
}
const GULAND_LOGIN = `<!doctype html><html><head><meta charset="utf-8"><title>Đăng nhập | Guland</title></head><body>
<form><input type="text" name="phone"><input type="password" name="password"><button>Đăng nhập</button></form></body></html>`
const GULAND_POSTED = `<!doctype html><html><head><meta charset="utf-8"><title>Tin đã đăng | Guland</title></head><body><h1>Tin đã đăng</h1>
<div class="c-sdb-card__wrap"><a href="/post/ban-nha-hem-xe-hoi-nguyen-thi-thap-quan-7-4567890">Bán nhà hẻm xe hơi Nguyễn Thị Thập Quận 7</a><span>Mã tin: 4567890</span><span>Chờ duyệt</span></div>
<div class="c-sdb-card__wrap"><a href="/post/cho-thue-can-ho-quan-1-4560001">Cho thuê căn hộ Quận 1</a><span>Mã tin: 4560001</span></div></body></html>`


// Mua Bán (muaban.net/dang-tin) giả theo trang thật 08/12/2026: React, nội dung đang nhập ở localStorage "mbn_posting_classified" (.record), ô
// chọn là khối #<tên ô> (ô ẩn + .value + một nút: trống thì mở hộp chọn, có giá trị thì xoá), hộp chọn .modal-content (h6 / h3, div > p), danh
// sách tải sau khi mở, ô chữ / số ghi vào bản nháp khi rời ô (số lẻ dấu phẩy), tên đường có danh sách của quận + "Thêm tên đường" (gửi tên đường
// mới lên máy chủ: bài kiểm đếm số lần gọi), "Tiếp tục" bước 1 tạo tin (POST /listing/v1/classifieds) rồi hiện bước 2 "Chọn dịch vụ".
// cfg: login (chưa đăng nhập), contact (false = thiếu liên hệ), restore (có tin đang nhập dở), loadError (danh sách phường không về), noStreet,
// photoFail (ảnh thứ 2 lỗi), step2 ('noFree' = không có Tin miễn phí), freePrice (giá Tin miễn phí khác 0).
function mbPage(cfg) {
  const KEY = 'mbn_posting_classified'
  const $ = sel => document.querySelector(sel)
  const rec = () => { try { const r = JSON.parse(localStorage.getItem(KEY) || 'null'); return r && r.record ? r.record : {} } catch (e) { return {} } }
  const save = r => localStorage.setItem(KEY, JSON.stringify({ record: r }))
  const setRec = (k, v) => { const r = rec(); if (v === undefined || v === null || v === '') delete r[k]; else r[k] = v; save(r) }
  const fold = t => String(t || '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/gi, 'd').toLowerCase().trim()
  if (cfg.login) localStorage.removeItem('token'); else localStorage.setItem('token', JSON.stringify('tok-fake'))
  if (cfg.restore) save({ title: 'Tin cũ đang nhập dở' }); else localStorage.removeItem(KEY)
  const CITY = [['30', 'TP.HCM'], ['24', 'Hà Nội'], ['15', 'Bình Dương']]
  const DISTRICT = { 30: [['372', 'Quận 7'], ['363', 'Quận 1'], ['380', 'TP. Thủ Đức - Quận 2']], 24: [['290', 'Quận Cầu Giấy'], ['291', 'Quận Đống Đa']], 15: [['200', 'TP. Thủ Dầu Một']] }
  const WARD = { 372: [['11012', 'Phường Tân Phong'], ['11013', 'Phường Tân Hưng'], ['11014', 'Phường Tân Kiểng']], 290: [['3923', 'Phường Dịch Vọng'], ['3924', 'Phường Dịch Vọng Hậu']], 363: [['10901', 'Phường Bến Nghé']] }
  const MERGE = { 11012: ['11009', 'Phường Tân Hưng, TP.HCM'], 3923: ['16206', 'Phường Cầu Giấy, Hà Nội'] }
  const STREETS = { 372: [['86002', 'Nguyễn Thị Thập'], ['86003', 'Nguyễn Văn Linh'], ['86004', 'Huỳnh Tấn Phát']], 290: [['12751', 'Trần Duy Hưng'], ['12752', 'Xuân Thủy']] }
  if (cfg.noStreet) STREETS[372] = STREETS[372].slice(1)
  const CATS = { 'Bất động sản': { 'Mua bán': [['169', 'Nhà'], ['170', 'Căn hộ'], ['171', 'Đất']],
    'Cho thuê': [['45', 'Nhà'], ['46', 'Căn hộ'], ['47', 'Nhà trọ, phòng trọ'], ['48', 'Văn phòng, mặt bằng'], ['49', 'Nhà xưởng, kho, đất']] }, 'Xe cộ': {}, 'Việc làm': {} }
  const NHA_TYPES = [['2521', 'Biệt thự'], ['2522', 'Nhà hẻm ngõ'], ['2523', 'Nhà mặt tiền']]
  const SUBTYPE = { 169: NHA_TYPES, 45: NHA_TYPES, 171: [['2532', 'Đất nông nghiệp'], ['2531', 'Đất thổ cư'], ['2533', 'Đất dự án']],
    170: [['2526', 'Officetel'], ['2527', 'Tập thể, cư xá'], ['2528', 'Căn hộ dịch vụ, mini'], ['2530', 'Penthouse'], ['2529', 'Chung cư']],
    46: [['2527', 'Tập thể, cư xá'], ['2528', 'Căn hộ dịch vụ, mini'], ['2530', 'Penthouse'], ['2529', 'Chung cư']] }
  const LEGAL = [['401', 'Sổ đỏ'], ['402', 'Sổ hồng'], ['403', 'Hợp đồng mua bán'], ['404', 'Giấy tờ hợp lệ'], ['405', 'Giấy tờ khác']]
  const DIRS = [['410', 'Đông'], ['411', 'Tây'], ['412', 'Nam'], ['413', 'Bắc'], ['414', 'Đông Bắc'], ['415', 'Tây Nam'], ['416', 'Đông Nam'], ['417', 'Tây Bắc']]
  const FURN = [['419', 'Nội thất cao cấp'], ['420', 'Đầy đủ nội thất'], ['421', 'Hoàn thiện cơ bản'], ['422', 'Nhà thô']]
  const NHA = ['street_number', 'floors', 'property_subtype', 'living_area', 'land_area', 'width', 'length', 'price', 'bedroom', 'bathroom', 'legal_id', 'direction_id', 'road_width', 'furniture']
  const FIELDS = { 169: NHA, 45: NHA.filter(f => f !== 'legal_id' && f !== 'road_width'),
    170: ['property_subtype', 'living_area', 'price', 'bedroom', 'bathroom', 'legal_id', 'direction_id', 'furniture'],
    46: ['property_subtype', 'living_area', 'price', 'bedroom', 'bathroom', 'direction_id', 'furniture'],
    171: ['property_subtype', 'land_area', 'width', 'length', 'price', 'legal_id', 'direction_id'] }
  const REQUIRED = { 169: ['property_subtype', 'living_area', 'land_area', 'legal_id'], 170: ['property_subtype', 'living_area', 'legal_id'],
    171: ['property_subtype', 'land_area', 'legal_id'], 45: ['property_subtype', 'living_area'], 46: ['property_subtype', 'living_area'] }
  const LABEL = { street_number: 'Số nhà', floors: 'Số tầng', property_subtype: 'Kiểu bất động sản', living_area: 'Diện tích sử dụng', land_area: 'Diện tích đất',
    width: 'Chiều ngang', length: 'Chiều dài', price: 'Giá', bedroom: 'Số phòng ngủ', bathroom: 'Số phòng vệ sinh', legal_id: 'Giấy tờ pháp lý',
    direction_id: 'Hướng cửa chính', road_width: 'Đường trước nhà' }
  const NUM = ['floors', 'living_area', 'land_area', 'width', 'length', 'bedroom', 'bathroom', 'road_width']
  const pickerHtml = (name, label) => '<div id="' + name + '" class="pick"><span>' + label + '</span><input type="hidden" name="' + name + '"><div class="value"></div><button type="button">▾</button></div>'
  function source(name) {
    const r = rec()
    if (name === 'city_id') return CITY
    if (name === 'district_id') return DISTRICT[r.city_id] || []
    if (name === 'ward_id') return cfg.loadError ? null : WARD[r.district_id] || []
    if (name === 'merge_ward_id') return MERGE[r.ward_id] ? [MERGE[r.ward_id]] : []
    if (name === 'property_subtype') return SUBTYPE[r.category_id] || []
    if (name === 'legal_id') return LEGAL
    if (name === 'direction_id') return DIRS
    return []
  }
  const DEPENDS = { city_id: ['district_id', 'ward_id', 'merge_ward_id', 'street_id'], district_id: ['ward_id', 'merge_ward_id', 'street_id'], ward_id: ['merge_ward_id'] }
  let streetList = []
  function clearField(name) {
    if (name === 'street_id') { const i = $('#street_id input'); if (i) i.value = ''; setRec('street_id'); streetList = []; return }
    const box = document.getElementById(name)
    if (box) { box.querySelector('input[type=hidden]').value = ''; box.querySelector('.value').textContent = ''; box.querySelector('button').textContent = '▾' }
    setRec(name)
  }
  function setPick(name, code, text) {
    const box = document.getElementById(name)
    if (!box) return
    box.querySelector('input[type=hidden]').value = code || ''
    box.querySelector('.value').textContent = text || ''
    box.querySelector('button').textContent = code ? '×' : '▾'
    box.removeAttribute('aria-invalid')
    setRec(name, code || undefined)
    for (const dep of DEPENDS[name] || []) clearField(dep)
    if (name === 'ward_id' && code && MERGE[code]) setTimeout(() => { if (rec().ward_id === code) setPick('merge_ward_id', MERGE[code][0], MERGE[code][1]) }, 300)
    if (name === 'district_id' && code) loadStreets()
  }
  const closeModal = () => document.querySelectorAll('.modal-content').forEach(m => m.remove())
  function openPicker(name) {
    closeModal()
    const title = document.getElementById(name).querySelector('span').textContent.replace('*', '')
    const m = document.createElement('div')
    m.className = 'modal-content'
    const empty = '<div><p>Không có bất kỳ ' + title.toLowerCase() + ' nào</p></div>'
    m.innerHTML = '<div class="head"><h6>Chọn ' + title + '</h6><button type="button" class="close">×</button></div><input class="search" placeholder="Nhập để tìm"><div class="items">' + empty + '</div>'
    document.body.appendChild(m)
    const render = () => {
      const list = source(name)
      if (!list) return
      const q = fold(m.querySelector('.search').value)
      m.querySelector('.items').innerHTML = list.filter(x => fold(x[1]).includes(q)).map(x => '<div data-code="' + x[0] + '"><p>' + x[1] + '</p></div>').join('') || empty
    }
    setTimeout(render, 400)
    m.querySelector('.search').addEventListener('input', render)
    m.querySelector('.close').addEventListener('click', closeModal)
    m.querySelector('.items').addEventListener('click', e => {
      const d = e.target.closest('[data-code]')
      if (!d) return
      setPick(name, d.dataset.code, d.textContent.trim())
      closeModal()
    })
  }
  function openCategory() {
    closeModal()
    const path = []
    const m = document.createElement('div')
    m.className = 'modal-content'
    document.body.appendChild(m)
    const render = () => {
      let node = CATS
      for (const p of path) node = node[p]
      const items = Array.isArray(node) ? node : Object.keys(node).map(k => ['', k])
      m.innerHTML = '<div class="head"><button type="button" class="back">‹</button><h3>Danh mục đăng tin</h3><button type="button" class="close">×</button></div><div class="items">'
        + items.map(x => '<div data-code="' + x[0] + '" data-text="' + x[1] + '"><div><p>' + x[1] + '</p></div></div>').join('') + '</div>'
      m.querySelector('.back').onclick = () => { path.pop(); render() }
      m.querySelector('.close').onclick = closeModal
      m.querySelector('.items').onclick = e => {
        const d = e.target.closest('[data-text]')
        if (!d) return
        if (Array.isArray(node)) { setCategory(d.dataset.code, path.concat(d.dataset.text)); closeModal() } else { path.push(d.dataset.text); render() }
      }
    }
    render()
  }
  function setCategory(code, path) {
    // Đổi danh mục: trang xoá các ô phía sau.
    save({ category_id: code })
    $('#catValue').textContent = path.join(' / ')
    for (const n of ['city_id', 'district_id', 'ward_id', 'merge_ward_id']) clearField(n)
    clearField('street_id')
    const dyn = $('#dyn')
    dyn.innerHTML = (FIELDS[code] || ['living_area', 'price']).map(f => {
      if (f === 'property_subtype' || f === 'legal_id' || f === 'direction_id') return pickerHtml(f, LABEL[f] + ((REQUIRED[code] || []).includes(f) ? '*' : ''))
      if (f === 'furniture') return '<div><h5>Tình trạng nội thất</h5><div class="furn">' + FURN.map(x => '<label data-code="' + x[0] + '"><p>' + x[1] + '</p></label>').join('') + '</div></div>'
      if (f === 'price') return '<div class="field" data-name="price"><span>Giá</span><input type="text" name="price"><input type="checkbox" id="negotiable"><label for="negotiable">Giá thỏa thuận</label></div>'
      return '<div class="field" data-name="' + f + '"><span>' + LABEL[f] + '</span><input type="text" name="' + f + '"></div>'
    }).join('')
  }
  function loadStreets() {
    streetList = []
    const d = rec().district_id
    setTimeout(() => { if (rec().district_id === d) { streetList = STREETS[d] || []; renderStreets() } }, 500)
  }
  function renderStreets() {
    const box = $('#street_id')
    const input = box.querySelector('input')
    const list = box.querySelector('.list')
    if (!box.classList.contains('open')) { list.innerHTML = ''; return }
    const q = fold(input.value)
    const hits = streetList.filter(x => fold(x[1]).includes(q))
    list.innerHTML = hits.map(x => '<button type="button" data-code="' + x[0] + '">' + x[1] + '</button>').join('')
      + (q && !hits.some(x => fold(x[1]) === q) ? '<button type="button" class="add">Thêm tên đường "' + input.value + '"</button>' : '')
  }
  document.body.innerHTML = '<header><a href="/">Mua bán bất động sản</a></header><h1>Đăng tin và mua dịch vụ</h1><div>Bước 1: Nhập nội dung tin đăng</div>'
    + '<form onsubmit="return false" style="display:none">'
    + '<div><label>Chọn chuyên mục *</label><div class="value" id="catValue"></div></div>'
    + pickerHtml('city_id', 'Tỉnh/Thành*') + pickerHtml('district_id', 'Quận/Huyện*') + pickerHtml('ward_id', 'Phường/Xã*') + pickerHtml('merge_ward_id', 'Địa chỉ hiển thị mới')
    + '<div id="street_id"><span>Tên đường</span><input type="text" name="street_name" maxlength="150"><div class="list"></div></div>'
    + '<div id="dyn"></div>'
    + '<div class="field" data-name="title"><span>Tiêu đề*</span><input type="text" name="title" maxlength="70"></div>'
    + '<div class="field" data-name="body"><span>Mô tả*</span><textarea name="body" maxlength="2000"></textarea></div>'
    + '<div id="images"><span>Hình ảnh</span><input type="file" style="display:none" multiple accept="image/*"><div class="err" role="alert" style="display:none"></div></div>'
    + '<div class="contact"><div><div><span>Điện thoại*</span><input type="text" name="phone" readonly value="' + (cfg.contact === false ? '' : '0901234567') + '"></div></div>'
    + '<div><div><span>Người liên hệ</span><input type="text" name="contact_name" readonly value="' + (cfg.contact === false ? '' : 'Người bán thử') + '"></div></div></div>'
    + '<button type="button">Xem trước</button><button type="button" id="next">Tiếp tục</button></form>'
  const form = $('form')
  if (cfg.login) {
    document.body.insertAdjacentHTML('beforeend', '<div class="login"><h2>Đăng nhập</h2><input type="text" name="u"><input type="password" name="p"></div>')
  } else if (cfg.contact === false) {
    document.body.insertAdjacentHTML('beforeend', '<div class="modal-content"><h6>Cập nhật thông tin</h6><p>Vui lòng bổ sung các thông tin liên hệ để đăng tin.</p></div>')
    form.style.display = ''
  } else if (cfg.restore) {
    document.body.insertAdjacentHTML('beforeend', '<div id="restore"><h3>Bạn có tin đăng đang thực hiện, khôi phục lại nội dung tin đăng</h3><button type="button" id="rs">Khôi phục</button><button type="button" id="nw">Đăng tin mới</button></div>')
    $('#nw').addEventListener('click', () => { localStorage.removeItem(KEY); $('#restore').remove(); setTimeout(() => { form.style.display = '' }, 300) })
  } else {
    form.style.display = ''
  }
  $('#catValue').addEventListener('click', openCategory)
  document.addEventListener('click', e => {
    const btn = e.target.closest('.pick > button')
    if (!btn) return
    const box = btn.parentElement
    if (box.querySelector('input[type=hidden]').value) setPick(box.id, '', ''); else openPicker(box.id)
  })
  // Ô chữ / số: ghi vào bản nháp khi rời ô.
  form.addEventListener('focusout', e => {
    const el = e.target
    if (!el.name || el.type === 'checkbox' || el.name === 'street_name') return
    if (['title', 'body', 'street_number'].includes(el.name)) { setRec(el.name, el.value.trim() || undefined); return }
    if (el.name === 'price') { setRec('price', Number(el.value.replace(/[^\d]/g, '')) || undefined); return }
    if (NUM.includes(el.name)) { const n = Number(el.value.replace(/\./g, '').replace(',', '.')); setRec(el.name, el.value.trim() && !isNaN(n) ? n : undefined) }
  })
  form.addEventListener('change', e => {
    if (e.target.id !== 'negotiable') return
    const price = form.querySelector('input[name=price]')
    setRec('negotiable', e.target.checked || undefined)
    if (e.target.checked) { price.value = ''; price.disabled = true; setRec('price') } else price.disabled = false
  })
  form.addEventListener('click', e => {
    const label = e.target.closest('.furn label')
    if (label) { form.querySelectorAll('.furn label').forEach(l => l.classList.remove('on')); label.classList.add('on'); setRec('furnishing', label.dataset.code); return }
    const opt = e.target.closest('#street_id .list button')
    if (!opt) return
    const box = $('#street_id')
    const input = box.querySelector('input')
    if (opt.classList.contains('add')) {
      fetch('/listing/v1/streets/add', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: input.value, district_id: rec().district_id }) })
      setRec('street_name', input.value)
    } else {
      input.value = opt.textContent
      setRec('street_id', opt.dataset.code)
    }
    box.classList.remove('open')
    renderStreets()
  })
  const streetInput = $('#street_id input')
  streetInput.addEventListener('input', () => { $('#street_id').classList.add('open'); if (!streetInput.value) setRec('street_id'); renderStreets() })
  streetInput.addEventListener('focus', () => { $('#street_id').classList.add('open'); renderStreets() })
  $('#images input').addEventListener('change', e => {
    Array.from(e.target.files || []).forEach((f, i) => setTimeout(() => {
      const err = $('#images .err')
      if (cfg.photoFail && i === 1) { err.textContent = 'Ảnh ' + f.name + ' vượt quá dung lượng 6MB'; err.style.display = 'block'; return }
      const r = rec()
      r.images = (r.images || []).concat([{ id: 'img-' + i, url: 'https://cloud.muaban.net/fake/' + f.name, status: 1 }])
      save(r)
    }, 200 + i * 150))
  })
  $('#next').addEventListener('click', async () => {
    const r = rec()
    const missing = ['category_id', 'city_id', 'district_id', 'ward_id', 'title', 'body'].concat(REQUIRED[r.category_id] || []).filter(k => r[k] == null || r[k] === '')
    for (const k of missing) { const el = document.getElementById(k) || form.querySelector('[data-name="' + k + '"]'); if (el) el.setAttribute('aria-invalid', 'true') }
    if (missing.length) return
    const res = await fetch('/listing/v1/classifieds?user_id=0', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(r) })
    const json = await res.json().catch(() => ({}))
    if (!res.ok) return
    location.hash = 'classified_id=' + json.id
    form.style.display = 'none'
    setTimeout(() => showStep2(json.id), 600)
  })
  function showStep2(id) {
    const rows = (cfg.step2 === 'noFree' ? [] : [['Tin miễn phí', 'Hiển thị 10 ngày, tặng sau mỗi 30 ngày', cfg.freePrice || 0]])
      .concat([['Tin VIP 1', 'Hiển thị 30 ngày', 150000], ['Tin VIP 2', 'Hiển thị 15 ngày', 90000], ['Đẩy tin', 'Đẩy lên đầu danh sách', 20000]])
    const s = document.createElement('div')
    s.id = 'step2'
    const money = n => Number(n).toLocaleString('vi-VN') + ' đ'
    if (cfg.v1) {
      // Giao diện bước 2 cũ (08/12/2026): .name, .total-value, nút Tiếp tục khoá tới khi chọn dịch vụ.
      s.innerHTML = '<h2>Bước 2: Chọn dịch vụ</h2>' + rows.map(x => '<div class="svc" data-price="' + x[2] + '"><div><p class="name">' + x[0] + '</p><p class="desc">' + x[1]
        + '</p></div><span>' + money(x[2]) + '</span></div>').join('')
        + '<div class="sum"><span>Tổng cộng</span><span class="total-value">0 đ</span><button type="button" id="buy" disabled>Tiếp tục</button></div>'
    } else {
      // Giao diện buy-service-v2 (đăng thật 09/12/2026): span.title, ô chọn là ảnh radio, tổng "Tổng cộng:" + span.amount (span.amount đầu trang
      // không phải tổng), nút Tiếp tục luôn bấm được.
      s.innerHTML = '<div><span class="amount">Số dư 0 đ</span></div><h2>Bước 2: Chọn dịch vụ</h2>' + rows.map(x => '<div class="svc" data-price="' + x[2]
        + '"><img src="/icons/form/radio-circle-v2.svg"><div><span class="title">' + x[0] + '</span><p class="desc">' + x[1] + '</p></div><span class="price">' + money(x[2])
        + '</span></div>').join('') + '<div class="sum"><div><span class="label">Tổng cộng:</span><span class="amount">0 đ</span></div><button type="button" id="buy">Tiếp tục</button></div>'
    }
    document.body.appendChild(s)
    const total = () => s.querySelector(cfg.v1 ? '.total-value' : '.sum .amount')
    s.addEventListener('click', e => {
      const row = e.target.closest('.svc')
      if (!row) return
      s.querySelectorAll('.svc').forEach(x => { x.classList.remove('on'); const r = x.querySelector('img'); if (r) r.src = '/icons/form/radio-circle-v2.svg' })
      row.classList.add('on')
      const radio = row.querySelector('img')
      if (radio) radio.src = '/icons/form/radio-active-orange.svg'
      total().textContent = money(row.dataset.price)
      s.querySelector('#buy').disabled = false
    })
    s.querySelector('#buy').addEventListener('click', async () => {
      const on = s.querySelector('.svc.on')
      if (!on) return
      const res = await fetch('/listing/v1/classifieds/' + id + '/services', { method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ service: on.querySelector('.name, .title').textContent, v2: !cfg.v1 }) })
      const json = await res.json().catch(() => ({}))
      if (!res.ok) return
      // Trang thật hỏi lại dịch vụ của tin (câu trả lời có link tin) rồi mới chuyển sang Thanh toán.
      if (!cfg.v1) await fetch('/listing/v1/classifieds/' + id + '/buy-service').catch(() => null)
      setTimeout(() => { location.href = json.url + (cfg.v1 ? '' : '#classified_id=' + id) }, 400)
    })
  }
}
function muaban(cfg = {}) {
  return `<!doctype html><html><head><meta charset="utf-8"><title>Đăng tin - Muaban.net</title><style>
.modal-content{position:fixed;top:20px;left:20px;right:20px;background:#fff;border:1px solid #888;z-index:9}.items>div{padding:4px}
#catValue,.pick .value{min-height:18px;min-width:120px;border:1px solid #ccc}.list button{display:block}.svc{padding:6px;border:1px solid #ccc}</style></head>
<body><script>(${mbPage.toString()})(${JSON.stringify(cfg)})</script></body></html>`
}
const MUABAN_DONE = `<!doctype html><html><head><meta charset="utf-8"><title>Quản lý tin - Muaban.net</title></head><body><h1>Quản lý tin</h1>
<p>Đăng tin thành công. Tin đang chờ duyệt.</p><a href="/ban-nha-hem-xe-hoi-nguyen-thi-thap-quan-7-id90001234?ref=manage">Tin của bạn</a></body></html>`
// Trang Thanh toán (đăng thật 09/12/2026): Tin miễn phí 0đ, MBPay, "Tổng thanh toán:" + số tiền, nút "Thanh toán" gọi buy-cart rồi /service-succeeds.
function muabanCheckout(total = 0) {
  const money = total ? Number(total).toLocaleString('vi-VN') + 'đ' : '0đ'
  return `<!doctype html><html><head><meta charset="utf-8"><title>Thanh toán - Muaban.net</title></head><body><h1>Thanh toán</h1>
<div>Tin miễn phí 10 ngày <span>0đ</span></div><div>Phương thức: MBPay</div>
<div class="pay"><div><span>Tổng thanh toán:</span> <span>${money}</span></div><button type="button" id="pay">Thanh toán</button></div>
<script>document.getElementById('pay').addEventListener('click', async () => {
  const res = await fetch('/listing/v1/services/buy-cart', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ total: ${Number(total)} }) });
  if (res.ok) setTimeout(() => { location.href = '/service-succeeds' }, 300);
});</script></body></html>`
}
const MUABAN_PAY = muabanCheckout(50000)
const MUABAN_SUCCEEDED = `<!doctype html><html><head><meta charset="utf-8"><title>Mua dịch vụ thành công - Muaban.net</title></head><body>
<h1>Cảm ơn bạn đã mua dịch vụ</h1><p>Giao dịch đang được xác nhận, dịch vụ sẽ có hiệu lực sau vài phút.</p></body></html>`

module.exports = { batdongsan, nhatot, nhatotPos, alonhadat, cafeland, cafelandResult, CAFELAND_LOGIN, CAFELAND_MANAGE, guland, GULAND_LOGIN, GULAND_POSTED,
  muaban, MUABAN_DONE, MUABAN_PAY, muabanCheckout, MUABAN_SUCCEEDED }
