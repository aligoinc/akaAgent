// Kiểm bộ chạy một data TikTok (src/main/engineAdapters/tiktok/tiktokSeedingTarget.ts) với block giả:
//   node scripts/tiktok/runner-smoke.cjs
// Không mở trang, không gọi DB / AI: block, sổ video, AI, nội dung comment đều là bản giả ghi lại thứ tự gọi.
const path = require('path')
const { buildSync } = require('esbuild')
const out = path.join(require('os').tmpdir(), `tiktok-runner-${process.pid}.cjs`)
buildSync({ entryPoints: [path.join(__dirname, '../../src/main/engineAdapters/tiktok/tiktokSeedingTarget.ts')], bundle: true,
  platform: 'node', format: 'cjs', outfile: out, logLevel: 'silent' })
const T = require(out)

let pass = 0, fail = 0
function ok(name, cond, detail) {
  if (cond) pass++
  else { fail++; console.log(`FAIL ${name}${detail === undefined ? '' : `\n  ${JSON.stringify(detail)}`}`) }
}

const NOW = Date.UTC(2026, 11, 11, 5, 0, 0)
const daysAgoId = (days, n = 1) => ((BigInt(Math.floor(NOW / 1000 - days * 86400)) << 32n) + BigInt(n)).toString()

/** Một kịch bản: trang tài khoản / tìm kiếm / video giả + các lời đáp có thể chỉnh. */
function scenario(opts = {}) {
  const calls = []
  const reports = []
  const progress = []
  const logs = []
  const pushed = []
  const videos = opts.videos ?? []
  // Nguồn "tìm tài khoản": opts.profiles = { tênTàiKhoản: { state?, videos: [...] } }; video của các tài khoản cũng mở được.
  const profileVideos = Object.entries(opts.profiles ?? {}).flatMap(([username, p]) => (p.videos ?? []).map(v => ({ username, ...v })))
  const byId = new Map([...videos, ...profileVideos].map(v => [v.id, v]))
  const controller = new AbortController()
  let submitCount = 0
  const api = {
    targetRunId: 77,
    leaseToken: 'lease',
    target: { id: 5, campaign_id: 9, name: opts.targetName ?? '@shop.abc', uid: opts.targetUid ?? '@shop.abc', phone: null, email: null },
    actions: { tiktok_comment: { decision: 'allow', required: true, remainingDaily: opts.remainingDaily ?? 50, remainingWindow: opts.remainingWindow ?? 9 },
      ...(opts.likeGate ? { tiktok_like: opts.likeGate } : {}) },
    gateSettings: {},
    signal: controller.signal,
    async beginMilestone(step) {
      calls.push(`begin:${step.key}`)
      if (opts.begin) return opts.begin(step)
      return 'ok'
    },
    async reportMilestone(step, raw) {
      calls.push(`report:${step.key}`)
      reports.push({ step, raw })
      if (opts.report) return opts.report(step, raw, reports.length)
      return { ok: true, dryRun: false, next: { action: 'continue' }, pace: null, outcomes: [], target: { done: false, status: null, note: null, schedule: null },
        campaign: { effect: 'none', note: null }, account: { effect: 'none', loginEffect: 'none' } }
    },
    async reportMilestones() { throw new Error('không dùng') },
    async claimExtraTargets() { throw new Error('không dùng') },
    async beginExtraMilestone() { throw new Error('không dùng') },
    async reportExtra() { throw new Error('không dùng') },
    shouldStop: () => opts.shouldStop ? opts.shouldStop(calls) : false,
    progress: (text, level) => progress.push({ text, level }),
    trace: () => undefined
  }
  const deps = {
    api,
    settings: { source: 'accounts', maxVideoAgeDays: 7, skipPinned: true, accountsPerKeyword: 5, minViews: 0, ...(opts.settings || {}) },
    postsPerTarget: opts.postsPerTarget ?? 2,
    captionKeywords: opts.captionKeywords ?? '',
    captionAiPrompt: opts.captionAiPrompt ?? '',
    commentMaxChars: opts.commentMaxChars ?? 150,
    sleepSeconds: opts.sleepSeconds ?? 0,
    enablePostLike: opts.enablePostLike === true,
    pushOwners: opts.noPush ? undefined : async list => {
      calls.push(`push:${list.map(o => o.username).join(',')}`)
      pushed.push(...list)
      if (opts.pushError) throw new Error('push lỗi')
    },
    async runBlock(name, input) {
      calls.push(`block:${name.replace('[engine] tiktok_', '')}${input.videoId ? `:${input.videoId}` : ''}${opts.profiles && input.username ? `:${input.username}` : ''}`)
      if (opts.blocks && opts.blocks[name]) {
        const res = await opts.blocks[name](input, { byId, submitCount })
        if (res !== undefined) {
          if (name === T.TIKTOK_BLOCKS.submit) submitCount++
          return res
        }
      }
      if (name === T.TIKTOK_BLOCKS.searchAccounts) {
        return { ok: true, output: { state: 'ok', self: 'me', accounts: (opts.accounts ?? []).map(username => ({ username, url: `https://www.tiktok.com/@${username}` })) } }
      }
      if (name === T.TIKTOK_BLOCKS.profile && opts.profiles) {
        const p = opts.profiles[input.username] ?? { state: 'not_found' }
        if (p.state && p.state !== 'ok') return { ok: true, output: { state: p.state, self: 'me' } }
        return { ok: true, output: { state: 'ok', self: 'me', owner: { uniqueId: input.username }, videos: (p.videos ?? []).map(v => ({ id: v.id, kind: 'video',
          username: input.username, url: `https://www.tiktok.com/@${input.username}/video/${v.id}`, pinned: !!v.pinned, views: v.views ?? 100, caption: '' })) } }
      }
      if (name === T.TIKTOK_BLOCKS.profile) {
        return { ok: true, output: { state: 'ok', self: 'me', owner: { uniqueId: 'shop.abc' }, videos: videos.map(v => ({ id: v.id, kind: 'video',
          username: v.username ?? 'shop.abc', url: `https://www.tiktok.com/@${v.username ?? 'shop.abc'}/${v.photo ? 'photo' : 'video'}/${v.id}`, pinned: !!v.pinned,
          views: v.views ?? 100, caption: v.gridCaption ?? '' })) } }
      }
      if (name === T.TIKTOK_BLOCKS.search) {
        return { ok: true, output: { state: 'ok', self: 'me', videos: videos.map(v => ({ id: v.id, kind: 'video', username: v.username ?? 'u1',
          url: `https://www.tiktok.com/@${v.username ?? 'u1'}/video/${v.id}`, caption: v.desc ?? '', views: v.cardNoViews ? null : v.views ?? 100 })) } }
      }
      if (name === T.TIKTOK_BLOCKS.video) {
        // Trang thật: bài ảnh mở bằng /photo/ không có dữ liệu nhúng, chờ tới hết hạn.
        if (/\/photo\//.test(input.url)) return { ok: true, output: { self: 'me', timedOut: true } }
        const v = byId.get(input.videoId)
        if (!v || v.gone) return { ok: true, output: { state: 'not_found', self: 'me' } }
        return { ok: true, output: { state: 'ok', self: 'me', video: { id: v.id, desc: v.desc ?? '', createTime: v.createTime ?? null,
          isAd: !!v.isAd, digged: !!v.digged, views: v.views ?? 100, author: { uniqueId: v.username ?? 'shop.abc', nickname: v.nickname ?? 'Shop ABC',
            signature: v.bio ?? '', followerCount: v.followers ?? 0, videoCount: v.videoCount ?? null, bioLink: v.bioLink ?? '' } } } }
      }
      if (name === T.TIKTOK_BLOCKS.type) return { ok: true, output: { ready: true, typed: input.text } }
      if (name === T.TIKTOK_BLOCKS.like) return { ok: true, output: { liked: true } }
      if (name === T.TIKTOK_BLOCKS.submit) {
        submitCount++
        return { ok: true, output: { posted: true, cid: `c${submitCount}`, commentStatus: 0 } }
      }
      throw new Error(`block lạ ${name}`)
    },
    async loadCommented(ids) {
      calls.push(`ledger:load:${ids.length}`)
      if (opts.loadCommented) return opts.loadCommented(ids)
      return new Set(opts.commented ?? [])
    },
    async markCommented(id) {
      calls.push(`ledger:mark:${id}`)
      if (opts.markCommented) return opts.markCommented(id)
    },
    async loadSeenAccounts(names) {
      calls.push(`seen:load:${names.join(',')}`)
      if (opts.loadSeen) return opts.loadSeen(names)
      return new Set(opts.seen ?? [])
    },
    async markSeenAccount(name) {
      calls.push(`seen:mark:${name}`)
      if (opts.markSeen) return opts.markSeen(name)
    },
    async checkCaption(caption) {
      calls.push('ai')
      if (opts.checkCaption) return opts.checkCaption(caption)
      return { ok: true, matched: true, reason: '', raw: '{"matched":true}' }
    },
    async prepareComment(video) {
      calls.push(`content:${video.authorName}`)
      return opts.content ?? `Hay quá ${video.authorName}`
    },
    async logSearch(entries, summary) { logs.push({ entries, summary }) },
    async sleep(ms) { calls.push(`sleep:${Math.round(ms / 1000)}`); return opts.sleepResult ?? true },
    now: () => NOW,
    captureEvidence: opts.evidence ? async failure => { calls.push(`evidence:${failure.code}`); return 'shot-1' } : undefined
  }
  return { deps, calls, reports, progress, logs, pushed, controller, run: () => T.runTiktokSeedingTarget(deps) }
}

const errOf = r => r.raw.ok ? null : r.raw.signal.errorCode
const order = (calls, ...items) => {
  let i = -1
  for (const item of items) {
    const next = calls.indexOf(item, i + 1)
    if (next < 0) return false
    i = next
  }
  return true
}

async function main() {
  // 1. Theo tài khoản: bỏ video ghim, quá ngày, đã comment; comment đủ 2 video mới
  {
    const fresh1 = daysAgoId(1, 1), fresh2 = daysAgoId(2, 2), fresh3 = daysAgoId(3, 3), pinned = daysAgoId(100, 4), old = daysAgoId(20, 5), done = daysAgoId(1, 6)
    const s = scenario({ videos: [{ id: pinned, pinned: true }, { id: done }, { id: fresh1 }, { id: fresh2 }, { id: fresh3 }, { id: old }], commented: [done] })
    const end = await s.run()
    ok('1 kết thúc', end.done === true, end)
    ok('1 hai comment', s.reports.length === 2 && s.reports.every(r => r.raw.ok), s.reports.map(r => r.raw))
    ok('1 mốc quietOk', s.reports.every(r => r.step.quietOk === true && r.step.actionCode === 'tiktok_comment'))
    ok('1 không mở video thứ 3', !s.calls.includes(`block:open_video:${fresh3}`), s.calls)
    ok('1 thứ tự dấu → sổ → bấm Đăng', order(s.calls, `begin:comment:${fresh1}`, `ledger:mark:${fresh1}`, 'block:comment_submit', `report:comment:${fresh1}`), s.calls)
    ok('1 gõ trước khi ghi dấu', order(s.calls, 'block:comment_type', `begin:comment:${fresh1}`), s.calls)
    ok('1 dòng tiến trình kèm link video', s.progress.length === 4 && s.progress[0].text.startsWith('💬 Đã comment vào video của @shop.abc')
      && s.progress[1].text === `🔗 https://www.tiktok.com/@shop.abc/video/${fresh1}`, s.progress)
    ok('1 log bỏ qua ghim / đã comment / quá ngày', ['Video ghim', 'Đã comment video này trong chiến dịch'].every(reason =>
      s.logs[0].entries.some(e => e.reason === reason)) && s.logs[0].entries.some(e => e.reason.startsWith('Đăng quá 7 ngày')), s.logs[0])
    ok('1 data có cid', s.reports[0].raw.data.tiktok.cid === 'c1' && s.reports[0].raw.data.tiktok.videoId === fresh1, s.reports[0].raw.data)
    ok('1 dòng kết quả có link video', s.reports[0].raw.data.postUrl === s.reports[0].raw.data.tiktok.url && /\/video\//.test(s.reports[0].raw.data.postUrl), s.reports[0].raw.data)
    ok('1 tên trong nội dung', s.calls.includes('content:Shop ABC'))
  }

  // 2. Còn 1 lượt trong khung giờ: chỉ comment 1 dù cài 3
  {
    const s = scenario({ videos: [{ id: daysAgoId(1, 1) }, { id: daysAgoId(1, 2) }, { id: daysAgoId(1, 3) }], postsPerTarget: 3, remainingWindow: 1 })
    await s.run()
    ok('2 chỉ 1 comment', s.reports.length === 1 && s.reports[0].raw.ok, s.reports.map(r => r.raw))
  }

  // 3. Nghỉ giữa hai comment; lần đầu không nghỉ
  {
    const s = scenario({ videos: [{ id: daysAgoId(1, 1) }, { id: daysAgoId(1, 2) }], sleepSeconds: 60 })
    await s.run()
    const sleeps = s.calls.filter(c => c.startsWith('sleep:'))
    ok('3 nghỉ một lần ~60 giây', sleeps.length === 1 && Number(sleeps[0].slice(6)) >= 59, sleeps)
    ok('3 nghỉ sau comment đầu', order(s.calls, 'report:comment:' + daysAgoId(1, 1), sleeps[0], `block:open_video:${daysAgoId(1, 2)}`), s.calls)
  }

  // 4. Lượt bị dừng trong lúc nghỉ: không mở video kế
  {
    const s = scenario({ videos: [{ id: daysAgoId(1, 1) }, { id: daysAgoId(1, 2) }], sleepSeconds: 60, sleepResult: false })
    const end = await s.run()
    ok('4 dừng trong lúc nghỉ', end.done === true && s.reports.length === 1 && !s.calls.includes(`block:open_video:${daysAgoId(1, 2)}`), s.calls)
  }

  // 4b. Bài ảnh: mở bằng /video/<mã>, link ghi lịch sử vẫn là link bài ảnh
  {
    const a = daysAgoId(1, 1), b = daysAgoId(1, 2)
    const s = scenario({ videos: [{ id: a, photo: true }, { id: b, photo: true }], postsPerTarget: 2 })
    await s.run()
    ok('4b comment được cả hai bài ảnh', s.reports.length === 2 && s.reports.every(r => r.raw.ok), s.reports)
    ok('4b link lịch sử giữ /photo/', s.reports.every(r => /\/photo\/\d+$/.test(r.raw.data.postUrl)), s.reports.map(r => r.raw.data.postUrl))
  }

  // 4c. Trang chưa kịp hiện nhãn "Đã ghim" (chạy thật 12/12/2026): 3 video cũ đứng đầu lưới vẫn là video ghim, video mới phía sau vẫn comment được
  {
    const pins = [daysAgoId(150, 1), daysAgoId(130, 2), daysAgoId(620, 3)], fresh = [daysAgoId(2, 4), daysAgoId(3, 5)], old = daysAgoId(40, 6)
    const s = scenario({ videos: [...pins, ...fresh, old].map(v => ({ id: v })), postsPerTarget: 2 })
    await s.run()
    ok('4c comment đủ hai video mới', s.reports.length === 2 && s.reports.every(r => r.raw.ok), s.reports.map(r => r.raw))
    ok('4c ba video đầu ghi là video ghim', s.logs[0].entries.filter(e => e.reason === 'Video ghim').map(e => e.videoId).join() === pins.join(), s.logs[0])
  }
  // 4d. Video ghim trong hạn tuổi nhưng mất nhãn: bỏ qua khi tích "Bỏ qua video ghim", vẫn comment khi không tích
  {
    const pin = daysAgoId(20, 1), fresh = [daysAgoId(1, 2), daysAgoId(2, 3)]
    const videos = [pin, ...fresh].map(v => ({ id: v }))
    const on = scenario({ videos, postsPerTarget: 3, settings: { maxVideoAgeDays: 30 } })
    await on.run()
    ok('4d tích bỏ qua: không mở video ghim', on.reports.length === 2 && !on.calls.includes(`block:open_video:${pin}`), on.calls)
    const off = scenario({ videos, postsPerTarget: 3, settings: { maxVideoAgeDays: 30, skipPinned: false } })
    await off.run()
    ok('4d không tích: comment cả video ghim', off.reports.length === 3, off.reports.length)
  }
  // 4f. Thẻ tìm kiếm không ghi lượt xem: xét theo số lượt xem của trang video
  {
    const few = daysAgoId(1, 1), many = daysAgoId(1, 2)
    const s = scenario({ targetName: 'cà phê', targetUid: 'cà phê', postsPerTarget: 2, settings: { source: 'keyword_videos', minViews: 1000 },
      videos: [{ id: few, views: 50, cardNoViews: true }, { id: many, views: 5000, cardNoViews: true }] })
    await s.run()
    ok('4f chỉ comment video đủ lượt xem', s.reports.length === 1 && s.reports[0].step.key === `comment:${many}`, s.reports.map(x => x.step.key))
    ok('4f log ghi lý do', s.logs[0]?.entries.some(e => e.videoId === few && e.reason === 'Ít hơn 1000 lượt xem'), s.logs[0]?.entries)
  }
  // 4e. Suy video ghim theo thứ tự: chỉ dãy liền ở đầu, tối đa 3
  {
    const flags = days => T.withPinnedByOrder(days.map((d, i) => ({ id: daysAgoId(d, i + 1), pinned: false }))).map(c => c.pinned ? 1 : 0).join('')
    ok('4e lưới thường không có ghim', flags([1, 2, 3, 4]) === '0000', flags([1, 2, 3, 4]))
    ok('4e hai ghim', flags([90, 30, 1, 2]) === '1100', flags([90, 30, 1, 2]))
    ok('4e tối đa ba', flags([90, 80, 70, 60, 1]) === '11100', flags([90, 80, 70, 60, 1]))
    ok('4e ghim mới nhất đứng trước ghim cũ: cả hai là ghim', flags([0, 60, 1, 2]) === '1100', flags([0, 60, 1, 2]))
    ok('4e video hẹn giờ (mã sớm hơn ≤ 10 ngày) không phải ghim', flags([9, 1, 3, 4]) === '0000', flags([9, 1, 3, 4]))
    ok('4e lệch thứ tự từ ô thứ 4 không phải ghim', flags([1, 2, 3, 60, 4]) === '00000', flags([1, 2, 3, 60, 4]))
    ok('4e danh sách một video', flags([300]) === '0', flags([300]))
  }

  // 5. Từ khoá caption (bỏ dấu, chữ thường)
  {
    const a = daysAgoId(1, 1), b = daysAgoId(1, 2)
    const s = scenario({ videos: [{ id: a, desc: 'Mua đồ ăn vặt' }, { id: b, desc: 'Cà PHÊ sữa đá ngon' }], captionKeywords: 'ca phe, tra sua', postsPerTarget: 1 })
    await s.run()
    ok('5 bỏ video không khớp, comment video khớp', s.reports.length === 1 && s.reports[0].step.key === `comment:${b}`, s.reports.map(r => r.step.key))
    ok('5 log không khớp từ khoá', s.logs[0].entries.some(e => e.videoId === a && e.reason === 'Caption không chứa từ khoá' && e.keyword.matched === false), s.logs[0])
  }

  // 6. AI không khớp thì bỏ; AI lỗi thì FB53, không comment
  {
    const a = daysAgoId(1, 1), b = daysAgoId(1, 2)
    const s = scenario({ videos: [{ id: a, desc: 'x' }, { id: b, desc: 'y' }], captionAiPrompt: 'Người cần tìm quán', postsPerTarget: 1,
      checkCaption: caption => ({ ok: true, matched: caption === 'y', reason: 'r', raw: 'raw' }) })
    await s.run()
    ok('6a AI chọn video khớp', s.reports.length === 1 && s.reports[0].step.key === `comment:${b}`, s.reports.map(r => r.step.key))
    const f = scenario({ videos: [{ id: a, desc: 'x' }], captionAiPrompt: 'Người cần tìm quán', checkCaption: () => ({ ok: false, error: 'lỗi 402' }) })
    await f.run()
    ok('6b AI lỗi → FB53 trước khi gửi', f.reports.length === 1 && errOf(f.reports[0]) === 'err_fb_ai_filter_unavailable' && f.reports[0].raw.phase === 'before_send', f.reports)
    ok('6b không ghi dấu, không gõ', !f.calls.some(c => c.startsWith('begin:') || c === 'block:comment_type'), f.calls)
  }

  // 7. Trang tài khoản: captcha / chưa đăng nhập / không còn / riêng tư / lỗi trang
  const profileCase = async (name, output, want, extra = {}) => {
    const s = scenario({ videos: [{ id: daysAgoId(1, 1) }], blocks: { [T.TIKTOK_BLOCKS.profile]: () => ({ ok: true, output }) }, ...extra })
    await s.run()
    ok(name, s.reports.length === 1 && errOf(s.reports[0]) === want && s.reports[0].raw.phase === 'before_send', s.reports.map(r => r.raw))
    return s
  }
  const captcha = await profileCase('7a captcha → TT01', { state: 'challenge', self: null }, 'err_tiktok_challenge', { evidence: true })
  ok('7a có ảnh lỗi', captcha.reports[0].raw.signal.screenshotId === 'shot-1', captcha.reports[0].raw.signal)
  await profileCase('7b chưa đăng nhập → TT02', { state: 'ok', self: '', videos: [] }, 'err_tiktok_logged_out')
  await profileCase('7c tài khoản không còn → TT05', { state: 'not_found', self: 'me' }, 'err_tiktok_target_not_found')
  await profileCase('7d riêng tư → TT05', { state: 'private', self: 'me' }, 'err_tiktok_target_not_found')
  await profileCase('7e trang lỗi → TT10', { state: 'error_page', self: 'me' }, 'err_tiktok_page_error')
  await profileCase('7f hết giờ → TT10', { state: 'loading', self: null, timedOut: true }, 'err_tiktok_page_error')
  await profileCase('7g chưa có video → TT11', { state: 'ok', self: 'me', videos: [] }, 'err_tiktok_no_video')

  // 8. Không còn video mới phù hợp → TT11 (mốc pick)
  {
    const s = scenario({ videos: [{ id: daysAgoId(30, 1) }, { id: daysAgoId(1, 2) }], commented: [daysAgoId(1, 2)] })
    await s.run()
    ok('8 không video mới → TT11', s.reports.length === 1 && s.reports[0].step.key === 'pick' && errOf(s.reports[0]) === 'err_tiktok_no_video', s.reports)
  }

  // 9. Video tắt comment → bỏ qua, comment video sau
  {
    const a = daysAgoId(1, 1), b = daysAgoId(1, 2)
    let first = true
    const s = scenario({ videos: [{ id: a }, { id: b }], postsPerTarget: 1, blocks: { [T.TIKTOK_BLOCKS.type]: () => {
      if (!first) return undefined
      first = false
      return { ok: true, output: { state: 'disabled', ready: false } }
    } } })
    await s.run()
    ok('9 bỏ video tắt comment', s.reports.length === 1 && s.reports[0].step.key === `comment:${b}` && s.reports[0].raw.ok, s.reports.map(r => r.step.key))
  }

  // 10. Không gõ được (không thấy ô) → TT07 trước khi gửi, không ghi dấu
  {
    const s = scenario({ videos: [{ id: daysAgoId(1, 1) }], blocks: { [T.TIKTOK_BLOCKS.type]: () => ({ ok: true, output: { ready: false, reason: 'no_editor' } }) } })
    await s.run()
    ok('10 TT07', s.reports.length === 1 && errOf(s.reports[0]) === 'err_tiktok_comment_box_not_found' && s.reports[0].raw.phase === 'before_send', s.reports)
    ok('10 không ghi dấu', !s.calls.some(c => c.startsWith('begin:') || c.startsWith('ledger:mark')), s.calls)
  }

  // 11. TikTok từ chối: quá nhanh → TT03 dừng data; lỗi khác → TT09 thử video kế
  {
    const a = daysAgoId(1, 1), b = daysAgoId(1, 2)
    const fast = scenario({ videos: [{ id: a }, { id: b }], blocks: { [T.TIKTOK_BLOCKS.submit]: () => ({ ok: true, output: { rejected: true, statusCode: 2066,
      statusMsg: 'You are commenting too fast. Take a rest.' } }) } })
    await fast.run()
    ok('11a quá nhanh → TT03, không thử video kế', fast.reports.length === 1 && errOf(fast.reports[0]) === 'err_tiktok_comment_rate_limited'
      && fast.reports[0].raw.phase === 'before_send' && !fast.calls.includes(`block:open_video:${b}`), fast.reports.map(r => r.raw))
    let n = 0
    const other = scenario({ videos: [{ id: a }, { id: b }], postsPerTarget: 1, blocks: { [T.TIKTOK_BLOCKS.submit]: () => n++ === 0
      ? { ok: true, output: { rejected: true, statusCode: 9, statusMsg: 'Something went wrong' } } : undefined } })
    await other.run()
    ok('11b lỗi khác → TT09 rồi comment video kế', other.reports.length === 2 && errOf(other.reports[0]) === 'err_tiktok_comment_rejected'
      && other.reports[1].raw.ok && other.reports[1].step.key === `comment:${b}`, other.reports.map(r => [r.step.key, r.raw.ok]))
    const banned = scenario({ videos: [{ id: a }, { id: b }], blocks: { [T.TIKTOK_BLOCKS.submit]: () => ({ ok: true, output: { rejected: true, statusCode: 2061,
      statusMsg: 'Tài khoản của bạn đang bị hạn chế bình luận' } }) } })
    await banned.run()
    ok('11c bị hạn chế → TT06', banned.reports.length === 1 && errOf(banned.reports[0]) === 'err_tiktok_comment_restricted', banned.reports.map(r => r.raw))
  }

  // 12. Đã bấm Đăng mà không rõ kết quả → TT08 không rõ đã gửi; video đã vào sổ
  {
    const s = scenario({ videos: [{ id: daysAgoId(1, 1) }], postsPerTarget: 1, blocks: { [T.TIKTOK_BLOCKS.submit]: () => ({ ok: true, output: { timedOut: true } }) } })
    await s.run()
    const r = s.reports[0]
    ok('12 TT08 vẫn có link video', /\/video\//.test(r.raw.data?.postUrl || ''), r.raw)
    ok('12 TT08 in_flight', s.reports.length === 1 && errOf(r) === 'err_tiktok_comment_unknown' && r.raw.phase === 'in_flight'
      && r.raw.evidence && r.raw.evidence.deliveryState === 'unknown', r)
    ok('12 đã ghi sổ trước khi bấm', order(s.calls, `ledger:mark:${daysAgoId(1, 1)}`, 'block:comment_submit'), s.calls)
    const thrown = scenario({ videos: [{ id: daysAgoId(1, 1) }], postsPerTarget: 1, blocks: { [T.TIKTOK_BLOCKS.submit]: () => ({ ok: false, error: 'Execution context was destroyed' }) } })
    await thrown.run()
    ok('12b block lỗi sau cú bấm → TT08', errOf(thrown.reports[0]) === 'err_tiktok_comment_unknown' && thrown.reports[0].raw.phase === 'in_flight', thrown.reports)
    const notClicked = scenario({ videos: [{ id: daysAgoId(1, 1) }], blocks: { [T.TIKTOK_BLOCKS.submit]: () => ({ ok: true, output: { notClicked: true } }) } })
    await notClicked.run()
    ok('12c không bấm được → TT07 trước khi gửi', errOf(notClicked.reports[0]) === 'err_tiktok_comment_box_not_found'
      && notClicked.reports[0].raw.phase === 'before_send', notClicked.reports)
  }

  // 13. DB không cho ghi dấu: báo trước khi gửi, không bấm
  {
    const s = scenario({ videos: [{ id: daysAgoId(1, 1) }], begin: () => ({ refused: 'gate_closed' }) })
    const end = await s.run()
    ok('13 không bấm khi DB không cho', !s.calls.includes('block:comment_submit') && !s.calls.some(c => c.startsWith('ledger:mark')), s.calls)
    ok('13 báo trước khi gửi', s.reports.length === 1 && s.reports[0].raw.phase === 'before_send' && end.done === true, s.reports)
    const lost = scenario({ videos: [{ id: daysAgoId(1, 1) }], begin: () => ({ stop: true, reason: 'ownership_lost' }) })
    const lostEnd = await lost.run()
    ok('13b mất lease → trả dừng, không báo', lostEnd.stop === true && lostEnd.reason === 'ownership_lost' && lost.reports.length === 0, { lostEnd, reports: lost.reports })
  }

  // 14. Ghi sổ lỗi: không bấm, báo NET01 trước khi gửi
  {
    const s = scenario({ videos: [{ id: daysAgoId(1, 1) }], markCommented: () => { throw new Error('fetch failed') } })
    await s.run()
    ok('14 không bấm khi sổ lỗi', !s.calls.includes('block:comment_submit'), s.calls)
    ok('14 NET01 trước khi gửi', s.reports.length === 1 && errOf(s.reports[0]) === 'err_network_offline' && s.reports[0].raw.phase === 'before_send', s.reports)
  }

  // 15. DB chốt data sau comment đầu (chính sách bỏ bước còn lại) → không comment tiếp
  {
    const s = scenario({ videos: [{ id: daysAgoId(1, 1) }, { id: daysAgoId(1, 2) }], report: () => ({ ok: true, dryRun: false, next: { action: 'continue' },
      pace: null, outcomes: [], target: { done: true, status: 'hoàn thành', note: null, schedule: null }, campaign: { effect: 'none', note: null },
      account: { effect: 'none', loginEffect: 'none' } }) })
    await s.run()
    ok('15 dừng khi data đã chốt', s.reports.length === 1, s.reports.map(r => r.step.key))
  }

  // 16. Mất lease khi báo kết quả → trả dừng cho lõi
  {
    const s = scenario({ videos: [{ id: daysAgoId(1, 1) }], report: () => ({ stop: true, reason: 'ownership_lost' }) })
    const end = await s.run()
    ok('16 mất lease khi báo', end.stop === true && end.reason === 'ownership_lost', end)
  }

  // 17. Tìm video: từ khoá, lượt xem tối thiểu, video quảng cáo, ngày theo createTime
  {
    const low = daysAgoId(1, 1), ad = daysAgoId(1, 2), oldByTime = daysAgoId(1, 3), good = daysAgoId(1, 4)
    const s = scenario({ targetName: 'cà phê sài gòn', targetUid: 'cà phê sài gòn', postsPerTarget: 1,
      settings: { source: 'keyword_videos', maxVideoAgeDays: 30, minViews: 1000 },
      videos: [{ id: low, views: 50, username: 'a1' }, { id: ad, views: 5000, isAd: true, username: 'a2' },
        { id: oldByTime, views: 5000, createTime: Math.floor(NOW / 1000) - 90 * 86400, username: 'a3' }, { id: good, views: 9000, username: 'a4', nickname: 'Quán A4' }] })
    let searchInput = null
    s.deps.runBlock = (orig => async (name, input) => { if (name === T.TIKTOK_BLOCKS.search) searchInput = input; return orig(name, input) })(s.deps.runBlock)
    await s.run()
    ok('17 gửi từ khoá cho block', searchInput && searchInput.keyword === 'cà phê sài gòn', searchInput)
    ok('17 comment đúng video', s.reports.length === 1 && s.reports[0].step.key === `comment:${good}` && s.reports[0].raw.data.tiktok.owner === 'a4', s.reports.map(r => r.raw))
    const reasons = Object.fromEntries(s.logs[0].entries.map(e => [e.videoId, e.reason]))
    ok('17 lý do bỏ', reasons[low] === 'Ít hơn 1000 lượt xem' && reasons[ad] === 'Video quảng cáo' && reasons[oldByTime] === 'Đăng quá 30 ngày', reasons)
    ok('17 không mở video ít lượt xem', !s.calls.includes(`block:open_video:${low}`), s.calls)
  }

  // 18. Mở trang lỗi mạng → NET01; block treo → TT10
  {
    const net = scenario({ videos: [{ id: daysAgoId(1, 1) }], blocks: { [T.TIKTOK_BLOCKS.profile]: () => ({ ok: false, error: "ERR_CONNECTION_RESET (-101) loading 'https://www.tiktok.com/@x'" }) } })
    await net.run()
    ok('18a lỗi mạng → NET01', errOf(net.reports[0]) === 'err_network_offline', net.reports)
    const hang = scenario({ videos: [{ id: daysAgoId(1, 1) }], blocks: { [T.TIKTOK_BLOCKS.video]: () => ({ ok: false, error: 'treo', hang: true }) } })
    await hang.run()
    ok('18b block treo → TT10', errOf(hang.reports[0]) === 'err_tiktok_page_error', hang.reports)
  }

  // 18c. Một video không tải được → bỏ video đó; hai video liền nhau → TT10
  {
    const a = daysAgoId(1, 1), b = daysAgoId(1, 2), c = daysAgoId(1, 3)
    const one = scenario({ videos: [{ id: a }, { id: b }], postsPerTarget: 1, blocks: { [T.TIKTOK_BLOCKS.video]: input => input.videoId === a
      ? { ok: true, output: { url: 'x', timedOut: true } } : undefined } })
    await one.run()
    ok('18c bỏ video không tải được', one.reports.length === 1 && one.reports[0].raw.ok && one.reports[0].step.key === `comment:${b}`
      && one.logs[0].entries.some(e => e.videoId === a && e.reason === 'TikTok chưa tải được video'), one.reports.map(r => r.step.key))
    const two = scenario({ videos: [{ id: a }, { id: b }, { id: c }], blocks: { [T.TIKTOK_BLOCKS.video]: input => input.videoId !== c
      ? { ok: true, output: { url: 'x', state: 'error_page', self: 'me' } } : undefined } })
    await two.run()
    ok('18d hai video liền không tải được → TT10', two.reports.length === 1 && errOf(two.reports[0]) === 'err_tiktok_page_error'
      && !two.calls.includes(`block:open_video:${c}`), two.reports.map(r => r.raw))
  }

  // 19. Lượt bị huỷ trước cú bấm: không ghi dấu, không báo
  {
    let s
    s = scenario({ videos: [{ id: daysAgoId(1, 1) }], blocks: { [T.TIKTOK_BLOCKS.type]: input => { s.controller.abort(); return { ok: true, output: { ready: true, typed: input.text } } } } })
    const end = await s.run()
    ok('19 huỷ trước cú bấm', end.done === true && !s.calls.some(c => c.startsWith('begin:')) && s.reports.length === 0, { end, calls: s.calls })
  }

  // 20. Comment dài / nhiều dòng thành một dòng, cắt theo giới hạn
  {
    let typed = null
    const s = scenario({ videos: [{ id: daysAgoId(1, 1) }], postsPerTarget: 1, commentMaxChars: 10, content: 'Dòng 1\nDòng hai rất dài',
      blocks: { [T.TIKTOK_BLOCKS.type]: input => { typed = input.text; return undefined } } })
    await s.run()
    ok('20 một dòng, ≤ 10 ký tự', typed !== null && !/\n/.test(typed) && Array.from(typed).length <= 10, typed)
  }

  // 21. Tổng kết Log tìm video
  {
    const s = scenario({ videos: [{ id: daysAgoId(1, 1) }, { id: daysAgoId(1, 2) }] })
    await s.run()
    ok('21 tổng kết', s.logs.length === 1 && s.logs[0].summary === '@shop.abc: xét 2 video, comment 2', s.logs[0] && s.logs[0].summary)
  }

  // 23. Tìm tài khoản: bỏ chính mình + tài khoản đã xét, lấy 2 tài khoản, mỗi tài khoản tối đa 2 video, ghi sổ đã xét
  {
    const a1 = [daysAgoId(1, 11), daysAgoId(2, 12), daysAgoId(3, 13)], a3 = [daysAgoId(1, 31), daysAgoId(30, 32)]
    const s = scenario({ targetName: 'quán ăn', targetUid: 'quán ăn', settings: { source: 'keyword_accounts', accountsPerKeyword: 2 },
      accounts: ['me', 'a1', 'a2', 'a3', 'a4'], seen: ['a2'],
      profiles: { a1: { videos: a1.map(id => ({ id })) }, a3: { videos: a3.map(id => ({ id })) }, a4: { videos: [{ id: daysAgoId(1, 41) }] } } })
    const end = await s.run()
    ok('23 kết thúc', end.done === true, end)
    ok('23 ba comment', s.reports.length === 3 && s.reports.every(r => r.raw.ok), s.reports.map(r => r.raw))
    ok('23 hỏi sổ không có chính mình', s.calls.includes('seen:load:a1,a2,a3,a4'), s.calls)
    ok('23 thứ tự', order(s.calls, 'block:search_accounts', 'seen:load:a1,a2,a3,a4', 'block:profile_videos:a1', `ledger:mark:${a1[0]}`,
      `ledger:mark:${a1[1]}`, 'seen:mark:a1', 'block:profile_videos:a3', `ledger:mark:${a3[0]}`, 'seen:mark:a3'), s.calls)
    ok('23 không mở a2 / a4 / video thứ 3 của a1', !s.calls.includes('block:profile_videos:a2') && !s.calls.includes('block:profile_videos:a4')
      && !s.calls.includes(`ledger:mark:${a1[2]}`), s.calls)
    ok('23 tổng kết', s.logs[0] && s.logs[0].summary === 'quán ăn: xét 2 tài khoản, 3 video, comment 3', s.logs[0] && s.logs[0].summary)
  }

  // 23b. Cả từ khoá không vượt số comment còn được (3): a1 hai video, a2 một video, a3 không mở
  {
    const s = scenario({ targetName: 'quán ăn', targetUid: 'quán ăn', settings: { source: 'keyword_accounts', accountsPerKeyword: 3 }, remainingWindow: 3,
      accounts: ['a1', 'a2', 'a3'],
      profiles: { a1: { videos: [{ id: daysAgoId(1, 1) }, { id: daysAgoId(1, 2) }] }, a2: { videos: [{ id: daysAgoId(1, 3) }, { id: daysAgoId(1, 4) }] },
        a3: { videos: [{ id: daysAgoId(1, 5) }] } } })
    await s.run()
    ok('23b ba comment', s.reports.filter(r => r.raw.ok).length === 3, s.reports.map(r => r.raw))
    ok('23b không mở a3', !s.calls.includes('block:profile_videos:a3'), s.calls)
    ok('23b a2 một video', s.calls.includes(`ledger:mark:${daysAgoId(1, 3)}`) && !s.calls.includes(`ledger:mark:${daysAgoId(1, 4)}`), s.calls)
  }

  // 23c. Tài khoản riêng tư / chưa có video / video đều cũ: bỏ qua, vẫn ghi đã xét; cuối cùng TT11
  {
    const s = scenario({ targetName: 'quán ăn', targetUid: 'quán ăn', settings: { source: 'keyword_accounts', accountsPerKeyword: 5 },
      accounts: ['a1', 'a2', 'a3'], profiles: { a1: { state: 'private' }, a2: { videos: [] }, a3: { videos: [{ id: daysAgoId(40, 1) }] } } })
    const end = await s.run()
    ok('23c kết thúc', end.done === true, end)
    ok('23c ghi đã xét cả ba', ['a1', 'a2', 'a3'].every(n => s.calls.includes(`seen:mark:${n}`)), s.calls)
    ok('23c TT11', s.reports.length === 1 && errOf(s.reports[0]) === 'err_tiktok_no_video'
      && s.reports[0].raw.signal.message === 'Đã xét 3 tài khoản, 0 video, không có video phù hợp', s.reports.map(r => r.raw))
    const reasons = s.logs[0].entries.map(e => e.reason)
    ok('23c log tài khoản', reasons.includes('Tài khoản không tồn tại hoặc để riêng tư') && reasons.includes('Tài khoản chưa có video'), reasons)
  }

  // 23d. Mọi tài khoản tìm được đã xét → TT11, không mở trang tài khoản nào
  {
    const s = scenario({ targetName: 'quán ăn', targetUid: 'quán ăn', settings: { source: 'keyword_accounts' }, accounts: ['a1', 'a2'], seen: ['a1', 'a2'], profiles: {} })
    await s.run()
    ok('23d TT11', s.reports.length === 1 && errOf(s.reports[0]) === 'err_tiktok_no_video' && s.reports[0].raw.signal.code === 'tiktok:no_new_account', s.reports.map(r => r.raw))
    ok('23d không mở tài khoản', !s.calls.some(c => c.startsWith('block:profile_videos')), s.calls)
  }

  // 23e. Không tìm thấy tài khoản nào (chỉ có chính mình) → TT11
  {
    const s = scenario({ targetName: 'quán ăn', targetUid: 'quán ăn', settings: { source: 'keyword_accounts' }, accounts: ['me'], profiles: {} })
    await s.run()
    ok('23e TT11', s.reports.length === 1 && s.reports[0].raw.signal.code === 'tiktok:no_account', s.reports.map(r => r.raw))
    ok('23e không hỏi sổ', !s.calls.some(c => c.startsWith('seen:')), s.calls)
  }

  // 23f. Sổ tài khoản lỗi mạng → NET01, chưa mở tài khoản
  {
    const s = scenario({ targetName: 'quán ăn', targetUid: 'quán ăn', settings: { source: 'keyword_accounts' }, accounts: ['a1'], profiles: { a1: { videos: [] } },
      loadSeen: async () => { throw new Error('fetch failed') } })
    await s.run()
    ok('23f NET01', s.reports.length === 1 && errOf(s.reports[0]) === 'err_network_offline', s.reports.map(r => r.raw))
    ok('23f chưa mở tài khoản', !s.calls.some(c => c.startsWith('block:profile_videos')), s.calls)
  }

  // 23g. Lượt bị dừng sau comment đầu ở a1: vẫn ghi a1 đã xét, không mở a2
  {
    const s = scenario({ targetName: 'quán ăn', targetUid: 'quán ăn', settings: { source: 'keyword_accounts', accountsPerKeyword: 2 }, accounts: ['a1', 'a2'],
      profiles: { a1: { videos: [{ id: daysAgoId(1, 1) }, { id: daysAgoId(1, 2) }] }, a2: { videos: [{ id: daysAgoId(1, 3) }] } },
      shouldStop: calls => calls.filter(c => c.startsWith('report:comment:')).length >= 1 })
    await s.run()
    ok('23g một comment', s.reports.length === 1 && s.reports[0].raw.ok, s.reports.map(r => r.raw))
    ok('23g ghi a1 đã xét', s.calls.includes('seen:mark:a1') && !s.calls.includes('block:profile_videos:a2'), s.calls)
  }

  // 23h. Lỗi trang tài khoản (TT10) giữa chừng: không ghi tài khoản đó đã xét
  {
    const s = scenario({ targetName: 'quán ăn', targetUid: 'quán ăn', settings: { source: 'keyword_accounts', accountsPerKeyword: 2 }, accounts: ['a1', 'a2'],
      profiles: { a1: { state: 'error_page' }, a2: { videos: [{ id: daysAgoId(1, 3) }] } } })
    await s.run()
    ok('23h TT10', s.reports.length === 1 && errOf(s.reports[0]) === 'err_tiktok_page_error', s.reports.map(r => r.raw))
    ok('23h không ghi đã xét', !s.calls.some(c => c.startsWith('seen:mark:')), s.calls)
  }

  // 23i. Bỏ video ghim nhưng không xét lượt xem tối thiểu (chỉ nguồn "tìm video")
  {
    const s = scenario({ targetName: 'quán ăn', targetUid: 'quán ăn', settings: { source: 'keyword_accounts', accountsPerKeyword: 1, minViews: 1000 }, accounts: ['a1'],
      profiles: { a1: { videos: [{ id: daysAgoId(1, 1), pinned: true }, { id: daysAgoId(1, 2), views: 5 }] } } })
    await s.run()
    ok('23i bỏ ghim, không xét lượt xem', s.calls.includes(`ledger:mark:${daysAgoId(1, 2)}`) && !s.calls.includes(`ledger:mark:${daysAgoId(1, 1)}`), s.calls)
  }

  // 24. Thả tim sau comment: chỉ khi bật + claim cho, bỏ video đã thả tim, theo lượt còn lại, mỗi lần một dòng "Thả tim TikTok"
  {
    const like = { decision: 'allow', required: false, remainingDaily: 1, remainingWindow: 5 }
    const vids = [{ id: daysAgoId(1, 1), digged: true }, { id: daysAgoId(1, 2) }, { id: daysAgoId(1, 3) }]
    const s = scenario({ videos: vids, postsPerTarget: 3, enablePostLike: true, likeGate: like })
    await s.run()
    const likeBlocks = s.calls.filter(c => c.startsWith('block:like'))
    const likeReports = s.reports.filter(r => r.step.actionCode === 'tiktok_like')
    ok('24 bỏ video đã thả tim, theo lượt còn lại (1)', likeBlocks.length === 1 && s.calls.includes(`begin:like:${daysAgoId(1, 2)}`), s.calls)
    ok('24 dòng thả tim', likeReports.length === 1 && likeReports[0].raw.ok === true && likeReports[0].step.actionName === 'Thả tim TikTok', likeReports)
    ok('24 tiến trình thả tim', s.progress.some(p => p.text === '👍 Đã thả tim video của @shop.abc'), s.progress)
    ok('24 thả tim sau comment', s.calls.indexOf(`report:comment:${daysAgoId(1, 2)}`) < s.calls.indexOf(`begin:like:${daysAgoId(1, 2)}`), s.calls)
    const off = scenario({ videos: vids, postsPerTarget: 3, enablePostLike: false, likeGate: like })
    await off.run()
    ok('24 tắt thả tim', !off.calls.some(c => c.includes('like')), off.calls)
    const blocked = scenario({ videos: vids, postsPerTarget: 3, enablePostLike: true, likeGate: { ...like, decision: 'blocked' } })
    await blocked.run()
    ok('24 claim không cho thả tim', !blocked.calls.some(c => c.includes('like')), blocked.calls)
    const noGate = scenario({ videos: vids, postsPerTarget: 3, enablePostLike: true })
    await noGate.run()
    ok('24 claim không có thao tác thả tim', !noGate.calls.some(c => c.includes('like')), noGate.calls)
  }

  // 24b. Thả tim lỗi: không bấm được / TikTok từ chối → TT12 trước khi gửi, không rõ → TT13; comment vẫn chạy tiếp
  {
    const like = { decision: 'allow', required: false, remainingDaily: 9, remainingWindow: 9 }
    const vids = [{ id: daysAgoId(1, 1) }, { id: daysAgoId(1, 2) }, { id: daysAgoId(1, 3) }]
    const answers = [{ notClicked: true, reason: 'không thấy nút' }, { rejected: true, statusCode: 8 }, {}]
    let n = 0
    const s = scenario({ videos: vids, postsPerTarget: 3, enablePostLike: true, likeGate: like,
      blocks: { [T.TIKTOK_BLOCKS.like]: async () => ({ ok: true, output: answers[n++] }) } })
    await s.run()
    const likeReports = s.reports.filter(r => r.step.actionCode === 'tiktok_like')
    const codes = likeReports.map(r => `${r.raw.signal?.errorCode}:${r.raw.phase}`)
    ok('24b mã lỗi thả tim', JSON.stringify(codes) === JSON.stringify(['err_tiktok_like_failed:before_send', 'err_tiktok_like_failed:before_send',
      'err_tiktok_like_unknown:in_flight']), codes)
    ok('24b comment vẫn đủ 3', s.reports.filter(r => r.step.actionCode === 'tiktok_comment' && r.raw.ok).length === 3, s.calls)
    const blockErr = scenario({ videos: [vids[0]], postsPerTarget: 1, enablePostLike: true, likeGate: like,
      blocks: { [T.TIKTOK_BLOCKS.like]: async () => ({ ok: false, error: 'treo' }) } })
    await blockErr.run()
    const r = blockErr.reports.find(x => x.step.actionCode === 'tiktok_like')
    ok('24b block thả tim lỗi = không rõ', r && r.raw.signal.errorCode === 'err_tiktok_like_unknown' && r.raw.evidence?.deliveryState === 'unknown', r)
    const captcha = scenario({ videos: vids, postsPerTarget: 3, enablePostLike: true, likeGate: like,
      blocks: { [T.TIKTOK_BLOCKS.like]: async () => ({ ok: true, output: { challenge: true } }) } })
    await captcha.run()
    ok('24b captcha khi thả tim dừng data', captcha.reports.filter(x => x.step.actionCode === 'tiktok_comment' && x.raw.ok).length === 1
      && captcha.reports.some(x => x.raw.signal?.errorCode === 'err_tiktok_challenge'), captcha.calls)
    const dbNo = scenario({ videos: vids, postsPerTarget: 3, enablePostLike: true, likeGate: like,
      begin: step => step.actionCode === 'tiktok_like' ? { skip: true } : 'ok' })
    await dbNo.run()
    ok('24b DB không cho ghi dấu thả tim: bỏ thả tim, comment tiếp', dbNo.calls.filter(c => c.startsWith('begin:like')).length === 1
      && !dbNo.calls.some(c => c.startsWith('block:like')) && dbNo.reports.filter(x => x.step.actionCode === 'tiktok_comment' && x.raw.ok).length === 3, dbNo.calls)
  }

  // 25. Chủ video: ghi trong dòng comment, đẩy một lần ở cuối data; lỗi đẩy không làm hỏng data
  {
    const vids = [{ id: daysAgoId(1, 1), username: 'shop.abc', bio: 'Zalo 0909 123 456 · a@b.vn', followers: 1200, videoCount: 33, bioLink: 'https://x.vn' },
      { id: daysAgoId(1, 2), username: 'shop.abc' }]
    const s = scenario({ videos: vids, postsPerTarget: 2 })
    await s.run()
    const row = s.reports.find(r => r.step.actionCode === 'tiktok_comment' && r.raw.ok)
    const author = row?.raw.data?.tiktok?.author
    ok('25 dòng comment có chủ video', author && author.username === 'shop.abc' && author.followers === 1200 && author.videoCount === 33
      && author.bioLink.includes('https://x.vn'), author)
    ok('25 đẩy một lần ở cuối', s.calls.filter(c => c.startsWith('push:')).length === 1 && s.calls.includes('push:shop.abc,shop.abc')
      && s.calls.indexOf('push:shop.abc,shop.abc') > s.calls.lastIndexOf(`report:comment:${daysAgoId(1, 2)}`), s.calls)
    ok('25 bản ghi chủ video', s.pushed[0].videoUrl.endsWith(`/video/${daysAgoId(1, 1)}`) && s.pushed[0].commentText.length > 0, s.pushed[0])
    const bad = scenario({ videos: vids, postsPerTarget: 1, pushError: true })
    await bad.run()
    ok('25 lỗi đẩy không ném', bad.calls.some(c => c.startsWith('push:')) && bad.logs.length === 1, bad.calls)
    const none = scenario({ videos: [{ id: daysAgoId(20, 1) }], postsPerTarget: 1 })
    await none.run()
    ok('25 không comment thì không đẩy', !none.calls.some(c => c.startsWith('push:')), none.calls)
  }

  // 26. TT14 (V793): TikTok trả status 2 (comment bị ẩn) → dòng thất bại TT14 sau khi gửi, vẫn kèm data video / chủ video, không in "💬 Đã comment";
  //     video vẫn tính là đã comment (không comment thêm video khác), chủ video vẫn đẩy Nhóm data, vẫn thả tim; status 7 / 1 vẫn là thành công.
  {
    const vids = [{ id: daysAgoId(1, 1) }, { id: daysAgoId(1, 2) }, { id: daysAgoId(1, 3) }]
    const statuses = [2, 7]
    const s = scenario({ videos: vids, postsPerTarget: 2, enablePostLike: true, likeGate: { decision: 'allow', required: false, remainingDaily: 5, remainingWindow: 5 },
      blocks: { [T.TIKTOK_BLOCKS.submit]: (input, ctx) => ({ ok: true, output: { posted: true, cid: `h${ctx.submitCount + 1}`, commentStatus: statuses[ctx.submitCount] } }) } })
    await s.run()
    const comments = s.reports.filter(r => r.step.actionCode === 'tiktok_comment')
    ok('26 hai comment: đúng 2 video, không mở video thứ 3', comments.length === 2 && !s.calls.includes(`block:open_video:${daysAgoId(1, 3)}`), s.calls)
    const hid = comments[0].raw
    ok('26 status 2 → TT14 sau khi gửi', hid.ok === false && errOf(comments[0]) === 'err_tiktok_comment_hidden' && hid.phase === 'after_send'
      && hid.signal.code === 'tiktok:hidden' && !hid.evidence, hid)
    ok('26 TT14 kèm data video + chủ video + hidden', hid.data.tiktok.hidden === true && hid.data.tiktok.commentStatus === 2 && hid.data.tiktok.cid === 'h1'
      && hid.data.tiktok.author.username === 'shop.abc' && /\/video\//.test(hid.data.postUrl), hid.data)
    ok('26 status 7 vẫn thành công', comments[1].raw.ok === true && comments[1].raw.data.tiktok.commentStatus === 7 && !('hidden' in comments[1].raw.data.tiktok), comments[1].raw)
    ok('26 không in "Đã comment" cho comment bị ẩn, vẫn in link', s.progress.filter(p => p.text.startsWith('💬 Đã comment')).length === 1
      && s.progress.some(p => p.text === `🔗 https://www.tiktok.com/@shop.abc/video/${daysAgoId(1, 1)}`), s.progress)
    ok('26 vẫn thả tim video có comment bị ẩn', s.calls.includes(`begin:like:${daysAgoId(1, 1)}`), s.calls)
    ok('26 đẩy cả hai chủ video', s.pushed.length === 2, s.pushed)
    ok('26 log tìm video ghi "Comment bị TikTok ẩn"', s.logs[0].entries.some(e => e.status === 'failed' && e.reason === 'Comment bị TikTok ẩn'), s.logs[0])
    const ev = scenario({ videos: [{ id: daysAgoId(1, 1) }], postsPerTarget: 1, evidence: true,
      blocks: { [T.TIKTOK_BLOCKS.submit]: () => ({ ok: true, output: { posted: true, cid: 'h1', commentStatus: 2 } }) } })
    await ev.run()
    ok('26 không chụp ảnh lỗi cho TT14', !ev.calls.some(c => c.startsWith('evidence:')), ev.calls)
  }

  // 22. Hàm phụ
  ok('22 phân loại quá nhanh (vi)', T.classifyTiktokRejection('Bạn đang bình luận quá nhanh') === 'err_tiktok_comment_rate_limited')
  ok('22 phân loại khác', T.classifyTiktokRejection('') === 'err_tiktok_comment_rejected')
  ok('22 AI JSON trong khung', JSON.stringify(T.parseTiktokCaptionAiResult('```json\n{"matched": false, "reason": "x"}\n```')) === JSON.stringify({ matched: false, reason: 'x', raw: '```json\n{"matched": false, "reason": "x"}\n```' }))
  ok('22 AI sai khuôn', T.parseTiktokCaptionAiResult('không') === null)
  ok('22 AI "match"', T.parseTiktokCaptionAiResult('{"match": true}').matched === true)
  ok('22 lỗi AI vô vọng', T.isHopelessAiError('AI lỗi 402: no credits') && !T.isHopelessAiError('AI lỗi 503'))
  const payload = T.tiktokCaptionAiPayload('- Người cần tìm quán\n- Hỏi giá', 'Caption "a"')
  ok('22 payload AI', payload.criteria === '1. Người cần tìm quán\n2. Hỏi giá' && payload.content === JSON.stringify('Caption "a"') && /^video TikTok/.test(payload.entity_type), payload)

  console.log(`\n${pass} đạt, ${fail} hỏng`)
  process.exit(fail ? 1 : 0)
}

main().catch(error => { console.error(error); process.exit(1) })
