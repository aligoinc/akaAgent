// Bước 2: chọn Tỉnh → Phường / Xã → Đường trong hộp chọn của trang, mỗi lần gọi làm một việc rồi trả { pending } (block gọi lại tới khi xong).
// Tỉnh cũ đổi sang tỉnh mới; đường không có trong danh sách (hoặc danh sách trống) thì gõ tay ("Dùng tên đường này"). __args[0] = values.
// Trả { ok, address, houseNumber } | { addressNotFound, field, options } | { loadError } | { layoutChanged, field } | { pending }.
const values = __args[0] || {};
const text = key => values[key] && values[key].value != null ? norm(values[key].value) : '';
const want = { province: text('province'), ward: text('ward'), street: text('street') };
if (!want.province || !want.ward || !want.street) return { layoutChanged: true, field: 'address' };
const S = window.__akaAddr || (window.__akaAddr = {});
const pv = cfId('province') ? cfId('province').value : '';
const wv = cfId('ward') ? cfId('ward').value : '';
const sv = cfId('street') ? cfId('street').value : '';
const modal = cfId('locationModal');
if (!modal || !cfId('provinceControl')) return { layoutChanged: true, field: 'address' };
const open = modal.classList.contains('show');
// Đường gõ tay mà trùng tên đường có sẵn thì trang chọn đường có sẵn (chữ có thể khác hoa / thường): so theo tên đã bỏ dấu.
const streetDone = S.street && sv && (sv === S.street || cfPlace(sv) === cfPlace(S.street));
if (!open && S.province && pv === S.province && S.ward && wv === S.ward && streetDone) {
  const house = cfId('houseNumber');
  return { ok: true, address: [sv, wv, pv].join(', '), houseNumber: house && visible(house) ? mark(house, 'houseNumber') : '' };
}
const now = Date.now();
if (S.actedAt && now - S.actedAt < 700) return { pending: true };
if (!open) {
  const control = !S.province || pv !== S.province ? 'provinceControl' : !S.ward || wv !== S.ward ? 'wardControl' : 'streetControl';
  const btn = cfId(control);
  if (!btn || btn.disabled) return { pending: true, waiting: control };
  if (S.openAt && now - S.openAt < 2500) return { pending: true };
  // Mở hộp chọn nhiều lần mà không xong (hộp không mở / chọn không ăn): dừng, không bấm mãi.
  if ((S.openCount || 0) >= 12) return { layoutChanged: true, field: 'address' };
  S.openCount = (S.openCount || 0) + 1;
  S.openAt = now;
  S.actedAt = now;
  pointerClick(btn);
  return { pending: true, opened: control };
}
const empty = modal.querySelector('.cl-location-modal-empty');
const emptyText = empty ? norm(empty.innerText) : '';
const stageNode = cfId('locationModalCurrent') || modal.querySelector('[id*="Current"]');
const stage = fold(stageNode ? stageNode.innerText : '');
if (/Đang tải/i.test(emptyText)) {
  // Hộp mở trước khi trang tải xong danh sách (bấm ngay sau khi trang mở, chạy thật 09/12/2026: danh sách tỉnh về sau cú bấm 0,14 giây) thì trang
  // không vẽ lại, đứng "Đang tải" mãi: quá lâu thì đóng hộp, lần gọi sau mở lại. Danh sách đường của trang tải chậm (tới ~15 giây) nên chờ lâu hơn.
  if (S.loadingStage !== stage) { S.loadingStage = stage; S.loadingSince = now; }
  const close = modal.querySelector('.btn-close, [data-bs-dismiss="modal"]');
  if (close && now - S.loadingSince > (/duong/.test(stage) ? 25000 : 6000)) {
    S.loadingStage = ''; S.actedAt = now;
    pointerClick(close);
    return { pending: true, reopen: stage };
  }
  return { pending: true, loading: true };
}
S.loadingStage = '';
if (empty && !/Không tìm thấy dữ liệu/i.test(emptyText)) return { loadError: norm((empty.querySelector('strong') || empty).innerText) || emptyText };
const buttons = Array.from(modal.querySelectorAll('.cl-location-modal-option')).filter(visible);
const act = button => { S.actedAt = Date.now(); pointerClick(button); };
if (/tinh|thanh pho/.test(stage)) {
  if (!buttons.length) return empty ? { addressNotFound: want.province, field: 'province', options: [] } : { pending: true, loading: true };
  const hit = cfPick(buttons, want.province, cfProvinceKey, false);
  if (!hit) return { addressNotFound: want.province, field: 'province', options: buttons.map(cfLabel).filter(Boolean).slice(0, 300) };
  S.province = cfLabel(hit);
  S.ward = ''; S.street = '';
  act(hit);
  return { pending: true, picked: 'province' };
}
if (/phuong|xa/.test(stage)) {
  if (!buttons.length && !empty) return { pending: true, loading: true };
  const hit = cfPick(buttons, want.ward, cfPlace, true);
  if (!hit) return { addressNotFound: want.ward, field: 'ward', options: buttons.map(cfLabel).filter(Boolean).slice(0, 300) };
  S.ward = cfLabel(hit);
  S.street = '';
  act(hit);
  return { pending: true, picked: 'ward' };
}
if (/duong/.test(stage)) {
  const manual = cfId('locationManualStreetCheckbox');
  // Đang ở ô gõ tay (trang ẩn danh sách đường khi bật ô này): gõ tên đường rồi bấm "Dùng tên đường này".
  const input = cfId('locationManualStreetInput');
  const submit = modal.querySelector('.cl-location-manual-street-submit');
  if (manual && manual.checked && input && visible(input) && submit) {
    setNative(input, want.street.slice(0, 100));
    S.street = want.street.slice(0, 100);
    act(submit);
    return { pending: true, picked: 'manualStreet' };
  }
  const hit = buttons.length ? cfPick(buttons, want.street, cfPlace, false) : null;
  if (hit) {
    S.street = cfLabel(hit);
    act(hit);
    return { pending: true, picked: 'street' };
  }
  if (!buttons.length && !empty) return { pending: true, loading: true };
  // Đường không có trong danh sách: bật ô gõ tay.
  if (!manual) return { layoutChanged: true, field: 'street' };
  if (!manual.checked) { act(manual); return { pending: true, manual: true }; }
  return { pending: true, manual: true };
}
return { pending: true, stage };
