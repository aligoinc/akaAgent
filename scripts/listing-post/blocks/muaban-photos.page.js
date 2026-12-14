// Ô chọn ảnh (tải lên cloud.muaban.net ngay khi chọn). Không __args. Trả { selector, count } | { layoutChanged }.
const box = document.getElementById('images');
const input = box && box.querySelector('input[type="file"]');
if (!input) return { layoutChanged: true, field: 'photos' };
guardFileEvents(input);
const images = mbRecord().images;
return { selector: mark(input, 'photos'), count: Array.isArray(images) ? images.length : 0 };
