# Bốn yêu cầu của khách về Zalo: video, nhập UID bằng Excel, nhắn nhóm tự dừng, chỉ gọi tên

Ngày 04/12/2026. Anh yêu cầu đánh giá bốn mục dưới đây có phải lỗi không, có bổ sung được tính năng không, và lên phương án.
**Bản 2 (04/12, sau khi anh chốt bốn hướng: video, ảnh quá 60 giây, biến Tên / Họ / Tên đệm, báo lỗi file Excel): [ZALO_MEDIA_NAME_EXCEL_PLAN_V2.md](ZALO_MEDIA_NAME_EXCEL_PLAN_V2.md). Mục 5–6 dưới đây đã được bản 2 thay.**

**Chưa code, chưa đổi gì trên production.** Số liệu đọc chỉ đọc trên production (akachat) ngày 04/12, mã nguồn đọc ở `dev_3` `dd5f9bd`.

| Mục | Kết luận | Mức ảnh hưởng đo được |
|---|---|---|
| 1. Gửi video ổn định hơn | Lỗi thật của phần mềm (3 nguyên nhân trong code + 1 ở kho lưu tệp) | 47 / 7.330 chiến dịch nhắn tin Zalo 14 ngày có video (16 tổ chức); 1,8% lượt gửi video bị đóng "không rõ đã tới", gấp 3 lần album ảnh và hơn 30 lần tin chữ |
| 2. Tải danh sách UID bằng Excel | Không phải lỗi gửi. Tính năng đã có cho "Nhắn tin thành viên nhóm"; thiếu ở loại khác, và câu báo lỗi khi Excel làm tròn UID không nói lý do | 99,99% UID Zalo dài 16–19 chữ số, Excel chỉ giữ 15 chữ số nếu ô ở dạng số |
| 3. Nhắn nhóm tự dừng | Dừng theo chuỗi lỗi là thiết kế, nhưng 3 trường hợp đang dừng oan | 113 lần hệ thống tự dừng / 85 chiến dịch nhắn nhóm / 13 ngày; 82 lần (73%) do tải ảnh từ kho quá 60 giây, không liên quan nhóm |
| 4. Chỉ gọi tên, bỏ họ | Không phải lỗi, là tính năng chưa có | 3.019 / 7.283 chiến dịch nhắn tin Zalo 14 ngày (41%) đang chào kiểu "anh/chị + biến tên" |

Mục 1 và phần lớn mục 3 có chung một gốc (tải tệp từ kho cho từng người nhận), nên một bản sửa giải quyết cả hai.

---

## 1. Gửi video ổn định hơn

### 1.1 Số đo

- 14 ngày tới 04/12: 47 chiến dịch nhắn tin Zalo có video (36 theo SĐT, 8 thành viên nhóm, 2 nhắn nhóm, 1 khách cũ), 16 tổ chức. Video thường 12–15 MB, lớn nhất 24 MB, đi cùng 3–5 tệp khác.
- Một ngày làm việc (03/12, 08:00–18:00 VN), tin nhắn người lạ chạy engine v2, chia theo tệp khai ở chiến dịch (không tính tệp nằm trong nội dung nâng cao):

| Loại tin | Lượt gửi | Đóng "không rõ đã tới" (UNK01) | Lỗi mạng, gửi lại sau (NET01) |
|---|---|---|---|
| Chỉ chữ | 25.099 | 0,05% | 0,08% |
| 1 ảnh | 26.785 | 0,10% | 0,09% |
| Từ 2 ảnh | 36.779 | 0,59% | 0,45% |
| Có video | 727 | 1,79% | 1,10% |

- 14 ngày, riêng chiến dịch có video: tài khoản Zalo QR 2.441 lượt, 104 lượt UNK01 (4,3%); tài khoản Server 11.337 lượt, khoảng 164 lượt quá giờ / đứt mạng / không rõ (1,4%); tài khoản Zalo trình duyệt 8 / 8 lượt hỏng với câu "Zalo Web hiện chỉ hỗ trợ ảnh JPG, JPEG, PNG, WEBP hoặc GIF".
- 3 ngày 01–03/12, 67 lượt UNK01 của chiến dịch video: 54 lượt là "Gửi media quá thời gian chờ (180 giây / 90 giây)", 5 lượt do listener Zalo, 4 lượt đứt kết nối, 4 lượt Zalo trả -69.
- 2 ngày 02–03/12, tải video từ kho về bị quá 60 giây 32 lượt ở 8 chiến dịch (VPS).
- Người nhận của lượt UNK01 bị đóng, không gửi lại.
- Hộp thư hỗ trợ 10 ngày qua có 2 khách hỏi "tool không gửi được video à, chỉ gửi ảnh thôi à".

### 1.2 Nguyên nhân trong code

1. **Mỗi người nhận tải lại video từ kho một lần.** `downloadCampaignMediaUrl` ([campaignMediaSource.ts:72](../src/main/services/campaignMediaSource.ts)) tải tệp bằng một lần gọi, hạn 60 giây, không thử lại, không giữ lại tệp cho người nhận sau. Video 12–24 MB dễ quá 60 giây.
2. **Mỗi người nhận tải video lên Zalo một lần, và bước này có thể treo.** zca-js tải video theo kiểu `asyncfile/upload` rồi chờ Zalo báo "tải xong" qua kết nối nghe sự kiện (`file_done`); thư viện không đặt hạn cho bước chờ này. Zalo không báo thì lượt gửi đứng tới hạn 180 giây của mình.
3. **Treo ở bước tải lên bị ghi là "không rõ đã tới".** Khi hết hạn, `CampaignMediaExecution.run` ([campaignMediaExecution.ts:153](../src/main/services/campaignMediaExecution.ts)) trả mã `campaign_media_timeout`, engine xếp UNK01 và đóng người nhận. Nhưng zca-js chỉ gọi lệnh gửi sau khi mọi tệp tải lên xong, nên nếu tới lúc hết hạn chưa có yêu cầu gửi nào bắt đầu thì chắc chắn chưa có gì tới người nhận. Lớp bọc đã có sẵn cờ này (`zaloRequestStarted`) nhưng chỉ dùng cho lỗi đứt kết nối, không dùng cho hết hạn.
4. Chỉ đuôi `.mp4` được Zalo coi là video; `.mov`, `.avi`… đi như tệp thường.
5. Tài khoản Zalo trình duyệt không gửi được video (giới hạn của đường gửi qua trang Zalo).

### 1.3 Nguyên nhân ở kho lưu tệp

`media.storage.public_base_url` đang là địa chỉ `pub-….r2.dev`. Tài liệu Cloudflare (đọc 04/12) ghi: truy cập qua `r2.dev` bị giới hạn tốc độ, chỉ nên dùng lúc phát triển; bộ nhớ đệm chỉ có khi gắn tên miền riêng. 2 ngày 02–03/12 có khoảng 440 lượt không tải được tệp của chiến dịch (ảnh lẫn video), chủ yếu trên VPS.

### 1.4 Phương án

| Bước | Việc | Nơi sửa | Ghi chú |
|---|---|---|---|
| V1 | Tải tệp của chiến dịch một lần rồi dùng lại cho các người nhận sau (giữ trên máy theo địa chỉ tệp, xoá khi chiến dịch xong hoặc quá hạn); thử lại tối đa 3 lần; hạn chờ theo dung lượng | Desktop + App Server (`campaignMediaSource.ts`), bản tương ứng của Fly ở ChatApi | Áp dụng cả ảnh. Không migration |
| V2 | Hết hạn mà chưa có yêu cầu gửi nào bắt đầu thì báo "chưa gửi" (người nhận về hàng đợi, gửi lại sau) thay vì UNK01 | `campaignMediaExecution.ts` + bản chép ở ChatApi | Luật NET01 có sẵn: 4 lần liền mới dừng. Có chữ gửi trước tệp thì vẫn giữ UNK01 |
| V3 | Form báo ngay khi chọn video cho tài khoản Zalo trình duyệt, và khi video không phải `.mp4` | Form Desktop (thường + Agent), Web | Câu cho khách cần anh duyệt |
| V4 | Gắn tên miền riêng cho kho tệp rồi đổi `media.storage.public_base_url` | Cloudflare (anh làm) + một dòng thiết lập | Tệp cũ vẫn mang địa chỉ `r2.dev`: giữ `r2.dev` mở, hoặc đổi tên miền lúc tải |
| V5 | Tải video lên Zalo một lần cho mỗi tài khoản rồi gửi lại bằng địa chỉ Zalo đã cấp cho các người nhận sau | Lõi engine + cổng Zalo | **Phải thử thật trước** trên tài khoản thử: chưa biết Zalo có nhận địa chỉ tệp dùng lại cho người nhận khác không |

V1 + V2 là phần chắc chắn, nên làm trước. V5 có lợi lớn nhất (bỏ hẳn bước tải lên cho từng người) nhưng chưa có bằng chứng là làm được.

Đo sau khi làm: tỉ lệ UNK01 và số lượt "quá 60 giây" của chiến dịch có video, so với bảng ở 1.1.

Ghi thêm: ngày 02/12 từ 09:23 tới 12:42 VN, VPS có khoảng 1.000 lượt gửi ảnh bị "Gửi media quá thời gian chờ (90 giây)" ở hơn 250 tài khoản, người nhận bị đóng. Đây là một sự cố riêng của buổi sáng đó (ngày 03/12 chỉ khoảng 65 lượt), chưa tìm nguyên nhân. Nếu đã có V2 thì phần chưa kịp gửi sẽ được gửi lại thay vì bị đóng.

---

## 2. Tải danh sách UID bằng Excel

### 2.1 Hiện trạng

- Đã có: cửa sổ Upload (Excel / CSV / dán chữ / link Sheet) nhận cột UID cho "Nhắn tin thành viên nhóm" (`zalo_message_group_member`), Nhóm data loại UID Zalo, và các loại Facebook theo UID. Có trên Desktop và Web.
- Chưa có: "Nhắn tin bạn bè", "Nhắn tin nhóm" (ID nhóm), khách cũ, huỷ lời mời. Form tắt nút Upload cho các loại này (`canUploadData`, [CampaignFormModal.tsx:2737](../src/renderer/src/components/CampaignPanels/CampaignFormModal.tsx)); khách chỉ chọn được từ danh sách đã quét.

### 2.2 Hai giới hạn khiến khách thấy "không tải được"

1. **Excel làm tròn UID.** UID Zalo dài 16–19 chữ số (mẫu 19.839 UID: 89% dài 19 chữ số, chỉ 2 UID ngắn hơn 16). Ô Excel ở dạng số chỉ giữ 15 chữ số, phần sau thành 0, nên UID đã sai từ trong file. Phần mềm từ chối đúng các dòng này, nhưng câu báo là "UID Zalo không hợp lệ hoặc bị thiếu", không nói lý do và cách sửa ([zaloUidImport.ts:5](../src/shared/zaloUidImport.ts)). File do chính phần mềm xuất ra thì UID là chữ nên không bị.
2. **UID gắn với tài khoản đã quét.** Cùng một người có UID khác nhau ở mỗi tài khoản Zalo. Danh sách quét bằng tài khoản A không gửi được bằng tài khoản B (mã DAT04). 3 ngày 01–03/12: DAT04 4 lượt, SĐT nằm ở cột UID (DAT02) 33 lượt ở 3 tổ chức, Z114 53 lượt. Giới hạn này không sửa được ở phần mềm; khách cần gửi cho người lạ bằng nhiều tài khoản thì phải dùng SĐT.

### 2.3 Phương án

| Bước | Việc | Ghi chú |
|---|---|---|
| U1 | Nhận ra ô UID bị Excel làm tròn (ô là số quá 15 chữ số, hoặc chữ dạng `1,23E+18`) và báo riêng: nguyên nhân + cách sửa (đặt cột ở dạng Text, hoặc dán danh sách vào ô "Form txt") | Sửa ở WebApp `campaign-core` trước rồi chép sang Desktop. Câu cần anh duyệt |
| U2 | Nút tải file mẫu có cột UID đặt sẵn dạng Text | Desktop + Web |
| U3 | Mở Upload UID cho "Nhắn tin bạn bè": chỉ nhận UID đang là bạn bè của tài khoản đã chọn; dòng còn lại hiện ở phần bị loại kèm lý do | Dùng lại bước kiểm UID theo tài khoản đã có (V679) |
| U4 | Ngay trong cửa sổ Upload, báo số UID không thuộc tài khoản đang chọn (hiện chỉ báo lúc bấm Lưu) | Tuỳ chọn |

Em chưa biết khách nói tới màn hình nào. Nếu khách muốn nhập UID cho "Nhắn tin bạn bè" thì cần U3; nếu khách đã dùng "Nhắn tin thành viên nhóm" mà file bị từ chối thì U1 + U2 là đủ.

---

## 3. Nhắn nhóm tự dừng sau vài lỗi

### 3.1 Luật đang chạy (engine v2)

- Ngưỡng là **4 data lỗi liên tiếp** (không phải 5), riêng Z221 "Đạt giới hạn nhắn nhóm" là 3. Câu khách thấy: "Dừng sau 4 data lỗi/thất bại liên tiếp (ngưỡng 4): …".
- Có cộng chuỗi: Z112 (Zalo từ chối nội dung vào nhóm), UNK01, lỗi chung, lỗi mạng NET01, không tải được tệp.
- Không cộng chuỗi, chạy tiếp nhóm sau: Z126 / Z127 (nhóm chặn riêng tài khoản), Z161 (nhóm không còn), Z114, Z119.
- Gửi dạng chia sẻ: cả lô không nhóm nào nhận được thì dừng chiến dịch, kể cả khi lô chỉ có 1 nhóm.

### 3.2 Số đo 13 ngày (21/11–04/12), 85 chiến dịch nhắn nhóm

| Lý do hệ thống tự dừng | Số lần | Nhận xét |
|---|---|---|
| Không tải được ảnh của chiến dịch (4 lần liền quá 60 giây) | 82 | Một tổ chức, máy Desktop, ảnh lấy từ mẫu nội dung nên chỉ có trên kho `r2.dev`. Khách bấm Tiếp tục rồi lại bị dừng. Không liên quan nhóm |
| Z221 Zalo giới hạn nhắn nhóm (3 lần liền, hoặc cả lô) | 14 | Zalo chặn cả tài khoản vài giờ. Dừng là đúng hướng, nhưng khách phải tự bấm Tiếp tục |
| Lô chia sẻ 1 nhóm bị Z126, hoặc cả lô Z161 | 2 | Cùng mã đó ở gửi thường thì không dừng |
| Z112 | 2 | Có thể do nội dung, giữ |
| Nội dung rỗng | 1 | Đúng |
| Không rõ (dòng trước đó không phải lý do) | 12 | Nhiều khả năng khách tự dừng |

### 3.3 Đánh giá

Không nên bỏ hẳn ngưỡng dừng: với lỗi chưa rõ nguyên nhân hoặc mất phiên, chạy tiếp là đánh hỏng cả danh sách. Ba chỗ nên sửa:

| Bước | Việc | Loại thay đổi |
|---|---|---|
| G1 | Hết dừng vì tải ảnh từ kho: chính là V1 + V4 ở mục 1 | Code app, không migration |
| G2 | Z221: thay "tạm dừng" bằng "chờ rồi tự chạy lại" (khoá nhắn nhóm 60 phút như hiện nay; lặp lại thì chờ lâu hơn, tới hôm sau), ghi chú "⏳ … chạy tiếp lúc …" | Chỉ dữ liệu chính sách (dòng 221), cần thử trên bản sao danh mục |
| G3 | Lô chia sẻ thất bại cả lô chỉ vì lỗi của riêng nhóm (Z126 / Z127, Z161) thì không dừng chiến dịch | Sửa hàm `aka_agent_engine_report_batch_v1`, apply ngoài giờ làm việc. Ngày 12/11 anh đã chốt giữ luật dừng này, nên cần anh quyết lại |

Không đề xuất thêm ô "không tự dừng" cho khách tự bật: một tài khoản bị Zalo chặn sẽ đánh "thất bại" cả danh sách trong vài phút.

---

## 4. Chỉ gọi tên khách, bỏ họ

### 4.1 Hiện trạng

- `#{FULL_NAME}` = tên hiển thị Zalo (là tên gợi nhớ nếu tài khoản đã đặt cho người đó), `#{ORIGINAL_NAME}` = tên gốc Zalo, `#{INPUT_FULLNAME}` = cột Tên trong file. Cả ba điền nguyên tên ([campaignContentTemplate.ts:48](../src/shared/campaignContentTemplate.ts)). Chưa có cách lấy riêng tên.
- 41% chiến dịch nhắn tin Zalo đang chào "anh/chị + biến tên", nên tin ra dạng "Chào anh Nguyễn Văn An".

### 4.2 Tên Zalo thật trông thế nào (mẫu 27.964 tên, chỉ thống kê)

| Dạng tên | Tỉ lệ | Bỏ họ thì ra |
|---|---|---|
| Họ đứng đầu, 2–5 từ ("Nguyễn Văn An") | 36,5% | Từ cuối: "An" |
| Họ đứng cuối ("Lan Nguyễn") | 10,5% | Từ đứng trước họ: "Lan" (lấy từ cuối sẽ ra "Nguyễn", sai) |
| 1 từ ("Lan") | 16,6% | Giữ nguyên |
| 2–4 từ, không thấy họ ("Minh Anh", "Bé Na", "Tuấn Bđs") | 32,7% | Giữ nguyên (lấy từ cuối dễ sai: "Bđs") |
| Tên cửa hàng, công ty | 2,1% | Giữ nguyên |

Tên gốc Zalo không có chữ số (0 / 35.067 tên trong mẫu). 15,5% bạn bè có tên gợi nhớ khác tên gốc; với họ `#{FULL_NAME}` ra tên gợi nhớ, chỉ `#{ORIGINAL_NAME}` mới ra tên thật.

### 4.3 Hai cách đưa vào form

| | A. Một ô chọn "Chỉ gọi tên, bỏ họ" ở chiến dịch | B. Biến mới `#{NAME}` |
|---|---|---|
| Khách làm gì | Tích một ô, nội dung giữ nguyên | Sửa nội dung, thay biến |
| Bản app cũ, VPS, Fly chưa cập nhật | Vẫn điền nguyên tên như hôm nay | Gửi nguyên chữ `#{NAME}` cho người nhận, nên phải chặn theo phiên bản như loại trừ gửi (V666) |
| Dùng lẫn tên đầy đủ và tên riêng trong một tin | Không | Được |

Em đề xuất cách A: không có rủi ro gửi chữ `#{NAME}` cho khách của khách, không cần chặn theo phiên bản, và 41% chiến dịch đang chào kèm tên dùng được ngay mà không phải sửa nội dung. Ô này chỉ áp dụng cho nội dung tin và lời mời kết bạn, không áp dụng cho mẫu tên gợi nhớ.

### 4.4 Các bước

| Bước | Việc |
|---|---|
| N1 | Viết một hàm tách tên dùng chung theo bảng 4.2 (không chắc là họ thì giữ nguyên tên) |
| N2 | Trước khi nối vào app: chạy hàm trên mẫu khoảng 28.000 tên thật, đọc tay 300 kết quả, sửa luật tới khi sai dưới 2% |
| N3 | Nối vào chỗ thay biến: `src/shared/campaignContentTemplate.ts`, bản chép trong lõi engine, bản chép ở ChatApi (Fly), phần xem trước nội dung |
| N4 | Ô chọn trên form Desktop (thường + Agent), Web, iOS; lưu ở `extra_settings` |
| N5 | Bài kiểm: bộ tên mẫu cố định + phát lại nội dung thật như đợt kiểm cú pháp nội dung |

Không cần migration. Fly cần deploy `worker`, VPS cần cài App Server mới, Desktop cần bản mới; bản cũ chạy như hôm nay.

---

## 5. Thứ tự đề xuất

1. V1 + V2 (tải tệp một lần, treo lúc tải lên thì gửi lại): sửa video và 73% số lần nhắn nhóm bị dừng.
2. Mục 4 cách A (chỉ gọi tên): nhiều khách dùng nhất.
3. U1 + U2 (báo rõ khi Excel làm tròn UID, file mẫu); U3 nếu khách cần nhập UID cho "Nhắn tin bạn bè".
4. G2 (Z221 chờ rồi tự chạy lại), G3 nếu anh đồng ý đổi quyết định ngày 12/11.
5. V4 (tên miền riêng cho kho tệp) làm song song, không phụ thuộc code.
6. V5 (tải video lên Zalo một lần) sau khi thử thật.

## 6. Việc cần anh quyết

1. Mục 4: cách A (ô chọn) hay cách B (biến mới)? Chiến dịch tạo mới có bật sẵn không?
2. Mục 3: G2 (Z221 chờ rồi tự chạy lại thay vì dừng) và G3 (lô chia sẻ không dừng vì lỗi riêng của nhóm) có làm không?
3. Mục 2: khách muốn nhập UID ở loại chiến dịch nào?
4. Mục 1: anh có gắn tên miền riêng cho kho R2 được không (V4)?

## 7. Giới hạn của lần đo này

- Chia loại tin theo tệp khai ở chiến dịch (`images`); tệp nằm trong nội dung nâng cao bị tính vào nhóm "chỉ chữ" hoặc "ảnh".
- Chưa đọc code Fly (ChatApi) trong phiên này; phần Fly dựa trên ghi chú cũ.
- Chưa thử gửi video thật; V5 chỉ là hướng, chưa có bằng chứng.
- Không tìm thấy tin gốc của khách về "5 lỗi" và "UID bằng Excel" trong hộp thư hỗ trợ 10 ngày qua, nên em đánh giá theo số liệu chung.
