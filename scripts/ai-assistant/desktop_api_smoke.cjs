#!/usr/bin/env node
// Trợ lý aka trên Desktop, phía tiến trình chính: gắn token, đọc hộp lỗi của API Web, vé tải tệp dùng một lần.
// Chạy: node scripts/ai-assistant/desktop_api_smoke.cjs (fetch giả, không kết nối mạng)
'use strict'
const path = require('node:path')
const assert = require('node:assert/strict')
const esbuild = require('esbuild')

const out = esbuild.buildSync({ entryPoints: [path.join(__dirname, '../../src/main/services/aiAssistantApi.ts')], bundle: true, write: false, platform: 'node', format: 'cjs', logLevel: 'silent' })
const mod = { exports: {} }
new Function('module', 'exports', 'require', out.outputFiles[0].text)(mod, mod.exports, require)
const { callAiAssistantApi, uploadAiAssistantAttachment, AiAssistantUploadTickets } = mod.exports

const json = (status, body, headers = {}) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } })
let passed = 0
const ok = name => { passed += 1; console.log(`PASS ${name}`) }

async function main() {
  const seen = []
  const deps = (respond) => ({ url: 'https://api.test/api/aka-agent/desktop/v1', token: async () => 'tok-1',
    fetch: async (url, init) => { seen.push({ url, init }); return respond(url, init) } })

  let result = await callAiAssistantApi(deps(() => json(200, { status: 1, errorCode: 0, message: 'ok', data: { items: [] } })), { method: 'GET', path: '/ai-assistant/stream?limit=30' })
  assert.deepEqual(result, { ok: true, data: { items: [] } })
  assert.equal(seen[0].url, 'https://api.test/api/aka-agent/desktop/v1/ai-assistant/stream?limit=30')
  assert.equal(seen[0].init.headers.Authorization, 'Bearer tok-1')
  assert.equal(seen[0].init.redirect, 'error')
  ok('gắn token, mở hộp data')

  result = await callAiAssistantApi(deps(() => json(403, { status: -1, errorCode: 'ai_assistant_disabled', message: 'Trợ lý đang tắt.' }, { 'x-akaagent-error-code': 'ai_assistant_disabled' })), { method: 'POST', path: '/ai-assistant/turn', body: { text: 'x' } })
  assert.deepEqual(result, { ok: false, status: 403, code: 'ai_assistant_disabled', message: 'Trợ lý đang tắt.' })
  ok('mã lỗi lấy từ header của API Web')

  result = await callAiAssistantApi(deps(() => new Response('Not Found', { status: 404 })), { method: 'GET', path: '/ai-assistant/stream' })
  assert.equal(result.code, 'ai_assistant_not_ready')
  ok('API cũ chưa có đường Desktop: ai_assistant_not_ready')

  result = await callAiAssistantApi(deps(() => json(500, { code: 'DROP TABLE x;', message: 'x'.repeat(900) })), { method: 'GET', path: '/ai-assistant/stream' })
  assert.equal(result.code, 'ai_assistant_unavailable')
  assert.ok(result.message.length < 600)
  ok('mã / câu lạ của máy chủ không đi thẳng ra giao diện')

  result = await callAiAssistantApi({ url: 'https://api.test', token: async () => { throw new Error('no session') }, fetch: async () => { throw new Error('unreachable') } }, { method: 'GET', path: '/x' })
  assert.deepEqual({ ok: result.ok, status: result.status, code: result.code }, { ok: false, status: 0, code: 'ai_assistant_unavailable' })
  ok('chưa có phiên: không gọi mạng')

  // Vé tải tệp: chỉ địa chỉ máy chủ vừa cấp, mỗi vé một lần, hết hạn 30 phút.
  let now = 1_000_000
  const tickets = new AiAssistantUploadTickets(() => now)
  await callAiAssistantApi(deps(() => json(200, { data: { items: [{ upload: { url: 'https://store.test/a?sig=1' } }, { upload: { url: 'http://insecure.test/b' } }] } })),
    { method: 'POST', path: '/ai-assistant/attachments', body: {} }, tickets)
  const puts = []
  const upDeps = { fetch: async (url, init) => { puts.push({ url, init }); return new Response(null, { status: 200 }) } }
  const bytes = new Uint8Array([1, 2, 3])
  assert.equal((await uploadAiAssistantAttachment(upDeps, { url: 'https://evil.test/x', bytes }, tickets)).ok, false)
  assert.equal((await uploadAiAssistantAttachment(upDeps, { url: 'http://insecure.test/b', bytes }, tickets)).ok, false)
  assert.equal(puts.length, 0, 'địa chỉ lạ / http không gửi gì')
  const first = await uploadAiAssistantAttachment(upDeps, { url: 'https://store.test/a?sig=1', bytes, headers: { 'Content-Type': 'image/png', 'Bad\nHeader': 'x', 'X-Inject': 'a\r\nb' } }, tickets)
  assert.equal(first.ok, true)
  assert.deepEqual(puts[0].init.headers, { 'Content-Type': 'image/png' })
  assert.equal(puts[0].init.method, 'PUT')
  assert.equal((await uploadAiAssistantAttachment(upDeps, { url: 'https://store.test/a?sig=1', bytes }, tickets)).ok, false, 'vé dùng một lần')
  await callAiAssistantApi(deps(() => json(200, { data: { items: [{ upload: { url: 'https://store.test/c' } }] } })), { method: 'POST', path: '/ai-assistant/attachments', body: {} }, tickets)
  now += 31 * 60_000
  assert.equal((await uploadAiAssistantAttachment(upDeps, { url: 'https://store.test/c', bytes }, tickets)).ok, false, 'vé hết hạn')
  assert.equal((await uploadAiAssistantAttachment(upDeps, { url: 'https://store.test/a?sig=1', bytes: new Uint8Array(0) }, tickets)).ok, false)
  ok('vé tải tệp: đúng địa chỉ máy chủ cấp, một lần, có hạn, lọc header')
  console.log(`\n${passed} PASS`)
}
main().catch(error => { console.error(error); process.exit(1) })
