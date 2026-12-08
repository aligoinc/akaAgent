// Bấm "Tiếp tục" của bước đang mở (batdongsan tự lưu nháp) rồi chờ sang bước sau. __args: [bước muốn tới: 2 | 3]. Trả { step } | { errors }
// (trang báo ô sai, không sang bước) | { pending } (trang chưa chuyển: block gọi lại tới hạn).
const want = Number(__args[0]) || 2;
const atStep = n => {
  if (n === 2) return Array.from(document.querySelectorAll('input[type="file"]')).some(el => /\.jpe?g/i.test(el.accept || ''))
    || /Bước 2/.test(norm(document.body.innerText).slice(0, 4000));
  return !!q('div[data-tracking-id="click-choose-VIP"]') || !!q('div[data-tracking-id="click-choose-duration"]');
};
if (isChallenge()) return { pending: true, challenge: true };
if (atStep(want)) return { step: want };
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
if (errors.length) { window.__akaPostNextClicked = 0; return { errors }; }
// Bấm mà sau 20 giây chưa sang bước và không có lỗi: bấm lại một lần ở lần gọi kế.
if (Date.now() - window.__akaPostNextClicked > 20000) window.__akaPostNextClicked = 0;
return { pending: true };
