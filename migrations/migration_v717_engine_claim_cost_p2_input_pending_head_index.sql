-- V717 p2 (04/12/2026): chỉ mục từng phần auto_campaign_input_data (campaign_id, (id + 0)) chỉ cho data "chờ xử lý" chưa xoá, để câu chọn
-- data đầu hàng đợi của claim engine v2 dừng ở dòng đầu tiên thay vì đọc hết hàng đợi. Phương án và số đo: docs/ENGINE_CLAIM_COST_V717.md.
--
-- Vì sao: claim (aka_agent_engine_claim_target_v1, vòng chọn data) chọn data kế tiếp bằng
--   ... WHERE d.campaign_id = $1 AND d.status = 'chờ xử lý' AND coalesce(d.is_delete, false) = false AND (lịch đến hạn)
--       AND NOT EXISTS (lượt đã thử data này) ... ORDER BY d.id + 0 LIMIT 1 FOR UPDATE SKIP LOCKED
-- `d.id + 0` (V532) cố ý để planner không đi khoá chính từ id nhỏ nhất (chiến dịch 34061 ngày 14/11: lọc 12,26 triệu dòng). Vì không chỉ
-- mục nào cho thứ tự (id + 0) trong một chiến dịch, mỗi lần gọi phải đọc HẾT data chờ của chiến dịch, dò lượt đã thử cho từng dòng rồi
-- mới sắp: đo chỉ đọc trên production 04/12: chiến dịch 66704 (9.565 data chờ) 25–53 ms, 31.359 khối mỗi lần; 21% thời gian phần đọc
-- của claim; chỉ mục auto_engine_target_runs_input_v495 bị dò 1,85 triệu lần / 249 giây. Ở 6 chiến dịch đông nhất đang chạy, dòng đầu
-- tiên của thứ tự id đã là data được chọn (cần đọc 1 dòng thay vì 817–9.562).
-- Chỉ mục khai đúng biểu thức (id + 0) nên câu hiện có dùng được thứ tự của nó mà KHÔNG đổi thân hàm, và khoá chính vẫn không cho được
-- thứ tự này (giữ nguyên bảo vệ của V532). Điều kiện từng phần trùng nguyên văn điều kiện của câu (status = 'chờ xử lý',
-- COALESCE(is_delete, false) = false). Không đổi kết quả câu nào (cùng thứ tự theo id, cùng điều kiện, cùng FOR UPDATE SKIP LOCKED); không
-- làm PostgREST nạp lại schema. Cỡ ước ~0,2–0,3 GB (data "chờ xử lý" ~45% bảng theo thống kê 04/12).
--
-- CHẠY BẰNG psql hoặc job pg_cron (migrations/snapshots/engine-claim-cost-v717/p2-cron-1-start.sql rồi cron-2-restore.sql), ngoài giờ cao
-- điểm, một phiên riêng:
--   psql "<chuỗi kết nối akachat>" -v ON_ERROR_STOP=1 -f migrations/migration_v717_engine_claim_cost_p2_input_pending_head_index.sql
-- Không chạy qua `supabase db query --linked` / SQL Editor (trần 2 phút; heap ~3,7 GB đọc hai lần). Bị ngắt thì chỉ mục INVALID: postflight
-- báo lỗi; bỏ bằng migrations/rollback_v717_engine_claim_cost_p2_input_pending_head_index.sql rồi chạy lại. Khoá SHARE UPDATE EXCLUSIVE.

SET statement_timeout = 0;
SET lock_timeout = '10min';

DO $v717_p2_pre$
BEGIN
  IF to_regclass('supabase_migrations.schema_migrations') IS NOT NULL THEN
    IF EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE name = 'migration_v717_engine_claim_cost_p2_input_pending_head_index') THEN
      RAISE EXCEPTION 'V717 p2 đã có trong sổ migration, không chạy lại';
    END IF;
  END IF;
  IF to_regclass('public.idx_campaign_input_data_pending_head_v717') IS NOT NULL THEN
    RAISE EXCEPTION 'V717 p2: đã có public.idx_campaign_input_data_pending_head_v717 (lần trước bị ngắt thì đang INVALID): chạy rollback p2 rồi chạy lại';
  END IF;
  IF (SELECT string_agg(a.attname || ' ' || format_type(a.atttypid, a.atttypmod), ', ' ORDER BY a.attname)
        FROM pg_attribute a
       WHERE a.attrelid = 'public.auto_campaign_input_data'::regclass AND NOT a.attisdropped
         AND a.attname IN ('campaign_id', 'id', 'is_delete', 'status'))
     IS DISTINCT FROM 'campaign_id bigint, id bigint, is_delete boolean, status text' THEN
    RAISE EXCEPTION 'V717 p2: cột campaign_id / id / is_delete / status của auto_campaign_input_data không còn như lúc viết';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_stat_progress_create_index p WHERE p.relid = 'public.auto_campaign_input_data'::regclass) THEN
    RAISE EXCEPTION 'V717 p2: đang có lệnh dựng chỉ mục khác trên auto_campaign_input_data, chờ xong rồi chạy lại';
  END IF;
END $v717_p2_pre$;

CREATE INDEX CONCURRENTLY idx_campaign_input_data_pending_head_v717 ON public.auto_campaign_input_data (campaign_id, (id + 0))
  WHERE status = 'chờ xử lý' AND COALESCE(is_delete, false) = false;

DO $v717_p2_post$
DECLARE v_def text;
BEGIN
  SELECT pg_get_indexdef(x.indexrelid) INTO v_def
    FROM pg_index x
   WHERE x.indexrelid = to_regclass('public.idx_campaign_input_data_pending_head_v717') AND x.indisvalid AND x.indisready AND x.indislive;
  IF v_def IS DISTINCT FROM 'CREATE INDEX idx_campaign_input_data_pending_head_v717 ON public.auto_campaign_input_data USING btree (campaign_id, ((id + 0))) WHERE ((status = ''chờ xử lý''::text) AND (COALESCE(is_delete, false) = false))' THEN
    RAISE EXCEPTION 'V717 p2 postflight: chỉ mục chưa hợp lệ (%): chạy rollback p2 rồi chạy lại', coalesce(v_def, 'không có / INVALID');
  END IF;
END $v717_p2_post$;

RESET lock_timeout;
RESET statement_timeout;
