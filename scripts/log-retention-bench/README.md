# Bench giữ dữ liệu 7 bảng log (Postgres cục bộ)

Đi kèm [docs/LOG_RETENTION_PLAN_20261203.md](../../docs/LOG_RETENTION_PLAN_20261203.md). Chỉ chạy trên một cụm Postgres 17 tạm,
dựng trong thư mục làm việc, nghe qua socket riêng, không mở TCP. **Không kết nối production, không phải migration.**

```bash
SOCK_PARENT=/private/tmp/claude-501 bash scripts/log-retention-bench/run.sh <thư mục làm việc> all 0.05
python3 scripts/log-retention-bench/summarize.py <thư mục làm việc>/results
```

- `SOCK_PARENT`: thư mục cha ngắn cho socket (đường dẫn socket phải dưới 104 ký tự).
- `PG_BIN`: mặc định `/opt/homebrew/opt/postgresql@17/bin`.
- Đối số 2: `check` (bài kiểm tính đúng, ~1 phút), `perf` (đo, ~15 phút ở tỉ lệ 0,05), hoặc `all`.
- Thủ tục mẫu hỗ trợ cả 7 bảng; số ngày ≤ 0 là không xoá bảng đó (thiết lập `log_retention.<bảng>.days`).
- Đối số 3: tỉ lệ dữ liệu so với production (0,05 = 1/20, khoảng 8 GB).

## Tệp

| Tệp | Nội dung |
|---|---|
| `schema.sql` | 7 bảng như production (cột, chỉ mục, khoá ngoại, 2 trigger của `ai_log`, 2 bảng intake đã nghỉ); bảng cha chỉ có `id` |
| `days.csv` | Số dòng / ngày và cỡ dòng (heap + TOAST) của 7 bảng, đo chỉ đọc trên akachat ngày 03/12/2026; chỉ là số gộp, không có dữ liệu khách |
| `seed.sql` | Sinh dữ liệu theo `days.csv` và tỉ lệ: id tăng theo thời gian, ~10 bước / lượt, sự kiện chỉ ở lượt Tìm data (~50 / lượt), tỉ lệ heap / TOAST như production |
| `retention.sql` | Thủ tục mẫu `private.aka_agent_log_retention_run` (mục 4 của tài liệu) |
| `correctness.sql` | 22 ca kiểm tính đúng; `run.sh` thêm 1 ca hai lượt chạy cùng lúc |
| `correctness_decided.sql` | 8 ca với cấu hình anh chốt 03/12/2026 (bước 60, lượt 90, log 90; không xoá 4 bảng còn lại); tổng cộng 31 ca |
| `experiments_*.sql` | Chi phí khoá ngoại khi xoá, đo trong giao dịch rồi `ROLLBACK` |
| `writers/*.sql` | Tải ghi / đọc giả lập app cho `pgbench` (gấp 3 giờ cao điểm production) |
| `sampler.sql` | Lấy mẫu phiên chờ khoá mỗi 200 ms |
| `vacuum_after.sql` | VACUUM sau khi xoá, giới hạn tốc độ như autovacuum production |
| `summarize.py` | Tổng hợp thời gian / WAL từng lô, độ trễ tải ghi, mẫu chờ khoá |
| `v714-smoke.sh`, `v714-setup.sql`, `v714-checks.sql` | Kiểm migration chính thức V714 (p1 chỉ mục, p2 thủ tục, hai file gỡ): giả lập role / sổ migration / pg_cron của Supabase, 30 ca |
| `p1-cron-local-test.sh` | Kiểm cách chạy p1 bằng job pg_cron một lần (`migrations/snapshots/log-retention-v714/p1-cron-*.sql`): pg_cron giả, 20 ca |

## Giới hạn

- Dữ liệu nằm sẵn trong RAM máy (32 GB), nên thời gian đọc trang nhanh hơn production, nơi trang cũ phải đọc từ đĩa.
  Tài liệu quy đổi bằng tốc độ đọc trang lạnh đo trên production.
- Chuỗi giả là hex ngẫu nhiên, nén kém hơn JSON / chữ thật, nên WAL đo được là cận trên.
- Bảng cha chỉ có `id`: xoá bảng con không đọc bảng cha, nên không ảnh hưởng số đo xoá.
