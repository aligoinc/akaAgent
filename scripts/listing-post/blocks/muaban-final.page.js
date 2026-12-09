// Bấm "Tiếp tục" ở bước 2 (đã chọn "Tin miễn phí", tổng 0 đ). Không __args. Trả { clicked } | { notFound, fee? }.
const total = mbTotal();
if (total !== 0) return { notFound: true, fee: total };
const btn = mbStep2Button();
if (!btn || btn.disabled) return { notFound: true };
window.__akaMbFinalAt = Date.now();
try { sessionStorage.setItem('akaMbFinalAt', String(window.__akaMbFinalAt)); } catch (error) { /* trang chặn */ }
pointerClick(btn);
return { clicked: true };
