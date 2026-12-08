// Chờ ảnh tải lên xong (đếm ảnh đã có địa chỉ trên máy chủ ảnh của Chợ Tốt). __args: [số ảnh]. Trả { count } | { pending } | { errors }.
const want = Number(__args[0]) || 0;
const input = document.querySelector('[data-aka-post="photos"]');
if (!input) return { layoutChanged: true, field: 'photos' };
let box = input;
for (let i = 0; i < 6 && box.parentElement; i++) box = box.parentElement;
const imgs = Array.from(box.querySelectorAll('img'));
const uploaded = imgs.filter(img => /cdn\.chotot\.com\/raw/.test(img.src)).length;
const pending = imgs.filter(img => /^blob:/.test(img.src)).length;
if (uploaded >= want && pending === 0) return { count: uploaded };
const errors = visibleErrors().filter(t => /ảnh|video|file|tệp|dung lượng|định dạng|kích thước/i.test(t));
if (errors.length) return { count: uploaded, errors };
return { pending: true, count: uploaded };
