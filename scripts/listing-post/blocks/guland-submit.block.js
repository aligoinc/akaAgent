// Guland: bấm "Đăng bán ngay" / "Cho thuê ngay" rồi chờ câu trả lời của trang (tối đa resultWaitMs). Bộ chạy ghi dấu "sắp gửi" trước khi gọi.
// Trả { posted, link, listingId } | { notClicked, errors? } | { siteError } | { timedOut, submitted } (không rõ kết quả).
const resultWaitMs = Number(input.resultWaitMs) || 90000;
const clicked = await page.evaluate(__PAGE_SUBMIT__);
if (!clicked || !clicked.clicked) return Object.assign({ notClicked: true }, clicked || {});
await helpers.sleep(1000, signal);
const result = await evaluateReady(__PAGE_RESULT__, resultWaitMs);
return Object.assign({ clicked: true }, result);
