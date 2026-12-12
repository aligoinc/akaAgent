// Offline regression: actual SDK upload/send, runtime and scheduler methods.
// No login, external requests, SQL connection or real Zalo action.
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const vm = require('node:vm')
const { pathToFileURL } = require('node:url')
const ts = require('typescript')
const root = path.resolve(__dirname, '..')
const flush = () => new Promise(resolve => setImmediate(resolve))
async function waitForUploadCallback(ctx) {
  // SDK attachment setup reads real files. A fixed number of setImmediate
  // turns can finish before filesystem I/O under concurrent typecheck/build.
  const deadline = Date.now() + 5000
  while (!ctx.uploadCallbacks.size && Date.now() < deadline) {
    await new Promise(resolve => setTimeout(resolve, 5))
  }
  assert.equal(ctx.uploadCallbacks.size, 1, 'SDK must register the fixture upload callback')
}
function fakeClock() {
  let now = 0
  const tasks = new Set()
  return {
    tasks,
    set(fn, ms) { const task = { fn, at: now + ms, unref() {} }; tasks.add(task); return task },
    clear(task) { tasks.delete(task) },
    async advance(ms) { now += ms; for (const task of [...tasks]) if (task.at <= now) { tasks.delete(task); task.fn() }; await flush() }
  }
}
const clock = fakeClock()
function load(file, imports) {
  const code = ts.transpileModule(fs.readFileSync(path.join(root, file), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 }
  }).outputText
  const exports = {}
  vm.runInNewContext(code, {
    exports, require: imports, Error, Map, Set, WeakMap, AbortController, AbortSignal, Request, Response,
    Buffer, URL, console, process, setImmediate, queueMicrotask,
    setTimeout: (fn, ms) => clock.set(fn, ms), clearTimeout: task => clock.clear(task), setInterval, clearInterval
  }, { filename: file })
  return exports
}
const media = load('src/main/services/campaignMediaExecution.ts', require)
// ZaloRuntimeService.sendMessage đưa zca-js bản chép đuôi ảnh chữ thường (zaloSendablePath, 07/12/2026): hàm thật của campaignMediaSource.
const mediaSource = (() => {
  const out = require('esbuild').buildSync({ entryPoints: [path.join(root, 'src/main/services/campaignMediaSource.ts')], bundle: true,
    write: false, platform: 'node', format: 'cjs', logLevel: 'silent' })
  const mod = { exports: {} }
  new Function('module', 'exports', 'require', out.outputFiles[0].text)(mod, mod.exports, require)
  return { zaloSendablePath: mod.exports.zaloSendablePath, cleanupCampaignMediaTempFiles: mod.exports.cleanupCampaignMediaTempFiles }
})()
const preCall = load('src/main/services/zaloPreCallError.ts', require)
const timeout = () => new media.CampaignMediaTimeoutError(180000)
function harness(file, name, methods, globals) {
  const source = ts.createSourceFile(file, fs.readFileSync(path.join(root, file), 'utf8'), ts.ScriptTarget.Latest, true)
  const cls = source.statements.find(node => ts.isClassDeclaration(node) && node.name?.text === name)
  const body = methods.map(name => {
    const node = cls.members.find(node => ts.isMethodDeclaration(node) && node.name.getText(source) === name)
    assert.ok(node, name); return node.getText(source)
  }).join('\n')
  const code = ts.transpileModule(`class Harness { ${body} }`, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText
  return new Function(...Object.keys(globals), code + '; return Harness')(...Object.values(globals))
}

async function runtimeCases(zca) {
  const sdkRoot = pathToFileURL(path.join(root, 'node_modules/zca-js/dist') + path.sep)
  const { createContext } = await import(new URL('context.js', sdkRoot))
  const { uploadAttachmentFactory } = await import(new URL('apis/uploadAttachment.js', sdkRoot))
  const { sendMessageFactory } = await import(new URL('apis/sendMessage.js', sdkRoot))
  const { encodeAES } = await import(new URL('utils.js', sdkRoot))
  const Runtime = harness('src/main/services/zaloRuntimeService.ts', 'ZaloRuntimeService', [
    'sendMessageToUser', 'sendMessageToGroup', 'sendMessage', 'sendMessageWithZca', 'getCampaignMediaExecution',
    'invalidateAccount', 'clearQrAccountRuntimeCache'
  ], { ...zca, ...media, ...preCall, ...mediaSource, requiresZaloUploadCallback: file => /\.mp4$/.test(file), isZaloWebSupportedAttachment: () => true,
    ZALO_FILE_MESSAGE_SEND_TIMEOUT_MS: 180000, ZALO_MESSAGE_SEND_TIMEOUT_MS: 90000, ZALO_LISTENER_REFRESH_AFTER_MS: 1800000 })
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aka-media-fixture-'))
  const video = path.join(dir, 'video.mp4'); fs.writeFileSync(video, 'offline-video')
  try {
    for (const type of ['user', 'group']) {
      const ctx = createContext()
      Object.assign(ctx, { secretKey: Buffer.alloc(16, 1).toString('base64'), uid: 'fixture', imei: 'fixture',
        userAgent: 'fixture', language: 'vi', settings: { features: { sharefile: {
          max_file: 10, max_size_share_file_v3: 100, restricted_ext_file: [], chunk_size_file: 1024
        } } } })
      let fileId = 0, stopped = 0
      const requests = [], signals = [], proxy = { fixture: true }
      ctx.options.agent = proxy
      const originalFetcher = async (url, options) => {
        requests.push(String(url)); signals.push(options.signal)
        assert.equal(options.agent, proxy, 'keep existing proxy transport options')
        let data
        if (String(url).includes('/asyncfile/upload?')) data = { fileId: String(++fileId) }
        else if (String(url).includes('/asyncfile/msg?')) data = { msgId: 'sent' }
        else throw new Error('Unexpected offline request')
        return Response.json({ error_code: 0, data: encodeAES(ctx.secretKey, JSON.stringify({ error_code: 0, data })) })
      }
      ctx.options.polyfill = originalFetcher
      const api = { getContext: () => ctx,
        zpwServiceMap: { file: ['https://file.test'], chat: ['https://chat.test'], group: ['https://group.test'] } }
      api.uploadAttachment = uploadAttachmentFactory(ctx, api)
      api.sendMessage = sendMessageFactory(ctx, api)
      const runtime = Object.assign(new Runtime(), {
        campaignMediaExecutions: new WeakMap(), ensureApi: async () => api,
        apiCache: new Map([[1, { api }]]), apiLoginInflight: new Map(), verifyInflight: new Map(), accountCacheVersions: new Map(),
        getAccountCacheVersion: () => 0, webRuntime: { invalidateApi() {} }, stopZaloListener: () => { stopped++ },
        supabase: { getAccountForZaloRuntime: async () => ({ flatformType: 'zalo' }) }, ensureZaloListenerReady: async () => {},
        withTimeout: async promise => promise
      })
      const send = () => type === 'user' ? runtime.sendMessageToUser(1, 'recipient', '', [video], true)
        : runtime.sendMessageToGroup(1, 'recipient', '', [video], true)
      const failed = assert.rejects(send(), error => error.code === media.CAMPAIGN_MEDIA_TIMEOUT_CODE)
      await waitForUploadCallback(ctx)
      assert.equal(ctx.uploadCallbacks.size, 1)
      const late = ctx.uploadCallbacks.get('1')
      assert.equal(requests.length, 1)
      await clock.advance(180000); await failed
      assert.equal(ctx.uploadCallbacks.size, 0)
      assert.equal(stopped, 0, 'healthy listener stays open after deadline')
      assert.ok(signals[0].aborted)
      await late({ fileId: '1', fileUrl: 'https://file.test/file1' }); await flush()
      assert.equal(requests.length, 1, 'late file_done must not deliver')
      const next = send()
      await waitForUploadCallback(ctx)
      await ctx.uploadCallbacks.get('2')({ fileId: '2', fileUrl: 'https://file.test/file2' })
      assert.ok((await next).attachment.length)
      assert.equal(requests.length, 3)
      assert.equal(clock.tasks.size, 0)
      // Active invalidation fences SDK continuation and reports uncertainty.
      const cancelled = assert.rejects(send(), error => error.code === 'command_result_unknown')
      await waitForUploadCallback(ctx)
      runtime.invalidateAccount(1); await cancelled
      assert.equal(ctx.uploadCallbacks.size, 0)
      assert.equal(clock.tasks.size, 0)
      // No scope: preserve the original transport/signal for manual requests.
      await ctx.options.polyfill('https://file.test/asyncfile/upload?', { agent: proxy })
      assert.equal(signals.at(-1), undefined)
    }
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }

  // Image and manual/Web paths retain their configured time budgets/scope.
  for (const scenario of ['image', 'manual', 'web', 'stale']) {
    let sends = 0, outerTimeout = 0
    const ctx = { options: { polyfill: async () => new Response('offline') }, uploadCallbacks: new Map() }
    const api = { getContext: () => ctx, sendMessage: () => { sends++; return new Promise(() => {}) } }
    const runtime = Object.assign(new Runtime(), {
      campaignMediaExecutions: new WeakMap(), apiCache: new Map([[1, { api }]]),
      ensureApi: async () => api, ensureZaloListenerReady: async () => {},
      supabase: { getAccountForZaloRuntime: async () => {
        if (scenario === 'stale') runtime.apiCache.clear()
        return { flatformType: 'zalo', isZaloShowWeb: scenario === 'web' }
      } },
      withTimeout: (_promise, ms) => { outerTimeout = ms; return {} }
    })
    const operation = runtime.sendMessageToUser(1, 'fixture', '', ['image.jpg'], scenario !== 'manual')
    if (scenario === 'image') {
      const failed = assert.rejects(operation, error => error.code === media.CAMPAIGN_MEDIA_TIMEOUT_CODE)
      await flush(); await clock.advance(89999)
      assert.equal(clock.tasks.size, 1)
      await clock.advance(1); await failed; assert.equal(sends, 1); assert.equal(outerTimeout, 0)
    } else if (scenario === 'stale') {
      await assert.rejects(operation, error => error.code === 'campaign_runtime_unavailable')
      assert.equal(sends, 0)
    } else {
      await operation; assert.equal(outerTimeout, 90000); assert.equal(sends, 1)
      assert.equal(runtime.campaignMediaExecutions.has(api), false)
    }
  }

  // In-flight HTTP is aborted; already-running callbacks and Promise.all
  // siblings cannot start another request after the scope is closed.
  let calls = 0, resolveLate
  const late = new Promise(resolve => { resolveLate = resolve })
  const execution = new media.CampaignMediaExecution(async (_url, init) => {
    calls++
    return new Promise((_resolve, reject) => init.signal.addEventListener('abort', () => reject(init.signal.reason)))
  })
  const rejected = assert.rejects(execution.run(() => Promise.all([
    execution.fetch('https://fixture.test/upload'),
    late.then(() => execution.fetch('https://fixture.test/deliver'))
  ]), 20), error => error.code === media.CAMPAIGN_MEDIA_TIMEOUT_CODE)
  await flush(); await clock.advance(20); await rejected; resolveLate(); await flush()
  assert.equal(calls, 1)
  let releaseSibling, siblingCalls = 0
  const sibling = new Promise(resolve => { releaseSibling = resolve })
  const ordinary = new media.CampaignMediaExecution(async () => { siblingCalls++; return new Response('offline') })
  const error = Object.assign(new Error('SDK policy failure'), { code: 120 })
  await assert.rejects(ordinary.run(() => Promise.all([
    Promise.reject(error), sibling.then(() => ordinary.fetch('https://fixture.test/deliver'))
  ]), 180000), e => e === error)
  releaseSibling(); await flush(); assert.equal(siblingCalls, 0)
  assert.equal(clock.tasks.size, 0)
}

// Lỗi mạng hoặc HTTP 5xx ở bước tải tệp lên Zalo khi chưa có yêu cầu nào khác tới Zalo: lớp bọc media đánh dấu "chưa gửi" (zca-js chỉ gọi bước gửi
// sau khi tải xong) để cổng engine v2 xếp NET01 (data về hàng đợi) thay vì UNK01. Đã có yêu cầu gửi (chữ đi trước tệp), lỗi ở bước
// gửi tệp, quá giờ, URL không đọc được: không đánh dấu (giữ "không rõ đã tới").
async function uploadNotSentCases(zca) {
  const sdkRoot = pathToFileURL(path.join(root, 'node_modules/zca-js/dist') + path.sep)
  const { createContext } = await import(new URL('context.js', sdkRoot))
  const { uploadAttachmentFactory } = await import(new URL('apis/uploadAttachment.js', sdkRoot))
  const { sendMessageFactory } = await import(new URL('apis/sendMessage.js', sdkRoot))
  const { encodeAES } = await import(new URL('utils.js', sdkRoot))
  const Runtime = harness('src/main/services/zaloRuntimeService.ts', 'ZaloRuntimeService', [
    'sendMessageToUser', 'sendMessageToGroup', 'sendMessage', 'sendMessageWithZca', 'getCampaignMediaExecution'
  ], { ...zca, ...media, ...preCall, ...mediaSource, requiresZaloUploadCallback: file => /\.mp4$/.test(file), isZaloWebSupportedAttachment: () => true,
    ZALO_FILE_MESSAGE_SEND_TIMEOUT_MS: 180000, ZALO_MESSAGE_SEND_TIMEOUT_MS: 90000, ZALO_LISTENER_REFRESH_AFTER_MS: 1800000 })
  const undiciReset = () => Object.assign(new TypeError('fetch failed'), {
    cause: Object.assign(new Error('read ECONNRESET'), { code: 'ECONNRESET', syscall: 'read' }) })
  const nodeFetchReset = url => Object.assign(new Error(`request to ${url} failed, reason: read ECONNRESET`), { code: 'ECONNRESET', type: 'system' })
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aka-media-upload-'))
  const video = path.join(dir, 'video.mp4'); fs.writeFileSync(video, 'offline-video')
  const setup = respond => {
    const ctx = createContext()
    Object.assign(ctx, { secretKey: Buffer.alloc(16, 1).toString('base64'), uid: 'fixture', imei: 'fixture', userAgent: 'fixture', language: 'vi',
      settings: { features: { sharefile: { max_file: 10, max_size_share_file_v3: 100, restricted_ext_file: [], chunk_size_file: 1024 } } } })
    const requests = []
    const ok = data => Response.json({ error_code: 0, data: encodeAES(ctx.secretKey, JSON.stringify({ error_code: 0, data })) })
    ctx.options.polyfill = async url => { requests.push(new URL(String(url)).pathname); return respond(String(url), ok) }
    // Máy chủ như zca-js thật dùng (tt-files-wpa / tt-chat / tt-group …chat.zalo.me).
    const api = { getContext: () => ctx, zpwServiceMap: { file: ['https://tt-files-wpa.chat.zalo.me'],
      chat: ['https://tt-chat2-wpa.chat.zalo.me'], group: ['https://tt-group-wpa.chat.zalo.me'] } }
    api.uploadAttachment = uploadAttachmentFactory(ctx, api)
    api.sendMessage = sendMessageFactory(ctx, api)
    const runtime = Object.assign(new Runtime(), {
      campaignMediaExecutions: new WeakMap(), ensureApi: async () => api, apiCache: new Map([[1, { api }]]),
      supabase: { getAccountForZaloRuntime: async () => ({ flatformType: 'zalo' }) }, ensureZaloListenerReady: async () => {},
      withTimeout: async promise => promise
    })
    return { ctx, runtime, requests }
  }
  const notSent = error => { assert.equal(media.isCampaignMediaUploadNotSent(error), true, `thiếu dấu chưa gửi: ${error?.message}`); return true }
  const unknown = error => { assert.equal(media.isCampaignMediaUploadNotSent(error), false, `không được có dấu: ${error?.message}`); return true }
  try {
    // 1. Tải tệp lên lỗi mạng (undici và node-fetch qua proxy), người dùng và nhóm: chưa có yêu cầu gửi nào → có dấu.
    for (const [type, reset] of [['user', undiciReset], ['user', nodeFetchReset], ['group', undiciReset]]) {
      const t = setup(url => { if (url.includes('/asyncfile/upload?')) throw reset(url); throw new Error(`Unexpected request ${url}`) })
      const send = type === 'user' ? t.runtime.sendMessageToUser(1, 'recipient', '', [video], true)
        : t.runtime.sendMessageToGroup(1, 'recipient', '', [video], true)
      await assert.rejects(send, error => notSent(error) && error.code === (reset === nodeFetchReset ? 'ECONNRESET' : undefined))
      assert.deepEqual(t.requests, [`/api/${type === 'user' ? 'message' : 'group'}/asyncfile/upload`])
    }
    // 2. Chữ kèm video: zca-js gửi chữ trước (yêu cầu gửi tới Zalo), rồi tải tệp lỗi → chữ có thể đã tới, không đánh dấu.
    const textFirst = setup((url, ok) => {
      if (url.includes('/asyncfile/upload?')) throw undiciReset()
      if (url.includes('/asyncfile/')) throw new Error(`Unexpected request ${url}`)
      return ok({ msgId: 'text-1' })
    })
    await assert.rejects(textFirst.runtime.sendMessageToUser(1, 'recipient', 'Chào', [video], true), unknown)
    assert.equal(textFirst.requests.length, 2); assert.equal(textFirst.requests[1], '/api/message/asyncfile/upload')
    assert.notEqual(textFirst.requests[0], '/api/message/asyncfile/upload')
    // 3. Tải tệp xong, bước gửi tệp lỗi mạng → không rõ đã tới, không đánh dấu.
    let fileId = 0
    const sendFails = setup((url, ok) => {
      if (url.includes('/asyncfile/upload?')) return ok({ fileId: String(++fileId) })
      if (url.includes('/asyncfile/msg?')) throw undiciReset()
      throw new Error(`Unexpected request ${url}`)
    })
    const failedSend = assert.rejects(sendFails.runtime.sendMessageToUser(1, 'recipient', '', [video], true), unknown)
    await waitForUploadCallback(sendFails.ctx)
    await sendFails.ctx.uploadCallbacks.get('1')({ fileId: '1', fileUrl: 'https://tt-files-wpa.chat.zalo.me/f1' })
    await failedSend
    assert.deepEqual(sendFails.requests, ['/api/message/asyncfile/upload', '/api/message/asyncfile/msg'])
    // 3b. Máy chủ tệp (hoặc proxy) trả HTTP 5xx cho yêu cầu tải lên: như lỗi mạng ở cùng bước, zca-js ném "Request failed with status code N".
    const httpError = status => new Response('<html>Internal Server Error</html>', { status })
    for (const [type, status] of [['user', 500], ['user', 502], ['group', 503]]) {
      const t = setup(url => { if (url.includes('/asyncfile/upload?')) return httpError(status); throw new Error(`Unexpected request ${url}`) })
      const send = type === 'user' ? t.runtime.sendMessageToUser(1, 'recipient', '', [video], true)
        : t.runtime.sendMessageToGroup(1, 'recipient', '', [video], true)
      await assert.rejects(send, error => notSent(error) && error.message === `Request failed with status code ${status}`)
      assert.deepEqual(t.requests, [`/api/${type === 'user' ? 'message' : 'group'}/asyncfile/upload`])
    }
    // HTTP 4xx lúc tải lên: không đổi. 5xx khi chữ đã đi trước, hoặc ở bước gửi tệp: có thể đã tới, không đánh dấu.
    const forbidden = setup(() => httpError(413))
    await assert.rejects(forbidden.runtime.sendMessageToUser(1, 'recipient', '', [video], true), unknown)
    const textFirstHttp = setup((url, ok) => url.includes('/asyncfile/upload?') ? httpError(500) : ok({ msgId: 'text-2' }))
    await assert.rejects(textFirstHttp.runtime.sendMessageToUser(1, 'recipient', 'Chào', [video], true), unknown)
    assert.equal(textFirstHttp.requests.length, 2)
    let httpFileId = 40
    const sendHttp = setup((url, ok) => url.includes('/asyncfile/upload?') ? ok({ fileId: String(++httpFileId) }) : httpError(500))
    const failedHttpSend = assert.rejects(sendHttp.runtime.sendMessageToUser(1, 'recipient', '', [video], true), unknown)
    await waitForUploadCallback(sendHttp.ctx)
    await sendHttp.ctx.uploadCallbacks.get('41')({ fileId: '41', fileUrl: 'https://tt-files-wpa.chat.zalo.me/f41' })
    await failedHttpSend
    assert.deepEqual(sendHttp.requests, ['/api/message/asyncfile/upload', '/api/message/asyncfile/msg'])
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }

  // 4. Trực tiếp với lớp bọc: tải tệp gốc từ máy chủ khác (không phải Zalo) rồi tải lên lỗi → vẫn có dấu; ảnh (photo_original) và
  // ảnh thu nhỏ (upthumb) cũng là bước tải lên.
  const reset = () => Object.assign(new TypeError('fetch failed'), { cause: { code: 'ECONNRESET' } })
  const direct = new media.CampaignMediaExecution(async input => {
    const url = new URL(String(input))
    if (url.hostname.endsWith('r2.dev')) return new Response('file')
    throw reset()
  })
  await assert.rejects(direct.run(async () => {
    await direct.fetch('https://pub-1.r2.dev/campaign/a.jpg')
    await direct.fetch('https://tt-files-wpa.chat.zalo.me/api/message/photo_original/upload?type=2&params=x')
  }, 180000), notSent)
  await assert.rejects(direct.run(() => direct.fetch('https://tt-files-wpa.chat.zalo.me/api/group/photo_original/upload?type=11'), 180000), notSent)
  await assert.rejects(direct.run(() => direct.fetch('https://tt-files-wpa.chat.zalo.me/api/message/upthumb?params=x'), 180000), notSent)
  // URL không đọc được trước đó: coi như có thể đã gửi → không đánh dấu.
  await assert.rejects(direct.run(async () => {
    await direct.fetch({ notAUrl: true }).catch(() => {})
    await direct.fetch('https://tt-files-wpa.chat.zalo.me/api/message/photo_original/upload?type=2')
  }, 180000), unknown)
  // Lỗi khác sau khi tải lên thành công (không có lỗi tải lên) → không đánh dấu.
  const uploaded = new media.CampaignMediaExecution(async () => new Response('ok'))
  const policy = Object.assign(new Error('Zalo từ chối tệp'), { code: 120 })
  await assert.rejects(uploaded.run(async () => {
    await uploaded.fetch('https://tt-files-wpa.chat.zalo.me/api/message/photo_original/upload?type=2'); throw policy
  }, 180000), error => error === policy && unknown(error))
  // 5. Quá giờ khi đang tải lên (V1, docs/ZALO_VIDEO_SEND_PLAN.md): mã và câu quá giờ của hàng rào giữ nguyên cho bộ chạy cũ, nhưng chưa có
  // yêu cầu gửi nào nên có dấu "chưa gửi" (T1).
  const hanging = new media.CampaignMediaExecution(async (_url, init) =>
    new Promise((_resolve, reject) => init.signal.addEventListener('abort', () => reject(init.signal.reason))))
  const timedOut = assert.rejects(hanging.run(() => hanging.fetch('https://tt-files-wpa.chat.zalo.me/api/message/photo_original/upload?type=2'), 20),
    error => error.code === media.CAMPAIGN_MEDIA_TIMEOUT_CODE && notSent(error))
  await flush(); await clock.advance(20); await timedOut
  assert.equal(clock.tasks.size, 0)
  // 5b. Quá giờ khi yêu cầu gửi đã bắt đầu: không rõ đã tới, không đánh dấu.
  const hangingSend = new media.CampaignMediaExecution(async (url, init) => String(url).includes('/upload')
    ? new Response('ok')
    : new Promise((_resolve, reject) => init.signal.addEventListener('abort', () => reject(init.signal.reason))))
  const sendTimedOut = assert.rejects(hangingSend.run(async () => {
    await hangingSend.fetch('https://tt-files-wpa.chat.zalo.me/api/message/photo_original/upload?type=2')
    await hangingSend.fetch('https://tt-files-wpa.chat.zalo.me/api/message/photo_original/send?type=2')
  }, 20), error => error.code === media.CAMPAIGN_MEDIA_TIMEOUT_CODE && unknown(error))
  await flush(); await flush(); await clock.advance(20); await sendTimedOut
  assert.equal(clock.tasks.size, 0)

  // 6. V3: kết nối nghe đóng khi lượt của engine đang chờ "file_done" (chưa gửi gì) → dừng ngay, mã quá giờ của hàng rào, có dấu "chưa
  // gửi", số đo ghi listenerClosed. Bộ chạy cũ (không truyền tuỳ chọn) không bị cắt: vẫn chờ tới hạn như trước (T10).
  const waiting = (exec, callbacks, fileId) => exec.fetch('https://tt-files-wpa.chat.zalo.me/api/message/asyncfile/upload?type=2')
    .then(() => new Promise(resolve => callbacks.set(fileId, resolve)))
  const v3Callbacks = new Map()
  const v3 = new media.CampaignMediaExecution(async () => new Response('ok'))
  v3.trackUploadCallbacks(v3Callbacks)
  let v3Stats = null
  const v3Run = assert.rejects(v3.run(() => waiting(v3, v3Callbacks, '31'), 180000, { cutOnListenerClose: true, onStats: s => { v3Stats = s } }),
    error => error.code === media.CAMPAIGN_MEDIA_TIMEOUT_CODE && error.name === 'CampaignMediaListenerClosedError' && notSent(error))
  await flush(); await flush()
  assert.equal(v3Callbacks.size, 1)
  v3.noteListenerClosed()
  await v3Run
  assert.equal(v3Callbacks.size, 0, 'chờ file_done đã gỡ trước khi báo lỗi (T2)')
  assert.equal(JSON.stringify([v3Stats.stage, v3Stats.listenerClosed, v3Stats.zaloRequestStarted, v3Stats.uploads]), JSON.stringify(['wait_file_done', true, false, 1]))
  const legacyCallbacks = new Map()
  const legacy = new media.CampaignMediaExecution(async () => new Response('ok'))
  legacy.trackUploadCallbacks(legacyCallbacks)
  let legacySettled = false
  const legacyRun = legacy.run(() => waiting(legacy, legacyCallbacks, '32'), 30).then(() => { legacySettled = true }, error => { legacySettled = error })
  await flush(); await flush()
  legacy.noteListenerClosed()
  await flush()
  assert.equal(legacySettled, false, 'bộ chạy cũ không bị cắt khi kết nối nghe đóng')
  await clock.advance(30); await legacyRun
  assert.equal(legacySettled.code, media.CAMPAIGN_MEDIA_TIMEOUT_CODE)
  // Đã có yêu cầu gửi thì kết nối nghe đóng không cắt (không còn chắc là chưa gửi).
  const sentCallbacks = new Map()
  const sent = new media.CampaignMediaExecution(async url => String(url).includes('/upload') ? new Response('ok')
    : new Promise(() => {}))
  sent.trackUploadCallbacks(sentCallbacks)
  let sentSettled = false
  const sentRun = sent.run(async () => {
    await sent.fetch('https://tt-files-wpa.chat.zalo.me/api/message/asyncfile/upload?type=2')
    const pending = new Promise(resolve => sentCallbacks.set('33', resolve))
    void sent.fetch('https://tt-files-wpa.chat.zalo.me/api/message/asyncfile/msg?type=2')
    return pending
  }, 40, { cutOnListenerClose: true }).then(() => { sentSettled = true }, error => { sentSettled = error })
  await flush(); await flush()
  sent.noteListenerClosed()
  await flush()
  assert.equal(sentSettled, false)
  await clock.advance(40); await sentRun
  assert.equal(media.isCampaignMediaUploadNotSent(sentSettled), false, 'đã có yêu cầu gửi: hết hạn là không rõ')

  // 7. V2: "file_done" đến trước khi zca-js đăng ký chờ (sự kiện nhanh hơn câu trả lời HTTP của mảnh cuối) → giữ lại, phục vụ đúng một
  // lần cho lần chờ cùng fileId của lượt engine; đã phục vụ thì sự kiện cùng fileId không được giữ lại lần nữa (T8).
  const v2Callbacks = new Map()
  const v2 = new media.CampaignMediaExecution(async () => new Response('ok'))
  v2.trackUploadCallbacks(v2Callbacks)
  let v2Stats = null
  const v2Run = v2.run(async () => {
    await v2.fetch('https://tt-files-wpa.chat.zalo.me/api/message/asyncfile/upload?type=2')
    v2.recordFileDone({ fileId: '41', fileUrl: 'https://tt-files-wpa.chat.zalo.me/f41' })
    return new Promise(resolve => v2Callbacks.set('41', resolve))
  }, 180000, { serveEarlyFileDone: true, onStats: s => { v2Stats = s } })
  await flush(); await flush(); await flush()
  assert.equal(JSON.stringify(await v2Run), JSON.stringify({ fileUrl: 'https://tt-files-wpa.chat.zalo.me/f41', fileId: '41' }))
  assert.equal(JSON.stringify([v2Stats.stage, v2Stats.earlyFileDone]), JSON.stringify(['done', 1]))
  const again = v2.run(() => new Promise(resolve => v2Callbacks.set('41', resolve)), 20, { serveEarlyFileDone: true })
  const againResult = assert.rejects(again, error => error.code === media.CAMPAIGN_MEDIA_TIMEOUT_CODE)
  await flush(); await clock.advance(20); await againResult
  // Lượt không bật V2 (bộ chạy cũ) không dùng sự kiện đã giữ: chờ như trước.
  const v2Legacy = new media.CampaignMediaExecution(async () => new Response('ok'))
  const v2LegacyCallbacks = new Map()
  v2Legacy.trackUploadCallbacks(v2LegacyCallbacks)
  v2Legacy.recordFileDone({ fileId: '42', fileUrl: 'u' })
  const v2LegacyRun = assert.rejects(v2Legacy.run(() => new Promise(resolve => v2LegacyCallbacks.set('42', resolve)), 20),
    error => error.code === media.CAMPAIGN_MEDIA_TIMEOUT_CODE)
  await flush(); await clock.advance(20); await v2LegacyRun
  // Sự kiện của lần chờ đã được phục vụ bình thường (listener gọi chờ rồi mới phát upload_attachment) không được giữ lại.
  const normalCallbacks = new Map()
  const normal = new media.CampaignMediaExecution(async () => new Response('ok'))
  normal.trackUploadCallbacks(normalCallbacks)
  const normalRun = normal.run(() => new Promise(resolve => normalCallbacks.set('43', resolve)), 180000, { serveEarlyFileDone: true })
  await flush()
  normalCallbacks.get('43')({ fileId: '43', fileUrl: 'u43' })
  normal.recordFileDone({ fileId: '43', fileUrl: 'u43' })
  await normalRun
  const notReused = assert.rejects(normal.run(() => new Promise(resolve => normalCallbacks.set('43', resolve)), 20, { serveEarlyFileDone: true }),
    error => error.code === media.CAMPAIGN_MEDIA_TIMEOUT_CODE)
  await flush(); await clock.advance(20); await notReused
}

// Lỗi của bước chuẩn bị (ensureApi, đọc lại tài khoản, listener tải tệp) có dấu "trước khi gọi Zalo" (zaloPreCallError) để cổng
// engine v2 xếp "chưa gửi"; lỗi từ chính lệnh gửi Zalo (mã Zalo, quá giờ) KHÔNG được có dấu, nếu không data đã gửi sẽ bị gửi lại.
// Câu, mã và lớp lỗi giữ nguyên cho bộ chạy cũ.
async function preCallCases(zca) {
  const Runtime = harness('src/main/services/zaloRuntimeService.ts', 'ZaloRuntimeService', [
    'ensureApi', 'sendMessageToUser', 'sendMessage', 'sendMessageWithZca'
  ], { ...zca, ...media, ...preCall, ...mediaSource, requiresZaloUploadCallback: file => /\.mp4$/.test(file), isZaloWebSupportedAttachment: () => true,
    ZALO_FILE_MESSAGE_SEND_TIMEOUT_MS: 180000, ZALO_MESSAGE_SEND_TIMEOUT_MS: 90000, ZALO_LISTENER_REFRESH_AFTER_MS: 1800000 })
  const fetchFailed = message => Object.assign(new Error(message), { cause: Object.assign(new TypeError('fetch failed'), { cause: { code: 'ECONNRESET' } }) })
  const make = (overrides = () => ({})) => {
    let sends = 0
    const api = { sendMessage: async () => { sends++; return { message: { msgId: 'm1' }, attachment: [] } } }
    const runtime = Object.assign(new Runtime(), {
      resolveApi: async () => api, ensureZaloListenerReady: async () => {},
      supabase: { getAccountForZaloRuntime: async () => ({ flatformType: 'zalo' }) },
      withTimeout: promise => promise
    }, overrides(api))
    return { runtime, api, sends: () => sends }
  }
  const sendText = runtime => runtime.sendMessageToUser(1, 'recipient', 'Chào', [], false)
  const marked = (expected, check = () => true) => error => {
    assert.equal(preCall.isZaloPreCallError(error), true, `thiếu dấu: ${error?.message}`)
    assert.equal(error.message, expected); return check(error)
  }
  const unmarked = error => { assert.equal(preCall.isZaloPreCallError(error), false, `không được có dấu: ${error?.message}`); return true }

  // ensureApi: đọc tài khoản / phiên từ DB lỗi, chưa có phiên, Zalo từ chối lúc đăng nhập lại bằng phiên (ZaloApiError giữ lớp và mã).
  for (const error of [fetchFailed('Failed to get account Zalo session: TypeError: fetch failed'), new Error('Chưa có session Zalo'),
    new zca.ZaloApiError('Đăng nhập thất bại'), new zca.ZaloApiError('Phiên hết hạn', -1001)]) {
    const t = make(() => ({ resolveApi: async () => { throw error } }))
    await assert.rejects(sendText(t.runtime), marked(error.message, e => e === error && (!(error instanceof zca.ZaloApiError) || e.code === error.code)))
    assert.equal(t.sends(), 0)
  }
  // Đọc lại tài khoản trong sendMessage lỗi / không thấy tài khoản.
  const reread = make(() => ({ supabase: { getAccountForZaloRuntime: async () => { throw fetchFailed('Failed to get account: TypeError: fetch failed') } } }))
  await assert.rejects(sendText(reread.runtime), marked('Failed to get account: TypeError: fetch failed'))
  const missing = make(() => ({ supabase: { getAccountForZaloRuntime: async () => null } }))
  await assert.rejects(sendText(missing.runtime), marked('Không tìm thấy tài khoản Zalo'))
  // Listener tải tệp (video cần upload callback) lỗi: chưa gọi Zalo.
  const listener = make(() => ({ ensureZaloListenerReady: async () => { throw new Error('Không mở được kết nối nhận sự kiện Zalo') } }))
  await assert.rejects(listener.runtime.sendMessageToUser(1, 'recipient', 'Chào', ['/x/video.mp4'], false),
    marked('Không mở được kết nối nhận sự kiện Zalo'))
  assert.deepEqual([reread.sends(), missing.sends(), listener.sends()], [0, 0, 0])

  // Lỗi của chính lệnh gửi: Zalo trả mã, lỗi mạng giữa chừng, quá giờ chờ: không có dấu (không rõ / đã bị từ chối, không gửi lại).
  for (const failure of [new zca.ZaloApiError('Người nhận chặn', 122), Object.assign(new Error('read ECONNRESET'), { code: 'ECONNRESET' })]) {
    const t = make(api => { api.sendMessage = async () => { throw failure }; return {} })
    await assert.rejects(sendText(t.runtime), error => error === failure && unmarked(error))
  }
  const slow = make(() => ({ withTimeout: async () => { throw new Error('Gửi tin nhắn Zalo đến người dùng quá thời gian chờ (90 giây)') } }))
  await assert.rejects(sendText(slow.runtime), unmarked)
  // Thành công vẫn trả nguyên phản hồi.
  const ok = make(() => ({}))
  assert.deepEqual(await sendText(ok.runtime), { message: { msgId: 'm1' }, attachment: [] })
  assert.equal(ok.sends(), 1)
}

function schedulerClass(zca, imports = {}) {
  function Stub() {}
  const placeholders = new Proxy({}, { get: (_, key) => {
    if (key === 'getCurrentUser') return () => ({ staffId: 3, organizationId: 4 })
    if (key === 'getErrorMessage') return error => error?.message || String(error)
    if (key === 'beginCampaignEngagementSend') return () => ({ operationId: 'offline' })
    if (key === 'IPC_EVENTS') return {}
    return Stub
  } })
  return load('src/main/services/campaignScheduler.ts', name => imports[name] ?? (
    name === 'zca-js' ? zca : name === './campaignMediaExecution' ? media
      : ['crypto', 'path', 'fs', 'os'].includes(name) ? require(name) : placeholders)).CampaignScheduler
}
function fixture(Scheduler, { threshold = 4, initial = 0, explicit = null, target = 'desktop', group = true } = {}) {
  let count = initial
  const attempts = [], details = [], updates = [], increments = [], effects = [], forwards = []
  const campaign = { id: 10, status: 'đang chạy', actionId: group ? 'zalo_message_group' : 'zalo_message_friend', extraSettings: {}, name: 'fixture' }
  const account = { id: 20, flatformType: 'zalo', isZaloServer: target === 'server' }
  const policy = { errorCode: 'err_zalo_api_business_failed', errorName: 'Lỗi Zalo', detailStatus: 'thất bại', countsTowardBadTarget: true,
    countsTowardLimit: true, disableActionCodes: [], countConsecutiveErrors: null }
  const db = {
    getZaloErrorPolicyByCode: async code => code === media.CAMPAIGN_MEDIA_TIMEOUT_CODE ? explicit : null,
    getErrorPolicy: async code => code === 'err_undefined' ? { ...policy, errorCode: code, countConsecutiveErrors: threshold, updateStatusCampaign: 'tạm dừng' } : policy,
    createCampaignDetail: async data => { details.push(data); return { ...data, id: details.length } },
    updateCampaignInputData: async (id, patch) => { updates.push({ id, ...patch }) },
    incrementCampaignBadTargetCount: async (_id, input) => { increments.push(input); return { countConsecutiveBadTargets: ++count } },
    resetCampaignBadTargetCount: async () => { count = 0 },
    createZaloApiErrorLog: async () => {}, getCampaign: async () => campaign
  }
  const scheduler = new Scheduler(db, {}, { webContents: { send() {} } }, undefined, undefined, undefined, { runtimeTarget: target })
  scheduler.activeCampaignRunUnits.set(campaign.id, { unstartedInputDataIds: new Set(), externalWorkStarted: false })
  Object.assign(scheduler, {
    logCampaignProgress: async () => {}, logZaloApiError: async () => {}, diagnoseUndefinedErrorWithScreenshot: async () => null,
    updateErrorPolicyCampaign: async (_campaign, patch) => { Object.assign(campaign, patch) },
    updateErrorPolicyAccount: async () => {},
    zaloRuntime: {
      sendMessageToUser: async (_account, thread, _text, _files, scoped) => { assert.equal(scoped, true); attempts.push(Number(thread)); throw timeout() },
      sendMessageToGroup: async (...args) => scheduler.zaloRuntime.sendMessageToUser(...args),
      forwardMessageToUsers: async (_id, ids) => { forwards.push(ids); return { results: ids.map(threadId => ({ threadId, ok: true })) } },
      forwardMessageToGroups: async (...args) => scheduler.zaloRuntime.forwardMessageToUsers(...args)
    }
  })
  const original = scheduler.applyZaloPolicySideEffects.bind(scheduler)
  scheduler.applyZaloPolicySideEffects = async (...args) => { effects.push(args); return original(...args) }
  const rows = n => Array.from({ length: n }, (_, index) => ({ detail: { id: 100 + index }, threadId: String(index), target: { uid: String(index) }, inputData: {} }))
  const run = async (outcomes, text = true) => {
    const batch = rows(outcomes.length)
    scheduler.activeCampaignRunUnits.get(campaign.id).unstartedInputDataIds = new Set(batch.map(item => item.detail.id))
    scheduler.zaloRuntime.sendMessageToUser = async (_id, thread, _message, _files, scoped) => {
      assert.equal(scoped, true); attempts.push(Number(thread))
      if (outcomes[Number(thread)] === 'T') throw timeout()
      return {}
    }
    return scheduler.processZaloShareMessageBatch(account, campaign, batch, [], { code: campaign.actionId, name: 'Nhắn tin' },
      text ? { msg: 'Xin chào', styles: [{ start: 0, len: 8, st: 'b' }] } : '', ['fixture.mp4'], new Map())
  }
  return { scheduler, account, campaign, db, attempts, details, updates, increments, effects, forwards, rows, run, count: () => count }
}
async function schedulerCases(Scheduler) {
  const cases = [
    ['TTTTSS', 4, 0, 4, 4, true], ['TTSS', 2, 0, 2, 2, true], ['TSTTTTSS', 4, 0, 6, 4, true],
    ['STTTTS', 4, 3, 5, 4, true], ['STT', 4, 0, 3, 2, false], ['TTS', 4, 0, 3, 0, false],
    ['TT', 4, 0, 2, 2, false], ['TSS', 4, 3, 1, 4, true]
  ]
  for (const target of ['desktop', 'server']) for (const group of [true, false]) for (const [outcomes, threshold, initial, sent, count, stop] of cases) {
    const f = fixture(Scheduler, { target, group, threshold, initial })
    const result = await f.run(outcomes)
    assert.equal(f.attempts.length, sent, `${target}/${group}/${outcomes}`)
    assert.equal(f.count(), count, outcomes)
    assert.equal(result.stopAfterBatch, stop, outcomes)
    assert.equal(result.pauseAfterBatch, false)
    assert.equal(f.campaign.status, stop ? 'tạm dừng' : 'đang chạy')
    const failedIds = [...outcomes].slice(0, sent).flatMap((outcome, index) => outcome === 'T' ? [100 + index] : [])
    assert.deepEqual(f.increments, failedIds)
    assert.equal(f.details.length, sent)
    for (let i = 0; i < outcomes.length; i++) {
      const status = f.updates.filter(update => update.id === i + 100).at(-1)?.status
      assert.equal(status, i < sent ? 'hoàn thành' : 'chờ xử lý')
    }
    assert.deepEqual([...f.scheduler.activeCampaignRunUnits.get(10).unstartedInputDataIds], f.rows(outcomes.length).slice(sent).map(item => item.detail.id))
    if (stop) assert.equal(f.forwards.length, 0, 'no forward after policy stop')
  }
  for (const detailStatus of [null, 'thất bại']) {
    const f = fixture(Scheduler, { explicit: { errorCode: media.CAMPAIGN_MEDIA_TIMEOUT_CODE, detailStatus,
      countsTowardBadTarget: false, disableActionCodes: [], updateStatusCampaign: 'tạm dừng' } })
    assert.equal((await f.run('TSS')).stopAfterBatch, true)
    assert.equal(f.attempts.length, 1); assert.equal(f.increments.length, 0)
    assert.equal(f.details.length, detailStatus ? 1 : 0)
    assert.equal(f.updates.find(update => update.id === 100).status, 'hoàn thành')
  }
  const noncounting = fixture(Scheduler, { explicit: { detailStatus: 'thất bại', countsTowardBadTarget: false, disableActionCodes: [] } })
  assert.equal((await noncounting.run('TT')).stopAfterBatch, false)
  assert.equal(noncounting.count(), 0)
  // DB failures escape once; the next target remains unstarted.
  for (const name of ['getZaloErrorPolicyByCode', 'createCampaignDetail', 'updateCampaignInputData', 'incrementCampaignBadTargetCount', 'resetCampaignBadTargetCount']) {
    const f = fixture(Scheduler)
    const error = Object.assign(new Error('database response lost'), { code: '08006' })
    f.db[name] = async () => { throw error }
    await assert.rejects(f.run(name === 'resetCampaignBadTargetCount' ? 'STS' : 'TSS'), e => e === error)
    assert.equal(f.attempts.length, name === 'resetCampaignBadTargetCount' ? 2 : 1)
    assert.ok(f.scheduler.activeCampaignRunUnits.get(10).unstartedInputDataIds.has(102))
  }

  // Normal workflow helpers share one input scope. A fenced timeout must not
  // invoke add-friend/tag/alias helpers later, even for a policy-only result.
  for (const detailStatus of [null, 'thất bại']) {
    const f = fixture(Scheduler, { explicit: { detailStatus, countsTowardBadTarget: true, disableActionCodes: [] } })
    let downstream = 0
    f.scheduler.zaloSendFriendMessage = async () => ({ ok: false, zaloTarget: { uid: 'recipient' },
      detail: await f.scheduler.createZaloErrorDetail(f.account, f.campaign, timeout(), 'zalo_message_friend', 'Nhắn tin') })
    for (const method of ['zaloSendPhoneFriendRequest', 'zaloApplyContactTag', 'zaloChangeContactAlias'])
      f.scheduler[method] = async () => { downstream++; return { ok: true } }
    const helpers = f.scheduler.createBlockRuntimeHelpers(f.account, f.campaign, { id: 100 }, null)
    const result = await helpers.zaloSendFriendMessage({})
    assert.equal(result.detail.preventInputRetry, true)
    assert.equal(result.detail.resetInputToPending, false)
    await helpers.zaloSendPhoneFriendRequest({}); await helpers.zaloApplyContactTag({}); await helpers.zaloChangeContactAlias({})
    assert.equal(downstream, 0)
    const next = f.scheduler.createBlockRuntimeHelpers(f.account, f.campaign, { id: 101 }, null)
    await next.zaloSendPhoneFriendRequest({}); assert.equal(downstream, 1)
  }
  // Real message sequencing: rich text succeeds, media times out; keep one
  // failed detail, original timeout diagnostic, existing counter eligibility.
  const f = fixture(Scheduler)
  let steps = 0
  f.scheduler.zaloRuntime.sendMessageToUser = async (_id, _thread, _text, files, scoped) => {
    assert.equal(scoped, true); steps++
    if (files.length) throw timeout()
    return {}
  }
  let failure
  try { await f.scheduler.dispatchZaloMessage(20, 'recipient', false, { msg: 'Hi', styles: [] }, ['fixture.mp4']) } catch (error) { failure = error }
  assert.equal(steps, 2)
  const detail = await f.scheduler.createZaloPartialSendDetail(f.account, f.campaign, failure, 'zalo_message_friend', 'Nhắn tin', {})
  assert.equal(detail.status, 'thất bại'); assert.equal(detail.countsTowardBadTarget, true)
  assert.equal(detail.preventInputRetry, true); assert.equal(detail.stopRemainingActions, true)
  assert.match(detail.log, /kết quả gửi chưa xác định/)
  f.scheduler.pushZaloDetailToExternalSmsIfNeeded = async () => {}
  const lookup = { actionCode: 'zalo_find_phone_user', actionName: 'Tìm SĐT', status: 'thành công', createDetail: true, countsTowardBadTarget: true }
  const summary = await f.scheduler.logZaloMessagePhoneMilestones(f.campaign, { id: 100 }, 20, [
    { blockName: 'zalo_find_phone_user', nodeId: 'lookup', output: { detail: lookup } },
    { blockName: 'zalo_send_message', nodeId: 'send', output: { detail } }
  ])
  assert.equal(summary.hasSuccess, true)
  assert.equal(summary.hasHardFailure, true, 'successful lookup must not erase the timed-out media')
  assert.equal(summary.preventInputRetry, true)
  assert.equal(Boolean(summary.resetInputToPending), false)
  assert.match(summary.inputCompletionNote, /kết quả gửi chưa xác định/)
}

async function sharePolicyStopCases(Scheduler) {
  for (const target of ['desktop', 'server']) for (const group of [true, false]) {
    for (const stopReason of ['threshold', 'media-policy']) {
      const f = fixture(Scheduler, { target, group, initial: stopReason === 'threshold' ? 3 : 0 })
      const earlierPolicy = { errorCode: 'earlier_media_error', detailStatus: 'thất bại', countsTowardBadTarget: true,
        disableActionCodes: [], updateStatusCampaign: 'chờ xử lý', notiCampaign: 'Earlier media policy' }
      const mediaPolicy = { ...earlierPolicy, errorCode: media.CAMPAIGN_MEDIA_TIMEOUT_CODE,
        countsTowardBadTarget: false, updateStatusCampaign: 'tạm dừng', notiCampaign: 'Media stop policy' }
      f.db.getZaloErrorPolicyByCode = async code => code === 'OTHER' ? earlierPolicy
        : code === media.CAMPAIGN_MEDIA_TIMEOUT_CODE && stopReason === 'media-policy' ? mediaPolicy : null
      f.scheduler.zaloRuntime.sendMessageToUser = async (_id, thread) => {
        f.attempts.push(Number(thread))
        if (thread === '0') throw Object.assign(new Error('earlier media error'), { code: 'OTHER' })
        throw timeout()
      }
      const batch = f.rows(3)
      f.scheduler.activeCampaignRunUnits.get(10).unstartedInputDataIds = new Set(batch.map(item => item.detail.id))
      const result = await f.scheduler.processZaloShareMessageBatch(f.account, f.campaign, batch, [],
        { code: f.campaign.actionId, name: 'Nhắn tin' }, 'content', ['fixture.mp4'], new Map())
      assert.equal(f.campaign.status, 'tạm dừng', `${target}/${group}/${stopReason}: summary must preserve the media stop`)
      assert.equal(result.stopAfterBatch, true)
      assert.equal(result.stopNote, f.campaign.note)
      assert.match(result.stopNote, stopReason === 'threshold' ? /Dừng sau 4/ : /Media stop policy/)
      assert.equal(f.count(), stopReason === 'threshold' ? 4 : 0)
      assert.deepEqual(f.increments, stopReason === 'threshold' ? [101] : [])
      assert.equal(f.effects.length, 1, 'summary must not apply the earlier policy after a media stop')
      assert.deepEqual(f.attempts, [0, 1])
      assert.equal(f.forwards.length, 0)
      assert.equal(f.details.length, 2, 'both attempted failures still have details')
      assert.equal(f.updates.find(update => update.id === 102).status, 'chờ xử lý')
      assert.deepEqual([...f.scheduler.activeCampaignRunUnits.get(10).unstartedInputDataIds], [102])
    }

    for (const hasMedia of [false, true]) {
      const f = fixture(Scheduler, { target, group, initial: 2 })
      const immediatePolicy = { errorCode: 'err_zalo_message_too_long', detailStatus: 'thất bại', countsTowardBadTarget: true,
        disableActionCodes: [], updateStatusCampaign: 'tạm dừng', notiCampaign: 'Nội dung quá dài' }
      f.db.getZaloErrorPolicyByCode = async code => code === '118' ? immediatePolicy : null
      f.scheduler.zaloRuntime.sendMessageToUser = async (_id, thread) => {
        f.attempts.push(Number(thread))
        throw Object.assign(new Error('ordinary media error'), { code: thread === '0' ? '118' : '114' })
      }
      f.scheduler.zaloRuntime.forwardMessageToUsers = async (_id, ids) => ({ results: ids.map((threadId, i) => ({
        threadId, ok: false, errorCode: i === 0 ? '118' : '114'
      })) })
      const result = await f.scheduler.processZaloShareMessageBatch(f.account, f.campaign, f.rows(2), [],
        { code: f.campaign.actionId, name: 'Nhắn tin' }, 'content', hasMedia ? ['fixture.mp4'] : [], new Map())
      assert.deepEqual(f.increments, [100, 101], `${target}/${group}/${hasMedia}: preserve ordinary batch counting`)
      assert.equal(f.count(), 4)
      assert.equal(f.campaign.status, 'tạm dừng')
      assert.match(result.stopNote, /Dừng sau 4/)
      assert.equal(result.stopAfterBatch, true)
      assert.equal(f.effects.length, 1, 'ordinary batch still applies one immediate policy')
      assert.equal(f.details.length, 2)
    }

    // A timeout below the threshold must not suppress later ordinary failures.
    const f = fixture(Scheduler, { target, group, initial: 2 })
    f.scheduler.zaloRuntime.sendMessageToUser = async (_id, thread) => {
      if (thread === '0') throw timeout()
      throw Object.assign(new Error('ordinary media error'), { code: '114' })
    }
    const result = await f.scheduler.processZaloShareMessageBatch(f.account, f.campaign, f.rows(2), [],
      { code: f.campaign.actionId, name: 'Nhắn tin' }, 'content', ['fixture.mp4'], new Map())
    assert.deepEqual(f.increments, [100, 101], 'count timeout once and keep the remaining eligible failure')
    assert.equal(f.count(), 4)
    assert.equal(result.stopAfterBatch, true)
  }
}

async function main() {
  const zca = await import('zca-js')
  await runtimeCases(zca)
  await uploadNotSentCases(zca)
  await preCallCases(zca)
  const Scheduler = schedulerClass(zca)
  await schedulerCases(Scheduler)
  await sharePolicyStopCases(Scheduler)
  console.log('PASS: Desktop/Server media deadlines, real SDK late file_done fence, proxy transport, next send, invalidation, upload network failure and timeout before any send marked not-sent (text-first, send-step, timeout after send and unreadable URL unmarked), V3 listener-close cut (engine only), V2 early file_done (single use, engine only), pre-call error marking (prepare marked, Zalo send errors unmarked), share thresholds/order/policy/DB failures, 20 share stop-policy regressions, normal downstream skip and partial rich text')
}
module.exports = { schedulerClass, fixture, timeout, media }
if (require.main === module) main().catch(error => { console.error(error); process.exitCode = 1 })
