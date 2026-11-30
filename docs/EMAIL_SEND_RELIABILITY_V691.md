# Gửi email bền hơn và trạng thái "đã xem" đúng hơn (30/11/2026)

Anh duyệt 30/11/2026 ("làm theo phương án của bạn") sau khi rà chiến dịch `email_send` trên production
(chỉ đọc, 17/06 tới 30/11: 9.594 lá gửi được, 237 thất bại, 268 không tồn tại).

## 1. Lỗi phía người gửi không còn đốt người nhận (Desktop, cần build)

Trước đây mọi lỗi SMTP ghi "thất bại", tính lượt, người nhận không bao giờ được gửi lại. 142 lá ở 11 chiến dịch
là Gmail báo hết hạn mức ngày (`550-5.4.5`), 34 lá là rớt mạng thoáng qua, ≥ 36 lá là Gmail từ chối đăng nhập.

Từ bản này:

- `EmailRuntimeService.sendEmail` luôn ném `EmailSendError` kèm phân loại
  ([emailSendFailure.ts](../src/main/services/emailSendFailure.ts)):
  `daily_limit`, `transient`, `sender_config` (`auth` / `certificate` / `not_configured`), `recipient`, `rejected`,
  `unknown_delivery`.
- "Chưa gửi" chỉ khi máy chủ thư trả mã SMTP từ chối, hoặc kết nối lỗi **trước khi** app gửi lệnh `DATA`
  (mỗi lần gửi một transporter riêng, logger `transactionLog` chỉ để bắt lệnh `DATA`, không ghi log ra đâu).
  Đứt sau lệnh `DATA` mà không có trả lời → `unknown_delivery`, giữ cách cũ (không gửi lại, tránh gửi trùng).
- Ba loại phía người gửi (`daily_limit`, `transient`, `sender_config`): không ghi dòng lịch sử, không tính lượt,
  người nhận về "chờ xử lý", lượt dừng ([campaignScheduler.ts](../src/main/services/campaignScheduler.ts)
  `handleEmailSenderSideFailure`):
  - hết hạn mức ngày: khoá thao tác "Gửi email" của tài khoản 180 phút, chiến dịch "chờ xử lý" kèm giờ chạy tiếp;
  - lỗi kết nối: khoá 5 phút; lần thứ 4 liên tiếp (đếm trong RAM theo chiến dịch, gửi được một lá thì về 0) thì
    tạm dừng chiến dịch;
  - sai đăng nhập / chứng chỉ / chưa cài SMTP: tạm dừng chiến dịch kèm hướng dẫn, chờ khách sửa rồi bấm Tiếp tục.
- `rejected` (máy chủ từ chối lá thư, ví dụ quá dung lượng): vẫn "thất bại" nhưng không tính lượt.

Kiểm: `node scripts/email-send-failure-smoke.cjs` (21 ca, nodemailer thật + máy chủ SMTP giả),
`node scripts/email-sender-failure-scheduler-smoke.cjs` (11 khẳng định, bộ lập lịch thật).

## 2. "Đã xem" / "đã click" không tính lượt của máy chủ thư (DB, V691)

Đo 30/11: 6.627/7.132 lượt mở đầu tiên đến trong 10 giây sau khi gửi, 6.283 lượt cùng chuỗi nhận dạng
`Chrome/42.0.2311.135 … Edge/12.246` và chỉ tải một lần.

[V691](../migrations/migration_v691_email_tracking_ignore_prefetch.sql) (sinh bằng `node scripts/build-v691-sql.cjs`
từ thân V368 = production; md5 thân open `c2a7fb94…` → `8f335ee1…`, click `73e94921…` → `bee67928…`):
lượt mở / bấm khi thư chưa được app đánh dấu gửi xong, trong 60 giây đầu sau `sent_at`, hoặc bằng chuỗi nhận dạng trên
chỉ cộng vào cột mới `prefetch_open_count` / `prefetch_click_count`; trạng thái phụ và `open_count` / `click_count`
không đổi. Bấm link vẫn chuyển hướng. Dữ liệu cũ không sửa.

Kiểm: `bash scripts/email-tracking-v691-smoke.sh` (31 khẳng định, PG16, có gỡ và apply lại).
Chạy thử trên production trong giao dịch tự huỷ 30/11 14:14 VN: kiểm tra đầu qua, thêm cột không chờ khoá, hàm dựng được.

## Tình trạng

- Code ở nhánh `claude/inspiring-sagan-4be0ez`, chưa merge, chưa build Desktop.
- V691 **chưa apply**. DDL nên apply ngoài giờ cao điểm; kiểm lại sổ migration ngay trước khi apply (số chung mọi repo).
