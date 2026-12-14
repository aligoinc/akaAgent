// Bấm "Tiếp tục" của bước đang mở (batdongsan tự lưu nháp) rồi chờ sang bước sau. __args: [bước muốn tới: 2 | 3]. Trả { step } | { errors }
// (trang báo ô sai, không sang bước) | { pending } (trang chưa chuyển: block gọi lại tới hạn).
const want = Number(__args[0]) || 2;
const atStep = n => {
  if (n === 2) return Array.from(document.querySelectorAll('input[type="file"]')).some(el => /\.jpe?g/i.test(el.accept || ''))
    || /Bước 2/.test(norm(document.body.innerText).slice(0, 4000));
  return !!q('div[data-tracking-id="click-choose-VIP"]') || !!q('div[data-tracking-id="click-choose-duration"]');
};
// Hộp "SĐT chưa xác thực": nội dung tin có số điện thoại chưa xác thực với tài khoản, trang không cho sang bước sau (chạy thật 09/12/2026). Trả câu
// của trang như lỗi ô để khách biết sửa gì.
const unverifiedPhone = () => {
  const box = Array.from(document.querySelectorAll('[role="dialog"], [class*="modal" i]')).find(el => visible(el) && /SĐT chưa xác thực/.test(el.innerText || ''));
  if (!box) return null;
  const line = norm(box.innerText).match(/Nội dung tin đăng chứa SĐT chưa xác thực[^.]*\.(?:[^.]*để tiếp tục đăng tin\.)?/);
  return line ? line[0] : 'Nội dung tin đăng chứa SĐT chưa xác thực.';
};
if (isChallenge()) return { pending: true, challenge: true };
if (atStep(want)) return { step: want };
const phoneBefore = unverifiedPhone();
if (phoneBefore) { window.__akaPostNextClicked = 0; return { errors: [phoneBefore] }; }
if (!window.__akaPostNextClicked) {
  const btn = q('button[data-tracking-label="product_type=normal_listing"]');
  if (!btn) return { layoutChanged: true, field: 'continue_' + want };
  if (btn.disabled) return { errors: visibleErrors(), disabled: true };
  window.__akaPostNextClicked = Date.now();
  pointerClick(btn);
}
const moved = await waitFor(() => atStep(want), 6000);
if (moved) { window.__akaPostNextClicked = 0; return { step: want }; }
const errors = visibleErrors();
const phoneAfter = unverifiedPhone();
if (phoneAfter) errors.unshift(phoneAfter);
if (errors.length) { window.__akaPostNextClicked = 0; return { errors }; }
// Bấm mà sau 20 giây chưa sang bước và không có lỗi: bấm lại một lần ở lần gọi kế.
if (Date.now() - window.__akaPostNextClicked > 20000) window.__akaPostNextClicked = 0;
return { pending: true };
