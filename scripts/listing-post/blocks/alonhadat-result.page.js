// Sau khi bấm "Đăng tin": trang hiện hộp "Đăng tin thành công" (khung ẩn gọi finish_post(1)), hoặc báo lỗi bằng alert / hộp lỗi.
// __args[0] = tiêu đề tin vừa gửi: hộp thành công không có mã tin, nên tìm tin trong Quản lý tin theo tiêu đề (aloFindPosted, thử 3 lần cách 1
// giây); không thấy thì vẫn là đã đăng, link là trang Quản lý tin, không có mã tin.
// Trả { posted, link, message, listingId?, siteStatus? } | { notClicked, captchaWrong? , loginRequired?, errors? } (chưa gửi) | { siteError }
// (trang từ chối sau khi nhận form) | { pending, submitted }.
const box = document.querySelector('.submit-result-box');
if (box && visible(box)) {
  const manage = box.querySelector('a[href*="quan-ly"]');
  const message = norm(box.innerText).slice(0, 200);
  for (let i = 0; i < 3; i++) {
    const found = await aloFindPosted(__args[0]).catch(() => null);
    if (found) return { posted: true, listingId: found.listingId, link: found.link, siteStatus: found.siteStatus, message };
    await delay(1000);
  }
  return { posted: true, link: manage ? manage.href.slice(0, 300) : '', message };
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
