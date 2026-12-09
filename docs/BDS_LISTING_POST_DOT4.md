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
4. **Bỏ ô xác nhận** "Tôi có quyền đăng lại các tin từ nguồn này".
5. **Tin mới = mọi tin chưa lấy**, không cần là tin đăng hôm nay: lần lấy đầu lấy cả các tin đang có trên trang (mới nhất trước, theo số tin mỗi
   lượt / mỗi ngày), các lượt sau lấy tiếp tin chưa lấy, không lấy trùng. (Thay ý "lấy tin mới nhất trong ngày" của yêu cầu ban đầu.)
6. Câu cho khách: dùng bản nháp (mục 5), trừ ô xác nhận đã bỏ.

## 4. Đã làm (09/12/2026, nhánh `claude/bds-listing-post`, commit trên máy, chưa đẩy)

Khác đề xuất mục 2: "Kiểm nguồn" chỉ báo kết quả, **không chặn lưu** (form chỉ chặn luật biết sẵn: link, tài khoản, số, giờ, xác nhận, cài đặt đăng
bắt buộc của trang đích; không có ô xác nhận); một nguồn một link; tin chờ duyệt nằm trong form của nguồn, chưa có "sửa tin trước khi duyệt".

- **DB** [V748](../migrations/migration_v748_listing_post_sources.sql) (+ [gỡ](../migrations/rollback_v748_listing_post_sources.sql); **chưa apply**, có DDL nên
  apply ngoài giờ làm việc; cần V738): bảng `private.auto_listing_sources` (nguồn: link, cài đặt, lượt kế, giữ chỗ lượt 20 phút, vòng chia tài khoản),
  `private.auto_listing_source_items` (sổ tin đã lấy, khoá `<trang>:<mã tin>` không trùng, xoá sau 180 ngày); RPC phiên Desktop
  `aka_agent_listing_source_v1` (save / get / update / run_now / due / seen / item_save / run_done / items / item_mark). Tin lấy về (chờ duyệt / tự đăng)
  thành tin gốc trong `auto_listing_posts` (`source = 'copy'`, khoá `source:<nguồn>:<khoá tin>`, nhóm của nguồn). Kiểm
  `LC_ALL=C CHAT_REPO=… node scripts/listing-post/v748-smoke.cjs` (62).
- **Đọc trang nguồn** [listingSourcePage.ts](../src/main/services/listingSourcePage.ts) + `readListingSourceList`
  ([listingLinkReader.ts](../src/main/services/listingLinkReader.ts)): cửa sổ ẩn chỉ đọc như đọc link. Mua Bán đọc dữ liệu Next.js, Nhà Tốt trang cá nhân
  hỏi API công khai `gateway.chotot.com` (không gửi cookie, ngày đăng gốc `orig_list_time`), các trang khác đọc link tin + chữ ngày trên thẻ tin.
  Bộ đọc tin trả thêm ngày đăng và mô tả của tin (sửa ảnh Cafeland của trang môi giới).
- **Lượt lấy tin** [listingSourceService.ts](../src/main/services/listingSourceService.ts) `runListingSourceOnce`, bộ hẹn giờ
  [listingSourceWatcher.ts](../src/main/services/listingSourceWatcher.ts) (hỏi DB nguồn đến giờ, lượt kế 1–30 phút theo giờ DB; tắt khi tổ chức không bật
  đăng tin / đăng xuất / thoát app): đọc danh sách → bỏ tin đã lấy (sổ của nguồn) → xếp mới nhất trước (trang ghi lúc đăng cho mọi tin thì theo lúc
  đăng, không thì theo thứ tự trang) → mở từng tin (tối đa 25 tin mỗi lượt) → tiêu đề / mô tả giữ nguyên của nguồn (chỉ cắt cho vừa từng trang, lưu
  `siteOverrides` trong tin gốc), các ô
  khác AI đọc, ảnh nhà + ảnh có dấu (bỏ ảnh giấy tờ), không quá số ảnh tối đa của trang đích → kiểm theo từng trang đích như form nhập tay → giao lần
  lượt cho một tài khoản mỗi trang → chờ duyệt, hoặc tự đăng (thêm dòng `listing:<mã tin gốc>` vào chiến dịch của tài khoản, bật chạy khi hệ thống có tự
  đăng). Tin không đọc được lần này không ghi sổ (lượt sau thử lại).
- **Bộ chạy đăng tin** ([listingPostTarget.ts](../src/main/engineAdapters/web/listingPostTarget.ts)): chiến dịch nguồn (`extra_settings.listingPost.source`)
  lấy tin gốc theo mã của dòng data, giá trị riêng của trang lấy từ tin gốc.
- **Giao diện**: nút "Đăng tin BĐS" chọn Nhập tin / Copy từ nguồn ([ListingEntryMenu.tsx](../src/renderer/src/components/ListingPost/ListingEntryMenu.tsx));
  form [ListingSourceFormModal.tsx](../src/renderer/src/components/ListingPost/ListingSourceFormModal.tsx) (tạo, xem / đổi cài đặt, tạm dừng, lấy tin ngay,
  tin chờ duyệt: Xem / Duyệt / Bỏ / Duyệt tất cả); mở / sửa / nhân bản chiến dịch nguồn ở danh sách chiến dịch thì vào form này.
- **Kiểm** (đều đạt 09/12): `node scripts/listing-post/source-logic-smoke.cjs` (11), `node scripts/listing-post/source-list-electron-smoke.cjs` (12, trang giả
  6 trang trong Electron), `node scripts/listing-post/source-service-smoke.cjs` (11, mã thật của dịch vụ, giả trang / AI / DB theo luật V748),
  `node scripts/listing-post/runner-smoke.cjs` (138, có 2 ca chế độ nguồn), `node scripts/listing-post/run-source-form-ui-smoke.cjs` (4 ca giao diện),
  hai typecheck, `electron-vite build`; bài cũ đạt lại (form nhập tin 11, logic 246, link reader 17, theo dõi duyệt 16).
- **Chưa làm**: apply V748; chạy với trang nguồn thật và tài khoản thật; build Desktop.
- **Giới hạn đã biết**: Mua Bán (bán nhà) đòi "Diện tích đất" và Guland (nhà riêng) đòi "Thời gian đã xây" nhập riêng cho trang, tin nguồn không có
  hai ô này nên các tin đó không đăng lên hai trang này (ghi lý do ở tin). Lần lấy đầu với trang nhiều tin: tin cũ có sẵn cũng được lấy dần (theo số
  tin mỗi ngày). Tin không đọc được (mạng, AI lỗi) không ghi sổ, lượt sau thử lại.

## 5. Câu cho khách (anh duyệt bản nháp 09/12/2026, bỏ ô xác nhận)

Sau khi đổi sang "tin mới = tin chưa lấy" (mục 3.5), sửa chữ cho đúng nghĩa, **chờ anh duyệt lại**: lời giới thiệu "Mỗi ngày aka lấy các tin mới của
trang, không lấy lại tin đã lấy.", ghi chú "Lấy tin mới nhất trước, không lấy lại tin đã lấy. Tin thiếu thông tin cho trang nào thì không đăng lên trang
đó.", menu "Dán link trang tin của bạn, mỗi ngày aka lấy tin mới.", lượt không có tin "Lượt …: không có tin mới.", kết quả kiểm nguồn "Đọc được N tin
trên trang." Bỏ: câu "Không phải tin đăng hôm nay", nhãn "Không phải tin hôm nay", câu ô xác nhận.

`LISTING_SOURCE_TEXT` ([listingSource.ts](../src/shared/listingSource.ts)), `LISTING_SOURCE_FORM_TEXT` và `listingSourceRunSummary`
([ListingSourceFormModal.tsx](../src/renderer/src/components/ListingPost/ListingSourceFormModal.tsx)), `LISTING_SOURCE_STATUS_LABELS`, menu "Đăng tin BĐS".
