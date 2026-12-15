# Build akaAgent 12.1.0 + App Server, deploy Web/API, ChatApi `api` / `worker`, Chat Web — 15/12/2026

Yêu cầu của anh: "sync code mới đi, xem coi còn cái nào trên máy làm hôm nay chưa commit, merge ko? nếu ko thì deploy build đi" (19:09 VN 15/12).

## Rà việc trên máy trước khi build

- **Các phiên hôm nay:** PR đã merge hết (#1024–#1027, WebApp #422). Không worktree nào còn commit chưa đẩy.
- **Checkout chính akaAgent còn thay đổi chưa commit:**
  - Thử nghiệm trình duyệt antidetect (code từ 14/12, chưa xong). Giữ nguyên, không đưa vào bản này.
  - Bốn ghi chú CLAUDE.md. Đã gộp vào nhánh biên nhận này.
- **Migration:** V786, V787, V795–V799 trên `dev_3` đều có trong sổ, md5 trùng tệp. SQL ZBS của WebApp đã áp 18:26–18:28 VN 15/12.

## Kết quả build

| Bản | Tệp | Byte | SHA-256 |
|---|---|---|---|
| Windows x64 | `akaAgent-Setup-12.1.0.exe` | 154.274.233 | `cd4d787237c7c8e593d99ff82f33145f2fde5fea8358dc3a773f9107d1903cc2` |
| macOS ARM64 | `akaAgent.dmg` | 183.756.469 | `87e3bcbd5c5057fc589b1a2549a671c99d5520122503ad2c94e0271fcb672475` |
| macOS Intel | `akaAgentIntel.dmg` | 190.960.035 | `7befa1c1354bfadccda481798defdb009fc0b9392a4397a6e0c484733ccfdeca` |
| App Server (nội bộ) | `akaAgent-Zalo-Server-Internal-Setup-12.1.0.exe` | 140.755.930 | `85f6f36aaf0ebd35ef5041ce614eb205328d41ec436c0df715c03dc5f8922cca` |

- **Nguồn:**
  - Worktree `release-12.1.0`, nhánh `codex/release-12.1.0` `bdaeb4f0`.
  - Commit này chỉ đổi version 12.0.0 → 12.1.0, trên nền `dev_3` `9b48f728` (sau #1027).
- **Thời gian build:** Desktop 19:15:17–19:25:54 VN, App Server 19:25:55–19:27:20 VN.
  - Đầu vào build (3.120 tệp) không đổi giữa trước và sau khi build.
- **Nơi lưu:**
  - Bộ cài Desktop ở `dist/build-12.1.0/`.
  - App Server ở `dist-server/`; bản gốc và `verification.json` ở `dist-server/private/2026-12-15T12-25-55-493Z/`.
  - Bằng chứng ở `dist/build-12.1.0-work/`.
- **Phát hành:** Desktop đã phát hành.
  - Anh tải lên lúc 20:09:15–20:09:29 VN 15/12, rồi báo "đã phát hành".
  - Feed của cả ba nền tảng trả 12.1.0. Ba bộ cài trên feed cùng số byte với bản build (chưa tải về để so sha256).
  - App Server 12.1.0 chạy trên VPS từ 20:09 VN 15/12 (anh cài, báo "app server cài rồi"). Kiểm bằng `edge_logs` của IP VPS:
    - Tiến trình cũ dừng 20:08 (326 lượt `recover_server_zalo_running_state`); tiến trình mới nối lại tài khoản 20:09–20:12 (~1.140 lượt `aka_agent_claim_account_operation`).
    - Từ 20:10 có lượt đọc công tắc `campaign.phone_reuse_uid`, chỉ bản 12.1.0 mới đọc.
    - 0 lỗi 5xx; số request sau đó (3.100–4.500 / phút) như trước khi cài.
  - Engine `server` ngừng đúng phút 20:09, chạy lại từ 20:10. Chỉ 1 lượt RUN01 lúc chuyển, 0 lượt mở quá 3 phút.
  - Lúc nạp lại phiên (20:10:24–20:12:45), 37 tài khoản Server / 31 tổ chức bị hạ "chưa đăng nhập" ("Đăng nhập thất bại"):
    - Chỉ 3 tài khoản có chạy chiến dịch trong 24 giờ trước: 10048 (tổ chức 1845), 11162 (tổ chức 2077, 2 chiến dịch đang chờ), 13561 (tổ chức 355, 1 chiến dịch đang chờ). Khách cần quét QR lại.
    - Giống lần cài 11.9.0 (13/12: 44 tài khoản / 40 tổ chức, 7 có chạy trong 24 giờ).

## Mới so với 12.0.0

- **#1021** (dung688, kèm #1022 tài liệu, #1023 bài kiểm): lấy data từ chiến dịch cũ (form riêng; V786, V787 đã apply).
  - Lõi engine dùng lại UID có sẵn cho Nhắn tin theo SĐT, sau công tắc `campaign.phone_reuse_uid`, đang `off`.
- **#1020** (dung688): link "Lấy lại tài khoản" của Desktop gắn mã máy cho cổng CRM.
- **#1024:** tài khoản TikTok trong trang Tin nhắn, tên menu theo gói.
- **#1025, #1026, #1027:** hộp thư Page.
  - #1025, #1026 chỉ SQL: V795, V797, V798, đã apply.
  - #1027: V796 nhận đúng khách khi trùng tên, V799 ô "Vẫn gửi khi Page có nhiều người trùng tên với khách" (V796, V799 đã apply).

**App Server có build.** Các tệp của gói App Server đổi so với 12.0.0:
- Lõi engine Nhắn tin theo SĐT (#1021). Khi công tắc còn `off`, cách chạy Zalo Server không đổi; build để VPS chạy được khi bật.
- `campaignScheduler.ts` / `localAccountContactRepository.ts` (#1027, phần hộp thư Page, chỉ chạy trên Desktop).
- Kiểu dữ liệu (#1020).

## Deploy

- **Chat Web** (`aka-agent-chat-web`, máy `7847d95cd4ddd8`):
  - `dev_1` `e33ec2a` (dung688, đề xuất CSKH 15/12: trích dẫn ảnh, giới tính, tìm tin trong một hội thoại).
  - `npm test` (gồm `next build`) đạt.
  - Image `chatweb-e33ec2a-20261215@sha256:aa366aa13e5973da01abd9a2d3ac35716ae67283953b139abb412aaec54e1af4`.
  - `fly machine update` 19:29:41–19:30:17 VN, trang trả 200.
  - Gỡ: `chatweb-c461efa-20261214@sha256:c989eb16…`.
- **ChatApi `api` + `worker`:**
  - Nguồn: `dev` `4ebe06d`.
    - #274: engine v2 trên Fly dùng UID có sẵn, sau cùng công tắc `campaign.phone_reuse_uid`.
    - Đề xuất CSKH 15/12 (dung688): tìm trong hội thoại, trích dẫn, giới tính. Chỉ đọc cột có sẵn (`chat_zalo_account_user.gender` đã có), không migration.
  - Kiểm: `npm run verify` 3.974 đạt, 52 bỏ qua. Lõi engine của ChatApi trùng từng tệp với `dev_3`.
  - Image `dev-4ebe06d-20261215@sha256:f1d6f51b6995e072883bb334512d532e989698f8bb9ac84d1e18a55a3101be2b`.
  - `api` 19:30:30–19:30:47 VN.
  - `worker`: SIGTERM Node 19:31:00, dừng 19:31:11, `--skip-start` rồi bật 19:31:24.
  - `zalo_runtime` giữ `dev-e6ac80c-20261213`: gói `runtime-protocol` / `zalo-zca-adapter` không đổi.
  - Sau deploy: lượt engine Fly chạy lại từ 19:32 (57–60 lượt / phút), 0 lệnh `command_result_unknown`, 0 lượt mở quá 3 phút.
    - Lúc dừng `worker` có 3 lượt RUN01 (19:31:04).
    - 1 lượt nhắn người lạ đã ở bước gửi nên ghi "không rõ đã gửi", như các lần đổi `worker` trước.
  - Gỡ: `api` về `dev-5dde892-20261214`, `worker` về `dev-e6ac80c-20261213`.
- **Web/API** (`aka-agent-web-app`, máy `48ee749f357398`):
  - `dev_1` `51a7c7bd` (#422) ban đầu không dựng được: tệp JS chính 2.104.360 byte vượt trần precache 2 MiB của PWA.
  - Bản Web chạy trước đó (`web-fae8557c-20261214-pwa3m`, deploy 00:01 VN 15/12, không phải lượt này) cũng có tệp chính 2.104.358 byte trong precache, tức lúc dựng đã nới trần mà không commit.
  - Sửa ở [aligoinc/akaAgentWebApp#423](https://github.com/aligoinc/akaAgentWebApp/pull/423): tách `react` / `react-dom` thành chunk riêng, cách làm như #321, #377.
    - Tệp chính còn 1.917.404 byte; `vite preview` tải đủ chunk, trang dựng lên.
    - Merge `dev_1` 20:05:38 VN theo yêu cầu ("Mở PR, merge, deploy"; `beb6fe39`).
  - Kiểm `dev_1` trước bản sửa (bản sửa chỉ đổi cách chia chunk lúc dựng):
    - Typecheck control-api / campaign-core / api / web đạt.
    - Test control-api 1.282, api 3.397 (19 bỏ qua).
    - Test web: 1.947 đạt, 4 hỏng ở `CampaignsPage.test.tsx` lúc máy đang build; chạy lại riêng tệp đó 113/113 đạt.
  - Image `web-beb6fe39-20261215@sha256:92b8ea77532ad3935001e12c31b8e8926ac739b33d6127e7819fcb863784fb9e`, dựng trên máy dựng Fly từ `git archive`.
  - Deploy 20:08:54–20:09:22 VN (v182), health 200.
    - Trang thật tải đủ chunk 200; tệp chính 1.917.404 byte; service worker giữ cả tệp chính lẫn chunk `react`.
    - Log API sau deploy 0 lỗi 5xx.
  - Gỡ: `web-fae8557c-20261214-pwa3m@sha256:08e1efcdf9a42271cb7e01b508c4dbe93faaa421a349e885bb271c3e9fd018a1` (v181).

## Kiểm

- **Typecheck và hậu kiểm:**
  - Hai typecheck sạch; hậu kiểm ba bộ cài Desktop đạt.
  - Dấu mới của #1020, #1021, #1024, #1027 có trong bản này và vắng trong 12.0.0 (app.asar Mac ARM64 của worktree `release-12.0.0`, dmg `fe913c86…`, ở `dist/build-12.1.0-work/base-12.0.0/`).
  - Dấu của 11.4.0 → 12.0.0 vẫn đủ.
  - App Server: `scripts/staff-rls/verify-private-server-build.cjs` đạt.
- **Bộ kiểm** `scripts/release-checks/run.cjs --base 55838862`:
  - 9,2 phút: 212 đạt, 4 hỏng đã biết, 4 hỏng ngoài danh sách đều giống hệt 12.0.0.
  - Bỏ qua 21 bài không đổi, 3 bài thiếu dữ liệu.
  - `post-bump-fixes-smoke`, `sheet-sync-rows-smoke`: hỏng giống 11.4.0 → 12.0.0.
  - `schedule-fixes-sim`: cùng 2 ca weekly / monthly bỏ tích "hôm sau tiếp tục" như 12.0.0 (đã chứng minh hỏng cả trên code 11.9.0).
  - `server-rest-smoke`: bài kiểm chưa khai `isTiktokPlatform`; bản chép (`dist/build-12.1.0-work/patched-server-rest/`) đạt 19/19.

## Giới hạn

- Windows chưa ký Authenticode, chưa cài / chạy trên Windows thật. Mac ký ad-hoc, chưa notarize.
- App Server chưa chạy trên Windows thật.
- Chưa chạy luồng đăng nhập hay chiến dịch thật trên bộ cài.
- iOS chưa phát hành.
