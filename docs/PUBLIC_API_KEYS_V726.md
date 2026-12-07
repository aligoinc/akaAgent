# Khoá API cho Public API akaAgent (V726)

05/12/2026. Anh yêu cầu "đánh giá khả năng chống lạm dụng/spam của API public akaChat và akaAgent, cập nhật về đúng chuẩn", rồi chốt: khoá API riêng cho akaAgent, làm như khoá tổ chức của akaChat; mức giới hạn cao hơn mức an toàn của chiến dịch và lưu trong DB để sửa được; rồi chốt thêm giới hạn tính theo tổ chức, mọi khoá của tổ chức dùng chung (tạo thêm khoá không được thêm lượt). Anh chốt các mức giới hạn như đề xuất ngày 07/12/2026. Chưa apply, chưa deploy.

## Vì sao

Hai API nhóm data của API Web (`GET /api/aka-agent/public/v1/data-groups`, `POST …/data-groups/add-members`) chỉ hỏi `username`. Ai biết username của một nhân viên (dạng `<tổ chức>.<SĐT>`) là đọc được danh sách Nhóm data và đẩy tới 10.000 dòng mỗi request vào nhóm của người đó, không giới hạn số request. Hai API chuyển dữ liệu (`/api/aka-agent/migrations/sql-account`, `/sql-zalo-web`) không thuộc Public API: anh chốt 05/12/2026 giữ nguyên, không đụng.

## DB (`migrations/migration_v726_public_api_tokens.sql`)

Chỉ thêm đối tượng mới; ba hàm public chỉ `service_role` (API Web).

| Đối tượng | Việc |
| --- | --- |
| `auto_public_api_tokens` | Khoá theo tổ chức: `selector` (12 ký tự, duy nhất), `token_hash` (SHA-256 của nguyên chuỗi khoá), `token_prefix`, tên, hạn, thu hồi, lần dùng gần nhất (ghi nhiều nhất mỗi phút một lần). RLS bật, không cấp cho anon / authenticated / Desktop / Chat. |
| `auto_public_api_organization_usage` | Bộ đếm lượt của từng tổ chức, mọi khoá dùng chung: đọc / ghi theo phút, số dòng theo giờ (cửa sổ cố định). Mỗi tổ chức một dòng, tạo ở lượt gọi đầu; cập nhật bằng `INSERT … ON CONFLICT DO UPDATE … WHERE` nên đếm đúng cả khi nhiều request cùng lúc. RLS bật, không cấp cho ai. |
| `aka_agent_control_public_api_tokens(staff, org, action, payload)` | Web: `list` (≤ 100), `create` (selector + băm từ API, tên 1–100 ký tự, hạn ≤ 367 ngày, tối đa 20 khoá đang dùng, khoá advisory theo tổ chức), `revoke`. Chỉ quản trị viên tổ chức (`org_staff.is_admin` hoặc `org_organization.staff_admin_id`), kiểm lại mỗi lần gọi. |
| `aka_agent_public_api_authenticate(selector, hash, kind, read_limit, write_limit)` | Một lượt gọi DB: tra khoá theo selector + băm, còn hạn, chưa thu hồi; tính hạn mức đọc / ghi của tổ chức sở hữu khoá theo cửa sổ cố định 1 phút. Trả `ok` (kèm `organizationId`, `remaining`, `resetAt`) / `rate_limited` / `invalid`. |
| `aka_agent_public_api_consume_rows(token_id, rows, rows_per_hour)` | Số dòng đẩy vào Nhóm data mỗi giờ của tổ chức sở hữu khoá; đủ chỗ thì cộng cả lô, không đủ thì không cộng gì; khoá đã thu hồi / hết hạn trả `token_inactive`. |
| `auto_system_settings` `public_api.limits` | `{"orgReadPerMinute":300,"orgWritePerMinute":120,"orgRowsPerHour":100000,"invalidTokenPerIpPerMinute":20}`, mức của một tổ chức. API đọc lại mỗi 60 giây; trường thiếu / sai / ngoài khoảng dùng mặc định trong code. Anh chốt các mức này 07/12/2026. |
| `auto_system_settings` `public_api.legacy_username_organizations` | Mảng ID tổ chức còn được gọi chỉ bằng username trong lúc chuyển; `[]` = mọi request phải có khoá. |

Tạo bảng và hàm làm PostgREST nạp lại schema: apply ngoài giờ làm việc. Bản gỡ `migrations/rollback_v726_public_api_tokens.sql` xoá cả khoá khách đã tạo; đưa API Web về bản không đọc khoá trước khi gỡ.

## API Web (akaAgentWebApp, nhánh `claude/public-api-keys`)

- Xác thực ở `onRequest`, trước khi đọc body: `apps/api/src/modules/aka-agent-public/aka-agent-public.auth.ts`. Khoá `akaagent_org_<selector>.<bí mật>` qua `Authorization: Bearer`; username phải thuộc tổ chức của khoá (khác tổ chức trả như không tìm thấy).
- RAM mỗi tiến trình: khoá bị từ chối trả 401 không hỏi DB 60 giây; khoá hết lượt trả 429 không hỏi DB tới hết cửa sổ; một IP (từ `Fly-Client-IP`, không theo X-Forwarded-For) gửi quá `invalidTokenPerIpPerMinute` khoá sai trong 1 phút bị chặn tới hết phút.
- 429 kèm `Retry-After`, `RateLimit-*` kiểu cũ và `RateLimit-Policy` / `RateLimit` chuẩn IETF.
- Cài đặt chung → Khoá API (quản trị viên tạo / thu hồi, chuỗi khoá hiện một lần); trang tài liệu Public API có header khoá trong ví dụ.
- Chi tiết, mã lỗi, thứ tự đưa lên: akaAgentWebApp `docs/PUBLIC_API.md` mục "Khoá API và giới hạn".

## Kiểm

```sh
CHAT_REPO=/Users/lequangnhut/Repos/akaAgentChatApi LC_ALL=C node scripts/public-api-keys/v726-smoke.cjs
```

12 nhóm trên Postgres 17 cục bộ: từ chối chạy lại, quyền / RLS / mặc định, luật quản trị viên, kiểm dữ liệu tạo, trần 20 khoá, đếm đọc / ghi và qua cửa sổ, hai khoá cùng tổ chức dùng chung lượt (tổ chức khác đếm riêng), lần dùng gần nhất ghi nhiều nhất mỗi phút, khoá sai / hết hạn / thu hồi, 40 request đồng thời từ hai khoá của một tổ chức với mức 10 ra đúng 10, số dòng mỗi giờ theo tổ chức, gỡ rồi apply lại.

Từ đầu tới cuối với API Web thật: akaAgentWebApp `scripts/public-api-keys/api-db-e2e.mts` (12 nhóm, cách chạy ở akaAgentWebApp `docs/PUBLIC_API.md` mục "Khoá API và giới hạn"; 07/12/2026 đạt 12/12). Bài này dựng lại quyền mặc định của Supabase trên production (bảng / sequence / hàm mới trong `public` tự cấp cho anon, authenticated, service_role), nên kiểm được V726 tự thu lại quyền; bài smoke ở trên không có quyền mặc định đó.

Kiểm chỉ đọc trên production 07/12/2026: sổ migration chưa có V726 (đã có V724, V725, V727, V728), chưa có bảng / hàm / dòng cài đặt nào của V726, các cột hàm dùng (`org_staff.is_admin`, `is_active`, `deleted_at`, `org_organization.staff_admin_id`, `auto_system_settings.value` kiểu text) đều có. Đọc lại sổ ngay trước khi apply.

**Đã apply akachat 15:24:47 VN 07/12/2026** theo yêu cầu ("apply luôn đi xong rồi merge"; sổ `20261207082447`, md5 sổ = file, không apply lại). Hậu kiểm: hai bảng bật RLS, ba hàm SECURITY DEFINER, chỉ `service_role` có quyền, hai dòng cài đặt đúng; PostgREST nạp lại schema 7,7 giây, 1 lỗi 500, 0 lỗi 503. Biên nhận: `migrations/snapshots/public-api-keys-v726/apply-receipt.json`.

## Thứ tự đưa lên

1. Apply V726 ngoài giờ làm việc (đã apply 07/12/2026).
2. Quyết danh sách chuyển tiếp: tổ chức đang gọi Public API không khoá được thêm vào `public_api.legacy_username_organizations` hoặc được báo tạo khoá trước khi deploy, không thì bị 401 ngay sau deploy. Lượt đẩy data để lại dấu ở `auto_data_ingest_batches` (`kind = 'api'`, `request_id like 'public:data-group:%'`): đọc 05/12/2026 chỉ có tổ chức 2342 (1 nhân viên, 6 lượt 02–04/12). Lượt chỉ đọc danh sách nhóm không ghi gì vào DB; chỉ thấy trong log Fly của `aka-agent-web-app` (giữ khoảng 1 giờ).
3. Deploy WebApp.
