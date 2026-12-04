#!/usr/bin/env node
/*
 * Bài kiểm phần Desktop của "đồng bộ Nhóm data có ngày kết thúc" (V723):
 *   1. src/shared/dataGroupSync.ts trùng từng byte bản WebApp (WEBAPP_REPO, bỏ qua nếu không đặt).
 *   2. Khối giao diện + hàm dùng chung của hai form (DataGroupSyncFields.tsx): giá trị gửi lúc lưu, lỗi, khi nào gọi RPC,
 *      ô / câu hiện ra.
 *   3. Repository gọi RPC aka_agent_set_campaign_data_group_sync: tham số, DB chưa có RPC thì null, câu lỗi cho khách.
 * Chạy: WEBAPP_REPO=<checkout akaAgentWebApp> node scripts/data-group-sync-end/desktop-smoke.cjs
 */
const fs = require('fs')
const path = require('path')
const crypto = require('crypto')
const assert = require('assert/strict')
const esbuild = require('esbuild')

const ROOT = path.resolve(__dirname, '../..')
let passed = 0
const results = []
async function step(name, fn) {
  try {
    await fn()
    passed += 1
    results.push(`PASS ${name}`)
  } catch (error) {
    results.push(`FAIL ${name}: ${error && error.stack ? error.stack : error}`)
  }
}

function md5(file) {
  return crypto.createHash('md5').update(fs.readFileSync(file)).digest('hex')
}

// Bản dựng đặt trong repo để require('react') tìm thấy node_modules; xoá khi kết thúc.
const BUILD_DIR = fs.mkdtempSync(path.join(ROOT, '.dgsync-smoke-'))
process.on('exit', () => fs.rmSync(BUILD_DIR, { recursive: true, force: true }))
let bundleIndex = 0
async function bundle(entry, plugins = []) {
  bundleIndex += 1
  const out = path.join(BUILD_DIR, `bundle-${bundleIndex}.cjs`)
  await esbuild.build({
    entryPoints: [entry],
    outfile: out,
    bundle: true,
    platform: 'node',
    format: 'cjs',
    jsx: 'automatic',
    external: ['react', 'react-dom', 'react/jsx-runtime'],
    nodePaths: [path.join(ROOT, 'node_modules')],
    logLevel: 'silent',
    plugins
  })
  return out
}

function todayVn() {
  return new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10)
}
function addDays(key, days) {
  const [y, m, d] = key.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d) + days * 86400_000).toISOString().slice(0, 10)
}

async function main() {
  const today = todayVn()

  await step('hợp đồng chép nguyên văn từ WebApp', () => {
    const webRepo = process.env.WEBAPP_REPO
    if (!webRepo) {
      results.push('SKIP so md5 (chưa đặt WEBAPP_REPO)')
      return
    }
    const desktop = path.join(ROOT, 'src/shared/dataGroupSync.ts')
    const web = path.join(webRepo, 'packages/control-api/src/dataGroupSync.ts')
    assert.equal(md5(desktop), md5(web), 'src/shared/dataGroupSync.ts khác bản WebApp')
  })

  const calls = []
  global.window = {
    electronAPI: {
      setCampaignDataGroupSync: async request => { calls.push(request); return null }
    }
  }
  const ui = require(await bundle(path.join(ROOT, 'src/renderer/src/components/CampaignPanels/DataGroupSyncFields.tsx')))
  const React = require(path.join(ROOT, 'node_modules/react'))
  const { renderToStaticMarkup } = require(path.join(ROOT, 'node_modules/react-dom/server'))

  await step('giá trị gửi lúc lưu', () => {
    assert.deepEqual(ui.resolveDataGroupSyncChoice({}, { scheduleType: 'daily' }, today), { enabled: true, endDate: addDays(today, 30) })
    assert.deepEqual(
      ui.resolveDataGroupSyncChoice({ dataGroupSyncEnabled: true, dataGroupSyncEndDate: '' }, { scheduleType: 'weekly', scheduleEndDate: addDays(today, 10) }, today),
      { enabled: true, endDate: addDays(today, 10) }
    )
    assert.deepEqual(
      ui.resolveDataGroupSyncChoice({ dataGroupSyncEndDate: addDays(today, 3) }, { scheduleType: 'weekly', scheduleEndDate: addDays(today, 10) }, today),
      { enabled: true, endDate: addDays(today, 3) }
    )
    assert.deepEqual(ui.resolveDataGroupSyncChoice({ dataGroupSyncEnabled: false, dataGroupSyncEndDate: addDays(today, 3) }, { scheduleType: 'daily' }, today), { enabled: false, endDate: '' })
  })

  await step('kiểm lúc lưu: hôm nay tới hôm nay + 365, không so ngày kết thúc chiến dịch', () => {
    assert.equal(ui.dataGroupSyncChoiceError({ enabled: true, endDate: today }, today), null)
    assert.equal(ui.dataGroupSyncChoiceError({ enabled: true, endDate: addDays(today, 365) }, today), null)
    assert.equal(ui.dataGroupSyncChoiceError({ enabled: true, endDate: addDays(today, 366) }, today), 'Ngày kết thúc đồng bộ tối đa sau 365 ngày kể từ hôm nay.')
    assert.equal(ui.dataGroupSyncChoiceError({ enabled: true, endDate: addDays(today, -1) }, today), 'Ngày kết thúc đồng bộ phải từ hôm nay trở đi.')
    assert.equal(ui.dataGroupSyncChoiceError({ enabled: false, endDate: '' }, today), null)
  })

  await step('form Sửa chỉ gọi khi khác trạng thái đã lưu', () => {
    const date = addDays(today, 5)
    assert.equal(ui.dataGroupSyncEditChanged({ enabled: true, endDate: date }, null), false, 'chưa đọc được nguồn thì không đụng')
    assert.equal(ui.dataGroupSyncEditChanged({ enabled: true, endDate: date }, { status: 'active', syncEndDate: date }), false)
    assert.equal(ui.dataGroupSyncEditChanged({ enabled: true, endDate: date }, { status: 'active', syncEndDate: null }), true, 'chiến dịch cũ chưa có ngày: lưu là ghi ngày')
    assert.equal(ui.dataGroupSyncEditChanged({ enabled: true, endDate: addDays(today, 6) }, { status: 'active', syncEndDate: date }), true)
    assert.equal(ui.dataGroupSyncEditChanged({ enabled: false, endDate: '' }, { status: 'stopped', syncEndDate: date }), false)
    assert.equal(ui.dataGroupSyncEditChanged({ enabled: true, endDate: date }, { status: 'stopped', syncEndDate: date }), true, 'tích lại nguồn đã dừng')
    assert.equal(ui.dataGroupSyncEditChanged({ enabled: false, endDate: '' }, { status: 'active', syncEndDate: date }), true)
    assert.equal(ui.dataGroupSyncEditChanged({ enabled: true, endDate: date }, { status: 'baselining', syncEndDate: date }), false)
  })

  await step('lời gọi RPC sau khi gắn nguồn và khi sửa', async () => {
    calls.length = 0
    await ui.applyDataGroupSyncAfterBind(7, { enabled: false, endDate: '' }, 'r:7:sync')
    await ui.applyDataGroupSyncAfterBind(8, { enabled: true, endDate: addDays(today, 2) }, 'r:8:sync')
    await ui.applyDataGroupSyncOnEdit(9, { enabled: true, endDate: addDays(today, 2) }, { status: 'active', syncEndDate: addDays(today, 2) }, 'r:9:sync')
    await ui.applyDataGroupSyncOnEdit(9, { enabled: false, endDate: '' }, { status: 'active', syncEndDate: addDays(today, 2) }, 'r:9b:sync')
    assert.deepEqual(calls, [
      { campaignId: 7, enabled: false, endDate: null, initial: true, requestId: 'r:7:sync' },
      { campaignId: 8, enabled: true, endDate: addDays(today, 2), initial: true, requestId: 'r:8:sync' },
      { campaignId: 9, enabled: false, endDate: null, initial: false, requestId: 'r:9b:sync' }
    ])
  })

  await step('ô và câu hiện ra', () => {
    const render = props => renderToStaticMarkup(React.createElement(ui.DataGroupSyncFields, { onChange: () => {}, ...props }))
    const checked = render({ values: {}, scheduleType: 'daily', isCreating: true })
    assert.ok(checked.includes('Liên tục đồng bộ data mới từ nhóm vào chiến dịch'))
    assert.ok(checked.includes('Ngày kết thúc đồng bộ'))
    assert.ok(checked.includes(`min="${today}"`) && checked.includes(`max="${addDays(today, 365)}"`), 'ô ngày chặn quá 365 ngày')
    assert.ok(checked.includes(`value="${addDays(today, 30)}"`))
    const creatingOff = render({ values: { dataGroupSyncEnabled: false }, scheduleType: 'daily', isCreating: true })
    assert.ok(creatingOff.includes('Chỉ lấy data đang có trong nhóm lúc tạo chiến dịch. Data thêm vào nhóm sau đó không vào chiến dịch.'))
    assert.ok(!creatingOff.includes('type="date"'))
    const editingOff = render({ values: { dataGroupSyncEnabled: false }, scheduleType: 'daily', isCreating: false })
    assert.ok(!editingOff.includes('Chỉ lấy data'), 'form Sửa không hiện câu lúc tạo')
    const dialog = renderToStaticMarkup(React.createElement(ui.DataGroupSyncReopenDialog, {
      scheduleType: 'monthly', scheduleEndDate: addDays(today, 40), onCancel: () => {}, onConfirm: async () => {}
    }))
    for (const text of ['Nhận data mới trở lại', 'Chọn ngày kết thúc đồng bộ mới.', 'Huỷ', 'Nhận data mới']) {
      assert.ok(dialog.includes(text), text)
    }
    assert.ok(dialog.includes(`value="${addDays(today, 40)}"`))
  })

  // Repository: supabase client giả.
  let rpcImpl = async () => ({ data: null, error: null })
  const rpcCalls = []
  const stubPlugin = {
    name: 'stubs',
    setup(build) {
      build.onResolve({ filter: /\/supabaseClient$/ }, () => ({ path: 'supabaseClient', namespace: 'stub' }))
      build.onResolve({ filter: /\/currentUser$/ }, () => ({ path: 'currentUser', namespace: 'stub' }))
      build.onResolve({ filter: /\/groupSharingRepository$/ }, () => ({ path: 'groupSharing', namespace: 'stub' }))
      build.onLoad({ filter: /.*/, namespace: 'stub' }, args => {
        if (args.path === 'supabaseClient') {
          return { contents: 'module.exports = { getSupabaseClient: () => ({ rpc: (name, params) => globalThis.__dgsyncRpc(name, params) }) }', loader: 'js' }
        }
        if (args.path === 'currentUser') {
          return { contents: "module.exports = { requireCurrentUser: () => ({ staffId: 11, organizationId: 22 }), requireCurrentUserCredentials: () => ({ username: 'u', password: 'p' }) }", loader: 'js' }
        }
        return { contents: 'module.exports = { invokeGroupSharing: async () => null }', loader: 'js' }
      })
    }
  }
  globalThis.__dgsyncRpc = async (name, params) => { rpcCalls.push({ name, params }); return rpcImpl(name, params) }
  const repo = require(await bundle(path.join(ROOT, 'src/main/data/repositories/dataGroupRepository.ts'), [stubPlugin]))

  await step('repository: tham số, ánh xạ nguồn', async () => {
    rpcImpl = async () => ({
      data: { id: 1, campaign_id: 5, group_id: 9, baseline_revision: 2, status: 'active', sync_end_date: '2027-01-03', sync_once: false },
      error: null
    })
    const source = await repo.setCampaignDataGroupSync({ campaignId: 5, enabled: true, endDate: '2027-01-03', initial: false, requestId: 'x' })
    assert.equal(rpcCalls.at(-1).name, 'aka_agent_set_campaign_data_group_sync')
    assert.deepEqual(rpcCalls.at(-1).params, {
      p_staff_id: 11, p_organization_id: 22, p_auth_username: 'u', p_auth_password: 'p',
      p_campaign_id: 5, p_sync_enabled: true, p_sync_end_date: '2027-01-03', p_initial: false, p_request_id: 'x'
    })
    assert.equal(source.syncEndDate, '2027-01-03')
    assert.equal(source.syncOnce, false)
    await repo.setCampaignDataGroupSync({ campaignId: 5, enabled: false, endDate: '2027-01-03', initial: true, requestId: 'y' })
    assert.equal(rpcCalls.at(-1).params.p_sync_end_date, null)
  })

  await step('repository: DB chưa có V723 thì null, lỗi ngày ra câu cho khách', async () => {
    rpcImpl = async () => ({ data: null, error: { code: 'PGRST202', message: 'Could not find the function public.aka_agent_set_campaign_data_group_sync(...)' } })
    assert.equal(await repo.setCampaignDataGroupSync({ campaignId: 5, enabled: true, endDate: '2027-01-03', initial: true, requestId: 'z' }), null)
    rpcImpl = async () => ({ data: null, error: { code: 'P0001', message: 'data_group_sync_end_date_too_far' } })
    await assert.rejects(
      repo.setCampaignDataGroupSync({ campaignId: 5, enabled: true, endDate: '2099-01-01', initial: true, requestId: 'z' }),
      /Ngày kết thúc đồng bộ tối đa sau 365 ngày kể từ hôm nay\./
    )
    rpcImpl = async () => ({ data: null, error: { code: 'P0001', message: 'data_group_campaign_terminal' } })
    await assert.rejects(repo.setCampaignDataGroupSync({ campaignId: 5, enabled: true, endDate: '2027-01-03', initial: false, requestId: 'z' }))
  })

  for (const line of results) console.log(line)
  const failed = results.filter(line => line.startsWith('FAIL')).length
  console.log(`\n${passed} đạt, ${failed} hỏng`)
  process.exit(failed ? 1 : 0)
}

main().catch(error => {
  console.error(error)
  process.exit(1)
})
