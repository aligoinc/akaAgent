# Phương án bản 2: lỗi video, tải ảnh quá 60 giây, biến Tên / Họ / Tên đệm, báo lỗi file Excel

Ngày 04/12/2026. Anh chốt bốn hướng sau khi đọc [bản đánh giá đầu](ZALO_VIDEO_UID_GROUP_NAME_PLAN.md):
(1) xử lý lỗi video, (2) xử lý gửi ảnh lỗi quá 60 giây, (3) thêm cá nhân hoá theo Tên, Họ, Tên đệm bằng một hàm tách tên riêng,
(4) báo lỗi rõ kèm hướng dẫn khi file Excel có data sai định dạng.

**Chưa code, chưa đổi gì trên production.** Số liệu đọc chỉ đọc trên production (akachat) ngày 04/12. Mã nguồn đọc ở akaAgent `dev_3`,
akaAgentWebApp `dev_1`, akaAgentChatApi `dev` `fba3f1e` (lần này đã đọc được phần Fly).

| Hướng | Việc chính | Nơi sửa | Migration |
|---|---|---|---|
| 1. Video | Treo lúc tải lên Zalo thì gửi lại thay vì đóng người nhận; hạn chờ theo dung lượng; form báo trước trường hợp không gửi được. Đợt sau: tải video lên Zalo một lần (phải thử thật) | Desktop, App Server, ChatApi (`zalo_runtime`) | Không (đợt 1) |
| 2. Ảnh quá 60 giây | Tải mỗi tệp từ kho một lần rồi giữ trên máy; thử lại 3 lần; bỏ hạn cứng 60 giây | Desktop, App Server; Fly chỉ thêm thử lại | Không |
| 3. Tên / Họ / Tên đệm | Ba biến mới + một hàm tách tên dùng chung; chặn bản app cũ chạy chiến dịch có biến mới | Lõi engine, Desktop, App Server, ChatApi, Web, iOS | Một hàm DB (ngoài giờ làm việc) |
| 4. File Excel | Mỗi lý do loại dòng có câu riêng + cách sửa; cảnh báo ở mức cả file; file mẫu trên Desktop | WebApp `campaign-core` trước, rồi Desktop | Không |

Hướng 1 và 2 dùng chung một phần code (đường tải và gửi tệp), nên làm cùng một đợt.

---

## 1. Lỗi video

**04/12/2026: anh yêu cầu lên phương án lại riêng cho mục này ở một phiên khác ("Phương án xử lý lỗi gửi video Zalo", nền akaAgent `dev_3` + akaAgentWebApp `dev_1`, tài liệu dự kiến `docs/ZALO_VIDEO_SEND_PLAN.md`). Phần dưới đây chỉ còn là điểm xuất phát.**

### 1.1 Vì sao video hỏng nhiều hơn ảnh

Số đo ở [bản đầu, mục 1.1](ZALO_VIDEO_UID_GROUP_NAME_PLAN.md): 1,8% lượt gửi có video bị đóng "không rõ đã tới" (tin chữ 0,05%, album ảnh 0,6%).
Đường đi của một video, cho **từng người nhận**:

1. Tải video từ kho về máy (12–24 MB, hạn 60 giây, một lần thử).
2. Tải video lên Zalo (`asyncfile/upload`), rồi chờ Zalo báo "tải xong" qua kết nối nghe sự kiện. Thư viện zca-js không đặt hạn cho bước chờ này.
3. Gọi lệnh gửi.

Hỏng ở bước 1 là chuyện của hướng 2. Hỏng ở bước 2 là phần riêng của video: 54 / 67 lượt "không rõ" trong 3 ngày là "Gửi media quá thời gian chờ".
Lúc hết hạn, lớp bọc gửi tệp ([campaignMediaExecution.ts:153](../src/main/services/campaignMediaExecution.ts)) trả `campaign_media_timeout`, engine đóng người nhận và không gửi lại.
Nhưng lệnh gửi (bước 3) chỉ được gọi sau khi mọi tệp tải lên xong. Lớp bọc đã ghi lại việc này (`zaloRequestStarted`) mà chưa dùng cho trường hợp hết hạn.

Đọc thêm lần này:

- Fly có cùng lớp bọc (bản chép ở ChatApi `packages/zalo-zca-adapter/src/campaignMediaExecution.ts`), cùng chỗ hở.
- Gửi dạng chia sẻ cũng tải tệp lên Zalo cho từng người nhận (chỉ phần chữ là chia sẻ một lần), nên không giúp được video.
- zca-js có sẵn lệnh `sendVideo` gửi video theo địa chỉ (không tải lên, không chờ sự kiện). Chưa nơi nào trong app dùng.

### 1.2 Đợt 1: phần chắc chắn làm được

| Bước | Việc | Chi tiết |
|---|---|---|
| V1 | Hết hạn mà chưa có lệnh gửi nào bắt đầu thì báo "chưa gửi" | Trong `CampaignMediaExecution.run`: hết hạn và `zaloRequestStarted` còn sai thì gắn dấu "chưa gửi" (dấu `CAMPAIGN_MEDIA_UPLOAD_NOT_SENT` có sẵn). Cổng Desktop và worker Fly đã đọc dấu này và xếp NET01: người nhận về hàng đợi, 4 lần liền mới dừng chiến dịch. Tin có chữ gửi trước tệp (chữ + tệp không làm chú thích được) vẫn giữ "không rõ" như hôm nay |
| V2 | Hạn chờ theo dung lượng | Hôm nay cố định 180 giây cho video, 90 giây cho ảnh. Đề xuất: 180 giây + 8 giây mỗi MB, trần 10 phút. Hạn của cả bước gửi trong engine ([desktopEngineRunner.ts:35](../src/main/engineAdapters/desktopEngineRunner.ts)) tăng theo |
| V3 | Thử lại một lần ngay tại chỗ khi treo ở bước tải lên | Vì chưa gửi gì nên thử lại không gây trùng. Vẫn treo thì mới trả người nhận về hàng đợi |
| V4 | Form báo trước | Tài khoản Zalo trình duyệt không gửi được video (8 / 8 lượt hỏng); video không phải `.mp4` đi như tệp thường. Báo ngay khi chọn tệp, ở form thường, form Agent và Web |
| V5 | Ghi thêm vào tín hiệu lỗi: đang ở bước nào (tải về, tải lên, đã gọi gửi), dung lượng, số giây | Để lần đo sau biết chính xác hỏng ở đâu; hôm nay phải suy từ câu lỗi |

Câu khách thấy khi V1 xảy ra (cần anh duyệt): "Zalo chưa nhận xong tệp tải lên, chưa gửi gì cho người này. Hệ thống sẽ gửi lại."

Kiểm thử: bài kiểm có sẵn `node scripts/campaign-media-timeout-smoke-test.cjs` thêm ca "treo ở tải lên, chưa có lệnh gửi" (phải ra "chưa gửi")
và ca "đã gọi lệnh gửi rồi mới treo" (phải giữ "không rõ"); `campaign-engine-desktop-smoke.cjs`; bộ kịch bản engine với lỗi tệp. ChatApi: `npm run verify`.

### 1.3 Đợt 2: tải video lên Zalo một lần cho mỗi tài khoản

Lợi lớn nhất (bỏ bước 2 cho mọi người nhận sau người đầu tiên), nhưng **chưa có bằng chứng là Zalo cho phép**. Phải thử thật trên tài khoản thử trước khi thiết kế:

| Cách thử | Làm gì | Cần biết |
|---|---|---|
| a | Tải lên một lần cho người A, rồi gọi lệnh gửi cho người B bằng mã tệp và địa chỉ Zalo đã cấp | B có nhận được video không; địa chỉ dùng được bao lâu (1 giờ, 1 ngày, 7 ngày) |
| b | `sendVideo` với địa chỉ Zalo đã cấp ở lần tải lên đầu | Như trên; người lạ có nhận được không |
| c | `sendVideo` với địa chỉ trên kho của mình | Zalo có nhận địa chỉ ngoài không. Cách này cần ảnh bìa và thời lượng, tức phải tạo ảnh bìa lúc khách tải video lên thư viện |

Cần anh cho hai tài khoản Zalo thử (một gửi, một nhận) và đồng ý gửi tin thật giữa hai tài khoản đó. Có kết quả em mới viết thiết kế đợt 2.

### 1.4 Đo sau khi làm

Tỉ lệ "không rõ đã tới" của tin có video (hôm nay 1,79%), số lượt "Gửi media quá thời gian chờ" mỗi ngày, và số lượt được gửi lại thành công sau khi về hàng đợi.

---

## 2. Gửi ảnh lỗi quá 60 giây

### 2.1 Số đo mới (72 giờ tới sáng 04/12, engine v2)

Lỗi "không tải được tệp từ kho" (mã `err_engine_media_unreachable`), chia theo nơi chạy:

| Nơi chạy | Quá 60 giây | Không kết nối được | Kho trả lỗi 500 | Ghi chú |
|---|---|---|---|---|
| VPS (App Server) | 237 lượt / 133 tài khoản / 88 tổ chức | 127 | 0 | 316 / 367 lượt dồn vào 09:40–12:20 sáng 02/12 |
| Desktop | 58 lượt / 2 tài khoản | 9 | 1 | 57 lượt là một tài khoản của một khách |
| Fly | 0 | 1 | 14 | Không có lượt quá giờ nào |

Ba điều rút ra:

1. **Sáng 02/12 trên VPS chỉ việc truyền tệp bị nghẽn.** Cùng khung giờ đó: tra số điện thoại bình thường (44 lỗi mạng / 12.685 lượt), nhưng nhắn tin người lạ có 311 lượt không tải được ảnh từ kho, 983 lượt "Gửi media quá thời gian chờ", 497 lượt lỗi mạng lúc tải lên. Ngày 03/12 cùng giờ: 32 / 68 / 45. Em chưa tìm ra vì sao buổi sáng đó nghẽn. Điều chắc chắn: VPS đang tải lại mọi tệp cho mọi người nhận của hơn 1.300 tài khoản, nên lượng truyền tệp lớn hơn cần thiết nhiều lần.
2. **Khách trên Desktop bị 6% dù mỗi tin chỉ một ảnh.** Bốn chiến dịch nhắn nhóm của tài khoản này dùng nội dung nâng cao, mỗi mục một ảnh PNG 2,2–3,3 MB lấy từ mẫu nội dung (chỉ có trên kho). 2 ngày: 941 lượt gửi được, 59 lượt quá 60 giây. Từ máy đo, tải một ảnh 2,2 MB mất 1 giây, nên chậm là ở đường truyền của máy khách tới kho, không phải ảnh quá nặng. Bốn chiến dịch có 54 ảnh khác nhau mà 2 ngày đã tải khoảng 1.000 lượt.
3. **Kho thỉnh thoảng trả lỗi 500** (14 lượt trên Fly, 1 trên Desktop). Tải lại là được, nhưng hôm nay không có lần thử thứ hai.

Kho không trả thông tin bộ nhớ đệm (không có `cache-control`, không qua bộ nhớ đệm của Cloudflare) vì đang dùng địa chỉ `r2.dev`.

### 2.2 Nguyên nhân trong code

- Desktop và App Server: `downloadCampaignMediaUrl` ([campaignMediaSource.ts:72](../src/main/services/campaignMediaSource.ts)) tải lại tệp cho **từng người nhận**, một lần thử, hạn 60 giây tính cả lúc đang tải dở, đọc cả tệp vào bộ nhớ rồi mới ghi ra đĩa, xong lượt thì xoá.
- Fly: `downloadCampaignMediaAttachments` (ChatApi `packages/zalo-zca-adapter/src/index.ts:1194`) cũng một lần thử, hạn 60 giây. Có giữ tệp trong bộ nhớ nhưng chỉ theo từng người nhận (hoặc một lô chia sẻ), 5 phút.
- Khi vẫn lỗi: từ V687 (30/11) lỗi tải tệp do mạng không dừng chiến dịch ngay; người nhận về hàng đợi, tài khoản nghỉ 5 phút, 4 lần liền mới dừng. Phần này giữ nguyên.

### 2.3 Phương án

| Bước | Việc | Chi tiết |
|---|---|---|
| A1 | Kho tệp trên máy: mỗi tệp trên kho chỉ tải một lần | Xem 2.4 |
| A2 | Thử lại tối đa 3 lần (chờ 2 giây, rồi 6 giây) | Cho lỗi không kết nối được, đứt giữa chừng, quá giờ, kho trả 429 / 5xx. Kho trả 403 / 404 thì không thử lại (tệp không còn), giữ mã CFG01 như hôm nay |
| A3 | Bỏ hạn cứng 60 giây | Thay bằng: 20 giây để kết nối; đang tải mà 30 giây không nhận thêm byte nào thì cắt; trần tổng 60 giây + 1 giây mỗi 100 KB. Ghi thẳng ra đĩa, không giữ cả tệp trong bộ nhớ |
| A4 | Tải sẵn tệp khi chiến dịch bắt đầu lượt | Lỗi tải lộ ra trước khi nhận người nhận đầu tiên, không tốn lượt của ai. Vẫn tải được trong lúc gửi nếu tệp chưa có |
| A5 | Fly: thêm thử lại (A2) | Fly không có lượt quá giờ nào trong 72 giờ, nên kho tệp theo tệp trên Fly để sau |
| A6 | "Gửi media quá thời gian chờ (90 giây)" của ảnh | Chính là V1 ở hướng 1: hết hạn khi chưa gọi lệnh gửi thì gửi lại thay vì đóng người nhận. Sáng 02/12 có 983 người nhận bị đóng kiểu này |
| A7 | Kho: gắn tên miền riêng (anh làm) | Cloudflare ghi `r2.dev` bị giới hạn tốc độ, chỉ dùng lúc phát triển. Có tên miền riêng mới bật được bộ nhớ đệm. Tệp cũ vẫn mang địa chỉ `r2.dev`, nên giữ `r2.dev` mở |
| A8 | (Tuỳ anh) Nén ảnh lớn lúc khách tải lên thư viện | Ảnh PNG 2–3 MB thành JPEG vài trăm KB: nhẹ cả lúc tải về lẫn lúc tải lên Zalo. Đổi tệp của khách (mất nền trong suốt), nên chỉ làm nếu anh đồng ý |

### 2.4 Thiết kế kho tệp trên máy (A1)

- **Khoá**: địa chỉ tệp trên kho. Tên tệp trên kho đã duy nhất (có mốc thời gian + chuỗi ngẫu nhiên), tệp không bị ghi đè, nên cùng địa chỉ là cùng nội dung.
- **Nơi lưu**: `userData/local-data/campaign-media-cache/` (App Server: thư mục dữ liệu của nó). Ghi vào tệp tạm rồi đổi tên, để lượt khác không đọc phải tệp dở.
- **Gộp lượt tải trùng**: nhiều tài khoản cùng cần một tệp thì chỉ một lượt tải, các lượt khác chờ kết quả. Trên VPS đây là phần giảm tải chính.
- **Kiểm trước khi nhận**: số byte khớp `content-length`; ảnh phải đọc được kích thước (Fly đã kiểm như vậy). Sai thì xoá và tải lại.
- **Dọn**: tệp không dùng quá 7 ngày, hoặc khi kho vượt 2 GB thì xoá tệp lâu không dùng nhất. Cùng cách với kho ảnh lỗi engine đã có.
- **Không đổi**: tệp còn trên máy khách (`localPath`) vẫn dùng thẳng như hôm nay; tệp trong kho trên máy không bị xoá sau mỗi lượt gửi (hôm nay `cleanupCampaignMediaTempFiles` xoá tệp tạm sau mỗi người nhận).
- **Dùng chung**: mọi nơi đang gọi `resolveCampaignMediaSource` được hưởng, gồm chiến dịch Zalo (engine và bộ cũ), chiến dịch Facebook tạo từ Web (ảnh chỉ có trên kho), bot từ khoá.

Ước lượng với khách ở 2.1: khoảng 1.000 lượt tải trong 2 ngày còn 54 lượt (mỗi ảnh một lần).

### 2.5 Kiểm thử

- Bài kiểm mới với máy chủ tệp giả trên máy: chậm, đứt giữa chừng, trả 500 rồi 200, trả thiếu byte, hai tài khoản cùng tải một tệp, đầy kho, tệp bị xoá tay.
- Bài có sẵn: `campaign-media-timeout-smoke-test.cjs`, `engine-v2-media-network-v687-smoke.cjs`, `campaign-engine-desktop-smoke.cjs`, bộ lập lịch App Server (`engine-v2-server-runtime-scheduler-smoke.cjs`).
- Đo sau khi phát hành: số lượt `err_engine_media_unreachable` mỗi ngày theo nơi chạy (bảng 2.1), số chiến dịch bị dừng vì tệp.

---

## 3. Cá nhân hoá theo Tên, Họ, Tên đệm

**04/12/2026: anh yêu cầu lên phương án lại riêng cho mục này ở một phiên khác ("Phương án biến Tên, Họ, Tên đệm trong nội dung tin", tài liệu dự kiến `docs/NAME_PERSONALIZATION_PLAN.md`). Phần dưới đây chỉ còn là điểm xuất phát.**

### 3.1 Ba biến mới

| Nút trên form | Biến (đề xuất) | Ví dụ với "Nguyễn Văn An" |
|---|---|---|
| Tên | `#{FIRST_NAME}` | An |
| Họ | `#{LAST_NAME}` | Nguyễn |
| Tên đệm | `#{MIDDLE_NAME}` | Văn |

Em hiểu ý anh là ba biến riêng. Nếu anh muốn hai biến ("Tên" và "Họ và tên đệm") thì khách vẫn viết được bằng `#{LAST_NAME} #{MIDDLE_NAME}`.
Các biến đang có (`#{FULL_NAME}`, `#{ORIGINAL_NAME}`, `#{INPUT_FULLNAME}`, `#{SEX{…}}`) giữ nguyên.

**Tên lấy từ đâu** (đề xuất, cần anh chốt):

- Chiến dịch theo SĐT: tên trong file khách tải lên; file không có tên thì tên Zalo gốc.
- Chiến dịch theo UID (bạn bè, thành viên nhóm…): tên Zalo gốc; không có thì tên hiển thị. Không lấy tên gợi nhớ trước, vì tên gợi nhớ là ghi chú của người gửi (ví dụ "A Tân Hà Nội bạn chú Huy").

**Dùng ở đâu** (đợt 1): nội dung tin nhắn Zalo và lời mời kết bạn. Không dùng cho: gửi dạng chia sẻ (không điền biến nào), nhắn nhóm (không có người nhận cụ thể), Facebook, mẫu tên gợi nhớ. SMS và email (chỉ có tên trong file) làm ở đợt sau cùng hàm tách này.

### 3.2 Hàm tách tên

Một hàm dùng chung `splitPersonName(tên)` trả về Họ, Tên đệm, Tên. Em đã viết bản thử (không vào repo) và chạy trên 9.000 tên Zalo thật + 5.000 tên trong file khách tải lên, chỉ để thống kê.

Các bước của hàm:

1. **Làm sạch**: bỏ biểu tượng cảm xúc, phần trong ngoặc, phần sau dấu `-` hoặc `|` có khoảng trắng hai bên, dấu câu; gộp khoảng trắng; tên viết toàn chữ hoa hoặc toàn chữ thường thì viết hoa chữ đầu mỗi từ.
2. **Bỏ xưng hô đứng đầu**: Ông, Bà, Cô, Chú, Bác, Mr, Ms, A, C, E, KH. Không bỏ "Anh", "Chị", "Em" vì cũng là tên riêng (bản thử đầu bỏ "Anh" làm sai tên "Anh Đào").
3. **Không tách** khi tên: có chữ số; có chữ không phải La-tinh; có dấu `?` (file hỏng mã hoá); có từ của tên cửa hàng / công ty (Shop, Spa, BĐS, Công ty, TNHH…); dài hơn 5 từ; có từ chỉ một chữ cái (trừ "Y", "Ý").
4. **Họ đứng đầu** ("Nguyễn Văn An"): từ đầu thuộc danh sách khoảng 100 họ Việt. Họ = từ đầu (hai từ với họ kép: Tôn Thất, Tôn Nữ, Âu Dương), Tên = từ cuối, Tên đệm = phần giữa.
5. **Họ đứng cuối** ("Lan Nguyễn"): chỉ nhận khi tên có tối đa 3 từ và từ cuối là một trong 16 họ phổ biến không dùng làm tên riêng (Nguyễn, Trần, Lê, Phạm, Huỳnh, Phan, Vũ, Võ, Đặng, Bùi, Đỗ, Ngô, Trương, Đinh, Đoàn, Trịnh). "Cuong Van Nguyen" ra Tên = Cuong.
6. **So có dấu khi tên có dấu**: "Hương Nguyên" không bị nhận nhầm thành họ Nguyễn. Tên không dấu ("Nguyen Van An") thì so không dấu.
7. **Một từ** ("Lan"): Tên = từ đó.
8. **Còn lại** ("Minh Anh", "Bé Na"): không thấy họ, Tên = cả tên đã làm sạch.

Kết quả bản thử:

| Nhóm | Tên Zalo (9.000) | Tên trong file (5.000) | Tên / Họ / Tên đệm ra gì |
|---|---|---|---|
| Họ đứng đầu | 38,9% | 43,1% | Đủ ba phần |
| Họ đứng cuối | 10,0% | 6,9% | Đủ ba phần (Tên đệm thường trống) |
| Một từ | 16,6% | 1,7% | Tên = từ đó; Họ, Tên đệm trống |
| Không thấy họ | 30,6% | 15,4% | Tên = cả tên; Họ, Tên đệm trống |
| Tên cửa hàng, công ty | 2,1% | 10,5% | Như trên |
| File hỏng mã hoá (có dấu `?`) | 0 | 19,7% | Như trên (xem hướng 4) |
| Khác (chữ số, chữ nước ngoài, quá dài…) | 1,8% | 2,7% | Như trên |

Như vậy khoảng một nửa số tên tách được đủ Họ và Tên; nửa còn lại `Tên` vẫn dùng được (bằng đúng như hôm nay), còn `Họ` và `Tên đệm` trống.
Mẫu tên trong file lấy từ các dòng đang chờ gửi nên lệch về vài chiến dịch lớn (phần hỏng mã hoá là của một tổ chức).

Độ chính xác: em mới đọc tay khoảng 50 kết quả của hai nhóm tách được và sửa luật theo các ca sai (bước 2, 5, 6 ở trên). Trước khi nối vào app phải đọc tay 300 kết quả lấy ngẫu nhiên; tiêu chí là dưới 2% ra sai Tên. Ra nguyên tên (không tách) không tính là sai.

### 3.3 Khi không tách được

- `Tên` điền cả tên đã làm sạch, tức tin vẫn như hôm nay. Em đề xuất cách này.
- `Họ`, `Tên đệm` để trống. Biến ra trống thì bỏ luôn một dấu cách đứng cạnh, để không có hai dấu cách liền nhau.
- Form nhắc khi khách dùng `Họ` hoặc `Tên đệm`: "Khoảng một nửa người nhận không có Họ / Tên đệm, chỗ đó sẽ để trống."
- Phần xem trước nội dung hiện ba biến với tên mẫu, và với tên thật của vài dòng data đầu.

### 3.4 Bản app cũ: phải chặn, không thì khách nhận nguyên chữ `#{FIRST_NAME}`

Bộ điền biến hiện tại để nguyên biến lạ. Chiến dịch có biến mới mà chạy trên bản chưa có hàm tách thì người nhận thấy chữ `#{FIRST_NAME}`.

- VPS và Fly do mình cài nên lên bản mới trước khi mở biến cho khách.
- Desktop của khách thì không ép cập nhật được. Cách chặn dùng lại cơ chế của loại trừ gửi (V666): lúc nhận lượt, bộ chạy báo phiên bản của mình; hàm DB `private.aka_agent_send_exclusion_claim_check` đã được cả hai hàm nhận lượt gọi. Thêm vào hàm này một điều kiện: nội dung chiến dịch có biến mới mà bộ chạy chưa báo phiên bản đủ mới thì tạm dừng chiến dịch kèm ghi chú "Cập nhật akaAgent lên bản mới để dùng biến Tên / Họ / Tên đệm". Chỉ thay một hàm, không đụng hai hàm nhận lượt.
- Form bản cũ: bộ kiểm cú pháp nội dung trên Desktop từ 10.6.0 và API Web đã chặn lưu nội dung có biến lạ, nên bản cũ không tạo được chiến dịch có biến mới.
- Nút chèn biến chỉ hiện khi công tắc bật (`auto_system_settings`, theo mẫu các tính năng khác): bật cho admin akaBiz trước, rồi mọi khách.

### 3.5 Những chỗ phải sửa (đã dò đủ ba repo)

| Việc | Nơi |
|---|---|
| Hàm tách tên (một bản gốc, chép nguyên văn sang các nơi, có bài so md5) | WebApp `packages/campaign-core` (gốc) → akaAgent `src/shared` → lõi `packages/campaign-engine/src/content` → ChatApi qua `scripts/sync-campaign-engine.cjs` |
| Điền biến | `src/shared/campaignContentTemplate.ts` và ba bản chép: lõi engine, WebApp `campaign-core`, ChatApi `packages/runtime-protocol` (bộ cũ của Fly) |
| Nguồn tên cho hàm | Lõi `zalo/common.ts` (dựng người nhận), bộ cũ `campaignScheduler.ts` (`renderZaloTemplateText`) |
| Bộ kiểm cú pháp nội dung | `contentSyntax.ts` (WebApp trước, Desktop chép): thêm ba biến vào danh sách biến, nhóm biến tên (nhắc khi nhắn nhóm), chặn ở gửi dạng chia sẻ và Facebook, tính độ dài |
| Nút chèn biến | Desktop: `CampaignFormModal.tsx`, `CampaignAgentFormModal.tsx`, `ContentTemplateWorkspace.tsx`. Web: `CampaignPersonalizationDropdown.tsx`, `personalizationRules.ts`. iOS: `contentComposer.ts`, `TokenText.tsx` |
| Xem trước | Desktop `ContentPreviewModal.tsx`, `campaignContentPreview.ts`; Web `contentPreview.ts`, `recipientPreview.ts` |
| Kiểm nội dung rỗng (CFG13) | Lõi `validation.ts` |
| Chặn bản cũ | Lõi gửi phiên bản bộ chạy mới; một migration thay hàm `private.aka_agent_send_exclusion_claim_check` |
| AI soạn nội dung | WebApp `campaignContentAgent.ts`: thêm ba biến vào danh sách biến AI được dùng |

Chưa có hàm tách tên nào trong ba repo, nên không trùng với code cũ.

### 3.6 Các bước

1. Hàm tách + bộ tên mẫu cố định (khoảng 300 tên tự đặt, đủ các dạng ở 3.2) + đọc tay 300 kết quả thật.
2. Điền biến ở bốn bản chép, nguồn tên, kiểm cú pháp, xem trước.
3. Chặn bản cũ (migration một hàm, apply ngoài giờ làm việc) + công tắc.
4. Nút trên form Desktop, Web, iOS.
5. Kiểm thử: bài so md5 các bản chép; bộ thử nội dung có sẵn (`scripts/content-syntax/fuzz-loop.cjs`) thêm ba biến; phát lại nội dung thật qua bộ chạy thật; ca "bản cũ nhận lượt chiến dịch có biến mới" phải ra tạm dừng.
6. Thứ tự đưa lên: migration → ChatApi `worker` → App Server → API / Web → Desktop → bật công tắc cho admin → mọi khách → iOS.

---

## 4. Báo lỗi rõ + hướng dẫn khi file Excel sai định dạng

**04/12/2026: anh yêu cầu lên phương án lại riêng cho mục này ở một phiên khác ("Phương án báo lỗi file Excel khi nhập data", tài liệu dự kiến `docs/EXCEL_IMPORT_ERROR_MESSAGES_PLAN.md`). Phần dưới đây chỉ còn là điểm xuất phát.**

### 4.1 Đã có gì

Cửa sổ Upload (Desktop và Web) đã: tự nhận cột theo tiêu đề, cho chọn cột bằng tay, tự nhận dấu phân cột CSV, tự thêm số 0 đầu cho SĐT bị Excel bỏ mất,
nhận nhiều kiểu viết SĐT, chia kết quả thành nhóm Hợp lệ / Lỗi / Trùng, có cột "Lý do" từng dòng và nút xuất các dòng lỗi ra Excel. Web có nút "Tải file mẫu".

### 4.2 Những chỗ khách gặp mà câu báo chưa giúp được

| Tình huống trong file | Hôm nay khách thấy | Đề xuất báo (câu cần anh duyệt) |
|---|---|---|
| UID Zalo ở ô dạng số (Excel chỉ giữ 15 chữ số; 99,99% UID dài 16–19 chữ số) | "UID Zalo không hợp lệ hoặc bị thiếu." | "Excel đã làm tròn UID này (ô đang ở dạng số). Đặt cột UID ở dạng Text rồi nhập lại, hoặc dán danh sách vào ô Dán danh sách." |
| SĐT / UID dạng `8,49E+10` | "Số dạng khoa học có thể thiếu chữ số…" | Giữ ý, thêm cách sửa: "Đặt cột ở dạng Text rồi nhập lại số đầy đủ." |
| Ô SĐT đang ở dạng ngày tháng | "Số điện thoại Việt Nam không hợp lệ." | "Ô này đang ở dạng ngày tháng, không phải số điện thoại." |
| Số cố định, số nước ngoài | "Số điện thoại Việt Nam không hợp lệ." | "Chỉ nhận số di động Việt Nam (10 số, đầu 03, 05, 07, 08, 09)." |
| Hai số trong một ô, cách nhau bằng `/` hoặc dấu cách | "Số điện thoại Việt Nam không hợp lệ." | Nhận thêm dấu `/` và xuống dòng như dấu `,` `;`; còn lại báo "Ô có nhiều hơn một số, mỗi dòng chỉ một số." |
| SĐT có chữ lẫn vào ("0912… (Zalo)") | "Số điện thoại Việt Nam không hợp lệ." | "Ô có chữ lẫn trong số điện thoại." |
| Cột UID chứa SĐT, hoặc cột SĐT chứa UID | "… không hợp lệ hoặc bị thiếu." | "Đây là số điện thoại, không phải UID. Kiểm tra lại cột đã chọn." (và ngược lại) |
| Link nhóm Zalo không đúng dạng | "Link group Zalo không hợp lệ hoặc bị thiếu." | "Link nhóm phải có dạng zalo.me/g/…" |
| Dòng tiêu đề không nằm ở dòng 1 (có dòng tên bảng, ô gộp phía trên) | Dòng tiêu đề bị kiểm như data, cột không tự nhận | Tìm dòng tiêu đề trong 20 dòng đầu (bản mẫu akaBiz đã làm vậy); không thấy thì báo "Chưa thấy dòng tiêu đề. Chọn cột bên dưới." |
| CSV lưu kiểu cũ (không phải UTF-8): tên tiếng Việt thành ký tự lạ hoặc dấu `?` | Không báo gì; tên hỏng được đưa vào chiến dịch | Cảnh báo cả file: "Tên trong file bị hỏng dấu tiếng Việt. Lưu lại file dạng Excel (.xlsx) hoặc CSV UTF-8 rồi tải lại." |
| File Excel có mật khẩu | Câu lỗi tiếng Anh của thư viện | "File có mật khẩu. Bỏ mật khẩu rồi tải lại." |
| File quá 10.000 dòng | Đã có câu | Giữ |
| Cột Tên chứa tên công ty, ghi chú, chữ số | Không báo | Nhắc (không chặn) khi nội dung dùng biến tên: "N dòng có tên không tách được Họ / Tên." |

Số đo cho dòng "hỏng dấu": trong 135.231 dòng data có tên của các chiến dịch theo SĐT gần đây, 4.984 dòng (3,7%) có dấu `?` trong tên, đều thuộc 7 chiến dịch của một tổ chức. Các chiến dịch đó không dùng biến tên nên chưa gửi tên hỏng cho ai.
Các lý do loại dòng khác không đo được trên production vì việc kiểm chạy trên máy khách, không lưu lại.

### 4.3 Phương án

| Bước | Việc |
|---|---|
| E1 | Mỗi lý do có **mã riêng + câu + một dòng cách sửa**, đặt trong một bảng dùng chung (thay cho các câu viết rải trong code). Theo bảng 4.2 |
| E2 | Khung "Vì sao bị loại" ngay dưới kết quả kiểm tra: mỗi lý do một dòng (số dòng bị, cách sửa, nút xem các dòng đó). Hôm nay khách phải lật từng trang bảng dòng lỗi mới biết |
| E3 | Cảnh báo ở mức cả file, hiện trước khi bấm Kiểm tra: hỏng dấu tiếng Việt, không thấy dòng tiêu đề, cột số bị Excel đổi dạng (làm tròn, dạng khoa học, dạng ngày) |
| E4 | File xuất các dòng lỗi thêm cột "Cách sửa" cạnh cột "Lý do"; cột SĐT và UID trong file xuất đặt sẵn dạng Text để khách sửa xong tải lại không bị Excel đổi lần nữa |
| E5 | Desktop: nút "Tải file mẫu" như Web. File mẫu theo từng loại data (SĐT, UID Zalo, link nhóm, email), cột SĐT và UID đặt sẵn dạng Text, có một dòng ví dụ |
| E6 | Mục "Chuẩn bị file đúng" trong cửa sổ Upload: 4–5 gạch đầu dòng theo loại data đang nhập + link bài hướng dẫn (anh cho link nếu có) |
| E7 | Tìm dòng tiêu đề trong 20 dòng đầu; nhận thêm dấu `/` và xuống dòng giữa hai SĐT trong một ô |
| E8 | API "Thêm data" trên Web: hôm nay dòng sai bị bỏ lặng lẽ, chỉ trả số đếm. Trả kèm lý do theo mã của E1 |

Nơi sửa: hai bản kiểm file của Desktop và Web hiện **không giống nhau từng byte** (Web có thêm kiểu "SĐT hoặc UID", câu trùng khác chữ).
Đợt này gộp về một bản gốc ở WebApp `packages/campaign-core` (`campaignImportVerification.ts`, `campaignImportWorkbook.ts`), Desktop chép nguyên văn và có bài so md5, như các hợp đồng dùng chung khác.
iOS dùng bộ đọc file đơn giản hơn, chưa có bảng lý do từng dòng; đợt này chỉ đưa câu của E1 sang, màn hình iOS để sau.

Không cần migration. Cần deploy Web và phát hành Desktop.

### 4.4 Kiểm thử

- Bộ file mẫu cố định, mỗi tình huống ở bảng 4.2 một file (xlsx, xls, csv UTF-8, csv kiểu cũ, có mật khẩu, tiêu đề ở dòng 3, ô gộp).
- Bài có sẵn: `node scripts/campaign-import-verification-smoke.cjs`, `campaign-import-review-smoke.cjs`, `campaign-import-ui-smoke.cjs`, `run-campaign-data-validation-ui-smoke.cjs`; WebApp `packages/campaign-core` (vitest) và `apps/web/e2e/campaign-import-verification.spec.ts`.
- Quy tắc: dòng hôm nay được nhận thì sau khi sửa vẫn phải được nhận (so kết quả cũ / mới trên bộ file mẫu); chỉ đổi câu báo và nhận thêm dấu `/`.

---

## 5. Thứ tự đề xuất

| Đợt | Nội dung | Cần phát hành |
|---|---|---|
| A | Hướng 2 (A1–A6) + hướng 1 đợt 1 (V1–V5) | Desktop, App Server, ChatApi `zalo_runtime` |
| B | Hướng 4 (E1–E8) | Web, Desktop |
| C | Hướng 3 | Migration một hàm, ChatApi `worker`, App Server, Web, Desktop, iOS |
| D | Hướng 1 đợt 2 (tải video lên một lần) | Sau khi thử thật |

Đợt A trước vì đang làm mất người nhận mỗi ngày. Hàm tách tên và bộ tên mẫu của đợt C làm song song được với đợt A vì không đụng cùng code.
Đợt A và C đều cần cài App Server mới; nếu gom được vào một lần cài thì đỡ một lần khởi động lại VPS.

## 6. Việc cần anh quyết

1. Hướng 3: ba biến riêng như 3.1, hay hai biến ("Tên" và "Họ và tên đệm")? Tên biến `#{FIRST_NAME}` / `#{LAST_NAME}` / `#{MIDDLE_NAME}` được không?
2. Hướng 3: không tách được thì `Tên` điền cả tên (em đề xuất), hay điền một chữ thay thế do khách đặt (ví dụ "bạn")?
3. Hướng 3: nguồn tên như 3.1 (chiến dịch theo SĐT lấy tên trong file trước, theo UID lấy tên Zalo gốc trước) được không?
4. Hướng 1 đợt 2: anh cho hai tài khoản Zalo thử để em thử tải video lên một lần.
5. Hướng 2: có nén ảnh lớn lúc khách tải lên thư viện không (A8)? Anh có gắn tên miền riêng cho kho được không (A7)?
6. Hướng 4: duyệt các câu ở bảng 4.2, và cho link bài hướng dẫn nếu có.

## 7. Giới hạn của lần nghiên cứu này

- Chưa thử gửi video thật; đợt 2 của hướng 1 chỉ là kế hoạch thử.
- Chưa tìm ra vì sao sáng 02/12 VPS nghẽn truyền tệp.
- Hàm tách tên mới là bản thử; độ chính xác mới đọc tay khoảng 50 kết quả.
- Lý do loại dòng khi nhập file không có số đo trên production (kiểm trên máy khách), trừ phần tên hỏng dấu.
