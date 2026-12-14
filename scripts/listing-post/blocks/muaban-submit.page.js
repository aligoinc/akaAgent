// Bấm "Tiếp tục" ở bước 1 (chỉ gọi sau dấu "sắp gửi"): trang gửi tin (POST /listing/v1/classifieds) và tạo tin luôn trên tài khoản (chưa hiển
// thị, chờ chọn dịch vụ ở bước 2). Ghi lại các lượt gọi API của trang. Không __args. Trả { clicked } | { notFound }.
mbHook();
window.__akaMbNet = [];
try { sessionStorage.removeItem('akaMbNet'); } catch (error) { /* trang chặn */ }
const form = mbForm();
const btn = form && Array.from(form.querySelectorAll('button')).find(b => visible(b) && fold(b.textContent) === 'tiep tuc');
if (!btn || btn.disabled) return { notFound: true };
window.__akaClickAt = Date.now();
pointerClick(btn);
return { clicked: true };
