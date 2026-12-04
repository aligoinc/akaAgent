-- Lấy mẫu chờ khoá / chờ IO của các phiên khác mỗi 200 ms (CHỈ Postgres cục bộ).
CREATE TABLE IF NOT EXISTS public.bench_lock_samples (at timestamptz, lock_waiting int, io_waiting int, lock_queries text);
CREATE OR REPLACE PROCEDURE public.bench_sample_locks(p_seconds integer) LANGUAGE plpgsql AS $$
DECLARE v_end timestamptz := clock_timestamp() + make_interval(secs => p_seconds);
BEGIN
  WHILE clock_timestamp() < v_end LOOP
    INSERT INTO public.bench_lock_samples
    SELECT clock_timestamp(), count(*) FILTER (WHERE wait_event_type = 'Lock'), count(*) FILTER (WHERE wait_event_type = 'IO'),
           string_agg(DISTINCT left(regexp_replace(query, '\s+', ' ', 'g'), 90), ' | ') FILTER (WHERE wait_event_type = 'Lock')
      FROM pg_stat_activity WHERE pid <> pg_backend_pid() AND datname = current_database() AND state = 'active';
    COMMIT;
    PERFORM pg_sleep(0.2);
  END LOOP;
END $$;
