#!/usr/bin/env node
// Trợ lý aka trên Desktop: hợp đồng chép nguyên văn từ akaAgentWebApp (packages/control-api/src) phải trùng từng byte,
// danh sách đường API main cho đi qua và bảng đường dẫn → màn Desktop chạy đúng.
// Chạy: WEBAPP_REPO=<checkout akaAgentWebApp> node scripts/ai-assistant/contract_smoke.cjs
'use strict'
const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')
const assert = require('node:assert/strict')
const esbuild = require('esbuild')

const repo = path.resolve(__dirname, '../..')
const webapp = path.resolve(process.env.WEBAPP_REPO || path.join(repo, '../akaAgentWebApp'))
const COPIES = [
  'aiAssistant.ts', 'aiAssistantAgents.ts', 'aiAssistantAnswerActions.ts', 'aiAssistantAttachments.ts',
  'aiAssistantBusinessProfile.ts', 'aiAssistantForm.ts', 'aiAssistantProactive.ts', 'aiAssistantSalesMorning.ts', 'aiAssistantStream.ts',
  // Lời mời "akaBiz đã có trên iPhone" (thẻ cạnh nút Trợ lý aka, mục menu, thẻ trên trang Thông báo).
  'iosAppPromo.ts'
]
let passed = 0
const ok = (name) => { passed += 1; console.log(`PASS ${name}`) }
const md5 = (file) => crypto.createHash('md5').update(fs.readFileSync(file)).digest('hex')

for (const name of COPIES) {
  const ours = path.join(repo, 'src/shared', name)
  const theirs = path.join(webapp, 'packages/control-api/src', name)
  assert.ok(fs.existsSync(theirs), `không thấy ${theirs} (đặt WEBAPP_REPO)`)
  assert.equal(md5(ours), md5(theirs), `${name} lệch bản WebApp: chép lại từ packages/control-api/src`)
  ok(`chép nguyên văn ${name}`)
}

function load(entry) {
  const out = esbuild.buildSync({ entryPoints: [entry], bundle: true, write: false, platform: 'node', format: 'cjs', logLevel: 'silent' })
  const module = { exports: {} }
  new Function('module', 'exports', 'require', out.outputFiles[0].text)(module, module.exports, require)
  return module.exports
}

const desktop = load(path.join(repo, 'src/shared/aiAssistantDesktop.ts'))
const accepted = [
  ['GET', '/ai-assistant/stream?limit=30&notices=1'], ['POST', '/ai-assistant/turn'],
  ['POST', '/ai-assistant/sync'], ['POST', '/ai-assistant/read'], ['POST', '/ai-assistant/attachments'],
  ['POST', '/ai-assistant/attachments/12/complete'], ['POST', '/ai-assistant/agent-sessions/5/close'],
  ['POST', '/ai-assistant/works/9/cancel'], ['POST', '/ai-assistant/works/9/rating'], ['GET', '/ai-assistant/business-profile'],
  ['GET', '/ai-schedules'], ['GET', '/ai-schedules/3/runs']
]
for (const [method, url] of accepted) {
  assert.equal(desktop.isAiAssistantDesktopRequest({ method, path: url }), true, `${method} ${url} phải được cho qua`)
}
ok(`cho qua ${accepted.length} đường API của Trợ lý`)
const refused = [
  ['GET', '/campaigns'], ['POST', '/ai-assistant/../campaigns'], ['GET', 'https://evil.example/ai-assistant/stream'],
  ['GET', '//evil.example/ai-assistant/stream'], ['POST', '/ai-assistant/turn\n'], ['DELETE', '/accounts/1'], ['GET', ''],
  ['GET', '/ai-assistant/commands']
]
for (const [method, url] of refused) {
  assert.equal(desktop.isAiAssistantDesktopRequest({ method, path: url }), false, `${method} ${JSON.stringify(url)} phải bị chặn`)
}
ok(`chặn ${refused.length} đường ngoài danh sách`)

const { assistantDesktopRoute } = load(path.join(repo, 'src/renderer/src/components/AkaAssistant/desktopRoutes.ts'))
const routes = [
  ['/campaigns?campaign=42', { kind: 'campaign', id: 42 }],
  ['/campaigns', { kind: 'campaigns' }],
  ['/campaigns?campaign=abc', { kind: 'campaigns' }],
  ['/accounts?accountId=7', { kind: 'account', id: 7 }],
  ['/data-groups?groupId=5', { kind: 'dataGroup', id: 5 }],
  ['/data-groups', { kind: 'dataGroup', id: null }],
  ['/notifications/99', { kind: 'notification', id: 99 }],
  ['/campaigns/new/facebook', { kind: 'newCampaign' }],
  ['/campaigns/new/agent', { kind: 'newCampaign' }],
  ['/facebook-messages', { kind: 'facebookMessages' }],
  ['/settings?menu=emailNotifications', { kind: 'emailNotifications' }],
  ['/media', { kind: 'media' }],
  ['https://chat.akabiz.biz/c/AbC_12-x', { kind: 'chat', conversationId: 'AbC_12-x' }],
  ['/campaigns/drafts/77', { kind: 'external', url: 'https://agent.akabiz.net/campaigns/drafts/77' }],
  ['https://agent.akabiz.net/campaigns?campaign=3', { kind: 'campaign', id: 3 }],
  ['https://youtube.com/watch?v=x', { kind: 'external', url: 'https://youtube.com/watch?v=x' }]
]
for (const [input, expected] of routes) assert.deepEqual(assistantDesktopRoute(input), expected, input)
for (const bad of ['', '   ', 'javascript:alert(1)', 'http://evil.example/x', 'file:///etc/passwd']) {
  assert.equal(assistantDesktopRoute(bad), null, `${JSON.stringify(bad)} phải bị bỏ`)
}
ok(`đường dẫn → màn Desktop (${routes.length} ca + 5 ca bỏ)`)
console.log(`\n${passed} PASS`)
