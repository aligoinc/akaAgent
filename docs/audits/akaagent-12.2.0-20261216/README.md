# Build akaAgent 12.2.0 + App Server, deploy Web/API, ChatApi `api` / `worker` — 16/12/2026

Yêu cầu của anh: "deploy build hết đi" (19:10 VN 16/12), sau khi rà việc trên máy hôm nay.

## Rà việc trên máy trước khi build

- **Các phiên hôm nay:** mọi nhánh mình đẩy đã merge (akaAgent #1031–#1035, ChatApi #278). Không worktree nào còn commit chưa vào `dev_3`.
- **Checkout chính akaAgent:** vẫn chỉ còn bản thử trình duyệt antidetect từ 14/12 chưa commit; ghi chú CLAUDE.md trên máy đều là bản cũ hơn `dev_3`. Không đưa vào bản này.
- **Migration:** V800 (p1–p3), V801, V802, V803 trên `dev_3` đều có trong sổ, md5 trùng tệp. ChatApi, CRM không có migration mới.

## Kết quả build

| Bản | Tệp | Byte | SHA-256 |
|---|---|---|---|
| Windows x64 | `akaAgent-Setup-12.2.0.exe` | 154.326.371 | `20af0a70558b85f04111b06513b7f6511d9108aded8055230c77ae77cbf766a0` |
| macOS ARM64 | `akaAgent.dmg` | 183.789.417 | `c14d3ce52bd335d72bc8dc1efbfbf749b2fd3d49ce1ce752f573fe82516adb1f` |
| macOS Intel | `akaAgentIntel.dmg` | 190.962.683 | `062e8b0be839a253b413fbaf2cd24a92e5b748e2d9108867070718bd25a3a2de` |
| App Server (nội bộ) | `akaAgent-Zalo-Server-Internal-Setup-12.2.0.exe` | 140.748.282 | `a1d5b2b39768d9e9462ebf28f5a3fdf1331b71ba96d519c252dd6be248a1de27` |

- **Nguồn:**
  - Worktree `release-12.2.0`, nhánh `codex/release-12.2.0` `ab36772f`.
  - Commit này chỉ đổi version 12.1.0 → 12.2.0, trên nền `dev_3` `5419aa6a` (sau #1035).
- **Thời gian build:** Desktop 19:13:18–19:19:30 VN, App Server 19:19:30–19:20:45 VN.
  - Đầu vào build (3.158 tệp) không đổi giữa trước và sau khi build.
- **Nơi lưu:**
  - Bộ cài Desktop ở `dist/build-12.2.0/`.
  - App Server ở `dist-server/`; bản gốc và `verification.json` ở `dist-server/private/2026-12-16T12-19-30-688Z/`.
  - Bằng chứng ở `dist/build-12.2.0-work/`.
- **Phát hành:** Desktop đã phát hành, App Server đã cài VPS (anh báo "đã phát hành app desktop và server rồi").
  - Bộ cài Desktop tải lên lúc 19:52:45–19:52:59 VN 16/12. Feed cả ba nền tảng trả 12.2.0, ba bộ cài trên feed cùng số byte với bản build (chưa tải về để so sha256).
  - App Server trên VPS khởi động lại lúc 19:54 VN (328 lượt `recover_server_zalo_running_state` của tiến trình cũ), tiến trình mới nối lại tài khoản 19:55–19:57 (~1.130 lượt `aka_agent_claim_account_operation`). 0 lỗi 5xx; số request sau đó (3.500–5.000 / phút) như trước khi cài. Bản 12.2.0 không có hành vi mới nào trên Zalo Server để đối chiếu, nên chỉ kiểm được lần khởi động lại khớp giờ anh cài.
  - Engine `server` chạy lại từ 19:55, 1 lượt RUN01 lúc chuyển, 0 lượt mở quá 3 phút.
  - Lúc nạp lại phiên, 25 tài khoản Server / 24 tổ chức bị hạ "chưa đăng nhập" ("Đăng nhập thất bại"). 5 tài khoản có chạy chiến dịch trong 24 giờ trước, khách cần quét QR lại: 7770 (tổ chức 1512, 1 chiến dịch đang chờ), 8434 (tổ chức 1616, 1 chiến dịch đang chờ), 12600 (tổ chức 1137, 1 chiến dịch đang chờ), 10811 (tổ chức 1533), 11349 (tổ chức 1837).

## Mới so với 12.1.0

- **#1031:** hộp thư Page lấy mã cuộc trò chuyện do tài khoản khác trên cùng máy đã quét.
- **#1032, #1034:** chiến dịch "TikTok - Gửi tin nhắn đến tài khoản" (V800, V803 đã apply), chỉ chạy trên Desktop khi tổ chức nằm trong `tiktok.campaigns`.
- **#1033:** công tắc máy chủ dữ liệu cho Desktop + khoá máy chủ để chuyển Supabase sang Việt Nam (V801, V802 đã apply; `desktop.server.target` = `cloud`).
- **#1030, #1035:** chỉ tài liệu.

**App Server có build** (24 tệp trong gói đổi so với 12.1.0), nhưng không tệp nào chạm đường gửi Zalo Server:
- TikTok (#1032, #1034) và hộp thư Page (#1031) chỉ chạy trên Desktop.
- Phần đổi trong lõi engine (`runUnit.ts`, `progress.ts`) chỉ áp cho chiến dịch chạy theo workflow (Facebook / TikTok).
- Công tắc máy chủ (#1033): App Server không đọc, vẫn nối Supabase cloud. Ở đêm chuyển máy chủ, phải đổi `SUPABASE_URL` của App Server bằng tay (`docs/DESKTOP_SERVER_SWITCH.md`).

## Deploy

- **ChatApi `api` + `worker`:**
  - Nguồn: `dev` `b5f73dd`.
    - #275 (dung688): khu ghim của trang hộp thư cho app iOS.
    - #276 (dung688): kết bạn trong màn chat iOS (đồng ý / từ chối).
    - #278: lõi TikTok - Nhắn tin chép từ akaAgent `dev_3`.
    - #277: chỉ tài liệu.
  - Bảng / cột mà code mới dùng đều đã có trên DB (`chat_zalo_conversation.pinned_at`, `chat_zalo_friend_event`, `chat_zalo_friend_list_entry`); không migration.
  - Kiểm: `npm run verify` 4.161 đạt, 52 bỏ qua.
  - Image `dev-b5f73dd-20261216@sha256:677b9f5e3932617bde440bce20188f07e9d51d606941ea176649dfd35aa42f92`, dựng trên máy dựng Fly từ `git archive`.
  - `api` 19:20:51–19:21:08 VN.
  - `worker`: SIGTERM Node 19:21:25, dừng 19:21:33, `--skip-start` rồi bật 19:21:44.
  - `zalo_runtime` giữ `dev-e6ac80c-20261213`: `runtime-protocol`, `zalo-zca-adapter`, `apps/zalo-server-runtime` không đổi.
  - Sau deploy (tới 19:42 VN): 911 lượt engine Fly, 0 lượt mở quá 3 phút, log không có lỗi.
    - 5 lượt RUN01 lúc dừng `worker` (data về hàng đợi).
    - 1 lệnh chiến dịch đang chạy dở lúc `api` khởi động lại thành "không rõ kết quả", không tự gửi lại; như các lần đổi `api` trước.
  - Gỡ: `api` / `worker` về `dev-4ebe06d-20261215@sha256:f1d6f51b…`.
- **Web/API** (`aka-agent-web-app`, máy `48ee749f357398`):
  - `dev_1` `7d73e140`: #424 (hàng hội thoại ghim iOS), #425 (kết bạn trong màn hội thoại iOS; API mở thêm đường `/tools/accept-friend-request`, `/tools/reject-friend-request`), #426 tài liệu; đều của dung688.
  - Kiểm: typecheck control-api / api / web đạt; test control-api 1.282, api 3.397 (19 bỏ qua).
  - Image `web-7d73e140-20261216@sha256:3735c7701c990bb153c6b45466d9f23fec14f894a9b40e9d753de42fe01b5e0a`.
    - Tệp JS chính `index-D_nhbpdL.js` 1.917.404 byte, trùng bản đang chạy (giao diện Web không đổi, chỉ API đổi).
  - Deploy 19:21:52–19:22:28 VN (v185), health 200, log không có lỗi.
  - Gỡ: `web-beb6fe39-20261215-233455` (v184).
- **Chat Web:** không deploy. `dev_1` `4253990` chỉ đổi `AGENTS.md`, `CLAUDE.md`; máy vẫn chạy `chatweb-e33ec2a-20261215`.
- **iOS:** #424, #425 là màn iOS; chưa phát hành app (cần bản App Store mới).

## Kiểm

- **Typecheck và hậu kiểm:**
  - Hai typecheck sạch; hậu kiểm ba bộ cài Desktop đạt.
  - Dấu mới của #1031–#1034 có trong bản này và vắng trong 12.1.0 (app.asar Mac ARM64 của worktree `release-12.1.0`, dmg `87e3bcbd…`, ở `dist/build-12.2.0-work/base-12.1.0/`).
  - Dấu của 11.4.0 → 12.1.0 vẫn đủ.
  - App Server: `scripts/staff-rls/verify-private-server-build.cjs` đạt.
- **Bộ kiểm** `scripts/release-checks/run.cjs --base bdaeb4f0`:
  - 13,7 phút: 220 đạt, 4 hỏng đã biết, 9 hỏng ngoài danh sách, đều đã giải thích.
  - Bỏ qua 8 bài không đổi, 3 bài thiếu dữ liệu.
  - Giống 12.1.0: `post-bump-fixes-smoke`, `sheet-sync-rows-smoke`, `schedule-fixes-sim` (cùng chữ ký lỗi); `server-rest-smoke` (bài kiểm chưa khai `isTiktokPlatform`, bản chép `dist/build-12.2.0-work/patched-server-rest/` đạt 19/19).
  - `fb-v684-smoke`: chạy riêng đạt 25/25 (chập chờn khi máy bận).
  - `session-clock-skew-smoke`: bản chép của bộ kiểm chưa khai `./serverTarget` (#1033); khai thêm thì đạt 15/15.
  - `account-actions-smoke`, `limit-progress-smoke`: bài kiểm chưa khai `./tiktokMessage` (#1032); bản chép khai thêm thì đạt.
  - `repeat-scheduler-smoke`: `src/shared/campaignRepeat.ts` khác bản WebApp `packages/control-api/src/campaignRepeat.ts` vì #1032 thêm `tiktok_message` mà WebApp chưa chép lại. Bỏ bước so với WebApp thì 28/28 đạt. Không ảnh hưởng lúc chạy (TikTok - Nhắn tin không có trên Web), nhưng lần sửa hợp đồng này cần chép sang WebApp.

## Giới hạn

- Windows chưa ký Authenticode, chưa cài / chạy trên Windows thật. Mac ký ad-hoc, chưa notarize.
- App Server chưa chạy trên Windows thật.
- Chưa chạy luồng đăng nhập hay chiến dịch thật trên bộ cài.
- Các bản chép bài kiểm chỉ nằm ở `dist/build-12.2.0-work/`, chưa sửa trong repo.
