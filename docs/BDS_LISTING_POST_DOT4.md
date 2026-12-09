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
- **Kiểm** (đều đạt 09/12, sau chạy thật): `node scripts/listing-post/source-logic-smoke.cjs` (11), `node scripts/listing-post/source-list-electron-smoke.cjs` (15, trang giả
  6 trang trong Electron), `node scripts/listing-post/source-service-smoke.cjs` (13, mã thật của dịch vụ, giả trang / AI / DB theo luật V748),
  `node scripts/listing-post/runner-smoke.cjs` (138, có 2 ca chế độ nguồn), `node scripts/listing-post/run-source-form-ui-smoke.cjs` (4 ca giao diện),
  hai typecheck, `electron-vite build`; bài cũ đạt lại (form nhập tin 11, logic 246, link reader 18, theo dõi duyệt 16, sửa tin 15, V748 trên PostgreSQL 62).
- **V748 đã apply akachat 19:38:48 VN 09/12/2026** theo yêu cầu ("tự test thật đi, dừng ở bước click đăng là được"; sổ `20261209123848`, md5 sổ = file
  `5a7db663…`, không apply lại; biên nhận `migrations/snapshots/listing-post-v748/apply-receipt.json`).
- **Chưa làm**: build Desktop.

## 6. Chạy thật bằng app dev, dừng trước nút đăng (09/12/2026, 19:40–20:10 VN)

App dev với `AKA_LISTING_POST_STOP_BEFORE_SUBMIT=1`, nhân viên 4, tài khoản Website thử của 6 trang; nguồn là trang công khai của người đăng khác
(không ghi link ở đây). Không tin nào được gửi.

| Nguồn | Đọc được | Kết quả |
|---|---|---|
| Trang cá nhân Nhà Tốt (1 tin) | 1 tin | Chờ duyệt → duyệt → Nhà Tốt, Alonhadat điền xong form, dừng trước nút đăng; Batdongsan dừng ở bước phí 68.250 đ (WP03, tài khoản thử hết tin miễn phí); Cafeland bỏ (thiếu phường theo địa chỉ mới), Guland bỏ (thiếu "Thời gian đã xây"). Lượt thứ hai không lấy lại tin cũ. |
| Trang cá nhân Mua Bán (49 tin BĐS, chế độ Tự đăng) | 49 tin | Lấy 2 tin vào hàng đăng ngay, bỏ 2 tin thiếu thông tin cho mọi trang (có lý do từng trang); Nhà Tốt, Cafeland điền xong form, dừng trước nút đăng. |
| Trang thành viên Cafeland | 24 tin | Kiểm nguồn: tin mẫu đủ cho Cafeland, thiếu cho trang khác (giá thoả thuận, địa chỉ mới). |
| Trang môi giới Guland (`/tin-da-dang-<mã>/mua-ban-bat-dong-san`) | 45 tin | Kiểm nguồn: tin mẫu tự mâu thuẫn giá ("1,35 tỷ" / "1 tỷ 1") nên AI để trống giá; ảnh duy nhất là ảnh sổ nên bỏ. Đúng. |
| Trang môi giới Batdongsan (`/<tên>-ib<mã>`) | 10 tin | Kiểm nguồn (sau bản sửa 3): tin mẫu đủ cho Nhà Tốt, Batdongsan. |

Lỗi tìm ra và sửa (bài kiểm cập nhật theo từng lỗi):

1. Nhà Tốt ghi cả `size` (diện tích đất = ngang × dài) lẫn `living_size` cùng nhãn "Diện tích sử dụng": AI gặp hai số cùng tên, bỏ trống diện tích,
   tin bị báo thiếu diện tích ở cả 5 trang. Bộ đọc tin (`listingLinkPage.ts`) gọi `size` là "Diện tích đất" khi có cả hai. Dùng chung cho đọc link ở
   form nhập tin.
2. Trang cá nhân Mua Bán chỉ đưa sẵn tin của chuyên mục đầu (trang thật: "Đối tác", 3 tin), tin BĐS chỉ tải khi bấm thẻ "Bất động sản": bộ đọc nguồn
   hỏi API của trang `listing/v1/classifieds/agent-listing?user_id=…&category_id=33` (20 tin mỗi lượt, tối đa 3 lượt); mẫu link tin Mua Bán chỉ nhận
   `/bat-dong-san/…` (trước nhận cả tin việc làm, xe…).
3. Batdongsan: bước xác minh Cloudflare trả mã 403 rồi tự chuyển sang trang thật, mà bộ đọc báo "Trang báo lỗi 403" ngay; nay chưa xét mã lỗi khi
   trang còn đang tải / đang xác minh. Copy từ nguồn mở trang nguồn và từng tin bằng hồ sơ tài khoản Website của đúng trang nguồn (nếu khách chọn tài
   khoản đó để đăng), như đọc link ở form.
4. Tự đăng: tin mới vào thì bật lại mọi chiến dịch đang tạm dừng, kể cả chiến dịch dừng vì lỗi cần khách sửa (chạy thử: WP06) hoặc khách tự tạm
   dừng; chiến dịch chạy lại tin lỗi rồi dừng, tin mới không tới lượt. Nay chỉ bật chiến dịch tạm dừng với ghi chú "Chờ tin lấy từ nguồn." (lúc lưu
   nguồn); chiến dịch khác giữ nguyên, tin mới nằm chờ tới khi khách bấm Tiếp tục. Duyệt tin cũng theo luật này.
5. Khách xoá hết chiến dịch của nguồn thì nguồn vẫn lấy tin mỗi ngày (đọc trang, gọi AI, tải ảnh) mà không đăng đi đâu: lượt lấy tin thấy nhóm không
   còn chiến dịch thì tắt nguồn.

Còn lại (chưa sửa, chờ anh):

- Tin bị bỏ qua chỉ hiện "Tin thiếu thông tin cho mọi trang đã chọn." trong form nguồn; lý do từng trang (đã lưu ở `siteIssues`) chưa hiện. Đã làm
  (mục 7).
- Chạy thử để lại tin nháp trên tài khoản thử (Cafeland tự lưu nháp từ bước 1, Batdongsan lưu nháp khi bấm Tiếp tục): đã xoá theo yêu cầu ("Xoá
  nháp thử") 20:2x VN 09/12, Cafeland 73 nháp, Batdongsan 37 nháp, đều tạo ngày 09/12 từ các lượt chạy thử đợt 3 / 4; danh sách nháp của cả hai về 0.
- Dữ liệu thử đã dọn trong app: 2 nguồn tắt, 8 chiến dịch xoá mềm; tin gốc 144–146 và ảnh đã tải lên kho giữ nguyên.
- **Giới hạn đã biết**: Mua Bán (bán nhà) đòi "Diện tích đất" và Guland (nhà riêng) đòi "Thời gian đã xây" nhập riêng cho trang, tin nguồn không có
  hai ô này nên các tin đó không đăng lên hai trang này (ghi lý do ở tin). Lần lấy đầu với trang nhiều tin: tin cũ có sẵn cũng được lấy dần (theo số
  tin mỗi ngày). Tin không đọc được (mạng, AI lỗi) không ghi sổ, lượt sau thử lại.

## 5. Câu cho khách (anh duyệt bản nháp 09/12/2026, bỏ ô xác nhận)

Sau khi đổi sang "tin mới = tin chưa lấy" (mục 3.5), sửa chữ cho đúng nghĩa, **anh duyệt lại nguyên văn cả 5 câu 09/12/2026 (qua hộp chọn)**: lời giới thiệu "Mỗi ngày aka lấy các tin mới của
trang, không lấy lại tin đã lấy.", ghi chú "Lấy tin mới nhất trước, không lấy lại tin đã lấy. Tin thiếu thông tin cho trang nào thì không đăng lên trang
đó.", menu "Dán link trang tin của bạn, mỗi ngày aka lấy tin mới.", lượt không có tin "Lượt …: không có tin mới.", kết quả kiểm nguồn "Đọc được N tin
trên trang." Bỏ: câu "Không phải tin đăng hôm nay", nhãn "Không phải tin hôm nay", câu ô xác nhận.

`LISTING_SOURCE_TEXT` ([listingSource.ts](../src/shared/listingSource.ts)), `LISTING_SOURCE_FORM_TEXT` và `listingSourceRunSummary`
([ListingSourceFormModal.tsx](../src/renderer/src/components/ListingPost/ListingSourceFormModal.tsx)), `LISTING_SOURCE_STATUS_LABELS`, menu "Đăng tin BĐS".

## 7. Tin nguồn thiếu ô riêng của trang, có SĐT (anh chốt 09/12/2026 qua hộp chọn, "làm 3 mục đi")

Từ 5 tin lấy được ở lượt chạy thật (mục 6), tin bị bỏ khỏi một trang chủ yếu vì trang đòi ô chỉ trang đó có (Guland "Thời gian đã xây", Cafeland
"Thời hạn thuê tối thiểu" / "Số người tối đa", Mua Bán bán nhà "Diện tích đất"), Alonhadat cấm SĐT, Cafeland chỉ nhận phường mới. Anh chốt:

| Việc | Chốt |
|---|---|
| Tin nguồn có SĐT, trang đích cấm SĐT (Alonhadat tiêu đề + nội dung, Batdongsan / Nhà Tốt tiêu đề) | Bỏ số điện thoại khi đăng lên trang đó, chữ khác giữ nguyên |
| Ô riêng của trang | AI lấy khi tin nguồn ghi rõ (không đoán); không có thì không đăng lên trang đó như cũ |
| Phường cũ / mới | Giữ như cũ: không tự đổi |
| Lý do không đăng của tin nguồn | Bỏ đuôi "Nhập ở phần …" / "Chọn ở phần …" (khách không nhập được cho tin nguồn) |

Đã làm (nhánh `claude/bds-listing-post`, commit trên máy):

- **Bỏ SĐT** (`stripListingPhones`, `fitListingTextForSite` ở [listingSource.ts](../src/shared/listingSource.ts)): chỉ bỏ số đúng dạng SĐT (0 / 84 /
  +84 rồi 9–10 chữ số, cách bằng khoảng trắng / chấm / gạch / ngoặc), không bỏ số nằm trong số dài hơn ("10.000.000.000" là giá). Chữ vẫn bị trang
  coi là SĐT thì để nguyên, bộ kiểm báo như form nhập tay. Tin gốc giữ nguyên, giá trị riêng của trang lưu ở `siteOverrides`.
- **Ô riêng của trang**: AI đọc tin ghi thêm dữ kiện `landArea`, `builtYear`, `builtYears`, `minLeaseTerm`, `maxOccupants` vào `facts` khi dữ liệu
  ghi rõ (lời dặn [read.system.md](../scripts/listing-post/prompts/read.system.md), khuôn `LISTING_READ_AI_SCHEMA`); `normalizeReadResult` tách thành
  `siteFacts` (AI điều phối không thấy, form nhập tay chưa dùng). Copy từ nguồn điền ô riêng của trang đích (`listingSourceSiteFactOverrides`,
  bảng `LISTING_SITE_FACT_TARGETS`: Mua Bán `landArea`, Guland `builtYears` (không có thì năm nay − năm xây, ít nhất 1), Cafeland `minLeaseTerm` /
  `maxOccupants`) chỉ khi đoạn trích dẫn nằm nguyên văn trong tin nguồn, hai dữ kiện khác giá trị thì bỏ, chỉ ô đang dùng theo loại tin.
- **Lý do không đăng**: `listingSourceIssueText` bỏ đuôi chỉ chỗ nhập; tin trong "Tin lấy gần đây" (bị bỏ, đã vào hàng đăng, đã duyệt) hiện lý do
  từng trang như tin chờ duyệt ("Không đăng lên <trang>: …").
- **[V749](../migrations/migration_v749_listing_post_read_site_facts.sql)** (**đã apply akachat 20:43:36 VN 09/12/2026** theo yêu cầu ("Apply V749"; sổ `20261209134334`, md5 sổ = file `ab3cb81a…`, không apply lại; [biên nhận](../migrations/snapshots/listing-post-v749/apply-receipt.json)); chỉ dữ liệu, không DDL; sinh bằng `node
  scripts/build-v749-sql.cjs`, + bản gỡ): sửa lời dặn + khuôn JSON của `ai_form_configs` `listing.post.read`; preflight đòi lời dặn đúng md5 đang
  chạy (`8fc30551…`, đọc production 09/12) và khuôn bằng khuôn V738 (đã so trên production). Chưa apply thì AI không trả dữ kiện ô riêng, Copy từ
  nguồn chạy như trước (vẫn bỏ SĐT, vẫn bỏ đuôi câu lý do).
- **Kiểm**: `source-logic-smoke.cjs` 16, `source-service-smoke.cjs` 15 (tin có SĐT + diện tích đất; trích dẫn không có trong nguồn thì không điền),
  `run-source-form-ui-smoke.cjs` 4 ca, `LC_ALL=C CHAT_REPO=… node scripts/listing-post/v749-smoke.cjs` 20 (apply, chặn chạy lại, chặn khi lời dặn /
  khuôn khác, gỡ về đúng bản cũ, khuôn mới qua bộ so khuôn của app), V738 95 (sửa: khuôn V738 = khuôn hiện tại bỏ field ô riêng), V740 135, V748 62,
  bộ chạy 138, logic 246, hai typecheck, build. Mô hình thật (Sonnet 5.5 qua pg_net, lời dặn mới trong repo, 6 tin mẫu × 2 lần): đọc đúng diện tích
  đất, năm xây, số năm đã xây, "tối thiểu 1 năm" = 12 tháng, "tối đa 2 người"; tin không ghi thì không thêm.


## 8. Kiểm đăng nhập tài khoản Website (anh: "Làm phương án", 09/12/2026)

Trước đây tài khoản Website lúc tạo luôn ghi "đã đăng nhập" và không ai kiểm lại, nên khách chỉ biết bị đăng xuất khi chiến dịch báo WP01.

- [websiteLoginWatcher.ts](../src/main/services/websiteLoginWatcher.ts), nối ở `listingReviewHost.ts` (`createDesktopWebsiteLoginWatcher`), bật cùng điều kiện với theo dõi duyệt tin (`webPostEnabled`). Chỉ kiểm tài khoản Website có `web_site`, đang bật, không đang chạy chiến dịch.
- Mỗi lần kiểm mở trang quản lý tin của trang trong cửa sổ ẩn bằng hồ sơ trình duyệt của tài khoản (áp proxy trước), chạy script chỉ đọc `listingLoginScript` ([listingReviewPage.ts](../src/main/services/listingReviewPage.ts)), không bấm gì, không đụng tab Trình duyệt của khách. Cách nhận biết đăng nhập giống script đọc trạng thái duyệt: Batdongsan API `listing-search`, Nhà Tốt cookie `privateToken` + API `theia`, Mua Bán `localStorage.token` + API `my-classifieds`, Cafeland trang tài khoản, Guland link "Tin đã đăng", Alonhadat lệnh 10.
- Nhịp: kiểm lần đầu 1 phút sau khi đăng nhập app; tài khoản đã đăng nhập 30 phút một lần, chưa đăng nhập 5 phút một lần; tối đa 3 tài khoản mỗi lượt. Hạ "chưa đăng nhập" chỉ khi hai lần liền (cách 1 phút) thấy trang đòi đăng nhập; trang đòi xác minh (Cloudflare), chưa tải xong, lỗi mạng thì không đổi. Thấy đã đăng nhập thì nâng lại ngay.
- Gọi DB: `listAccounts` khi có tài khoản tới hạn, chậm nhất 5 phút một lần; `updateAccount` khi trạng thái đổi (ghi nhật ký tài khoản; trigger DB có sẵn gửi thông báo "tài khoản bị đăng xuất" cho khách bật loại đó và tin nhắc A2 của Trợ lý aka khi tài khoản đang giữ chiến dịch). Bộ lập lịch đã bỏ qua tài khoản chưa đăng nhập, khách đăng nhập lại thì chiến dịch chạy tiếp ở lần kiểm sau.
- Menu chuột phải tài khoản Website có "Kiểm tra đăng nhập" (IPC `account:check-website-login`, kiểm ngay một lần, đổi trạng thái theo kết quả). 4 câu báo anh duyệt nguyên văn 09/12/2026 (`websiteLoginCheckText` ở `src/shared/listingPostReview.ts`):
  - `✅ {tài khoản}: Đã đăng nhập {trang}`
  - `❌ {tài khoản}: Chưa đăng nhập {trang}. Mở tab Trình duyệt của tài khoản, đăng nhập {trang} rồi kiểm tra lại.`
  - `❌ {tài khoản}: {trang} đang đòi xác minh. Mở tab Trình duyệt của tài khoản để xác minh rồi kiểm tra lại.`
  - `❌ {tài khoản}: Chưa kiểm tra được đăng nhập {trang}. Vui lòng thử lại sau.`
- Kiểm: `node scripts/listing-post/website-login-smoke.cjs` (15: chọn tài khoản, nhịp, hai lần liền mới hạ, bấm kiểm ngay, script Batdongsan / Nhà Tốt / Mua Bán với API giả), `node scripts/listing-post/review-page-electron-smoke.cjs` (thêm ca kiểm đăng nhập Cafeland / Guland / Alonhadat / Cloudflare trên trang giả). Trang thật 09/12: hồ sơ trống ra "chưa đăng nhập" cả 6 trang (1–6 giây); 6 tài khoản thử của anh qua app dev ra "đã đăng nhập" (1,4–3 giây), không ghi gì; bấm "Kiểm tra đăng nhập" trên giao diện ra đúng câu 1; ghi "chưa đăng nhập" bằng vai trò Desktop thử trong giao dịch tự huỷ (DB nhận).
- Thử thật lại bằng app dev 09/12/2026 21:14–21:24 VN (anh: "test thử thật lại đi"), ghi cửa sổ ẩn qua CDP:
  - vòng kiểm tự chạy 1 phút sau khi đăng nhập app: lượt 1 lúc 21:15:55 mở Mua Bán / Guland / Cafeland, lượt 2 lúc 21:17:00 mở Alonhadat / Nhà Tốt / Batdongsan; 6 tài khoản vẫn "đã đăng nhập", không ghi gì vào DB; lượt kế 5 phút sau (21:22).
  - tài khoản Guland tạm 14551 (hồ sơ trống, lúc tạo app vẫn ghi "đã đăng nhập"): vòng kiểm thấy trang đòi đăng nhập lúc 21:22:05, kiểm lại 21:23:06, hạ "chưa đăng nhập" lúc 21:23:07; nhật ký tài khoản có dòng "Trạng thái đăng nhập: đã đăng nhập → chưa đăng nhập" (desktop); bấm "Kiểm tra đăng nhập" ra đúng câu 2. Đã xoá (xoá mềm).
  - nâng lại: đặt tạm tài khoản thử Guland 14491 về "chưa đăng nhập" trong DB, bấm "Kiểm tra đăng nhập" ra câu 1, app ghi "đã đăng nhập" lúc 21:23:47 (nhật ký "chưa đăng nhập → đã đăng nhập").
- Thông báo Web từng ghi "Tài khoản web đã đăng xuất" vì `PLATFORM_LABELS` của `apps/api/src/modules/notifications/notifications.render.ts` (akaAgentWebApp) chưa có `web`: đã sửa thành "Website" trên nhánh akaAgentWebApp `claude/notification-web-platform-label` (từ `dev_1`, commit `887a23ea`, kèm bài kiểm), chưa đẩy / chưa deploy API Web.

## 9. Chạy thật Copy từ nguồn sau V749 (anh: "Chạy thật Copy từ nguồn", 09/12/2026 21:30–22:30 VN)

App dev (`AKA_LISTING_POST_STOP_BEFORE_SUBMIT=1`, dừng trước nút đăng), nguồn là trang cá nhân Mua Bán, 6 tài khoản thử của anh.

- **Ô riêng của trang**: tin bán nhà 71415767 điền "Diện tích đất 35" cho Mua Bán (`siteOverrides.muaban.landArea`). Tin không ghi năm xây / số phòng ngủ / thời hạn thuê thì không đăng lên Guland / Nhà Tốt / Cafeland, đúng chốt.
- **AI đọc tin chưa ổn định** (đã sửa lời dặn, mục 10): tin 71413746 ("Diện tích: 100m² x 4 tầng", tiêu đề "DTSD 323 m2") hai lần AI để trống diện tích nên bị bỏ ở cả 6 trang; tin 71429608 ("85 m2 x2 tầng 170 m2") lần đầu bỏ trống, lần sau đọc được; tin 71408341 một lần thiếu loại BĐS. Hướng sửa: lời dặn đọc "N m² x K tầng" là diện tích N, DTSD / tổng sàn là diện tích sử dụng (migration lời dặn mới + chạy bộ mẫu).
- **Bỏ SĐT, sửa trong app** (commit `b47af43b`):
  - dòng chỉ còn nhãn liên hệ thì bỏ cả nhãn: trước còn sót "LH: -", "Liên hệ :". Tin thật: "…Miễn trung gian, Tel. 0912. 010. 638" thành "…Miễn trung gian"; dòng "Liên hệ : 070. 818. 9999" bỏ hẳn; "LH: anh Quốc, Tel. 0913…" thành "LH: anh Quốc".
  - Batdongsan: nội dung có số lạ thì trang mở hộp "SĐT chưa xác thực" (số không phải số đã xác thực của tài khoản) và không cho sang bước 2. Tin nguồn nay bỏ SĐT ở nội dung khi đăng lên Batdongsan (`SOURCE_STRIP_PHONE_FIELDS`). Tin nhập tay vẫn giữ nguyên.
- **[V750](../migrations/migration_v750_listing_post_nhatot_bds_run_fixes.sql)** (**đã apply akachat 22:19:43 VN 09/12/2026** theo yêu cầu ("Apply rồi chạy lại"); sổ `20261209151943`, md5 sổ = file `96dac919…`, không apply lại; [biên nhận](../migrations/snapshots/listing-post-v750/apply-receipt.json); chỉ dữ liệu, 4 block):
  - Nhà Tốt: hộp "Chọn địa chỉ" không mở trong cửa sổ chạy ngầm (WP05 "address_modal", 2/2 lần). Bấm ô nay phát kèm `focus` / `focusin`. Gắn công cụ gỡ lỗi (CDP) vào cửa sổ thì hộp vẫn mở bình thường, nên chạy thử qua CDP không thấy lỗi; phải chạy qua bộ chạy của app mà không gắn CDP mới lộ.
  - Nhà Tốt: nút "Bạn là" (Cá nhân / Môi giới) vẽ sau các ô đặc điểm, đọc ngay thì chưa có (WP05 "posterType:no_chip"). Nay chờ tới 5 giây.
  - Batdongsan: hộp "SĐT chưa xác thực" trả câu của trang thành WP04 "Trang không nhận tin: Nội dung tin đăng chứa SĐT chưa xác thực. Vui lòng xác thực hoặc xoá SĐT … để tiếp tục đăng tin." (trước là WP05 "continue_2").
- **Chạy lại sau V750** (nguồn 5, Nhà Tốt + Batdongsan):
  - Nhà Tốt điền xong cả form, dừng ở nút đăng; lần này không gắn CDP.
  - Batdongsan với tin cho thuê nhà Nam Ngư (lần trước vướng hộp SĐT) qua bước 2 tới bước phí, dừng WP03 (56.850 đ, tài khoản thử hết tin miễn phí).
  - Mua Bán báo WP10 (tài khoản thử hết lượt miễn phí hôm nay).
  - Cafeland điền xong, dừng ở nút đăng.
- **Kiểm**:
  - `source-logic-smoke.cjs` 16, `source-service-smoke.cjs` 15, `blocks-electron-smoke.cjs` 74, hai typecheck.
  - Script V750 chạy trên trang thật: hộp SĐT ra đúng câu; bước địa chỉ Nhà Tốt 3/3.
- **Dữ liệu thử**: nguồn 1–5 đã tắt. Chiến dịch 72947 (Mua Bán, hẹn chạy tiếp 10/12) đã tạm dừng; các chiến dịch thử khác đều tạm dừng hoặc hoàn thành. Batdongsan tự lưu nháp ở bước 1 nên tài khoản thử có thêm nháp; chưa xoá.

## 10. Lời dặn AI đọc diện tích kèm số tầng (anh: "Sửa lời dặn AI", 09/12/2026)

- **Lỗi** (đọc `ai_log` của lượt chạy thật mục 9): AI đọc gặp diện tích ghi kèm số tầng thì ghi hai dòng `area` khác nhau, AI điều phối có lần hỏi lại, có lần bỏ trống.
  - Tin "85 m2 x2 tầng 170 m2" (kèm ô "Diện tích đất: 85 m²"): `area` 85 và 170.
  - Tin "Diện tích: 100m² x 4 tầng" (kèm ô "Diện tích đất: 323 m²"): `area` 323 và 100. Riêng tin này hai nguồn trong tin thật sự ghi khác nhau, nên AI điều phối hỏi lại vẫn là đúng.
- **Sửa**: thêm một dòng vào lời dặn [read.system.md](../scripts/listing-post/prompts/read.system.md). `area` là số đứng trước "x", số tầng ghi vào `floors`. Tổng các sàn / diện tích sử dụng không ghi thêm dòng `area` khi đã có diện tích đất hoặc diện tích một sàn. Tin chỉ ghi diện tích sử dụng thì vẫn ghi `area` theo số đó.
- **[V751](../migrations/migration_v751_listing_post_read_area_floors.sql)** (**đã apply akachat 22:47:55 VN 09/12/2026** theo yêu cầu ("Apply V751"); sổ `20261209154755`, md5 sổ = file `656084d3…`, không apply lại; [biên nhận](../migrations/snapshots/listing-post-v751/apply-receipt.json); sinh bằng `node scripts/build-v751-sql.cjs`; + bản gỡ):
  - Chỉ dữ liệu: đổi lời dặn của `ai_form_configs` `listing.post.read`, md5 `0e84231e…` (V749) → `363169f5…`. Khuôn JSON giữ nguyên, không DDL, không nạp lại schema PostgREST.
  - Chạy thử phần kiểm trước khi sửa trên production (chỉ đọc, 09/12 tối): đúng một dòng, lời dặn đúng md5 V749, khuôn đúng bản trong code.
  - Lời dặn V749 đóng băng ở `prompts/read.system.v749.md`. `build-v749-sql.cjs` và `v749-smoke.cjs` đọc file đó; sinh lại V749 ra đúng file đã apply.
- **Kiểm với AI thật** (Sonnet 5.5 qua `pg_net`, không ghi dữ liệu app):
  - Hai tin thật trên, mỗi lời dặn 4 lần:
    - "100m² x 4 tầng": bản cũ 4/4 lần ra hai diện tích 323 / 100, bản mới 4/4 lần ra `area` 100, `landArea` 323.
    - "85 m2 x2 tầng": bản cũ 1/4 lần ra 85 / 170, bản mới 4/4 lần ra 85.
  - Bộ chấm thêm 3 ca (`dien-tich-x-tang-tong-san`, `dien-tich-x-tang-dtsd`, `chi-co-dtsd`):
    - Bản cũ (3 lần mỗi ca): "90 m2 x3 tầng 270 m2" ra hai diện tích 2/3 lần; tin chỉ ghi DTSD bỏ trống diện tích 2/3 lần.
    - Bản mới (5 lần mỗi ca): 160/160 ô đúng, không lần nào ra hai diện tích.
  - Bộ chấm đủ 34 ca × 2 lần:
    - Ô đọc đúng 592/592, bắt lỗi cố ý 26/26, đủ để lưu 64/64, ô sai khi xong 0.
    - Còn 4 lượt thiếu số phòng ngủ căn hộ, như trước.
- **Kiểm khác**: `v751-smoke.cjs` 13, `v749-smoke.cjs` 20, `logic-smoke.cjs` 246.
- `build-v738-sql.cjs --check` báo khác ở p2 từ V749: V738 đã apply với lời dặn cũ. Không đổi gì ở bản này.

## 11. Ảnh + DOM lúc đăng tin lỗi (anh: "Làm luôn", 09/12/2026)

- Trước đây bộ chạy đăng tin (`webBlockRunner` trong `campaignScheduler.ts`) chỉ trả câu lỗi của bước, không chụp gì.
- **Nay giống engine Facebook:**
  - Tin lỗi sau khi đã chạy ít nhất một bước trên trang thì chụp ảnh trang (JPEG) và DOM cả trang. Script, style và giá trị ô ẩn bị bỏ khỏi DOM.
  - Ảnh + DOM lưu cùng kho với ảnh lỗi Facebook trên máy khách (`engine-screenshots`, giữ 14 ngày / 1 GB), cùng giới hạn: 3 lần mỗi lượt data, 5 lần mỗi mã lỗi mỗi chiến dịch mỗi giờ.
  - Mã ảnh gắn vào `auto_engine_outcomes.signal.screenshotId`, lấy về bằng yêu cầu chẩn đoán như Facebook. Tệp mô tả ghi bước lỗi (`stepKey` `web:<tên block>`), mã lỗi, câu lỗi, đường dẫn trang (bỏ tham số).
- **Không chụp:** lượt bị ngắt (tạm dừng, thoát app), lần dừng trước nút đăng của chế độ chạy thử, lỗi trước khi mở trang (tin thiếu thông tin, ảnh của tin hỏng). Lỗi thật trong lúc chạy thử thì vẫn chụp.
- **Code:** hook `captureEvidence` của `runListingPostTarget` ([listingPostTarget.ts](../src/main/engineAdapters/web/listingPostTarget.ts)), cài ở `webBlockRunner`. Quét data website dùng chung bộ chạy nhưng chưa nối.
- **Kiểm:**
  - `runner-smoke.cjs` 144 (thêm 6 ca), hai typecheck, build.
  - Chạy thật bằng app dev (chiến dịch 72971, Batdongsan, 22:58 VN): tin dừng WP03 ở bước phí. Kho có ảnh (47 KB, đúng bước 3 "Tổng tiền 56.850 đ") và DOM (38 nghìn ký tự, 0 thẻ script, 0 ô ẩn có giá trị); `auto_engine_outcomes` có mã ảnh.
  - Chưa thử gửi về bằng yêu cầu chẩn đoán (ghi DB); đường gửi dùng chung với Facebook.
