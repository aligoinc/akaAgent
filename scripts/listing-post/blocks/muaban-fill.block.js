// Mua Bán: mở trang đăng tin, kiểm đăng nhập + liên hệ + còn lượt "Tin miễn phí", chọn danh mục, địa điểm, ô theo danh mục, tiêu đề, mô tả, tải
// ảnh, kiểm bản nháp của trang. Không bấm "Tiếp tục" (bấm là trang tạo tin luôn).
// input: values (khoá ô của trang → { value, code }), typed (khoá → chữ cần gõ), paths (ảnh), waitMs.
// Trả { ready: true, address, done, count } | { loginRequired } | { challenge } | { contactMissing } | { quota, message } | { layoutChanged, field } |
// { addressNotFound } | { loadError } | { errors } | { photos, errors } (lỗi tải ảnh).
const waitMs = Number(input.waitMs) || 30000;
const typed = input.typed || {};
const values = input.values || {};
const paths = Array.isArray(input.paths) ? input.paths.map(String) : [];
await page.open('https://muaban.net/dang-tin', waitMs);
const ready = await evaluateReady(__PAGE_READY__, waitMs);
if (!ready.ready) {
  if (ready.challenge) return { challenge: true, title: ready.title };
  if (ready.loginRequired) return { loginRequired: true };
  if (ready.contactMissing) return { contactMissing: true };
  return { layoutChanged: true, field: 'form', title: ready.url };
}
// 1. Còn lượt tin miễn phí (hỏi trước khi tạo tin)
const free = await page.evaluate(__PAGE_FREE__);
if (free && free.loginRequired) return { loginRequired: true };
if (free && free.quota) return { quota: true, message: free.message };
// 2. Danh mục (đổi danh mục thì trang xoá các ô phía sau)
const dealText = values.deal ? String(values.deal.value) : '';
const categoryText = values.category ? String(values.category.value) : '';
if (!dealText || !categoryText) return { layoutChanged: true, field: 'category' };
const category = await page.evaluate(__PAGE_CATEGORY__, dealText, categoryText);
if (!category || !category.ok) return category && category.notFound ? { layoutChanged: true, field: 'category', options: category.options } : category || { layoutChanged: true, field: 'category' };
// 3. Địa điểm + đường
const addr = await page.evaluate(__PAGE_ADDRESS__, values);
if (!addr || !addr.ok) return addr || { layoutChanged: true, field: 'address' };
// 4. Ô theo danh mục; đường không có trong danh sách của trang thì ghi tên đường kèm số nhà (ô số nhà tối đa 50 ký tự)
const street = values.street && values.street.value != null ? String(values.street.value).trim() : '';
const houseText = [typed.houseNumber || '', addr.streetChosen ? '' : street].filter(Boolean).join(' ').slice(0, 50);
const details = await page.evaluate(__PAGE_DETAILS__, values, Object.assign({}, typed, { houseNumber: houseText }));
if (!details || !details.ok) {
  const labels = { subtype: 'Kiểu bất động sản', legal: 'Giấy tờ pháp lý', direction: 'Hướng cửa chính', furniture: 'Tình trạng nội thất' };
  if (details && details.notInOptions) return { errors: ['Mua Bán không có lựa chọn "' + (values[details.field] ? values[details.field].value : '') + '" cho ' + (labels[details.field] || details.field)] };
  return details || { layoutChanged: true, field: 'details' };
}
// 5. Tiêu đề, mô tả
if (!typed.title || !typed.description) return { layoutChanged: true, field: !typed.title ? 'title' : 'description' };
const content = await page.evaluate(__PAGE_CONTENT__, typed);
if (!content || !content.ok) return content || { layoutChanged: true, field: 'content' };
// 6. Ảnh: tải lên, chờ trang nhận đủ
if (paths.length) {
  const box = await page.evaluate(__PAGE_PHOTOS__);
  if (!box || !box.selector) return box || { layoutChanged: true, field: 'photos' };
  if (!box.count) await page.uploadFile(box.selector, paths);
  const uploaded = await evaluateReady(__PAGE_PHOTOS_WAIT__, Math.max(waitMs, 20000 + paths.length * 6000), paths.length);
  if (uploaded.errors) return { photos: true, errors: uploaded.errors, count: uploaded.count };
  if ((uploaded.count || 0) < paths.length) return { photos: true, errors: ['Trang mới nhận ' + (uploaded.count || 0) + '/' + paths.length + ' ảnh'], count: uploaded.count || 0 };
}
// 7. Bản nháp của trang đủ ô bắt buộc, ô liên hệ có giá trị, không ô nào báo lỗi
await helpers.sleep(1500, signal);
const need = ['category_id', 'city_id', 'district_id', 'ward_id', 'title', 'body'];
if (values.subtype) need.push('property_subtype');
if (values.legal) need.push('legal_id');
if (typed.livingArea) need.push('living_area');
if (typed.landArea || typed.landAreaLand) need.push('land_area');
if (typed.price) need.push('price');
if (paths.length) need.push('images');
const check = await page.evaluate(__PAGE_CHECK__, need);
if (!check || !check.ok) {
  if (check && check.missing) return { layoutChanged: true, field: check.missing.join(', ') };
  return check || { layoutChanged: true, field: 'check' };
}
return { ready: true, address: addr.address, merged: addr.merged, streetChosen: addr.streetChosen, done: details.done, count: paths.length, free: free ? free.free : null };
