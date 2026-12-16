-- V803. Câu cho khách của TikTok - Nhắn tin theo kiểu câu Zalo / Facebook (anh chốt 16/12/2026). Chỉ dữ liệu, không DDL:
-- PostgREST không nạp lại schema, apply giữa giờ được. Sinh bằng: node scripts/build-v803-sql.cjs. Gỡ: rollback_v803_tiktok_message_texts.sql
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '30s';
DO $v803$
DECLARE n integer;
BEGIN
  IF NOT EXISTS (SELECT FROM public.auto_error WHERE error_code = 'err_tiktok_message_duplicate') THEN
    RAISE EXCEPTION 'V803 cần V800 p3';
  END IF;
  IF to_regclass('supabase_migrations.schema_migrations') IS NOT NULL
     AND EXISTS (SELECT FROM supabase_migrations.schema_migrations WHERE name LIKE 'migration_v803_%') THEN
    RAISE EXCEPTION 'V803 đã có trong sổ migration, không chạy lại';
  END IF;

  UPDATE public.auto_error SET error_name = 'Người nhận không nhận tin nhắn từ tài khoản này', noti_running_process = 'Người nhận không nhận tin nhắn từ tài khoản này', noti_campaign = 'Người nhận không nhận tin nhắn từ tài khoản này', customer_title = 'Người nhận không nhận tin nhắn từ tài khoản này'
   WHERE error_code = 'err_tiktok_message_not_allowed' AND customer_title = 'Người này không nhận tin nhắn từ tài khoản của bạn' AND error_name = 'Người này không nhận tin nhắn từ tài khoản của bạn';
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n <> 1 THEN RAISE EXCEPTION 'V803: auto_error % không còn đúng câu cũ (% dòng)', 'err_tiktok_message_not_allowed', n; END IF;
  UPDATE public.auto_outcome_policies SET log_template = 'Người nhận không nhận tin nhắn từ tài khoản này', campaign_note_template = 'Người nhận không nhận tin nhắn từ tài khoản này (TT15).', updated_at = now()
   WHERE error_code = 'err_tiktok_message_not_allowed' AND log_template = 'Người này không nhận tin nhắn từ tài khoản của bạn'
     AND campaign_note_template IS NOT DISTINCT FROM 'Người này không nhận tin nhắn từ tài khoản của bạn (TT15).';
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n < 1 THEN RAISE EXCEPTION 'V803: chính sách % không còn đúng câu cũ', 'err_tiktok_message_not_allowed'; END IF;
  IF EXISTS (SELECT FROM public.auto_outcome_policies WHERE error_code = 'err_tiktok_message_not_allowed' AND log_template = 'Người này không nhận tin nhắn từ tài khoản của bạn') THEN
    RAISE EXCEPTION 'V803: còn chính sách % mang câu cũ', 'err_tiktok_message_not_allowed';
  END IF;

  UPDATE public.auto_error SET error_name = 'Tài khoản TikTok của người nhận đã bị đình chỉ', noti_running_process = 'Tài khoản TikTok của người nhận đã bị đình chỉ', noti_campaign = 'Tài khoản TikTok của người nhận đã bị đình chỉ', customer_title = 'Tài khoản TikTok của người nhận đã bị đình chỉ'
   WHERE error_code = 'err_tiktok_message_recipient_suspended' AND customer_title = 'Tài khoản người nhận đã bị đình chỉ' AND error_name = 'Tài khoản người nhận đã bị đình chỉ';
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n <> 1 THEN RAISE EXCEPTION 'V803: auto_error % không còn đúng câu cũ (% dòng)', 'err_tiktok_message_recipient_suspended', n; END IF;
  UPDATE public.auto_outcome_policies SET log_template = 'Tài khoản TikTok của người nhận đã bị đình chỉ', campaign_note_template = 'Tài khoản TikTok của người nhận đã bị đình chỉ (TT16).', updated_at = now()
   WHERE error_code = 'err_tiktok_message_recipient_suspended' AND log_template = 'Tài khoản người nhận đã bị đình chỉ'
     AND campaign_note_template IS NOT DISTINCT FROM 'Tài khoản người nhận đã bị đình chỉ (TT16).';
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n < 1 THEN RAISE EXCEPTION 'V803: chính sách % không còn đúng câu cũ', 'err_tiktok_message_recipient_suspended'; END IF;
  IF EXISTS (SELECT FROM public.auto_outcome_policies WHERE error_code = 'err_tiktok_message_recipient_suspended' AND log_template = 'Tài khoản người nhận đã bị đình chỉ') THEN
    RAISE EXCEPTION 'V803: còn chính sách % mang câu cũ', 'err_tiktok_message_recipient_suspended';
  END IF;

  UPDATE public.auto_error SET error_name = 'TikTok từ chối tin nhắn này', noti_running_process = 'TikTok từ chối tin nhắn này', noti_campaign = 'TikTok từ chối tin nhắn này', customer_title = 'TikTok từ chối tin nhắn này'
   WHERE error_code = 'err_tiktok_message_blocked' AND customer_title = 'TikTok chặn tin nhắn này vì nội dung' AND error_name = 'TikTok chặn tin nhắn này vì nội dung';
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n <> 1 THEN RAISE EXCEPTION 'V803: auto_error % không còn đúng câu cũ (% dòng)', 'err_tiktok_message_blocked', n; END IF;
  UPDATE public.auto_outcome_policies SET log_template = 'TikTok từ chối tin nhắn này', campaign_note_template = 'TikTok từ chối tin nhắn này (TT17).', updated_at = now()
   WHERE error_code = 'err_tiktok_message_blocked' AND log_template = 'TikTok chặn tin nhắn này vì nội dung'
     AND campaign_note_template IS NOT DISTINCT FROM 'TikTok chặn tin nhắn này vì nội dung (TT17).';
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n < 1 THEN RAISE EXCEPTION 'V803: chính sách % không còn đúng câu cũ', 'err_tiktok_message_blocked'; END IF;
  IF EXISTS (SELECT FROM public.auto_outcome_policies WHERE error_code = 'err_tiktok_message_blocked' AND log_template = 'TikTok chặn tin nhắn này vì nội dung') THEN
    RAISE EXCEPTION 'V803: còn chính sách % mang câu cũ', 'err_tiktok_message_blocked';
  END IF;

  UPDATE public.auto_error SET error_name = 'Không xác nhận được tin đã tới; không gửi lại để tránh trùng', noti_running_process = 'Không xác nhận được tin đã tới; không gửi lại để tránh trùng', noti_campaign = 'Không xác nhận được tin đã tới; không gửi lại để tránh trùng', customer_title = 'Không xác nhận được tin đã tới; không gửi lại để tránh trùng'
   WHERE error_code = 'err_tiktok_message_unknown' AND customer_title = 'Chưa xác nhận được tin đã gửi' AND error_name = 'Chưa xác nhận được tin đã gửi';
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n <> 1 THEN RAISE EXCEPTION 'V803: auto_error % không còn đúng câu cũ (% dòng)', 'err_tiktok_message_unknown', n; END IF;
  UPDATE public.auto_outcome_policies SET log_template = 'Không xác nhận được tin đã tới; không gửi lại để tránh trùng', campaign_note_template = 'Không xác nhận được tin đã tới; không gửi lại để tránh trùng (TT18).', updated_at = now()
   WHERE error_code = 'err_tiktok_message_unknown' AND log_template = 'Chưa xác nhận được tin đã gửi'
     AND campaign_note_template IS NOT DISTINCT FROM 'Chưa xác nhận được tin đã gửi (TT18).';
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n < 1 THEN RAISE EXCEPTION 'V803: chính sách % không còn đúng câu cũ', 'err_tiktok_message_unknown'; END IF;
  IF EXISTS (SELECT FROM public.auto_outcome_policies WHERE error_code = 'err_tiktok_message_unknown' AND log_template = 'Chưa xác nhận được tin đã gửi') THEN
    RAISE EXCEPTION 'V803: còn chính sách % mang câu cũ', 'err_tiktok_message_unknown';
  END IF;

  UPDATE public.auto_error SET error_name = 'Không mở được khung tin nhắn với người này nên chưa gửi', noti_running_process = 'Không mở được khung tin nhắn với người này nên chưa gửi', noti_campaign = 'Không mở được khung tin nhắn với người này nên chưa gửi', customer_title = 'Không mở được khung tin nhắn với người này nên chưa gửi'
   WHERE error_code = 'err_tiktok_message_box_not_found' AND customer_title = 'Không mở được khung tin nhắn với người này' AND error_name = 'Không mở được khung tin nhắn với người này';
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n <> 1 THEN RAISE EXCEPTION 'V803: auto_error % không còn đúng câu cũ (% dòng)', 'err_tiktok_message_box_not_found', n; END IF;
  UPDATE public.auto_outcome_policies SET log_template = 'Không mở được khung tin nhắn với người này nên chưa gửi', campaign_note_template = 'Không mở được khung tin nhắn với người này nên chưa gửi (TT19).', updated_at = now()
   WHERE error_code = 'err_tiktok_message_box_not_found' AND log_template = 'Không mở được khung tin nhắn với người này'
     AND campaign_note_template IS NOT DISTINCT FROM 'Không mở được khung tin nhắn với người này (TT19).';
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n < 1 THEN RAISE EXCEPTION 'V803: chính sách % không còn đúng câu cũ', 'err_tiktok_message_box_not_found'; END IF;
  IF EXISTS (SELECT FROM public.auto_outcome_policies WHERE error_code = 'err_tiktok_message_box_not_found' AND log_template = 'Không mở được khung tin nhắn với người này') THEN
    RAISE EXCEPTION 'V803: còn chính sách % mang câu cũ', 'err_tiktok_message_box_not_found';
  END IF;

  UPDATE public.auto_error SET error_name = 'TikTok đang hạn chế nhắn tin của tài khoản', noti_running_process = 'TikTok đang hạn chế nhắn tin của tài khoản', noti_campaign = 'TikTok đang hạn chế nhắn tin của tài khoản', customer_title = 'TikTok đang hạn chế nhắn tin của tài khoản'
   WHERE error_code = 'err_tiktok_message_rate_limited' AND customer_title = 'TikTok đang giới hạn gửi tin nhắn của tài khoản' AND error_name = 'TikTok đang giới hạn gửi tin nhắn của tài khoản';
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n <> 1 THEN RAISE EXCEPTION 'V803: auto_error % không còn đúng câu cũ (% dòng)', 'err_tiktok_message_rate_limited', n; END IF;
  UPDATE public.auto_outcome_policies SET log_template = 'TikTok đang hạn chế nhắn tin của tài khoản', campaign_note_template = 'TikTok đang hạn chế nhắn tin của tài khoản (TT20).', updated_at = now()
   WHERE error_code = 'err_tiktok_message_rate_limited' AND log_template = 'TikTok đang giới hạn gửi tin nhắn của tài khoản'
     AND campaign_note_template IS NOT DISTINCT FROM 'TikTok đang giới hạn gửi tin nhắn của tài khoản (TT20).';
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n < 1 THEN RAISE EXCEPTION 'V803: chính sách % không còn đúng câu cũ', 'err_tiktok_message_rate_limited'; END IF;
  IF EXISTS (SELECT FROM public.auto_outcome_policies WHERE error_code = 'err_tiktok_message_rate_limited' AND log_template = 'TikTok đang giới hạn gửi tin nhắn của tài khoản') THEN
    RAISE EXCEPTION 'V803: còn chính sách % mang câu cũ', 'err_tiktok_message_rate_limited';
  END IF;

  UPDATE public.auto_error SET error_name = 'Không gửi cho chính tài khoản đang gửi', noti_running_process = 'Không gửi cho chính tài khoản đang gửi', noti_campaign = 'Không gửi cho chính tài khoản đang gửi', customer_title = 'Không gửi cho chính tài khoản đang gửi'
   WHERE error_code = 'err_tiktok_message_self' AND customer_title = 'Đây là chính tài khoản đang gửi.' AND error_name = 'Đây là chính tài khoản đang gửi.';
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n <> 1 THEN RAISE EXCEPTION 'V803: auto_error % không còn đúng câu cũ (% dòng)', 'err_tiktok_message_self', n; END IF;
  UPDATE public.auto_outcome_policies SET log_template = 'Không gửi cho chính tài khoản đang gửi', campaign_note_template = NULL, updated_at = now()
   WHERE error_code = 'err_tiktok_message_self' AND log_template = 'Đây là chính tài khoản đang gửi.'
     AND campaign_note_template IS NOT DISTINCT FROM NULL;
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n < 1 THEN RAISE EXCEPTION 'V803: chính sách % không còn đúng câu cũ', 'err_tiktok_message_self'; END IF;
  IF EXISTS (SELECT FROM public.auto_outcome_policies WHERE error_code = 'err_tiktok_message_self' AND log_template = 'Đây là chính tài khoản đang gửi.') THEN
    RAISE EXCEPTION 'V803: còn chính sách % mang câu cũ', 'err_tiktok_message_self';
  END IF;

  UPDATE public.auto_error SET error_name = 'Bỏ qua vì đã nhắn người này trong chiến dịch', noti_running_process = 'Bỏ qua vì đã nhắn người này trong chiến dịch', noti_campaign = 'Bỏ qua vì đã nhắn người này trong chiến dịch', customer_title = 'Bỏ qua vì đã nhắn người này trong chiến dịch'
   WHERE error_code = 'err_tiktok_message_duplicate' AND customer_title = 'Đã nhắn người này trong chiến dịch.' AND error_name = 'Đã nhắn người này trong chiến dịch.';
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n <> 1 THEN RAISE EXCEPTION 'V803: auto_error % không còn đúng câu cũ (% dòng)', 'err_tiktok_message_duplicate', n; END IF;
  UPDATE public.auto_outcome_policies SET log_template = 'Bỏ qua vì đã nhắn người này trong chiến dịch', campaign_note_template = NULL, updated_at = now()
   WHERE error_code = 'err_tiktok_message_duplicate' AND log_template = 'Đã nhắn người này trong chiến dịch.'
     AND campaign_note_template IS NOT DISTINCT FROM NULL;
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n < 1 THEN RAISE EXCEPTION 'V803: chính sách % không còn đúng câu cũ', 'err_tiktok_message_duplicate'; END IF;
  IF EXISTS (SELECT FROM public.auto_outcome_policies WHERE error_code = 'err_tiktok_message_duplicate' AND log_template = 'Đã nhắn người này trong chiến dịch.') THEN
    RAISE EXCEPTION 'V803: còn chính sách % mang câu cũ', 'err_tiktok_message_duplicate';
  END IF;
  UPDATE public.auto_campaign_actions SET name = 'TikTok - Gửi tin nhắn đến tài khoản' WHERE id = 'tiktok_message' AND name = 'TikTok - Nhắn tin';
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n <> 1 THEN RAISE EXCEPTION 'V803: tên loại chiến dịch tiktok_message không còn đúng tên cũ'; END IF;
END $v803$;
COMMIT;
