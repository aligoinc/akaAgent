// Alonhadat: bấm "Đăng tin" rồi chờ trang báo kết quả (tối đa resultWaitMs). input.title = tiêu đề tin (tìm mã tin trong Quản lý tin). Bộ chạy
// ghi dấu "sắp gửi" trước khi gọi block này.
// Trả { posted, link, listingId?, siteStatus? } | { notClicked, captchaWrong?, loginRequired?, errors? } | { siteError } | { timedOut, submitted }
// (không rõ kết quả).
const resultWaitMs = Number(input.resultWaitMs) || 90000;
const clicked = await page.evaluate(__PAGE_SUBMIT__, String(input.title || ''));
if (!clicked || !clicked.clicked) return Object.assign({ notClicked: true }, clicked || {});
await helpers.sleep(1500, signal);
const result = await evaluateReady(__PAGE_RESULT__, resultWaitMs, String(input.title || ''));
return Object.assign({ clicked: true }, result);
