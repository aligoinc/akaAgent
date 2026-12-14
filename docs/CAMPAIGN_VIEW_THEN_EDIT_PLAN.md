# Xem chiến dịch, bấm Sửa mới sửa, lưu mới tạm dừng — phương án bản 2 (07/12/2026)

Tình trạng: anh chốt sáu câu mục 12 theo đề xuất ngày 07/12/2026 ("Đồng ý theo đề xuất, thực thi cho đến khi xong"). Đã code Desktop + Web + V733 trên nhánh `claude/intelligent-babbage-0a09v3` của akaAgent và akaAgentWebApp, chưa merge, chưa apply V733, chưa build / deploy. Chi tiết, bài kiểm và việc còn lại ở mục 14.

## 1. Yêu cầu

- Menu Hành động của chiến dịch có thêm mục "Xem chiến dịch".
- Bấm vào: mở form chiến dịch, điền đủ thông tin, chỉ xem, không sửa được.
- Trong form có nút "Sửa". Bấm thì các ô sửa được.
- Bấm Lưu: so xem thông tin có đổi không. Có đổi thì hỏi khách có muốn sửa không và báo phải tạm dừng. Khách đồng ý thì tạm dừng, chờ xác nhận chiến dịch đã dừng, rồi lưu thông tin mới.
- Bổ sung 07/12: đánh giá ảnh hưởng tới luồng chạy chiến dịch, từ đó chọn luồng vừa gọn cho khách vừa không làm sai luồng chạy.

## 2. Hiện trạng (đọc code 07/12/2026)

| | Hôm nay |
|---|---|
| Muốn xem cấu hình | Chỉ có mục "Sửa". Chiến dịch đang chạy / chờ chạy bị hỏi "Chiến dịch này sẽ tạm dừng để bạn có thể sửa", đồng ý thì tạm dừng xong mới mở form. Tức xem cũng phải dừng. |
| Chiến dịch đã hoàn thành | Mục "Sửa" bị khoá, không có cách nào mở form để xem. |
| Lúc lưu | Không so có đổi hay không. Luôn hỏi "Trạng thái sau khi lưu" (Tạm dừng / Chờ xử lý, mặc định Tạm dừng) rồi ghi cả cấu hình. |

Chỗ nằm trong code:

- Desktop: mục "Sửa" ở [CampaignPanel.tsx:6228](../src/renderer/src/components/CampaignPanels/CampaignPanel.tsx), `handleEdit` gọi `campaignEdit.prepare` ([campaignEditFlow.ts](../src/shared/campaignEditFlow.ts): hỏi, tạm dừng, chờ, rồi mới trả cấu hình cho form). Hộp thoại ở [CampaignEditDialogView.tsx](../src/renderer/src/components/CampaignPanels/CampaignEditDialogView.tsx). Hợp đồng cũ: [CAMPAIGN_EDIT_PAUSE_CONFIRMATION.md](CAMPAIGN_EDIT_PAUSE_CONFIRMATION.md).
- Web: cùng cách làm (`apps/web/src/lib/campaignEditFlow.ts`, đường dẫn `/campaigns/:id/edit`). Riêng form Facebook trên Web đã mở không dừng, có dải "Tạm dừng để sửa" và khoá nút Lưu tới khi dừng.
- Lớp ghi: tiến trình chính Desktop chỉ ghi cấu hình khi chiến dịch đang "tạm dừng" và phiên bản cấu hình (`editVersion`) còn khớp ([campaignHandlers.ts:188](../src/main/ipc/handlers/campaignHandlers.ts)); API Web có `requireEditReady` + `configVersion` tương đương. Phương án này giữ nguyên lớp này.
- Form Desktop ([CampaignFormModal.tsx](../src/renderer/src/components/CampaignPanels/CampaignFormModal.tsx), 19.103 dòng) chưa có chế độ chỉ xem. Có sẵn hai thứ dùng lại được: hàm dựng dữ liệu sẽ lưu (`buildCampaignSaveBundleItems`) và việc khoá cả form bằng `inert` lúc đang lưu.

## 3. Ảnh hưởng tới luồng chạy

Nguồn: code bộ lập lịch Desktop / App Server, lõi engine ([runUnit.ts](../packages/campaign-engine/src/runUnit.ts)), các hàm DB trong `migrations/`, và hai câu đo chỉ đọc trên production 07/12. Em chưa chạy thử kịch bản nào. Code worker Fly (repo akaAgentChatApi) không có trong phiên này, phần Fly suy từ lõi dùng chung.

### 3.1 Lệnh tạm dừng tới bộ chạy thế nào

| Chiến dịch chạy ở đâu, bấm ở đâu | Trạng thái trong DB thành "tạm dừng" lúc nào | Bộ chạy biết lúc nào | Bấm chạy tiếp khi lượt cũ chưa xong |
|---|---|---|---|
| Chạy trên Desktop (Zalo QR / trình duyệt, Facebook, Email, SMS), bấm trên Desktop | Sau khi làm xong người / nhóm đang dở và lượt đã nhả. Yêu cầu dừng giữ trong RAM ([requestPauseCampaign](../src/main/services/campaignScheduler.ts)); đang nghỉ giữa hai người thì dừng trong 0,5 giây | Ngay | DB từ chối (`unit_lease_busy` / `runtime_busy`) |
| Zalo Server (VPS, Fly), bấm trên Desktop hoặc Web | Ngay. `aka_agent_set_zalo_server_campaign_status` chỉ đổi trạng thái, không xét lượt đang chạy | Ở lần nhận người kế tiếp, hoặc ở heartbeat (60 giây một lần trên VPS và Desktop) | DB cho chạy tiếp ngay |
| Chạy trên Desktop, bấm trên Web | Ghi thẳng DB (theo ghi chú V461 / V476, em chưa đọc lại hàm) | Như dòng trên | Web chặn theo dấu của bộ chạy cũ; lượt engine chỉ form Facebook Web mới xét |

Ba điều rút ra:

1. Bộ chạy đọc cấu hình một lần lúc mở lượt. Nội dung, tệp, các bước gửi và khoảng nghỉ nằm trong RAM tới hết lượt ([desktopEngineRunner.ts:256](../src/main/engineAdapters/desktopEngineRunner.ts)). Hạn mức, giờ dừng, chống gửi lặp thì DB xét ở mỗi lần nhận người, nên theo cấu hình mới ngay.
2. Lượt chỉ biết lệnh dừng nếu lúc nó hỏi DB (nhận người kế tiếp, heartbeat) chiến dịch vẫn còn "tạm dừng". Dừng rồi chạy tiếp trong vài giây thì lượt đang chạy không hề biết.
3. Trong lúc "tạm dừng", engine không ghi gì vào cấu hình: báo kết quả chỉ đổi dòng chiến dịch khi trạng thái còn "đang chạy" / "chờ xử lý", bước kết thúc lượt trả `campaign_control_won`, nhận người trả `campaign_paused`. Nên ghi cấu hình lúc đang dừng không bị bộ chạy chen vào.

### 3.2 Số đo (production, 24 giờ tới lúc đo 07/12, chỉ đọc)

Thời gian xử lý một người, hoặc một lô khi gửi dạng chia sẻ (engine):

| Nơi chạy | Loại | Số lượt | Trung vị | p90 | p99 |
|---|---|---|---|---|---|
| Desktop | Zalo | 50.162 | 3,1 giây | 7,8 giây | 26 giây |
| Desktop | Zalo gửi dạng chia sẻ | 14.699 | 59 giây | 81 giây | 7,7 phút |
| Desktop | Facebook | 27.001 | 28 giây | 92 giây | 4,1 phút |
| VPS | Zalo | 70.611 | 4,6 giây | 20 giây | 52 giây |
| VPS | Zalo gửi dạng chia sẻ | 4.042 | 2,6 phút | 4,8 phút | 8,5 phút |
| Fly | Zalo | 54.304 | 2,2 giây | 6,3 giây | 12 giây |
| Fly | Zalo gửi dạng chia sẻ | 4.168 | 1,8 phút | 1,9 phút | 3,4 phút |

Chiến dịch đang hoạt động (đang chạy + chờ xử lý): Facebook 1.462, Zalo Server 1.396, Zalo trên Desktop 923, SMS 63, Email 8. Khoảng nghỉ giữa hai lần gửi đang đặt (trung vị): Zalo 60 giây, Facebook 35 giây.

### 3.3 Đánh giá từng điểm

| # | Điểm | Hôm nay (dừng trước khi mở form) | Nếu chỉ dời việc dừng xuống lúc lưu (bản 1) | Bản 2 xử lý |
|---|---|---|---|---|
| 1 | Thời gian chiến dịch đứng | Suốt lúc form mở, tới khi khách lưu và chọn chạy tiếp | Vài giây quanh lúc lưu | Tốt hơn, giữ |
| 2 | Người đang gửi dở | Gửi xong bằng nội dung cũ | Như cũ | Báo khách: thay đổi áp dụng từ người kế tiếp |
| 3 | Lượt đang chạy gửi tiếp bằng cấu hình cũ | Bị che: khách sửa thường lâu hơn 60 giây nên lượt cũ kịp thấy lệnh dừng. Sửa nhanh (giới hạn, nội dung + media) trên Zalo Server có thể đã dính; em chưa đo | Zalo Server đang chạy: gần như luôn dính. Dừng → lưu → chạy tiếp mất 2–3 giây, lượt cũ không thấy, gửi tiếp nội dung cũ tới khi lượt tự kết thúc (hết người, chạm hạn mức, tới giờ dừng) | **Phải xử lý, mục 6** |
| 4 | Ghi đè lịch / dấu của bộ chạy | Không xảy ra (dừng rồi mới đọc) | Có thể, vì form đọc lúc chiến dịch còn chạy | Chỉ ghi các ô khách đã đổi (mục 5.5) |
| 5 | Nhịp nghỉ giữa hai lần gửi | Giữ được vì sửa lâu hơn khoảng nghỉ | Trên Desktop lệnh dừng cắt khoảng nghỉ; chạy tiếp ngay thì người kế tiếp có thể được gửi sớm hơn khoảng nghỉ đã đặt, một lần mỗi lần sửa | Desktop: lượt đầu sau khi sửa chờ đủ khoảng nghỉ (mục 5.6). Zalo Server: tự giữ theo cách 1 mục 6 |
| 6 | Chiến dịch nằm "tạm dừng" ngoài ý muốn | Có: mở form rồi đóng, hoặc lưu xong để mặc định "Tạm dừng" (em chưa đo được số lần) | Ít hơn; còn khi lệnh dừng đã gửi mà lưu lỗi, hoặc khách đóng form | Kiểm tra hết trước khi dừng; mặc định chạy tiếp; đóng form sau khi đã dừng thì hỏi chạy tiếp |
| 7 | Hàng đợi của tài khoản | Trong lúc dừng, chiến dịch khác của cùng tài khoản lấy lượt; chạy tiếp thì xếp sau | Như cũ, khoảng dừng ngắn hơn | Không đổi |
| 8 | Danh sách data trong form là bản lúc mở | Không ảnh hưởng | Không ảnh hưởng: form sửa không cập nhật hay tạo lại các dòng data đã có (`handleSave` chỉ làm việc đó khi tạo mới / nhân bản), nên không có đường gửi lại người đã gửi | Không đổi |
| 9 | Hạn mức, chống gửi lặp, chuỗi data lỗi | DB xét ở mỗi lần nhận người | Không đổi | Không đổi |

Điểm 3 là rủi ro chính. Khoảng 36% chiến dịch đang hoạt động là Zalo Server (1.396 / 3.852). Lỗ này có sẵn trong code hôm nay với mọi lần dừng rồi chạy tiếp nhanh; luồng cũ che nó bằng thời gian khách ngồi sửa.

## 4. Luồng đề xuất (bản 2)

```
Hành động → Xem chiến dịch
   đọc cấu hình mới nhất (không tạm dừng) → form ở chế độ XEM, mọi trạng thái đều xem được
        ▼
   bấm "Sửa" (ẩn khi chiến dịch đã hoàn thành)
   đọc lại cấu hình một lần → chế độ SỬA, vẫn chưa tạm dừng
        ▼
   bấm "Lưu chiến dịch"
   1. kiểm tra hợp lệ (mọi bước kiểm tra sẵn có): sai thì báo, chưa dừng gì
   2. so với lúc bấm "Sửa": không đổi → "Chưa có thay đổi nào để lưu", xong
   3. một hộp hỏi duy nhất:  [Không]  [Lưu, để tạm dừng]  [Lưu và chạy tiếp]
      (mặc định theo trạng thái trước khi sửa: đang chạy / chờ chạy → chạy tiếp; đang tạm dừng → để tạm dừng)
   4. tạm dừng → chờ DB báo "tạm dừng"
        - chạy trên Desktop: sau khi làm xong người / nhóm đang dở
        - Zalo Server: ngay
   5. đọc lại cấu hình → chỉ ghi các ô khách đã đổi (lớp ghi vẫn kiểm "tạm dừng" + phiên bản)
   6. chạy tiếp ngay nếu khách chọn; lượt cũ tự kết thúc sau người đang gửi dở, lượt mới dùng cấu hình mới
```

Khách chờ bao lâu ở bước 4–6:

| Trường hợp | Thời gian |
|---|---|
| Chiến dịch đang chờ chạy (không trong lượt), mọi nơi chạy | 1–2 giây |
| Đang chạy trên Desktop, Zalo | Thường dưới 10 giây (đang nghỉ thì dừng ngay; đang gửi thì p90 7,8 giây) |
| Đang chạy trên Desktop, Facebook | Chờ xong nhóm / người đang làm: trung vị 28 giây, p90 92 giây, p99 khoảng 4 phút. Hôm nay cũng chờ đúng khoảng này, nhưng trước khi form mở |
| Đang chạy trên Desktop, gửi dạng chia sẻ | Chờ hết lô, khoảng 1 phút |
| Zalo Server (VPS, Fly) | 1–2 giây theo cách 1 mục 6; tới khoảng 1 phút theo cách 2 |

## 5. Thiết kế trên Desktop

### 5.1 Menu và mở form

- Thêm mục "Xem chiến dịch" ngay trên mục "Sửa". Bật với mọi trạng thái.
- Mở bằng `requireCampaignConfig` (đọc một lần, như Nhân bản đang làm), không qua `campaignEdit.prepare`.
- `CampaignFormModal` nhận thêm `initialMode: 'view' | 'edit'`. Tạo mới, nhân bản, nháp không đổi.
- Tiêu đề form: "Xem chiến dịch", sau khi bấm Sửa thành "Sửa chiến dịch". Chân form ở chế độ xem: "Đóng" và "Sửa". Ở chế độ sửa: như hôm nay.
- Form sửa dùng `CampaignFormModal`. `CampaignAgentFormModal` chỉ dùng cho tạo mới và nháp nên không cần sửa.

### 5.2 Chỉ xem: ba lớp chặn

Form có vài trăm ô nằm rải trong một tệp 19 nghìn dòng mà gần chục nhánh khác đang sửa. Gắn `disabled` cho từng ô thì dễ sót và dễ xung đột khi gộp nhánh. Em đề xuất chặn theo lớp, sửa ít dòng trong tệp form:

1. **Lớp giao diện, mặc định chặn.** Bọc phần thân form bằng một khung chặn (thành phần mới, khoảng 100 dòng): bắt sự kiện ở pha đầu (bấm, gõ, dán, kéo thả, mở danh sách chọn) và bỏ qua hết, trừ phần tử có đánh dấu cho phép. Chỉ đánh dấu cho phép các nút điều hướng: thanh các bước bên trái, tiêu đề mục thu gọn / mở rộng, các thẻ trong mục nội dung, chuyển trang của bảng data, nút xem trước. Bôi đen và chép chữ vẫn được. Quên đánh dấu một nút thì khách chỉ không bấm được nút đó (lỗi nhìn thấy, không nguy hiểm); không có chiều ngược lại.
2. **Lớp trạng thái.** Bấm "Sửa" thì đọc lại cấu hình một lần. Khớp bản đang hiện thì giữ form, lệch thì nạp lại form theo bản mới. Mốc để so "có đổi không" chụp ngay sau bước này.
3. **Lớp ghi.** Ở chế độ xem không có nút Lưu, `handleSave` và lưu nháp thoát ngay. Các nút có hiệu lực ngay trong form (Tắt / Bật lại / Bỏ ở "đưa khách vào nhóm", tạo Nhóm data, tải tệp lên thư viện, ô AI "aka Cài đặt", Quét data, sửa nhóm loại trừ) bị lớp 1 chặn. Lớp ghi ở tiến trình chính không đổi.

Hiển thị: ô nhập nền xám nhạt, nút không dùng được thì mờ, đầu form có một dòng báo đang ở chế độ xem.

### 5.3 So "có đổi không"

- Mốc: dữ liệu sẽ lưu, dựng bằng đúng các hàm lúc lưu (`buildCampaignSaveBundleItems` và các phần lưu kèm: đồng bộ Nhóm data, đưa khách vào nhóm, chiến dịch liên kết, danh sách data đã xoá), chụp lúc vào chế độ sửa. Lúc bấm Lưu dựng lại rồi so (sắp khoá JSON trước khi so).
- Không so thẳng với bản ghi trong DB: lúc lưu form tự chuẩn hoá và thêm giá trị mặc định cho chiến dịch cũ, so với DB sẽ báo "có đổi" dù khách chưa đụng gì.
- So đặt sau mọi bước kiểm tra hợp lệ và các hộp hỏi sẵn có, nên chiến dịch chỉ bị tạm dừng khi lần lưu chắc chắn đi tiếp được.

### 5.4 Hộp hỏi và tạm dừng lúc lưu

- Một hộp hỏi thay cho hai hộp hôm nay ("Tạm dừng để sửa?" lúc mở và "Trạng thái sau khi lưu" lúc lưu). Ba nút: "Không", "Lưu, để tạm dừng", "Lưu và chạy tiếp". Nút mặc định đưa chiến dịch về đúng trạng thái trước khi sửa.
- Thêm vào `CampaignEditFlow` bước `pauseForSave`: dùng lại phần đã có (gửi lệnh tạm dừng, chờ tới khi đọc lại thấy "tạm dừng", nút "Kiểm tra lại" / "Hủy chờ", không có đồng hồ tự hỏi).
- "Hủy chờ" không rút lại lệnh tạm dừng (như hôm nay). Form nhớ "chiến dịch do form này dừng"; khách đóng form mà chưa lưu thì hỏi có cho chạy tiếp không.
- Chiến dịch đang tạm dừng sẵn: không có bước dừng, hộp hỏi chỉ còn chọn trạng thái sau khi lưu.

### 5.5 Chỉ ghi các ô khách đã đổi

Chiến dịch còn chạy trong lúc khách sửa, và bộ chạy có ghi vào các cột cấu hình: dời `schedule` (bảo trì đầu ngày, hết một khung giờ, lặp lại), ghi dấu đã lấy danh sách vào `extra_settings` (`zaloFriendDataMaterializedAt`…). Hôm nay form gửi cả `schedule` và nguyên khối `extra_settings`; ghi đè bản cũ của form lên thì mất dấu của bộ chạy (có thể lấy lại danh sách và gửi lại) hoặc kéo lịch về ngày cũ.

Cách làm: sau khi chiến dịch đã tạm dừng, đọc lại cấu hình rồi so ba bản: B (lúc bấm Sửa), U (form lúc lưu), D (DB sau khi dừng).

- Ô khách không đổi (U = B): không gửi. DB giữ giá trị đang có, kể cả lịch bộ chạy vừa dời và dấu đã lấy danh sách.
- Ô khách đổi, DB không đổi (D = B): ghi giá trị của khách.
- Ô cả hai cùng đổi, khác nhau: không lưu. Báo khách, nạp lại form theo bản mới (chiến dịch đang tạm dừng nên lần sửa lại không lệch nữa). Chỉ còn gặp khi phiên khác sửa đúng ô đó, hoặc khách sửa lịch đúng lúc bộ chạy dời lịch.
- `extra_settings` so theo từng khoá cấp một; khối được ghi = khối của D cộng các khoá khách đổi.
- Lớp ghi không đổi: gửi `editVersion` của D; tiến trình chính vẫn kiểm "tạm dừng", phiên bản và `updated_at`.

Phần này là một hàm thuần (ba bản vào, phần cần ghi hoặc danh sách ô xung đột ra), kiểm thử riêng được.

### 5.6 Chạy tiếp và nhịp nghỉ

- Chọn "Lưu và chạy tiếp": gửi lệnh chạy tiếp ngay sau khi ghi xong. Giữ phần "Thử lại hoàn tất" như hôm nay khi bước này lỗi.
- Trên Desktop, lệnh dừng cắt khoảng nghỉ đang chạy dở. Để người kế tiếp không bị gửi sớm, bộ lập lịch nhớ (trong RAM) "chiến dịch này không chạy trước lúc T", với T = lần gửi cuối + khoảng nghỉ của chiến dịch. Tắt app thì mất mốc này, như mọi lần mở lại app hôm nay.
- Zalo Server theo cách 1 mục 6: lượt cũ nghỉ đủ rồi mới kết thúc, nên không cần gì thêm.

### 5.7 Các lối mở form sửa khác

- Mục "Sửa" trong menu, nút sửa lịch từ Chẩn đoán / Hỏi đáp, mở form từ Nhóm data: em đề xuất đi chung luồng mới, mở thẳng ở chế độ sửa, tạm dừng lúc lưu (câu 2 mục 12).
- Sửa nhanh ("Cập nhật giới hạn gửi", "Cập nhật nội dung + media") và nút sửa chiến dịch liên quan nằm bên trong form: giữ nguyên dừng trước ở đợt này. Cách 1 mục 6 vá luôn điểm 3 mục 3.3 cho các lối này mà không phải sửa giao diện.

## 6. Bảo đảm lượt cũ kết thúc trước khi cấu hình mới chạy

Áp dụng cho Zalo Server (VPS, Fly) và chiến dịch Desktop điều khiển từ Web. Chiến dịch chạy trên Desktop, bấm trên Desktop đã được bảo đảm sẵn (dòng 1 bảng 3.1).

**Cách 1: DB tự kết thúc lượt cũ (em đề xuất).**

- DB ghi mốc mỗi lần chiến dịch chuyển sang "tạm dừng" (trigger trên `auto_campaigns`, chỉ chạy khi trạng thái đổi).
- `aka_agent_engine_claim_target_v1`: lượt đang giữ chỗ từ trước mốc đó thì lần nhận người kế tiếp trả `campaign_paused`, kể cả khi chiến dịch đã được cho chạy tiếp. Lõi mọi bản đã xử lý `campaign_paused`: kết thúc lượt, nhả chỗ ([runUnit.ts:1138](../packages/campaign-engine/src/runUnit.ts)). Lượt mới giữ chỗ sau mốc nên chạy bình thường và đọc cấu hình mới. Mốc giữ chỗ của lượt (`acquired_at`) không đổi qua các lần nhận người nên so được.
- App không phải chờ: lưu xong chạy tiếp ngay. Lượt cũ gửi xong người đang dở, nghỉ đủ khoảng nghỉ, rồi kết thúc ở lần nhận người kế tiếp; nhịp nghỉ giữ nguyên.
- Có hiệu lực với mọi bản app đang chạy engine (Desktop từ 9.6.0, App Server, Fly) ngay khi apply, và vá luôn điểm 3 cho sửa nhanh và nút Tạm dừng / Tiếp tục bấm tay.
- Giá: một migration sửa hàm nhận người (hàm được gọi nhiều nhất; apply ngoài giờ làm việc, chạy bộ kịch bản engine trước). Mốc đặt ở cột mới trên `auto_campaigns`: hàm nhận người đã đọc sẵn dòng này nên không thêm lượt đọc; hàm tính phiên bản cấu hình của Web liệt kê cột tường minh nên không bị ảnh hưởng. Không ghi mốc lên dòng lease vì dễ khoá chéo với bước báo kết quả.
- Chưa phủ: bộ chạy cũ (tài khoản Facebook "chạy ngẫu nhiên", Email, SMS / gọi tự động) khi điều khiển từ Web.
- Phải làm trước khi viết: đọc worker Fly xem nó làm gì khi lượt kết thúc với `campaign_paused` mà trạng thái DB đã là "chờ xử lý".

**Cách 2: app chờ lượt cũ nhả rồi mới chạy tiếp.**

- Sau khi ghi, app chỉ gửi lệnh chạy tiếp khi không còn lượt nào giữ chiến dịch. Web: API đọc lease (form Facebook Web đang làm vậy). Desktop: cần một hàm DB chỉ đọc mới, vì Desktop không đọc được bảng lease.
- Khách chờ thêm tới khoảng 1 phút (tới heartbeat kế) mỗi lần sửa chiến dịch Zalo Server đang chạy.
- Đóng app / tab trong lúc chờ thì chiến dịch nằm "tạm dừng" với cấu hình mới. Web không có cách tự chạy tiếp sau đó.
- Lượt cũ dừng ở heartbeat nên khoảng nghỉ bị cắt, phải làm thêm phần giữ nhịp cho Zalo Server.
- Không sửa hàm nhận người.

## 7. Thiết kế trên Web

Cùng luồng, cùng câu chữ.

- Menu Hành động thêm "Xem chiến dịch" → `/campaigns/:id/view` (`CampaignFormPage mode="view"`), form Facebook → `/campaigns/facebook/:id/view`. Nút "Sửa" chuyển sang `/campaigns/:id/edit`.
- `/campaigns/:id/edit` không còn tạm dừng lúc mở (nếu anh chọn câu 2 phương án A); tạm dừng lúc lưu bằng bước `pauseForSave` trong `apps/web/src/lib/campaignEditFlow.ts` (tệp này và bản Desktop giữ giống nhau như hiện nay).
- Form Facebook Web: bỏ dải "Tạm dừng để sửa", dùng chung hộp hỏi lúc lưu.
- Chỉ ghi các ô đã đổi: làm ở Web như Desktop (hàm thuần đặt trong gói dùng chung, Desktop chép lại).
- API: `PATCH` vẫn đòi `requireEditReady` và so `configVersion`. Cách 1 mục 6 thì API không đổi; cách 2 thì thêm phần đọc lease.
- Chiến dịch "[Quy trình] …" và chiến dịch Facebook mà form Web chưa dựng được: xem được nếu form dựng được, không có nút Sửa (giữ luật hiện nay).
- iOS: em chưa xem, không nằm trong phương án này.

## 8. Trường hợp biên

| Trường hợp | Xử lý |
|---|---|
| Chiến dịch đã hoàn thành | Xem được, không có nút Sửa (giữ luật "đã hoàn thành không sửa"). |
| Chiến dịch bị xoá / đổi trạng thái lúc đang xem | Chế độ xem là ảnh chụp lúc mở. Bấm Sửa thì đọc lại, không còn sửa được thì báo. |
| Bấm Lưu khi không đổi gì | Báo chưa có thay đổi, không ghi, không tạm dừng. |
| Sai dữ liệu (thiếu nội dung, ngày kết thúc đã qua…) | Báo lỗi trước, chưa hỏi, chưa dừng. |
| Khách chọn "Không" ở hộp hỏi | Về form, các ô đã sửa còn nguyên, chiến dịch chạy tiếp. |
| Tạm dừng lỗi hoặc chờ lâu | Như hôm nay: báo lỗi + "Thử lại", hoặc "Kiểm tra lại" / "Hủy chờ". |
| Đã dừng nhưng ghi lỗi, hoặc hủy chờ rồi đóng form | Hỏi có cho chiến dịch chạy tiếp không (lệnh dừng đã gửi). |
| Ô khách sửa vừa bị đổi ở nơi khác | Không lưu, nạp lại form (mục 5.5). |
| Đã ghi cấu hình nhưng bước sau lỗi | Giữ "Thử lại hoàn tất" như hôm nay. |
| Chạy tiếp xong chưa thấy gửi | Bình thường: lượt cũ đang nghỉ nốt, hoặc chiến dịch khác của cùng tài khoản đang giữ lượt. Nút "Lý do đang chờ" giải thích như hôm nay. |

## 9. Câu cho khách (bản nháp, chờ anh duyệt)

| Chỗ | Câu |
|---|---|
| Menu | Xem chiến dịch |
| Tiêu đề form | Xem chiến dịch / Sửa chiến dịch |
| Dòng đầu form, chế độ xem | Bạn đang xem chiến dịch. Bấm "Sửa" để thay đổi thông tin. |
| Dòng đầu form, chế độ sửa, chiến dịch chưa dừng | Chiến dịch đang {chạy / chờ chạy}. Khi bạn lưu thay đổi, chiến dịch sẽ tạm dừng trong giây lát để cập nhật. |
| Lưu khi không đổi | Chưa có thay đổi nào để lưu. |
| Hộp hỏi lúc lưu, chiến dịch đang chạy | Tiêu đề: Lưu thay đổi. Nội dung: Chiến dịch đang chạy và sẽ tạm dừng trong giây lát để lưu. Người đang gửi dở vẫn nhận nội dung cũ, thay đổi áp dụng từ người kế tiếp. Nút: Không / Lưu, để tạm dừng / Lưu và chạy tiếp |
| Hộp hỏi lúc lưu, chiến dịch đang chờ chạy | Tiêu đề: Lưu thay đổi. Nội dung: Chiến dịch đang chờ chạy và sẽ tạm dừng trong giây lát để lưu. Nút như trên |
| Hộp hỏi lúc lưu, chiến dịch đang tạm dừng | Tiêu đề: Lưu thay đổi. Nội dung: Bạn muốn chiến dịch ở trạng thái nào sau khi lưu? Nút: Không / Lưu, để tạm dừng / Lưu và chạy tiếp |
| Đang chờ | Đang chờ chiến dịch làm xong việc đang dở rồi tạm dừng… |
| Lưu xong | Đã lưu thay đổi. Chiến dịch chạy tiếp. / Đã lưu thay đổi. Chiến dịch đang tạm dừng. |
| Ô khách sửa vừa bị đổi ở nơi khác | Phần bạn sửa vừa được thay đổi ở nơi khác. Form đã tải lại thông tin mới, bạn vui lòng sửa lại. |
| Đóng form sau khi đã dừng mà chưa lưu | Chiến dịch đang tạm dừng. Bạn có muốn cho chiến dịch chạy tiếp không? Nút: Để tạm dừng / Chạy tiếp |

## 10. Đổi và không đổi

Đổi:

- Desktop: form (chế độ xem), `CampaignEditFlow` (bước lưu), hàm ghép ô đã đổi, bộ lập lịch (mốc "không chạy trước lúc T" trong RAM). Cần build.
- Web: form, `campaignEditFlow`, hàm ghép. Cần deploy.
- DB, nếu anh chọn cách 1 mục 6: một migration (cột mốc, trigger, sửa `aka_agent_engine_claim_target_v1`). Cách 2: một hàm chỉ đọc cho Desktop, API Web thêm đọc lease.

Không đổi:

- Luật "chỉ ghi cấu hình khi chiến dịch đã tạm dừng và phiên bản còn khớp" ở tiến trình chính Desktop và API Web.
- Lệnh tạm dừng / chạy tiếp, hạn mức, chống gửi lặp, cổng bảo trì đầu ngày.
- Không IPC mới, không thêm đồng hồ hỏi DB.
- Tạo mới, nhân bản, nháp, sửa nhanh, Thêm data.
- Bản app cũ không bị ảnh hưởng. Desktop và Web phát hành độc lập được; migration cách 1 apply trước hay sau đều được.

## 11. Kiểm thử

1. Máy trạng thái: mở rộng `scripts/campaign-edit-flow-smoke.cjs` cho bước lưu (đang chạy / chờ chạy / đã dừng, ba nút, tạm dừng lỗi, hủy chờ, phản hồi về muộn, đổi phiên đăng nhập).
2. Chế độ xem không ghi gì: trên form thật (Electron, IPC giả, theo `scripts/run-campaign-edit-ui-smoke.cjs`), bấm và gõ vào mọi ô của mọi loại chiến dịch; số lệnh ghi phải bằng 0 và giá trị hiển thị không đổi. Các nút điều hướng phải bấm được.
3. So thay đổi, không báo nhầm: lấy mẫu cấu hình chiến dịch thật (chỉ đọc, để ngoài repo), mở rồi lưu ngay phải ra "không đổi" với mọi mẫu.
4. So thay đổi, không bỏ sót: đổi lần lượt từng nhóm ô (tên, tài khoản, lịch, giới hạn, nội dung, media, loại trừ, tag, Nhóm data, đưa khách vào nhóm…) phải ra "có đổi".
5. Ghép ô đã đổi: sinh ngẫu nhiên ba bản B / U / D trên mẫu cấu hình thật; bộ chạy dời lịch, ghi dấu đã lấy danh sách, phiên khác sửa nội dung. Không ca nào mất dấu của bộ chạy, không ca nào mất ô khách đổi, xung đột thì không ghi.
6. Luồng chạy (cách 1 mục 6): thêm vào bộ kịch bản engine (`scripts/engine-v2-scenarios/`) ca "dừng → lưu → chạy tiếp" rơi vào lúc lượt đang gửi và lúc đang nghỉ, trên Desktop, `server`, Fly. Bất biến: sau mốc lưu không ai nhận nội dung cũ trừ người đang gửi dở; không gửi trùng; hai lần gửi liền nhau không gần hơn khoảng nghỉ; chiến dịch không kẹt. Chạy trên hàm hiện tại phải hỏng ở bất biến đầu.
7. Trọn đường với tiến trình chính thật + Supabase HTTP giả (`campaign-edit-version-smoke.cjs`, `campaign-edit-save-retry-smoke.cjs`): xem → sửa → lưu → tạm dừng → ghi → chạy tiếp; kiểm thứ tự lệnh và số lần đọc. Thêm ca lưu ngay sau lệnh dừng trong lúc người đang gửi dở báo kết quả.
8. Web: bài tương ứng (`CampaignEditFlow.test.ts`, `CampaignFormPage.test.tsx`, Playwright `campaign-edit-flow.spec.ts`), thêm form Facebook.
9. Chạy lại bộ kiểm cũ của luồng sửa, hai typecheck, build.

## 12. Câu chờ anh chốt

1. **Phạm vi.** Làm Desktop và Web cùng đợt (em đề xuất), hay Desktop trước?
2. **Mục "Sửa" cũ trong menu.** (A) Giữ, mở thẳng form ở chế độ sửa và cũng dừng lúc lưu: một luồng duy nhất (em đề xuất). (B) Giữ nguyên dừng trước khi mở. (C) Bỏ, chỉ còn "Xem chiến dịch".
3. **Bảo đảm lượt cũ kết thúc (mục 6).** Cách 1: DB tự kết thúc, có một migration sửa hàm nhận người, khách không phải chờ (em đề xuất). Cách 2: app chờ, không đụng hàm nhận người, khách chờ tới khoảng 1 phút với Zalo Server.
4. **Lúc ghi (mục 5.5).** (A) Chỉ ghi các ô khách đã đổi (em đề xuất). (B) Ghi cả cấu hình như hôm nay; cấu hình lệch thì chặn, nạp lại, khách nhập lại.
5. **Hộp hỏi lúc lưu.** (A) Một hộp ba nút, mặc định đưa chiến dịch về trạng thái trước khi sửa (em đề xuất). (B) Giữ hai bước như hôm nay, mặc định "Tạm dừng" sau khi lưu.
6. **Câu cho khách** ở mục 9: anh duyệt hoặc sửa.

Em tự chọn nếu anh không có ý kiến khác: sửa nhanh giữ dừng trước ở đợt này; Desktop giữ nhịp nghỉ sau khi sửa (mục 5.6).

## 13. Thứ tự làm (sau khi anh chốt)

1. Cách 1 mục 6: đọc worker Fly, viết migration + ca kịch bản engine, apply ngoài giờ làm việc. Làm trước và độc lập được, vì nó vá lỗ đang có.
2. Desktop: bước lưu trong `CampaignEditFlow` + hàm ghép ô đã đổi + bài kiểm.
3. Desktop: chế độ xem (khung chặn, nút Sửa, menu) + bài "bấm mọi ô".
4. Desktop: nối so thay đổi, hộp hỏi, tạm dừng, ghi, chạy tiếp, giữ nhịp nghỉ + bài mẫu thật.
5. Web: cùng các bước, thêm form Facebook.
6. Chạy thử trên app dev với tổ chức 1 (chiến dịch thử đang chạy thật, cả Zalo Server) trước khi mở PR.

## 14. Tình trạng code (07/12/2026)

Anh chốt cả sáu câu mục 12 theo đề xuất: Desktop + Web cùng đợt; mục "Sửa" cũ mở thẳng form ở chế độ sửa, tạm dừng lúc lưu; cách 1 mục 6 (V733); chỉ ghi ô khách đổi; một hộp hỏi ba nút; câu mục 9 dùng nguyên văn. Em tự chọn: sửa nhanh ("Cập nhật giới hạn gửi", "Cập nhật nội dung + media") giữ dừng trước; Desktop giữ nhịp nghỉ trong RAM sau khi chạy tiếp.

Nhánh `claude/intelligent-babbage-0a09v3` ở cả hai repo, chưa merge.

### 14.1 DB: V733 (đã apply 08/12/2026: p1 08:49 VN, p2 16:46 VN bằng bản gọn `migrations/tests/migration_v733_campaign_pause_marker_p2_paste.sql`; [biên nhận](../migrations/snapshots/campaign-pause-marker-v733/apply-receipt.json))

- [p1](../migrations/migration_v733_campaign_pause_marker_p1.sql): cột `auto_campaigns.last_paused_at` + trigger `BEFORE UPDATE OF status` ghi mốc khi chiến dịch chuyển sang "tạm dừng". [p2](../migrations/migration_v733_campaign_pause_marker_p2.sql): `aka_agent_engine_claim_target_v1` (dựng trên thân V722, md5 `c3f83e2a…`) và bước nhận lô trả `campaign_paused` cho lượt giữ chỗ từ trước mốc. [Gỡ](../migrations/rollback_v733_campaign_pause_marker.sql). Sinh bằng `node scripts/build-v733-sql.cjs`.
- Worker Fly (ChatApi `flyEngineRunner.ts`) xếp `campaign_paused` vào nhóm "DB đã đặt trạng thái", không hoãn: lượt kế nhận lại ngay với cấu hình mới. Lõi mọi bản đã xử lý `campaign_paused`.
- Kiểm: `scripts/campaign-pause-marker-v733-smoke.cjs`; bộ kịch bản engine `SCENARIO_V733=1` (S17: dừng → lưu → chạy tiếp khi lượt đang chạy, trên `fly` và `desktop`: lượt cũ kết thúc, sau lúc lưu chỉ gửi nội dung mới, không gửi trùng; mốc chỉ ghi khi chuyển sang "tạm dừng"; lượt giữ chỗ trước mốc thì nhận lô / nhận người trả `campaign_paused`).
- ALTER TABLE + thay thân claim làm PostgREST nạp lại schema: apply ngoài giờ làm việc, khi anh yêu cầu. Số V733 còn trống trên sổ production lúc 18:3x VN 07/12.

### 14.2 Phần dùng chung

- Hàm ghép ba bản `mergeCampaignEdit` + `campaignEditFallbackBase` (mốc thay thế khi form không dựng được P0: cấu hình lúc vào sửa, riêng khoá `extraSettings` bộ chạy tự ghi lấy theo P1 để không bao giờ đè giá trị bộ chạy): WebApp `packages/control-api/src/campaignEditMerge.ts`, chép nguyên văn sang [src/shared/campaignEditMerge.ts](../src/shared/campaignEditMerge.ts). Ô / khoá bộ chạy tự ghi: `schedule` và 13 khoá `extraSettings` (vị trí xoay vòng, chiến dịch con đã tạo, dấu đã lấy danh sách).
- `CampaignEditFlow.prepareSave(id, { priorStatus, status?, signal })`: hộp hỏi lúc lưu (bỏ qua khi đã chọn trạng thái ở nơi khác, như hộp Xem lại của Form 2) → tạm dừng nếu chưa dừng → chờ "tạm dừng" → trả bản đọc lại (D). WebApp `apps/web/src/lib/campaignEditFlow.ts` = [src/shared/campaignEditFlow.ts](../src/shared/campaignEditFlow.ts) (smoke so nguyên văn cả hai tệp).
- Mốc P0: dựng lại sau mỗi lần vẽ (gom 250 ms) tới khi khách đụng vào form. Hẹn giờ chỉ yêu cầu vẽ lại, mốc chụp trong lần vẽ đó (lúc hẹn giờ chạy có thể còn thay đổi đã đặt mà chưa vẽ: bài kiểm Web gặp khi phần đồng bộ Nhóm data vừa nạp). Khách đụng form trước khi kịp chụp thì chụp ngay theo trạng thái lúc đó. Bấm Lưu khi chưa có mốc và chưa đụng form: coi như chưa đổi.

### 14.3 Desktop

- Menu Hành động "Xem chiến dịch" ([CampaignPanel.tsx](../src/renderer/src/components/CampaignPanels/CampaignPanel.tsx)), mọi trạng thái; mục "Sửa" mở thẳng form, không tạm dừng.
- [CampaignFormModal.tsx](../src/renderer/src/components/CampaignPanels/CampaignFormModal.tsx): `initialMode` xem / sửa, khung chặn [campaignFormModeGuard.ts](../src/renderer/src/components/CampaignPanels/campaignFormModeGuard.ts) (mặc định chặn, chỉ cho `data-view-allow` và phần điều hướng), nút Sửa đọc lại cấu hình (lệch phiên bản thì nạp lại form + câu báo), lưu: so P0 / P1 → `prepareSave` → ghép B / P1 / D → chỉ ghi ô đã đổi bằng `editVersion` của D; xung đột thì nạp lại form; đóng form khi form đã dừng chiến dịch mà chưa lưu thì hỏi chạy tiếp.
- Giữ nhịp: lõi trả `paceRemainingMs` khi lượt bị dừng trước / giữa khoảng nghỉ; bộ lập lịch không nhận lượt mới cho chiến dịch đó tới hết phần nghỉ (`enginePaceHolds`, RAM). Bộ kịch bản S10c.
- Lõi `packages/campaign-engine` đổi (`runUnit.ts`): đã chép sang ChatApi `dev` qua aligoinc/akaAgentChatApi#253 (08/12/2026, `f136c282`); Fly chưa dùng `paceRemainingMs`, nên không cần deploy `worker`.

### 14.4 Web

- Đường dẫn `/campaigns/:id/view` và `/campaigns/facebook/:id/view`; mục "Xem chiến dịch" trong menu (WebApp `apps/web/src/features/CampaignsPage.tsx`). `/campaigns/:id/edit` không tạm dừng lúc mở.
- `CampaignFormPage`: chế độ xem cho Form 1 và Form 2 (khung chặn `apps/web/src/features/campaignFormModeGuard.ts`, dòng báo, chân form Đóng / Sửa), cùng luồng lưu như Desktop; bản so dựng bằng `campaignEditBody` / `campaignConfigEditBody` (WebApp `packages/campaign-core/src/campaignEditBody.ts`); ghi bằng `controlApi.patchCampaignEdit` (PATCH chỉ các ô đổi, `requireEditReady` + `updatedAt` + `configVersion` của D). Đổi riêng đồng bộ Nhóm data / đưa khách vào nhóm thì chỉ gọi route riêng, không ghi cấu hình.
- Form Facebook Web: bỏ dải "Tạm dừng để sửa"; xem / sửa / lưu như trên, ghép ở mức giá trị form (`extraKey` không dùng), đọc lại bản ghi form sau khi dừng. Luồng riêng `facebookCampaignEdit` (WebApp `apps/web/src/lib/facebookCampaignEdit.ts`) đọc chiến dịch qua API của form Facebook (`/facebook-campaign-form/campaigns/:id`), không qua `/campaigns/:id?view=config` (đường đó chỉ trả chiến dịch Facebook khi phiên được xem chiến dịch Facebook); `CampaignEditDialogs` hiện hộp hỏi cho cả hai luồng.
- API không đổi (PATCH đã là cập nhật từng phần).
- Bỏ chặn cũ ở bước lưu: form sửa từ chối lưu chiến dịch "đang chạy" (luồng cũ chỉ mở form sau khi đã dừng, bài kiểm đơn vị không bắt được vì dữ liệu giả của bài đổi "đang chạy" thành "chờ xử lý"; bài Playwright tìm ra). Nay chỉ chặn chiến dịch đã hoàn thành / lỗi, câu báo đổi thành `Chỉ có thể sửa chiến dịch đang "Chờ chạy", "Đang chạy" hoặc "Tạm dừng".` (câu mới, chưa duyệt).

### 14.4a Đổi hành vi cần biết

Lưu bản sửa không còn ghi các giá trị form tự chuẩn hoá khi khách không đổi ô đó (đúng nguyên tắc mục 4 / mục 11.3), vì bản so P0 đã chứa giá trị chuẩn hoá. Ba chỗ bài kiểm cũ dựa vào việc "lưu là ghi lại cả form":

- Chiến dịch chạy bằng Nhóm data mà cấu hình còn bật nhiều khung giờ / làm mới data (form ẩn hai ô này): trước đây mở form rồi lưu thì ghi về tắt, nay giữ nguyên trong DB. Bộ chạy cũ vẫn đọc `multiDailyTimeSlotsEnabled` không xét nguồn data ([campaignScheduler.ts:3076](../src/main/services/campaignScheduler.ts:3076)), như với mọi chiến dịch chưa từng được mở lưu. Form tạo mới và form sửa khi khách đổi nguồn data vẫn ghi giá trị tắt (P1 khác P0).
- Chiến dịch nhập từ akaBiz có tag không còn (form hiện tắt): không ghi về tắt; bộ chạy gặp tag không có thì ghi "Tag Zalo không tồn tại" ([auxiliary.ts:137](../packages/campaign-engine/src/zalo/auxiliary.ts:137)), như trước khi khách mở form.
- Bấm Lưu khi chưa đổi gì (08/12/2026, tìm ra khi chạy giao diện với cấu hình thật): bước so "chưa đổi" nay đứng trước các câu hỏi xác nhận (cảnh báo nội dung có sẵn kiểu biến akaBiz cũ / dấu `|` trang trí, giữ người bị chặn…), nên khách chỉ thấy "Chưa có thay đổi nào để lưu."; trước đó hộp "Nội dung có chỗ cần xem lại" hiện trước. Lỗi chặn của cấu hình đang lưu (ngày kết thúc đã qua, thiếu tag, nhóm loại trừ không còn…) vẫn báo trước như cũ để khách biết cấu hình đang sai. Desktop [CampaignFormModal.tsx](../src/renderer/src/components/CampaignPanels/CampaignFormModal.tsx) (ngay trước `campaignContentSaveWarning`), Web `CampaignFormPage.tsx` (cùng chỗ); form Facebook không có câu hỏi nào trước bước so nên không đổi.
- Form 2: nội dung form tự ghép lại không đổi thì không ghi; mở rồi bấm "Lưu và chạy tiếp" mà không đổi gì thì báo "Chưa có thay đổi nào để lưu." và không chạy tiếp chiến dịch (chạy tiếp ở menu Hành động).

### 14.5 Kiểm thử (07/12/2026)

| Bài | Kết quả |
|---|---|
| `WEBAPP_REPO=… node scripts/campaign-edit-flow-smoke.cjs` (máy trạng thái, so nguyên văn hai bản `campaignEditFlow.ts` và `campaignEditMerge.ts`) | Đạt |
| `ELECTRON_DISABLE_SANDBOX=1 xvfb-run -a node scripts/run-campaign-edit-ui-smoke.cjs` (form thật trên Electron: menu, chế độ xem không gõ được, Sửa, lưu không đổi, dừng lúc lưu một hộp hỏi, chỉ ghi ô đổi, hỏi chạy tiếp khi đóng, sửa nhanh) | Đạt |
| `node scripts/campaign-edit-merge-fuzz.cjs <mẫu cấu hình thật ngoài repo> --seed N` (mục 11.5; 400 cấu hình thật chỉ đọc, 10.000 ca mỗi hạt giống, mô hình viết riêng; `MERGE_FUZZ_MUTANT=runtime|stale` phải hỏng) | Hạt giống 1–4 đạt; hai bản hỏng đều bị bắt |
| Bộ kịch bản engine (`SCENARIO_V733=1` cùng các cờ như production) | 0 vi phạm; S10c, S17 đạt |
| `scripts/campaign-edit-save-retry-smoke.cjs` | Bốn ca lưu lại đạt sau khi bổ sung biến cho khung dựng; ca nháp liên kết hỏng sẵn trên mã gốc (mốc mã đã đổi từ trước) |
| `scripts/campaign-edit-version-smoke.cjs` | Hỏng sẵn trên mã gốc (`parallelRunColumnMissingUntil is not defined`), không do thay đổi này |
| WebApp `CampaignFormPage.test.tsx` (184, có 4 bài mới: xem rồi sửa, chiến dịch đang chạy, ghép lên bản đọc lại, xung đột), `FacebookCampaignFormPage.test.tsx` (11), `CampaignEditFlow.test.ts` (13), control-api (1.148), campaign-core (632); cả bộ Web 1.871 đạt | Đạt; 5 ca `CampaignDetailDock.test.tsx` hỏng sẵn trên mã gốc |
| WebApp `CAMPAIGN_EDIT_REAL_SAMPLES=<119 cấu hình Zalo thật, chỉ đọc, ngoài repo> npx vitest run src/test/CampaignFormPage.test.tsx -t "cấu hình thật"` (mục 11.3 / 11.4: mở form sửa, đổi tên, lưu) | 84 mẫu chỉ gửi đúng ô tên, 35 bị kiểm tra hợp lệ của form chặn (dữ liệu giả thiếu tài khoản / người nhận), 0 mẫu gửi ô khác |
| Playwright WebApp (Chromium cài sẵn, config tạm đặt `executablePath`): `campaign-edit-flow`, `campaign-form-v2`, `campaign-diagnostics`, `sql-zalo-import-form`, `control`, `facebook-campaign-form` viết lại theo luồng mới, cộng 10 bài khác đụng danh sách / form chiến dịch | Đạt, trừ 2 ca hỏng y hệt trên mã gốc (`control` "Zalo UID: thêm Excel custom", `facebook-campaigns` danh sách ghi thêm `event-bot` / `sheet-sync`). `sql-zalo-import-form` hỏng trên mã gốc vì lịch tuần bắt buộc ngày kết thúc từ 27/11: dữ liệu giả thêm `ScheduleDateFinish` |
| Hai typecheck Desktop, `npm run typecheck` WebApp | Đạt |
| Desktop giao diện với cấu hình thật (08/12/2026): `AKA_UI_SMOKE_SHOW=1 ELECTRON_DISABLE_SANDBOX=1 xvfb-run -a -s "-screen 0 1600x1000x24" node scripts/run-campaign-edit-realdata-ui-smoke.cjs <120 cấu hình thật ngoài repo> [--shots <thư mục>] [--only i,j]`: CampaignPanel + form thật trên Electron, IPC giả; mỗi mẫu: menu Hành động → Xem chiến dịch (không gõ được, không có nút Lưu) → Sửa (không tạm dừng) → Lưu khi chưa đổi → đổi tên → Lưu → hộp "Lưu thay đổi" (nút mặc định theo trạng thái) → tạm dừng / chờ dừng hẳn → chỉ ghi ô tên → chạy tiếp hoặc để tạm dừng; xoay vòng ba trạng thái chờ chạy / tạm dừng / đang chạy | 111/120 đạt trọn luồng (chờ chạy 39, tạm dừng 36, đang chạy 36), 0 hỏng; 9 bị kiểm tra của form chặn, không ghi, không tạm dừng: 3 thật (ngày kết thúc đã qua), 6 do dữ liệu giả thiếu tag akaBiz / tag Zalo nguồn / nhóm loại trừ |
| Web giao diện `e2e/campaign-view-then-edit-ui.spec.ts` (08/12/2026): danh sách → Hành động → Xem chiến dịch → Sửa → Lưu chưa đổi (nội dung có biến akaBiz cũ: không hỏi) → đổi tên → cảnh báo nội dung → Lưu và chạy tiếp → chờ dừng → PATCH chỉ `name` → chạy tiếp; ảnh từng bước ở thư mục kết quả | Đạt |
| WebApp bài đơn vị mới "sửa mà chưa đổi gì: báo chưa có thay đổi, không hỏi cảnh báo nội dung có sẵn" | Đạt; hỏng trên mã trước chỗ sửa |

Bài Playwright tìm ra hai lỗi bài kiểm đơn vị không bắt được: form Web còn chặn lưu chiến dịch "đang chạy" (mục 14.4), và form Facebook đọc lại chiến dịch qua đường cấu hình chung (mục 14.4). Cả hai đã sửa.

Chưa làm: chạy thử app dev với tổ chức 1 và Zalo thật (mục 13 bước 6); iOS.

### 14.6 Thứ tự đưa lên

1. Apply V733 ngoài giờ làm việc (khi anh yêu cầu). Có hiệu lực với mọi bản app chạy engine; vá luôn lỗ "dừng → lưu → chạy tiếp" của Zalo Server mục 3.3.
2. Deploy API / Web.
3. Build Desktop / App Server (App Server không đổi hành vi ngoài lõi engine).
4. ~~Chép lõi sang ChatApi~~ (xong, ChatApi #253). Deploy `worker` không bắt buộc: Fly đã đúng nhờ V733 và chưa đọc `paceRemainingMs`.

