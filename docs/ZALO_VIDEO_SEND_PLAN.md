# Phương án xử lý lỗi gửi video Zalo

04/12/2026. Anh đồng ý phương án cùng ngày và yêu cầu bổ sung: không gửi trùng một nội dung cho một người (mục 3.3), ghi rõ tiến trình,
ghi chú và log khi có lỗi hoặc ngoại lệ (mục 3.4). Anh bảo "Đồng ý thực thi" cùng ngày: **đợt 1 đã code (V1, V2, V3, V5, V6 cách A, V7, V8, V9, V10;
V4 và đợt 2 chưa làm) trên nhánh `claude/zalo-video-send-fix` ở akaAgent, akaAgentChatApi, akaAgentWebApp; PR [#943](https://github.com/aligoinc/akaAgent/pull/943), [aligoinc/akaAgentChatApi#247](https://github.com/aligoinc/akaAgentChatApi/pull/247), [aligoinc/akaAgentWebApp#391](https://github.com/aligoinc/akaAgentWebApp/pull/391) (mở 07/12/2026, chưa merge); **V732 đã apply akachat 17:36:03 VN 07/12/2026** (mục 9.4)
(trước là V720), chưa build / deploy.** Câu ở mục 6 em chọn theo đề xuất (ghi ở mục 9); 07/12/2026 anh tiếp quản nhánh và chốt V6 cách A
(mục 9.2). Tình trạng và kiểm thử ở mục 9.
Nền: akaAgent `dev_3` (`15bac33`), akaAgentWebApp `dev_1` (`eae0278`), akaAgentChatApi `dev` (`e8cdbfd`), zca-js 2.1.2.
Điểm xuất phát là mục 1 của `docs/ZALO_VIDEO_UID_GROUP_NAME_PLAN.md` và `docs/ZALO_MEDIA_NAME_EXCEL_PLAN_V2.md` (nhánh `claude/sleepy-euler-cc83ll`);
em đo và đọc code lại từ đầu, chỗ nào khác bản cũ có ghi ở mục 1.6.

## 0. Kết luận

1. **Không phải video nào cũng hỏng như nhau.** 7 ngày, chiến dịch có video: Fly gần như không lỗi (3 / 447 lượt), VPS (App Server) 3,6%,
   Desktop 10,4%. Trên Desktop, 82% số lượt hỏng là của **một khách** (tổ chức 2131, 3 tài khoản cùng máy): 23% lượt gửi của khách đó hỏng,
   máy đó không mở được kết nối tới máy chủ tệp của Zalo (địa chỉ IPv6). Bỏ khách này ra thì Desktop còn khoảng 3%.
2. **Trên VPS, video càng nặng càng hỏng nhiều**: dưới 2 MB 0,8%, 5–15 MB khoảng 3,5%, 20–32 MB 5,5%. VPS tải lại video từ kho cho **từng người nhận**
   rồi tải lên Zalo cho từng người nhận.
3. **Nhiều lượt bị đóng "không rõ đã tới" (UNK01) dù chưa gửi gì.** Hết 180 giây trong lúc tải video lên Zalo thì app luôn ghi "không rõ" và không gửi lại,
   kể cả khi lệnh gửi chưa từng được gọi. Đây là chỗ sửa chắc chắn, rẻ, có ích cho cả ba nơi chạy.
4. **Thư viện zca-js có hai chỗ làm treo bước chờ "tải xong"**: nó chỉ đăng ký chờ sau khi Zalo trả lời yêu cầu tải lên, nên báo "tải xong" đến sớm
   hơn thì bị bỏ; kết nối nghe sự kiện đóng giữa chừng thì báo đó mất hẳn. Cả hai đều chờ tới hết 180 giây. Sửa được trong app, không phải vá zca-js.
5. **1 video + chữ thường: zca-js gửi chữ trước rồi mới tải video.** Hỏng ở video thì người nhận đã có chữ, app ghi "không rõ" thay vì "đã nhận chữ,
   chưa nhận video", và không bao giờ gửi lại video.
6. **Tài khoản Zalo trình duyệt không gửi được video**, form không báo: chiến dịch 37245 (bộ chạy cũ) hỏng 13 lần từ 22/10 tới 03/12 với cùng một câu.
7. **Video `.mov` (và mọi đuôi khác `.mp4`) đi như tệp thường**, có thể người nhận phải tải về mới xem; 8 chiến dịch của một tổ chức đang dùng. Cần thử thật.

8. **Mọi chỗ sửa giữ nguyên nguyên tắc "không chắc thì không gửi lại"** (mục 3.3): chỉ hàng rào của chính lần gửi được nói "chưa gửi",
   và chỉ khi chưa có yêu cầu gửi nào tới Zalo. Thà người nhận thiếu một tin còn hơn nhận hai lần.
9. **Mỗi lỗi để lại đủ ba dấu** (mục 3.4): dòng tiến trình khách đọc, ghi chú của data, và bản ghi kỹ thuật trong DB đủ để đo
   (bước hỏng, dung lượng, số giây, có thử lại không). Hôm nay chỉ có câu lỗi, không có bước.

Đề xuất làm theo thứ tự: đợt 1 (mục 3.1, không đổi cách gửi tin Zalo) → đo lại 7 ngày → đợt 2 chỉ khi thử thật (mục 3.2) cho kết quả tốt.

## 1. Số đo

### 1.1 Phạm vi

14 ngày tới 04/12: 48 chiến dịch Zalo có video (Nhắn tin theo SĐT 37, thành viên nhóm 8, nhóm 2, khách cũ 1).
Đuôi video: `.mp4` ở 40 chiến dịch, `.mov` ở 8 (tổ chức 1533, chọn ngẫu nhiên tệp). Dung lượng video lớn nhất mỗi chiến dịch 1,2–23 MB,
tổng tệp một tin tới 65 MB. 4 chiến dịch dùng tài khoản Zalo trình duyệt. Không chiến dịch nào gửi dạng chia sẻ.
Tệp có trên kho (`provider = r2`) ở 41 chiến dịch, chỉ có trên máy khách (`local`) ở 7 (đều Desktop).

### 1.2 Theo nơi chạy (7 ngày, `auto_engine_target_runs` của 48 chiến dịch trên)

| Nơi chạy | Gửi được | UNK01 (không rõ, đóng người nhận) | NET01 (lỗi mạng, về hàng đợi) | Không tải được tệp từ kho | Tỉ lệ hỏng |
|---|---|---|---|---|---|
| Desktop (6 tài khoản) | 961 | 66 | 45 | 0 | 10,4% |
| VPS (15 tài khoản) | 3.638 | 37 | 66 | 32 | 3,6% |
| Fly (5 tài khoản) | 444 | 1 | 2 | 0 | 0,7% |

Tỉ lệ hỏng = lỗi / (gửi được + lỗi), không tính lượt không tìm thấy SĐT, người nhận chặn người lạ, đã là bạn bè.

So với mọi chiến dịch (2 ngày, mọi loại, gồm cả Facebook trên Desktop): UNK01 trên số lượt gửi được Desktop 0,59%, VPS 0,42%, Fly 0,09%;
"không tải được tệp từ kho" trên VPS 0,07%. Chiến dịch có video: UNK01 Desktop 6,9%, VPS 1,0%; không tải được tệp trên VPS 0,9%.

### 1.3 Theo dung lượng (VPS)

| Video lớn nhất của tin | Chiến dịch | Lỗi / lượt | Thời gian một lượt gửi được (trung vị) |
|---|---|---|---|
| ≤ 2 MB | 30176, 62292 | 5 / 622 (0,8%) | ~5 giây |
| 5–8 MB | 65382, 52318, 65379 | 22 / 624 (3,5%) | ~6 giây |
| 11–15 MB | 57452, 59198, 65314, 60841, 61838 | 41 / 1.256 (3,3%) | 5–9 giây |
| 20–32 MB (2 video 20 + 12 MB) | 62231, 65431, 65458, 65468, 65977 | 67 / 1.222 (5,5%) | ~12 giây |

Fly: 18847 (23 MB) 0 / 75, 64040 (9 MB) 2 / 197, 67013 / 67020 / 67030 (5,7 MB) 1 / 175.
Trên Desktop dung lượng không quyết định: 68296 (21 MB, tệp trên máy) 0 / 16, 64434 (15 MB) 1 / 77, 34061 (2,7 MB) 19 / 582.

### 1.4 Theo tài khoản / máy (Desktop)

| Chiến dịch | Tổ chức | Video | Gửi được | UNK01 | NET01 |
|---|---|---|---|---|---|
| 62940 | 2131 | 13,9 MB | 127 | 32 | 13 |
| 62815 | 2131 | 13,9 MB | 87 | 15 | 12 |
| 62822 | 2131 | 13,9 MB | 57 | 10 | 6 |
| 67334 | 2131 | 13,9 MB | 35 | 1 | 2 |
| 34061 | 1588 | 2,7 MB (trên máy) | 563 | 7 | 12 |
| 64434, 68296 | 2068, 870 | 15–21 MB (trên máy) | 92 | 1 | 0 |

Tổ chức 2131: 91 / 397 lượt hỏng (23%). Câu lỗi NET01 của khách này: "Connect Timeout … `2405:4800:ae00:1b01::52a` / `::52b`:443 (10000ms)",
tức máy không mở được kết nối tới máy chủ tệp Zalo qua IPv6. Kèm theo: "Listener Zalo chưa sẵn sàng sau 20 giây", "Listener Zalo đã đóng (1000)".

### 1.5 Theo bước hỏng

Tín hiệu lỗi hôm nay không ghi bước (chỉ có mã và câu), nên phải suy từ câu lỗi:

| Bước | Dấu hiệu | Ở đâu |
|---|---|---|
| Tải tệp từ kho | "cloud URL không tải được (… aborted due to timeout / other side closed / fetch failed)" → `err_engine_media_unreachable` (V687) | VPS 32 lượt: 65382 (11), 62231 (10), bộ 65431 / 65458 / 65468 cùng tệp 20 MB |
| Tải lên Zalo, chờ "tải xong" | "Gửi media quá thời gian chờ (180 giây)" (UNK01); "Listener Zalo đã đóng (1000)" (UNK01) | Desktop phần lớn UNK01 (tổ chức 2131); VPS 65382, 65468, 57452, 62292, 65977 |
| Mở kết nối tới máy tệp Zalo | "Connect Timeout … :443 (10000ms)" (NET01) | Desktop tổ chức 2131 |
| Lệnh gửi | "Stop retry" (-69), "fetch failed (read ECONNRESET)" (UNK01) | VPS 57452 (14 lượt -69), Desktop vài lượt |

Lượt gửi được có video trên VPS mất trung vị 5–12 giây, nên 180 giây không phải "chậm", mà là treo hẳn.

### 1.6 Zalo trình duyệt, `.mov`, so với bản cũ

- Zalo trình duyệt: 37245 (tổ chức 1650, chưa chạy engine) 13 lượt "Nhắn tin người lạ thất bại: Zalo Web hiện chỉ hỗ trợ ảnh JPG, JPEG, PNG, WEBP hoặc GIF",
  22/10 → 03/12; người nhận bị đóng "thất bại". Engine v2 thì dừng cả chiến dịch bằng CFG10 lúc chạy ([validation.ts:65](../packages/campaign-engine/src/validation.ts)).
  Form Desktop, Web, iOS đều cho lưu.
- `.mov`: tổ chức 1533, 8 chiến dịch (VPS), chọn ngẫu nhiên tệp nên không phải tin nào cũng có video. Không lỗi nhiều hơn `.mp4`,
  vấn đề là người nhận thấy gì (mục 2.5).
- Khác bản cũ: bản cũ tính 1,8% "không rõ" chung; tách theo nơi chạy thì Fly gần như không lỗi và Desktop dồn vào một khách.
  Bản cũ nghĩ Fly tải tệp một lần cho nhiều người nhận: đọc lại thì không, Fly cũng tải lại cho từng người nhận
  (khoá bộ nhớ đệm là `share-<lượt>`, [flyZaloPort.ts:581](../../akaAgentChatApi/apps/system-worker/src/campaignEngine/flyZaloPort.ts)),
  nên Fly ổn là nhờ mạng (Singapore tới kho và Zalo), không nhờ bộ nhớ đệm.

## 2. Nguyên nhân theo từng bước

### 2.1 Tải tệp từ kho

- Desktop / App Server: [campaignMediaSource.ts:72](../src/main/services/campaignMediaSource.ts) một lần `fetch` hạn 60 giây, đọc cả tệp vào bộ nhớ
  (`arrayBuffer`) rồi ghi tệp tạm; không thử lại. Gọi cho **từng tệp của từng người nhận**, lần lượt ([desktopZaloPort.ts:205](../src/main/engineAdapters/desktopZaloPort.ts)).
  Tin 2 video 20 + 12 MB là 32 MB tải lại cho mỗi người nhận.
- Fly: [index.ts:1194](../../akaAgentChatApi/packages/zalo-zca-adapter/src/index.ts) cùng cách (60 giây, cả tệp vào RAM), các tệp tải song song.
- Kho là địa chỉ `r2.dev` (Cloudflare ghi là có giới hạn tốc độ, chỉ để phát triển).

Phần này **trùng với việc "kho tải > 60 giây" đang lên phương án ở phiên gốc** (A1–A8 của bản V2: kho tệp trên máy, thử lại, hạn theo byte,
tên miền riêng). Phương án này không đề xuất lại, chỉ ghi: với video, kho tệp trên máy phải ghi thẳng ra đĩa (không giữ 20–30 MB mỗi lượt trong RAM).

### 2.2 Tải lên Zalo và chờ "tải xong" (zca-js 2.1.2)

- `uploadAttachment.js:143–194`: mọi mảnh của mọi tệp gửi cùng lúc. Với video (`.mp4`) và tệp thường, sau khi Zalo trả lời mảnh cuối, thư viện mới
  đăng ký chờ (`ctx.uploadCallbacks.set(fileId, …)`, dòng 169), rồi chờ sự kiện `file_done` qua kết nối nghe (WebSocket). **Không có hạn chờ.**
- `listen.js:217–226`: khi `file_done` tới, thư viện tìm hàm chờ theo `fileId`; **không có thì xoá và bỏ qua**. Nên:
  - `file_done` tới trước khi trả lời HTTP của mảnh cuối về tới máy (mạng chậm chiều về, hoặc nhiều mảnh song song) thì bước chờ treo mãi;
  - kết nối nghe đóng / nối lại trong lúc chờ thì `file_done` mất, bước chờ cũng treo mãi.
- Desktop làm mới kết nối nghe nếu đã mở quá 30 phút và chờ nó sẵn sàng 20 giây trước khi gửi tệp
  ([zaloRuntimeService.ts:433](../src/main/services/zaloRuntimeService.ts), [:1959](../src/main/services/zaloRuntimeService.ts)), nhưng không gì bảo vệ lúc đang chờ.
- Hàng rào media ([campaignMediaExecution.ts:153](../src/main/services/campaignMediaExecution.ts)) là chỗ duy nhất cắt bước treo: sau 180 giây
  ([zaloRuntimeService.ts:435](../src/main/services/zaloRuntimeService.ts), Fly [accountSupervisor.ts:67](../../akaAgentChatApi/apps/zalo-server-runtime/src/accountSupervisor.ts)).

Chưa đo được lượt treo nào do "tới sớm" và lượt nào do "kết nối đóng": hôm nay app không ghi. Mục 3.1 (V2) sửa và đếm cùng lúc.

### 2.3 Hết hạn luôn bị ghi "không rõ"

- [campaignMediaExecution.ts:118–124](../src/main/services/campaignMediaExecution.ts): hàng rào biết lệnh gửi đã bắt đầu chưa (`zaloRequestStarted`:
  mọi yêu cầu Zalo không phải tải lên) và tải lên có hỏng trước khi gửi không (`uploadFailedBeforeSend`).
- [:171](../src/main/services/campaignMediaExecution.ts): chỉ gắn dấu "chưa gửi" khi **tải lên báo lỗi**; còn **hết hạn** thì luôn ném
  `campaign_media_timeout`, kể cả khi `zaloRequestStarted` còn sai.
- Lõi engine xếp `campaign_media_timeout` là "không rõ đã tới" ([media.ts:104–120](../packages/campaign-engine/src/zalo/media.ts)) → UNK01, đóng người nhận.
- Fly y hệt: ChatApi [campaignMediaExecution.ts:140–152](../../akaAgentChatApi/packages/zalo-zca-adapter/src/campaignMediaExecution.ts).

Khi gửi tin có từ 2 tệp, hoặc 1 tệp không kèm chữ, zca-js tải lên **mọi** tệp xong mới gọi lệnh gửi (`sendMessage.js:244`, `handleAttachment`),
nên hết hạn trong bước tải lên là chắc chắn chưa có tin nào tới người nhận.

### 2.4 Một video + chữ thường

- [media.ts:92–101](../packages/campaign-engine/src/zalo/media.ts) `planZaloSend`: 1 tệp + chữ không định dạng là một lời gọi `combined`.
- zca-js `sendMessage.js:433–440`: tệp không làm chú thích được (mọi thứ trừ jpg / jpeg / png / webp) thì **gửi chữ trước**, rồi mới tải tệp lên và gửi.
- Nên video treo thì người nhận đã có chữ, chưa có video. Lõi chỉ ghi "đã gửi một phần" giữa **hai lời gọi**
  ([messagePhone.ts:813–833](../packages/campaign-engine/src/zalo/messagePhone.ts)), lời gọi `combined` hỏng thì ghi UNK01 như chưa biết gì.
- Chiến dịch có đúng 1 video + chữ: 18847, 30176, 57441, 59950, 64040, 65379, 65382, 67048, 68296, 64434, 56197, 56369, 62091, 62094.

### 2.5 Video đi như tệp thường

- `uploadAttachment.js:92`: chỉ đuôi `mp4` được coi là video; `.mov`, `.avi`, `.mkv`… là "tệp khác".
- `sendMessage.js` (`handleAttachment`): cả video `.mp4` lẫn tệp khác đều gửi bằng `asyncfile/msg` với `fType: 1`, khác lệnh `sendVideo`
  (`apis/sendVideo.js`, tin video có trình phát, cần địa chỉ video, ảnh bìa, thời lượng, kích thước, không tải lên).
- Người nhận thấy gì (trình phát ngay trong khung chat hay một tệp phải tải về) chưa kiểm được từ dữ liệu: cần thử thật (mục 3.2, thử d).

### 2.6 Zalo trình duyệt

[zaloRuntimeService.ts:1941](../src/main/services/zaloRuntimeService.ts) từ chối mọi tệp không phải ảnh. Engine v2 dừng chiến dịch (CFG10); bộ chạy cũ đóng từng người nhận "thất bại".
Form Desktop ([CampaignFormModal](../src/renderer/src/components/CampaignPanels/CampaignFormModal.tsx), form Agent), Web (`apps/web/src/features/CampaignContentForm.tsx`)
và iOS không kiểm.

### 2.7 Hạn chờ cố định

180 giây cho mọi tin có tệp cần chờ (video 1 MB hay 30 MB như nhau). Bước gửi của engine Desktop có hạn riêng
([desktopEngineRunner.ts:35](../src/main/engineAdapters/desktopEngineRunner.ts): 60 giây × số tệp + 330 giây), Fly worker chờ lệnh 210 giây.

## 3. Phương án

### 3.1 Đợt 1: chắc chắn làm được, không đổi cách gửi tin Zalo

| Bước | Việc | Ở đâu | Lợi |
|---|---|---|---|
| V1 | Hết hạn mà lệnh gửi chưa bắt đầu (`zaloRequestStarted` sai) thì gắn dấu "chưa gửi" thay vì "không rõ". Người nhận về hàng đợi, không đóng. Giữ nguyên lỗi `campaign_media_timeout` và câu của nó (bộ chạy cũ không đổi), chỉ gắn thêm dấu. Hai cổng hôm nay xét mã hàng rào trước dấu ([desktopZaloPort.ts:80](../src/main/engineAdapters/desktopZaloPort.ts), Fly [flyZaloPort.ts:623](../../akaAgentChatApi/apps/system-worker/src/campaignEngine/flyZaloPort.ts)) nên phải đổi thứ tự: có dấu "chưa gửi" thì xét trước | Desktop `campaignMediaExecution.ts`, ChatApi bản chép (runtime báo `beforeCall`), hai cổng | Phần lớn UNK01 180 giây thành gửi lại được |
| V2 | Bắt "tải xong" đến sớm: ghi lại mọi sự kiện `upload_attachment` (Desktop đã nghe ở [zaloRuntimeService.ts:2819](../src/main/services/zaloRuntimeService.ts)) theo `fileId` trong 5 phút; trong `trackUploadCallbacks` ([campaignMediaExecution.ts:129](../src/main/services/campaignMediaExecution.ts)) khi zca-js đăng ký chờ một `fileId` đã có `file_done` thì gọi luôn. Đếm số lần xảy ra vào nhật ký | Desktop, ChatApi `zalo-zca-adapter` | Hết loại treo "tới sớm"; có số đo để biết loại treo nào nhiều |
| V3 | Kết nối nghe đóng trong lúc chờ "tải xong" thì cắt ngay bằng dấu "chưa gửi" (nếu lệnh gửi chưa bắt đầu), không chờ đủ 180 giây | Như V1 | Lượt "Listener đã đóng" về hàng đợi, nhanh hơn |
| V4 | Hạn chờ theo dung lượng: 180 giây + 8 giây mỗi MB, trần 10 phút; nâng theo hạn bước gửi engine và hạn chờ lệnh của Fly worker | `zaloRuntimeService.ts:435`, `desktopEngineRunner.ts:35`, ChatApi `accountSupervisor.ts:67` + worker | Video 30 MB trên mạng chậm không bị cắt oan |
| V5 | Thử lại một lần ngay tại chỗ khi V1 / V3 xảy ra (chưa gửi gì nên không trùng), nếu còn đủ hạn của bước | Desktop `desktopZaloPort.sendMedia`, Fly `flyZaloPort.sendMedia` | Bớt lượt về hàng đợi |
| V6 | 1 video (tệp không làm chú thích được) + chữ thường: tách thành hai lời gọi. Hai cách, **anh chọn**: **(A) video trước rồi chữ** (như tin nhiều tệp hôm nay): treo lúc tải lên là chưa gửi gì, gửi lại cả tin; **(B) chữ trước rồi video** (đúng thứ tự người nhận đang thấy): hỏng ở video thì ghi "đã nhận chữ, chưa nhận video", không gửi lại | Lõi [media.ts:92](../packages/campaign-engine/src/zalo/media.ts) (chép sang ChatApi) | Không còn UNK01 cho ca này |
| V7 | Bản ghi kỹ thuật `media` cho mọi lượt có tệp, cả lượt gửi được (chi tiết ở mục 3.4): bước hỏng, dung lượng, số giây từng bước, `zaloRequestStarted`, số lần thử, có gặp V2 / V3 không | Hàng rào media + cổng Desktop / Fly + lõi | Lần đo sau biết chính xác |
| V9 | Câu "giao một phần" theo loại tệp: hôm nay `report_v1` luôn ghi "Người nhận đã nhận **ảnh** nhưng chưa nhận được chữ" cho mọi tệp ([migration_v647…sql:394](../migrations/migration_v647_zalo_partial_text_note.sql)); lõi gửi kèm `mediaKind`, DB chọn "ảnh" / "video" / "tệp" | Lõi + migration thay đoạn đó trong `aka_agent_engine_report_v1` | Khách đọc đúng thứ đã tới |
| V10 | Công tắc tắt nhanh không cần phát hành: `auto_system_settings` `zalo.media_send` (`retryInPlace`, `earlyFileDone`, `listenerCloseCut`, `sizeTimeout`; từ 12/12/2026 thêm `resendText`, xem [V769](ZALO_UPLOAD_5XX_TEXT_RESEND_V769.md)), thiếu dòng = bật. Desktop đọc chung câu cài đặt lúc đăng nhập, App Server / Fly đọc lại mỗi 5 phút | Desktop `getDesktopPollingSettings`, App Server, ChatApi cài đặt phụ | Có ca trùng hay lỗi lạ thì tắt riêng phần đó ngay |
| V8 | Form báo trước, ở form thường + form Agent Desktop, Web, iOS: tài khoản Zalo trình duyệt + video → chặn lưu; video không phải `.mp4` → nhắc (chỉ sau khi thử d xác nhận người nhận phải tải về); video lớn → nhắc (ngưỡng anh chọn, gợi ý 20 MB) | `src/shared` + WebApp `packages/campaign-core` (luật dùng chung, chép nguyên văn), API Web chặn lưu như `campaign_content_syntax_invalid` | Khách biết trước, không mất người nhận |

Không đổi DB, nhưng dấu "chưa gửi" một mình **không đủ** (kiểm thử 04/12, mục 5.1): lỗi hết hạn mang tín hiệu `fly_command / campaign_media_timeout`,
mà luật tín hiệu V495 (dòng 2009, mọi pha) xếp UNK01 bất kể pha. Cổng Desktop và worker Fly phải gửi kèm `errorCode: 'err_network_offline'` trong tín hiệu
(hàm phân loại V698 lấy thẳng mã này trước mọi luật) để ra NET01 (về hàng đợi, khoá thao tác 5 phút, 4 lần liền mới dừng chiến dịch); bản thử làm vậy và
giả lập ra NET01 đúng. Cách khác là thêm một luật dữ liệu cho pha `before_send`. Muốn khách thấy câu riêng thay cho "Kết nối mạng bị gián đoạn (NET01)" thì cần một mã mới chép chính sách NET01
(migration chỉ dữ liệu + luật tín hiệu) — anh chọn ở mục 6.

Tổ chức 2131 (IPv6) **đang chạy Desktop 9.6.0** (kiểm 04/12, `auto_staff_device_presence` 8 ngày): bản này chưa có hai bản sửa đã phát hành
từ 9.7.0 / 9.8.0 (lỗi trước khi gọi Zalo là "chưa gửi"; tải lên đứt mạng là "chưa gửi"), nên 9 lượt UNK01 "Listener Zalo chưa sẵn sàng / đã đóng" của khách này
với bản hiện tại đã là NET01. Mọi bước V1–V10 cũng chỉ tới máy khách này khi khách cập nhật: gọi khách cập nhật lên bản mới nhất là việc làm được ngay,
không phụ thuộc phương án. Đợt 1 chỉ làm người nhận không bị đóng oan. Muốn hết hẳn phải biết vì sao máy đó không nối được tới máy tệp Zalo:
hỏi khách mạng gì, thử một bản dev chọn IPv4 trước (`dns.setDefaultResultOrder('ipv4first')`) trên máy khách — việc thử, chưa phải phương án.

### 3.2 Đợt 2: cần thử thật trước khi thiết kế

Lợi lớn nhất là bỏ việc tải video lên Zalo cho từng người nhận. Chưa có bằng chứng Zalo cho phép. Cần anh cho **hai tài khoản Zalo thử**
(một gửi đăng nhập QR trên Desktop, một nhận; cả hai do anh quản lý, không phải bạn bè của nhau để thử luôn trường hợp người lạ),
và đồng ý gửi tin thật **chỉ giữa hai tài khoản đó**. Không gửi cho khách nào.

| Thử | Làm gì | Ghi lại |
|---|---|---|
| a | Tải video lên một lần (gửi cho tài khoản nhận), rồi dùng lại `fileId` + `fileUrl` Zalo đã cấp để gửi `asyncfile/msg` cho một luồng khác (tài khoản thử thứ ba hoặc nhóm thử) | Có nhận được không; mã lỗi Zalo; dùng lại được sau 1 giờ, 24 giờ, 7 ngày không |
| b | `sendVideo` với địa chỉ Zalo đã cấp ở thử a | Người nhận thấy trình phát hay tệp; người lạ có nhận được không |
| c | `sendVideo` với địa chỉ video trên kho của mình + ảnh bìa trên kho | Zalo có nhận địa chỉ ngoài không; có tải lại từ kho mỗi lần xem không (ảnh hưởng giới hạn `r2.dev`) |
| d | Gửi như hôm nay một `.mp4` và một `.mov` | Người nhận thấy trình phát ngay hay phải tải về (điện thoại Android, iPhone, Zalo PC) |
| e | Video 3 MB và 30 MB, mạng thường và mạng giới hạn tốc độ | Thời gian tải lên, có lần nào treo chờ "tải xong" không (dùng đếm của V2) |

Cách thử: một script Node riêng chạy zca-js trực tiếp bằng phiên của tài khoản thử (không đi qua chiến dịch, không ghi DB),
ghi từng yêu cầu và sự kiện `file_done` có giờ. Có kết quả em mới viết thiết kế đợt 2 (vd. bảng nhớ `fileId` theo tài khoản + tệp, hoặc chuyển sang `sendVideo`
kèm tạo ảnh bìa lúc khách tải video lên thư viện).

### 3.3 Chống gửi trùng một nội dung cho một người

Nguyên tắc: chỉ gửi lại khi **chắc chắn** người nhận chưa có gì. Không chắc thì đóng người nhận và ghi "không rõ" như hôm nay.
Mọi bước V1–V10 phải giữ đủ các quy tắc dưới đây; bài kiểm ở mục 5 kiểm từng quy tắc.

| # | Quy tắc | Vì sao đủ |
|---|---|---|
| T1 | Chỉ hàng rào media của chính lần gửi được nói "chưa gửi", và chỉ khi `zaloRequestStarted` còn sai. Mọi yêu cầu Zalo không phải tải tệp lên đều bật cờ này, kể cả yêu cầu không đọc được địa chỉ ([campaignMediaExecution.ts:55–60](../src/main/services/campaignMediaExecution.ts)) | Gửi chữ trước (tin 1 video + chữ hôm nay), gửi tệp, gửi lại đều bật cờ, nên không lần nào đã gọi gửi bị coi là "chưa gửi" |
| T2 | Hàng rào phải đóng hẳn trước khi báo "chưa gửi". Sau khi đóng, yêu cầu Zalo mới của lần đó bị chặn (kiểm `throwIfAborted` **trước** khi bật cờ, [:112–118](../src/main/services/campaignMediaExecution.ts)) và hàm chờ "tải xong" bị gỡ ([:182](../src/main/services/campaignMediaExecution.ts)) | Lần gửi đã bỏ không thể tự gửi tin sau đó, kể cả khi `file_done` tới muộn. Hai lệnh trên chạy liền trong một nhịp nên không có khe giữa "đã hết giờ" và "đã gọi gửi" |
| T3 | Bộ đếm giờ bên ngoài (hạn bước của engine Desktop, hạn chờ lệnh 210 giây của worker Fly) hết giờ thì luôn ghi "không rõ". Thứ tự hạn: hàng rào < hạn bước Desktop < hạn chờ lệnh của Fly, mỗi mức cách nhau ít nhất 30 giây; V4 nâng cả ba cùng một công thức | Bên ngoài hết giờ trước thì lần gửi trong runtime còn chạy và có thể tới người nhận: ghi "không rõ" nên không gửi lại (không trùng), chỉ mất lý do. Đúng thứ tự thì hàng rào luôn trả lời trước |
| T4 | Tin đã có một phần tới người nhận không bao giờ về hàng đợi. Lõi chỉ trả "chưa gửi" cho lời gọi đầu tiên; lời gọi thứ hai hỏng là "giao một phần" ([messagePhone.ts:813–833](../packages/campaign-engine/src/zalo/messagePhone.ts)) dù lỗi là "chưa gửi"; DB còn chặn bằng `no_requeue_after_delivery` | Không bao giờ gửi lại phần đã tới |
| T5 | Thử lại ngay tại chỗ (V5) tối đa **1 lần**, chỉ khi lần đầu được hàng rào xác nhận "chưa gửi", và còn đủ hạn của bước cho trọn lần thử lại; không đủ thì về hàng đợi luôn. Lần thử lại là một lần gửi mới (tải lên mới, `fileId` mới) | Lần đầu không có gì tới (T1, T2), nên lần thử lại là lần gửi duy nhất |
| T6 | Trên Fly, lần thử lại dùng khoá lệnh mới (`<bước>-retry1`). Khoá lệnh hôm nay là `campaign:<chiến dịch>:<data>:v2-<lượt>:<bước>`: worker gửi lại **cùng** khoá thì nhận lại dòng lệnh cũ chứ không gửi lần hai | Giữ cái chốt chống trùng sẵn có của Fly cho các lần worker tự gọi lại; chỉ lần thử lại có chủ đích mới có khoá mới |
| T7 | V6 tách 1 video + chữ: lời gọi gửi tệp **không được kèm chữ**. Kèm chữ thì zca-js lại gửi chữ trước (`sendMessage.js:433–440`), chữ tới hai lần | Mỗi lời gọi chỉ gửi đúng một phần |
| T8 | V2 (giữ `file_done` tới sớm): mỗi `fileId` chỉ dùng một lần rồi xoá, chỉ khớp trong cùng tài khoản, giữ tối đa 5 phút. `fileId` do Zalo cấp cho từng lần tải lên (`uploadAttachment.js:166–169`) | Lần thử lại có `fileId` khác nên không thể khớp nhầm với lần đã bỏ |
| T9 | Data về hàng đợi chỉ chạy lại các bước chưa chạy. Lượt dừng ngay khi DB trả data về hàng đợi ([runUnit.ts:636](../packages/campaign-engine/src/runUnit.ts)), nên kết bạn, gắn tag Zalo, đổi tên (đứng sau nhắn tin) chưa chạy. Các bước đứng trước (tra số, link từ chối, gắn tag akaBiz) chạy lại: chỉ đọc hoặc ghi lặp không đổi kết quả | Không thao tác nào tới người nhận lần hai. Riêng tag akaBiz in lại dòng "🏷️ Đã gắn tag akaBiz" (chỉ dòng tiến trình lặp) |
| T10 | Bộ chạy cũ (tổ chức chưa bật engine) giữ nguyên: cùng lỗi, cùng câu, bộ cũ không đọc dấu nên vẫn đóng người nhận. App tắt / máy ngủ / App Server khởi động lại giữa lúc gửi: không đổi (dấu "sắp gửi" còn đó, job đóng lượt ghi "không rõ"). Runtime Fly dừng giữa lúc gửi vẫn là `command_result_unknown` | Không mở thêm đường gửi lại nào ngoài V1 / V3 / V5 của engine |

Số lần thử tối đa cho một người nhận (anh hỏi 04/12/2026): trong một lượt tối đa 2 lần (lần đầu + 1 lần V5, chỉ khi lần đầu hỏng sớm); chưa gửi được thì về hàng đợi (NET01), tài khoản nghỉ 5 phút, lượt sau lấy lại đúng người đó trước (claim theo id); mỗi lần cộng 1 vào chuỗi lỗi liền, đủ 4 thì tạm dừng chiến dịch (khoảng 20–30 phút từ lần đầu). Chuỗi chỉ về 0 khi có lần gửi thành công, bấm Tiếp tục không xoá, nên nguyên nhân còn thì mỗi lần Tiếp tục chỉ thử thêm 1 lượt. Lượt về hàng đợi không tính hạn mức (`quota_effect = no_count`) và không có gì tới người nhận. Không thêm trần theo từng người nhận: lỗi thường do mạng máy chạy / video nặng, bỏ từng người thì cả danh sách thành thất bại.

Lần đầu hỏng thì lần sau gửi được bao nhiêu (anh hỏi 04/12/2026; đo chỉ đọc, 14 ngày, chiến dịch Zalo có video, bước nhắn tin):

| Lần đầu | Lần sau | Gửi được | Zalo trả lời người nhận không nhận (Z122…) | Hỏng lại |
|---|---|---|---|---|
| NET01 (lỗi mạng, cùng người nhận được lấy lại sau ~5,5–6,5 phút), ngoài tổ chức 2131 | 75 lượt (VPS 57, Desktop 12, Fly 6) | 64 (85%) | 6 | 5 |
| NET01, tổ chức 2131 (Desktop, không nối được máy tệp Zalo qua IPv6) | 26 | 20 (77%) | 3 | 3 |
| UNK01 hết hạn 180 giây (hôm nay đóng, V1 sẽ cho về hàng đợi); đo thay bằng người nhận kế tiếp của cùng tài khoản sau ≥ 5 phút, ngoài 2131 | 29 | 15 (52%) | 10 | 4 |
| như trên, tổ chức 2131 | 45 | 10 (22%) | 5 | 30 |
| Không tải được tệp từ kho (VPS) | 18 | 9 (50%) | 1 | 8 (theo tệp: một tệp 0 / 3) |

Bỏ các ca Zalo trả lời người nhận không nhận (đường gửi vẫn chạy): lỗi mạng gửi lại được 91% (ngoài 2131 93%), hết hạn 180 giây ước 79% ngoài 2131 và 25% ở 2131.
Thử lại ngay sau vài giây (V5) chưa đo được: hôm nay không có lượt nào thử lại ngay, các số trên là thử lại sau ≥ 5 phút. Ở 2131 lỗi đi thành đợt (người kế tiếp
trong 5 phút sau một lần hết hạn chỉ 7 / 40 gửi được), nên gửi lại không chữa được máy này; phải sửa mạng máy khách (IPv6) và cho khách cập nhật bản Desktop mới.

Từng trường hợp:

| Trường hợp | Người nhận đã có | App làm | Có thể trùng? |
|---|---|---|---|
| Treo lúc tải video lên, chưa gọi gửi (tin từ 2 tệp, 1 tệp không chữ, hoặc sau V6) | Không có gì | V1 / V3 "chưa gửi" → thử lại tại chỗ (V5) hoặc về hàng đợi | Không |
| Treo sau khi đã gọi gửi | Có thể đã có | "Không rõ", đóng người nhận (như hôm nay) | Không (có thể thiếu) |
| 1 video + chữ khi chưa có V6 (zca-js gửi chữ trước) | Đã có chữ | Cờ đã bật → "không rõ", đóng | Không |
| V6 cách A: video tới, chữ hỏng | Có video | "Giao một phần", không gửi lại; chữ được thử lại tại chỗ nếu hàng rào nói "chưa gửi" | Không |
| V6 cách A: video chưa gửi | Không có gì | Về hàng đợi, gửi lại cả tin | Không |
| V6 cách B: chữ tới, video chưa gửi | Có chữ | "Giao một phần"; chỉ video được thử lại tại chỗ | Không (chữ không gửi lại) |
| `file_done` tới sau khi đã bỏ lần gửi | Không có gì | Hàm chờ đã gỡ, yêu cầu mới bị chặn | Không |
| Lần thử lại (V5) cũng treo | Không có gì, hoặc không rõ nếu lần hai đã gọi gửi | Theo hàng rào của lần hai | Không |
| App tắt / runtime khởi động lại giữa chừng | Không rõ | "Không rõ", không gửi lại | Không |

Kiểm sau khi đưa lên (mục 7, bước 4): câu dò chỉ đọc "một data có từ 2 lượt đã giao cho cùng thao tác nhắn tin" trên `auto_engine_target_runs` /
`auto_engine_outcomes` của chiến dịch có video, bỏ chiến dịch bật nhiều khung giờ, lặp lại sau khi chạy xong, làm mới data (gửi lại có chủ đích).
Tổ chức có Chat đối chiếu thêm tin tự gửi tới cùng người nhận trong 10 phút (tra theo hội thoại, không lọc `chat_zalo_message` theo thời gian).
Phải ra 0; có ca nào thì tắt `retryInPlace` (V10) trước rồi mới tìm nguyên nhân.

### 3.4 Tiến trình, ghi chú và log khi có lỗi hoặc ngoại lệ

Mỗi lỗi hoặc ngoại lệ để lại đủ ba dấu:

1. **Dòng tiến trình** khách đọc trong app: tiếng Việt, emoji theo bộ đã thống nhất, mã công khai ở cuối, không có chữ kỹ thuật
   (`fileId`, `listener`, `timeout`, `zca`, đường dẫn tệp…).
2. **Ghi chú của data** (`auto_campaign_input_data.note`) và dòng lịch sử (`auto_campaign_details.log`): khách xem lại sau;
   khi chiến dịch bị tạm dừng thì thêm **ghi chú chiến dịch** nói rõ khách cần làm gì.
3. **Bản ghi kỹ thuật** trong DB, không hiện cho khách: trường `media` trong tín hiệu lỗi (`auto_engine_outcomes.signal`) và trong `data` của
   dòng lịch sử (cả lượt gửi được, để có mẫu số khi đo).

Log trên máy (console Desktop, `server.log` của VPS, log Fly) chỉ để xem thêm: Desktop không lưu, log Fly mất sau khoảng 1 giờ, nên mọi số đo
phải lấy được từ DB. Bộ chạy cũ chỉ được thêm bản ghi kỹ thuật vào dòng lịch sử, không đổi câu.

Bản ghi kỹ thuật `media` (dùng chung Desktop, App Server, Fly; ~200–400 byte):

```
media: {
  runtime: 'desktop' | 'server' | 'fly', sequence: 'combined' | 'media_then_content' | …,
  stage: 'download' | 'upload' | 'wait_file_done' | 'send' | 'done',   // bước cuối cùng đã tới
  files: [{ ext, kind: 'image' | 'video' | 'file', bytes, downloadMs, uploadMs, fileDoneMs }],
  totalBytes, elapsedMs, timeoutMs,                                      // đo bằng đồng hồ đơn điệu (monotonicNow)
  zaloRequestStarted, earlyFileDone, listenerClosed,                     // V1, V2, V3
  attempts: 1 | 2, firstAttempt?: { stage, elapsedMs, reason },         // V5
  noMsgId?: true                                                         // Zalo trả thành công mà không có mã tin
}
```

Không ghi đường dẫn tệp trên máy khách, không ghi địa chỉ tải đầy đủ; đuôi tệp, loại và dung lượng là đủ để đo.

| Sự kiện | Dòng tiến trình (khách thấy) | Ghi chú data / chiến dịch | Bản ghi kỹ thuật |
|---|---|---|---|
| Gửi được ngay | "✅ Đã gửi tin nhắn đến <tên>" (như hôm nay) | Dòng lịch sử thành công | `stage: done`, `attempts: 1`, thời gian từng bước |
| Gửi được sau khi thử lại (V5) | "⚠️ Zalo chưa nhận xong video, đang gửi lại cho <tên>" rồi "✅ Đã gửi tin nhắn đến <tên>" | Dòng lịch sử thành công | `attempts: 2`, `firstAttempt` |
| V2 bắt được "tải xong" tới sớm | Không in (không phải lỗi) | — | `earlyFileDone: n` |
| Chưa gửi, về hàng đợi (V1 / V3, đã hết lượt thử lại) | "⚠️ Nhắn tin "<tên>": Zalo chưa nhận xong video, chưa gửi gì cho người này, sẽ gửi lại lúc HH:MM (mã)" nếu anh chọn mã riêng; NET01 nếu dùng lại NET01 | Ghi chú data "⏳ … chạy tiếp lúc …" (như hôm nay) | `stage: upload` hoặc `wait_file_done`, `zaloRequestStarted: false`, `listenerClosed` |
| 4 lần liền như trên, chiến dịch tạm dừng | Lý do rồi "⏸ Chiến dịch "<tên>" đã được tạm dừng." (như hôm nay) | Ghi chú chiến dịch: câu ở mục 4 | Như trên, kèm chuỗi lỗi |
| Không rõ đã tới (đã gọi gửi rồi hết giờ) | "⚠️ Nhắn tin "<tên>": … (UNK01)" (như hôm nay) | Như hôm nay | `stage: send`, `zaloRequestStarted: true` |
| Giao một phần (V6, V9) | "⚠️ Nhắn tin "<tên>": Người nhận đã nhận video nhưng chưa nhận được chữ" / "… đã nhận chữ nhưng chưa nhận được video" | Dòng lịch sử thất bại, `data.partialSend` (như V647) | `media` + `partialStage`, `mediaKind` |
| Không tải được tệp từ kho | Như V687 hôm nay | Như hôm nay | `stage: download`, `downloadMs`, số byte đã tải |
| Không mở được kết nối tới máy tệp Zalo (tổ chức 2131) | NET01 như hôm nay | Như hôm nay | `stage: upload`, câu lỗi gốc (có địa chỉ máy Zalo) |
| Form chặn / nhắc (V8) | Thông báo trên form khi lưu | — | — |
| Lỗi chưa phân loại | Như hôm nay (mã chung) | Như hôm nay | `media` đầy đủ + câu lỗi gốc, để lần sau phân loại |

Ngoại lệ cần ghi rõ, không để im:

- **Thử lại tại chỗ mà lần hai cũng hỏng**: bản ghi giữ cả hai lần (`firstAttempt` + lỗi lần hai). Lần hai "không rõ" thì đóng người nhận như T5.
- **Hàng rào đóng không sạch** (dọn hàm chờ lỗi, yêu cầu bị chặn sau khi đóng): ghi một dòng log `[ZaloMedia] late_request_blocked` kèm
  mã lượt; dòng này là bằng chứng T2 đang chặn đúng, đếm được trong `server.log` của VPS.
- **Zalo trả thành công không có mã tin**: giữ "đã gửi" như hôm nay, ghi `noMsgId: true` (trùng số đo của mục `msgId` rỗng trong CLAUDE.md).
- **Giờ máy bị chỉnh giữa lúc gửi**: mọi số giây đo bằng `monotonicNow()`, không bằng `Date.now()`.
- **Công tắc V10 đang tắt một phần**: bản ghi ghi phần nào đang tắt, để số đo không lẫn.

Theo dõi sau khi đưa lên: một script chỉ đọc (đặt cạnh các script engine trong `scripts/`) in mỗi ngày tỉ lệ hỏng theo nơi chạy, theo `stage`,
theo dung lượng; số lượt V5 gửi được ở lần hai; số `earlyFileDone`, `listenerClosed`; và câu dò trùng của mục 3.3.

## 4. Câu cho khách (cần anh duyệt)

| Khi nào | Câu đề xuất |
|---|---|
| V1 / V3, nếu dùng mã mới | "Zalo chưa nhận xong video, chưa gửi gì cho người này. Hệ thống sẽ gửi lại." |
| V6 cách B, hỏng ở video | "Người nhận đã nhận chữ nhưng chưa nhận được video." (cùng kiểu câu Z127 của V647) |
| V6 cách A, hỏng ở chữ (V9) | "Người nhận đã nhận video nhưng chưa nhận được chữ." (thay chữ "ảnh" của V647 khi tệp là video; tệp khác dùng "tệp") |
| V5, đang thử lại tại chỗ | "⚠️ Zalo chưa nhận xong video, đang gửi lại cho <tên>" |
| Ghi chú chiến dịch khi tạm dừng vì 4 lần liền chưa gửi được video (nếu dùng mã riêng) | "Zalo nhiều lần chưa nhận xong video. Kiểm tra mạng của máy chạy chiến dịch, hoặc dùng video nhỏ hơn 20 MB, rồi bấm Tiếp tục." |
| V8, Zalo trình duyệt | "Tài khoản Zalo trình duyệt chỉ gửi được ảnh JPG, PNG, WEBP hoặc GIF. Bỏ video, hoặc chọn tài khoản Zalo đăng nhập bằng QR." |
| V8, video không phải `.mp4` (sau thử d) | "Video .mov sẽ đến người nhận dưới dạng tệp, phải tải về mới xem được. Đổi sang .mp4 để người nhận xem ngay." |
| V8, video lớn | "Video trên 20 MB gửi chậm và dễ lỗi hơn. Nên dùng video nhỏ hơn." |

## 5. Kiểm thử

- Hàng rào media: thêm ca vào `scripts/campaign-media-timeout-smoke-test.cjs`: treo ở tải lên, chưa gửi → "chưa gửi"; đã gửi chữ rồi treo → giữ "không rõ";
  kết nối nghe đóng giữa lúc chờ; `file_done` tới trước khi đăng ký (V2) → gửi được, đếm 1 lần. Dùng zca-js thật với máy chủ HTTP + WebSocket giả
  (như `scripts/zalo-listener-stop-retry-smoke.cjs`), có đối chứng bản cũ treo.
- Lõi: `node scripts/campaign-engine-desktop-smoke.cjs`, bộ kịch bản engine (`scripts/engine-v2-scenarios/run.cjs`) với `SCENARIO_MEDIA_FAIL`, thêm ca V6.
- Fly: ChatApi `npm run verify`, bài của `campaignMediaExecution.test.ts`, `campaignMediaSdk.test.ts`.
- Form: luật V8 dùng chung, bài kiểm hợp đồng so md5 bản chép như các luật `src/shared` khác; giao diện Desktop + Web e2e.
- Chống gửi trùng (mỗi quy tắc T1–T10 một ca, máy chủ Zalo giả **đếm số tin chữ và số tin tệp mỗi người nhận nhận được**, phải đúng 1):
  - T2: bỏ lần gửi lúc đang chờ "tải xong", rồi cho `file_done` tới muộn → 0 yêu cầu gửi sau khi đóng, có dòng `late_request_blocked`;
  - T1: hết giờ đúng lúc yêu cầu gửi vừa đi (đặt hạn sát thời điểm gửi, lặp 1.000 lần với độ lệch ngẫu nhiên) → không lần nào bị gắn "chưa gửi";
  - T5: thử lại tại chỗ → tổng số tin tới người nhận đúng 1; lần thử lại treo tiếp → không có lần thứ ba;
  - T6 (Fly): lần thử lại có khoá lệnh khác; worker gọi lại cùng khoá → nhận dòng lệnh cũ, không gửi lần hai;
  - T7: V6 với chữ → số tin chữ đúng 1 ở cả cách A và B;
  - T3: hạn bước Desktop / hạn chờ lệnh Fly ngắn hơn hàng rào (cấu hình sai cố ý) → ghi "không rõ", không gửi lại;
  - T9: data về hàng đợi rồi chạy lại → kết bạn, tag, đổi tên chạy đúng 1 lần.
- Giả lập dài: bộ kịch bản engine (`scripts/engine-v2-scenarios/run.cjs`) thêm chế độ treo / đóng kết nối nghe / `file_done` sớm ngẫu nhiên ở từng bước
  của tin có video, chạy nhiều hạt giống; bất biến "không người nhận nào nhận một nội dung hai lần" và "mọi lượt có tệp có bản ghi `media`".
- Tiến trình và ghi chú: mọi kết quả lỗi có `media.stage`; câu cho khách (tiến trình, ghi chú data, ghi chú chiến dịch) không chứa chữ kỹ thuật
  (kiểm bằng danh sách từ cấm: `fileId`, `listener`, `timeout`, `zca`, `upload`, đường dẫn tệp); bộ chạy cũ vẫn in đúng câu cũ.
- Sau khi đưa lên: đo lại đúng các câu ở mục 1 sau 7 ngày (tỉ lệ hỏng theo nơi chạy, theo dung lượng, theo `stage`, số lượt V1 về hàng đợi rồi gửi được,
  số lượt V5 gửi được ở lần hai, số lần V2 xảy ra) và câu dò trùng của mục 3.3 (phải ra 0).

### 5.1 Kết quả kiểm thử trước khi làm (04/12/2026)

Anh yêu cầu kiểm thử trước khi làm. Chỉ chạy trên máy thử: không gọi Zalo thật, không gửi tin cho ai, DB production chỉ đọc.
Bộ giả lập, bản thử và cách chạy lại: [docs/zalo-video-send-test/](zalo-video-send-test/README.md). Bản thử (V1 + V2 + V3 + V6 cách A, V5 bật riêng)
chưa áp vào nhánh nào.

Cách thử: code thật của app (zca-js 2.1.2, hàng rào media, `zaloRuntimeService.sendMessage`, cổng Desktop, lõi engine v2, hàm DB engine như production)
chạy với máy Zalo giả có tiêm lỗi; máy giả **đếm số chữ và số video mỗi người nhận thật sự nhận được** rồi so với kết quả app ghi. So ba bản:
hiện tại, bản thử, bản thử + V5. Bộ lỗi "video" chỉ gồm lỗi đã thấy trên production (mạng đứt lúc tải lên, `file_done` tới sớm / không tới / tới muộn,
kết nối nghe đóng), tỉ lệ cao hơn thực tế để đi qua mọi nhánh.

Lỗi "video", 3 hạt giống × 50 người nhận mỗi ô:

| Tin | Bản | Đủ và app ghi gửi được | Chỉ nhận chữ, app đóng UNK01 | Không nhận gì, app đóng UNK01 | Gửi trùng | Chiến dịch tạm dừng | Thử lại tại chỗ |
|---|---|---|---|---|---|---|---|
| 1 video + chữ thường | hiện tại | 80 / 150 | 70 | 0 | 0 | 8 | |
| | bản thử | 150 / 150 | 0 | 0 | 0 | 2 | |
| | bản thử + V5 | 150 / 150 | 0 | 0 | 0 | 0 | 27 |
| 2 video + chữ | hiện tại | 77 / 150 | 0 | 73 | 0 | 68 | |
| | bản thử | 150 / 150 | 0 | 0 | 0 | 45 | |
| | bản thử + V5 | 150 / 150 | 0 | 0 | 0 | 24 | 57 |

- Code hiện tại tái hiện đúng production: 1 video + chữ thì người nhận chỉ có chữ mà app ghi "không rõ"; 2 video thì người nhận không có gì mà vẫn bị đóng.
- Bản thử: mọi người nhận rốt cuộc nhận đủ, không ai nhận một nội dung hai lần. `file_done` tới sớm (V2): máy giả phát 1.009 lần, bản thử dùng được 925
  (số còn lại tới khi lần gửi đã bỏ, không dùng lại, đúng T8).
- Tạm dừng chiến dịch là do 4 lượt lỗi liền (máy giả hỏng 25–50% số lượt, rất cao so với thực tế). UNK01 hôm nay cũng cộng chuỗi lỗi nên V1 không làm
  dừng nhiều hơn; V5 giảm rõ (45 → 24, 2 → 0) vì nhiều lượt gửi được ngay ở lần thử lại.
- Lỗi dày hơn (thêm lỗi ở lệnh gửi: đứt kết nối, Zalo trả lỗi, treo), 13 hạt giống × 2 tin × 2 bản thử, 2.600 người nhận: 0 gửi trùng; mọi ca còn "không rõ"
  đều là lỗi sau khi lệnh gửi đã đi (đối chiếu số lỗi tiêm ở lệnh gửi từng lượt), đúng thiết kế (không gửi lại khi không chắc).
- Tổng 76 lượt, 3.800 người nhận, cả ba bản: **0 gửi trùng**.
- T1 / T2 (`t1.cjs`): 1.000 lần hết hạn đúng lúc lệnh gửi vừa đi; bản thử gắn "chưa gửi" 388 lần, **0 lần** Zalo đã nhận lệnh gửi, **0 yêu cầu** lọt ra
  sau khi hàng rào đóng.

Tìm ra khi thử (đã sửa ở mục 3.1): dấu "chưa gửi" một mình không đổi được UNK01 thành NET01 vì luật tín hiệu xếp `campaign_media_timeout` là UNK01 ở mọi pha;
cổng phải gửi kèm `errorCode` NET01.

Đối chiếu lượt lỗi thật 7 ngày tới 04/12 (chỉ đọc, chiến dịch có video, lượt nhắn tin; 104 lượt UNK01):

| Nhóm | Lượt | Với phương án |
|---|---|---|
| Hết hạn 180 / 90 giây ở tin từ 2 tệp (Desktop 55, VPS 16) và 1 video + chữ thường (VPS 4), có 1 lượt chọn ngẫu nhiên 1 tệp | 76 | Thành "chưa gửi", gửi lại (V1; V6 cách A cho 1 video + chữ). zca-js chỉ gọi gửi sau khi mọi tệp tải xong, và lượt gửi được chỉ mất 5–12 giây, nên hết 180 giây là đang chờ `file_done` |
| "Listener Zalo chưa sẵn sàng / đã đóng" (Desktop, tổ chức 2131, bản 9.6.0) | 9 | Bản Desktop hiện tại đã ghi NET01; khách cập nhật là hết |
| "Stop retry" (VPS 57452), mạng đứt ở lệnh gửi | 18 | Giữ "không rõ" (lệnh gửi đã đi) |
| Fly, chữ định dạng gửi trước rồi video hết hạn | 1 | Giữ "giao một phần" |

Khoảng 85 / 104 lượt (82%) thành gửi lại được thay vì đóng người nhận. Phần "lệnh gửi chưa đi" của 76 lượt hết hạn là suy từ code zca-js và thời gian gửi,
DB hôm nay không ghi được điều này (V7 sẽ ghi).

Chưa thử được: đường Fly (ChatApi) và Zalo thật (mỗi lần tải lên một `fileId` mới, `file_done` tới qua kết nối nghe là giả định đọc từ zca-js);
V6 cách B; V4.

## 6. Việc cần anh quyết

1. V1 / V3 dùng lại NET01 (không migration, khách thấy "Kết nối mạng bị gián đoạn") hay thêm mã riêng với câu ở mục 4?
2. V6: video trước rồi chữ (A, em đề xuất: thống nhất với tin nhiều tệp và gửi lại được), hay giữ chữ trước (B)?
3. V8: chặn lưu hay chỉ nhắc cho Zalo trình duyệt + video (em đề xuất chặn, vì chắc chắn hỏng); ngưỡng "video lớn".
4. Đợt 2: anh cho hai tài khoản Zalo thử và đồng ý gửi tin thật giữa hai tài khoản đó không.
5. Tổ chức 2131: có liên hệ khách để hỏi mạng / thử bản dev IPv4 không.
6. Câu cho khách ở mục 4 (gồm câu thử lại, câu giao một phần theo loại tệp, ghi chú chiến dịch khi tạm dừng).

Về chống gửi trùng: cách A và B của câu 2 đều không gửi trùng (mục 3.3); khác nhau ở chỗ khi hỏng thì người nhận thiếu chữ (A) hay thiếu video (B).

## 7. Thứ tự đưa lên

1. Lõi + Desktop / App Server (V1–V7): build Desktop + App Server, cài VPS (VPS là nơi có nhiều lượt video nhất).
2. ChatApi: chép lõi (`scripts/sync-campaign-engine.cjs`), deploy `zalo_runtime` (hàng rào media, V2) rồi `worker` (hạn chờ lệnh).
   Nếu chọn mã riêng ở mục 6.1: apply migration trước cả hai, nơi chạy cũ không phát mã đó nên không ảnh hưởng.
3. Web / API (V8), rồi iOS.
4. Đo lại 7 ngày bằng script theo dõi (mục 3.4) và câu dò trùng (mục 3.3), rồi mới bàn đợt 2.

Trước bước 1: dòng công tắc `zalo.media_send` (V10) và migration V9 (thay đoạn câu "giao một phần" trong `aka_agent_engine_report_v1`,
làm PostgREST nạp lại schema nên apply ngoài giờ làm việc, gộp với migration khác nếu có). Lõi gửi `mediaKind` trước khi có V9 thì DB bỏ qua trường lạ,
câu giữ như hôm nay. Nếu chọn mã riêng ở mục 6.1 thì gộp vào cùng migration.

## 8. Giới hạn

- Số lượt nhỏ: 48 chiến dịch, Fly chỉ 5. Tỉ lệ theo dung lượng trên VPS lẫn với tài khoản / thời điểm (VPS có lúc nghẽn đĩa và mạng, xem CLAUDE.md).
- Không phân biệt được "treo vì `file_done` tới sớm" với "treo vì kết nối nghe đóng" từ dữ liệu hiện có; V2 / V7 là để đo.
- Chưa biết người nhận thấy video `.mp4` / `.mov` thế nào (thử d).
- Lý do IPv6 ở tổ chức 2131 là suy từ câu lỗi, chưa kiểm trên máy khách.
- Bộ chạy cũ ([campaignScheduler.ts](../src/main/services/campaignScheduler.ts), tổ chức chưa bật engine trên Desktop) không đọc dấu "chưa gửi"; V1 / V3 / V5 chỉ có tác dụng với engine v2.
- Chống gửi trùng dựa vào việc nhận ra yêu cầu tải lên theo đường dẫn (`ZALO_UPLOAD_PATH`). Nâng zca-js mà Zalo đổi đường dẫn tải lên thì mọi yêu cầu
  bị coi là "gửi": app nghiêng về "không rõ" (không trùng, chỉ mất phần lợi của V1 / V5). Kiểm lại danh sách đường dẫn mỗi lần nâng zca-js.
- Cái giá của "không trùng": lượt Zalo đã nhận mà câu trả lời bị mất vẫn bị đóng "không rõ" và không gửi lại; người nhận đó có thể không nhận được gì.
  Phương án chỉ làm số lượt này nhỏ đi (V1–V5), không làm nó về 0.

## 9. Tình trạng code (04/12/2026)

Anh bảo "Đồng ý thực thi". Làm V1, V2, V3, V5, V6 cách A, V7, V8, V9, V10. Chưa làm: V4 (hạn theo dung lượng), đợt 2, nhắc `.mov` của V8 (chờ thử d).

**Câu mục 6 em chọn theo đề xuất** (anh muốn khác thì đổi được, chưa đưa lên đâu):
1. V1 / V3 dùng lại NET01 (cổng gửi kèm `errorCode: 'err_network_offline'`), không thêm mã, không migration riêng. Khách thấy "Kết nối mạng bị gián đoạn (NET01)".
2. V6 cách A: tệp trước rồi chữ; lời gọi tệp không kèm chữ (T7).
3. V8: chặn lưu khi tài khoản Zalo trình duyệt gửi tệp không phải ảnh; video trên 20 MB chỉ nhắc.
6. Câu cho khách theo mục 4 (bỏ câu riêng của NET01 vì dùng lại mã cũ).

**Nhánh** (`claude/zalo-video-send-fix`, chưa PR):
- akaAgent (nền `dev_3` `20c845ee`): lõi `packages/campaign-engine` (`zalo/media.ts`, `zalo/messagePhone.ts`, `runUnit.ts`), hàng rào media
  `src/main/services/campaignMediaExecution.ts`, cổng `desktopZaloPort.ts`, công tắc `zaloMediaSendSettings.ts`, V8 (`src/shared/zaloMediaFormCheck.ts`
  chép nguyên văn WebApp, `src/main/services/zaloMediaFormGuard.ts` chặn ở IPC tạo / sửa, hai form), migration V720 + bản gỡ.
- akaAgentChatApi (nền `dev` `97bd980`): runtime (`accountSupervisor`, `runtimeBridge`, hàng rào media bản chép `zalo-zca-adapter`), worker
  (`flyZaloPort`, `zaloMediaSendSwitches`), lõi chép từ akaAgent (`SOURCE.json` = `2e9a714f`).
- akaAgentWebApp (nền `dev_1` `665e9dd`): luật V8 `packages/control-api/src/zaloMediaFormCheck.ts`, API chặn lưu (`zaloMediaFormGuard.ts`,
  400 `campaign_zalo_browser_media_unsupported`), form Web (dòng nhắc dưới phần nội dung, chặn lúc bấm Lưu). iOS chưa làm.

**Khác phương án:**
- V10: Desktop / App Server không đọc công tắc lúc đăng nhập mà đọc khi có lượt gửi tệp của engine, tối đa 5 phút / lần; lần gửi tệp đầu tiên
  của tiến trình chờ lần đọc đầu (tối đa 5 giây, sửa sau kiểm thử lặp mục 9.1), các lần sau dùng bản đang có (đọc lỗi thì coi như bật, như thiếu
  dòng). Dòng đánh dấu bí mật coi như thiếu dòng, như Fly. Worker Fly đọc qua RPC `aka_agent_chat_aux_settings('media_send')` (vai trò `aka_agent_chat_api`
  không đọc được bảng cài đặt) và gửi xuống runtime chỉ khi có phần bị tắt (payload runtime kiểm khuôn chặt).
- V720 gộp hai việc: câu "giao một phần" theo loại tệp trong `aka_agent_engine_report_v1` (V9) và phạm vi `media_send` cho `aka_agent_chat_aux_settings`.
  Chưa apply: thay thân hàm nên PostgREST nạp lại schema, apply ngoài giờ làm việc khi anh cho. Chưa có V720 thì câu giữ như hôm nay, worker Fly
  coi mọi phần là bật.
- V8 sửa chiến dịch: chỉ chặn khi lần lưu đổi tệp sẽ gửi (so theo tên tệp, vì API chuẩn hoá lại danh sách tệp), loại chiến dịch, cách nhắn hoặc
  loại tài khoản; chiến dịch cũ đang lưu sẵn video bằng Zalo trình duyệt vẫn sửa được lịch, giới hạn, tên.
- Desktop bộ chạy cũ (tổ chức chưa bật engine) giữ nguyên (T10).

**Kiểm thử đã chạy (máy thử, không gọi Zalo thật, DB production chỉ đọc):**
- Bộ giả lập mục 5.1 chạy trên code thật của nhánh (`docs/zalo-video-send-test/sim.cjs --root <akaAgent>`): 1 video + chữ và 2 video + chữ với lỗi "video",
  mỗi ca 50 / 50 người nhận nhận đủ; không lỗi 50 / 50; hai ca lỗi dày (thêm lỗi ở lệnh gửi) còn "không rõ" đúng thiết kế; **0 gửi trùng ở mọi ca**.
- akaAgent: `campaign-media-timeout-smoke-test.cjs`, `campaign-outcome-engine-media-smoke.cjs`, `campaign-engine-desktop-smoke.cjs`,
  `zalo-partial-media-kind-v720-smoke.cjs` (PG17), `zalo-media-form-guard-smoke.cjs` (7 nhóm, md5 trùng WebApp), hai typecheck sạch.
- ChatApi: `npm run verify` 268 tệp / 3.671 bài đạt.
- WebApp: typecheck mọi gói; `control-api` 1.070 bài, API 3.055 bài đạt (2 bài `proxyCheck` hỏng khi chạy cả bộ lúc máy bận, chạy riêng đạt);
  Web 1.801 / 1.807 bài đạt: 5 bài `CampaignDetailDock` hỏng y hệt trên `dev_1` gốc ("UiFeedbackProvider chưa sẵn sàng"), 1 bài
  `CampaignFormAiSession` chạy riêng thì đạt.
- Form Desktop trên Electron (`run-campaign-data-validation-ui-smoke.cjs`): 14 ca đạt, ca "chưa có group URL hợp lệ" hỏng y hệt trên `dev_3` gốc
  (câu báo đổi ở #912). Chưa có bài giao diện riêng cho dòng nhắc / chặn của V8 (luật và đường chặn ở IPC có bài `zalo-media-form-guard-smoke.cjs`).

### 9.1 Kiểm thử lặp (04/12/2026)

Anh bảo "Kiểm thử và cải tiến … làm như vậy cho đến khi ít nhất 3 vòng không còn vấn đề gì cả". Bộ thử ở `scripts/zalo-video-fuzz/`, một vòng
là `CHAT_REPO=<akaAgentChatApi> WEBAPP_REPO=<akaAgentWebApp> LC_ALL=C bash scripts/zalo-video-fuzz/round.sh <seed> <mẫu thật.json> <thư mục> [số lượt giả lập]`:

- `form-fuzz.cjs`: luật V8 (WebApp `control-api`, bản chép Desktop) so với bước kiểm CFG10 của lõi engine, 8.500 ca / vòng từ mẫu chiến dịch thật
  và mẫu cố ý sai (đuôi hoa thường, không đuôi, `data:`, kiểu MIME sai, mục nâng cao rỗng, tài khoản Zalo trình duyệt + Server…).
- `switches-fuzz.cjs`: đọc công tắc `zalo.media_send` ở Desktop và Fly với 1.500 dòng cài đặt ngẫu nhiên (sai khuôn, chuỗi "False", dòng bí mật…).
- `v720-fuzz.cjs`: câu "giao một phần" của V720 (tách nguyên văn khỏi thân hàm, chạy trên PG cục bộ) so với quy tắc viết độc lập; loại tệp và chữ
  dòng tiến trình của lõi; luật chú thích V6A so với `path.extname` của Node (Windows lẫn Mac).
- `v6a-real.cjs`: tên tệp thật trong mẫu (đường dẫn Windows / Mac, URL kho) cộng 2 biến thể sai mỗi tệp (đổi hoa thường đuôi, thêm khoảng trắng,
  bỏ đuôi, `?`, `#`, đuôi lạ): quyết định "cho chữ làm chú thích" của lõi và quyết định "chờ Zalo báo tải xong" của Desktop so với zca-js 2.1.2 ở
  từng nơi chạy (Desktop tệp trên máy / tệp tải về, Fly theo tên runtime đặt).
- `send-sim.cjs` (14 lượt / vòng): code thật của Desktop (bộ chạy engine, `zaloRuntimeService` gửi tin, hàng rào media, zca-js 2.1.2 thật) với máy
  Zalo giả có lỗi tiêm ngẫu nhiên (đứt mạng lúc tải lên / gửi, `file_done` đến sớm / không đến, kết nối nghe đóng, chậm) và công tắc ngẫu nhiên;
  25 người nhận / lượt, đếm từng người nhận nhận được gì. Bất biến: không ai nhận trùng một tệp / một chữ, chữ không đi trước tệp khi lõi gộp, công
  tắc tắt thì không thử lại / không dùng `file_done` sớm, "chưa gửi" chỉ khi thật sự chưa gửi, zca-js chờ `file_done` thì app phải đã mở kết nối
  nghe (từ vòng 5; móc ở máy chủ giả, vì hàng rào media thay `uploadCallbacks.set` và gọi thẳng `Map.prototype.set`).
- Mẫu thật: mỗi vòng một mẫu mới 1.600 chiến dịch Zalo trong 365 ngày (500 của tài khoản Zalo trình duyệt), đọc DB production chỉ đọc.

**Lỗi tìm ra và đã sửa** (đều chưa đưa lên đâu, cùng nhánh):
1. Vòng 1, V8: luật chặn lưu lệch bước kiểm CFG10 của lõi (công tắc "Nhắn tin" chỉ xét ở nhắn theo SĐT, tài khoản Zalo trình duyệt chạy Server bị
   bỏ qua, đoán loại tệp khác lõi khi đường dẫn / URL / tên không có đuôi) nên form chặn nhầm hoặc bỏ sót. Sửa luật chọn tệp và đoán loại tệp đúng
   như lõi (WebApp trước, chép nguyên văn sang Desktop, md5 trùng).
2. Vòng 1, V10: Desktop đọc cả dòng `zalo.media_send` đánh dấu bí mật trong khi Fly bỏ qua (RPC chỉ trả dòng không bí mật). Desktop bỏ qua như Fly.
3. Vòng 2, V10: tắt "thử lại tại chỗ" hay "dùng `file_done` đến sớm" không có hiệu lực ở lần gửi tệp đầu tiên sau khi mở app / khởi động worker
   (chưa đọc xong công tắc thì coi như bật). Lần gửi tệp đầu chờ lần đọc đầu (tối đa 5 giây), Desktop (`zaloMediaSendSwitchesReady`) và Fly (`ready()`).
4. Vòng 2, V6A: zca-js chỉ cho chữ làm chú thích khi đuôi đúng `jpg` / `jpeg` / `png` / `webp` viết thường; lõi viết thường đuôi trước khi so nên
   ảnh `.JPG` (mẫu thật: 172 tệp `.JPG`, 34 `.PNG`, 26 `.JPEG`) bị lõi coi là gửi chung một lần mà zca-js lại gửi chữ trước: chữ tới trước ảnh, ảnh
   hỏng thì ghi "không rõ" thay vì "đã gửi một phần". Lõi so phân biệt hoa thường (`zaloMediaCaptionable`, `zcaFileExtension`); Fly: worker tính sẵn
   tên tệp runtime sẽ đưa zca-js (`uploadName`, hàm `campaignMediaUploadFileName` dùng chung runtime / worker).
5. Vòng 3 (bộ thử mở rộng), Desktop: quyết định mở kết nối nghe và hạn 180 giây (`requiresZaloUploadCallback`) đọc đuôi kiểu URL (viết thường, bỏ
   `?` / `#`), khác zca-js: ảnh `.GIF` viết hoa, tệp `a.png#1`, tệp tên `.jpg` zca-js tải như tệp thường và chờ `file_done`, nhưng app không mở kết
   nối nghe và chỉ chờ 90 giây. Sửa: đọc đuôi bằng `path.extname` như zca-js (cùng module trong tiến trình); app chỉ đưa zca-js đường dẫn tệp.

Mỗi bộ dò đã kiểm ngược (trả lại code cũ, bộ dò phải báo): giả lập gửi bắt "chữ tới trước tệp" với luật V6A cũ; `v720-fuzz` phần 3 báo 492 ca;
`v6a-real` báo 6.784 ca (luật chú thích cũ) và 903 ca (cách đọc đuôi cũ của `requiresZaloUploadCallback`); giả lập gửi cấu hình `hash_png_text`
với cách đọc đuôi cũ báo 5 / 5 người nhận "app không chờ tải xong mà zca-js chờ file_done".

**Các vòng:**

| Vòng (seed, mẫu) | Kết quả |
|---|---|
| 1 | Lỗi 1, 2 |
| 2 | Lỗi 3, 4 |
| 3 (pool r3) | Bộ cũ sạch; bộ thêm `v6a-real` phần chờ "tải xong" bắt lỗi 5 |
| 4 (pool r4) | Sạch: form 8.500 ca, công tắc 1.500, V720 3.000 × 3 phần, `v6a-real` 13.590 tên (9.060 biến thể sai), 14 giả lập / 350 người nhận |
| 5 (pool r5) | Sạch (bộ giả lập đã có bất biến chờ "tải xong" + cấu hình `hash_png_text`): form 8.500, `v6a-real` 11.907 tên, 14 giả lập / 350 người nhận |
| 6 (pool r6) | Sạch: form 8.500 ca, công tắc 1.500, V720 3.000 × 3 phần, `v6a-real` 12.840 tên (8.560 biến thể sai, 0 chỗ app không chờ mà zca-js chờ), 14 giả lập / 350 người nhận: 0 gửi trùng, 0 báo thành công khi chưa đủ |

Vòng 4, 5, 6 sạch liền (mỗi vòng mẫu thật mới lấy ngẫu nhiên chỉ đọc từ production, hạt giống khác). Ở cả ba vòng, "không gửi được gì mà ghi không rõ (UNK01)" chỉ có ở giả lập lỗi mạng lúc gửi (`stress`: 1 / 6 / 4 người nhận), đúng quy tắc T: lệnh gửi đã đi mà không có câu trả lời thì không được nói "chưa gửi"; giả lập chỉ lỗi tải video (`video`) không có ca nào.

**Vòng mở rộng: giả lập đường Fly** (anh yêu cầu lại cùng câu). Thêm `fly-sim.cjs` (10 lượt / vòng, `round.sh` tham số thứ năm): code thật của
worker (`FlyEngineRunner`, `flyZaloPort`, lõi engine), bộ điều phối lệnh của Chat Core (`markFailed`, `waiting_socket`, khoá lệnh trùng theo
`unitToken` + `stepKey`, `-retry1` khi thử lại tại chỗ), runtime (`AccountSupervisor`, hàng rào media 180 giây, `ZaloRuntimeCommandTimeoutError`)
và zca-js 2.1.2 thật, với kho tệp + máy Zalo giả có lỗi tiêm (kho trả 500 / đứt, đứt khi tải lên / gửi, `file_done` sớm / không đến / kết nối nghe
đóng, Chat Core không trả lời / mất kết quả). Cấu hình cố định (video, PDF, GIF, `.JPG`, `a.png#1`, URL có `?`, tên không đuôi, tên khác URL) và cấu
hình `pool`: tệp ảnh thật của chiến dịch Zalo Server lấy từ mẫu, đúng khuôn production `{name, cloudUrl, mimeType}`, kèm biến thể sai cố ý. Hạn lệnh
của worker như production (210 giây, hàng rào 1,5 giây cho nhanh) để có thử lại tại chỗ thật.

6. Lúc dựng giả lập Fly (trước vòng 7), Fly + lõi: tên hiển thị không đuôi mà URL là `.mp4` (zca-js nhận theo tên runtime đặt từ URL) thì câu "giao một phần" nói "tệp" thay vì
   "video". Lõi xét loại tệp theo `uploadName` (tên zca-js thật sự nhận) trước tên hiển thị (`zaloMediaFileKind`, cả `ext` trong bản ghi `media`);
   Fly: tên rơi về `.bin` thì lấy loại theo `mimeType` của mục. Kiểm ngược: hạt giống 14 trên code cũ báo 5 ca, code mới 0.

Sửa ở bộ thử (không phải lỗi app): đếm "gửi tệp quá 2 lần" phải theo từng lượt data (`unitToken`) và giả lập khoá lệnh trùng của Chat Core; hạn lệnh
4,5 giây làm thử lại tại chỗ không bao giờ chạy (đổi về 210 giây); mục `pool` thiếu `mimeType` (đổi về đúng khuôn production); vòng 12 báo 22 "gửi
trùng" vì mẫu thật có 3 ảnh khác nhau cùng tên `image.png` và bộ thử đếm theo tên (nay mỗi tệp trên kho mang dấu nội dung riêng, đếm theo dấu; kiểm
ngược bằng bản cố ý gửi một ảnh hai lần: báo 6 / 6 người nhận).

| Vòng (seed, mẫu) | Kết quả (mỗi vòng: form 8.500, công tắc 1.500, V720 3.000 × 3, `v6a-real` ~12.000 tên, 12 giả lập Desktop / 300 người nhận, 10 giả lập Fly / 250 người nhận) |
|---|---|
| 7, 8 | Sạch nhưng chưa có lượt thử lại tại chỗ trên Fly (hạn lệnh bộ thử quá ngắn), không tính |
| 9 | Lỗi của bộ thử (mục `pool` thiếu `mimeType`) |
| 10, 11 | Sạch |
| 12 | Lỗi của bộ thử (đếm tệp theo tên) |
| 13 (pool r13) | Sạch: Fly 41 lượt thử lại tại chỗ, 0 gửi trùng |
| 14 (pool r14) | Sạch: Fly 29 lượt thử lại tại chỗ, 0 gửi trùng |
| 15 (pool r15) | Sạch: Fly 20 lượt thử lại tại chỗ, 0 gửi trùng |

Vòng 13, 14, 15 sạch liền. "Không gửi được gì mà ghi UNK01" trên Fly chỉ ở giả lập lỗi mạng lúc gửi (`stress`: 9 / 7 / 4 người nhận), giả lập chỉ
lỗi tải video (`video`) 0 ca ở mọi vòng.

**Thứ tự đưa lên** (cần anh cho từng bước; bản cập nhật ở mục 9.2):
1. Apply V732 (trước là V720) ngoài giờ làm việc (gộp với migration khác nếu có).
2. ChatApi: deploy `api` → `zalo_runtime` → `worker` (runtime kiểm khuôn tin chặt, `api` cũ từ chối trường mới).
3. Desktop + App Server: build, cài VPS.
4. Web / API (V8).
5. Sau 7 ngày: đo lại mục 1 và câu dò trùng mục 3.3 (phải ra 0; có ca thì tắt `retryInPlace` của `zalo.media_send`).

### 9.2 Tiếp quản và gộp nhánh chính (07/12/2026)

Anh tiếp quản nhánh (dung688 làm tới 04/12) và chốt **V6 cách A** (tệp trước, chữ sau) sau khi xem so sánh A / B. Anh bảo "Làm luôn" bốn việc bắt
buộc trước khi mở PR; làm trên cùng nhánh ở cả ba repo, commit trên máy, chưa đẩy, chưa PR:

1. **akaAgent:** gộp `dev_3` (`843b598a`). Xung đột chỉ ở `CLAUDE.md`, `scripts/engine-v2-scenarios/bootstrap.cjs` (khối V732 và V722 cùng chèn
   cuối hàm, giữ cả hai) và import của `campaignHandlers.ts` (giữ cả chặn lưu V8 lẫn `campaignBlockedTargetsService` mới của `dev_3`).
2. **V720 → V732:** V725 / V727 đã sửa `aka_agent_engine_report_v1` sau khi viết V720 (production `ded04ffd…`, V720 đòi `1b890b6b…` nên sẽ tự dừng ở
   bước kiểm), và số 720 trùng nhánh `claude/anon-rls-lockdown`. Bộ sinh `scripts/build-v732-sql.cjs` lấy thân từ `build-v727-sql.cjs` (md5 trùng
   production đọc 07/12); đoạn thay giữ nguyên; `aka_agent_chat_aux_settings` vẫn trùng bản 04/12 (`3d617a07…`). report_v1 `ded04ffd…` → `79de5ad3…`.
   Số V729–V731 đã có người giữ (V730 đã apply), kiểm lại sổ ngay trước khi apply. Bài kiểm, bộ thử và `SCENARIO_V720` đổi sang V732.
3. **ChatApi:** gộp `dev` (`6c04a29`). ChatApi #243 (merge `dev` 07/12, chưa deploy `zalo_runtime`) đã sửa cùng lỗi "tải xong tới sớm" cho mọi lần
   gửi tệp, kể cả Chat Web. Giữ #243, bỏ bản V2 riêng của nhánh trong hàng rào media runtime; hàng rào thêm `allowEarlyFileDone` /
   `noteEarlyFileDoneServed` để `recoverEarlyFileDone` (tuỳ chọn mới `shouldRecover`) hỏi công tắc `zalo.media_send` `earlyFileDone` của lần gửi
   chiến dịch và đếm vào số đo `media`. Ngoài lần gửi chiến dịch (Chat) và khi không truyền tuỳ chọn thì luôn dùng như #243. Desktop / App Server
   giữ V2 của nhánh (không có #243). Lõi engine chép lại từ akaAgent `66a94686`: kéo theo lõi V729 (bỏ bạn bè tài khoản đã chặn khi lấy danh
   sách đầu lượt, mặc định tích) đã có ở akaAgent `dev_3` mà ChatApi chưa có; deploy `worker` là Fly có luôn hành vi đó.
4. **WebApp:** gộp `dev_1` (`626fd7fb`), không xung đột.

Kiểm thử sau khi gộp:
- akaAgent: hai typecheck sạch; `campaign-media-timeout-smoke-test`, `campaign-outcome-engine-media-smoke` (23), `campaign-engine-desktop-smoke` (12),
  `zalo-media-form-guard-smoke` (7, md5 trùng WebApp sau gộp), `zalo-partial-media-kind-v732-smoke` (9), `v732-fuzz` 1.500 ca, `switches-fuzz` 1.500 ca.
- Giả lập gửi tệp trên code đã gộp (ChatApi đã gộp làm `CHAT_REPO`): `send-sim` 6 lượt / 150 người nhận, `fly-sim` 8 lượt / 200 người nhận
  (dùng `file_done` sớm qua #243: 7/10, 5/5, 7/7) và 3 lượt Fly tắt `earlyFileDone` (`file_done` sớm 4 / 6 / 1, dùng 0): 0 vi phạm.
- ChatApi: `npm run verify` 284 tệp / 3.859 bài đạt.
- WebApp: typecheck mọi gói trừ mobile (lỗi `ConversationResume.tsx` / `conversationResume.ts` khác hoa thường trên ổ đĩa macOS, có sẵn trên
  `dev_1`, nhánh không sửa mobile); `control-api` 1.125 bài, API `aka-agent-control` 1.930 bài đạt; Web 1.852 / 1.860: 5 bài `CampaignDetailDock`
  hỏng y hệt trên `dev_1` gốc, 3 bài `CampaignsPage` chỉ hỏng khi chạy cả bộ lúc máy bận, chạy riêng đạt.

**Thứ tự đưa lên** (thay danh sách ở cuối mục 9.1; cần anh cho từng bước):
1. Apply V732 ngoài giờ làm việc (kiểm lại sổ và md5 report_v1 ngay trước khi apply).
2. ChatApi: deploy `api` → `zalo_runtime` (mang theo cả #243) → `worker` (mang theo lõi V729).
3. Desktop + App Server: build, cài VPS.
4. Web / API (V8).
5. Sau 7 ngày: đo lại mục 1 và câu dò trùng mục 3.3.

### 9.3 Ảnh đuôi viết hoa kèm chữ: một tin (07/12/2026)

Anh hỏi vì sao ảnh cũng bị tách tin, rồi chốt "Gộp thành 1 tin luôn đi". Nguyên nhân ở zca-js 2.1.2: `sendMessage.js:433` chỉ ghép chữ làm chú
thích khi tin có đúng 1 tệp và đuôi đọc bằng `path.extname` (giữ hoa thường) đúng `jpg` / `jpeg` / `png` / `webp`; bước tải ảnh lên
(`uploadAttachment.js:58`) thì viết thường đuôi trước. Nên ảnh `.JPG` / `.PNG` kèm chữ đi hai tin (zca-js: chữ trước, ảnh sau; lõi V6A: ảnh trước,
chữ sau), `.jpg` đi một tin. Đếm 07/12 trên chiến dịch Zalo đang sống: 17 chiến dịch một ảnh đuôi viết hoa kèm chữ.

Cách sửa: đưa zca-js tệp đuôi ảnh viết thường, không đổi zca-js, không đổi lõi.
- **Desktop / App Server:** `zaloSendablePath` (`src/main/services/campaignMediaSource.ts`) chép ảnh đuôi viết hoa trên máy sang tệp tạm
  `campaign-media-…<đuôi viết thường>`; chép lỗi thì gửi tệp gốc như trước. Gọi ở cổng engine (`desktopZaloPort.prepareMedia`, trước khi lõi lập kế
  hoạch, nên lõi và zca-js cùng thấy "ghép được chú thích") và ở `ZaloRuntimeService.sendMessage` (bộ chạy cũ; bản chép xoá khi lời gọi zca-js
  xong, chưa gọi thì xoá khi thoát hàm; quá giờ mà lời gọi còn treo thì giữ tới khi nó xong). `resolveCampaignMediaSource` dùng chung cho tệp đính
  kèm email và Facebook nên KHÔNG chép: người nhận email vẫn thấy tên gốc. Tệp tải từ kho đặt tên tạm theo `getMediaDownloadExtension`, nay trả đuôi
  ảnh viết thường (tên tạm vốn là `campaign-media-…`).
- **Fly:** `campaignMediaUploadFileName` (ChatApi `packages/runtime-protocol`) viết thường đuôi ảnh ở tên runtime đưa zca-js; worker tính
  `uploadName` bằng cùng hàm nên lõi trên Fly cũng thấy đúng.
- Không đổi: `.gif` (zca-js không ghép chú thích cho gif ở mọi hoa thường), `.jfif` / `.tiff` / `.heic` (phải đổi định dạng ảnh, ngoài phạm vi),
  video, tệp. Đổi tên tệp ảnh không đổi gì người nhận thấy (Zalo hiện ảnh, không hiện tên tệp).

Kiểm thử:
- `node scripts/zalo-photo-extension-smoke.cjs` (6 nhóm: hàm thật + `ZaloRuntimeService.sendMessage` thật + luật đọc đuôi thật của zca-js; trên mã cũ
  hỏng ở nhóm đầu).
- `campaign-media-timeout-smoke-test`, `campaign-engine-desktop-smoke` (12), `campaign-outcome-engine-media-smoke` (23),
  `engine-v2-media-network-v687-smoke` (19) đạt; hai bài dựng lại `sendMessage` thêm hàm tách `sendMessageWithZca` và hàm đổi đuôi thật.
- `v6a-real` trên mẫu thật 07/12 (6.072 tệp, 18.216 tên kể cả biến thể sai lệch, 1.532 lần chép): 0 lỗi.
- `send-sim` thêm bất biến "1 ảnh kèm chữ: chữ là chú thích, không thành tin riêng"; 10 lượt (`upper_image_text`, `upper_png_text`, `image_text`,
  `upper_image_video_text`, `hash_png_text` × không lỗi / nhiều lỗi): 0 vi phạm mới. `hash_png_text` nhiều lỗi có 2 vi phạm "câu giao một phần sai
  loại tệp" (tên `pic1.png#1`: zca-js gửi như tệp, lõi gọi là ảnh), y hệt trên mã trước khi sửa: lỗi có sẵn của V732, chưa sửa.
- ChatApi `npm run verify`: 284 tệp / 3.859 bài đạt (hai bài kỳ vọng tên đuôi viết hoa sửa theo tên mới).
- Trọn một vòng `round.sh` hạt giống 41 trên mẫu thật 07/12 (form 4.000 ca, công tắc 1.500, V732 3.000, V6A, 8 lượt Desktop, 6 lượt Fly; có `upper_image_text` và `upper_image_video_text` nhiều lỗi): sạch.

### 9.4 Kiểm thêm và apply V732 (07/12/2026)

Anh bảo "chạy cả 4 mục luôn đi, ok thì apply luôn" (bỏ thử với Zalo thật). Kết quả:
1. Bộ kịch bản sự cố engine v2 (`SCENARIO_V687=1 SCENARIO_V698=1 SCENARIO_V732=1 SCENARIO_MEDIA_FAIL=0.25 run.cjs --rounds 4 --targets 30 --chaos 3`):
   826 lượt, 3.506 lần gửi, 0 vi phạm mới, 0 kịch bản sự cố lỗi (1 lỗi đã biết từ trước: data trùng trong cùng lô chia sẻ).
2. Thêm 2 vòng `round.sh` (hạt giống 42, 43, mẫu thật 07/12): sạch; cùng vòng 41 là 3 vòng sạch liền.
3. Bộ kịch bản sự cố Facebook (`scenarios.cjs --seeds 12 --interrupt 0.08 --pages 3`, vì `runUnit` dùng chung): 0 vi phạm.
4. Chạy thử nguyên văn V732 trên production trong giao dịch tự huỷ (17:34 VN): qua mọi bước kiểm, thân hàm sau khi thay đúng `79de5ad3…` /
   `09cd8021…`; kiểm lại production vẫn bản cũ.

**Apply 17:36:03 VN 07/12/2026** (sổ `20261207103602`, md5 sổ = file `565a0dc6…`, không apply lại): `report_v1` `ded04ffd…` → `79de5ad3…`,
`aka_agent_chat_aux_settings` `3d617a07…` → `09cd8021…`; PostgREST nạp lại schema 2,5 s; 30 giây đó 90 request quá 1 giây, 0 lỗi 5xx / 503;
gọi `report_v1` qua REST sau apply 0 lỗi. Bản app đang chạy không gửi `mediaKind` nên câu giữ như cũ tới khi Desktop / App Server / Fly có nhánh này.
Biên nhận: `migrations/snapshots/zalo-partial-media-kind-v732/apply-receipt.json`; gỡ: `migrations/rollback_v732_zalo_partial_media_kind.sql`.
Còn lại theo thứ tự: đẩy nhánh và PR → ChatApi `api` → `zalo_runtime` (mang theo #243) → `worker` (mang theo lõi V729) → build Desktop + App Server → deploy Web.
