# Đo tìm kiếm trong hộp thư Page trong 48 giờ trên V767

V771 quan sát các chiến dịch hiện có, không tạo lượt gửi thử. V771 xây trên [V767](ENGINE_V2_FACEBOOK_PAGE_INBOX_V767.md), chưa bật [V768](ENGINE_V2_FACEBOOK_PAGE_INBOX_SEARCH_V768.md). Chỉ sửa mã khối 2885 và checksum của bước 20. Không đổi workflow 327, XPath, RPC, chính sách, hạn mức, cách báo lỗi hoặc lịch sử.

## Cách đo

- [Bộ sinh](../scripts/build-v771-sql.cjs) dựa trên V767 đã đối chiếu từng byte với khối production. [Migration](../migrations/migration_v771_facebook_page_inbox_observe_48h.sql) chèn mốc bắt đầu tính bằng mili giây theo đồng hồ DB. Kiểm tra MD5 mẫu khi chuẩn hóa duy nhất mốc đó. MD5 khối đã chèn mốc phải khớp bước 20.
- Mỗi lượt đọc kết quả vào thời điểm V767 đọc, mặc định sau 4 giây. Khối giữ nguyên kết quả khớp đầu tiên, kể cả khi trùng tên. Số đo được lấy ngay trong lần đọc trước khi bấm, không điều khiển lựa chọn. Vẫn kiểm tra tiêu đề trong 15 giây sau khi dọn ô tìm. Rủi ro hai người cùng tên của V767 còn nguyên.
- Khi V767 đã quyết định không tìm được khách, chỉ đọc thêm ở giây 6, 8, 10 tính từ lúc nhập xong. Bỏ qua mốc đã qua hoặc ngoài cửa sổ. Ghi thời gian thực đo. Mặc định tăng khoảng 6 giây cho một lượt FB23, chưa tính thời gian lệnh trình duyệt và chụp. Không bấm kết quả muộn, không thử gửi lại. Hủy lượt thì ngừng đo. Lỗi đo không thay đổi kết quả V767.
- Chỉ gọi `captureInboxSearchMiss` trước khi xóa ô tìm trên Desktop có [hàm chụp](../src/main/services/campaignScheduler.ts). Giữ [hạn mức](../src/main/engineAdapters/facebook/errorScreenshots.ts) và lưu JPEG, DOM tại máy, không tự tải lên. Máy cũ vẫn ghi số đo nhưng có thể không có ảnh. Không thêm `ok:false`, không giữ trang để cố chụp trên bản cũ.
- Khi hết 48 giờ, không khởi động lượt đo hoặc chụp mới. Lệnh đã chạy có thể trả về muộn. Desktop dùng đồng hồ đơn điệu neo vào giờ máy, nên máy lệch giờ có thể khác biên DB. Báo cáo chỉ tính các dòng kết quả trong cửa sổ theo giờ DB. Không thêm truy vấn đồng hồ, kết nối, tiến trình hay lịch chạy. Mã khối vẫn chứa nhánh đo đã hết hạn cho đến khi gỡ.
- FB23 giữ chính sách 140 và 356. `target_permanent` hoàn thành dòng dữ liệu và bỏ qua chuỗi lỗi. Năm FB23 liên tiếp không làm tăng bộ đếm. Không thêm ngưỡng hoặc sửa điều kiện dừng khác.

## Đọc kết quả

Chạy [báo cáo chỉ đọc](../scripts/engine-v2-facebook/v771-observe-report.sql) trên akachat. Báo cáo nối từng dòng kết quả chưa xóa của chiến dịch Inbox Page với bước `send_message` bằng mã lần chạy, kiểm tra đúng khối 2885. Nếu đã gỡ, nhập mốc bắt đầu từ biên nhận vào tham số đầu. Đếm lượt theo trạng thái, không phải số khách riêng biệt.

- `auto_run_steps.output.searchObservation` chỉ gồm số đếm, thời gian tương đối, cờ và phân loại cố định. Không lưu thêm tên, UID, nội dung tin hay HTML. Không dùng `searchCheck.state` vốn thay đổi câu báo khách. Dòng không có mã lần chạy, khối chưa cập nhật, lỗi ném ngoại lệ hoặc thiếu đầu ra có thể không đo được. Phân biệt `total`, `observed` và `measured`.
- `first` ghi số ô tìm và vùng kết quả trước/sau kiểm tra hiển thị, số phần tử, số tên khớp, thẻ lồng, điều kiện tải, thông báo trống và tình trạng ô tìm. `shadow` mô phỏng điều kiện V768 **ở một lần đọc**. `exact` đếm phần tử, không chứng minh số người. `ambiguous_first` trên nhóm thành công chưa chứng minh V768 sẽ từ chối sau 10 giây. `selection_differs` là lúc kết quả V767 chọn khác phần tử khớp hiển thị duy nhất.
- `late` dành cho FB23. `matched_later` chỉ cho biết tên phù hợp xuất hiện muộn ít nhất một lần. Chưa chứng minh xác minh đúng người hay gửi thành công. `has_capture_helper` là khả năng của Desktop. `evidence_ids` chỉ đếm mã tệp đã ghi, không bảo đảm còn đủ hai tệp.
- [Bản gỡ](../migrations/rollback_v771_facebook_page_inbox_observe_48h.sql) chỉ thực thi nếu khối và bước vẫn đúng phiên bản đã đo, trả nguyên V767 và xóa đúng dòng sổ của V771. Không tự bật V768 khi gỡ. Không áp dụng lại để gia hạn.

## Kiểm thử cục bộ

Dùng Chrome và PostgreSQL riêng theo cấu hình bộ kiểm thử Facebook.

```bash
node scripts/build-v771-sql.cjs --check
node scripts/engine-v2-facebook/v771-sql-smoke.cjs
node scripts/engine-v2-facebook/v771-observe-smoke.cjs
FB_DESKTOP_ONLY=V771 node scripts/engine-v2-facebook/desktop-fb-smoke.cjs
```

[Kiểm thử SQL](../scripts/engine-v2-facebook/v771-sql-smoke.cjs) chạy cả chiều áp dụng và gỡ, chặn nguồn sai, thay đổi checksum và chạy lặp. [Chromium ngoại tuyến](../scripts/engine-v2-facebook/v771-observe-smoke.cjs) đối chiếu 27 tình huống với V767, gồm trùng tên, thẻ lồng, sai ô tìm, khớp muộn, thiếu hàm chụp và biên hạn. [Bộ lập lịch Desktop](../scripts/engine-v2-facebook/desktop-fb-smoke.cjs) kiểm tra hai chiến dịch mô phỏng, mỗi chiến dịch 6 FB23 liên tiếp, cùng kết quả và bộ đếm bằng 0.
