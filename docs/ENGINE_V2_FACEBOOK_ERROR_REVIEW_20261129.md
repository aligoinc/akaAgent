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

## 6. Kiểm lại bằng chứng (29/11, sau khi có phương án)

Mục này thay phần "Đợt 1" của mục 4 ở những chỗ khác nhau.

### 6.1. Lỗi 1 (FB42 đăng nhóm): đã thấy trang thật

- 7 ngày có 186 lượt, 179 lượt có ảnh lưu trên máy khách, mới 4 ảnh + DOM được lấy về (yêu cầu ngày 28/11; cả 4 thuộc một tài khoản chạy bằng Page, 3 nhóm, 3 ngày).
- Cả 4: hộp "Tạo bài viết" còn nguyên nội dung và 2–3 ảnh, nút Đăng không bị khoá (`aria-disabled` không có), không có dòng chữ nào của Facebook, không có vòng quay "Đang đăng".
- Mã đang chạy (workflow 321): block 2846 đưa tệp vào form rồi nghỉ 2 giây, node `sleep2` nghỉ 5 giây, block 2847 chờ nút Đăng có mặt rồi bấm đúng một lần. Không bước nào xét nút đã bật chưa (nút bị khoá trong lúc ảnh đang tải lên), không bước nào kiểm cú bấm có tác dụng. Block 2871 sau đó chỉ chờ form đóng 60 / 180 giây.
- Số đo 14 ngày khớp với "bấm khi ảnh chưa tải xong": tỉ lệ FB42 theo số ảnh của chiến dịch là 0,12% (không ảnh), 0,34% (1 ảnh), 0,24% (2–3), 0,37% (4–6), 0,71% (từ 7 ảnh), 0,61% (video). 68 / 78 tài khoản gặp lỗi ở dưới 10% lượt. Sau một lượt lỗi, data kế tiếp của cùng tài khoản đăng được 156 lần (81 lần trong vòng 2 phút), lỗi tiếp 110 lần.
- Chưa chứng minh trực tiếp (chưa có ảnh ngay lúc bấm) và 4 ảnh thuộc một tài khoản. Ảnh 20/11 (6 ảnh, tổ chức khác) còn một tình huống thứ hai: vòng quay "Đang đăng" kéo dài quá hạn chờ.

Bản sửa đúng thực tế (chỉ dữ liệu DB, block 2847 + 2871):

1. Trước khi bấm: chờ nút Đăng hết khoá (trần theo số tệp và có video hay không), quá trần thì báo FB49 "không tải được ảnh hoặc video" (data về hàng đợi), không bấm.
2. Sau khi bấm: trong vài giây phải thấy một trong ba dấu hiệu (form đóng, nút bị khoá, "Đang đăng"). Không thấy mà nút vẫn bấm được và form còn nguyên thì bấm lại, tối đa 2 lần. Bấm lại an toàn vì Facebook khoá nút khi đã nhận bài.
3. Đang "Đang đăng" lúc hết hạn: chờ thêm theo số tệp; vẫn chưa xong thì báo mã riêng (anh quyết: tính là không rõ đã đăng hay thất bại).
4. Hết các nhánh trên mới còn "Form đăng bài chưa đóng", kèm trạng thái nút và chữ trong hộp.

Kiểm trước khi apply: trang giả có nút khoá trong lúc tải ảnh (code cũ phải hỏng), rồi đăng thật 10 ảnh vào nhóm thử.

### 6.2. Các lỗi khác, xếp theo mức đã biết nguyên nhân

| Lỗi | Nguyên nhân thật | Bằng chứng | Sửa ở đâu |
|---|---|---|---|
| 2. Block không tìm thấy | Đọc block lỗi (mạng / quá 3 giây) bị coi là không có block | Mã `blockRepository.getBlock` | Luật tín hiệu DB đưa câu này về NET01 khi chưa gửi (ngay, mọi bản); app thử lại (build) |
| 3. `take_content_index` fetch failed | Lỗi mạng tạm thời | Câu lỗi | Như lỗi 2 |
| 4. Comment seeding theo vị trí | Bước chọn bài và bước comment đếm hai danh sách khác nhau | Mã block + tỉ lệ lỗi theo vị trí; chưa có ảnh | Block 2851 (DB), thử thật trước |
| 8. Dán nội dung định dạng | Bước kiểm sau khi dán chờ 750 ms rồi báo sai; nội dung đã vào ô, dán lần hai thành lặp đôi | 2 ảnh + DOM | Block 2845 (DB): ô đã có nội dung thì không dán lại; `pageController` (build) |
| 10a. "Body iteration lỗi" | Dòng SYS99 thừa của node vòng lặp khi comment đã có kết quả riêng | Vết 4 lượt | `campaignScheduler.ts` (build). Không sửa được bằng DB |
| 11. FB07 | Hạn 45 giây hết lúc máy ngủ | Đã sửa, đã kiểm | Merge + build |
| 7. Messenger "Tiếp tục" | Đoạn chat cũ trước mã hoá đầu cuối; nút khớp XPath nhưng 20 giây sau trang không đổi. Chưa biết block có bấm không, hay bấm mà Facebook không nhận, hay cần mã PIN | 2 ảnh + 1 DOM | Chưa sửa được cho đúng. Trước mắt mã riêng không cộng chuỗi (DB); cần thử trên một đoạn chat thật loại này |
| 9. UNK01 chia sẻ kèm | Nhóm chia sẻ kèm chốt theo bài chính FB02 | Vết | Cần anh quyết cách tính |
| 5. FB41 bài vừa đăng; 10b. hộp thư Page; FB40 lúc được lúc không; FB23 | Chưa biết | Không có ảnh vì block tự báo mã | Lấy bằng chứng trước |
| 6. Lượt bỏ dở trên Windows | Chưa biết | Không có | Ghi lý do ở máy khách (build) |

### 6.3. Vì sao lỗi lặt vặt còn mãi

1. Bước chạy "mù": nghỉ cố định rồi bấm một lần, không kiểm kết quả (lỗi 1, 4, 7, 8).
2. Gặp tình huống lạ thì ra mã chung và bằng chứng nằm lại máy khách (179 ảnh có, 4 ảnh về).
3. Lỗi mạng / DB bị xử lý như lỗi của data (lỗi 2, 3).

Sửa triệt để là sửa ba chỗ này, không chỉ từng mã.

## 7. Đợt sửa theo bằng chứng (29/11, V684, đã apply 23:06:57 VN 29/11)

Anh chốt 29/11: lỗi chưa có ảnh + DOM thì chưa xử lý; lỗi đã có ảnh + DOM ở nhiều lượt mà đủ để thấy nguyên nhân thì sửa.

| Lỗi | Bằng chứng | Trang thật cho thấy | Sửa trong V684 |
|---|---|---|---|
| 1. FB42 đăng nhóm "Form đăng bài chưa đóng" | Yêu cầu 46: 4 ảnh + DOM, 28/11 | 60 / 180 giây sau cú bấm, hộp Tạo bài viết còn nguyên nội dung và ảnh, nút Đăng bấm được (không `aria-disabled`), không chữ nào của Facebook, không "Đang đăng", không vòng tải trong hộp: Facebook không nhận cú bấm | Block 2847: chờ nút hết khoá / hộp hết tải rồi mới bấm (trần 15 giây + 3 giây mỗi tệp, tối đa 60 giây; có video 120 giây; quá trần vẫn bấm như cũ). Sau mỗi cú bấm chờ tối đa 8 giây: hộp đóng, nút khoá, có vòng tải hoặc chữ trong hộp đổi thì coi là Facebook đã nhận; không gì đổi thì bấm lại, tối đa 3 cú bấm |
| Bài trang cá nhân "waitForSelector timeout: {fb_post_button}" (12 lượt / 2 tổ chức / 14 ngày) | Yêu cầu 47: 3 ảnh + DOM, 28/11 | Sau nút Tiếp, bảng "Cài đặt bài viết" còn khung xám lúc hết 2 + 10 giây chờ; ở 1 lượt bảng vừa tải xong, đã có nút Đăng | Block 2847: đã bấm Tiếp thì chờ nút Đăng 45 giây (trước 10 giây) |
| 8. FB44 "Facebook không nhận nội dung HTML đã paste" | Yêu cầu 23 / 24: 2 ảnh + DOM, 2 tổ chức | Nội dung đã vào ô, lặp đôi (block dán lần hai) | Block 2845: lần dán bị báo lỗi thì chờ tối đa 8 giây xem nội dung đã vào ô chưa; đã vào thì không dán lại; trước khi báo lỗi lần hai cũng kiểm lại |

Chưa sửa vì chưa đủ bằng chứng: nhóm hiện nút "Gửi" thay "Đăng" khi bật sẵn chế độ ẩn danh dù chiến dịch không bật (yêu cầu 34: 1 ảnh + DOM, 5 lượt / 1 tài khoản); lỗi 7 Messenger "Tiếp tục" (có ảnh + DOM nhưng chưa biết vì sao trang không đổi); FB42 kiểu vòng quay "Đang đăng" quá hạn (ảnh 20/11, không DOM); các lỗi còn lại của mục 6.2 không có ảnh.

Chỉ dữ liệu DB (2 block "[engine]" + md5 của dòng danh mục bước 2 / 3), bộ cũ 28 / 30 không đổi, có hiệu lực mọi bản app chạy engine. Sinh bằng `node scripts/build-v684-sql.cjs` (nguồn kiểm `scripts/fixtures/engine-v2-facebook/v684-live-20261129.json`, code mới ở `scripts/engine-v2-facebook/v684-*.fragment.js`). Kiểm: `CHAT_REPO=<thư mục có pg> CHROMIUM_PATH=<Chrome> LC_ALL=C node scripts/engine-v2-facebook/v684-smoke.cjs` 25/25. Phần SQL chạy trên PostgreSQL cục bộ: apply, không apply lại được, bản gỡ trả về như cũ. Phần Chromium chạy code block đang chạy và bản V684 trên hộp giả dựng theo DOM thật:
- bản đang chạy hỏng ở 9 ca: cú bấm bị bỏ qua, bấm lúc nút khoá, bấm lúc hộp đang tải, bảng Cài đặt tải 20 giây, dán chậm 1,5 / 4 giây;
- bản V684 không lần nào bấm khi Facebook đã nhận bài.

Giả định chưa kiểm trên Facebook thật: khi đã nhận cú bấm, Facebook đổi hộp trong vòng 8 giây ("Đang đăng", khoá nút hoặc đóng). Ảnh 20/11 và DOM yêu cầu 27 / 31 (nút `aria-disabled` cùng "Đang đăng") khớp giả định này. Sau khi apply phải theo dõi đăng trùng: `auto_run_steps` node `click_post` (workflow 321 / 328) có `output->>'postClicks'` (số cú bấm), node `type_content` có `output->>'pasteCheck'` (`arrived_late` = lần dán đầu vào ô muộn, không dán lại; `pasted_twice` / `pasted_twice_arrived_late` = phải dán lần hai). Lượt `postClicks` > 1 thì đối chiếu số bài trên nhóm của vài lượt đó. `helpers.log` của block không được lưu ở lượt chạy thật nên không đếm bằng log được.

## 8. Đợt sửa thứ hai theo bằng chứng (29/11, V685, đã apply 23:09:54 VN 29/11 sau V684)

Anh xem ảnh ba lỗi còn lại rồi chốt 29/11. Ảnh + DOM: yêu cầu 34 (nút "Gửi"), 17 / 18 (Messenger), 27–31 ("Không thể tải file").

| Lỗi | Trang thật cho thấy | Anh chốt | Sửa trong V685 |
|---|---|---|---|
| Đăng nhóm không thấy nút Đăng (5 lượt / 1 tài khoản) | Công tắc "Đăng ẩn danh" đang bật dù chiến dịch 61991 không bật; tài khoản chưa từng chạy chiến dịch ẩn danh nào, nên không rõ vì sao công tắc bật sẵn (kiểm lại 29/11: câu "Facebook nhớ lựa chọn" trước đó là đoán sai). Nút là `<div aria-label="Gửi" role="button">`; 6 DOM có công tắc: tắt → "Đăng", bật → "Gửi" | Nút Gửi và nút Đăng là một | Element `fb_post_button` / `GroupPostSubmitButtonAfterClick` nhận thêm nút "Gửi" chỉ trong hộp có công tắc ẩn danh (hộp chia sẻ không bị ảnh hưởng). Block 2847: chiến dịch không bật ẩn danh mà công tắc bật thì tắt công tắc rồi bấm; không tắt được thì vẫn bấm "Gửi". Kết quả bước có `anonymousSwitchOff`. Trước V685 block 2871 còn coi hộp có nút "Gửi" là đã đóng (báo đăng thành công khi chưa đăng) |
| Messenger đoạn chat cũ, nút "Tiếp tục" (30 ngày tới 29/11: 125 lượt hết giờ chờ ô nhập tin / 6 tài khoản, 109 ở hai tài khoản 12526 và 6968) | Không có ô nhập tin, có câu "tin nhắn được gửi trước khi đoạn chat được bảo mật…" và `<div aria-label="Tiếp tục" role="button">`. Block 2855 cũ chỉ tìm nút 2 giây rồi bấm một lần; XPath cũ khớp nút trong DOM, nhưng không lưu được vết nên không biết nút hiện muộn hơn 2 giây hay đã bấm mà Facebook không đổi. Lỗi xen giữa các tin gửi được (6968: 714 gửi được / 51 lỗi, không lần nào quá 2 data liền), tức theo từng đoạn chat, không theo tài khoản; không người nhận nào bị thử lại nên chưa biết thử lại có được không. Khung "Thiếu lịch sử chat – Nhập mã PIN" ở cột trái (`role=navigation`) có cả ở tài khoản vẫn gửi được (6968: 824 tin OK / 14 ngày) | Bấm "Tiếp tục"; phải nhập mã thì tạm dừng chiến dịch, báo đúng cho khách | Block 2855 bấm "Tiếp tục" trong suốt 20 giây chờ ô nhập tin (tối đa 3 lần, cách 4 giây). Đã bấm mà nút vẫn còn thì FB55 "Không mở được đoạn chat cũ để gửi tin cho người này" (như FB19: data đóng, không cộng chuỗi, chạy tiếp). Kết quả bước có `continueClicks`. **Trường hợp phải nhập mã: chưa làm.** Chưa có ảnh / DOM nào cho thấy Facebook đòi mã khi mở đoạn chat. Bản V685 đầu nhận "hộp đòi mã" theo `role=dialog` có chữ "mã PIN": kiểm lại trên DOM thật thì khớp nhầm khung xổ xuống "Messenger" ở thanh đầu trang ("Nhập mã PIN để khôi phục lịch sử chat"), có trong 5 DOM kể cả trang nhóm của tài khoản vẫn hoạt động, và bản đó còn tự bấm nút "Không khôi phục tin nhắn". Đã bỏ cả hai cùng mã đòi mã PIN. Khi có ảnh / DOM thật thì thêm mã |
| "Không thể tải file của bạn lên" (45 lượt / 16 tổ chức) | 5/5 ảnh có chữ đỏ, nút Đăng xám; 2/5 còn vòng quay `<div role="alert">Đang đăng</div>`. 42/45 lần bài kế tiếp cùng tài khoản đăng được trong 30 phút | Giữ cơ chế 4 data lỗi liền thì tạm dừng | FB49 giữ nguyên. Còn vòng quay "Đang đăng" thì FB56 "Facebook không tải được ảnh lên khi đang đăng, bài có thể đã lên nhóm": data đóng, không đăng lại (tránh đăng trùng), tính lượt, cộng chuỗi như FB49 |

Câu cho khách của FB55 / FB56 theo đề xuất (anh: "Làm theo ý bạn"); V684 apply 23:06:57 VN, V685 23:09:54 VN 29/11, biên nhận `migrations/snapshots/engine-facebook-v684-v685/apply-receipt.json`. Kiểm `CHAT_REPO=<thư mục có pg> CHROMIUM_PATH=<Chrome> LC_ALL=C node scripts/engine-v2-facebook/v685-smoke.cjs` 24/24: SQL trên DB dựng như production (V603, V684 chạy nguyên văn) chỉ hai mã mới đổi quyết định chính sách, không apply lại được, thiếu V684 thì dừng, bản gỡ về như cũ; Chromium chạy nguyên code ba block trên trang giả theo DOM thật (bản đang chạy hỏng 8 ca; thêm ca khung Messenger "Nhập mã PIN" ở thanh đầu trang). Các XPath mới đã thử trên 11 DOM thật lưu được (khớp đúng chỗ, không khớp nhầm). Sau khi apply theo dõi `auto_run_steps.output` `anonymousSwitchOff` (node `click_post`) và `continueClicks` (block 2855), và số lượt FB55 / FB56.

## 9. Kiểm thử lặp V684 + V685 (30/11, V686 đã apply 00:24:49 VN 30/11)

Anh yêu cầu kiểm thử lặp tới khi 3 vòng liền không còn vấn đề. Bộ kiểm `scripts/engine-v2-facebook/v684-v685-fuzz.cjs` chạy nguyên code block
đang chạy production (2845, 2847, 2855, 2871) trong Chromium với đồng hồ ảo, mỗi vòng một hạt giống:

- dữ liệu nội bộ: 29 DOM lỗi thật (`auto_desktop_diagnostic_doms`, cả 34 dòng, 5 dòng rỗng), mỗi vòng lấy ngẫu nhiên ~60%, có vòng sửa DOM
  (bật / tắt công tắc ẩn danh, thêm nút "Gửi" vào khung Messenger, ẩn nút Đăng); block 2871 chạy trên DOM thật phải ra đúng mã production đã
  ghi cho lượt đó (FB49 / FB56 / FB48 / FB54 / FB50 / giới hạn tần suất / FB42); 112 nội dung bài thật có định dạng (chiến dịch đăng nhóm /
  trang cá nhân, lấy ngẫu nhiên) cho bước dán;
- dữ liệu mô phỏng: mô hình Facebook ngẫu nhiên (ảnh / video đang tải, nút khoá, bỏ qua cú bấm, phản ứng chậm, bảng Cài đặt tải chậm, công
  tắc ẩn danh kẹt, nội dung vào ô muộn / thành hai phần / đổi dạng chữ, nút "Tiếp tục" hiện muộn / tự mất / trong hộp thoại);
- dữ liệu sai cố ý: nội dung rỗng, chỉ emoji, chỉ dấu câu, chữ dạng tổ hợp (NFD), ký tự điều khiển, thẻ `<script>`, 20.000 ký tự; ô soạn ẩn
  của hộp khác đứng trước; ô đã có sẵn bản nháp cùng nội dung; bộ đếm % chạy trong hộp.

Tìm ra 4 chỗ (cộng vài lỗi trong chính bộ kiểm, đã sửa). Không DOM thật nào trong 29 DOM gặp các trường hợp này, nên đây là gia cố, chưa thấy
xảy ra ở production:

| Block | Trường hợp | Bản đang chạy | V686 |
|---|---|---|---|
| 2845 | Ô soạn ẩn của hộp khác đứng trước ô thật trong DOM | đọc ô ẩn, không thấy nội dung đã vào, dán lần hai (lặp đôi) | đọc ô đang hiện như `page.paste` |
| 2845 | Chữ dạng tổ hợp (NFD) / dựng sẵn (NFC) lệch giữa nội dung và ô | khoá so không khớp, dán lần hai | khoá so `normalize('NFKD')` |
| 2845 | Nội dung chỉ có emoji / ký hiệu | khoá rỗng, luôn dán lần hai | so theo mọi ký tự không phải khoảng trắng |
| 2845 | Ô có sẵn bản nháp cùng nội dung | coi là chưa vào, dán lần hai | đếm số lần trước / sau lần dán |
| 2847 | Hộp có chữ số đổi liên tục (vd "Đang tải 37%") | coi là Facebook đã nhận, không bấm lại | so chữ bỏ chữ số |
| element | Hộp khác (vd khung Messenger) có công tắc bất kỳ và nút "Gửi", đứng trước hộp Tạo bài viết | bấm nút "Gửi" của hộp đó | nhánh "Gửi" đòi đúng công tắc "Đăng ẩn danh" |

Kết quả 3 vòng cuối (hạt giống 9, 10, 11; mỗi vòng 400 ca cho mỗi block + 16–22 DOM thật + 10 lần chạy block 2871 trên DOM thật):
bản đang chạy 120 / 156 / 130 vi phạm, bản V686 0 / 0 / 0. Số vi phạm phụ thuộc tỉ lệ ca sai cố ý trong bộ sinh, không phải tần suất thật.
Ca cũ của V684 (20) và V685 (16) đều đạt với code V686 (`V686_CODE=1`). Giới hạn đã biết, không tính vi phạm: Facebook nhận cú bấm mà hộp
không đổi gì quá 8 giây thì block bấm lại (thiết kế V684 anh chốt), 9–20 ca mỗi vòng.

[Migration](../migrations/migration_v686_engine_facebook_paste_click_fuzz_fixes.sql) sinh bằng `node scripts/build-v686-sql.cjs` từ
`scripts/engine-v2-facebook/v686-fix.cjs` (bộ kiểm dùng đúng file đó với `--code fixed`), chỉ dữ liệu, kiểm md5 bản production đọc 30/11
trước khi ghi. Kiểm SQL `CHAT_REPO=… LC_ALL=C node scripts/engine-v2-facebook/v686-smoke.cjs` 5/5. Chạy một vòng:
`CHROMIUM_PATH=<Chrome> node scripts/engine-v2-facebook/v684-v685-fuzz.cjs --seed N --n 400 --code live|fixed --doms <thư mục DOM> --labels <labels.json> --contents <contents.json>`
(DOM / nội dung thật để ngoài repo; `labels.json` = mã lỗi production theo 8 ký tự đầu mã ảnh).

## 5. Câu đo lại

Chạy lại bảng mục 2 bằng câu gom `auto_engine_outcomes` theo `error_code`, `action_code`, bước và câu lỗi đã bỏ số, đếm `count(distinct organization_id)`; lọc tài khoản `flatform_type = 'facebook'` và `started_at` trong kỳ.
