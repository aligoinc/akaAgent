#!/usr/bin/env node
// Sinh migration V683 (anh chốt 29/11/2026, câu 11742 của hộp thư lỗi; docs/ENGINE_V2_FACEBOOK_GROUP_MEMBER_POST_LIMITED_V683.md): đăng nhóm bị
// Facebook từ chối (chữ đỏ FB48 "Chúng tôi gặp sự cố khi hoàn tất yêu cầu của bạn" trong hộp Tạo bài viết) mà trang nhóm có băng "Hoạt động của
// bạn bị giới hạn — Quản trị viên đã giới hạn để bạn…" thì báo đúng lý do bằng mã mới FB54, không gộp vào FB48.
//   * Ảnh + DOM yêu cầu 42 (lượt 802185, 26/11): băng nằm trên trang nhóm (role=main, sau hộp thoại, cha aria-hidden khi hộp đang mở), câu "Quản
//     trị viên đã giới hạn để bạn chỉ được đăng 2 bài viết mỗi ngày cho đến …" là một text node trong <span>, kèm link "Tìm hiểu thêm" (/help/…).
//   * Element mới GroupMemberPostLimitNotice: câu đó trong role=main, ngoài hộp thoại / bài viết (role=article) / ô soạn.
//   * Block 2871 (bộ cũ 2624 không đổi): hết giờ chờ mà thấy chữ đỏ FB48 thì xem thêm băng; có băng → câu FB54, không → câu FB48 như V597.
//   * Dấu hiệu "message" ở facebook.error_signs đổi câu FB54 ra mã mới (dòng lịch sử đăng nhóm không mã), như ba câu V597.
//   * Chính sách FB54 (anh chọn qua hộp chọn): ghi thất bại + đóng data như FB48, nhưng không tính lượt (bài không lên) và không cộng chuỗi data
//     lỗi liền (hạn chế ở nhóm, không phải lỗi tài khoản); chiến dịch chạy tiếp, tài khoản không khoá. Câu cho khách anh duyệt, không bước tiếp theo.
// Chỉ dữ liệu (không DDL, không nạp lại schema PostgREST), chỉ bản "[engine]" của block, không cần phát hành app (Desktop ≥ 9.9.0 có dấu hiệu theo
// câu block và tự nạp lại element khi gặp tên mới, như V597 / V673).
//   node scripts/build-v683-sql.cjs            ghi migration + bản gỡ
//   node scripts/build-v683-sql.cjs --check    chỉ kiểm file đang có khớp bộ sinh
'use strict'
const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')

const ROOT = path.resolve(__dirname, '..')
const NAME = 'migration_v683_engine_facebook_group_member_post_limited'
const ROLLBACK_NAME = 'rollback_v683_engine_facebook_group_member_post_limited'
const SOURCE = 'v683'
const md5 = text => crypto.createHash('md5').update(text, 'utf8').digest('hex')
const lit = text => text == null ? 'NULL' : `'${String(text).replace(/'/g, "''")}'`
const LIVE = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures/engine-v2-facebook/v683-live-20261129.json'), 'utf8'))

const ACTION = 'fb_post_group'
const CAMPAIGN_ACTION = 'facebook_group_post'
const BLOCK = { id: 2871, name: '[engine] fb_verify_group_post_form_closed', sourceId: 2624, oldMd5: '2ce23f2d9453593e9527065ba5a9b4c5',
  sourceMd5: 'e433ac1a58ac08535c53010fdc5e9ba7' }
const STEP = { id: 4, commitLevel: 1, sendOps: [] }
const SIGNS_BEFORE_MD5 = '3c9abdeca0782d4caf0f159637074d91'
if (LIVE.block.id !== BLOCK.id || LIVE.block.name !== BLOCK.name || md5(LIVE.block.code) !== BLOCK.oldMd5 || LIVE.block.md5 !== BLOCK.oldMd5) {
  throw new Error('Fixture block 2871 lệch')
}
if (LIVE.sourceBlock.id !== BLOCK.sourceId || LIVE.sourceBlock.md5 !== BLOCK.sourceMd5) throw new Error('Fixture block bộ cũ 2624 lệch')
if (LIVE.copy.source_block_id !== BLOCK.sourceId || LIVE.copy.engine_block_id !== BLOCK.id || LIVE.stepCount !== 1 || LIVE.step.id !== STEP.id
  || LIVE.step.block_id !== BLOCK.id || LIVE.step.reviewed_code_md5 !== BLOCK.oldMd5 || LIVE.step.commit_level !== STEP.commitLevel
  || JSON.stringify(LIVE.step.send_ops) !== '[]') throw new Error('Fixture danh mục bước / sổ chép lệch')
if (LIVE.nodes.length !== 1 || LIVE.nodes[0].wf !== 321 || LIVE.nodes[0].node !== 'verify_submit') throw new Error('Fixture: block 2871 phải chỉ ở node verify_submit của workflow 321')
if (md5(LIVE.signs.value) !== SIGNS_BEFORE_MD5 || LIVE.signs.md5 !== SIGNS_BEFORE_MD5) throw new Error('Fixture dấu hiệu lệch')
if (LIVE.maxFb !== 53) throw new Error(`Fixture: mã FB lớn nhất là FB${LIVE.maxFb}, cần FB53`)
if (LIVE.statuses['21'] !== 'thất bại') throw new Error('Fixture: trạng thái 21 không phải "thất bại"')

// FB48 (V597) giữ nguyên; FB54 là mã mới. Câu FB54 anh duyệt qua hộp chọn 29/11 ("Quản trị viên hạn chế"), không có bước tiếp theo.
const FB48 = { code: 'err_fb_group_post_request_failed', pub: 'FB48', title: 'Facebook báo gặp sự cố khi đăng bài' }
const FB54 = { code: 'err_fb_group_member_post_limited', pub: 'FB54', cls: 'target_permanent',
  title: 'Quản trị viên nhóm đang hạn chế tài khoản đăng bài vào nhóm này', help: null,
  scope: 'Đăng nhóm: hộp Tạo bài viết chưa đóng, Facebook ghi "Chúng tôi gặp sự cố khi hoàn tất yêu cầu của bạn" và trang nhóm có băng "Quản trị viên đã giới hạn để bạn…".' }
const E48 = LIVE.errors.FB48
if (E48.error_code !== FB48.code || E48.public_code !== FB48.pub || E48.customer_title !== FB48.title || E48.error_class !== FB54.cls
  || !E48.is_active || E48.is_delete) throw new Error('Fixture FB48 lệch')

// Băng giới hạn của quản trị viên trên trang nhóm (DOM yêu cầu 42): chỉ trong role=main, bỏ hộp thoại (nội dung bài đang soạn), bài viết / bình
// luận trên trang (role=article) và ô soạn, để chữ khách gõ hay bài của người khác không bị nhận nhầm. Sửa ở màn Element khi Facebook đổi chữ; thêm
// bản tiếng Anh bằng `|` khi có mẫu.
const ELEMENT = {
  name: 'GroupMemberPostLimitNotice',
  xpath: "//*[@role='main']//text()[contains(., 'Quản trị viên đã giới hạn để bạn')][not(ancestor::*[@role='dialog' or @role='article' or @contenteditable='true'])]/..",
  description: 'V683: băng "Hoạt động của bạn bị giới hạn — Quản trị viên đã giới hạn để bạn…" trên trang nhóm (ngoài hộp Tạo bài viết); block 2871 '
    + 'dò khi đã thấy chữ đỏ FB48 để báo FB54. Thêm bản tiếng Anh bằng | khi có mẫu.'
}
if (LIVE.elements.some(e => e.name === ELEMENT.name)) throw new Error(`Element ${ELEMENT.name} đã có`)
for (const name of ['GroupPostSubmitButtonAfterClick', 'GroupPostRequestFailedNotice', 'GroupPostFrequencyLimitNotice']) {
  if (!LIVE.elements.some(e => e.name === name)) throw new Error(`Fixture thiếu element ${name}`)
}

const EDITS = [
  {
    from: "const frequencyLimitNotice = await helpers.element('GroupPostFrequencyLimitNotice');\n",
    to: "const frequencyLimitNotice = await helpers.element('GroupPostFrequencyLimitNotice');\n" +
      `const memberPostLimitNotice = await helpers.element('${ELEMENT.name}');\n`
  },
  {
    from: `  } else if (await hasVisibleElement(requestFailedNotice)) {\n    message = '${FB48.title}';\n  } else {\n`,
    to: [
      '  } else if (await hasVisibleElement(requestFailedNotice)) {',
      '    // V683: trang nhóm (ngoài hộp) có băng "Quản trị viên đã giới hạn để bạn…" thì báo đúng lý do (FB54); không có băng thì như V597 (FB48).',
      '    message = await hasVisibleElement(memberPostLimitNotice)',
      `      ? '${FB54.title}'`,
      `      : '${FB48.title}';`,
      '  } else {',
      ''
    ].join('\n')
  }
]
let NEW_CODE = LIVE.block.code
for (const edit of EDITS) {
  if (NEW_CODE.split(edit.from).length !== 2) throw new Error('Đoạn code cần sửa phải xuất hiện đúng một lần')
  NEW_CODE = NEW_CODE.replace(edit.from, edit.to)
}
for (const edit of EDITS) if (NEW_CODE.split(edit.to).length !== 2) throw new Error('Đoạn code mới phải xuất hiện đúng một lần')
const NEW_MD5 = md5(NEW_CODE)
const Q = '$v683$'
for (const text of [LIVE.block.code, NEW_CODE, ...EDITS.flatMap(e => [e.from, e.to])]) if (text.includes(Q)) throw new Error('Code chứa dấu nháy $v683$')
const dq = text => `${Q}${text}${Q}`

// Một dấu hiệu "message" thêm vào cuối dòng (dòng lịch sử "Đăng bài thất bại vào <nhóm>: <câu>" không mã: replaces rỗng). Câu FB54 không chứa và
// không nằm trong chữ dấu hiệu nào đang có (nhất là FB48), nên thứ tự dấu hiệu không đổi kết quả.
const SIGNS_BEFORE = JSON.parse(LIVE.signs.value)
if (JSON.stringify(SIGNS_BEFORE) !== LIVE.signs.value) throw new Error('Dòng dấu hiệu không phải JSON gọn')
const NEW_SIGN = { code: FB54.code, source: 'message', actions: [ACTION], phases: [], replaces: [], texts: [FB54.title] }
for (const s of SIGNS_BEFORE) {
  if (s.code === FB54.code) throw new Error(`Đã có dấu hiệu ${s.code}`)
  for (const t of s.texts) if (FB54.title.toLowerCase().includes(t.toLowerCase()) || t.toLowerCase().includes(FB54.title.toLowerCase())) {
    throw new Error(`Chữ dấu hiệu ${s.code} trùng câu FB54`)
  }
}
if (!SIGNS_BEFORE.some(s => s.code === FB48.code && s.source === 'message' && s.texts.includes(FB48.title))) throw new Error('Thiếu dấu hiệu FB48')
const SIGNS_AFTER_JSON = JSON.stringify([...SIGNS_BEFORE, NEW_SIGN])
const SIGNS_AFTER_MD5 = md5(SIGNS_AFTER_JSON)

// Chính sách FB54 = chính sách gộp của FB48 ở đăng nhóm hôm nay (fixture `resolved.FB48`, đọc 29/11), chỉ đổi hai trường anh chọn: không tính
// lượt, không cộng chuỗi. Khai đủ mọi cột hành vi để chính sách gộp không lấy trường nào từ dòng chung của mã / lớp lỗi.
const POLICY_COLUMNS = ['error_code', 'action_code', 'campaign_action_id', 'detail_status_id', 'detail_mode', 'log_template', 'campaign_note_template',
  'quota_effect', 'target_streak_effect', 'streak_threshold', 'target_effect', 'remaining_steps', 'lock_action_codes', 'lock_mode', 'run_effect',
  'pace_mode', 'campaign_effect', 'account_effect', 'login_effect', 'description', 'source']
const R48 = LIVE.resolved.FB48.after_send
for (const ph of ['before_send', 'in_flight']) if (JSON.stringify(LIVE.resolved.FB48[ph]) !== JSON.stringify(R48)) throw new Error('FB48 khác nhau theo pha')
if (R48.detail_status_id !== 21 || R48.target_effect !== 'complete' || R48.target_streak_effect !== 'increment' || R48.quota_effect !== 'count'
  || R48.campaign_effect !== 'none' || R48.account_effect !== 'none' || R48.log_template !== '{message}' || R48.error_class !== FB54.cls) {
  throw new Error('Chính sách gộp FB48 ở đăng nhóm khác bản đã đọc 29/11')
}
const CHANGED = { quota_effect: 'no_count', target_streak_effect: 'ignore' }
const POLICY = { error_code: FB54.code, action_code: ACTION, campaign_action_id: null, detail_status_id: R48.detail_status_id, detail_mode: R48.detail_mode,
  log_template: R48.log_template, campaign_note_template: R48.campaign_note_template ?? null, ...CHANGED, streak_threshold: R48.streak_threshold ?? null,
  target_effect: R48.target_effect, remaining_steps: R48.remaining_steps, lock_action_codes: [], lock_mode: 'fixed_minutes', run_effect: R48.run_effect,
  pace_mode: R48.pace_mode, campaign_effect: R48.campaign_effect, account_effect: R48.account_effect, login_effect: R48.login_effect,
  description: '[anh chốt 29/11, câu 11742] FB54 đăng nhóm: Facebook từ chối bài và trang nhóm ghi quản trị viên đã giới hạn tài khoản; ghi thất bại, data đóng như FB48, không tính lượt, không cộng chuỗi.',
  source: SOURCE }
const policyValues = `  (${POLICY_COLUMNS.map(col => {
  const v = POLICY[col]
  if (v === undefined || v === null) return 'NULL'
  if (Array.isArray(v)) return `ARRAY[${v.map(lit).join(', ')}]::text[]`
  return typeof v === 'number' ? String(v) : lit(v)
}).join(', ')})`

// Kết quả phải ra sau khi apply (chính sách gộp ở đăng nhóm, mọi pha): FB54 = FB48 từng trường trừ hai trường đổi.
const PHASES = ['before_send', 'in_flight', 'after_send']
const resolveSql = (code, phase) =>
  `public.aka_agent_engine_resolve_policy(${lit(code)}, NULL, ${lit(ACTION)}, ${lit(CAMPAIGN_ACTION)}, 'desktop', ${lit(phase)}) - 'policy_ids' - 'revisions'`
const changedKeys = Object.keys(CHANGED).map(k => `'${k}'`).join(' - ')
const policyChecks = PHASES.map(phase => `
  v_p := ${resolveSql(FB54.code, phase)};
  IF (v_p - ${changedKeys}) IS DISTINCT FROM ((${resolveSql(FB48.code, phase)}) - ${changedKeys})
     OR ${Object.entries(CHANGED).map(([k, v]) => `v_p->>${lit(k)} IS DISTINCT FROM ${lit(v)}`).join(' OR ')} THEN
    RAISE EXCEPTION 'V683 postflight: chính sách FB54 (%) ra % (FB48: %)', ${lit(phase)}, v_p, ${resolveSql(FB48.code, phase)};
  END IF;`).join('')

// Tín hiệu đúng dạng Desktop gửi khi dấu hiệu khớp (milestoneOutcomes.ts: dòng "thất bại" không mã, pha after_send; dấu hiệu đổi thành mã).
const rowMessage = text => `Đăng bài thất bại vào Nhóm A: ${text}`
const CLASSIFY = [FB54, FB48].map(c => [c.code, { kind: 'block', code: c.code, errorCode: c.code, message: rowMessage(c.title) }])
const classifyChecks = CLASSIFY.map(([code, signal]) => `
  SELECT c.error_code INTO v_text FROM public.aka_agent_engine_classify_signal('facebook', ${lit(ACTION)}, 'after_send', ${lit(JSON.stringify(signal))}::jsonb) c;
  IF v_text IS DISTINCT FROM ${lit(code)} THEN RAISE EXCEPTION 'V683 postflight: tín hiệu % ra %', ${lit(code)}, v_text; END IF;`).join('')

// Riêng phần mã + chính sách (đúng câu trong migration), cho DB thử của bộ kiểm Desktop (desktop-fb-smoke.cjs).
const CODES_POLICIES_SQL = `INSERT INTO public.auto_error (error_type, error_code, error_name, error_desc, noti_running_process, noti_campaign,
  disable_action_codes, counts_toward_limit, counts_toward_bad_target, disable_action_mode, zalo_error_codes, zalo_action_codes,
  is_active, is_delete, public_code, error_class, customer_title, customer_help)
VALUES
  ('engine v2', ${lit(FB54.code)}, ${lit(FB54.title)}, ${lit(`V683 (engine v2): ${FB54.scope}`)}, NULL, NULL, '{}', false, false, 'fixed_minutes',
   '{}', '{}', true, false, ${lit(FB54.pub)}, ${lit(FB54.cls)}, ${lit(FB54.title)}, ${lit(FB54.help)});

INSERT INTO public.auto_outcome_policies (${POLICY_COLUMNS.join(', ')}) VALUES
${policyValues};
`

const migration = `-- ${NAME}: đăng nhóm bị Facebook từ chối (chữ đỏ FB48 trong hộp Tạo bài viết) mà trang nhóm có băng "Quản trị viên đã giới hạn để bạn…"
-- thì báo mã mới ${FB54.pub} "${FB54.title}". Anh chốt 29/11/2026 (câu 11742 của hộp thư lỗi;
-- docs/ENGINE_V2_FACEBOOK_GROUP_MEMBER_POST_LIMITED_V683.md). Sinh bằng scripts/build-v683-sql.cjs (nguồn kiểm
-- scripts/fixtures/engine-v2-facebook/v683-live-20261129.json), không sửa tay. Chỉ dữ liệu, không DDL (không nạp lại schema PostgREST).
--   * Element mới ${ELEMENT.name}: băng trên trang nhóm (role=main, ngoài hộp thoại / bài viết / ô soạn).
--   * Bản "[engine]" của block chờ form đăng nhóm đóng (${BLOCK.id}; bộ cũ ${BLOCK.sourceId} không đổi): hết giờ, thấy chữ đỏ FB48 và có băng thì trả câu
--     ${FB54.pub}; không có băng thì vẫn câu ${FB48.pub}.
--   * Một dấu hiệu "message" ở facebook.error_signs đổi câu đó ra mã mới (dòng lịch sử đăng nhóm không mã).
--   * ${FB54.pub}: ghi thất bại, data đóng như ${FB48.pub}, không tính lượt, không cộng chuỗi; chiến dịch chạy tiếp, tài khoản không khoá.
-- Gỡ: ${ROLLBACK_NAME}.sql.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

DO $pre$
DECLARE v_n integer;
BEGIN
  IF to_regclass('supabase_migrations.schema_migrations') IS NOT NULL THEN
    IF EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE name LIKE 'migration_v683_%') THEN
      RAISE EXCEPTION 'V683: sổ migration đã có migration_v683_%%, không chạy lại';
    END IF;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = ${BLOCK.id} AND name = ${lit(BLOCK.name)} AND md5(code) = '${BLOCK.oldMd5}') THEN
    RAISE EXCEPTION 'V683: block ${BLOCK.id} khác bản đã đọc (md5 ${BLOCK.oldMd5}), đọc lại và sinh lại';
  END IF;
  SELECT count(*) INTO v_n FROM public.auto_engine_block_steps WHERE block_id = ${BLOCK.id};
  IF v_n <> 1 THEN RAISE EXCEPTION 'V683: block ${BLOCK.id} có % dòng danh mục bước, cần 1', v_n; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_engine_block_steps WHERE id = ${STEP.id} AND block_id = ${BLOCK.id} AND commit_level = ${STEP.commitLevel}
                   AND send_ops = '${JSON.stringify(STEP.sendOps)}'::jsonb AND reviewed_code_md5 = '${BLOCK.oldMd5}') THEN
    RAISE EXCEPTION 'V683: dòng danh mục bước ${STEP.id} khác bản đã đọc';
  END IF;
  IF (SELECT md5(value) FROM public.auto_system_settings WHERE key = 'facebook.error_signs') IS DISTINCT FROM '${SIGNS_BEFORE_MD5}' THEN
    RAISE EXCEPTION 'V683: dòng facebook.error_signs đã đổi';
  END IF;
  IF EXISTS (SELECT 1 FROM public.auto_elements WHERE name = ${lit(ELEMENT.name)}) THEN
    RAISE EXCEPTION 'V683: đã có element ${ELEMENT.name}';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_elements WHERE name = 'GroupPostRequestFailedNotice')
     OR NOT EXISTS (SELECT 1 FROM public.auto_elements WHERE name = 'GroupPostSubmitButtonAfterClick') THEN
    RAISE EXCEPTION 'V683: thiếu element block ${BLOCK.id} đang dùng';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_error WHERE error_code = ${lit(FB48.code)} AND public_code = ${lit(FB48.pub)} AND is_active AND NOT is_delete
                   AND error_class = ${lit(FB54.cls)}) THEN
    RAISE EXCEPTION 'V683: mã FB48 khác bản đã đọc';
  END IF;
  IF EXISTS (SELECT 1 FROM public.auto_error WHERE error_code = ${lit(FB54.code)} OR public_code = ${lit(FB54.pub)}) THEN
    RAISE EXCEPTION 'V683: đã có mã ${FB54.pub}';
  END IF;
  IF EXISTS (SELECT 1 FROM public.auto_outcome_policies WHERE source = ${lit(SOURCE)} OR error_code = ${lit(FB54.code)}) THEN
    RAISE EXCEPTION 'V683: đã có chính sách nguồn ${SOURCE} hoặc của mã mới';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_status WHERE id = 21 AND code = 'campaign_detail_failed' AND status_value = 'thất bại') THEN
    RAISE EXCEPTION 'V683: trạng thái 21 không phải "thất bại"';
  END IF;
END $pre$;

INSERT INTO public.auto_elements (name, xpath, description, category, is_builtin, staff_id, organization_id) VALUES
  (${lit(ELEMENT.name)}, ${lit(ELEMENT.xpath)}, ${lit(ELEMENT.description)}, 'facebook', true, NULL, NULL);

${EDITS.map(e => `UPDATE public.auto_blocks SET code = replace(code, ${dq(e.from)}, ${dq(e.to)}), updated_at = now()
 WHERE id = ${BLOCK.id} AND strpos(code, ${dq(e.to)}) = 0;`).join('\n')}
UPDATE public.auto_engine_block_steps SET reviewed_code_md5 = '${NEW_MD5}', updated_at = now()
 WHERE id = ${STEP.id} AND block_id = ${BLOCK.id} AND reviewed_code_md5 = '${BLOCK.oldMd5}';

UPDATE public.auto_system_settings SET value = ${lit(SIGNS_AFTER_JSON)}, updated_at = now()
 WHERE key = 'facebook.error_signs' AND md5(value) = '${SIGNS_BEFORE_MD5}';

${CODES_POLICIES_SQL}
DO $post$
DECLARE v_p jsonb; v_text text; v_n integer;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = ${BLOCK.id} AND md5(code) = '${NEW_MD5}') THEN
    RAISE EXCEPTION 'V683 postflight: code block ${BLOCK.id} không ra đúng bản mong đợi (md5 ${NEW_MD5})';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = ${BLOCK.sourceId} AND md5(code) = '${BLOCK.sourceMd5}') THEN
    RAISE EXCEPTION 'V683 postflight: block bộ cũ ${BLOCK.sourceId} bị đổi';
  END IF;
  IF EXISTS (SELECT 1 FROM public.auto_engine_block_steps WHERE block_id = ${BLOCK.id} AND reviewed_code_md5 IS DISTINCT FROM '${NEW_MD5}') THEN
    RAISE EXCEPTION 'V683 postflight: danh mục bước của block ${BLOCK.id} chưa ghi md5 mới';
  END IF;
  IF (SELECT md5(value) FROM public.auto_system_settings WHERE key = 'facebook.error_signs') IS DISTINCT FROM '${SIGNS_AFTER_MD5}' THEN
    RAISE EXCEPTION 'V683 postflight: dòng facebook.error_signs';
  END IF;
  SELECT count(*) INTO v_n FROM public.auto_elements WHERE name = ${lit(ELEMENT.name)} AND xpath = ${lit(ELEMENT.xpath)};
  IF v_n <> 1 THEN RAISE EXCEPTION 'V683 postflight: % element mới', v_n; END IF;
  SELECT count(*) INTO v_n FROM public.auto_outcome_policies WHERE source = ${lit(SOURCE)} AND is_active AND NOT is_delete;
  IF v_n <> 1 THEN RAISE EXCEPTION 'V683 postflight: % dòng chính sách mới', v_n; END IF;
  SELECT count(*) INTO v_n FROM public.auto_error WHERE is_active AND NOT is_delete AND error_code = ${lit(FB54.code)} AND public_code = ${lit(FB54.pub)}
    AND error_class = ${lit(FB54.cls)} AND customer_title = ${lit(FB54.title)} AND customer_help IS NULL;
  IF v_n <> 1 THEN RAISE EXCEPTION 'V683 postflight: % mã mới đúng câu', v_n; END IF;
${policyChecks}
${classifyChecks}
END $post$;

COMMIT;
`

const rollback = `-- Gỡ ${NAME}: trả block ${BLOCK.id}, danh mục bước ${STEP.id} và dòng facebook.error_signs về bản trước V683 (bản V673); tắt mã ${FB54.pub} và dòng
-- chính sách nguồn ${SOURCE} (không xoá: auto_engine_outcomes có thể đã giữ mã); xoá element ${ELEMENT.name} sau khi block không còn đọc. Chỉ chạy
-- khi block và dòng dấu hiệu đang đúng bản V683 (đã ai sửa sau V683 thì dừng, không ghi đè). Sinh bằng scripts/build-v683-sql.cjs.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

DO $pre$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = ${BLOCK.id} AND md5(code) = '${NEW_MD5}') THEN
    RAISE EXCEPTION 'Gỡ V683: block ${BLOCK.id} khác bản V683 (md5 ${NEW_MD5})';
  END IF;
  IF (SELECT md5(value) FROM public.auto_system_settings WHERE key = 'facebook.error_signs') IS DISTINCT FROM '${SIGNS_AFTER_MD5}' THEN
    RAISE EXCEPTION 'Gỡ V683: dòng facebook.error_signs khác bản V683';
  END IF;
END $pre$;

${[...EDITS].reverse().map(e => `UPDATE public.auto_blocks SET code = replace(code, ${dq(e.to)}, ${dq(e.from)}), updated_at = now()
 WHERE id = ${BLOCK.id};`).join('\n')}
UPDATE public.auto_engine_block_steps SET reviewed_code_md5 = '${BLOCK.oldMd5}', updated_at = now()
 WHERE id = ${STEP.id} AND block_id = ${BLOCK.id} AND reviewed_code_md5 = '${NEW_MD5}';
UPDATE public.auto_system_settings SET value = ${lit(LIVE.signs.value)}, updated_at = now()
 WHERE key = 'facebook.error_signs' AND md5(value) = '${SIGNS_AFTER_MD5}';
UPDATE public.auto_outcome_policies SET is_active = false WHERE source = ${lit(SOURCE)} AND is_active;
UPDATE public.auto_error SET is_active = false, updated_at = now() WHERE error_code = ${lit(FB54.code)};
DELETE FROM public.auto_elements WHERE name = ${lit(ELEMENT.name)};

DO $post$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = ${BLOCK.id} AND md5(code) = '${BLOCK.oldMd5}')
     OR EXISTS (SELECT 1 FROM public.auto_engine_block_steps WHERE block_id = ${BLOCK.id} AND reviewed_code_md5 IS DISTINCT FROM '${BLOCK.oldMd5}')
     OR (SELECT md5(value) FROM public.auto_system_settings WHERE key = 'facebook.error_signs') IS DISTINCT FROM '${SIGNS_BEFORE_MD5}'
     OR EXISTS (SELECT 1 FROM public.auto_outcome_policies WHERE source = ${lit(SOURCE)} AND is_active)
     OR EXISTS (SELECT 1 FROM public.auto_error WHERE error_code = ${lit(FB54.code)} AND is_active)
     OR EXISTS (SELECT 1 FROM public.auto_elements WHERE name = ${lit(ELEMENT.name)}) THEN
    RAISE EXCEPTION 'Gỡ V683: dữ liệu chưa về bản trước V683';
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
  console.log(`block ${BLOCK.id}: ${BLOCK.oldMd5} -> ${NEW_MD5}; dấu hiệu ${SIGNS_BEFORE_MD5} -> ${SIGNS_AFTER_MD5}`)
}

module.exports = { NAME, ROLLBACK_NAME, SOURCE, ACTION, CAMPAIGN_ACTION, BLOCK, STEP, FB48, FB54, ELEMENT, EDITS, NEW_CODE, NEW_MD5, SIGNS_BEFORE_MD5,
  SIGNS_AFTER_JSON, SIGNS_AFTER_MD5, NEW_SIGN, POLICY, CHANGED, PHASES, LIVE, rowMessage, CODES_POLICIES_SQL, migration, rollback }
