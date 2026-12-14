# V777: mọi lượt hộp thư Page không gửi được đều có ảnh cho khách xem

Tình trạng: **đã apply akachat 23:29:17 VN 12/12/2026** theo yêu cầu ("Apply V777"; sổ `20261212162906`, md5 sổ = file, không apply lại; chạy thử
trong giao dịch huỷ trước; [biên nhận](../migrations/snapshots/engine-facebook-v777/apply-receipt.json)). Chỉ dữ liệu (khối 2885 + md5 đã duyệt của bước 20), không đổi mã lỗi,
chính sách, dấu hiệu lỗi, không DDL, không nạp lại schema. Không cần build app.

## Vì sao

Anh hỏi 12/12: trừ gửi được ra, mọi kết quả khác đã có ảnh để khách bấm xem nguyên nhân chưa. Chưa:

- App chụp ảnh cho khách (dòng "📸 Ảnh chụp màn hình trạng thái trình duyệt" có nút "Xem" ở tab Lịch sử chạy) chỉ khi khối báo lỗi hoặc trả
  `ok:false` (node `send_message` của workflow 327 đặt `screenshotCaptureOn: failure`).
- FB26 / FB47 / FB46 / FB60 / lỗi chung: khối ném lỗi nên lượt nào cũng có ảnh.
- FB23 (không tìm thấy khách) và FB24 (không mở được đúng cuộc trò chuyện): khối trả kết quả bình thường; ảnh chỉ có ở lượt lấy mẫu để điều tra
  (1/3 theo mã data, tên từ 3 chữ 1/10), hết hạn 00:00 VN 15/12. 00:00–23:11 VN 12/12: FB23 1.089 lượt, chỉ ~11 lượt có ảnh.
- FB61 (trùng tên, V776) không bao giờ có ảnh.

Anh chốt "Chụp mọi lỗi".

## Sửa gì (khối 2885, bộ cũ 2679 không đổi)

- FB23, FB24, FB61 luôn trả `ok:false` (bỏ lấy mẫu theo mã data, hạn, bản Desktop). `ok:false` không đổi mã, trạng thái, dòng lịch sử, chuỗi lỗi,
  tiến trình (đã kiểm ở V772, kiểm lại ở đây).
- Ảnh phải thấy đúng chỗ khách cần xem:
  - FB23: giữ ô tìm kiếm còn chữ đã tìm (ảnh thấy "Không tìm thấy kết quả"). Lượt sau tự xoá ô này trước khi tìm.
  - FB61: giữ ô tìm kiếm, ảnh thấy các cuộc trò chuyện trùng tên.
  - FB24 dừng ở bước xác minh tên: gõ lại tên và bấm lại kết quả tìm kiếm như lượt mẫu V775 (ảnh thấy danh sách đã lọc + khung chat đang mở).
    FB24 do khung chat đổi lúc đang gửi: chỉ thêm `ok:false`, chụp trang đang hiện.
- Lượt gửi được, lượt khối ném lỗi, upload / gửi thất bại không đổi.

Ảnh lỗi kèm DOM để điều tra (gửi về khi xin) vẫn theo giới hạn cũ: 3 ảnh mỗi lượt, 5 ảnh mỗi mã mỗi chiến dịch mỗi giờ. Ảnh cho khách không giới
hạn; app tự xoá sau 14 ngày hoặc khi tổng ảnh vượt 1 GB. Thêm khoảng 1.250 ảnh mỗi ngày trên toàn hệ thống (theo số 12/12), mỗi ảnh thêm một dòng
"📸" ở Lịch sử chạy và một dòng `auto_campaign_run_events`. FB24 lâu hơn khoảng 9 giây mỗi lượt (gõ lại tên).

## Kiểm trên máy

- `CHROMIUM_PATH=<Chrome> LC_ALL=C node scripts/engine-v2-facebook/v777-smoke.cjs`:
  - PostgreSQL 17: từ chối nguồn lệch / chạy lặp, chạy thử ROLLBACK, áp dụng, gỡ về đúng từng byte, áp dụng lại.
  - Hộp thư giả: 90 ca V773 như V776 (29 gửi được và 12 lỗi khối y hệt từng bước; 49 không gửi được chỉ thêm `ok:false`, ô tìm kiếm / gõ lại tên
    như trên); 10 ca riêng (FB23 ngoài mẫu, tên 3 chữ, sau hạn, Desktop tự chụp; FB61 hai ca; FB24 ba ca; gửi được); 5 bản cố tình làm hỏng đều
    bị bắt.
- `FB_DESKTOP_ONLY=V77 node scripts/engine-v2-facebook/desktop-fb-smoke.cjs` (bộ lập lịch Desktop thật): FB61 kèm `ok:false` ra mã, trạng thái,
  lịch sử, chuỗi, lượt y như không có, có ảnh cho khách (3/3 lượt) và ảnh lỗi kèm DOM; FB23 / FB24 kèm `ok:false` như kiểm ở V772.

## Chưa làm

- Ảnh chỉ nằm trên máy đã chạy chiến dịch; Web / iOS / máy khác không xem được. Nút "Xem" nằm cạnh dòng "📸" ở Lịch sử chạy, không gắn vào dòng
  kết quả của khách.
- Lượt lỗi mạng lúc lấy câu nội dung (NET01, data về hàng đợi) không có ảnh (không phải kết quả thất bại).
- Dòng tiêu đề khung xem ảnh lấy câu thô của khối: FB23 "Nhắn tin thất bại đến "<tên>": Không tìm thấy khách hàng trong inbox page", FB24
  "... Không tìm thấy đúng khách hàng trong inbox page" (khác câu đã duyệt ở dòng kết quả). Câu thô này cũng là chữ dấu hiệu lỗi dùng để ra mã
  FB23 / FB24 nên không đổi trong khối được; muốn dòng tiêu đề theo câu đã duyệt thì sửa app (khung xem ảnh lấy câu của mã như lượt khối báo lỗi).

## Áp dụng / gỡ

| | md5 |
|---|---|
| Khối 2885 trước (V776) | `e43d2545c61d468f104ba5a1c5cb3a53` |
| Khối 2885 sau | `0f83af6ee4520a7012111c25ca70f26d` |
| `migration_v777_facebook_page_inbox_always_capture.sql` | `76789dc919c2f8324121b911063ea256` |
| `rollback_v777_facebook_page_inbox_always_capture.sql` | `4d331e8a84161a1833a2f840bc247db6` |

Sinh bằng `node scripts/build-v777-sql.cjs` (`--check` so tệp). Sửa khối 2885 về sau thì dựng từ `require('./build-v777-sql.cjs').NEW_CODE`.
