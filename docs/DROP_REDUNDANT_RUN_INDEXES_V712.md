# V712: bỏ 3 chỉ mục thừa của `auto_run_steps` / `auto_campaign_run_events`

**Trạng thái: chưa apply** (viết 03/12/2026). Chỉ apply khi anh duyệt, ngoài giờ cao điểm.

- Migration: [migration_v712_drop_redundant_run_indexes.sql](../migrations/migration_v712_drop_redundant_run_indexes.sql)
- Gỡ: [rollback_v712_drop_redundant_run_indexes.sql](../migrations/rollback_v712_drop_redundant_run_indexes.sql)
- Chạy: [apply-v712-drop-redundant-run-indexes.cjs](../scripts/apply-v712-drop-redundant-run-indexes.cjs)

Không đổi dữ liệu, hàm, quyền hay bảng. Bỏ chỉ mục không làm PostgREST nạp lại schema: `pgrst_drop_watch` chỉ xét
schema / table / view / function / trigger / type / rule (đọc định nghĩa live 03/12). Không cần build hay deploy gì.

## Bỏ gì, giữ gì

Đo trên akachat `cgjbsmqtfhqvttudyjzq` ngày 03/12/2026. Bộ đếm tính từ lần khởi động 28/09 22:33 VN
(`pg_postmaster_start_time()`), khoảng 66 ngày. Mốc của bước đo trong migration là cột 17:23.

| Chỉ mục | Cột | Kích thước | Lượt đọc 17:02 | Lượt đọc 17:23 | Lần đọc gần nhất (VN) |
|---|---|---|---|---|---|
| `idx_run_steps_node` | `auto_run_steps (run_id, node_id)` | 4.610 MB | 314.642 | 315.236 | 03/12 17:04 |
| `idx_run_steps_block_name` | `auto_run_steps (run_id, block_name)` | 4.352 MB | 156.373 | 156.373 | 26/11 18:14 |
| `idx_campaign_run_events_target_type` | `auto_campaign_run_events (target_type)` | 248 MB | 1 | 1 | 08/10 21:01 |
| giữ `idx_run_steps_run` | `auto_run_steps (run_id)` | 1.184 MB | 58.283 | 58.885 | 03/12 17:05 |

Phần tăng từ 17:02 tới 17:23 (+594 và +602) là hai cặp câu EXPLAIN ANALYZE đo ở mục dưới (17:04–17:05, mỗi câu 297 lượt dò).
Từ 17:05 tới 17:23, giữa giờ làm việc, không chỉ mục nào trong bốn cái có thêm lượt đọc.

Lợi ích:

- Trả lại khoảng 9,2 GB đĩa ngay khi bỏ (DB 481 GB lúc đo).
- Bớt hai lượt ghi chỉ mục cho mỗi dòng mới và mỗi lần cập nhật không-HOT của `auto_run_steps`. Từ 28/09 bảng có 59,8 triệu
  dòng mới và 15,5 triệu lần cập nhật không-HOT (82 triệu dòng, heap 52 GB). `auto_campaign_run_events` bớt một lượt cho mỗi
  dòng mới (4,4 triệu dòng mới).
- Không mở thêm khả năng cập nhật HOT: các cột bị cập nhật (`status`, `output`, `error`, `duration_ms`, `completed_at`) vốn không
  nằm trong chỉ mục nào.

## Ai đọc hai bảng

Mọi câu đọc `auto_run_steps` của app chỉ lọc theo `run_id`:

| Nơi đọc | Câu | Chỉ mục được chọn (EXPLAIN 03/12) |
|---|---|---|
| Desktop `listRunSteps` ([runV2Repository.ts](../src/main/data/repositories/runV2Repository.ts)), WebApp `aka-agent-control.assistant.ts` | `run_id = ? ORDER BY started_at` | `idx_run_steps_run` |
| SqlServerDashboard `campaign-support-claude-host.ts` (`readRunSteps`) | `run_id = ? AND id > ? ORDER BY id LIMIT n` | `idx_run_steps_run` |
| Desktop `listCampaignRunIdsWithErrorSteps`, WebApp `readErrorStepRunIds` | join `auto_runs` theo `campaign_id`, `status = 'error'` | vòng lặp lồng, bên trong `idx_run_steps_run` |
| Hàm `aka_agent_engine_trace_v1(bigint,bigint,integer)` (md5 định nghĩa `c021bc39…`) | `run_id = ar.id ORDER BY id LIMIT 300` | `idx_run_steps_run` |
| Khoá ngoại `auto_run_steps_run_id_fkey` (NO ACTION) khi xoá `auto_runs` | `run_id = $1 FOR KEY SHARE` | `idx_run_steps_run`; `auto_runs` không có dòng nào bị xoá từ 28/09 |

EXPLAIN dùng lượt 8059102 (45 bước) và chiến dịch 67273. Ngoài `aka_agent_engine_trace_v1`, không hàm DB nào nhắc
`auto_run_steps`; không hàm, view hay job cron nào nhắc `auto_campaign_run_events`. Không code nào lọc
`auto_campaign_run_events` theo `target_type` (Desktop, WebApp, akaBizApi, SqlServerDashboard, ChatApi). Không ràng buộc, view,
replica identity hay thống kê mở rộng nào dựa vào ba chỉ mục.

## Lượt đọc `idx_run_steps_node` / `idx_run_steps_block_name` đến từ đâu

`pg_stat_statements` (`track = top`) không có câu nào của app lọc `node_id` hay `block_name`. Trung bình mỗi lượt đọc trả 1,45
dòng (`node`) và 0,74 dòng (`block_name`), đúng kiểu vòng lặp lồng nhau dò `(run_id, node_id)` cho từng lượt chạy. Các câu tìm
thấy đều là câu điều tra tay:

- [v658-replay.cjs](../scripts/engine-v2-facebook/v658-replay.cjs): ghi chú cách lấy dữ liệu dùng
  `left join lateral (… s.run_id = a.id and s.node_id = 'nav' …)`, nói rõ dùng `idx_run_steps_node`.
- [v709-search-check-report.sql](../scripts/engine-v2-facebook/v709-search-check-report.sql): `st.node_id = 'send_message'`.
- Tác vụ hẹn giờ `bo-qua-cau-17235` (trong `~/.claude/scheduled-tasks`, ngoài repo): join `auto_run_steps` theo
  `s.node_id = 'fb_select_native_share_group'`.
- `idx_run_steps_block_name`: lần đọc cuối 26/11 18:14 VN. Câu đó không còn trong `pg_stat_statements`: câu chạy ít lần bị đẩy
  ra sau vài phút (`dealloc` tăng 570 → 573 trong 25 phút lúc 17:00 VN).

Số đếm của `idx_run_steps_run` cũng tăng chậm (58.279 lúc 16:59 → 58.283 lúc 17:02), khớp với việc app chỉ đọc bảng này khi
người dùng mở lịch sử lỗi hoặc công cụ hỗ trợ đọc một lượt chạy.

## Sau khi bỏ: câu điều tra tay chậm hơn, vẫn đúng

Ẩn hai chỉ mục bằng `hypopg_hide_index` (chỉ trong phiên, EXPLAIN thường): câu `run_id = ? AND node_id = ?` chuyển sang
`idx_run_steps_run` rồi lọc `node_id`. Không đo được EXPLAIN ANALYZE khi ẩn (hypopg chỉ ẩn cho EXPLAIN thường), nên đo bằng câu
viết lại để không dùng được `node_id` trong chỉ mục (`s.node_id || '' = …`), cùng 297 lượt của tác vụ hẹn giờ trên:

| | Hiện tại (`idx_run_steps_node`) | Sau V712 (`idx_run_steps_run` + lọc) |
|---|---|---|
| Cache nóng | 11 ms, 2.379 trang | 38 ms, 9.472 trang |
| Cache nguội | 2,8 s | 5,4 s |

Mỗi lượt chạy đọc khoảng 21 bước thay vì 1. Câu điều tra quét vài chục nghìn lượt sẽ chậm tương ứng. Câu chỉ lọc `run_id` (mọi
câu của app) không đổi.

## Chạy (khi anh duyệt)

Chạy từ checkout đã `supabase link` (worktree không có `supabase/.temp`, nên thêm `--workdir`), ngoài giờ cao điểm:

```bash
node scripts/apply-v712-drop-redundant-run-indexes.cjs --measure --workdir=/Users/lequangnhut/Repos/akaAgent
```

1. Xem bảng đo: `idx_scan_delta` của ba chỉ mục so với mốc 17:23 VN 03/12. `idx_campaign_run_events_target_type` tăng là có câu
   mới lọc `target_type`: dừng, tìm nguồn. Hai chỉ mục `auto_run_steps` tăng thì đối chiếu bảng thứ hai (câu cấp trên cùng có nhắc
   `node_id` / `block_name` / `target_type`, chỉ giữ câu vài phút gần nhất) và các câu điều tra tay ở trên; câu của app thì dừng.
2. Apply bằng đúng ba số `idx_scan_now` vừa xem. Script đo lại và dừng nếu số đã đổi, chạy preflight, ba lệnh
   `DROP INDEX CONCURRENTLY` (mỗi lệnh một request), postflight, rồi ghi sổ và so md5 sổ với md5 file:

```bash
node scripts/apply-v712-drop-redundant-run-indexes.cjs --apply --expect-scans=<node>,<block_name>,<target_type> --workdir=/Users/lequangnhut/Repos/akaAgent
```

3. Ghi biên nhận vào `migrations/snapshots/drop-redundant-run-indexes-v712/apply-receipt.json` (giờ apply, version sổ, md5, số
   đo trước apply, lỗi 5xx trong phút apply), rồi cập nhật [trạng thái hiện tại](agents/CURRENT_STATE.md).

Preflight dừng nếu: sổ đã có V712; `idx_run_steps_run` không hợp lệ hoặc khác định nghĩa; một chỉ mục khác định nghĩa đã đọc,
là duy nhất / khoá / replica identity / cluster, có ràng buộc hay đối tượng phụ thuộc; đang có lệnh dựng chỉ mục trên hai bảng.

`DROP INDEX CONCURRENTLY` không khoá đọc / ghi: nó giữ khoá SHARE UPDATE EXCLUSIVE (chỉ chặn autovacuum, ANALYZE và DDL khác trên
bảng) và chờ các giao dịch đang mở bảng kết thúc. Phiên Management API có `statement_timeout = 2min` và `lock_timeout = 0`. Lệnh bị
ngắt có thể để lại chỉ mục INVALID (không dùng để đọc, vẫn tốn ghi): chạy lại `--apply` với `-` cho chỉ mục đã bỏ (ví dụ
`--expect-scans=-,156373,1`). Các lệnh bỏ có `IF EXISTS`, preflight nhận bản INVALID đúng định nghĩa.

## Gỡ

Chỉ cần khi câu điều tra tay quá chậm; code app không dùng ba chỉ mục này. File gỡ dựng lại đúng định nghĩa cũ bằng
`CREATE INDEX CONCURRENTLY` (không khoá ghi), từng phase một lần gửi, rồi xoá dòng sổ. Dựng lại phải quét heap hai lượt
(`auto_run_steps` 52 GB, `auto_campaign_run_events` 18 GB), dài hơn trần 2 phút của `supabase db query --linked`. Vì vậy chạy các
phase `create_*` trong phiên đặt được `SET statement_timeout = 0;` trước, ví dụ psql tới DB akachat. Đây là kết nối mới, nên phải
được anh đồng ý hoặc anh tự chạy. Lệnh bị cắt giữa chừng để lại chỉ mục INVALID vẫn tốn ghi: `DROP INDEX CONCURRENTLY IF EXISTS`
rồi chạy lại phase đó. File gỡ không dùng `COMMENT ON INDEX`, vì `pgrst_ddl_watch` nạp lại schema khi gặp `COMMENT`.

## Đã diễn tập

Trên PostgreSQL 17.11 cục bộ (production 17.6), với bảng và chỉ mục giống production (`pg_get_indexdef` trùng từng chữ):

- `--measure`.
- `--apply` sai số: dừng trước preflight. `--apply` đúng số: bỏ ba chỉ mục, md5 sổ bằng md5 file.
- Chạy lại sau khi đã có sổ: preflight chặn. Dừng sau bước bỏ rồi chạy lại với `--expect-scans=-,-,-`: ghi sổ được.
- Gửi cả file trong một câu: lỗi `DROP INDEX CONCURRENTLY cannot run inside a transaction block`, không bỏ gì.
- Thiếu `idx_run_steps_run` hoặc chỉ mục khác định nghĩa: preflight chặn. Chỉ mục INVALID: preflight nhận, lệnh bỏ dọn được.
- Gỡ đủ năm phase: md5 định nghĩa trùng production, dòng sổ bị xoá. Gỡ khi còn bản INVALID: preflight gỡ chặn, và nếu vẫn chạy thì
  postflight gỡ chặn.

`--measure` đã chạy qua đường `--linked` thật lúc 17:23 VN 03/12 (chỉ đọc). Chưa chạy: `--apply` trên production, và thời gian dựng
lại thật trên production.
