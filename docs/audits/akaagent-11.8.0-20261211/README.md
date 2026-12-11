# Build akaAgent 11.8.0 — 11/12/2026

Yêu cầu của anh (11/12 tối): "sync code mới về đi, rồi check xem cần deploy hay build gì thì làm đi". Sau khi build, anh báo "đã phát hành app rồi".

Sau khi sync, phần mới so với bản đang chạy:
- akaAgent `dev_3`: #979 (Trợ lý aka trên Desktop, của dung688) và #978 (V759 / V760, chỉ SQL, đã apply 11/12).
- WebApp `dev_1`: #407 (API cho Trợ lý aka trên Desktop, Trợ lý aka nổi trên Web, thẻ app iPhone) và #406 (đổi bản iOS).

Lượt này chỉ build Desktop (Windows x64, macOS ARM64, macOS Intel) từ `dev_3` mới nhất. Lý do không deploy hay build thêm gì ở mục "Không deploy / không build". Số liệu đầy đủ ở [build-receipt.json](build-receipt.json).

## Kết quả build

| Bản | Tệp | Byte | SHA-256 |
|---|---|---|---|
| Windows x64 | `akaAgent-Setup-11.8.0.exe` | 154.242.256 | `f1687a4e41380c9d24aec2c4ce262a9597f2fb9a35c9787e7a980a2312f3f811` |
| macOS ARM64 | `akaAgent.dmg` | 183.668.321 | `4c648d95c253db4357f753bf7e0888c4b806a8f0542a00fe132b797a64d8a50b` |
| macOS Intel | `akaAgentIntel.dmg` | 190.839.508 | `91c6a0f47172a0e8d6bbf98812eeec130ffdbecd968bdaa528da0e8a35789cac` |

- **Nguồn:** worktree `release-11.8.0`, nhánh `codex/release-11.8.0` `0e8ad8aa`. Commit này chỉ đổi version 11.7.0 → 11.8.0, trên nền `dev_3` `73ed9cd3` (sau #978).
- **Thời gian build:** 21:51:45–21:55:07 VN. Đầu vào build (2.827 tệp) không đổi giữa trước và sau khi build.
- **Nơi lưu:** bộ cài ở `dist/build-11.8.0/`; bằng chứng ở `dist/build-11.8.0-work/`.
- **Phát hành:** đã phát hành.
  - Anh tải lên lúc 22:12:15–22:12:25 VN 11/12.
  - Feed của cả ba nền tảng trả 11.8.0. Ba bộ cài trên feed cùng số byte với bản build (chưa tải về để so sha256).
- **Chạy thử trước khi phát hành (đề nghị của #979):** phương án của #979 ([AKA_ASSISTANT_DESKTOP_PLAN.md](../../AKA_ASSISTANT_DESKTOP_PLAN.md) mục 3.3, 5) đề nghị chạy thử trên app thật với tổ chức 1 trước khi phát hành. Bản này mới kiểm bằng IPC giả trên Chromium, chưa chạy trong Electron thật với API thật.

## Mới so với 11.7.0

- **#979 (dung688)** — Trợ lý aka trong app Desktop:
  - Nút góc dưới phải, khung chat, Hẹn lịch, Cài đặt (hồ sơ doanh nghiệp, công tắc nhắc việc A1–A6), Ctrl+J (Mac ⌘J).
  - Thẻ "akaBiz đã có trên iPhone".
  - Nút ở cột Hành động đổi thành "Hỏi đáp".
  - Không có công tắc riêng: phát hành là mọi khách thấy. API trả `ai_assistant_not_ready` / `disabled` / `access_denied` thì nút chỉ còn Góp ý / Báo lỗi.
  - Gọi API Web `/api/aka-agent/desktop/v1/ai-assistant/*`. API này đã lên ở bản Web đang chạy: `ai-assistant/sync` trả 401 khi không đăng nhập.
- **#978** — V759 / V760 (Zalo 112 lúc tải tệp lên): chỉ SQL, tài liệu và bài kiểm, đã apply 11/12, không vào bộ cài.
- **#976, #977**: chỉ biên nhận và ghi chú.

## Không deploy / không build

- **App Server:** `server-graph.cjs` cho 0 / 301 tệp của gói Server đổi so với 11.7.0 (`b3a443c8`). VPS giữ App Server 11.7.0.
- **API / Web:** máy Web đã chạy `dev1-9c781a803cc3-20261211` (đúng đầu `dev_1`, gồm #407) từ 19:01 VN 11/12. Bản đó do người khác deploy. `/api/health` trả 200, và trang đang phục vụ có chữ của #407.
- **ChatApi:** `api` / `worker` chạy `dev-7b7f4b1-20261210`. Đầu `dev` là `c8dfc95`, chỉ khác bản đang chạy ở tài liệu. `zalo_runtime` giữ `dev-a342528-20261207`.
- **Chat Web:** chạy `chatweb-1df3e08-20261210`. Đầu `dev_1` là `d15a54c`, chỉ thêm tài liệu.
- **Migration:** mọi tệp `migration_v75x` / `v76x` trên `dev_3` đều đã có trong sổ, md5 trùng tệp. V758 (TikTok) cũng đã có trong sổ, nhưng code của nó chưa vào `dev_3`.

## Kiểm

- **Typecheck và hậu kiểm bộ cài:**
  - Hai typecheck sạch.
  - Hậu kiểm ba bộ cài đạt. 6 dấu mới của #979 có trong bản này và vắng trong 11.7.0 (giải nén từ `dist/build-11.7.0/akaAgent.dmg` ở `dist/build-11.8.0-work/base-11.7.0/`). Dấu của 11.4.0 → 11.7.0 cùng danh sách dấu cố định vẫn đủ.
- **Bộ kiểm rút gọn** `scripts/release-checks/run.cjs --base b3a443c8`, 3,3 phút:
  - 208 bài chạy: 201 đạt, 4 hỏng đã biết (danh sách `KNOWN`), 3 hỏng như các bản trước. Bỏ qua 36 bài: 33 vì bản này không đổi phần đó, 3 vì thiếu dữ liệu phát lại.
  - Ba bài hỏng như các bản trước giống hệt 11.4.0 → 11.7.0, cùng câu lỗi: `post-bump-fixes-smoke`, `result-actions-ui-smoke`, `sheet-sync-rows-smoke`.
- **Bài riêng của #979** (chưa có trong `checks.cjs`):
  - Hợp đồng bản chép từ WebApp `9c781a80`: 13 đạt. API Desktop: 6 đạt.
  - Giao diện Trợ lý aka: 22 đạt. Trong app (`App.tsx`): 16 đạt.
  - Trên Mac hai bài giao diện hỏng ở bước bấm `Control+j`, vì app dùng ⌘J trên Mac (`AkaAssistantHost.tsx` `IS_MAC`). Bản chép đổi thành `Meta+j` (`dist/build-11.8.0-work/patched-mac/`) thì đạt hết. Đây là lỗi của bài kiểm trên Mac, không phải lỗi app.
  - `run-campaign-diagnostics-ui-smoke.cjs` hỏng, kể cả khi sửa tên nút thành "Hỏi đáp". Trên `dev_3` trước #979 (`4db49df5`) bài này cũng hỏng ở đúng bước đó (menu không có mục "Chẩn đoán"), nên không do bản này. Chẩn đoán là phần đang ẩn.

## Giới hạn

- Windows chưa ký Authenticode, chưa cài / chạy trên Windows thật. Mac ký ad-hoc, chưa notarize.
- Chưa chạy Trợ lý aka trong Electron thật với API thật, chưa chạy luồng đăng nhập hay chiến dịch thật trên bộ cài.
