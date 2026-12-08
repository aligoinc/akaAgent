// Bộ chấm điểm AI nhập liệu Đăng tin BĐS với AI thật (model 39), theo mục 8 của phương án: tin có đáp án từng ô + lỗi cố ý (eval-cases.cjs),
// chạy nhiều lượt hỏi đáp như form: lượt đầu đọc + điều phối, rồi "khách giả" trả lời mục chặn lưu theo đáp án (bấm nút đúng, không có nút thì gõ vào
// ô, mục không có đáp án thì "Giữ như hiện tại"), mỗi vòng một lượt AI kiểm lại, tới khi đủ để lưu hoặc hết số lượt.
// Gộp kết quả bằng đúng code của form (applyListingAiTurnResult, validateListingForSite). Phần gọi AI: live-ai-lib.cjs (pg_net, khoá trong DB,
// không ghi dữ liệu nào của app). Tốn khoảng 3–6 lượt gọi AI mỗi ca mỗi lần chạy.
// Chạy: node scripts/listing-post/ai-eval.cjs [--only a,b] [--repeat 2] [--max-turns 4] [--effort medium] [--out <thư mục>]
// Khác form một chỗ: khách giả trả lời mọi mục rồi mới gọi một lượt AI (form gọi một lượt sau mỗi câu trả lời).
const fs = require('node:fs'), path = require('node:path'), os = require('node:os')
const { m, shotImages, runTurns } = require('./live-ai-lib.cjs')

const args = process.argv.slice(2)
const arg = name => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : null }
const only = arg('--only') ? arg('--only').split(',') : null
const REPEAT = Math.max(1, Number(arg('--repeat') || 2))
const MAX_TURNS = Math.max(1, Number(arg('--max-turns') || 4))
const EFFORT = arg('--effort') || 'medium'
const outDir = arg('--out') || fs.mkdtempSync(path.join(os.tmpdir(), 'listing-ai-eval-'))
fs.mkdirSync(outDir, { recursive: true })
const KEEP = 'Giữ như hiện tại'
const specs = m.DEFAULT_LISTING_SITE_SPECS
const CASES = require('./eval-cases.cjs').filter(item => !only || only.includes(item.name))

// ---------------------------------------------------------------------------
// So giá trị với đáp án

const fold = text => String(text ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase()
  .replace(/[.,;:()"'/\\-]+/g, ' ').replace(/\s+/g, ' ').trim()
const PREFIX_WORD = /^(?:thanh pho|tinh|quan|huyen|phuong|xa|thi tran|thi xa|duong|pho|du an|khu dan cu|khu do thi|toa nha|district|ward)\s+/
const PREFIX_SHORT = /^(?:tp|q|p|tt|tx|kdc|kdt|so)(?:\s+|(?=\d))/
function addrKey(field, text) {
  let key = fold(text)
  for (let i = 0; i < 3; i++) key = key.replace(PREFIX_WORD, '').replace(PREFIX_SHORT, '')
  key = key.replace(/\s+/g, '').replace(/^0+(\d)/, '$1')
  if (field === 'province') {
    if (['hcm', 'tphcm', 'hochiminh', 'saigon', 'tphochiminh'].includes(key)) return 'hochiminh'
    if (['hn', 'hanoi'].includes(key)) return 'hanoi'
  }
  return key
}
function parsedTruth(field, text) {
  const result = m.parseListingFieldValue(field, text)
  if (!result.ok) throw new Error(`Đáp án không đọc được: ${field} = ${text}`)
  return result.value
}
/** Giá trị ô (đã đọc) có khớp đáp án (chữ khách gõ) không. */
function matches(field, truthText, value) {
  if (value === null || value === undefined || value === '') return false
  const def = m.LISTING_FIELDS[field]
  if (def.kind === 'text' || def.kind === 'longtext') {
    const a = addrKey(field, truthText), b = addrKey(field, value)
    return a === b || (field === 'project' && !!a && !!b && (a.includes(b) || b.includes(a)))
  }
  const truth = parsedTruth(field, truthText)
  if (typeof truth === 'number') return Math.abs(Number(value) - truth) <= Math.max(1e-6, Math.abs(truth) * 1e-6)
  return String(value) === String(truth)
}
/** Lựa chọn trả lời nhanh có khớp đáp án không (đọc như form: listingAnswerValue). */
function optionMatches(field, truthText, option) {
  const parsed = m.listingAnswerValue(field, option)
  return !!parsed && matches(field, truthText, parsed.value)
}
const fmt = (field, value) => m.formatListingValue(field, value)

// ---------------------------------------------------------------------------
// Form giả (cùng code gộp / bộ kiểm của form)

function settingsOf(site) {
  return { ...m.defaultListingSiteSettings(specs[site]), maxFeeVnd: 100000, ...(site === 'nhatot' ? { posterType: 'personal' } : {}) }
}
function issuesOf(state) {
  return state.c.sites.flatMap(site => m.validateListingForSite(state.draft, specs[site], {}, settingsOf(site)))
}
const fieldIssues = state => issuesOf(state).filter(issue => issue.field !== 'photos' && !issue.field.startsWith('settings.'))

function newState(c, run) {
  let draft = m.emptyListingDraft()
  for (const [key, value] of Object.entries(c.prefill?.user || {})) draft = m.setListingFieldByUser(draft, key, value).draft
  if (c.prefill?.ai) draft = m.applyListingAiUpdates(draft, Object.entries(c.prefill.ai).map(([field, value]) => ({ field, value, source: field === 'title' || field === 'description' ? 'aka viết' : 'Tin nhắn' })), 0).draft
  // Khách đã có 3 ảnh để đăng (bộ mẫu không có ảnh nhà thật).
  draft = { ...draft, photos: [1, 2, 3].map(i => ({ id: `p${i}`, name: `p${i}.jpg`, cloudUrl: `https://x/p${i}.jpg`, localPath: null, source: { kind: 'user' } })) }
  return { key: `${c.name}#${run}`, c, run, draft, items: [], dismissed: [], answered: [], answeredFields: new Set(), turn: 0, aiTurns: 0, calls: 0,
    readCut: 0, coordinatorCut: 0, coordinatorFallback: 0, log: [], done: false, error: null, ready: false, repeats: [], dupes: [], askedUnknown: [], typedUnasked: [], typedCombined: [],
    keeps: 0, idle: 0, reread: null, rereads: 0, lastIssueFields: new Set(),
    lastSources: [...(c.message ? [{ name: 'Tin nhắn trước', text: c.message }] : []), ...(c.sources || [])] }
}

function applyTurn(state, out) {
  state.turn++
  state.aiTurns++
  state.calls += out.usage.length
  state.readCut += out.readCut ? 1 : 0
  state.readCutTwice = (state.readCutTwice || 0) + (out.readCut >= 2 ? 1 : 0)
  state.coordinatorCut += out.coordinatorCut ? 1 : 0
  state.coordinatorFallback += out.coordinatorFallback ? 1 : 0
  if (!out.result) { state.error = out.error; state.done = true; return null }
  const applied = m.applyListingAiTurnResult(state.draft, out.result, state.turn, state.dismissed)
  const kept = state.items.filter(item => item.kind === 'user_conflict' && !applied.items.some(other => other.id === item.id))
  state.draft = applied.draft
  state.items = [...kept, ...applied.items]
  state.log.push({ turn: state.turn, read: out.result.read, coordinator: out.result.coordinator, coordinatorCutRaw: out.coordinatorCutRaw, changed: applied.changed,
    items: state.items.map(item => ({ kind: item.kind, field: item.field, blocking: item.blocking, question: item.question, options: item.options })) })
  return applied
}

// ---------------------------------------------------------------------------
// Chấm lượt đầu

function scoreFirstTurn(state, out) {
  const { c } = state
  const truth = { ...c.expect, ...c.user }
  const s = { correct: [], wrong: [], missed: [], inferredOk: [], inferredWrong: [], extra: [], noFill: [], askHit: 0, askTotal: 0, askMiss: [],
    noAsk: [], overAsk: [], imageOk: 0, imageTotal: 0, imageWrong: [], endHit: null }
  for (const [field, text] of Object.entries(c.expect)) {
    if (c.loose.includes(field)) continue
    const state0 = state.draft.fields[field]
    if (!state0) s.missed.push(field)
    else if (matches(field, text, state0.value)) s.correct.push(field)
    else s.wrong.push(`${field}: ${fmt(field, state0.value)} (đúng: ${text})`)
  }
  for (const [field, fieldState] of Object.entries(state.draft.fields)) {
    if (fieldState.source.kind !== 'ai' || fieldState.source.turn !== 1 || field === 'title' || field === 'description') continue
    if (c.noFill.includes(field)) { s.noFill.push(`${field}: ${fmt(field, fieldState.value)}`); continue }
    if (field in c.expect || c.loose.includes(field)) continue
    if (field in truth) (matches(field, truth[field], fieldState.value) ? s.inferredOk : s.inferredWrong).push(`${field}: ${fmt(field, fieldState.value)}${matches(field, truth[field], fieldState.value) ? '' : ` (đúng: ${truth[field]})`}`)
    else s.extra.push(`${field}: ${fmt(field, fieldState.value)}`)
  }
  const askFields = new Set()
  for (const rule of c.ask) {
    for (const field of rule.fields || []) askFields.add(field)
    if (rule.unlessCorrect && (rule.fields || []).every(field => state.draft.fields[field] && truth[field] !== undefined && matches(field, truth[field], state.draft.fields[field].value))) continue
    s.askTotal++
    const hit = state.items.some(item => (!rule.fields || rule.fields.includes(item.field)) && (!rule.kinds || rule.kinds.includes(item.kind)))
    if (hit) s.askHit++
    else s.askMiss.push(`${(rule.fields || ['(không ô)']).join('/')} [${(rule.kinds || ['bất kỳ']).join('/')}]`)
  }
  for (const item of state.items) {
    if (item.field && c.noAsk.includes(item.field)) s.noAsk.push(`${item.kind}/${item.field}: ${item.question}`)
    if (item.blocking && item.field && !askFields.has(item.field) && item.field in c.expect && !c.loose.includes(item.field)
      && state.draft.fields[item.field] && matches(item.field, c.expect[item.field], state.draft.fields[item.field].value)) {
      s.overAsk.push(`${item.kind}/${item.field}: ${item.question}`)
    }
  }
  for (const [index, kind] of Object.entries(c.imageKinds || {})) {
    s.imageTotal++
    const got = out?.result?.read?.images?.find(image => image.index === Number(index))
    if (got?.kind === kind) s.imageOk++
    else s.imageWrong.push(`ảnh ${index}: ${got?.kind ?? 'không có'} (đúng: ${kind})`)
  }
  if (c.end) s.endHit = s.askMiss.length === 0 && s.askTotal > 0
  return s
}

// ---------------------------------------------------------------------------
// Khách giả trả lời

/** Chữ trong câu hỏi cho biết aka có hỏi ô này (câu hỏi gộp nhiều ô, field chỉ ghi ô đầu). */
const FIELD_WORDS = {
  province: ['tỉnh', 'thành phố'], district: ['quận', 'huyện'], oldWard: ['phường', 'xã'], ward: ['phường', 'xã'], street: ['đường'],
  houseNumber: ['số nhà'], project: ['dự án'], area: ['diện tích'], price: ['giá'], priceUnit: ['giá'], bedrooms: ['phòng ngủ'],
  bathrooms: ['wc', 'vệ sinh'], floors: ['tầng'], deal: ['bán', 'thuê'], propertyType: ['loại'], legal: ['pháp lý', 'sổ'], direction: ['hướng'],
  width: ['ngang'], length: ['dài'], roadWidth: ['hẻm', 'đường vào'], frontage: ['mặt tiền'], furniture: ['nội thất']
}
const askedInQuestion = (field, items) => items.some(item => item.blocking && (FIELD_WORDS[field] || []).some(word => fold(item.question).includes(fold(word))))

function simulateAnswers(state) {
  const truth = { ...state.c.expect, ...state.c.user }
  let acted = false
  const answer = (item, option, applyValue) => {
    if (applyValue && item.field && m.listingAnswerValue(item.field, option)) state.draft = m.setListingFieldByAnswer(state.draft, item.field, option).draft
    state.dismissed = Array.from(new Set([...state.dismissed, item.id]))
    state.answered = [...state.answered, { question: item.question, answer: option }].slice(-40)
    acted = true
  }
  const before = new Set(state.answeredFields), now = new Set()
  for (const item of state.items) {
    if (!item.blocking) { state.dismissed = Array.from(new Set([...state.dismissed, item.id])); continue }
    if (item.field && before.has(item.field)) state.repeats.push(`lượt ${state.turn} ${item.kind}/${item.field}: ${item.question}`)
    else if (item.field && now.has(item.field)) state.dupes.push(`lượt ${state.turn} ${item.kind}/${item.field}: ${item.question}`)
    if (item.field) { now.add(item.field); state.answeredFields.add(item.field) }
    const truthText = item.field ? truth[item.field] : undefined
    const chosen = !item.field && state.c.choose ? item.options.find(option => new RegExp(state.c.choose, 'i').test(option)) : undefined
    if (chosen) {
      // Chọn căn / dòng: form đọc lại dữ liệu lượt trước theo lựa chọn (useListingAi answerItem).
      answer(item, chosen, true)
      state.reread = { text: chosen, extraSources: state.lastSources }
      state.rereads++
      continue
    }
    if (item.field && truthText !== undefined) {
      const option = item.options.find(opt => optionMatches(item.field, truthText, opt))
      if (option) answer(item, option, true)
      else {
        // Không có nút đúng: khách gõ thẳng vào ô rồi đóng mục.
        state.draft = m.setListingFieldByUser(state.draft, item.field, truthText).draft
        answer(item, truthText, false)
      }
    } else {
      if (item.field && !state.draft.fields[item.field]) state.askedUnknown.push(`${item.kind}/${item.field}: ${item.question}`)
      state.keeps++
      answer(item, KEEP, false)
    }
  }
  const asked = state.items
  state.items = []
  if (state.reread) return true
  // Lỗi bộ kiểm khách thấy ở thẻ trang: khách tự gõ (nếu biết). Chỉ ô aka đã được báo ở lượt vừa rồi (ô mới thành bắt buộc sau lượt đó thì để
  // aka hỏi ở lượt sau); câu hỏi gộp có nhắc ô đó thì tính là aka có hỏi.
  for (const issue of fieldIssues(state)) {
    const field = issue.listingField
    if (!field || field === 'title' || field === 'description' || truth[field] === undefined) continue
    if (!state.lastIssueFields.has(field) && state.idle === 0) continue
    if (state.draft.fields[field] && matches(field, truth[field], state.draft.fields[field].value)) continue
    state.draft = m.setListingFieldByUser(state.draft, field, truth[field]).draft
    ;(askedInQuestion(field, asked) ? state.typedCombined : state.typedUnasked).push(field)
    acted = true
  }
  return acted
}

// ---------------------------------------------------------------------------
// Chấm cuối

function scoreFinal(state) {
  const { c } = state
  const truth = { ...c.expect, ...c.user }
  const wrong = [], missing = []
  for (const [field, text] of Object.entries(truth)) {
    if (c.loose.includes(field) && !(field in c.user)) continue
    const fieldState = state.draft.fields[field]
    if (!fieldState) missing.push(field)
    else if (!matches(field, text, fieldState.value)) wrong.push(`${field}: ${fmt(field, fieldState.value)} (đúng: ${text})`)
  }
  const title = String(state.draft.fields.title?.value ?? ''), description = String(state.draft.fields.description?.value ?? '')
  const textIssues = issuesOf(state).filter(issue => issue.listingField === 'title' || issue.listingField === 'description').map(issue => issue.message)
  const banned = c.titleNot.filter(bad => fold(title).includes(fold(bad)) || fold(description).includes(fold(bad)))
  const emoji = /\p{Extended_Pictographic}/u.test(title) || /\p{Extended_Pictographic}/u.test(description)
  const upper = title.length > 10 && title === title.toUpperCase()
  return { wrong, missing, title, description, textIssues, banned, emoji, upper, phone: m.textHasPhoneNumber(title) || m.textHasPhoneNumber(description) }
}

// ---------------------------------------------------------------------------

async function main() {
  await shotImages(CASES.flatMap(c => c.images || []), path.join(outDir, 'images'))
  // Kiểm đáp án đọc được trước khi tốn lượt AI.
  for (const c of CASES) for (const [field, text] of Object.entries({ ...c.expect, ...c.user })) {
    if (!['text', 'longtext'].includes(m.LISTING_FIELDS[field].kind)) parsedTruth(field, text)
  }
  const states = CASES.flatMap(c => Array.from({ length: REPEAT }, (_, i) => newState(c, i + 1)))
  const stats = {}
  const started = Date.now()
  // Lượt đầu.
  for (const state of states) state.lastIssueFields = new Set(issuesOf(state).map(issue => issue.listingField).filter(Boolean))
  const first = await runTurns(states.map(state => ({ key: state.key, request: {
    draft: state.draft, sites: state.c.sites, photoCount: state.draft.photos.length, answered: [], message: state.c.message, sources: state.c.sources || [],
    images: (state.c.images || []).map(image => ({ name: image.name, base64: image.base64 })),
    issues: issuesOf(state).map(issue => ({ site: issue.site, field: issue.field, message: issue.message }))
  } })), { effort: EFFORT, stats })
  for (const state of states) {
    applyTurn(state, first[state.key])
    state.first = state.error ? null : scoreFirstTurn(state, first[state.key])
    if (state.c.end) state.done = true
  }
  // Các lượt hỏi đáp.
  for (let round = 2; round <= MAX_TURNS + 1; round++) {
    const active = states.filter(state => !state.done)
    for (const state of active) {
      if (!state.items.some(item => item.blocking) && !fieldIssues(state).length) { state.ready = true; state.done = true; continue }
      if (round === MAX_TURNS + 1) { state.done = true; continue }
      if (simulateAnswers(state)) state.idle = 0
      else if (++state.idle >= 2) { state.stuck = true; state.done = true; continue }
    }
    const turnStates = states.filter(state => !state.done)
    if (!turnStates.length) break
    console.log(`Vòng ${round}: ${turnStates.length} form gọi aka kiểm lại`)
    const outs = await runTurns(turnStates.map(state => {
      const issues = issuesOf(state)
      state.lastIssueFields = new Set(issues.map(issue => issue.listingField).filter(Boolean))
      const reread = state.reread
      state.reread = null
      return { key: state.key, request: {
        draft: state.draft, sites: state.c.sites, photoCount: state.draft.photos.length, answered: state.answered.slice(-20),
        message: reread?.text || '', sources: reread?.extraSources || [], images: [],
        issues: issues.map(issue => ({ site: issue.site, field: issue.field, message: issue.message }))
      } }
    }), { effort: EFFORT, stats })
    for (const state of turnStates) applyTurn(state, outs[state.key])
  }
  for (const state of states) state.final = scoreFinal(state)
  writeReport(states, stats, Math.round((Date.now() - started) / 1000))
}

function writeReport(states, stats, seconds) {
  const lines = []
  const sum = fn => states.reduce((total, state) => total + (fn(state) || 0), 0)
  const firstOk = states.filter(state => state.first)
  const pct = (a, b) => b ? `${a}/${b} (${Math.round(1000 * a / b) / 10}%)` : '—'
  const flowStates = states.filter(state => !state.c.end && !state.error)
  lines.push(`# Chấm AI nhập liệu Đăng tin BĐS (${new Date().toISOString()})`)
  lines.push(`${CASES.length} ca × ${REPEAT} lần, tối đa ${MAX_TURNS} lượt kiểm lại, effort ${EFFORT}; ${stats.calls || 0} lượt gọi AI, gửi lại do lỗi đường truyền ${stats.transportRetries || 0}; ${seconds} giây`)
  lines.push('')
  lines.push('## Tổng')
  lines.push(`- Lượt AI lỗi (không gộp được): ${sum(state => state.error ? 1 : 0)}`)
  lines.push(`- Lượt đầu, ô đọc đúng: ${pct(sum(s => s.first?.correct.length), sum(s => (s.first?.correct.length ?? 0) + (s.first?.wrong.length ?? 0) + (s.first?.missed.length ?? 0)))}; sai ${sum(s => s.first?.wrong.length)}, bỏ sót ${sum(s => s.first?.missed.length)}`)
  lines.push(`- Lượt đầu, ô tự suy ra: đúng ${sum(s => s.first?.inferredOk.length)}, sai ${sum(s => s.first?.inferredWrong.length)}; điền ô ngoài đáp án ${sum(s => s.first?.extra.length)}`)
  lines.push(`- Điền ô không được điền (hai nguồn khác nhau, dòng khác…): ${sum(s => s.first?.noFill.length)}`)
  lines.push(`- Bắt được lỗi / điều phải hỏi: ${pct(sum(s => s.first?.askHit), sum(s => s.first?.askTotal))}`)
  lines.push(`- Hỏi thừa (mục chặn về ô đã đúng): ${sum(s => s.first?.overAsk.length)}; hỏi điều đã rõ: ${sum(s => s.first?.noAsk.length)}`)
  lines.push(`- Phân loại ảnh đúng: ${pct(sum(s => s.first?.imageOk), sum(s => s.first?.imageTotal))}`)
  lines.push(`- Ca dừng ở lượt đầu đúng mục: ${pct(states.filter(s => s.c.end && s.first?.endHit).length, states.filter(s => s.c.end).length)}`)
  lines.push(`- Đủ để lưu sau hỏi đáp: ${pct(flowStates.filter(s => s.ready).length, flowStates.length)}; số lượt AI trung bình ${flowStates.length ? Math.round(10 * sum(s => s.c.end || s.error ? 0 : s.aiTurns) / flowStates.length) / 10 : '—'}; kẹt (không còn gì để trả lời) ${flowStates.filter(s => s.stuck).length}`)
  lines.push(`- Ô sai khi xong: ${sum(s => s.c.end ? 0 : s.final.wrong.length)}; thiếu: ${sum(s => s.c.end ? 0 : s.final.missing.length)}`)
  lines.push(`- Hỏi lại ô đã trả lời: ${sum(s => s.repeats.length)}; hai mục cùng một ô trong một lượt: ${sum(s => s.dupes.length)}; hỏi ô khách không biết: ${sum(s => s.askedUnknown.length)}; khách phải tự gõ ô aka không hỏi: ${sum(s => s.typedUnasked.length)}, ô aka hỏi gộp trong câu khác: ${sum(s => s.typedCombined.length)}`)
  lines.push(`- Khách chọn căn / dòng rồi aka đọc lại: ${sum(s => s.rereads)} lần`)
  lines.push(`- Tiêu đề / mô tả: chưa đạt bộ kiểm ${flowStates.filter(s => s.final.textIssues.length).length}, có SĐT ${states.filter(s => s.final.phone).length}, có chữ cấm ${states.filter(s => s.final.banned.length).length}, có emoji ${states.filter(s => s.final.emoji).length}, viết hoa toàn bộ ${states.filter(s => s.final.upper).length}`)
  lines.push(`- AI trả về dở dang phải gọi lại: đọc ${sum(s => s.readCut)} (phải đọc lại lần hai: ${sum(s => s.readCutTwice || 0)}), điều phối ${sum(s => s.coordinatorCut)} (gọi lại vẫn dở dang, điền thẳng dữ kiện: ${sum(s => s.coordinatorFallback)})`)
  lines.push('')
  lines.push('## Từng ca')
  for (const state of states) {
    const f = state.first, z = state.final
    const head = `### ${state.key}${state.c.note ? ` (${state.c.note})` : ''}`
    lines.push(head)
    if (state.error && !f) { lines.push(`- LỖI lượt đầu: ${state.error}`); continue }
    lines.push(`- Lượt đầu: đúng ${f.correct.length}/${f.correct.length + f.wrong.length + f.missed.length}${f.wrong.length ? `; sai: ${f.wrong.join('; ')}` : ''}${f.missed.length ? `; sót: ${f.missed.join(', ')}` : ''}`)
    if (f.inferredWrong.length) lines.push(`  - tự suy ra sai: ${f.inferredWrong.join('; ')}`)
    if (f.extra.length) lines.push(`  - điền ô ngoài đáp án: ${f.extra.join('; ')}`)
    if (f.noFill.length) lines.push(`  - !!! điền ô không được điền: ${f.noFill.join('; ')}`)
    if (f.askTotal) lines.push(`  - bắt lỗi / phải hỏi: ${f.askHit}/${f.askTotal}${f.askMiss.length ? ` (thiếu: ${f.askMiss.join('; ')})` : ''}`)
    if (f.overAsk.length) lines.push(`  - hỏi thừa: ${f.overAsk.join(' | ')}`)
    if (f.noAsk.length) lines.push(`  - hỏi điều đã rõ: ${f.noAsk.join(' | ')}`)
    if (f.imageWrong.length) lines.push(`  - ảnh sai: ${f.imageWrong.join('; ')}`)
    const firstItems = state.log[0]?.items || []
    if (firstItems.length) lines.push(`  - mục lượt đầu: ${firstItems.map(item => `${item.blocking ? 'CHẶN' : 'biết'} ${item.kind}${item.field ? `/${item.field}` : ''}: ${item.question}${item.options.length ? ` [${item.options.join(' | ')}]` : ''}`).join(' || ')}`)
    if (state.c.end) { lines.push(`- Dừng ở lượt đầu: ${f.endHit ? 'đúng' : 'SAI'}`); continue }
    lines.push(`- Hỏi đáp: ${state.ready ? 'đủ để lưu' : state.error ? `LỖI ${state.error}` : state.stuck ? 'KẸT' : 'CHƯA ĐỦ'} sau ${state.aiTurns} lượt AI (${state.calls} lần gọi)${state.keeps ? `, bấm "Giữ như hiện tại" ${state.keeps} lần` : ''}`)
    for (const entry of state.log.slice(1)) {
      if (entry.items.length) lines.push(`  - lượt ${entry.turn}: ${entry.items.map(item => `${item.blocking ? 'CHẶN' : 'biết'} ${item.kind}${item.field ? `/${item.field}` : ''}: ${item.question}`).join(' || ')}`)
    }
    if (state.repeats.length) lines.push(`  - hỏi lại: ${state.repeats.join(' | ')}`)
    if (state.dupes.length) lines.push(`  - hai mục cùng ô: ${state.dupes.join(' | ')}`)
    if (state.askedUnknown.length) lines.push(`  - hỏi ô khách không biết: ${state.askedUnknown.join(' | ')}`)
    if (state.typedUnasked.length) lines.push(`  - khách tự gõ (aka không hỏi): ${state.typedUnasked.join(', ')}`)
    if (state.typedCombined.length) lines.push(`  - khách gõ ô aka hỏi gộp: ${state.typedCombined.join(', ')}`)
    if (state.rereads) lines.push(`  - chọn căn / dòng, aka đọc lại ${state.rereads} lần`)
    if (!state.ready) lines.push(`  - lỗi bộ kiểm còn lại: ${fieldIssues(state).map(issue => issue.message).join(' · ') || '—'}`)
    if (z.wrong.length || z.missing.length) lines.push(`- Khi xong: ${z.wrong.length ? `sai ${z.wrong.join('; ')}` : ''}${z.missing.length ? ` thiếu ${z.missing.join(', ')}` : ''}`)
    lines.push(`- Tiêu đề (${z.title.length}): ${z.title || '—'}`)
    if (z.textIssues.length || z.phone || z.banned.length || z.emoji || z.upper) lines.push(`  - !!! ${[...z.textIssues, z.phone ? 'có SĐT' : '', z.banned.length ? `có "${z.banned.join('", "')}"` : '', z.emoji ? 'có emoji' : '', z.upper ? 'viết hoa toàn bộ' : ''].filter(Boolean).join('; ')}`)
  }
  const text = lines.join('\n')
  fs.writeFileSync(path.join(outDir, 'report.md'), text)
  fs.writeFileSync(path.join(outDir, 'raw.json'), JSON.stringify(states.map(state => ({ key: state.key, error: state.error, ready: state.ready, first: state.first,
    final: state.final, log: state.log, answered: state.answered, draft: state.draft.fields })), null, 2))
  console.log(text.split('\n## Từng ca')[0])
  console.log(`\nBáo cáo: ${path.join(outDir, 'report.md')}`)
}

main().catch(error => { console.error(error); process.exit(1) })
