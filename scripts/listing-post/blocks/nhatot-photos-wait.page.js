// Chờ ảnh tải lên xong: đếm ảnh đã lên máy chủ Nhà Tốt (cdn.chotot.com/raw) trên cả trang, không còn ảnh đang tải (blob:). Sau khi chọn ảnh
// trang dựng lại ô chọn tệp (mất dấu data-aka-post) nên không đếm theo ô. __args: [số ảnh]. Trả { count } | { pending } | { errors }.
const want = Number(__args[0]) || 0;
const imgs = Array.from(document.querySelectorAll('img'));
const uploaded = imgs.filter(img => /cdn\.chotot\.com\/raw\//.test(img.src)).length;
const pending = imgs.filter(img => /^blob:/.test(img.src)).length;
if (uploaded >= want && pending === 0) return { count: uploaded };
const errors = visibleErrors().filter(t => /ảnh|video|file|tệp|dung lượng|định dạng|kích thước/i.test(t));
if (errors.length) return { count: uploaded, errors };
return { pending: true, count: uploaded };
