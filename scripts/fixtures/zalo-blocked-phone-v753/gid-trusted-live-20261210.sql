CREATE OR REPLACE FUNCTION private.aka_agent_zalo_user_gid_trusted(p_raw jsonb, p_gid text)
 RETURNS boolean
 LANGUAGE sql
 IMMUTABLE PARALLEL SAFE
 SET search_path TO 'pg_catalog'
AS $function$
 -- V668: Global ID của một dòng zalo_users có phải của chính người đó không, theo nguồn gốc dòng. Hồ sơ thành viên nhóm Zalo
 -- (/api/social/group/members) trả globalId của CHÍNH nick đang xem (đo 26/11/2026: mọi dòng chỉ có dữ liệu quét nhóm mang Global ID
 -- của người xem). Không tin khi: dòng chỉ có dữ liệu quét nhóm (raw_payload có zaloGroupId, không có khoá hồ sơ userId / username /
 -- bizPkg / phoneNumber), hoặc cột global_id khác raw_payload.globalId (quét nhóm đè Global ID đúng đọc từ hồ sơ / bạn bè).
 SELECT NULLIF(btrim(COALESCE(p_gid,'')),'') IS NOT NULL
  AND NOT (COALESCE(p_raw,'{}'::jsonb) ? 'zaloGroupId'
           AND NOT (COALESCE(p_raw,'{}'::jsonb) ?| ARRAY['userId','username','bizPkg','phoneNumber']))
  AND (NULLIF(btrim(COALESCE(p_raw->>'globalId','')),'') IS NULL OR btrim(p_raw->>'globalId') = btrim(p_gid));
$function$
