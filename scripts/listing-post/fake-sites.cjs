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

function batdongsan({ mode = 'normal', fee = 0 } = {}) {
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
    <div id="lcp-legality-input" class="dd" data-key="legal" data-items="Sổ đỏ/ Sổ hồng|Hợp đồng mua bán|Đang chờ sổ"></div>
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
  <input type="file" accept=".png, .jpg, .jpeg, .jpe, .gif" multiple id="files">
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
  location.href = 'https://batdongsan.com.vn/nguoi-ban/dang-tin-thanh-cong?productId=45678901';
});
}
</script></body></html>`
}

const BATDONGSAN_DONE = `<!doctype html><html><head><meta charset="utf-8"><title>Thành công</title></head><body>
<h1>Đăng tin thành công</h1><p>Tin đăng của bạn đang chờ duyệt.</p><a href="https://batdongsan.com.vn/ban-nha-rieng-duong-nguyen-thi-thap-pr45678901">Xem tin</a></body></html>`

function nhatot({ mode = 'normal' } = {}) {
  const pre = mode === 'prefill' ? { province: 'Tp Hồ Chí Minh', district: 'Quận 1', ward: 'Phường Bến Nghé' } : {}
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
${field('Loại hình', { required: true, readonly: true, list: 'Nhà mặt phố, mặt tiền|Nhà ngõ, hẻm|Nhà biệt thự|Nhà phố liền kề' })}
${field('Số phòng ngủ', { required: true, readonly: true, list: '1|2|3|4|5|6|7|8|9|10|Nhiều hơn 10' })}
${field('Số phòng vệ sinh', { readonly: true, list: '1|2|3|4|5|6|Nhiều hơn 6' })}
${field('Hướng cửa chính', { readonly: true, list: 'Đông|Tây|Nam|Bắc|Đông Bắc|Tây Bắc|Tây Nam|Đông Nam' })}
${field('Giấy tờ pháp lý', { readonly: true, list: 'Đã có sổ|Đang chờ sổ|Giấy tờ khác' })}
${field('Tình trạng nội thất', { readonly: true, list: 'Nội thất cao cấp|Nội thất đầy đủ|Hoàn thiện cơ bản|Bàn giao thô' })}
${field('Diện tích đất', { required: true })}${field('Diện tích sử dụng')}${field('Chiều ngang')}${field('Chiều dài')}${field('Tổng số tầng')}
${field('Tiêu đề tin đăng', { required: true })}${field('Giá bán', { required: true })}${field('Mô tả chi tiết', { required: true, textarea: true })}
<div>Bạn là</div><button data-clad="Chip" class="chip poster">Cá nhân</button><button data-clad="Chip" class="chip poster">Môi giới</button>
<div id="media"><input type="file" accept="video/*,image/*" multiple id="files"></div>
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
addr.addEventListener('click', openDrawer); addr.addEventListener('focus', openDrawer);
// Danh sách địa chỉ: chỉ mở khi ô trống (như trang thật); nút x xoá ô.
const LEVELS = { 'Tỉnh, thành phố': 'Tp Hồ Chí Minh|Hà Nội', 'Quận, huyện, thị xã': 'Quận 1|Quận 7', 'Phường, xã, thị trấn': 'Phường Bến Nghé|Phường Tân Phong|Phường Tân Hưng' };
Object.keys(LEVELS).forEach(label => {
  const input = byLabel(label);
  input.addEventListener('click', () => {
    if (input.value) return;
    const box = $('#levels');
    box.innerHTML = LEVELS[label].split('|').map(t => '<div data-clad="List Item">' + t + '</div>').join('');
    box.classList.remove('hidden');
    box.querySelectorAll('[data-clad="List Item"]').forEach(it => it.addEventListener('click', () => { input.value = it.innerText.trim(); box.classList.add('hidden'); }));
  });
  input.parentElement.querySelector('button').addEventListener('click', () => { input.value = ''; });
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
  location.href = 'https://www.chotot.com/dang-tin/thanh-cong?ad_id=123456789';
});
</script></body></html>`
}

const NHATOT_DONE = `<!doctype html><html><head><meta charset="utf-8"><title>Đăng tin thành công</title></head><body>
<h1>Đăng tin thành công</h1><p>Tin của bạn đang chờ duyệt.</p><a href="https://www.nhatot.com/mua-ban-nha-dat-quan-7/123456789.htm">Xem tin</a></body></html>`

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
<input type="file" id="img" name="img" class="inputimage" multiple accept="image/png, image/gif, image/jpeg, image/jpg"><div class="lst-upload-image"></div>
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

module.exports = { batdongsan, nhatot, alonhadat, BATDONGSAN_DONE, NHATOT_DONE }
