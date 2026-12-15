# V797: hộp thư Page, ô tìm kiếm không hiện gì thì tải lại hộp thư; vẫn không hiện thì FB62 (khách về hàng đợi)

15/12/2026. Anh bảo "Làm V796" sau ca chiến dịch 77118, rồi chốt qua hộp chọn: câu cho khách "Hộp thư Page trên máy không tìm được khách" (anh bỏ
đuôi "nên chưa gửi được"), câu bước tiếp theo dùng lại câu B (câu ghi chú khi tạm dừng 77118), 4 khách liền thì tạm dừng chiến dịch.
Số V796 đã có phiên "Xử lý người cùng tên gửi tin khách hàng" giữ (cùng sửa khối 2885, xem "Cùng sửa khối 2885") nên bản này là V797.
**Đã apply akachat 16:22:03 VN 15/12/2026** theo yêu cầu ("apply rồi mở lại mấy data bị miss của khách đó rồi cho chiến dịch chạy lại thử"; sổ `20261215092203`, md5 sổ = tệp `202a3ef1…`, không apply lại; [biên nhận](../migrations/snapshots/engine-facebook-v797/apply-receipt.json)). 501 khách 77118 bị đóng nhầm FB23 đã về "chờ xử lý" lúc 16:22:36, 77118 chạy lại lúc 16:22:47. Chưa mở PR. Chỉ dữ liệu: đổi code khối 2885 `[engine] fb_send_page_inbox_message`, md5 đã duyệt của bước 20, thêm mã FB62 + một dòng
chính sách, thêm FB62 vào `engine.error_watch.knownCodes`. Không đổi app (Desktop đọc khối từ DB mỗi lượt).

- Migration: [migration_v797_facebook_page_inbox_search_reload.sql](../migrations/migration_v797_facebook_page_inbox_search_reload.sql),
  bản gỡ `rollback_v797_…`, sinh bằng `node scripts/build-v797-sql.cjs` (`--check` so với tệp), dựng trên V795 đang chạy.
- md5 khối 2885 / bước 20: `6d8d4815…` (V795) → `e8614bb1674ffece15dc8355acdd72f0`. Khối bộ cũ 2679 không đổi.
- Sửa khối này về sau thì dựng từ `require('./build-v797-sql.cjs').NEW_CODE` (hoặc bản của phiên cùng tên nếu apply sau, xem dưới).

## Vấn đề (chiến dịch 77118)

Nhân viên 2928, tài khoản 15089, máy Windows 11.9.0. Gửi được 26 khách tới 09:51 VN 15/12, từ đó mọi khách ra FB23 "Không tìm thấy tên khách trong
hộp thư Page" (khoảng 83 khách mỗi giờ). Ảnh + DOM yêu cầu chẩn đoán 122: ô tìm kiếm có đúng tên khách nhưng danh sách kết quả không mở
(`aria-expanded="false"`, không có mục "Mọi người", không có câu "Không tìm thấy kết quả"), bên trái vẫn là danh sách chưa lọc. Bước mở hộp thư
mất 1 ms ở mọi lượt, tức trang chạy ngầm không được tải lại: khối dùng mãi một trang đã hỏng ô tìm kiếm. Ảnh lỗi máy này 638×438 (máy khác
1280×693), chưa rõ có liên quan.

Chỉ chiến dịch này trong 3 ngày (các chiến dịch khác tối đa 3 lượt "danh sách không mở"). FB23 đóng khách "Không tồn tại", không cộng chuỗi lỗi
nên chiến dịch không tự dừng: 493 khách bị đóng nhầm. Anh cho tạm dừng 77118 lúc 15:54:23 VN kèm câu B; 493 khách để nguyên, anh quyết sau.

## Bản sửa

Sau lần tìm lại của V772, nếu ô tìm kiếm vẫn không có kết quả nào (`count` 0), Facebook không báo "Không tìm thấy kết quả" và không phải ca trùng
tên, khối:
1. Tải lại hộp thư đúng Page (`https://business.facebook.com/latest/inbox/all?asset_id=<Page>`; trang hộp thư theo biến chiến dịch nếu có),
   chờ, chuẩn bị ô tìm kiếm, gõ lại (tên rút gọn chữ đầu + chữ cuối nếu lần tìm lại của V772 dùng tên rút gọn), đọc tối đa 3 lần cách 2 giây.
2. Tìm ra đúng người: đi tiếp như cũ (chọn dòng, xác minh tên khung chat, gửi). `searchReload.result = 'found'`.
3. Facebook trả lời (có kết quả khác tên, báo không có kết quả, hoặc trùng tên): như V795 (FB23). `searchReload.result = 'answered'`.
4. Vẫn không hiện gì: trả `actionResult` mã FB62 `err_fb_page_inbox_search_not_responding`, `operationState: 'not_committed'`, `ok: false`,
   giữ chữ trong ô tìm kiếm cho ảnh (lượt sau tự xoá), không bấm, không gõ tin. `searchReload.result = 'stuck'`.
5. Lỗi mạng khi tải lại (`ERR_… (-N)`) ném lên như cũ để luật lỗi mạng (NET01) xử lý; huỷ (thoát app, tạm dừng) thoát ngay.

Chỉ tải lại khi Facebook im lặng, không tải lại khi Facebook đã trả lời. Mỗi lượt tải lại tối đa một lần.

## FB62 và chính sách (anh duyệt câu)

- Mã nội bộ `err_fb_page_inbox_search_not_responding`, mã công khai FB62, lớp `transient`.
- Câu: "Hộp thư Page trên máy không tìm được khách". Bước tiếp theo (nối vào ghi chú khi dừng): "Vui lòng mở tab Trình duyệt của tài khoản, vào hộp
  thư Page và thử tìm tên một khách; tìm được thì tắt hẳn app, mở lại rồi bấm Tiếp tục."
- Chính sách (`fb_message_page_inbox_customer`, mọi pha): khách về hàng đợi hẹn 30 phút (`requeue_after`), không ghi dòng lịch sử (`suppress`),
  không tính lượt, cộng chuỗi lỗi, 4 khách liền thì tạm dừng chiến dịch, chạy tiếp khách sau không nghỉ, không khoá thao tác.
- Ghi chú chiến dịch khi dừng: "Dừng sau 4 data lỗi/thất bại liên tiếp (ngưỡng 4): Hộp thư Page trên máy không tìm được khách (FB62). Vui lòng mở
  tab Trình duyệt…". Dòng tiến trình mỗi khách: "⚠️ Nhắn tin khách inbox page "…": Hộp thư Page trên máy không tìm được khách (FB62)".
- Ảnh cho khách (nút "Xem" ở Lịch sử chạy): khung xem ảnh lấy mã từ `actionResult.errorCode`, nên ghi "Hộp thư Page trên máy không tìm được khách
  (FB62)" mà không cần sửa app.

Khách gửi được xen giữa thì chuỗi về 0, chiến dịch chạy tiếp, khách FB62 thử lại sau 30 phút (một lượt engine không nhận lại data đã trả về trong
cùng lượt, V501).

## Cùng sửa khối 2885

Phiên Claude "Xử lý người cùng tên gửi tin khách hàng" (worktree `page-inbox-same-name`, chưa commit) đang
viết V796 `migration_v796_facebook_page_inbox_same_name`, cũng dựng trên V795 (md5 V796 lúc kiểm `8acc8ea1…`). Chỗ V797 chèn code có đúng một lần
trong cả V795 lẫn V796 và áp được lên V796 (đã thử: biên dịch được). Bản nào apply sau thì phải dựng lại trên `NEW_CODE` của bản apply trước
(chốt md5 đầu migration sẽ dừng nếu quên). Hai nhánh cùng sửa `v773-smoke.cjs` và `desktop-fb-smoke.cjs`: gộp thì giữ cả hai phần.

## Kiểm

- `CHROMIUM_PATH=<Chrome> LC_ALL=C node scripts/engine-v2-facebook/v797-smoke.cjs` (`V797_ONLY=sql|chromium`), 35 kiểm đạt:
  - PostgreSQL 17 dựng như production (V556–V559, V563, V575, V591, mã + chính sách V774 / V776, khối 2885 bản V795, dòng dấu hiệu và
    `engine.error_watch` production): preflight từ chối 5 kiểu nguồn lệch; chạy thử ROLLBACK không để lại gì; sau apply chỉ thêm quyết định của FB62,
    mọi quyết định cũ giữ nguyên; FB62 đúng chính sách; tín hiệu khối ra FB62; apply lần hai bị từ chối; bản gỡ trả khối / bước / `engine.error_watch`
    về đúng, tắt FB62 và chính sách, xoá dòng sổ.
  - Chromium, hộp thư giả của bài kiểm V773 (thêm `loads[i].search`: kiểu ô tìm kiếm theo từng lần tải trang): 90 ca V773 + 5 ca V779 / V795 y như
    V795 trừ 9 ca ô tìm kiếm không hiện gì (V797 tải lại hộp thư); 15 ca mới (kẹt rồi tải lại thì gửi được, tên đệm, kết quả hiện chậm, tên 2 chữ,
    vẫn kẹt ra FB62 có chụp ảnh và giữ ô tìm kiếm, tải lại xong Facebook báo không có / chỉ người khác ra FB23, Facebook trả lời ngay thì không tải lại,
    lỗi mạng, huỷ); 10 bản làm hỏng đều bị bắt.
- `FB_DESKTOP_ONLY=V797 CHAT_REPO=<akaAgentChatApi> LC_ALL=C node scripts/engine-v2-facebook/desktop-fb-smoke.cjs`: bộ lập lịch Desktop thật + DB thử:
  4 khách FB62 liền → 4 khách "chờ xử lý" hẹn 30 phút, 0 dòng lịch sử, 0 lượt tính, chiến dịch tạm dừng đúng câu ghi chú; 1 FB62 xen giữa khách gửi
  được thì không dừng.
- Chạy lại phần Chromium của `v773-smoke.cjs`, `v779-smoke.cjs`, `v795-smoke.cjs` sau khi sửa hộp thư giả: đạt.
- Chạy thử nguyên migration trên production trong giao dịch tự huỷ 15/12/2026: qua mọi chốt, khối ra `e8614bb1…`, FB62 đúng câu và chính sách;
  đọc lại sau đó khối vẫn là V795, không có FB62.

## Áp dụng, gỡ, theo dõi

Chỉ dữ liệu, không làm PostgREST nạp lại schema: áp dụng giờ nào cũng được. Có hiệu lực ngay với mọi bản app chạy engine. Gỡ: chạy bản gỡ (trả khối
về đúng V795, tắt FB62 và chính sách, bỏ FB62 khỏi `knownCodes`, xoá dòng sổ). Khách đã về hàng đợi vì FB62 vẫn "chờ xử lý", lượt sau chạy theo V795.

Theo dõi theo chiến dịch trước / sau giờ apply: `scripts/engine-v2-facebook/v797-report.sql` (chỉ đọc; FB62 đếm ở `auto_engine_outcomes` vì không có
dòng lịch sử; cột `tai_lai_*` là số lượt đã tải lại và kết quả). Từng lượt: `auto_run_steps` khối 2885 node `send_message`, `output->'searchReload'`.

## Chạy lại 77118 sau khi apply (15/12/2026)

16:22:47 VN chạy lại 77118 (501 khách đã về "chờ xử lý"). 4 lượt đầu (16:22:55–16:25): bước mở hộp thư tải trang mới (9,8 giây, trước đó 1 ms
vì dùng lại trang cũ), khối tải lại hộp thư thêm một lần (16 giây, đọc 3 lần) mà ô tìm kiếm vẫn không hiện gì, nên cả 4 ra FB62. Chiến dịch tự tạm
dừng đúng câu đã duyệt; 4 khách về "chờ xử lý" hẹn 30 phút, không dòng lịch sử, không tính lượt. Kết luận: lỗi không do trang hộp thư cũ, tải lại
không chữa được; ô tìm kiếm hỏng ở máy / tài khoản này. V797 chỉ giữ được khách không bị đóng nhầm. Ảnh 4 lượt còn trên máy khách
(mã ảnh trong biên nhận).


## Nguyên nhân thật (yêu cầu chẩn đoán 123, thử trên Page Flyby 15/12/2026)

Ảnh + DOM 4 lượt FB62 (yêu cầu 123): cửa sổ chạy ngầm của máy này chỉ 638×438 (app tạo 1920×1080; máy khác chụp ra 1280×693, tức 1920×1040 thu
nhỏ), ô tìm kiếm có tên khách, cột trái vẫn là khung "Kết nối với Instagram" và danh sách chưa lọc, không có mục "Mọi người". `aria-expanded="false"`
và không có `listbox` là bình thường: trên máy rộng kết quả hiện ngay trong cột trái (mục "Mọi người"), ô tìm kiếm vẫn `aria-expanded="false"`.

Dựng lại trên hộp thư Page thật bằng một khung con cùng trang (chỉ gõ tìm, không bấm gì trên tài khoản):
- 638×438 và 1280×438: gõ tên khách có thật thì không hiện gì, không "Mọi người", không "Không tìm thấy kết quả" (đúng như máy khách).
- 1280×693 và 638×693: hiện "Mọi người" và tìm ra khách.
- 638×438 mà ẩn khung "Kết nối với Instagram" (CSS `display: none`, tạm trên trang thử): hiện "Mọi người" và tìm ra khách.
- Thu nhỏ trang (`zoom`) không có tác dụng.

Tức là cửa sổ chạy ngầm quá thấp (bề cao, không phải bề rộng): khung Instagram chiếm hết chỗ của cột trái, danh sách kết quả không có chỗ để hiện.
Windows tự thu cửa sổ ẩn về cỡ vùng làm việc của màn hình (máy 1080p ra 1920×1040), nên máy màn hình nhỏ hoặc phóng to chữ nhiều thì cửa sổ thấp.
Tải lại trang không đổi cỡ cửa sổ nên V797 không chữa được.

## V798: đổi câu bước tiếp theo của FB62

Biết nguyên nhân rồi thì câu "tắt hẳn app, mở lại rồi bấm Tiếp tục" không còn đúng. Anh chốt 15/12/2026 qua hộp chọn câu mới, chỉ bảo khách xem:
"Vui lòng xem ảnh lỗi ở tab Lịch sử chạy và hộp thư Page trong tab Trình duyệt của tài khoản." Tiêu đề FB62, chính sách, khối không đổi.
[migration_v798_facebook_page_inbox_fb62_help.sql](../migrations/migration_v798_facebook_page_inbox_fb62_help.sql) (`node scripts/build-v798-sql.cjs`),
**đã apply akachat 16:52:23 VN 15/12/2026** (sổ `20261215095223`, không apply lại; [biên nhận](../migrations/snapshots/engine-facebook-v798/apply-receipt.json)).
Ghi chú đang hiện ở 77118 đổi theo lúc 16:52:26, chiến dịch vẫn tạm dừng. Kiểm `v798-smoke.cjs` (5) và ca V797 + V798 của `desktop-fb-smoke.cjs`.

