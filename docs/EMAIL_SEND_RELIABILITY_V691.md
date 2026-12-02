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
- Máy chủ trả mã 5xx khi chào / EHLO / STARTTLS (chặn IP) → `sender_config` `server_refused`; 5xx ở MAIL FROM
  (không cho gửi bằng địa chỉ này) → `sender_config` `sender_refused`; cả hai tạm dừng chiến dịch kèm hướng dẫn.
  4xx ở mọi bước, kể cả lúc đăng nhập ("454 4.7.0 Too many login attempts"), là `transient`.
  Hạn mức ngày nhận thêm câu của Outlook (`SubmissionQuotaExceeded`) và Zoho ("Unusual sending activity").
- `rejected` (máy chủ từ chối lá thư, ví dụ quá dung lượng): vẫn "thất bại" nhưng không tính lượt.
- Có cc mà máy chủ từ chối đúng người nhận chính (thư chỉ tới cc): `recipient`, "thất bại" (trước đây ghi "thành công").
- Lấy nội dung / giờ DB lỗi trước khi gửi, hay ghi khoá / tạm dừng lỗi (thường cùng lúc mất mạng): người nhận vẫn về
  hàng đợi, không ném lỗi ra ngoài (ném ra thì bước dọn lượt đánh người nhận "hoàn thành" dù thư chưa đi).
- Chuỗi lỗi kết nối chỉ đếm lỗi `transient` liên tiếp; hết hạn mức / sai cấu hình (máy chủ đã trả lời) thì đếm lại.

Kiểm: `node scripts/email-send-failure-smoke.cjs` (21 ca, nodemailer thật + máy chủ SMTP giả),
`node scripts/email-sender-failure-scheduler-smoke.cjs` (11 khẳng định, bộ lập lịch thật).

## 2. "Đã xem" / "đã click" không tính lượt của máy chủ thư (DB, V691)

Đo 30/11: 6.627/7.132 lượt mở đầu tiên đến trong 10 giây sau khi gửi, 6.283 lượt cùng chuỗi nhận dạng
`Chrome/42.0.2311.135 … Edge/12.246` và chỉ tải một lần.

[V691](../migrations/migration_v691_email_tracking_ignore_prefetch.sql) (sinh bằng `node scripts/build-v691-sql.cjs`
từ thân V368 = production; md5 thân open `c2a7fb94…` → `f0d753d0…`, click `73e94921…` → `f5f99afd…`; file `b83b0152…`):
lượt mở / bấm khi thư chưa được báo gửi xong, trong 60 giây đầu sau mốc gửi, bằng chuỗi nhận dạng trên (kể cả bản đuôi
`Gmail-content-sampling`) hoặc `HeadlessChrome` chỉ cộng vào cột mới `prefetch_open_count` / `prefetch_click_count`;
trạng thái phụ và `open_count` / `click_count` không đổi. Bấm link vẫn chuyển hướng. Dữ liệu cũ không sửa.

Mốc gửi là cột mới `sent_confirmed_at`: trigger `trg_aka_agent_email_tracking_sent_confirmed` ghi giờ DB lần đầu app
báo đã gửi (`sent_at`) hoặc liên kết dòng lịch sử; Desktop không có quyền ghi cột này. Không dùng `sent_at` vì đó là giờ
máy khách (`markEmailMessageTrackingSent` ghi `new Date()`): đo 30/11 có máy nhanh tới 58 giây so với DB, và máy lệch
nhiều giờ (có trong CLAUDE.md) sẽ bỏ mọi lượt mở thật trong suốt khoảng lệch. Dòng tạo trước V691 dùng `sent_at` như cũ.
Hàm trigger chỉ còn quyền của `postgres` (Supabase tự cấp cho anon / authenticated / service_role, migration thu lại).

Kiểm: `bash scripts/email-tracking-v691-smoke.sh` (31 khẳng định, PG16, có gỡ và apply lại).
Chạy thử trên production trong giao dịch tự huỷ 30/11 14:14 VN: kiểm tra đầu qua, thêm cột không chờ khoá, hàm dựng được.

## Kiểm thử lặp (30/11/2026, theo yêu cầu "lặp tới khi ít nhất 3 vòng không còn vấn đề")

Một vòng: `bash scripts/email-send-fuzz/round.sh <hạt giống> [<mẫu dòng thật ngoài repo>]`, gồm:

- `classifier-fuzz.cjs`: 20.000 lỗi dựng theo đúng hình dạng nodemailer từ câu lỗi production, cộng biến thể sai cố ý
  (mã trả lời là chuỗi / NaN / 99999 / 421.7, lỗi là chuỗi / số / null, câu hoa thường, mã lỗi lạ).
- `smtp-fuzz.cjs`: 300 lần gửi qua `EmailRuntimeService` + nodemailer thật tới máy chủ SMTP giả (thường, STARTTLS như
  Gmail 587, TLS ngay), hỏng ngẫu nhiên ở một hai bước bằng câu trả lời thật của Gmail / Outlook / Yahoo / Zoho
  (`smtp-corpus.cjs`), đóng kết nối, treo, trả rác, chứng chỉ tự ký, cc, người nhận sai. Máy chủ ghi sự thật (đã nhận
  lệnh DATA, đã nhận trọn lá thư, đã nhận thư) để so: không bao giờ trả về hàng đợi khi máy chủ đã nhận trọn lá thư.
- `scheduler-fuzz.cjs`: 3.000 lượt qua bộ lập lịch thật, 1–4 chiến dịch xen kẽ, DB lỗi cố ý khi đọc giờ / ghi khoá /
  ghi tạm dừng / lấy nội dung, so với mô hình chuỗi lỗi, khoá, tạm dừng.
- `tracking-db-fuzz.cjs`: PostgreSQL 16 với giờ giả (libfaketime), V368 + V691 thật, 400 thư sinh ngẫu nhiên + dòng
  thật phát lại (lệch giờ máy, lần mở đầu / cuối, loại User-Agent, lấy chỉ đọc từ production mỗi vòng một mẫu khác),
  vai trò Desktop với đúng quyền cột production, dữ liệu sai (token rác, dòng đã xoá, gửi / liên kết lỗi, Desktop cố
  ghi `sent_confirmed_at`, User-Agent rỗng / quá dài). Đối chứng: `--mutate client-clock` (bản V691 đầu) và
  `--mutate no-headless` đều bị bắt.
- ba bài kiểm cũ, hai typecheck.

Tìm ra và đã sửa ở các vòng đầu (hạt giống 1–7 của từng bộ thử, theo thứ tự): máy chủ chặn IP / không nhận địa chỉ người gửi bị coi là lỗi người
nhận; 454 lúc đăng nhập bị tạm dừng như sai mật khẩu; hạn mức Outlook / Zoho không nhận ra; trả lời rác sau lá thư bị
coi là "bị từ chối" (nay "không rõ đã gửi"); câu trả lời rác ở MAIL FROM / RCPT TO bị coi là thư bị từ chối (nay lỗi
tạm thời); người nhận chính bị từ chối mà thư tới cc bị ghi "thành công"; ghi khoá / tạm dừng lỗi và lấy nội dung lỗi làm
người nhận bị đốt; chuỗi lỗi kết nối không đếm lại khi máy chủ đã trả lời; mã trả lời không hợp lệ (99999, 421.7) được
tin; sau lệnh DATA vẫn có thể ra "sai đăng nhập" / "chứng chỉ" theo câu lỗi (nay luôn "không rõ đã gửi");
V691 so mốc 60 giây bằng giờ máy khách (nay `sent_confirmed_at`); `HeadlessChrome` chưa bị bỏ qua.
Sau đó 4 vòng đầy đủ liền sạch (hạt giống 21, 22, 23, 24; mẫu thật vòng 21 / 22 / 23 lấy riêng, vòng 24 dùng lại mẫu vòng 21; thêm bộ thử DB hạt giống 25 và vòng đầy đủ 26 sau khi thu quyền hàm trigger, đều sạch). Phát lại mẫu thật: 21/59, 61/99 thư có
lượt mở còn "đã xem" sau V691 (phần còn lại chỉ có lượt tải tự động).

Giới hạn đã biết: người đọc mở trong 60 giây đầu sau khi thư đi thì không tính; Gmail đôi khi tải ảnh qua proxy trong
vài giây đầu rồi người đọc mở lại sau 60 giây (lần sau vẫn tính). Hết hạn mức ngày không bao giờ tạm dừng chiến dịch
(cứ 3 giờ thử lại một lần).

## Tình trạng

- Code đã merge `dev_3` qua [#860](https://github.com/aligoinc/akaAgent/pull/860) ngày 30/11 theo yêu cầu ("pr và mege dev 3"; `eebdb635`), chưa build Desktop.
- V691 **đã apply akachat 17:18:02 VN 30/11** theo yêu cầu ("run v"; sổ `20261130101802`, md5 sổ = file `b83b0152…`, không apply lại;
  thân `aka_agent_mark_email_open` / `_click` = `f0d753d0…` / `f5f99afd…`; 0 lỗi 503;
  [biên nhận](../migrations/snapshots/email-v691-v694/apply-receipt.json)). Có hiệu lực ngay với mọi bản app vì chỉ đổi hàm DB.

## Chạy nhiều tài khoản, gửi khối lượng lớn (30/11/2026)

Anh hỏi: khách thêm hàng trăm tài khoản, gửi hàng triệu email có ổn không, app có tốn RAM / đứng / giật không.

- Đo bằng `node --expose-gc scripts/email-send-fuzz/runtime-stress.cjs <số lá> <số tài khoản song song>` (EmailRuntimeService
  thật, máy chủ SMTP giả cục bộ trả lẫn thành công / 550 / 421 / đứt sau DATA / hết hạn mức, 1/50 lá kèm tệp 8 MB):
  20.000 lá, 400 tài khoản song song: heap 25 MB trước và sau (không rò), RSS +83 MB lúc chạy, độ trễ vòng sự kiện p99
  14 ms / lớn nhất 51 ms, 0 kết nối / handle còn mở sau khi xong; nội dung thư không qua `transactionLog` (chỉ khi `debug`).
- Sửa: máy chủ thư treo từng giữ một lá tới 10 phút (mặc định nodemailer). Nay nối 30 giây, chào 30 giây, im lặng 120 giây
  (`EMAIL_SMTP_*_TIMEOUT_MS`); treo trước DATA → `transient` (về hàng đợi), treo sau DATA → `unknown_delivery` (không gửi lại).
- Sửa: chiến dịch email chạm giới hạn ngày được nhớ trong RAM như Zalo (`rememberPreclaimLimitSkip`), không đọc lại ~10
  lượt DB mỗi tick tới 00:00. Kiểm ở `scripts/server-rest-request-reduction-smoke.cjs` (bài này hỏng sẵn vì bản giả thiếu
  hàm, đã vá: 19/19).
- Giới hạn còn lại: mỗi lá vẫn tốn nhiều lượt gọi DB (theo dõi mở, ghi kết quả, log, cập nhật data, kiểm danh sách từ chối);
  hàng triệu lá / ngày sẽ là tải DB đáng kể. Trần gửi thật nằm ở nhà cung cấp thư (Gmail ~500 lá / ngày / tài khoản,
  Workspace ~2.000). Nhập data tối đa 10.000 dòng mỗi lần. Hệ thống 30/11 mới có 44 tài khoản email, nhiều nhất 10 / nhân viên,
  141 lá / tài khoản / ngày: chưa từng chạy ở quy mô hàng trăm tài khoản thật.

## Tài khoản dùng máy chủ gửi thư không phải Gmail (SendGrid…) (30/11/2026)

Anh yêu cầu thử trường hợp khách không dùng Gmail mà thêm máy chủ gửi thư như SendGrid. Máy này không nối được tới
SendGrid thật (mọi cổng SMTP bị chặn), nên kiểm bằng máy chủ giả làm đúng như SendGrid: STARTTLS ở cổng 587 / 2525, TLS ở
cổng 465, đăng nhập bằng Username `apikey` + Password là API key, các câu lỗi lấy từ tài liệu công khai của SendGrid
(twilio.com/docs/sendgrid/for-developers/sending-email/smtp-errors-and-troubleshooting). Code gửi thật của app
(`EmailRuntimeService`, nodemailer) chạy qua máy chủ đó: `node scripts/email-send-fuzz/sendgrid-sim.cjs` (cần openssl;
`SG_FAILURE_MODULE=<emailSendFailure.ts khác>` để so với bản khác).

Form tài khoản đã cho Username khác Email gửi và đổi cổng, nên cài SendGrid được: Server `smtp.sendgrid.net`, cổng 587
(không tích SSL) hoặc 465 (tích SSL), Username `apikey`, Password = API key, Email gửi = địa chỉ đã xác minh trên SendGrid.

Bản phân loại lỗi trước đó xử lý sai 5 câu của SendGrid (15 ca, bản trước hỏng 7, 2 ca chỉ thiếu câu hướng dẫn):

| Câu SendGrid | Trước | Nay |
|---|---|---|
| `451 Authentication failed: Maximum credits exceeded` (hết credit) | lỗi kết nối: thử 4 lần mỗi 5 phút rồi tạm dừng với câu "không kết nối được" | hết hạn mức: khoá "Gửi email" 180 phút, không tạm dừng |
| `550 The from address does not match a verified Sender Identity` sau khi gửi thư | thư bị từ chối: ghi "thất bại" cho từng người nhận, đốt cả danh sách | lỗi người gửi: tạm dừng, nhắc xác minh trong Sender Authentication |
| `403 You are not authorized to send from that email address` | lỗi kết nối (thử 4 lần) | lỗi người gửi: tạm dừng |
| `452 Too many recipients received this hour (throttled)` | lỗi kết nối: 4 lần rồi tạm dừng | loại mới `rate_limit`: khoá 60 phút, không tạm dừng |
| `550 You are temporarily blocked from sending emails due to repeated bad requests.` ở RCPT TO | ghi "thất bại" cho người nhận | lỗi kết nối: thử lại sau 5 phút |

Câu tạm dừng khi sai đăng nhập nay nhắc "SendGrid dùng Username là apikey, Password là API key"; khi sai người gửi nhắc
xác minh trong Sender Authentication. Nhận các câu trên theo nội dung, bước nào cũng vậy ([emailSendFailure.ts](../src/main/services/emailSendFailure.ts)).

Giới hạn (không sửa được ở app): SendGrid nhận mọi người nhận (trả `250`) rồi mới trả lại thư sau, và tự bỏ qua địa chỉ
nằm trong danh sách chặn của SendGrid. App vì vậy ghi "thành công" cả với email không có thật, danh sách "Email không
nhận được thư" (V694) không học được từ các lần trả lại này. Muốn biết phải nhận webhook sự kiện của SendGrid. "Đã xem" /
"đã bấm" của app vẫn chạy; SendGrid có thể bọc thêm link theo dõi của nó nếu khách bật Click Tracking trên SendGrid.
Cấu hình sai cổng / SSL: tích SSL ở cổng 587 báo lỗi ngay (người nhận về hàng đợi, 4 lần thì tạm dừng); cổng 465 không
tích SSL chờ 30 giây rồi báo lỗi kết nối.
