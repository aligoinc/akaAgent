// Tài khoản còn lượt "Tin miễn phí" không (trang tạo tin ngay ở bước 1, nên hỏi trước khi bấm Tiếp tục). Hỏi đúng API trang gọi ở bước chọn dịch
// vụ (chỉ đọc). Không __args. Trả { free: true } | { quota, message } | { loginRequired } | { free: null } (không đọc được: để bước 2 tự xét).
const token = localStorage.getItem('token');
if (!token) return { loginRequired: true };
let bearer = token;
try { const parsed = JSON.parse(token); if (typeof parsed === 'string') bearer = parsed; } catch (error) { /* chuỗi thường */ }
let res;
try {
  res = await fetch('/listing/v1/services/self?category_id=33', { headers: { Authorization: 'Bearer ' + bearer }, credentials: 'include' });
} catch (error) {
  return { free: null, error: String(error && error.message || error).slice(0, 120) };
}
if (res.status === 401) return { loginRequired: true };
if (!res.ok) return { free: null, status: res.status };
let json = null;
try { json = await res.json(); } catch (error) { return { free: null, status: res.status }; }
if (!json || typeof json.has_free !== 'boolean') return { free: null };
if (json.has_free) return { free: true };
const item = (Array.isArray(json.all) ? json.all : []).find(s => s && (s.code === 'RV_FREE' || s.service_type === 'free')) || {};
const next = item.next_free ? new Date(item.next_free) : null;
const day = next && !isNaN(next) ? ('0' + next.getDate()).slice(-2) + '/' + ('0' + (next.getMonth() + 1)).slice(-2) + '/' + next.getFullYear() : '';
return { quota: true, message: 'tài khoản hết lượt "Tin miễn phí"' + (day ? ', lượt mới từ ' + day : '') };
