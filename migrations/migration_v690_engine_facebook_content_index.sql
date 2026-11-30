-- V690 (30/11/2026): Facebook, lấy câu nội dung xoay vòng hỏng vì mạng (chưa gửi gì) → NET01 (data về hàng đợi, thử lại) thay cho SYS99 (đóng data).
-- Chỉ dữ liệu: 11 luật auto_outcome_signal_rules, code block 2885 "[engine] fb_send_page_inbox_message" và md5 đã duyệt của bước 20; không thay hàm nào nên
-- PostgREST không nạp lại schema. Có hiệu lực ngay ở mọi bản app. Không có câu mới cho khách.
-- Sinh bằng: node scripts/build-v690-sql.cjs   Kiểm: scripts/engine-v2-facebook/content-index-v690-smoke.cjs   Gỡ: migrations/rollback_v690_engine_facebook_content_index.sql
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
    IF EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE name LIKE 'migration\_v690\_%') THEN
      RAISE EXCEPTION 'V690 đã có trong sổ migration, không chạy lại';
    END IF;
  END IF;
  IF EXISTS (SELECT 1 FROM public.auto_outcome_signal_rules WHERE source = 'v690' OR pattern = '%aka_agent_engine_take_content_index_v_: %fetch failed%') THEN
    RAISE EXCEPTION 'Đã có luật của V690, dừng';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks b JOIN public.auto_engine_block_copies c ON c.engine_block_id = b.id
                  WHERE b.id = 2885 AND b.name = '[engine] fb_send_page_inbox_message' AND c.source_block_id = 2679 AND md5(b.code) = 'd7657b8e27bd1ea4fa2671a99c08101d') THEN
    RAISE EXCEPTION 'V690: block 2885 không đúng bản cần (md5 d7657b8e27bd1ea4fa2671a99c08101d)';
  END IF;
  IF (SELECT count(*) FROM public.auto_engine_block_steps WHERE block_id = 2885) <> 1 OR NOT EXISTS (SELECT 1 FROM public.auto_engine_block_steps
       WHERE id = 20 AND block_id = 2885 AND commit_level = 1 AND reviewed_code_md5 = 'd7657b8e27bd1ea4fa2671a99c08101d') THEN
    RAISE EXCEPTION 'V690: dòng danh mục bước của block 2885 khác bản đã đọc';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = 2679 AND md5(code) = '86217720edd3c1c04495c7c061d26bea') THEN
    RAISE EXCEPTION 'V690: block bộ cũ 2679 khác bản đã đọc';
  END IF;
  FOREACH a IN ARRAY ARRAY['fb_post_group', 'fb_post_my_profile', 'fb_comment', 'fb_message_stranger', 'fb_message_friend', 'fb_add_friend', 'fb_like_post', 'fb_post_page', 'fb_message_page_inbox_customer', 'fb_join_group', 'fb_group_invite'] LOOP
    p := public.aka_agent_engine_resolve_policy('err_network_offline', NULL, a, NULL, 'desktop', 'before_send');
    IF p->>'target_effect' IS DISTINCT FROM 'requeue' OR p->>'lock_minutes' IS DISTINCT FROM '5' OR p->>'streak_threshold' IS DISTINCT FROM '4'
       OR p->>'campaign_effect' IS DISTINCT FROM 'pause' THEN
      RAISE EXCEPTION 'Chính sách NET01 của % khác bản đã đọc: %', a, p;
    END IF;
    SELECT cs.error_code INTO v FROM public.aka_agent_engine_classify_signal('facebook', a, 'before_send',
      jsonb_build_object('kind', 'exception', 'message', 'aka_agent_engine_take_content_index_v1: TypeError: fetch failed')) cs;
    IF v IS DISTINCT FROM 'err_undefined' THEN RAISE EXCEPTION 'Trước V690 câu này phải ra err_undefined ở %, đang ra %', a, coalesce(v, 'không có'); END IF;
  END LOOP;
END $pre$;

INSERT INTO public.auto_outcome_signal_rules (platform, action_code, phase, signal_kind, pattern, priority, error_code, note, source, is_active) VALUES
  ('facebook', 'fb_post_group', 'before_send', 'message_like', '%aka_agent_engine_take_content_index_v_: %fetch failed%', 20, 'err_network_offline', 'Lấy câu nội dung hỏng vì mạng, chưa gửi gì → NET01, data về hàng đợi (trước đây SYS99, đóng data).', 'v690', true),
  ('facebook', 'fb_post_my_profile', 'before_send', 'message_like', '%aka_agent_engine_take_content_index_v_: %fetch failed%', 20, 'err_network_offline', 'Lấy câu nội dung hỏng vì mạng, chưa gửi gì → NET01, data về hàng đợi (trước đây SYS99, đóng data).', 'v690', true),
  ('facebook', 'fb_comment', 'before_send', 'message_like', '%aka_agent_engine_take_content_index_v_: %fetch failed%', 20, 'err_network_offline', 'Lấy câu nội dung hỏng vì mạng, chưa gửi gì → NET01, data về hàng đợi (trước đây SYS99, đóng data).', 'v690', true),
  ('facebook', 'fb_message_stranger', 'before_send', 'message_like', '%aka_agent_engine_take_content_index_v_: %fetch failed%', 20, 'err_network_offline', 'Lấy câu nội dung hỏng vì mạng, chưa gửi gì → NET01, data về hàng đợi (trước đây SYS99, đóng data).', 'v690', true),
  ('facebook', 'fb_message_friend', 'before_send', 'message_like', '%aka_agent_engine_take_content_index_v_: %fetch failed%', 20, 'err_network_offline', 'Lấy câu nội dung hỏng vì mạng, chưa gửi gì → NET01, data về hàng đợi (trước đây SYS99, đóng data).', 'v690', true),
  ('facebook', 'fb_add_friend', 'before_send', 'message_like', '%aka_agent_engine_take_content_index_v_: %fetch failed%', 20, 'err_network_offline', 'Lấy câu nội dung hỏng vì mạng, chưa gửi gì → NET01, data về hàng đợi (trước đây SYS99, đóng data).', 'v690', true),
  ('facebook', 'fb_like_post', 'before_send', 'message_like', '%aka_agent_engine_take_content_index_v_: %fetch failed%', 20, 'err_network_offline', 'Lấy câu nội dung hỏng vì mạng, chưa gửi gì → NET01, data về hàng đợi (trước đây SYS99, đóng data).', 'v690', true),
  ('facebook', 'fb_post_page', 'before_send', 'message_like', '%aka_agent_engine_take_content_index_v_: %fetch failed%', 20, 'err_network_offline', 'Lấy câu nội dung hỏng vì mạng, chưa gửi gì → NET01, data về hàng đợi (trước đây SYS99, đóng data).', 'v690', true),
  ('facebook', 'fb_message_page_inbox_customer', 'before_send', 'message_like', '%aka_agent_engine_take_content_index_v_: %fetch failed%', 20, 'err_network_offline', 'Lấy câu nội dung hỏng vì mạng, chưa gửi gì → NET01, data về hàng đợi (trước đây SYS99, đóng data).', 'v690', true),
  ('facebook', 'fb_join_group', 'before_send', 'message_like', '%aka_agent_engine_take_content_index_v_: %fetch failed%', 20, 'err_network_offline', 'Lấy câu nội dung hỏng vì mạng, chưa gửi gì → NET01, data về hàng đợi (trước đây SYS99, đóng data).', 'v690', true),
  ('facebook', 'fb_group_invite', 'before_send', 'message_like', '%aka_agent_engine_take_content_index_v_: %fetch failed%', 20, 'err_network_offline', 'Lấy câu nội dung hỏng vì mạng, chưa gửi gì → NET01, data về hàng đợi (trước đây SYS99, đóng data).', 'v690', true);
UPDATE public.auto_blocks SET code = replace(code, $v690$    const prepared = await helpers.prepareCampaignContent({ rewriteCode: __aiRewriteUsingCode, recipientName: customerName })
$v690$, $v690$    let prepared
    try {
      prepared = await helpers.prepareCampaignContent({ rewriteCode: __aiRewriteUsingCode, recipientName: customerName })
    } catch (error) {
      // Không lấy được câu nội dung từ máy chủ vì mạng: chưa gõ, chưa gửi gì nên báo lỗi mạng kèm "chưa gửi" để data về hàng đợi.
      const failure = String(error && error.message ? error.message : error)
      if ((signal && signal.aborted) || !/aka_agent_engine_take_content_index_v\d+: .*fetch failed/.test(failure)) throw error
      const failureMessage = 'Lỗi nhắn tin khách inbox page đến ' + customerName + ': ' + failure
      return {
        error: failureMessage, customerName, customerPsid,
        actionResult: {
          actionCode: 'fb_message_page_inbox_customer', statusCode: 'campaign_detail_error', errorCode: 'err_network_offline',
          inputDataId: vars.inputDataId ?? null, operationState: 'not_committed', message: failureMessage,
          data: { source: 'fb_send_page_inbox_message', reason: 'content_index_unavailable' }
        }
      }
    }
$v690$), updated_at = now()
 WHERE id = 2885 AND md5(code) = 'd7657b8e27bd1ea4fa2671a99c08101d';
UPDATE public.auto_engine_block_steps SET reviewed_code_md5 = '060031f3fb3c622b00db614169865a56', updated_at = now()
 WHERE id = 20 AND block_id = 2885 AND reviewed_code_md5 = 'd7657b8e27bd1ea4fa2671a99c08101d';

DO $post$
DECLARE
  v text;
  n integer;
BEGIN
  SELECT count(*) INTO n FROM public.auto_outcome_signal_rules WHERE source = 'v690' AND is_active;
  IF n <> 11 THEN RAISE EXCEPTION 'Số luật mới là %, cần 11', n; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks b JOIN public.auto_engine_block_copies c ON c.engine_block_id = b.id
                  WHERE b.id = 2885 AND b.name = '[engine] fb_send_page_inbox_message' AND c.source_block_id = 2679 AND md5(b.code) = '060031f3fb3c622b00db614169865a56') THEN
    RAISE EXCEPTION 'V690 sau khi sửa: block 2885 không đúng bản cần (md5 060031f3fb3c622b00db614169865a56)';
  END IF;
  IF (SELECT count(*) FROM public.auto_engine_block_steps WHERE block_id = 2885) <> 1 OR NOT EXISTS (SELECT 1 FROM public.auto_engine_block_steps
       WHERE id = 20 AND block_id = 2885 AND commit_level = 1 AND reviewed_code_md5 = '060031f3fb3c622b00db614169865a56') THEN
    RAISE EXCEPTION 'V690 sau khi sửa: dòng danh mục bước của block 2885 khác bản đã đọc';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = 2679 AND md5(code) = '86217720edd3c1c04495c7c061d26bea') THEN
    RAISE EXCEPTION 'V690 sau khi sửa: block bộ cũ 2679 khác bản đã đọc';
  END IF;
  SELECT cs.error_code INTO v FROM public.aka_agent_engine_classify_signal('facebook', 'fb_post_group', 'before_send', '{"kind":"exception","message":"aka_agent_engine_take_content_index_v1: TypeError: fetch failed"}'::jsonb) cs;
  IF v IS DISTINCT FROM 'err_network_offline' THEN RAISE EXCEPTION 'Phân loại mẫu sai: fb_post_group before_send ra %, cần err_network_offline', coalesce(v, 'không có'); END IF;
  SELECT cs.error_code INTO v FROM public.aka_agent_engine_classify_signal('facebook', 'fb_post_my_profile', 'before_send', '{"kind":"exception","message":"aka_agent_engine_take_content_index_v1: TypeError: fetch failed"}'::jsonb) cs;
  IF v IS DISTINCT FROM 'err_network_offline' THEN RAISE EXCEPTION 'Phân loại mẫu sai: fb_post_my_profile before_send ra %, cần err_network_offline', coalesce(v, 'không có'); END IF;
  SELECT cs.error_code INTO v FROM public.aka_agent_engine_classify_signal('facebook', 'fb_comment', 'before_send', '{"kind":"exception","message":"aka_agent_engine_take_content_index_v1: TypeError: fetch failed"}'::jsonb) cs;
  IF v IS DISTINCT FROM 'err_network_offline' THEN RAISE EXCEPTION 'Phân loại mẫu sai: fb_comment before_send ra %, cần err_network_offline', coalesce(v, 'không có'); END IF;
  SELECT cs.error_code INTO v FROM public.aka_agent_engine_classify_signal('facebook', 'fb_message_stranger', 'before_send', '{"kind":"exception","message":"aka_agent_engine_take_content_index_v1: TypeError: fetch failed"}'::jsonb) cs;
  IF v IS DISTINCT FROM 'err_network_offline' THEN RAISE EXCEPTION 'Phân loại mẫu sai: fb_message_stranger before_send ra %, cần err_network_offline', coalesce(v, 'không có'); END IF;
  SELECT cs.error_code INTO v FROM public.aka_agent_engine_classify_signal('facebook', 'fb_message_friend', 'before_send', '{"kind":"exception","message":"aka_agent_engine_take_content_index_v1: TypeError: fetch failed"}'::jsonb) cs;
  IF v IS DISTINCT FROM 'err_network_offline' THEN RAISE EXCEPTION 'Phân loại mẫu sai: fb_message_friend before_send ra %, cần err_network_offline', coalesce(v, 'không có'); END IF;
  SELECT cs.error_code INTO v FROM public.aka_agent_engine_classify_signal('facebook', 'fb_add_friend', 'before_send', '{"kind":"exception","message":"aka_agent_engine_take_content_index_v1: TypeError: fetch failed"}'::jsonb) cs;
  IF v IS DISTINCT FROM 'err_network_offline' THEN RAISE EXCEPTION 'Phân loại mẫu sai: fb_add_friend before_send ra %, cần err_network_offline', coalesce(v, 'không có'); END IF;
  SELECT cs.error_code INTO v FROM public.aka_agent_engine_classify_signal('facebook', 'fb_like_post', 'before_send', '{"kind":"exception","message":"aka_agent_engine_take_content_index_v1: TypeError: fetch failed"}'::jsonb) cs;
  IF v IS DISTINCT FROM 'err_network_offline' THEN RAISE EXCEPTION 'Phân loại mẫu sai: fb_like_post before_send ra %, cần err_network_offline', coalesce(v, 'không có'); END IF;
  SELECT cs.error_code INTO v FROM public.aka_agent_engine_classify_signal('facebook', 'fb_post_page', 'before_send', '{"kind":"exception","message":"aka_agent_engine_take_content_index_v1: TypeError: fetch failed"}'::jsonb) cs;
  IF v IS DISTINCT FROM 'err_network_offline' THEN RAISE EXCEPTION 'Phân loại mẫu sai: fb_post_page before_send ra %, cần err_network_offline', coalesce(v, 'không có'); END IF;
  SELECT cs.error_code INTO v FROM public.aka_agent_engine_classify_signal('facebook', 'fb_message_page_inbox_customer', 'before_send', '{"kind":"exception","message":"aka_agent_engine_take_content_index_v1: TypeError: fetch failed"}'::jsonb) cs;
  IF v IS DISTINCT FROM 'err_network_offline' THEN RAISE EXCEPTION 'Phân loại mẫu sai: fb_message_page_inbox_customer before_send ra %, cần err_network_offline', coalesce(v, 'không có'); END IF;
  SELECT cs.error_code INTO v FROM public.aka_agent_engine_classify_signal('facebook', 'fb_join_group', 'before_send', '{"kind":"exception","message":"aka_agent_engine_take_content_index_v1: TypeError: fetch failed"}'::jsonb) cs;
  IF v IS DISTINCT FROM 'err_network_offline' THEN RAISE EXCEPTION 'Phân loại mẫu sai: fb_join_group before_send ra %, cần err_network_offline', coalesce(v, 'không có'); END IF;
  SELECT cs.error_code INTO v FROM public.aka_agent_engine_classify_signal('facebook', 'fb_group_invite', 'before_send', '{"kind":"exception","message":"aka_agent_engine_take_content_index_v1: TypeError: fetch failed"}'::jsonb) cs;
  IF v IS DISTINCT FROM 'err_network_offline' THEN RAISE EXCEPTION 'Phân loại mẫu sai: fb_group_invite before_send ra %, cần err_network_offline', coalesce(v, 'không có'); END IF;
  SELECT cs.error_code INTO v FROM public.aka_agent_engine_classify_signal('facebook', 'fb_post_group', 'in_flight', '{"kind":"exception","message":"aka_agent_engine_take_content_index_v1: TypeError: fetch failed"}'::jsonb) cs;
  IF v IS DISTINCT FROM 'err_undefined' THEN RAISE EXCEPTION 'Phân loại mẫu sai: fb_post_group in_flight ra %, cần err_undefined', coalesce(v, 'không có'); END IF;
  SELECT cs.error_code INTO v FROM public.aka_agent_engine_classify_signal('facebook', 'fb_post_group', 'before_send', '{"kind":"exception","message":"Không lấy được nội dung xoay vòng: ownership_lost"}'::jsonb) cs;
  IF v IS DISTINCT FROM 'err_undefined' THEN RAISE EXCEPTION 'Phân loại mẫu sai: fb_post_group before_send ra %, cần err_undefined', coalesce(v, 'không có'); END IF;
  SELECT cs.error_code INTO v FROM public.aka_agent_engine_classify_signal('facebook', '', 'before_send', '{"kind":"exception","message":"aka_agent_engine_take_content_index_v1: TypeError: fetch failed"}'::jsonb) cs;
  IF v IS DISTINCT FROM 'err_undefined' THEN RAISE EXCEPTION 'Phân loại mẫu sai: (không thao tác) before_send ra %, cần err_undefined', coalesce(v, 'không có'); END IF;
END $post$;
COMMIT;
