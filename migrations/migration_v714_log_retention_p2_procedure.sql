-- V714 p2 (03/12/2026): thủ tục dọn 3 bảng log theo số ngày anh chốt + job pg_cron, CÔNG TẮC TẮT.
-- Phương án, số đo, nơi đọc / ghi, kết quả thử cục bộ: docs/LOG_RETENTION_PLAN_20261203.md (mục 3–6, 10).
--
--   auto_run_steps      giữ 60 ngày; bước còn sự kiện (auto_campaign_run_events.run_step_id) trỏ tới thì giữ (cần chỉ mục V714 p1)
--   auto_runs           giữ 90 ngày; lượt còn bước hoặc còn sự kiện trỏ tới thì giữ; không đi trước con trỏ của auto_run_steps
--   auto_campaign_logs  giữ 90 ngày (lịch sử chạy khách xem)
--   KHÔNG xoá: auto_campaign_run_events (CRM dùng làm tín hiệu), ai_log, auto_zalo_api_error_logs, cron.job_run_details.
--
-- private.aka_agent_log_retention_run(p_budget_ms, p_dry_run): xoá theo khoảng id (mốc id tìm nhị phân trên khoá chính), con trỏ lưu ở
-- private.aka_agent_log_retention_state, mỗi lô một giao dịch (COMMIT trong thủ tục ⇒ SECURITY INVOKER, không có mệnh đề SET), dừng
-- khi hết ngân sách (mặc định 80 giây, trần pg_cron 120 giây tính cho cả câu CALL), đủ trần dòng, hoặc WAL chưa archive vượt ngưỡng.
-- Dry-run (đếm, không xoá; chạy được khi công tắc tắt) dùng con trỏ riêng dry_*, cộng dồn qua nhiều lượt; làm lại từ đầu:
--   DELETE FROM private.aka_agent_log_retention_state WHERE step LIKE 'dry\_%';
-- Mỗi lượt ghi một dòng tóm tắt vào private.aka_agent_log_retention_runs (giữ 60 ngày).
-- Thiết lập log_retention.* trong auto_system_settings đổi được không cần migration (0 ngày = không xoá bảng đó; 1–6 tính là 7).
-- Job aka-agent-log-retention: */5 19-21 * * * (GMT) = 02:00–04:55 VN, mỗi 5 phút; công tắc tắt thì lượt thoát ngay, không ghi gì.
--
-- Chỉ tạo đối tượng mới trong schema private, thêm thiết lập và job; không đổi bảng / hàm đang có, không làm PostgREST nạp lại schema.
-- Chạy SAU p1 (chỉ mục; thiếu chỉ mục thì thủ tục tự bỏ qua bước dọn auto_run_steps, và auto_runs không tiến vì chờ con trỏ bước).
-- Apply: supabase db query --linked -f <file này> (một request, một giao dịch) hoặc psql -f; ghi sổ theo docs/LOG_RETENTION_PLAN_20261203.md mục 10.
-- Gỡ: migrations/rollback_v714_log_retention_p2_procedure.sql. Dòng đã xoá không lấy lại được.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

DO $v714_p2_pre$
BEGIN
  IF to_regclass('supabase_migrations.schema_migrations') IS NOT NULL THEN
    IF EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE name = 'migration_v714_log_retention_p2_procedure') THEN
      RAISE EXCEPTION 'V714 p2 đã có trong sổ migration, không chạy lại';
    END IF;
  END IF;
  IF to_regclass('private.aka_agent_log_retention_state') IS NOT NULL OR to_regclass('private.aka_agent_log_retention_runs') IS NOT NULL THEN
    RAISE EXCEPTION 'V714 p2: đã có bảng trạng thái (lần chạy trước để lại?)';
  END IF;
  IF to_regprocedure('private.aka_agent_log_retention_run(integer,boolean)') IS NOT NULL THEN
    RAISE EXCEPTION 'V714 p2: đã có private.aka_agent_log_retention_run';
  END IF;
  IF EXISTS (SELECT 1 FROM public.auto_system_settings s WHERE s.key LIKE 'log\_retention.%') THEN
    RAISE EXCEPTION 'V714 p2: đã có thiết lập log_retention.*';
  END IF;
  -- IF lồng: câu đọc cron.job chỉ được phân tích khi pg_cron có cài.
  IF to_regclass('cron.job') IS NOT NULL THEN
    IF EXISTS (SELECT 1 FROM cron.job j WHERE j.jobname = 'aka-agent-log-retention') THEN
      RAISE EXCEPTION 'V714 p2: đã có job aka-agent-log-retention';
    END IF;
  END IF;
  -- Điều kiện giữ dựa vào đúng ba khoá ngoại và hai chỉ mục này như lúc viết (03/12/2026, sau V712).
  IF NOT EXISTS (SELECT 1 FROM pg_constraint c WHERE c.conname = 'auto_campaign_run_events_run_step_id_fkey'
                  AND c.conrelid = 'public.auto_campaign_run_events'::regclass AND c.confrelid = 'public.auto_run_steps'::regclass AND c.confdeltype = 'n')
     OR NOT EXISTS (SELECT 1 FROM pg_constraint c WHERE c.conname = 'auto_campaign_run_events_run_id_fkey'
                  AND c.conrelid = 'public.auto_campaign_run_events'::regclass AND c.confrelid = 'public.auto_runs'::regclass AND c.confdeltype = 'n')
     OR NOT EXISTS (SELECT 1 FROM pg_constraint c WHERE c.conname = 'auto_run_steps_run_id_fkey'
                  AND c.conrelid = 'public.auto_run_steps'::regclass AND c.confrelid = 'public.auto_runs'::regclass AND c.confdeltype = 'a') THEN
    RAISE EXCEPTION 'V714 p2: khoá ngoại giữa auto_runs / auto_run_steps / auto_campaign_run_events không còn như lúc viết';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_index x WHERE x.indexrelid = to_regclass('public.idx_run_steps_run') AND x.indisvalid)
     OR NOT EXISTS (SELECT 1 FROM pg_index x WHERE x.indexrelid = to_regclass('public.idx_campaign_run_events_run_sequence') AND x.indisvalid) THEN
    RAISE EXCEPTION 'V714 p2: thiếu chỉ mục idx_run_steps_run / idx_campaign_run_events_run_sequence (điều kiện giữ của auto_runs cần)';
  END IF;
  IF to_regprocedure('public.aka_agent_engine_setting(text,text)') IS NULL THEN
    RAISE EXCEPTION 'V714 p2: thiếu public.aka_agent_engine_setting (V517)';
  END IF;
END $v714_p2_pre$;

-- Con trỏ của từng bước (bước thật: steps / runs / logs; dry-run: dry_steps / dry_runs / dry_logs).
CREATE TABLE private.aka_agent_log_retention_state (
  step text PRIMARY KEY CHECK (step IN ('steps', 'runs', 'logs', 'dry_steps', 'dry_runs', 'dry_logs')),
  next_id bigint NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL DEFAULT now(),
  last_result jsonb
);
-- Một dòng tóm tắt mỗi lượt (để kiểm mỗi sáng); thủ tục tự xoá dòng cũ hơn 60 ngày.
CREATE TABLE private.aka_agent_log_retention_runs (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  started_at timestamptz NOT NULL,
  finished_at timestamptz NOT NULL,
  dry_run boolean NOT NULL,
  stop_reason text,
  result jsonb NOT NULL
);
CREATE INDEX idx_aka_agent_log_retention_runs_started ON private.aka_agent_log_retention_runs (started_at);
ALTER TABLE private.aka_agent_log_retention_state ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.aka_agent_log_retention_runs ENABLE ROW LEVEL SECURITY;
COMMENT ON TABLE private.aka_agent_log_retention_state IS 'V714: con trỏ id của job dọn log (aka_agent_log_retention_run); dry_* là của dry-run.';
COMMENT ON TABLE private.aka_agent_log_retention_runs IS 'V714: tóm tắt từng lượt job dọn log (số dòng, lô, ms, WAL, mốc, lý do dừng); giữ 60 ngày.';

-- Thiết lập số nguyên: không phải số thì dùng mặc định, kẹp trong [p_min, p_max].
CREATE FUNCTION private.aka_agent_log_retention_int(p_key text, p_default integer, p_min integer, p_max integer)
RETURNS integer LANGUAGE sql STABLE SET search_path TO '' AS $f$
  SELECT CASE WHEN v.raw ~ '^-?[0-9]{1,9}$' THEN least(greatest(v.raw::integer, p_min), p_max) ELSE p_default END
    FROM (SELECT btrim(coalesce(public.aka_agent_engine_setting(p_key, p_default::text), '')) AS raw) v
$f$;

-- Số ngày giữ: <= 0 là không xoá bảng đó; 1–6 tính là 7 (gõ nhầm không xoá dữ liệu mới); tối đa 3650; không phải số thì mặc định.
CREATE FUNCTION private.aka_agent_log_retention_days(p_key text, p_default integer)
RETURNS integer LANGUAGE sql STABLE SET search_path TO '' AS $f$
  SELECT CASE WHEN v.raw !~ '^-?[0-9]{1,9}$' THEN p_default
              WHEN v.raw::integer <= 0 THEN 0
              ELSE least(greatest(v.raw::integer, 7), 3650) END
    FROM (SELECT btrim(coalesce(public.aka_agent_engine_setting(p_key, p_default::text), '')) AS raw) v
$f$;

-- Id nhỏ nhất (>= p_lo) mà dòng đầu tiên từ id đó có thời gian >= mốc; mọi dòng id nhỏ hơn đều cũ hơn mốc (id tăng theo thời gian).
-- Chỉ tra khoá chính, ~27 lần; trả max(id) + 1 nếu mọi dòng đều cũ hơn mốc.
CREATE FUNCTION private.aka_agent_log_retention_cut(p_table regclass, p_key text, p_time text, p_lo bigint, p_cutoff timestamptz)
RETURNS bigint LANGUAGE plpgsql STABLE SET search_path TO '' AS $f$
DECLARE v_lo bigint := p_lo; v_hi bigint; v_mid bigint; v_ts timestamptz;
BEGIN
  EXECUTE format('SELECT %I FROM %s ORDER BY %I DESC LIMIT 1', p_key, p_table, p_key) INTO v_hi;
  IF v_hi IS NULL OR v_hi < p_lo THEN RETURN p_lo; END IF;
  v_hi := v_hi + 1;
  WHILE v_lo < v_hi LOOP
    v_mid := v_lo + (v_hi - v_lo) / 2;
    EXECUTE format('SELECT %I FROM %s WHERE %I >= $1 AND %I IS NOT NULL ORDER BY %I LIMIT 1', p_time, p_table, p_key, p_time, p_key)
      INTO v_ts USING v_mid;
    IF v_ts IS NULL OR v_ts >= p_cutoff THEN v_hi := v_mid; ELSE v_lo := v_mid + 1; END IF;
  END LOOP;
  RETURN v_lo;
END $f$;

-- Thời gian của dòng đầu tiên chưa xử lý của một bước (theo con trỏ). Không còn dòng nào sau con trỏ thì không ràng buộc (now()).
CREATE FUNCTION private.aka_agent_log_retention_cursor_time(p_step text, p_table regclass, p_key text, p_time text)
RETURNS timestamptz LANGUAGE plpgsql STABLE SET search_path TO '' AS $f$
DECLARE v_next bigint; v_ts timestamptz;
BEGIN
  SELECT s.next_id INTO v_next FROM private.aka_agent_log_retention_state s WHERE s.step = p_step;
  EXECUTE format('SELECT %I FROM %s WHERE %I >= $1 AND %I IS NOT NULL ORDER BY %I LIMIT 1', p_time, p_table, p_key, p_time, p_key)
    INTO v_ts USING coalesce(v_next, 0);
  RETURN coalesce(v_ts, now());
END $f$;

-- WAL đã ghi mà chưa archive (byte), từ pg_stat_archiver (ai cũng đọc được); NULL nếu không có archive.
CREATE FUNCTION private.aka_agent_log_retention_wal_backlog()
RETURNS bigint LANGUAGE plpgsql STABLE SET search_path TO '' AS $f$
DECLARE v_name text; v_seg bigint; v_start pg_lsn;
BEGIN
  SELECT a.last_archived_wal INTO v_name FROM pg_catalog.pg_stat_archiver a;
  IF v_name IS NULL OR v_name !~ '^[0-9A-F]{24}$' THEN RETURN NULL; END IF;
  SELECT s.setting::bigint INTO v_seg FROM pg_catalog.pg_settings s WHERE s.name = 'wal_segment_size';
  -- Tên tệp WAL: 8 hex timeline, 8 hex phần cao của LSN, 8 hex số đoạn trong phần đó.
  v_start := (substr(v_name, 9, 8) || '/' || to_hex(('x' || substr(v_name, 17, 8))::bit(32)::bigint * v_seg))::pg_lsn;
  RETURN greatest(pg_catalog.pg_wal_lsn_diff(pg_catalog.pg_current_wal_lsn(), v_start)::bigint - v_seg, 0);
END $f$;

CREATE PROCEDURE private.aka_agent_log_retention_run(p_budget_ms integer DEFAULT 80000, p_dry_run boolean DEFAULT false)
LANGUAGE plpgsql AS $proc$
DECLARE
  v_lock_key constant bigint := pg_catalog.hashtextextended('aka_agent_log_retention', 0);
  v_dry constant boolean := coalesce(p_dry_run, false);
  v_started timestamptz := pg_catalog.clock_timestamp();
  v_deadline timestamptz;
  v_pause double precision;
  v_margin interval;
  v_wal_limit bigint;
  v_steps_days integer;
  v_runs_days integer;
  v_logs_days integer;
  v_step_idx boolean;
  s record;
  v_state text;
  v_cutoff timestamptz;
  v_cut bigint;
  v_from bigint;
  v_to bigint;
  v_n bigint;
  v_done bigint;
  v_scanned bigint;
  v_max bigint;
  v_batches integer;
  v_ms numeric;
  v_wal numeric;
  v_t0 timestamptz;
  v_lsn0 pg_lsn;
  v_backlog bigint;
  v_total bigint;
  v_stop text;
  v_skip text;
  v_result jsonb := '{}'::jsonb;
BEGIN
  IF NOT pg_catalog.pg_try_advisory_lock(v_lock_key) THEN
    RAISE NOTICE 'log_retention: lượt khác đang chạy, bỏ qua';
    RETURN;
  END IF;
  -- Công tắc tắt: lượt thật thoát ngay, không ghi gì. Dry-run vẫn chạy được để kiểm trước khi bật.
  IF NOT v_dry AND public.aka_agent_engine_setting('log_retention.enabled', 'false') IS DISTINCT FROM 'true' THEN
    PERFORM pg_catalog.pg_advisory_unlock(v_lock_key);
    RETURN;
  END IF;
  v_deadline := v_started + pg_catalog.make_interval(secs => least(greatest(coalesce(p_budget_ms, 80000), 1000), 100000) / 1000.0);
  v_pause := private.aka_agent_log_retention_int('log_retention.pause_ms', 100, 0, 5000) / 1000.0;
  v_margin := pg_catalog.make_interval(hours => private.aka_agent_log_retention_int('log_retention.dependency_margin_hours', 24, 1, 168));
  v_wal_limit := private.aka_agent_log_retention_int('log_retention.wal_backlog_limit_mb', 6144, 0, 1048576)::bigint * 1048576;
  v_steps_days := private.aka_agent_log_retention_days('log_retention.steps.days', 60);
  v_runs_days := private.aka_agent_log_retention_days('log_retention.runs.days', 90);
  v_logs_days := private.aka_agent_log_retention_days('log_retention.logs.days', 90);
  -- Không có chỉ mục run_step_id hợp lệ thì mỗi bước bị xoá kéo theo một lần quét bảng sự kiện: bỏ qua bước dọn auto_run_steps.
  SELECT EXISTS (SELECT 1 FROM pg_catalog.pg_index i JOIN pg_catalog.pg_attribute a ON a.attrelid = i.indrelid AND a.attnum = i.indkey[0]
                  WHERE i.indrelid = 'public.auto_campaign_run_events'::regclass AND a.attname = 'run_step_id'
                    AND i.indisvalid AND i.indisready)
    INTO v_step_idx;

  FOR s IN SELECT * FROM (VALUES
    (1, 'steps', 'public.auto_run_steps', 'id', 'started_at', v_steps_days, 5000, 'log_retention.steps.max_rows', 300000,
     $g$ AND NOT EXISTS (SELECT 1 FROM public.auto_campaign_run_events e WHERE e.run_step_id = x.id) $g$,
     $g$ AND NOT EXISTS (SELECT 1 FROM public.auto_campaign_run_events e WHERE e.run_step_id = x.id) $g$),
    -- Dry-run của lượt bỏ điều kiện "còn bước" (bước của lượt quá 90 ngày đều quá 60 ngày, sẽ bị xoá trừ khi có sự kiện trỏ tới, mà khi đó
    -- lượt cũng có sự kiện trỏ tới), để đếm được số sẽ xoá trước khi xoá bước.
    (2, 'runs', 'public.auto_runs', 'id', 'created_at', v_runs_days, 2000, 'log_retention.runs.max_rows', 50000,
     $g$ AND NOT EXISTS (SELECT 1 FROM public.auto_run_steps st WHERE st.run_id = x.id)
         AND NOT EXISTS (SELECT 1 FROM public.auto_campaign_run_events e WHERE e.run_id = x.id) $g$,
     $g$ AND NOT EXISTS (SELECT 1 FROM public.auto_campaign_run_events e WHERE e.run_id = x.id) $g$),
    (3, 'logs', 'public.auto_campaign_logs', 'id', 'created_at', v_logs_days, 10000, 'log_retention.logs.max_rows', 1000000, '', '')
  ) AS t(ord, step, tbl, key, tcol, days, batch, max_key, max_def, guard, dry_guard) ORDER BY ord LOOP
    v_skip := NULL;
    IF s.days <= 0 THEN
      v_skip := 'disabled';
    ELSIF s.step = 'steps' AND NOT v_step_idx THEN
      v_skip := 'missing_run_step_id_index';
    END IF;
    IF v_skip IS NOT NULL THEN
      v_result := v_result || jsonb_build_object(s.step, jsonb_build_object('skipped', v_skip));
      CONTINUE;
    END IF;
    v_state := CASE WHEN v_dry THEN 'dry_' || s.step ELSE s.step END;
    INSERT INTO private.aka_agent_log_retention_state (step) VALUES (v_state) ON CONFLICT (step) DO NOTHING;
    SELECT st.next_id INTO v_from FROM private.aka_agent_log_retention_state st WHERE st.step = v_state;
    v_cutoff := pg_catalog.clock_timestamp() - pg_catalog.make_interval(days => s.days);
    IF s.step = 'runs' AND NOT v_dry THEN
      -- Lượt không đi trước con trỏ bước (trừ biên dự phòng): lượt còn bước chưa xoá mà bị con trỏ đi qua thì không bao giờ được xoá.
      v_cutoff := least(v_cutoff,
        private.aka_agent_log_retention_cursor_time('steps', 'public.auto_run_steps'::regclass, 'id', 'started_at') - v_margin);
    END IF;
    v_cut := private.aka_agent_log_retention_cut(s.tbl::regclass, s.key, s.tcol, v_from, v_cutoff);
    v_max := private.aka_agent_log_retention_int(s.max_key, s.max_def, 0, 10000000);
    v_done := 0; v_scanned := 0; v_batches := 0; v_ms := 0; v_wal := 0;
    WHILE v_from < v_cut LOOP
      IF pg_catalog.clock_timestamp() >= v_deadline THEN v_stop := 'budget'; EXIT; END IF;
      IF v_done >= v_max OR v_scanned >= v_max * 4 THEN EXIT; END IF;
      IF NOT v_dry THEN
        v_backlog := private.aka_agent_log_retention_wal_backlog();
        IF v_backlog IS NOT NULL AND v_backlog > v_wal_limit THEN v_stop := 'wal_backlog'; EXIT; END IF;
      END IF;
      PERFORM pg_catalog.set_config('lock_timeout', '5s', true);
      v_to := least(v_from + s.batch, v_cut);
      v_t0 := pg_catalog.clock_timestamp();
      v_lsn0 := pg_catalog.pg_current_wal_insert_lsn();
      IF v_dry THEN
        EXECUTE pg_catalog.format('SELECT count(*) FROM %s x WHERE x.%I >= $1 AND x.%I < $2 %s', s.tbl, s.key, s.key, s.dry_guard)
          INTO v_n USING v_from, v_to;
      ELSE
        EXECUTE pg_catalog.format('DELETE FROM %s x WHERE x.%I >= $1 AND x.%I < $2 %s', s.tbl, s.key, s.key, s.guard)
          USING v_from, v_to;
        GET DIAGNOSTICS v_n = ROW_COUNT;
      END IF;
      UPDATE private.aka_agent_log_retention_state SET next_id = v_to, updated_at = pg_catalog.clock_timestamp() WHERE step = v_state;
      v_ms := v_ms + extract(epoch FROM pg_catalog.clock_timestamp() - v_t0) * 1000;
      v_wal := v_wal + pg_catalog.pg_wal_lsn_diff(pg_catalog.pg_current_wal_insert_lsn(), v_lsn0);
      v_scanned := v_scanned + (v_to - v_from);
      v_done := v_done + v_n;
      v_batches := v_batches + 1;
      v_from := v_to;
      COMMIT;
      IF v_pause > 0 THEN PERFORM pg_catalog.pg_sleep(v_pause); END IF;
    END LOOP;
    SELECT coalesce((st.last_result ->> 'total')::bigint, 0) + v_done INTO v_total
      FROM private.aka_agent_log_retention_state st WHERE st.step = v_state;
    v_result := v_result || jsonb_build_object(s.step, jsonb_build_object(
      'days', s.days, 'cutoff', v_cutoff, 'cut', v_cut, 'next', v_from, 'rows', v_done, 'total', v_total,
      'batches', v_batches, 'ms', round(v_ms), 'walBytes', round(v_wal), 'caughtUp', v_from >= v_cut));
    UPDATE private.aka_agent_log_retention_state SET last_result = v_result -> s.step, updated_at = pg_catalog.clock_timestamp()
     WHERE step = v_state;
    COMMIT;
    EXIT WHEN v_stop IS NOT NULL;
  END LOOP;
  INSERT INTO private.aka_agent_log_retention_runs (started_at, finished_at, dry_run, stop_reason, result)
    VALUES (v_started, pg_catalog.clock_timestamp(), v_dry, v_stop, v_result);
  DELETE FROM private.aka_agent_log_retention_runs WHERE started_at < pg_catalog.clock_timestamp() - interval '60 days';
  COMMIT;
  PERFORM pg_catalog.pg_advisory_unlock(v_lock_key);
END $proc$;

COMMENT ON PROCEDURE private.aka_agent_log_retention_run(integer, boolean) IS
  'V714: dọn auto_run_steps / auto_runs / auto_campaign_logs theo log_retention.* (công tắc log_retention.enabled); job pg_cron aka-agent-log-retention.';

INSERT INTO public.auto_system_settings (key, value, description) VALUES
  ('log_retention.enabled', 'false', 'V714: bật job dọn auto_run_steps / auto_runs / auto_campaign_logs (true / false). Tắt thì lượt pg_cron thoát ngay.'),
  ('log_retention.steps.days', '60', 'V714: số ngày giữ auto_run_steps (anh chốt 03/12/2026). 0 = không xoá; 1–6 tính là 7. Bước còn sự kiện trỏ tới luôn giữ.'),
  ('log_retention.runs.days', '90', 'V714: số ngày giữ auto_runs (anh chốt 03/12/2026). 0 = không xoá; 1–6 tính là 7. Lượt còn bước / sự kiện trỏ tới luôn giữ.'),
  ('log_retention.logs.days', '90', 'V714: số ngày giữ auto_campaign_logs, lịch sử chạy khách xem (anh chốt 03/12/2026). 0 = không xoá; 1–6 tính là 7.'),
  ('log_retention.steps.max_rows', '300000', 'V714: số dòng auto_run_steps xoá tối đa mỗi lượt.'),
  ('log_retention.runs.max_rows', '50000', 'V714: số dòng auto_runs xoá tối đa mỗi lượt.'),
  ('log_retention.logs.max_rows', '1000000', 'V714: số dòng auto_campaign_logs xoá tối đa mỗi lượt.'),
  ('log_retention.pause_ms', '100', 'V714: nghỉ giữa hai lô xoá (ms); tăng để giảm tải lên DB.'),
  ('log_retention.wal_backlog_limit_mb', '6144', 'V714: WAL chưa archive vượt ngưỡng này (MB) thì dừng lượt.'),
  ('log_retention.dependency_margin_hours', '24', 'V714: auto_runs không xoá vượt con trỏ auto_run_steps trừ số giờ này.');

REVOKE ALL ON TABLE private.aka_agent_log_retention_state, private.aka_agent_log_retention_runs FROM PUBLIC;
REVOKE ALL ON FUNCTION private.aka_agent_log_retention_int(text, integer, integer, integer) FROM PUBLIC;
REVOKE ALL ON FUNCTION private.aka_agent_log_retention_days(text, integer) FROM PUBLIC;
REVOKE ALL ON FUNCTION private.aka_agent_log_retention_cut(regclass, text, text, bigint, timestamptz) FROM PUBLIC;
REVOKE ALL ON FUNCTION private.aka_agent_log_retention_cursor_time(text, regclass, text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION private.aka_agent_log_retention_wal_backlog() FROM PUBLIC;
REVOKE ALL ON PROCEDURE private.aka_agent_log_retention_run(integer, boolean) FROM PUBLIC;
DO $v714_p2_grants$
DECLARE r text;
BEGIN
  FOREACH r IN ARRAY ARRAY['anon', 'authenticated', 'service_role', 'aka_agent_desktop', 'aka_agent_chat_api'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
      EXECUTE format('REVOKE ALL ON TABLE private.aka_agent_log_retention_state, private.aka_agent_log_retention_runs FROM %I', r);
      EXECUTE format('REVOKE ALL ON FUNCTION private.aka_agent_log_retention_int(text, integer, integer, integer), '
        || 'private.aka_agent_log_retention_days(text, integer), private.aka_agent_log_retention_cut(regclass, text, text, bigint, timestamptz), '
        || 'private.aka_agent_log_retention_cursor_time(text, regclass, text, text), private.aka_agent_log_retention_wal_backlog() FROM %I', r);
      EXECUTE format('REVOKE ALL ON PROCEDURE private.aka_agent_log_retention_run(integer, boolean) FROM %I', r);
    END IF;
  END LOOP;
END $v714_p2_grants$;

-- pg_cron (GMT): 02:00–04:55 VN, mỗi 5 phút. Công tắc tắt thì lượt thoát ngay.
DO $v714_p2_cron$
BEGIN
  IF to_regprocedure('cron.schedule(text,text,text)') IS NOT NULL THEN
    PERFORM cron.schedule('aka-agent-log-retention', '*/5 19-21 * * *', 'CALL private.aka_agent_log_retention_run(80000, false)');
  END IF;
END $v714_p2_cron$;

DO $v714_p2_post$
DECLARE r record; v_md5 text; v_role text;
BEGIN
  FOR r IN SELECT * FROM (VALUES
    ('private.aka_agent_log_retention_int(text,integer,integer,integer)', 'ea727e9bc87d1ca60d824d2fdec27ba2'),
    ('private.aka_agent_log_retention_days(text,integer)', '30b9d36d96cadd944d8bb4eb783baa68'),
    ('private.aka_agent_log_retention_cut(regclass,text,text,bigint,timestamp with time zone)', '9dd30ef7b214dd5f79842f874fdac0be'),
    ('private.aka_agent_log_retention_cursor_time(text,regclass,text,text)', 'dd0f2fa2a9c85126d2ebc1b44b83aae1'),
    ('private.aka_agent_log_retention_wal_backlog()', 'ab4784252763892b4d5fd656250e67cf'),
    ('private.aka_agent_log_retention_run(integer,boolean)', '9479cd4a5817a779f4093c443ec7b57f')) AS t(sig, md5) LOOP
    SELECT md5(p.prosrc) INTO v_md5 FROM pg_proc p WHERE p.oid = to_regprocedure(r.sig);
    IF v_md5 IS DISTINCT FROM r.md5 THEN RAISE EXCEPTION 'V714 p2 postflight: % có md5 %', r.sig, coalesce(v_md5, 'không có'); END IF;
    FOREACH v_role IN ARRAY ARRAY['anon', 'authenticated', 'service_role', 'aka_agent_desktop', 'aka_agent_chat_api'] LOOP
      IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = v_role) AND has_function_privilege(v_role, r.sig, 'EXECUTE') THEN
        RAISE EXCEPTION 'V714 p2 postflight: % chạy được %', v_role, r.sig;
      END IF;
    END LOOP;
  END LOOP;
  FOREACH v_role IN ARRAY ARRAY['anon', 'authenticated', 'service_role', 'aka_agent_desktop', 'aka_agent_chat_api'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = v_role)
       AND (has_table_privilege(v_role, 'private.aka_agent_log_retention_state', 'SELECT,INSERT,UPDATE,DELETE')
            OR has_table_privilege(v_role, 'private.aka_agent_log_retention_runs', 'SELECT,INSERT,UPDATE,DELETE')) THEN
      RAISE EXCEPTION 'V714 p2 postflight: % có quyền trên bảng trạng thái', v_role;
    END IF;
  END LOOP;
  IF (SELECT count(*) FROM public.auto_system_settings s WHERE s.key LIKE 'log\_retention.%' AND s.is_active) <> 10
     OR (SELECT s.value FROM public.auto_system_settings s WHERE s.key = 'log_retention.enabled') IS DISTINCT FROM 'false' THEN
    RAISE EXCEPTION 'V714 p2 postflight: thiết lập log_retention.* không đủ hoặc công tắc không tắt';
  END IF;
  IF to_regclass('cron.job') IS NOT NULL THEN
    IF NOT EXISTS (SELECT 1 FROM cron.job j WHERE j.jobname = 'aka-agent-log-retention' AND j.schedule = '*/5 19-21 * * *'
                    AND j.command = 'CALL private.aka_agent_log_retention_run(80000, false)' AND j.active) THEN
      RAISE EXCEPTION 'V714 p2 postflight: thiếu job aka-agent-log-retention';
    END IF;
  END IF;
END $v714_p2_post$;

COMMIT;
