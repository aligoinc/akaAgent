# Build akaAgent 12.0.0 + deploy Web/API, ChatApi `api`, Chat Web — 14/12/2026

Yêu cầu của anh: "sync code mới về rồi bắt đầu build deploy đi" (19:10 VN 14/12). Sau khi build xong 11.10.0, anh bảo "build lại đi 12.0.0" (khoảng 19:45 VN). Bản 11.10.0 bỏ, không phát hành: nhánh `codex/release-11.10.0` (`daed443d`, chưa đẩy) đã xoá, bộ cài cũ đổi tên thư mục thành `dist/build-11.10.0-bo-thay-bang-12.0.0/`.

Sau khi sync, phần mới so với bản đang chạy:
- akaAgent `dev_3` (`2f8e1023`): #995–#1018. Có code app ở #997, #1000, #1001, #1004, #1006, #1007, #1008, #1010, #1012, #1013, #1014, #1015, #1016; các PR khác chỉ SQL (đã apply) hoặc tài liệu. Lõi engine (`packages/campaign-engine`) không đổi.
- WebApp `dev_1` (`f71647a1`): #413–#418 chưa deploy (máy Web chạy `dev1-c5a21e24e7da-20261214` từ 07:47 VN).
- ChatApi `dev` (`5dde892`): #273 (dung688, 13/12) chưa lên `api`. `worker` / `zalo_runtime` đã chạy `e6ac80c`, phần còn lại của `dev` chỉ tài liệu.
- Chat Web `dev_1` (`c461efa`): #126 (dung688, 13/12) chưa deploy.

Lượt này: build Desktop 12.0.0 (Windows x64, macOS ARM64, macOS Intel), deploy Web/API, ChatApi `api`, Chat Web. Không build App Server, không phát hành iOS. Số liệu ở [build-receipt.json](build-receipt.json).

## Kết quả build

| Bản | Tệp | Byte | SHA-256 |
|---|---|---|---|
| Windows x64 | `akaAgent-Setup-12.0.0.exe` | 154.281.255 | `e755904139eba271a59bda1b5cd11ed3a2783b46640d845bd7094b7f73171577` |
| macOS ARM64 | `akaAgent.dmg` | 183.746.588 | `fe913c86068933c28f4fde2136c315879d9a15acf9037fb0cdbfe09d23d6cbed` |
| macOS Intel | `akaAgentIntel.dmg` | 190.943.997 | `ddaa9d8cf519bb6973ee2e7ec118d6625c33bbe68f945787706eb86ad6624b47` |

- **Nguồn:** worktree `release-12.0.0`, nhánh `codex/release-12.0.0` `55838862`. Commit này chỉ đổi version 11.9.0 → 12.0.0, trên nền `dev_3` `2f8e1023` (sau #1018).
- **Thời gian build:** 19:49:13–19:54:17 VN. Đầu vào build (3.064 tệp) không đổi giữa trước và sau khi build.
- **Nơi lưu:** bộ cài ở `dist/build-12.0.0/`; bằng chứng ở `dist/build-12.0.0-work/`.
- **Số phiên bản:** bộ cập nhật so từng phần bằng số (`compareVersions` trong `src/main/services/updater.ts`), nên 12.0.0 > 11.9.0 với mọi bản đang cài.
- **Phát hành:** đã phát hành.
  - Anh tải lên lúc 19:57:12–19:57:28 VN 14/12, rồi báo "đã phát hành".
  - Feed của cả ba nền tảng trả 12.0.0. Ba bộ cài trên feed cùng số byte với bản build (chưa tải về để so sha256).

## Mới so với 11.9.0

- **TikTok Comment seeding** (#997, #1000, #1001, #1014): loại chiến dịch mới, chỉ hiện khi bật `tiktok.campaigns`; khung comment báo lỗi thì mở lại video thử thêm một lần (V781); comment bị TikTok ẩn báo TT14 (V793).
- **Bot từ khoá cho tin nhắn TikTok** (#1008, V782) và **Bot sự kiện TikTok** tự trả lời comment mới (#1010, #1012, #1013, V788–V792).
- **Chọn khách hàng cũ cho Nhắn tin theo SĐT** (#1004 của dung688, #1006, #1007; V780, V791).
- **#1015**: trang Web nhúng trong Desktop (Quy trình, Bot sự kiện) đọc mã nhân viên ở `me.staff.id`; trước đó báo "Phiên … không khớp tài khoản akaAgent" với mọi khách từ 10.5.0.
- **#1016** (dung688): lọc / sắp xếp cột tài khoản và danh sách chiến dịch trên Desktop (V785, đã apply 18:21 VN 14/12; DB chưa có V785 thì ô Sắp xếp khoá).
- **#998, #1003, #1005, #951, #1017**: chỉ SQL (V779, V783, V784, V734, V794, đều đã apply) hoặc tài liệu.

**App Server không build.** Các tệp của gói App Server đổi so với 11.9.0 đều là phần TikTok / Website (chỉ chạy trên Desktop), refactor `runWeb` của `desktopEngineRunner`, cỡ lô ghi data của Nhắn tin theo SĐT (đường Desktop) và phần đọc danh sách cho giao diện Desktop (#1016), nên cách chạy Zalo Server không đổi.

## Deploy

- **Web/API** (`aka-agent-web-app`, máy `48ee749f357398`):
  - `dev_1` `f71647a1` (#413–#418: khách cũ cho Nhắn tin theo SĐT, Bot sự kiện TikTok, đổi tên app iOS).
  - Kiểm: typecheck control-api, campaign-core, api, web đạt; test control-api 1.246, api 3.367 (19 bỏ qua), web 1.920 (1 bỏ qua) đạt.
  - Image `web-f71647a1-20261214@sha256:1b022bd0c778fc240a5a77ac7d0de632c53cc01fa1d82128b3f297c8df14d3f2`, dựng trên máy dựng Fly từ `git archive`. Deploy 19:26:07–19:26:32 VN (v180), health 200.
  - Sau deploy tới 19:39: 0 lỗi 5xx từ API Web, p50 REST giữ ~50 ms.
  - Gỡ: `dev1-c5a21e24e7da-20261214` (v179).
- **ChatApi `api`** (máy `7845747fe073e8`):
  - `dev` `5dde892` (#273: thông báo kèm mã tài khoản, mã người gửi trong hội thoại; chỉ đọc cột có sẵn, không migration). `npm run verify`: 3.947 đạt, 52 bỏ qua.
  - Image `dev-5dde892-20261214@sha256:93e6a9d506e5669fb4ff34c2258df4a10e57da550a544aa92dc50ddf6b4401e8`. `fly machine update` 19:34:06–19:34:22 VN. `worker` / `zalo_runtime` giữ `dev-e6ac80c-20261213`.
  - Sau deploy: lượt engine Fly chạy liên tục (301 lượt 19:34–19:39), 0 lệnh `command_result_unknown`, 0 lượt mở quá 3 phút (lượt 4435573 mở từ 19:33 đóng `reported` lúc 19:39, đúng khoảng chờ 6 phút gửi lại chữ của V769).
  - Gỡ: `dev-7b7f4b1-20261210`.
- **Chat Web** (`aka-agent-chat-web`, máy `7847d95cd4ddd8`):
  - `dev_1` `c461efa` (#126: cài đặt báo tin từng tài khoản, giờ ở cuối chuỗi tin). `node --test tests/*.test.mjs` ở checkout ChatWeb (`c461efa`): 1.048 đạt.
  - Image `chatweb-c461efa-20261214@sha256:c989eb1603b730bb97dc719a841d18e6967538c4ec6f167807a1c31ae0071d8e`. `fly machine update` 19:36:23–19:37:08 VN, trang trả 200.
  - Gỡ: `chatweb-1df3e08-20261210`.
- **Migration:** mọi migration trên `dev_3` đều có trong sổ. md5 trùng tệp, trừ V794 (dung688, chỉ DB, sổ lưu bản khác tệp trên `dev_3`; không ảnh hưởng bản Desktop). V768 đã gỡ 12/12, V771 của dung688 chưa merge. V786 / V787 nằm trên nhánh của dung688, chưa vào `dev_3`.

## Kiểm

- **Typecheck và hậu kiểm bộ cài:** hai typecheck sạch; hậu kiểm ba bộ cài đạt. Dấu mới của #997, #1004, #1007, #1008, #1010, #1014, #1016 có trong bản này và vắng trong 11.9.0 (app.asar Mac ARM64 của worktree `release-11.9.0`, dmg `ccba9c54…`, ở `dist/build-12.0.0-work/base-11.9.0/`); dấu của 11.4.0 → 11.9.0 vẫn đủ. #1015 không tự sinh dấu (câu thêm quá ngắn), đã kiểm tay: `out/main/index.js` có `me.staff?.id ?? me.id`.
- **Bộ kiểm đầy đủ** (bản x.0.0) `scripts/release-checks/run.cjs --base dcf12fa5`: 18,6 phút: 241 bài chạy, 233 đạt, 4 hỏng đã biết, 4 hỏng ngoài danh sách đều đã giải thích. Bỏ qua 3 bài thiếu dữ liệu phát lại.
  - `post-bump-fixes-smoke`, `sheet-sync-rows-smoke`: hỏng giống hệt 11.4.0 → 11.9.0.
  - `schedule-fixes-sim` (2 ca weekly / monthly bỏ tích "hôm sau tiếp tục", `stop=0`): chạy lại trên code 11.9.0 (worktree `release-11.9.0`) lúc 20:2x VN cũng hỏng y hệt, không do bản này.
  - `server-rest-smoke`: bài kiểm dựng lại `runAccountCampaignQueue` trong VM mà chưa khai hàm `isTiktokPlatform` mới của #997 (`ReferenceError`). Bản chép khai thêm hàm này (`dist/build-12.0.0-work/patched-server-rest/`) đạt 19/19.
- Lần build 11.10.0 trước đó (cùng code trừ #1016–#1018): hậu kiểm ba bộ cài đạt; bộ kiểm dừng giữa chừng khi anh đổi sang 12.0.0.

## Giới hạn

- Windows chưa ký Authenticode, chưa cài / chạy trên Windows thật. Mac ký ad-hoc, chưa notarize.
- Chưa chạy luồng đăng nhập hay chiến dịch thật trên bộ cài.
- iOS chưa phát hành: `dev_1` có đổi tên app thành akaBiz (#413) và chọn khách cũ (#414, #416); 1.7.0 (32) đã gửi Apple từ 13/12.
