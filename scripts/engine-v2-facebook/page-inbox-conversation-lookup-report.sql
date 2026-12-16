-- Hộp thư Page: lượt lấy mã cuộc trò chuyện của khách từ đâu, hoặc vì sao không có, theo từng chiến dịch, 2 giờ gần nhất. Chỉ đọc, không lấy tên hay mã.
-- Đừng nới quá vài giờ: 24 giờ có gần 9.000 lượt, đọc từng lượt ở auto_runs / auto_run_steps quá 25 giây.
-- Cột lay_ma_tu đọc biến inputDataConversationLookup của lượt (bản Desktop dựng sau 16/12/2026):
--   account       kho trên máy có bản ghi của chính tài khoản đang chạy
--   machine       tài khoản khác cùng tổ chức đã quét khách này của cùng Page trên máy đó (chiến dịch nhân bản sang tài khoản chưa quét)
--   conflict      các tài khoản khác ra mã khác nhau, không dùng mã nào
--   bad_thread    có khách nhưng mã trống / sai dạng; other_page: khách chỉ có ở Page khác
--   no_customer   kho trên máy không có khách này; empty_store: kho chưa có khách nào (máy chạy không phải máy đã quét)
--   read_error…   không mở được kho, kèm mã lỗi; no_input: thiếu Page hoặc mã khách; (ban app cu): bản app chưa có biến
-- trung_ten là lượt có từ 2 người / 2 dòng đúng tên khách; nhan_dung_nguoi là lượt khối nhận ra đúng người bằng mã.
BEGIN READ ONLY;
SET LOCAL statement_timeout = '25s';
WITH d AS MATERIALIZED (
  SELECT c.id AS campaign_id, d.*
  FROM public.auto_campaigns c
  CROSS JOIN LATERAL (
    SELECT status, error_code, result_key, nullif(data->>'runId','')::bigint AS run_id FROM public.auto_campaign_details
    WHERE campaign_id = c.id AND NOT is_delete AND created_at >= now() - interval '2 hours' OFFSET 0
  ) d
  WHERE c.action_id = 'facebook_page_to_message'
), r AS MATERIALIZED (
  SELECT d.campaign_id, d.status, d.error_code, coalesce(v.lookup, '(ban app cu)') AS lay_ma_tu, s.same
  FROM d
  LEFT JOIN LATERAL (SELECT nullif(signal->>'runId','')::bigint AS run_id FROM public.auto_engine_outcomes WHERE result_key = d.result_key OFFSET 0) o ON true
  LEFT JOIN LATERAL (SELECT variables->>'inputDataConversationLookup' AS lookup FROM public.auto_runs WHERE id = coalesce(d.run_id, o.run_id) OFFSET 0) v ON true
  LEFT JOIN LATERAL (SELECT output->'sameName' AS same FROM public.auto_run_steps
    WHERE run_id = coalesce(d.run_id, o.run_id) AND node_id = 'send_message' AND block_id = 2885 ORDER BY id DESC LIMIT 1) s ON true
)
SELECT coalesce(campaign_id::text, 'TONG') AS chien_dich, lay_ma_tu, count(*) AS luot,
  count(*) FILTER (WHERE status = 'thành công') AS gui_duoc,
  count(*) FILTER (WHERE same IS NOT NULL) AS trung_ten,
  count(*) FILTER (WHERE (SELECT bool_or(v->>'matched' = 'true') FROM jsonb_each(same) AS e(k, v))) AS nhan_dung_nguoi,
  count(*) FILTER (WHERE error_code = 'err_fb_page_inbox_duplicate_name') AS fb61
FROM r GROUP BY GROUPING SETS ((campaign_id, lay_ma_tu), (lay_ma_tu)) ORDER BY r.campaign_id NULLS FIRST, luot DESC;
ROLLBACK;
