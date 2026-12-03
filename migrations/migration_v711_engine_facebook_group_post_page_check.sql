-- migration_v711_engine_facebook_group_post_page_check: đăng bài nhóm chỉ mở ô đăng bài khi trang đang mở là trang nhóm; không phải thì
-- báo mã mới FB57 "Không mở được trang nhóm, chưa đăng bài". Anh chốt 03/12/2026 (lượt 8037338 đăng nhầm lên trang cá nhân khi Facebook chuyển sang trang
-- cảnh báo bảo mật; docs/ENGINE_V2_FACEBOOK_GROUP_POST_PAGE_CHECK_V711.md). Sinh bằng scripts/build-v711-sql.cjs (nguồn kiểm
-- scripts/fixtures/engine-v2-facebook/v711-live-20261203.json), không sửa tay. Chỉ dữ liệu, không DDL (không nạp lại schema PostgREST).
--   * Bản "[engine]" của block mở ô đăng bài (2844; bộ cũ 27 không đổi): đăng nhóm chờ tối đa 10 giây cho địa chỉ trang là
--     /groups/<nhóm>, không phải thì trả FB57, không bấm gì. Đăng trang cá nhân không đổi.
--   * FB57: như FB49 ở đăng nhóm (data về hàng đợi, không tính lượt, cộng chuỗi; 4 data liền thì tạm dừng chiến dịch).
-- Gỡ: rollback_v711_engine_facebook_group_post_page_check.sql.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

DO $pre$
DECLARE v_n integer;
BEGIN
  IF to_regclass('supabase_migrations.schema_migrations') IS NOT NULL THEN
    IF EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE name LIKE 'migration_v711_%') THEN
      RAISE EXCEPTION 'V711: sổ migration đã có migration_v711_%%, không chạy lại';
    END IF;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = 2844 AND name = '[engine] fb_open_composer' AND md5(code) = '62b842acb7b45fdf4aad976775db3c56') THEN
    RAISE EXCEPTION 'V711: block 2844 khác bản đã đọc (md5 62b842acb7b45fdf4aad976775db3c56), đọc lại và sinh lại';
  END IF;
  SELECT count(*) INTO v_n FROM public.auto_engine_block_steps WHERE block_id = 2844;
  IF v_n <> 1 THEN RAISE EXCEPTION 'V711: block 2844 có % dòng danh mục bước, cần 1', v_n; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_engine_block_steps WHERE id = 1 AND block_id = 2844 AND commit_level = 1
                   AND send_ops = '[]'::jsonb AND reviewed_code_md5 = '62b842acb7b45fdf4aad976775db3c56') THEN
    RAISE EXCEPTION 'V711: dòng danh mục bước 1 khác bản đã đọc';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_error WHERE error_code = 'err_fb_group_post_upload_failed' AND public_code = 'FB49' AND is_active AND NOT is_delete
                   AND error_class = 'transient') THEN
    RAISE EXCEPTION 'V711: mã FB49 khác bản đã đọc';
  END IF;
  IF EXISTS (SELECT 1 FROM public.auto_error WHERE error_code = 'err_fb_group_page_not_opened' OR public_code = 'FB57') THEN
    RAISE EXCEPTION 'V711: đã có mã FB57';
  END IF;
  IF EXISTS (SELECT 1 FROM public.auto_outcome_policies WHERE source = 'v711' OR error_code = 'err_fb_group_page_not_opened') THEN
    RAISE EXCEPTION 'V711: đã có chính sách nguồn v711 hoặc của mã mới';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_status WHERE id = 21 AND code = 'campaign_detail_failed' AND status_value = 'thất bại') THEN
    RAISE EXCEPTION 'V711: trạng thái 21 không phải "thất bại"';
  END IF;
END $pre$;

UPDATE public.auto_blocks SET code = replace(code, $v711$const btn = await helpers.element('fb_composer_button')$v711$, $v711$// V711: đăng nhóm chỉ mở ô đăng bài khi trang đang mở là trang nhóm. Facebook có lúc chuyển sang trang khác (cảnh báo bảo mật
// /hacked-protection/, trang chủ…); ô đăng bài ở trang đó đăng lên trang cá nhân. Chờ tối đa 10 giây cho trang nhóm, không phải thì không đăng.
function isGroupPage(raw) {
  try {
    const url = new URL(String(raw || ''))
    if (!/(^|\.)facebook\.com$/i.test(url.hostname)) return false
    const m = url.pathname.match(/^\/groups\/([^/]+)/)
    return !!m && !['feed', 'discover', 'joins', 'search', 'create', 'notifications', 'your_groups', 'requests'].includes(m[1].toLowerCase())
  } catch { return false }
}
if (input.composerActionCode === 'fb_post_group') {
  let here = page.getURL()
  for (let i = 0; i < 20 && !isGroupPage(here); i++) {
    await helpers.sleep(500, signal)
    here = page.getURL()
  }
  if (!isGroupPage(here)) {
    let currentPath = ''
    try { currentPath = new URL(String(here || '')).pathname } catch {}
    return { opened: false, actionResult: {
      actionCode: 'fb_post_group', statusCode: 'campaign_detail_error', errorCode: 'err_fb_group_page_not_opened',
      inputDataId: vars.inputDataId ?? null, operationState: 'not_committed', message: 'Không mở được trang nhóm, chưa đăng bài',
      data: { currentPath, stage: 'group_page_check', source: 'fb_open_composer' }
    } }
  }
}
const btn = await helpers.element('fb_composer_button')$v711$), updated_at = now()
 WHERE id = 2844 AND strpos(code, $v711$// V711: đăng nhóm chỉ mở ô đăng bài khi trang đang mở là trang nhóm. Facebook có lúc chuyển sang trang khác (cảnh báo bảo mật
// /hacked-protection/, trang chủ…); ô đăng bài ở trang đó đăng lên trang cá nhân. Chờ tối đa 10 giây cho trang nhóm, không phải thì không đăng.
function isGroupPage(raw) {
  try {
    const url = new URL(String(raw || ''))
    if (!/(^|\.)facebook\.com$/i.test(url.hostname)) return false
    const m = url.pathname.match(/^\/groups\/([^/]+)/)
    return !!m && !['feed', 'discover', 'joins', 'search', 'create', 'notifications', 'your_groups', 'requests'].includes(m[1].toLowerCase())
  } catch { return false }
}
if (input.composerActionCode === 'fb_post_group') {
  let here = page.getURL()
  for (let i = 0; i < 20 && !isGroupPage(here); i++) {
    await helpers.sleep(500, signal)
    here = page.getURL()
  }
  if (!isGroupPage(here)) {
    let currentPath = ''
    try { currentPath = new URL(String(here || '')).pathname } catch {}
    return { opened: false, actionResult: {
      actionCode: 'fb_post_group', statusCode: 'campaign_detail_error', errorCode: 'err_fb_group_page_not_opened',
      inputDataId: vars.inputDataId ?? null, operationState: 'not_committed', message: 'Không mở được trang nhóm, chưa đăng bài',
      data: { currentPath, stage: 'group_page_check', source: 'fb_open_composer' }
    } }
  }
}
const btn = await helpers.element('fb_composer_button')$v711$) = 0;
UPDATE public.auto_engine_block_steps SET reviewed_code_md5 = '046052b2cba1559bdd0020f52e306af4', updated_at = now()
 WHERE id = 1 AND block_id = 2844 AND reviewed_code_md5 = '62b842acb7b45fdf4aad976775db3c56';

INSERT INTO public.auto_error (error_type, error_code, error_name, error_desc, noti_running_process, noti_campaign,
  disable_action_codes, counts_toward_limit, counts_toward_bad_target, disable_action_mode, zalo_error_codes, zalo_action_codes,
  is_active, is_delete, public_code, error_class, customer_title, customer_help)
VALUES
  ('engine v2', 'err_fb_group_page_not_opened', 'Không mở được trang nhóm, chưa đăng bài', 'V711 (engine v2): Đăng nhóm: trước khi mở ô đăng bài, địa chỉ trang không phải trang nhóm (Facebook chuyển sang trang khác, vd cảnh báo bảo mật).', NULL, NULL, '{}', false, false, 'fixed_minutes',
   '{}', '{}', true, false, 'FB57', 'transient', 'Không mở được trang nhóm, chưa đăng bài', 'Mở tab trình duyệt của tài khoản để kiểm tra.');

INSERT INTO public.auto_outcome_policies (error_code, action_code, campaign_action_id, detail_status_id, detail_mode, log_template, campaign_note_template, quota_effect, target_streak_effect, streak_threshold, target_effect, remaining_steps, lock_action_codes, lock_mode, run_effect, pace_mode, campaign_effect, account_effect, login_effect, description, source) VALUES
  ('err_fb_group_page_not_opened', 'fb_post_group', NULL, 21, 'write', '{message}', NULL, 'no_count', 'increment', NULL, 'requeue', 'skip', ARRAY[]::text[], 'fixed_minutes', 'continue', 'full', 'none', 'none', 'none', '[anh chốt 03/12] FB57 đăng nhóm: trang đang mở không phải trang nhóm nên không đăng; như FB49 (data về hàng đợi, không tính lượt, cộng chuỗi).', 'v711');

DO $post$
DECLARE v_p jsonb; v_text text; v_n integer;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = 2844 AND md5(code) = '046052b2cba1559bdd0020f52e306af4') THEN
    RAISE EXCEPTION 'V711 postflight: code block 2844 không ra đúng bản mong đợi (md5 046052b2cba1559bdd0020f52e306af4)';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = 27 AND md5(code) = '62b842acb7b45fdf4aad976775db3c56') THEN
    RAISE EXCEPTION 'V711 postflight: block bộ cũ 27 bị đổi';
  END IF;
  IF EXISTS (SELECT 1 FROM public.auto_engine_block_steps WHERE block_id = 2844 AND reviewed_code_md5 IS DISTINCT FROM '046052b2cba1559bdd0020f52e306af4') THEN
    RAISE EXCEPTION 'V711 postflight: danh mục bước của block 2844 chưa ghi md5 mới';
  END IF;
  SELECT count(*) INTO v_n FROM public.auto_outcome_policies WHERE source = 'v711' AND is_active AND NOT is_delete;
  IF v_n <> 1 THEN RAISE EXCEPTION 'V711 postflight: % dòng chính sách mới', v_n; END IF;
  SELECT count(*) INTO v_n FROM public.auto_error WHERE is_active AND NOT is_delete AND error_code = 'err_fb_group_page_not_opened' AND public_code = 'FB57'
    AND error_class = 'transient' AND customer_title = 'Không mở được trang nhóm, chưa đăng bài' AND customer_help = 'Mở tab trình duyệt của tài khoản để kiểm tra.';
  IF v_n <> 1 THEN RAISE EXCEPTION 'V711 postflight: % mã mới đúng câu', v_n; END IF;

  v_p := public.aka_agent_engine_resolve_policy('err_fb_group_page_not_opened', NULL, 'fb_post_group', 'facebook_group_post', 'desktop', 'before_send') - 'policy_ids' - 'revisions';
  IF v_p IS DISTINCT FROM (public.aka_agent_engine_resolve_policy('err_fb_group_post_upload_failed', NULL, 'fb_post_group', 'facebook_group_post', 'desktop', 'before_send') - 'policy_ids' - 'revisions') THEN
    RAISE EXCEPTION 'V711 postflight: chính sách FB57 (%) ra % (FB49: %)', 'before_send', v_p, public.aka_agent_engine_resolve_policy('err_fb_group_post_upload_failed', NULL, 'fb_post_group', 'facebook_group_post', 'desktop', 'before_send') - 'policy_ids' - 'revisions';
  END IF;
  v_p := public.aka_agent_engine_resolve_policy('err_fb_group_page_not_opened', NULL, 'fb_post_group', 'facebook_group_post', 'desktop', 'in_flight') - 'policy_ids' - 'revisions';
  IF v_p IS DISTINCT FROM (public.aka_agent_engine_resolve_policy('err_fb_group_post_upload_failed', NULL, 'fb_post_group', 'facebook_group_post', 'desktop', 'in_flight') - 'policy_ids' - 'revisions') THEN
    RAISE EXCEPTION 'V711 postflight: chính sách FB57 (%) ra % (FB49: %)', 'in_flight', v_p, public.aka_agent_engine_resolve_policy('err_fb_group_post_upload_failed', NULL, 'fb_post_group', 'facebook_group_post', 'desktop', 'in_flight') - 'policy_ids' - 'revisions';
  END IF;
  v_p := public.aka_agent_engine_resolve_policy('err_fb_group_page_not_opened', NULL, 'fb_post_group', 'facebook_group_post', 'desktop', 'after_send') - 'policy_ids' - 'revisions';
  IF v_p IS DISTINCT FROM (public.aka_agent_engine_resolve_policy('err_fb_group_post_upload_failed', NULL, 'fb_post_group', 'facebook_group_post', 'desktop', 'after_send') - 'policy_ids' - 'revisions') THEN
    RAISE EXCEPTION 'V711 postflight: chính sách FB57 (%) ra % (FB49: %)', 'after_send', v_p, public.aka_agent_engine_resolve_policy('err_fb_group_post_upload_failed', NULL, 'fb_post_group', 'facebook_group_post', 'desktop', 'after_send') - 'policy_ids' - 'revisions';
  END IF;

  SELECT c.error_code INTO v_text FROM public.aka_agent_engine_classify_signal('facebook', 'fb_post_group', 'before_send', '{"kind":"block","code":"err_fb_group_page_not_opened","errorCode":"err_fb_group_page_not_opened","message":"Không mở được trang nhóm, chưa đăng bài"}'::jsonb) c;
  IF v_text IS DISTINCT FROM 'err_fb_group_page_not_opened' THEN RAISE EXCEPTION 'V711 postflight: tín hiệu FB57 ra %', v_text; END IF;
END $post$;

COMMIT;
