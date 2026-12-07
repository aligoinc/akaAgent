# V728 — ghi tương tác của khách với thông báo (aka noti app, đợt 2)

06/12/2026; anh yêu cầu ở SqlServerDashboard "Làm trang quản lý nhật ký … log sự tương tác khách hàng: Nhận / Xem / Click",
tên **aka noti app**, rồi "hãy thực thi cho đến khi xong thì thôi" (mọi câu chờ chốt lấy đáp án (a): không ảnh theo dõi mở
email, link email qua chuyển tiếp có ký, có bảng tổng hợp ngày, trang chỉ super admin, hiện đủ thông tin khách, số liệu kinh
doanh ở đợt 3, không nhóm đối chứng). Phương án: SqlServerDashboard `docs/aka-noti-app-phuong-an-2026-12-06.md`.
**V728 đã apply akachat 16:31:08 VN 06/12/2026 theo yêu cầu ("Áp đi"; sổ `20261206093108`, md5 sổ = file `899ccc44…`, không
apply lại; chạy thử trong giao dịch huỷ đạt; 0 lỗi 5xx; [biên nhận](../migrations/snapshots/notification-events-v728/apply-receipt.json)),
cùng lúc với hàm đọc + bảng tổng hợp của dashboard. Code đã merge 06/12 theo yêu cầu ("2 pr và mege đi"): akaAgent `dev_3` qua [#933](https://github.com/aligoinc/akaAgent/pull/933), WebApp `dev_1` qua [aligoinc/akaAgentWebApp#384](https://github.com/aligoinc/akaAgentWebApp/pull/384); chưa build Desktop.**

## DB — [migration_v728_notification_events.sql](../migrations/migration_v728_notification_events.sql) (+ [gỡ](../migrations/rollback_v728_notification_events.sql))

- Bảng `public.auto_notification_events`: mỗi (thông báo, sự kiện, nơi, chi tiết, nghi máy quét) một dòng, bấm lại thì `hits + 1`
  và `last_at` (không phình bảng); `notification_id` FK `auto_notifications` ON DELETE CASCADE nên tự xoá theo thông báo (90 /
  30 ngày); chỉ mục `(first_at)`, `(staff_id, first_at)`; RLS bật, thu hồi mọi quyền trực tiếp (chỉ ghi qua hàm).
- Sự kiện `open`, `push_open` (chỉ ios), `email_click` (chỉ email), `read_all`, `toast_click`, `action_click`; nơi `email`, `ios`,
  `web`, `desktop`; `detail` chuẩn hoá (chữ thường, `[a-z0-9_.:-]`, ≤ 60); `suspect` chỉ cho `email_click`.
- `private.aka_agent_notification_event_record(staff, org, surface, payload)`: `read_all` đi theo `upToId` (+ `eventType`) và chọn
  đúng các tin DB sẽ đánh dấu (chưa đọc, `ready`, chưa gộp, ≤ 2.000) — nơi gọi phải ghi TRƯỚC khi đánh dấu; còn lại `ids` ≤ 200;
  chỉ ghi thông báo của đúng nhân viên + tổ chức. Lời gọi sai kiểu ném 22023 `notification_event_*`.
- `public.aka_agent_notification_event(staff, org, surface, payload)` — `service_role` (API Web: email / ios / web).
- `public.aka_agent_notification_event_desktop(staff, org, user, pass, payload)` — `aka_agent_desktop`, xác thực như các RPC
  Desktop khác, nơi luôn `desktop`.
- Công tắc khẩn `auto_system_settings` `notifications.events_enabled` (V728 đặt `'true'`; `'false'` → trả `disabled`, không ghi).
- Kiểm: `CHAT_REPO=<thư mục có node_modules/pg> DASHBOARD_REPO=<SqlServerDashboard> LC_ALL=C node scripts/notification-events/v728-smoke.cjs`
  (13 nhóm: quyền, đúng phạm vi, chống trùng, read_all, nghi máy quét, công tắc, xác thực Desktop, cascade, khớp cột với bảng
  thử của dashboard, gỡ rồi apply lại).

## Desktop

- [notificationEvents.ts](../src/shared/notificationEvents.ts): kiểu, chuẩn hoá chi tiết, kiểm đầu vào IPC.
- Tiến trình chính ([notificationCenterHandlers.ts](../src/main/ipc/handlers/notificationCenterHandlers.ts)) tự ghi `open` sau khi
  đọc chi tiết thành công và `read_all` trước khi "Đánh dấu đã đọc tất cả" (chờ tối đa 2 giây); renderer gửi `toast_click`
  (thông báo nổi, chi tiết = loại thông báo) và `action_click` (nút mở trong chi tiết: loại việc của tin Trợ lý aka hoặc
  `target:<loại đích>`) qua IPC `notification-center:event`.
- [notificationCenterRepository.ts](../src/main/data/repositories/notificationCenterRepository.ts) `recordNotificationEvent`: gọi
  RPC hạn 5 giây, kèm phiên bản app; DB chưa có V728 (PGRST202 / 42883) thì ngừng gọi 30 phút; lỗi khác cảnh báo tối đa mỗi
  10 phút, không ghi thông tin cá nhân; không bao giờ ném lỗi.
- Kiểm: `node scripts/notification-events/desktop-smoke.cjs` (12 nhóm, bundle esbuild với electron / supabase giả).

## Nơi khác

- API / Web / iPhone: akaAgentWebApp `docs/NOTIFICATION_EVENTS_V728.md` (cùng tên nhánh).
- Trang đọc: SqlServerDashboard `/aka-noti-app` (hàm đọc tự nhận bảng bằng `to_regclass`, chưa có bảng thì coi như 0).

## Thứ tự đưa lên

~~Apply V728~~ (xong 16:31 VN 06/12) → deploy API / Web → phát hành iOS / Desktop. App
cũ không gọi gì nên không ảnh hưởng; app mới gặp DB chưa có V728 thì tự ngừng gọi. Gỡ: `rollback_v728_…` (mất toàn bộ tương tác đã ghi).
