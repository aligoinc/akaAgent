# V774: hộp thư Page báo lỗi khi mở cuộc trò chuyện ra FB60

Tình trạng: **đã áp dụng akachat 22:31:09 VN 12/12/2026** theo yêu cầu ("apply đi"; sổ `20261212153057`, md5 sổ = tệp, không apply lại; element id 1860, mã FB60 id 261, chính sách id 734; [biên nhận](../migrations/snapshots/engine-facebook-v774/apply-receipt.json)). Chỉ dữ liệu (không DDL, không nạp lại schema PostgREST), không cần build Desktop.
Sinh bằng `node scripts/build-v774-sql.cjs`, dựng trên khối 2885 bản V773 (`require('./build-v773-sql.cjs').NEW_CODE`).
Sửa khối 2885 về sau thì dựng từ `require('./build-v774-sql.cjs').NEW_CODE`.

## Lỗi

Chiến dịch "Nhắn tin khách inbox Page" ghi FB46 "Không thấy ô nhập tin nhắn trong hộp thư Page" với nhãn "lỗi". FB46 cộng chuỗi lỗi:
8 khách liền là chiến dịch tạm dừng.

Ảnh + DOM của yêu cầu chẩn đoán 109 (5 lượt, tổ chức 299, app 11.8.0, 12/12/2026) đều giống nhau:

- Tiêu đề và cột phải vẫn hiện đúng khách.
- Khung hội thoại không có ô nhập tin. Ở chỗ đó Facebook ghi "Đã xảy ra lỗi. Đã xảy ra lỗi khi tải trải nghiệm của bạn. Vui lòng thử lại sau."

Lỗi lặp lại theo người. Hai khách hỏng y như vậy ở 5–6 chiến dịch khác nhau trong nhiều tuần, chưa lần nào gửi được.
Trong 7 ngày tới 12/12 có 29 lượt FB46, ở 5 tài khoản và 5 chiến dịch.

## Anh chốt 12/12/2026

- Làm mã riêng như FB26.
- Câu cho khách: "Facebook báo lỗi khi mở cuộc trò chuyện với người này" (FB60), không có câu bước tiếp theo.
- Không tải lại cuộc trò chuyện. Lỗi lặp lại theo người nên tải lại gần như không cứu được, mà mỗi lượt sẽ mất thêm khoảng 8 giây.

## Sửa gì

- **Element mới `FbPageInboxThreadLoadErrorNotice`** ở `auto_elements`. XPath này đòi cả hai điều sau, trong khung hội thoại `BizInboxDetailSectionWrapper`:
  - một tiêu đề `role=heading` đúng chữ "Đã xảy ra lỗi.";
  - ngay sau tiêu đề là câu bắt đầu bằng "Đã xảy ra lỗi khi tải trải nghiệm của bạn".

  Vì đòi đủ hai phần, tin nhắn của khách có cùng chữ không bị nhận nhầm. Facebook đổi khung thì XPath không khớp và lượt vẫn ra FB46 như cũ.
- **Khối 2885 (bản engine; bộ cũ 2679 không đổi).** Khi không thấy ô nhập tin, khối dò theo thứ tự: chữ FB47, chữ FB26, rồi chữ mới. Thấy chữ mới thì báo câu FB60, không thấy gì thì vẫn FB46.
- **Dấu hiệu "message" ở `facebook.error_signs`**, đặt ngay trước dấu hiệu FB46: đổi câu đó ra FB60.
- **Mã mới FB60** `err_fb_page_inbox_conversation_load_failed`, lớp `target_permanent` như FB26.
- **Chính sách hộp thư Page chép mọi cột hành vi của dòng FB26 (V591):** ghi "thất bại", đóng data, không tính lượt, không cộng chuỗi, chạy tiếp khách sau.
- **Thêm FB60 vào `engine.error_watch.knownCodes`** như FB26, để bộ kiểm lỗi không mở ca "mã chưa có kết luận".

## Lúc vừa áp dụng

Desktop nạp dấu hiệu lỗi lúc mở lượt (giữ 10 phút). Một lượt đã mở trước lúc áp dụng mà chạy khối mới thì câu FB60 chưa khớp dấu hiệu nào, nên ra SYS99.
Cách xử lý của SYS99 ở hộp thư Page giống FB46 (ghi "lỗi", không tính lượt). Bài kiểm Desktop có ca này.

## Kiểm trên máy

- `CHROMIUM_PATH=<Chrome> LC_ALL=C node scripts/engine-v2-facebook/v774-smoke.cjs`
  - SQL 7 nhóm trên PostgreSQL 17, DB như production: bootstrap, V556–V559, V563, V575, V591, khối 2885 bản V773, dấu hiệu và `engine.error_watch` đọc 12/12.
    - Chỉ có thêm quyết định của mã FB60. FB60 ở hộp thư Page ra y như FB26, trừ câu.
    - Bản gỡ trả mọi thứ về từng ký tự, kể cả `engine.error_watch`.
    - Không áp dụng lại được.
  - Chromium 11 nhóm:
    - Cả 90 ca của bài kiểm V773 vẫn đạt với khối V774.
    - Trên hộp thư giả có khung lỗi chép từ DOM thật: khối V773 ra FB46, khối V774 ra FB60.
    - Tin nhắn cùng chữ, FB26, FB47 và trường hợp không có chữ nào đều ra mã như cũ.
    - Cả 3 bản cố tình làm hỏng đều bị bắt.
  - DOM thật: chạy với `V774_REAL_DOMS=<thư mục .html ngoài repo>`. Element mới khớp đúng một chỗ ở cả 5 DOM, không ô nhập tin hay chữ FB26 / FB47 nào khớp; sửa chữ tiêu đề thì không khớp.
- `FB_DESKTOP_ONLY=V774 CHAT_REPO=… LC_ALL=C node scripts/engine-v2-facebook/desktop-fb-smoke.cjs`, chạy bộ lập lịch Desktop thật:
  - 9 khách liền FB60: chạy hết, đều "thất bại", không cộng chuỗi, không tính lượt, chiến dịch không dừng.
  - Trước V774, cùng trang ra FB46 và tạm dừng ở khách thứ 8.

## Áp dụng / gỡ

| | md5 |
|---|---|
| migration | `ea16cd3f1c1050c52e4855de03da451e` |
| bản gỡ | `7f4bdbe793b04056699f39a4aae2dcb0` |
| khối 2885 | `ebbb9b3f…` (V773) → `d8aae106be2ab1f2cddf924567fd773f` |
| `facebook.error_signs` | `ef02da44…` → `819aaddca8f24b6b4e7aab08f927f4ac` |

Bản gỡ:

- trả khối 2885, dòng danh mục bước 20 và dòng dấu hiệu về bản V773;
- tắt FB60 và dòng chính sách nguồn `v774` (không xoá, vì `auto_engine_outcomes` có thể đã giữ mã);
- bỏ FB60 khỏi `knownCodes`;
- xoá element mới.

## Mười một phút đầu sau khi áp dụng

Tới 22:42 VN có 53 lượt hộp thư Page: 47 lượt gửi được (88,7%, sau V773 là 88,5%), 4 lượt FB23 và 2 lượt FB26.
Không có lượt FB60, FB46 hay SYS99 nào. FB46 chỉ khoảng 4 lượt mỗi ngày nên phải đợi thêm mới thấy FB60 ngoài đời.
