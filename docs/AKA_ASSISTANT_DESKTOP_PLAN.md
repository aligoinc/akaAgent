# Trợ lý aka trên app Desktop: phương án

Ngày 11/12/2026. Trạng thái: đã code (mục 5), chưa deploy API, chưa build / phát hành Desktop. Không đổi DB.

Bản thiết kế (6 bảng): https://claude.ai/artifact/297cDAQZdgQybjWw6G8RaQ

## 1. Anh đã chốt

| # | Câu hỏi | Chốt |
|---|---------|------|
| 1 | Trợ lý nào | Trợ lý aka của khách, giống Web `/assistant` và tab aka của iOS (không phải aka Crm, không phải Hỏi đáp chiến dịch) |
| 2 | Phạm vi | Đủ như Web: Trò chuyện, Hẹn lịch aka, dải "Cần bạn xử lý", ảnh / tệp đính kèm, hồ sơ doanh nghiệp, tùy chọn nhắc việc |
| 3 | Nút Góp ý / Báo lỗi đang có | Gộp vào nút mới |
| 4 | Cách làm khung | Viết riêng trong Desktop (không nhúng trang Web) |
| 5 | Chi tiết khác | Theo đề xuất: số chưa đọc trên nút, bấm thông báo nổi mở khung; ở Trình duyệt / Chat / Tin nhắn Facebook nút thu thành tab mỏng mép phải |

## 2. Trải nghiệm

### 2.1 Nút nổi (bảng 2)

- Một nút tròn 48px, góc dưới phải, cách mép 20px. Thay nút Góp ý 36px hiện tại (`CustomerFeedbackLauncher`).
- Kéo được. Vị trí lưu ở `localStorage` theo máy. Thả gần mép thì hút về mép.
- Trạng thái:
  - Bình thường. Rê chuột hiện nhãn "Trợ lý aka · Ctrl+J".
  - Số đỏ = thông báo chưa đọc + câu trả lời mới chưa xem. Tối đa "9+".
  - Vòng quay khi aka đang làm việc. Xong việc thì vòng tắt, chấm xanh tới khi mở xem. Kèm một bong bóng nhỏ "Đã xong: …" 6 giây nếu khung đang đóng.
  - Chuột phải (hoặc giữ lâu) mở menu: Mở Trợ lý aka, Góp ý dịch vụ, Báo lỗi – đề xuất tính năng, Đưa nút về góc phải. Bấm trái luôn mở Trợ lý.
- Ở trang Trình duyệt, Chat, Tin nhắn Facebook: nút thu thành tab 26×64px ở mép phải, ngang 40% chiều cao, để không che nút gửi của web nhúng. Có chấm đỏ khi có tin chưa đọc. Tắt được trong Cài đặt trợ lý.
- Tránh đè: khi thông báo nổi (`NotificationToast`) hoặc cửa sổ Quét data thu nhỏ đang hiện, nút tự nhích lên trên chúng.
- Phím tắt Ctrl+J (Mac ⌘J) mở / đóng. Kiểm trùng phím tắt đang có trước khi chốt.

### 2.2 Khung trò chuyện (bảng 1, 3, 4)

- Kích thước 440×680, neo góc dưới phải, nằm trên nội dung trang (không đẩy bố cục). Màn hình thấp thì cao tối đa `100vh − 40px`.
- Nút phóng to: khung thành cột cao hết cửa sổ ở bên phải, rộng 480px. Bấm lại để về khung nổi.
- Đổi trang trong app: khung giữ nguyên, không mất bản nháp. Esc hoặc nút mũi tên xuống thì thu nhỏ, bản nháp và vị trí cuộn vẫn giữ.
- Đầu khung: biểu tượng, "Trợ lý aka", hai tab Trò chuyện / Hẹn lịch, phóng to, menu ⋯ (Cài đặt trợ lý, Cuộc trò chuyện mới, Góp ý, Báo lỗi), thu nhỏ.
- Thân khung, theo đúng loại mục của Web:
  - Dải "Cần bạn xử lý · N" (proactive) ở trên cùng, mỗi dòng một nút hành động, thu gọn được.
  - Lời chào + 4 câu gợi ý khi chưa có cuộc trò chuyện.
  - Bong bóng của khách (màu chủ đạo, bên phải). Câu trả lời của aka (viền, bên trái) có nút hành động và nút "có ích / chưa đúng".
  - Thẻ việc (work) có các bước ✓, bước đang chạy, nút Hủy.
  - Mục thông báo (`kind: 'notice'`, V624) có nhãn THÔNG BÁO và nút của thông báo.
  - Lỗi gửi có "Gửi lại".
  - Nút tròn "Xuống tin mới nhất" khi đang cuộn lên trên.
- Ô soạn:
  - Enter gửi, Shift+Enter xuống dòng.
  - Không có lệnh `/` gọi agent (anh bỏ 11/12/2026).
  - Khi đang trong phiên agent: thanh tím "Đang làm việc với … · bước x/y" và nút Kết thúc.
  - Đính kèm: kẹp giấy, kéo thả vào khung, dán ảnh (Ctrl+V). Mỗi tệp một chip có tên, dung lượng, tiến độ tải, nút bỏ.

### 2.3 Hẹn lịch aka (bảng 5)

Danh sách lịch: tên, trạng thái, giờ chạy, lần tới, lần gần nhất (Xem). Nút Chạy ngay / Tạm dừng / Sửa, "Chạy lại lịch" cho lịch đã dừng, "+ Hẹn lịch mới". Hẹn bằng lời ở tab Trò chuyện vẫn đi qua bước xem trước như Web.

### 2.4 Cài đặt trợ lý (bảng 6)

Hồ sơ doanh nghiệp, công tắc nhắc việc A1–A6 (dùng cùng dữ liệu với Web / iOS), mục Nút nổi (tab mép phải, phím tắt). Góp ý / Báo lỗi nằm trong menu ⋯ và menu chuột phải của nút, mở đúng hộp thoại đang có.

### 2.5 Nối với phần còn lại của app

- Bấm thông báo nổi (`NotificationToast`) mở khung tại mục tương ứng thay vì chỉ mở trang Thông báo.
- Đọc ở Trợ lý = đọc ở chuông (V624 đã làm ở DB). Số trên nút và số trên chuông là một.
- Nút hành động trong câu trả lời / thông báo: Web dùng đường dẫn Web (`proactiveActionPath`). Desktop thêm một bảng đổi sang màn Desktop: mở chiến dịch, sửa chiến dịch, đăng nhập lại tài khoản (mở tab Trình duyệt), thêm data, mở Nhóm data, mở Thông báo, mở Nâng cấp (`useUpgradePortalStore`), trả lời khách (trang Chat). Hành động chưa có màn Desktop thì mở Web bằng trình duyệt ngoài.
- Trùng tên: nút "Trợ lý aka" trong cột Hành động của bảng chiến dịch là Hỏi đáp chiến dịch. Đề xuất đổi tên nút đó thành "Hỏi đáp" (Desktop + Web cho thống nhất) hoặc cho nó mở Trợ lý aka kèm câu "Vì sao chiến dịch … không chạy?" điền sẵn. Cần anh chọn.

## 3. Kỹ thuật

### 3.1 API cho Desktop

Hiện các route Trợ lý aka chỉ nhận phiên Web / iOS (`/api/aka-agent/control/v1`). Desktop đăng nhập bằng token Desktop (role `aka_agent_desktop`), không có phiên Web.

Đề xuất thêm route `/api/aka-agent/desktop/v1/ai-assistant/*` ở akaAgentWebApp:

- `registerAiAssistantControlRoutes` nhận `authenticate` qua `deps`, nên đăng ký thêm một lần với `authenticate` đọc token Desktop, giống `desktop-ai.routes.ts`:
  - gọi `/auth/v1/user`, kiểm role `aka_agent_desktop` và `session_id`;
  - gọi `aka_agent_desktop_ai_identity` lấy `staffId`, `organizationId`;
  - dựng `ControlAuthContext` với `clientType: 'desktop'`, `session.id` = `session_id` của token, gói dịch vụ đọc như phiên Web.
- Không dùng phiên Web native như trang Tự động hóa nhúng (`journeyWebService`) vì đăng nhập native từ chối tổ chức chỉ có gói Facebook (`capability_unavailable` khi `facebookOnlyLogin` tắt; 30/11: 129/158 tổ chức Facebook dùng Desktop).
- Sửa chỗ đổi `clientType` → `p_client` ở 4 nơi (`aiAssistant.service.ts:129` và `:230`, `aiAssistant.agents.ts:191`, `aiAssistant.attachments.ts:156`) thành một hàm chung, thêm `'desktop'`. DB đã nhận `'desktop'` trong `p_client`.
- Luồng trả lời trực tiếp (`stream`): Desktop gọi qua tiến trình chính rồi chuyển từng gói sang giao diện qua IPC. Nếu khó thì dùng `sync` hỏi lặp theo `aiAssistantPollDelayMs` (2s / 3s / 5s khi khung mở, 12s khi khung đóng mà còn việc).
- Tải tệp: dùng vé tải thẳng (direct upload tickets) như Web; tiến trình chính đọc tệp và gửi.

Cần kiểm khi code:

- `p_session_id` có được để NULL / là id phiên của token Desktop không (bản đầu của hàm cho NULL mặc định; kiểm bản đang chạy bằng `pg_get_functiondef`).
- Các bước dùng `clientType === 'native'` để đổi hành vi (agent trả lời nhanh, ảnh) thì Desktop đi nhánh nào (đề xuất: như Web).
- Đường gửi đẩy APNs chỉ đi phiên iOS, không ảnh hưởng.

Không cần migration DB nếu hai điểm trên đúng.

### 3.2 Desktop

- Hợp đồng: chép nguyên văn từ WebApp `packages/control-api/src/` sang `src/shared/`: `aiAssistant.ts` và các module Agents, AnswerActions, Attachments, BusinessProfile, Config, Form, Proactive, SalesMorning, Stream. Có smoke so md5 như `aiChat.ts`. Sửa ở WebApp trước rồi chép lại.
- Tiến trình chính:
  - `aiAssistantApi.ts` gọi API bằng token Desktop (cách của `aiChatImageApi.ts`, `campaignResultGroupsApi.ts`);
  - một kênh IPC `ai-assistant:call` `{action, payload}` trả `{ok, data} | {ok: false, code, message}`;
  - một kênh đẩy `ai-assistant:event` cho gói trả lời trực tiếp.
  - API chưa có route (404) thì trả `ai_assistant_not_ready` và giao diện ẩn nút, Desktop vẫn chạy như cũ.
- Giao diện:
  - thư mục mới `components/AkaAssistant/`: `AkaAssistantLauncher`, `AkaAssistantPanel`, `AssistantChat`, `AssistantProactive`, `AssistantSchedules`, `AssistantSettings`, `AgentPicker`, `AttachmentChips`;
  - một store `akaAssistantStore`;
  - lấy cấu trúc và cách xử lý trạng thái từ Web, CSS viết lại theo biến màu Desktop (Desktop không có `--fs-*`, `--accent-*-text`; chữ cảnh báo dùng màu chữ thường).
- `CustomerFeedbackLauncher`: bỏ nút, giữ hai hộp thoại, mở từ menu mới.
- Lượng gọi API:
  - Khung đóng, không có việc chạy: 0 lượt mới. Số trên nút lấy từ `notificationCenterStore` (đã đọc khi đăng nhập / focus / đổi trang, tối đa 1 lần / phút).
  - Khung mở: `sync` theo `aiAssistantPollDelayMs`.
  - Khung đóng mà còn việc chạy: 12s / lần tới khi việc xong.
  - Cửa sổ thu nhỏ (`desktop-ui:attention`): dừng hỏi lặp.
- Danh tính: Trợ lý biết khách qua phiên Desktop; đổi tài khoản / đăng xuất thì xoá store, đóng khung.

### 3.3 Thứ tự đưa lên

1. WebApp: route Desktop + hàm `client()` chung, kiểm (bài kiểm route với token Desktop giả, chạy lại bài kiểm Trợ lý aka đang có). Deploy API.
2. Desktop: chép hợp đồng, tiến trình chính, giao diện. Build, phát hành.
3. Desktop bản cũ không đổi gì (không gọi route mới). Web / iOS không đổi.
4. Theo dõi tuần đầu: lượt gọi `sync` / `turn` theo `p_client = 'desktop'`, lỗi 4xx / 5xx của route mới.

### 3.4 Kiểm thử

- Smoke md5 hợp đồng.
- Smoke tiến trình chính với API giả: đăng nhập, gửi câu, nhận trả lời, đính tệp, hết hạn token, API 404.
- Smoke giao diện (Chromium + IPC giả): nút (kéo, số, vòng quay, tab mép phải, menu chuột phải), khung (mở / thu / phóng to, giữ bản nháp qua đổi trang, Esc), `/` agent, đính kèm, Hẹn lịch, Cài đặt, bấm thông báo nổi mở đúng mục, hai chủ đề sáng / tối.
- Chạy thử trên app thật với tổ chức 1 trước khi phát hành.

## 4. Anh chốt thêm (11/12/2026)

1. Nút "Trợ lý aka" của cột Hành động (Hỏi đáp chiến dịch) đổi tên thành "Hỏi đáp" (tiêu đề "Hỏi đáp chiến dịch"), cả Desktop và Web.
2. Phím tắt Ctrl+J (⌘J trên Mac).
3. Bật cho mọi khách khi phát hành, không công tắc riêng. Khách nào API trả `ai_assistant_not_ready` / `disabled` / `access_denied` thì nút chỉ còn Góp ý / Báo lỗi.

## 5. Đã làm (11/12/2026)

Nhánh `claude/adoring-planck-696qp9` ở akaAgent và akaAgentWebApp, chưa mở PR.

Sau đó anh bỏ lệnh `/` tạo chiến dịch trên Desktop: ô soạn không mở danh sách agent sau `/`, không đọc `/ai-assistant/commands` (main cũng chặn đường này), nút "Tạo chiến dịch" trong câu trả lời mở form tạo chiến dịch của Desktop. Phiên agent khách đã mở từ Web vẫn hiện và vẫn kết thúc được. Web / iOS giữ nguyên.

### 5.1 WebApp

- `a0116c4`: route `/api/aka-agent/desktop/v1/ai-assistant/*` (xác thực token Desktop, `p_client = 'desktop'`).
- Đổi tên nút cột Hành động thành "Hỏi đáp" (`apps/web/src/features/CampaignAssistantMenu.tsx`), sửa bài kiểm theo tên mới. App iOS không đổi.

### 5.2 Desktop

- Hợp đồng `src/shared/aiAssistant*.ts` chép nguyên văn WebApp `packages/control-api/src/`; phần riêng Desktop ở `src/shared/aiAssistantDesktop.ts` (danh sách lệnh được gửi, kiểm vé tải tệp).
- Tiến trình chính: `src/main/services/aiAssistantApi.ts` + `src/main/ipc/handlers/aiAssistantHandlers.ts`, kênh `ai-assistant:call` và tải tệp `ai-assistant:upload` (chỉ PUT tới địa chỉ vừa nhận trong vé, vé dùng một lần, 30 phút). Route 404 → `ai_assistant_not_ready`.
- Giao diện `src/renderer/src/components/AkaAssistant/`:
  - `AkaAssistantHost.tsx`: nút góc dưới phải (kéo được, bám mép, nhớ vị trí, số chưa đọc của chuông, vòng quay khi đang làm, chấm + câu "Đã xong" khi xong lúc khung đóng, menu chuột phải / nhấn giữ), khung 440px (thu, ghim cạnh, Esc, Ctrl+J), ba tab Trò chuyện / Hẹn lịch aka / Cài đặt, menu ⋯ (Cài đặt, Đánh giá hỗ trợ, Báo lỗi / đề xuất), tab mép phải ở trang Trình duyệt / Chat / Tin nhắn Facebook (tắt được trong Cài đặt).
  - Các phần trò chuyện / đính kèm / agent / hẹn lịch / nhắc việc / hồ sơ doanh nghiệp chép từ Web, CSS Desktop ở `akaAssistantDesktop.css`.
  - `desktopRoutes.ts` đổi đường dẫn Web trong câu trả lời sang màn Desktop (chiến dịch, tài khoản, Nhóm data, Thông báo, tạo chiến dịch, Tin nhắn Facebook, email thông báo, thư viện media, Chat); đường dẫn lạ mở trình duyệt ngoài.
- `CustomerFeedbackLauncher` không còn nút nổi riêng; Góp ý / Báo lỗi mở từ nút Trợ lý.
- Thông báo nổi: bấm mở khung tại đúng mục (4 giây không thấy mục thì về trang Thông báo); nút Trợ lý nhích lên khi thông báo nổi đang hiện (`--nc-toast-offset`).
- Lượng gọi API: khung đóng không có việc thì 0 lượt; khung mở hỏi theo `aiAssistantPollDelayMs`; khung đóng còn việc 12 giây / lần.

### 5.3 Kiểm

- `WEBAPP_REPO=../akaAgentWebApp node scripts/ai-assistant/contract_smoke.cjs` (12): md5 bản chép, danh sách lệnh, bảng đổi đường dẫn.
- `node scripts/ai-assistant/desktop_api_smoke.cjs` (6): token, mã lỗi, 404, làm sạch tham số, chưa đăng nhập, vé tải tệp.
- `node scripts/run-aka-assistant-desktop-app-ui-smoke.cjs` (15, 11/12/2026): cả app thật (`App.tsx`) với IPC giả trên Chromium: nút góc phải không đè nút nào (cả cửa sổ 1024×640), số chưa đọc, cột Hành động có "Hỏi đáp", gõ `/` không mở danh sách, gửi câu, nút trong câu trả lời mở đúng chiến dịch / Nhóm data / form tạo chiến dịch, Ctrl+J / Esc, cột phải, Hẹn lịch + Cài đặt, tab mép ở trang Trình duyệt, giao diện tối, khung không đè thanh trên cùng (lỗi tìm ra khi kiểm: khung nổi ở cửa sổ thấp và cột phải che nút Cập nhật / Đăng xuất trên Windows; đã sửa bằng `--aka-assistant-top`).
- `node scripts/run-aka-assistant-desktop-ui-smoke.cjs` (16, có ca gõ `/` không mở danh sách, Chromium + IPC giả): nút, khung, gửi câu, Esc / Ctrl+J giữ bản nháp, ghim, Hẹn lịch, Cài đặt, Góp ý, số 9+, nhích theo thông báo nổi, kéo + đặt lại, tab mép, mở mục từ thông báo, vòng quay + "Đã xong", chế độ chỉ Góp ý.
- `node scripts/run-campaign-diagnostics-ui-smoke.cjs` theo tên nút mới.
- Hai typecheck 0 lỗi, `npm run build` đạt. Web: typecheck, `CampaignsPage.test.tsx` 113/113.
- Chưa chạy trong Electron thật, chưa gọi API thật (route chưa deploy).

### 5.4 Còn lại

1. Merge + deploy API WebApp (route Desktop + tên nút Web).
2. Build Desktop, chạy thử trên app thật với tổ chức 1, rồi phát hành. Desktop bản mới gặp API cũ thì ẩn Trợ lý, giữ Góp ý / Báo lỗi.

## 6. Mở rộng: Trợ lý aka nổi trên Web + thông báo app iPhone (phương án 11/12/2026, đã code cùng ngày)

Anh yêu cầu đưa nút nổi Trợ lý aka lên Web (giữ nguyên menu trái "Trợ lý aka") và thêm thông báo "akaBiz đã có trên iPhone" cho cả Web lẫn app Desktop. Phương án: akaAgentWebApp `docs/AKA_ASSISTANT_WEB_FLOAT_AND_IOS_PROMO_PLAN.md`; thiết kế ở hàng thứ ba của canvas trên (`#artboard-WebMain`, `#artboard-WebPhone`, `#artboard-IosPromo`).

Phần Desktop (kế hoạch ban đầu): `src/shared/iosAppPromo.ts` chép nguyên văn WebApp `packages/control-api`; `AkaAssistantHost.tsx` thêm thẻ giới thiệu một lần cạnh nút và mục "Tải app iPhone" trong menu; `IphoneAppInvite.tsx` đổi lời. Dấu "đã có app iPhone" là điều kiện thẻ mời trang Thông báo đang dùng (có thiết bị nhận thông báo đẩy đang bật), không thêm API.

### Đã làm phần Desktop (11/12/2026, anh: "1- bỏ, 2- đồng ý, 3- đồng ý, 4- đồng ý / thực thi")

- `src/shared/iosAppPromo.ts` chép nguyên văn WebApp `packages/control-api/src/iosAppPromo.ts` (luật hiện / ẩn, lời đã duyệt); `scripts/ai-assistant/contract_smoke.cjs` so md5.
- `components/IosAppPromo/useIosAppPromo.ts`: trạng thái theo tài khoản ở localStorage `aka.iosAppPromo.v1:<tổ chức>:<nhân viên>` (`dismissedAt`, `storeOpenedAt`, `menuSeen`), đọc ngay khi đổi tài khoản; lần ẩn của thẻ cũ (`aka.iphoneAppInvite.hiddenAt:*`) vẫn tính. "Đã có app iPhone" đọc từ `notificationCenter.getSettings` một lần cho mỗi tài khoản trong một lần mở app (dùng chung cho thẻ nổi, mục menu và trang Thông báo); đã bấm Mở App Store thì không đọc nữa; đọc lỗi thì không mời. Khi mở app có thêm đúng một lượt đọc cài đặt (thông báo nổi vẫn đọc mốc báo cáo như cũ).
- `IosAppPromoCard.tsx`: thẻ "akaBiz đã có trên iPhone" ngay trên nút (góc dưới phải, nhích lên khi có thông báo nổi). Không tự hiện khi khung đang mở, ở trang Trình duyệt / Chat / Tin nhắn Facebook (tab mép phải) và trang Thông báo. "Mở App Store" mở trình duyệt của máy và thôi hẳn; "Để sau" / đóng / Esc ẩn 30 ngày.
- Menu của nút và menu ⋯: mục "Tải app iPhone" (nhãn "Mới" lần mở menu đầu, chấm xanh trên nút tới lúc đó) khi chưa biết là đã có app; bấm thì mở lại thẻ.
- `IphoneAppInvite.tsx` (trang Thông báo): dùng chung lời và trạng thái, thêm nút Mở App Store / Để sau.
- Kiểm: contract smoke 13, `run-aka-assistant-desktop-ui-smoke.cjs` 22 (6 ca thẻ iPhone), `run-aka-assistant-desktop-app-ui-smoke.cjs` 16 (ca thẻ trong app thật + trang Thông báo), `notification-toast-desktop/run-iphone-invite-ui-smoke.cjs` 7 nhóm, hai typecheck, build. Chưa chạy trong Electron thật.
- Thứ tự đưa lên: deploy API / Web (WebApp `claude/adoring-planck-696qp9`) trước, rồi build Desktop. Không đổi DB.

