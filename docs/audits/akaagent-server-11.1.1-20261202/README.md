# Build akaAgent Zalo Server 11.1.1 — 02/12/2026

Anh yêu cầu "build đi" sau khi merge [#877](https://github.com/aligoinc/akaAgent/pull/877). Build riêng App Server theo
[build-01](../../agents/reference/build-01.md) ("Build riêng App Server": Server cần thay đổi mà Desktop cùng số chưa có thì tăng bản vá).
Số liệu đầy đủ ở [build-receipt.json](build-receipt.json).

- Nguồn: worktree `.claude/worktrees/release-server-11.1.1`, nhánh `claude/release-server-11.1.1` `11a95157` (chỉ đổi `package.json`,
  `package-lock.json`, `version.txt`), nền `dev_3` `a6a0c897` (sau #877).
- Build **12:45:54–12:46:43 VN** bằng `npm run build:server:win:private`. Anh đã cài lên VPS, chạy từ **12:53:16 VN** (mục cuối).
  Không phát hành, không build lại Desktop (Desktop vẫn 11.1.0), không đổi DB, không deploy service.

## Bộ cài

| File | Byte | SHA-256 |
|---|---:|---|
| `dist-server/private/2026-12-02T05-45-54-447Z/akaAgent-Zalo-Server-Internal-Setup-11.1.1.exe` | 140.693.123 | `8e86368545d2a5e4250ac75e76db53d0e93f24c163624697b46e366e644c56cc` |

Bản chép để mang đi cài: `dist-server/akaAgent-Zalo-Server-Internal-Setup-11.1.1.exe` của repo chính, cùng file `.sha256` (cùng checksum).
Bộ cài có credential backend ở resource riêng ngoài ASAR: chỉ cài trên máy chủ quản lý, không upload công khai, không đưa vào Git hay Desktop.

## Thay đổi so với Server 11.1.0 (bản đang ở VPS)

Đồ thị import tĩnh của gói Server: 280 file; 6 file đổi từ `367808f6`, đều từ #877
([audit](../app-server-db-request-limit-20261202/README.md)):

- `src/main/data/serverRequestLimiter.ts`, `src/main/data/supabaseClient.ts`: client DB của App Server tối đa 150 request đang bay, quá thì
  xếp hàng (`AKA_AGENT_SERVER_DB_MAX_CONCURRENCY` 10–1000).
- `src/server/main/serverHealthMonitor.ts`, `src/server/main/index.ts`: `[ServerHealth]` thêm `dbActive` / `dbQueued` / `dbQueueMax` /
  `dbWaited` / `dbWaitMaxMs`.
- `src/main/services/campaignScheduler.ts`: đọc chiến dịch theo lô lỗi mạng thì dừng lượt, không đọc lại từng tài khoản.
- `src/server/main/serverFileLogger.ts`: xoay vòng cả khi đã có `server.log.1`. Lần đầu chạy bản này: `server.log` hiện có (~110 MB)
  thành `server.log.1`, `server.log.1` cũ (từ 13/10/2026) bị xoá.

## Kiểm chứng

- Hai typecheck đạt, cả bản thường lẫn bản đầy đủ (`--composite false --incremental false`).
- Smoke: `server-db-request-limiter` 7/7, `server-rest-request-reduction` 19/19, `server-health-monitor` 7/7 (Node của Electron),
  `engine-v2-server-runtime-runner` 5/5, `engine-v2-server-runtime-scheduler` 12/12, `engine-v2-server-runtime-v667` 21/21.
- Manifest checksum 2.321 file đầu vào build chụp trước build, khớp sau build; worktree sạch trước và sau.
- `scripts/staff-rls/verify-private-server-build.cjs` đạt: Windows x64, payload installer khớp `win-unpacked`, `out-server/main/index.js`
  trong ASAR khớp bản build, loader đọc credential trên profile sạch, credential không có trong source / JS (5.744 file quét), thư mục
  private bị Git ignore, bộ cài Server cũ giữ checksum, native host khôi phục.
- Version 11.1.1 ở `resources/version.txt` và `package.json` trong ASAR; PE có chuỗi 11.1.1, máy `8664` (x64). Main Server trong ASAR có
  mã mới (`AKA_AGENT_SERVER_DB_MAX_CONCURRENCY`, mặc định 150, `dbQueueMax=`, `dbWaitMaxMs=`, ném tiếp lỗi mạng ở đọc theo lô,
  `ROTATE_RETRY_MS`).
- Module SQLite gốc của repo chính và của worktree giữ checksum.

Log, manifest và script ở `dist/build-server-11.1.1-work/` của repo chính (ngoài Git).

### Bộ kiểm rút gọn (sau khi giao bộ cài)

`node scripts/release-checks/run.cjs --work dist/build-server-11.1.1-work/checks --base 367808f6 --jobs 5`, không truyền `--chat-repo` /
`--chat-git` / `--webapp-repo`: 193 bài, 4,8 phút — **183 đạt, 4 hỏng đã biết, 6 hỏng chưa giải thích**, 27 bỏ qua vì không đổi, 16 bỏ qua
vì thiếu dữ liệu / tham số. Sáu bài hỏng:

- `server-rest-smoke`, `session-clock-skew-smoke`: **do #877, lỗi ở bài kiểm**, không ở code. Hai bản chép trong
  `scripts/release-checks/patched/` dựng lại module: `loadPendingCampaignsForTick` nay gọi `isSchedulerConnectivityError`, `supabaseClient.ts`
  nay import `./serverRequestLimiter`. Bài gốc `server-rest-request-reduction-smoke.cjs` đã sửa trong #877 (19/19). Sửa ở nhánh
  `claude/release-checks-limiter-harness`: `server-rest-smoke` chạy bài gốc (bỏ bản chép), bản chép session nạp `serverRequestLimiter.ts`
  thật, thêm `server-db-request-limiter-smoke` vào `CHECKS`; chạy lại bằng `--only` 4 bài: 4 đạt.
- `post-bump-rotation-smoke` (thiếu module `@electric-sql/pglite` trong `node_modules` của worktree), `repeat-runtime-e2e` (đọc
  `../akaAgentWebApp` cạnh worktree), `zalo-tag-fly-fuzz` (`../akaagentchatapi/node_modules/esbuild`), `send-exclusion-smoke-test`
  (`../akaAgentChatApi/...`): **môi trường máy build**, thiếu repo / module bên cạnh worktree; không chạm phần #877 đổi.

"Bài kiểm làm đổi tệp trong repo: `build-01.md`" là do sửa tài liệu này trong lúc bộ kiểm chạy, không phải bài kiểm.

## Cài lên VPS — 02/12/2026

Anh báo đã cài. Kiểm 12:55 VN qua RDP (lệnh chỉ đọc): tiến trình `akaAgent Zalo Server` chạy từ 12:53:16, `resources/version.txt` 11.1.1;
`server.log` 0,1 MB, `server.log.1` 111,5 MB (xoay vòng chạy đúng ở lần khởi động đầu); `[ServerHealth]` có trường mới, 12:54–12:55:
`inflight` 32–53, `dbActive` 28–48, `dbQueued` 0, `dbP99Ms` ~0,5 s, `connErr` 0; 330 kết nối Established / 292 Bound (đang nối lại tài khoản).
`edge_logs` theo IP VPS: tiến trình cũ ngừng gửi 12:43, gửi lại từ 12:52 (một lượt ngắn 12:49), 0 lần 4xx / 5xx. Từ ngoài: mở TCP 443 / 1433
0,01–0,03 s, `api.akaapp.vn` 0,05–0,18 s. Chưa qua cao điểm chiều.

## Giới hạn và việc tiếp theo

Chưa ký Authenticode. Đã cài lên VPS `103.153.72.222` (mục cuối) nhưng chưa qua giờ cao điểm: đọc `[ServerHealth]` lúc cao điểm
(`dbQueued`, `dbWaitMaxMs`, `inflight`, `connErr`) và `edge_logs` theo IP VPS để xác nhận hàng chờ chặn được lúc dồn request.
