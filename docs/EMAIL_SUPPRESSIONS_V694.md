# Email không nhận được thư → danh sách từ chối nhận tin (V694, 30/11/2026)

Anh yêu cầu 30/11/2026: email lỗi / email sai (không gửi được dù đúng định dạng) thì đưa vào từ chối nhận tin để lần sau
không gửi lại. Anh chốt qua hộp chọn: **chặn theo tổ chức**, **đưa luôn email đã bị ghi "không tồn tại" trước đây**.

## Cách chạy

- Bảng `public.auto_email_suppressions` (mỗi tổ chức + email một dòng; RLS, không vai trò ứng dụng nào đọc thẳng).
- Trigger `trg_aka_agent_capture_email_suppression` (AFTER INSERT trên `auto_campaign_details`, chỉ dòng `email_send`
  "không tồn tại" / "thất bại") tự ghi, nên mọi bản app đều ghi được; lỗi trong trigger không làm hỏng lần ghi kết quả.
  Lý do (`private.aka_agent_email_suppression_reason`):
  - "không tồn tại" (bước kiểm trước khi gửi): `invalid_format` (sai định dạng), `no_domain` (tên miền không nhận
    mail), `not_found` (máy chủ thư báo địa chỉ không có);
  - "thất bại" do máy chủ từ chối người nhận lúc gửi, mã 55x kèm 5.1.1 / 5.1.2 / 5.1.3 / 5.1.10 hoặc câu kiểu
    "user unknown": `hard_bounce`. Không chặn 4xx, 5.2.x (hộp thư đầy), 5.7.x (bị chặn vì chính sách / uy tín người
    gửi), lỗi mạng, thư bị từ chối vì nội dung.
- Desktop (`emailSendMessage`) hỏi RPC `aka_agent_email_suppressions('check', {emails})` trước bước kiểm người nhận;
  email có trong danh sách thì ghi "không tồn tại", câu "Bỏ qua …: email này không nhận được thư (…), đã có trong danh
  sách từ chối nhận tin", không tính lượt, không cộng chuỗi lỗi, không kiểm / gửi. Đọc danh sách lỗi (mạng, DB chưa có
  V694) thì gửi như cũ.
- Cài đặt chung → Khách hàng từ chối nhận tin có tab "Email không nhận được thư": danh sách của tổ chức, tìm theo email /
  chiến dịch, nút "Gỡ" (lần sau gửi lại; nếu lại lỗi thì tự vào lại). RPC `list` / `remove`, tổ chức lấy từ phiên Desktop.

## Số đo (chạy thử trên production trong giao dịch tự huỷ, 30/11/2026)

235 dòng ở 12 tổ chức (178 `not_found`, 57 `no_domain`; 268 lượt), 0 dòng "thất bại" đủ điều kiện `hard_bounce` trong
lịch sử (bước kiểm trước khi gửi bắt hết), 11 data đang chờ gửi sẽ được bỏ qua. Bảng không mở cho anon / Desktop.

## Kiểm

- `node scripts/email-suppressions-v694-smoke.cjs [--fuzz 3000] [--seed N]` (PG16 cục bộ, 20 khẳng định: dữ liệu cũ,
  trigger, dữ liệu sai cố ý, RPC theo phiên Desktop thật, tách tổ chức, gỡ rồi lỗi lại, quyền, apply lại bị từ chối,
  gỡ migration rồi apply lại, 3.000 dòng ngẫu nhiên so lý do với mô hình độc lập).
- `scripts/email-send-fuzz/scheduler-fuzz.cjs` thêm ca "đã có trong danh sách" và "đọc danh sách lỗi".
- Vòng đầy đủ `bash scripts/email-send-fuzz/round.sh 41 <mẫu>` sạch; `electron-vite build` đạt; tab cài đặt chạy thử
  trên Chromium với IPC giả (hiện danh sách, Gỡ, quay về tab Zalo).

## Tình trạng

- Code đã merge `dev_3` qua [#860](https://github.com/aligoinc/akaAgent/pull/860) ngày 30/11, chưa build Desktop.
- V694 **đã apply akachat 17:19:02 VN 30/11** theo yêu cầu ("run v"; sổ `20261130101902`, md5 sổ = file `8c37f4e6…`, không apply lại;
  nạp 235 email / 12 tổ chức: 178 `not_found`, 57 `no_domain`; [biên nhận](../migrations/snapshots/email-v691-v694/apply-receipt.json)).
  Bảng đã ghi email sai ngay (mọi bản app), nhưng chỉ bản Desktop mới mới bỏ qua khi gửi.
- Gỡ: `migrations/rollback_v694_email_suppressions.sql` (danh sách mất theo).
- Web chưa có màn này (email chỉ chạy trên Desktop).
