#!/usr/bin/env node
// Sinh migration V687 + bản gỡ: không tải được tệp của chiến dịch từ kho lưu trữ (chưa gửi gì) thì thử lại thay vì tạm dừng ngay.
// Trước V687: mọi lần không tải được tệp đều ra err_media_file_missing (CFG01) vì nơi chạy gửi kèm mã, nên một nhịp đứt mạng cũng tạm dừng
// chiến dịch ngay và khách thấy câu "chọn lại ảnh". 28/11/2026 09:50–09:51 VN VPS đứt mạng tới kho một phút: 5 chiến dịch Zalo Server dừng,
// 48 giờ sau vẫn dừng; tổ chức 2172 có 42 chiến dịch dừng kiểu này từ 23/11.
// V687: lý do mạng (không nối được, quá 60 giây, đứt giữa lúc tải, kho trả 408 / 425 / 429 / 5xx) ra mã nội bộ mới err_engine_media_unreachable:
// câu, mã công khai và cách xử lý của NET01 (data về hàng đợi, khoá thao tác của tài khoản 5 phút rồi chạy tiếp, 4 lần liền mới tạm dừng).
// Thử lại 4 lần vẫn không được thì câu dừng là câu CFG01 kèm "chọn lại ảnh…" (anh chốt 30/11/2026: còn thử lại thì báo lỗi mạng, tới khi phải
// dừng chiến dịch mới báo lỗi ảnh, vì lỗi mạng thì phải tự thử lại được, đã dừng nghĩa là thử lại cũng không được nữa).
// Chỉ nhận đúng câu của nơi chạy (Desktop / App Server: campaignMediaSource.ts; Fly: CampaignMediaDownloadError của ChatApi) ở pha before_send.
// Tệp không còn trên máy (CFG20), không có nguồn, HTTP 403 / 404, quá số tệp, ảnh hỏng: giữ nguyên.
// Đặt ở DB nên mọi bản app đang chạy nhận ngay, không cần build Desktop / App Server hay deploy Fly.
// Nguồn: thân production đọc 30/11/2026 (scripts/fixtures/engine-v2-media-network/*-live-20261130.sql, md5 kiểm trước khi thay).
// Chạy: node scripts/build-v687-sql.cjs   Kiểm: CHAT_REPO=<akaAgentChatApi> LC_ALL=C node scripts/engine-v2-media-network-v687-smoke.cjs
'use strict'
const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')
const ROOT = path.resolve(__dirname, '..')
const md5 = s => crypto.createHash('md5').update(s, 'utf8').digest('hex')

const NUMBER = 687
const NAME = 'migration_v687_engine_media_network'
const ROLLBACK_NAME = 'rollback_v687_engine_media_network'
const SOURCE = 'v687'
const SIG = 'public.aka_agent_engine_classify_signal(text,text,text,jsonb)'
const OLD_MD5 = 'eeff92f6a8a2620bc486fe8ace0b7b0d'
const REPORT_SIG = 'public.aka_agent_engine_report_v1(bigint,uuid,jsonb,boolean,boolean)'
const REPORT_OLD_MD5 = '014a3d036874e3ea6cfbee02f4aa9441'
const MEDIA_CODE = 'err_media_file_missing'
const NET01 = 'err_network_offline'
const RETRY = 'err_engine_media_unreachable'
// Thuộc tính production 30/11/2026; CREATE OR REPLACE giữ chủ và quyền, câu kiểm sau vẫn so lại để chắc.
const META = { owner: 'postgres', secdef: false, volatility: 's', config: 'search_path=""', acl: '{postgres=X/postgres,service_role=X/postgres}' }
const REPORT_META = { owner: 'postgres', secdef: true, volatility: 'v', config: 'search_path=""',
  acl: '{postgres=X/postgres,service_role=X/postgres,aka_agent_chat_api=X/postgres,aka_agent_desktop=X/postgres}' }

/** Lý do mạng / kho tạm thời: không nối được, quá hạn 60 giây, đang tải thì đứt, kho trả mã tạm thời. Lý do khác (403, 404, hết chỗ đĩa…) không khớp. */
const REASON = '(fetch failed|terminated|(The|This) operation was aborted|HTTP (408|425|429|5[0-9][0-9]))'
/** Câu của Desktop / App Server (campaignMediaSource.ts), có thể nằm trong câu dài hơn của block Facebook. */
const DESKTOP_PATTERN = `Không dùng được media ".*cloud URL không tải được \\(${REASON}`
/** Câu của runtime Fly (CampaignMediaDownloadError, packages/zalo-zca-adapter). */
const FLY_PATTERN = `^Không tải được media chiến dịch .*: ${REASON}`

const live = (file, expected) => {
  const text = fs.readFileSync(path.join(ROOT, 'scripts/fixtures/engine-v2-media-network', file), 'utf8')
  if (md5(text) !== expected) throw new Error(`thân production đã lưu (${file}) không khớp md5 ${expected}`)
  return text
}
const OLD = live('classify-live-20261130.sql', OLD_MD5)
const REPORT_OLD_DEF = live('report-live-20261130.sql', REPORT_OLD_MD5)
const count = (text, part) => text.split(part).length - 1

const ANCHOR = `  IF v_direct IS NOT NULL AND EXISTS (SELECT 1 FROM public.auto_error e WHERE e.error_code = v_direct AND e.is_active AND NOT e.is_delete) THEN\n`
const INSERT = `  -- Không tải được tệp của chiến dịch từ kho vì mạng, chưa gửi gì: thử lại sau vài phút thay vì mã tệp tạm dừng chiến dịch ngay (câu dừng sau N lần
  -- liền ở report_v1 mới nói tới tệp). Xét trước mã nơi chạy gửi kèm vì nơi chạy luôn gửi kèm mã tệp.
  IF p_phase = 'before_send' AND coalesce(v_direct, '${MEDIA_CODE}') = '${MEDIA_CODE}'
     AND (v_msg ~ '${DESKTOP_PATTERN}' OR v_msg ~ '${FLY_PATTERN}')
     AND EXISTS (SELECT 1 FROM public.auto_error e WHERE e.error_code = '${RETRY}' AND e.is_active AND NOT e.is_delete) THEN
    RETURN QUERY SELECT '${RETRY}'::text, NULL::bigint, 'media_download'::text, false;
    RETURN;
  END IF;
`
if (count(OLD, ANCHOR) !== 1) throw new Error('không thấy đúng một chỗ xét mã gửi kèm')
const NEW = OLD.replace(ANCHOR, () => INSERT + ANCHOR)
const NEW_MD5 = md5(NEW)

// Câu dừng sau N lần liền: thử lại tải tệp mãi không được thì nói lỗi tệp (CFG01) kèm bước tiếp theo, không lặp câu mạng của lúc còn thử lại.
const REPORT_FROM = `        || coalesce(v_note, 'Lỗi không xác định')
        -- V558: câu bước tiếp theo của mã Facebook (anh duyệt 17/11, Q23) nối sau câu dừng; mã khác (Zalo, SYS) giữ nguyên câu cũ.
        -- V659: NET02 (proxy của tài khoản, Facebook lẫn Zalo) cũng nối câu bước tiếp theo (anh chốt 26/11).
        || coalesce('. ' || nullif(btrim((SELECT e.customer_help FROM public.auto_error e
                                          WHERE e.error_code = v_last_error_code
                                            AND (e.public_code LIKE 'FB%' OR e.error_code = 'err_proxy_failed'))), ''), '');`
const REPORT_TO = `        || coalesce(
          -- V687: thử lại tải tệp của chiến dịch mà vẫn không được thì câu dừng là lỗi tệp (CFG01) kèm bước tiếp theo; lúc còn thử lại là câu mạng.
          (SELECT e.customer_title || ' (' || e.public_code || ')' || coalesce('. ' || nullif(btrim(e.customer_help), ''), '')
             FROM public.auto_error e WHERE v_last_error_code = '${RETRY}' AND e.error_code = '${MEDIA_CODE}'),
          coalesce(v_note, 'Lỗi không xác định')
        -- V558: câu bước tiếp theo của mã Facebook (anh duyệt 17/11, Q23) nối sau câu dừng; mã khác (Zalo, SYS) giữ nguyên câu cũ.
        -- V659: NET02 (proxy của tài khoản, Facebook lẫn Zalo) cũng nối câu bước tiếp theo (anh chốt 26/11).
        || coalesce('. ' || nullif(btrim((SELECT e.customer_help FROM public.auto_error e
                                          WHERE e.error_code = v_last_error_code
                                            AND (e.public_code LIKE 'FB%' OR e.error_code = 'err_proxy_failed'))), ''), ''));`
if (count(REPORT_OLD_DEF, REPORT_FROM) !== 1) throw new Error('không thấy đúng một chỗ dựng câu dừng')
const REPORT_NEW_DEF = REPORT_OLD_DEF.replace(REPORT_FROM, () => REPORT_TO)
const REPORT_NEW_MD5 = md5(REPORT_NEW_DEF)

const guard = (label, sig, meta, expected, err) => `DO $${label}$
DECLARE
  v_oid regprocedure := to_regprocedure('${sig}');
  v_md5 text := md5(pg_get_functiondef(v_oid));
  p record;
BEGIN
  IF v_md5 IS DISTINCT FROM '${expected}' THEN
    RAISE EXCEPTION '${err} (md5 %, cần ${expected})', coalesce(v_md5, 'không có hàm');
  END IF;
  SELECT pg_get_userbyid(proowner) AS owner, prosecdef, provolatile, proconfig, proacl::text AS acl INTO p FROM pg_proc WHERE oid = v_oid;
  IF p.owner IS DISTINCT FROM '${meta.owner}' OR p.prosecdef IS DISTINCT FROM ${meta.secdef} OR p.provolatile IS DISTINCT FROM '${meta.volatility}'
     OR p.proconfig IS DISTINCT FROM ARRAY['${meta.config}']::text[] OR p.acl IS DISTINCT FROM '${meta.acl}' THEN
    RAISE EXCEPTION 'Chủ / quyền / cấu hình của hàm khác bản đã đọc 30/11/2026: %', row_to_json(p);
  END IF;
END $${label}$;`
const patchReport = (label, from, to, before, after) => `DO $${label}$
DECLARE v_def text := pg_get_functiondef('${REPORT_SIG}'::regprocedure);
BEGIN
  IF md5(v_def) IS DISTINCT FROM '${before}' THEN RAISE EXCEPTION 'aka_agent_engine_report_v1 khác bản đã đọc 30/11/2026 (md5 %)', md5(v_def); END IF;
  EXECUTE replace(v_def, ${sqlText(from)}, ${sqlText(to)});
  v_def := pg_get_functiondef('${REPORT_SIG}'::regprocedure);
  IF md5(v_def) IS DISTINCT FROM '${after}' THEN RAISE EXCEPTION 'aka_agent_engine_report_v1 sau khi thay không như bản sinh (md5 %)', md5(v_def); END IF;
END $${label}$;`
function sqlText(s) { return s === null ? 'NULL' : `'${String(s).replace(/'/g, "''")}'` }

/** Phân loại mẫu chạy ngay trong migration: [nền tảng, thao tác, pha, tín hiệu, mã phải ra]. */
const media = (reason, extra = {}) => ({ kind: 'engine', code: 'media_unavailable', errorCode: MEDIA_CODE,
  message: `Không dùng được media "a.jpg": không có local path và cloud URL không tải được (${reason})`, ...extra })
const SAMPLES = [
  ['zalo', 'zalo_message_stranger', 'before_send', media('fetch failed'), RETRY],
  ['zalo', 'zalo_message_group', 'before_send', media('The operation was aborted due to timeout'), RETRY],
  ['zalo', 'zalo_message_friend', 'before_send', { kind: 'fly_command', code: 'campaign_media_download_failed', message: 'Không tải được media chiến dịch a.png: terminated' }, RETRY],
  ['zalo', 'zalo_message_group', 'before_send', { kind: 'fly_command', code: 'campaign_media_download_failed', message: 'Không tải được media chiến dịch a.png: fetch failed' }, RETRY],
  ['facebook', 'fb_post_group', 'before_send', media('HTTP 500'), RETRY],
  ['facebook', 'fb_post_group', 'before_send', { kind: 'exception', message: media('fetch failed').message }, RETRY],
  ['zalo', 'zalo_message_stranger', 'before_send', media('HTTP 404'), MEDIA_CODE],
  ['zalo', 'zalo_message_stranger', 'in_flight', media('fetch failed'), MEDIA_CODE],
  ['zalo', 'zalo_message_stranger', 'before_send', { kind: 'engine', code: 'media_unavailable', errorCode: 'err_media_local_file_missing',
    message: 'Không dùng được media "a.jpg": local path không tồn tại và không có cloud URL fallback' }, 'err_media_local_file_missing']
]
const sampleChecks = SAMPLES.map(([platform, action, phase, signal, expected]) =>
  `  SELECT cs.error_code INTO v FROM public.aka_agent_engine_classify_signal('${platform}', '${action}', '${phase}', ${sqlText(JSON.stringify(signal))}::jsonb) cs;
  IF v IS DISTINCT FROM '${expected}' THEN RAISE EXCEPTION 'Phân loại mẫu sai: ${platform} ${action} ${phase} ra %, cần ${expected}', coalesce(v, 'không có'); END IF;`).join('\n')

/** Mọi thao tác gửi tệp: NET01 phải đang là "data về hàng đợi, khoá 5 phút, 4 lần liền mới dừng" (V500 / V659). */
const POLICY_ACTIONS = ['zalo_message_stranger', 'zalo_message_friend', 'zalo_message_group', 'fb_post_group', 'fb_post_my_profile', 'fb_comment',
  'fb_message_stranger', 'fb_message_friend', 'fb_post_page', 'fb_message_page_inbox_customer']
const BASE_ROWS = `p.error_code = '${NET01}' AND p.is_active AND NOT p.is_delete`
const COLS = `log_template, campaign_note_template, error_class, status_id, action_code, campaign_action_id, runtime_target, detail_mode, detail_status_id, sub_status_id,
  quota_effect, target_streak_effect, streak_threshold, target_effect, requeue_after_minutes, remaining_steps,
  lock_action_codes, lock_mode, lock_minutes, lock_days, lock_time, run_effect, pace_mode, pace_seconds, campaign_effect, campaign_hold_minutes,
  account_effect, login_effect`
const COPIED = COLS.split(',').map(c => 'p.' + c.trim()).join(', ')
const ID_KEYS = `'revisions' - 'policy_ids'`
const samePolicy = `  SELECT count(*) INTO n FROM public.auto_account_actions a, (VALUES ('desktop'), ('fly'), ('server')) rt(t), (VALUES ('before_send')) ph(p)
   WHERE (a.code LIKE 'zalo\\_%' OR a.code LIKE 'fb\\_%')
     AND (public.aka_agent_engine_resolve_policy('${RETRY}', NULL, a.code, NULL, rt.t, ph.p) - ${ID_KEYS})
         IS DISTINCT FROM (public.aka_agent_engine_resolve_policy('${NET01}', NULL, a.code, NULL, rt.t, ph.p) - ${ID_KEYS});`

const migration = `-- V${NUMBER} (30/11/2026): không tải được tệp của chiến dịch từ kho lưu trữ (chưa gửi gì) thì thử lại thay vì tạm dừng ngay.
-- Trước đây mọi lần không tải được tệp đều là CFG01: tạm dừng chiến dịch ngay, kể cả khi chỉ đứt mạng một nhịp (28/11 09:50 VN VPS đứt mạng
-- một phút làm dừng 5 chiến dịch Zalo Server).
--   * Lý do mạng (không nối được, quá 60 giây, đứt giữa lúc tải, HTTP 408 / 425 / 429 / 5xx): mã nội bộ mới ${RETRY} với câu, mã công khai và
--     cách xử lý của NET01 (data về hàng đợi, khoá thao tác của tài khoản 5 phút, không tính lượt, 4 lần liền mới tạm dừng).
--   * Thử lại mãi không được, phải tạm dừng: câu dừng là câu CFG01 kèm "chọn lại ảnh…" (anh chốt 30/11/2026: còn thử lại báo mạng, dừng báo ảnh).
--   * HTTP 403 / 404, tệp không còn trên máy (CFG20), không có nguồn, quá số tệp, ảnh hỏng: giữ nguyên (dừng ngay).
-- Không có câu mới cho khách. Thay thân aka_agent_engine_classify_signal (md5 ${OLD_MD5} → ${NEW_MD5}) và một chỗ trong
-- aka_agent_engine_report_v1 (md5 ${REPORT_OLD_MD5} → ${REPORT_NEW_MD5}); thêm 1 dòng auto_error, chép dòng chính sách của NET01,
-- thêm mã mới vào knownCodes của engine.error_watch (nơi NET01 và CFG01 đang có).
-- Có hiệu lực ngay ở mọi bản app. Sinh bằng: node scripts/build-v${NUMBER}-sql.cjs   Kiểm: scripts/engine-v2-media-network-v${NUMBER}-smoke.cjs
-- Gỡ: migrations/${ROLLBACK_NAME}.sql. Thay thân hàm làm PostgREST nạp lại schema: apply ngoài giờ cao điểm.
BEGIN;
SET LOCAL lock_timeout = '3s';
DO $ledger$
BEGIN
  -- Hai IF lồng: một biểu thức AND vẫn phân tích bảng sổ cả khi to_regclass trả NULL (DB không có sổ).
  IF to_regclass('supabase_migrations.schema_migrations') IS NOT NULL THEN
    IF EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE name LIKE 'migration\\_v${NUMBER}\\_%') THEN
      RAISE EXCEPTION 'V${NUMBER} đã có trong sổ migration, không chạy lại';
    END IF;
  END IF;
END $ledger$;
${guard('pre', SIG, META, OLD_MD5, 'Thân public.aka_agent_engine_classify_signal khác bản đã đọc 30/11/2026, dừng')}
${guard('prereport', REPORT_SIG, REPORT_META, REPORT_OLD_MD5, 'Thân public.aka_agent_engine_report_v1 khác bản đã đọc 30/11/2026, dừng')}
DO $policy$
DECLARE
  a text;
  p jsonb;
BEGIN
  FOREACH a IN ARRAY ARRAY[${POLICY_ACTIONS.map(x => `'${x}'`).join(', ')}] LOOP
    p := public.aka_agent_engine_resolve_policy('${NET01}', NULL, a, NULL, 'desktop', 'before_send');
    IF p->>'target_effect' IS DISTINCT FROM 'requeue' OR p->>'lock_minutes' IS DISTINCT FROM '5' OR p->>'streak_threshold' IS DISTINCT FROM '4' THEN
      RAISE EXCEPTION 'Chính sách NET01 của % khác bản đã đọc: %', a, p;
    END IF;
  END LOOP;
  IF NOT EXISTS (SELECT 1 FROM public.auto_error WHERE error_code = '${MEDIA_CODE}' AND public_code = 'CFG01' AND is_active AND NOT is_delete
                   AND customer_title IS NOT NULL AND customer_help IS NOT NULL) THEN
    RAISE EXCEPTION 'Không thấy câu của CFG01 (${MEDIA_CODE}) để dùng chung';
  END IF;
  IF EXISTS (SELECT 1 FROM public.auto_error WHERE error_code = '${RETRY}' AND NOT is_delete)
     OR EXISTS (SELECT 1 FROM public.auto_outcome_policies WHERE (error_code = '${RETRY}' OR source = '${SOURCE}') AND NOT is_delete) THEN
    RAISE EXCEPTION 'Đã có mã hoặc chính sách của V${NUMBER}, dừng';
  END IF;
END $policy$;

CREATE TEMP TABLE v${NUMBER}_lint ON COMMIT DROP AS SELECT issue, subject FROM public.aka_agent_engine_policy_lint;

INSERT INTO public.auto_error (error_type, error_code, error_name, error_desc, noti_running_process, noti_campaign,
  disable_action_codes, counts_toward_limit, counts_toward_bad_target, disable_action_mode, zalo_error_codes, zalo_action_codes,
  is_active, is_delete, public_code, error_class, customer_title, customer_help)
SELECT 'engine v2', '${RETRY}', 'Mạng gián đoạn lúc tải tệp của chiến dịch',
  'V${NUMBER} (engine v2): không tải được tệp của chiến dịch từ kho vì mạng hoặc kho lỗi tạm thời, chưa gửi gì. Câu, mã công khai, cách xử lý của NET01; thử lại 4 lần không được thì câu dừng là CFG01 (anh chốt 30/11/2026).',
  NULL, NULL, '{}', false, false, 'fixed_minutes', '{}', '{}', true, false, c.public_code, c.error_class, c.customer_title, c.customer_help
  FROM public.auto_error c WHERE c.error_code = '${NET01}'
ON CONFLICT (error_code) DO UPDATE SET is_active = true, is_delete = false, public_code = EXCLUDED.public_code, error_class = EXCLUDED.error_class,
  error_name = EXCLUDED.error_name, error_desc = EXCLUDED.error_desc, customer_title = EXCLUDED.customer_title, customer_help = EXCLUDED.customer_help
  WHERE public.auto_error.error_type = 'engine v2';

INSERT INTO public.auto_outcome_policies (error_code, description, source, ${COLS})
SELECT '${RETRY}', '[V${NUMBER}] Chép nguyên từ ${NET01} (id ' || p.id || '): mạng gián đoạn lúc tải tệp của chiến dịch (anh chốt 30/11/2026).', '${SOURCE}', ${COPIED}
  FROM public.auto_outcome_policies p WHERE ${BASE_ROWS};

-- Bộ kiểm lỗi Facebook đã coi NET01 và CFG01 là mã có kết luận (29/11/2026): mã tách ra từ hai mã đó cũng vậy, không để thành ca mới.
UPDATE public.auto_system_settings SET value = jsonb_set(value::jsonb, '{knownCodes}', (value::jsonb -> 'knownCodes') || '["${RETRY}"]'::jsonb)::text, updated_at = now()
 WHERE key = 'engine.error_watch' AND jsonb_typeof(value::jsonb -> 'knownCodes') = 'array'
   AND (value::jsonb -> 'knownCodes') ?& ARRAY['${NET01}', '${MEDIA_CODE}'] AND NOT (value::jsonb -> 'knownCodes') ? '${RETRY}';

${NEW};

${patchReport('report', REPORT_FROM, REPORT_TO, REPORT_OLD_MD5, REPORT_NEW_MD5)}

${guard('post', SIG, META, NEW_MD5, 'Thân mới không như bản sinh')}
${guard('postreport', REPORT_SIG, REPORT_META, REPORT_NEW_MD5, 'Thân report_v1 mới không như bản sinh')}
DO $sample$
DECLARE
  v text;
  n integer;
BEGIN
${sampleChecks}
${samePolicy}
  IF n > 0 THEN RAISE EXCEPTION '% cặp (thao tác, nơi chạy) có chính sách khác NET01', n; END IF;
  SELECT count(*) INTO n FROM public.aka_agent_engine_policy_lint l
   WHERE NOT EXISTS (SELECT 1 FROM v${NUMBER}_lint b WHERE b.issue IS NOT DISTINCT FROM l.issue AND b.subject IS NOT DISTINCT FROM l.subject);
  IF n > 0 THEN RAISE EXCEPTION '% dòng lint mới', n; END IF;
END $sample$;
COMMIT;
`

const rollback = `-- Gỡ V${NUMBER}: trả hai hàm về thân đọc 30/11/2026, bỏ chính sách và tắt mã ${RETRY}. Sinh bằng scripts/build-v${NUMBER}-sql.cjs.
-- Thay thân hàm làm PostgREST nạp lại schema: chạy ngoài giờ cao điểm.
BEGIN;
SET LOCAL lock_timeout = '3s';
${guard('pre', SIG, META, NEW_MD5, 'Thân public.aka_agent_engine_classify_signal không phải bản V687, dừng')}

${OLD};

${patchReport('report', REPORT_TO, REPORT_FROM, REPORT_NEW_MD5, REPORT_OLD_MD5)}
DELETE FROM public.auto_outcome_policies WHERE source = '${SOURCE}' AND error_code = '${RETRY}';
UPDATE public.auto_error SET is_active = false, is_delete = true WHERE error_type = 'engine v2' AND error_code = '${RETRY}';
UPDATE public.auto_system_settings SET value = jsonb_set(value::jsonb, '{knownCodes}', (value::jsonb -> 'knownCodes') - '${RETRY}')::text, updated_at = now()
 WHERE key = 'engine.error_watch' AND jsonb_typeof(value::jsonb -> 'knownCodes') = 'array' AND (value::jsonb -> 'knownCodes') ? '${RETRY}';

${guard('post', SIG, META, OLD_MD5, 'Thân sau khi gỡ không như bản đã đọc')}
DO $ledger$
BEGIN
  IF to_regclass('supabase_migrations.schema_migrations') IS NOT NULL THEN
    DELETE FROM supabase_migrations.schema_migrations WHERE name = '${NAME}';
  END IF;
END $ledger$;
COMMIT;
`

if (require.main === module) {
  fs.writeFileSync(path.join(ROOT, `migrations/${NAME}.sql`), migration)
  fs.writeFileSync(path.join(ROOT, `migrations/${ROLLBACK_NAME}.sql`), rollback)
  console.log(`${NAME}.sql md5 ${md5(migration)}: phân loại ${OLD_MD5} -> ${NEW_MD5}, report_v1 ${REPORT_OLD_MD5} -> ${REPORT_NEW_MD5}`)
  console.log(`${ROLLBACK_NAME}.sql`)
}
module.exports = { NUMBER, NAME, ROLLBACK_NAME, SOURCE, SIG, OLD, NEW, OLD_MD5, NEW_MD5, META, REPORT_SIG, REPORT_META, REPORT_OLD_DEF, REPORT_NEW_DEF,
  REPORT_OLD_MD5, REPORT_NEW_MD5, REPORT_FROM, REPORT_TO, MEDIA_CODE, NET01, RETRY, SAMPLES, POLICY_ACTIONS, migration, rollback }
