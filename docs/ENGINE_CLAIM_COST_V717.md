# V717: claim engine v2 tốn ở đâu, và ba chỉ mục / lần làm mới kế hoạch để giảm (04/12/2026)

Trạng thái: **p2 đã apply akachat 17:14:31 VN, p1 lúc 17:25:14 VN ngày 04/12/2026** theo yêu cầu ("apply đi"; sổ `20261204101447` /
`20261204102532`, md5 sổ = file `6808ff1e…` / `7ade9fc7…`, không apply lại; [biên nhận](../migrations/snapshots/engine-claim-cost-v717/apply-receipt.json)).
Dựng bằng job pg_cron (p2 ~1 phút, 267 MB; p1 ~10 phút, 1.185 MB), không nạp lại PostgREST. Hậu kiểm: câu chọn data đầu hàng đợi 7 khối /
0,06–0,12 ms, câu đếm hạn mức 0,16–2,8 ms / ≤ 12 đọc đĩa; claim theo `pg_stat_statements` (chiều tối, ít tải) **3.545 → 376 khối / lần**
(App Server), 4.858 → 416 (ChatApi), 2.497 → 327 (Desktop); thời gian / lần 16,8 → 12,7, 22,7 → 15,7, 13,3 → 9,4 ms. Lúc dựng p1: 19 câu
quá giờ / 10 phút (bình thường ~2 / 5 phút), không lỗi nào ở claim / report engine. **p3 không chạy, không cần:** V722 apply 17:29:49 VN (sổ
`20261204102949`, sau p2 / p1) thay thân claim → mọi phiên biên dịch lại claim; sau V722 claim vẫn 334–537 khối / lần ở cả ba nơi chạy. Nhánh `claude/engine-claim-cost-20261204`, [PR #911](https://github.com/aligoinc/akaAgent/pull/911).
p1, p2 chỉ tạo chỉ mục CONCURRENTLY (không làm PostgREST nạp lại schema); p3 là `ALTER FUNCTION` (làm PostgREST nạp lại schema):
**chỉ ngoài giờ làm việc** (luật 03/12 trong [AGENTS.md](../AGENTS.md)).

File: [p1](../migrations/migration_v717_engine_claim_cost_p1_details_window_index.sql),
[p2](../migrations/migration_v717_engine_claim_cost_p2_input_pending_head_index.sql),
[p3](../migrations/migration_v717_engine_claim_cost_p3_claim_plan_refresh.sql), bản gỡ cùng tên `rollback_v717_…`;
apply bằng job pg_cron: [migrations/snapshots/engine-claim-cost-v717/](../migrations/snapshots/engine-claim-cost-v717/);
số đo gộp: [measure-20261204.json](../migrations/snapshots/engine-claim-cost-v717/measure-20261204.json).

## Tóm tắt

- Giờ cao điểm `aka_agent_engine_claim_target_v1` chiếm **25–26% thời gian DB** (~10 lần gọi / giây; 60–230 ms / lần tuỳ nơi chạy;
  31–106 khối đọc từ đĩa / lần).
- Phần đọc của claim chia ra (đo trên 481 lượt đang chạy thật, chỉ đọc): **đếm hạn mức theo khung giờ 47%**, chống gửi lặp 22%,
  chọn data đầu hàng đợi 21%, kiểm người nhận 3%, mọi bước còn lại (kiểm tài khoản, quyền, lease, gói, hạn mức theo ngày…) ~7%.
- Nghi vấn ban đầu (vòng chống gửi lặp gọi `aka_agent_apply_campaign_delivery_cooldown` qua EXECUTE) đứng thứ hai, và chi phí của nó
  không nằm ở vòng lặp (hầu như chỉ một lượt) mà ở đọc ngẫu nhiên các dòng data cùng SĐT của chiến dịch khác. Phần lớn nhất là câu đếm
  lượt đã dùng trong N phút đi sai chỉ mục.
- Hai phần đầu là đường đọc thiếu chỉ mục: V717 p1 / p2 thêm chỉ mục, **không đổi thân hàm nào, không đổi kết quả câu nào**. p3 chỉ để
  các phiên DB đang mở dùng ngay chỉ mục p2. Chống gửi lặp chưa sửa trong V717 (đề xuất ở cuối).
- Kỳ vọng (theo số đo bên dưới): phần đọc của claim giảm khoảng 60–65%, số khối đọc đĩa của claim giảm khoảng 75%.

## Cách đo (không đổi cấu hình production)

Không bật `track_functions` / `pg_stat_statements.track = all` (cả hai là tham số cấp superuser, phải đổi cấu hình production và cần anh
duyệt). Ba cách dưới đây đủ cho phần chia theo từng câu mà không đổi gì:

1. **Hai ảnh thống kê** cách 4–5 phút ([stats-snapshot.sql](../scripts/engine-claim-cost/stats-snapshot.sql),
   [stats-delta.py](../scripts/engine-claim-cost/stats-delta.py)): `pg_stat_statements` của các RPC engine theo role, và lượt quét / khối
   đọc của từng chỉ mục, bảng engine. Cho biết claim tốn bao nhiêu và khối đọc rơi vào chỉ mục nào.
2. **Bản dò chỉ đọc của claim** ([claim-probe/](../scripts/engine-claim-cost/claim-probe/)): sinh từ đúng thân production (md5
   `8d45e070…`, [fixture](../scripts/fixtures/engine-claim-cost/live-20261204.json)), bỏ khoá / mọi lệnh ghi, chống gửi lặp gọi bản sao
   chỉ đọc, và đo thời gian + khối đọc theo bảng (`pg_stat_get_xact_blocks_*`) sau từng bước. Mỗi lô là một giao dịch: tạo hàm / bảng
   tạm (`pg_temp`, không đổi schema, không nạp lại PostgREST), chuyển sang read only, chạy cho mọi lease đang sống, `ROLLBACK`. Ngữ cảnh
   mỗi lần = lease thật (tài khoản, chiến dịch, nơi chạy, lease token, mã thao tác của lease) như lần gọi giữa lượt.
3. **EXPLAIN chỉ đọc** từng câu con với tham số thật (custom / generic plan), `hypopg` cho chỉ mục giả, và đo thay thế trên chỉ mục có
   sẵn cùng dạng.

Giới hạn: bản dò không đo phần ghi cuối của claim (nhận data, giữ chỗ) và chạy một phiên (không có tranh khoá); mỗi lease đo một lần,
nên trọng số theo lease chứ không theo số lần gọi. Số theo lần gọi lấy từ `pg_stat_statements` (mục 1).

## Số đo trước khi sửa (production, 04/12/2026)

`pg_stat_statements`, 10:55:54–11:00:03 VN (249 giây; toàn DB 4,6 lõi bận):

| Role | Hàm | Lần gọi | ms / lần | Khối / lần | Đọc đĩa / lần | WAL / lần | % thời gian DB |
|---|---|---|---|---|---|---|---|
| service_role (App Server / Fly) | claim | 770 | 199,6 | 3.412 | 106,5 | 11,5 KB | 13,4% |
| aka_agent_chat_api (Fly qua ChatApi) | claim | 530 | 144,7 | 3.872 | 64,2 | 10,9 KB | 6,7% |
| aka_agent_desktop | claim | 1.173 | 59,1 | 1.547 | 30,7 | 6,9 KB | 6,1% |
| service_role | report | 1.652 | 17,4 | 261 | 5,6 | 18,5 KB | 2,5% |
| aka_agent_desktop | report | 1.536 | 10,3 | 262 | 2,3 | 12,3 KB | 1,4% |
| aka_agent_chat_api | report | 1.150 | 8,0 | 236 | 1,7 | 10,4 KB | 0,8% |

11:01:05–11:02:24 VN (79 giây): claim service_role 225,6 ms / 84 đọc đĩa, ChatApi 173,4 ms / 63, Desktop 98,8 ms / 31 mỗi lần.

Khối đọc theo chỉ mục trong 249 giây (cùng cửa sổ):

| Chỉ mục | Lượt quét | Khối trong bộ nhớ | Đọc đĩa | Ai dùng |
|---|---|---|---|---|
| `auto_engine_target_runs_input_v495 (input_data_id, id)` | 1.848.913 | 5.558.966 | 534 | claim: dò "data đã thử trong lượt" cho từng data chờ |
| `idx_campaign_details_rate_limit (account_id, action_name, created_at)` | 5.518 | 356.046 | **58.582** | claim: đếm hạn mức theo khung giờ |
| `idx_sms_input_data_campaign_status_schedule` | 6.070 | 97.852 | 19.906 | claim: chọn data đầu hàng đợi (đọc hết data chờ) |
| `idx_campaign_details_input_data_id` | 22.136 | 73.853 | 4.298 | chống gửi lặp: lịch sử theo data cùng người nhận |

`idx_campaign_details_rate_limit` chiếm ~38% số khối claim đọc từ đĩa (58,6 nghìn / ~152 nghìn), khớp với bản dò bên dưới.

Bản dò (11:05–11:09 VN, 481 lease đang chạy; 344 lần ra "claimed", 136 "wait"; trung bình 215 ms / lần, Desktop 178, App Server 249,
Fly 178 ms):

| Bước của claim | Lần chạy | Thời gian | % | Khối trong bộ nhớ | Đọc đĩa |
|---|---|---|---|---|---|
| Đếm hạn mức theo khung giờ (vòng thao tác, `auto_campaign_details`) | 1.055 | 30,3 s | **47,3%** | 137.390 | 11.873 |
| Chống gửi lặp (`aka_agent_apply_campaign_delivery_cooldown`) | 244 | 14,3 s | 22,3% | 30.928 | 5.748 (data 2.470, lịch sử 3.278) |
| Chọn data đầu hàng đợi | 483 | 13,6 s | 21,2% | **1.484.441** | 12.079 |
| Kiểm người nhận (`engine.target_check`) | 480 | 1,9 s | 2,9% | 1.114 | 579 |
| Kiểm tài khoản / quyền / gói / giới hạn chạy đồng thời | 481 | 1,3 s | 2,0% | 19.069 | 0 |
| Hạn mức của thao tác (`aka_agent_engine_action_limit`) | 1.056 | 0,6 s | 0,9% | 10.952 | 0 |
| Mọi bước còn lại | | 2,3 s | 3,5% | | |

Phân bố lệch: câu đếm p50 3,5 ms, p90 223 ms (tài khoản lịch sử dài, trang chỉ mục nguội); chọn data p50 5,5 ms, p90 37 ms, lớn nhất
1,46 giây; chống gửi lặp p50 10,9 ms, p90 127 ms.

## Nguyên nhân

### 1. Đếm hạn mức theo khung giờ đi sai chỉ mục (47%)

Câu trong vòng thao tác (thân claim dòng 597–607):

```sql
SELECT d.created_at FROM public.auto_campaign_details d
 WHERE d.account_id = v_account_id AND d.action_code = v_code
   AND d.created_at >= v_now - make_interval(secs => (v_window_minutes * 60)::double precision)
   AND (d.counts_toward_limit IS TRUE OR (d.counts_toward_limit IS NULL AND d.status IN ('thành công', 'thất bại')))
```

- Cố ý không lọc `is_delete` (như `countLimitDetailsInWindow` của bộ chạy cũ), nên không dùng được
  `idx_auto_campaign_details_action_rate (account_id, action_code, created_at) WHERE is_delete = false`.
- Planner đi `idx_campaign_details_rate_limit (account_id, action_name, created_at)`: cột thứ hai là `action_name`, nên mốc
  `created_at` không giới hạn được đoạn quét; mỗi lần đọc hết lá chỉ mục của **cả lịch sử tài khoản**, phần lớn là trang cũ nằm trên đĩa.
  Cùng hiện tượng V621 đã gặp (ghi trong migration V621).
- EXPLAIN 24 cặp tài khoản × thao tác thật (11:12 VN): đang chạy 0,2–279 ms, 59–473 khối (tới 432 đọc đĩa); cùng câu đi đoạn chỉ mục
  đúng (`… AND is_delete = false` để dùng chỉ mục có sẵn cùng dạng; `is_delete` gần như luôn false nên cùng tập dòng): **0,09–1,7 ms,
  7–32 khối**. `hypopg` trên production: với chỉ mục `(account_id, action_code, created_at)` cả custom lẫn generic plan đều chọn nó
  (custom cost 9,15, trước 104–650; generic 68,5, trước 1.429).

### 2. Chọn data đầu hàng đợi đọc hết hàng đợi (21%, và 1,48 triệu khối trong bộ nhớ)

Câu (dòng 460–466) `… WHERE d.campaign_id = $1 AND d.status = 'chờ xử lý' AND … AND NOT EXISTS (lượt đã thử data này) …
ORDER BY d.id + 0 LIMIT 1 FOR UPDATE SKIP LOCKED`. `d.id + 0` (V532) chặn planner đi khoá chính từ id nhỏ nhất; nhưng không chỉ mục
nào cho thứ tự `(id + 0)` trong một chiến dịch, nên mỗi lần gọi phải đọc **hết** data chờ của chiến dịch, dò lượt đã thử cho từng dòng
(`auto_engine_target_runs_input_v495`, 1,85 triệu lần / 249 giây) rồi mới sắp. Chiến dịch 66704 (9.565 data chờ): 25–53 ms,
31.359 khối mỗi lần. Ở 6 chiến dịch đông nhất đang chạy, dòng đầu theo id đã là data được chọn (chỉ cần đọc 1 dòng thay vì 817–9.562).
Data "chờ xử lý" là ~45% bảng (thống kê 04/12), 191 chiến dịch đang chạy có từ 1.000 data chờ.

Vòng chống gửi lặp / loại trừ gửi chạy lại câu này cho mỗi data bị bỏ qua, nên chiến dịch đông có data bị loại liên tiếp tốn gấp nhiều lần.

### 3. Chống gửi lặp (22%, chưa sửa trong V717)

Mỗi data cần kiểm, hàm tìm mọi dòng data cùng SĐT / UID trên toàn hệ thống (`matching_input_ids`), đọc từng dòng (`source_input`) và
lịch sử theo từng dòng (`idx_campaign_details_input_data_id`), rồi mới lọc theo khoảng ngày. Chi phí theo số dòng data trùng người nhận
và độ nguội của chúng: ca chậm nhất đo lại (chiến dịch 33604, 62 dòng cùng SĐT, 151 dòng lịch sử, 3 dòng trong khoảng ngày) 37,7 ms
với 38 lần đọc đĩa ở bước đọc `source_input`; lần đầu trong bản dò 1,37 giây. Vòng gọi qua EXECUTE và lập kế hoạch không phải phần đáng
kể: khi trang đã nóng cả hàm chạy vài mili giây (EXPLAIN chiến dịch 66704: 1,4 ms, 291 khối). Sửa cần đổi thân hàm chống gửi lặp (dùng
chung cho Desktop / App Server / Fly bộ cũ, V431 / V682): để đợt sau.

### Khác (đã kiểm, không phải engine)

- 87 lần quét toàn bảng `auto_engine_target_runs` (2,15 triệu dòng, ~20 triệu khối) trong 249 giây đầu, chỉ 1 lần trong 79 giây sau:
  không do claim / report / finish (câu "còn lượt mở" của `aka_agent_engine_finish_campaign_v2` đi chỉ mục nhỏ, 463 khối); trùng lúc các
  phiên khác chạy câu phân tích tay nối `auto_engine_outcomes` với bảng này. Không theo tiếp.

## Bản sửa V717

| Phần | Lệnh | Cỡ | Nạp lại PostgREST | Có tác dụng với |
|---|---|---|---|---|
| p1 | `CREATE INDEX CONCURRENTLY idx_campaign_details_account_action_created_v717 ON auto_campaign_details (account_id, action_code, created_at)` | ~1,8 GB (hypopg) | không | câu đếm khung giờ của claim (mọi phiên, cả generic plan) và `countLimitDetailsInWindow` của bộ chạy cũ |
| p2 | `CREATE INDEX CONCURRENTLY idx_campaign_input_data_pending_head_v717 ON auto_campaign_input_data (campaign_id, (id + 0)) WHERE status = 'chờ xử lý' AND COALESCE(is_delete, false) = false` | ~0,2–0,3 GB | không | câu chọn data đầu hàng đợi (phiên mới / custom plan) |
| p3 | `ALTER FUNCTION public.aka_agent_engine_claim_target_v1(jsonb) COST 100` (giữ nguyên giá trị) | — | **có** | mọi phiên đang mở biên dịch lại claim, dùng p2 ngay |

- p1: chỉ mục không điều kiện vì câu không lọc `is_delete`. Chỉ đổi đường đọc; số đếm, mốc cũ nhất giữ nguyên.
- p2: khai đúng biểu thức `(id + 0)` nên câu hiện có lấy thứ tự từ chỉ mục mà **không đổi thân claim**; khoá chính vẫn không cho được thứ
  tự này (giữ bảo vệ của V532). Điều kiện từng phần trùng nguyên văn điều kiện của câu. Cùng thứ tự id, cùng điều kiện, cùng
  `FOR UPDATE SKIP LOCKED` nên data được chọn y như trước.
- **Vì sao cần p3:** generic plan của câu chọn data không dùng p2 (planner ước "1 dòng đủ điều kiện" nên coi sắp là rẻ, kiểm cục bộ).
  plpgsql chỉ chuyển một câu sang generic plan khi nó rẻ hơn trung bình 5 custom plan đầu; có p2 thì custom plan rẻ (~10–17) hơn
  generic (~50–200) nên phiên **mới** luôn giữ custom plan và dùng p2. Nhưng phiên đã chuyển generic **trước** khi có p2 thì giữ generic
  plan cũ (plancache giữ số đo custom / generic qua lần làm mới kế hoạch): kiểm cục bộ 40/40 lần vẫn đi đường cũ. PostgREST mở lại mọi
  kết nối sau tối đa 30 phút (`db-pool-max-lifetime`; đo 11:35 VN: 71 kết nối, trung vị 146 giây tuổi), nên Desktop / App Server tự được.
  ChatApi đi qua Supavisor: 23 phiên DB phía sau, trung vị **4,2 giờ** tuổi, lâu nhất 27 giờ, nên có thể giữ đường cũ nhiều giờ. p3 ghi
  lại dòng `pg_proc` của claim (giữ nguyên mọi giá trị) nên mọi phiên biên dịch lại claim ở lần gọi kế tiếp (kiểm cục bộ: cùng phiên
  cũ 40/40 lần chuyển sang p2). p1 không cần p3: kế hoạch được làm mới khi có chỉ mục và generic plan của câu đếm cũng chọn p1.
- Không làm: đổi thân claim (ép custom plan cho riêng câu chọn data). Làm được nếu sau này thấy phiên quay lại generic plan; p3 đủ cho
  tình trạng đo được.

Ghi thêm của p1 / p2: mỗi dòng lịch sử mới thêm một mục chỉ mục (bảng đang có 12 chỉ mục); p2 chỉ thêm mục cho data vào trạng thái
"chờ xử lý". `idx_campaign_details_rate_limit` (2 GB) có thể bỏ sau khi p1 chạy ổn và nó không còn lượt quét (đợt sau, cần xem ai còn dùng).

## Kiểm cục bộ

- [v717-smoke.cjs](../scripts/engine-claim-cost/v717-smoke.cjs) (`LC_ALL=C CHAT_REPO=<akaAgentChatApi> node …`, PG17 Homebrew):
  3 bảng đúng cột + 36 chỉ mục production, dữ liệu sinh theo phân bố production; hai câu là **nguyên văn** thân claim production (kiểm md5
  fixture), chạy trong hàm plpgsql cùng tên biến / kiểu như claim; kế hoạch + số khối lấy bằng `auto_explain` lồng trong hàm ở 3 chế độ
  (phiên mới mặc định, ép custom, ép generic). 14 nhóm: kết quả mọi lần gọi giống hệt trước / sau / sau khi gỡ; đường đi đúng như mô tả
  trên; số khối giảm; phiên cũ / p3; chạy lại bị chặn (đã có chỉ mục / sổ migration / chỉ mục INVALID); p3 trên bản claim nguyên văn
  production (chặn khi sổ đã có, chưa có p2, thân claim khác; giữ nguyên md5 `8d45e070…`, quyền).
- [v717-cron-local-test.sh](../scripts/engine-claim-cost/v717-cron-local-test.sh) (pg_cron giả): 34/34 cho các file apply bằng job.

Kết quả, khối / lần ở phiên mới mặc định (ma trận gồm cả khung 1.440 phút, nên "lớn nhất" của câu đếm là tài khoản đông trong khung 24 giờ):

| Cỡ dữ liệu | Câu | Trước V717 | Sau V717 |
|---|---|---|---|
| 1 (mặc định): 1,17 triệu data (365 nghìn chờ), 1,26 triệu dòng lịch sử, 0,81 triệu lượt; 840 lần chọn data + 1.350 lần đếm | Chọn data đầu hàng đợi | trung bình 1.642, p90 4.587, lớn nhất 14.958 | trung bình 40, p90 89, lớn nhất 114 |
| | Đếm hạn mức khung giờ | trung bình 192, p90 726, lớn nhất 2.810 | trung bình 49, p90 70, lớn nhất 1.297 |
| 0,3: 366 nghìn data, 358 nghìn dòng lịch sử; 420 + 1.350 lần | Chọn data đầu hàng đợi | trung bình 2.909, p90 4.607, lớn nhất 14.217 | trung bình 29, p90 82, lớn nhất 113 |
| | Đếm hạn mức khung giờ | trung bình 68, p90 96, lớn nhất 5.555 | trung bình 18, p90 23, lớn nhất 635 |

Dữ liệu cục bộ nằm cả trong RAM nên không có đọc đĩa; trên production phần giảm lớn nhất là đọc đĩa (bảng EXPLAIN ở mục Nguyên nhân 1).

## Ước tính tác dụng trên production

Theo bản dò: câu đếm (47%) gần như hết (khối / lần giảm 10–100 lần, hết đọc đĩa trang cũ); chọn data (21%) giảm mạnh ở chiến dịch đông
(đọc 1 dòng thay vì hàng nghìn). Phần đọc của claim còn khoảng 35–40% (chủ yếu là chống gửi lặp). Nếu phần ghi cuối của claim (chưa đo
được) chiếm ~10% thời gian claim, claim từ ~25% xuống khoảng 10–12% thời gian DB giờ cao điểm. Khối đọc đĩa trong bản dò giảm từ ~30.300
xuống ~6.400 (~75–80%), bớt I/O ngẫu nhiên cho cả DB. Con số thật đo lại sau apply (mục Apply bước 6).

## Apply (p1, p2 đã chạy 04/12/2026 17:13–17:25 VN, biên nhận ở trên)

1. Kiểm sổ ngay trước khi chạy: `select name from supabase_migrations.schema_migrations where name like 'migration\_v717\_%' or name like 'migration\_v718\_%'`
   (lúc viết, 04/12 11:40 VN, sổ tới V715; V716 là nhánh lướt newsfeed; không nhánh nào có V717).
2. **p1** ban đêm (đọc heap ~29 GB hai lần, ước 10–25 phút; như V714 p1 dựng 18 GB mất 5,6 phút): không có mật khẩu DB thì dùng job,
   mỗi lần một phần: `supabase db query --linked -f migrations/snapshots/engine-claim-cost-v717/p1-cron-1-start.sql`, ngay sau đó
   `cron-2-restore.sql` (trả `statement_timeout` của role postgres, tắt job; phải thấy `started = true`), chờ phiên dựng biến mất,
   `cron-3-finish.sql` (kiểm hợp lệ, xoá job). Có mật khẩu thì `psql … -f migrations/migration_v717_engine_claim_cost_p1_….sql`.
   Hỏng giữa chừng: `cron-emergency-restore.sql`, rồi bản gỡ p1.
3. **p2** như p1 với `p2-cron-1-start.sql` (heap ~3,7 GB).
4. Ghi sổ từng phần sau khi hợp lệ (như V714):
   ```sql
   INSERT INTO supabase_migrations.schema_migrations (version, name, statements)
   SELECT to_char(clock_timestamp() AT TIME ZONE 'UTC', 'YYYYMMDDHH24MISS'), 'migration_v717_engine_claim_cost_p1_details_window_index', ARRAY[$v717$<nội dung file>$v717$]
    WHERE NOT EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE name = 'migration_v717_engine_claim_cost_p1_details_window_index')
      AND EXISTS (SELECT 1 FROM pg_index x WHERE x.indexrelid = to_regclass('public.idx_campaign_details_account_action_created_v717') AND x.indisvalid);
   ```
5. **p3** sau p2, ngoài giờ làm việc (cùng đợt với migration DDL khác nếu có): `supabase db query --linked -f migrations/migration_v717_engine_claim_cost_p3_claim_plan_refresh.sql`
   (khối DO tự kiểm md5 / thuộc tính trước và sau), rồi ghi sổ như bước 4 (không có điều kiện chỉ mục). Bỏ bước này nếu V722 apply cùng
   tối sau p2 (mục "Liên quan V722").
6. Kiểm sau apply: chụp lại `stats-snapshot.sql` hai lần trong giờ cao điểm hôm sau, so với bảng "Số đo trước khi sửa" (khối / lần và
   đọc đĩa / lần của claim theo role; `idx_campaign_details_rate_limit` gần 0 lượt quét; `idx_sms_input_data_campaign_status_schedule`
   và `auto_engine_target_runs_input_v495` giảm mạnh); chạy lại bản dò (`build-probe.py` + 4 lô) để có bảng phần chia sau sửa.

## Liên quan V722 (giờ bắt đầu ngày mới, nhánh `claude/next-day-start-time`)

Đọc 04/12/2026 14:0x VN (V722 lúc đó chưa commit): V722 thay thân claim `8d45e070…` → `c3f83e2a…` (và hàm nhận lượt của bộ cũ). So với thân
đang chạy, claim của V722 chỉ thêm một biến và một bước dời lịch "chưa tới giờ bắt đầu ngày mới" trả `not_due`; **câu chọn data đầu hàng đợi
và câu đếm hạn mức khung giờ giữ nguyên từng byte**, nên chỉ mục p1 / p2 dùng như nhau trước và sau V722. Không cần sửa V722:

- Kiểm trước của V722 đòi md5 claim `8d45e070…`: p1 / p2 không đụng hàm; p3 giữ nguyên md5 (`COST 100` mặc định không in trong
  `pg_get_functiondef`), chủ, quyền, cấu hình. V722 chạy được dù trước đó có hay không có p1 / p2 / p3.
- `CREATE OR REPLACE` của V722 ghi lại dòng `pg_proc` nên mọi phiên biên dịch lại claim, đúng việc của p3. **V722 apply sau p2 thì bỏ p3**:
  tối đó chỉ một lần PostgREST nạp lại schema (luật 03/12: gộp các migration DDL).
- Thứ tự cần giữ: p2 trước V722 (V722 trước p2 thì các phiên biên dịch lại khi chưa có chỉ mục, có thể lại giữ generic plan cũ). Khi đó cần
  p3 sau p2: kiểm trước của p3 nhận cả thân V722 (`c3f83e2a…`; thử cục bộ trên đúng thân V722: đạt, md5 giữ nguyên).
- Gỡ V722 trả claim về `8d45e070…` (lại một lần biên dịch lại): p1 / p2 không bị ảnh hưởng.

## Gỡ

- p3: không có gì để trả ([bản gỡ](../migrations/rollback_v717_engine_claim_cost_p3_claim_plan_refresh.sql) chỉ kiểm và xoá dòng sổ).
- p2 / p1: `DROP INDEX CONCURRENTLY` ([gỡ p2](../migrations/rollback_v717_engine_claim_cost_p2_input_pending_head_index.sql),
  [gỡ p1](../migrations/rollback_v717_engine_claim_cost_p1_details_window_index.sql)); không khoá đọc / ghi, không nạp lại PostgREST;
  hai câu quay về đường cũ (kết quả không đổi).

## `aka_agent_engine_report_v1`

8–17 ms / lần, ~260 khối, 1,7–5,6 đọc đĩa, 10–18 KB WAL (bảng trên); 4,7% thời gian DB trong cửa sổ đo (8,4% thời gian, 14,6% WAL
trong lần đo 09:58–10:04). Gần như toàn bộ là ghi: data đổi trạng thái (không HOT: `auto_campaign_input_data` có 13 chỉ mục), 1–3 dòng
lịch sử (12 chỉ mục + 5 trigger, trong đó trigger ghi `auto_campaigns.last_run_at`), `auto_engine_outcomes`, hai lần UPDATE cùng dòng
`auto_engine_target_runs` (chốt lượt rồi `final_response`), bộ đếm thao tác. Bản dò chỉ đọc không đo được phần này; V717 không sửa
report. Hướng giảm (chưa làm, cần đo trên bản sao): gộp hai lần UPDATE lượt; bỏ các chỉ mục không ai quét của
`auto_campaign_input_data` (`idx_campaign_input_data_input_id` 223 MB, `…_phone_carrier_status_schedule` 108 MB: 0 lượt quét;
`idx_campaign_input_data_status` 281 MB: 29 lượt) để mỗi lần đổi trạng thái data bớt ghi chỉ mục; trigger `last_run_at` chỉ ghi khi
lệch quá vài giây (đã nêu ở [POSTGREST_POOL_RECYCLE_20261203.md](POSTGREST_POOL_RECYCLE_20261203.md)).

## Chưa làm / đợt sau

- Chống gửi lặp (22% hiện nay, sẽ là phần lớn nhất sau V717): đổi thứ tự trong hàm để chỉ đọc dòng data trùng người nhận khi nó có
  lịch sử trong khoảng ngày (cần chỉ mục lịch sử `(input_data_id, created_at)`), hoặc sổ "lần gửi gần nhất theo người nhận". Đổi thân
  hàm dùng chung cho mọi bộ chạy: cần phương án và kiểm riêng.
- Bỏ `idx_campaign_details_rate_limit` sau khi p1 chạy ổn và chỉ mục này không còn lượt quét.
- Lô 2 / 4 của bản dò không chạy được (pooler chặn đăng nhập của CLI khi nhiều phiên cùng dùng `supabase db query --linked`); 3 lô đã
  phủ 481 / ~680 lease.
