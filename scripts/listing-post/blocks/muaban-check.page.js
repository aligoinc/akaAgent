// Đủ chưa trước khi bấm Tiếp tục: bản nháp của trang có các ô bắt buộc, ô liên hệ có giá trị, không ô nào báo lỗi. __args[0] = danh sách khoá
// bản nháp phải có. Trả { ok, record } | { contactMissing } | { errors } | { missing }.
const need = Array.isArray(__args[0]) ? __args[0] : [];
const record = mbRecord();
const phone = mbInput('phone');
const contact = phone ? Array.from(phone.closest('div').parentElement.parentElement.querySelectorAll('input[type="text"]')) : [];
if (!phone || !norm(phone.value) || contact.some(input => !norm(input.value))) return { contactMissing: true };
const errors = mbErrors();
if (errors.length) return { errors };
const missing = need.filter(key => record[key] == null || record[key] === '' || (Array.isArray(record[key]) && !record[key].length));
if (missing.length) return { missing };
const keys = Object.keys(record).filter(k => !/phone|contact|name|user|email/i.test(k)).sort();
return { ok: true, keys };
