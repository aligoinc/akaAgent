# Build akaAgent 11.2.0 — 02/12/2026

Anh yêu cầu "sync code về rồi deploy rồi build đi" (02/12 tối): đồng bộ code, deploy ChatApi `api` + Chat Web, rồi build Desktop (Windows
x64, macOS ARM64, macOS Intel) và App Server nội bộ từ `dev_3` mới nhất. Số liệu đầy đủ ở [build-receipt.json](build-receipt.json).

## Kết quả build

| Bản | Tệp | Byte | SHA-256 |
|---|---|---|---|
| Windows x64 | `akaAgent-Setup-11.2.0.exe` | 153.824.970 | `ff59690881ef428244fd7769c857678f245ee8d93b613ff7d6b674a28770d046` |
| macOS ARM64 | `akaAgent.dmg` | 183.346.860 | `28c0f3b918d1150488e255cab320a18bfaf945ddaf612067a2180269c7ea7583` |
| macOS Intel | `akaAgentIntel.dmg` | 190.546.488 | `0be677ba14ebff67fc2fe18328c444ad684485d0ccbaca08820d39061c307a6f` |
| App Server nội bộ | `akaAgent-Zalo-Server-Internal-Setup-11.2.0.exe` | 140.699.957 | `0bc37b54bdf8eb8dae5da49a3b1974613f9ccd76a5a898683d0e8f1404622398` |

- Nguồn: worktree `release-11.2.0`, nhánh `codex/release-11.2.0` `05357367` (chỉ đổi version 11.1.1 → 11.2.0), nền `dev_3` `e27b96b8` (sau #886).
  11.1.1 chỉ là App Server (build trưa 02/12, nền #877).
- Build 20:10:39–20:14:59 VN; đầu vào build (2.343 tệp) không đổi trước / sau.
- Bộ cài Desktop ở `dist/build-11.2.0/`, App Server ở `dist-server/` của repo chính, bằng chứng ở `dist/build-11.2.0-work/`.
- **Desktop đã phát hành**: anh tự tải lên 20:27–20:28 VN, feed ba nền tảng trả 11.2.0, ba bộ cài trên feed cùng số byte với bản build (kiểm
  20:31 VN, chưa tải về so sha256). **App Server chưa cài VPS** (VPS đang 11.1.1). App Server build vì #878 chạm đường Zalo Server: 5 / 282 tệp
  của gói đổi từ 11.1.1 (`zaloCampaignEngagement`, `zaloEngagementFollowup`, `zaloReplyKind`, `types`).

## Mới so với 11.1.0

- #877 App Server: giới hạn request DB đồng thời, không đọc từng tài khoản khi mất mạng, xoay vòng `server.log` (đã có ở App Server 11.1.1).
- #878 việc bán hàng hôm nay: Desktop / App Server gửi "đã nhắn lại", loại câu trả lời và số đoạn Messenger chưa đọc; nút của tin chủ động ở
  trang Thông báo ("Trả lời khách", "Mở chiến dịch").
- #884 V706: luật phân loại câu trả lời bản 2 (`src/shared/zaloReplyKind.ts`).
- Không đổi app: #880 bộ kiểm phát hành, #881 V705, #882 / #885 / #886 ghi chú.
- V699 (sửa lùi "đã phản hồi" cho tổ chức có Chat) theo thứ tự của việc bán hàng hôm nay chỉ apply sau khi Desktop / App Server có bộ đọc mới:
  chưa apply, không thuộc lượt này.

## Kiểm

- Hai typecheck sạch. Hậu kiểm ba bộ cài Desktop (15 dấu mới của #877 / #878 / #884 có trong bản này, vắng trong 11.1.0 trên feed; dấu của các bản
  trước còn đủ) và App Server (`verify-private-server-build`) đạt.
- Bộ kiểm rút gọn `scripts/release-checks/run.cjs --base 367808f6`: 209 bài trong 7,7 phút, 205 đạt, 4 hỏng đã biết (bài kiểm cũ), 0 hỏng chưa
  giải thích; bỏ 25 bài dài vì bản không đổi phần đó, 3 bài phát lại thiếu dữ liệu.
- Bài kiểm của #878 / #884 chưa nằm trong `checks.cjs`, chạy riêng đều đạt: `followup-smoke`, `desktop-actions-smoke`, `reply-kind-parity`
  (3.220 câu), V700 / V701 / V706 SQL (V701 / V706 bằng bản chép cho bash 3.2 và `paste` của macOS: `dist/build-11.2.0-work/bash32-sales/`),
  giao diện nút trang Thông báo (3 nhóm).

## Deploy cùng đợt

- ChatApi `api` `c5d2018` (#219 xoá tài khoản Zalo Server trên akaChat, #220 cây quyền tổ chức công ty) lúc 20:14 VN; `worker`, `zalo_runtime`
  giữ nguyên. Runtime nối lại 820 tài khoản, chiến dịch Fly ngừng ~22 giây, 0 lỗi.
- Chat Web `29109c6` (#105, #106) lúc 20:15 VN.
- Web không deploy: máy Web đã chạy `dev1-df659833e-20261202` (phiên khác deploy 13:57 VN), `dev_1` `fb0ab904` chỉ khác tài liệu.
- Biên nhận ChatApi ở nhánh `docs/deploy-c5d2018-20261202` của akaAgentChatApi (`docs/DEPLOY_FLY_IO.md`).

## Giới hạn

- Windows chưa ký Authenticode, chưa cài / chạy trên Windows thật. Mac ký ad-hoc, chưa notarize.
- Chưa chạy luồng đăng nhập, chiến dịch hay Facebook / Zalo thật trên bộ cài.
