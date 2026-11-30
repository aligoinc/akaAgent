# Trợ lý aka thành trợ lý cá nhân chủ động (phương án)

Yêu cầu (30/11/2026): "Biến trợ lý aka thành 1 trợ lý cá nhân chủ động", rồi "Lên phương án. Chưa code".

**Tình trạng:** mới là phương án, chưa code, chưa đổi gì trên production. Số liệu ở mục 1 đọc chỉ đọc trên production
30/11/2026. Phần API / Web / iOS nằm ở akaAgentWebApp; phiên viết phương án này không đọc được repo đó (chỉ đọc hàm DB
và tài liệu ở repo này), nên các chỗ ghi "cần xác minh ở WebApp" phải kiểm lại trước khi code.

## 1. Hiện trạng (đo 30/11/2026)

**Trợ lý aka đang là gì.** Một hộp hội thoại mỗi nhân viên (`ai_message.assistant_staff_id`), ba loại mục:

- `turn`: khách gõ, lớp điều phối (`tro-ly-aka-dieu-phoi`) đáp ngay.
- `work`: điều phối soạn bản giao việc, người làm việc (`tro-ly-aka`, Claude Code, hạn 15 phút) đọc dữ liệu rồi trả lời.
  Gồm cả lượt chạy theo lịch hẹn (`ai_schedule`).
- `notice`: bản chép nguyên văn thông báo hệ thống (V624).

Điều phối chỉ biết: hội thoại đang mở, hội thoại trước, 8 việc gần nhất, lịch hẹn, hạn mức
(`private.aka_agent_ai_assistant_context`). Nó **không** thấy thông báo vừa gửi cho khách, không có ghi nhớ nào về khách,
và chỉ có 4 việc làm được: giao việc, hủy việc, tạo lịch hẹn, hỏi lại khách. Có trên Web và iOS. **Desktop chưa có.**

**Ai đang dùng.**

| Số đo (7 ngày, trừ khi ghi khác) | Giá trị |
| --- | --- |
| Nhân viên có hoạt động (Web / iOS / Desktop) | 910 (Web 522, PWA 29, iOS 52, Desktop 402) |
| Nhân viên nhận mục thông báo trong hộp | 2.320 |
| Nhân viên từng mở hộp Trợ lý aka (mọi thời gian) | 128 |
| Nhân viên trò chuyện với trợ lý | 10–11 (3–8 người mỗi ngày) |
| Mục thông báo trong hộp | 16.625, đã đọc trong hộp 657 (4%) |
| Lịch hẹn đang chạy | 4 |
| Máy nhận báo đẩy | 6 máy / 5 người |
| Email thông báo đã gửi | 7.496 (622 / 2.349 nhân viên có email) |

**Thông báo đang gửi gì.**

| Loại | Số mục | Người nhận | Đọc ở hộp | Đọc ở bất kỳ đâu |
| --- | --- | --- | --- | --- |
| Chào ngày mới | 13.787 | 2.318 | 227 (1,6%) | 841 (6%) |
| Chiến dịch đổi trạng thái | 1.642 | 228 | 323 (20%) | 576 (35%) |
| Gói sắp hết hạn | 803 | 444 | 19 | 411 (51%) |
| Tài khoản đổi trạng thái | 308 | 59 | 83 (27%) | 100 (32%) |
| Báo cáo định kỳ | 86 | 13 | 5 | 10 |

**Khách hỏi gì khi có hỏi** (50 câu gần nhất): vì sao chiến dịch chờ chạy / bị tạm dừng, mã lỗi này là gì, cách làm một
việc, giới hạn gửi mỗi ngày, soạn giúp mẫu tin, "mở chạy tiếp chiến dịch X", "Đúng, làm đi". Hai câu cho thấy chỗ hở
rõ nhất: "Bạn thông báo cho tôi cái gì ở đây" và "Thông báo về tài khoản Zalo đăng nhập ở trên": khách trả lời vào
thông báo mà trợ lý không biết thông báo đó.

**Việc đáng báo trước khi khách hỏi, đang có sẵn trong dữ liệu:**

| Tình huống | Quy mô lúc đo |
| --- | --- |
| Chiến dịch tới giờ mà chưa chạy quá 2 giờ | 1.918 chiến dịch / 598 nhân viên |
| Tài khoản mất đăng nhập trong khi còn chiến dịch chờ | 1.090 tài khoản / 635 nhân viên |
| Chiến dịch hệ thống tự tạm dừng (có ghi chú) trong 24 giờ | 129 chiến dịch / 86 nhân viên |
| Chiến dịch chạy xong trong 24 giờ | 554 chiến dịch / 184 nhân viên |
| Đang hoạt động nhưng 14 ngày không tạo chiến dịch | 190 nhân viên |
| Đang hoạt động, chưa từng tạo chiến dịch | 21 nhân viên |

**Kết luận từ số đo.** Trợ lý hôm nay bị động (chờ khách gõ), còn phần "chủ động" là bản chép thông báo mẫu, giống nhau
mỗi ngày cho mọi người, 83% là Chào ngày mới với 6% người đọc. Ba chỗ phải sửa theo thứ tự: nói đúng việc của riêng
từng người, kèm cách xử lý bấm được, và hiện ở nơi khách đang ngồi (Desktop 402 người chưa có trợ lý).

## 2. Mục tiêu

Trợ lý aka tự theo dõi tài khoản và chiến dịch của từng khách, tự nói trước khi khách hỏi, mỗi lần nói kèm lý do và
việc bấm được, nhớ khách là ai và muốn gì, và học từ việc khách có làm theo hay không.

Thước đo sau 4 tuần bật cho mọi khách: tỉ lệ gợi ý được khách bấm làm hoặc mở xem từ 25% (thông báo hôm nay 4–6%),
số nhân viên mở hộp mỗi tuần từ 128 lên 400, không quá 3 gợi ý mỗi người mỗi ngày.

## 3. Cách làm

### 3.1. Loại mục mới "gợi ý" (trợ lý tự mở lời)

Mục `suggestion` trong hộp, lưu ở `ai_message` như `notice`. Mỗi mục có: một câu kết luận, lý do kèm số liệu của chính
khách, 1–3 nút, và ba lựa chọn phản hồi: **Làm giúp**, **Để sau**, **Đừng nhắc loại này**.

Gợi ý sinh từ **bộ phát hiện** viết bằng SQL (không gọi AI), mỗi bộ ghi một dòng tín hiệu có khóa chống trùng theo
(nhân viên, loại, đối tượng). Một bước xếp hạng chọn tối đa 3 tín hiệu mỗi người mỗi ngày để hiện; phần còn lại gộp
vào bản tin sáng hôm sau hoặc hết hạn.

Bộ phát hiện đợt đầu (đều có sẵn dữ liệu, số đo ở mục 1):

| # | Tín hiệu | Trợ lý nói | Nút |
| --- | --- | --- | --- |
| 1 | Hệ thống tự tạm dừng chiến dịch | Lý do bằng chữ thường (lấy từ mã lỗi), khi nào chạy lại được | Tiếp tục, Xem chiến dịch |
| 2 | Tới giờ mà chưa chạy quá 2 giờ | Gộp theo nguyên nhân: app Desktop chưa mở, tài khoản chưa đăng nhập, hết lượt hôm nay | Mở đăng nhập, Dời lịch |
| 3 | Tài khoản mất đăng nhập, còn chiến dịch chờ | Tài khoản nào, bao nhiêu chiến dịch đang đứng | Đăng nhập lại |
| 4 | Chiến dịch chạy xong | Kết quả ba dòng, một bước kế hợp lý | Gửi lại người chưa nhận, Nhân bản |
| 5 | Sắp hết data, hết lượt, gói sắp hết hạn | Một lần theo mốc | Thêm data, Gia hạn |
| 6 | 14 ngày không tạo chiến dịch / chưa từng tạo | Một việc đầu tiên dựa trên dữ liệu khách đang có | Tạo bằng Agent |

Tín hiệu 1, 3, 5 trùng với thông báo đang có. Khi bật gợi ý cho một người thì mục `notice` cùng sự kiện không hiện nữa
(tín hiệu thay thế nó); chuông, email, báo đẩy giữ nguyên.

### 3.2. Bản tin sáng của riêng từng người, thay Chào ngày mới mẫu

- Chỉ gửi cho người có hoạt động trong 14 ngày. Người vắng lâu hơn nhận một bản mỗi tuần trong 4 tuần rồi dừng.
- Nội dung: việc xảy ra từ lần cuối khách mở app, hôm nay sẽ chạy gì, tối đa 3 việc nên làm kèm nút.
- Không có gì đáng nói thì không gửi (bỏ câu "Chưa có kết quả hôm nay").
- Đợt đầu dựng bằng khuôn + số liệu, không gọi AI. Viết bằng AI để sau khi đã đo chi phí (khoảng 900 lượt mỗi ngày).

### 3.3. Ghi nhớ về khách

Bảng ghi nhớ mỗi nhân viên, hai nguồn:

- Khách nói ra: ngành nghề, sản phẩm đang bán, mục tiêu, cách xưng hô, giờ muốn nhận tin, "đừng nhắc tôi việc X".
  Điều phối có thêm việc "ghi nhớ" / "quên".
- Hệ thống tự tính: kênh đang dùng, loại chiến dịch hay chạy, khung giờ hay chạy, nơi chạy (Desktop / Server).

Khách xem, sửa, xóa được ở mục "Trợ lý nhớ gì về tôi". Ghi nhớ và 5 thông báo / gợi ý gần nhất được đưa vào ngữ cảnh
của điều phối, nên khách trả lời vào một thông báo thì trợ lý hiểu đang nói về cái gì.

### 3.4. Làm giúp, theo ba mức

| Mức | Trợ lý làm gì | Áp dụng |
| --- | --- | --- |
| 1 | Chỉ báo | Việc không có nút an toàn |
| 2 | Đề xuất, khách bấm một lần là làm | Mặc định cho mọi nút ở 3.1 |
| 3 | Tự làm theo quy tắc khách đã cho phép ("lần sau cứ tự tiếp tục") | Chỉ việc hoàn tác được và không gửi tin tới người mới |

Nút gọi đúng các lệnh Web / Desktop đang dùng (tiếp tục, tạm dừng, nhân bản, thêm data, mở Agent tạo chiến dịch điền
sẵn). Trợ lý không tự gửi tin tới tệp người nhận mới, không tự mua / gia hạn, không tự xóa.

### 3.5. Hiện ở nơi khách đang ngồi

- **Desktop:** thêm Trợ lý aka bằng cách nhúng trang Web `/assistant?embed=desktop`, như trang Tự động hóa đang làm
  (`journeyWebService`). Số chưa xem trên menu, gợi ý mới hiện thành thông báo nổi (đã có `NotificationToast`). Nút
  "Mở đăng nhập" gọi tab Trình duyệt của tài khoản.
- **Web:** thẻ "Việc hôm nay" ở đầu trang chiến dịch, số chưa xem trên menu.
- **iOS, email:** dùng đường thông báo đang có.
- **Zalo của khách:** chưa làm ở phương án này (xem câu 4 mục 6).

### 3.6. Học từ phản hồi và chống làm phiền

- Trần 3 gợi ý mỗi người mỗi ngày, không gửi 22:00–07:00, cùng một đối tượng không nhắc lại trong 24 giờ.
- Loại bị "Để sau" hoặc bỏ qua 3 lần liền thì giãn ra mỗi tuần một lần; "Đừng nhắc loại này" thì tắt hẳn cho người đó.
- Ghi lại mỗi gợi ý kết thúc thế nào (đã làm, mở xem, để sau, bỏ qua, tắt) để đo theo loại và chỉnh thứ tự ưu tiên.

## 4. Kỹ thuật (tóm tắt)

- **DB:** bảng tín hiệu, bảng ghi nhớ, bảng tùy chọn (giờ yên lặng, loại đã tắt, quy tắc tự làm); cột `signal_id` trên
  `ai_message`; `item` / `stream` / `sync` / `read` nhận loại `suggestion` và chỉ trả khi app báo vẽ được
  (`includeSuggestions`, như `includeNotices`). Điều phối thêm ngữ cảnh `signals`, `notices`, `memory` và các việc
  `remember`, `forget`, `suggestion_action`.
- **Chạy bộ phát hiện:** loại theo sự kiện gắn vào chỗ ghi thông báo đang có; loại theo trạng thái (tới giờ chưa chạy,
  vắng 14 ngày) quét mỗi giờ trong nhịp 30 giây của API trên Fly, có ngân sách thời gian mỗi lượt. Không thêm job pg_cron.
- **Công tắc:** `ai_assistant.proactive` (`off` / `shadow` / `admin_akabiz` / `orgs` / `all`, trần mỗi ngày, giờ yên
  lặng, bật tắt từng bộ phát hiện). `shadow` = ghi tín hiệu mà không hiện cho ai.
- **Bản app cũ:** không gửi `includeSuggestions` nên thấy như hôm nay.
- **Cần xác minh ở WebApp trước khi code:** lời dặn của điều phối nằm ở đâu (dòng `ai_project` 10 để trống `rules`),
  nơi dựng ngữ cảnh gửi model, đường `?embed=desktop` cho trang `/assistant`.

## 5. Các đợt

| Đợt | Nội dung | Repo | Khách thấy gì |
| --- | --- | --- | --- |
| 0 | Bộ phát hiện 1–6 chạy `shadow` một tuần; đối chiếu tay 50 tín hiệu mỗi loại; Chào ngày mới chỉ gửi người hoạt động 14 ngày | DB | Bớt thông báo, chưa có gì mới |
| 1 | Mục gợi ý + nút (tín hiệu 1–5), ngữ cảnh thông báo cho điều phối, thẻ "Việc hôm nay" trên Web. Bật admin akaBiz, rồi 10 tổ chức, rồi mọi khách | DB, WebApp | Trợ lý tự báo việc kèm nút |
| 2 | Trợ lý aka trên Desktop (nhúng) + thông báo nổi + nút mở đăng nhập | akaAgent, WebApp | Desktop có trợ lý |
| 3 | Ghi nhớ, bản tin sáng cá nhân, học từ phản hồi, tín hiệu 6 | DB, WebApp | Trợ lý nhớ khách, bản tin riêng |
| 4 | Tự làm theo quy tắc khách cho phép; tín hiệu cơ hội (sinh nhật bạn bè, khách đã phản hồi chưa chăm, tỉ lệ gửi tụt) | DB, WebApp, akaAgent | Trợ lý làm thay một số việc |

Mỗi đợt: kiểm trên PostgreSQL cục bộ với thân hàm production, phát lại 7 ngày tín hiệu thật, rồi mới apply buổi tối.

## 6. Anh cần chốt

1. **Thứ tự.** Đề xuất làm đợt 0 và 1 trước (báo việc kèm nút), ghi nhớ và bản tin riêng ở đợt 3. Cách khác: làm ghi
   nhớ trước để trợ lý "cá nhân" hơn ngay, nhưng khi đó nó vẫn chưa tự mở lời.
2. **Chào ngày mới.** Đề xuất ngừng gửi cho người vắng quá 14 ngày ngay ở đợt 0. Ước khoảng 1.400 / 2.318 người đang
   nhận (suy từ 910 người hoạt động trong 7 ngày; số theo mốc 14 ngày chưa đo).
3. **Mức tự làm.** Đề xuất mặc định mức 2 (khách bấm mới làm); mức 3 chỉ mở ở đợt 4 và chỉ cho tiếp tục / dời lịch.
4. **Nhắn qua Zalo của khách.** Khách ngồi trên Zalo nhiều hơn trong app, nhưng cần quyết dùng nick nào của akaBiz để
   nhắn và khách đồng ý thế nào. Đề xuất chưa làm, xét lại sau đợt 2 khi đã có số đo.
5. **Desktop.** Đề xuất nhúng trang Web (nhanh, một nguồn giao diện) thay vì viết lại hộp trợ lý trong Desktop.

## 7. Không làm trong phương án này

Thay model của điều phối, thêm kênh Web Push, sửa bộ Hỏi đáp chiến dịch (`hoi-dap-chien-dich`), aka Chatbot trên Zalo
(nhóm 15, đang tắt), trợ lý tự tạo và chạy chiến dịch mới không qua xác nhận.
