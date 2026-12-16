# Công tắc máy chủ dữ liệu Desktop (cloud → Viettel)

Anh chốt 16/12/2026: chuyển Supabase akachat từ cloud Singapore sang máy tự vận hành ở Việt Nam; app Desktop
chuyển bằng công tắc (không dùng add-on Custom domain, không cho tên miền đi vòng về cloud). Phát hành bản có
công tắc từ sớm để khách cập nhật dần; đêm chuyển chỉ bật công tắc.

## Cách chạy

- Hai địa chỉ khóa cứng ([serverTarget.ts](../src/main/data/serverTarget.ts)): `cloud` =
  `https://cgjbsmqtfhqvttudyjzq.supabase.co`, `viettel` = `https://supabase.akabiz.biz`. DB chỉ trả chữ, không trả địa chỉ.
- Lựa chọn ở `userData/server-target.json` (`{"target","changedAt"}`), đọc lúc mở app bằng
  [serverTargetBootstrap.ts](../src/main/data/serverTargetBootstrap.ts), import đầu tiên của `src/main/index.ts`.
  Chưa có file = cloud. Có `SUPABASE_URL` trong môi trường (dev, App Server) thì công tắc không áp dụng;
  App Server không import bootstrap, đổi máy chủ bằng cấu hình ở đêm chuyển.
- Kiểm ([serverSwitchMonitor.ts](../src/main/services/serverSwitchMonitor.ts), nối ở
  [desktopServerSwitch.ts](../src/main/services/desktopServerSwitch.ts)): 3 giây sau khi mở cửa sổ, và khi request DB
  của `desktopFetch` lỗi mạng / 5xx (tối đa mỗi phút một lần). Không hỏi định kỳ.
  1. Hỏi máy đang dùng `POST /rest/v1/rpc/aka_agent_desktop_server_target` (chỉ apikey công khai, hạn 5 giây).
     Trả lời rõ (HTTP 200 + `cloud`/`viettel`) thì làm theo.
  2. Không rõ thì 30 giây sau hỏi lại; vẫn không rõ mới hỏi máy còn lại, chỉ chuyển khi máy đó trả lời rõ là dùng nó.
- Chuyển = ghi file (file tạm + rename, đọc lại) → hộp báo → khởi động lại sau 15 giây (hoặc khi bấm nút).
  Ghi lỗi thì không khởi động lại. Vừa chuyển dưới 10 phút thì giữ nguyên (chống lật qua lại).
- Câu cho khách (anh duyệt nguyên văn 16/12/2026): "Hệ thống đã chuyển máy chủ." / "Ứng dụng sẽ tự khởi động lại sau 15 giây
  để kết nối máy chủ mới." / nút "Khởi động lại ngay".

## DB: [V801](../migrations/migration_v801_desktop_server_target.sql)

**V801 + V802 đã apply akachat 16:15:10–16:15:24 VN 16/12/2026** theo yêu cầu ("apply bây giờ luôn"; sổ `20261216091510` / `20261216091521`, md5 sổ = file, không apply lại; dòng `desktop.server.target` = `cloud` thêm 16:15:16; PostgREST nạp lại schema ~10 giây, 580 request quá 1 giây, 2 lỗi 500 `aka_agent_engine_report_v1`, 0 lỗi 503; [biên nhận](../migrations/snapshots/server-switch-v801-v802/apply-receipt.json)). Viết là V800 / V801, đổi số vì V800 đã thuộc `tiktok_message`.

RPC `public.aka_agent_desktop_server_target()` cùng mẫu `aka_agent_desktop_startup_policy` (SECURITY DEFINER, STABLE,
`search_path=pg_catalog`, chỉ `anon` + `service_role`; md5 thân `f4a68a37…`). Đọc `auto_system_settings`
`desktop.server.target`, chỉ trả khi dòng bật, không bí mật, giá trị `cloud`/`viettel`. V801 không tạo dòng.
Tạo hàm nên PostgREST nạp lại schema: apply ngoài giờ làm việc. Gỡ:
[rollback_v801](../migrations/rollback/rollback_v801_desktop_server_target.sql) (bản có công tắc gặp 404 thì giữ máy đang dùng).

## Đêm chuyển / quay về

- Bật: ghi dòng `desktop.server.target` = `viettel` ở **cả cloud lẫn Viettel** (cloud đã khoá ghi vẫn phải trả lời
  được RPC này). App đang mở chuyển khi request kế tiếp lỗi hoặc lúc mở lại; app đang tắt chuyển lúc mở.
- Quay về: đặt `cloud` ở cả hai nơi. Dữ liệu ghi trên Viettel sau lúc chuyển phải chép ngược riêng.
- Không đặt `viettel` trên DB Viettel khi REST của nó đã mở ra Internet mà cloud vẫn là máy thật (lúc diễn tập):
  máy có cloud chập chờn quá 30 giây sẽ hỏi Viettel và chuyển theo.

## Kiểm

- `node scripts/run-server-switch-smoke-test.cjs` (20 nhóm, gồm cả giờ máy từng bị chỉnh sai; chạy trong thư mục tạm để `.env` không tắt công tắc).
  6 bản cố tình làm hỏng (hỏi máy kia ngay, ghi lỗi vẫn khởi động lại, chuyển khi trả lời trùng, không báo 5xx,
  báo cả khi bên gọi tự huỷ, không giãn cách) đều bị bắt.
- V801 chạy thử 16/12/2026 trên DB thử ở máy Viettel (Postgres 17.6, cùng md5 `aka_agent_desktop_startup_policy`
  với production): giao dịch tự huỷ đạt; áp thật rồi gọi qua cổng API: chưa có dòng `null`, `viettel` / `cloud` đúng,
  không apikey 401, `authenticated` bị chặn; đã gỡ lại, DB thử không còn hàm / dòng.
- `node scripts/server-switch-electron-smoke.cjs`: Electron thật (mạng và hộp báo giả): mở với cloud, công tắc ghi file,
  `app.relaunch()` thật, lần mở sau đọc file và chỉ gọi Viettel; bấm nút thì khởi động lại ngay, không bấm thì sau 15 giây.
- Hai typecheck, `npm run build`, `npm run build:server` sạch; bản build Desktop đọc file lựa chọn trước khi tạo
  địa chỉ kết nối, bản build App Server không đọc.
- 16/12/2026 mã Desktop thật của nhánh này với máy Viettel qua `https://supabase.akabiz.biz` (Caddy chỉ cho IP máy thử;
  akachat-selfhost `scripts/19-desktop-viettel-e2e.sh`): đăng nhập Desktop (function cấp phiên + Auth verify + đăng ký phiên),
  đọc bảng, RPC có kiểm quyền nhân viên, làm mới phiên, Edge Function, Realtime, hỏi công tắc (dòng `viettel` → `viettel`),
  đăng xuất: 10/10 đạt.
- 16/12/2026 bộ cài Windows thật (`npm run build:win`, bản thử `akaAgent-Setup-12.1.0-THU-CONG-TAC.exe`) trên máy ảo của anh,
  đối chiếu nhật ký cloud + Caddy Viettel: mở với cloud → hỏi cloud 404 (15:43:10) → 30 giây sau hỏi lại 404 → hỏi Viettel
  `viettel` → hộp báo → khởi động lại → chỉ gọi Viettel; đăng nhập nhân viên thử (gắn máy, cấp phiên), 232/233 lượt gọi thành
  công (1 lỗi 400 ở lần đăng nhập đầu). Quay về: đặt Viettel `cloud`, mở lại sau chốt 10 phút → hỏi Viettel `cloud` → khởi động
  lại → về cloud (hỏi cloud 15:57:48), 30 giây sau hỏi Viettel trả `cloud` (trùng máy đang dùng) → ở yên cloud.
- Rút ra: khi apply V801 lên cloud nên thêm luôn dòng `desktop.server.target` = `cloud`. Không có dòng thì cloud trả NULL, mỗi lần
  mở app bản mới sẽ hỏi thêm Viettel sau 30 giây (vô hại vì Viettel đang chặn, nhưng thừa).
- Chưa kiểm: bộ cài thật trên Mac, giao diện app đầy đủ với máy Viettel, chuyển khi đang chạy chiến dịch,
  đêm chuyển trọn vẹn cùng công tắc khoá cloud.

## Khoá / mở khoá máy chủ: [V802](../migrations/migration_v802_server_lock.sql)

Một lệnh khoá máy chủ để app / web / server cũ ở đâu cũng không ghi được, một lệnh mở lại khi cần quay về. Áp cho cả
cloud lẫn Viettel (đêm chuyển khoá cloud; quay về thì khoá Viettel). Chạy bằng psql, `CALL` ngoài giao dịch:

```sql
CALL private.aka_server_lock('viettel');            -- ghi công tắc Desktop = viettel rồi khoá
SET default_transaction_read_only = off;            -- phiên đang chỉ đọc sau khi khoá
CALL private.aka_server_unlock();                   -- hoặc unlock('cloud')
```

- Cửa API: `public.aka_agent_block_denied_ip_request` (hàm chạy trước mọi request) trả **503 `AKA_SERVER_MOVED`** khi khoá,
  trừ `aka_agent_desktop_server_target`, `_startup_policy`, `_login_content`. Desktop bản có công tắc gặp 503 → hỏi công tắc → chuyển.
- Database chỉ đọc cho kết nối mới (`ALTER DATABASE … default_transaction_read_only`), ngắt kết nối cũ của authenticator,
  aka_agent_chat_api, supabase_auth_admin, supabase_storage_admin, postgres, pgbouncer. supabase_admin (nền tảng, Realtime trên
  máy tự vận hành) không ngắt được: Realtime vẫn ghi bảng riêng của nó, không phải dữ liệu app. Chương trình cố tình
  `SET default_transaction_read_only = off` vẫn ghi được; app bình thường không làm vậy.
- Tạm dừng mọi cron đang bật, ghi nhớ id; mở khoá bật lại đúng các id đó (job vốn tắt giữ tắt).
- Trạng thái ở `private.aka_server_lock_state`; hàm kiểm `private.aka_server_is_locked()` (SECURITY DEFINER, cùng role với hàm chạy trước request).
- Hàm chạy trước request dựng từ bản production (md5 `ecfc0149…` → `6b06975c…`), chỉ thêm khối V802 ở đầu. Tạo hàm / bảng nên
  PostgREST nạp lại schema: apply ngoài giờ. Gỡ: [rollback_v802](../migrations/rollback/rollback_v802_server_lock.sql) (từ chối khi đang khoá).

Diễn tập 16/12/2026 trên DB thử máy Viettel (cùng Postgres 17.6, cùng md5 hàm chạy trước request, `postgres` không phải
superuser như cloud; akachat-selfhost `scripts/20-dien-tap-khoa.sh`):

| | Trước khoá | Khi khoá | Sau mở khoá |
|---|---|---|---|
| REST đọc bảng / RPC thường / khoá service_role | 200 | 503 `AKA_SERVER_MOVED` (request đầu có thể 503 `57P01` do kết nối bị ngắt) | 200 sau ~1–2 giây PostgREST nạp lại schema (`PGRST002` trong lúc đó) |
| 3 RPC được miễn | 200 | 200 (công tắc trả `cloud`) | 200 |
| Auth tạo người dùng | 200 | 500 (database chỉ đọc) | 200 |
| Storage tải tệp | 200 | `DatabaseReadOnly` | 200 |
| Ghi thẳng database (kết nối mới) | được | `cannot execute INSERT in a read-only transaction` | được |
| Cron thử (2 bật, 1 tắt) | 2 bật | 0 bật, nhớ {1,2} | đúng 2 job đó bật lại, job tắt giữ tắt |

- Báo "còn N kết nối mở trước khi khoá" lúc đầu sai (pg_stat_activity giữ ảnh chụp trong giao dịch); đã thêm
  `pg_stat_clear_snapshot()`, lần 2 báo 0. Gỡ V802 bằng bản gỡ rồi áp lại: đạt.
- Mã Desktop thật đang ở Viettel, Viettel khoá với công tắc `cloud` (qua đường hầm SSH, `scripts/21-desktop-tu-chuyen-khi-khoa.ts`):
  request thường → 503 `PT503` → hỏi Viettel (RPC miễn) → `cloud` → ghi file, khởi động lại: 183 ms.
- Sau diễn tập đã mở khoá, dọn cron / bảng / bucket thử, gỡ V802 + V801: DB thử về như trước.
- Production: PostgREST cloud nạp lại schema 3–8 giây (đo các lần apply trước), nên khoá / mở khoá gây 503 vài giây.
  Cách gọi `CALL` trên cloud (psql qua pooler hay SQL Editor có bọc giao dịch không) cần kiểm khi apply.
