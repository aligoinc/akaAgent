-- Theo dõi V773 (chọn dòng hội thoại theo tên) theo từng chiến dịch, dựng từ v772-report.sql, chỉ đọc. Không lấy tên, UID hay nội dung.
-- Mốc chia trước / sau là lúc khối 2885 đổi gần nhất (giờ apply). Muốn lấy mốc khác thì thay NULL::timestamptz.
-- "sau" xấu hơn "truoc" ở nhiều chiến dịch trong 5–10 phút đầu thì gỡ ngay: FB23 / FB24 đóng khách mà không dừng chiến dịch nào.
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
), r AS MATERIALIZED (
  SELECT d.campaign_id, d.sau, CASE WHEN d.status = 'thành công' THEN 'ok' WHEN d.error_code = 'err_fb_page_inbox_customer_not_found' THEN 'fb23'
      WHEN d.error_code = 'err_fb_page_inbox_wrong_conversation' THEN 'fb24' ELSE 'khac' END AS kq,
    s.reopen, s.retry, s.pick, o.shot
  FROM d
  LEFT JOIN LATERAL (SELECT signal->>'screenshotId' IS NOT NULL AS shot, nullif(signal->>'runId','')::bigint AS run_id
    FROM public.auto_engine_outcomes WHERE result_key = d.result_key OFFSET 0) o ON true
  LEFT JOIN LATERAL (SELECT output->'headerCheck'->'reopen' AS reopen, output->'searchRetry' AS retry, output->'rowPick' AS pick FROM public.auto_run_steps
    WHERE run_id = coalesce(d.run_id, o.run_id) AND node_id = 'send_message' AND block_id = 2885 ORDER BY id DESC LIMIT 1) s ON true
)
SELECT coalesce(campaign_id::text, 'TONG') AS chien_dich, CASE WHEN sau THEN 'sau' ELSE 'truoc' END AS luc, count(*) AS luot,
  round(100.0 * count(*) FILTER (WHERE kq = 'ok') / count(*), 1) AS pt_gui_duoc,
  count(*) FILTER (WHERE kq = 'fb23') AS fb23, count(*) FILTER (WHERE kq = 'fb24') AS fb24, count(*) FILTER (WHERE kq = 'khac') AS khac,
  count(*) FILTER (WHERE reopen->>'result' IN ('saved','failed','navigate_failed')) AS mo_lai,
  count(*) FILTER (WHERE reopen->>'result' = 'saved') AS mo_lai_cuu_duoc,
  count(*) FILTER (WHERE reopen->>'result' = 'saved' AND kq = 'ok') AS mo_lai_da_gui,
  count(*) FILTER (WHERE reopen->>'result' = 'skipped') AS khong_chac_nen_khong_mo,
  round(avg((reopen->>'ms')::numeric) FILTER (WHERE reopen->>'result' = 'saved') / 1000, 1) AS giay_de_cuu,
  count(*) FILTER (WHERE retry IS NOT NULL) AS go_lai, count(*) FILTER (WHERE (retry->>'found')::boolean) AS go_lai_ra,
  count(*) FILTER (WHERE (retry->>'found')::boolean AND kq = 'ok') AS go_lai_da_gui,
  count(*) FILTER (WHERE shot AND kq IN ('fb23','fb24')) AS co_anh,
  count(*) FILTER (WHERE pick IS NOT NULL) AS chon_dong, count(*) FILTER (WHERE (pick->>'clicks')::int = 0) AS khong_bam_dong,
  count(*) FILTER (WHERE (pick->>'clicks')::int = 2) AS bam_lai, count(*) FILTER (WHERE (pick->>'clicks')::int = 2 AND kq = 'ok') AS bam_lai_da_gui,
  count(*) FILTER (WHERE (pick->>'single')::boolean) AS bam_dong_duy_nhat, count(*) FILTER (WHERE (pick->>'matches')::int > 1) AS trung_ten,
  count(*) FILTER (WHERE (pick->>'waitMs')::int > 3500) AS cho_loc, round(avg((pick->>'waitMs')::numeric) / 1000, 1) AS giay_cho_dong,
  count(*) FILTER (WHERE kq = 'fb24' AND pick IS NOT NULL) AS fb24_co_chon_dong
FROM r GROUP BY GROUPING SETS ((campaign_id, sau), (sau)) ORDER BY r.campaign_id NULLS FIRST, sau;
ROLLBACK;
