#!/usr/bin/env node
// Sinh migration V685 (anh chốt 29/11/2026 sau khi xem ảnh + DOM; docs/ENGINE_V2_FACEBOOK_ERROR_REVIEW_20261129.md mục 8). Chỉ dữ liệu, không
// DDL, chỉ bản "[engine]" của block (bộ cũ 30 / 38 / 2624 không đổi). Dựng trên V684: phải apply V684 trước (block 2847 lấy bản V684 làm gốc).
//   * Đăng nhóm, nút "Gửi" (ảnh + DOM yêu cầu 34): nhóm tự bật "Đăng ẩn danh" (Facebook nhớ lựa chọn cũ), nút Đăng thành "Gửi". Anh chốt nút
//     Gửi và nút Đăng là một: element fb_post_button / GroupPostSubmitButtonAfterClick nhận thêm nút "Gửi" trong hộp có công tắc ẩn danh; block
//     2847 tắt công tắc khi chiến dịch không bật ẩn danh, không tắt được thì vẫn bấm.
//   * Nhắn tin, đoạn chat cũ có nút "Tiếp tục" (ảnh + DOM yêu cầu 17 / 18): block 2855 bấm "Tiếp tục" trong suốt lúc chờ ô nhập tin. Hộp đòi mã
//     PIN không đóng được → FB56 tạm dừng chiến dịch. Bấm rồi mà nút vẫn còn → FB55, bỏ qua người này, không cộng chuỗi lỗi.
//   * Đăng nhóm "Không thể tải file" (ảnh + DOM yêu cầu 27–31): giữ FB49 như cũ (anh chốt giữ cơ chế 4 data lỗi liền thì tạm dừng). Riêng khi còn
//     vòng quay "Đang đăng" (2/5 ảnh) Facebook đã nhận bài: FB57, data đóng, không đăng lại (tránh đăng trùng), vẫn cộng chuỗi như FB49.
//   node scripts/build-v685-sql.cjs            ghi migration + bản gỡ
//   node scripts/build-v685-sql.cjs --check    chỉ kiểm file đang có khớp bộ sinh
'use strict'
const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')
const V684 = require('./build-v684-sql.cjs')

const ROOT = path.resolve(__dirname, '..')
const NAME = 'migration_v685_engine_facebook_send_button_messenger_continue'
const ROLLBACK_NAME = 'rollback_v685_engine_facebook_send_button_messenger_continue'
const SOURCE = 'v685'
const md5 = text => crypto.createHash('md5').update(text, 'utf8').digest('hex')
const lit = text => text == null ? 'NULL' : `'${String(text).replace(/'/g, "''")}'`
const LIVE = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures/engine-v2-facebook/v685-live-20261129.json'), 'utf8'))
const fragment = name => fs.readFileSync(path.join(__dirname, 'engine-v2-facebook', name), 'utf8')
const liveBlock = id => {
  const b = LIVE.blocks.find(x => x.id === id)
  if (!b || md5(b.code) !== b.md5) throw new Error(`Fixture block ${id} lệch`)
  return b
}

// ------------------------------------------------------------------ mã lỗi (câu cho khách chờ anh duyệt)
const FB55 = { code: 'err_fb_messenger_old_chat_not_opened', pub: 'FB55', cls: 'target_permanent', help: null,
  title: 'Không mở được đoạn chat cũ để gửi tin cho người này',
  scope: 'Nhắn tin: đoạn chat cũ trước mã hoá đầu cuối, đã bấm "Tiếp tục" mà không có ô nhập tin.' }
const FB56 = { code: 'err_fb_messenger_pin_required', pub: 'FB56', cls: 'account_restricted',
  title: 'Facebook yêu cầu nhập mã PIN của Messenger',
  help: 'Mở tab Trình duyệt của tài khoản, nhập mã PIN của Messenger rồi bấm Tiếp tục chiến dịch.',
  scope: 'Nhắn tin: Facebook hiện hộp đòi mã PIN của Messenger, không đóng được, không có ô nhập tin.' }
const FB57 = { code: 'err_fb_group_post_upload_failed_while_posting', pub: 'FB57', cls: 'transient', help: null,
  title: 'Facebook không tải được ảnh lên khi đang đăng, bài có thể đã lên nhóm',
  scope: 'Đăng nhóm: hộp Tạo bài viết chưa đóng, Facebook ghi "Không thể tải file của bạn lên" và còn vòng quay "Đang đăng".' }
const NEW_CODES = [FB55, FB56, FB57]
const FB49 = 'err_fb_group_post_upload_failed'
const FB19 = 'err_fb_messenger_recipient_cannot_access_chat'
const note = c => c.help ? `${c.title} (${c.pub}). ${c.help}` : `${c.title} (${c.pub}).`
if (LIVE.fbCodes[LIVE.fbCodes.length - 1] !== 'FB54') throw new Error(`Fixture: mã FB lớn nhất là ${LIVE.fbCodes.at(-1)}, cần FB54`)

const MESSENGER_ACTIONS = [
  { code: 'fb_message_friend', campaignAction: 'facebook_message_friend', stepId: 15 },
  { code: 'fb_message_stranger', campaignAction: 'facebook_message_uid', stepId: 16 }
]
const GROUP_ACTION = { code: 'fb_post_group', campaignAction: 'facebook_group_post' }

// ------------------------------------------------------------------ element
const el = name => {
  const e = LIVE.elements.find(x => x.name === name)
  if (!e) throw new Error(`Fixture thiếu element ${name}`)
  return e
}
const SEND_BRANCH_DIALOG = "//*[@role='dialog'][.//input[@role='switch']]//*[@aria-label='Gửi' and @role='button']"
const SEND_BRANCH_FORM = "//*[not(@aria-hidden)]/form[.//input[@role='switch']]//*[@role='button' and .='Gửi']"
const ELEMENT_UPDATES = [
  { name: 'fb_post_button', from: el('fb_post_button').xpath,
    to: `${el('fb_post_button').xpath.split(' | ')[0]} | ${SEND_BRANCH_DIALOG} | ${el('fb_post_button').xpath.split(' | ').slice(1).join(' | ')}` },
  { name: 'GroupPostSubmitButtonAfterClick', from: el('GroupPostSubmitButtonAfterClick').xpath,
    to: `${el('GroupPostSubmitButtonAfterClick').xpath} | ${SEND_BRANCH_FORM}` }
]
if (ELEMENT_UPDATES[0].from.split(' | ').length !== 2) throw new Error('XPath fb_post_button khác bản đã đọc')
const ELEMENTS = [
  { name: 'GroupPostPostingNotice',
    xpath: "//*[@role='dialog' or self::form]//*[@role='alert'][normalize-space(.)='Đang đăng' or normalize-space(.)='Posting']",
    description: 'V685: vòng quay "Đang đăng" trong hộp Tạo bài viết (DOM yêu cầu 27 / 31: <div role="alert">). Còn hiện lúc hết giờ là Facebook đã nhận bài.' },
  { name: 'FbMessengerContinueButton',
    xpath: "//*[@role='button' and (@aria-label='Tiếp tục' or @aria-label='Continue' or normalize-space(.)='Tiếp tục')][not(ancestor::*[@role='dialog'])]",
    description: 'V685: nút "Tiếp tục" ở đoạn chat cũ trước mã hoá đầu cuối (DOM yêu cầu 17: <div aria-label="Tiếp tục" role="button">).' },
  { name: 'FbMessengerPinDialog',
    xpath: "//*[@role='dialog'][.//text()[contains(., 'mã PIN') or contains(., 'PIN code')]]",
    description: 'V685: hộp nổi của Messenger đòi mã PIN (chưa có ảnh; khung "Thiếu lịch sử chat" ở cột trái nằm trong role=navigation, không khớp).' },
  { name: 'FbMessengerPinDialogClose',
    xpath: "//*[@role='dialog'][.//text()[contains(., 'mã PIN') or contains(., 'PIN code')]]//*[@role='button' and (@aria-label='Đóng' or @aria-label='Close')] | //*[@role='button' and @aria-label='Không khôi phục tin nhắn']",
    description: 'V685: nút đóng hộp đòi mã PIN và nút "Không khôi phục tin nhắn".' }
]
for (const e of ELEMENTS) if (LIVE.elements.some(x => x.name === e.name)) throw new Error(`Element ${e.name} đã có`)

// ------------------------------------------------------------------ block
const BLOCKS = {
  click: { id: 2847, name: '[engine] fb_click_post_button', sourceId: 30, oldCode: V684.BLOCKS.click.newCode, oldMd5: V684.BLOCKS.click.newMd5,
    sourceMd5: liveBlock(30).md5, stepIds: [2, 3] },
  message: { id: 2855, name: '[engine] fb_send_message', sourceId: 38, oldCode: liveBlock(2855).code, oldMd5: liveBlock(2855).md5,
    sourceMd5: liveBlock(38).md5, stepIds: [15, 16] },
  verify: { id: 2871, name: '[engine] fb_verify_group_post_form_closed', sourceId: 2624, oldCode: liveBlock(2871).code, oldMd5: liveBlock(2871).md5,
    sourceMd5: liveBlock(2624).md5, stepIds: [4] }
}
if (liveBlock(2847).md5 !== V684.BLOCKS.click.oldMd5) throw new Error('Block 2847 lúc đọc không phải gốc của V684')
for (const b of Object.values(BLOCKS)) {
  const steps = LIVE.steps.filter(s => s.block_id === b.id)
  if (JSON.stringify(steps.map(s => s.id).sort((x, y) => x - y)) !== JSON.stringify(b.stepIds)) throw new Error(`Fixture bước của block ${b.id} lệch`)
  const live = liveBlock(b.id)
  if (live.name !== b.name) throw new Error(`Tên block ${b.id} lệch`)
}

const EDITS = {
  click: [{
    from: 'await page.waitForSelector(btn, { timeout: nextClicked ? 45000 : 10000 })\n',
    to: 'await page.waitForSelector(btn, { timeout: nextClicked ? 45000 : 10000 })\n' + fragment('v685-anonymous-off.fragment.js')
  }, {
    from: '      return { ok: true, posted: true, submitClosed: true, publishTimeoutMs, postClicks }\n',
    to: '      return { ok: true, posted: true, submitClosed: true, publishTimeoutMs, postClicks, anonymousSwitchOff }\n'
  }, {
    from: 'return { posted: true, postClicks }\n',
    to: 'return { posted: true, postClicks, anonymousSwitchOff }\n'
  }],
  message: [{
    from: [
      '  // Đóng dialog E2EE "Tiếp tục" nếu hiện',
      '  try {',
      `    const cont = '//*[@role="button" and .="Tiếp tục"]'`,
      '    const found = await page.waitForSelector(cont, { timeout: 2000 })',
      '    if (found) {',
      '      await page.click(cont)',
      '      await helpers.sleep(2000, signal)',
      '    }',
      '  } catch (e) { /* không có -> bỏ qua */ }',
      '',
      "  const box = await helpers.element('fb_messenger_textbox')",
      '  try {',
      '    await page.waitForSelector(box, { timeout: 15000 })',
      '  } catch (textboxError) {',
      ''
    ].join('\n'),
    to: fragment('v685-messenger-open.fragment.js')
  }, {
    from: '  return { ok: true, content: text, rewrittenContent: shouldRewriteContentEachRun }\n',
    to: '  return { ok: true, content: text, rewrittenContent: shouldRewriteContentEachRun, continueClicks: vars.facebookMessengerContinueClicks || 0 }\n'
  }, {
    from: '  return { ok: false, error: e.message }\n',
    to: '  return { ok: false, error: e.message, continueClicks: vars.facebookMessengerContinueClicks || 0 }\n'
  }],
  verify: [{
    from: "const memberPostLimitNotice = await helpers.element('GroupMemberPostLimitNotice');\n",
    to: "const memberPostLimitNotice = await helpers.element('GroupMemberPostLimitNotice');\n" +
      `const postingNotice = await helpers.element('${ELEMENTS[0].name}');\n`
  }, {
    from: "    message = 'Facebook không tải được ảnh hoặc video lên';\n",
    to: [
      '    // V685: còn vòng quay "Đang đăng" là Facebook đã nhận bài, bài có thể đã lên nhóm (ảnh + DOM yêu cầu 27 / 31): câu riêng (FB57) để data',
      '    // không về hàng đợi đăng lại. Không còn vòng quay thì như V597 (FB49).',
      '    message = await hasVisibleElement(postingNotice)',
      `      ? '${FB57.title}'`,
      "      : 'Facebook không tải được ảnh hoặc video lên';",
      ''
    ].join('\n')
  }]
}

const Q = '$v685$'
for (const [key, block] of Object.entries(BLOCKS)) {
  let code = block.oldCode
  for (const edit of EDITS[key]) {
    if (code.split(edit.from).length !== 2) throw new Error(`Block ${block.id}: đoạn code cần sửa phải xuất hiện đúng một lần`)
    code = code.replace(edit.from, () => edit.to)
  }
  for (const edit of EDITS[key]) if (code.split(edit.to).length !== 2) throw new Error(`Block ${block.id}: đoạn code mới phải xuất hiện đúng một lần`)
  for (const text of [block.oldCode, code, ...EDITS[key].flatMap(e => [e.from, e.to])]) if (text.includes(Q)) throw new Error('Code chứa $v685$')
  block.newCode = code
  block.newMd5 = md5(code)
}
const dq = text => `${Q}${text}${Q}`
const allBlocks = Object.entries(BLOCKS)

// ------------------------------------------------------------------ dấu hiệu
const SIGNS_BEFORE_JSON = LIVE.signs.value
const SIGNS_BEFORE_MD5 = md5(SIGNS_BEFORE_JSON)
const SIGNS_BEFORE = JSON.parse(SIGNS_BEFORE_JSON)
if (JSON.stringify(SIGNS_BEFORE) !== SIGNS_BEFORE_JSON) throw new Error('Dòng dấu hiệu không phải JSON gọn')
const NEW_SIGNS = [
  { code: FB55.code, source: 'message', actions: MESSENGER_ACTIONS.map(a => a.code), phases: [], replaces: [], texts: [FB55.title] },
  { code: FB56.code, source: 'message', actions: MESSENGER_ACTIONS.map(a => a.code), phases: [], replaces: [], texts: [FB56.title] },
  { code: FB57.code, source: 'message', actions: [GROUP_ACTION.code], phases: [], replaces: [], texts: [FB57.title] }
]
for (const s of SIGNS_BEFORE) {
  if (NEW_CODES.some(c => c.code === s.code)) throw new Error(`Đã có dấu hiệu ${s.code}`)
  for (const t of s.texts) for (const c of NEW_CODES) {
    if (c.title.toLowerCase().includes(t.toLowerCase()) || t.toLowerCase().includes(c.title.toLowerCase())) throw new Error(`Chữ dấu hiệu ${s.code} trùng câu ${c.pub}`)
  }
}
const SIGNS_AFTER_JSON = JSON.stringify([...SIGNS_BEFORE, ...NEW_SIGNS])
const SIGNS_AFTER_MD5 = md5(SIGNS_AFTER_JSON)

// ------------------------------------------------------------------ chính sách
const POLICY_COLUMNS = ['error_code', 'action_code', 'campaign_action_id', 'detail_status_id', 'detail_mode', 'log_template', 'campaign_note_template',
  'quota_effect', 'target_streak_effect', 'streak_threshold', 'target_effect', 'remaining_steps', 'lock_action_codes', 'lock_mode', 'run_effect',
  'pace_mode', 'campaign_effect', 'account_effect', 'login_effect', 'description', 'source']
const livePolicy = (code, action) => {
  const p = LIVE.policies.find(x => x.error_code === code && x.action_code === action && !x.campaign_action_id)
  if (!p) throw new Error(`Fixture thiếu chính sách ${code} / ${action}`)
  return p
}
const P49 = livePolicy(FB49, GROUP_ACTION.code)
if (P49.target_effect !== 'requeue' || P49.target_streak_effect !== 'increment' || P49.quota_effect !== 'no_count' || P49.detail_status_id !== 21
  || P49.campaign_effect !== 'none' || P49.streak_threshold != null) throw new Error('Chính sách FB49 khác bản đã đọc')
for (const a of MESSENGER_ACTIONS) {
  const p = livePolicy(FB19, a.code)
  if (p.target_effect !== 'complete' || p.target_streak_effect !== 'ignore' || p.quota_effect !== 'no_count' || p.remaining_steps !== 'continue'
    || p.run_effect !== 'continue' || p.campaign_effect !== 'none') throw new Error('Chính sách FB19 khác bản đã đọc')
}
const BASE = { campaign_action_id: null, lock_action_codes: [], lock_mode: 'fixed_minutes', account_effect: 'none', login_effect: 'none', streak_threshold: null, source: SOURCE }
const POLICIES = [
  ...MESSENGER_ACTIONS.map(a => ({ ...BASE, error_code: FB55.code, action_code: a.code, detail_status_id: 21, detail_mode: 'write', log_template: FB55.title,
    campaign_note_template: note(FB55), quota_effect: 'no_count', target_streak_effect: 'ignore', target_effect: 'complete', remaining_steps: 'continue',
    run_effect: 'continue', pace_mode: 'full', campaign_effect: 'none',
    description: '[anh chốt 29/11] FB55 nhắn tin: đoạn chat cũ, bấm "Tiếp tục" mà không mở được ô nhập tin; như FB19 (data đóng, thất bại, không tính lượt, không cộng chuỗi, chạy tiếp).' })),
  ...MESSENGER_ACTIONS.map(a => ({ ...BASE, error_code: FB56.code, action_code: a.code, detail_status_id: 21, detail_mode: 'write', log_template: FB56.title,
    campaign_note_template: note(FB56), quota_effect: 'no_count', target_streak_effect: 'ignore', target_effect: 'requeue', remaining_steps: 'skip',
    run_effect: 'end_unit', pace_mode: 'none', campaign_effect: 'pause',
    description: '[anh chốt 29/11] FB56 nhắn tin: Facebook đòi mã PIN của Messenger; tạm dừng chiến dịch ngay, data về hàng đợi, không tính lượt, không cộng chuỗi.' })),
  { ...BASE, error_code: FB57.code, action_code: GROUP_ACTION.code, detail_status_id: 21, detail_mode: 'write', log_template: '{message}',
    campaign_note_template: null, quota_effect: 'count', target_streak_effect: 'increment', target_effect: 'complete', remaining_steps: 'skip',
    run_effect: 'continue', pace_mode: 'full', campaign_effect: 'none',
    description: '[anh chốt 29/11] FB57 đăng nhóm: không tải được tệp lên khi đang "Đang đăng"; như FB49 (cộng chuỗi, 4 data liền thì tạm dừng) nhưng data đóng, không đăng lại (tránh đăng trùng), tính lượt.' }
]
const policyValues = POLICIES.map(p => `  (${POLICY_COLUMNS.map(col => {
  const v = p[col]
  if (v === undefined || v === null) return 'NULL'
  if (Array.isArray(v)) return `ARRAY[${v.map(lit).join(', ')}]::text[]`
  return typeof v === 'number' ? String(v) : lit(v)
}).join(', ')})`).join(',\n')

const PHASES = ['before_send', 'in_flight', 'after_send']
const resolveSql = (code, action, campaignAction, phase) =>
  `public.aka_agent_engine_resolve_policy(${lit(code)}, NULL, ${lit(action)}, ${lit(campaignAction)}, 'desktop', ${lit(phase)}) - 'policy_ids' - 'revisions'`
const EXPECT = [
  ...MESSENGER_ACTIONS.map(a => [FB55.code, a, { target_effect: 'complete', target_streak_effect: 'ignore', campaign_effect: 'none', quota_effect: 'no_count',
    detail_status_id: '21', run_effect: 'continue', remaining_steps: 'continue', log_template: FB55.title, campaign_note_template: note(FB55) }]),
  ...MESSENGER_ACTIONS.map(a => [FB56.code, a, { target_effect: 'requeue', target_streak_effect: 'ignore', campaign_effect: 'pause', quota_effect: 'no_count',
    detail_status_id: '21', run_effect: 'end_unit', remaining_steps: 'skip', log_template: FB56.title, campaign_note_template: note(FB56) }]),
  [FB57.code, GROUP_ACTION, { target_effect: 'complete', target_streak_effect: 'increment', campaign_effect: 'none', quota_effect: 'count',
    detail_status_id: '21', run_effect: 'continue', remaining_steps: 'skip', log_template: '{message}', streak_threshold: null }]
]
const policyChecks = EXPECT.flatMap(([code, a, fields]) => PHASES.map(phase => `
    v_p := ${resolveSql(code, a.code, a.campaignAction, phase)};
    IF ${Object.entries(fields).map(([k, v]) => `v_p->>${lit(k)} IS DISTINCT FROM ${v === null ? 'NULL' : lit(v)}`).join('\n       OR ')} THEN
      RAISE EXCEPTION 'V685 postflight: chính sách % / % (%) ra %', ${lit(code)}, ${lit(a.code)}, ${lit(phase)}, v_p;
    END IF;`)).join('')
const CLASSIFY = [
  ...MESSENGER_ACTIONS.flatMap(a => [FB55, FB56].map(c => [c.code, a.code, { kind: 'block', code: c.code, errorCode: c.code, message: `Lỗi nhắn tin đến Khách Thử: ${c.title}` }])),
  [FB57.code, GROUP_ACTION.code, { kind: 'block', code: FB57.code, errorCode: FB57.code, message: `Đăng bài thất bại vào Nhóm A: ${FB57.title}` }]
]
const classifyChecks = CLASSIFY.map(([code, action, signal]) => `
    SELECT c.error_code INTO v_text FROM public.aka_agent_engine_classify_signal('facebook', ${lit(action)}, 'before_send', ${lit(JSON.stringify(signal))}::jsonb) c;
    IF v_text IS DISTINCT FROM ${lit(code)} THEN RAISE EXCEPTION 'V685 postflight: tín hiệu % ra %', ${lit(code)}, v_text; END IF;`).join('')

const elementValues = ELEMENTS.map(e => `  (${lit(e.name)}, ${lit(e.xpath)}, ${lit(e.description)}, 'facebook', true, NULL, NULL)`).join(',\n')
const elementNames = ELEMENTS.map(e => lit(e.name)).join(', ')
const newCodeList = NEW_CODES.map(c => lit(c.code)).join(', ')
const newPubList = NEW_CODES.map(c => lit(c.pub)).join(', ')
const errorValues = NEW_CODES.map(c => `  ('engine v2', ${lit(c.code)}, ${lit(c.title)}, ${lit(`V685 (engine v2): ${c.scope}`)}, NULL, NULL, '{}', false, false, 'fixed_minutes',
   '{}', '{}', true, false, ${lit(c.pub)}, ${lit(c.cls)}, ${lit(c.title)}, ${lit(c.help)})`).join(',\n')
const CODES_POLICIES_SQL = `INSERT INTO public.auto_error (error_type, error_code, error_name, error_desc, noti_running_process, noti_campaign,
  disable_action_codes, counts_toward_limit, counts_toward_bad_target, disable_action_mode, zalo_error_codes, zalo_action_codes,
  is_active, is_delete, public_code, error_class, customer_title, customer_help)
VALUES
${errorValues};

INSERT INTO public.auto_outcome_policies (${POLICY_COLUMNS.join(', ')}) VALUES
${policyValues};
`
const stepIdsOf = b => b.stepIds.join(', ')

const migration = `-- ${NAME}: ba lỗi Facebook anh chốt 29/11/2026 sau khi xem ảnh + DOM (docs/ENGINE_V2_FACEBOOK_ERROR_REVIEW_20261129.md mục 8). Sinh bằng
-- scripts/build-v685-sql.cjs (nguồn kiểm scripts/fixtures/engine-v2-facebook/v685-live-20261129.json), không sửa tay. Chỉ dữ liệu, không DDL
-- (không nạp lại schema PostgREST). Phải apply V684 trước. Bộ cũ block 30 / 38 / 2624 không đổi.
--   * Đăng nhóm, nút "Gửi" (yêu cầu 34): element fb_post_button / GroupPostSubmitButtonAfterClick nhận thêm nút "Gửi" trong hộp có công tắc ẩn danh;
--     block ${BLOCKS.click.id} tắt công tắc ẩn danh khi chiến dịch không bật ẩn danh (không tắt được thì vẫn bấm "Gửi").
--   * Nhắn tin, nút "Tiếp tục" (yêu cầu 17 / 18): block ${BLOCKS.message.id} bấm "Tiếp tục" trong lúc chờ ô nhập tin; FB55 "${FB55.title}" (bỏ qua người
--     này, không cộng chuỗi); FB56 "${FB56.title}" (tạm dừng chiến dịch).
--   * Đăng nhóm "Không thể tải file" (yêu cầu 27–31): FB49 giữ nguyên; còn vòng quay "Đang đăng" thì FB57 "${FB57.title}" (data đóng, không đăng lại,
--     tính lượt, cộng chuỗi như FB49).
-- Gỡ: ${ROLLBACK_NAME}.sql.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

DO $pre$
DECLARE v_n integer;
BEGIN
  IF to_regclass('supabase_migrations.schema_migrations') IS NOT NULL THEN
    IF EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE name LIKE 'migration_v685_%') THEN
      RAISE EXCEPTION 'V685: sổ migration đã có migration_v685_%%, không chạy lại';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE name = ${lit(V684.NAME)}) THEN
      RAISE EXCEPTION 'V685: chưa apply V684, apply V684 trước';
    END IF;
  END IF;
${allBlocks.map(([, b]) => `  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = ${b.id} AND name = ${lit(b.name)} AND md5(code) = '${b.oldMd5}') THEN
    RAISE EXCEPTION 'V685: block ${b.id} khác bản đã đọc (md5 ${b.oldMd5}), đọc lại và sinh lại';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = ${b.sourceId} AND md5(code) = '${b.sourceMd5}') THEN
    RAISE EXCEPTION 'V685: block bộ cũ ${b.sourceId} khác bản đã đọc';
  END IF;
  SELECT count(*) INTO v_n FROM public.auto_engine_block_steps WHERE block_id = ${b.id};
  IF v_n <> ${b.stepIds.length} THEN RAISE EXCEPTION 'V685: block ${b.id} có % dòng danh mục bước, cần ${b.stepIds.length}', v_n; END IF;
  SELECT count(*) INTO v_n FROM public.auto_engine_block_steps WHERE id IN (${stepIdsOf(b)}) AND block_id = ${b.id} AND reviewed_code_md5 = '${b.oldMd5}';
  IF v_n <> ${b.stepIds.length} THEN RAISE EXCEPTION 'V685: dòng danh mục bước ${b.stepIds.join(' / ')} khác bản đã đọc'; END IF;`).join('\n')}
${ELEMENT_UPDATES.map(u => `  IF NOT EXISTS (SELECT 1 FROM public.auto_elements WHERE name = ${lit(u.name)} AND xpath = ${lit(u.from)}) THEN
    RAISE EXCEPTION 'V685: XPath element ${u.name} khác bản đã đọc';
  END IF;`).join('\n')}
  IF NOT EXISTS (SELECT 1 FROM public.auto_elements WHERE name = 'fb_group_post_anonymous_switch')
     OR NOT EXISTS (SELECT 1 FROM public.auto_elements WHERE name = 'GroupMemberPostLimitNotice')
     OR NOT EXISTS (SELECT 1 FROM public.auto_elements WHERE name = 'fb_messenger_textbox') THEN
    RAISE EXCEPTION 'V685: thiếu element block đang dùng';
  END IF;
  IF EXISTS (SELECT 1 FROM public.auto_elements WHERE name IN (${elementNames})) THEN RAISE EXCEPTION 'V685: đã có element mới'; END IF;
  IF (SELECT md5(value) FROM public.auto_system_settings WHERE key = 'facebook.error_signs') IS DISTINCT FROM '${SIGNS_BEFORE_MD5}' THEN
    RAISE EXCEPTION 'V685: dòng facebook.error_signs đã đổi';
  END IF;
  IF EXISTS (SELECT 1 FROM public.auto_error WHERE error_code IN (${newCodeList}) OR public_code IN (${newPubList})) THEN
    RAISE EXCEPTION 'V685: đã có mã FB55 / FB56 / FB57';
  END IF;
  IF EXISTS (SELECT 1 FROM public.auto_outcome_policies WHERE source = ${lit(SOURCE)} OR error_code IN (${newCodeList})) THEN
    RAISE EXCEPTION 'V685: đã có chính sách nguồn ${SOURCE} hoặc của mã mới';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_status WHERE id = 21 AND code = 'campaign_detail_failed' AND status_value = 'thất bại') THEN
    RAISE EXCEPTION 'V685: trạng thái 21 không phải "thất bại"';
  END IF;
END $pre$;

INSERT INTO public.auto_elements (name, xpath, description, category, is_builtin, staff_id, organization_id) VALUES
${elementValues};
${ELEMENT_UPDATES.map(u => `UPDATE public.auto_elements SET xpath = ${lit(u.to)} WHERE name = ${lit(u.name)} AND xpath = ${lit(u.from)};`).join('\n')}

${allBlocks.map(([key, b]) => EDITS[key].map(e => `UPDATE public.auto_blocks SET code = replace(code, ${dq(e.from)}, ${dq(e.to)}), updated_at = now()
 WHERE id = ${b.id} AND strpos(code, ${dq(e.to)}) = 0;`).join('\n')).join('\n')}
${allBlocks.map(([, b]) => `UPDATE public.auto_engine_block_steps SET reviewed_code_md5 = '${b.newMd5}', updated_at = now()
 WHERE id IN (${stepIdsOf(b)}) AND block_id = ${b.id} AND reviewed_code_md5 = '${b.oldMd5}';`).join('\n')}

UPDATE public.auto_system_settings SET value = ${lit(SIGNS_AFTER_JSON)}, updated_at = now()
 WHERE key = 'facebook.error_signs' AND md5(value) = '${SIGNS_BEFORE_MD5}';

${CODES_POLICIES_SQL}
DO $post$
DECLARE v_p jsonb; v_text text; v_n integer;
BEGIN
${allBlocks.map(([, b]) => `  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = ${b.id} AND md5(code) = '${b.newMd5}') THEN
    RAISE EXCEPTION 'V685 postflight: code block ${b.id} không ra đúng bản mong đợi (md5 ${b.newMd5})';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = ${b.sourceId} AND md5(code) = '${b.sourceMd5}') THEN
    RAISE EXCEPTION 'V685 postflight: block bộ cũ ${b.sourceId} bị đổi';
  END IF;
  IF EXISTS (SELECT 1 FROM public.auto_engine_block_steps WHERE block_id = ${b.id} AND reviewed_code_md5 IS DISTINCT FROM '${b.newMd5}') THEN
    RAISE EXCEPTION 'V685 postflight: danh mục bước của block ${b.id} chưa ghi md5 mới';
  END IF;`).join('\n')}
  SELECT count(*) INTO v_n FROM public.auto_elements WHERE (name, xpath) IN (${[...ELEMENTS.map(e => [e.name, e.xpath]), ...ELEMENT_UPDATES.map(u => [u.name, u.to])]
    .map(([n, x]) => `(${lit(n)}, ${lit(x)})`).join(',\n    ')});
  IF v_n <> ${ELEMENTS.length + ELEMENT_UPDATES.length} THEN RAISE EXCEPTION 'V685 postflight: % element đúng', v_n; END IF;
  IF (SELECT md5(value) FROM public.auto_system_settings WHERE key = 'facebook.error_signs') IS DISTINCT FROM '${SIGNS_AFTER_MD5}' THEN
    RAISE EXCEPTION 'V685 postflight: dòng facebook.error_signs';
  END IF;
  SELECT count(*) INTO v_n FROM public.auto_outcome_policies WHERE source = ${lit(SOURCE)} AND is_active AND NOT is_delete;
  IF v_n <> ${POLICIES.length} THEN RAISE EXCEPTION 'V685 postflight: % dòng chính sách mới', v_n; END IF;
  SELECT count(*) INTO v_n FROM public.auto_error WHERE is_active AND NOT is_delete AND (error_code, public_code, error_class, customer_title) IN (
    ${NEW_CODES.map(c => `(${lit(c.code)}, ${lit(c.pub)}, ${lit(c.cls)}, ${lit(c.title)})`).join(',\n    ')});
  IF v_n <> ${NEW_CODES.length} THEN RAISE EXCEPTION 'V685 postflight: % mã mới đúng câu', v_n; END IF;
  IF to_regprocedure('public.aka_agent_engine_resolve_policy(text,bigint,text,text,text,text)') IS NOT NULL THEN
${policyChecks}
  END IF;
  IF to_regprocedure('public.aka_agent_engine_classify_signal(text,text,text,jsonb)') IS NOT NULL THEN
${classifyChecks}
  END IF;
END $post$;

COMMIT;
`

const rollback = `-- Gỡ ${NAME}: trả block ${allBlocks.map(([, b]) => b.id).join(' / ')}, dòng danh mục bước, hai element đã sửa và dòng facebook.error_signs về bản
-- trước V685; tắt ba mã FB55 / FB56 / FB57 và các dòng chính sách nguồn ${SOURCE} (không xoá: auto_engine_outcomes có thể đã giữ mã); xoá element
-- mới. Chỉ chạy khi block và dòng dấu hiệu đang đúng bản V685 (đã ai sửa sau V685 thì dừng). Sinh bằng scripts/build-v685-sql.cjs.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

DO $pre$
BEGIN
${allBlocks.map(([, b]) => `  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = ${b.id} AND md5(code) = '${b.newMd5}') THEN
    RAISE EXCEPTION 'Gỡ V685: block ${b.id} khác bản V685 (md5 ${b.newMd5})';
  END IF;`).join('\n')}
  IF (SELECT md5(value) FROM public.auto_system_settings WHERE key = 'facebook.error_signs') IS DISTINCT FROM '${SIGNS_AFTER_MD5}' THEN
    RAISE EXCEPTION 'Gỡ V685: dòng facebook.error_signs khác bản V685';
  END IF;
END $pre$;

${allBlocks.map(([key, b]) => [...EDITS[key]].reverse().map(e => `UPDATE public.auto_blocks SET code = replace(code, ${dq(e.to)}, ${dq(e.from)}), updated_at = now()
 WHERE id = ${b.id};`).join('\n')).join('\n')}
${allBlocks.map(([, b]) => `UPDATE public.auto_engine_block_steps SET reviewed_code_md5 = '${b.oldMd5}', updated_at = now()
 WHERE id IN (${stepIdsOf(b)}) AND block_id = ${b.id} AND reviewed_code_md5 = '${b.newMd5}';`).join('\n')}
${ELEMENT_UPDATES.map(u => `UPDATE public.auto_elements SET xpath = ${lit(u.from)} WHERE name = ${lit(u.name)} AND xpath = ${lit(u.to)};`).join('\n')}
UPDATE public.auto_system_settings SET value = ${lit(SIGNS_BEFORE_JSON)}, updated_at = now()
 WHERE key = 'facebook.error_signs' AND md5(value) = '${SIGNS_AFTER_MD5}';
UPDATE public.auto_outcome_policies SET is_active = false WHERE source = ${lit(SOURCE)} AND is_active;
UPDATE public.auto_error SET is_active = false, updated_at = now() WHERE error_code IN (${newCodeList});
DELETE FROM public.auto_elements WHERE name IN (${elementNames});

DO $post$
BEGIN
  IF ${allBlocks.map(([, b]) => `NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = ${b.id} AND md5(code) = '${b.oldMd5}')`).join('\n     OR ')}
     OR (SELECT md5(value) FROM public.auto_system_settings WHERE key = 'facebook.error_signs') IS DISTINCT FROM '${SIGNS_BEFORE_MD5}'
${ELEMENT_UPDATES.map(u => `     OR NOT EXISTS (SELECT 1 FROM public.auto_elements WHERE name = ${lit(u.name)} AND xpath = ${lit(u.from)})`).join('\n')} THEN
    RAISE EXCEPTION 'Gỡ V685: dữ liệu chưa về bản trước V685';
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
  for (const [, b] of allBlocks) console.log(`block ${b.id}: ${b.oldMd5} -> ${b.newMd5}`)
}

module.exports = { NAME, ROLLBACK_NAME, SOURCE, LIVE, BLOCKS, EDITS, ELEMENTS, ELEMENT_UPDATES, NEW_CODES, FB55, FB56, FB57, MESSENGER_ACTIONS, GROUP_ACTION,
  POLICIES, PHASES, SIGNS_BEFORE_JSON, SIGNS_BEFORE_MD5, SIGNS_AFTER_JSON, SIGNS_AFTER_MD5, CODES_POLICIES_SQL, migration, rollback }
