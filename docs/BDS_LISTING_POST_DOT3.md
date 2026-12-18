# Đăng tin BĐS: đợt 3 (thêm trang + đọc link + trạng thái duyệt)

Làm từ ngày 08/12/2026, theo [phương án](BDS_LISTING_POST_PLAN.md) mục 3.10–3.12, [đợt 1](BDS_LISTING_POST_DOT1.md), [đợt 2](BDS_LISTING_POST_DOT2.md).
Anh giao "Làm tiếp đợt 3", thứ tự trang anh chốt: Alonhadat → Cafeland → Guland → Mua Bán. Thử trên trang thật theo câu anh chốt: "Cho nhập thử,
không đăng" (không bấm Đăng tin / Lưu nháp / Thanh toán, xoá nháp thử).

## 0. Tình trạng

- Code trên nhánh `claude/bds-listing-post`, **chưa mở PR, chưa merge**.
- **V738 + V740 đã apply akachat 11:51–11:56 VN 09/12/2026** theo yêu cầu ("ok apply rồi test bằng app thật đi"; sổ `20261209045113` /
  `…045114` / `…045625`, md5 sổ = file, không apply lại; biên nhận `migrations/snapshots/listing-post-v738-v740/apply-receipt.json`). Công tắc
  `web_post.campaigns` chỉ tổ chức 1 (mở mọi tổ chức từ 09:10 VN 12/12/2026). **V742 (sửa 7 block sau khi chạy thử bằng app thật, mục 13) đã apply akachat 13:36:53 VN 09/12/2026**
  theo yêu cầu ("Apply V742, chạy lại"; sổ `20261209063653`, md5 sổ = file `079d2e7c…`, không apply lại; biên nhận
  `migrations/snapshots/listing-post-v742/apply-receipt.json`). **V743 (block) + V744 (bộ trường) Cafeland: ô bắt buộc của tin cho thuê, mục 13.1,
  đã apply akachat 14:17 / 14:21:42 VN 09/12/2026** theo yêu cầu ("Apply V743, chạy lại"; V744 hỏi thêm, anh chọn "Apply V744, chạy lại"; sổ
  `20261209071700` / `20261209072142`, md5 sổ = file, không apply lại; biên nhận `migrations/snapshots/listing-post-v743-v744/apply-receipt.json`).
  **V745 (Cafeland: nhóm ảnh theo tên, hộp địa chỉ đứng "Đang tải", mục 13.2) đã apply akachat 14:52:37 VN 09/12/2026** theo yêu cầu ("Apply V745,
  chạy lại"; sổ `20261209075237`, md5 sổ = file `fffff5e2…`, không apply lại; biên nhận `migrations/snapshots/listing-post-v745/apply-receipt.json`).
- Desktop chưa build / phát hành.
- 09/12/2026 ("Sửa cả 4 chỗ"): chặn ở form lúc soạn tin thay vì báo lúc chạy (mục 12): ô riêng của trang nhập ngay trong phần của trang, ảnh sai
  định dạng / quá nặng, liên hệ của tài khoản và địa chỉ không có trong danh sách của trang (kiểm trên trang bằng 6 block `_precheck` mới của V740).
  Câu cho khách mới anh duyệt từng câu cùng ngày.
- 09/12/2026 ("Thử thật bước kiểm"): chạy 6 block kiểm trên trang đăng tin thật bằng tài khoản của anh, đạt cả 6 sau 6 chỗ sửa script trong trang
  (Batdongsan danh sách phường đủ; Nhà Tốt ba kiểu danh sách địa chỉ, sự kiện focus ở cửa sổ ẩn, chờ hiệu ứng, không bấm "Thêm tên đường"; Mua Bán
  trả nháp trên trình duyệt về như cũ), không để lại tin / nháp nào (mục 12a).
- 09/12/2026 (anh: "gỡ đi, lúc tạo thì ko có kiểm gì cả vì kiểm vậy dễ xảy ra nhiều vấn đề"): **đã gỡ bước kiểm trên trang lúc soạn tin** (mục 12
  phần 3–4, mục 15). Form chỉ chặn luật biết sẵn; liên hệ thiếu / địa chỉ không có trong danh sách của trang báo lúc chạy.
- 09/12/2026 ("Chốt các câu hỏi"): anh chốt 10 câu Guland / Mua Bán + lịch theo dõi (mục 8, 11) và duyệt từng câu cho khách của cả 3 đợt
  (đợt 1 mục 4, đợt 2 mục 5, mục 6 ở đây; tên trang "Muaban" đổi thành "Mua Bán"). Sửa kèm: "Lý do đang chờ" của chiến dịch đăng tin khi hệ thống
  đã bật tự đăng nay xét như chiến dịch engine (trước luôn báo "Bản app này chưa tự đăng tin", không đòi workflow); bài kiểm
  `scripts/campaign-pending-reason-smoke.cjs` hỏng từ đợt 1 (bản giả thiếu `listingPost`) đã sửa, phần kiểm IPC cuối bài hỏng sẵn từ trước.
- Xong: Alonhadat, Cafeland, Guland, Mua Bán, đọc link tin trong AI nhập liệu (mục 9), đăng thử thật một tin trên 5 trang và sửa bước sau khi bấm
  gửi theo trang thật (mục 10), theo dõi trạng thái duyệt (mục 11; cần V738 mới: bảng `private.auto_listing_post_reviews` + 4 lệnh `review_*`;
  cả 6 trang, Alonhadat tìm mã tin theo tiêu đề sau khi đăng).
- Đăng thử thật 08–09/12/2026 theo câu anh chốt ("Cho đăng thử từng trang", "Cho bấm khi tổng 0 đ"): Batdongsan, Nhà Tốt, Mua Bán, Cafeland,
  Guland mỗi trang một tin miễn phí (0 đ), đọc trạng thái xong đã **ẩn / hạ cả 5 tin** lúc 02:0x VN 09/12 (không xoá). Alonhadat đăng thử
  07:10 VN 09/12 (anh đăng nhập lại và tự gõ mã an toàn), tin đã **tạm dừng** ngay khi còn chờ duyệt (mục 10).
- Dấu vết thử trên Mua Bán (tài khoản của anh): một tin thử (mã 71427674) tạo khi anh cho bấm "Tiếp tục" bước 1, đã **ẩn** (Mua Bán không có xoá
  tin); hai tên đường thử bị gửi lên danh bạ đường của Mua Bán khi script cũ bấm "Thêm tên đường" (một tên "Ngõ Thử AkaAgent 99" ở Hà Nội / Cầu
  Giấy, mã 117391, chưa duyệt; một lần ở Quận 7, không đọc được tên), app không xoá được, chờ Mua Bán bỏ khi duyệt. Script nay không bấm nút đó.
- Sửa chung cho mọi trang (tìm ra khi làm Guland): ảnh bị tải lên hai lần. `page.uploadFile` đặt tệp bằng CDP (`DOM.setFileInputFiles`, Chromium tự
  báo `input` / `change`) rồi tự báo thêm một lần nữa; trang nghe `change` thì tải mọi ảnh hai lần (trang Guland giả nhận 6 / 3 ảnh). Các lần thử
  trên trang thật trước đây đưa ảnh bằng một sự kiện nên chưa lộ. Sửa trong script trang của đăng tin (`guardFileEvents` ở `post-common.page.js`,
  gọi ở cả 5 script ảnh): chặn sự kiện lặp lại cùng bộ tệp trong 3 giây. Không sửa `pageController.ts` (dùng chung với Facebook).

## 1. Alonhadat

### 1a. Form thật (đọc 08/12/2026, tài khoản của anh, chỉ đọc + nhập thử)

- Trang `alonhadat.com.vn/dang-tin.html`: form jQuery thường `.post-content #form1` (multipart), gửi vào iframe `post_target` tới
  `/publish/handler/AddPropertyHandler.ashx`. Xong thì trang gọi `finish_post(1)`: hiện khung "Đăng tin thành công… sẽ được đăng sau khi kiểm
  duyệt" kèm link `/quan-ly-ca-nhan.html` (**không có mã tin**); lỗi thì `alert(câu lỗi)`.
- Lệnh phụ `/publish/handler/Handler.ashx?command=…`: 10 kiểm đăng nhập ("1"), 14 kiểm được đăng ("1"; không thì "chưa được chứng thực, chỉ
  đăng được 2 tin"), 2 / 3 / 4 / 16 danh sách quận / phường / đường / dự án, 11 kiểm mã an toàn.
- Tỉnh: danh sách tỉnh mới, tỉnh cũ nằm dưới dạng mục con "- X". Đường có mục `0` "Không có tên trong đây". Dự án bắt buộc với căn hộ.
- Ô kiểm của trang (chép ở `alonhadat-check.page.js`): tiêu đề 30–90 ký tự, nội dung 200–40.000, **cả hai không được có SĐT** (luật
  `FindPhoneInString` của trang: bỏ thẻ HTML, bỏ mọi ký tự không phải chữ / số, có 10 chữ số liền bắt đầu bằng 0 là SĐT, kể cả số chen chữ);
  diện tích, giá là số nguyên (giá theo nghìn đồng); đường trước nhà bắt buộc với nhà / biệt thự / đất…; số tầng, phòng ngủ bắt buộc với nhà.
- Ảnh: một ô `input.inputimage` nhiều tệp, trang gộp tệp vào danh sách riêng; quá 29 MB thì báo lỗi.
- **Mã an toàn**: ảnh `img.captchagenerator` 90×30, ô `#captcha` 7 ký tự, bắt buộc mỗi lần gửi. Anh chốt (phương án 9a câu 6): app hiện ảnh mã để
  khách gõ ("Gửi tin" / "Để sau"), **không tự đọc mã**.

### 1b. Đã làm

- Bộ trường `ALONHADAT_SPEC` (`src/shared/listingPost.ts`): loại tin, loại BĐS theo mã của trang, địa chỉ (quận, đường bắt buộc; phường cũ / mới
  một trong hai), dự án (bắt buộc với căn hộ), diện tích, cách tính giá (tổng / theo m²), giá (≥ 1.000 đ), kích thước, đường trước nhà, số tầng,
  phòng ngủ, hướng, pháp lý, tiêu đề 30–90, nội dung 200–40.000 (không SĐT theo đúng luật trang: `textHasPhoneStrict`), ảnh không giới hạn.
  Chỉ tin thường (miễn phí), không chọn gói / số ngày.
- 3 block `[engine] web_post_alonhadat_fill | captcha | submit` (`scripts/listing-post/blocks/alonhadat-*.js`):
  - fill: kiểm đăng nhập (lệnh 10), được đăng thêm (lệnh 14), có tên / SĐT liên hệ; chọn loại, địa chỉ (tự gọi danh sách quận / phường / đường /
    dự án của trang rồi chọn, xoá danh sách cũ trước khi đổi tỉnh / quận để lượt trả lời muộn không ghi đè), gõ ô chữ, tải ảnh, chạy bộ kiểm của
    trang; trả ảnh mã an toàn (vẽ ra PNG).
  - captcha: gõ mã khách nhập, kiểm bằng lệnh 11 của trang; sai thì trả ảnh mã mới.
  - submit: bấm "Đăng tin" (chỉ sau dấu "sắp gửi"), đọc kết quả: khung thành công / câu `alert` / trang đòi đăng nhập lại / mã sai.
- Bộ chạy (`listingPostTarget.ts`): sau fill hỏi mã (`askCaptcha`), kiểm mã **trước** dấu "sắp gửi"; sai thì hỏi lại với ảnh mới, tối đa 3 lần.
  Không ai nhập / bấm "Để sau" / hết 180 giây / sai 3 lần ⇒ WP09 (chưa gửi gì).
- Hộp nhập mã trong app: tiến trình chính gửi `listing-post:captcha` (ảnh + tên chiến dịch + tài khoản), giao diện hiện hộp
  (`ListingCaptchaHost.tsx`, xếp hàng nếu nhiều chiến dịch cùng hỏi), trả lời qua `listing-post:captcha-answer`; cửa sổ không được chọn thì nháy
  khung. Đóng cửa sổ / huỷ lượt thì coi như "Để sau".
- V740: 2 mã mới, chính sách theo thao tác đăng tin của từng trang (bảng mục 3).

### 1c. Thử trên trang thật (08/12/2026, nhập thử, không đăng)

Chạy các đoạn script của block trên trang thật của anh: chọn địa chỉ 5 lần (Quận 7 + Tân Mỹ + An Gia Riverside; Bình Dương / Thuận An;
Hà Nội / Cầu Giấy; Quận 1 Phường 07 không có trong danh sách mới ⇒ báo đúng "không thấy"; Quận 7 Tân Phong), mỗi lần 0,7–0,9 giây. Tìm ra và sửa:
lượt trả lời danh sách dự án / quận muộn của lần chọn trước ghi đè lần chọn sau (xoá danh sách phụ thuộc trước khi đổi). Đọc ảnh mã an toàn ra PNG
được, không gõ mã, không bấm Đăng tin. Tải lại trang sau khi thử để xoá dữ liệu đã gõ.

## 2. Cafeland

### 2a. Form thật (đọc 08/12/2026, tài khoản của anh, chỉ đọc + nhập thử)

- `id.cafeland.vn/tai-khoan/dang-tin` (bán), `/tai-khoan/dang-tin/cho-thue` (thuê): form `#propertyForm`, 6 bước (`.cl-section[data-step]`,
  bước đang hiện có `is-active-step`), một nút `#nextStepBtn` ("Tiếp tục", bước cuối "Đồng ý đăng tin"), lỗi của bước ở `#stepError`. Code của
  trang nằm trong một hàm đóng: chỉ bấm / chọn như người dùng.
- **Trang tự lưu nháp** (`?draft_id=…`, danh sách `/tai-khoan/tin-nhap.html`) ngay khi chọn loại tin, kể cả khi chưa nhập gì thêm.
- Bước 1: chọn loại (bán: nhóm Nhà bán / Đất bán rồi loại; thuê: loại) là trang tự sang bước Vị trí; có lúc trang hỏi "dùng AI hay tự nhập"
  (`#aiEntryModal`, nút `#chooseManualBtn`).
- Bước 2: hộp chọn `#locationModal` theo đơn vị hành chính mới: tỉnh (34 mục) → phường / xã → đường, danh sách đường tải 2–12 giây. Đường không
  có trong danh sách: tích "Nhập tên đường, phố khác" (trang **ẩn danh sách đường**, hiện ô gõ) rồi "Dùng tên đường này". Số nhà ở cùng bước.
- Bước 3: diện tích (nhà riêng / nhà phố dự án / đất / kho cho thuê là "diện tích đất", còn lại "diện tích sàn"), giá tổng (đồng, trang tự thêm
  dấu chấm) hoặc "Thương lượng", ngang, dài, phòng ngủ, WC; ô chọn số tầng, hướng, pháp lý, nội thất, đường trước nhà (theo khoảng).
- Bước 4: tiêu đề ≤ 100, mô tả ≤ 2.000, tên / SĐT liên hệ lấy sẵn từ tài khoản; trang đối chiếu nội dung trùng tin khác (≥ 70%) khi bấm Tiếp tục.
- Bước 5: ảnh tải lên ngay khi chọn (≤ 16 ảnh, mỗi ảnh có mã); trang gán nhóm "Ảnh đại diện" cho mọi ảnh, chỉ ảnh đầu là ảnh bìa, ảnh còn lại phải
  gán nhóm khác (chọn ảnh + "Áp dụng"). Cảnh báo chất lượng ảnh chỉ là nhắc.
- Bước 6: trang **chọn sẵn gói trả phí** ("Tin thường" 2 tuần); "Tin Thường (miễn phí)" chỉ có 1 tuần, phí 0 (`listing_package_total`).
  "Đồng ý đăng tin" gửi form thường (POST `/tai-khoan/dang-tin/ban-mua`, cả tin thuê). **Chưa từng thấy trang kết quả.**

### 2b. Đã làm

- Bộ trường `CAFELAND_SPEC`: Bán / Cho thuê, loại theo mã của trang (bán 9 loại, thuê 7 loại; văn phòng chỉ có khi thuê), tỉnh, phường / xã mới,
  đường (bắt buộc), số nhà, diện tích, giá (tổng đồng; giá theo m² đổi ra tổng như các trang khác; không giá thì chọn "Thương lượng"), ngang, dài,
  đường trước nhà, số tầng (1–50), phòng ngủ, WC, hướng, pháp lý (Sổ hồng / Giấy tay / Đang hợp thức hoá / Hợp đồng), nội thất, tiêu đề ≤ 100,
  mô tả ≤ 2.000, ảnh 1–16. Chỉ Tin Thường miễn phí.
- 2 block `[engine] web_post_cafeland_fill | submit` (`scripts/listing-post/blocks/cafeland-*.js`):
  - fill: mở trang bán / thuê, kiểm đăng nhập + liên hệ, chọn loại, qua hộp hỏi AI nếu có; chọn tỉnh (tỉnh cũ đổi sang tỉnh mới theo Nghị quyết
    202/2025), phường / xã, đường (trùng tên mới chọn, không thì gõ tay; không chọn theo "tên chứa tên" vì danh sách có "Cầu vượt …"); gõ ô chữ, chọn
    ô chọn theo mã; tiêu đề, mô tả; tải ảnh, chờ đủ mã, gán nhóm "Mặt bằng" cho ảnh không phải ảnh bìa; chọn Tin Thường miễn phí 1 tuần, đọc phí.
  - submit: bấm "Đồng ý đăng tin" (chỉ sau dấu "sắp gửi"), theo dõi form có gửi đi không, đọc trang kết quả (báo lỗi xét trước báo thành công).
- Bộ chạy: phí khác 0 thì WP03, không bấm gửi; trang không tải được danh sách địa điểm là NET01 (chưa gửi); trang báo nội dung trùng / ô sai là WP04
  kèm câu của trang; ảnh lỗi WP08.

### 2c. Thử trên trang thật (08/12/2026, nhập thử, không đăng)

Chạy đủ các đoạn script của block trên trang thật của anh, tin Bán nhà riêng, tỉnh cũ "Bình Dương" (ra TP. Hồ Chí Minh), phường Thủ Dầu Một, đường
"Yersin" (danh sách chỉ có "Bác sĩ Yersin" ⇒ gõ tay), 2 ảnh: qua đủ 6 bước, dừng ở bước Loại tin đăng với phí 0 đ, nút "Đồng ý đăng tin",
**không bấm**. Tìm ra và sửa: khi đã bật ô gõ tay tên đường trang ẩn danh sách đường, script cũ coi là "đang tải" và chờ mãi (nay xét ô gõ tay
trước). Lần thử này để lại 3 tin nháp (lần thử trước + lần này), đã xoá hết (danh sách tin nháp về 0).

## 3. Guland

### 3a. Form thật (đọc 08/12/2026, tài khoản của anh, chỉ đọc + nhập thử)

- `guland.vn/ky-gui`: một trang, form `#form-create-post`, viết bằng jQuery (ô chọn select2). Đăng nhập rồi thì đầu trang có link "tin đăng bán /
  tin cho thuê" (`/tin-da-dang-<mã>/…`). Tên / SĐT liên hệ lấy sẵn từ tài khoản. Không tự lưu nháp.
- Đầu form: "Đăng công khai" / "Lưu riêng tư" (trang chọn sẵn riêng tư), Cần bán / Cho thuê, "Bạn là" (Chính chủ / Môi giới), gói (Tin thường
  miễn phí), loại BĐS (34 nhà riêng, 1 đất, 18 căn hộ, 26 kho xưởng, 25 nhà trọ, 52 văn phòng chỉ khi thuê…).
- Vị trí: tỉnh → một danh sách trộn "Quận / Huyện (cũ) - Phường / Xã (mới)" (quận cũ mã ngắn, phường mới mã dài) → chọn quận cũ thì có thêm
  "Phường / Xã (cũ)". Đường là ô select2 tìm qua `/search-road?keyword=…&district_id=…`; ở TP.HCM và Hà Nội (đã thử Quận 7, Phường Cầu Giấy)
  **trang bắt buộc chọn đường trong danh sách**. Ô "Số nhà" riêng.
- Các phần hiện theo loại + nhu cầu: đất (diện tích, diện tích đất ở, rộng mặt tiền, dài, hướng), xây dựng (diện tích sàn, số tầng, số năm xây,
  phòng ngủ, WC, hướng cửa, nội thất, loại công trình: trang tự gợi ý theo số tầng), căn hộ, đường (đường rộng, vị trí so với đường), giá bán / giá
  thuê (trang tự thêm dấu chấm), pháp lý (Sổ hồng / Sổ chung / Chờ lấy sổ / Chưa có sổ, chỉ khi bán).
- Ảnh thực tế tải lên ngay khi chọn (`/post/upload-images`, kho tạm), xoá bằng nút "Xóa" (`/post/delete-images`).
- Nút "Đăng bán ngay" / "Cho thuê ngay": hỏi máy chủ tin trùng (`/post/check-dup`), chạy bộ kiểm form của trang
  (`validatePropertyConsignmentForm`, chỉ kiểm, không gửi gì: đã đọc thân hàm), rồi mới gửi tin (`/post/create-3`, trả `status`, `message`,
  `redirect_url`), thành công thì chuyển trang sau 2 giây. **Chưa từng thấy câu trả lời create-3 thật.**
- Trang tự điền sẵn vài ô tin không có: hình dạng đất "Vuông vắn", "1 mặt tiền", không hầm, tình trạng sổ "Sổ sẵn", số năm xây 8.

### 3b. Đã làm

- Bộ trường `GULAND_SPEC`: Cần bán / Cho thuê, 7 loại (theo nhu cầu), tỉnh, quận cũ + phường cũ **hoặc** phường mới (một trong hai), đường, số nhà,
  diện tích, diện tích đất ở + rộng mặt tiền + dài (nhà / đất để bán, đất), diện tích xây dựng (mặc định bằng diện tích), số tầng, số năm xây,
  loại công trình, phòng ngủ (nhà / căn hộ), WC, hướng, nội thất, vị trí so với đường (mặt đường chính thì lấy từ loại "nhà mặt phố"), đường rộng
  (đất / nhà phải có một trong hai), pháp lý (bán), giá (tổng đồng), tiêu đề ≥ 30, mô tả ≥ 60, ảnh ≥ 1, "Bạn là". Chỉ tin thường miễn phí.
  Ô chỉ Guland có ("Sửa riêng" trong thẻ trang): diện tích đất ở, diện tích xây dựng, số năm xây, loại công trình, vị trí so với đường.
- Luật `when` của bộ trường nay có `and` / `or` (`listingWhenMatches`); `requireOneOf` có `when`.
- 2 block `[engine] web_post_guland_fill | submit` (`scripts/listing-post/blocks/guland-*.js`):
  - fill: mở trang, kiểm đăng nhập + liên hệ, chọn công khai / nhu cầu / "Bạn là" / tin thường / loại; chọn tỉnh, quận cũ + phường cũ (không có
    phường cũ mà có phường mới thì dùng phường mới) hoặc phường mới; tìm đường qua `/search-road`, trùng tên mới chọn; đường bắt buộc mà không có
    thì dừng (WP04, chưa gửi); gõ số nhà (đường không chọn được thì ghi kèm tên đường), các ô số, chọn ô chọn theo mã; loại công trình giữ gợi ý của
    trang khi tin không có; vị trí so với đường lấy theo đường rộng khi tin không có; tiêu đề, mô tả; tải ảnh, chờ đủ; chạy bộ kiểm form của trang.
  - submit: bấm "Đăng bán ngay" / "Cho thuê ngay" (chỉ sau dấu "sắp gửi"), ghi lại câu trả lời check-dup / create-3 (kể cả khi trang đã chuyển),
    đọc link tin từ `redirect_url`. Tin trùng (check-dup) là chưa gửi.

### 3c. Thử trên trang thật (08/12/2026, nhập thử, không đăng)

Chạy các đoạn script của block trên trang thật của anh, không bấm "Đăng bán ngay":

- Bán nhà riêng TP.HCM, Quận 7 + Phường Tân Phong (cũ), đường Nguyễn Thị Thập, số nhà 12/3, 2 ảnh: chọn đúng tỉnh 79 / quận 778 / phường 27490,
  đường 74580 từ danh sách, các phần đất + xây dựng + đường + giá bán + pháp lý hiện đúng, loại công trình trang gợi ý "Nhà phố 2 - 3 tầng", vị trí
  so với đường "Hẻm xe tải" (đường 6 m), bộ kiểm form của trang đạt, không gửi request nào. Đã xoá 2 ảnh thử (trang trả `status: 1`), tải lại trang.
- Cho thuê căn hộ Hà Nội, chỉ có Phường Cầu Giấy (mới), đường Trần Duy Hưng: chọn phường mới 00166 (không lẫn "Quận Cầu Giấy" cũ), đường 244791,
  chỉ hiện phần căn hộ + giá thuê; bộ kiểm form chỉ báo "Vui lòng bổ sung hình ảnh thực tế" (ca này không tải ảnh), script đọc đúng câu đó.

## 4. Mua Bán

### 4a. Form thật bước 1 (đọc 08/12/2026, tài khoản của anh, chỉ đọc + nhập thử, không bấm "Tiếp tục")

Bổ sung cho ghi chép đợt 0 ([mục 2.5](BDS_LISTING_POST_DOT0.md)):

- `muaban.net/dang-tin`, React (Next.js), không có `form.submit`. Trang giữ nội dung đang nhập trong `localStorage` `mbn_posting_classified`
  và hỏi "Khôi phục" / "Đăng tin mới" khi mở lại (nháp đang có là của lần thử đợt 0).
- Mọi ô chọn là một khối `#<tên ô>` (`city_id`, `district_id`, `project_id`, `ward_id`, `property_subtype`, `legal_id`, `direction_id`,
  `balcony_direction_id`, `features`) có ô ẩn `input[name=<tên ô>]` (mã), chữ `.value` và một nút: ô trống thì nút mở hộp chọn, ô có giá trị thì
  nút là **xoá** (×). Hộp chọn là `.modal-content` có tiêu đề `h6`, ô tìm ("Nhập để tìm …"), mỗi mục là `div > p` (bấm vào `div`); nút sau `h6` là
  đóng. "Điểm nổi bật" chọn nhiều (ô tích + "Áp dụng").
- Danh mục: hộp riêng (tiêu đề `h3` "Danh mục đăng tin", nút trước `h3` là lùi một cấp): Bất động sản → Mua bán (Nhà, Căn hộ, Đất) / Cho thuê (Nhà,
  Căn hộ, Nhà trọ phòng trọ, Văn phòng mặt bằng, Nhà xưởng kho đất). **Đổi danh mục thì trang xoá hết các ô phía sau**: phải chọn danh mục trước.
- Địa điểm: tỉnh cũ (TP.HCM mã 30), quận cũ (Quận 7 mã 372), phường cũ (Tân Phong mã 11012), rồi trang tự gợi ý "Địa chỉ hiển thị mới" (phường
  mới sau sáp nhập, ví dụ Tân Phong → "Phường Tân Hưng, TP.HCM", một ô chọn đã chọn sẵn). Tên đường: ô gõ (150) có danh sách đường của quận; gõ thì
  lọc, bấm tên đường thì có mã (`street_id`, Nguyễn Thị Thập Quận 7 = 86002), không có thì mục "Thêm tên đường "…"" (gửi tên đường mới lên Mua Bán, xem dưới).
- Ô theo danh mục (sao `*` = bắt buộc):
  - Mua bán / Nhà: số nhà (50), số tầng, kiểu (Biệt thự, Nhà hẻm ngõ, Nhà mặt tiền)*, diện tích sử dụng*, diện tích đất*, ngang, dài, giá
    (hoặc "Giá thỏa thuận"), phòng ngủ, WC (ô số có nút + / −), pháp lý* (Sổ đỏ, Sổ hồng, Hợp đồng mua bán, Giấy tờ hợp lệ, Giấy tờ khác), hướng cửa,
    hướng ban công (8 hướng), đường trước nhà, nội thất (Nội thất cao cấp, Đầy đủ nội thất, Hoàn thiện cơ bản, Nhà thô), điểm nổi bật.
  - Mua bán / Căn hộ: mã căn (50), block / tháp (50), tầng số, số tầng, kiểu (Officetel, Tập thể cư xá, Căn hộ dịch vụ mini, Penthouse, Chung cư)*,
    diện tích sử dụng*, giá, phòng ngủ, WC, pháp lý*, hướng cửa, hướng ban công, nội thất, đặc điểm.
  - Mua bán / Đất: mã lô (50), kiểu (Đất nông nghiệp, Đất thổ cư, Đất dự án)*, diện tích đất*, ngang, dài, giá, pháp lý*, hướng, đặc điểm.
  - Cho thuê / Nhà: như bán nhưng không có pháp lý, diện tích đất không bắt buộc, không có đường trước nhà.
  - Cho thuê / Căn hộ: như bán, không pháp lý, kiểu không có Officetel.
  - Cho thuê / Nhà trọ phòng trọ: số nhà, diện tích sử dụng*, giá, nội thất, đặc điểm (không có kiểu).
  - Cho thuê / Văn phòng mặt bằng (kiểu: Officetel, Cửa hàng shophouse, Mặt bằng kinh doanh, Văn phòng) và Nhà xưởng kho đất (kiểu: Đất trống, Bãi
    để xe, Nhà xưởng nhà kho): số nhà, diện tích sử dụng*, giá, đường trước nhà.
- Nội dung: tiêu đề* (70), mô tả* (2.000), ảnh (`input[type=file]` nhiều tệp, jpeg / gif / png, tối đa 30, mỗi ảnh 6 MB, tải lên
  `cloud.muaban.net` ngay khi chọn), link Youtube (256); liên hệ: điện thoại*, người liên hệ (lấy sẵn từ tài khoản). Nút cuối: "Xem trước" /
  "Tiếp tục". Trang có reCAPTCHA (ẩn).

- Thêm khi làm block: ô chữ / số chỉ ghi vào bản nháp của trang (`localStorage` `mbn_posting_classified`.record) **khi rời ô** (blur), gõ xong mà
  không rời ô thì trang coi như trống; số lẻ dùng **dấu phẩy** ("62,5"; "62.5" thành 625). Danh sách trong hộp chọn tải sau khi mở (lúc chưa tải
  hiện câu "Không có bất kỳ … nào"). Ô điện thoại / người liên hệ chỉ đọc, lấy từ tài khoản.
- **"Thêm tên đường "…"" gửi tên đường mới lên danh bạ đường của Mua Bán** (`POST /listing/v1/streets/add`, chờ Mua Bán duyệt): không phải ô gõ tay
  riêng của tin. Chọn đường có sẵn không gửi gì.

### 4b. Bước 2 "Chọn dịch vụ" (đọc 08/12/2026, anh cho bấm "Tiếp tục" bước 1 một lần, chọn dịch vụ thì không)

- "Tiếp tục" bước 1 gửi `POST /listing/v1/classifieds?user_id=0`: thiếu ô thì 400 `{ errors }`; đủ thì 200 `{ id, code: "success" }`, **tin được tạo
  luôn** (địa chỉ thành `dang-tin#classified_id=<mã>`, tin nằm ở "Cần mua dịch vụ" trong Quản lý tin, chưa hiển thị).
- Bước 2: các hàng dịch vụ (tên `.name`, mô tả, giá), có "Tin miễn phí" 0 đ; dòng "Tổng cộng" (`span.total-value`) và nút "Tiếp tục" bị khoá tới khi
  chọn một hàng. Trang đọc `GET /listing/v1/classifieds/<mã>/buy-service`.
- Còn lượt miễn phí hay không: `GET /listing/v1/services/self?category_id=33` (kèm token của trang) trả `has_free` và mục `RV_FREE` ("Tặng tin thường
  sau mỗi 30 ngày", 10 tin, `next_free` là ngày có lượt mới). Block hỏi API này **trước** khi bấm "Tiếp tục" bước 1, để không tạo tin mà không đăng
  được.
- Câu trả lời sau khi bấm "Tiếp tục" ở bước 2 chưa thấy (chưa đăng thật): block đọc theo câu trả lời API của trang sau cú bấm và chữ chung, sửa khi
  đăng thật lần đầu.
- Quản lý tin không có xoá tin, chỉ "Ẩn tin". Tin thử 71427674 đã ẩn ("Ẩn tin thành công").

### 4c. Đã làm

- Bộ trường `MUABAN_SPEC`: Mua bán / Cho thuê; danh mục (Nhà, Căn hộ, Đất cho bán; thêm Nhà trọ phòng trọ, Văn phòng mặt bằng, Nhà xưởng kho đất cho
  thuê); kiểu BĐS theo danh mục (bắt buộc); tỉnh, quận cũ, phường cũ (bắt buộc; phường mới do trang tự gợi ý); tên đường; số nhà (nhà, nhà trọ, văn
  phòng, kho); số tầng; diện tích sử dụng (lấy bằng diện tích của tin), diện tích đất (bắt buộc khi bán nhà / đất); ngang, dài; giá (tổng đồng, để
  trống là "Giá thỏa thuận"); phòng ngủ, WC; pháp lý (bắt buộc khi bán); hướng cửa; đường trước nhà; nội thất; tiêu đề ≤ 70; mô tả ≤ 2.000; ảnh
  ≤ 30. Chỉ "Tin miễn phí" (hiển thị 10 ngày).
- 2 block `[engine] web_post_muaban_fill | submit` (`scripts/listing-post/blocks/muaban-*.js`):
  - fill: mở trang, bỏ tin đang nhập dở ("Đăng tin mới", không đụng tin đã đăng), kiểm đăng nhập + liên hệ, hỏi còn "Tin miễn phí" (hết thì WP10),
    chọn danh mục trước (đổi danh mục thì trang xoá các ô sau), tỉnh / quận / phường bằng hộp chọn, chờ trang gợi ý phường mới, chọn đường trong
    danh sách của quận (trùng tên); đường không có thì ghi kèm số nhà, **không bấm "Thêm tên đường"**; điền các ô (rời ô sau mỗi ô), tích "Giá thỏa
    thuận" khi tin không có giá, nội thất, tiêu đề, mô tả; tải ảnh, chờ đủ; đọc bản nháp của trang đủ ô bắt buộc, không ô nào báo lỗi.
  - submit (chỉ sau dấu "sắp gửi"): bấm "Tiếp tục" bước 1, ghi lại câu trả lời API của trang; trang từ chối thì chưa tạo tin (WP04, chưa gửi); tạo
    tin rồi thì chọn "Tin miễn phí", tổng tiền phải là 0 đ mới bấm "Tiếp tục" bước 2; không còn "Tin miễn phí" / tổng khác 0 / trang chuyển sang
    thanh toán thì WP07 (tin đã tạo, nằm ở "Cần mua dịch vụ", chưa hiển thị).

### 4d. Thử trên trang thật (08/12/2026, nhập thử, không đăng)

Chạy các đoạn script của block trên trang thật của anh, không bấm "Tiếp tục" (trừ một lần anh cho, mục 4b):

- Bán nhà hẻm TP.HCM, Quận 7, Phường Tân Phong (cũ), đường Nguyễn Thị Thập, 2 ảnh: bản nháp của trang nhận đúng danh mục, tỉnh 30 / quận 372 /
  phường 11012, phường mới 11009, đường 86002, kiểu "Nhà hẻm ngõ" 2522, Sổ hồng 402, hướng Đông Nam 416, nội thất "Đầy đủ" 420, các ô số (62,5 m²
  thành 62.5), giá, ảnh lên kho của trang đúng một lần. Sau đó bỏ tin đang nhập ("Đăng tin mới"); ảnh đã lên kho của Mua Bán không xoá riêng được.
- Cho thuê căn hộ Hà Nội, Quận Cầu Giấy, Phường Dịch Vọng, Trần Duy Hưng: danh mục Cho thuê / Căn hộ, phường 3923 (không lẫn "Dịch Vọng Hậu"),
  đường 12751, kiểu "Chung cư" 2529, không có ô pháp lý.

## 5. Mã lỗi thêm (V740)

| Mã | Khi nào | Xử lý |
|---|---|---|
| WP09 | Trang đòi mã an toàn mà khách không gõ / bấm "Để sau" / hết giờ / sai 3 lần, hoặc trang báo mã sai lúc gửi | Tin giữ lại, khoá thao tác đăng tin của trang trên tài khoản 30 phút rồi hỏi lại; chiến dịch chạy tiếp |
| WP10 | Trang báo tài khoản hết số tin được đăng (Alonhadat: tài khoản chưa chứng thực chỉ đăng được 2 tin) | Tin giữ lại, khoá thao tác đăng tin của trang tới hết ngày; chiến dịch chạy tiếp |

Tài khoản chưa có tên / SĐT liên hệ trên Alonhadat dùng WP06 ("Tài khoản … chưa có tên hoặc số điện thoại liên hệ, cập nhật trên trang rồi bấm
Tiếp tục"); Cafeland cũng vậy. Trang không gửi tin sau khi bấm "Đăng tin" (không có lượt gửi nào) là WP05, chưa gửi. Cafeland không thêm mã:
phí Tin Thường miễn phí khác 0 là WP03, nội dung trùng là WP04, không tải được danh sách địa điểm là NET01. Guland không thêm mã: đường bắt buộc mà
không có trong danh sách và tin trùng là WP04, không tải được danh sách quận / phường là NET01. Mua Bán: hết lượt "Tin miễn phí" (hỏi trước khi
tạo tin) là WP10 khoá tới hết ngày; bước 2 không còn "Tin miễn phí" / tổng khác 0 / trang chuyển sang thanh toán là WP07 (tin đã tạo, không gửi
lại); trang từ chối ở bước 1 là WP04 chưa gửi, ở bước 2 là WP04 đã gửi; lựa chọn của tin không có trong danh sách của trang (kiểu, pháp lý, hướng,
nội thất) là WP04 chưa gửi.

## 6. Câu cho khách (anh duyệt từng câu từ 09/12/2026; dòng ghi "duyệt" là đã chốt, còn lại là bản nháp)

- WP09 "Chưa có mã an toàn để gửi tin" · "Khi app hiện ảnh mã an toàn, gõ mã rồi bấm Gửi tin"; dòng tiến trình
  "Chưa có mã an toàn để gửi tin lên Alonhadat ({chưa ai nhập mã | nhập sai mã N lần}), thử lại lúc {giờ}". (duyệt)
- WP10 "Trang chưa cho đăng thêm tin hôm nay"; "Alonhadat chưa cho đăng thêm tin hôm nay: tài khoản chưa được chứng thực chỉ đăng được 2 tin". (duyệt)
- Hộp nhập mã: tiêu đề "Nhập mã an toàn Alonhadat"; "Chiến dịch "{tên}" (tài khoản {tên}) cần mã an toàn để gửi tin lên Alonhadat. Gõ các ký tự
  trong ảnh."; sai mã: "Mã vừa nhập chưa đúng, trang đã đổi mã mới."; đếm giờ: "Còn m:ss, hết giờ thì tin được giữ lại và app hỏi lại sau.";
  nút "Để sau" / "Gửi tin". (duyệt)
- WP04 của Guland khi đường không có trong danh sách: "Guland không có đường "{đường}" trong danh sách đường của khu vực này (Guland bắt buộc
  chọn đường trong danh sách)" (duyệt, anh chọn viết gọn lại; block trả `streetNotInList`).
- Mua Bán: WP10 "tài khoản hết lượt "Tin miễn phí", lượt mới từ {dd/mm/yyyy}"; WP07 "Muaban không còn "Tin miễn phí" cho tin này; tin {mã} đã
  tạo, nằm ở "Cần mua dịch vụ", chưa hiển thị" (hoặc "Muaban đòi thanh toán {N} đ; …"); WP04 "Muaban không có lựa chọn "{giá trị}" cho {Kiểu bất
  động sản | Giấy tờ pháp lý | Hướng cửa chính | Tình trạng nội thất}"; không thấy kết quả sau bước 2: "Muaban đã tạo tin {mã} nhưng chưa thấy trang
  báo kết quả (…)". (duyệt; tên trang đổi "Muaban" thành "Mua Bán" ở mọi câu, anh chốt 09/12/2026)
- Bộ kiểm lúc lưu / lúc chạy (anh duyệt 09/12/2026, duyệt lại cùng ngày khi ô hiện ngay ở phần của trang, mục 12): lựa chọn của tin không có trên
  trang: "{trang} không có lựa chọn "{giá trị}" cho {ô}. Chọn ở phần {trang}."; thiếu ô riêng của trang (tin không có ô này): "{trang} cần {ô}. {Nhập |
  Chọn} ở phần {trang}."; ô của tin vẫn "{trang} cần {ô}."; giá theo m² thiếu diện tích: "{trang} cần diện tích để tính tổng giá vì giá của tin ghi theo m²".
- Đọc link (mục 9): "aka chưa đọc được link Facebook / Zalo / TikTok. Bạn chép nội dung tin rồi dán vào đây."; "aka chỉ mở link trang web công
  khai."; "aka không mở link có kèm tên đăng nhập / mật khẩu."; "Mỗi lần aka mở tối đa 2 link, các link sau bạn gửi lượt sau."; "Trang đang đòi
  xác minh (Cloudflare). Bạn mở link trong tab Trình duyệt của tài khoản trang đó, qua bước xác minh rồi gửi lại link."; "Trang báo lỗi {mã} khi
  mở link."; "Không mở được link ({lỗi})."; "Không đọc được nội dung link trong 45 giây."; "Link không có nội dung tin để đọc."; "Trang chuyển sang
  link aka không mở: {lý do}"; "{Link Batdongsan}: có {N} ảnh aka chưa lấy được (lỗi tải, không phải ảnh JPEG / PNG / WebP, hoặc quá 15 ảnh mỗi lần
  gửi)."; khung AI: "Nhắn cho aka, dán nội dung hoặc link tin, ví dụ: đổi giá thành 8,9 tỷ", "Dán nội dung hoặc link tin, kéo thả ảnh nhà…", "Ảnh,
  tệp và trang của link gửi cho aka sẽ được AI đọc.", dòng chờ "aka đang mở link…". (duyệt)

- Trạng thái duyệt (mục 11): "✅ {trang} đã duyệt tin {mã}, tin đang hiển thị: {link}"; "✅ {trang} đã duyệt tin {mã}, tin sẽ hiển thị theo
  lịch: {link}"; "❌ {trang} không duyệt tin {mã}. Lý do: {lý do của trang}"; "ℹ️ Tin {mã} trên {trang} đang ẩn ({trạng thái của trang})"; "ℹ️ Tin
  {mã} trên {trang} đã hết hạn"; "⚠️ Tin {mã} trên {trang} đang chờ thanh toán, chưa hiển thị"; "ℹ️ Tin {mã} trên {trang} đã bị xoá"; "⚠️ Không thấy
  tin {mã} trong trang quản lý tin của {trang}"; "⏳ Tin {mã} trên {trang} vẫn đang chờ duyệt". Form sửa tin: "Trên {trang}: {Chờ duyệt | Đang hiển
  thị | Không được duyệt | Đã ẩn | Hết hạn | Chờ thanh toán | Đã xoá | Không thấy tin}" kèm nút "Xem tin". (duyệt các câu trên) Lỗi đọc (chỉ lưu, không hiện khách):
  "Tài khoản chưa đăng nhập {trang}", "{trang} đang đòi xác minh (Cloudflare)", "Chưa thấy tin trong trang quản lý tin".
- WP07 khi tin đã tạo mà chờ thanh toán (Nhà Tốt tổng khác 0 đ): "Nhà Tốt đòi thanh toán {N} đ; tin {mã} đã tạo, chưa hiển thị" (duyệt cùng WP07).

## 7. Kiểm thử

| Lệnh | Kiểm |
|---|---|
| `node scripts/listing-post/logic-smoke.cjs` | 246: thêm tách link khỏi tin nhắn, trang của link, link không mở (Facebook / Zalo / máy nội bộ / kèm mật khẩu / file:), chữ gửi AI |
| `node scripts/listing-post/runner-smoke.cjs` | 126 (thêm 09/12 theo câu anh chốt: Mua Bán bán nhà thiếu diện tích đất, pháp lý không khớp phải chọn, giá theo m² thiếu diện tích; Guland diện tích đất ở mặc định, thiếu đường; Alonhadat block trả mã tin thì ghi tin để theo dõi, không có mã thì không; bước sau khi bấm gửi theo trang thật, `siteStatus`, ghi tin để theo dõi trạng thái duyệt sau khi đã báo kết quả, chờ thanh toán ghi kiểu `unpaid`, ghi lỗi không đổi kết quả): thêm Mua Bán (bán nhà, thuê căn hộ, giá thỏa thuận, thuê nhà / đất, bán đất, 4 kiểu ô sai, 8 kiểu dừng khi điền, 6 kiểu sau khi bấm), Alonhadat (đăng được, sai mã rồi đúng, WP09 ba kiểu, ô sai, sau khi bấm, SĐT chen chữ), Cafeland (bán, thuê, giá theo m², thương lượng, thiếu phường, loại không có, 9 kiểu dừng khi điền, sau khi bấm), Guland (bán nhà, thiếu ô "Sửa riêng", thuê căn hộ, đất thiếu đường, văn phòng bán, 7 kiểu dừng khi điền, 3 kiểu sau khi bấm), luật `when` and / or |
| `LC_ALL=C CHAT_REPO=<akaAgentChatApi> node scripts/listing-post/v740-smoke.cjs` | 51: 26 chính sách (6 trang), WP09 / WP10 |
| `LC_ALL=C CHAT_REPO=<akaAgentChatApi> node scripts/listing-post/v738-smoke.cjs` | 95 (Alonhadat theo dõi được, phải đúng trang của tài khoản): 6 bộ trường; trạng thái duyệt (`review_add` kiểm tài khoản / chiến dịch của chính nhân viên, lần đầu sau 10 phút, `review_due` ≤ 30 tin + giờ lượt kế, tài khoản đã xoá thì ngừng, `review_save` lỗi giãn lịch / trạng thái kết thúc thì ngừng, `review_list`), quyền, bản gỡ |
| `node scripts/listing-post/blocks-electron-smoke.cjs [thư mục ra]` | 65 (~13 phút; 21 ca kiểm trên trang ở mục 12, chạy riêng bằng `SMOKE_ONLY=pre` ~1 phút; Guland tin chờ lấy sổ bỏ chọn "Sổ sẵn", diện tích đất ở mặc định bằng diện tích tin, Mua Bán diện tích đất nhập riêng; Alonhadat đăng được thì tìm mã tin mới ở Quản lý tin (bỏ tin cũ cùng tiêu đề ghi lại trước cú bấm), không đọc được Quản lý tin thì vẫn đã đăng, không mã tin; thêm 09/12 theo trang thật: Batdongsan hỏi "Tin đăng cần chỉnh sửa" rồi bước Thanh toán 0 đ / khác 0 đ, Nhà Tốt chọn hạng tin + Xác nhận đơn hàng 0 đ / khác 0 đ, Mua Bán trang thanh toán 0 đ rồi service-succeeds, kiểu trang cũ; Cafeland sang Quản lý tin, Guland trả trang Tin đã đăng): 14 ca Mua Bán trên trang giả 2 bước (bán nhà có tin đang nhập dở, đường không có trong danh sách (không gọi "Thêm tên đường"), giá thỏa thuận, thuê căn hộ Hà Nội, chưa đăng nhập, thiếu liên hệ, hết lượt Tin miễn phí, không tải được phường, ảnh lỗi, từ chối ở bước 1, không có Tin miễn phí, phí khác 0, từ chối ở bước 2, chuyển sang thanh toán); thêm 7 ca Alonhadat (đăng được, sai mã rồi đúng, Để sau, sai 3 lần, chưa đăng nhập, hết số tin, thiếu liên hệ, trang từ chối), 10 ca Cafeland trên trang giả 6 bước (đăng được qua hộp hỏi AI, cho thuê + đường gõ tay, phí khác 0, chưa đăng nhập, thiếu liên hệ, không tải được phường / xã, nội dung trùng, ảnh lỗi, trang từ chối sau khi gửi, thiếu số dư) và 9 ca Guland trên trang giả kèm jQuery tối giản (bán nhà quận cũ + phường cũ, thuê căn hộ phường mới, đường không có, chưa đăng nhập, thiếu liên hệ, không tải được quận, ảnh lỗi, tin trùng, trang từ chối sau khi gửi; trang nhận đúng 3 ảnh) |
| `node scripts/listing-post/edit-smoke.cjs` | 15: thêm trạng thái duyệt mới nhất của tin đã đăng trong nhóm, đọc lỗi thì nhóm vẫn mở |
| `node scripts/listing-post/review-watcher-smoke.cjs` | 16: bộ theo dõi với DB / trang giả (lưu + dòng lịch sử khi trạng thái đổi, lý do từ chối, mỗi tài khoản một cửa sổ, lỗi đọc chỉ lưu, "không thấy tin" từ lần đọc thứ ba, tài khoản không phải Website, không mở được trang, giờ lượt kế, bật theo phiên / ngừng khi lỗi không tạm thời / thử lại sau 5 phút, dừng giữa lượt) và script đọc Batdongsan / Nhà Tốt / Mua Bán trên API giả (cửa sổ còn `about:blank` thì chờ) |
| `node scripts/listing-post/review-page-electron-smoke.cjs [thư mục ra]` | 9 (~30 giây): cửa sổ đọc thật trên trang giả Cafeland / Guland / Alonhadat (từng nhóm, lý do, `/forbidden.aspx`, lệnh 10 báo chưa đăng nhập), trang đăng nhập, Cloudflare, trang không tải xong, không mở được trang, dừng / đóng cửa sổ giữa lúc đọc |
| `node scripts/listing-post/run-form-ui-smoke.cjs` | 12 nhóm (nhóm 9–11 ở mục 12): nhóm 7 có dòng "Trên Nhà Tốt: Chờ duyệt" của chiến dịch đã chạy tin; nhóm 8 là hộp nhập mã (xếp hàng, Gửi tin, Để sau, đóng); nhóm 3b là đọc link (mở bằng tài khoản Website của trang, link Facebook / quá 2 link / link lỗi báo trong khung, chữ + ảnh link vào lượt AI, link đã đọc thay bằng tên nguồn trong tin nhắn, ảnh AI xếp để đăng tải lên thư viện, tin nhắn chỉ có link lỗi thì không gọi AI) |
| `node scripts/listing-post/link-reader-electron-smoke.cjs [thư mục ra]` | 17 (~25 giây): bộ đọc thật trên trang giả 6 trang + trang thường (chữ đúng, bỏ phần ngoài tin, ảnh đúng của tin), trang Batdongsan không phải tin (chờ 6 giây rồi đọc cách chung), Cloudflare, 404, trang trống, trang tự chuyển sang máy nội bộ, trang mở cửa sổ mới / tải tệp, link Facebook / máy nội bộ (từ chối ngay), huỷ giữa chừng, ảnh lỗi / quá 6 MB / không phải ảnh / quá 10 ảnh, Referer của lượt tải ảnh, chọn hồ sơ theo tài khoản Website |

## 8. Chưa làm / chưa biết

- Alonhadat không trả mã tin: block kết quả tìm tin trong Quản lý tin theo tiêu đề (mục 11). Chưa đăng thật lần nữa để thử đúng bước này sau khi
  đăng (phần tìm đã thử trên trang thật với tin thử); lý do "không được duyệt" của Alonhadat chưa thấy trên trang thật (đọc theo chữ "Lý do").
- Alonhadat "số tầng": lấy thẳng "Số tầng" của tin, chưa xét trang hiểu là số lầu hay tổng số tầng.
- Hạn mức ngày mặc định theo trang (Alonhadat tài khoản chưa chứng thực 2 tin) chưa làm, dựa vào WP10 khoá tới hết ngày.
- Bước sau khi bấm gửi đã đọc trên trang thật của cả 6 trang (mục 10).
- Guland, anh chốt 09/12/2026 ("Chốt các câu hỏi", qua hộp chọn):
  1. Số năm xây: khách nhập ở thẻ Guland (giữ như cũ, tin không có ô này).
  2. Diện tích đất ở: mặc định bằng diện tích của tin, khách sửa riêng nếu khác (`residentialArea` lấy từ `area`).
  3. Ô trang tự điền sẵn: giữ mặc định của trang, riêng "Tình trạng sổ" theo pháp lý của tin: tin chờ lấy sổ / không có sổ thì bỏ chọn "Sổ sẵn"
     (trang thật đọc 09/12/2026: ô `legal_book_status` không bắt buộc, chọn sẵn `so-san`, hiện với mọi loại sổ). Chưa chạy trên trang thật.
  4. Tên đường bắt buộc khi chọn Guland (form báo thiếu trước khi lưu); đường có mà không nằm trong danh sách của Guland thì vẫn WP04 lúc đăng.
  5. Tiêu đề có số điện thoại / link: không chặn trước, để Guland quyết. Chưa chọn dự án, diện tích xây dựng lấy bằng diện tích: giữ như vậy.
- Cafeland để lại tin nháp trên tài khoản khách khi lượt điền dừng giữa chừng (trang tự lưu nháp ngay từ bước 1). Chưa xoá tự động.
- Cafeland: chưa chọn dự án; giá thuê gửi là giá tháng (trang không hỏi đơn vị); đường gần giống tên ("Yersin" / "Bác sĩ Yersin") thì gõ tay, trang
  có thể hiện thành đường mới.
- Mua Bán, anh chốt 09/12/2026 (qua hộp chọn):
  1. Bán nhà: "Diện tích đất" khách nhập ở thẻ Mua Bán (form báo thiếu), không lấy bằng diện tích của tin; bán đất thì diện tích tin là diện tích đất
     (`landAreaLand`); diện tích sử dụng vẫn lấy bằng diện tích của tin.
  2. Pháp lý: "Sổ hồng" (nhà / căn hộ), "Sổ đỏ" (đất), "Hợp đồng mua bán" tự đổi; sổ chung / chờ sổ / giấy tay / không có sổ thì form bắt khách chọn
     pháp lý Mua Bán ở thẻ trang ("Giấy tờ hợp lệ" / "Giấy tờ khác"…).
  3. Giá theo m² mà tin thiếu diện tích: form báo thiếu diện tích, không đăng thành "Giá thỏa thuận" (`priceNeedsArea`). Tin không ghi nội thất thì
     để trống (không chọn "Nhà thô"); condotel chưa có danh mục tương ứng (WP06).
  4. Đường không có trong danh sách của Mua Bán: ghi kèm số nhà, không bấm "Thêm tên đường"; không tích "Hiển thị số nhà" (giữ).
  5. Chỉ "Tin miễn phí" (10 ngày, tặng sau mỗi 30 ngày): hết lượt thì WP10 khoá tới hết ngày, tin giữ lại tới ngày có lượt mới (giữ).
- Mua Bán để lại tin ở "Cần mua dịch vụ" khi bước 2 không chọn được "Tin miễn phí" (WP07): app chưa tự ẩn / mua dịch vụ, khách tự xử lý trên trang.

## 9. Đọc link trong AI nhập liệu

Phương án mục 3.5 "Đọc link". Anh giao "Làm tiếp đọc link" (08/12/2026).

### 9a. Cách chạy

- Khách dán link tin vào khung AI. Renderer ([useListingAi.ts](../src/renderer/src/components/ListingPost/useListingAi.ts)) tách link khỏi tin nhắn
  (`extractListingLinks`), báo ngay link không mở (`listingLinkRefusal`: Facebook / Zalo / TikTok / Instagram / Messenger, máy trong mạng nội bộ,
  link kèm tên đăng nhập, không phải http / https), mở tối đa 2 link mỗi lượt qua IPC `read_link` (link sau báo gửi lượt sau). Lượt `read_link`
  mới huỷ lượt đang chạy.
- Main ([listingLinkReader.ts](../src/main/services/listingLinkReader.ts)): cửa sổ ẩn riêng (sandbox, tắt tiếng, chặn cửa sổ mới / tải tệp, chặn
  trang tự chuyển sang link không mở), hồ sơ là `persist:account_<id>` khi khách đã chọn tài khoản Website của đúng trang đó trong form và tài
  khoản là của chính nhân viên (cookie đã qua Cloudflare), còn lại phiên tạm trong RAM `listing-link-read`. UA mặc định của Electron (UA giả bị
  Cloudflare của Batdongsan giữ, xem CLAUDE.md). Không chờ `loadURL` xong (trang có quảng cáo treo), đọc trang 800 ms / lần qua
  `mainFrame.executeJavaScript`, tối đa 45 giây.
- Script trang ([listingLinkPage.ts](../src/main/services/listingLinkPage.ts)), cấu trúc đọc trên trang thật 08/12/2026:
  - Mua Bán: `__NEXT_DATA__` `props.pageProps.classified` (danh mục, giá, địa chỉ, địa chỉ mới, thông số, mô tả HTML, ảnh `url` / `source_url`).
  - Nhà Tốt: `__NEXT_DATA__` `props.initialState.adView.adInfo` (`ad`, `ad_params`; loại tin theo `ad.type`: `s` bán, `u` cho thuê; danh mục
    của Nhà Tốt không ghi bán / thuê).
  - Batdongsan: `h1.re__pr-title`, đường dẫn danh mục, khối đặc điểm, địa chỉ, mô tả; ảnh `file4…/resize/1275x717` và `crop/…` (bỏ ảnh chia sẻ
    600x315).
  - Alonhadat: `article.property` (bỏ form phản ánh, tin liên quan); ảnh `/files/properties/…/images/`.
  - Cafeland: cột trái của `h1.head-title` (bỏ ghi chú, bản đồ, gợi ý tìm kiếm); ảnh `member-listings/images/`.
  - Guland: `.dtl-col-lft` + `h1.dtl-tle`; ảnh tìm theo mã tin trong mã trang (`/images/posts/<mã>/detail/`), ảnh nạp chậm nên không đọc thẻ img.
  - Trang khác (và trang của 6 trang mà không phải trang tin, chờ thêm 6 giây): `og:title`, `og:description`, chữ của `main` / `article` / body bỏ
    menu, chân trang, quảng cáo; ảnh `og:image` + ảnh trong trang từ 400×250.
  - Cloudflare (tiêu đề "Just a moment" / "Chờ một chút", khung Turnstile) thì chờ tiếp; hết 45 giây báo câu Cloudflare.
- Ảnh: tải bằng phiên của cửa sổ đọc (`ses.fetch`), tối đa 10 ảnh mỗi link, mỗi ảnh ≤ 6 MB, tổng ≤ 30 MB, chỉ nhận JPEG / PNG / WebP theo byte đầu.
  Referer như trình duyệt: ảnh cùng tên miền gửi cả đường dẫn trang, khác tên miền chỉ gửi tên miền trang (gửi cả đường dẫn thì Chromium huỷ lượt
  tải: "Cancelling request … with invalid referrer"; lần thử đầu chỉ Alonhadat tải được ảnh vì ảnh cùng tên miền).
- Renderer đưa chữ link thành một nguồn "Link {trang}" (trong ngân sách chữ chung 30.000), ảnh link thành ảnh đính kèm "Ảnh link N" (trong 15 ảnh
  mỗi lượt), đi chung đường đọc AI + tải ảnh AI xếp "để đăng" lên thư viện. Link đã đọc được thay bằng "[Link {trang}]" trong tin nhắn gửi AI, và với
  6 trang có bộ đọc riêng không gửi đường dẫn: trang giữ đường dẫn cũ khi người đăng sửa tin (thử thật: đường dẫn Batdongsan ghi "90m2", tin đã
  sửa thành 80 m²), AI đọc đường dẫn thì hỏi lại diện tích. Trang khác vẫn gửi đường dẫn kèm câu "khác nội dung thì theo nội dung". Tin nhắn chỉ có
  link mà không đọc được link nào thì không gọi AI.

### 9b. Thử trên trang thật (08/12/2026, chỉ đọc trang công khai)

- Bộ đọc thật (Electron, phiên tạm, không đăng nhập) trên một tin công khai của mỗi trang: đọc đủ chữ cả 6 trang trong 1–3 giây / link, không gặp
  Cloudflare; ảnh: Batdongsan 5, Nhà Tốt 10, Mua Bán 1, Alonhadat 5, Cafeland 6, Guland 6 (sau khi sửa Referer). Trang tin tức (VnExpress) đọc
  theo cách chung.
- Một lượt AI thật (model 39, qua đường gọi của `live-ai-lib.cjs`, không ghi dữ liệu app) với chữ + ảnh của 3 link: Nhà Tốt điền 15 ô, Mua Bán 14 ô,
  Batdongsan 17 ô (sau khi bỏ đường dẫn), tiêu đề / mô tả không có SĐT. AI không lấy ảnh nào để đăng: ảnh trên 6 trang đều có logo của trang
  (Batdongsan, Chợ Tốt), đúng luật đang có (ảnh có logo / SĐT người khác không dùng); AI báo khách gửi ảnh gốc.

### 9c. Chưa làm / chờ anh chốt

- Ảnh tải từ link gần như luôn có logo của trang nên không dùng để đăng được; vẫn tải (tốn token đọc ảnh) vì có ảnh thông tin (lịch thanh toán,
  mặt bằng) và trang khác có thể có ảnh sạch. Muốn bỏ tải ảnh của 6 trang thì anh chốt.
- Link Facebook / Zalo chưa đọc (phương án để sau).
- Link của trang yêu cầu đăng nhập mới xem (tin nháp, trang quản lý) chỉ đọc được khi khách chọn tài khoản Website của trang đó trong form.

## 10. Đăng thử thật (08–09/12/2026)

Anh cho đăng thử từng trang ("Cho đăng thử từng trang") và chốt 09/12/2026: app (và các lần đăng thử) chỉ bấm nút xác nhận đơn khi tổng tiền trên
trang đúng 0 đ, đọc ngay trước cú bấm ("Cho bấm khi tổng 0 đ"); Batdongsan hỏi "Tin đăng cần chỉnh sửa" thì bấm "Không, tiếp tục". Mỗi trang một tin
miễn phí trên tài khoản của anh, tin bán nhà Quận 7 dùng chung cho mọi bài kiểm. Bước sau khi bấm gửi trên trang thật khác các bản đoán trước:

| Trang | Sau khi bấm gửi (trang thật) | Script kết quả nay |
|---|---|---|
| Batdongsan | Có thể hiện hộp "Tin đăng cần chỉnh sửa" (cảnh báo, vd giá thấp so với khu vực), rồi bước "Thanh toán" ngay trong `/nguoi-ban/dang-tin`, tổng 0 đ (khuyến mãi tin thường), bấm "Thanh toán" xong trang "Kết quả giao dịch … Mã tin N" (không có link tin) | Bấm "Không, tiếp tục" một lần; đọc "Tổng tiền" của khung có nút, đúng 0 đ thì bấm "Thanh toán" một lần, khác 0 đ thì WP07; link `/nha-dat/tin-pr<mã>` |
| Nhà Tốt | Chuyển `nhatot.com/dashboard/pos/new/<mã>?created=yes` "Chọn hạng tin đăng" (tin đã tạo, chưa trả phí), hạng Cơ Bản 0 ₫ → "Tiếp tục" → hộp "Xác nhận đơn hàng" TỔNG GIÁ 0 ₫ → "Xác nhận" → "Chúc mừng, bạn được Nhà Tốt tặng tin đăng miễn phí! … Đợi duyệt" | Bấm theo từng bước khi giá đúng 0 ₫; khác 0 ₫ thì WP07 kèm "tin {mã} đã tạo, chưa hiển thị" (tin nằm ở "Cần thanh toán") |
| Mua Bán | Bước 2 xong chuyển `/thanh-toan` (Tin miễn phí 0đ, MBPay, "Tổng thanh toán: 0đ"), bấm "Thanh toán" → `/service-succeeds` "Cảm ơn bạn đã mua dịch vụ", tin hiện sau vài giây | Đúng 0 đ thì bấm "Thanh toán"; chưa vẽ xong dòng tổng thì chờ; khác 0 đ thì WP07 (tin nằm ở "Cần mua dịch vụ") |
| Cafeland | Gửi form xong chuyển Quản lý tin (`/tai-khoan/tin-dang.html`, "Thao tác đã được ghi nhận."), hàng tin có `listing_id=<mã>` và cột trạng thái "Chờ duyệt" | Đọc hàng có tiêu đề trùng tin vừa gửi (bộ chạy truyền tiêu đề), lấy mã tin, link, trạng thái |
| Guland | `redirect_url` là trang "Tin đã đăng" của tài khoản (`/tin-da-dang-<mã tài khoản>?status=0`), không có mã tin | Đọc thẻ đầu của trang "Chờ duyệt" (tin mới nhất), "Mã tin: N" |
| Alonhadat | Ở lại trang đăng tin, hộp `.submit-result-box` "Đăng tin thành công. Tin của bạn sẽ được đăng sau khi kiểm duyệt." với link "Xem tin vừa đăng" trỏ `/quan-ly-ca-nhan.html` (không có mã tin); không có bước thanh toán | Như bản đoán: `posted`, link là trang quản lý (block điền 10,4 giây, 3 ảnh; mã an toàn anh tự gõ, khối kiểm mã trả đúng; bấm "Đăng tin" tới kết quả 1,5 giây). Sau đó thêm: tìm mã tin trong Quản lý tin theo tiêu đề (mục 11) |

Dữ liệu chiến dịch có thêm `siteStatus` (chữ trạng thái trang báo lúc đăng, vd "Chờ duyệt"). Đọc lại bằng script trạng thái duyệt (mục 11) trước khi dọn: cả 5 tin "Đang
hiển thị". Dọn 02:0x VN 09/12/2026 (cách nhẹ nhất mỗi trang, không xoá): Batdongsan "Hạ tin"
(lý do "Tôi không muốn bán/cho thuê nữa", hoàn tiền 0 đ), Nhà Tốt "Đã bán / Ẩn tin" (lý do "Không muốn bán nữa"), Mua Bán "Ẩn tin", Cafeland "Ẩn"
(form `/tai-khoan/tin-dang/<mã>/an`), Guland đổi trạng thái sang "Ngưng bán". Alonhadat (đăng 07:10 VN 09/12, mã 19272090) "Tạm dừng" lúc còn
chờ duyệt bằng đúng lệnh của nút (`Handler.ashx?command=32&id=<mã>`, trang trả "1;Đã tạm dừng"), tin sang nhóm "Tin tạm dừng đăng"; chưa đọc được
lúc đã duyệt (Alonhadat duyệt trong giờ làm việc, không để tin thử hiện công khai). Tin thử Mua Bán của lần trước (mục 0) đã ẩn từ trước.

## 11. Theo dõi trạng thái duyệt

- Sau khi đăng (kể cả tin đã tạo mà chờ thanh toán), bộ chạy ghi tin để theo dõi (`addListingReview`, RPC `review_add`) sau khi đã báo kết quả
  của tin; ghi lỗi không đổi kết quả.
- Alonhadat không trả mã tin lúc đăng (anh: "Làm luôn" 09/12/2026): trang Quản lý cá nhân liệt kê tin theo nhóm bằng
  `POST /publish/handler/Handler.ashx?command=1&status=<nhóm>` (cookie; 1 đã duyệt, 0 chờ duyệt, 2 không được duyệt, 4 tạm dừng đăng, 5 hết hạn;
  20 tin mới nhất), mỗi hàng có `input#id` = mã tin, `.title a` = link `/…-<mã>.html`, tiêu đề, ngày đăng / hết hạn. Script bấm "Đăng tin" ghi lại
  các tin cùng tiêu đề đang có ở nhóm chờ duyệt / đã duyệt ngay trước cú bấm (`aloSnapshotTitle`); hộp "Đăng tin thành công" hiện thì script kết
  quả tìm tin có tiêu đề trùng hẳn mà chưa có trong danh sách đó, mã lớn nhất (`aloFindPosted`, thử 3 lần cách 1 giây), trả mã tin + link tin +
  "Chờ duyệt"; không tìm được thì vẫn là đã đăng, link là trang Quản lý, không theo dõi tin đó. Thử trên trang thật 09/12/2026 (chỉ đọc, tin thử
  19272090 đã tạm dừng): tìm đúng mã + link theo tiêu đề; kiểu so "trùng 60 ký tự đầu" bắt nhầm tin có tiêu đề dài hơn nên bỏ, chỉ nhận tiêu đề
  trùng hẳn (trang hiện đủ tiêu đề).
- Lịch do DB quyết (V738, bảng `private.auto_listing_post_reviews`; anh chốt giữ lịch này 09/12/2026): đọc lần đầu 10 phút sau khi đăng, rồi
  30 phút, 1, 2, 4, 8, 12 giờ; thôi khi trạng thái là Đang hiển thị / Không được duyệt / Đã ẩn / Hết hạn / Đã xoá hoặc quá 7 ngày; tài khoản đã
  xoá thì thôi.
- Desktop ([listingReviewWatcher.ts](../src/main/services/listingReviewWatcher.ts), nối ở [listingReviewHost.ts](../src/main/services/listingReviewHost.ts)):
  bật khi tổ chức bật đăng tin (chốt lúc đăng nhập), lượt đầu 90 giây sau khi đăng nhập, lượt kế theo giờ DB trả (1–30 phút), 30 tin tới lượt thì
  đọc tiếp sau 1 phút, DB lỗi thì 5 phút; DB chưa có bảng / tính năng tắt / hết phiên thì ngừng tới lần đăng nhập sau; máy vừa thức sau khi ngủ thì
  chờ. Mỗi tài khoản mở một cửa sổ ẩn bằng hồ sơ trình duyệt của tài khoản (áp proxy của tài khoản trước; không đọc được proxy thì không mở), mở
  trang quản lý tin rồi chạy script chỉ đọc ([listingReviewPage.ts](../src/main/services/listingReviewPage.ts)) cho từng tin, không bấm gì.
  Gọi DB: một `review_due` mỗi lượt, một `review_save` mỗi tin đã đọc.
- Cách đọc từng trang (thử trên 5 tin thật 09/12/2026; Batdongsan "Đã hạ", Cafeland "Đang ẩn", Guland "Ngưng bán", Nhà Tốt nhóm "Đã ẩn" cũng
  đọc lại sau khi dọn):

| Trang | Mở | Đọc |
|---|---|---|
| Batdongsan | Quản lý tin người bán | POST `api.batdongsan.com.vn/bff-seller/listing-search` (cookie) theo mã tin; `StatusInfo.Status` 7 / 10 đang hiển thị, 6 chờ hiển thị, 2 chờ duyệt, 12 chờ thanh toán, 5 không duyệt (lý do ở `Note`), 9 đã hạ, 8 hết hạn |
| Nhà Tốt | `chotot.com/my-ads` (cookie `privateToken` chỉ có ở chotot.com) | GET `gateway.chotot.com/v1/private/theia` với header `ad-type` = nhóm (chờ duyệt, đang hiển thị, bị từ chối, đã ẩn, cần thanh toán…), chỉ hỏi nhóm có tin theo `counting`; khớp `ad_id` hoặc `list_id` |
| Mua Bán | Trang chủ (token ở `localStorage`) | GET `/listing/v1/classifieds/my-classifieds?keyword=<mã>` (Bearer); `status_id` 555 đang hiển thị, 556 chưa hiển thị, 557 tin lỗi (`first_error_message`), `is_hidden` / `is_expired` |
| Cafeland | `id.cafeland.vn/tai-khoan/tin-dang.html` | Trang `?search=<mã>`, hàng có `listing_id=<mã>`, cột `listing-status-column` |
| Guland | Trang chủ (lấy mã tài khoản từ link "Tin đã đăng") | Trang "Tin đã đăng" theo từng nhóm (`status` 0 chờ duyệt, 1 cần bán, 1002 bị loại bỏ, 3 quá hạn, 2 / 5 / -1 ngưng bán / đã bán / lưu riêng tư), thẻ "Mã tin: N" |
| Alonhadat | `/quan-ly-ca-nhan.html` (chưa đăng nhập thì trang chuyển sang `/forbidden.aspx`) | Lệnh 10 kiểm đăng nhập ("1"); rồi `command=1&status=<nhóm>` với ô tìm `id=<mã>` (như nút "Tìm" của trang) theo nhóm 0 chờ duyệt, 1 tin đã duyệt (đang hiển thị), 2 không được duyệt (lý do đọc theo chữ "Lý do", chưa thấy trên trang thật), 4 tạm dừng đăng (đã ẩn), 5 hết hạn; thử trên trang thật 09/12/2026: tin thử ra "Tạm dừng đăng", mã sai ra "không thấy tin", 240 ms |

- Chưa thấy tin trong trang quản lý ngay sau khi đăng (trang chưa kịp liệt kê) thì hai lần đầu lưu là lỗi đọc, từ lần thứ ba mới ghi "không thấy
  tin". Script chạy khi cửa sổ còn `about:blank` (trang chưa vào) thì coi như đang tải, không hiểu là chưa đăng nhập.
- Trạng thái đổi thì ghi một dòng vào lịch sử chạy của chiến dịch (câu ở mục 6). Form sửa tin hiện trạng thái mới nhất ở chiến dịch đã chạy tin
  ("Trên {trang}: …", nút "Xem tin"): mở form sửa gọi thêm một `review_list`; đọc lỗi thì form vẫn mở, chỉ không có dòng này.
- Chưa làm: tab Kết quả chạy chưa có cột trạng thái duyệt; trạng thái theo dõi chưa có trên Web / iOS; chưa chạy trong app Electron thật với tài
  khoản thật (script đọc đã thử trên trang thật bằng trình duyệt, cửa sổ ẩn đã thử trên trang giả); câu cho khách anh đã duyệt 09/12/2026 (mục 6).


## 12. Chặn ở form lúc soạn tin (09/12/2026)

> Phần kiểm trên trang (liên hệ, địa chỉ; ý 3–4 dưới đây và mục 12a) **đã gỡ khỏi app** cùng ngày, xem mục 15. Ý 1–2 (ô riêng của trang, ảnh) vẫn giữ.

Anh yêu cầu ("…cần thông tin nào thì yêu cầu khách hàng nhập thông tin vào form, chặn ở bước tạo chiến dịch, chứ ko phải chạy xong tới bước đó cần
rồi mới thông báo khách hàng…", rồi "Sửa cả 4 chỗ"). Rà lại: form đã chặn lưu khi thiếu ô bắt buộc, quá độ dài, SĐT trong tiêu đề, lựa chọn không có
trên trang, thiếu ảnh, gói / phí. Bốn chỗ trước đây chỉ lộ ra lúc chạy, nay chặn ở form:

1. **Ô riêng của trang** (tin không có ô này, ví dụ Mua Bán "Diện tích đất", Guland "Số năm xây") và **lựa chọn trang không có**: ô nhập / chọn hiện
   ngay trong phần của trang ở form (`InlineSiteInput` trong `ListingSiteCard.tsx`), không cần bấm "Sửa riêng". Câu đổi theo (anh duyệt lại
   09/12/2026, thay câu "Bấm "Sửa riêng" ở phần {trang} để…").
2. **Ảnh**: bộ trường của từng trang có `photos.formats` / `maxBytes` / `maxTotalBytes` (Batdongsan JPG / PNG / GIF ≤ 15 MB; Nhà Tốt thêm WebP;
   Alonhadat tổng ≤ 29 MB; Cafeland JPG / PNG ≤ 10 MB; Guland JPG / PNG / GIF / WebP; Mua Bán JPG / PNG / GIF ≤ 6 MB; theo trang thật đọc 08/12).
   Form lấy loại tệp và dung lượng từ thư viện media (`mimeType`, `sizeBytes` lưu vào ảnh của tin); ảnh không rõ thì bỏ qua (`listingPhotoIssues`).
   Cần V738 sinh lại để bộ trường trong DB có các khoá này.
3. **Liên hệ của tài khoản** và 4. **địa chỉ không có trong danh sách của trang**: kiểm trên trang lúc soạn (`src/shared/listingPostPrecheck.ts`).
   Khi đã chọn tài khoản của trang và ô địa chỉ không còn lỗi, form chờ 1,5 giây rồi nhờ app (`listing-post:call` lệnh `precheck`,
   `src/main/services/listingPrecheckService.ts`) mở trang đăng tin trong cửa sổ ẩn bằng phiên + proxy của tài khoản, chạy block
   `[engine] web_post_<trang>_precheck` (V740) rồi đóng. Block kiểm đăng nhập, tên / SĐT liên hệ (Alonhadat, Cafeland, Guland, Mua Bán), chọn địa
   chỉ như lúc đăng rồi **dừng: không bấm gửi / "Tiếp tục" / "Lưu nháp", không gõ mã an toàn, không bấm "Thêm tên đường"**. Cafeland chỉ kiểm liên
   hệ (chọn loại tin là trang tự lưu nháp). Địa chỉ không có thì block trả danh sách của trang, form hiện ô chọn trong phần của trang (ghi vào ô
   riêng của trang). Thiếu liên hệ / địa chỉ không có thì chặn lưu; chưa đăng nhập, trang đòi xác minh, tài khoản đang chạy chiến dịch, lỗi
   mở trang thì báo một dòng và **không chặn** (lúc đăng bộ chạy vẫn kiểm lại như trước). Tối đa 2 cửa sổ cùng lúc, mỗi tài khoản một lượt, hạn 120
   giây; sửa địa chỉ trong lúc kiểm thì huỷ lượt cũ. Kết quả giữ theo giá trị (sửa tiêu đề không kiểm lại); nút "Kiểm tra lại".

Câu cho khách mới (anh duyệt từng câu 09/12/2026 qua hộp chọn; câu thiếu liên hệ anh chọn nói rõ chỗ cập nhật):

- Ô riêng: "{trang} cần {ô}. Nhập ở phần {trang}." / "… Chọn ở phần {trang}."; lựa chọn không có: "{trang} không có lựa chọn "{giá trị}" cho {ô}.
  Chọn ở phần {trang}."
- Ảnh: "{trang} chỉ nhận ảnh {JPG, PNG, …}; ảnh "{tên}" là {ĐUÔI}." (nhiều ảnh: "…; N ảnh của tin không đúng định dạng (ví dụ "{tên}")."); "{trang}
  nhận mỗi ảnh tối đa {N} MB; ảnh "{tên}" nặng {M} MB." (nhiều ảnh: "…; N ảnh của tin nặng hơn (ví dụ "{tên}" {M} MB)."); "{trang} nhận tổng dung
  lượng ảnh tối đa {N} MB; ảnh của tin nặng {M} MB."
- Kiểm trên trang: "Tài khoản {trang} chưa có tên hoặc số điện thoại liên hệ. Cập nhật thông tin cá nhân trên {trang} trong tab Trình duyệt của tài
  khoản rồi bấm "Kiểm tra lại".";
  "{trang} không có {ô} "{giá trị}" trong danh sách. Chọn ở phần {trang}." (trang không trả danh sách: "… Sửa địa chỉ của tin."); "Guland bắt buộc
  chọn đường trong danh sách của khu vực này, không có đường "{đường}". Chọn đường ở phần Guland." (không có danh sách: "… Sửa tên đường của tin.");
  dòng trong phần của trang: "Đang kiểm tra tin trên {trang}…", "Đã kiểm tra trên {trang}.", "Tài khoản chưa đăng nhập {trang}. Đăng nhập trong tab
  Trình duyệt của tài khoản rồi bấm "Kiểm tra lại".", "{trang} đang đòi xác minh. Mở tab Trình duyệt của tài khoản để kiểm tra rồi bấm "Kiểm tra
  lại".", "Tài khoản đang đăng tin khác, chưa kiểm tra được trên {trang}. App kiểm lại khi đăng.", "Chưa kiểm tra được tin trên {trang}. App kiểm lại
  khi đăng."; nút "Kiểm tra lại"; dòng chân form khi đang kiểm: "Đang kiểm tra tin trên {trang}…".

Kiểm:

| Lệnh | Kiểm |
|---|---|
| `node scripts/listing-post/precheck-smoke.cjs` | 16: định dạng / dung lượng ảnh theo trang, bộ kiểm lúc lưu có lỗi ảnh, bộ trường nhận / từ chối khoá ảnh mới, câu ô riêng; giá trị gửi kiểm (chỉ ô block cần, khoá ổn định), kết quả block → kết quả kiểm (block bản trước không có `field` thì không chặn), lỗi chặn lưu + dòng trong phần của trang; phần chạy ở tiến trình chính với cửa sổ giả (đúng tài khoản, khác trang / khác nhân viên / không phải Website thì từ chối không mở trang, đang chạy chiến dịch thì không mở trang, DB chưa có block, huỷ giữa chừng, quá giờ, tối đa 2 cửa sổ, mỗi tài khoản một lượt) |
| `node scripts/listing-post/run-form-ui-smoke.cjs` | 12 nhóm: thêm nhóm 9 (phường không có trên Batdongsan → chặn lưu, chọn trong danh sách trang trả về, kiểm lại đạt thì mở Lưu), 10 (thiếu liên hệ chặn lưu, "Kiểm tra lại", chưa đăng nhập thì không chặn), 11 (ảnh WebP chặn lưu với Batdongsan, bỏ ảnh thì hết; Mua Bán nhập "Diện tích đất" ngay ở phần trang); nhóm 1 chờ "Đã kiểm tra trên Batdongsan." trước khi mở Lưu |
| `SMOKE_ONLY=pre node scripts/listing-post/blocks-electron-smoke.cjs [thư mục ra]` | 24 ca (~2 phút): 6 block kiểm thật trên trang giả, giá trị dựng như form; đạt / chưa đăng nhập / thiếu liên hệ / phường không có trong danh sách (trả danh sách của trang; Alonhadat thử phường cũ rồi phường mới) / Guland đường không có / Mua Bán đường không có thì vẫn đạt; Nhà Tốt mở danh sách từng bước khi hộp nhớ địa chỉ tỉnh khác (mục 12a); Mua Bán không để lại nháp, nháp cũ của khách trả về như cũ; mọi ca kiểm trang giả không ghi thao tác gửi, không tạo tin, không bấm "Thêm tên đường", không hỏi mã an toàn, không tải ảnh. Bài đầy đủ (không `SMOKE_ONLY`) 68 ca, 44 ca đăng tin cũ vẫn đạt sau khi sửa script địa chỉ |
| `node scripts/listing-post/runner-smoke.cjs` | 126: danh sách block của V740 gồm 6 block kiểm |
| `LC_ALL=C CHAT_REPO=<akaAgentChatApi> node scripts/listing-post/v738-smoke.cjs` / `v740-smoke.cjs` | 95 / 51, sau khi sinh lại V738 (khoá ảnh của bộ trường) và V740 (6 block kiểm) |

### 12a. Thử thật bước kiểm (09/12/2026)

Anh yêu cầu ("Thử thật bước kiểm"). Chạy đúng script trong trang của 6 block kiểm (V740) trên trang đăng tin thật, tài khoản của anh trong trình duyệt
của app: nạp script vào trang, `page.open` không làm gì (đã mở trang sẵn), `page.evaluate` gọi thẳng hàm. Không bấm gửi / "Tiếp tục" / "Lưu nháp" /
"Thêm tên đường", không gõ mã an toàn. Địa chỉ thử: Quận 7 TP.HCM (Phường Tân Phong, cũ; Phường Tân Hưng, mới; đường Nguyễn Thị Thập) và một
phường không có thật.

| Trang | Kết quả (sau khi sửa) |
|---|---|
| Batdongsan | đúng địa chỉ: đạt; phường không có: trả đủ 10 phường của trang |
| Nhà Tốt | TP.HCM: đạt (2,5 giây); phường không có: trả 10 phường; tin ở Hà Nội khi hộp còn nhớ địa chỉ TP.HCM lần trước: đạt (6,5 giây) |
| Alonhadat | đạt (0,9 giây); phường cũ lẫn phường mới đều không có: trả 12 phường |
| Cafeland | trang bán và trang cho thuê: đạt (có tên + SĐT liên hệ) |
| Guland | đạt, đường chọn được trong danh sách (7,7 giây); phường cũ không có mà phường mới có: đạt theo phường mới; cả hai không có: trả 10 phường |
| Mua Bán | đạt (15 giây); phường không có: trả 10 phường |

Sửa (chỉ ở script trong trang, V740 sinh lại; Nhà Tốt và Batdongsan dùng chung script địa chỉ với lúc đăng nên lúc đăng cũng được sửa theo):

1. Batdongsan: phường không có thì danh sách trả về chỉ có 4 / 10 phường (xoá ô tìm xong trang vẽ lại danh sách dần): lấy danh sách lúc vừa mở
   (`bds-common.page.js`, `pick`).
2. Nhà Tốt: hộp địa chỉ có ba kiểu danh sách: danh sách từng bước trong hộp (`[data-clad="List Item"]`), danh sách thả xuống
   (`li[role="menuitem"]`, khi hộp tự điền tỉnh / quận lần trước) và drawer riêng "Chọn tỉnh/thành phố" / "Chọn quận/huyện" / "Chọn phường/xã" (mở
   một cấp vừa xoá; hộp "Chọn địa chỉ" ẩn đi). Script nhận cả ba (`levelItems`, `stepList` trong `nhatot-address.page.js`).
3. Nhà Tốt: cửa sổ chạy ngầm không có tiêu điểm (`document.hasFocus()` false) nên `focus()` không phát sự kiện, ô quận / phường không mở danh
   sách: phát tay `focus` + `focusin`.
4. Nhà Tốt: danh sách vừa mở còn chạy hiệu ứng, bấm ngay thì trang bỏ qua cú bấm: chờ 0,5 giây rồi đọc lại danh sách mới chọn.
5. Nhà Tốt: block kiểm gọi chung script chọn đường với lúc đăng nên bấm "+ Thêm tên đường" khi trang không có gợi ý (chỉ ghi tên vào ô, không gửi
   gì); nay block kiểm truyền `noAdd` (`nhatot-street.page.js`), thấy nút là đủ, không bấm.
6. Mua Bán: chọn danh mục / địa điểm thì trang lưu nháp vào localStorage "mbn_posting_classified" của tài khoản, lần mở trang sau hỏi "khôi phục"
   (trước khi kiểm không có khoá này). Block kiểm ghi lại nháp trước khi làm gì và trả về đúng như cũ khi xong, kể cả khi trang đang hỏi khôi phục nháp
   của khách và block bấm "Đăng tin mới" (`muaban-precheck.block.js`).

Không để lại gì trên tài khoản: không trang nào có tin mới hay nháp mới; Nhà Tốt chỉ còn khoá localStorage sẵn có của trang; Batdongsan không có khoá
nháp; Mua Bán sau khi sửa không còn khoá nháp, mở lại trang không hỏi khôi phục; Cafeland localStorage / sessionStorage không đổi. Script thử chỉ để
trong `sessionStorage` của tab, đã xoá.

Bài kiểm thêm (`blocks-electron-smoke`): trang Nhà Tốt giả có chế độ `stepdrawer` (drawer riêng từng cấp, xoá một cấp xoá các cấp dưới, danh sách bỏ
qua cú bấm trong 500 ms đầu), ca `preNtStep` / `preNtStepWard` (script trước khi sửa hỏng cả hai); `preMbRestore` (nháp cũ trả về đúng), các ca Mua
Bán khác kiểm không còn nháp.

## 13. Chạy thử bằng app thật, dừng trước nút đăng (09/12/2026)

Anh yêu cầu ("ok apply rồi test bằng app thật đi, dừng ở bước click đăng tin cuối cùng là được, chạy giả lập nhiều loại data lên xem coi có lỗi
gì ko"). V738 + V740 apply 11:51–11:56 VN (biên nhận `migrations/snapshots/listing-post-v738-v740/apply-receipt.json`). App dev (nhánh này) chạy với
biến `AKA_LISTING_POST_STOP_BEFORE_SUBMIT=1`: bộ chạy làm mọi bước tới ngay trước cú bấm đăng (Alonhadat: trước mã an toàn) rồi dừng tin với WP06
"Chạy thử: đã điền xong form <trang>, dừng trước nút đăng tin (không đăng)", không ghi dấu gửi. Biến này chỉ có ở máy chạy thử; bản phát hành không
đặt. Tài khoản: nhân viên 4 (tổ chức 1), 6 tài khoản Website mới, anh tự đăng nhập từng trang.

8 tin thử soạn qua đúng IPC của form (`listingPostCall` kiểm, lưu): v1 bán nhà hẻm Quận 7; v2 cho thuê căn hộ Cầu Giấy có dự án; v3 bán đất Đà Nẵng
giá theo m²; v4 cho thuê phòng trọ Bình Thạnh; v5 bán căn hộ Thủ Đức giá thoả thuận, mô tả có emoji, 6 ảnh; v6 cho thuê văn phòng Hoàn Kiếm; v7 bán
biệt thự Thủ Dầu Một (tỉnh cũ); v8 bán nhà mặt phố Cần Thơ chỉ 1 ảnh.

| Tin | Batdongsan | Nhà Tốt | Alonhadat | Cafeland | Guland |
|---|---|---|---|---|---|
| v1 | tới bước phí: 66.900 đ, dừng WP03 | hộp địa chỉ không mở (WP05) → sửa; lần 2 điền xong | điền xong | trang từ chối nội dung trùng ≥ 70% tin thử hôm trước | tải ảnh lỗi → sửa; lần 2 điền xong |
| v2 | báo nhầm không có "Quận Cầu Giấy" (WP04, đóng tin) → sửa; sau V742: WP03 54.600 đ | điền xong | điền xong | điền xong | điền xong |
| v3 | WP03 66.150 đ | hộp địa chỉ không mở (WP05) → sửa; sau V742: điền xong | điền xong | mở trang báo mất mạng (NET01) → sửa; lần 2: điền xong | điền xong |
| v4 | không có ô "Pháp lý" (WP05) → sửa; sau V742: điền xong | điền xong | điền xong | NET01 → sửa; lần 2: trang bắt "Số người tối đa" (WP04) → sửa (V743) | form chặn: thiếu số tầng, vị trí đường |
| v5 | WP03 60.300 đ | form chặn: thiếu giá | form chặn: không có "Thoả thuận" | NET01 → sửa | form chặn: thiếu tổng giá |
| v6 | không có ô "Pháp lý" (WP05) → sửa; sau V742: WP03 52.500 đ | điền xong | điền xong | NET01 → sửa; lần 2: trang bắt "Thời hạn thuê tối thiểu" (WP04) → sửa (V743) | form chặn: thiếu vị trí đường |
| v7 | WP03 47.550 đ | điền xong | điền xong | NET01 → sửa; lần 2: bước địa chỉ quá 90 giây (WP05) | điền xong |
| v8 | form chặn: cần ≥ 3 ảnh | form chặn: cần ≥ 3 ảnh | form chặn: thiếu đường trước nhà | NET01 → sửa | điền xong |

Batdongsan dừng ở WP03 là đúng: tài khoản thử hết tin miễn phí nên trang báo phí, mức tối đa đặt 0 đ. Mua Bán không chạy được quá bước kiểm lượt
miễn phí: tài khoản thử hết lượt tới 08/01/2027 (WP10, đúng). Ô "form chặn" là bước kiểm lúc soạn tin báo đúng (dữ liệu thiếu cho trang đó).

Lỗi tìm ra và sửa:

1. Tab Trình duyệt của tài khoản Website hiện trang quét data thay cho trang đăng tin, form thiếu tài khoản: snapshot tài khoản Desktop
   (`aka_agent_desktop_account_snapshot`) không trả `web_site`; app đọc thêm `web_site` cho dòng Website (`attachWebSites` ở
   `desktopUiRepository.ts`).
2. Ô số sửa riêng cho trang ("1.200", "62,5", "8,5 tỷ") đọc sai (1.200 thành 1,2): `listingSiteNumber` dùng chung cho bộ kiểm, ô nhập
   (`ListingSiteCard`) và dữ liệu gửi block (`listingPostRun.ts`).
3. Tải ảnh lỗi `waitForSelector timeout: [data-aka-post="photos"]` (Batdongsan, Alonhadat, Guland): trang thật ẩn ô chọn tệp, `page.uploadFile`
   chỉ nhận phần tử đang hiện; nay nhận cả `input[type=file]` ẩn (`resolveFileInput`, `pageController.ts`). Trang giả ẩn ô chọn tệp như trang thật.
4. Cafeland: lượt sau báo "ERR_FAILED (-2) loading …" (NET01, 4 lần liền là tạm dừng): form lượt trước còn dở, trang gắn hộp "Rời trang?"
   (beforeunload, trang có thao tác thật nên Chromium hỏi), `page.open` không bỏ qua hộp như `navigate`. Sửa `open` (`pageController.ts`): bỏ qua hộp,
   lượt đầu hỏng -2 thì mở lại một lần sau một nhịp. Nhà Tốt cũng gắn hộp này. Bài kiểm `node scripts/listing-post/page-open-unload-smoke.cjs`
   (Electron, trang cục bộ có beforeunload: bản cũ hỏng 6/6 đúng câu của Cafeland, bản sửa đạt 6/6).
5. Batdongsan, cho thuê văn phòng / phòng trọ: trang không có ô "Pháp lý" mà bước điền phần sau đợi đúng ô đó; nay đợi tiêu đề + mô tả (chỉ hiện sau
   khi trang nhận giá), tin có pháp lý mà trang không có ô thì ghi vào `missing` (`bds-fill-more.page.js`). Trang giả có chế độ `noLegal`.
6. Batdongsan: "không có Quận Cầu Giấy" chỉ xảy ra một lần, chạy lại thì có: danh sách quận đọc lúc còn đang tải sau khi đổi tỉnh, mà WP04 đóng
   luôn tin. `pick` (`bds-common.page.js`) chưa thấy thì đợi tối đa 3 giây (sau khi gõ tìm thêm 2 giây), đọc menu đang mở nếu trang vẽ lại menu.
   Trang giả có chế độ `slowDistricts` (quận có đủ 1,5 giây sau khi chọn tỉnh).
7. Nhà Tốt: hộp địa chỉ không mở (2 lần, tin nhà và tin đất), chạy tay lại trên trang thật thì mở (3/3): cú bấm vào ô rơi đúng lúc trang dựng lại sau
   khi đổi loại BĐS. `nhatot-address.page.js` chưa thấy hộp thì bấm lại, tối đa 3 lần, nhận cả drawer chọn từng cấp. Trang giả có `lostClicks`.

Sửa 5–7 là code block trong DB: V740 đã apply nên không sửa file V740 (bộ sinh V740 nay từ chối ghi đè), viết
[V742](../migrations/migration_v742_listing_post_block_fixes.sql) (`node scripts/build-v742-sql.cjs`, `--check` so file): chỉ UPDATE code 7 block đổi
(5 block Batdongsan vì `pick` nằm trong script chung của trang này, `web_post_nhatot_fill` / `_precheck`), kiểm md5 code V740 trước khi ghi
(đọc từ chốt postflight của file V740, khớp production 09/12) và md5 sau; không DDL. Bản gỡ trả lại đúng code V740. **V742 đã apply 13:36:53 VN
09/12/2026** (biên nhận `migrations/snapshots/listing-post-v742/apply-receipt.json`); bộ sinh nay đọc lại file đã apply, không sinh lại.
Đã chạy code mới trên trang thật qua cửa sổ ngầm của app (chỉ điền, không bấm đăng): Batdongsan v4 / v6 tới được tiêu đề / mô tả; Nhà Tốt v3 mở
hộp địa chỉ 3/3. (Batdongsan v2 chạy lại bằng code cũ đã chọn được Quận Cầu Giấy, nên lỗi 6 chỉ dựng lại được trên trang giả.)

Bài kiểm: `v740-smoke` thêm phần V742 (dựng trên đúng file V740 đã apply, apply, chạy lại bị từ chối, gỡ, apply lại; 98 đạt), `blocks-electron-smoke`
thêm `bdsNoLegal`, `bdsSlowList`, `ntLostClick`, `runner-smoke` thêm ô số sửa riêng và chế độ chạy thử (135 đạt).

Chạy lại sau khi apply V742 (app dev, chạy thử): Batdongsan v2 (72483, soạn lại vì data 72423 đã đóng) chọn được Quận Cầu Giấy, dừng WP03 phí
54.600 đ; Batdongsan v4 (72433) dừng đúng trước nút đăng; Batdongsan v6 (72439) qua phần sau của form, dừng WP03 phí 52.500 đ; Nhà Tốt v3 (72429),
Cafeland v3 (72431) dừng đúng trước nút đăng. Không tin nào được gửi.

### 13.1 Cafeland: ô bắt buộc của tin cho thuê (V743)

Lần chạy lại Cafeland (13:27–13:30 VN, đã có bản sửa `page.open`) tới được bước 3 và trang từ chối: v4 phòng trọ "Số người tối đa là thông tin bắt
buộc.", v6 văn phòng "Thời hạn thuê tối thiểu là thông tin bắt buộc." (WP04, đóng tin). Đọc form thật từng loại (khung riêng trong cửa sổ ngầm của
tài khoản Cafeland, chỉ điền tới bước 3, không gửi): ô bắt buộc ở bước 3 ngoài diện tích + giá là `maxOccupants` (số, ≥ 1) ở Phòng trọ (3-15),
`minimumLeaseTerm` (số, ≥ 1) + đơn vị `minimumLeaseTermUnit` (Tháng / Năm, sẵn Tháng) ở Nhà phố, Nhà riêng, Biệt thự, Văn phòng (3-1, 3-2, 3-3,
3-6), `bedrooms` ở Bán căn hộ chung cư (1-5) và thuê Căn hộ chung cư (3-5); các loại bán / thuê khác chỉ diện tích + giá.

Sửa: spec Cafeland thêm hai ô riêng của trang "Số người tối đa" (`maxOccupants`) và "Thời hạn thuê tối thiểu (tháng)" (`minLeaseTerm`), bắt buộc
đúng loại như trên; phòng ngủ tách `bedrooms` (bắt buộc ở căn hộ) / `bedroomsOther`. Form chặn lúc soạn tin như các ô riêng khác (câu mẫu đã duyệt:
"Cafeland cần Số người tối đa. Nhập ở phần Cafeland."). Block: `cafeland-details.page.js` đánh dấu hai ô mới, chọn đơn vị Tháng;
`cafeland-fill.block.js` gõ hai ô, lấy phòng ngủ từ cả hai ô của app. Code block đổi nên viết
[V743](../migrations/migration_v743_listing_post_cafeland_rent_fields.sql) (`node scripts/build-v743-sql.cjs`, `--check`): chỉ UPDATE
`[engine] web_post_cafeland_fill` (`533e0116…` → `cf26fa11…`), dựng trên code đang chạy V740 + V742 (khớp production đọc 09/12). Bộ sinh chung cho
các bản sửa block sau V740: `scripts/listing-post/block-fix-sql.cjs` (V742 nay đọc lại file đã apply). Thử phần điền mới trên trang thật (khung
riêng, script trang mới): v4 / v6 / v7 qua bước 3 sang bước 4.

**Bộ trường từng trang nằm trong DB** (`private.auto_listing_site_specs`, V738 p2 gieo), app đọc lúc đăng nhập và ưu tiên hơn bản trong code
(`getListingSiteSpecs`). Sau khi apply V743, chạy lại vẫn chưa có hai ô mới; so bộ trường DB với code thì chỉ Cafeland lệch (phần sửa hôm nay), 5 trang
kia trùng. [V744](../migrations/migration_v744_listing_post_cafeland_spec.sql) (`scripts/listing-post/spec-fix-sql.cjs`, cùng kiểu bản sửa block:
bộ trường đang chạy = V738 gieo + các bản sửa đã apply, UPDATE kiểm bản cũ trước khi ghi) cập nhật dòng Cafeland. Sửa bộ trường trong code về sau
phải viết bản sửa như V744; `v740-smoke` báo khi bộ trường đã apply khác bản trong code. V743 + V744 đã apply 14:17 / 14:21 VN (biên nhận
`migrations/snapshots/listing-post-v743-v744/apply-receipt.json`); bộ sinh V738 / V743 / V744 nay đọc lại file đã apply.

Chạy lại sau V743 + V744 (app dev đăng nhập lại): 72550 phòng trọ (v4) điền xong, dừng đúng trước nút đăng; 72551 văn phòng (v6) qua bước 3, dừng ở
bước ảnh (WP08 "Không gán được nhóm cho ảnh"); 72552 biệt thự (v7) lại quá 90 giây ở bước địa chỉ (WP05). Hai lỗi này ở mục 13.2.

v7 (biệt thự Bình Dương → TP. Hồ Chí Minh, Phường Phú Lợi, đường Yersin gõ tay): lần 13:28 bước địa chỉ quá 90 giây (WP05); chạy lại bước địa chỉ
trên trang thật xong trong 4 giây, nên chưa rõ nguyên nhân (nghi trang chậm lúc đó), xem lại khi chạy lại sau V743.

Bài kiểm: `v740-smoke` thêm phần V743 (trên V740 + V742: apply, chạy lại bị từ chối, gỡ về V740 + V742, apply lại; 105 đạt), `blocks-electron-smoke`
thêm `cfRoom` / `cfOffice` (trang giả bắt ô theo loại như trang thật, để sẵn đơn vị Năm để kiểm block chọn Tháng; 73 đạt), `runner-smoke` thêm thiếu
ô thì WP06 không mở trang (136 đạt), `logic-smoke` 246, form UI 12 nhóm.

### 13.2 Cafeland: nhóm ảnh và hộp địa chỉ (V745)

- **Ảnh** (v6 văn phòng): nhóm "Hình ảnh chung" có ở mọi loại BĐS nhưng mã khác nhau theo loại (đọc form thật 09/12 cả 21 loại của app: `plan`; văn
  phòng `office_amenities`; kho, xưởng `warehouse_common_area`), block tìm cứng `plan` nên văn phòng và kho xưởng đều hỏng. `cafeland-photos-wait`
  chọn nhóm theo tên.
- **Địa chỉ** (v7, lặp lại được): trang tải danh sách tỉnh (`/khu-vuc/tinh-thanh`) ngay khi mở; block bấm mở hộp chọn tỉnh lúc 14:24:28.258, danh
  sách về lúc 14:24:28.400. Hộp mở trước khi có dữ liệu thì trang không vẽ lại, đứng "Đang tải danh sách địa điểm" mãi (đóng hộp mở lại thì có đủ 34
  tỉnh). Khung thử trước đó đợi 7 giây sau khi mở trang nên không gặp. `cafeland-address`: hộp đứng "Đang tải" quá 6 giây (danh sách đường 25 giây, trang
  tải chậm) thì đóng hộp, lần gọi sau mở lại (vẫn tính vào giới hạn 12 lần mở).

[V745](../migrations/migration_v745_listing_post_cafeland_photos_address.sql) (`node scripts/build-v745-sql.cjs`): chỉ UPDATE
`[engine] web_post_cafeland_fill` (`cf26fa11…` → `7ec5e2cc…`), dựng trên V740 + V742 + V743. **Đã apply 14:52:37 VN 09/12/2026** (bộ sinh nay đọc
lại file đã apply). Thử toàn bộ luồng điền của block
(script mới) trên trang thật trong khung riêng, nhịp nhanh như app, tới bước chọn gói (không gửi): v6 gán ảnh `office_amenities`, phí 0 đ; v7 gặp lại
hộp tỉnh đứng "Đang tải", đóng ở giây thứ 8, mở lại, đi tiếp tới bước chọn gói, phí 0 đ.

Bài kiểm: `v740-smoke` thêm phần V744 + V745 (120 đạt), `blocks-electron-smoke` thêm `cfLateList` (trang giả: danh sách tỉnh về sau 2 giây, hộp mở
trước thì đứng "Đang tải"), `cfOffice` kiểm nhóm ảnh `office_amenities`.

Chạy lại bằng app dev sau khi apply V745: 72595 văn phòng (v6) và 72596 biệt thự (v7) điền xong form Cafeland, dừng đúng trước nút đăng (WP06 chạy
thử). Cùng với 72550 phòng trọ (v4), cả 3 tin Cafeland trước đây hỏng nay đều tới bước cuối. Không tin nào được gửi.

Còn lại: dọn nháp các trang tự lưu trong lúc chạy thử (Cafeland "Tin nháp", tự xoá sau 30 ngày; Batdongsan
"Tin nháp"); các chiến dịch thử (72401–72406, 72420–72449, 72483, 72550–72552, 72595–72596) đang tạm dừng / đã xong.

## 14. Quét đủ tổ hợp, chặn ở form thay vì để chạy rồi mới lỗi (09/12/2026)

Anh hỏi "đảm bảo việc nếu cần chặn thì chặn ở bước lên chiến dịch chưa, không cần phải chạy gặp lỗi thì mới kêu khách edit", rồi "Làm cả 3": quét đủ
tổ hợp bằng app thật, chặn tin trùng ở form, báo tình trạng tài khoản ở form.

### 14.1 Quét đủ loại BĐS × Bán / Cho thuê

App dev chạy với `AKA_LISTING_POST_STOP_BEFORE_SUBMIT=1` và `AKA_LISTING_POST_AUDIT_SCRIPT=scripts/listing-post/audit/form-audit.page.js` (chỉ máy
dev): tới bước dừng trước nút đăng, bộ chạy chạy script đọc form của trang (ô bắt buộc còn trống, chữ lỗi đang hiện; Guland gọi thêm
`validatePropertyConsignmentForm()` và `/post/check-dup` của trang) rồi ghi kết quả vào câu WP06 (`; form: {…}`). Mỗi tổ hợp là một tin tối thiểu:
chỉ điền thêm ô mà form của app báo thiếu, rồi qua bước kiểm trên trang và lưu (chỉ một trang mỗi chiến dịch).

Kết quả 139 tổ hợp (5 trang × 14 loại × Bán / Cho thuê, trừ tổ hợp trùng): 12 bị form chặn, đều là loại trang không có (Cafeland không có "Đất"
khi cho thuê, Guland / Nhà Tốt không có "Loại khác"…), form chỉ khách chọn ở phần của trang. 127 lưu được, không tổ hợp nào bị bước kiểm trên trang
chặn. Nhà Tốt 25, Alonhadat 28, Cafeland 21, Guland 25 điền xong tới trước nút đăng mà trang không báo ô thiếu / chữ lỗi nào. Batdongsan 28: 21 dừng
ở bước phí (WP03, tài khoản thử không có lượt miễn phí, phí Tin Thường 40.500–75.000 đ), 4 báo nhầm WP05 "duration" (ô số ngày vẽ sau thẻ gói, sửa ở
V746), 2 SYS99 "Could not find node with given id" ở bước ảnh (cả hai lúc em đang nối CDP vào cửa sổ chạy ngầm để đọc trang; 3 ngày không có lần nào
khác), 1 tới bước cuối. Mua Bán không quét: trang tạo tin ngay khi bấm "Tiếp tục" ở bước 1 nên không chạy thử được mà không đăng.

Luật trang chỉ kiểm lúc bấm Đăng (đọc code trang, dry-run không thấy): Alonhadat khớp bộ trường; Guland thiếu hai luật, thêm ở V747.

### 14.2 Bản sửa

Anh chốt 09/12/2026: form chỉ chặn theo luật biết sẵn (ô bắt buộc, giới hạn chữ, khoảng số…); thứ phải hỏi trang mới biết (tin trùng, hết lượt
đăng, trang từ chối) để lúc chạy, trang trả lỗi gì thì báo đó. Bản đầu có bước kiểm hỏi Cafeland tin trùng và báo hết lượt Mua Bán / Alonhadat lúc
soạn tin, đã gỡ.

- **Guland** (bộ trường, [V747](../migrations/migration_v747_listing_post_guland_spec.sql), `node scripts/build-v747-sql.cjs`): tiêu đề không được có
  đường dẫn / link (khoá mới `noLink`, luật như `titleContainsLink` của trang), "Thời gian đã xây" chỉ nhận số nguyên 1–50 (khoá mới `integer`, trước
  là 0–200). App cũ bỏ qua khoá mới, vẫn kiểm khoảng 1–50.
- **Batdongsan bước 3** ([V746](../migrations/migration_v746_listing_post_bds_duration_wait.sql), `node scripts/build-v746-sql.cjs`; lỗi lúc chạy, không
  phải form): chờ ô số ngày tới 10 giây. Chỉ UPDATE `[engine] web_post_batdongsan_config`, dựng trên V740 + V742 + V743 + V745.
- **Tin cùng tiêu đề tài khoản đã đăng** (app, không đổi DB, không hỏi trang): `listing-post:call history` tìm chiến dịch đăng tin chưa xoá của nhân
  viên, cùng trang, cùng tài khoản, tên bắt đầu bằng đúng tiêu đề (`listingCampaignName`, 80 ký tự đầu); đã đăng = có dòng theo dõi Quản lý tin
  (`review_list`, bỏ tin trang đã gỡ / hết hạn / không còn), chưa có thì chỉ tính chiến dịch đang chờ / đang chạy; bỏ nhóm đang sửa. Chỉ báo, không
  chặn lưu.
- Đã thử rồi bỏ: Cafeland có lệnh kiểm nội dung trùng (`form.dataset.duplicateContentCheckUrl`, chỉ kiểm, không lưu; tiêu đề tin thử đã đăng ra 3 tin
  giống 89 / 72 / 72%); Guland `/post/check-dup` trả `status: 1` cho cả tiêu đề tin đã đăng, tức không kiểm theo tiêu đề. Lúc chạy, Cafeland trùng
  tin dừng ở bước Nội dung (WP04 kèm câu của trang), hết lượt ra WP10 (về hàng đợi, khoá tới hết ngày).

**V746 + V747 đã apply akachat 18:04:30 / 18:04:35 VN 09/12/2026** theo yêu cầu ("apply xong rồi làm phần copy từ nguồn đi"; sổ
`20261209110430` / `20261209110435`, md5 sổ = file `d9ceeef1…` / `ce9c3879…`, không apply lại; biên nhận
`migrations/snapshots/listing-post-v746/`, `listing-post-v747/`). App đọc bộ trường lúc đăng nhập nên luật Guland có hiệu lực ở lần đăng nhập sau,
với bản Desktop có khoá `noLink` / `integer`.

Bài kiểm: `form-rules-smoke` (trước tên `precheck-smoke`; luật Guland, câu tin cùng tiêu đề), `v740-smoke` (134; apply / chạy lại / gỡ V746,
V747), form UI (ca tin cùng tiêu đề không khoá Lưu). Tra tin cùng tiêu đề chạy trên DB thật bằng app dev: chiến dịch chờ đăng hẹn ngày mai (72808, đã xoá mềm sau khi thử)
được tìm ra; tài khoản khác, nhóm đang sửa, tiêu đề có thêm dấu cách đều đúng.

Câu cho khách anh duyệt 09/12/2026 (qua hộp chọn):

- Guland, tiêu đề có link (chặn lưu): "Guland không cho ghi đường dẫn hoặc link ở tiêu đề."
- Tin cùng tiêu đề đã đăng (chỉ báo): "Tài khoản này đã đăng tin cùng tiêu đề lên {trang} ngày {dd/mm/yyyy}."
- Tin cùng tiêu đề đang chờ đăng (chỉ báo): "Tài khoản này đã có chiến dịch đăng tin cùng tiêu đề lên {trang} đang chờ đăng."

Còn lại: các chiến dịch thử 72670–72807 (tạm dừng / xong) và nháp
trang tự lưu chưa dọn.

## 15. Gỡ bước kiểm trên trang lúc soạn tin (09/12/2026)

Anh chốt: "gỡ đi, lúc tạo thì ko có kiểm gì cả vì kiểm vậy dễ xảy ra nhiều vấn đề"; form chỉ chặn luật biết sẵn (ô bắt buộc, độ dài, khoảng số,
định dạng / dung lượng ảnh, luật Guland), thứ phải hỏi trang mới biết để lúc chạy báo. Giữ dòng báo tin cùng tiêu đề (tra DB của app, không mở trang,
chỉ báo; anh chọn giữ). Lịch hàng tuần / hàng tháng: anh hỏi rồi chốt "tạm thời chưa cần" (vẫn chỉ đăng một lần, mục 3.9 của phương án).

- App: bỏ lệnh `listing-post:call precheck`, `listingPrecheckService.ts`, `useListingPrecheck.ts`, dòng "Đang kiểm tra / Đã kiểm tra trên …", nút
  "Kiểm tra lại", danh sách địa chỉ của trang để chọn; nút Lưu không còn chờ bước kiểm. Ô riêng của trang vẫn nhập ngay trong phần của trang.
- Lúc chạy vẫn như cũ: tài khoản thiếu liên hệ / địa chỉ không có trong danh sách của trang thì bộ chạy dừng tin với mã WP của trang (câu đã duyệt ở
  mục 6), khách sửa chiến dịch rồi chạy lại.
- DB: 6 block `[engine] web_post_<trang>_precheck` (V740) vẫn còn, không ai gọi; không viết migration xoá. Hàm dùng chung của block chuyển từ
  `src/shared/listingPostPrecheck.ts` sang `scripts/listing-post/precheck-blocks.ts` (bộ sinh V740 và bài kiểm block Electron còn dùng).
- Bài kiểm: `precheck-smoke.cjs` đổi tên `form-rules-smoke.cjs` (8: ảnh, câu ô riêng, luật Guland, câu tin cùng tiêu đề; bỏ phần kiểm trên trang),
  form UI 11 nhóm (bỏ ca địa chỉ không có trên trang / thiếu liên hệ, thêm kiểm "không gọi kiểm trên trang").
