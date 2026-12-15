-- Theo dõi V796 (hộp thư Page: nhiều người trùng nguyên tên với khách) theo từng chiến dịch, dựng từ v795-report.sql, chỉ đọc. Không lấy tên, UID
-- hay nội dung. Mốc chia trước / sau là lúc khối 2885 đổi gần nhất (giờ apply). Muốn lấy mốc khác thì thay NULL::timestamptz.
-- "sau" xấu hơn "truoc" ở nhiều chiến dịch trong 5–10 phút đầu thì gỡ ngay: FB23 / FB24 / FB61 đóng khách mà không dừng chiến dịch nào.
-- Cột trùng tên (đọc output->'sameName' của bước gửi, chỉ có sau V796):
--   trung_ten            lượt có từ 2 người / 2 dòng đúng tên khách (ở kết quả tìm kiếm, tên rút gọn, hoặc danh sách cuộc trò chuyện)
--   chua_co_so           trong đó lượt không có số của mã cuộc trò chuyện (bản app chưa có biến, hoặc máy chạy không phải máy đã quét): chạy như V795
--   nhan_dung_nguoi      khối tìm ra người có bản ghi chứa số của khách và bấm đúng người đó
--   khong_doc_ma_nguoi   không đọc được mã người từ trang (Facebook đổi cách gắn dữ liệu): chạy như V795
--   khong_ai_khop        đọc được mà không ai khớp, hoặc không tải được mã trang: chạy như V795
--   khac_nguoi_khong_gui đã biết người mà khung chat mở ra người trùng tên khác: không gửi (FB24)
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
      WHEN d.error_code = 'err_fb_page_inbox_wrong_conversation' THEN 'fb24' WHEN d.error_code = 'err_fb_page_inbox_duplicate_name' THEN 'fb61'
      ELSE 'khac' END AS kq, s.same, s.other_person
  FROM d
  LEFT JOIN LATERAL (SELECT nullif(signal->>'runId','')::bigint AS run_id FROM public.auto_engine_outcomes WHERE result_key = d.result_key OFFSET 0) o ON true
  LEFT JOIN LATERAL (SELECT output->'sameName' AS same, output->'headerCheck'->>'otherPerson' = 'true' AS other_person FROM public.auto_run_steps
    WHERE run_id = coalesce(d.run_id, o.run_id) AND node_id = 'send_message' AND block_id = 2885 ORDER BY id DESC LIMIT 1) s ON true
), f AS (
  SELECT r.*, same IS NOT NULL AS has_same,
    coalesce((SELECT bool_or(v->>'skip' = 'no_thread') FROM jsonb_each(same) AS e(k, v)), false) AS no_thread,
    coalesce((SELECT bool_or(v->>'matched' = 'true') FROM jsonb_each(same) AS e(k, v)), false) AS matched,
    coalesce((SELECT bool_or(v->>'skip' = 'uid') FROM jsonb_each(same) AS e(k, v)), false) AS no_uid
  FROM r
)
SELECT coalesce(campaign_id::text, 'TONG') AS chien_dich, CASE WHEN sau THEN 'sau' ELSE 'truoc' END AS luc, count(*) AS luot,
  round(100.0 * count(*) FILTER (WHERE kq = 'ok') / count(*), 1) AS pt_gui_duoc,
  count(*) FILTER (WHERE kq = 'fb23') AS fb23, count(*) FILTER (WHERE kq = 'fb24') AS fb24, count(*) FILTER (WHERE kq = 'fb61') AS fb61,
  count(*) FILTER (WHERE kq = 'khac') AS khac,
  count(*) FILTER (WHERE has_same) AS trung_ten,
  count(*) FILTER (WHERE no_thread) AS chua_co_so,
  count(*) FILTER (WHERE matched) AS nhan_dung_nguoi,
  count(*) FILTER (WHERE matched AND kq = 'ok') AS nhan_dung_nguoi_da_gui,
  count(*) FILTER (WHERE no_uid AND NOT matched) AS khong_doc_ma_nguoi,
  count(*) FILTER (WHERE has_same AND NOT no_thread AND NOT matched AND NOT no_uid) AS khong_ai_khop,
  count(*) FILTER (WHERE other_person) AS khac_nguoi_khong_gui
FROM f GROUP BY GROUPING SETS ((campaign_id, sau), (sau)) ORDER BY f.campaign_id NULLS FIRST, sau;
ROLLBACK;
