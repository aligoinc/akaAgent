// Gọi thật AI đọc + AI điều phối của form Đăng tin BĐS (model 39) trên tin mẫu tự soạn (live-samples.cjs), một lượt mỗi tin, in báo cáo để đọc bằng
// mắt. Bộ chấm điểm có đáp án và nhiều lượt hỏi đáp: ai-eval.cjs. Phần gọi AI dùng chung live-ai-lib.cjs (gửi qua pg_net trên DB production,
// khoá lấy trong ai_model, không ghi dữ liệu nào của app). Mỗi lần chạy tốn khoảng 2 lượt gọi AI mỗi mẫu.
// Chạy: node scripts/listing-post/ai-live-check.cjs [--only ten1,ten2] [--repeat N] [--effort high] [--out <thư mục>]
//       (SUPABASE_WORKDIR = checkout đã link project cgjbsmqtfhqvttudyjzq; LISTING_UI_CHROMIUM để chụp ảnh mẫu nếu Playwright chưa có Chromium)
const fs = require('node:fs'), path = require('node:path'), os = require('node:os')
const { m, shotImages, runTurns } = require('./live-ai-lib.cjs')

const args = process.argv.slice(2)
const arg = name => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : null }
const only = arg('--only') ? arg('--only').split(',') : null
const EFFORT = arg('--effort') || 'medium'
const REPEAT = Math.max(1, Number(arg('--repeat') || 1))
const outDir = arg('--out') || fs.mkdtempSync(path.join(os.tmpdir(), 'listing-ai-live-'))
fs.mkdirSync(outDir, { recursive: true })
const SAMPLES = require('./live-samples.cjs').filter(sample => !only || only.includes(sample.name))
  .flatMap(sample => Array.from({ length: REPEAT }, (_, i) => REPEAT > 1 ? { ...sample, name: `${sample.name}#${i + 1}` } : sample))
const fmt = (key, value) => m.formatListingValue(key, value)

async function main() {
  await shotImages(SAMPLES.flatMap(sample => sample.images || []), path.join(outDir, 'images'))
  const specs = m.DEFAULT_LISTING_SITE_SPECS
  const state = SAMPLES.map(sample => {
    let draft = m.emptyListingDraft()
    for (const [key, value] of Object.entries(sample.prefill || {})) draft = m.setListingFieldByUser(draft, key, value).draft
    const issues = sample.sites.flatMap(site => m.validateListingForSite(draft, specs[site], {}, m.defaultListingSiteSettings(specs[site]))
      .map(issue => ({ site: issue.site, field: issue.field, message: issue.message })))
    return { sample, draft, request: { draft, sites: sample.sites, photoCount: 0, answered: [], message: sample.message, sources: sample.sources || [],
      images: (sample.images || []).map(image => ({ name: image.name, base64: image.base64 })), issues } }
  })
  const stats = {}
  const results = await runTurns(state.map(item => ({ key: item.sample.name, request: item.request })), { effort: EFFORT, stats })
  const report = []
  for (const item of state) {
    const out = results[item.sample.name]
    const lines = [`\n=== ${item.sample.name} (${item.sample.sites.join(', ')})`, `Muốn thấy: ${item.sample.expect}`]
    const usage = out.usage.map(u => `${u.kind} ${u.input_tokens}/${u.output_tokens}`).join(', ')
    lines.push(`Lượt AI${out.readCut ? ` (AI đọc dở dang, đã đọc lại ${out.readCut} lần)` : ''}${out.coordinatorCut ? ' (AI điều phối lần 1 dở dang, đã gọi lại)' : ''}${out.coordinatorFallback ? ' (gọi lại vẫn dở dang, điền thẳng dữ kiện)' : ''}: token ${usage}`)
    if (out.read) {
      lines.push(`AI đọc: notListing=${out.read.notListing}`)
      for (const fact of out.read.facts) lines.push(`  dữ kiện ${fact.field} = ${fact.value}  [${fact.source}] «${fact.quote}»`)
      for (const image of out.read.images) lines.push(`  ảnh ${image.index}: ${image.kind} (${image.note})`)
    }
    if (!out.result) { lines.push(`LỖI: ${out.error}`); report.push(lines.join('\n')); continue }
    const coordinator = out.result.coordinator
    lines.push(`AI điều phối: status=${coordinator.status}`)
    for (const update of coordinator.updates) lines.push(`  điền ${update.field} = ${update.value}  [${update.source}]`)
    const applied = m.applyListingAiTurnResult(item.draft, out.result, 1)
    lines.push(`  ô sau lượt: ${m.LISTING_FIELD_KEYS.filter(key => applied.draft.fields[key] && key !== 'title' && key !== 'description')
      .map(key => `${key}=${fmt(key, applied.draft.fields[key].value)}${applied.draft.fields[key].source.kind === 'user' ? ' (bạn nhập)' : ''}`).join('; ')}`)
    const title = applied.draft.fields.title?.value, description = applied.draft.fields.description?.value
    lines.push(`  tiêu đề (${title ? String(title).length : 0}): ${title ?? '—'}`)
    lines.push(`  mô tả (${description ? String(description).length : 0}): ${description ? String(description).replace(/\n/g, ' ⏎ ') : '—'}`)
    const skipped = coordinator.updates.filter(update => !applied.changed.includes(update.field) && update.field !== 'title' && update.field !== 'description')
    if (skipped.length) lines.push(`  không áp (đọc không được / ô bạn nhập): ${skipped.map(update => `${update.field}=${update.value}`).join('; ')}`)
    for (const reviewItem of applied.items) lines.push(`  mục ${reviewItem.blocking ? 'CHẶN' : 'biết'} ${reviewItem.kind}${reviewItem.field ? `/${reviewItem.field}` : ''}: ${reviewItem.question}${reviewItem.options.length ? `  [${reviewItem.options.join(' | ')}]` : ''}`)
    for (const site of item.sample.sites) {
      const issues = m.validateListingForSite(applied.draft, specs[site], {}, null)
      lines.push(`  bộ kiểm ${site} (chưa tính ảnh / cài đặt): ${issues.filter(issue => issue.field !== 'photos').map(issue => issue.message).join(' · ') || 'đạt'}`)
    }
    if (title && m.textHasPhoneNumber(String(title))) lines.push('  !!! tiêu đề có SĐT')
    if (description && m.textHasPhoneNumber(String(description))) lines.push('  !!! mô tả có SĐT')
    report.push(lines.join('\n'))
  }
  const text = report.join('\n') + `\n\nLượt gọi AI: ${stats.calls || 0}, gửi lại do lỗi đường truyền: ${stats.transportRetries || 0}`
  fs.writeFileSync(path.join(outDir, 'report.txt'), text)
  fs.writeFileSync(path.join(outDir, 'raw.json'), JSON.stringify(state.map(item => ({ name: item.sample.name, ...results[item.sample.name] })), null, 2))
  console.log(text)
  console.log(`\nBáo cáo + kết quả thô: ${outDir}`)
}

main().catch(error => { console.error(error); process.exit(1) })
