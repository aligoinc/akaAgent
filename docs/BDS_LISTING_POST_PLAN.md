# Đăng tin lên các trang bất động sản: phương án (anh đã duyệt, chưa code)

Viết 06/12/2026 theo yêu cầu "Bổ sung chiến dịch: Đăng bài lên các trang BĐS … Nghiên cứu và tạo phương án. Chưa code". Chưa đổi gì trong code và trên
production.

**Đã chốt 06/12/2026**: anh "đồng ý với tất cả phương án của bạn", nên 12 câu ở mục 9 lấy theo đề xuất (chi tiết ở mục 9a). Cùng ngày anh chốt thêm:
một form cho mọi trang ("Nhập một form là được rồi") và **100% nhập liệu bằng AI, có AI điều phối** kiểm đủ / sai rồi hỏi khách bổ sung (mục 3.5).
Sau đó anh chốt tiếp: "Khách hàng vẫn có thể tự điền form nếu như muốn, song song với việc sử dụng agent", nên ô tin đăng là ô nhập thật: AI điền được
hết, khách gõ tay được (mục 3.4, 3.5).
Bản thiết kế 8 màn (anh yêu cầu "Hãy tạo cho tôi bản thiết kế", chưa duyệt): https://claude.ai/artifact/KhGgd5QFKRNuL7Lrf7HHWP

## 0. Tóm tắt

- **Làm gì**: loại chiến dịch mới "Đăng tin BĐS" cho 6 trang (batdongsan.com.vn, nhatot.com, cafeland.vn, alonhadat.com.vn, muaban.net, guland.vn),
  loại tài khoản theo từng trang, form riêng hai cột (trái: cài đặt + thông tin tin đăng, AI điền và khách tự gõ được song song; phải: AI nhập liệu
  đọc ảnh / file / chữ / link, có AI điều phối kiểm đủ / sai rồi hỏi lại), nút xem
  trước, lưu mỗi tài khoản một chiến dịch, sửa một chiến dịch hoặc cả nhóm tạo cùng lúc, và chế độ đăng bằng cách copy từ nguồn.
- **Dựng trên nền có sẵn**: tài khoản "Website" và bộ chạy engine v2 cho website của tính năng quét data (V618), khung chat và đường gọi AI của form
  "Thêm bằng Agent". Trên production hôm nay phần website mới bật cho tổ chức 1, chưa có tài khoản Website nào và chưa có chiến dịch website nào chạy.
- **Chỗ chưa biết lớn nhất**: danh sách trường thật của form đăng tin. Chỉ alonhadat đọc được form chính thức. Năm trang còn lại form nằm sau đăng
  nhập và trang chặn truy cập tự động, nên phải có **đợt 0: mở form bằng tài khoản thật trong trình duyệt của app** rồi mới chốt được thiết kế từng trang.
- **Hai điều phải cẩn thận ngay từ thiết kế**:
  1. batdongsan và nhatot tính phí từng tin. App không được đăng trùng, không tự nạp tiền, và phải dừng khi phí vượt mức khách cho phép.
  2. Copy tin từ nguồn: batdongsan cấm sao chép nội dung tin khác, cafeland chỉ cho đăng nội dung mình có quyền. Đề xuất chỉ cho copy nguồn của chính
     khách (mục 4).

## 1. Sáu trang hôm nay (tra 06/12/2026)

Cách tra: đọc trang trợ giúp / quy định chính thức và kết quả tìm kiếm. Từ môi trường này batdongsan, nhatot, cafeland, guland trả trang kiểm tra của
Cloudflare (HTTP 403), alonhadat trả 429 kèm cookie captcha, muaban trả 200 nhưng form chỉ hiện sau đăng nhập. Em không mở được form thật của trang
nào bằng trình duyệt (lần thử trong môi trường này bị từ chối quyền), nên:

- **[đã đọc]** = đọc trên trang chính thức của trang đó.
- **[chưa xác minh]** = chỉ thấy ở đoạn trích kết quả tìm kiếm hoặc bài của bên thứ ba.
- **[chưa biết]** = không tìm được.

| Trang | Đăng nhập | Phí tin thường | Duyệt tin | Mức hiểu form |
|---|---|---|---|---|
| batdongsan.com.vn | SĐT / email + mật khẩu; đăng ký bằng OTP | Trả phí mọi tin, +8% VAT; giá chưa đọc được | Tối đa 8 giờ làm việc khi đủ số dư | Biết 3 bước và giới hạn; chưa có danh sách trường |
| nhatot.com | Phải xác nhận SĐT; có thể có Google / Facebook / Apple / Zalo | 31.500–214.300 đ / tin được duyệt (chưa VAT); cá nhân miễn phí 1 tin / 365 ngày | Mọi tin vào "Đợi duyệt" | Chưa có danh sách trường |
| cafeland.vn | Chưa biết | Có VIP / Super VIP, nạp tiền trước; tin thường chưa biết | Chưa biết | Gần như chưa biết gì |
| alonhadat.com.vn | Tài khoản thành viên | Miễn phí 2 tin thường / ngày, hiển thị 60 ngày | 5 phút tới vài giờ | Đọc được cả form |
| muaban.net | SĐT, có OTP khi thêm SĐT | 1 tin miễn phí mỗi chuyên mục; gói từ 1.000 đ / ngày / tin | Có duyệt, có thể bị từ chối | Biết các bước và giới hạn; chưa có danh sách trường |
| guland.vn | Trang đăng nhập có nhận diện thiết bị | Chưa biết | Quét hằng ngày, gỡ tin không hợp lệ khỏi bản đồ | Chưa xác minh; tin lên bản đồ cần ghim vị trí thửa đất |

### 1.1 batdongsan.com.vn

- [đã đọc] Đăng ký bằng SĐT + OTP (gửi qua Zalo hoặc SMS); đăng nhập bằng SĐT hoặc email + mật khẩu; mỗi tài khoản một SĐT chính và tối đa 4 SĐT phụ
  để đăng tin ([trợ giúp](https://trogiup.batdongsan.com.vn/docs/huong-dan-cac-buoc-dang-ky-tai-khoan-ca-nhan.md)).
- [đã đọc] Ba bước: chọn Bán / Cho thuê và điền thông tin BĐS; ảnh / video; chọn gói đăng và thanh toán
  ([hướng dẫn](https://trogiup.batdongsan.com.vn/docs/dang-tin-tren-batdongsancomvn.md)).
- [đã đọc] [Quy định đăng tin](https://trogiup.batdongsan.com.vn/docs/quy-dinh-dang-tin-bat-dong-san.md): tiêu đề 30–99 ký tự; mô tả tối đa 3.000 ký tự;
  ảnh 3–24, tối thiểu 100×100, tối đa 15 MB / ảnh; video MP4 / MOV tối đa 300 MB, 15 giây–3 phút; giá phải là số cụ thể bằng VND; phải điền tên dự án nếu
  thuộc dự án. Sau khi đăng **không đổi được** Bán / Cho thuê, danh mục, địa chỉ, dự án. Sửa tin 3 lần đầu miễn phí, sau đó 1.000 đ / lần.
- [đã đọc] Mỗi tin một BĐS; cấm sao chép nội dung tin khác; ảnh phải là ảnh thật của BĐS, cấm ảnh minh hoạ, cấm SĐT / website trên ảnh, logo đóng dấu
  cho phép khi không che BĐS. Xử lý: nhắc, gỡ tin, khoá tài khoản tạm thời hoặc vĩnh viễn.
- [đã đọc] Đủ số dư thì tin được duyệt trong tối đa 8 giờ làm việc; thiếu số dư phải nạp rồi mới hoàn tất. Sau khi đăng có "Mã tin", quản lý ở "Quản lý
  tin đăng". Trang có sẵn "Tạo với AI" (100 lượt / tháng), xuất Excel; không thấy công cụ đăng hàng loạt hay API.
- [chưa biết] Giá tin thường theo ngày và số ngày tối thiểu (trang bảng giá nhúng khung, không đọc được chữ); danh sách loại BĐS; ô địa chỉ đã theo
  đơn vị hành chính mới (bỏ cấp huyện từ 01/07/2025) hay chưa; các trường phòng ngủ / pháp lý / nội thất; có captcha lúc đăng không.

### 1.2 nhatot.com

- [đã đọc] Người dùng mới phải xác nhận SĐT trước khi đăng; tin chỉ được duyệt khi SĐT đã xác thực
  ([trợ giúp](https://trogiup.chotot.com/nguoi-ban/cac-buoc-rao-ban-mot-mon-hang/)).
- [đã đọc] BĐS là chuyên mục thu phí: 31.500–214.300 đ / tin được duyệt (chưa VAT), hiển thị theo số ngày đã trả; cá nhân miễn phí 1 tin đầu trong mỗi
  365 ngày; tin bị từ chối được hoàn vào Đồng Tốt ([quy định](https://trogiup.chotot.com/nguoi-ban/quy-dinh-dang-tin-doi-voi-cac-chuyen-muc-co-thu-phi/)).
- [đã đọc] Số tin đang hiển thị tối đa: cá nhân 3 tin BĐS; môi giới / doanh nghiệp 30 tin mỗi loại (bán, cho thuê); gói PRO / Nhà Tốt Membership không
  giới hạn ([hạn mức](https://trogiup.chotot.com/nguoi-ban/toi-duoc-dang-bao-nhieu-tin-voi-mot-tai-khoan/)).
- [đã đọc] Mọi tin qua duyệt, nằm ở "Đợi duyệt" trong Quản lý tin đăng; tin bị từ chối có ghi lý do. Trang có "Đăng nhanh bằng AI".
- [chưa biết] Toàn bộ trường của form, độ dài tiêu đề / mô tả, số ảnh, cách đăng nhập (OTP hay mật khẩu), giá hiện hành của gói Membership.

### 1.3 cafeland.vn (phần tin đăng: nhadat.cafeland.vn)

- [đã đọc] Có gói VIP và Super VIP (Super VIP tối đa 16 ảnh + 1 video); tiền nạp đăng tin là trả trước
  ([quy định sử dụng](https://cafeland.vn/ho-tro/quy-dinh-su-dung-88.html)). Chỉ được đăng nội dung mình sở hữu hoặc có quyền; cấm thông tin sai; trang có
  thể gỡ nội dung, tạm ngưng tài khoản.
- [chưa biết] Địa chỉ form đăng tin, cách đăng nhập, danh sách trường, tin thường có miễn phí không, có captcha không, trang sau khi đăng.

### 1.4 alonhadat.com.vn

Trang duy nhất đọc được form chính thức ([form đăng tin](https://alonhadat.com.vn/dang-tin-nha-dat.html)):

- **Bắt buộc**: Tiêu đề (trên 30 ký tự, không viết hoa toàn bộ, không SĐT / ký tự đặc biệt); Nội dung (tiếng Việt có dấu, không ghi SĐT); Tên liên hệ
  và Điện thoại (lấy từ tài khoản); Loại tin (Cần bán, Cho thuê, Cần mua, Cần thuê); Loại BĐS (15 lựa chọn); Tỉnh / Thành; Quận / Huyện; Địa chỉ (đường,
  phường / xã chọn trong danh sách); Diện tích (m², số nguyên); Giá tiền (nhập theo **nghìn đồng**, là tổng giá); Hình thức đăng (thường / VIP);
  **Mã an toàn (captcha số)**; ô cam kết thông tin đúng.
- **Tuỳ chọn**: Dự án; Chiều ngang; Chiều dài; Hướng; Đường trước nhà; Pháp lý; Số lầu; Số phòng ngủ; Nhà bếp / Phòng ăn / Sân thượng / Chỗ để xe hơi;
  Hình ảnh (số lượng tối đa chưa rõ).
- Tin thường miễn phí, **2 tin / ngày**, hiển thị 60 ngày, chờ duyệt 5 phút tới vài giờ; **tin trùng bị xoá không báo trước**; trang khuyên dùng "làm mới"
  thay vì đăng lại. Có "Thành viên uy tín" (đặt cọc 10 triệu, tin hiện ngay không qua duyệt).
- [chưa biết] Form còn ô Quận / Huyện nên có thể chưa đổi sang đơn vị hành chính mới; captcha có ở bước đăng nhập không; trang sau khi đăng.

### 1.5 muaban.net

- [đã đọc] Phải đăng nhập tài khoản thành viên. Các bước: chọn chuyên mục → vị trí → thông tin cơ bản → nội dung → liên hệ → "Tiếp tục" → "Thanh toán và
  đăng tin" ([hướng dẫn](https://muaban.net/wiki/huong-dan-dang-tin-muabannet-tren-may-tinh/)).
- [đã đọc] Tiêu đề 30–70 ký tự, không chứa giá / SĐT; mô tả 70–2.000 ký tự; tối đa 30 ảnh, ảnh không có SĐT / logo / mã QR; không đổi được chuyên mục và
  khu vực sau khi đăng; tài khoản có hơn 10 tin không mua dịch vụ trong 7 ngày bị khoá đăng mới
  ([quy định](https://muaban.net/wiki/quy-dinh-dang-tin-tren-muabannet)).
- [chưa xác minh, đoạn trích từ muaban.net/wiki] **Trang đang đổi lớn**: từ 15/12/2026 ngừng bán mới gói dịch vụ ở các chuyên mục chuyển đổi, từ
  04/01/2027 đổi giao diện mới và chỉ còn chuyên mục Bất động sản. Phải đọc lại nguyên văn thông báo; nếu đúng thì form đăng tin sẽ đổi ngay đầu năm.
- [chưa biết] Danh sách trường cơ bản và trường nào bắt buộc; địa chỉ theo đơn vị hành chính mới chưa; captcha.

### 1.6 guland.vn

Tất cả ở mức [chưa xác minh] (trang chặn, chỉ có đoạn trích):

- Có trang đăng nhập / đăng ký, quên mật khẩu bằng OTP; trang đăng nhập nhắc nhận diện thiết bị. Menu thành viên có "Đăng tin & ký gửi nhà đất" và "Nạp
  tiền đăng tin VIP".
- Tin muốn hiện trên bản đồ cần: ghim đúng thửa đất (toạ độ, số tờ / số thửa hoặc địa chỉ), giá thật, ảnh nhà đất / ảnh sổ, mô tả đủ kích thước. Tin
  không hợp lệ bị gỡ khỏi bản đồ; đăng tin rác có thể bị xoá tài khoản. Sau khi đăng xem ở "Nhà đất đang quản lý".
- [chưa biết] Đăng trên web có đủ chức năng như app không, phí, danh sách trường.

### 1.7 Rút ra cho thiết kế

- 5 / 6 trang chặn truy cập tự động: đăng tin phải chạy trong trình duyệt của tài khoản trên máy khách (như quét data), không gọi thẳng từ máy chủ.
- Hai trang lớn nhất tính phí từng tin và không cho sửa danh mục / địa chỉ sau khi đăng: đăng trùng hay đăng sai là mất tiền của khách.
- Trang nào cũng duyệt tin: kết quả của app là "đã gửi tin, chờ trang duyệt", chưa phải "tin đã hiển thị".
- Giới hạn chữ khác nhau, nên tiêu đề / mô tả phải kiểm và chỉnh theo từng trang:

| Trang | Tiêu đề | Mô tả | Ảnh |
|---|---|---|---|
| batdongsan | 30–99 ký tự | tối đa 3.000 | 3–24 |
| alonhadat | trên 30, không viết hoa toàn bộ, không SĐT | có dấu, không SĐT | chưa rõ |
| muaban | 30–70, không giá / SĐT | 70–2.000 | tối đa 30 |
| nhatot, cafeland, guland | chưa biết | chưa biết | chưa biết |

- alonhadat có captcha ngay trên form đăng tin; guland cần vị trí trên bản đồ; muaban sắp đổi giao diện. Ba trang này không nên làm đầu tiên.

## 2. Đã có sẵn trong akaAgent (đọc code và production 06/12/2026)

- **Tài khoản "Website" và engine web** (V618, [phương án](WEB_DATA_SCAN_PLAN.md)): `flatform_type = 'web'`, mỗi tài khoản một hồ sơ trình duyệt
  `persist:account_<id>` (cookie, proxy, lượt qua Cloudflare) dùng chung giữa tab Trình duyệt và cửa sổ chạy ngầm; tab và cửa sổ ngầm giữ UA thật của
  Electron (UA giả bị batdongsan bắt captcha); bộ chạy [desktopWebRunner.ts](../src/main/engineAdapters/web/desktopWebRunner.ts) trên lõi engine v2;
  `page.open` ([pageController.ts:213](../src/main/v2/runtime/pageController.ts:213)), tải tệp vào ô chọn tệp của trang
  (`uploadFile`, [pageController.ts:885](../src/main/v2/runtime/pageController.ts:885)), ảnh + DOM lúc lỗi, bộ cắt block treo.
  Production: công tắc `web_scan.campaigns` chỉ có tổ chức 1; **0 tài khoản Website, 0 chiến dịch website**; 3 loại chiến dịch quét đang
  `is_active = false`; cookie báo "đã đăng nhập batdongsan" vẫn chưa xác định (`batdongsanLoginCookies` rỗng).
- **Form "Thêm bằng Agent"** ([CampaignAgentFormModal.tsx](../src/renderer/src/components/CampaignPanels/CampaignAgentFormModal.tsx), ~19.000 dòng, chỉ
  dùng để tạo mới): form bên trái, chat bên phải ([CampaignAgentChat.tsx](../src/renderer/src/components/CampaignPanels/CampaignAgentChat.tsx)); mỗi lượt
  main gọi AI "điều phối" rồi AI từng phần ([campaignAgentService.ts](../src/main/services/campaignAgentService.ts)); kết quả phải qua khuôn JSON
  ([formAiSchema.ts](../src/main/services/formAiSchema.ts)) và danh sách trường cho phép; có Hoàn tác theo từng lượt; đính kèm tối đa 5 tệp (Excel, CSV,
  TXT, PNG, JPEG, WebP).
  - Ảnh hiện **không gửi cho AI** (`images: []`, [campaignAgentService.ts:122](../src/main/services/campaignAgentService.ts:122)); chỉ đọc chữ trên máy
    bằng Tesseract khi nhập data.
  - Đường gọi AI đã gửi được ảnh ([aiRuntimeService.ts:138](../src/main/services/aiRuntimeService.ts:138), `:277`); đang dùng ở "ảnh thành data"
    ([campaignImportHandlers.ts:27](../src/main/ipc/handlers/campaignImportHandlers.ts:27)) và đọc ảnh lỗi chiến dịch.
  - Khi thiếu thông tin, AI chỉ trả một câu hỏi lại; chưa có danh sách "còn thiếu trường nào".
- **Mỗi tài khoản một chiến dịch**: form thường đã tạo một chiến dịch cho mỗi tài khoản được chọn
  ([CampaignFormModal.tsx:6463](../src/renderer/src/components/CampaignPanels/CampaignFormModal.tsx:6463)). Nhưng các chiến dịch đó **không có mã nhóm
  chung** (mã `creation_bundle_id` chỉ có khi nguồn là Nhóm data, và mang nghĩa khác), và **chưa có chức năng sửa cả nhóm**. Sửa một chiến dịch: tạm dừng
  trước, lưu có kiểm phiên bản ([campaignConfigSave.ts](../src/shared/campaignConfigSave.ts)).
- **Nháp**: bảng `auto_campaign_drafts` (`payload.values`), chat Agent nằm trong `payload.values.agentChat`; tệp đính kèm chỉ lưu trên máy.
- **Ảnh / video**: thư viện media tải lên kho R2 ([mediaStorageService.ts](../src/main/services/mediaStorageService.ts)); lúc chạy, tệp chỉ có địa chỉ
  kho được tải về tệp tạm ([campaignMediaSource.ts](../src/main/services/campaignMediaSource.ts)).
- **Chưa có**: dịch vụ mở một link bất kỳ rồi đọc nội dung; cột JSON trên dòng data của chiến dịch (`auto_campaign_input_data` chỉ có tên, SĐT, uid,
  email, info1–5, content); thư viện đọc PDF / Word.

## 3. Thiết kế đề xuất

### 3.1 Tài khoản theo trang

Đề xuất **giữ một nền tảng `web`** và thêm cột `auto_accounts.web_site` (`batdongsan`, `nhatot`, `cafeland`, `alonhadat`, `muaban`, `guland`; để trống =
tài khoản Website chung dùng để quét data như hiện nay). Trên giao diện là 6 loại tài khoản riêng: Batdongsan, Nhà Tốt, Cafeland, Alonhadat, Muaban,
Guland.

- Vì sao không tạo 6 nền tảng mới: mỗi nền tảng mới phải sửa khoảng 25 tệp và nhiều hàm DB đang viết cứng danh sách nền tảng (quyền theo gói, ảnh chụp
  tài khoản, nạp Nhóm data, báo cáo). Phần `web` đã sửa xong ở V618.
- Mỗi tài khoản = một lần đăng nhập trên một trang, trong hồ sơ trình duyệt riêng, cho gắn proxy.
- **Đăng nhập do khách tự làm trong tab Trình duyệt** của tài khoản (các trang dùng OTP, nhận diện thiết bị); app **không lưu mật khẩu**. Ô "SĐT đăng
  nhập" chỉ để hiển thị.
- Trạng thái đăng nhập là thật (khác tài khoản Website chung luôn "đã đăng nhập"): app đọc dấu hiệu đăng nhập của từng trang khi tab tải xong trang đó
  và trước mỗi lượt chạy. Dấu hiệu của từng trang (cookie hoặc phần tử trên trang) phải xác định bằng một lần đăng nhập thật ở đợt 0; batdongsan đến nay
  vẫn chưa có.
- Tài khoản Batdongsan / Nhà Tốt đã đăng nhập cũng dùng được cho chiến dịch quét data của đúng trang đó.

### 3.2 Sáu loại chiến dịch và công tắc

- Mã: `web_post_batdongsan`, `web_post_nhatot`, `web_post_cafeland`, `web_post_alonhadat`, `web_post_muaban`, `web_post_guland`; tên hiển thị "Đăng tin
  Batdongsan"… Tách theo trang vì bước chạy, phần tử trang, hạn mức, mã lỗi khác nhau (cùng lý do anh đã chốt giữ 3 loại quét riêng).
- Mã thao tác tính hạn mức: `web_post_<trang>` ("Đăng tin Batdongsan"…), mỗi tin gửi đi một lượt.
- Công tắc riêng `web_post.campaigns` trong `auto_system_settings` (danh sách tổ chức + giới hạn), lúc đầu chỉ tổ chức 1. Các dòng loại chiến dịch chèn
  `is_active = false` như 3 loại quét (bản Desktop cũ coi nền tảng lạ là Facebook).
- Chỉ chạy trên Desktop bằng engine v2; Web / iOS ẩn loại này lúc đầu.

### 3.3 Dữ liệu tin đăng

Hai lớp, để nhập một lần mà đăng được nhiều trang:

1. **Tin gốc** (thông tin chung, không phụ thuộc trang): loại giao dịch (bán / cho thuê), loại BĐS, địa chỉ (tỉnh, phường / xã mới, quận / huyện cũ,
   đường, số nhà, dự án, toạ độ nếu có, và nguyên câu địa chỉ), diện tích, kích thước ngang × dài, giá (số tiền + kiểu: tổng giá / mỗi m² / mỗi tháng),
   pháp lý, số phòng ngủ, số WC, số tầng, hướng, mặt tiền, đường vào, nội thất, tiêu đề, mô tả, ảnh, video, người liên hệ.
2. **Trường theo trang**: giá trị đã đổi sang đúng lựa chọn của trang (mã chuyên mục, mã địa chỉ trong danh sách của trang, đơn vị giá: alonhadat nhập
   nghìn đồng…), tiêu đề / mô tả đã chỉnh cho vừa giới hạn và quy định của trang, gói đăng + số ngày, mức phí tối đa.

Để không phải phát hành app mỗi khi một trang đổi form, đề xuất **mô tả form của từng trang bằng dữ liệu trong DB**:

- `auto_listing_site_specs` (trang, phiên bản, `spec` JSON): danh sách trường của trang (khoá, nhãn, bắt buộc hay không, kiểu, giới hạn, phụ thuộc
  trường nào, lấy từ trường nào của tin gốc, cách đổi đơn vị). Một bộ vẽ form, một bộ kiểm và khuôn JSON cho AI cùng đọc từ đây.
- `auto_listing_site_catalogs` (trang, loại danh mục, dữ liệu): danh sách chuyên mục, cây địa chỉ, lựa chọn hướng / pháp lý **chụp từ chính form của
  trang** (một block đọc các ô chọn khi đã đăng nhập, do admin akaBiz chạy lại khi trang đổi).
- Phần tử trang (ô nhập, nút) vẫn ở `auto_elements` như mọi block khác.

Nơi lưu:

- Bảng mới `auto_listing_posts` (tin gốc): tổ chức, nhân viên, `group_id` (nhóm tạo cùng lúc), nguồn (nhập tay / copy từ nguồn + khoá tin ở nguồn),
  `listing` JSON, `media` JSON. Desktop đọc / ghi qua một RPC theo phiên.
- Mỗi chiến dịch: `extra_settings.listingPost` = trang, `groupId`, mã tin gốc hoặc mã nguồn, gói đăng, phí tối đa, và phần sửa riêng của chiến dịch đó
  (nếu có). Mỗi tin cần đăng là một dòng data của chiến dịch (`uid = listing:<mã tin gốc>`, tên = tiêu đề), để engine nhận việc, ghi dấu trước khi gửi và
  ghi kết quả như mọi loại khác.
- Không nhét cả nội dung tin vào `extra_settings` của chiến dịch: cột này đã bị đọc ở mọi lượt tải danh sách chiến dịch.

### 3.4 Form mới

Một form riêng (tệp mới, không thêm vào hai form 19.000 dòng), mở bằng nút **"Đăng tin BĐS"** cạnh "Thêm bằng Agent"
([CampaignPanel.tsx:5721](../src/renderer/src/components/CampaignPanels/CampaignPanel.tsx:5721)); sửa một chiến dịch `web_post_*` cũng mở form này.

**Cột trái: cài đặt và thông tin tin đăng**

1. **Loại tài khoản**: chọn một hoặc nhiều trang (chỉ hiện trang khách có tài khoản).
2. **Chọn tài khoản**: tài khoản của các loại vừa chọn, kèm trạng thái đăng nhập của từng tài khoản.
3. **Lịch chạy** (mục 3.9).
4. **Thông tin tin đăng** (tin gốc): các trường ở 3.3. Mỗi ô là **ô nhập thật**: AI điền (mục 3.5), khách gõ đè hoặc tự nhập từ đầu đều được,
   hai cách dùng song song. Dưới mỗi ô ghi nguồn ("aka điền · ảnh tin nhắn", "dòng 3 của tệp", "bạn trả lời aka", "bạn nhập"); ô có ba trạng thái: đã
   có, cần xác nhận, còn thiếu. Ảnh đăng lấy từ ảnh khách gửi cho AI hoặc khách thêm thẳng ở form; kéo đổi thứ tự, bỏ ảnh.
5. **Thông tin riêng theo trang**: mỗi trang đã chọn một thẻ. Giá trị AI đổi từ tin gốc (chuyên mục, địa chỉ theo danh sách của trang, tiêu đề / mô tả
   cho trang) cũng là ô nhập, khách sửa riêng cho từng trang được; ô đã sửa riêng thì thôi đổi theo tin gốc, có nút đưa về giá trị chung. Phần **cài
   đặt đăng** khách tự chọn: gói đăng, số ngày, phí tối đa. Đầu thẻ ghi "Đủ thông tin" hoặc "Chưa đủ: …".
6. Chân form: **Xem trước tin đăng**, **Lưu nháp**, **Lưu (N chiến dịch)**. Nút Lưu chỉ bấm được khi mọi tài khoản đã chọn đều đủ thông tin bắt buộc
   và không còn mục "cần xác nhận" nào chưa trả lời; lý do chưa lưu được ghi ngay cạnh nút.

**Cột phải: AI nhập liệu** (mục 3.5): nơi khách gửi chữ / ảnh / tệp cho AI và trả lời câu hỏi của AI điều phối. Không bắt buộc dùng: khách tự điền
hết ở cột trái cũng lưu được.

Phần cài đặt (trang, tài khoản, lịch, gói đăng, số ngày, phí tối đa, thứ tự ảnh) khách tự chọn, AI không điền, vì đó không phải dữ liệu của tin.

Dùng lại: khung chat và ô nhập / đính kèm của form Agent, bộ chọn tài khoản, phần Lịch chạy, thư viện media, nháp (`auto_campaign_drafts`).

### 3.5 Nhập liệu bằng AI có AI điều phối, khách tự điền song song

Anh chốt 06/12/2026: "tôi muốn 100% nhập liệu bằng AI … hệ thống tự động phân tích và lấy những thông tin cần thiết để nhập vào form. Sẽ có một AI
điều phối để đánh giá xem dữ liệu có đủ hoặc sai sót gì hay không, để yêu cầu khách hàng bổ sung thêm." Rồi chốt tiếp cùng ngày: "Khách hàng vẫn
có thể tự điền form nếu như muốn, song song với việc sử dụng agent." Nghĩa là AI làm được trọn việc nhập liệu (khách không phải gõ ô nào), và mọi ô
vẫn gõ tay được.

**Hai cách nhập, dùng riêng hoặc cùng lúc**: (1) đưa dữ liệu cho AI rồi trả lời câu hỏi; (2) tự gõ vào ô ở cột trái. Xong thì xem trước rồi lưu.

**Đầu vào**: chữ gõ hoặc dán; ảnh (PNG / JPEG / WebP); tệp (Excel, CSV, TXT ở đợt đầu; PDF / Word để sau vì app chưa có bộ đọc); một link (đợt 3).

**Mỗi lượt có hai vai AI**:

1. App chuẩn bị trên máy: đọc tệp thành chữ; với link thì mở trang rồi lấy nội dung (xem dưới); ảnh giữ nguyên.
2. **AI đọc** (mô hình đọc được ảnh; tối đa 5 ảnh mỗi lần gọi, nhiều hơn thì chia lượt): mỗi nguồn mới ra một danh sách dữ kiện
   `{trường, giá trị, nguồn, đoạn gốc}`, và phân loại ảnh: **ảnh BĐS để đăng**, **ảnh chứa thông tin** (ảnh chụp tin nhắn, tờ rơi, sổ; không đăng), ảnh
   không dùng được (mờ, có SĐT / logo của người khác).
3. Code đổi tin gốc sang trường của từng trang và chạy bộ kiểm theo `spec` (ô bắt buộc, độ dài, đơn vị, giá trị thuộc danh mục của trang).
4. **AI điều phối** (chỉ đọc chữ): nhận dữ kiện của mọi nguồn, tin gốc hiện có, kết quả bộ kiểm và yêu cầu của các trang đã chọn. Trả về bản cập nhật
   tin gốc, tiêu đề / mô tả, trạng thái từng ô, và danh sách **mục cần khách xem** kèm câu hỏi. Các kiểu mục:
   - **Còn thiếu**: ô trang bắt buộc mà dữ liệu không có.
   - **Hai nguồn khác nhau**: tin nhắn ghi 62 m², ngang × dài ra 63 m², ảnh sổ ghi 58,4 m².
   - **Nghi sai**: giá mỗi m² lệch bất thường (thừa / thiếu một số 0), SĐT thiếu số, phường không thuộc quận, số tầng / số phòng vô lý.
   - **Không đọc rõ**: chữ trong ảnh mờ; AI không chắc thì hỏi, không điền bừa.
   - **Không hợp quy định của trang**: tiêu đề có SĐT, ảnh có SĐT / logo người khác, ít ảnh hơn mức trang đòi, mô tả chép nguyên tin khác.
   - **Dữ liệu không dùng được**: không phải tin BĐS; tệp có nhiều tin (đợt đầu hỏi khách chọn một dòng; đăng cả tệp là câu 10, sau đợt 2).

   Mỗi mục kèm lựa chọn trả lời nhanh khi có thể; mục chặn lưu hỏi trước. Dữ liệu quá ít ("bán nhà quận 7") thì xin thêm dữ liệu thay vì hỏi từng ô.
5. Cột trái cập nhật ngay. Khách trả lời bằng nút, bằng chữ, gửi thêm ảnh / tệp, hoặc điền thẳng vào ô (mục đó tự đóng); rồi lặp lại từ bước 2
   (bấm nút trả lời nhanh thì code áp giá trị rồi gọi lại AI điều phối, không cần AI đọc). Hoàn tác từng lượt chỉ trả lại các ô AI đổi ở lượt đó; ô
   khách tự nhập giữ nguyên.

**Khi khách tự gõ vào ô**:

- Ô ghi nguồn "bạn nhập". Các lượt AI sau **không ghi đè** ô đó. Dữ liệu gửi sau nói khác thì thành một mục "Khác với ô bạn nhập" (bạn nhập giá 8,5
  tỷ, tệp ghi 8,9 tỷ) để khách chọn giữ hay đổi.
- Code kiểm ngay khi gõ (thiếu, sai định dạng, quá giới hạn của trang, giá trị không thuộc danh mục) và đổi lại trường theo trang. Không gọi AI theo
  từng phím.
- AI điều phối xem các ô khách tự nhập ở lượt gửi kế tiếp. Khách bấm Lưu khi còn ô tự nhập chưa được xem thì chạy một lượt AI điều phối trước khi
  lưu (chỉ đọc chữ, không gọi AI đọc). Mục "nghi sai" trên ô khách tự nhập có lựa chọn "Đúng như tôi nhập".
- Tiêu đề / mô tả do AI viết mà khách chưa sửa thì AI điều phối viết lại ở lượt kiểm kế tiếp khi dữ kiện đổi; khách đã sửa tay thì giữ, chỉ báo chỗ
  lệch (tiêu đề ghi 62 m², ô diện tích 63 m²).
- AI không dùng được (lỗi, hết hạn mức AI): khách vẫn tự điền và lưu được khi bộ kiểm của code đạt; form ghi "aka chưa kiểm được lần này".
- Kết quả AI về phải gộp theo từng ô, không thay cả form: khách gõ một ô trong lúc AI đang đọc thì ô đó giữ giá trị khách gõ.

**Khi nào lưu được**: nút Lưu mở khi (a) bộ kiểm của code đạt cho mọi tài khoản đã chọn và (b) không còn mục "cần xác nhận" nào chưa được khách trả
lời (ô khách tự nhập được AI điều phối xem một lượt lúc bấm Lưu, như trên). AI điều phối là bên đánh giá và hỏi; bộ kiểm của code là chốt cuối, để khi AI báo "đủ" nhầm thì tin thiếu ô bắt buộc vẫn không lưu được (cùng
cách form AI hiện nay: code từ chối giá trị ngoài danh sách).

Nguyên tắc:

- AI chỉ điền điều có trong dữ liệu; không tự đặt giá, diện tích, pháp lý, địa chỉ, liên hệ. Thiếu thì hỏi. AI được tự viết tiêu đề / mô tả từ dữ kiện
  đã có, chọn chuyên mục và ảnh bìa.
- Mỗi ô lưu kèm **nguồn** (ảnh nào, dòng nào của tệp, câu trả lời nào, hay khách tự nhập) trong `auto_listing_posts.listing`, để khách xem và để tra khi AI đọc sai.
- Sửa một ô: gõ thẳng vào ô, hoặc nhờ AI ở khung chat ("đổi giá thành 8,9 tỷ"). Tiêu đề / mô tả có nút "Nhờ aka viết lại".
- Địa chỉ: AI tách chữ; việc chọn đúng mục trong danh sách của trang do code so tên, không chắc thì thành một mục hỏi khách.
- Ảnh và chữ đi qua máy chủ AI như các tính năng AI hiện có (qua API Web). Ảnh sổ đỏ có thông tin cá nhân: form ghi rõ ảnh gửi cho AI sẽ được AI đọc.
- Cấu hình AI: hai dòng mới trong `ai_form_configs` (`listing.post.read` đọc ảnh, `listing.post.coordinator`); chọn mô hình bằng bộ mẫu thật ở đợt 0.
  Khuôn trả về của AI đọc là **danh sách dữ kiện**, không phải một object mấy chục ô cho phép null: Claude từ chối khuôn có hơn 16 ô kiểu union (đã gặp
  ở V643).
- Chưa đo: thời gian và chi phí mỗi lượt (hai lần gọi AI). Đo trên bộ mẫu ở đợt 0.

**Đọc link** (dịch vụ mới ở main): mở link trong cửa sổ ẩn chỉ đọc web ([backgroundPageManager.ts:85](../src/main/v2/runtime/backgroundPageManager.ts:85))
bằng hồ sơ của một tài khoản Website của khách (để qua Cloudflare), lấy tiêu đề, giá, diện tích, địa chỉ, mô tả, danh sách ảnh. Link thuộc 6 trang dùng
bộ đọc riêng của trang (cũng là bộ đọc của mục 4); link khác lấy chữ chính của trang rồi để AI tách. Link Facebook / Zalo để sau.

### 3.6 Xem trước

Em hiểu "preview đăng tin thành công" là xem tin sẽ trông thế nào khi đăng xong. Đề xuất hai mức:

- **Đợt đầu: "Xem trước tin đăng"**. Cửa sổ hiện tin theo từng trang đã chọn: tiêu đề và mô tả đúng bản sẽ gửi cho trang đó, giá đã đổi cách ghi, địa chỉ,
  chuyên mục, thứ tự ảnh, gói đăng và số ngày, kèm cảnh báo (tiêu đề dài quá, thiếu ảnh…). Đây là bản dựng của app, không phải giao diện thật của trang.
- **Đợt sau: "Điền thử lên trang"**. App mở form thật của trang trong tab Trình duyệt của tài khoản, điền đủ và dừng trước nút Đăng. Khách thấy đúng form
  thật; đây cũng là cách thử an toàn nhất trước khi cho chạy tự động.

Sau khi chạy, dòng kết quả có link "Xem tin đã đăng" mở trong tab Trình duyệt của tài khoản.

### 3.7 Lưu: mỗi tài khoản một chiến dịch

- Bấm Lưu tạo một tin gốc và một chiến dịch cho mỗi tài khoản đã chọn (loại chiến dịch theo trang của tài khoản), cùng một `groupId`. Tên: "<tiêu đề
  tin> · <trang> · <tài khoản>".
- Hai tài khoản **cùng một trang** trong một lần lưu sẽ đăng trùng một tin trên trang đó (alonhadat xoá tin trùng, batdongsan cấm). Đề xuất chặn ở chế độ
  nhập tay.
- Lưu dở giữa chừng (tạo được 2 / 5 chiến dịch rồi lỗi): bấm Lưu lại chỉ tạo phần còn thiếu, theo mã yêu cầu của lần lưu.

### 3.8 Sửa: một chiến dịch hoặc cả nhóm

Mở sửa một chiến dịch thuộc nhóm thì hỏi: **"Chỉ chiến dịch này"** hay **"Cả nhóm (N chiến dịch tạo cùng lúc)"**.

- Chỉ chiến dịch này: phần sửa lưu riêng cho chiến dịch đó, tin gốc và các chiến dịch khác không đổi.
- Cả nhóm: sửa tin gốc, lịch, hoặc danh sách tài khoản (thêm tài khoản = thêm chiến dịch vào nhóm); app đổi lại trường theo trang cho từng chiến dịch và
  lưu từng chiến dịch có kiểm phiên bản như hiện nay (tạm dừng trước khi sửa).
- Chiến dịch **đã gửi tin lên trang** không đổi theo: form ghi rõ "3 chiến dịch đã đăng, không đổi; muốn sửa tin đã đăng phải sửa trên trang đó". Sửa tin
  đã đăng trên trang (batdongsan tính 1.000 đ từ lần thứ 4) không nằm trong đợt đầu.

### 3.9 Lịch chạy

- Tin nhập tay: **đăng một lần** vào giờ hẹn (hoặc ngay), xong thì chiến dịch hoàn thành. Không cho lặp lại hằng ngày vì đăng lại cùng một tin là tin
  trùng. "Làm mới tin" / "đẩy tin" theo lịch là tính năng riêng của từng trang, để sau.
- Copy từ nguồn (mục 4): lịch hằng ngày, có thể nhiều khung giờ; mỗi lượt lấy tin mới của ngày.
- Chỉ chạy khi app Desktop đang mở và tài khoản đã đăng nhập trang (như chiến dịch website hiện nay).

### 3.10 Chạy đăng tin

Mỗi trang một workflow và các block "[engine] web_post_<trang>_…" lưu trong DB, chạy trong cửa sổ ngầm của tài khoản. Trình tự một tin:

1. Mở trang đăng tin. Gặp trang kiểm tra của Cloudflare thì dừng với mã có sẵn WB01 (khách tự qua trong tab Trình duyệt). Chưa đăng nhập thì giữ tin
   lại, ghi "Chưa đăng nhập <trang>" kèm nút "Mở trình duyệt".
2. Điền từng trường theo `spec` của trang, chọn chuyên mục và địa chỉ theo đúng danh sách của trang, tải ảnh lên.
3. Chọn gói đăng và số ngày đã cài. **Đọc số tiền trang báo**; cao hơn mức khách cho phép, hoặc trang đòi nạp tiền, thì dừng trước khi gửi. App không bao
   giờ nạp tiền hay nhập thẻ.
4. Trang đòi mã an toàn (alonhadat): xem mục 9 câu 6.
5. **Ghi dấu "sắp gửi"** rồi mới bấm nút Đăng / Thanh toán.
6. Chờ dấu hiệu thành công của trang (trang thành công, mã tin). Ghi kết quả: "Đã gửi tin, chờ <trang> duyệt" kèm mã tin và link.
7. Đã bấm gửi mà không rõ kết quả (trang treo, mất mạng, app tắt): **không gửi lại**, ghi "Không rõ tin đã gửi chưa, kiểm tra ở Quản lý tin đăng của
   <trang>". Đây là cơ chế chống gửi trùng sẵn có của engine, ở đây còn là chống trừ tiền hai lần.

Trạng thái duyệt (được duyệt / bị từ chối + lý do) phải đọc lại từ trang quản lý tin của từng trang; để đợt sau.

### 3.11 Mã lỗi (đề xuất; câu cho khách chờ anh duyệt từng câu lúc code)

Dùng lại WB01 (trang yêu cầu xác minh truy cập). Thêm:

| Trường hợp | Xử lý đề xuất |
|---|---|
| Chưa đăng nhập trang | Giữ tin, khoá riêng thao tác đăng tin của tài khoản đó 30 phút rồi thử lại, nút "Mở trình duyệt" |
| Tài khoản trang không đủ số dư / hết lượt miễn phí | Tạm dừng chiến dịch, tin giữ lại |
| Phí trang báo cao hơn mức cho phép | Tạm dừng chiến dịch, tin giữ lại |
| Trang từ chối ngay lúc gửi (tin trùng, thiếu trường, sai định dạng) | Ghi thất bại kèm đúng câu trang báo, không gửi lại |
| Trang đòi mã an toàn mà không ai nhập | Giữ tin, nút "Mở trình duyệt" |
| Đã bấm gửi, không rõ kết quả | Đóng tin, không gửi lại |
| Không thấy ô / nút của form (trang đổi giao diện) | Giữ tin; vài tin liền thì tạm dừng chiến dịch |

### 3.12 Hạn mức

- Giới hạn số tin mỗi ngày theo tài khoản + trang, khách tự đặt, có trần ở DB. Mặc định đề xuất: alonhadat 2 (đúng số tin miễn phí), các trang khác 5,
  trần 20. Nghỉ giữa hai tin tối thiểu 60 giây.
- nhatot: tài khoản cá nhân chỉ được 3 tin BĐS đang hiển thị, môi giới 30 mỗi loại; vượt thì trang từ chối, app báo đúng câu của trang.

## 4. Đăng bằng cách copy từ nguồn

Theo yêu cầu: khách dán link nguồn, hệ thống kiểm nguồn có đủ thông tin để đăng, mỗi lượt lấy tin mới nhất trong ngày, không lấy trùng.

**Luồng đề xuất**

1. Trong form chọn "Copy từ nguồn" thay cho nhập tay, dán một hoặc nhiều link **danh sách tin** (trang cá nhân người đăng, trang tìm kiếm / chuyên mục
   trên một trong 6 trang).
2. **Kiểm nguồn ngay trong form**: app mở link, đọc vài tin mới nhất, đổi thử sang trường của các trang đích rồi báo: nguồn đọc được hay không; hôm nay có
   bao nhiêu tin; bao nhiêu tin đủ thông tin cho từng trang đích; thiếu thì thiếu gì nhiều nhất (ví dụ nguồn không ghi pháp lý, tiêu đề dưới 30 ký tự).
   Nguồn không đọc được hoặc không tin nào đủ thì không cho lưu.
3. Mỗi lượt chạy theo lịch: mở nguồn → lấy các tin **có ngày đăng là hôm nay** → bỏ tin đã lấy (sổ khoá tin theo nguồn, giữ 180 ngày) → mở từng tin lấy
   đủ thông tin và ảnh → tạo tin gốc → đổi sang trường của trang đích → đăng như mục 3.10. Tin thiếu thông tin bắt buộc thì bỏ qua và ghi lý do, không
   hỏi lại (không có người ngồi trả lời).
4. Thông tin liên hệ luôn là của tài khoản đăng, không lấy của nguồn.
5. Nhiều tài khoản cùng trang trong một nhóm: mỗi tin chỉ giao cho một tài khoản (chia lần lượt), không đăng trùng.
6. Giới hạn số tin mỗi lượt và mỗi ngày do khách đặt; trang đích tính phí thì áp mức phí tối đa như 3.10.

**Rủi ro phải nói rõ trước khi làm**

- batdongsan ghi cấm sao chép nội dung tin khác; cafeland chỉ cho đăng nội dung mình sở hữu hoặc có quyền; ảnh nguồn thường có logo đóng dấu của người
  khác (batdongsan, muaban cấm SĐT / logo lạ trên ảnh). Đăng lại tin của người khác có thể làm tài khoản của khách bị khoá, và là tin không có thật nếu
  khách không được chủ nhà giao bán.
- Luật Kinh doanh bất động sản 2023 cấm cố ý làm sai lệch thông tin về BĐS (em chưa đọc nguyên văn điều khoản, mới thấy qua bài tổng hợp).
- Đề xuất: chế độ này dành cho **nguồn của chính khách** (trang cá nhân của họ trên một trang BĐS, để đăng lại sang các trang khác); form có ô cam kết
  "Tôi có quyền đăng các tin từ nguồn này"; app không xoá logo đóng dấu trên ảnh; tin có ảnh mang logo của trang nguồn thì mặc định không lấy ảnh đó.
- Đăng tự động không có người duyệt từng tin lên trang tính phí là rủi ro tiền: đề xuất mặc định "tin lấy về nằm chờ khách bấm duyệt" trong đợt đầu của
  chế độ này, có ô bật "tự đăng không cần duyệt".

## 5. Những chỗ phải sửa

**DB** (số migration trống kế tiếp lúc đọc là V728; phải xem lại sổ ngay trước khi apply; có DDL nên apply ngoài giờ làm việc):

- `auto_accounts.web_site` + quyền ghi cột cho vai trò Desktop.
- Bảng `auto_listing_posts`, `auto_listing_site_specs`, `auto_listing_site_catalogs`; đợt copy từ nguồn thêm `auto_listing_sources` và sổ khoá tin đã lấy.
- RPC theo phiên cho Desktop: đọc / ghi tin gốc, đọc spec + danh mục, ghi sổ nguồn.
- 6 loại chiến dịch (`is_active = false`), 6 mã thao tác, công tắc `web_post.campaigns`, workflow + block + phần tử trang + danh mục bước (bước gửi tin
  ghi dấu ngay trước cú bấm), mã lỗi + chính sách + luật nhận tín hiệu.
- Vá thân hàm engine (sinh từ thân production, kiểm md5 trước / sau như V618): cổng nhận lượt cho `web_post_*` theo công tắc mới; hạn mức mặc định của mã
  `web_post_*`.
- Cấu hình AI `listing.post.read` và `listing.post.coordinator` (mục 3.5).

**Desktop**:

- Tài khoản: 6 loại trong form tài khoản, nhãn, bộ lọc, dấu hiệu đăng nhập từng trang, trang mở đầu của tab Trình duyệt.
- Form mới + nút mở + nháp; bộ đổi tin gốc sang trường theo trang và bộ kiểm (thuần logic, dùng chung main / renderer / bài kiểm).
- AI nhập liệu: dịch vụ ở main (AI đọc có ảnh, AI điều phối, khuôn JSON, lưu nguồn từng ô, gộp kết quả AI theo từng ô để không đè ô khách tự nhập),
  kênh IPC riêng, dịch vụ đọc link.
- Bộ chạy: thêm loại "đăng tin" vào lõi `packages/campaign-engine/src/web`, `desktopWebRunner`, phiên của bộ lập lịch (tải ảnh về tệp tạm, chạy workflow,
  báo kết quả).
- Các chỗ phải biết loại mới: `campaignActionDescriptors.ts` (tab Hành động, cột giới hạn, báo cáo), lý do đang chờ, chi tiết chiến dịch, sửa nhanh,
  danh sách + bộ lọc chiến dịch.

**Web / iOS**: ẩn tài khoản và chiến dịch loại này; kiểm bản đang chạy không lỗi khi gặp loại lạ trước khi tạo tài khoản đầu tiên.

## 6. Rủi ro

- **Điều khoản của các trang**: em chưa đọc điều khoản sử dụng của từng trang về công cụ tự động. Trang nào cũng có quyền khoá tài khoản; guland ghi rõ
  xoá tài khoản đăng tin rác. Nên chạy chậm, ít tin mỗi ngày, và nói rõ với khách.
- **Tiền của khách**: mọi lỗi đăng trùng ở batdongsan / nhatot là trừ tiền. Vì vậy có mức phí tối đa, dừng khi không rõ kết quả, và đợt đầu nên có bước
  "Điền thử lên trang" trước khi cho chạy tự động hoàn toàn.
- **Trang đổi form**: 6 trang là 6 nơi có thể đổi bất kỳ lúc nào (muaban dự kiến đổi 04/01/2027). Mô tả form bằng dữ liệu (3.3) và ảnh + DOM lúc lỗi giúp
  sửa nhanh không cần phát hành app, nhưng vẫn là việc bảo trì thường xuyên.
- **Địa chỉ sau sáp nhập 07/2025**: chưa biết trang nào đã đổi sang hai cấp; tin gốc giữ cả tên cũ và mới, việc chọn mục của trang phải xem danh sách
  thật của trang.
- **Nền website chưa chạy thật**: tài khoản Website và engine web chưa có lượt nào trên production; đợt 0 cũng là lần đầu thử nền này với tài khoản thật.
- **AI đọc sai**: giá, diện tích sai một chữ số là tin sai, và khi AI điền hết thì khách dễ bỏ qua. Mỗi ô ghi nguồn để khách đối chiếu và sửa thẳng, AI điều phối
  hỏi lại chỗ nghi sai / hai nguồn khác nhau, bộ kiểm của code chặn giá trị vô lý (giá / m² quá lệch), và có xem trước trước khi lưu.

## 7. Chia đợt đề xuất

| Đợt | Nội dung | Điều kiện |
|---|---|---|
| 0. Khảo sát | Dùng tài khoản thật của anh trên 6 trang, mở form đăng tin trong trình duyệt của app: ghi danh sách trường, danh mục, địa chỉ, gói + giá, captcha, trang thành công, dấu hiệu đăng nhập. Gom 30–50 mẫu đầu vào thật (ảnh, tin nhắn, tệp) để chọn mô hình AI. Kết quả: bảng trường từng trang + chốt thứ tự trang. | Anh cấp tài khoản (mục 9 câu 11) |
| 1. Form + AI nhập liệu | Loại tài khoản theo trang, form hai cột (ô AI điền, khách gõ tay được), AI đọc (chữ, ảnh, tệp) + AI điều phối, tin gốc + trường theo trang cho 2 trang đầu, xem trước, lưu mỗi tài khoản một chiến dịch, nháp. Chưa tự đăng: có "Điền thử lên trang". | Xong đợt 0 |
| 2. Tự đăng 2 trang đầu | Bộ chạy đăng tin, mã lỗi, hạn mức, phí tối đa, kết quả + link. Sửa một / cả nhóm. | Thử thật với tài khoản có số dư nhỏ |
| 3. Các trang còn lại + link | Thêm từng trang theo thứ tự đã chốt; Agent đọc link; đọc trạng thái duyệt. | |
| 4. Copy từ nguồn | Kiểm nguồn, lấy tin mới trong ngày, không trùng, hàng chờ duyệt. | Anh chốt phạm vi nguồn (câu 8) |

Thứ tự trang đề xuất: batdongsan và nhatot trước (lớn nhất, nền quét data đã xử lý Cloudflare của hai trang này), rồi alonhadat (form đã rõ, vướng
captcha), cafeland (chưa biết gì), guland (cần vị trí trên bản đồ), muaban (chờ giao diện mới sau 04/01/2027).

## 8. Kiểm thử (khi code)

- Bộ đổi tin gốc sang trường theo trang và bộ kiểm: bài kiểm thuần logic trên mẫu thật, có ca sai cố ý (giá thiếu đơn vị, địa chỉ cũ, tiêu đề quá dài).
- AI đọc: bộ mẫu ảnh / chữ / tệp thật có đáp án, chấm từng trường; chạy lặp theo cách đã làm với form Agent Web.
- AI điều phối: bộ mẫu có lỗi cố ý (thiếu ô, hai nguồn khác nhau, giá thừa một số 0, ảnh mờ, ảnh có SĐT lạ), chấm tỉ lệ bắt được và tỉ lệ hỏi thừa;
  ca AI báo "đủ" nhầm phải bị bộ kiểm của code chặn.
- AI và gõ tay cùng lúc: khách gõ một ô khi AI đang đọc, dữ liệu gửi sau khác ô khách nhập, Hoàn tác một lượt AI không đụng ô khách nhập, AI lỗi vẫn
  lưu được bằng bộ kiểm của code.
- Block: chạy code block thật trên trang giả dựng theo DOM thật của từng trang (như V591, V663), có ca Cloudflare, chưa đăng nhập, form đổi, bấm gửi rồi
  treo.
- Bộ lập lịch thật + Postgres cục bộ: không gửi trùng khi app tắt giữa lúc gửi, phí vượt mức thì dừng, hai tài khoản cùng trang.
- Thử thật: "Điền thử lên trang" trên 6 trang, rồi đăng thật một tin mỗi trang bằng tài khoản của anh.

## 9. Câu chờ anh chốt

1. **Loại tài khoản**: giữ nền tảng Website và thêm "trang" cho tài khoản (đề xuất), hay tạo 6 nền tảng riêng?
2. **Một form đăng nhiều trang**: một lần nhập, chọn tài khoản của nhiều trang, tạo một nhóm chiến dịch (đề xuất), hay mỗi lần chỉ một trang?
3. **Thứ tự trang**: batdongsan + nhatot trước như mục 7 (đề xuất), hay bắt đầu bằng trang miễn phí (alonhadat)?
4. **Nút xem trước**: đợt đầu là bản dựng của app, đợt sau thêm "Điền thử lên trang" (đề xuất). Hay anh muốn nghĩa khác (ví dụ xem tin sau khi đã đăng)?
5. **Trang tính phí**: cho app bấm tới bước thanh toán bằng số dư có sẵn của tài khoản, có mức phí tối đa mỗi tin do khách đặt (đề xuất)? Gói mặc định là
   tin thường, số ngày ít nhất trang cho phép?
6. **Mã an toàn của alonhadat**: app hiện ảnh mã để khách tự gõ, không ai gõ thì tin chờ (đề xuất); em không đề xuất cho app tự đọc mã vì đó là vượt
   bước chống tự động của trang.
7. **Hai tài khoản cùng trang trong một lần lưu**: chặn (đề xuất) hay cho phép kèm cảnh báo tin trùng?
8. **Copy từ nguồn**: nguồn là loại link nào (trang cá nhân người đăng, trang tìm kiếm trên 6 trang, hay cả Facebook / nơi khác)? Có giới hạn "nguồn của
   chính khách" kèm ô cam kết không? Tin lấy về chờ khách duyệt trước khi đăng (đề xuất) hay tự đăng? Có cho AI viết lại tiêu đề / mô tả không?
9. **Lịch của tin nhập tay**: chỉ đăng một lần (đề xuất); "làm mới tin" theo lịch để sau?
10. **Tệp nhiều tin** (một Excel nhiều dòng, mỗi dòng một tin): để sau đợt 2?
11. **Tài khoản thử**: anh cấp tài khoản trên 6 trang (batdongsan, nhatot có số dư nhỏ) để làm đợt 0 và thử đăng thật?
12. **Ai được dùng**: tổ chức 1 trước (đề xuất); khi mở cho khách thì thuộc gói nào, giới hạn bao nhiêu tài khoản mỗi trang?

## 9a. Đã chốt (06/12/2026) và bản thiết kế

Anh trả lời "đồng ý với tất cả phương án của bạn". Lấy theo đề xuất:

1. Giữ nền tảng Website, thêm cột `auto_accounts.web_site`; giao diện hiện 6 loại tài khoản.
2. Một form đăng nhiều trang, một lần lưu tạo một nhóm chiến dịch (mỗi tài khoản một chiến dịch).
3. Thứ tự trang: batdongsan + nhatot → alonhadat → cafeland → guland → muaban.
4. Xem trước: đợt đầu là bản dựng của app; "Điền thử lên trang" ở đợt sau.
5. Trang tính phí: app được bấm tới thanh toán bằng số dư có sẵn, có phí tối đa mỗi tin; mặc định tin thường, số ngày ít nhất trang cho phép;
   không bao giờ tự nạp tiền.
6. Mã an toàn alonhadat: app hiện ảnh mã để khách gõ ("Gửi tin" / "Để sau"); không tự đọc mã.
7. Nhập tay: chặn hai tài khoản cùng một trang trong một lần lưu. Copy từ nguồn: cho nhiều tài khoản cùng trang, mỗi tin giao cho một tài khoản.
8. Copy từ nguồn: link danh sách tin trên 6 trang BĐS (chưa nhận Facebook / nơi khác); chỉ nguồn của chính khách, có ô cam kết; mặc định tin lấy về
   chờ khách duyệt, có lựa chọn "Tự đăng không cần duyệt". Câu này không có đề xuất riêng về AI viết lại: bản thiết kế chỉ cho chỉnh tiêu đề / mô tả
   cho vừa giới hạn từng trang, không viết lại tự do.
9. Tin nhập tay chỉ đăng một lần; "làm mới tin" theo lịch để sau.
10. Tệp nhiều tin (mỗi dòng một tin): sau đợt 2.
11. Đợt 0 cần tài khoản thật của anh trên 6 trang (batdongsan, nhatot có số dư nhỏ): chưa nhận được tài khoản.
12. Tổ chức 1 trước; gói và số tài khoản mỗi trang khi mở cho khách chốt sau.
13. (Anh chốt thêm 06/12) Một form cho mọi trang; **100% nhập liệu bằng AI, có AI điều phối**; rồi "Khách hàng vẫn có thể tự điền form nếu như
    muốn, song song với việc sử dụng agent" (mục 3.4, 3.5): ô tin đăng là ô nhập thật, AI điền được hết, khách gõ tay được. Ba điểm em tự quyết, chờ
    anh xem: ô khách tự nhập thì AI không ghi đè (dữ liệu gửi sau nói khác thì hỏi); bấm Lưu khi còn ô tự nhập chưa được AI điều phối xem thì chạy
    một lượt kiểm trước khi lưu; AI không dùng được thì vẫn lưu được khi bộ kiểm của code đạt. Bộ kiểm của code vẫn là chốt cuối trước khi cho lưu.

**Bản thiết kế** (canvas, theo màu tối của app Desktop): https://claude.ai/artifact/KhGgd5QFKRNuL7Lrf7HHWP

| Màn | Nội dung |
|---|---|
| Form Đăng tin BĐS | Cột trái: loại tài khoản, chọn tài khoản (kèm trạng thái đăng nhập), lịch, tin gốc là ô nhập do AI điền, khách gõ đè hoặc tự nhập được (dưới mỗi ô ghi nguồn, gõ vào thì nguồn thành "Bạn nhập"; ô cần xác nhận viền cam, ô thiếu viền cam đứt), thông tin riêng theo trang có "Còn N mục" / "Đủ thông tin" và ô sửa riêng từng trang được, phần cài đặt đăng khách tự chọn; nút Lưu khoá và ghi lý do. Cột phải: AI nhập liệu (dữ liệu đã gửi, thẻ "AI điều phối" liệt kê mục cần xác nhận / còn thiếu kèm nút trả lời nhanh, ô gửi chữ / ảnh / tệp, Hoàn tác). Bấm trả lời hoặc điền thẳng vào ô thì mục tự đóng; nút Lưu mở khi hết mục. |
| AI nhập liệu qua 4 lúc | Cột phải ở bốn trạng thái: chưa có dữ liệu (vùng thả ảnh / tệp), đang đọc từng nguồn, cần bổ sung (nghi sai, hai nguồn khác nhau, khác với ô bạn nhập, không đọc rõ, ảnh không dùng được, tệp nhiều tin), đủ thông tin. |
| Xem trước tin đăng | Thẻ theo trang: tiêu đề / giá / địa chỉ / chuyên mục đúng bản gửi cho trang đó, danh sách kiểm, tài khoản, gói, phí tối đa. |
| Danh sách chiến dịch | Chiến dịch gom theo nhóm; kết quả: đã gửi chờ duyệt, tạm dừng vì phí vượt mức, không rõ kết quả, chưa đăng nhập; hộp nhập mã an toàn alonhadat. |
| Sửa một / cả nhóm | Chọn "Chỉ chiến dịch này" hoặc "Cả nhóm"; bảng chiến dịch nào đổi, chiến dịch đã gửi tin thì khoá. |
| Copy từ nguồn | Dán link, kiểm từng nguồn (đọc được, số tin hôm nay, đủ cho trang nào, thiếu gì), ô cam kết, cách lấy, duyệt trước khi đăng, lịch hằng ngày; cột phải là tin mới nhất đọc được. |
| Tin chờ duyệt | Tin lấy về trong lượt, mức đủ theo từng tài khoản đích, Duyệt / Bỏ / Duyệt tất cả, tin bị bỏ qua vì thiếu thông tin. |
| Tài khoản theo trang | Danh sách tài khoản Website nhóm theo trang; form thêm tài khoản chọn trang, không lưu mật khẩu, lưu xong mở tab Trình duyệt để khách tự đăng nhập. |

Số liệu trong thiết kế (giá, phí, mã tin…) là ví dụ. Tên trường, giới hạn và danh mục của từng trang sẽ sửa theo kết quả đợt 0.
