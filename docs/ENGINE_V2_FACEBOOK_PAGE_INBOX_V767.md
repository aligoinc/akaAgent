# Xác minh người nhận khi nhắn tin từ hộp thư Page

Ngày 12/12/2026. Đã kiểm thử và build tại máy phát triển. Chưa áp dụng V767 lên akachat, chưa phát hành Desktop. Không chạy lại khách cũ hay gửi thử tới người thật.

## Nguyên nhân cần phân biệt

Trong sáu lượt bị gắn nhãn “Không tồn tại”, hai lượt không có kết quả khớp tên trong lúc tìm kiếm (FB23). Bốn lượt đã tìm được kết quả nhưng tiêu đề hội thoại còn là `Messenger User` (FB24). Không có ảnh tại thời điểm sáu lượt này. Hai cặp ảnh và DOM của hai lượt SYS99 khác cùng chiến dịch cho thấy hồ sơ phía phải có tên, còn tiêu đề trống và khung giữa đang tải. Chưa đủ bằng chứng để quy mọi FB24 cho việc tải chậm.

## Điều kiện cho phép gửi

[Khối 2885](../scripts/build-v767-sql.cjs) dùng cho `facebook_page_to_message` trên engine v2. Chỉ sau khi xóa ô tìm kiếm thành công mới tính hạn 15 giây bằng đồng hồ đơn điệu trong sandbox. Thời gian tìm kiếm, chụp ảnh và gửi nằm ngoài hạn này.

- Lần đầu đợi `facebookStepMs + 4000` ms, lần hai cách lần đầu `facebookStepMs + 1000` ms. Mặc định tương ứng giây 5 và 7. Sau đó, nếu cần, đọc khoảng mỗi giây trong thời gian còn lại. Không đọc dồn hay đặt lại hạn.
- Đọc tên hiển thị theo `FbPageInboxHeaderName` và kiểm tra chỉ báo tải còn hiển thị (`role=progressbar` hoặc `aria-busy=true`) trong `BizInboxDetailSectionWrapper` cùng lần đọc. Vòng tải ở danh sách và tên ở hồ sơ bên phải không dùng để quyết định gửi.
- Chỉ tiếp tục khi tên khớp theo phép so sánh cũ và khung giữa đã hết tải. Các nhãn chung `Messenger User`, `Facebook User` và `Người dùng Facebook` không xác minh được danh tính. Sau ít nhất hai lần đọc, nếu hết tải và tên khác thì dừng ngay.
- Khi hết hạn, hủy hoặc nhận kết quả muộn, không nhập, đính kèm hay gửi. Lệnh trình duyệt đang chạy có thể trả về sau hạn. Giữ bảo vệ hủy, quyền xử lý và dọn trang. Không chọn lại hội thoại hoặc tự gửi lại. Hai người trùng tên vẫn là giới hạn của việc so tên.

## Câu báo trên Desktop

| Dấu hiệu | Nhãn | Chi tiết |
| --- | --- | --- |
| Không có kết quả tìm kiếm khớp tên | Không tìm thấy | Không tìm thấy tên khách trong hộp thư Page (FB23) |
| Tiêu đề còn là nhãn chung | Chưa xác minh | Tiêu đề hội thoại chưa hiện tên khách (FB24) |
| Hết tải, tên khác | Chưa xác minh | Tên hội thoại không khớp với tên khách (FB24) |
| Còn chỉ báo tải khi hết hạn | Chưa xác minh hoặc Lỗi xác minh | Hội thoại chưa tải xong sau 15 giây (FB24 hoặc SYS99 theo kết quả bước) |
| Đã đọc nhưng không có tên, hết hạn | Lỗi xác minh | Chưa đọc được tên khách sau 15 giây (SYS99) |

[Quy tắc hiển thị](../src/shared/pageInboxResult.ts) chỉ cụ thể hóa mẫu mặc định của thao tác `fb_message_page_inbox_customer`. Thiếu bằng chứng chi tiết thì FB24 chỉ báo “Chưa xác minh được người nhận trên Page”. SYS99 dùng chung cho nhiều lỗi nên chỉ nhận đúng thông báo của bước xác minh. Tôn trọng mẫu riêng và mã khác do chính sách trả về.

Tiến trình, bảng kết quả, dòng gộp và dữ liệu Excel dùng chung quy tắc. Dòng gộp lấy `data.errorMessage` là câu cố định được ghi cho lượt mới. Lịch sử cũ có thể thiếu trường này. Giữ nguyên khóa lọc, thống kê, hạn mức và trạng thái giao tin. FB23 và FB24 vẫn thuộc giá trị `không tồn tại` trong DB. Bộ lọc và báo cáo hiển thị nhóm “Không tìm thấy / chưa xác minh”. Không sửa dữ liệu lịch sử.

## Chẩn đoán

- `headerCheck` gồm `elapsedMs`, `reads`, `state`, `loading` và `recovered`. Phục hồi nghĩa là đã xác minh thành công sau lần đọc thứ hai. Không thêm tên hay nội dung tin vào phần này.
- [Desktop](../src/main/services/campaignScheduler.ts) lưu thêm JPEG và DOM cho FB24 ngay sau bước gửi. Giữ dạng trả về `wrong_conversation` để tránh kích hoạt thêm ảnh PNG của workflow. Giữ nguyên luồng chụp khi bước ném lỗi và không thêm ảnh FB23.
- Dùng [hạn mức hiện hành](../src/main/engineAdapters/facebook/errorScreenshots.ts) 3 lần mỗi lượt, 5 lần mỗi giờ cho cùng chiến dịch và mã lỗi. Bằng chứng ở máy theo giới hạn 14 ngày hoặc 1 GB. Không tải lên tự động. Thiếu ảnh hoặc DOM không đổi kết quả nghiệp vụ.

## Nguồn và đưa vào sử dụng

Đọc đối chiếu akachat ngày 12/12/2026. Block 2885 trùng từng byte với phiên bản V690 sau khi [gỡ V709](ENGINE_V2_FACEBOOK_PAGE_INBOX_SEARCH_CHECK_V709.md). Bước 20 có `commit_level=1`. Giữ workflow 327, selector mở hội thoại [V730](../migrations/migration_v730_facebook_page_inbox_conversation_xpath.sql) và block 2679.

| Đối tượng | MD5 |
| --- | --- |
| Khối 2885 và bước 20 trước V767 | `060031f3fb3c622b00db614169865a56` |
| Khối 2885 và bước 20 sau V767 | `abef30ab7b4099874c835953f4606fd3` |
| Khối 2679 | `86217720edd3c1c04495c7c061d26bea` |

[Migration](../migrations/migration_v767_facebook_page_inbox_recipient.sql) cập nhật khối, mã kiểm tra bước và câu FB23/FB24 trong `auto_error` cùng hai chính sách đang hoạt động nguồn `v559_fb_draft`. Không thay dấu hiệu bắt mã, RPC, quyền, kết nối hoặc schema. [Bản gỡ](../migrations/rollback_v767_facebook_page_inbox_recipient.sql) kiểm tra phiên bản trước khi khôi phục trong cùng giao dịch. Nếu nguồn hoặc mẫu câu khác bản đã đọc thì dừng đối chiếu.

Khuyến nghị cập nhật Desktop trước để các lượt FB24 có bằng chứng trên máy. Máy cũ dùng được kết quả khối mới nhưng thiếu phần hiển thị theo từng dấu hiệu. Trước khi áp dụng rộng, kiểm tra khung giữa cả khi đang tải và khi đã sẵn sàng trên Page thử được phép. Theo dõi riêng FB23, FB24, SYS99 do xác minh, tỷ lệ phục hồi sau lần đọc thứ hai và thời gian chờ. Dừng triển khai khi có gửi nhầm, gửi trùng hoặc sai cách tính lượt.

## Kiểm chứng tại máy phát triển

- `node scripts/build-v767-sql.cjs --check` kiểm tra hai tệp SQL trùng bản sinh.
- `node scripts/engine-v2-facebook/v767-smoke.cjs` chạy PostgreSQL 17 riêng trên bảng mô phỏng, từ chối nguồn lệch, thử giao dịch kết thúc bằng ROLLBACK, áp dụng, gỡ và chặn chạy lặp. Chromium chạy nguyên mã khối với 20 tình huống, cả hai nhánh XPath V730, đồng hồ giả và hộp thư giả.
- `FB_DESKTOP_ONLY=V767 node scripts/engine-v2-facebook/desktop-fb-smoke.cjs` chạy bộ lập lịch Desktop với trang và khối mô phỏng, PostgreSQL cục bộ. Kiểm tra kết quả, tiến trình, ảnh và DOM, cả khi chụp thất bại. Trang giả không có hàm chụp PNG cũ. Ảnh JPEG và DOM được kiểm tra riêng.
- Bộ Desktop Facebook đầy đủ đạt 136 nhóm. Đã chạy lại riêng 3 nhóm V767 với câu báo cuối cùng cho tiêu đề chưa hiện tên.
- `node scripts/engine-v2-facebook/screenshots-smoke.cjs` và `node scripts/engine-v2-facebook/v709-smoke.cjs` kiểm tra giới hạn ảnh và hồi quy tìm kiếm.
- `node scripts/campaign-result-actions-service-smoke.cjs` và `node scripts/run-campaign-result-actions-ui-smoke.cjs` kiểm tra dữ liệu gộp, bảng kết quả trên Electron và dữ liệu chuyển cho bộ xuất Excel. IPC giả, HTTP bị chặn. Không ghi tệp Excel thật.
- Hai lệnh `npx tsc --noEmit` với `tsconfig.node.json` và `tsconfig.web.json` cùng `npm run build` đều đạt.
