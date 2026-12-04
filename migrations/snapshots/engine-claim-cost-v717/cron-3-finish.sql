-- V717 qua job pg_cron, bước 3 (sau khi lệnh dựng xong: không còn phiên CREATE INDEX CONCURRENTLY … _v717 trong pg_stat_activity):
-- kiểm chỉ mục nào đã hợp lệ đúng định nghĩa của file migration và xoá job tương ứng. Phần chưa xong / INVALID thì giữ job (đã tắt) để
-- xem cron.job_run_details, báo trong kết quả (gỡ bằng file rollback rồi làm lại). Ghi sổ làm riêng, đúng nội dung file migration (câu
-- INSERT ở docs/ENGINE_CLAIM_COST_V717.md, mục Apply), như V714. Chạy lại được.
DO $v717cron_finish$
DECLARE
  v_part record;
BEGIN
  IF EXISTS (SELECT 1 FROM pg_stat_activity a WHERE a.pid <> pg_backend_pid() AND a.state = 'active'
                AND a.query LIKE 'CREATE INDEX CONCURRENTLY idx\_campaign\_%\_v717%') THEN
    RAISE EXCEPTION 'Lệnh dựng chỉ mục V717 vẫn đang chạy, chờ xong rồi chạy lại';
  END IF;
  FOR v_part IN
    SELECT * FROM (VALUES
      ('aka-v717-p1-index', 'migration_v717_engine_claim_cost_p1_details_window_index', 'public.idx_campaign_details_account_action_created_v717',
       'CREATE INDEX idx_campaign_details_account_action_created_v717 ON public.auto_campaign_details USING btree (account_id, action_code, created_at)'),
      ('aka-v717-p2-index', 'migration_v717_engine_claim_cost_p2_input_pending_head_index', 'public.idx_campaign_input_data_pending_head_v717',
       'CREATE INDEX idx_campaign_input_data_pending_head_v717 ON public.auto_campaign_input_data USING btree (campaign_id, ((id + 0))) WHERE ((status = ''chờ xử lý''::text) AND (COALESCE(is_delete, false) = false))')
    ) x(job, migration, idx, def)
  LOOP
    IF EXISTS (SELECT 1 FROM pg_index x WHERE x.indexrelid = to_regclass(v_part.idx) AND x.indisvalid AND x.indisready AND x.indislive
                  AND pg_get_indexdef(x.indexrelid) = v_part.def) THEN
      PERFORM cron.unschedule(v_part.job) FROM cron.job WHERE jobname = v_part.job;
    END IF;
  END LOOP;
END $v717cron_finish$;

SELECT x.idx, x.migration,
       (SELECT CASE WHEN i.indisvalid AND i.indisready AND i.indislive THEN 'hợp lệ' ELSE 'INVALID' END FROM pg_index i WHERE i.indexrelid = to_regclass(x.idx)) AS index_state,
       pg_size_pretty(pg_relation_size(to_regclass(x.idx))) AS index_size,
       (SELECT version FROM supabase_migrations.schema_migrations s WHERE s.name = x.migration) AS ledger_version,
       (SELECT count(*) FROM cron.job j WHERE j.jobname = x.job) AS job_left,
       to_char(clock_timestamp() AT TIME ZONE 'Asia/Ho_Chi_Minh', 'YYYY-MM-DD HH24:MI:SS.MS') AS vn_at
  FROM (VALUES ('aka-v717-p1-index', 'migration_v717_engine_claim_cost_p1_details_window_index', 'public.idx_campaign_details_account_action_created_v717'),
               ('aka-v717-p2-index', 'migration_v717_engine_claim_cost_p2_input_pending_head_index', 'public.idx_campaign_input_data_pending_head_v717')) x(job, migration, idx);
