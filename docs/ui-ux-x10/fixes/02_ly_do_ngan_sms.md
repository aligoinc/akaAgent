# 02. Lý do ngắn: SMS bị báo "Mất đăng nhập"; ghi chú lạ làm lỗi; giờ chạy tiếp vô lý (vòng 1)

Phát hiện: `fuzz-pure.cjs` (`reason.sms` ~22, `row.sms` ~21, `reason.throw` ~12, `reason.waitUntilBadTime` 1 mỗi hạt giống).
Nguyên nhân: `campaignShortReason` không xét nền tảng; tài khoản SMS luôn `chưa đăng nhập`, sẵn sàng = có máy gửi (`accountListView.ts:124`). `(campaign.note || '').trim()` lỗi khi ghi chú không phải chữ. Giờ "chạy tiếp lúc" không kiểm giá trị.
Cách sửa: SMS: `mobileDeviceId === null | ''` → "Chưa có máy gửi" (câu có sẵn `ACCOUNT_LIST_TEXT.smsNoDevice`), tone warn, cần xử lý; thiếu trường (ảnh chụp danh sách) → không báo. Ghi chú: chỉ nhận chữ, bỏ ký tự ẩn. Giờ: giờ ≤ 23, phút ≤ 59, ngày 1–31, tháng 1–12, sai thì bỏ qua.
Giữ nguyên: 19 ca của `short-reason-smoke.cjs`; nền tảng khác như cũ.
