-- Báo cáo chỉ đọc, dựa vào giờ DB tạo kết quả và mã lần chạy, không lấy tên, UID hay nội dung.
-- Sau khi gỡ, thay NULL::bigint bằng mốc start_ms trong biên nhận. Không suy ra từ updated_at.
BEGIN READ ONLY;
SET LOCAL statement_timeout = '15s';
WITH window_start AS MATERIALIZED (
  SELECT coalesce(NULL::bigint,
    substring(code from 'const fb23StartMs = ([0-9]{13})')::bigint) AS start_ms
  FROM public.auto_blocks WHERE id=2885
), bounds AS MATERIALIZED (
  SELECT to_timestamp(start_ms / 1000.0) AS t0 FROM window_start WHERE start_ms IS NOT NULL
), details AS MATERIALIZED (
  SELECT d.status, d.error_code, d.result_key, nullif(d.data->>'runId','')::bigint AS run_id
  FROM bounds w JOIN public.auto_campaigns c ON c.action_id='facebook_page_to_message'
  CROSS JOIN LATERAL (
    SELECT status, error_code, result_key, data FROM public.auto_campaign_details
    WHERE campaign_id=c.id AND NOT is_delete
      AND created_at>=w.t0 AND created_at<least(w.t0+interval '48 hours',now())
    OFFSET 0
  ) d
), reads AS MATERIALIZED (
  SELECT CASE WHEN d.status='thành công' THEN 'success'
              WHEN d.error_code='err_fb_page_inbox_customer_not_found' THEN 'FB23'
              WHEN d.error_code='err_fb_page_inbox_wrong_conversation' THEN 'FB24'
              ELSE 'other' END AS outcome,
    s.obs, s.obs->'first' AS first_read, o.shot
  FROM details d
  LEFT JOIN LATERAL (
    SELECT signal->>'screenshotId' IS NOT NULL AS shot, nullif(signal->>'runId','')::bigint AS run_id
    FROM public.auto_engine_outcomes WHERE result_key=d.result_key OFFSET 0
  ) o ON true
  LEFT JOIN LATERAL (
    SELECT output->'searchObservation' AS obs FROM public.auto_run_steps
    WHERE run_id=coalesce(d.run_id,o.run_id) AND node_id='send_message' AND block_id=2885
    ORDER BY id DESC LIMIT 1
  ) s ON true
), counts AS (
  SELECT outcome, count(*) AS total,
    count(*) FILTER (WHERE obs->>'version'='771') AS observed,
    count(first_read->>'shadow') AS measured,
    count(*) FILTER (WHERE first_read->>'shadow'='match') AS would_match_first,
    count(*) FILTER (WHERE first_read->>'shadow'='ambiguous') AS ambiguous_first,
    count(*) FILTER (WHERE (first_read->>'nested')::int>0) AS nested_exact,
    count(*) FILTER (WHERE (first_read->>'fields')::int<>1) AS fields_not_one,
    count(*) FILTER (WHERE (first_read->>'roots')::int<>1) AS roots_not_one,
    count(*) FILTER (WHERE (first_read->>'roots')::int=0) AS no_visible_root,
    count(*) FILTER (WHERE (first_read->>'roots')::int>1 AND first_read->>'exact'='1') AS multiple_roots_one_exact,
    count(*) FILTER (WHERE (first_read->>'exact')::int>1) AS multiple_exact,
    max((first_read->>'roots')::int) AS max_visible_roots,
    count(*) FILTER (WHERE first_read->>'shadow'='unreadable') AS unreadable_first,
    count(*) FILTER (WHERE first_read->>'shadow'='loading') AS loading_first,
    count(*) FILTER (WHERE first_read->>'shadow'='empty') AS empty_first,
    count(*) FILTER (WHERE first_read->>'shadow'='generic') AS generic_first,
    count(*) FILTER (WHERE first_read->>'shadow'='different') AS different_first,
    count(*) FILTER (WHERE first_read->>'shadow'='match' AND first_read->>'selectedVisible'='false') AS selection_differs,
    count(*) FILTER (WHERE jsonb_array_length(obs->'late')=3) AS three_late_reads,
    count(*) FILTER (WHERE EXISTS (
      SELECT 1 FROM jsonb_array_elements(obs->'late') AS moment WHERE (moment->>'exact')::int>0
    )) AS exact_later,
    count(*) FILTER (WHERE obs->'late' @> '[{"shadow":"match"}]'::jsonb) AS matched_later,
    count(*) FILTER (WHERE obs->>'captureAvailable'='true') AS has_capture_helper,
    count(*) FILTER (WHERE obs IS NOT NULL AND shot) AS evidence_ids
  FROM reads GROUP BY outcome
)
SELECT (t0 AT TIME ZONE 'Asia/Ho_Chi_Minh') AS start_vn,
  ((t0+interval '48 hours') AT TIME ZONE 'Asia/Ho_Chi_Minh') AS end_vn,
  (now() AT TIME ZONE 'Asia/Ho_Chi_Minh') AS checked_vn, counts.*
FROM bounds LEFT JOIN counts ON true ORDER BY outcome;
ROLLBACK;
