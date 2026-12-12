# FB23 khi tìm khách trong hộp thư Page

**Đã gỡ khỏi akachat lúc 14:27:38 giờ Việt Nam ngày 12/12/2026. Không áp dụng lại bản này.** [Biên nhận gỡ](../migrations/snapshots/engine-facebook-v768/rollback-receipt.json): khối 2885 và bước 20 về V767 (`bf38ca1e679545d7d8c54108634a4c99`), dòng sổ V768 đã xóa.

- Áp dụng từ 13:15:29 tới 14:27:38 ([biên nhận](../migrations/snapshots/engine-facebook-v768/apply-receipt.json)). Trong thời gian đó tỉ lệ gửi được giảm từ khoảng 82% xuống 37%.
- Nguyên nhân: V768 đòi đúng một vùng `_7znk` đang hiện, trong khi mỗi kết quả tìm kiếm là một vùng `_7znk` riêng (71/71 lượt đo của V771 có số vùng bằng số kết quả). Tìm ra từ hai người trở lên là ra FB23 và đóng khách.
- 404 khách của 11 chiến dịch bị đóng nhầm, đã trả về "chờ xử lý" lúc 14:33:38.
- Bài kiểm không bắt được vì trang giả chỉ có một vùng `_7znk`. Trang giả của [V772](../scripts/engine-v2-facebook/v772-smoke.cjs) có một vùng cho mỗi kết quả.
- Câu báo chi tiết và hàm chụp ảnh trong Desktop (PR #989) vẫn nằm trong `dev_3`, chưa phát hành. Không có khối nào đang gọi tới.

Phần dưới là mô tả lúc áp dụng, giữ để tra cứu.

**Giới hạn đã xác nhận trước khi áp dụng.** [V771](ENGINE_V2_FACEBOOK_PAGE_INBOX_OBSERVE_V771.md) đã ghi nhận nhiều vùng `_7znk` đang hiện trên Page thật, có trường hợp chỉ một tên khớp. Khối V768 phân loại nhiều vùng là `unreadable` ở lần đọc đó. Nếu tình trạng này kéo dài đến hết hạn, lượt sẽ ra FB23. Mã này không tăng chuỗi lỗi. V771 đã gỡ trước khi áp V768.

## Phạm vi

FB23 phát sinh khi tìm theo tên, trước khi chọn hội thoại. Kết quả trống tại một thời điểm không đủ để kết luận khách không tồn tại. [V709](ENGINE_V2_FACEBOOK_PAGE_INBOX_SEARCH_CHECK_V709.md) đã gỡ ngày 04/12. Không bật lại V709 trên nền V767.

[Khối 2885](../scripts/build-v768-sql.cjs) dành tối đa 10 giây sau khi nhập tên để tìm kết quả. Lần đầu đọc sau `facebookStepMs + 3000` ms, mặc định 4 giây, tối đa 9,5 giây để còn thời gian đọc. Các lần sau cách nhau khoảng 1 giây, lần cuối dự kiến ở giây 9,95. Không nhận kết quả về sau hạn. Lệnh DOM đã bắt đầu có thể trả về muộn. Thời gian chụp bằng chứng, dọn ô tìm, mở hội thoại và xác minh tiêu đề theo V767 nằm ngoài hạn tìm kiếm.

- Chỉ xét các kết quả hiển thị của `FbPageInboxSearchResult` (1555) trong một vùng `_7znk` thuộc cùng tài liệu với ô tìm kiếm. Bỏ qua phần tử ẩn, trong suốt hoặc bị ẩn bởi phần tử cha. Chỉ xét chỉ báo tải và câu báo trống trong vùng đó. Nếu Facebook đổi cấu trúc hoặc hiển thị thông báo ở ngoài vùng này, có thể chỉ báo chưa đọc được.
- Giữ cách so tên cũ sau khi xử lý emoji, hoa thường và khoảng trắng. Không chọn tên gần giống, tên chứa một phần, tên chung hoặc nhiều kết quả cùng khớp. Đọc lại chính ô tìm và danh sách ngay trong lệnh bấm. Chỉ bấm một lần. Tên duy nhất hiển thị vẫn chưa đủ để phân biệt mọi trường hợp trùng tên ngoài danh sách.
- Ô tìm tạm ẩn thì chờ trong hạn. Nội dung ô đã đổi thì dừng. Không gửi lại và không mở lại hạn nếu danh sách thay đổi lúc chọn. Sau khi mở hội thoại vẫn phải xác minh tiêu đề trong hạn 15 giây của V767, kể cả các kiểm tra lại trước khi nhập, đính kèm và gửi.
- Kết quả bước có `searchCheck` gồm `state`, `count`, `visible`, `exact`, `reads`, `elapsedMs` và `foundAtMs`. Số đếm mô tả lần quan sát cuối, thời gian tính bằng mili giây. Không ghi tên, UID, văn bản kết quả hoặc nội dung chat vào đối tượng này. `foundAtMs` chỉ có giá trị khi đã chọn thành công trong hạn. Khối không có bằng chứng tên phù hợp trả `reason=not_found` như cũ. Giữ mã FB23, trạng thái DB, cách đếm, chính sách và lịch sử.

## Thông báo và bằng chứng

[Quy tắc Desktop](../src/shared/pageInboxResult.ts) dùng câu cố định cho tiến trình, chi tiết, bảng gộp và Excel. Tôn trọng câu riêng của chính sách. Không suy diễn nguyên nhân từ dòng cũ thiếu trạng thái tìm kiếm.

| Trạng thái | Thông báo mặc định của FB23 |
| --- | --- |
| `empty` | Không tìm thấy khách trong hộp thư Page |
| `loading` | Facebook tải kết quả quá chậm |
| `different` | Không có kết quả khớp tên khách |
| `unreadable` | Chưa đọc được kết quả tìm kiếm |
| `ambiguous` | Có nhiều khách trùng tên trong hộp thư Page |
| `generic` | Tên hiển thị quá chung để xác minh khách |

Chỉ dùng `empty` khi có thông báo không tìm thấy trong vùng kết quả. Danh sách trống không có thông báo là `unreadable`. Tên chung gồm “Người dùng Facebook”, “Facebook User” và “Messenger User”.

[Desktop](../src/main/services/campaignScheduler.ts) cung cấp `helpers.captureInboxSearchMiss` cho bước nhắn khách inbox. Khối gọi trước khi dọn ô tìm. JPEG và DOM nén dùng chung mã trong `signal.screenshotId`, lưu tại máy theo [hạn mức hiện hành](../src/main/engineAdapters/facebook/errorScreenshots.ts) tối đa 3 lần mỗi lượt và 5 lần mỗi giờ cho cùng chiến dịch và mã lỗi. Dọn theo hạn 14 ngày hoặc 1 GB. Không tự tải lên. Không phát sinh ảnh PNG của nhánh `ok:false`. Hết suất, thiếu tệp hoặc phiên bản cũ không có hàm chụp vẫn giữ kết quả FB23.

## Nguồn và cách đưa vào sử dụng

Trước khi áp dụng đã đọc khối trên akachat và so sánh từng byte với bản sinh [V767](ENGINE_V2_FACEBOOK_PAGE_INBOX_V767.md). Khối 2885 và bước 20 cùng MD5 `bf38ca1e679545d7d8c54108634a4c99`. Workflow 327 dùng node `send_message`, không ghi đè mã. Khối 2679 có MD5 `86217720edd3c1c04495c7c061d26bea`. XPath kết quả 1555 có MD5 `692f3e443db0a332e34620b9de1abf23`.

[Migration](../migrations/migration_v768_facebook_page_inbox_search.sql) và [bản gỡ](../migrations/rollback_v768_facebook_page_inbox_search.sql) chỉ thay dữ liệu khối 2885 và mã duyệt bước 20. MD5 mới `c5d65586024ea13cc9b5dc9751f618b6`. Dừng nếu nguồn lệch. Không thay workflow, XPath, RPC, quyền, kết nối hoặc chính sách. Không yêu cầu nạp lại schema. Phần tìm kiếm cần nạp khối mới. Ảnh và câu báo chi tiết cần cả khối và Desktop mới. Không gửi tin thử cho khách. Đã chạy thử trong giao dịch kết thúc ROLLBACK. Sau khi áp dụng, nội dung khối trên akachat trùng từng byte với mã do bộ sinh V768 tạo ra, bước 20 cùng checksum.

## Mẫu cũ và kiểm thử lặp

[Mẫu đã ẩn danh](../scripts/fixtures/page-inbox-fb23-v768.json) chỉ chứa số. Mỗi hàng là một lượt, không suy ra số người khác nhau.

- `dec12` gồm 55 lượt FB23 đầu tiên sau khi áp V767, đến 11:41:47 ngày 12/12 giờ Việt Nam. Cả 55 đều ghi `not_found` và `not_delivered`. Ba số lần lượt là cờ tên chung, độ dài tên và thời gian bước. Không có ảnh hay số kết quả tại thời điểm lỗi. Mô phỏng bằng danh sách trống chưa xác định nguyên nhân.
- `dec03_04` gồm 477 lượt có `searchCheck` từ 09:50:45 ngày 03/12 đến trước 09:43 ngày 04/12. Sau ba số trên là thời gian chờ rồi hai nhóm số đếm tại giây 4 và 6. Mỗi nhóm gồm tổng số, số đang hiện, khớp, chứa tên, khớp lỏng và số chỉ báo tải toàn trang. Không dùng chỉ báo toàn trang để kết luận danh sách đang tải.
- Có 450 lượt trống cả hai lần, 14 lượt có tên khác, 6 lượt chỉ chứa tên, 3 lượt khớp lỏng và 4 lượt khớp đúng ở lần sau. Không có DOM gốc trong bộ mẫu. Dựng lại số kết quả và dạng tên trên hộp thư thử, giả định không đổi sau lần quan sát cuối. Cả 4 ca xuất hiện muộn đều được chọn trong mô phỏng. Không suy ra tỷ lệ phục hồi trên Facebook thật.

[Chương trình kiểm thử](../scripts/engine-v2-facebook/v768-replay.cjs) bốc ngẫu nhiên theo nhóm không hoàn lại. Mỗi lượt chạy khối V767 để tái hiện FB23, khối V768 với cùng quan sát và một biến thể thời điểm xuất hiện tên. Mỗi vòng chạy lại cả các lô trước. Các trường hợp giao diện, hủy, chuyển mục và chụp ảnh là giả lập.

| Vòng | Mã bốc mẫu | Mới | Cộng dồn | Phép kiểm tra khi chạy lại sau sửa hoặc chạy cuối vòng | Sai lệch còn lại |
| --- | --- | ---: | ---: | ---: | ---: |
| 1 | `3bc036c290d4abf5` | 109 | 109 | 349 | 0 |
| 2 | `5eae4e293816b4c3` | 107 | 216 | 675 | 0 |
| 3 | `d560282dabd87e11` | 107 | 323 | 996 | 0 |
| 4 | `25bfe1e0d1ff2b6f` | 106 | 429 | 1.314 | 0 |
| 5 | `ca617cef7aa555b2` | 103 | 532 | 1.623 | 0 |

Trước vòng 1, ca cấu hình chờ 12 giây phát hiện lỗi chưa đọc lần nào đã hết hạn. Vòng 1 tìm ra một ca mô phỏng chọn phần tử trong suốt. Khi bổ sung ca biên ở vòng 2, có 52 ca chưa phân biệt tên chung, 1 ca giữ thông tin cũ khi đọc quá hạn và 1 ca dừng khi ô tìm tạm ẩn. Đã sửa và kiểm lại cùng mã bốc mẫu. Vòng 3–5 liên tiếp không cần sửa. Không cộng số kiểm tra giữa các vòng.

Thử riêng trên Chromium với đồng hồ thật và trang giả, tên hiện ở giây 5,5 được chọn sau 6.014 ms. Tên hiện ở giây 10,5 không được chọn, không nhập hoặc gửi. Trên PostgreSQL 17 riêng, kiểm tra lệch nguồn, chạy lặp, ROLLBACK, áp dụng và gỡ đều đạt. Hai bộ 20 ca V767 và V768, 346 kiểm tra trên 69 lượt cũ của V767, 9 nhóm dịch vụ và 12 nhóm giao diện cùng Excel đạt. Hai typecheck và build cục bộ đạt.

Bộ kiểm thử Facebook Desktop đầy đủ đạt 148 nhóm với PostgreSQL cục bộ, trang và khối mô phỏng. Ca FB23 kiểm tra JPEG và DOM cùng mã, thiếu từng tệp hoặc cả hai vẫn giữ trạng thái và thông báo. Vite có cảnh báo một số mô-đun được nhập cả tĩnh và động. Không có lỗi build.

Chạy với Chrome, PostgreSQL 17 và các phụ thuộc của bộ kiểm thử Facebook. Để bốc lô mới, thay mã tiếp theo bằng `--draw` và giữ các mã trước. Bỏ `FB_DESKTOP_ONLY=V768` để chạy toàn bộ bộ kiểm thử Facebook Desktop.

```bash
node scripts/build-v768-sql.cjs --check
node scripts/engine-v2-facebook/v768-replay.cjs 3bc036c290d4abf5 5eae4e293816b4c3 d560282dabd87e11 25bfe1e0d1ff2b6f ca617cef7aa555b2
node scripts/engine-v2-facebook/v767-smoke.cjs --v768
node scripts/engine-v2-facebook/v767-replay.cjs --v768 5729ed9962f416a2 026e85ee4cd84258 cdfbae3046936635 e21f98da856cf705 8dfef8a7e725d0f1 c75cf942f8babf53
FB_DESKTOP_ONLY=V768 node scripts/engine-v2-facebook/desktop-fb-smoke.cjs
node scripts/campaign-result-actions-service-smoke.cjs
node scripts/run-campaign-result-actions-ui-smoke.cjs
```
