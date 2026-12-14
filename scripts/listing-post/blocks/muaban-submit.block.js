// Mua Bán: bấm "Tiếp tục" ở bước 1 (trang tạo tin, chưa hiển thị), chọn "Tin miễn phí" ở bước 2, kiểm tổng 0 đ rồi bấm "Tiếp tục". Bộ chạy ghi dấu
// "sắp gửi" trước khi gọi (cú bấm đầu đã tạo tin trên tài khoản).
// Trả { posted, listingId, link } | { notClicked, errors? | loginRequired? } (chưa tạo tin) | { payStep, fee?, noFree?, listingId } (tin đã tạo, chưa
// hiển thị) | { siteError } | { timedOut, submitted } | { created, listingId } (không rõ kết quả).
const resultWaitMs = Number(input.resultWaitMs) || 90000;
const clicked = await page.evaluate(__PAGE_SUBMIT__);
if (!clicked || !clicked.clicked) return Object.assign({ notClicked: true }, clicked || {});
const created = await evaluateReady(__PAGE_CREATED__, 45000);
if (created.notClicked) return created;
if (!created.created) return created.timedOut && created.submitted === false ? { timedOut: true, submitted: false } : Object.assign({ submitted: true }, created);
const listingId = String(created.id);
const step2 = await evaluateReady(__PAGE_STEP2__, 45000);
if (step2.noFree) return { payStep: true, noFree: true, listingId };
if (typeof step2.fee === 'number') return { payStep: true, fee: step2.fee, listingId };
if (!step2.selected) return { created: true, listingId, step2: step2.timedOut ? 'timeout' : 'unknown' };
const final = await page.evaluate(__PAGE_FINAL__);
if (!final || !final.clicked) return final && typeof final.fee === 'number' ? { payStep: true, fee: final.fee, listingId } : { created: true, listingId, step2: 'no_button' };
await helpers.sleep(1000, signal);
const result = await evaluateReady(__PAGE_RESULT__, resultWaitMs, listingId);
return Object.assign({ clicked: true, created: true, listingId }, result);
