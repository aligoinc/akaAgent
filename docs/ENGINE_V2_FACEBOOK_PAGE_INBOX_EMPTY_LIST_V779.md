# V779: hộp thư Page, danh sách hội thoại trống báo như không tìm thấy khách (FB23)

13/12/2026. Anh chốt "Làm đi" sau khi xem ảnh chẩn đoán yêu cầu 117 (chiến dịch 75212). **Đã apply akachat 10:28:02 VN 13/12/2026** theo yêu cầu ("Apply và mở PR"; sổ `20261213032802`, md5 sổ = file, không apply lại; [biên nhận](../migrations/snapshots/engine-facebook-v779/apply-receipt.json)). Chỉ dữ liệu: đổi code khối 2885
`[engine] fb_send_page_inbox_message` và md5 đã duyệt của bước 20. Không đổi mã lỗi, câu cho khách, chính sách hay app.

- Migration: [migration_v779_facebook_page_inbox_empty_list_not_found.sql](../migrations/migration_v779_facebook_page_inbox_empty_list_not_found.sql),
  bản gỡ `rollback_v779_…`, sinh bằng `node scripts/build-v779-sql.cjs` (`--check` so với tệp), dựng trên V777 đang chạy.
- md5 khối 2885 / bước 20: `0f83af6e…` (V777) → `b9306b92d1e9460b5d68b4b5ccdf73e5`. Khối bộ cũ 2679 không đổi.
- Sửa khối này về sau thì dựng từ `require('./build-v779-sql.cjs').NEW_CODE`.

## Vấn đề

Khối tìm tên khách trong ô tìm kiếm, bấm người đúng tên trong mục "Mọi người", rồi chọn dòng hội thoại của khách trong danh sách đã lọc.
Có khách tìm ra người nhưng bấm vào thì danh sách hội thoại trống: Page không còn cuộc trò chuyện nào mở được với người này.

- 5/5 ảnh + DOM của yêu cầu 117: ô tìm kiếm có tên khách, danh sách bên trái trống (chỉ còn thẻ "Kết nối với Instagram"), khung chat vẫn là
  khách trước, không nhập hay gửi gì.
- Tới V777 khối không dừng ở đây: đóng kết quả, xoá ô tìm kiếm, đọc tên khung chat (vẫn là khách trước) rồi báo FB24 "Không mở được đúng cuộc
  trò chuyện" (trạng thái "Thất bại").
- Từ V773 (có số đo `rowPick`) tới sáng 13/12: 19/19 lượt danh sách trống đều FB24, không lượt nào gửi được; khách của các lượt này chưa từng
  được gửi thành công trước đó.
- Thử trên Page thật (Flyby): chuyển cuộc trò chuyện sang "Xong" hay "Spam" thì tìm rồi bấm vẫn ra dòng, không dựng lại được danh sách trống.
  Chưa thử xoá cuộc trò chuyện (anh để sau). Vì sao danh sách trống chưa biết.

## Bản sửa

Sau bước chọn dòng (chờ tối đa 8 giây như cũ), không chọn được dòng nào, không có hai dòng trùng tên, và danh sách không có dòng nào
(`rowPick.rows === 0`): khối dừng ngay, trả đúng câu và lý do của lượt không tìm thấy khách hiện nay
(`error: 'Không tìm thấy khách hàng trong inbox page'`, `reason: 'not_found'`), thêm `emptyList: true` và `rowPick`, kèm `ok:false` để app chụp ảnh.
Giữ ô tìm kiếm còn tên khách để ảnh thấy tên cạnh danh sách trống (lượt sau tự xoá ô trước khi tìm, như FB23 / FB61 của V777).
Desktop 11.8.0 trở lên (có `captureInboxSearchMiss`) chụp thêm ảnh + DOM trước khi trả.

Danh sách có dòng mà không dòng nào đúng tên khách vẫn đi tiếp như V777 (FB24).

## Khách thấy gì

Như lượt không tìm thấy khách hiện nay: dòng lịch sử "Không tồn tại", câu "Không tìm thấy tên khách trong hộp thư Page (FB23)", có ảnh bấm "Xem".
Không tính lượt, không cộng chuỗi data lỗi, không dừng chiến dịch, data đóng (như FB24 sau V776; chỉ đổi trạng thái "Thất bại" → "Không tồn tại").

Giới hạn: nếu danh sách trống mà khung chat tình cờ đang đúng là khách này, V777 có thể đã gửi được, V779 thì không. Số đo production
không có lượt nào như vậy (19/19 không gửi được).

## Kiểm

- `CHROMIUM_PATH=<Chrome> LC_ALL=C node scripts/engine-v2-facebook/v779-smoke.cjs`: PostgreSQL 17 (nguyên văn migration / bản gỡ, từ chối nguồn
  lệch, áp lại); Chromium hộp thư giả của bài kiểm V773 (tuỳ chọn mới `emptyList`): 90 ca V773 y như V777 từng bước, danh sách trống ra FB23 giữ
  ô tìm kiếm, danh sách có dòng sai tên vẫn FB24, huỷ giữa chừng không gửi; 6 bản làm hỏng đều bị bắt.
- `FB_DESKTOP_ONLY=V779 LC_ALL=C node scripts/engine-v2-facebook/desktop-fb-smoke.cjs`: bộ lập lịch Desktop thật, 6 lượt danh sách trống ra
  kết quả y hệt 6 lượt không tìm thấy (FB23, "Không tồn tại", trạng thái 36, không tính lượt, không cộng chuỗi, mỗi lượt có ảnh cho khách).
- Chạy lại `v773-smoke.cjs`, `v777-smoke.cjs` (hộp thư giả có thêm tuỳ chọn, mặc định không đổi).
- Chạy thử trên production trong giao dịch tự huỷ 13/12/2026: khối và bước ra đúng md5 mới; đọc lại sau đó vẫn là V777.

## Áp dụng, gỡ, theo dõi

Chỉ dữ liệu (UPDATE `auto_blocks` + `auto_engine_block_steps`), không làm PostgREST nạp lại schema: áp dụng giờ nào cũng được.
Desktop đọc code khối từ DB mỗi lượt, có hiệu lực ngay với mọi bản app chạy engine.
Gỡ: chạy bản gỡ (trả khối về đúng V777 và xoá dòng sổ).

Theo dõi: lượt `send_message` của workflow hộp thư Page có `output->>'emptyList' = 'true'` trong `auto_run_steps` (đều phải là FB23, không gửi);
FB24 có `output->'rowPick'->>'rows' = '0'` phải về 0.
