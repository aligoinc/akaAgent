# Tối ưu tốc độ và giao diện akaAgent Desktop

Phương án ngày 16/12/2026. **Đã code cả 5 đợt (mục 0), chưa commit, chưa đổi DB.** Yêu cầu của anh: tăng x10 tốc độ app, tăng x10 tốc độ thao tác và bao quát thông tin, tăng x20 độ dễ hiểu, dễ làm việc.

Nhánh `claude/ui-ux-x10-dev3`, tạo từ `dev_3` `6738023a9` (bản 12.1.0). Số dòng code dẫn trong tài liệu theo commit này.

Bản vẽ đầy đủ (dữ liệu mẫu): https://claude.ai/artifact/NB9xXEGbQwmSwjREhWnFq4. Khung Mục lục nối từng phần A tới F với khung vẽ: Trang Chiến dịch mới ở 6 trạng thái (vừa mở app, chưa chọn chiến dịch, menu thao tác, nhiều tài khoản, Ctrl K), Tạo nhanh cho 5 loại chiến dịch kèm khung số liệu khách hay đổi cài đặt nào, báo lỗi, thêm khi cần, hỏi khi đóng, form đầy đủ, sơ đồ tốc độ, báo kết quả và phím tắt, chữ trên app, bộ giao diện chung. Trang Chiến dịch và Tạo nhanh bấm thử được.

## 0. Tình trạng (16/12/2026)

Đã code cả 5 đợt trên nhánh `claude/ui-ux-x10-dev3`, nay `akaagent_v2` (worktree `.claude/worktrees/ui-ux-x10-dev3`), chưa commit, chưa build bộ cài, chưa chạy trên Electron thật. Không đổi DB, không migration, không thêm vòng đọc định kỳ, không sửa bộ chạy / giới hạn / lịch / engine. Codex làm `src/main` + `src/preload` theo [hợp đồng](ui-ux-x10/API_CONTRACT.md) và [phương án phần nền](ui-ux-x10/PLAN_backend_dot1_2.md); Claude làm hợp đồng, `src/shared`, giao diện và kiểm thử. Chín câu ở mục 8 lấy theo đề xuất (anh: "Hãy làm hết tất cả các đợt, hoàn thiện 100%").

Đợt 1 (A):
- A1: gói giao diện tải ngay lúc mở app 20,1 MB → 4,1 MB (đo bản build 16/12: tệp chính và CSS, không tính phần tải khi mở). Monaco của Cài đặt Workflow (7,3 MB), hai form chiến dịch (form thường 1,5 MB), Quét data, Nhóm data, Thêm data tải khi mở; form tải sẵn lúc rảnh.
- A2: dòng tiến trình gộp ở tiến trình chính (`campaign:events-batch`, tối đa 4 lần / giây, giữ 500 dòng); kho riêng `campaignLogStore`; chỗ đọc `useCampaignStore()` cả kho đổi sang chọn trường. Đo trên giao diện: 720 dòng tiến trình, bảng chiến dịch vẽ lại 0 lần.
- A3: kiểm bản mới chạy song song với đăng nhập; bản phải nhắc lúc mở app thì bộ chạy chờ khách trả lời bảng nhắc (`startupUpdateGate`, tối đa 8 giây chờ kết quả kiểm).
- A4: danh sách lần trước lưu trên máy (`ui-snapshot:call`, chỉ trang đầu không lọc, 20 giây / lần, xoá khi đăng xuất / bỏ nhớ đăng nhập / đổi người), hiện ngay lúc tự đăng nhập, chỉ để xem.
- A5: Tạm dừng / Tiếp tục đổi ngay trên dòng ("Đang dừng…"), xong thì báo kèm Hoàn tác, lỗi thì trả về như cũ.
- A7: trang Data / Kết quả vừa xem giữ trong bộ nhớ (`pageCache`).

Đợt 2 (B): thanh "Hôm nay" (lượt đã chạy / giới hạn cộng từ cột giới hạn lượt của trang đang xem, thành công, khách trả lời, đang chạy) + "Cần xử lý N" (tin chủ động của Trợ lý aka + dòng cần làm gì trên trang đang xem), lý do ngắn trên từng dòng (`src/shared/campaignShortReason.ts`). Đọc lại tối đa 5 phút / lần khi trang hoặc cửa sổ được chọn lại.

Đợt 3 (C): giao diện mới là mặc định, nút "Dùng giao diện cũ" ở menu tài khoản (`uiLayoutStore`, khoá `aka.ui.layout.v1`). Bảng 4 cột (`CampaignListRow`, `src/shared/campaignRowView.ts`), khung tài khoản bên trái ẩn / hiện và kéo được (`CampaignAccountPane`, 16/12/2026 thay hàng nút tài khoản), một nút chính theo trạng thái + "Thêm" / chuột phải (`CampaignActionMenu`), chi tiết bên phải 5 mục (Tổng quan, Data, Kết quả, Nội dung, Nhật ký; `CampaignOverviewTab`), chưa chọn gì thì Tiến trình chung lọc được "Chỉ lỗi", menu trái có chữ chia nhóm, nhớ độ rộng / ngăn / mục.

Khung bên phải trang Chiến dịch (16/12/2026, theo yêu cầu anh "tương tự như phiên bản web"): ba mục ngang hàng Chi tiết · Tiến trình · Trợ lý, Mở rộng / Thu nhỏ, thu gọn thành dải nút và nhớ lại (`CampaignSidePane`). Trước đó khung chi tiết thay chỗ khung Tiến trình / Trợ lý, muốn quay lại phải bấm Đóng.

Đợt 4 (D): Tạo nhanh 5 loại theo mục D.1 (`CampaignQuickView`): 4 phần + tốc độ gửi + khi nào chạy + ô riêng của loại + "Thêm khi cần", dán danh sách tự nhận số (`src/shared/quickPaste.ts`), điền theo chiến dịch gần nhất cùng loại, "Làm lại như lần trước", nháp trên máy (`lib/quickCreateDraft.ts`), "Mở form đầy đủ" mang theo dữ liệu đã nhập. Tạo nhanh gọi đúng phần kiểm tra và lưu của form đầy đủ. Form đầy đủ báo lỗi kiểu mới: thanh "Còn N chỗ cần sửa" + lỗi dưới từng mục (`CampaignFormIssues`). Form Agent giữ nguyên.

Đợt 5 (E + F):
- Ctrl K (⌘K) tìm chiến dịch, tài khoản, màn hình và gõ việc ("tạm dừng …", "chạy tiếp …", "sửa …", "nhân bản …"); Ctrl N mở Tạo nhanh (`CommandPalette`, `src/shared/commandPalette.ts`).
- Báo thành công ngắn thành dòng nhỏ tự tắt ở góc dưới (`uiStore.showAlert` chuyển sang `toastStore` khi có chỗ hiện); Tạm dừng, Tiếp tục, Xoá (giao diện mới, xoá thật sau 8 giây) có Hoàn tác.
- Esc đóng hộp trên cùng (`lib/escapeStack.ts`): hộp báo, hộp xác nhận, xem nội dung, thông tin tài khoản. Form không đăng ký nên Esc không đóng form đang nhập dở.
- Chính tả "Xoá, khoá, Huỷ" cho chữ trên giao diện (`src/renderer/src`, 194 dòng); không đổi `src/shared` / `src/main` (chép từ WebApp hoặc là trạng thái DB), tiêu đề cột Excel và trạng thái `đã hủy` của DB. Bỏ chữ kỹ thuật trong câu cho khách (snapshot → bản chép, DB, Target, Input, Form txt, campaign).

Giới hạn còn lại: "Hôm nay" chỉ cộng trang đang xem khi danh sách nhiều trang (tổng mọi trang cần hàm DB mới, chưa làm); "Cần xử lý" chỉ xét trang đang xem; mục 9 (anh duyệt từng dòng đổi chữ) chưa có, chữ đổi theo bảng ở khung Chữ của bản vẽ; Ctrl K chưa tìm nhóm data.

Kiểm: `node scripts/ui-speed/campaign-events-batcher-smoke.cjs`, `node scripts/ui-speed/ui-snapshot-store-smoke.cjs`, `node scripts/ui-speed/startup-update-gate-smoke.cjs` (Codex viết), `node scripts/ui-speed-fe/contract-check.cjs` (đối chiếu hợp đồng độc lập), `node scripts/ui-speed-fe/short-reason-smoke.cjs`, `row-view-smoke.cjs`, `quick-paste-smoke.cjs`, `command-palette-smoke.cjs`, giao diện thật trên Chrome với IPC giả: `node scripts/ui-speed-fe/run-ui-speed-smoke.cjs`, `run-new-layout-smoke.cjs`, `run-quick-create-smoke.cjs` (`UI_SPEED_SHOTS=<thư mục>` để chụp). Bài kiểm form cũ mở form rồi chờ hộp báo lỗi: nạp `scripts/fixtures/form-issues-as-alerts.ts` để chép thanh "Còn N chỗ cần sửa" sang hộp báo.

## 1. Kết luận

Ba việc tạo ra phần lớn khác biệt, nên làm trước:

1. **Hết giật khi app đang chạy chiến dịch.** Hiện mỗi dòng tiến trình mới làm vẽ lại gần như toàn bộ app. DB đã nhanh (trang chiến dịch 7–10 ms), chỗ chậm nằm ở phía app.
2. **Mở app là thấy ngay cái gì đang hỏng.** Câu khách hỏi nhiều nhất là "vì sao chiến dịch không chạy" (158 câu / 91 người trong 30 ngày). App đã có danh sách "Cần bạn xử lý" nhưng nằm trong hộp Trợ lý aka, khách phải mở hộp mới thấy. Chỉ cần đưa lên đầu trang Chiến dịch, không phải thêm bảng.
3. **Tạo chiến dịch bằng một màn ngắn.** Form hiện bày khoảng 45–60 ô và nút cùng lúc, và tối thiểu khoảng 12 lần bấm mới xong.

x10 và x20 không đều cho mọi việc. Mục 2 đặt thước đo cho từng việc. Việc nào chưa đo được thì ghi rõ.

## 2. Thước đo

| Việc khách hay làm | Hiện nay | Mục tiêu | Mức |
| --- | --- | --- | --- |
| Biết chiến dịch nào đang hỏng, vì sao | 2 lần bấm cho **mỗi** chiến dịch (menu Hành động, "Tại sao CD không chạy?") | 0 lần bấm, hiện sẵn trên cùng | hơn x10 |
| Biết hôm nay chạy được bao nhiêu | khoảng 4 lần bấm trong Báo cáo | 0 lần bấm | hơn x10 |
| Tạo chiến dịch Zalo nhắn theo SĐT | khoảng 12 lần bấm + 2 lần dán | 3 lần bấm + 2 lần dán | x4 |
| Chạy lại như lần trước với data mới | nhân bản, mở form dài, sửa, lưu, bật chạy | 3 lần bấm + 1 lần dán | chưa đếm được mốc cũ |
| Tìm một chiến dịch, tài khoản, chức năng | không có tìm chung, phải nhớ nằm ở đâu | Ctrl K, gõ vài chữ, Enter | mới |
| Tạm dừng / chạy tiếp | chờ máy chủ rồi đọc lại cả trang mới đổi | đổi trên màn hình trong 0,1 giây | đo ở đợt 0 |
| Vẽ lại khi có một dòng tiến trình mới | cả App, danh sách, form và các trang đang ẩn | chỉ khung Nhật ký | đo ở đợt 0 |
| Từ lúc đăng nhập xong tới lúc thấy danh sách | chưa đo | dưới 1 giây | đo ở đợt 0 |

"Dễ hiểu x20" không đo trực tiếp được, nên em đề xuất đo bằng ba số:

- Số thứ bày ra cùng lúc: form từ 45–60 ô xuống 4 phần; chi tiết chiến dịch từ 18 loại tab xuống 5; menu mỗi dòng từ khoảng 16 mục xuống 1 nút chính và phần "Thêm".
- Số câu hỏi "vì sao không chạy / bị dừng" trong 30 ngày: từ 158 xuống dưới 80 sau đợt 2 (cùng đích "giảm một nửa" của [phương án Trợ lý aka](AKA_ASSISTANT_PROACTIVE_PLAN.md)), dưới 40 sau cả phương án.
- Người mới (5 khách hoặc nhân viên chưa dùng) tự tạo xong chiến dịch đầu tiên trong 3 phút, không cần ai chỉ.

## 3. Hiện trạng

### 3.1 Chậm ở đâu

| Chỗ | Bằng chứng | Hậu quả |
| --- | --- | --- |
| Vẽ lại quá nhiều | 10 màn hình lấy cả kho dữ liệu chung, ví dụ [App.tsx:98](../src/renderer/src/App.tsx), [CampaignPanel.tsx:1950](../src/renderer/src/components/CampaignPanels/CampaignPanel.tsx), [BrowserPage.tsx:50](../src/renderer/src/pages/BrowserPage.tsx) | Chiến dịch chạy càng nhiều, app càng giật, kể cả khi đang gõ form |
| Tiến trình vẽ 500 dòng một lần | [LogPanel.tsx:328](../src/renderer/src/components/CampaignPanels/LogPanel.tsx), không chỉ vẽ phần đang nhìn thấy | Mỗi dòng mới vẽ lại cả 500 dòng |
| Mở app phải chờ nối tiếp | Kiểm tra bản mới xong mới đăng nhập ([App.tsx:471](../src/renderer/src/App.tsx)); đăng nhập xong còn chờ dọn việc dở, bảo trì lịch, kiểm gói ([handlers.ts:1525](../src/main/ipc/handlers.ts)) | Mạng chậm thì màn hình trống lâu |
| Nạp phần không dùng | Trình soạn Workflow (chỉ quản trị dùng) nạp sẵn lúc mở app ([App.tsx:17](../src/renderer/src/App.tsx)); thư viện Excel nạp tĩnh ở 18 tệp; hai form gần 20.000 dòng mỗi cái; chưa chia gói | Mở app nặng hơn cần thiết |
| Dừng / chạy tiếp chờ máy chủ | [campaignStore.ts:736](../src/renderer/src/stores/campaignStore.ts) | Bấm xong không thấy gì, khách bấm lại |
| Đổi tab Data / Kết quả là đọc lại | Không giữ lại trang vừa xem | Qua lại hai chiến dịch phải chờ lần nữa |

### 3.2 Khó bao quát

- Bảng chiến dịch cần 1.516px ([global.css:9516](../src/renderer/src/styles/global.css)). Laptop 1536px chỉ còn 916px vì cột Tài khoản 250px và Tiến trình 300px chiếm chỗ: ba cột Tài khoản, Nhóm data, Ngày gửi phải kéo ngang, cột Hành động bị cắt.
- Trên dòng không có dấu nào cho biết chiến dịch đang kẹt. Bộ lọc cũng không có "Cần xử lý".
- 14 ngày có 545 chiến dịch bị hệ thống tạm dừng, 416 cái vẫn dừng sau 24 giờ. 172 tài khoản mất đăng nhập trong khi 226 chiến dịch đã tới giờ ([số đo 30/11/2026](AKA_ASSISTANT_PROACTIVE_PLAN.md)).
- Menu trái mặc định chỉ có biểu tượng, hơn 12 mục cùng cấp, bấm thì mục mở trang, mục mở hộp.

### 3.3 Khó làm

- Form chỉ báo lỗi khi bấm Lưu, mỗi lần một lỗi, bằng hộp chặn giữa màn hình, không chỉ vào ô sai.
- Bấm X khi đang tạo dở là mất, không hỏi, không tự lưu nháp.
- Khoảng 1.140 chỗ báo tin đều dùng hộp chặn phải bấm Đóng, kể cả báo "thành công".
- Cùng một thứ nhiều tên (data, Target, Input, Người nhận, liên hệ); chữ kỹ thuật lộ ra cho khách ("DB sẽ thêm snapshot…", "Form txt", "Info1–5").
- Chưa có bộ nút, hộp, bảng dùng chung: 96 kiểu nút, 147 kiểu hộp, 347 màu.

## 4. Phương án

### A. Nền tốc độ (giao diện giữ nguyên)

1. Mỗi màn hình chỉ lấy đúng phần dữ liệu nó hiện. Dòng tiến trình gộp lại, vẽ tối đa 4 lần mỗi giây. Trang đang ẩn không vẽ.
2. Danh sách dài (tiến trình, tài khoản, data) chỉ vẽ phần đang nhìn thấy.
3. Kiểm tra bản mới chạy song song với đăng nhập. Nếu bản mới thuộc loại phải nhắc lúc mở app thì hiện bảng nhắc ngay và chưa cho bộ chạy khởi động tới khi khách chọn. Hiện nay gặp bảng nhắc này thì app cũng chưa đăng nhập.
4. Đăng nhập xong hiện ngay danh sách lần trước, ghi "Cập nhật lúc …", nút bấm khoá tới khi có dữ liệu mới. Lưu riêng theo tổ chức và nhân viên, xoá khi đăng xuất.
   **Giữ nguyên thứ tự an toàn**: dọn việc dở xong mới cho bộ chạy chiến dịch khởi động. Chỉ phần hiển thị sớm hơn.
5. Trình soạn Workflow, thư viện Excel, hai form chỉ nạp khi mở, và nạp trước lúc app rảnh.
6. Bấm dừng / chạy tiếp thì đổi ngay trên màn hình thành "Đang dừng…", có kết quả thì chốt, lỗi thì trả về như cũ và báo lý do.
7. Giữ lại trang Data / Kết quả vừa xem trong bộ nhớ, rê chuột vào dòng thì nạp trước trang đầu.

Không thêm kết nối DB, không thêm vòng đọc định kỳ, không tăng thời gian chờ.

### B. "Hôm nay" và "Cần xử lý" ở đầu trang Chiến dịch

- **Cần xử lý** lấy từ danh sách đã có (`/ai-assistant/proactive`, DB V697 + V701). Desktop đã được phép gọi ([aiAssistantDesktop.ts:41](../src/shared/aiAssistantDesktop.ts)) và đã có sẵn nút cho từng việc ([AssistantProactive.tsx](../src/renderer/src/components/AkaAssistant/AssistantProactive.tsx)): Tiếp tục chạy, Đăng nhập lại, Thêm data, Trả lời khách. Dùng lại y nguyên, không viết lại luật phát hiện.
- Đọc lại khi mở trang, khi quay lại cửa sổ, khi chuông có tin mới, sau khi bấm một nút. Không hẹn giờ.
- **Trên từng dòng** hiện luôn lý do ngắn: "Mất đăng nhập", "Đủ lượt hôm nay", "Chạy lúc 14:00", lấy từ dữ liệu danh sách đang có. Lý do đầy đủ vẫn ở "Tại sao CD không chạy?".
- Thêm bộ lọc "Cần xử lý".
- **Hôm nay**: số lượt đã chạy / giới hạn, số chiến dịch đang chạy, số khách trả lời. Hàm giới hạn lượt hiện đọc tối đa 101 chiến dịch mỗi lần, nên nhân viên có nhiều hơn một trang có thể cần **một hàm chỉ đọc mới**. Em sẽ trình riêng trước khi làm. Không thêm bảng, không thêm cột.

### C. Trang Chiến dịch gọn lại

- Bảng còn 4 cột: Chiến dịch (kèm loại và tài khoản), Tiến độ, Hôm nay, Thao tác. Đã dựng thử ở 1366×768: đủ cột, không kéo ngang, thấy 7 chiến dịch khi ngăn chi tiết đang mở.
- Tài khoản thành một hàng nút lọc có chấm trạng thái. Một nửa số nhân viên có từ 3 tài khoản trở xuống. Người có nhiều tài khoản bấm "Xem tất cả" để mở danh sách đầy đủ, giữ nguyên bộ lọc và sắp xếp vừa làm ngày 14/12.
- Chi tiết mở bên phải với 5 mục: Tổng quan, Data, Kết quả, Nội dung, Nhật ký. 18 loại tab hiện có xếp vào 5 mục này, không bỏ cái nào. Tiến trình của chiến dịch nằm trong Nhật ký.
- Chưa chọn chiến dịch nào thì ngăn phải là Tiến trình chung của mọi chiến dịch, lọc được "Chỉ lỗi"; bấm tên chiến dịch trong một dòng thì mở chi tiết chiến dịch đó ở mục Nhật ký.
- Mỗi dòng có một nút chính theo trạng thái (Tạm dừng, Chạy tiếp, Đăng nhập, Chạy lại). Các việc khác nằm ở nút "Thêm" và menu chuột phải.
- Menu trái có chữ, chia nhóm: Hằng ngày, Data, Nội dung, Tự động, Thiết bị. **Giữ tên đang quen** (Quét data, Nhóm data, Mẫu nội dung…).
- Nhớ độ rộng, ngăn đang mở, mục đang xem.

### D. Tạo nhanh và làm lại như lần trước

- Một màn 4 phần: làm gì bằng tài khoản nào, gửi cho ai, nội dung, khi nào chạy. Phần còn lại ở "Thêm khi cần". Nút "Mở form đầy đủ" luôn có sẵn và mang theo những gì đã nhập.
- Dán danh sách là tự nhận số, báo ngay bao nhiêu số dùng được, trùng, sai. Bỏ bước "Kiểm tra dữ liệu" và "Chèn xuống chi tiết".
- Lỗi hiện ngay dưới ô, báo hết một lần, tự cuộn tới ô đầu tiên.
- Bên phải tóm tắt bằng câu: gửi cho ai, bằng tài khoản nào, bao lâu xong, khách sẽ thấy tin thế nào.
- "Làm lại như lần trước" chép tài khoản, nội dung, giới hạn của chiến dịch cũ, chỉ chờ dán data mới.
- Nhớ lựa chọn lần trước; chỉ có một tài khoản phù hợp thì chọn sẵn; tự lưu nháp trên máy; đóng khi chưa lưu thì hỏi (Bỏ nháp / Ở lại / Đóng, giữ nháp).
- Form đầy đủ cũng đổi cách báo lỗi như Tạo nhanh: lỗi dưới từng ô, có nút sửa giúp khi app tự sửa được, cột mục bên trái đếm lỗi và lưu ý của từng mục, thanh trên cùng "Còn N chỗ cần sửa" kèm nút đi tới chỗ tiếp theo. Bước kiểm tra giữ nguyên, chỉ đổi chỗ hiện câu báo.
- Đợt đầu làm 5 loại nhiều khách dùng nhất (mục D.1). Loại khác mở form đầy đủ.

#### D.1 Trên Tạo nhanh có gì, theo số liệu

Đếm trên chiến dịch thật tạo trong 60 ngày tới 16/12/2026, cả Desktop và Web, bỏ tổ chức nội bộ akaBiz và chiến dịch do Quy trình hoặc Up tin tự tạo. Mỗi nhân viên tính bằng nhau, để vài khách tạo hàng nghìn chiến dịch không làm lệch số. Chi tiết từng cài đặt ở khung "Tạo nhanh: khách hay đổi cài đặt nào" của bản vẽ.

Số nhân viên dùng từng loại: Zalo nhắn theo SĐT 1.050, Zalo nhắn thành viên nhóm 318, Facebook đăng nhóm 253, Zalo nhắn bạn bè 138, Facebook comment vào bài 71, Zalo nhắn vào nhóm 57, Facebook tham gia nhóm 56, newsfeed 44, huỷ lời mời 40, Facebook nhắn tin theo UID 35. Vì vậy 5 loại của Tạo nhanh đổi thành: **Zalo nhắn theo SĐT, Zalo nhắn thành viên nhóm, Facebook đăng nhóm, Zalo nhắn bạn bè, Facebook comment vào bài**. Bỏ "Zalo kết bạn" (không có loại chiến dịch này; kết bạn là một ô trong Nhắn tin theo SĐT, 47% nhân viên bật cùng nhắn tin, chỉ 1% chỉ kết bạn) và "Facebook nhắn tin" (35 nhân viên).

Cách xếp chỗ một cài đặt:

| Nhân viên đổi khỏi mặc định | Chỗ |
|---|---|
| Từ 30% | Luôn hiện trên màn Tạo nhanh |
| 10 tới 30% | Một chạm ở hàng "Thêm khi cần", xếp theo mức dùng |
| Dưới 10% | Chỉ ở form đầy đủ |
| 95% giữ nguyên | Không hiện, giữ mặc định |

Khách đổi nhiều nhất ở cả 5 loại:

- **Tốc độ gửi** (tối đa mỗi ngày, mỗi 65 phút, nghỉ giữa 2 lần): chỉ 30 tới 41% nhân viên giữ mặc định 30 / 9 / 30 giây. Tốc độ gửi lên màn chính thành một mục riêng, 3 ô, kèm hai nút "Như lần trước" và "Mặc định".
- **Ảnh kèm** (55 tới 79%), **nhiều cách viết** (49 tới 51%), **chèn tên khách** (46 tới 60%): nằm ngay trong mục Nội dung.
- **Giờ dừng mỗi ngày** (35 tới 48% ở Zalo, hay đặt 18:00, 20:00, 21:00) và **giờ hẹn** (30 tới 41% hẹn, phần lớn 8:00 và 9:00 sáng): mục Khi nào chạy có nút "8:00 sáng mai", "9:00 sáng mai" và ô "Dừng mỗi ngày lúc". Facebook ít khi đặt giờ dừng (16 tới 21%) nên để tắt sẵn.
- Riêng từng loại: Zalo SĐT có đổi tên gợi nhớ (67%), kết bạn kèm lời mời (48%), không gửi lại người đã nhận (45%); thành viên nhóm có không gửi lại (42%), kết bạn (41%); Facebook đăng nhóm có xáo nhóm (59%), tự tham gia nhóm (43%), lướt Facebook lúc nghỉ (41%), comment sau khi đăng (36%), chia sẻ vào nhóm đã tham gia (33%); comment vào bài có thả like (59%), chỉ bài mới nhất (58%), chỉ bài có từ khoá (51%), số bài mỗi nhóm, cách chọn bài.

Khách gần như không đổi: "hôm sau chạy tiếp" và khung 65 phút (96 tới 97% giữ nguyên). Ít dùng, để ở form đầy đủ: loại trừ gửi (1 tới 7% nhân viên), AI viết lại, nội dung nâng cao, lặp lại, kiêm SMS (0 tới 9% mỗi mục).

**Điền sẵn như lần trước**: 12 tới 34% chiến dịch là bản nhân bản. Tạo nhanh điền tốc độ gửi, giờ dừng và các ô đã bật từ chiến dịch gần nhất cùng loại của chính nhân viên đó, ghi rõ nguồn dưới mục ("Điền theo chiến dịch gần nhất cùng loại của anh/chị: …"). Chưa có chiến dịch cùng loại thì dùng mặc định. Ô nào được bật sẵn khi điền theo mặc định: Zalo SĐT bật đổi tên gợi nhớ và không gửi lại người đã nhận; thành viên nhóm bật kết bạn và không gửi lại; Facebook đăng nhóm bật xáo nhóm, lướt lúc nghỉ, comment sau khi đăng; comment vào bài bật thả like, chỉ bài mới nhất, chỉ bài có từ khoá, lướt lúc nghỉ.

Thứ tự mục trên màn: làm gì bằng tài khoản nào; gửi cho ai (hoặc chọn nhóm, chọn bạn bè, dán link nhóm); nội dung (cách viết, ảnh, gửi tất cả ảnh hay mỗi lần một ảnh); tốc độ gửi; khi nào chạy; các ô riêng của loại; Thêm khi cần.

**Cách làm an toàn**: phần kiểm tra và lưu của form cũ được tách ra dùng chung, Tạo nhanh gọi đúng phần đó. Không chép thêm một bản thứ ba, vì hai form hiện đã giống nhau khoảng 95%.

### E. Ctrl K, báo tin, phím tắt

- Ctrl K (⌘K): tìm chiến dịch, tài khoản, nhóm data, màn hình, và gõ việc ("tạm dừng zalo hoa").
- Báo thành công chuyển thành dòng nhỏ tự tắt ở góc dưới. Tạm dừng, xoá mềm có Hoàn tác. Hộp chặn chỉ giữ cho lỗi cần quyết định và việc không quay lại được.
- Esc đóng hộp trên cùng ở mọi màn. Đang quét hoặc đang nhập dở thì hỏi trước.

### F. Chữ và bộ giao diện chung

- Một thứ một tên. Bỏ chữ kỹ thuật (DB, snapshot, Target, Input, Form txt). Thống nhất chính tả. Danh sách câu đổi sẽ gửi anh duyệt trước.
- Một bộ nút, hộp, bảng, ô nhập, nhãn trạng thái dùng chung. Màn nào sửa tới thì thay, không thay hàng loạt.

## 5. Chia đợt

| Đợt | Nội dung | Khách thấy gì | Rủi ro |
| --- | --- | --- | --- |
| 0 | Đo mốc trên Windows và Mac, tài khoản ít và nhiều chiến dịch | Không đổi | Không |
| 1 | A | App mượt hơn, mở nhanh hơn | Thấp, riêng mục A4 phải kiểm kỹ thứ tự khởi động |
| 2 | B + báo tin nhỏ + Hoàn tác, trên bố cục hiện tại | Mở app là biết việc cần làm | Thấp |
| 3 | C | Trang Chiến dịch mới, có nút về giao diện cũ | Vừa |
| 4 | D | Tạo nhanh, làm lại như lần trước | Cao nhất, vì đụng phần lưu chiến dịch |
| 5 | E + F | Ctrl K, chữ thống nhất | Thấp |

Đề xuất phát hành **đợt 1 và 2 trước**: khách thấy lợi ngay mà chưa phải học lại gì. Mỗi đợt là một PR riêng vào `dev_3`.

Điều kiện xong mỗi đợt: số đo ở mục 2 đạt hoặc ghi rõ chưa đạt; kiểm tra kiểu và build sạch; chạy app thật trên Windows và Mac; tạo, sửa, dừng, chạy lại từng loại chiến dịch cho kết quả giống bản cũ.

## 6. Rủi ro và cách giữ an toàn

- **Khách quen giao diện cũ, video hướng dẫn cũ.** Giữ nút "Dùng giao diện cũ" ít nhất hai bản phát hành. Quay lại video sau khi đợt 3 chốt.
- **Đụng phần chạy chiến dịch.** Phương án không sửa bộ chạy, giới hạn, lịch, engine. Đợt 1 có kiểm riêng: tắt app giữa lúc đang gửi rồi mở lại, không gửi trùng.
- **Hiện dữ liệu cũ lúc mở.** Luôn ghi giờ cập nhật và khoá nút ghi tới khi có dữ liệu mới.
- **Trùng việc với nhánh khác.** Form và CampaignPanel được sửa hằng ngày. Đợt 3 và 4 chia PR nhỏ, gộp `dev_3` thường xuyên.

Không làm trong phương án này: viết lại app, đổi công nghệ, thêm bảng hoặc cột, đổi bộ chạy, Web và iOS.

## 7. Phần chưa đo, chưa kiểm

- Chưa có số thời gian thật trên máy khách: app hiện không đo, và em chưa build app ở bước này. Các nhận định "chậm" ở mục 3.1 đến từ đọc code. Đợt 0 sẽ đo trước khi sửa.
- Số liệu mục D.1 đếm theo nhân viên trên chiến dịch tạo trong 60 ngày, chỉ đọc; chưa phân biệt khách đổi cài đặt vì cần thật hay chỉ do form cũ khó dùng.
- Số ô và số lần bấm đếm từ code và form, có thể lệch một ít theo loại chiến dịch.
- Số câu hỏi và số chiến dịch bị dừng lấy từ báo cáo ngày 30/11/2026.

## 8. Cần anh chốt

1. Bố cục mới như bản vẽ: tài khoản thành hàng nút lọc, chi tiết sang bên phải. Đề xuất: đồng ý.
2. Làm và phát hành đợt 1 + 2 trước, rồi mới đổi bố cục. Đề xuất: đồng ý.
3. Bấm "Tạo chiến dịch" mở Tạo nhanh, form đầy đủ nằm ở một nút bên cạnh. Đề xuất: đồng ý.
4. Giữ nút "Dùng giao diện cũ" trong hai bản phát hành. Đề xuất: đồng ý.
5. Năm loại làm trước ở Tạo nhanh theo số liệu mục D.1: Zalo nhắn theo SĐT, Zalo nhắn thành viên nhóm, Facebook đăng nhóm, Zalo nhắn bạn bè, Facebook comment vào bài (thay cho "Zalo kết bạn" và "Facebook nhắn tin" ở bản trước). Đề xuất: đồng ý.
6. Tạo nhanh điền tốc độ gửi, giờ dừng và các ô đã bật theo chiến dịch gần nhất cùng loại của chính nhân viên, không lấy mặc định 30 / 9 / 30 giây. Đề xuất: đồng ý.
7. Zalo nhắn theo SĐT bật sẵn "Đổi tên gợi nhớ" khi điền theo mặc định (67% nhân viên bật; form hiện để tắt). Đề xuất: đồng ý.
8. Chính tả: chọn một kiểu cho cả app, "Xoá, khoá, Huỷ" hoặc "Xóa, khóa, Hủy" (hiện dùng lẫn, đếm ở khung Chữ trên app). Đề xuất: "Xoá, khoá, Huỷ", vì đang được dùng nhiều hơn (262 chỗ so với 222).
9. Bảng đổi chữ ở khung Chữ trên app: anh duyệt từng dòng, dòng nào chưa ưng thì sửa trực tiếp hoặc ghi chú.
