# V735: đăng nhóm, giới hạn tần suất bằng tiếng Anh ra FB02

**Tình trạng:** đã apply akachat 10:05:30 VN 08/12/2026 (sổ `20261208030529`, md5 sổ = file `7a092f41…`, không apply lại; [biên nhận](../migrations/snapshots/engine-facebook-v735/apply-receipt.json)); PR [#952](https://github.com/aligoinc/akaAgent/pull/952) vào `dev_3`.

Câu 11890 của hộp thư lỗi (FB42 "Form đăng bài chưa đóng"), đo lại sau V703 ngày 08/12/2026. Anh bảo "Làm cả hai" (sửa câu tiếng Anh, xin ảnh tổ chức 1421 / 215).

## Lỗi

Tài khoản dùng giao diện Facebook tiếng Anh. Sau cú bấm Post, Facebook ghi chữ đỏ ngay dưới nút Post trong hộp "Create post":

> We limit how often you can post, comment or do other things in a given amount of time in order to help protect the community from spam. You can try again later.

Đây là giới hạn tần suất (FB02), nhưng element `GroupPostFrequencyLimitNotice` (1823) chỉ có câu tiếng Việt "giới hạn tần suất bạn đăng bài". Block 2871 không nhận ra, chờ hết 60 giây rồi báo FB42: data đóng (nhóm không được đăng lại), cộng chuỗi lỗi, 4 lượt liền mới tạm dừng chiến dịch.

Bằng chứng: ảnh + DOM yêu cầu 78 (tổ chức 1756, tài khoản 9286), 3/3 lượt đều có câu này. Tổ chức 1756 có 13 lượt FB42 / 7 lần dừng chiến dịch trong 02–04/12.

FB02 (chính sách 25, không đổi): tạm dừng chiến dịch ngay với câu "Facebook báo tài khoản đăng bài vào nhóm quá nhanh", data về hàng đợi, không tính lượt, không cộng chuỗi.

## Sửa

`migrations/migration_v735_engine_facebook_group_post_frequency_english.sql`, sinh bằng `node scripts/build-v735-sql.cjs` (nguồn kiểm `scripts/fixtures/engine-v2-facebook/v735-live-20261208.json`). Chỉ dữ liệu, không DDL.

- Element `GroupPostFrequencyLimitNotice` (1823): thêm `or contains(., 'We limit how often you can post')` bên cạnh câu tiếng Việt. Vẫn chỉ trong hộp thoại / form, bỏ ô soạn. XPath md5 `8826e833…` → `dddb59c0…`.
- Không đổi block 2871 (md5 `9345a22b…`), không đổi `GroupPostFrequencyLimitError` (1710: khớp cả trang và còn 6 block comment đọc), không đổi mã / chính sách / dấu hiệu.
- Block 2871 thấy chữ 2 vòng liền (khoảng 0,5 giây sau khi chữ hiện) thì báo FB02, như câu tiếng Việt từ V673.

Gỡ: `migrations/rollback_v735_engine_facebook_group_post_frequency_english.sql` (chỉ chạy khi element đang đúng bản V735).

## Khi nào có hiệu lực

App Desktop nạp toàn bộ element một lần rồi giữ trong bộ nhớ (`elementV2Repository.ts` `ensureCache`); chỉ nạp lại khi app khởi động lại, khi block hỏi một tên element chưa có, hoặc khi admin sửa element trong app. Sửa XPath của element đã có thì máy đang mở app vẫn dùng XPath cũ tới lần mở app sau. Đo 08/12 09:50 VN: 193 máy đang mở, trung vị đã mở 2,2 giờ, 55 máy mở quá 24 giờ.

## Kiểm

`CHAT_REPO=<thư mục có node_modules/pg> CHROMIUM_PATH=<Chrome> LC_ALL=C node scripts/engine-v2-facebook/v735-smoke.cjs` (thêm `V735_DOMS=<thư mục DOM thật>`):

- SQL (PostgreSQL 17, DB như production sau V703): chỉ element 1823 đổi, không apply lại được, bản gỡ trả về như cũ. 5/5.
- Chromium, chạy nguyên code block 2871 production: câu tiếng Anh trong hộp → FB02 sau 3,5 giây (bản cũ FB42 ở giây 60); câu tiếng Việt giữ như V673; câu tiếng Anh khách tự gõ trong bài hoặc ở bài khác trên trang không bị nhận nhầm.
- 26 DOM thật (yêu cầu 61, 66–69, 75–80, 91, 92): 3 DOM của yêu cầu 78 chuyển FB42 → FB02, 23 DOM còn lại cho kết quả y như element cũ.

## Phần FB42 còn lại (chưa sửa, chưa rõ nguyên nhân)

Đo 04/12 11:36 → 08/12 09:25 VN: 105 FB42. Theo ảnh + DOM:

- Đăng bằng Page vào nhóm Page chưa vào (tổ chức 1421, 3/4 DOM): nút Đăng bấm được, Facebook không làm gì.
- Đăng bằng Page vào nhóm đã vào (tổ chức 215, 3 DOM): trang nhóm ghi 72 / 76 / 260 bài của Page đang chờ quản trị viên duyệt; chưa biết lượt FB42 có tạo thêm bài chờ duyệt không.
- Tài khoản giao diện tiếng Anh, đã vào nhóm, không chữ nào (tổ chức 678, 2201).
- Tài khoản chưa vào nhóm (tổ chức 232, 2163).
