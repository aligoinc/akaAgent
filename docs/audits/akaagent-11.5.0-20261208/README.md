# Build akaAgent 11.5.0 — 08/12/2026

Anh yêu cầu "check xem còn cần apply migration gì nữa ko? xong rồi deploy build gì đi" (08/12, sau khi sync code các repo). Không còn migration
nào cần apply cho việc đã merge; ChatApi, Web, Chat Web đã chạy bản mới nhất; nên chỉ build Desktop (Windows x64, macOS ARM64, macOS Intel) và
App Server nội bộ từ `dev_3` mới nhất. Số liệu đầy đủ ở [build-receipt.json](build-receipt.json).

## Kết quả build

| Bản | Tệp | Byte | SHA-256 |
|---|---|---|---|
| Windows x64 | `akaAgent-Setup-11.5.0.exe` | 153.903.666 | `9f590cae0ad2e03464b08dadadf6fec971cce00bb031833e773b68a2eb8620ff` |
| macOS ARM64 | `akaAgent.dmg` | 183.439.159 | `411e2bba3038f3fd1f47e2ab1f141bdff28c6551e60f27d2fd870ae7bbe80c86` |
| macOS Intel | `akaAgentIntel.dmg` | 190.626.651 | `f690b570d202e4f0d4a5e7e86cc1c368c5c8553f3dbfa583a1572ad4c3320427` |
| App Server nội bộ | `akaAgent-Zalo-Server-Internal-Setup-11.5.0.exe` | 140.717.844 | `b06e649527346096fdf92bd764e4c922c6a0d7bf98f40337dd80acb69181b56b` |

- Nguồn: worktree `release-11.5.0`, nhánh `codex/release-11.5.0` `ae3d1cd5` (chỉ đổi version 11.4.0 → 11.5.0), nền `dev_3` `9b7cbe56` (sau #958).
- Build 22:04:38–22:11:10 VN; đầu vào build (2.524 tệp) không đổi trước / sau.
- Bộ cài Desktop ở `dist/build-11.5.0/`, App Server ở `dist-server/` của repo chính, bằng chứng ở `dist/build-11.5.0-work/`.
- **Đã phát hành**: anh tải lên 22:16–22:17 VN, feed ba nền tảng trả 11.5.0, ba bộ cài trên feed cùng số byte với bản build (chưa tải về so sha256).
  VPS khởi động lại App Server 22:16 VN (đợt `recover_server_zalo_running_state`), nạp phiên 22:17–22:19 (`aka_agent_claim_account_operation`),
  0 lỗi 5xx; sau đó lượt engine `server` / `fly` / `desktop` chạy bình thường, 0 lượt mở quá 3 phút. Chưa xem `version.txt` trên VPS.
- App Server build vì 3 / 289 tệp của gói Server đổi so với 11.4.0 (`456206b9`), đều của #950: `runUnit.ts` (lõi trả `paceRemainingMs`),
  `campaignScheduler.ts` (`enginePaceHolds`: giữ nhịp nghỉ còn lại sau khi sửa chiến dịch đang chạy, cả nơi chạy `server`), `campaignConfigSave.ts`.

## Mới so với 11.4.0

- #949 Hỏi đáp chiến dịch trên Desktop: câu trả lời vẽ theo loại câu hỏi, sáu nút mới (`aiChatAnswerKinds.ts`, `AiChatAnswerView.tsx`).
- #950 "Xem chiến dịch" (form chỉ xem, nút Sửa), lưu chỉ ghi ô khách đổi, tạm dừng lúc lưu với một hộp "Lưu thay đổi" (V733 đã apply 08/12).
- Chỉ DB / tài liệu (không đổi bộ cài): #743 fanpage V596, #952 V735, #953 V736, #954 V737 (đều đã apply), #946, #947, #948, #955–#958.

## Kiểm

- Hai typecheck sạch. Hậu kiểm ba bộ cài Desktop (dấu mới của #949 / #950 có trong bản này, vắng trong 11.4.0 giải nén từ
  `dist/build-11.4.0/akaAgent.dmg` ở `dist/build-11.5.0-work/base-11.4.0/`; dấu của 11.4.0 và danh sách dấu cố định còn đủ) và App Server
  (`verify-private-server-build`) đạt. Thư mục work của các bản 10.x và 11.0–11.3 đã bị dọn khỏi máy, nên dấu của các bản đó chỉ kiểm qua danh
  sách cố định trong `verify-build.cjs`.
- Bộ kiểm rút gọn `scripts/release-checks/run.cjs --base 456206b9`: 15,1 phút, 203 đạt, 4 hỏng đã biết, 21 bỏ qua vì bản không đổi phần đó,
  3 thiếu dữ liệu phát lại, 10 hỏng đã giải thích sau khi chạy:
  - 4 bài hỏng y như 11.4.0: `post-bump-fixes-smoke`, `result-actions-ui-smoke`, `sheet-sync-rows-smoke`, `schedule-fixes-sim` (đúng 2 ca cũ).
  - `repeat-v561-smoke`, `repeat-v561-with-v585-smoke`: chạy lúc 22:28 VN, bài có nhánh theo giờ sai trong khung 22:00–22:59 VN.
  - `campaign-schedule-ai-ui-smoke`, `web-scan-form-ui-smoke`, `next-day-start-ui-smoke`, `schedule-end-ui-fuzz`: bài kiểm cũ chưa theo luồng lưu
    của #950. Chúng dựng riêng form sửa, bản giả `getCampaignConfig` trả `null` và không có hộp "Lưu thay đổi", nên form đứng ở bước "Đang chuẩn
    bị nội dung chiến dịch… 1%". Ba bài đầu đạt ở `b7319aa4` (ngay trước #950) và hỏng từ `37d1a36c` (#950); bài thứ tư mỗi ca sửa chờ 15 giây
    nên quá 4 phút. Bản giả đã sửa sau build ở #959 (merge `dev_3` 23:11 VN 08/12), chạy lại cả 4 đạt. Khi sửa tìm ra form Desktop
    không ghi ngày kết thúc mặc định (hôm nay + 7) khi sửa chiến dịch tuần / tháng cũ chưa có ngày kết thúc; sửa cùng #959, **chưa có trong
    bộ cài 11.5.0**.
- Bài riêng của PR (lúc build chưa có trong bộ kiểm chung; #959 đã thêm) chạy riêng, đều đạt: `campaign-edit-flow-smoke` (#950), `run-campaign-edit-ui-smoke` (#950:
  menu thật, xem / sửa, lưu không đổi, tạm dừng lúc lưu với một hộp thoại, chỉ ghi ô đã đổi), `campaign-pause-marker-v733-smoke` 8/8, Hỏi đáp
  `guide_contract_smoke` (#949).

## Giới hạn

- Windows chưa ký Authenticode, chưa cài / chạy trên Windows thật. Mac ký ad-hoc, chưa notarize.
- Chưa chạy luồng đăng nhập, chiến dịch hay Facebook / Zalo thật trên bộ cài.
