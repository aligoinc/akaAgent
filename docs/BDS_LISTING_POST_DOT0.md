# Đăng tin BĐS: kết quả đợt 0 (khảo sát form thật)

Làm ngày 08/12/2026, theo [phương án](https://github.com/aligoinc/akaAgent/blob/claude/exciting-davinci-a7yoc5/docs/BDS_LISTING_POST_PLAN.md) mục 7.
Cách làm: dùng tài khoản thật của anh, anh tự đăng nhập trong trình duyệt của app Claude (Chromium). Lượt đầu em chỉ mở form, đọc trường và mở các ô
chọn để chép danh sách. Lượt sau (anh cho "Nhập thử, không đăng") em nhập dữ liệu thử vào Batdongsan và Muaban rồi bấm Tiếp tục để xem các bước sau,
dừng trước bước đăng / thanh toán. Không bấm Đăng tin hay Thanh toán ở trang nào.

## 1. Tóm tắt

| Trang | Mở form được chưa | Phí tin thường | Mã an toàn | Địa chỉ |
|---|---|---|---|---|
| Batdongsan | Được cả 3 bước (sau khi xác thực SĐT) | **trả phí**, tin mẫu 3.150–4.500 đ / ngày tuỳ số ngày; tài khoản mới được 1 tin thường 15 ngày miễn phí | không thấy | **cả hai**: mặc định 63 tỉnh cũ + Quận / Huyện; bật "Tìm theo địa chỉ mới" thì 34 tỉnh, bỏ quận, rồi chọn thêm một địa chỉ cũ do trang gợi ý |
| Nhà Tốt | Được | chưa đọc được (hiện sau bước Đăng tin) | không thấy trên form | **cũ**: Tỉnh, Quận / huyện, Phường / xã, Tên đường, Số nhà |
| Cafeland | Được (form 6 bước, cả form có sẵn trong trang) | Tin Thường miễn phí 1 tuần | không thấy | **mới**: 34 tỉnh, Phường / Xã, Đường (bắt buộc), Số nhà; ghim bản đồ |
| Alonhadat | Được (đọc được cả khi chưa đăng nhập) | 2 tin miễn phí / ngày | **có** (ảnh mã, chỉ số) | 34 tỉnh mới (tỉnh cũ là mục con) + Quận / Huyện cũ + Phường / Xã |
| Muaban | Được cả 2 bước (sau khi bổ sung SĐT, họ tên của tài khoản) | bước 2 có "Tin miễn phí 10 ngày, 0đ" (miễn phí 10 tin / tài khoản); tin thường 45.000 đ | không thấy | **cũ**: 63 tỉnh, Quận / Huyện, Phường / Xã (cũ), Tên đường (chọn theo quận), Số nhà |
| Guland | Được | Tin thường miễn phí, không giới hạn số tin | không thấy | **cả hai**: 63 tỉnh cũ, "Quận / Huyện (cũ) - Phường / Xã (mới)", Phường / Xã (cũ), toạ độ / link Google Maps |

Khác với giả định của phương án:

1. **Cả 6 trang mở được trong trình duyệt của app**, không gặp trang kiểm tra Cloudflare, 403 hay 429 như lúc tra phương án từ máy chủ. Đăng tin bằng
   trình duyệt của tài khoản là đúng hướng.
2. **Mỗi trang một kiểu địa chỉ**: cũ 3 cấp (Nhà Tốt, Muaban), mới 2 cấp (Cafeland), lai (Alonhadat, Guland, Batdongsan). Tin gốc phải giữ cả địa chỉ cũ lẫn mới
   (phương án đã đề xuất), và việc chọn mục trong danh sách của từng trang là phần khó nhất của bộ đổi.
3. **Thông tin liên hệ không phải trang nào cũng lấy từ tài khoản**: Cafeland bắt nhập Người liên hệ + SĐT cho từng tin; Nhà Tốt hỏi "Bạn là: Cá nhân /
   Môi giới" cho từng tin; Alonhadat tự điền từ tài khoản (đổi ở Quản lý cá nhân).
4. **Guland đòi nhiều ô mà tin gốc chưa có**: diện tích thổ cư, rộng mặt tiền, diện tích xây dựng, số tầng, thời gian đã xây, loại công trình, vị trí so
   với đường (mặt đường / hẻm theo độ rộng), ảnh đường trước nhà. Phải thêm vào tin gốc hoặc để aka hỏi.
5. **Cafeland tự tạo bản nháp ngay khi mở form** (địa chỉ đổi thành `...?draft_id=…`, nút "Đang lưu…"), **mỗi lần mở là một bản nháp mới**: lần khảo
   sát để lại 2 bản nháp trống (đã xoá). Khi chạy thật, app phải mở lại đúng bản nháp của lượt trước (`?draft_id=`) hoặc xoá bản nháp thừa.
6. **Guland có chế độ "Lưu riêng tư"** (tin chỉ người đăng thấy): dùng được để thử đăng thật mà không công khai.
7. Alonhadat: tiêu đề **31–90 ký tự** (phương án chỉ ghi trên 30); ô giá có chọn "tổng diện tích / m2"; thêm câu hỏi hoa hồng môi giới.
8. **Muaban chỉ miễn phí 10 tin cho mỗi tài khoản** (bảng giá trên wiki của trang, cập nhật 01/04/2026; bước 2 của form có lựa chọn "Tin miễn phí"),
   sau đó phải trả phí; tiêu đề tối đa **70 ký tự**, ngắn nhất trong các trang đã đọc (Alonhadat 90, Batdongsan 99, Cafeland 100). Một tiêu đề dùng chung cho mọi trang thì phải theo giới hạn ngắn nhất,
   hoặc mỗi trang một tiêu đề.
9. **Batdongsan không có tin miễn phí thường xuyên**: tin thường cũng trả phí theo "Chính sách Giá Linh Hoạt" (giá theo nhu cầu, loại BĐS, khu vực, mức
   giá; 7 / 10 / 15 / 30 / 60 ngày). Tài khoản thử có số dư 0 đ và một ưu đãi "Miễn phí 1 tin thường 15 ngày cho Khách hàng mới". Tin có các trạng thái
   Chờ duyệt / Chờ thanh toán / Không duyệt, tức là có duyệt tin.
10. **Tải ảnh lên được bằng code, không cần hộp chọn tệp của máy**: gán `File` (dựng từ canvas) vào `input[type=file]` qua `DataTransfer` rồi phát sự
    kiện `change`; Batdongsan và Muaban đều nhận và tải lên máy chủ của họ (Muaban: `cloud.muaban.net/images/…`). Đăng tin bằng trình duyệt của tài khoản
    thì đưa ảnh của tin gốc vào form theo cách này được.
11. **Bấm Tiếp tục ở bước đầu là trang đã lưu tin**: Batdongsan ghi "Đã lưu nháp"; Muaban tạo luôn mã tin (`#classified_id=…`), tin nằm ở Quản lý tin →
    "Cần mua dịch vụ", trạng thái "Chưa hiển thị". Lần chạy lỗi giữa chừng sẽ để lại tin nháp / tin chưa hiển thị trên tài khoản khách, cần dọn hoặc
    dùng lại ở lần sau.
12. **Batdongsan kiểm nội dung ngay khi bấm Tiếp tục**: báo "Nội dung chứa thông tin không liên quan bất động sản đang giao dịch", tô đậm từ bị bắt, và
    không cho sang bước sau tới khi sửa. Nội dung do AI viết phải là mô tả BĐS thuần, và app phải đọc được cảnh báo này để báo khách / sửa.

## 2. Từng trang

### 2.1 Batdongsan (`batdongsan.com.vn/nguoi-ban/dang-tin`)
- Tài khoản thử "Kju En", số dư 0 đ. Trước khi xác thực SĐT, mở trang đăng tin thì hiện hộp **"Xác thực số điện thoại — Bạn vui lòng xác thực số điện
  thoại để tiếp tục đăng tin"** (nhập SĐT, Lấy mã xác thực); bấm đóng thì bị đưa về Tổng quan. Anh xác thực trong trình duyệt của app thì hết. App phải
  nhận ra hộp này và báo khách tự xác thực.
- Khung trình duyệt hẹp thì trang hiện giao diện điện thoại. Form "Tạo tin đăng" có 3 bước; **bước 1 "Thông tin BĐS"** gồm:
  - Nhu cầu (*): Bán / Cho thuê.
  - Địa chỉ (*): ô tìm nhanh (gõ quận, phường, đường hoặc dự án) hoặc nút "Chọn địa chỉ". Công tắc **"Tìm theo địa chỉ mới"** mặc định tắt:
    - tắt: Tỉnh / Thành (*, **63 tỉnh cũ**, có mã chữ: Hà Nội HN, Hồ Chí Minh SG, Bình Dương BD…), Quận / Huyện (*), Phường / Xã (*);
    - bật: trang báo "Bạn đang sử dụng hệ thống địa chỉ mới (sau sáp nhập), đã bỏ cấp quận/huyện"; Tỉnh / Thành (*, 34 tỉnh mới, không còn Bình Dương,
      Bà Rịa - Vũng Tàu…), Phường / Xã (*, phường mới, mã số: Phường An Khánh 11020…);
    - cả hai: Đường / Phố, Địa chỉ chi tiết (số nhà, khu phố, ngõ hẻm), Dự án; bản đồ.
    - Với địa chỉ mới còn ô bắt buộc **"Địa chỉ hiển thị trên tin đăng"**: "Thêm hiển thị cho địa chỉ mới — Tin hiển thị ở 2 trang kết quả tìm kiếm (địa chỉ
      mới và cũ)"; khách chọn một **địa chỉ cũ do hệ thống gợi ý** (ví dụ Phường An Lạc mới → An Lạc / An Lạc A / Bình Trị Đông B, Quận Bình Tân), hoặc
      "Không tìm thấy địa chỉ phù hợp? Cho chúng tôi biết". Bấm Xác nhận thì form hiện cả Địa chỉ cũ lẫn Địa chỉ mới.
  - Thông tin chính (*): Loại bất động sản (Bán: Căn hộ chung cư 324, Chung cư mini / căn hộ dịch vụ 650, Nhà riêng 41, Nhà biệt thự / liền kề 325, Nhà mặt
    phố 163, Shophouse / nhà phố thương mại 575, Đất nền dự án 40, Đất 283, Trang trại / khu nghỉ dưỡng 44, Condotel 562, Kho / nhà xưởng 45, Loại BĐS khác
    48); Diện tích (*, m²); Mức giá (*) + Đơn vị (VND, Giá / m², Thoả thuận).
  - Nhập diện tích, giá thì hiện thêm (vẫn bước 1): gợi ý giá nhanh (50 triệu … 500 tỷ), dòng "Tổng trị giá 5 tỷ (~100 triệu/m²)"; **Thông tin khác**
    (không bắt buộc): Giấy tờ pháp lý (Sổ đỏ / Sổ hồng, Hợp đồng mua bán, Đang chờ sổ, "Thêm Giấy tờ pháp lý" để tự ghi), Nội thất (Đầy đủ, Cơ bản, Không
    nội thất, "Thêm Nội thất"), Số phòng ngủ, Số phòng tắm / vệ sinh, Số tầng (nút + / −), Hướng nhà, Hướng ban công, Đường vào (m), Mặt tiền (m);
    **Thông tin liên hệ** (*): Tên liên hệ, Email, Số điện thoại, tự điền từ tài khoản; **Nội dung tiêu đề & mô tả** (*): Tiêu đề **30–99 ký tự**, Mô tả
    **30–3.000 ký tự**, nút "Tạo với AI" (tài khoản thử còn 100 lượt tới 07/01/2027).
  - Bấm Tiếp tục: trang ghi **"Đã lưu nháp"** và kiểm nội dung; tin thử có chữ "khảo sát form, không đăng" bị báo "Nội dung chứa thông tin không liên quan
    bất động sản đang giao dịch — Kiểm tra lỗi ở: Mô tả — Chỉnh sửa các từ ngữ được tô đậm…" và không sang bước 2. Sửa thành mô tả nhà bình thường thì qua.
    Đặt chữ bằng code (gán `value` + sự kiện `input`) thì trang không kiểm lại, phải gõ bằng bàn phím.
- **Bước 2 "Hình ảnh & video"** (*): tối thiểu 3 ảnh, tối đa 24 ảnh (ô ghi 0/25 tính cả video); PNG / JPG / GIF (ô chọn tệp nhận cả .heic), tối đa 15 MB, tối
  thiểu 100×100 px, mô tả ảnh tối đa 45 ký tự, ảnh đầu là "Ảnh đại diện"; 1 video MP4 / MOV, tối đa 300 MB, 15 giây – 3 phút; "Liên kết video" ngừng hỗ trợ.
- **Bước 3 "Cấu hình & thanh toán"**: chọn loại tin; với tin mẫu (Bán, Nhà riêng 50 m², 5 tỷ, Phường An Lạc): VIP Kim Cương 357.930 đ / ngày, VIP Vàng
  134.450, VIP Bạc 68.100, Tin Thường 4.500 đ / ngày (15 ngày), 3.380 (30 ngày, −25%), 3.150 (60 ngày, −30%); Ngày bắt đầu; Hẹn giờ đăng tin (chỉ tài khoản
  Pro + tin VIP); khuyến mãi "Miễn phí 1 tin thường 15 ngày cho Khách hàng mới" tự áp, Tổng tiền 0 đ. Em dừng ở đây, không bấm Tiếp tục (có thể đăng luôn
  vì 0 đ).
- Tin nháp nằm ở `/nguoi-ban/quan-ly-tin-nhap` (nút "Tin nháp" ở Quản lý tin chỉ hiện ở giao diện máy tính, giao diện điện thoại không có); mở lại trang
  đăng tin không tự nạp bản nháp. Xoá bằng nút trên từng tin, hộp xác nhận của trang ("Thao tác này không thể hoàn tác"). Tin nháp thử đã xoá.
- Phí (trang tra cứu giá `/nguoi-ban/tra-cuu-gia?pricingTypeId=1`): "Từ 21/08/2023, Batdongsan.com.vn áp dụng Chính sách Giá Linh Hoạt", giá tính theo
  nhu cầu, loại BĐS, tỉnh / quận / phường, dự án, giá bán; 4 loại tin Tin Thường, VIP Bạc (x8 lượt xem), VIP Vàng (x15), VIP Kim Cương (x30); 7 / 10 /
  15 / 30 / 60 ngày, giá gồm 8% VAT. Chưa tra số cụ thể.
- Trạng thái tin ở Quản lý tin: Hết hạn, Sắp hết hạn, Đang hiển thị, Chờ hiển thị, Chờ duyệt, Chờ thanh toán, Không duyệt, Đã hạ.

### 2.2 Nhà Tốt (`chotot.com/dang-tin`, mở từ nút Đăng tin của nhatot.com)
- Bắt buộc (có dấu *): Loại BĐS (Nhà ở, Căn hộ / Chung cư, Phòng trọ, Đất, Văn phòng / Mặt bằng kinh doanh); Tôi muốn (Bán / Cho thuê);
  Hình ảnh / Video (ít nhất 3 ảnh); Tiêu đề tin đăng; Giá bán (đồng); Mô tả (tối đa 1.500 ký tự); Bạn là (Cá nhân / Môi giới).
- Vị trí: Tên toà nhà / khu dân cư / dự án (chọn, có "Yêu cầu thêm dự án"); Địa chỉ (hộp chọn Tỉnh / thành phố → Quận, huyện, thị xã → Phường, xã, thị trấn
  → Tên đường → Số nhà, có ô "Hiển thị số nhà"); Mã căn, Tên phân khu / lô.
- Đặc điểm (với Nhà ở): Loại hình (Nhà mặt phố, mặt tiền / Nhà ngõ, hẻm / Nhà biệt thự / Nhà phố liền kề); Diện tích đất; Số phòng ngủ, Số phòng vệ sinh
  (1–10, nhiều hơn 10); Chiều ngang, Chiều dài; Tổng số tầng; Diện tích sử dụng; Hướng cửa chính (8 hướng); Giấy tờ pháp lý (Đã có sổ, Đang chờ sổ,
  Không có sổ, Sổ chung / công chứng vi bằng, Giấy tờ viết tay); Tình trạng nội thất (Nội thất cao cấp, Nội thất đầy đủ, Hoàn thiện cơ bản, Bàn giao thô);
  Đặc điểm (Hẻm xe hơi, Nhà nở hậu, Nhà tóp hậu, Nhà dính quy hoạch / lộ giới, Nhà chưa hoàn công, Nhà nát, Đất chưa chuyển thổ, Hiện trạng khác).
- Ảnh giấy tờ pháp lý tải riêng, có ô "Hiển thị trên tin đăng". Có ô Mã giới thiệu, nút Xem trước tin đăng.
- Chưa đọc được: độ dài tiêu đề, gói / số ngày / phí (hiện ở bước sau khi bấm Đăng tin), trang thành công. Loại hình các nhóm khác (Căn hộ, Đất…) chưa mở.

### 2.3 Cafeland (`id.cafeland.vn/tai-khoan/dang-tin`)
- Tài khoản hiện "Số dư ví 0 đ", vai trò "Chủ nhà". Form 6 bước: Nhu cầu → Vị trí → Thông tin nhà → Nội dung → Hình ảnh & Video → Loại tin đăng; có
  "AI hỗ trợ nhập liệu" (đang tạm ẩn) và nút "Lưu thay đổi".
- Nhu cầu: Nhà đất bán / Cho thuê; Nhà bán / Đất bán; loại (Bán nhà riêng, nhà phố dự án, biệt thự, căn hộ chung cư, căn hộ mini / dịch vụ, đất nền dự
  án, đất thổ cư, đất nông lâm nghiệp, nhà hàng - khách sạn, kho nhà xưởng); cho thuê có danh sách riêng.
- Vị trí (bắt buộc): Tỉnh / Thành phố (34 tỉnh mới) → Phường / Xã → Đường; Số nhà, Mô tả vị trí không bắt buộc; ghim vị trí trên bản đồ (OpenStreetMap),
  **kiểm tra vị trí trùng** với tin / tài sản đã có.
- Thông tin nhà: Tình trạng (Ở ngay / Cần sửa); Diện tích đất, xây dựng, sử dụng (số thập phân được); Chiều rộng, Chiều sâu; Đường / hẻm trước nhà (2m … >200m);
  Số tầng (1–50); Phòng ngủ; Phòng tắm / WC; Hướng nhà; Pháp lý (Sổ hồng, Giấy đỏ, Giấy tay, Giấy tờ hợp lệ, Đang hợp thức hoá, Chủ quyền tư nhân, Hợp
  đồng, Không xác định); Nội thất (Không / Cơ bản / Đầy đủ); nhiều ô riêng cho kho xưởng, văn phòng, phòng trọ, dự án (không bắt buộc).
- Giá bán (bắt buộc, đồng; có ô "Thương lượng" khi không nhập giá; tự quy đổi đơn giá).
- Nội dung: Tiêu đề (bắt buộc, tối đa 100 ký tự); Mô tả chi tiết (bắt buộc, tối đa 2.000 ký tự, khuyên không ghi SĐT); Người liên hệ, Số điện thoại
  (bắt buộc), Email; ký gửi cho cộng đồng môi giới (% hoa hồng tối đa 30%, tối đa 30 ngày).
- Ảnh: tối đa 16 ảnh BĐS (JPG / PNG, tối đa 10 MB / ảnh), gán nhóm (Mặt tiền, Đường / Hẻm, Phòng khách…); ảnh giấy tờ pháp lý riêng tối đa 4 ảnh (đã che).
- Gói: Tin Thường (miễn phí, 1 tuần), Tin Thường Ưu Tiên (từ 30.000 đ / tuần), Vip (từ 350.000 đ / tuần), Super Vip (từ 600.000 đ / tuần); Số tuần 1–4.
- Chưa xem: trang thành công, có duyệt tin không.

### 2.4 Alonhadat (`alonhadat.com.vn/dang-tin-nha-dat.html`)
- Đọc được cả khi chưa đăng nhập. Khi đã đăng nhập: SĐT liên hệ tự điền từ tài khoản, có ảnh mã an toàn.
- Bắt buộc: Tiêu đề (31–90 ký tự, không IN HOA, không SĐT, không ký tự đặc biệt); Nội dung (không SĐT); Tên liên hệ, Điện thoại (theo tài khoản); Loại tin
  (Cần bán 1, Cho thuê 2, Cần mua 3, Cần thuê 4); Loại BĐS (15 loại, mã 1–15); Tỉnh / Thành (34 tỉnh mới, tỉnh cũ là mục con "- …"); Quận / Huyện; Địa chỉ
  (số nhà + chọn Đường / Phố + Phường / Xã, không có trong danh sách thì gõ tay); Diện tích (số nguyên); Giá tiền (nghìn đồng, không dấu chấm / phẩy) + đơn
  vị (tổng diện tích / m2); Hình thức đăng; Cam kết thông tin đúng; Mã an toàn (chỉ số).
- Không bắt buộc: Dự án; Chiều ngang, Chiều dài; Hướng (8 hướng + Không xác định); Đường trước nhà; Pháp lý (Sổ đỏ / Sổ hồng, Giấy tờ hợp lệ, Giấy phép
  XD, Giấy phép KD); Số lầu; Số phòng ngủ; Nhà bếp / Phòng ăn / Sân thượng / Chỗ để xe hơi; Hình ảnh; hoa hồng môi giới (Có trả phí / Không mất phí).
- Gói: Tin thường (60 ngày, chờ duyệt 5 phút – vài tiếng); VIP ngày 10.000–80.000 đ / ngày (1–20 ngày); VIP tháng 250.000–2.000.000 đ / tháng; có dòng
  "Số dư tài khoản". Hết 2 tin miễn phí thì trang báo phải đăng VIP hoặc chờ qua ngày.
- Trang cảnh báo khoá tài khoản (có khi vĩnh viễn) nếu cố tình nhập sai số nhà, giá, dự án, hoặc ảnh không phải của tài sản.

### 2.5 Muaban (`muaban.net/dang-tin`)
- Lần đầu bấm Đăng tin thì hiện "Cập nhật thông tin: Để tiếp tục đăng tin tại muaban.net, bạn cần bổ sung các thông tin sau" (Số điện thoại, Họ và tên,
  ảnh đại diện). Anh điền xong thì vào được form. App phải nhận ra hộp này và báo khách tự bổ sung.
- Form "Đăng tin và mua dịch vụ", **bước 1: Nhập nội dung tin đăng**, nút Xem trước / Tiếp tục (bước sau là mua dịch vụ, chưa xem vì phải bấm Tiếp tục).
- Danh mục (*): Bất động sản → Mua bán (Nhà, Căn hộ, Đất) / Cho thuê / Sang nhượng / Dịch vụ. Các ô dưới đây đọc với Mua bán → Nhà.
- Địa điểm: Tỉnh / Thành (*, **63 tỉnh cũ**: TP.HCM, Hà Nội, Đà Nẵng… Bình Dương, Bà Rịa - Vũng Tàu, Thừa Thiên Huế…); Quận / Huyện (*, cũ: TP.HCM có
  Quận 1…12, "TP. Thủ Đức - Quận 2", "TP. Thủ Đức - Quận 9", "TP. Thủ Đức - Quận Thủ Đức", các huyện); Dự án; Phường / Xã (*, cũ: Quận 1 có Phường Bến Nghé,
  Bến Thành, Đa Kao…); Tên đường (ô gõ, có gợi ý tên đường theo quận); Số nhà (tối đa 50 ký tự); Số tầng; ô "Hiển thị số nhà trong tin đăng".
- Thông tin cơ bản: Kiểu bất động sản (*, với Nhà: Biệt thự, Nhà hẻm ngõ, Nhà mặt tiền); Diện tích sử dụng (*, m2); Diện tích đất (*, m2); Chiều ngang,
  Chiều dài; Giá (đồng) hoặc ô "Giá thỏa thuận"; Số phòng ngủ, Số phòng vệ sinh (nút + / −); Giấy tờ pháp lý (*: Sổ đỏ, Sổ hồng, Hợp đồng mua bán, Giấy tờ
  hợp lệ, Giấy tờ khác); Hướng cửa chính, Hướng ban công (8 hướng); Đường trước nhà (m); Tình trạng nội thất (Nội thất cao cấp, Đầy đủ nội thất, Hoàn thiện
  cơ bản, Nhà thô); Điểm nổi bật (chọn nhiều: Nở hậu, Mặt tiền, Hẻm xe hơi, Tiện kinh doanh, Tiện làm văn phòng, Nhà cấp 4 / nhà nát, Nhà liền kề, Giao nhà
  ngay).
- Nội dung: Tiêu đề (*, **tối đa 70 ký tự**); Mô tả (*, tối đa 2.000 ký tự, tiếng Việt có dấu); Hình ảnh (tối đa 30 ảnh, mỗi ảnh tối đa 6 MB); link Youtube
  (tối đa 256 ký tự).
- Liên hệ: Điện thoại (*), Người liên hệ (*), nhập cho từng tin.
- Phí (đọc ở trang "Bảng giá dịch vụ Đăng tin lẻ" trên wiki của Muaban, cập nhật 01/04/2026; bảng giá chi tiết là ảnh, chưa chép): 5 loại tin Nổi Bật, VIPS,
  VIP 1, VIP 2, Tin thường, từ 3.000 đ / ngày / tin; tin thường phải mua từ 15 ngày; **miễn phí 10 tin / tài khoản** (hiển thị như tin thường), mỗi mục 1 tin
  10 ngày, xác thực email thì cứ 30 ngày được miễn phí lại. Thanh toán bằng tài khoản trả trước MBpay, thẻ, chuyển khoản, ZaloPay, MoMo.
- Nhập thử (Phường Bến Nghé cũ, Nhà hẻm ngõ, 80 / 50 m², 5 tỷ, Sổ hồng, 3 ảnh thử): chọn phường cũ thì ô địa chỉ hiện **phường mới tương ứng** ("Phường
  Sài Gòn, TP.HCM"), còn trang tin vẫn ghi "Phường Bến Nghé, Quận 1, TP.HCM". Mã ô trong form: `city_id` 30 (TP.HCM), `district_id` 363 (Quận 1),
  `ward_id`, `property_subtype` 2522 (Nhà hẻm ngõ), `legal_id` 402 (Sổ hồng), `title` (70), `body` (2.000), `phone`.
- Bấm Tiếp tục: trang tạo luôn tin (địa chỉ thành `#classified_id=71426770`), sang **bước 2 "Chọn dịch vụ"**:
  - Combo tin lẻ 7 / 15 / 30 ngày: Combo Nổi Bật 2.490.000 đ, Combo VIP S 1.190.000 đ, Combo VIP 1 690.000 đ (giá 7 ngày).
  - Hoặc Dịch vụ đăng tin 7 / 10 / 15 / 30 ngày: Nổi bật 2.027.250 đ, VIP S 1.007.250, VIP 1 497.250, VIP 2 242.250, Tin thường 45.000 đ, **Tin miễn phí
    "Hiển thị 10 ngày tin thường" 0đ**.
  - Hiệu ứng (gán nhãn HOT / GẤP / GIÁ TỐT, tiêu đề đỏ, nền nổi bật) 196.350 đ mỗi loại; mã khuyến mãi.
  - Em dừng ở đây, không bấm Tiếp tục.
- Tin thử 71426770 nằm ở Quản lý tin → "Cần mua dịch vụ", "Chưa hiển thị" (nút Mua dịch vụ, Ẩn tin; menu chỉ có Sửa tin, Lịch sử dịch vụ). **Muaban
  không có nút xoá tin**: em đã bấm Ẩn tin, tin chuyển sang nhóm "Khác", trạng thái "Tin đã được ẩn" (chỉ còn nút Hiển thị tin). Quản lý tin có các
  nhóm Đang hiển thị, Cần mua dịch vụ, Tin lỗi, Khác.
- Chưa xem: có duyệt tin không, trang thành công.

### 2.6 Guland (`guland.vn/ky-gui`)
- Chế độ hiển thị: Đăng công khai / **Lưu riêng tư**. Danh mục Cần bán / Cho thuê.
- Vị trí: Toạ độ hoặc link Google Maps (không bắt buộc, có nút tự điền khu vực); Tỉnh / Thành phố (*, danh sách 63 tỉnh cũ); Quận / Huyện (cũ) - Phường / Xã
  (mới) (*); Phường / Xã (cũ); Dự án; Đường / Thông ra đường; Số nhà, ngõ / hẻm.
- Loại BĐS (*): Nhà riêng, Đất, Căn hộ chung cư, Kho nhà xưởng, Toà nhà - Building, Nhà trọ, Khách sạn, Mặt bằng kinh doanh; mỗi loại có Loại hình và ô tích
  đặc điểm riêng.
- Nhà riêng: Tổng diện tích đất (*), Diện tích thổ cư (*), Rộng mặt tiền (*), Chiều dài, Hướng đất, Hình dáng đất (Nở hậu đẹp / Vuông vắn / Tóp hậu nhẹ /
  Tóp hậu sâu / Méo…), Loại mặt thoáng; Diện tích xây dựng (*), Số tầng (*), Diện tích sàn, Số phòng ngủ, Số WC, Thang máy, Hồ bơi, Số tầng hầm, Nội thất,
  Hướng nhà, Thời gian đã xây (*), Loại công trình (*, 8 mức từ nhà đơn giản tới biệt thự cổ điển); Vị trí so với đường (*: Mặt đường chính / các mức hẻm
  theo độ rộng), Đường / hẻm rộng, Hiện trạng mặt đường, Cách đường chính.
- Pháp lý: Loại sổ (Sổ hồng, Không có sổ, Chờ lấy sổ, Sổ chung, Sổ hộ gia đình); Tình trạng sổ (Sổ sẵn, Đang cầm ngân hàng). Thông tin dòng tiền (nếu có).
- Giá: Tổng giá bán (*) hoặc Giá thuê theo tháng (*), Số tiền cọc, Giá hiển thị ở tin đăng.
- Ảnh thực tế + ảnh đường trước nhà (*, không đăng video); ảnh lưu riêng tư (sổ, xác nhận hoa hồng…).
- Tiêu đề (*, tối thiểu 30 ký tự, không chứa link); Mô tả (*); Chính chủ / Môi giới; hoa hồng môi giới (không bắt buộc).
- Gói: Tin thường miễn phí, không giới hạn số tin, 60 ngày; VIP 1★–5★ 6.000–30.000 đ / ngày (1–29 ngày); số dư tài khoản đăng tin 0. Nút gửi "Đăng bán ngay".
- Trang ghi có hỗ trợ "đăng tin hàng loạt" từ Excel / phần mềm / website khác qua Zalo hỗ trợ.

## 3. Dấu hiệu đã đăng nhập (đọc trên trang, chưa đọc cookie)

| Trang | Dấu hiệu |
|---|---|
| Batdongsan | Đầu trang không còn nút "Đăng nhập" |
| Nhà Tốt | Đầu trang không còn "Đăng nhập"; có "Tài khoản", "Quản lý tin" |
| Cafeland | Có nút "Tài khoản <tên>" và "Số dư ví" |
| Alonhadat | Có "Quản lý cá nhân"; trên form, ô Điện thoại tự điền |
| Muaban | Đầu trang có "Quản lý tin" và tên tài khoản (trước khi bổ sung họ tên thì ghi "Cá nhân"), không còn "Đăng nhập" |
| Guland | Có link "/tin-da-dang-<mã>/…" |

Dấu hiệu bằng cookie (đọc được cả trên cửa sổ chạy ngầm) chưa làm: phải đọc trong hồ sơ trình duyệt của tài khoản trên app.

## 4. Còn phải làm của đợt 0

- Muaban: các nhóm Căn hộ, Đất, Cho thuê chưa mở.
- Nhà Tốt: gói, số ngày, phí chỉ hiện sau khi bấm "Đăng tin" (tức là đăng thật), nên chưa xem; độ dài tiêu đề.
- Cả 6 trang: trang thành công và mã tin (chỉ thấy khi đăng thật; Guland thử được bằng "Lưu riêng tư").
- Gom 30–50 mẫu đầu vào thật (ảnh, tin nhắn, tệp) để chọn mô hình AI.

Tin thử đã dọn (08/12/2026, anh bảo "Xoá tin thử"): Batdongsan xoá 1 tin nháp; Cafeland xoá 2 bản nháp trống (trang hỏi xác nhận bằng `confirm()` của
trình duyệt, trình duyệt của app tự trả Huỷ nên em trả lời Có bằng code cho đúng hai bản nháp này); Muaban không xoá được, đã ẩn tin 71426770.
