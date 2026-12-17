# Build akaAgent 12.3.0, deploy ChatApi `api` / `worker` và Chat Web — 17/12/2026

Yêu cầu của anh: "deploy rồi build luôn đi" (khoảng 18:45 VN 17/12), sau khi rà việc cần deploy / build.

## Kết quả build

| Bản | Tệp | Byte | SHA-256 |
|---|---|---|---|
| Windows x64 | `akaAgent-Setup-12.3.0.exe` | 154.793.242 | `dabdf1f268f3ba32787c6b74137b35939880b755d5902bc6f00dd83fbe5eae26` |
| macOS ARM64 | `akaAgent.dmg` | 183.977.416 | `05a0ab1a043f119a36902d47819ca75143517d17a4c8cea88321f6e848f4e569` |
| macOS Intel | `akaAgentIntel.dmg` | 191.115.779 | `0ee2ef8b8e2f841cb9ce5fba9879838997caed32781d81d95f2b0d2dd7a3a3e1` |

Đây là **lần build thứ hai**. Lần 1 (18:51–19:00 VN, nền `ef730685`) có lỗi cột "Giới hạn lượt" của TikTok Tìm kiếm (mục Kiểm); anh bảo "Sửa rồi build lại". Bộ cài lần 1 cất ở `dist/build-12.3.0-r1-ef730685/` (Windows `b942a6f0…`, Mac ARM `7f3754db…`, Intel `b86bc885…`), bằng chứng ở `dist/build-12.3.0-work/r1-ef730685/`; không phát hành.

- **Nguồn:** worktree `release-12.3.0`, nhánh `codex/release-12.3.0` `016f3c6e` = commit đổi version `ef730685` (12.2.0 → 12.3.0, trên nền `dev_v2` `b19ef50e` sau #1041) + biên nhận lần 1 (chỉ tài liệu) + bản sửa `016f3c6e`, cherry-pick từ nhánh `claude/limit-progress-tiktok-search` `7f1ff8cd` (dựng từ `dev_v2`, chưa đẩy / chưa merge).
- **Bản đầu tiên build từ `dev_v2`** (nhánh mặc định mới từ 17/12). `dev_v2` chứa toàn bộ `dev_3` tới 12.2.0 cộng phần giao diện mới / tốc độ Desktop của dung688.
- **Thời gian build:** 20:18:09–20:21:51 VN. Đầu vào build (3.244 tệp) không đổi giữa trước và sau khi build.
- **Nơi lưu:** bộ cài ở `dist/build-12.3.0/` (có `SHA256SUMS`), bằng chứng ở `dist/build-12.3.0-work/`.
- **Không build App Server:** từ 12.2.0, phần dùng chung với App Server chỉ đổi đường TikTok Tìm kiếm (`campaignScheduler.ts`, `campaignRepository.ts`, `campaignActionRepository.ts`, #1040). TikTok chỉ chạy trên Desktop; đường Zalo Server không đổi.
- **Phát hành:** anh báo "đã phát hành". Feed Windows, Mac, Mac Intel trả 12.3.0; bộ cài tải lên akabiz.net lúc 20:25:22–20:25:45 VN 17/12, số byte trùng bộ cài lần 2 (154.793.242 / 183.977.416 / 191.115.779) và khác lần 1 (chưa tải về để so sha256).

## Mới so với 12.2.0

- **Giao diện mới và tối ưu tốc độ Desktop, đợt 1–5** (dung688, khoảng 42 commit trên `dev_v2`, chưa từng có PR riêng). Giao diện mới bật sẵn; giao diện cũ vẫn có ở mục "Dùng giao diện cũ" trong menu tài khoản. Phương án và tình trạng ở `docs/UI_UX_SPEED_PLAN.md`.
  - Dòng chiến dịch, khung tài khoản bên trái, khung chi tiết bên phải trình bày như Web; menu trái đổi thứ tự (Tài khoản, Trình duyệt lên ngay dưới Chiến dịch).
  - Tiến trình chính gộp sự kiện tiến trình chiến dịch thành lô (`campaign:events-batch`), dòng tiến trình chuyển sang kho riêng (`campaignLogStore`), lưu danh sách lần trước để mở app nhanh, kiểm bản mới chạy song song với đăng nhập.
  - Form chiến dịch báo mọi lỗi của một lần kiểm cùng lúc (trước đây dừng ở lỗi đầu tiên).
- **#1040:** chiến dịch "TikTok - Tìm kiếm & tương tác" (V805 đã apply 18:06 VN 17/12).
- **Bản sửa `7f1ff8cd`:** cột "Giới hạn lượt" / tab Hành động xin thêm khoá `tiktokSearch` (`LIMIT_PROGRESS_EXTRA_KEYS`), để chiến dịch TikTok Tìm kiếm hiện đủ dòng comment / nhắn tin. Hàm DB nhận mọi khoá app gửi, không cần migration. Hai bài kiểm `campaign-account-actions-smoke`, `campaign-limit-progress-smoke` nạp thêm `tiktokMessage` / `tiktokSearch`.
- **#1037:** V804 FB62 bỏ qua khách như FB61, chỉ DB, đã có hiệu lực từ 10:14 VN 17/12.
- **#1038, #1039, #1041:** chỉ tài liệu.

## Deploy

- **ChatApi `api` + `worker`:**
  - Nguồn: `dev` `4eb49db`, thêm #281 (chia hội thoại mới cho nhân viên được chọn, ô không online cho cả 4 cách) so với bản đang chạy. `api` đang có sẵn #280 (`dev-b2c1bee-20261217`), `worker` chạy `dev-b2ec9cc-20261217` (không cần #280: bộ phát lệnh chỉ chạy ở `api`).
  - Migration `chat_zalo_assignment_selected_staff` đã apply 14:49 VN 17/12 (sổ `20261217064920`). Theo tài liệu của #281, `api` và `worker` thứ tự nào cũng được, Chat Web lên sau.
  - Kiểm: `npm run verify` 4.201 đạt, 53 bỏ qua (trên `git archive` của `4eb49db`).
  - Image `dev-4eb49db-20261217@sha256:abdf67659386c4eee8953a2ce9b0ce993ff5ec08abad5c1afc7220de32085cee`, dựng trên máy dựng Fly.
  - `api` 19:03:32–19:03:51 VN. `worker`: SIGTERM Node 19:04:04, dừng 19:04:13, `--skip-start` rồi bật 19:04:30.
  - `zalo_runtime` giữ `dev-e6ac80c-20261213`: `apps/zalo-server-runtime`, `zalo-zca-adapter`, `runtime-protocol` không đổi.
  - Sau deploy (tới 19:07 VN): lượt engine Fly chạy đều mỗi phút, 0 lượt mở quá 3 phút, 0 lệnh "không rõ kết quả"; sự kiện runtime vẫn đổ về đều, lệnh Zalo trong mọi phút đều xong.
  - Gỡ: `api` về `dev-b2c1bee-20261217@sha256:a64fc5969295c83c2a0402200430754376418ca7a247d0a1461d6e2d7da7852b`, `worker` về `dev-b2ec9cc-20261217@sha256:8b74cbd0ad2e2e51195d4a233fcd0eab47ec0fb3c776d96b29dca6297a908120`.
- **Chat Web:**
  - `dev_1` `064067e` (#128: màn Cài đặt chia hội thoại cho nhân viên được chọn).
  - Kiểm: `npm test` (build + 1.081 bài) đạt. `npm run lint` cả repo hết bộ nhớ ở `app/chat-client.tsx` (11 nghìn dòng); lint riêng các tệp #128 đổi với 10 GB heap thì đạt.
  - Image `chatweb-064067e-20261217@sha256:c2c7330d741479282e24ee114572130bd81de5e6eb22cf33c3a1b360ff45f7f5`.
  - Deploy 19:04:35–19:05:26 VN, kiểm tra sức khoẻ đạt, trang chủ 200.
  - Gỡ: `chatweb-4253990-20261217-111301@sha256:067907022f42d8d91e0b630587a31182827a66600ecf0ce42492fc2683e7ab94`.
- **Web / API:** không deploy. `dev_1` sau bản đang chạy (`7d73e140`, v185) chỉ có #428 (app iOS) và tài liệu.

## Kiểm

- **Typecheck và hậu kiểm:** hai typecheck sạch; hậu kiểm ba bộ cài đạt (version trong `resources/version.txt`, ASAR, PE, Info.plist; quét khoá; nội dung ASAR khớp `out/`; SQLite chạy được trên hai bản Mac).
  - Dấu mới (40, gồm #1040, bản sửa và các commit giao diện mới) có trong bản này và vắng trong 12.2.0 (app.asar Mac ARM64 của worktree `release-12.2.0`, dmg `c14d3ce5…`).
  - Dấu cũ của 11.4.0 → 12.2.0: thiếu đúng hai, đều không phải mất code. (1) `throw new Stop(TIKTOK_ERRORS.challenge` của #997: #1040 thêm một lớp `Stop` thứ hai nên bundle đổi tên lớp cũ thành `Stop$1` / `Stop2`; hậu kiểm dùng dấu đã đổi tên. (2) Câu "Không dùng đồng thời với … từ khóa trong group …" của #975: dung688 sửa chính tả thành "từ khoá"; hậu kiểm dùng câu mới.
- **Bộ kiểm phát hành lần 2** (`--base ab36772f`, 14,9 phút): 205 đạt, 4 hỏng đã biết, 9 hỏng chưa có trong danh sách, đều đã giải thích (chữ ký lỗi trùng lần 1):
  - Giống 12.2.0: `post-bump-fixes-smoke`, `sheet-sync-rows-smoke`, `schedule-fixes-sim` (cùng chữ ký lỗi); `server-rest-smoke` (bản chép đạt 19/19); `session-clock-skew-smoke` (bản chép khai `./serverTarget` đạt 15/15); `repeat-scheduler-smoke` (bỏ bước so với WebApp thì 28/28 đạt; `src/shared/campaignRepeat.ts` vẫn lệch bản WebApp).
  - Do giao diện mới, bài kiểm chưa theo: `keyword-bot-ui-smoke` (menu trái đổi thứ tự), `zalo-web-attach-electron-smoke` (bài gọi `useCampaignStore.getState().addLog`, kho chiến dịch đã bỏ hàm này), `schedule-end-ui-fuzz` (form hiện mọi lỗi cùng lúc; một ca múi giờ Los Angeles hiện thêm câu "23:59" vốn đã có ở 12.2.0 nhưng bị che vì form dừng ở lỗi đầu tiên; mọi ca giờ Việt Nam đạt; mã 12.2.0 chạy cùng hạt giống đạt).
  - `account-actions-smoke`, `limit-progress-smoke` đạt ngay trong bộ kiểm nhờ bản sửa.
- **Lần 1** (13,9 phút): 203 đạt, 4 hỏng đã biết, 11 hỏng chưa có trong danh sách. Ngoài 9 bài trên còn `account-actions-smoke` (bài kiểm chưa khai `./tiktokMessage` / `./tiktokSearch`) và `limit-progress-smoke`: bản chép khai đủ module thì báo `extra key tiktokSearch must be requested`, tức lỗi thật của #1040 ở trên, đã sửa ở lần 2.
- Bộ kiểm ghi đè hai ảnh `docs/audits/ai-form-configs-v416/limits/*.png` trong worktree; đã trả lại sau mỗi lần chạy.
