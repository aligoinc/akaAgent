#!/usr/bin/env node
// Sinh migration V774 (anh chốt 12/12/2026, docs/ENGINE_V2_FACEBOOK_PAGE_INBOX_LOAD_ERROR_V774.md): hộp thư Page không thấy ô nhập tin mà khung
// hội thoại hiện chữ Facebook "Đã xảy ra lỗi. Đã xảy ra lỗi khi tải trải nghiệm của bạn. Vui lòng thử lại sau." (5 ảnh + DOM yêu cầu chẩn đoán
// 109, tổ chức 299; hai khách hỏng y như vậy ở 5–6 chiến dịch trong nhiều tuần) thì ra mã mới FB60 thay FB46: như FB26 (đóng data, ghi thất bại,
// không tính lượt, không cộng chuỗi, chạy tiếp). Không tải lại cuộc trò chuyện (anh chốt). Không thấy chữ đó thì vẫn FB46 như cũ.
// Chỉ dữ liệu (không DDL, không nạp lại schema PostgREST), chỉ bản "[engine]" của khối 2885 (bộ cũ 2679 không đổi), dựng trên bản V773 đang chạy.
//   node scripts/build-v774-sql.cjs            ghi migration + bản gỡ
//   node scripts/build-v774-sql.cjs --check    chỉ kiểm file đang có khớp bộ sinh
'use strict'
const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')
const V773 = require('./build-v773-sql.cjs')

const ROOT = path.resolve(__dirname, '..')
const NAME = 'migration_v774_facebook_page_inbox_load_error'
const ROLLBACK_NAME = 'rollback_v774_facebook_page_inbox_load_error'
const SOURCE = 'v774'
const md5 = text => crypto.createHash('md5').update(text, 'utf8').digest('hex')
const lit = text => text == null ? 'NULL' : `'${String(text).replace(/'/g, "''")}'`
const LIVE = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures/engine-v2-facebook/v774-live-20261212.json'), 'utf8'))

const ACTION = 'fb_message_page_inbox_customer'
const BLOCK = { id: 2885, name: '[engine] fb_send_page_inbox_message', sourceId: 2679, oldMd5: V773.NEW_MD5 }
const STEP = { id: 20, commitLevel: 1, sendOps: [] }
const SIGNS_BEFORE_MD5 = 'ef02da449f25993892db25ee4086319f'
if (LIVE.block.id !== BLOCK.id || LIVE.block.name !== BLOCK.name || LIVE.block.md5 !== BLOCK.oldMd5) throw new Error('Fixture khối 2885 lệch bản V773')
if (LIVE.step.id !== STEP.id || LIVE.step.reviewed_code_md5 !== BLOCK.oldMd5 || LIVE.step.commit_level !== STEP.commitLevel
  || JSON.stringify(LIVE.step.send_ops) !== '[]') throw new Error('Fixture danh mục bước lệch')
if (md5(LIVE.signs.value) !== SIGNS_BEFORE_MD5 || LIVE.signs.md5 !== SIGNS_BEFORE_MD5) throw new Error('Fixture dấu hiệu lệch')

// Câu anh duyệt qua hộp chọn 12/12/2026; không có câu bước tiếp theo (khách không cần làm gì).
const FB60 = { code: 'err_fb_page_inbox_conversation_load_failed', pub: 'FB60', cls: 'target_permanent',
  title: 'Facebook báo lỗi khi mở cuộc trò chuyện với người này', help: null }
const FB26 = { code: 'err_fb_page_inbox_cannot_reply_blocked_by_user', pub: 'FB26', title: 'Page không gửi được tin cho người này nữa' }
const FB47 = { code: 'err_fb_page_inbox_identity_required', pub: 'FB47' }
const FB46 = { code: 'err_fb_page_inbox_message_box_not_found', pub: 'FB46' }
const note = c => c.help ? `${c.title} (${c.pub}). ${c.help}` : `${c.title} (${c.pub}).`
const FB26_POLICY = LIVE.policies.find(p => p.error_code === FB26.code)
if (!FB26_POLICY || FB26_POLICY.id !== 430 || FB26_POLICY.source !== 'v591') throw new Error('Fixture chính sách FB26 lệch')

// Element theo DOM thật (yêu cầu 109): trong khung hội thoại có tiêu đề role=heading đúng "Đã xảy ra lỗi." và ngay sau là câu bắt đầu "Đã xảy ra
// lỗi khi tải trải nghiệm của bạn". Đòi đủ hai phần và nằm trong khung hội thoại nên tin nhắn của khách có cùng chữ không bị nhận nhầm; Facebook
// đổi khung thì không khớp, vẫn FB46 như cũ.
const ELEMENT = {
  name: 'FbPageInboxThreadLoadErrorNotice',
  xpath: "//*[@data-pagelet='BizInboxDetailSectionWrapper']//*[@role='heading' and normalize-space(.)='Đã xảy ra lỗi.']/following-sibling::*[starts-with(normalize-space(.), 'Đã xảy ra lỗi khi tải trải nghiệm của bạn')]",
  description: 'V774: chữ Facebook ghi ở khung hội thoại hộp thư Page khi không mở được cuộc trò chuyện (FB60). Thêm bản tiếng Anh bằng | khi có mẫu.'
}
if (LIVE.elements.some(x => x.name === ELEMENT.name)) throw new Error(`Element ${ELEMENT.name} đã có`)

// Câu khối ném (cũng là chữ của dấu hiệu "message": câu dòng lịch sử chứa câu này).
const LOAD_ERROR_MESSAGE = FB60.title
const EDITS = [
  {
    from: "const identityRequiredNoticeXpath = await helpers.element('FbPageInboxIdentityRequiredNotice')\n",
    to: "const identityRequiredNoticeXpath = await helpers.element('FbPageInboxIdentityRequiredNotice')\n" +
      `const threadLoadErrorNoticeXpath = await helpers.element('${ELEMENT.name}')\n`
  },
  {
    from: [
      "      throw new Error('Page không gửi được tin cho người này nữa')",
      '    }',
      "    throw new Error('Không tìm thấy ô để nhập tin nhắn')",
      ''
    ].join('\n'),
    to: [
      "      throw new Error('Page không gửi được tin cho người này nữa')",
      '    }',
      "    const loadErrorNotice = await dom('exists', { selector: threadLoadErrorNoticeXpath }).catch(() => null)",
      '    if (loadErrorNotice && loadErrorNotice.ok === true) {',
      `      throw new Error('${LOAD_ERROR_MESSAGE}')`,
      '    }',
      "    throw new Error('Không tìm thấy ô để nhập tin nhắn')",
      ''
    ].join('\n')
  }
]
let NEW_CODE = V773.NEW_CODE
for (const edit of EDITS) {
  if (NEW_CODE.split(edit.from).length !== 2) throw new Error('Đoạn code cần sửa phải xuất hiện đúng một lần')
  NEW_CODE = NEW_CODE.replace(edit.from, () => edit.to)
}
for (const edit of EDITS) if (NEW_CODE.split(edit.to).length !== 2) throw new Error('Đoạn code mới phải xuất hiện đúng một lần')
const NEW_MD5 = md5(NEW_CODE)
const Q = '$v774$'
for (const text of [V773.NEW_CODE, NEW_CODE, ...EDITS.flatMap(e => [e.from, e.to])]) if (text.includes(Q)) throw new Error('Code chứa dấu nháy $v774$')
const dq = text => `${Q}${text}${Q}`

// Dấu hiệu mới đặt ngay trước dấu hiệu FB46 (câu khác hẳn nên thứ tự không đổi kết quả).
const SIGNS_BEFORE = JSON.parse(LIVE.signs.value)
if (JSON.stringify(SIGNS_BEFORE) !== LIVE.signs.value) throw new Error('Dòng dấu hiệu không phải JSON gọn')
const fb46Index = SIGNS_BEFORE.findIndex(s => s.code === FB46.code)
if (fb46Index < 0) throw new Error('Không thấy dấu hiệu FB46')
const NEW_SIGNS = [{ code: FB60.code, source: 'message', actions: [ACTION], phases: [], replaces: ['err_undefined'], texts: [LOAD_ERROR_MESSAGE] }]
const SIGNS_AFTER = [...SIGNS_BEFORE.slice(0, fb46Index), ...NEW_SIGNS, ...SIGNS_BEFORE.slice(fb46Index)]
const SIGNS_AFTER_JSON = JSON.stringify(SIGNS_AFTER)
const SIGNS_AFTER_MD5 = md5(SIGNS_AFTER_JSON)

// Chính sách: chép mọi cột hành vi của dòng FB26 hộp thư Page (V591), chỉ đổi mã và câu.
const POLICY_COLUMNS = ['error_code', 'action_code', 'campaign_action_id', 'detail_status_id', 'detail_mode', 'log_template', 'campaign_note_template',
  'quota_effect', 'target_streak_effect', 'streak_threshold', 'target_effect', 'remaining_steps', 'lock_action_codes', 'lock_mode', 'run_effect',
  'pace_mode', 'campaign_effect', 'account_effect', 'login_effect', 'description', 'source']
const POLICY = {
  ...Object.fromEntries(POLICY_COLUMNS.map(col => [col, FB26_POLICY[col]])),
  error_code: FB60.code, log_template: FB60.title, campaign_note_template: note(FB60), source: SOURCE,
  description: '[anh chốt 12/12] FB60 hộp thư Page: khung hội thoại hiện "Đã xảy ra lỗi khi tải trải nghiệm của bạn" thay ô nhập tin; như FB26: đóng data, ghi thất bại, không tính lượt, không cộng chuỗi, chạy tiếp.'
}
const policyValue = `  (${POLICY_COLUMNS.map(col => {
  const v = POLICY[col]
  if (v === undefined || v === null) return 'NULL'
  if (Array.isArray(v)) return `ARRAY[${v.map(lit).join(', ')}]::text[]`
  return typeof v === 'number' ? String(v) : lit(v)
}).join(', ')})`

// Phần mã + chính sách (bài kiểm bộ lập lịch Desktop chạy riêng phần này trên DB thử của nó).
const CODES_POLICIES_SQL = `INSERT INTO public.auto_error (error_type, error_code, error_name, error_desc, noti_running_process, noti_campaign,
  disable_action_codes, counts_toward_limit, counts_toward_bad_target, disable_action_mode, zalo_error_codes, zalo_action_codes,
  is_active, is_delete, public_code, error_class, customer_title, customer_help)
VALUES ('engine v2', ${lit(FB60.code)}, ${lit(FB60.title)}, ${lit(`V774 (engine v2): ${FB60.title}`)}, NULL, NULL, '{}', false, false, 'fixed_minutes',
  '{}', '{}', true, false, ${lit(FB60.pub)}, ${lit(FB60.cls)}, ${lit(FB60.title)}, NULL);

INSERT INTO public.auto_outcome_policies (${POLICY_COLUMNS.join(', ')}) VALUES
${policyValue};`

// Kết quả phải ra sau khi apply (chính sách gộp ở hộp thư Page, mọi pha; FB26 / FB46 không đổi).
const EXPECT = [
  [FB60.code, { target_effect: 'complete', target_streak_effect: 'ignore', campaign_effect: 'none', quota_effect: 'no_count', detail_status_id: '21',
    run_effect: 'continue', remaining_steps: 'skip', log_template: FB60.title, streak_threshold: null }],
  [FB26.code, { target_effect: 'complete', target_streak_effect: 'ignore', campaign_effect: 'none', quota_effect: 'no_count', detail_status_id: '21',
    run_effect: 'continue', log_template: FB26.title, streak_threshold: null }],
  [FB46.code, { target_effect: 'complete', target_streak_effect: 'increment', campaign_effect: 'pause', quota_effect: 'no_count', detail_status_id: '22',
    streak_threshold: '8' }]
]
const policyChecks = EXPECT.flatMap(([code, fields]) => ['before_send', 'in_flight', 'after_send'].map(phase => `
  v_p := public.aka_agent_engine_resolve_policy(${lit(code)}, NULL, ${lit(ACTION)}, 'facebook_page_to_message', 'desktop', ${lit(phase)});
  IF ${Object.entries(fields).map(([k, v]) => `v_p->>${lit(k)} IS DISTINCT FROM ${v === null ? 'NULL' : lit(v)}`).join('\n     OR ')} THEN
    RAISE EXCEPTION 'V774 postflight: chính sách % (%) ra %', ${lit(code)}, ${lit(phase)}, v_p;
  END IF;`)).join('')

// Tín hiệu đúng dạng Desktop gửi khi dấu hiệu khớp.
const CLASSIFY = [
  [FB60.code, `Lỗi nhắn tin khách inbox page đến A: ${LOAD_ERROR_MESSAGE}`],
  [FB26.code, `Lỗi nhắn tin khách inbox page đến A: ${FB26.title}`],
  [FB46.code, 'Lỗi nhắn tin khách inbox page đến A: Không tìm thấy ô để nhập tin nhắn']
]
const classifyChecks = CLASSIFY.map(([code, message]) => `
  SELECT c.error_code INTO v_text FROM public.aka_agent_engine_classify_signal('facebook', ${lit(ACTION)}, 'in_flight',
    ${lit(JSON.stringify({ kind: 'block', code, errorCode: code, message }))}::jsonb) c;
  IF v_text IS DISTINCT FROM ${lit(code)} THEN RAISE EXCEPTION 'V774 postflight: tín hiệu % ra %', ${lit(code)}, v_text; END IF;`).join('')

const migration = `-- ${NAME}: hộp thư Page không thấy ô nhập tin mà khung hội thoại hiện "Đã xảy ra lỗi khi tải trải nghiệm của bạn" thì ra FB60 thay FB46.
-- Anh chốt 12/12/2026 (docs/ENGINE_V2_FACEBOOK_PAGE_INBOX_LOAD_ERROR_V774.md). Sinh bằng scripts/build-v774-sql.cjs (nguồn kiểm
-- scripts/fixtures/engine-v2-facebook/v774-live-20261212.json, khối dựng từ scripts/build-v773-sql.cjs), không sửa tay. Chỉ dữ liệu, không DDL
-- (không nạp lại schema PostgREST).
--   * Element mới ${ELEMENT.name} ở auto_elements (sửa XPath ở màn Element khi Facebook đổi chữ).
--   * Bản "[engine]" của khối gửi tin hộp thư Page (2885; bộ cũ 2679 không đổi): không thấy ô nhập tin thì dò thêm chữ đó, thấy thì báo câu riêng.
--   * Dấu hiệu "message" ở facebook.error_signs đổi câu đó ra FB60 (thay err_undefined như FB46).
--   * Mã mới FB60 "${FB60.title}", chính sách hộp thư Page chép từ FB26: đóng data, ghi thất bại, không tính lượt, không cộng chuỗi, chạy tiếp.
--   * Thêm FB60 vào engine.error_watch.knownCodes như FB26 (bộ kiểm lỗi không mở ca "mã chưa có kết luận").
-- Không thấy chữ đó thì vẫn FB46 như V575. Gỡ: ${ROLLBACK_NAME}.sql.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

DO $pre$
DECLARE v_n integer;
BEGIN
  IF to_regclass('supabase_migrations.schema_migrations') IS NOT NULL THEN
    IF EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE name LIKE 'migration_v774_%') THEN
      RAISE EXCEPTION 'V774: sổ migration đã có migration_v774_%%, không chạy lại';
    END IF;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = ${BLOCK.id} AND name = ${lit(BLOCK.name)} AND md5(code) = '${BLOCK.oldMd5}') THEN
    RAISE EXCEPTION 'V774: khối ${BLOCK.id} khác bản V773 đã đọc (md5 ${BLOCK.oldMd5}), đọc lại và sinh lại';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_engine_block_copies WHERE engine_block_id = ${BLOCK.id} AND source_block_id = ${BLOCK.sourceId}) THEN
    RAISE EXCEPTION 'V774: thiếu sổ chép khối ${BLOCK.id}';
  END IF;
  SELECT count(*) INTO v_n FROM public.auto_engine_block_steps WHERE block_id = ${BLOCK.id};
  IF v_n <> 1 THEN RAISE EXCEPTION 'V774: khối ${BLOCK.id} có % dòng danh mục bước, cần 1', v_n; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_engine_block_steps WHERE id = ${STEP.id} AND block_id = ${BLOCK.id} AND commit_level = ${STEP.commitLevel}
                   AND send_ops = '${JSON.stringify(STEP.sendOps)}'::jsonb AND reviewed_code_md5 = '${BLOCK.oldMd5}') THEN
    RAISE EXCEPTION 'V774: dòng danh mục bước ${STEP.id} khác bản đã đọc';
  END IF;
  IF (SELECT md5(value) FROM public.auto_system_settings WHERE key = 'facebook.error_signs') IS DISTINCT FROM '${SIGNS_BEFORE_MD5}' THEN
    RAISE EXCEPTION 'V774: dòng facebook.error_signs đã đổi';
  END IF;
  IF EXISTS (SELECT 1 FROM public.auto_elements WHERE name = ${lit(ELEMENT.name)}) THEN
    RAISE EXCEPTION 'V774: đã có element ${ELEMENT.name}';
  END IF;
  IF EXISTS (SELECT 1 FROM public.auto_error WHERE error_code = ${lit(FB60.code)} OR public_code = ${lit(FB60.pub)}) THEN
    RAISE EXCEPTION 'V774: đã có mã ${FB60.pub}';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_error WHERE error_code = ${lit(FB46.code)} AND public_code = 'FB46' AND is_active AND NOT is_delete) THEN
    RAISE EXCEPTION 'V774: thiếu mã FB46';
  END IF;
  IF EXISTS (SELECT 1 FROM public.auto_outcome_policies WHERE source = ${lit(SOURCE)}) THEN
    RAISE EXCEPTION 'V774: đã có dòng chính sách nguồn ${SOURCE}';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_outcome_policies WHERE error_code = ${lit(FB26.code)} AND action_code = ${lit(ACTION)}
                   AND source = 'v591' AND is_active AND NOT is_delete AND detail_status_id = 21 AND quota_effect = 'no_count'
                   AND target_streak_effect = 'ignore' AND target_effect = 'complete' AND campaign_effect = 'none' AND run_effect = 'continue') THEN
    RAISE EXCEPTION 'V774: dòng chính sách FB26 hộp thư Page khác bản đã đọc';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_status WHERE id = 21 AND code = 'campaign_detail_failed' AND status_value = 'thất bại') THEN
    RAISE EXCEPTION 'V774: trạng thái 21 không phải "thất bại"';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_system_settings WHERE key = 'engine.error_watch' AND jsonb_typeof(value::jsonb->'knownCodes') = 'array') THEN
    RAISE EXCEPTION 'V774: dòng engine.error_watch không có knownCodes';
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

UPDATE public.auto_system_settings
   SET value = jsonb_set(value::jsonb, '{knownCodes}', (value::jsonb->'knownCodes') || jsonb_build_array(${lit(FB60.code)}::text))::text, updated_at = now()
 WHERE key = 'engine.error_watch' AND NOT ((value::jsonb->'knownCodes') ? ${lit(FB60.code)});

DO $post$
DECLARE v_p jsonb; v_text text; v_n integer;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = ${BLOCK.id} AND md5(code) = '${NEW_MD5}') THEN
    RAISE EXCEPTION 'V774 postflight: code khối ${BLOCK.id} không ra đúng bản mong đợi (md5 ${NEW_MD5})';
  END IF;
  IF EXISTS (SELECT 1 FROM public.auto_engine_block_steps WHERE block_id = ${BLOCK.id} AND reviewed_code_md5 IS DISTINCT FROM '${NEW_MD5}') THEN
    RAISE EXCEPTION 'V774 postflight: danh mục bước của khối ${BLOCK.id} chưa ghi md5 mới';
  END IF;
  IF (SELECT md5(value) FROM public.auto_system_settings WHERE key = 'facebook.error_signs') IS DISTINCT FROM '${SIGNS_AFTER_MD5}' THEN
    RAISE EXCEPTION 'V774 postflight: dòng facebook.error_signs';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_elements WHERE name = ${lit(ELEMENT.name)} AND xpath = ${lit(ELEMENT.xpath)}) THEN
    RAISE EXCEPTION 'V774 postflight: element mới';
  END IF;
  SELECT count(*) INTO v_n FROM public.auto_outcome_policies WHERE source = ${lit(SOURCE)} AND is_active AND NOT is_delete;
  IF v_n <> 1 THEN RAISE EXCEPTION 'V774 postflight: % dòng chính sách mới', v_n; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_error WHERE error_code = ${lit(FB60.code)} AND public_code = ${lit(FB60.pub)} AND is_active
                   AND customer_title = ${lit(FB60.title)} AND customer_help IS NULL AND error_class = ${lit(FB60.cls)}) THEN
    RAISE EXCEPTION 'V774 postflight: mã ${FB60.pub}';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_system_settings WHERE key = 'engine.error_watch' AND (value::jsonb->'knownCodes') ? ${lit(FB60.code)}) THEN
    RAISE EXCEPTION 'V774 postflight: knownCodes chưa có ${FB60.pub}';
  END IF;
${policyChecks}
${classifyChecks}
END $post$;

COMMIT;
`

const rollback = `-- Gỡ ${NAME}: trả khối 2885, danh mục bước 20 và dòng facebook.error_signs về bản V773; tắt FB60 và dòng chính sách nguồn ${SOURCE} (không
-- xoá: auto_engine_outcomes có thể đã giữ mã); bỏ FB60 khỏi engine.error_watch.knownCodes; xoá element mới. Chỉ chạy khi khối đang đúng bản V774
-- (đã ai sửa sau V774 thì dừng, không ghi đè). Sinh bằng scripts/build-v774-sql.cjs.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

DO $pre$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = ${BLOCK.id} AND md5(code) = '${NEW_MD5}') THEN
    RAISE EXCEPTION 'Gỡ V774: khối ${BLOCK.id} khác bản V774 (md5 ${NEW_MD5})';
  END IF;
  IF (SELECT md5(value) FROM public.auto_system_settings WHERE key = 'facebook.error_signs') IS DISTINCT FROM '${SIGNS_AFTER_MD5}' THEN
    RAISE EXCEPTION 'Gỡ V774: dòng facebook.error_signs khác bản V774';
  END IF;
END $pre$;

${[...EDITS].reverse().map(e => `UPDATE public.auto_blocks SET code = replace(code, ${dq(e.to)}, ${dq(e.from)}), updated_at = now()
 WHERE id = ${BLOCK.id};`).join('\n')}
UPDATE public.auto_engine_block_steps SET reviewed_code_md5 = '${BLOCK.oldMd5}', updated_at = now()
 WHERE id = ${STEP.id} AND block_id = ${BLOCK.id} AND reviewed_code_md5 = '${NEW_MD5}';
UPDATE public.auto_system_settings SET value = ${lit(LIVE.signs.value)}, updated_at = now()
 WHERE key = 'facebook.error_signs' AND md5(value) = '${SIGNS_AFTER_MD5}';
UPDATE public.auto_outcome_policies SET is_active = false WHERE source = ${lit(SOURCE)} AND is_active;
UPDATE public.auto_error SET is_active = false, updated_at = now() WHERE error_code = ${lit(FB60.code)};
UPDATE public.auto_system_settings
   SET value = jsonb_set(value::jsonb, '{knownCodes}', (value::jsonb->'knownCodes') - ${lit(FB60.code)})::text, updated_at = now()
 WHERE key = 'engine.error_watch' AND (value::jsonb->'knownCodes') ? ${lit(FB60.code)};
DELETE FROM public.auto_elements WHERE name = ${lit(ELEMENT.name)};

DO $post$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = ${BLOCK.id} AND md5(code) = '${BLOCK.oldMd5}')
     OR EXISTS (SELECT 1 FROM public.auto_engine_block_steps WHERE block_id = ${BLOCK.id} AND reviewed_code_md5 IS DISTINCT FROM '${BLOCK.oldMd5}')
     OR (SELECT md5(value) FROM public.auto_system_settings WHERE key = 'facebook.error_signs') IS DISTINCT FROM '${SIGNS_BEFORE_MD5}'
     OR EXISTS (SELECT 1 FROM public.auto_outcome_policies WHERE source = ${lit(SOURCE)} AND is_active)
     OR EXISTS (SELECT 1 FROM public.auto_error WHERE error_code = ${lit(FB60.code)} AND is_active)
     OR EXISTS (SELECT 1 FROM public.auto_system_settings WHERE key = 'engine.error_watch' AND (value::jsonb->'knownCodes') ? ${lit(FB60.code)})
     OR EXISTS (SELECT 1 FROM public.auto_elements WHERE name = ${lit(ELEMENT.name)}) THEN
    RAISE EXCEPTION 'Gỡ V774: dữ liệu chưa về bản V773';
  END IF;
END $post$;

COMMIT;
`

module.exports = { NAME, ROLLBACK_NAME, SOURCE, ACTION, BLOCK, STEP, LIVE, FB60, FB26, FB47, FB46, ELEMENT, LOAD_ERROR_MESSAGE, NEW_CODE, NEW_MD5,
  NEW_SIGNS, SIGNS_BEFORE_MD5, SIGNS_AFTER_JSON, SIGNS_AFTER_MD5, POLICY, CODES_POLICIES_SQL, migration, rollback }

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
  console.log(`khối ${BLOCK.id}: ${BLOCK.oldMd5} -> ${NEW_MD5}; dấu hiệu ${SIGNS_BEFORE_MD5} -> ${SIGNS_AFTER_MD5}`)
}
