// Ảnh mã an toàn đang hiện (đúng ảnh trang đã tải trong phiên này; tải lại ảnh là trang đổi mã). __args[0] = true thì lấy mã mới.
// Trả { captcha: data URL PNG } | { pending } | { layoutChanged, field }.
const img = document.querySelector('.post-content img.captchagenerator') || document.querySelector('img.captchagenerator');
if (!img) return { layoutChanged: true, field: 'captcha' };
if (__args[0] && !window.__akaCaptchaRefreshed) {
  window.__akaCaptchaRefreshed = true;
  img.src = '/CaptchaGenerator.ashx?t=' + Math.floor(Math.random() * 100000 + 1);
  await delay(150);
}
if (!await waitFor(() => img.complete && img.naturalWidth > 0, 5000, 150)) return { pending: true };
window.__akaCaptchaRefreshed = false;
const canvas = document.createElement('canvas');
canvas.width = img.naturalWidth;
canvas.height = img.naturalHeight;
canvas.getContext('2d').drawImage(img, 0, 0);
return { captcha: canvas.toDataURL('image/png') };
