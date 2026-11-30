#!/usr/bin/env node
// Sinh migration V689 + bản gỡ (chỉ dữ liệu, không thay hàm nào): app Desktop đọc block Facebook hỏng (mạng, quá giờ) thì blockRepository.getBlock
// trả null như không có block, workflow chạy tới bước đó báo "Block không tìm thấy: blockId=…" và engine ra SYS99: data bị đóng dù chưa chạy, cộng
// chuỗi lỗi. V689 thêm luật tín hiệu đưa câu đó (trước lúc gửi, có thao tác) về NET01: data về hàng đợi, khoá 5 phút, 4 lần liền mới dừng (V659).
// Bản Desktop mới đọc lại khi hỏng và báo thẳng NET01 trước khi chạy bước nào (WorkflowBlocksUnavailableError); block thật sự không có thì báo
// "Block không tồn tại", không khớp luật này.
// Không có luật cho dòng không gắn thao tác (Tìm data): NET01 chung không có ngưỡng nên block bị xoá thật sẽ chạy lại mãi.
// Chạy: node scripts/build-v689-sql.cjs   Kiểm: scripts/engine-v2-facebook/block-read-v689-smoke.cjs
'use strict'
const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')
const ROOT = path.resolve(__dirname, '..')
const md5 = s => crypto.createHash('md5').update(s).digest('hex')

const NUMBER = 689
const NAME = 'migration_v689_engine_facebook_block_read'
const ROLLBACK_NAME = 'rollback_v689_engine_facebook_block_read'
const SOURCE = 'v689'
const NET01 = 'err_network_offline'
const PATTERN = '%Block không tìm thấy: blockId=%'
/** Mọi thao tác Facebook có dòng NET01 riêng (V659: khoá 5 phút, 4 lần liền mới dừng). */
const ACTIONS = ['fb_post_group', 'fb_post_my_profile', 'fb_comment', 'fb_message_stranger', 'fb_message_friend', 'fb_add_friend', 'fb_like_post',
  'fb_post_page', 'fb_message_page_inbox_customer', 'fb_join_group', 'fb_group_invite']
const sqlText = s => `'${String(s).replace(/'/g, "''")}'`
const MESSAGE = 'Block không tìm thấy: blockId=2841 blockName="fb_resolve_url"'
/** [thao tác, pha, tín hiệu, mã phải ra]. */
const SAMPLES = [
  ...ACTIONS.map(a => [a, 'before_send', { kind: 'exception', message: MESSAGE }, NET01]),
  ['fb_post_group', 'in_flight', { kind: 'exception', message: MESSAGE }, 'err_undefined'],
  ['fb_post_group', 'before_send', { kind: 'exception', message: 'Block không tồn tại: blockId=2841 blockName="fb_resolve_url"' }, 'err_undefined'],
  ['fb_post_group', 'before_send', { kind: 'block', code: 'err_undefined', errorCode: 'err_undefined', message: MESSAGE }, 'err_undefined'],
  ['', 'before_send', { kind: 'exception', message: MESSAGE }, 'err_undefined']
]

const migration = `-- V${NUMBER} (30/11/2026): Facebook, app đọc block hỏng (mạng, quá giờ) trước lúc gửi → NET01 (data về hàng đợi, thử lại) thay cho SYS99 (đóng data).
-- Chỉ dữ liệu: ${ACTIONS.length} luật auto_outcome_signal_rules, không thay hàm nào nên PostgREST không nạp lại schema. Có hiệu lực ngay ở mọi bản app.
-- 14 ngày tới 30/11/2026: 87 kết quả "Block không tìm thấy", phần lớn data bị đóng dù chưa chạy. Data đã đăng rồi mới thiếu block thì vẫn đóng
-- (no_requeue_after_delivery của report_v1). Không có câu mới cho khách.
-- Sinh bằng: node scripts/build-v${NUMBER}-sql.cjs   Kiểm: scripts/engine-v2-facebook/block-read-v${NUMBER}-smoke.cjs   Gỡ: migrations/${ROLLBACK_NAME}.sql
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
${ACTIONS.map(a => `  ('facebook', '${a}', 'before_send', 'message_like', ${sqlText(PATTERN)}, 20, '${NET01}', 'App đọc block hỏng (mạng, quá giờ) nên coi như không có block, chưa gửi gì → NET01, data về hàng đợi (trước đây SYS99, đóng data).', '${SOURCE}', true)`).join(',\n')};

DO $post$
DECLARE
  v text;
  n integer;
BEGIN
  SELECT count(*) INTO n FROM public.auto_outcome_signal_rules WHERE source = '${SOURCE}' AND is_active;
  IF n <> ${ACTIONS.length} THEN RAISE EXCEPTION 'Số luật mới là %, cần ${ACTIONS.length}', n; END IF;
${SAMPLES.map(([action, phase, signal, expected]) => `  SELECT cs.error_code INTO v FROM public.aka_agent_engine_classify_signal('facebook', '${action}', '${phase}', ${sqlText(JSON.stringify(signal))}::jsonb) cs;
  IF v IS DISTINCT FROM '${expected}' THEN RAISE EXCEPTION 'Phân loại mẫu sai: ${action || '(không thao tác)'} ${phase} ra %, cần ${expected}', coalesce(v, 'không có'); END IF;`).join('\n')}
END $post$;
COMMIT;
`

const rollback = `-- Gỡ V${NUMBER}: bỏ ${ACTIONS.length} luật. Chỉ dữ liệu. Sinh bằng scripts/build-v${NUMBER}-sql.cjs.
BEGIN;
SET LOCAL lock_timeout = '3s';
DO $undo$
DECLARE n integer;
BEGIN
  DELETE FROM public.auto_outcome_signal_rules WHERE source = '${SOURCE}' AND pattern = ${sqlText(PATTERN)};
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n <> ${ACTIONS.length} THEN RAISE EXCEPTION 'Xoá % luật, cần ${ACTIONS.length}: không phải DB sau V${NUMBER}', n; END IF;
  IF to_regclass('supabase_migrations.schema_migrations') IS NOT NULL THEN
    DELETE FROM supabase_migrations.schema_migrations WHERE name = '${NAME}';
  END IF;
END $undo$;
COMMIT;
`

if (require.main === module) {
  fs.writeFileSync(path.join(ROOT, `migrations/${NAME}.sql`), migration)
  fs.writeFileSync(path.join(ROOT, `migrations/${ROLLBACK_NAME}.sql`), rollback)
  console.log(`${NAME}.sql md5 ${md5(migration)}; ${ROLLBACK_NAME}.sql md5 ${md5(rollback)}`)
}
module.exports = { NUMBER, NAME, ROLLBACK_NAME, SOURCE, NET01, PATTERN, ACTIONS, MESSAGE, SAMPLES, migration, rollback }
