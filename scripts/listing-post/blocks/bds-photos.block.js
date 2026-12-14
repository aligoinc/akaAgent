// Batdongsan, bước 2 "Hình ảnh": tải ảnh lên (ảnh đầu là ảnh đại diện), chờ trang nhận đủ rồi bấm "Tiếp tục".
// input: paths (đường dẫn ảnh trên máy, đúng thứ tự), waitMs. Trả { step: 3, count } | { errors } | { layoutChanged, field }.
const waitMs = Number(input.waitMs) || 30000;
const paths = Array.isArray(input.paths) ? input.paths.map(String) : [];
if (!paths.length) return { errors: ['Không có ảnh để tải lên'] };
const box = await page.evaluate(__PAGE_PHOTOS__);
if (!box || !box.selector) return box || { layoutChanged: true, field: 'photos' };
if (!box.count) await page.uploadFile(box.selector, paths);
const uploaded = await evaluateReady(__PAGE_PHOTOS_WAIT__, Math.max(waitMs, 15000 + paths.length * 8000), paths.length);
if (uploaded.errors) return { errors: uploaded.errors, count: uploaded.count };
if ((uploaded.count || 0) < paths.length) return { errors: ['Trang mới nhận ' + (uploaded.count || 0) + '/' + paths.length + ' ảnh'], count: uploaded.count || 0 };
const next = await evaluateReady(__PAGE_NEXT__, waitMs, 3);
if (next.step !== 3) return next.errors ? { errors: next.errors } : { layoutChanged: true, field: next.field || 'continue_3' };
return { step: 3, count: uploaded.count };
