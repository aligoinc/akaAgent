// Cafeland: mở trang đăng tin (bán hoặc cho thuê), kiểm đăng nhập, điền 5 bước đầu (loại, vị trí, thông tin nhà, nội dung, ảnh), chọn Tin Thường
// miễn phí và đọc phí. Không bấm "Đồng ý đăng tin". Trang tự lưu bản nháp trong lúc điền.
// input: values (khoá ô của trang → { value, code }), typed (khoá → chữ cần gõ), paths (ảnh), waitMs.
// Trả { ready: true, fee, address, done } | { loginRequired } | { challenge } | { contactMissing } | { layoutChanged, field } | { addressNotFound } |
// { loadError } | { errors } | { packageNotFound }.
const waitMs = Number(input.waitMs) || 30000;
const typed = Object.assign({}, input.typed || {});
const values = Object.assign({}, input.values || {});
// Phòng ngủ: app tách ô bắt buộc (căn hộ) và không bắt buộc, trang chỉ có một ô.
if (!values.bedrooms && values.bedroomsOther) values.bedrooms = values.bedroomsOther;
if (typed.bedrooms == null && typed.bedroomsOther != null) typed.bedrooms = typed.bedroomsOther;
const paths = Array.isArray(input.paths) ? input.paths.map(String) : [];
const rent = !!(values.deal && values.deal.code === 'rent');
// Trang không sang bước sau: trang báo ô sai thì trả câu của trang, hết giờ thì coi là trang đổi giao diện.
const stepStop = (step, field) => step.errors ? { errors: step.errors } : step.layoutChanged ? step : { layoutChanged: true, field: 'step:' + field };
await page.open(rent ? 'https://id.cafeland.vn/tai-khoan/dang-tin/cho-thue' : 'https://id.cafeland.vn/tai-khoan/dang-tin', waitMs);
const ready = await evaluateReady(__PAGE_READY__, waitMs, rent);
if (!ready.ready) return ready.challenge ? { challenge: true, title: ready.title } : ready.loginRequired ? { loginRequired: true } : { layoutChanged: true, field: 'form', title: ready.url };
if (ready.contactMissing) return { contactMissing: true };
// 1. Nhu cầu + loại BĐS
const kind = await page.evaluate(__PAGE_CLASSIFY__, values);
if (!kind || !kind.ok) return kind || { layoutChanged: true, field: 'category' };
let step = await evaluateReady(__PAGE_NEXT__, 20000, 1);
if (!step.ok) return stepStop(step, 'category');
// 2. Vị trí (danh sách đường của trang tải chậm, tới ~15 giây)
const addr = await evaluateReady(__PAGE_ADDRESS__, 90000, values);
if (!addr.ok) return addr.timedOut ? { layoutChanged: true, field: 'address' } : addr;
if (typed.houseNumber && addr.houseNumber) {
  if (await typeInto(addr.houseNumber, typed.houseNumber) === null) return { layoutChanged: true, field: 'houseNumber' };
}
step = await evaluateReady(__PAGE_NEXT__, 20000, 2);
if (!step.ok) return stepStop(step, 'address');
// 3. Thông tin nhà + giá
const details = await page.evaluate(__PAGE_DETAILS__, values);
if (!details || !details.marks) return details || { layoutChanged: true, field: 'details' };
for (const key of ['area', 'price', 'width', 'length', 'bedrooms', 'bathrooms', 'maxOccupants', 'minLeaseTerm']) {
  const selector = details.marks[key];
  if (!selector || typed[key] == null || String(typed[key]) === '') continue;
  if (await typeInto(selector, typed[key]) === null) return { layoutChanged: true, field: key };
}
step = await evaluateReady(__PAGE_NEXT__, 20000, 3);
if (!step.ok) return stepStop(step, 'details');
// 4. Tiêu đề, mô tả (trang kiểm nội dung trùng tin khác, chờ kết quả)
const content = await page.evaluate(__PAGE_CONTENT__);
if (!content || !content.marks) return content || { layoutChanged: true, field: 'content' };
for (const key of ['title', 'description']) {
  if (typed[key] == null || String(typed[key]) === '') return { layoutChanged: true, field: key };
  if (await typeInto(content.marks[key], typed[key]) === null) return { layoutChanged: true, field: key };
}
step = await evaluateReady(__PAGE_NEXT__, 45000, 4);
if (!step.ok) return stepStop(step, 'content');
// 5. Ảnh: tải lên, chờ trang nhận đủ, gán nhóm
const box = await page.evaluate(__PAGE_PHOTOS__);
if (!box || !box.selector) return box || { layoutChanged: true, field: 'photos' };
if (!box.count && paths.length) await page.uploadFile(box.selector, paths);
const uploaded = await evaluateReady(__PAGE_PHOTOS_WAIT__, Math.max(waitMs, 20000 + paths.length * 6000), paths.length);
if (uploaded.errors) return { errors: uploaded.errors, count: uploaded.count };
if ((uploaded.count || 0) < paths.length) return { errors: ['Trang mới nhận ' + (uploaded.count || 0) + '/' + paths.length + ' ảnh'], count: uploaded.count || 0 };
step = await evaluateReady(__PAGE_NEXT__, 20000, 5);
if (!step.ok) return stepStop(step, 'photos');
// 6. Loại tin: Tin Thường miễn phí, đọc phí
const pkg = await evaluateReady(__PAGE_PACKAGE__, 10000);
if (pkg.packageNotFound) return { packageNotFound: true };
if (typeof pkg.fee !== 'number') return { layoutChanged: true, field: 'package' };
return { ready: true, fee: pkg.fee, address: addr.address, done: details.done, count: paths.length };
