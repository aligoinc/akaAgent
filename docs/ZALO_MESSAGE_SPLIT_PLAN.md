# Phương án: một tin Zalo gửi thành nhiều lượt (tối đa 3)

10/12/2026. Anh yêu cầu "Thêm tính năng gửi nhiều lượt tương ứng với 1 tin nhắn zalo … tối đa 3 lượt, lấy dấu chấm làm phân tách", đồng ý cách hiểu và các đề xuất của em, rồi "Lên phương án".

**Tình trạng: chỉ có phương án, chưa code, chưa đổi gì trên production.** Anh đồng ý cả 4 đề xuất ở mục 10 (10/12/2026, "Đông ý đề xuất") và yêu cầu bản thiết kế giao diện: https://claude.ai/artifact/37txdehHzEoP1VQLQ9p8oA

## 1. Tính năng (đã chốt)

- Mục Nội dung của form chiến dịch Zalo có thêm ô chọn **"Mỗi tin gửi thành nhiều lượt, tối đa 3 lượt"**. Mặc định không tích.
- Không tích: gửi như hiện tại, mỗi người nhận 1 tin.
- Có tích: nội dung của từng người nhận (sau khi chọn biến thể, điền biến, AI viết lại nếu bật) được cắt theo dấu chấm và gửi lần lượt thành 2 hoặc 3 tin cho cùng người đó. Nội dung chỉ có 1 câu thì vẫn 1 tin.
- Nhiều hơn 3 câu: chia đều số câu vào 3 lượt, giữ thứ tự.
- Giữa hai lượt nghỉ ngẫu nhiên vài giây.
- Hạn mức và lịch sử: 1 người nhận vẫn là 1 lượt của chiến dịch, 1 dòng lịch sử.
- Ảnh / tệp đi cùng lượt cuối.
- Lượt đầu tới rồi mà lượt sau lỗi: ghi "đã gửi một phần", không gửi lại.

## 2. Số đo (production, chỉ đọc, 10/12/2026)

Chiến dịch Zalo nhắn tin tạo trong 30 ngày, có nội dung: **9.011**.

| | Số chiến dịch | Tỉ lệ |
|---|---|---|
| Nhắn tin theo SĐT (người lạ) | 7.576 | 84% |
| Nhắn thành viên nhóm (người lạ) | 866 | 10% |
| Nhắn bạn bè | 430 (313 gửi dạng chia sẻ) | 5% |
| Nhắn group | 112 (17 gửi dạng chia sẻ) | 1% |
| Có ảnh / tệp | 5.619 | 62% |
| Có từ 2 tệp | 2.921 | 32% |
| Nội dung định dạng (in đậm, màu…) | 1.275 | 14% |
| Nội dung không có dấu chấm nào để cắt | 1.765 | 20% |

Ghi chú: số "không có dấu chấm" đếm trên cả ô nội dung (gồm mọi biến thể), nên theo từng biến thể sẽ cao hơn. 70% nội dung có từ 2 lần xuống dòng; nội dung dạng gạch đầu dòng không có dấu chấm sẽ không được tách (đúng luật anh nêu).

Số đo cũ liên quan (V647, 24/11/2026, nhắn người lạ, tin chữ gửi ngay sau album): album 2 ảnh mất chữ 1,4% khi nghỉ dưới 60 giây; album 3–5 ảnh 15,7%; từ 300 giây 0%. Nhắn bạn bè 0%. Tức Zalo hay từ chối (mã 127) tin thứ 3 trở đi gửi liền nhau cho người lạ. Chưa có số đo cho 2–3 tin chữ liền nhau, phải thử thật (mục 8).

## 3. Luật tách lượt

Một module thuần `src/shared/zaloMessageSplit.ts` (nguồn), chép nguyên văn sang lõi engine và WebApp `packages/campaign-core`, để bộ chạy và phần xem trước của form cho cùng một kết quả.

1. **Điểm cắt** là dấu chấm thoả cả ba điều kiện. Không chắc thì không cắt (cắt thiếu chỉ làm lượt dài hơn, cắt thừa mới làm hỏng tin):
   - Ngay sau nó là khoảng trắng hoặc xuống dòng. Vì vậy `1.500.000`, `akabiz.net`, `TP.HCM` không bị cắt.
   - Không nằm trong dấu ba chấm `...`.
   - Chữ đứng ngay trước không phải số thứ tự (`1.`, `2.`) và không phải chữ viết tắt: từ 1 đến 3 chữ cái viết hoa toàn bộ (`TP.`, `Q.`, `ĐC.`) hoặc thuộc danh sách ngắn (`Mr.`, `Mrs.`, `Ms.`, `Dr.`, `Tp.`). Tên người như `Nam.`, `An.` vẫn cắt bình thường.
2. **Câu** là đoạn giữa hai điểm cắt, giữ dấu chấm ở cuối, giữ xuống dòng bên trong, bỏ khoảng trắng hai đầu. Đoạn rỗng thì bỏ.
3. **Số lượt** = số câu, tối đa 3. Nhiều hơn 3 câu thì chia đều số câu, phần dư dồn về các lượt đầu: 4 câu → 2 + 1 + 1; 5 câu → 2 + 2 + 1; 7 câu → 3 + 2 + 2.
4. Chỉ dấu chấm là điểm cắt. Dấu `?`, `!` và xuống dòng không tính (đúng lời anh; muốn tính thêm thì chốt ở mục 10).
5. Link từ chối nhận tin (nếu bật) nằm ở cuối nội dung nên luôn thuộc lượt cuối.

Ví dụ:

| Nội dung | Kết quả |
|---|---|
| `Chào anh Nam. Em bên akaBiz. Bên em có ưu đãi tháng 12.` | 3 lượt, mỗi lượt 1 câu |
| `Chào anh Nam. Giá chỉ 1.500.000 đ, xem tại akabiz.net nhé.` | 2 lượt |
| `Chào anh... em gửi anh bảng giá nhé` | 1 lượt (không có điểm cắt) |
| `Ưu đãi gồm: 1. Giảm 20%. 2. Tặng quà. Anh xem giúp em.` | 3 lượt: `Ưu đãi gồm: 1. Giảm 20%.` / `2. Tặng quà.` / `Anh xem giúp em.` |
| 6 câu | 3 lượt, mỗi lượt 2 câu |

## 4. Thứ tự gửi

Các lượt đầu gửi dạng chữ. **Lượt cuối gửi đúng như cách gửi hiện tại** với phần chữ là câu cuối, nên hành vi ảnh / tệp không đổi:

| Tệp đính kèm | Thứ tự gửi (ví dụ 3 lượt) | Số tin Zalo |
|---|---|---|
| Không có | chữ 1 → chữ 2 → chữ 3 | 3 |
| 1 ảnh (jpg, png, webp) | chữ 1 → chữ 2 → ảnh kèm chữ 3 làm chú thích | 3 |
| Từ 2 tệp, hoặc video / tệp thường | chữ 1 → chữ 2 → album / tệp → chữ 3 | 4 trở lên |

Giữa hai lượt nghỉ ngẫu nhiên 2–5 giây (đổi được bằng dòng cài đặt, mục 5.4).

## 5. Xử lý khi chạy

### 5.1 Kết quả và hạn mức

- Gửi đủ: 1 dòng lịch sử "Đã gửi tin nhắn đến …" như hiện tại, tính 1 lượt hạn mức. Dữ liệu kỹ thuật của dòng ghi thêm số lượt và mã tin từng lượt (để đối soát, theo dõi tương tác, đồng bộ trạng thái đã nhận / đã xem).
- Lượt 1 lỗi: chưa gửi gì, xử lý theo đúng chính sách của mã lỗi như hiện tại.
- Lượt 2 hoặc 3 (hoặc tệp ở lượt cuối) lỗi: **giao một phần**. Data đóng, không gửi lại, tính 1 lượt hạn mức. Dòng lịch sử ghi câu mới, đề xuất: **"Người nhận mới nhận được 1/3 lượt tin."** kèm lý do của Zalo. Câu này dựng trong hàm DB `aka_agent_engine_report_v1`, hiện chỉ biết hai kiểu "đã nhận ảnh chưa nhận chữ" và ngược lại, nên cần một migration thêm kiểu thứ ba.
- Bấm Tạm dừng / thoát app giữa hai lượt: dừng ngay, ghi giao một phần, không gửi lại.
- Tiến trình chiến dịch không in từng lượt, để không nhiễu.

### 5.2 Hạn giờ của bước gửi

Mỗi lần gửi chữ có hạn 90 giây; bước gửi hiện có hạn 150 giây (Desktop / App Server). Khi ô được tích, hạn bước cộng thêm 2 × (90 giây + thời gian nghỉ) để đủ chỗ cho 3 lượt. Trên Fly cộng thêm theo hạn chờ lệnh (210 giây mỗi lệnh).

### 5.3 Chống gửi trùng trên Fly

Worker Fly chống gửi trùng bằng khoá `chiến dịch : data : lượt chạy : tên bước`. Hiện mọi lần gửi chữ dùng chung tên bước `send_content`, nên gọi 3 lần sẽ chỉ gửi 1 tin thật mà lõi tưởng đã gửi 3. Vì vậy:

- Cổng Zalo thêm hàm tuỳ chọn `sendTextPart(…, stepKey)`; mỗi lượt một khoá riêng (`send_content_p1`, `send_content_p2`).
- **Lõi chỉ tách khi nơi chạy có hàm này.** Nơi chạy bản cũ không có thì gửi 1 tin như trước, không bao giờ rơi vào trường hợp "tưởng đã gửi 3".

### 5.4 Công tắc

Một dòng `auto_system_settings` `zalo.message_split`, ví dụ `{"audience":"admin_akabiz","enabled":true,"delayMinMs":2000,"delayMaxMs":5000}`:

- `audience` (`off` / `admin_akabiz` / `all`): ai thấy ô chọn trên form. Thiếu dòng = ẩn.
- `enabled: false`: tắt khẩn. Mọi nơi chạy gửi 1 tin như cũ kể cả chiến dịch đã tích, có hiệu lực trong vài phút, không cần phát hành app. Dùng khi Zalo bắt đầu chặn.

### 5.5 Bản app cũ và bộ chạy cũ

Ô chọn lưu ở `extra_settings.zaloMessageSplitEnabled`. Bản Desktop / App Server / Fly chưa có lõi mới, và các trường hợp còn chạy bộ cũ, bỏ qua khoá này và gửi 1 tin như trước. Không lỗi, không cần chặn ở DB.

## 6. Phạm vi

**Áp dụng** cho bước nhắn tin gửi thường của mọi loại chiến dịch Zalo: theo SĐT, thành viên nhóm, group thời gian thực, khách hàng cũ, đề xuất Zalo, bạn bè, sinh nhật, nhắn group. Cả nội dung cơ bản lẫn nội dung nâng cao (tách trên mục được chọn).

**Không áp dụng** (ô chọn ẩn):

- Gửi dạng chia sẻ (một tin chuyển tiếp cho 50 người, không tách được).
- Nội dung định dạng (in đậm, màu). Đợt 1 chưa làm vì phải cắt cả vùng định dạng; làm sau nếu anh cần.
- Lời mời kết bạn, tên gợi nhớ.
- SMS, Email, Facebook, Bot sự kiện, Bot từ khoá, Quy trình tự động.

## 7. Chỗ sửa

| Nơi | Việc |
|---|---|
| **akaAgent, lõi** `packages/campaign-engine` | Module tách lượt; bước `message` trong `zalo/messagePhone.ts` gửi các lượt đầu rồi chạy kế hoạch gửi hiện tại cho lượt cuối; kết quả giao một phần kiểu mới; hạn bước; đọc công tắc qua cổng |
| **akaAgent, Desktop / App Server** | `desktopZaloPort.ts` thêm `sendTextPart`; đọc dòng `zalo.message_split` (theo mẫu `zaloMediaSendSettings.ts`); build Desktop + App Server |
| **akaAgent, form Desktop** | Ô chọn ở `CampaignFormModal.tsx` và `CampaignAgentFormModal.tsx` (cạnh ô "Viết nội dung cho mỗi lượt chạy"), sửa nhanh nội dung, trang xem chiến dịch, xem trước nội dung hiện từng lượt |
| **akaAgentChatApi** | Chép lõi (`scripts/sync-campaign-engine.cjs`); `flyZaloPort.ts` thêm `sendTextPart` với khoá riêng từng lượt; hạn bước; đọc công tắc; deploy `worker` |
| **akaAgentWebApp** | `campaign-core` (module tách lượt, `campaignFormLogic.ts`, hợp đồng `runtimeOptions`); ô chọn ở `CampaignContentForm.tsx`, sửa nhanh, xem chiến dịch, xem trước; API trả công tắc. iOS: thêm công tắc ở `apps/mobile/.../Content.tsx`, phát hành ở bản iOS kế tiếp |
| **DB** | 1 migration: câu giao một phần kiểu mới trong `aka_agent_engine_report_v1` (dựng trên thân production lúc làm, kiểm md5) + dòng công tắc. Có `CREATE OR REPLACE FUNCTION` nên apply ngoài giờ làm việc. Không thêm bảng, cột |

## 8. Rủi ro với Zalo

1. **Mã 127 khi nhắn người lạ** (94% chiến dịch). Zalo hay từ chối tin thứ 2, thứ 3 gửi liền nhau cho người lạ. Khi bị: người đó chỉ nhận một phần, và thao tác "Nhắn tin người lạ" của tài khoản bị khoá 30 phút theo chính sách hiện tại. Tin có nhiều ảnh cộng thêm 3 lượt chữ thì rủi ro cao hơn nữa (mỗi ảnh trong album là một tin).
2. **Trần khoảng 30 tin chữ 1-1 trong 30 phút mỗi tài khoản** (cả bạn bè lẫn người lạ). Tin vượt trần bị Zalo bỏ lặng lẽ dù báo thành công. Tách 3 lượt thì mỗi tài khoản chỉ còn khoảng 10 người / 30 phút. Mặc định nhắn người lạ đang khoảng 10 người / 65 phút nên vừa đủ; chiến dịch đặt giới hạn cao hơn sẽ chạm trần.
3. **Nhắn group**: mã 221 (quá số lần gửi) tới sớm hơn vì mỗi group nhận 3 tin.

Cách giảm:

- Thử thật trước khi mở cho khách (mục 9), đo tỉ lệ lượt 2, lượt 3 bị từ chối theo khoảng nghỉ 3 / 10 / 30 giây.
- Form cảnh báo ngay dưới ô chọn khi cài đặt giới hạn × 3 vượt 30 tin / 30 phút, và khi nhắn người lạ kèm từ 2 tệp.
- Mở theo `audience`: admin akaBiz → tất cả. Có công tắc tắt khẩn.

## 9. Kiểm thử và thứ tự đưa lên

Kiểm thử:

- Module tách lượt: bộ ca cố định + chạy trên nội dung thật của chiến dịch (chỉ đọc) để soát các chỗ cắt lạ; so 3 bản chép bằng md5.
- Lõi: bài kiểm với Zalo giả cho từng trường hợp ở mục 4 và 5.1 (đủ lượt, lỗi lượt 1 / 2 / 3, lỗi tệp ở lượt cuối, tạm dừng giữa chừng, hết giờ, nơi chạy không có `sendTextPart`, công tắc tắt).
- Fly: 3 lượt ra 3 lệnh khác khoá; gọi lại cùng khoá không gửi lần hai.
- Migration: apply / gỡ trên Postgres cục bộ, so mọi câu giao một phần cũ không đổi.
- Form: bài kiểm giao diện Desktop và Web (tích, lưu, mở lại, ẩn khi chia sẻ / định dạng, cảnh báo).
- **Thử thật** bằng tài khoản thử của anh trên cả ba nơi chạy (Desktop, App Server, Fly): người lạ, bạn bè, group; có và không có ảnh.

Thứ tự:

1. Migration (ngoài giờ) + dòng công tắc `audience: off`.
2. Merge lõi + cổng; deploy ChatApi `worker`; build App Server + Desktop.
3. Deploy API / Web.
4. Thử thật với `admin_akabiz`, xem số đo.
5. Mở `all`. iOS theo bản phát hành kế tiếp.

## 10. Đã chốt (10/12/2026, anh đồng ý đề xuất)

1. **Câu cho khách**: nhãn ô "Mỗi tin gửi thành nhiều lượt, tối đa 3 lượt" (lời anh); dòng gợi ý dưới ô: "Nội dung được tách theo dấu chấm và gửi lần lượt thành tối đa 3 tin."; câu giao một phần: "Người nhận mới nhận được 1/3 lượt tin."
2. **Tin có từ 2 ảnh**: giữ "chữ 1 → chữ 2 → album → chữ 3" (đúng ý ảnh đi cùng lượt cuối, đề xuất), hay gửi hết chữ rồi mới gửi album?
3. **Dấu `?` và `!`**: em để chỉ dấu chấm. Anh muốn tính thêm thì báo.
4. **Nội dung định dạng**: đợt 1 ẩn ô (đề xuất), hay phải có ngay?
