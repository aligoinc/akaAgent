#!/usr/bin/env node
// Sinh migration V703 (anh chốt 01/12/2026, câu 11890 của hộp thư lỗi; docs/ENGINE_V2_FACEBOOK_GROUP_POST_POSTING_WAIT_V703.md): đăng nhóm ra FB42
// "Form đăng bài chưa đóng sau # giây" gồm ba tình huống khác nhau, tách theo điều Facebook đang hiện.
//   * Còn vòng quay "Đang đăng" lúc hết hạn 60 / 180 giây (10/10 DOM "Đang đăng"; kiểm trên nhóm thật 7/8 bài sau đó đã lên, 65–152 giây): block
//     2871 chờ tiếp tới 5 phút tính từ cú bấm Đăng, hộp đóng lúc nào thì đi tiếp lúc đó. Hết 5 phút vẫn "Đang đăng" → FB30, xử lý như FB42.
//   * Chữ đỏ "Bạn tạm thời bị chặn thực hiện thao tác này" → FB05 (mã có sẵn), xử lý như FB50: dừng chiến dịch ngay, data về hàng đợi.
//   * Chữ đỏ "Network request timed out" (một bài đã lên, một bài không) → FB30.
// Không thêm mã mới (FB05 = auto_error 64, FB30 = 89 có từ V346 / V495, câu giữ nguyên); dòng chính sách riêng cho fb_post_group. Hết hạn mà
// không còn vòng quay và không chữ đỏ nào thì vẫn FB42 như cũ; FB02 dò sớm, FB48 / FB49 / FB50 / FB54 / FB56 giữ nguyên.
// Chỉ dữ liệu (không DDL, không nạp lại schema PostgREST), chỉ bản "[engine]" của block, không cần phát hành app.
//   node scripts/build-v703-sql.cjs            ghi migration + bản gỡ
//   node scripts/build-v703-sql.cjs --check    chỉ kiểm file đang có khớp bộ sinh
'use strict'
const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')

const ROOT = path.resolve(__dirname, '..')
const NAME = 'migration_v703_engine_facebook_group_post_posting_wait'
const ROLLBACK_NAME = 'rollback_v703_engine_facebook_group_post_posting_wait'
const SOURCE = 'v703'
const md5 = text => crypto.createHash('md5').update(text, 'utf8').digest('hex')
const lit = text => text == null ? 'NULL' : `'${String(text).replace(/'/g, "''")}'`
const LIVE = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures/engine-v2-facebook/v703-live-20261201.json'), 'utf8'))

const ACTION = 'fb_post_group'
const CAMPAIGN_ACTION = 'facebook_group_post'
const BLOCK = { id: 2871, name: '[engine] fb_verify_group_post_form_closed', sourceId: 2624, oldMd5: '1a6f21c17e0b8dad59e1bf221798a951',
  sourceMd5: 'e433ac1a58ac08535c53010fdc5e9ba7' }
const STEP = { id: 4, commitLevel: 1, sendOps: [] }
const SIGNS_BEFORE_MD5 = 'a2a3221d43391e079faaadf6933071d4'
const POSTING_MAX_MS = 300000
if (LIVE.block.id !== BLOCK.id || LIVE.block.name !== BLOCK.name || md5(LIVE.block.code) !== BLOCK.oldMd5 || LIVE.block.md5 !== BLOCK.oldMd5) {
  throw new Error('Fixture block 2871 lệch')
}
if (LIVE.sourceBlock.id !== BLOCK.sourceId || LIVE.sourceBlock.md5 !== BLOCK.sourceMd5) throw new Error('Fixture block bộ cũ 2624 lệch')
if (LIVE.copy.source_block_id !== BLOCK.sourceId || LIVE.copy.engine_block_id !== BLOCK.id || LIVE.stepCount !== 1 || LIVE.step.id !== STEP.id
  || LIVE.step.block_id !== BLOCK.id || LIVE.step.reviewed_code_md5 !== BLOCK.oldMd5 || LIVE.step.commit_level !== STEP.commitLevel
  || JSON.stringify(LIVE.step.send_ops) !== '[]') throw new Error('Fixture danh mục bước / sổ chép lệch')
if (LIVE.nodes.length !== 1 || LIVE.nodes[0].wf !== 321 || LIVE.nodes[0].node !== 'verify_submit') throw new Error('Fixture: block 2871 phải chỉ ở node verify_submit của workflow 321')
if (md5(LIVE.signs.value) !== SIGNS_BEFORE_MD5 || LIVE.signs.md5 !== SIGNS_BEFORE_MD5) throw new Error('Fixture dấu hiệu lệch')
if (LIVE.statuses['21'] !== 'thất bại') throw new Error('Fixture: trạng thái 21 không phải "thất bại"')

// Hai mã có sẵn (câu khách thấy không đổi) và hai mã lấy chính sách làm mẫu.
const FB30 = { code: 'err_fb_post_not_confirmed', pub: 'FB30', cls: 'unknown_delivery', title: 'Chưa xác nhận được bài đã đăng' }
const FB05 = { code: 'err_fb_feature_blocked', pub: 'FB05', cls: 'account_restricted', title: 'Facebook đang tạm chặn tính năng này của tài khoản' }
const FB42 = { code: 'err_engine_fb_action_failed', pub: 'FB42', cls: 'target_permanent' }
const FB50 = { code: 'err_fb_account_access_limited', pub: 'FB50', cls: 'account_restricted' }
const CODES = [FB30, FB05]
for (const c of [FB30, FB05, FB42, FB50]) {
  const e = LIVE.errors[c.pub]
  if (!e || e.error_code !== c.code || e.error_class !== c.cls || (c.title && e.customer_title !== c.title) || !e.is_active || e.is_delete) {
    throw new Error(`Fixture mã ${c.pub} lệch`)
  }
}

// Chữ đỏ Facebook ghi trong hộp Tạo bài viết (DOM yêu cầu 49 / 55 / 56 / 58): chỉ trong hộp thoại / form, bỏ ô soạn để chữ khách gõ không bị nhận
// nhầm. Sửa ở màn Element khi Facebook đổi chữ.
const notice = text => `//*[@role='dialog' or self::form]//text()[contains(., '${text}')][not(ancestor::*[@contenteditable='true'])]/..`
const ELEMENTS = [
  { name: 'GroupPostTemporarilyBlockedNotice', xpath: notice('tạm thời bị chặn thực hiện thao tác này'),
    description: 'V703: chữ đỏ "Bạn tạm thời bị chặn thực hiện thao tác này" trong hộp Tạo bài viết; block 2871 báo FB05. Thêm bản tiếng Anh bằng | khi có mẫu.' },
  { name: 'GroupPostNetworkTimeoutNotice', xpath: notice('Network request timed out'),
    description: 'V703: chữ đỏ "Network request timed out" trong hộp Tạo bài viết (bài có thể đã lên hoặc chưa); block 2871 báo FB30.' }
]
for (const e of ELEMENTS) if (LIVE.elements.some(x => x.name === e.name)) throw new Error(`Element ${e.name} đã có`)
const USED_ELEMENTS = ['GroupPostSubmitButtonAfterClick', 'GroupPostRequestFailedNotice', 'GroupPostUploadFailedNotice', 'GroupPostPostingNotice',
  'GroupPostFrequencyLimitNotice', 'GroupPostAccountAccessLimitedNotice', 'GroupMemberPostLimitNotice']
for (const name of USED_ELEMENTS) if (!LIVE.elements.some(e => e.name === name)) throw new Error(`Fixture thiếu element ${name}`)

// Chú thích trong code block không ghi số migration (đổi số thì md5 code không đổi).
const EDITS = [
  {
    from: "const postingNotice = await helpers.element('GroupPostPostingNotice');\n",
    to: "const postingNotice = await helpers.element('GroupPostPostingNotice');\n" +
      `const temporarilyBlockedNotice = await helpers.element('${ELEMENTS[0].name}');\n` +
      `const networkTimeoutNotice = await helpers.element('${ELEMENTS[1].name}');\n`
  },
  {
    from: 'let frequencyLimitSeen = 0;\n',
    to: [
      'let frequencyLimitSeen = 0;',
      `const postingMaxMs = ${POSTING_MAX_MS};`,
      'let postingWaited = false;',
      'let postingGoneRounds = 0;',
      'let stillPosting = false;',
      "let reason = '';",
      ''
    ].join('\n')
  },
  {
    from: 'while (true) {\n',
    to: [
      'async function hasAnyNotice() {',
      '  for (const notice of [uploadFailedNotice, frequencyLimitError, accountAccessLimitedNotice, temporarilyBlockedNotice, requestFailedNotice, networkTimeoutNotice]) {',
      '    if (await hasVisibleElement(notice)) return true;',
      '  }',
      '  return false;',
      '}',
      '',
      'while (true) {',
      ''
    ].join('\n')
  },
  {
    from: [
      '  const remainingMs = publishTimeoutMs - (Date.now() - publishStarted);',
      '  if (remainingMs <= 0) break;',
      '  await helpers.sleep(Math.min(500, remainingMs), signal);',
      ''
    ].join('\n'),
    to: [
      '  const waitedMs = Date.now() - publishStarted;',
      '  const remainingMs = publishTimeoutMs - waitedMs;',
      '  if (remainingMs <= 0) {',
      '    // Hết hạn mà vòng quay "Đang đăng" còn hiện là Facebook vẫn đang xử lý bài (kiểm trên nhóm thật: phần lớn bài sau đó đã lên): chờ tiếp tới',
      '    // postingMaxMs tính từ cú bấm Đăng. Đã có chữ đỏ thì không chờ thêm. Vòng quay mất 2 vòng liền mà hộp chưa đóng thì báo như cũ (một vòng có',
      '    // thể là lúc hộp đang đóng).',
      '    stillPosting = await hasVisibleElement(postingNotice) && !await hasAnyNotice();',
      '    postingGoneRounds = stillPosting ? 0 : postingGoneRounds + 1;',
      '    if (waitedMs >= postingMaxMs || postingGoneRounds >= (postingWaited ? 2 : 1)) break;',
      '    postingWaited = true;',
      '  }',
      '  await helpers.sleep(remainingMs > 0 ? Math.min(500, remainingMs) : 500, signal);',
      ''
    ].join('\n')
  },
  {
    from: '  } else if (await hasVisibleElement(requestFailedNotice)) {\n',
    to: [
      '  } else if (await hasVisibleElement(temporarilyBlockedNotice)) {',
      `    message = '${FB05.title}';`,
      "    reason = 'temporarily_blocked';",
      '  } else if (await hasVisibleElement(requestFailedNotice)) {',
      ''
    ].join('\n')
  },
  {
    from: [
      '  } else {',
      "    message = 'Form đăng bài chưa đóng sau ' + (publishTimeoutMs / 1000) + ' giây';",
      '  }',
      ''
    ].join('\n'),
    to: [
      '  } else if (await hasVisibleElement(networkTimeoutNotice)) {',
      '    // Facebook ghi hết giờ chờ mạng: bài có thể đã lên hoặc chưa.',
      `    message = '${FB30.title}';`,
      "    reason = 'network_timeout';",
      '  } else if (stillPosting) {',
      `    message = '${FB30.title}';`,
      "    reason = 'still_posting';",
      '  } else {',
      "    message = 'Form đăng bài chưa đóng sau '",
      "      + (postingWaited ? Math.round((Date.now() - publishStarted) / 1000) : publishTimeoutMs / 1000) + ' giây';",
      '  }',
      ''
    ].join('\n')
  },
  {
    from: '  publishTimeoutMs,\n  message\n',
    to: '  publishTimeoutMs,\n  waitMs: Date.now() - publishStarted,\n  postingWaited,\n  ...(reason ? { reason } : {}),\n  message\n'
  }
]
let NEW_CODE = LIVE.block.code
for (const edit of EDITS) {
  if (NEW_CODE.split(edit.from).length !== 2) throw new Error(`Đoạn code cần sửa phải xuất hiện đúng một lần: ${edit.from}`)
  NEW_CODE = NEW_CODE.replace(edit.from, () => edit.to)
}
for (const edit of EDITS) if (NEW_CODE.split(edit.to).length !== 2) throw new Error('Đoạn code mới phải xuất hiện đúng một lần')
// replace() của bản gỡ chạy ngược từng đoạn: phải ra đúng code cũ.
let back = NEW_CODE
for (const edit of [...EDITS].reverse()) back = back.split(edit.to).join(edit.from)
if (back !== LIVE.block.code) throw new Error('Gỡ từng đoạn không ra code cũ')
const NEW_MD5 = md5(NEW_CODE)
const Q = '$v703$'
for (const text of [LIVE.block.code, NEW_CODE, ...EDITS.flatMap(e => [e.from, e.to])]) if (text.includes(Q)) throw new Error('Code chứa dấu nháy $v703$')
const dq = text => `${Q}${text}${Q}`

// Hai dấu hiệu "message" thêm vào cuối dòng (dòng lịch sử "Đăng bài thất bại vào <nhóm>: <câu>" không mã: replaces rỗng). Hai câu không chứa và
// không nằm trong chữ dấu hiệu nào đang có (cả với nhau), nên thứ tự dấu hiệu không đổi kết quả.
const SIGNS_BEFORE = JSON.parse(LIVE.signs.value)
if (JSON.stringify(SIGNS_BEFORE) !== LIVE.signs.value) throw new Error('Dòng dấu hiệu không phải JSON gọn')
const NEW_SIGNS = CODES.map(c => ({ code: c.code, source: 'message', actions: [ACTION], phases: [], replaces: [], texts: [c.title] }))
const overlap = (a, b) => a.toLowerCase().includes(b.toLowerCase()) || b.toLowerCase().includes(a.toLowerCase())
for (const c of CODES) {
  for (const s of SIGNS_BEFORE) {
    if (s.code === c.code) throw new Error(`Đã có dấu hiệu ${s.code}`)
    for (const t of s.texts) if (overlap(t, c.title)) throw new Error(`Chữ dấu hiệu ${s.code} trùng câu ${c.pub}`)
  }
}
if (overlap(FB30.title, FB05.title)) throw new Error('Hai câu mới trùng nhau')
const SIGNS_AFTER_JSON = JSON.stringify([...SIGNS_BEFORE, ...NEW_SIGNS])
const SIGNS_AFTER_MD5 = md5(SIGNS_AFTER_JSON)

// Chính sách: FB30 ở đăng nhóm = chính sách gộp FB42 hôm nay; FB05 = chính sách gộp FB50 (chỉ đổi câu ghi chú dừng). Khai đủ mọi cột hành vi để
// chính sách gộp không lấy trường nào từ dòng chung của mã / lớp lỗi.
const PHASES = ['before_send', 'in_flight', 'after_send']
const samePhases = r => { for (const ph of PHASES) if (JSON.stringify(r[ph]) !== JSON.stringify(r.after_send)) throw new Error('Chính sách khác nhau theo pha'); return r.after_send }
const R42 = samePhases(LIVE.resolved.FB42)
const R50 = samePhases(LIVE.resolved.FB50)
if (R42.detail_status_id !== 21 || R42.target_effect !== 'complete' || R42.target_streak_effect !== 'increment' || R42.quota_effect !== 'count'
  || R42.campaign_effect !== 'none' || R42.account_effect !== 'none' || R42.log_template !== '{message}' || R42.run_effect !== 'continue') {
  throw new Error('Chính sách gộp FB42 ở đăng nhóm khác bản đã đọc 01/12')
}
if (R50.detail_status_id !== 21 || R50.target_effect !== 'requeue' || R50.target_streak_effect !== 'ignore' || R50.quota_effect !== 'no_count'
  || R50.campaign_effect !== 'pause' || R50.account_effect !== 'none' || R50.log_template !== '{message}' || R50.run_effect !== 'end_unit') {
  throw new Error('Chính sách gộp FB50 ở đăng nhóm khác bản đã đọc 01/12')
}
const FB05_NOTE = `${FB05.title} (${FB05.pub}).`
const POLICY_COLUMNS = ['error_code', 'action_code', 'campaign_action_id', 'detail_status_id', 'detail_mode', 'log_template', 'campaign_note_template',
  'quota_effect', 'target_streak_effect', 'streak_threshold', 'target_effect', 'remaining_steps', 'lock_action_codes', 'lock_mode', 'run_effect',
  'pace_mode', 'campaign_effect', 'account_effect', 'login_effect', 'description', 'source']
const policyFrom = (c, r, noteTemplate, description) => ({ error_code: c.code, action_code: ACTION, campaign_action_id: null,
  detail_status_id: r.detail_status_id, detail_mode: r.detail_mode, log_template: r.log_template, campaign_note_template: noteTemplate,
  quota_effect: r.quota_effect, target_streak_effect: r.target_streak_effect, streak_threshold: r.streak_threshold ?? null,
  target_effect: r.target_effect, remaining_steps: r.remaining_steps, lock_action_codes: [], lock_mode: 'fixed_minutes', run_effect: r.run_effect,
  pace_mode: r.pace_mode, campaign_effect: r.campaign_effect, account_effect: r.account_effect, login_effect: r.login_effect, description, source: SOURCE })
const POLICIES = [
  policyFrom(FB30, R42, null, '[anh chốt 01/12, câu 11890] FB30 đăng nhóm: hết 5 phút Facebook vẫn "Đang đăng", hoặc Facebook ghi "Network request timed out"; xử lý như FB42 (ghi thất bại, tính lượt, data đóng, cộng chuỗi).'),
  policyFrom(FB05, R50, FB05_NOTE, '[anh chốt 01/12, câu 11890] FB05 đăng nhóm: Facebook ghi "Bạn tạm thời bị chặn thực hiện thao tác này"; xử lý như FB50 (tạm dừng chiến dịch ngay, data về hàng đợi, không tính lượt, không cộng chuỗi).')
]
const policyValues = POLICIES.map(p => `  (${POLICY_COLUMNS.map(col => {
  const v = p[col]
  if (v === undefined || v === null) return 'NULL'
  if (Array.isArray(v)) return `ARRAY[${v.map(lit).join(', ')}]::text[]`
  return typeof v === 'number' ? String(v) : lit(v)
}).join(', ')})`).join(',\n')

// Kết quả phải ra sau khi apply (chính sách gộp ở đăng nhóm, mọi pha): bằng mã mẫu từng trường, trừ lớp lỗi và câu ghi chú dừng.
const MIRROR = [[FB30, FB42, FB30.title], [FB05, FB50, FB05_NOTE]]
const IGNORED_KEYS = ['error_class', 'campaign_note_template']
const resolveSql = (code, phase) =>
  `public.aka_agent_engine_resolve_policy(${lit(code)}, NULL, ${lit(ACTION)}, ${lit(CAMPAIGN_ACTION)}, 'desktop', ${lit(phase)}) - 'policy_ids' - 'revisions'`
const minusIgnored = sql => `((${sql}) - ${IGNORED_KEYS.map(k => `'${k}'`).join(' - ')})`
const policyChecks = MIRROR.map(([c, base, noteStart]) => PHASES.map(phase => `
  IF ${minusIgnored(resolveSql(c.code, phase))} IS DISTINCT FROM ${minusIgnored(resolveSql(base.code, phase))}
     OR (${resolveSql(c.code, phase)})->>'error_class' IS DISTINCT FROM ${lit(c.cls)}
     OR NOT starts_with(coalesce((${resolveSql(c.code, phase)})->>'campaign_note_template', ''), ${lit(noteStart)}) THEN
    RAISE EXCEPTION 'V703 postflight: chính sách ${c.pub} (%) ra % (${base.pub}: %)', ${lit(phase)}, ${resolveSql(c.code, phase)}, ${resolveSql(base.code, phase)};
  END IF;`).join('')).join('')

// Tín hiệu đúng dạng Desktop gửi khi dấu hiệu khớp (milestoneOutcomes.ts: dòng "thất bại" không mã, pha after_send; dấu hiệu đổi thành mã).
const rowMessage = text => `Đăng bài thất bại vào Nhóm A: ${text}`
const CLASSIFY = CODES.map(c => [c.code, { kind: 'block', code: c.code, errorCode: c.code, message: rowMessage(c.title) }])
const classifyChecks = CLASSIFY.map(([code, signal]) => `
  SELECT c.error_code INTO v_text FROM public.aka_agent_engine_classify_signal('facebook', ${lit(ACTION)}, 'after_send', ${lit(JSON.stringify(signal))}::jsonb) c;
  IF v_text IS DISTINCT FROM ${lit(code)} THEN RAISE EXCEPTION 'V703 postflight: tín hiệu % ra %', ${lit(code)}, v_text; END IF;`).join('')

// Riêng phần chính sách (đúng câu trong migration), cho DB thử của bộ kiểm Desktop (desktop-fb-smoke.cjs).
const POLICIES_SQL = `INSERT INTO public.auto_outcome_policies (${POLICY_COLUMNS.join(', ')}) VALUES
${policyValues};
`

const migration = `-- ${NAME}: đăng nhóm, hộp Tạo bài viết chưa đóng (câu 11890 của hộp thư lỗi, anh chốt 01/12/2026;
-- docs/ENGINE_V2_FACEBOOK_GROUP_POST_POSTING_WAIT_V703.md). Sinh bằng scripts/build-v703-sql.cjs (nguồn kiểm
-- scripts/fixtures/engine-v2-facebook/v703-live-20261201.json), không sửa tay. Chỉ dữ liệu, không DDL (không nạp lại schema PostgREST).
--   * Bản "[engine]" của block chờ form đăng nhóm đóng (${BLOCK.id}; bộ cũ ${BLOCK.sourceId} không đổi): hết hạn 60 / 180 giây mà còn vòng quay "Đang đăng" (không
--     chữ đỏ nào) thì chờ tiếp tới ${POSTING_MAX_MS / 1000} giây tính từ cú bấm Đăng; hết giờ vẫn "Đang đăng" hoặc Facebook ghi "Network request timed out" → câu FB30; Facebook
--     ghi "Bạn tạm thời bị chặn thực hiện thao tác này" → câu FB05. Trường hợp khác như cũ.
--   * Element mới ${ELEMENTS.map(e => e.name).join(', ')}.
--   * Hai dấu hiệu "message" ở facebook.error_signs đổi hai câu đó ra FB30 / FB05 (dòng lịch sử đăng nhóm không mã).
--   * Hai dòng chính sách cho ${ACTION}: FB30 như FB42, FB05 như FB50. Không thêm mã, không đổi câu của mã.
-- Gỡ: ${ROLLBACK_NAME}.sql.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

DO $pre$
DECLARE v_n integer;
BEGIN
  IF to_regclass('supabase_migrations.schema_migrations') IS NOT NULL THEN
    IF EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE name LIKE 'migration_v703_%') THEN
      RAISE EXCEPTION 'V703: sổ migration đã có migration_v703_%%, không chạy lại';
    END IF;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = ${BLOCK.id} AND name = ${lit(BLOCK.name)} AND md5(code) = '${BLOCK.oldMd5}') THEN
    RAISE EXCEPTION 'V703: block ${BLOCK.id} khác bản đã đọc (md5 ${BLOCK.oldMd5}), đọc lại và sinh lại';
  END IF;
  SELECT count(*) INTO v_n FROM public.auto_engine_block_steps WHERE block_id = ${BLOCK.id};
  IF v_n <> 1 THEN RAISE EXCEPTION 'V703: block ${BLOCK.id} có % dòng danh mục bước, cần 1', v_n; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_engine_block_steps WHERE id = ${STEP.id} AND block_id = ${BLOCK.id} AND commit_level = ${STEP.commitLevel}
                   AND send_ops = '${JSON.stringify(STEP.sendOps)}'::jsonb AND reviewed_code_md5 = '${BLOCK.oldMd5}') THEN
    RAISE EXCEPTION 'V703: dòng danh mục bước ${STEP.id} khác bản đã đọc';
  END IF;
  IF (SELECT md5(value) FROM public.auto_system_settings WHERE key = 'facebook.error_signs') IS DISTINCT FROM '${SIGNS_BEFORE_MD5}' THEN
    RAISE EXCEPTION 'V703: dòng facebook.error_signs đã đổi';
  END IF;
  IF EXISTS (SELECT 1 FROM public.auto_elements WHERE name IN (${ELEMENTS.map(e => lit(e.name)).join(', ')})) THEN
    RAISE EXCEPTION 'V703: đã có element mới';
  END IF;
  SELECT count(*) INTO v_n FROM public.auto_elements WHERE name IN (${USED_ELEMENTS.map(lit).join(', ')});
  IF v_n <> ${USED_ELEMENTS.length} THEN RAISE EXCEPTION 'V703: thiếu element block ${BLOCK.id} đang dùng (có %)', v_n; END IF;
  SELECT count(*) INTO v_n FROM public.auto_error e JOIN (VALUES
${[FB30, FB05, FB42, FB50].map(c => `    (${lit(c.code)}, ${lit(c.pub)}, ${lit(c.cls)}, ${lit(LIVE.errors[c.pub].customer_title)})`).join(',\n')}
  ) x(code, pub, cls, title) ON e.error_code = x.code AND e.public_code = x.pub AND e.error_class = x.cls AND e.customer_title = x.title
   WHERE e.is_active AND NOT e.is_delete;
  IF v_n <> 4 THEN RAISE EXCEPTION 'V703: mã FB30 / FB05 / FB42 / FB50 khác bản đã đọc (khớp %)', v_n; END IF;
  IF EXISTS (SELECT 1 FROM public.auto_outcome_policies WHERE source = ${lit(SOURCE)}
                OR (action_code = ${lit(ACTION)} AND error_code IN (${CODES.map(c => lit(c.code)).join(', ')}))) THEN
    RAISE EXCEPTION 'V703: đã có chính sách nguồn ${SOURCE} hoặc của FB30 / FB05 ở đăng nhóm';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_status WHERE id = 21 AND code = 'campaign_detail_failed' AND status_value = 'thất bại') THEN
    RAISE EXCEPTION 'V703: trạng thái 21 không phải "thất bại"';
  END IF;
END $pre$;

INSERT INTO public.auto_elements (name, xpath, description, category, is_builtin, staff_id, organization_id) VALUES
${ELEMENTS.map(e => `  (${lit(e.name)}, ${lit(e.xpath)}, ${lit(e.description)}, 'facebook', true, NULL, NULL)`).join(',\n')};

${EDITS.map(e => `UPDATE public.auto_blocks SET code = replace(code, ${dq(e.from)}, ${dq(e.to)}), updated_at = now()
 WHERE id = ${BLOCK.id} AND strpos(code, ${dq(e.to)}) = 0;`).join('\n')}
UPDATE public.auto_engine_block_steps SET reviewed_code_md5 = '${NEW_MD5}', updated_at = now()
 WHERE id = ${STEP.id} AND block_id = ${BLOCK.id} AND reviewed_code_md5 = '${BLOCK.oldMd5}';

UPDATE public.auto_system_settings SET value = ${lit(SIGNS_AFTER_JSON)}, updated_at = now()
 WHERE key = 'facebook.error_signs' AND md5(value) = '${SIGNS_BEFORE_MD5}';

${POLICIES_SQL}
DO $post$
DECLARE v_text text; v_n integer;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = ${BLOCK.id} AND md5(code) = '${NEW_MD5}') THEN
    RAISE EXCEPTION 'V703 postflight: code block ${BLOCK.id} không ra đúng bản mong đợi (md5 ${NEW_MD5})';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = ${BLOCK.sourceId} AND md5(code) = '${BLOCK.sourceMd5}') THEN
    RAISE EXCEPTION 'V703 postflight: block bộ cũ ${BLOCK.sourceId} bị đổi';
  END IF;
  IF EXISTS (SELECT 1 FROM public.auto_engine_block_steps WHERE block_id = ${BLOCK.id} AND reviewed_code_md5 IS DISTINCT FROM '${NEW_MD5}') THEN
    RAISE EXCEPTION 'V703 postflight: danh mục bước của block ${BLOCK.id} chưa ghi md5 mới';
  END IF;
  IF (SELECT md5(value) FROM public.auto_system_settings WHERE key = 'facebook.error_signs') IS DISTINCT FROM '${SIGNS_AFTER_MD5}' THEN
    RAISE EXCEPTION 'V703 postflight: dòng facebook.error_signs';
  END IF;
  SELECT count(*) INTO v_n FROM public.auto_elements WHERE (name, xpath) IN (${ELEMENTS.map(e => `(${lit(e.name)}, ${lit(e.xpath)})`).join(', ')});
  IF v_n <> ${ELEMENTS.length} THEN RAISE EXCEPTION 'V703 postflight: % element mới', v_n; END IF;
  SELECT count(*) INTO v_n FROM public.auto_outcome_policies WHERE source = ${lit(SOURCE)} AND is_active AND NOT is_delete;
  IF v_n <> ${POLICIES.length} THEN RAISE EXCEPTION 'V703 postflight: % dòng chính sách mới', v_n; END IF;
${policyChecks}
${classifyChecks}
END $post$;

COMMIT;
`

const rollback = `-- Gỡ ${NAME}: trả block ${BLOCK.id}, danh mục bước ${STEP.id} và dòng facebook.error_signs về bản trước V703 (bản V685); tắt hai dòng chính sách nguồn
-- ${SOURCE} (không xoá); xoá hai element sau khi block không còn đọc. Chỉ chạy khi block và dòng dấu hiệu đang đúng bản V703 (đã ai sửa sau V703 thì
-- dừng, không ghi đè). Sinh bằng scripts/build-v703-sql.cjs.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

DO $pre$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = ${BLOCK.id} AND md5(code) = '${NEW_MD5}') THEN
    RAISE EXCEPTION 'Gỡ V703: block ${BLOCK.id} khác bản V703 (md5 ${NEW_MD5})';
  END IF;
  IF (SELECT md5(value) FROM public.auto_system_settings WHERE key = 'facebook.error_signs') IS DISTINCT FROM '${SIGNS_AFTER_MD5}' THEN
    RAISE EXCEPTION 'Gỡ V703: dòng facebook.error_signs khác bản V703';
  END IF;
END $pre$;

${[...EDITS].reverse().map(e => `UPDATE public.auto_blocks SET code = replace(code, ${dq(e.to)}, ${dq(e.from)}), updated_at = now()
 WHERE id = ${BLOCK.id};`).join('\n')}
UPDATE public.auto_engine_block_steps SET reviewed_code_md5 = '${BLOCK.oldMd5}', updated_at = now()
 WHERE id = ${STEP.id} AND block_id = ${BLOCK.id} AND reviewed_code_md5 = '${NEW_MD5}';
UPDATE public.auto_system_settings SET value = ${lit(LIVE.signs.value)}, updated_at = now()
 WHERE key = 'facebook.error_signs' AND md5(value) = '${SIGNS_AFTER_MD5}';
UPDATE public.auto_outcome_policies SET is_active = false WHERE source = ${lit(SOURCE)} AND is_active;
DELETE FROM public.auto_elements WHERE name IN (${ELEMENTS.map(e => lit(e.name)).join(', ')});

DO $post$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = ${BLOCK.id} AND md5(code) = '${BLOCK.oldMd5}')
     OR EXISTS (SELECT 1 FROM public.auto_engine_block_steps WHERE block_id = ${BLOCK.id} AND reviewed_code_md5 IS DISTINCT FROM '${BLOCK.oldMd5}')
     OR (SELECT md5(value) FROM public.auto_system_settings WHERE key = 'facebook.error_signs') IS DISTINCT FROM '${SIGNS_BEFORE_MD5}'
     OR EXISTS (SELECT 1 FROM public.auto_outcome_policies WHERE source = ${lit(SOURCE)} AND is_active)
     OR EXISTS (SELECT 1 FROM public.auto_elements WHERE name IN (${ELEMENTS.map(e => lit(e.name)).join(', ')})) THEN
    RAISE EXCEPTION 'Gỡ V703: dữ liệu chưa về bản trước V703';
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

module.exports = { NAME, ROLLBACK_NAME, SOURCE, ACTION, CAMPAIGN_ACTION, BLOCK, STEP, FB05, FB30, FB42, FB50, FB05_NOTE, CODES, ELEMENTS, EDITS, NEW_CODE,
  NEW_MD5, POSTING_MAX_MS, SIGNS_BEFORE_MD5, SIGNS_AFTER_JSON, SIGNS_AFTER_MD5, NEW_SIGNS, POLICIES, MIRROR, IGNORED_KEYS, PHASES, LIVE, rowMessage,
  POLICIES_SQL, migration, rollback }
