# Biên nhận build App Server 11.2.1 (03/12/2026)

Bản vá chỉ cho App Server; Desktop giữ 11.2.0. Gồm #893: nhật ký engine v2 trên VPS ghi với `synchronous = NORMAL`
(lý do và số liệu: [audit 03/12](../app-server-journal-sync-20261203/README.md)).

## Build

- Nhánh `claude/release-server-11.2.1`, commit `4f996cbb` (bump 11.2.0 → 11.2.1 trên `ba8eec32` của #893).
- `npm run build:server:win:private`: 10:02:09–10:03:02 VN, exit 0.
- `node scripts/staff-rls/verify-private-server-build.cjs dist-server/private/2026-12-03T03-02-10-005Z`: exit 0.
  - Bộ cài `akaAgent-Zalo-Server-Internal-Setup-11.2.1.exe`, 140.700.038 byte,
    sha256 `6eef13449a25ab727e7d2dd840d6c1252d232d4d313979c982634cf6060905bb`.
  - `windows_x64`, `installer_payload_parity`, `server_main_parity`, `git_ignored`,
    `existing_server_installers_unchanged`, `host_native_restored`: đạt; quét 5.916 file nguồn / output.
  - Lần chạy hậu kiểm đầu hỏng vì worktree chưa có `out/` (bản build Desktop mà bước quét cần). Chạy `npm run build` rồi
    hậu kiểm lại thì đạt.
- Trong `app.asar`: `package.json` 11.2.1, `version.txt` 11.2.1. Main có `AKA_AGENT_SERVER_JOURNAL_SYNC`,
  `Engine journal synchronous=`, cùng giới hạn request DB (`AKA_AGENT_SERVER_DB_MAX_CONCURRENCY`) và `dbQueueMax=` của 11.1.1.

## Đã cài lên VPS

Anh cài trưa 03/12/2026. Mình kiểm qua RDP lúc 12:07 VN:

- Exe `C:\Users\Administrator\AppData\Local\Programs\akaAgent Zalo Server\akaAgent Zalo Server.exe`, `resources\version.txt` = 11.2.1.
- Khởi động 12:05:21 VN, 4 tiến trình. Kết nối của akaAgent: Established 314, Bound 256.
- `server.log`: `2026-12-03T05:05:26.572Z [INFO] [akaAgent Zalo Server] Engine journal synchronous=NORMAL`.
- `[ServerHealth]` hai phút đầu, khi App Server còn đang bắt kịp việc sau khởi động; `fetch failed` = 0:

| Giờ VN | lagP50 / P99 | CPU App Server | CPU máy | dbReq | dbP50 | dbActive | dbQueued | connErr | journal | ms / lần ghi |
|---|---|---|---|---|---|---|---|---|---|---|
| 12:06 | 20 / 999 ms | 117% | 47% | 6.797 | 167 ms | 38 | 0 | 0 | 452 lần, 618 ms | 1,37 |
| 12:07 | 63 / 253 ms | 126% | 55% | 8.966 | 244 ms | 41 | 0 | 0 | 1.041 lần, 1.013 ms | 0,97 |

Sáng 03/12 (11.2.0, `FULL`), cùng mức CPU máy 47–60%: 15–23 ms mỗi lần ghi, 10–12,5 giây mỗi phút. Bản 11.2.1 còn khoảng 1 ms
mỗi lần ghi, 0,6–1 giây mỗi phút.

## Chưa làm

- Không phát hành: bộ cài có credential backend, chỉ cài trên VPS.
- Mới có hai phút sau khởi động; cần xem thêm `[ServerHealth]` qua một đợt cao điểm.
