# Đăng tin BĐS, đợt 4: Copy từ nguồn (09/12/2026)

Anh yêu cầu ("apply xong rồi làm phần copy từ nguồn đi"; "Người dùng dán link. Hệ thống xác thực thông tin nguồn có đủ thông tin đăng. Cách lấy:
lấy thông tin mới nhất trong ngày, ko lấy trùng"). Khung đã chốt 06/12/2026 ở mục 4 và 9a của [phương án](BDS_LISTING_POST_PLAN.md):

- Link danh sách tin trên 6 trang BĐS (chưa nhận Facebook / nơi khác); chỉ nguồn của chính khách, có ô cam kết "Tôi có quyền đăng các tin từ nguồn này".
- Mặc định tin lấy về nằm chờ khách duyệt, có lựa chọn "Tự đăng không cần duyệt".
- Lịch hằng ngày, có thể nhiều khung giờ; mỗi lượt lấy tin có ngày đăng là hôm nay, bỏ tin đã lấy (sổ theo nguồn, giữ 180 ngày).
- Liên hệ luôn là của tài khoản đăng; nhiều tài khoản cùng trang thì mỗi tin giao cho một tài khoản; giới hạn số tin mỗi lượt / mỗi ngày do khách đặt.
- AI chỉ chỉnh tiêu đề / mô tả cho vừa giới hạn từng trang, không viết lại tự do. Tin thiếu thông tin bắt buộc thì bỏ qua, ghi lý do.

## 1. Trang danh sách tin của 6 trang (xem trang thật 09/12/2026, chỉ đọc)

| Trang | Link nguồn của một người đăng | Ngày đăng | Ảnh của tin |
|---|---|---|---|
| Nhà Tốt | `chotot.com/user/<mã>` (mọi người đăng đều có). Danh sách tin lấy qua `gateway.chotot.com/v1/public/ad-listing?account_id=<số>` | Dữ liệu tin có ngày đăng gốc (`orig_list_time`); `list_time` / "N phút trước" là lúc đẩy tin gần nhất | Không đóng dấu |
| Mua Bán | `muaban.net/trang-ca-nhan/<mã>` | Dữ liệu tin có `created_at` (tạo tin) và `publish_at` (lần làm mới) | Không đóng dấu |
| Cafeland | `nhadat.cafeland.vn/moi-gioi/<tên>.html` (thành viên) | "Ngày đăng: 09-12-2026" | Không đóng dấu (mẫu 1 tin) |
| Guland | Chỉ môi giới có trang (`guland.vn/moi-gioi/...`); người thường chỉ có số liên hệ | "Cập nhật N phút trước" | Không đóng dấu |
| Batdongsan | Chỉ môi giới chuyên nghiệp có trang (`/nha-moi-gioi/...`); người thường không có trang công khai | Danh sách "Đăng hôm nay"; tin "Ngày đăng 09/12/2026" | **Đóng dấu**: tệp công khai chỉ có bản `…_wm.jpg`, bản không dấu trả 404 |
| Alonhadat | Không có trang công khai cho người thường (chỉ mục Nhà môi giới) | "Ngày đăng: Hôm nay" | **Logo Alonhadat** trên ảnh |

Hệ quả:

- Nguồn đọc được công khai chắc chắn: trang cá nhân Nhà Tốt, Mua Bán; trang thành viên Cafeland; trang môi giới Guland / Batdongsan.
- Ảnh của tin trên Batdongsan và Alonhadat mang dấu của trang đó, mà 6 trang đều cấm ảnh có logo / dấu của nơi khác: tin copy từ hai trang này sẽ
  không có ảnh dùng được.
- Tài khoản Website của khách trong app đã đọc được "Quản lý tin" của chính mình trên cả 6 trang (bộ theo dõi duyệt, `listingReviewPage.ts`): là nguồn
  thứ hai không cần trang công khai.

## 2. Cách làm đề xuất

1. Form Đăng tin BĐS thêm chế độ "Copy từ nguồn" cạnh nhập tay: dán 1–5 link nguồn, ô cam kết, chọn trang đích + tài khoản như nhập tay, duyệt / tự
   đăng, số tin tối đa mỗi lượt / mỗi ngày, lịch hằng ngày (giờ chạy).
2. "Kiểm nguồn" ngay trong form (tiến trình chính, cửa sổ ẩn như đọc link): mở link, đọc danh sách tin, lấy tối đa 3 tin mới nhất, đọc từng tin bằng bộ
   đọc link sẵn có + AI đọc (như aka nhập liệu), đổi sang trường của từng trang đích rồi báo: đọc được không, hôm nay có bao nhiêu tin, mấy tin đủ cho
   từng trang, thiếu gì nhiều nhất. Không đọc được / không tin nào đủ thì không cho lưu.
3. Lưu: một nhóm như nhập tay (mỗi tài khoản một chiến dịch `web_post_<trang>`, chưa có tin) + dòng nguồn trong DB (link, cài đặt, lịch).
4. Mỗi lượt theo lịch (app Desktop đang mở): đọc nguồn, lấy tin ngày đăng hôm nay chưa có trong sổ, đọc + AI, dựng tin gốc, giao lần lượt cho tài
   khoản đích, thêm dòng data vào chiến dịch của tài khoản đó: chờ duyệt (tạm dừng) hoặc chờ đăng (tự đăng). Tin thiếu thì ghi vào lịch sử chạy kèm lý do.
5. "Tin chờ duyệt" ở chi tiết nhóm: xem tin, Duyệt / Bỏ / Duyệt tất cả, sửa tin trước khi duyệt bằng form sửa tin sẵn có.
6. DB: bảng nguồn + sổ tin đã lấy (180 ngày) + lệnh mới trong `aka_agent_listing_post_v1`; có DDL và thay hàm nên apply ngoài giờ làm việc.

## 3. Anh chốt 09/12/2026 (qua hộp chọn)

1. Loại nguồn: **chỉ link dán vào** (trang cá nhân / trang môi giới công khai); không lấy "Quản lý tin" của tài khoản trong app.
2. Ảnh: **cứ lấy ảnh của tin nguồn**, kể cả ảnh có dấu / logo của trang nguồn (Batdongsan `_wm`, Alonhadat).
3. Trang đích trùng trang nguồn: **cho phép**.
