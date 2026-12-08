# Đăng tin BĐS: đợt 3 (thêm trang + đọc link + trạng thái duyệt)

Làm từ ngày 08/12/2026, theo [phương án](BDS_LISTING_POST_PLAN.md) mục 3.10–3.12, [đợt 1](BDS_LISTING_POST_DOT1.md), [đợt 2](BDS_LISTING_POST_DOT2.md).
Anh giao "Làm tiếp đợt 3", thứ tự trang anh chốt: Alonhadat → Cafeland → Guland → Mua Bán. Thử trên trang thật theo câu anh chốt: "Cho nhập thử,
không đăng" (không bấm Đăng tin / Lưu nháp / Thanh toán, xoá nháp thử).

## 0. Tình trạng

- Code trên nhánh `claude/bds-listing-post`, **chưa mở PR, chưa merge**.
- **V738 / V740 chưa apply** (sinh lại trong đợt này: thêm bộ trường Alonhadat, mã WP09 / WP10, 3 block Alonhadat).
- Desktop chưa build / phát hành. **Chưa đăng thật tin nào.**
- Xong: Alonhadat. Đang làm: Cafeland. Chưa làm: Guland, Mua Bán, đọc link tin, theo dõi trạng thái duyệt.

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

## 2. Cafeland (đang làm)

Đọc 08/12/2026 (tài khoản của anh, chỉ đọc):
- `id.cafeland.vn/tai-khoan/dang-tin?draft_id=…`: **trang tự tạo nháp mỗi lần mở** (phải xoá nháp thử). Form `#propertyForm`, 6 bước (Nhu cầu, Vị
  trí, Thông tin nhà, Nội dung, Hình ảnh & Video, Loại tin đăng), nút Quay lại / Lưu nháp / Tiếp tục; `form.submit` bị trang chặn để chuyển bước.
- Nhu cầu Bán / Cho thuê; nhóm Nhà bán / Đất bán; loại BĐS (bán: nhà riêng, nhà phố dự án, biệt thự, căn hộ chung cư, căn hộ mini / dịch vụ, đất nền
  dự án, đất thổ cư, đất nông lâm nghiệp, nhà hàng – khách sạn, kho xưởng; thuê: nhà phố, nhà riêng, biệt thự, căn hộ, văn phòng, mặt bằng, nhà hàng –
  khách sạn, kho xưởng, phòng trọ, đất khu công nghiệp).
- Địa chỉ theo đơn vị hành chính mới (tỉnh 35 mục, phường, đường bắt buộc, số nhà), kiểm trùng vị trí.
- Ô: diện tích đất / sàn / xây dựng, ngang, dài, đường trước nhà, hẻm, số tầng, phòng ngủ, WC, hướng, pháp lý, nội thất, dự án; giá (bắt buộc) + ô
  "Thương lượng"; tiêu đề ≤ 100, nội dung ≤ 2.000; tên / SĐT / email liên hệ.
- Ảnh tải lên ngay khi chọn (trả mã ảnh). Gói: "Tin Thường (miễn phí)" và các gói trả phí (60.000 đ…), số tuần 1–4.

## 3. Mã lỗi thêm (V740)

| Mã | Khi nào | Xử lý |
|---|---|---|
| WP09 | Trang đòi mã an toàn mà khách không gõ / bấm "Để sau" / hết giờ / sai 3 lần, hoặc trang báo mã sai lúc gửi | Tin giữ lại, khoá thao tác đăng tin của trang trên tài khoản 30 phút rồi hỏi lại; chiến dịch chạy tiếp |
| WP10 | Trang báo tài khoản hết số tin được đăng (Alonhadat: tài khoản chưa chứng thực chỉ đăng được 2 tin) | Tin giữ lại, khoá thao tác đăng tin của trang tới hết ngày; chiến dịch chạy tiếp |

Tài khoản chưa có tên / SĐT liên hệ trên Alonhadat dùng WP06 ("Tài khoản … chưa có tên hoặc số điện thoại liên hệ, cập nhật trên trang rồi bấm
Tiếp tục"). Trang không gửi tin sau khi bấm "Đăng tin" (không có lượt gửi nào) là WP05, chưa gửi.

## 4. Câu cho khách (bản nháp, chờ anh duyệt)

- WP09 "Chưa có mã an toàn để gửi tin" · "Khi app hiện ảnh mã an toàn, gõ mã rồi bấm Gửi tin"; dòng tiến trình
  "Chưa có mã an toàn để gửi tin lên Alonhadat ({chưa ai nhập mã | nhập sai mã N lần}), thử lại lúc {giờ}".
- WP10 "Trang chưa cho đăng thêm tin hôm nay"; "Alonhadat chưa cho đăng thêm tin hôm nay: tài khoản chưa được chứng thực chỉ đăng được 2 tin".
- Hộp nhập mã: tiêu đề "Nhập mã an toàn Alonhadat"; "Chiến dịch "{tên}" (tài khoản {tên}) cần mã an toàn để gửi tin lên Alonhadat. Gõ các ký tự
  trong ảnh."; sai mã: "Mã vừa nhập chưa đúng, trang đã đổi mã mới."; đếm giờ: "Còn m:ss, hết giờ thì tin được giữ lại và app hỏi lại sau.";
  nút "Để sau" / "Gửi tin".

## 5. Kiểm thử

| Lệnh | Kiểm |
|---|---|
| `node scripts/listing-post/logic-smoke.cjs` | 209 |
| `node scripts/listing-post/runner-smoke.cjs` | 58: thêm Alonhadat (đăng được, sai mã rồi đúng, WP09 ba kiểu, ô sai, sau khi bấm, SĐT chen chữ) |
| `LC_ALL=C CHAT_REPO=<akaAgentChatApi> node scripts/listing-post/v740-smoke.cjs` | 51: 17 chính sách, WP09 / WP10 |
| `LC_ALL=C CHAT_REPO=<akaAgentChatApi> node scripts/listing-post/v738-smoke.cjs` | 56: 3 bộ trường |
| `node scripts/listing-post/blocks-electron-smoke.cjs [thư mục ra]` | 14: thêm 7 ca Alonhadat trên trang giả (đăng được, sai mã rồi đúng, Để sau, sai 3 lần, chưa đăng nhập, hết số tin, thiếu liên hệ, trang từ chối) |
| `node scripts/listing-post/edit-smoke.cjs` | 14 |
| `node scripts/listing-post/run-form-ui-smoke.cjs` | 8 nhóm: nhóm 8 là hộp nhập mã (xếp hàng, Gửi tin, Để sau, đóng) |

## 6. Chưa làm / chưa biết

- Alonhadat không trả mã tin: link tin chỉ là trang quản lý tin; đọc link thật phải đọc trang quản lý sau khi gửi (mục đọc link, chưa làm).
- Alonhadat "số tầng": lấy thẳng "Số tầng" của tin, chưa xét trang hiểu là số lầu hay tổng số tầng.
- Hạn mức ngày mặc định theo trang (Alonhadat tài khoản chưa chứng thực 2 tin) chưa làm, dựa vào WP10 khoá tới hết ngày.
- Trang kết quả sau khi bấm gửi chưa từng thấy trên trang thật (như đợt 2).
