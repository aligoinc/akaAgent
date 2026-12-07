// Giả lập gửi video Zalo qua code thật của app (zca-js 2.1.2, CampaignMediaExecution, zaloRuntimeService.sendMessage, cổng Desktop,
// lõi engine v2, hàm DB như production) với một máy Zalo giả có tiêm lỗi. Đếm mỗi người nhận nhận được mấy chữ / mấy video.
// Không gọi Zalo thật, không chạm DB thật.
// node sim.cjs --root <checkout> --label <tên> [--seed 1] [--targets 30] [--config one_video_text|two_videos_text] [--faults stress|none]
'use strict'
const path = require('node:path')
const fs = require('node:fs')
const os = require('node:os')
const { spawnSync } = require('node:child_process')
const APP = '/home/user/akaAgent'
if (!process.versions.electron) {
  const electron = require(path.join(APP, 'node_modules/electron'))
  const r = spawnSync(electron, [__filename, ...process.argv.slice(2)], { stdio: 'inherit', env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' } })
  process.exit(r.status ?? 1)
}
const { pathToFileURL } = require('node:url')
const ts = require(path.join(APP, 'node_modules/typescript'))
const { build } = require(path.join(APP, 'node_modules/esbuild'))

const arg = (name, def) => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? process.argv[i + 1] : def }
const ROOT = path.resolve(arg('root', APP))
const LABEL = arg('label', path.basename(ROOT))
const SEED = Number(arg('seed', 1))
const TARGETS = Number(arg('targets', 30))
const CONFIG = arg('config', 'one_video_text')
const FAULTS = arg('faults', 'stress')
const FENCE_MS = Number(arg('fence', 1500))
const PORT = Number(arg('port', 56000 + (SEED % 1000)))
const OUT = arg('out', '')
// Dòng công tắc `zalo.media_send` (V10) mà DB giả trả cho cổng Desktop; bỏ trống = thiếu dòng (mọi phần bật).
const SWITCHES = arg('switches', '')

// ---------- RNG ----------
let rngState = SEED * 2654435761 >>> 0
const rnd = () => { rngState ^= rngState << 13; rngState >>>= 0; rngState ^= rngState >>> 17; rngState ^= rngState << 5; rngState >>>= 0; return rngState / 4294967296 }
const pick = (table) => { let x = rnd(); for (const [name, p] of table) { if ((x -= p) < 0) return name } return 'ok' }
const FAULT_TABLES = {
  none: { chunk: [], fileDone: [], send: [] },
  // Cố ý cao hơn thực tế để đi qua mọi nhánh.
  stress: {
    chunk: [['reset_before', 0.03], ['lost_after', 0.02]],
    fileDone: [['early', 0.15], ['never', 0.05], ['listener_close', 0.06], ['late', 0.03]],
    send: [['reset_before', 0.03], ['lost_after', 0.03], ['zalo_error', 0.03], ['hang_delivered', 0.02], ['hang_not', 0.02]]
  },
  // Chỉ các lỗi đã thấy trên production ở bước video: tới sớm / không tới / kết nối nghe đóng / mạng đứt lúc tải lên.
  video: {
    chunk: [['reset_before', 0.05], ['lost_after', 0.03]],
    fileDone: [['early', 0.15], ['never', 0.05], ['listener_close', 0.08], ['late', 0.04]],
    send: []
  }
}
const FT = FAULT_TABLES[FAULTS]
if (!FT) throw new Error('faults?')

const sleep = ms => new Promise(r => setTimeout(r, ms))
const ECONN = (url) => Object.assign(new TypeError('fetch failed'), { cause: Object.assign(new Error('read ECONNRESET'), { code: 'ECONNRESET', errno: -104 }) })
const abortable = (signal, ms) => new Promise((resolve, reject) => {
  if (signal?.aborted) return reject(signal.reason ?? new DOMException('aborted', 'AbortError'))
  const t = ms == null ? null : setTimeout(resolve, ms)
  signal?.addEventListener('abort', () => { if (t) clearTimeout(t); reject(signal.reason ?? new DOMException('aborted', 'AbortError')) }, { once: true })
})

async function bundle(entry, outfile, plugins = []) {
  await build({ entryPoints: [path.join(ROOT, entry)], outfile, bundle: true, platform: 'node', format: 'cjs', logLevel: 'error', plugins })
  delete require.cache[outfile]
  return require(outfile)
}

const STUBS = {
  'zca-js': `module.exports = { ZaloApiError: globalThis.__sim.ZaloApiError, ThreadType: globalThis.__sim.ThreadType }`,
  electron: `module.exports = { app: { getPath: () => globalThis.__engineTest.userData } }`,
  supabaseClient: `module.exports = { getSupabaseClient: () => globalThis.__engineTest.client }`,
  errorPolicyRepository: `module.exports = { getZaloErrorPolicyByCode: async () => null }`,
  campaignRepository: `module.exports = {
    checkZaloMessageOptOut: async () => ({ isOptedOut: false, matchedBy: null }),
    prepareZaloMessageOptOut: async () => ({ id: '0b5d2f8e-1c2a-4d3b-8e4f-5a6b7c8d9e0f', isOptedOut: false }),
    updateCampaignInputData: (...a) => globalThis.__engineTest.updateInput(...a) }`,
  zaloCampaignEngagement: `module.exports = { campaignEngagementEnabled: () => false,
    beginCampaignEngagementSend: () => ({ revision: '', sentAt: '' }), abandonCampaignEngagementSend: () => {},
    stageCampaignEngagementSource: () => {}, recordCampaignEngagementDetail: () => {} }`
}

function harness(file, name, methods, globals) {
  const source = ts.createSourceFile(file, fs.readFileSync(path.join(ROOT, file), 'utf8'), ts.ScriptTarget.Latest, true)
  const cls = source.statements.find(node => ts.isClassDeclaration(node) && node.name?.text === name)
  const body = methods.map(m => {
    const optional = m.endsWith('?')
    const wanted = optional ? m.slice(0, -1) : m
    const node = cls.members.find(n => ts.isMethodDeclaration(n) && n.name.getText(source) === wanted)
    if (!node) { if (optional) return ''; throw new Error(m) }
    return node.getText(source)
  }).join('\n')
  const code = ts.transpileModule(`class Harness { ${body} }`, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText
  return new Function(...Object.keys(globals), code + '; return Harness')(...Object.values(globals))
}

async function main() {
  const work = fs.mkdtempSync(path.join(os.tmpdir(), `videosim-${LABEL}-`))
  const sdk = pathToFileURL(path.join(APP, 'node_modules/zca-js/dist') + path.sep)
  const zca = await import(new URL('index.js', sdk))
  const { createContext } = await import(new URL('context.js', sdk))
  const { uploadAttachmentFactory } = await import(new URL('apis/uploadAttachment.js', sdk))
  const { sendMessageFactory } = await import(new URL('apis/sendMessage.js', sdk))
  const { encodeAES, decodeAES } = await import(new URL('utils.js', sdk))
  globalThis.__sim = { ZaloApiError: zca.ZaloApiError, ThreadType: zca.ThreadType }

  const media = await bundle('src/main/services/campaignMediaExecution.ts', path.join(work, 'media.cjs'))
  const preCall = await bundle('src/main/services/zaloPreCallError.ts', path.join(work, 'precall.cjs'))
  // Từ 07/12/2026 sendMessage đưa zca-js bản chép đuôi ảnh chữ thường (zaloSendablePath); checkout cũ không có thì gửi nguyên tệp.
  const mediaSource = await bundle('src/main/services/campaignMediaSource.ts', path.join(work, 'media-source.cjs'))
  const { mod } = { mod: await bundle('src/main/engineAdapters/desktopEngineRunner.ts', path.join(work, 'runner.cjs'), [{ name: 'sim', setup(p) {
    p.onResolve({ filter: /^better-sqlite3$/ }, () => ({ path: require.resolve('better-sqlite3', { paths: [APP] }), external: true }))
    p.onResolve({ filter: /^(zca-js|electron)$|(supabaseClient|errorPolicyRepository|campaignRepository|services\/zaloCampaignEngagement)$/ }, a =>
      ({ path: a.path === 'zca-js' || a.path === 'electron' ? a.path : a.path.split('/').pop(), namespace: 'fixture' }))
    p.onLoad({ filter: /.*/, namespace: 'fixture' }, a => ({ contents: STUBS[a.path], loader: 'js' }))
  } }]) }

  // ---------- Zalo giả ----------
  const secretKey = Buffer.alloc(16, 7).toString('base64')
  const deliveries = new Map() // uid -> { text: [], files: [] }
  const deliver = (uid, kind, what) => { if (!deliveries.has(uid)) deliveries.set(uid, { text: [], files: [] }); deliveries.get(uid)[kind].push(what) }
  const stats = { requests: 0, fault: {}, fileDoneMode: {}, earlyEmitted: 0, lostWhileClosed: 0, lateEmitted: 0 }
  const countFault = k => { stats.fault[k] = (stats.fault[k] ?? 0) + 1 }
  const uploads = new Map(), files = new Map()
  let nextFileId = 1000
  let listenerOpen = true
  let currentExecution = () => null
  const ctx = createContext()
  Object.assign(ctx, { secretKey, uid: 'own-uid', imei: 'sim-imei', userAgent: 'sim', language: 'vi', settings: { features: { sharefile: {
    max_file: 50, max_size_share_file_v3: 100, restricted_ext_file: [], chunk_size_file: 1024 } } } })
  const reply = data => new Response(JSON.stringify({ error_code: 0, data: encodeAES(secretKey, JSON.stringify({ error_code: 0, data })) }),
    { status: 200, headers: { 'content-type': 'application/json' } })
  const replyError = (code, message) => new Response(JSON.stringify({ error_code: 0, data: encodeAES(secretKey, JSON.stringify({ error_code: code, error_message: message })) }),
    { status: 200, headers: { 'content-type': 'application/json' } })
  // Listener giả: đúng listen.js:217-226 (gọi hàm chờ nếu có, xoá khoá, phát upload_attachment).
  const emitFileDone = (fileId) => {
    const f = files.get(fileId)
    if (!listenerOpen) { stats.lostWhileClosed++; return }
    const data = { fileUrl: `https://f.zalo.me/v/${fileId}`, fileId: Number(fileId) }
    const cb = ctx.uploadCallbacks.get(String(fileId))
    if (cb) cb(data)
    ctx.uploadCallbacks.delete(String(fileId))
    // Bản thử: runtime nghe upload_attachment rồi chuyển cho hàng rào (V2). Bản hiện tại không có hàm này.
    currentExecution()?.recordFileDone?.(data)
    if (f) f.fileDoneEmitted = true
  }
  const closeListener = () => {
    if (!listenerOpen) return
    listenerOpen = false
    // Bản thử: runtime báo cho hàng rào (V3). Bản hiện tại không có hàm này.
    currentExecution()?.noteListenerClosed?.()
  }
  const zaloFetch = async (input, init = {}) => {
    stats.requests++
    const url = new URL(String(input))
    const signal = init.signal
    const q = url.searchParams
    await abortable(signal, 2 + Math.floor(rnd() * 15))
    if (/\/asyncfile\/upload$/.test(url.pathname)) {
      const params = JSON.parse(decodeAES(secretKey, q.get('params')))
      const fault = pick(FT.chunk); if (fault !== 'ok') countFault('chunk_' + fault)
      if (fault === 'reset_before') throw ECONN(url)
      const key = `${params.toid}:${params.clientId}:${params.fileName}`
      const up = uploads.get(key) ?? { received: new Set(), total: params.totalChunk, toid: params.toid, fileName: params.fileName }
      uploads.set(key, up)
      up.received.add(params.chunkId)
      let fileId = '-1'
      let mode = 'none'
      if (up.received.size === up.total && !up.fileId) {
        up.fileId = String(++nextFileId); fileId = up.fileId
        files.set(fileId, { toid: up.toid, fileName: up.fileName })
        mode = pick(FT.fileDone); stats.fileDoneMode[mode] = (stats.fileDoneMode[mode] ?? 0) + 1
        if (mode === 'early') { stats.earlyEmitted++; setTimeout(() => emitFileDone(fileId), 1) }
        else if (mode === 'never') { /* Zalo không gửi file_done */ }
        else if (mode === 'listener_close') setTimeout(closeListener, 20)
        else if (mode === 'late') setTimeout(() => { stats.lateEmitted++; emitFileDone(fileId) }, FENCE_MS + 300)
        else setTimeout(() => emitFileDone(fileId), 30 + Math.floor(rnd() * 40))
      }
      if (fault === 'lost_after') throw ECONN(url)
      // file_done tới sớm: trả lời HTTP về muộn hơn sự kiện.
      if (mode === 'early') await abortable(signal, 25)
      return reply({ fileId, chunkId: params.chunkId, finished: fileId !== '-1' ? 1 : 0, clientFileId: params.clientId })
    }
    const isSend = /\/message\/sms$/.test(url.pathname) || /\/asyncfile\/msg$/.test(url.pathname)
    if (isSend) {
      const body = new URLSearchParams(String(init.body ?? ''))
      const raw = body.get('params') ?? q.get('params')
      const params = JSON.parse(decodeAES(secretKey, raw))
      const isFile = /asyncfile/.test(url.pathname)
      const fault = pick(FT.send); if (fault !== 'ok') countFault((isFile ? 'file_' : 'text_') + fault)
      if (fault === 'reset_before') throw ECONN(url)
      if (fault === 'zalo_error') return replyError(122, 'Không thể nhận tin nhắn từ bạn.')
      if (fault === 'hang_not') { await abortable(signal, null); throw new Error('unreachable') }
      if (isFile) {
        if (!files.get(String(params.fileId))) return replyError(114, 'Tham số không hợp lệ')
        deliver(params.toid, 'files', params.fileName)
      } else deliver(params.toid, 'text', params.message)
      if (fault === 'lost_after') throw ECONN(url)
      if (fault === 'hang_delivered') { await abortable(signal, null); throw new Error('unreachable') }
      return reply({ msgId: String(Date.now()) + Math.floor(rnd() * 1000) })
    }
    throw new Error('Yêu cầu lạ tới Zalo giả: ' + url.pathname)
  }
  ctx.options.polyfill = zaloFetch
  const api = { getContext: () => ctx, zpwServiceMap: { file: ['https://tt-files-wpa.chat.zalo.me'], chat: ['https://tt-chat-wpa.chat.zalo.me'],
    group: ['https://tt-group-wpa.chat.zalo.me'] } }
  api.uploadAttachment = uploadAttachmentFactory(ctx, api)
  api.sendMessage = sendMessageFactory(ctx, api)

  // ---------- zaloRuntimeService thật (các hàm gửi) ----------
  const Runtime = harness('src/main/services/zaloRuntimeService.ts', 'ZaloRuntimeService',
    ['sendMessageToUser', 'sendMessage', 'sendMessageWithZca?', 'getCampaignMediaExecution'],
    { ...zca, ...media, ...preCall, zaloSendablePath: mediaSource.zaloSendablePath ?? (p => p),
      cleanupCampaignMediaTempFiles: mediaSource.cleanupCampaignMediaTempFiles,
      requiresZaloUploadCallback: f => !/\.(jpe?g|png|webp|gif)$/i.test(f), isZaloWebSupportedAttachment: () => true,
      ZALO_FILE_MESSAGE_SEND_TIMEOUT_MS: FENCE_MS, ZALO_MESSAGE_SEND_TIMEOUT_MS: FENCE_MS, ZALO_LISTENER_REFRESH_AFTER_MS: 1800000 })
  const runtime = Object.assign(new Runtime(), {
    campaignMediaExecutions: new WeakMap(), ensureApi: async () => api, apiCache: { get: () => ({ api }) },
    supabase: { getAccountForZaloRuntime: async () => ({ flatformType: 'zalo' }) },
    // Mở lại kết nối nghe trước mỗi lần gửi tệp (ensureZaloListenerReady thật mở lại khi đã đóng).
    ensureZaloListenerReady: async () => { listenerOpen = true },
    getErrorMessage: e => String(e?.message ?? e),
    withTimeout: (promise, ms, message) => Promise.race([promise, new Promise((_, reject) => setTimeout(() => reject(new Error(message)), ms))])
  })
  currentExecution = () => runtime.campaignMediaExecutions.get(api) ?? null

  // ---------- DB thử như production ----------
  process.env.SCENARIO_V687 = '1'; process.env.SCENARIO_V698 = '1'; process.env.SCENARIO_V732 = process.env.SCENARIO_V732 ?? '1'
  const { startCluster } = require(path.join(APP, 'scripts/fixtures/campaign-outcome-engine/pg-fixture.cjs'))
  const { bootstrap } = require(path.join(APP, 'scripts/engine-v2-scenarios/bootstrap.cjs'))
  const { connect, stop } = startCluster({ port: PORT, label: `videosim-${LABEL}-`, timeoutMs: 1800000 })
  const db = await connect()
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'videosim-userdata-'))
  const notes = []
  try {
    await bootstrap(db, notes)
    const switchRows = SWITCHES ? [{ key: 'zalo.media_send', value: SWITCHES, is_active: true }] : []
    const client = { from() {
      const query = { select: () => query, eq: () => query, in: () => query, abortSignal: async () => ({ data: switchRows, error: null }) }
      return query
    }, rpc(name, args) {
      const run = (async () => {
        const params = [], parts = []
        for (const [key, value] of Object.entries(args)) {
          const json = value !== null && typeof value === 'object'
          params.push(json ? JSON.stringify(value) : value); parts.push(`${key} => $${params.length}${json ? '::jsonb' : ''}`)
        }
        try { const r = await db.query(`SELECT public.${name}(${parts.join(', ')}) AS r`, params); return { data: r.rows[0].r, error: null, status: 200 } }
        catch (e) { return { data: null, error: { message: e.message, code: e.code }, status: 400 } }
      })()
      return { abortSignal: () => run }
    } }
    globalThis.__engineTest = { userData, client,
      updateInput: async (id, u) => { await db.query(`UPDATE public.auto_campaign_input_data SET name = coalesce($2, name), uid = $3 WHERE id = $1`, [id, u.name ?? null, u.uid]) } }

    // Tệp video thật trên máy (3 mảnh 1 KB, tải song song).
    const vids = [1, 2].map(i => { const f = path.join(work, `clip${i}.mp4`); fs.writeFileSync(f, Buffer.alloc(2600, i)); return f })
    const images = CONFIG === 'two_videos_text' ? vids : [vids[0]]
    const content = 'Chào #{FULL_NAME}, mời xem video'
    const account = 910001, campaign = 910002, staff = 8001, org = 650
    await db.query(`INSERT INTO public.org_organization(id, name, use_new_zalo_runtime) VALUES ($1, 'Org', false) ON CONFLICT (id) DO NOTHING`, [org])
    await db.query(`INSERT INTO public.auto_accounts(id, name, flatform_type, login_status, status, is_active, is_delete, staff_id, organization_id, is_zalo_server)
      OVERRIDING SYSTEM VALUE VALUES ($1, 'Zalo QR', 'zalo', 'đã đăng nhập', 'chờ xử lý', true, false, $2, $3, false)`, [account, staff, org])
    const extra = { enableMessage: true, imageOption: 'all', actionLimits: { dailyLimit: 10000, rateLimitCount: 10000, rateLimitMinutes: 65, sleepBetweenActions: 0 } }
    await db.query(`INSERT INTO public.auto_campaigns(id, name, action_id, account_id, status, schedule, is_delete, staff_id, organization_id, content, extra_settings, images)
      OVERRIDING SYSTEM VALUE VALUES ($1, 'Video', 'zalo_message_phone', $2, 'chờ xử lý', now() - interval '1 minute', false, $3, $4, $5, $6::jsonb, $7::jsonb)`,
      [campaign, account, staff, org, content, JSON.stringify(extra), JSON.stringify(images)]).catch(async () => {
        await db.query(`INSERT INTO public.auto_campaigns(id, name, action_id, account_id, status, schedule, is_delete, staff_id, organization_id, content, extra_settings)
          OVERRIDING SYSTEM VALUE VALUES ($1, 'Video', 'zalo_message_phone', $2, 'chờ xử lý', now() - interval '1 minute', false, $3, $4, $5, $6::jsonb)`,
          [campaign, account, staff, org, content, JSON.stringify(extra)])
      })
    const phones = Array.from({ length: TARGETS }, (_, i) => `09330${String(i).padStart(5, '0')}`)
    const ids = {}
    let nextId = 920000
    for (const phone of phones) {
      const id = ++nextId
      await db.query(`INSERT INTO public.auto_campaign_input_data(id, campaign_id, name, phone, status, is_delete) OVERRIDING SYSTEM VALUE
        VALUES ($1, $2, $3, $4, 'chờ xử lý', false)`, [id, campaign, `Khách ${phone.slice(-3)}`, phone])
      ids[phone] = id
    }
    const accountObj = { id: account, name: 'Zalo QR', flatformType: 'zalo', isZaloServer: false, accountGroupSettings: { sleepBetweenActions: 0 } }
    const campaignObj = { id: campaign, name: 'Video', actionId: 'zalo_message_phone', accountId: account, staffId: staff, content, extraSettings: extra,
      images, dataTargetSourceMode: 'direct', note: null }
    const hybrid = {
      findUserByPhoneOnce: async (accountId, phone) => ({ uid: `uid-${phone}`, displayName: `Khách ${phone.slice(-3)}`, originalName: `Khách ${phone.slice(-3)}`,
        globalId: `g-${phone}`, gender: 0, raw: {} }),
      sendMessageToUser: (...a) => runtime.sendMessageToUser(...a),
      getCachedOwnUid: () => 'own-uid'
    }
    const lines = []
    const host = {
      zaloRuntime: () => hybrid, staffId: () => staff, engineEnabled: () => true, zaloRuntimeBlocked: () => false, acceptingWork: () => true,
      logProgress: async (c, text) => { lines.push(text) }, broadcastCampaign: async () => {}, broadcastAccounts: () => {},
      isPauseRequested: () => false, completeReleasedPause: async () => {}, saveContact: async () => {}, saveResolvedProfile: async () => {},
      saveJoinedGroup: async () => {}, businessNow: async () => new Date(), findDataSourceWaitNote: async () => null,
      noteCampaignWait: async (c, note) => { lines.push(`⚠️ Chưa thể chạy chiến dịch: ${note}`) }
    }
    if (process.env.SIM_TRACE === '1') host.logProgress = async (c, text) => { lines.push(text); console.error('LINE', text) }
    const runner = new mod.DesktopEngineRunner(host)
    if (!runner.support(accountObj, campaignObj).ok) throw new Error('runner không nhận chiến dịch: ' + JSON.stringify(runner.support(accountObj, campaignObj)))
    let pauses = 0, rounds = 0
    const started = Date.now()
    for (; rounds < 80; rounds++) {
      await runner.run(accountObj, campaignObj)
      if (process.env.SIM_TRACE === '1') {
        const o = (await db.query(`SELECT action_code, error_code, phase, signal FROM public.auto_engine_outcomes ORDER BY created_at DESC LIMIT 2`)).rows
        console.error('OUTCOME', JSON.stringify(o))
      }
      const c = (await db.query(`SELECT status, note FROM public.auto_campaigns WHERE id = $1`, [campaign])).rows[0]
      if (c.status === 'hoàn thành') break
      if (c.status === 'tạm dừng') {
        pauses++
        lines.push(`[sim] khách bấm Tiếp tục sau khi chiến dịch tạm dừng: ${c.note}`)
        await db.query(`UPDATE public.auto_campaigns SET status = 'chờ xử lý', note = NULL WHERE id = $1`, [campaign])
      }
      await db.query(`UPDATE public.auto_accounts SET status = 'chờ xử lý' WHERE id = $1 AND status <> 'chờ xử lý'`, [account])
      await db.query(`SELECT public.aka_agent_scenario_time_passes($1::bigint[])`, [[account]])
      await db.query(`UPDATE public.auto_campaigns SET schedule = now() - interval '1 second' WHERE id = $1 AND schedule > now()`, [campaign])
    }
    await sleep(FENCE_MS + 500) // file_done muộn (late) phải không gây gửi thêm
    const finalCampaign = (await db.query(`SELECT status, note FROM public.auto_campaigns WHERE id = $1`, [campaign])).rows[0]

    // ---------- Đối chiếu ----------
    const expectFiles = images.map(f => path.basename(f))
    const rows = []
    for (const phone of phones) {
      const uid = `uid-${phone}`
      const got = deliveries.get(uid) ?? { text: [], files: [] }
      const textN = got.text.length
      const fileCounts = Object.fromEntries(expectFiles.map(f => [f, got.files.filter(x => x === f).length]))
      const dup = textN > 1 || Object.values(fileCounts).some(n => n > 1)
      const haveText = textN >= 1, haveAllFiles = Object.values(fileCounts).every(n => n >= 1), haveAnyFile = Object.values(fileCounts).some(n => n >= 1)
      const truth = haveText && haveAllFiles ? 'đủ' : (haveText || haveAnyFile) ? 'một phần' : 'không có gì'
      const input = (await db.query(`SELECT status, note FROM public.auto_campaign_input_data WHERE id = $1`, [ids[phone]])).rows[0]
      const det = (await db.query(`SELECT status, error_code, log FROM public.auto_campaign_details WHERE input_data_id = $1 AND action_code = 'zalo_message_stranger' ORDER BY id`, [ids[phone]])).rows
      const outcomes = (await db.query(`SELECT error_code, phase, delivery_state FROM public.auto_engine_outcomes WHERE input_data_id = $1 AND action_code = 'zalo_message_stranger' ORDER BY created_at, target_run_id`, [ids[phone]])).rows
      const last = det.at(-1)
      const app = input.status !== 'hoàn thành' ? `chưa xong (${input.status})` : !last ? 'đóng, không có dòng' : last.status === 'thành công' ? 'thành công' : `thất bại ${last.error_code}`
      rows.push({ phone, truth, dup, textN, fileCounts, app, attempts: outcomes.length + (last?.status === 'thành công' ? 0 : 0), codes: outcomes.map(o => o.error_code || 'ok').join('>'), log: last?.log ?? null })
    }
    const sum = {}
    const inc = k => { sum[k] = (sum[k] ?? 0) + 1 }
    for (const r of rows) inc(`${r.truth} | app: ${r.app}`)
    const dups = rows.filter(r => r.dup)
    const lostOan = rows.filter(r => r.truth === 'không có gì' && /^thất bại err_engine_unknown_delivery/.test(r.app))
    const wrongSuccess = rows.filter(r => r.truth !== 'đủ' && r.app === 'thành công')
    // Bản ghi kỹ thuật `media` (V7) của mọi lượt: dòng lịch sử và tín hiệu của kết quả lỗi.
    const mediaRecords = [
      ...(await db.query(`SELECT data->'media' AS m FROM public.auto_campaign_details WHERE campaign_id = $1 AND data ? 'media'`, [campaign])).rows.map(r => r.m),
      ...(await db.query(`SELECT signal->'media' AS m FROM public.auto_engine_outcomes WHERE campaign_id = $1 AND signal ? 'media'`, [campaign])).rows.map(r => r.m)
    ]
    const result = { label: LABEL, seed: SEED, config: CONFIG, faults: FAULTS, targets: TARGETS, rounds, pauses, seconds: Math.round((Date.now() - started) / 1000),
      campaign: finalCampaign, duplicates: dups.length, lostUnknownNothingDelivered: lostOan.length, successButIncomplete: wrongSuccess.length,
      summary: sum, retriesInPlace: lines.filter(l => l.startsWith('⚠️ Zalo chưa nhận xong')).length,
      earlyFileDone: { emittedEarly: stats.earlyEmitted, used: mediaRecords.reduce((n, m) => n + (Number(m?.earlyFileDone) || 0), 0) },
      mediaRecords: { total: mediaRecords.length, withPath: mediaRecords.filter(m => /clip\d\.mp4"|\/|\\/.test(JSON.stringify(m?.files ?? []))).length,
        attempts2: mediaRecords.filter(m => m?.attempts === 2).length, listenerClosed: mediaRecords.filter(m => m?.listenerClosed === true).length,
        firstAttempt: mediaRecords.reduce((acc, m) => { const k = m?.firstAttempt?.reason; if (k) acc[k] = (acc[k] ?? 0) + 1; return acc }, {}),
        retrySkipped: mediaRecords.reduce((acc, m) => { const k = m?.retrySkipped; if (k) acc[k] = (acc[k] ?? 0) + 1; return acc }, {}) },
      lostWhileListenerClosed: stats.lostWhileClosed, injected: stats.fault, fileDoneModes: stats.fileDoneMode,
      dupRows: dups.map(r => ({ phone: r.phone, textN: r.textN, files: r.fileCounts, codes: r.codes })),
      sampleLines: [...new Set(lines.filter(l => /⚠️|❌|UNK01|NET01|một phần|sim/.test(l)))].slice(0, 25), notes: notes.filter(n => /V687|V698|V732/.test(n)) }
    if (OUT) fs.writeFileSync(OUT, JSON.stringify({ ...result, rows }, null, 2))
    console.log(JSON.stringify(result, null, 2))
  } finally {
    await db.end().catch(() => {})
    stop()
    fs.rmSync(work, { recursive: true, force: true })
    fs.rmSync(userData, { recursive: true, force: true })
  }
}
main().catch(e => { console.error(e); process.exit(1) })
