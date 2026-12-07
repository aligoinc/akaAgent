-- Gỡ migration_proactive_email_new.sql: tin MỚI của Trợ lý aka chủ động trở về không kèm email (chỉ lượt nhắc sau 24 giờ kèm).
-- Chỉ đổi lại đúng câu PERFORM đó trong private.aka_agent_proactive_tick; hàm đang chạy khác bản của migration thì báo lỗi và
-- không đổi gì. md5 trước e7178721c04ae580742fa8b71121607c → sau 20a503a99217495d3c15fa33f4f60ad5 (bản production 06/12/2026).
-- Bản tick có thêm bước a2 của tin A6 (scripts/sql/assistant-proactive-email-loi): md5 trước eb455f2a45f7f40bad36b218633baa75 → sau
-- 935a62b79bc9ca31f1c96fa765b245d6 (bước a2 giữ nguyên).
-- Chỉ muốn tắt tạm email của tin mới thì không cần gỡ: thêm "emailNew": false vào auto_system_settings ai_assistant.proactive.
BEGIN;
DO $do$
DECLARE
  v_proc constant regprocedure := 'private.aka_agent_proactive_tick(timestamptz)'::regprocedure;
  v_def text := pg_get_functiondef(v_proc);
  v_before constant text := md5(v_def);
  v_old constant text := $q$
      PERFORM private.aka_agent_proactive_emit(r.staff_id, r.organization_id, v_ids, 'new', v_push, false, p_now);
$q$;
  v_new constant text := $q$
      -- Email ngay cho việc kẹt (06/12/2026): nhóm có chiến dịch bị tạm dừng (A1) hoặc tài khoản mất đăng nhập (A2) chưa được báo
      -- trong 24 giờ thì kèm email, theo trần mỗi ngày như lượt đẩy; không xét "năm tin chưa đọc" (email là để tới người không
      -- mở app). Tắt riêng: "emailNew": false trong ai_assistant.proactive. Lượt nhắc sau remindHours vẫn kèm email như trước.
      PERFORM private.aka_agent_proactive_emit(r.staff_id, r.organization_id, v_ids, 'new', v_push,
              coalesce((c ->> 'email')::boolean, true) AND coalesce(c ->> 'emailNew', 'true') = 'true' AND v_today < v_cap
              AND EXISTS (SELECT 1 FROM private.auto_assistant_signals s
                           WHERE s.id = ANY (v_ids) AND s.code IN ('A1', 'A2')
                             AND NOT EXISTS (SELECT 1 FROM private.auto_assistant_signals o
                                              WHERE o.staff_id = s.staff_id AND o.code = s.code AND o.subject_key = s.subject_key
                                                AND o.id <> s.id AND o.sent_at > p_now - interval '24 hours')), p_now);
$q$;
BEGIN
  IF v_before NOT IN ('e7178721c04ae580742fa8b71121607c', 'eb455f2a45f7f40bad36b218633baa75') THEN
    RAISE EXCEPTION 'proactive email (gỡ): private.aka_agent_proactive_tick đang chạy khác bản của migration (md5 %)', v_before;
  END IF;
  IF (length(v_def) - length(replace(v_def, v_new, ''))) <> length(v_new) THEN
    RAISE EXCEPTION 'proactive email (gỡ): câu PERFORM của migration không xuất hiện đúng một lần';
  END IF;
  EXECUTE replace(v_def, v_new, v_old);
  v_def := pg_get_functiondef(v_proc);
  IF md5(v_def) IS DISTINCT FROM (CASE v_before WHEN 'e7178721c04ae580742fa8b71121607c' THEN '20a503a99217495d3c15fa33f4f60ad5'
                                                WHEN 'eb455f2a45f7f40bad36b218633baa75' THEN '935a62b79bc9ca31f1c96fa765b245d6' END) THEN
    RAISE EXCEPTION 'proactive email (gỡ): kết quả gỡ khác bản trước khi áp (md5 %)', md5(v_def);
  END IF;
END
$do$;
COMMIT;
