// Batdongsan, bước 3 "Cấu hình & thanh toán": chọn gói + số ngày, đọc tổng tiền. Không bấm thanh toán.
// input: packageType (Tin Thường = "5"), days (null = ít nhất trang cho phép), waitMs. Trả { fee, feeText, days, durations, promo } | lỗi.
const waitMs = Number(input.waitMs) || 30000;
return evaluateReady(__PAGE_CONFIG__, waitMs, String(input.packageType || '5'), Number(input.days) || 0);
