#!/usr/bin/env node
// Sinh migration V690 + bản gỡ (chỉ dữ liệu, không thay hàm nào): lấy câu nội dung xoay vòng của data Facebook (aka_agent_engine_take_content_index_v1)
// hỏng vì mạng thì data bị đóng SYS99 dù chưa gửi (35 kết quả / 18–30/11/2026: 13 đăng nhóm, 22 nhắn khách inbox Page).
//  1. Luật tín hiệu: câu đó, trước lúc gửi → NET01 (data về hàng đợi, khoá 5 phút, 4 lần liền mới dừng; như V689).
//  2. Block "[engine] fb_send_page_inbox_message" (2885): mốc gửi ghi dấu trước cả block nên lỗi ở bước lấy câu bị coi là "không rõ đã gửi". Block lấy câu
//     trước khi gõ chữ nào, nên bắt riêng lỗi này và trả kết quả NET01 "chưa gửi". Lỗi khác ném ra như cũ. Bộ cũ (block 2679) không đổi.
// Bản Desktop mới còn tự lấy lại sau 1 và 3 giây trước khi báo lỗi.
// Code cũ của block = bản V591 (md5 trùng production 30/11/2026). Code block không ghi số migration.
// Chạy: node scripts/build-v690-sql.cjs   Kiểm: scripts/engine-v2-facebook/content-index-v690-smoke.cjs
'use strict'
const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')
const V591 = require('./build-v591-sql.cjs')
const { ACTIONS, NET01 } = require('./build-v689-sql.cjs')
const ROOT = path.resolve(__dirname, '..')
const md5 = s => crypto.createHash('md5').update(s, 'utf8').digest('hex')

const NUMBER = 690
const NAME = 'migration_v690_engine_facebook_content_index'
const ROLLBACK_NAME = 'rollback_v690_engine_facebook_content_index'
const SOURCE = 'v690'
const PATTERN = '%aka_agent_engine_take_content_index_v_: %fetch failed%'
const MESSAGE = 'aka_agent_engine_take_content_index_v1: TypeError: fetch failed'
const INBOX = 'fb_message_page_inbox_customer'
const BLOCK = { id: V591.BLOCK.id, name: V591.BLOCK.name, sourceId: V591.BLOCK.sourceId, sourceMd5: V591.BLOCK.oldMd5, oldMd5: 'd7657b8e27bd1ea4fa2671a99c08101d' }
const STEP = V591.STEP
const OLD_CODE = V591.NEW_CODE
if (md5(OLD_CODE) !== BLOCK.oldMd5) throw new Error(`Code V591 (${md5(OLD_CODE)}) khác block ${BLOCK.id} production (${BLOCK.oldMd5})`)

const FROM = `    const prepared = await helpers.prepareCampaignContent({ rewriteCode: __aiRewriteUsingCode, recipientName: customerName })
`
const TO = `    let prepared
    try {
      prepared = await helpers.prepareCampaignContent({ rewriteCode: __aiRewriteUsingCode, recipientName: customerName })
    } catch (error) {
      // Không lấy được câu nội dung từ máy chủ vì mạng: chưa gõ, chưa gửi gì nên báo lỗi mạng kèm "chưa gửi" để data về hàng đợi.
      const failure = String(error && error.message ? error.message : error)
      if ((signal && signal.aborted) || !/aka_agent_engine_take_content_index_v\\d+: .*fetch failed/.test(failure)) throw error
      const failureMessage = 'Lỗi nhắn tin khách inbox page đến ' + customerName + ': ' + failure
      return {
        error: failureMessage, customerName, customerPsid,
        actionResult: {
          actionCode: '${INBOX}', statusCode: 'campaign_detail_error', errorCode: '${NET01}',
          inputDataId: vars.inputDataId ?? null, operationState: 'not_committed', message: failureMessage,
          data: { source: 'fb_send_page_inbox_message', reason: 'content_index_unavailable' }
        }
      }
    }
`
if (OLD_CODE.split(FROM).length !== 2 || OLD_CODE.includes(TO)) throw new Error('Block 2885: đoạn cần sửa không xuất hiện đúng một lần')
const NEW_CODE = OLD_CODE.replace(FROM, () => TO)
const NEW_MD5 = md5(NEW_CODE)
if (NEW_CODE.split(TO).length !== 2 || NEW_CODE.replace(TO, () => FROM) !== OLD_CODE) throw new Error('Block 2885: sửa không đảo ngược được')
// Lấy câu nội dung phải đứng trước lần gõ / bấm gửi đầu tiên trong khung chat.
for (const later of ["dom('setMessageText'", "dom('clickSend'", 'dropFile']) {
  if (OLD_CODE.lastIndexOf(FROM.trim()) > OLD_CODE.indexOf(`await ${later}`) && OLD_CODE.includes(`await ${later}`)) throw new Error(`Block 2885: ${later} đứng trước bước lấy câu`)
}
new (Object.getPrototypeOf(async function () {}).constructor)('page', 'helpers', 'vars', 'input', 'signal', NEW_CODE)
for (const text of [FROM, TO]) if (text.includes('$v690$')) throw new Error('Đoạn code chứa thẻ dollar-quote')

const sqlText = s => `'${String(s).replace(/'/g, "''")}'`
/** [thao tác, pha, tín hiệu, mã phải ra]. */
const SAMPLES = [
  ...ACTIONS.map(a => [a, 'before_send', { kind: 'exception', message: MESSAGE }, NET01]),
  ['fb_post_group', 'in_flight', { kind: 'exception', message: MESSAGE }, 'err_undefined'],
  ['fb_post_group', 'before_send', { kind: 'exception', message: 'Không lấy được nội dung xoay vòng: ownership_lost' }, 'err_undefined'],
  ['', 'before_send', { kind: 'exception', message: MESSAGE }, 'err_undefined']
]
const blockGuard = (wantMd5, what) => `  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks b JOIN public.auto_engine_block_copies c ON c.engine_block_id = b.id
                  WHERE b.id = ${BLOCK.id} AND b.name = ${sqlText(BLOCK.name)} AND c.source_block_id = ${BLOCK.sourceId} AND md5(b.code) = '${wantMd5}') THEN
    RAISE EXCEPTION '${what}: block ${BLOCK.id} không đúng bản cần (md5 ${wantMd5})';
  END IF;
  IF (SELECT count(*) FROM public.auto_engine_block_steps WHERE block_id = ${BLOCK.id}) <> 1 OR NOT EXISTS (SELECT 1 FROM public.auto_engine_block_steps
       WHERE id = ${STEP.id} AND block_id = ${BLOCK.id} AND commit_level = ${STEP.commitLevel} AND reviewed_code_md5 = '${wantMd5}') THEN
    RAISE EXCEPTION '${what}: dòng danh mục bước của block ${BLOCK.id} khác bản đã đọc';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = ${BLOCK.sourceId} AND md5(code) = '${BLOCK.sourceMd5}') THEN
    RAISE EXCEPTION '${what}: block bộ cũ ${BLOCK.sourceId} khác bản đã đọc';
  END IF;`
const swap = (from, to, fromMd5, toMd5) => `UPDATE public.auto_blocks SET code = replace(code, $v690$${from}$v690$, $v690$${to}$v690$), updated_at = now()
 WHERE id = ${BLOCK.id} AND md5(code) = '${fromMd5}';
UPDATE public.auto_engine_block_steps SET reviewed_code_md5 = '${toMd5}', updated_at = now()
 WHERE id = ${STEP.id} AND block_id = ${BLOCK.id} AND reviewed_code_md5 = '${fromMd5}';`

const migration = `-- V${NUMBER} (30/11/2026): Facebook, lấy câu nội dung xoay vòng hỏng vì mạng (chưa gửi gì) → NET01 (data về hàng đợi, thử lại) thay cho SYS99 (đóng data).
-- Chỉ dữ liệu: ${ACTIONS.length} luật auto_outcome_signal_rules, code block ${BLOCK.id} "${BLOCK.name}" và md5 đã duyệt của bước ${STEP.id}; không thay hàm nào nên
-- PostgREST không nạp lại schema. Có hiệu lực ngay ở mọi bản app. Không có câu mới cho khách.
-- Sinh bằng: node scripts/build-v${NUMBER}-sql.cjs   Kiểm: scripts/engine-v2-facebook/content-index-v${NUMBER}-smoke.cjs   Gỡ: migrations/${ROLLBACK_NAME}.sql
BEGIN;
SET LOCAL lock_timeout = '3s';
DO $pre$
DECLARE
  a text;
  p jsonb;
  v text;
BEGIN
  -- Hai IF lồng: một biểu thức AND vẫn phân tích bảng sổ cả khi to_regclass trả NULL (DB không có sổ).
  IF to_regclass('supabase_migrations.schema_migrations') IS NOT NULL THEN
    IF EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE name LIKE 'migration\\_v${NUMBER}\\_%') THEN
      RAISE EXCEPTION 'V${NUMBER} đã có trong sổ migration, không chạy lại';
    END IF;
  END IF;
  IF EXISTS (SELECT 1 FROM public.auto_outcome_signal_rules WHERE source = '${SOURCE}' OR pattern = ${sqlText(PATTERN)}) THEN
    RAISE EXCEPTION 'Đã có luật của V${NUMBER}, dừng';
  END IF;
${blockGuard(BLOCK.oldMd5, `V${NUMBER}`)}
  FOREACH a IN ARRAY ARRAY[${ACTIONS.map(sqlText).join(', ')}] LOOP
    p := public.aka_agent_engine_resolve_policy('${NET01}', NULL, a, NULL, 'desktop', 'before_send');
    IF p->>'target_effect' IS DISTINCT FROM 'requeue' OR p->>'lock_minutes' IS DISTINCT FROM '5' OR p->>'streak_threshold' IS DISTINCT FROM '4'
       OR p->>'campaign_effect' IS DISTINCT FROM 'pause' THEN
      RAISE EXCEPTION 'Chính sách NET01 của % khác bản đã đọc: %', a, p;
    END IF;
    SELECT cs.error_code INTO v FROM public.aka_agent_engine_classify_signal('facebook', a, 'before_send',
      jsonb_build_object('kind', 'exception', 'message', ${sqlText(MESSAGE)})) cs;
    IF v IS DISTINCT FROM 'err_undefined' THEN RAISE EXCEPTION 'Trước V${NUMBER} câu này phải ra err_undefined ở %, đang ra %', a, coalesce(v, 'không có'); END IF;
  END LOOP;
END $pre$;

INSERT INTO public.auto_outcome_signal_rules (platform, action_code, phase, signal_kind, pattern, priority, error_code, note, source, is_active) VALUES
${ACTIONS.map(a => `  ('facebook', '${a}', 'before_send', 'message_like', ${sqlText(PATTERN)}, 20, '${NET01}', 'Lấy câu nội dung hỏng vì mạng, chưa gửi gì → NET01, data về hàng đợi (trước đây SYS99, đóng data).', '${SOURCE}', true)`).join(',\n')};
${swap(FROM, TO, BLOCK.oldMd5, NEW_MD5)}

DO $post$
DECLARE
  v text;
  n integer;
BEGIN
  SELECT count(*) INTO n FROM public.auto_outcome_signal_rules WHERE source = '${SOURCE}' AND is_active;
  IF n <> ${ACTIONS.length} THEN RAISE EXCEPTION 'Số luật mới là %, cần ${ACTIONS.length}', n; END IF;
${blockGuard(NEW_MD5, `V${NUMBER} sau khi sửa`)}
${SAMPLES.map(([action, phase, signal, expected]) => `  SELECT cs.error_code INTO v FROM public.aka_agent_engine_classify_signal('facebook', '${action}', '${phase}', ${sqlText(JSON.stringify(signal))}::jsonb) cs;
  IF v IS DISTINCT FROM '${expected}' THEN RAISE EXCEPTION 'Phân loại mẫu sai: ${action || '(không thao tác)'} ${phase} ra %, cần ${expected}', coalesce(v, 'không có'); END IF;`).join('\n')}
END $post$;
COMMIT;
`

const rollback = `-- Gỡ V${NUMBER}: bỏ ${ACTIONS.length} luật, trả code block ${BLOCK.id} và md5 bước ${STEP.id} về bản trước. Chỉ dữ liệu. Sinh bằng scripts/build-v${NUMBER}-sql.cjs.
BEGIN;
SET LOCAL lock_timeout = '3s';
DO $undo$
DECLARE n integer;
BEGIN
${blockGuard(NEW_MD5, `Gỡ V${NUMBER}`)}
  DELETE FROM public.auto_outcome_signal_rules WHERE source = '${SOURCE}' AND pattern = ${sqlText(PATTERN)};
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n <> ${ACTIONS.length} THEN RAISE EXCEPTION 'Xoá % luật, cần ${ACTIONS.length}: không phải DB sau V${NUMBER}', n; END IF;
END $undo$;
${swap(TO, FROM, NEW_MD5, BLOCK.oldMd5)}
DO $done$
BEGIN
${blockGuard(BLOCK.oldMd5, `Gỡ V${NUMBER} xong`)}
  IF to_regclass('supabase_migrations.schema_migrations') IS NOT NULL THEN
    DELETE FROM supabase_migrations.schema_migrations WHERE name = '${NAME}';
  END IF;
END $done$;
COMMIT;
`

if (require.main === module) {
  fs.writeFileSync(path.join(ROOT, `migrations/${NAME}.sql`), migration)
  fs.writeFileSync(path.join(ROOT, `migrations/${ROLLBACK_NAME}.sql`), rollback)
  console.log(`${NAME}.sql md5 ${md5(migration)}; ${ROLLBACK_NAME}.sql md5 ${md5(rollback)}; block ${BLOCK.id} ${BLOCK.oldMd5} → ${NEW_MD5}`)
}
module.exports = { NUMBER, NAME, ROLLBACK_NAME, SOURCE, NET01, PATTERN, MESSAGE, INBOX, ACTIONS, BLOCK, STEP, FROM, TO, OLD_CODE, NEW_CODE, NEW_MD5, SAMPLES, migration, rollback }
