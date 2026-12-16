#!/usr/bin/env node
// V803: câu cho khách của TikTok - Nhắn tin theo kiểu câu Zalo / Facebook (anh chốt 16/12/2026 qua hộp chọn). Chỉ dữ liệu:
// auto_error (error_name, noti_*, customer_title) và auto_outcome_policies (log_template, campaign_note_template) của các mã V800,
// cộng tên loại chiến dịch tiktok_message.
// Mỗi câu chỉ đổi khi còn đúng câu cũ của V800; số dòng đổi phải đúng, không thì cả migration huỷ.
//   node scripts/build-v803-sql.cjs [--check]
'use strict'
const fs = require('node:fs')
const path = require('node:path')
const ROOT = path.resolve(__dirname, '..')
const OUT = path.join(ROOT, 'migrations/migration_v803_tiktok_message_texts.sql')
const ROLLBACK = path.join(ROOT, 'migrations/rollback_v803_tiktok_message_texts.sql')

// [mã lỗi, mã công khai, câu cũ (V800), câu mới]
const TEXTS = [
  ['err_tiktok_message_not_allowed', 'TT15', 'Người này không nhận tin nhắn từ tài khoản của bạn', 'Người nhận không nhận tin nhắn từ tài khoản này'],
  ['err_tiktok_message_recipient_suspended', 'TT16', 'Tài khoản người nhận đã bị đình chỉ', 'Tài khoản TikTok của người nhận đã bị đình chỉ'],
  ['err_tiktok_message_blocked', 'TT17', 'TikTok chặn tin nhắn này vì nội dung', 'TikTok từ chối tin nhắn này'],
  ['err_tiktok_message_unknown', 'TT18', 'Chưa xác nhận được tin đã gửi', 'Không xác nhận được tin đã tới; không gửi lại để tránh trùng'],
  ['err_tiktok_message_box_not_found', 'TT19', 'Không mở được khung tin nhắn với người này', 'Không mở được khung tin nhắn với người này nên chưa gửi'],
  ['err_tiktok_message_rate_limited', 'TT20', 'TikTok đang giới hạn gửi tin nhắn của tài khoản', 'TikTok đang hạn chế nhắn tin của tài khoản'],
  ['err_tiktok_message_self', null, 'Đây là chính tài khoản đang gửi.', 'Không gửi cho chính tài khoản đang gửi'],
  ['err_tiktok_message_duplicate', null, 'Đã nhắn người này trong chiến dịch.', 'Bỏ qua vì đã nhắn người này trong chiến dịch']
]
// Tên loại chiến dịch (auto_campaign_actions.name, app đọc từ DB): anh chọn 16/12/2026.
const ACTION_NAME = ['TikTok - Nhắn tin', 'TikTok - Gửi tin nhắn đến tài khoản']

const q = value => "'" + String(value).replace(/'/g, "''") + "'"
const note = (text, pub) => pub ? `${text} (${pub}).` : null

function build(direction) {
  const rows = TEXTS.map(([code, pub, oldText, newText]) => direction === 'up' ? [code, pub, oldText, newText] : [code, pub, newText, oldText])
  const body = rows.map(([code, pub, from, to]) => `
  UPDATE public.auto_error SET error_name = ${q(to)}, noti_running_process = ${q(to)}, noti_campaign = ${q(to)}, customer_title = ${q(to)}
   WHERE error_code = ${q(code)} AND customer_title = ${q(from)} AND error_name = ${q(from)};
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n <> 1 THEN RAISE EXCEPTION 'V803: auto_error % không còn đúng câu cũ (% dòng)', ${q(code)}, n; END IF;
  UPDATE public.auto_outcome_policies SET log_template = ${q(to)}, campaign_note_template = ${note(to, pub) ? q(note(to, pub)) : 'NULL'}, updated_at = now()
   WHERE error_code = ${q(code)} AND log_template = ${q(from)}
     AND campaign_note_template IS NOT DISTINCT FROM ${note(from, pub) ? q(note(from, pub)) : 'NULL'};
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n < 1 THEN RAISE EXCEPTION 'V803: chính sách % không còn đúng câu cũ', ${q(code)}; END IF;
  IF EXISTS (SELECT FROM public.auto_outcome_policies WHERE error_code = ${q(code)} AND log_template = ${q(from)}) THEN
    RAISE EXCEPTION 'V803: còn chính sách % mang câu cũ', ${q(code)};
  END IF;`).join('\n') + (([from, to]) => `
  UPDATE public.auto_campaign_actions SET name = ${q(to)} WHERE id = 'tiktok_message' AND name = ${q(from)};
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n <> 1 THEN RAISE EXCEPTION 'V803: tên loại chiến dịch tiktok_message không còn đúng tên cũ'; END IF;`)(direction === 'up' ? ACTION_NAME : [...ACTION_NAME].reverse())
  const head = direction === 'up'
    ? `-- V803. Câu cho khách của TikTok - Nhắn tin theo kiểu câu Zalo / Facebook (anh chốt 16/12/2026). Chỉ dữ liệu, không DDL:
-- PostgREST không nạp lại schema, apply giữa giờ được. Sinh bằng: node scripts/build-v803-sql.cjs. Gỡ: rollback_v803_tiktok_message_texts.sql`
    : `-- Gỡ V803: trả câu TikTok - Nhắn tin về bản V800. Sinh bằng: node scripts/build-v803-sql.cjs`
  return `${head}
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '30s';
DO $v803$
DECLARE n integer;
BEGIN
  IF NOT EXISTS (SELECT FROM public.auto_error WHERE error_code = 'err_tiktok_message_duplicate') THEN
    RAISE EXCEPTION 'V803 cần V800 p3';
  END IF;${direction === 'up' ? `
  IF to_regclass('supabase_migrations.schema_migrations') IS NOT NULL
     AND EXISTS (SELECT FROM supabase_migrations.schema_migrations WHERE name LIKE 'migration_v803_%') THEN
    RAISE EXCEPTION 'V803 đã có trong sổ migration, không chạy lại';
  END IF;` : ''}
${body}
END $v803$;
COMMIT;
`
}

module.exports = { TEXTS, ACTION_NAME }

if (require.main === module) {
  const up = build('up')
  const down = build('down')
  if (process.argv.includes('--check')) {
    const same = fs.readFileSync(OUT, 'utf8') === up && fs.readFileSync(ROLLBACK, 'utf8') === down
    console.log(same ? 'V803 khớp bộ sinh' : 'V803 KHÁC bộ sinh')
    process.exit(same ? 0 : 1)
  }
  fs.writeFileSync(OUT, up)
  fs.writeFileSync(ROLLBACK, down)
  console.log('Đã sinh', path.relative(ROOT, OUT), 'và', path.relative(ROOT, ROLLBACK))
}
