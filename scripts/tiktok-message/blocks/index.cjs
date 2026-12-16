// Ghép khối cho SQL và smoke. Chỉ bộ chạy Desktop đọc code từ DB.
'use strict'
const { readFileSync } = require('node:fs')
const { join } = require('node:path')
const { createHash } = require('node:crypto')

const session = ['tiktok_captcha', 'TiktokDmChallengeTitle', 'TiktokDmErrorPage']
const chat = [...session, 'TiktokDmTextbox', 'TiktokDmSuspendedNotice', 'TiktokDmCannotMessageNotice', 'TiktokDmMediaSendButton']
const delivery = [...chat, 'TiktokDmBlockedNotice', 'TiktokDmRateLimitedNotice']

const ELEMENTS = [
  {
    name: 'TiktokDmChallengeTitle',
    xpath: "//title[contains(translate(., 'ABCDEFGHIJKLMNOPQRSTUVWXYZ', 'abcdefghijklmnopqrstuvwxyz'), 'captcha') or contains(., 'Xác minh để tiếp tục') or contains(., 'Verify to continue')]",
    description: 'TikTok - Nhắn tin, tiêu đề trang yêu cầu xác minh'
  },
  {
    name: 'TiktokDmErrorPage',
    xpath: "//button[normalize-space(.)='Thử lại' or normalize-space(.)='Làm mới' or normalize-space(.)='Try again' or normalize-space(.)='Refresh'][ancestor::body[contains(., 'Something went wrong') or contains(., 'Đã xảy ra lỗi') or contains(., 'Có lỗi xảy ra')]]",
    description: 'TikTok - Nhắn tin, trang lỗi có nút thử lại'
  },
  {
    name: 'TiktokDmRateLimitedNotice',
    // Câu tạm trong lúc chờ thử nhắn người lạ. Chỉ nhận cảnh báo từ TikTok, bỏ qua chữ trong tin của khách.
    xpath: "//*[@data-e2e='dm-warning' or @role='alert' or @role='status' or @data-e2e='toast-message'][contains(., 'gửi tin nhắn quá nhanh') or contains(., 'gửi quá nhiều tin nhắn') or contains(., 'giới hạn gửi tin nhắn') or contains(., 'sending messages too fast') or contains(., 'sending messages too quickly') or contains(., 'sent too many messages')]",
    description: 'TikTok - Nhắn tin, cảnh báo gửi quá nhanh hoặc đã đạt giới hạn gửi tin (chờ xác nhận câu thực tế)'
  }
]

const read = file => readFileSync(join(__dirname, file), 'utf8')
const block = (file, icon, description, names, parts) => {
  const page = read('common.page.js') + (file === 'resolve' ? read('resolve.page.js')
    : read('chat.page.js') + (file === 'images' ? read('send-media.page.js') : '') + 'return view\n')
  const code = [
    '// Sinh từ scripts/tiktok-message/blocks/' + file + '.block.js và các đoạn dùng chung.',
    'const sel = {}',
    'for (const name of ' + JSON.stringify(names) + ') sel[name] = await helpers.element(name)',
    'const readPage = ' + JSON.stringify(page),
    ...parts.map(read), read(file + '.block.js')
  ].join('\n')
  const md5 = createHash('md5').update(code).digest('hex')
  return { name: '[engine] tiktok_dm_' + file, file, icon, description, code, md5 }
}

const media = [...delivery, 'TiktokDmMediaButton']
const REUSED = media.filter(name => !ELEMENTS.some(el => el.name === name))
const BLOCKS = [
  block('resolve', 'User', 'Đọc người nhận tin nhắn từ trang tài khoản hoặc chủ video TikTok.', session, ['open-ready.js']),
  block('open', 'MessageSquare', 'Mở đoạn chat TikTok bằng mã người nhận và kiểm tra ô nhập.', chat, ['open-ready.js']),
  block('type', 'MessageSquare', 'Gõ và kiểm tra tin nhắn TikTok trong ô nhập, chưa gửi.', chat, ['guard.js']),
  block('submit', 'Send', 'Gửi chữ đã gõ và kiểm tra tin mới của mình trên TikTok.', delivery, ['guard.js', 'confirm.js']),
  block('images', 'Image', 'Chọn ảnh, gửi và kiểm tra tin ảnh trong đoạn chat TikTok.', media, ['guard.js', 'confirm.js'])
]
module.exports = { BLOCKS, ELEMENTS, REUSED }
