// Đường Facebook của engine v2 chạy trong bộ lập lịch Desktop thật (campaignScheduler.ts dựng bằng esbuild): DesktopEngineRunner →
// runUnit (chế độ workflow) → runFacebookEngineTarget → WorkflowEngineV2 + hook → bộ dựng dòng lịch sử của bộ cũ (chế độ thu lại) → hàm
// engine thật trên PostgreSQL 17 cục bộ (V495…V558). Trang Facebook và block là bản giả có cùng hình dạng đầu ra với block production.
// Chạy: node scripts/engine-v2-facebook/desktop-fb-smoke.cjs   (tự chạy lại dưới Electron để nạp better-sqlite3 cho nhật ký)
'use strict'
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { spawnSync } = require('node:child_process')

const ROOT = path.resolve(__dirname, '../..')
if (!process.versions.electron) {
  const electron = require(path.join(ROOT, 'node_modules/electron'))
  const r = spawnSync(electron, [__filename], { stdio: 'inherit', env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' } })
  process.exit(r.status ?? 1)
}

const { build } = require('esbuild')
const { startCluster } = require('../fixtures/campaign-outcome-engine/pg-fixture.cjs')
const { buildFacebookFixture, applyFacebookMigrations, FACEBOOK_POLICY_MIGRATIONS, applyV563SignsOnly, applyV575 } = require('./fixture.cjs')
const V659 = require('../build-v659-sql.cjs')
const V687 = require('../build-v687-sql.cjs')
const V689 = require('../build-v689-sql.cjs')
const V690 = require('../build-v690-sql.cjs')
const V563 = require('../build-v563-sql.cjs')
const V575 = require('../build-v575-sql.cjs')
const V597 = require('../build-v597-sql.cjs')
const V603 = require('../build-v603-sql.cjs')
const V685 = require('../build-v685-sql.cjs')
const V737 = require('../build-v737-sql.cjs')
const V616 = require('../build-v616-sql.cjs')
const V617 = require('../build-v617-sql.cjs')
const V683 = require('../build-v683-sql.cjs')
const V703 = require('../build-v703-sql.cjs')
const V711 = require('../build-v711-sql.cjs')
const V734 = require('../build-v734-sql.cjs')
const V736 = require('../build-v736-sql.cjs')
const V762 = require('../build-v762-sql.cjs')
const V774 = require('../build-v774-sql.cjs')
const V776 = require('../build-v776-sql.cjs')
const V799 = require('../build-v799-sql.cjs')
const V779 = require('../build-v779-sql.cjs')
const V784 = require('../build-v784-sql.cjs')
const V797 = require('../build-v797-sql.cjs')
const V798 = require('../build-v798-sql.cjs')
const PORT = Number(process.env.FB_DESKTOP_TEST_PORT || 55555)
let checks = 0, failed = 0
// FB_DESKTOP_ONLY=<chữ trong tên ca>: chỉ chạy các ca có tên chứa chữ đó (soạn / dò một ca); để trống thì chạy hết.
const ONLY = String(process.env.FB_DESKTOP_ONLY || '').trim()
async function check(name, fn) {
  if (ONLY && !name.includes(ONLY)) return
  try { await fn(); checks++; console.log(`PASS ${name}`) } catch (error) { failed++; console.log(`FAIL ${name}: ${error.stack || error.message}`) }
}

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
  // readError: yêu cầu đọc block hỏng (mạng) như blockRepository thật khi throwOnError.
  blockRepository: `module.exports = { getBlock: async (id, options = {}) => {
    const t = globalThis.__fbTest; t.blockReads = (t.blockReads || 0) + 1
    if (t.blockReadError && t.blockReadError(Number(id))) { if (options.throwOnError) throw new Error('TypeError: fetch failed'); return null }
    return t.blocks.get(Number(id)) || null } }`,
  runV2Repository: `module.exports = {
    createRun: async run => { const t = globalThis.__fbTest; t.runs.push({ ...run }); return t.runs.length },
    updateRun: async (id, patch) => { Object.assign(globalThis.__fbTest.runs[id - 1], patch) },
    createRunStep: async (runId, step) => { const t = globalThis.__fbTest; t.runSteps.push({ runId, ...step }); return t.runSteps.length },
    updateRunStep: async (id, patch) => { Object.assign(globalThis.__fbTest.runSteps[id - 1], patch) } }`,
  elementV2Repository: `module.exports = { resolveXpathByName: async name => globalThis.__fbTest.elements[name] || ('//missing-' + name) }`,
  facebookPageIdentityRepository: `module.exports = { validateCampaignPageIdentity: async () => undefined }`,
  // Kho khách inbox Page trên máy (SQLite): bài kiểm trả số của mã cuộc trò chuyện (chuỗi = số của chính tài khoản, hoặc cả { number, lookup });
  // mặc định như máy không đọc được kho.
  localAccountContactRepository: `module.exports = { findPageInboxConversation: (accountId, pageUid, customerUid) => {
    const t = globalThis.__fbTest; (t.conversationReads = t.conversationReads || []).push([accountId, pageUid, customerUid])
    if (!t.conversationNumber) throw new Error('Không mở được kho khách trên máy')
    const found = t.conversationNumber(accountId, pageUid, customerUid)
    return found && typeof found === 'object' ? found : { number: found, lookup: found ? 'account' : 'no_customer' } } }`,
  // Thiết lập chạy của FB: bài kiểm đặt ngưỡng block treo nhỏ; còn lại dùng bản thật (đọc auto_system_settings qua client giả).
  fbwrap: `export * from ${JSON.stringify(REPO_FILE)}
import * as real from ${JSON.stringify(REPO_FILE)}
export async function loadFacebookRuntimeSettings() { const s = await real.loadFacebookRuntimeSettings(); return { ...s, ...(globalThis.__fbTest.runtimeSettings || {}) } }`,
  // AI của bộ lập lịch (Q11: đọc ảnh lỗi khi dừng theo chuỗi SYS99): bài kiểm trả câu giả, mặc định báo AI không trả câu.
  aiwrap: `export * from ${JSON.stringify(AI_FILE)}
export async function callAiUsing(code, variables, context) {
  const t = globalThis.__fbTest
  return t.ai ? t.ai(code, variables, context) : { ok: false, error: 'AI không bật trong bài kiểm' }
}`
}

async function loadScheduler() {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'aka-fb-desktop-'))
  const outfile = path.join(out, 'scheduler.cjs')
  await build({
    entryPoints: [path.join(ROOT, 'src/main/services/campaignScheduler.ts')], outfile, bundle: true, platform: 'node', format: 'cjs',
    logLevel: 'error', packages: 'external',
    // Gói ngoài (better-sqlite3 dựng cho Electron…) nạp theo node_modules của repo dù bản dựng nằm ở thư mục tạm.
    banner: { js: `require = require('node:module').createRequire(${JSON.stringify(path.join(ROOT, 'package.json'))});` },
    plugins: [{ name: 'fb-desktop-fixture', setup(plugin) {
      plugin.onResolve({ filter: /^electron$/ }, () => ({ path: 'electron', namespace: 'stub' }))
      plugin.onResolve({ filter: /(\/supabaseClient|\/currentUser|repositories\/(workflowV2Repository|blockRepository|runV2Repository|elementV2Repository|facebookPageIdentityRepository|localAccountContactRepository))$/ },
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

/** Client Supabase giả: rpc → gọi hàm SQL thật; from().select() → SELECT trên PG (đủ cho danh mục / thiết lập). */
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

const FAKE_PAGE_DOM = '<!DOCTYPE html>\n<html lang="vi"><body><div role="main"><h1>Nhóm thử</h1><div role="button">Bạn viết gì đi...</div></div></body></html>'

class FakePage {
  constructor(scenario) {
    this.scenario = scenario
    // scenario.url: trang chạy ngầm đang mở từ đầu lượt (vd Facebook đã chuyển sang trang xác minh / đăng nhập, câu 533).
    this.url = scenario.url ?? 'https://www.facebook.com/groups/g1/'
    this.clicks = []
    this.destroyed = false
    this.hangs = []
  }
  getURL() { return this.url }
  isConnected() { return !this.destroyed }
  destroy() { this.destroyed = true; for (const reject of this.hangs.splice(0)) reject(new Error('Script failed to execute')) }
  hang() { return new Promise((_resolve, reject) => this.hangs.push(reject)) }
  async waitForSelector(sel) {
    if (this.destroyed) throw new Error('Browser page is not connected')
    if (this.scenario.missing?.includes(sel)) throw new Error('waitForSelector timeout: ' + sel)
    return true
  }
  async $(sel) {
    // V616: nút OK của bảng giới thiệu "Bài viết ẩn danh" chỉ có sau khi bấm công tắc (kịch bản đặt anon.okVisible).
    if (sel === ELEMENTS.fb_group_post_anonymous_intro_ok) return this.scenario.anon?.okVisible ? { xpath: sel } : null
    return this.scenario.missing?.includes(sel) ? null : { xpath: sel }
  }
  async click(sel) {
    if (this.destroyed) throw new Error('Browser page is not connected')
    if (this.scenario.hangOn === sel) return this.hang()
    if (this.scenario.notFound?.includes(sel)) throw new Error('Element not found: ' + sel)
    if (this.scenario.clickError?.[sel]) throw new Error(this.scenario.clickError[sel])
    this.scenario.onClick?.(sel)
    this.clicks.push(sel)
    // V762: bấm xong Facebook chuyển sang trang khác mà cú bấm không báo lỗi.
    if (this.scenario.urlAfterClick?.[sel]) this.url = this.scenario.urlAfterClick[sel]
    if (this.scenario.failAfterClick === sel) throw new Error('Script failed to execute')
    if (this.scenario.checkpointAfterClick === sel) { this.url = 'https://www.facebook.com/checkpoint/1501092823525282/'; throw new Error('Element not found: ' + sel) }
  }
  async type() { if (this.destroyed) throw new Error('Browser page is not connected') }
  // V659: lỗi mở trang của Chromium ("ERR_X (-n) loading '<url>'"), như page.navigate production khi mạng / proxy hỏng.
  async navigate(url) {
    if (this.destroyed) throw new Error('Browser page is not connected')
    if (this.scenario.navigateError) throw new Error(`${this.scenario.navigateError} loading '${url}'`)
    // Câu 631: mở trang chủ mà Facebook chuyển sang trang xác minh / đăng nhập.
    this.url = this.scenario.redirectTo ?? url
  }
  captureJpeg() {
    if (this.scenario.captureError) throw new Error(this.scenario.captureError)
    return Promise.resolve(Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0xff, 0xd9]))
  }
  async press(key) { this.clicks.push('press:' + key) }
  async evaluate(code, ...args) {
    if (this.destroyed) throw new Error('Browser page is not connected')
    this.scenario.onEvaluate?.(code)
    // V703: code block 2871 thật (hasVisibleElement): kịch bản trả trạng thái trang theo tên phần tử.
    if (this.scenario.visible && String(code).includes('xpathAll(selector).some(isVisible)')) {
      return this.scenario.visible(String(args[0]).replace('//missing-', '')) === true
    }
    // V616: block đọc trạng thái công tắc "Đăng ẩn danh" (missing / off / on) bằng XPath trong trang.
    if (String(code).includes("getAttribute('aria-checked')")) return this.scenario.anon?.state ?? 'missing'
    // Thời gian block chờ (helpers.sleep có tín hiệu huỷ) trước khi làm tiếp: ca lượt bị ngắt từ ngoài khi block đang chờ.
    if (code === 'typeWaitMs' || code === 'verifyWaitMs' || code === 'sendWaitMs') return this.scenario[code] ?? null
    if (code === 'formClosed') return this.scenario.formClosed !== false
    // Câu block 2871 trả khi hết giờ mà form chưa đóng (V597: câu riêng khi thấy chữ đỏ của Facebook trong hộp Tạo bài viết).
    if (code === 'verifyMessage') return this.scenario.verifyMessage ?? null
    if (code === 'typeError') return this.scenario.typeError ?? null
    // V659: câu lỗi của bước đọc tên danh tính Page (lỗi trên trang, sau khi mở trang chủ được).
    if (code === 'identityError') return this.scenario.identityError ?? null
    // Câu 605: câu block chuyển Page trả khi không chuyển được (ok:false, không ném).
    if (code === 'switchError') return this.scenario.switchError ?? null
    if (code === 'identityIsPage') return this.scenario.identityIsPage ?? false
    if (code === 'joined') return this.scenario.joined === true
    if (code === 'postLink') return this.scenario.postLink ?? ''
    // Bản đọc chữ trên trang để so dấu hiệu lỗi (errorSigns.ts PAGE_SIGN_TEXTS_SCRIPT).
    if (String(code).includes('aka:page-sign-texts')) { this.pageSignReads = (this.pageSignReads ?? 0) + 1; return this.scenario.pageTexts ?? [] }
    // DOM cả trang đọc cùng lúc với ảnh lỗi (errorScreenshots.ts PAGE_DOM_SCRIPT).
    if (String(code).includes('aka:page-dom')) {
      this.domReads = (this.domReads ?? 0) + 1
      if (this.scenario.domError) throw new Error(this.scenario.domError)
      if (this.scenario.domHang) return this.hang()
      return this.scenario.pageDom === undefined ? FAKE_PAGE_DOM : this.scenario.pageDom
    }
    // V734 (câu 20205): block kết bạn 2856 đọc địa chỉ trang (location.href) và dò nút bằng XPath (exists).
    if (String(code).includes('location.href')) { this.hrefReads = (this.hrefReads ?? 0) + 1; return this.url }
    if (String(code).includes('document.evaluate(__args[0]') && this.scenario.exists) return this.scenario.exists(String(args[0]).replace('//missing-', '')) === true
    return null
  }
}

const ELEMENTS = {
  fb_composer_button: '//div[@role="button"][.//span[text()="Bạn viết gì đi..."]]',
  fb_composer_editor: '//div[@contenteditable="true"][@role="textbox"]',
  fb_post_button: '//div[@aria-label="Đăng"][@role="button"]',
  fb_comment_box: '(//div[@role="textbox"][@aria-label="Viết bình luận"])[1]',
  fb_group_feed: '//div[@role="feed"]',
  ...Object.fromEntries(V616.ELEMENTS.map(e => [e.name, e.xpath]))
}

// Block giả có cùng hình dạng đầu ra với block production (đọc 16/11/2026: 27, 30, 2624, 34).
const BLOCKS = [
  { id: 27, name: 'fb_open_composer', code: `
const sel = await helpers.element('fb_composer_button')
try { await page.waitForSelector(sel, { timeout: 100 }) } catch (cause) {
  return { opened: false, actionResult: { actionCode: input.composerActionCode || 'fb_post_group', statusCode: 'campaign_detail_error',
    errorCode: 'err_fb_group_composer_editor_not_found', inputDataId: vars.inputDataId ?? null, operationState: 'not_committed',
    message: 'Không tìm thấy ô đăng bài', data: { error: String(cause.message), source: 'fb_open_composer' } } }
}
await page.click(sel)
return { opened: true }` },
  { id: 28, name: 'fb_type_post_content', code: `const failure = await page.evaluate('typeError')
const typeWait = await page.evaluate('typeWaitMs')
if (typeWait) await helpers.sleep(typeWait, signal)
if (failure) throw new Error(failure)
await page.type(await helpers.element('fb_composer_editor'), 'Nội dung'); return { typed: true }` },
  { id: 30, name: 'fb_click_post_button', code: `
const btn = await helpers.element('fb_post_button')
await page.waitForSelector(btn, { timeout: 100 })
await page.click(btn)
await helpers.sleep(5, signal)
return { posted: true }` },
  { id: 2624, name: 'fb_verify_group_post_form_closed', code: `
const verifyWait = await page.evaluate('verifyWaitMs')
if (verifyWait) await helpers.sleep(verifyWait, signal)
const ok = await page.evaluate('formClosed')
if (!ok) throw new Error('Form đăng bài chưa đóng sau 60 giây')
return { ok: true, posted: true, submitClosed: true, message: 'Form đăng bài đã đóng' }` },
  // Như block 2871 production (V597): hết giờ mà form chưa đóng thì trả ok:false kèm câu (không ném), dòng lịch sử "thất bại" không mã.
  { id: 2626, name: 'v597_verify_group_post_form_closed', code: `
const closed = await page.evaluate('formClosed')
if (closed) { vars.groupPostSubmitted = true; return { ok: true, posted: true, submitClosed: true, message: 'Form đăng bài đã đóng' } }
const message = String(await page.evaluate('verifyMessage') || 'Form đăng bài chưa đóng sau 60 giây')
vars.groupPostSubmitted = false
helpers.log(message)
return { ok: false, posted: false, submitClosed: false, publishTimeoutMs: 60000, message }` },
  { id: 2833, name: 'fb_get_first_group_post_link', code: `return { postUrl: 'https://www.facebook.com/groups/g1/posts/' + (vars.loopIndex ?? 7) + '123/' }` },
  // Chọn nhóm chia sẻ kèm trong hộp đăng bài (block 2794 production): chọn tối đa groupPostShareMaxCount (≤ 3) trong danh sách ứng viên.
  { id: 2794, name: 'fb_select_group_post_share_targets', code: `
const enabled = vars.enableGroupPostShareToJoinedGroups === true
const targets = Array.isArray(vars.groupPostShareTargets) ? vars.groupPostShareTargets : []
const max = Math.min(3, Math.max(0, Math.floor(Number(vars.groupPostShareMaxCount ?? 0))))
if (!enabled || max <= 0 || targets.length === 0) return { enabled, skipped: true, selectedTargets: [] }
const selectedTargets = targets.slice(0, Math.min(max, 2))
return { enabled: true, skipped: false, selectedCount: selectedTargets.length, selectedTargets }` },
  { id: 34, name: 'fb_comment_at_position', code: `
const box = await helpers.element('fb_comment_box')
await page.click(box)
await page.press('Enter')
return { commented: true, position: vars.loopIndex + 1, text: 'Bình luận ' + (vars.loopIndex + 1) }` }
]

const WORKFLOW_ID = 5001
const workflow = () => ({
  id: WORKFLOW_ID, name: '[engine] Đăng nhóm', defaultVariables: {}, edges: [
    { id: 'e1', source: 'open', target: 'gate' }, { id: 'e2', source: 'gate', target: 'type', sourceHandle: 'true' },
    { id: 'e3', source: 'type', target: 'share' }, { id: 'e3b', source: 'share', target: 'post' }, { id: 'e4', source: 'post', target: 'verify' },
    { id: 'e5', source: 'verify', target: 'link' },
    { id: 'e6', source: 'link', target: 'comments' }, { id: 'e7', source: 'comments', target: 'comment', sourceHandle: 'body' }
  ],
  nodes: [
    { id: 'open', blockId: 27, blockName: 'fb_open_composer', config: { composerActionCode: 'fb_post_group' } },
    { id: 'gate', blockId: 0, blockName: 'if_else', systemType: 'ifElse', config: { condition: 'input.opened === true' } },
    { id: 'type', blockId: 28, blockName: 'fb_type_post_content', config: {} },
    { id: 'share', blockId: 2794, blockName: 'fb_select_group_post_share_targets', config: {} },
    { id: 'post', blockId: 30, blockName: 'fb_click_post_button', config: { composerActionCode: 'fb_post_group' } },
    { id: 'verify', blockId: 2624, blockName: 'fb_verify_group_post_form_closed', config: {} },
    { id: 'link', blockId: 2833, blockName: 'fb_get_first_group_post_link', config: {} },
    { id: 'comments', blockId: 0, blockName: 'loop', systemType: 'loop', config: { loopType: 'count', count: 2 } },
    { id: 'comment', blockId: 34, blockName: 'fb_comment_at_position', config: {} }
  ]
})

// Đăng nhóm kèm comment theo đúng chuỗi bước production sau cú Đăng (V563): xác nhận đã đăng (ghi vars.groupPostSubmitted như block 2871),
// lấy link (ghi vars.groupPostPostUrl như block 2873, link lấy từ kịch bản trang), block chỉnh comment = code bản engine V563 thật, rồi cổng
// và vòng comment như workflow "[engine] facebook_group_post" (điều kiện / itemsExpr chép từ production 17/11). Tên trong DB thử khác tên bước
// (DB thử có block giả cùng tên); bộ dựng lịch sử nhận bước theo tên trong node như production.
const ADJUST_BLOCKS = [
  { id: 2625, name: 'v563_verify_group_post_form_closed', code: `vars.groupPostSubmitted = true
return { ok: true, posted: true, submitClosed: true, message: 'Form đăng bài đã đóng' }` },
  { id: 2835, name: 'v563_get_first_group_post_link', code: `const postUrl = String(await page.evaluate('postLink') || '')
vars.groupPostPostUrl = postUrl
return { ok: postUrl.length > 0, postUrl, link: postUrl }` },
  { id: 2874, name: 'v563_adjust_group_post_comments_after_pending', code: V563.ADJUST.newCode }
]
const adjustWorkflow = () => ({
  id: WORKFLOW_ID, name: '[engine] Đăng nhóm', defaultVariables: {}, edges: [
    { id: 'a1', source: 'open', target: 'gate' }, { id: 'a2', source: 'gate', target: 'type', sourceHandle: 'true' },
    { id: 'a3', source: 'type', target: 'post' }, { id: 'a4', source: 'post', target: 'verify' }, { id: 'a5', source: 'verify', target: 'link' },
    { id: 'a6', source: 'link', target: 'adjust' }, { id: 'a7', source: 'adjust', target: 'if_comment' },
    { id: 'a8', source: 'if_comment', target: 'loop_comment', sourceHandle: 'true' },
    { id: 'a9', source: 'loop_comment', target: 'comment', sourceHandle: 'body' }
  ],
  nodes: [
    { id: 'open', blockId: 27, blockName: 'fb_open_composer', config: { composerActionCode: 'fb_post_group' } },
    { id: 'gate', blockId: 0, blockName: 'if_else', systemType: 'ifElse', config: { condition: 'input.opened === true' } },
    { id: 'type', blockId: 28, blockName: 'fb_type_post_content', config: {} },
    { id: 'post', blockId: 30, blockName: 'fb_click_post_button', config: { composerActionCode: 'fb_post_group' } },
    { id: 'verify', blockId: 2625, blockName: 'fb_verify_group_post_form_closed', config: {} },
    { id: 'link', blockId: 2835, blockName: 'fb_get_first_group_post_link', config: {} },
    { id: 'adjust', blockId: 2874, blockName: 'fb_adjust_group_post_comments_after_pending', config: {} },
    { id: 'if_comment', blockId: 0, blockName: 'if_else', systemType: 'ifElse',
      config: { condition: 'vars.enableComment === true && Array.isArray(vars.commentIterations) && vars.commentIterations.length > 0' } },
    { id: 'loop_comment', blockId: 0, blockName: 'loop', systemType: 'loop', config: { loopType: 'forEach', itemsExpr: 'vars.commentIterations' } },
    { id: 'comment', blockId: 34, blockName: 'fb_comment_at_position', config: {} }
  ]
})

// V597: chuỗi bước đăng nhóm tới bước xác nhận như production; form chưa đóng thì workflow production rẽ nhánh if_submitted = false (không
// lấy link, không comment), ở đây dừng ngay sau bước xác nhận.
const v597Workflow = () => ({
  id: WORKFLOW_ID, name: '[engine] Đăng nhóm', defaultVariables: {}, edges: [
    { id: 'v1', source: 'open', target: 'gate' }, { id: 'v2', source: 'gate', target: 'type', sourceHandle: 'true' },
    { id: 'v3', source: 'type', target: 'post' }, { id: 'v4', source: 'post', target: 'verify' }
  ],
  nodes: [
    { id: 'open', blockId: 27, blockName: 'fb_open_composer', config: { composerActionCode: 'fb_post_group' } },
    { id: 'gate', blockId: 0, blockName: 'if_else', systemType: 'ifElse', config: { condition: 'input.opened === true' } },
    { id: 'type', blockId: 28, blockName: 'fb_type_post_content', config: {} },
    { id: 'post', blockId: 30, blockName: 'fb_click_post_button', config: { composerActionCode: 'fb_post_group' } },
    { id: 'verify', blockId: 2626, blockName: 'fb_verify_group_post_form_closed', config: {} }
  ]
})

// Bài bị bỏ qua (nhóm đã biết cần duyệt, chiến dịch bật "bỏ qua nhóm cần duyệt": production chạy fb_skip_group_post_for_known_approval, không
// bấm Đăng) nhưng vòng comment vẫn chạy: workflow chỉ còn lấy link + vòng comment (đọc lượt thật chiến dịch 46878, 02/11).
const commentOnlyWorkflow = () => ({
  id: WORKFLOW_ID, name: '[engine] Đăng nhóm', defaultVariables: {}, edges: [
    { id: 'o1', source: 'link', target: 'comments' }, { id: 'o2', source: 'comments', target: 'comment', sourceHandle: 'body' }
  ],
  nodes: [
    { id: 'link', blockId: 2835, blockName: 'fb_get_first_group_post_link', config: {} },
    { id: 'comments', blockId: 0, blockName: 'loop', systemType: 'loop', config: { loopType: 'count', count: 1 } },
    { id: 'comment', blockId: 34, blockName: 'fb_comment_at_position', config: {} }
  ]
})

// Mời bạn vào nhóm: một block trả nhiều kết quả (actionResults) cho cùng một data (block 2819 production làm theo lô). Như block production,
// block đọc group nhận lời mời và danh sách người mời từ biến (thử thật 17/11: engine từng không truyền các biến này).
const INVITE_WORKFLOW_ID = 5003
const INVITE_GROUP = { facebookGroupInviteTargetGroupUrl: 'https://www.facebook.com/groups/164469482423151', facebookGroupInviteTargetGroupUid: '164469482423151',
  facebookGroupInviteTargetGroupName: 'Nhóm thử' }
const INVITE_BLOCK = { id: 2819, name: 'fb_group_invite', code: `
const groupUrl = String(vars.facebookGroupInviteTargetGroupUrl || '').trim()
const groupName = String(vars.facebookGroupInviteTargetGroupName || '')
const targets = Array.isArray(vars.facebookGroupInviteTargets) ? vars.facebookGroupInviteTargets : []
if (!groupUrl) throw new Error('Link group nhận lời mời không hợp lệ')
if (targets.length !== 1 || Number(targets[0].inputDataId) !== Number(vars.inputDataId) || Number(vars.facebookGroupInviteQuotaCapacity) !== 1
  || !groupName.startsWith('Nhóm thử')) throw new Error('Biến mời vào nhóm sai: ' + JSON.stringify({ targets, cap: vars.facebookGroupInviteQuotaCapacity }))
const id = Number(targets[0].inputDataId)
// Khuôn kết quả của block 2819 production: results theo lô (thử thật 17/11), không phải actionResult.
if (groupName === 'Nhóm thử trống') return { ok: true, submitOk: true, groupUrl, groupName, processedCount: 0, results: [] }
if (groupName === 'Nhóm thử gửi lỗi') return { ok: true, submitOk: false, groupUrl, groupName, processedCount: 1,
  results: [{ inputDataId: id, name: 'Bạn A', status: 'selected', selected: true, message: 'Chưa gửi được lời mời cho Bạn A' }] }
return { ok: true, submitOk: true, groupUrl, groupName, processedCount: 3, results: [
  { inputDataId: id, name: 'Bạn A', status: 'selected', selected: true },
  { inputDataId: id, name: 'Bạn B', status: 'đã là thành viên', message: 'Đã là thành viên của group', countsTowardLimit: false },
  { inputDataId: id, name: 'Bạn C', status: 'không mời được', message: 'Không mời được Bạn C' }
] }` }
const inviteWorkflow = () => ({ id: INVITE_WORKFLOW_ID, name: '[engine] Mời vào nhóm', defaultVariables: {}, edges: [],
  nodes: [{ id: 'group_invite', blockId: 2819, blockName: 'fb_group_invite', config: {} }] })

// Tìm data trong group: không gửi gì, bộ cũ ghi một dòng "Tìm data" không mã thao tác rồi đẩy data đi (anh chốt Q5: đưa vào engine).
const FIND_WORKFLOW_ID = 5004
const FIND_BLOCK = { id: 2605, name: 'fb_find_group_data_summary', code: `
await page.waitForSelector(await helpers.element('fb_group_feed'), { timeout: 100 })
return { uids: ['100001', '100002'], phones: ['0901234567'], linkGroupZalos: [], postLinks: [], groupMembers: [], facebookGroups: [],
  groupUrl: 'https://www.facebook.com/groups/g1', total: 3 }` }
const findWorkflow = () => ({ id: FIND_WORKFLOW_ID, name: '[engine] Tìm data trong group', defaultVariables: {}, edges: [],
  nodes: [{ id: 'summary', blockId: 2605, blockName: 'fb_find_group_data_summary', config: {} }] })
// V752: workflow tìm data group có vòng lặp lượt tìm (block hệ thống "[engine] loop" 2839) như production sau V752: mở group đặt
// vars.findDataGroupPasses, thân vòng đọc feed, xong vòng thì tổng kết. So với workflow không vòng lặp (production trước V752): thân vòng lỗi
// thì kết quả phải y như bước đó lỗi khi không có vòng lặp (không thêm lỗi chung "Body iteration" của vòng lặp).
const FIND_LOOP_BLOCKS = [
  { id: 2838, name: '[engine] if_else', code: '' }, { id: 2839, name: '[engine] loop', code: '' }, { id: 2840, name: '[engine] merge', code: '' },
  { id: 9701, name: 'fb_open_group_discussion', code: `vars.findDataResults = { uids: [] }
vars.findDataGroupPasses = vars.isFindInGroupByKeywords === true
  ? [{ mode: 'group_search', keyword: 'a', index: 0, total: 2 }, { mode: 'group_search', keyword: 'b', index: 1, total: 2 }]
  : [{ mode: 'feed', keyword: '', index: 0, total: 1 }]
return { groupUrl: 'https://www.facebook.com/groups/g1' }` },
  { id: 9702, name: 'fb_collect_group_posts', code: `
await page.waitForSelector(await helpers.element('fb_group_feed'), { timeout: 100 })
if (!vars.loopItem || vars.loopItem.index === 0) vars.findDataResults.uids.push('100001', '100002')
return { posts: [] }` },
  { id: 9703, name: 'fb_find_group_data_summary', code: `
return { uids: vars.findDataResults.uids, phones: [], linkGroupZalos: [], postLinks: [], groupMembers: [], facebookGroups: [],
  groupUrl: 'https://www.facebook.com/groups/g1', total: vars.findDataResults.uids.length }` }
]
const findLinearWorkflow = () => ({ id: FIND_WORKFLOW_ID, name: '[engine] Tìm data trong group', defaultVariables: {},
  nodes: [{ id: 'node-open-group', blockId: 9701, blockName: 'fb_open_group_discussion', config: {} },
    { id: 'node-collect-posts', blockId: 9702, blockName: 'fb_collect_group_posts', config: {} },
    { id: 'node-summary', blockId: 9703, blockName: 'fb_find_group_data_summary', config: {} }],
  edges: [{ id: 'e1', source: 'node-open-group', target: 'node-collect-posts' }, { id: 'e2', source: 'node-collect-posts', target: 'node-summary' }] })
const findLoopWorkflow = () => ({ id: FIND_WORKFLOW_ID, name: '[engine] Tìm data trong group', defaultVariables: {},
  nodes: [{ id: 'node-open-group', blockId: 9701, blockName: 'fb_open_group_discussion', config: {} },
    { id: 'node-if-group-search', blockId: 2838, blockName: 'if_else', systemType: 'ifElse',
      config: { condition: 'Array.isArray(vars.findDataGroupPasses) && vars.findDataGroupPasses.length > 0 && !!vars.findDataGroupPasses[0] && vars.findDataGroupPasses[0].mode === "group_search"' } },
    { id: 'node-collect-posts', blockId: 9702, blockName: 'fb_collect_group_posts', config: {} },
    { id: 'node-group-pass-loop', blockId: 2839, blockName: 'loop', systemType: 'loop', config: { loopType: 'forEach', itemsExpr: 'vars.findDataGroupPasses' } },
    { id: 'node-gs-collect-posts', blockId: 9702, blockName: 'fb_collect_group_posts', config: {} },
    { id: 'node-merge-group-search', blockId: 2840, blockName: 'merge', systemType: 'merge', config: { mode: 'any' } },
    { id: 'node-summary', blockId: 9703, blockName: 'fb_find_group_data_summary', config: {} }],
  edges: [{ id: 'e1', source: 'node-open-group', target: 'node-if-group-search' },
    { id: 'e2', source: 'node-if-group-search', sourceHandle: 'false', target: 'node-collect-posts' },
    { id: 'e3', source: 'node-if-group-search', sourceHandle: 'true', target: 'node-group-pass-loop' },
    { id: 'e4', source: 'node-group-pass-loop', sourceHandle: 'body', target: 'node-gs-collect-posts' },
    { id: 'e5', source: 'node-group-pass-loop', sourceHandle: 'done', target: 'node-merge-group-search' },
    { id: 'e6', source: 'node-collect-posts', target: 'node-merge-group-search' },
    { id: 'e7', source: 'node-merge-group-search', target: 'node-summary' }] })

// Newsfeed chỉ lướt (không like / comment): không có thao tác nào, bộ cũ không ghi dòng lịch sử (thử thật 17/11).
const NEWSFEED_WORKFLOW_ID = 5005
const NEWSFEED_BLOCK = { id: 9650, name: 'fb_newsfeed_browse_test', code: `return { browsed: true, liked: 0, commented: 0 }` }
const newsfeedWorkflow = () => ({ id: NEWSFEED_WORKFLOW_ID, name: '[engine] Lướt newsfeed', defaultVariables: {}, edges: [],
  nodes: [{ id: 'browse', blockId: 9650, blockName: 'fb_newsfeed_browse_test', config: {} }] })

// Nhắn UID "Lấy đề xuất bạn bè" (mục 3, anh chốt 18/11/2026): workflow của loại (bộ cũ) đọc đề xuất khi chiến dịch chưa có data, engine
// thêm data rồi chạy workflow "[engine]" nhắn tin như bộ cũ (block fb_send_message trả ok như production).
const SUGGEST_WORKFLOW_ID = 5007
const UID_WORKFLOW_ID = 5006
const SUGGEST_BLOCK = { id: 9651, name: 'fb_collect_suggested_friends_test', code: `
if (vars.collectSuggestedFriendsOnly !== true || Number(vars.suggestedFriendsCount) !== 2) throw new Error('biến lấy đề xuất sai')
return { suggestedProfiles: [{ uid: '100001', name: 'Bạn A' }, { uid: '100002', name: 'Bạn B' }, { uid: '100001', name: 'Trùng' }] }` }
const SEND_BLOCK = { id: 9652, name: 'fb_send_message', code: `const sendWait = await page.evaluate('sendWaitMs')
if (sendWait) await helpers.sleep(sendWait, signal)
return { ok: true }` }
const suggestWorkflow = () => ({ id: SUGGEST_WORKFLOW_ID, name: 'Nhắn tin UID', defaultVariables: {}, edges: [],
  nodes: [{ id: 'collect', blockId: 9651, blockName: 'fb_collect_suggested_friends_test', config: {} }] })
const uidWorkflow = () => ({ id: UID_WORKFLOW_ID, name: '[engine] Nhắn tin UID', defaultVariables: {}, edges: [],
  nodes: [{ id: 'send', blockId: 9652, blockName: 'fb_send_message', config: {} }] })
// Nhắn tin bạn bè (V603, câu 570: chiến dịch 45597 là loại này): workflow "[engine]" riêng dùng chung block gửi tin; danh mục bước theo workflow
// ghi thao tác fb_message_friend, mức cam kết 2, gửi bằng Enter như production (bước 15 / workflow 323).
const FRIEND_WORKFLOW_ID = 5008
const friendWorkflow = () => ({ id: FRIEND_WORKFLOW_ID, name: '[engine] Nhắn tin bạn bè', defaultVariables: {}, edges: [],
  nodes: [{ id: 'send', blockId: 9652, blockName: 'fb_send_message', config: {} }] })

// Đăng trang cá nhân: loại không có dòng data, mỗi mốc lịch một lượt (V558 campaign_slot). Dòng lịch sử "Đăng bài" của bộ cũ lấy từ
// bước fb_click_post_button thành công (posted: true).
const INBOX_WORKFLOW_ID = 5010, INBOX_BLOCK_ID = 9761, COMMENT2_BLOCK_ID = 9762
const JOIN_WORKFLOW_ID = 5009, JOIN_BLOCK_ID = 9751, JOIN_AFTER_BLOCK_ID = 9752
const TIMELINE_WORKFLOW_ID = 5002
const timelineWorkflow = () => ({
  id: TIMELINE_WORKFLOW_ID, name: '[engine] Đăng trang cá nhân', defaultVariables: {}, edges: [
    { id: 'e1', source: 'open', target: 'gate' }, { id: 'e2', source: 'gate', target: 'type', sourceHandle: 'true' },
    { id: 'e3', source: 'type', target: 'post' }
  ],
  nodes: [
    { id: 'open', blockId: 27, blockName: 'fb_open_composer', config: { composerActionCode: 'fb_post_my_profile' } },
    { id: 'gate', blockId: 0, blockName: 'if_else', systemType: 'ifElse', config: { condition: 'input.opened === true' } },
    { id: 'type', blockId: 28, blockName: 'fb_type_post_content', config: {} },
    { id: 'post', blockId: 30, blockName: 'fb_click_post_button', config: { composerActionCode: 'fb_post_my_profile' } }
  ]
})

async function main() {
  const { mod, out } = await loadScheduler()
  const cluster = startCluster({ port: PORT, label: 'aka-fb-desktop-', timeoutMs: 600_000 })
  const db = await cluster.connect()
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'aka-fb-userdata-'))
  try {
    await buildFacebookFixture(db)
    await applyFacebookMigrations(db)
    // V559 (luật phân loại + chính sách FB bản nháp): kết quả trong bài này đi đúng đường như khi bật thật.
    await applyFacebookMigrations(db, FACEBOOK_POLICY_MIGRATIONS)
    // V563: dấu hiệu FB11 "Tham gia nhóm" + chính sách (FB11 khi đăng nhóm, comment trong chiến dịch đăng nhóm; đúng câu của migration). Phần
    // block của V563 kiểm ở v563-smoke.cjs (DB thử này có block giả cùng số với block bộ cũ).
    await applyV563SignsOnly(db)
    const one = async (sql, args = []) => (await db.query(sql, args)).rows[0]
    const STAFF = 9201, ORG = 621
    await db.query(`INSERT INTO public.org_organization (id, name) VALUES ($1, 'FB Desktop') ON CONFLICT DO NOTHING`, [ORG])
    await db.query(`INSERT INTO public.org_staff (id, organization_id, username, password) VALUES ($1, $2, 'fbdesk', 'pw')`, [STAFF, ORG])
    await db.query(`INSERT INTO public.org_organization_product (organization_id, product_id, package_type, expiration_date)
      VALUES ($1, 3, 'paid', now() + interval '30 days')`, [ORG])
    await db.query(`UPDATE public.auto_system_settings SET value = $1 WHERE key = 'engine.facebook'`, [JSON.stringify({ mode: 'orgs', organizationIds: [ORG] })])
    for (const block of [...BLOCKS, ...ADJUST_BLOCKS, INVITE_BLOCK, FIND_BLOCK, NEWSFEED_BLOCK, SUGGEST_BLOCK, SEND_BLOCK]) {
      await db.query(`INSERT INTO public.auto_blocks (id, name, code) VALUES ($1, $2, $3) ON CONFLICT (id) DO NOTHING`, [block.id, block.name, block.code])
    }
    await db.query(`INSERT INTO public.auto_workflows (id, name, nodes, edges) VALUES ($1, '[engine] Đăng nhóm', '[]', '[]')`, [WORKFLOW_ID])
    await db.query(`INSERT INTO public.auto_engine_workflows (purpose, workflow_id) VALUES ('facebook_group_post', $1)`, [WORKFLOW_ID])
    await db.query(`INSERT INTO public.auto_engine_block_steps (block_id, step_kind, action_code, commit_level, send_ops) VALUES
      (27, 'result', NULL, 1, '[]'), (30, 'delivery', 'fb_post_group', 2, '["click:fb_post_button"]'), (34, 'delivery', 'fb_comment', 1, '[]'),
      (2624, 'result', NULL, 1, '[]'), (2626, 'result', NULL, 1, '[]')`)
    await db.query(`INSERT INTO public.auto_workflows (id, name, nodes, edges) VALUES ($1, '[engine] Đăng trang cá nhân', '[]', '[]')`, [TIMELINE_WORKFLOW_ID])
    await db.query(`INSERT INTO public.auto_workflows (id, name, nodes, edges) VALUES ($1, '[engine] Mời vào nhóm', '[]', '[]')`, [INVITE_WORKFLOW_ID])
    await db.query(`INSERT INTO public.auto_engine_workflows (purpose, workflow_id) VALUES ('facebook_group_invite', $1)`, [INVITE_WORKFLOW_ID])
    await db.query(`INSERT INTO public.auto_engine_block_steps (block_id, step_kind, action_code, commit_level, send_ops) VALUES (2819, 'delivery', 'fb_group_invite', 1, '[]')`)
    await db.query(`INSERT INTO public.auto_engine_workflows (purpose, workflow_id) VALUES ('facebook_timeline_post', $1)`, [TIMELINE_WORKFLOW_ID])
    await db.query(`INSERT INTO public.auto_workflows (id, name, nodes, edges) VALUES ($1, '[engine] Tìm data trong group', '[]', '[]')`, [FIND_WORKFLOW_ID])
    await db.query(`INSERT INTO public.auto_engine_workflows (purpose, workflow_id) VALUES ('facebook_find_data_group', $1)`, [FIND_WORKFLOW_ID])
    await db.query(`INSERT INTO public.auto_workflows (id, name, nodes, edges) VALUES ($1, '[engine] Lướt newsfeed', '[]', '[]')`, [NEWSFEED_WORKFLOW_ID])
    await db.query(`INSERT INTO public.auto_engine_workflows (purpose, workflow_id) VALUES ('facebook_newsfeed_interaction', $1)`, [NEWSFEED_WORKFLOW_ID])
    await db.query(`INSERT INTO public.auto_workflows (id, name, nodes, edges) VALUES ($1, '[engine] Nhắn tin UID', '[]', '[]')`, [UID_WORKFLOW_ID])
    await db.query(`INSERT INTO public.auto_engine_workflows (purpose, workflow_id) VALUES ('facebook_message_uid', $1)`, [UID_WORKFLOW_ID])
    await db.query(`INSERT INTO public.auto_engine_block_steps (block_id, step_kind, action_code, commit_level, send_ops)
      VALUES (9652, 'delivery', 'fb_message_stranger', 1, '[]')`)
    await db.query(`INSERT INTO public.auto_workflows (id, name, nodes, edges) VALUES ($1, '[engine] Nhắn tin bạn bè', '[]', '[]')`, [FRIEND_WORKFLOW_ID])
    await db.query(`INSERT INTO public.auto_engine_workflows (purpose, workflow_id) VALUES ('facebook_message_friend', $1)`, [FRIEND_WORKFLOW_ID])
    await db.query(`INSERT INTO public.auto_engine_block_steps (block_id, workflow_id, step_kind, action_code, commit_level, send_ops)
      VALUES (9652, $1, 'delivery', 'fb_message_friend', 2, '["press:Enter"]')`, [FRIEND_WORKFLOW_ID])
    // Cùng block nút Đăng, riêng workflow trang cá nhân: thao tác của mốc là fb_post_my_profile (dòng ghi đè theo workflow).
    await db.query(`INSERT INTO public.auto_engine_block_steps (block_id, workflow_id, step_kind, action_code, commit_level, send_ops)
      VALUES (30, $1, 'delivery', 'fb_post_my_profile', 2, '["click:fb_post_button"]')`, [TIMELINE_WORKFLOW_ID])

    // Tham gia nhóm (V689): workflow nạp vào globalThis.__fbTest.workflows trong ca; danh mục phải có trước lúc bộ chạy nạp.
    for (const id of [JOIN_BLOCK_ID, JOIN_AFTER_BLOCK_ID]) await db.query(`INSERT INTO public.auto_blocks (id, name, code) VALUES ($1, $2, '') ON CONFLICT (id) DO NOTHING`, [id, `v689_${id}`])
    await db.query(`INSERT INTO public.auto_workflows (id, name, nodes, edges) VALUES ($1, '[engine] Tham gia nhóm thử', '[]', '[]')`, [JOIN_WORKFLOW_ID])
    await db.query(`INSERT INTO public.auto_engine_workflows (purpose, workflow_id) VALUES ('facebook_join_group', $1)`, [JOIN_WORKFLOW_ID])
    await db.query(`INSERT INTO public.auto_engine_block_steps (block_id, step_kind, action_code, commit_level, send_ops) VALUES ($1, 'idempotent', 'fb_join_group', 1, '[]')`, [JOIN_BLOCK_ID])

    // Comment mức 2 (dấu theo Enter) như bước comment production (V690).
    await db.query(`INSERT INTO public.auto_blocks (id, name, code) VALUES ($1, 'v690_comment', '') ON CONFLICT (id) DO NOTHING`, [COMMENT2_BLOCK_ID])
    await db.query(`INSERT INTO public.auto_engine_block_steps (block_id, step_kind, action_code, commit_level, send_ops) VALUES ($1, 'delivery', 'fb_comment', 2, '["press:Enter"]')`, [COMMENT2_BLOCK_ID])
    // V734: bước kết bạn như bước 17 production (block 2856: mức 1, không thao tác gửi, kết quả action_result).
    await db.query(`INSERT INTO public.auto_blocks (id, name, code) VALUES (9781, 'fb_add_friend', '') ON CONFLICT (id) DO NOTHING`)
    await db.query(`INSERT INTO public.auto_engine_block_steps (block_id, step_kind, action_code, commit_level, send_ops, result_mode) VALUES (9781, 'delivery', 'fb_add_friend', 1, '[]', 'action_result')`)
    // Nhắn khách inbox Page (V690): mốc gửi ghi dấu trước cả block (mức 1) như bước 20 production.
    await db.query(`INSERT INTO public.auto_blocks (id, name, code) VALUES ($1, 'v690_inbox', '') ON CONFLICT (id) DO NOTHING`, [INBOX_BLOCK_ID])
    await db.query(`INSERT INTO public.auto_workflows (id, name, nodes, edges) VALUES ($1, '[engine] Nhắn khách inbox Page thử', '[]', '[]')`, [INBOX_WORKFLOW_ID])
    await db.query(`INSERT INTO public.auto_engine_workflows (purpose, workflow_id) VALUES ('facebook_page_to_message', $1)`, [INBOX_WORKFLOW_ID])
    await db.query(`INSERT INTO public.auto_engine_block_steps (block_id, step_kind, action_code, commit_level, send_ops, result_mode)
      VALUES ($1, 'delivery', 'fb_message_page_inbox_customer', 1, '[]', 'action_result')`, [INBOX_BLOCK_ID])

    const facadeCalls = []
    globalThis.__fbTest = {
      userData, client: fakeClient(db), runs: [], runSteps: [], elements: ELEMENTS,
      user: { staffId: STAFF, organizationId: ORG, facebookEngineV2: true, campaignEngineV2: false,
        entitlements: { facebookCore: true, facebookFanpage: false, email: false, zalo: false, sms: false } },
      blocks: new Map([...BLOCKS, ...ADJUST_BLOCKS, INVITE_BLOCK, FIND_BLOCK, ...FIND_LOOP_BLOCKS, NEWSFEED_BLOCK, SUGGEST_BLOCK, SEND_BLOCK]
        .map(b => [b.id, { ...b, configSchema: [], defaultConfig: {}, isBuiltin: false }])),
      workflows: new Map([[WORKFLOW_ID, workflow()], [TIMELINE_WORKFLOW_ID, timelineWorkflow()], [INVITE_WORKFLOW_ID, inviteWorkflow()],
        [FIND_WORKFLOW_ID, findWorkflow()], [NEWSFEED_WORKFLOW_ID, newsfeedWorkflow()], [SUGGEST_WORKFLOW_ID, suggestWorkflow()],
        [UID_WORKFLOW_ID, uidWorkflow()], [FRIEND_WORKFLOW_ID, friendWorkflow()]]),
      runtimeSettings: null
    }
    const progress = []
    const mapCampaign = row => row && ({
      id: Number(row.id), name: row.name, actionId: row.action_id, accountId: Number(row.account_id), staffId: Number(row.staff_id),
      organizationId: Number(row.organization_id), status: row.status, note: row.note, content: row.content ?? 'Nội dung',
      extraSettings: row.extra_settings || {}, images: row.images || [], isDelete: row.is_delete, updatedAt: row.updated_at, schedule: row.schedule,
      dataTargetSourceMode: 'direct'
    })
    const facade = new Proxy({
      getCampaign: async id => mapCampaign(await one('SELECT * FROM public.auto_campaigns WHERE id = $1', [id])),
      // Như auto_campaign_actions.limit_check_action_codes production (16/11): trang cá nhân rỗng (không kiểm hạn mức).
      getCampaignAction: async id => ({ id, limitCheckActionCodes: id === 'facebook_group_post' ? ['fb_post_group', 'fb_comment']
        : id === 'facebook_group_invite' ? ['fb_group_invite'] : [] }),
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
      upsertGroupPostContactStatus: async () => undefined,
      updatePendingUnclaimedCampaignNote: async (id, _updatedAt, note) => mapCampaign(await one(`UPDATE public.auto_campaigns SET note = $2
        WHERE id = $1 AND status = 'chờ xử lý' RETURNING *`, [id, note])),
      // Q11: như reviseEnginePausedCampaignNote (chỉ ghi khi còn tạm dừng với đúng câu DB vừa ghi).
      reviseEnginePausedCampaignNote: async (id, expected, note) => mapCampaign(await one(`UPDATE public.auto_campaigns SET note = $3
        WHERE id = $1 AND status = 'tạm dừng' AND note = $2 RETURNING *`, [id, expected, note])),
      createCampaignDetail: async action => { facadeCalls.push(['createCampaignDetail', action]); throw new Error('bộ cũ ghi thẳng lịch sử') },
      getErrorPolicy: async () => null,
      // Hạn mức đăng nhóm còn lại cho số nhóm chia sẻ kèm (resolveGroupPostShareQuotaCapacity): đọc lượt engine đã giữ chỗ hôm nay.
      getAccountRateLimitStatus: async (accountId, actionCode) => {
        const used = await one(`SELECT coalesce(max(count_action_in_day), 0)::int AS n FROM public.auto_account_action_status
          WHERE account_id = $1 AND action_code = $2 AND count_date = (now() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date`, [accountId, actionCode])
        return { ok: true, dailyLimit: 30, dailyActionCount: used.n, windowLimit: 9, windowActionCount: used.n }
      },
      // Bộ cũ ghi ghi chú "Đăng bài dạng chia sẻ" cho nhóm đã chia sẻ (finishGroupPostShareTarget).
      updateCampaignInputData: async (id, patch) => {
        facadeCalls.push(['updateCampaignInputData', id, patch])
        await db.query(`UPDATE public.auto_campaign_input_data SET status = coalesce($2, status), note = $3 WHERE id = $1`,
          [id, patch.status ?? null, patch.note ?? null])
        return null
      },
      listCampaignDetailsByInputData: async inputDataId => (await db.query(`SELECT * FROM public.auto_campaign_details WHERE input_data_id = $1`,
        [inputDataId])).rows.map(r => ({ campaignId: Number(r.campaign_id), actionName: r.action_name, status: r.status, data: r.data })),
      listCampaignDetailsByCampaign: async campaignId => (await db.query(`SELECT * FROM public.auto_campaign_details WHERE campaign_id = $1`,
        [campaignId])).rows.map(r => ({ campaignId: Number(r.campaign_id), actionName: r.action_name, status: r.status, data: r.data })),
      // Như RPC aka_agent_set_desktop_campaign_status_v2 (nút Tạm dừng): đổi trạng thái chiến dịch đã nhả lượt.
      setDesktopCampaignStatusV2: async (id, _accountId, status) => (await one(`UPDATE public.auto_campaigns SET status = $2
        WHERE id = $1 AND status IS DISTINCT FROM $2 RETURNING id`, [id, status])) ? { ok: true } : { ok: false, reason: 'already_target' }
    }, { get(target, key) { if (key in target) return target[key]; return async (...args) => { facadeCalls.push([String(key), args]); return null } } })

    const Scheduler = mod.CampaignScheduler
    const mainWindow = { webContents: { send() {} }, isDestroyed: () => false }
    const webviewRegistry = { isRegistered: () => true, listRegistered: () => [], getWebContentsId: () => null }
    const scheduler = new Scheduler(facade, webviewRegistry, mainWindow, undefined, undefined, undefined, { runtimeTarget: 'desktop' })
    scheduler.running = true
    let page = null
    scheduler.backgroundPages = { getOrCreate: () => page, destroy: () => page?.destroy(), destroyAll() {}, createTemporary() { return { page } } }
    Object.assign(scheduler, { startBackgroundPreview() {}, stopBackgroundPreview() {}, selectAutomationBrowser() {}, broadcastCampaignUpdate() {} })

    let nextId = 990000
    const makeCampaign = async ({ targets = 1, extra = {}, actionId = 'facebook_group_post', scheduleType = 'daily' } = {}) => {
      const account = ++nextId, campaign = ++nextId
      await db.query(`INSERT INTO public.auto_accounts (id, name, flatform_type, login_status, status, is_active, is_delete, staff_id, organization_id,
          is_zalo_server, is_zalo_show_web) OVERRIDING SYSTEM VALUE VALUES ($1, 'FB', 'facebook', 'đã đăng nhập', 'chờ xử lý', true, false, $2, $3, false, false)`,
        [account, STAFF, ORG])
      await db.query(`INSERT INTO public.auto_campaigns (id, name, action_id, account_id, status, schedule, is_delete, staff_id, organization_id, schedule_type,
          content, extra_settings) OVERRIDING SYSTEM VALUE VALUES ($1, 'Đăng nhóm Desktop', $6, $2, 'chờ xử lý', now() - interval '1 minute', false,
          $3, $4, $7, 'Nội dung', $5)`, [campaign, account, STAFF, ORG, JSON.stringify({ enableComment: true, commentCount: 2, ...extra }), actionId, scheduleType])
      const ids = []
      for (let i = 0; i < targets; i++) {
        const id = ++nextId
        await db.query(`INSERT INTO public.auto_campaign_input_data (id, campaign_id, name, uid, status, is_delete) OVERRIDING SYSTEM VALUE
          VALUES ($1, $2, $3, $4, 'chờ xử lý', false)`, [id, campaign, `Nhóm ${i + 1}`, `g${i + 1}`])
        ids.push(id)
      }
      const accountObj = { id: account, name: 'FB', flatformType: 'facebook', status: 'chờ xử lý', loginStatus: 'đã đăng nhập', staffId: STAFF,
        organizationId: ORG, accountGroupSettings: { sleepBetweenActions: 0 } }
      return { account: accountObj, campaign: await facade.getCampaign(campaign), ids }
    }
    const run = async (entry, scenario = {}) => {
      page = new FakePage(scenario)
      progress.length = 0
      const result = await scheduler.engineRunner.run(entry.account, entry.campaign)
      assert.notEqual(result?.reason, 'error', JSON.stringify(result))
      return { result, page }
    }
    const details = async campaign => (await db.query(`SELECT input_data_id, action_code, status, log, post_url, result_key, data
      FROM public.auto_campaign_details WHERE campaign_id = $1 ORDER BY id`, [campaign])).rows
    const inputs = async campaign => (await db.query(`SELECT id, status, note FROM public.auto_campaign_input_data WHERE campaign_id = $1 ORDER BY id`,
      [campaign])).rows
    const marks = async campaign => (await db.query(`SELECT marks FROM public.auto_engine_target_runs WHERE campaign_id = $1 ORDER BY id`, [campaign]))
      .rows.flatMap(r => r.marks)
    const outcomes = async campaign => (await db.query(`SELECT result_key, action_code, phase, ok, error_code, delivery_state, signal
      FROM public.auto_engine_outcomes WHERE campaign_id = $1 ORDER BY created_at, result_key`, [campaign])).rows

    await check('chọn bộ chạy: tổ chức bật + có workflow cho engine → engine (kể cả đăng nhóm kèm chia sẻ, tìm data)', async () => {
      const { mod: repo } = { mod: null }
      void repo
      const entry = await makeCampaign()
      // Lần đầu danh mục chưa nạp: catalog_loading (bộ lập lịch chờ lượt quét sau, không chạy bộ cũ; thử thật 17/11), nạp nền.
      let support = scheduler.engineRunner.support(entry.account, entry.campaign)
      if (!support.ok) {
        assert.equal(support.reason, 'catalog_loading')
        await new Promise(resolve => setTimeout(resolve, 300))
        support = scheduler.engineRunner.support(entry.account, entry.campaign)
      }
      assert.equal(support.ok, true, JSON.stringify(support))
      const share = await makeCampaign({ extra: { enableGroupPostShareToJoinedGroups: true } })
      assert.deepEqual(scheduler.engineRunner.support(share.account, share.campaign), { ok: true })
      const find = await makeCampaign({ actionId: 'facebook_find_data_group', targets: 0, extra: {} })
      assert.deepEqual(scheduler.engineRunner.support(find.account, find.campaign), { ok: true })
      globalThis.__fbTest.user.facebookEngineV2 = false
      assert.deepEqual(scheduler.engineRunner.support(entry.account, entry.campaign), { ok: false, reason: 'org_flag_off' })
      globalThis.__fbTest.user.facebookEngineV2 = true
    })

    await check('đăng nhóm + 2 comment: ghi dấu trước cú bấm, dòng lịch sử như bộ cũ (post_url, câu), data hoàn thành, không ghi thẳng DB', async () => {
      const entry = await makeCampaign()
      const { result, page: fake } = await run(entry)
      assert.equal(result.reason, 'no_target', JSON.stringify(result))
      assert.equal(result.targets, 1)
      const rows = await details(entry.campaign.id)
      assert.deepEqual(rows.map(r => [r.action_code, r.status]), [['fb_post_group', 'thành công'], ['fb_comment', 'thành công'], ['fb_comment', 'thành công']])
      assert.equal(rows[0].log, 'Đăng bài thành công vào Nhóm 1')
      assert.equal(rows[0].post_url, 'https://www.facebook.com/groups/g1/posts/7123/')
      assert.match(rows[1].log, /^Đã comment vào/)
      assert.ok(rows.every(r => r.result_key.startsWith('v2:')), 'mọi dòng có khoá engine')
      assert.equal((await inputs(entry.campaign.id))[0].status, 'hoàn thành')
      assert.ok((await marks(entry.campaign.id)).every(m => m.state === 'delivered'), JSON.stringify(await marks(entry.campaign.id)))
      assert.equal(facadeCalls.filter(c => c[0] === 'createCampaignDetail').length, 0)
      assert.ok(progress.some(p => p.startsWith('📝 Đăng bài thành công vào "Nhóm 1"')), progress.join('\n'))
      assert.ok(progress.some(p => p.startsWith('🔗 Link bài post: https://www.facebook.com/groups/g1/posts/7123/')))
      assert.ok(progress.filter(p => p.startsWith('💬 Đã comment vào')).length === 2)
      assert.deepEqual(fake.clicks.filter(c => c === ELEMENTS.fb_post_button).length, 1)
      const run0 = globalThis.__fbTest.runs.at(-1)
      assert.ok(run0.variables.engineTargetRunId > 0, 'mã lượt engine trong auto_runs.variables')
      const runId = String(globalThis.__fbTest.runs.length)
      assert.ok(rows.every(r => String(r.data?.runId) === runId), `mọi dòng lịch sử mang mã lượt workflow (R1): ${JSON.stringify(rows.map(r => r.data?.runId))}`)
    })

    await check('không mở được ô đăng bài (actionResult not_committed): chưa ghi dấu, chưa bấm, kết quả lỗi trước khi gửi', async () => {
      const entry = await makeCampaign()
      const { page: fake } = await run(entry, { missing: [ELEMENTS.fb_composer_button] })
      const out = await outcomes(entry.campaign.id)
      assert.equal(out.length, 1, JSON.stringify(out))
      assert.equal(out[0].action_code, 'fb_post_group'); assert.equal(out[0].phase, 'before_send')
      assert.equal(out[0].error_code, 'err_fb_group_composer_editor_not_found')
      assert.equal((await marks(entry.campaign.id)).length, 0, 'không ghi dấu khi chưa tới cú bấm')
      assert.equal(fake.clicks.length, 0)
      // V559: FB40 như bộ cũ (override "bỏ qua", data hoàn thành).
      assert.deepEqual((await details(entry.campaign.id)).map(r => [r.action_code, r.status]), [['fb_post_group', 'bỏ qua']])
      assert.equal((await inputs(entry.campaign.id))[0].status, 'hoàn thành')
    })

    await check('dấu hiệu (anh chốt 17/11): nhóm hiện "Bạn hiện không xem được nội dung này" thì FB14 thay FB40, xử lý y FB40 (bỏ qua, không đếm)', async () => {
      const entry = await makeCampaign()
      const { page: fake } = await run(entry, { missing: [ELEMENTS.fb_composer_button], pageTexts: ['Nhóm Riêng tư', 'Bạn hiện không xem được nội dung này'] })
      const out = await outcomes(entry.campaign.id)
      assert.deepEqual(out.map(o => [o.action_code, o.phase, o.error_code]), [['fb_post_group', 'before_send', 'err_fb_group_cannot_post_unavailable']])
      assert.deepEqual((await details(entry.campaign.id)).map(r => [r.action_code, r.status, r.log]), [['fb_post_group', 'bỏ qua', 'Nhóm không tồn tại (FB14)']])
      assert.equal((await inputs(entry.campaign.id))[0].status, 'hoàn thành')
      assert.equal(fake.pageSignReads, 1, 'đọc chữ trên trang đúng một lần, ngay sau block lỗi')
      assert.equal(fake.clicks.length, 0)
      // Trang không có chữ đó: như hôm nay (FB40).
      const plain = await makeCampaign()
      await run(plain, { missing: [ELEMENTS.fb_composer_button], pageTexts: ['Nhóm Riêng tư', 'Bạn viết gì đi...'] })
      assert.deepEqual((await outcomes(plain.campaign.id)).map(o => o.error_code), ['err_fb_group_composer_editor_not_found'])
    })

    await check('dấu hiệu V563: nhóm chưa tham gia (nút "Tham gia nhóm", chữ thật 17/11) thì FB11 thay FB40, xử lý y FB40 (bỏ qua, không đếm)', async () => {
      const entry = await makeCampaign()
      const { page: fake } = await run(entry, { missing: [ELEMENTS.fb_composer_button],
        pageTexts: ['Nhóm A', 'Tham gia nhóm', 'Xem các nhóm đề xuất', 'Tìm kiếm trong nhóm này'] })
      const out = await outcomes(entry.campaign.id)
      assert.deepEqual(out.map(o => [o.action_code, o.phase, o.error_code]), [['fb_post_group', 'before_send', 'err_fb_group_cannot_post_not_member']])
      assert.deepEqual((await details(entry.campaign.id)).map(r => [r.action_code, r.status, r.log]),
        [['fb_post_group', 'bỏ qua', 'Tài khoản chưa vào nhóm này nên chưa đăng bài được (FB11)']])
      assert.equal((await inputs(entry.campaign.id))[0].status, 'hoàn thành')
      assert.equal(fake.pageSignReads, 1, 'đọc chữ trên trang đúng một lần, ngay sau block lỗi')
      assert.equal(fake.clicks.length, 0)
    })

    await check('V563: đăng nhóm xong chưa lấy được link thì bỏ comment "bài của mình", khách thấy câu ⚠️, không dòng lịch sử; có link thì comment như cũ', async () => {
      const workflows = globalThis.__fbTest.workflows
      const original = workflows.get(WORKFLOW_ID)
      workflows.set(WORKFLOW_ID, adjustWorkflow())
      try {
        const warn = `⚠️ ${V563.OWN_POST_SKIP_MESSAGE} tại "Nhóm 1"`
        const none = await makeCampaign({ extra: { commentType: 'own' } })
        const a = await run(none, { postLink: '' })
        assert.deepEqual((await details(none.campaign.id)).map(r => [r.action_code, r.status]), [['fb_post_group', 'thành công']])
        assert.ok(progress.includes(warn), progress.join('\n'))
        assert.equal(progress.filter(p => p.startsWith('💬')).length, 0)
        assert.equal(a.page.clicks.filter(c => c === ELEMENTS.fb_comment_box).length, 0, 'không bấm ô bình luận nào')
        assert.equal((await inputs(none.campaign.id))[0].status, 'hoàn thành')
        assert.ok((await marks(none.campaign.id)).every(m => m.state === 'delivered'), JSON.stringify(await marks(none.campaign.id)))

        const all = await makeCampaign({ extra: { commentType: 'all', commentCount: 2 } })
        const b = await run(all, { postLink: '' })
        assert.deepEqual((await details(all.campaign.id)).map(r => [r.action_code, r.status]),
          [['fb_post_group', 'thành công'], ['fb_comment', 'thành công']], '"comment tất cả": còn lượt bài khác')
        assert.ok(progress.includes(warn), progress.join('\n'))
        assert.equal(b.page.clicks.filter(c => c === ELEMENTS.fb_comment_box).length, 1)

        const link = await makeCampaign({ extra: { commentType: 'own' } })
        await run(link, { postLink: 'https://www.facebook.com/groups/g1/posts/7123/' })
        assert.deepEqual((await details(link.campaign.id)).map(r => [r.action_code, r.status]), [['fb_post_group', 'thành công'], ['fb_comment', 'thành công']])
        assert.ok(!progress.includes(warn), progress.join('\n'))
        assert.ok(progress.includes('💬 Đã comment vào bài của mình tại "Nhóm 1"'), progress.join('\n'))
      } finally {
        workflows.set(WORKFLOW_ID, original)
      }
    })

    // V563 (anh chốt 17/11): đăng nhóm kiêm comment, comment hỏng không làm dừng chiến dịch. Mỗi ca chạy hai lần: tắt 2 dòng V563 (như trước
    // V563 / bộ cũ: dừng) rồi bật lại (không dừng).
    const toggleCommentPolicies = on => db.query(`UPDATE public.auto_outcome_policies SET is_active = $1
      WHERE source = $2 AND action_code = 'fb_comment' AND campaign_action_id = 'facebook_group_post'`, [on, V563.SOURCE])
    await check('V563: bài bị bỏ qua (nhóm cần duyệt) mà comment hỏng 5 data liền thì không cộng chuỗi, không dừng chiến dịch; trước V563 dừng sau 4 data', async () => {
      const workflows = globalThis.__fbTest.workflows
      const original = workflows.get(WORKFLOW_ID)
      workflows.set(WORKFLOW_ID, commentOnlyWorkflow())
      try {
        await toggleCommentPolicies(false)
        const before = await makeCampaign({ targets: 5, extra: { commentType: 'all', commentCount: 1 } })
        await run(before, { notFound: [ELEMENTS.fb_comment_box] })
        const paused = await facade.getCampaign(before.campaign.id)
        assert.equal(paused.status, 'tạm dừng', JSON.stringify({ status: paused.status, note: paused.note }))
        assert.match(String(paused.note), /^Dừng sau 4 data lỗi\/thất bại liên tiếp/)

        await toggleCommentPolicies(true)
        const after = await makeCampaign({ targets: 5, extra: { commentType: 'all', commentCount: 1 } })
        await run(after, { notFound: [ELEMENTS.fb_comment_box] })
        const campaign = await facade.getCampaign(after.campaign.id)
        assert.notEqual(campaign.status, 'tạm dừng', JSON.stringify({ status: campaign.status, note: campaign.note }))
        assert.deepEqual((await inputs(after.campaign.id)).map(r => r.status), ['hoàn thành', 'hoàn thành', 'hoàn thành', 'hoàn thành', 'hoàn thành'])
        const out = await outcomes(after.campaign.id)
        assert.ok(out.length === 5 && out.every(o => o.action_code === 'fb_comment' && o.ok === false), JSON.stringify(out))
        const streak = await one(`SELECT count_consecutive_bad_targets AS n FROM public.auto_campaign_error_state WHERE campaign_id = $1`, [after.campaign.id])
        assert.ok(!streak || Number(streak.n) === 0, JSON.stringify(streak))
      } finally {
        await toggleCommentPolicies(true)
        workflows.set(WORKFLOW_ID, original)
      }
    })

    await check('V563: FB03 (Facebook báo bình luận quá nhanh) khi comment sau khi đăng nhóm thì không tạm dừng, data sau vẫn đăng (anh chọn "Chạy tiếp ngay"); trước V563 dừng ngay', async () => {
      const scenario = { clickError: { [ELEMENTS.fb_comment_box]: 'Facebook báo giới hạn tần suất comment' } }
      try {
        await toggleCommentPolicies(false)
        const before = await makeCampaign({ targets: 3 })
        await run(before, scenario)
        const paused = await facade.getCampaign(before.campaign.id)
        assert.equal(paused.status, 'tạm dừng', JSON.stringify({ status: paused.status, note: paused.note }))
        assert.deepEqual((await inputs(before.campaign.id)).map(r => r.status), ['hoàn thành', 'chờ xử lý', 'chờ xử lý'])

        await toggleCommentPolicies(true)
        const after = await makeCampaign({ targets: 3 })
        await run(after, scenario)
        const campaign = await facade.getCampaign(after.campaign.id)
        assert.notEqual(campaign.status, 'tạm dừng', JSON.stringify({ status: campaign.status, note: campaign.note }))
        assert.deepEqual((await inputs(after.campaign.id)).map(r => r.status), ['hoàn thành', 'hoàn thành', 'hoàn thành'])
        const out = await outcomes(after.campaign.id)
        assert.equal(out.filter(o => o.action_code === 'fb_post_group' && o.ok).length, 3, JSON.stringify(out))
        assert.ok(out.filter(o => o.action_code === 'fb_comment').every(o => o.error_code === V563.FB03), JSON.stringify(out))
      } finally {
        await toggleCommentPolicies(true)
      }
    })

    await check('dấu hiệu (anh chốt 17/11): block báo không có ô chọn ảnh trước khi đăng thì FB38, xử lý y FB44 (ghi "lỗi", cộng chuỗi)', async () => {
      const entry = await makeCampaign()
      const { page: fake } = await run(entry, { typeError: 'Cần đúng 1 input file trong form đăng bài, tìm thấy 0' })
      const out = await outcomes(entry.campaign.id)
      assert.deepEqual(out.map(o => [o.phase, o.error_code]), [['before_send', 'err_fb_upload_form_changed']])
      assert.deepEqual((await details(entry.campaign.id)).map(r => [r.status, r.log]), [['lỗi', 'Không thấy chỗ tải ảnh hoặc video lên Facebook (FB38)']])
      assert.equal((await inputs(entry.campaign.id))[0].status, 'hoàn thành')
      assert.ok(!fake.clicks.includes(ELEMENTS.fb_post_button), 'chưa bấm nút Đăng')
      assert.equal(fake.pageSignReads ?? 0, 0, 'block lỗi không mã: không dấu hiệu trang nào dùng được nên không đọc trang')
      // Câu lỗi khác của cùng block: như hôm nay.
      const other = await makeCampaign()
      await run(other, { typeError: 'Cần đúng 1 input file trong form đăng bài, tìm thấy 2' })
      assert.deepEqual((await outcomes(other.campaign.id)).map(o => o.error_code), ['err_undefined'])
    })

    await check('cú bấm đăng không tìm thấy nút (mức 2): dấu giải quyết "chưa gửi" theo vết thao tác, tín hiệu click:fb_post_button', async () => {
      const entry = await makeCampaign()
      await run(entry, { notFound: [ELEMENTS.fb_post_button] })
      const out = await outcomes(entry.campaign.id)
      const post = out.find(o => o.action_code === 'fb_post_group')
      assert.ok(post, JSON.stringify(out))
      assert.equal(post.phase, 'before_send', JSON.stringify(post))
      assert.equal(post.delivery_state, 'not_delivered')
      assert.equal((await outcomes(entry.campaign.id)).length, 1, 'bước lỗi chỉ có một kết quả')
      assert.equal(post.signal.code, 'click:fb_post_button')
      assert.equal(String(post.signal.runId), String(globalThis.__fbTest.runs.length), 'tín hiệu lỗi mang mã lượt workflow (R1)')
      assert.ok(Array.isArray(post.signal.trace?.ops) && post.signal.trace.ops.length > 0, 'giữ vết thao tác')
      assert.match(String(post.signal.screenshotId), /^[0-9a-f-]{36}$/, 'có mã ảnh lỗi')
      const day = new Date().toISOString().slice(0, 10)
      const meta = JSON.parse(fs.readFileSync(path.join(userData, 'local-data', 'engine-screenshots', day, `${post.signal.screenshotId}.json`), 'utf8'))
      assert.equal(meta.code, 'click:fb_post_button'); assert.equal(meta.campaignId, entry.campaign.id)
      // DOM cả trang lưu cùng lúc, cùng mã với ảnh (anh chốt 20/11/2026).
      assert.equal(meta.hasJpeg, true)
      assert.deepEqual(meta.dom, { chars: FAKE_PAGE_DOM.length, gzipBytes: meta.dom?.gzipBytes })
      const domFile = path.join(userData, 'local-data', 'engine-screenshots', day, `${post.signal.screenshotId}.dom.html.gz`)
      assert.equal(require('node:zlib').gunzipSync(fs.readFileSync(domFile)).toString('utf8'), FAKE_PAGE_DOM, 'DOM đọc lại đúng từng chữ')
      const detail = (await details(entry.campaign.id)).find(r => r.action_code === 'fb_post_group')
      // V559: FB44 như lỗi không xác định của bộ cũ: ghi "lỗi" (câu có mã), data hoàn thành; vết thao tác không vào lịch sử khách xem.
      assert.equal((await one(`SELECT error_code FROM public.auto_engine_outcomes WHERE campaign_id = $1 AND NOT ok`, [entry.campaign.id])).error_code,
        'err_engine_fb_ui_not_ready')
      assert.ok(detail, 'có dòng lịch sử'); assert.equal(detail.status, 'lỗi'); assert.match(detail.log, /\(FB44\)$/)
      assert.equal(detail.data?.signal?.trace, undefined, 'vết không vào lịch sử khách xem')
      assert.equal((await inputs(entry.campaign.id))[0].status, 'hoàn thành')
      assert.ok((await marks(entry.campaign.id)).every(m => m.state === 'not_delivered'))
    })

    await check('đọc DOM lỗi thì vẫn có ảnh lỗi như trước, tệp mô tả ghi không có DOM, kết quả lỗi không đổi', async () => {
      const entry = await makeCampaign()
      await run(entry, { notFound: [ELEMENTS.fb_post_button], domError: 'Script failed to execute' })
      const post = (await outcomes(entry.campaign.id)).find(o => o.action_code === 'fb_post_group')
      assert.ok(post, 'có kết quả bước đăng')
      assert.equal(post.signal.code, 'click:fb_post_button')
      assert.match(String(post.signal.screenshotId), /^[0-9a-f-]{36}$/, 'vẫn có mã ảnh lỗi')
      const day = new Date().toISOString().slice(0, 10)
      const dir = path.join(userData, 'local-data', 'engine-screenshots', day)
      const meta = JSON.parse(fs.readFileSync(path.join(dir, `${post.signal.screenshotId}.json`), 'utf8'))
      assert.equal(meta.hasJpeg, true); assert.equal(meta.dom, null)
      assert.equal(fs.existsSync(path.join(dir, `${post.signal.screenshotId}.jpg`)), true)
      assert.equal(fs.existsSync(path.join(dir, `${post.signal.screenshotId}.dom.html.gz`)), false)
    })

    await check('trang treo đúng lúc đọc DOM: bỏ DOM sau 2 giây, vẫn có ảnh lỗi, lượt chạy xong và kết quả lỗi như trước', async () => {
      const entry = await makeCampaign()
      const startedAt = Date.now()
      await run(entry, { notFound: [ELEMENTS.fb_post_button], domHang: true })
      const elapsed = Date.now() - startedAt
      const post = (await outcomes(entry.campaign.id)).find(o => o.action_code === 'fb_post_group')
      assert.ok(post, 'có kết quả bước đăng')
      assert.equal(post.signal.code, 'click:fb_post_button'); assert.equal(post.phase, 'before_send')
      const day = new Date().toISOString().slice(0, 10)
      const dir = path.join(userData, 'local-data', 'engine-screenshots', day)
      const meta = JSON.parse(fs.readFileSync(path.join(dir, `${post.signal.screenshotId}.json`), 'utf8'))
      assert.equal(meta.hasJpeg, true); assert.equal(meta.dom, null)
      assert.equal(fs.existsSync(path.join(dir, `${post.signal.screenshotId}.dom.html.gz`)), false)
      assert.ok(elapsed >= 2_000 && elapsed < 30_000, `lượt chạy mất ${elapsed} ms (đọc DOM phải bị bỏ sau 2 giây)`)
      assert.equal((await inputs(entry.campaign.id))[0].status, 'hoàn thành')
    })

    await check('bấm đăng rồi script lỗi (mức 2): không rõ kết quả, data đóng, không gửi lại', async () => {
      const entry = await makeCampaign()
      await run(entry, { failAfterClick: ELEMENTS.fb_post_button })
      const post = (await outcomes(entry.campaign.id)).find(o => o.action_code === 'fb_post_group')
      assert.equal(post.phase, 'in_flight', JSON.stringify(post)); assert.equal(post.delivery_state, 'unknown')
      assert.equal(post.error_code, 'err_undefined', 'sau mốc gửi không có luật riêng: như bộ cũ (SYS99)')
      assert.equal((await inputs(entry.campaign.id))[0].status, 'hoàn thành')
    })

    await check('form đăng bài không đóng sau khi bấm: dòng "lỗi" của bộ cũ giải quyết dấu của cú bấm (không báo hai kết quả)', async () => {
      const entry = await makeCampaign()
      await run(entry, { formClosed: false })
      const out = (await outcomes(entry.campaign.id)).filter(o => o.action_code === 'fb_post_group')
      assert.equal(out.length, 1, JSON.stringify(out))
      assert.equal(out[0].phase, 'in_flight')
      assert.ok((await marks(entry.campaign.id)).every(m => m.state !== 'pending'))
      // Bộ dựng cũ ghi dòng "lỗi" kèm mã đoán theo câu lỗi (normalizeRuntimeError → err_undefined): engine dùng thẳng mã đó, như bộ cũ.
      assert.equal(out[0].error_code, 'err_undefined')
      const row = (await details(entry.campaign.id)).find(r => r.action_code === 'fb_post_group')
      assert.equal(row.status, 'lỗi'); assert.match(row.log, /\(SYS99\)$/)
    })

    await check('checkpoint lúc bấm comment: tín hiệu fb_checkpoint (FB04)', async () => {
      const entry = await makeCampaign()
      await run(entry, { checkpointAfterClick: ELEMENTS.fb_comment_box })
      const comment = (await outcomes(entry.campaign.id)).find(o => o.action_code === 'fb_comment' && !o.ok)
      assert.ok(comment, JSON.stringify(await outcomes(entry.campaign.id)))
      assert.equal(comment.signal.code, 'fb_checkpoint')
      // V559 (Q6): FB04 chỉ đổi trạng thái đăng nhập, không khoá thao tác, không tạm dừng tài khoản.
      assert.equal(comment.error_code, 'err_fb_checkpoint')
      const acc = await one('SELECT login_status, status FROM public.auto_accounts WHERE id = $1', [entry.account.id])
      assert.equal(acc.login_status, 'checkpoint'); assert.notEqual(acc.status, 'tạm dừng')
      assert.equal((await one(`SELECT count(*)::int AS n FROM public.auto_account_action_status WHERE account_id = $1 AND is_disable`, [entry.account.id])).n, 0)
    })

    // Câu 533 / 602 của bộ kiểm lỗi (21/11/2026): block bắt lỗi chờ phần tử rồi tự trả mã lỗi (actionResult, bước "thành công") khi trang chạy
    // ngầm đang ở trang xác minh / đăng nhập. Trước bản sửa bộ lập lịch chỉ đọc trang khi bước lỗi nên lấy mã của block (FB41 / FB40): data đóng,
    // cộng chuỗi, tài khoản vẫn "đã đăng nhập". Q6: chưa gửi thì trang xác minh là FB04, trang đăng nhập là FB43 (data về hàng đợi, đổi trạng
    // thái đăng nhập); đã ghi dấu mà chưa rõ gửi chưa thì giữ mã của block.
    const CHECKPOINT_PAGE = 'https://www.facebook.com/checkpoint/1501092823525282/?next=https%3A%2F%2Fwww.facebook.com%2Fgroups%2Fg1%2F'
    const LOGIN_PAGE = 'https://www.facebook.com/login/?next=https%3A%2F%2Fwww.facebook.com%2Fgroups%2Fg1%2F'
    const loginStatus = async id => (await one('SELECT login_status FROM public.auto_accounts WHERE id = $1', [id])).login_status
    // Như block 2869 production trước V607: không thấy ô bình luận thì trả actionResult (mã của block, chưa gửi) thay vì ném lỗi.
    const commentResultBlock = ({ errorCode, reason, operationState = 'not_committed' }) => `
const box = await helpers.element('fb_comment_box')
try { await page.waitForSelector(box, { timeout: 100 }) } catch (cause) {
  const message = ${JSON.stringify(reason === 'checkpoint' ? 'Facebook yêu cầu xác minh tài khoản (checkpoint)' : 'Không tìm thấy ô bình luận trên bài')}
  return { commented: false, commentFailed: true, position: 1, error: message, actionResult: { actionCode: 'fb_comment', statusCode: 'campaign_detail_error',
    errorCode: ${JSON.stringify(errorCode)}, inputDataId: vars.inputDataId ?? null, operationState: ${JSON.stringify(operationState)}, message,
    data: { reason: ${JSON.stringify(reason)}, url: '', source: 'fb_comment_current_post' } } }
}
await page.click(box)
await page.press('Enter')
return { commented: true, position: 1, text: 'Bình luận 1' }`
    const withCommentBlock = async (code, fn) => {
      const blocks = globalThis.__fbTest.blocks
      const workflows = globalThis.__fbTest.workflows
      const originalBlock = blocks.get(34)
      const originalWorkflow = workflows.get(WORKFLOW_ID)
      blocks.set(34, { ...originalBlock, code })
      workflows.set(WORKFLOW_ID, commentOnlyWorkflow())
      try { await fn() } finally { blocks.set(34, originalBlock); workflows.set(WORKFLOW_ID, originalWorkflow) }
    }

    await check('câu 533: không mở được ô đăng bài trên trang xác minh (block tự trả FB40): FB04, data về hàng đợi, tài khoản checkpoint', async () => {
      const entry = await makeCampaign()
      const { page: fake } = await run(entry, { url: CHECKPOINT_PAGE, missing: [ELEMENTS.fb_composer_button] })
      const out = await outcomes(entry.campaign.id)
      assert.deepEqual(out.map(o => [o.action_code, o.phase, o.error_code, o.signal.code]),
        [['fb_post_group', 'before_send', 'err_fb_checkpoint', 'fb_checkpoint']], JSON.stringify(out))
      assert.deepEqual(await details(entry.campaign.id), [], 'FB04 không ghi dòng lịch sử (chính sách 281: suppress)')
      assert.equal((await inputs(entry.campaign.id))[0].status, 'chờ xử lý', 'data chưa gửi về hàng đợi')
      assert.equal(await loginStatus(entry.account.id), 'checkpoint')
      assert.equal(fake.clicks.length, 0)
      assert.equal(fake.pageSignReads ?? 0, 0, 'đã biết trang xác minh thì không đọc chữ dấu hiệu')
    })

    await check('câu 533: không mở được ô đăng bài trên trang đăng nhập (block tự trả FB40): FB43, data về hàng đợi, tài khoản chưa đăng nhập', async () => {
      const entry = await makeCampaign()
      await run(entry, { url: LOGIN_PAGE, missing: [ELEMENTS.fb_composer_button] })
      const out = await outcomes(entry.campaign.id)
      assert.deepEqual(out.map(o => [o.action_code, o.phase, o.error_code, o.signal.code]),
        [['fb_post_group', 'before_send', 'err_engine_fb_logged_out', 'fb_logged_out']], JSON.stringify(out))
      assert.deepEqual(await details(entry.campaign.id), [])
      assert.equal((await inputs(entry.campaign.id))[0].status, 'chờ xử lý')
      assert.equal(await loginStatus(entry.account.id), 'chưa đăng nhập')
    })

    await check('câu 533: block comment bản trước V607 trả FB41 trên trang xác minh: FB04, data về hàng đợi, không cộng chuỗi, tài khoản checkpoint', async () => {
      await withCommentBlock(commentResultBlock({ errorCode: 'err_fb_comment_box_not_found', reason: 'checkpoint' }), async () => {
        const entry = await makeCampaign({ extra: { commentType: 'all', commentCount: 1 } })
        await run(entry, { url: CHECKPOINT_PAGE, missing: [ELEMENTS.fb_comment_box] })
        const out = await outcomes(entry.campaign.id)
        assert.deepEqual(out.map(o => [o.action_code, o.phase, o.error_code, o.signal.code]),
          [['fb_comment', 'before_send', 'err_fb_checkpoint', 'fb_checkpoint']], JSON.stringify(out))
        assert.deepEqual(await details(entry.campaign.id), [])
        assert.equal((await inputs(entry.campaign.id))[0].status, 'chờ xử lý')
        assert.equal(await loginStatus(entry.account.id), 'checkpoint')
        const streak = await one(`SELECT count_consecutive_bad_targets AS n FROM public.auto_campaign_error_state WHERE campaign_id = $1`, [entry.campaign.id])
        assert.ok(!streak || Number(streak.n) === 0, JSON.stringify(streak))
      })
    })

    await check('câu 533: block comment bản V607 trả thẳng err_fb_checkpoint (máy chưa có bản sửa bộ lập lịch vẫn ra FB04 qua đường mã block)', async () => {
      await withCommentBlock(commentResultBlock({ errorCode: 'err_fb_checkpoint', reason: 'checkpoint' }), async () => {
        const entry = await makeCampaign({ extra: { commentType: 'all', commentCount: 1 } })
        await run(entry, { url: CHECKPOINT_PAGE, missing: [ELEMENTS.fb_comment_box] })
        const out = await outcomes(entry.campaign.id)
        assert.deepEqual(out.map(o => [o.action_code, o.phase, o.error_code]), [['fb_comment', 'before_send', 'err_fb_checkpoint']], JSON.stringify(out))
        assert.equal((await inputs(entry.campaign.id))[0].status, 'chờ xử lý')
        assert.equal(await loginStatus(entry.account.id), 'checkpoint')
      })
    })

    await check('câu 533: trang thường thì mã block trả giữ nguyên (FB41 khi comment, FB40 khi không mở được ô đăng bài)', async () => {
      await withCommentBlock(commentResultBlock({ errorCode: 'err_fb_comment_box_not_found', reason: 'unknown' }), async () => {
        const entry = await makeCampaign({ extra: { commentType: 'all', commentCount: 1 } })
        await run(entry, { missing: [ELEMENTS.fb_comment_box] })
        const out = await outcomes(entry.campaign.id)
        assert.deepEqual(out.map(o => [o.action_code, o.phase, o.error_code]), [['fb_comment', 'before_send', 'err_fb_comment_box_not_found']], JSON.stringify(out))
        assert.equal((await inputs(entry.campaign.id))[0].status, 'hoàn thành')
        assert.equal(await loginStatus(entry.account.id), 'đã đăng nhập')
      })
      const post = await makeCampaign()
      await run(post, { missing: [ELEMENTS.fb_composer_button] })
      assert.deepEqual((await outcomes(post.campaign.id)).map(o => o.error_code), ['err_fb_group_composer_editor_not_found'])
      assert.equal(await loginStatus(post.account.id), 'đã đăng nhập')
    })

    await check('câu 533: mã block trả khi chưa rõ đã gửi (operationState unknown) trên trang xác minh: giữ mã của block, không đổi FB04', async () => {
      await withCommentBlock(commentResultBlock({ errorCode: 'err_fb_comment_box_not_found', reason: 'checkpoint', operationState: 'unknown' }), async () => {
        const entry = await makeCampaign({ extra: { commentType: 'all', commentCount: 1 } })
        await run(entry, { url: CHECKPOINT_PAGE, missing: [ELEMENTS.fb_comment_box] })
        const out = await outcomes(entry.campaign.id)
        assert.deepEqual(out.map(o => [o.action_code, o.phase, o.error_code]), [['fb_comment', 'in_flight', 'err_fb_comment_box_not_found']], JSON.stringify(out))
        assert.equal(await loginStatus(entry.account.id), 'đã đăng nhập')
      })
    })

    // Câu 639 / 3300 / 6279 của bộ kiểm lỗi (26/11/2026): comment seeding mở nhóm mà Facebook chuyển sang trang xác minh / đăng nhập; trang vẫn có
    // vùng chính nên không bước nào lỗi, bước chuẩn bị bài quét 0 bài, vòng comment 0 lần, workflow "xong" mà không có kết quả nào. Trước bản sửa
    // mục 6a của bộ lập lịch báo FB45 (data hoàn thành, tài khoản không đổi) nên tài khoản đang bị xác minh nhận hết data này tới data khác. Q6:
    // trang xác minh → FB04, trang đăng nhập → FB43 (data về hàng đợi, đổi trạng thái đăng nhập); trang thường vẫn FB45 như bộ cũ.
    const SEEDING_PREP_ID = 9658
    const seedingPrepBlock = code => ({ id: SEEDING_PREP_ID, name: 'fb_prepare_seeding_iterations', code, configSchema: [], defaultConfig: {}, isBuiltin: false })
    const seedingLikeWorkflow = () => ({
      id: WORKFLOW_ID, name: '[engine] Đăng nhóm', defaultVariables: {}, edges: [
        { id: 's1', source: 'prepare_iters', target: 'loop_comment' }, { id: 's2', source: 'loop_comment', target: 'comment', sourceHandle: 'body' }
      ],
      nodes: [
        { id: 'prepare_iters', blockId: SEEDING_PREP_ID, blockName: 'fb_prepare_seeding_iterations', config: {} },
        { id: 'loop_comment', blockId: 0, blockName: 'loop', systemType: 'loop',
          config: { loopType: 'forEach', itemsExpr: '(input && Array.isArray(input.commentIterations)) ? input.commentIterations : []' } },
        { id: 'comment', blockId: 34, blockName: 'fb_comment_at_position', config: {} }
      ]
    })
    // Như block 2859 production (V641): trang không có bài thì trả 0 bài, không lỗi, không mã.
    const PREP_NO_POSTS = `return { commentIterations: [], totalCount: 0, matchedCount: 0, scannedCount: 0, stopReason: 'no_new_posts' }`
    // Như block 2859 bản V658: trang xác minh thì trả mã FB04 chưa gửi kèm 0 bài.
    const PREP_V658_CHECKPOINT = `return { commentIterations: [], scannedCount: 0, matchedCount: 0, stopReason: 'checkpoint', actionResult: { actionCode: 'fb_comment',
      statusCode: 'campaign_detail_error', errorCode: 'err_fb_checkpoint', inputDataId: vars.inputDataId ?? null, operationState: 'not_committed',
      message: 'Facebook yêu cầu xác minh tài khoản (checkpoint)', data: { reason: 'checkpoint', url: '', source: 'fb_prepare_seeding_iterations' } } }`
    const withSeedingWorkflow = async (code, fn) => {
      const blocks = globalThis.__fbTest.blocks
      const workflows = globalThis.__fbTest.workflows
      const originalWorkflow = workflows.get(WORKFLOW_ID)
      blocks.set(SEEDING_PREP_ID, seedingPrepBlock(code))
      workflows.set(WORKFLOW_ID, seedingLikeWorkflow())
      try { await fn() } finally { blocks.delete(SEEDING_PREP_ID); workflows.set(WORKFLOW_ID, originalWorkflow) }
    }

    await check('câu 6279: seeding xong không có kết quả trên trang xác minh (mục 6a): FB04, data về hàng đợi, tài khoản checkpoint, không FB45', async () => {
      await withSeedingWorkflow(PREP_NO_POSTS, async () => {
        const entry = await makeCampaign({ extra: { commentType: 'all', commentCount: 1 } })
        await run(entry, { url: CHECKPOINT_PAGE })
        const out = await outcomes(entry.campaign.id)
        assert.deepEqual(out.map(o => [o.phase, o.error_code, o.signal.code]), [['before_send', 'err_fb_checkpoint', 'fb_checkpoint']], JSON.stringify(out))
        assert.deepEqual(await details(entry.campaign.id), [], 'FB04 không ghi dòng lịch sử')
        assert.equal((await inputs(entry.campaign.id))[0].status, 'chờ xử lý', 'data chưa gửi về hàng đợi')
        assert.equal(await loginStatus(entry.account.id), 'checkpoint')
      })
    })

    await check('câu 6279: seeding xong không có kết quả trên trang đăng nhập (mục 6a): FB43, data về hàng đợi, tài khoản chưa đăng nhập', async () => {
      await withSeedingWorkflow(PREP_NO_POSTS, async () => {
        const entry = await makeCampaign({ extra: { commentType: 'all', commentCount: 1 } })
        await run(entry, { url: LOGIN_PAGE })
        const out = await outcomes(entry.campaign.id)
        assert.deepEqual(out.map(o => [o.phase, o.error_code, o.signal.code]), [['before_send', 'err_engine_fb_logged_out', 'fb_logged_out']], JSON.stringify(out))
        assert.equal((await inputs(entry.campaign.id))[0].status, 'chờ xử lý')
        assert.equal(await loginStatus(entry.account.id), 'chưa đăng nhập')
      })
    })

    await check('câu 6279: seeding xong không có kết quả trên trang nhóm: FB45 như bộ cũ (data hoàn thành, tài khoản không đổi)', async () => {
      await withSeedingWorkflow(PREP_NO_POSTS, async () => {
        const entry = await makeCampaign({ extra: { commentType: 'all', commentCount: 1 } })
        await run(entry)
        const out = await outcomes(entry.campaign.id)
        assert.deepEqual(out.map(o => [o.phase, o.error_code]), [['before_send', 'err_engine_fb_no_history']], JSON.stringify(out))
        assert.equal((await inputs(entry.campaign.id))[0].status, 'hoàn thành')
        assert.equal(await loginStatus(entry.account.id), 'đã đăng nhập')
      })
    })

    await check('câu 6279: bước chuẩn bị bài bản V658 trả thẳng FB04 (bước không nằm trong danh mục): FB04 qua đường mã block, cả trên bộ lập lịch cũ', async () => {
      await withSeedingWorkflow(PREP_V658_CHECKPOINT, async () => {
        const entry = await makeCampaign({ extra: { commentType: 'all', commentCount: 1 } })
        await run(entry, { url: CHECKPOINT_PAGE })
        const out = await outcomes(entry.campaign.id)
        assert.deepEqual(out.map(o => [o.phase, o.error_code]), [['before_send', 'err_fb_checkpoint']], JSON.stringify(out))
        assert.deepEqual(await details(entry.campaign.id), [])
        assert.equal((await inputs(entry.campaign.id))[0].status, 'chờ xử lý')
        assert.equal(await loginStatus(entry.account.id), 'checkpoint')
      })
    })

    await check('block treo: quá ngưỡng không thao tác thì đóng cửa sổ ẩn, mốc không rõ kết quả (SYS04), lượt kết thúc', async () => {
      globalThis.__fbTest.runtimeSettings = { blockHangMinutes: 0.02 }
      try {
        const entry = await makeCampaign()
        const { page: fake } = await run(entry, { hangOn: ELEMENTS.fb_comment_box })
        assert.equal(fake.destroyed, true)
        const comment = (await outcomes(entry.campaign.id)).find(o => o.action_code === 'fb_comment' && !o.ok)
        assert.ok(comment, JSON.stringify(await outcomes(entry.campaign.id)))
        assert.equal(comment.signal.code, 'block_hang'); assert.equal(comment.phase, 'in_flight')
        assert.equal(comment.error_code, 'err_engine_unknown_delivery', 'Q20: treo sau dấu "sắp gửi" là không rõ kết quả')
        assert.ok(progress.some(p => p.includes('không phản hồi quá')), progress.join('\n'))
      } finally {
        globalThis.__fbTest.runtimeSettings = null
      }
    })

    await check('như bộ cũ: 4 data liền không thấy nút đăng (FB44, cộng chuỗi) thì tạm dừng chiến dịch, data đều hoàn thành', async () => {
      const entry = await makeCampaign({ targets: 5 })
      await run(entry, { notFound: [ELEMENTS.fb_post_button] })
      const campaign = await facade.getCampaign(entry.campaign.id)
      assert.equal(campaign.status, 'tạm dừng', JSON.stringify({ status: campaign.status, note: campaign.note }))
      // Câu anh duyệt 17/11: câu lỗi (mã) + bước tiếp theo của mã FB nối sau câu dừng theo chuỗi.
      assert.equal(String(campaign.note), 'Dừng sau 4 data lỗi/thất bại liên tiếp (ngưỡng 4): Không thấy nút hoặc ô cần bấm trên Facebook (FB44). Mở tab trình duyệt của tài khoản để kiểm tra.')
      const all = await inputs(entry.campaign.id)
      assert.deepEqual(all.map(r => r.status), ['hoàn thành', 'hoàn thành', 'hoàn thành', 'hoàn thành', 'chờ xử lý'])
    })

    await check('Q11: dừng theo chuỗi lỗi SYS99 thì AI đọc ảnh lỗi viết câu dừng như bộ cũ; AI không trả câu thì giữ câu của DB', async () => {
      const calls = []
      globalThis.__fbTest.ai = async (code, variables, context) => {
        calls.push({ code, variables, context })
        return { ok: true, content: '"Facebook hiện hộp thoại yêu cầu xác nhận trước khi đăng bài."' }
      }
      try {
        const entry = await makeCampaign({ targets: 5 })
        await run(entry, { failAfterClick: ELEMENTS.fb_post_button })
        const campaign = await facade.getCampaign(entry.campaign.id)
        assert.equal(campaign.status, 'tạm dừng', JSON.stringify({ status: campaign.status, note: campaign.note }))
        assert.equal(campaign.note, 'Dừng sau 4 data lỗi/thất bại liên tiếp (ngưỡng 4): Facebook hiện hộp thoại yêu cầu xác nhận trước khi đăng bài. (SYS99)')
        assert.equal(calls.length, 1, 'gọi AI một lần, lúc chiến dịch dừng')
        assert.equal(calls[0].code, 'campaign_error_screenshot_diagnosis')
        assert.match(calls[0].variables.imageDataUrl, /^data:image\/jpeg;base64,/)
        assert.equal(calls[0].context.campaignId, entry.campaign.id)
        assert.ok(progress.some(line => line.includes('Facebook hiện hộp thoại yêu cầu xác nhận trước khi đăng bài.')), progress.join('\n'))
        // AI không trả câu: giữ câu của DB.
        globalThis.__fbTest.ai = async () => ({ ok: false, error: 'AI quá hạn' })
        const second = await makeCampaign({ targets: 5 })
        await run(second, { failAfterClick: ELEMENTS.fb_post_button })
        const kept = await facade.getCampaign(second.campaign.id)
        assert.equal(kept.status, 'tạm dừng')
        assert.match(String(kept.note), /^Dừng sau 4 data lỗi\/thất bại liên tiếp \(ngưỡng 4\): .+\(SYS99\)$/)
        assert.ok(!String(kept.note).includes('hộp thoại'))
        // Dừng theo chuỗi FB44 (không phải SYS99): không gọi AI (anh chốt 17/11 chỉ SYS99).
        calls.length = 0
        globalThis.__fbTest.ai = async (code, variables, context) => { calls.push({ code }); return { ok: true, content: 'không được dùng' } }
        const third = await makeCampaign({ targets: 5 })
        await run(third, { notFound: [ELEMENTS.fb_post_button] })
        assert.equal(calls.length, 0)
        assert.equal((await facade.getCampaign(third.campaign.id)).note,
          'Dừng sau 4 data lỗi/thất bại liên tiếp (ngưỡng 4): Không thấy nút hoặc ô cần bấm trên Facebook (FB44). Mở tab trình duyệt của tài khoản để kiểm tra.')
      } finally {
        globalThis.__fbTest.ai = null
      }
    })

    await check('Q21: đến lịch quá 10 phút mà chưa chạy được thì ghi lý do một lần (đổi lý do mới ghi lại); chưa tới 10 phút thì chưa ghi', async () => {
      const late = await makeCampaign()
      const early = await makeCampaign()
      await db.query(`UPDATE public.auto_campaigns SET schedule = now() - interval '15 minutes' WHERE id = $1`, [late.campaign.id])
      await db.query(`UPDATE public.auto_campaigns SET schedule = now() - interval '5 minutes' WHERE id = $1`, [early.campaign.id])
      const nowIso = (await one('SELECT now() AS n')).n.toISOString()
      const load = async () => [await facade.getCampaign(late.campaign.id), await facade.getCampaign(early.campaign.id)]
      progress.length = 0
      await scheduler.noteOverdueCampaignWaits(await load(), 'Tài khoản chưa mở tab trình duyệt', nowIso)
      assert.equal((await facade.getCampaign(late.campaign.id)).note, 'Tài khoản chưa mở tab trình duyệt')
      assert.equal((await facade.getCampaign(early.campaign.id)).note, null)
      assert.deepEqual(progress, ['⚠️ Chưa thể chạy chiến dịch: Tài khoản chưa mở tab trình duyệt'])
      await scheduler.noteOverdueCampaignWaits(await load(), 'Tài khoản chưa mở tab trình duyệt', nowIso)
      assert.equal(progress.length, 1, 'lý do không đổi thì không ghi lại')
      await scheduler.noteOverdueCampaignWaits(await load(), 'Tài khoản chưa đăng nhập', nowIso)
      assert.equal((await facade.getCampaign(late.campaign.id)).note, 'Tài khoản chưa đăng nhập')
      assert.equal(progress.length, 2)
    })

    await check('tạm dừng giữa data (Q2): dừng trước comment kế tiếp, data đã đăng thì hoàn thành, data sau không chạy', async () => {
      const entry = await makeCampaign({ targets: 2 })
      let paused = false
      const host = scheduler.engineRunner.host
      const original = host.isPauseRequested
      host.isPauseRequested = id => paused && id === entry.campaign.id
      try {
        const { page: fake } = await run(entry, { onClick: sel => { if (sel === ELEMENTS.fb_comment_box) paused = true } })
        const rows = await details(entry.campaign.id)
        assert.deepEqual(rows.map(r => r.action_code), ['fb_post_group', 'fb_comment'], JSON.stringify(rows))
        assert.equal(fake.clicks.filter(c => c === ELEMENTS.fb_comment_box).length, 1, 'comment thứ hai không chạy')
        const all = await inputs(entry.campaign.id)
        assert.equal(all[0].status, 'hoàn thành'); assert.equal(all[1].status, 'chờ xử lý')
        assert.equal((await facade.getCampaign(entry.campaign.id)).status, 'tạm dừng', 'chiến dịch về tạm dừng sau khi nhả lượt')
        assert.ok(progress.some(p => p.startsWith('⏸ Chiến dịch')), progress.join('\n'))
      } finally {
        host.isPauseRequested = original
      }
    })

    // Lượt bị ngắt từ ngoài khi block đang chờ (ca kiểm lỗi 565, 566 ngày 20/11/2026): thoát / cập nhật app, tạm dừng, đăng xuất bật tín hiệu
    // huỷ, helpers.sleep ném "Block bị huỷ trong khi sleep". Trước bản sửa bộ dựng cũ ghi dòng "lỗi" err_undefined (SYS99): cộng chuỗi data
    // lỗi, làm dừng chiến dịch. Nay theo hai mã có sẵn: sau dấu gửi → SYS02 (đóng data, không gửi lại), trước dấu gửi → RUN01 (về hàng đợi).
    const streakOf = async campaign => (await db.query(`SELECT error_code, decision->'contrib'->>'streak' AS streak,
      decision->'contrib'->>'campaignEffect' AS effect FROM public.auto_engine_outcomes WHERE campaign_id = $1 AND NOT ok ORDER BY created_at`, [campaign])).rows
    const interruptAfter = ms => { setTimeout(() => scheduler.engineRunner.abortAll(), ms) }

    await check('bị ngắt khi đang chờ xác nhận sau cú bấm Đăng (ca 566): SYS02 thay SYS99, data đóng không đăng lại, không cộng chuỗi, không dừng chiến dịch', async () => {
      const entry = await makeCampaign({ targets: 2 })
      const { page: fake } = await run(entry, { verifyWaitMs: 5_000, onClick: sel => { if (sel === ELEMENTS.fb_post_button) interruptAfter(60) } })
      assert.equal(fake.clicks.filter(c => c === ELEMENTS.fb_post_button).length, 1, 'đã bấm Đăng đúng một lần')
      const out = (await outcomes(entry.campaign.id)).filter(o => o.action_code === 'fb_post_group')
      assert.equal(out.length, 1, JSON.stringify(out))
      assert.equal(out[0].error_code, 'err_engine_interrupted_while_sending', JSON.stringify(out))
      assert.equal(out[0].phase, 'in_flight')
      assert.match(String(out[0].signal?.message ?? ''), /Block bị huỷ trong khi sleep/, 'giữ câu lỗi gốc để tra')
      assert.ok((await marks(entry.campaign.id)).every(m => m.state !== 'pending'))
      const rows = (await details(entry.campaign.id)).filter(r => r.action_code === 'fb_post_group')
      assert.equal(rows.length, 1, JSON.stringify(rows)); assert.match(rows[0].log, /\(SYS02\)$/)
      const all = await inputs(entry.campaign.id)
      assert.equal(all[0].status, 'hoàn thành', 'không rõ bài đã lên chưa: đóng data, không đăng lại')
      assert.equal(all[1].status, 'chờ xử lý', 'data sau không chạy khi lượt đã bị ngắt')
      for (const o of await streakOf(entry.campaign.id)) {
        assert.notEqual(o.streak, 'increment', JSON.stringify(o)); assert.notEqual(o.effect, 'pause', JSON.stringify(o))
      }
      assert.notEqual((await facade.getCampaign(entry.campaign.id)).status, 'tạm dừng')
      assert.ok(!progress.some(p => p.includes('SYS99')), progress.join('\n'))
    })

    await check('bị ngắt trước cú bấm Đăng (đang gõ nội dung): không ghi lịch sử, data về hàng đợi, không có lỗi chung', async () => {
      const entry = await makeCampaign()
      const { page: fake } = await run(entry, { typeWaitMs: 5_000, onClick: sel => { if (sel === ELEMENTS.fb_composer_button) interruptAfter(60) } })
      assert.equal(fake.clicks.filter(c => c === ELEMENTS.fb_post_button).length, 0, 'chưa bấm Đăng')
      assert.deepEqual(await details(entry.campaign.id), [])
      const failures = await streakOf(entry.campaign.id)
      assert.ok(failures.every(o => o.error_code === 'err_engine_cancelled'), JSON.stringify(failures))
      assert.equal((await inputs(entry.campaign.id))[0].status, 'chờ xử lý')
      assert.ok((await marks(entry.campaign.id)).every(m => m.state !== 'pending'))
    })

    await check('bị ngắt khi block gửi tin đang chờ, dấu gửi đã ghi trước block (ca 565): SYS02 thay SYS99, không cộng chuỗi, không dừng chiến dịch', async () => {
      const entry = await makeCampaign({ actionId: 'facebook_message_uid' })
      await run(entry, { sendWaitMs: 5_000, onEvaluate: code => { if (code === 'sendWaitMs') interruptAfter(60) } })
      const out = await outcomes(entry.campaign.id)
      assert.equal(out.length, 1, JSON.stringify(out))
      assert.equal(out[0].error_code, 'err_engine_interrupted_while_sending', JSON.stringify(out))
      assert.equal(out[0].phase, 'in_flight')
      const rows = await details(entry.campaign.id)
      assert.equal(rows.length, 1, JSON.stringify(rows)); assert.match(rows[0].log, /\(SYS02\)$/)
      assert.equal((await inputs(entry.campaign.id))[0].status, 'hoàn thành')
      for (const o of await streakOf(entry.campaign.id)) {
        assert.notEqual(o.streak, 'increment', JSON.stringify(o)); assert.notEqual(o.effect, 'pause', JSON.stringify(o))
      }
      assert.notEqual((await facade.getCampaign(entry.campaign.id)).status, 'tạm dừng')
    })

    await check('block lỗi thật khi lượt không bị ngắt vẫn là lỗi chung như cũ (bản sửa lượt bị ngắt không che lỗi của trang)', async () => {
      const entry = await makeCampaign()
      await run(entry, { verifyWaitMs: 20, formClosed: false })
      const out = (await outcomes(entry.campaign.id)).filter(o => o.action_code === 'fb_post_group')
      assert.equal(out.length, 1, JSON.stringify(out)); assert.equal(out[0].error_code, 'err_undefined')
    })

    await check('đăng trang cá nhân (lượt theo lịch, không có dòng data): một lượt cho mốc lịch, dòng lịch sử như bộ cũ, mốc đã chạy không chạy lại', async () => {
      const entry = await makeCampaign({ targets: 0, actionId: 'facebook_timeline_post', extra: { enableComment: false } })
      const { result, page: fake } = await run(entry)
      assert.equal(result.targets, 1, JSON.stringify(result))
      const rows = await details(entry.campaign.id)
      assert.deepEqual(rows.map(r => [r.input_data_id, r.action_code, r.status, r.log]), [[null, 'fb_post_my_profile', 'thành công', 'Đăng bài thành công']])
      const runs = (await db.query(`SELECT input_data_id, slot_at, completed_at, marks FROM public.auto_engine_target_runs WHERE campaign_id = $1`,
        [entry.campaign.id])).rows
      assert.equal(runs.length, 1); assert.equal(runs[0].input_data_id, null); assert.ok(runs[0].slot_at); assert.ok(runs[0].completed_at)
      assert.deepEqual(runs[0].marks.map(m => [m.actionCode, m.state]), [['fb_post_my_profile', 'delivered']])
      assert.equal(fake.clicks.filter(c => c === ELEMENTS.fb_post_button).length, 1)
      assert.ok(progress.some(p => p.startsWith('📝 Đăng bài thành công')), progress.join('\n'))
      const after = await facade.getCampaign(entry.campaign.id)
      // Như handleCampaignCompletion của bộ cũ: không nhiều khung giờ / không chạy lại sau N giờ thì hoàn thành sau lượt.
      assert.equal(after.status, 'hoàn thành', JSON.stringify({ status: after.status, schedule: after.schedule, note: after.note }))
      // Chạy lại ngay: mốc lịch cũ đã chạy (hoặc lịch đã sang mốc kế tiếp chưa tới) thì không đăng lần hai.
      const again = await run({ ...entry, campaign: after })
      assert.equal(again.result.targets, 0, JSON.stringify(again.result))
      assert.equal((await details(entry.campaign.id)).length, 1)
    })

    await check('newsfeed chỉ lướt (không like / comment, không có thao tác): chạy workflow, chốt im lặng FB45, không ghi lịch sử, không bỏ lượt mở', async () => {
      const entry = await makeCampaign({ targets: 0, actionId: 'facebook_newsfeed_interaction',
        extra: { enablePostLike: false, newsfeedLikeLimit: 0, enableComment: false, newsfeedCommentLimit: 0, newsfeedTimeMinutes: 1 } })
      assert.deepEqual(scheduler.engineRunner.support(entry.account, entry.campaign), { ok: true })
      const { result } = await run(entry)
      assert.equal(result.targets, 1, JSON.stringify(result))
      assert.equal((await details(entry.campaign.id)).length, 0)
      const runs = (await db.query(`SELECT slot_at, completed_at, final_error_code FROM public.auto_engine_target_runs WHERE campaign_id = $1`,
        [entry.campaign.id])).rows
      assert.equal(runs.length, 1); assert.ok(runs[0].slot_at); assert.ok(runs[0].completed_at, 'lượt đã chốt, không để mở')
      assert.deepEqual((await outcomes(entry.campaign.id)).map(o => [o.action_code, o.error_code]), [['', 'err_engine_fb_no_history']])
      assert.equal((await facade.getCampaign(entry.campaign.id)).status, 'hoàn thành')
    })

    await check('mời vào nhóm theo lô: block nhận đủ biến của bộ cũ (lô một người), trả 3 kết quả cho cùng data → 3 dòng lịch sử đúng trạng thái, dấu gửi được giải, data hoàn thành; thiếu group nhận lời mời → lỗi cấu hình', async () => {
      const entry = await makeCampaign({ actionId: 'facebook_group_invite', extra: { ...INVITE_GROUP } })
      const { result } = await run(entry)
      assert.equal(result.targets, 1, JSON.stringify(result))
      const rows = await details(entry.campaign.id)
      // Như processFacebookGroupInviteOutput của bộ cũ: "selected" + gửi được = thành công (câu tự dựng), câu của block giữ nguyên.
      assert.deepEqual(rows.map(r => [r.action_code, r.status, r.log.replace(/ \([A-Z]+[0-9]+\)$/, '')]), [
        ['fb_group_invite', 'thành công', 'Đã gửi lời mời vào group "Nhóm thử" cho "Nhóm 1"'],
        // Dòng lỗi: câu đã duyệt của SYS99 (Q23) như mọi dòng lỗi của engine; câu của block giữ trong data.signal.message.
        ['fb_group_invite', 'đã là thành viên', 'Đã là thành viên của group'], ['fb_group_invite', 'lỗi', 'Có lỗi xảy ra']])
      assert.equal(new Set(rows.map(r => r.result_key)).size, 3, 'mỗi kết quả một khoá')
      // Dấu gửi được giải ở dòng đầu. Data hoàn thành, không gửi lại (chính sách của cả ba trạng thái đều hoàn thành data).
      assert.deepEqual((await marks(entry.campaign.id)).map(m => [m.actionCode, m.state !== 'pending']), [['fb_group_invite', true]])
      assert.equal((await inputs(entry.campaign.id))[0].status, 'hoàn thành')
      // Bấm gửi lỗi mà người này đã được chọn: như bộ cũ, data về hàng đợi, không ghi dòng.
      const submitFail = await makeCampaign({ actionId: 'facebook_group_invite', extra: { ...INVITE_GROUP, facebookGroupInviteTargetGroupName: 'Nhóm thử gửi lỗi' } })
      await run(submitFail)
      assert.equal((await details(submitFail.campaign.id)).length, 0)
      assert.equal((await inputs(submitFail.campaign.id))[0].status, 'chờ xử lý')
      // Block không trả kết quả cho data: như bộ cũ ghi dòng "lỗi" (bộ cũ còn tạm dừng ngay; engine dừng theo chuỗi lỗi).
      const empty = await makeCampaign({ actionId: 'facebook_group_invite', extra: { ...INVITE_GROUP, facebookGroupInviteTargetGroupName: 'Nhóm thử trống' } })
      await run(empty)
      assert.deepEqual((await details(empty.campaign.id)).map(r => [r.action_code, r.status]), [['fb_group_invite', 'lỗi']])
      // Thiếu group nhận lời mời: lỗi cấu hình như bộ cũ (câu của bộ cũ), không chạy data nào.
      const noGroup = await makeCampaign({ actionId: 'facebook_group_invite', extra: {} })
      const second = await run(noGroup)
      assert.equal(second.result.reason, 'config_invalid', JSON.stringify(second.result))
      assert.equal((await details(noGroup.campaign.id)).length, 0)
      assert.equal((await inputs(noGroup.campaign.id))[0].status, 'chờ xử lý')
      const noted = (await db.query('SELECT note FROM public.auto_campaigns WHERE id = $1', [noGroup.campaign.id])).rows[0]
      // Ghi chú theo câu đã duyệt của CFG02 như mọi lỗi cấu hình của engine (bộ cũ ghi câu riêng, không dừng chiến dịch).
      assert.match(String(noted.note), /\(CFG02\)/)
    })

    await check('nút "Lý do đang chờ" hiểu engine (R17): tài khoản còn token bộ cũ → câu chờ lượt trước; chạy được rồi thì quên', async () => {
      const entry = await makeCampaign()
      await db.query('UPDATE public.auto_accounts SET runtime_operation_claim_token = gen_random_uuid() WHERE id = $1', [entry.account.id])
      const first = await run(entry)
      assert.equal(first.result.reason, 'legacy_busy', JSON.stringify(first.result))
      scheduler.observeEngineResult(entry.account, entry.campaign, first.result)
      const runtime = scheduler.getDiagnosticRuntime(new AbortController().signal)
      assert.match(String(runtime.engineReason(entry.account, entry.campaign)), /lượt chạy hoặc tác vụ trước chưa kết thúc/)
      assert.equal(runtime.engineReason({ ...entry.account, id: entry.account.id + 100000 }, entry.campaign), null, 'chỉ đúng tài khoản đã quan sát')
      await db.query('UPDATE public.auto_accounts SET runtime_operation_claim_token = NULL WHERE id = $1', [entry.account.id])
      const second = await run(entry)
      assert.equal(second.result.targets, 1, JSON.stringify(second.result))
      scheduler.observeEngineResult(entry.account, entry.campaign, second.result)
      assert.equal(runtime.engineReason(entry.account, entry.campaign), null, 'chạy được rồi thì không còn câu chờ')
    })

    const detailsOf = async inputDataId => (await db.query(`SELECT input_data_id, action_code, action_name, status, log, data, result_key
      FROM public.auto_campaign_details WHERE input_data_id = $1 ORDER BY id`, [inputDataId])).rows
    const shareRuns = async (campaign, ids) => (await db.query(`SELECT input_data_id, marks, final_target_status FROM public.auto_engine_target_runs
      WHERE campaign_id = $1 AND input_data_id = ANY($2) ORDER BY id`, [campaign, ids])).rows
    const fbPostCount = async account => (await one(`SELECT coalesce(max(count_action_in_day), 0)::int AS n FROM public.auto_account_action_status
      WHERE account_id = $1 AND action_code = 'fb_post_group'`, [account])).n

    await check('đăng nhóm kèm chia sẻ (như bộ cũ): nhóm đã chọn được nhận vào lượt, ghi dấu trước cú bấm Đăng; mỗi nhóm một dòng "Đăng bài dạng chia sẻ", data nhóm hoàn thành', async () => {
      const entry = await makeCampaign({ targets: 4, extra: { enableGroupPostShareToJoinedGroups: true } })
      const [main, shareA, shareB, last] = entry.ids
      const { result, page: fake } = await run(entry)
      assert.equal(result.targets, 2, JSON.stringify(result))
      const run0 = globalThis.__fbTest.runs.find(r => r.variables?.engineTargetRunId && r.variables.groupPostShareTargets?.length)
      assert.deepEqual(run0.variables.groupPostShareTargets.map(t => t.id), [shareA, shareB, last], 'ứng viên như bộ cũ (tên nhóm không trùng)')
      assert.equal(run0.variables.groupPostShareMaxCount, 3)
      for (const [id, nameOf] of [[shareA, 'Nhóm 2'], [shareB, 'Nhóm 3']]) {
        const rows = await detailsOf(id)
        assert.deepEqual(rows.map(r => [r.action_code, r.action_name, r.status, r.log]), [['fb_post_group', 'Đăng bài', 'thành công', `Đăng bài dạng chia sẻ vào ${nameOf}`]])
        assert.equal(rows[0].data.shareMode, 'group_composer_add_group'); assert.equal(Number(rows[0].data.sharedFromInputDataId), main)
      }
      assert.deepEqual((await detailsOf(main)).map(r => [r.action_code, r.status])[0], ['fb_post_group', 'thành công'])
      const all = await inputs(entry.campaign.id)
      assert.deepEqual(all.map(r => r.status), ['hoàn thành', 'hoàn thành', 'hoàn thành', 'hoàn thành'])
      assert.deepEqual(all.filter(r => [shareA, shareB].includes(Number(r.id))).map(r => r.note), ['Đăng bài dạng chia sẻ', 'Đăng bài dạng chia sẻ'])
      const runs = await shareRuns(entry.campaign.id, [shareA, shareB])
      assert.equal(runs.length, 2)
      assert.ok(runs.every(r => r.marks.length === 1 && r.marks[0].stepKey === 'share_post' && r.marks[0].state === 'delivered'), JSON.stringify(runs))
      assert.equal(fake.clicks.filter(c => c === ELEMENTS.fb_post_button).length, 2, 'một cú bấm cho data chính + 2 nhóm, một cho data cuối')
      assert.equal(await fbPostCount(entry.account.id), 4, 'tính lượt như bộ cũ: 2 bài chính + 2 nhóm chia sẻ')
      assert.ok(progress.some(p => p === '🔁 Đã chia sẽ bài viết vào nhóm "Nhóm 2"'), progress.join('\n'))
    })

    await check('đăng nhóm kèm chia sẻ, không thấy nút Đăng (chưa bấm): nhóm chia sẻ về hàng đợi, không ghi lịch sử, trả lại lượt', async () => {
      const entry = await makeCampaign({ targets: 3, extra: { enableGroupPostShareToJoinedGroups: true } })
      const [, shareA, shareB] = entry.ids
      await run(entry, { notFound: [ELEMENTS.fb_post_button] })
      const all = await inputs(entry.campaign.id)
      assert.deepEqual(all.map(r => r.status), ['hoàn thành', 'chờ xử lý', 'chờ xử lý'])
      assert.ok(all.slice(1).every(r => /SYS01/.test(String(r.note))), JSON.stringify(all))
      assert.equal((await detailsOf(shareA)).length + (await detailsOf(shareB)).length, 0)
      assert.ok((await shareRuns(entry.campaign.id, [shareA, shareB])).every(r => r.marks[0].state === 'not_delivered'))
      assert.equal(await fbPostCount(entry.account.id), 0)
    })

    await check('đăng nhóm kèm chia sẻ, bấm Đăng rồi không rõ kết quả: nhóm chia sẻ đóng, ghi "không rõ", không đăng lại', async () => {
      const entry = await makeCampaign({ targets: 3, extra: { enableGroupPostShareToJoinedGroups: true } })
      const [, shareA, shareB] = entry.ids
      await run(entry, { failAfterClick: ELEMENTS.fb_post_button })
      const all = await inputs(entry.campaign.id)
      assert.deepEqual(all.map(r => r.status), ['hoàn thành', 'hoàn thành', 'hoàn thành'])
      for (const id of [shareA, shareB]) {
        const out = (await db.query(`SELECT error_code, delivery_state FROM public.auto_engine_outcomes o JOIN public.auto_engine_target_runs r
          ON r.id = o.target_run_id WHERE r.input_data_id = $1`, [id])).rows
        assert.deepEqual(out.map(o => [o.error_code, o.delivery_state]), [['err_engine_unknown_delivery', 'unknown']])
        assert.equal((await detailsOf(id)).length, 1, 'ghi một dòng "không rõ"')
      }
    })

    await check('tìm data trong group (Q5): dòng "Tìm data" không gắn thao tác như bộ cũ, không tính lượt, data hoàn thành', async () => {
      const entry = await makeCampaign({ actionId: 'facebook_find_data_group', targets: 1, extra: { isFindUid: true, isFindInPost: true } })
      const { result } = await run(entry)
      assert.equal(result.targets, 1, JSON.stringify(result))
      const rows = await detailsOf(entry.ids[0])
      assert.equal(rows.length, 1, JSON.stringify(rows))
      assert.deepEqual([rows[0].action_code, rows[0].action_name, rows[0].status], [null, 'Tìm data', 'thành công'])
      assert.deepEqual(rows[0].data.uids, ['100001', '100002'])
      const out = await outcomes(entry.campaign.id)
      assert.deepEqual(out.map(o => [o.action_code, o.ok]), [['', true]])
      assert.equal((await inputs(entry.campaign.id))[0].status, 'hoàn thành')
      assert.equal((await one(`SELECT count(*)::int AS n FROM public.auto_account_action_status WHERE account_id = $1`, [entry.account.id])).n, 0)
      assert.ok(progress.some(p => p.startsWith('✅ ')), progress.join('\n'))
    })

    await check('tìm data lỗi: dòng "lỗi" không gắn thao tác (FB42 theo trạng thái), cộng chuỗi như bộ cũ, data hoàn thành kèm ghi chú', async () => {
      const entry = await makeCampaign({ actionId: 'facebook_find_data_group', targets: 1, extra: {} })
      await run(entry, { missing: [ELEMENTS.fb_group_feed] })
      const rows = await detailsOf(entry.ids[0])
      assert.deepEqual(rows.map(r => [r.action_code, r.action_name, r.status]), [[null, 'Tìm data', 'lỗi']], JSON.stringify(rows))
      assert.match(rows[0].log, /^Lỗi tìm data trong group Nhóm 1/)
      const out = await outcomes(entry.campaign.id)
      assert.deepEqual(out.map(o => o.error_code), ['err_engine_fb_action_failed'])
      const input = (await inputs(entry.campaign.id))[0]
      assert.equal(input.status, 'hoàn thành'); assert.match(String(input.note), /Lỗi tìm data/)
      assert.equal((await one(`SELECT count_consecutive_bad_targets AS n FROM public.auto_campaign_error_state WHERE campaign_id = $1`,
        [entry.campaign.id])).n, 1)
    })

    await check('V752 tìm data: không tìm theo từ khóa thì y như workflow trước V752; tìm theo từ khóa (vòng lặp) cũng ra kết quả như vậy, cả lúc bước lỗi', async () => {
      const workflows = globalThis.__fbTest.workflows
      const runWith = async (wf, scenario, extra = {}) => {
        workflows.set(FIND_WORKFLOW_ID, wf)
        const entry = await makeCampaign({ actionId: 'facebook_find_data_group', targets: 1, extra: { isFindUid: true, isFindInPost: true, ...extra } })
        await run(entry, scenario)
        const rows = (await detailsOf(entry.ids[0])).map(r => [r.action_code, r.action_name, r.status, r.log])
        const out = (await outcomes(entry.campaign.id)).map(o => [o.action_code, o.ok, o.phase, o.error_code,
          String(o.result_key).replace(/^v2:\d+:/, '').replace(/^node-gs-/, 'node-').replace(/#\d+(?=:|$)/, '')])
        const input = (await inputs(entry.campaign.id))[0]
        const streak = (await one(`SELECT count_consecutive_bad_targets AS n FROM public.auto_campaign_error_state WHERE campaign_id = $1`,
          [entry.campaign.id]))?.n ?? 0
        return { rows, out, input: [input.status, input.note], streak, keys: (await outcomes(entry.campaign.id)).map(o => o.result_key) }
      }
      const strip = r => ({ ...r, keys: undefined })
      try {
        for (const scenario of [{}, { missing: [ELEMENTS.fb_group_feed] }]) {
          const linear = await runWith(findLinearWorkflow(), scenario)
          const v752 = await runWith(findLoopWorkflow(), scenario)
          assert.deepEqual(v752, { ...v752, keys: v752.keys }, '')
          assert.deepEqual(strip(v752), strip(linear), JSON.stringify({ linear, v752 }))
          assert.deepEqual(v752.keys.map(k => k.replace(/^v2:\d+:/, '')), linear.keys.map(k => k.replace(/^v2:\d+:/, '')), 'không từ khóa: cùng khoá kết quả')
          const stepsBefore = globalThis.__fbTest.runSteps.length
          const keyword = await runWith(findLoopWorkflow(), scenario, { isFindInGroupByKeywords: true, groupSearchKeywords: 'a, b' })
          const ranNodes = globalThis.__fbTest.runSteps.slice(stepsBefore).map(step => step.nodeId ?? step.node_id)
          assert.ok(ranNodes.includes('node-gs-collect-posts') && !ranNodes.includes('node-collect-posts'), JSON.stringify(ranNodes))
          assert.deepEqual(strip(keyword), strip(linear), JSON.stringify({ linear, keyword }))
          assert.ok(keyword.keys.every(k => !/loop/.test(k)), JSON.stringify(keyword.keys))
        }
      } finally {
        workflows.set(FIND_WORKFLOW_ID, findWorkflow())
      }
    })

    await check('script tra lỗi (R1): hàm trace_v1 / health_v1 trên kết quả thật của bài này, bản in không lỗi và có vết thao tác, mã ảnh', async () => {
      const { printTrace, printHealth } = require('./trace.cjs')
      const entry = await makeCampaign()
      await run(entry, { notFound: [ELEMENTS.fb_post_button] })
      const trace = (await db.query('SELECT public.aka_agent_engine_trace_v1($1) AS r', [entry.ids[0]])).rows[0].r
      assert.equal(trace.ok, true); assert.equal(trace.runs.length, 1, JSON.stringify(trace))
      const health = (await db.query('SELECT public.aka_agent_engine_health_v1(1) AS r')).rows[0].r
      assert.equal(health.ok, true, JSON.stringify(health))
      const lines = []
      const log = console.log
      console.log = (...parts) => lines.push(parts.join(' '))
      try { printTrace(trace); printHealth(health) } finally { console.log = log }
      const text = lines.join('\n')
      assert.match(text, /=== Lượt data #\d+ · chiến dịch/)
      assert.match(text, /click:fb_post_button/)
      assert.match(text, /vết thao tác \(\d+.*\):/)
      assert.match(text, /ảnh lỗi trên máy khách: [0-9a-f-]{36}/)
      assert.match(text, /Kết quả FB theo mã:/)
    })

    // Tiến trình và mã lỗi như bộ cũ (anh chốt 18/11/2026, docs/ENGINE_V2_FACEBOOK_PROGRESS_PARITY.md): V575 trên DB thử, dấu hiệu mới nạp
    // như Desktop đọc facebook.error_signs (bản thật nhớ 10 phút nên bài kiểm đặt thẳng).
    await applyV575(db)
    const v575Signs = JSON.parse(V575.SIGNS_AFTER_JSON).map(sign => ({ ...sign,
      texts: sign.texts.map(text => text.normalize('NFC').replace(/\s+/g, ' ').trim().toLowerCase()) }))
    const tomorrowVn = (await one(`SELECT to_char((now() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date + 1, 'DD/MM') AS d`)).d

    await check('V575 mục 7a + 8: comment không thấy ô bình luận → FB41, câu không còn XPath, mỗi lỗi đúng một dòng "❌ … "<nhóm>"", tính lượt như FB42', async () => {
      const blocks = globalThis.__fbTest.blocks
      const original = blocks.get(34)
      // Như block 2851 production: chờ ô bình luận không thấy thì trả commentFailed kèm câu lỗi của hàm chờ (có XPath).
      blocks.set(34, { ...original, code: `
const box = await helpers.element('fb_comment_box')
try { await page.waitForSelector(box, { timeout: 100 }) } catch (cause) {
  return { commented: false, commentFailed: true, position: vars.loopIndex + 1, error: String(cause.message) }
}
await page.click(box)
await page.press('Enter')
return { commented: true, position: vars.loopIndex + 1, text: 'Bình luận ' + (vars.loopIndex + 1) }` })
      globalThis.__fbTest.runtimeSettings = { errorSigns: v575Signs }
      try {
        const entry = await makeCampaign()
        await run(entry, { missing: [ELEMENTS.fb_comment_box] })
        const rows = await details(entry.campaign.id)
        assert.deepEqual(rows.map(r => [r.action_code, r.status]), [['fb_post_group', 'thành công'], ['fb_comment', 'thất bại'], ['fb_comment', 'thất bại']],
          JSON.stringify(rows))
        assert.deepEqual(rows.slice(1).map(r => r.log), ['Không comment được bài của mình: không thấy ô bình luận (FB41)',
          'Không comment được bài thứ 2: không thấy ô bình luận (FB41)'])
        const out = (await outcomes(entry.campaign.id)).filter(o => o.action_code === 'fb_comment')
        assert.deepEqual(out.map(o => o.error_code), ['err_fb_comment_box_not_found', 'err_fb_comment_box_not_found'])
        assert.ok(out.every(o => !String(o.signal.message).includes('waitForSelector')), JSON.stringify(out.map(o => o.signal)))
        const failures = progress.filter(line => line.includes('Không comment được'))
        assert.equal(failures.length, 2, progress.join('\n'))
        assert.ok(failures.every(line => /^❌ .+ "Nhóm 1": Không comment được (bài của mình|bài thứ 2): không thấy ô bình luận \(FB41\)$/u.test(line)), failures.join('\n'))
        assert.ok(!progress.some(line => /waitForSelector|\/\/div|⚠️ Không comment/.test(line)), progress.join('\n'))
        assert.equal((await one(`SELECT count_action_in_day AS n FROM public.auto_account_action_status WHERE account_id = $1 AND action_code = 'fb_comment'`,
          [entry.account.id])).n, 2, 'tính lượt như FB42 hôm nay')
        assert.equal((await inputs(entry.campaign.id))[0].status, 'hoàn thành')
      } finally {
        blocks.set(34, original)
        globalThis.__fbTest.runtimeSettings = null
      }
    })

    // V688 (30/11/2026, câu 17364): comment seeding mở thẳng link bài đã chọn khi không bấm được ô đúng bài. Block thật kiểm ở v688-smoke.cjs; ở đây
    // kiểm bộ lập lịch với đúng hình dạng kết quả của block: FB04 chưa gửi ở trang xác minh, FB41 như hôm nay, trường theo dõi thêm trong kết quả bước.
    const SEEDING_V688_COMMENT = `
const item = vars.loopItem || {}
if (item.go === 'link') {
  await page.navigate(item.postUrl)
  const message = 'Facebook yêu cầu xác minh tài khoản (checkpoint)'
  return { commented: false, commentFailed: true, position: item.position, text: 'x', imageCount: 0, error: message,
    actionResult: { actionCode: 'fb_comment', statusCode: 'campaign_detail_error', errorCode: 'err_fb_checkpoint', inputDataId: vars.inputDataId ?? null,
      operationState: 'not_committed', message, data: { reason: 'checkpoint', url: '', source: 'fb_comment_at_position' } } }
}
if (item.go === 'missing') return { commented: false, commentFailed: true, position: item.position, text: 'x', imageCount: 0,
  error: "waitForSelector timeout: //*[@role='dialog']//*[@role='textbox']", rewrittenContent: false }
await page.press('Enter')
return { commented: true, commentUrl: '', position: item.position, text: 'Bình luận', imageCount: 0, commentPostId: '111', commentTarget: 'feed' }`
    const runSeedingV688 = async (iterations, scenario = {}) => {
      const blocks = globalThis.__fbTest.blocks
      const originalComment = blocks.get(34)
      blocks.set(34, { ...originalComment, code: SEEDING_V688_COMMENT })
      globalThis.__fbTest.runtimeSettings = { errorSigns: v575Signs }
      let entry
      try {
        await withSeedingWorkflow(`return { commentIterations: ${JSON.stringify(iterations)}, scannedCount: 9, matchedCount: ${iterations.length} }`, async () => {
          entry = await makeCampaign({ extra: { commentType: 'all', commentCount: 1 } })
          await run(entry, scenario)
        })
      } finally {
        blocks.set(34, originalComment)
        globalThis.__fbTest.runtimeSettings = null
      }
      return { entry, outs: await outcomes(entry.campaign.id), rows: await details(entry.campaign.id), data: await inputs(entry.campaign.id), login: await loginStatus(entry.account.id) }
    }
    const POST_LINK = 'https://www.facebook.com/groups/1/posts/111/'

    await check('V688: mở link bài ra trang xác minh khi chưa comment bài nào: FB04, data về hàng đợi, tài khoản checkpoint, không dòng lịch sử', async () => {
      const r = await runSeedingV688([{ position: 3, postUrl: POST_LINK, go: 'link' }], { redirectTo: CHECKPOINT_PAGE })
      assert.deepEqual(r.outs.map(o => [o.action_code, o.phase, o.error_code]), [['fb_comment', 'before_send', 'err_fb_checkpoint']], JSON.stringify(r.outs))
      assert.deepEqual(r.rows, [])
      assert.equal(r.data[0].status, 'chờ xử lý')
      assert.equal(r.login, 'checkpoint')
    })

    await check('V688: đã comment bài đầu rồi mở link bài sau ra trang xác minh: giữ dòng thành công, data không chạy lại (không comment trùng), tài khoản checkpoint', async () => {
      const r = await runSeedingV688([{ position: 1, postUrl: POST_LINK }, { position: 4, postUrl: POST_LINK, go: 'link' }], { redirectTo: CHECKPOINT_PAGE })
      assert.deepEqual(r.rows.map(d => [d.action_code, d.status]), [['fb_comment', 'thành công']], JSON.stringify(r.rows))
      assert.notEqual(r.data[0].status, 'chờ xử lý', JSON.stringify(r.data))
      assert.equal(r.login, 'checkpoint')
    })

    await check('V688: bài sau không ra đúng bài: FB41 như hôm nay, câu không có XPath, bài đầu vẫn thành công, data hoàn thành', async () => {
      const r = await runSeedingV688([{ position: 1, postUrl: POST_LINK }, { position: 4, postUrl: POST_LINK, go: 'missing' }])
      assert.deepEqual(r.outs.map(o => [o.action_code, o.ok, o.error_code]).sort(), [['fb_comment', false, 'err_fb_comment_box_not_found'], ['fb_comment', true, null]].sort(),
        JSON.stringify(r.outs))
      assert.ok(r.rows.some(d => d.log.includes('không thấy ô bình luận') && !d.log.includes('waitForSelector')), JSON.stringify(r.rows))
      assert.equal(r.data[0].status, 'hoàn thành')
      assert.equal(r.login, 'đã đăng nhập')
    })

    await check('V575 mục 7c: tệp chỉ có trên máy mà không còn → CFG20, không tải được → CFG01; dừng chiến dịch ngay, data giữ lại, không lịch sử', async () => {
      const missingFile = path.join(userData, 'khong-co', 'anh.jpg')
      const cases = [
        [[{ name: 'anh.jpg', localPath: missingFile }], 'err_media_local_file_missing',
          'Ảnh, video hoặc tệp của chiến dịch không còn trên máy (CFG20). Mở chiến dịch, chọn lại ảnh, video hoặc tệp rồi bấm Tiếp tục chiến dịch.'],
        [[{ name: 'anh.jpg', localPath: missingFile, cloudUrl: 'http://127.0.0.1:9/anh.jpg' }], 'err_media_file_missing',
          'Không tải được ảnh, video hoặc tệp của chiến dịch (CFG01). Mở chiến dịch, chọn lại ảnh, video hoặc tệp rồi bấm Tiếp tục chiến dịch.']
      ]
      for (const [images, code, note] of cases) {
        const entry = await makeCampaign({ targets: 2 })
        await db.query('UPDATE public.auto_campaigns SET images = $2 WHERE id = $1', [entry.campaign.id, JSON.stringify(images)])
        const { page: fake } = await run({ ...entry, campaign: await facade.getCampaign(entry.campaign.id) })
        assert.equal(fake.clicks.length, 0, 'không bấm gì')
        assert.deepEqual((await outcomes(entry.campaign.id)).map(o => [o.error_code, o.phase]), [[code, 'before_send']])
        assert.equal((await details(entry.campaign.id)).length, 0)
        assert.deepEqual((await inputs(entry.campaign.id)).map(r => r.status), ['chờ xử lý', 'chờ xử lý'], 'data không bị đóng')
        const campaign = await facade.getCampaign(entry.campaign.id)
        assert.deepEqual([campaign.status, campaign.note], ['tạm dừng', note])
        assert.ok(progress.some(line => line.startsWith('⚠️ ') && line.endsWith(`(${code === 'err_media_file_missing' ? 'CFG01' : 'CFG20'})`) && line.includes('"Nhóm 1"')),
          progress.join('\n'))
        assert.ok(progress.includes('⏸ Chiến dịch "Đăng nhóm Desktop" đã được tạm dừng.'), progress.join('\n'))
      }
    })

    await check('mục 3: nhắn UID "Lấy đề xuất bạn bè": chiến dịch chưa có data thì engine lấy đề xuất như bộ cũ rồi nhắn; đã có data thì không lấy lại', async () => {
      const original = { action: facade.getCampaignAction, batch: facade.createCampaignInputDataBatchWithRollback }
      facade.getCampaignAction = async id => id === 'facebook_message_uid' ? { id, workflowId: SUGGEST_WORKFLOW_ID, limitCheckActionCodes: [] } : original.action(id)
      const inserted = []
      facade.createCampaignInputDataBatchWithRollback = async rows => {
        for (const row of rows) {
          inserted.push(row)
          await db.query(`INSERT INTO public.auto_campaign_input_data (campaign_id, name, uid, status, note, is_delete) VALUES ($1, $2, $3, $4, $5, false)`,
            [row.campaignId, row.name, row.uid, row.status, row.note])
        }
      }
      try {
        const entry = await makeCampaign({ targets: 0, actionId: 'facebook_message_uid', extra: { useSuggestedFriends: true, suggestedFriendsCount: 2 } })
        assert.deepEqual(scheduler.engineRunner.support(entry.account, entry.campaign), { ok: true })
        const { result } = await run(entry)
        assert.equal(result.targets, 2, JSON.stringify(result))
        assert.deepEqual(inserted.map(r => [r.uid, r.name]), [['100001', 'Bạn A'], ['100002', 'Bạn B']], 'đề xuất trùng UID bỏ như bộ cũ')
        assert.ok(progress.includes('ℹ️ Bắt đầu lấy 2 đề xuất bạn bè từ Facebook'), progress.join('\n'))
        assert.ok(progress.includes('✅ Đã thêm 2 đề xuất bạn bè vào chiến dịch "Đăng nhóm Desktop"'), progress.join('\n'))
        const rows = (await db.query(`SELECT d.action_code, d.status, i.uid FROM public.auto_campaign_details d JOIN public.auto_campaign_input_data i
          ON i.id = d.input_data_id WHERE d.campaign_id = $1 ORDER BY d.id`, [entry.campaign.id])).rows
        assert.deepEqual(rows.map(r => [r.uid, r.action_code, r.status]), [['100001', 'fb_message_stranger', 'thành công'], ['100002', 'fb_message_stranger', 'thành công']])
        assert.deepEqual((await inputs(entry.campaign.id)).map(r => r.status), ['hoàn thành', 'hoàn thành'])
        // Chiến dịch đã có data (đã chạy hết): như bộ cũ không lấy đề xuất nữa.
        await db.query(`UPDATE public.auto_campaigns SET status = 'chờ xử lý', schedule = now() - interval '1 minute' WHERE id = $1`, [entry.campaign.id])
        inserted.length = 0
        await run({ ...entry, campaign: await facade.getCampaign(entry.campaign.id) })
        assert.equal(inserted.length, 0)
        assert.ok(!progress.some(line => line.includes('đề xuất bạn bè')), progress.join('\n'))
      } finally {
        Object.assign(facade, { getCampaignAction: original.action, createCampaignInputDataBatchWithRollback: original.batch })
      }
    })

    await check('V575 mục 6 + 11: newsfeed hằng ngày cho chạy tiếp khi hết lượt mà like và comment đều hết lượt → hoàn thành như bộ cũ; không cho chạy tiếp → chờ, câu chỉ ghi ngày', async () => {
      const original = { action: facade.getCampaignAction, limit: facade.getAccountRateLimitStatus, disabled: facade.getAccountActionDisabledStatus,
        finalize: facade.finalizeCampaign }
      // Như auto_campaign_actions.limit_check_action_codes của newsfeed (bộ cũ kiểm hạn mức like / comment).
      facade.getCampaignAction = async id => id === 'facebook_newsfeed_interaction'
        ? { id, limitCheckActionCodes: ['fb_like_post', 'fb_comment'] } : original.action(id)
      facade.getAccountActionDisabledStatus = async () => ({ ok: true })
      facade.getAccountRateLimitStatus = async (accountId, actionCode, actionName) => ({ ok: false, actionCode, actionName,
        errorCode: 'error_limit_in_day', reason: 'Đạt giới hạn trong ngày', isDailyLimit: true, retryAfterMs: 3_600_000, currentCount: 2, limit: 2 })
      facade.finalizeCampaign = async (id, note) => {
        await db.query(`UPDATE public.auto_campaigns SET status = 'hoàn thành', note = $2 WHERE id = $1`, [id, note])
        return { completed: true, reason: 'completed' }
      }
      try {
        const extra = continueOnLimit => ({ enablePostLike: true, newsfeedLikeKind: 'random', newsfeedLikeLimit: 2, enableComment: true,
          newsfeedCommentKind: 'random', newsfeedCommentLimit: 2, newsfeedTimeMinutes: 1, commentContent: 'Hay quá',
          actionLimits: { continueWhenActionLimitReached: continueOnLimit } })
        const limited = async entry => {
          for (const code of ['fb_like_post', 'fb_comment']) {
            await db.query(`INSERT INTO public.auto_account_action_status (account_id, action_code, count_action_in_day) VALUES ($1, $2, 9999)
              ON CONFLICT (account_id, action_code) DO UPDATE SET count_action_in_day = 9999,
                count_date = (timezone('Asia/Ho_Chi_Minh'::text, now()))::date`, [entry.account.id, code])
          }
        }
        const done = await makeCampaign({ targets: 0, actionId: 'facebook_newsfeed_interaction', extra: extra(true) })
        await limited(done)
        const first = await run(done)
        assert.equal(first.result.reason, 'wait', JSON.stringify(first.result))
        assert.equal(await scheduler.completeEngineNewsfeedDailyWhenLimited(done.account, done.campaign, first.result), true)
        const completed = await facade.getCampaign(done.campaign.id)
        assert.equal(completed.status, 'hoàn thành')
        assert.match(String(completed.note), /^.+: Đạt giới hạn trong ngày; .+: Đạt giới hạn trong ngày$/)
        assert.ok(progress.includes(`✅ Hoàn thành chiến dịch "Đăng nhóm Desktop" (${completed.note})`), progress.join('\n'))

        const waiting = await makeCampaign({ targets: 0, actionId: 'facebook_newsfeed_interaction', extra: extra(false) })
        await limited(waiting)
        const second = await run(waiting)
        assert.equal(second.result.reason, 'wait', JSON.stringify(second.result))
        assert.equal(await scheduler.completeEngineNewsfeedDailyWhenLimited(waiting.account, waiting.campaign, second.result), false)
        const still = await facade.getCampaign(waiting.campaign.id)
        assert.deepEqual([still.status, still.note], ['chờ xử lý', `⏳ Đạt giới hạn trong ngày, chạy tiếp vào ngày ${tomorrowVn} (LIM01)`])
      } finally {
        Object.assign(facade, { getCampaignAction: original.action, getAccountRateLimitStatus: original.limit,
          getAccountActionDisabledStatus: original.disabled, finalizeCampaign: original.finalize })
      }
    })

    // V597 (anh chốt 20/11/2026, câu 585): đăng nhóm hết giờ chờ form đóng, block 2871 trả câu riêng khi thấy chữ đỏ của Facebook trong hộp Tạo
    // bài viết; dấu hiệu "message" đổi dòng lịch sử không mã ra FB48 / FB49 / FB50, chính sách của mã quyết data đi đâu. Mã + chính sách đúng
    // câu trong migration, dấu hiệu nạp như Desktop đọc facebook.error_signs.
    await db.query(`BEGIN;\n${V597.CODES_POLICIES_SQL}\nCOMMIT;`)
    const normalizeSigns = signs => signs.map(sign => ({ ...sign,
      texts: sign.texts.map(text => text.normalize('NFC').replace(/\s+/g, ' ').trim().toLowerCase()) }))
    const v597Signs = [...v575Signs, ...normalizeSigns(V597.NEW_SIGNS)]
    const v597Run = async ({ verifyMessage = null, targets = 1, signs = v597Signs } = {}) => {
      const workflows = globalThis.__fbTest.workflows
      const original = workflows.get(WORKFLOW_ID)
      workflows.set(WORKFLOW_ID, v597Workflow())
      globalThis.__fbTest.runtimeSettings = { errorSigns: signs }
      try {
        const entry = await makeCampaign({ targets, extra: { enableComment: false } })
        const { page: fake } = await run(entry, { formClosed: false, verifyMessage })
        const campaign = await one(`SELECT status, note FROM public.auto_campaigns WHERE id = $1`, [entry.campaign.id])
        const streak = await one(`SELECT coalesce(max(count_consecutive_bad_targets), 0)::int AS n FROM public.auto_campaign_error_state
          WHERE campaign_id = $1`, [entry.campaign.id])
        const quota = await one(`SELECT coalesce(max(count_action_in_day), 0)::int AS n FROM public.auto_account_action_status
          WHERE account_id = $1 AND action_code = 'fb_post_group'`, [entry.account.id])
        return { rows: (await details(entry.campaign.id)).map(r => [r.action_code, r.status, r.log]),
          out: (await outcomes(entry.campaign.id)).map(o => [o.action_code, o.phase, o.error_code, o.delivery_state]),
          inputs: (await inputs(entry.campaign.id)).map(r => r.status), marks: (await marks(entry.campaign.id)).map(m => m.state),
          campaign, streak: streak.n, quota: quota.n, clicks: fake.clicks.filter(c => c === ELEMENTS.fb_post_button).length }
      } finally {
        workflows.set(WORKFLOW_ID, original)
        globalThis.__fbTest.runtimeSettings = null
      }
    }
    let fb42 = null
    const rowOf = (text, pub) => [['fb_post_group', 'thất bại', `Đăng bài thất bại vào Nhóm 1: ${text} (${pub})`]]

    await check('V597: không thấy chữ đỏ nào → vẫn FB42 như hôm nay (thất bại, tính lượt, cộng chuỗi, data đóng)', async () => {
      fb42 = await v597Run()
      assert.deepEqual(fb42.out, [['fb_post_group', 'after_send', 'err_engine_fb_action_failed', 'not_delivered']])
      assert.deepEqual(fb42.rows, rowOf('Form đăng bài chưa đóng sau 60 giây', 'FB42'))
      assert.deepEqual(fb42.inputs, ['hoàn thành'])
      assert.equal(fb42.quota, 1); assert.equal(fb42.streak, 1); assert.equal(fb42.clicks, 1)
      assert.notEqual(fb42.campaign.status, 'tạm dừng')
    })

    await check('V597: FB48 "gặp sự cố" → mã mới, xử lý y FB42 (data đóng, tính lượt, cộng chuỗi); trước V597 cùng câu vẫn ra FB42', async () => {
      if (!fb42) fb42 = await v597Run()
      const r = await v597Run({ verifyMessage: V597.FB48.title })
      assert.deepEqual(r.out, [['fb_post_group', 'after_send', V597.FB48.code, 'not_delivered']])
      assert.deepEqual(r.rows, rowOf(V597.FB48.title, 'FB48'))
      assert.deepEqual([r.inputs, r.quota, r.streak, r.marks, r.campaign.status], [fb42.inputs, fb42.quota, fb42.streak, fb42.marks, fb42.campaign.status])
      const before = await v597Run({ verifyMessage: V597.FB48.title, signs: v575Signs })
      assert.deepEqual(before.out, [['fb_post_group', 'after_send', 'err_engine_fb_action_failed', 'not_delivered']])
      assert.deepEqual(before.rows, rowOf(V597.FB48.title, 'FB42'))
    })

    await check('V597: FB49 "không tải được file" → ghi thất bại, data về hàng đợi (không bị chặn vì đã bấm Đăng), không tính lượt, cộng chuỗi', async () => {
      const r = await v597Run({ verifyMessage: V597.FB49.title })
      assert.deepEqual(r.out, [['fb_post_group', 'after_send', V597.FB49.code, 'not_delivered']])
      assert.deepEqual(r.rows, rowOf(V597.FB49.title, 'FB49'))
      assert.deepEqual(r.inputs, ['chờ xử lý'], 'data về hàng đợi')
      assert.deepEqual(r.marks, ['not_delivered'])
      assert.equal(r.quota, 0, 'không tính lượt (trả lượt đã giữ chỗ)')
      assert.equal(r.streak, 1, 'cộng chuỗi data lỗi')
      assert.notEqual(r.campaign.status, 'tạm dừng')
    })

    await check('V597: FB49 lỗi 4 data liền → chuỗi chạm ngưỡng chung (4, như FB42) thì tạm dừng chiến dịch, data không mất, không lặp mãi', async () => {
      const r = await v597Run({ verifyMessage: V597.FB49.title, targets: 5 })
      // Data vừa về hàng đợi không được nhận lại trong cùng lượt (V501): lượt chạy tiếp data sau, mỗi data một lần, dừng ở data thứ 4.
      assert.deepEqual(r.out, Array.from({ length: 4 }, () => ['fb_post_group', 'after_send', V597.FB49.code, 'not_delivered']))
      assert.deepEqual(r.rows.map(row => row[2]), [1, 2, 3, 4].map(i => `Đăng bài thất bại vào Nhóm ${i}: ${V597.FB49.title} (FB49)`))
      assert.deepEqual(r.inputs, ['chờ xử lý', 'chờ xử lý', 'chờ xử lý', 'chờ xử lý', 'chờ xử lý'], 'data không mất')
      assert.equal(r.streak, 4)
      assert.equal(r.quota, 0)
      assert.equal(r.campaign.status, 'tạm dừng')
      assert.match(String(r.campaign.note), /^Dừng sau 4 data lỗi\/thất bại liên tiếp \(ngưỡng 4\): /u)
      assert.ok(String(r.campaign.note).includes(V597.FB49.title), r.campaign.note)
    })

    await check('V597: FB50 "giới hạn quyền truy cập" → tạm dừng chiến dịch ngay, data về hàng đợi, không tính lượt, không cộng chuỗi', async () => {
      const r = await v597Run({ verifyMessage: V597.FB50.title, targets: 2 })
      assert.deepEqual(r.out, [['fb_post_group', 'after_send', V597.FB50.code, 'not_delivered']], 'dừng sau data đầu')
      assert.deepEqual(r.rows, rowOf(V597.FB50.title, 'FB50'))
      assert.deepEqual(r.inputs, ['chờ xử lý', 'chờ xử lý'])
      assert.equal(r.campaign.status, 'tạm dừng')
      assert.ok(String(r.campaign.note).includes(`${V597.FB50.title} (FB50).`), r.campaign.note)
      assert.ok(!/Tiếp tục/.test(String(r.campaign.note)), `không có bước tiếp theo: ${r.campaign.note}`)
      assert.equal(r.quota, 0); assert.equal(r.streak, 0); assert.equal(r.clicks, 1)
    })

    // V683 (anh chốt 29/11/2026, câu 11742): đăng nhóm bị Facebook từ chối (chữ đỏ FB48) mà trang nhóm có băng "Quản trị viên đã giới hạn để
    // bạn…" thì block 2871 trả câu FB54; dấu hiệu "message" đổi dòng lịch sử không mã ra FB54, chính sách như FB48 nhưng không tính lượt, không
    // cộng chuỗi. Mã + chính sách đúng câu trong migration, dấu hiệu nạp như Desktop đọc facebook.error_signs.
    await db.query(`BEGIN;\n${V683.CODES_POLICIES_SQL}\nCOMMIT;`)
    const v683Signs = [...v597Signs, ...normalizeSigns([V683.NEW_SIGN])]

    await check('V683: FB54 "quản trị viên hạn chế" → ghi thất bại, data đóng, không tính lượt, không cộng chuỗi, chiến dịch chạy tiếp', async () => {
      const r = await v597Run({ verifyMessage: V683.FB54.title, signs: v683Signs, targets: 2 })
      assert.deepEqual(r.out, Array.from({ length: 2 }, () => ['fb_post_group', 'after_send', V683.FB54.code, 'not_delivered']))
      assert.deepEqual(r.rows.map(row => [row[1], row[2]]), [1, 2].map(i => ['thất bại', `Đăng bài thất bại vào Nhóm ${i}: ${V683.FB54.title} (FB54)`]))
      assert.deepEqual(r.inputs, ['hoàn thành', 'hoàn thành'], 'data đóng, không thử lại nhóm đó')
      assert.deepEqual(r.marks, ['not_delivered', 'not_delivered'])
      assert.equal(r.quota, 0, 'không tính lượt (trả lượt đã giữ chỗ)')
      assert.equal(r.streak, 0, 'không cộng chuỗi data lỗi')
      assert.equal(r.clicks, 2)
      assert.notEqual(r.campaign.status, 'tạm dừng')
    })

    await check('V683: 5 data liền FB54 (quá ngưỡng chuỗi chung 4) → chạy hết cả 5, không tạm dừng chiến dịch, không tính lượt', async () => {
      const r = await v597Run({ verifyMessage: V683.FB54.title, signs: v683Signs, targets: 5 })
      assert.deepEqual(r.out, Array.from({ length: 5 }, () => ['fb_post_group', 'after_send', V683.FB54.code, 'not_delivered']))
      assert.deepEqual(r.inputs, Array.from({ length: 5 }, () => 'hoàn thành'))
      assert.equal(r.quota, 0); assert.equal(r.streak, 0)
      assert.notEqual(r.campaign.status, 'tạm dừng', r.campaign.note)
    })

    await check('V683: dòng dấu hiệu mới không đổi FB48 (không có băng → vẫn tính lượt, cộng chuỗi, data đóng như V597)', async () => {
      const r = await v597Run({ verifyMessage: V597.FB48.title, signs: v683Signs })
      assert.deepEqual(r.out, [['fb_post_group', 'after_send', V597.FB48.code, 'not_delivered']])
      assert.deepEqual(r.rows, rowOf(V597.FB48.title, 'FB48'))
      assert.deepEqual(r.inputs, ['hoàn thành'])
      assert.equal(r.quota, 1); assert.equal(r.streak, 1)
    })

    // V703 (anh chốt 01/12/2026, câu 11890): block 2871 chờ tiếp khi Facebook còn "Đang đăng" (tối đa 5 phút); hết giờ vẫn "Đang đăng" hoặc Facebook
    // ghi "Network request timed out" thì trả câu FB30, Facebook ghi "Bạn tạm thời bị chặn thực hiện thao tác này" thì trả câu FB05. Dấu hiệu
    // "message" đổi dòng lịch sử không mã ra mã có sẵn; chính sách riêng ở đăng nhóm: FB30 như FB42, FB05 như FB50.
    await db.query(`BEGIN;\n${V703.POLICIES_SQL}\nCOMMIT;`)
    const v703Signs = [...v683Signs, ...normalizeSigns(V703.NEW_SIGNS)]

    await check('V703: FB30 "chưa xác nhận được bài" → xử lý y FB42 (thất bại, tính lượt, data đóng, cộng chuỗi, chạy tiếp), dòng tiến trình ⚠️ vì chưa rõ bài lên chưa', async () => {
      if (!fb42) fb42 = await v597Run()
      const r = await v597Run({ verifyMessage: V703.FB30.title, signs: v703Signs })
      assert.deepEqual(r.out, [['fb_post_group', 'after_send', V703.FB30.code, 'unknown']])
      assert.deepEqual(r.rows, rowOf(V703.FB30.title, 'FB30'))
      assert.deepEqual([r.inputs, r.quota, r.streak, r.campaign.status, r.clicks], [fb42.inputs, fb42.quota, fb42.streak, fb42.campaign.status, fb42.clicks])
      assert.deepEqual(r.marks, ['unknown'], 'dấu gửi ghi chưa rõ đã giao')
      assert.ok(progress.some(p => p.startsWith('⚠️') && p.includes(`${V703.FB30.title} (FB30)`)), progress.join('\n'))
      assert.ok(!progress.some(p => p.includes('FB42')), progress.join('\n'))
    })

    await check('V703: FB30 4 data liền → chạm ngưỡng chuỗi chung thì tạm dừng như FB42, data không chạy lại (tránh đăng trùng)', async () => {
      const r = await v597Run({ verifyMessage: V703.FB30.title, signs: v703Signs, targets: 5 })
      assert.deepEqual(r.out, Array.from({ length: 4 }, () => ['fb_post_group', 'after_send', V703.FB30.code, 'unknown']))
      assert.deepEqual(r.inputs, ['hoàn thành', 'hoàn thành', 'hoàn thành', 'hoàn thành', 'chờ xử lý'])
      assert.equal(r.quota, 4); assert.equal(r.streak, 4)
      assert.equal(r.campaign.status, 'tạm dừng')
      assert.match(String(r.campaign.note), /^Dừng sau 4 data lỗi\/thất bại liên tiếp \(ngưỡng 4\): /u)
      assert.ok(String(r.campaign.note).includes(`${V703.FB30.title} (FB30)`), r.campaign.note)
      console.log(`     ghi chú dừng: ${r.campaign.note}`)
    })

    await check('V703: FB05 "tạm chặn" → tạm dừng chiến dịch ngay, data về hàng đợi, không tính lượt, không cộng chuỗi (như FB50)', async () => {
      const r = await v597Run({ verifyMessage: V703.FB05.title, signs: v703Signs, targets: 2 })
      assert.deepEqual(r.out, [['fb_post_group', 'after_send', V703.FB05.code, 'not_delivered']], 'dừng sau data đầu')
      assert.deepEqual(r.rows, rowOf(V703.FB05.title, 'FB05'))
      assert.deepEqual(r.inputs, ['chờ xử lý', 'chờ xử lý'])
      assert.deepEqual(r.marks, ['not_delivered'])
      assert.equal(r.campaign.status, 'tạm dừng')
      assert.ok(String(r.campaign.note).includes(V703.FB05_NOTE), r.campaign.note)
      assert.equal(r.quota, 0); assert.equal(r.streak, 0); assert.equal(r.clicks, 1)
    })

    await check('V703: máy còn giữ dấu hiệu cũ lúc apply (unit mở trước) → hai câu mới ra FB42 như hôm nay, không dừng oan', async () => {
      for (const c of V703.CODES) {
        const r = await v597Run({ verifyMessage: c.title, signs: v683Signs })
        assert.deepEqual(r.out, [['fb_post_group', 'after_send', V703.FB42.code, 'not_delivered']])
        assert.deepEqual(r.rows, rowOf(c.title, 'FB42'))
        assert.deepEqual([r.inputs, r.quota, r.streak], [['hoàn thành'], 1, 1])
      }
    })

    await check('V703: dấu hiệu mới không đổi FB48 / FB50 / FB54 và câu "Form đăng bài chưa đóng" (vẫn FB42)', async () => {
      for (const [message, code] of [[V597.FB48.title, V597.FB48.code], [V597.FB50.title, V597.FB50.code], [V683.FB54.title, V683.FB54.code],
        ['Form đăng bài chưa đóng sau 76 giây', V703.FB42.code]]) {
        const r = await v597Run({ verifyMessage: message, signs: v703Signs })
        assert.deepEqual(r.out, [['fb_post_group', 'after_send', code, 'not_delivered']], message)
      }
    })

    // Đúng code block 2871 bản V703 chạy qua bộ lập lịch thật, chỉ rút ngắn hạn chờ (60 giây → 0,6; 5 phút → 3 giây). Trang giả đổi trạng thái theo giờ.
    const V703_REAL_CODE = [['180000 : 60000', '1800 : 600'], ['postingMaxMs = 300000', 'postingMaxMs = 3000'],
      ['Math.min(500, remainingMs) : 500', 'Math.min(50, remainingMs) : 50']]
      .reduce((code, [from, to]) => { assert.equal(code.split(from).length, 2, from); return code.replace(from, to) }, V703.NEW_CODE)
    const v703Real = async ({ code = V703_REAL_CODE, state, targets = 1, onClick }) => {
      const { blocks, workflows } = globalThis.__fbTest
      const blockBefore = blocks.get(2626)
      const workflowBefore = workflows.get(WORKFLOW_ID)
      blocks.set(2626, { ...blockBefore, code })
      workflows.set(WORKFLOW_ID, v597Workflow())
      globalThis.__fbTest.runtimeSettings = { errorSigns: v703Signs }
      let clickedAt = 0
      let endedAt = 0
      try {
        const entry = await makeCampaign({ targets, extra: { enableComment: false } })
        await run(entry, {
          onClick: sel => { if (sel === ELEMENTS.fb_post_button) { clickedAt = Date.now(); onClick?.() } },
          visible: name => { endedAt = Date.now(); return Boolean(state(Date.now() - clickedAt)[name]) }
        })
        return { entry, rows: (await details(entry.campaign.id)).map(r => [r.action_code, r.status, r.log]),
          out: (await outcomes(entry.campaign.id)).map(o => [o.action_code, o.phase, o.ok, o.error_code, o.delivery_state]),
          inputs: (await inputs(entry.campaign.id)).map(r => r.status), marks: (await marks(entry.campaign.id)).map(m => m.state),
          campaign: await one(`SELECT status, note FROM public.auto_campaigns WHERE id = $1`, [entry.campaign.id]), ms: endedAt - clickedAt }
      } finally {
        blocks.set(2626, blockBefore)
        workflows.set(WORKFLOW_ID, workflowBefore)
        globalThis.__fbTest.runtimeSettings = null
      }
    }
    const POSTING_PAGE = { GroupPostSubmitButtonAfterClick: true, GroupPostPostingNotice: true }

    await check('V703 code thật: còn "Đang đăng" quá hạn rồi hộp đóng → dòng "thành công", data xong, không lỗi (code đang chạy: FB42)', async () => {
      const state = ms => ms < 1_500 ? POSTING_PAGE : {}
      const r = await v703Real({ state })
      assert.deepEqual(r.out, [['fb_post_group', 'after_send', true, null, 'delivered']], JSON.stringify(r.out))
      assert.equal(r.rows.length, 1); assert.equal(r.rows[0][1], 'thành công', JSON.stringify(r.rows))
      assert.deepEqual([r.inputs, r.marks], [['hoàn thành'], ['delivered']])
      assert.ok(r.ms >= 1_450 && r.ms < 2_900, `${r.ms}`)
      const before = await v703Real({ state, code: V703.LIVE.block.code.replace('180000 : 60000', '1800 : 600') })
      assert.deepEqual(before.out, [['fb_post_group', 'after_send', false, V703.FB42.code, 'not_delivered']])
    })

    await check('V703 code thật: "Đang đăng" mãi → FB30 sau hạn chờ thêm; chữ "tạm chặn" → FB05 dừng chiến dịch, data về hàng đợi; "Network…" → FB30', async () => {
      const stuck = await v703Real({ state: () => POSTING_PAGE })
      assert.deepEqual(stuck.out, [['fb_post_group', 'after_send', false, V703.FB30.code, 'unknown']])
      assert.ok(stuck.ms >= 2_950, `${stuck.ms}`)
      const blocked = await v703Real({ targets: 2,
        state: ms => ms < 1_000 ? POSTING_PAGE : { GroupPostSubmitButtonAfterClick: true, GroupPostTemporarilyBlockedNotice: true } })
      assert.deepEqual(blocked.out, [['fb_post_group', 'after_send', false, V703.FB05.code, 'not_delivered']])
      assert.deepEqual([blocked.inputs, blocked.campaign.status], [['chờ xử lý', 'chờ xử lý'], 'tạm dừng'])
      const network = await v703Real({ state: () => ({ GroupPostSubmitButtonAfterClick: true, GroupPostNetworkTimeoutNotice: true }) })
      assert.deepEqual(network.out, [['fb_post_group', 'after_send', false, V703.FB30.code, 'unknown']])
    })

    await check('V703 code thật: 3 data, data 2 còn "Đang đăng" lâu rồi lên → cả 3 thành công, data sau chỉ chạy khi data trước xong', async () => {
      let n = 0
      const r = await v703Real({ targets: 3, onClick: () => { n++ }, state: ms => ms < (n === 2 ? 2_000 : 200) ? POSTING_PAGE : {} })
      assert.deepEqual(r.out.map(o => [o[2], o[4]]), Array.from({ length: 3 }, () => [true, 'delivered']), JSON.stringify(r.out))
      assert.deepEqual(r.inputs, ['hoàn thành', 'hoàn thành', 'hoàn thành'])
    })

    await check('V703 code thật: bị ngắt (thoát app) lúc đang chờ thêm → SYS02, data đóng không đăng lại, không cộng chuỗi, không dừng chiến dịch', async () => {
      const r = await v703Real({ state: () => POSTING_PAGE, targets: 2, onClick: () => setTimeout(() => scheduler.engineRunner.abortAll(), 1_200) })
      assert.deepEqual(r.out.map(o => o[3]), ['err_engine_interrupted_while_sending'], JSON.stringify(r.out))
      assert.ok(r.ms < 2_000, `thoát ngay: ${r.ms}`)
      assert.deepEqual(r.inputs, ['hoàn thành', 'chờ xử lý'])
      assert.notEqual(r.campaign.status, 'tạm dừng')
      for (const o of await streakOf(r.entry.campaign.id)) assert.notEqual(o.streak, 'increment', JSON.stringify(o))
    })

    // V736 (anh chốt 08/12/2026, câu 42392): Facebook ghi chữ đỏ giới hạn tần suất (FB02) mà hộp Tạo bài viết còn mở, nút Đăng bấm được, không còn
    // "Đang đăng" thì block 2871 báo chưa gửi: data chính về hàng đợi (vẫn tạm dừng chiến dịch, không tính lượt), nhóm chia sẻ kèm về hàng đợi thay vì
    // đóng "không rõ đã gửi" (UNK01). Đúng code block 2871 bản V736 (và bản V703 đang chạy để so) qua bộ lập lịch thật kèm bước chọn nhóm chia sẻ.
    await db.query(`BEGIN;\n${V736.POLICIES_SQL}\nCOMMIT;`)
    const shrink736 = code => [['180000 : 60000', '1800 : 600'], ['postingMaxMs = 300000', 'postingMaxMs = 3000'],
      ['Math.min(500, remainingMs) : 500', 'Math.min(50, remainingMs) : 50']]
      .reduce((text, [from, to]) => { assert.equal(text.split(from).length, 2, from); return text.replace(from, to) }, code)
    const V736_REAL_CODE = shrink736(V736.NEW_CODE)
    const V736_BEFORE_CODE = shrink736(V736.LIVE.block.code)
    const v736Workflow = () => ({
      id: WORKFLOW_ID, name: '[engine] Đăng nhóm', defaultVariables: {}, edges: [
        { id: 'w1', source: 'open', target: 'gate' }, { id: 'w2', source: 'gate', target: 'type', sourceHandle: 'true' },
        { id: 'w3', source: 'type', target: 'share' }, { id: 'w4', source: 'share', target: 'post' }, { id: 'w5', source: 'post', target: 'verify' }
      ],
      nodes: [
        { id: 'open', blockId: 27, blockName: 'fb_open_composer', config: { composerActionCode: 'fb_post_group' } },
        { id: 'gate', blockId: 0, blockName: 'if_else', systemType: 'ifElse', config: { condition: 'input.opened === true' } },
        { id: 'type', blockId: 28, blockName: 'fb_type_post_content', config: {} },
        { id: 'share', blockId: 2794, blockName: 'fb_select_group_post_share_targets', config: {} },
        { id: 'post', blockId: 30, blockName: 'fb_click_post_button', config: { composerActionCode: 'fb_post_group' } },
        { id: 'verify', blockId: 2626, blockName: 'fb_verify_group_post_form_closed', config: {} }
      ]
    })
    // Trang giả: chữ đỏ giới hạn tần suất trong hộp còn mở; disabled = nút Đăng có aria-disabled; posting = còn vòng quay "Đang đăng".
    const FB02_PAGE = { GroupPostSubmitButtonAfterClick: true, GroupPostFrequencyLimitNotice: true }
    const v736Real = async ({ code = V736_REAL_CODE, state = FB02_PAGE, targets = 3 } = {}) => {
      const { blocks, workflows } = globalThis.__fbTest
      const blockBefore = blocks.get(2626)
      const workflowBefore = workflows.get(WORKFLOW_ID)
      blocks.set(2626, { ...blockBefore, code })
      workflows.set(WORKFLOW_ID, v736Workflow())
      globalThis.__fbTest.runtimeSettings = { errorSigns: v703Signs }
      try {
        const entry = await makeCampaign({ targets, extra: { enableComment: false, enableGroupPostShareToJoinedGroups: true } })
        const { page: fake } = await run(entry, { visible: name => {
          const enabled = /^\((\w+)\)\[not\(@aria-disabled='true'\)\]$/.exec(name)
          return enabled ? Boolean(state[enabled[1]]) && !state.disabled : Boolean(state[name])
        } })
        const byInput = (await db.query(`SELECT r.input_data_id::bigint AS id, o.phase, o.error_code, o.delivery_state FROM public.auto_engine_outcomes o
          JOIN public.auto_engine_target_runs r ON r.id = o.target_run_id WHERE o.campaign_id = $1 ORDER BY r.input_data_id, o.created_at`, [entry.campaign.id])).rows
        const quota = await one(`SELECT coalesce(max(count_action_in_day), 0)::int AS n FROM public.auto_account_action_status
          WHERE account_id = $1 AND action_code = 'fb_post_group'`, [entry.account.id])
        const all = await inputs(entry.campaign.id)
        const rows = await details(entry.campaign.id)
        return { entry, all, rows, quota: quota.n, clicks: fake.clicks.filter(c => c === ELEMENTS.fb_post_button).length,
          out: byInput.map(o => [Number(o.id) === entry.ids[0] ? 'main' : 'share', o.phase, o.error_code, o.delivery_state]),
          campaign: await one(`SELECT status, note FROM public.auto_campaigns WHERE id = $1`, [entry.campaign.id]) }
      } finally {
        blocks.set(2626, blockBefore)
        workflows.set(WORKFLOW_ID, workflowBefore)
        globalThis.__fbTest.runtimeSettings = null
      }
    }
    const UNKNOWN_SHARE = ['share', 'in_flight', 'err_engine_unknown_delivery', 'unknown']
    const fb02Unknown = r => {
      assert.deepEqual(r.out, [['main', 'in_flight', V736.FB02.code, 'unknown'], UNKNOWN_SHARE, UNKNOWN_SHARE], JSON.stringify(r.out))
      assert.deepEqual(r.all.map(x => x.status), ['hoàn thành', 'hoàn thành', 'hoàn thành'])
      assert.equal(r.rows.filter(x => Number(x.input_data_id) !== r.entry.ids[0]).length, 2, 'mỗi nhóm chia sẻ một dòng "không rõ"')
      assert.equal(r.campaign.status, 'tạm dừng')
    }

    await check('V736 code đang chạy (V703): FB02 dò sớm kèm 2 nhóm chia sẻ → data chính đóng, nhóm chia sẻ đóng "không rõ" (UNK01, câu 42392)', async () => {
      const r = await v736Real({ code: V736_BEFORE_CODE })
      fb02Unknown(r)
      assert.equal(r.quota, 2, 'mỗi nhóm chia sẻ "không rõ" tính một lượt, bài chính không tính')
      assert.ok(progress.some(p => p.startsWith('⚠️ Đăng bài "Nhóm 1"') && p.includes('(FB02)')), progress.join('\n'))
      assert.equal(progress.filter(p => p.startsWith('⚠️') && p.includes('(UNK01)')).length, 2, progress.join('\n'))
    })

    await check('V736 code thật: FB02, hộp còn mở, nút Đăng bấm được → data chính + 2 nhóm chia sẻ về hàng đợi, không tính lượt, chiến dịch tạm dừng như cũ', async () => {
      const r = await v736Real()
      const quietShare = ['share', 'before_send', 'err_engine_interrupted_before_send', 'not_delivered']
      assert.deepEqual(r.out, [['main', 'before_send', V736.FB02.code, 'not_delivered'], quietShare, quietShare], JSON.stringify(r.out))
      assert.deepEqual(r.all.map(x => x.status), ['chờ xử lý', 'chờ xử lý', 'chờ xử lý'])
      assert.ok(r.all.slice(1).every(x => /SYS01/.test(String(x.note))), JSON.stringify(r.all))
      assert.deepEqual(r.rows.map(x => [Number(x.input_data_id) === r.entry.ids[0], x.action_code, x.status]), [[true, 'fb_post_group', 'lỗi']],
        'chỉ một dòng lịch sử của data chính, nhóm chia sẻ không có dòng')
      assert.equal(r.quota, 0, 'không tính lượt (trả mọi lượt đã giữ chỗ)')
      assert.equal(r.clicks, 1)
      assert.equal(r.campaign.status, 'tạm dừng')
      assert.ok(String(r.campaign.note).includes('(FB02)'), r.campaign.note)
      assert.ok(progress.some(p => p.startsWith('❌ Đăng bài "Nhóm 1"') && p.includes('(FB02)')), progress.join('\n'))
      assert.ok(!progress.some(p => /Nhóm [23]/.test(p)), 'nhóm chia sẻ về hàng đợi không in dòng nào: ' + progress.join('\n'))
    })

    await check('V736 code thật: FB02 mà nút Đăng có aria-disabled, hoặc còn "Đang đăng" → như cũ (không rõ đã gửi, không đăng lại)', async () => {
      fb02Unknown(await v736Real({ state: { ...FB02_PAGE, disabled: true } }))
      fb02Unknown(await v736Real({ state: { ...FB02_PAGE, GroupPostPostingNotice: true } }))
    })

    await check('V736 code thật: chữ đỏ chỉ thấy lúc hết giờ (nhánh element 1710) → như cũ; FB48 / FB49 / hộp đóng không đổi', async () => {
      fb02Unknown(await v736Real({ state: { GroupPostSubmitButtonAfterClick: true, GroupPostFrequencyLimitError: true } }))
      const closed = await v736Real({ state: {} })
      assert.deepEqual(closed.all.map(x => x.status), ['hoàn thành', 'hoàn thành', 'hoàn thành'])
      assert.ok(closed.out.every(o => o[3] === 'delivered'), JSON.stringify(closed.out))
      const upload = await v736Real({ state: { GroupPostSubmitButtonAfterClick: true, GroupPostUploadFailedNotice: true } })
      assert.equal(upload.out[0][2], V597.FB49.code, JSON.stringify(upload.out))
      assert.deepEqual(upload.out.slice(1).map(o => o[2]), ['err_engine_interrupted_before_send', 'err_engine_interrupted_before_send'])
    })

    // V711 (anh chốt 03/12/2026): đăng nhóm chỉ mở ô đăng bài khi trang đang mở là trang nhóm; không phải thì block 2844 trả FB57 (như FB49:
    // data về hàng đợi, không tính lượt, cộng chuỗi). Đúng code block 2844 bản V711 chạy qua bộ lập lịch thật, chỉ rút ngắn các khoảng chờ.
    await db.query(`BEGIN;\n${V711.CODES_POLICIES_SQL}\nCOMMIT;`)
    const V711_REAL_CODE = V711.NEW_CODE.split('helpers.sleep(500, signal)').join('helpers.sleep(20, signal)').split('helpers.sleep(5000, signal)').join('helpers.sleep(20, signal)')
    const v711Run = async ({ url, targets = 1, code = V711_REAL_CODE }) => {
      const { blocks, workflows } = globalThis.__fbTest
      const blockBefore = blocks.get(27)
      const workflowBefore = workflows.get(WORKFLOW_ID)
      blocks.set(27, { ...blockBefore, code })
      workflows.set(WORKFLOW_ID, v597Workflow())
      try {
        const entry = await makeCampaign({ targets, extra: { enableComment: false } })
        const { page: fake } = await run(entry, { url })
        const streak = await one(`SELECT coalesce(max(count_consecutive_bad_targets), 0)::int AS n FROM public.auto_campaign_error_state
          WHERE campaign_id = $1`, [entry.campaign.id])
        const quota = await one(`SELECT coalesce(max(count_action_in_day), 0)::int AS n FROM public.auto_account_action_status
          WHERE account_id = $1 AND action_code = 'fb_post_group'`, [entry.account.id])
        return { entry, rows: (await details(entry.campaign.id)).map(r => [r.action_code, r.status, r.log]),
          out: (await outcomes(entry.campaign.id)).map(o => [o.action_code, o.phase, o.ok, o.error_code, o.delivery_state]),
          inputs: (await inputs(entry.campaign.id)).map(r => r.status), streak: streak.n, quota: quota.n,
          campaign: await one(`SELECT status, note FROM public.auto_campaigns WHERE id = $1`, [entry.campaign.id]),
          composerClicks: fake.clicks.filter(c => c === ELEMENTS.fb_composer_button).length, postClicks: fake.clicks.filter(c => c === ELEMENTS.fb_post_button).length }
      } finally {
        blocks.set(27, blockBefore)
        workflows.set(WORKFLOW_ID, workflowBefore)
      }
    }
    const HACKED_PAGE = 'https://www.facebook.com/hacked-protection/details/?ids=1643387069950352%2C29348240568173475&iss=1'

    await check('V711 code thật: trang nhóm → đăng như trước (bấm ô đăng bài, bấm Đăng, thành công)', async () => {
      const r = await v711Run({ url: 'https://www.facebook.com/groups/123456789012345/' })
      assert.deepEqual(r.out, [['fb_post_group', 'after_send', true, null, 'delivered']], JSON.stringify(r.out))
      assert.deepEqual([r.inputs, r.composerClicks, r.postClicks], [['hoàn thành'], 1, 1])
    })

    await check('V711 code thật: trang cảnh báo bảo mật → FB57, không bấm gì, ghi thất bại, data về hàng đợi, không tính lượt, cộng chuỗi, chạy tiếp', async () => {
      const before = await v711Run({ url: HACKED_PAGE, code: V711.LIVE.block.code.split('helpers.sleep(500, signal)').join('helpers.sleep(20, signal)').split('helpers.sleep(5000, signal)').join('helpers.sleep(20, signal)') })
      assert.deepEqual([before.composerClicks, before.postClicks], [1, 1], 'bản đang chạy bấm ô đăng bài của trang đang hiện rồi đăng')
      const r = await v711Run({ url: HACKED_PAGE })
      assert.deepEqual(r.out, [['fb_post_group', 'before_send', false, V711.FB57.code, 'not_delivered']], JSON.stringify(r.out))
      assert.deepEqual(r.rows, [['fb_post_group', 'thất bại', `${V711.FB57.title} (FB57)`]], JSON.stringify(r.rows))
      assert.deepEqual([r.inputs, r.composerClicks, r.postClicks, r.quota, r.streak], [['chờ xử lý'], 0, 0, 0, 1])
      assert.notEqual(r.campaign.status, 'tạm dừng')
    })

    await check('V711 code thật: FB57 4 data liền → chuỗi chạm ngưỡng chung thì tạm dừng chiến dịch (như FB49), data không mất', async () => {
      const r = await v711Run({ url: HACKED_PAGE, targets: 5 })
      assert.deepEqual(r.out.map(o => o[3]), Array.from({ length: 4 }, () => V711.FB57.code), JSON.stringify(r.out))
      assert.deepEqual(r.inputs, Array.from({ length: 5 }, () => 'chờ xử lý'))
      assert.equal(r.campaign.status, 'tạm dừng')
      assert.ok(String(r.campaign.note).includes(V711.FB57.title) && String(r.campaign.note).includes(V711.FB57.help), r.campaign.note)
      assert.equal(r.composerClicks + r.postClicks, 0)
    })

    await check('V711 code thật: trang xác minh / đăng nhập → vẫn FB04 / FB43 theo trang (không ra FB57), data về hàng đợi', async () => {
      const cp = await v711Run({ url: CHECKPOINT_PAGE })
      assert.deepEqual(cp.out.map(o => [o[1], o[3]]), [['before_send', 'err_fb_checkpoint']], JSON.stringify(cp.out))
      assert.deepEqual([cp.inputs, cp.composerClicks], [['chờ xử lý'], 0])
      const lg = await v711Run({ url: LOGIN_PAGE })
      assert.deepEqual(lg.out.map(o => [o[1], o[3]]), [['before_send', 'err_engine_fb_logged_out']], JSON.stringify(lg.out))
      assert.deepEqual([lg.inputs, lg.composerClicks], [['chờ xử lý'], 0])
    })

    // V734 (câu 20205, 08/12/2026): bước kết bạn mở trang cá nhân mà Facebook chuyển sang trang xác minh / đăng nhập. Đúng code block 2856
    // production (bản trước V734) và bản V734 chạy qua bộ lập lịch Desktop thật: production ra FB22 sau khi gửi, data đóng, tài khoản vẫn đã
    // đăng nhập (tái hiện 29/11); V734 ra FB04 / FB43 trước khi gửi, data về hàng đợi, tài khoản đổi trạng thái, dừng ngay.
    {
      const OLD_2856 = V734.OLD_CODE
      const NEW_2856 = V734.NEW_CODE
      const PROFILE = 'https://www.facebook.com/profile.php?id=100001'
      const friendRun = async (code, scenario, targets = 1, { withMessage = false } = {}) => {
        const t = globalThis.__fbTest
        const originalWf = t.workflows.get(UID_WORKFLOW_ID)
        t.blocks.set(9781, { id: 9781, name: 'fb_add_friend', configSchema: [], defaultConfig: {}, isBuiltin: false, code })
        const friendNode = { id: 'add_friend', blockId: 9781, blockName: 'fb_add_friend', config: {} }
        // Như workflow 324 production: nhắn tin trước (bước gửi đã giao), kết bạn sau.
        t.workflows.set(UID_WORKFLOW_ID, withMessage
          ? { ...uidWorkflow(), nodes: [...uidWorkflow().nodes, friendNode], edges: [{ id: 'mf', source: 'send', target: 'add_friend' }] }
          : { id: UID_WORKFLOW_ID, name: '[engine] Nhắn tin UID', defaultVariables: {}, edges: [], nodes: [friendNode] })
        try {
          const entry = await makeCampaign({ actionId: 'facebook_message_uid', targets })
          for (let i = 0; i < 20 && !scheduler.engineRunner.support(entry.account, entry.campaign).ok; i++) await new Promise(r => setTimeout(r, 100))
          const { page: fake } = await run(entry, scenario)
          return { entry, fake, out: (await outcomes(entry.campaign.id)).map(o => [o.action_code, o.phase, o.error_code, o.delivery_state]),
            rows: (await details(entry.campaign.id)).map(r => [r.action_code, r.status, r.log]), inputs: (await inputs(entry.campaign.id)).map(r => r.status),
            login: await loginStatus(entry.account.id), progress: [...progress] }
        } finally { t.workflows.set(UID_WORKFLOW_ID, originalWf) }
      }
      await check('V734 câu 20205 · production: trang xác minh → FB22 sau khi gửi, data đóng, tài khoản vẫn đã đăng nhập (tái hiện lỗi)', async () => {
        const r = await friendRun(OLD_2856, { url: CHECKPOINT_PAGE }, 2)
        assert.deepEqual(r.out, [['fb_add_friend', 'after_send', 'err_fb_add_friend_unavailable', 'not_delivered'], ['fb_add_friend', 'after_send', 'err_fb_add_friend_unavailable', 'not_delivered']], JSON.stringify(r.out))
        assert.deepEqual(r.inputs, ['hoàn thành', 'hoàn thành'])
        assert.equal(r.login, 'đã đăng nhập')
      })
      await check('V734 câu 20205 · bản V734: trang xác minh → FB04 trước khi gửi, data về hàng đợi, tài khoản checkpoint, dừng ngay (data 2 không chạy)', async () => {
        const r = await friendRun(NEW_2856, { url: CHECKPOINT_PAGE }, 2)
        assert.deepEqual(r.out, [['fb_add_friend', 'before_send', 'err_fb_checkpoint', 'not_delivered']], JSON.stringify(r.out))
        assert.deepEqual(r.rows, [], 'FB04 không ghi dòng lịch sử')
        assert.deepEqual(r.inputs, ['chờ xử lý', 'chờ xử lý'])
        assert.equal(r.login, 'checkpoint')
        assert.equal(r.fake.clicks.length, 0)
      })
      await check('V734 câu 20205 · bản V734: trang đăng nhập → FB43 trước khi gửi, data về hàng đợi, tài khoản chưa đăng nhập', async () => {
        const r = await friendRun(NEW_2856, { url: LOGIN_PAGE })
        assert.deepEqual(r.out, [['fb_add_friend', 'before_send', 'err_engine_fb_logged_out', 'not_delivered']], JSON.stringify(r.out))
        assert.deepEqual(r.inputs, ['chờ xử lý'])
        assert.equal(r.login, 'chưa đăng nhập')
      })
      await check('V734 câu 20205 · bản V734: trang cá nhân thật không có nút → FB22 như cũ (sau khi gửi, data đóng, không đổi trạng thái đăng nhập)', async () => {
        const fixed = await friendRun(NEW_2856, { url: PROFILE }, 2)
        const before = await friendRun(OLD_2856, { url: PROFILE }, 2)
        assert.deepEqual(fixed.out, before.out, JSON.stringify([fixed.out, before.out]))
        assert.deepEqual(fixed.rows, before.rows); assert.deepEqual(fixed.inputs, before.inputs); assert.equal(fixed.login, 'đã đăng nhập')
        assert.deepEqual(fixed.out.map(o => o[2]), ['err_fb_add_friend_unavailable', 'err_fb_add_friend_unavailable'])
      })
      await check('V734 câu 20205 · bản V734: trang cá nhân thật có nút → gửi lời mời như cũ (một cú bấm mỗi data, thành công)', async () => {
        const exists = name => name === 'fb_add_friend_button'
        const fixed = await friendRun(NEW_2856, { url: PROFILE, exists }, 2)
        const before = await friendRun(OLD_2856, { url: PROFILE, exists }, 2)
        assert.deepEqual(fixed.out, before.out); assert.deepEqual(fixed.rows, before.rows); assert.deepEqual(fixed.inputs, ['hoàn thành', 'hoàn thành'])
        assert.deepEqual(fixed.rows.map(r => r[1]), ['thành công', 'thành công'], JSON.stringify(fixed.rows))
        assert.equal(fixed.fake.clicks.length, 2)
      })
      await check('V734 câu 20205 · bản V734: đã nhắn tin thành công rồi kết bạn gặp trang xác minh → FB04, data đóng (không trả về hàng đợi, không nhắn trùng), tài khoản checkpoint, dừng ngay', async () => {
        const r = await friendRun(NEW_2856, { url: CHECKPOINT_PAGE }, 2, { withMessage: true })
        assert.deepEqual(r.out, [['fb_message_stranger', 'after_send', null, 'delivered'], ['fb_add_friend', 'before_send', 'err_fb_checkpoint', 'not_delivered']], JSON.stringify(r.out))
        assert.deepEqual(r.inputs, ['hoàn thành', 'chờ xử lý'], 'data đã nhắn tin không về hàng đợi; data 2 chưa chạy')
        assert.equal(r.login, 'checkpoint')
        assert.deepEqual(r.rows.map(row => [row[0], row[1]]), [['fb_message_stranger', 'thành công']], JSON.stringify(r.rows))
      })
      await check('V734 câu 20205 · bản V734: trang chuyển sang trang xác minh trong lúc dò nút → FB04 (lần đọc địa chỉ thứ hai)', async () => {
        const r = await friendRun(NEW_2856, { url: PROFILE, exists: () => { page.url = CHECKPOINT_PAGE; return false } })
        assert.deepEqual(r.out, [['fb_add_friend', 'before_send', 'err_fb_checkpoint', 'not_delivered']], JSON.stringify(r.out))
        assert.deepEqual(r.inputs, ['chờ xử lý']); assert.equal(r.login, 'checkpoint'); assert.equal(r.fake.hrefReads, 2)
      })
    }
    // V762: đăng nhóm, bấm được ô đăng bài mà ô viết bài không hiện (stage composer_dialog) → FB59 như FB57 / FB49; nhóm không có ô đăng bài vẫn FB40.
    // Đúng code block 2844 bản V762 (và bản V711 đang chạy để so) qua bộ lập lịch thật, dòng dấu hiệu production sau / trước V762.
    // Hai hàm: vá đúng các đoạn của V762 trên thân của DB thử (thân production chạy nguyên văn ở v762-smoke.cjs), trả lại sau nhóm ca này.
    const defs762 = new Map()
    for (const f of [V762.REPORT, V762.WAIT]) {
      const def = (await one('SELECT pg_get_functiondef($1::regprocedure) AS d', [f.sig])).d
      defs762.set(f.sig, def)
      await db.query(f.pairs.reduce((text, [label, from, to]) => {
        if (text.split(from).length !== 2) throw new Error(`V762: không thấy đúng một đoạn "${label}" trên DB thử`)
        return text.replace(from, () => to)
      }, def))
    }
    await db.query(`BEGIN;\n${V762.CODES_POLICIES_SQL}\nCOMMIT;`)
    const shrink762 = code => code.split('helpers.sleep(500, signal)').join('helpers.sleep(20, signal)').split('helpers.sleep(5000, signal)').join('helpers.sleep(20, signal)')
    const V762_CODE = shrink762(V762.NEW_CODE)
    const V762_BEFORE_CODE = shrink762(V762.LIVE.block.code)
    const v762Signs = normalizeSigns(JSON.parse(V762.SIGNS_AFTER_JSON))
    const v762SignsBefore = normalizeSigns(JSON.parse(V762.LIVE.signs.value))
    const DIALOG = '//missing-fb_composer_dialog'
    // broken: nhóm thứ mấy (đếm theo lần bấm ô đăng bài, từ 1) mà bấm xong ô viết bài không hiện; 'all' = mọi nhóm.
    // resume: chạy thêm một lượt cho chiến dịch đã có (entry của lượt trước) thay vì tạo mới.
    const v762Run = async ({ broken = 'all', targets = 1, code = V762_CODE, signs = v762Signs, share = false, scenario = {}, again = null, resume = null } = {}) => {
      const { blocks, workflows } = globalThis.__fbTest
      const blockBefore = blocks.get(27)
      const workflowBefore = workflows.get(WORKFLOW_ID)
      blocks.set(27, { ...blockBefore, code })
      workflows.set(WORKFLOW_ID, share ? v736Workflow() : v597Workflow())
      globalThis.__fbTest.runtimeSettings = { errorSigns: signs }
      const pageOf = list => {
        let opened = 0
        return { url: 'https://www.facebook.com/groups/g1/', ...scenario,
          onClick: sel => { if (sel === ELEMENTS.fb_composer_button) opened++ },
          get missing() { return [...(scenario.missing ?? []), ...(list === 'all' || list.includes(opened) ? [DIALOG] : [])] } }
      }
      try {
        const entry = resume ?? await makeCampaign({ targets, extra: { enableComment: false, ...(share ? { enableGroupPostShareToJoinedGroups: true } : {}) } })
        if (resume) entry.campaign = await facade.getCampaign(entry.campaign.id)
        const { page: fake } = await run(entry, pageOf(broken))
        const collect = async () => ({ entry, lock: await one(`SELECT is_disable, disabled_error_code, round(extract(epoch FROM date_enable - disabled_at) / 60)::int AS minutes
            FROM public.auto_account_action_status WHERE account_id = $1 AND action_code = 'fb_post_group' AND is_disable AND date_enable > now()`, [entry.account.id]) ?? null, rows: (await details(entry.campaign.id)).map(r => [r.action_code, r.status, r.log]),
          out: (await outcomes(entry.campaign.id)).map(o => [o.phase, o.ok, o.error_code, o.delivery_state]),
          shots: (await outcomes(entry.campaign.id)).map(o => Boolean(o.signal?.screenshotId)),
          inputs: (await inputs(entry.campaign.id)).map(r => r.status),
          streak: (await one(`SELECT coalesce(max(count_consecutive_bad_targets), 0)::int AS n FROM public.auto_campaign_error_state WHERE campaign_id = $1`, [entry.campaign.id])).n,
          quota: (await one(`SELECT coalesce(max(count_action_in_day), 0)::int AS n FROM public.auto_account_action_status WHERE account_id = $1 AND action_code = 'fb_post_group'`, [entry.account.id])).n,
          campaign: await one(`SELECT status, note FROM public.auto_campaigns WHERE id = $1`, [entry.campaign.id]), progress: [...progress],
          composerClicks: fake.clicks.filter(c => c === ELEMENTS.fb_composer_button).length, postClicks: fake.clicks.filter(c => c === ELEMENTS.fb_post_button).length })
        const first = await collect()
        if (again === null) return first
        entry.campaign = await facade.getCampaign(entry.campaign.id)
        await run(entry, pageOf(again))
        return { first, second: await collect() }
      } finally {
        blocks.set(27, blockBefore)
        workflows.set(WORKFLOW_ID, workflowBefore)
        globalThis.__fbTest.runtimeSettings = undefined
      }
    }
    const v762Expire = entry => db.query(`UPDATE public.auto_account_action_status SET date_enable = now() - interval '1 second' WHERE account_id = $1 AND action_code = 'fb_post_group'`, [entry.account.id])
    const REST_NOTE_RE = /^⏳ Facebook không mở khung viết bài cho tài khoản này ở nhiều nhóm liên tiếp\. Lỗi ở tài khoản Facebook, không phải do nhóm hay nội dung bài\. Tạm nghỉ đăng nhóm, chạy tiếp (lúc \d\d:\d\d|vào ngày) \d\d\/\d\d \(FB59\)\. Mở tab trình duyệt của tài khoản, vào nhóm và bấm thử ô viết bài\.$/
    const FB59_OUT = ['before_send', false, V762.FB59.code, 'not_delivered']
    const FB40_OUT = ['before_send', false, V762.FB40.code, 'not_delivered']
    const FB59_ROW = ['fb_post_group', 'thất bại', `${V762.FB59.title} (FB59)`]

    await check('V762 code thật: ô viết bài hiện → đăng như trước (bấm ô đăng bài một lần, bấm Đăng, thành công)', async () => {
      const r = await v762Run({ broken: [] })
      assert.deepEqual(r.out, [['after_send', true, null, 'delivered']], JSON.stringify(r.out))
      assert.deepEqual([r.inputs, r.composerClicks, r.postClicks, r.streak], [['hoàn thành'], 1, 1, 0])
    })

    await check('V762 code thật: bấm mà ô viết bài không hiện → FB59, ghi thất bại, data về hàng đợi, không bấm Đăng, không tính lượt, chuỗi +1, có ảnh lỗi, chiến dịch chạy tiếp (bản đang chạy: FB40, data đóng, không chuỗi)', async () => {
      const before = await v762Run({ code: V762_BEFORE_CODE, signs: v762SignsBefore })
      assert.deepEqual(before.out, [FB40_OUT], JSON.stringify(before.out))
      assert.deepEqual([before.rows[0].slice(0, 2), before.inputs, before.streak, before.shots], [['fb_post_group', 'bỏ qua'], ['hoàn thành'], 0, [false]])
      const r = await v762Run()
      assert.deepEqual(r.out, [FB59_OUT], JSON.stringify(r.out))
      assert.deepEqual(r.rows, [FB59_ROW], JSON.stringify(r.rows))
      assert.deepEqual([r.inputs, r.composerClicks, r.postClicks, r.quota, r.streak, r.shots], [['chờ xử lý'], 1, 0, 0, 1, [true]])
      assert.notEqual(r.campaign.status, 'tạm dừng')
      // Dòng tiến trình cùng dạng với FB57 (mã đang xử lý như nhau).
      await v711Run({ url: HACKED_PAGE })
      const fb57Line = progress.find(p => p.includes('(FB57)'))
      assert.ok(r.progress.includes(fb57Line.replace(`${V711.FB57.title} (FB57)`, `${V762.FB59.title} (FB59)`)), `${fb57Line}\n${r.progress.join('\n')}`)
    })

    await check('V762 code thật: mọi nhóm đều hỏng → sau 4 nhóm tài khoản nghỉ đăng nhóm 3 giờ, chiến dịch không dừng, data còn đủ (bản đang chạy: chạy hết danh sách); đang nghỉ thì không mở nhóm nào, ghi chú là câu anh duyệt', async () => {
      const before = await v762Run({ targets: 6, code: V762_BEFORE_CODE, signs: v762SignsBefore })
      assert.deepEqual([before.out.length, new Set(before.inputs), before.campaign.status === 'tạm dừng'], [6, new Set(['hoàn thành']), false])
      const r = await v762Run({ targets: 6 })
      assert.deepEqual(r.out, Array.from({ length: 4 }, () => FB59_OUT), JSON.stringify(r.out))
      assert.deepEqual(r.inputs, Array.from({ length: 6 }, () => 'chờ xử lý'))
      assert.deepEqual([r.campaign.status === 'tạm dừng', r.composerClicks, r.postClicks, r.quota], [false, 4, 0, 0])
      assert.deepEqual([r.lock?.disabled_error_code, r.lock?.minutes], [V762.FB59.code, 180])
      assert.equal(r.progress.some(p => p.includes('⏸') || p.includes('Dừng sau')), false, r.progress.join('\n'))
      const rest = await v762Run({ resume: r.entry, broken: [] })
      assert.deepEqual([rest.out.length, rest.composerClicks, rest.campaign.status], [4, 0, 'chờ xử lý'])
      assert.match(String(rest.campaign.note), REST_NOTE_RE)
      assert.equal(rest.progress.filter(p => p.includes('Tạm nghỉ đăng nhóm')).length, 1, rest.progress.join('\n'))
      console.log(`  ghi chú chiến dịch: ${rest.campaign.note}`)
      console.log(`  dòng từng nhóm: ${r.progress.find(p => p.includes('(FB59)'))}`)
    })

    await check('V762 code thật: hết giờ nghỉ → thử lại đúng 1 nhóm; vẫn hỏng thì nghỉ thêm 3 giờ; được thì đăng nốt cả danh sách, mỗi nhóm một bài', async () => {
      const r = await v762Run({ targets: 6 })
      await v762Expire(r.entry)
      const again = await v762Run({ resume: r.entry })
      assert.deepEqual([again.composerClicks, again.streak, again.lock?.minutes, again.campaign.status === 'tạm dừng'], [1, 5, 180, false])
      await v762Expire(r.entry)
      const done = await v762Run({ resume: r.entry, broken: [] })
      assert.deepEqual([done.composerClicks, done.postClicks, done.streak, done.lock], [6, 6, 0, null])
      assert.deepEqual(done.inputs, Array.from({ length: 6 }, () => 'hoàn thành'))
      assert.equal(done.out.filter(o => o[3] === 'delivered').length, 6, 'mỗi nhóm đúng một bài')
    })

    await check('V762 code thật: hỏng xen kẽ (3 nhóm hỏng, 1 đăng được, 2 hỏng) → không dừng; mỗi nhóm thử một lần trong lượt, lượt sau đăng nốt các nhóm hỏng', async () => {
      const { first, second } = await v762Run({ targets: 6, broken: [1, 2, 3, 5, 6], again: [] })
      assert.deepEqual(first.out.map(o => o[2]), [V762.FB59.code, V762.FB59.code, V762.FB59.code, null, V762.FB59.code, V762.FB59.code], JSON.stringify(first.out))
      assert.deepEqual(first.inputs, ['chờ xử lý', 'chờ xử lý', 'chờ xử lý', 'hoàn thành', 'chờ xử lý', 'chờ xử lý'])
      assert.deepEqual([first.streak, first.campaign.status === 'tạm dừng', first.composerClicks], [2, false, 6])
      assert.deepEqual(second.inputs, Array.from({ length: 6 }, () => 'hoàn thành'))
      assert.equal(second.out.filter(o => o[3] === 'delivered').length, 6, 'mỗi nhóm đúng một bài')
      assert.equal(second.streak, 0)
    })

    await check('V762 code thật: một nhóm hỏng mãi ở cuối danh sách → không lặp vô hạn: mỗi lượt thử một lần, lần thứ 4 thì nghỉ 3 giờ', async () => {
      const r = await v762Run({ targets: 2, broken: [2], again: 'all' })
      assert.deepEqual([r.first.inputs, r.first.streak], [['hoàn thành', 'chờ xử lý'], 1])
      assert.deepEqual([r.second.inputs, r.second.streak, r.second.out.length, r.second.campaign.status === 'tạm dừng'], [['hoàn thành', 'chờ xử lý'], 2, 3, false])
      for (const want of [3, 4]) {
        const next = await v762Run({ resume: r.first.entry })
        assert.deepEqual([next.streak, next.lock?.minutes ?? null, next.campaign.status === 'tạm dừng'], [want, want === 4 ? 180 : null, false])
      }
    })

    await check('V762 code thật: giữ nguyên các kết quả khác (nhóm không có ô đăng bài → FB40; trang có "Tham gia nhóm" → FB11; "Bạn hiện không xem được nội dung này" → FB14): data đóng, không cộng chuỗi', async () => {
      for (const [scenario, code] of [[{ missing: [ELEMENTS.fb_composer_button] }, V762.FB40.code], [{ pageTexts: ['Nhóm A', 'Tham gia nhóm'] }, 'err_fb_group_cannot_post_not_member'],
        [{ pageTexts: ['Bạn hiện không xem được nội dung này'] }, 'err_fb_group_cannot_post_unavailable']]) {
        const now = await v762Run({ targets: 5, scenario, code: V762_BEFORE_CODE, signs: v762SignsBefore })
        const r = await v762Run({ targets: 5, scenario })
        for (const x of [now, r]) {
          assert.deepEqual(x.out.map(o => o[2]), Array.from({ length: 5 }, () => code), JSON.stringify(x.out))
          assert.deepEqual([new Set(x.inputs), x.streak, x.campaign.status === 'tạm dừng'], [new Set(['hoàn thành']), 0, false], code)
        }
        assert.deepEqual(r.rows, now.rows, code)
      }
    })

    await check('V762 code thật: lượt mở trước lúc apply (block mới, dấu hiệu cũ) → vẫn FB40, data đóng, không cộng chuỗi như hôm nay', async () => {
      const r = await v762Run({ targets: 5, signs: v762SignsBefore })
      assert.deepEqual(r.out.map(o => o[2]), Array.from({ length: 5 }, () => V762.FB40.code), JSON.stringify(r.out))
      assert.deepEqual([new Set(r.inputs), r.streak, r.rows[0][1], r.campaign.status === 'tạm dừng'], [new Set(['hoàn thành']), 0, 'bỏ qua', false])
    })

    await check('V762 code thật: bấm xong Facebook chuyển sang trang xác minh / đăng nhập → FB04 / FB43 theo trang như hôm nay, không FB59', async () => {
      for (const [url, code] of [[CHECKPOINT_PAGE, 'err_fb_checkpoint'], [LOGIN_PAGE, 'err_engine_fb_logged_out']]) {
        const r = await v762Run({ scenario: { urlAfterClick: { [ELEMENTS.fb_composer_button]: url } } })
        assert.deepEqual(r.out.map(o => [o[0], o[2]]), [['before_send', code]], JSON.stringify(r.out))
        assert.deepEqual([r.inputs, r.postClicks], [['chờ xử lý'], 0])
      }
    })

    await check('V762 code thật: có nhóm chia sẻ kèm → ô viết bài không hiện thì chưa chọn nhóm chia sẻ nào; nhóm sau đăng và chia sẻ như thường', async () => {
      const r = await v762Run({ targets: 3, broken: [1], share: true })
      console.log(`  kết quả: ${JSON.stringify(r.out)} | data: ${JSON.stringify(r.inputs)}`)
      assert.deepEqual(r.out[0], FB59_OUT)
      assert.ok(r.out.slice(1).every(o => o[3] === 'delivered'), JSON.stringify(r.out))
      assert.deepEqual(r.inputs.slice(1), ['hoàn thành', 'hoàn thành'])
    })

    // V784 (anh chốt 14/12/2026): đăng nhóm gặp FB02 (Facebook tạm chặn tài khoản đăng bài vào nhóm) thì tài khoản nghỉ đăng nhóm 6 giờ rồi tự thử lại,
    // không dừng chiến dịch, không bao giờ dừng; ghi chú chiến dịch là câu chờ sẵn có. Dùng nhánh nghỉ của report_v1 (V762, đang vá ở trên) qua dòng
    // chính sách FB02 × fb_post_group; code block 2871 bản V736 thật qua bộ lập lịch thật kèm bước chọn nhóm chia sẻ.
    // V784_SKIP=1: không áp chính sách V784 (đối chứng bản đang chạy: các ca V784 phải hỏng vì FB02 dừng chiến dịch).
    if (process.env.V784_SKIP !== '1') await db.query(`BEGIN;\n${V784.POLICIES_SQL}\nCOMMIT;`)
    const v784Run = async ({ state = FB02_PAGE, targets = 3, resume = null } = {}) => {
      const { blocks, workflows } = globalThis.__fbTest
      const blockBefore = blocks.get(2626)
      const workflowBefore = workflows.get(WORKFLOW_ID)
      blocks.set(2626, { ...blockBefore, code: V736_REAL_CODE })
      workflows.set(WORKFLOW_ID, v736Workflow())
      globalThis.__fbTest.runtimeSettings = { errorSigns: v703Signs }
      try {
        const entry = resume ?? await makeCampaign({ targets, extra: { enableComment: false, enableGroupPostShareToJoinedGroups: true } })
        if (resume) entry.campaign = await facade.getCampaign(entry.campaign.id)
        const { page: fake } = await run(entry, { visible: name => {
          const enabled = /^\((\w+)\)\[not\(@aria-disabled='true'\)\]$/.exec(name)
          return enabled ? Boolean(state[enabled[1]]) && !state.disabled : Boolean(state[name])
        } })
        const byInput = (await db.query(`SELECT r.input_data_id::bigint AS id, o.phase, o.error_code, o.delivery_state FROM public.auto_engine_outcomes o
          JOIN public.auto_engine_target_runs r ON r.id = o.target_run_id WHERE o.campaign_id = $1 ORDER BY o.created_at, r.input_data_id`, [entry.campaign.id])).rows
        return { entry, progress: [...progress], clicks: fake.clicks.filter(c => c === ELEMENTS.fb_post_button).length,
          out: byInput.map(o => [Number(o.id) === entry.ids[0] ? 'main' : 'share', o.phase, o.error_code, o.delivery_state]),
          inputs: (await inputs(entry.campaign.id)).map(r => r.status),
          lock: await one(`SELECT disabled_error_code, round(extract(epoch FROM date_enable - disabled_at) / 60)::int AS minutes
            FROM public.auto_account_action_status WHERE account_id = $1 AND action_code = 'fb_post_group' AND is_disable AND date_enable > now()`, [entry.account.id]) ?? null,
          streak: (await one(`SELECT coalesce(max(count_consecutive_bad_targets), 0)::int AS n FROM public.auto_campaign_error_state WHERE campaign_id = $1`, [entry.campaign.id])).n,
          quota: (await one(`SELECT coalesce(max(count_action_in_day), 0)::int AS n FROM public.auto_account_action_status WHERE account_id = $1 AND action_code = 'fb_post_group'`, [entry.account.id])).n,
          campaign: await one(`SELECT status, note FROM public.auto_campaigns WHERE id = $1`, [entry.campaign.id]) }
      } finally {
        blocks.set(2626, blockBefore)
        workflows.set(WORKFLOW_ID, workflowBefore)
        globalThis.__fbTest.runtimeSettings = null
      }
    }
    const FB02_REST_NOTE_RE = /^⏳ Facebook báo tài khoản đăng bài vào nhóm quá nhanh, chạy tiếp (lúc \d\d:\d\d|vào ngày) \d\d\/\d\d \(FB02\)$/
    const FB02_MAIN = ['main', 'before_send', V736.FB02.code, 'not_delivered']
    const QUIET_SHARE = ['share', 'before_send', 'err_engine_interrupted_before_send', 'not_delivered']

    await check('V784 code thật: FB02, hộp còn mở, nút Đăng bấm được → tài khoản nghỉ đăng nhóm 360 phút, chiến dịch KHÔNG dừng; data + 2 nhóm chia sẻ về hàng đợi, không tính lượt, dòng FB02 như cũ', async () => {
      const r = await v784Run()
      assert.deepEqual(r.out, [FB02_MAIN, QUIET_SHARE, QUIET_SHARE], JSON.stringify(r.out))
      assert.deepEqual([r.inputs, r.quota, r.clicks, r.streak], [['chờ xử lý', 'chờ xử lý', 'chờ xử lý'], 0, 1, 1])
      assert.deepEqual([r.lock?.disabled_error_code, r.lock?.minutes], [V736.FB02.code, V784.REST_MINUTES])
      assert.notEqual(r.campaign.status, 'tạm dừng', JSON.stringify(r.campaign))
      assert.ok(r.progress.some(p => p.startsWith('❌ Đăng bài "Nhóm 1"') && p.includes('(FB02)')), r.progress.join('\n'))
      assert.equal(r.progress.some(p => p.includes('⏸') || p.includes('Dừng sau')), false, r.progress.join('\n'))
      console.log(`  dòng FB02: ${r.progress.find(p => p.includes('(FB02)'))}`)
    })

    await check('V784 code thật: đang nghỉ thì không mở nhóm nào; ghi chú chiến dịch là câu chờ sẵn có "⏳ … chạy tiếp lúc … (FB02)"', async () => {
      const r = await v784Run()
      const rest = await v784Run({ resume: r.entry, state: {} })
      assert.deepEqual([rest.out.length, rest.clicks, rest.campaign.status], [3, 0, 'chờ xử lý'])
      assert.match(String(rest.campaign.note), FB02_REST_NOTE_RE)
      console.log(`  ghi chú chiến dịch: ${rest.campaign.note}`)
    })

    await check('V784 code thật: hết giờ nghỉ mà Facebook vẫn chặn → thử lại đúng 1 nhóm rồi nghỉ tiếp 360 phút; lặp 6 lần vẫn không dừng chiến dịch', async () => {
      const r = await v784Run()
      for (let i = 2; i <= 7; i++) {
        await v762Expire(r.entry)
        const again = await v784Run({ resume: r.entry })
        assert.deepEqual([again.clicks, again.streak, again.lock?.minutes, again.campaign.status === 'tạm dừng'], [1, i, V784.REST_MINUTES, false], `lần ${i}`)
        assert.deepEqual(again.inputs, ['chờ xử lý', 'chờ xử lý', 'chờ xử lý'], `lần ${i}`)
      }
    })

    await check('V784 code thật: Facebook gỡ chặn → hết giờ nghỉ thì đăng nốt cả danh sách (bài chính + 2 nhóm chia sẻ, mỗi nhóm một bài), chuỗi về 0, hết khoá', async () => {
      const r = await v784Run()
      await v762Expire(r.entry)
      const done = await v784Run({ resume: r.entry, state: {} })
      assert.deepEqual([done.inputs, done.streak, done.lock], [['hoàn thành', 'hoàn thành', 'hoàn thành'], 0, null])
      assert.equal(done.out.filter(o => o[3] === 'delivered').length, 3, JSON.stringify(done.out))
      assert.equal(done.campaign.status === 'tạm dừng', false)
    })

    await check('V784 code thật: FB02 "không chắc" (nút Đăng aria-disabled / còn "Đang đăng") → data đóng như V736 nhưng tài khoản nghỉ 360 phút, không dừng chiến dịch', async () => {
      for (const state of [{ ...FB02_PAGE, disabled: true }, { ...FB02_PAGE, GroupPostPostingNotice: true }]) {
        const r = await v784Run({ state })
        assert.deepEqual(r.out, [['main', 'in_flight', V736.FB02.code, 'unknown'], UNKNOWN_SHARE, UNKNOWN_SHARE], JSON.stringify(r.out))
        assert.deepEqual(r.inputs, ['hoàn thành', 'hoàn thành', 'hoàn thành'])
        assert.deepEqual([r.lock?.minutes, r.campaign.status === 'tạm dừng'], [V784.REST_MINUTES, false])
      }
    })

    await check('V784 code thật: mã khác giữ nguyên (FB49 không tải được file: không nghỉ; hộp đóng: đăng được)', async () => {
      const upload = await v784Run({ state: { GroupPostSubmitButtonAfterClick: true, GroupPostUploadFailedNotice: true } })
      assert.equal(upload.out[0][2], V597.FB49.code, JSON.stringify(upload.out))
      assert.equal(upload.lock, null)
      const closed = await v784Run({ state: {} })
      assert.deepEqual([closed.inputs, closed.lock], [['hoàn thành', 'hoàn thành', 'hoàn thành'], null])
    })
    if (process.env.V784_SKIP !== '1') await db.query(`BEGIN;\n${V784.ROLLBACK_POLICIES_SQL}\nCOMMIT;`)

    for (const def of defs762.values()) await db.query(def)

    // V737 (anh chốt 08/12/2026): đăng nhóm ra FB56 "bài có thể đã lên nhóm" (Facebook đang "Đang đăng" thì báo "Không thể tải file") mà có nhóm chia
    // sẻ kèm. Trước V737 mã thuộc lớp transient ⇒ bài chính ghi "chưa giao" ⇒ nhóm chia sẻ kèm về hàng đợi rồi đăng lại (có thể trùng bài). V737 đổi lớp
    // sang unknown_delivery (như FB30) ⇒ nhóm chia sẻ đóng UNK01, câu riêng cho Đăng bài. Đúng code block 2871 bản V703 (đường FB56 như production sau
    // V736) chạy qua bộ lập lịch thật; mã + chính sách FB56 như V685; dấu hiệu FB56 như production.
    await db.query(`BEGIN;\n${V685.CODES_POLICIES_SQL}\nCOMMIT;`)
    const v737Signs = [...v703Signs, ...normalizeSigns([V737.LIVE.signFb56])]
    const v737Workflow = () => {
      const w = v597Workflow()
      w.edges = [{ id: 'v1', source: 'open', target: 'gate' }, { id: 'v2', source: 'gate', target: 'type', sourceHandle: 'true' },
        { id: 'v3', source: 'type', target: 'share' }, { id: 'v3b', source: 'share', target: 'post' }, { id: 'v4', source: 'post', target: 'verify' }]
      w.nodes = [...w.nodes.slice(0, 3), { id: 'share', blockId: 2794, blockName: 'fb_select_group_post_share_targets', config: {} }, ...w.nodes.slice(3)]
      return w
    }
    // Hết hạn chờ mà hộp còn mở, còn "Đang đăng" và có chữ đỏ "Không thể tải file" (ảnh + DOM yêu cầu 27 / 31): block 2871 trả câu FB56.
    const UPLOAD_WHILE_POSTING = { GroupPostSubmitButtonAfterClick: true, GroupPostPostingNotice: true, GroupPostUploadFailedNotice: true }
    const v737Run = async ({ targets = 3, state = UPLOAD_WHILE_POSTING, share = true } = {}) => {
      const { blocks, workflows } = globalThis.__fbTest
      const blockBefore = blocks.get(2626)
      const workflowBefore = workflows.get(WORKFLOW_ID)
      blocks.set(2626, { ...blockBefore, code: V703_REAL_CODE })
      workflows.set(WORKFLOW_ID, v737Workflow())
      globalThis.__fbTest.runtimeSettings = { errorSigns: v737Signs }
      try {
        const entry = await makeCampaign({ targets, extra: { enableComment: false, enableGroupPostShareToJoinedGroups: share } })
        await run(entry, { visible: name => Boolean(state[name]) })
        const [main, ...shares] = entry.ids
        const outOf = async id => (await db.query(`SELECT o.error_code, o.delivery_state FROM public.auto_engine_outcomes o
          JOIN public.auto_engine_target_runs r ON r.id = o.target_run_id WHERE r.input_data_id = $1 ORDER BY o.created_at`, [id])).rows
          .map(o => [o.error_code, o.delivery_state])
        return { entry, main, shares, progress: [...progress],
          mainRows: (await detailsOf(main)).map(r => [r.action_code, r.status, r.log]), mainOut: await outOf(main),
          shareRows: await Promise.all(shares.map(async id => (await detailsOf(id)).map(r => [r.action_code, r.status, r.log]))),
          shareOut: await Promise.all(shares.map(outOf)),
          inputs: (await inputs(entry.campaign.id)).map(r => [r.status, r.note]), quota: await fbPostCount(entry.account.id),
          streak: (await one(`SELECT coalesce(max(count_consecutive_bad_targets), 0)::int AS n FROM public.auto_campaign_error_state
            WHERE campaign_id = $1`, [entry.campaign.id])).n,
          campaign: await one(`SELECT status, note FROM public.auto_campaigns WHERE id = $1`, [entry.campaign.id]) }
      } finally {
        blocks.set(2626, blockBefore)
        workflows.set(WORKFLOW_ID, workflowBefore)
        globalThis.__fbTest.runtimeSettings = null
      }
    }
    const fb56Log = `Đăng bài thất bại vào Nhóm 1: ${V737.FB56.title} (FB56)`

    await check('V737: trước bản sửa, bài chính FB56 kèm nhóm chia sẻ → bài chính đóng, nhóm chia sẻ về hàng đợi (SYS01) và sẽ đăng lại', async () => {
      const r = await v737Run()
      assert.deepEqual(r.mainRows, [['fb_post_group', 'thất bại', fb56Log]], JSON.stringify(r.mainRows))
      assert.deepEqual(r.mainOut, [[V737.FB56.code, 'not_delivered']])
      assert.deepEqual(r.shareOut, r.shares.map(() => [['err_engine_interrupted_before_send', 'not_delivered']]))
      assert.deepEqual(r.shareRows, r.shares.map(() => []))
      assert.deepEqual(r.inputs.map(i => i[0]), ['hoàn thành', 'chờ xử lý', 'chờ xử lý'])
      assert.equal(r.quota, 1, 'chỉ bài chính tính lượt')
      assert.ok(r.progress.some(p => p.startsWith('❌') && p.includes(`${V737.FB56.title} (FB56)`)), r.progress.join('\n'))
    })

    await db.query(`BEGIN;\n${V737.CHANGES_SQL}\nCOMMIT;`)
    try {
      await check('V737: bài chính FB56 kèm nhóm chia sẻ → bài chính như cũ (thất bại, đóng, tính lượt, cộng chuỗi) nhưng "không rõ đã giao", dòng ⚠️', async () => {
        const r = await v737Run()
        assert.deepEqual(r.mainRows, [['fb_post_group', 'thất bại', fb56Log]], JSON.stringify(r.mainRows))
        assert.deepEqual(r.mainOut, [[V737.FB56.code, 'unknown']])
        assert.equal(r.inputs[0][0], 'hoàn thành')
        assert.equal(r.streak, 1)
        assert.notEqual(r.campaign.status, 'tạm dừng')
        assert.ok(r.progress.some(p => p.startsWith('⚠️') && p.includes(`${V737.FB56.title} (FB56)`)), r.progress.join('\n'))
        assert.ok(!r.progress.some(p => p.startsWith('❌')), r.progress.join('\n'))
        assert.ok(!r.progress.includes('✅ Hoàn thành "Nhóm 1"'), 'không rõ đã đăng thì không in "Hoàn thành" (như FB30)')
      })

      await check('V737: nhóm chia sẻ kèm đóng UNK01 (không về hàng đợi, không đăng lại), ghi thất bại với câu mới, tính lượt, dòng ⚠️', async () => {
        const r = await v737Run()
        const shareLog = `${V737.SHARE_LOG} (UNK01)`
        assert.deepEqual(r.shareOut, r.shares.map(() => [['err_engine_unknown_delivery', 'unknown']]))
        assert.deepEqual(r.shareRows, r.shares.map(() => [['fb_post_group', 'thất bại', shareLog]]))
        assert.deepEqual(r.inputs, [['hoàn thành', fb56Log], ['hoàn thành', shareLog], ['hoàn thành', shareLog]])
        assert.equal(r.quota, 3, 'bài chính + 2 nhóm chia sẻ không rõ đã đăng')
        assert.equal(r.streak, 1, 'nhóm chia sẻ không cộng chuỗi')
        for (const name of ['Nhóm 2', 'Nhóm 3']) {
          assert.ok(r.progress.includes(`⚠️ Đăng bài "${name}": ${shareLog}`), r.progress.join('\n'))
        }
      })

      await check('V737: FB49 (không còn "Đang đăng") kèm nhóm chia sẻ → giữ như cũ: bài chính và nhóm chia sẻ về hàng đợi', async () => {
        const r = await v737Run({ state: { GroupPostSubmitButtonAfterClick: true, GroupPostUploadFailedNotice: true } })
        assert.deepEqual(r.mainOut, [['err_fb_group_post_upload_failed', 'not_delivered']])
        assert.deepEqual(r.shareOut, r.shares.map(() => [['err_engine_interrupted_before_send', 'not_delivered']]))
        assert.deepEqual(r.inputs.map(i => i[0]), ['chờ xử lý', 'chờ xử lý', 'chờ xử lý'])
        assert.equal(r.quota, 0)
      })

      await check('V737: 4 bài FB56 liền (không nhóm chia sẻ) → như cũ chạm ngưỡng chuỗi chung thì tạm dừng chiến dịch, data không chạy lại', async () => {
        const r = await v737Run({ targets: 5, share: false })
        assert.deepEqual(r.mainOut, [[V737.FB56.code, 'unknown']])
        assert.deepEqual(r.inputs.map(i => i[0]), ['hoàn thành', 'hoàn thành', 'hoàn thành', 'hoàn thành', 'chờ xử lý'])
        assert.equal(r.streak, 4)
        assert.equal(r.campaign.status, 'tạm dừng')
        assert.ok(String(r.campaign.note).includes(`${V737.FB56.title} (FB56)`), r.campaign.note)
        assert.equal(r.quota, 4)
      })
    } finally {
      await db.query(`BEGIN;\n${V737.REVERT_SQL}\nCOMMIT;`)
    }

    // V603 (anh chốt 20/11/2026, câu 570): nhắn tin hết giờ chờ ô nhập tin Messenger, block 2855 trả câu riêng khi thấy chữ Facebook ở chỗ ô
    // nhập tin; dấu hiệu "message" đổi dòng lịch sử không mã ra FB19 (hai mã nội bộ), chính sách như FB26 hộp thư Page. Chạy bằng workflow nhắn
    // theo UID của bài này (block dùng chung với nhắn tin bạn bè; dấu hiệu và chính sách khai cho cả hai thao tác).
    await db.query(`BEGIN;\n${V603.CODES_POLICIES_SQL}\nCOMMIT;`)
    const v603Signs = [...v597Signs, ...normalizeSigns(V603.NEW_SIGNS)]
    const TIMEOUT_MESSAGE = 'waitForSelector timeout: [role="textbox"][contenteditable="true"]'
    const v603Run = async ({ sendError = TIMEOUT_MESSAGE, targets = 1, signs = v603Signs, actionId = 'facebook_message_uid',
      actionCode = 'fb_message_stranger' } = {}) => {
      const blocks = globalThis.__fbTest.blocks
      const original = blocks.get(SEND_BLOCK.id)
      // Như block 2855 production: không thấy ô nhập tin thì trả ok:false kèm câu (không ném), bộ dựng cũ ghi dòng "thất bại" không mã.
      blocks.set(SEND_BLOCK.id, { ...original, code: `return { ok: false, error: ${JSON.stringify(sendError)} }` })
      globalThis.__fbTest.runtimeSettings = { errorSigns: signs }
      try {
        const entry = await makeCampaign({ targets, actionId })
        await run(entry)
        const campaign = await one(`SELECT status, note FROM public.auto_campaigns WHERE id = $1`, [entry.campaign.id])
        const streak = await one(`SELECT coalesce(max(count_consecutive_bad_targets), 0)::int AS n FROM public.auto_campaign_error_state
          WHERE campaign_id = $1`, [entry.campaign.id])
        const quota = await one(`SELECT coalesce(max(count_action_in_day), 0)::int AS n FROM public.auto_account_action_status
          WHERE account_id = $1 AND action_code = $2`, [entry.account.id, actionCode])
        return { rows: (await details(entry.campaign.id)).map(r => [r.action_code, r.status, r.log]),
          out: (await outcomes(entry.campaign.id)).map(o => [o.action_code, o.error_code, o.delivery_state]),
          inputs: (await inputs(entry.campaign.id)).map(r => r.status), campaign, streak: streak.n, quota: quota.n }
      } finally {
        blocks.set(SEND_BLOCK.id, original)
        globalThis.__fbTest.runtimeSettings = null
      }
    }

    await check('V603: không thấy chữ Facebook nào (câu hết giờ chờ ô nhập tin) → vẫn FB42 như hôm nay (thất bại, tính lượt, cộng chuỗi, data đóng)', async () => {
      const r = await v603Run()
      assert.deepEqual(r.out, [['fb_message_stranger', 'err_engine_fb_action_failed', 'not_delivered']])
      assert.deepEqual(r.rows, [['fb_message_stranger', 'thất bại', `Lỗi nhắn tin đến Nhóm 1: ${TIMEOUT_MESSAGE} (FB42)`]])
      assert.deepEqual(r.inputs, ['hoàn thành'])
      assert.equal(r.quota, 1); assert.equal(r.streak, 1)
      assert.notEqual(r.campaign.status, 'tạm dừng')
    })

    for (const c of V603.CODES) {
      await check(`V603: "${c.title}" → FB19 (${c.code}): ghi thất bại, data đóng, không tính lượt, không cộng chuỗi; trước V603 cùng câu ra FB42`, async () => {
        const r = await v603Run({ sendError: c.title })
        assert.deepEqual(r.out, [['fb_message_stranger', c.code, 'not_delivered']])
        assert.deepEqual(r.rows, [['fb_message_stranger', 'thất bại', `${c.title} (FB19)`]])
        assert.deepEqual(r.inputs, ['hoàn thành'])
        assert.equal(r.quota, 0, 'không tính lượt'); assert.equal(r.streak, 0, 'không cộng chuỗi')
        assert.notEqual(r.campaign.status, 'tạm dừng')
        const before = await v603Run({ sendError: c.title, signs: v597Signs })
        assert.deepEqual(before.out, [['fb_message_stranger', 'err_engine_fb_action_failed', 'not_delivered']])
        assert.deepEqual(before.rows, [['fb_message_stranger', 'thất bại', `Lỗi nhắn tin đến Nhóm 1: ${c.title} (FB42)`]])
      })
    }

    // Chiến dịch nhắn tin bạn bè (loại của chiến dịch 45597): cùng block, danh mục bước riêng của workflow (thao tác fb_message_friend, mức 2).
    const friend = { actionId: 'facebook_message_friend', actionCode: 'fb_message_friend' }
    await check('V603 nhắn tin bạn bè: không thấy chữ Facebook nào → vẫn FB42 như hôm nay (thất bại, tính lượt, cộng chuỗi, data đóng)', async () => {
      const r = await v603Run(friend)
      assert.deepEqual(r.out, [['fb_message_friend', 'err_engine_fb_action_failed', 'not_delivered']])
      assert.deepEqual(r.rows, [['fb_message_friend', 'thất bại', `Lỗi nhắn tin đến Nhóm 1: ${TIMEOUT_MESSAGE} (FB42)`]])
      assert.deepEqual(r.inputs, ['hoàn thành'])
      assert.equal(r.quota, 1); assert.equal(r.streak, 1)
      assert.notEqual(r.campaign.status, 'tạm dừng')
    })
    for (const c of V603.CODES) {
      await check(`V603 nhắn tin bạn bè: "${c.title}" → FB19 (${c.code}), như nhắn theo UID; trước V603 cùng câu ra FB42`, async () => {
        const r = await v603Run({ ...friend, sendError: c.title })
        assert.deepEqual(r.out, [['fb_message_friend', c.code, 'not_delivered']])
        assert.deepEqual(r.rows, [['fb_message_friend', 'thất bại', `${c.title} (FB19)`]])
        assert.deepEqual(r.inputs, ['hoàn thành'])
        assert.equal(r.quota, 0, 'không tính lượt'); assert.equal(r.streak, 0, 'không cộng chuỗi')
        assert.notEqual(r.campaign.status, 'tạm dừng')
        const before = await v603Run({ ...friend, sendError: c.title, signs: v597Signs })
        assert.deepEqual(before.out, [['fb_message_friend', 'err_engine_fb_action_failed', 'not_delivered']])
        assert.deepEqual(before.rows, [['fb_message_friend', 'thất bại', `Lỗi nhắn tin đến Nhóm 1: ${c.title} (FB42)`]])
      })
    }
    await check('V603 nhắn tin bạn bè: 4 data liền FB19 (bằng ngưỡng chuỗi chung 4) → chạy hết, không tạm dừng chiến dịch, không tính lượt', async () => {
      const r = await v603Run({ ...friend, sendError: V603.NOT_ON_MESSENGER_MESSAGE, targets: 4 })
      assert.deepEqual(r.out, Array.from({ length: 4 }, () => ['fb_message_friend', V603.NOT_ON_MESSENGER.code, 'not_delivered']))
      assert.deepEqual(r.inputs, ['hoàn thành', 'hoàn thành', 'hoàn thành', 'hoàn thành'])
      assert.equal(r.streak, 0); assert.equal(r.quota, 0)
      assert.notEqual(r.campaign.status, 'tạm dừng')
    })

    await check('V603: 5 data liền ra FB19 → chạy hết cả 5, không tạm dừng chiến dịch, không tính lượt', async () => {
      const r = await v603Run({ sendError: V603.FRIENDS_ONLY_MESSAGE, targets: 5 })
      assert.deepEqual(r.out, Array.from({ length: 5 }, () => ['fb_message_stranger', V603.FB19.code, 'not_delivered']))
      assert.deepEqual(r.inputs, ['hoàn thành', 'hoàn thành', 'hoàn thành', 'hoàn thành', 'hoàn thành'])
      assert.equal(r.streak, 0); assert.equal(r.quota, 0)
      assert.notEqual(r.campaign.status, 'tạm dừng')
    })

    // V616 (anh chốt 21/11/2026): đăng bài nhóm ẩn danh. Workflow như production sau V616: mở ô đăng bài → block bật ẩn danh (code thật của
    // V616) → cổng anonymousReady → gõ → chia sẻ kèm → Đăng → xác nhận → link → cổng comment như production → vòng comment.
    await db.query(`BEGIN;\n${V616.CODES_POLICIES_SQL}\nCOMMIT;`)
    const ANON_BLOCK = { id: 2930, name: 'fb_enable_group_anonymous_post', code: V616.BLOCK_CODE }
    await db.query(`INSERT INTO public.auto_blocks (id, name, code) VALUES ($1, $2, $3) ON CONFLICT (id) DO NOTHING`, [ANON_BLOCK.id, ANON_BLOCK.name, ANON_BLOCK.code])
    globalThis.__fbTest.blocks.set(ANON_BLOCK.id, { ...ANON_BLOCK, configSchema: [], defaultConfig: {}, isBuiltin: false })
    const anonWorkflow = () => ({
      id: WORKFLOW_ID, name: '[engine] Đăng nhóm', defaultVariables: {}, edges: [
        { id: 'n1', source: 'open', target: 'gate' }, { id: 'n2', source: 'gate', target: 'anon', sourceHandle: 'true' },
        { id: 'n3', source: 'anon', target: 'anon_gate' }, { id: 'n4', source: 'anon_gate', target: 'type', sourceHandle: 'true' },
        { id: 'n5', source: 'type', target: 'share' }, { id: 'n6', source: 'share', target: 'post' }, { id: 'n7', source: 'post', target: 'verify' },
        { id: 'n8', source: 'verify', target: 'link' }, { id: 'n9', source: 'link', target: 'if_comment' },
        { id: 'n10', source: 'if_comment', target: 'loop_comment', sourceHandle: 'true' },
        { id: 'n11', source: 'loop_comment', target: 'comment', sourceHandle: 'body' }
      ],
      nodes: [
        { id: 'open', blockId: 27, blockName: 'fb_open_composer', config: { composerActionCode: 'fb_post_group' } },
        { id: 'gate', blockId: 0, blockName: 'if_else', systemType: 'ifElse', config: { condition: 'input.opened === true' } },
        { id: 'anon', blockId: ANON_BLOCK.id, blockName: 'fb_enable_group_anonymous_post', config: { screenshotCaptureOn: 'failure', screenshotCaptureTiming: 'after' } },
        { id: 'anon_gate', blockId: 0, blockName: 'if_else', systemType: 'ifElse', config: { condition: 'input.anonymousReady !== false' } },
        { id: 'type', blockId: 28, blockName: 'fb_type_post_content', config: {} },
        { id: 'share', blockId: 2794, blockName: 'fb_select_group_post_share_targets', config: {} },
        { id: 'post', blockId: 30, blockName: 'fb_click_post_button', config: { composerActionCode: 'fb_post_group' } },
        { id: 'verify', blockId: 2626, blockName: 'fb_verify_group_post_form_closed', config: {} },
        { id: 'link', blockId: 2833, blockName: 'fb_get_first_group_post_link', config: {} },
        { id: 'if_comment', blockId: 0, blockName: 'if_else', systemType: 'ifElse',
          config: { condition: 'vars.enableComment === true && Array.isArray(vars.commentIterations) && vars.commentIterations.length > 0' } },
        { id: 'loop_comment', blockId: 0, blockName: 'loop', systemType: 'loop', config: { loopType: 'forEach', itemsExpr: 'vars.commentIterations' } },
        { id: 'comment', blockId: 34, blockName: 'fb_comment_at_position', config: {} }
      ]
    })
    const SWITCH = ELEMENTS.fb_group_post_anonymous_switch
    const OK_BUTTON = ELEMENTS.fb_group_post_anonymous_intro_ok
    // anon: state missing / off / on; needsOk: bấm công tắc thì hiện bảng OK (như Facebook 21/11); stuck: bấm gì công tắc cũng không bật.
    const anonScenario = anon => ({ anon, onClick: sel => {
      if (sel === SWITCH) { if (anon.stuck) return; if (anon.needsOk) anon.okVisible = true; else anon.state = 'on' }
      if (sel === OK_BUTTON && !anon.stuck) anon.state = 'on'
    } })
    const v616Run = async ({ extra, anon, targets = 1 }) => {
      const workflows = globalThis.__fbTest.workflows
      const original = workflows.get(WORKFLOW_ID)
      workflows.set(WORKFLOW_ID, anonWorkflow())
      try {
        const entry = await makeCampaign({ targets, extra })
        const { page: fake } = await run(entry, { ...anonScenario(anon), postLink: 'https://www.facebook.com/groups/g1/posts/7123/' })
        const campaign = await one(`SELECT status, note FROM public.auto_campaigns WHERE id = $1`, [entry.campaign.id])
        const streak = await one(`SELECT coalesce(max(count_consecutive_bad_targets), 0)::int AS n FROM public.auto_campaign_error_state
          WHERE campaign_id = $1`, [entry.campaign.id])
        const quota = await one(`SELECT coalesce(max(count_action_in_day), 0)::int AS n FROM public.auto_account_action_status
          WHERE account_id = $1 AND action_code = 'fb_post_group'`, [entry.account.id])
        return { rows: (await details(entry.campaign.id)).map(r => [r.action_code, r.status, r.log]),
          out: (await outcomes(entry.campaign.id)).map(o => [o.action_code, o.phase, o.error_code]),
          inputs: (await inputs(entry.campaign.id)).map(r => [r.status, r.note]), campaign, streak: streak.n, quota: quota.n,
          clicks: fake.clicks, vars: globalThis.__fbTest.runs.at(-1)?.variables ?? {}, progress: [...progress], campaignId: entry.campaign.id }
      } finally {
        workflows.set(WORKFLOW_ID, original)
      }
    }

    await check('V616: nhóm không cho đăng ẩn danh (không có công tắc) → FB51: data tạm dừng kèm câu, dòng "bỏ qua", không bấm Đăng, không tính lượt, không cộng chuỗi, chạy hết các nhóm', async () => {
      const r = await v616Run({ extra: { groupPostAnonymous: true, enableComment: true, commentCount: 2, commentType: 'all' },
        anon: { state: 'missing' }, targets: 5 })
      assert.deepEqual(r.out, Array.from({ length: 5 }, () => ['fb_post_group', 'before_send', V616.FB51.code]))
      assert.equal(r.rows.length, 5, JSON.stringify(r.rows))
      for (const row of r.rows) {
        assert.deepEqual(row.slice(0, 2), ['fb_post_group', 'bỏ qua'])
        assert.match(row[2], /^Nhóm này không cho đăng bài ẩn danh/)
      }
      for (const [status, note] of r.inputs) { assert.equal(status, 'tạm dừng'); assert.match(String(note), /Nhóm này không cho đăng bài ẩn danh/) }
      assert.deepEqual(r.clicks.filter(c => c === SWITCH || c === ELEMENTS.fb_post_button || c === ELEMENTS.fb_comment_box), [])
      assert.equal(r.quota, 0); assert.equal(r.streak, 0)
      assert.notEqual(r.campaign.status, 'tạm dừng')
      assert.ok(r.progress.some(p => p.includes('Nhóm này không cho đăng bài ẩn danh')), r.progress.join('\n'))
      console.log(`  dòng lịch sử: ${r.rows[0][2]} | ghi chú data: ${r.inputs[0][1]}`)
      console.log(`  tiến trình: ${r.progress.filter(p => p.includes('ẩn danh')).slice(0, 1).join(' | ')}`)
    })

    await check('V616: nhóm cho đăng ẩn danh → bấm công tắc, bấm OK, rồi mới gõ và bấm Đăng; không comment, không chia sẻ kèm dù chiến dịch còn lưu bật', async () => {
      const r = await v616Run({ extra: { groupPostAnonymous: true, enableComment: true, commentCount: 2, commentType: 'all',
        enableGroupPostShareToJoinedGroups: true }, anon: { state: 'off', needsOk: true } })
      const order = r.clicks.filter(c => [SWITCH, OK_BUTTON, ELEMENTS.fb_post_button].includes(c))
      assert.deepEqual(order, [SWITCH, OK_BUTTON, ELEMENTS.fb_post_button])
      assert.equal(r.clicks.filter(c => c === ELEMENTS.fb_comment_box).length, 0)
      assert.deepEqual(r.rows.map(x => x.slice(0, 2)), [['fb_post_group', 'thành công']])
      assert.deepEqual(r.inputs.map(x => x[0]), ['hoàn thành'])
      assert.equal(r.vars.groupPostAnonymous, true)
      assert.equal(r.vars.enableComment, false)
      assert.deepEqual(r.vars.commentIterations, [])
      assert.equal(r.vars.enableGroupPostShareToJoinedGroups, false)
      assert.equal(r.quota, 1)
    })

    await check('V616: chiến dịch không bật ẩn danh chạy workflow mới như trước (không bấm công tắc, vẫn comment 2 lượt)', async () => {
      const r = await v616Run({ extra: { enableComment: true, commentCount: 2, commentType: 'all' }, anon: { state: 'off', needsOk: true } })
      assert.equal(r.clicks.filter(c => c === SWITCH || c === OK_BUTTON).length, 0)
      assert.deepEqual(r.rows.map(x => x.slice(0, 2)), [['fb_post_group', 'thành công'], ['fb_comment', 'thành công'], ['fb_comment', 'thành công']])
      assert.equal(r.vars.groupPostAnonymous, false)
    })

    await check('V616: bấm công tắc mà Facebook không bật → không bấm Đăng; lỗi như block khác (SYS99), không đăng bằng tên thật', async () => {
      const r = await v616Run({ extra: { groupPostAnonymous: true }, anon: { state: 'off', stuck: true } })
      assert.equal(r.clicks.filter(c => c === ELEMENTS.fb_post_button).length, 0)
      assert.ok(r.clicks.includes(SWITCH))
      assert.equal(r.out.length, 1, JSON.stringify(r.out))
      assert.equal(r.out[0][2], 'err_undefined')
      // SYS99 ghi câu chung của chính sách (như mọi block lỗi khác); câu của block nằm trong tín hiệu (signal.message).
      assert.deepEqual(r.rows, [['fb_post_group', 'lỗi', 'Có lỗi xảy ra (SYS99)']])
      assert.deepEqual(r.inputs.map(x => x[0]), ['hoàn thành'])
      assert.equal(r.streak, 1)
      assert.equal(r.quota, 0)
      console.log(`  kết quả: ${JSON.stringify(r.out[0])} | data: ${JSON.stringify(r.inputs[0])} | chuỗi lỗi: ${r.streak}`)
    })

    // V617 (anh chốt 21/11/2026): có công tắc mà không bật được thì block bản V617 trả FB52 (không ném lỗi): ghi thất bại, data về hàng đợi,
    // không tính lượt, cộng chuỗi; 4 data liền thì tạm dừng chiến dịch theo ngưỡng chung.
    await db.query(`BEGIN;\n${V617.CODES_POLICIES_SQL}\nCOMMIT;`)
    await check('V617: không bật được công tắc → FB52: dòng "thất bại" kèm câu, không bấm Đăng, data về hàng đợi, không tính lượt, chuỗi lỗi +1, có ảnh lỗi', async () => {
      globalThis.__fbTest.blocks.set(ANON_BLOCK.id, { ...ANON_BLOCK, code: V617.NEW_CODE, configSchema: [], defaultConfig: {}, isBuiltin: false })
      try {
        const r = await v616Run({ extra: { groupPostAnonymous: true }, anon: { state: 'off', stuck: true }, targets: 4 })
        console.log(`  kết quả: ${JSON.stringify(r.out.slice(0, 2))} | dòng: ${JSON.stringify(r.rows[0])} | data: ${JSON.stringify(r.inputs)} | chuỗi: ${r.streak} | chiến dịch: ${JSON.stringify(r.campaign)}`)
        assert.ok(r.out.length >= 4, JSON.stringify(r.out))
        assert.ok(r.out.every(o => o[0] === 'fb_post_group' && o[1] === 'before_send' && o[2] === V617.FB52.code), JSON.stringify(r.out))
        assert.equal(r.clicks.filter(c => c === ELEMENTS.fb_post_button).length, 0)
        assert.deepEqual(r.rows[0].slice(0, 2), ['fb_post_group', 'thất bại'])
        assert.match(r.rows[0][2], /Không bật được chế độ đăng bài ẩn danh/)
        assert.ok(r.inputs.every(([status]) => status === 'chờ xử lý'), JSON.stringify(r.inputs))
        assert.equal(r.quota, 0)
        assert.equal(r.campaign.status, 'tạm dừng', 'dừng sau 4 data liền')
        assert.ok(r.progress.some(p => p.includes('Không bật được chế độ đăng bài ẩn danh')), r.progress.join('\n'))
        // Block trả ok: false nên engine chụp ảnh lỗi (mã ảnh trong tín hiệu) để biết Facebook đổi gì.
        const shots = (await db.query(`SELECT signal->>'screenshotId' AS s FROM public.auto_engine_outcomes WHERE campaign_id = $1 AND error_code = $2`,
          [r.campaignId, V617.FB52.code])).rows.map(x => x.s)
        assert.ok(shots.length > 0 && shots.every(Boolean), JSON.stringify(shots))
      } finally {
        globalThis.__fbTest.blocks.set(ANON_BLOCK.id, { ...ANON_BLOCK, configSchema: [], defaultConfig: {}, isBuiltin: false })
      }
    })

    // V659 (anh chốt 26/11/2026, câu 6282 / 6281 / 3590 / 638 / 633 / 3484 của bộ kiểm lỗi): lỗi mạng / proxy khi mở trang Facebook. DB thử
    // không giống production từng dòng nên nạp phần dữ liệu của migration (V659.coreSql, nguyên văn) và vá đúng đoạn report_v1 như migration.
    // DB thử dựng như production 18/11: thêm hai cột chính sách V571 (kiểu như production) để chép dòng UNK01 cho NET04 như migration.
    await db.query(`ALTER TABLE public.auto_outcome_policies ADD COLUMN IF NOT EXISTS target_check_enabled boolean,
      ADD COLUMN IF NOT EXISTS target_check_days integer, ADD COLUMN IF NOT EXISTS streak_after_delivery text`)
    await db.query(`BEGIN; ${V659.coreSql}
${V659.reportPatchSql(V659.REPORT_OLD, V659.REPORT_NEW, null, null, 'v659')}
COMMIT;`)
    const lockRows = async accountId => (await db.query(`SELECT action_code, date_enable, disabled_error_code FROM public.auto_account_action_status
      WHERE account_id = $1 AND is_disable AND date_enable > now() ORDER BY action_code`, [accountId])).rows
    const unlock = accountId => db.query(`UPDATE public.auto_account_action_status SET is_disable = false, date_enable = now() - interval '1 second'
      WHERE account_id = $1`, [accountId])
    const campaignRow = id => one('SELECT status, note FROM public.auto_campaigns WHERE id = $1', [id])
    const block27 = globalThis.__fbTest.blocks.get(27)
    const withNavigate = () => globalThis.__fbTest.blocks.set(27, { ...block27, code: `await page.navigate('https://www.facebook.com/groups/g1/')\n${block27.code}` })

    await check('V659: mở trang nhóm lỗi ERR_CONNECTION_TIMED_OUT → NET01: data về hàng đợi, khoá mọi thao tác Facebook của tài khoản 5 phút, dòng "⚠️ … Kết nối mạng bị gián đoạn, tạm ngưng tài khoản tới …", chiến dịch không dừng, lượt sau chờ hết khoá', async () => {
      withNavigate()
      try {
        const entry = await makeCampaign()
        const { page: fake } = await run(entry, { navigateError: 'ERR_CONNECTION_TIMED_OUT (-118)' })
        const out = await outcomes(entry.campaign.id)
        assert.deepEqual(out.map(o => [o.action_code, o.phase, o.error_code]), [['fb_post_group', 'before_send', 'err_network_offline']], JSON.stringify(out))
        assert.equal(fake.clicks.length, 0)
        assert.equal((await inputs(entry.campaign.id))[0].status, 'chờ xử lý')
        const locks = await lockRows(entry.account.id)
        assert.ok(['fb_post_group', 'fb_comment', 'fb_add_friend'].every(code => locks.some(l => l.action_code === code)), JSON.stringify(locks))
        assert.ok(locks.every(l => l.disabled_error_code === 'err_network_offline'), JSON.stringify(locks))
        const minutes = (new Date(locks[0].date_enable).getTime() - Date.now()) / 60_000
        assert.ok(minutes > 4 && minutes <= 5.1, String(minutes))
        const line = progress.find(p => p.includes('(NET01)'))
        assert.match(String(line), /^⚠️ .+"Nhóm 1": Kết nối mạng bị gián đoạn, tạm ngưng tài khoản tới \d{2}:\d{2} \d{2}\/\d{2} \(NET01\)$/u, progress.join('\n'))
        assert.notEqual((await campaignRow(entry.campaign.id)).status, 'tạm dừng')
        // Còn khoá: lượt sau không mở trang, không thêm kết quả.
        const again = await run(entry, { navigateError: 'ERR_CONNECTION_TIMED_OUT (-118)' })
        assert.equal((await outcomes(entry.campaign.id)).length, 1, JSON.stringify(again.result))
        assert.equal(again.result.reason, 'wait', JSON.stringify(again.result))
        const waiting = await campaignRow(entry.campaign.id)
        assert.equal(waiting.status, 'chờ xử lý')
        assert.match(String(waiting.note), /^⏳ Kết nối mạng bị gián đoạn, chạy tiếp lúc \d{2}:\d{2} \d{2}\/\d{2} \(NET01\)$/u)
      } finally {
        globalThis.__fbTest.blocks.set(27, block27)
      }
    })

    await check('V659: lỗi proxy (ERR_PROXY_CONNECTION_FAILED) 4 lần liền → NET02, data về hàng đợi; lần thứ 4 tạm dừng chiến dịch, câu dừng nối "Kiểm tra lại proxy của tài khoản rồi bấm Tiếp tục chiến dịch."', async () => {
      withNavigate()
      try {
        const entry = await makeCampaign({ targets: 4 })
        for (let i = 0; i < 4; i++) {
          await unlock(entry.account.id)
          await run(entry, { navigateError: 'ERR_PROXY_CONNECTION_FAILED (-130)' })
          if (i < 3) assert.notEqual((await campaignRow(entry.campaign.id)).status, 'tạm dừng', `lần ${i + 1}`)
        }
        const out = await outcomes(entry.campaign.id)
        assert.deepEqual(out.map(o => o.error_code), Array(4).fill('err_proxy_failed'), JSON.stringify(out))
        const camp = await campaignRow(entry.campaign.id)
        assert.equal(camp.status, 'tạm dừng')
        assert.match(String(camp.note), /^Dừng sau 4 data lỗi\/thất bại liên tiếp \(ngưỡng 4\): Proxy của tài khoản không kết nối được, tạm ngưng tài khoản tới \d{2}:\d{2} \d{2}\/\d{2} \(NET02\)\. Kiểm tra lại proxy của tài khoản rồi bấm Tiếp tục chiến dịch\.$/u)
        assert.ok((await inputs(entry.campaign.id)).every(i => i.status === 'chờ xử lý'), JSON.stringify(await inputs(entry.campaign.id)))
        assert.ok(progress.some(p => /^⚠️ .+: Proxy của tài khoản không kết nối được, tạm ngưng tài khoản tới .+ \(NET02\)$/u.test(p)), progress.join('\n'))
      } finally {
        globalThis.__fbTest.blocks.set(27, block27)
      }
    })

    // V687: tệp của chiến dịch không tải được từ kho vì mạng → thử lại như NET01, 4 lần không được mới dừng bằng câu CFG01. DB thử không giống
    // production từng dòng nên nạp phần dữ liệu + hàm phân loại nguyên văn và vá đúng đoạn câu dừng của report_v1, xong trả lại thân cũ.
    await check('V687: đăng nhóm không tải được ảnh từ kho (fetch failed thật) → NET01, data về hàng đợi, khoá 5 phút, lượt sau chờ; lần thứ 4 tạm dừng với câu chọn lại ảnh; kho có lại thì đăng được', async () => {
      const fnDef = async sig => (await one(`SELECT pg_get_functiondef($1::regprocedure) AS d`, [sig])).d
      const before = [await fnDef(V687.SIG), await fnDef(V687.REPORT_SIG)]
      assert.equal(before[1].split("        || coalesce(v_note, 'Lỗi không xác định')").length, 2)
      const insertError = V687.migration.slice(V687.migration.indexOf('INSERT INTO public.auto_error'), V687.migration.indexOf('CREATE OR REPLACE FUNCTION'))
      await db.query(insertError)
      await db.query(V687.NEW)
      await db.query(before[1].replace("        || coalesce(v_note, 'Lỗi không xác định')", () => V687.REPORT_TO.replace(/;\s*$/, '')))
      const http = require('node:http')
      let up = false, hits = 0
      const server = http.createServer((req, res) => { hits++; if (!up) return req.socket.destroy(); res.writeHead(200, { 'content-type': 'image/jpeg' }); res.end(Buffer.from('ffd8ffe000104a46494600ffd9', 'hex')) })
      await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
      const images = [{ name: 'anh.jpg', cloudUrl: `http://127.0.0.1:${server.address().port}/anh.jpg` }]
      try {
        const entry = await makeCampaign({ targets: 2 })
        await db.query('UPDATE public.auto_campaigns SET images = $2 WHERE id = $1', [entry.campaign.id, JSON.stringify(images)])
        const go = async () => run({ ...entry, campaign: await facade.getCampaign(entry.campaign.id) })
        for (let i = 1; i <= 4; i++) {
          progress.length = 0
          const { page: fake } = await go()
          assert.equal(fake.clicks.length, 0, 'không bấm gì')
          assert.deepEqual((await outcomes(entry.campaign.id)).map(o => [o.error_code, o.phase]), Array(i).fill([V687.RETRY, 'before_send']))
          assert.ok((await inputs(entry.campaign.id)).every(r => r.status === 'chờ xử lý'))
          assert.equal((await details(entry.campaign.id)).length, 0)
          assert.ok(progress.some(p => /^⚠️ .+"Nhóm 1": Kết nối mạng bị gián đoạn, tạm ngưng tài khoản tới \d{2}:\d{2} \d{2}\/\d{2} \(NET01\)$/u.test(p)), progress.join('\n'))
          const locks = await lockRows(entry.account.id)
          assert.ok(['fb_post_group', 'fb_comment', 'fb_add_friend'].every(code => locks.some(l => l.action_code === code)), JSON.stringify(locks))
          const camp = await campaignRow(entry.campaign.id)
          if (i < 4) {
            assert.notEqual(camp.status, 'tạm dừng', `lần ${i}`)
            assert.ok(!progress.some(p => /CFG01|⏸/.test(p)), progress.join('\n'))
            const again = await go()
            assert.equal(again.result.reason, 'wait', JSON.stringify(again.result))
            assert.match(String((await campaignRow(entry.campaign.id)).note), /^⏳ Kết nối mạng bị gián đoạn, chạy tiếp lúc .+ \(NET01\)$/u)
          } else {
            assert.equal(camp.status, 'tạm dừng')
            assert.equal(camp.note, 'Dừng sau 4 data lỗi/thất bại liên tiếp (ngưỡng 4): Không tải được ảnh, video hoặc tệp của chiến dịch (CFG01). Mở chiến dịch, chọn lại ảnh, video hoặc tệp rồi bấm Tiếp tục chiến dịch.')
            assert.ok(progress.includes('⏸ Chiến dịch "Đăng nhóm Desktop" đã được tạm dừng.'), progress.join('\n'))
          }
          await unlock(entry.account.id)
        }
        assert.equal(hits, 4, 'mỗi lượt tải một lần')
        up = true
        await db.query(`UPDATE public.auto_campaigns SET status = 'chờ xử lý', note = NULL WHERE id = $1`, [entry.campaign.id])
        const { page: fake } = await go()
        assert.ok(fake.clicks.length > 0, 'kho có lại: bấm đăng')
        assert.ok((await inputs(entry.campaign.id)).every(r => r.status === 'hoàn thành'), JSON.stringify(await inputs(entry.campaign.id)))
        assert.equal(hits, 4 + 2, 'mỗi data tải lại ảnh một lần')
      } finally {
        server.close()
        await db.query(before[0]); await db.query(before[1])
        await db.query(`DELETE FROM public.auto_outcome_policies WHERE source = 'v687'`)
      }
    })

    // V689: app đọc block hỏng. Luật của migration nạp nguyên văn vào DB thử (cho bản app chưa có bản sửa), xong xoá.
    await db.query(V689.migration.slice(V689.migration.indexOf('INSERT INTO public.auto_outcome_signal_rules'), V689.migration.indexOf('DO $post$')))
    const net01Line = /^⚠️ .+"Nhóm 1": Kết nối mạng bị gián đoạn, tạm ngưng tài khoản tới \d{2}:\d{2} \d{2}\/\d{2} \(NET01\)$/u
    await check('V689 (app mới): không đọc được block của bước sau cú Đăng → báo NET01 trước khi chạy bước nào, không bấm gì, data về hàng đợi; 4 lần liền mới dừng; đọc được lại thì đăng một lần', async () => {
      const entry = await makeCampaign({ targets: 2 })
      try {
        globalThis.__fbTest.blockReadError = id => id === 2833
        for (let i = 1; i <= 4; i++) {
          const { page: fake } = await run(entry)
          assert.equal(fake.clicks.length, 0, 'chưa bấm gì')
          const out = await outcomes(entry.campaign.id)
          assert.deepEqual(out.map(o => [o.error_code, o.phase, o.signal.message]), Array(i).fill(['err_network_offline', 'before_send', 'Không đọc được block 2833: TypeError: fetch failed']))
          assert.equal((await details(entry.campaign.id)).length, 0)
          assert.ok((await inputs(entry.campaign.id)).every(r => r.status === 'chờ xử lý'))
          assert.equal((await marks(entry.campaign.id)).length, 0, 'không ghi dấu gửi')
          assert.ok(progress.some(p => net01Line.test(p)) && !progress.some(p => /SYS99|Có lỗi xảy ra/.test(p)), progress.join('\n'))
          assert.equal((await campaignRow(entry.campaign.id)).status === 'tạm dừng', i === 4, `lần ${i}`)
          await unlock(entry.account.id)
        }
        assert.match(String((await campaignRow(entry.campaign.id)).note), /^Dừng sau 4 data lỗi\/thất bại liên tiếp \(ngưỡng 4\): Kết nối mạng bị gián đoạn/u)
        globalThis.__fbTest.blockReadError = null
        await db.query(`UPDATE public.auto_campaigns SET status = 'chờ xử lý', note = NULL WHERE id = $1`, [entry.campaign.id])
        await run(entry)
        const posts = (await details(entry.campaign.id)).filter(d => d.action_code === 'fb_post_group')
        assert.deepEqual([posts.length, new Set(posts.map(d => d.input_data_id)).size, posts.every(d => d.status === 'thành công')], [2, 2, true], 'mỗi nhóm một bài')
        assert.ok((await inputs(entry.campaign.id)).every(r => r.status === 'hoàn thành'))
      } finally { globalThis.__fbTest.blockReadError = null }
    })

    await check('V689 (app mới): đọc block hỏng một nhịp rồi được → đọc lại, chạy bình thường, không báo lỗi; thoát app giữa lúc chờ đọc lại → RUN01, data về hàng đợi', async () => {
      const entry = await makeCampaign()
      try {
        let left = 1
        globalThis.__fbTest.blockReadError = id => id === 30 && left-- > 0
        await run(entry)
        assert.deepEqual((await inputs(entry.campaign.id)).map(r => r.status), ['hoàn thành'])
        assert.ok((await outcomes(entry.campaign.id)).every(o => o.ok), JSON.stringify(await outcomes(entry.campaign.id)))
        const second = await makeCampaign()
        globalThis.__fbTest.blockReadError = id => id === 30
        const timer = setTimeout(() => { for (const abort of scheduler.activeV2Aborts.values()) abort.abort() }, 400)
        try { await run(second) } finally { clearTimeout(timer) }
        const out = await outcomes(second.campaign.id)
        assert.deepEqual(out.map(o => [o.error_code, o.phase]), [['err_engine_cancelled', 'before_send']], JSON.stringify(out))
        assert.equal((await inputs(second.campaign.id))[0].status, 'chờ xử lý')
        assert.notEqual((await campaignRow(second.campaign.id)).status, 'tạm dừng')
      } finally { globalThis.__fbTest.blockReadError = null }
    })

    await check('V689 (app chưa cập nhật): "Block không tìm thấy" trước cú Đăng → NET01, data về hàng đợi; sau cú Đăng → data đóng, không đăng lại', async () => {
      const blocks = globalThis.__fbTest.blocks
      const originals = new Map([27, 2833].map(id => [id, blocks.get(id)]))
      const missing = id => blocks.set(id, { ...originals.get(id), code: `throw new Error('Block không tìm thấy: blockId=${id} blockName="${originals.get(id).name}"')` })
      try {
        missing(27)
        const entry = await makeCampaign()
        const { page: fake } = await run(entry)
        assert.equal(fake.clicks.length, 0)
        assert.deepEqual((await outcomes(entry.campaign.id)).map(o => [o.action_code, o.phase, o.error_code]), [['fb_post_group', 'before_send', 'err_network_offline']])
        assert.equal((await inputs(entry.campaign.id))[0].status, 'chờ xử lý')
        assert.equal((await details(entry.campaign.id)).length, 0, 'không ghi dòng "Có lỗi xảy ra"')
        assert.ok(progress.some(p => net01Line.test(p)), progress.join('\n'))
        blocks.set(27, originals.get(27))

        missing(2833)
        const posted = await makeCampaign()
        const first = await run(posted)
        assert.ok(first.page.clicks.length > 0)
        const out = await outcomes(posted.campaign.id)
        assert.ok(out.some(o => o.ok && o.action_code === 'fb_post_group' && o.delivery_state === 'delivered'), JSON.stringify(out))
        assert.ok(out.some(o => !o.ok && o.error_code === 'err_network_offline'), JSON.stringify(out))
        assert.equal((await inputs(posted.campaign.id))[0].status, 'hoàn thành', 'đã đăng thì không trả về hàng đợi')
        await unlock(posted.account.id)
        blocks.set(2833, originals.get(2833))
        await run(posted)
        assert.equal((await details(posted.campaign.id)).filter(d => d.action_code === 'fb_post_group' && d.status === 'thành công').length, 1, 'không đăng lại')
      } finally { for (const [id, block] of originals) blocks.set(id, block) }
    })
    await check('V689 (app mới): đăng trang cá nhân (lượt theo lịch, không data), lướt newsfeed, tìm data: không đọc được block → không làm gì, không để lượt mở, đọc được lại thì chạy một lần', async () => {
      const openRuns = async id => (await one(`SELECT count(*)::int AS n FROM public.auto_engine_target_runs WHERE campaign_id = $1 AND completed_at IS NULL`, [id])).n
      const leases = async id => (await one('SELECT count(*)::int AS n FROM public.auto_engine_leases WHERE account_id = $1', [id])).n
      const cases = [
        { actionId: 'facebook_timeline_post', targets: 0, extra: { enableComment: false }, code: 'fb_post_my_profile', rows: 1 },
        { actionId: 'facebook_newsfeed_interaction', targets: 0, code: '', rows: 0,
          extra: { enablePostLike: false, newsfeedLikeLimit: 0, enableComment: false, newsfeedCommentLimit: 0, newsfeedTimeMinutes: 1 } },
        { actionId: 'facebook_find_data_group', targets: 1, extra: { isFindUid: true, isFindInPost: true }, code: '', rows: 1 }
      ]
      for (const c of cases) {
        const entry = await makeCampaign({ targets: c.targets, actionId: c.actionId, extra: c.extra })
        try {
          globalThis.__fbTest.blockReadError = () => true
          const { page: fake } = await run(entry)
          assert.equal(fake.clicks.length, 0, c.actionId)
          assert.deepEqual((await outcomes(entry.campaign.id)).map(o => [o.action_code, o.error_code, o.phase]), [[c.code, 'err_network_offline', 'before_send']], c.actionId)
          assert.equal((await details(entry.campaign.id)).length, 0, c.actionId)
          assert.deepEqual([await openRuns(entry.campaign.id), await leases(entry.account.id)], [0, 0], `${c.actionId}: không để lượt / lease mở`)
          const row = await campaignRow(entry.campaign.id)
          assert.equal(row.status, 'chờ xử lý', `${c.actionId}: ${JSON.stringify(row)}`)
          assert.ok((await inputs(entry.campaign.id)).every(r => r.status === 'chờ xử lý'), c.actionId)
        } finally { globalThis.__fbTest.blockReadError = null }
        await unlock(entry.account.id)
        await db.query(`UPDATE public.auto_campaigns SET schedule = now() - interval '1 minute' WHERE id = $1 AND schedule > now()`, [entry.campaign.id])
        await run({ ...entry, campaign: await facade.getCampaign(entry.campaign.id) })
        assert.equal((await details(entry.campaign.id)).length, c.rows, `${c.actionId}: ${progress.join(' / ')}`)
        assert.equal((await campaignRow(entry.campaign.id)).status, 'hoàn thành', c.actionId)
      }
    })

    await check('V689 (app mới): đăng nhóm kèm chia sẻ mà không đọc được block → không nhận nhóm chia sẻ nào; đọc được lại thì mỗi nhóm một bài', async () => {
      const entry = await makeCampaign({ targets: 4, extra: { enableGroupPostShareToJoinedGroups: true } })
      try {
        globalThis.__fbTest.blockReadError = id => id === 2833
        await run(entry)
        assert.deepEqual((await inputs(entry.campaign.id)).map(r => r.status), Array(4).fill('chờ xử lý'))
        const opened = await one('SELECT count(*)::int AS n, count(*) FILTER (WHERE completed_at IS NULL)::int AS open FROM public.auto_engine_target_runs WHERE campaign_id = $1', [entry.campaign.id])
        assert.deepEqual([opened.n, opened.open], [1, 0], 'chỉ lượt của data chính, đã chốt')
      } finally { globalThis.__fbTest.blockReadError = null }
      await unlock(entry.account.id)
      await run(entry)
      assert.deepEqual((await inputs(entry.campaign.id)).map(r => r.status), Array(4).fill('hoàn thành'))
      const posts = (await details(entry.campaign.id)).filter(d => d.action_code === 'fb_post_group' && d.status === 'thành công')
      assert.deepEqual([posts.length, new Set(posts.map(d => d.input_data_id)).size], [4, 4])
    })

    await check('V689 (app chưa cập nhật): tham gia nhóm xong mới thiếu block → data chạy lại, lần sau nhận ra đã tham gia (không bấm gì) rồi đóng', async () => {
      const t = globalThis.__fbTest, JOIN = JOIN_BLOCK_ID, AFTER = JOIN_AFTER_BLOCK_ID
      const b = (id, name, code) => t.blocks.set(id, { id, name, code, configSchema: [], defaultConfig: {}, isBuiltin: false })
      // Như block 2911 production: không còn nút Tham gia thì trả already_joined, không bấm.
      b(JOIN, 'fb_join_group_test', `const joined = await page.evaluate('joined')
if (joined) return { ok: true, joinOutcome: 'already_joined', statusCode: 21, message: 'Đã tham gia group', targetName: 'Nhóm 1' }
await page.click('JOIN_BUTTON')
return { ok: true, joinOutcome: 'joined', statusCode: 20, message: 'Đã tham gia', targetName: 'Nhóm 1' }`)
      const missing = `throw new Error('Block không tìm thấy: blockId=${AFTER} blockName="fb_campaign_page_identity_state"')`
      b(AFTER, 'after_test', missing)
      t.workflows.set(JOIN_WORKFLOW_ID, { id: JOIN_WORKFLOW_ID, name: '[engine] Tham gia nhóm thử', defaultVariables: {}, edges: [{ id: 'j', source: 'join_group', target: 'page_identity_capture_result' }],
        nodes: [{ id: 'join_group', blockId: JOIN, blockName: 'fb_join_group', config: {} }, { id: 'page_identity_capture_result', blockId: AFTER, blockName: 'fb_campaign_page_identity_state', config: {} }] })
      const entry = await makeCampaign({ actionId: 'facebook_join_group', targets: 1 })
      assert.deepEqual(scheduler.engineRunner.support(entry.account, entry.campaign), { ok: true })
      const first = await run(entry, { joined: false })
      assert.equal(first.page.clicks.length, 1)
      assert.deepEqual((await outcomes(entry.campaign.id)).map(o => [o.action_code, o.ok, o.error_code]).sort(), [['fb_join_group', false, 'err_network_offline'], ['fb_join_group', true, null]])
      assert.equal((await inputs(entry.campaign.id))[0].status, 'chờ xử lý')
      await unlock(entry.account.id)
      b(AFTER, 'after_test', 'return { ok: true }')
      const second = await run(entry, { joined: true })
      assert.equal(second.page.clicks.length, 0, 'lần sau không bấm gì')
      assert.equal((await inputs(entry.campaign.id))[0].status, 'hoàn thành')
      console.log('     lịch sử khách thấy: ' + (await details(entry.campaign.id)).map(d => `${d.status}: ${d.log}`).join(' | '))
    })
    await db.query(`DELETE FROM public.auto_outcome_signal_rules WHERE source = 'v689'`)

    // V690: lấy câu nội dung (aka_agent_engine_take_content_index_v1) hỏng vì mạng. RPC thật của client giả bị thay bằng lỗi như supabase-js khi mất mạng.
    await db.query(V690.migration.slice(V690.migration.indexOf('INSERT INTO public.auto_outcome_signal_rules'), V690.migration.indexOf('UPDATE public.auto_blocks')))
    const takes = { count: 0, fail: () => false }
    const realRpc = globalThis.__fbTest.client.rpc
    globalThis.__fbTest.client.rpc = (name, args) => {
      if (name !== 'aka_agent_engine_take_content_index_v1') return realRpc(name, args)
      takes.count += 1
      if (!takes.fail(takes.count)) return realRpc(name, args)
      const failed = Promise.resolve({ data: null, error: { message: 'TypeError: fetch failed', details: '', hint: '', code: '' }, status: 0 })
      return { abortSignal: () => failed, then: (x, y) => failed.then(x, y) }
    }
    const withRotation = async (actionId, options = {}) => {
      const entry = await makeCampaign({ actionId, ...options })
      await db.query(`UPDATE public.auto_campaigns SET content = 'Câu một|Câu hai|Câu ba' WHERE id = $1`, [entry.campaign.id])
      takes.count = 0
      return { ...entry, campaign: await facade.getCampaign(entry.campaign.id) }
    }
    const contentWorkflow = async fn => {
      const t = globalThis.__fbTest, plain = t.workflows.get(WORKFLOW_ID), type = t.blocks.get(28)
      t.workflows.set(WORKFLOW_ID, { ...workflow(), defaultVariables: { campaignContentPreparationVersion: 1 } })
      t.blocks.set(28, { ...type, code: `const prepared = await helpers.prepareCampaignContent({})
await page.type(await helpers.element('fb_composer_editor'), prepared.content); return { typed: true, content: prepared.content }` })
      try { await fn() } finally { takes.fail = () => false; t.workflows.set(WORKFLOW_ID, plain); t.blocks.set(28, type) }
    }
    const postButton = () => ELEMENTS.fb_post_button
    await check('V690 (app mới): đăng nhóm, lấy câu hỏng một nhịp rồi được → lấy lại, đăng một bài, không báo lỗi', () => contentWorkflow(async () => {
      const entry = await withRotation('facebook_group_post')
      takes.fail = n => n === 1
      await run(entry)
      assert.equal(takes.count, 2)
      assert.ok((await outcomes(entry.campaign.id)).every(o => o.ok), JSON.stringify(await outcomes(entry.campaign.id)))
      assert.deepEqual((await inputs(entry.campaign.id)).map(r => r.status), ['hoàn thành'])
    }))
    await check('V690 (app mới): DB đã ghi vị trí câu nhưng câu trả lời bị mất → lấy lại, vẫn đăng đúng một bài (chỉ lệch một câu xoay vòng)', () => contentWorkflow(async () => {
      const entry = await withRotation('facebook_group_post')
      const rpc = globalThis.__fbTest.client.rpc
      let lost = 0
      globalThis.__fbTest.client.rpc = (name, args) => {
        if (name !== 'aka_agent_engine_take_content_index_v1' || lost++ > 0) return rpc(name, args)
        const failed = (async () => { const r = await rpc(name, args); assert.equal(r.data?.ok, true); return { data: null, error: { message: 'TypeError: fetch failed', code: '' }, status: 0 } })()
        return { abortSignal: () => failed, then: (x, y) => failed.then(x, y) }
      }
      try { await run(entry) } finally { globalThis.__fbTest.client.rpc = rpc }
      assert.equal(lost, 2)
      const posts = (await details(entry.campaign.id)).filter(d => d.action_code === 'fb_post_group')
      assert.deepEqual(posts.map(d => d.status), ['thành công'])
      assert.deepEqual((await one('SELECT content_rotation_indexes AS r FROM public.auto_campaigns WHERE id = $1', [entry.campaign.id])).r, { fb_post_group: 1 }, 'con trỏ chiến dịch chỉ tiến một bước')
    }))
    await check('V690: đăng nhóm, lấy câu hỏng hẳn → NET01 trước cú Đăng, data về hàng đợi, không ghi dấu; 4 lần liền mới dừng; có mạng lại thì mỗi nhóm một bài', () => contentWorkflow(async () => {
      const entry = await withRotation('facebook_group_post', { targets: 2 })
      takes.fail = () => true
      for (let i = 1; i <= 4; i++) {
        takes.count = 0
        const { page: fake } = await run(entry)
        assert.equal(takes.count, 3, 'lấy lại 2 lần')
        assert.ok(!fake.clicks.includes(postButton()), 'chưa bấm Đăng')
        const out = await outcomes(entry.campaign.id)
        assert.deepEqual(out.map(o => [o.error_code, o.phase]), Array(i).fill(['err_network_offline', 'before_send']), JSON.stringify(out))
        assert.equal((await details(entry.campaign.id)).length, 0)
        assert.equal((await marks(entry.campaign.id)).length, 0)
        assert.ok((await inputs(entry.campaign.id)).every(r => r.status === 'chờ xử lý'))
        assert.ok(!progress.some(p => /SYS99|Có lỗi xảy ra|take_content_index/.test(p)), progress.join('\n'))
        assert.equal((await campaignRow(entry.campaign.id)).status === 'tạm dừng', i === 4, `lần ${i}`)
        await unlock(entry.account.id)
      }
      takes.fail = () => false
      await db.query(`UPDATE public.auto_campaigns SET status = 'chờ xử lý', note = NULL WHERE id = $1`, [entry.campaign.id])
      await run(entry)
      const posts = (await details(entry.campaign.id)).filter(d => d.action_code === 'fb_post_group')
      assert.deepEqual([posts.length, new Set(posts.map(d => d.input_data_id)).size, posts.every(d => d.status === 'thành công')], [2, 2, true])
    }))
    await check('V690: thoát app giữa lúc chờ lấy lại câu → RUN01, data về hàng đợi, không dừng chiến dịch', () => contentWorkflow(async () => {
      const entry = await withRotation('facebook_group_post')
      takes.fail = () => true
      const timer = setTimeout(() => scheduler.engineRunner.abortAll(), 400)
      const started = Date.now()
      try { await run(entry) } finally { clearTimeout(timer) }
      assert.ok(Date.now() - started < 3_000, 'không chờ hết các lần lấy lại')
      assert.equal(takes.count, 1)
      assert.ok((await outcomes(entry.campaign.id)).every(o => o.error_code === 'err_engine_cancelled'), JSON.stringify(await outcomes(entry.campaign.id)))
      assert.equal((await details(entry.campaign.id)).length, 0)
      assert.equal((await inputs(entry.campaign.id))[0].status, 'chờ xử lý')
      assert.notEqual((await campaignRow(entry.campaign.id)).status, 'tạm dừng')
    }))
    // Đã đăng xong rồi mới hỏng ở bước lấy câu bình luận: không đăng lại bài.
    for (const failAt of [1, 2]) {
      await check(`V690: đăng nhóm xong, lấy câu bình luận thứ ${failAt} hỏng hẳn → data đóng, không đăng lại, không dừng chiến dịch`, async () => {
        const t = globalThis.__fbTest, plain = t.workflows.get(WORKFLOW_ID)
        const wf = workflow()
        t.workflows.set(WORKFLOW_ID, { ...wf, defaultVariables: { campaignContentPreparationVersion: 1 },
          nodes: wf.nodes.map(n => n.id === 'comment' ? { ...n, blockId: COMMENT2_BLOCK_ID } : n) })
        t.blocks.set(COMMENT2_BLOCK_ID, { id: COMMENT2_BLOCK_ID, name: 'fb_comment_at_position', configSchema: [], defaultConfig: {}, isBuiltin: false,
          code: `const prepared = await helpers.prepareCampaignContent({ kind: 'comment', actionCode: 'fb_comment' })
await page.click(await helpers.element('fb_comment_box'))
await page.press('Enter')
return { commented: true, position: vars.loopIndex + 1, text: prepared.content }` })
        const rpc = t.client.rpc
        let ok = 0
        t.client.rpc = (name, args) => {
          if (name !== 'aka_agent_engine_take_content_index_v1' || args.p_action_code !== 'fb_comment') return rpc(name, args)
          if (ok < failAt - 1) { ok += 1; return rpc(name, args) }
          const failed = Promise.resolve({ data: null, error: { message: 'TypeError: fetch failed', code: '' }, status: 0 })
          return { abortSignal: () => failed, then: (x, y) => failed.then(x, y) }
        }
        try {
          const entry = await withRotation('facebook_group_post', { targets: 1, extra: { commentContent: 'Bình luận 1|Bình luận 2|Bình luận 3' } })
          const { page: first } = await run(entry)
          assert.equal(first.clicks.filter(c => c === postButton()).length, 1)
          const rows = await details(entry.campaign.id)
          assert.deepEqual(rows.filter(r => r.status === 'thành công').map(r => r.action_code), ['fb_post_group', ...Array(failAt - 1).fill('fb_comment')], JSON.stringify(rows))
          const bad = (await outcomes(entry.campaign.id)).filter(o => !o.ok)
          assert.deepEqual(bad.map(o => [o.action_code, o.error_code, o.phase]), [['fb_comment', 'err_network_offline', 'before_send']], JSON.stringify(bad))
          assert.deepEqual((await inputs(entry.campaign.id)).map(r => r.status), ['hoàn thành'], JSON.stringify(await inputs(entry.campaign.id)))
          assert.notEqual((await campaignRow(entry.campaign.id)).status, 'tạm dừng')
          await unlock(entry.account.id)
          t.client.rpc = rpc
          await db.query(`UPDATE public.auto_campaigns SET status = 'chờ xử lý' WHERE id = $1`, [entry.campaign.id])
          const { page: second } = await run(entry)
          assert.equal(second.clicks.filter(c => c === postButton()).length, 0, 'không đăng lại')
        } finally { t.client.rpc = rpc; t.workflows.set(WORKFLOW_ID, plain) }
      })
    }
    await check('V690: đăng trang cá nhân (lượt theo lịch, không data), lấy câu hỏng hẳn → chưa đăng, không để lượt mở; có mạng lại thì đăng một bài', async () => {
      const t = globalThis.__fbTest, plain = t.workflows.get(TIMELINE_WORKFLOW_ID), type = t.blocks.get(28)
      t.workflows.set(TIMELINE_WORKFLOW_ID, { ...timelineWorkflow(), defaultVariables: { campaignContentPreparationVersion: 1 } })
      t.blocks.set(28, { ...type, code: `const prepared = await helpers.prepareCampaignContent({}); await page.type(await helpers.element('fb_composer_editor'), prepared.content); return { typed: true }` })
      try {
        const entry = await withRotation('facebook_timeline_post', { targets: 0, extra: { enableComment: false } })
        takes.fail = () => true
        const { page: fake } = await run(entry)
        assert.ok(!fake.clicks.includes(postButton()))
        assert.ok((await outcomes(entry.campaign.id)).every(o => o.error_code === 'err_network_offline' && o.phase === 'before_send'), JSON.stringify(await outcomes(entry.campaign.id)))
        assert.equal((await one(`SELECT count(*)::int AS n FROM public.auto_engine_target_runs WHERE campaign_id = $1 AND completed_at IS NULL`, [entry.campaign.id])).n, 0)
        assert.equal((await details(entry.campaign.id)).length, 0)
        assert.notEqual((await campaignRow(entry.campaign.id)).status, 'tạm dừng')
        await unlock(entry.account.id)
        takes.fail = () => false
        await run({ ...entry, campaign: await facade.getCampaign(entry.campaign.id) })
        assert.deepEqual((await details(entry.campaign.id)).map(d => [d.action_code, d.status]), [['fb_post_my_profile', 'thành công']])
      } finally { takes.fail = () => false; t.workflows.set(TIMELINE_WORKFLOW_ID, plain); t.blocks.set(28, type) }
    })
    await check('V690: lướt newsfeed đã like rồi mới hỏng ở bước lấy câu bình luận → giữ lượt like, không làm lại, không dừng chiến dịch', async () => {
      const t = globalThis.__fbTest, plain = t.workflows.get(NEWSFEED_WORKFLOW_ID), browse = t.blocks.get(9650), type = t.blocks.get(28)
      t.workflows.set(NEWSFEED_WORKFLOW_ID, { ...newsfeedWorkflow(), defaultVariables: { campaignContentPreparationVersion: 1 }, edges: [{ id: 'n', source: 'browse', target: 'comment' }],
        nodes: [...newsfeedWorkflow().nodes, { id: 'comment', blockId: 28, blockName: 'fb_newsfeed_check_comment', config: {} }] })
      t.blocks.set(9650, { ...browse, code: `return { browsed: true, actionResult: { actionCode: 'fb_like_post', statusCode: 'campaign_detail_success', operationState: 'committed', message: 'Đã thích bài viết', data: {} } }` })
      t.blocks.set(28, { ...type, code: `const prepared = await helpers.prepareCampaignContent({ kind: 'newsfeed_comment', actionCode: 'fb_comment' }); return { ok: true, text: prepared.content }` })
      try {
        const entry = await withRotation('facebook_newsfeed_interaction', { targets: 0, extra: { enablePostLike: true, newsfeedLikeLimit: 3, enableComment: true, newsfeedCommentLimit: 2,
          newsfeedTimeMinutes: 1, newsfeedCommentContent: 'Hay|Tốt|Đẹp' } })
        takes.fail = () => true
        await run(entry)
        console.log('     newsfeed: ' + JSON.stringify((await outcomes(entry.campaign.id)).map(o => [o.action_code, o.ok, o.error_code, o.phase])) + ' | ' + JSON.stringify(await campaignRow(entry.campaign.id)) + ' | ' + JSON.stringify((await details(entry.campaign.id)).map(d => [d.action_code, d.status])))
        assert.equal((await one(`SELECT count(*)::int AS n FROM public.auto_engine_target_runs WHERE campaign_id = $1 AND completed_at IS NULL`, [entry.campaign.id])).n, 0)
        assert.notEqual((await campaignRow(entry.campaign.id)).status, 'tạm dừng')
      } finally { takes.fail = () => false; t.workflows.set(NEWSFEED_WORKFLOW_ID, plain); t.blocks.set(9650, browse); t.blocks.set(28, type) }
    })
    for (const [label, error, status] of [['câu trả lời đứt giữa chừng', 'TypeError: terminated', 0], ['phiên vừa hết hạn', 'JWT expired', 401], ['DB quá giờ', 'canceling statement due to statement timeout', 500]]) {
      await check(`V690 (app mới): ${label} một lần → lấy lại, đăng một bài`, () => contentWorkflow(async () => {
        const entry = await withRotation('facebook_group_post')
        const rpc = globalThis.__fbTest.client.rpc
        let n = 0
        globalThis.__fbTest.client.rpc = (name, args) => {
          if (name !== 'aka_agent_engine_take_content_index_v1' || n++ > 0) return rpc(name, args)
          const failed = Promise.resolve({ data: null, error: { message: error, code: '' }, status })
          return { abortSignal: () => failed, then: (x, y) => failed.then(x, y) }
        }
        try { await run(entry) } finally { globalThis.__fbTest.client.rpc = rpc }
        assert.equal(n, 2)
        assert.deepEqual((await details(entry.campaign.id)).filter(d => d.action_code === 'fb_post_group').map(d => d.status), ['thành công'])
      }))
    }
    await check('V690: DB từ chối (mất quyền lượt) → không hỏi lại', () => contentWorkflow(async () => {
      const entry = await withRotation('facebook_group_post')
      const rpc = globalThis.__fbTest.client.rpc
      let n = 0
      globalThis.__fbTest.client.rpc = (name, args) => {
        if (name !== 'aka_agent_engine_take_content_index_v1') return rpc(name, args)
        n += 1
        const refused = Promise.resolve({ data: { ok: false, reason: 'ownership_lost' }, error: null, status: 200 })
        return { abortSignal: () => refused, then: (x, y) => refused.then(x, y) }
      }
      try { await run(entry) } finally { globalThis.__fbTest.client.rpc = rpc }
      assert.equal(n, 1)
      assert.equal((await details(entry.campaign.id)).filter(d => d.status === 'thành công').length, 0)
    }))
    // Inbox Page: đúng đoạn code bước lấy câu của block 2885 (trước / sau V690), phần còn lại là cú bấm gửi.
    const inboxRun = async (fragment, fn) => {
      const t = globalThis.__fbTest
      t.user.entitlements.facebookFanpage = true
      t.blocks.set(INBOX_BLOCK_ID, { id: INBOX_BLOCK_ID, name: 'fb_send_page_inbox_message', configSchema: [], defaultConfig: {}, isBuiltin: false,
        code: `const __aiRewriteUsingCode = 'x'; const customerName = String(vars.inputDataName || ''), customerPsid = String(vars.inputDataUid || '')
let message = ''
${fragment}    message = prepared.content
const other = await page.evaluate('typeError')
if (other) throw new Error(other)
await page.click('SEND')
return { ok: true, customerName, customerPsid, imageCount: 0 }` })
      t.workflows.set(INBOX_WORKFLOW_ID, { id: INBOX_WORKFLOW_ID, name: '[engine] Nhắn khách inbox Page thử', defaultVariables: { campaignContentPreparationVersion: 1 },
        edges: [], nodes: [{ id: 'send_message', blockId: INBOX_BLOCK_ID, blockName: 'fb_send_page_inbox_message', config: {} }] })
      try { await fn() } finally { takes.fail = () => false; t.user.entitlements.facebookFanpage = false }
    }
    const inboxExtra = { targets: 2, extra: { pageInboxPageUid: '900', pageInboxPageName: 'Page thử' } }
    await check('V690: inbox Page, trước bản sửa: lấy câu hỏng → "không rõ đã gửi", data bị đóng dù chưa gửi', () => inboxRun(V690.FROM, async () => {
      const entry = await withRotation('facebook_page_to_message', inboxExtra)
      takes.fail = () => true
      const { page: fake } = await run(entry)
      assert.ok(!fake.clicks.includes('SEND'))
      const out = await outcomes(entry.campaign.id)
      assert.deepEqual([out[0].error_code, out[0].phase, out[0].delivery_state], ['err_undefined', 'in_flight', 'unknown'], JSON.stringify(out))
      assert.equal((await inputs(entry.campaign.id))[0].status, 'hoàn thành')
    }))
    await check('V690: inbox Page, sau bản sửa: lấy câu hỏng → NET01 "chưa gửi", data về hàng đợi dù mốc đã ghi dấu, không dòng lịch sử; có mạng lại thì mỗi khách một tin', () => inboxRun(V690.TO, async () => {
      const entry = await withRotation('facebook_page_to_message', inboxExtra)
      takes.fail = () => true
      for (let i = 1; i <= 3; i++) {
        const { page: fake } = await run(entry)
        assert.ok(!fake.clicks.includes('SEND'), 'chưa gửi')
        const out = await outcomes(entry.campaign.id)
        assert.deepEqual(out.map(o => [o.error_code, o.phase, o.delivery_state]), Array(i).fill(['err_network_offline', 'before_send', 'not_delivered']), JSON.stringify(out))
        assert.equal((await details(entry.campaign.id)).length, 0)
        assert.ok((await inputs(entry.campaign.id)).every(r => r.status === 'chờ xử lý'), JSON.stringify(await inputs(entry.campaign.id)))
        assert.notEqual((await campaignRow(entry.campaign.id)).status, 'tạm dừng')
        assert.ok(progress.some(p => net01Line.test(p)) && !progress.some(p => /SYS99|Có lỗi xảy ra|take_content_index/.test(p)), progress.join('\n'))
        await unlock(entry.account.id)
      }
      takes.fail = () => false
      const { page: fake } = await run(entry)
      assert.equal(fake.clicks.filter(c => c === 'SEND').length, 2)
      const rows = await details(entry.campaign.id)
      assert.deepEqual([rows.length, new Set(rows.map(r => r.input_data_id)).size, rows.every(r => r.status === 'thành công')], [2, 2, true], JSON.stringify(rows))
      assert.ok((await inputs(entry.campaign.id)).every(r => r.status === 'hoàn thành'))
    }))
    await check('V690: inbox Page, lỗi khác trong block (sau bước lấy câu) vẫn "không rõ đã gửi", data đóng như cũ; lấy câu bị DB từ chối (mất quyền lượt) cũng không thành NET01', () => inboxRun(V690.TO, async () => {
      const entry = await withRotation('facebook_page_to_message', { ...inboxExtra, targets: 1 })
      await run(entry, { typeError: 'Không tìm thấy ô để nhập tin nhắn' })
      const out = await outcomes(entry.campaign.id)
      assert.deepEqual(out.map(o => o.phase), ['in_flight'], JSON.stringify(out))
      assert.notEqual(out[0].error_code, 'err_network_offline')
      assert.equal((await inputs(entry.campaign.id))[0].status, 'hoàn thành')
      const second = await withRotation('facebook_page_to_message', { ...inboxExtra, targets: 1 })
      const rpc = globalThis.__fbTest.client.rpc
      globalThis.__fbTest.client.rpc = (name, args) => {
        if (name !== 'aka_agent_engine_take_content_index_v1') return rpc(name, args)
        const refused = Promise.resolve({ data: { ok: false, reason: 'ownership_lost' }, error: null, status: 200 })
        return { abortSignal: () => refused, then: (x, y) => refused.then(x, y) }
      }
      try { await run(second) } finally { globalThis.__fbTest.client.rpc = rpc }
      assert.ok((await outcomes(second.campaign.id)).every(o => o.error_code !== 'err_network_offline'), JSON.stringify(await outcomes(second.campaign.id)))
    }))
    // V709 (câu 26488): block 2885 không tìm thấy khách thì ghi searchCheck; lượt lấy mẫu trả thêm ok:false để app chụp ảnh + DOM. Block giả cùng hình dạng
    // đầu ra với block production (trước / sau V709); bước gửi có cấu hình ảnh kiểu cũ lúc lỗi như node send_message của workflow 327.
    const notFoundRun = async (shape, fn, blockCode, scenario = {}, targets = 1) => {
      const t = globalThis.__fbTest
      t.user.entitlements.facebookFanpage = true
      const extra = shape === 'old' ? '' : `, searchCheck: { waitMs: 4000, genericName: false, now: { count: 0, visible: 0, exact: 0, looseMatch: 0, contains: 0, progressbars: 0 } }`
      t.blocks.set(INBOX_BLOCK_ID, { id: INBOX_BLOCK_ID, name: 'fb_send_page_inbox_message', configSchema: [], defaultConfig: {}, isBuiltin: false,
        code: blockCode ?? `const customerName = String(vars.inputDataName || ''), customerPsid = String(vars.inputDataUid || '')
return { ${shape === 'sample' ? 'ok: false, evidenceSample: true, ' : ''}error: 'Không tìm thấy khách hàng trong inbox page', reason: 'not_found', customerName, customerPsid${extra} }` })
      t.workflows.set(INBOX_WORKFLOW_ID, { id: INBOX_WORKFLOW_ID, name: '[engine] Nhắn khách inbox Page thử', defaultVariables: {},
        edges: [], nodes: [{ id: 'send_message', blockId: INBOX_BLOCK_ID, blockName: 'fb_send_page_inbox_message',
          config: { screenshotCaptureOn: 'failure', screenshotCaptureTiming: 'after' } }] })
      try {
        const entry = await makeCampaign({ actionId: 'facebook_page_to_message', ...inboxExtra, targets })
        await run(entry, scenario)
        const out = await outcomes(entry.campaign.id)
        const rows = await details(entry.campaign.id)
        return await fn({ entry, out, rows, input: (await inputs(entry.campaign.id))[0], camp: await campaignRow(entry.campaign.id),
          lines: progress.filter(p => !p.includes('📸')) })
      } finally { t.user.entitlements.facebookFanpage = false }
    }
    const shapeOf = r => ({ outs: r.out.map(o => [o.action_code, o.phase, o.ok, o.error_code, o.delivery_state]), rows: r.rows.map(d => [d.status, d.log]),
      input: r.input.status, camp: r.camp.status })
    await check('V709: inbox Page không tìm thấy khách, bản trước / sau V709 (không trong mẫu / trong mẫu ok:false) đều ra FB23 như nhau; chỉ lượt mẫu có mã ảnh lỗi', async () => {
      const old = await notFoundRun('old', async r => ({ ...shapeOf(r), shot: r.out[0]?.signal?.screenshotId ?? null, lines: r.lines }))
      const plain = await notFoundRun('plain', async r => ({ ...shapeOf(r), shot: r.out[0]?.signal?.screenshotId ?? null, lines: r.lines }))
      const sample = await notFoundRun('sample', async r => ({ ...shapeOf(r), shot: r.out[0]?.signal?.screenshotId ?? null, lines: r.lines }))
      assert.deepEqual(old.outs.map(o => o[3]), ['err_fb_page_inbox_customer_not_found'], JSON.stringify(old))
      assert.deepEqual([old.rows.map(r => r[0]), old.input, old.camp === 'tạm dừng'], [['không tồn tại'], 'hoàn thành', false], JSON.stringify(old))
      const strip = x => ({ outs: x.outs, rows: x.rows.map(r => [r[0], String(r[1]).replace(/"[^"]*"/g, '"…"')]), input: x.input, camp: x.camp })
      assert.deepEqual(strip(plain), strip(old), 'không trong mẫu: y như bản trước V709')
      assert.deepEqual(strip(sample), strip(old), 'trong mẫu: cùng mã, pha, trạng thái lịch sử, data, chiến dịch')
      assert.deepEqual([old.shot, plain.shot], [null, null])
      assert.match(String(sample.shot), /^[0-9a-f-]{36}$/, 'lượt mẫu có mã ảnh lỗi')
      const day = new Date().toISOString().slice(0, 10)
      assert.ok(fs.existsSync(path.join(userData, 'local-data', 'engine-screenshots', day, `${sample.shot}.jpg`)), 'ảnh JPEG đã lưu trên máy')
      assert.deepEqual(sample.lines.map(l => l.replace(/"[^"]*"/g, '"…"')), old.lines.map(l => l.replace(/"[^"]*"/g, '"…"')), 'tiến trình (trừ dòng 📸) như cũ')
    })

    await check('V771: 5 FB23 liên tiếp vẫn tới lượt thứ 6, không đổi chuỗi, mã và thông báo V767', async () => {
      const code = `await helpers.captureInboxSearchMiss()
        return { error: 'Không tìm thấy khách hàng trong inbox page', reason: 'not_found',
          customerName: vars.inputDataName, customerPsid: vars.inputDataUid,
          searchObservation: { version: 771, first: { shadow: 'unreadable', fields: 1, roots: 0 }, late: [] } }`
      const inspect = async r => {
        const streak = await one('SELECT coalesce(max(count_consecutive_bad_targets),0)::int AS n FROM public.auto_campaign_error_state WHERE campaign_id=$1', [r.entry.campaign.id])
        assert.equal(streak.n, 0)
        assert.equal(r.out.length, 6)
        assert.ok(r.out.every(o => o.error_code === 'err_fb_page_inbox_customer_not_found' && o.delivery_state === 'not_delivered'))
        assert.deepEqual((await inputs(r.entry.campaign.id)).map(i => i.status), Array(6).fill('hoàn thành'))
        assert.notEqual(r.camp.status, 'tạm dừng')
        return shapeOf(r)
      }
      const before = await notFoundRun('old', inspect, undefined, {}, 6)
      const start = globalThis.__fbTest.runSteps.length
      const after = await notFoundRun('old', async r => {
        const steps = globalThis.__fbTest.runSteps.slice(start).filter(s => s.nodeId === 'send_message')
        assert.equal(steps.length, 6)
        assert.ok(steps.every(s => s.output.searchObservation?.version === 771))
        assert.ok(r.rows.every(d => !d.data.searchObservation && !d.data.searchCheck))
        assert.ok(r.out.some(o => o.signal?.screenshotId))
        return inspect(r)
      }, code, {}, 6)
      assert.deepEqual(after, before)
    })

    // V774 (anh chốt 12/12/2026): khung hội thoại hộp thư Page hiện "Đã xảy ra lỗi khi tải trải nghiệm của bạn" thay ô nhập tin thì khối 2885 ném câu
    // riêng; dấu hiệu "message" đổi ra FB60, chính sách như FB26 (thất bại, không tính lượt, không cộng chuỗi, chạy tiếp). Trước V774 cùng trang ra
    // FB46 (cộng chuỗi, 8 khách liền thì tạm dừng). Lượt mở trước lúc áp dụng (dấu hiệu cũ) mà chạy khối mới thì ra SYS99 như FB46 (không tính lượt).
    await check('V774: 9 khách liền FB60 → chạy hết, thất bại, không tính lượt, không cộng chuỗi; trước V774 cùng trang ra FB46 và tạm dừng ở khách thứ 8', async () => {
      await db.query(`BEGIN;\n${V774.CODES_POLICIES_SQL}\nCOMMIT;`)
      const t = globalThis.__fbTest
      const throwing = message => `throw new Error(${JSON.stringify(message)})`
      const inspect = async r => {
        const streak = await one('SELECT coalesce(max(count_consecutive_bad_targets),0)::int AS n FROM public.auto_campaign_error_state WHERE campaign_id=$1', [r.entry.campaign.id])
        const quota = await one(`SELECT coalesce(max(count_action_in_day), 0)::int AS n FROM public.auto_account_action_status
          WHERE account_id = $1 AND action_code = 'fb_message_page_inbox_customer'`, [r.entry.account.id])
        return { out: r.out.map(o => [o.error_code, o.delivery_state]), rows: r.rows.map(d => [d.status, d.log]),
          inputs: (await inputs(r.entry.campaign.id)).map(i => i.status), camp: r.camp.status, streak: streak.n, quota: quota.n, lines: r.lines }
      }
      try {
        t.runtimeSettings = { errorSigns: normalizeSigns(JSON.parse(V774.SIGNS_AFTER_JSON)) }
        const after = await notFoundRun('old', inspect, throwing(V774.LOAD_ERROR_MESSAGE), {}, 9)
        assert.equal(after.out.length, 9, JSON.stringify(after.out))
        assert.ok(after.out.every(([code]) => code === V774.FB60.code), JSON.stringify(after.out))
        assert.ok(after.rows.length === 9 && after.rows.every(([status, log]) => status === 'thất bại' && log === `${V774.FB60.title} (FB60)`), JSON.stringify(after.rows))
        assert.deepEqual(after.inputs, Array(9).fill('hoàn thành'))
        assert.deepEqual([after.streak, after.quota], [0, 0], 'không cộng chuỗi, không tính lượt')
        assert.notEqual(after.camp, 'tạm dừng')
        assert.equal(after.lines.filter(l => l.includes(`${V774.FB60.title} (FB60)`)).length, 9, JSON.stringify(after.lines))

        t.runtimeSettings = { errorSigns: normalizeSigns(JSON.parse(V774.LIVE.signs.value)) }
        const before = await notFoundRun('old', inspect, throwing('Không tìm thấy ô để nhập tin nhắn'), {}, 9)
        assert.ok(before.out.length === 8 && before.out.every(([code]) => code === V774.FB46.code), JSON.stringify(before.out))
        assert.equal(before.camp, 'tạm dừng')
        // Cùng kiểu kết quả của mã (delivery_state) như FB46 hôm nay: chỉ mã, câu và chuỗi lỗi đổi.
        assert.deepEqual([...new Set(after.out.map(o => o[1]))], [...new Set(before.out.map(o => o[1]))])

        const transitional = await notFoundRun('old', inspect, throwing(V774.LOAD_ERROR_MESSAGE), {}, 1)
        assert.deepEqual(transitional.out.map(o => o[0]), ['err_undefined'], JSON.stringify(transitional.out))
        assert.equal(transitional.quota, 0)
      } finally {
        t.runtimeSettings = null
        await db.query(`UPDATE public.auto_outcome_policies SET is_active = false WHERE source = 'v774';
          UPDATE public.auto_error SET is_active = false WHERE error_code = '${V774.FB60.code}'`)
      }
    })

    const wrongInbox = (header = '') => `return { error: 'Không tìm thấy đúng khách hàng trong inbox page',
      reason: 'wrong_conversation', customerName: vars.inputDataName, customerPsid: vars.inputDataUid, openedName: 'Messenger User' ${header} }`
    // V776 (anh chốt 12/12/2026): FB24 hộp thư Page ghi "Thất bại" với câu mới thay "Không tồn tại" (mã, pha, data, chuỗi, lượt như cũ); Page có
    // nhiều cuộc trò chuyện đúng y tên khách thì khối trả FB61 thẳng (actionResult): thất bại, không tính lượt, không cộng chuỗi, chạy tiếp.
    await check('V776: FB24 ghi "Thất bại" với câu mới, mọi hiệu ứng như cũ; 9 khách liền FB61 → chạy hết, thất bại, không tính lượt, không cộng chuỗi; V777: FB61 kèm ok:false có ảnh cho khách, kết quả y như cũ; tiêu đề ảnh theo câu đã duyệt', async () => {
      const t = globalThis.__fbTest
      const fb24Before = await one(`SELECT customer_title, noti_campaign, noti_running_process FROM public.auto_error WHERE error_code = $1`, [V776.FB24.code])
      const inspect = async r => {
        const streak = await one('SELECT coalesce(max(count_consecutive_bad_targets),0)::int AS n FROM public.auto_campaign_error_state WHERE campaign_id=$1', [r.entry.campaign.id])
        const quota = await one(`SELECT coalesce(max(count_action_in_day), 0)::int AS n FROM public.auto_account_action_status
          WHERE account_id = $1 AND action_code = 'fb_message_page_inbox_customer'`, [r.entry.account.id])
        const decisions = (await db.query(`SELECT decision FROM public.auto_engine_outcomes WHERE campaign_id = $1 ORDER BY created_at, result_key`,
          [r.entry.campaign.id])).rows.map(x => x.decision)
        return { out: r.out.map(o => [o.error_code, o.phase, o.ok, o.delivery_state]), rows: r.rows.map(d => [d.status, d.log]),
          inputs: (await inputs(r.entry.campaign.id)).map(i => i.status), camp: r.camp.status, streak: streak.n, quota: quota.n, lines: r.lines, decisions }
      }
      const other = wrongInbox(`, headerCheck: { state: 'different', elapsedMs: 7000, loading: false, reads: 2, recovered: false },
        rowPick: { rows: 1, matches: 0, clicks: 1, waitMs: 8500, single: true, opened: 'unknown' }`)
      const duplicate = `const customerName = String(vars.inputDataName || ''), customerPsid = String(vars.inputDataUid || '')
const rowPick = { rows: 2, matches: 2, clicks: 0, waitMs: 8300, single: false, opened: 'none' }
const duplicateMessage = ${JSON.stringify(V776.FB61.title)}
return { error: duplicateMessage, reason: 'duplicate_name', customerName, customerPsid, rowPick,
  actionResult: { actionCode: 'fb_message_page_inbox_customer', statusCode: 'campaign_detail_failed', errorCode: ${JSON.stringify(V776.FB61.code)},
    inputDataId: vars.inputDataId ?? null, operationState: 'not_committed', message: duplicateMessage,
    data: { source: 'fb_send_page_inbox_message', reason: 'duplicate_name', rowPick } } }`
      // Khối thật sinh đúng đoạn trả kết quả này (bài kiểm khối ở v776-smoke.cjs).
      assert.ok(V776.NEW_CODE.includes("statusCode: 'campaign_detail_failed', errorCode: '" + V776.FB61.code + "'"))
      try {
        const before = await notFoundRun('old', inspect, other, {}, 6)
        assert.ok(before.rows.every(([status]) => status === 'không tồn tại'), JSON.stringify(before.rows))
        await db.query(`BEGIN;\n${V776.CODES_POLICIES_SQL}\nCOMMIT;`)
        const after = await notFoundRun('old', inspect, other, {}, 6)
        assert.deepEqual(after.out, before.out, 'mã, pha, kết quả giao tin như cũ')
        assert.deepEqual([after.inputs, after.camp === 'tạm dừng', after.streak, after.quota], [before.inputs, before.camp === 'tạm dừng', 0, 0])
        assert.ok(after.rows.length === 6 && after.rows.every(([status, log]) => status === 'thất bại' && log === `${V776.FB24.title} (FB24)`), JSON.stringify(after.rows))
        const contrib = d => { const { log, campaignNote, ...rest } = d.contrib; return rest }
        assert.deepEqual(after.decisions.map(contrib), before.decisions.map(contrib), 'quyết định của engine như cũ trừ câu')
        assert.deepEqual(after.decisions.map(d => [d.result.statusId, d.result.statusCode, d.result.reportGroup, d.result.countsTowardLimit]),
          Array(6).fill([21, 'campaign_detail_failed', 'failure', false]))
        assert.deepEqual(before.decisions.map(d => [d.result.statusId, d.result.reportGroup, d.result.countsTowardLimit]), Array(6).fill([36, 'failure', false]))
        assert.equal(after.lines.filter(l => l.includes(`${V776.FB24.title} (FB24)`)).length, 6, JSON.stringify(after.lines))

        const dup = await notFoundRun('old', inspect, duplicate, {}, 9)
        assert.deepEqual(dup.out, Array(9).fill([V776.FB61.code, 'before_send', false, 'not_delivered']), JSON.stringify(dup.out))
        assert.ok(dup.rows.length === 9 && dup.rows.every(([status, log]) => status === 'thất bại' && log === `${V776.FB61.title} (FB61)`), JSON.stringify(dup.rows))
        assert.deepEqual(dup.inputs, Array(9).fill('hoàn thành'))
        assert.deepEqual([dup.streak, dup.quota], [0, 0], 'không cộng chuỗi, không tính lượt')
        assert.notEqual(dup.camp, 'tạm dừng')
        assert.equal(dup.lines.filter(l => l.includes(`${V776.FB61.title} (FB61)`)).length, 9, JSON.stringify(dup.lines))

        // V777: FB61 thêm ok:false để app chụp ảnh (khách bấm "Xem" ở Lịch sử chạy): mã, trạng thái, lịch sử, chuỗi, lượt y như không có ok:false.
        // Ảnh cho khách (dòng "📸" có nút Xem ở Lịch sử chạy) do workflow gọi onBlockScreenshot → recordBlockScreenshotEvent; trang giả không chụp
        // được nên đếm số lần gọi.
        const record = scheduler.recordBlockScreenshotEvent
        let customerShots = 0
        scheduler.recordBlockScreenshotEvent = async () => { customerShots++; return null }
        let plain, withOk, plainShots, okShots
        try {
          plain = await notFoundRun('old', inspect, duplicate, {}, 3)
          plainShots = customerShots
          withOk = await notFoundRun('old', async r => ({ ...(await inspect(r)), engineShots: r.out.filter(o => o.signal?.screenshotId).length }),
            duplicate.replace('return { error: duplicateMessage,', 'return { ok: false, evidenceSample: true, error: duplicateMessage,'), {}, 3)
          okShots = customerShots - plainShots
        } finally { scheduler.recordBlockScreenshotEvent = record }
        const pick = x => ({ out: x.out, rows: x.rows, inputs: x.inputs, camp: x.camp, streak: x.streak, quota: x.quota,
          lines: x.lines.map(l => l.replace(/"[^"]*"/g, '"…"')), decisions: x.decisions.map(d => ({ result: { ...d.result, detailId: undefined, resultKey: undefined }, contrib: d.contrib })) })
        assert.deepEqual(pick(withOk), pick(plain), 'FB61 kèm ok:false ra kết quả y như không có')
        assert.deepEqual([plainShots, okShots], [0, 3], 'chỉ bản có ok:false mới có ảnh cho khách bấm Xem')
        assert.equal(withOk.engineShots, 3, 'có ảnh lỗi engine kèm DOM')

        // Tiêu đề khung xem ảnh (khách thấy khi bấm Xem): lượt hộp thư Page ok:false dùng câu đã duyệt của mã như dòng kết quả, không dùng câu thô.
        // Câu của mã đọc từ DB qua đúng bộ đọc của app (mapAutoErrorPolicyFromDB); bản giả của bài kiểm trả null cho mọi mã.
        const mappersOut = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'aka-fb-mappers-')), 'mappers.cjs')
        await build({ entryPoints: [path.join(ROOT, 'src/main/data/mappers.ts')], outfile: mappersOut, bundle: true, platform: 'node', format: 'cjs',
          logLevel: 'error', packages: 'external',
          plugins: [{ name: 'stub-user', setup(plugin) {
            plugin.onResolve({ filter: /\/currentUser$/ }, () => ({ path: 'currentUser', namespace: 'stub' }))
            plugin.onLoad({ filter: /.*/, namespace: 'stub' }, () => ({ contents: 'export const getCurrentUser = () => null', loader: 'js' }))
          } }] })
        const { mapAutoErrorPolicyFromDB } = require(mappersOut)
        const realGetErrorPolicy = facade.getErrorPolicy
        facade.getErrorPolicy = async code => {
          const row = await one('SELECT * FROM public.auto_error WHERE error_code = $1 AND is_active AND NOT is_delete', [code])
          return row ? mapAutoErrorPolicyFromDB(row) : null
        }
        const titleOf = async code => {
          const row = await one('SELECT customer_title, public_code FROM public.auto_error WHERE error_code = $1 AND is_active', [code])
          return `${row.customer_title} (${row.public_code})`
        }
        const caption = (blockName, output, stepStatus = 'success') => scheduler.resolveBlockScreenshotRunResult(
          { id: 1, actionId: 'facebook_page_to_message' }, { id: 1, name: 'Khách Thử' },
          { blockName, output, stepStatus, captureReason: 'failure', captureTiming: 'after', captureOn: 'failure' })
        const fb23 = await caption('fb_send_page_inbox_message', { ok: false, error: 'Không tìm thấy khách hàng trong inbox page', reason: 'not_found' })
        const fb24 = await caption('[engine] fb_send_page_inbox_message', { ok: false, error: 'Không tìm thấy đúng khách hàng trong inbox page', reason: 'wrong_conversation' })
        const fb61 = await caption('fb_send_page_inbox_message', { ok: false, error: V776.FB61.title, reason: 'duplicate_name',
          actionResult: { errorCode: V776.FB61.code } })
        assert.deepEqual([fb23.errorCode, fb23.message], ['err_fb_page_inbox_customer_not_found', await titleOf('err_fb_page_inbox_customer_not_found')])
        assert.deepEqual([fb24.errorCode, fb24.message], [V776.FB24.code, await titleOf(V776.FB24.code)])
        assert.deepEqual([fb61.errorCode, fb61.message], [V776.FB61.code, `${V776.FB61.title} (FB61)`])
        assert.ok(!/inbox page/.test(fb23.message + fb24.message + fb61.message), 'không còn câu thô của khối')
        assert.ok(fb23.displayMessage.endsWith(`: ${fb23.message}`) && fb23.displayMessage.includes('"Khách Thử"'), fb23.displayMessage)
        // Khối khác, lượt không rõ lý do: giữ câu thô như cũ.
        const otherBlock = await caption('fb_send_message', { ok: false, error: 'Không gửi được', reason: 'not_found' })
        const unknown = await caption('fb_send_page_inbox_message', { ok: false, error: 'Upload ảnh quá lâu', reason: 'upload_timeout' })
        assert.deepEqual([otherBlock.message, otherBlock.errorCode, unknown.message, unknown.errorCode], ['Không gửi được', undefined, 'Upload ảnh quá lâu', undefined])
        facade.getErrorPolicy = realGetErrorPolicy
      } finally {
        await db.query(`UPDATE public.auto_outcome_policies SET is_active = false WHERE source = 'v776';
          UPDATE public.auto_error SET is_active = false WHERE error_code = '${V776.FB61.code}'`)
        await db.query(`UPDATE public.auto_error SET customer_title = $2, noti_campaign = $3, noti_running_process = $4 WHERE error_code = $1`,
          [V776.FB24.code, fb24Before.customer_title, fb24Before.noti_campaign, fb24Before.noti_running_process])
      }
    })

    // V779 (anh chốt 13/12/2026): tìm ra người mà danh sách hội thoại đã lọc trống thì khối báo như không tìm thấy khách (FB23) ngay ở bước chọn
    // dòng, kèm ok:false và rowPick. Trước V779 lượt này đi tiếp tới bước đọc tên rồi ra FB24 "Thất bại". Kết quả phải y như lượt không tìm thấy
    // ở mục "Mọi người" của V777.
    await check('V779: danh sách hội thoại trống ra FB23 y như không tìm thấy khách ("Không tồn tại", không tính lượt, không cộng chuỗi, 6 lượt liền không dừng chiến dịch, có ảnh cho khách)', async () => {
      const inspect = async r => {
        const streak = await one('SELECT coalesce(max(count_consecutive_bad_targets),0)::int AS n FROM public.auto_campaign_error_state WHERE campaign_id=$1', [r.entry.campaign.id])
        const quota = await one(`SELECT coalesce(max(count_action_in_day), 0)::int AS n FROM public.auto_account_action_status
          WHERE account_id = $1 AND action_code = 'fb_message_page_inbox_customer'`, [r.entry.account.id])
        const decisions = (await db.query(`SELECT decision FROM public.auto_engine_outcomes WHERE campaign_id = $1 ORDER BY created_at, result_key`,
          [r.entry.campaign.id])).rows.map(x => x.decision)
        return { out: r.out.map(o => [o.error_code, o.phase, o.ok, o.delivery_state]), rows: r.rows.map(d => [d.status, d.log.replace(/"[^"]*"/g, '"…"')]),
          inputs: (await inputs(r.entry.campaign.id)).map(i => i.status), camp: r.camp.status, streak: streak.n, quota: quota.n,
          lines: r.lines.map(l => l.replace(/"[^"]*"/g, '"…"')), engineShots: r.out.filter(o => o.signal?.screenshotId).length,
          decisions: decisions.map(d => ({ result: { ...d.result, detailId: undefined, resultKey: undefined }, contrib: d.contrib })) }
      }
      const miss = extra => `const customerName = String(vars.inputDataName || ''), customerPsid = String(vars.inputDataUid || '')
return { error: 'Không tìm thấy khách hàng trong inbox page', reason: 'not_found', customerName, customerPsid${extra}, ok: false, evidenceSample: true }`
      // Khối thật sinh đúng câu và lý do này (bài kiểm khối ở v779-smoke.cjs).
      assert.ok(V779.NEW_CODE.includes("return { error: 'Không tìm thấy khách hàng trong inbox page', reason: 'not_found', emptyList: true, customerName, customerPsid, ...searchExtra, ...evidenceSample() }"))
      const record = scheduler.recordBlockScreenshotEvent
      let customerShots = 0
      scheduler.recordBlockScreenshotEvent = async () => { customerShots++; return null }
      try {
        const search = await notFoundRun('old', inspect, miss(''), {}, 6)
        const searchShots = customerShots
        const empty = await notFoundRun('old', inspect, miss(`, emptyList: true, rowPick: { rows: 0, matches: 0, clicks: 0, waitMs: 8000, single: false, opened: 'none' }`), {}, 6)
        const emptyShots = customerShots - searchShots
        assert.deepEqual(empty, search, 'danh sách trống ra kết quả y như không tìm thấy ở mục "Mọi người"')
        assert.deepEqual(empty.out.map(o => [o[0], o[2], o[3]]), Array(6).fill(['err_fb_page_inbox_customer_not_found', false, 'not_delivered']), JSON.stringify(empty.out))
        assert.ok(empty.rows.length === 6 && empty.rows.every(([status]) => status === 'không tồn tại'), JSON.stringify(empty.rows))
        assert.deepEqual([empty.inputs, empty.streak, empty.quota, empty.camp === 'tạm dừng'], [Array(6).fill('hoàn thành'), 0, 0, false])
        assert.deepEqual(empty.decisions.map(d => [d.result.statusId, d.result.reportGroup, d.result.countsTowardLimit]), Array(6).fill([36, 'failure', false]))
        // Ảnh lỗi engine (kèm DOM) có trần 5 lần mỗi mã lỗi mỗi chiến dịch mỗi giờ.
        assert.deepEqual([searchShots, emptyShots, empty.engineShots], [6, 6, 5], 'mỗi lượt có ảnh cho khách bấm Xem, ảnh lỗi engine tới trần')
      } finally { scheduler.recordBlockScreenshotEvent = record }
    })

    // V797 (anh chốt 15/12/2026): ô tìm kiếm hộp thư Page không hiện gì kể cả sau khi tải lại hộp thư thì khối trả FB62 thẳng (actionResult): khách
    // về hàng đợi hẹn 30 phút, không ghi dòng lịch sử, không tính lượt, cộng chuỗi; 4 khách liền thì tạm dừng chiến dịch kèm câu bước tiếp theo.
    await check('V797 + V798: 4 khách liền FB62 → khách về hàng đợi hẹn 30 phút, không dòng lịch sử, không tính lượt, chiến dịch tạm dừng với câu đã duyệt; 1 FB62 xen giữa khách gửi được thì không dừng', async () => {
      const stuck = `const customerName = String(vars.inputDataName || ''), customerPsid = String(vars.inputDataUid || '')
const reload = { result: 'stuck', reads: 2, count: 0, noResultText: false, ms: 21000 }
const stuckMessage = ${JSON.stringify(V797.FB62.title)}
return { ok: false, evidenceSample: true, error: stuckMessage, reason: 'search_not_responding', customerName, customerPsid,
  searchRetry: { kind: 'short', found: false, reads: 2, count: 0, ambiguous: false, noResultText: false, ms: 9000 }, searchReload: reload,
  actionResult: { actionCode: 'fb_message_page_inbox_customer', statusCode: 'campaign_detail_failed', errorCode: ${JSON.stringify(V797.FB62.code)},
    inputDataId: vars.inputDataId ?? null, operationState: 'not_committed', message: stuckMessage,
    data: { source: 'fb_send_page_inbox_message', reason: 'search_not_responding', searchReload: reload } } }`
      // Khối thật sinh đúng đoạn trả kết quả này (bài kiểm khối ở v797-smoke.cjs).
      assert.ok(V797.NEW_CODE.includes("actionCode: 'fb_message_page_inbox_customer', statusCode: 'campaign_detail_failed', errorCode: '" + V797.FB62.code + "',"))
      const inspect = async r => {
        const streak = await one('SELECT coalesce(max(count_consecutive_bad_targets),0)::int AS n FROM public.auto_campaign_error_state WHERE campaign_id=$1', [r.entry.campaign.id])
        const quota = await one(`SELECT coalesce(max(count_action_in_day), 0)::int AS n FROM public.auto_account_action_status
          WHERE account_id = $1 AND action_code = 'fb_message_page_inbox_customer'`, [r.entry.account.id])
        const rows = (await db.query(`SELECT status, schedule, note FROM public.auto_campaign_input_data WHERE campaign_id = $1 ORDER BY id`, [r.entry.campaign.id])).rows
        return { out: r.out.map(o => [o.error_code, o.phase, o.ok, o.delivery_state]), details: r.rows.length, inputs: rows, camp: r.camp, streak: streak.n,
          quota: quota.n, lines: r.lines, shots: r.out.filter(o => o.signal?.screenshotId).length }
      }
      // Như production: mã + chính sách V797, câu bước tiếp theo đổi ở V798.
      await db.query(`BEGIN;\n${V797.CODES_POLICIES_SQL}\n${V798.UPDATE_SQL}\nCOMMIT;`)
      try {
        const started = Date.now()
        const r = await notFoundRun('old', inspect, stuck, {}, 6)
        assert.deepEqual(r.out, Array(4).fill([V797.FB62.code, 'before_send', false, 'not_delivered']), JSON.stringify(r.out))
        assert.equal(r.details, 0, 'không ghi dòng lịch sử')
        assert.equal(r.quota, 0, 'không tính lượt')
        assert.equal(r.camp.status, 'tạm dừng')
        assert.equal(r.camp.note, `Dừng sau 4 data lỗi/thất bại liên tiếp (ngưỡng 4): ${V797.FB62.title} (FB62). ${V798.NEW_HELP}`)
        assert.deepEqual(r.inputs.map(i => i.status), Array(6).fill('chờ xử lý'), 'không đóng khách nào')
        for (const i of r.inputs.slice(0, 4)) {
          const wait = new Date(i.schedule).getTime() - started
          assert.ok(wait > 29 * 60000 && wait < 31 * 60000, 'hẹn thử lại sau 30 phút: ' + i.schedule)
          assert.equal(i.note, `${V797.FB62.title} (FB62)`)
        }
        assert.deepEqual(r.inputs.slice(4).map(i => i.note ?? null), [null, null], 'khách sau chưa chạy')
        assert.equal(r.lines.filter(l => l.startsWith('⚠️ Nhắn tin') && l.endsWith(`${V797.FB62.title} (FB62)`)).length, 4, JSON.stringify(r.lines))
        assert.ok(r.lines.includes(`⚠️ ${r.camp.note}`), 'dòng tiến trình lúc dừng đúng câu ghi chú')
        assert.ok(r.lines.some(l => l.includes('đã được tạm dừng')), JSON.stringify(r.lines))
        assert.ok(r.shots >= 4, 'có ảnh lỗi engine kèm DOM')

        // Kẹt thoáng qua: khách 2 FB62, khách còn lại gửi được (bản giả gửi thành công) thì chuỗi về 0, chiến dịch chạy tiếp, khách 2 hẹn lại.
        const mixed = `if (vars.inputDataName !== 'Nhóm 2') return { ok: true, sent: true, customerName: vars.inputDataName, customerPsid: vars.inputDataUid,
  actionResult: { actionCode: 'fb_message_page_inbox_customer', statusCode: 'campaign_detail_success', inputDataId: vars.inputDataId ?? null,
    operationState: 'committed', message: 'Đã gửi', data: { source: 'fb_send_page_inbox_message' } } }
${stuck}`
        const m = await notFoundRun('old', inspect, mixed, {}, 6)
        assert.equal(m.out.filter(o => o[0] === V797.FB62.code).length, 1, JSON.stringify(m.out))
        assert.notEqual(m.camp.status, 'tạm dừng')
        assert.equal(m.inputs.filter(i => i.status === 'chờ xử lý').length, 1, JSON.stringify(m.inputs))
      } finally {
        await db.query(`UPDATE public.auto_outcome_policies SET is_active = false WHERE source = 'v797';
          UPDATE public.auto_error SET is_active = false WHERE error_code = '${V797.FB62.code}'`)
      }
    })

    // V796 (anh chốt 15/12/2026): Page có nhiều người trùng tên thì khối nhận đúng khách bằng số trong mã cuộc trò chuyện (t_...) app lưu lúc quét
    // ở kho khách trên máy. Bộ lập lịch đưa số đó vào lượt qua biến inputDataConversationId; kho không có / không đọc được / giá trị sai dạng thì
    // không có biến và lượt chạy y như trước.
    await check('V796: lượt hộp thư Page mang số của mã cuộc trò chuyện khi kho trên máy có; không có, lỗi đọc hay sai dạng thì không có biến, kết quả y như cũ', async () => {
      const t = globalThis.__fbTest
      const code = `const customerName = String(vars.inputDataName || ''), customerPsid = String(vars.inputDataUid || '')
return { error: 'Không tìm thấy khách hàng trong inbox page', reason: 'not_found', customerName, customerPsid,
  seenThread: vars.inputDataConversationId ?? null, hasThread: 'inputDataConversationId' in vars, seenLookup: vars.inputDataConversationLookup ?? null }`
      const once = async source => {
        const start = t.runSteps.length
        t.conversationReads = []
        t.conversationNumber = source
        try {
          return await notFoundRun('old', async r => {
            const steps = t.runSteps.slice(start).filter(s => s.nodeId === 'send_message')
            const data = await inputs(r.entry.campaign.id)
            const uids = (await db.query('SELECT uid FROM public.auto_campaign_input_data WHERE campaign_id = $1 ORDER BY id', [r.entry.campaign.id])).rows
            return { seen: steps.map(s => [s.output.seenThread, s.output.hasThread]), lookups: steps.map(s => s.output.seenLookup),
              stored: t.runs.slice(-2).map(x => [x.variables?.inputDataConversationLookup, x.variables?.inputDataConversationId ?? null]),
              reads: t.conversationReads, account: r.entry.account.id,
              uids: uids.map(i => String(i.uid)), shape: { outs: r.out.map(o => [o.action_code, o.phase, o.ok, o.error_code, o.delivery_state]),
                rows: r.rows.map(d => [d.status, String(d.log).replace(/"[^"]*"/g, '"…"')]), inputs: data.map(i => i.status), camp: r.camp.status } }
          }, code, {}, 2)
        } finally { delete t.conversationNumber }
      }
      const found = await once(() => '3100000000000001')
      assert.deepEqual(found.seen, [['3100000000000001', true], ['3100000000000001', true]], JSON.stringify(found.seen))
      assert.deepEqual(found.reads, found.uids.map(uid => [found.account, '900', uid]), 'tra đúng tài khoản, Page và mã khách của từng data')
      const missing = await once(() => '')
      const broken = await once(null)
      const invalid = await once(() => 't_3100000000000001')
      const short = await once(() => '12345')
      const wrongType = await once(() => 3100000000000001)
      const conflict = await once(() => ({ number: '', lookup: 'conflict' }))
      const locked = await once(() => { throw Object.assign(new Error('database is locked: /Users/ai-do/aka_agent_local.db'), { code: 'SQLITE_BUSY' }) })
      const oddCode = await once(() => { throw Object.assign(new Error('x'), { code: 'đường dẫn /Users/ai-do' }) })
      const lookups = { missing: 'no_customer', broken: 'read_error', invalid: 'bad_thread', short: 'bad_thread', wrongType: 'bad_thread', conflict: 'conflict',
        locked: 'read_error:SQLITE_BUSY', oddCode: 'read_error' }
      for (const [label, r] of Object.entries({ missing, broken, invalid, short, wrongType, conflict, locked, oddCode })) {
        assert.deepEqual(r.seen, [[null, false], [null, false]], label + ': ' + JSON.stringify(r.seen))
        assert.deepEqual(r.shape, found.shape, label + ': kết quả lượt không đổi')
        assert.equal(r.reads.length, 2, label)
        // Lý do không có số nằm trong biến của lượt (auto_runs.variables), không kèm câu lỗi hay đường dẫn trên máy khách.
        assert.deepEqual(r.lookups, [lookups[label], lookups[label]], label)
        assert.deepEqual(r.stored, [[lookups[label], null], [lookups[label], null]], label)
      }
      // Chiến dịch nhân bản sang tài khoản chưa quét: kho trả số do tài khoản khác quét thì lượt mang số đó như thường.
      const cloned = await once(() => ({ number: '3100000000000001', lookup: 'machine' }))
      assert.deepEqual([cloned.seen, cloned.lookups, cloned.shape], [found.seen, ['machine', 'machine'], found.shape])
      assert.deepEqual(cloned.stored, [['machine', '3100000000000001'], ['machine', '3100000000000001']])
      assert.deepEqual(found.lookups, ['account', 'account'])
      // Loại chiến dịch khác không đọc kho khách inbox Page.
      t.conversationReads = []
      t.conversationNumber = () => '3100000000000001'
      try {
        const entry = await makeCampaign({ targets: 1 })
        const before = t.runs.length
        await run(entry)
        assert.deepEqual(t.conversationReads, [])
        assert.ok(t.runs.slice(before).every(x => !('inputDataConversationLookup' in (x.variables || {}))))
      } finally { delete t.conversationNumber }
    })

    // V799 (anh chốt 15/12/2026): chiến dịch có ô "Vẫn gửi khi Page có nhiều người trùng tên với khách" (extra_settings.pageInboxSendSameName).
    // Bộ lập lịch đưa lựa chọn vào lượt bằng biến pageInboxSendSameName, luôn là true / false; chiến dịch chưa có cài đặt là false (không tích).
    await check('V799: lượt hộp thư Page mang lựa chọn của ô "Vẫn gửi khi trùng tên" (true / false); chiến dịch chưa có cài đặt hay giá trị lạ là false; kết quả lượt không đổi', async () => {
      const t = globalThis.__fbTest
      const code = `const customerName = String(vars.inputDataName || ''), customerPsid = String(vars.inputDataUid || '')
return { error: 'Không tìm thấy khách hàng trong inbox page', reason: 'not_found', customerName, customerPsid,
  seenSameName: vars.pageInboxSendSameName ?? null, hasSameName: 'pageInboxSendSameName' in vars }`
      const once = async (...setting) => {
        const saved = inboxExtra.extra
        if (setting.length) inboxExtra.extra = { ...saved, pageInboxSendSameName: setting[0] }
        const start = t.runSteps.length
        try {
          return await notFoundRun('old', async r => ({
            seen: t.runSteps.slice(start).filter(s => s.nodeId === 'send_message').map(s => [s.output.seenSameName, s.output.hasSameName]),
            shape: { outs: r.out.map(o => [o.action_code, o.phase, o.ok, o.error_code, o.delivery_state]),
              rows: r.rows.map(d => [d.status, String(d.log).replace(/"[^"]*"/g, '"…"')]), input: r.input.status, camp: r.camp.status } }), code, {}, 1)
        } finally { inboxExtra.extra = saved }
      }
      const ticked = await once(true)
      assert.deepEqual(ticked.seen, [[true, true]], JSON.stringify(ticked.seen))
      const unticked = await once(false)
      assert.deepEqual(unticked.seen, [[false, true]])
      const legacy = await once()
      assert.deepEqual(legacy.seen, [[false, true]], 'chiến dịch chưa có cài đặt: không tích')
      for (const odd of ['true', 1, null]) {
        const r = await once(odd)
        assert.deepEqual(r.seen, [[false, true]], 'giá trị lạ: ' + JSON.stringify(odd))
        assert.deepEqual(r.shape, ticked.shape)
      }
      assert.deepEqual([unticked.shape, legacy.shape], [ticked.shape, ticked.shape], 'biến không đổi kết quả lượt')
      // Khối thật (V799) đọc đúng biến này và trả mã trùng tên có sẵn (bài kiểm khối ở v799-smoke.cjs; chính sách FB61 ở ca V776).
      assert.ok(V799.NEW_CODE.includes('const sameNameBlocked = vars.pageInboxSendSameName === false'))
      assert.ok(V799.NEW_CODE.split("statusCode: 'campaign_detail_failed', errorCode: '" + V776.FB61.code + "'").length === 3)
    })

    // V772: lượt lấy mẫu trả ok:false (cách duy nhất để Desktop 11.8.0 chụp hai lỗi này) không được đổi mã, pha, lịch sử, chuỗi lỗi hay tiến trình.
    // V773: FB24 khung chat hiện người khác (không kẹt) cũng lấy mẫu, kết quả có thêm rowPick (số đo chọn dòng hội thoại).
    await check('V772 + V773: FB23 và FB24 lấy mẫu ok:false ra kết quả y như không lấy mẫu, có ảnh và DOM, 6 lượt liền không dừng chiến dịch', async () => {
      const miss = extra => `return { error: 'Không tìm thấy khách hàng trong inbox page', reason: 'not_found', customerName: vars.inputDataName,
        customerPsid: vars.inputDataUid, searchRetry: { found: false, reads: 3, count: 0, noResultText: false, ms: 8400 } ${extra} }`
      const stuck = extra => wrongInbox(`, headerCheck: { state: 'generic', elapsedMs: 30000, loading: true, reads: 17, recovered: false,
        reopen: { result: 'failed', atMs: 7000, card: 'match', selected: 'changed', loadMs: 500, state: 'generic', loading: true, ms: 23000 } } ${extra}`)
      const other = extra => wrongInbox(`, headerCheck: { state: 'different', elapsedMs: 7000, loading: false, reads: 2, recovered: false },
        rowPick: { rows: 1, matches: 1, clicks: 2, waitMs: 3000, single: false, opened: 'same' } ${extra}`)
      for (const [code, errorCode, needShot] of [[miss, 'err_fb_page_inbox_customer_not_found', false], [stuck, 'err_fb_page_inbox_wrong_conversation', true],
        [other, 'err_fb_page_inbox_wrong_conversation', true]]) {
        const inspect = async r => {
          const streak = await one('SELECT coalesce(max(count_consecutive_bad_targets),0)::int AS n FROM public.auto_campaign_error_state WHERE campaign_id=$1', [r.entry.campaign.id])
          assert.equal(streak.n, 0)
          assert.deepEqual(r.out.map(o => [o.error_code, o.delivery_state]), Array(6).fill([errorCode, 'not_delivered']), JSON.stringify(r.out))
          assert.deepEqual((await inputs(r.entry.campaign.id)).map(i => i.status), Array(6).fill('hoàn thành'))
          assert.notEqual(r.camp.status, 'tạm dừng')
          return { shape: shapeOf(r), lines: r.lines.map(l => l.replace(/"[^"]*"/g, '"…"')), message: r.rows.map(d => d.data.errorMessage), shots: r.out.map(o => o.signal?.screenshotId).filter(Boolean) }
        }
        const plain = await notFoundRun('old', inspect, code(''), {}, 6)
        const sample = await notFoundRun('old', inspect, code(', ok: false, evidenceSample: true'), {}, 6)
        assert.deepEqual([sample.shape, sample.lines, sample.message], [plain.shape, plain.lines, plain.message])
        if (!needShot) assert.deepEqual(plain.shots, [])
        // Trần 5 ảnh mỗi giờ của cùng chiến dịch và mã lỗi vẫn giữ.
        assert.equal(sample.shots.length, 5)
        const dir = path.join(userData, 'local-data', 'engine-screenshots', new Date().toISOString().slice(0, 10))
        for (const id of sample.shots) for (const suffix of ['.jpg', '.dom.html.gz']) assert.ok(fs.existsSync(path.join(dir, id + suffix)))
      }
    })
    await check('V768: FB23 lưu JPEG và DOM trước khi dọn, giữ kết quả khi thiếu bằng chứng', async () => {
      const cases = [
        ['loading', 'Facebook tải kết quả quá chậm', {}],
        ['different', 'Không có kết quả khớp tên khách', { captureError: 'no jpeg' }],
        ['empty', 'Không tìm thấy khách trong hộp thư Page', { domError: 'no dom' }],
        ['generic', 'Tên hiển thị quá chung để xác minh khách', {}],
        ['unreadable', 'Chưa đọc được kết quả tìm kiếm', { captureError: 'no jpeg', domError: 'no dom' }],
        ['ambiguous', 'Có nhiều khách trùng tên trong hộp thư Page', {}]
      ]
      for (const [state, message, scenario] of cases) {
        const code = `await helpers.captureInboxSearchMiss()
          return { error: 'Không tìm thấy khách hàng trong inbox page', reason: 'not_found',
            customerName: vars.inputDataName, customerPsid: vars.inputDataUid,
            searchCheck: { state: '${state}', count: 0, visible: 0, exact: 0, reads: 7, elapsedMs: 10000, foundAtMs: null } }`
        await notFoundRun('old', async r => {
          assert.deepEqual(r.out.map(o => [o.error_code, o.delivery_state]), [['err_fb_page_inbox_customer_not_found', 'not_delivered']])
          assert.deepEqual([r.rows.map(d => d.status), r.input.status], [['không tồn tại'], 'hoàn thành'])
          assert.equal(r.rows[0].data.errorMessage, message)
          assert.equal(r.rows[0].data.searchCheck.state, state)
          assert.equal(r.lines.filter(line => line.includes(message + ' (FB23)')).length, 1, JSON.stringify(r.lines))
          const id = r.out[0].signal.screenshotId
          assert.equal(!!id, !(scenario.domError && scenario.captureError))
          if (!id) return
          const dir = path.join(userData, 'local-data', 'engine-screenshots', new Date().toISOString().slice(0, 10))
          const meta = JSON.parse(fs.readFileSync(path.join(dir, id + '.json'), 'utf8'))
          assert.equal(meta.code, r.out[0].error_code)
          assert.equal(meta.inputDataId, Number(r.input.id))
          assert.equal(fs.existsSync(path.join(dir, id + '.jpg')), !scenario.captureError)
          if (!scenario.domError) assert.equal(require('node:zlib').gunzipSync(fs.readFileSync(path.join(dir, id + '.dom.html.gz'))).toString(), FAKE_PAGE_DOM)
        }, code, scenario)
      }
    })
    await check('V767: FB24 có JPEG và DOM cùng mã, giữ nguyên kết quả với block cũ và mới, FB23 không chụp', async () => {
      for (const extra of ['', ", headerCheck: { state: 'generic', elapsedMs: 15000, loading: false, reads: 10, recovered: false }"]) {
        await notFoundRun('old', async r => {
          assert.deepEqual(r.out.map(o => [o.error_code, o.delivery_state]), [['err_fb_page_inbox_wrong_conversation', 'not_delivered']], JSON.stringify(r.out))
          assert.deepEqual([r.rows.map(d => d.status), r.input.status], [['không tồn tại'], 'hoàn thành'])
          const id = r.out[0].signal.screenshotId
          const dir = path.join(userData, 'local-data', 'engine-screenshots', new Date().toISOString().slice(0, 10))
          const meta = JSON.parse(fs.readFileSync(path.join(dir, id + '.json'), 'utf8'))
          assert.equal(meta.code, r.out[0].error_code)
          assert.equal(meta.inputDataId, Number(r.input.id))
          assert.ok(fs.existsSync(path.join(dir, id + '.jpg')))
          assert.equal(require('node:zlib').gunzipSync(fs.readFileSync(path.join(dir, id + '.dom.html.gz'))).toString(), FAKE_PAGE_DOM)
          assert.equal(r.lines.filter(l => l.includes('Tiêu đề hội thoại chưa hiện tên khách (FB24)')).length, 1, JSON.stringify(r.lines))
          assert.equal(r.rows[0].data.errorMessage, 'Tiêu đề hội thoại chưa hiện tên khách')
          if (extra) assert.equal(r.rows[0].data.headerCheck.state, 'generic')
        }, wrongInbox(extra))
      }
      await notFoundRun('old', async r => {
        assert.ok(!r.out[0].signal.screenshotId)
        assert.equal(r.lines.filter(l => l.includes('Không tìm thấy tên khách trong hộp thư Page (FB23)')).length, 1, JSON.stringify(r.lines))
      })
    })
    await check('V767: không chụp được ảnh và DOM vẫn có đúng một FB24, không đổi kết quả', async () => {
      await notFoundRun('old', async r => {
        assert.deepEqual(r.out.map(o => [o.error_code, o.delivery_state]), [['err_fb_page_inbox_wrong_conversation', 'not_delivered']])
        assert.equal(r.rows.length, 1)
        assert.equal(r.input.status, 'hoàn thành')
        assert.ok(!r.out[0].signal.screenshotId)
        assert.equal(r.lines.filter(l => l.includes('Tên hội thoại không khớp với tên khách (FB24)')).length, 1, JSON.stringify(r.lines))
      }, wrongInbox(", headerCheck: { state: 'different', elapsedMs: 7000, loading: false, reads: 2, recovered: false }")
        .replace('Messenger User', 'Tên khác'), { captureError: 'no jpeg', domError: 'no dom' })
    })
    await check('V767: SYS99 còn tải giữ kết quả chưa rõ và ghi đúng một dòng hướng tới khách', async () => {
      await notFoundRun('old', async r => {
        assert.deepEqual(r.out.map(o => [o.error_code, o.delivery_state]), [['err_undefined', 'unknown']], JSON.stringify(r.out))
        assert.ok(r.out[0].signal.screenshotId)
        assert.equal(r.rows[0].data.headerCheck.loading, true)
        assert.equal(r.rows[0].data.errorMessage, 'Hội thoại chưa tải xong sau 15 giây')
        assert.equal(r.lines.filter(l => l.includes('Hội thoại chưa tải xong sau 15 giây (SYS99)')).length, 1, JSON.stringify(r.lines))
      }, "vars.pageInboxHeaderCheck = { state: 'empty', elapsedMs: 15000, loading: true, reads: 10, recovered: false }; throw new Error('Hội thoại chưa tải xong sau 15 giây')")
    })
    await check('V767: phân biệt tải lại trước khi gửi và nhiều tiêu đề, không gán thời gian chờ sai', async () => {
      for (const [message, state, loading] of [
        ['Hội thoại đang tải lại trước khi gửi', 'match', true],
        ['Hội thoại đang hiển thị nhiều tên', 'ambiguous', false]
      ]) {
        const headerCheck = { state, loading, reads: loading ? 1 : 10, elapsedMs: loading ? 5000 : 15000, recovered: false }
        await notFoundRun('old', async r => {
          assert.deepEqual(r.out.map(o => [o.error_code, o.delivery_state]), [['err_undefined', 'unknown']])
          assert.equal(r.rows[0].data.errorMessage, message)
          assert.equal(r.lines.filter(line => line.includes(message + ' (SYS99)')).length, 1)
          assert.ok(r.out[0].signal.screenshotId)
        }, `vars.pageInboxHeaderCheck = ${JSON.stringify(headerCheck)}; throw new Error(${JSON.stringify(message)})`)
      }
    })
    globalThis.__fbTest.client.rpc = realRpc
    await db.query(`DELETE FROM public.auto_outcome_signal_rules WHERE source = 'v690'`)

    // Bước đọc / chuyển danh tính Page (FB06): nhánh page_identity_* như workflow "[engine]" production (assertPageIdentityWorkflow).
    const IDENTITY_BLOCKS = [
      { id: 9721, name: 'fb_get_current_identity_name', code: `const fail = await page.evaluate('identityError')
await page.navigate('https://www.facebook.com/')
if (fail) throw new Error(fail)
vars.originalIdentityName = 'Tài khoản gốc'
// V663: block đọc tên trả danh tính ban đầu là Page hay trang cá nhân (cookie i_user).
const isPage = (await page.evaluate('identityIsPage')) === true
vars.originalIdentityIsPage = isPage
return { ok: true, identityName: 'Tài khoản gốc', isPage }` },
      // Như block 2880 production: không chuyển được thì trả ok:false kèm câu (không ném); block 2915 "ready" ném lại câu đó.
      { id: 9722, name: 'fb_switch_identity_by_name', code: `const identityName = input.useOriginalIdentity === true ? vars.originalIdentityName : vars.runAsPageName
const fail = input.useOriginalIdentity === true ? null : await page.evaluate('switchError')
if (fail) return { ok: false, identityName, message: fail }
return { ok: true, identityName }` },
      { id: 9723, name: 'fb_campaign_page_identity_state', code: `const mode = input.pageIdentityStateOperation
if ((mode === 'ready' || mode === 'restored') && input.ok === false) throw new Error(String(input.message || 'Không chuyển được sang Page đã chọn'))
return { ok: true, operation: mode }` }
    ]
    for (const b of IDENTITY_BLOCKS) globalThis.__fbTest.blocks.set(b.id, { ...b, configSchema: [], defaultConfig: {}, isBuiltin: false })
    const withPageIdentity = (wf, root, leaf) => {
      const id = name => 'page_identity_' + name
      const state = operation => ({ blockId: 9723, blockName: 'fb_campaign_page_identity_state', config: { pageIdentityStateOperation: operation } })
      const ifElse = condition => ({ blockId: 0, blockName: 'if_else', systemType: 'ifElse', config: { condition } })
      const merge = () => ({ blockId: 0, blockName: 'merge', systemType: 'merge', config: { mode: 'any' } })
      const nodes = {
        restore_only: ifElse('vars.runAsPage === true && vars.pageIdentityRestoreOnly === true'),
        needs_switch: ifElse('vars.runAsPage === true && vars.pageIdentityReady !== true'),
        original: { blockId: 9721, blockName: 'fb_get_current_identity_name', config: {} },
        switch: { blockId: 9722, blockName: 'fb_switch_identity_by_name', config: { identityNameFromVars: 'runAsPageName' } },
        ready: state('ready'), enter: merge(), capture_result: state('capture_result'), restore_join: merge(),
        needs_restore: ifElse('vars.runAsPage === true && !!vars.originalIdentityName && (vars.pageIdentityRestoreOnly === true || vars.pageIdentityRestoreAfterTarget !== false)'),
        restore: { blockId: 9722, blockName: 'fb_switch_identity_by_name', config: { useOriginalIdentity: true } },
        restored: state('restored'), result_join: merge(), result: state('result')
      }
      const edges = ['restore_only:restore_join:true', 'restore_only:needs_switch:false', 'needs_switch:original:true', 'needs_switch:enter:false',
        'original:switch:', 'switch:ready:', 'ready:enter:', 'original:restore_join:', 'capture_result:restore_join:', 'restore_join:needs_restore:',
        'needs_restore:restore:true', 'needs_restore:result_join:false', 'restore:restored:', 'restored:result_join:', 'result_join:result:']
        .map((text, index) => { const [source, target, handle] = text.split(':'); return { id: 'pi' + index, source: id(source), target: id(target), ...(handle ? { sourceHandle: handle } : {}) } })
      return { ...wf, nodes: [...Object.entries(nodes).map(([name, node]) => ({ id: id(name), ...node })), ...wf.nodes],
        edges: [...edges, { id: 'pi-enter', source: id('enter'), target: root }, { id: 'pi-leaf', source: leaf, target: id('capture_result') }, ...wf.edges] }
    }
    const identityRun = async (identityError, scenario = {}) => {
      const workflows = globalThis.__fbTest.workflows
      const original = workflows.get(UID_WORKFLOW_ID)
      workflows.set(UID_WORKFLOW_ID, withPageIdentity(uidWorkflow(), 'send', 'send'))
      try {
        const entry = await makeCampaign({ actionId: 'facebook_message_uid', extra: { runAsPage: true, runAsPageUid: '900', runAsPageName: 'Page thử' } })
        const { page: fake } = await run(entry, { identityError, navigateError: identityError?.startsWith('ERR_') ? identityError.replace(/ loading .*$/, '') : undefined,
          ...scenario })
        return { entry, fake, out: await outcomes(entry.campaign.id), camp: await campaignRow(entry.campaign.id), data: await inputs(entry.campaign.id) }
      } finally {
        workflows.set(UID_WORKFLOW_ID, original)
      }
    }
    // App thôi nhận việc giữa lượt (bộ giữ khi máy ngủ / startWorkGate, như lúc bấm tạm dừng chiến dịch): hook trước block thấy shouldStop() và trả
    // 'stop' mà tín hiệu huỷ không bật (câu 603 / 611 / 3297). Bật lại sau lượt.
    let gateOpen = true
    const stopAcceptingAt = code => scenarioCode => { if (scenarioCode === code) gateOpen = false }
    scheduler.startWorkGate = () => gateOpen

    await check('V689 (app mới): chạy bằng Page mà không đọc được block → NET01 (không FB06), chưa đụng danh tính, không để dấu, không tạm dừng; đọc được lại thì chạy một lần', async () => {
      const workflows = globalThis.__fbTest.workflows
      const plain = workflows.get(UID_WORKFLOW_ID)
      const markerFile = id => path.join(userData, 'local-data', 'engine-facebook-identity', `${id}.json`)
      workflows.set(UID_WORKFLOW_ID, withPageIdentity(uidWorkflow(), 'send', 'send'))
      try {
        const entry = await makeCampaign({ actionId: 'facebook_message_uid', extra: { runAsPage: true, runAsPageUid: '900', runAsPageName: 'Page thử' } })
        globalThis.__fbTest.blockReadError = () => true
        const evaluated = []
        const { page: fake } = await run(entry, { onEvaluate: code => evaluated.push(code) })
        globalThis.__fbTest.blockReadError = null
        assert.equal(fake.clicks.length, 0)
        assert.ok(!evaluated.includes('identityError') && !evaluated.includes('switchError'), 'chưa đọc / chuyển danh tính')
        const out = await outcomes(entry.campaign.id)
        assert.deepEqual(out.map(o => [o.result_key.split(':').at(-1), o.phase, o.error_code]), [['__blocks', 'before_send', 'err_network_offline']], JSON.stringify(out))
        const camp = await campaignRow(entry.campaign.id)
        assert.notEqual(camp.status, 'tạm dừng', JSON.stringify(camp))
        assert.doesNotMatch(String(camp.note ?? ''), /FB06|FB07/)
        assert.equal((await inputs(entry.campaign.id))[0].status, 'chờ xử lý')
        assert.equal(fs.existsSync(markerFile(entry.account.id)), false, 'không để dấu danh tính')
        await unlock(entry.account.id)
        await run(entry)
        assert.equal((await inputs(entry.campaign.id))[0].status, 'hoàn thành')
        assert.equal((await details(entry.campaign.id)).filter(d => d.status === 'thành công').length, 1)
      } finally { globalThis.__fbTest.blockReadError = null; workflows.set(UID_WORKFLOW_ID, plain) }
    })
    await check('V689 (app mới): chạy bằng Page xong data 1 rồi mới không đọc được block → data 2 về hàng đợi, chuyển về chưa được thì giữ dấu, không tạm dừng; có mạng lại thì lượt kế chuyển về trước rồi chạy data 2 một lần', async () => {
      const workflows = globalThis.__fbTest.workflows
      const plain = workflows.get(UID_WORKFLOW_ID)
      const markerFile = id => path.join(userData, 'local-data', 'engine-facebook-identity', `${id}.json`)
      workflows.set(UID_WORKFLOW_ID, withPageIdentity(uidWorkflow(), 'send', 'send'))
      try {
        const entry = await makeCampaign({ actionId: 'facebook_message_uid', targets: 2, extra: { runAsPage: true, runAsPageUid: '900', runAsPageName: 'Page thử' } })
        await run(entry, { onEvaluate: code => { if (code === 'sendWaitMs') globalThis.__fbTest.blockReadError = () => true } })
        globalThis.__fbTest.blockReadError = null
        assert.deepEqual((await outcomes(entry.campaign.id)).map(o => [o.result_key.split(':').at(-1), o.phase, o.error_code]),
          [['send', 'after_send', null], ['__blocks', 'before_send', 'err_network_offline']])
        assert.deepEqual((await inputs(entry.campaign.id)).map(r => r.status), ['hoàn thành', 'chờ xử lý'])
        assert.equal((await campaignRow(entry.campaign.id)).status, 'chờ xử lý')
        assert.equal((await one('SELECT status FROM public.auto_accounts WHERE id = $1', [entry.account.id])).status, 'chờ xử lý')
        assert.equal(fs.existsSync(markerFile(entry.account.id)), true, 'giữ dấu để lượt kế chuyển về')
        await unlock(entry.account.id)
        const before = globalThis.__fbTest.runs.length
        await run(entry)
        const runs = globalThis.__fbTest.runs.slice(before)
        assert.equal(runs[0]?.variables?.pageIdentityRestoreOnly, true, 'lượt kế chuyển về trước khi nhận data')
        assert.equal(fs.existsSync(markerFile(entry.account.id)), false)
        assert.deepEqual((await inputs(entry.campaign.id)).map(r => r.status), ['hoàn thành', 'hoàn thành'])
        const sent = (await details(entry.campaign.id)).filter(d => d.status === 'thành công')
        assert.deepEqual([sent.length, new Set(sent.map(d => d.input_data_id)).size], [2, 2], 'mỗi người một tin')
      } finally { globalThis.__fbTest.blockReadError = null; workflows.set(UID_WORKFLOW_ID, plain) }
    })
    await check('V659: bước đọc tên danh tính Page hỏng lúc mở trang chủ vì proxy → NET02 (không còn FB06 "kiểm tra Page"), data về hàng đợi, chiến dịch không dừng ở lần đầu', async () => {
      const { entry, out, camp, data } = await identityRun("ERR_PROXY_CONNECTION_FAILED (-130) loading 'https://www.facebook.com/'")
      assert.deepEqual(out.map(o => [o.result_key.split(':').at(-1), o.phase, o.error_code]).map(r => r.slice(1)), [['before_send', 'err_proxy_failed']], JSON.stringify(out))
      assert.equal(out[0].signal.errorCode ?? null, null)
      assert.match(String(out[0].signal.code), /^navigate:www\.facebook\.com$/)
      assert.notEqual(camp.status, 'tạm dừng', JSON.stringify(camp))
      assert.equal(data[0].status, 'chờ xử lý')
      assert.ok((await lockRows(entry.account.id)).length > 0)
    })

    await check('V659: bước đọc tên danh tính Page lỗi trên trang (không thấy nút menu) → vẫn FB06 như cũ, tạm dừng chiến dịch kèm câu kiểm tra Page', async () => {
      const { out, camp } = await identityRun('Không tìm thấy nút mở menu profile/page hiện tại')
      assert.deepEqual(out.map(o => o.error_code), ['err_fb_identity_switch_failed'], JSON.stringify(out))
      assert.equal(out[0].signal.errorCode, 'err_fb_identity_switch_failed')
      assert.equal(camp.status, 'tạm dừng')
      assert.match(String(camp.note), /FB06/)
    })

    // Câu 603 / 611 / 3297 của bộ kiểm lỗi (anh chốt 26/11/2026): lượt bị dừng ở ranh giới block trong đoạn chuyển Page, không bước nào lỗi → RUN01.
    await check('FB06 câu 3297: app thôi nhận việc khi vừa đọc xong tên danh tính (chưa chuyển Page) → RUN01, data về hàng đợi, chiến dịch không tạm dừng', async () => {
      try {
        const { out, camp, data } = await identityRun(null, { onEvaluate: stopAcceptingAt('identityError') })
        assert.deepEqual(out.map(o => [o.result_key.split(':').at(-1), o.phase, o.error_code]), [['__stopped', 'before_send', 'err_engine_cancelled']], JSON.stringify(out))
        assert.notEqual(camp.status, 'tạm dừng', JSON.stringify(camp))
        assert.doesNotMatch(String(camp.note ?? ''), /FB06/)
        assert.equal(data[0].status, 'chờ xử lý')
      } finally { gateOpen = true }
    })

    await check('FB06 câu 611: app thôi nhận việc khi bước chuyển Page vừa xong (chưa vào data) → RUN01, chiến dịch không tạm dừng', async () => {
      try {
        const before = globalThis.__fbTest.runSteps.length
        const { entry, out, camp, data } = await identityRun(null, { onEvaluate: stopAcceptingAt('switchError') })
        assert.deepEqual(out.map(o => o.error_code), ['err_engine_cancelled'], JSON.stringify(out))
        assert.notEqual(camp.status, 'tạm dừng', JSON.stringify(camp))
        assert.equal(data[0].status, 'chờ xử lý')
        // 29/11/2026: app thôi nhận việc ở đây là bộ giữ lúc máy sắp ngủ. Đã chuyển sang Page rồi mới bị dừng: lúc đóng lượt KHÔNG chuyển về
        // (bước chuyển về sẽ bị cắt ngang khi máy ngủ), dấu trên máy giữ nguyên cho lượt kế tiếp.
        const steps = globalThis.__fbTest.runSteps.slice(before)
        assert.ok(!steps.some(s => s.nodeId === 'page_identity_restore'), JSON.stringify(steps.map(s => [s.nodeId, s.status])))
        const markerFile = path.join(userData, 'local-data', 'engine-facebook-identity', `${entry.account.id}.json`)
        const marker = JSON.parse(fs.readFileSync(markerFile, 'utf8'))
        assert.equal(marker.campaignId, entry.campaign.id)
        assert.equal(marker.originalIdentityName, 'Tài khoản gốc')
        // Máy thức lại: lượt kế tiếp của tài khoản chuyển về theo dấu trước khi nhận data, xoá dấu, rồi chạy data bằng Page như thường.
        gateOpen = true
        const beforeRuns = globalThis.__fbTest.runs.length
        const workflows = globalThis.__fbTest.workflows
        const plain = workflows.get(UID_WORKFLOW_ID)
        workflows.set(UID_WORKFLOW_ID, withPageIdentity(uidWorkflow(), 'send', 'send'))
        try { await run(entry) } finally { workflows.set(UID_WORKFLOW_ID, plain) }
        const runs = globalThis.__fbTest.runs.slice(beforeRuns)
        assert.equal(runs[0]?.variables?.pageIdentityRestoreOnly, true, 'lượt đầu tiên là chuyển về theo dấu: ' + JSON.stringify({ runs: runs.map(r => [r.campaignId, r.variables?.pageIdentityRestoreOnly, r.status]), progress }))
        assert.equal(runs[0].variables.originalIdentityName, 'Tài khoản gốc')
        assert.ok(progress.some(line => /về danh tính ban đầu sau lượt chạy bị gián đoạn/.test(line)), JSON.stringify(progress))
        assert.equal(fs.existsSync(markerFile), false, 'chuyển về xong thì xoá dấu')
        assert.equal((await inputs(entry.campaign.id))[0].status, 'hoàn thành')
      } finally { gateOpen = true }
    })

    await check('FB06 câu 603 (lượt 332906): bước chuyển Page đã trả lỗi rồi lượt mới bị dừng → vẫn FB06 nhưng mang câu thật của block, không phải câu mặc định', async () => {
      try {
        const { out, camp } = await identityRun(null, { switchError: 'Không tìm thấy nút xem tất cả profile/page', onEvaluate: stopAcceptingAt('switchError') })
        assert.deepEqual(out.map(o => o.error_code), ['err_fb_identity_switch_failed'], JSON.stringify(out))
        assert.equal(out[0].signal.message, 'Không tìm thấy nút xem tất cả profile/page')
        assert.equal(camp.status, 'tạm dừng')
      } finally { gateOpen = true }
    })

    await check('FB06 câu 605: bước chuyển Page không thấy nút (lượt không bị dừng) → FB06 mang câu của block, kèm mã ảnh của bước chuyển', async () => {
      const { out, camp } = await identityRun(null, { switchError: 'Không tìm thấy nút xem tất cả profile/page' })
      assert.deepEqual(out.map(o => o.error_code), ['err_fb_identity_switch_failed'], JSON.stringify(out))
      assert.equal(out[0].signal.message, 'Không tìm thấy nút xem tất cả profile/page')
      assert.match(String(out[0].signal.screenshotId), /^[0-9a-f-]{36}$/, 'có mã ảnh lỗi để hộp thư xin ảnh')
      const day = fs.readdirSync(path.join(userData, 'local-data', 'engine-screenshots')).sort().at(-1)
      const meta = JSON.parse(fs.readFileSync(path.join(userData, 'local-data', 'engine-screenshots', day, `${out[0].signal.screenshotId}.json`), 'utf8'))
      assert.equal(meta.stepKey, 'page_identity_switch', 'ảnh lúc bước chuyển hỏng (menu đang hiện gì), không phải ảnh của bước ném lại câu')
      assert.equal(camp.status, 'tạm dừng')
    })

    await check('FB06 câu 632: bước đọc tên danh tính lỗi trên trang → FB06 kèm mã ảnh', async () => {
      const { out } = await identityRun('Không lấy được tên Facebook identity hiện tại')
      assert.deepEqual(out.map(o => o.error_code), ['err_fb_identity_switch_failed'], JSON.stringify(out))
      assert.match(String(out[0].signal.screenshotId), /^[0-9a-f-]{36}$/)
    })

    await check('FB06 câu 631: bước đọc tên danh tính lỗi khi Facebook chuyển sang trang xác minh → FB04 (trạng thái đăng nhập), không phải FB06', async () => {
      const { out, camp, data } = await identityRun('Không tìm thấy nút mở menu profile/page hiện tại',
        { redirectTo: 'https://www.facebook.com/checkpoint/1501092823525282/?next=https%3A%2F%2Fwww.facebook.com%2F' })
      assert.deepEqual(out.map(o => [o.phase, o.error_code]), [['before_send', 'err_fb_checkpoint']], JSON.stringify(out))
      assert.doesNotMatch(String(camp.note ?? ''), /FB06/)
      assert.equal(data[0].status, 'chờ xử lý')
    })

    // V663 (thử thật 26/11 trên tài khoản có trang cá nhân và Page cùng tên): block chuyển về cần biết danh tính ban đầu là Page hay trang cá
    // nhân; Facebook tự xoá localStorage nên bộ lập lịch truyền originalIdentityIsPage (kết quả bước đọc tên) vào lượt chuyển về và dấu khôi phục.
    for (const isPage of [false, true]) {
      await check(`FB06 V663: danh tính ban đầu là ${isPage ? 'Page' : 'trang cá nhân'} → lượt chuyển về chạy riêng và dấu khôi phục mang originalIdentityIsPage = ${isPage}`, async () => {
        const before = globalThis.__fbTest.runs.length
        const markers = []
        const markerDir = path.join(userData, 'local-data', 'engine-facebook-identity')
        const { out } = await identityRun(null, { identityIsPage: isPage, onEvaluate: code => {
          if (code !== 'switchError' || !fs.existsSync(markerDir)) return
          for (const f of fs.readdirSync(markerDir)) markers.push(JSON.parse(fs.readFileSync(path.join(markerDir, f), 'utf8')))
        } })
        assert.deepEqual(out.map(o => o.error_code), [null], JSON.stringify(out))
        const restoreRuns = globalThis.__fbTest.runs.slice(before).filter(r => r.variables?.pageIdentityRestoreOnly === true)
        assert.equal(restoreRuns.length, 1, 'đóng lượt có đúng một lượt chuyển về')
        assert.equal(restoreRuns[0].variables.originalIdentityIsPage, isPage)
        assert.equal(restoreRuns[0].variables.originalIdentityName, 'Tài khoản gốc')
        // Dấu của các bài trước (lượt hoãn chuyển về khi máy sắp ngủ) còn trong thư mục: chỉ xét dấu của chiến dịch này.
        const own = markers.filter(m => m.campaignId === restoreRuns[0].campaignId)
        assert.ok(own.length >= 1 && own.every(m => m.originalIdentityIsPage === isPage), JSON.stringify(markers))
      })
    }

    await check('FB06 câu 631: trang đăng nhập lúc đọc tên danh tính → FB43', async () => {
      const { out } = await identityRun('Không tìm thấy nút mở menu profile/page hiện tại', { redirectTo: 'https://www.facebook.com/login/?next=%2F' })
      assert.deepEqual(out.map(o => o.error_code), ['err_engine_fb_logged_out'], JSON.stringify(out))
    })
  } finally {
    await db.end().catch(() => {})
    cluster.stop()
    fs.rmSync(out, { recursive: true, force: true })
    fs.rmSync(userData, { recursive: true, force: true })
  }
  console.log(`\n${checks} nhóm kiểm tra đạt${failed ? `, ${failed} lỗi` : ''}`)
  process.exit(failed ? 1 : 0)
}

main().catch(error => { console.error(error); process.exit(1) })
