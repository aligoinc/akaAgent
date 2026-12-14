# V771 đo tìm kiếm trong hộp thư Page trên V767 (đã gỡ)

V771 quan sát các chiến dịch hiện có, không tạo lượt gửi thử. V771 xây trên [V767](ENGINE_V2_FACEBOOK_PAGE_INBOX_V767.md), chưa bật [V768](ENGINE_V2_FACEBOOK_PAGE_INBOX_SEARCH_V768.md) (V768 áp dụng sau khi gỡ V771, đã gỡ 14:27:38 cùng ngày). Chỉ sửa mã khối 2885 và checksum của bước 20. Không đổi workflow 327, XPath, RPC, chính sách, hạn mức, cách báo lỗi hoặc lịch sử.

## Trạng thái trên akachat

**Đã dừng đo sớm và gỡ về V767 lúc 13:12:22.520 ngày 12/12/2026, giờ Việt Nam.** [Biên nhận gỡ](../migrations/snapshots/engine-facebook-v771/rollback-receipt.json) xác nhận khối 2885 khớp từng byte với V767 và bước 20 cùng MD5 `bf38ca1e679545d7d8c54108634a4c99`. Đã thử gỡ trong giao dịch kết thúc ROLLBACK trước khi gỡ thật. Đã xóa dòng sổ V771, không xóa dữ liệu đã ghi, không bật V768. Không áp lại V771. Các lượt đã nạp khối trước khi gỡ có thể hoàn tất với phiên bản cũ.

[Biên nhận bật đo](../migrations/snapshots/engine-facebook-v771/apply-receipt.json) ghi mốc bắt đầu **13:01:39.597 ngày 12/12/2026** và hạn dự kiến sau 48 giờ. Thực tế đã dừng sau khoảng 11 phút. Sổ `20261212060138`, MD5 khối 2885 và bước 20 `592562cdbf8959e620266f931d62bc26`. Trước khi áp dụng đã chạy thử cùng cơ chế ghi sổ trong giao dịch kết thúc ROLLBACK, xác nhận V767 và sổ không đổi. Sau khi áp dụng đã so lại toàn bộ mã và checksum, xác nhận các XPath, workflow, chính sách 140/356 và khối 2679 không đổi. Không phát hành Desktop trong lượt này.

## Cách đo khi V771 còn hoạt động

- [Bộ sinh](../scripts/build-v771-sql.cjs) dựa trên V767 đã đối chiếu từng byte với khối production. [Migration](../migrations/migration_v771_facebook_page_inbox_observe_48h.sql) chèn mốc bắt đầu tính bằng mili giây theo đồng hồ DB. Kiểm tra MD5 mẫu khi chuẩn hóa duy nhất mốc đó. MD5 khối đã chèn mốc phải khớp bước 20.
- Mỗi lượt đọc kết quả vào thời điểm V767 đọc, mặc định sau 4 giây. Khối giữ nguyên kết quả khớp đầu tiên, kể cả khi trùng tên. Số đo được lấy ngay trong lần đọc trước khi bấm, không điều khiển lựa chọn. Vẫn kiểm tra tiêu đề trong 15 giây sau khi dọn ô tìm. Rủi ro hai người cùng tên của V767 còn nguyên.
- Khi V767 đã quyết định không tìm được khách, chỉ đọc thêm ở giây 6, 8, 10 tính từ lúc nhập xong. Bỏ qua mốc đã qua hoặc ngoài cửa sổ. Ghi thời gian thực đo. Mặc định tăng khoảng 6 giây cho một lượt FB23, chưa tính thời gian lệnh trình duyệt và chụp. Không bấm kết quả muộn, không thử gửi lại. Hủy lượt thì ngừng đo. Lỗi đo không thay đổi kết quả V767.
- Chỉ gọi `captureInboxSearchMiss` trước khi xóa ô tìm trên Desktop có [hàm chụp](../src/main/services/campaignScheduler.ts). Giữ [hạn mức](../src/main/engineAdapters/facebook/errorScreenshots.ts) và lưu JPEG, DOM tại máy, không tự tải lên. Máy cũ vẫn ghi số đo nhưng có thể không có ảnh. Không thêm `ok:false`, không giữ trang để cố chụp trên bản cũ.
- Khi hết 48 giờ, không khởi động lượt đo hoặc chụp mới. Lệnh đã chạy có thể trả về muộn. Desktop dùng đồng hồ đơn điệu neo vào giờ máy, nên máy lệch giờ có thể khác biên DB. Báo cáo chỉ tính các dòng kết quả trong cửa sổ theo giờ DB. Không thêm truy vấn đồng hồ, kết nối, tiến trình hay lịch chạy. Mã khối vẫn chứa nhánh đo đã hết hạn cho đến khi gỡ.
- FB23 giữ chính sách 140 và 356. `target_permanent` hoàn thành dòng dữ liệu và bỏ qua chuỗi lỗi. Năm FB23 liên tiếp không làm tăng bộ đếm. Không thêm ngưỡng hoặc sửa điều kiện dừng khác.

## Đọc kết quả

Chạy [báo cáo chỉ đọc](../scripts/engine-v2-facebook/v771-observe-report.sql) trên akachat. Báo cáo nối từng dòng kết quả chưa xóa của chiến dịch Inbox Page với bước `send_message` bằng mã lần chạy, kiểm tra đúng khối 2885. Do V771 đã gỡ sớm, khi xem lại phải đặt mốc bắt đầu từ biên nhận bật đo và thay cả hai biểu thức cộng 48 giờ bằng thời điểm gỡ `timestamptz '2026-12-12 13:12:22.520+07'` để không tính các kết quả sau khi gỡ. Đếm lượt theo trạng thái, không phải số khách riêng biệt.

- `auto_run_steps.output.searchObservation` chỉ gồm số đếm, thời gian tương đối, cờ và phân loại cố định. Không lưu thêm tên, UID, nội dung tin hay HTML. Không dùng `searchCheck.state` vốn thay đổi câu báo khách. Dòng không có mã lần chạy, khối chưa cập nhật, lỗi ném ngoại lệ hoặc thiếu đầu ra có thể không đo được. Phân biệt `total`, `observed` và `measured`.
- `first` ghi số ô tìm và vùng kết quả trước/sau kiểm tra hiển thị, số phần tử, số tên khớp, thẻ lồng, điều kiện tải, thông báo trống và tình trạng ô tìm. `shadow` mô phỏng điều kiện V768 **ở một lần đọc**. `exact` đếm phần tử, không chứng minh số người. `ambiguous_first` trên nhóm thành công chưa chứng minh V768 sẽ từ chối sau 10 giây. `selection_differs` là lúc kết quả V767 chọn khác phần tử khớp hiển thị duy nhất.
- `late` dành cho FB23. `matched_later` chỉ cho biết tên phù hợp xuất hiện muộn ít nhất một lần. Chưa chứng minh xác minh đúng người hay gửi thành công. `has_capture_helper` là khả năng của Desktop. `evidence_ids` chỉ đếm mã tệp đã ghi, không bảo đảm còn đủ hai tệp.
- [Bản gỡ](../migrations/rollback_v771_facebook_page_inbox_observe_48h.sql) chỉ thực thi nếu khối và bước vẫn đúng phiên bản đã đo, trả nguyên V767 và xóa đúng dòng sổ của V771. Không tự bật V768 khi gỡ. Không áp dụng lại để gia hạn.

## Kiểm tra việc ghi nhận trên production

Đến 13:02:50 giờ Việt Nam ngày 12/12, 5 trong 9 lượt thành công kể từ mốc bắt đầu đã có số đo. Ba lượt có một vùng kết quả và một tên khớp. Một lượt có 2 vùng, 2 phần tử khớp. Một lượt có 36 vùng, 36 phần tử hiện, chỉ 1 tên khớp. Cả 5 đều có một ô tìm kiếm hiện và chưa có hàm chụp. Đây là số đo trước khi V767 bấm, không có ảnh hoặc DOM gốc trong biên nhận.

Đến 13:03:41 đã có một lượt FB23 với đủ 4 lần đọc sau 4.040, 6.009, 8.006 và 10.007 ms. Tất cả đều hiện kết quả khác tên, không có phần tử khớp và Desktop chưa có hàm chụp. Không suy rộng nguyên nhân từ lượt này.

Không được giả định chỉ có đúng một vùng `_7znk` khi tìm được khách. Điều kiện duy nhất của V768 phân loại cả hai trường hợp nhiều vùng trên thành `unreadable` ở lần đầu. Khi đọc báo cáo cần xem `multiple_roots_one_exact` và `multiple_exact` riêng vì `ambiguous_first` chỉ đếm trường hợp đã qua điều kiện duy nhất. Tương tự `exact_later` cho biết có phần tử khớp muộn, còn `matched_later` đòi đủ điều kiện V768 ở lần đọc đó. Chưa thể suy ra kết quả sau 10 giây cho các lượt V767 đã chọn được khách.

## Kiểm thử cục bộ

Dùng Chrome và PostgreSQL riêng theo cấu hình bộ kiểm thử Facebook.

```bash
node scripts/build-v771-sql.cjs --check
node scripts/engine-v2-facebook/v771-sql-smoke.cjs
node scripts/engine-v2-facebook/v771-observe-smoke.cjs
FB_DESKTOP_ONLY=V771 node scripts/engine-v2-facebook/desktop-fb-smoke.cjs
```

[Kiểm thử SQL](../scripts/engine-v2-facebook/v771-sql-smoke.cjs) chạy cả chiều áp dụng và gỡ, chặn nguồn sai, thay đổi checksum và chạy lặp. [Chromium ngoại tuyến](../scripts/engine-v2-facebook/v771-observe-smoke.cjs) đối chiếu 27 tình huống với V767, gồm trùng tên, thẻ lồng, sai ô tìm, khớp muộn, thiếu hàm chụp và biên hạn. [Bộ lập lịch Desktop](../scripts/engine-v2-facebook/desktop-fb-smoke.cjs) kiểm tra hai chiến dịch mô phỏng, mỗi chiến dịch 6 FB23 liên tiếp, cùng kết quả và bộ đếm bằng 0.

Ngày 12/12/2026, kiểm thử SQL, 27 ca Chromium, 149 nhóm Facebook Desktop và 346 phép kiểm tra hồi quy V767 đạt. Trang, JPEG và DOM trong bộ Desktop là mô phỏng. Hai cấu hình TypeScript đạt, build cục bộ 20,44 giây, có cảnh báo Vite về mô-đun nhập tĩnh và động. Không phát hành bộ cài.
