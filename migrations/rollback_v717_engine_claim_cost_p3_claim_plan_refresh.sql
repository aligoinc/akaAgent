-- Gỡ V717 p3: KHÔNG có gì để trả lại. p3 chỉ chạy ALTER FUNCTION public.aka_agent_engine_claim_target_v1(jsonb) COST 100 với đúng giá
-- trị đang có, thân hàm / chủ / quyền / cấu hình không đổi; tác dụng duy nhất (các phiên biên dịch lại claim, kế hoạch tính lại) đã xảy ra.
-- Muốn bỏ tác dụng của V717 thì gỡ p2 / p1 (rollback_v717_engine_claim_cost_p2_… / _p1_…); khi đó câu chọn data / câu đếm quay về đường cũ
-- ở lần làm mới kế hoạch kế tiếp (DROP INDEX tự làm mới kế hoạch của các câu dùng bảng).
-- File này chỉ kiểm thuộc tính claim vẫn như lúc đọc 04/12/2026 và xoá dòng sổ của p3 nếu có; chạy lại bao nhiêu lần cũng được, không làm
-- PostgREST nạp lại schema.

DO $v717_p3_rollback$
BEGIN
  IF (SELECT p.procost FROM pg_proc p WHERE p.oid = to_regprocedure('public.aka_agent_engine_claim_target_v1(jsonb)')) IS DISTINCT FROM 100 THEN
    RAISE EXCEPTION 'Gỡ V717 p3: chi phí claim không còn 100, kiểm tay';
  END IF;
  IF to_regclass('supabase_migrations.schema_migrations') IS NOT NULL THEN
    DELETE FROM supabase_migrations.schema_migrations WHERE name = 'migration_v717_engine_claim_cost_p3_claim_plan_refresh';
  END IF;
END $v717_p3_rollback$;
