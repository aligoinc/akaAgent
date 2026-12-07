#!/usr/bin/env node
// Ảnh đuôi viết hoa (.JPG, .PNG…) kèm chữ đi chung một tin như .jpg (anh chốt 07/12/2026, docs/ZALO_VIDEO_SEND_PLAN.md mục 9.3).
// zca-js 2.1.2 tải ảnh lên theo đuôi đã viết thường nhưng chỉ ghép chữ làm chú thích khi đuôi viết thường đúng jpg / jpeg / png / webp
// (sendMessage.js:433), nên đường gửi Zalo của Desktop / App Server đưa zca-js bản chép đuôi chữ thường (zaloSendablePath):
//   * cổng engine (desktopZaloPort.prepareMedia) chép trước khi lõi lập kế hoạch, để lõi và zca-js cùng thấy "ghép được chú thích";
//   * ZaloRuntimeService.sendMessage chép cho bộ chạy cũ, xoá bản chép khi lời gọi zca-js xong (chưa gọi thì xoá khi thoát hàm);
//   * resolveCampaignMediaSource (dùng chung cho tệp đính kèm email, Facebook) giữ nguyên tệp gốc: người nhận email thấy tên gốc;
//   * tệp tải từ kho: getMediaDownloadExtension trả đuôi ảnh viết thường (tên tạm `campaign-media-…`, không ai thấy tên gốc).
// Bài kiểm chạy mã thật (campaignMediaSource.ts, các hàm gửi của zaloRuntimeService.ts, lõi engine media.ts) và luật đọc đuôi thật của zca-js.
// Chạy: node scripts/zalo-photo-extension-smoke.cjs
'use strict'
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const http = require('node:http')
const { pathToFileURL } = require('node:url')
const esbuild = require('esbuild')
const ts = require('typescript')

const ROOT = path.resolve(__dirname, '..')
let passed = 0
const pass = name => { passed++; console.log(`PASS ${name}`) }

async function load(entry) {
  const out = await esbuild.build({ entryPoints: [entry], bundle: true, write: false, platform: 'node', format: 'cjs', target: 'node18',
    logLevel: 'silent', external: ['zca-js'] })
  const mod = { exports: {} }
  new Function('module', 'exports', 'require', out.outputFiles[0].text)(mod, mod.exports, require)
  return mod.exports
}

// Các hàm gửi thật của ZaloRuntimeService (như scripts/zalo-video-fuzz/send-sim.cjs).
function harness(file, name, methods, globals) {
  const source = ts.createSourceFile(file, fs.readFileSync(path.join(ROOT, file), 'utf8'), ts.ScriptTarget.Latest, true)
  const cls = source.statements.find(node => ts.isClassDeclaration(node) && node.name?.text === name)
  const body = methods.map(m => {
    const node = cls.members.find(n => ts.isMethodDeclaration(n) && n.name.getText(source) === m)
    if (!node) throw new Error(m)
    return node.getText(source)
  }).join('\n')
  const code = ts.transpileModule(`class Harness { ${body} }`, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText
  return new Function(...Object.keys(globals), code + '; return Harness')(...Object.values(globals))
}

async function main() {
  const S = await load(path.join(ROOT, 'src/main/services/campaignMediaSource.ts'))
  const E = await load(path.join(ROOT, 'packages/campaign-engine/src/zalo/media.ts'))
  const media = await load(path.join(ROOT, 'src/main/services/campaignMediaExecution.ts'))
  const preCall = await load(path.join(ROOT, 'src/main/services/zaloPreCallError.ts'))
  const sdk = pathToFileURL(path.join(ROOT, 'node_modules/zca-js/dist') + path.sep)
  const zca = await import(new URL('index.js', sdk))
  const zcaUtils = await import(new URL('utils.js', sdk))
  // zca-js sendMessage.js:431-433: chữ làm chú thích khi đúng 1 tệp và đuôi (path.extname, giữ hoa thường) thuộc 4 loại ảnh.
  const zcaCaption = file => ['jpg', 'jpeg', 'png', 'webp'].includes(zcaUtils.getFileExtension(file))

  // 1. Đuôi tệp tải từ kho.
  const ext = (url, name = 'media', mime = '') => S.getMediaDownloadExtension(url, mime, name)
  assert.equal(ext('https://cdn/x/IMG.JPG'), '.jpg')
  assert.equal(ext('https://cdn/x/a.PNG?x=1'), '.png')
  assert.equal(ext('https://cdn/x/a.JpEg'), '.jpeg')
  assert.equal(ext('https://cdn/x/a.WEBP'), '.webp')
  assert.equal(ext('https://cdn/signed', 'Anh.PNG'), '.png')
  assert.equal(ext('https://cdn/x/a.jpg'), '.jpg')
  // Không phải ảnh zca-js ghép chú thích: giữ nguyên (GIF viết hoa, video, tệp, ảnh .jfif / .tiff), như runtime Fly.
  for (const keep of ['.GIF', '.MP4', '.MOV', '.PDF', '.JFIF', '.TIFF', '.gif', '.mp4']) assert.equal(ext(`https://cdn/x/a${keep}`), keep)
  assert.equal(ext('https://cdn/signed', 'khong-duoi', 'image/jpeg'), '.jpg')
  pass('tệp tải từ kho: đuôi ảnh viết hoa về chữ thường, đuôi khác giữ nguyên')

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aka-photo-ext-'))
  try {
    const bytes = Buffer.from('ảnh thử ' + Date.now())
    const write = name => { const p = path.join(dir, name); fs.writeFileSync(p, bytes); return p }

    // 2. Hàm chung (email, Facebook, bộ chạy cũ) giữ nguyên tệp gốc trên máy: tên đính kèm email không đổi.
    const upper = write('Bao-gia.JPG')
    const shared = []
    assert.equal(await S.resolveCampaignMediaSource(upper, shared), upper)
    assert.equal(await S.resolveCampaignMediaSource({ name: 'Bao-gia.JPG', localPath: upper }, shared), upper)
    assert.equal(shared.length, 0)
    pass('resolveCampaignMediaSource giữ tệp gốc .JPG (tệp đính kèm email giữ tên gốc)')

    // 3. zaloSendablePath: bản chép đuôi viết thường, nội dung y hệt, xoá cùng tệp tạm, tệp gốc giữ nguyên.
    const temp = []
    const sent = S.zaloSendablePath(upper, temp)
    assert.notEqual(sent, upper)
    assert.equal(path.extname(sent), '.jpg')
    assert.deepEqual(fs.readFileSync(sent), bytes)
    assert.deepEqual(temp, [sent])
    const png = S.zaloSendablePath(write('Anh.PNG'), temp)
    assert.equal(path.extname(png), '.png')
    S.cleanupCampaignMediaTempFiles(temp)
    assert.equal(fs.existsSync(sent), false)
    assert.equal(fs.existsSync(png), false)
    assert.equal(fs.existsSync(upper), true)
    for (const name of ['a.jpg', 'b.png', 'c.GIF', 'd.MP4', 'e.JFIF', 'f.pdf', 'g.png#1']) {
      const p = write(name)
      const list = []
      assert.equal(S.zaloSendablePath(p, list), p, name)
      assert.equal(list.length, 0, name)
    }
    for (const value of ['data:image/jpeg;base64,AAAA', 'https://cdn/x/A.JPG', path.join(dir, 'khong-co.JPG')]) {
      const list = []
      assert.equal(S.zaloSendablePath(value, list), value, value)
      assert.equal(list.length, 0, value)
    }
    // Chép lỗi (đường dẫn là thư mục tên .JPG): gửi đường dẫn gốc như trước, không thêm tệp tạm.
    const folder = path.join(dir, 'thu-muc.JPG')
    fs.mkdirSync(folder)
    const failList = []
    assert.equal(S.zaloSendablePath(folder, failList), folder)
    assert.equal(failList.length, 0)
    pass('zaloSendablePath: chỉ chép ảnh đuôi viết hoa trên máy; đuôi khác / data: / URL / không có tệp / chép lỗi thì giữ nguyên')

    // 4. Tải từ kho qua HTTP: tệp tạm đuôi viết thường (không cần chép thêm).
    const server = http.createServer((req, res) => { res.writeHead(200, { 'content-type': 'image/jpeg' }); res.end(bytes) })
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
    try {
      const url = `http://127.0.0.1:${server.address().port}/kho/IMG_0002.JPG`
      const list = []
      const downloaded = await S.resolveCampaignMediaSource({ name: 'IMG_0002.JPG', cloudUrl: url }, list)
      assert.equal(path.extname(downloaded), '.jpg')
      assert.deepEqual(fs.readFileSync(downloaded), bytes)
      assert.equal(S.zaloSendablePath(downloaded, list), downloaded)
      assert.equal(list.length, 1)
      S.cleanupCampaignMediaTempFiles(list)
    } finally {
      server.close()
    }
    pass('tải từ kho qua HTTP: tệp tạm đuôi viết thường, không chép thêm')

    // 5. Engine: lõi gộp chữ vào cùng lời gọi và zca-js ghép chữ làm chú thích (một tin); tệp gốc .JPG thì hai tin.
    const engineTemp = []
    const ref = S.zaloSendablePath(await S.resolveCampaignMediaSource(write('IMG_0003.JPG'), engineTemp), engineTemp)
    const file = { name: 'IMG_0003.JPG', ref }
    assert.equal(E.zaloMediaCaptionable(file), true)
    assert.equal(zcaCaption(ref), true)
    const plan = E.planZaloSend({ fileCount: 1, hasText: true, formatted: false, separateText: !E.zaloMediaCaptionable(file) })
    assert.equal(plan.sequence, 'combined')
    assert.deepEqual(plan.calls.map(call => call.kind), ['combined'])
    const before = { name: 'IMG_0003.JPG', ref: path.join(dir, 'IMG_0003.JPG') }
    assert.equal(E.zaloMediaCaptionable(before), false)
    assert.equal(zcaCaption(before.ref), false)
    S.cleanupCampaignMediaTempFiles(engineTemp)
    pass('engine: ảnh .JPG kèm chữ thành một lời gọi, zca-js ghép chữ làm chú thích (một tin); tệp gốc .JPG thì hai tin')

    // 6. ZaloRuntimeService.sendMessage thật (bộ chạy cũ, App Server): zca-js nhận bản chép, bản chép xoá khi lời gọi xong.
    const Runtime = harness('src/main/services/zaloRuntimeService.ts', 'ZaloRuntimeService',
      ['sendMessageToUser', 'sendMessageToGroup', 'sendMessage', 'sendMessageWithZca', 'getCampaignMediaExecution'],
      { ...zca, ...media, ...preCall, zaloSendablePath: S.zaloSendablePath, cleanupCampaignMediaTempFiles: S.cleanupCampaignMediaTempFiles,
        requiresZaloUploadCallback: () => false, isZaloWebSupportedAttachment: () => true,
        ZALO_FILE_MESSAGE_SEND_TIMEOUT_MS: 5000, ZALO_MESSAGE_SEND_TIMEOUT_MS: 5000, ZALO_LISTENER_REFRESH_AFTER_MS: 1800000 })
    const makeRuntime = ({ account = { flatformType: 'zalo' }, reply } = {}) => {
      const calls = []
      const api = {
        getContext: () => ({ options: { polyfill: fetch }, uploadCallbacks: new Map() }),
        sendMessage: (payload, threadId, type) => {
          const files = (payload.attachments ?? []).map(String)
          calls.push({ payload, threadId, type, files, existedAtCall: files.map(f => fs.existsSync(f)) })
          return reply ? reply() : Promise.resolve({ message: { msgId: 1 }, attachment: [] })
        }
      }
      const runtime = Object.assign(new Runtime(), {
        campaignMediaExecutions: new WeakMap(), ensureApi: async () => api, apiCache: new Map([[1, { api }]]),
        supabase: { getAccountForZaloRuntime: async () => account }, ensureZaloListenerReady: async () => {},
        getErrorMessage: e => String(e?.message ?? e), invalidateAccount: () => {},
        withTimeout: (promise, ms, message) => Promise.race([promise, new Promise((_, reject) => setTimeout(() => reject(new Error(message)), ms))])
      })
      return { runtime, calls }
    }
    const tempCopies = () => fs.readdirSync(os.tmpdir()).filter(n => /^campaign-media-.*\.(jpg|jpeg|png|webp)$/.test(n)).length
    const baseline = tempCopies()

    for (const campaignMedia of [false, true]) {
      const { runtime, calls } = makeRuntime()
      await runtime.sendMessageToUser(1, 'uid-1', 'Chào anh', [upper], campaignMedia)
      assert.equal(calls.length, 1)
      const [sentFile] = calls[0].files
      assert.notEqual(sentFile, upper)
      assert.equal(path.extname(sentFile), '.jpg')
      assert.equal(calls[0].existedAtCall[0], true)
      assert.equal(calls[0].payload.msg, 'Chào anh')
      assert.equal(zcaCaption(sentFile), true)
      await new Promise(resolve => setImmediate(resolve))
      assert.equal(fs.existsSync(sentFile), false, 'bản chép phải được xoá sau khi gửi')
      assert.equal(fs.existsSync(upper), true)
    }
    // Ảnh / tệp đã viết thường hoặc không phải ảnh: zca-js nhận nguyên đường dẫn.
    for (const name of ['a.jpg', 'd.MP4', 'f.pdf']) {
      const { runtime, calls } = makeRuntime()
      await runtime.sendMessageToGroup(1, 'g1', 'x', [path.join(dir, name)], false)
      assert.deepEqual(calls[0].files, [path.join(dir, name)], name)
    }
    // Zalo trả lỗi: bản chép vẫn xoá.
    {
      const { runtime, calls } = makeRuntime({ reply: () => Promise.reject(new zca.ZaloApiError('Không thể nhận tin nhắn từ bạn.', 122)) })
      await assert.rejects(runtime.sendMessageToUser(1, 'uid-1', 'x', [upper], false))
      await new Promise(resolve => setImmediate(resolve))
      assert.equal(fs.existsSync(calls[0].files[0]), false)
    }
    // Lỗi trước khi gọi Zalo (không còn tài khoản): không gọi zca-js, bản chép xoá khi thoát hàm, lỗi vẫn mang dấu "trước khi gọi".
    {
      const { runtime, calls } = makeRuntime({ account: null })
      const error = await runtime.sendMessageToUser(1, 'uid-1', 'x', [upper], true).catch(e => e)
      assert.equal(preCall.isZaloPreCallError(error), true)
      assert.equal(calls.length, 0)
    }
    // Quá giờ: lời gọi zca-js còn treo thì bản chép giữ tới khi nó xong (không xoá tệp zca-js đang đọc).
    {
      let finish
      const { runtime, calls } = makeRuntime({ reply: () => new Promise(resolve => { finish = resolve }) })
      const quick = Object.assign(runtime, { withTimeout: (promise, ms, message) => Promise.race([promise,
        new Promise((_, reject) => setTimeout(() => reject(new Error(message)), 20))]) })
      await assert.rejects(quick.sendMessageToUser(1, 'uid-1', 'x', [upper], false))
      assert.equal(fs.existsSync(calls[0].files[0]), true, 'lời gọi còn treo: chưa xoá')
      finish({ message: { msgId: 2 } })
      await new Promise(resolve => setImmediate(resolve))
      assert.equal(fs.existsSync(calls[0].files[0]), false, 'lời gọi xong: đã xoá')
    }
    assert.equal(tempCopies(), baseline, 'không để lại bản chép')
    pass('ZaloRuntimeService.sendMessage: zca-js nhận bản chép .jpg kèm chữ (một tin), xoá sau khi gửi / lỗi / quá giờ, không để lại tệp')
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
  console.log(`\n${passed} nhóm kiểm tra đạt`)
}

main().catch(error => { console.error(error); process.exit(1) })
