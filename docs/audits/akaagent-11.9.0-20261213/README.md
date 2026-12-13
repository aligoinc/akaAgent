# Build akaAgent 11.9.0 + deploy ChatApi — 13/12/2026

Yêu cầu của anh (00:0x VN 13/12): "sync code mới về rồi deploy build đi". Giữa chừng anh bảo "merge #271 luôn ko cần chờ CI". Sau khi build, anh báo "đã phát hành app rồi".

Sau khi sync, phần mới so với bản đang chạy:
- akaAgent `dev_3` (`41977527`): #982–#994. Có code app ở #987, #988, #989, #991, #993 (và lõi engine); các PR khác chỉ SQL (đã apply) hoặc tài liệu.
- ChatApi `dev`: #269 (HTTP 5xx lúc tải ảnh lên, gửi lại chữ Z127) và #270 (dọn sự kiện gốc runtime) chưa deploy; lõi engine thiếu phần lõi của #991 (V770).
- WebApp `dev_1` (`5f0a1132`): chỉ phần tối ưu iOS (Codex, gộp thẳng, không PR). Chat Web `dev_1`: chỉ tài liệu.

Lượt này: build Desktop 11.9.0 (Windows x64, macOS ARM64, macOS Intel) + App Server nội bộ 11.9.0, chép lõi engine sang ChatApi (#271) rồi deploy `zalo_runtime` + `worker`. Số liệu ở [build-receipt.json](build-receipt.json).

## Kết quả build

| Bản | Tệp | Byte | SHA-256 |
|---|---|---|---|
| Windows x64 | `akaAgent-Setup-11.9.0.exe` | 154.247.600 | `ef68e4bb3f371d632dceb81d2b57c1e2f2744a8441c6c6d393f59484d740ee9c` |
| macOS ARM64 | `akaAgent.dmg` | 183.678.662 | `ccba9c54b14eb0ed86d46fc6ff93d46ab3c63110cb0f3b1c7b9f9873b62c7526` |
| macOS Intel | `akaAgentIntel.dmg` | 190.859.613 | `acd3c5b01fa60beb63904eb84d5c52b05f3bfe48e056a2a189196869fb1723e8` |
| App Server (Windows x64, nội bộ) | `akaAgent-Zalo-Server-Internal-Setup-11.9.0.exe` | 140.747.481 | `56e22a32db29fda5f5ad462ed6e85ec6fbe3c8fa0fd558195ec255aed0278a2e` |

- **Nguồn:** worktree `release-11.9.0`, nhánh `codex/release-11.9.0` `dcf12fa5`. Commit này chỉ đổi version 11.8.0 → 11.9.0, trên nền `dev_3` `41977527` (sau #994).
- **Thời gian build:** 00:11:37–00:19:32 VN. Đầu vào build (2.880 tệp) không đổi giữa trước và sau khi build.
- **Nơi lưu:** bộ cài Desktop ở `dist/build-11.9.0/`, App Server ở `dist-server/`; bằng chứng ở `dist/build-11.9.0-work/`.
- **Phát hành:** đã phát hành.
  - Anh tải lên lúc 00:25:08–00:25:33 VN 13/12.
  - Feed của cả ba nền tảng trả 11.9.0. Ba bộ cài trên feed cùng số byte với bản build (chưa tải về để so sha256).
  - App Server 11.9.0 đã cài lên VPS: anh báo "app server cài rồi", App Server khởi động lại 00:29–00:31 VN 13/12 (xem mục "Cài App Server lên VPS").

## Mới so với 11.8.0

- **#988** — V769: HTTP 5xx lúc tải ảnh / tệp lên Zalo thì người nhận về hàng đợi (chưa gửi); người lạ nhận ảnh mà thiếu chữ (Z127) thì chờ 6 phút rồi gửi lại riêng phần chữ.
- **#991** — V770: Zalo giới hạn đọc hồ sơ lúc kiểm loại trừ gửi thì nghỉ rồi tự chạy tiếp; bỏ cảnh báo thiếu Zalo global ID khi khách không cần biết.
- **#987, #989 (dung688), #993** — hộp thư Page: xác minh người nhận trước khi gửi, chờ kết quả tìm khách, báo đúng nguyên nhân lỗi, ảnh lỗi theo câu đã duyệt.
- **#982–#986, #992, #990, #994**: chỉ SQL (V761–V766, đều đã apply 12/12), tài liệu hoặc bài kiểm.

App Server build lại vì `server-graph.cjs` cho 16 / 302 tệp của gói App Server đổi so với 11.7.0 (`b3a443c8`, bản đang ở VPS): lõi engine, `desktopEngineRunner` / `desktopZaloPort` / `campaignMediaExecution`, `campaignScheduler`.

## Deploy

- **ChatApi:**
  - Lõi engine chép từ `41977527` qua aligoinc/akaAgentChatApi#271, merge `dev` `e6ac80c` lúc 00:23 VN (không chờ CI theo yêu cầu). `npm run verify` trên máy: 3.991 đạt, 1 bài đo thời gian (`runtimeBridge.test.ts`) hỏng lúc máy đang build, chạy riêng 3/3 đạt.
  - Image `dev-e6ac80c-20261213@sha256:53ec729a77254407979d3b8b8daec33116d853b30a73cb1de930fe7707498155`.
  - SIGTERM Node `worker` 00:25:40 (`stopped` 00:25:48) → `zalo_runtime` 00:25:51–00:26:12 → `worker` `--skip-start` 00:27:08, bật 00:27:19. `api` giữ `dev-7b7f4b1-20261210`.
  - Lượt engine Fly đầu sau khi bật: 00:28:45 (chiến dịch Fly ngừng khoảng 3 phút). Tới 00:37: 105 lượt, 0 lệnh `command_result_unknown`, 0 lượt treo.
  - `worker` mới: `cleanup.deleted` 2.000, không lỗi (bản cũ báo 57014 mỗi phút).
  - 6 tài khoản Server bị hạ "chưa đăng nhập" lúc 00:34 sau khi runtime khởi động lại (5 của tổ chức 2314, 1 của 2167), giống lần khởi động runtime 17/11; khách cần quét QR lại.
  - Gỡ: `zalo_runtime` về `dev-a342528-20261207@sha256:10f371bf…`, `worker` về `dev-7b7f4b1-20261210@sha256:1a30a497…`.
- **Web, Chat Web:** không deploy (lý do ở trên).
- **Migration:** V761–V777 trên `dev_3` đều có trong sổ, md5 trùng tệp, trừ V768 (đã gỡ 12/12) và V771 (của dung688, chưa apply; không thuộc lượt này).

## Cài App Server lên VPS

Theo `edge_logs` từ IP VPS `103.153.72.222` (anh tự cài, chưa xem `version.txt` hay `server.log` trên VPS):
- 00:29–00:31 VN: đợt `recover_server_zalo_running_state` (682 lượt) và nạp lại phiên `aka_agent_claim_account_operation` (1.165 lượt); 1 lỗi 5xx lúc khởi động.
- Engine nhận lượt lại từ 00:31. 33 lượt đang chạy lúc tắt đều đóng có báo kết quả; không lượt nào mở quá 3 phút. 00:31–01:03: 69 lượt (30 phút trước đó: 98 lượt), lỗi duy nhất Z127.
- 44 tài khoản Server ở 40 tổ chức đang "đã đăng nhập" bị hạ "chưa đăng nhập" ("Đăng nhập thất bại") lúc nạp lại phiên. 7 tài khoản có chạy chiến dịch trong 24 giờ trước, không tài khoản nào trong 3 giờ trước; phần lớn có lẽ là phiên đã chết từ trước. Khách cần quét QR lại. 01:03 VN còn 2.035 tài khoản Server đăng nhập.
- Cùng đêm, runtime Fly khởi động lại lúc 00:26 làm 10 tài khoản trên Fly (tổ chức 2314, 2167) bị hạ tương tự.

## Kiểm

- **Typecheck và hậu kiểm bộ cài:** hai typecheck sạch; hậu kiểm ba bộ cài Desktop đạt. 15 dấu mới (#987, #988, #989, #991, #993) có trong bản này và vắng trong 11.8.0 (app.asar Mac ARM64 của worktree `release-11.8.0`, dmg `4c648d95…`, ở `dist/build-11.9.0-work/base-11.8.0/`); dấu của 11.4.0 → 11.8.0 vẫn đủ. App Server: `verify-private-server-build.cjs` đạt.
- **Bộ kiểm rút gọn** `scripts/release-checks/run.cjs --base 0e8ad8aa`, 15,1 phút: 232 bài chạy, 224 đạt, 4 hỏng đã biết, 4 hỏng ngoài danh sách. Bỏ qua 12 bài (9 vì không đổi, 3 vì thiếu dữ liệu phát lại).
  - `post-bump-fixes-smoke`, `sheet-sync-rows-smoke`: hỏng giống hệt 11.4.0 → 11.8.0.
  - `schedule-fixes-sim` (2 ca weekly / monthly bỏ tích "hôm sau tiếp tục" có giờ dừng) và `multi-slot-v585-smoke` (`not_due` thay vì `no_target`): chạy lại trên code 11.8.0 (`0ea5c80a`) lúc 00:37 VN cũng hỏng y hệt, nên do giờ chạy (sau 00:00), không do bản này.

## Giới hạn

- Windows chưa ký Authenticode, chưa cài / chạy trên Windows thật. Mac ký ad-hoc, chưa notarize.
- Chưa chạy luồng đăng nhập hay chiến dịch thật trên bộ cài. Chưa thử trên Zalo thật phần gửi lại chữ Z127 và HTTP 5xx trên Fly.
