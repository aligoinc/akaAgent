// Giả lập ngẫu nhiên bộ chạy một data TikTok (tiktokSeedingTarget.ts, mã thật) trên một "TikTok giả" có sẵn sự thật của từng video:
//   node scripts/tiktok/runner-fuzz.cjs [--seed 1] [--cases 3000] [--mutants]
// Mỗi ca là một chiến dịch: cài đặt ngẫu nhiên, 1–4 data, mỗi data chạy 1–3 lượt (data về hàng đợi / app chết rồi chạy lại) trên cùng một sổ
// video. Máy chủ giả ghi từng comment / tim thật sự đến nơi; luật kiểm viết lại từ phương án, không dùng hàm của bộ chạy.
// --mutants: làm hỏng mã theo từng kiểu, bài này phải bắt được (kiểm chính bài kiểm).
const fs = require('fs')
const os = require('os')
const path = require('path')
const { buildSync } = require('esbuild')

const SRC = path.join(__dirname, '../../src/main/engineAdapters/tiktok/tiktokSeedingTarget.ts')
const arg = (name, fallback) => { const i = process.argv.indexOf(name); return i > 0 ? Number(process.argv[i + 1]) : fallback }
const SEED = arg('--seed', 1)
const CASES = arg('--cases', 3000)

/** Nạp bộ chạy; `mutate` sửa mã nguồn trước khi dựng (tệp tạm nằm cạnh tệp thật để giữ đường dẫn import). */
function load(mutate) {
  const out = path.join(os.tmpdir(), `tiktok-fuzz-${process.pid}-${Math.random().toString(36).slice(2)}.cjs`)
  const text = fs.readFileSync(SRC, 'utf8')
  const source = mutate ? mutate(text) : text
  if (mutate && source === text) throw new Error('bản làm hỏng không đổi gì')
  buildSync({ stdin: { contents: source, resolveDir: path.dirname(SRC), sourcefile: SRC, loader: 'ts' }, bundle: true, platform: 'node', format: 'cjs',
    outfile: out, logLevel: 'silent' })
  const mod = require(out)
  fs.unlinkSync(out)
  return mod
}

const NOW = Date.UTC(2026, 11, 12, 3, 0, 0)
const DAY = 86400

function rng(seed) {
  let a = seed >>> 0
  const next = () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296 }
  return { next, int: (lo, hi) => lo + Math.floor(next() * (hi - lo + 1)), chance: p => next() < p, pick: list => list[Math.floor(next() * list.length)] }
}

const CAPTIONS = ['Quán cà phê ĐẸP ở Đà Lạt', 'cafe sáng nay', 'Bánh kem sinh nhật', 'thuê nhà quận 7', '', 'Đồ ăn vặt 🍜 #anvat', 'Khai trương TIỆM BÁNH', 'cà-phê muối', 'review phim']
// Đáp án tự viết tay: caption nào chứa từ khoá nào (bỏ dấu, không phân biệt hoa thường, dấu nối coi như khoảng trắng).
const KEYWORDS = {
  'cà phê': ['Quán cà phê ĐẸP ở Đà Lạt', 'cà-phê muối'],
  'tiệm bánh, cafe': ['cafe sáng nay', 'Khai trương TIỆM BÁNH'],
  'DA LAT': ['Quán cà phê ĐẸP ở Đà Lạt'],
  'anvat,phim': ['Đồ ăn vặt 🍜 #anvat', 'review phim']
}
const AI_OK = new Set(['Quán cà phê ĐẸP ở Đà Lạt', 'cafe sáng nay', 'cà-phê muối'])

function makeWorld(r) {
  let serial = 0
  const videos = new Map()
  const makeVideo = (username, ageDays, extra = {}) => {
    serial += 1
    const created = Math.floor(NOW / 1000 - ageDays * DAY)
    const id = ((BigInt(created) << 32n) + BigInt(serial)).toString()
    const video = { id, username, created, photo: r.chance(0.3), caption: r.pick(CAPTIONS), views: r.pick([0, 50, 900, 1500, 20000]),
      gone: r.chance(0.05), priv: r.chance(0.03), isAd: r.chance(0.03), noComment: r.chance(0.06), digged: r.chance(0.1), comments: 0, likes: 0, pinned: false, ...extra }
    videos.set(id, video)
    return video
  }
  const accounts = new Map()
  const names = Array.from({ length: r.int(2, 7) }, (_, i) => `shop${i}`)
  for (const name of names) {
    const ages = Array.from({ length: r.int(0, 14) }, () => r.pick([0.2, 1, 2, 3, 5, 6.5, 8, 15, 40, 200]) + r.next() * 0.4).sort((a, b) => a - b)
    const grid = ages.map(age => makeVideo(name, age))
    // Ghim tối đa 3 video bất kỳ: lên đầu lưới, giữ nguyên các video khác mới nhất trước.
    const pins = grid.filter(() => r.chance(0.2)).slice(0, 3)
    for (const pin of pins) pin.pinned = true
    accounts.set(name, { name, state: r.chance(0.06) ? r.pick(['not_found', 'private']) : 'ok', grid: [...pins, ...grid.filter(v => !v.pinned)] })
  }
  return { videos, accounts, names }
}

const REJECTS = [['Bạn đang bình luận quá nhanh', 'rateLimited'], ['Your account is restricted from commenting', 'restricted'], ['Không được phép', 'rejected']]

async function runCase(T, seed) {
  const r = rng(seed)
  const world = makeWorld(r)
  const problems = []
  const bad = (rule, detail) => problems.push({ seed, rule, detail })
  const faulty = r.chance(0.6)          // ca có sự cố; ca còn lại sạch để kiểm "không bỏ sót"
  const p = value => faulty && r.chance(value)
  const source = r.pick(['accounts', 'accounts', 'keyword_videos', 'keyword_accounts'])
  const settings = { source, maxVideoAgeDays: r.pick([0, 1, 7, 7, 30, 120]), skipPinned: r.chance(0.7), accountsPerKeyword: r.int(1, 4), minViews: source === 'keyword_videos' ? r.pick([0, 0, 1000]) : 0 }
  const captionKeywords = r.chance(0.35) ? r.pick(Object.keys(KEYWORDS)) : ''
  const captionAiPrompt = r.chance(0.3) ? 'quán cà phê' : ''
  const postsPerTarget = r.int(1, 5)
  const sleepSeconds = r.pick([0, 0, 30])
  const enablePostLike = r.chance(0.5)
  const ledger = new Set()              // sổ video của chiến dịch (sống qua các lượt)
  const seen = new Set()                // sổ tài khoản đã xét
  const data = Array.from({ length: r.int(1, 4) }, (_, i) => source === 'accounts' ? `@${r.pick(world.names)}` : `từ khoá ${i}`)

  /** Luật lọc viết lại theo phương án (mục 2.3–2.5): video này có được phép comment không. */
  const allowed = (video, inGrid) => {
    if (video.gone || video.priv || video.isAd || video.noComment) return false
    if (settings.maxVideoAgeDays > 0 && NOW / 1000 - video.created > settings.maxVideoAgeDays * DAY) return false
    if (inGrid && settings.skipPinned && video.pinned) return false
    if (!inGrid && settings.minViews > 0 && video.views < settings.minViews) return false
    if (captionKeywords && !KEYWORDS[captionKeywords].includes(video.caption)) return false
    if (captionAiPrompt && !AI_OK.has(video.caption)) return false
    return true
  }

  /**
   * Video ghim mà mất nhãn thì không có cách nào biết: từ nó trở đi, trong 3 ô đầu, không ô nào cũ hơn một video phía sau quá 10 ngày (video
   * đăng hẹn giờ cũng lệch như vậy). Chấp nhận comment nhầm đúng loại này.
   */
  const hiddenPin = video => {
    if (!settings.skipPinned || !video.pinned) return false
    const grid = world.accounts.get(video.username).grid
    for (let i = grid.indexOf(video); i < Math.min(3, grid.length); i += 1) if (grid.slice(i + 1).some(v => v.created - grid[i].created > 10 * DAY)) return false
    return true
  }
  const blindPin = video => hiddenPin(video) && allowed({ ...video, pinned: false }, true)

  for (const target of data) {
    const searchVideos = [...world.videos.values()].filter(() => r.chance(0.5)).sort(() => r.next() - 0.5).slice(0, 30)
    const searchAccounts = [...world.names].sort(() => r.next() - 0.5)
    const runs = faulty ? r.int(1, 3) : 1
    for (let run = 0; run < runs; run += 1) {
      const controller = new AbortController()
      const remainingWindow = r.pick([1, 3, 9, 40])
      const remainingDaily = r.pick([2, 30, 100])
      const likeQuota = r.pick([0, 1, 5, 50])
      const stopAt = p(0.15) ? r.int(1, 60) : Infinity
      const abortAt = p(0.1) ? r.int(1, 60) : Infinity
      let ticks = 0
      let dead = false
      const tick = () => { ticks += 1; if (ticks >= abortAt) controller.abort() }
      const stopped = () => ticks >= stopAt || controller.signal.aborted
      let open = null                    // video đang mở
      let typed = false
      let challenge = false
      let begun = null
      let lastPosted = false
      let sleptSince = true
      let sent = 0, likes = 0, aiFail = false, faults = 0
      const reports = [], logs = [], blocks = []
      const ledgerBefore = new Set(ledger)
      const openedAccounts = []
      const api = {
        targetRunId: run + 1, leaseToken: 'x', target: { id: 1, campaign_id: 2, name: target, uid: target, phone: null, email: null },
        actions: { tiktok_comment: { decision: 'allow', required: true, remainingDaily, remainingWindow }, tiktok_like: { decision: likeQuota ? 'allow' : 'limit', remainingDaily: likeQuota, remainingWindow: likeQuota } },
        gateSettings: {}, signal: controller.signal,
        async beginMilestone(step) {
          tick()
          if (stopped() && ticks > Math.min(stopAt, abortAt)) bad('ghi dấu gửi sau khi lượt đã bị dừng', step.key)
          if (dead) bad('còn ghi dấu sau khi mất lượt', step.key)
          if (p(0.02)) { dead = true; faults += 1; return { stop: true, reason: 'ownership_lost' } }
          if (step.key.startsWith('like:') && p(0.05)) return { refused: 'action_not_allowed' }
          begun = step.key
          return 'ok'
        },
        async reportMilestone(step, raw) {
          tick()
          reports.push({ key: step.key, action: step.actionCode, ok: raw.ok === true, code: raw.ok ? null : raw.signal?.errorCode ?? raw.signal?.code, phase: raw.phase, url: raw.data?.postUrl })
          if (p(0.02)) { dead = true; faults += 1; return { stop: true, reason: 'ownership_lost' } }
          const ends = raw.ok !== true && !/no_video|like/.test(String(raw.signal?.errorCode)) && step.actionCode === 'tiktok_comment'
          return { ok: true, dryRun: false, next: { action: 'continue' }, pace: null, outcomes: [], target: { done: ends, status: null, note: null, schedule: null }, campaign: { effect: 'none', note: null }, account: { effect: 'none', loginEffect: 'none' } }
        },
        async reportMilestones() { throw new Error('không dùng') }, async claimExtraTargets() { throw new Error('không dùng') },
        async beginExtraMilestone() { throw new Error('không dùng') }, async reportExtra() { throw new Error('không dùng') },
        shouldStop: () => ticks >= stopAt, progress: () => undefined, trace: () => undefined
      }
      const card = (video, badge) => ({ id: video.id, kind: video.photo ? 'photo' : 'video', username: video.username, pinned: badge && video.pinned,
        url: `https://www.tiktok.com/@${video.username}/${video.photo ? 'photo' : 'video'}/${video.id}`, views: r.chance(0.1) ? null : video.views, caption: '' })
      const deps = {
        api, settings, postsPerTarget, captionKeywords, captionAiPrompt, commentMaxChars: 150, sleepSeconds, enablePostLike,
        pushOwners: async list => { if (list.some(o => ![...world.videos.values()].some(v => v.username === o.username && ledger.has(v.id)))) bad('đẩy chủ video chưa comment', list.map(o => o.username)); if (p(0.1)) throw new Error('đẩy lỗi') },
        async runBlock(name, input) {
          tick()
          blocks.push(name)
          if (challenge) bad('còn chạy block sau captcha', name)
          if (dead) bad('còn chạy block sau khi mất lượt', name)
          const B = T.TIKTOK_BLOCKS
          if (name === B.submit) {
            if (!open || !typed) { bad('bấm Đăng khi chưa mở video / chưa gõ', open?.id); return { ok: false, error: 'x' } }
            if (begun !== `comment:${open.id}`) bad('bấm Đăng khi chưa ghi dấu', open.id)
            if (!ledger.has(open.id)) bad('bấm Đăng khi chưa ghi sổ', open.id)
            typed = false
            if (sleepSeconds > 0 && lastPosted && !sleptSince) bad('không nghỉ giữa hai comment', open.id)
            const how = p(0.25) ? r.pick(['reject', 'timeout_sent', 'timeout_lost', 'not_clicked', 'challenge', 'crash_sent']) : 'posted'
            if (how !== 'posted') faults += 1
            const arrive = () => {
              open.comments += 1; sent += 1
              const inGrid = source !== 'keyword_videos'
              if (open.comments > 1) bad('comment trùng một video', open.id)
              if (ledgerBefore.has(open.id)) bad('comment lại video đã có trong sổ', open.id)
              if (!allowed(open, inGrid)) {
                if (!(inGrid && blindPin(open))) bad('comment video không hợp điều kiện', { ...open, settings, captionKeywords, captionAiPrompt })
              }
            }
            if (how === 'posted') {
              arrive(); lastPosted = true; sleptSince = false
              // status 2 = comment bị TikTok ẩn (TT14, V793): dòng thất bại, DB đóng data nên lượt không comment thêm video khác của data này.
              const commentStatus = p(0.1) ? 2 : r.pick([0, 1, 7])
              if (commentStatus === 2) faults += 1
              return { ok: true, output: { posted: true, cid: `c${open.id}`, commentStatus } }
            }
            if (how === 'reject') return { ok: true, output: { rejected: true, statusCode: 5, statusMsg: r.pick(REJECTS)[0] } }
            if (how === 'timeout_sent') { arrive(); return { ok: true, output: { timedOut: true } } }
            if (how === 'timeout_lost') return { ok: true, output: { timedOut: true } }
            if (how === 'not_clicked') return { ok: true, output: { notClicked: true } }
            if (how === 'challenge') { challenge = true; return { ok: true, output: { challenge: true } } }
            arrive(); return { ok: false, error: 'Browser page is not connected' }
          }
          if (name === B.like) {
            if (!open || begun !== `like:${open.id}`) bad('thả tim khi chưa ghi dấu', open?.id)
            if (!enablePostLike) bad('thả tim khi không bật', open?.id)
            if (p(0.15)) { const how = r.pick(['timeout', 'not', 'challenge', 'crash']); if (how === 'challenge') { challenge = true; return { ok: true, output: { challenge: true } } } return how === 'crash' ? { ok: false, error: 'x' } : { ok: true, output: how === 'not' ? { notClicked: true } : { timedOut: true } } }
            if (!open.comments) bad('thả tim video chưa comment', open.id)
            if (open.digged) return { ok: true, output: { liked: true, already: true } }
            open.likes += 1; likes += 1; open.digged = true
            return { ok: true, output: { liked: true } }
          }
          // Block đọc trang: sự cố chung
          if (p(0.02)) { challenge = true; faults += 1; return { ok: true, output: { state: 'challenge' } } }
          if (p(0.01)) { faults += 1; return { ok: true, output: { self: '' } } }
          if (p(0.02)) { faults += 1; return { ok: false, error: r.pick(['ERR_CONNECTION_RESET', 'lỗi lạ']) } }
          if (p(0.03)) { faults += 1; return { ok: true, output: r.pick([{ self: 'me', timedOut: true }, { self: 'me', state: 'error_page' }]) } }
          if (name === B.profile) {
            const username = String(input.username).replace(/^@/, '')
            const account = world.accounts.get(username)
            openedAccounts.push(username)
            if (source === 'keyword_accounts' && seen.has(username)) bad('mở lại tài khoản đã xét', username)
            if (!account || account.state === 'not_found') return { ok: true, output: { state: 'not_found', self: 'me' } }
            if (account.state === 'private') return { ok: true, output: { state: 'private', self: 'me' } }
            const badge = !r.chance(0.35)   // nhãn "Đã ghim" có lúc chưa kịp hiện
            return { ok: true, output: { state: 'ok', self: 'me', owner: { uniqueId: username }, videos: account.grid.map(v => card(v, badge)) } }
          }
          if (name === B.search) return { ok: true, output: { state: 'ok', self: 'me', videos: searchVideos.map(v => card(v, false)) } }
          if (name === B.searchAccounts) return { ok: true, output: { state: 'ok', self: 'me', accounts: searchAccounts.map(username => ({ username, url: `https://www.tiktok.com/@${username}` })) } }
          if (name === B.video) {
            typed = false
            open = world.videos.get(input.videoId) ?? null
            // Trang thật: bài ảnh mở bằng /photo/ không có dữ liệu nhúng.
            if (/\/photo\//.test(input.url)) return { ok: true, output: { self: 'me', timedOut: true } }
            if (!open || open.gone) return { ok: true, output: { state: 'not_found', self: 'me' } }
            return { ok: true, output: { state: open.priv ? 'private' : 'ok', self: 'me', video: { id: open.id, desc: open.caption, createTime: open.created, isAd: open.isAd, digged: open.digged, views: open.views,
              author: { uniqueId: open.username, nickname: open.username.toUpperCase(), signature: 'LH 0909123456' } } } }
          }
          if (name === B.type) {
            if (!open) bad('gõ khi chưa mở video')
            if (open.noComment) return { ok: true, output: { state: 'disabled' } }
            if (p(0.03)) { faults += 1; return { ok: true, output: { ready: false, reason: 'không thấy ô' } } }
            typed = true
            return { ok: true, output: { ready: true } }
          }
          throw new Error(`block lạ ${name}`)
        },
        async loadCommented(ids) { tick(); if (p(0.02)) { faults += 1; throw new Error('fetch failed') } return new Set(ids.filter(id => ledger.has(id))) },
        async markCommented(id) { tick(); if (p(0.02)) { faults += 1; throw Object.assign(new Error('mất lượt'), { reason: 'ownership_lost' }) } ledger.add(id) },
        async loadSeenAccounts(names) { return new Set(names.filter(n => seen.has(n))) },
        async markSeenAccount(name) { seen.add(name) },
        async checkCaption(caption) { if (p(0.02)) { aiFail = true; faults += 1; return { ok: false, error: 'AI lỗi' } } return { ok: true, matched: AI_OK.has(caption), reason: '', raw: '' } },
        async prepareComment() { return 'Hay quá' },
        async logSearch(entries, summary) { logs.push({ entries, summary }) },
        async sleep() { tick(); sleptSince = true; return !stopped() },
        now: () => NOW
      }
      const before = sent
      let end
      try { end = await T.runTiktokSeedingTarget(deps) } catch (error) { bad('bộ chạy ném lỗi ra ngoài', error.stack.split('\n').slice(0, 3).join(' | ')); continue }
      const count = sent - before
      if (process.env.FUZZ_DEBUG === String(seed)) console.log(JSON.stringify({ target, end, reports, log: logs[0]?.entries.map(e => [e.videoId, e.reason]), blocks }, null, 1))

      // Kết thúc lượt
      if (!end || (end.done !== true && end.stop !== true)) bad('kết quả trả về không hợp lệ', end)
      const want = Math.max(1, Math.min(postsPerTarget * (source === 'keyword_accounts' ? settings.accountsPerKeyword : 1), remainingDaily, remainingWindow))
      if (count > want) bad('comment vượt số lượng', { count, want })
      if (likes > likeQuota) bad('thả tim vượt lượt', { likes, likeQuota })
      const cleanEnd = end.done === true && !stopped() && !dead
      if (cleanEnd && reports.length === 0) bad('data kết thúc mà không có kết quả nào', { target, source })
      if (cleanEnd && logs.length !== 1) bad('log tìm video không ghi đúng một lần', logs.length)
      const okComments = reports.filter(x => x.ok && x.action === 'tiktok_comment')
      for (const item of okComments) {
        const id = item.key.split(':')[1]
        if (!world.videos.get(id)?.comments) bad('báo thành công mà máy chủ không nhận comment', id)
        if (!item.url || !item.url.endsWith(`/${id}`)) bad('kết quả thiếu link video', item)
      }
      if (new Set(reports.map(x => x.key)).size !== reports.length) bad('báo trùng một mốc', reports.map(x => x.key))
      // Lỗi sau khi comment đã tới máy chủ thì không được báo "chưa gửi"
      for (const item of reports.filter(x => !x.ok && x.key.startsWith('comment:'))) {
        const video = world.videos.get(item.key.split(':')[1])
        // TT14 (comment bị ẩn) là lỗi sau khi gửi: báo after_send là đúng.
        if (video?.comments && item.phase !== 'in_flight' && !(item.code === 'err_tiktok_comment_hidden' && item.phase === 'after_send')) bad('comment đã tới mà báo là chưa gửi', item)
        if (item.code === 'err_tiktok_comment_hidden' && !video?.comments) bad('báo comment bị ẩn khi comment chưa tới', item)
      }

      // Ca sạch: không bỏ sót. Số comment phải bằng số video hợp lệ (tới `want`), tính lại độc lập.
      if (!faulty) {
        if (source === 'accounts') {
          const account = world.accounts.get(target.slice(1))
          if (account?.state === 'ok') {
            const grid = account.grid.filter(v => !ledgerBefore.has(v.id))
            // App mở tối đa max(4 × số cần, số cần + 6) video còn trong hạn tuổi: video hợp lệ nằm sau trần này không tính là bỏ sót.
            const maxOpen = Math.min(Math.max(want * 4, want + 6), 40)
            const inAge = grid.filter(v => !(settings.maxVideoAgeDays > 0 && NOW / 1000 - v.created > settings.maxVideoAgeDays * DAY) && !(settings.skipPinned && v.pinned && !blindPin(v)))
            // Video ghim mất nhãn rồi bị loại sau khi đã mở thì chiếm chỗ trong trần; đọc được nhãn thì không: cận dưới và cận trên khác nhau.
            const hidden = grid.filter(v => hiddenPin(v) && !blindPin(v)).length
            const good = inAge.slice(0, maxOpen - hidden).filter(v => allowed(v, true)).length
            const most = inAge.slice(0, maxOpen).filter(v => allowed(v, true)).length
            // Video ghim mất nhãn mà không suy ra được có thể được comment thay / thêm: nới hai đầu đúng bấy nhiêu.
            const blind = inAge.filter(blindPin).length
            const expected = Math.min(want, good) - Math.min(blind, Math.max(0, good - want + blind))
            if (count < expected || count > Math.min(want, most + blind)) bad('bỏ sót video hợp lệ', { target, count, expected, good, want, settings, captionKeywords, captionAiPrompt, grid: account.grid.map(v => [Math.round((NOW / 1000 - v.created) / DAY), v.pinned, allowed(v, true)]) })
          } else if (count !== 0) bad('comment ở tài khoản không mở được', target)
        } else if (source === 'keyword_videos') {
          const good = searchVideos.filter(v => !ledgerBefore.has(v.id) && allowed(v, false)).length
          const maxOpen = Math.min(Math.max(want * 4, want + 6), 40)
          const shallow = searchVideos.filter(v => !ledgerBefore.has(v.id) && !(settings.maxVideoAgeDays > 0 && NOW / 1000 - v.created > settings.maxVideoAgeDays * DAY)).length
          if (shallow <= maxOpen && count !== Math.min(want, good)) bad('bỏ sót video tìm kiếm', { count, good, want })
        } else {
          if (openedAccounts.length > settings.accountsPerKeyword) bad('mở quá số tài khoản', openedAccounts)
          for (const name of openedAccounts) if (!seen.has(name)) bad('tài khoản đã xét mà không ghi sổ', name)
          const perAccount = new Map()
          for (const item of okComments) { const u = world.videos.get(item.key.split(':')[1]).username; perAccount.set(u, (perAccount.get(u) ?? 0) + 1) }
          for (const [u, n] of perAccount) if (n > postsPerTarget) bad('quá số video mỗi tài khoản', { u, n, postsPerTarget })
        }
      }
      stats.runs += 1; stats.comments += count; stats.likes += likes; if (faults) stats.faulty += 1; if (aiFail) stats.ai += 1
      if (end.done === true && !challenge && !dead && !stopped() && r.chance(0.5)) break
    }
  }
  return problems
}

let stats
async function campaign(T, cases, seed) {
  stats = { runs: 0, comments: 0, likes: 0, faulty: 0, ai: 0 }
  const byRule = new Map()
  for (let i = 0; i < cases; i += 1) {
    for (const problem of await runCase(T, seed * 1_000_003 + i)) {
      const row = byRule.get(problem.rule) ?? { count: 0, first: problem }
      row.count += 1
      byRule.set(problem.rule, row)
    }
  }
  return byRule
}

const MUTANTS = {
  'không suy video ghim theo thứ tự': s => s.replace('profileGrid ? withPinnedByOrder(candidates) : candidates', 'candidates'),
  'mở bài ảnh bằng link /photo/': s => s.replace(".replace(/\\/photo\\/(\\d+)/, '/video/$1')", ''),
  'không đọc sổ video đã comment': s => s.replace('if (commentedBefore.has(candidate.id))', 'if (false)'),
  'ghi sổ sau khi bấm Đăng': s => s.replace('await deps.markCommented(candidate.id, candidate.url)', 'await Promise.resolve()'),
  'bỏ lọc tuổi video': s => s.replaceAll('settings.maxVideoAgeDays > 0 ? settings.maxVideoAgeDays * 86_400 : null', 'null'),
  'không kiểm dừng trước khi ghi dấu': s => s.replace('// Ghi dấu "sắp gửi" + ghi sổ video rồi mới bấm Đăng\n      if (interrupted()) return true', ''),
  'không nghỉ giữa hai comment': s => s.replace('if (wait > 0 && !(await deps.sleep(wait))) return true', ''),
  'comment hết giờ báo là chưa gửi': s => s.replace("'Không thấy TikTok trả lời sau khi bấm Đăng', 'in_flight'", "'Không thấy TikTok trả lời sau khi bấm Đăng', 'before_send'"),
  'vượt lượt còn lại': s => s.replace('Math.min(perTarget * accountsWanted, remaining)', 'perTarget * accountsWanted')
}

;(async () => {
  if (process.argv.includes('--mutants')) {
    let missed = 0
    for (const [name, mutate] of Object.entries(MUTANTS)) {
      const found = await campaign(load(mutate), Math.min(CASES, 1500), SEED)
      const caught = found.size > 0
      if (!caught) missed += 1
      console.log(`${caught ? 'BẮT ĐƯỢC ' : 'BỎ LỌT   '} ${name}${caught ? ` → ${[...found.entries()].map(([k, v]) => `${k} ×${v.count}`).slice(0, 2).join('; ')}` : ''}`)
    }
    process.exit(missed ? 1 : 0)
  }
  const t0 = Date.now()
  const found = await campaign(load(), CASES, SEED)
  console.log(`hạt giống ${SEED}: ${CASES} chiến dịch, ${stats.runs} lượt (${stats.faulty} lượt có sự cố), ${stats.comments} comment, ${stats.likes} tim, ${((Date.now() - t0) / 1000).toFixed(1)} giây`)
  for (const [rule, row] of found) console.log(`VI PHẠM ${rule} ×${row.count}\n  ${JSON.stringify(row.first, (k, v) => typeof v === 'bigint' ? String(v) : v).slice(0, 900)}`)
  console.log(found.size ? `${found.size} luật bị vi phạm` : 'sạch')
  process.exit(found.size ? 1 : 0)
})()
