#!/usr/bin/env node
// Kiểm thử lặp đăng fanpage ở tầng bộ chạy (docs/FANPAGE_PLAN.md bản 3, mục 0): chiến dịch "Đăng bài fanpage" chạy qua bộ lập lịch Desktop
// thật (campaignScheduler.ts dựng bằng esbuild) → engine v2 → workflow 326 production (nhánh API) → block 2878 bản V719 (code thật) →
// PageController.apiCall thật → Facebook giả trên máy; hàm engine thật trên PostgreSQL 17 cục bộ có V719 + chính sách production.
// Mỗi Page một "số phận" ngẫu nhiên (đăng được, mất mạng hẳn / một lần, nick không quản lý, Facebook không xử lý được video, quá 10 phút,
// mất câu trả lời sau khi đăng, Reels sai quy cách / đủ 30 Reels…). Chạy lại chiến dịch tới khi hết data. Bất biến: mỗi Page đăng tối đa
// một lần; đã đăng thì data đóng; dòng "thành công" chỉ khi Facebook đã đăng; mã / trạng thái data đúng chính sách; không lộ mã trong DB.
//   node scripts/fanpage-fuzz/scheduler-fuzz.cjs --seed N [--cases 12] [--real <thư mục mẫu thật>]
'use strict'
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const http = require('node:http')
const { spawnSync } = require('node:child_process')

const ROOT = path.resolve(__dirname, '../..')
if (!process.versions.electron) {
  const electron = require(path.join(ROOT, 'node_modules/electron'))
  const r = spawnSync(electron, [__filename, ...process.argv.slice(2)], { stdio: 'inherit', env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' } })
  process.exit(r.status ?? 1)
}
const { rng, argValue } = require('./common.cjs')
const { build } = require('esbuild')
const { startCluster } = require('../fixtures/campaign-outcome-engine/pg-fixture.cjs')
const { buildFacebookFixture, applyFacebookMigrations, FACEBOOK_POLICY_MIGRATIONS, applyV563, applyV575, applyV591, applyV597, readMigration } =
  require('../engine-v2-facebook/fixture.cjs')
const V659 = require('../build-v659-sql.cjs')
const V = require('../build-v719-sql.cjs')

const SEED = Number(argValue('--seed', '1'))
const CASES = Number(argValue('--cases', '12'))
const REAL = argValue('--real', '')
const PORT = Number(process.env.FANPAGE_SCHED_PORT || 55821)
const USER_TOKEN = 'EAAGuserTOKENsched111'
const PAGE_TOKEN_PREFIX = 'EAAGpageTOKENsched'
const BUSINESS = 'https://business.facebook.com/content_management'
const WORKFLOW_ID = 326

// ---------------------------------------------------------------- Khung dựng bộ lập lịch (như desktop-fb-smoke.cjs)
const REPO_FILE = path.join(ROOT, 'src/main/data/repositories/facebookEngineRepository.ts')
const AI_FILE = path.join(ROOT, 'src/main/services/aiRuntimeService.ts')
const STUBS = {
  electron: `
const handler = { get(target, key) { if (key === '__esModule') return false; return target[key] ?? (target[key] = new Proxy(function Stub() {}, handler)) },
  apply() { return new Proxy(function Stub() {}, handler) }, construct() { return new Proxy(function Stub() {}, handler) } }
const stub = () => new Proxy(function Stub() {}, handler)
const names = ['BrowserWindow', 'webContents', 'ipcMain', 'powerMonitor', 'session', 'net', 'dialog', 'shell', 'Notification', 'screen',
  'nativeImage', 'clipboard', 'Menu', 'Tray', 'systemPreferences', 'protocol', 'crashReporter', 'nativeTheme', 'safeStorage', 'contentTracing',
  'desktopCapturer', 'globalShortcut', 'inAppPurchase', 'MessageChannelMain', 'powerSaveBlocker', 'utilityProcess', 'WebContentsView', 'BaseWindow']
const electron = { app: { getPath: () => globalThis.__fbTest.userData, getVersion: () => '0.0.0-test', isPackaged: false, getName: () => 'aka-test',
  on() {}, once() {}, whenReady: () => Promise.resolve(), getAppPath: () => globalThis.__fbTest.userData } }
for (const name of names) electron[name] = stub()
module.exports = electron`,
  supabaseClient: `module.exports = { getSupabaseClient: () => globalThis.__fbTest.client, desktopFetch: fetch }`,
  currentUser: `module.exports = { getCurrentUser: () => globalThis.__fbTest.user, requireCurrentUser: () => globalThis.__fbTest.user,
    requireCurrentUserCredentials: () => ({ username: 'fb', password: 'pw' }), getCurrentUserCredentials: () => ({ username: 'fb', password: 'pw' }),
    setCurrentUser() {}, setCurrentUserCredentials() {}, onCurrentUserSessionChanged: () => () => {}, runWithCurrentUser: (_u, op) => op(),
    isZaloServerUser: () => false, isZaloShowWebUser: () => false, isCurrentUserZaloShowWeb: () => false, isCurrentUserZaloServerEnabled: () => false }`,
  workflowV2Repository: `module.exports = { getWorkflow: async id => globalThis.__fbTest.workflows.get(Number(id)) || null,
    getWorkflowByName: async name => [...globalThis.__fbTest.workflows.values()].find(w => w.name === name) || null }`,
  blockRepository: `module.exports = { getBlock: async (id) => globalThis.__fbTest.blocks.get(Number(id)) || null }`,
  runV2Repository: `module.exports = {
    createRun: async run => { const t = globalThis.__fbTest; t.runs.push({ ...run }); return t.runs.length },
    updateRun: async (id, patch) => { Object.assign(globalThis.__fbTest.runs[id - 1], patch) },
    createRunStep: async (runId, step) => { const t = globalThis.__fbTest; t.runSteps.push({ runId, ...step }); return t.runSteps.length },
    updateRunStep: async (id, patch) => { Object.assign(globalThis.__fbTest.runSteps[id - 1], patch) } }`,
  elementV2Repository: `module.exports = { resolveXpathByName: async name => '//missing-' + name }`,
  facebookPageIdentityRepository: `module.exports = { validateCampaignPageIdentity: async () => undefined }`,
  fbwrap: `export * from ${JSON.stringify(REPO_FILE)}`,
  aiwrap: `export * from ${JSON.stringify(AI_FILE)}
export async function callAiUsing() { return { ok: false, error: 'AI không bật trong bài kiểm' } }`
}

async function loadScheduler() {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'aka-fanpage-sched-'))
  const outfile = path.join(out, 'scheduler.cjs')
  await build({
    entryPoints: [path.join(ROOT, 'src/main/services/campaignScheduler.ts')], outfile, bundle: true, platform: 'node', format: 'cjs',
    logLevel: 'error', packages: 'external',
    banner: { js: `require = require('node:module').createRequire(${JSON.stringify(path.join(ROOT, 'package.json'))});` },
    plugins: [{ name: 'fanpage-fixture', setup(plugin) {
      plugin.onResolve({ filter: /^electron$/ }, () => ({ path: 'electron', namespace: 'stub' }))
      plugin.onResolve({ filter: /(\/supabaseClient|\/currentUser|repositories\/(workflowV2Repository|blockRepository|runV2Repository|elementV2Repository|facebookPageIdentityRepository))$/ },
        args => ({ path: args.path.split('/').pop(), namespace: 'stub' }))
      plugin.onResolve({ filter: /repositories\/facebookEngineRepository$/ }, args =>
        args.namespace === 'stub' ? undefined : ({ path: 'fbwrap', namespace: 'stub' }))
      plugin.onResolve({ filter: /\/aiRuntimeService$/ }, args =>
        args.namespace === 'stub' ? undefined : ({ path: 'aiwrap', namespace: 'stub' }))
      plugin.onLoad({ filter: /.*/, namespace: 'stub' }, args => ({ contents: STUBS[args.path], loader: args.path === 'fbwrap' || args.path === 'aiwrap' ? 'ts' : 'js',
        resolveDir: path.dirname(REPO_FILE) }))
    } }]
  })
  return { mod: require(outfile), out }
}

/** PageController thật (apiCall, đọc đoạn tệp) dựng riêng, như block-fuzz. */
async function loadPageController() {
  const out = await build({ entryPoints: [path.join(ROOT, 'src/main/v2/runtime/pageController.ts')], bundle: true, platform: 'node', format: 'cjs',
    write: false, target: 'node20', logLevel: 'silent', plugins: [{ name: 'electron-stub', setup(b) {
      b.onResolve({ filter: /^electron$/ }, () => ({ path: 'electron', namespace: 'stub' }))
      b.onLoad({ filter: /.*/, namespace: 'stub' }, () => ({ contents: 'module.exports = {}', loader: 'js' }))
    } }] })
  const mod = { exports: {} }
  new Function('module', 'exports', 'require', out.outputFiles[0].text)(mod, mod.exports, require)
  return mod.exports.PageController
}

function fakeClient(db) {
  const ident = s => '"' + String(s).replaceAll('"', '""') + '"'
  return {
    rpc(name, args) {
      const run = (async () => {
        const params = [], parts = []
        for (const [key, value] of Object.entries(args || {})) {
          const json = value !== null && typeof value === 'object'
          params.push(json ? JSON.stringify(value) : value)
          parts.push(`${key} => $${params.length}${json ? '::jsonb' : ''}`)
        }
        try {
          const r = await db.query(`SELECT public.${name}(${parts.join(', ')}) AS r`, params)
          return { data: r.rows[0].r, error: null, status: 200 }
        } catch (e) { return { data: null, error: { message: e.message, code: e.code }, status: 400 } }
      })()
      return { abortSignal: () => run, then: (a, b) => run.then(a, b) }
    },
    from(table) {
      const filters = [], params = []
      let cols = '*'
      const builder = {
        select(c) { cols = c.split(',').map(x => x.trim()).filter(Boolean).map(ident).join(', '); return builder },
        eq(col, value) { params.push(value); filters.push(`${ident(col)} = $${params.length}`); return builder },
        in(col, values) { params.push(values); filters.push(`${ident(col)} = ANY($${params.length})`); return builder },
        order() { return builder }, limit() { return builder }, range() { return builder }, abortSignal() { return builder },
        then(resolve, reject) {
          return db.query(`SELECT ${cols} FROM public.${ident(table)}${filters.length ? ' WHERE ' + filters.join(' AND ') : ''}`, params)
            .then(r => ({ data: r.rows, error: null }), e => ({ data: null, error: { message: e.message, code: e.code } })).then(resolve, reject)
        }
      }
      return builder
    }
  }
}

// ---------------------------------------------------------------- Facebook giả nhiều Page
// Số phận mỗi Page: ok | net-down | net-once | not-managed | proc-error | proc-slow | finish-lost | reels-limit | reels-spec | feed-reject | flaky
function fakeGraph(fr, world) {
  const pages = world.pages // uid → { fate, published, publishCount, runSeen:Set, tokenCalls }
  const videos = new Map() // id → { page, size, bytes, received, finished, kind }
  let seq = 0
  const json = (res, status, body) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(body)) }
  const gerr = (res, status, code, message, sub) => json(res, status, { error: { message, type: 'OAuthException', code, ...(sub ? { error_subcode: sub } : {}) } })
  const drop = res => res.socket.destroy()
  const readBody = req => new Promise((resolve, reject) => { const c = []; req.on('data', x => c.push(x)); req.on('end', () => resolve(Buffer.concat(c))); req.on('error', reject) })
  const netDown = page => page && (page.fate === 'net-down' || (page.fate === 'net-once' && world.run === 1))
  const flaky = page => page && page.fate === 'flaky' && fr.bool(0.2)
  const publish = (page, res, ok) => {
    page.published = true
    page.publishCount++
    if (page.fate === 'finish-lost') return drop(res)
    return ok()
  }
  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://x')
    world.requests++
    try {
      if (url.pathname.startsWith('/rupload/')) {
        const id = url.pathname.split('/').pop()
        const v = videos.get(id)
        const page = v && pages.get(v.page)
        if (!v || req.headers.authorization !== 'OAuth ' + page.token) { await readBody(req); return gerr(res, 400, 190, 'Invalid OAuth access token') }
        if (netDown(page)) return drop(res)
        const body = await readBody(req)
        const offset = Number(req.headers.offset)
        if (offset > v.received) return gerr(res, 400, 1363037, 'Offset không khớp')
        if (flaky(page)) { const part = body.subarray(0, Math.floor(body.length / 2)); part.copy(v.bytes, offset); v.received = Math.max(v.received, offset + part.length); return drop(res) }
        body.copy(v.bytes, offset)
        v.received = offset + body.length
        return json(res, 200, { success: true })
      }
      const parts = url.pathname.split('/').filter(Boolean)
      if (parts[0] === 'gv') {
        const page = pages.get(parts[1])
        const ct = String(req.headers['content-type'] || '')
        const buf = await readBody(req)
        let form = {}
        if (ct.startsWith('multipart/form-data')) {
          const fd = await new Request('http://x/', { method: 'POST', headers: { 'content-type': ct }, body: buf }).formData()
          for (const [k, val] of fd.entries()) form[k] = typeof val === 'string' ? val : Buffer.from(await val.arrayBuffer())
        } else form = Object.fromEntries(new URLSearchParams(buf.toString('utf8')))
        if (!page || form.access_token !== page.token) return gerr(res, 400, 190, 'Invalid OAuth access token')
        if (netDown(page) || flaky(page)) return drop(res)
        if (form.upload_phase === 'start') {
          const id = 'V' + (++seq)
          const size = Number(form.file_size)
          videos.set(id, { page: parts[1], size, bytes: Buffer.alloc(size), received: 0, finished: false, kind: 'video' })
          return json(res, 200, { upload_session_id: 'S' + id, video_id: id, start_offset: '0', end_offset: String(Math.min(size, world.chunk)) })
        }
        const v = videos.get(String(form.upload_session_id || '').slice(1))
        if (!v) return gerr(res, 400, 100, 'Invalid upload session')
        if (form.upload_phase === 'transfer') {
          const start = Number(form.start_offset)
          const chunk = form.video_file_chunk
          if (start > v.received || !Buffer.isBuffer(chunk)) return gerr(res, 400, 1363037, 'Invalid start offset')
          chunk.copy(v.bytes, start)
          v.received = Math.max(v.received, start + chunk.length)
          return json(res, 200, { start_offset: String(v.received), end_offset: String(Math.min(v.size, v.received + world.chunk)) })
        }
        if (form.upload_phase === 'finish') {
          if (v.received < v.size) return gerr(res, 400, 1363019, 'Upload chưa xong')
          v.finished = true
          v.description = form.description
          return publish(page, res, () => json(res, 200, { success: true }))
        }
      }
      if (req.method === 'GET' && parts.length === 1 && url.searchParams.get('fields') === 'access_token') {
        const page = pages.get(parts[0])
        if (!page) return gerr(res, 400, 100, `Unsupported get request. Object with ID '${parts[0]}' does not exist, cannot be loaded due to missing permissions`, 33)
        page.tokenCalls++
        if (url.searchParams.get('access_token') !== USER_TOKEN) return gerr(res, 400, 190, 'Invalid OAuth access token')
        if (netDown(page)) return drop(res)
        if (page.fate === 'not-managed') return json(res, 200, { id: parts[0], name: page.name })
        return json(res, 200, { id: parts[0], access_token: page.token })
      }
      if (req.method === 'GET' && parts.length === 1 && videos.has(parts[0])) {
        const v = videos.get(parts[0])
        const page = pages.get(v.page)
        if (url.searchParams.get('access_token') !== page.token) return gerr(res, 400, 190, 'Invalid OAuth access token')
        if (url.searchParams.get('fields') === 'status') return json(res, 200, { id: parts[0], status: { uploading_phase: { status: 'in_progress', bytes_transferred: v.received } } })
        if (!v.finished) return json(res, 200, { id: parts[0], status: { video_status: 'upload_complete' } })
        if (page.fate === 'proc-error') return json(res, 200, { id: parts[0], status: { video_status: 'error', processing_phase: { status: 'error', error: { message: 'Video resolution too low' } } } })
        if (page.fate === 'proc-slow') return json(res, 200, { id: parts[0], status: { video_status: 'processing', processing_phase: { status: 'in_progress' } } })
        return json(res, 200, { id: parts[0], permalink_url: v.kind === 'reels' ? `/reel/${parts[0]}` : `/${v.page}/videos/${parts[0]}`,
          status: { video_status: 'ready', processing_phase: { status: 'complete' }, publishing_phase: { status: 'complete', publish_status: 'published' } } })
      }
      if (req.method === 'POST' && parts.length === 2) {
        const page = pages.get(parts[0])
        const buf = await readBody(req)
        const ct = String(req.headers['content-type'] || '')
        const form = ct.startsWith('multipart/form-data') ? {} : Object.fromEntries(new URLSearchParams(buf.toString('utf8')))
        if (!page) return gerr(res, 400, 100, 'Unknown page')
        if (netDown(page) || flaky(page)) return drop(res)
        if (parts[1] === 'photos') { world.photoSeq = (world.photoSeq || 0) + 1; return json(res, 200, { id: 'PH' + world.photoSeq }) }
        if (parts[1] === 'feed') {
          if (form.access_token !== page.token) return gerr(res, 400, 190, 'Invalid OAuth access token')
          if (page.fate === 'feed-reject') return gerr(res, 400, 368, 'Bạn tạm thời bị chặn thực hiện thao tác này.', 1404078)
          return publish(page, res, () => json(res, 200, { id: `${parts[0]}_${++seq}` }))
        }
        if (parts[1] === 'video_reels') {
          if (form.access_token !== page.token) return gerr(res, 400, 190, 'Invalid OAuth access token')
          if (form.upload_phase === 'start') {
            if (page.fate === 'reels-limit') return gerr(res, 400, 4, 'Application request limit reached')
            const id = 'R' + (++seq)
            videos.set(id, { page: parts[0], size: world.videoSize, bytes: Buffer.alloc(world.videoSize), received: 0, finished: false, kind: 'reels' })
            return json(res, 200, { video_id: id, upload_url: `${world.base}/rupload/video-upload/v27.0/${id}` })
          }
          if (form.upload_phase === 'finish') {
            const v = videos.get(form.video_id)
            if (!v || v.received < v.size) return gerr(res, 400, 1363019, 'Upload chưa xong')
            if (page.fate === 'reels-spec') return gerr(res, 400, 1363128, 'Video không đúng quy cách Reels')
            v.finished = true
            v.description = form.description
            return publish(page, res, () => json(res, 200, { success: true }))
          }
        }
      }
      json(res, 404, { error: { message: `no route ${req.method} ${url.pathname}`, code: 803 } })
    } catch (error) {
      json(res, 500, { error: { message: String(error && error.message), code: 1 } })
    }
  })
  return new Promise(resolve => server.listen(0, '127.0.0.1', () => {
    world.base = `http://127.0.0.1:${server.address().port}`
    resolve({ videos, close: () => new Promise(r => { server.closeAllConnections?.(); server.close(() => r()) }) })
  }))
}

// ---------------------------------------------------------------- Dữ liệu
function realPages(dir) {
  if (!dir) return []
  try { return JSON.parse(fs.readFileSync(path.join(dir, 'pages.json'), 'utf8')).map(p => ({ uid: String(p.uid), name: String(p.name || '') })) } catch { return [] }
}
function realContents(dir) {
  if (!dir) return []
  try { return JSON.parse(fs.readFileSync(path.join(dir, 'errors-contents.json'), 'utf8')).contents.filter(Boolean) } catch { return [] }
}
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'fanpage-sched-media-'))
function makeFile(name, size, seed) {
  const file = path.join(TMP, name)
  const buf = Buffer.alloc(size)
  let x = seed || 7
  for (let i = 0; i < size; i++) { x = (x * 1103515245 + 12345) & 0x7fffffff; buf[i] = x & 0xff }
  fs.writeFileSync(file, buf)
  return { file, buf }
}

function workflow326() {
  // Workflow 326 production (đọc chỉ đọc 04/12/2026), giữ đúng các node của nhánh API (nhánh giao diện không chạy ở chế độ API).
  return { id: WORKFLOW_ID, name: '[engine] facebook_page_post', defaultVariables: { published: true, businessUrl: BUSINESS, pagePostMode: 'api',
    campaignContentPreparationVersion: 1 },
  nodes: [
    { id: 'if_copy_source', blockId: 2838, blockName: 'if_else', systemType: 'ifElse', config: { condition: 'vars.copyContentFromSource === true && !!vars.sourceLink' } },
    { id: 'merge_source', blockId: 2840, blockName: 'merge', systemType: 'merge', config: { mode: 'any' } },
    { id: 'if_ui_mode', blockId: 2838, blockName: 'if_else', systemType: 'ifElse', config: { condition: "vars.pagePostMode === 'ui'" } },
    { id: 'post_page_api', blockId: 2878, blockName: 'fb_page_post_api', config: { screenshotCaptureOn: 'failure', screenshotCaptureTiming: 'after' } }
  ],
  edges: [
    { id: 'e-if-copy-false', source: 'if_copy_source', target: 'merge_source', sourceHandle: 'false' },
    { id: 'e-merge-if-ui', source: 'merge_source', target: 'if_ui_mode' },
    { id: 'e-if-ui-false', source: 'if_ui_mode', target: 'post_page_api', sourceHandle: 'false' }
  ] }
}

// ---------------------------------------------------------------- Chạy
async function main() {
  const { mod } = await loadScheduler()
  const PageController = await loadPageController()
  const cluster = startCluster({ port: PORT, label: 'aka-fanpage-sched-', timeoutMs: 1_800_000 })
  const db = await cluster.connect()
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'aka-fanpage-userdata-'))
  const problems = []
  const stats = { fates: {}, checked: {}, outcomes: {}, runs: 0, pages: 0 }
  try {
    await buildFacebookFixture(db)
    await applyFacebookMigrations(db)
    for (const name of FACEBOOK_POLICY_MIGRATIONS) await db.query(readMigration(name))
    await applyV563(db)
    await applyV575(db)
    await applyV591(db)
    await applyV597(db)
    await db.query(`ALTER TABLE public.auto_outcome_policies ADD COLUMN IF NOT EXISTS target_check_enabled boolean,
      ADD COLUMN IF NOT EXISTS target_check_days integer, ADD COLUMN IF NOT EXISTS streak_after_delivery text`)
    await db.query(`BEGIN; ${V659.coreSql}\n${V659.reportPatchSql(V659.REPORT_OLD, V659.REPORT_NEW, null, null, 'v659')}\nCOMMIT;`)
    const live = V.LIVE
    await db.query(`INSERT INTO public.auto_blocks (id, name, code, category) VALUES ($1, $2, $3, 'facebook'), ($4, $5, $6, 'facebook')`,
      [V.BLOCK.sourceId, live.sourceBlock.name, live.sourceBlock.code ?? live.block.code, V.BLOCK.id, V.BLOCK.name, live.block.code])
    await db.query(`INSERT INTO public.auto_engine_block_copies (engine_block_id, source_block_id, source_md5_at_copy, engine_md5_at_copy) VALUES ($1, $2, $3, $3)`,
      [V.BLOCK.id, V.BLOCK.sourceId, V.BLOCK.oldMd5])
    const s = live.step
    await db.query(`INSERT INTO public.auto_engine_block_steps (id, block_id, step_kind, action_code, commit_level, send_ops, result_mode, reviewed_code_md5, note)
      VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7, $8, $9)`,
      [s.id, s.block_id, s.step_kind, s.action_code, s.commit_level, JSON.stringify(s.send_ops), s.result_mode, s.reviewed_code_md5, s.note])
    await db.query(`INSERT INTO public.auto_system_settings (key, value) VALUES ('engine.error_watch', '{"enabled":true,"knownCodes":[]}') ON CONFLICT (key) DO NOTHING`)
    await db.query(readMigration(`${V.NAME}.sql`))
    for (const [id, name] of [[2838, 'if_else'], [2840, 'merge']]) {
      await db.query(`INSERT INTO public.auto_blocks (id, name, code) VALUES ($1, $2, '') ON CONFLICT (id) DO NOTHING`, [id, `${name}_${id}`])
    }
    await db.query(`INSERT INTO public.auto_workflows (id, name, nodes, edges) VALUES ($1, '[engine] facebook_page_post', '[]', '[]')`, [WORKFLOW_ID])
    await db.query(`INSERT INTO public.auto_engine_workflows (purpose, workflow_id) VALUES ('facebook_page_post', $1)`, [WORKFLOW_ID])

    const STAFF = 9301, ORG = 631
    await db.query(`INSERT INTO public.org_organization (id, name) VALUES ($1, 'Fanpage') ON CONFLICT DO NOTHING`, [ORG])
    await db.query(`INSERT INTO public.org_staff (id, organization_id, username, password) VALUES ($1, $2, 'fanpage', 'pw')`, [STAFF, ORG])
    await db.query(`INSERT INTO public.org_organization_product (organization_id, product_id, package_type, expiration_date)
      VALUES ($1, 3, 'paid', now() + interval '30 days')`, [ORG])
    await db.query(`UPDATE public.auto_system_settings SET value = $1 WHERE key = 'engine.facebook'`, [JSON.stringify({ mode: 'orgs', organizationIds: [ORG] })])

    globalThis.__fbTest = {
      userData, client: fakeClient(db), runs: [], runSteps: [],
      user: { staffId: STAFF, organizationId: ORG, facebookEngineV2: true, campaignEngineV2: false,
        entitlements: { facebookCore: true, facebookFanpage: true, email: false, zalo: false, sms: false } },
      blocks: new Map([[2878, { id: 2878, name: 'fb_page_post_api', code: V.NEW_CODE, configSchema: [], defaultConfig: {}, isBuiltin: false }],
        [2838, { id: 2838, name: 'if_else', code: '', configSchema: [], defaultConfig: {}, isBuiltin: true }],
        [2840, { id: 2840, name: 'merge', code: '', configSchema: [], defaultConfig: {}, isBuiltin: true }]]),
      workflows: new Map([[WORKFLOW_ID, workflow326()]])
    }
    const one = async (sql, args = []) => (await db.query(sql, args)).rows[0]
    const progress = []
    const mapCampaign = row => row && ({
      id: Number(row.id), name: row.name, actionId: row.action_id, accountId: Number(row.account_id), staffId: Number(row.staff_id),
      organizationId: Number(row.organization_id), status: row.status, note: row.note, content: row.content ?? 'Nội dung',
      extraSettings: row.extra_settings || {}, images: row.images || [], isDelete: row.is_delete, updatedAt: row.updated_at, schedule: row.schedule,
      dataTargetSourceMode: 'direct'
    })
    const facade = new Proxy({
      getCampaign: async id => mapCampaign(await one('SELECT * FROM public.auto_campaigns WHERE id = $1', [id])),
      getCampaignAction: async id => ({ id, limitCheckActionCodes: id === 'facebook_page_post' ? ['fb_post_page'] : [] }),
      listCampaignInputData: async campaignId => (await db.query('SELECT * FROM public.auto_campaign_input_data WHERE campaign_id = $1 ORDER BY id',
        [campaignId])).rows.map(r => ({ id: Number(r.id), campaignId: Number(r.campaign_id), name: r.name, uid: r.uid, status: r.status, isDelete: r.is_delete })),
      updateCampaign: async (id, patch) => {
        if (patch.extraSettings) await db.query('UPDATE public.auto_campaigns SET extra_settings = $2 WHERE id = $1', [id, JSON.stringify(patch.extraSettings)])
        return mapCampaign(await one('SELECT * FROM public.auto_campaigns WHERE id = $1', [id]))
      },
      appendCampaignLog: async (id, message) => {
        progress.push(message)
        const row = await one('SELECT id, name, account_id FROM public.auto_campaigns WHERE id = $1', [id])
        return { id: Number(row.id), name: row.name, accountId: Number(row.account_id), accountName: 'FB' }
      },
      getAccount: async id => ({ id, name: 'FB', flatformType: 'facebook', status: 'chờ xử lý', loginStatus: 'đã đăng nhập' }),
      updatePendingUnclaimedCampaignNote: async (id, _updatedAt, note) => mapCampaign(await one(`UPDATE public.auto_campaigns SET note = $2
        WHERE id = $1 AND status = 'chờ xử lý' RETURNING *`, [id, note])),
      reviseEnginePausedCampaignNote: async (id, expected, note) => mapCampaign(await one(`UPDATE public.auto_campaigns SET note = $3
        WHERE id = $1 AND status = 'tạm dừng' AND note = $2 RETURNING *`, [id, expected, note])),
      createCampaignDetail: async () => { throw new Error('bộ cũ ghi thẳng lịch sử') },
      getErrorPolicy: async () => null,
      getAccountRateLimitStatus: async () => ({ ok: true, dailyLimit: 1000, dailyActionCount: 0, windowLimit: 1000, windowActionCount: 0 }),
      updateCampaignInputData: async (id, patch) => {
        await db.query(`UPDATE public.auto_campaign_input_data SET status = coalesce($2, status), note = $3 WHERE id = $1`, [id, patch.status ?? null, patch.note ?? null])
        return null
      },
      listCampaignDetailsByInputData: async inputDataId => (await db.query(`SELECT * FROM public.auto_campaign_details WHERE input_data_id = $1`,
        [inputDataId])).rows.map(r => ({ campaignId: Number(r.campaign_id), actionName: r.action_name, status: r.status, data: r.data })),
      listCampaignDetailsByCampaign: async campaignId => (await db.query(`SELECT * FROM public.auto_campaign_details WHERE campaign_id = $1`,
        [campaignId])).rows.map(r => ({ campaignId: Number(r.campaign_id), actionName: r.action_name, status: r.status, data: r.data })),
      setDesktopCampaignStatusV2: async (id, _accountId, status) => (await one(`UPDATE public.auto_campaigns SET status = $2
        WHERE id = $1 AND status IS DISTINCT FROM $2 RETURNING id`, [id, status])) ? { ok: true } : { ok: false, reason: 'already_target' }
    }, { get(target, key) { if (key in target) return target[key]; return async () => null } })

    const Scheduler = mod.CampaignScheduler
    const mainWindow = { webContents: { send() {} }, isDestroyed: () => false }
    const webviewRegistry = { isRegistered: () => true, listRegistered: () => [], getWebContentsId: () => null }
    const scheduler = new Scheduler(facade, webviewRegistry, mainWindow, undefined, undefined, undefined, { runtimeTarget: 'desktop' })
    scheduler.running = true
    let page = null
    scheduler.backgroundPages = { getOrCreate: () => page, destroy() {}, destroyAll() {}, createTemporary() { return { page } } }
    Object.assign(scheduler, { startBackgroundPreview() {}, stopBackgroundPreview() {}, selectAutomationBrowser() {}, broadcastCampaignUpdate() {} })
    // Bài kiểm rút thời gian chờ của block (gửi lại 2 / 10 / 30 giây, hỏi trạng thái 10 giây, chờ xử lý 10 phút) qua biến; mọi thứ khác như thật.
    const buildVariablesV2 = scheduler.buildVariablesV2.bind(scheduler)
    scheduler.buildVariablesV2 = async (...args) => ({ ...(await buildVariablesV2(...args)),
      pageUploadRetryMs: [5, 5, 5], pageVideoPollMs: 30, pageVideoProcessWaitMs: 400 })

    const r = rng(SEED * 104729 + 7)
    const pool = realPages(REAL)
    const contents = realContents(REAL)
    let nextId = 880000
    const unlock = accountId => db.query(`UPDATE public.auto_account_action_status SET is_disable = false, date_enable = now() - interval '1 second'
      WHERE account_id = $1`, [accountId])

    for (let c = 0; c < CASES; c++) {
      const kind = r.pick(['image', 'image', 'text', 'video', 'video', 'reels'])
      const fatesFor = kind === 'reels' ? ['ok', 'ok', 'net-down', 'net-once', 'not-managed', 'proc-error', 'proc-slow', 'finish-lost', 'reels-limit', 'reels-spec', 'flaky']
        : kind === 'video' ? ['ok', 'ok', 'net-down', 'net-once', 'not-managed', 'proc-error', 'proc-slow', 'finish-lost', 'flaky']
          : ['ok', 'ok', 'net-down', 'not-managed', 'finish-lost', 'feed-reject', 'flaky']
      const count = r.int(1, 5)
      const used = new Set()
      const world = { pages: new Map(), run: 0, requests: 0, chunk: r.pick([64 * 1024, 256 * 1024, 1024 * 1024]), videoSize: 0 }
      for (let i = 0; i < count; i++) {
        let p = pool.length && r.bool(0.7) ? r.pick(pool) : { uid: String(100000000000000 + r.int(1, 9e8)), name: r.pick(['Shop Hoa Mai', 'Tiệm "Bánh" 🍰', '']) }
        if (used.has(p.uid)) continue
        used.add(p.uid)
        const fate = r.pick(fatesFor)
        stats.fates[fate] = (stats.fates[fate] || 0) + 1
        world.pages.set(p.uid, { uid: p.uid, name: p.name, fate, token: PAGE_TOKEN_PREFIX + p.uid, published: false, publishCount: 0, tokenCalls: 0 })
      }
      let media = []
      let video = null
      if (kind === 'image') media = Array.from({ length: r.int(1, 3) }, (_, i) => makeFile(`a${c}-${i}.jpg`, r.int(200, 20000), i + 1).file)
      if (kind === 'video' || kind === 'reels') {
        video = makeFile(`clip-${c}.${r.pick(['mp4', 'MP4', 'mov'])}`, r.int(30_000, 2_000_000), c + 3)
        world.videoSize = video.buf.length
        media = [video.file]
      }
      const graph = await fakeGraph(rng(SEED * 31 + c), world)
      const account = ++nextId, campaign = ++nextId
      await db.query(`INSERT INTO public.auto_accounts (id, name, flatform_type, login_status, status, is_active, is_delete, staff_id, organization_id,
          is_zalo_server, is_zalo_show_web) OVERRIDING SYSTEM VALUE VALUES ($1, 'FB', 'facebook', 'đã đăng nhập', 'chờ xử lý', true, false, $2, $3, false, false)`,
        [account, STAFF, ORG])
      const content = kind === 'text' || r.bool(0.7) ? (contents.length ? r.pick(contents) : 'Bài mới hôm nay') : ''
      await db.query(`INSERT INTO public.auto_campaigns (id, name, action_id, account_id, status, schedule, is_delete, staff_id, organization_id, schedule_type,
          content, extra_settings, images) OVERRIDING SYSTEM VALUE VALUES ($1, 'Đăng fanpage', 'facebook_page_post', $2, 'chờ xử lý', now() - interval '1 minute', false,
          $3, $4, 'daily', $5, $6, $7)`, [campaign, account, STAFF, ORG, content || (kind === 'text' ? 'Bài chỉ có chữ' : ''),
        JSON.stringify({ pagePostMode: 'api', postAsReels: kind === 'reels', imageOption: 'all', actionLimits: { sleepBetweenActions: 0 } }), JSON.stringify(media)])
      const inputIds = new Map()
      for (const p of world.pages.values()) {
        const id = ++nextId
        await db.query(`INSERT INTO public.auto_campaign_input_data (id, campaign_id, name, uid, status, is_delete) OVERRIDING SYSTEM VALUE
          VALUES ($1, $2, $3, $4, 'chờ xử lý', false)`, [id, campaign, p.name, p.uid])
        inputIds.set(p.uid, id)
      }
      const accountObj = { id: account, name: 'FB', flatformType: 'facebook', status: 'chờ xử lý', loginStatus: 'đã đăng nhập', staffId: STAFF,
        organizationId: ORG, accountGroupSettings: { sleepBetweenActions: 0 } }
      // Trang chạy ngầm: PageController thật cho apiCall / fileInfo; đổi host Facebook sang Facebook giả; mã Business đọc được từ trang.
      let url = r.bool(0.7) ? BUSINESS : 'https://www.facebook.com/'
      page = Object.create(PageController.prototype)
      const realApiCall = PageController.prototype.apiCall
      Object.assign(page, {
        getURL: () => url, isConnected: () => true,
        async navigate(target) { url = target },
        async evaluate(code) {
          const text = String(code)
          if (text.includes('EAAG')) return USER_TOKEN
          if (text.includes('aka:page-dom')) return '<html><body></body></html>'
          if (text.includes('aka:page-sign-texts')) return []
          return null
        },
        async getCookieHeader() { return 'c_user=1; xs=2' },
        async captureJpeg() { return Buffer.from([0xff, 0xd8, 0xff, 0xd9]) },
        apiCall(opts) {
          const rewrite = u => String(u).replace('https://graph-video.facebook.com', world.base + '/gv').replace('https://rupload.facebook.com', world.base + '/rupload')
            .replace('https://graph.facebook.com', world.base)
          return realApiCall.call(this, { ...opts, url: rewrite(opts.url) })
        }
      })

      const allLines = []
      let support = scheduler.engineRunner.support(accountObj, await facade.getCampaign(campaign))
      for (let i = 0; i < 20 && !support.ok && support.reason === 'catalog_loading'; i++) {
        await new Promise(res => setTimeout(res, 200))
        support = scheduler.engineRunner.support(accountObj, await facade.getCampaign(campaign))
      }
      const where = { seed: SEED, case: c, kind, fates: [...world.pages.values()].map(p => p.fate) }
      if (!support.ok) { problems.push({ what: 'bộ chạy không nhận chiến dịch đăng fanpage', support, ...where }); await graph.close(); continue }
      for (let run = 1; run <= 6; run++) {
        world.run = run
        const before = await one(`SELECT status FROM public.auto_campaigns WHERE id = $1`, [campaign])
        const pending = await one(`SELECT count(*)::int AS n FROM public.auto_campaign_input_data WHERE campaign_id = $1 AND status = 'chờ xử lý'
          AND coalesce(schedule, now() - interval '1 second') <= now()`, [campaign])
        if (before.status === 'tạm dừng' || before.status === 'hoàn thành' || (pending && pending.n === 0)) break
        await db.query(`UPDATE public.auto_campaigns SET schedule = now() - interval '1 minute' WHERE id = $1`, [campaign])
        progress.length = 0
        const result = await scheduler.engineRunner.run(accountObj, await facade.getCampaign(campaign))
        stats.runs++
        allLines.push(...progress)
        if (result?.reason === 'error') problems.push({ what: 'lượt chạy lỗi', result, run, ...where })
        await unlock(account)
      }
      // ---- Bất biến
      const details = (await db.query(`SELECT input_data_id, action_code, status, log, data, counts_toward_limit, error_code FROM public.auto_campaign_details
        WHERE campaign_id = $1 ORDER BY id`, [campaign])).rows
      const inputs = new Map((await db.query(`SELECT id, status, note FROM public.auto_campaign_input_data WHERE campaign_id = $1`, [campaign])).rows
        .map(row => [Number(row.id), row]))
      const outcomes = (await db.query(`SELECT input_data_id, error_code, phase, ok, delivery_state, signal FROM public.auto_engine_outcomes o
        JOIN public.auto_engine_target_runs t ON t.id = o.target_run_id WHERE o.campaign_id = $1 ORDER BY o.created_at`, [campaign]).catch(async () =>
        (await db.query(`SELECT NULL::bigint AS input_data_id, error_code, phase, ok, delivery_state, signal FROM public.auto_engine_outcomes WHERE campaign_id = $1`, [campaign]))))
        .rows
      const camp = await one(`SELECT status, note FROM public.auto_campaigns WHERE id = $1`, [campaign])
      for (const o of outcomes) stats.outcomes[o.error_code || 'ok'] = (stats.outcomes[o.error_code || 'ok'] || 0) + 1
      const dbText = JSON.stringify([details, outcomes, camp, allLines])
      for (const p of world.pages.values()) if (dbText.includes(p.token)) problems.push({ what: 'lộ mã Page trong DB / tiến trình', ...where })
      if (dbText.includes(USER_TOKEN)) problems.push({ what: 'lộ mã Business trong DB / tiến trình', ...where })
      for (const p of world.pages.values()) {
        stats.pages++
        const id = inputIds.get(p.uid)
        const input = inputs.get(id)
        const rows = details.filter(d => Number(d.input_data_id) === id && d.action_code === 'fb_post_page')
        const success = rows.filter(d => d.status === 'thành công')
        const pw = { ...where, page: p.uid, fate: p.fate, input: input && input.status, note: input && input.note, rows: rows.map(d => [d.status, d.error_code, String(d.log).slice(0, 120)]),
          publishCount: p.publishCount, camp: camp.status }
        if (p.publishCount > 1) problems.push({ what: 'đăng một Page hơn một lần', ...pw })
        if (success.length > 1) problems.push({ what: 'hơn một dòng thành công cho một Page', ...pw })
        if (success.length && !p.published) problems.push({ what: 'dòng thành công mà Facebook chưa đăng', ...pw })
        if (p.published && input.status === 'chờ xử lý') problems.push({ what: 'đã đăng mà data còn chờ (sẽ đăng lại)', ...pw })
        const videoKind = kind === 'video' || kind === 'reels'
        const label = kind === 'reels' ? 'Reels' : 'video'
        // Kỳ vọng theo số phận.
        const expectClosedFail = () => {
          if (input.status !== 'hoàn thành' || success.length || !rows.some(d => d.status !== 'thành công')) problems.push({ what: `số phận ${p.fate}: data phải đóng kèm dòng thất bại`, ...pw })
        }
        if (camp.status === 'tạm dừng' && !['net-down', 'net-once'].includes(p.fate)) {
          // Chiến dịch tạm dừng vì Page khác (vd mất mạng 4 lần liền): Page chưa tới lượt có thể còn chờ.
          if (input.status === 'chờ xử lý' && !p.published) { stats.skipped = (stats.skipped || 0) + 1; continue }
        }
        if (camp.status === 'tạm dừng' && p.fate === 'net-once' && videoKind && input.status === 'chờ xử lý' && !p.published && !rows.length) {
          // Vòng 12 (mẫu thật 04/12/2026): data NET01 về hàng đợi được lấy lại đầu tiên (nhận data theo id), nên Page mất mạng mãi ở id nhỏ hơn
          // làm chiến dịch dừng sau 4 lần liền (V659) trước khi Page mất mạng một lần tới lượt chạy lại; Page này vẫn chờ, chưa đăng: đúng thiết kế.
          if (!/mạng/i.test(String(camp.note || ''))) problems.push({ what: 'chiến dịch tạm dừng mà ghi chú không nói mất mạng', ...pw })
          stats.skipped = (stats.skipped || 0) + 1
          continue
        }
        stats.checked[p.fate] = (stats.checked[p.fate] || 0) + 1
        if (p.fate === 'ok' || p.fate === 'flaky' || (p.fate === 'net-once' && videoKind)) {
          if (p.fate === 'flaky' && !success.length) {
            if (!p.published && input.status === 'chờ xử lý' && camp.status !== 'tạm dừng' && videoKind) problems.push({ what: 'Page chập chờn còn chờ mà chiến dịch đã dừng chạy', ...pw })
            continue
          }
          if (!p.published || success.length !== 1 || input.status !== 'hoàn thành') problems.push({ what: `số phận ${p.fate}: phải đăng đúng một lần`, ...pw })
          else if (videoKind && !String(success[0].log).startsWith(`Đăng ${label} thành công lên Page`)) problems.push({ what: 'câu lịch sử đăng video sai', ...pw })
          else if (videoKind && success[0].data?.mediaKind !== kind) problems.push({ what: 'thiếu mediaKind ở dòng lịch sử video', ...pw })
        } else if (p.fate === 'net-down' || (p.fate === 'net-once' && !videoKind)) {
          if (p.published) problems.push({ what: 'mất mạng mà vẫn đăng', ...pw })
          if (videoKind) {
            if (input.status !== 'chờ xử lý') problems.push({ what: 'video mất mạng: data phải về hàng đợi (NET01)', ...pw })
            if (rows.length) problems.push({ what: 'video mất mạng: không ghi dòng lịch sử', ...pw })
          } else if (p.fate === 'net-once' && input.status === 'chờ xử lý' && camp.status !== 'tạm dừng') {
            problems.push({ what: 'ảnh mất mạng một lần: data không được kẹt chờ', ...pw })
          }
        } else if (p.fate === 'not-managed') {
          expectClosedFail()
          if (!rows.some(d => String(d.log).includes('không quản lý Page'))) problems.push({ what: 'FB58: thiếu câu "Nick này không quản lý Page"', ...pw })
          if (rows.some(d => d.counts_toward_limit)) problems.push({ what: 'FB58 tính lượt', ...pw })
        } else if (p.fate === 'proc-error') {
          if (!p.published || p.publishCount !== 1) problems.push({ what: 'proc-error: phải đăng đúng một lần', ...pw })
          expectClosedFail()
          if (!rows.some(d => String(d.log).includes('Facebook không xử lý được video'))) problems.push({ what: 'FB59 sau khi đăng: thiếu câu', ...pw })
        } else if (p.fate === 'proc-slow') {
          if (success.length !== 1 || input.status !== 'hoàn thành' || !String(success[0].log).includes('Facebook đang xử lý video')) {
            problems.push({ what: 'quá 10 phút: phải ghi "Facebook đang xử lý video", data đóng', ...pw })
          }
        } else if (p.fate === 'finish-lost') {
          if (p.publishCount !== 1) problems.push({ what: 'mất câu trả lời sau khi đăng: phải đăng đúng một lần', ...pw })
          if (input.status !== 'hoàn thành') problems.push({ what: 'mất câu trả lời sau khi đăng: data phải đóng (không đăng lại)', ...pw })
        } else if (p.fate === 'reels-limit') {
          if (p.published || input.status === 'hoàn thành') problems.push({ what: 'FB61: data phải hẹn lại, chưa đăng', ...pw })
          if (!outcomes.some(o => o.error_code === 'err_fb_page_reels_daily_limit')) problems.push({ what: 'FB61: thiếu kết quả', ...pw })
        } else if (p.fate === 'reels-spec') {
          if (p.published) problems.push({ what: 'FB60: không được đăng', ...pw })
          expectClosedFail()
        } else if (p.fate === 'feed-reject') {
          if (p.published) problems.push({ what: 'bài bị từ chối mà ghi đã đăng', ...pw })
          expectClosedFail()
        }
      }
      // Video: mọi bài đã đăng nhận đúng từng byte.
      if (video) for (const v of graph.videos.values()) if (v.finished && !v.bytes.equals(video.buf)) problems.push({ what: 'video Facebook nhận khác tệp', ...where })
      // Tiến trình phần trăm: không lùi trong một lần tải.
      let last = -1, lastPage = ''
      for (const line of allLines) {
        const m = /Đang tải video lên Page "(.*)": (\d+)%/.exec(line)
        if (!m) continue
        const pct = Number(m[2])
        if (m[1] === lastPage && pct < last && pct !== 0) problems.push({ what: 'tiến trình phần trăm lùi', line, ...where })
        last = pct; lastPage = m[1]
      }
      await graph.close()
    }
  } finally {
    await db.end().catch(() => undefined)
    cluster.stop()
    fs.rmSync(TMP, { recursive: true, force: true })
  }
  console.log(JSON.stringify({ seed: SEED, cases: CASES, ...stats, problems: problems.length }))
  for (const p of problems.slice(0, 25)) console.log('VẤN ĐỀ', JSON.stringify(p).slice(0, 1200))
  console.log(problems.length ? `scheduler-fuzz seed ${SEED}: ${problems.length} vấn đề` : `scheduler-fuzz seed ${SEED}: sạch`)
  process.exit(problems.length ? 1 : 0)
}

main().catch(error => { console.error(error); process.exit(2) })
