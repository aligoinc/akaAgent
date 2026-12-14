const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const { resolve } = require('node:path')
const ts = require('typescript')

function load(file, imports = {}) {
  const mod = { exports: {} }
  const source = ts.transpileModule(readFileSync(resolve(__dirname, '..', file), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 }
  }).outputText
  new Function('require', 'module', 'exports', source)(id => {
    if (id in imports) return imports[id]
    throw new Error(`Unexpected dependency ${id}`)
  }, mod, mod.exports)
  return mod.exports
}
const shared = load('src/shared/campaignPendingReason.ts')
const listingPost = load('src/shared/listingPost.ts')
const listingPostRun = load('src/shared/listingPostRun.ts', { './listingPost': listingPost })
const randomChecks = load('src/shared/facebookRandomRunDiagnostics.ts', { './facebookRandomRun': load('src/shared/facebookRandomRun.ts') })
const base = { id: 1, name: 'Pending', actionId: 'facebook_message_uid', accountId: 2,
  status: 'chờ xử lý', note: null, isDelete: false, schedule: '2026-10-12T02:00:00Z',
  scheduleType: 'daily', updatedAt: '2026-10-12T01:00:00.123456Z', extraSettings: {} }
const accountBase = { id: 2, name: 'Account', flatformType: 'facebook', status: 'chờ xử lý', loginStatus: 'đã đăng nhập',
  isActive: true, isDelete: false, isZaloServer: false, isZaloShowWeb: false }
const user = { staffId: 9, organizationId: 1, entitlements: {}, useTestWorkflow: false }
let campaign, account, hasClaim, hasOperation, input, busy, source, clock, authorized, access, readCount, changeOnFinish, trace, action
let randomRun, randomChange, accountReads
let runtimeBusy, runtimeBusyAfter
function reset() {
  campaign = { ...base }; account = { ...accountBase }; hasClaim = hasOperation = source = false
  input = 'due'; busy = null; clock = '2026-10-12T03:00:00Z'; authorized = true
  access = { isActive: true, timeAllowed: true }; readCount = 0; changeOnFinish = null; trace = []
  action = { id: base.actionId, name: 'Nhắn tin UID', workflowId: 12 }
  randomRun = { enabled: false, config: null }; randomChange = null; accountReads = 0
  runtimeBusy = null; runtimeBusyAfter = undefined
}
const reads = {
  readPendingReasonCampaign: async () => { readCount++; return { campaign: readCount > 1 && changeOnFinish ? { ...campaign, ...changeOnFinish } : campaign, hasClaim } },
  readPendingReasonAccount: async () => ({ account, hasOperation, randomRun: ++accountReads > 1 && randomChange ? randomChange : randomRun }),
  readPendingReasonAction: async () => action,
  readBusyCampaign: async () => busy,
  readPendingInputAvailability: async () => input === 'future' ? { state: input, scheduledAt: '2026-10-12T04:00:00Z' } : { state: input },
  hasPendingFindDataSource: async () => source,
  countBusyBrowserAccounts: async () => 0,
  hasPendingReasonWorkflow: async () => true
}
const service = load('src/main/services/campaignPendingReasonService.ts', {
  '../../shared/campaignPendingReason': shared,
  '../../shared/facebookRandomRunDiagnostics': randomChecks,
  '../../shared/zaloShareRepeat': load('src/shared/zaloShareRepeat.ts'),
  '../../shared/campaignNextDayStart': load('src/shared/campaignNextDayStart.ts'),
  '../../shared/webScan': load('src/shared/webScan.ts'),
  '../../shared/listingPost': listingPost,
  '../../shared/listingPostRun': listingPostRun,
  '../data/currentUser': { requireCurrentUser: () => user, requireCurrentUserCredentials: () => ({ username: 'fixture', password: 'fixture' }) },
  '../data/repositories/runtimeClockRepository': { getDatabaseRuntimeClock: async () => ({ dbNow: clock }) },
  '../data/repositories/entitlementRepository': { canUseCampaignActionWithEntitlements: () => authorized,
    canUseAccountWithEntitlementsAndCapabilities: () => authorized, getUserZaloAccountCapabilities: () => ({}) },
  '../data/repositories/staffManagementRepository': { readStaffAccess: async () => access },
  '../data/repositories/browserRunLimitsRepository': { getBrowserRunLimits: async () => ({ facebookMax: null, zaloWebMax: null }) },
  '../data/repositories/campaignPendingReasonRepository': reads,
  '../data/repositories/campaignPendingChatLimitRepository': { readChatPendingLimitReason: () => { throw new Error('Unexpected akaChat path') } }
})
const runtime = { busyReason: () => readCount > 1 && runtimeBusyAfter !== undefined ? runtimeBusyAfter : runtimeBusy, readinessReason: () => null, configurationReason: () => null,
  limitReason: async () => { trace.push('limit-read'); return null } }
const inspect = () => service.inspectPendingCampaign(1, runtime, new AbortController().signal)

async function verifyIpcBoundary() {
  const auth = load('src/main/data/currentUser.ts', { 'node:async_hooks': require('node:async_hooks') })
  const deadline = load('src/main/services/requestDeadline.ts')
  let handler, count = 0, delay = 1000, fail = false
  const pending = []
  const window = { webContents: { mainFrame: {} } }
  const event = { sender: window.webContents, senderFrame: window.webContents.mainFrame }
  const ipc = load('src/main/ipc/handlers/campaignPendingReasonHandlers.ts', {
    electron: { ipcMain: { handle: (_, callback) => { handler = callback } } },
    '../../../shared/campaignPendingReason': shared,
    '../../data/currentUser': auth,
    '../../services/requestDeadline': { withRequestDeadline: (signal, run) => deadline.withRequestDeadline(signal, run, delay) }
  })
  ipc.registerCampaignPendingReasonHandlers(window, { inspectPendingReason: async id => {
    count++
    if (fail) throw new Error('private transport details')
    return new Promise(resolve => pending.push(() => resolve({ campaignId: id, message: 'fixture reason', version: 'v1' })))
  } })
  const login = () => { auth.setCurrentUser({ staffId: 9, organizationId: 1 }); auth.setCurrentUserCredentials({ username: 'fixture', password: 'fixture' }) }
  login()
  await assert.rejects(handler({ ...event, senderFrame: {} }, 1), /không hợp lệ/)
  await assert.rejects(handler({ ...event, sender: {} }, 1), /không hợp lệ/)
  await assert.rejects(handler(event, -1), /không hợp lệ/)
  assert.equal(count, 0)
  const first = handler(event, 1), duplicate = handler(event, 1)
  await Promise.resolve(); assert.equal(count, 1)
  pending.shift()(); assert.deepEqual(await first, await duplicate)
  const obsolete = handler(event, 1)
  await Promise.resolve(); auth.setCurrentUser(null); login(); pending.shift()()
  assert.equal((await obsolete).message, null, 'same-staff relogin must invalidate the old credentials')
  const burst = [1, 2, 3, 4].map(id => handler(event, id))
  await assert.rejects(handler(event, 5), error => error.message === shared.CAMPAIGN_PENDING_REASON_UNAVAILABLE)
  while (pending.length) pending.shift()()
  await Promise.all(burst)
  fail = true
  await assert.rejects(handler(event, 1), error => error.message === shared.CAMPAIGN_PENDING_REASON_UNAVAILABLE)
  fail = false; delay = 10
  await assert.rejects(handler(event, 1), error => error.message === shared.CAMPAIGN_PENDING_REASON_UNAVAILABLE)
  pending.shift()() // Consume late transport completion after deadline.
  auth.setCurrentUser(null)
  await assert.rejects(handler(event, 1), /Chưa đăng nhập/)
  console.log('PASS IPC frame/ID/auth guards, request dedup/cap/deadline, stale credentials and sanitized failures')
}
async function main() {
  reset()
  assert.equal(shared.campaignPendingReasonVersion(base), shared.campaignPendingReasonVersion({ ...base,
    schedule: '2026-10-12T02:00:00+00:00', updatedAt: '2026-10-12T01:00:00.123456+00:00' }))
  assert.equal(shared.campaignPendingReasonVersion({ ...base, dailyStopTime: '18:00' }),
    shared.campaignPendingReasonVersion({ ...base, dailyStopTime: '18:00:00' }))
  assert.notEqual(shared.campaignPendingReasonVersion(base), shared.campaignPendingReasonVersion({ ...base, updatedAt: '2026-10-12T01:00:00.123457Z' }))
  const reason = service.pendingCampaignScheduleReason
  // "Gửi lặp lại sau mỗi x phút": lịch đã lệch khỏi giờ chạy gốc thì báo đang chờ lượt gửi lặp kế tiếp.
  const repeating = { ...base, actionId: 'zalo_message_group', schedule: '2026-10-12T03:20:00Z', originalSchedule: '2026-10-11T02:00:00Z',
    extraSettings: { zaloMessageSendMode: 'share', zaloShareRepeatEnabled: true, zaloShareRepeatAfterMinutes: 60 } }
  assert.match(reason(repeating, '2026-10-12T02:30:00Z'), /^Đang chờ lượt gửi lặp kế tiếp lúc .*10:20.* Chiến dịch lặp lại sau mỗi 60 phút, tính từ lúc gửi xong lượt trước\.$/)
  for (const changed of [{ extraSettings: {} }, { schedule: '2026-10-13T02:00:00Z' }, { originalSchedule: null },
    { extraSettings: { zaloShareRepeatEnabled: true, zaloShareRepeatAfterMinutes: 2 } }]) {
    assert.match(reason({ ...repeating, ...changed }, '2026-10-12T02:30:00Z'), /^Chưa đến lịch chạy\. Lịch tiếp theo: /)
  }
  assert.match(reason({ ...base, schedule: '2026-10-12T04:00:00Z' }, clock), /Chưa đến lịch chạy/)
  assert.equal(reason({ ...base, schedule: undefined }, clock), 'Lịch chạy chưa hợp lệ. Vui lòng kiểm tra lại cài đặt lịch.')
  assert.equal(reason({ ...base, dailyStopTime: '10:00' }, clock), 'Đã quá giờ dừng gửi 10:00. Chiến dịch không nhận lượt mới trong hôm nay.')
  assert.match(reason(base, '2026-10-12T16:59:00Z'), /23:59/)
  assert.equal(reason({ ...base, actionId: 'sms_send' }, '2026-10-12T16:59:00Z'), null)
  // Không tích "hôm sau tiếp tục" cũng chờ bước cập nhật lịch ngày mới (ngày mới chạy tiếp lúc X, anh chốt 04/12/2026); riêng nhắn
  // group thời gian thực lưu "không tích" cố ý nên lịch cũ vẫn chạy được.
  assert.match(reason({ ...base, schedule: '2026-10-11T02:00:00Z', continueNextDay: false }, clock), /cập nhật lịch/)
  assert.equal(reason({ ...base, actionId: 'zalo_message_group_realtime', schedule: '2026-10-11T02:00:00Z', continueNextDay: false }, clock), null)
  assert.match(reason({ ...base, schedule: '2026-10-11T02:00:00Z', continueNextDay: true }, clock), /cập nhật lịch/)
  assert.equal(reason({ ...base, scheduleType: 'weekly', scheduleWeekDays: '' }, clock), 'Lịch chạy chưa hợp lệ. Vui lòng kiểm tra lại cài đặt lịch.')
  assert.match(reason({ ...base, dataTargetSourceMode: 'data_group', scheduleEndDate: '2026-10-11T16:59:59Z' }, clock), /đang chờ cập nhật trạng thái/)
  reset(); input = 'future'; assert.equal((await inspect()).message, 'Chưa có data đến giờ chạy. Data gần nhất được hẹn lúc 11:00 12/10/2026.')
  reset(); input = 'empty'; assert.match((await inspect()).message, /Chưa phát hiện điều kiện chặn/, 'empty input is not proof that a dynamic campaign cannot run')
  reset(); input = 'empty'; source = true; assert.equal((await inspect()).message, 'Đang chờ data từ chiến dịch tìm data.')
  reset(); input = 'finished'; campaign.dataTargetSourceMode = 'data_group'; assert.match((await inspect()).message, /Nhóm data/)
  reset(); input = 'empty'; campaign.actionId = 'zalo_message_group_realtime'; campaign.extraSettings = { zaloRealtimeEndDate: '2026-10-12' }; assert.match((await inspect()).message, /theo thời gian thực/)
  reset(); input = 'empty'; campaign.actionId = 'zalo_message_group_realtime'; campaign.extraSettings = { zaloRealtimeEndDate: '2026-10-11' }; assert.match((await inspect()).message, /Chưa phát hiện/, 'finished intake cannot be reported as still waiting for realtime data')
  reset(); busy = 'Other campaign'; assert.equal((await inspect()).message, 'Tài khoản đang bận chạy chiến dịch “Other campaign”. Chiến dịch này đang chờ đến lượt.'); assert.deepEqual(trace, [])
  reset(); hasOperation = true; assert.equal((await inspect()).message, 'Tài khoản đang bận, chưa thể chạy chiến dịch.')
  reset(); hasClaim = true; assert.match((await inspect()).message, /lượt chạy hoặc tác vụ trước/)
  const webNote = 'Tài khoản đang bận làm giàu lịch sử Web. Chiến dịch này đang chờ đến lượt.'
  reset(); runtimeBusy = webNote; assert.equal((await inspect()).message, webNote); assert.deepEqual(trace, [])
  reset(); runtimeBusy = webNote; runtimeBusyAfter = null; assert.equal((await inspect()).message, null)
  reset(); runtimeBusyAfter = webNote; assert.equal((await inspect()).message, null)
  reset(); runtimeBusy = webNote; campaign.schedule = '2026-10-12T04:00:00Z'; assert.match((await inspect()).message, /Chưa đến lịch chạy/)
  console.log('PASS web-enrichment note, existing schedule priority and session changes before returning pending reasons')
  reset(); campaign.note = 'Real note'; assert.equal((await inspect()).message, null); assert.equal(readCount, 1)
  reset(); changeOnFinish = { note: 'New real note' }; assert.equal((await inspect()).message, null)
  reset(); changeOnFinish = { status: 'đang chạy' }; assert.equal((await inspect()).message, null)
  reset(); changeOnFinish = { updatedAt: '2026-10-12T03:00:00Z' }; assert.equal((await inspect()).message, null)
  reset(); account.flatformType = 'zalo'; account.isZaloServer = true; assert.match((await inspect()).message, /Chưa xác minh được trạng thái/)
  reset(); campaign.actionId = 'voice_call'; action = { id: 'voice_call' }; account.flatformType = 'sms'; assert.match((await inspect()).message, /điện thoại/)
  reset(); authorized = false; assert.match((await inspect()).message, /Chưa có quyền/)
  reset(); access.timeAllowed = false; assert.match((await inspect()).message, /nhân viên đã hết hạn/)
  const configured = { version: 1, revision: 1, rules: [{ campaignActionId: base.actionId, unit: 'data', quantity: 3 }] }
  reset(); randomRun.enabled = true
  assert.equal((await inspect()).message, 'Tài khoản đang bật chạy ngẫu nhiên nhưng chưa có cấu hình. Vui lòng kiểm tra cài đặt chạy ngẫu nhiên.')
  reset(); randomRun = { enabled: true, config: { ...configured, rules: [] } }
  assert.match((await inspect()).message, /^Cấu hình chạy ngẫu nhiên chưa hợp lệ:/)
  randomRun.config = { ...configured, rules: [{ campaignActionId: 'facebook_group_post', unit: 'data', quantity: 2 }] }
  assert.equal((await inspect()).message, 'Loại chiến dịch “Nhắn tin UID” chưa có trong cấu hình chạy ngẫu nhiên của tài khoản.')
  reset(); randomRun = { enabled: true, config: configured }; assert.match((await inspect()).message, /Chưa phát hiện điều kiện chặn/)
  reset(); randomRun = { enabled: false, config: { broken: true } }; assert.match((await inspect()).message, /Chưa phát hiện điều kiện chặn/)
  reset(); randomRun = null; await assert.rejects(inspect(), /Chưa đủ dữ liệu/)
  reset(); randomRun = { enabled: true, config: null }; busy = 'Other campaign'
  assert.equal((await inspect()).message, 'Tài khoản đang bận chạy chiến dịch “Other campaign”. Chiến dịch này đang chờ đến lượt.')
  reset(); randomRun.enabled = true; input = 'paused'; assert.match((await inspect()).message, /data chưa xử lý đều đang tạm dừng/)
  reset(); randomRun.enabled = true; campaign.schedule = '2026-10-12T04:00:00Z'; assert.match((await inspect()).message, /Chưa đến lịch chạy/)
  reset(); randomRun.enabled = true; randomChange = { enabled: false, config: null }; assert.equal((await inspect()).message, null)
  reset(); randomRun = { enabled: true, config: configured }; randomChange = { enabled: true, config: { ...configured, revision: 2 } }; assert.equal((await inspect()).message, null)
  reset(); account.flatformType = 'email'; randomRun = undefined; assert.match((await inspect()).message, /Chưa phát hiện điều kiện chặn/)
  for (const config of [[], {}, { ...configured, revision: -1 }, { ...configured, rules: [null] },
    { ...configured, rules: [{ campaignActionId: 'zalo_message_phone', unit: 'data', quantity: 1 }] },
    { ...configured, rules: [{ ...configured.rules[0], quantity: 0 }] },
    { ...configured, rules: [{ campaignActionId: 'facebook_timeline_post', quantity: 2, unit: 'run' }] },
    { ...configured, rules: Array(101).fill(configured.rules[0]) }]) {
    assert.equal(randomChecks.checkFacebookRandomConfiguration({ enabled: true, config }, { id: base.actionId, name: 'Nhắn tin UID' }).state, 'invalid')
  }
  assert.equal(randomChecks.checkFacebookRandomConfiguration({ enabled: true, config: { ...configured, rules: Array(100).fill(configured.rules[0]) } }, { id: base.actionId, name: 'Nhắn tin UID' }).state, 'included')
  console.log('PASS three random configuration notes, disabled/unknown, busy/schedule/data priority, changed configuration and invalid/duplicate rules')
  reset(); await assert.rejects(service.inspectPendingCampaign(1, runtime, AbortSignal.abort()))
  console.log('PASS read-only diagnosis: DB time/cutoff, no-data rules, mobile/server, busy/permissions, real-note and configuration races')
  // Quét data website (V618): loại chiến dịch chạy bằng engine, không có workflow; không được báo "chưa có cấu hình chạy hợp lệ".
  reset(); campaign = { ...base, actionId: 'web_find_data_nhatot' }; account.flatformType = 'web'
  action = { id: 'web_find_data_nhatot', name: 'Tìm data Nhà Tốt', workflowId: null }
  assert.match((await inspect()).message, /Chưa phát hiện điều kiện chặn/)
  reset(); action = { ...action, workflowId: null }
  assert.equal((await inspect()).message, 'Loại chiến dịch chưa có cấu hình chạy hợp lệ.', 'loại khác thiếu workflow vẫn báo')
  console.log('PASS quét data website: không đòi workflow; loại chiến dịch khác thiếu workflow vẫn báo')
  // Đăng tin BĐS: tổ chức chưa bật tự đăng thì báo bản app chưa tự đăng; bật rồi thì xét như chiến dịch engine (không đòi workflow).
  reset(); campaign = { ...base, actionId: 'web_post_batdongsan' }; account.flatformType = 'web'
  action = { id: 'web_post_batdongsan', name: 'Đăng tin Batdongsan', workflowId: null }
  assert.equal((await inspect()).message, 'Hệ thống chưa bật tự đăng tin. Tin đã lưu sẽ được đăng khi bật.')
  user.webPostAutoPost = true
  reset(); campaign = { ...base, actionId: 'web_post_batdongsan' }; account.flatformType = 'web'
  action = { id: 'web_post_batdongsan', name: 'Đăng tin Batdongsan', workflowId: null }
  assert.match((await inspect()).message, /Chưa phát hiện điều kiện chặn/)
  reset(); campaign = { ...base, actionId: 'web_post_batdongsan' }; account.flatformType = 'web'; account.loginStatus = 'chưa đăng nhập'
  action = { id: 'web_post_batdongsan', name: 'Đăng tin Batdongsan', workflowId: null }
  assert.equal((await inspect()).message, 'Tài khoản chưa đăng nhập hoặc phiên đăng nhập đã hết hạn.')
  delete user.webPostAutoPost
  console.log('PASS đăng tin BĐS: hệ thống chưa bật tự đăng thì báo; bật rồi xét tiếp, không đòi workflow')
  await verifyIpcBoundary()
}
main().catch(error => { console.error(error); process.exitCode = 1 })
