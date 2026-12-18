// Quét link nhóm Zalo không còn proxy dự phòng (user chốt 18/12/2026). Trước đây, khi không vào được nhóm / nhóm chờ duyệt /
// không đọc được thành viên, runtime gọi lại `ginfo` của link qua proxy lấy từ setting `zalo.group_link.ginfo_proxy_url`, kèm
// cookie của tài khoản: Zalo thấy phiên của tài khoản từ một IP lạ. Nay chỉ đi bằng kết nối của chính tài khoản (proxy riêng nếu
// có), cách thường thất bại thì báo lỗi luôn, câu báo không nhắc proxy.
// Chạy đường thật của ZaloRuntimeService.getGroupMembersByLink (transpile + vm, mọi import khác là stub, API Zalo giả, không I/O
// production). Setting giả vẫn trả một proxy như dòng còn trên DB. Mỗi phần chạy trên bản trước khi sửa (BASE_REF, mặc định
// 505fda2a = dev_v2 lúc sửa) và bản hiện tại: bản trước phải đỏ, bản mới xanh.
//   node scripts/zalo-group-link-no-proxy-fallback-smoke.cjs
const assert = require('node:assert/strict')
const path = require('node:path')
const fs = require('node:fs')
const vm = require('node:vm')
const { execFileSync } = require('node:child_process')
const ts = require('typescript')

const root = path.resolve(__dirname, '..')
const baseline = process.env.BASE_REF || '505fda2a'
const SETTING_KEY = 'zalo.group_link.ginfo_proxy_url'
const GROUP_ID = '6784869142295974592'
const LINK = 'https://zalo.me/g/abcxyz'
const LINK_MEMBERS = ['16122276180319001', '16122276180319002']
const JOINED_MEMBERS = ['16122276180319011', '16122276180319012', '16122276180319013']

function sourceOf(relative, old) {
  if (!old) return fs.readFileSync(path.join(root, relative), 'utf8')
  try {
    return execFileSync('git', ['show', `${baseline}:${relative}`], { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })
  } catch {
    return null
  }
}

function loadRuntime(old) {
  const cache = new Map()
  const fallback = new Proxy({}, { get: (_, key) => key === '__esModule' ? false : class {} })
  function load(relative) {
    if (cache.has(relative)) return cache.get(relative)
    const source = sourceOf(relative, old)
    if (source === null) return null
    const exports = {}
    cache.set(relative, exports)
    const code = ts.transpileModule(source, {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 }
    }).outputText
    vm.runInNewContext(code, {
      exports, Error, Buffer, URL, URLSearchParams, AbortController, setTimeout, clearTimeout, setInterval, clearInterval,
      queueMicrotask, console: { log() {}, warn() {}, error() {} },
      require: id => {
        if (id === './zaloGroupMemberMapping') return load('src/main/services/zaloGroupMemberMapping.ts') || fallback
        if (id.startsWith('node:') || id === 'crypto') return require(id)
        return fallback
      }
    }, { filename: path.join(root, relative) })
    return exports
  }
  return load('src/main/services/zaloRuntimeService.ts').ZaloRuntimeService
}

function zaloError(message, code) {
  return Object.assign(new Error(message), { code })
}

// join: 'ok' | 'pending' (mã 240) | 'error' (mã 227); ginfo / getmg: 'ok' | 'fail'.
function fakeZaloApi({ join, ginfo, getmg }) {
  const calls = { custom: [], ginfoPages: [], getmg: 0, cookieReads: 0 }
  const api = {
    zpwServiceMap: { group: ['https://group.fixture'], profile: ['https://profile.fixture'] },
    async joinGroupLink() {
      if (join === 'pending') throw zaloError('Đang chờ duyệt', 240)
      if (join === 'error') throw zaloError('Link nhóm không hợp lệ', 227)
      return { ok: 1 }
    },
    async getGroupLinkInfo({ link, memberPage }) {
      calls.ginfoPages.push(memberPage)
      if (ginfo === 'fail') throw zaloError('Không đọc được link nhóm', 1)
      return {
        groupId: GROUP_ID,
        name: 'Nhóm link',
        link,
        totalMember: LINK_MEMBERS.length,
        currentMems: LINK_MEMBERS.map(id => ({ id, dName: `Người ${id}` }))
      }
    },
    custom(name, handler) {
      calls.custom.push(name)
      api[name] = props => handler({
        ctx: {
          imei: 'fixture-imei',
          userAgent: 'fixture-ua',
          cookie: { getCookieString: async () => { calls.cookieReads += 1; return 'zpw_sek=fixture' } }
        },
        props,
        utils: {
          makeURL: url => url,
          encodeAES: text => text,
          request: async (url, init) => ({ url, params: JSON.parse(init.body.get('params')) }),
          resolve: async ({ url, params }) => {
            if (url.endsWith('/api/group/getmg')) {
              calls.getmg += 1
              if (getmg === 'fail') throw zaloError('getmg lỗi', 1)
              return { gridInfoMap: { [GROUP_ID]: { groupId: GROUP_ID, name: 'Nhóm link', creatorId: JOINED_MEMBERS[0], adminIds: [], memberIds: JOINED_MEMBERS } } }
            }
            if (url.endsWith('/api/social/group/members')) {
              return {
                profiles: Object.fromEntries(params.friend_pversion_map.map(key => {
                  const id = key.replace(/_0$/, '')
                  return [key, { id, displayName: `Người ${id}`, zaloName: `Người ${id}`, type: 0 }]
                }))
              }
            }
            throw new Error(`Unexpected Zalo call ${url}`)
          }
        }
      })
    }
  }
  return { api, calls }
}

async function scan(ZaloRuntimeService, scenario) {
  const settingReads = []
  // Dòng setting vẫn còn trên DB (không đụng DB): bản mới không được đọc tới nó.
  const supabase = { getSystemSettingValue: async key => { settingReads.push(key); return '127.0.0.1:8080:user:pass' } }
  const { api, calls } = fakeZaloApi(scenario)
  const service = new ZaloRuntimeService(supabase, async () => null, () => {})
  service.ensureApi = async () => api
  let result = null
  let error = null
  try {
    result = await service.getGroupMembersByLink(11, LINK)
  } catch (err) {
    error = err
  }
  return { result, error, calls, settingReads }
}

function assertNoProxyRoute(run) {
  assert.deepEqual(run.settingReads, [], `đọc setting ${run.settingReads.join(', ')}`)
  assert.deepEqual(run.calls.custom.filter(name => /proxy/i.test(name)), [])
  assert.equal(run.calls.cookieReads, 0, 'đọc cookie tài khoản để gửi qua proxy khác')
  if (run.result) assert.equal(run.result.usedProxy, undefined)
}

function assertFailure(run, message) {
  assert.ok(run.error, 'phải báo lỗi')
  assert.equal(run.error.message, message)
  assert.doesNotMatch(run.error.message, /proxy/i)
}

async function runtimeChecks(old) {
  const ZaloRuntimeService = loadRuntime(old)
  const results = []
  const check = async (label, scenario, fn) => {
    try {
      fn(await scan(ZaloRuntimeService, scenario))
      results.push({ label, ok: true })
    } catch (error) {
      results.push({ label, ok: false, error: error.message })
    }
  }

  await check('vào nhóm được, getmg đọc đủ: giữ đường quét nhóm đã tham gia', { join: 'ok', ginfo: 'ok', getmg: 'ok' }, run => {
    assert.equal(run.error, null)
    assert.deepEqual(JSON.parse(JSON.stringify(run.result.members.map(member => member.zaloUid))), JOINED_MEMBERS)
    assert.equal(run.result.joinOutcome, 'joined')
    assertNoProxyRoute(run)
  })
  await check('getmg lỗi: đọc ginfo bằng kết nối của chính tài khoản, không qua proxy khác', { join: 'ok', ginfo: 'ok', getmg: 'fail' }, run => {
    assert.equal(run.error, null)
    assert.deepEqual(JSON.parse(JSON.stringify(run.result.members.map(member => member.zaloUid))), LINK_MEMBERS)
    assert.equal(run.result.joinOutcome, 'joined')
    assert.ok(run.calls.getmg >= 1)
    assert.ok(run.calls.ginfoPages.length >= 2, 'ginfo phải đi qua api của tài khoản')
    assertNoProxyRoute(run)
  })
  await check('nhóm chờ duyệt, ginfo lỗi: báo lỗi luôn, câu báo không nhắc proxy', { join: 'pending', ginfo: 'fail' }, run => {
    assertFailure(run, 'Tài khoản đã gửi yêu cầu tham gia group Zalo và chưa được duyệt. Vui lòng quét lại sau khi được duyệt.')
    assertNoProxyRoute(run)
  })
  await check('không vào được nhóm, ginfo lỗi: báo lỗi luôn, câu báo không nhắc proxy', { join: 'error', ginfo: 'fail' }, run => {
    assertFailure(run, 'Không tham gia được group Zalo từ link.')
    assertNoProxyRoute(run)
  })
  await check('vào nhóm được nhưng không đọc được thành viên: báo lỗi luôn, câu báo không nhắc proxy', { join: 'ok', ginfo: 'fail', getmg: 'fail' }, run => {
    assertFailure(run, 'Không lấy được danh sách thành viên group Zalo sau khi tham gia.')
    assertNoProxyRoute(run)
  })

  // Không còn chỗ nào trong source app đọc setting proxy dự phòng hoặc gọi ginfo qua proxy.
  const patterns = [SETTING_KEY, 'akaGetGroupLinkInfoWithProxy', 'proxy fallback cho quét link']
  const hits = []
  for (const pattern of patterns) {
    const args = ['grep', '-l', '-F', pattern]
    if (old) args.push(baseline)
    else args.push('--untracked')
    args.push('--', 'src', 'packages')
    try {
      hits.push(...execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim().split('\n').filter(Boolean))
    } catch {
      // git grep trả mã 1 khi không thấy.
    }
  }
  results.push(hits.length === 0
    ? { label: 'source không còn setting / custom API proxy dự phòng', ok: true }
    : { label: 'source không còn setting / custom API proxy dự phòng', ok: false, error: [...new Set(hits)].join(', ') })
  return results
}

async function main() {
  const report = {}
  for (const [label, old] of [['trước khi sửa', true], ['hiện tại', false]]) {
    report[label] = await runtimeChecks(old)
  }
  for (const [label, results] of Object.entries(report)) {
    console.log(`\n== ${label === 'trước khi sửa' ? `${label} (${baseline})` : label}`)
    for (const result of results) console.log(`${result.ok ? 'PASS' : 'FAIL'} ${result.label}${result.ok ? '' : ` — ${result.error.split('\n')[0]}`}`)
  }
  const before = report['trước khi sửa']
  const after = report['hiện tại']
  const failedBefore = before.filter(result => !result.ok).length
  const failedAfter = after.filter(result => !result.ok).length
  console.log(`\nTrước khi sửa: ${failedBefore}/${before.length} đỏ (phải > 0). Hiện tại: ${after.length - failedAfter}/${after.length} xanh.`)
  if (failedAfter > 0) throw new Error(`${failedAfter} kiểm tra đỏ trên bản hiện tại`)
  if (failedBefore === 0) throw new Error('Bản trước khi sửa không đỏ: bài kiểm không bắt được lỗi')
  console.log('PASS zalo-group-link-no-proxy-fallback-smoke')
}

main().catch(error => { console.error(error); process.exitCode = 1 })
