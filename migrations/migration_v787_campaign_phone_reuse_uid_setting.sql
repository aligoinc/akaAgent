-- migration_v787_campaign_phone_reuse_uid_setting: công tắc "Nhắn tin theo SĐT dùng UID có sẵn của cùng tài khoản" (engine v2;
-- docs/CAMPAIGN_HISTORY_DATA_PICKER_PLAN.md mục 5.1, người dùng chốt 14/12/2026: cùng tài khoản thì dùng UID, khác tài khoản thì dùng SĐT).
-- Data "Nhắn tin theo SĐT" có UID (không phải dạng SĐT) nằm trong danh bạ `zalo_users` của chính tài khoản gửi thì bỏ bước Tìm SĐT, đọc hồ sơ
-- theo UID rồi gửi tới đúng UID đó; không đủ điều kiện / đọc lỗi / quá 5 giây thì tra số như cũ (packages/campaign-engine/src/zalo/messagePhone.ts
-- `buildZaloPhoneReuseUidStep`, cổng Desktop / App Server src/main/engineAdapters/desktopZaloPort.ts; cổng Fly ở ChatApi
-- apps/system-worker/src/campaignEngine/flyZaloPort.ts, nhánh claude/sleepy-carson-14wsgo, có hiệu lực khi deploy `worker`; worker chưa có
-- bản đó thì chạy như cũ). Giá trị: {"mode":"off"|"orgs"|"all","organizationIds":[...]}; thiếu dòng / dòng tắt / JSON sai = tắt. Desktop /
-- App Server / Fly đọc lại ≤ 60 giây / lần (Fly đọc qua REST bằng khoá dịch vụ: vai trò aka_agent_chat_api không đọc được bảng này).
-- Chỉ dữ liệu (một dòng auto_system_settings, đặt TẮT), không thay hàm, không nạp lại schema PostgREST.
-- Bật thử một tổ chức: UPDATE public.auto_system_settings SET value = '{"mode":"orgs","organizationIds":[1]}' WHERE key = 'campaign.phone_reuse_uid';
-- Gỡ: rollback_v787_campaign_phone_reuse_uid_setting.sql.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '30s';

DO $pre$
BEGIN
  IF to_regclass('supabase_migrations.schema_migrations') IS NOT NULL THEN
    IF EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE name LIKE 'migration_v787_%') THEN
      RAISE EXCEPTION 'V787: sổ migration đã có migration_v787_%%, không chạy lại';
    END IF;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'auto_system_settings_key_unique' AND conrelid = 'public.auto_system_settings'::regclass) THEN
    RAISE EXCEPTION 'V787: thiếu ràng buộc auto_system_settings_key_unique';
  END IF;
END
$pre$;

INSERT INTO public.auto_system_settings (key, value, description, is_secret, is_active) VALUES
  ('campaign.phone_reuse_uid', '{"mode":"off","organizationIds":[]}',
   'Nhắn tin theo SĐT (engine v2, Desktop / App Server / Fly): data có UID thuộc danh bạ của chính tài khoản gửi thì bỏ bước Tìm SĐT, gửi tới UID đó. mode off / orgs (kèm organizationIds) / all; thiếu dòng = tắt. Đọc lại ≤ 60 giây / lần.',
   false, true)
ON CONFLICT (key) DO NOTHING;

DO $post$
DECLARE
  v_value jsonb;
BEGIN
  SELECT value::jsonb INTO v_value FROM public.auto_system_settings WHERE key = 'campaign.phone_reuse_uid';
  IF v_value IS NULL THEN
    RAISE EXCEPTION 'V787: chưa có dòng campaign.phone_reuse_uid';
  END IF;
  IF jsonb_typeof(v_value) <> 'object' OR NOT (v_value ? 'mode') THEN
    RAISE EXCEPTION 'V787: giá trị campaign.phone_reuse_uid không đúng dạng {"mode":…}: %', v_value;
  END IF;
END
$post$;

COMMIT;
