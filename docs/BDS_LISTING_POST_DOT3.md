# Đăng tin BĐS: đợt 3 (thêm trang + đọc link + trạng thái duyệt)

Làm từ ngày 08/12/2026, theo [phương án](BDS_LISTING_POST_PLAN.md) mục 3.10–3.12, [đợt 1](BDS_LISTING_POST_DOT1.md), [đợt 2](BDS_LISTING_POST_DOT2.md).
Anh giao "Làm tiếp đợt 3", thứ tự trang anh chốt: Alonhadat → Cafeland → Guland → Mua Bán. Thử trên trang thật theo câu anh chốt: "Cho nhập thử,
không đăng" (không bấm Đăng tin / Lưu nháp / Thanh toán, xoá nháp thử).

## 0. Tình trạng

- Code trên nhánh `claude/bds-listing-post`, **chưa mở PR, chưa merge**.
- **V738 / V740 chưa apply** (sinh lại trong đợt này: thêm bộ trường Alonhadat, Cafeland, Guland, mã WP09 / WP10, 3 block Alonhadat, 2 block
  Cafeland, 2 block Guland). V740 nay 653 KB: apply bằng cách chép qua bảng tạm (như V525), không gửi nguyên văn qua MCP.
- Desktop chưa build / phát hành. **Chưa đăng thật tin nào.**
- Xong: Alonhadat, Cafeland, Guland. Chưa làm: Mua Bán, đọc link tin, theo dõi trạng thái duyệt.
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

## 4. Mua Bán (đang làm)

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
  lọc, bấm tên đường thì có mã (`street_id`, Nguyễn Thị Thập Quận 7 = 86002), không có thì mục "Thêm tên đường "…"" (gõ tay).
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

### 4b. Chưa làm

- Bước 2 "Chọn dịch vụ" chỉ có sau khi bấm "Tiếp tục" ở bước 1, mà "Tiếp tục" **tạo tin luôn** trên trang (nằm ở "Cần mua dịch vụ", chưa hiển
  thị) và Mua Bán **không có nút xoá tin**, chỉ ẩn được. Mở thẳng `dang-tin#classified_id=<mã tin thử đợt 0>` không ra bước 2. Đọc cấu trúc bước 2
  (chọn "Tin miễn phí" 0 đ, nút xác nhận) cần anh cho bấm "Tiếp tục" một lần (tạo một tin thử rồi ẩn).
- Bộ trường, block, trang giả, bài kiểm của Mua Bán.

## 5. Mã lỗi thêm (V740)

| Mã | Khi nào | Xử lý |
|---|---|---|
| WP09 | Trang đòi mã an toàn mà khách không gõ / bấm "Để sau" / hết giờ / sai 3 lần, hoặc trang báo mã sai lúc gửi | Tin giữ lại, khoá thao tác đăng tin của trang trên tài khoản 30 phút rồi hỏi lại; chiến dịch chạy tiếp |
| WP10 | Trang báo tài khoản hết số tin được đăng (Alonhadat: tài khoản chưa chứng thực chỉ đăng được 2 tin) | Tin giữ lại, khoá thao tác đăng tin của trang tới hết ngày; chiến dịch chạy tiếp |

Tài khoản chưa có tên / SĐT liên hệ trên Alonhadat dùng WP06 ("Tài khoản … chưa có tên hoặc số điện thoại liên hệ, cập nhật trên trang rồi bấm
Tiếp tục"); Cafeland cũng vậy. Trang không gửi tin sau khi bấm "Đăng tin" (không có lượt gửi nào) là WP05, chưa gửi. Cafeland không thêm mã:
phí Tin Thường miễn phí khác 0 là WP03, nội dung trùng là WP04, không tải được danh sách địa điểm là NET01. Guland không thêm mã: đường bắt buộc mà
không có trong danh sách và tin trùng là WP04, không tải được danh sách quận / phường là NET01.

## 6. Câu cho khách (bản nháp, chờ anh duyệt)

- WP09 "Chưa có mã an toàn để gửi tin" · "Khi app hiện ảnh mã an toàn, gõ mã rồi bấm Gửi tin"; dòng tiến trình
  "Chưa có mã an toàn để gửi tin lên Alonhadat ({chưa ai nhập mã | nhập sai mã N lần}), thử lại lúc {giờ}".
- WP10 "Trang chưa cho đăng thêm tin hôm nay"; "Alonhadat chưa cho đăng thêm tin hôm nay: tài khoản chưa được chứng thực chỉ đăng được 2 tin".
- Hộp nhập mã: tiêu đề "Nhập mã an toàn Alonhadat"; "Chiến dịch "{tên}" (tài khoản {tên}) cần mã an toàn để gửi tin lên Alonhadat. Gõ các ký tự
  trong ảnh."; sai mã: "Mã vừa nhập chưa đúng, trang đã đổi mã mới."; đếm giờ: "Còn m:ss, hết giờ thì tin được giữ lại và app hỏi lại sau.";
  nút "Để sau" / "Gửi tin".
- WP04 của Guland khi đường không có trong danh sách: "Guland không có địa chỉ "{đường} (Guland bắt buộc chọn đường có trong danh sách ở khu vực
  này)" của tin trong danh sách".

## 7. Kiểm thử

| Lệnh | Kiểm |
|---|---|
| `node scripts/listing-post/logic-smoke.cjs` | 209 |
| `node scripts/listing-post/runner-smoke.cjs` | 92: thêm Alonhadat (đăng được, sai mã rồi đúng, WP09 ba kiểu, ô sai, sau khi bấm, SĐT chen chữ), Cafeland (bán, thuê, giá theo m², thương lượng, thiếu phường, loại không có, 9 kiểu dừng khi điền, sau khi bấm), Guland (bán nhà, thiếu ô "Sửa riêng", thuê căn hộ, đất thiếu đường, văn phòng bán, 7 kiểu dừng khi điền, 3 kiểu sau khi bấm), luật `when` and / or |
| `LC_ALL=C CHAT_REPO=<akaAgentChatApi> node scripts/listing-post/v740-smoke.cjs` | 51: 23 chính sách (5 trang), WP09 / WP10 |
| `LC_ALL=C CHAT_REPO=<akaAgentChatApi> node scripts/listing-post/v738-smoke.cjs` | 60: 5 bộ trường |
| `node scripts/listing-post/blocks-electron-smoke.cjs [thư mục ra]` | 29: thêm 7 ca Alonhadat (đăng được, sai mã rồi đúng, Để sau, sai 3 lần, chưa đăng nhập, hết số tin, thiếu liên hệ, trang từ chối), 10 ca Cafeland trên trang giả 6 bước (đăng được qua hộp hỏi AI, cho thuê + đường gõ tay, phí khác 0, chưa đăng nhập, thiếu liên hệ, không tải được phường / xã, nội dung trùng, ảnh lỗi, trang từ chối sau khi gửi, thiếu số dư) và 9 ca Guland trên trang giả kèm jQuery tối giản (bán nhà quận cũ + phường cũ, thuê căn hộ phường mới, đường không có, chưa đăng nhập, thiếu liên hệ, không tải được quận, ảnh lỗi, tin trùng, trang từ chối sau khi gửi; trang nhận đúng 3 ảnh) |
| `node scripts/listing-post/edit-smoke.cjs` | 14 |
| `node scripts/listing-post/run-form-ui-smoke.cjs` | 8 nhóm: nhóm 8 là hộp nhập mã (xếp hàng, Gửi tin, Để sau, đóng) |

## 8. Chưa làm / chưa biết

- Alonhadat không trả mã tin: link tin chỉ là trang quản lý tin; đọc link thật phải đọc trang quản lý sau khi gửi (mục đọc link, chưa làm).
- Alonhadat "số tầng": lấy thẳng "Số tầng" của tin, chưa xét trang hiểu là số lầu hay tổng số tầng.
- Hạn mức ngày mặc định theo trang (Alonhadat tài khoản chưa chứng thực 2 tin) chưa làm, dựa vào WP10 khoá tới hết ngày.
- Trang kết quả sau khi bấm gửi chưa từng thấy trên trang thật (như đợt 2); Cafeland đọc theo chữ chung ("thành công", "chờ duyệt", báo lỗi đỏ),
  Guland đọc `redirect_url` của create-3 (mã tin lấy từ `id=` / `post_id=` / đuôi `-<số>`), sửa khi đăng thật lần đầu.
- Guland, chờ anh chốt:
  1. Số năm xây bắt buộc với nhà để bán; tin chưa có ô này nên khách phải "Sửa riêng" (để trang tự điền 8 năm là sai thông tin).
  2. Diện tích đất ở bắt buộc với nhà / đất để bán: khách "Sửa riêng" hay lấy bằng diện tích của tin?
  3. Ô trang tự điền sẵn (hình dạng đất "Vuông vắn", "1 mặt tiền", không hầm, tình trạng sổ "Sổ sẵn" kể cả khi tin "Chờ lấy sổ"): giữ mặc định
     của trang hay hỏi khách?
  4. Đường bắt buộc chọn trong danh sách ở TP.HCM / Hà Nội: tin có đường không có trong danh sách của Guland thì không đăng (WP04).
  5. Chưa chọn dự án; diện tích xây dựng lấy bằng diện tích khi tin không có; tiêu đề có số điện thoại / link chưa chặn trước (Guland có thể từ chối).
- Cafeland để lại tin nháp trên tài khoản khách khi lượt điền dừng giữa chừng (trang tự lưu nháp ngay từ bước 1). Chưa xoá tự động.
- Cafeland: chưa chọn dự án; giá thuê gửi là giá tháng (trang không hỏi đơn vị); đường gần giống tên ("Yersin" / "Bác sĩ Yersin") thì gõ tay, trang
  có thể hiện thành đường mới.
