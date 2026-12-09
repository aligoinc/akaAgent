// Guland: mở trang đăng tin, kiểm đăng nhập + liên hệ, điền đủ form (vị trí, loại, ô theo phần, tiêu đề, mô tả, ảnh), chạy bộ kiểm form của
// trang. Không bấm "Đăng bán ngay". Tin thường miễn phí, chế độ "Đăng công khai".
// input: values (khoá ô của trang → { value, code }), typed (khoá → chữ cần gõ), poster (nhãn "Bạn là"), paths (ảnh), waitMs.
// Trả { ready: true, address, done, count } | { loginRequired } | { challenge } | { contactMissing } | { layoutChanged, field } | { addressNotFound } | { streetNotInList } |
// { loadError } | { errors } | { photos, errors } (lỗi tải ảnh).
const waitMs = Number(input.waitMs) || 30000;
const typed = input.typed || {};
const values = input.values || {};
const paths = Array.isArray(input.paths) ? input.paths.map(String) : [];
await page.open('https://guland.vn/ky-gui', waitMs);
const ready = await evaluateReady(__PAGE_READY__, waitMs);
if (!ready.ready) return ready.challenge ? { challenge: true, title: ready.title } : ready.loginRequired ? { loginRequired: true } : { layoutChanged: true, field: 'form', title: ready.url };
if (ready.contactMissing) return { contactMissing: true };
// 1. Công khai, Cần bán / Cho thuê, "Bạn là", tin thường, loại BĐS
const basics = await page.evaluate(__PAGE_BASICS__, values, input.poster || '');
if (!basics || !basics.ok) return basics || { layoutChanged: true, field: 'basics' };
// 2. Vị trí + đường; số nhà (đường không có trong danh sách thì ghi kèm số nhà)
const addr = await evaluateReady(__PAGE_ADDRESS__, 60000, values);
if (!addr.ok) return addr.timedOut ? { layoutChanged: true, field: 'address' } : addr;
const street = values.street && values.street.value != null ? String(values.street.value).trim() : '';
const addressText = [typed.houseNumber || '', addr.roadChosen ? '' : street].filter(Boolean).join(' ');
if (addressText && await typeInto(addr.addressInput, addressText) === null) return { layoutChanged: true, field: 'houseNumber' };
// 3. Ô số + ô chọn theo phần đang hiện
const details = await page.evaluate(__PAGE_DETAILS__, values);
if (!details || !details.marks) return details || { layoutChanged: true, field: 'details' };
const typedFor = {
  area: typed.area, buildArea: typed.buildArea || typed.area, residentialArea: typed.residentialArea, width: typed.width, length: typed.length,
  floors: typed.floors, builtYears: typed.builtYears, bedrooms: typed.bedroomsApartment || typed.bedrooms, bathrooms: typed.bathrooms,
  roadWidth: typed.roadWidth, price: typed.priceSale || typed.priceRent
};
for (const [key, selector] of Object.entries(details.marks)) {
  const text = typedFor[key];
  if (text == null || String(text) === '') continue;
  if (await typeInto(selector, text) === null) return { layoutChanged: true, field: key };
}
const finish = await page.evaluate(__PAGE_FINISH__, values);
if (!finish || !finish.ok) return finish || { layoutChanged: true, field: 'details' };
// 4. Tiêu đề, mô tả
const content = await page.evaluate(__PAGE_CONTENT__);
if (!content || !content.marks) return content || { layoutChanged: true, field: 'content' };
for (const key of ['title', 'description']) {
  if (typed[key] == null || String(typed[key]) === '') return { layoutChanged: true, field: key };
  if (await typeInto(content.marks[key], typed[key]) === null) return { layoutChanged: true, field: key };
}
// 5. Ảnh thực tế: tải lên, chờ trang nhận đủ
const box = await page.evaluate(__PAGE_PHOTOS__);
if (!box || !box.selector) return box || { layoutChanged: true, field: 'photos' };
if (!box.count && paths.length) await page.uploadFile(box.selector, paths);
const uploaded = await evaluateReady(__PAGE_PHOTOS_WAIT__, Math.max(waitMs, 20000 + paths.length * 6000), paths.length);
if (uploaded.errors) return { photos: true, errors: uploaded.errors, count: uploaded.count };
if ((uploaded.count || 0) < paths.length) return { photos: true, errors: ['Trang mới nhận ' + (uploaded.count || 0) + '/' + paths.length + ' ảnh'], count: uploaded.count || 0 };
// 6. Bộ kiểm form của trang (chỉ kiểm, không gửi)
const check = await page.evaluate(__PAGE_CHECK__);
if (!check || !check.ok) return check || { layoutChanged: true, field: 'check' };
return { ready: true, address: addr.address, done: [].concat(details.done || [], finish.done || []), count: paths.length };
