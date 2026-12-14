# Bot sự kiện TikTok: câu cho khách (anh duyệt cả 5 nhóm A–E qua hộp chọn 14/12/2026)

Nguồn: `src/shared/tiktokEventBot.ts` (dùng chung Desktop / API / Web), `migrations/migration_v786_tiktok_event_bot.sql` (câu DB trả), WebApp
`apps/web/src/features/eventBot/*Tiktok*` + `EventBotPage.tsx`. Câu dùng lại y nguyên của trang Bot sự kiện Zalo không liệt kê.

## A. Trạng thái và lý do không trả lời (nhật ký, báo cáo)

Trạng thái: Chờ trả lời · Đang trả lời · Đã trả lời · Bỏ qua · Hết hạn · Không trả lời được · Chưa rõ kết quả

Lý do:
1. Người này nằm trong danh sách loại trừ
2. Bot vừa trả lời người này
3. Comment không khớp quy tắc nào, câu trả lời chung đang tắt
4. Quy tắc đã được sửa sau lúc có comment
5. Quy tắc đã tắt
6. Bot đã tắt
7. Quá 24 giờ kể từ lúc khách comment (app hoặc máy đang tắt)
8. Comment đã bị xoá hoặc ẩn
9. Comment đã có câu trả lời của bạn
10. TikTok ẩn câu trả lời, người khác không thấy
11. TikTok yêu cầu xác minh tài khoản
12. Tài khoản TikTok chưa đăng nhập trong app
13. TikTok đang hạn chế bình luận của tài khoản
14. TikTok không nhận câu trả lời
15. Đã bấm gửi nhưng TikTok không trả kết quả, bot không gửi lại
16. App dừng giữa lúc trả lời, không rõ đã gửi chưa
17. Trả lời không thành công (mọi mã khác)

## B. Bot tự tạm dừng và câu lỗi

Tạm dừng (dải trạng thái):
1. TikTok yêu cầu xác minh tài khoản. Mở tài khoản trong tab Trình duyệt của app để xác minh. (60 phút)
2. Tài khoản TikTok chưa đăng nhập trong app. (30 phút)
3. TikTok đang hạn chế bình luận của tài khoản. (24 giờ)
4. TikTok ẩn 3 câu trả lời liền của bot. (24 giờ; câu 8 của phương án, đang theo đề xuất 3 lần / 24 giờ)

Câu lỗi khi lưu / mở trang:
5. Bot sự kiện chưa mở cho tài khoản của bạn.
6. Tổ chức của bạn chưa bật TikTok.
7. Không tìm thấy tài khoản TikTok này hoặc tài khoản không thuộc bạn.
8. Cài đặt chung chưa hợp lệ. Vui lòng kiểm tra lại.
9. UID hoặc tên người dùng TikTok không hợp lệ.
10. Tính năng Bot sự kiện TikTok đang được cập nhật. Vui lòng thử lại sau.
11. Không xử lý được yêu cầu Bot sự kiện TikTok. Vui lòng thử lại sau.
12. Ô báo đỏ khi soạn: "Nhập nội dung trả lời", "Nhập ít nhất một từ khoá", "Cần ít nhất một điều kiện \"Chứa\"", "Mỗi quy tắc có từ 1 đến 10 điều kiện", "Tối đa 50 quy tắc từ khoá", "Thời gian chờ phải từ 0 đến 600 giây, số đầu không lớn hơn số sau"

## C. Dải trạng thái, trang chung, hộp xác nhận

1. Bot đang tắt · Bật công tắc ở tab Comment mới rồi lưu để bot bắt đầu trả lời.
2. Bot không chạy · Tài khoản TikTok chưa đăng nhập trong app. Đăng nhập lại trong app Desktop, bot tự chạy tiếp.
3. Bot tự tạm dừng tới {giờ} · {lý do nhóm B} Bot dừng để tài khoản không bị hạn chế nặng hơn. Chiến dịch không bị dừng theo.
4. Bot đang chạy · Chạy trên app Desktop của bạn · máy đang mở · lần đọc comment gần nhất {HH:MM}.
5. Bot chưa chạy: app cần cập nhật · Tài khoản chạy trên app Desktop bản {x}. Cập nhật app lên bản có Bot sự kiện TikTok thì bot mới trả lời được. Cài đặt bạn lưu ở đây vẫn được giữ.
6. Bot đang nghỉ: app Desktop đang tắt · Tài khoản TikTok chỉ chạy bot khi app Desktop mở. Mở lại app thì bot trả lời bù comment trong 24 giờ qua. App mở lần cuối lúc {…}.
7. Bot chờ app Desktop · Tài khoản này chỉ chạy bot khi app Desktop đang mở và đã cập nhật lên bản có Bot sự kiện TikTok. Chưa thấy app đọc comment gần đây.
8. Hộp bật bot: "Bật bot trả lời comment cho {tên}?" — Bot trả lời công khai dưới comment thật ngay khi có comment mới. Ai xem video cũng thấy câu trả lời. Không có chạy thử. / Bot chỉ chạy khi app Desktop đang mở và tài khoản TikTok đã đăng nhập trong app. Comment có trước lúc bật bot không được trả lời. / Câu trả lời của bot không tính vào hạn mức của chiến dịch và không làm chiến dịch dừng hay chờ.
9. Hộp dừng: Bot của {tên} ngừng trả lời ngay. Comment đang chờ trả lời bị huỷ và không trả lời bù khi bật lại. Cài đặt quy tắc được giữ nguyên.
10. Đã lưu cài đặt bot. {n} comment đang chờ trả lời theo cài đặt cũ đã huỷ. / Đã dừng bot. Comment đang chờ trả lời đã bị huỷ.
11. Mô tả trang khi chỉ bật TikTok: Bot tự trả lời comment mới trên video TikTok của bạn theo quy tắc từ khoá hoặc câu trả lời chung. Mỗi tài khoản TikTok có cài đặt riêng. Câu trả lời của bot không tính vào hạn mức và không ảnh hưởng chiến dịch đang chạy.
12. Câu thêm cuối mô tả khi bật cả hai: Với tài khoản TikTok, bot tự trả lời comment mới trên video của tài khoản.
13. Cột tài khoản: "Tài khoản TikTok", "Chưa có tài khoản TikTok.", "Chỉ tài khoản TikTok của bạn. Bot trả lời comment chạy trên app Desktop."; trang trống: "Chưa có tài khoản Zalo hoặc TikTok" · "Bot sự kiện chạy trên tài khoản Zalo hoặc TikTok của bạn. Thêm tài khoản rồi quay lại đây."

## D. Tab "Comment mới"

1. Bật bot trả lời comment cho {tên} · Bot trả lời công khai dưới comment thật ngay khi có comment mới, không có chạy thử. Chỉ trả lời comment trên video của chính tài khoản này.
2. Ghi chú: App Desktop đọc comment mới 3 phút một lần · Không trả lời comment có trước lúc bật bot · Comment quá 24 giờ thì không trả lời · Không trả lời comment của chính tài khoản · Quy tắc xét từ trên xuống, quy tắc đầu tiên khớp thì dùng
3. Bot đang tắt. Bạn vẫn sửa được quy tắc; bot chỉ trả lời sau khi bật công tắc ở trên.
4. Quy tắc từ khoá · Chưa có quy tắc. Comment nào cũng dùng câu trả lời chung (nếu bật). · {n} quy tắc · {m} đang bật · Thêm quy tắc · {n} / 50 quy tắc. Dùng mũi tên để đổi thứ tự.
5. Câu trả lời chung · Trả lời comment không khớp quy tắc từ khoá nào · Đang tắt: bot chỉ trả lời comment khớp quy tắc từ khoá.
6. Nhịp trả lời · Áp cho mọi câu trả lời của tài khoản này · Chờ [x] – [y] giây sau lúc thấy comment rồi trả lời · Không trả lời lại cùng người trong [n] phút · Mỗi tài khoản trả lời lần lượt từng comment, hai câu cách nhau ít nhất 30 giây. 0 phút = lần nào người đó comment cũng trả lời.
7. Ô quy tắc: Quy tắc {n} (đặt tên để dễ tìm trong báo cáo) · Khi comment · Và / Hoặc · Chứa / Không chứa · Một trong các từ khoá / Tất cả các từ khoá · Gõ từ khoá rồi Enter; dán nhiều từ cách nhau bằng dấu phẩy · Thêm điều kiện · Khớp nguyên từ · Bỏ qua dấu · Câu trả lời của quy tắc {n}
8. Ô nội dung: Tên người comment (biến) · Câu trả lời chỉ một dòng chữ: xuống dòng được đổi thành dấu cách. · Nhập câu trả lời…

## E. Tab "Loại trừ" và trang báo cáo

1. Bot không trả lời comment của những người dưới đây. Loại trừ chỉ áp cho bot của tài khoản này; chiến dịch không đổi.
2. Người bot không trả lời ({n}) · Thêm bằng UID TikTok, @tên người dùng hoặc link tiktok.com/@… · Nhập UID TikTok, @tên người dùng hoặc link trang TikTok của người đó, mỗi dòng một người. · Cũng thêm được từ một dòng của Nhật ký: bấm "Không trả lời người này nữa".
3. Nhật ký và báo cáo · {tài khoản} · Mỗi comment mới trên video của tài khoản là một dòng, kể cả lần bot không trả lời. Câu trả lời của bot chỉ ghi ở đây, không có trong Lịch sử hành động của chiến dịch.
4. Ô tổng: Comment mới ({n} ngày qua) · Đã trả lời ({x}% số comment) · Bị ẩn (Đã trả lời nhưng TikTok ẩn) · Bỏ qua (Theo quy tắc an toàn) · Hết hạn (Quá 24 giờ chưa trả lời được) · Lỗi TikTok (TikTok từ chối hoặc chưa rõ kết quả)
5. Theo quy tắc (Khớp / Đã trả lời / Không trả lời) · Câu trả lời chung · Vì sao không trả lời · Bot đã trả lời mọi comment. · Chưa có comment nào trong khoảng này.
6. Từng comment ({n}) · Tìm người comment hoặc comment · Mở video · Không trả lời người này nữa · Bot sẽ không trả lời {tên} nữa. · Mẫu câu trả lời của quy tắc · Nhật ký chỉ lưu mẫu câu trả lời, không lưu câu bot đã đăng.
