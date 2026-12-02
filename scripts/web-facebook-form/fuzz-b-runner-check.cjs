// Kiểm các mục đợt B của form Facebook Web trên bộ chạy Desktop thật: hàng auto_campaigns do hàm DB V696 + V707 ghi từ bản ghi
// hàm dựng Web (akaAgentWebApp scripts/facebook-form-fuzz/gen-b.mts), kèm điều khách đã chọn trên form. Bộ chạy
// (CampaignScheduler.buildVariablesV2, cách xoay link nguồn của executeCampaignV2, handleCampaignRepeatAfterCompletion,
// handleRerunAfterCompletion) phải chạy đúng điều đó.
//   node scripts/web-facebook-form/fuzz-b-runner-check.cjs <rows.jsonl> <expect.jsonl> [<problems-out.json>]
const fs = require('node:fs')
const path = require('node:path')
const { loadScheduler, createLoader, root } = require('../find-data-push/load-scheduler.cjs')

const [rowsFile, expectFile, outFile] = process.argv.slice(2)
const runtime = { maxComments: 20 }
// Nội dung định dạng cần htmlparser2 thật (bản giả của bộ nạp trả rỗng). Máy chưa cài đủ node_modules: HTMLPARSER2=<thư mục gói>.
function realHtmlparser2() {
  try { return require('htmlparser2') } catch {}
  if (process.env.HTMLPARSER2) return require(process.env.HTMLPARSER2)
  throw new Error('Thiếu htmlparser2: npm ci trong akaAgent hoặc đặt HTMLPARSER2=<đường dẫn tới gói htmlparser2>')
}
const overrides = {
  htmlparser2: realHtmlparser2(),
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
const spin = load(path.join(root, 'src/shared/contentSpin.ts'))
const repeat = load(path.join(root, 'src/shared/campaignRepeat.ts'))
const groupShare = load(path.join(root, 'src/shared/facebookGroupPostShare.ts'))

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
  s.resolveAdvancedCommentMedia = async item => (Array.isArray(item?.media) && item.mediaOption !== 'none' ? item.media.slice(0, 1).map(label) : [])
  s.getPreviouslyFoundValuesForInputData = async () => ({ facebookGroups: new Set(), phones: new Set(), uids: new Set(), emails: new Set() })
  return s
}
function seeded(seed) {
  let x = seed >>> 0 || 1
  return () => { x ^= x << 13; x >>>= 0; x ^= x >> 17; x ^= x << 5; x >>>= 0; return x / 4294967296 }
}
async function variablesFor(campaign, seed, detailIndex, sourceLink) {
  const detail = { id: 1, campaignId: campaign.id, uid: 'https://www.facebook.com/groups/1', name: 'G1', status: 'chờ xử lý', isDelete: false }
  const original = Math.random
  Math.random = seeded(seed)
  try { return await makeScheduler().buildVariablesV2(campaign, detail, campaign.accountId, sourceLink, detailIndex, undefined, [], new Set()) }
  finally { Math.random = original }
}
const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
// Biến `#{TÊN}` giữ nguyên (bộ chạy chưa thay ở bước này), kể cả khi nằm trong ngoặc xoay vòng.
function matchesVariant(text, variant) {
  if (text.trim() === variant.trim() || text.trim() === String(spin.unescapeContentSpin(variant)).trim()) return true
  const PIPE = '\u0000'
  const vars = []
  const hidden = variant.trim().replace(/#\{[A-Za-z0-9_]+\}/g, token => `\u0001${vars.push(token) - 1}\u0002`)
  const restore = s => s.replace(/\u0001(\d+)\u0002/g, (_, i) => vars[Number(i)])
  const pattern = hidden.replace(/\\\|/g, PIPE).split(/(\{[^{}]*\})/)
    .map(part => /^\{[^{}]*\}$/.test(part) ? `\\s*(?:${part.slice(1, -1).split('|').map(o => esc(restore(o.trim()))).join('|')})\\s*` : esc(restore(part))).join('').split(PIPE).join('\\|')
  try { return new RegExp(`^${pattern}$`, 's').test(text.trim()) } catch { return false }
}
// Mục nâng cao: bộ chạy dùng nguyên văn cả mục (dấu `|` giữ nguyên, CLAUDE.md "mục nâng cao giữ dấu `|` nguyên văn là đúng thiết kế").
const inItem = (text, raw) => String(text ?? '').trim() === String(raw ?? '').trim()
  || String(text ?? '').trim() === String(spin.unescapeContentSpin(String(raw ?? ''))).trim()
  // Cả mục có ngoặc xoay vòng `{a|b}`: bộ chạy chọn một lựa chọn, dấu `|` ngoài ngoặc giữ nguyên.
  || matchesVariant(String(text ?? ''), String(raw ?? '')) || inVariants(text, raw)
function inVariants(text, raw) {
  const list = spin.splitContentVariants(raw).map(v => String(v)).filter(v => v.trim())
  return list.length === 0 || list.some(v => matchesVariant(String(text ?? ''), v))
}
// Chữ của nội dung định dạng: bỏ thẻ, thực thể, gộp khoảng trắng.
const plain = html => String(html ?? '').replace(/<br\s*\/?>/gi, ' ').replace(/<[^>]*>/g, ' ').replace(/&nbsp;/gi, ' ')
  .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/\s+/g, ' ').trim()
const vnDate = value => value ? new Date(new Date(value).getTime() + 7 * 3_600_000).toISOString().slice(0, 10) : null

;(async () => {
  const rows = fs.readFileSync(rowsFile, 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l))
  const expects = fs.readFileSync(expectFile, 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l))
  const problems = []
  const report = (id, kind, detail) => problems.push({ id, kind, detail })
  if (rows.length !== expects.length) report('*', 'row-count', { rows: rows.length, expects: expects.length })
  let ok = 0
  const covered = {}
  const cover = key => { covered[key] = (covered[key] ?? 0) + 1 }
  for (const [index, row] of rows.entries()) {
    const e = expects[index]
    if (!e) break
    const before = problems.length
    const id = e.caseId
    if (row.name !== e.name || row.action_id !== e.action || Number(row.account_id) !== e.accountId) { report(id, 'pairing', { row: [row.name, row.action_id, row.account_id], e: [e.name, e.action, e.accountId] }); continue }
    try {
      const campaign = mappers.mapCampaignFromDB(row)
      const extra = campaign.extraSettings || {}
      const isGroupPost = e.action === 'facebook_group_post'
      const isTimeline = e.action === 'facebook_timeline_post'
      // Nguồn data.
      if ((row.data_target_source_mode === 'data_group') !== e.dataGroup) report(id, 'data-source', row.data_target_source_mode)
      if (e.dataGroup && row.refresh_data !== false) report(id, 'data-group-refresh', row.refresh_data)
      if (e.dataGroup) cover('data_group')
      // Xoay link nguồn (executeCampaignV2 / unit engine): điều kiện và danh sách như bộ chạy.
      const rotate = (isTimeline && (extra.copyContentFromSource === true || extra.sharePost === true))
        || (isGroupPost && (extra.copyContentFromSource === true || groupShare.isNativeGroupPostShare(campaign.actionId, extra)))
      const links = rotate ? String(extra.sourceLinks || '').split(/[,\r\n]+/).map(s => s.trim()).filter(Boolean) : []
      if (e.sourceLinks) {
        if (!rotate) report(id, 'source-not-rotated', null)
        else if (JSON.stringify(links) !== JSON.stringify(e.sourceLinks)) report(id, 'source-links', { runner: links, chose: e.sourceLinks })
      } else if (rotate) report(id, 'source-rotated-unexpected', links)
      for (const [detailIndex, seed] of [[0, 3], [1, 11], [2, 29], [5, 7]]) {
        const vars = await variablesFor(campaign, seed + index, detailIndex, links.length ? links[detailIndex % links.length] : '')
        const eq = (kind, runner, chose) => { if (runner !== chose) report(id, kind, { runner, chose, detailIndex }) }
        if (isGroupPost || isTimeline) {
          eq('native-share', vars.groupPostShareFromPost, e.native)
          eq('copy-source', vars.copyContentFromSource, e.copy)
          eq('share-post', vars.sharePost, e.share)
          eq('include-source-images', vars.includeSourceImages, e.includeSourceImages)
          eq('rewrite-source', vars.rewriteSourceContentWithAI, e.rewriteSource)
          if (e.sourcePrompt !== null) eq('source-prompt', vars.sourceContentAiPrompt, e.sourcePrompt)
          if (e.caption !== null) eq('share-caption', vars.groupPostShareCaption, e.caption)
          eq('background', vars.postWithBackground, e.background)
          if (e.rewritePost !== null) eq('rewrite-post', vars.rewriteContentEachRun, e.rewritePost)
          if (e.native) cover('native'); if (e.copy) cover('copy'); if (e.share) cover('share'); if (e.background) cover('background')
        }
        eq('formatted', vars.formattedContentEnabled, e.formatted)
        if (e.formatted) cover('formatted')
        if (e.postTexts) {
          const text = String(vars.campaignContent ?? '')
          const okText = e.postPlain
            ? e.postTexts.some(t => plain(t) === plain(text) || matchesVariant(plain(text), plain(t)))
            : e.postTexts.some(t => (extra.advancedContentEnabled === true ? inItem : inVariants)(text, t))
          // Không có mẫu chữ nào (bài chỉ có ảnh / video, form đã chặn trường hợp không ảnh): bộ chạy đăng chữ rỗng.
          if (!okText && !(e.postTexts.length === 0 && !String(text).trim() && Array.isArray(row.images) && row.images.length > 0)) report(id, 'post-content', { runner: text.slice(0, 160), chose: e.postTexts.map(t => t.slice(0, 80)), detailIndex })
          // Nội dung nâng cao xoay theo thứ tự đã soạn (selectAdvancedContentItem).
          if (extra.advancedContentEnabled === true && e.postTexts.length > 1) {
            const want = e.postTexts[detailIndex % e.postTexts.length]
            const same = e.postPlain ? (plain(want) === plain(text) || matchesVariant(plain(text), plain(want))) : inItem(text, want)
            if (!same && !e.postTexts.some((t, i) => i !== detailIndex % e.postTexts.length && (e.postPlain ? plain(t) === plain(want) : t === want))) {
              report(id, 'advanced-rotation', { runner: text.slice(0, 80), want: want.slice(0, 80), detailIndex })
            }
            cover('advanced-post')
          }
        }
        eq('comment-on', vars.enableComment, e.commentOn)
        eq('like', Boolean(vars.enablePostLike), e.like)
        if (e.autoJoin !== null) eq('auto-join', vars.autoJoinGroupAfterPost, e.autoJoin)
        if (e.rewriteComment !== null) eq('rewrite-comment', vars.rewriteCommentContentEachRun, e.rewriteComment)
        const its = Array.isArray(vars.commentIterations) ? vars.commentIterations : []
        if (e.commentOn && e.commentTexts) {
          cover('advanced-comment')
          if (!its.length) report(id, 'no-comment', detailIndex)
          for (const it of its) if (!e.commentTexts.some(t => inItem(it.text, t))) { report(id, 'advanced-comment-text', { runner: String(it.text).slice(0, 80), chose: e.commentTexts.map(t => t.slice(0, 60)) }); break }
        } else if (e.commentOn && e.commentText && e.commentText.trim()) {
          if (!its.length) report(id, 'no-comment', detailIndex)
          for (const it of its) if (!inVariants(it.text, e.commentText)) { report(id, 'comment-text', { runner: String(it.text).slice(0, 80), chose: e.commentText.slice(0, 80) }); break }
        }
      }
      if (e.onlyLatest !== null) { if ((extra.commentOnlyLatestPost === true) !== e.onlyLatest) report(id, 'only-latest', extra.commentOnlyLatestPost); if (e.onlyLatest) cover('only-latest') }
      // Lặp lại sau khi chạy xong (handleCampaignRepeatAfterCompletion, chạy trên Desktop).
      const units = repeat.campaignRepeatUnits(campaign.actionId, { dataTargetSourceMode: campaign.dataTargetSourceMode, scheduleType: campaign.scheduleType || 'daily' })
      const runnerRepeats = extra.repeatAfterCompletionEnabled === true && extra.multiDailyTimeSlotsEnabled !== true && units.length > 0
      if (e.repeat) {
        cover('repeat')
        const cfg = repeat.readCampaignRepeat(extra)
        if (!runnerRepeats) report(id, 'repeat-off', { extra: extra.repeatAfterCompletionEnabled, units })
        else if (cfg.every !== e.repeat.every || cfg.unit !== e.repeat.unit || cfg.maxRuns !== e.repeat.maxRuns || !units.includes(cfg.unit)) report(id, 'repeat-config', { runner: cfg, chose: e.repeat, units })
      } else if (runnerRepeats) report(id, 'repeat-unexpected', repeat.readCampaignRepeat(extra))
      if (vnDate(row.schedule_end_date) !== e.scheduleEndDate) report(id, 'schedule-end-date', { runner: vnDate(row.schedule_end_date), chose: e.scheduleEndDate })
      // Chạy lại sau mỗi x giờ (handleRerunAfterCompletion; comment seeding).
      if (campaign.actionId === 'facebook_comment_seeding') {
        const on = extra.findDataRerunEnabled === true
        const hours = on ? makeScheduler().normalizeFindDataRerunAfterHours(extra.findDataRerunAfterHours) : null
        if ((e.rerunHours !== null) !== on || (on && hours !== e.rerunHours)) report(id, 'rerun', { runner: hours, chose: e.rerunHours })
        if (e.rerunHours !== null) cover('rerun')
        if (on && runnerRepeats) report(id, 'repeat-and-rerun', null)
      }
    } catch (error) {
      report(id, 'runner-error', String(error && error.stack || error).slice(0, 400))
    }
    if (problems.length === before) ok++
  }
  const byKind = {}
  for (const p of problems) byKind[p.kind] = (byKind[p.kind] ?? 0) + 1
  if (outFile) fs.writeFileSync(outFile, JSON.stringify(problems, null, 1))
  console.log(JSON.stringify({ rows: rows.length, ok, problems: byKind, covered }))
  process.exit(problems.length ? 1 : 0)
})()
