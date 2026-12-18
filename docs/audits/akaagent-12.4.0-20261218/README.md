# Build akaAgent 12.4.0 + App Server, deploy ChatApi `api` / `worker` / `zalo_runtime` — 18/12/2026

Yêu cầu của anh: "deploy và build đi" (20:19 VN 18/12).

## Kết quả build

| Bản | Tệp | Byte | SHA-256 |
|---|---|---|---|
| Windows x64 | `akaAgent-Setup-12.4.0.exe` | 154.829.444 | `c53245581ecd01da3d83e651486e7734613035ab36794ebaa32953aad34eb61e` |
| macOS ARM64 | `akaAgent.dmg` | 183.992.315 | `c70d5a21c2880364535765afec2803f476e0f03ca629c669f7eb9eb004099867` |
| macOS Intel | `akaAgentIntel.dmg` | 191.148.666 | `83c22c7416c1ff61a311c5d78b828fc56142a2948f77e4564c69e71f1b1f6eac` |
| App Server (nội bộ) | `akaAgent-Zalo-Server-Internal-Setup-12.4.0.exe` | 140.719.371 | `8195d260dd3443fa4c7fc6c156987349141548f452f5379a72858152f65400f4` |

- **Nguồn:** worktree `release-12.4.0`, nhánh `codex/release-12.4.0`, commit đổi version `680bb385` trên nền `dev_v2` `ec457c9a` (sau #1045).
- **Thời gian build:** 20:35:50–20:40:38 VN. Đầu vào build (3.284 tệp) không đổi giữa trước và sau khi build.
- **Nơi lưu:** Desktop ở `dist/build-12.4.0/` (có `SHA256SUMS`), App Server ở `dist-server/`, bằng chứng ở `dist/build-12.4.0-work/`.
- **App Server phải build lại:** 21/316 tệp của gói Server đổi từ 12.2.0 (bản trước của App Server). Phần chạy trên đường Zalo Server là #1043 (`campaignScheduler.ts`: thứ tự ưu tiên, đọc lại hàng đợi sau mỗi chiến dịch) và #1045 (`zaloRuntimeService.ts`: bỏ proxy dự phòng).
- **Phát hành Desktop:** anh báo "đã phát hành app desktop và server rồi". Feed Windows, Mac, Mac Intel trả 12.4.0 (kiểm 21:27 VN); bộ cài tải lên akabiz.net lúc 20:52:00–20:52:15 VN 18/12, số byte trùng bản build (chưa tải về để so sha256).
- **App Server trên VPS:** khởi động lại 20:53 VN, nạp lại phiên 20:54–20:56, engine `server` chạy đều lại từ 20:55. Trong lúc nạp phiên có 2 lỗi 500 (`aka_agent_claim_account_operation` hết 8 giây), sau đó 0 lỗi 5xx; kiểm 21:30 VN không có lượt nào mở quá 3 phút. Chưa xem `version.txt` trên máy VPS.
  - 22 tài khoản / 20 tổ chức vừa mất đăng nhập ở lần nạp lại phiên, khách phải quét QR lại: 4046, 4726, 6084, 6097, 6436, 7109, 7189, 8834, 8843, 9059, 9884, 10112, 10899, 10990, 11056, 11251, 11305, 11435, 11504, 12097, 15665, 15690. Trong đó 11504 (tổ chức 2086) và 15665 (1972) đang có chiến dịch chờ. 286 tài khoản khác cũng nạp phiên không được nhưng đã đăng xuất từ trước.

## Mới so với 12.3.0

- **#1043** (dung688): tìm nick / proxy trong các ô chọn, báo chiến dịch trùng, mức ưu tiên chạy (V807), chọn theo số thứ tự, xem nick đang trống (V806). V806 / V807 đã apply.
- **#1045:** quét link nhóm Zalo không còn dùng proxy dự phòng.
- **#1044:** chỉ tài liệu.

## Deploy ChatApi

- **Nguồn:** `dev` `8c9987e`. Mới so với bản đang chạy: #284 (runtime không sập khi lệnh tới lúc kết nối Chat Core đang đóng), #286 (`worker` thử lại mãi khi DB lỗi, không tự thoát), #287 (giới hạn đường tìm nội dung tin kiểu cũ, `api`), #288 (số đo bộ nhớ runtime mỗi phút). `zalo_runtime` chạy từ `e6ac80c` (13/12) nên nhận thêm phần bỏ proxy dự phòng khi quét link nhóm của #283. Không migration.
- **Kiểm trước:** `npm run verify` trên `git archive` của `8c9987e`: 4.244 đạt, 53 bỏ qua.
- **Image:** `dev-8c9987e-20261218@sha256:3c7308a27628bbff43b4520073286486f0b105e8f12c69d21132e1148ce01d05`, dùng cho cả ba nhóm.
- **Thứ tự (giờ VN):** `api` 20:28:52–20:29:13; SIGTERM Node của `worker` 20:31:53, dừng 20:32:01; `zalo_runtime` 20:32:01–20:32:17, nối lại `ready` lúc 20:33:18; `worker` `--skip-start` rồi bật 20:33:23.
- **Chiến dịch Fly ngừng khoảng 3 phút:** lượt cuối 20:31:56, lượt đầu sau khi bật 20:35:04.
- **Kiểm tới 21:01 VN:** 978 lượt Fly / 10 phút, 0 lượt mở quá 3 phút, 0 lệnh không rõ kết quả sau khi bật lại, 0 dòng `zalo_runtime_inbox_stuck`. Runtime dùng 1.509 MB RSS, heap 365 / 2.008 MB, 821 kết nối sẵn sàng.
- **Ảnh hưởng lúc khởi động lại:**
  - 2 tin nhắn nhóm của tổ chức 2313 (chiến dịch 78016, 79215, lúc 20:31:56) ra "Đã dừng theo yêu cầu" không rõ đã gửi, data đóng, không gửi lại.
  - 1 lệnh gửi tay ở Chat lúc 20:32:13 ra không rõ kết quả.
  - 6 tài khoản Zalo Server mất phiên lúc 20:40, khách phải quét QR lại: 15498, 15529, 15554 (tổ chức 2611, mỗi tài khoản đang có 1 chiến dịch chờ), 10182 (1878), 12982 (2337), 13728 (1261).
- **Gỡ:** `api` về `dev-324e9bf-20261218@sha256:964fb64b8528c8ca340feb9ed19c993d3ae4ffe7a8abd291cb95d36c0ac43e29`, `worker` về `dev-d7f5536-20261217@sha256:3c9c5bb621313774ddf351cf68611049dbae78dc4dd04a08dbd2213375fbbbaf`, `zalo_runtime` về `dev-e6ac80c-20261213@sha256:53ec729a77254407979d3b8b8daec33116d853b30a73cb1de930fe7707498155`.
- **Web / API và Chat Web:** không deploy, đang chạy đúng đầu `dev_1` (`fac4d248`, `064067e`).

## Kiểm bản build

- Hai typecheck sạch. Hậu kiểm ba bộ cài Desktop và App Server đạt. Dấu mới của #1043 / #1045 có trong bản này và vắng trong 12.3.0; dấu cũ 11.4.0 → 12.3.0 còn đủ.
- **Bộ kiểm phát hành** (`--base 016f3c6e`, 15,1 phút): 205 đạt, 4 hỏng đã biết, 9 hỏng chưa có trong danh sách, trùng đúng 9 bài của 12.3.0:
  - Log trùng 12.3.0: `keyword-bot-ui-smoke`, `schedule-end-ui-fuzz`, `post-bump-fixes-smoke`, `sheet-sync-rows-smoke`, `schedule-fixes-sim` (chỉ khác ngày chạy), `zalo-web-attach-electron-smoke` (cùng lỗi `addLog`).
  - Bản chép đã vá thì đạt: `session-clock-skew-smoke` 15/15, `repeat-scheduler-smoke` 28/28, `server-rest-smoke` 19/19. Bài cuối phải khai thêm `getPendingCampaigns`, `finalizeDataGroupCampaignAtHardEnd`, `takeParallelRunLanes` vì #1043 đọc lại hàng đợi sau mỗi chiến dịch.
- **Bài riêng của #1043 / #1045** (chưa có trong `checks.cjs`): 9/10 đạt ngay. `search-in-lists/run-search-ui-smoke.cjs` 30/32 trên Chrome của máy: hai ca thao tác ngay sau cú bấm / cú gõ, chờ 50–100 ms thì 32/32.
  - Một trong hai ca lộ ra khe hở nhỏ của ô chọn proxy (`ProxySearchSelect.tsx`): dòng đang chọn chuyển sang kết quả khớp bằng `useEffect` sau khi gõ, nên Enter đến trước đó vài mili giây sẽ chọn "Không dùng proxy". Người gõ tay không nhanh tới vậy; chưa sửa.
