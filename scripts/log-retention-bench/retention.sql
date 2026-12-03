-- BẢN MẪU để đo trên Postgres cục bộ, KHÔNG phải migration, KHÔNG apply lên production.
-- Thủ tục dọn 7 bảng log theo docs/LOG_RETENTION_PLAN_20261203.md mục 4: xoá theo khoảng id với con trỏ lưu lại, mỗi lô một giao dịch,
-- giữ dòng còn bị khoá ngoại trỏ tới, dừng theo ngân sách thời gian / trần dòng / ngưỡng WAL. SECURITY INVOKER và không có mệnh đề SET
-- vì Postgres cấm thủ tục SECURITY DEFINER hoặc có SET gọi COMMIT.
\set ON_ERROR_STOP 1

CREATE TABLE IF NOT EXISTS private.aka_agent_log_retention_state (
  step text PRIMARY KEY,
  next_id bigint NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL DEFAULT now(),
  last_result jsonb
);
CREATE TABLE IF NOT EXISTS private.aka_agent_log_retention_batches (
  id bigserial PRIMARY KEY, call_id bigint NOT NULL, step text NOT NULL, from_id bigint, to_id bigint, deleted bigint,
  ms numeric, wal_bytes bigint, locks text, at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE SEQUENCE IF NOT EXISTS private.aka_agent_log_retention_call_seq;

-- Id nhỏ nhất (≥ p_lo) mà dòng đầu tiên từ id đó có thời gian ≥ mốc: mọi dòng có id nhỏ hơn đều cũ hơn mốc (id tăng theo thời gian).
-- Chỉ đọc khoá chính, ~27 lần tra; trả max(id)+1 nếu mọi dòng đều cũ hơn mốc.
CREATE OR REPLACE FUNCTION private.aka_agent_log_retention_cut(p_table regclass, p_key text, p_time text, p_lo bigint, p_cutoff timestamptz)
RETURNS bigint LANGUAGE plpgsql STABLE AS $$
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
END $$;

-- Thời gian của dòng đầu tiên chưa xử lý của một bước (con trỏ). Không còn dòng nào sau con trỏ thì không ràng buộc (now()).
CREATE OR REPLACE FUNCTION private.aka_agent_log_retention_cursor_time(p_step text, p_table regclass, p_key text, p_time text)
RETURNS timestamptz LANGUAGE plpgsql STABLE AS $$
DECLARE v_next bigint; v_ts timestamptz;
BEGIN
  SELECT next_id INTO v_next FROM private.aka_agent_log_retention_state WHERE step = p_step;
  EXECUTE format('SELECT %I FROM %s WHERE %I >= $1 AND %I IS NOT NULL ORDER BY %I LIMIT 1', p_time, p_table, p_key, p_time, p_key)
    INTO v_ts USING coalesce(v_next, 0);
  RETURN coalesce(v_ts, now());
END $$;

CREATE OR REPLACE PROCEDURE private.aka_agent_log_retention_run(p_budget_ms integer DEFAULT 80000, p_dry_run boolean DEFAULT false)
LANGUAGE plpgsql AS $$
DECLARE
  v_lock_key constant bigint := hashtextextended('aka_agent_log_retention', 0);
  v_call bigint := nextval('private.aka_agent_log_retention_call_seq');
  v_deadline timestamptz := clock_timestamp() + make_interval(secs => greatest(coalesce(p_budget_ms, 80000), 100) / 1000.0);
  v_wal_limit bigint := public.aka_agent_engine_setting('log_retention.wal_limit_mb', '6144')::bigint * 1024 * 1024;
  v_pause double precision := public.aka_agent_engine_setting('log_retention.pause_ms', '100')::double precision / 1000.0;
  v_margin interval := make_interval(hours => public.aka_agent_engine_setting('log_retention.dependency_margin_hours', '24')::integer);
  v_probe boolean := public.aka_agent_engine_setting('log_retention.probe_locks', 'false') = 'true';
  v_events_days integer := public.aka_agent_engine_setting('log_retention.events.days', '90')::integer;
  v_runs_days integer := public.aka_agent_engine_setting('log_retention.runs.days', '60')::integer;
  v_steps_days integer := public.aka_agent_engine_setting('log_retention.steps.days', '30')::integer;
  v_steps_lag boolean;
  v_step_idx boolean;
  s record;
  v_cutoff timestamptz; v_cut bigint; v_from bigint; v_to bigint; v_n bigint; v_done bigint; v_scanned bigint; v_max bigint;
  v_t0 timestamptz; v_lsn0 pg_lsn; v_locks text; v_stop text; v_skip text; v_result jsonb := '{}'::jsonb;
BEGIN
  IF NOT pg_try_advisory_lock(v_lock_key) THEN RAISE NOTICE 'log_retention: lượt khác đang chạy'; RETURN; END IF;
  IF public.aka_agent_engine_setting('log_retention.enabled', 'false') <> 'true' THEN
    PERFORM pg_advisory_unlock(v_lock_key); RAISE NOTICE 'log_retention: công tắc tắt'; RETURN;
  END IF;
  -- Không có chỉ mục run_step_id thì mỗi bước bị xoá kéo theo một lần quét toàn bảng sự kiện: bỏ qua bước (và lượt, vì lượt chờ bước).
  SELECT EXISTS (SELECT 1 FROM pg_index i JOIN pg_attribute a ON a.attrelid = i.indrelid AND a.attnum = i.indkey[0]
                  WHERE i.indrelid = 'public.auto_campaign_run_events'::regclass AND a.attname = 'run_step_id' AND i.indisvalid)
    INTO v_step_idx;
  -- Số ngày <= 0 là không xoá bảng đó. Sự kiện không bị xoá thì bước / lượt còn sự kiện trỏ tới được giữ mãi, không cần quét bám.
  v_steps_lag := v_events_days > 0 AND v_events_days + 2 > v_steps_days;

  FOR s IN SELECT * FROM (VALUES
    (1, 'events', 'public.auto_campaign_run_events'::regclass, 'id', 'created_at', v_events_days, 5000, 'log_retention.events.max_rows', 100000,
       $g$ AND x.event_type IS DISTINCT FROM 'extract_facebook_group_data' $g$),
    (2, 'steps', 'public.auto_run_steps'::regclass, 'id', 'started_at', v_steps_days, 5000, 'log_retention.steps.max_rows', 300000,
       $g$ AND NOT EXISTS (SELECT 1 FROM public.auto_campaign_run_events e WHERE e.run_step_id = x.id) $g$),
    (3, 'steps_lag', 'public.auto_run_steps'::regclass, 'id', 'started_at', v_events_days + 2, 5000, 'log_retention.steps.max_rows', 300000,
       $g$ AND NOT EXISTS (SELECT 1 FROM public.auto_campaign_run_events e WHERE e.run_step_id = x.id) $g$),
    (4, 'runs', 'public.auto_runs'::regclass, 'id', 'created_at', v_runs_days, 2000, 'log_retention.runs.max_rows', 50000,
       $g$ AND NOT EXISTS (SELECT 1 FROM public.auto_run_steps s WHERE s.run_id = x.id)
           AND NOT EXISTS (SELECT 1 FROM public.auto_campaign_run_events e WHERE e.run_id = x.id) $g$),
    (5, 'runs_lag', 'public.auto_runs'::regclass, 'id', 'created_at', greatest(v_runs_days, v_events_days) + 2, 2000, 'log_retention.runs.max_rows', 50000,
       $g$ AND NOT EXISTS (SELECT 1 FROM public.auto_run_steps s WHERE s.run_id = x.id)
           AND NOT EXISTS (SELECT 1 FROM public.auto_campaign_run_events e WHERE e.run_id = x.id) $g$),
    (6, 'ai_log', 'public.ai_log'::regclass, 'id', 'created_at',
       public.aka_agent_engine_setting('log_retention.ai_log.days', '30')::integer, 1000, 'log_retention.ai_log.max_rows', 30000,
       $g$ AND NOT EXISTS (SELECT 1 FROM retired_customer_intake_live_20260901.aka_customer_intake_review_label r WHERE r.ai_log_id = x.id) $g$),
    (7, 'logs', 'public.auto_campaign_logs'::regclass, 'id', 'created_at',
       public.aka_agent_engine_setting('log_retention.logs.days', '60')::integer, 10000, 'log_retention.logs.max_rows', 1000000, ''),
    (8, 'zalo', 'public.auto_zalo_api_error_logs'::regclass, 'id', 'created_at',
       public.aka_agent_engine_setting('log_retention.zalo.days', '90')::integer, 2000, 'log_retention.zalo.max_rows', 50000, ''),
    (9, 'cron', 'cron.job_run_details'::regclass, 'runid', 'start_time',
       public.aka_agent_engine_setting('log_retention.cron.days', '14')::integer, 10000, 'log_retention.cron.max_rows', 500000, '')
  ) AS t(ord, step, tbl, key, tcol, days, batch, max_key, max_def, guard) ORDER BY ord LOOP
    v_skip := NULL;
    IF s.days <= 0 OR (s.step IN ('steps_lag', 'runs_lag') AND v_events_days <= 0) THEN v_skip := 'disabled'; END IF;
    IF v_skip IS NULL AND s.step IN ('steps', 'steps_lag', 'runs', 'runs_lag') AND NOT v_step_idx THEN v_skip := 'missing_run_step_id_index'; END IF;
    IF v_skip IS NULL AND s.step = 'steps_lag' AND NOT v_steps_lag THEN v_skip := 'lag_not_needed'; END IF;
    IF v_skip IS NULL AND s.step = 'runs_lag' AND s.days <= v_runs_days THEN v_skip := 'lag_not_needed'; END IF;
    IF v_skip IS NOT NULL THEN
      v_result := v_result || jsonb_build_object(s.step, jsonb_build_object('skipped', v_skip));
      CONTINUE;
    END IF;
    INSERT INTO private.aka_agent_log_retention_state (step) VALUES (s.step) ON CONFLICT (step) DO NOTHING;
    SELECT next_id INTO v_from FROM private.aka_agent_log_retention_state WHERE step = s.step;
    v_cutoff := clock_timestamp() - make_interval(days => s.days);
    -- Bước phụ thuộc không được đi trước con trỏ của bước nó chờ (trừ biên dự phòng), nếu không sẽ bỏ qua vĩnh viễn những dòng còn bị giữ.
    IF s.step = 'steps_lag' THEN
      v_cutoff := least(v_cutoff, private.aka_agent_log_retention_cursor_time('events', 'public.auto_campaign_run_events', 'id', 'created_at') - v_margin);
    ELSIF s.step = 'runs' THEN
      v_cutoff := least(v_cutoff, private.aka_agent_log_retention_cursor_time('steps', 'public.auto_run_steps', 'id', 'started_at') - v_margin);
    ELSIF s.step = 'runs_lag' THEN
      v_cutoff := least(v_cutoff,
        private.aka_agent_log_retention_cursor_time(CASE WHEN v_steps_lag THEN 'steps_lag' ELSE 'steps' END, 'public.auto_run_steps', 'id', 'started_at') - v_margin,
        private.aka_agent_log_retention_cursor_time('events', 'public.auto_campaign_run_events', 'id', 'created_at') - v_margin);
    END IF;
    v_cut := private.aka_agent_log_retention_cut(s.tbl, s.key, s.tcol, v_from, v_cutoff);
    v_max := public.aka_agent_engine_setting(s.max_key, s.max_def::text)::bigint;
    v_done := 0; v_scanned := 0;
    WHILE v_from < v_cut LOOP
      IF clock_timestamp() >= v_deadline THEN v_stop := 'budget'; EXIT; END IF;
      IF v_done >= v_max OR v_scanned >= v_max * 4 THEN EXIT; END IF;
      IF NOT p_dry_run AND (SELECT sum(w.size) FROM pg_ls_waldir() w) > v_wal_limit THEN v_stop := 'wal'; EXIT; END IF;
      v_to := least(v_from + s.batch, v_cut);
      v_t0 := clock_timestamp(); v_lsn0 := pg_current_wal_insert_lsn(); v_locks := NULL;
      IF p_dry_run THEN
        EXECUTE format('SELECT count(*) FROM %s x WHERE x.%I >= $1 AND x.%I < $2 %s', s.tbl, s.key, s.key, s.guard) INTO v_n USING v_from, v_to;
      ELSE
        EXECUTE format('DELETE FROM %s x WHERE x.%I >= $1 AND x.%I < $2 %s', s.tbl, s.key, s.key, s.guard) USING v_from, v_to;
        GET DIAGNOSTICS v_n = ROW_COUNT;
        IF v_probe THEN
          SELECT string_agg(DISTINCT l.relation::regclass::text || ':' || l.mode, ', ')
            INTO v_locks FROM pg_locks l WHERE l.pid = pg_backend_pid() AND l.locktype = 'relation' AND l.granted;
        END IF;
        UPDATE private.aka_agent_log_retention_state SET next_id = v_to, updated_at = clock_timestamp() WHERE step = s.step;
      END IF;
      INSERT INTO private.aka_agent_log_retention_batches (call_id, step, from_id, to_id, deleted, ms, wal_bytes, locks)
        VALUES (v_call, s.step, v_from, v_to, v_n, round((extract(epoch FROM clock_timestamp() - v_t0) * 1000)::numeric, 1),
                pg_wal_lsn_diff(pg_current_wal_insert_lsn(), v_lsn0)::bigint, v_locks);
      v_scanned := v_scanned + (v_to - v_from);
      v_done := v_done + v_n;
      v_from := v_to;
      IF NOT p_dry_run THEN
        COMMIT;
        PERFORM pg_sleep(v_pause);
      END IF;
    END LOOP;
    v_result := v_result || jsonb_build_object(s.step, jsonb_build_object('days', s.days, 'cutoff', v_cutoff, 'cut', v_cut, 'next', v_from,
      'deleted', v_done, 'caughtUp', v_from >= v_cut));
    IF NOT p_dry_run THEN
      UPDATE private.aka_agent_log_retention_state SET last_result = v_result -> s.step WHERE step = s.step;
    END IF;
    EXIT WHEN v_stop IS NOT NULL;
  END LOOP;
  v_result := v_result || jsonb_build_object('stop', v_stop, 'callId', v_call, 'dryRun', p_dry_run);
  PERFORM pg_advisory_unlock(v_lock_key);
  RAISE NOTICE 'log_retention: %', v_result;
  -- Bench đọc kết quả qua bảng này (production: cron.job_run_details chỉ ghi "CALL").
  INSERT INTO private.aka_agent_log_retention_batches (call_id, step, locks) VALUES (v_call, '_summary', v_result::text);
  IF NOT p_dry_run THEN COMMIT; END IF;
END $$;
