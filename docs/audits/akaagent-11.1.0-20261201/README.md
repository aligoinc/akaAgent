# Build akaAgent 11.1.0 — 01/12/2026

Anh yêu cầu "Deploy + build hết" (01/12): deploy ChatApi, Chat Web, Web rồi build Desktop (Windows x64, macOS ARM64, macOS Intel) và App Server
nội bộ từ `dev_3` mới nhất. Số liệu đầy đủ ở [build-receipt.json](build-receipt.json).

## Kết quả build

| Bản | Tệp | Byte | SHA-256 |
|---|---|---|---|
| Windows x64 | `akaAgent-Setup-11.1.0.exe` | 153.800.320 | `0dd6565880098f2852c72b12b50e867ad3fafe7bf251213bdb4d6792f2a74781` |
| macOS ARM64 | `akaAgent.dmg` | 183.348.523 | `5e34475929aca5e605ca7813b0a275bbb47af42475873204bc6d447d7f9aed82` |
| macOS Intel | `akaAgentIntel.dmg` | 190.506.407 | `e5160b9b7ccc1490be31a9576139afc36705245fd627a7c7f3b1aaef4129ac08` |
| App Server nội bộ | `akaAgent-Zalo-Server-Internal-Setup-11.1.0.exe` | 140.689.847 | `af49a2772e781ba80da1254415ca0598755fba14fbd07468d62c9057b216bafe` |

- Nguồn: worktree `release-11.1.0`, nhánh `codex/release-11.1.0` `367808f6` (chỉ đổi version), nền `dev_3` `aadd5750` (sau #872).
- Build 19:07:21–19:11:39 VN; đầu vào build (2.291 tệp) không đổi trước / sau.
- Bộ cài Desktop ở `dist/build-11.1.0/`, App Server ở `dist-server/` của repo chính, bằng chứng ở `dist/build-11.1.0-work/`.
- **Chưa phát hành** (feed 18:45 VN trả 11.0.0), **App Server chưa cài VPS** (VPS đang 10.9.0). App Server build vì #867 (lõi, cổng Zalo) và
  #853 (tự lấy lại câu nội dung) chạm đường Zalo Server: 17 / 279 tệp của gói đổi từ 10.9.0.

## Mới so với 11.0.0

- #867 ba chỗ engine Zalo xử lý sai nguyên nhân (V698).
- #863 / #864 / #868 / #869 Trợ lý aka chủ động (V697): chuông, thông báo nổi, thẻ mời cài app iPhone.
- #870 form Quản lý proxy: nút Tạo / Lưu không bị khuất khi cửa sổ thấp (khách nhận bản 11.0.0 riêng có sửa này cập nhật được lên 11.1.0).
- Chỉ DB: #866 V696, #871 V702, #872 V703. Mọi migration trong `dev_3` đã apply trước lúc build.

## Kiểm

- Hai typecheck sạch. Hậu kiểm ba bộ cài Desktop và App Server đạt; #870 chỉ đổi CSS nên kiểm bằng cách tìm luật mới trong CSS đã đóng gói.
- Bộ kiểm 242 bước: 213 đạt, 29 hỏng đã giải thích (28 như 11.0.0; `assistant-proactive-v697-sql` hỏng trên bash 3.2 của Mac, bản chép đạt 72 ca).
  24 bước chạy lại đều đạt.
- Chạy lại bằng bộ kiểm rút gọn `scripts/release-checks/` (làm sau build, theo yêu cầu "Rút gọn"): 214 bài 7,3 phút, đủ bộ 233 bài 17,1 phút; 0 bài hỏng
  chưa giải thích, 4 bài hỏng từ trước.

## Deploy cùng đợt

ChatApi `api` + `worker` `f5b48ac`, Chat Web v171 `6830fd5`, Web v159 `8323a51e`. Đổi `api` làm runtime Fly (663 tài khoản) không nối lại được:
chiến dịch Fly ngừng khoảng 13 phút (18:50–19:03 VN), chi tiết và cách gỡ ở `services_deployed_same_request.chat_api` của biên nhận.
