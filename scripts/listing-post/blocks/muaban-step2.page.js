// Bước 2 "Chọn dịch vụ": chọn "Tin miễn phí" (0 đ), đọc tổng tiền; không bấm Tiếp tục. Không __args.
// Trả { selected, total: 0 } | { noFree } | { fee } | { pending }.
if (!document.querySelector('.total-value')) return { pending: true };
const row = mbFreeRow();
if (!row) {
  // Các dịch vụ đã hiện mà không có "Tin miễn phí": tài khoản hết lượt.
  const shown = Array.from(document.querySelectorAll('.name')).filter(visible).length;
  if (shown >= 3) { window.__akaMbStep2Seen = window.__akaMbStep2Seen || Date.now(); if (Date.now() - window.__akaMbStep2Seen > 4000) return { noFree: true }; }
  return { pending: true };
}
const btn = mbStep2Button();
if (!btn) return { pending: true };
if (btn.disabled) {
  // Bấm hàng một lần; sau 3 giây vẫn chưa chọn được thì bấm lại một lần.
  const clicks = window.__akaMbFreeClicks || 0;
  if (!clicks || (clicks === 1 && Date.now() - window.__akaMbFreeAt > 3000)) {
    window.__akaMbFreeClicks = clicks + 1;
    window.__akaMbFreeAt = Date.now();
    pointerClick(row);
  }
  return { pending: true, selected: false };
}
const total = mbTotal();
if (total !== 0) return { fee: total };
return { selected: true, total: 0 };
