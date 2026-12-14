#!/usr/bin/env node
// Sinh migration V736 (câu 42392 của hộp thư lỗi, anh chốt 08/12/2026 "Cả hai về hàng đợi, điều kiện chặt";
// docs/ENGINE_V2_FACEBOOK_GROUP_POST_FREQUENCY_REQUEUE_V736.md): đăng nhóm mà Facebook ghi chữ đỏ "giới hạn tần suất bạn đăng bài" (FB02) trong hộp
// Tạo bài viết. Ảnh + DOM yêu cầu 44 / 45 / 90: hộp còn mở, nút Đăng bấm được, không còn "Đang đăng", bài không lên nhóm chính lẫn nhóm chia sẻ kèm
// (Facebook từ chối cả lần đăng). Block 2871 hôm nay ném lỗi ⇒ dòng "lỗi" sau dấu gửi ⇒ "không rõ đã gửi": data chính đóng, nhóm chia sẻ kèm đóng UNK01
// và tính lượt dù bài chưa lên.
//   * Nhánh dò sớm của block 2871 (V673, thấy chữ đỏ 2 vòng liền): nút Đăng còn bấm được (không aria-disabled) và không thấy "Đang đăng" thì trả kết
//     quả rõ ràng "chưa gửi" (actionResult FB02, operationState not_committed) thay vì ném lỗi; Desktop báo pha before_send ⇒ dấu gửi "chưa giao",
//     nhóm chia sẻ kèm về hàng đợi (đường có sẵn từ 9.9.0, như FB49). Không thỏa điều kiện thì ném lỗi như cũ. Nhánh hết giờ (element 1710) giữ nguyên.
//   * Một dòng chính sách FB02 × fb_post_group: data về hàng đợi (target_effect requeue). Tạm dừng chiến dịch, không tính lượt, câu ghi chú giữ như
//     cũ. Lượt FB02 còn "không rõ đã gửi" (ném lỗi như cũ) vẫn đóng data vì luật no_requeue_after_delivery của report_v1.
// Chỉ dữ liệu (không DDL, không nạp lại schema PostgREST), chỉ bản "[engine]" của block (bộ cũ 2624 không đổi), không cần phát hành app.
//   node scripts/build-v736-sql.cjs            ghi migration + bản gỡ
//   node scripts/build-v736-sql.cjs --check    chỉ kiểm file đang có khớp bộ sinh
'use strict'
const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')

const ROOT = path.resolve(__dirname, '..')
const NAME = 'migration_v736_engine_facebook_group_post_frequency_requeue'
const ROLLBACK_NAME = 'rollback_v736_engine_facebook_group_post_frequency_requeue'
const SOURCE = 'v736'
const md5 = text => crypto.createHash('md5').update(text, 'utf8').digest('hex')
const lit = text => text == null ? 'NULL' : `'${String(text).replace(/'/g, "''")}'`
const LIVE = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures/engine-v2-facebook/v736-live-20261208.json'), 'utf8'))

const ACTION = 'fb_post_group'
const CAMPAIGN_ACTION = 'facebook_group_post'
const BLOCK = { id: 2871, name: '[engine] fb_verify_group_post_form_closed', sourceId: 2624, oldMd5: '9345a22bb8817271980987dbc9225aaf',
  sourceMd5: 'e433ac1a58ac08535c53010fdc5e9ba7' }
const STEP = { id: 4, commitLevel: 1, sendOps: [] }
const FB02 = { code: 'err_group_post_frequency_limit', pub: 'FB02', cls: 'account_restricted', title: 'Facebook báo tài khoản đăng bài vào nhóm quá nhanh' }
const ERROR_STATUS = { id: 22, code: 'campaign_detail_error', value: 'lỗi' }
const PHASES = ['before_send', 'in_flight', 'after_send']
const USED_ELEMENTS = ['GroupPostSubmitButtonAfterClick', 'GroupPostPostingNotice', 'GroupPostFrequencyLimitNotice']

if (LIVE.block.id !== BLOCK.id || LIVE.block.name !== BLOCK.name || md5(LIVE.block.code) !== BLOCK.oldMd5 || LIVE.block.md5 !== BLOCK.oldMd5) {
  throw new Error('Fixture block 2871 lệch')
}
if (LIVE.sourceBlock.id !== BLOCK.sourceId || LIVE.sourceBlock.md5 !== BLOCK.sourceMd5) throw new Error('Fixture block bộ cũ 2624 lệch')
if (LIVE.steps.length !== 1 || LIVE.steps[0].id !== STEP.id || LIVE.steps[0].block_id !== BLOCK.id || LIVE.steps[0].commit_level !== STEP.commitLevel
  || JSON.stringify(LIVE.steps[0].send_ops) !== '[]' || LIVE.steps[0].reviewed_code_md5 !== BLOCK.oldMd5) throw new Error('Fixture danh mục bước lệch')
if (LIVE.copy.length !== 1 || LIVE.copy[0].source_block_id !== BLOCK.sourceId) throw new Error('Fixture sổ chép block lệch')
if (LIVE.nodes.length !== 1 || LIVE.nodes[0].wf !== 321 || LIVE.nodes[0].node !== 'verify_submit') throw new Error('Fixture: block 2871 phải chỉ ở node verify_submit của workflow 321')
for (const name of USED_ELEMENTS) if (!LIVE.elements.some(e => e.name === name)) throw new Error(`Fixture thiếu element ${name}`)
const e = LIVE.error
if (e.error_code !== FB02.code || e.public_code !== FB02.pub || e.error_class !== FB02.cls || e.customer_title !== FB02.title || !e.is_active || e.is_delete) {
  throw new Error('Fixture mã FB02 lệch')
}
if (LIVE.statuses[String(ERROR_STATUS.id)].code !== ERROR_STATUS.code || LIVE.statuses[String(ERROR_STATUS.id)].value !== ERROR_STATUS.value) {
  throw new Error('Fixture trạng thái 22 lệch')
}
if (LIVE.policies.some(p => p.is_active && !p.is_delete && p.action_code === ACTION)) throw new Error('Đã có chính sách FB02 riêng cho đăng nhóm')
// Chính sách gộp hôm nay (dòng "lỗi" của FB02 ở đăng nhóm, mọi pha như nhau): data đóng, không tính lượt, tạm dừng chiến dịch.
for (const ph of PHASES) {
  const r = LIVE.resolved[ph]
  if (r.target_effect !== 'complete' || r.quota_effect !== 'no_count' || r.campaign_effect !== 'pause' || r.detail_status_id !== ERROR_STATUS.id
    || r.detail_mode !== 'inherit' || r.run_effect !== 'end_unit' || r.error_class !== FB02.cls) throw new Error(`Fixture chính sách gộp FB02 (${ph}) lệch`)
}
const RESOLVED_KEPT = Object.fromEntries(PHASES.map(ph => {
  const { policy_ids: _ids, target_effect: _target, ...rest } = LIVE.resolved[ph]
  return [ph, rest]
}))

// Chú thích trong code block không ghi số migration (đổi số thì md5 code không đổi).
const EDITS = [
  {
    from: [
      '    helpers.log(message);',
      '    throw new Error(message);',
      '  }',
      '  const waitedMs = Date.now() - publishStarted;',
      ''
    ].join('\n'),
    to: [
      '    helpers.log(message);',
      '    // Hộp Tạo bài viết còn mở, nút Đăng bấm được, không còn "Đang đăng": Facebook đã từ chối cả lần đăng (ảnh + DOM yêu cầu 44 / 45 / 90), bài',
      '    // chưa lên nhóm này lẫn nhóm chia sẻ kèm. Báo chưa đăng để data và nhóm chia sẻ kèm về hàng đợi. Không chắc như vậy thì báo như cũ.',
      "    if (await hasVisibleElement('(' + submitButton + \")[not(@aria-disabled='true')]\") && !await hasVisibleElement(postingNotice)) {",
      '      return {',
      "        ok: false, posted: false, submitClosed: false, publishTimeoutMs, waitMs: Date.now() - publishStarted, reason: 'frequency_limit', message,",
      `        actionResult: { actionCode: '${ACTION}', statusCode: '${ERROR_STATUS.code}', errorCode: '${FB02.code}', operationState: 'not_committed' }`,
      '      };',
      '    }',
      '    throw new Error(message);',
      '  }',
      '  const waitedMs = Date.now() - publishStarted;',
      ''
    ].join('\n')
  }
]
let NEW_CODE = LIVE.block.code
for (const edit of EDITS) {
  if (NEW_CODE.split(edit.from).length !== 2) throw new Error(`Đoạn code cần sửa phải xuất hiện đúng một lần: ${edit.from}`)
  NEW_CODE = NEW_CODE.replace(edit.from, () => edit.to)
}
for (const edit of EDITS) if (NEW_CODE.split(edit.to).length !== 2) throw new Error('Đoạn code mới phải xuất hiện đúng một lần')
// Đoạn sửa nằm trong nhánh dò sớm (chữ đỏ 2 vòng liền), không phải nhánh hết giờ (cũng ném câu đó).
const early = NEW_CODE.indexOf('if (frequencyLimitSeen >= 2) {')
const edited = NEW_CODE.indexOf(EDITS[0].to)
if (early < 0 || edited < early || edited - early > 300) throw new Error('Đoạn sửa không nằm ngay trong nhánh dò sớm')
let back = NEW_CODE
for (const edit of [...EDITS].reverse()) back = back.split(edit.to).join(edit.from)
if (back !== LIVE.block.code) throw new Error('Gỡ từng đoạn không ra code cũ')
const NEW_MD5 = md5(NEW_CODE)
const Q = '$v736$'
for (const text of [LIVE.block.code, NEW_CODE, ...EDITS.flatMap(x => [x.from, x.to])]) if (text.includes(Q)) throw new Error('Code chứa dấu nháy $v736$')
const dq = text => `${Q}${text}${Q}`

const POLICY = { error_code: FB02.code, action_code: ACTION, target_effect: 'requeue', source: SOURCE,
  description: '[anh chốt 08/12, câu 42392] FB02 đăng nhóm: block 2871 thấy Facebook từ chối cả lần đăng (hộp còn mở, nút Đăng bấm được, không còn "Đang đăng") thì báo chưa gửi; data về hàng đợi (nhóm chia sẻ kèm cũng về hàng đợi). Tạm dừng chiến dịch, không tính lượt như cũ. Lượt "không rõ đã gửi" vẫn đóng data (no_requeue_after_delivery).' }
const POLICIES_SQL = `INSERT INTO public.auto_outcome_policies (error_code, action_code, target_effect, description, source) VALUES
  (${lit(POLICY.error_code)}, ${lit(POLICY.action_code)}, ${lit(POLICY.target_effect)}, ${lit(POLICY.description)}, ${lit(POLICY.source)});
`

const resolveSql = phase => `public.aka_agent_engine_resolve_policy(${lit(FB02.code)}, ${ERROR_STATUS.id}, ${lit(ACTION)}, ${lit(CAMPAIGN_ACTION)}, 'desktop', ${lit(phase)})`
const keptSql = phase => `(${resolveSql(phase)} - 'policy_ids' - 'revisions' - 'target_effect')`
const resolvedGuard = (label, expectTarget) => PHASES.map(phase => `
  IF ${keptSql(phase)} IS DISTINCT FROM ${lit(JSON.stringify(RESOLVED_KEPT[phase]))}::jsonb
     OR (${resolveSql(phase)})->>'target_effect' IS DISTINCT FROM ${lit(expectTarget)} THEN
    RAISE EXCEPTION '${label}: chính sách gộp FB02 ở đăng nhóm (${phase}) ra %', ${resolveSql(phase)};
  END IF;`).join('')
// Mã FB02 ở thao tác khác (kết bạn có dòng riêng, comment / đăng trang dùng dòng chung) không lấy dòng mới.
const OTHER_ACTIONS = [['fb_add_friend', 'facebook_add_friend'], ['fb_comment', 'facebook_group_post'], ['fb_post_page', 'facebook_page_post'],
  ['fb_post_my_profile', 'facebook_timeline_post']]
const otherChecks = OTHER_ACTIONS.map(([a, ca]) => `
  IF (public.aka_agent_engine_resolve_policy(${lit(FB02.code)}, ${ERROR_STATUS.id}, ${lit(a)}, ${lit(ca)}, 'desktop', 'after_send')->'policy_ids') @> to_jsonb(v_id) THEN
    RAISE EXCEPTION 'V736 postflight: dòng chính sách mới áp nhầm cho ${a}';
  END IF;`).join('')

const migration = `-- ${NAME}: đăng nhóm, Facebook ghi "giới hạn tần suất bạn đăng bài" (FB02) và từ chối cả lần đăng (câu 42392 của hộp thư lỗi, anh chốt
-- 08/12/2026; docs/ENGINE_V2_FACEBOOK_GROUP_POST_FREQUENCY_REQUEUE_V736.md). Sinh bằng scripts/build-v736-sql.cjs (nguồn kiểm
-- scripts/fixtures/engine-v2-facebook/v736-live-20261208.json), không sửa tay. Chỉ dữ liệu, không DDL (không nạp lại schema PostgREST).
--   * Bản "[engine]" của block chờ form đăng nhóm đóng (${BLOCK.id}; bộ cũ ${BLOCK.sourceId} không đổi), nhánh dò sớm chữ đỏ giới hạn tần suất: nút Đăng còn bấm
--     được và không còn "Đang đăng" thì trả kết quả "chưa gửi" (FB02, not_committed) thay vì ném lỗi ⇒ data chính và nhóm chia sẻ kèm không bị đóng
--     "không rõ đã gửi". Trường hợp khác ném lỗi như cũ.
--   * Một dòng chính sách FB02 × ${ACTION}: data về hàng đợi. Tạm dừng chiến dịch, không tính lượt, câu ghi chú giữ như cũ.
-- Gỡ: ${ROLLBACK_NAME}.sql.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

DO $pre$
DECLARE v_n integer;
BEGIN
  IF to_regclass('supabase_migrations.schema_migrations') IS NOT NULL THEN
    IF EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE name LIKE 'migration_v736_%') THEN
      RAISE EXCEPTION 'V736: sổ migration đã có migration_v736_%%, không chạy lại';
    END IF;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = ${BLOCK.id} AND name = ${lit(BLOCK.name)} AND md5(code) = '${BLOCK.oldMd5}') THEN
    RAISE EXCEPTION 'V736: block ${BLOCK.id} khác bản đã đọc (md5 ${BLOCK.oldMd5}), đọc lại và sinh lại';
  END IF;
  SELECT count(*) INTO v_n FROM public.auto_engine_block_steps WHERE block_id = ${BLOCK.id};
  IF v_n <> 1 THEN RAISE EXCEPTION 'V736: block ${BLOCK.id} có % dòng danh mục bước, cần 1', v_n; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_engine_block_steps WHERE id = ${STEP.id} AND block_id = ${BLOCK.id} AND commit_level = ${STEP.commitLevel}
                   AND send_ops = '${JSON.stringify(STEP.sendOps)}'::jsonb AND reviewed_code_md5 = '${BLOCK.oldMd5}') THEN
    RAISE EXCEPTION 'V736: dòng danh mục bước ${STEP.id} khác bản đã đọc';
  END IF;
  SELECT count(*) INTO v_n FROM public.auto_elements WHERE name IN (${USED_ELEMENTS.map(lit).join(', ')});
  IF v_n <> ${USED_ELEMENTS.length} THEN RAISE EXCEPTION 'V736: thiếu element block ${BLOCK.id} dùng (có %)', v_n; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_error WHERE error_code = ${lit(FB02.code)} AND public_code = ${lit(FB02.pub)} AND error_class = ${lit(FB02.cls)}
                   AND customer_title = ${lit(FB02.title)} AND is_active AND NOT is_delete) THEN
    RAISE EXCEPTION 'V736: mã FB02 khác bản đã đọc';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_status WHERE id = ${ERROR_STATUS.id} AND code = ${lit(ERROR_STATUS.code)} AND status_value = ${lit(ERROR_STATUS.value)}) THEN
    RAISE EXCEPTION 'V736: trạng thái ${ERROR_STATUS.id} không phải "${ERROR_STATUS.value}"';
  END IF;
  IF EXISTS (SELECT 1 FROM public.auto_outcome_policies WHERE source = ${lit(SOURCE)}
                OR (error_code = ${lit(FB02.code)} AND action_code = ${lit(ACTION)} AND is_active AND NOT is_delete)) THEN
    RAISE EXCEPTION 'V736: đã có chính sách nguồn ${SOURCE} hoặc chính sách FB02 riêng cho đăng nhóm';
  END IF;${resolvedGuard('V736', 'complete')}
END $pre$;

${EDITS.map(x => `UPDATE public.auto_blocks SET code = replace(code, ${dq(x.from)}, ${dq(x.to)}), updated_at = now()
 WHERE id = ${BLOCK.id} AND strpos(code, ${dq(x.to)}) = 0;`).join('\n')}
UPDATE public.auto_engine_block_steps SET reviewed_code_md5 = '${NEW_MD5}', updated_at = now()
 WHERE id = ${STEP.id} AND block_id = ${BLOCK.id} AND reviewed_code_md5 = '${BLOCK.oldMd5}';

${POLICIES_SQL}
DO $post$
DECLARE v_id bigint; v_n integer;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = ${BLOCK.id} AND md5(code) = '${NEW_MD5}') THEN
    RAISE EXCEPTION 'V736 postflight: code block ${BLOCK.id} không ra đúng bản mong đợi (md5 ${NEW_MD5})';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = ${BLOCK.sourceId} AND md5(code) = '${BLOCK.sourceMd5}') THEN
    RAISE EXCEPTION 'V736 postflight: block bộ cũ ${BLOCK.sourceId} bị đổi';
  END IF;
  IF EXISTS (SELECT 1 FROM public.auto_engine_block_steps WHERE block_id = ${BLOCK.id} AND reviewed_code_md5 IS DISTINCT FROM '${NEW_MD5}') THEN
    RAISE EXCEPTION 'V736 postflight: danh mục bước của block ${BLOCK.id} chưa ghi md5 mới';
  END IF;
  SELECT count(*), max(id) INTO v_n, v_id FROM public.auto_outcome_policies WHERE source = ${lit(SOURCE)} AND is_active AND NOT is_delete;
  IF v_n <> 1 THEN RAISE EXCEPTION 'V736 postflight: % dòng chính sách mới', v_n; END IF;${resolvedGuard('V736 postflight', 'requeue')}${otherChecks}
END $post$;

COMMIT;
`

const rollback = `-- Gỡ ${NAME}: trả block ${BLOCK.id} và danh mục bước ${STEP.id} về bản trước V736 (bản V703); tắt dòng chính sách nguồn ${SOURCE} (không xoá).
-- Chỉ chạy khi block đang đúng bản V736 (đã ai sửa sau V736 thì dừng, không ghi đè). Sinh bằng scripts/build-v736-sql.cjs.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

DO $pre$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = ${BLOCK.id} AND md5(code) = '${NEW_MD5}') THEN
    RAISE EXCEPTION 'Gỡ V736: block ${BLOCK.id} khác bản V736 (md5 ${NEW_MD5})';
  END IF;
END $pre$;

${[...EDITS].reverse().map(x => `UPDATE public.auto_blocks SET code = replace(code, ${dq(x.to)}, ${dq(x.from)}), updated_at = now()
 WHERE id = ${BLOCK.id};`).join('\n')}
UPDATE public.auto_engine_block_steps SET reviewed_code_md5 = '${BLOCK.oldMd5}', updated_at = now()
 WHERE id = ${STEP.id} AND block_id = ${BLOCK.id} AND reviewed_code_md5 = '${NEW_MD5}';
UPDATE public.auto_outcome_policies SET is_active = false WHERE source = ${lit(SOURCE)} AND is_active;

DO $post$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = ${BLOCK.id} AND md5(code) = '${BLOCK.oldMd5}')
     OR EXISTS (SELECT 1 FROM public.auto_engine_block_steps WHERE block_id = ${BLOCK.id} AND reviewed_code_md5 IS DISTINCT FROM '${BLOCK.oldMd5}')
     OR EXISTS (SELECT 1 FROM public.auto_outcome_policies WHERE source = ${lit(SOURCE)} AND is_active) THEN
    RAISE EXCEPTION 'Gỡ V736: dữ liệu chưa về bản trước V736';
  END IF;${resolvedGuard('Gỡ V736', 'complete')}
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

module.exports = { NAME, ROLLBACK_NAME, SOURCE, ACTION, CAMPAIGN_ACTION, BLOCK, STEP, FB02, ERROR_STATUS, PHASES, USED_ELEMENTS, EDITS, NEW_CODE, NEW_MD5,
  POLICY, POLICIES_SQL, RESOLVED_KEPT, LIVE, migration, rollback }
