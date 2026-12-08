// Gọi thật AI đọc + AI điều phối của form Đăng tin BĐS (model 39 claude-sonnet-5-5) trên tin mẫu tự soạn (live-samples.cjs), dựng thân
// yêu cầu đúng như app (aiRuntimeService + formAiClaude, ảnh JPEG trước chữ), kiểm khuôn bằng compileFormAiSchema, gộp bằng
// applyListingAiTurnResult rồi in báo cáo. Gửi qua pg_net trên DB production (net.http_post, khoá lấy trong ai_model, không rời DB); không ghi
// dữ liệu nào của app. Mỗi lần chạy tốn khoảng 2 lượt gọi AI mỗi mẫu.
// Chạy: node scripts/listing-post/ai-live-check.cjs [--only ten1,ten2] [--out <thư mục>]
//       (SUPABASE_WORKDIR = checkout đã link project cgjbsmqtfhqvttudyjzq; LISTING_UI_CHROMIUM để chụp ảnh mẫu nếu Playwright chưa có Chromium)
const fs = require('node:fs'), path = require('node:path'), os = require('node:os'), crypto = require('node:crypto')
const { execFileSync } = require('node:child_process')
const { buildSync } = require('esbuild')

const root = path.resolve(__dirname, '../..')
const WORKDIR = process.env.SUPABASE_WORKDIR || '/Users/lequangnhut/Repos/akaAgent'
const MODEL_ID = 39
const MODEL = 'claude-sonnet-5-5'
const ENDPOINT = 'https://api.anthropic.com/v1/messages'
const args = process.argv.slice(2)
const arg = name => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : null }
const only = arg('--only') ? arg('--only').split(',') : null
const EFFORT = arg('--effort') || 'medium'
const REPEAT = Math.max(1, Number(arg('--repeat') || 1))
const READ_ONLY = args.includes('--read-only')
const outDir = arg('--out') || fs.mkdtempSync(path.join(os.tmpdir(), 'listing-ai-live-'))
fs.mkdirSync(outDir, { recursive: true })
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'listing-ai-live-build-'))

buildSync({ stdin: { contents: `export * from './src/shared/listingPost'; export { compileFormAiSchema } from './src/main/services/formAiSchema'`, resolveDir: root },
  outfile: path.join(tmp, 'm.cjs'), bundle: true, platform: 'node', logLevel: 'silent' })
const m = require(path.join(tmp, 'm.cjs'))
const SAMPLES = require('./live-samples.cjs').filter(sample => !only || only.includes(sample.name))
  .flatMap(sample => Array.from({ length: REPEAT }, (_, i) => REPEAT > 1 ? { ...sample, name: `${sample.name}#${i + 1}` } : sample))
const prompt = file => fs.readFileSync(path.join(__dirname, 'prompts', file), 'utf8').trim()
const CONFIGS = {
  read: { section: 'listing.post.read', system: prompt('read.system.md'), schema: m.LISTING_READ_AI_SCHEMA },
  coordinator: { section: 'listing.post.coordinator', system: prompt('coordinator.system.md'), schema: m.LISTING_COORDINATOR_AI_SCHEMA }
}

function dbQuery(sql) {
  const file = path.join(tmp, `q-${crypto.randomUUID()}.sql`)
  fs.writeFileSync(file, sql)
  const out = execFileSync('supabase', ['db', 'query', '--linked', '--workdir', WORKDIR, '-o', 'json', '-f', file],
    { encoding: 'utf8', maxBuffer: 500e6, stdio: ['ignore', 'pipe', 'pipe'] })
  return JSON.parse(out.slice(out.indexOf('{'), out.lastIndexOf('}') + 1)).rows
}

/** Thân yêu cầu như app: formAiClaudeBody + output_config.format; có ảnh thì ảnh (base64) trước, chữ sau. */
function claudeBody(kind, context, images = []) {
  const config = CONFIGS[kind]
  const user = JSON.stringify(context)
  const body = { max_tokens: 16384, output_config: { effort: EFFORT, format: { type: 'json_schema', schema: config.schema } },
    model: MODEL, stream: false, system: config.system, messages: [{ role: 'user', content: user }] }
  if (images.length) {
    body.messages = [{ role: 'user', content: [
      ...images.map(image => ({ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: image.base64 } })),
      { type: 'text', text: user }
    ] }]
  }
  return body
}

/** Gửi một loạt yêu cầu qua pg_net, chờ trả lời (tối đa 5 phút). */
async function callAll(requests) {
  if (!requests.length) return {}
  const tag = `b${crypto.randomBytes(6).toString('hex')}`
  const sql = requests.map(request => `select ${`'${request.key.replace(/'/g, "''")}'`} as key, net.http_post(
    url := '${ENDPOINT}', body := $${tag}$${JSON.stringify(request.body)}$${tag}$::jsonb,
    headers := jsonb_build_object('content-type', 'application/json', 'anthropic-version', '2023-06-01',
      'x-api-key', (select api_key from public.ai_model where id = ${MODEL_ID})),
    timeout_milliseconds := 240000) as id`).join('\nunion all\n')
  const started = Date.now()
  const ids = Object.fromEntries(dbQuery(sql).map(row => [row.key, Number(row.id)]))
  const results = {}
  while (Object.keys(results).length < requests.length && Date.now() - started < 300_000) {
    await new Promise(resolve => setTimeout(resolve, 6000))
    const pending = Object.entries(ids).filter(([key]) => !results[key])
    const rows = dbQuery(`select id, status_code, timed_out, error_msg, content from net._http_response where id = any(array[${pending.map(([, id]) => id).join(',')}]::bigint[])`)
    for (const row of rows) {
      const key = pending.find(([, id]) => id === Number(row.id))?.[0]
      if (key) results[key] = { ...row, seconds: Math.round((Date.now() - started) / 1000) }
    }
  }
  return results
}

/** Như formAiClaudeText + compileFormAiSchema của app. */
function parseResponse(kind, response) {
  if (!response) return { error: 'không có trả lời (quá 5 phút)' }
  if (response.timed_out || response.error_msg) return { error: response.error_msg || 'hết giờ' }
  let raw
  try { raw = JSON.parse(response.content) } catch { return { error: `HTTP ${response.status_code}: không đọc được` } }
  if (response.status_code !== 200) return { error: `HTTP ${response.status_code}: ${JSON.stringify(raw.error || raw).slice(0, 300)}` }
  const usage = raw.usage || {}
  if (raw.stop_reason !== 'end_turn') return { error: `stop_reason ${raw.stop_reason}`, usage }
  const text = (raw.content || []).filter(item => item.type === 'text').map(item => item.text).join('').trim()
  const valid = m.compileFormAiSchema(CONFIGS[kind].schema, CONFIGS[kind].section)
  if (!valid(text)) return { error: 'sai khuôn JSON', text, usage }
  return { data: JSON.parse(text), usage }
}

async function shotImages() {
  const needs = SAMPLES.some(sample => sample.images?.length)
  if (!needs) return
  const { chromium } = require('playwright')
  const executablePath = process.env.LISTING_UI_CHROMIUM
  let browser
  try { browser = await chromium.launch({ ...(executablePath ? { executablePath } : {}) }) } catch { browser = await chromium.launch({ channel: 'chrome' }) }
  try {
    const page = await browser.newPage({ deviceScaleFactor: 2 })
    for (const sample of SAMPLES) for (const image of sample.images || []) {
      await page.setContent(image.html)
      const buffer = await page.locator('body').screenshot({ type: 'jpeg', quality: 88 })
      image.base64 = buffer.toString('base64')
      fs.writeFileSync(path.join(outDir, `${sample.name}-${image.name}`), buffer)
    }
  } finally { await browser.close() }
}

const fmt = (key, value) => m.formatListingValue(key, value)

async function main() {
  await shotImages()
  const specs = m.DEFAULT_LISTING_SITE_SPECS
  // Bước 1: AI đọc (như runListingAiTurn: chữ khách nhắn là nguồn "Tin nhắn", ảnh đánh số theo thứ tự).
  const state = SAMPLES.map(sample => {
    let draft = m.emptyListingDraft()
    for (const [key, value] of Object.entries(sample.prefill || {})) draft = m.setListingFieldByUser(draft, key, value).draft
    return { sample, draft, images: sample.images || [] }
  })
  const readBody = item => claudeBody('read', {
    sources: [{ name: 'Tin nhắn', text: item.sample.message }, ...(item.sample.sources || [])],
    images: item.images.map((image, index) => `Ảnh ${index + 1} (${image.name})`)
  }, item.images)
  const readResults = await callAll(state.map(item => ({ key: item.sample.name, body: readBody(item) })))
  // Như service: lượt đọc dở dang (listingReadLooksCut) thì gọi lại một lần.
  const cut = state.filter(item => { const data = parseResponse('read', readResults[item.sample.name]).data
    return data && m.listingReadLooksCut(data, item.images.length) })
  for (const item of cut) item.readCutFirst = true
  Object.assign(readResults, await callAll(cut.map(item => ({ key: item.sample.name, body: readBody(item) }))))
  for (const item of state) {
    item.readRaw = parseResponse('read', readResults[item.sample.name])
    item.read = item.readRaw.data ? m.normalizeReadResult(item.readRaw.data, item.images.length, 0) : null
    item.readSeconds = readResults[item.sample.name]?.seconds
  }
  // Bước 2: AI điều phối.
  const coordinatorBodies = state.filter(item => item.read && !READ_ONLY).map(item => {
    const sites = item.sample.sites
    const issues = sites.flatMap(site => m.validateListingForSite(item.draft, specs[site], {}, m.defaultListingSiteSettings(specs[site]))
      .map(issue => ({ site: issue.site, field: issue.field, message: issue.message })))
    return { key: item.sample.name, body: claudeBody('coordinator', {
      listing: m.listingFieldsForAi(item.draft),
      facts: item.read.facts,
      images: item.read.images,
      sites: sites.map(site => m.listingSiteRequirements(item.draft, specs[site])),
      issues: issues.slice(0, 40),
      photos: 0,
      answered: [],
      titleLocked: !!item.draft.fields.title && item.draft.fields.title.source.kind !== 'ai',
      descriptionLocked: !!item.draft.fields.description && item.draft.fields.description.source.kind !== 'ai',
      message: item.sample.message
    }) }
  })
  const coordinatorResults = await callAll(coordinatorBodies)
  // Như service: AI điều phối trả về dở dang (listingCoordinatorLooksCut) thì gọi lại một lần.
  const coordinatorCut = coordinatorBodies.filter(request => {
    const data = parseResponse('coordinator', coordinatorResults[request.key]).data
    return data && m.listingCoordinatorLooksCut(data, state.find(item => item.sample.name === request.key).read.facts.length)
  })
  for (const request of coordinatorCut) state.find(item => item.sample.name === request.key).coordinatorCutFirst = true
  Object.assign(coordinatorResults, await callAll(coordinatorCut))
  const report = []
  for (const item of state) {
    const lines = [`\n=== ${item.sample.name} (${item.sample.sites.join(', ')})`, `Muốn thấy: ${item.sample.expect}`]
    if (!item.read) { lines.push(`AI đọc LỖI: ${item.readRaw.error}`); report.push(lines.join('\n')); continue }
    const coordinatorRaw = parseResponse('coordinator', coordinatorResults[item.sample.name])
    item.coordinatorRaw = coordinatorRaw
    lines.push(`AI đọc${item.readCutFirst ? ' (lần 1 dở dang, đã đọc lại)' : ''}: ${item.readSeconds}s, token ${item.readRaw.usage?.input_tokens}/${item.readRaw.usage?.output_tokens}; notListing=${item.read.notListing}`)
    for (const fact of item.read.facts) lines.push(`  dữ kiện ${fact.field} = ${fact.value}  [${fact.source}] «${fact.quote}»`)
    for (const image of item.read.images) lines.push(`  ảnh ${image.index}: ${image.kind} (${image.note})`)
    if (READ_ONLY) { report.push(lines.join('\n')); continue }
    if (!coordinatorRaw.data) { lines.push(`AI điều phối LỖI: ${coordinatorRaw.error}${coordinatorRaw.text ? ` ${coordinatorRaw.text.slice(0, 300)}` : ''}`); report.push(lines.join('\n')); continue }
    const coordinator = coordinatorRaw.data
    lines.push(`AI điều phối${item.coordinatorCutFirst ? ' (lần 1 dở dang, đã gọi lại)' : ''}: ${coordinatorResults[item.sample.name]?.seconds}s, token ${coordinatorRaw.usage?.input_tokens}/${coordinatorRaw.usage?.output_tokens}; status=${coordinator.status}`)
    for (const update of coordinator.updates) lines.push(`  điền ${update.field} = ${update.value}  [${update.source}]`)
    const applied = m.applyListingAiTurnResult(item.draft, { read: item.read, coordinator }, 1)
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
  const text = report.join('\n')
  fs.writeFileSync(path.join(outDir, 'report.txt'), text)
  fs.writeFileSync(path.join(outDir, 'raw.json'), JSON.stringify(state.map(item => ({
    name: item.sample.name, readCutFirst: !!item.readCutFirst, coordinatorCutFirst: !!item.coordinatorCutFirst, read: item.readRaw, coordinator: item.coordinatorRaw ?? null
  })), null, 2))
  console.log(text)
  console.log(`\nBáo cáo + kết quả thô: ${outDir}`)
}

main().catch(error => { console.error(error); process.exit(1) }).finally(() => fs.rmSync(tmp, { recursive: true, force: true }))
