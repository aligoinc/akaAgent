-- V732 (07/12/2026): câu "giao một phần" của engine v2 nói đúng loại tệp đã tới (V9 của docs/ZALO_VIDEO_SEND_PLAN.md).
--   * Lõi mới gửi evidence.mediaKind: "Người nhận đã nhận video nhưng chưa nhận được chữ." / "Người nhận đã nhận chữ nhưng chưa nhận được video."
--     (ảnh / video / tệp); bản app cũ không gửi trường này nên giữ nguyên hai câu cũ.
--   * Không đổi tính lượt, khoá, chuỗi, data đi đâu.
--   * Gộp thêm: aka_agent_chat_aux_settings nhận phạm vi 'media_send' (dòng zalo.media_send, công tắc gửi tệp V10) cho worker ChatApi trên Fly.
-- Thay một đoạn trong aka_agent_engine_report_v1 (md5 pg_get_functiondef ded04ffdd76f23d1ea02ed97dda26940 → 79de5ad3da1f41655ffd862e339aaf8a)
-- và một đoạn trong aka_agent_chat_aux_settings (3d617a075b57042966d0b532e4e7137a → 09cd8021d8588920a8df7e97ac7cdc10).
-- Sinh bằng: node scripts/build-v732-sql.cjs   Kiểm: scripts/zalo-partial-media-kind-v732-smoke.cjs   Gỡ: migrations/rollback_v732_zalo_partial_media_kind.sql
-- Thay thân hàm làm PostgREST nạp lại schema: apply ngoài giờ làm việc, gộp với migration khác nếu có (anh chốt 03/12/2026).
BEGIN;
SET LOCAL lock_timeout = '3s';
DO $ledger$
BEGIN
  -- Hai IF lồng: một biểu thức AND vẫn phân tích bảng sổ cả khi to_regclass trả NULL (DB không có sổ).
  IF to_regclass('supabase_migrations.schema_migrations') IS NOT NULL THEN
    IF EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE name LIKE 'migration\_v732\_%') THEN
      RAISE EXCEPTION 'V732 đã có trong sổ migration, không chạy lại';
    END IF;
  END IF;
END $ledger$;
DO $pre$
DECLARE
  v_oid regprocedure := to_regprocedure('public.aka_agent_engine_report_v1(bigint,uuid,jsonb,boolean,boolean)');
  v_md5 text := md5(pg_get_functiondef(v_oid));
  p record;
BEGIN
  IF v_md5 IS DISTINCT FROM 'ded04ffdd76f23d1ea02ed97dda26940' THEN
    RAISE EXCEPTION 'Thân public.aka_agent_engine_report_v1(bigint,uuid,jsonb,boolean,boolean) khác bản đã đọc 07/12/2026, dừng (md5 %, cần ded04ffdd76f23d1ea02ed97dda26940)', coalesce(v_md5, 'không có hàm');
  END IF;
  SELECT pg_get_userbyid(proowner) AS owner, prosecdef, provolatile, proconfig, proacl::text AS acl INTO p FROM pg_proc WHERE oid = v_oid;
  IF p.owner IS DISTINCT FROM 'postgres' OR p.prosecdef IS DISTINCT FROM true OR p.provolatile IS DISTINCT FROM 'v'
     OR p.proconfig IS DISTINCT FROM ARRAY['search_path=""']::text[] OR p.acl IS DISTINCT FROM '{postgres=X/postgres,service_role=X/postgres,aka_agent_chat_api=X/postgres,aka_agent_desktop=X/postgres}' THEN
    RAISE EXCEPTION 'Chủ / quyền / cấu hình của public.aka_agent_engine_report_v1(bigint,uuid,jsonb,boolean,boolean) khác bản đã đọc 07/12/2026: %', row_to_json(p);
  END IF;
END $pre$;
DO $samples$
DECLARE v_evidence jsonb; v text;
BEGIN
  v_evidence := jsonb_build_object('partialStage', 'content_after_media', 'mediaKind', 'video');
  v := CASE
                   WHEN v_evidence->>'mediaKind' IN ('image', 'video', 'file') THEN
                     CASE WHEN v_evidence->>'partialStage' = 'media_after_content' THEN 'Người nhận đã nhận chữ nhưng chưa nhận được ' ELSE 'Người nhận đã nhận ' END
                     || CASE v_evidence->>'mediaKind' WHEN 'video' THEN 'video' WHEN 'file' THEN 'tệp' ELSE 'ảnh' END
                     || CASE WHEN v_evidence->>'partialStage' = 'media_after_content' THEN '. ' ELSE ' nhưng chưa nhận được chữ. ' END
                   WHEN v_evidence->>'partialStage' = 'media_after_content' THEN 'Đã gửi nội dung nhưng gửi file thất bại. '
                   ELSE 'Người nhận đã nhận ảnh nhưng chưa nhận được chữ. ' END;
  IF v IS DISTINCT FROM 'Người nhận đã nhận video nhưng chưa nhận được chữ. ' THEN RAISE EXCEPTION 'Câu mẫu content_after_media / video ra "%"', v; END IF;
  v_evidence := jsonb_build_object('partialStage', 'content_after_media', 'mediaKind', 'file');
  v := CASE
                   WHEN v_evidence->>'mediaKind' IN ('image', 'video', 'file') THEN
                     CASE WHEN v_evidence->>'partialStage' = 'media_after_content' THEN 'Người nhận đã nhận chữ nhưng chưa nhận được ' ELSE 'Người nhận đã nhận ' END
                     || CASE v_evidence->>'mediaKind' WHEN 'video' THEN 'video' WHEN 'file' THEN 'tệp' ELSE 'ảnh' END
                     || CASE WHEN v_evidence->>'partialStage' = 'media_after_content' THEN '. ' ELSE ' nhưng chưa nhận được chữ. ' END
                   WHEN v_evidence->>'partialStage' = 'media_after_content' THEN 'Đã gửi nội dung nhưng gửi file thất bại. '
                   ELSE 'Người nhận đã nhận ảnh nhưng chưa nhận được chữ. ' END;
  IF v IS DISTINCT FROM 'Người nhận đã nhận tệp nhưng chưa nhận được chữ. ' THEN RAISE EXCEPTION 'Câu mẫu content_after_media / file ra "%"', v; END IF;
  v_evidence := jsonb_build_object('partialStage', 'content_after_media', 'mediaKind', 'image');
  v := CASE
                   WHEN v_evidence->>'mediaKind' IN ('image', 'video', 'file') THEN
                     CASE WHEN v_evidence->>'partialStage' = 'media_after_content' THEN 'Người nhận đã nhận chữ nhưng chưa nhận được ' ELSE 'Người nhận đã nhận ' END
                     || CASE v_evidence->>'mediaKind' WHEN 'video' THEN 'video' WHEN 'file' THEN 'tệp' ELSE 'ảnh' END
                     || CASE WHEN v_evidence->>'partialStage' = 'media_after_content' THEN '. ' ELSE ' nhưng chưa nhận được chữ. ' END
                   WHEN v_evidence->>'partialStage' = 'media_after_content' THEN 'Đã gửi nội dung nhưng gửi file thất bại. '
                   ELSE 'Người nhận đã nhận ảnh nhưng chưa nhận được chữ. ' END;
  IF v IS DISTINCT FROM 'Người nhận đã nhận ảnh nhưng chưa nhận được chữ. ' THEN RAISE EXCEPTION 'Câu mẫu content_after_media / image ra "%"', v; END IF;
  v_evidence := jsonb_build_object('partialStage', 'media_after_content', 'mediaKind', 'video');
  v := CASE
                   WHEN v_evidence->>'mediaKind' IN ('image', 'video', 'file') THEN
                     CASE WHEN v_evidence->>'partialStage' = 'media_after_content' THEN 'Người nhận đã nhận chữ nhưng chưa nhận được ' ELSE 'Người nhận đã nhận ' END
                     || CASE v_evidence->>'mediaKind' WHEN 'video' THEN 'video' WHEN 'file' THEN 'tệp' ELSE 'ảnh' END
                     || CASE WHEN v_evidence->>'partialStage' = 'media_after_content' THEN '. ' ELSE ' nhưng chưa nhận được chữ. ' END
                   WHEN v_evidence->>'partialStage' = 'media_after_content' THEN 'Đã gửi nội dung nhưng gửi file thất bại. '
                   ELSE 'Người nhận đã nhận ảnh nhưng chưa nhận được chữ. ' END;
  IF v IS DISTINCT FROM 'Người nhận đã nhận chữ nhưng chưa nhận được video. ' THEN RAISE EXCEPTION 'Câu mẫu media_after_content / video ra "%"', v; END IF;
  v_evidence := jsonb_build_object('partialStage', 'media_after_content', 'mediaKind', 'image');
  v := CASE
                   WHEN v_evidence->>'mediaKind' IN ('image', 'video', 'file') THEN
                     CASE WHEN v_evidence->>'partialStage' = 'media_after_content' THEN 'Người nhận đã nhận chữ nhưng chưa nhận được ' ELSE 'Người nhận đã nhận ' END
                     || CASE v_evidence->>'mediaKind' WHEN 'video' THEN 'video' WHEN 'file' THEN 'tệp' ELSE 'ảnh' END
                     || CASE WHEN v_evidence->>'partialStage' = 'media_after_content' THEN '. ' ELSE ' nhưng chưa nhận được chữ. ' END
                   WHEN v_evidence->>'partialStage' = 'media_after_content' THEN 'Đã gửi nội dung nhưng gửi file thất bại. '
                   ELSE 'Người nhận đã nhận ảnh nhưng chưa nhận được chữ. ' END;
  IF v IS DISTINCT FROM 'Người nhận đã nhận chữ nhưng chưa nhận được ảnh. ' THEN RAISE EXCEPTION 'Câu mẫu media_after_content / image ra "%"', v; END IF;
  v_evidence := jsonb_build_object('partialStage', 'content_after_media');
  v := CASE
                   WHEN v_evidence->>'mediaKind' IN ('image', 'video', 'file') THEN
                     CASE WHEN v_evidence->>'partialStage' = 'media_after_content' THEN 'Người nhận đã nhận chữ nhưng chưa nhận được ' ELSE 'Người nhận đã nhận ' END
                     || CASE v_evidence->>'mediaKind' WHEN 'video' THEN 'video' WHEN 'file' THEN 'tệp' ELSE 'ảnh' END
                     || CASE WHEN v_evidence->>'partialStage' = 'media_after_content' THEN '. ' ELSE ' nhưng chưa nhận được chữ. ' END
                   WHEN v_evidence->>'partialStage' = 'media_after_content' THEN 'Đã gửi nội dung nhưng gửi file thất bại. '
                   ELSE 'Người nhận đã nhận ảnh nhưng chưa nhận được chữ. ' END;
  IF v IS DISTINCT FROM 'Người nhận đã nhận ảnh nhưng chưa nhận được chữ. ' THEN RAISE EXCEPTION 'Câu mẫu content_after_media / không có loại ra "%"', v; END IF;
  v_evidence := jsonb_build_object('partialStage', 'media_after_content');
  v := CASE
                   WHEN v_evidence->>'mediaKind' IN ('image', 'video', 'file') THEN
                     CASE WHEN v_evidence->>'partialStage' = 'media_after_content' THEN 'Người nhận đã nhận chữ nhưng chưa nhận được ' ELSE 'Người nhận đã nhận ' END
                     || CASE v_evidence->>'mediaKind' WHEN 'video' THEN 'video' WHEN 'file' THEN 'tệp' ELSE 'ảnh' END
                     || CASE WHEN v_evidence->>'partialStage' = 'media_after_content' THEN '. ' ELSE ' nhưng chưa nhận được chữ. ' END
                   WHEN v_evidence->>'partialStage' = 'media_after_content' THEN 'Đã gửi nội dung nhưng gửi file thất bại. '
                   ELSE 'Người nhận đã nhận ảnh nhưng chưa nhận được chữ. ' END;
  IF v IS DISTINCT FROM 'Đã gửi nội dung nhưng gửi file thất bại. ' THEN RAISE EXCEPTION 'Câu mẫu media_after_content / không có loại ra "%"', v; END IF;
  v_evidence := jsonb_build_object('partialStage', 'content_after_media', 'mediaKind', 'mixed');
  v := CASE
                   WHEN v_evidence->>'mediaKind' IN ('image', 'video', 'file') THEN
                     CASE WHEN v_evidence->>'partialStage' = 'media_after_content' THEN 'Người nhận đã nhận chữ nhưng chưa nhận được ' ELSE 'Người nhận đã nhận ' END
                     || CASE v_evidence->>'mediaKind' WHEN 'video' THEN 'video' WHEN 'file' THEN 'tệp' ELSE 'ảnh' END
                     || CASE WHEN v_evidence->>'partialStage' = 'media_after_content' THEN '. ' ELSE ' nhưng chưa nhận được chữ. ' END
                   WHEN v_evidence->>'partialStage' = 'media_after_content' THEN 'Đã gửi nội dung nhưng gửi file thất bại. '
                   ELSE 'Người nhận đã nhận ảnh nhưng chưa nhận được chữ. ' END;
  IF v IS DISTINCT FROM 'Người nhận đã nhận ảnh nhưng chưa nhận được chữ. ' THEN RAISE EXCEPTION 'Câu mẫu content_after_media / mixed ra "%"', v; END IF;
END $samples$;
DO $report$
DECLARE v_def text := pg_get_functiondef('public.aka_agent_engine_report_v1(bigint,uuid,jsonb,boolean,boolean)'::regprocedure);
BEGIN
  IF md5(v_def) IS DISTINCT FROM 'ded04ffdd76f23d1ea02ed97dda26940' THEN RAISE EXCEPTION 'aka_agent_engine_report_v1 khác bản đã đọc 07/12/2026 (md5 %)', md5(v_def); END IF;
  v_def := replace(v_def, '        v_log := CASE WHEN v_evidence->>''partialStage'' = ''media_after_content'' THEN ''Đã gửi nội dung nhưng gửi file thất bại. ''
                      ELSE ''Người nhận đã nhận ảnh nhưng chưa nhận được chữ. '' END || v_log;',
    '        -- V732: lõi mới gửi evidence.mediaKind thì câu nói đúng loại tệp (ảnh / video / tệp); bản app cũ giữ hai câu cũ.
        v_log := CASE
                   WHEN v_evidence->>''mediaKind'' IN (''image'', ''video'', ''file'') THEN
                     CASE WHEN v_evidence->>''partialStage'' = ''media_after_content'' THEN ''Người nhận đã nhận chữ nhưng chưa nhận được '' ELSE ''Người nhận đã nhận '' END
                     || CASE v_evidence->>''mediaKind'' WHEN ''video'' THEN ''video'' WHEN ''file'' THEN ''tệp'' ELSE ''ảnh'' END
                     || CASE WHEN v_evidence->>''partialStage'' = ''media_after_content'' THEN ''. '' ELSE '' nhưng chưa nhận được chữ. '' END
                   WHEN v_evidence->>''partialStage'' = ''media_after_content'' THEN ''Đã gửi nội dung nhưng gửi file thất bại. ''
                   ELSE ''Người nhận đã nhận ảnh nhưng chưa nhận được chữ. '' END || v_log;');
  EXECUTE v_def;
  v_def := pg_get_functiondef('public.aka_agent_engine_report_v1(bigint,uuid,jsonb,boolean,boolean)'::regprocedure);
  IF md5(v_def) IS DISTINCT FROM '79de5ad3da1f41655ffd862e339aaf8a' THEN RAISE EXCEPTION 'aka_agent_engine_report_v1 sau khi thay không như bản sinh (md5 %)', md5(v_def); END IF;
END $report$;
DO $post$
DECLARE
  v_oid regprocedure := to_regprocedure('public.aka_agent_engine_report_v1(bigint,uuid,jsonb,boolean,boolean)');
  v_md5 text := md5(pg_get_functiondef(v_oid));
  p record;
BEGIN
  IF v_md5 IS DISTINCT FROM '79de5ad3da1f41655ffd862e339aaf8a' THEN
    RAISE EXCEPTION 'Thân report_v1 mới không như bản sinh (md5 %, cần 79de5ad3da1f41655ffd862e339aaf8a)', coalesce(v_md5, 'không có hàm');
  END IF;
  SELECT pg_get_userbyid(proowner) AS owner, prosecdef, provolatile, proconfig, proacl::text AS acl INTO p FROM pg_proc WHERE oid = v_oid;
  IF p.owner IS DISTINCT FROM 'postgres' OR p.prosecdef IS DISTINCT FROM true OR p.provolatile IS DISTINCT FROM 'v'
     OR p.proconfig IS DISTINCT FROM ARRAY['search_path=""']::text[] OR p.acl IS DISTINCT FROM '{postgres=X/postgres,service_role=X/postgres,aka_agent_chat_api=X/postgres,aka_agent_desktop=X/postgres}' THEN
    RAISE EXCEPTION 'Chủ / quyền / cấu hình của public.aka_agent_engine_report_v1(bigint,uuid,jsonb,boolean,boolean) khác bản đã đọc 07/12/2026: %', row_to_json(p);
  END IF;
END $post$;
DO $auxpre$
DECLARE
  v_oid regprocedure := to_regprocedure('public.aka_agent_chat_aux_settings(text)');
  v_md5 text := md5(pg_get_functiondef(v_oid));
  p record;
BEGIN
  IF v_md5 IS DISTINCT FROM '3d617a075b57042966d0b532e4e7137a' THEN
    RAISE EXCEPTION 'Thân public.aka_agent_chat_aux_settings(text) khác bản đã đọc 07/12/2026, dừng (md5 %, cần 3d617a075b57042966d0b532e4e7137a)', coalesce(v_md5, 'không có hàm');
  END IF;
  SELECT pg_get_userbyid(proowner) AS owner, prosecdef, provolatile, proconfig, proacl::text AS acl INTO p FROM pg_proc WHERE oid = v_oid;
  IF p.owner IS DISTINCT FROM 'postgres' OR p.prosecdef IS DISTINCT FROM false OR p.provolatile IS DISTINCT FROM 's'
     OR p.proconfig IS DISTINCT FROM ARRAY['search_path=pg_catalog', 'statement_timeout=3s']::text[] OR p.acl IS DISTINCT FROM '{postgres=X/postgres,service_role=X/postgres}' THEN
    RAISE EXCEPTION 'Chủ / quyền / cấu hình của public.aka_agent_chat_aux_settings(text) khác bản đã đọc 07/12/2026: %', row_to_json(p);
  END IF;
END $auxpre$;
DO $aux$
DECLARE v_def text := pg_get_functiondef('public.aka_agent_chat_aux_settings(text)'::regprocedure);
BEGIN
  IF md5(v_def) IS DISTINCT FROM '3d617a075b57042966d0b532e4e7137a' THEN RAISE EXCEPTION 'aka_agent_chat_aux_settings khác bản đã đọc 07/12/2026 (md5 %)', md5(v_def); END IF;
  v_def := replace(v_def, '    OR (p_scope=''notification'' AND s.key=''app.notification'')
',
    '    OR (p_scope=''notification'' AND s.key=''app.notification'')
    OR (p_scope=''media_send'' AND NOT s.is_secret AND s.key=''zalo.media_send'')
');
  EXECUTE v_def;
  v_def := pg_get_functiondef('public.aka_agent_chat_aux_settings(text)'::regprocedure);
  IF md5(v_def) IS DISTINCT FROM '09cd8021d8588920a8df7e97ac7cdc10' THEN RAISE EXCEPTION 'aka_agent_chat_aux_settings sau khi thay không như bản sinh (md5 %)', md5(v_def); END IF;
END $aux$;
DO $auxpost$
DECLARE
  v_oid regprocedure := to_regprocedure('public.aka_agent_chat_aux_settings(text)');
  v_md5 text := md5(pg_get_functiondef(v_oid));
  p record;
BEGIN
  IF v_md5 IS DISTINCT FROM '09cd8021d8588920a8df7e97ac7cdc10' THEN
    RAISE EXCEPTION 'Thân aka_agent_chat_aux_settings mới không như bản sinh (md5 %, cần 09cd8021d8588920a8df7e97ac7cdc10)', coalesce(v_md5, 'không có hàm');
  END IF;
  SELECT pg_get_userbyid(proowner) AS owner, prosecdef, provolatile, proconfig, proacl::text AS acl INTO p FROM pg_proc WHERE oid = v_oid;
  IF p.owner IS DISTINCT FROM 'postgres' OR p.prosecdef IS DISTINCT FROM false OR p.provolatile IS DISTINCT FROM 's'
     OR p.proconfig IS DISTINCT FROM ARRAY['search_path=pg_catalog', 'statement_timeout=3s']::text[] OR p.acl IS DISTINCT FROM '{postgres=X/postgres,service_role=X/postgres}' THEN
    RAISE EXCEPTION 'Chủ / quyền / cấu hình của public.aka_agent_chat_aux_settings(text) khác bản đã đọc 07/12/2026: %', row_to_json(p);
  END IF;
END $auxpost$;
COMMIT;
