# Xác minh người nhận khi nhắn tin từ hộp thư Page

Đã áp dụng V767 lên akachat lúc 11:25:31 giờ Việt Nam ngày 12/12/2026. [Biên nhận](../migrations/snapshots/engine-facebook-v767/apply-receipt.json) ghi phiên bản `20261212042530`. Không áp dụng lại. Desktop đã được kiểm thử và build cục bộ, chưa phát hành. Không chạy lại khách cũ hay gửi thử tới người thật.

## Nguyên nhân cần phân biệt

Trong sáu lượt bị gắn nhãn “Không tồn tại”, hai lượt không có kết quả khớp tên trong lúc tìm kiếm (FB23). Bốn lượt đã tìm được kết quả nhưng tiêu đề hội thoại còn là `Messenger User` (FB24). Không có ảnh tại thời điểm sáu lượt này. Hai cặp ảnh và DOM của hai lượt SYS99 khác cùng chiến dịch cho thấy hồ sơ phía phải có tên, còn tiêu đề trống và khung giữa đang tải. Chưa đủ bằng chứng để quy mọi FB24 cho việc tải chậm.

## Điều kiện cho phép gửi

[Khối 2885](../scripts/build-v767-sql.cjs) dùng cho `facebook_page_to_message` trên engine v2. Chỉ sau khi xóa ô tìm kiếm thành công mới tính hạn 15 giây bằng đồng hồ đơn điệu trong sandbox. Thời gian tìm kiếm, chụp ảnh và gửi nằm ngoài hạn này.

- Lần đầu đợi `facebookStepMs + 4000` ms, lần hai cách lần đầu `facebookStepMs + 1000` ms. Mặc định tương ứng giây 5 và 7. Sau đó, nếu cần, đọc khoảng mỗi giây trong thời gian còn lại. Không đọc dồn hay đặt lại hạn.
- Đọc tên hiển thị theo `FbPageInboxHeaderName` và kiểm tra chỉ báo tải còn hiển thị (`role=progressbar` hoặc `aria-busy=true`) trong `BizInboxDetailSectionWrapper` cùng lần đọc. Vòng tải ở danh sách và tên ở hồ sơ bên phải không dùng để quyết định gửi.
- Chỉ tiếp tục khi tên khớp theo phép so sánh cũ và khung giữa đã hết tải. Các nhãn chung `Messenger User`, `Facebook User` và `Người dùng Facebook` không xác minh được danh tính. Sau ít nhất hai lần đọc, nếu hết tải và tên khác thì dừng ngay.
- Khi hết hạn, hủy hoặc nhận kết quả muộn, không nhập, đính kèm hay gửi. Lệnh trình duyệt đang chạy có thể trả về sau hạn. Giữ bảo vệ hủy, quyền xử lý và dọn trang. Không chọn lại hội thoại hoặc tự gửi lại. Hai người trùng tên vẫn là giới hạn của việc so tên.
- Chỉ dùng chữ thực sự hiển thị của một tiêu đề duy nhất. Nếu cùng lúc có nhiều phần tử tên hiển thị thì tiếp tục chờ trong hạn. Sau xác minh, kiểm tra lại ngay tại thao tác nhập, sau khoảng nghỉ 500 ms trước khi xóa nội dung, trước khi dán, chọn ô thả ảnh và bấm gửi. Nếu hội thoại thay đổi thì dừng ngay, không mở lại hạn 15 giây. Có thể còn bản nháp nếu hội thoại thay đổi sau bước nhập.

## Câu báo trên Desktop

| Dấu hiệu | Nhãn | Chi tiết |
| --- | --- | --- |
| Không có kết quả tìm kiếm khớp tên | Không tìm thấy | Không tìm thấy tên khách trong hộp thư Page (FB23) |
| Tiêu đề còn là nhãn chung | Chưa xác minh | Tiêu đề hội thoại chưa hiện tên khách (FB24) |
| Hết tải, tên khác | Chưa xác minh | Tên hội thoại không khớp với tên khách (FB24) |
| Còn chỉ báo tải khi hết hạn | Chưa xác minh hoặc Lỗi xác minh | Hội thoại chưa tải xong sau 15 giây (FB24 hoặc SYS99 theo kết quả bước) |
| Đã đọc nhưng không có tên, hết hạn | Lỗi xác minh | Chưa đọc được tên khách sau 15 giây (SYS99) |
| Khung chat tải lại sau khi đã xác minh | Lỗi xác minh | Hội thoại đang tải lại trước khi gửi (SYS99) |
| Nhiều tên cùng hiển thị khi hết hạn | Lỗi xác minh | Hội thoại đang hiển thị nhiều tên (SYS99) |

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
| Khối 2885 và bước 20 sau V767 | `bf38ca1e679545d7d8c54108634a4c99` |
| Khối 2679 | `86217720edd3c1c04495c7c061d26bea` |

[Migration](../migrations/migration_v767_facebook_page_inbox_recipient.sql) cập nhật khối, mã kiểm tra bước và câu FB23/FB24 trong `auto_error` cùng hai chính sách đang hoạt động nguồn `v559_fb_draft`. Không thay dấu hiệu bắt mã, RPC, quyền, kết nối hoặc schema. [Bản gỡ](../migrations/rollback_v767_facebook_page_inbox_recipient.sql) kiểm tra phiên bản trước khi khôi phục trong cùng giao dịch. Nếu nguồn hoặc mẫu câu khác bản đã đọc thì dừng đối chiếu.

Đã chạy thử toàn bộ giao dịch gồm cả bước ghi sổ trên akachat và xác nhận dữ liệu đã kiểm tra trở về trạng thái ban đầu sau `ROLLBACK`. Sau khi áp dụng chính thức, truy vấn độc lập xác nhận sổ có đúng một dòng V767 với MD5 trùng tệp SQL. Mã khối 2885 khớp từng byte với bản sinh tại máy. Bước 20 khớp MD5 mới. Hai chính sách 356 và 357 tăng từ phiên bản 1 lên 2. Khối 2679, workflow 327 và XPath của hai phần tử 1556, 1559 giữ nguyên.

Khi nạp khối mới, Desktop hiện hành có thể chờ xác minh tối đa 15 giây. Hai mẫu mặc định trên akachat đã đổi thành “Không tìm thấy tên khách trong hộp thư Page” (FB23) và “Chưa xác minh được người nhận trên Page” (FB24). Máy dùng Desktop cũ vẫn có thể hiển thị trạng thái “Không tồn tại”. Nhãn mới, chi tiết theo từng dấu hiệu và việc lưu JPEG cùng DOM cho FB24 cần bản Desktop có thay đổi từ [PR #987](https://github.com/aligoinc/akaAgent/pull/987).

Khi kiểm thử trên Page được phép, kiểm tra khung giữa cả khi đang tải và khi đã sẵn sàng. Theo dõi riêng FB23, FB24, SYS99 do xác minh, tỷ lệ phục hồi sau lần đọc thứ hai và thời gian chờ. Dừng triển khai khi có gửi nhầm, gửi trùng hoặc sai cách tính lượt.

## Kiểm chứng tại máy phát triển

- `node scripts/build-v767-sql.cjs --check` kiểm tra hai tệp SQL trùng bản sinh.
- `node scripts/engine-v2-facebook/v767-smoke.cjs` chạy PostgreSQL 17 riêng trên bảng mô phỏng, từ chối nguồn lệch, thử giao dịch kết thúc bằng ROLLBACK, áp dụng, gỡ và chặn chạy lặp. Chromium chạy nguyên mã khối với 20 tình huống, cả hai nhánh XPath V730, đồng hồ giả và hộp thư giả.
- `FB_DESKTOP_ONLY=V767 node scripts/engine-v2-facebook/desktop-fb-smoke.cjs` chạy bộ lập lịch Desktop với trang và khối mô phỏng, PostgreSQL cục bộ. Kiểm tra kết quả, tiến trình, ảnh và DOM, cả khi chụp thất bại. Trang giả không có hàm chụp PNG cũ. Ảnh JPEG và DOM được kiểm tra riêng.
- Bộ Desktop Facebook đầy đủ đạt 136 nhóm trước vòng lấy mẫu. Sau cải tiến, 4 nhóm V767 đều đạt, gồm hai thông báo mới.
- `node scripts/engine-v2-facebook/screenshots-smoke.cjs` và `node scripts/engine-v2-facebook/v709-smoke.cjs` kiểm tra giới hạn ảnh và hồi quy tìm kiếm.
- `node scripts/campaign-result-actions-service-smoke.cjs` và `node scripts/run-campaign-result-actions-ui-smoke.cjs` kiểm tra dữ liệu gộp, bảng kết quả trên Electron và dữ liệu chuyển cho bộ xuất Excel. IPC giả, HTTP bị chặn. Không ghi tệp Excel thật.
- Hai lệnh `npx tsc --noEmit` với `tsconfig.node.json` và `tsconfig.web.json` cùng `npm run build` đều đạt.

## Lấy mẫu và kiểm lại ngày 12/12/2026

Chốt 69 lượt của chiến dịch báo lỗi từ 08:56 đến trước 11:11:11 giờ Việt Nam. Có 11 FB23, 19 FB24, 2 SYS99 và 37 lượt thành công. [Mẫu đã ẩn danh](../scripts/fixtures/page-inbox-v767-anonymous.json) giữ dạng tên đã thay chữ và các trường kết quả cần đối chiếu. Số thứ tự trong mẫu chỉ dùng cho kiểm thử. Không lưu UID, tên thật, nội dung tin nhắn, ảnh hoặc DOM gốc trong Git.

Sáu lượt lỗi trong ảnh và hai lượt SYS99 được kiểm lại ở mọi vòng. Hai DOM đã được phép đọc đều có tiêu đề rỗng nằm ngoài vùng nội dung, một phần tử `span` trong vùng nội dung cùng mang `role=progressbar` và `aria-busy=true`. Bên ngoài có lần lượt 3 và 1 chỉ báo tải. Bài thử dựng lại cấu trúc này, không chạy mã từ DOM khách.

[Bài kiểm tra](../scripts/engine-v2-facebook/v767-replay.cjs) đối chiếu thông báo lịch sử, chạy khối trước và sau thay đổi trên Chromium ngoại tuyến. Tín hiệu tìm kiếm và tên tiêu đề của các lượt thiếu DOM được mô phỏng từ kết quả đã lưu. Thời gian tải, sự kiện đổi hội thoại, hủy và thao tác đính kèm là biến thể giả lập. Không thể suy ra tỷ lệ phục hồi trên Facebook thật từ các trường hợp này.

| Vòng | Mã sinh mẫu | Lượt mới ngoài 8 lượt cố định | Kiểm tra cộng dồn trong lần chạy | Sai lệch |
| --- | --- | ---: | ---: | ---: |
| 1 | `5729ed9962f416a2` | 10 | 77 | 9 |
| Kiểm lại sau sửa | Cùng mã vòng 1 | 0 | 77 | 0 |
| 2 | `026e85ee4cd84258` | 10 | 130 | 0 |
| 3 | `cdfbae3046936635` | 10 | 183 | 0 |
| 4 | `e21f98da856cf705` | 10 | 236 | 0 |
| 5 | `8dfef8a7e725d0f1` | 10 | 289 | 0 |
| 6 | `c75cf942f8babf53` | 11 | 346 | 0 |

Vòng đầu trên bản `abef30ab7b4099874c835953f4606fd3` có 9 biến thể mà khối vẫn bấm gửi. Các biến thể gồm đổi hội thoại khi chuẩn bị nội dung, khi dán, trước khi gửi, trước và sau đính kèm, tải lại khung giữa, hủy khi chuẩn bị, hai tiêu đề đồng thời và tên ẩn. Đây là lỗi tái hiện trên mô phỏng. Không có bằng chứng giao sai người trong lịch sử.

Mỗi vòng bốc tiếp theo từng nhóm kết quả, không hoàn lại, rồi chạy lại toàn bộ lô trước. Năm vòng sau sửa liên tiếp không có sai lệch. Lần cuối gồm 207 kiểm tra theo 69 lượt lịch sử và 139 biến thể. Không cộng số kiểm tra của các vòng với nhau.

Chạy lại đúng sáu lô với lệnh sau. Có thể truyền ít mã hơn rồi thêm `--draw` để bốc tiếp trong phần còn lại của tập mẫu.

```bash
node scripts/engine-v2-facebook/v767-replay.cjs 5729ed9962f416a2 026e85ee4cd84258 cdfbae3046936635 e21f98da856cf705 8dfef8a7e725d0f1 c75cf942f8babf53
```
