// Sau khi bấm "Đăng tin": trang hiện hộp "Đăng tin thành công" (khung ẩn gọi finish_post(1)), hoặc báo lỗi bằng alert / hộp lỗi. Không __args.
// Trả { posted, link, message } | { notClicked, captchaWrong? , loginRequired?, errors? } (chưa gửi) | { siteError } (trang từ chối sau khi
// nhận form) | { pending, submitted }.
const box = document.querySelector('.submit-result-box');
if (box && visible(box)) {
  const link = box.querySelector('a[href*="quan-ly"]');
  return { posted: true, link: link ? link.href.slice(0, 300) : '', message: norm(box.innerText).slice(0, 200) };
}
const alerts = window.__akaAlerts || [];
const submitted = !!window.__akaSubmitted;
if (!submitted) {
  if (alerts.some(a => /mã an toàn không đúng/i.test(a))) return { notClicked: true, captchaWrong: true };
  if (hasLoginForm()) return { notClicked: true, loginRequired: true };
  const popup = aloPopup();
  if (popup) return { notClicked: true, errors: [popup] };
  if (alerts.length) return { notClicked: true, errors: alerts.slice(-2) };
  return { pending: true, submitted: false };
}
if (alerts.length) return { siteError: alerts[alerts.length - 1] };
return { pending: true, submitted: true };
