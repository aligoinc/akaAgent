// Alonhadat: mở trang đăng tin, kiểm đăng nhập + quyền đăng, điền loại tin, loại BĐS, địa chỉ, đặc điểm, tiêu đề, nội dung, tải ảnh, đánh dấu
// cam kết, lấy ảnh mã an toàn. Không bấm "Đăng tin" / "Lưu nháp".
// input: values (khoá ô của trang → { value, code }), typed (khoá → chữ cần gõ), paths (ảnh), waitMs.
// Trả { ready: true, captcha, address, done } | { loginRequired } | { challenge } | { quota } | { contactMissing } | { layoutChanged, field } |
// { addressNotFound } | { errors }.
const waitMs = Number(input.waitMs) || 30000;
const typed = input.typed || {};
const values = input.values || {};
const paths = Array.isArray(input.paths) ? input.paths.map(String) : [];
await page.open('https://alonhadat.com.vn/dang-tin-nha-dat.html', waitMs);
const ready = await evaluateReady(__PAGE_READY__, waitMs);
if (!ready.ready) return ready.challenge ? { challenge: true, title: ready.title } : ready.loginRequired ? { loginRequired: true } : { layoutChanged: true, field: 'form', title: ready.url };
if (ready.quota) return { quota: true };
if (ready.contactMissing) return { contactMissing: true };
const details = await page.evaluate(__PAGE_DETAILS__, values);
if (!details || !details.marks) return details || { layoutChanged: true, field: 'details' };
if (details.missing && details.missing.length) return { layoutChanged: true, field: details.missing[0], done: details.done };
const addr = await page.evaluate(__PAGE_ADDRESS__, values);
if (!addr || !addr.ok) return addr || { layoutChanged: true, field: 'address' };
const text = Object.assign({}, typed);
for (const key of ['roadWidth', 'floors', 'bedrooms']) if (text[key] == null && text[key + 'Other'] != null) text[key] = text[key + 'Other'];
const street = values.street && values.street.value ? String(values.street.value).trim() : '';
if (addr.streetInAddress && street) text.houseNumber = [text.houseNumber, street].filter(Boolean).join(' ');
for (const key of ['title', 'description', 'area', 'price', 'width', 'length', 'roadWidth', 'floors', 'bedrooms', 'houseNumber']) {
  const selector = details.marks[key];
  if (!selector || text[key] == null || String(text[key]) === '') continue;
  const back = await typeInto(selector, text[key]);
  if (back === null) return { layoutChanged: true, field: key };
}
if (paths.length) {
  const box = await page.evaluate(__PAGE_PHOTOS__);
  if (!box || !box.selector) return box || { layoutChanged: true, field: 'photos' };
  if (!box.count) await page.uploadFile(box.selector, paths);
  const uploaded = await evaluateReady(__PAGE_PHOTOS_WAIT__, Math.max(waitMs, 15000 + paths.length * 4000), paths.length);
  if (uploaded.errors) return { errors: uploaded.errors, count: uploaded.count };
  if ((uploaded.count || 0) < paths.length) return { errors: ['Trang mới nhận ' + (uploaded.count || 0) + '/' + paths.length + ' ảnh'], count: uploaded.count || 0 };
}
const check = await page.evaluate(__PAGE_CHECK__);
if (check && check.errors && check.errors.length) return { errors: check.errors, done: details.done };
const captcha = await evaluateReady(__PAGE_CAPTCHA__, 10000, false);
if (!captcha.captcha) return { layoutChanged: true, field: 'captcha' };
return { ready: true, captcha: captcha.captcha, address: addr.address, project: addr.project, done: details.done, count: paths.length };
