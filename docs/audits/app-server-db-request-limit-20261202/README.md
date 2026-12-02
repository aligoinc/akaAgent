# App Server: giới hạn request DB đồng thời, không đọc lại từng tài khoản khi mất mạng, xoay vòng server.log — 02/12/2026

Anh duyệt "Đồng ý sửa cả 3" (02/12/2026) sau khi đọc số liệu bên dưới. Nhánh `claude/app-server-supabase-backoff` (nền `dev_3` `1d6f1918`).
**Chưa build bộ cài, chưa cài lên VPS.** Merge PR không phải chỉ thị build / cài App Server.

## Sự cố

Sáng 02/12/2026 (VPS 103.153.72.222 chạy App Server 11.1.0 chung với SQL Server, IIS, Makeonce của web akaBiz cũ) web akaBiz cũ
load 10–19 giây, mở TCP tới VPS mất 2–4 giây trên mọi cổng, RDP trễ 3–10 giây. Khởi động lại App Server lúc 11:44 VN là hết ngay;
khoảng 30 phút sau các chỉ số của App Server lại xấu dần.

`[ServerHealth]` của `server.log` (gộp 10 phút, giờ VN; `cpu` là % một nhân của tiến trình App Server):

| Khung | CPU cả máy | cpu | dbReq / 10 phút | dbP99 | connErr / 10 phút | inflight lớn nhất | stallMax |
|---|---|---|---|---|---|---|---|
| 01/12 09:00–11:40 | 27–37% | 104–148 | 96–109 nghìn | 0,3–1,9 s (một lần 12,4 s) | 0–1 | 18–117 (một lần 707) | 0 (một lần 6,1 s) |
| 02/12 07:30–09:00 | 16–37% | 50–94 | 46–69 nghìn | 0,5–1,1 s (một lần 6,8 s) | 0–1 | 14–83 | 0 (một lần 3,7 s) |
| 02/12 09:00–09:40 | 54–62% | 115–127 | 64–79 nghìn | 2,5 → 8 s | 0–5 | 82 → 223 | 0 |
| 02/12 09:40–11:40 | 47–57% | 116–132 | 57–69 nghìn | 18–39 s | 180–1.850 | 600–1.322 | tới 10 s |
| 02/12 11:50–12:20 (sau khởi động lại) | 41–52% | 91–106 | 42–46 nghìn | 8,7 → 20,9 s | 0 → 229 | 232 → 615 | 2–3,6 s |

- App Server không làm nhiều hơn hôm trước (ít request hơn, CPU tiến trình tương đương); cả máy bận hơn 20–25 điểm CPU (Task Manager
  lúc đó: Makeonce có lúc 36% cả máy). Ghi chú 27–30/11 trong CLAUDE.md: App Server còn đứng theo đĩa khi SQL Server cùng máy đọc nặng.
- Khi không theo kịp, App Server vẫn mở request mới: `inflight` dồn tới 1.322, mỗi request một kết nối HTTPS (Get-NetTCPConnection
  lúc 11:20: 1.560 kết nối Established, 1.525 Bound, 189 FinWait1 của tiến trình App Server; ~560 tới hai IP Cloudflare của
  `cgjbsmqtfhqvttudyjzq.supabase.co`), rồi `connErr`, `TypeError: fetch failed` (log App Server: 840 / 4.651 / 3.132 mỗi giờ 09–11h)
  và cả VPS nghẽn.
- `edge_logs` của akachat lọc theo IP VPS: mọi request tới nơi đều 2xx (0 lần 4xx / 5xx 07:30–12:00), origin 50–140 ms ⇒ DB không lỗi.
  Request thành công từ VPS dừng ở ~185–200 nghìn / 30 phút từ 09:30 (01/12 cùng giờ: 305–316 nghìn).
- Trong lỗi: `Scheduler tick error: Failed to get eligible accounts: TypeError: fetch failed` 3.111 lần, `Failed to batch-read pending
  campaigns; reading accounts individually` 625 lần trong ~3 giờ.

## Sửa

1. [serverRequestLimiter.ts](../../../src/main/data/serverRequestLimiter.ts) + [supabaseClient.ts](../../../src/main/data/supabaseClient.ts):
   client DB chung của App Server tối đa 150 request đang bay, quá thì xếp hàng; chỉnh bằng `AKA_AGENT_SERVER_DB_MAX_CONCURRENCY`
   (10–1000). Request chờ bị huỷ theo `signal` của nơi gọi; nhả lượt khi có header phản hồi hoặc lỗi. Không thử lại, không đổi
   timeout / nội dung. Desktop không đổi. Chọn 150: lúc khoẻ `inflight` lớn nhất 14–117 (01/12 và sáng 02/12), lúc hỏng 600–1.322.
2. [serverHealthMonitor.ts](../../../src/server/main/serverHealthMonitor.ts): thêm `dbActive`, `dbQueued`, `dbQueueMax`, `dbWaited`,
   `dbWaitMaxMs` vào dòng mỗi phút ([index.ts](../../../src/server/main/index.ts) nối nguồn).
3. [campaignScheduler.ts](../../../src/main/services/campaignScheduler.ts) `loadPendingCampaignsForTick`: lỗi mạng
   (`isSchedulerConnectivityError`) ném tiếp ra `tick()` (log "Không kết nối được…" một lần, lượt sau thử lại) thay vì đọc từng tài
   khoản; lỗi khác giữ nhánh đọc từng tài khoản. Áp cho cả Desktop: trước đây lỗi mạng ở lô thì lần đọc từng tài khoản đầu tiên
   cũng lỗi và ra đúng nhánh này, giờ ra ngay.
4. [serverFileLogger.ts](../../../src/server/main/serverFileLogger.ts): xoay vòng cả khi đã có `server.log.1` (xoá bản cũ rồi đổi tên);
   hỏng thì ghi tiếp file hiện tại và 60 giây sau mới thử lại. Trước đây có `.1` là thôi xoay: `server.log` trên VPS 110 MB từ 13/10.

## Kiểm chứng (Mac, 02/12/2026)

- `npx tsc --noEmit -p tsconfig.node.json`, `npx tsc --noEmit -p tsconfig.web.json`: sạch.
- `npm run build:server`, `npm run build`: xong; bundle Server có `AKA_AGENT_SERVER_DB_MAX_CONCURRENCY` và `dbQueueMax`.
- `node scripts/server-db-request-limiter-smoke.cjs`: 7/7 (giới hạn, thứ tự, huỷ khi chờ qua `init.signal` / `Request.signal`,
  signal đã huỷ, fetch lỗi vẫn nhả lượt, xoay vòng khi có `.1`, xoay vòng hỏng vẫn ghi).
- `node scripts/server-rest-request-reduction-smoke.cjs`: 19/19 (thêm ca lỗi mạng không đọc từng tài khoản).
- `ELECTRON_RUN_AS_NODE=1 node_modules/.bin/electron scripts/server-health-monitor-smoke.cjs`: 7/7 (thêm trường hàng DB).

Chưa kiểm: Windows thật, App Server với ~1.300 tài khoản, tải VPS thật. Sau khi cài lên VPS, đọc `dbQueued` / `dbWaitMaxMs` /
`inflight` / `connErr` của `[ServerHealth]` lúc cao điểm để xác nhận hàng chờ chặn được lúc dồn request.
