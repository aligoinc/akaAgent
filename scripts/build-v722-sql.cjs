#!/usr/bin/env node
// V722: hai hàm nhận lượt chặn chiến dịch Hằng ngày bỏ tích "hôm sau tiếp tục" chạy trước giờ X của ngày mới (anh: "ok edit luôn đi",
// 04/12/2026, sau khi giả lập qua nửa đêm dựng lại được lỗ hở; phương án: docs/CAMPAIGN_NEXT_DAY_START_TIME.md).
//
// Trước: bỏ tích thì hai hàm nhận lượt cho chiến dịch có lịch của hôm qua chạy ngay (luật cũ: bỏ tích là "chạy tiếp luôn"). Bước cập nhật
// lịch đầu ngày (Desktop / App Server / Fly) nay dời lịch sang X, nhưng chỉ xét chiến dịch đang "chờ xử lý" lúc 00:00: chiến dịch tạm dừng /
// hoàn thành lúc đó rồi được mở lại (khách bấm Tiếp tục, có data mới…) vẫn mang lịch hôm qua và chạy ngay, kể cả 2–3 giờ sáng.
// Sau: lịch còn của hôm qua mà chưa tới giờ của ngày mới (X ở extra_settings.nextDayStartTime, mặc định 08:00; X không chạy được thì giờ
// hẹn gốc, như bước cập nhật lịch đầu ngày) thì hàm nhận lượt dời lịch sang giờ đó hôm nay và trả lời "chưa tới giờ":
//   - bộ cũ aka_agent_claim_campaign_runtime_v2: 'claim_rejected' (lý do đã có; mọi bản app bỏ qua lặng lẽ). KHÔNG dùng
//     'daily_maintenance_required': Desktop / App Server chạy lại bảo trì rồi hỏi lại trong vòng while (true) không nghỉ, mà bảo trì của
//     bản app cũ không dời lịch chiến dịch bỏ tích nên sẽ lặp mãi;
//   - engine aka_agent_engine_claim_target_v1: 'not_due' kèm lịch mới (như lịch chưa tới giờ hôm nay).
// Lịch đã dời nên lượt quét sau (Desktop getPendingCampaigns, Fly tìm chiến dịch tới giờ) không lấy chiến dịch nữa tới X. Có hiệu lực với
// mọi bản app ngay khi apply (cả bản cũ chưa có bước dời lịch sang X lúc 00:00).
//
// Luật giờ X viết lại bằng SQL ở private.aka_agent_next_day_start_time, phải trùng src/shared/campaignNextDayStart.ts
// (resolveNextDayStartTime) và giờ hẹn gốc của resolveNextSchedule (campaignRepository.ts): bài giả lập
// scripts/campaign-next-day-start-overnight-sim.cjs so hai bản trên nhiều đầu vào.
//
// Nguồn: thân hai hàm production đọc chỉ đọc 04/12/2026 (scripts/fixtures/campaign-next-day-start/claim-live-20261204.json). Thân hàm mới
// không ghi số migration trong chú thích (đổi số thì md5 không đổi). V717 p3 (nhánh engine-claim-cost, chỉ ALTER FUNCTION … COST 100,
// không đổi thân) đòi md5 cũ của engine claim: apply V717 trước V722; V722 apply sau V717 p2 thì không cần p3 (thay thân tự làm mới kế hoạch).
// Chạy: node scripts/build-v722-sql.cjs (ghi migration + bản gỡ). Không sửa tay hai file đó.
'use strict'
const crypto = require('node:crypto')
const fs = require('node:fs')
const path = require('node:path')

const ROOT = path.resolve(__dirname, '..')
const md5 = text => crypto.createHash('md5').update(text, 'utf8').digest('hex')

const VERSION = 'v722'
const NAME = `migration_${VERSION}_campaign_next_day_start_claim`
const ROLLBACK_NAME = `rollback_${VERSION}_campaign_next_day_start_claim`
const FIXTURE = 'scripts/fixtures/campaign-next-day-start/claim-live-20261204.json'
const SIG = {
  legacy: 'public.aka_agent_claim_campaign_runtime_v2(bigint,bigint,bigint,text,uuid)',
  engine: 'public.aka_agent_engine_claim_target_v1(jsonb)',
  time: 'private.aka_agent_next_day_start_time(text,boolean,text,time without time zone,jsonb,timestamp with time zone,timestamp with time zone)',
  defer: 'private.aka_agent_next_day_start_defer(bigint,timestamp with time zone)'
}
const LIVE_MD5 = { legacy: '9dae5143fd5e8833e3c555e87bb14ea7', engine: '8d45e070990c03a5a98884f5660a19e6' }
const ACL = '{postgres=X/postgres,service_role=X/postgres,aka_agent_chat_api=X/postgres,aka_agent_desktop=X/postgres}'
const CONFIG = { legacy: '{"search_path=pg_catalog, public"}', engine: '{"search_path=\\"\\""}' }

function patch(text, from, to, label) {
  const n = text.split(from).length - 1
  if (n !== 1) throw new Error(`${label}: cần đúng 1 chỗ, thấy ${n}`)
  return text.replace(from, () => to)
}

const fixture = JSON.parse(fs.readFileSync(path.join(ROOT, FIXTURE), 'utf8'))
const liveOf = sig => {
  const row = fixture.functions.find(f => `public.${f.signature}` === sig)
  if (!row) throw new Error(`${FIXTURE}: thiếu ${sig}`)
  return row
}
const LIVE = { legacy: liveOf(SIG.legacy), engine: liveOf(SIG.engine) }
for (const key of ['legacy', 'engine']) {
  if (md5(LIVE[key].definition) !== LIVE_MD5[key]) throw new Error(`${FIXTURE}: ${key} không còn khớp md5 production ${LIVE_MD5[key]}`)
  if (LIVE[key].acl !== ACL || LIVE[key].config !== CONFIG[key] || LIVE[key].owner !== 'postgres') throw new Error(`${FIXTURE}: thuộc tính ${key} lạ`)
}

// ------------------------------------------------------------------------------------------------ hai hàm phụ
// Khoảng trắng hai đầu như String.prototype.trim của JS (bộ đọc giờ ở campaignNextDayStart.ts).
const JS_TRIM_CHARS = [0x09, 0x0a, 0x0b, 0x0c, 0x0d, 0x20, 0xa0, 0x1680, 0x2000, 0x2001, 0x2002, 0x2003, 0x2004, 0x2005, 0x2006, 0x2007, 0x2008,
  0x2009, 0x200a, 0x2028, 0x2029, 0x202f, 0x205f, 0x3000, 0xfeff].map(code => `chr(${code})`).join(' || ')

const TIME_FN = `CREATE FUNCTION private.aka_agent_next_day_start_time(p_schedule_type text, p_continue_next_day boolean, p_action_id text,
  p_daily_stop_time time, p_extra_settings jsonb, p_original_schedule timestamptz, p_schedule timestamptz)
 RETURNS time
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO ''
AS $function$
-- Giờ trong ngày (giờ VN) mà chiến dịch Hằng ngày bỏ tích "hôm sau tiếp tục" chạy tiếp ở ngày mới; NULL = chiến dịch không theo luật này.
-- Viết lại src/shared/campaignNextDayStart.ts (campaignUsesNextDayStart, nextDayStartTimeFromSettings, nextDayStartError): X lưu ở
-- nextDayStartTime ("HH:mm", thiếu / sai thì 08:00); X từ 23:59 hoặc không trước giờ dừng thì giờ hẹn gốc (giờ của original_schedule,
-- thiếu thì của schedule) như resolveNextSchedule ở bước cập nhật lịch đầu ngày.
DECLARE
  v_raw jsonb := p_extra_settings -> 'nextDayStartTime';
  v_text text;
  v_parts text[];
  v_minute integer := 8 * 60;
  v_stop_seconds integer;
  v_source timestamptz;
BEGIN
  IF coalesce(nullif(p_schedule_type, ''), 'daily') <> 'daily' OR p_continue_next_day IS TRUE
     OR coalesce(p_action_id, '') IN ('facebook_newsfeed_interaction', 'zalo_message_birthday', 'zalo_message_group_realtime', 'sms_send', 'voice_call')
  THEN
    RETURN NULL;
  END IF;
  IF jsonb_typeof(v_raw) = 'string' THEN
    v_text := btrim(v_raw #>> '{}', ${JS_TRIM_CHARS});
    v_parts := regexp_match(v_text, '^([0-9]{1,2}):([0-9]{2})(?::([0-9]{2})(?:\\.[0-9]+)?)?$');
    IF v_parts IS NOT NULL AND v_parts[1]::integer <= 23 AND v_parts[2]::integer <= 59 AND coalesce(v_parts[3], '0')::integer <= 59 THEN
      v_minute := v_parts[1]::integer * 60 + v_parts[2]::integer;
    END IF;
  END IF;
  v_stop_seconds := CASE WHEN p_daily_stop_time IS NULL THEN NULL ELSE floor(extract(epoch FROM p_daily_stop_time))::integer END;
  IF v_minute < 23 * 60 + 59 AND (v_stop_seconds IS NULL OR v_minute * 60 < v_stop_seconds) THEN
    RETURN make_time(v_minute / 60, v_minute % 60, 0);
  END IF;
  v_source := coalesce(p_original_schedule, p_schedule);
  IF v_source IS NULL THEN
    RETURN NULL;
  END IF;
  RETURN date_trunc('second', (v_source AT TIME ZONE 'Asia/Ho_Chi_Minh')::time);
END
$function$`

const DEFER_FN = `CREATE FUNCTION private.aka_agent_next_day_start_defer(p_campaign_id bigint, p_now timestamptz)
 RETURNS timestamptz
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
-- Gọi từ hai hàm nhận lượt khi chiến dịch "chờ xử lý" còn lịch của hôm qua. Chiến dịch Hằng ngày bỏ tích chưa tới giờ chạy tiếp của hôm nay
-- (private.aka_agent_next_day_start_time) thì dời lịch sang giờ đó (như bước cập nhật lịch đầu ngày: lịch + xoá ghi chú) và trả lịch mới;
-- còn lại NULL (hàm nhận lượt làm như trước). Khoá dòng chiến dịch, xét lại mọi điều kiện trên dòng đã khoá.
DECLARE
  c record;
  v_vn date := (p_now AT TIME ZONE 'Asia/Ho_Chi_Minh')::date;
  v_day_start timestamptz;
  v_time time;
  v_target timestamptz;
BEGIN
  IF p_campaign_id IS NULL OR p_now IS NULL THEN
    RETURN NULL;
  END IF;
  SELECT campaign.status, campaign.schedule, campaign.original_schedule, campaign.schedule_type, campaign.continue_next_day, campaign.action_id,
         campaign.daily_stop_time, campaign.extra_settings, coalesce(campaign.is_delete, false) AS is_delete
    INTO c FROM public.auto_campaigns AS campaign WHERE campaign.id = p_campaign_id FOR UPDATE;
  IF NOT FOUND OR c.is_delete OR c.status IS DISTINCT FROM 'chờ xử lý' OR c.schedule IS NULL THEN
    RETURN NULL;
  END IF;
  v_day_start := v_vn::timestamp AT TIME ZONE 'Asia/Ho_Chi_Minh';
  IF c.schedule >= v_day_start THEN
    RETURN NULL;
  END IF;
  v_time := private.aka_agent_next_day_start_time(lower(btrim(coalesce(c.schedule_type, ''))), c.continue_next_day, c.action_id,
    c.daily_stop_time, c.extra_settings, c.original_schedule, c.schedule);
  IF v_time IS NULL THEN
    RETURN NULL;
  END IF;
  v_target := (v_vn + v_time) AT TIME ZONE 'Asia/Ho_Chi_Minh';
  IF p_now >= v_target THEN
    RETURN NULL;
  END IF;
  UPDATE public.auto_campaigns SET schedule = v_target, note = NULL, updated_at = now() WHERE id = p_campaign_id;
  -- Dấu cho theo dõi sau khi apply (log Postgres, mức LOG luôn được ghi): mỗi lần dời lịch một dòng.
  RAISE LOG 'next_day_start_defer campaign=% schedule=% target=%', p_campaign_id, c.schedule, v_target;
  RETURN v_target;
END
$function$`

// ------------------------------------------------------------------------------------------------ hai hàm nhận lượt
const LEGACY_ANCHOR = '  -- A stale daily schedule is intentional only when the user chose not to\n'
const LEGACY_BLOCK = `  -- Hằng ngày bỏ tích "hôm sau tiếp tục" mà lịch còn của hôm qua (mở lại sau lượt cập nhật lịch đầu ngày): ngày mới chạy tiếp lúc X
  -- (extra_settings.nextDayStartTime, mặc định 08:00). Chưa tới X thì dời lịch sang X hôm nay và không nhận lượt. Lý do 'claim_rejected'
  -- để mọi bản app bỏ qua lặng lẽ: 'daily_maintenance_required' làm app chạy lại bảo trì rồi hỏi lại không nghỉ.
  IF v_campaign_status = 'chờ xử lý'
    AND v_schedule IS NOT NULL
    AND v_schedule < v_vietnam_day_start
    AND v_schedule_type = 'daily'
    AND v_continue_next_day IS NOT TRUE
    AND private.aka_agent_next_day_start_defer(p_campaign_id, v_now) IS NOT NULL
  THEN
    RETURN QUERY SELECT
      false, 'claim_rejected',
      v_campaign_status, v_account_status,
      NULL::uuid, NULL::date, NULL::timestamptz,
      v_now, v_vietnam_date, v_effective_stop_time,
      (
        v_vietnam_date + v_effective_stop_time
      ) AT TIME ZONE 'Asia/Ho_Chi_Minh';
    RETURN;
  END IF;

`
const ENGINE_ANCHOR = "    RETURN jsonb_build_object('status', 'not_due', 'schedule', c.schedule, 'leaseToken', v_token);\n  END IF;\n"
const ENGINE_BLOCK = `  -- Hằng ngày bỏ tích "hôm sau tiếp tục" mà lịch còn của hôm qua (mở lại sau lượt cập nhật lịch đầu ngày): ngày mới chạy tiếp lúc X
  -- (extra_settings.nextDayStartTime, mặc định 08:00). Chưa tới X thì dời lịch sang X hôm nay và trả not_due như lịch chưa tới giờ.
  IF c.status = 'chờ xử lý' AND c.schedule IS NOT NULL AND c.schedule < v_day_start
     AND coalesce(nullif(c.schedule_type, ''), 'daily') = 'daily' AND c.continue_next_day IS NOT TRUE THEN
    v_next_day_start := private.aka_agent_next_day_start_defer(c.id, v_now);
    IF v_next_day_start IS NOT NULL THEN
      RETURN jsonb_build_object('status', 'not_due', 'schedule', v_next_day_start, 'leaseToken', v_token);
    END IF;
  END IF;
`
const ENGINE_DECL_ANCHOR = '\nDECLARE\n  v_now timestamptz := clock_timestamp();\n'
const ENGINE_DECL = '\nDECLARE\n  v_now timestamptz := clock_timestamp();\n  v_next_day_start timestamptz;\n'

/** Hai chỗ vá, dùng cho migration và cho DB thử dựng từ thân khác (bộ kịch bản engine v2: SCENARIO_V722). */
const patchLegacy = def => patch(def, LEGACY_ANCHOR, LEGACY_BLOCK + LEGACY_ANCHOR, 'legacy: chỗ kiểm lịch cũ')
const patchEngine = def => patch(patch(def, ENGINE_ANCHOR, ENGINE_ANCHOR + ENGINE_BLOCK, 'engine: chỗ not_due'), ENGINE_DECL_ANCHOR, ENGINE_DECL, 'engine: DECLARE')
const NEW = { legacy: patchLegacy(LIVE.legacy.definition), engine: patchEngine(LIVE.engine.definition) }
/** prosrc của hàm phụ = phần giữa AS $function$ và $function$ cuối (md5 kiểm sau khi tạo; pg_get_functiondef tự dựng lại phần đầu). */
const bodyOf = def => def.slice(def.indexOf('AS $function$') + 'AS $function$'.length, def.lastIndexOf('$function$'))
const NEW_MD5 = { legacy: md5(NEW.legacy), engine: md5(NEW.engine), time: md5(bodyOf(TIME_FN)), defer: md5(bodyOf(DEFER_FN)) }

const attrCheck = (label, key, md5Value) => `  SELECT md5(pg_get_functiondef(p.oid)) AS m, pg_get_userbyid(p.proowner) AS owner, p.proacl::text AS acl, p.proconfig::text AS cfg
    INTO r FROM pg_proc p WHERE p.oid = to_regprocedure('${SIG[key]}');
  IF NOT FOUND THEN RAISE EXCEPTION '${label}: không có ${SIG[key]}'; END IF;
  IF r.m IS DISTINCT FROM '${md5Value}' THEN RAISE EXCEPTION '${label}: ${key} có md5 %, cần ${md5Value}', r.m; END IF;
  IF r.owner IS DISTINCT FROM 'postgres' OR r.acl IS DISTINCT FROM '${ACL}' OR r.cfg IS DISTINCT FROM '${CONFIG[key].replace(/'/g, "''")}' THEN
    RAISE EXCEPTION '${label}: thuộc tính ${key} lạ (owner %, acl %, config %)', r.owner, r.acl, r.cfg;
  END IF;
`
const helperCheck = (label, key) => `  SELECT md5(p.prosrc) AS m, pg_get_userbyid(p.proowner) AS owner INTO r
    FROM pg_proc p WHERE p.oid = to_regprocedure('${SIG[key]}');
  IF NOT FOUND OR r.m IS DISTINCT FROM '${NEW_MD5[key]}' OR r.owner IS DISTINCT FROM 'postgres' THEN
    RAISE EXCEPTION '${label}: ${SIG[key]} không đúng bản V722 (md5 thân %, owner %)', r.m, r.owner;
  END IF;
`
/** Quyền chạy hàm phụ: hàm giờ chỉ chủ (gọi từ hàm dời lịch SECURITY DEFINER); hàm dời lịch cho ba vai trò gọi hàm nhận lượt bộ cũ
 * (SECURITY INVOKER) và engine. Như V666: thu hết của PUBLIC / anon / authenticated / ba vai trò rồi cấp lại (vai trò nào DB không có thì bỏ qua). */
const RUNTIME_ROLES = ['aka_agent_desktop', 'aka_agent_chat_api', 'service_role']
const ACL_BLOCK = `DO $v722_acl$
DECLARE v_role text; v_fn text;
BEGIN
  FOREACH v_fn IN ARRAY ARRAY['${SIG.time}', '${SIG.defer}'] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC', v_fn);
    FOREACH v_role IN ARRAY ARRAY['anon', 'authenticated', ${RUNTIME_ROLES.map(r => `'${r}'`).join(', ')}] LOOP
      IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = v_role) THEN EXECUTE format('REVOKE ALL ON FUNCTION %s FROM %I', v_fn, v_role); END IF;
    END LOOP;
  END LOOP;
  FOREACH v_role IN ARRAY ARRAY[${RUNTIME_ROLES.map(r => `'${r}'`).join(', ')}] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = v_role) THEN
      EXECUTE format('GRANT EXECUTE ON FUNCTION ${SIG.defer} TO %I', v_role);
    END IF;
  END LOOP;
END $v722_acl$;`
const ACL_POST = `  FOREACH v_role IN ARRAY ARRAY['anon', 'authenticated', ${RUNTIME_ROLES.map(r => `'${r}'`).join(', ')}] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = v_role) THEN
      IF has_function_privilege(v_role, '${SIG.time}', 'EXECUTE') THEN RAISE EXCEPTION 'V722 postflight: % chạy được hàm giờ', v_role; END IF;
      IF has_function_privilege(v_role, '${SIG.defer}', 'EXECUTE') IS DISTINCT FROM (v_role IN (${RUNTIME_ROLES.map(r => `'${r}'`).join(', ')})) THEN
        RAISE EXCEPTION 'V722 postflight: quyền chạy hàm dời lịch của % sai', v_role;
      END IF;
    END IF;
  END LOOP;
`

const migration = `-- ${NAME} (sinh bằng node scripts/build-v722-sql.cjs, không sửa tay).
-- Hai hàm nhận lượt (bộ cũ + engine v2) không cho chiến dịch Hằng ngày bỏ tích "hôm sau tiếp tục" chạy trước giờ X của ngày mới khi lịch còn
-- của hôm qua (mở lại sau lượt cập nhật lịch đầu ngày): dời lịch sang X hôm nay và trả "chưa tới giờ". Thêm hai hàm phụ private.
-- Phương án, kiểm thử, cách gỡ: docs/CAMPAIGN_NEXT_DAY_START_TIME.md. Gỡ: migrations/${ROLLBACK_NAME}.sql.
-- Thay thân hàm làm PostgREST nạp lại schema: CHỈ apply ngoài giờ làm việc. V717 (nhánh engine-claim-cost) apply trước nếu có.
-- md5 trước: legacy ${LIVE_MD5.legacy}, engine ${LIVE_MD5.engine}. Sau: legacy ${NEW_MD5.legacy}, engine ${NEW_MD5.engine}.
BEGIN;
SET LOCAL lock_timeout = '3s';

DO $v722_pre$
DECLARE r record;
BEGIN
  IF to_regclass('supabase_migrations.schema_migrations') IS NOT NULL
     AND EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE name = '${NAME}') THEN
    RAISE EXCEPTION 'V722 đã có trong sổ migration, không chạy lại';
  END IF;
  IF to_regprocedure('${SIG.time}') IS NOT NULL OR to_regprocedure('${SIG.defer}') IS NOT NULL THEN
    RAISE EXCEPTION 'V722: hàm phụ đã có, không chạy lại';
  END IF;
${attrCheck('V722 preflight', 'legacy', LIVE_MD5.legacy)}${attrCheck('V722 preflight', 'engine', LIVE_MD5.engine)}END $v722_pre$;

${TIME_FN};

${DEFER_FN};

${ACL_BLOCK}

${NEW.legacy.replace(/\n$/, '')};

${NEW.engine.replace(/\n$/, '')};

DO $v722_post$
DECLARE r record; v_role text;
BEGIN
${attrCheck('V722 postflight', 'legacy', NEW_MD5.legacy)}${attrCheck('V722 postflight', 'engine', NEW_MD5.engine)}${helperCheck('V722 postflight', 'time')}${helperCheck('V722 postflight', 'defer')}${ACL_POST}END $v722_post$;

COMMIT;
`

const rollback = `-- ${ROLLBACK_NAME} (sinh bằng node scripts/build-v722-sql.cjs, không sửa tay): trả hai hàm nhận lượt về thân trước V722, xoá hai hàm phụ.
-- Chiến dịch đã bị dời lịch sang X giữ lịch đó (giống bước cập nhật lịch đầu ngày). Thay thân hàm: chỉ chạy ngoài giờ làm việc.
BEGIN;
SET LOCAL lock_timeout = '3s';

DO $v722_rb_pre$
DECLARE r record;
BEGIN
${attrCheck('Gỡ V722', 'legacy', NEW_MD5.legacy)}${attrCheck('Gỡ V722', 'engine', NEW_MD5.engine)}END $v722_rb_pre$;

${LIVE.legacy.definition.replace(/\n$/, '')};

${LIVE.engine.definition.replace(/\n$/, '')};

DROP FUNCTION ${SIG.defer};
DROP FUNCTION ${SIG.time};

DO $v722_rb_post$
DECLARE r record;
BEGIN
${attrCheck('Gỡ V722 postflight', 'legacy', LIVE_MD5.legacy)}${attrCheck('Gỡ V722 postflight', 'engine', LIVE_MD5.engine)}END $v722_rb_post$;

COMMIT;
`

module.exports = { NAME, ROLLBACK_NAME, SIG, LIVE_MD5, NEW_MD5, migration, rollback, TIME_FN, DEFER_FN, ACL_BLOCK, patchLegacy, patchEngine, LEGACY_ANCHOR }

if (require.main === module) {
  fs.writeFileSync(path.join(ROOT, `migrations/${NAME}.sql`), migration)
  fs.writeFileSync(path.join(ROOT, `migrations/${ROLLBACK_NAME}.sql`), rollback)
  console.log(`${NAME}.sql md5 ${md5(migration)}`)
  console.log(`${ROLLBACK_NAME}.sql md5 ${md5(rollback)}`)
  console.log(`legacy ${LIVE_MD5.legacy} → ${NEW_MD5.legacy}; engine ${LIVE_MD5.engine} → ${NEW_MD5.engine}`)
}
