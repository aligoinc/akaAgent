# Build akaAgent 11.4.0 — 07/12/2026

Anh yêu cầu "bây giờ build trước app desktop và app server đi" (07/12, sau khi sync code các repo): build Desktop (Windows x64, macOS ARM64,
macOS Intel) và App Server nội bộ từ `dev_3` mới nhất. Số liệu đầy đủ ở [build-receipt.json](build-receipt.json).

## Kết quả build

| Bản | Tệp | Byte | SHA-256 |
|---|---|---|---|
| Windows x64 | `akaAgent-Setup-11.4.0.exe` | 153.909.285 | `7d7c701be8d14253c0d2dd867dfdf31251d539a18f02dac3cf661fdabd618273` |
| macOS ARM64 | `akaAgent.dmg` | 183.434.281 | `38b17b1991375b9834abc502c256668d2696defdd4a2ffff41357633e9f6db77` |
| macOS Intel | `akaAgentIntel.dmg` | 190.591.266 | `1680ce25cb6023a4ee5c131e4c29d00a3142b7cc37da61085d71e6f6c16eb8c3` |
| App Server nội bộ | `akaAgent-Zalo-Server-Internal-Setup-11.4.0.exe` | 140.720.668 | `acdcf282f290fdbe25fba501799ebc8186bf18fb7cf0a45b40e85ae401a97085` |

- Nguồn: worktree `release-11.4.0`, nhánh `codex/release-11.4.0` `456206b9` (chỉ đổi version 11.3.0 → 11.4.0), nền `dev_3` `ca1fcd3c` (sau #945).
- Build 18:14:31–18:18:37 VN; đầu vào build (2.502 tệp) không đổi trước / sau.
- Bộ cài Desktop ở `dist/build-11.4.0/`, App Server ở `dist-server/` của repo chính, bằng chứng ở `dist/build-11.4.0-work/`.
- **Desktop đã phát hành**: anh tải lên 20:32 VN, feed ba nền tảng trả 11.4.0, ba bộ cài trên feed cùng số byte với bản build (chưa tải về so sha256).
- VPS khởi động lại App Server 20:32–20:35 VN (đợt `recover_server_zalo_running_state` rồi nạp phiên), 0 lỗi 5xx; chưa xem `version.txt` trên VPS.
- App Server build vì 26 / 289 tệp của gói Server đổi so với 11.3.0 (`81f6a203`): #924, #925, #939, #941, #943.

## Mới so với 11.3.0

- #924 biến Tên / Họ / Tên đệm trong nội dung (Desktop, engine, bot từ khoá; V718 chặn bộ chạy cũ, đã apply).
- #925 đọc đúng chiều lời mời kết bạn khi loại trừ gửi và khi tra số cho akaChat.
- #933 ghi tương tác của khách với thông báo (V728, đã apply).
- #934 hợp đồng Hỏi đáp AI cho bộ điều phối Hỏi đáp chiến dịch (câu báo khi nút không còn dùng được).
- #939 ô "Không gửi tin đến Zalo đã bị tài khoản chặn" (V729, đã apply).
- #941 fanpage bỏ video / Reels, giữ chia Page theo nick (FB58) và dùng lại mã Business (V719, đã apply).
- #943 gửi video Zalo chắc hơn ở engine v2, ảnh đuôi viết hoa kèm chữ gửi một tin, form chặn lưu Zalo trình duyệt + tệp không phải ảnh (V732, đã apply).

## Kiểm

- Hai typecheck sạch. Hậu kiểm ba bộ cài Desktop (30 dấu mới của #924 / #925 / #933 / #934 / #939 / #941 / #943 có trong bản này, vắng trong 11.3.0
  trên feed giải nén từ `dist/build-11.3.0/akaAgent.dmg`; dấu của các bản trước còn đủ) và App Server (`verify-private-server-build`) đạt.
- Bộ kiểm rút gọn `scripts/release-checks/run.cjs --base 81f6a203`: 10,4 phút, 211 đạt, 4 hỏng đã biết, 19 bỏ qua vì bản không đổi phần đó,
  3 thiếu dữ liệu phát lại, 4 hỏng đã giải thích sau khi chạy, cả 4 hỏng y như ở 11.3.0:
  - `post-bump-fixes-smoke` (bản chép `patched-post-bump`): so chữ lời gọi `isAtOrAfterDailyDrainTime(nextSchedule)` mà #913 đổi tham số.
  - `result-actions-ui-smoke`: bản giả `xlsx` của bài kiểm thiếu `SSF` mà #912 import; bản build thật đóng gói `xlsx` thật.
  - `sheet-sync-rows-smoke`: `core.generated.js` của Edge đồng bộ Google Sheet chưa sinh lại sau #912; không thuộc bộ cài Desktop, chưa sửa.
  - `schedule-fixes-sim`: 2 ca oracle ≠ engine (monthly / weekly, làm mới data, bỏ tích "hôm sau tiếp tục"). Chạy lại trên code 11.3.0
    (`81f6a203`) cùng ngày, cùng seed ra đúng 2 ca đó, nên không do thay đổi của bản này.

## Giới hạn

- Windows chưa ký Authenticode, chưa cài / chạy trên Windows thật. Mac ký ad-hoc, chưa notarize.
- Chưa chạy luồng đăng nhập, chiến dịch hay Facebook / Zalo thật trên bộ cài.
