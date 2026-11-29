# Rà lỗi lặp lại của chiến dịch Facebook (engine v2), 15–29/11/2026

Ngày rà: 29/11/2026. Chỉ đọc production, không sửa gì. Phạm vi: mọi lượt engine v2 của tài khoản Facebook từ 00:00 VN 16/11 (engine bật cho mọi tổ chức 18/11) tới 29/11, và hội thoại hỗ trợ khách trong cùng kỳ.

"Lặp lại" = cùng một lỗi ở ít nhất 3 tổ chức (DB) hoặc 3 khách (hội thoại).

## 1. Nguồn và cách đo

- DB: `auto_engine_target_runs` (theo `started_at`) nối `auto_engine_outcomes`; tổ chức lấy ở `organization_id` của lượt; lần dừng chiến dịch là `final_response->'campaign'->>'effect' = 'pause'`; câu lỗi ở `signal->>'message'`; bước lỗi là phần thứ ba của `result_key`. Phiên bản app lấy ở dòng `auto_staff_device_presence` gần nhất trước lượt.
- Sổ ca của bộ kiểm lỗi: `private.auto_engine_error_cases` (trạng thái, kết luận, đề xuất của phiên cloud).
- Hội thoại: `message_gom` (`source = 'pancake'`, `account_id = 1001`), 10.926 lượt hỏi đáp / 2.169 hội thoại trong 14 ngày. Lọc 230 hội thoại có báo lỗi, 111 hội thoại có nhắc Facebook, đọc hết 111 hội thoại. Khách nối với tổ chức qua `org_organization.customer_id = message_gom.aka_customer_id`.
- Giới hạn: khách hầu như không gửi mã lỗi (0/111 hội thoại có mã dạng FB42), phần lớn ảnh không có chữ đọc được, nên việc ghép phản ánh của khách với mã trong DB là theo mô tả. Tài khoản "chạy ngẫu nhiên" (bộ cũ) không nằm trong số đo.

Quy mô: 215.000 lượt data Facebook, 51–87 tổ chức chạy mỗi ngày.

## 2. Lỗi hệ thống lặp lại, CHƯA sửa

Số đo là 14 ngày: lượt / tổ chức / lần dừng chiến dịch.

| # | Lỗi | Số đo | Vì sao là lỗi hệ thống | Tình trạng |
|---|---|---|---|---|
| 1 | FB42 đăng nhóm "Form đăng bài chưa đóng sau 60 / 180 giây" | 369 / 43 / 75 (9 tổ chức) | App bấm Đăng rồi không biết trang báo gì, ra mã chung, 4 data liền thì dừng chiến dịch. Vẫn có trên 10.9.0. Khách 32466 phản ánh "không đóng được form bài sau 180s" | V597, V673, V683 đã tách 5 câu của Facebook; phần còn lại chưa có ảnh (ảnh xin không về) |
| 2 | SYS99 "Block không tìm thấy" | 71 / 26 / 0 | `blockRepository.getBlock` coi lỗi đọc DB là "không có block". Data bị đóng "hoàn thành" dù chưa chạy, cộng chuỗi lỗi | Chưa sửa, ca ở trạng thái `new` |
| 3 | SYS99 `aka_agent_engine_take_content_index_v1: fetch failed` | 37 / 11 / 1 | Lỗi mạng tạm thời khi lấy nội dung xoay vòng bị xử lý như lỗi lạ: data đóng, cộng chuỗi | Chưa sửa, `new` |
| 4 | FB41 comment seeding "không thấy ô bình luận" ở bài thứ N (block 2851) | 556 / 17 / 0 | Bước chọn bài và bước comment đếm hai danh sách khác nhau; tỉ lệ lỗi tăng theo vị trí (bài đầu 1,6%, từ bài 21: 19,3%). Kèm rủi ro comment vào bài khác (đo 24/11: 30/198) | Báo cáo 21/11 kết luận lỗi app, chưa sửa |
| 5 | FB41 comment vào bài vừa đăng | 350 / 23 / 0 | 3–5% lượt, bài vẫn đăng. Chưa biết trang hiện gì vì mã block tự báo không có ảnh | Chưa đủ dữ liệu |
| 6 | Lượt bị bỏ dở (`stale`) | 387 lượt; 3 ngày gần nhất trên 10.8–10.9 Windows: 45 lượt / khoảng 15 tổ chức | Data đã ghi dấu gửi thì bị đóng, không gửi lại. Bộ giữ máy ngủ tắt trên Windows, nguyên nhân Windows chưa xác định | Chưa sửa |
| 7 | FB42 nhắn tin: không thấy ô nhập Messenger (đoạn chat cũ có nút "Tiếp tục") | 123 / 3 + 3 / 3 | Block 2855 bấm nút một lần rồi hết giờ; tài khoản vẫn gửi được nhưng chiến dịch bị dừng | Đề xuất 22/11 có sẵn, chưa làm |
| 8 | FB44 "Facebook không nhận nội dung HTML đã paste" | 27 / 3 / 0 | Nội dung đã vào ô (bị dán đôi) nhưng bước kiểm báo sai, data đóng | Báo cáo 24/11, chưa sửa |
| 9 | UNK01 nhóm chia sẻ kèm khi bài chính bị FB02 | 54 / 7 / 0 | Nhóm chia sẻ kèm bị đóng và tính lượt trong khi bài chính không tính | Chờ quyết cách xử lý |
| 10 | SYS99 hộp thư Page: "Không thể xoá tìm kiếm trong inbox", "Không đọc được tên khách"; SYS99 comment "Body iteration lỗi" | 18 / 7; 6 / 3; 15 / 6 | Lỗi thao tác trên trang ra mã chung, data đóng | `new`, chưa ai xem |
| 11 | FB07 không chuyển về trang cá nhân sau khi dùng Page | 20 / 6 | Hạn 45 giây hết lúc máy ngủ, mất dấu khôi phục | Đã sửa ở nhánh `claude/elegant-darwin-v5kilf`, chưa merge, chưa build |

Đã sửa trong kỳ, đang theo dõi: FB06 chuyển sang Page (51 lượt / 14 tổ chức / 51 lần dừng; V663 ngày 26/11, sau đó còn 8 lượt / 4 tổ chức trên app 10.6–10.8), lỗi mạng mở trang ra FB44 (V659), trang xác minh ra FB41 / FB45 (V607, V658), link bài chờ duyệt (V598).

## 3. Không phải lỗi hệ thống nhưng lặp nhiều và khách có phản ánh

| Việc | DB | Khách phản ánh | Nhận định |
|---|---|---|---|
| Facebook khoá, bắt xác minh, hạn chế tài khoản | FB04: 22 tổ chức; FB02: 45 tổ chức, 2.131 lượt | Khoảng 10 khách, 3 khách về giới hạn tần suất; có khách không gia hạn | App nhận diện đúng. Đây là phản ánh nhiều nhất; cần giới hạn an toàn cho nick mới chứ không phải sửa lỗi |
| Chạy bằng Page: tải Page báo lỗi, đòi mã xác minh Business | Quét data: 47 lượt / 11 tổ chức "Facebook đang yêu cầu nhập mã xác minh" | 5 khách | Do Facebook, nhưng app phụ thuộc token Business. "Tải page" trong form chiến dịch vẫn câu cũ, không có nút |
| FB40 "không thấy ô đăng bài" | 9.412 lượt / 98 tổ chức | 2 khách | 85% cặp tài khoản–nhóm lần nào cũng FB40 (nhóm mua bán…). Nhưng 862 cặp / 43 tổ chức lúc đăng được lúc FB40 (1.748 lượt): nghi trang tải chậm, chưa có ảnh để khẳng định |
| Bỏ qua nhóm cần duyệt (FB45) | 2.527 lượt / 17 tổ chức | Không rõ | Đúng cài đặt của khách, nhưng data "hoàn thành" mà không có dòng lịch sử nào nói lý do |
| Tìm data / quét data không ra hoặc chậm | "Không tìm thấy group nào" 8 / 6 tổ chức; lưu danh sách quá giờ 3 / 2 | 5 khách | Nguyên nhân khác nhau (bộ lọc, số lượng đặt quá lớn, chỉ lấy số VN); một khách bị "Truy vấn lâu" khi lọc nhóm theo từ khoá |
| Hộp thư Page không tìm thấy khách (FB23), mở nhầm hội thoại (FB24) | 2.744 / 12 (10,7% lượt inbox); 332 / 8 | Không | Chưa có ảnh, chưa biết đúng hay sai |
| "Tài khoản đang chạy chiến dịch hoặc quét data" | 34 / 21 tổ chức | 1 khách | Giới hạn thiết kế, khách không hiểu |

## 4. Phương án

Đợt 1, chỉ dữ liệu DB, có hiệu lực mọi bản app:

1. Block 2871: khi hết giờ chờ form đóng, trả kèm mọi dòng chữ đang hiện trong hộp thoại và trạng thái nút Đăng; câu chưa có mã thì ghi nguyên văn vào tín hiệu để lần sau tách mã.
2. Block 2851: comment seeding chọn ô theo bài đã chọn (mã bài) thay cho số thứ tự; không thấy bài thì bỏ lượt đó, không ghi 2–3 dòng lỗi.
3. Block 2855: bấm lại nút "Tiếp tục", thêm mã riêng không cộng chuỗi lỗi.
4. Ba câu SYS99 của hộp thư Page và vòng comment: thêm mã, chính sách không đóng data khi chưa gửi.

Đợt 2, cần build Desktop:

1. `getBlock` / `loadBlocks`: lỗi đọc thì thử lại, vẫn lỗi thì báo NET01 (data về hàng đợi), không báo "Block không tìm thấy".
2. `take_content_index` lỗi mạng: thử lại rồi NET01.
3. Dán nội dung định dạng: kiểm lại ô trước khi dán lần hai.
4. UNK01 chia sẻ kèm theo bài chính FB02.
5. Chụp ảnh và DOM cả khi block tự trả mã lỗi (FB40, FB41, FB23, FB24), theo trần sẵn có.
6. Merge bản sửa FB07.
7. Lượt bỏ dở trên Windows: ghi lý do vào presence trước khi quyết định bật bộ giữ cho Windows.

Đợt 3, để lỗi lặt vặt không quay lại:

1. Bộ kiểm lỗi ưu tiên theo số tổ chức: ca từ 3 tổ chức trở lên phải có người nhận trong 24 giờ; ca `new` hiện bị bỏ đói (mục 2, 3, 10).
2. Mã chung (SYS99, FB42, FB44) phải luôn có ảnh và DOM; mỗi tuần đếm lại, mục tiêu về 0 ca chung từ 3 tổ chức.
3. Ghi một dòng lịch sử "Bỏ qua: nhóm cần duyệt bài".
4. Lấy danh sách Page không cần token Business; thêm nút "Kiểm tra nhập mã xác minh" vào "Tải page" của form chiến dịch.
5. Nhắc cập nhật: nhiều tổ chức còn chạy 10.6–10.8 nên chưa nhận phần sửa trong Desktop.
6. Giới hạn mặc định thấp cho tài khoản mới thêm, cảnh báo khi khách đặt số quá cao.

## 5. Câu đo lại

Chạy lại bảng mục 2 bằng câu gom `auto_engine_outcomes` theo `error_code`, `action_code`, bước và câu lỗi đã bỏ số, đếm `count(distinct organization_id)`; lọc tài khoản `flatform_type = 'facebook'` và `started_at` trong kỳ.
