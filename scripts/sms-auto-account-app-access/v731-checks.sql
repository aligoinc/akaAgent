-- Phép kiểm V731. Chạy nhiều lần được: mỗi lần tạo tổ chức thử mới và dùng một đầu số riêng.
--   psql -v phase=before|after -v p=<đầu số> -v old_md5=<md5 thân cũ> -v new_md5=<md5 thân mới> -f v731-checks.sql
-- Mỗi phép kiểm ghi kỳ vọng TRƯỚC migration (thân production đọc 07/12/2026) và SAU migration; trước là đối chứng: lỗi phải tái hiện được.
\set ON_ERROR_STOP on
\set ON 'ok:sms agent=true chat=false user=phone'
\set OFF 'ok:sms agent=false chat=false user=phone'
\set PKG 'error:app_access_package_required'

-- ---- Hàm: thân, chủ, thuộc tính, quyền gọi ----------------------------------------------------------------------------
SELECT t.check(:'phase', 'thân hàm đúng md5 của pha',
  md5(pg_get_functiondef('public.ensure_sms_auto_account_for_staff(bigint)'::regprocedure)), :'old_md5', :'new_md5');
SELECT t.check(:'phase', 'chủ, SECURITY DEFINER, volatile, search_path giữ nguyên',
  (SELECT format('%s %s %s %s %s', pg_get_userbyid(proowner), prosecdef::text, provolatile, proparallel, proconfig)
     FROM pg_proc WHERE oid = 'public.ensure_sms_auto_account_for_staff(bigint)'::regprocedure),
  'postgres true v u {search_path=public}', 'postgres true v u {search_path=public}');
SELECT t.check(:'phase', 'quyền gọi hàm giữ nguyên',
  (SELECT proacl::text FROM pg_proc WHERE oid = 'public.ensure_sms_auto_account_for_staff(bigint)'::regprocedure),
  '{postgres=X/postgres,service_role=X/postgres,aka_agent_chat_api=X/postgres}', '{postgres=X/postgres,service_role=X/postgres,aka_agent_chat_api=X/postgres}');

-- ---- Tổ chức chưa tách quyền (không có dòng sản phẩm 5): như cũ ------------------------------------------------------------
SELECT t.new_org(ARRAY['16']) AS o \gset
SELECT t.check(:'phase', 'chưa tách quyền, có gói Zalo: nhân viên mới có tài khoản SMS bật akaAgent',
  t.add_staff(:o, :'p' || '001'), :'ON', :'ON');
SELECT t.check(:'phase', 'chưa tách quyền: nhân viên ghi cờ kiểu Chat (false / true) vẫn có tài khoản SMS bật akaAgent',
  t.add_staff(:o, :'p' || '002', false, true), :'ON', :'ON');
SELECT t.check(:'phase', 'chưa tách quyền: nhân viên bị khoá vẫn có tài khoản SMS bật akaAgent',
  t.add_staff(:o, :'p' || '003', NULL, NULL, false), :'ON', :'ON');
SELECT t.new_org(ARRAY[]::text[]) AS o \gset
SELECT t.check(:'phase', 'chưa tách quyền, không có gói nào: nhân viên mới có tài khoản SMS bật akaAgent',
  t.add_staff(:o, :'p' || '004'), :'ON', :'ON');

-- ---- Tách quyền, chỉ có gói akaChat (ca của khách) ---------------------------------------------------------------------------
SELECT t.new_org(ARRAY['5']) AS o \gset
SELECT t.check(:'phase', 'chỉ có akaChat: Chat thêm nhân viên (false / true)',
  t.add_staff(:o, :'p' || '010', false, true), :'PKG', :'OFF');
SELECT t.check(:'phase', 'chỉ có akaChat: nhân viên bật akaAgent vẫn bị từ chối ở chính nhân viên (tổ chức không có gói akaAgent)',
  t.add_staff(:o, :'p' || '011'), :'PKG', :'PKG');
SELECT t.check(:'phase', 'chỉ có akaChat: nhân viên bật cả hai vẫn bị từ chối',
  t.add_staff(:o, :'p' || '012', true, true), :'PKG', :'PKG');

-- ---- Tách quyền, akaChat + Zalo của akaAgent, không có gói SMS -----------------------------------------------------------------
SELECT t.new_org(ARRAY['5', '16']) AS o \gset
SELECT t.check(:'phase', 'akaChat + Zalo, không SMS: Chat thêm nhân viên',
  t.add_staff(:o, :'p' || '020', false, true), :'PKG', :'OFF');
SELECT t.check(:'phase', 'akaChat + Zalo, không SMS: akaAgent thêm nhân viên (cờ mặc định)',
  t.add_staff(:o, :'p' || '021'), :'PKG', :'OFF');
SELECT t.check(:'phase', 'akaChat + Zalo, không SMS: nhân viên bật cả hai',
  t.add_staff(:o, :'p' || '022', true, true), :'PKG', :'OFF');

-- ---- Tách quyền, akaChat + SMS của akaAgent ----------------------------------------------------------------------------------
SELECT t.new_org(ARRAY['5', '17']) AS o \gset
SELECT t.check(:'phase', 'akaChat + SMS: akaAgent thêm nhân viên, tài khoản SMS bật akaAgent như cũ',
  t.add_staff(:o, :'p' || '030'), :'ON', :'ON');
SELECT t.check(:'phase', 'akaChat + SMS: nhân viên bật cả hai, tài khoản SMS bật akaAgent như cũ',
  t.add_staff(:o, :'p' || '031', true, true), :'ON', :'ON');
SELECT t.check(:'phase', 'akaChat + SMS: nhân viên akaAgent bị khoá',
  t.add_staff(:o, :'p' || '032', NULL, NULL, false), 'error:app_access_denied', :'OFF');
SELECT t.check(:'phase', 'akaChat + SMS: Chat thêm nhân viên (không có quyền akaAgent)',
  t.add_staff(:o, :'p' || '033', false, true), 'error:app_access_owner_agent_required', :'OFF');
-- Bật sau: nhân viên vừa thêm được cấp akaAgent rồi mới bật tài khoản SMS (chỉ sau migration, trước đó không thêm được nhân viên).
SELECT coalesce(t.last_staff(), 0) AS s \gset
SELECT t.check(:'phase', 'akaChat + SMS: cấp akaAgent cho nhân viên đó',
  t.try(format('UPDATE public.org_staff SET is_aka_agent_enabled = true WHERE id = %s RETURNING ''ok''', :s)), NULL, 'ok');
SELECT t.check(:'phase', 'akaChat + SMS: rồi bật akaAgent cho tài khoản SMS đã tạo',
  t.try(format('UPDATE public.auto_accounts SET is_aka_agent_enabled = true WHERE staff_id = %s AND flatform_type = ''sms'' RETURNING ''ok''', :s)), NULL, 'ok');
SELECT t.check(:'phase', 'akaChat + SMS: tài khoản SMS sau khi bật', t.accounts(:s), NULL, 'sms agent=true chat=false user=phone');

SELECT t.new_org(ARRAY['5', '17:max_accounts=1']) AS o \gset
SELECT t.check(:'phase', 'gói SMS 1 tài khoản mỗi nhân viên: tài khoản SMS đầu tiên bật akaAgent',
  t.add_staff(:o, :'p' || '040'), :'ON', :'ON');
SELECT t.new_org(ARRAY['5', '17:max_accounts=0']) AS o \gset
SELECT t.check(:'phase', 'gói SMS không giới hạn tài khoản (0): bật akaAgent',
  t.add_staff(:o, :'p' || '041'), :'ON', :'ON');

-- ---- Gói SMS hết hạn / đã xoá -----------------------------------------------------------------------------------------------
SELECT t.new_org(ARRAY['5', '16', '17:expired']) AS o \gset
SELECT t.check(:'phase', 'gói SMS hết hạn: akaAgent thêm nhân viên',
  t.add_staff(:o, :'p' || '050'), :'PKG', :'OFF');
SELECT t.new_org(ARRAY['5', '13', '17:deleted']) AS o \gset
SELECT t.check(:'phase', 'gói SMS đã xoá: akaAgent thêm nhân viên',
  t.add_staff(:o, :'p' || '051'), :'PKG', :'OFF');

-- ---- Nhân viên hết hạn dùng (tổ chức bật hạn theo nhân viên) -------------------------------------------------------------------
SELECT t.new_org(ARRAY['5', '17'], true) AS o \gset
SELECT t.check(:'phase', 'nhân viên đã hết hạn dùng',
  t.add_staff(:o, :'p' || '060', NULL, NULL, true, now() - interval '3 days'), 'error:app_access_denied', :'OFF');
SELECT t.check(:'phase', 'nhân viên còn hạn dùng: bật akaAgent',
  t.add_staff(:o, :'p' || '061', NULL, NULL, true, now() + interval '30 days'), :'ON', :'ON');

-- ---- Chốt quyền của chính nhân viên giữ nguyên ---------------------------------------------------------------------------------
SELECT t.new_org(ARRAY['5:expired', '17']) AS o \gset
SELECT t.check(:'phase', 'gói akaChat hết hạn: Chat thêm nhân viên vẫn bị từ chối (đúng: không có gói akaChat)',
  t.add_staff(:o, :'p' || '070', false, true), :'PKG', :'PKG');
SELECT t.check(:'phase', 'gói akaChat hết hạn, còn SMS: akaAgent thêm nhân viên bật akaAgent',
  t.add_staff(:o, :'p' || '071'), :'ON', :'ON');
SELECT t.new_org(ARRAY['5:max_staff=2']) AS o \gset
SELECT t.check(:'phase', 'suất nhân viên akaChat = 2: nhân viên thứ nhất', t.add_staff(:o, :'p' || '080', false, true), :'PKG', :'OFF');
SELECT t.check(:'phase', 'suất nhân viên akaChat = 2: nhân viên thứ hai', t.add_staff(:o, :'p' || '081', false, true), :'PKG', :'OFF');
SELECT t.check(:'phase', 'suất nhân viên akaChat = 2: nhân viên thứ ba bị chặn vì hết suất',
  t.add_staff(:o, :'p' || '082', false, true), :'PKG', 'error:app_access_staff_limit');

-- ---- Hành vi sẵn có của hàm giữ nguyên ---------------------------------------------------------------------------------------
SELECT t.new_org(ARRAY['16']) AS o \gset
SELECT t.check(:'phase', 'SĐT chỉ có khoảng trắng: thêm được nhân viên, không tạo tài khoản SMS',
  t.add_staff(:o, '   '), 'ok:no-account', 'ok:no-account');
SELECT t.check(:'phase', 'nhân viên không tồn tại: hàm trả NULL',
  t.try('SELECT coalesce(public.ensure_sms_auto_account_for_staff(-1)::text, ''null'')'), 'null', 'null');
SELECT t.check(:'phase', 'tên đăng nhập là SĐT khi chưa ai dùng', t.add_staff(:o, :'p' || '100'), :'ON', :'ON');
SELECT coalesce(t.last_staff(), 0) AS s \gset
SELECT t.check(:'phase', 'gọi lại hàm: trả đúng tài khoản đã có, không tạo thêm',
  t.try(format('SELECT (public.ensure_sms_auto_account_for_staff(%s) = (SELECT min(id) FROM public.auto_accounts WHERE staff_id = %s))::text || '' '' || (SELECT count(*) FROM public.auto_accounts WHERE staff_id = %s)', :s, :s, :s)),
  'true 1', 'true 1');
UPDATE public.auto_accounts SET is_delete = true WHERE staff_id = :s;
SELECT t.check(:'phase', 'tài khoản SMS đã xoá: gọi lại hàm tạo tài khoản mới',
  t.try(format('SELECT CASE WHEN public.ensure_sms_auto_account_for_staff(%s) IS NOT NULL THEN t.accounts(%s) END', :s, :s)),
  'sms agent=true chat=false user=phone', 'sms agent=true chat=false user=phone');
SELECT t.new_org(ARRAY['16']) AS o2 \gset
SELECT t.check(:'phase', 'SĐT đã là tên đăng nhập SMS của người khác: dùng <tổ chức>.<SĐT>',
  t.add_staff(:o2, :'p' || '100'), 'ok:sms agent=true chat=false user=org.phone', 'ok:sms agent=true chat=false user=org.phone');
SELECT t.check(:'phase', 'cả hai tên đăng nhập đã có người dùng: báo lỗi như cũ, không thêm nhân viên',
  regexp_replace(t.add_staff(:o2, :'p' || '100'), 'staff \d+,.*$', 'staff N'), 'error:Cannot create SMS account for staff N', 'error:Cannot create SMS account for staff N');
SELECT t.new_org(ARRAY['5']) AS o3 \gset
SELECT t.check(:'phase', 'tổ chức chỉ có akaChat, SĐT đã là tên đăng nhập của người khác: <tổ chức>.<SĐT>, tắt akaAgent',
  t.add_staff(:o3, :'p' || '100', false, true), :'PKG', 'ok:sms agent=false chat=false user=org.phone');

-- ---- Gọi thẳng hàm cho nhân viên đã có; không tự cấp quyền -----------------------------------------------------------------
SELECT t.new_org(ARRAY['5']) AS o \gset
SELECT t.check(:'phase', 'chỉ có akaChat, SĐT trống: thêm được nhân viên', t.add_staff(:o, '  ', false, true), 'ok:no-account', 'ok:no-account');
SELECT coalesce(t.last_staff(), 0) AS s \gset
UPDATE public.org_staff SET phone = :'p' || '110' WHERE id = :s;
SELECT t.check(:'phase', 'chỉ có akaChat: gọi thẳng hàm cho nhân viên đã có',
  t.try(format('SELECT CASE WHEN public.ensure_sms_auto_account_for_staff(%s) IS NOT NULL THEN ''created'' END', :s)), :'PKG', 'created');
SELECT t.check(:'phase', 'chỉ có akaChat: tài khoản tạo ra tắt cả hai quyền', t.accounts(:s), 'no-account', 'sms agent=false chat=false user=phone');
SELECT t.check(:'phase', 'không tự cấp quyền: bật akaAgent cho tài khoản SMS khi tổ chức không có gói SMS vẫn bị từ chối',
  t.try(format('UPDATE public.auto_accounts SET is_aka_agent_enabled = true WHERE staff_id = %s AND flatform_type = ''sms'' RETURNING ''ok''', :s)), NULL, :'PKG');
SELECT t.check(:'phase', 'không bật akaChat cho tài khoản SMS được',
  t.try(format('UPDATE public.auto_accounts SET is_akachat_enabled = true WHERE staff_id = %s AND flatform_type = ''sms'' RETURNING ''ok''', :s)), NULL, 'error:app_access_zalo_only');

-- ---- Hết suất tài khoản SMS: tắt akaAgent thay vì chặn (tài khoản ghi kiểu 'SMS' mà bước tìm tài khoản đã có không thấy) ---------
SELECT t.new_org(ARRAY['5', '17:max_accounts=1']) AS o \gset
SELECT t.check(:'phase', 'gói SMS 1 tài khoản, SĐT trống: thêm được nhân viên', t.add_staff(:o, '  '), 'ok:no-account', 'ok:no-account');
SELECT coalesce(t.last_staff(), 0) AS s \gset
INSERT INTO public.auto_accounts (name, flatform_type, staff_id, organization_id, username) VALUES ('SMS tay', 'SMS', :s, :o, 'tay' || :'p');
UPDATE public.org_staff SET phone = :'p' || '120' WHERE id = :s;
SELECT t.check(:'phase', 'đã hết suất tài khoản SMS: gọi thẳng hàm',
  t.try(format('SELECT CASE WHEN public.ensure_sms_auto_account_for_staff(%s) IS NOT NULL THEN ''created'' END', :s)), 'error:app_access_account_limit', 'created');
SELECT t.check(:'phase', 'đã hết suất tài khoản SMS: tài khoản mới tắt akaAgent',
  t.accounts(:s), 'SMS agent=true chat=false user=tay' || :'p', 'SMS agent=true chat=false user=tay' || :'p' || ' | sms agent=false chat=false user=phone');
