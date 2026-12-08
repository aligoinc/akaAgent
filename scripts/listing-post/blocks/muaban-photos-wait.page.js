// Chờ trang tải xong ảnh (ảnh đã tải có mã trong bản nháp của trang). __args[0] = số ảnh cần có. Trả { count } | { errors, count } | { pending, count }.
const want = Number(__args[0]) || 0;
const images = mbRecord().images;
const count = Array.isArray(images) ? images.filter(img => img && (img.id || img.url)).length : 0;
const box = document.getElementById('images');
const errors = visibleErrors(box || document).filter(t => /ảnh|MB|tải|định dạng/i.test(t));
if (errors.length && count < want) return { errors, count };
if (count < want) return { pending: true, count };
return { count };
