#!/usr/bin/env node
// Sinh migration V693 (block + element của Bot từ khoá) từ scripts/keyword-bot/*. Chạy: node scripts/build-v693-sql.cjs
'use strict'
const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')
const ROOT = path.resolve(__dirname, '..')
// Đã apply 30/11/2026: đọc bản đóng băng. Sửa block thì sửa scripts/keyword-bot/*.js và viết migration mới (V695 trở đi).
const read = file => fs.readFileSync(path.join(ROOT, 'scripts/keyword-bot/v693', file), 'utf8').trim() + '\n'
const md5 = value => crypto.createHash('md5').update(value).digest('hex')

const LISTEN_CODE = [
  '// Bot từ khoá: đoạn nghe tin chạy trong trang Messenger. App đọc một lần rồi chạy các đoạn này bằng executeJavaScript.',
  '// Sửa khi Facebook đổi kênh hoặc danh sách chat: giữ nguyên khuôn trả về { version, url, install, drain, probe }.',
  'return {',
  '  version: 1,',
  "  url: 'https://www.facebook.com/messages/',",
  '  install: ' + JSON.stringify(read('listen-install.page.js')) + ',',
  '  drain: ' + JSON.stringify(read('listen-drain.page.js')) + ',',
  '  probe: ' + JSON.stringify(read('listen-probe.page.js')),
  '}',
  ''
].join('\n')
const REPLY_CODE = read('fb-messenger-reply.block.js')

const BLOCKS = [
  {
    name: '[bot] fb_messenger_listen',
    description: 'Bot từ khoá: đoạn nghe tin nhắn mới trong trang Messenger.',
    code: LISTEN_CODE,
    config: [],
    output: [
      { name: 'install', type: 'string', label: 'Đoạn nghe' },
      { name: 'drain', type: 'string', label: 'Đoạn lấy tin' },
      { name: 'probe', type: 'string', label: 'Đoạn đối chiếu' }
    ]
  },
  {
    name: '[bot] fb_messenger_reply',
    description: 'Bot từ khoá: mở đoạn chat với khách, gửi câu trả lời và kiểm tin đã đi.',
    code: REPLY_CODE,
    config: [{ name: 'uid', type: 'string', label: 'UID khách', required: true }],
    output: [
      { name: 'outcome', type: 'string', label: 'Kết quả' },
      { name: 'reason', type: 'string', label: 'Lý do' }
    ]
  }
]

const ELEMENTS = [
  {
    name: 'FbMessengerAcceptRequestButton',
    xpath: "//*[@role='button' and (@aria-label='Chấp nhận' or @aria-label='Accept' or normalize-space(.)='Chấp nhận' or normalize-space(.)='Accept')][not(ancestor::*[@role='dialog'])]",
    description: 'Bot từ khoá: nút Chấp nhận của tin nhắn chờ'
  },
  {
    name: 'FbMessengerRestoreDialogClose',
    xpath: "//*[@role='dialog']//*[@aria-label='Đóng' or @aria-label='Close']",
    description: 'Bot từ khoá: nút đóng hộp Khôi phục đoạn chat'
  },
  {
    name: 'FbMessengerRestoreDialogSkip',
    xpath: "//*[@role='button' and @aria-label='Không khôi phục tin nhắn' and @tabindex='0']",
    description: 'Bot từ khoá: nút Không khôi phục tin nhắn'
  },
  {
    name: 'FbMessengerWaitingLimitNotice',
    xpath: "//span//span[contains(., 'Bạn đã đạt giới hạn về số tin nhắn đang chờ')]",
    description: 'Bot từ khoá: câu báo đạt giới hạn tin nhắn đang chờ'
  }
]
const REUSED = ['fb_messenger_textbox', 'FbMessengerContinueButton', 'FbMessengerCannotAccessChatNotice', 'FbMessengerFriendsOnlyNotice']

const q = value => "'" + String(value).split("'").join("''") + "'"
const dollar = (value, tag) => {
  const mark = '$' + tag + '$'
  if (value.includes(mark)) throw new Error('trùng thẻ ' + mark)
  return mark + value + mark
}
const json = value => q(JSON.stringify(value)) + '::jsonb'
const names = list => list.map(item => q(item.name)).join(', ')

const up = [
  '-- V693: block và element của Bot từ khoá trên Messenger (sinh bằng node scripts/build-v693-sql.cjs; không sửa tay).',
  '-- Chỉ thêm dữ liệu: 2 dòng auto_blocks, 4 dòng auto_elements. Không workflow, không sửa block / element có sẵn. Apply sau V692.',
  '-- Element dùng lại: ' + REUSED.join(', ') + '.',
  '-- Không DDL nên PostgREST không nạp lại schema. Gỡ: migrations/rollback_v693_keyword_bot_blocks.sql.',
  '',
  'BEGIN;',
  "SET LOCAL lock_timeout = '3s';",
  "SET LOCAL statement_timeout = '60s';",
  '',
  'DO $preflight$',
  'DECLARE v_bad text;',
  'BEGIN',
  "  IF EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE name LIKE 'migration_v693\\_%') THEN",
  "    RAISE EXCEPTION 'v693 already recorded in the migration ledger';",
  '  END IF;',
  "  IF NOT EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE name LIKE 'migration_v692\\_keyword\\_bot%') THEN",
  "    RAISE EXCEPTION 'v693 needs migration_v692_keyword_bot';",
  '  END IF;',
  '  SELECT string_agg(name, \', \') INTO v_bad FROM public.auto_blocks WHERE name IN (' + names(BLOCKS) + ');',
  "  IF v_bad IS NOT NULL THEN RAISE EXCEPTION 'v693 blocks already exist: %', v_bad; END IF;",
  '  SELECT string_agg(name, \', \') INTO v_bad FROM public.auto_elements WHERE name IN (' + names(ELEMENTS) + ');',
  "  IF v_bad IS NOT NULL THEN RAISE EXCEPTION 'v693 elements already exist: %', v_bad; END IF;",
  '  SELECT string_agg(n, \', \') INTO v_bad FROM unnest(ARRAY[' + REUSED.map(q).join(', ') + ']) n',
  '  WHERE NOT EXISTS (SELECT 1 FROM public.auto_elements e WHERE e.name = n);',
  "  IF v_bad IS NOT NULL THEN RAISE EXCEPTION 'v693 needs elements: %', v_bad; END IF;",
  'END',
  '$preflight$;',
  '',
  'INSERT INTO public.auto_elements (name, xpath, description, category, is_builtin) VALUES',
  ELEMENTS.map(e => '  (' + [q(e.name), q(e.xpath), q(e.description), "'facebook'", 'true'].join(', ') + ')').join(',\n') + ';',
  '',
  '-- staff_id / organization_id như các block "[engine]" (chủ là quản trị akaBiz).',
  'INSERT INTO public.auto_blocks (name, description, icon, category, kind, code, config_schema, output_schema, default_config, is_builtin, staff_id, organization_id) VALUES',
  BLOCKS.map((b, i) => '  (' + [q(b.name), q(b.description), "'MessageSquare'", "'facebook'", "'js'", dollar(b.code, 'kwbot' + i), json(b.config), json(b.output), "'{}'::jsonb", 'true', '1', '1'].join(', ') + ')').join(',\n') + ';',
  '',
  'DO $postflight$',
  'DECLARE v_bad text;',
  'BEGIN',
  '  SELECT string_agg(t.name, \', \') INTO v_bad FROM (VALUES ' + BLOCKS.map(b => '(' + q(b.name) + ', ' + q(md5(b.code)) + ')').join(', ') + ') AS t(name, code_md5)',
  '  WHERE NOT EXISTS (SELECT 1 FROM public.auto_blocks b WHERE b.name = t.name AND md5(b.code) = t.code_md5);',
  "  IF v_bad IS NOT NULL THEN RAISE EXCEPTION 'v693 postflight blocks: %', v_bad; END IF;",
  'END',
  '$postflight$;',
  '',
  'COMMIT;',
  ''
].join('\n')

const down = [
  '-- Gỡ V693: xoá 2 block và 4 element của Bot từ khoá (không block / workflow nào khác dùng). Bot trên máy đang mở báo "Không mở được Messenger".',
  'BEGIN;',
  "SET LOCAL lock_timeout = '3s';",
  'DELETE FROM public.auto_blocks WHERE name IN (' + names(BLOCKS) + ');',
  'DELETE FROM public.auto_elements WHERE name IN (' + names(ELEMENTS) + ');',
  'COMMIT;',
  ''
].join('\n')

if (require.main === module) {
  fs.writeFileSync(path.join(ROOT, 'migrations/migration_v693_keyword_bot_blocks.sql'), up)
  fs.writeFileSync(path.join(ROOT, 'migrations/rollback_v693_keyword_bot_blocks.sql'), down)
  for (const block of BLOCKS) console.log(block.name, md5(block.code), block.code.length)
}
module.exports = { BLOCKS, ELEMENTS, REUSED, up, down }
