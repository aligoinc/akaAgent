#!/usr/bin/env node
// Sinh migration V711 (anh chốt 03/12/2026; docs/ENGINE_V2_FACEBOOK_GROUP_POST_PAGE_CHECK_V711.md): đăng bài nhóm chỉ mở ô đăng bài khi trang
// đang mở là trang nhóm.
//   * Lượt 8037338 (02/12, tài khoản 3245): mở nhóm thì Facebook chuyển sang trang cảnh báo bảo mật `/hacked-protection/details/`, bước đóng hộp
//     thoại bấm "Đóng", block mở ô đăng bài (2844) bấm ô đăng bài của trang đang hiện nên bài lên trang cá nhân, dòng lịch sử vẫn ghi "Đăng bài
//     thành công vào <nhóm>".
//   * Block 2844 (bộ cũ 27 không đổi; anh chốt chỉ engine): với đăng nhóm (composerActionCode = fb_post_group) chờ tối đa 10 giây cho địa chỉ
//     trang là /groups/<nhóm>; không phải thì trả mã mới FB57, không bấm gì. Đăng trang cá nhân (workflow 328) không đổi.
//   * FB57 (anh chọn qua hộp chọn): xử lý như FB49 ở đăng nhóm (data về hàng đợi, không tính lượt, cộng chuỗi data lỗi liền, 4 data liền thì tạm
//     dừng chiến dịch), câu "Không mở được trang nhóm, chưa đăng bài", bước tiếp theo "Mở tab trình duyệt của tài khoản để kiểm tra.".
//   * Trang xác minh / đăng nhập: block trả mã ở pha trước lúc gửi nên Desktop vẫn đổi thành FB04 / FB43 theo trang (V607).
// Chỉ dữ liệu (không DDL, không nạp lại schema PostgREST), không cần phát hành app.
//   node scripts/build-v711-sql.cjs            ghi migration + bản gỡ
//   node scripts/build-v711-sql.cjs --check    chỉ kiểm file đang có khớp bộ sinh
'use strict'
const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')

const ROOT = path.resolve(__dirname, '..')
const NAME = 'migration_v711_engine_facebook_group_post_page_check'
const ROLLBACK_NAME = 'rollback_v711_engine_facebook_group_post_page_check'
const SOURCE = 'v711'
const md5 = text => crypto.createHash('md5').update(text, 'utf8').digest('hex')
const lit = text => text == null ? 'NULL' : `'${String(text).replace(/'/g, "''")}'`
const LIVE = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures/engine-v2-facebook/v711-live-20261203.json'), 'utf8'))

const ACTION = 'fb_post_group'
const CAMPAIGN_ACTION = 'facebook_group_post'
const BLOCK = { id: 2844, name: '[engine] fb_open_composer', sourceId: 27, oldMd5: '62b842acb7b45fdf4aad976775db3c56',
  sourceMd5: '62b842acb7b45fdf4aad976775db3c56' }
const STEP = { id: 1, commitLevel: 1, sendOps: [] }
if (LIVE.block.id !== BLOCK.id || LIVE.block.name !== BLOCK.name || md5(LIVE.block.code) !== BLOCK.oldMd5 || LIVE.block.md5 !== BLOCK.oldMd5) {
  throw new Error('Fixture block 2844 lệch')
}
if (LIVE.sourceBlock.id !== BLOCK.sourceId || LIVE.sourceBlock.md5 !== BLOCK.sourceMd5) throw new Error('Fixture block bộ cũ 27 lệch')
if (LIVE.copy.source_block_id !== BLOCK.sourceId || LIVE.copy.engine_block_id !== BLOCK.id || LIVE.stepCount !== 1 || LIVE.step.id !== STEP.id
  || LIVE.step.block_id !== BLOCK.id || LIVE.step.reviewed_code_md5 !== BLOCK.oldMd5 || LIVE.step.commit_level !== STEP.commitLevel
  || JSON.stringify(LIVE.step.send_ops) !== '[]') throw new Error('Fixture danh mục bước / sổ chép lệch')
const NODES = LIVE.nodes.map(n => `${n.wf}:${n.node}:${n.cfg && n.cfg.composerActionCode}`).sort().join(',')
if (NODES !== '321:open_composer:fb_post_group,328:open_composer:fb_post_my_profile') throw new Error(`Fixture: block 2844 dùng ở ${NODES}`)
if (LIVE.maxFb !== 56) throw new Error(`Fixture: mã FB lớn nhất là FB${LIVE.maxFb}, cần FB56`)
if (LIVE.status21 !== 'thất bại') throw new Error('Fixture: trạng thái 21 không phải "thất bại"')

// FB49 (V597) giữ nguyên; FB57 là mã mới, chính sách bằng chính sách gộp của FB49 ở đăng nhóm. Câu anh chọn qua hộp chọn 03/12.
const FB49 = { code: 'err_fb_group_post_upload_failed', pub: 'FB49', cls: 'transient' }
const FB57 = { code: 'err_fb_group_page_not_opened', pub: 'FB57', cls: 'transient',
  title: 'Không mở được trang nhóm, chưa đăng bài', help: 'Mở tab trình duyệt của tài khoản để kiểm tra.',
  scope: 'Đăng nhóm: trước khi mở ô đăng bài, địa chỉ trang không phải trang nhóm (Facebook chuyển sang trang khác, vd cảnh báo bảo mật).' }
const E49 = LIVE.fb49
if (E49.error_code !== FB49.code || E49.public_code !== FB49.pub || E49.error_class !== FB49.cls || !E49.is_active || E49.is_delete) {
  throw new Error('Fixture FB49 lệch')
}

const CHECK = [
  '// V711: đăng nhóm chỉ mở ô đăng bài khi trang đang mở là trang nhóm. Facebook có lúc chuyển sang trang khác (cảnh báo bảo mật',
  '// /hacked-protection/, trang chủ…); ô đăng bài ở trang đó đăng lên trang cá nhân. Chờ tối đa 10 giây cho trang nhóm, không phải thì không đăng.',
  'function isGroupPage(raw) {',
  '  try {',
  "    const url = new URL(String(raw || ''))",
  '    if (!/(^|\\.)facebook\\.com$/i.test(url.hostname)) return false',
  '    const m = url.pathname.match(/^\\/groups\\/([^/]+)/)',
  "    return !!m && !['feed', 'discover', 'joins', 'search', 'create', 'notifications', 'your_groups', 'requests'].includes(m[1].toLowerCase())",
  '  } catch { return false }',
  '}',
  "if (input.composerActionCode === 'fb_post_group') {",
  '  let here = page.getURL()',
  '  for (let i = 0; i < 20 && !isGroupPage(here); i++) {',
  '    await helpers.sleep(500, signal)',
  '    here = page.getURL()',
  '  }',
  '  if (!isGroupPage(here)) {',
  "    let currentPath = ''",
  "    try { currentPath = new URL(String(here || '')).pathname } catch {}",
  '    return { opened: false, actionResult: {',
  `      actionCode: '${ACTION}', statusCode: 'campaign_detail_error', errorCode: '${FB57.code}',`,
  `      inputDataId: vars.inputDataId ?? null, operationState: 'not_committed', message: '${FB57.title}',`,
  "      data: { currentPath, stage: 'group_page_check', source: 'fb_open_composer' }",
  '    } }',
  '  }',
  '}',
  ''
].join('\n')
// Code đang chạy có dòng kết thúc CRLF ở đoạn này: neo không lấy ký tự xuống dòng để migration không chứa \r.
const ANCHOR = "const btn = await helpers.element('fb_composer_button')"
const EDITS = [{ from: ANCHOR, to: CHECK + ANCHOR }]
let NEW_CODE = LIVE.block.code
for (const edit of EDITS) {
  if (NEW_CODE.split(edit.from).length !== 2) throw new Error('Đoạn code cần sửa phải xuất hiện đúng một lần')
  NEW_CODE = NEW_CODE.replace(edit.from, () => edit.to)
}
for (const edit of EDITS) if (NEW_CODE.split(edit.to).length !== 2) throw new Error('Đoạn code mới phải xuất hiện đúng một lần')
const NEW_MD5 = md5(NEW_CODE)
const Q = '$v711$'
for (const text of [LIVE.block.code, NEW_CODE, ...EDITS.flatMap(e => [e.from, e.to])]) if (text.includes(Q)) throw new Error('Code chứa dấu nháy $v711$')
const dq = text => `${Q}${text}${Q}`

// Chính sách FB57 = chính sách gộp của FB49 ở đăng nhóm (fixture, đọc 03/12, ba pha như nhau). Khai đủ mọi cột hành vi để chính sách gộp không lấy
// trường nào từ dòng chung của mã / lớp lỗi.
const POLICY_COLUMNS = ['error_code', 'action_code', 'campaign_action_id', 'detail_status_id', 'detail_mode', 'log_template', 'campaign_note_template',
  'quota_effect', 'target_streak_effect', 'streak_threshold', 'target_effect', 'remaining_steps', 'lock_action_codes', 'lock_mode', 'run_effect',
  'pace_mode', 'campaign_effect', 'account_effect', 'login_effect', 'description', 'source']
const R49 = LIVE.resolvedFb49.before_send
for (const ph of ['in_flight', 'after_send']) if (JSON.stringify(LIVE.resolvedFb49[ph]) !== JSON.stringify(R49)) throw new Error('FB49 khác nhau theo pha')
if (R49.detail_status_id !== 21 || R49.target_effect !== 'requeue' || R49.target_streak_effect !== 'increment' || R49.quota_effect !== 'no_count'
  || R49.campaign_effect !== 'none' || R49.account_effect !== 'none' || R49.log_template !== '{message}' || R49.error_class !== FB57.cls
  || R49.streak_threshold != null || R49.lock_minutes != null) {
  throw new Error('Chính sách gộp FB49 ở đăng nhóm khác bản đã đọc 03/12')
}
const POLICY = { error_code: FB57.code, action_code: ACTION, campaign_action_id: null, detail_status_id: R49.detail_status_id, detail_mode: R49.detail_mode,
  log_template: R49.log_template, campaign_note_template: R49.campaign_note_template ?? null, quota_effect: R49.quota_effect,
  target_streak_effect: R49.target_streak_effect, streak_threshold: null, target_effect: R49.target_effect, remaining_steps: R49.remaining_steps,
  lock_action_codes: [], lock_mode: R49.lock_mode, run_effect: R49.run_effect, pace_mode: R49.pace_mode, campaign_effect: R49.campaign_effect,
  account_effect: R49.account_effect, login_effect: R49.login_effect,
  description: '[anh chốt 03/12] FB57 đăng nhóm: trang đang mở không phải trang nhóm nên không đăng; như FB49 (data về hàng đợi, không tính lượt, cộng chuỗi).',
  source: SOURCE }
const policyValues = `  (${POLICY_COLUMNS.map(col => {
  const v = POLICY[col]
  if (v === undefined || v === null) return 'NULL'
  if (Array.isArray(v)) return `ARRAY[${v.map(lit).join(', ')}]::text[]`
  return typeof v === 'number' ? String(v) : lit(v)
}).join(', ')})`

// Kết quả phải ra sau khi apply (chính sách gộp ở đăng nhóm, mọi pha): FB57 = FB49 từng trường.
const PHASES = ['before_send', 'in_flight', 'after_send']
const resolveSql = (code, phase) =>
  `public.aka_agent_engine_resolve_policy(${lit(code)}, NULL, ${lit(ACTION)}, ${lit(CAMPAIGN_ACTION)}, 'desktop', ${lit(phase)}) - 'policy_ids' - 'revisions'`
const policyChecks = PHASES.map(phase => `
  v_p := ${resolveSql(FB57.code, phase)};
  IF v_p IS DISTINCT FROM (${resolveSql(FB49.code, phase)}) THEN
    RAISE EXCEPTION 'V711 postflight: chính sách FB57 (%) ra % (FB49: %)', ${lit(phase)}, v_p, ${resolveSql(FB49.code, phase)};
  END IF;`).join('')

// Tín hiệu đúng dạng Desktop gửi (milestoneOutcomes.ts: actionResult có errorCode → { kind: 'block', code, errorCode }, pha trước lúc gửi).
const SIGNAL = { kind: 'block', code: FB57.code, errorCode: FB57.code, message: FB57.title }
const classifyCheck = `
  SELECT c.error_code INTO v_text FROM public.aka_agent_engine_classify_signal('facebook', ${lit(ACTION)}, 'before_send', ${lit(JSON.stringify(SIGNAL))}::jsonb) c;
  IF v_text IS DISTINCT FROM ${lit(FB57.code)} THEN RAISE EXCEPTION 'V711 postflight: tín hiệu FB57 ra %', v_text; END IF;`

// Riêng phần mã + chính sách (đúng câu trong migration), cho DB thử của bộ kiểm Desktop.
const CODES_POLICIES_SQL = `INSERT INTO public.auto_error (error_type, error_code, error_name, error_desc, noti_running_process, noti_campaign,
  disable_action_codes, counts_toward_limit, counts_toward_bad_target, disable_action_mode, zalo_error_codes, zalo_action_codes,
  is_active, is_delete, public_code, error_class, customer_title, customer_help)
VALUES
  ('engine v2', ${lit(FB57.code)}, ${lit(FB57.title)}, ${lit(`V711 (engine v2): ${FB57.scope}`)}, NULL, NULL, '{}', false, false, 'fixed_minutes',
   '{}', '{}', true, false, ${lit(FB57.pub)}, ${lit(FB57.cls)}, ${lit(FB57.title)}, ${lit(FB57.help)});

INSERT INTO public.auto_outcome_policies (${POLICY_COLUMNS.join(', ')}) VALUES
${policyValues};
`

const migration = `-- ${NAME}: đăng bài nhóm chỉ mở ô đăng bài khi trang đang mở là trang nhóm; không phải thì
-- báo mã mới ${FB57.pub} "${FB57.title}". Anh chốt 03/12/2026 (lượt 8037338 đăng nhầm lên trang cá nhân khi Facebook chuyển sang trang
-- cảnh báo bảo mật; docs/ENGINE_V2_FACEBOOK_GROUP_POST_PAGE_CHECK_V711.md). Sinh bằng scripts/build-v711-sql.cjs (nguồn kiểm
-- scripts/fixtures/engine-v2-facebook/v711-live-20261203.json), không sửa tay. Chỉ dữ liệu, không DDL (không nạp lại schema PostgREST).
--   * Bản "[engine]" của block mở ô đăng bài (${BLOCK.id}; bộ cũ ${BLOCK.sourceId} không đổi): đăng nhóm chờ tối đa 10 giây cho địa chỉ trang là
--     /groups/<nhóm>, không phải thì trả ${FB57.pub}, không bấm gì. Đăng trang cá nhân không đổi.
--   * ${FB57.pub}: như ${FB49.pub} ở đăng nhóm (data về hàng đợi, không tính lượt, cộng chuỗi; 4 data liền thì tạm dừng chiến dịch).
-- Gỡ: ${ROLLBACK_NAME}.sql.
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
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = ${BLOCK.id} AND name = ${lit(BLOCK.name)} AND md5(code) = '${BLOCK.oldMd5}') THEN
    RAISE EXCEPTION 'V711: block ${BLOCK.id} khác bản đã đọc (md5 ${BLOCK.oldMd5}), đọc lại và sinh lại';
  END IF;
  SELECT count(*) INTO v_n FROM public.auto_engine_block_steps WHERE block_id = ${BLOCK.id};
  IF v_n <> 1 THEN RAISE EXCEPTION 'V711: block ${BLOCK.id} có % dòng danh mục bước, cần 1', v_n; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_engine_block_steps WHERE id = ${STEP.id} AND block_id = ${BLOCK.id} AND commit_level = ${STEP.commitLevel}
                   AND send_ops = '${JSON.stringify(STEP.sendOps)}'::jsonb AND reviewed_code_md5 = '${BLOCK.oldMd5}') THEN
    RAISE EXCEPTION 'V711: dòng danh mục bước ${STEP.id} khác bản đã đọc';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_error WHERE error_code = ${lit(FB49.code)} AND public_code = ${lit(FB49.pub)} AND is_active AND NOT is_delete
                   AND error_class = ${lit(FB49.cls)}) THEN
    RAISE EXCEPTION 'V711: mã FB49 khác bản đã đọc';
  END IF;
  IF EXISTS (SELECT 1 FROM public.auto_error WHERE error_code = ${lit(FB57.code)} OR public_code = ${lit(FB57.pub)}) THEN
    RAISE EXCEPTION 'V711: đã có mã ${FB57.pub}';
  END IF;
  IF EXISTS (SELECT 1 FROM public.auto_outcome_policies WHERE source = ${lit(SOURCE)} OR error_code = ${lit(FB57.code)}) THEN
    RAISE EXCEPTION 'V711: đã có chính sách nguồn ${SOURCE} hoặc của mã mới';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_status WHERE id = 21 AND code = 'campaign_detail_failed' AND status_value = 'thất bại') THEN
    RAISE EXCEPTION 'V711: trạng thái 21 không phải "thất bại"';
  END IF;
END $pre$;

${EDITS.map(e => `UPDATE public.auto_blocks SET code = replace(code, ${dq(e.from)}, ${dq(e.to)}), updated_at = now()
 WHERE id = ${BLOCK.id} AND strpos(code, ${dq(e.to)}) = 0;`).join('\n')}
UPDATE public.auto_engine_block_steps SET reviewed_code_md5 = '${NEW_MD5}', updated_at = now()
 WHERE id = ${STEP.id} AND block_id = ${BLOCK.id} AND reviewed_code_md5 = '${BLOCK.oldMd5}';

${CODES_POLICIES_SQL}
DO $post$
DECLARE v_p jsonb; v_text text; v_n integer;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = ${BLOCK.id} AND md5(code) = '${NEW_MD5}') THEN
    RAISE EXCEPTION 'V711 postflight: code block ${BLOCK.id} không ra đúng bản mong đợi (md5 ${NEW_MD5})';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = ${BLOCK.sourceId} AND md5(code) = '${BLOCK.sourceMd5}') THEN
    RAISE EXCEPTION 'V711 postflight: block bộ cũ ${BLOCK.sourceId} bị đổi';
  END IF;
  IF EXISTS (SELECT 1 FROM public.auto_engine_block_steps WHERE block_id = ${BLOCK.id} AND reviewed_code_md5 IS DISTINCT FROM '${NEW_MD5}') THEN
    RAISE EXCEPTION 'V711 postflight: danh mục bước của block ${BLOCK.id} chưa ghi md5 mới';
  END IF;
  SELECT count(*) INTO v_n FROM public.auto_outcome_policies WHERE source = ${lit(SOURCE)} AND is_active AND NOT is_delete;
  IF v_n <> 1 THEN RAISE EXCEPTION 'V711 postflight: % dòng chính sách mới', v_n; END IF;
  SELECT count(*) INTO v_n FROM public.auto_error WHERE is_active AND NOT is_delete AND error_code = ${lit(FB57.code)} AND public_code = ${lit(FB57.pub)}
    AND error_class = ${lit(FB57.cls)} AND customer_title = ${lit(FB57.title)} AND customer_help = ${lit(FB57.help)};
  IF v_n <> 1 THEN RAISE EXCEPTION 'V711 postflight: % mã mới đúng câu', v_n; END IF;
${policyChecks}
${classifyCheck}
END $post$;

COMMIT;
`

const rollback = `-- Gỡ ${NAME}: trả block ${BLOCK.id} và danh mục bước ${STEP.id} về bản trước V711; tắt mã ${FB57.pub} và dòng chính sách nguồn ${SOURCE}
-- (không xoá: auto_engine_outcomes có thể đã giữ mã). Chỉ chạy khi block đang đúng bản V711 (đã ai sửa sau V711 thì dừng, không ghi đè).
-- Sinh bằng scripts/build-v711-sql.cjs.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

DO $pre$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = ${BLOCK.id} AND md5(code) = '${NEW_MD5}') THEN
    RAISE EXCEPTION 'Gỡ V711: block ${BLOCK.id} khác bản V711 (md5 ${NEW_MD5})';
  END IF;
END $pre$;

${[...EDITS].reverse().map(e => `UPDATE public.auto_blocks SET code = replace(code, ${dq(e.to)}, ${dq(e.from)}), updated_at = now()
 WHERE id = ${BLOCK.id};`).join('\n')}
UPDATE public.auto_engine_block_steps SET reviewed_code_md5 = '${BLOCK.oldMd5}', updated_at = now()
 WHERE id = ${STEP.id} AND block_id = ${BLOCK.id} AND reviewed_code_md5 = '${NEW_MD5}';
UPDATE public.auto_outcome_policies SET is_active = false WHERE source = ${lit(SOURCE)} AND is_active;
UPDATE public.auto_error SET is_active = false, updated_at = now() WHERE error_code = ${lit(FB57.code)};

DO $post$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = ${BLOCK.id} AND md5(code) = '${BLOCK.oldMd5}')
     OR EXISTS (SELECT 1 FROM public.auto_engine_block_steps WHERE block_id = ${BLOCK.id} AND reviewed_code_md5 IS DISTINCT FROM '${BLOCK.oldMd5}')
     OR EXISTS (SELECT 1 FROM public.auto_outcome_policies WHERE source = ${lit(SOURCE)} AND is_active)
     OR EXISTS (SELECT 1 FROM public.auto_error WHERE error_code = ${lit(FB57.code)} AND is_active) THEN
    RAISE EXCEPTION 'Gỡ V711: dữ liệu chưa về bản trước V711';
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

module.exports = { NAME, ROLLBACK_NAME, SOURCE, ACTION, CAMPAIGN_ACTION, BLOCK, STEP, FB49, FB57, EDITS, NEW_CODE, NEW_MD5, POLICY, PHASES, LIVE,
  CODES_POLICIES_SQL, SIGNAL, migration, rollback }
