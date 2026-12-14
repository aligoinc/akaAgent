#!/usr/bin/env node
// V758: TikTok - Comment seeding (đợt 1) chạy bằng engine v2 trên Desktop. Phương án docs/TIKTOK_COMMENT_SEEDING_PLAN.md mục 4–5.
// Số migration chọn 11/12/2026 (sổ tới V757, không nhánh nào giữ V758); KIỂM LẠI SỔ NGAY TRƯỚC KHI APPLY, trùng thì đổi VERSION rồi sinh lại.
//
// Ba phần, apply đúng thứ tự, mỗi phần một giao dịch:
//   p1 (DDL ngắn): sổ video đã comment private.auto_tiktok_commented_videos (giữ mãi, anh chốt 11/12) + sổ tài khoản đã xét (nguồn tìm tài
//       khoản, đợt 2; dọn sau 90 ngày) private.auto_tiktok_seen_accounts.
//   p2 (hàm): công tắc tổ chức tiktok.campaigns, RPC Desktop đọc / ghi sổ video đã comment (xác thực bằng lease engine), vá thân production
//       của claim (cổng nền tảng tiktok + lượt còn lại) / kết thúc lượt (chạy lại sau N giờ) / dọn lượt bỏ dở / gói quyền / nháp. Kiểm md5
//       pg_get_functiondef trước / sau, giữ chủ sở hữu + quyền.
//   p3 (dữ liệu): 3 setting, loại mẫu nội dung tiktok_comment, mã thao tác tiktok_comment / tiktok_like, loại chiến dịch (is_active = false:
//       Desktop đang phát hành coi nền tảng lạ là Facebook), block + element "[engine] tiktok_*", mã lỗi TT01–TT11 + chính sách.
//
// Thân hàm production đọc chỉ đọc 11/12/2026 ở scripts/fixtures/tiktok/live-20261211/ (md5 khớp production lúc đọc).
// Code block ở scripts/tiktok/blocks (block: *.block.js; script chạy trong trang: page-common.js + *.page.js).
// Chạy: node scripts/build-v758-sql.cjs (ghi 3 migration + 3 bản gỡ). Không sửa tay các file sinh ra.
'use strict'
const crypto = require('node:crypto')
const fs = require('node:fs')
const path = require('node:path')

const ROOT = path.resolve(__dirname, '..')
const LIVE_DIR = path.join(ROOT, 'scripts/fixtures/tiktok/live-20261211')
// Code block đã apply ở V758 đóng băng ở scripts/tiktok/blocks/v758/ (sửa block sau này ở scripts/tiktok/blocks/ rồi viết migration mới, như V781).
const BLOCK_DIR = path.join(ROOT, 'scripts/tiktok/blocks/v758')
const md5 = text => crypto.createHash('md5').update(text, 'utf8').digest('hex')

const VERSION = 'v758'
const V = VERSION.toUpperCase()
const NAMES = {
  p1: `migration_${VERSION}_tiktok_comment_seeding_p1`,
  p2: `migration_${VERSION}_tiktok_comment_seeding_p2`,
  p3: `migration_${VERSION}_tiktok_comment_seeding_p3`,
  r1: `rollback_${VERSION}_tiktok_comment_seeding_p1`,
  r2: `rollback_${VERSION}_tiktok_comment_seeding_p2`,
  r3: `rollback_${VERSION}_tiktok_comment_seeding_p3`
}

const ACTION_ID = 'tiktok_comment_seeding'
const CAMPAIGN_NAME = 'TikTok - Comment seeding'
const ACTION_CODES = { comment: 'tiktok_comment', like: 'tiktok_like' }
const ACTION_NAMES = { comment: 'Comment TikTok', like: 'Thả tim TikTok' }
const SETTINGS = [
  { key: 'tiktok.campaigns', value: JSON.stringify({ organizationIds: [1] }),
    description: 'TikTok - Comment seeding: organizationIds = tổ chức thấy tài khoản TikTok + loại chiến dịch (hoặc "mode": "all"). Desktop đọc lúc đăng nhập; claim kiểm lại mỗi lượt.' },
  { key: 'tiktok.max_comments', value: '20',
    description: 'TikTok - Comment seeding: trần ô "Số video cần comment trên mỗi tài khoản / từ khoá" (như facebook.max_comments).' },
  // Giá trị chờ anh chốt (mục 7 của phương án); 2200 là trần TikTok web đo ở đợt 0.
  { key: 'tiktok.comment_max_chars', value: '2200',
    description: 'TikTok - Comment seeding: độ dài comment tối đa (ký tự) để form hỏi "Sửa giúp / Vẫn lưu" và bộ chạy cắt bớt. TikTok web đếm tới 2200 (đợt 0, 11/12/2026).' }
]

// ---------------------------------------------------------------------------------------------------------------------------------------
// Thân hàm production

/** Chữ ký → [tệp, md5 pg_get_functiondef production 11/12/2026]. */
const LIVE = {
  claim: { sig: 'public.aka_agent_engine_claim_target_v1(jsonb)', file: 'aka_agent_engine_claim_target_v1.sql', md5: '21a050de2ce76b9763191a03ec559dab' },
  finish: { sig: 'public.aka_agent_engine_finish_campaign_v2(bigint,uuid,text)', file: 'aka_agent_engine_finish_campaign_v2.sql', md5: 'e998853516d029ca9edf005e389372e0' },
  closeRun: { sig: 'public.aka_agent_engine_close_run_v1(bigint,text)', file: 'aka_agent_engine_close_run_v1.sql', md5: '4de95bc591469af1b738927e5d853e0d' },
  packages: { sig: 'private.app_access_packages(bigint,text,text)', file: 'private.app_access_packages.sql', md5: '034826d2fd6431883c560f7f82a654bd' },
  drafts: { sig: 'public.aka_agent_campaign_drafts(bigint,bigint,text,text,text,uuid,jsonb)', file: 'aka_agent_campaign_drafts.sql', md5: 'f21afaf32a95ba722947f1749998a61e' },
  ingest: { sig: 'public.aka_agent_ingest_data_group_v186_internal(bigint,bigint,text,bigint,text,jsonb,bigint,text,text,bigint,text,text)',
    file: 'aka_agent_ingest_data_group_v186_internal.sql', md5: 'dc8b8c7fdcba4adce08efbc17e1fb005' },
  repeatConfig: { sig: 'private.aka_agent_campaign_repeat_config(public.auto_campaigns)', file: 'private.aka_agent_campaign_repeat_config.sql',
    md5: 'a2a046f16832e00921734af3182de7b1' },
  groupAdds: { sig: 'private.aka_agent_journey_engine_group_adds(jsonb)', file: 'private.aka_agent_journey_engine_group_adds.sql',
    md5: 'ce93148fdbea8c3cdfd36756665fce09' },
  nonPerson: { sig: 'private.aka_agent_journey_non_person_action(text)', file: 'private.aka_agent_journey_non_person_action.sql',
    md5: 'aaaf5c1035d9649b70c65ee7b5cc6b63' }
}

function readLive(key) {
  const item = LIVE[key]
  const text = fs.readFileSync(path.join(LIVE_DIR, item.file), 'utf8')
  if (md5(text) !== item.md5) throw new Error(`${item.file}: md5 ${md5(text)} khác bản production đã đọc (${item.md5})`)
  return text
}

function patch(text, from, to, label) {
  const n = text.split(from).length - 1
  if (n !== 1) throw new Error(`${label}: cần đúng 1 chỗ, thấy ${n}`)
  return text.replace(from, () => to)
}

// claim: cổng nền tảng tiktok (chỉ Desktop, tổ chức bật tiktok.campaigns), đặt ngay trước bước "bộ cũ còn giữ tài khoản".
const CLAIM_GATE_ANCHOR = `  -- Bộ cũ còn giữ tài khoản (token thao tác) hoặc một chiến dịch của tài khoản (claim token, unit lease):\n`
const CLAIM_GATE = `  -- ${V}: TikTok - Comment seeding (tài khoản TikTok): chỉ Desktop, chỉ tổ chức bật tiktok.campaigns (anh chốt 11/12/2026: bật bằng setting
  -- như Đăng tin BĐS). Kiểm mỗi lần nhận lượt; tắt có hiệu lực ở lần nhận kế tiếp.
  IF lower(btrim(coalesce(a.flatform_type, ''))) = 'tiktok' THEN
    IF v_runtime <> 'desktop' THEN RETURN jsonb_build_object('status', 'runtime_not_owner'); END IF;
    IF NOT public.aka_agent_tiktok_org_enabled(coalesce(c.organization_id, a.organization_id)) THEN
      RETURN jsonb_build_object('status', 'not_enabled');
    END IF;
  END IF;
`
// claim: số lượt còn lại trong ngày / trong khung giờ (như mã web): một data (tài khoản / từ khoá) cho ra nhiều comment, bộ chạy dừng đúng lúc.
const CLAIM_REMAINING_FROM = String.raw`    IF v_code LIKE 'web\_%' AND v_decision->>'decision' = 'allow' AND v_limit IS NOT NULL THEN`
const CLAIM_REMAINING_TO = String.raw`    IF (v_code LIKE 'web\_%' OR v_code LIKE 'tiktok\_%') AND v_decision->>'decision' = 'allow' AND v_limit IS NOT NULL THEN`

// kết thúc lượt: "Chạy lại sau mỗi N giờ" nhận loại TikTok (như Comment seeding Facebook).
const FINISH_FROM = `                         'web_find_data_nhatot', 'web_find_data_batdongsan', 'web_find_data_yellowpages')`
const FINISH_TO = `                         'web_find_data_nhatot', 'web_find_data_batdongsan', 'web_find_data_yellowpages', '${ACTION_ID}')`

// dọn lượt bỏ dở: lượt TikTok chưa ghi dấu "sắp gửi" thì data về hàng đợi kể cả khi đã có kết quả (các comment đã đăng nằm trong sổ video đã
// comment, ghi trước cú bấm Đăng, nên chạy lại không comment trùng). Lượt đang có dấu vẫn đóng "không rõ đã gửi" như mọi loại.
const CLOSE_RUN_FROM = `                 WHERE xc.id = rr.campaign_id AND lower(btrim(coalesce(xa.flatform_type, ''))) = 'web') THEN`
const CLOSE_RUN_TO = `                 WHERE xc.id = rr.campaign_id AND lower(btrim(coalesce(xa.flatform_type, ''))) IN ('web', 'tiktok')) THEN`

// gói quyền dùng app (tổ chức tách quyền app): tài khoản TikTok cần một gói akaAgent bất kỳ còn hạn (như tài khoản Website).
const PACKAGES_FROM = `WHEN 'web' THEN p.product_id IN (3,10,13,16,17,18)`
const PACKAGES_TO = `WHEN 'web' THEN p.product_id IN (3,10,13,16,17,18) WHEN 'tiktok' THEN p.product_id IN (3,10,13,16,17,18)`

// nháp chiến dịch: loại TikTok chèn is_active = false (xem p3), nháp vẫn lưu được khi tổ chức bật tiktok.campaigns.
const DRAFTS_FROM = `        AND (is_active = true OR (flatform_type = 'web' AND public.aka_agent_web_scan_org_enabled(p_organization_id)))) THEN`
const DRAFTS_TO = `        AND (is_active = true OR (flatform_type = 'web' AND public.aka_agent_web_scan_org_enabled(p_organization_id))
          OR (flatform_type = 'tiktok' AND public.aka_agent_tiktok_org_enabled(p_organization_id)))) THEN`

// nạp Nhóm data: nhận dòng TikTok (chủ video đã comment: tài khoản, SĐT / email trong giới thiệu, link video; mục 2.7).
const INGEST_FROM = `            AND NOT (v_platform = 'web' AND v_contact_type = 'phone'))`
const INGEST_TO = `            AND NOT (v_platform = 'web' AND v_contact_type = 'phone')
            -- ${V}: TikTok - Comment seeding đẩy chủ video (tài khoản, SĐT / email trong giới thiệu, link video) vào Nhóm data.
            AND NOT (v_platform = 'tiktok' AND v_contact_type IN ('person', 'phone', 'email', 'campaign_input')))`

// lặp lại sau khi chạy xong: đơn vị phút nhận TikTok (như Comment seeding Facebook).
const REPEAT_FROM = `    IF NOT (c.action_id IN ('facebook_find_data_group', 'facebook_find_data_search', 'facebook_comment_seeding', 'facebook_newsfeed_interaction')`
const REPEAT_TO = `    IF NOT (c.action_id IN ('facebook_find_data_group', 'facebook_find_data_search', 'facebook_comment_seeding', 'facebook_newsfeed_interaction',
                            '${ACTION_ID}')`

// "Sau khi chạy: đưa khách vào nhóm": nhóm loại "TikTok · Tài khoản" nhận chủ video của dòng kết quả TikTok, trước bước loại khách là nhóm.
const GROUP_ADDS_FROM = `    ELSIF e.contact ->> 'targetKind' = 'group' THEN
      v_reason := 'not_person';`
const GROUP_ADDS_TO = `    ELSIF g.type_code = 'tiktok_person' THEN
      -- ${V}: nhóm "TikTok · Tài khoản" chỉ nhận chủ video từ kết quả chiến dịch TikTok - Comment seeding.
      v_fb := private.aka_agent_journey_tiktok_group_row(e.id, g.type_code, g.type_id);
      v_reason := v_fb ->> 'reason';
      v_row := v_fb -> 'row';
` + GROUP_ADDS_FROM

// Quy trình: khách của chiến dịch TikTok là tài khoản TikTok, không gửi Zalo / SMS hay ghi vào chiến dịch gửi tới từng người.
const NON_PERSON_FROM = `'facebook_comment_seeding_post', 'facebook_page_post', 'facebook_timeline_post', 'facebook_newsfeed_interaction'])`
const NON_PERSON_TO = `'facebook_comment_seeding_post', 'facebook_page_post', 'facebook_timeline_post', 'facebook_newsfeed_interaction',
    '${ACTION_ID}'])`

const live = Object.fromEntries(Object.keys(LIVE).map(key => [key, readLive(key)]))
const next = {
  claim: patch(patch(live.claim, CLAIM_GATE_ANCHOR, CLAIM_GATE + CLAIM_GATE_ANCHOR, 'claim: cổng tiktok'),
    CLAIM_REMAINING_FROM, CLAIM_REMAINING_TO, 'claim: lượt còn lại'),
  finish: patch(live.finish, FINISH_FROM, FINISH_TO, 'finish: chạy lại sau N giờ'),
  closeRun: patch(live.closeRun, CLOSE_RUN_FROM, CLOSE_RUN_TO, 'closeRun: lượt tiktok về hàng đợi'),
  packages: patch(live.packages, PACKAGES_FROM, PACKAGES_TO, 'packages: nền tảng tiktok'),
  drafts: patch(live.drafts, DRAFTS_FROM, DRAFTS_TO, 'drafts: loại chiến dịch tiktok'),
  ingest: patch(live.ingest, INGEST_FROM, INGEST_TO, 'ingest: dòng tiktok'),
  repeatConfig: patch(live.repeatConfig, REPEAT_FROM, REPEAT_TO, 'repeatConfig: phút cho tiktok'),
  groupAdds: patch(live.groupAdds, GROUP_ADDS_FROM, GROUP_ADDS_TO, 'groupAdds: nhóm tiktok_person'),
  nonPerson: patch(live.nonPerson, NON_PERSON_FROM, NON_PERSON_TO, 'nonPerson: tiktok')
}
const NEXT_MD5 = Object.fromEntries(Object.entries(next).map(([key, text]) => [key, md5(text)]))

// ---------------------------------------------------------------------------------------------------------------------------------------
// Block + element

const stripComments = text => text.split('\n').filter(line => !/^\s*\/\//.test(line)).join('\n')
const COMMON = stripComments(fs.readFileSync(path.join(BLOCK_DIR, 'page-common.js'), 'utf8'))
const pageScript = name => JSON.stringify(COMMON + '\n' + stripComments(fs.readFileSync(path.join(BLOCK_DIR, `${name}.page.js`), 'utf8')))
const BLOCK_COMMON = stripComments(fs.readFileSync(path.join(BLOCK_DIR, 'block-common.js'), 'utf8'))

const BLOCKS = [
  { name: '[engine] tiktok_profile_videos', file: 'profile-videos', pages: { SCRIPT: 'profile' }, icon: 'User',
    description: 'Mở trang một tài khoản TikTok, đọc thông tin chủ tài khoản và lưới video mới nhất (chỉ đọc).' },
  { name: '[engine] tiktok_search_videos', file: 'search-videos', pages: { SCRIPT: 'search' }, icon: 'Search',
    description: 'Tìm video TikTok theo từ khoá và đọc các thẻ video (chỉ đọc).' },
  { name: '[engine] tiktok_like_video', file: 'like-video', pages: { SCRIPT: 'like', RESULT: 'like-result' }, icon: 'Heart',
    description: 'Thả tim video TikTok đang mở (bỏ qua nếu đã thả tim), chờ phản hồi của TikTok.' },
  { name: '[engine] tiktok_search_accounts', file: 'search-accounts', pages: { SCRIPT: 'search-users' }, icon: 'Users',
    description: 'Tìm tài khoản TikTok theo từ khoá và đọc các thẻ tài khoản (chỉ đọc).' },
  { name: '[engine] tiktok_open_video', file: 'open-video', pages: { SCRIPT: 'video' }, icon: 'Video',
    description: 'Mở trang một video TikTok, đọc caption, thời điểm đăng, trạng thái comment và chủ video (chỉ đọc).' },
  { name: '[engine] tiktok_comment_type', file: 'comment-type', pages: { SCRIPT: 'comment-open', READ: 'comment-read' }, icon: 'MessageSquare',
    description: 'Mở khung comment của video đang xem và gõ nội dung (chưa bấm Đăng).' },
  { name: '[engine] tiktok_comment_submit', file: 'comment-submit', pages: { SCRIPT: 'comment-submit', RESULT: 'comment-result' }, icon: 'Send',
    description: 'Bấm Đăng comment đã gõ và chờ TikTok trả lời (một lượt "Comment TikTok"). Chỉ chạy sau khi bộ chạy đã ghi dấu "sắp gửi".' }
]
for (const block of BLOCKS) {
  let code = fs.readFileSync(path.join(BLOCK_DIR, `${block.file}.block.js`), 'utf8')
  code = `// Sinh từ scripts/tiktok/blocks/${block.file}.block.js (+ block-common.js, ${Object.values(block.pages).map(p => `${p}.page.js`).join(', ')}), không sửa tay trong DB.\n`
    + BLOCK_COMMON + '\n' + code
  for (const [slot, page] of Object.entries(block.pages)) code = code.split(`__PAGE_${slot}__`).join(pageScript(page))
  if (/__PAGE_[A-Z]+__/.test(code)) throw new Error(`${block.name}: còn chỗ giữ chỗ script trang`)
  if (code.includes('$ttblock$')) throw new Error(`${block.name}: code chứa thẻ dollar-quote`)
  block.code = code
  block.md5 = md5(code)
}

const ELEMENTS = [
  { name: 'tiktok_captcha', xpath: `//*[@id='captcha-verify-container' or @id='captcha-verify-container-main-page' or contains(@class,'captcha-verify') or contains(@class,'captcha_verify')] | //iframe[contains(@src,'captcha')]`,
    description: 'TikTok: khung xác minh / captcha' },
  { name: 'tiktok_comment_icon', xpath: `//*[@data-e2e='comment-icon']`, description: 'TikTok: nút mở khung comment cạnh video' },
  { name: 'tiktok_comment_editor', xpath: `//*[@data-e2e='comment-input']//*[@contenteditable='true']`, description: 'TikTok: ô nhập comment (Draft.js)' },
  { name: 'tiktok_comment_post', xpath: `//*[@data-e2e='comment-post']`, description: 'TikTok: nút Đăng comment' },
  { name: 'tiktok_profile_video_item', xpath: `//*[@data-e2e='user-post-item']`, description: 'TikTok: ô video ở lưới trang tài khoản' },
  { name: 'tiktok_search_video_item', xpath: `//*[@data-e2e='search_video-item']`, description: 'TikTok: thẻ video ở trang tìm video' },
  { name: 'tiktok_like_icon', xpath: `//*[@data-e2e='like-icon']`, description: 'TikTok: nút thả tim cạnh video' },
  { name: 'tiktok_search_user_results', xpath: `//*[@data-e2e='search-user-results']`, description: 'TikTok: khung kết quả ở trang tìm tài khoản' }
]

// ---------------------------------------------------------------------------------------------------------------------------------------
// Mã lỗi + chính sách (cách xử lý anh duyệt 11/12/2026, mục 4.2; câu cho khách anh duyệt từng câu 11/12/2026, mục 5.3)

const lockComment = [ACTION_CODES.comment]
const ERRORS = [
  { code: 'err_tiktok_challenge', public: 'TT01', cls: 'auth', name: 'TikTok yêu cầu giải captcha',
    title: 'TikTok yêu cầu giải captcha để xác minh tài khoản', help: 'Mở trình duyệt của tài khoản, giải captcha trên TikTok rồi bấm Kiểm tra đăng nhập',
    policy: { detail_mode: 'suppress', quota_effect: 'no_count', target_streak_effect: 'ignore', target_effect: 'requeue', remaining_steps: 'skip',
      run_effect: 'stop_account', pace_mode: 'none', campaign_effect: 'none', login_effect: 'checkpoint' },
    description: 'Trang xác minh / captcha: tài khoản sang "checkpoint", data về hàng đợi, mọi chiến dịch của tài khoản chờ (như FB04).' },
  { code: 'err_tiktok_logged_out', public: 'TT02', cls: 'auth', name: 'Tài khoản TikTok bị đăng xuất',
    title: 'Tài khoản TikTok đã bị đăng xuất', help: 'Mở trình duyệt của tài khoản và đăng nhập lại TikTok',
    policy: { detail_mode: 'suppress', quota_effect: 'no_count', target_streak_effect: 'ignore', target_effect: 'requeue', remaining_steps: 'skip',
      run_effect: 'stop_account', pace_mode: 'none', campaign_effect: 'none', login_effect: 'logged_out' },
    description: 'Phiên TikTok hết / chưa đăng nhập: hạ tài khoản "chưa đăng nhập", data về hàng đợi (như FB43).' },
  { code: 'err_tiktok_comment_rate_limited', public: 'TT03', cls: 'account_restricted', name: 'TikTok báo bình luận quá nhanh',
    title: 'TikTok báo tài khoản bình luận quá nhanh', help: null,
    policy: { detail_mode: 'suppress', quota_effect: 'no_count', target_streak_effect: 'ignore', target_effect: 'requeue', remaining_steps: 'skip',
      run_effect: 'end_unit', pace_mode: 'none', campaign_effect: 'none', lock: lockComment, lock_minutes: 1440 },
    description: 'Bình luận quá nhanh / bị chặn comment tạm thời: khoá "Comment TikTok" của tài khoản 24 giờ, data về hàng đợi.' },
  { code: 'err_tiktok_target_not_found', public: 'TT05', cls: 'target_permanent', name: 'Tài khoản / video TikTok không còn',
    title: 'Tài khoản TikTok không tồn tại hoặc đang để riêng tư', help: null, detailStatus: 'không tồn tại', statusCode: 'campaign_detail_not_found',
    policy: { detail_mode: 'write', quota_effect: 'no_count', target_streak_effect: 'ignore', target_effect: 'complete', remaining_steps: 'skip',
      run_effect: 'continue', pace_mode: 'none', campaign_effect: 'none' },
    description: 'Tài khoản trong danh sách không còn / riêng tư: data hoàn thành "không tồn tại", không tính lượt.' },
  { code: 'err_tiktok_comment_restricted', public: 'TT06', cls: 'account_restricted', name: 'Tài khoản TikTok bị hạn chế bình luận',
    title: 'TikTok đang hạn chế tài khoản bình luận', help: null,
    policy: { detail_mode: 'suppress', quota_effect: 'no_count', target_streak_effect: 'ignore', target_effect: 'requeue', remaining_steps: 'skip',
      run_effect: 'end_unit', pace_mode: 'none', campaign_effect: 'none', lock: lockComment, lock_minutes: 1440 },
    description: 'Tài khoản bị hạn chế comment: khoá "Comment TikTok" 24 giờ, data về hàng đợi, hết khoá tự chạy tiếp (anh chốt 11/12).' },
  { code: 'err_tiktok_comment_box_not_found', public: 'TT07', cls: 'ui_changed', name: 'Không thấy ô comment TikTok',
    title: 'Không thấy ô bình luận dưới video', help: null, detailStatus: 'thất bại', statusCode: 'campaign_detail_failed',
    policy: { detail_mode: 'write', quota_effect: 'no_count', target_streak_effect: 'increment', streak_threshold: 4, target_effect: 'complete',
      remaining_steps: 'skip', run_effect: 'continue', pace_mode: 'full', campaign_effect: 'pause' },
    description: 'Không thấy nút / ô comment / nút Đăng, hoặc gõ không vào: thất bại, 4 lần liền thì tạm dừng chiến dịch (như FB41).' },
  { code: 'err_tiktok_comment_unknown', public: 'TT08', cls: 'unknown_delivery', name: 'Không xác nhận được comment TikTok',
    title: 'Chưa xác nhận được comment đã lên video này, không comment lại để tránh trùng', help: null, detailStatus: 'thất bại', statusCode: 'campaign_detail_failed',
    policy: { detail_mode: 'write', quota_effect: 'count_if_committed', target_streak_effect: 'ignore', target_effect: 'complete', remaining_steps: 'skip',
      run_effect: 'continue', pace_mode: 'full', campaign_effect: 'none' },
    description: 'Đã bấm Đăng mà không thấy TikTok trả lời: không rõ đã gửi, không gửi lại (video đã vào sổ trước cú bấm).' },
  { code: 'err_tiktok_comment_rejected', public: 'TT09', cls: 'target_temporary', name: 'TikTok từ chối comment',
    title: 'TikTok từ chối comment này', help: null, detailStatus: 'thất bại', statusCode: 'campaign_detail_failed',
    policy: { detail_mode: 'write', quota_effect: 'no_count', target_streak_effect: 'increment', streak_threshold: 4, target_effect: 'complete',
      remaining_steps: 'skip', run_effect: 'continue', pace_mode: 'full', campaign_effect: 'pause' },
    description: 'TikTok trả lỗi cho lệnh đăng comment (không phải bình luận quá nhanh / bị hạn chế): thất bại, 4 lần liền thì tạm dừng chiến dịch.' },
  { code: 'err_tiktok_page_error', public: 'TT10', cls: 'transient', name: 'TikTok không tải được trang',
    title: 'TikTok không tải được trang', help: null,
    policy: { detail_mode: 'suppress', quota_effect: 'no_count', target_streak_effect: 'ignore', target_effect: 'requeue', remaining_steps: 'skip',
      run_effect: 'end_unit', pace_mode: 'none', campaign_effect: 'none', lock: lockComment, lock_minutes: 60 },
    description: 'Trang trả "Đã xảy ra lỗi" / trống: data về hàng đợi, khoá "Comment TikTok" 60 phút.' },
  { code: 'err_tiktok_no_video', public: 'TT11', cls: 'target_temporary', name: 'Không có video phù hợp',
    title: 'Không có video mới phù hợp để comment', help: null,
    policy: { detail_mode: 'suppress', quota_effect: 'no_count', target_streak_effect: 'ignore', target_effect: 'complete', remaining_steps: 'skip',
      run_effect: 'continue', pace_mode: 'none', campaign_effect: 'none' },
    description: 'Data không có video nào hợp điều kiện (đã comment hết, quá số ngày, tắt comment…): data hoàn thành, không ghi dòng, không tính lượt.' },
  { code: 'err_tiktok_like_failed', public: 'TT12', cls: 'target_temporary', name: 'Không thả tim được video TikTok',
    title: 'Không thả tim được video này', help: null, detailStatus: 'thất bại', statusCode: 'campaign_detail_failed',
    policy: { detail_mode: 'write', quota_effect: 'no_count', target_streak_effect: 'ignore', target_effect: 'complete', remaining_steps: 'continue',
      run_effect: 'continue', pace_mode: 'none', campaign_effect: 'none' },
    description: 'TikTok từ chối thả tim / không thấy nút thả tim: dòng "Thả tim TikTok" thất bại, comment vẫn chạy tiếp, không tính lượt.' },
  { code: 'err_tiktok_like_unknown', public: 'TT13', cls: 'unknown_delivery', name: 'Không xác nhận được thả tim TikTok',
    title: 'Chưa xác nhận được đã thả tim video này', help: null, detailStatus: 'thất bại', statusCode: 'campaign_detail_failed',
    policy: { detail_mode: 'write', quota_effect: 'count_if_committed', target_streak_effect: 'ignore', target_effect: 'complete', remaining_steps: 'continue',
      run_effect: 'continue', pace_mode: 'none', campaign_effect: 'none' },
    description: 'Đã bấm thả tim mà không thấy TikTok trả lời: không rõ đã thả, không bấm lại; comment vẫn chạy tiếp.' }
]

// ---------------------------------------------------------------------------------------------------------------------------------------
// SQL

const q = value => value === null || value === undefined ? 'NULL' : `'${String(value).replace(/'/g, "''")}'`
const ledgerGuard = part => `  IF to_regclass('supabase_migrations.schema_migrations') IS NOT NULL THEN
    IF EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE name = '${NAMES[part]}') THEN
      RAISE EXCEPTION '${V} ${part} đã có trong sổ migration, không chạy lại';
    END IF;
  END IF;`
const header = (title, lines) => `-- ${V} ${title}. SINH TỪ scripts/build-${VERSION}-sql.cjs, không sửa tay.
${lines.map(line => `-- ${line}`).join('\n')}
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '120s';
`
const TABLES = ['private.auto_tiktok_commented_videos', 'private.auto_tiktok_seen_accounts']

// ----- p1
const P1 = header('p1: sổ video đã comment / tài khoản đã xét của TikTok - Comment seeding', [
  'Chỉ tạo bảng mới trong schema private (PostgREST không thấy, không nạp lại schema API). Gỡ: ' + NAMES.r1 + '.sql (chỉ khi chưa apply p2).'
]) + `
DO $pre$
BEGIN
${ledgerGuard('p1')}
  IF ${TABLES.map(t => `to_regclass('${t}') IS NOT NULL`).join(' OR ')} THEN
    RAISE EXCEPTION '${V} p1: đã có bảng TikTok (lần chạy trước để lại?)';
  END IF;
END $pre$;

-- Video đã comment theo chiến dịch + tài khoản TikTok của khách (anh chốt 11/12/2026: trong một chiến dịch một tài khoản không comment lại
-- video đã comment; giữ mãi). Ghi ngay trước cú bấm Đăng, nên dọn lượt bỏ dở trả data về hàng đợi mà không comment trùng.
CREATE TABLE private.auto_tiktok_commented_videos (
  campaign_id bigint NOT NULL,
  account_id bigint NOT NULL,
  video_id text NOT NULL CHECK (video_id ~ '^[0-9]{8,25}$'),
  video_url text CHECK (video_url IS NULL OR length(video_url) <= 300),
  target_run_id bigint,
  commented_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (campaign_id, account_id, video_id)
);

-- Tài khoản TikTok đã xét theo chiến dịch + tài khoản của khách (nguồn "tìm tài khoản theo từ khoá", đợt 2; giữ 90 ngày, anh chốt 11/12/2026).
CREATE TABLE private.auto_tiktok_seen_accounts (
  campaign_id bigint NOT NULL,
  account_id bigint NOT NULL,
  username text NOT NULL CHECK (username ~ '^[a-z0-9_.]{2,24}$'),
  seen_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (campaign_id, account_id, username)
);
CREATE INDEX idx_auto_tiktok_seen_accounts_seen_at ON private.auto_tiktok_seen_accounts (seen_at);

ALTER TABLE private.auto_tiktok_commented_videos ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.auto_tiktok_seen_accounts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE ${TABLES.join(', ')} FROM PUBLIC;
DO $grants$
DECLARE r text;
BEGIN
  FOREACH r IN ARRAY ARRAY['anon', 'authenticated', 'service_role', 'aka_agent_desktop', 'aka_agent_chat_api'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
      EXECUTE format('REVOKE ALL ON TABLE ${TABLES.join(', ')} FROM %I', r);
    END IF;
  END LOOP;
END $grants$;

COMMIT;
`
const R1 = `-- Gỡ ${V} p1: xoá hai bảng TikTok. SINH TỪ scripts/build-${VERSION}-sql.cjs. Chỉ chạy sau khi đã gỡ p2.
BEGIN;
SET LOCAL lock_timeout = '3s';
DO $pre$
BEGIN
  IF to_regprocedure('public.aka_agent_tiktok_org_enabled(bigint)') IS NOT NULL THEN
    RAISE EXCEPTION 'Gỡ ${V} p1: còn hàm của p2, gỡ p2 trước';
  END IF;
END $pre$;
DROP TABLE IF EXISTS private.auto_tiktok_commented_videos;
DROP TABLE IF EXISTS private.auto_tiktok_seen_accounts;
COMMIT;
`

// ----- p2
const RUN_AUTH = `  SELECT * INTO r FROM public.auto_engine_target_runs WHERE id = p_target_run_id;
  IF NOT FOUND OR r.completed_at IS NOT NULL THEN RETURN jsonb_build_object('ok', false, 'reason', 'run_closed'); END IF;
  IF r.lease_token IS DISTINCT FROM p_lease_token OR NOT EXISTS (
       SELECT 1 FROM public.auto_engine_leases l WHERE l.account_id = r.account_id AND l.lease_token = p_lease_token AND l.expires_at > clock_timestamp()) THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'ownership_lost');
  END IF;`
const NEW_FUNCTIONS = `-- Tổ chức có bật TikTok - Comment seeding không (tiktok.campaigns: {"mode": "all"} hoặc {"organizationIds": [...]}).
CREATE FUNCTION public.aka_agent_tiktok_org_enabled(p_organization_id bigint)
 RETURNS boolean
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_raw text;
  v jsonb;
BEGIN
  IF p_organization_id IS NULL THEN RETURN false; END IF;
  SELECT s.value INTO v_raw FROM public.auto_system_settings s WHERE s.key = 'tiktok.campaigns' AND s.is_active LIMIT 1;
  IF v_raw IS NULL OR NOT pg_input_is_valid(v_raw, 'jsonb') THEN RETURN false; END IF;
  v := v_raw::jsonb;
  IF jsonb_typeof(v) IS DISTINCT FROM 'object' THEN RETURN false; END IF;
  IF v->>'mode' = 'all' THEN RETURN true; END IF;
  IF jsonb_typeof(v->'organizationIds') = 'array' THEN
    RETURN EXISTS (SELECT 1 FROM jsonb_array_elements(v->'organizationIds') e
                    WHERE jsonb_typeof(e.value) IN ('number', 'string') AND (e.value #>> '{}') = p_organization_id::text);
  END IF;
  RETURN false;
END $function$;

-- Desktop (bộ chạy TikTok): trong các mã video vừa đọc, video nào tài khoản của lượt đã comment trong chiến dịch này. Xác thực bằng lease engine.
CREATE FUNCTION public.aka_agent_tiktok_commented_v1(p_target_run_id bigint, p_lease_token uuid, p_video_ids text[])
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
 SET statement_timeout TO '10s'
AS $function$
DECLARE
  r public.auto_engine_target_runs%ROWTYPE;
  v_ids text[];
BEGIN
${RUN_AUTH}
  SELECT coalesce(array_agg(DISTINCT k), '{}') INTO v_ids FROM unnest(coalesce(p_video_ids, '{}'::text[])) k WHERE k ~ '^[0-9]{8,25}$';
  IF cardinality(v_ids) > 500 THEN RETURN jsonb_build_object('ok', false, 'reason', 'too_many_ids'); END IF;
  RETURN jsonb_build_object('ok', true,
    'commented', coalesce((SELECT jsonb_agg(v.video_id ORDER BY v.video_id) FROM private.auto_tiktok_commented_videos v
                            WHERE v.campaign_id = r.campaign_id AND v.account_id = r.account_id AND v.video_id = ANY (v_ids)), '[]'::jsonb));
END $function$;

-- Desktop: ghi video vào sổ "đã comment" ngay trước cú bấm Đăng (sau dấu "sắp gửi"). Ghi lại cùng video thì không đổi gì.
CREATE FUNCTION public.aka_agent_tiktok_comment_mark_v1(p_target_run_id bigint, p_lease_token uuid, p_video_id text, p_video_url text)
 RETURNS jsonb
 LANGUAGE plpgsql
 VOLATILE SECURITY DEFINER
 SET search_path TO ''
 SET statement_timeout TO '10s'
AS $function$
DECLARE
  r public.auto_engine_target_runs%ROWTYPE;
  v_inserted integer;
BEGIN
  IF p_video_id IS NULL OR p_video_id !~ '^[0-9]{8,25}$' THEN RETURN jsonb_build_object('ok', false, 'reason', 'invalid_video'); END IF;
${RUN_AUTH}
  INSERT INTO private.auto_tiktok_commented_videos (campaign_id, account_id, video_id, video_url, target_run_id)
  VALUES (r.campaign_id, r.account_id, p_video_id, CASE WHEN length(coalesce(p_video_url, '')) BETWEEN 1 AND 300 THEN p_video_url END, r.id)
  ON CONFLICT (campaign_id, account_id, video_id) DO NOTHING;
  GET DIAGNOSTICS v_inserted = ROW_COUNT;
  RETURN jsonb_build_object('ok', true, 'inserted', v_inserted > 0);
END $function$;

-- Desktop (nguồn "tìm tài khoản theo từ khoá"): trong các tài khoản vừa tìm được, tài khoản nào tài khoản của lượt đã xét trong chiến dịch này
-- trong 90 ngày (anh chốt 11/12/2026). Xác thực bằng lease engine.
CREATE FUNCTION public.aka_agent_tiktok_seen_accounts_v1(p_target_run_id bigint, p_lease_token uuid, p_usernames text[])
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
 SET statement_timeout TO '10s'
AS $function$
DECLARE
  r public.auto_engine_target_runs%ROWTYPE;
  v_names text[];
BEGIN
${RUN_AUTH}
  SELECT coalesce(array_agg(DISTINCT k), '{}') INTO v_names FROM unnest(coalesce(p_usernames, '{}'::text[])) k WHERE k ~ '^[a-z0-9_.]{2,24}$';
  IF cardinality(v_names) > 200 THEN RETURN jsonb_build_object('ok', false, 'reason', 'too_many_ids'); END IF;
  RETURN jsonb_build_object('ok', true,
    'seen', coalesce((SELECT jsonb_agg(s.username ORDER BY s.username) FROM private.auto_tiktok_seen_accounts s
                       WHERE s.campaign_id = r.campaign_id AND s.account_id = r.account_id AND s.username = ANY (v_names)
                         AND s.seen_at > clock_timestamp() - interval '90 days'), '[]'::jsonb));
END $function$;

-- Desktop: ghi tài khoản vào sổ "đã xét" sau khi xét xong (kể cả không có video hợp điều kiện); xét lại sau 90 ngày thì làm mới mốc.
CREATE FUNCTION public.aka_agent_tiktok_seen_account_mark_v1(p_target_run_id bigint, p_lease_token uuid, p_username text)
 RETURNS jsonb
 LANGUAGE plpgsql
 VOLATILE SECURITY DEFINER
 SET search_path TO ''
 SET statement_timeout TO '10s'
AS $function$
DECLARE
  r public.auto_engine_target_runs%ROWTYPE;
BEGIN
  IF p_username IS NULL OR p_username !~ '^[a-z0-9_.]{2,24}$' THEN RETURN jsonb_build_object('ok', false, 'reason', 'invalid_username'); END IF;
${RUN_AUTH}
  INSERT INTO private.auto_tiktok_seen_accounts (campaign_id, account_id, username)
  VALUES (r.campaign_id, r.account_id, p_username)
  ON CONFLICT (campaign_id, account_id, username) DO UPDATE SET seen_at = clock_timestamp();
  RETURN jsonb_build_object('ok', true);
END $function$;

-- Dọn sổ tài khoản đã xét quá 90 ngày (mỗi lượt tối đa 20.000 dòng). Sổ video đã comment giữ mãi.
CREATE FUNCTION public.aka_agent_tiktok_retention_v1()
 RETURNS jsonb
 LANGUAGE plpgsql
 VOLATILE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_seen integer;
BEGIN
  DELETE FROM private.auto_tiktok_seen_accounts s WHERE (s.campaign_id, s.account_id, s.username) IN (
    SELECT x.campaign_id, x.account_id, x.username FROM private.auto_tiktok_seen_accounts x WHERE x.seen_at < clock_timestamp() - interval '90 days' LIMIT 20000);
  GET DIAGNOSTICS v_seen = ROW_COUNT;
  RETURN jsonb_build_object('seenAccounts', v_seen);
END $function$;

-- "Sau khi chạy: đưa khách vào nhóm" của TikTok - Comment seeding: dòng Nhóm data "TikTok · Tài khoản" cho một khách của quy trình (chủ video
-- của dòng kết quả; dòng không ghi chủ video thì lấy tài khoản trong danh sách nếu data là @username). Như dòng Facebook (V627).
CREATE FUNCTION private.aka_agent_journey_tiktok_group_row(p_enrollment_id bigint, p_type_code text, p_type_id bigint)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  e public.auto_journey_enrollments%ROWTYPE;
  v_action text;
  v_uid text;
  v_account bigint;
  v_name text;
BEGIN
  IF p_type_code IS DISTINCT FROM 'tiktok_person' THEN
    RETURN jsonb_build_object('reason', 'group_type');
  END IF;
  SELECT * INTO e FROM public.auto_journey_enrollments WHERE id = p_enrollment_id;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('reason', 'invalid');
  END IF;
  IF e.source_kind IS DISTINCT FROM 'campaign_result' OR e.source_campaign_id IS NULL OR e.source_ref IS NULL THEN
    RETURN jsonb_build_object('reason', 'group_type');
  END IF;
  SELECT c.action_id INTO v_action FROM public.auto_campaigns c
  WHERE c.id = e.source_campaign_id AND c.staff_id = e.staff_id AND c.organization_id = e.organization_id;
  IF v_action IS DISTINCT FROM '${ACTION_ID}' THEN
    RETURN jsonb_build_object('reason', 'group_type');
  END IF;
  SELECT lower(ltrim(btrim(coalesce(nullif(btrim(d.data #>> '{tiktok,owner}'), ''),
           CASE WHEN btrim(coalesce(i.uid, '')) LIKE '@%' THEN btrim(i.uid) END, '')), '@')),
         d.account_id,
         nullif(btrim(coalesce(nullif(d.data #>> '{tiktok,author,nickname}', ''), d.data #>> '{tiktok,ownerName}', '')), '')
  INTO v_uid, v_account, v_name
  FROM public.auto_campaign_details d LEFT JOIN public.auto_campaign_input_data i ON i.id = d.input_data_id
  WHERE d.id = e.source_ref AND d.campaign_id = e.source_campaign_id;
  IF v_uid IS NULL OR v_uid !~ '^[a-z0-9_.]{2,24}$' THEN
    RETURN jsonb_build_object('reason', 'no_target');
  END IF;
  -- Tài khoản không còn của nhân viên: nạp không kèm tài khoản (hàm nạp coi dòng có tài khoản lạ là không hợp lệ).
  IF v_account IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.auto_accounts a
      WHERE a.id = v_account AND a.staff_id = e.staff_id AND (a.organization_id IS NULL OR a.organization_id = e.organization_id)) THEN
    v_account := NULL;
  END IF;
  RETURN jsonb_build_object('row', jsonb_strip_nulls(jsonb_build_object(
    'contact_type', 'person', 'flatform_type', 'tiktok', 'uid', '@' || v_uid, 'url', 'https://www.tiktok.com/@' || v_uid,
    'name', coalesce(v_name, '@' || v_uid), 'source_account_id', v_account,
    'info1', e.contact ->> 'info1', 'info2', e.contact ->> 'info2', 'info3', e.contact ->> 'info3',
    'info4', e.contact ->> 'info4', 'info5', e.contact ->> 'info5')));
END $function$;
`

const NEW_SIGS = [
  'public.aka_agent_tiktok_org_enabled(bigint)',
  'public.aka_agent_tiktok_commented_v1(bigint,uuid,text[])',
  'public.aka_agent_tiktok_comment_mark_v1(bigint,uuid,text,text)',
  'public.aka_agent_tiktok_seen_accounts_v1(bigint,uuid,text[])',
  'public.aka_agent_tiktok_seen_account_mark_v1(bigint,uuid,text)',
  'public.aka_agent_tiktok_retention_v1()',
  'private.aka_agent_journey_tiktok_group_row(bigint,text,bigint)'
]
const DESKTOP_SIGS = NEW_SIGS.slice(1, 5)
const PATCH_ORDER = ['claim', 'finish', 'closeRun', 'packages', 'drafts', 'ingest', 'repeatConfig', 'groupAdds', 'nonPerson']

const preflightPatched = (from, labelPrefix) => PATCH_ORDER.map(key => `  v_oid := to_regprocedure('${LIVE[key].sig}');
  IF v_oid IS NULL THEN RAISE EXCEPTION '${labelPrefix}: không có ${LIVE[key].sig}'; END IF;
  IF md5(pg_get_functiondef(v_oid)) IS DISTINCT FROM '${from[key]}' THEN
    RAISE EXCEPTION '${labelPrefix}: ${key} khác bản đã đọc (%)', md5(pg_get_functiondef(v_oid));
  END IF;
  SELECT coalesce(p.proacl::text, '') || '|' || pg_get_userbyid(p.proowner) INTO v_acl FROM pg_catalog.pg_proc p WHERE p.oid = v_oid;
  PERFORM set_config('aka.${VERSION}_acl_${key}', v_acl, true);`).join('\n')
const postflightPatched = (to, labelPrefix) => PATCH_ORDER.map(key => `  v_oid := '${LIVE[key].sig}'::regprocedure;
  IF md5(pg_get_functiondef(v_oid)) IS DISTINCT FROM '${to[key]}' THEN
    RAISE EXCEPTION '${labelPrefix} postflight: ${key} %', md5(pg_get_functiondef(v_oid));
  END IF;
  SELECT coalesce(p.proacl::text, '') || '|' || pg_get_userbyid(p.proowner) INTO v_acl FROM pg_catalog.pg_proc p WHERE p.oid = v_oid;
  IF v_acl IS DISTINCT FROM current_setting('aka.${VERSION}_acl_${key}', true) THEN RAISE EXCEPTION '${labelPrefix} postflight: quyền / chủ sở hữu ${key} bị đổi'; END IF;`).join('\n')

const LIVE_MD5 = Object.fromEntries(PATCH_ORDER.map(key => [key, LIVE[key].md5]))

const P2 = header('p2: hàm TikTok + vá claim / kết thúc lượt / dọn lượt bỏ dở / gói quyền / nháp', [
  'Nguồn = pg_get_functiondef production 11/12/2026 (md5 trước → sau):',
  ...PATCH_ORDER.map(key => `  ${key}: ${LIVE_MD5[key]} → ${NEXT_MD5[key]}`),
  'Đổi thân claim nên PostgREST nạp lại schema: apply ngoài giờ làm việc. Gỡ: ' + NAMES.r2 + '.sql.'
]) + `
DO $pre$
DECLARE v_oid oid; v_acl text;
BEGIN
${ledgerGuard('p2')}
  IF ${TABLES.map(t => `to_regclass('${t}') IS NULL`).join(' OR ')} THEN RAISE EXCEPTION '${V} p2: chưa apply p1'; END IF;
  IF to_regprocedure('public.aka_agent_tiktok_org_enabled(bigint)') IS NOT NULL THEN RAISE EXCEPTION '${V} p2 đã chạy'; END IF;
${preflightPatched(LIVE_MD5, `${V} p2`)}
END $pre$;

${NEW_FUNCTIONS}
${PATCH_ORDER.map(key => next[key] + ';').join('\n\n')}

REVOKE ALL ON FUNCTION ${NEW_SIGS.join(', ')} FROM PUBLIC;
DO $grants$
DECLARE r text;
BEGIN
  FOREACH r IN ARRAY ARRAY['anon', 'authenticated', 'aka_agent_chat_api'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
      EXECUTE format('REVOKE ALL ON FUNCTION ${NEW_SIGS.join(', ')} FROM %I', r);
    END IF;
  END LOOP;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'aka_agent_desktop') THEN
    GRANT EXECUTE ON FUNCTION ${DESKTOP_SIGS.join(', ')} TO aka_agent_desktop;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
    GRANT EXECUTE ON FUNCTION ${DESKTOP_SIGS.join(', ')} TO service_role;
  END IF;
  -- Dọn mỗi ngày 02:47 giờ VN (19:47 UTC), ngoài giờ cao điểm.
  IF to_regclass('cron.job') IS NOT NULL THEN
    PERFORM cron.schedule('aka-agent-tiktok-retention', '47 19 * * *', 'SELECT public.aka_agent_tiktok_retention_v1()');
  END IF;
END $grants$;

DO $post$
DECLARE v_oid oid; v_acl text;
BEGIN
${postflightPatched(NEXT_MD5, `${V} p2`)}
END $post$;

COMMIT;
`
const R2 = `-- Gỡ ${V} p2: trả claim / kết thúc lượt / dọn lượt bỏ dở / gói quyền / nháp về bản production 11/12/2026 và xoá hàm TikTok.
-- SINH TỪ scripts/build-${VERSION}-sql.cjs. Gỡ p3 trước.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '120s';

DO $pre$
DECLARE v_oid oid; v_acl text;
BEGIN
  IF EXISTS (SELECT 1 FROM public.auto_campaign_actions WHERE id = '${ACTION_ID}') THEN
    RAISE EXCEPTION 'Gỡ ${V} p2: còn loại chiến dịch TikTok, gỡ p3 trước';
  END IF;
${preflightPatched(NEXT_MD5, `Gỡ ${V} p2`)}
END $pre$;

${PATCH_ORDER.map(key => live[key] + ';').join('\n\n')}

DO $cron$
BEGIN
  IF to_regclass('cron.job') IS NOT NULL THEN
    IF EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'aka-agent-tiktok-retention') THEN
      PERFORM cron.unschedule('aka-agent-tiktok-retention');
    END IF;
  END IF;
END $cron$;
DROP FUNCTION private.aka_agent_journey_tiktok_group_row(bigint,text,bigint);
DROP FUNCTION public.aka_agent_tiktok_retention_v1();
DROP FUNCTION public.aka_agent_tiktok_seen_account_mark_v1(bigint,uuid,text);
DROP FUNCTION public.aka_agent_tiktok_seen_accounts_v1(bigint,uuid,text[]);
DROP FUNCTION public.aka_agent_tiktok_comment_mark_v1(bigint,uuid,text,text);
DROP FUNCTION public.aka_agent_tiktok_commented_v1(bigint,uuid,text[]);
DROP FUNCTION public.aka_agent_tiktok_org_enabled(bigint);

DO $post$
DECLARE v_oid oid; v_acl text;
BEGIN
${postflightPatched(LIVE_MD5, `Gỡ ${V} p2`)}
END $post$;

COMMIT;
`

// ----- p3
const errorRows = ERRORS.map(e => `  (${q('engine')}, ${q(e.name)}, ${q(`${V}: ${e.description}`)}, ${q(e.code)}, ${q(e.title)}, ${q(e.title)}, ${q(e.public)}, ${q(e.title)}, ${q(e.help)}, ${q(e.detailStatus || null)}, false, false, ${q(e.cls)})`).join(',\n')
const policyRows = ERRORS.map(e => {
  const p = e.policy
  const note = e.help ? `${e.title} (${e.public}). ${e.help}` : `${e.title} (${e.public}).`
  const status = e.statusCode && p.detail_mode === 'write'
    ? `(SELECT id FROM public.auto_status WHERE code = ${q(e.statusCode)} AND component_type = 'campaign_detail' ORDER BY id LIMIT 1)` : 'NULL'
  return `  (${q(e.code)}, ${status}, ${q(p.detail_mode)}, ${q(e.title)}, ${q(note)}, ${q(p.quota_effect)}, ${q(p.target_streak_effect)}, ${p.streak_threshold ?? 'NULL'}, ${q(p.target_effect)}, ${q(p.remaining_steps)}, ${p.lock ? `ARRAY[${p.lock.map(q).join(', ')}]::text[]` : `'{}'::text[]`}, 'fixed_minutes', ${p.lock_minutes ?? 'NULL'}, ${q(p.run_effect)}, ${q(p.pace_mode)}, ${q(p.campaign_effect)}, 'none', ${q(p.login_effect || 'none')}, ${q(`[${V}] ${e.description}`)}, '${VERSION}')`
}).join(',\n')

const P3 = header('p3: dữ liệu TikTok - Comment seeding (setting, loại mẫu nội dung, mã thao tác, loại chiến dịch, block, element, mã lỗi, chính sách)', [
  'Chỉ dữ liệu, không DDL. Loại chiến dịch chèn is_active = false (Desktop đang phát hành coi nền tảng lạ là Facebook); Desktop mới đọc riêng',
  'loại này khi tổ chức bật tiktok.campaigns. Câu cho khách của TT01–TT11 anh duyệt 11/12/2026, TT12 / TT13 anh duyệt 11/12/2026. Gỡ: ' + NAMES.r3 + '.sql.'
]) + `
DO $pre$
BEGIN
${ledgerGuard('p3')}
  IF to_regprocedure('public.aka_agent_tiktok_org_enabled(bigint)') IS NULL THEN RAISE EXCEPTION '${V} p3: chưa apply p2'; END IF;
  IF EXISTS (SELECT 1 FROM public.auto_system_settings WHERE key LIKE 'tiktok.%')
     OR EXISTS (SELECT 1 FROM public.auto_campaign_actions WHERE id = '${ACTION_ID}')
     OR EXISTS (SELECT 1 FROM public.auto_account_actions WHERE code LIKE 'tiktok\\_%')
     OR EXISTS (SELECT 1 FROM public.auto_blocks WHERE name LIKE '[engine] tiktok\\_%')
     OR EXISTS (SELECT 1 FROM public.auto_elements WHERE name LIKE 'tiktok\\_%')
     OR EXISTS (SELECT 1 FROM public.aka_crm_status WHERE type = 'content_type' AND name = 'tiktok_comment')
     OR EXISTS (SELECT 1 FROM public.auto_error WHERE error_code LIKE 'err\\_tiktok\\_%' OR public_code LIKE 'TT%')
     OR EXISTS (SELECT 1 FROM public.category_item ci JOIN public.category_type t ON t.id = ci.category_type_id
                WHERE t.namespace = 'common' AND t.code = 'data_type' AND ci.code LIKE 'tiktok\\_%') THEN
    RAISE EXCEPTION '${V} p3: đã có dữ liệu TikTok (lần chạy trước để lại?)';
  END IF;
  IF (SELECT count(*) FROM public.auto_status WHERE component_type = 'campaign_detail' AND code IN ('campaign_detail_failed', 'campaign_detail_not_found')) <> 2 THEN
    RAISE EXCEPTION '${V} p3: thiếu trạng thái campaign_detail_failed / campaign_detail_not_found';
  END IF;
END $pre$;

-- 1. Setting (anh chốt 11/12/2026: bật bằng setting như Đăng tin BĐS, lúc đầu tổ chức 1).
INSERT INTO public.auto_system_settings (key, value, description, is_secret, is_active) VALUES
${SETTINGS.map(s => `  (${q(s.key)}, ${q(s.value)}, ${q(s.description)}, false, true)`).join(',\n')};

-- 2. Loại mẫu nội dung "Comment TikTok" (kênh riêng, anh chốt 11/12/2026; bảng dùng chung với CRM, Desktop đọc danh sách kênh ở đây).
INSERT INTO public.aka_crm_status (type, name, description, stt_by_type, is_active)
VALUES ('content_type', 'tiktok_comment', 'TikTok Comment', (SELECT coalesce(max(stt_by_type), 0) + 1 FROM public.aka_crm_status WHERE type = 'content_type'), true);

-- 3. Mã thao tác (delivery: comment / thả tim là gửi đi).
INSERT INTO public.auto_account_actions (flatform_type, name, code, is_active, is_delete, operation_class) VALUES
  ('tiktok', ${q(ACTION_NAMES.comment)}, ${q(ACTION_CODES.comment)}, true, false, 'delivery'),
  ('tiktok', ${q(ACTION_NAMES.like)}, ${q(ACTION_CODES.like)}, true, false, 'delivery');

-- 4. Loại chiến dịch (tắt sẵn, xem đầu file; nhiều tài khoản như Comment seeding Facebook, không tài khoản phụ).
INSERT INTO public.auto_campaign_actions (id, name, flatform_type, is_active, is_delete, workflow_id, limit_check_action_codes, allow_multiple_accounts,
  allow_secondary_account, show_staff_delivery_cooldown) VALUES
  (${q(ACTION_ID)}, ${q(CAMPAIGN_NAME)}, 'tiktok', false, false, NULL, ARRAY[${q(ACTION_CODES.comment)}, ${q(ACTION_CODES.like)}]::text[], true, false, false);

-- 4b. Loại Nhóm data TikTok (mục 2.7): "TikTok · Tài khoản" (chủ video đã comment), "TikTok · Link video" (video đã comment).
INSERT INTO public.category_item (category_type_id, code, name, managed_by, description, sort_order, external_id, metadata, is_active)
SELECT t.id, v.code, v.name, 'system', v.description, v.sort_order, v.code, '{"transportCodes": []}'::jsonb, true
FROM public.category_type t
CROSS JOIN (VALUES
  ('tiktok_person', 'TikTok · Tài khoản', 'Tài khoản TikTok (chủ video đã comment).', 110),
  ('tiktok_video_url', 'TikTok · Link video', 'Link video TikTok đã comment.', 120)
) AS v(code, name, description, sort_order)
WHERE t.namespace = 'common' AND t.code = 'data_type';

-- 5. Block (code ở scripts/tiktok/blocks; TikTok đổi giao diện thì sửa ở đó rồi viết migration mới).
${BLOCKS.map(block => `INSERT INTO public.auto_blocks (name, description, icon, category, kind, code, config_schema, output_schema, default_config, is_builtin)
VALUES (${q(block.name)}, ${q(block.description)}, ${q(block.icon)}, 'tiktok', 'js', $ttblock$${block.code}$ttblock$, '[]'::jsonb, '[]'::jsonb, '{}'::jsonb, true);`).join('\n')}

-- 6. Element (chỗ tìm phần tử; sửa ở màn Element khi TikTok đổi giao diện).
INSERT INTO public.auto_elements (name, xpath, description, category, is_builtin) VALUES
${ELEMENTS.map(e => `  (${q(e.name)}, ${q(e.xpath)}, ${q(e.description)}, 'tiktok', true)`).join(',\n')};

-- 7. Mã lỗi (câu cho khách anh duyệt 11/12/2026).
INSERT INTO public.auto_error (error_type, error_name, error_desc, error_code, noti_running_process, noti_campaign, public_code, customer_title, customer_help,
  detail_status, counts_toward_limit, counts_toward_bad_target, error_class) VALUES
${errorRows};

-- 8. Chính sách theo mã lỗi (mã chỉ do bộ chạy TikTok phát).
INSERT INTO public.auto_outcome_policies (error_code, detail_status_id, detail_mode, log_template, campaign_note_template, quota_effect, target_streak_effect,
  streak_threshold, target_effect, remaining_steps, lock_action_codes, lock_mode, lock_minutes, run_effect, pace_mode, campaign_effect, account_effect, login_effect,
  description, source) VALUES
${policyRows};

DO $post$
BEGIN
  IF (SELECT count(*) FROM public.auto_blocks WHERE name LIKE '[engine] tiktok\\_%') <> ${BLOCKS.length} THEN RAISE EXCEPTION '${V} p3 postflight: block'; END IF;
  IF (SELECT count(*) FROM public.auto_elements WHERE name LIKE 'tiktok\\_%') <> ${ELEMENTS.length} THEN RAISE EXCEPTION '${V} p3 postflight: element'; END IF;
  IF (SELECT count(*) FROM public.auto_outcome_policies WHERE source = '${VERSION}') <> ${ERRORS.length} THEN RAISE EXCEPTION '${V} p3 postflight: chính sách'; END IF;
  IF (SELECT count(*) FROM public.category_item ci JOIN public.category_type t ON t.id = ci.category_type_id
      WHERE t.namespace = 'common' AND t.code = 'data_type' AND t.managed_by = 'system' AND ci.code IN ('tiktok_person', 'tiktok_video_url')
        AND ci.managed_by = 'system' AND ci.is_active) <> 2 THEN RAISE EXCEPTION '${V} p3 postflight: loại Nhóm data TikTok'; END IF;
  IF EXISTS (SELECT 1 FROM public.auto_outcome_policies WHERE source = '${VERSION}' AND detail_mode = 'write' AND detail_status_id IS NULL) THEN
    RAISE EXCEPTION '${V} p3 postflight: chính sách ghi dòng thiếu trạng thái';
  END IF;
${BLOCKS.map(block => `  IF (SELECT md5(code) FROM public.auto_blocks WHERE name = ${q(block.name)}) IS DISTINCT FROM '${block.md5}' THEN RAISE EXCEPTION '${V} p3 postflight: code ${block.name}'; END IF;`).join('\n')}
END $post$;

COMMIT;
`
const R3 = `-- Gỡ ${V} p3: xoá dữ liệu TikTok. SINH TỪ scripts/build-${VERSION}-sql.cjs.
-- Còn chiến dịch / tài khoản TikTok thì không xoá được loại chiến dịch: khi đó chỉ tắt setting (tiktok.campaigns = {"organizationIds": []}).
BEGIN;
SET LOCAL lock_timeout = '3s';
DO $pre$
BEGIN
  IF EXISTS (SELECT 1 FROM public.auto_campaigns WHERE action_id = '${ACTION_ID}') THEN
    RAISE EXCEPTION 'Gỡ ${V} p3: còn chiến dịch TikTok, chỉ tắt setting tiktok.campaigns';
  END IF;
END $pre$;
DELETE FROM public.auto_outcome_policies WHERE source = '${VERSION}';
DELETE FROM public.auto_account_action_status WHERE action_code IN (${Object.values(ACTION_CODES).map(q).join(', ')})
   OR disabled_error_code IN (${ERRORS.map(e => q(e.code)).join(', ')});
DELETE FROM public.auto_error WHERE error_code IN (${ERRORS.map(e => q(e.code)).join(', ')});
DELETE FROM public.auto_elements WHERE name IN (${ELEMENTS.map(e => q(e.name)).join(', ')});
DELETE FROM public.auto_blocks WHERE name IN (${BLOCKS.map(b => q(b.name)).join(', ')});
DELETE FROM public.auto_campaign_actions WHERE id = '${ACTION_ID}';
DELETE FROM public.category_item ci USING public.category_type t
WHERE t.id = ci.category_type_id AND t.namespace = 'common' AND t.code = 'data_type' AND ci.code IN ('tiktok_person', 'tiktok_video_url')
  AND NOT EXISTS (SELECT 1 FROM public.auto_account_contact_groups g WHERE g.data_type_category_item_id = ci.id);
DELETE FROM public.auto_account_actions WHERE code IN (${Object.values(ACTION_CODES).map(q).join(', ')});
DELETE FROM public.aka_crm_status WHERE type = 'content_type' AND name = 'tiktok_comment';
DELETE FROM public.auto_system_settings WHERE key IN (${SETTINGS.map(s => q(s.key)).join(', ')});
COMMIT;
`

module.exports = {
  VERSION, NAMES, ACTION_ID, ACTION_CODES, ACTION_NAMES, SETTINGS, BLOCKS, ELEMENTS, ERRORS, LIVE, LIVE_MD5, NEXT_MD5,
  texts: { live, next }, sql: { p1: P1, p2: P2, p3: P3, r1: R1, r2: R2, r3: R3 }
}

if (require.main === module) {
  const files = { p1: P1, p2: P2, p3: P3, r1: R1, r2: R2, r3: R3 }
  const check = process.argv.includes('--check')
  let bad = 0
  for (const [key, text] of Object.entries(files)) {
    const file = path.join(ROOT, 'migrations', `${NAMES[key]}.sql`)
    if (check) {
      const same = fs.existsSync(file) && fs.readFileSync(file, 'utf8') === text
      if (!same) bad++
      console.log(`${NAMES[key]}.sql`, same ? 'khớp' : 'KHÁC')
    } else {
      fs.writeFileSync(file, text)
      console.log(`${NAMES[key]}.sql`, md5(text))
    }
  }
  for (const key of PATCH_ORDER) console.log(key, LIVE_MD5[key], '->', NEXT_MD5[key])
  for (const block of BLOCKS) console.log(block.name, block.md5)
  if (bad) process.exit(1)
}
