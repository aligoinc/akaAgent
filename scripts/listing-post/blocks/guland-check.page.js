// Chạy bộ kiểm form của trang (chỉ kiểm trên máy, không gửi gì): thiếu ô / sai thì trang tô đỏ, trả câu của trang. Không __args.
// Trả { ok } | { errors } | { layoutChanged }.
if (typeof window.validatePropertyConsignmentForm !== 'function') return { layoutChanged: true, field: 'check' };
glCloseSwal();
const ok = window.validatePropertyConsignmentForm();
if (ok) return { ok: true };
const errors = glErrors();
return { errors: errors.length ? errors : ['Trang báo form chưa đủ thông tin'] };
