-- Theo dõi V797 (ô tìm kiếm hộp thư Page không hiện gì thì tải lại hộp thư; vẫn không hiện thì FB62, khách về hàng đợi) theo từng chiến dịch,
-- dựng từ v795-report.sql, chỉ đọc. Không lấy tên, UID hay nội dung. Mốc chia trước / sau là lúc khối 2885 đổi gần nhất (giờ apply); muốn lấy mốc
-- khác thì thay NULL::timestamptz. FB62 không ghi dòng lịch sử nên đếm ở auto_engine_outcomes. Cột tai_lai_*: số lượt khối đã tải lại hộp thư và
-- kết quả (found = tìm ra sau khi tải lại, answered = Facebook trả lời là không có / người khác → FB23, stuck = vẫn không hiện gì → FB62).
-- Sau apply mà FB62 nhiều ở nhiều chiến dịch, hoặc pt_gui_duoc tụt, thì gỡ.
BEGIN READ ONLY;
SET LOCAL statement_timeout = '25s';
WITH moc AS MATERIALIZED (
  SELECT coalesce(NULL::timestamptz, updated_at) AS t0 FROM public.auto_blocks WHERE id = 2885
), d AS MATERIALIZED (
  SELECT c.id AS campaign_id, d.*, d.created_at >= m.t0 AS sau
  FROM moc m JOIN public.auto_campaigns c ON c.action_id = 'facebook_page_to_message'
  CROSS JOIN LATERAL (
    SELECT status, error_code, created_at, result_key, nullif(data->>'runId','')::bigint AS run_id FROM public.auto_campaign_details
    WHERE campaign_id = c.id AND NOT is_delete AND created_at >= m.t0 - interval '2 hours' AND created_at < m.t0 + interval '24 hours'
    OFFSET 0
  ) d
), o62 AS MATERIALIZED (
  SELECT o.campaign_id, true AS sau, nullif(o.signal->>'runId','')::bigint AS run_id
  FROM moc m JOIN public.auto_engine_outcomes o ON o.created_at >= m.t0 AND o.created_at < m.t0 + interval '24 hours'
  WHERE o.error_code = 'err_fb_page_inbox_search_not_responding'
), r AS MATERIALIZED (
  SELECT d.campaign_id, d.sau, CASE WHEN d.status = 'thành công' THEN 'ok' WHEN d.error_code = 'err_fb_page_inbox_customer_not_found' THEN 'fb23'
      ELSE 'khac' END AS kq, coalesce(d.run_id, o.run_id) AS run_id
  FROM d LEFT JOIN LATERAL (SELECT nullif(signal->>'runId','')::bigint AS run_id FROM public.auto_engine_outcomes WHERE result_key = d.result_key OFFSET 0) o ON true
  UNION ALL
  SELECT campaign_id, sau, 'fb62', run_id FROM o62
), s AS MATERIALIZED (
  SELECT r.*, st.reload
  FROM r LEFT JOIN LATERAL (SELECT output->'searchReload' AS reload FROM public.auto_run_steps
    WHERE run_id = r.run_id AND node_id = 'send_message' AND block_id = 2885 ORDER BY id DESC LIMIT 1) st ON true
)
SELECT coalesce(campaign_id::text, 'TONG') AS chien_dich, CASE WHEN sau THEN 'sau' ELSE 'truoc' END AS luc, count(*) AS luot,
  round(100.0 * count(*) FILTER (WHERE kq = 'ok') / count(*), 1) AS pt_gui_duoc,
  count(*) FILTER (WHERE kq = 'fb23') AS fb23, count(*) FILTER (WHERE kq = 'fb62') AS fb62, count(*) FILTER (WHERE kq = 'khac') AS khac,
  count(*) FILTER (WHERE reload IS NOT NULL) AS tai_lai,
  count(*) FILTER (WHERE reload->>'result' = 'found') AS tai_lai_tim_ra,
  count(*) FILTER (WHERE reload->>'result' = 'answered') AS tai_lai_fb23,
  count(*) FILTER (WHERE reload->>'result' = 'stuck') AS tai_lai_van_ket
FROM s GROUP BY GROUPING SETS ((campaign_id, sau), (sau)) ORDER BY s.campaign_id NULLS FIRST, sau;
ROLLBACK;
