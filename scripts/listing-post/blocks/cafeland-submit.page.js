// Bấm "Đồng ý đăng tin" (bước 6). Trang kiểm cả form, ảnh rồi mới gửi form (tải trang mới). Ghi dấu khi form thật sự được gửi để phân biệt
// "trang báo ô sai, chưa gửi" với "đã gửi, chờ trang kết quả". Không __args. Trả { clicked } | { notFound, text }.
const form = cfId('propertyForm');
const btn = cfId('nextStepBtn');
if (!form || !btn) return { notFound: true };
const label = norm(btn.innerText);
if (!/Đồng ý đăng tin/i.test(label)) return { notFound: true, text: label.slice(0, 60) };
if (!window.__akaSubmitHooked) {
  window.__akaSubmitHooked = true;
  const native = HTMLFormElement.prototype.submit;
  HTMLFormElement.prototype.submit = function () { if (this === form) window.__akaSubmitted = true; return native.call(this); };
  form.addEventListener('submit', () => { window.__akaSubmitted = true; }, true);
}
window.__akaSubmitted = false;
window.__akaClickAt = Date.now();
pointerClick(btn);
return { clicked: true };
