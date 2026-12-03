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

## Chưa làm

- Chưa chạy thử trên Windows thật, chưa cài lên VPS, không phát hành (bộ cài có credential backend, chỉ cài trên VPS).
- Sau khi cài: kiểm `server.log` có `Engine journal synchronous=NORMAL`, so `journalMs` của `[ServerHealth]` giờ cao điểm với
  bảng trong audit 03/12.
