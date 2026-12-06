# Bản vá ngoài kho cho Trợ lý aka chủ động (V697 / V701), áp akachat 06/12/2026

Hai bản vá viết ở akaAgentWebApp (`scripts/sql/assistant-proactive-email/`, `scripts/sql/assistant-proactive-email-loi/`, merge
`dev_1` qua aligoinc/akaAgentWebApp#381) đã áp lên production và đổi các hàm do V697 / V701 của kho này tạo. Thư mục này giữ bản
chép nguyên văn (md5 = sổ migration), bản chụp hàm sau khi áp và biên nhận, để lần sửa sau không dựng lại từ thân cũ mà xoá mất
hai bản vá.

| Sổ migration | Tệp | Làm gì |
| --- | --- | --- |
| `20261206043243` `assistant_proactive_email_new_20261206` (11:32:43 VN) | `migration_proactive_email_new.sql` | Tin MỚI có A1 (chiến dịch bị hệ thống tạm dừng) / A2 (tài khoản mất đăng nhập) chưa báo trong 24 giờ thì kèm email ngay, theo trần tin mỗi ngày. Chỉ đổi một câu `PERFORM private.aka_agent_proactive_emit(…, 'new', …)` trong `tick`. Tắt riêng: `"emailNew": false` trong `ai_assistant.proactive`. |
| `20261206043422` `assistant_proactive_email_loi_a6_20261206` (11:34:22 VN) | `migration_proactive_email_loi.sql` | Tin A6 "Email nhận thông báo đang lỗi": nới hai ràng buộc mã tin thêm `A6`, nhánh A6 trong `aka_agent_proactive_item` (nút "Sửa email" kind `open_notification_settings`), mã A6 trong `aka_agent_control_assistant_proactive`, hàm dò mới `private.aka_agent_proactive_detect_email_loi` (bước a2 của `tick`, phút chia 5 dư 2), hàm chỉ đọc `public.aka_agent_notification_email_loi_notices` cho dashboard. Đọc bảng `public.aka_email_loi` do bộ đọc thư báo lỗi của SqlServerDashboard ghi. Tắt riêng: `"signals": {"A6": false}`. |

Cùng phút có thêm quy tắc bộ trả lời (`ai_project` `tro-ly-aka`, WebApp `scripts/sql/aka-assistant/hotfix_email_loi_rules_20261206.sql`,
không vào sổ). md5 từng hàm trước / sau ở `apply-receipt.json`. Chú thích đầu `migration_proactive_email_loi.sql` còn ghi
"CHƯA ÁP": tệp giữ nguyên văn vì md5 sổ phải bằng md5 tệp.

## Khi sửa các hàm này về sau

- `private.aka_agent_proactive_tick`, `private.aka_agent_proactive_item`, `public.aka_agent_control_assistant_proactive` trên
  production là bản trong `live-20261206.json` (md5 `pg_get_functiondef` `eb455f2a…`, `fc739876…`, `d195d8be…`), không phải thân
  trong V697 / V701. Migration mới thay một trong ba hàm thì dựng từ bản chụp đó (hoặc đọc lại production) và kiểm md5 lúc apply,
  như các bản sinh từ thân production khác của kho. Thêm mã tin mới (A7…) thì giữ `A6` trong hai ràng buộc và trong danh sách mã
  của control RPC.
- `scripts/build-v701-sql.cjs` dựng từ thân V697 nên chỉ dùng để sinh lại đúng V701 / bản gỡ, không dùng làm nền cho bản mới.
- Thứ tự gỡ: `rollback_proactive_email_new.sql` và `rollback_proactive_email_loi.sql` (thứ tự nào cũng được) → nếu muốn gỡ tiếp
  V701 thì xoá dòng mã A6 và thu hẹp hai ràng buộc theo khối chú thích cuối `rollback_proactive_email_loi.sql` → `rollback_v701_…`
  → `rollback_v697_…`. Bản gỡ V701 / V697 tự từ chối khi còn hàm dò A6 (và gỡ V701 từ chối khi còn dòng mã A6), vì chạy lúc đó
  sẽ xoá nhánh A6 trong khi hàm dò vẫn tạo tín hiệu.

## Kiểm

`bash scripts/assistant-proactive/patches-20261206-smoke.sh` (PostgreSQL tạm, nền như `smoke_v697.sh` / `v701-smoke.sh`):
V697 + V700 + V701 của kho ra đúng năm hàm mà hai bản vá đọc trên production trước khi áp; áp hai bản vá theo hai thứ tự đều
trùng `live-20261206.json` từng ký tự (cả ràng buộc, quyền, chủ hàm); gỡ trả đúng md5 trước; bản gỡ V701 / V697 từ chối khi còn A6.
Bài kiểm hành vi của tin A6 / email ngay (116 + 46 mục, dữ liệu giả lập nhiều ngày) ở akaAgentWebApp
`scripts/test-assistant-proactive-email-loi-sql.sh`, `scripts/test-assistant-proactive-email-sql.sh`.
