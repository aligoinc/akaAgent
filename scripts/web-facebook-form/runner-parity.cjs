// So biến bộ chạy Desktop thật (CampaignScheduler.buildVariablesV2 của src/main/services/campaignScheduler.ts) dựng cho
// bản ghi chiến dịch gốc và bản ghi sau khi qua form Web (WebApp scripts/facebook-form/roundtrip-dump.mts), hoặc chỉ dựng
// cho bản ghi Web tạo mới (--fresh, dòng là hàng auto_campaigns do V696 ghi). Không gọi DB / Facebook: tải media, đọc data đã
// tìm, cài đặt Facebook thay bằng bản giả cố định; Math.random cố định theo hạt giống để hai bên rút cùng biến thể.
//   node scripts/web-facebook-form/runner-parity.cjs <pairs.jsonl> [--verbose]
//   node scripts/web-facebook-form/runner-parity.cjs --fresh <rows.jsonl>
const fs = require('node:fs')
const path = require('node:path')
const { loadScheduler, createLoader, root } = require('../find-data-push/load-scheduler.cjs')

const args = process.argv.slice(2)
const fresh = args.includes('--fresh')
const verbose = args.includes('--verbose')
const file = args.find(a => !a.startsWith('--'))
if (!file) { console.error('Thiếu tệp.'); process.exit(2) }

// Cài đặt Facebook của bộ chạy (trần "Số comment tối đa" facebook.max_comments = 20 như production đọc 30/11/2026).
// Cặp từ bộ kiểm thử lặp mang trần của ca (maxComments, dailyLimitCap): bộ chạy production đọc cùng trần đó.
let runtime = { maxComments: 20 }
const overrides = {
  '../data/repositories/facebookEngineRepository': {
    cachedFacebookRuntimeSettings: () => runtime,
    loadFacebookRuntimeSettings: async () => runtime,
    loadFacebookEngineCatalog: async () => null
  }
}
// Danh mục thao tác cần kiểm hạn mức (src/main/domain/… nằm ngoài phần loader nạp mã thật): nạp mã thật.
const descriptorsFile = path.join(root, 'src/main/domain/campaigns/campaignActionDescriptors.ts')
overrides[descriptorsFile] = createLoader({})(descriptorsFile)
const { CampaignScheduler, load } = loadScheduler(overrides)
const mappers = load(path.join(root, 'src/main/data/mappers.ts'))
// Hạn mức bộ chạy dùng: mã thao tác cần kiểm (campaignQuotaCodes) và giới hạn từng mã (resolveCampaignActionQuotaLimit, cũng là hàm
// Desktop dùng cho tab Hành động / Chẩn đoán), cộng thời gian nghỉ giữa 2 data (getEffectiveSleepBetweenActions).
const diagnostics = load(path.join(root, 'src/main/data/repositories/campaignDiagnosticsRepository.ts'))
function limitView(row, cap = null) {
  const campaign = mappers.mapCampaignFromDB(row)
  const limits = campaign.extraSettings?.actionLimits
  const codes = [...diagnostics.campaignQuotaCodes(campaign, null, false)].sort()
  const view = { codes, sleep: makeScheduler().getEffectiveSleepBetweenActions({ id: campaign.accountId }, limits) }
  for (const code of codes) {
    const r = diagnostics.resolveCampaignActionQuotaLimit(code, limits, undefined, cap)
    view[code] = [r.dailyLimit, r.rateLimitCount, r.rateLimitMinutes]
  }
  return view
}

function makeScheduler() {
  const s = Object.create(CampaignScheduler.prototype)
  s.campaignContentPreparationRuns = new Set()
  s.campaignContentMediaPaths = new Map()
  s.facebookRandomTurns = new Map()
  const label = item => typeof item === 'string' ? item : (item?.cloudUrl || item?.localPath || item?.name || '')
  s.resolveCampaignMediaForIndex = async (campaign, index) => (Array.isArray(campaign.images) ? campaign.images : []).map(label)
  // Ảnh ngẫu nhiên rút bằng Math.random (đã cố định hạt giống) trên cả danh sách, để danh sách khác nhau thì kết quả khác nhau.
  s.resolveMediaSelection = async (list, mode, count) => {
    const all = (Array.isArray(list) ? list : []).map(label)
    if (mode !== 'random') return all.slice(0, count ?? 1)
    return Array.from({ length: Math.min(count ?? 1, all.length) }, () => all[Math.floor(Math.random() * all.length)]).concat([`của ${all.length}: ${all.join(',')}`])
  }
  s.resolveAdvancedCommentMedia = async item => [label(item)]
  s.getPreviouslyFoundValuesForInputData = async () => ({ facebookGroups: new Set(), phones: new Set(), uids: new Set(), emails: new Set() })
  return s
}


function seeded(seed) {
  let x = seed >>> 0 || 1
  return () => { x ^= x << 13; x >>>= 0; x ^= x >> 17; x ^= x << 5; x >>>= 0; return x / 4294967296 }
}

async function variablesFor(row, seed) {
  const campaign = mappers.mapCampaignFromDB(row)
  const detail = { id: 1, campaignId: campaign.id, uid: 'https://www.facebook.com/groups/1', name: 'G1', status: 'chờ xử lý', isDelete: false }
  const original = Math.random
  Math.random = seeded(seed)
  try {
    return await makeScheduler().buildVariablesV2(campaign, detail, campaign.accountId, '', 0, undefined, [], new Set())
  } finally { Math.random = original }
}

const norm = v => JSON.stringify(v, (k, val) => val instanceof Set ? [...val] : val)

;(async () => {
  const lines = fs.readFileSync(file, 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l))
  if (fresh) {
    let ok = 0
    for (const row of lines) {
      try {
        const vars = await variablesFor(row, 7)
        const problems = []
        const variants = String(row.content || '').split('|').map(v => v.trim()).filter(Boolean)
        if (row.action_id === 'facebook_group_post' || row.action_id === 'facebook_timeline_post') {
          if (!variants.includes(String(vars.campaignContent ?? '').trim())) problems.push(`nội dung bài "${vars.campaignContent}" không thuộc mẫu`)
          if ((row.images || []).length && !(Array.isArray(vars.images) && vars.images.length)) problems.push('mất ảnh bài')
        }
        const commentOn = row.action_id !== 'facebook_join_group' && row.action_id !== 'facebook_timeline_post' && row.extra_settings?.enableComment
        if (commentOn && !(Array.isArray(vars.commentIterations) && vars.commentIterations.length && vars.commentIterations.every(it => String(it.text).trim())))
          problems.push('lượt comment không có chữ')
        if (vars.enableComment !== Boolean(commentOn)) problems.push(`enableComment ${vars.enableComment}`)
        if (problems.length) console.log(`LỖI ${row.action_id}: ${problems.join(', ')}`); else ok++
        if (verbose) console.log(row.action_id, norm(vars).slice(0, 600))
      } catch (error) { console.log(`LỖI ${row.action_id}: ${error && error.stack || error}`) }
    }
    console.log(`Bản ghi Web mới dựng biến được: ${ok}/${lines.length}`)
    process.exit(ok === lines.length ? 0 : 1)
  }
  const counts = new Map()
  const knownDesktop = []
  let same = 0, failed = 0
  for (const pair of lines) {
    let a, b
    runtime = { maxComments: pair.maxComments ?? 20 }
    try { a = await variablesFor(pair.before, pair.id); b = await variablesFor(pair.after, pair.id) }
    catch (error) { failed++; console.log(`LỖI ${pair.id} ${pair.actionId}: ${error && error.message || error}`); continue }
    const la = limitView(pair.before, pair.dailyLimitCap ?? null), lb = limitView(pair.after, pair.dailyLimitCap ?? null)
    for (const [k, v] of Object.entries(la)) a[`limit.${k}`] = v
    for (const [k, v] of Object.entries(lb)) b[`limit.${k}`] = v
    let keys = [...new Set([...Object.keys(a), ...Object.keys(b)])].filter(k => norm(a[k]) !== norm(b[k]))
    // Bản gốc không có actionLimits: bộ chạy nghỉ 0 giây; form Desktop (initialSleepBetweenActions) cũng như form Web hiện nghỉ mặc định
    // và lưu là ghi số đó. Giống Desktop, không tính là Web làm lệch; vẫn in ra.
    const baseLimits = pair.before?.extra_settings?.actionLimits
    if (keys.includes('limit.sleep') && (!baseLimits || typeof baseLimits !== 'object')) {
      knownDesktop.push(`${pair.id} ${pair.actionId} limit.sleep: ${norm(a['limit.sleep'])} → ${norm(b['limit.sleep'])} (bản gốc không có actionLimits)`)
      keys = keys.filter(k => k !== 'limit.sleep')
    }
    if (!keys.length) { same++; continue }
    for (const k of keys) counts.set(`${pair.actionId}.${k}`, (counts.get(`${pair.actionId}.${k}`) ?? 0) + 1)
    if (verbose) console.log(pair.id, pair.actionId, keys.map(k => `${k}: ${norm(a[k])?.slice(0, 160)} → ${norm(b[k])?.slice(0, 160)}`).join(' | '))
  }
  console.log(`Biến bộ chạy giống hệt: ${same}/${lines.length}${failed ? `, lỗi ${failed}` : ''}`)
  for (const line of knownDesktop) console.log(`  giống Desktop (không tính): ${line}`)
  for (const [k, c] of [...counts].sort((x, y) => y[1] - x[1])) console.log(`  khác ${k}: ${c}`)
  process.exit(same === lines.length ? 0 : 1)
})()
