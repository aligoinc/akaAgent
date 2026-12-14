-- Gỡ V763: bỏ trigger và hai hàm. Giữ quyền đã bật và dấu payload.agentGrant (không hàm nào khác đọc dấu này).
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';
DROP TRIGGER app_access_agent_package_changed ON public.org_organization_product;
DROP FUNCTION private.app_access_agent_package_changed();
DROP FUNCTION private.app_access_grant_first_agent(bigint);
COMMIT;
