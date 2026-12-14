#!/usr/bin/env node
// Sinh migration V790 (số tạm): thay code block "[bot] tiktok_comment_reply" (V789) bằng bản đọc lại trạng thái câu trả lời khi TikTok trả
// "đang xét" (status 7). Chạy: node scripts/build-v790-sql.cjs [--write]
// Code ở scripts/tiktok-event-bot/blocks (reply.block.js + *.page.js) + scripts/tiktok/blocks (block-common.js, page-common.js).
'use strict'
const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')
const ROOT = path.resolve(__dirname, '..')
const NUM = 790
const OLD = require('./build-v789-sql.cjs').BLOCKS[0]
const TIKTOK_DIR = path.join(ROOT, 'scripts/tiktok/blocks')
const BOT_DIR = path.join(ROOT, 'scripts/tiktok-event-bot/blocks')
const md5 = value => crypto.createHash('md5').update(value).digest('hex')
const stripComments = text => text.split('\n').filter(line => !/^\s*\/\//.test(line)).join('\n')
const COMMON = stripComments(fs.readFileSync(path.join(TIKTOK_DIR, 'page-common.js'), 'utf8'))
const BLOCK_COMMON = stripComments(fs.readFileSync(path.join(TIKTOK_DIR, 'block-common.js'), 'utf8'))
const pageScript = name => JSON.stringify(COMMON + '\n' + stripComments(fs.readFileSync(path.join(BOT_DIR, `${name}.page.js`), 'utf8')))

const PAGES = {
  HOOK: 'reply-hook', OPEN: 'reply-open', FIND: 'reply-find', FOCUS: 'reply-focus', READ: 'reply-read', POST: 'reply-post',
  RESULT: 'reply-result', RECHECK: 'reply-recheck'
}
let code = fs.readFileSync(path.join(BOT_DIR, 'reply.block.js'), 'utf8')
code = `// Sinh từ scripts/tiktok-event-bot/blocks/reply.block.js (+ scripts/tiktok/blocks/block-common.js, page-common.js, ${Object.values(PAGES).map(p => `${p}.page.js`).join(', ')}), không sửa tay trong DB.\n`
  + BLOCK_COMMON + '\n' + code
for (const [slot, page] of Object.entries(PAGES)) code = code.split(`__PAGE_${slot}__`).join(pageScript(page))
if (/__PAGE_[A-Z]+__/.test(code)) throw new Error('còn chỗ giữ chỗ script trang')
const TAG = '$ttbot$'
if (code.includes(TAG) || OLD.code.includes(TAG)) throw new Error('code chứa thẻ dollar-quote')
const BLOCKS = [{ ...OLD, code }]
const OLD_MD5 = md5(OLD.code)
const NEW_MD5 = md5(code)
const q = value => "'" + String(value).split("'").join("''") + "'"

const up = [
  `-- V${NUM} (số tạm, lấy lại ngay trước khi apply): block "[bot] tiktok_comment_reply" đọc lại trạng thái câu trả lời khi TikTok trả "đang xét"`,
  '-- (status 7): chờ ~30 giây, mở lại video, đọc reply_comment của comment gốc, tối đa 2 lần; báo DB trạng thái cuối (1 / 2) để bộ đếm "ẩn 3 lần',
  `-- liền" tính đúng. Sinh bằng node scripts/build-v${NUM}-sql.cjs --write; không sửa tay. Chỉ UPDATE 1 dòng auto_blocks (không DDL, PostgREST`,
  `-- không nạp lại schema). Gỡ: migrations/rollback_v${NUM}_tiktok_event_bot_reply_recheck.sql (về code V789).`,
  '',
  'BEGIN;',
  "SET LOCAL lock_timeout = '3s';",
  "SET LOCAL statement_timeout = '60s';",
  '',
  'DO $preflight$',
  'BEGIN',
  `  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE name = ${q(OLD.name)} AND md5(code) = ${q(OLD_MD5)}) THEN`,
  `    RAISE EXCEPTION 'v${NUM}: block ${OLD.name} không còn đúng code V789 (md5 ${OLD_MD5})';`,
  '  END IF;',
  'END',
  '$preflight$;',
  '',
  `UPDATE public.auto_blocks SET code = ${TAG}${code}${TAG} WHERE name = ${q(OLD.name)} AND md5(code) = ${q(OLD_MD5)};`,
  '',
  'DO $postflight$',
  'BEGIN',
  `  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE name = ${q(OLD.name)} AND md5(code) = ${q(NEW_MD5)}) THEN`,
  `    RAISE EXCEPTION 'v${NUM} postflight: block chưa đổi code';`,
  '  END IF;',
  'END',
  '$postflight$;',
  '',
  'COMMIT;',
  ''
].join('\n')

const down = [
  `-- Gỡ V${NUM}: đưa block "[bot] tiktok_comment_reply" về code V789 (không đọc lại khi TikTok trả "đang xét").`,
  'BEGIN;',
  "SET LOCAL lock_timeout = '3s';",
  `UPDATE public.auto_blocks SET code = ${TAG}${OLD.code}${TAG} WHERE name = ${q(OLD.name)} AND md5(code) = ${q(NEW_MD5)};`,
  'COMMIT;',
  ''
].join('\n')

if (require.main === module) {
  if (process.argv.includes('--write')) {
    fs.writeFileSync(path.join(ROOT, `migrations/migration_v${NUM}_tiktok_event_bot_reply_recheck.sql`), up)
    fs.writeFileSync(path.join(ROOT, `migrations/rollback_v${NUM}_tiktok_event_bot_reply_recheck.sql`), down)
  }
  console.log(OLD.name, 'cũ', OLD_MD5, 'mới', NEW_MD5, code.length)
}
module.exports = { BLOCKS, up, down, NUM, OLD_MD5, NEW_MD5 }
