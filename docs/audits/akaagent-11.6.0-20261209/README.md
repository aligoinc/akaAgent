# Build akaAgent 11.6.0 — 09/12/2026

Anh yêu cầu "sync code các repo về, xem cần deploy build gì thì làm đi" (09/12 tối). Migration của mọi PR đã merge đều đã apply
(V738–V751), nên chỉ deploy ChatApi `api` + `worker`, API Web, Chat Web (mục cuối) và build Desktop (Windows x64, macOS ARM64,
macOS Intel) cùng App Server nội bộ từ `dev_3` mới nhất. Số liệu đầy đủ ở [build-receipt.json](build-receipt.json).

## Kết quả build

| Bản | Tệp | Byte | SHA-256 |
|---|---|---|---|
| Windows x64 | `akaAgent-Setup-11.6.0.exe` | 154.218.866 | `ed43ef07e9a5b1c9b2bf066d7c46fd4df5bec83d4b39fbafba04190764fc7103` |
| macOS ARM64 | `akaAgent.dmg` | 183.558.611 | `dfa8d033dbd797d8742d462443505fdb729feeb21e83271fe748a938de68395c` |
| macOS Intel | `akaAgentIntel.dmg` | 190.739.894 | `b7de0413409475702fa0be79c80fb970aaa0102a61d0cd8958698fc4a1755360` |
| App Server nội bộ | `akaAgent-Zalo-Server-Internal-Setup-11.6.0.exe` | 140.719.770 | `d278dd3fb20ffddd23a24e26dd46bb89693a37571fcd390326615ac910f69d48` |

- Nguồn: worktree `release-11.6.0`, nhánh `codex/release-11.6.0` `34eca4fb` (chỉ đổi version 11.5.0 → 11.6.0), nền `dev_3` `57c16a20` (sau #964).
- Build 23:17:55–23:24:38 VN; đầu vào build (2.717 tệp) không đổi trước / sau.
- Bộ cài Desktop ở `dist/build-11.6.0/`, App Server ở `dist-server/` của repo chính, bằng chứng ở `dist/build-11.6.0-work/`.
- **Đã phát hành**: anh tải lên 23:40–23:41 VN 09/12, feed ba nền tảng trả 11.6.0, ba bộ cài trên feed cùng số byte với bản build
  (chưa tải về so sha256). VPS khởi động lại App Server 23:35–23:44 VN (đợt `recover_server_zalo_running_state` rồi
  `aka_agent_claim_account_operation`), 0 lỗi 5xx; lượt engine `server` chạy tiếp (23:40–23:49: 109 lượt / 15 tài khoản), 0 lượt mở
  quá 5 phút. Chưa xem `version.txt` trên VPS.
- App Server build vì 21 / 296 tệp của gói Server đổi so với 11.5.0 (`ae3d1cd5`), đều của #964. Đường Zalo Server không đổi hành vi:
  phần mới chỉ chạy cho chiến dịch / tài khoản Website (VPS chỉ chạy tài khoản Zalo Server); cờ đăng tin (`webPostEnabled`, `isListingPostDbReady`)
  chỉ bật ở lần đăng nhập Desktop (`authRepository`, không có trong gói Server), nên trên VPS các câu đọc `auto_accounts` vẫn như 11.5.0.
  Tệp đổi nằm trong gói vì gói gồm cả `campaignScheduler.ts` (bộ chạy web tách `webBlockRunner`, thêm `openListingPostUnit`),
  `pageController.ts` (mở trang qua hộp "Rời trang?", chọn tệp ở ô ẩn), `desktopEngineRunner.ts` (một dòng hạn mức đăng tin).

## Mới so với 11.5.0

- #964 Đăng tin BĐS tự động lên 6 trang (đợt 1–4): form "Đăng tin BĐS", tài khoản Website theo trang, bộ chạy, Copy từ nguồn, theo dõi duyệt tin.
  **Chỉ tổ chức 1 thấy**: công tắc `web_post.campaigns` = `{"organizationIds":[1], …}` (đọc 09/12 23:2x VN). Phần dùng chung mọi khách:
  `pageController.ts` (`page.open` qua hộp beforeunload, `page.uploadFile` tìm ô chọn tệp ẩn) dùng cho mọi block engine.
- #959 Form Desktop ghi ngày kết thúc mặc định (hôm nay + 7) khi sửa chiến dịch tuần / tháng cũ chưa có ngày kết thúc.
- Chỉ DB / tài liệu / bài kiểm (không đổi bộ cài): #960, #961 (V741), #962 / #963 (V739 Trung tâm AI).

## Kiểm

- Hai typecheck sạch. Hậu kiểm ba bộ cài Desktop (dấu mới của #964 có trong bản này, vắng trong 11.5.0 giải nén từ
  `dist/build-11.5.0/akaAgent.dmg` ở `dist/build-11.6.0-work/base-11.5.0/`; dấu của 11.0.0 → 11.5.0 và danh sách dấu cố định còn đủ) và
  App Server (`verify-private-server-build`) đạt.
- Bộ kiểm rút gọn `scripts/release-checks/run.cjs --base ae3d1cd5`: 14,5 phút, 217 đạt, 4 hỏng đã biết, 10 bỏ qua vì bản không đổi phần đó,
  3 thiếu dữ liệu phát lại, 10 hỏng đã giải thích sau khi chạy:
  - 4 bài hỏng y như 11.4.0 / 11.5.0 (cùng câu lỗi): `post-bump-fixes-smoke`, `result-actions-ui-smoke`, `sheet-sync-rows-smoke`,
    `schedule-fixes-sim` (đúng 2 ca cũ).
  - `notification-v621-smoke`, `notification-v622-smoke`, `repeat-v561-smoke`, `repeat-v561-with-v585-smoke`: chạy lúc 23:4x VN, đúng khung
    giờ các bài này hỏng (build-01). Chạy lại 00:03 VN 10/12: 4/4 đạt.
  - `account-actions-smoke`, `limit-progress-smoke`: bài kiểm nạp `campaignActionDescriptors.ts` bằng bản đồ import cố định, chưa có
    `./listingPost` mà #964 thêm. Bản chép nạp thêm `src/shared/listingPost.ts` (tệp không import gì): cả hai đạt.
- Bài riêng của #964 (chưa có trong bộ kiểm chung), chạy riêng: logic 246, bộ chạy 144, sửa tin 15, luật form 8, theo dõi duyệt 16,
  đăng nhập Website 15, Copy từ nguồn logic 16 / service 15, V738 95, V748 62, V749 20, V751 13, `page-open-unload` 6/6, block trên trang giả
  bằng Electron 74, đọc link 18, trang duyệt tin 10, danh sách nguồn 15, form 11 nhóm, form nguồn 4 ca: đều đạt.
  `v740-smoke` hỏng vì chỉ dựng tới V747 rồi so khối code với bộ sinh hiện tại, mà V750 (đã apply) đổi 4 khối Batdongsan / Nhà Tốt; khối trên
  production đúng md5 bộ sinh hiện tại (đọc 09/12).

## Giới hạn

- Windows chưa ký Authenticode, chưa cài / chạy trên Windows thật. Mac ký ad-hoc, chưa notarize.
- Chưa chạy luồng đăng nhập, chiến dịch hay Facebook / Zalo thật trên bộ cài.

## Deploy cùng lượt (09/12/2026 tối)

- ChatApi `dev` `ef9cf64` (#252 biên nhận, #253 `paceRemainingMs`, #254 gom tính cuộc gọi / thiệp / thông báo Zalo, #255 nhắc đồng đội):
  `npm run verify` 286 tệp / 3.872 bài đạt; image `dev-ef9cf64-20261209@sha256:f6a534da3af0f2fc16d08f3e3bc4c85f02e55d01f046117fb07e7c7384e8c143`.
  `api` 23:25:12–23:25:34 VN (runtime nối lại `ready`, 0 lỗi); `worker` SIGTERM 23:30:29, dừng 23:30:37, `--skip-start` rồi bật 23:30:55;
  lượt Fly cuối trước khi dừng 23:30:31, đầu tiên sau khi bật 23:32:03; 0 lệnh "không rõ kết quả", 0 lượt mở quá 3 phút; qua 00:00 Fly chạy tiếp.
  `zalo_runtime` giữ `dev-a342528-20261207` (gói runtime dùng không đổi). Gỡ: `api` / `worker` về `dev-200dc0f-20261208@sha256:66ea3c5d…`.
  Lần SIGTERM đầu (23:26) không tới vì máy không có `kill` dạng tệp: gọi qua `sh -c 'kill -TERM <pid>'`.
- API Web `dev_1` `8f78ac5e` (#398 phát hành iOS, #399 / #400 Trung tâm AI, #401 nhãn "Website" trong thông báo): typecheck, 3.247 bài API,
  build đạt; image `web-8f78ac5e-20261209@sha256:ad06d930e9fbddd9b777304f9a2d4ff9665b78e6ca74c65aa520aa447d92e665`, 23:31:25–23:31:56 VN,
  health 200. Cổng Trung tâm AI (`/api/aka-agent/ai-core/v1/<vai>`, không khoá theo thiết kế) trả "Trung tâm AI đang tắt" vì
  `ai_core.config` = `off`; nhịp báo Lark mặc định tắt. Gỡ: `dev1-f35e5d72`.
- Chat Web `dev_1` `0bf2e88` (#114 tab aka, #115 nhắc đồng đội, #116 hỏi aka Crm bằng `#`): 1.030 bài + build + lint (0 lỗi) đạt;
  image `chatweb-0bf2e88-20261209@sha256:8c7f1b4b9ef1b6d764186c4787ea75c3758132d5d9ae7dfeb263dc87bcce9ab2`, 23:32:09–23:32:50 VN, health đạt.
  Gỡ: `chatweb-88ddc04-20261208@sha256:e86ee10c…`. Mục Agent của #116 (chỉ tổ chức 1) gọi các đường `/agent/*` của CRM thêm ở
  SqlServerDashboard #210, merge sau lần deploy CRM gần nhất (v463, 16:22 VN 09/12, tài khoản Fly khác): tới khi CRM deploy, mục đó báo lỗi.
