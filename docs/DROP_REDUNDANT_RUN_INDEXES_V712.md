# V712: bỏ 3 chỉ mục thừa của `auto_run_steps` / `auto_campaign_run_events`

**Trạng thái: đã apply akachat 17:54:18 VN 03/12/2026** theo yêu cầu ("apply đi"). Sổ `20261203105418`, md5 sổ = md5 file
`8b1cbfc0…`; không apply lại, không sửa file migration. Xem [biên nhận](../migrations/snapshots/drop-redundant-run-indexes-v712/apply-receipt.json)
và mục "Kết quả apply". Đã merge `dev_3` qua PR #898 ngày 03/12 theo yêu cầu ("merge PR #898").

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

Phần tăng từ 17:02 tới 17:23 (+594 và +602) là hai cặp câu EXPLAIN ANALYZE tôi chạy để đo (17:04–17:05, mỗi câu 297 lượt dò).
Từ 17:05 tới 17:23, giữa giờ làm việc, không chỉ mục nào trong bốn cái có thêm lượt đọc.

Lợi ích:

- Trả lại khoảng 9,2 GB đĩa ngay khi bỏ (DB 481 GB lúc đo).
- Bớt hai lượt ghi chỉ mục cho mỗi dòng mới và mỗi lần cập nhật không-HOT của `auto_run_steps`. Từ 28/09 bảng có 59,8 triệu
  dòng mới và 15,5 triệu lần cập nhật không-HOT (82 triệu dòng, heap 52 GB). `auto_campaign_run_events` bớt một lượt cho mỗi
  dòng mới (4,4 triệu dòng mới).
- Không mở thêm khả năng cập nhật HOT: các cột bị cập nhật (`status`, `output`, `error`, `duration_ms`, `completed_at`) vốn không
  nằm trong chỉ mục nào.

## Ảnh hưởng

- **Khách:** không thấy gì khác. Mọi câu đọc của Desktop, App Server, WebApp và công cụ hỗ trợ giữ nguyên kế hoạch (xem bảng
  EXPLAIN bên dưới, có kiểm dưới role `aka_agent_desktop` với RLS).
- **Logic nghiệp vụ:** không đổi dữ liệu, ràng buộc, hàm, quyền, trigger. Ba chỉ mục không phải chỉ mục duy nhất, không ràng
  buộc, view, replica identity, cluster, thống kê mở rộng hay publication nào dựa vào chúng.
- **Hệ thống đang chạy:**
  - `DROP INDEX CONCURRENTLY` không khoá đọc / ghi. Nó giữ khoá SHARE UPDATE EXCLUSIVE, chỉ chặn autovacuum, ANALYZE và DDL khác
    trên bảng trong lúc chạy. Nó chờ các giao dịch đang mở bảng kết thúc.
  - Kế hoạch đã cache của các phiên sẽ được lập lại; câu của app vẫn ra cùng kế hoạch.
  - Không nạp lại PostgREST. Hai bảng không nằm trong publication Realtime nào.
- **Câu điều tra tay và tác vụ hẹn giờ:**
  - Câu lọc `(run_id, node_id)` / `(run_id, block_name)` chậm hơn vài lần nhưng vẫn đúng (số đo bên dưới).
  - Câu tay lọc `auto_campaign_run_events` chỉ theo `target_type` sẽ quét cả bảng (heap 18 GB). Kiểu câu này chỉ chạy một lần
    trong 66 ngày (08/10).

## Ai đọc hai bảng

Tìm trên nhánh đang dùng của mọi repo (akaAgent `dev_3`, akaAgentWebApp `dev_1` + `dev`, SqlServerDashboard `main`,
akaAgentChatApi `main` + `dev`, `akabiz-zalo-gateway` `main`, akaAgentChatWeb, akaBizApi và các repo akaBiz khác). Đã tìm cả
hàm DB, view, chính sách RLS, job cron, khoá ngoại và thư mục Edge riêng ngoài Git.

| Nơi đọc | Câu |
|---|---|
| Desktop `listRunSteps` ([runV2Repository.ts](../src/main/data/repositories/runV2Repository.ts)), WebApp `aka-agent-control.assistant.ts` | `run_id = ? ORDER BY started_at` |
| Desktop `listCampaignRunIdsWithErrorSteps`, WebApp `readErrorStepRunIds` | join `auto_runs` theo `campaign_id`, `status = 'error'` |
| SqlServerDashboard `campaign-support-claude-host.ts` (`readRunSteps`) | `run_id = ? [AND id > ?] ORDER BY id LIMIT n` |
| Hàm `aka_agent_engine_trace_v1(bigint,bigint,integer)` (md5 định nghĩa `c021bc39…`), hàm DB duy nhất nhắc `auto_run_steps` | `run_id = ar.id ORDER BY id LIMIT 300` |
| Khoá ngoại `auto_run_steps_run_id_fkey` (NO ACTION) khi xoá `auto_runs` | `run_id = $1 FOR KEY SHARE`; `auto_runs` không có dòng nào bị xoá từ 28/09 |
| Desktop [campaignRunEventRepository.ts](../src/main/data/repositories/campaignRunEventRepository.ts), WebApp `foundFacebookGroupCards.ts` / lịch sử chạy | theo `campaign_id` (kèm `is_user_visible` / `event_type` / `status` / con trỏ), theo `campaign_input_data_id`, ảnh chụp theo `run_id` |
| SqlServerDashboard (campaign-context, expired-priority-data, trial-content-accounts, agent-data, renewal, history, research-data) | luôn lọc `campaign_id` (kèm khung `created_at`, `account_id`, `campaign_input_data_id`) |

akaAgentChatApi, gateway, akaAgentChatWeb, akaBizApi (`origin/main`) không đọc hai bảng. Nhánh cục bộ của akaBizApi có bản sao
cũ của `aka-agent-control`, cùng các câu chỉ lọc `run_id` / `campaign_id` như WebApp. Không hàm, view hay job cron nào nhắc
`auto_campaign_run_events`. Không code nào lọc theo `target_type`, `node_id` hay `block_name`. Chính sách RLS của Desktop chỉ dùng
`run_id` / `campaign_id` / `run_step_id`.

## EXPLAIN từng câu khi đã ẩn ba chỉ mục

Ẩn bằng `hypopg_hide_index`: chỉ có hiệu lực trong phiên, không ghi gì, chỉ áp cho EXPLAIN thường. Tham số thật: lượt 8059102
(45 bước), chiến dịch 67273 (có bước lỗi), 62627 (nhiều sự kiện nhất), 67073 (thẻ nhóm), 67267 (ảnh chụp), data 18118255, tài
khoản 12362.

| # | Câu | Trước | Sau khi ẩn |
|---|---|---|---|
| R1 | Desktop `listRunSteps` / WebApp | `idx_run_steps_run` | giống |
| R2, R2b | lượt có bước lỗi (cả bản lọc hôm nay) | `idx_runs_campaign` → `idx_run_steps_run` | giống |
| R3, R3b | SqlServerDashboard `readRunSteps` | `idx_run_steps_run` | giống |
| R4 | câu trong `aka_agent_engine_trace_v1` | `auto_runs_pkey` → `idx_run_steps_run` | giống |
| R5 | khoá ngoại khi xoá `auto_runs` | `idx_run_steps_run` | giống |
| E1, E1b, E1c | Desktop `listRunEvents` (thường / hiện cho khách / theo `event_type`) | `campaign_time` / `user_visible` / bitmap `campaign_time` + `event_type` | giống |
| E2, E2b | thẻ nhóm tìm được (trang đầu / con trỏ) | `campaign_time` | giống |
| E3 | sự kiện theo data | `input_data_time` | giống |
| E4 | ảnh chụp theo lượt | bitmap `run_sequence` + `campaign_time` | giống |
| E5, E5b | WebApp lịch sử chạy (trang / đếm) | `user_visible` | giống |
| E6–E10 | SqlServerDashboard (context, expired-priority ×2, trial-content-accounts, agent-data, renewal) | `campaign_time` / `input_data_time` | giống |
| R6 | tay: dò `(run_id, node_id)` | `idx_run_steps_node` | `idx_run_steps_run` + lọc |
| R7 | tay: dò `(run_id, block_name)` | `idx_run_steps_block_name` | `idx_run_steps_run` + lọc |
| R8 | tay: tác vụ hẹn giờ `bo-qua-cau-17235` | `idx_run_steps_node` | `idx_run_steps_run` + lọc |
| E11 | tay: lọc chỉ theo `target_type` | Index Only Scan `target_type` | **Parallel Seq Scan** (18 GB) |

Dưới role `aka_agent_desktop` (RLS thêm điều kiện sở hữu), R1, R2, E1b và E2 cũng giữ nguyên kế hoạch khi ẩn.

Kiểu câu E11 chỉ xảy ra một lần (08/10): lượt đọc đó trả 6,7 triệu dòng qua chỉ mục. Hai chỉ mục `(run_id, …)` chưa từng bị quét
cả chỉ mục từ 28/09: tổng số dòng đọc qua chúng chỉ 457 nghìn và 115 nghìn. Vì vậy không có câu nào lọc riêng `node_id` /
`block_name` sẽ chuyển sang quét cả bảng.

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

Đo thật câu R8 (297 lượt chạy). Không đo được EXPLAIN ANALYZE khi ẩn chỉ mục (hypopg chỉ ẩn cho EXPLAIN thường), nên đo bằng câu
viết lại để không dùng được `node_id` trong chỉ mục (`s.node_id || '' = …`):

| | Hiện tại (`idx_run_steps_node`) | Sau V712 (`idx_run_steps_run` + lọc) |
|---|---|---|
| Cache nóng | 11 ms, 2.379 trang | 38 ms, 9.472 trang |
| Cache nguội | 2,8 s | 5,4 s |

Mỗi lượt chạy đọc khoảng 21 bước thay vì 1. Câu điều tra quét vài chục nghìn lượt sẽ chậm tương ứng.

## Thứ tự apply

V712 không phụ thuộc migration, deploy hay bản app nào khác. Apply trước hay sau các việc cùng đợt đều được; không cần build
Desktop, deploy API hay nạp lại PostgREST.

1. Trước khi apply: kiểm lại sổ `supabase_migrations.schema_migrations` và `git log --all` (số V712 chưa bị dùng), nhánh đã merge
   hoặc anh chỉ định chạy từ nhánh PR.
2. Ngoài giờ cao điểm, từ checkout đã `supabase link` (worktree không có `supabase/.temp`, nên thêm `--workdir`), đo lại:

```bash
node scripts/apply-v712-drop-redundant-run-indexes.cjs --measure --workdir=/Users/lequangnhut/Repos/akaAgent
```

   Xem `idx_scan_delta` của ba chỉ mục so với mốc 17:23 VN 03/12:
   - `idx_campaign_run_events_target_type` tăng: có câu mới lọc `target_type`; dừng, tìm nguồn.
   - Hai chỉ mục `auto_run_steps` tăng: đối chiếu bảng thứ hai (câu cấp trên cùng có nhắc `node_id` / `block_name` /
     `target_type`, chỉ giữ câu vài phút gần nhất) và các câu điều tra tay ở trên. Câu của app thì dừng.
3. Apply bằng đúng ba số `idx_scan_now` vừa xem. Script tự đo lại và dừng nếu số đã đổi, rồi chạy lần lượt:
   1. preflight;
   2. `DROP INDEX CONCURRENTLY idx_run_steps_node`;
   3. `DROP INDEX CONCURRENTLY idx_run_steps_block_name`;
   4. `DROP INDEX CONCURRENTLY idx_campaign_run_events_target_type`;
   5. postflight;
   6. ghi sổ, so md5 sổ với md5 file.

   Mỗi bước là một request riêng.

```bash
node scripts/apply-v712-drop-redundant-run-indexes.cjs --apply --expect-scans=<node>,<block_name>,<target_type> --workdir=/Users/lequangnhut/Repos/akaAgent
```

4. Sau apply:
   - Xem log API / Postgres trong 10–15 phút: không có lỗi 5xx mới, không có câu chậm mới trên hai bảng.
   - Chạy lại `--measure`: ba chỉ mục `present = false`, `idx_run_steps_run` vẫn hợp lệ.
5. Ghi biên nhận vào `migrations/snapshots/drop-redundant-run-indexes-v712/apply-receipt.json` (giờ apply, version sổ, md5, số đo
   trước apply, lỗi 5xx trong phút apply), rồi cập nhật [trạng thái hiện tại](agents/CURRENT_STATE.md) và CLAUDE.md.

Preflight dừng nếu:

- sổ đã có V712;
- `idx_run_steps_run` không hợp lệ hoặc khác định nghĩa;
- một chỉ mục khác định nghĩa đã đọc; là duy nhất / khoá / replica identity / cluster; hoặc có ràng buộc hay đối tượng phụ thuộc;
- đang có lệnh dựng chỉ mục trên hai bảng.

Phiên Management API có `statement_timeout = 2min` và `lock_timeout = 0`. Lệnh bỏ bị ngắt có thể để lại chỉ mục INVALID (không
dùng để đọc, vẫn tốn ghi). Khi đó chạy lại `--apply` với `-` cho chỉ mục đã bỏ (ví dụ `--expect-scans=-,156373,1`). Các lệnh bỏ
có `IF EXISTS`, và preflight nhận bản INVALID đúng định nghĩa.

## Kết quả apply (03/12/2026)

- **Trước apply:**
  - 17:51 VN: sổ chưa có V712 (số cao nhất V713, của phiên khác). DB có 9 phiên đang chạy, không giao dịch nào mở quá 1 phút,
    không vacuum hay lệnh dựng chỉ mục nào trên hai bảng.
  - Đo 17:54:05 VN: `idx_run_steps_node` 315.616 lượt (+380 so với mốc, một đợt lúc 17:50:16), `idx_run_steps_block_name`
    156.373, `idx_campaign_run_events_target_type` 1.
  - Đợt 17:50 không truy được câu: không còn trong `pg_stat_statements`, log Postgres không ghi, không phiên nào đang chạy, không
    phải câu khoá ngoại hay hàm trace. Code app không lọc `node_id` và câu app không dùng chỉ mục này, nên xếp vào câu điều tra
    tay.
- **Apply:** 17:54:11–17:54:18 VN. Ba lệnh bỏ mất 2,1 s / 2,0 s / 1,7 s (gồm thời gian gọi CLI). Preflight và postflight đạt;
  md5 sổ bằng md5 file.
- **Sau apply:**
  - `auto_run_steps` còn `auto_run_steps_pkey` + `idx_run_steps_run`: tổng chỉ mục khoảng 12 GB → 3.313 MB.
  - `auto_campaign_run_events` còn 6 chỉ mục: 7.146 → 6.899 MB.
  - DB 481 GB (16:59) → 472 GB (17:54). Mọi chỉ mục còn lại hợp lệ.
  - EXPLAIN thật cả 26 dạng câu: khớp đúng kế hoạch dự đoán lúc ẩn chỉ mục.
- **Log 17:52–17:56 VN:**
  - Các yêu cầu tới hai bảng (576–1.000 / phút) không có lỗi nào; p99 của hai bảng 105–144 ms (trước apply 101–140 ms).
  - Toàn API có 3 lỗi 5xx không liên quan: 2 lần `rpc/aka_agent_claim_account_operation` chạm trần 3 giây (cùng giờ đã có 9 lần
    trước apply), 1 lần `GET contacts` 8 giây.
  - Log Postgres chỉ có ba lệnh DROP.

## Gỡ

Chỉ cần khi câu điều tra tay quá chậm; code app không dùng ba chỉ mục này.

File gỡ chạy năm phase, mỗi phase một lần gửi, theo thứ tự:

1. preflight: dừng nếu còn bản INVALID cùng tên, hoặc đang có lệnh dựng chỉ mục.
2. `CREATE INDEX CONCURRENTLY idx_run_steps_node ON public.auto_run_steps USING btree (run_id, node_id)`.
3. `CREATE INDEX CONCURRENTLY idx_run_steps_block_name ON public.auto_run_steps USING btree (run_id, block_name)`.
4. `CREATE INDEX CONCURRENTLY idx_campaign_run_events_target_type ON public.auto_campaign_run_events USING btree (target_type)`.
5. postflight: ba chỉ mục hợp lệ, đúng định nghĩa cũ; xoá dòng sổ V712.

Có thể gỡ riêng một chỉ mục: chạy preflight, phase `create_*` của chỉ mục đó, rồi postflight. Lưu ý postflight chỉ xoá dòng sổ
khi đủ cả ba chỉ mục.

`CREATE INDEX CONCURRENTLY` không khoá ghi nhưng quét heap hai lượt (`auto_run_steps` 52 GB, `auto_campaign_run_events` 18 GB),
nên dài hơn trần 2 phút của `supabase db query --linked`. Vì vậy chạy các phase `create_*` trong phiên đặt được
`SET statement_timeout = 0;` trước, ví dụ psql tới DB akachat. Đây là kết nối mới, nên phải được anh đồng ý hoặc anh tự chạy.
Lệnh bị cắt giữa chừng để lại chỉ mục INVALID vẫn tốn ghi: `DROP INDEX CONCURRENTLY IF EXISTS`, rồi chạy lại phase đó. File gỡ
không dùng `COMMENT ON INDEX`, vì `pgrst_ddl_watch` nạp lại schema khi gặp `COMMENT`.

## Đã kiểm

- Định nghĩa, kích thước, lượt đọc, phụ thuộc (ràng buộc, `pg_depend`, view, RLS, replica identity, cluster, thống kê mở rộng,
  publication), event trigger PostgREST, cửa sổ thống kê (khởi động 28/09).
- Code đọc hai bảng trên nhánh đang dùng của mọi repo (mục "Ai đọc hai bảng"); hàm DB, job cron, khoá ngoại.
- EXPLAIN 26 dạng câu khi ẩn ba chỉ mục, cộng 4 câu dưới role Desktop: 22 câu app không đổi. 3 câu tay chuyển sang
  `idx_run_steps_run`. 1 câu tay lọc `target_type` quét cả bảng.
- Đo thật câu của tác vụ hẹn giờ (nóng / nguội).
- `--measure` qua đường `--linked` thật (17:26 VN 03/12: delta 0).
- Diễn tập trên PostgreSQL 17.11 cục bộ, với bảng và chỉ mục giống production (`pg_get_indexdef` trùng từng chữ):
  - `--measure`.
  - `--apply` sai số: dừng trước preflight. `--apply` đúng số: md5 sổ bằng md5 file.
  - Chạy lại khi đã có sổ: preflight chặn. Dừng sau bước bỏ rồi chạy tiếp với `--expect-scans=-,-,-`: ghi sổ được.
  - Gửi cả file một lần: lỗi `DROP INDEX CONCURRENTLY cannot run inside a transaction block`, không bỏ gì.
  - Thiếu `idx_run_steps_run` hoặc chỉ mục khác định nghĩa: preflight chặn. Chỉ mục INVALID: preflight nhận, lệnh bỏ dọn được.
  - Gỡ đủ năm phase: md5 định nghĩa trùng production, dòng sổ bị xoá. Gỡ khi còn bản INVALID: preflight gỡ chặn, và nếu vẫn chạy
    thì postflight gỡ chặn.
- `tsc` (node, web) và `npm run build`: đạt.

## Chưa kiểm

- Thời gian dựng lại thật trên production (chưa gỡ).
- Nguồn của đợt 380 lượt đọc `idx_run_steps_node` lúc 17:50 VN 03/12, ngay trước apply. Nếu đó là việc định kỳ của ai, câu đó từ
  nay đọc theo `idx_run_steps_run` rồi lọc, chậm hơn vài lần.
- Kế hoạch với tham số thật khác mẫu đã chọn. Kế hoạch dưới role `aka_agent_desktop` chỉ kiểm R1, R2, E1b, E2.
- Câu điều tra tay đã bị đẩy khỏi `pg_stat_statements` trước khi đo (ví dụ câu đọc `idx_run_steps_block_name` ngày 26/11).
- Desktop / App Server bản cũ đang chạy ở máy khách: không có mã nguồn của từng bản. Lịch sử `runV2Repository.ts` không có câu
  nào lọc `node_id` / `block_name`, và `pg_stat_statements` không thấy câu như vậy.
