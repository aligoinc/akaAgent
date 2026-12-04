-- Gỡ migration_v711_engine_facebook_group_post_page_check: trả block 2844 và danh mục bước 1 về bản trước V711; tắt mã FB57 và dòng chính sách nguồn v711
-- (không xoá: auto_engine_outcomes có thể đã giữ mã). Chỉ chạy khi block đang đúng bản V711 (đã ai sửa sau V711 thì dừng, không ghi đè).
-- Sinh bằng scripts/build-v711-sql.cjs.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

DO $pre$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = 2844 AND md5(code) = '046052b2cba1559bdd0020f52e306af4') THEN
    RAISE EXCEPTION 'Gỡ V711: block 2844 khác bản V711 (md5 046052b2cba1559bdd0020f52e306af4)';
  END IF;
END $pre$;

UPDATE public.auto_blocks SET code = replace(code, $v711$// V711: đăng nhóm chỉ mở ô đăng bài khi trang đang mở là trang nhóm. Facebook có lúc chuyển sang trang khác (cảnh báo bảo mật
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
const btn = await helpers.element('fb_composer_button')$v711$, $v711$const btn = await helpers.element('fb_composer_button')$v711$), updated_at = now()
 WHERE id = 2844;
UPDATE public.auto_engine_block_steps SET reviewed_code_md5 = '62b842acb7b45fdf4aad976775db3c56', updated_at = now()
 WHERE id = 1 AND block_id = 2844 AND reviewed_code_md5 = '046052b2cba1559bdd0020f52e306af4';
UPDATE public.auto_outcome_policies SET is_active = false WHERE source = 'v711' AND is_active;
UPDATE public.auto_error SET is_active = false, updated_at = now() WHERE error_code = 'err_fb_group_page_not_opened';

DO $post$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = 2844 AND md5(code) = '62b842acb7b45fdf4aad976775db3c56')
     OR EXISTS (SELECT 1 FROM public.auto_engine_block_steps WHERE block_id = 2844 AND reviewed_code_md5 IS DISTINCT FROM '62b842acb7b45fdf4aad976775db3c56')
     OR EXISTS (SELECT 1 FROM public.auto_outcome_policies WHERE source = 'v711' AND is_active)
     OR EXISTS (SELECT 1 FROM public.auto_error WHERE error_code = 'err_fb_group_page_not_opened' AND is_active) THEN
    RAISE EXCEPTION 'Gỡ V711: dữ liệu chưa về bản trước V711';
  END IF;
END $post$;

COMMIT;
