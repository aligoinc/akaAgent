-- Phép kiểm V731 theo vai trò gọi: thêm nhân viên bằng vai trò của ứng dụng (không phải chủ hàm, không phải superuser).
--   psql (superuser của cụm thử) -v phase=before|after -v p=<đầu số> -f v731-role-checks.sql
-- Chat API ghi org_staff bằng vai trò aka_agent_chat_api; API Web của akaAgent dùng service_role.
\set ON_ERROR_STOP on
\set ON 'ok:sms agent=true chat=false user=phone'
\set OFF 'ok:sms agent=false chat=false user=phone'
\set PKG 'error:app_access_package_required'
SELECT t.new_org(ARRAY['5']) AS chat_only \gset
SELECT t.new_org(ARRAY['5', '16']) AS chat_zalo \gset
SELECT t.new_org(ARRAY['5', '17']) AS chat_sms \gset
SELECT t.new_org(ARRAY['16']) AS legacy \gset

SET ROLE aka_agent_chat_api;
SELECT t.check(:'phase', 'vai trò aka_agent_chat_api: thêm nhân viên ở tổ chức chỉ có akaChat',
  t.add_staff(:chat_only, :'p' || '001', false, true), :'PKG', :'OFF');
SELECT t.check(:'phase', 'vai trò aka_agent_chat_api: thêm nhân viên ở tổ chức akaChat + Zalo',
  t.add_staff(:chat_zalo, :'p' || '002', false, true), :'PKG', :'OFF');
RESET ROLE;
SELECT t.check(:'phase', 'anon / authenticated / aka_agent_desktop vẫn không gọi được hàm',
  (SELECT string_agg(r || '=' || has_function_privilege(r, 'public.ensure_sms_auto_account_for_staff(bigint)', 'EXECUTE')::text, ' ' ORDER BY r)
     FROM unnest(ARRAY['anon', 'authenticated', 'aka_agent_desktop']) r),
  'aka_agent_desktop=false anon=false authenticated=false', 'aka_agent_desktop=false anon=false authenticated=false');

SET ROLE service_role;
SELECT t.check(:'phase', 'vai trò service_role: akaAgent thêm nhân viên ở tổ chức akaChat + Zalo',
  t.add_staff(:chat_zalo, :'p' || '003'), :'PKG', :'OFF');
SELECT t.check(:'phase', 'vai trò service_role: akaAgent thêm nhân viên ở tổ chức akaChat + SMS',
  t.add_staff(:chat_sms, :'p' || '004'), :'ON', :'ON');
SELECT t.check(:'phase', 'vai trò service_role: thêm nhân viên ở tổ chức chưa tách quyền',
  t.add_staff(:legacy, :'p' || '005'), :'ON', :'ON');
RESET ROLE;
