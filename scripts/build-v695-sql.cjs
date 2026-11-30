#!/usr/bin/env node
// Sinh migration V695 (sửa block [bot] fb_messenger_reply: tin chờ của người lạ). Chạy: node scripts/build-v695-sql.cjs
'use strict'
const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')
const ROOT = path.resolve(__dirname, '..')
const V693 = require('./build-v693-sql.cjs')
const md5 = value => crypto.createHash('md5').update(value).digest('hex')
const NAME = '[bot] fb_messenger_reply'
const OLD = V693.BLOCKS.find(b => b.name === NAME).code
const NEW = fs.readFileSync(path.join(ROOT, 'scripts/keyword-bot/fb-messenger-reply.block.js'), 'utf8').trim() + '\n'
// Bộ block hiện hành (bài kiểm và script thử thật dùng).
const BLOCKS = V693.BLOCKS.map(b => b.name === NAME ? { ...b, code: NEW } : b)
const ELEMENTS = V693.ELEMENTS
const q = value => "'" + String(value).split("'").join("''") + "'"
const dollar = value => { if (value.includes('$kwbot$')) throw new Error('trùng thẻ'); return '$kwbot$' + value + '$kwbot$' }

const script = (title, migration, from, to, extra) => [
  ...title,
  '',
  'BEGIN;',
  "SET LOCAL lock_timeout = '3s';",
  "SET LOCAL statement_timeout = '60s';",
  '',
  'DO $preflight$',
  'BEGIN',
  ...extra,
  '  IF (SELECT md5(code) FROM public.auto_blocks WHERE name = ' + q(NAME) + ") IS DISTINCT FROM '" + md5(from) + "' THEN",
  "    RAISE EXCEPTION '" + migration + ": block khác bản đã kiểm';",
  '  END IF;',
  'END',
  '$preflight$;',
  '',
  'UPDATE public.auto_blocks SET code = ' + dollar(to) + ', updated_at = now() WHERE name = ' + q(NAME) + ';',
  '',
  'DO $postflight$',
  'BEGIN',
  '  IF (SELECT md5(code) FROM public.auto_blocks WHERE name = ' + q(NAME) + ") IS DISTINCT FROM '" + md5(to) + "' THEN",
  "    RAISE EXCEPTION '" + migration + " postflight: block';",
  '  END IF;',
  'END',
  '$postflight$;',
  '',
  'COMMIT;',
  ''
].join('\n')

const up = script([
  '-- V695: Bot từ khoá, tin chờ của người lạ (sinh bằng node scripts/build-v695-sql.cjs; không sửa tay).',
  '-- Thử thật 16:09 VN 30/11/2026 (fb MH nhắn fb QN): bấm Chấp nhận xong trang không tự hiện ô nhập nên câu hỏi đầu tiên không được trả lời.',
  '-- Nay: nút Chấp nhận còn hiện thì bấm lại, 6 giây chưa có ô nhập thì mở lại đoạn chat, chờ tới 45 giây kể từ lúc chấp nhận.',
  '-- Chỉ dữ liệu (một dòng auto_blocks), không DDL. Gỡ: migrations/rollback_v695_keyword_bot_accept_request.sql.'
], 'v695', OLD, NEW, [
  "  IF EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE name LIKE 'migration_v695\\_%') THEN",
  "    RAISE EXCEPTION 'v695 already recorded in the migration ledger';",
  '  END IF;'
])
const down = script(['-- Gỡ V695: trả block [bot] fb_messenger_reply về bản V693.'], 'rollback v695', NEW, OLD, [])

if (require.main === module) {
  fs.writeFileSync(path.join(ROOT, 'migrations/migration_v695_keyword_bot_accept_request.sql'), up)
  fs.writeFileSync(path.join(ROOT, 'migrations/rollback_v695_keyword_bot_accept_request.sql'), down)
  console.log(NAME, md5(OLD), '→', md5(NEW), NEW.length)
}
module.exports = { NAME, OLD, NEW, BLOCKS, ELEMENTS, up, down }
