-- V765 (12/12/2026): Zalo trả 114 "Tham số không hợp lệ" lúc gửi thì nói đúng nguyên nhân và dừng chiến dịch khi cả danh sách sai. SINH TỪ
-- scripts/build-v765-sql.cjs, không sửa tay. Chạy sau V762. Trước đây 114 là lỗi của từng người nhận nên danh sách sai làm chiến dịch gửi hỏng tới hết,
-- đóng hết data mà không dừng, không báo khách (14/11 → 12/12/2026: 6 chiến dịch, hơn 1.000 lượt).
-- Chỉ tra danh bạ / danh sách nhóm đã quét SAU KHI Zalo trả 114, không chặn trước khi gửi:
--   * Nhắn nhóm mà mã là một người: err_engine_zalo_group_target_is_person (DAT05), "Đây là một người, không phải nhóm Zalo", data đóng.
--   * Nhắn nhóm mà mã là nhóm của tài khoản khác: DAT04 (mã có sẵn, câu "Nhóm này…"), data giữ lại; đổi về đúng tài khoản thì tự về hàng đợi.
--   * Nhắn người / kết bạn theo danh sách mà UID nằm trong danh bạ của chính tài khoản, Zalo không trả hồ sơ: err_engine_zalo_uid_previous_login (DAT06),
--     tài khoản đã đăng nhập sang Zalo khác, data về hàng đợi.
--     Ba trường hợp trên: không tính lượt, 4 data liền thì tạm dừng chiến dịch.
--   * Người nhận là chính tài khoản đang gửi: DAT03 có sẵn, chạy tiếp như cũ. Không rõ nguyên nhân: giữ Z114 như cũ.
-- Thay thân aka_agent_engine_report_v1 (md5 f20f38a64ad542dfdbb8fd7fe45000c3 → e23b7abdbf4991c257c07077ac1dde03) và
-- private.aka_agent_uid_account_release (md5 688b6e2b7589b480a5b1aec2c5fc2398 → 137505627cd3f31421135caaa0ae430b); thêm hàm private.aka_agent_engine_zalo_114_cause.
-- Có hiệu lực ngay ở mọi bản app chạy engine v2, không cần build hay deploy. Gỡ: rollback_v765_zalo_114_cause.sql.
-- Thay thân hàm nên PostgREST nạp lại schema: apply ngoài giờ làm việc.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

DO $ledger$
BEGIN
  -- Hai IF lồng: một biểu thức AND vẫn phân tích bảng sổ cả khi to_regclass trả NULL (DB không có sổ).
  IF to_regclass('supabase_migrations.schema_migrations') IS NOT NULL THEN
    IF EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE name LIKE 'migration\_v765\_%') THEN
      RAISE EXCEPTION 'V765 đã có trong sổ migration, không chạy lại';
    END IF;
  END IF;
END $ledger$;

DO $needs$
DECLARE n integer;
BEGIN
  IF to_regprocedure('private.aka_agent_uid_guard_norm(text)') IS NULL OR to_regprocedure('private.aka_agent_zalo_same_nick_accounts(bigint)') IS NULL THEN
    RAISE EXCEPTION 'V765: thiếu hàm của V679 / V657';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_index i WHERE i.indrelid = 'public.zalo_groups'::regclass AND i.indisvalid AND pg_get_indexdef(i.indexrelid) LIKE '%(account_id, zalo_group_id)')
     OR NOT EXISTS (SELECT 1 FROM pg_index i WHERE i.indrelid = 'public.zalo_users'::regclass AND i.indisvalid AND pg_get_indexdef(i.indexrelid) LIKE '%(account_id, zalo_uid)')
     OR NOT EXISTS (SELECT 1 FROM pg_index i WHERE i.indrelid = 'public.zalo_users'::regclass AND i.indisvalid AND pg_get_indexdef(i.indexrelid) LIKE '%(zalo_uid)') THEN
    RAISE EXCEPTION 'V765: thiếu chỉ mục của zalo_groups / zalo_users mà hàm tra dùng';
  END IF;
  IF EXISTS (SELECT 1 FROM public.auto_error WHERE (error_code IN ('err_engine_zalo_group_target_is_person', 'err_engine_zalo_uid_previous_login') OR public_code IN ('DAT05', 'DAT06')) AND NOT is_delete)
     OR EXISTS (SELECT 1 FROM public.auto_outcome_policies WHERE (error_code IN ('err_engine_zalo_group_target_is_person', 'err_engine_zalo_uid_previous_login') OR source = 'v765'
                  OR (error_code = 'err_engine_zalo_uid_other_account' AND action_code = 'zalo_message_group')) AND NOT is_delete) THEN
    RAISE EXCEPTION 'Đã có mã hoặc chính sách của V765, dừng';
  END IF;
  SELECT count(*) INTO n FROM public.auto_error WHERE error_code IN ('err_zalo_invalid_param', 'err_engine_zalo_uid_other_account', 'err_engine_zalo_target_is_self') AND public_code IN ('Z114', 'DAT04', 'DAT03')
     AND is_active AND NOT is_delete;
  IF n <> 3 THEN RAISE EXCEPTION 'V765: mã Z114 / DAT03 / DAT04 khác bản đã đọc 12/12/2026'; END IF;
END $needs$;

DO $prereport$
DECLARE
  v_oid regprocedure := to_regprocedure('public.aka_agent_engine_report_v1(bigint,uuid,jsonb,boolean,boolean)');
  v_md5 text := md5(pg_get_functiondef(v_oid));
  p record;
BEGIN
  IF v_md5 IS DISTINCT FROM 'f20f38a64ad542dfdbb8fd7fe45000c3' THEN
    RAISE EXCEPTION 'Thân public.aka_agent_engine_report_v1(bigint,uuid,jsonb,boolean,boolean) khác bản sau V762, dừng (md5 %, cần f20f38a64ad542dfdbb8fd7fe45000c3)', coalesce(v_md5, 'không có hàm');
  END IF;
  SELECT pg_get_userbyid(proowner) AS owner, prosecdef, provolatile, proconfig, proacl::text AS acl INTO p FROM pg_proc WHERE oid = v_oid;
  IF p.owner IS DISTINCT FROM 'postgres' OR p.prosecdef IS DISTINCT FROM true OR p.provolatile IS DISTINCT FROM 'v'
     OR p.proconfig IS DISTINCT FROM ARRAY['search_path=""']::text[] OR p.acl IS DISTINCT FROM '{postgres=X/postgres,service_role=X/postgres,aka_agent_chat_api=X/postgres,aka_agent_desktop=X/postgres}' THEN
    RAISE EXCEPTION 'Chủ / quyền / cấu hình của public.aka_agent_engine_report_v1(bigint,uuid,jsonb,boolean,boolean) khác bản đã đọc 12/12/2026: %', row_to_json(p);
  END IF;
END $prereport$;
DO $prerelease$
DECLARE
  v_oid regprocedure := to_regprocedure('private.aka_agent_uid_account_release()');
  v_md5 text := md5(pg_get_functiondef(v_oid));
  p record;
BEGIN
  IF v_md5 IS DISTINCT FROM '688b6e2b7589b480a5b1aec2c5fc2398' THEN
    RAISE EXCEPTION 'Thân private.aka_agent_uid_account_release() khác bản đã đọc 12/12/2026, dừng (md5 %, cần 688b6e2b7589b480a5b1aec2c5fc2398)', coalesce(v_md5, 'không có hàm');
  END IF;
  SELECT pg_get_userbyid(proowner) AS owner, prosecdef, provolatile, proconfig, proacl::text AS acl INTO p FROM pg_proc WHERE oid = v_oid;
  IF p.owner IS DISTINCT FROM 'postgres' OR p.prosecdef IS DISTINCT FROM true OR p.provolatile IS DISTINCT FROM 'v'
     OR p.proconfig IS DISTINCT FROM ARRAY['search_path=pg_catalog, public']::text[] OR p.acl IS DISTINCT FROM '{postgres=X/postgres}' THEN
    RAISE EXCEPTION 'Chủ / quyền / cấu hình của private.aka_agent_uid_account_release() khác bản đã đọc 12/12/2026: %', row_to_json(p);
  END IF;
END $prerelease$;

CREATE TEMP TABLE v765_before ON COMMIT DROP AS
SELECT e.error_code, a.code AS action_code, rt.t AS runtime_target, ph.p AS phase,
       public.aka_agent_engine_resolve_policy(e.error_code, NULL, a.code, NULL, rt.t, ph.p) - 'revisions' AS p
  FROM public.auto_error e CROSS JOIN public.auto_account_actions a
 CROSS JOIN (VALUES ('desktop'), ('fly'), ('server')) rt(t) CROSS JOIN (VALUES ('before_send'), ('in_flight'), ('after_send')) ph(p)
 WHERE e.is_active AND NOT e.is_delete AND e.error_code NOT IN ('err_engine_zalo_group_target_is_person', 'err_engine_zalo_uid_previous_login')
   AND (e.error_code IN ('err_zalo_invalid_param', 'err_engine_zalo_uid_other_account', 'err_engine_zalo_target_is_self') OR a.code = 'zalo_message_group')
   AND NOT (e.error_code = 'err_engine_zalo_uid_other_account' AND a.code = 'zalo_message_group');
CREATE TEMP TABLE v765_before_lint ON COMMIT DROP AS SELECT issue, subject FROM public.aka_agent_engine_policy_lint;

INSERT INTO public.auto_error (error_type, error_code, error_name, error_desc, noti_running_process, noti_campaign,
  disable_action_codes, counts_toward_limit, counts_toward_bad_target, disable_action_mode, zalo_error_codes, zalo_action_codes,
  is_active, is_delete, public_code, error_class, customer_title, customer_help)
VALUES ('engine v2', 'err_engine_zalo_group_target_is_person', 'Nhắn nhóm: data là một người',
  'V765 (engine v2): Nhắn tin vào nhóm: Zalo trả 114 và mã của data là một người trong danh bạ của tổ chức, không phải nhóm. Không tính lượt, 4 data liền thì tạm dừng chiến dịch (anh chốt 12/12/2026).',
  NULL, NULL, '{}', false, false, 'fixed_minutes', '{}', '{}', true, false, 'DAT05', 'target_permanent', 'Danh sách của chiến dịch là người, không phải nhóm Zalo', 'Hãy chọn lại danh sách nhóm rồi bấm Tiếp tục.')
-- Gỡ chỉ tắt dòng (is_delete): apply lại sau khi gỡ bật lại đúng dòng đó.
ON CONFLICT (error_code) DO UPDATE SET is_active = true, is_delete = false, public_code = EXCLUDED.public_code, error_class = EXCLUDED.error_class,
  error_name = EXCLUDED.error_name, error_desc = EXCLUDED.error_desc, customer_title = EXCLUDED.customer_title, customer_help = EXCLUDED.customer_help
  WHERE public.auto_error.error_type = 'engine v2';

INSERT INTO public.auto_error (error_type, error_code, error_name, error_desc, noti_running_process, noti_campaign,
  disable_action_codes, counts_toward_limit, counts_toward_bad_target, disable_action_mode, zalo_error_codes, zalo_action_codes,
  is_active, is_delete, public_code, error_class, customer_title, customer_help)
VALUES ('engine v2', 'err_engine_zalo_uid_previous_login', 'Danh sách quét lúc tài khoản đăng nhập Zalo khác',
  'V765 (engine v2): Zalo trả 114, không trả hồ sơ, mà UID nằm trong danh bạ của chính tài khoản: danh sách quét trước khi tài khoản đăng nhập sang Zalo khác. Không tính lượt, 4 data liền thì tạm dừng chiến dịch (anh chốt 12/12/2026).',
  NULL, NULL, '{}', false, false, 'fixed_minutes', '{}', '{}', true, false, 'DAT06', 'target_permanent', 'Danh sách này quét lúc tài khoản đăng nhập Zalo khác nên Zalo hiện tại không gửi được', 'Hãy đăng nhập lại đúng Zalo đã quét danh sách, hoặc quét lại danh sách, rồi bấm Tiếp tục.')
-- Gỡ chỉ tắt dòng (is_delete): apply lại sau khi gỡ bật lại đúng dòng đó.
ON CONFLICT (error_code) DO UPDATE SET is_active = true, is_delete = false, public_code = EXCLUDED.public_code, error_class = EXCLUDED.error_class,
  error_name = EXCLUDED.error_name, error_desc = EXCLUDED.error_desc, customer_title = EXCLUDED.customer_title, customer_help = EXCLUDED.customer_help
  WHERE public.auto_error.error_type = 'engine v2';

INSERT INTO public.auto_outcome_policies (error_code, description, source, detail_mode, detail_status_id, log_template, campaign_note_template, quota_effect,
  target_streak_effect, target_effect, remaining_steps, lock_action_codes, lock_mode, run_effect, pace_mode, campaign_effect, account_effect, login_effect)
VALUES ('err_engine_zalo_group_target_is_person', '[V765] Nhắn tin vào nhóm: Zalo trả 114 và mã của data là một người trong danh bạ của tổ chức, không phải nhóm (anh chốt 12/12/2026).', 'v765', 'write',
  (SELECT s.id FROM public.auto_status s WHERE s.code = 'campaign_detail_failed' AND s.component_type = 'campaign_detail' AND s.is_active AND NOT s.is_delete),
  'Đây là một người, không phải nhóm Zalo', 'Đây là một người, không phải nhóm Zalo', 'no_count', 'ignore', 'complete', 'continue', '{}', 'fixed_minutes', 'continue', 'full', 'none', 'none', 'none');
INSERT INTO public.auto_outcome_policies (error_code, action_code, description, source, target_streak_effect, streak_threshold, remaining_steps, campaign_effect)
VALUES ('err_engine_zalo_group_target_is_person', 'zalo_message_group', '[V765] DAT05 × zalo_message_group: 4 data liền thì tạm dừng, bỏ bước còn lại (anh chốt 12/12/2026).', 'v765', 'increment', 4, 'skip', 'pause');

INSERT INTO public.auto_outcome_policies (error_code, description, source, detail_mode, detail_status_id, log_template, campaign_note_template, quota_effect,
  target_streak_effect, target_effect, remaining_steps, lock_action_codes, lock_mode, run_effect, pace_mode, campaign_effect, account_effect, login_effect)
VALUES ('err_engine_zalo_uid_previous_login', '[V765] Zalo trả 114, không trả hồ sơ, mà UID nằm trong danh bạ của chính tài khoản: danh sách quét trước khi tài khoản đăng nhập sang Zalo khác (anh chốt 12/12/2026).', 'v765', 'write',
  (SELECT s.id FROM public.auto_status s WHERE s.code = 'campaign_detail_failed' AND s.component_type = 'campaign_detail' AND s.is_active AND NOT s.is_delete),
  'Danh sách này quét lúc tài khoản đăng nhập Zalo khác nên Zalo hiện tại không gửi được', 'Danh sách này quét lúc tài khoản đăng nhập Zalo khác nên Zalo hiện tại không gửi được', 'no_count', 'ignore', 'requeue', 'continue', '{}', 'fixed_minutes', 'continue', 'full', 'none', 'none', 'none');
INSERT INTO public.auto_outcome_policies (error_code, action_code, description, source, target_streak_effect, streak_threshold, remaining_steps, campaign_effect)
VALUES ('err_engine_zalo_uid_previous_login', 'zalo_message_stranger', '[V765] DAT06 × zalo_message_stranger: 4 data liền thì tạm dừng, bỏ bước còn lại (anh chốt 12/12/2026).', 'v765', 'increment', 4, 'skip', 'pause'),
  ('err_engine_zalo_uid_previous_login', 'zalo_message_friend', '[V765] DAT06 × zalo_message_friend: 4 data liền thì tạm dừng, bỏ bước còn lại (anh chốt 12/12/2026).', 'v765', 'increment', 4, 'skip', 'pause'),
  ('err_engine_zalo_uid_previous_login', 'zalo_add_friend', '[V765] DAT06 × zalo_add_friend: 4 data liền thì tạm dừng, bỏ bước còn lại (anh chốt 12/12/2026).', 'v765', 'increment', 4, 'skip', 'pause');

INSERT INTO public.auto_outcome_policies (error_code, action_code, description, source, log_template, campaign_note_template, quota_effect, target_streak_effect,
  streak_threshold, remaining_steps, campaign_effect)
VALUES ('err_engine_zalo_uid_other_account', 'zalo_message_group', '[V765] DAT04 × nhắn nhóm: như nhắn người (V581), câu nói "Nhóm này"; data giữ lại (anh chốt 12/12/2026).', 'v765',
  'Nhóm này nằm trong danh sách quét bằng tài khoản Zalo khác nên tài khoản này không gửi được. Hãy chọn lại tài khoản đã quét danh sách, hoặc quét lại danh sách bằng tài khoản này',
  'Nhóm này nằm trong danh sách quét bằng tài khoản Zalo khác nên tài khoản này không gửi được. Hãy chọn lại tài khoản đã quét danh sách, hoặc quét lại danh sách bằng tài khoản này',
  'no_count', 'increment', 4, 'skip', 'pause');

CREATE OR REPLACE FUNCTION private.aka_agent_engine_zalo_114_cause(p_account_id bigint, p_action text, p_campaign_action text, p_uid text, p_has_profile boolean)
 RETURNS text
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog'
AS $fn$
-- V765: Zalo trả 114 "Tham số không hợp lệ" cho một lần gửi: mã người nhận sai ở chỗ nào. Trả mã lỗi, NULL = không rõ (giữ Z114).
-- UID người và mã nhóm của Zalo đều riêng theo từng Zalo đăng nhập, nên danh bạ / danh sách nhóm đã quét cho biết mã là của ai.
DECLARE
  v_uid text := private.aka_agent_uid_guard_norm(p_uid);
  v_org bigint;
  v_nick bigint[];
  v_code text;
BEGIN
  IF v_uid IS NULL OR p_action IS NULL OR p_action NOT IN ('zalo_message_group', 'zalo_message_stranger', 'zalo_message_friend', 'zalo_add_friend') THEN RETURN NULL; END IF;
  SELECT a.organization_id INTO v_org FROM public.auto_accounts a WHERE a.id = p_account_id;
  IF NOT FOUND THEN RETURN NULL; END IF;
  v_nick := private.aka_agent_zalo_same_nick_accounts(p_account_id);
  IF p_action = 'zalo_message_group' THEN
    -- Nhóm của chính Zalo này: mã đúng, 114 do chuyện khác. Xét trước vì có mã nhóm cũng nằm trong zalo_users.
    IF EXISTS (SELECT 1 FROM public.zalo_groups g WHERE g.account_id = ANY (v_nick) AND g.zalo_group_id = v_uid) THEN RETURN NULL; END IF;
    -- zalo_groups chỉ có chỉ mục (account_id, zalo_group_id): tra theo từng tài khoản của tổ chức.
    IF EXISTS (SELECT 1 FROM public.org_staff s JOIN public.auto_accounts a ON a.staff_id = s.id
                CROSS JOIN LATERAL (SELECT 1 FROM public.zalo_groups g WHERE g.account_id = a.id AND g.zalo_group_id = v_uid LIMIT 1) x
               WHERE s.organization_id = v_org AND a.organization_id = v_org) THEN
      v_code := 'err_engine_zalo_uid_other_account';
    ELSIF EXISTS (SELECT 1 FROM public.zalo_users z JOIN public.auto_accounts a ON a.id = z.account_id
                   WHERE z.zalo_uid IN (v_uid, v_uid || '_0') AND a.organization_id = v_org) THEN
      v_code := 'err_engine_zalo_group_target_is_person';
    END IF;
  ELSIF EXISTS (SELECT 1 FROM public.auto_accounts a
                  LEFT JOIN public.zalo_accounts za ON za.id = a.zalo_account_id
                  LEFT JOIN public.chat_zalo_account_organization ao ON ao.auto_account_id = a.id
                  LEFT JOIN public.chat_zalo_account ca ON ca.id = ao.chat_zalo_account_id
                 WHERE a.id = p_account_id
                   AND v_uid IN (private.aka_agent_uid_guard_norm(za.zalo_uid), private.aka_agent_uid_guard_norm(ca.zalo_id))) THEN
    v_code := 'err_engine_zalo_target_is_self';
  ELSIF p_campaign_action IS DISTINCT FROM 'zalo_message_phone' AND NOT coalesce(p_has_profile, false)
        -- Nhắn theo SĐT tra UID mới ở mỗi lượt nên không có danh sách cũ; Zalo còn trả hồ sơ thì UID vẫn đúng với Zalo hiện tại.
        AND EXISTS (SELECT 1 FROM public.zalo_users z WHERE z.account_id = ANY (v_nick) AND z.zalo_uid IN (v_uid, v_uid || '_0')) THEN
    v_code := 'err_engine_zalo_uid_previous_login';
  END IF;
  RETURN (SELECT e.error_code FROM public.auto_error e WHERE e.error_code = v_code AND e.is_active AND NOT e.is_delete);
END
$fn$;
REVOKE ALL ON FUNCTION private.aka_agent_engine_zalo_114_cause(bigint, text, text, text, boolean) FROM PUBLIC;
DO $acl$
DECLARE r text;
BEGIN
  FOREACH r IN ARRAY ARRAY['anon', 'authenticated', 'service_role', 'aka_agent_desktop', 'aka_agent_chat_api'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN EXECUTE format('REVOKE ALL ON FUNCTION private.aka_agent_engine_zalo_114_cause(bigint, text, text, text, boolean) FROM %I', r); END IF;
  END LOOP;
END $acl$;

DO $report$
DECLARE v_def text := pg_get_functiondef('public.aka_agent_engine_report_v1(bigint,uuid,jsonb,boolean,boolean)'::regprocedure);
BEGIN
  IF md5(v_def) IS DISTINCT FROM 'f20f38a64ad542dfdbb8fd7fe45000c3' THEN RAISE EXCEPTION 'aka_agent_engine_report_v1 khác bản đã đọc 12/12/2026 (md5 %)', md5(v_def); END IF;
  v_def := replace(v_def, '        IF coalesce(v_catch_all, true) AND NOT p_dry_run THEN
',
    '        -- V765 (anh chốt 12/12/2026): Zalo trả 114 lúc gửi thì tra danh bạ / danh sách nhóm đã quét để nói đúng nguyên nhân (mã là người chứ không
        -- phải nhóm, danh sách của tài khoản khác, danh sách quét trước khi đổi Zalo, gửi cho chính mình); không rõ thì giữ Z114. Giao một phần là người
        -- nhận đã nhận được tin nên mã đúng, không xét.
        IF v_error_code = ''err_zalo_invalid_param'' AND v_signal->>''kind'' = ''zalo_code'' AND v_signal->>''code'' = ''114''
           AND coalesce(v_evidence->>''partialDelivery'', '''') <> ''true'' THEN
          v_error_code := coalesce(private.aka_agent_engine_zalo_114_cause(r.account_id, v_action, c.action_id,
            coalesce(nullif(btrim(coalesce(o->''data''->''target''->>''uid'', '''')), ''''), t.uid),
            nullif(btrim(coalesce(o->''data''->''target''->>''globalId'', '''')), '''') IS NOT NULL), v_error_code);
          IF v_error_code <> ''err_zalo_invalid_param'' THEN v_matched_by := ''v765_114_cause''; END IF;
        END IF;
        IF coalesce(v_catch_all, true) AND NOT p_dry_run THEN
');
  v_def := replace(v_def, '             FROM public.auto_error e WHERE ''err_zalo_add_friend_failed'' IN (v_thr_source, v_last_error_code) AND e.error_code = ''err_zalo_add_friend_failed''),
',
    '             FROM public.auto_error e WHERE ''err_zalo_add_friend_failed'' IN (v_thr_source, v_last_error_code) AND e.error_code = ''err_zalo_add_friend_failed''),
          -- V765: danh sách là người chứ không phải nhóm (DAT05), danh sách quét trước khi tài khoản đổi Zalo (DAT06): tên mã kèm bước tiếp theo.
          (SELECT e.customer_title || '' ('' || e.public_code || '')'' || coalesce(''. '' || nullif(btrim(e.customer_help), ''''), '''')
             FROM public.auto_error e WHERE v_thr_source IN (''err_engine_zalo_group_target_is_person'', ''err_engine_zalo_uid_previous_login'') AND e.error_code = v_thr_source),
');
  EXECUTE v_def;
  v_def := pg_get_functiondef('public.aka_agent_engine_report_v1(bigint,uuid,jsonb,boolean,boolean)'::regprocedure);
  IF md5(v_def) IS DISTINCT FROM 'e23b7abdbf4991c257c07077ac1dde03' THEN RAISE EXCEPTION 'aka_agent_engine_report_v1 sau khi thay không như bản sinh (md5 %)', md5(v_def); END IF;
END $report$;

CREATE OR REPLACE FUNCTION private.aka_agent_uid_account_release()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE v_nick bigint[]; v_n integer;
BEGIN
  -- V765: nhắn tin vào nhóm cũng có data giữ vì DAT04 (mã nhóm của tài khoản khác); tra zalo_groups. Không thêm vào aka_agent_uid_guard_action vì hàm
  -- đó còn quyết định việc chặn lúc lưu.
  IF NEW.account_id IS NULL OR coalesce(NEW.is_delete, false)
     OR (NOT private.aka_agent_uid_guard_action(NEW.action_id) AND NEW.action_id IS DISTINCT FROM 'zalo_message_group') THEN RETURN NULL; END IF;
  v_nick := private.aka_agent_zalo_same_nick_accounts(NEW.account_id);
  UPDATE public.auto_campaign_input_data d
     SET status = 'chờ xử lý', note = NULL
   WHERE d.campaign_id = NEW.id AND coalesce(d.is_delete, false) = false
     AND d.status = 'tạm dừng' AND d.note LIKE '%(DAT04)'
     AND CASE WHEN NEW.action_id = 'zalo_message_group' THEN EXISTS (SELECT 1 FROM public.zalo_groups g
                  WHERE g.account_id = ANY (v_nick) AND g.zalo_group_id = private.aka_agent_uid_guard_norm(d.uid))
              ELSE EXISTS (SELECT 1 FROM public.zalo_users z
                  WHERE z.account_id = ANY (v_nick)
                    AND z.zalo_uid IN (private.aka_agent_uid_guard_norm(d.uid), private.aka_agent_uid_guard_norm(d.uid) || '_0')) END;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  IF v_n > 0 AND NEW.status = 'hoàn thành' THEN
    -- Như reopenCompletedCampaignAfterInputInsert của Desktop.
    UPDATE public.auto_campaigns SET status = 'chờ xử lý', note = NULL, completed_at = NULL, updated_at = clock_timestamp()
     WHERE id = NEW.id AND status = 'hoàn thành' AND coalesce(is_delete, false) = false;
  END IF;
  RETURN NULL;
END
$function$;

DO $postreport$
DECLARE
  v_oid regprocedure := to_regprocedure('public.aka_agent_engine_report_v1(bigint,uuid,jsonb,boolean,boolean)');
  v_md5 text := md5(pg_get_functiondef(v_oid));
  p record;
BEGIN
  IF v_md5 IS DISTINCT FROM 'e23b7abdbf4991c257c07077ac1dde03' THEN
    RAISE EXCEPTION 'Thân report_v1 mới không như bản sinh (md5 %, cần e23b7abdbf4991c257c07077ac1dde03)', coalesce(v_md5, 'không có hàm');
  END IF;
  SELECT pg_get_userbyid(proowner) AS owner, prosecdef, provolatile, proconfig, proacl::text AS acl INTO p FROM pg_proc WHERE oid = v_oid;
  IF p.owner IS DISTINCT FROM 'postgres' OR p.prosecdef IS DISTINCT FROM true OR p.provolatile IS DISTINCT FROM 'v'
     OR p.proconfig IS DISTINCT FROM ARRAY['search_path=""']::text[] OR p.acl IS DISTINCT FROM '{postgres=X/postgres,service_role=X/postgres,aka_agent_chat_api=X/postgres,aka_agent_desktop=X/postgres}' THEN
    RAISE EXCEPTION 'Chủ / quyền / cấu hình của public.aka_agent_engine_report_v1(bigint,uuid,jsonb,boolean,boolean) khác bản đã đọc 12/12/2026: %', row_to_json(p);
  END IF;
END $postreport$;
DO $postrelease$
DECLARE
  v_oid regprocedure := to_regprocedure('private.aka_agent_uid_account_release()');
  v_md5 text := md5(pg_get_functiondef(v_oid));
  p record;
BEGIN
  IF v_md5 IS DISTINCT FROM '137505627cd3f31421135caaa0ae430b' THEN
    RAISE EXCEPTION 'Thân private.aka_agent_uid_account_release() mới không như bản sinh (md5 %, cần 137505627cd3f31421135caaa0ae430b)', coalesce(v_md5, 'không có hàm');
  END IF;
  SELECT pg_get_userbyid(proowner) AS owner, prosecdef, provolatile, proconfig, proacl::text AS acl INTO p FROM pg_proc WHERE oid = v_oid;
  IF p.owner IS DISTINCT FROM 'postgres' OR p.prosecdef IS DISTINCT FROM true OR p.provolatile IS DISTINCT FROM 'v'
     OR p.proconfig IS DISTINCT FROM ARRAY['search_path=pg_catalog, public']::text[] OR p.acl IS DISTINCT FROM '{postgres=X/postgres}' THEN
    RAISE EXCEPTION 'Chủ / quyền / cấu hình của private.aka_agent_uid_account_release() khác bản đã đọc 12/12/2026: %', row_to_json(p);
  END IF;
END $postrelease$;

DO $post$
DECLARE n integer; p jsonb; x record;
BEGIN
  IF has_function_privilege('service_role', 'private.aka_agent_engine_zalo_114_cause(bigint, text, text, text, boolean)', 'EXECUTE') THEN RAISE EXCEPTION 'Hàm tra nguyên nhân 114 còn quyền gọi'; END IF;
  FOR x IN SELECT * FROM (VALUES
      ('err_engine_zalo_group_target_is_person', 'zalo_message_group', 'increment', '4', 'pause', 'complete', 'skip', 'Đây là một người, không phải nhóm Zalo'),
      ('err_engine_zalo_uid_previous_login', 'zalo_message_stranger', 'increment', '4', 'pause', 'requeue', 'skip', 'Danh sách này quét lúc tài khoản đăng nhập Zalo khác nên Zalo hiện tại không gửi được'),
      ('err_engine_zalo_uid_previous_login', 'zalo_message_friend', 'increment', '4', 'pause', 'requeue', 'skip', 'Danh sách này quét lúc tài khoản đăng nhập Zalo khác nên Zalo hiện tại không gửi được'),
      ('err_engine_zalo_uid_previous_login', 'zalo_add_friend', 'increment', '4', 'pause', 'requeue', 'skip', 'Danh sách này quét lúc tài khoản đăng nhập Zalo khác nên Zalo hiện tại không gửi được'),
      ('err_engine_zalo_uid_other_account', 'zalo_message_group', 'increment', '4', 'pause', 'hold', 'skip', 'Nhóm này nằm trong danh sách quét bằng tài khoản Zalo khác nên tài khoản này không gửi được. Hãy chọn lại tài khoản đã quét danh sách, hoặc quét lại danh sách bằng tài khoản này'),
      ('err_engine_zalo_target_is_self', 'zalo_message_stranger', 'ignore', NULL, 'none', 'complete', 'continue', 'Không gửi cho chính tài khoản đang gửi'),
      ('err_engine_zalo_target_is_self', 'zalo_message_friend', 'ignore', NULL, 'none', 'complete', 'continue', 'Không gửi cho chính tài khoản đang gửi'),
      ('err_engine_zalo_target_is_self', 'zalo_add_friend', 'ignore', NULL, 'none', 'complete', 'continue', 'Không gửi cho chính tài khoản đang gửi')
    ) v(code, action, streak, threshold, camp, target, rest, log) CROSS JOIN (VALUES ('desktop'), ('fly'), ('server')) rt(t)
    CROSS JOIN (VALUES ('before_send'), ('in_flight'), ('after_send')) ph(p) LOOP
    p := public.aka_agent_engine_resolve_policy(x.code, NULL, x.action, NULL, x.t, x.p);
    IF p->>'target_streak_effect' IS DISTINCT FROM x.streak OR p->>'streak_threshold' IS DISTINCT FROM x.threshold OR p->>'campaign_effect' IS DISTINCT FROM x.camp
       OR p->>'target_effect' IS DISTINCT FROM x.target OR p->>'remaining_steps' IS DISTINCT FROM x.rest OR p->>'log_template' IS DISTINCT FROM x.log
       OR p->>'quota_effect' IS DISTINCT FROM 'no_count' OR p->>'detail_mode' IS DISTINCT FROM 'write' OR p->>'run_effect' IS DISTINCT FROM 'continue'
       OR p->>'account_effect' IS DISTINCT FROM 'none' OR p->>'login_effect' IS DISTINCT FROM 'none' OR p->'lock_action_codes' IS DISTINCT FROM '[]'::jsonb THEN
      RAISE EXCEPTION 'V765 postflight: chính sách % × % (%, %) chưa đúng: %', x.code, x.action, x.t, x.p, p;
    END IF;
  END LOOP;
  SELECT count(*) INTO n FROM v765_before b
   WHERE (public.aka_agent_engine_resolve_policy(b.error_code, NULL, b.action_code, NULL, b.runtime_target, b.phase) - 'revisions') IS DISTINCT FROM b.p;
  IF n > 0 THEN RAISE EXCEPTION 'V765 postflight: % cặp (mã, thao tác, nơi chạy, pha) khác bị đổi chính sách', n; END IF;
  SELECT count(*) INTO n FROM public.aka_agent_engine_policy_lint l
   WHERE NOT EXISTS (SELECT 1 FROM v765_before_lint b WHERE b.issue IS NOT DISTINCT FROM l.issue AND b.subject IS NOT DISTINCT FROM l.subject);
  IF n > 0 THEN RAISE EXCEPTION 'V765 postflight: % dòng lint mới', n; END IF;
END $post$;

COMMIT;
