# V702: chia sẻ bài nguồn vào nhóm, hộp chia sẻ tự đóng thì làm lại (câu 17235, 01/12/2026)

**Trạng thái:** viết ở nhánh `claude/fb-error-17235-share-picker-retry` theo yêu cầu (anh chốt "sau 3 giây rồi sau 10 giây"); 
merge `dev_3` qua [PR #871](https://github.com/aligoinc/akaAgent/pull/871) ngày 01/12 theo yêu cầu ("merge PR #871 đi"); **đã apply akachat 17:43:15 VN 01/12 theo yêu cầu ("PR rồi apply"; sổ `20261201104314`, không apply lại, md5 sổ = file `8bf8038d…`, chỉ dữ liệu; [biên nhận](../migrations/snapshots/engine-facebook-v702/apply-receipt.json)).**
Chỉ dữ liệu (một block engine), không cần build Desktop.

## Lỗi
Chiến dịch "Đăng bài vào group" bật "Đăng bài bằng cách chia sẻ bài viết" (workflow 321): bấm Chia sẻ → "Chia sẻ lên nhóm" rồi chờ ô tìm nhóm 10 giây không
thấy ⇒ FB44, data bị đóng, chuỗi lỗi cộng 1. 17/11–01/12: 111 / 439 lượt (307 24%, 1640 63% — bộ cũ, app 9.5.0 —, 1711 33%). Theo tài khoản (1902 58%, 4878
16%, 1907 9%), không theo bài nguồn, giờ, bản app, proxy, Page, ngôn ngữ; các lượt độc lập nhau. 64688 dừng 10:51 và 14:56 ngày 01/12 vì 4 lượt liền.

## Đã chứng minh / suy ra
- 9 ảnh + 9 DOM (yêu cầu 51, 01/12, 3 tài khoản, 6 bài thường + 3 Reel) và lượt 378699 (21/11): lúc bấm hộp chia sẻ đang mở (block chỉ bấm khi thấy đúng một nút
  trong `role=dialog`), hết 10 giây hộp không còn, app không chạm trang trong lúc đó. Nút Chia sẻ của bài còn đúng một nút.
- Facebook thật (tài khoản thử, chỉ mở hộp): bấm "Chia sẻ lên nhóm" thì Facebook gọi `CometGroupResharesDialogPushPageContentQuery`, có kết quả mới hiện ô tìm
  (0,5–0,9 giây). Làm chậm truy vấn: hộp vẫn mở. Cho truy vấn lỗi máy chủ: hộp tự đóng sau 0,5–0,9 giây, câu "Đã xảy ra lỗi. Việc này có thể là do lỗi kỹ thuật…"
  hiện ~3 giây; lỗi mạng: Facebook gọi lại rồi đóng sau 4,1 giây. Trạng thái cuối trùng ảnh khách.
- Suy ra, chưa thấy trên máy khách: truy vấn danh sách nhóm lỗi là nguyên nhân; vì sao riêng vài tài khoản hay gặp; bấm lại sau vài giây được bao nhiêu phần.

## Sửa (block 2920, bộ cũ 2835 không đổi)
Sau cú bấm "Chia sẻ lên nhóm" chờ tới 10 giây một trong hai: ô tìm nhóm hiện, hoặc hộp chia sẻ đã đóng.
- Hộp đóng (xác nhận lại sau 0,5 giây): nghỉ 3 giây, mở lại bài nguồn làm lại từ nút Chia sẻ; lần nữa thì nghỉ 10 giây; tối đa 3 lần. Mở lại bài (không bấm tiếp trên
  trang cũ) để chắc vẫn đúng bài nguồn, ví dụ Reel tự chuyển.
- Hộp vẫn mở mà không có ô tìm, hoặc cả 3 lần đều đóng: đúng câu lỗi chờ ô tìm như trước (cùng mã, cùng khoá ca của bộ kiểm lỗi).
- Nhận ra "đã đóng": hộp chia sẻ được đánh dấu lúc bấm (Facebook giữ nguyên phần tử khi sang hộp chọn nhóm) không còn, và không có hộp `aria-modal` nào mở thêm
  từ lúc bấm Chia sẻ. Hộp "Messenger" ở thanh đầu trang không có `aria-modal` nên không tính. Không chắc thì coi như còn mở (câu lỗi như cũ).
- Bước này trước bước Đăng, chưa gửi gì ⇒ không đăng trùng. Lượt chạy được không đổi (kết quả giống hệt, cùng thời gian).
- Kết quả bước có `pickerRetries: [{ closedMs, notice }]` khi phải làm lại mà cuối cùng qua được (`notice`: có câu "Đã xảy ra lỗi"). Lượt hỏng cả 3 lần không lưu
  được mảng này, xem thời gian ở vết thao tác (`signal.trace.ops`, vòng chờ gộp ô tìm / hộp đóng).

Cái giá: mỗi lần làm lại thêm ~10–18 giây, hỏng cả 3 lần thêm ~20 giây.

## Kiểm
- `CHROMIUM_PATH=<Chrome> CHAT_REPO=<akaAgentChatApi> LC_ALL=C node scripts/engine-v2-facebook/v702-smoke.cjs`: 22 ca trang giả (bản đang chạy hỏng đúng các ca hộp
  đóng) + 8 ca PG17 (preflight, chỉ đổi block 2920, vẫn FB44, không apply lại, bản gỡ).
- `node scripts/engine-v2-facebook/v702-electron-smoke.cjs`: 6 ca Electron thật (BlockExecutor + PageController + PageTrace, cửa sổ ẩn như app).
- 25 ca DOM của `scripts/facebook-native-group-share-dom-smoke.cjs` và 7 ca React đạt với code mới (bài gốc hỏng sẵn ở phần React từ #724 vì thiếu `monotonicNow`;
  chạy bằng bản chép tạm).
- Giả lập ngẫu nhiên `V702_FUZZ=600 V702_SEED=<n>` (so với mô hình độc lập và code đang chạy): 4 vòng × 600 ca sạch. Sửa sai cố ý 9 kiểu: 8 kiểu bài kiểm báo lỗi, 1 kiểu
  (nuốt mọi lỗi chờ) làm bài kiểm chạy mãi không xong.
- Bộ lập lịch Desktop thật + DB thử (bản chép tạm của `desktop-fb-smoke.cjs`, 6 ca): mở ngay, đóng 2 lần rồi được, đóng cả 3 lần, hộp mở mãi, không tìm thấy nhóm: lịch sử,
  kết quả engine, data, hạn mức, chuỗi lỗi, tiến trình giống hệt code đang chạy ở cùng kết cục; 5 data hỏng hết vẫn dừng sau data 4, 5 data đóng một lần rồi được thì chạy hết.
- Facebook thật 01/12 (tài khoản thử, chỉ mở hộp): nguyên đoạn code mới, cho truy vấn lỗi 2 lần rồi được ở bài thường (đóng 674 / 620 ms, đọc được câu báo lỗi, lần 3 mở),
  Reel lỗi 1 lần rồi tải chậm 6 giây (không hiểu nhầm là đóng). Chưa thử trên máy khách.

## Áp và đo
1. `migrations/migration_v702_engine_facebook_share_picker_retry.sql` (sinh bằng `node scripts/build-v702-sql.cjs`), chỉ dữ liệu. Gỡ: file `rollback_v702_…`.
2. Đo tổ chức 307 sau vài giờ: lượt hỏng theo tài khoản; bước `fb_select_native_share_group` của `auto_run_steps` có `output->'pickerRetries'` (lần thứ mấy được,
   `notice`). Bấm lại không có tác dụng thì gỡ. Data bị đóng khi hỏng cả 3 lần: chưa đổi, hỏi anh sau khi có số đo.
