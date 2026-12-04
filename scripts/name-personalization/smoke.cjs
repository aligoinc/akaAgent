// Bộ ca tách tên + điền biến Tên / Họ / Tên đệm. Chạy: node scripts/name-personalization/smoke.cjs
'use strict'
const path = require('node:path')
const fs = require('node:fs')
const esbuild = require('esbuild')
const ROOT = path.resolve(__dirname, '../..')
const load = file => {
  const out = esbuild.buildSync({ entryPoints: [path.join(ROOT, file)], bundle: true, write: false, format: 'cjs', platform: 'node' })
  const mod = { exports: {} }
  new Function('module', 'exports', 'require', out.outputFiles[0].text)(mod, mod.exports, require)
  return mod.exports
}
const { splitPersonName } = load('src/shared/personName.ts')
const tpl = load('src/shared/campaignContentTemplate.ts')
let fail = 0
const check = (name, ok, detail) => { if (!ok) { fail++; console.error('FAIL', name, detail || '') } }
const cases = JSON.parse(fs.readFileSync(path.join(__dirname, 'cases.json'), 'utf8'))
for (const [raw, first, middle, last] of cases) {
  const got = splitPersonName(raw)
  check(`tách "${raw}"`, got.first === first && got.middle === middle && got.last === last, JSON.stringify(got))
}
const render = (template, input, target, nameSource) => tpl.renderCampaignTemplateText(template, input, target, new Date('2026-12-04T03:00:00Z'), {
  spin: t => t, phone: (...v) => String(v.find(Boolean) || ''), nameSource
})
const t1 = 'Chào anh #{FIRST_NAME}, họ #{LAST_NAME} #{MIDDLE_NAME} #{FIRST_NAME}.'
check('UID ưu tiên tên Zalo thật', render(t1, { name: 'Tên Trong File', uid: '87263541' }, { originalName: 'Nguyễn Văn An', displayName: 'Khách quen' })
  === 'Chào anh An, họ Nguyễn Văn An.')
check('SĐT ưu tiên tên trong file', render(t1, { name: 'Trần Thị Bích' }, { originalName: 'Nguyễn Văn An' }, 'input_first')
  === 'Chào anh Bích, họ Trần Thị Bích.')
check('bỏ dấu cách khi trống', render('Chào anh #{MIDDLE_NAME} #{FIRST_NAME}!', {}, { originalName: 'Lan Trần' }) === 'Chào anh Lan!')
check('bỏ UID làm tên', render('Hi #{FIRST_NAME}', { name: '' }, { originalName: '', displayName: '8726354162738495' }) === 'Hi')
check('tên rỗng', render('Chào #{FIRST_NAME}, ạ', {}, {}) === 'Chào, ạ')
check('biến cũ giữ nguyên', render('#{FULL_NAME}|#{ORIGINAL_NAME}|#{INPUT_FULLNAME}', { name: 'A B' }, { displayName: 'X', originalName: 'Y' }) === 'X|Y|A B')
check('hasCampaignNameTokens', tpl.hasCampaignNameTokens({ a: ['x #{LAST_NAME}'] }) && !tpl.hasCampaignNameTokens('#{FULL_NAME}'))
const syntax = load('src/shared/contentSyntax.ts')
const codes = (text, options) => syntax.analyzeContentSyntax(text, options).issues.map(i => `${i.code}:${i.severity}`)
check('Zalo 1-1 nhận biến mới', codes('Chào #{FIRST_NAME} #{LAST_NAME} #{MIDDLE_NAME}', { channel: 'zalo' }).length === 0)
check('nhắn group chặn biến mới', codes('Chào #{FIRST_NAME}', { channel: 'zalo', audience: 'group' }).includes('token_unsupported_here:block'))
check('chia sẻ chặn biến mới', codes('Chào #{FIRST_NAME}', { channel: 'zalo', audience: 'share' }).includes('token_unsupported_here:block'))
check('Facebook nhận biến mới', codes('Chào #{FIRST_NAME}', { channel: 'facebook' }).length === 0)
check('email / SMS nhận biến mới', codes('Chào #{FIRST_NAME}', { channel: 'email' }).length === 0 && codes('Chào #{LAST_NAME}', { channel: 'sms' }).length === 0)
check('viết sai gợi ý biến mới', codes('Chào #{first_name}', { channel: 'zalo' }).some(c => c.startsWith('token_')))
console.log(fail ? `${fail} ca hỏng` : `Đạt ${cases.length} ca tách tên + 7 ca điền biến + 6 ca kiểm cú pháp`)
process.exit(fail ? 1 : 0)
