#!/usr/bin/env node
// Sinh migration V789 (số tạm): block "[bot] tiktok_comment_reply" của Bot sự kiện TikTok. Chạy: node scripts/build-v789-sql.cjs
// Code block ở scripts/tiktok-event-bot/blocks (reply.block.js + *.page.js); hàm dùng chung lấy từ scripts/tiktok/blocks (block-common.js,
// page-common.js) như các block "[engine] tiktok_*" của V758. Element dùng lại của V758 (tiktok_captcha, tiktok_comment_icon, …).
'use strict'
const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')
const ROOT = path.resolve(__dirname, '..')
const NUM = 789
// Đã apply akachat 16:42 VN 14/12/2026: đọc bản đóng băng scripts/tiktok-event-bot/v789/ (gồm cả block-common.js, page-common.js lúc đó).
// Sửa block thì sửa scripts/tiktok-event-bot/blocks/* và viết migration mới (V790 trở đi: node scripts/build-v790-sql.cjs).
const TIKTOK_DIR = path.join(ROOT, 'scripts/tiktok-event-bot/v789')
const BOT_DIR = path.join(ROOT, 'scripts/tiktok-event-bot/v789')
const md5 = value => crypto.createHash('md5').update(value).digest('hex')
const stripComments = text => text.split('\n').filter(line => !/^\s*\/\//.test(line)).join('\n')
const COMMON = stripComments(fs.readFileSync(path.join(TIKTOK_DIR, 'page-common.js'), 'utf8'))
const BLOCK_COMMON = stripComments(fs.readFileSync(path.join(TIKTOK_DIR, 'block-common.js'), 'utf8'))
const pageScript = name => JSON.stringify(COMMON + '\n' + stripComments(fs.readFileSync(path.join(BOT_DIR, `${name}.page.js`), 'utf8')))

const PAGES = { HOOK: 'reply-hook', OPEN: 'reply-open', FIND: 'reply-find', FOCUS: 'reply-focus', READ: 'reply-read', POST: 'reply-post', RESULT: 'reply-result' }
let code = fs.readFileSync(path.join(BOT_DIR, 'reply.block.js'), 'utf8')
code = `// Sinh từ scripts/tiktok-event-bot/blocks/reply.block.js (+ scripts/tiktok/blocks/block-common.js, page-common.js, ${Object.values(PAGES).map(p => `${p}.page.js`).join(', ')}), không sửa tay trong DB.\n`
  + BLOCK_COMMON + '\n' + code
for (const [slot, page] of Object.entries(PAGES)) code = code.split(`__PAGE_${slot}__`).join(pageScript(page))
if (/__PAGE_[A-Z]+__/.test(code)) throw new Error('còn chỗ giữ chỗ script trang')
if (code.includes('$ttbot$')) throw new Error('code chứa thẻ dollar-quote')

const BLOCKS = [{
  name: '[bot] tiktok_comment_reply',
  description: 'Bot sự kiện TikTok: mở video của tài khoản, tìm đúng comment theo mã, bấm Trả lời, gõ và bấm Đăng; chặn mọi lệnh trả lời không đúng comment.',
  code,
  config: [
    { name: 'videoUrl', type: 'string', label: 'Link video', required: true },
    { name: 'commentId', type: 'string', label: 'Mã comment', required: true },
    { name: 'text', type: 'string', label: 'Nội dung trả lời', required: true }
  ],
  output: [
    { name: 'outcome', type: 'string', label: 'Kết quả' },
    { name: 'code', type: 'string', label: 'Mã' },
    { name: 'replyId', type: 'string', label: 'Mã câu trả lời' }
  ]
}]
const REUSED = ['tiktok_captcha', 'tiktok_comment_icon', 'tiktok_comment_editor', 'tiktok_comment_post', 'tiktok_profile_video_item',
  'tiktok_search_video_item', 'tiktok_search_user_results', 'tiktok_like_icon']

const q = value => "'" + String(value).split("'").join("''") + "'"
const json = value => q(JSON.stringify(value)) + '::jsonb'
const names = list => list.map(item => q(item.name)).join(', ')

const up = [
  `-- V${NUM} (số tạm, lấy lại ngay trước khi apply): block "[bot] tiktok_comment_reply" của Bot sự kiện TikTok (sinh bằng node scripts/build-v${NUM}-sql.cjs; không sửa tay).`,
  '-- Chỉ thêm dữ liệu: 1 dòng auto_blocks. Element dùng lại của V758: ' + REUSED.join(', ') + '.',
  '-- Không DDL nên PostgREST không nạp lại schema. Gỡ: migrations/rollback_v' + NUM + '_tiktok_event_bot_blocks.sql.',
  '',
  'BEGIN;',
  "SET LOCAL lock_timeout = '3s';",
  "SET LOCAL statement_timeout = '60s';",
  '',
  'DO $preflight$',
  'DECLARE v_bad text;',
  'BEGIN',
  '  SELECT string_agg(name, \', \') INTO v_bad FROM public.auto_blocks WHERE name IN (' + names(BLOCKS) + ');',
  `  IF v_bad IS NOT NULL THEN RAISE EXCEPTION 'v${NUM} blocks already exist: %', v_bad; END IF;`,
  '  SELECT string_agg(n, \', \') INTO v_bad FROM unnest(ARRAY[' + REUSED.map(q).join(', ') + ']) n',
  '  WHERE NOT EXISTS (SELECT 1 FROM public.auto_elements e WHERE e.name = n);',
  `  IF v_bad IS NOT NULL THEN RAISE EXCEPTION 'v${NUM} needs elements: %', v_bad; END IF;`,
  'END',
  '$preflight$;',
  '',
  '-- Cột như các block "[engine] tiktok_*" của V758 (không đặt staff_id / organization_id).',
  'INSERT INTO public.auto_blocks (name, description, icon, category, kind, code, config_schema, output_schema, default_config, is_builtin) VALUES',
  BLOCKS.map(b => '  (' + [q(b.name), q(b.description), "'MessageSquare'", "'tiktok'", "'js'", '$ttbot$' + b.code + '$ttbot$', json(b.config), json(b.output), "'{}'::jsonb", 'true'].join(', ') + ')').join(',\n') + ';',
  '',
  'DO $postflight$',
  'DECLARE v_bad text;',
  'BEGIN',
  '  SELECT string_agg(t.name, \', \') INTO v_bad FROM (VALUES ' + BLOCKS.map(b => '(' + q(b.name) + ', ' + q(md5(b.code)) + ')').join(', ') + ') AS t(name, code_md5)',
  '  WHERE NOT EXISTS (SELECT 1 FROM public.auto_blocks b WHERE b.name = t.name AND md5(b.code) = t.code_md5);',
  `  IF v_bad IS NOT NULL THEN RAISE EXCEPTION 'v${NUM} postflight blocks: %', v_bad; END IF;`,
  'END',
  '$postflight$;',
  '',
  'COMMIT;',
  ''
].join('\n')

const down = [
  `-- Gỡ V${NUM}: xoá block "[bot] tiktok_comment_reply". Bot sự kiện TikTok trên máy đang chạy báo "Không đọc được block" và không trả lời.`,
  'BEGIN;',
  "SET LOCAL lock_timeout = '3s';",
  'DELETE FROM public.auto_blocks WHERE name IN (' + names(BLOCKS) + ');',
  'COMMIT;',
  ''
].join('\n')

if (require.main === module && process.argv.includes('--write')) {
  fs.writeFileSync(path.join(ROOT, `migrations/migration_v${NUM}_tiktok_event_bot_blocks.sql`), up)
  fs.writeFileSync(path.join(ROOT, `migrations/rollback_v${NUM}_tiktok_event_bot_blocks.sql`), down)
}
if (require.main === module) {
  for (const block of BLOCKS) console.log(block.name, md5(block.code), block.code.length)
  console.log('up md5', md5(up), fs.readFileSync(path.join(ROOT, `migrations/migration_v${NUM}_tiktok_event_bot_blocks.sql`), 'utf8') === up ? '(khớp file đã apply)' : '(KHÁC file đã apply)')
}
module.exports = { BLOCKS, REUSED, up, down, NUM }
