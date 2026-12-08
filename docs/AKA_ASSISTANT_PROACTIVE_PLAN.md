# Trợ lý aka chủ động (phương án)

Yêu cầu (30/11/2026): "Biến trợ lý aka thành một trợ lý cá nhân chủ động. Nó sẽ nhắn thông báo cho người dùng trước những thứ họ
muốn có. Lên phương án. Chưa code."

**Tình trạng (30/11/2026 tối, anh: "Thực thi"):** đợt 1 "việc đang kẹt" đã code trên nhánh `claude/proactive-personal-assistant-rzh774` ở akaAgent (DB [V697](../migrations/migration_v697_aka_assistant_proactive.sql) + Desktop) và akaAgentWebApp (API, Web, iOS; `docs/AKA_ASSISTANT_PROACTIVE.md`). **Đã merge 01/12/2026 (akaAgent #863 + #864, WebApp #358); V697 đã apply akachat 07:20:11 VN 01/12 (sổ `20261201002011`, [biên nhận](../migrations/snapshots/assistant-proactive-v697/apply-receipt.json)), **`ai_assistant.proactive` = `{"mode":"all"}` từ 08:04:43 VN 01/12 theo yêu cầu ("bật luôn đi vì đây là tính năng cơ bản"), bỏ bước `shadow` / `admin_akabiz`; lượt gửi đầu 08:07 VN (5 tin A4)**; chưa deploy API/Web, chưa phát hành.** Câu mục 9 lấy theo đề xuất. Viết là V696, đổi sang V697 vì nhánh `claude/laughing-darwin-r02f51` đã đẩy V696 trước. Thiết lập `ai_assistant.proactive` V697 đặt `{"mode":"off"}`. Thứ tự: apply V697 (tối) → deploy API/Web → `shadow` vài ngày → phát hành iOS → `admin_akabiz` → `all`; Desktop theo bản kế. Chưa làm: lời mời cài app trên Web và trong email Chào ngày mới, nhúng Trợ lý aka trên Desktop (đợt 2). Số liệu ở mục 1 đọc chỉ đọc trên akachat ngày 30/11/2026. **Kiểm thử 01/12/2026** (anh: "Kiểm thử"; sửa trong V697, chưa apply): phát lại production 7 ngày (chỉ đọc) cho thấy A1–A3 đi qua thông báo cũ chỉ bắt được với người đã bật loại đó (105 / 832 người chạy chiến dịch có đăng ký thông báo tài khoản; 131 người bật "hoàn thành"; A1 823 / 832) ⇒ thêm trigger trên `auto_campaigns` / `auto_accounts` (chỉ khi trạng thái đổi). A2 chỉ báo tài khoản đang giữ chiến dịch (6 ngày: 84 người, 118 người-ngày, mỗi người-ngày thường 1 tài khoản). A1: 409 người-ngày / 7 ngày, gom 60 giây ra trung vị 2 tin / ngày, 54 người-ngày quá 5 tin (phần quá trần chỉ vào hộp, có người tới 39 tin trong hộp một ngày). A3 hiếm (6 / 2.597 lần hoàn thành trong 7 ngày: hầu hết là lịch ngày không ngày kết thúc hoặc lịch tuần làm mới data). A4 lúc 06:43 VN 01/12: 3 người / 20 chiến dịch, câu dò 84 ms. Sửa thêm: tin A4 có nút; nhắc lại gộp theo tin gốc và tính vào trần ngày. Bài kiểm ở `scripts/assistant-proactive/` (CLAUDE.md).
Các câu cần anh chốt ở mục 9.

**Bản vá ngoài kho 06/12/2026 (đã áp akachat):** tin mới A1 / A2 kèm email ngay và loại tin A6 "Email nhận thông báo đang lỗi"
(viết ở akaAgentWebApp, merge `dev_1` qua aligoinc/akaAgentWebApp#381) đổi `tick`, `item`, control RPC và hai ràng buộc của V697 /
V701. Bản chép, bản chụp hàm production sau khi áp, biên nhận và thứ tự gỡ ở
[migrations/snapshots/assistant-proactive-email-20261206](../migrations/snapshots/assistant-proactive-email-20261206/README.md);
sửa các hàm này về sau thì dựng từ bản chụp đó, không từ thân V697 / V701.

**Anh chốt 30/11/2026 (sau bản đầu):**

1. **Không làm Zalo OA.**
2. **Người không có chiến dịch vẫn nhận Chào ngày mới.** Bỏ ý ngừng gửi ở bản đầu; thay bằng làm tin sáng của nhóm này có ích hơn
   (mục 3.1, B4).
3. **Trợ lý aka ưu tiên tối ưu cho iOS.** Thiết kế, thứ tự làm và kiểm thử lấy iPhone làm chuẩn (mục 3.5); Web dùng chung phần
   lõi, Desktop làm sau.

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
   Tin sáng vẫn gửi cho mọi người (anh chốt), nên việc cần làm là đổi nội dung để nó đáng đọc.
2. Thứ khách muốn có nhất là biết sớm chiến dịch bị kẹt và cách gỡ (73% số người từng hỏi là hỏi câu này), rồi tới ai vừa
   phản hồi.
3. Phải mở kênh trước: đẩy iPhone mới 5 người, Desktop chưa có trợ lý.
4. Người dùng iPhone là nhóm đọc nhiều nhất (mục 1.6), nên làm iOS trước là đúng chỗ, nhưng nhóm này mới có 52 người.

### 1.6. iPhone hôm nay

- 7 ngày có **52 người** dùng app iOS (30 ngày: 61). 45 người trong đó có chiến dịch đang chạy, 32 người dùng cả Desktop,
  28 người dùng cả Web. Tức iPhone là máy khách cầm theo trong lúc chiến dịch chạy ở máy tính hoặc máy chủ.
- **29 / 52 người (56%) đã đọc Chào ngày mới** trong 7 ngày, so với 6% tính trên mọi người nhận. 7 người gõ chuyện với trợ lý.
- Chỉ **6 máy của 5 người** nhận thông báo đẩy. App chỉ xin quyền khi khách bấm lời mời trong Trợ lý aka hoặc tự bật ở Cài đặt.
- Nhiều máy còn chạy bản cũ (build 14–20, trước khi có Trợ lý aka đầy đủ); bản mới nhất là 1.1.0 (26).
- Thông báo đẩy hôm nay chỉ có tiêu đề, thân, tiếng, số trên biểu tượng, gom theo `thread-id`. Chưa có nút trên thông báo,
  chưa phân mức ưu tiên (tin sáng và việc gấp rung như nhau). Mục thông báo trong hộp Trợ lý aka chỉ có một nút "Xem chi tiết".
- App là Expo (React Native), chưa có phần gốc nào ngoài app chính: chưa có widget, chưa có Live Activity.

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
| B4 Chào ngày mới bản riêng | Vẫn gửi cho mọi người mỗi sáng (anh chốt). Nội dung theo tình trạng của từng người, xem bảng dưới | Ảnh chụp `report.morning`, tín hiệu nhóm A và B đang mở | Theo từng dạng |
| B5 Tổng kết tuần | Thứ Hai, cho người có chiến dịch chạy trong tuần: 3 con số và tối đa 3 gợi ý | Gợi ý sẵn có của Báo cáo hiệu quả (`campaignEffectiveness.ts`) | Làm theo gợi ý (mở form đã điền) |

Ba dạng Chào ngày mới (B4). Mỗi sáng mỗi người vẫn đúng một tin:

| Người nhận | Nội dung | Nút |
| --- | --- | --- |
| Hôm nay có chiến dịch | Ba dòng: hôm nay chạy gì, cần anh/chị làm gì trước giờ chạy, hôm qua ra sao | Các nút của việc nhóm A đang mở |
| Không có chiến dịch nhưng có điều đáng biết | Điều đó lên đầu: hôm qua có N khách phản hồi, N bạn mới chưa nhắn, gói còn N ngày | Xem danh sách · Tạo chiến dịch nhắn bạn mới · Gia hạn |
| Không có chiến dịch, không có gì mới | Lời chào và đúng một gợi ý việc nên làm hôm nay: chạy lại chiến dịch gần nhất, hoặc video hướng dẫn tạo chiến dịch đầu tiên cho người chưa tạo lần nào | Chạy lại chiến dịch "…" · Xem hướng dẫn |

Gợi ý của dạng thứ ba xoay vòng, không lặp một câu quá 2 ngày liền. Trên iPhone tin sáng gửi ở mức "lặng" (mục 3.5).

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

- **Trần:** tối đa 3 tin chủ động mỗi ngày mỗi người, không tính Chào ngày mới. Việc kẹt (A1, A2) được thêm tối đa 2 tin
  ngoài trần.
- **Không lặp:** một (tín hiệu, đối tượng) chỉ một tin trong 24 giờ; nhắc lại tối đa một lần.
- **Gom:** nhiều việc cùng lúc thành một tin "3 việc cần anh/chị làm". Mười chiến dịch cùng dừng vì một tài khoản là một tin.
- **Ưu tiên:** việc kẹt, rồi điều muốn biết, rồi gợi ý. Hết trần thì gợi ý bị bỏ, không dồn sang hôm sau.
- **Giờ yên lặng:** mặc định 21:00–07:00 theo múi giờ của khách (dùng cột `quiet_hours` đã có). Tin trong giờ này chờ tới 07:00
  và gộp vào tin sáng.
- **Việc đã tự hết thì không gửi:** trước khi gửi, kiểm lại điều kiện (chiến dịch đã chạy lại, tài khoản đã đăng nhập).
- **Học theo từng người, từng loại:** đếm đã gửi / đã đọc / đã bấm / bấm "đừng báo". Năm tin liền không đọc thì loại đó chỉ
  còn xuất hiện trong tin sáng. Bấm "Đừng báo loại này" thì tắt hẳn, bật lại ở Cài đặt.
- **Không gửi hai bản:** tin chủ động thay cho thông báo cũ cùng nội dung (A1 thay thông báo "chiến dịch tạm dừng" hiện nay,
  B4 thay nội dung Chào ngày mới), không gửi thêm bên cạnh.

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
| iPhone: hộp Trợ lý aka và thông báo đẩy | Kênh chính, làm trước và làm kỹ nhất (mục 3.5) | 1 |
| Web: hộp Trợ lý aka | Dùng chung hợp đồng và phần lõi với iOS nên có nút hành động cùng đợt; phần trau chuốt làm sau iOS | 1 |
| Email | Việc kẹt quá 24 giờ chưa đọc ở kênh nào, và tổng kết tuần. Chào ngày mới qua email giữ như hiện nay. Giữ trần 20 lá mỗi giờ, link hủy nhận đã có | 1 |
| Desktop | Đợt 1 chỉ cho loại mới vào chuông và thông báo nổi, kèm lời mời cài app iPhone. Nhúng trang Trợ lý aka của Web (`?embed=desktop`) ở đợt 2 | 1, 2 |
| Đẩy trên trình duyệt (Web Push) | Khoá VAPID, bảng đăng ký, kênh gửi mới. 551 người dùng Web / PWA | 3 |
| Zalo OA | **Không làm** (anh chốt 30/11) | |

### 3.5. iOS trước

Mọi màn hình và câu chữ thiết kế cho iPhone trước, rồi mới chuyển sang Web. Mỗi đợt ứng với một bản App Store.

**a. Thêm máy nhận thông báo (hôm nay 6 máy / 52 người)**

| Việc | Chi tiết |
| --- | --- |
| Quyền "giao lặng" của iOS | iOS cho app nhận thông báo vào Trung tâm thông báo mà không hiện hộp hỏi quyền (provisional); ở thông báo đầu tiên iPhone tự hỏi khách "Giữ" hay "Tắt". App xin quyền này ngay sau khi đăng nhập và đăng ký máy. App đã nhận biết trạng thái này (`pushModel.ts`), chỉ chưa xin. Cần anh chốt (Q5) |
| Mời nâng lên "báo có tiếng" đúng lúc | Khi tin việc kẹt đầu tiên xuất hiện: "Bật thông báo để tôi báo ngay khi chiến dịch dừng". Giữ luật mời lại sau 7 ngày |
| Nhắc cập nhật app | Máy chạy bản chưa có tính năng thấy một thẻ nhắc cập nhật trong Trợ lý aka (API biết bản app của máy) |
| Kéo người dùng Desktop / Web cài app | 842 người có chiến dịch chạy nhưng mới 52 người có app. Thẻ "Cài app để Trợ lý aka báo ngay trên điện thoại" kèm mã QR ở Desktop và Web, và một dòng trong email Chào ngày mới |

**b. Thông báo đẩy làm đúng kiểu iOS**

| Việc | Chi tiết |
| --- | --- |
| Ba mức ưu tiên | Việc kẹt (A1, A2, A4) gửi mức "khẩn theo giờ" (time-sensitive): hiện cả khi máy đang ở chế độ Tập trung. Điều muốn biết (B1–B3) gửi mức thường. Chào ngày mới, tổng kết tuần, gợi ý gửi mức "lặng": vào Trung tâm thông báo, không rung, không sáng màn hình. Bộ gửi APNs của trung tâm thông báo hiện chưa gửi mức nào; quyền time-sensitive đã có cờ build (`IOS_TIME_SENSITIVE_NOTIFICATIONS`, Chat đang dùng) |
| Nút ngay trên thông báo | Nhấn giữ thông báo ra nút của tin đó: "Tiếp tục chiến dịch", "Xem 14 người", "Để mai". Bản đầu: nút mở app tới đúng hộp xác nhận. Làm xong việc mà không mở app thì phải thử trên máy thật với Expo trước khi hứa |
| Gom nhóm | `thread-id` theo nhóm việc ("Việc cần làm", "Khách phản hồi", "Tin sáng") để màn hình khoá xếp gọn; tin mới của cùng đối tượng thay tin cũ (`apns-collapse-id` đã có) |
| Câu chữ cho màn hình khoá | Tiêu đề tối đa 40 ký tự và nêu việc; thân tối đa hai dòng, có số; không có tên hay số điện thoại khách của khách |
| Số trên biểu tượng app | Đếm việc cần làm còn mở cộng tin chưa đọc; việc tự hết thì số tự giảm ở lần đẩy kế |

**c. Màn Trợ lý aka trên iPhone**

| Việc | Chi tiết |
| --- | --- |
| Thẻ "Cần anh/chị làm" ghim trên đầu | Các việc nhóm A còn mở nằm ở một dải ghim, không trôi theo tin. Xong việc thì thẻ tự biến mất. Tab giữa có chấm đỏ khi dải này còn việc |
| Mục có nút | Nút cao 44pt, tối đa hai nút mỗi mục; lệnh ghi mở bảng xác nhận trượt từ dưới lên, có rung nhẹ khi xong; bấm xong mục chuyển "đã xử lý" |
| Phản hồi nhanh | Vuốt mục sang trái: "Đừng báo loại này"; nhấn giữ: "Hữu ích" |
| Gợi ý theo tình trạng | Hộp rỗng và hàng gợi ý trên ô nhập lấy theo việc đang có của khách ("Vì sao chiến dịch … dừng?", "Ai vừa trả lời tin?") thay cho bảy câu cố định hiện nay |
| Mở đúng chỗ | Bấm thông báo mở thẳng mục đó (`/aka?item=`, đã có); nút "Đăng nhập lại" mở màn quét QR Zalo Server ngay trong app |
| iPad | Dùng bố cục theo bề rộng đã có, không làm màn riêng |

**d. Ngoài app (đợt sau, cần thử kỹ thuật trước)**

| Việc | Ghi chú |
| --- | --- |
| Widget màn hình chính và màn hình khoá | "Hôm nay: 5 chiến dịch · 2 việc cần làm · 14 khách phản hồi". Cần thêm phần gốc WidgetKit vào dự án Expo (chưa có phần gốc nào); phải dựng thử bằng EAS trước khi nhận |
| Live Activity cho chiến dịch đang chạy | Tiến độ trên màn hình khoá và Dynamic Island. Cùng điều kiện với widget, thêm một kiểu đẩy riêng của APNs |

**e. Điều phải nhớ khi làm iOS trước**

- Mỗi bản phải qua Apple duyệt (1–3 ngày). Vì vậy phần DB và API đưa lên trước ở chế độ chỉ ghi (`shadow`), bản iOS ra thì bật.
- Bản iOS cũ không vẽ được nút: API chỉ trả nút khi máy báo bản đủ mới (như `AI_ASSISTANT_NOTICE_MIN_IOS_VERSION` đang làm);
  bản cũ thấy tin như thông báo thường.
- Kiểm thử đẩy phải làm trên iPhone thật (trình giả lập không nhận đủ mức ưu tiên và nút).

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
- Số tin dự kiến sau đợt 2: Chào ngày mới giữ khoảng 1.970 mỗi ngày (vẫn gửi cho mọi người), cộng 500–700 tin chủ động, trừ
  khoảng 300 thông báo chiến dịch / tài khoản được thay bằng tin chủ động. Tổng khoảng 2.700–2.900 mỗi ngày.
- App: không thêm nhịp đọc. Hộp Trợ lý aka đã đọc mục mới theo số chưa đọc của chuông.

## 5. Các đợt

| Đợt | Nội dung | Repo | Kết quả khách thấy |
| --- | --- | --- | --- |
| 0. Mốc đo | Bảng đếm gửi / đọc / bấm theo loại tin và theo kênh, để có mốc so sánh. Không đổi gì với khách | DB | (không) |
| 1. Việc đang kẹt, iOS trước | DB: A1–A4, bộ chọn, loại tin mới. iOS (mục 3.5 a, b, c): mục có nút, dải ghim, ba mức ưu tiên, nút trên thông báo, quyền giao lặng và lời mời đúng lúc, gợi ý theo tình trạng. Web: mục có nút. Desktop: thông báo nổi và lời mời cài app. Email cho việc kẹt quá 24 giờ | akaAgent (migration, Desktop), akaAgentWebApp (API, iOS, Web) | Chiến dịch dừng là iPhone báo ngay, kèm lý do và nút gỡ |
| 2. Điều muốn biết | B1–B5 (Chào ngày mới ba dạng), A5; Desktop nhúng Trợ lý aka | như trên | Biết ai vừa phản hồi, tin sáng riêng từng người, tổng kết tuần |
| 3. Theo từng người | C1–C4: theo dõi theo điều kiện, hỏi một lần, ghi nhớ, thói quen; Web Push | như trên + prompt điều phối | "Báo tôi khi…" và trợ lý nhớ điều đã nói |
| 4. Làm hộ và ngoài app | Nhóm D; widget và Live Activity nếu bản dựng thử đạt | như trên | Trợ lý tự làm việc đã được cho phép; xem tình hình không cần mở app |

Mỗi tín hiệu đi qua ba bước trước khi tới mọi khách: `shadow` 3 ngày (chỉ ghi, đọc tay 50 mẫu xem có báo sai không), rồi
`admin_akabiz`, rồi `all`. Mỗi bước chờ anh yêu cầu.

Thứ tự đưa lên của đợt 1: migration (tối, phút lẻ) → deploy API / Web → `shadow` → gửi bản iOS cho Apple duyệt → bản iOS ra
thì bật `admin_akabiz`, thử trên iPhone thật → `all`. Desktop theo bản phát hành kế.

## 6. Đo hiệu quả

| Số đo | Hôm nay | Mục tiêu sau đợt 1–2 |
| --- | --- | --- |
| Tỉ lệ đọc tin chủ động | 6% (tin sáng) | từ 40% |
| Chiến dịch bị dừng còn dừng sau 24 giờ | 76% (416 / 545) | dưới 40% |
| Câu "vì sao không chạy" mỗi 30 ngày | 158 câu / 91 người | giảm một nửa |
| Người gõ chuyện với trợ lý trong 14 ngày | 21 | từ 150 |
| Máy iPhone nhận thông báo | 6 / 52 người | từ 45 nếu dùng quyền giao lặng; từ 30 nếu chỉ mời |
| Người dùng app iOS trong 7 ngày | 52 | từ 150 (kéo từ 842 người đang chạy chiến dịch) |
| Tỉ lệ đọc Chào ngày mới | 6% mọi người; 56% trên iPhone | từ 20% mọi người |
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
- Zalo OA (anh chốt không làm).

## 9. Câu cần anh chốt

| # | Câu hỏi | Đề xuất |
| --- | --- | --- |
| Q1 | Đợt 1 làm nhóm nào trước | Nhóm A (việc đang kẹt): đây là câu 73% người hỏi, và 416 chiến dịch đang dừng quá 24 giờ |
| Q2 | Chào ngày mới với người không có chiến dịch | **Đã chốt 30/11: vẫn gửi.** Còn hỏi: nội dung ba dạng ở mục 3.1 có đúng ý anh không |
| Q3 | Trần và giờ yên lặng | 3 tin mỗi ngày (việc kẹt thêm tối đa 2), yên lặng 21:00–07:00 |
| Q4 | Desktop | iOS trước (anh chốt). Desktop đợt 1 chỉ có thông báo nổi và lời mời cài app; nhúng Trợ lý aka ở đợt 2. 298 người đang chạy chiến dịch chỉ dùng Desktop |
| Q5 | Quyền "giao lặng" trên iPhone | Xin ngay sau khi đăng nhập, không hiện hộp hỏi; iPhone tự hỏi khách Giữ / Tắt ở thông báo đầu tiên. Không dùng thì chỉ còn cách mời, số máy sẽ tăng chậm. Zalo OA: **đã chốt không làm** |
| Q6 | Ghi nhớ về khách (câu 14 cũ) | Cho lưu tối đa 30 dòng mỗi người, khách xem và xoá được, làm ở đợt 3 |
| Q7 | Trợ lý tự làm hộ | Đợt 1–3 chỉ có nút, khách bấm mới làm. Tự làm để đợt 4 |
| Q8 | Khách phản hồi (B1) báo kiểu nào | Gom hai đợt mỗi ngày (11:30, 17:00), không báo từng người |
| Q9 | Câu chữ và thiết kế | Em soạn mẫu cho từng tín hiệu và vẽ bản thiết kế iPhone (thông báo trên màn hình khoá, dải ghim, mục có nút, ba dạng tin sáng), anh duyệt trước khi code |
| Q10 | Kéo người dùng cài app iPhone | Thẻ mời kèm mã QR ở Desktop và Web, một dòng trong email Chào ngày mới |
| Q11 | Widget và Live Activity | Dựng thử ở đợt 4; chỉ nhận làm khi bản dựng thử bằng EAS đạt |
