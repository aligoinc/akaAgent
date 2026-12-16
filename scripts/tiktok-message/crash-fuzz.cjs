// Giả lập sự cố TikTok - Nhắn tin: mã thật của tiktokMessageTarget.ts + tiktokUnitConfig + runUnit + nhật ký trên máy (MemoryJournal),
// DB giả theo luật V800 (sổ đã nhắn theo chiến dịch + tài khoản, chỉ ghi lại sau TT20 đã trả data về hàng đợi; lượt mở của lease cũ
// đóng khi lease mới bắt đầu: đã ghi dấu thì "không rõ", chưa thì về hàng đợi), TikTok giả ghi từng tin thật sự tới người nhận.
// Sự cố: app tắt ngang ở mọi chỗ chờ, mất phản hồi DB (đã ghi / chưa ghi), TikTok trả kết quả mơ hồ.
//   node scripts/tiktok-message/crash-fuzz.cjs [--seed 1] [--cases 2000] [--mutants]
// Luật kiểm viết từ thiết kế, không dùng hàm của bộ chạy:
//   K1 mỗi người nhận nhận tối đa một lần chữ và một lần ảnh (không gửi trùng), kể cả qua nhiều data trỏ cùng một người;
//      khi tắt ô "Không nhắn lại người đã nhắn" (allowRepeat, ~30% chiến dịch) thì mỗi DATA gửi tối đa một lần;
//   K2 người đã nhận gì thì có trong sổ đã nhắn;
//   K3 mọi data cuối cùng đều đóng (không lặp mãi), trong giới hạn số lần mở lại app;
//   K4 data đóng "đã gửi" thì người đó thật sự đã nhận đủ chữ / ảnh của tin.
'use strict'
const fs = require('node:fs')
const path = require('node:path')
const { build } = require('esbuild')
const ROOT = path.resolve(__dirname, '../..')
const arg = (name, fallback) => { const i = process.argv.indexOf(name); return i > 0 ? Number(process.argv[i + 1]) : fallback }
const SEED = arg('--seed', 1)
const CASES = arg('--cases', 2000)
const TARGET_SRC = path.join(ROOT, 'src/main/engineAdapters/tiktok/tiktokMessageTarget.ts')

async function load(mutate) {
  const original = fs.readFileSync(TARGET_SRC, 'utf8')
  const source = mutate ? mutate(original) : original
  if (mutate && source === original) throw new Error('bản làm hỏng không đổi gì')
  const out = await build({
    stdin: { resolveDir: ROOT, contents: [
      "export * from './packages/campaign-engine/src/runUnit'", "export * from './packages/campaign-engine/src/journal'",
      "export { tiktokUnitConfig } from './src/main/engineAdapters/tiktok/desktopTiktokRunner'",
      "export { runTiktokMessageTarget } from './src/main/engineAdapters/tiktok/tiktokMessageTarget'"
    ].join('\n') },
    bundle: true, write: false, platform: 'node', format: 'cjs', logLevel: 'silent',
    plugins: [{ name: 'mutate', setup(b) {
      b.onLoad({ filter: /tiktokMessageTarget\.ts$/ }, () => ({ contents: source, loader: 'ts', resolveDir: path.dirname(TARGET_SRC) }))
    } }]
  })
  const m = { exports: {} }
  new Function('module', 'exports', 'require', out.outputFiles[0].text)(m, m.exports, require)
  return m.exports
}

// Bộ sinh số giả ngẫu nhiên có hạt giống (mulberry32).
function rng(seed) {
  let a = seed >>> 0
  const next = () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296 }
  return { next, pick: list => list[Math.floor(next() * list.length)], chance: p => next() < p, int: (lo, hi) => lo + Math.floor(next() * (hi - lo + 1)) }
}

const ACTION = 'tiktok_message'
const SELF = { uid: '7000000000000000001', username: 'sender' }
// Mã về hàng đợi khi chưa gửi (theo chính sách DB): dừng lượt, lỗi mạng / trang trước khi gửi, TT20.
const REQUEUE = new Set(['err_engine_cancelled', 'err_network_offline', 'err_tiktok_page_error', 'err_tiktok_challenge',
  'err_engine_fb_logged_out', 'err_tiktok_logged_out', 'err_tiktok_message_rate_limited'])
const END_UNIT = new Set(['err_tiktok_message_rate_limited', 'err_tiktok_message_partial_rate_limited', 'err_tiktok_challenge', 'err_tiktok_logged_out'])

class Crash extends Error {}

async function runCase(T, seed, log) {
  const r = rng(seed)
  // Người nhận và link: vài người có cả link tài khoản lẫn link video (cùng một chủ).
  const people = Array.from({ length: r.int(1, 4) }, (_, i) => ({
    uid: String(7100000000000000000n + BigInt(i)), username: 'user' + i, nickname: 'User ' + i,
    open: r.chance(0.85) ? 'ready' : r.pick(['not_allowed', 'suspended'])
  }))
  if (r.chance(0.15)) people.push({ ...SELF, nickname: 'Me', open: 'ready', self: true })
  const targets = []
  for (const p of people) {
    targets.push({ id: targets.length + 1, uid: '@' + p.username })
    if (r.chance(0.4)) targets.push({ id: targets.length + 1, uid: `https://www.tiktok.com/@old${targets.length}/video/73500000000000${String(targets.length).padStart(5, '0')}`, owner: p })
  }
  if (r.chance(0.2)) targets.push({ id: targets.length + 1, uid: '@khongco' })
  const media = r.chance(0.5) ? Array.from({ length: r.int(1, 3) }, (_, i) => `/tmp/a${i}.png`) : []
  const text = media.length && r.chance(0.3) ? '' : 'Chào #{FULL_NAME}'

  // ---- TikTok giả (sự thật) ----
  const delivered = new Map() // uid -> { text, images }
  const allowRepeat = r.chance(0.3)
  const byTarget = new Map() // data -> { text, images }
  let currentTarget = 0
  const gotTarget = () => { if (!byTarget.has(currentTarget)) byTarget.set(currentTarget, { text: 0, images: 0 }); return byTarget.get(currentTarget) }
  const got = uid => { if (!delivered.has(uid)) delivered.set(uid, { text: 0, images: 0 }); return delivered.get(uid) }

  // ---- DB giả ----
  const db = { status: new Map(targets.map(t => [t.id, 'pending'])), runs: new Map(), ledger: new Map(), lease: null, nextRun: 1, final: new Map() }
  const closeStale = () => {
    for (const run of db.runs.values()) {
      if (run.closed) continue
      run.closed = true
      run.closeReason = 'stale'
      db.status.set(run.targetId, run.marked.size ? 'done' : 'pending')
      if (run.marked.size) db.final.set(run.targetId, 'stale_unknown')
    }
  }
  const dbFault = () => r.chance(0.03)
  // Tắt cứng (mất điện / tắt máy, ~một nửa số lần app tắt): sau đó không còn lời gọi DB nào tới được, DB phải dựa vào dấu "sắp gửi".
  let dead = false
  const alive = () => { if (dead) { const e = new Error('app đã tắt'); e.name = 'AbortError'; throw e } }
  const fetchFailed = () => { const e = new Error('fetch failed'); return e }
  const data = {
    async claimTarget(ctx) {
      alive()
      if (dbFault()) throw fetchFailed()
      if (!db.lease || db.lease.ended) { closeStale(); db.lease = { token: 'lease-' + db.nextRun, ended: false } }
      const open = new Set([...db.runs.values()].filter(x => !x.closed).map(x => x.targetId))
      const target = targets.find(t => db.status.get(t.id) === 'pending' && !open.has(t.id))
      if (!target) return { status: 'no_target', leaseToken: db.lease.token, nextSchedule: null, runningTargets: 0, hasTargets: false }
      const id = db.nextRun++
      db.runs.set(id, { id, targetId: target.id, lease: db.lease.token, marked: new Set(), closed: false })
      return { status: 'claimed', targetRunId: id, leaseToken: db.lease.token, leaseExpiresAt: new Date(Date.now() + 1e6).toISOString(),
        target: { id: target.id, uid: target.uid }, targetKey: null, campaign: { id: 9, actionId: ACTION, status: 'đang chạy' },
        actions: { [ACTION]: { decision: 'allow', required: true, remainingDaily: 30, remainingWindow: 9 } } }
    },
    async markSending(runId, lease, actionCode, stepKey) {
      alive()
      const run = db.runs.get(runId)
      if (!run || run.closed) return { ok: false, reason: 'lease_invalid' }
      if (dbFault()) { if (r.chance(0.5)) run.marked.add(stepKey); throw fetchFailed() }
      run.marked.add(stepKey)
      return { ok: true }
    },
    async report(runId, lease, outcomes, final) {
      alive()
      const run = db.runs.get(runId)
      if (!run) return { ok: false, reason: 'target_run_not_found' }
      const key = outcomes.map(o => o.resultKey).join(',')
      if (run.closed) {
        if (run.reportKey === key) return run.response
        return { ok: false, reason: 'target_run_closed' }
      }
      if (dbFault() && r.chance(0.5)) throw fetchFailed()
      const o = outcomes[0]
      const code = o.ok ? null : o.signal?.errorCode ?? null
      const requeue = !o.ok && REQUEUE.has(code) && (o.phase === 'before_send' || code === 'err_tiktok_message_rate_limited')
      run.closed = true
      run.closeReason = 'reported'
      run.finalCode = code
      run.requeued = requeue
      db.status.set(run.targetId, requeue ? 'pending' : 'done')
      db.final.set(run.targetId, o.ok ? 'sent' : code)
      if (!requeue) run.sentText = o.data?.tiktok
      const next = code && END_UNIT.has(code) ? 'end_unit' : 'next_target'
      const response = { ok: true, dryRun: false, next, pace: { mode: 'none', seconds: null },
        outcomes: outcomes.map(x => ({ resultKey: x.resultKey, actionCode: x.actionCode, errorCode: x.ok ? null : x.signal?.errorCode,
          publicCode: null, log: null, deliveryState: null, detailId: null })),
        target: { done: !requeue, status: requeue ? 'chờ xử lý' : 'hoàn thành', note: null, schedule: null, morePending: true },
        campaign: { effect: 'none', note: null }, account: { effect: 'none', loginEffect: 'none' }, safety: [] }
      run.reportKey = key
      run.response = response
      // Mất phản hồi sau khi DB đã ghi.
      if (dbFault()) throw fetchFailed()
      return response
    },
    async heartbeat() { alive(); return { ok: true } },
    async release() { alive(); if (db.lease) db.lease.ended = true; return { ok: true } }
  }
  // Sổ đã nhắn: như V800 (bỏ qua bản ghi của lượt đã chốt TT20 về hàng đợi).
  const ledgerHas = uid => {
    const runId = db.ledger.get(uid)
    if (!runId) return false
    const prev = db.runs.get(runId)
    return !(prev && prev.closed && prev.closeReason === 'reported' && prev.requeued && prev.finalCode === 'err_tiktok_message_rate_limited')
  }

  // ---- Một lần chạy app (một unit) ----
  const disk = new T.MemoryJournal()
  // Nhật ký trên máy: tắt cứng thì không ghi / xoá thêm được gì (phần đã ghi trước đó còn nguyên cho lần mở sau).
  const journal = {
    append: async e => { alive(); return disk.append(e) },
    update: async e => { alive(); return disk.update(e) },
    remove: async id => { alive(); return disk.remove(id) },
    pending: async () => disk.pending()
  }
  let crashes = 0
  const maxRestarts = 40
  for (let restart = 0; restart < maxRestarts; restart++) {
    const pending = [...db.status.values()].some(s => s === 'pending') || (await journal.pending()).length
    if (!pending) break
    const controller = new AbortController()
    dead = false
    const hard = r.chance(0.5)
    const crashAt = r.chance(0.35) ? r.int(1, 14) : -1
    let tick = 0
    const point = () => { if (++tick === crashAt) { crashes++; dead = hard; controller.abort(); throw new Crash('app tắt') } }
    let vars = {}
    let lastRecipient = null
    const runBlock = async (name, input) => {
      point()
      const block = name.replace('[engine] tiktok_dm_', '')
      if (block === 'resolve') {
        vars = {}
        let person
        if (input.kind === 'video') person = targets.find(t => t.uid === input.videoUrl)?.owner
        else person = people.find(p => p.username === input.username)
        if (!person) return { ok: true, output: { state: 'not_found' } }
        lastRecipient = person
        return { ok: true, output: { state: 'ok', recipient: { uid: person.uid, username: person.username, nickname: person.nickname }, self: SELF } }
      }
      const p = lastRecipient
      if (block === 'open') return { ok: true, output: p.open === 'ready' ? { state: 'ready', nickname: p.nickname } : { state: p.open } }
      if (block === 'type') { vars.typed = input.text; return { ok: true, output: { ok: true, typed: input.text } } }
      if (block === 'images' && input.phase === 'prepare') {
        if (r.chance(0.1)) return { ok: true, output: { status: 'failed', sent: 0 } }
        vars.prepared = true
        return { ok: true, output: { status: 'ready', sent: 0 } }
      }
      // Cú gửi: có thể tới hoặc không, báo đúng / mơ hồ / sai lệch an toàn; app có thể tắt ngay sau cú gửi.
      const kind = block === 'submit' ? 'text' : 'images'
      if (kind === 'images' && !vars.prepared) {
        // Bộ chạy gọi gửi ảnh mà chưa chuẩn bị: bản thật trả failed (images.block.js), không gửi.
        return { ok: true, output: { status: 'failed', sent: 0 } }
      }
      if (kind === 'images') vars.prepared = false
      const outcome = r.pick(['sent', 'sent', 'sent', 'sent', 'unknown_delivered', 'unknown_lost', 'rate_limited', 'blocked', 'crash_after', 'throw_after'])
      const deliver = ['sent', 'unknown_delivered', 'crash_after', 'throw_after'].includes(outcome)
      if (deliver) { if (kind === 'text') { got(p.uid).text++; gotTarget().text++ } else { got(p.uid).images++; gotTarget().images++ } }
      if (outcome === 'crash_after') { crashes++; dead = hard; controller.abort(); throw new Crash('app tắt sau cú gửi') }
      if (outcome === 'throw_after') return { ok: false, error: 'Trang web không phản hồi' }
      const n = kind === 'images' ? (input.files || []).length : 1
      if (outcome === 'sent') return { ok: true, output: { status: 'sent', sent: n } }
      if (outcome === 'rate_limited' || outcome === 'blocked') {
        if (kind === 'images') return { ok: false, error: 'tiktok_dm_' + outcome }
        return { ok: true, output: { status: outcome } }
      }
      return { ok: true, output: { status: 'unknown', sent: 0 } }
    }
    const session = { issues: [], runTarget: api => (currentTarget = api.target.id, T.runTiktokMessageTarget({
      api, allowRepeat, runBlock: async (n, i) => { try { return await runBlock(n, i) } catch (e) { if (e instanceof Crash) throw e; throw e } },
      wasMessaged: async uid => { point(); alive(); if (dbFault()) throw fetchFailed(); return ledgerHas(uid) },
      markMessaged: async (uid, username) => {
        point()
        alive()
        const run = db.runs.get(api.targetRunId)
        if (!run || run.closed) throw new Error('Sổ TikTok từ chối: lease_invalid')
        const existed = ledgerHas(uid)
        const lost = dbFault()
        if (!existed) db.ledger.set(uid, api.targetRunId)
        if (lost) throw fetchFailed()
        return { existed }
      },
      prepareMessage: async name => { point(); return { content: text.replace('#{FULL_NAME}', name), media: [...media] } }
    })) }
    const config = T.tiktokUnitConfig(session, 30, { actionId: ACTION, extraSettings: {} })
    const clock = { now: Date.now, sleep: async (ms, signal) => !(signal && signal.aborted) }
    try {
      await T.runUnit({ data, journal, clock, events: { progress() {}, trace() {} } },
        { ...config, runnerId: 'fuzz', accountId: 8, campaignId: 9, campaignName: 'Thử', accountName: 'TikTok', actionId: ACTION,
          runtimeTarget: 'desktop', staffId: 7, heartbeatMs: 1e9, stepTimeoutMs: 60_000,
          retry: { backoffMs: [0], callTimeoutMs: 5_000 } }, controller.signal)
    } catch (e) {
      if (!(e instanceof Crash) && !controller.signal.aborted) throw e
    }
    if (db.lease) db.lease.ended = true // app tắt / lượt kết thúc: lần mở sau nhận lease mới
  }

  // ---- Kiểm ----
  const problems = []
  for (const [uid, d] of delivered) {
    if (!allowRepeat && (d.text > 1 || d.images > 1)) problems.push(`K1 gửi trùng cho ${uid}: chữ ${d.text}, lần ảnh ${d.images}`)
    if ((d.text || d.images) && !db.ledger.has(uid)) problems.push(`K2 ${uid} đã nhận tin mà sổ không có`)
  }
  for (const [id, d] of byTarget) {
    if (d.text > 1 || d.images > 1) problems.push(`K1 data ${id} gửi hai lần: chữ ${d.text}, lần ảnh ${d.images}`)
  }
  for (const t of targets) {
    if (db.status.get(t.id) !== 'done') problems.push(`K3 data ${t.id} chưa đóng sau ${maxRestarts} lần mở app`)
  }
  for (const run of db.runs.values()) {
    if (run.closeReason !== 'reported' || run.finalCode !== null) continue
    const target = targets.find(t => t.id === run.targetId)
    const person = target.owner || people.find(p => '@' + p.username === target.uid)
    const d = (allowRepeat ? byTarget.get(run.targetId) : delivered.get(person?.uid)) || { text: 0, images: 0 }
    if ((text && d.text !== 1) || (media.length && d.images !== 1)) problems.push(`K4 data ${run.targetId} báo đã gửi mà ${person?.uid} nhận chữ ${d.text}, ảnh ${d.images}`)
  }
  if (problems.length && log) log({ seed, people, targets: targets.map(t => t.uid), media: media.length, text: !!text, delivered: [...delivered], final: [...db.final], problems })
  return { problems, crashes, sends: [...delivered.values()].reduce((n, d) => n + d.text + d.images, 0) }
}

// Mỗi bản gỡ hết một tầng bảo vệ (bộ chạy có hai lớp: kiểm sổ trước khi mở chat và khi ghi sổ, nên gỡ một lớp không đủ).
const MUTANTS = {
  'bỏ cả hai lần kiểm sổ đã nhắn': s => s
    .replace("if (!deps.allowRepeat && await deps.wasMessaged(recipientUid)) return skip('duplicate')", '')
    .replace("if (receipt.existed === true && !deps.allowRepeat) return skip('duplicate')", '')
    .replace("typeof receipt.existed !== 'boolean' || stopped()", 'stopped()'),
  'không ghi dấu sắp gửi và không ghi sổ': s => s
    .replace('const begin = await api.beginMilestone(step)', "const begin = 'ok' as const")
    .replace('const receipt = await deps.markMessaged(recipientUid, username)', 'const receipt = { existed: false }'),
  'tắt ô thì không ghi dấu sắp gửi (app tắt sau cú gửi là gửi lại cùng data)': s => s
    .replace('const begin = await api.beginMilestone(step)', "const begin = deps.allowRepeat ? 'ok' as const : await api.beginMilestone(step)"),
  'tin mơ hồ sau Enter coi như bị giới hạn (về hàng đợi, sổ cho ghi lại)': s => s
    .replace("if (status !== 'sent') return interrupted()", "if (status !== 'sent') return failure(errors.rateLimited, 'after_send')")
}

async function main() {
  const mutantsMode = process.argv.includes('--mutants')
  const T = await load()
  let crashes = 0
  let bad = 0
  let sends = 0
  for (let i = 0; i < CASES; i++) {
    const res = await runCase(T, SEED * 100000 + i, bad < 3 ? info => console.log(JSON.stringify(info, null, 1)) : null)
    crashes += res.crashes
    sends += res.sends
    if (res.problems.length) bad++
  }
  console.log(`${CASES} chiến dịch giả lập, ${sends} lần tin tới người nhận, ${crashes} lần app tắt ngang, ${bad} chiến dịch vi phạm`)
  if (mutantsMode) {
    for (const [name, mutate] of Object.entries(MUTANTS)) {
      const M = await load(mutate)
      let caught = 0
      for (let i = 0; i < CASES; i++) if ((await runCase(M, SEED * 100000 + i, null)).problems.length) caught++
      console.log(`  bản làm hỏng "${name}": ${caught ? 'bắt được (' + caught + ' ca)' : 'KHÔNG bắt được'}`)
      if (!caught) bad++
    }
  }
  process.exit(bad ? 1 : 0)
}
main().catch(e => { console.error(e); process.exit(1) })
