// Kiểm "đã nhắn lại" và loại câu trả lời (V700) trên bộ theo dõi tương tác Zalo của Desktop / App Server.
// Chạy: node scripts/assistant-sales-today/followup-smoke.cjs (từ gốc repo). Không gọi DB thật: supabase giả, đồng hồ giả.
const assert = require('node:assert/strict'), fs = require('node:fs'), os = require('node:os'), path = require('node:path'), vm = require('node:vm'), ts = require('typescript')
const root = path.resolve(__dirname, '../..')
const TEST_HOOKS = '\nexport const testPutWatch=(watch)=>watches.put(watch);export const testIdle=()=>!writing && [...scopes.values()].every(s=>!s.saving);export const testBackground=()=>[...scopes.values()].some(s=>s.active()&&(s.recovery||s.catalogPending));'
function load(file, mocks = {}, globals = {}) {
  const module = { exports: {} }
  const source = fs.readFileSync(path.join(root, file), 'utf8') + (file.includes('services/zaloCampaignEngagement') ? TEST_HOOKS : '')
  const output = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText
  vm.runInNewContext(output, { module, exports: module.exports, require: key => Object.hasOwn(mocks, key) ? mocks[key] : require(key), console, Buffer, AbortSignal, Date, setTimeout, clearTimeout, performance, ...globals }, { filename: file })
  return module.exports
}
const shared = load('src/shared/zaloCampaignEngagement.ts')
const replyKind = load('src/shared/zaloReplyKind.ts')
const followup = load('src/shared/zaloEngagementFollowup.ts', { './zaloCampaignEngagement': shared, './zaloReplyKind': replyKind })
const revision = '2026-10-02T00:00:00Z'
const plain = value => JSON.parse(JSON.stringify(value))
const settle = async () => { for (let i = 0; i < 20; i++) await new Promise(resolve => setTimeout(resolve, 3)) }

function harness(name) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'followup-' + name + '-'))
  let now = Date.parse('2026-10-02T00:01:00Z'), timers = [], rpcHook
  const settings = shared.ENGAGEMENT_KEYS.map((key, i) => ({ key, value: ['true', '5', '100', '48'][i], updated_at: revision, is_active: true, is_secret: false }))
  const calls = []
  class Clock extends Date { constructor(...args) { super(...(args.length ? args : [now])) } static now() { return now } }
  class Cache extends shared.EngagementConfigCache { constructor(read) { super(read, () => now) } }
  const client = {
    from: () => ({ select: () => ({ in: () => ({ abortSignal: async () => ({ data: settings }) }) }) }),
    rpc: (name, args) => ({ abortSignal: async () => {
      calls.push({ name, args })
      if (rpcHook) { const answer = rpcHook(name, args); if (answer) return answer }
      return { data: { enabled: true, items: [], pending: [], updated: args.p_items.length, recoveryDone: true, catalogDone: true } }
    } })
  }
  const credentials = { username: 'owner', password: 'secret' }
  const api = load('src/main/services/zaloCampaignEngagement.ts', {
    electron: { app: { getPath: () => directory } },
    '../data/currentUser': { getCurrentUser: () => ({ staffId: 1, organizationId: 1 }), getCurrentUserCredentials: () => credentials },
    '../data/supabaseClient': { getSupabaseClient: () => client },
    '../data/repositories/runtimeClockRepository': { peekDatabaseRuntimeClock: () => ({ dbNow: new Date(now).toISOString() }) },
    '../../shared/zaloCampaignEngagement': { ...shared, EngagementConfigCache: Cache },
    '../../shared/zaloEngagementFollowup': followup
  }, { Date: Clock, setTimeout: (fn, ms) => { const t = { fn, at: now + ms, unref() {} }; timers.push(t); return t }, clearTimeout: t => { timers = timers.filter(v => v !== t) } })
  const h = {
    api, calls, settings,
    rpc: fn => { rpcHook = fn },
    jump: ms => { now += ms },
    now: () => now,
    watch: (target, actionType = 'message') => api.testPutWatch({ campaign_detail_id: target + ':' + actionType, account_id: '1', account_zalo_uid: 'own', target_zalo_uid: target,
      action_type: actionType, message_ids: ['m'], sent_at: revision, tracking_until: '2026-10-05T00:00:00Z' }),
    tick: async ms => {
      now += ms
      const due = timers.filter(t => t.at <= now); timers = timers.filter(t => t.at > now)
      for (const t of due) t.fn()
      await settle()
      for (let i = 0; !api.testIdle() && i < 1000; i++) await new Promise(r => setTimeout(r, 3))
    },
    drain: async () => { for (let i = 0; i < 6; i++) await h.tick(5000) },
    start: async () => {
      api.campaignEngagementEnabled(); await settle(); api.resumeDesktopCampaignEngagement(); await settle()
      for (let i = 0; api.testBackground() && i < 10; i++) await h.tick(5000)
    },
    journal: () => { try { return JSON.parse(fs.readFileSync(path.join(directory, 'campaign-engagement', '1-1.json'), 'utf8')) } catch { return [] } },
    followupCalls: () => calls.filter(c => c.name === 'aka_agent_followup_campaign_engagement'),
    incoming: (target, data = {}) => api.receiveCampaignEngagement('message', { type: 0, isSelf: false, threadId: target, data: { uidFrom: target, idTo: 'own', ts: String(now), msgType: 'webchat', ...data } }, 1, 'own'),
    outgoing: (target, data = {}) => api.receiveCampaignEngagement('message', { type: 0, isSelf: true, threadId: target, data: { uidFrom: 'own', idTo: target, ts: String(now), msgType: 'webchat', content: 'Dạ em gửi giá ạ', ...data } }, 1, 'own')
  }
  return h
}

async function pureHelper() {
  const items = followup.engagementFollowupItems
  const at = '2026-10-02T00:01:00.000Z', ts = String(Date.parse(at))
  assert.deepEqual(plain(items('message', { type: 0, isSelf: false, data: { uidFrom: 't', idTo: 'own', ts, msgType: 'webchat', content: 'Giá bao nhiêu vậy em?' } }, '1', 'own', at)),
    [{ kind: 'reply', accountId: '1', accountZaloUid: 'own', targetZaloUid: 't', at, replyKind: 'interest' }])
  assert.equal(items('message', { type: 0, isSelf: false, data: { uidFrom: 't', idTo: 'own', ts, msgType: 'chat.ecard', content: {} } }, '1', 'own', at).length, 0, 'thẻ kết bạn không phải câu trả lời')
  assert.equal(items('message', { type: 0, isSelf: false, data: { uidFrom: 't', idTo: 'own', ts, msgType: 'chat.undo', content: {} } }, '1', 'own', at).length, 0, 'thu hồi không phải câu trả lời')
  assert.equal(items('message', { type: 1, isGroup: true, isSelf: false, data: { uidFrom: 't', idTo: 'g', ts, msgType: 'webchat', content: 'giá?' } }, '1', 'own', at).length, 0, 'tin nhóm bị bỏ')
  assert.equal(items('message', { type: 0, isSelf: false, data: { uidFrom: 't', idTo: 'other', ts, msgType: 'webchat', content: 'giá?' } }, '1', 'own', at).length, 0, 'tin gửi cho người khác bị bỏ')
  assert.deepEqual(plain(items('message', { type: 0, isSelf: true, threadId: 't', data: { uidFrom: 'own', idTo: 't', ts, msgType: 'webchat', content: 'Dạ' } }, '1', 'own', at)),
    [{ kind: 'followup', accountId: '1', accountZaloUid: 'own', targetZaloUid: 't', at }])
  assert.equal(items('message', { type: 0, isSelf: true, threadId: 'own', data: { uidFrom: 'own', idTo: 'own', ts, msgType: 'webchat', content: 'Dạ' } }, '1', 'own', at).length, 0, 'tin gửi cho chính mình bị bỏ')
  assert.equal(items('message', { type: 0, isSelf: false, data: { uidFrom: 't', idTo: 'own', ts, content: 'giá?' } }, '1', 'own', at).length, 0, 'không có msgType thì bỏ')
  assert.equal(items('reaction', { type: 0, isSelf: false, data: { uidFrom: 't' } }, '1', 'own', at).length, 0)
  assert.equal(items('message', { type: 0, isSelf: false, data: { uidFrom: 't', idTo: 'own', ts, msgType: 'chat.photo', content: { title: '' } } }, '1', 'own', at)[0].replyKind, 'media')
  assert.equal(items('message', { type: 0, isSelf: false, data: { uidFrom: 't', idTo: 'own', ts, msgType: 'webchat', content: 'ko cần đâu' } }, '1', 'own', at)[0].replyKind, 'refusal')
  assert.equal(items('message', { type: 0, isSelf: false, data: { uidFrom: 't', idTo: 'own', ts, msgType: 'webchat', content: 'ok' } }, '1', 'own', at)[0].replyKind, 'short')
  // Không có giờ trong tin: lấy giờ nhận.
  assert.equal(items('message', { type: 0, isSelf: true, threadId: 't', data: { uidFrom: 'own', idTo: 't', msgType: 'webchat', content: 'Dạ' } }, '1', 'own', at)[0].at, at)
  // Không mang nội dung tin.
  const json = JSON.stringify(items('message', { type: 0, isSelf: false, data: { uidFrom: 't', idTo: 'own', ts, msgType: 'webchat', content: 'Giá căn 2PN bao nhiêu?' } }, '1', 'own', at))
  assert(!json.includes('2PN'), 'mục gửi DB không mang nội dung tin')
  console.log('PASS helper')
}

async function sendsReplyAndFollowup() {
  const h = harness('send'); await h.start(); h.watch('target')
  h.incoming('target', { content: 'Cho em xin giá với' })
  await h.drain()
  const calls = h.followupCalls()
  assert.equal(calls.length, 1)
  assert.deepEqual(plain(calls[0].args.p_items).map(i => [i.kind, i.targetZaloUid, i.replyKind]), [['reply', 'target', 'interest']])
  assert.equal(calls[0].args.p_revision, revision)
  assert.equal(calls[0].args.p_auth_username, 'owner')
  assert(h.calls.some(c => c.name === 'aka_agent_record_campaign_engagement'), 'phản hồi vẫn ghi như cũ')
  h.outgoing('target')
  await h.drain()
  assert.deepEqual(plain(h.followupCalls().at(-1).args.p_items).map(i => [i.kind, i.targetZaloUid]), [['followup', 'target']])
  assert.equal(h.calls.filter(c => c.name === 'aka_agent_record_campaign_engagement').length, 1, 'tin tự gửi không thành sự kiện phản hồi')
  assert.equal(h.journal().length, 0, 'hàng đợi trống sau khi gửi')
  console.log('PASS reply + followup')
}

async function friendWatchAdmitsFollowup() {
  const h = harness('friend'); await h.start(); h.watch('friend-target', 'friend_request')
  h.outgoing('friend-target')
  h.incoming('friend-target', { content: 'Chào em' })
  await h.drain()
  const kinds = plain(h.followupCalls().flatMap(c => c.args.p_items.map(i => i.kind)))
  assert.deepEqual(kinds, ['followup'], 'lời mời kết bạn: chỉ "đã nhắn lại", loại câu trả lời chỉ cho lượt tin nhắn')
  console.log('PASS friend watch')
}

async function unwatchedTargetsSendNothing() {
  const h = harness('unwatched'); await h.start(); h.watch('target')
  h.outgoing('stranger'); h.incoming('stranger', { content: 'giá?' })
  h.incoming('target', { msgType: 'chat.ecard', content: {} })
  await h.tick(5000)
  assert.equal(h.followupCalls().length, 0)
  assert.equal(h.calls.filter(c => c.name === 'aka_agent_record_campaign_engagement').length, 0, 'thẻ kết bạn không thành phản hồi')
  console.log('PASS unwatched / system')
}

async function missingRpcStopsFollowup() {
  const h = harness('missing'); await h.start(); h.watch('target')
  h.rpc(name => name === 'aka_agent_followup_campaign_engagement' ? { error: { code: 'PGRST202', message: 'Could not find the function public.aka_agent_followup_campaign_engagement' } } : undefined)
  h.incoming('target', { content: 'giá?' })
  await h.drain()
  assert.equal(h.followupCalls().length, 1)
  assert.equal(h.journal().filter(i => i.mode === 'followup').length, 0, 'DB chưa có V700: bỏ mục, không giữ lại thử mãi')
  h.outgoing('target'); h.incoming('target', { content: 'còn không em' })
  await h.tick(5000); await h.tick(60000)
  assert.equal(h.followupCalls().length, 1, 'trong 6 giờ không gửi thêm mục followup')
  assert(h.calls.filter(c => c.name === 'aka_agent_record_campaign_engagement').length >= 2, 'phản hồi vẫn ghi')
  h.rpc(undefined); h.jump(6 * 60 * 60_000 + 1000)
  h.outgoing('target')
  await h.tick(5000)
  assert.equal(h.followupCalls().length, 2, 'sau 6 giờ thử lại')
  console.log('PASS missing RPC')
}

async function transientErrorRetries() {
  const h = harness('retry'); await h.start(); h.watch('target')
  let fail = true
  h.rpc(name => name === 'aka_agent_followup_campaign_engagement' && fail ? { error: { message: 'fetch failed' } } : undefined)
  h.outgoing('target')
  await h.tick(5000)
  assert.equal(h.journal().filter(i => i.mode === 'followup').length, 1, 'lỗi tạm thời: giữ mục để gửi lại')
  fail = false
  await h.tick(1000); await h.tick(5000)
  assert.equal(h.journal().length, 0)
  assert.equal(h.followupCalls().length, 2)
  console.log('PASS transient retry')
}

async function revisionChangeDropsQueued() {
  const h = harness('revision'); await h.start(); h.watch('target')
  h.rpc(name => name === 'aka_agent_followup_campaign_engagement' ? { error: { message: 'fetch failed' } } : undefined)
  h.outgoing('target')
  await h.tick(5000)
  assert.equal(h.journal().filter(i => i.mode === 'followup').length, 1)
  // Công tắc theo dõi tương tác đổi phiên bản (tắt rồi bật lại): mục cũ không gửi theo phiên bản mới.
  h.settings[0].updated_at = '2026-10-02T00:03:00Z'
  h.rpc(undefined)
  await h.tick(120000); await h.tick(5000)
  assert.equal(h.journal().filter(i => i.mode === 'followup').length, 0)
  assert.equal(h.followupCalls().length, 1, 'mục của phiên bản cũ bị bỏ, không gửi lại')
  console.log('PASS revision change')
}

async function dedupesRepeatedMessages() {
  const h = harness('dedupe'); await h.start(); h.watch('target')
  h.incoming('target', { content: 'giá?' }); h.incoming('target', { content: 'còn không em' }); h.incoming('target', { content: 'alo' })
  h.outgoing('target'); h.outgoing('target')
  await h.drain()
  let items = plain(h.followupCalls().flatMap(c => c.args.p_items.map(i => i.kind)))
  assert.deepEqual(items.sort(), ['followup', 'reply'], 'nhiều tin liền nhau: một mục mỗi loại')
  h.jump(60_000); h.outgoing('target'); await h.drain()
  assert.equal(h.followupCalls().flatMap(c => c.args.p_items).length, 2, '"đã nhắn lại" không gửi lại trong 10 phút')
  h.jump(60_000); h.incoming('target', { content: 'ok em' }); h.outgoing('target'); await h.drain()
  items = plain(h.followupCalls().flatMap(c => c.args.p_items.map(i => i.kind)))
  assert.deepEqual(items.sort(), ['followup', 'followup', 'reply'], 'người đó nhắn tới thì "đã nhắn lại" mở lại ngay; loại câu không gửi lại trong 6 giờ')
  console.log('PASS dedupe')
}

;(async () => {
  await pureHelper()
  await sendsReplyAndFollowup()
  await friendWatchAdmitsFollowup()
  await unwatchedTargetsSendNothing()
  await missingRpcStopsFollowup()
  await transientErrorRetries()
  await revisionChangeDropsQueued()
  await dedupesRepeatedMessages()
  console.log('followup-smoke: đạt')
})().catch(error => { console.error(error); process.exit(1) })
