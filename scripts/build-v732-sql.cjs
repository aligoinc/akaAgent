#!/usr/bin/env node
// Sinh migration V732 + bản gỡ: câu "giao một phần" của engine v2 nói đúng loại tệp người nhận đã nhận (V9 của docs/ZALO_VIDEO_SEND_PLAN.md).
//
// Hôm nay aka_agent_engine_report_v1 (V647) luôn ghi "Người nhận đã nhận ảnh nhưng chưa nhận được chữ." cho mọi lần gửi tệp rồi chữ mà chữ
// hỏng, kể cả khi tệp là video / tài liệu, và "Đã gửi nội dung nhưng gửi file thất bại." khi chữ đi trước rồi tệp hỏng. Lõi mới
// (packages/campaign-engine/src/zalo/messagePhone.ts) gửi kèm `evidence.mediaKind` ('image' | 'video' | 'file'); có trường này thì DB chọn chữ
// "ảnh" / "video" / "tệp" và viết hai câu theo cùng một khuôn:
//   * tệp tới, chữ hỏng: "Người nhận đã nhận video nhưng chưa nhận được chữ."
//   * chữ tới, tệp hỏng: "Người nhận đã nhận chữ nhưng chưa nhận được video."
// Không có trường này (bản app cũ) thì giữ nguyên hai câu cũ từng chữ. Không đổi tính lượt, khoá, chuỗi, data đi đâu.
//
// Gộp thêm (V10 trên Fly): aka_agent_chat_aux_settings nhận phạm vi 'media_send' trả dòng `zalo.media_send` (công tắc gửi tệp) cho worker
// ChatApi; vai trò aka_agent_chat_api không đọc được auto_system_settings, worker đọc qua RPC này bằng khoá service. Chưa có phạm vi thì RPC
// trả 0 dòng, worker coi như mọi phần đều bật (giống thiếu dòng cài đặt).
// Nguồn: thân report_v1 sau V727 (build-v727-sql.cjs; md5 pg_get_functiondef ded04ffd… trùng production đọc 07/12/2026). Bản đầu viết là V720
// trên thân sau V698; V725 / V727 đã sửa hàm này nên dựng lại, đổi số vì V720 trùng nhánh claude/anon-rls-lockdown.
// Chạy: node scripts/build-v732-sql.cjs   Kiểm: CHAT_REPO=<thư mục có pg> LC_ALL=C node scripts/zalo-partial-media-kind-v732-smoke.cjs
'use strict'
const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')
const ROOT = path.resolve(__dirname, '..')
const md5 = s => crypto.createHash('md5').update(s, 'utf8').digest('hex')
const V687 = require('./build-v687-sql.cjs')
const V727 = require('./build-v727-sql.cjs')

const NUMBER = 732
const NAME = `migration_v${NUMBER}_zalo_partial_media_kind`
const ROLLBACK_NAME = `rollback_v${NUMBER}_zalo_partial_media_kind`
const READ = '07/12/2026'
const REPORT_SIG = V727.REPORT_SIG
const REPORT_OLD_DEF = V727.REPORT_NEW_DEF
const REPORT_OLD_MD5 = V727.REPORT_NEW_MD5
const REPORT_META = V687.REPORT_META
const sqlText = s => `'${String(s).replace(/'/g, "''")}'`
const count = (text, part) => text.split(part).length - 1

const FROM = `        v_log := CASE WHEN v_evidence->>'partialStage' = 'media_after_content' THEN 'Đã gửi nội dung nhưng gửi file thất bại. '
                      ELSE 'Người nhận đã nhận ảnh nhưng chưa nhận được chữ. ' END || v_log;`
const TO = `        -- V${NUMBER}: lõi mới gửi evidence.mediaKind thì câu nói đúng loại tệp (ảnh / video / tệp); bản app cũ giữ hai câu cũ.
        v_log := CASE
                   WHEN v_evidence->>'mediaKind' IN ('image', 'video', 'file') THEN
                     CASE WHEN v_evidence->>'partialStage' = 'media_after_content' THEN 'Người nhận đã nhận chữ nhưng chưa nhận được ' ELSE 'Người nhận đã nhận ' END
                     || CASE v_evidence->>'mediaKind' WHEN 'video' THEN 'video' WHEN 'file' THEN 'tệp' ELSE 'ảnh' END
                     || CASE WHEN v_evidence->>'partialStage' = 'media_after_content' THEN '. ' ELSE ' nhưng chưa nhận được chữ. ' END
                   WHEN v_evidence->>'partialStage' = 'media_after_content' THEN 'Đã gửi nội dung nhưng gửi file thất bại. '
                   ELSE 'Người nhận đã nhận ảnh nhưng chưa nhận được chữ. ' END || v_log;`

if (md5(REPORT_OLD_DEF) !== 'ded04ffdd76f23d1ea02ed97dda26940') throw new Error(`thân report_v1 sau V727 không khớp production đọc ${READ}`)
if (count(REPORT_OLD_DEF, FROM) !== 1) throw new Error('không thấy đúng một đoạn câu giao một phần trong report_v1')
const REPORT_NEW_DEF = REPORT_OLD_DEF.replace(FROM, () => TO)
const REPORT_NEW_MD5 = md5(REPORT_NEW_DEF)
if (count(REPORT_NEW_DEF, TO) !== 1) throw new Error('bản gỡ không thay lại được đúng một chỗ')

/** aka_agent_chat_aux_settings đúng bản production đọc 04/12/2026 và 07/12/2026 (pg_get_functiondef, md5 3d617a07…). */
const AUX_SIG = 'public.aka_agent_chat_aux_settings(text)'
const AUX_OLD_DEF = `CREATE OR REPLACE FUNCTION public.aka_agent_chat_aux_settings(p_scope text)
 RETURNS TABLE(id bigint, key text, value text, updated_at timestamp with time zone, is_active boolean, is_secret boolean)
 LANGUAGE sql
 STABLE
 SET search_path TO 'pg_catalog'
 SET statement_timeout TO '3s'
AS $function$
  SELECT s.id,s.key,s.value,s.updated_at,s.is_active,s.is_secret
  FROM public.auto_system_settings s
  WHERE s.is_active AND (
    (p_scope='engagement' AND NOT s.is_secret AND s.key IN (
      'zalo.campaign_engagement.enabled','zalo.campaign_engagement.flush_interval_seconds',
      'zalo.campaign_engagement.batch_size','zalo.campaign_engagement.tracking_window_hours'))
    OR (p_scope='notification' AND s.key='app.notification')
  )
  LIMIT CASE WHEN p_scope='engagement' THEN 4 ELSE 1 END;
$function$
`
const AUX_OLD_MD5 = '3d617a075b57042966d0b532e4e7137a'
const AUX_META = { owner: 'postgres', secdef: false, volatility: 's', config: ['search_path=pg_catalog', 'statement_timeout=3s'],
  acl: '{postgres=X/postgres,service_role=X/postgres}' }
const AUX_FROM = `    OR (p_scope='notification' AND s.key='app.notification')
`
const AUX_TO = `    OR (p_scope='notification' AND s.key='app.notification')
    OR (p_scope='media_send' AND NOT s.is_secret AND s.key='zalo.media_send')
`
if (md5(AUX_OLD_DEF) !== AUX_OLD_MD5) throw new Error(`thân aka_agent_chat_aux_settings không khớp production đọc ${READ}`)
if (count(AUX_OLD_DEF, AUX_FROM) !== 1) throw new Error('không thấy đúng một đoạn phạm vi notification trong aka_agent_chat_aux_settings')
const AUX_NEW_DEF = AUX_OLD_DEF.replace(AUX_FROM, () => AUX_TO)
const AUX_NEW_MD5 = md5(AUX_NEW_DEF)

/** Câu mẫu kiểm ngay trong migration: [partialStage, mediaKind, tiền tố phải ra]. */
const SAMPLES = [
  ['content_after_media', 'video', 'Người nhận đã nhận video nhưng chưa nhận được chữ. '],
  ['content_after_media', 'file', 'Người nhận đã nhận tệp nhưng chưa nhận được chữ. '],
  ['content_after_media', 'image', 'Người nhận đã nhận ảnh nhưng chưa nhận được chữ. '],
  ['media_after_content', 'video', 'Người nhận đã nhận chữ nhưng chưa nhận được video. '],
  ['media_after_content', 'image', 'Người nhận đã nhận chữ nhưng chưa nhận được ảnh. '],
  ['content_after_media', null, 'Người nhận đã nhận ảnh nhưng chưa nhận được chữ. '],
  ['media_after_content', null, 'Đã gửi nội dung nhưng gửi file thất bại. '],
  ['content_after_media', 'mixed', 'Người nhận đã nhận ảnh nhưng chưa nhận được chữ. ']
]

const guard = (label, expected, err) => `DO $${label}$
DECLARE
  v_oid regprocedure := to_regprocedure('${REPORT_SIG}');
  v_md5 text := md5(pg_get_functiondef(v_oid));
  p record;
BEGIN
  IF v_md5 IS DISTINCT FROM '${expected}' THEN
    RAISE EXCEPTION '${err} (md5 %, cần ${expected})', coalesce(v_md5, 'không có hàm');
  END IF;
  SELECT pg_get_userbyid(proowner) AS owner, prosecdef, provolatile, proconfig, proacl::text AS acl INTO p FROM pg_proc WHERE oid = v_oid;
  IF p.owner IS DISTINCT FROM '${REPORT_META.owner}' OR p.prosecdef IS DISTINCT FROM ${REPORT_META.secdef} OR p.provolatile IS DISTINCT FROM '${REPORT_META.volatility}'
     OR p.proconfig IS DISTINCT FROM ARRAY['${REPORT_META.config.replace(/'/g, "''")}']::text[] OR p.acl IS DISTINCT FROM '${REPORT_META.acl}' THEN
    RAISE EXCEPTION 'Chủ / quyền / cấu hình của ${REPORT_SIG} khác bản đã đọc ${READ}: %', row_to_json(p);
  END IF;
END $${label}$;`
const patch = (label, from, to, before, after) => `DO $${label}$
DECLARE v_def text := pg_get_functiondef('${REPORT_SIG}'::regprocedure);
BEGIN
  IF md5(v_def) IS DISTINCT FROM '${before}' THEN RAISE EXCEPTION 'aka_agent_engine_report_v1 khác bản đã đọc ${READ} (md5 %)', md5(v_def); END IF;
  v_def := replace(v_def, ${sqlText(from)},
    ${sqlText(to)});
  EXECUTE v_def;
  v_def := pg_get_functiondef('${REPORT_SIG}'::regprocedure);
  IF md5(v_def) IS DISTINCT FROM '${after}' THEN RAISE EXCEPTION 'aka_agent_engine_report_v1 sau khi thay không như bản sinh (md5 %)', md5(v_def); END IF;
END $${label}$;`
const auxGuard = (label, expected, err) => `DO $${label}$
DECLARE
  v_oid regprocedure := to_regprocedure('${AUX_SIG}');
  v_md5 text := md5(pg_get_functiondef(v_oid));
  p record;
BEGIN
  IF v_md5 IS DISTINCT FROM '${expected}' THEN
    RAISE EXCEPTION '${err} (md5 %, cần ${expected})', coalesce(v_md5, 'không có hàm');
  END IF;
  SELECT pg_get_userbyid(proowner) AS owner, prosecdef, provolatile, proconfig, proacl::text AS acl INTO p FROM pg_proc WHERE oid = v_oid;
  IF p.owner IS DISTINCT FROM '${AUX_META.owner}' OR p.prosecdef IS DISTINCT FROM ${AUX_META.secdef} OR p.provolatile IS DISTINCT FROM '${AUX_META.volatility}'
     OR p.proconfig IS DISTINCT FROM ARRAY[${AUX_META.config.map(sqlText).join(', ')}]::text[] OR p.acl IS DISTINCT FROM '${AUX_META.acl}' THEN
    RAISE EXCEPTION 'Chủ / quyền / cấu hình của ${AUX_SIG} khác bản đã đọc ${READ}: %', row_to_json(p);
  END IF;
END $${label}$;`
const auxPatch = (label, from, to, before, after) => `DO $${label}$
DECLARE v_def text := pg_get_functiondef('${AUX_SIG}'::regprocedure);
BEGIN
  IF md5(v_def) IS DISTINCT FROM '${before}' THEN RAISE EXCEPTION 'aka_agent_chat_aux_settings khác bản đã đọc ${READ} (md5 %)', md5(v_def); END IF;
  v_def := replace(v_def, ${sqlText(from)},
    ${sqlText(to)});
  EXECUTE v_def;
  v_def := pg_get_functiondef('${AUX_SIG}'::regprocedure);
  IF md5(v_def) IS DISTINCT FROM '${after}' THEN RAISE EXCEPTION 'aka_agent_chat_aux_settings sau khi thay không như bản sinh (md5 %)', md5(v_def); END IF;
END $${label}$;`
const ledgerGuard = `DO $ledger$
BEGIN
  -- Hai IF lồng: một biểu thức AND vẫn phân tích bảng sổ cả khi to_regclass trả NULL (DB không có sổ).
  IF to_regclass('supabase_migrations.schema_migrations') IS NOT NULL THEN
    IF EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE name LIKE 'migration\\_v${NUMBER}\\_%') THEN
      RAISE EXCEPTION 'V${NUMBER} đã có trong sổ migration, không chạy lại';
    END IF;
  END IF;
END $ledger$;`
/** Biểu thức câu mới, chép từ TO, chạy với từng mẫu để kiểm từng chữ (không cần gọi report_v1). */
const EXPR = TO.slice(TO.indexOf('CASE'), TO.lastIndexOf(' END || v_log;') + 4)
const sampleChecks = SAMPLES.map(([stage, kind, expected]) => `  v_evidence := jsonb_build_object('partialStage', ${sqlText(stage)}${kind ? `, 'mediaKind', ${sqlText(kind)}` : ''});
  v := ${EXPR};
  IF v IS DISTINCT FROM ${sqlText(expected)} THEN RAISE EXCEPTION 'Câu mẫu ${stage} / ${kind ?? 'không có loại'} ra "%"', v; END IF;`).join('\n')

const migration = `-- V${NUMBER} (${READ}): câu "giao một phần" của engine v2 nói đúng loại tệp đã tới (V9 của docs/ZALO_VIDEO_SEND_PLAN.md).
--   * Lõi mới gửi evidence.mediaKind: "Người nhận đã nhận video nhưng chưa nhận được chữ." / "Người nhận đã nhận chữ nhưng chưa nhận được video."
--     (ảnh / video / tệp); bản app cũ không gửi trường này nên giữ nguyên hai câu cũ.
--   * Không đổi tính lượt, khoá, chuỗi, data đi đâu.
--   * Gộp thêm: aka_agent_chat_aux_settings nhận phạm vi 'media_send' (dòng zalo.media_send, công tắc gửi tệp V10) cho worker ChatApi trên Fly.
-- Thay một đoạn trong aka_agent_engine_report_v1 (md5 pg_get_functiondef ${REPORT_OLD_MD5} → ${REPORT_NEW_MD5})
-- và một đoạn trong aka_agent_chat_aux_settings (${AUX_OLD_MD5} → ${AUX_NEW_MD5}).
-- Sinh bằng: node scripts/build-v${NUMBER}-sql.cjs   Kiểm: scripts/zalo-partial-media-kind-v${NUMBER}-smoke.cjs   Gỡ: migrations/${ROLLBACK_NAME}.sql
-- Thay thân hàm làm PostgREST nạp lại schema: apply ngoài giờ làm việc, gộp với migration khác nếu có (anh chốt 03/12/2026).
BEGIN;
SET LOCAL lock_timeout = '3s';
${ledgerGuard}
${guard('pre', REPORT_OLD_MD5, `Thân ${REPORT_SIG} khác bản đã đọc ${READ}, dừng`)}
DO $samples$
DECLARE v_evidence jsonb; v text;
BEGIN
${sampleChecks}
END $samples$;
${patch('report', FROM, TO, REPORT_OLD_MD5, REPORT_NEW_MD5)}
${guard('post', REPORT_NEW_MD5, 'Thân report_v1 mới không như bản sinh')}
${auxGuard('auxpre', AUX_OLD_MD5, `Thân ${AUX_SIG} khác bản đã đọc ${READ}, dừng`)}
${auxPatch('aux', AUX_FROM, AUX_TO, AUX_OLD_MD5, AUX_NEW_MD5)}
${auxGuard('auxpost', AUX_NEW_MD5, 'Thân aka_agent_chat_aux_settings mới không như bản sinh')}
COMMIT;
`
const rollback = `-- Gỡ V${NUMBER}: trả đoạn câu giao một phần của aka_agent_engine_report_v1 về bản sau V727 (md5 ${REPORT_NEW_MD5} → ${REPORT_OLD_MD5})
-- và bỏ phạm vi 'media_send' của aka_agent_chat_aux_settings (${AUX_NEW_MD5} → ${AUX_OLD_MD5}; worker Fly coi công tắc như bật).
-- Sinh bằng: node scripts/build-v${NUMBER}-sql.cjs. Không xoá dòng sổ migration.
BEGIN;
SET LOCAL lock_timeout = '3s';
${guard('pre', REPORT_NEW_MD5, `Thân ${REPORT_SIG} không phải bản V${NUMBER}, dừng`)}
${patch('report', TO, FROM, REPORT_NEW_MD5, REPORT_OLD_MD5)}
${guard('post', REPORT_OLD_MD5, 'Thân report_v1 sau khi gỡ không như bản V727')}
${auxGuard('auxpre', AUX_NEW_MD5, `Thân ${AUX_SIG} không phải bản V${NUMBER}, dừng`)}
${auxPatch('aux', AUX_TO, AUX_FROM, AUX_NEW_MD5, AUX_OLD_MD5)}
${auxGuard('auxpost', AUX_OLD_MD5, 'Thân aka_agent_chat_aux_settings sau khi gỡ không như bản đã đọc')}
COMMIT;
`

if (require.main === module) {
  fs.writeFileSync(path.join(ROOT, 'migrations', `${NAME}.sql`), migration)
  fs.writeFileSync(path.join(ROOT, 'migrations', `${ROLLBACK_NAME}.sql`), rollback)
  console.log(`${NAME}.sql md5 ${md5(migration)}: report_v1 ${REPORT_OLD_MD5} -> ${REPORT_NEW_MD5}, aux_settings ${AUX_OLD_MD5} -> ${AUX_NEW_MD5}`)
}

module.exports = { NUMBER, NAME, ROLLBACK_NAME, REPORT_SIG, REPORT_OLD_DEF, REPORT_NEW_DEF, REPORT_OLD_MD5, REPORT_NEW_MD5, FROM, TO, SAMPLES,
  AUX_SIG, AUX_OLD_DEF, AUX_NEW_DEF, AUX_OLD_MD5, AUX_NEW_MD5, AUX_META, migration, rollback }
