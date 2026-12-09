// Vị trí: tỉnh (danh sách tỉnh cũ) → "Quận / Huyện (cũ)" + "Phường / Xã (cũ)", hoặc thẳng "Phường / Xã (mới)" (cùng một ô với quận cũ) → đường.
// Mỗi lần gọi làm một việc rồi trả { pending } (block gọi lại tới khi xong). __args[0] = values.
// Trả { ok, address, roadChosen, addressInput } | { addressNotFound, field, options } | { streetNotInList, field, options } (đường bắt buộc mà không có trong
// danh sách) | { loadError } | { layoutChanged, field } | { pending }. field = khoá ô của trang; options = tên trong danh sách của trang (cho khách chọn).
const names = list => list.map(o => o.text).filter(Boolean).slice(0, 300);
const values = __args[0] || {};
const text = key => values[key] && values[key].value != null ? norm(values[key].value) : '';
const want = { province: text('province'), district: text('district'), oldWard: text('oldWard'), ward: text('ward'), street: text('street') };
if (!want.province || (!want.ward && !(want.district && want.oldWard))) return { layoutChanged: true, field: 'address' };
const S = window.__akaGlAddr || (window.__akaGlAddr = { polls: 0 });
const prov = glId('province_id_create_post'), dist = glId('district_id'), ward = glId('ward_id'), road = glId('road_id_create_post');
const addressInput = document.querySelector('#form-create-post input[name="address"]');
if (!prov || !dist || !ward || !road || !addressInput) return { layoutChanged: true, field: 'address' };
const sig = select => Array.from(select.options).map(o => o.value).join(',');
const now = Date.now();
if (S.actedAt && now - S.actedAt < 900) return { pending: true };
const act = () => { S.actedAt = Date.now(); S.polls = 0; };
// Danh sách chưa đổi sau khi chọn (trang đang tải): chờ, quá ~25 lượt (~20 giây) thì coi là trang không tải được.
const waitList = (select, before, label) => {
  if (glOptions(select).length && sig(select) !== before) return null;
  S.polls = (S.polls || 0) + 1;
  return S.polls > 25 ? { loadError: 'Không tải được danh sách ' + label } : { pending: true, loading: label };
};
// 1. Tỉnh
const pOpt = glPick(glOptions(prov), want.province, glProvinceKey);
if (!pOpt) return { addressNotFound: want.province, field: 'province', options: names(glOptions(prov)) };
if (prov.value !== pOpt.value) {
  S.distBefore = sig(dist); S.mode = ''; S.roadTried = false;
  glSet(prov, pOpt.value); act();
  return { pending: true, picked: 'province' };
}
const distWait = S.distBefore !== undefined ? waitList(dist, S.distBefore, 'quận / huyện') : (glOptions(dist).length ? null : { pending: true });
if (distWait) return distWait;
S.distBefore = undefined;
const dOpts = glOptions(dist);
// Mã quận cũ ngắn (dưới 5 chữ số), mã phường / xã mới dài: trang phân biệt đúng như vậy.
const oldDistrict = want.district && want.oldWard ? glPick(dOpts.filter(o => o.value.length < 5), want.district, glPlace) : null;
const newWard = want.ward ? glPick(dOpts.filter(o => o.value.length >= 5), want.ward, glPlace) : null;
if (!S.mode) S.mode = oldDistrict ? 'old' : 'new';
if (S.mode === 'old') {
  if (dist.value !== oldDistrict.value) { S.wardBefore = sig(ward); glSet(dist, oldDistrict.value); S.roadTried = false; act(); return { pending: true, picked: 'district' }; }
  const wardWait = S.wardBefore !== undefined ? waitList(ward, S.wardBefore, 'phường / xã') : (glOptions(ward).length ? null : { pending: true });
  if (wardWait) return wardWait;
  S.wardBefore = undefined;
  const wOpt = glPick(glOptions(ward), want.oldWard, glPlace);
  if (!wOpt) {
    // Phường / xã cũ không có trong danh sách: thử phường / xã mới.
    if (newWard) { S.mode = 'new'; return { pending: true, fallback: 'newWard' }; }
    return { addressNotFound: want.oldWard, field: 'oldWard', options: names(glOptions(ward)) };
  }
  if (ward.value !== wOpt.value) { glSet(ward, wOpt.value); S.roadTried = false; act(); return { pending: true, picked: 'oldWard' }; }
} else {
  if (!newWard) {
    return want.ward ? { addressNotFound: want.ward, field: 'ward', options: names(dOpts.filter(o => o.value.length >= 5)) }
      : { addressNotFound: want.district, field: 'district', options: names(dOpts.filter(o => o.value.length < 5)) };
  }
  if (dist.value !== newWard.value) { glSet(dist, newWard.value); S.roadTried = false; act(); return { pending: true, picked: 'ward' }; }
}
// 2. Đường: trang hỏi lại máy chủ xem khu vực này có bắt buộc đường không, chờ một chút sau khi chọn xong vị trí.
if (!S.locAt || S.locKey !== dist.value + '|' + ward.value) { S.locAt = Date.now(); S.locKey = dist.value + '|' + ward.value; return { pending: true, waiting: 'road' }; }
if (Date.now() - S.locAt < 2000) return { pending: true, waiting: 'road' };
const required = !!document.querySelector('.js-hcm-road-id-required-mark.is-required');
if (!S.roadTried) {
  S.roadTried = true;
  S.roadChosen = false;
  if (want.street) {
    const keyword = want.street.replace(/^(đường|duong|phố|pho)\s+/i, '').slice(0, 100);
    let found = null;
    try {
      const response = await fetch('/search-road?' + new URLSearchParams({ keyword, district_id: dist.value, page: '1' }),
        { credentials: 'include', headers: { 'X-Requested-With': 'XMLHttpRequest' } });
      const data = await response.json();
      const items = Array.isArray(data && data.data) ? data.data : [];
      S.roadOptions = items.map(item => norm(String(item.text || ''))).filter(Boolean).slice(0, 50);
      const same = items.filter(item => glPlace(item.text) === glPlace(want.street));
      found = same.length ? same[0] : null;
    } catch (error) {
      S.roadTried = false;
      S.roadFails = (S.roadFails || 0) + 1;
      return S.roadFails > 3 ? { loadError: 'Không tìm được đường' } : { pending: true, waiting: 'road-search' };
    }
    if (found) {
      const $ = gl$();
      $(road).append(new Option(found.text, String(found.id), true, true)).trigger('change');
      $(road).trigger({ type: 'select2:select', params: { data: found } });
      S.roadChosen = road.value === String(found.id);
      S.roadText = found.text;
    }
  }
}
if (!S.roadChosen && required) return { streetNotInList: want.street || '', field: 'street', options: S.roadOptions || [] };
const label = select => { const o = select.options[select.selectedIndex]; return o && o.value ? norm(o.text) : ''; };
return { ok: true, roadChosen: !!S.roadChosen, address: [S.roadChosen ? S.roadText : '', label(ward), label(dist), label(prov)].filter(Boolean).join(', '),
  addressInput: mark(addressInput, 'houseNumber') };
