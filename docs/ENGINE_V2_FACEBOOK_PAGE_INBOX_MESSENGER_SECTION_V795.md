# V795: hộp thư Page, bỏ dòng dưới mục bình luận khi chọn cuộc trò chuyện

15/12/2026. Anh chốt "Làm đi", rồi "Làm cả hai" (đổi cách lọc cho an toàn với giao diện tiếng Anh + thử trên Page thật), sau khi xem ảnh + DOM chẩn đoán yêu cầu 120 (máy nhân viên 318) và 121 (máy nhân viên 2651).
**Đã apply akachat 15:42:56 VN 15/12/2026** theo yêu cầu ("Apply và mở PR"; sổ `20261215084251`, md5 sổ = tệp `35728d17…`, không apply lại; [biên nhận](../migrations/snapshots/engine-facebook-v795/apply-receipt.json)). Chỉ dữ liệu: đổi code khối 2885 `[engine] fb_send_page_inbox_message` và md5 đã duyệt của bước 20. Không đổi mã lỗi, câu cho
khách, chính sách hay app.

- Migration: [migration_v795_facebook_page_inbox_messenger_section.sql](../migrations/migration_v795_facebook_page_inbox_messenger_section.sql),
  bản gỡ `rollback_v795_…`, sinh bằng `node scripts/build-v795-sql.cjs` (`--check` so với tệp), dựng trên V779 đang chạy.
- md5 khối 2885 / bước 20: `b9306b92…` (V779) → `6d8d4815553de21bb222ac009328b96e`. Khối bộ cũ 2679 không đổi.
- Sửa khối này về sau thì dựng từ `require('./build-v795-sql.cjs').NEW_CODE`.

## Vấn đề

Bấm người đúng tên trong mục "Mọi người" của ô tìm kiếm thì danh sách bên trái lọc lại và **chia mục**: "CUỘC TRÒ CHUYỆN TRÊN MESSENGER"
và "Bài viết & bình luận trên Facebook" (cuộc trò chuyện bình luận dưới bài của Page, kể cả bài quảng cáo). Tới V779 khối đếm mọi dòng.

Từ V777 (23:29 VN 12/12) tới 13:58 VN 15/12:
- **FB61 "trùng tên": 113 lượt** (75266: 74). 4/4 ảnh: không phải hai người. Cùng một người có đúng 1 dòng Messenger (có lịch sử tin nhắn) và
  1–3 dòng bình luận cùng tên, cùng ảnh đại diện. Khối thấy 2–4 dòng đúng tên nên không gửi.
- **FB24 tiêu đề khung chat ra chữ dài: 44/56 lượt FB24** (75266 khoảng 40, 76076 có 7). 6/6 ảnh: khách chỉ có cuộc trò chuyện bình luận, danh sách
  chỉ có mục "Bài viết & bình luận". Khối bấm dòng đó (V773: còn một dòng thì bấm), mở ra bài viết; ô nhập là "Bình luận dưới tên <Page>",
  tiêu đề khung là tiêu đề bài. So tên không khớp nên FB24, chưa gõ gì (nhờ vậy không đăng nhầm bình luận công khai).
- Thêm: khung giữa đang mở một bài viết thì đường dẫn tìm dòng (`FbPageInboxConversationResult`, phần `uiScrollableAreaContent`) khớp cả
  32–43 bình luận trong bài (`data-pagelet="BizP13NInboxFBPostDetailView"`). Lượt sau đếm `rows` 40–44, và có thể bấm vào tên người bình luận
  trùng tên khách (1/6 DOM thật).

Cấu trúc DOM thật: tiêu đề mục là phần tử có chữ đứng đầu khung cha của các dòng (dòng là `role="presentation"`); danh sách chưa lọc không có
tiêu đề mục (mỗi dòng nằm một mình trong khung cha). Dòng đã lọc không mang `data-maiba-contact-id`, nên chỉ phân biệt được theo mục.

## Bản sửa

Trong `pickConversationRow` (chạy trong trang):
1. Chỉ lấy dòng nằm trong `GenericBizInboxThreadListViewBody` (không có khung đó thì như cũ).
2. Mỗi dòng lấy tiêu đề mục là phần tử có chữ đầu tiên đứng trước nó trong khung cha (không tính phần tử chứa dòng).
   Bỏ dòng có tiêu đề mục chứa "bình luận", "comment", "instagram" hoặc "whatsapp" (không phân biệt hoa thường). Dòng không có tiêu đề mục
   (danh sách chưa lọc) và dòng dưới mục không nhận ra giữ như trước. Chỉ bỏ mục nhận ra chắc: nếu Facebook đổi chữ tiêu đề hay tài khoản dùng
   giao diện tiếng Anh, tệ nhất là như V779 (FB61 / FB24, không gửi), không bỏ hết dòng thành FB23 cho mọi khách. Bản đầu (chỉ giữ mục có chữ
   "messenger") đã đổi vì rủi ro đó.
3. Trả thêm `skipped` (dòng ở mục khác) và `outside` (khớp đường dẫn mà ngoài danh sách); khối ghi vào `rowPick.otherSection` / `rowPick.outsideList`.

Hệ quả:
- 1 dòng Messenger + dòng bình luận cùng tên: bấm dòng Messenger, xác minh tên khung chat như cũ, gửi.
- Từ 2 dòng Messenger trùng tên: vẫn FB61.
- Chỉ có dòng bình luận: không còn dòng nào, đi đường V779 (FB23 "Không tìm thấy tên khách trong hộp thư Page", "Không tồn tại", có ảnh, giữ ô tìm
  kiếm). Chờ đủ 8 giây như danh sách trống của V779.
- Danh sách chưa lọc: như V779 (trừ dòng ngoài danh sách không còn được đếm).

Bước so tên khung chat vẫn là chốt cuối trước khi gõ và gửi.

## Lưu ý trước khi apply

Nhân viên 318 chạy 6 chiến dịch trên 6 tài khoản cùng nhắn vào một Page, mã khách (`uid`) mỗi tài khoản một khác nên app không nhận ra cùng
người. 12/20 khách FB61 ngày 15/12 đã được chiến dịch khác của nhân viên này gửi thành công (so theo tên); ảnh cũng thấy cùng nội dung đã gửi
2–3 lần vào một cuộc trò chuyện. Sau V795, các khách này sẽ nhận thêm tin từ chiến dịch đang bị FB61.

## Kiểm

- `CHROMIUM_PATH=<Chrome> LC_ALL=C node scripts/engine-v2-facebook/v795-smoke.cjs`: PostgreSQL 17 (nguyên văn migration / bản gỡ, từ chối nguồn
  lệch, áp lại); Chromium hộp thư giả của bài kiểm V773 (tuỳ chọn mới `sections`, `postDetail`): 90 ca V773 + 5 ca V779 y như V779 từng bước;
  14 ca mới (1 Messenger + 1/3 bình luận gửi được, chỉ bình luận ra FB23 có chụp ảnh, 2 Messenger trùng tên vẫn FB61, bài viết ở khung giữa
  không bị đếm hay bấm, tiêu đề tiếng Anh "Chats" / "Posts and comments", tiêu đề viết hoa, Messenger + WhatsApp cùng tên gửi vào Messenger, chỉ
  WhatsApp ra FB23, mục lạ giữ như V779); 9 bản làm hỏng đều bị bắt.
- Chạy lại `v779-smoke.cjs` phần Chromium (hộp thư giả thêm tuỳ chọn, mặc định không đổi): đạt.
- Chạy `pickConversationRow` của V779 và V795 trên 22 DOM thật (yêu cầu 110, 117, 120, 121 và 5 DOM FB46; ngoài repo vì có tên khách):
  4 DOM FB61 → V795 bấm đúng 1 dòng Messenger; 6 DOM chỉ bình luận → V795 0 dòng (bỏ 1 dòng bình luận, 32–43 dòng ngoài danh sách);
  danh sách trống và danh sách chưa lọc như V779 (trừ 1 DOM có 42 dòng ngoài danh sách).
- Thử trên Page Flyby thật 15/12/2026 (tài khoản thử, chỉ đọc: chạy luật chọn dòng của V779 và V795 không bấm, sau 1 / 3 / 8 giây): tiêu đề mục hiện
  cùng lúc với dòng ngay giây đầu. Người có 1 cuộc trò chuyện Messenger + 1 bình luận: V779 2 dòng, V795 1 dòng (bỏ 1), chọn dòng dưới
  "CUỘC TRÒ CHUYỆN TRÊN MESSENGER". Người chỉ có bình luận: V779 1 dòng đúng tên (sẽ bấm, mở bài viết, ra FB24), V795 0 dòng (bỏ 1), đi đường
  FB23. Trên Flyby dòng bình luận dưới bài của Page lấy tiêu đề bài làm tên (không trùng tên khách), dòng bình luận dưới ảnh lấy tên người bình
  luận như ảnh của khách.
- Chạy thử trên production trong giao dịch tự huỷ 15/12/2026: khối và bước ra đúng md5 mới, khối gốc 2679 không đổi; đọc lại sau đó vẫn là V779.

## Áp dụng, gỡ, theo dõi

Chỉ dữ liệu (UPDATE `auto_blocks` + `auto_engine_block_steps`), không làm PostgREST nạp lại schema: áp dụng giờ nào cũng được.
Desktop đọc code khối từ DB mỗi lượt, có hiệu lực ngay với mọi bản app chạy engine. Gỡ: chạy bản gỡ (trả khối về đúng V779, xoá dòng sổ).

Theo dõi theo chiến dịch, trước / sau giờ apply: `scripts/engine-v2-facebook/v795-report.sql` (chỉ đọc). Từng lượt (`auto_run_steps` của khối 2885, `output->'rowPick'`):
- `otherSection > 0` mà gửi được: khách có dòng bình luận cùng tên trước đây ra FB61.
- `otherSection > 0` và `emptyList = true`: khách chỉ có bình luận, ra FB23.
- FB61 (`err_fb_page_inbox_duplicate_name`) và FB24 có tiêu đề chữ dài (`length(openedName)` > 100) phải giảm hẳn.
