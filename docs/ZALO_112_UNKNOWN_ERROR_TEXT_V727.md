# V727: 112 lẻ ghi "lỗi không xác định", dừng chiến dịch mới ghi "Nội dung quá dài"

05/12/2026, anh: "tôi muốn nếu chưa đủ số lần thì báo: Zalo báo lỗi không xác định, chưa rõ nguyên nhân được ko? khi nào dừng thì mới
báo nội dung quá dài". Làm tiếp [V725](ZALO_112_PAUSE_AFTER_STREAK_V725.md). Chỉ engine v2 (Desktop, App Server, Fly đọc chính sách từ
DB), không cần build app hay deploy. Nhánh `claude/z112-unknown-error-text`. **Đã apply akachat 11:37:21 VN 05/12/2026** theo yêu cầu
("Apply ngay"; sổ `20261205043721`, md5 sổ = file `b3ee01ca…`, không apply lại; PostgREST nạp lại schema 7,3 giây, 180 request quá 1 giây
trong 20 giây đó, 0 lỗi 503, 3 lỗi 500 quá giờ chờ (một lượt báo kết quả của Desktop gửi lại sau 4 giây được);
[biên nhận](../migrations/snapshots/zalo-112-unknown-error-text-v727/apply-receipt.json)). Merge `dev_3` qua
[#929](https://github.com/aligoinc/akaAgent/pull/929).

## Thay đổi

Lỗi Zalo 112 khi nhắn người lạ / bạn bè (Z112):

| | Sau V725 (đang chạy) | Sau V727 |
|---|---|---|
| Mỗi lần 112 chưa đủ 4 data liền (tiến trình, Lịch sử hành động, ghi chú data) | "Nội dung quá dài (Z112)" | "Zalo báo lỗi không xác định, chưa rõ nguyên nhân (Z112)" |
| Ghi chú khi dừng sau 4 data liền | "Dừng sau 4 data lỗi/thất bại liên tiếp (ngưỡng 4): Nội dung quá dài (Z112). Rút ngắn nội dung tin nhắn rồi chạy tiếp chiến dịch. Gửi kèm đúng 1 ảnh thì chữ thành chú thích ảnh, Zalo chỉ nhận khoảng 2.000 ký tự." | Giữ nguyên |
| Album ảnh đã tới rồi chữ bị 112 (dừng ngay) | Dòng của data: "Người nhận đã nhận ảnh nhưng chưa nhận được chữ. Nội dung quá dài (Z112)"; ghi chú dừng: "Nội dung quá dài, vui lòng rút ngắn nội dung chiến dịch (gửi kèm 1 ảnh thì chữ dưới 2.000 ký tự) (Z112)" | Dòng của data: "Người nhận đã nhận ảnh nhưng chưa nhận được chữ. Zalo báo lỗi không xác định, chưa rõ nguyên nhân (Z112)"; ghi chú dừng giữ nguyên |

Cách xử lý (bỏ qua data, không tính lượt, 4 data liền thì dừng, album rồi chữ dừng ngay) không đổi.

- Hai dòng chính sách Z112 × `zalo_message_stranger` / `zalo_message_friend` (id 273 / 274 trên production): `log_template` NULL →
  "Zalo báo lỗi không xác định, chưa rõ nguyên nhân", mô tả nối hậu tố `[V727]`. Z112 chỉ phát ở hai thao tác này (luật V509), nên mọi
  lần 112 đều đổi câu.
- `aka_agent_engine_report_v1` (md5 `f380fadf…` → `ded04ffd…`): câu dừng khi đủ ngưỡng của Z112 dựng từ tên mã và bước tiếp theo trong
  bảng mã lỗi (`auto_error`), như nhánh CFG01 của V687, không lấy câu lịch sử của data cuối (nay là "lỗi không xác định"); bỏ Z112 khỏi
  danh sách nối bước tiếp theo mà V725 thêm (nhánh mới đã nối).
- Bảng mã lỗi giữ Z112 là "Nội dung quá dài": trang tra mã lỗi và Trợ lý aka (Hỏi đáp, đọc `auto_error.customer_title`) vẫn giải thích
  Z112 là "Nội dung quá dài".

## Kiểm thử

`CHAT_REPO=<akaAgentChatApi> LC_ALL=C node scripts/campaign-outcome-engine-v727-smoke.cjs` (8 nhóm), đạt 05/12/2026 trên bản sao danh mục
26/11 + V659 → V698 → V725 và trên danh mục production đọc 11:31 VN 05/12 (`V727_CATALOG=<tệp của
scripts/engine-v2-facebook/export-engine-catalog.cjs>`):

- Phần A chạy nguyên tệp migration / bản gỡ: kiểm trước khi chạy (đã có trong sổ, dòng chính sách khác V725, tên mã khác, quyền hàm khác
  thì từ chối, không đổi gì), câu của Z112 ở mọi nơi chạy / pha, chính sách khác giữ nguyên, chạy lại bị chặn, gỡ trả đúng thân hàm và
  câu cũ, apply lại được. Apply trên bản sao mất 7–9,5 giây (ảnh chụp chính sách trước / sau).
- Phần B lõi engine thật + cổng Zalo giả: 112 lẻ, 112 ở 5 data liền, 1 ảnh kèm chữ, album rồi chữ; trước V727, sau V727, sau khi gỡ.

## Đưa lên

Thay thân hàm (CREATE OR REPLACE) nên PostgREST nạp lại schema: apply ngoài giờ làm việc (anh chốt 03/12), trừ khi anh bảo apply ngay
(lần V725 giữa giờ: 7,7 giây, 481 request quá 1 giây, 0 lỗi 5xx; V727 11:37 VN thứ Bảy 05/12 theo yêu cầu: 7,3 giây, 180 request quá
1 giây, 3 lỗi 500 quá giờ chờ). Phải apply sau V725 (kiểm thân hàm đúng md5 sau V725). Sinh lại bằng
`node scripts/build-v727-sql.cjs` (không sửa tay tệp migration; md5 `b3ee01ca…`, bản gỡ `5031dd66…`). Gỡ:
`migrations/rollback_v727_zalo_112_unknown_error_text.sql` (trả câu của V725).
