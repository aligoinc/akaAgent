# Xem chiến dịch, bấm Sửa mới sửa, lưu mới tạm dừng — phương án (07/12/2026)

Tình trạng: chỉ có phương án, chưa code, chưa đổi gì trên production. Sáu câu chờ anh chốt ở mục 10.

## 1. Yêu cầu

- Menu Hành động của chiến dịch có thêm mục "Xem chiến dịch".
- Bấm vào: mở form chiến dịch, điền đủ thông tin, chỉ xem, không sửa được.
- Trong form có nút "Sửa". Bấm thì các ô sửa được.
- Bấm Lưu: so xem thông tin có đổi không. Có đổi thì hỏi khách có muốn sửa không và báo phải tạm dừng. Khách đồng ý thì tạm dừng, chờ xác nhận chiến dịch đã dừng, rồi lưu thông tin mới.

## 2. Hiện trạng (đọc code 07/12/2026)

| | Hôm nay |
|---|---|
| Muốn xem cấu hình | Chỉ có mục "Sửa". Chiến dịch đang chạy / chờ chạy bị hỏi "Chiến dịch này sẽ tạm dừng để bạn có thể sửa", đồng ý thì tạm dừng xong mới mở form. Tức xem cũng phải dừng. |
| Chiến dịch đã hoàn thành | Mục "Sửa" bị khoá, không có cách nào mở form để xem. |
| Lúc lưu | Không so có đổi hay không. Luôn hỏi "Trạng thái sau khi lưu" (Tạm dừng / Chờ xử lý) rồi ghi cả cấu hình. |

Chỗ nằm trong code:

- Desktop: mục "Sửa" ở [CampaignPanel.tsx:6228](../src/renderer/src/components/CampaignPanels/CampaignPanel.tsx), `handleEdit` gọi `campaignEdit.prepare` ([campaignEditFlow.ts](../src/shared/campaignEditFlow.ts): hỏi, tạm dừng, chờ, rồi mới trả cấu hình cho form). Hộp thoại ở [CampaignEditDialogView.tsx](../src/renderer/src/components/CampaignPanels/CampaignEditDialogView.tsx). Hợp đồng cũ: [CAMPAIGN_EDIT_PAUSE_CONFIRMATION.md](CAMPAIGN_EDIT_PAUSE_CONFIRMATION.md).
- Web: cùng cách làm (`apps/web/src/lib/campaignEditFlow.ts`, đường dẫn `/campaigns/:id/edit`). Riêng form Facebook trên Web đã mở không dừng, có dải "Tạm dừng để sửa" và khoá nút Lưu tới khi dừng.
- Lớp ghi: tiến trình chính Desktop chỉ ghi cấu hình khi chiến dịch đang "tạm dừng" và phiên bản cấu hình (`editVersion`) còn khớp ([campaignHandlers.ts:188](../src/main/ipc/handlers/campaignHandlers.ts)); API Web có `requireEditReady` + `configVersion` tương đương. Phương án này giữ nguyên lớp này.
- Form Desktop ([CampaignFormModal.tsx](../src/renderer/src/components/CampaignPanels/CampaignFormModal.tsx), 19.103 dòng) chưa có chế độ chỉ xem. Có sẵn hai thứ dùng lại được: hàm dựng dữ liệu sẽ lưu (`buildCampaignSaveBundleItems`) và việc khoá cả form bằng `inert` lúc đang lưu.

## 3. Luồng mới

```
Hành động → Xem chiến dịch
   đọc cấu hình mới nhất (không tạm dừng) → mở form ở chế độ XEM
        │  mọi trạng thái đều xem được, kể cả đã hoàn thành
        ▼
   bấm "Sửa"  (ẩn khi chiến dịch đã hoàn thành)
   đọc lại cấu hình một lần → form sang chế độ SỬA, vẫn chưa tạm dừng
        ▼
   bấm "Lưu chiến dịch"
   1. kiểm tra hợp lệ như hôm nay (thiếu nội dung, sai lịch…): sai thì báo, chưa dừng gì
   2. so dữ liệu sẽ lưu với lúc bấm "Sửa"
        ├─ không đổi  → báo "Chưa có thay đổi nào để lưu", không ghi, không tạm dừng
        └─ có đổi
             ├─ chiến dịch đang tạm dừng sẵn → lưu như hôm nay
             └─ đang chạy / chờ chạy → hỏi "Tạm dừng để lưu thay đổi?"
                    ├─ Không → về form, giữ nguyên các ô đã sửa
                    └─ Có → gửi lệnh tạm dừng → chờ tới khi đọc lại thấy "tạm dừng"
                              → so phiên bản cấu hình → lưu → trạng thái sau khi lưu
```

Điểm khác chính so với hôm nay: việc tạm dừng dời từ lúc mở form xuống lúc lưu, và chỉ xảy ra khi thật sự có thay đổi.

## 4. Thiết kế trên Desktop

### 4.1 Menu và mở form

- Thêm mục "Xem chiến dịch" ngay trên mục "Sửa". Bật với mọi trạng thái.
- Mở bằng `requireCampaignConfig` (đọc một lần, như Nhân bản đang làm), không qua `campaignEdit.prepare`.
- `CampaignFormModal` nhận thêm `initialMode: 'view' | 'edit'`. Tạo mới, nhân bản, nháp không đổi.
- Tiêu đề form: "Xem chiến dịch", sau khi bấm Sửa thành "Sửa chiến dịch". Chân form ở chế độ xem: "Đóng" và "Sửa". Ở chế độ sửa: như hôm nay.
- Form sửa dùng `CampaignFormModal`. `CampaignAgentFormModal` chỉ dùng cho tạo mới và nháp nên không cần sửa.

### 4.2 Chỉ xem: ba lớp chặn

Form có vài trăm ô nằm rải trong một tệp 19 nghìn dòng mà gần chục nhánh khác đang sửa. Gắn `disabled` cho từng ô thì dễ sót và dễ xung đột khi gộp nhánh. Em đề xuất chặn theo lớp, sửa ít dòng trong tệp form:

1. **Lớp giao diện, mặc định chặn.** Bọc phần thân form bằng một khung chặn (thành phần mới, khoảng 100 dòng): bắt sự kiện ở pha đầu (bấm, gõ, dán, kéo thả, mở danh sách chọn) và bỏ qua hết, trừ phần tử có đánh dấu cho phép. Chỉ đánh dấu cho phép các nút điều hướng: thanh các bước bên trái, tiêu đề mục thu gọn / mở rộng, các thẻ trong mục nội dung, chuyển trang của bảng data, nút xem trước. Bôi đen và chép chữ vẫn được. Quên đánh dấu một nút thì khách chỉ không bấm được nút đó (lỗi nhìn thấy, không nguy hiểm); không có chiều ngược lại.
2. **Lớp trạng thái.** Bấm "Sửa" thì đọc lại cấu hình một lần. Khớp bản đang hiện thì giữ form, lệch thì nạp lại form theo bản mới. Mốc để so "có đổi không" chụp ngay sau bước này, nên không gì từ lúc xem lọt vào lần lưu.
3. **Lớp ghi.** Ở chế độ xem không có nút Lưu, `handleSave` và lưu nháp thoát ngay. Các nút có hiệu lực ngay trong form (Tắt / Bật lại / Bỏ ở "đưa khách vào nhóm", tạo Nhóm data, tải tệp lên thư viện, ô AI "aka Cài đặt", Quét data, sửa nhóm loại trừ) bị lớp 1 chặn. Lớp ghi ở tiến trình chính không đổi: chưa tạm dừng thì không ghi được cấu hình.

Hiển thị: ô nhập nền xám nhạt, nút không dùng được thì mờ, đầu form có một dòng báo đang ở chế độ xem.

### 4.3 So "có đổi không"

- Mốc: dữ liệu sẽ lưu, dựng bằng đúng các hàm lúc lưu (`buildCampaignSaveBundleItems` và các phần lưu kèm: đồng bộ Nhóm data, đưa khách vào nhóm, chiến dịch liên kết, danh sách data đã xoá), chụp lúc vào chế độ sửa. Lúc bấm Lưu dựng lại rồi so (sắp khoá JSON trước khi so).
- Không so thẳng với bản ghi trong DB. Lý do: lúc lưu form tự chuẩn hoá và thêm giá trị mặc định cho chiến dịch cũ, so với DB sẽ báo "có đổi" dù khách chưa đụng gì.
- So đặt ở đúng chỗ form đang hỏi "Trạng thái sau khi lưu" (sau mọi bước kiểm tra hợp lệ và các hộp hỏi sẵn có), nên chiến dịch chỉ bị tạm dừng khi lần lưu chắc chắn đi tiếp được.

### 4.4 Tạm dừng lúc lưu

- Thêm vào `CampaignEditFlow` một bước `pauseForSave`: dùng lại nguyên phần đã có (hỏi Có / Không, gửi lệnh tạm dừng, chờ tới khi đọc lại thấy "tạm dừng", nút "Kiểm tra lại" / "Hủy chờ", không có đồng hồ tự hỏi). Chỉ khác câu hỏi và thời điểm gọi.
- "Hủy chờ" không rút lại lệnh tạm dừng (như hôm nay). Form nhớ "chiến dịch do form này dừng"; nếu khách đóng form mà chưa lưu thì hỏi có cho chạy tiếp không.
- Chiến dịch đang gửi dở trên Desktop: lệnh tạm dừng hoàn tất sau data đang xử lý, nên có thể chờ từ vài giây tới vài phút. Trong lúc chờ form vẫn giữ các ô đã sửa.

### 4.5 Cấu hình đổi trong lúc đang sửa

Hôm nay chiến dịch dừng trước khi form đọc cấu hình nên bộ chạy hầu như không ghi gì trong lúc sửa. Luồng mới thì chiến dịch vẫn chạy trong lúc khách sửa, và bộ chạy có ghi vào các cột cấu hình: dời `schedule` (bảo trì đầu ngày, hết một khung giờ, lặp lại), ghi dấu đã lấy danh sách vào `extra_settings` (`zaloFriendDataMaterializedAt`…). Form gửi cả `schedule` và nguyên khối `extra_settings`, nên nếu ghi đè bản cũ của form lên thì mất dấu của bộ chạy (có thể lấy lại danh sách và gửi lại) hoặc kéo lịch về ngày cũ.

Cách xử lý: sau khi chiến dịch đã tạm dừng, so `editVersion` của bản vừa đọc với bản lúc bấm Sửa.

- Khớp: lưu (đường ghi hiện có, tiến trình chính kiểm lại lần nữa).
- Lệch: không lưu. Báo khách cấu hình vừa đổi, nạp lại form theo bản mới ở chế độ sửa (chiến dịch đang tạm dừng nên lần sửa lại không lệch nữa). Khách phải nhập lại thay đổi.

Em chưa đo được lệch xảy ra bao nhiêu lần (không có số liệu về việc mở form). Ước theo cách bộ chạy ghi: hiếm với chiến dịch thường (lịch chỉ dời lúc 00:00), hay gặp hơn với chiến dịch nhiều khung giờ hoặc gửi lặp mỗi vài phút. Tự ghép thay đổi của khách vào bản mới là việc làm thêm được, xem câu 4 mục 10.

### 4.6 Sau khi lưu

Giữ bước "Trạng thái sau khi lưu" và phần "Thử lại hoàn tất" như hôm nay. Để bớt một hộp hỏi, em đề xuất gộp lựa chọn này vào hộp xác nhận tạm dừng (câu 3 mục 10).

### 4.7 Các lối mở form sửa khác

- Mục "Sửa" trong menu, nút sửa lịch từ Chẩn đoán / Hỏi đáp, mở form từ Nhóm data: em đề xuất đi chung luồng mới, mở thẳng ở chế độ sửa, tạm dừng lúc lưu (câu 2 mục 10). Như vậy chỉ còn một luồng sửa form đầy đủ.
- Sửa nhanh ("Cập nhật giới hạn gửi", "Cập nhật nội dung + media") và nút sửa chiến dịch liên quan nằm bên trong form (chiến dịch nguồn / đích của tìm data): giữ nguyên dừng trước ở đợt này.

## 5. Thiết kế trên Web

Cùng luồng, cùng câu chữ.

- Menu Hành động thêm "Xem chiến dịch" → `/campaigns/:id/view` (`CampaignFormPage mode="view"`), form Facebook → `/campaigns/facebook/:id/view`. Nút "Sửa" chuyển sang `/campaigns/:id/edit`.
- `/campaigns/:id/edit` không còn tạm dừng lúc mở (nếu anh chọn câu 2 phương án A); tạm dừng lúc lưu bằng bước `pauseForSave` trong `apps/web/src/lib/campaignEditFlow.ts` (tệp này và bản Desktop giữ giống nhau như hiện nay).
- Form Facebook Web: bỏ dải "Tạm dừng để sửa", dùng chung bước hỏi lúc lưu.
- API không đổi: `PATCH` vẫn đòi `requireEditReady` và so `configVersion`.
- Chiến dịch "[Quy trình] …" và chiến dịch Facebook mà form Web chưa dựng được: xem được nếu form dựng được, không có nút Sửa (giữ luật hiện nay).
- iOS: em chưa xem, không nằm trong phương án này.

## 6. Trường hợp biên

| Trường hợp | Xử lý |
|---|---|
| Chiến dịch đã hoàn thành | Xem được, không có nút Sửa (giữ luật "đã hoàn thành không sửa"). |
| Chiến dịch bị xoá / đổi trạng thái lúc đang xem | Chế độ xem là ảnh chụp lúc mở. Bấm Sửa thì đọc lại, không còn sửa được thì báo. |
| Bấm Lưu khi không đổi gì | Báo chưa có thay đổi, không ghi, không tạm dừng. |
| Sai dữ liệu (thiếu nội dung, ngày kết thúc đã qua…) | Báo lỗi trước, chưa hỏi tạm dừng. |
| Khách chọn "Không" ở hộp hỏi | Về form, các ô đã sửa còn nguyên, chiến dịch chạy tiếp. |
| Tạm dừng lỗi hoặc chờ lâu | Như hôm nay: báo lỗi + "Thử lại", hoặc "Kiểm tra lại" / "Hủy chờ". |
| Hủy chờ rồi đóng form | Hỏi có cho chiến dịch chạy tiếp không (lệnh dừng đã gửi). |
| Cấu hình đổi trong lúc sửa | Mục 4.5. |
| Đã ghi cấu hình nhưng bước sau lỗi | Giữ "Thử lại hoàn tất" như hôm nay. |

## 7. Câu cho khách (bản nháp, chờ anh duyệt)

| Chỗ | Câu |
|---|---|
| Menu | Xem chiến dịch |
| Tiêu đề form | Xem chiến dịch / Sửa chiến dịch |
| Dòng đầu form, chế độ xem | Bạn đang xem chiến dịch. Bấm "Sửa" để thay đổi thông tin. |
| Dòng đầu form, chế độ sửa, chiến dịch chưa dừng | Chiến dịch đang {chạy / chờ chạy}. Khi bạn lưu thay đổi, chiến dịch sẽ tạm dừng để cập nhật. |
| Lưu khi không đổi | Chưa có thay đổi nào để lưu. |
| Hộp hỏi lúc lưu | Tiêu đề: Tạm dừng để lưu thay đổi. Nội dung: Chiến dịch đang {chạy / chờ chạy}. Để lưu thay đổi, chiến dịch cần tạm dừng. Bạn có muốn tạm dừng và lưu không? Nút: Không / Tạm dừng và lưu |
| Đang chờ | Đang chờ chiến dịch tạm dừng… (câu hiện có) |
| Cấu hình đổi trong lúc sửa | Chiến dịch vừa được cập nhật trong lúc bạn sửa. Form đã tải lại thông tin mới, bạn vui lòng sửa lại. |
| Đóng form sau khi đã dừng mà chưa lưu | Chiến dịch đang tạm dừng. Bạn có muốn cho chiến dịch chạy tiếp không? Nút: Để tạm dừng / Chạy tiếp |

## 8. Không đổi

- Không migration, không hàm DB, không IPC / API mới, không đổi bộ chạy.
- Luật "chỉ ghi cấu hình khi chiến dịch đã tạm dừng và phiên bản còn khớp" giữ nguyên ở tiến trình chính Desktop và API Web.
- Không thêm đồng hồ hỏi DB. Mỗi lần "Xem chiến dịch" đọc DB như một lần mở form sửa hôm nay, cộng một lần đọc cấu hình khi bấm Sửa.
- Tạo mới, nhân bản, nháp, sửa nhanh, Thêm data không đổi.
- Bản app cũ không bị ảnh hưởng. Desktop cần build, Web cần deploy; hai bên phát hành độc lập được.

## 9. Kiểm thử

1. Máy trạng thái: mở rộng `scripts/campaign-edit-flow-smoke.cjs` cho `pauseForSave` (đang chạy / chờ chạy / đã dừng, Có / Không, tạm dừng lỗi, hủy chờ, phản hồi về muộn, đổi phiên đăng nhập).
2. Chế độ xem không ghi gì: trên form thật (Electron, IPC giả, theo `scripts/run-campaign-edit-ui-smoke.cjs`), bấm và gõ vào mọi ô của mọi loại chiến dịch; số lệnh ghi phải bằng 0 và giá trị hiển thị không đổi. Các nút điều hướng phải bấm được.
3. So thay đổi, không báo nhầm: lấy mẫu cấu hình chiến dịch thật (chỉ đọc, để ngoài repo), mở rồi lưu ngay phải ra "không đổi" với mọi mẫu.
4. So thay đổi, không bỏ sót: đổi lần lượt từng nhóm ô (tên, tài khoản, lịch, giới hạn, nội dung, media, loại trừ, tag, Nhóm data, đưa khách vào nhóm…) phải ra "có đổi".
5. Cấu hình đổi trong lúc sửa: bộ chạy dời lịch, ghi dấu đã lấy danh sách, phiên khác sửa nội dung. Không ca nào được ghi đè bản cũ.
6. Trọn đường với tiến trình chính thật + Supabase HTTP giả (`campaign-edit-version-smoke.cjs`, `campaign-edit-save-retry-smoke.cjs`): xem → sửa → lưu → tạm dừng → ghi; kiểm thứ tự lệnh và số lần đọc.
7. Web: bài tương ứng (`CampaignEditFlow.test.ts`, `CampaignFormPage.test.tsx`, Playwright `campaign-edit-flow.spec.ts`), thêm form Facebook.
8. Chạy lại bộ kiểm cũ của luồng sửa, hai typecheck, build.

## 10. Câu chờ anh chốt

1. **Phạm vi.** Làm Desktop và Web cùng đợt (em đề xuất), hay Desktop trước?
2. **Mục "Sửa" cũ trong menu.** (A) Giữ, mở thẳng form ở chế độ sửa và cũng dừng lúc lưu: một luồng duy nhất (em đề xuất). (B) Giữ nguyên dừng trước khi mở. (C) Bỏ, chỉ còn "Xem chiến dịch".
3. **Sau khi lưu.** (A) Gộp vào hộp xác nhận: hai nút "Lưu rồi chạy tiếp" / "Lưu, để tạm dừng" (em đề xuất, bớt một hộp hỏi). (B) Giữ hộp "Trạng thái sau khi lưu" riêng như hôm nay. (C) Tự chạy tiếp, không hỏi.
4. **Cấu hình đổi trong lúc sửa.** (A) Đợt này chỉ chặn và nạp lại, khách nhập lại (em đề xuất: an toàn, ít code). (B) Làm luôn tự ghép cho trường hợp chỉ lịch bị bộ chạy dời mà khách không sửa lịch.
5. **Sửa nhanh** (giới hạn, nội dung + media): giữ dừng trước ở đợt này (em đề xuất), hay đổi luôn sang dừng lúc lưu?
6. **Câu cho khách** ở mục 7: anh duyệt hoặc sửa.

## 11. Thứ tự làm (sau khi anh chốt)

1. Desktop: `pauseForSave` + bài kiểm máy trạng thái.
2. Desktop: chế độ xem (khung chặn, nút Sửa, menu) + bài "bấm mọi ô".
3. Desktop: so thay đổi + nối bước tạm dừng lúc lưu + xử lý cấu hình lệch + bài mẫu thật.
4. Web: cùng ba bước, thêm form Facebook.
5. Chạy thử trên app dev với tổ chức 1 (chiến dịch thử, đang chạy thật) trước khi mở PR.
