#!/usr/bin/env node
// Sinh migration V762 (docs/ENGINE_V2_FACEBOOK_GROUP_POST_COMPOSER_DIALOG_V762.md): đăng nhóm, bấm được ô đăng bài mà ô viết bài không hiện.
//   * Block 2844 trả cùng mã FB40 cho hai trường hợp: `stage = composer_button` (nhóm không có ô đăng bài, lỗi theo nhóm, giữ FB40) và
//     `stage = composer_dialog` (đã bấm mà ô viết bài không hiện sau 5 + 15 giây). Trường hợp sau dồn vào ít tài khoản, mọi nhóm đều hỏng, mà FB40
//     đóng data và không cộng chuỗi nên chiến dịch chạy hết danh sách không đăng được bài nào (tài khoản 4030 ngày 11/12: hơn 730 nhóm).
//   * Block (bộ cũ 27 không đổi): riêng đăng nhóm ở `composer_dialog` đổi câu trả về và thêm `ok: false` để engine chụp ảnh + DOM lỗi. Mã block trả
//     vẫn là FB40; một dấu hiệu `message` ở facebook.error_signs đổi câu đó ra mã mới FB59. Làm bằng dấu hiệu (không đổi thẳng mã trong block) vì:
//       - dấu hiệu trên trang FB11 (chưa vào nhóm) / FB14 (không xem được nội dung) đang thay FB40 và được xét trước, nên giữ nguyên như hôm nay
//         (14 ngày tới 12/12: 9.509 lượt `composer_dialog` ra FB11);
//       - lượt đang mở lúc apply còn giữ danh sách dấu hiệu cũ: vẫn ra FB40 như trước, không có khoảng lệch.
//     Trang đã rời trang nhóm sau cú bấm (xác minh, đăng nhập…) thì không trả `ok: false`, để Desktop vẫn đổi ra FB04 / FB43 theo trang (V607).
//   * FB59: data về hàng đợi, không tính lượt, cộng chuỗi data lỗi liền (như FB57 / FB49). Đủ 4 data liền thì KHÔNG dừng chiến dịch mà tài khoản nghỉ
//     đăng nhóm 3 giờ rồi tự thử lại (anh chốt 12/12/2026): lỗi đi theo tài khoản và hay tự hết (14 ngày: dừng sau 4 data liền là 110 lần, 42 lần
//     trong 24 giờ sau tài khoản đăng lại được).
//   * aka_agent_engine_report_v1: đủ ngưỡng mà chính sách khai campaign_effect = 'hold' kèm campaign_hold_minutes (tới nay chưa dòng nào dùng) thì khoá
//     thao tác vừa hỏng của tài khoản trong số phút đó rồi kết thúc lượt, như NET01. Bước nhận lượt có sẵn tự ghi câu chờ và tự chạy tiếp khi hết khoá;
//     chuỗi chỉ về 0 khi đăng được bài nên lần thử lại đầu tiên vẫn hỏng thì nghỉ tiếp 3 giờ.
//   * aka_agent_engine_wait_note: riêng FB59 lấy câu nghỉ ở auto_error.noti_campaign (bộ chạy cũ không bao giờ phát mã này) và nối bước tiếp theo.
// Thay hai thân hàm (CREATE OR REPLACE) nên PostgREST nạp lại schema: apply ngoài giờ làm việc. Không cần phát hành app.
//   node scripts/build-v762-sql.cjs            ghi migration + bản gỡ
//   node scripts/build-v762-sql.cjs --check    chỉ kiểm file đang có khớp bộ sinh
'use strict'
const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')

const ROOT = path.resolve(__dirname, '..')
const NAME = 'migration_v762_engine_facebook_group_post_composer_dialog'
const ROLLBACK_NAME = 'rollback_v762_engine_facebook_group_post_composer_dialog'
const SOURCE = 'v762'
const md5 = text => crypto.createHash('md5').update(text, 'utf8').digest('hex')
const lit = text => text == null ? 'NULL' : `'${String(text).replace(/'/g, "''")}'`
const V764 = require('./build-v764-sql.cjs')
const LIVE = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures/engine-v2-facebook/v762-live-20261212.json'), 'utf8'))

const ACTION = 'fb_post_group'
const CAMPAIGN_ACTION = 'facebook_group_post'
const THRESHOLD = 4
const REST_MINUTES = 180
const PHASES = ['before_send', 'in_flight', 'after_send']
const BLOCK = { id: 2844, name: '[engine] fb_open_composer', sourceId: 27, oldMd5: '046052b2cba1559bdd0020f52e306af4',
  sourceMd5: '62b842acb7b45fdf4aad976775db3c56' }
const STEP = { id: 1, commitLevel: 1, sendOps: [] }
const FB40 = { code: 'err_fb_group_composer_editor_not_found', pub: 'FB40', cls: 'target_permanent' }
const FB57 = { code: 'err_fb_group_page_not_opened', pub: 'FB57', cls: 'transient' }
const FB59 = { code: 'err_fb_group_composer_dialog_not_opened', pub: 'FB59', cls: 'transient',
  // Ba câu anh duyệt 12/12/2026: câu từng nhóm, bước tiếp theo, câu ghi chú lúc nghỉ (nối giờ chạy tiếp, mã và bước tiếp theo).
  title: 'Facebook không mở khung viết bài, chưa đăng bài, sẽ thử lại sau', help: 'Mở tab trình duyệt của tài khoản, vào nhóm và bấm thử ô viết bài.',
  rest: 'Facebook không mở khung viết bài cho tài khoản này ở nhiều nhóm liên tiếp. Lỗi ở tài khoản Facebook, không phải do nhóm hay nội dung bài. Tạm nghỉ đăng nhóm',
  scope: 'Đăng nhóm: đã bấm ô đăng bài của nhóm mà ô viết bài không hiện (nhóm không có ô đăng bài vẫn là FB40).' }

if (LIVE.block.id !== BLOCK.id || LIVE.block.name !== BLOCK.name || md5(LIVE.block.code) !== BLOCK.oldMd5 || LIVE.block.md5 !== BLOCK.oldMd5) {
  throw new Error('Fixture block 2844 lệch')
}
if (LIVE.sourceBlock.id !== BLOCK.sourceId || LIVE.sourceBlock.md5 !== BLOCK.sourceMd5) throw new Error('Fixture block bộ cũ 27 lệch')
if (LIVE.copy.source_block_id !== BLOCK.sourceId || LIVE.copy.engine_block_id !== BLOCK.id || LIVE.stepCount !== 1 || LIVE.step.id !== STEP.id
  || LIVE.step.block_id !== BLOCK.id || LIVE.step.reviewed_code_md5 !== BLOCK.oldMd5 || LIVE.step.commit_level !== STEP.commitLevel
  || JSON.stringify(LIVE.step.send_ops) !== '[]') throw new Error('Fixture danh mục bước / sổ chép lệch')
const NODES = LIVE.nodes.map(n => `${n.wf}:${n.node}:${n.cfg && n.cfg.composerActionCode}`).sort().join(',')
if (NODES !== '321:open_composer:fb_post_group,328:open_composer:fb_post_my_profile') throw new Error(`Fixture: block 2844 dùng ở ${NODES}`)
if (LIVE.maxFb !== 58) throw new Error(`Fixture: mã FB lớn nhất là FB${LIVE.maxFb}, cần FB58`)
if (LIVE.status21 !== 'thất bại') throw new Error('Fixture: trạng thái 21 không phải "thất bại"')
for (const [name, want, got] of [['FB40', FB40, LIVE.fb40], ['FB57', FB57, LIVE.fb57]]) {
  if (got.error_code !== want.code || got.public_code !== want.pub || got.error_class !== want.cls || !got.is_active || got.is_delete) throw new Error(`Fixture ${name} lệch`)
}
// FB40 ở đăng nhóm hôm nay (giữ nguyên cho nhóm không có ô đăng bài): data đóng, "bỏ qua", không tính lượt, không cộng chuỗi.
for (const ph of PHASES) {
  const r = LIVE.resolvedFb40[ph]
  if (r.target_effect !== 'complete' || r.target_streak_effect !== 'ignore' || r.detail_status_id !== 51 || r.quota_effect !== 'no_count') throw new Error('Fixture chính sách gộp FB40 lệch')
}

// ---- Block: chỉ chèn một nhánh trong waitForComposer, ngay trước khi dựng kết quả FB40 / FB35 (hai kết quả đó giữ nguyên từng ký tự).
const ANCHOR = '    const actionResult = {\n'
const BRANCH = [
  "    if (stage === 'composer_dialog' && actionCode === 'fb_post_group') {",
  '      // Đăng nhóm: đã bấm ô đăng bài mà ô viết bài không hiện. Khác với nhóm không có ô đăng bài (kết quả bên dưới): hay gặp ở mọi nhóm của cùng một',
  '      // tài khoản. Câu này được dấu hiệu ở facebook.error_signs đổi ra mã riêng; dấu hiệu trên trang (chưa vào nhóm, không xem được nội dung) vẫn',
  '      // được xét trước. ok: false để engine chụp ảnh + DOM lỗi; trang đã rời trang nhóm thì không, để trang xác minh / đăng nhập ra mã của trang đó.',
  `      const message = '${FB59.title}';`,
  '      return {',
  '        ...(isGroupPage(page.getURL()) ? { ok: false, error: message } : {}),',
  '        opened: false,',
  "        actionResult: { actionCode, statusCode: 'campaign_detail_error', errorCode: 'err_fb_group_composer_editor_not_found',",
  "          inputDataId: vars.inputDataId ?? null, operationState: 'not_committed', message,",
  "          data: { error: raw, selector, stage, source: 'fb_open_composer' } }",
  '      };',
  '    }',
  ''
].join('\n')
const EDITS = [{ from: ANCHOR, to: BRANCH + ANCHOR }]
let NEW_CODE = LIVE.block.code
for (const edit of EDITS) {
  if (NEW_CODE.split(edit.from).length !== 2) throw new Error('Đoạn code cần sửa phải xuất hiện đúng một lần')
  NEW_CODE = NEW_CODE.replace(edit.from, () => edit.to)
}
for (const edit of EDITS) if (NEW_CODE.split(edit.to).length !== 2) throw new Error('Đoạn code mới phải xuất hiện đúng một lần')
if (NEW_CODE.split(BRANCH).join('') !== LIVE.block.code) throw new Error('Bỏ nhánh mới không ra code cũ')
if (!/function isGroupPage\(raw\)/.test(LIVE.block.code)) throw new Error('Block không còn hàm isGroupPage (V711)')
const NEW_MD5 = md5(NEW_CODE)
const Q = '$v762$'
for (const text of [LIVE.block.code, NEW_CODE, ...EDITS.flatMap(e => [e.from, e.to])]) if (text.includes(Q)) throw new Error('Code chứa dấu nháy $v762$')
for (const edit of EDITS) if (edit.from.includes('\r') || edit.to.includes('\r')) throw new Error('Đoạn sửa không được chứa CR')
const dq = text => `${Q}${text}${Q}`

// ---- Dấu hiệu: câu của nhánh mới (đang mang mã FB40) ra FB59. Câu mới không được trùng / chứa câu của dấu hiệu khác, và câu FB40 cũ không được khớp.
const SIGNS_KEY = 'facebook.error_signs'
const SIGNS_BEFORE_MD5 = '232a73c1ec0ae61329c945fe7f297ba0'
if (LIVE.signs.md5 !== SIGNS_BEFORE_MD5 || md5(LIVE.signs.value) !== SIGNS_BEFORE_MD5) throw new Error('Fixture dấu hiệu lệch')
const SIGNS_BEFORE = JSON.parse(LIVE.signs.value)
if (JSON.stringify(SIGNS_BEFORE) !== LIVE.signs.value) throw new Error('Dòng dấu hiệu không phải JSON gọn')
const NEW_SIGN = { code: FB59.code, source: 'message', actions: [ACTION], phases: ['before_send'], replaces: [FB40.code], texts: [FB59.title] }
const OLD_FB40_MESSAGE = 'Không tìm thấy ô đăng bài'
const norm = text => text.normalize('NFC').toLowerCase()
for (const s of SIGNS_BEFORE) {
  if (s.code === FB59.code) throw new Error('Đã có dấu hiệu của mã mới')
  if (s.source !== 'message') continue
  for (const t of s.texts) if (norm(t).includes(norm(FB59.title)) || norm(FB59.title).includes(norm(t))) throw new Error(`Câu mới trùng dấu hiệu "${t}"`)
}
if (norm(OLD_FB40_MESSAGE).includes(norm(FB59.title)) || !LIVE.block.code.includes(`message: "${OLD_FB40_MESSAGE}"`)) throw new Error('Câu FB40 của block khác bản đã đọc')
// Hai dấu hiệu trên trang thay FB40 (FB14, FB11) phải còn nguyên: nhờ chúng mà lượt "chưa vào nhóm" giữ như hôm nay.
const PAGE_SIGNS = SIGNS_BEFORE.filter(s => s.source === 'page' && s.replaces.includes(FB40.code)).map(s => s.code)
if (PAGE_SIGNS.join() !== 'err_fb_group_cannot_post_unavailable,err_fb_group_cannot_post_not_member') throw new Error('Dấu hiệu trang thay FB40 khác bản đã đọc')
const SIGNS_AFTER_JSON = JSON.stringify([...SIGNS_BEFORE, NEW_SIGN])
const SIGNS_AFTER_MD5 = md5(SIGNS_AFTER_JSON)

// ---- Chính sách FB59 = chính sách gộp của FB57 ở đăng nhóm (fixture, ba pha như nhau) + ngưỡng 4 data liền thì nghỉ 180 phút. Khai đủ mọi cột hành vi
// để không lấy trường nào từ dòng chung.
const POLICY_COLUMNS = ['error_code', 'action_code', 'campaign_action_id', 'detail_status_id', 'detail_mode', 'log_template', 'campaign_note_template',
  'quota_effect', 'target_streak_effect', 'streak_threshold', 'target_effect', 'remaining_steps', 'lock_action_codes', 'lock_mode', 'run_effect',
  'pace_mode', 'campaign_effect', 'campaign_hold_minutes', 'account_effect', 'login_effect', 'description', 'source']
const R57 = LIVE.resolvedFb57.before_send
for (const ph of PHASES) if (JSON.stringify(LIVE.resolvedFb57[ph]) !== JSON.stringify(R57)) throw new Error('FB57 khác nhau theo pha')
if (R57.detail_status_id !== 21 || R57.target_effect !== 'requeue' || R57.target_streak_effect !== 'increment' || R57.quota_effect !== 'no_count'
  || R57.campaign_effect !== 'none' || R57.account_effect !== 'none' || R57.log_template !== '{message}' || R57.error_class !== FB59.cls
  || R57.streak_threshold != null || R57.lock_minutes != null) {
  throw new Error('Chính sách gộp FB57 ở đăng nhóm khác bản đã đọc 12/12')
}
const POLICY = { error_code: FB59.code, action_code: ACTION, campaign_action_id: null, detail_status_id: R57.detail_status_id, detail_mode: R57.detail_mode,
  log_template: R57.log_template, campaign_note_template: R57.campaign_note_template ?? null, quota_effect: R57.quota_effect,
  target_streak_effect: R57.target_streak_effect, streak_threshold: THRESHOLD, target_effect: R57.target_effect, remaining_steps: R57.remaining_steps,
  lock_action_codes: [], lock_mode: R57.lock_mode, run_effect: R57.run_effect, pace_mode: R57.pace_mode, campaign_effect: 'hold', campaign_hold_minutes: REST_MINUTES,
  account_effect: R57.account_effect, login_effect: R57.login_effect,
  description: 'FB59 đăng nhóm: bấm ô đăng bài mà ô viết bài không hiện; data về hàng đợi, không tính lượt, cộng chuỗi; 4 data liền thì tài khoản nghỉ đăng nhóm 180 phút rồi tự thử lại, không dừng chiến dịch (V762).',
  source: SOURCE }
const policyValues = `  (${POLICY_COLUMNS.map(col => {
  const v = POLICY[col]
  if (v === undefined || v === null) return 'NULL'
  if (Array.isArray(v)) return `ARRAY[${v.map(lit).join(', ')}]::text[]`
  return typeof v === 'number' ? String(v) : lit(v)
}).join(', ')})`

/** Chỗ duy nhất chính sách gộp FB59 khác FB57. */
const REST_FIELDS = { campaign_effect: 'hold', streak_threshold: THRESHOLD, campaign_hold_minutes: REST_MINUTES }
const resolveSql = (code, phase) =>
  `public.aka_agent_engine_resolve_policy(${lit(code)}, NULL, ${lit(ACTION)}, ${lit(CAMPAIGN_ACTION)}, 'desktop', ${lit(phase)}) - 'policy_ids' - 'revisions'`
const policyChecks = PHASES.map(phase => `
  v_p := ${resolveSql(FB59.code, phase)};
  IF v_p IS DISTINCT FROM ((${resolveSql(FB57.code, phase)}) || ${lit(JSON.stringify(REST_FIELDS))}::jsonb) THEN
    RAISE EXCEPTION 'V762 postflight: chính sách FB59 (%) ra % (FB57: %)', ${lit(phase)}, v_p, ${resolveSql(FB57.code, phase)};
  END IF;
  IF (${resolveSql(FB40.code, phase)}) IS DISTINCT FROM ${lit(JSON.stringify(LIVE.resolvedFb40[phase]))}::jsonb THEN
    RAISE EXCEPTION 'V762 postflight: chính sách FB40 (%) bị đổi', ${lit(phase)};
  END IF;`).join('')
// Tín hiệu đúng dạng Desktop gửi sau khi dấu hiệu đổi mã (campaignScheduler.ts reportFacebookEngineRows): { kind: 'block', code, errorCode, message }.
const SIGNAL = { kind: 'block', code: FB59.code, errorCode: FB59.code, message: FB59.title }
const classifyCheck = `
  SELECT c.error_code INTO v_text FROM public.aka_agent_engine_classify_signal('facebook', ${lit(ACTION)}, 'before_send', ${lit(JSON.stringify(SIGNAL))}::jsonb) c;
  IF v_text IS DISTINCT FROM ${lit(FB59.code)} THEN RAISE EXCEPTION 'V762 postflight: tín hiệu FB59 ra %', v_text; END IF;`

// Riêng phần mã + chính sách (đúng câu trong migration), cho DB thử của bộ kiểm Desktop.
const CODES_POLICIES_SQL = `INSERT INTO public.auto_error (error_type, error_code, error_name, error_desc, noti_running_process, noti_campaign,
  disable_action_codes, counts_toward_limit, counts_toward_bad_target, disable_action_mode, zalo_error_codes, zalo_action_codes,
  is_active, is_delete, public_code, error_class, customer_title, customer_help)
VALUES
  ('engine v2', ${lit(FB59.code)}, ${lit(FB59.title)}, ${lit(`V762 (engine v2): ${FB59.scope}`)}, NULL, ${lit(FB59.rest)}, '{}', false, false, 'fixed_minutes',
   '{}', '{}', true, false, ${lit(FB59.pub)}, ${lit(FB59.cls)}, ${lit(FB59.title)}, ${lit(FB59.help)});

INSERT INTO public.auto_outcome_policies (${POLICY_COLUMNS.join(', ')}) VALUES
${policyValues};
`

// ---- Hai thân hàm: vá đúng đoạn trên thân production (report_v1 sau V764, wait_note của V575), kiểm md5 + chủ / quyền trước và sau.
const count = (text, part) => text.split(part).length - 1
const applyPairs = (text, pairs) => pairs.reduce((acc, [label, from, to]) => {
  if (count(acc, from) !== 1) throw new Error(`Chỗ thay "${label}" phải xuất hiện đúng một lần (thấy ${count(acc, from)})`)
  return acc.replace(from, () => to)
}, text)
const THR_FROM = `    IF v_run_open AND v_thr_effect <> 'none' AND v_streak = 'increment' AND v_streak_count >= v_thr_threshold\n`
const THR_TO = `    -- V762 (anh chốt 12/12/2026): chính sách khai ngưỡng kèm campaign_effect = 'hold' và campaign_hold_minutes (FB59) thì đủ ngưỡng KHÔNG dừng chiến
    -- dịch mà tài khoản nghỉ thao tác vừa hỏng trong số phút đó: khoá thao tác rồi kết thúc lượt, như NET01. Bước nhận lượt ghi câu chờ
    -- (aka_agent_engine_wait_note) và tự chạy tiếp khi hết khoá; chuỗi chỉ về 0 khi có data thành công nên lần thử lại đầu tiên vẫn hỏng thì nghỉ tiếp.
    IF v_run_open AND v_thr_effect = 'hold' AND coalesce(v_thr_hold, 0) > 0 AND v_thr_action IS NOT NULL AND v_streak = 'increment'
       AND v_streak_count >= v_thr_threshold AND v_camp_effect = 'none' THEN
      v_rest_until := v_now + make_interval(mins => v_thr_hold);
      v_run_rank := greatest(v_run_rank, 2);
      IF NOT p_dry_run THEN
        INSERT INTO public.auto_account_action_status AS s (account_id, action_code, is_disable, date_enable, disabled_error_code, disabled_reason, disabled_at)
        VALUES (r.account_id, v_thr_action, true, v_rest_until, v_thr_source,
          regexp_replace(public.aka_agent_engine_wait_note(v_thr_source, v_rest_until), '^⏳ ', ''), v_now)
        ON CONFLICT (account_id, action_code) DO UPDATE SET is_disable = true, date_enable = EXCLUDED.date_enable,
          disabled_error_code = EXCLUDED.disabled_error_code, disabled_reason = EXCLUDED.disabled_reason, disabled_at = EXCLUDED.disabled_at, updated_at = v_now
        -- Như V671: khoá đang có còn hiệu lực và dài hơn (kể cả không thời hạn) thì giữ nguyên.
        WHERE NOT coalesce(s.is_disable AND (s.date_enable IS NULL OR (s.date_enable > v_now AND s.date_enable > EXCLUDED.date_enable)), false);
      END IF;
    ELSIF v_run_open AND v_thr_effect <> 'none' AND v_streak = 'increment' AND v_streak_count >= v_thr_threshold\n`
const REPORT_PAIRS = [
  ['khai biến', '  v_thr_source text;\n', '  v_thr_source text;\n  v_thr_action text;\n  v_rest_until timestamptz;\n'],
  ['thao tác của ngưỡng', `        v_thr_source := v_contrib->>'errorCode';\n`, `        v_thr_source := v_contrib->>'errorCode';\n        v_thr_action := v_contrib->>'actionCode';\n`],
  ['nghỉ khi đủ ngưỡng', THR_FROM, THR_TO]
]
const WAIT_PAIRS = [
  ['câu nghỉ', `coalesce(e.customer_title, e.error_name, 'Tạm chờ')`, `coalesce(CASE WHEN p_error_code = '${FB59.code}' THEN e.noti_campaign END, e.customer_title, e.error_name, 'Tạm chờ')`],
  ['bước tiếp theo', `    CASE WHEN e.public_code IS NOT NULL THEN ' (' || e.public_code || ')' ELSE '' END\n`,
    `    CASE WHEN e.public_code IS NOT NULL THEN ' (' || e.public_code || ')' ELSE '' END ||
    -- V762 (anh duyệt 12/12/2026): tài khoản nghỉ vì FB59 thì câu nghỉ nói lỗi từ đâu (noti_campaign) và kèm bước tiếp theo.
    CASE WHEN p_error_code = '${FB59.code}' THEN coalesce('. ' || nullif(btrim(e.customer_help), ''), '') ELSE '' END\n`]
]
if (md5(LIVE.waitNote.def) !== LIVE.waitNote.md5) throw new Error('Fixture câu chờ lệch')
const functionPatch = (sig, meta, oldDef, pairs) => {
  const newDef = applyPairs(oldDef, pairs)
  if (applyPairs(newDef, [...pairs].reverse().map(([label, from, to]) => [label, to, from])) !== oldDef) throw new Error(`${sig}: bản gỡ không ra đúng thân cũ`)
  return { sig, meta, oldDef, newDef, oldMd5: md5(oldDef), newMd5: md5(newDef), pairs }
}
const REPORT = functionPatch(V764.REPORT_SIG, V764.REPORT_META, V764.REPORT_NEW_DEF, REPORT_PAIRS)
const WAIT = functionPatch('public.aka_agent_engine_wait_note(text, timestamp with time zone)', LIVE.waitNote, LIVE.waitNote.def, WAIT_PAIRS)
const FUNCTIONS = [REPORT, WAIT]
const guardFunction = (f, expected, label) => `  IF md5(pg_get_functiondef('${f.sig}'::regprocedure)) IS DISTINCT FROM '${expected}' THEN
    RAISE EXCEPTION '${label}: thân ${f.sig} khác bản cần (md5 %)', md5(pg_get_functiondef('${f.sig}'::regprocedure));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_proc WHERE oid = '${f.sig}'::regprocedure AND pg_get_userbyid(proowner) = '${f.meta.owner}' AND prosecdef = ${f.meta.secdef}
                   AND provolatile = '${f.meta.volatility}' AND proconfig = ARRAY['${f.meta.config}']::text[] AND proacl::text = '${f.meta.acl}') THEN
    RAISE EXCEPTION '${label}: chủ / quyền / cấu hình của ${f.sig} khác bản đã đọc';
  END IF;`
const patchFunction = (f, pairs, after, label) => `DO $patch$
DECLARE v_def text := pg_get_functiondef('${f.sig}'::regprocedure);
BEGIN
${pairs.map(([, from, to]) => `  v_def := replace(v_def, ${lit(from)},
    ${lit(to)});`).join('\n')}
  EXECUTE v_def;
  IF md5(pg_get_functiondef('${f.sig}'::regprocedure)) IS DISTINCT FROM '${after}' THEN
    RAISE EXCEPTION '${label}: thân ${f.sig} sau khi thay không như bản sinh (md5 %)', md5(pg_get_functiondef('${f.sig}'::regprocedure));
  END IF;
END $patch$;`
const reversed = f => [...f.pairs].reverse().map(([label, from, to]) => [label, to, from])
// Câu nghỉ đúng từng chữ anh duyệt; mọi mã khác giữ câu chờ cũ.
const REST_NOTE = `⏳ ${FB59.rest}, chạy tiếp lúc 18:30 12/12 (${FB59.pub}). ${FB59.help}`
const waitSnapshot = name => `CREATE TEMP TABLE ${name} ON COMMIT DROP AS
SELECT e.error_code, u.t AS until, public.aka_agent_engine_wait_note(e.error_code, u.t) AS note FROM public.auto_error e
 CROSS JOIN (VALUES (NULL::timestamptz), (timestamptz '2026-12-12 18:30:00+07'), (timestamptz '2026-12-13 00:00:00+07')) u(t) WHERE e.error_code <> ${lit(FB59.code)};`
const waitSame = (name, label) => `  SELECT count(*) INTO v_n FROM ${name} b WHERE public.aka_agent_engine_wait_note(b.error_code, b.until) IS DISTINCT FROM b.note;
  IF v_n <> 0 THEN RAISE EXCEPTION '${label}: % câu chờ của mã khác bị đổi', v_n; END IF;`

const migration = `-- ${NAME}: đăng nhóm, bấm được ô đăng bài mà ô viết bài không hiện thì báo mã riêng ${FB59.pub} "${FB59.title}" thay cho ${FB40.pub}
-- (docs/ENGINE_V2_FACEBOOK_GROUP_POST_COMPOSER_DIALOG_V762.md). Sinh bằng scripts/build-v762-sql.cjs (nguồn kiểm
-- scripts/fixtures/engine-v2-facebook/v762-live-20261212.json), không sửa tay. Thay hai thân hàm nên PostgREST nạp lại schema: apply ngoài giờ làm việc.
--   * Bản "[engine]" của block mở ô đăng bài (${BLOCK.id}; bộ cũ ${BLOCK.sourceId} không đổi): riêng đăng nhóm ở stage composer_dialog trả câu mới và ok: false (engine
--     chụp ảnh + DOM lỗi). Nhóm không có ô đăng bài (stage composer_button) và đăng trang cá nhân giữ nguyên kết quả.
--   * Một dấu hiệu ở ${SIGNS_KEY} đổi câu đó ra ${FB59.pub}. Dấu hiệu trên trang FB11 / FB14 vẫn được xét trước như hôm nay. Lượt đang mở lúc apply còn
--     giữ danh sách dấu hiệu cũ nên vẫn ra ${FB40.pub} tới khi mở lượt mới.
--   * ${FB59.pub}: data về hàng đợi, không tính lượt, cộng chuỗi; ${THRESHOLD} data liền thì tài khoản nghỉ đăng nhóm ${REST_MINUTES / 60} giờ rồi tự thử lại, không dừng chiến dịch.
--   * aka_agent_engine_report_v1 (md5 ${REPORT.oldMd5} → ${REPORT.newMd5}): đủ ngưỡng mà chính sách khai hold kèm số phút thì khoá thao tác
--     của tài khoản và kết thúc lượt, như NET01.
--   * aka_agent_engine_wait_note (md5 ${WAIT.oldMd5} → ${WAIT.newMd5}): câu nghỉ riêng của ${FB59.pub}; mã khác giữ nguyên.
-- Gỡ: ${ROLLBACK_NAME}.sql.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

DO $pre$
DECLARE v_n integer;
BEGIN
  IF to_regclass('supabase_migrations.schema_migrations') IS NOT NULL THEN
    IF EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE name LIKE 'migration_v762_%') THEN
      RAISE EXCEPTION 'V762: sổ migration đã có migration_v762_%%, không chạy lại';
    END IF;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = ${BLOCK.id} AND name = ${lit(BLOCK.name)} AND md5(code) = '${BLOCK.oldMd5}') THEN
    RAISE EXCEPTION 'V762: block ${BLOCK.id} khác bản đã đọc (md5 ${BLOCK.oldMd5}), đọc lại và sinh lại';
  END IF;
  SELECT count(*) INTO v_n FROM public.auto_engine_block_steps WHERE block_id = ${BLOCK.id};
  IF v_n <> 1 THEN RAISE EXCEPTION 'V762: block ${BLOCK.id} có % dòng danh mục bước, cần 1', v_n; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_engine_block_steps WHERE id = ${STEP.id} AND block_id = ${BLOCK.id} AND commit_level = ${STEP.commitLevel}
                   AND send_ops = '${JSON.stringify(STEP.sendOps)}'::jsonb AND reviewed_code_md5 = '${BLOCK.oldMd5}') THEN
    RAISE EXCEPTION 'V762: dòng danh mục bước ${STEP.id} khác bản đã đọc';
  END IF;
  IF (SELECT md5(value) FROM public.auto_system_settings WHERE key = '${SIGNS_KEY}') IS DISTINCT FROM '${SIGNS_BEFORE_MD5}' THEN
    RAISE EXCEPTION 'V762: dòng ${SIGNS_KEY} đã đổi, đọc lại và sinh lại';
  END IF;
  IF (SELECT count(*) FROM public.auto_error WHERE is_active AND NOT is_delete AND (error_code, public_code, error_class) IN (
        (${lit(FB40.code)}, ${lit(FB40.pub)}, ${lit(FB40.cls)}), (${lit(FB57.code)}, ${lit(FB57.pub)}, ${lit(FB57.cls)}))) <> 2 THEN
    RAISE EXCEPTION 'V762: mã FB40 / FB57 khác bản đã đọc';
  END IF;
  IF EXISTS (SELECT 1 FROM public.auto_error WHERE error_code = ${lit(FB59.code)} OR public_code = ${lit(FB59.pub)}) THEN
    RAISE EXCEPTION 'V762: đã có mã ${FB59.pub}';
  END IF;
  IF EXISTS (SELECT 1 FROM public.auto_outcome_policies WHERE source = ${lit(SOURCE)} OR error_code = ${lit(FB59.code)}) THEN
    RAISE EXCEPTION 'V762: đã có chính sách nguồn ${SOURCE} hoặc của mã mới';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_status WHERE id = 21 AND code = 'campaign_detail_failed' AND status_value = 'thất bại') THEN
    RAISE EXCEPTION 'V762: trạng thái 21 không phải "thất bại"';
  END IF;
  -- Nghĩa mới của campaign_hold_minutes đi với ngưỡng: lúc đọc production chưa dòng nào dùng.
  IF EXISTS (SELECT 1 FROM public.auto_outcome_policies WHERE is_active AND NOT is_delete AND campaign_effect = 'hold' AND streak_threshold IS NOT NULL
               AND coalesce(campaign_hold_minutes, 0) > 0) THEN
    RAISE EXCEPTION 'V762: đã có chính sách khác dùng hold kèm ngưỡng và số phút';
  END IF;
${FUNCTIONS.map(f => guardFunction(f, f.oldMd5, 'V762')).join('\n')}
END $pre$;

${waitSnapshot('v762_wait_before')}

${FUNCTIONS.map(f => patchFunction(f, f.pairs, f.newMd5, 'V762')).join('\n\n')}

${EDITS.map(e => `UPDATE public.auto_blocks SET code = replace(code, ${dq(e.from)}, ${dq(e.to)}), updated_at = now()
 WHERE id = ${BLOCK.id} AND strpos(code, ${dq(e.to)}) = 0;`).join('\n')}
UPDATE public.auto_engine_block_steps SET reviewed_code_md5 = '${NEW_MD5}', updated_at = now()
 WHERE id = ${STEP.id} AND block_id = ${BLOCK.id} AND reviewed_code_md5 = '${BLOCK.oldMd5}';

${CODES_POLICIES_SQL}
UPDATE public.auto_system_settings SET value = ${lit(SIGNS_AFTER_JSON)}, updated_at = now()
 WHERE key = '${SIGNS_KEY}' AND md5(value) = '${SIGNS_BEFORE_MD5}';

DO $post$
DECLARE v_p jsonb; v_text text; v_n integer;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = ${BLOCK.id} AND md5(code) = '${NEW_MD5}') THEN
    RAISE EXCEPTION 'V762 postflight: code block ${BLOCK.id} không ra đúng bản mong đợi (md5 ${NEW_MD5})';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = ${BLOCK.sourceId} AND md5(code) = '${BLOCK.sourceMd5}') THEN
    RAISE EXCEPTION 'V762 postflight: block bộ cũ ${BLOCK.sourceId} bị đổi';
  END IF;
  IF EXISTS (SELECT 1 FROM public.auto_engine_block_steps WHERE block_id = ${BLOCK.id} AND reviewed_code_md5 IS DISTINCT FROM '${NEW_MD5}') THEN
    RAISE EXCEPTION 'V762 postflight: danh mục bước của block ${BLOCK.id} chưa ghi md5 mới';
  END IF;
  IF (SELECT md5(value) FROM public.auto_system_settings WHERE key = '${SIGNS_KEY}') IS DISTINCT FROM '${SIGNS_AFTER_MD5}' THEN
    RAISE EXCEPTION 'V762 postflight: dòng ${SIGNS_KEY}';
  END IF;
  SELECT count(*) INTO v_n FROM public.auto_outcome_policies WHERE source = ${lit(SOURCE)} AND is_active AND NOT is_delete;
  IF v_n <> 1 THEN RAISE EXCEPTION 'V762 postflight: % dòng chính sách mới', v_n; END IF;
  SELECT count(*) INTO v_n FROM public.auto_error WHERE is_active AND NOT is_delete AND error_code = ${lit(FB59.code)} AND public_code = ${lit(FB59.pub)}
    AND error_class = ${lit(FB59.cls)} AND customer_title = ${lit(FB59.title)} AND customer_help IS NOT DISTINCT FROM ${lit(FB59.help)};
  IF v_n <> 1 THEN RAISE EXCEPTION 'V762 postflight: % mã mới đúng câu', v_n; END IF;
${FUNCTIONS.map(f => guardFunction(f, f.newMd5, 'V762 postflight')).join('\n')}
  v_text := public.aka_agent_engine_wait_note(${lit(FB59.code)}, timestamptz '2026-12-12 18:30:00+07');
  IF v_text IS DISTINCT FROM ${lit(REST_NOTE)} THEN RAISE EXCEPTION 'V762 postflight: câu nghỉ của ${FB59.pub}: %', v_text; END IF;
${waitSame('v762_wait_before', 'V762 postflight')}
${policyChecks}
${classifyCheck}
END $post$;

COMMIT;
`

const rollback = `-- Gỡ ${NAME}: trả block ${BLOCK.id}, danh mục bước ${STEP.id} và dòng ${SIGNS_KEY} về bản trước V762; hai thân hàm về bản
-- trước (PostgREST nạp lại schema, chạy ngoài giờ làm việc); tắt mã ${FB59.pub} và dòng chính sách nguồn ${SOURCE} (không xoá: auto_engine_outcomes có thể
-- đã giữ mã). Tài khoản đang nghỉ vì ${FB59.pub} vẫn nghỉ tới hết giờ (tối đa ${REST_MINUTES / 60} giờ). Chỉ chạy khi block và dòng dấu hiệu đang đúng bản V762 (đã ai sửa sau V762
-- thì dừng, không ghi đè). Sinh bằng scripts/build-v762-sql.cjs.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

DO $pre$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = ${BLOCK.id} AND md5(code) = '${NEW_MD5}') THEN
    RAISE EXCEPTION 'Gỡ V762: block ${BLOCK.id} khác bản V762 (md5 ${NEW_MD5})';
  END IF;
  IF (SELECT md5(value) FROM public.auto_system_settings WHERE key = '${SIGNS_KEY}') IS DISTINCT FROM '${SIGNS_AFTER_MD5}' THEN
    RAISE EXCEPTION 'Gỡ V762: dòng ${SIGNS_KEY} khác bản V762';
  END IF;
${FUNCTIONS.map(f => guardFunction(f, f.newMd5, 'Gỡ V762')).join('\n')}
END $pre$;

${waitSnapshot('v762_rollback_wait')}

${FUNCTIONS.map(f => patchFunction(f, reversed(f), f.oldMd5, 'Gỡ V762')).join('\n\n')}

UPDATE public.auto_system_settings SET value = ${lit(LIVE.signs.value)}, updated_at = now()
 WHERE key = '${SIGNS_KEY}' AND md5(value) = '${SIGNS_AFTER_MD5}';
${[...EDITS].reverse().map(e => `UPDATE public.auto_blocks SET code = replace(code, ${dq(e.to)}, ${dq(e.from)}), updated_at = now()
 WHERE id = ${BLOCK.id};`).join('\n')}
UPDATE public.auto_engine_block_steps SET reviewed_code_md5 = '${BLOCK.oldMd5}', updated_at = now()
 WHERE id = ${STEP.id} AND block_id = ${BLOCK.id} AND reviewed_code_md5 = '${NEW_MD5}';
UPDATE public.auto_outcome_policies SET is_active = false WHERE source = ${lit(SOURCE)} AND is_active;
UPDATE public.auto_error SET is_active = false, updated_at = now() WHERE error_code = ${lit(FB59.code)};

DO $post$
DECLARE v_n integer;
BEGIN
${FUNCTIONS.map(f => guardFunction(f, f.oldMd5, 'Gỡ V762')).join('\n')}
${waitSame('v762_rollback_wait', 'Gỡ V762')}
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = ${BLOCK.id} AND md5(code) = '${BLOCK.oldMd5}')
     OR EXISTS (SELECT 1 FROM public.auto_engine_block_steps WHERE block_id = ${BLOCK.id} AND reviewed_code_md5 IS DISTINCT FROM '${BLOCK.oldMd5}')
     OR (SELECT md5(value) FROM public.auto_system_settings WHERE key = '${SIGNS_KEY}') IS DISTINCT FROM '${SIGNS_BEFORE_MD5}'
     OR EXISTS (SELECT 1 FROM public.auto_outcome_policies WHERE source = ${lit(SOURCE)} AND is_active)
     OR EXISTS (SELECT 1 FROM public.auto_error WHERE error_code = ${lit(FB59.code)} AND is_active) THEN
    RAISE EXCEPTION 'Gỡ V762: dữ liệu chưa về bản trước V762';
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
  for (const f of FUNCTIONS) console.log(`${f.sig}: ${f.oldMd5} -> ${f.newMd5}`)
}

module.exports = { NAME, ROLLBACK_NAME, SOURCE, ACTION, CAMPAIGN_ACTION, PHASES, BLOCK, STEP, FB40, FB57, FB59, EDITS, BRANCH, NEW_CODE, NEW_MD5, SIGNS_KEY,
  SIGNS_BEFORE_MD5, SIGNS_AFTER_JSON, SIGNS_AFTER_MD5, NEW_SIGN, OLD_FB40_MESSAGE, POLICY, LIVE, CODES_POLICIES_SQL, SIGNAL, THRESHOLD, REST_MINUTES, REST_FIELDS, REST_NOTE, REPORT, WAIT, REPORT_PAIRS, WAIT_PAIRS, migration, rollback }
