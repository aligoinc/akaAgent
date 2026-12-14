// Bấm "Đăng tin" (sau bước này tin có thể đã được gửi). Không __args. Trả { clicked } | { notFound }.
const btn = Array.from(document.querySelectorAll('button[type="submit"]')).find(b => visible(b) && /^Đăng tin$/i.test(norm(b.innerText)));
if (!btn) return { notFound: true };
if (btn.disabled) return { disabled: true, errors: visibleErrors() };
pointerClick(btn);
return { clicked: true };
