// Chuyển về danh tính ban đầu sau khi chạy bằng Page (FB07), các ca tìm ra ngày 29/11/2026 trên máy Mac của một khách:
//  1. Hạn chuyển về đếm theo thời gian máy thức: máy ngủ giữa chừng không làm hết hạn.
//  2. Hết hạn khi block đang chờ trang (navigate / evaluate không nghe tín hiệu huỷ): lượt kết thúc ngay, không treo; câu lỗi cho khách đọc được.
//  3. Lượt khôi phục từ dấu thử 2 lần; lần 2 đạt thì không báo lỗi.
//  4. Đóng lượt khi máy sắp ngủ: không chuyển về lúc đó, giữ dấu trên máy cho lượt kế.
//  5. Lượt chưa chuyển sang Page (vừa báo FB07) không xoá dấu của lượt trước; dấu hỏng đủ 2 lượt mới bỏ.
// Chạy: node scripts/facebook-page-identity-restore-smoke.cjs   (--legacy-ref <git ref> để chạy cùng ca trên bản cũ, phải hỏng)
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { execFileSync } = require('node:child_process')
const ts = require('typescript')
const { STATE_BLOCK_NAME, STATE_BLOCK_CODE } = require('./facebook-page-identity-workflow.cjs')
const root = path.resolve(__dirname, '..')
const fixture = require('./fixtures/facebook-page-identity-live-graphs.json')
const migration = fs.readFileSync(path.join(root, 'migrations/migration_v284_facebook_campaign_run_as_page.sql'), 'utf8')
const patches = JSON.parse(migration.match(/\$patch\$([\s\S]*?)\$patch\$/)[1])

const legacyIndex = process.argv.indexOf('--legacy-ref')
const legacyRef = legacyIndex > 0 ? process.argv[legacyIndex + 1] : null
const source = relative => legacyRef
  ? execFileSync('git', ['show', `${legacyRef}:${relative}`], { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
  : fs.readFileSync(path.join(root, relative), 'utf8')

const compile = (relative, mocks = {}) => {
  const code = ts.transpileModule(source(relative), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }).outputText
  const module = { exports: {} }
  new Function('require', 'module', 'exports', code)(name => {
    if (name in mocks) return mocks[name]
    if (name.startsWith('.') && mocks['*']) return mocks['*']
    if (name.startsWith('.')) throw new Error(`Unexpected runtime dependency ${name} in ${relative}`)
    return require(name)
  }, module, module.exports)
  return module.exports
}

const monotonic = compile('src/shared/monotonicNow.ts')
const { BlockExecutor } = compile('src/main/v2/runtime/blockExecutor.ts', {
  './blockHelpers': {
    createBlockHelpers: (log, runtime) => ({
      log,
      // Như helpers.sleep thật: chỉ thấy tín hiệu huỷ ở lần sleep.
      sleep: (ms, signal) => new Promise((resolve, reject) => {
        if (signal?.aborted) return reject(new Error('Block bị huỷ trước khi sleep'))
        const timer = setTimeout(resolve, ms)
        signal?.addEventListener('abort', () => { clearTimeout(timer); reject(new Error('Block bị huỷ trong khi sleep')) }, { once: true })
      }),
      ...runtime
    })
  },
  '../../../shared/monotonicNow': monotonic
})
let blockMap = new Map()
const { WorkflowEngineV2 } = compile('src/main/v2/runtime/workflowEngine.ts', {
  './blockExecutor': { BlockExecutor },
  '../../data/repositories/blockRepository': { getBlock: async id => blockMap.get(id), getBlockByName: async name => [...blockMap.values()].find(b => b.name === name) },
  '../../data/repositories/workflowV2Repository': {}, '../../data/repositories/runV2Repository': {}
})
const identityModule = compile('src/main/services/facebookCampaignPageIdentity.ts')
const { FacebookCampaignPageIdentity } = identityModule

const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'fb-identity-restore-'))
const markerModule = compile('src/main/engineAdapters/facebook/identityMarker.ts', { electron: { app: { getPath: () => userData } } })
const stub = new Proxy({}, { get: () => function Stub() {} })
const { CampaignScheduler } = compile('src/main/services/campaignScheduler.ts', {
  './facebookCampaignPageIdentity': identityModule,
  '../engineAdapters/facebook/identityMarker': markerModule,
  '*': stub
})

const original = fixture.workflows.find(w => w.id === 284)
function environment(options = {}) {
  const patch = patches.find(p => p.id === original.id)
  const workflow = { ...original, nodes: [...original.nodes, ...patch.nodes], edges: [...original.edges, ...patch.edges],
    defaultVariables: { ...original.defaultVariables, ...patch.default_variables } }
  const stats = { switches: [], restores: 0, activeIdentity: 'Profile', pageCalls: 0 }
  blockMap = new Map()
  for (const node of workflow.nodes) {
    let code = `return { value: ${JSON.stringify(node.id)} }`
    if (node.blockName === 'fb_get_current_identity_name') code = `vars.originalIdentityName = 'Profile'; return { ok: true, identityName: 'Profile', isPage: false }`
    // Như block chuyển danh tính thật: mở trang trước (lời gọi không nghe tín hiệu huỷ), bắt lỗi rồi ném lại khi tín hiệu đã bật.
    if (node.blockName === 'fb_switch_identity_by_name') code = `
      const restore = input.useOriginalIdentity === true
      try {
        if (restore) await page.navigate('https://facebook.com')
        return await helpers.switchIdentity(restore, restore ? vars.originalIdentityName : vars[input.identityNameFromVars])
      } catch (e) {
        if (signal && signal.aborted) throw e
        return { ok: false, message: 'Có lỗi xảy ra khi chọn page/profile: ' + e.message }
      }`
    if (node.blockName === STATE_BLOCK_NAME) code = STATE_BLOCK_CODE
    blockMap.set(node.blockId, { id: node.blockId, name: node.blockName, kind: node.systemType ? 'system' : 'js', code, defaultConfig: {} })
  }
  const runtimeHelpers = {
    switchIdentity: async (restore, name) => {
      stats.switches.push({ restore, name })
      if (restore) {
        stats.restores++
        if (options.failRestores && stats.restores <= options.failRestores) return { ok: false, message: 'Switch failed' }
      }
      stats.activeIdentity = name
      return { ok: true, identityName: name }
    }
  }
  const engine = new WorkflowEngineV2()
  const campaign = { id: 1, accountId: 2, organizationId: 3, actionId: 'facebook_group_post', extraSettings: { runAsPage: true, runAsPageUid: '101', runAsPageName: 'Page A' } }
  const session = new FacebookCampaignPageIdentity(campaign, workflow)
  const page = {
    isConnected: () => true,
    getURL: () => 'https://www.facebook.com/',
    navigate: () => { stats.pageCalls++; return options.navigate ? options.navigate(stats.pageCalls) : Promise.resolve() }
  }
  session.page = page
  const context = { persist: false, signal: new AbortController().signal, runtimeHelpers, onStepProgress: step => session.observe(step) }
  const vars = { ...workflow.defaultVariables, commentIterations: [], enablePostLike: false, enableComment: false, groupPostSubmitted: true, copyContentFromSource: false }
  const run = (w, v, p, ctx) => engine.run(w, v, p, { ...ctx, persist: false, runtimeHelpers })
  return { workflow, engine, stats, session, page, context, campaign, run,
    target: () => engine.run(workflow, { ...vars, ...session.variables() }, page, context),
    restore: opts => session.restore(run, context, opts) }
}

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))
const never = () => new Promise(() => {})

async function main() {
  // 1. Hẹn giờ theo thời gian máy thức.
  if (!legacyRef) {
    const { startAwakeTimer } = identityModule
    let clock = 0, fired = 0
    const realSetInterval = global.setInterval, realClearInterval = global.clearInterval
    let tick = null
    global.setInterval = fn => { tick = fn; return 1 }
    global.clearInterval = () => { tick = null }
    try {
      startAwakeTimer(10_000, () => { fired++ }, () => clock)
      for (let i = 0; i < 5; i++) { clock += 1000; tick() }
      clock += 15 * 60_000; tick()                       // máy ngủ 15 phút: chỉ tính 2 giây
      assert.equal(fired, 0, 'máy ngủ 15 phút không làm hết hạn')
      for (let i = 0; i < 2; i++) { clock += 1000; tick() }
      assert.equal(fired, 0)
      clock += 1000; tick()
      assert.equal(fired, 1, 'hết hạn sau đủ 10 giây máy thức')
      assert.equal(tick, null, 'hẹn giờ tự dừng sau khi hết hạn')
    } finally { global.setInterval = realSetInterval; global.clearInterval = realClearInterval }
    console.log('PASS hạn chuyển về chỉ đếm lúc máy thức (ngủ 15 phút không tính)')
  }

  // 2. Hết hạn khi block đang chờ mở trang: phải kết thúc ngay với câu đọc được, không treo.
  {
    const env = environment({ navigate: never })
    assert.equal((await env.target()).status, 'completed')
    assert.equal(env.stats.activeIdentity, 'Page A')
    const started = Date.now()
    const outcome = await Promise.race([
      env.restore({ budgetMs: 1500 }).then(() => 'ok', error => error),
      sleep(legacyRef ? 4000 : 8000).then(() => 'hang')
    ])
    assert.notEqual(outcome, 'hang', 'lượt chuyển về treo sau khi hết hạn')
    assert(outcome instanceof Error)
    assert.match(outcome.message, /Facebook phản hồi quá chậm/)
    assert(Date.now() - started < 6000)
    console.log('PASS hết hạn giữa lúc chờ trang: kết thúc ngay, câu lỗi "Facebook phản hồi quá chậm."')
  }

  // 3. Thử 2 lần: lần đầu hỏng, lần hai đạt.
  {
    const env = environment({ failRestores: 1 })
    await env.target()
    await env.restore({ attempts: 2 })
    assert.equal(env.stats.restores, 2)
    assert.equal(env.stats.activeIdentity, 'Profile')
    const once = environment({ failRestores: 1 })
    await once.target()
    await assert.rejects(once.restore(), /Switch failed/)
    assert.equal(once.stats.restores, 1, 'mặc định vẫn một lần thử')
    console.log('PASS lượt khôi phục thử 2 lần; mặc định 1 lần như cũ')
  }

  // 4 + 5. Bộ lập lịch thật: đóng lượt lúc máy sắp ngủ, và lượt chưa chuyển gì không xoá dấu của lượt trước.
  const schedulerFor = (env, gate) => {
    const scheduler = new CampaignScheduler({ getAccount: async () => ({ id: 2, status: 'chờ xử lý' }), updateRunningDesktopCampaign: async () => null },
      {}, { webContents: { send() {} } })
    Object.assign(scheduler, { running: true, startWorkGate: gate, logCampaignProgress: async () => {}, broadcastCampaignUpdate() {},
      setBackgroundPreviewOverride() {}, startBackgroundPreview() {}, stopBackgroundPreview() {},
      engineV2: { run: (w, v, p, context) => env.run(w, v, p, context) } })
    scheduler.facebookPageIdentities.set(env.campaign.id, env.session)
    return scheduler
  }
  const unitOf = env => ({ account: { id: 2, name: 'Tài khoản' }, campaign: env.campaign, pageIdentity: env.session, closed: false, lastTarget: null })
  const marker = { campaignId: 1, workflowId: original.id, originalIdentityName: 'Profile', originalIdentityIsPage: false }
  {
    // Máy sắp ngủ: không chạy bước chuyển về, dấu còn nguyên.
    const env = environment()
    await env.target()
    markerModule.clearFacebookIdentityMarker(2)
    const scheduler = schedulerFor(env, () => false)
    await scheduler.closeFacebookEngineUnit(unitOf(env), null)
    assert.equal(env.stats.restores, 0, 'máy sắp ngủ thì không chuyển về lúc đóng lượt')
    assert.equal(env.stats.activeIdentity, 'Page A')
    assert.deepEqual(markerModule.readFacebookIdentityMarker(2), marker, 'dấu được giữ cho lượt kế')

    // Máy thức: chuyển về và xoá dấu như trước.
    const awake = environment()
    await awake.target()
    markerModule.writeFacebookIdentityMarker(2, marker)
    await schedulerFor(awake, () => true).closeFacebookEngineUnit(unitOf(awake), null)
    assert.equal(awake.stats.activeIdentity, 'Profile')
    assert.equal(markerModule.readFacebookIdentityMarker(2), null)
    console.log('PASS đóng lượt lúc máy sắp ngủ giữ dấu, không chuyển về; máy thức thì chuyển về và xoá dấu')
  }
  {
    // Lượt chưa chuyển sang Page (vừa báo FB07 vì không chuyển về được theo dấu) đóng lại: dấu của lượt trước phải còn.
    const env = environment()
    markerModule.writeFacebookIdentityMarker(2, marker)
    await schedulerFor(env, () => true).closeFacebookEngineUnit(unitOf(env), null)
    assert.deepEqual(markerModule.readFacebookIdentityMarker(2), marker, 'lượt chưa chuyển gì không được xoá dấu của lượt trước')
    if (!legacyRef) {
      assert.equal(markerModule.recordFacebookIdentityRestoreFailure(2, marker), true)
      const kept = markerModule.readFacebookIdentityMarker(2)
      assert.equal(kept.restoreFailures, 1)
      assert.equal(markerModule.recordFacebookIdentityRestoreFailure(2, kept), false)
      assert.equal(markerModule.readFacebookIdentityMarker(2), null, 'hỏng đủ 2 lượt thì bỏ dấu')
    }
    console.log('PASS lượt báo FB07 giữ dấu cho lượt kế; hỏng đủ 2 lượt mới bỏ dấu')
  }
}

main().then(() => { fs.rmSync(userData, { recursive: true, force: true }) }, error => {
  fs.rmSync(userData, { recursive: true, force: true })
  console.error(error)
  process.exitCode = 1
})
