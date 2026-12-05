# V725: Zalo 112 khi nhắn người lạ / bạn bè không dừng chiến dịch ở lần đầu

05/12/2026, anh: "ok làm bản sửa đi", rồi "ít bị thì gặp thì bỏ qua", rồi "apply luôn rồi mở pr rồi merge". Chỉ engine v2 (Desktop, App
Server, Fly đọc chính sách từ DB), không cần build app hay deploy. Nhánh `claude/z112-pause-after-streak`. **Đã apply akachat 11:21:15 VN
05/12/2026** (sổ `20261205042115`, md5 sổ = file `93807190…`, không apply lại; PostgREST nạp lại schema 7,7 giây, 481 request quá 1 giây
trong phút đó, 0 lỗi 5xx; [biên nhận](../migrations/snapshots/zalo-112-pause-after-streak-v725/apply-receipt.json)). Merge `dev_3` qua
[#928](https://github.com/aligoinc/akaAgent/pull/928).

## Vì sao

V509 (12/11/2026) coi mọi lỗi 112 "Lỗi không xác định" khi nhắn người lạ / bạn bè là "Nội dung quá dài" (Z112) và tạm dừng chiến dịch
ngay lần đầu (đo lúc đó: 741 / 743 lượt 112 / 118 là chữ dài hơn 2.000 ký tự).

Chiều 04/12/2026 Zalo trả 112 hàng loạt trong ba đợt khoảng 40 giây (14:00:53–14:00:55, 14:24:30–14:25:11, 14:36:05–14:36:32 VN): 76 lượt,
73 chiến dịch, 56 tổ chức, cả Desktop, Fly lẫn VPS. Nội dung chỉ vài trăm ký tự (có chiến dịch không có chữ), ngoài ba đợt vẫn gửi được
~400–500 tin / 4 phút. Cả 73 chiến dịch bị dừng với câu "Nội dung quá dài, vui lòng rút ngắn nội dung chiến dịch…" (khách 1108 báo
"nội dung quá dài, nhưng trước đó không bị").

## Thay đổi

| | Trước (V509) | Sau (V725) |
|---|---|---|
| 112 lẻ (chữ, hoặc 1 ảnh kèm chữ) | Tạm dừng chiến dịch ngay, data về hàng đợi | Bỏ qua data đó: data hoàn thành, lịch sử "thất bại" "Nội dung quá dài (Z112)", không tính lượt, không thử lại; chạy tiếp người sau |
| 112 ở 4 data liền | (đã dừng ở data đầu) | Tạm dừng, 4 data đó đã bị bỏ qua, data sau còn nguyên; ghi chú "Dừng sau 4 data lỗi/thất bại liên tiếp (ngưỡng 4): Nội dung quá dài (Z112). Rút ngắn nội dung tin nhắn rồi chạy tiếp chiến dịch. Gửi kèm đúng 1 ảnh…" |
| Album ảnh đã tới rồi chữ bị 112 (giao một phần) | Tạm dừng ngay, data hoàn thành, ghi "thất bại", tính lượt | Giữ nguyên |

- Hai dòng chính sách Z112 × `zalo_message_stranger` / `zalo_message_friend` (id 273 / 274 trên production): `target_effect` `requeue` →
  `complete`, `detail_mode` `suppress` → `write` (trạng thái "thất bại" lấy từ dòng theo mã, id 21), `target_streak_effect` `ignore` →
  `increment`, `streak_threshold` NULL → 4, `run_effect` `stop_campaign` → `continue`, mô tả nối hậu tố `[V725]`. Giữ: không tính lượt, bỏ
  bước còn lại (kết bạn, gắn tag, đổi tên của data đó).
- Vẫn dừng khi 112 ở 4 data liền: chữ dài thật thì data nào cũng 112, không có ngưỡng thì cả danh sách bị bỏ qua mà không gửi được gì.
- `aka_agent_engine_report_v1` (md5 `1b890b6b…` → `f380fadf…`), hai chỗ:
  1. Nhánh giao một phần: lỗi nhóm `content_config` áp hiệu ứng chiến dịch ngay, bỏ ngưỡng. Không có chỗ này thì chiến dịch chữ dài thật
     kèm từ 2 ảnh gửi ảnh không kèm chữ cho cả danh sách mà không bao giờ dừng (nhánh này không cộng chuỗi). Trước V725 không mã
     `content_config` nào có ngưỡng (kiểm trên danh mục production đọc 05/12), nên chỉ Z112 đổi.
  2. Câu dừng khi đủ ngưỡng: Z112 nối câu bước tiếp theo đã có (`auto_error.customer_help` của V509), như mã Facebook / NET02.
- Bộ chạy cũ không có mã Z112 nên không đổi.

## Kiểm thử

`CHAT_REPO=<akaAgentChatApi> LC_ALL=C node scripts/campaign-outcome-engine-v725-smoke.cjs` (13 nhóm, đạt 05/12/2026):

- Phần A: bản sao danh mục engine (26/11 + V659 → V698, hoặc `V725_CATALOG=<tệp của export-engine-catalog.cjs>`; đã chạy với danh mục
  production đọc 05/12) chạy nguyên tệp migration / bản gỡ: kiểm trước khi chạy (đã có trong sổ, dòng chính sách khác V509, mã thiếu câu
  bước tiếp theo, quyền hàm khác), chính sách sau khi chạy ở mọi nơi chạy / pha, mã / chính sách / luật khác giữ nguyên, gỡ trả đúng, chạy
  lại bị chặn. Apply trên bản sao mất ~7–9 giây (ảnh chụp chính sách trước / sau).
- Phần B: lõi engine thật + cổng Zalo giả trên PostgreSQL 17 có đủ chuỗi V495 → V698: dựng lại ca 04/12 trên bản đang chạy; sau V725:
  112 lẻ bỏ qua data đó và chiến dịch hoàn thành, 112 liên tục dừng sau đúng 4 data (2 data sau còn nguyên), 112 xen kẽ không dừng, 1 ảnh
  kèm chữ như chỉ chữ, album rồi chữ vẫn dừng ngay; một data lỗi thật giữa 8 data (giới hạn 3 tin / 65 phút, 3 lượt chạy): người đó chỉ thử
  và tra SĐT 1 lần, 7 người khác nhận đúng 1 tin; gỡ về đúng hành vi V509.

## Giới hạn đã biết

- Mỗi lần 112, kể cả lần lẻ do Zalo trả hàng loạt, Lịch sử hành động và ghi chú data ghi "Nội dung quá dài (Z112)" dù chữ có thể ngắn.
  Sửa ở [V727](ZALO_112_UNKNOWN_ERROR_TEXT_V727.md) (đã apply 11:37 VN 05/12/2026): từng lần ghi "Zalo báo lỗi không xác định, chưa rõ nguyên nhân (Z112)",
  chỉ ghi chú dừng mới ghi "Nội dung quá dài".
- Data bị 112 không được gửi lại (khách muốn thì thêm lại). Chữ dài thật: 4 data bị bỏ qua trước khi chiến dịch dừng; sửa chữ rồi bấm
  Tiếp tục thì 4 người đó không nhận lại.

## Đưa lên

Thay thân hàm (CREATE OR REPLACE) nên PostgREST nạp lại schema (lần apply 05/12 giữa giờ làm việc theo yêu cầu: câu truy vấn schema
7,7 giây, 481 request quá 1 giây, 0 lỗi 5xx). Sinh lại bằng `node scripts/build-v725-sql.cjs`
(không sửa tay tệp migration). Gỡ: `migrations/rollback_v725_zalo_112_pause_after_streak.sql`.
