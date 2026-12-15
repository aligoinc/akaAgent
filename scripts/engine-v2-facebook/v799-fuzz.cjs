#!/usr/bin/env node
// Kiểm ngẫu nhiên V799 trên hộp thư giả của bài kiểm V773 (không chạm DB, không vào Facebook). Mỗi kịch bản sinh ngẫu nhiên số người trùng tên
// với khách (1–9), người đang bị ẩn, người hiện tên hai lần, tên có tên đệm (phải tìm bằng tên rút gọn), ô tìm kiếm kẹt (phải tải lại hộp thư),
// số của mã cuộc trò chuyện (không có / của một người / không của ai), mã trang tải lỗi, không đọc được mã người. Mỗi kịch bản chạy V796 một lần
// rồi V799 ba kiểu (bản app chưa có ô, ô có tích, ô không tích).
// Luật kiểm:
//   1. Bản app chưa có ô và ô có tích: kết quả, mọi cú bấm, mọi dòng tiến trình như V796.
//   2. Ô không tích: dừng (FB61) đúng khi V796 gặp từ 2 người đang hiện trùng tên mà không xác định được khách; còn lại như V796.
//   3. Luật độc lập với V796, ô không tích: có từ 2 người đang hiện trùng tên thì chỉ được gửi cho người có bản ghi chứa số của khách;
//      số của khách không thuộc người đang hiện nào (hoặc không đọc được mã người) thì không được gửi cho ai.
//   4. Không bao giờ gõ hay gửi hai lần.
//   CHROMIUM_PATH=<Chrome> node scripts/engine-v2-facebook/v799-fuzz.cjs --seed 1 [--n 120]        (V799_MUTANT=cach1|nguoidau|motnguoi|bomanguoi|moikieu: phải hỏng)
'use strict'
const assert = require('node:assert/strict')
const V774 = require('../build-v774-sql.cjs')
const V = require('../build-v799-sql.cjs')

const arg = (name, fallback) => { const i = process.argv.indexOf('--' + name); return i >= 0 ? process.argv[i + 1] : fallback }
const SEED = Number(arg('seed', 1)), N = Number(arg('n', 120))
function rng(seed) { let a = seed >>> 0; return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296 } }
const MESSAGE = 'Page có nhiều cuộc trò chuyện cùng tên với khách này, chưa gửi để tránh gửi nhầm người'
// V799_MUTANT=<tên>: chạy bản khối cố tình làm hỏng để kiểm chính bài kiểm này (phải hỏng).
const MUTANTS = {
  cach1: ['const sameNameBlocked = vars.pageInboxSendSameName === false', 'const sameNameBlocked = vars.pageInboxSendSameName !== true'],
  nguoidau: [', ...(sameNameBlocked ? { stopSameName: true } : {}) })', ' })'],
  motnguoi: ['if (payload.stopSameName && same.length >= 2) return', 'if (payload.stopSameName && same.length >= 1) return'],
  bomanguoi: ['{ ...searchQuery, ...(knownPerson ? { personUid: knownPerson } : {}), ...(sameNameBlocked', '{ ...searchQuery, ...(sameNameBlocked'],
  moikieu: ['  if (sameNameBlocked && searchResult && searchResult.found !== true && searchResult.ambiguous === true', '  if (searchResult && searchResult.found !== true && searchResult.ambiguous === true']
}
const mutant = MUTANTS[process.env.V799_MUTANT || '']
if (process.env.V799_MUTANT) assert.ok(mutant && V.NEW_CODE.split(mutant[0]).length === 2, 'bản làm hỏng không hợp lệ: ' + process.env.V799_MUTANT)
const NEW_CODE = mutant ? V.NEW_CODE.replace(mutant[0], () => mutant[1]) : V.NEW_CODE

;(async () => {
  const T = require('./v773-smoke.cjs')
  const { chromium } = require('playwright')
  const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH, args: ['--no-sandbox'] } : {})
  for (const e of V774.LIVE.elements) if (!T.elements.has(e.name)) T.elements.set(e.name, e.xpath)
  T.elements.set(V774.ELEMENT.name, V774.ELEMENT.xpath)
  const { A, B, C, D, NAME } = T
  const random = rng(SEED)
  const chance = p => random() < p
  const pick = list => list[Math.floor(random() * list.length)]
  const TX = '2200000000000009'
  const personId = i => i === 0 ? B.id : i === 1 ? D.id : '1000000000000' + (20 + i)
  const threadOf = i => String(3100000000000000 + i * 7919 + 13)

  const build = () => {
    const roll = random()
    const k = roll < 0.2 ? 1 : roll < 0.55 ? 2 : roll < 0.7 ? 3 : roll < 0.85 ? 4 + Math.floor(random() * 3) : 7 + Math.floor(random() * 3)
    const middle = chance(0.2)
    const sameName = Array.from({ length: k }, (_, i) => ({ id: personId(i), name: NAME, ...(middle ? { middle: true } : {}),
      ...(chance(0.12) ? { hidden: true } : {}), ...(chance(0.12) ? { twice: true } : {}) }))
    // Người đang mở trước đó đứng đầu; người khác tên chen ngẫu nhiên giữa những người trùng tên.
    const people = [A, ...sameName]
    people.splice(1 + Math.floor(random() * (people.length)), 0, C)
    const threads = {}
    sameName.forEach((p, i) => { const r = random(); threads[p.id] = r < 0.1 ? 'http' : r < 0.15 ? null : r < 0.2 ? 'hang' : threadOf(i) })
    const kind = random()
    const owner = kind < 0.4 ? null : kind < 0.75 ? Math.floor(random() * k) : -1
    const thread = owner === null ? undefined : owner === -1 ? TX : (chance(0.3) ? 't_' : '') + threadOf(owner)
    const mode = random()
    const uidMode = mode < 0.8 ? undefined : mode < 0.87 ? 'none' : mode < 0.91 ? 'bad' : mode < 0.95 ? 'same' : 'deep'
    const scenario = { people, ...(thread ? { thread } : {}), ...(chance(0.85) || thread ? { threads } : {}), ...(uidMode ? { uidMode } : {}),
      ...(chance(0.15) ? { loads: [{ search: ['blank', 'blank'] }, {}] } : {}), ...(chance(0.2) ? { capture: true } : {}) }
    return { scenario, sameName, threads, wanted: owner === null ? '' : owner === -1 ? TX : threadOf(owner), uidMode }
  }

  const steps = r => ({ error: r.error, typed: r.typed, sent: r.sent, rowClicks: r.rowClicks, navigations: r.navigations, reads: r.reads,
    searches: r.searches, picks: r.picks })
  const noMs = result => {
    if (!result || !result.sameName) return result
    return { ...result, sameName: Object.fromEntries(Object.entries(result.sameName).map(([stage, info]) =>
      [stage, info && typeof info === 'object' && 'ms' in info ? { ...info, ms: 0 } : info])) }
  }
  const same = (old, now) => {
    assert.deepEqual(noMs(now.result), noMs(old.result), 'kết quả như V796')
    assert.deepEqual(steps(now), steps(old), 'nhập, gửi, bấm, mở lại, đọc tên như V796')
    assert.deepEqual([now.searchText, now.shots, now.check, now.fetches, now.log], [old.searchText, old.shots, old.check, old.fetches, old.log])
  }
  const stopped = (stage, r) => {
    assert.equal(r.error, null, r.error)
    assert.deepEqual([r.result?.reason, r.result?.ok, r.result?.error], ['duplicate_name', false, MESSAGE])
    const action = r.result.actionResult
    assert.deepEqual([action.errorCode, action.operationState, action.statusCode, action.data.stage],
      ['err_fb_page_inbox_duplicate_name', 'not_committed', 'campaign_detail_failed', stage])
    assert.ok(r.result.sameName?.[stage]?.stopped === true && r.result.sameName[stage].people >= 2, JSON.stringify(r.result.sameName))
    assert.deepEqual([r.typed, r.sent, r.rowClicks, r.picks], [[], [], 0, []], 'không bấm, không gõ, không gửi')
    assert.ok(r.searchText, 'giữ ô tìm kiếm cho ảnh')
  }
  const expectedStop = (visible, old) => {
    const first = old.result?.sameName?.search
    if (first && first.people >= 2 && first.matched !== true) return 'search'
    if (old.result?.reason !== 'not_found' || visible < 2) return null
    if (old.result.searchReload) return old.result.searchReload.result === 'answered' && old.result.searchReload.noResultText !== true && old.result.searchReload.count > 0 ? 'reload' : null
    return old.retry?.ambiguous === true ? 'retry' : null
  }

  const stats = { runs: 0, stop: { search: 0, retry: 0, reload: 0 }, sentKnown: 0, sentSingle: 0, sentFirstWhenTicked: 0, visible2: 0 }
  try {
    const tab = await T.openTab(browser)
    for (let i = 0; i < N; i++) {
      const { scenario, sameName, threads, wanted, uidMode } = build()
      const visible = sameName.filter(p => !p.hidden)
      if (visible.length >= 2) stats.visible2++
      const old = await T.run(tab, V.OLD_CODE, scenario)
      for (const [kind, extra] of [['bản app chưa có ô', {}], ['ô có tích', { sendSameName: true }], ['ô không tích', { sendSameName: false }]]) {
        const now = await T.run(tab, NEW_CODE, { ...scenario, ...extra })
        stats.runs++
        try {
          assert.ok(now.typed.length <= 1 && now.sent.length <= 1, 'không bao giờ gõ hay gửi hai lần')
          if (extra.sendSameName !== false) {
            same(old, now)
            if (extra.sendSameName === true && now.sent.length && visible.length >= 2 && String(threads[now.sent[0].slice(5)]) !== wanted) stats.sentFirstWhenTicked++
            continue
          }
          const stage = expectedStop(visible.length, old)
          if (stage) { stopped(stage, now); stats.stop[stage]++; assert.deepEqual(now.fetches, old.fetches) } else same(old, now)
          // Luật độc lập với V796.
          const target = now.sent.length ? now.sent[0].slice(5) : ''
          if (visible.length >= 2) {
            const known = wanted && !uidMode ? visible.filter(p => String(threads[p.id]) === wanted) : []
            if (target) {
              assert.ok(scenario.threads && String(threads[target]) === wanted && wanted !== '', `gửi cho người chưa xác định là khách: ${target}`)
              stats.sentKnown++
            }
            if (known.length === 0) assert.equal(target, '', 'không xác định được khách mà vẫn gửi')
            // Từ 2 tới 6 người đang hiện, mã trang của mọi người đều tải được, số của khách thuộc một người đang hiện: phải gửi đúng người đó.
            if (known.length === 1 && visible.length <= 6 && visible.every(p => /^[0-9]+$/.test(String(threads[p.id])))) {
              assert.equal(target, known[0].id, 'xác định được khách mà không gửi đúng người')
            }
          } else if (target) stats.sentSingle++
        } catch (error) {
          console.error(JSON.stringify({ seed: SEED, i, kind, scenario, old: { ...steps(old), result: old.result, fetches: old.fetches },
            now: { ...steps(now), result: now.result, fetches: now.fetches } }))
          throw error
        }
      }
    }
  } finally { await Promise.race([browser.close(), new Promise(resolve => setTimeout(resolve, 5000))]) }
  assert.ok(stats.stop.search > 0, 'không kịch bản nào tới lượt dừng: ' + JSON.stringify(stats))
  console.log(`PASS V799 ngẫu nhiên seed ${SEED}: ${N} kịch bản, ${stats.runs} lượt V799 (${stats.visible2} kịch bản có từ 2 người đang hiện trùng tên). Ô không tích: dừng ${stats.stop.search} ở lần tìm đầu, ${stats.stop.retry} ở tên rút gọn, ${stats.stop.reload} sau tải lại; gửi đúng người đã xác định ${stats.sentKnown}; gửi khi chỉ một người đang hiện ${stats.sentSingle}. Ô có tích gửi người chưa xác định ${stats.sentFirstWhenTicked} lượt (như V796).`)
  process.exit(0)
})().catch(error => { console.error(error); process.exit(1) })
