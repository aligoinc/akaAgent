// Bấm "Đăng tin" (trang kiểm đăng nhập, quyền đăng, ô, mã an toàn rồi mới gửi form vào khung ẩn). __args[0] = tiêu đề tin: trước khi bấm ghi
// lại các tin cùng tiêu đề đang có trong Quản lý tin để sau khi đăng nhận ra tin mới (aloSnapshotTitle).
// Ghi dấu khi form thật sự được gửi để phân biệt "trang từ chối trước khi gửi" với "đã gửi, chờ kết quả". Trả { clicked } | { notFound }.
aloHooks();
await aloSnapshotTitle(__args[0]);
window.__akaAlerts.length = 0;
window.__akaSubmitted = false;
const form = aloField('form1');
if (!form) return { notFound: true };
if (!form.__akaHooked) {
  form.__akaHooked = true;
  const native = HTMLFormElement.prototype.submit;
  form.submit = function () { window.__akaSubmitted = true; return native.call(this); };
  form.addEventListener('submit', () => { window.__akaSubmitted = true; }, true);
  if (window.jQuery) window.jQuery(form).on('submit', () => { window.__akaSubmitted = true; });
}
const btn = Array.from(document.querySelectorAll('.post-content input[type="button"], .post-content button'))
  .find(b => visible(b) && /^Đăng tin$/i.test(norm(b.value || b.innerText)));
if (!btn) return { notFound: true };
pointerClick(btn);
return { clicked: true };
