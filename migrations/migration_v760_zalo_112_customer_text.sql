-- V760 (11/12/2026): đổi câu cho khách của hai mã Z112 mà V759 thêm, vì "Zalo báo lỗi khi …" không cho khách biết là lỗi gì.
-- Anh chốt 11/12/2026 qua hộp chọn:
--   * err_engine_zalo_upload_rejected: "Zalo không nhận ảnh, video hoặc tệp, thường do lỗi tạm thời phía Zalo"; bước tiếp theo
--     "Bấm Tiếp tục chiến dịch để chạy lại; nếu vẫn dừng vì lỗi này, thử thay ảnh, video hoặc tệp khác." (phòng ca hiếm do chính tệp).
--     Số đo 09–11/12: 383 chiến dịch bị 112 lúc tải tệp lên, 382 gửi được chính các tệp đó trước hoặc sau đợt lỗi; 112 lúc tải lên chỉ xảy ra
--     theo đợt, cùng lúc trên hàng trăm tài khoản.
--   * err_engine_zalo_send_rejected: "Lỗi tạm thời phía Zalo khi gửi tin" (bước tiếp theo giữ "Bấm Tiếp tục chiến dịch để chạy lại.").
-- Chỉ dữ liệu: auto_error 222 / 223 (customer_title, customer_help) và log_template / campaign_note_template của 24 dòng chính sách.
-- Câu từng lần, câu giao một phần, câu chờ "⏳ …" và câu dừng chiến dịch đều dựng từ các ô này nên đổi theo; không đổi hành vi, không thay hàm.
-- Gỡ: migrations/rollback_v760_zalo_112_customer_text.sql.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '30s';

DO $ledger$
BEGIN
  IF to_regclass('supabase_migrations.schema_migrations') IS NOT NULL THEN
    IF EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE name LIKE 'migration\_v760\_%') THEN
      RAISE EXCEPTION 'V760 đã có trong sổ migration, không chạy lại';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE name = 'migration_v759_zalo_upload_112_retry') THEN
      RAISE EXCEPTION 'V760 cần V759 đã apply trước';
    END IF;
  END IF;
END $ledger$;

DO $pre$
DECLARE n int;
BEGIN
  SELECT count(*) INTO n FROM public.auto_error
   WHERE (id = 222 AND error_code = 'err_engine_zalo_upload_rejected' AND customer_title = 'Zalo báo lỗi khi tải ảnh, video hoặc tệp lên'
          AND customer_help = 'Bấm Tiếp tục chiến dịch để chạy lại.')
      OR (id = 223 AND error_code = 'err_engine_zalo_send_rejected' AND customer_title = 'Zalo báo lỗi khi gửi tin'
          AND customer_help = 'Bấm Tiếp tục chiến dịch để chạy lại.');
  IF n <> 2 THEN RAISE EXCEPTION 'V760 preflight: auto_error 222 / 223 khác bản V759 (% dòng khớp)', n; END IF;
  SELECT count(*) INTO n FROM public.auto_outcome_policies
   WHERE (error_code = 'err_engine_zalo_upload_rejected'
          AND ((id = 651 AND log_template = 'Zalo báo lỗi khi tải ảnh, video hoặc tệp lên' AND campaign_note_template = 'Zalo báo lỗi khi tải ảnh, video hoặc tệp lên')
            OR (id BETWEEN 652 AND 662 AND log_template = 'Zalo báo lỗi khi tải ảnh, video hoặc tệp lên; thử lại lúc {until}' AND campaign_note_template IS NULL)))
      OR (error_code = 'err_engine_zalo_send_rejected'
          AND ((id = 663 AND log_template = 'Zalo báo lỗi khi gửi tin' AND campaign_note_template = 'Zalo báo lỗi khi gửi tin')
            OR (id BETWEEN 664 AND 674 AND log_template = 'Zalo báo lỗi khi gửi tin; thử lại lúc {until}' AND campaign_note_template IS NULL)));
  IF n <> 24 THEN RAISE EXCEPTION 'V760 preflight: chính sách của hai mã khác bản V759 (% / 24 dòng khớp)', n; END IF;
  SELECT count(*) INTO n FROM public.auto_outcome_policies WHERE error_code IN ('err_engine_zalo_upload_rejected', 'err_engine_zalo_send_rejected');
  IF n <> 24 THEN RAISE EXCEPTION 'V760 preflight: hai mã có % dòng chính sách, cần 24', n; END IF;
END $pre$;

CREATE TEMP TABLE v760_before_lint ON COMMIT DROP AS SELECT issue, subject FROM public.aka_agent_engine_policy_lint;

UPDATE public.auto_error
   SET customer_title = 'Zalo không nhận ảnh, video hoặc tệp, thường do lỗi tạm thời phía Zalo',
       customer_help = 'Bấm Tiếp tục chiến dịch để chạy lại; nếu vẫn dừng vì lỗi này, thử thay ảnh, video hoặc tệp khác.',
       updated_at = now()
 WHERE id = 222;
UPDATE public.auto_error
   SET customer_title = 'Lỗi tạm thời phía Zalo khi gửi tin', updated_at = now()
 WHERE id = 223;

UPDATE public.auto_outcome_policies
   SET log_template = replace(log_template, 'Zalo báo lỗi khi tải ảnh, video hoặc tệp lên', 'Zalo không nhận ảnh, video hoặc tệp, thường do lỗi tạm thời phía Zalo'),
       campaign_note_template = replace(campaign_note_template, 'Zalo báo lỗi khi tải ảnh, video hoặc tệp lên', 'Zalo không nhận ảnh, video hoặc tệp, thường do lỗi tạm thời phía Zalo')
 WHERE error_code = 'err_engine_zalo_upload_rejected';
UPDATE public.auto_outcome_policies
   SET log_template = replace(log_template, 'Zalo báo lỗi khi gửi tin', 'Lỗi tạm thời phía Zalo khi gửi tin'),
       campaign_note_template = replace(campaign_note_template, 'Zalo báo lỗi khi gửi tin', 'Lỗi tạm thời phía Zalo khi gửi tin')
 WHERE error_code = 'err_engine_zalo_send_rejected';

DO $post$
DECLARE n int; a text; t text; p jsonb;
BEGIN
  SELECT count(*) INTO n FROM public.auto_outcome_policies
   WHERE (error_code = 'err_engine_zalo_upload_rejected'
          AND ((id = 651 AND log_template = 'Zalo không nhận ảnh, video hoặc tệp, thường do lỗi tạm thời phía Zalo'
                AND campaign_note_template = 'Zalo không nhận ảnh, video hoặc tệp, thường do lỗi tạm thời phía Zalo')
            OR (id BETWEEN 652 AND 662 AND log_template = 'Zalo không nhận ảnh, video hoặc tệp, thường do lỗi tạm thời phía Zalo; thử lại lúc {until}'
                AND campaign_note_template IS NULL)))
      OR (error_code = 'err_engine_zalo_send_rejected'
          AND ((id = 663 AND log_template = 'Lỗi tạm thời phía Zalo khi gửi tin' AND campaign_note_template = 'Lỗi tạm thời phía Zalo khi gửi tin')
            OR (id BETWEEN 664 AND 674 AND log_template = 'Lỗi tạm thời phía Zalo khi gửi tin; thử lại lúc {until}' AND campaign_note_template IS NULL)));
  IF n <> 24 THEN RAISE EXCEPTION 'V760 postflight: % / 24 dòng chính sách đúng câu mới', n; END IF;
  FOREACH a IN ARRAY ARRAY['zalo_message_stranger', 'zalo_message_friend', 'zalo_message_group'] LOOP
    FOREACH t IN ARRAY ARRAY['desktop', 'fly', 'server'] LOOP
      p := public.aka_agent_engine_resolve_policy('err_engine_zalo_upload_rejected', NULL, a, NULL, t, 'after_send');
      IF p->>'log_template' IS DISTINCT FROM 'Zalo không nhận ảnh, video hoặc tệp, thường do lỗi tạm thời phía Zalo; thử lại lúc {until}'
         OR p->>'target_effect' IS DISTINCT FROM 'requeue' OR p->>'lock_minutes' IS DISTINCT FROM '5' OR p->>'streak_threshold' IS DISTINCT FROM '4' THEN
        RAISE EXCEPTION 'V760 postflight: chính sách err_engine_zalo_upload_rejected % × % chưa đúng: %', a, t, p;
      END IF;
      p := public.aka_agent_engine_resolve_policy('err_engine_zalo_send_rejected', NULL, a, NULL, t, 'after_send');
      IF p->>'log_template' IS DISTINCT FROM 'Lỗi tạm thời phía Zalo khi gửi tin; thử lại lúc {until}'
         OR p->>'target_effect' IS DISTINCT FROM 'requeue' OR p->>'lock_minutes' IS DISTINCT FROM '5' OR p->>'streak_threshold' IS DISTINCT FROM '4' THEN
        RAISE EXCEPTION 'V760 postflight: chính sách err_engine_zalo_send_rejected % × % chưa đúng: %', a, t, p;
      END IF;
    END LOOP;
  END LOOP;
  SELECT count(*) INTO n FROM public.aka_agent_engine_policy_lint l
   WHERE NOT EXISTS (SELECT 1 FROM v760_before_lint b WHERE b.issue IS NOT DISTINCT FROM l.issue AND b.subject IS NOT DISTINCT FROM l.subject);
  IF n > 0 THEN RAISE EXCEPTION 'V760 postflight: % dòng lint mới', n; END IF;
END $post$;

COMMIT;
