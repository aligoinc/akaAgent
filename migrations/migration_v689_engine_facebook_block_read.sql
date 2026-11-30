-- V689 (30/11/2026): Facebook, app đọc block hỏng (mạng, quá giờ) trước lúc gửi → NET01 (data về hàng đợi, thử lại) thay cho SYS99 (đóng data).
-- Chỉ dữ liệu: 11 luật auto_outcome_signal_rules, không thay hàm nào nên PostgREST không nạp lại schema. Có hiệu lực ngay ở mọi bản app.
-- 14 ngày tới 30/11/2026: 87 kết quả "Block không tìm thấy", phần lớn data bị đóng dù chưa chạy. Data đã đăng rồi mới thiếu block thì vẫn đóng
-- (no_requeue_after_delivery của report_v1). Không có câu mới cho khách.
-- Sinh bằng: node scripts/build-v689-sql.cjs   Kiểm: scripts/engine-v2-facebook/block-read-v689-smoke.cjs   Gỡ: migrations/rollback_v689_engine_facebook_block_read.sql
BEGIN;
SET LOCAL lock_timeout = '3s';
DO $pre$
DECLARE
  a text;
  p jsonb;
  v text;
BEGIN
  -- Hai IF lồng: một biểu thức AND vẫn phân tích bảng sổ cả khi to_regclass trả NULL (DB không có sổ).
  IF to_regclass('supabase_migrations.schema_migrations') IS NOT NULL THEN
    IF EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE name LIKE 'migration\_v689\_%') THEN
      RAISE EXCEPTION 'V689 đã có trong sổ migration, không chạy lại';
    END IF;
  END IF;
  IF EXISTS (SELECT 1 FROM public.auto_outcome_signal_rules WHERE source = 'v689' OR pattern = '%Block không tìm thấy: blockId=%') THEN
    RAISE EXCEPTION 'Đã có luật của V689, dừng';
  END IF;
  FOREACH a IN ARRAY ARRAY['fb_post_group', 'fb_post_my_profile', 'fb_comment', 'fb_message_stranger', 'fb_message_friend', 'fb_add_friend', 'fb_like_post', 'fb_post_page', 'fb_message_page_inbox_customer', 'fb_join_group', 'fb_group_invite'] LOOP
    p := public.aka_agent_engine_resolve_policy('err_network_offline', NULL, a, NULL, 'desktop', 'before_send');
    IF p->>'target_effect' IS DISTINCT FROM 'requeue' OR p->>'lock_minutes' IS DISTINCT FROM '5' OR p->>'streak_threshold' IS DISTINCT FROM '4'
       OR p->>'campaign_effect' IS DISTINCT FROM 'pause' THEN
      RAISE EXCEPTION 'Chính sách NET01 của % khác bản đã đọc: %', a, p;
    END IF;
    SELECT cs.error_code INTO v FROM public.aka_agent_engine_classify_signal('facebook', a, 'before_send',
      jsonb_build_object('kind', 'exception', 'message', 'Block không tìm thấy: blockId=2841 blockName="fb_resolve_url"')) cs;
    IF v IS DISTINCT FROM 'err_undefined' THEN RAISE EXCEPTION 'Trước V689 câu này phải ra err_undefined ở %, đang ra %', a, coalesce(v, 'không có'); END IF;
  END LOOP;
END $pre$;

INSERT INTO public.auto_outcome_signal_rules (platform, action_code, phase, signal_kind, pattern, priority, error_code, note, source, is_active) VALUES
  ('facebook', 'fb_post_group', 'before_send', 'message_like', '%Block không tìm thấy: blockId=%', 20, 'err_network_offline', 'App đọc block hỏng (mạng, quá giờ) nên coi như không có block, chưa gửi gì → NET01, data về hàng đợi (trước đây SYS99, đóng data).', 'v689', true),
  ('facebook', 'fb_post_my_profile', 'before_send', 'message_like', '%Block không tìm thấy: blockId=%', 20, 'err_network_offline', 'App đọc block hỏng (mạng, quá giờ) nên coi như không có block, chưa gửi gì → NET01, data về hàng đợi (trước đây SYS99, đóng data).', 'v689', true),
  ('facebook', 'fb_comment', 'before_send', 'message_like', '%Block không tìm thấy: blockId=%', 20, 'err_network_offline', 'App đọc block hỏng (mạng, quá giờ) nên coi như không có block, chưa gửi gì → NET01, data về hàng đợi (trước đây SYS99, đóng data).', 'v689', true),
  ('facebook', 'fb_message_stranger', 'before_send', 'message_like', '%Block không tìm thấy: blockId=%', 20, 'err_network_offline', 'App đọc block hỏng (mạng, quá giờ) nên coi như không có block, chưa gửi gì → NET01, data về hàng đợi (trước đây SYS99, đóng data).', 'v689', true),
  ('facebook', 'fb_message_friend', 'before_send', 'message_like', '%Block không tìm thấy: blockId=%', 20, 'err_network_offline', 'App đọc block hỏng (mạng, quá giờ) nên coi như không có block, chưa gửi gì → NET01, data về hàng đợi (trước đây SYS99, đóng data).', 'v689', true),
  ('facebook', 'fb_add_friend', 'before_send', 'message_like', '%Block không tìm thấy: blockId=%', 20, 'err_network_offline', 'App đọc block hỏng (mạng, quá giờ) nên coi như không có block, chưa gửi gì → NET01, data về hàng đợi (trước đây SYS99, đóng data).', 'v689', true),
  ('facebook', 'fb_like_post', 'before_send', 'message_like', '%Block không tìm thấy: blockId=%', 20, 'err_network_offline', 'App đọc block hỏng (mạng, quá giờ) nên coi như không có block, chưa gửi gì → NET01, data về hàng đợi (trước đây SYS99, đóng data).', 'v689', true),
  ('facebook', 'fb_post_page', 'before_send', 'message_like', '%Block không tìm thấy: blockId=%', 20, 'err_network_offline', 'App đọc block hỏng (mạng, quá giờ) nên coi như không có block, chưa gửi gì → NET01, data về hàng đợi (trước đây SYS99, đóng data).', 'v689', true),
  ('facebook', 'fb_message_page_inbox_customer', 'before_send', 'message_like', '%Block không tìm thấy: blockId=%', 20, 'err_network_offline', 'App đọc block hỏng (mạng, quá giờ) nên coi như không có block, chưa gửi gì → NET01, data về hàng đợi (trước đây SYS99, đóng data).', 'v689', true),
  ('facebook', 'fb_join_group', 'before_send', 'message_like', '%Block không tìm thấy: blockId=%', 20, 'err_network_offline', 'App đọc block hỏng (mạng, quá giờ) nên coi như không có block, chưa gửi gì → NET01, data về hàng đợi (trước đây SYS99, đóng data).', 'v689', true),
  ('facebook', 'fb_group_invite', 'before_send', 'message_like', '%Block không tìm thấy: blockId=%', 20, 'err_network_offline', 'App đọc block hỏng (mạng, quá giờ) nên coi như không có block, chưa gửi gì → NET01, data về hàng đợi (trước đây SYS99, đóng data).', 'v689', true);

DO $post$
DECLARE
  v text;
  n integer;
BEGIN
  SELECT count(*) INTO n FROM public.auto_outcome_signal_rules WHERE source = 'v689' AND is_active;
  IF n <> 11 THEN RAISE EXCEPTION 'Số luật mới là %, cần 11', n; END IF;
  SELECT cs.error_code INTO v FROM public.aka_agent_engine_classify_signal('facebook', 'fb_post_group', 'before_send', '{"kind":"exception","message":"Block không tìm thấy: blockId=2841 blockName=\"fb_resolve_url\""}'::jsonb) cs;
  IF v IS DISTINCT FROM 'err_network_offline' THEN RAISE EXCEPTION 'Phân loại mẫu sai: fb_post_group before_send ra %, cần err_network_offline', coalesce(v, 'không có'); END IF;
  SELECT cs.error_code INTO v FROM public.aka_agent_engine_classify_signal('facebook', 'fb_post_my_profile', 'before_send', '{"kind":"exception","message":"Block không tìm thấy: blockId=2841 blockName=\"fb_resolve_url\""}'::jsonb) cs;
  IF v IS DISTINCT FROM 'err_network_offline' THEN RAISE EXCEPTION 'Phân loại mẫu sai: fb_post_my_profile before_send ra %, cần err_network_offline', coalesce(v, 'không có'); END IF;
  SELECT cs.error_code INTO v FROM public.aka_agent_engine_classify_signal('facebook', 'fb_comment', 'before_send', '{"kind":"exception","message":"Block không tìm thấy: blockId=2841 blockName=\"fb_resolve_url\""}'::jsonb) cs;
  IF v IS DISTINCT FROM 'err_network_offline' THEN RAISE EXCEPTION 'Phân loại mẫu sai: fb_comment before_send ra %, cần err_network_offline', coalesce(v, 'không có'); END IF;
  SELECT cs.error_code INTO v FROM public.aka_agent_engine_classify_signal('facebook', 'fb_message_stranger', 'before_send', '{"kind":"exception","message":"Block không tìm thấy: blockId=2841 blockName=\"fb_resolve_url\""}'::jsonb) cs;
  IF v IS DISTINCT FROM 'err_network_offline' THEN RAISE EXCEPTION 'Phân loại mẫu sai: fb_message_stranger before_send ra %, cần err_network_offline', coalesce(v, 'không có'); END IF;
  SELECT cs.error_code INTO v FROM public.aka_agent_engine_classify_signal('facebook', 'fb_message_friend', 'before_send', '{"kind":"exception","message":"Block không tìm thấy: blockId=2841 blockName=\"fb_resolve_url\""}'::jsonb) cs;
  IF v IS DISTINCT FROM 'err_network_offline' THEN RAISE EXCEPTION 'Phân loại mẫu sai: fb_message_friend before_send ra %, cần err_network_offline', coalesce(v, 'không có'); END IF;
  SELECT cs.error_code INTO v FROM public.aka_agent_engine_classify_signal('facebook', 'fb_add_friend', 'before_send', '{"kind":"exception","message":"Block không tìm thấy: blockId=2841 blockName=\"fb_resolve_url\""}'::jsonb) cs;
  IF v IS DISTINCT FROM 'err_network_offline' THEN RAISE EXCEPTION 'Phân loại mẫu sai: fb_add_friend before_send ra %, cần err_network_offline', coalesce(v, 'không có'); END IF;
  SELECT cs.error_code INTO v FROM public.aka_agent_engine_classify_signal('facebook', 'fb_like_post', 'before_send', '{"kind":"exception","message":"Block không tìm thấy: blockId=2841 blockName=\"fb_resolve_url\""}'::jsonb) cs;
  IF v IS DISTINCT FROM 'err_network_offline' THEN RAISE EXCEPTION 'Phân loại mẫu sai: fb_like_post before_send ra %, cần err_network_offline', coalesce(v, 'không có'); END IF;
  SELECT cs.error_code INTO v FROM public.aka_agent_engine_classify_signal('facebook', 'fb_post_page', 'before_send', '{"kind":"exception","message":"Block không tìm thấy: blockId=2841 blockName=\"fb_resolve_url\""}'::jsonb) cs;
  IF v IS DISTINCT FROM 'err_network_offline' THEN RAISE EXCEPTION 'Phân loại mẫu sai: fb_post_page before_send ra %, cần err_network_offline', coalesce(v, 'không có'); END IF;
  SELECT cs.error_code INTO v FROM public.aka_agent_engine_classify_signal('facebook', 'fb_message_page_inbox_customer', 'before_send', '{"kind":"exception","message":"Block không tìm thấy: blockId=2841 blockName=\"fb_resolve_url\""}'::jsonb) cs;
  IF v IS DISTINCT FROM 'err_network_offline' THEN RAISE EXCEPTION 'Phân loại mẫu sai: fb_message_page_inbox_customer before_send ra %, cần err_network_offline', coalesce(v, 'không có'); END IF;
  SELECT cs.error_code INTO v FROM public.aka_agent_engine_classify_signal('facebook', 'fb_join_group', 'before_send', '{"kind":"exception","message":"Block không tìm thấy: blockId=2841 blockName=\"fb_resolve_url\""}'::jsonb) cs;
  IF v IS DISTINCT FROM 'err_network_offline' THEN RAISE EXCEPTION 'Phân loại mẫu sai: fb_join_group before_send ra %, cần err_network_offline', coalesce(v, 'không có'); END IF;
  SELECT cs.error_code INTO v FROM public.aka_agent_engine_classify_signal('facebook', 'fb_group_invite', 'before_send', '{"kind":"exception","message":"Block không tìm thấy: blockId=2841 blockName=\"fb_resolve_url\""}'::jsonb) cs;
  IF v IS DISTINCT FROM 'err_network_offline' THEN RAISE EXCEPTION 'Phân loại mẫu sai: fb_group_invite before_send ra %, cần err_network_offline', coalesce(v, 'không có'); END IF;
  SELECT cs.error_code INTO v FROM public.aka_agent_engine_classify_signal('facebook', 'fb_post_group', 'in_flight', '{"kind":"exception","message":"Block không tìm thấy: blockId=2841 blockName=\"fb_resolve_url\""}'::jsonb) cs;
  IF v IS DISTINCT FROM 'err_undefined' THEN RAISE EXCEPTION 'Phân loại mẫu sai: fb_post_group in_flight ra %, cần err_undefined', coalesce(v, 'không có'); END IF;
  SELECT cs.error_code INTO v FROM public.aka_agent_engine_classify_signal('facebook', 'fb_post_group', 'before_send', '{"kind":"exception","message":"Block không tồn tại: blockId=2841 blockName=\"fb_resolve_url\""}'::jsonb) cs;
  IF v IS DISTINCT FROM 'err_undefined' THEN RAISE EXCEPTION 'Phân loại mẫu sai: fb_post_group before_send ra %, cần err_undefined', coalesce(v, 'không có'); END IF;
  SELECT cs.error_code INTO v FROM public.aka_agent_engine_classify_signal('facebook', 'fb_post_group', 'before_send', '{"kind":"block","code":"err_undefined","errorCode":"err_undefined","message":"Block không tìm thấy: blockId=2841 blockName=\"fb_resolve_url\""}'::jsonb) cs;
  IF v IS DISTINCT FROM 'err_undefined' THEN RAISE EXCEPTION 'Phân loại mẫu sai: fb_post_group before_send ra %, cần err_undefined', coalesce(v, 'không có'); END IF;
  SELECT cs.error_code INTO v FROM public.aka_agent_engine_classify_signal('facebook', '', 'before_send', '{"kind":"exception","message":"Block không tìm thấy: blockId=2841 blockName=\"fb_resolve_url\""}'::jsonb) cs;
  IF v IS DISTINCT FROM 'err_undefined' THEN RAISE EXCEPTION 'Phân loại mẫu sai: (không thao tác) before_send ra %, cần err_undefined', coalesce(v, 'không có'); END IF;
END $post$;
COMMIT;
