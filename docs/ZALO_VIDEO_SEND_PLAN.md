# Phương án xử lý lỗi gửi video Zalo

04/12/2026. Chỉ nghiên cứu, chưa code, chưa đổi gì trên production (mọi số đo bên dưới là câu đọc chỉ đọc).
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
| V1 | Hết hạn mà lệnh gửi chưa bắt đầu (`zaloRequestStarted` sai) thì gắn dấu "chưa gửi" thay vì "không rõ". Người nhận về hàng đợi, không đóng | Desktop `campaignMediaExecution.ts`, ChatApi bản chép; lõi không đổi (đã đọc dấu này) | Phần lớn UNK01 180 giây thành gửi lại được |
| V2 | Bắt "tải xong" đến sớm: ghi lại mọi sự kiện `upload_attachment` (Desktop đã nghe ở [zaloRuntimeService.ts:2819](../src/main/services/zaloRuntimeService.ts)) theo `fileId` trong 5 phút; trong `trackUploadCallbacks` ([campaignMediaExecution.ts:129](../src/main/services/campaignMediaExecution.ts)) khi zca-js đăng ký chờ một `fileId` đã có `file_done` thì gọi luôn. Đếm số lần xảy ra vào nhật ký | Desktop, ChatApi `zalo-zca-adapter` | Hết loại treo "tới sớm"; có số đo để biết loại treo nào nhiều |
| V3 | Kết nối nghe đóng trong lúc chờ "tải xong" thì cắt ngay bằng dấu "chưa gửi" (nếu lệnh gửi chưa bắt đầu), không chờ đủ 180 giây | Như V1 | Lượt "Listener đã đóng" về hàng đợi, nhanh hơn |
| V4 | Hạn chờ theo dung lượng: 180 giây + 8 giây mỗi MB, trần 10 phút; nâng theo hạn bước gửi engine và hạn chờ lệnh của Fly worker | `zaloRuntimeService.ts:435`, `desktopEngineRunner.ts:35`, ChatApi `accountSupervisor.ts:67` + worker | Video 30 MB trên mạng chậm không bị cắt oan |
| V5 | Thử lại một lần ngay tại chỗ khi V1 / V3 xảy ra (chưa gửi gì nên không trùng), nếu còn đủ hạn của bước | Desktop `desktopZaloPort.sendMedia`, Fly `flyZaloPort.sendMedia` | Bớt lượt về hàng đợi |
| V6 | 1 video (tệp không làm chú thích được) + chữ thường: tách thành hai lời gọi. Hai cách, **anh chọn**: **(A) video trước rồi chữ** (như tin nhiều tệp hôm nay): treo lúc tải lên là chưa gửi gì, gửi lại cả tin; **(B) chữ trước rồi video** (đúng thứ tự người nhận đang thấy): hỏng ở video thì ghi "đã nhận chữ, chưa nhận video", không gửi lại | Lõi [media.ts:92](../packages/campaign-engine/src/zalo/media.ts) (chép sang ChatApi) | Không còn UNK01 cho ca này |
| V7 | Ghi bước hỏng vào tín hiệu: `stage` (tải từ kho / tải lên / chờ tải xong / gửi), dung lượng, số giây, `zaloRequestStarted`, có gặp V2 không | Hàng rào media + cổng Desktop / Fly | Lần đo sau biết chính xác |
| V8 | Form báo trước, ở form thường + form Agent Desktop, Web, iOS: tài khoản Zalo trình duyệt + video → chặn lưu; video không phải `.mp4` → nhắc (chỉ sau khi thử d xác nhận người nhận phải tải về); video lớn → nhắc (ngưỡng anh chọn, gợi ý 20 MB) | `src/shared` + WebApp `packages/campaign-core` (luật dùng chung, chép nguyên văn), API Web chặn lưu như `campaign_content_syntax_invalid` | Khách biết trước, không mất người nhận |

Không đổi DB nếu V1 / V3 dùng lại dấu "chưa gửi" có sẵn: cổng Desktop và worker Fly đã đổi dấu này thành NET01 (về hàng đợi, khoá thao tác 5 phút,
4 lần liền mới dừng chiến dịch). Muốn khách thấy câu riêng thay cho "Kết nối mạng bị gián đoạn (NET01)" thì cần một mã mới chép chính sách NET01
(migration chỉ dữ liệu + luật tín hiệu) — anh chọn ở mục 6.

Tổ chức 2131 (IPv6): đợt 1 chỉ làm người nhận không bị đóng oan. Muốn hết hẳn phải biết vì sao máy đó không nối được tới máy tệp Zalo:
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

## 4. Câu cho khách (cần anh duyệt)

| Khi nào | Câu đề xuất |
|---|---|
| V1 / V3, nếu dùng mã mới | "Zalo chưa nhận xong video, chưa gửi gì cho người này. Hệ thống sẽ gửi lại." |
| V6 cách B, hỏng ở video | "Người nhận đã nhận chữ nhưng chưa nhận được video." (cùng kiểu câu Z127 của V647) |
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
- Sau khi đưa lên: đo lại đúng các câu ở mục 1 sau 7 ngày (tỉ lệ hỏng theo nơi chạy, theo dung lượng, số lượt V1 về hàng đợi rồi gửi được, số lần V2 xảy ra).

## 6. Việc cần anh quyết

1. V1 / V3 dùng lại NET01 (không migration, khách thấy "Kết nối mạng bị gián đoạn") hay thêm mã riêng với câu ở mục 4?
2. V6: video trước rồi chữ (A, em đề xuất: thống nhất với tin nhiều tệp và gửi lại được), hay giữ chữ trước (B)?
3. V8: chặn lưu hay chỉ nhắc cho Zalo trình duyệt + video (em đề xuất chặn, vì chắc chắn hỏng); ngưỡng "video lớn".
4. Đợt 2: anh cho hai tài khoản Zalo thử và đồng ý gửi tin thật giữa hai tài khoản đó không.
5. Tổ chức 2131: có liên hệ khách để hỏi mạng / thử bản dev IPv4 không.

## 7. Thứ tự đưa lên

1. Lõi + Desktop / App Server (V1–V7): build Desktop + App Server, cài VPS (VPS là nơi có nhiều lượt video nhất).
2. ChatApi: chép lõi (`scripts/sync-campaign-engine.cjs`), deploy `zalo_runtime` (hàng rào media, V2) rồi `worker` (hạn chờ lệnh).
   Nếu chọn mã riêng ở mục 6.1: apply migration trước cả hai, nơi chạy cũ không phát mã đó nên không ảnh hưởng.
3. Web / API (V8), rồi iOS.
4. Đo lại 7 ngày, rồi mới bàn đợt 2.

## 8. Giới hạn

- Số lượt nhỏ: 48 chiến dịch, Fly chỉ 5. Tỉ lệ theo dung lượng trên VPS lẫn với tài khoản / thời điểm (VPS có lúc nghẽn đĩa và mạng, xem CLAUDE.md).
- Không phân biệt được "treo vì `file_done` tới sớm" với "treo vì kết nối nghe đóng" từ dữ liệu hiện có; V2 / V7 là để đo.
- Chưa biết người nhận thấy video `.mp4` / `.mov` thế nào (thử d).
- Lý do IPv6 ở tổ chức 2131 là suy từ câu lỗi, chưa kiểm trên máy khách.
- Bộ chạy cũ ([campaignScheduler.ts](../src/main/services/campaignScheduler.ts), tổ chức chưa bật engine trên Desktop) không đọc dấu "chưa gửi"; V1 / V3 / V5 chỉ có tác dụng với engine v2.
