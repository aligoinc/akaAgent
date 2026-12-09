// Bước 1 của form Tạo tin đăng batdongsan, phần đầu: nhu cầu, địa chỉ (hộp "Nhập địa chỉ"), loại BĐS, đơn vị giá. Diện tích và giá chỉ đánh
// dấu để block gõ chữ thật; phần "Thông tin khác", liên hệ, tiêu đề, mô tả chỉ hiện sau khi trang nhận giá (bds-fill-more.page.js).
// __args: [values, { addressOnly }] với values[khoá ô của trang] = { value, code? } (code = giá trị nút chọn của trang). Trả { marks, done, skipped,
// missing } hoặc lỗi; addressOnly thì dừng sau khi xác nhận địa chỉ ({ addressOk, done }).
const values = __args[0] || {};
const v = key => values[key] && values[key].value != null && String(values[key].value) !== '' ? values[key] : null;
const done = [];
const skipped = [];
const missing = [];
async function step(name, fn) {
  try {
    const result = await fn();
    if (result === 'ok') done.push(name);
    else if (result === 'skip') {} else skipped.push(name + ':' + result);
  } catch (error) { skipped.push(name + ':' + String(error && error.message || error).slice(0, 80)); }
}

// 1. Nhu cầu
const demand = v('demand');
if (!demand) return { error: 'missing_demand' };
const needLabel = /cho thuê/i.test(demand.value) ? 'type=Rent' : 'type=Sell';
const needBtn = q('button[data-tracking-id="click-choose-need"][data-tracking-label="' + needLabel + '"]');
if (!needBtn) return { layoutChanged: true, field: 'demand' };
if (!/selection-card-checked/.test(needBtn.className)) pointerClick(needBtn);
const needOk = await waitFor(() => /selection-card-checked/.test(needBtn.className), 4000);
if (!needOk) return { layoutChanged: true, field: 'demand' };
done.push('demand');
await delay(400);

// 2. Địa chỉ
const search = q('input[name="searchLocationInput"]');
if (!search) return { layoutChanged: true, field: 'address' };
pointerClick(search);
const modalReady = await waitFor(() => q('button[data-tracking-id="click-choose-location"]') || q('#lcp-city-input'), 6000);
if (!modalReady) return { layoutChanged: true, field: 'address_modal' };
const choose = q('button[data-tracking-id="click-choose-location"]');
if (choose) {
  pointerClick(choose);
  if (!await waitFor(() => q('#lcp-city-input'), 5000)) return { layoutChanged: true, field: 'address_select' };
}
await delay(300);
const useNew = !(v('district') && v('oldWard')) && !!(v('province') && v('newWard'));
const toggle = Array.from(document.querySelectorAll('.modal.show input.toggle-input[type="checkbox"], input.toggle-input[type="checkbox"]')).find(el => el.offsetParent !== null || visible(el.parentElement));
if (toggle && toggle.checked !== useNew) { pointerClick(toggle.closest('label') || toggle); await delay(500); }
if (!v('province')) return { error: 'missing_province' };
const cityInput = inputOf(q('#lcp-city-input'));
// Không có trong danh sách của trang: trả tên khách đã nhập, khoá ô của trang và danh sách của trang (cho khách chọn).
const notFound = (key, result) => result === 'not_found'
  ? { addressNotFound: String(v(key).value), field: key, options: pickMissOptions }
  : { layoutChanged: true, field: key, detail: result };
const city = await pick(cityInput, v('province'), { search: true });
if (city !== 'ok') return notFound('province', city);
done.push('province');
await delay(400);
if (!useNew) {
  const district = await pick(inputOf(q('#lcp-district-input')), v('district'), { search: true });
  if (district !== 'ok') return notFound('district', district);
  done.push('district');
  await delay(400);
  const ward = await pick(inputOf(q('#lcp-ward-input')), v('oldWard'), { search: true });
  if (ward !== 'ok') return notFound('oldWard', ward);
  done.push('oldWard');
} else {
  const ward = await pick(inputOf(q('#lcp-ward-input')), v('newWard'), { search: true });
  if (ward !== 'ok') return notFound('newWard', ward);
  done.push('newWard');
}
await delay(400);
if (v('street')) await step('street', () => pick(inputOf(q('input[placeholder="Chọn đường/phố"]')), v('street'), { search: true }));
if (v('project')) await step('project', () => pick(inputOf(q('input[placeholder="Chọn dự án"]')), v('project'), { search: true }));
const detail = q('input[placeholder^="Nhập số nhà"]');
if (v('address') && detail) { setNative(detail, String(v('address').value)); done.push('address'); }
await delay(300);
const confirm = q('button[data-tracking-id="click-confirm"]');
if (!confirm) return { layoutChanged: true, field: 'address_confirm' };
pointerClick(confirm);
await delay(900);
// Trang gợi ý địa chỉ mới sau sáp nhập: chọn phường mới khớp tin (không có thì gợi ý đầu), rồi xác nhận lần nữa.
const second = q('#lcp-second-address-input');
if (second) {
  const radios = Array.from(second.querySelectorAll('input[type="radio"]'));
  const lab = r => norm((r.closest('label') || r.parentElement || r).innerText);
  const wantedWard = v('newWard');
  const chosen = (wantedWard && bestMatch(radios, lab, wantedWard.value)) || radios[0];
  if (chosen) { pointerClick(chosen); await delay(300); }
  const confirm2 = q('button[data-tracking-id="click-confirm"]');
  if (confirm2) { pointerClick(confirm2); await delay(900); }
}
const closed = await waitFor(() => !q('#lcp-city-input') && !q('button[data-tracking-id="click-confirm"]'), 5000);
if (!closed) return { layoutChanged: true, field: 'address_close', errors: visibleErrors() };
done.push('addressConfirmed');
// Kiểm trên trang lúc soạn tin (block precheck): chỉ tới địa chỉ, không điền phần sau.
if (__args[1] && __args[1].addressOnly) return { addressOk: true, done };

// 3. Thông tin chính
const category = await pick(inputOf(q('#lcp-category-input')), v('propertyType') || { value: '' }, {});
if (category !== 'ok') return { layoutChanged: true, field: 'propertyType', detail: category };
done.push('propertyType');
await delay(400);
const unit = v('priceUnit');
if (unit) await step('priceUnit', () => pick(q('input[data-tracking-id="click-choose-currency"]'), unit, {}));
const marks = {};
const markInput = (key, sel) => { const el = inputOf(q(sel)); if (el) marks[key] = mark(el, key); else if (v(key)) missing.push(key); };
if (v('area')) markInput('area', '#lcp-acreage-input');
if (v('price') && !(unit && String(unit.code) === '0')) markInput('price', '#lcp-price-input');

return { marks, done, skipped, missing };
