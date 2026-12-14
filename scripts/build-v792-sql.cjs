#!/usr/bin/env node
// Sinh migration V792 (số tạm): Bot sự kiện TikTok bị TikTok ẩn 3 câu trả lời liền thì nghỉ 6 giờ thay 24 giờ (anh chốt 14/12/2026:
// "Cố định ngắn hơn", "6 giờ"). Chỉ thay hàm public.aka_agent_desktop_tiktok_event_bot_report_v1 của V788 (CREATE OR REPLACE, giữ quyền).
// Chạy: node scripts/build-v792-sql.cjs [--write]
'use strict'
const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')
const ROOT = path.resolve(__dirname, '..')
const NUM = 792
const NAME = 'public.aka_agent_desktop_tiktok_event_bot_report_v1'
const md5 = value => crypto.createHash('md5').update(value).digest('hex')
const V788 = fs.readFileSync(path.join(ROOT, 'migrations/migration_v788_tiktok_event_bot.sql'), 'utf8')

const start = V788.indexOf(`CREATE FUNCTION ${NAME}(`)
const bodyStart = V788.indexOf('$function$', start) + '$function$'.length
const bodyEnd = V788.indexOf('$function$', bodyStart)
const OLD_FN = V788.slice(start, bodyEnd + '$function$;'.length)
const OLD_BODY = V788.slice(bodyStart, bodyEnd)
const FROM = "      v_pause_min := 24 * 60; v_pause_code := 'hidden';"
const TO = "      -- Anh chốt 14/12/2026: nghỉ 6 giờ (trước là 24 giờ).\n      v_pause_min := 6 * 60; v_pause_code := 'hidden';"
if (OLD_BODY.split(FROM).length !== 2) throw new Error('không thấy đúng một chỗ nghỉ 24 giờ khi bị ẩn')
const NEW_BODY = OLD_BODY.replace(FROM, TO)
const NEW_FN = OLD_FN.replace(OLD_BODY, NEW_BODY).replace(`CREATE FUNCTION ${NAME}(`, `CREATE OR REPLACE FUNCTION ${NAME}(`)
const OLD_MD5 = md5(OLD_BODY)
const NEW_MD5 = md5(NEW_BODY)
const SIG = `${NAME}(bigint,uuid,jsonb)`

const check = (label, wantMd5) => [
  `  SELECT md5(p.prosrc) INTO v_md5 FROM pg_proc p WHERE p.oid = to_regprocedure('${SIG}');`,
  `  IF v_md5 IS DISTINCT FROM '${wantMd5}' THEN RAISE EXCEPTION 'v${NUM} ${label}: ${NAME} md5 %', v_md5; END IF;`
]

const up = [
  `-- V${NUM} (số tạm, lấy lại ngay trước khi apply): Bot sự kiện TikTok bị TikTok ẩn 3 câu trả lời liền thì nghỉ 6 giờ (trước 24 giờ).`,
  `-- Anh chốt 14/12/2026. Chỉ thay hàm ${NAME} của V788 (CREATE OR REPLACE giữ quyền). Sinh bằng node scripts/build-v${NUM}-sql.cjs --write.`,
  '-- CREATE OR REPLACE FUNCTION là DDL: PostgREST nạp lại schema. Gỡ: migrations/rollback_v' + NUM + '_tiktok_event_bot_hidden_pause_6h.sql.',
  '',
  'BEGIN;',
  "SET LOCAL lock_timeout = '3s';",
  "SET LOCAL statement_timeout = '60s';",
  '',
  'DO $preflight$',
  'DECLARE v_md5 text;',
  'BEGIN',
  `  IF NOT EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE name = 'migration_v788_tiktok_event_bot') THEN`,
  `    RAISE EXCEPTION 'v${NUM} needs migration_v788_tiktok_event_bot';`,
  '  END IF;',
  ...check('preflight (thân V788)', OLD_MD5),
  'END',
  '$preflight$;',
  '',
  NEW_FN,
  '',
  'DO $postflight$',
  'DECLARE v_md5 text;',
  'BEGIN',
  ...check('postflight', NEW_MD5),
  `  IF NOT has_function_privilege('aka_agent_desktop', '${SIG}', 'EXECUTE')`,
  `     OR has_function_privilege('anon', '${SIG}', 'EXECUTE') OR has_function_privilege('service_role', '${SIG}', 'EXECUTE') THEN`,
  `    RAISE EXCEPTION 'v${NUM} postflight: privileges wrong';`,
  '  END IF;',
  'END',
  '$postflight$;',
  '',
  'COMMIT;',
  ''
].join('\n')

const down = [
  `-- Gỡ V${NUM}: hàm ${NAME} về bản V788 (bị ẩn 3 câu liền thì nghỉ 24 giờ).`,
  'BEGIN;',
  "SET LOCAL lock_timeout = '3s';",
  OLD_FN.replace(`CREATE FUNCTION ${NAME}(`, `CREATE OR REPLACE FUNCTION ${NAME}(`),
  'COMMIT;',
  ''
].join('\n')

if (require.main === module) {
  if (process.argv.includes('--write')) {
    fs.writeFileSync(path.join(ROOT, `migrations/migration_v${NUM}_tiktok_event_bot_hidden_pause_6h.sql`), up)
    fs.writeFileSync(path.join(ROOT, `migrations/rollback_v${NUM}_tiktok_event_bot_hidden_pause_6h.sql`), down)
  }
  console.log(NAME, 'cũ', OLD_MD5, 'mới', NEW_MD5)
}
module.exports = { up, down, NUM, OLD_MD5, NEW_MD5 }
