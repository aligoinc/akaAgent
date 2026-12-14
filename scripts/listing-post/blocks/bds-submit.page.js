// Bấm nút gửi cuối cùng của bước 3 (sau bước này tin có thể đã được đăng, kể cả khi lần gọi lỗi). Không __args. Trả { clicked } | { notFound }.
const btn = Array.from(document.querySelectorAll('button[data-tracking-id="click_continue"]')).find(visible);
if (!btn) return { notFound: true };
if (btn.disabled) return { disabled: true, errors: visibleErrors() };
pointerClick(btn);
return { clicked: true, label: norm(btn.getAttribute('data-tracking-label')).slice(0, 120) };
