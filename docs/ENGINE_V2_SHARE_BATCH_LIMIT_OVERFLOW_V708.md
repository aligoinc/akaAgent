# V708: bước nhận lô của gửi dạng chia sẻ khi giới hạn lượt quá lớn

Trạng thái: **đã apply akachat 09:28:00 VN 03/12/2026** theo yêu cầu ("Apply ngay"; sổ `20261203022800`, md5 sổ = tệp `39f023b4…`, không apply lại; [biên nhận](../migrations/snapshots/engine-share-batch-v708/apply-receipt.json)). Chỉ đổi thân một hàm DB, không phải build Desktop / App Server hay deploy Fly.

Sau apply: PostgREST nạp lại schema 8,1 giây, 2 lỗi 500 hết giờ của Desktop, 0 lỗi 503, 178 request quá 1 giây trong phút 09:28; 0 lỗi `integer out of range`. 67234 nhận cả 28 nhóm lúc 09:28:39 VN (thành công 10, Z112 14, Z126/127 4) rồi hẹn khung 09:30.

## Lỗi

- `public.aka_agent_engine_claim_batch_v1(jsonb)` nhận cả lô cho gửi dạng chia sẻ (V503, thân hiện tại từ V505). Sau khi lần nhận đầu thành công, hàm tính sức chứa lô:
  `v_cap := least(v_cap, greatest(1, floor(<giới hạn> - <đã dùng>)::integer))`, cho cả lượt ngày và lượt trong khung giờ.
- Khi giới hạn lớn hơn 2.147.483.647 thì phép ép `::integer` báo `integer out of range`. Cả giao dịch bị huỷ, kể cả lần nhận đầu. Lõi engine chỉ ghi `unit_error`; chiến dịch đứng "chờ xử lý", không có ghi chú, nơi chạy thử lại mỗi phút.
- Form Web cho nhập giới hạn kiểu 9.999.999.999.
- Gửi thường không dính: `claim_target_v1` so giới hạn bằng numeric (67204 có giới hạn 90 tỷ vẫn chạy).

Đã gặp: chiến dịch 67234 (tổ chức 1835, Fly) đứng từ 08:00 VN 03/12/2026, postgres_logs có 64 lỗi tới 09:04 VN với `parsed.context` = `PL/pgSQL function public.aka_agent_engine_claim_batch_v1(jsonb) line 67 at assignment`. Hai chiến dịch đang tạm dừng (18199, 21367, tổ chức 807; khung giờ 10^16) sẽ dính ngay khi khách bấm Tiếp tục.

## Sửa

Hai câu tính `v_cap` tính bằng numeric rồi mới ép: `v_cap := least(v_cap::numeric, greatest(1, floor(<giới hạn> - <đã dùng>)))::integer`. Kết quả luôn ≤ `v_cap` (≤ 50, ≤ `maxTargets`) nên vừa kiểu integer. Với giới hạn trong khoảng integer, kết quả giống hệt bản cũ.

- Sinh: `node scripts/build-v708-sql.cjs` (nguồn: thân production đọc 03/12/2026, `scripts/fixtures/engine-share-batch-v708/claim-batch-live-20261203.sql`, md5 `bfc9fe36…`)
- md5 `pg_get_functiondef`: `bfc9fe363e95b5992023fde42d85f1ea` → `7ccf97d63367970e446c6455841e9191`
- Gỡ: `migrations/rollback_v708_engine_share_batch_limit_overflow.sql`
- Thay thân hàm làm PostgREST nạp lại schema.

## Kiểm

`CHAT_REPO=<akaAgentChatApi> LC_ALL=C node scripts/engine-share-batch-v708-smoke.cjs` (4 nhóm):

- chuỗi migration engine dựng đúng thân production (md5), cùng chủ / quyền / cấu hình;
- 16 cấu hình chạy bản cũ rồi bản mới trên cùng dữ liệu, trong giao dịch huỷ:
  - giới hạn trong khoảng integer (4, 3 đã dùng 1, 5 đã dùng 3, 7,9, mặc định, đúng 2.147.483.647): cùng lô;
  - giới hạn lớn hơn (cấu hình thật của 67234, 10^17, lượt ngày 9.999.999.999, 2.147.483.648, kèm đã dùng / 60 data / `maxTargets` 3 / 2 data, nhắn bạn bè): bản cũ báo `integer out of range`, bản mới nhận đủ lô (≤ 50);
- chạy lại bị chặn; gỡ trả đúng thân và lỗi cũ; apply trong giao dịch huỷ không để lại gì.

Chỉ đọc trên production 03/12/2026: thân vẫn md5 `bfc9fe36…`, sổ chưa có V708; với giới hạn thật của 67234 / 18199 / 21367 (`aka_agent_engine_action_limit`), công thức mới cho sức chứa 50.
