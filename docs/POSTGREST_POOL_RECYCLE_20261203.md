# DB khựng mỗi 30 phút: PostgREST mở lại cả bể kết nối (03/12/2026)

**Luật anh chốt ngày 03/12/2026:** migration làm PostgREST nạp lại schema chỉ apply **ngoài giờ làm việc**, gộp lại thành một
lần (xem [AGENTS.md](../AGENTS.md)). Migration chỉ dữ liệu và CREATE / DROP INDEX không thuộc luật này. Anh yêu cầu apply ngay
trong giờ thì vẫn làm, nhưng nói trước tác động.

## Cơ chế

1. Migration có DDL làm trigger `pgrst_ddl_watch` / `pgrst_drop_watch` gửi `NOTIFY pgrst, 'reload schema'`. Hai trigger này xét:
   CREATE / ALTER / DROP schema, table, view, materialized view, function, trigger, type, rule, foreign table, và COMMENT. Chúng
   không xét index, GRANT hay dữ liệu.
2. PostgREST v14.1 (bản của project, `supabase/.temp/rest-version`) gọi `flushPool` trước mỗi lần nạp lại schema
   (`retryingSchemaCacheLoad` trong `src/PostgREST/AppState.hs`, tag `v14.1`). Giữa giờ đông khách, cả bể kết nối được mở lại
   trong 1–2 giây.
3. `db-pool-max-lifetime` mặc định 1.800 giây (`src/PostgREST/Config.hs`). Kết nối sinh cùng giây nên hết hạn cùng giây và được mở
   lại đồng loạt, cứ 30 phút một lần, tới khi có lần nạp lại kế tiếp. Tham số này không nằm trong danh sách đặt được bằng
   `pgrst.*` trên role `authenticator` (`dbSettingsNames` trong `src/PostgREST/Config/Database.hs`), nên muốn đổi phải nhờ
   Supabase.
4. Mỗi lần mở lại, DB khựng 2–5 giây: hàng chục backend mới cùng nạp cache, có chờ `LWLock:LockManager`. Các RPC của Desktop
   (role `aka_agent_desktop`, `statement_timeout = 3s`) bị huỷ, nhiều nhất là `aka_agent_engine_report_v1` và
   `aka_agent_engine_claim_target_v1`. Các dòng nóng bị dồn khoá: dòng danh mục `auto_campaign_action_detail_statuses` (V713 đã
   bỏ), `auto_campaigns.last_run_at` ghi theo mỗi kết quả, và heartbeat `auto_engine_leases`.

## Bằng chứng (chỉ đọc, ngày 03/12/2026)

- **Đổi pha:** pha của đợt lỗi đổi đúng 3 lần, trùng 3 migration có DDL. Các migration chỉ dữ liệu / chỉ mục (V709, V710, V711,
  `aka_cskh_luat_v4`, V712) không đổi pha.

  | Migration làm nạp lại schema | Giờ apply (VN) | Các đợt sau đó |
  |---|---|---|
  | V708 | 09:28:00 | 09:58:01, 10:28:01, … 13:28:01 |
  | `aka_cskh_viec` (CREATE TABLE) | 13:33:48 | 14:03:48, 14:33:49, … 17:33:49 |
  | V713 | 17:38:41 | 18:08:42, 18:38:42 |

- **Lỗi 5xx (09:20–18:15 VN):** 134/243 lỗi (55%) rơi trong cửa sổ 17 giây quanh các mốc trên; các cửa sổ chỉ chiếm khoảng 1%
  thời gian. Cả 108/108 lỗi `aka_agent_engine_report_v1` nằm trong cửa sổ. Ngày 02/12, sau V706 (13:28:45): 6/6 lỗi
  `engine_report` cũng nằm trong cửa sổ.
- **Dự đoán trước rồi kiểm:** dự đoán đợt 18:38:42. Thực tế:
  - lúc 18:38:43, số phiên đang chạy tăng từ 1–2 lên 38 (27 của PostgREST);
  - toàn bộ bể PostgREST (62 kết nối) có `backend_start` 18:38:42 ×33 và 18:38:43 ×27;
  - p90 của `/rest/v1` tăng từ ~70 ms lên 506–636 ms trong 2–3 giây.

  Mốc của pha cũ, 18:33:47, không có gì xảy ra.
- **Đợt lúc nạp lại:** ngay lúc apply DDL cũng có một đợt (13:33: 24 lần chờ khoá, 10 câu bị huỷ trong phút đó).
- **Sáng 03/12 trước 09:28:** không có nhịp 30 phút. Ban đêm ít tải, bể co lại, các kết nối mở rải rác nên mất đồng bộ.
- **Đã loại:** checkpoint (5 phút một lần, lệch mốc); job cron (job CRM `crm-type19-group-invite-backfill-30d` chậm đúng lúc
  nhưng là nạn nhân); lượt engine theo lịch (`slot_at`) và lượt engine bắt đầu sát mốc (2–4%, đúng mức ngẫu nhiên); App Server
  trên VPS khởi động lại (gửi đều khoảng 9 nghìn request / phút qua mốc đổi pha).

Cách xem pha hiện tại:

```sql
select backend_start, count(*)
  from pg_stat_activity
 where application_name = 'postgrest' and backend_type = 'client backend'
 group by 1 order by 2 desc;
```

Cả bể dồn vào một giây nghĩa là các đợt sẽ rơi vào giây đó cộng N × 30 phút. Kết nối mở từ lúc PostgREST khởi động là kết nối
LISTEN, không tính.

## Lỗi hết giờ không theo nhịp (chưa sửa)

109/243 lỗi 5xx ngày 03/12 nằm ngoài các mốc:

- **`aka_agent_claim_account_operation` (34 lỗi):** vế `EXISTS` trên `auto_campaign_input_data … status = 'đang chạy'` trong
  `claim_zalo_account_runtime_operation` không dùng được các chỉ mục một phần `(campaign_id, status) WHERE is_delete = false`,
  vì câu không có điều kiện `is_delete`. Tài khoản 2989 (149 chiến dịch) mất 640 ms khi cache nguội.
- **`auto_account_contacts` (28 lỗi), `aka_agent_engine_claim_target_v1` (11 lỗi):** câu đếm khung giới hạn và câu chọn data đang
  chờ.
- **`contacts` của gateway (15 lỗi).**

## Hướng còn lại (chưa làm, cần anh duyệt)

- Nhờ Supabase tăng `db-pool-max-lifetime` của PostgREST hoặc thêm độ lệch ngẫu nhiên.
- Hàm `claim_zalo_account_runtime_operation`: thêm `is_delete = false` để dùng chỉ mục. Cần rà nghĩa của dòng đã xoá mà vẫn
  "đang chạy" và làm theo quy trình RPC an toàn.
- Trigger ghi `auto_campaigns.last_run_at` theo mỗi kết quả: chỉ ghi khi lệch quá vài giây, để bớt dồn khoá trên dòng chiến dịch.
