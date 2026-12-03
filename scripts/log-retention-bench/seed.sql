-- Sinh dữ liệu giống production cho bench (CHỈ Postgres cục bộ). Biến psql:
--   :scale      tỉ lệ thu nhỏ so với production (0.05 = 1/20)
--   :days_csv   đường dẫn days.csv đã bỏ dòng chú thích
--   :part       runs_steps_events | ai_log | logs | zalo_cron | parents | finish  (chạy song song từng phần)
-- Số dòng mỗi ngày và cỡ dòng (heap+TOAST) lấy từ days.csv (đo chỉ đọc trên akachat 03/12/2026). Thời gian được dời sao cho
-- "bây giờ" của dữ liệu = now() lúc sinh. Id tăng theo thời gian như production.
\set ON_ERROR_STOP 1
SET client_min_messages = warning;

CREATE TEMP TABLE bench_days (day date PRIMARY KEY, runs_rows bigint, runs_bytes int, steps_rows bigint, steps_bytes int,
  events_rows bigint, events_bytes int, ai_log_rows bigint, ai_log_bytes int, logs_rows bigint, logs_bytes int,
  zalo_rows bigint, zalo_bytes int, cron_rows bigint, cron_bytes int);
COPY bench_days FROM :'days_csv' WITH (FORMAT csv, HEADER true);

-- Mốc "bây giờ" của số đo production và độ dời sang giờ máy.
CREATE TEMP TABLE bench_now AS SELECT now() - timestamptz '2026-12-03 10:07:00+00' AS shift, timestamptz '2026-12-03 10:07:00+00' AS snap;

-- Số dòng đã chia tỉ lệ, làm tròn theo luỹ kế để tổng khớp; first = id cuối của ngày trước.
CREATE TEMP TABLE bd AS
WITH c AS (
  SELECT d.*, (d.day::timestamp AT TIME ZONE 'UTC') + n.shift AS t0,
         least(interval '1 day', n.snap - (d.day::timestamp AT TIME ZONE 'UTC')) AS span,
         round(sum(runs_rows) OVER w * :scale)::bigint AS runs_cum, round(sum(steps_rows) OVER w * :scale)::bigint AS steps_cum,
         round(sum(events_rows) OVER w * :scale)::bigint AS events_cum, round(sum(ai_log_rows) OVER w * :scale)::bigint AS ai_cum,
         round(sum(logs_rows) OVER w * :scale)::bigint AS logs_cum, round(sum(zalo_rows) OVER w * :scale)::bigint AS zalo_cum,
         round(sum(cron_rows) OVER w * :scale)::bigint AS cron_cum
    FROM bench_days d CROSS JOIN bench_now n WINDOW w AS (ORDER BY d.day)
)
SELECT day, t0, span, runs_bytes, steps_bytes, events_bytes, ai_log_bytes, logs_bytes, zalo_bytes, cron_bytes,
  lag(runs_cum, 1, 0::bigint) OVER o AS runs_first, runs_cum - lag(runs_cum, 1, 0::bigint) OVER o AS runs_cnt,
  lag(steps_cum, 1, 0::bigint) OVER o AS steps_first, steps_cum - lag(steps_cum, 1, 0::bigint) OVER o AS steps_cnt,
  lag(events_cum, 1, 0::bigint) OVER o AS events_first, events_cum - lag(events_cum, 1, 0::bigint) OVER o AS events_cnt,
  lag(ai_cum, 1, 0::bigint) OVER o AS ai_first, ai_cum - lag(ai_cum, 1, 0::bigint) OVER o AS ai_cnt,
  lag(logs_cum, 1, 0::bigint) OVER o AS logs_first, logs_cum - lag(logs_cum, 1, 0::bigint) OVER o AS logs_cnt,
  lag(zalo_cum, 1, 0::bigint) OVER o AS zalo_first, zalo_cum - lag(zalo_cum, 1, 0::bigint) OVER o AS zalo_cnt,
  lag(cron_cum, 1, 0::bigint) OVER o AS cron_first, cron_cum - lag(cron_cum, 1, 0::bigint) OVER o AS cron_cnt
FROM c WINDOW o AS (ORDER BY day);

-- Chuỗi hex giả (sha512 nối nhau): khó nén như dữ liệu thật đã nén, để TOAST và WAL không bị đánh giá thấp.
CREATE OR REPLACE FUNCTION pg_temp.txt(seed bigint, n integer) RETURNS text LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT substr(string_agg(encode(sha512((seed::text || ':' || g)::bytea), 'hex'), ''), 1, greatest(n, 1))
    FROM generate_series(1, greatest((n + 127) / 128, 1)) g
$$;

SELECT :'part' = 'parents' AS do_parents, :'part' = 'runs_steps_events' AS do_rse, :'part' = 'ai_log' AS do_ai,
       :'part' = 'logs' AS do_logs, :'part' = 'zalo_cron' AS do_zc, :'part' = 'finish' AS do_finish \gset

\if :do_parents
INSERT INTO public.auto_campaigns (id, staff_id) SELECT g, 1 + g % 700 FROM generate_series(1, 20000) g;
INSERT INTO public.auto_campaign_actions (id) VALUES ('facebook_find_data_search'), ('facebook_find_data_group'), ('facebook_comment_seeding'), ('zalo_message_phone');
INSERT INTO public.auto_campaign_inputs (id) SELECT g FROM generate_series(1, 20000) g;
INSERT INTO public.auto_campaign_input_data (id) SELECT g FROM generate_series(1, 200000) g;
INSERT INTO public.auto_accounts (id) SELECT g FROM generate_series(1, 5000) g;
INSERT INTO public.auto_campaign_details (id) SELECT g FROM generate_series(1, 100000) g;
INSERT INTO public.org_staff (id) SELECT g FROM generate_series(1, 1000) g;
INSERT INTO public.org_organization (id) SELECT g FROM generate_series(1, 500) g;
INSERT INTO public.ai_using (id) SELECT g FROM generate_series(1, 30) g;
INSERT INTO public.ai_model (id) SELECT g FROM generate_series(1, 30) g;
INSERT INTO public.ai_prompt (id) SELECT g FROM generate_series(1, 50) g;
INSERT INTO public.ai_form_configs (id) SELECT g FROM generate_series(1, 30) g;
\endif

\if :do_rse
-- auto_runs: ~42% heap / 58% TOAST như production (variables to, bị đưa ra TOAST).
INSERT INTO public.auto_runs (id, workflow_id, campaign_id, account_id, status, variables, output, error, started_at, completed_at,
  created_at, campaign_input_data_id) OVERRIDING SYSTEM VALUE
SELECT r.id, 300 + r.id % 40, 1 + (r.id * 7919) % 20000, 1 + ((1 + (r.id * 7919) % 20000) * 31) % 5000,
  CASE WHEN r.id % 10 = 0 THEN 'failed' ELSE 'completed' END,
  jsonb_build_object('vars', pg_temp.txt(r.id, greatest(r.b * 58 / 100 - 20, 10))),
  jsonb_build_object('out', pg_temp.txt(-r.id, greatest(r.b * 30 / 100 - 20, 10))),
  CASE WHEN r.id % 10 = 0 THEN 'Block lỗi: ' || md5(r.id::text) END,
  r.ts, r.ts + interval '40 seconds', r.ts, CASE WHEN r.id % 3 = 0 THEN 1 + r.id % 200000 END
FROM (SELECT d.runs_first + g AS id, d.runs_bytes AS b, d.t0 + d.span * ((g - 0.5) / d.runs_cnt) AS ts
        FROM bd d, generate_series(1, d.runs_cnt) g) r;

-- auto_run_steps: ~10 bước / lượt; 8% dòng có output lớn (ra TOAST) để TOAST ~28% như production.
INSERT INTO public.auto_run_steps (id, run_id, node_id, block_id, block_name, status, input, output, error, duration_ms,
  started_at, completed_at) OVERRIDING SYSTEM VALUE
SELECT s.id, s.run_id, 'node_' || s.id % 40, 2800 + s.id % 50,
  (ARRAY['Tìm data group','Mở trang','Đăng bài nhóm','Kiểm tra đăng nhập','Comment bài viết'])[1 + s.id % 5],
  CASE WHEN s.id % 20 = 0 THEN 'error' ELSE 'success' END,
  jsonb_build_object('url', 'https://www.facebook.com/groups/' || (100000000 + s.id % 99991), 'x', pg_temp.txt(s.id, greatest(s.b * 30 / 100 - 60, 10))),
  CASE WHEN s.id % 25 IN (3, 17) THEN jsonb_build_object('html', pg_temp.txt(-s.id, s.b * 35 / 10))
       ELSE jsonb_build_object('ok', true, 'o', pg_temp.txt(-s.id, greatest(s.b * 30 / 100 - 20, 10))) END,
  CASE WHEN s.id % 20 = 0 THEN 'Không tìm thấy phần tử' END, (s.id % 5000)::int, s.ts, s.ts + interval '2 seconds'
FROM (SELECT d.steps_first + g AS id, d.steps_bytes AS b, d.t0 + d.span * ((g - 0.5) / d.steps_cnt) AS ts,
             CASE WHEN d.runs_cnt > 0 THEN d.runs_first + 1 + ((g - 1) * d.runs_cnt) / d.steps_cnt ELSE greatest(d.runs_first, 1) END AS run_id
        FROM bd d, generate_series(1, d.steps_cnt) g) s;

-- auto_campaign_run_events: chỉ lượt Tìm data có sự kiện (~50 sự kiện / lượt, 3 bước / lượt ⇒ ~17–20 sự kiện / bước),
-- loại sự kiện theo tỉ lệ mẫu production; 4% dòng có debug_data lớn (TOAST ~15%).
INSERT INTO public.auto_campaign_run_events (id, campaign_id, campaign_action_id, campaign_input_data_id, account_id, run_id, run_step_id,
  node_id, block_id, block_name, sequence_no, event_type, event_name, target_type, status, is_user_visible, xpath, target_url, message,
  extracted_data, debug_data, created_at) OVERRIDING SYSTEM VALUE
SELECT v.id, 1 + (v.run_id * 7919) % 20000,
  CASE WHEN v.et = 'extract_facebook_group_data' THEN 'facebook_find_data_search' ELSE 'facebook_find_data_group' END,
  CASE WHEN v.id % 2 = 0 THEN 1 + v.id % 200000 END, 1 + ((1 + (v.run_id * 7919) % 20000) * 31) % 5000,
  v.run_id, v.step_id, 'node_' || v.step_id % 40, 2723, 'fb_collect', (v.e % 1000)::int, v.et, v.et, 'post', 'success',
  v.et IN ('extract_post_data','collect_comments','extract_facebook_group_data','extract_member_data','extract_comment_data','find_data_source_summary'),
  '//div[@role="article"][' || v.e % 50 || ']//a', 'https://www.facebook.com/groups/' || (100000000 + v.id % 99991) || '/posts/' || v.id,
  'Đã lấy dữ liệu bài ' || v.e,
  jsonb_build_object('data', pg_temp.txt(v.id, greatest(v.b * 45 / 100, 10))),
  CASE WHEN v.id % 25 = 7 THEN jsonb_build_object('rawText', pg_temp.txt(-v.id, v.b * 375 / 100))
       ELSE jsonb_build_object('rawText', pg_temp.txt(-v.id, greatest(v.b * 15 / 100, 10))) END,
  v.ts
FROM (
  SELECT d.events_first + e AS id, e, d.events_bytes AS b, d.t0 + d.span * ((e - 0.5) / d.events_cnt) AS ts,
         d.steps_first + q.g_rel AS step_id, d.runs_first + 1 + ((q.g_rel - 1) * d.runs_cnt) / d.steps_cnt AS run_id,
         CASE WHEN h < 324 THEN 'extract_post_data' WHEN h < 609 THEN 'collect_comments' WHEN h < 895 THEN 'open_comments'
              WHEN h < 924 THEN 'extract_facebook_group_data' WHEN h < 945 THEN 'extract_member_data' WHEN h < 954 THEN 'extract_comment_data'
              WHEN h < 960 THEN 'find_data_source_summary' WHEN h < 968 THEN 'zalo_ai_rewrite' WHEN h < 974 THEN 'sort_posts'
              ELSE 'scroll_feed' END AS et
    FROM bd d, generate_series(1, d.events_cnt) e,
         LATERAL (SELECT least(d.runs_cnt, greatest(1, ceil(d.events_cnt / 50.0)))::bigint AS n) nn,
         LATERAL (SELECT least(d.steps_cnt, 1 + (((((e - 1) * nn.n) / d.events_cnt) * d.runs_cnt / nn.n) * d.steps_cnt) / d.runs_cnt
                               + (e - 1) % 3) AS g_rel) q,
         LATERAL (SELECT ((e * 2654435761) % 1000)::int AS h) hh
   WHERE d.steps_cnt > 0 AND d.runs_cnt > 0) v;
\endif

\if :do_ai
-- ai_log: ~29% heap / 71% TOAST (prompt lớn ra TOAST); vài dòng thuộc namespace có trigger chặn.
INSERT INTO public.ai_log (id, using_id, model_id, prompt_id, organization_id, campaign_id, account_id, node_id, block_name, using_code,
  provider, model, endpoint, status, http_status, rendered_system_prompt, rendered_user_prompt, sanitized_request, sanitized_response,
  response_text, token_input, token_output, duration_ms, created_at, form_config_id) OVERRIDING SYSTEM VALUE
SELECT a.id, 1 + a.id % 30, 1 + a.id % 30, 1 + a.id % 50, 1 + a.id % 500, 1 + a.id % 20000, 1 + a.id % 5000,
  CASE WHEN a.id % 97 = 0 THEN 'birthday-offer:' || a.id WHEN a.id % 89 = 0 THEN 'zalo-referral:' || a.id ELSE 'node_' || a.id % 40 END,
  CASE WHEN a.id % 89 = 0 THEN 'zalo-chat-referral-precreate-v1' ELSE 'ai_block' END,
  CASE WHEN a.id % 97 = 0 THEN 'birthday_offer_analyze_v1' WHEN a.id % 89 = 0 THEN 'zalo_chat_referral_verify_v1'
       ELSE (ARRAY['fb_prepare_seeding_iterations_ai_filter','campaign_content_rewrite','zalo_campaign_rewrite','form_ai_fill'])[1 + a.id % 4] END,
  'openai', 'gpt-5-nano', '/v1/responses', 'success', 200,
  pg_temp.txt(a.id, greatest(a.b * 45 / 100, 10)), pg_temp.txt(-a.id, greatest(a.b * 25 / 100, 10)),
  jsonb_build_object('r', pg_temp.txt(a.id * 3, greatest(a.b * 6 / 100, 10))), jsonb_build_object('s', pg_temp.txt(a.id * 5, greatest(a.b * 6 / 100, 10))),
  pg_temp.txt(a.id * 7, greatest(a.b * 12 / 100, 10)), 1500, 300, 2500, a.ts, CASE WHEN a.id % 50 = 0 THEN 1 + a.id % 30 END
FROM (SELECT d.ai_first + g AS id, d.ai_log_bytes AS b, d.t0 + d.span * ((g - 0.5) / d.ai_cnt) AS ts
        FROM bd d, generate_series(1, d.ai_cnt) g) a;
-- Bảng intake đã nghỉ: id ai_log tương ứng 90.361–92.126 của production (chia tỉ lệ).
INSERT INTO retired_customer_intake_live_20260901.aka_customer_intake_review_label (ai_log_id, label)
SELECT x.lo + g % (x.hi - x.lo + 1), 'review' FROM generate_series(1, 200) g,
  LATERAL (SELECT greatest(1, round(90361 * :scale))::bigint AS lo, greatest(1, round(92007 * :scale))::bigint AS hi) x;
INSERT INTO retired_customer_intake_live_20260901.aka_customer_intake_action (ai_log_id, payload)
SELECT CASE WHEN g <= 671 THEN x.lo + g % (x.hi - x.lo + 1) END, pg_temp.txt(g, 600) FROM generate_series(1, 2210) g,
  LATERAL (SELECT greatest(1, round(90361 * :scale))::bigint AS lo, greatest(1, round(92126 * :scale))::bigint AS hi) x;
\endif

\if :do_logs
INSERT INTO public.auto_campaign_logs (id, campaign_id, log, created_at) OVERRIDING SYSTEM VALUE
SELECT l.id, 1 + (l.id * 104729) % 20000,
  to_char(l.ts AT TIME ZONE 'Asia/Ho_Chi_Minh', 'HH24:MI:SS DD/MM/YYYY') || ' - TK ' || l.id % 700 || ' - CD ' || l.id % 20000 || ' - Xử lý - '
    || pg_temp.txt(l.id, greatest(l.b - 70, 10)), l.ts
FROM (SELECT d.logs_first + g AS id, d.logs_bytes AS b, d.t0 + d.span * ((g - 0.5) / d.logs_cnt) AS ts
        FROM bd d, generate_series(1, d.logs_cnt) g) l;
\endif

\if :do_zc
INSERT INTO public.auto_zalo_api_error_logs (id, staff_id, organization_id, account_id, campaign_id, campaign_input_data_id, campaign_detail_id,
  action_code, action_name, api_name, zalo_error_code, zalo_error_message, normalized_error_code, detail_status, request_payload,
  target_payload, raw_error, created_at) OVERRIDING SYSTEM VALUE
SELECT z.id, 1 + z.id % 1000, 1 + z.id % 500, 1 + z.id % 5000, 1 + z.id % 20000, 1 + z.id % 200000, 1 + z.id % 100000,
  'zalo_message_phone', 'Nhắn tin theo SĐT', 'sendMessage', (ARRAY['112','114','126','127','-1'])[1 + z.id % 5], 'Không thể nhận tin nhắn từ bạn.',
  'err_zalo_api_business_failed', CASE WHEN z.id % 2 = 0 THEN 'thất bại' END,
  jsonb_build_object('p', pg_temp.txt(z.id, greatest(z.b * 38 / 100, 10))), jsonb_build_object('t', pg_temp.txt(-z.id, greatest(z.b * 14 / 100, 10))),
  jsonb_build_object('e', pg_temp.txt(z.id * 3, greatest(z.b * 33 / 100, 10))), z.ts
FROM (SELECT d.zalo_first + g AS id, d.zalo_bytes AS b, d.t0 + d.span * ((g - 0.5) / d.zalo_cnt) AS ts
        FROM bd d, generate_series(1, d.zalo_cnt) g) z;
INSERT INTO cron.job_run_details (jobid, runid, job_pid, database, username, command, status, return_message, start_time, end_time)
  OVERRIDING SYSTEM VALUE
SELECT 1 + c.id % 45, c.id, 1000 + c.id % 30000, 'postgres', 'postgres', 'SELECT public.job_' || c.id % 45 || '(); -- ' || pg_temp.txt(c.id, greatest(c.b - 120, 10)),
  'succeeded', '1 row', c.ts, c.ts + interval '50 milliseconds'
FROM (SELECT d.cron_first + g AS id, d.cron_bytes AS b, d.t0 + d.span * ((g - 0.5) / d.cron_cnt) AS ts
        FROM bd d, generate_series(1, d.cron_cnt) g) c;
\endif

\if :do_finish
SELECT setval(pg_get_serial_sequence('public.auto_runs', 'id'), coalesce(max(id), 1)) FROM public.auto_runs;
SELECT setval(pg_get_serial_sequence('public.auto_run_steps', 'id'), coalesce(max(id), 1)) FROM public.auto_run_steps;
SELECT setval(pg_get_serial_sequence('public.auto_campaign_run_events', 'id'), coalesce(max(id), 1)) FROM public.auto_campaign_run_events;
SELECT setval(pg_get_serial_sequence('public.ai_log', 'id'), coalesce(max(id), 1)) FROM public.ai_log;
SELECT setval(pg_get_serial_sequence('public.auto_campaign_logs', 'id'), coalesce(max(id), 1)) FROM public.auto_campaign_logs;
SELECT setval(pg_get_serial_sequence('public.auto_zalo_api_error_logs', 'id'), coalesce(max(id), 1)) FROM public.auto_zalo_api_error_logs;
SELECT setval(pg_get_serial_sequence('cron.job_run_details', 'runid'), coalesce(max(runid), 1)) FROM cron.job_run_details;
\endif
