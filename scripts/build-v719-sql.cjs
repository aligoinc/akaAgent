#!/usr/bin/env node
// Sinh migration V719 + bản gỡ (docs/FANPAGE_PLAN.md bản 3, anh chốt 04/12/2026, "Đồng ý thực thi"): đăng bài fanpage
//   * Block "[engine] fb_page_post_api" (2878). Block bộ cũ 2669 không đổi: máy khách chạy bản app cũ còn đọc nó (30 ngày tới 04/12/2026:
//     548 lượt đăng fanpage / 6 tài khoản qua bộ chạy cũ, lượt cuối 23/11). Bản Desktop mới cho bộ chạy cũ (tài khoản "Chạy ngẫu nhiên") chạy
//     bản "[engine]" của workflow nên cũng dùng block 2878 (anh bảo "Làm đi" 04/12); các cột bộ cũ của 5 mã mới ở auto_error khai cho đường đó:
//       - việc 3: dùng lại mã Business trên trang Business đang mở (Page trước của cùng nick), không mở lại trang và chờ 4 giây; mã đã hết hạn
//         (Facebook trả lỗi 190) thì mở lại trang lấy mã mới, thử một lần;
//       - việc 1: Facebook trả Page không kèm access_token (hoặc lỗi 100 / 33 "missing permissions") → mã mới FB58 "Nick này không quản lý Page";
//       - việc 2: bài có 1 video → tải video lên theo phần (graph-video start / transfer / finish), tải xong mới đăng, chờ Facebook xử lý tối
//         đa 10 phút; quá 10 phút ghi "Facebook đang xử lý video" (thành công, tính lượt, chưa có link); Reels: video_reels start → rupload →
//         finish (video_state PUBLISHED); tiến trình phần trăm qua helpers.campaignProgress (Desktop mới);
//       - mọi lỗi trước lúc đăng trả actionResult "chưa gửi" (bước 18 ghi dấu "đang gửi" trước khi block chạy, như V690);
//       - ảnh đăng như cũ; mất mạng / Facebook lỗi tạm thời khi mở Business, lấy mã Page, tải ảnh tạm thì gửi lại (2, 10, 30 giây) rồi NET01
//         "chưa gửi" (data về hàng đợi), anh đồng ý 04/12/2026; lỗi ở bước đăng bài (/feed) vẫn đóng "thất bại" như cũ (tránh đăng trùng).
//   * 5 mã mới + chính sách cho fb_post_page: FB58 nick không quản lý Page, FB59 Facebook không nhận / không xử lý được video,
//     FB60 video chưa đúng quy cách Reels (ba mã: thất bại, không tính lượt, không cộng chuỗi, chạy tiếp Page khác); FB61 Page đủ 30 Reels / 24 giờ
//     (hẹn data lại sau 24 giờ, không tính lượt, không cộng chuỗi); CFG22 video trên 100 MB (như CFG20: tạm dừng chiến dịch, data giữ lại).
//     Lỗi mạng lúc tải video lên dùng NET01 có sẵn. Thêm 5 mã vào knownCodes của engine.error_watch.
//   * Bộ chạy cũ đọc auto_error (không đọc auto_outcome_policies): FB58–FB61 detail_mode 'inherit' (dòng "thất bại", không tính lượt, không
//     cộng chuỗi; FB61 không hẹn lại được như engine, Page đóng cho lượt đó); CFG22 update_status_campaign 'tạm dừng' kèm noti_campaign
//     (dòng "lỗi" cho Page đang chạy rồi tạm dừng chiến dịch). NET01 / CFG20 là dòng dùng chung, không đổi.
// Chỉ dữ liệu (không DDL, không nạp lại schema PostgREST). Bản app cũ không bao giờ gửi video vào block này (form và bộ chạy cũ chặn), nên
// áp trước hay sau khi phát hành Desktop đều được; ảnh không lỗi đi đúng đường cũ, "chưa gửi" của ảnh mọi bản Desktop chạy engine (≥ 9.9.0) đều hiểu.
//   node scripts/build-v719-sql.cjs            ghi migration + bản gỡ
//   node scripts/build-v719-sql.cjs --check    chỉ kiểm file đang có khớp bộ sinh
// Kiểm: node scripts/engine-v2-facebook/v719-smoke.cjs
'use strict'
const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')

const ROOT = path.resolve(__dirname, '..')
const NUMBER = 719
const NAME = 'migration_v719_engine_facebook_page_post_video'
const ROLLBACK_NAME = 'rollback_v719_engine_facebook_page_post_video'
const SOURCE = 'v719'
const md5 = text => crypto.createHash('md5').update(text, 'utf8').digest('hex')
const lit = text => text == null ? 'NULL' : `'${String(text).replace(/'/g, "''")}'`
const LIVE = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures/engine-v2-facebook/v719-live-20261204.json'), 'utf8'))

const ACTION = 'fb_post_page'
const CAMPAIGN_ACTION = 'facebook_page_post'
const BLOCK = { id: 2878, name: '[engine] fb_page_post_api', sourceId: 2669, oldMd5: 'e8e2097457b5ca0fe6c6a21ab25c8c87', sourceMd5: 'e8e2097457b5ca0fe6c6a21ab25c8c87' }
const STEP = { id: 18, commitLevel: 1 }
if (LIVE.block.id !== BLOCK.id || LIVE.block.name !== BLOCK.name || md5(LIVE.block.code) !== BLOCK.oldMd5 || LIVE.block.md5 !== BLOCK.oldMd5) {
  throw new Error('Fixture block 2878 lệch')
}
if (LIVE.sourceBlock.id !== BLOCK.sourceId || LIVE.sourceBlock.md5 !== BLOCK.sourceMd5) throw new Error('Fixture block bộ cũ 2669 lệch')
if (LIVE.stepCount !== 1 || LIVE.step.id !== STEP.id || LIVE.step.commit_level !== STEP.commitLevel || LIVE.step.reviewed_code_md5 !== BLOCK.oldMd5
  || JSON.stringify(LIVE.step.send_ops) !== '[]' || LIVE.step.action_code !== ACTION) throw new Error('Fixture danh mục bước lệch')
if (LIVE.maxFb !== 57 || LIVE.maxCfg !== 21 || LIVE.takenCodes !== null) throw new Error('Fixture: mã công khai đã khác (FB57 / CFG21 là lớn nhất lúc đọc)')

// ---------------------------------------------------------------- Code block
const OLD_CODE = LIVE.block.code
const HEAD_END = "helpers.log('Mở Business/Facebook để lấy phiên đăng nhập')"
const TAIL_START = 'const mediaFbids = []'
const CALL_FROM = `    const response = await page.apiCall(opts)
    const data = asObject(response.data)`
const CALL_TO = `    const raw = await page.apiCall(opts)
    // Graph có lúc trả JSON kèm content-type text/javascript (graph-video, rupload): tự đọc JSON để thấy lỗi và kết quả.
    let parsed = raw.data
    if (typeof parsed === 'string') { try { parsed = JSON.parse(parsed) } catch (e) {} }
    const response = { ...raw, data: parsed }
    const data = asObject(response.data)`
const TOKEN_FROM = 'const userAccessToken = await page.evaluate(`'
const TOKEN_TO = '`)\n\nif (!userAccessToken)'
for (const anchor of [HEAD_END, TAIL_START, CALL_FROM, TOKEN_FROM, TOKEN_TO]) {
  if (OLD_CODE.split(anchor).length !== 2) throw new Error(`Block 2878: đoạn neo phải xuất hiện đúng một lần: ${anchor.slice(0, 40)}`)
}
const tokenScript = OLD_CODE.slice(OLD_CODE.indexOf(TOKEN_FROM) + TOKEN_FROM.length, OLD_CODE.indexOf(TOKEN_TO))
const head = OLD_CODE.slice(0, OLD_CODE.indexOf(HEAD_END)).replace(CALL_FROM, () => CALL_TO)
const fragment = fs.readFileSync(path.join(__dirname, 'engine-v2-facebook/v719-page-post-tail.fragment.js'), 'utf8')
if (fragment.split('__TOKEN_SCRIPT__').length !== 2) throw new Error('Fragment: thiếu chỗ đặt script lấy mã Business')
const tail = fragment.replace('__TOKEN_SCRIPT__', () => tokenScript)
// Phần ảnh của bản đang chạy, chỉ đổi bước tải ảnh tạm (anh đồng ý 04/12/2026): lỗi tạm thời thì gửi lại, vẫn lỗi thì data về hàng đợi.
// Bước đăng bài (/feed) giữ nguyên: mạng rớt lúc đó có thể Facebook đã đăng, đăng lại dễ thành hai bài.
const PHOTO_CALL_FROM = '  const uploadResponse = await callGraph(phase, {'
const PHOTO_CALL_TO = '  const uploadResponse = await callGraphRetry(phase, {'
const PHOTO_FAIL_FROM = `  if (!uploadResponse.ok) {
    return fail(uploadResponse.graphError, {`
const PHOTO_FAIL_TO = `  if (!uploadResponse.ok) {
    if (isTransientFailure(uploadResponse)) return postRetryLater(uploadResponse, 'photo_upload')
    return fail(uploadResponse.graphError, {`
const OLD_IMAGE_PART = OLD_CODE.slice(OLD_CODE.indexOf(TAIL_START))
for (const anchor of [PHOTO_CALL_FROM, PHOTO_FAIL_FROM]) {
  if (OLD_IMAGE_PART.split(anchor).length !== 2) throw new Error(`Phần ảnh: đoạn neo phải xuất hiện đúng một lần: ${anchor.slice(0, 40)}`)
}
const imagePart = OLD_IMAGE_PART.replace(PHOTO_CALL_FROM, () => PHOTO_CALL_TO).replace(PHOTO_FAIL_FROM, () => PHOTO_FAIL_TO)
if (imagePart.split("callGraph('đăng feed'").length !== 2) throw new Error('Phần ảnh: bước đăng bài phải giữ callGraph một lần')
const NEW_CODE = head + tail + imagePart
const NEW_MD5 = md5(NEW_CODE)
if (NEW_CODE.includes('\r')) throw new Error('Code mới chứa CR')
new (Object.getPrototypeOf(async function () {}).constructor)('page', 'helpers', 'vars', 'input', 'signal', NEW_CODE)
const Q = '$v719$'
for (const text of [OLD_CODE, NEW_CODE]) if (text.includes(Q)) throw new Error('Code chứa dấu nháy $v719$')
const dq = text => `${Q}${text}${Q}`

// ---------------------------------------------------------------- Mã lỗi + chính sách
// Câu cho khách: theo bản thiết kế DVJFApskTRCAGkHA715TWw (anh đồng ý thực thi 04/12). customer_help chỉ khi khách cần làm gì.
const CODES = [
  { code: 'err_fb_page_not_managed', pub: 'FB58', cls: 'target_permanent', title: 'Nick không quản lý Page này',
    help: 'Chạy Page này bằng nick quản lý nó.',
    scope: 'Đăng fanpage: Facebook không cho nick này lấy mã của Page (Page không thuộc nick, hoặc nick mất quyền quản lý).', kind: 'failed' },
  { code: 'err_fb_page_video_failed', pub: 'FB59', cls: 'target_permanent', title: 'Facebook không nhận video',
    help: null, scope: 'Đăng fanpage: Facebook từ chối video khi tải lên hoặc báo lỗi khi xử lý video (vd độ phân giải thấp).', kind: 'failed' },
  { code: 'err_fb_page_reels_invalid', pub: 'FB60', cls: 'content_config', title: 'Video chưa đúng quy cách Reels',
    help: 'Reels cần video dài 3–90 giây, tối thiểu 540×960, khung hình từ 16:9 tới 9:16.',
    scope: 'Đăng fanpage dạng Reels: Facebook từ chối video (mã 1363040 / 1363127 / 1363128 / 1363129).', kind: 'failed' },
  { code: 'err_fb_page_reels_daily_limit', pub: 'FB61', cls: 'quota', title: 'Page đã đăng đủ 30 Reels trong 24 giờ',
    help: null, scope: 'Đăng fanpage dạng Reels: Facebook cho mỗi Page đăng tối đa 30 Reels qua API trong 24 giờ.', kind: 'later' },
  { code: 'err_media_video_too_large', pub: 'CFG22', cls: 'content_config', title: 'Video đăng fanpage nặng hơn 100 MB',
    help: 'Mở chiến dịch, chọn video tối đa 100 MB rồi bấm Tiếp tục chiến dịch.',
    scope: 'Đăng fanpage: video trên máy nặng hơn 100 MB lúc chạy (tệp bị thay sau khi chọn).', kind: 'pause' }
]
const R20 = LIVE.rCfg20
if (R20.campaign_effect !== 'pause' || R20.target_effect !== 'requeue' || R20.quota_effect !== 'no_count' || R20.target_streak_effect !== 'ignore'
  || R20.detail_mode !== 'suppress' || R20.run_effect !== 'end_unit') throw new Error('Chính sách gộp CFG20 của fb_post_page khác bản đã đọc')

const POLICY_COLUMNS = ['error_code', 'action_code', 'campaign_action_id', 'detail_mode', 'detail_status_id', 'log_template', 'campaign_note_template',
  'quota_effect', 'target_streak_effect', 'streak_threshold', 'target_effect', 'requeue_after_minutes', 'remaining_steps', 'lock_action_codes',
  'lock_mode', 'run_effect', 'pace_mode', 'campaign_effect', 'account_effect', 'login_effect', 'description', 'source']
const policyOf = c => {
  const base = { error_code: c.code, action_code: ACTION, campaign_action_id: null, detail_status_id: 21, log_template: '{message}',
    campaign_note_template: null, quota_effect: 'no_count', target_streak_effect: 'ignore', streak_threshold: null, requeue_after_minutes: null,
    lock_action_codes: [], lock_mode: 'fixed_minutes', account_effect: 'none', login_effect: 'none', source: SOURCE }
  if (c.kind === 'failed') return { ...base, detail_mode: 'write', target_effect: 'complete', remaining_steps: 'continue', run_effect: 'continue',
    pace_mode: 'full', campaign_effect: 'none',
    description: `[anh chốt 04/12] ${c.pub} đăng fanpage: thất bại, không tính lượt, không cộng chuỗi data lỗi, chạy tiếp Page khác.` }
  if (c.kind === 'later') return { ...base, detail_mode: 'suppress', target_effect: 'requeue_after', requeue_after_minutes: 1440,
    remaining_steps: 'skip', run_effect: 'continue', pace_mode: 'none', campaign_effect: 'none',
    description: `[anh chốt 04/12 câu 11.2.2] ${c.pub}: hẹn data lại sau 24 giờ, không tính lượt, không cộng chuỗi, chạy tiếp Page khác.` }
  return { ...base, detail_mode: R20.detail_mode, target_effect: R20.target_effect, remaining_steps: R20.remaining_steps, run_effect: R20.run_effect,
    pace_mode: R20.pace_mode, campaign_effect: R20.campaign_effect,
    campaign_note_template: `${c.title} (${c.pub}). ${c.help}`,
    description: `[anh chốt 04/12] ${c.pub} đăng fanpage: như CFG20 (tạm dừng chiến dịch, data giữ lại, không tính lượt, không cộng chuỗi).` }
}
const POLICIES = CODES.map(policyOf)
const sqlValue = v => {
  if (v === undefined || v === null) return 'NULL'
  if (Array.isArray(v)) return `ARRAY[${v.map(lit).join(', ')}]::text[]`
  return typeof v === 'number' ? String(v) : lit(v)
}
// Cột của bộ chạy cũ (tài khoản "Chạy ngẫu nhiên" trên bản Desktop mới chạy block 2878 qua bản "[engine]" của workflow). Chỉ dùng cách khai
// đã có trên production: detail_mode 'inherit' (như FB15 / FB17, V472) và update_status_campaign 'tạm dừng' (như FB02).
const legacyOf = c => c.kind === 'pause'
  ? { detailMode: null, statusCampaign: 'tạm dừng', notiCampaign: `${c.title} (${c.pub}). ${c.help}` }
  : { detailMode: 'inherit', statusCampaign: null, notiCampaign: null }
const CODES_POLICIES_SQL = `INSERT INTO public.auto_error (error_type, error_code, error_name, error_desc, noti_running_process, noti_campaign,
  disable_action_codes, counts_toward_limit, counts_toward_bad_target, disable_action_mode, zalo_error_codes, zalo_action_codes,
  is_active, is_delete, public_code, error_class, customer_title, customer_help, detail_mode, update_status_campaign)
VALUES
${CODES.map(c => `  ('engine v2', ${lit(c.code)}, ${lit(c.title)}, ${lit(`V${NUMBER} (engine v2): ${c.scope}`)}, NULL, ${lit(legacyOf(c).notiCampaign)}, '{}', false, false, 'fixed_minutes',
   '{}', '{}', true, false, ${lit(c.pub)}, ${lit(c.cls)}, ${lit(c.title)}, ${lit(c.help)}, ${lit(legacyOf(c).detailMode)}, ${lit(legacyOf(c).statusCampaign)})`).join(',\n')};

INSERT INTO public.auto_outcome_policies (${POLICY_COLUMNS.join(', ')}) VALUES
${POLICIES.map(p => `  (${POLICY_COLUMNS.map(col => sqlValue(p[col])).join(', ')})`).join(',\n')};
`

// Kết quả phải ra sau khi apply (chính sách gộp ở fb_post_page, mọi pha).
const PHASES = ['before_send', 'in_flight', 'after_send']
const resolveSql = (code, phase) =>
  `public.aka_agent_engine_resolve_policy(${lit(code)}, NULL, ${lit(ACTION)}, ${lit(CAMPAIGN_ACTION)}, 'desktop', ${lit(phase)})`
const EXPECT = c => {
  const p = policyOf(c)
  return { target_effect: p.target_effect, quota_effect: p.quota_effect, target_streak_effect: p.target_streak_effect,
    campaign_effect: p.campaign_effect, run_effect: p.run_effect, detail_mode: p.detail_mode, detail_status_id: String(p.detail_status_id),
    requeue_after_minutes: p.requeue_after_minutes == null ? null : String(p.requeue_after_minutes) }
}
const policyChecks = CODES.flatMap(c => PHASES.map(phase => {
  const e = EXPECT(c)
  const conds = Object.entries(e).map(([k, v]) => `v_p->>${lit(k)} IS DISTINCT FROM ${v === null ? 'NULL' : lit(v)}`).join(' OR ')
  return `  v_p := ${resolveSql(c.code, phase)};
  IF ${conds} THEN RAISE EXCEPTION 'V${NUMBER} postflight: chính sách ${c.pub} (%) ra %', ${lit(phase)}, v_p; END IF;`
})).join('\n')
const classifyChecks = CODES.map(c => {
  const signal = { kind: 'block', code: c.code, errorCode: c.code, message: c.title }
  return `  SELECT cs.error_code INTO v_text FROM public.aka_agent_engine_classify_signal('facebook', ${lit(ACTION)}, 'before_send', ${lit(JSON.stringify(signal))}::jsonb) cs;
  IF v_text IS DISTINCT FROM ${lit(c.code)} THEN RAISE EXCEPTION 'V${NUMBER} postflight: tín hiệu ${c.pub} ra %', v_text; END IF;`
}).join('\n')
const KNOWN = CODES.map(c => c.code)
const knownArray = `'${JSON.stringify(KNOWN)}'::jsonb`

const migration = `-- ${NAME}: đăng bài fanpage nhiều Page, video và Reels (docs/FANPAGE_PLAN.md bản 3, anh chốt 04/12/2026).
-- Sinh bằng scripts/build-v${NUMBER}-sql.cjs (nguồn kiểm scripts/fixtures/engine-v2-facebook/v719-live-20261204.json, đoạn code mới
-- scripts/engine-v2-facebook/v719-page-post-tail.fragment.js), không sửa tay. Chỉ dữ liệu, không DDL (không nạp lại schema PostgREST).
--   * Block ${BLOCK.id} "${BLOCK.name}" (bộ cũ ${BLOCK.sourceId} không đổi): dùng lại mã Business trên trang đang mở; "Nick không quản lý Page" (FB58);
--     video tải theo phần, tải xong mới đăng, chờ Facebook xử lý tối đa 10 phút; Reels; lỗi trước lúc đăng trả "chưa gửi".
--     Ảnh như cũ, trừ mất mạng / Facebook lỗi tạm thời trước bước đăng bài: gửi lại rồi NET01 về hàng đợi (bước đăng bài vẫn đóng như cũ).
--   * Mã mới cho ${ACTION}: ${CODES.map(c => `${c.pub} ${c.code}`).join(', ')}.
-- Gỡ: ${ROLLBACK_NAME}.sql.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

DO $pre$
DECLARE v_n integer;
BEGIN
  IF to_regclass('supabase_migrations.schema_migrations') IS NOT NULL THEN
    IF EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE name LIKE 'migration\\_v${NUMBER}\\_%') THEN
      RAISE EXCEPTION 'V${NUMBER}: sổ migration đã có migration_v${NUMBER}_%%, không chạy lại';
    END IF;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks b JOIN public.auto_engine_block_copies c ON c.engine_block_id = b.id
                  WHERE b.id = ${BLOCK.id} AND b.name = ${lit(BLOCK.name)} AND c.source_block_id = ${BLOCK.sourceId} AND md5(b.code) = '${BLOCK.oldMd5}') THEN
    RAISE EXCEPTION 'V${NUMBER}: block ${BLOCK.id} khác bản đã đọc (md5 ${BLOCK.oldMd5}), đọc lại và sinh lại';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = ${BLOCK.sourceId} AND md5(code) = '${BLOCK.sourceMd5}') THEN
    RAISE EXCEPTION 'V${NUMBER}: block bộ cũ ${BLOCK.sourceId} khác bản đã đọc';
  END IF;
  SELECT count(*) INTO v_n FROM public.auto_engine_block_steps WHERE block_id = ${BLOCK.id};
  IF v_n <> 1 THEN RAISE EXCEPTION 'V${NUMBER}: block ${BLOCK.id} có % dòng danh mục bước, cần 1', v_n; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_engine_block_steps WHERE id = ${STEP.id} AND block_id = ${BLOCK.id} AND commit_level = ${STEP.commitLevel}
                   AND action_code = ${lit(ACTION)} AND send_ops = '[]'::jsonb AND reviewed_code_md5 = '${BLOCK.oldMd5}') THEN
    RAISE EXCEPTION 'V${NUMBER}: dòng danh mục bước ${STEP.id} khác bản đã đọc';
  END IF;
  IF EXISTS (SELECT 1 FROM public.auto_error WHERE error_code IN (${CODES.map(c => lit(c.code)).join(', ')})
               OR public_code IN (${CODES.map(c => lit(c.pub)).join(', ')})) THEN
    RAISE EXCEPTION 'V${NUMBER}: đã có một trong các mã mới';
  END IF;
  IF EXISTS (SELECT 1 FROM public.auto_outcome_policies WHERE source = ${lit(SOURCE)} OR error_code IN (${CODES.map(c => lit(c.code)).join(', ')})) THEN
    RAISE EXCEPTION 'V${NUMBER}: đã có chính sách nguồn ${SOURCE} hoặc của mã mới';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_error WHERE error_code = 'err_media_local_file_missing' AND public_code = 'CFG20' AND is_active AND NOT is_delete)
     OR NOT EXISTS (SELECT 1 FROM public.auto_error WHERE error_code = 'err_network_offline' AND public_code = 'NET01' AND is_active AND NOT is_delete) THEN
    RAISE EXCEPTION 'V${NUMBER}: mã CFG20 / NET01 khác bản đã đọc';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_status WHERE id = 21 AND code = 'campaign_detail_failed') THEN
    RAISE EXCEPTION 'V${NUMBER}: trạng thái 21 không phải campaign_detail_failed';
  END IF;
END $pre$;

UPDATE public.auto_blocks SET code = ${dq(NEW_CODE)}, updated_at = now()
 WHERE id = ${BLOCK.id} AND md5(code) = '${BLOCK.oldMd5}';
UPDATE public.auto_engine_block_steps SET reviewed_code_md5 = '${NEW_MD5}', updated_at = now()
 WHERE id = ${STEP.id} AND block_id = ${BLOCK.id} AND reviewed_code_md5 = '${BLOCK.oldMd5}';

${CODES_POLICIES_SQL}
-- Mã đúng thiết kế: bộ kiểm lỗi Facebook không mở ca "mã chưa có kết luận" cho các mã này (vẫn báo khi tăng bất thường).
UPDATE public.auto_system_settings
   SET value = jsonb_set(value::jsonb, '{knownCodes}', (value::jsonb -> 'knownCodes') || ${knownArray})::text, updated_at = now()
 WHERE key = 'engine.error_watch' AND jsonb_typeof(value::jsonb -> 'knownCodes') = 'array'
   AND NOT ((value::jsonb -> 'knownCodes') ?| ARRAY[${KNOWN.map(lit).join(', ')}]);

DO $post$
DECLARE v_p jsonb; v_text text; v_n integer;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = ${BLOCK.id} AND md5(code) = '${NEW_MD5}') THEN
    RAISE EXCEPTION 'V${NUMBER} postflight: code block ${BLOCK.id} không ra đúng bản mong đợi (md5 ${NEW_MD5})';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = ${BLOCK.sourceId} AND md5(code) = '${BLOCK.sourceMd5}') THEN
    RAISE EXCEPTION 'V${NUMBER} postflight: block bộ cũ ${BLOCK.sourceId} bị đổi';
  END IF;
  IF EXISTS (SELECT 1 FROM public.auto_engine_block_steps WHERE block_id = ${BLOCK.id} AND reviewed_code_md5 IS DISTINCT FROM '${NEW_MD5}') THEN
    RAISE EXCEPTION 'V${NUMBER} postflight: danh mục bước của block ${BLOCK.id} chưa ghi md5 mới';
  END IF;
  SELECT count(*) INTO v_n FROM public.auto_outcome_policies WHERE source = ${lit(SOURCE)} AND is_active AND NOT is_delete;
  IF v_n <> ${CODES.length} THEN RAISE EXCEPTION 'V${NUMBER} postflight: % dòng chính sách mới, cần ${CODES.length}', v_n; END IF;
  SELECT count(*) INTO v_n FROM public.auto_error WHERE is_active AND NOT is_delete AND error_code IN (${CODES.map(c => lit(c.code)).join(', ')});
  IF v_n <> ${CODES.length} THEN RAISE EXCEPTION 'V${NUMBER} postflight: % mã mới, cần ${CODES.length}', v_n; END IF;
  -- Cột của bộ chạy cũ: FB58–FB61 "thất bại" không tính lượt, không cộng chuỗi; CFG22 tạm dừng chiến dịch.
  SELECT count(*) INTO v_n FROM public.auto_error e WHERE e.is_active AND NOT e.is_delete AND NOT e.counts_toward_limit AND NOT e.counts_toward_bad_target
    AND e.input_effect IS NULL AND e.detail_status IS NULL AND e.detail_status_id IS NULL AND (
${CODES.map(c => `      (e.error_code = ${lit(c.code)} AND e.detail_mode IS NOT DISTINCT FROM ${lit(legacyOf(c).detailMode)} AND e.update_status_campaign IS NOT DISTINCT FROM ${lit(legacyOf(c).statusCampaign)} AND e.noti_campaign IS NOT DISTINCT FROM ${lit(legacyOf(c).notiCampaign)})`).join(' OR\n')});
  IF v_n <> ${CODES.length} THEN RAISE EXCEPTION 'V${NUMBER} postflight: cột bộ chạy cũ của mã mới sai (% / ${CODES.length} dòng đúng)', v_n; END IF;
${policyChecks}
${classifyChecks}
END $post$;

COMMIT;
`

const rollback = `-- Gỡ ${NAME}: trả block ${BLOCK.id} và danh mục bước ${STEP.id} về bản trước V${NUMBER}; tắt ${CODES.length} mã mới và dòng chính sách nguồn ${SOURCE}
-- (không xoá: auto_engine_outcomes có thể đã giữ mã); bỏ các mã khỏi knownCodes. Chỉ chạy khi block đang đúng bản V${NUMBER}.
-- Sinh bằng scripts/build-v${NUMBER}-sql.cjs.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

DO $pre$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = ${BLOCK.id} AND md5(code) = '${NEW_MD5}') THEN
    RAISE EXCEPTION 'Gỡ V${NUMBER}: block ${BLOCK.id} khác bản V${NUMBER} (md5 ${NEW_MD5})';
  END IF;
END $pre$;

UPDATE public.auto_blocks SET code = ${dq(OLD_CODE)}, updated_at = now()
 WHERE id = ${BLOCK.id} AND md5(code) = '${NEW_MD5}';
UPDATE public.auto_engine_block_steps SET reviewed_code_md5 = '${BLOCK.oldMd5}', updated_at = now()
 WHERE id = ${STEP.id} AND block_id = ${BLOCK.id} AND reviewed_code_md5 = '${NEW_MD5}';
UPDATE public.auto_outcome_policies SET is_active = false WHERE source = ${lit(SOURCE)} AND is_active;
UPDATE public.auto_error SET is_active = false, updated_at = now() WHERE error_code IN (${CODES.map(c => lit(c.code)).join(', ')});
UPDATE public.auto_system_settings
   SET value = jsonb_set(value::jsonb, '{knownCodes}', (value::jsonb -> 'knownCodes') - ARRAY[${KNOWN.map(lit).join(', ')}])::text, updated_at = now()
 WHERE key = 'engine.error_watch' AND jsonb_typeof(value::jsonb -> 'knownCodes') = 'array';

DO $post$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = ${BLOCK.id} AND md5(code) = '${BLOCK.oldMd5}')
     OR EXISTS (SELECT 1 FROM public.auto_engine_block_steps WHERE block_id = ${BLOCK.id} AND reviewed_code_md5 IS DISTINCT FROM '${BLOCK.oldMd5}')
     OR EXISTS (SELECT 1 FROM public.auto_outcome_policies WHERE source = ${lit(SOURCE)} AND is_active)
     OR EXISTS (SELECT 1 FROM public.auto_error WHERE error_code IN (${CODES.map(c => lit(c.code)).join(', ')}) AND is_active) THEN
    RAISE EXCEPTION 'Gỡ V${NUMBER}: dữ liệu chưa về bản trước V${NUMBER}';
  END IF;
  IF to_regclass('supabase_migrations.schema_migrations') IS NOT NULL THEN
    DELETE FROM supabase_migrations.schema_migrations WHERE name = '${NAME}';
  END IF;
END $post$;

COMMIT;
`

const outputs = [[`migrations/${NAME}.sql`, migration], [`migrations/${ROLLBACK_NAME}.sql`, rollback]]
if (require.main === module) {
  const check = process.argv.includes('--check')
  for (const [file, sql] of outputs) {
    const target = path.join(ROOT, file)
    if (check) {
      if (!fs.existsSync(target) || fs.readFileSync(target, 'utf8') !== sql) throw new Error(`${file} lệch bộ sinh, chạy lại bộ sinh`)
    } else {
      fs.writeFileSync(target, sql)
    }
    console.log(`${check ? 'khớp' : 'đã ghi'} ${file} (md5 ${md5(sql)})`)
  }
  console.log(`block ${BLOCK.id}: ${BLOCK.oldMd5} -> ${NEW_MD5}`)
}

module.exports = { NUMBER, NAME, ROLLBACK_NAME, SOURCE, ACTION, CAMPAIGN_ACTION, BLOCK, STEP, CODES, POLICIES, EXPECT, legacyOf, OLD_CODE, NEW_CODE, NEW_MD5,
  CODES_POLICIES_SQL, LIVE, migration, rollback }
