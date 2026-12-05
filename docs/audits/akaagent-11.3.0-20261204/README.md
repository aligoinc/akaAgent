# Build akaAgent 11.3.0 — 04/12/2026

Anh yêu cầu "sync code mới về rồi deploy, build đi" (04/12, 17:43 VN; tạm dừng lúc 17:55 vì anh tắt máy, làm tiếp từ 19:12 VN): deploy ChatApi,
Web, Chat Web, rồi build Desktop (Windows x64, macOS ARM64, macOS Intel) và App Server nội bộ từ `dev_3` mới nhất. Số liệu đầy đủ ở
[build-receipt.json](build-receipt.json).

## Kết quả build

| Bản | Tệp | Byte | SHA-256 |
|---|---|---|---|
| Windows x64 | `akaAgent-Setup-11.3.0.exe` | 153.863.187 | `2b2c87fe7fff8eb30f74699a2e035b6dba5a4297f90cd3d19fd1f952fe92817b` |
| macOS ARM64 | `akaAgent.dmg` | 183.375.580 | `35a7480be8a4cc6081003cce187121163d657a324bf067ae6eaa06a092d634e7` |
| macOS Intel | `akaAgentIntel.dmg` | 190.576.226 | `8e3880937dd89f0e919dfe6ea3262a7d0318d719e8f7a83f3e66eba2268a25c4` |
| App Server nội bộ | `akaAgent-Zalo-Server-Internal-Setup-11.3.0.exe` | 140.697.051 | `603b7d0d456d42bf484dc432dc9a34cf8e854ddcabd6c06717e3677ee03d4e07` |

- Nguồn: worktree `release-11.3.0`, nhánh `codex/release-11.3.0` `81f6a203` (chỉ đổi version 11.2.1 → 11.3.0), nền `dev_3` `7f97520d` (sau #918).
  Lần build đầu (17:5x VN, nền `b6fef7b6`) dừng giữa chừng, không giao bộ cài nào; từ `b6fef7b6` tới `7f97520d` chỉ đổi tài liệu / migration.
- Build 19:13:06–19:31:20 VN; đầu vào build (2.427 tệp) không đổi trước / sau.
- Bộ cài Desktop ở `dist/build-11.3.0/`, App Server ở `dist-server/` của repo chính, bằng chứng ở `dist/build-11.3.0-work/`.
- **Desktop đã phát hành**: anh tự tải lên 20:03:57–20:04:15 VN, feed ba nền tảng trả 11.3.0, ba bộ cài trên feed cùng số byte với bản build
  (chưa tải về so sha256).
- App Server build vì 9 / 285 tệp của gói Server đổi từ 11.2.1 (`4f996cbb`): #913, #915, #914. VPS khởi động lại 20:00–20:02 VN
  (đợt `recover_server_zalo_running_state` rồi nạp phiên), sau đó không lỗi 5xx; chưa xem `version.txt` trên VPS nên chưa xác nhận đã là 11.3.0.

## Mới so với 11.2.0

- #893 nhật ký engine App Server `synchronous = NORMAL` (đã có ở App Server 11.2.1).
- #908 lọc tên khách inbox Page chung chung ("Người dùng Facebook").
- #912 báo lỗi rõ khi nhập data (nhập Excel / UID Zalo, trùng data).
- #913 bỏ tích "hôm sau tiếp tục" thì ngày mới chạy tiếp lúc X (mặc định 08:00), bỏ luật dừng sau ngày đầu của #784 (V722 đã apply).
- #914 tắt tiếng cửa sổ chạy ngầm.
- #915 đồng bộ Nhóm data có ngày kết thúc trong form chiến dịch (V723 đã apply).

## Kiểm

- Hai typecheck sạch. Hậu kiểm ba bộ cài Desktop (155 dấu mới của #908 / #912 / #913 / #915 có trong bản này, vắng trong 11.2.0 trên feed; dấu
  của các bản trước còn đủ) và App Server (`verify-private-server-build`) đạt. Lần hậu kiểm đầu dừng ở bước chạy SQLite bản Intel qua Rosetta
  (quá 60 giây vì máy đang tải nặng), chạy lại đạt.
- Bộ kiểm rút gọn `scripts/release-checks/run.cjs --base 05357367`: 24,2 phút, 222 đạt, 4 hỏng đã biết, 6 bỏ qua vì bản không đổi phần đó,
  3 thiếu dữ liệu phát lại, 6 hỏng đã giải thích sau khi chạy:
  - `next-day-start-ui-smoke`: bài kiểm lấy giờ chạy mặc định = giờ hiện tại nên sau 18:00 luôn hỏng; sửa ở #920 (cố định đồng hồ trang thử),
    bản trên `dev_3` đạt 5/5.
  - `post-bump-fixes-smoke` (bản chép `patched-post-bump`): so chữ lời gọi `isAtOrAfterDailyDrainTime(nextSchedule)` mà #913 đổi tham số; thứ tự
    quy tắc up tin vẫn đúng (sau kiểm ngày kết thúc, trước nhánh 23:59 và nhánh hằng ngày).
  - `result-actions-ui-smoke`: bản giả `xlsx` của bài kiểm thiếu `SSF` mà #912 import; bản build thật đóng gói `xlsx` thật.
  - `fb-v663-smoke`: 2 ca đối chứng chạy code block cũ trước V663 và chờ code cũ lỗi, phụ thuộc thời gian trên trang giả; mọi ca của V663
    (bản đang chạy) đạt.
  - `schedule-fixes-sim`: #913 thêm `zalo_message_group_realtime` vào bộ sinh ca nhưng oracle chưa mô phỏng kết thúc group thời gian thực
    (engine `completed_realtime_end`, hàm V650 không đổi trong bản này); code 11.2.0 chạy cùng ngày 0 vấn đề.
  - `sheet-sync-rows-smoke`: `supabase/functions/aka-agent-campaign-sheet-sync/core.generated.js` chưa sinh lại sau #912 (nhãn trường của nhập
    data đổi chữ). Chỉ ảnh hưởng câu lỗi của Edge đồng bộ Google Sheet, không thuộc bộ cài Desktop; chưa sửa.

## Deploy cùng đợt

- ChatApi `dev` `60d3d23` (#230–#236), image `dev-60d3d23-20261204@sha256:d4616dca…`, `npm run verify` 3.727 bài đạt:
  `api` 19:32 VN → dừng `worker` 19:33:09–19:33:22 → `zalo_runtime` 19:33:25–19:33:40 → `worker` 19:37 VN (#234 cần `api` trước `zalo_runtime`).
  Chiến dịch Fly ngừng 19:33–19:39 VN (lần lấy kết nối DB đầu của `worker` mới hết giờ, #206 tự thử lại), sau đó chạy bình thường, 0 lệnh
  "không rõ kết quả", 0 lượt bỏ dở. Runtime mất kết nối Zalo 19:33:36–19:34:04 VN (578 tài khoản nối lại 19:34:04–19:34:09): khoảng 130 tin ở
  40–50 tài khoản Chat trong 28 giây đó không vào Chat, runtime không tự đồng bộ lại (khách bấm "Đồng bộ tin nhắn" thì lấy lại được).
  Gỡ: `api` / `worker` về `dev-0d5180f-20261203@sha256:0a073683…`, `zalo_runtime` về `dev-972e138-20261126@sha256:8961ff44…` (gỡ `zalo_runtime`
  trước `api`).
- Web `dev_1` `8f8bdce3` (19:58 VN, `web-8f8bdce3-20261204@sha256:598e2389…`): `dev_1` `92fee51f` không build được (file JS chính 2.099.010 byte
  vượt trần precache 2 MiB), sửa bằng [aligoinc/akaAgentWebApp#377](https://github.com/aligoinc/akaAgentWebApp/pull/377) (tách `lucide-react` ra
  chunk riêng, còn 2.024.676 byte; merge 19:55 VN theo yêu cầu). Gỡ: `dev1-dde79a568-20261203@sha256:27d4259b…`.
- Chat Web `dev_1` `25b1585` (#109) 19:58 VN, `chatweb-25b1585-20261204@sha256:92e90267…`. Gỡ: `chatweb-5288496-20261203@sha256:358ed698…`.

## Giới hạn

- Windows chưa ký Authenticode, chưa cài / chạy trên Windows thật. Mac ký ad-hoc, chưa notarize.
- Chưa chạy luồng đăng nhập, chiến dịch hay Facebook / Zalo thật trên bộ cài.
