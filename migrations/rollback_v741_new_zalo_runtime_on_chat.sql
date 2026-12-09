-- Gỡ V741: bỏ trigger trg_zz_new_zalo_runtime_on_chat và hàm private.aka_agent_org_new_zalo_runtime_on_chat().
-- Không tắt lại cờ use_new_zalo_runtime đã bật (bật bù lúc apply hay do trigger bật sau đó): tắt cờ của tổ chức có Chat
-- là đưa worker Fly về bộ cũ. Muốn tắt thì UPDATE từng tổ chức theo danh sách trong biên nhận apply.
-- Bỏ trigger + hàm làm PostgREST nạp lại schema: chạy ngoài giờ làm việc.
BEGIN;
SET LOCAL lock_timeout = '2s';
SET LOCAL statement_timeout = '30s';

DO $pre$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid = 'public.org_organization_product'::regclass
                  AND tgname = 'trg_zz_new_zalo_runtime_on_chat') THEN
    RAISE EXCEPTION 'Gỡ V741: không thấy trigger trg_zz_new_zalo_runtime_on_chat';
  END IF;
END $pre$;

DROP TRIGGER trg_zz_new_zalo_runtime_on_chat ON public.org_organization_product;
DROP FUNCTION private.aka_agent_org_new_zalo_runtime_on_chat();

COMMIT;
