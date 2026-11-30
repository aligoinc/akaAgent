#!/usr/bin/env node
/**
 * Sinh migration V691 + bản gỡ: hàm ghi nhận mở / bấm email không tính lượt tải ảnh / bấm link do máy chủ thư
 * tự làm ngay khi thư vừa tới (không phải người đọc).
 *
 * Thân hàm production (đọc 30/11/2026) trùng nguyên văn thân trong migration_v368_email_status_observations.sql
 * (md5 prosrc: open c2a7fb94…, click 73e94921…), nên bộ sinh đọc thân cũ từ file đó.
 *
 *   node scripts/build-v691-sql.cjs
 */
'use strict'
const fs = require('fs')
const path = require('path')
const crypto = require('crypto')

const ROOT = path.join(__dirname, '..')
const V368 = path.join(ROOT, 'migrations/migration_v368_email_status_observations.sql')
const OUT = path.join(ROOT, 'migrations/migration_v691_email_tracking_ignore_prefetch.sql')
const OUT_ROLLBACK = path.join(ROOT, 'migrations/rollback_v691_email_tracking_ignore_prefetch.sql')
const LEDGER_NAME = 'migration_v691_email_tracking_ignore_prefetch'

const md5 = value => crypto.createHash('md5').update(value).digest('hex')

function readBody(sql, name) {
  const match = new RegExp(`CREATE OR REPLACE FUNCTION public\\.${name}\\(.*?\\$function\\$(.*?)\\$function\\$`, 's').exec(sql)
  if (!match) throw new Error(`Không thấy thân hàm ${name} trong v368`)
  return match[1]
}

function replaceOnce(source, oldText, newText, label) {
  const count = source.split(oldText).length - 1
  if (count !== 1) throw new Error(`${label}: đoạn cần thay xuất hiện ${count} lần`)
  return source.replace(oldText, newText)
}

const v368 = fs.readFileSync(V368, 'utf8')
const OLD = {
  open: readBody(v368, 'aka_agent_mark_email_open'),
  click: readBody(v368, 'aka_agent_mark_email_click')
}
const EXPECTED_OLD_MD5 = { open: 'c2a7fb945f665c64b9d1929b46a4c018', click: '73e94921ea3b83c249e9943a2ec5de69' }
for (const key of Object.keys(OLD)) {
  if (md5(OLD[key]) !== EXPECTED_OLD_MD5[key]) throw new Error(`Thân ${key} trong v368 không còn trùng production`)
}

/*
 * Lượt tải / bấm bị bỏ qua khi:
 *  - thư chưa được app đánh dấu đã gửi xong (sent_at NULL), hoặc
 *  - trong 60 giây đầu sau sent_at, hoặc
 *  - chuỗi nhận dạng Chrome 42 + Edge 12 (bộ tải ảnh tự động; đo 30/11/2026: 6.490 lượt, 99,95% chỉ tải một lần,
 *    97% trong 30 giây đầu).
 * Đếm riêng ở cột prefetch_* để còn đối chiếu; trạng thái và open_count / click_count không đổi.
 */
const PREFETCH_CONDITION = `v_message.sent_at IS NULL
     OR v_now < v_message.sent_at + interval '60 seconds'
     OR (v_user_agent LIKE '%Chrome/42.0.2311.135%' AND v_user_agent LIKE '%Edge/12.246%')`

const NEW = {}
NEW.open = replaceOnce(OLD.open, `  UPDATE public.auto_email_message_trackings AS message_tracking
  SET open_count = message_tracking.open_count + 1,`, `  -- Thư vừa tới mà ảnh theo dõi đã được tải: máy chủ thư tự tải hoặc quét, không phải người đọc.
  IF ${PREFETCH_CONDITION} THEN
    UPDATE public.auto_email_message_trackings AS message_tracking
    SET prefetch_open_count = message_tracking.prefetch_open_count + 1,
        last_prefetch_open_at = v_now,
        last_prefetch_open_user_agent = v_user_agent,
        updated_at = v_now
    WHERE message_tracking.id = v_message.id;
    RETURN QUERY SELECT true, v_message.id, v_message.campaign_detail_id, v_message.open_count;
    RETURN;
  END IF;

  UPDATE public.auto_email_message_trackings AS message_tracking
  SET open_count = message_tracking.open_count + 1,`, 'open')

NEW.click = replaceOnce(OLD.click, `  UPDATE public.auto_email_link_trackings AS link_tracking
  SET click_count = link_tracking.click_count + 1,`, `  -- Link bị mở ngay khi thư vừa tới: bộ quét link của máy chủ thư. Vẫn chuyển hướng, không ghi "đã click".
  IF ${PREFETCH_CONDITION} THEN
    UPDATE public.auto_email_message_trackings AS message_tracking
    SET prefetch_click_count = message_tracking.prefetch_click_count + 1,
        updated_at = v_now
    WHERE message_tracking.id = v_message.id;
    RETURN QUERY SELECT true, v_message.id, v_link.id, v_link.original_url, v_link.click_count;
    RETURN;
  END IF;

  UPDATE public.auto_email_link_trackings AS link_tracking
  SET click_count = link_tracking.click_count + 1,`, 'click')

const SIGNATURES = {
  open: 'public.aka_agent_mark_email_open(p_open_token text, p_user_agent text DEFAULT NULL::text)',
  click: 'public.aka_agent_mark_email_click(p_click_token text, p_user_agent text DEFAULT NULL::text)'
}
const REGPROC = {
  open: 'public.aka_agent_mark_email_open(text,text)',
  click: 'public.aka_agent_mark_email_click(text,text)'
}
const RETURNS = {
  open: 'TABLE(ok boolean, message_tracking_id bigint, campaign_detail_id bigint, open_count integer)',
  click: 'TABLE(ok boolean, message_tracking_id bigint, link_tracking_id bigint, original_url text, click_count integer)'
}

function functionSql(key, body) {
  return `CREATE OR REPLACE FUNCTION ${SIGNATURES[key]}
 RETURNS ${RETURNS[key]}
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$${body}$function$;
`
}

function guardSql(label, expected) {
  return Object.keys(expected).map(key => `  IF to_regprocedure('${REGPROC[key]}') IS NULL
     OR (SELECT md5(prosrc) FROM pg_proc WHERE oid = to_regprocedure('${REGPROC[key]}')) <> '${expected[key]}' THEN
    RAISE EXCEPTION '${label}: thân ${REGPROC[key]} khác bản đã kiểm';
  END IF;
  IF (SELECT jsonb_build_object('owner', pg_get_userbyid(proowner), 'secdef', prosecdef, 'config', proconfig)
      FROM pg_proc WHERE oid = to_regprocedure('${REGPROC[key]}'))
     IS DISTINCT FROM '{"owner":"postgres","secdef":true,"config":["search_path=public"]}'::jsonb THEN
    RAISE EXCEPTION '${label}: thuộc tính ${REGPROC[key]} khác bản đã kiểm';
  END IF;`).join('\n')
}

function aclSnapshotSql() {
  return `CREATE TEMP TABLE v691_acl ON COMMIT DROP AS
SELECT p.proname, p.proacl::text AS acl
FROM pg_proc p
WHERE p.oid IN (to_regprocedure('${REGPROC.open}'), to_regprocedure('${REGPROC.click}'));
`
}

function aclCheckSql(label) {
  return `  IF EXISTS (
    SELECT 1 FROM v691_acl a JOIN pg_proc p ON p.proname = a.proname AND p.pronamespace = 'public'::regnamespace
    WHERE p.proacl::text IS DISTINCT FROM a.acl
  ) THEN
    RAISE EXCEPTION '${label}: quyền EXECUTE của hàm bị đổi';
  END IF;`
}

const NEW_MD5 = { open: md5(NEW.open), click: md5(NEW.click) }

const migration = `-- V691: email chiến dịch không tính lượt tải ảnh / bấm link do máy chủ thư tự làm ngay khi thư vừa tới.
--
-- Đo 30/11/2026 (chỉ đọc): 6.627/7.132 lượt mở đầu tiên đến trong 10 giây sau khi gửi, 6.283 lượt cùng chuỗi nhận
-- dạng Chrome 42 + Edge 12 và chỉ tải một lần. Đó là máy chủ thư tự tải ảnh, nên "đã xem" gần như luôn sai.
-- Từ V691, lượt mở / bấm trong 60 giây đầu sau khi thư đi (hoặc trước khi app đánh dấu gửi xong, hoặc bằng chuỗi
-- nhận dạng trên) chỉ được đếm ở cột prefetch_*; trạng thái phụ "đã xem" / "đã click" và open_count / click_count
-- chỉ đổi theo lượt sau đó. Bấm link vẫn được chuyển hướng như cũ.
-- Dữ liệu cũ không sửa. Không đổi chữ ký, quyền, trigger.
-- Sinh bằng: node scripts/build-v691-sql.cjs (thân cũ lấy từ migration_v368_email_status_observations.sql).
-- DDL (thêm cột + thay thân hàm) làm PostgREST nạp lại schema: apply ngoài giờ cao điểm.

BEGIN;
SET LOCAL lock_timeout = '3s';

DO $preflight$
BEGIN
  IF EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE name = '${LEDGER_NAME}') THEN
    RAISE EXCEPTION 'V691 đã có trong sổ migration, không chạy lại';
  END IF;
${guardSql('V691 preflight', EXPECTED_OLD_MD5)}
  IF to_regclass('public.auto_email_message_trackings') IS NULL THEN
    RAISE EXCEPTION 'V691 preflight: thiếu bảng auto_email_message_trackings';
  END IF;
END
$preflight$;

${aclSnapshotSql()}
ALTER TABLE public.auto_email_message_trackings
  ADD COLUMN IF NOT EXISTS prefetch_open_count integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS last_prefetch_open_at timestamptz,
  ADD COLUMN IF NOT EXISTS last_prefetch_open_user_agent text,
  ADD COLUMN IF NOT EXISTS prefetch_click_count integer NOT NULL DEFAULT 0;

COMMENT ON COLUMN public.auto_email_message_trackings.prefetch_open_count IS
  'V691: lượt tải ảnh theo dõi bị bỏ qua vì đến ngay khi thư vừa tới (máy chủ thư tự tải), không tính là đã xem.';
COMMENT ON COLUMN public.auto_email_message_trackings.prefetch_click_count IS
  'V691: lượt bấm link bị bỏ qua vì đến ngay khi thư vừa tới (bộ quét link), không tính là đã click.';

${functionSql('open', NEW.open)}
${functionSql('click', NEW.click)}
DO $postflight$
BEGIN
${guardSql('V691 postflight', NEW_MD5)}
${aclCheckSql('V691 postflight')}
END
$postflight$;

COMMIT;
`

const rollback = `-- Gỡ V691: trả hai hàm về thân V368 rồi bỏ các cột prefetch_* (số lượt đã bỏ qua mất theo).
-- Sinh bằng: node scripts/build-v691-sql.cjs

BEGIN;
SET LOCAL lock_timeout = '3s';

DO $preflight$
BEGIN
${guardSql('Gỡ V691 preflight', NEW_MD5)}
END
$preflight$;

${aclSnapshotSql()}
${functionSql('open', OLD.open)}
${functionSql('click', OLD.click)}
ALTER TABLE public.auto_email_message_trackings
  DROP COLUMN IF EXISTS prefetch_open_count,
  DROP COLUMN IF EXISTS last_prefetch_open_at,
  DROP COLUMN IF EXISTS last_prefetch_open_user_agent,
  DROP COLUMN IF EXISTS prefetch_click_count;

DO $postflight$
BEGIN
${guardSql('Gỡ V691 postflight', EXPECTED_OLD_MD5)}
${aclCheckSql('Gỡ V691 postflight')}
END
$postflight$;

DELETE FROM supabase_migrations.schema_migrations WHERE name = '${LEDGER_NAME}';

COMMIT;
`

module.exports = { OLD, NEW, NEW_MD5, EXPECTED_OLD_MD5, migration, rollback, LEDGER_NAME }

if (require.main === module) {
  fs.writeFileSync(OUT, migration)
  fs.writeFileSync(OUT_ROLLBACK, rollback)
  console.log(JSON.stringify({ migration: path.relative(ROOT, OUT), md5: md5(migration), newBodyMd5: NEW_MD5 }, null, 2))
}
