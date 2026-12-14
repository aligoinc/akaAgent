// Dùng chung cho ai-live-check.cjs và ai-eval.cjs: gọi thật AI đọc + AI điều phối của form Đăng tin BĐS (model 39 claude-sonnet-5-5) với thân
// yêu cầu dựng đúng như app (aiRuntimeService + formAiClaude: ảnh JPEG trước chữ, output_config json_schema), một lượt làm y như
// runListingAiTurn của listingPostAiService (đọc chia 5 ảnh mỗi lần gọi, lượt dở dang thì gọi lại một lần), kiểm khuôn bằng compileFormAiSchema.
// Gửi qua pg_net trên DB production (net.http_post, khoá lấy trong ai_model, không rời DB); không ghi dữ liệu nào của app.
const fs = require('node:fs'), path = require('node:path'), os = require('node:os'), crypto = require('node:crypto')
const { execFileSync } = require('node:child_process')
const { buildSync } = require('esbuild')

const root = path.resolve(__dirname, '../..')
const WORKDIR = process.env.SUPABASE_WORKDIR || '/Users/lequangnhut/Repos/akaAgent'
// LISTING_AI_MODEL_ID / LISTING_AI_MODEL: thử mô hình khác (vd 24 claude-haiku-5-5) trước khi đổi ai_form_configs 50 / 51.
const MODEL_ID = Number(process.env.LISTING_AI_MODEL_ID || 39)
const MODEL = process.env.LISTING_AI_MODEL || 'claude-sonnet-5-5'
const ENDPOINT = 'https://api.anthropic.com/v1/messages'
/** Số yêu cầu gửi cùng lúc qua pg_net. */
const CONCURRENCY = Number(process.env.LISTING_AI_CONCURRENCY || 20)

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'listing-ai-live-build-'))
process.on('exit', () => fs.rmSync(tmp, { recursive: true, force: true }))
buildSync({ stdin: { contents: `export * from './src/shared/listingPost'; export { compileFormAiSchema } from './src/main/services/formAiSchema'`, resolveDir: root },
  outfile: path.join(tmp, 'm.cjs'), bundle: true, platform: 'node', logLevel: 'silent' })
const m = require(path.join(tmp, 'm.cjs'))

const prompt = file => fs.readFileSync(path.join(__dirname, 'prompts', file), 'utf8').trim()
const CONFIGS = {
  read: { section: 'listing.post.read', system: prompt('read.system.md'), schema: m.LISTING_READ_AI_SCHEMA },
  coordinator: { section: 'listing.post.coordinator', system: prompt('coordinator.system.md'), schema: m.LISTING_COORDINATOR_AI_SCHEMA }
}
const validators = { read: m.compileFormAiSchema(CONFIGS.read.schema, CONFIGS.read.section), coordinator: m.compileFormAiSchema(CONFIGS.coordinator.schema, CONFIGS.coordinator.section) }

function dbQuery(sql) {
  const file = path.join(tmp, `q-${crypto.randomUUID()}.sql`)
  fs.writeFileSync(file, sql)
  let lastError
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const out = execFileSync('supabase', ['db', 'query', '--linked', '--workdir', WORKDIR, '-o', 'json', '-f', file],
        { encoding: 'utf8', maxBuffer: 500e6, stdio: ['ignore', 'pipe', 'pipe'] })
      return JSON.parse(out.slice(out.indexOf('{'), out.lastIndexOf('}') + 1)).rows
    } catch (error) {
      lastError = error
      execFileSync('sleep', [String(5 * (attempt + 1))])
    }
  }
  throw lastError
}

/** Thân yêu cầu như app: formAiClaudeBody + output_config.format; có ảnh thì ảnh (base64) trước, chữ sau. */
function claudeBody(kind, context, images = [], effort = 'medium') {
  const config = CONFIGS[kind]
  const user = JSON.stringify(context)
  const body = { max_tokens: 16384, output_config: { effort, format: { type: 'json_schema', schema: config.schema } },
    model: MODEL, stream: false, system: config.system, messages: [{ role: 'user', content: user }] }
  if (images.length) {
    body.messages = [{ role: 'user', content: [
      ...images.map(image => ({ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: image.base64 } })),
      { type: 'text', text: user }
    ] }]
  }
  return body
}

async function sendBatch(requests) {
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

const transportError = response => !response || response.timed_out || (response.error_msg && !response.status_code)
  || [429, 500, 502, 503, 529].includes(Number(response.status_code))

/** Gửi một loạt yêu cầu (tối đa CONCURRENCY cùng lúc); lỗi đường truyền / quá tải thì gửi lại tối đa 2 lần (không phải hành vi của AI). */
async function callAll(requests, stats = {}) {
  const results = {}
  let queue = requests
  for (let attempt = 0; attempt < 3 && queue.length; attempt++) {
    const next = []
    for (let i = 0; i < queue.length; i += CONCURRENCY) {
      const chunk = queue.slice(i, i + CONCURRENCY)
      const got = await sendBatch(chunk)
      for (const request of chunk) {
        const response = got[request.key]
        if (transportError(response) && attempt < 2) { next.push(request); stats.transportRetries = (stats.transportRetries || 0) + 1 }
        else results[request.key] = response
      }
    }
    queue = next
    if (queue.length) await new Promise(resolve => setTimeout(resolve, 15000))
  }
  stats.calls = (stats.calls || 0) + requests.length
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
  if (!validators[kind](text)) return { error: 'sai khuôn JSON', text, usage }
  return { data: JSON.parse(text), usage }
}

/** Chụp ảnh HTML thành JPEG base64 (giữ trong thư mục cache theo mã băm). */
async function shotImages(images, cacheDir) {
  const todo = images.filter(image => image.html && !image.base64)
  if (!todo.length) return
  fs.mkdirSync(cacheDir, { recursive: true })
  const pending = []
  for (const image of todo) {
    const file = path.join(cacheDir, `${crypto.createHash('sha1').update(image.html).digest('hex').slice(0, 16)}.jpg`)
    if (fs.existsSync(file)) image.base64 = fs.readFileSync(file).toString('base64')
    else pending.push({ image, file })
  }
  if (!pending.length) return
  const { chromium } = require('playwright')
  const executablePath = process.env.LISTING_UI_CHROMIUM
  let browser
  try { browser = await chromium.launch({ ...(executablePath ? { executablePath } : {}) }) } catch { browser = await chromium.launch({ channel: 'chrome' }) }
  try {
    const page = await browser.newPage({ deviceScaleFactor: 2 })
    for (const { image, file } of pending) {
      await page.setContent(image.html)
      const buffer = await page.locator('body').screenshot({ type: 'jpeg', quality: 88 })
      fs.writeFileSync(file, buffer)
      image.base64 = buffer.toString('base64')
    }
  } finally { await browser.close() }
}

/** Ngữ cảnh AI điều phối, y như listingPostAiService.runListingAiTurn. */
function coordinatorContext(request, read) {
  const specs = m.DEFAULT_LISTING_SITE_SPECS
  return {
    listing: m.listingFieldsForAi(request.draft),
    facts: read?.facts ?? [],
    images: read?.images ?? [],
    sites: request.sites.flatMap(site => specs[site] ? [m.listingSiteRequirements(request.draft, specs[site])] : []),
    issues: (request.issues || []).slice(0, 40),
    photos: Math.max(0, Math.floor(Number(request.photoCount) || 0)),
    answered: (request.answered || []).slice(-20),
    titleLocked: !!request.draft.fields.title && request.draft.fields.title.source.kind !== 'ai',
    descriptionLocked: !!request.draft.fields.description && request.draft.fields.description.source.kind !== 'ai',
    message: (request.message || '').trim(),
    received: m.listingReceivedSummary((request.message || '').trim(), request.sources || [], (request.images || []).length)
  }
}

/**
 * Chạy một lượt AI cho nhiều form cùng lúc. turns: [{ key, request: { draft, sites, photoCount, answered, message, sources, images: [{ name, base64 }],
 * issues } }]. Trả về { [key]: { result?: { read, coordinator }, error?, readCut, coordinatorCut, usage: [] } }.
 */
async function runTurns(turns, { effort = 'medium', stats = {} } = {}) {
  const out = Object.fromEntries(turns.map(turn => [turn.key, { readCut: false, coordinatorCut: false, usage: [], read: null }]))
  // Bước 1: AI đọc (chỉ khi có chữ / tệp / ảnh), 5 ảnh mỗi lần gọi, nguồn chữ ở lần đầu.
  const readCalls = []
  for (const turn of turns) {
    const { message = '', sources = [], images = [] } = turn.request
    if (!(sources.length || images.length || message.trim())) continue
    const chunks = images.length ? Array.from({ length: Math.ceil(images.length / m.LISTING_AI_MAX_IMAGES_PER_CALL) },
      (_, i) => images.slice(i * m.LISTING_AI_MAX_IMAGES_PER_CALL, (i + 1) * m.LISTING_AI_MAX_IMAGES_PER_CALL)) : [[]]
    chunks.forEach((chunk, i) => {
      const offset = i * m.LISTING_AI_MAX_IMAGES_PER_CALL
      const readSources = i === 0 ? [...(message.trim() ? [{ name: 'Tin nhắn', text: message.trim() }] : []), ...sources] : []
      readCalls.push({ key: `${turn.key}::read::${i}`, turnKey: turn.key, chunk, offset, textChars: readSources.reduce((total, source) => total + source.text.length, 0),
        body: claudeBody('read', { sources: readSources, images: chunk.map((image, index) => `Ảnh ${offset + index + 1}${image.name ? ` (${image.name})` : ''}`) }, chunk, effort) })
    })
  }
  const readResults = await callAll(readCalls, stats)
  const parsedRead = Object.fromEntries(readCalls.map(call => [call.key, parseResponse('read', readResults[call.key])]))
  // Như service: đọc lại tối đa LISTING_AI_READ_RETRIES lần khi trả về dở dang.
  for (let retry = 0; retry < m.LISTING_AI_READ_RETRIES; retry++) {
    const readRetry = readCalls.filter(call => parsedRead[call.key].data && m.listingReadLooksCut(parsedRead[call.key].data, call.chunk.length, call.textChars))
    if (!readRetry.length) break
    for (const call of readRetry) out[call.turnKey].readCut = retry + 1
    const retried = await callAll(readRetry, stats)
    for (const call of readRetry) parsedRead[call.key] = parseResponse('read', retried[call.key])
  }
  for (const call of readCalls) {
    const target = out[call.turnKey]
    const parsed = parsedRead[call.key]
    if (parsed.usage) target.usage.push({ kind: 'read', ...parsed.usage })
    if (!parsed.data) { target.error = `AI đọc: ${parsed.error}`; continue }
    const normalized = m.normalizeReadResult(parsed.data, call.chunk.length, call.offset)
    target.read ??= { facts: [], images: [], notListing: false }
    target.read.facts.push(...normalized.facts)
    target.read.images.push(...normalized.images)
    target.read.notListing = target.read.notListing || normalized.notListing
  }
  // Bước 2: AI điều phối.
  const coordinatorCalls = turns.filter(turn => !out[turn.key].error).map(turn => {
    const context = coordinatorContext(turn.request, out[turn.key].read)
    return { key: `${turn.key}::coordinator`, turnKey: turn.key, factCount: context.facts.length, body: claudeBody('coordinator', context, [], effort) }
  })
  const coordinatorResults = await callAll(coordinatorCalls, stats)
  const parsedCoordinator = Object.fromEntries(coordinatorCalls.map(call => [call.key, parseResponse('coordinator', coordinatorResults[call.key])]))
  const coordinatorRetry = coordinatorCalls.filter(call => parsedCoordinator[call.key].data
    && m.listingCoordinatorLooksCut(parsedCoordinator[call.key].data, call.factCount))
  for (const call of coordinatorRetry) {
    out[call.turnKey].coordinatorCut = true
    out[call.turnKey].coordinatorCutRaw = [parsedCoordinator[call.key].data]
  }
  const retriedCoordinator = await callAll(coordinatorRetry, stats)
  for (const call of coordinatorRetry) {
    parsedCoordinator[call.key] = parseResponse('coordinator', retriedCoordinator[call.key])
    // Như service: gọi lại vẫn dở dang thì điền thẳng dữ kiện đã đọc.
    const data = parsedCoordinator[call.key].data
    if (data && m.listingCoordinatorLooksCut(data, call.factCount)) {
      out[call.turnKey].coordinatorCutRaw.push(data)
      parsedCoordinator[call.key] = { ...parsedCoordinator[call.key], data: m.listingCoordinatorFromFacts(out[call.turnKey].read?.facts ?? [], data) }
      out[call.turnKey].coordinatorFallback = true
    }
  }
  for (const call of coordinatorCalls) {
    const target = out[call.turnKey]
    const parsed = parsedCoordinator[call.key]
    if (parsed.usage) target.usage.push({ kind: 'coordinator', ...parsed.usage })
    if (!parsed.data) { target.error = `AI điều phối: ${parsed.error}`; continue }
    target.result = { read: target.read, coordinator: parsed.data }
  }
  return out
}

module.exports = { m, CONFIGS, dbQuery, claudeBody, callAll, parseResponse, shotImages, coordinatorContext, runTurns }
