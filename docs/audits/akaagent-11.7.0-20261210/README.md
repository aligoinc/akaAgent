# Build akaAgent 11.7.0 — 10/12/2026

Yêu cầu của anh (10/12 tối): "sync code các repo về, kiểm tra task hôm nay…", sau đó "Deploy + build hết".

Migration hôm nay (V752–V757) đều đã apply trước đó: md5 trong sổ trùng với file. Vì vậy lượt này gồm:
- Deploy ChatApi `worker` và API Web (mục cuối).
- Build Desktop (Windows x64, macOS ARM64, macOS Intel) và App Server nội bộ, từ `dev_3` mới nhất.

Số liệu đầy đủ ở [build-receipt.json](build-receipt.json).

## Kết quả build

| Bản | Tệp | Byte | SHA-256 |
|---|---|---|---|
| Windows x64 | `akaAgent-Setup-11.7.0.exe` | 154.234.919 | `af482c5cd1b927a7baf2289bff84b7dfb72a7d700e984aab1940b307c0b2fd87` |
| macOS ARM64 | `akaAgent.dmg` | 183.567.843 | `247ddce6f01c85c2b543585fc40be5c5f3957611d622cc0cb867253d932d3ed6` |
| macOS Intel | `akaAgentIntel.dmg` | 190.771.360 | `f4af7ede854e36826b1856cdbcfe2c554b99512a364dfb6028048259432678c2` |
| App Server nội bộ | `akaAgent-Zalo-Server-Internal-Setup-11.7.0.exe` | 140.739.231 | `4e30cc9ce4281f51a6b7851ddbf730cca339e43d7e49bc754e0e3c69eaa9035f` |

- **Nguồn:** worktree `release-11.7.0`, nhánh `codex/release-11.7.0` `b3a443c8`. Commit này chỉ đổi version 11.6.0 → 11.7.0, trên nền `dev_3` `78d3b38f` (sau #975).
- **Thời gian build:** 21:39:34–21:44:42 VN. Đầu vào build (2.781 tệp) không đổi giữa trước và sau khi build.
- **Nơi lưu:**
  - Bộ cài Desktop: `dist/build-11.7.0/`.
  - App Server: `dist-server/` của repo chính, bản gốc ở `dist-server/private/2026-12-10T14-43-56-333Z/`.
  - Bằng chứng: `dist/build-11.7.0-work/`.
- **Phát hành:** đã phát hành.
  - Anh tải lên lúc 21:56:31–21:56:43 VN 10/12.
  - Feed của cả ba nền tảng trả 11.7.0. Ba bộ cài trên feed cùng số byte với bản build (chưa tải về để so sha256).
- **App Server trên VPS:**
  - VPS khởi động lại App Server lúc 21:56 VN: có đợt gọi `recover_server_zalo_running_state`, 353 lượt trong phút đó.
  - Từ 21:57, VPS gọi `aka_agent_engine_blocked_people_v1`. Chỉ bản 11.7.0 gọi hàm này, nên VPS đã chạy 11.7.0.
  - 0 lỗi 5xx.
- **Vì sao build lại App Server:** 17 / 301 tệp của gói Server đổi so với 11.6.0 (`34eca4fb`).
  - Phần chặn SĐT trong lõi engine và cổng Zalo (#969): VPS cần phần này để lọc sau bước tra số.
  - Bộ lập lịch và workflow engine của tìm data (#975).
  - `accountRepository` (#967), `listingPost` / `listingSource` (#973, #974).

## Mới so với 11.6.0

- **#975** — Tìm data Facebook:
  - Nguồn data tìm được ("Nguồn bài", bảng "Nguồn data", 9 cột Excel).
  - Tìm bài theo từ khóa trong từng group.
  - Tên group lấy từ trang (V752, V755–V757 đã apply 10/12).
- **#969** — Nhắn tin theo SĐT không gửi cho người mà tài khoản đã chặn:
  - Tầng 2 (lõi engine, sau bước tra số) và ô trong form.
  - V753 / V754 đã apply 10/12. Công tắc `campaign.skip_blocked_by_account` chưa có dòng nên đang bật.
- **#966, #967, #971, #973, #974** — Đăng tin BĐS:
  - AI dùng Haiku; tài khoản Website theo trang tạo ra ở trạng thái "chưa đăng nhập"; kiểm đăng nhập ngay khi tab chuyển trang.
  - Giao diện theo bản thiết kế, màn 6–8 và cột mục bên trái; tự bỏ SĐT; menu trái lăn được; tên ngắn ở cột "Giới hạn lượt".
  - **Chỉ tổ chức 1 thấy:** `web_post.campaigns` = `{"organizationIds":[1], …}` (đọc 10/12).
- Chỉ đổi tài liệu / biên nhận, không vào bộ cài: #965, #968, #970, #972.

## Kiểm

- **Typecheck và hậu kiểm bộ cài:**
  - Hai typecheck sạch.
  - Hậu kiểm ba bộ cài Desktop đạt. 26 dấu mới của #969 / #971 / #973–#975 có trong bản này và vắng trong 11.6.0 (giải nén từ `dist/build-11.6.0/akaAgent.dmg` ở `dist/build-11.7.0-work/base-11.6.0/`). Dấu của 11.4.0 → 11.6.0 cùng danh sách dấu cố định vẫn đủ.
  - App Server đạt `verify-private-server-build`.
- **Bộ kiểm rút gọn** `scripts/release-checks/run.cjs --base 34eca4fb`, 16,8 phút:
  - 234 bài chạy: 226 đạt, 4 hỏng đã biết (danh sách `KNOWN`), 4 hỏng như các bản trước. Bỏ qua 10 bài: 7 vì bản này không đổi phần đó, 3 vì thiếu dữ liệu phát lại.
  - Bốn bài hỏng như các bản trước giống hệt 11.4.0 → 11.6.0, cùng câu lỗi: `post-bump-fixes-smoke`, `result-actions-ui-smoke`, `sheet-sync-rows-smoke`, `schedule-fixes-sim` (đúng 2 ca cũ).
  - `fb-v572-smoke` quá giờ khi chạy song song, chạy một mình thì đạt.
  - `account-actions-smoke` và `limit-progress-smoke` đạt: bài kiểm đã được vá ở #974.
- **Bài riêng của hôm nay** (chưa có trong `checks.cjs`), đều đạt:
  - V752 11, V753 61, V754 11 nhóm, V755 17 nhóm, V756 5, V757 7.
  - Block nguồn data 13, ghi nguồn trên Desktop 9, giao diện Nhóm data 4.
  - Đăng tin BĐS: logic 258, bộ chạy 145, form 12 nhóm, danh sách chiến dịch 5 nhóm, trang Tài khoản 9 nhóm, kiểm đăng nhập tab 14.
  - Lần chạy đầu V753 hỏng ở phần đo tốc độ (3,1 ms so với ngưỡng 2 ms) vì lúc đó máy đang build. Chạy lại khi máy rảnh: 61/61.

## Deploy cùng lượt (10/12/2026 tối)

- **API Web** — `dev_1` `e1b98154`:
  - Gồm #403 (ô chặn SĐT), #404 (tên ngắn cột Giới hạn lượt), #405 (nguồn data, Web / API) và #402 của dung688 (Hội thoại iOS nhanh hơn, phía API).
  - Kiểm: typecheck, 3.260 bài API, build, không còn chỗ gọi backend cũ.
  - Image `web-e1b98154-20261210@sha256:8785549207e5b14992c77e6dc701374de8fc6dd938a49a9c9688f63d54a738a1`, deploy 21:41:35–21:42:00 VN.
  - `/api/health` trả 200, file giao diện đang phục vụ (`index-DLOM-Ss7.js`) trùng với bản build.
  - Gỡ: `dev1-8f78ac5e-20261210@sha256:10e32ef8…`.
- **ChatApi `worker`** — image `dev-7b7f4b1-20261210@sha256:1a30a497a7cbd13b7429a4faa206a81a23e994597a1fa2c40a81372860f8a4c0`, là image mà `api` đang chạy:
  - Từ `7b7f4b1` tới đầu `dev` (`c8dfc95`) chỉ đổi tài liệu.
  - Thêm #262 (cổng Fly chặn SĐT), #264, #267 so với bản worker cũ `a15e02c`.
  - `npm run verify` trên `7b7f4b1`: 295 tệp / 3.944 bài đạt.
  - Thao tác: SIGTERM Node lúc 21:44:23, máy dừng 21:44:27, `--skip-start`, bật lại 21:44:38.
  - Lượt Fly cuối trước khi dừng lúc 21:44:03, lượt đầu sau khi bật lúc 21:45:36. Sau đó 45 lượt, 0 lượt mở quá 3 phút, 0 lệnh "không rõ kết quả".
  - Gỡ: `dev-a15e02c-20261210@sha256:d2b64b7f…`.
- **Không đổi:**
  - `zalo_runtime` giữ `dev-a342528-20261207`. Gói runtime chỉ đổi `messageSync` cho đồng bộ fanpage, mà phần đó chạy ở `api` / `worker`.
  - Chat Web đã ở `1df3e08`; sau đó `dev_1` chỉ thêm tài liệu.

## Giới hạn

- Windows chưa ký Authenticode, chưa cài / chạy trên Windows thật. Mac ký ad-hoc, chưa notarize.
- Chưa chạy luồng đăng nhập, chiến dịch hay Facebook / Zalo thật trên bộ cài.
- Chưa phát hành iOS: phần iOS của #402 / #403 chưa tới máy khách.
