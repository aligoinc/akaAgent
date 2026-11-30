# Trợ lý aka chủ động (phương án)

Yêu cầu (30/11/2026): "Biến trợ lý aka thành một trợ lý cá nhân chủ động. Nó sẽ nhắn thông báo cho người dùng trước những thứ họ
muốn có. Lên phương án. Chưa code."

**Tình trạng:** phương án, chưa code, chưa đổi gì trên production. Số liệu ở mục 1 đọc chỉ đọc trên akachat ngày 30/11/2026.
Các câu cần anh chốt ở mục 9.

Tài liệu nền: akaAgentWebApp `docs/AKA_ASSISTANT.md` (Trợ lý aka đã làm), [NOTIFICATION_ASSISTANT_INBOX_PLAN.md](NOTIFICATION_ASSISTANT_INBOX_PLAN.md)
(thông báo vào hộp Trợ lý aka, V624), [NOTIFICATION_DEFAULT_REPORTS_PLAN.md](NOTIFICATION_DEFAULT_REPORTS_PLAN.md) (Chào ngày mới).

## 1. Hiện trạng (đo 30/11/2026)

### 1.1. Trợ lý aka hôm nay chỉ trả lời khi được hỏi

- Khách gõ, lớp điều phối (Sonnet) trả lời hoặc giao việc cho Claude Code; lịch hẹn chạy theo giờ khách đặt. Không có chỗ nào
  trợ lý tự mở lời. Chưa có ghi nhớ về khách (câu 14 của phương án gốc chưa trả lời). Chưa có giờ yên lặng (cột `quiet_hours`
  có từ V457 nhưng không hàm nào đọc).
- 14 ngày: **21 người** gõ chuyện với trợ lý (85 lượt, 48 việc), 5 lịch hẹn của 5 người. 128 người từng mở hộp.
  Trong khi đó **842 người** có chiến dịch chạy trong 7 ngày.

### 1.2. Phần "chủ động" đang có là thông báo cố định, gửi cho mọi người

| Loại (7 ngày) | Số tin | Người nhận | Đã đọc |
| --- | --- | --- | --- |
| Chào ngày mới | 13.794 | 2.319 | 6,1% (275 người) |
| Chiến dịch đổi trạng thái | 2.192 | 230 | 26,3% |
| Gói sắp hết hạn | 803 | 444 | 51,2% |
| Tài khoản đổi trạng thái | 308 | 59 | 32,5% |
| Báo cáo 12:00 / 18:00 | 93 | 14 | 10,8% |
| Kết quả việc của Trợ lý aka | 48 | 11 | 79,2% |

- Chào ngày mới chiếm 81% số tin và gửi cho cả **1.486 người không có chiến dịch nào chạy trong 7 ngày** (cài đặt gieo
  `skipWhenIdle: false`). Tin có việc cụ thể (gói hết hạn, kết quả việc) được đọc gấp 8–13 lần.
- Hộp Trợ lý aka của 2.321 người có 17.114 mục thông báo trong 14 ngày, nên với phần lớn khách, Trợ lý aka đang là một hộp
  báo cáo không ai đọc.

### 1.3. Tin chưa tới được người cần đọc

| Kênh | Tình trạng |
| --- | --- |
| Đẩy tới iPhone | 6 máy / 5 người đã bật (52 người dùng iOS trong 7 ngày). 7 ngày gửi được 21 lượt đẩy |
| Web | 522 người + 29 người dùng PWA. Chỉ có thông báo nổi khi đang mở tab; chưa có đẩy khi đóng tab |
| Desktop | 402 người. **298 người đang chạy chiến dịch chỉ dùng Desktop** (7 ngày không mở Web / iOS). Desktop chưa có Trợ lý aka, chỉ có chuông và thông báo nổi cho 3 loại |
| Email | 7.496 lá / 7 ngày, phần lớn là Chào ngày mới |

### 1.4. Khách thật sự cần gì

Câu khách hỏi trong 30 ngày (502 câu của 124 người, gồm cả Hỏi đáp AI), phân theo từ khoá:

| Nhóm câu hỏi | Số câu | Số người |
| --- | --- | --- |
| Vì sao chiến dịch không chạy / bị dừng | 158 | 91 |
| Tạo chiến dịch, viết nội dung | 48 | 10 |
| Kết quả, số liệu | 43 | 20 |
| Giới hạn, bị khoá | 25 | 8 |
| Cách dùng | 12 | 6 |
| Đăng nhập tài khoản | 8 | 4 |

Việc đang kẹt mà không ai nhắc tiếp:

- 14 ngày có **545 chiến dịch bị hệ thống tạm dừng** (220 người). 416 cái vẫn dừng sau 24 giờ, 342 cái sau 3 ngày.
- **172 tài khoản** đang "chưa đăng nhập" hoặc checkpoint trong khi có **226 chiến dịch đã tới giờ** (116 người).

Điều khách muốn biết mà hệ thống đã có dữ liệu nhưng chưa báo:

- 7 ngày có **13.104 khách phản hồi** tin của chiến dịch (560 người dùng) và **4.942 lượt đồng ý kết bạn** (311 người dùng).
  Không có thông báo nào cho hai việc này.

### 1.5. Kết luận từ số đo

1. "Chủ động" không phải là gửi thêm tin. Hôm nay đã gửi khoảng 2.400 tin mỗi ngày và 94% tin sáng không được đọc.
2. Thứ khách muốn có nhất là biết sớm chiến dịch bị kẹt và cách gỡ (73% số người từng hỏi là hỏi câu này), rồi tới ai vừa
   phản hồi.
3. Phải mở kênh trước: đẩy iPhone mới 5 người, Desktop chưa có trợ lý.

## 2. Trợ lý chủ động nghĩa là gì

Một tin chủ động có đủ ba phần:

1. **Điều vừa xảy ra với chính khách đó**, kèm con số thật (không phải báo cáo chung).
2. **Việc trợ lý đã chuẩn bị**: lý do, cách xử lý, danh sách, bản nháp.
3. **Một hoặc hai nút để làm ngay**. Khách bấm thì việc được làm hoặc trợ lý làm tiếp trong hộp hội thoại.

Ví dụ (câu chữ chờ anh duyệt, mục 9):

> Chiến dịch "Chăm khách tháng 11" dừng lúc 09:12 vì tài khoản "Zalo Lan" bị Zalo tạm khoá nhắn tin người lạ tới 09:45 ngày mai.
> Còn 240 người chưa gửi. Tôi có thể chuyển 240 người này sang tài khoản "Zalo Hoa" (hôm nay còn 180 lượt).
> [Chuyển sang Zalo Hoa] [Để mai chạy tiếp]

> Từ sáng tới giờ có 14 khách trả lời tin của chiến dịch "Mời hội thảo". 9 người hỏi giá.
> [Xem 14 người] [Đưa vào nhóm "Khách đang quan tâm"]

Năm nguyên tắc:

1. **Ít mà trúng.** Mỗi người có trần số tin mỗi ngày. Tin không có việc để làm hoặc điều khách muốn biết thì không gửi.
2. **Trợ lý chuẩn bị, khách duyệt.** Ở các đợt đầu trợ lý không tự gửi tin cho khách của khách, không tự đổi chiến dịch.
3. **Phát hiện bằng luật trong DB, không dùng AI.** AI chỉ chạy khi khách bấm nút cần soạn (viết nội dung, tạo chiến dịch).
4. **Học từ phản ứng.** Đọc, bấm, bỏ qua, "đừng báo loại này" đều được đếm và đổi cách gửi cho riêng người đó.
5. **Dùng lại cái đang chạy.** Trung tâm thông báo, hộp Trợ lý aka, lịch hẹn. App không thêm nhịp đọc DB nào.

## 3. Thiết kế

Bốn khối, theo thứ tự một tin đi qua:

```
Tín hiệu (DB nhận ra việc)  →  Bộ chọn (có đáng gửi, gửi lúc nào)  →  Tin chủ động (hộp Trợ lý aka + kênh)  →  Hành động và phản hồi
```

### 3.1. Tín hiệu

Mỗi tín hiệu là một luật cố định đọc dữ liệu đã có. Danh sách đề xuất:

**Nhóm A. Việc đang kẹt, cần khách làm**

| Mã | Khi nào | Dữ liệu đã có | Nút |
| --- | --- | --- | --- |
| A1 Chiến dịch bị dừng | Hệ thống tạm dừng chiến dịch (ghi chú không trống). Nhắc lại đúng một lần nếu sau 24 giờ vẫn dừng | Trigger `capture_campaign` (V680), mã lỗi công khai và câu `customer_title` / `customer_help` của engine | Tiếp tục · Xem lý do · Chuyển tài khoản (khi có tài khoản cùng loại còn lượt) |
| A2 Tài khoản mất đăng nhập đang giữ chiến dịch | Tài khoản chưa đăng nhập / checkpoint và có chiến dịch tới giờ trong hôm nay | Trigger `capture_account`, mục `issues` của ảnh chụp Chào ngày mới | Đăng nhập lại (Zalo Server: quét QR ngay trong Web / iOS) |
| A3 Sắp hết data | Chiến dịch lặp hằng ngày còn data đủ dưới một ngày chạy, hoặc vừa hoàn thành vì hết data khi lịch còn ngày | `pendingInputs`, `expectedToday` trong ảnh chụp Chào ngày mới (V622) | Thêm data · Lấy từ Nhóm data |
| A4 Máy chưa mở | Chiến dịch chạy trên Desktop đã quá giờ 30 phút mà app Desktop chưa mở | `auto_staff_device_presence`, lịch chiến dịch | (không nút; gửi qua điện thoại / email) |
| A5 Chạm giới hạn sớm | 3 ngày liền chạm giới hạn ngày trước 12:00 | `auto_account_action_status` | Chia cho tài khoản khác · Dời giờ chạy |
| A6 Gói sắp hết hạn | Đã có (`package.expiring`), giữ nguyên | | Gia hạn |

**Nhóm B. Điều khách muốn biết**

| Mã | Khi nào | Dữ liệu đã có | Nút |
| --- | --- | --- | --- |
| B1 Khách phản hồi | Có khách trả lời tin chiến dịch. Gom theo đợt (đề xuất 11:30 và 17:00), không báo từng người | `auto_campaign_detail_zalo_engagement.responded_at` | Xem danh sách · Đưa vào Nhóm data |
| B2 Bạn mới | Có người đồng ý kết bạn trong ngày | `friended_at` cùng bảng | Tạo chiến dịch nhắn bạn mới |
| B3 Chiến dịch xong, kết quả khác thường | Chiến dịch hoàn thành và tỉ lệ thất bại gấp đôi mức thường của chính khách, hoặc là chiến dịch lớn nhất tuần | `auto_campaign_details`, báo cáo hiệu quả (V462) | Xem lý do thất bại · Gửi lại người chưa nhận |
| B4 Chào ngày mới bản riêng | Thay tin sáng hiện nay: chỉ gửi khi hôm nay có chiến dịch hoặc có việc nhóm A. Ba dòng: hôm nay chạy gì, cần anh/chị làm gì, hôm qua ra sao | Ảnh chụp `report.morning` | Các nút của việc nhóm A đang mở |
| B5 Tổng kết tuần | Thứ Hai, cho người có chiến dịch chạy trong tuần: 3 con số và tối đa 3 gợi ý | Gợi ý sẵn có của Báo cáo hiệu quả (`campaignEffectiveness.ts`) | Làm theo gợi ý (mở form đã điền) |

**Nhóm C. Theo yêu cầu và thói quen của từng người**

| Mã | Nội dung |
| --- | --- |
| C1 Theo dõi theo điều kiện | Khách nói "khi nào chiến dịch X xong thì báo tôi", "tài khoản nào bị khoá thì báo ngay". Lớp điều phối ghi một dòng "theo dõi" (điều kiện + đối tượng), khác lịch hẹn ở chỗ chạy theo sự kiện chứ không theo giờ |
| C2 Hỏi một lần lúc đầu | Lần đầu khách mở Trợ lý aka sau khi có tính năng: "Anh/chị muốn tôi báo trước những gì?" với các lựa chọn bấm nhanh. Câu trả lời thành cài đặt |
| C3 Ghi nhớ về khách | Tối đa 30 dòng mỗi người: ngành hàng, cách xưng hô, giờ làm việc, điều đã trả lời một lần (thành mặc định, không hỏi lại). Khách xem và xoá được trong Trợ lý aka. Đây là câu 14 còn treo của phương án gốc |
| C4 Thói quen | Khách tạo cùng loại chiến dịch vào cùng thứ 3 tuần liền: "Hôm nay thứ Hai, tạo lại chiến dịch như tuần trước chứ?" kèm nút nhân bản |

**Nhóm D. Làm hộ sau khi được cho phép (đợt sau cùng)**

Sau khi khách đã bấm cùng một nút vài lần, trợ lý hỏi "Lần sau tôi tự làm việc này nhé?". Chỉ áp dụng cho việc không gửi gì mới
ra ngoài: tự tiếp tục chiến dịch khi hết khoá tạm, tự nạp data từ Nhóm data đã chọn. Mỗi việc tự làm vẫn có một tin báo và
nút Hoàn tác.

### 3.2. Bộ chọn

Tín hiệu không đi thẳng tới khách. Một hàm DB quyết định cho từng người:

- **Trần:** tối đa 3 tin chủ động mỗi ngày mỗi người. Việc kẹt (A1, A2) được thêm tối đa 2 tin ngoài trần.
- **Không lặp:** một (tín hiệu, đối tượng) chỉ một tin trong 24 giờ; nhắc lại tối đa một lần.
- **Gom:** nhiều việc cùng lúc thành một tin "3 việc cần anh/chị làm". Mười chiến dịch cùng dừng vì một tài khoản là một tin.
- **Ưu tiên:** việc kẹt, rồi điều muốn biết, rồi gợi ý. Hết trần thì gợi ý bị bỏ, không dồn sang hôm sau.
- **Giờ yên lặng:** mặc định 21:00–07:00 theo múi giờ của khách (dùng cột `quiet_hours` đã có). Tin trong giờ này chờ tới 07:00
  và gộp vào tin sáng.
- **Việc đã tự hết thì không gửi:** trước khi gửi, kiểm lại điều kiện (chiến dịch đã chạy lại, tài khoản đã đăng nhập).
- **Học theo từng người, từng loại:** đếm đã gửi / đã đọc / đã bấm / bấm "đừng báo". Năm tin liền không đọc thì loại đó chỉ
  còn xuất hiện trong tin sáng. Bấm "Đừng báo loại này" thì tắt hẳn, bật lại ở Cài đặt.
- **Không gửi hai bản:** tin chủ động thay cho thông báo cũ cùng nội dung (A1 thay thông báo "chiến dịch tạm dừng" hiện nay,
  B4 thay Chào ngày mới), không gửi thêm bên cạnh.

### 3.3. Tin chủ động trong hộp Trợ lý aka

- Lưu như một thông báo sẵn sàng (`content_status = 'ready'`) của loại hiển thị mới `assistant.proactive`, theo đúng cách
  `assistant.result` đang làm. Trigger V624 chép nó thành mục trong hộp Trợ lý aka; chuông, trang Thông báo, đẩy iPhone, thông
  báo nổi Desktop nhận được ngay mà không phải sửa hàm fanout.
- Mục trong hộp có thêm: nút hành động (lấy từ danh sách cho phép cố định, không phải chữ tự do), hai nút nhỏ "Hữu ích" và
  "Đừng báo loại này", trạng thái "đã xử lý" khi việc đã xong.
- Ba kiểu nút:
  1. Mở đúng màn hình có sẵn với tham số (Thêm data, Đăng nhập lại, Xem danh sách).
  2. Gọi lệnh có sẵn sau một hộp xác nhận (Tiếp tục chiến dịch).
  3. Gửi một lượt vào lớp điều phối kèm ngữ cảnh của tin ("Tạo chiến dịch nhắn 23 bạn mới này"). Trợ lý làm tiếp trong hộp như
     khi khách tự gõ, tốn một lượt Sonnet.
- Lớp điều phối được đọc 5 tin chủ động gần nhất. Khách trả lời "ừ làm đi" hoặc "vì sao lại dừng" là trợ lý hiểu đang nói về
  tin nào (hôm nay ngữ cảnh chỉ có hội thoại và các việc).
- Câu chữ là mẫu cố định điền số, không gọi AI. Dãy từ 9 chữ số bị che như `assistant.result` vì tin hiện trên màn hình khoá.

### 3.4. Kênh

| Kênh | Việc cần làm | Đợt |
| --- | --- | --- |
| Hộp Trợ lý aka (Web, iOS) | Nút hành động và phản hồi trên mục thông báo | 1 |
| Desktop | Nhúng trang Trợ lý aka của Web (`?embed=desktop`, như Quy trình và Bot sự kiện đã làm) và cho loại mới vào thông báo nổi | 1 |
| Đẩy iPhone | Đã có. Thêm lời mời bật đúng lúc tin kẹt đầu tiên xuất hiện ("Bật thông báo để tôi báo ngay khi chiến dịch dừng") | 1 |
| Email | Chỉ cho việc kẹt quá 24 giờ chưa đọc ở kênh nào, và tổng kết tuần. Giữ trần 20 lá mỗi giờ, link hủy nhận đã có | 1 |
| Đẩy trên trình duyệt (Web Push) | Khoá VAPID, bảng đăng ký, kênh gửi mới. 551 người dùng Web / PWA | 2 |
| Zalo của chính khách | Nhắn Zalo cho khách từ Zalo OA của akaBiz. Tới được nhiều người nhất nhưng cần OA và tính phí theo tin | Hỏi anh (Q5) |

## 4. Dữ liệu và chỗ chạy

Tất cả là đối tượng mới, không đổi bảng nóng:

| Đối tượng | Việc |
| --- | --- |
| `private.auto_assistant_signals` | Hàng tín hiệu: người, mã, đối tượng, số liệu, điểm, trạng thái (chờ / đã gửi / đã bỏ / đã tự hết), thông báo đã sinh. Giữ 30 ngày |
| `private.auto_assistant_signal_prefs` | Mỗi (người, mã): bật / chỉ trong tin sáng / tắt, và bộ đếm gửi, đọc, bấm |
| `ai_assistant_memory` (đợt 3) | Ghi nhớ về khách, tối đa 30 dòng |
| `ai_assistant_watch` (đợt 3) | Theo dõi theo điều kiện do khách yêu cầu |
| Thiết lập `ai_assistant.proactive` | `{"mode":"off|shadow|admin_akabiz|orgs|all","signals":{...},"dailyCap":3,"quiet":"21:00-07:00"}`. `shadow` = chỉ ghi tín hiệu, không gửi |

Phát hiện:

- **Theo sự kiện** (A1, A2): hai trigger thông báo đã có ghi thêm một dòng tín hiệu. Không thêm trigger mới trên bảng nóng.
- **Theo nhịp** (A3–A5, B1–B5): một job pg_cron 5 phút, mỗi lượt có ngân sách thời gian như job phát lượt hẹn lịch, chỉ xét
  người có chiến dịch chạy trong 7 ngày (khoảng 840 người). Từng câu đọc phải có EXPLAIN trên production trước khi bật; B1 / B2
  cần kiểm chỉ mục theo `(staff_id, responded_at)` trên bảng tương tác 1,2 triệu dòng.
- **Gửi:** hàm bộ chọn chạy trong cùng job, chèn thông báo đã sẵn sàng. Lượt đẩy và email do bộ gửi trên Fly đang chạy lấy đi.

Chi phí:

- AI: phát hiện và soạn tin 0 lượt. Chỉ nút kiểu 3 tốn một lượt Sonnet, như khách tự gõ, tính vào hạn mức 300 lượt mỗi ngày.
- Số tin dự kiến sau đợt 0–2: Chào ngày mới còn khoảng 830 mỗi ngày (từ 1.970), cộng 500–700 tin chủ động. Tổng thấp hơn hôm nay.
- App: không thêm nhịp đọc. Hộp Trợ lý aka đã đọc mục mới theo số chưa đọc của chuông.

## 5. Các đợt

| Đợt | Nội dung | Repo | Kết quả khách thấy |
| --- | --- | --- | --- |
| 0. Dọn nền | Chào ngày mới chỉ gửi khi có việc (`skipWhenIdle`), thêm bảng đếm đọc theo loại để có mốc so sánh | DB (một thiết lập + gieo lại) | 1.486 người không hoạt động thôi nhận tin mỗi sáng |
| 1. Việc đang kẹt | A1–A4, bộ chọn (trần, không lặp, gom, giờ yên lặng, học), mục có nút trong hộp, Desktop nhúng Trợ lý aka, lời mời bật đẩy, email cho việc kẹt quá 24 giờ | akaAgent (migration, Desktop), akaAgentWebApp (API, Web, iOS) | Chiến dịch dừng là được báo kèm lý do và nút gỡ |
| 2. Điều muốn biết | B1–B5, A5, Web Push | như trên | Biết ai vừa phản hồi, tin sáng riêng, tổng kết tuần |
| 3. Theo từng người | C1–C4: theo dõi theo điều kiện, hỏi một lần, ghi nhớ, thói quen | như trên + prompt điều phối | "Báo tôi khi…" và trợ lý nhớ điều đã nói |
| 4. Làm hộ | Nhóm D | như trên | Trợ lý tự làm việc đã được cho phép, có Hoàn tác |

Mỗi tín hiệu đi qua ba bước trước khi tới mọi khách: `shadow` 3 ngày (chỉ ghi, đọc tay 50 mẫu xem có báo sai không), rồi
`admin_akabiz`, rồi `all`. Mỗi bước chờ anh yêu cầu.

Thứ tự đưa lên của đợt 1: migration (tối, phút lẻ) → deploy API / Web → `shadow` → Desktop và iOS theo bản phát hành kế →
bật dần.

## 6. Đo hiệu quả

| Số đo | Hôm nay | Mục tiêu sau đợt 1–2 |
| --- | --- | --- |
| Tỉ lệ đọc tin chủ động | 6% (tin sáng) | từ 40% |
| Chiến dịch bị dừng còn dừng sau 24 giờ | 76% (416 / 545) | dưới 40% |
| Câu "vì sao không chạy" mỗi 30 ngày | 158 câu / 91 người | giảm một nửa |
| Người gõ chuyện với trợ lý trong 14 ngày | 21 | từ 150 |
| Máy bật đẩy iPhone | 6 | từ 30 (trên 52 người dùng iOS) |
| Tỉ lệ bấm "Đừng báo loại này" | chưa có | dưới 5% mỗi loại; loại nào vượt thì sửa hoặc gỡ |

Một câu chỉ đọc xuất bảng này theo từng tín hiệu, chạy tay hằng tuần.

## 7. Rủi ro và cách chặn

| Rủi ro | Cách chặn |
| --- | --- |
| Làm phiền | Trần 3 tin, giờ yên lặng, gom, học theo từng người, nút tắt từng loại. Tắt cả tính năng bằng `mode: off`, không cần deploy |
| Báo sai | Chạy `shadow` và đọc tay trước khi bật. Kiểm lại điều kiện ngay trước khi gửi |
| Tải DB | Job có ngân sách thời gian, chỉ xét người đang hoạt động, EXPLAIN từng câu trên production, tín hiệu theo sự kiện dùng trigger đã có |
| Lộ thông tin trên màn hình khoá | Che dãy số như `assistant.result`; tên khách của khách không vào tiêu đề |
| Bản app cũ | Loại lạ tự rơi về nhãn "Thông báo" và vẫn mở được; nút hành động chỉ có ở bản mới |
| Nút làm sai việc | Nút lấy từ danh sách cố định, lệnh ghi đều qua hộp xác nhận và qua đúng API đang dùng (kiểm quyền, kiểm trạng thái) |
| Lẫn với Bot sự kiện / Quy trình tự động | Trợ lý chỉ nhắn cho người dùng akaAgent. Nhắn cho khách của khách vẫn là việc của chiến dịch, Bot sự kiện, Quy trình |

## 8. Ngoài phạm vi

- Chat Web (akaAgentChatWeb) chưa có Trợ lý aka; phương án này không thêm vào đó.
- Trợ lý tự gửi tin cho khách của khách mà không qua chiến dịch.
- Dùng AI để phát hiện tín hiệu hoặc viết từng tin chủ động.
- Android (chưa có app).

## 9. Câu cần anh chốt

| # | Câu hỏi | Đề xuất |
| --- | --- | --- |
| Q1 | Đợt 1 làm nhóm nào trước | Nhóm A (việc đang kẹt): đây là câu 73% người hỏi, và 416 chiến dịch đang dừng quá 24 giờ |
| Q2 | Chào ngày mới với người không có chiến dịch | Ngừng gửi hằng ngày. Người ngừng hoạt động nhận tối đa một tin mỗi tuần, hoặc không nhận gì |
| Q3 | Trần và giờ yên lặng | 3 tin mỗi ngày (việc kẹt thêm tối đa 2), yên lặng 21:00–07:00 |
| Q4 | Desktop | Nhúng Trợ lý aka của Web vào Desktop. 298 người đang chạy chiến dịch chỉ dùng Desktop |
| Q5 | Kênh ngoài app | Web Push ở đợt 2. Zalo OA: anh có muốn làm không, vì cần OA và tính phí theo tin |
| Q6 | Ghi nhớ về khách (câu 14 cũ) | Cho lưu tối đa 30 dòng mỗi người, khách xem và xoá được, làm ở đợt 3 |
| Q7 | Trợ lý tự làm hộ | Đợt 1–3 chỉ có nút, khách bấm mới làm. Tự làm để đợt 4 |
| Q8 | Khách phản hồi (B1) báo kiểu nào | Gom hai đợt mỗi ngày (11:30, 17:00), không báo từng người |
| Q9 | Câu chữ | Em soạn mẫu cho từng tín hiệu và vẽ bản thiết kế mục có nút, anh duyệt trước khi code |
