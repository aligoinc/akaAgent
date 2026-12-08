// Bước 2: chờ ảnh tải lên xong (bộ đếm "(N/25)" của trang đạt số ảnh). __args: [số ảnh]. Trả { count } | { pending } | { errors }.
const want = Number(__args[0]) || 0;
const text = norm(document.body.innerText);
const pageCounter = text.match(/\((\d+)\s*\/\s*(\d+)\)/);
const count = pageCounter ? Number(pageCounter[1]) : 0;
const uploading = Array.from(document.querySelectorAll('[class*="progress"], [class*="loading"], [class*="spinner"]')).some(visible);
if (count >= want && !uploading) return { count };
const errors = visibleErrors().filter(t => /ảnh|file|tệp|dung lượng|định dạng|kích thước/i.test(t));
if (errors.length) return { count, errors };
return { pending: true, count, uploading };
