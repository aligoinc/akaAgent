// Bước cuối của bộ kiểm thử lặp form Facebook trên Web (akaAgentWebApp scripts/facebook-form-fuzz): hàng auto_campaigns do service
// API thật + hàm DB V696 ghi, kèm điều khách đã chọn trên form; bộ chạy Desktop thật (CampaignScheduler.buildVariablesV2, hạn mức
// campaignQuotaCodes / resolveCampaignActionQuotaLimit, nghỉ getEffectiveSleepBetweenActions) phải chạy đúng điều đó.
//   node scripts/web-facebook-form/fuzz-runner-check.cjs <rows.jsonl> [<problems-out.json>]
const fs = require('node:fs')
const path = require('node:path')
const { loadScheduler, createLoader, root } = require('../find-data-push/load-scheduler.cjs')

const [file, outFile] = process.argv.slice(2)
// Trần của ca (dòng mang maxComments / dailyLimitCap): bộ chạy production đọc cùng trần đó.
let runtime = { maxComments: 20 }
const overrides = {
  '../data/repositories/facebookEngineRepository': {
    cachedFacebookRuntimeSettings: () => runtime,
    loadFacebookRuntimeSettings: async () => runtime,
    loadFacebookEngineCatalog: async () => null
  }
}
const descriptorsFile = path.join(root, 'src/main/domain/campaigns/campaignActionDescriptors.ts')
overrides[descriptorsFile] = createLoader({})(descriptorsFile)
const { CampaignScheduler, load } = loadScheduler(overrides)
const mappers = load(path.join(root, 'src/main/data/mappers.ts'))
const diagnostics = load(path.join(root, 'src/main/data/repositories/campaignDiagnosticsRepository.ts'))
const spin = load(path.join(root, 'src/shared/contentSpin.ts'))

function makeScheduler() {
  const s = Object.create(CampaignScheduler.prototype)
  s.campaignContentPreparationRuns = new Set()
  s.campaignContentMediaPaths = new Map()
  s.facebookRandomTurns = new Map()
  const label = item => typeof item === 'string' ? item : (item?.cloudUrl || item?.localPath || item?.name || '')
  // Chỉ thay bước tải tệp: chọn mục (nội dung nâng cao / Nhóm mẫu theo vị trí data) và cách gửi media dùng code bộ chạy thật.
  s.resolveMediaSelection = async (items, option, count) => {
    const list = (Array.isArray(items) ? items : []).map(label).filter(Boolean)
    return option === 'none' ? [] : option === 'random' ? list.slice(0, Math.max(1, Number(count) || 1)) : list
  }
  s.resolveMediaSelection = async (list, mode, count) => {
    const all = (Array.isArray(list) ? list : []).map(label)
    if (mode !== 'random') return all.slice(0, count ?? 1)
    return Array.from({ length: Math.min(count ?? 1, all.length) }, () => all[Math.floor(Math.random() * all.length)])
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
  try { return { campaign, vars: await makeScheduler().buildVariablesV2(campaign, detail, campaign.accountId, '', 0, undefined, [], new Set()) } }
  finally { Math.random = original }
}
const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
// Một mẫu nội dung có thể có ngoặc xoay vòng {a|b}: bộ chạy được chọn một nhánh.
// Dấu \| (thoát) bộ chạy trả về thành | khi gửi.
function matchesVariant(text, variant) {
  if (text.trim() === variant.trim() || text.trim() === String(spin.unescapeContentSpin(variant)).trim()) return true
  const PIPE = '\u0000'
  // Bộ chạy có thể bỏ khoảng trắng quanh lựa chọn (`{a | b}`): cho phép khoảng trắng tuỳ ý quanh lựa chọn đã cắt (như fuzz-b-runner-check).
  const pattern = variant.trim().replace(/\\\|/g, PIPE).split(/(\{[^{}]*\})/)
    .map(part => /^\{[^{}]*\}$/.test(part) ? `\\s*(?:${part.slice(1, -1).split('|').map(o => esc(o.trim())).join('|')})\\s*` : esc(part)).join('').split(PIPE).join('\\|')
  try { return new RegExp(`^${pattern}$`, 's').test(text.trim()) } catch { return false }
}
function inVariants(text, raw) {
  const list = spin.splitContentVariants(raw).map(v => String(v)).filter(v => v.trim())
  return list.length === 0 || list.some(v => matchesVariant(String(text ?? ''), v))
}

;(async () => {
  const lines = fs.readFileSync(file, 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l))
  const problems = []
  const report = (id, kind, detail) => problems.push({ id, kind, detail })
  let ok = 0
  const preexisting = []
  for (const [index, { caseId, row, original, expect, maxComments, dailyLimitCap }] of lines.entries()) {
    const before = problems.length
    runtime = { maxComments: maxComments ?? 20 }
    try {
      for (const seed of [3, 11]) {
        const { campaign, vars } = await variablesFor(row, seed + index)
        if (vars.enableComment !== expect.commentOn) report(caseId, 'runner-enable-comment', { runner: vars.enableComment, chose: expect.commentOn })
        if (expect.postText !== null && !inVariants(vars.campaignContent, expect.postText))
          report(caseId, 'runner-post-content', { runner: String(vars.campaignContent).slice(0, 120), chose: expect.postText.slice(0, 120) })
        if (expect.commentOn) {
          const its = Array.isArray(vars.commentIterations) ? vars.commentIterations : []
          if (expect.commentText && expect.commentText.trim() && !its.length) report(caseId, 'runner-no-comment', null)
          for (const it of its) if (expect.commentText && expect.commentText.trim() && !inVariants(it.text, expect.commentText)) {
            report(caseId, 'runner-comment-text', { runner: String(it.text).slice(0, 120), chose: expect.commentText.slice(0, 120) }); break
          }
          if (expect.commentCount !== null && vars.commentCount !== expect.commentCount) report(caseId, 'runner-comment-count', { runner: vars.commentCount, chose: expect.commentCount })
        }
        if (expect.postsPerTarget !== null && vars.postsPerTarget !== expect.postsPerTarget) report(caseId, 'runner-posts-per-target', { runner: vars.postsPerTarget, chose: expect.postsPerTarget })
        if (Boolean(vars.enablePostLike) !== Boolean(expect.like)) report(caseId, 'runner-like', { runner: vars.enablePostLike, chose: expect.like })
        if (expect.runAsPage !== null && String(campaign.extraSettings?.runAsPageUid ?? '') !== expect.runAsPage) report(caseId, 'runner-page', campaign.extraSettings?.runAsPageUid)
        const limits = campaign.extraSettings?.actionLimits
        const codes = [...diagnostics.campaignQuotaCodes(campaign, null, false)]
        for (const [code, want] of Object.entries(expect.limits)) {
          if (!codes.includes(code)) { report(caseId, 'runner-limit-code-missing', { code, codes }); continue }
          const r = diagnostics.resolveCampaignActionQuotaLimit(code, limits, undefined, dailyLimitCap ?? null)
          const got = [r.dailyLimit, r.rateLimitCount, r.rateLimitMinutes]
          if (JSON.stringify(got) !== JSON.stringify(want)) report(caseId, 'runner-limit', { code, runner: got, chose: want })
        }
        const sleep = makeScheduler().getEffectiveSleepBetweenActions({ id: campaign.accountId }, limits)
        if (sleep !== expect.sleep) report(caseId, 'runner-sleep', { runner: sleep, chose: expect.sleep })
      }
    } catch (error) {
      // Chiến dịch Desktop gốc (sửa / nhân bản) cũng hỏng ở bộ chạy với đúng câu này: lỗi có sẵn, không do Web.
      const message = String(error && error.message || error)
      let sameOnOriginal = false
      if (original) {
        try { await variablesFor(original, 3 + index) } catch (inner) { sameOnOriginal = String(inner && inner.message || inner) === message }
      }
      if (sameOnOriginal) preexisting.push({ id: caseId, message })
      else report(caseId, 'runner-error', String(error && error.stack || error).slice(0, 400))
    }
    if (problems.length === before) ok++
  }
  const byKind = {}
  for (const p of problems) byKind[p.kind] = (byKind[p.kind] ?? 0) + 1
  if (outFile) fs.writeFileSync(outFile, JSON.stringify(problems, null, 1))
  console.log(JSON.stringify({ rows: lines.length, ok, problems: byKind, ...(preexisting.length ? { preexisting } : {}) }))
  process.exit(problems.length ? 1 : 0)
})()
