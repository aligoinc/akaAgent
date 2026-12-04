-- Hoàn nguyên V719: bỏ các role riêng. Máy chủ đang dùng JWT của role này sẽ bị từ chối ngay (401/42501).
-- Chỉ chạy sau khi máy chủ đã thôi dùng role. Cần: SET LOCAL aka_agent.v719_rollback = 'approved-drop-rest-roles';
BEGIN;
DO $v719_rb_gate$ BEGIN
  IF coalesce(pg_catalog.current_setting('aka_agent.v719_rollback', true), '') <> 'approved-drop-rest-roles' THEN
    RAISE EXCEPTION 'Hoàn nguyên V719 cần SET LOCAL aka_agent.v719_rollback = ''approved-drop-rest-roles''';
  END IF;
END $v719_rb_gate$;
REVOKE "aka_chat_backend_rest" FROM authenticator;
DROP OWNED BY "aka_chat_backend_rest";
DROP ROLE "aka_chat_backend_rest";
REVOKE "aka_pancake_ingest_rest" FROM authenticator;
DROP OWNED BY "aka_pancake_ingest_rest";
DROP ROLE "aka_pancake_ingest_rest";
REVOKE "aka_rpa_rest" FROM authenticator;
DROP OWNED BY "aka_rpa_rest";
DROP ROLE "aka_rpa_rest";
COMMIT;
