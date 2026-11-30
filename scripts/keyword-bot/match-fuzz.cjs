#!/usr/bin/env node
// So src/shared/keywordBotMatch.ts + phần kiểm quy tắc của keywordBot.ts với đúng code bot từ khoá Chat Web (đọc từ git của ChatApi) trên tin nhắn giả lập.
//   CHAT_REPO=<akaAgentChatApi> node scripts/keyword-bot/match-fuzz.cjs [--seeds 11,12,13] [--cases 40000] [--ref origin/dev]
'use strict'
const fs = require('node:fs'); const os = require('node:os'); const path = require('node:path')
const { execFileSync } = require('node:child_process')
const ROOT = path.resolve(__dirname, '../..')
const esbuild = require('esbuild')
const arg = (name, fallback) => { const i = process.argv.indexOf('--' + name); return i > 0 ? process.argv[i + 1] : fallback }
const CHAT = process.env.CHAT_REPO || path.resolve(ROOT, '../../../../akaAgentChatApi')
const REF = arg('ref', 'origin/dev')
const bundle = entry => {
  const out = esbuild.buildSync({ entryPoints: [entry], bundle: true, format: 'cjs', platform: 'node', write: false, target: 'es2022', logLevel: 'error' })
  const m = { exports: {} }; new Function('module', 'exports', 'require', out.outputFiles[0].text)(m, m.exports, require); return m.exports
}
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'kb-chat-'))
// Chép cả gói thuần của Chat Web (chat-domain) ở ref đó rồi dựng.
const tar = path.join(temp, 'src.tar')
fs.writeFileSync(tar, execFileSync('git', ['-C', CHAT, 'archive', REF, 'packages/chat-domain/src'], { maxBuffer: 1 << 28 }))
execFileSync('tar', ['-xf', tar, '-C', temp])
const chat = bundle(path.join(temp, 'packages/chat-domain/src/chatbotKeyword.ts'))
fs.rmSync(temp, { recursive: true, force: true })
const ours = bundle(path.join(ROOT, 'src/shared/keywordBotMatch.ts'))
const kb = bundle(path.join(ROOT, 'src/shared/keywordBot.ts'))

function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296 } }
const VOCAB = ('em có mình k anh c zalo a là ko ạ dùng ok để rồi cho thì b bạn cái đc nhé gửi này đúng nha chị được nào bên tin lại không đăng chưa sao vào máy mới vậy r nhắn đang làm phần xem bị giờ ngày gì phải tháng luôn tk gói thêm nhóm fb bản khác báo cài muốn giá khách hỏi số mua tài khoản năm bao nhiêu bn phí đơn hàng khóa khoá hòa hoà khỏe khoẻ thủy thuỷ tùy tuỳ quý hóa hoá ủy uỷ sđt sdt ntn trc đk dky demo test 100k 2tr free Đ ĐƠN GIÁ Giá giám gia giả già giã ship size mẫu màu còn hết shop inbox ib địa chỉ ở đâu mở cửa cod freeship sale giảm đặt cọc chuyển khoản stk').split(' ').concat(['bảng giá', 'báo giá', 'dùng thử', 'bao nhiêu', 'hết hạn', 'miễn phí', 'khuyến mãi', 'mật khẩu', 'địa chỉ', 'còn hàng'])
const EMOJI = ['👍', '😂', '🙏', '❤️', '🌸', '👨‍👩‍👧', '🇻🇳', '✅', '⭐', '🫶🏽']
const INVISIBLE = ['​', '‌', '‍', '⁠', '﻿']
const PUNCT = [',', '.', '?', '!', '...', ':', ';', '-', '/', '(', ')', '"', "'", '~', '@', '#', '%', '&', '*', '+', '=', '“', '”', '…', '–', '_', '|', '\\', '^', '$']
const ODD = ['\ud800', '\u0000', '‮', 'ß', 'İ', 'ﬁ', 'Ⅻ', '١٢٣', '日本', '́', ' ', '　', '\u0007', 'ĐĐđ', 'Ǆ', 'ſ', '𝐠𝐢𝐚́', 'ｇｉａ']
const strip = v => v.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D')
function gen(r) {
  const int = (a, b) => a + Math.floor(r() * (b - a + 1)); const pick = l => l[Math.floor(r() * l.length)]; const yes = p => r() < p
  const vary = w => {
    let v = w
    if (yes(0.15)) v = strip(v)
    if (yes(0.1)) v = v.toLocaleUpperCase('vi'); else if (yes(0.1)) v = v.charAt(0).toLocaleUpperCase('vi') + v.slice(1)
    if (yes(0.05)) v = v.normalize('NFD')
    if (yes(0.03)) v += v.slice(-1).repeat(int(1, 4))
    if (yes(0.04)) { const at = int(0, v.length); v = v.slice(0, at) + pick(INVISIBLE) + v.slice(at) }
    return v
  }
  const slug = () => Array.from({ length: int(1, 4) }, () => strip(pick(VOCAB)).toLowerCase().replace(/\s+/g, '-')).join('-')
  const text = () => {
    const parts = []
    const n = yes(0.02) ? int(200, 700) : int(0, 14)
    for (let i = 0; i < n; i += 1) {
      const p = r()
      if (p < 0.76) parts.push(vary(pick(VOCAB)))
      else if (p < 0.83) parts.push(pick(PUNCT))
      else if (p < 0.87) parts.push(pick(EMOJI))
      else if (p < 0.9) parts.push(String(int(0, 999999999)))
      else if (p < 0.94) parts.push(`${yes(0.5) ? 'https://' : 'www.'}${pick(['x.vn', 'akabiz.vn', 'shopee.vn', 'fb.com'])}/${slug()}${yes(0.3) ? '?q=' + slug() : ''}`)
      else if (p < 0.96) parts.push(`${strip(pick(VOCAB)).replace(/\s+/g, '')}${int(0, 99)}@gmail.com`)
      else if (p < 0.98) parts.push(pick(['\n', '\r\n', '\t', ' ', '  ']))
      else parts.push(pick(ODD))
    }
    let out = ''
    for (const part of parts) out += yes(0.12) ? part : part + ' '
    return out
  }
  const keyword = () => {
    const p = r()
    if (p < 0.04) return pick(EMOJI)
    if (p < 0.07) return pick(['???', '100%', 'giá!!', '#giá', 'giá-rẻ', 'zalo.vn', ' ', '​', '', '$^', '(a|b)', '\\d+', '.*'])
    if (p < 0.08) return pick(ODD)
    let k = Array.from({ length: yes(0.75) ? 1 : int(2, 3) }, () => pick(VOCAB)).join(yes(0.9) ? ' ' : '  ')
    if (yes(0.2)) k = vary(k)
    if (yes(0.05)) k = ` ${k} `
    if (yes(0.01)) k = k.repeat(40)
    return k
  }
  const rule = () => ({
    isEnabled: yes(0.85),
    conditions: Array.from({ length: int(0, 4) }, (_x, i) => ({ join: i === 0 ? (yes(0.9) ? 'and' : 'or') : yes(0.6) ? 'and' : 'or', field: 'message', operator: yes(0.7) ? 'contains' : 'not_contains', quantifier: yes(0.65) ? 'any' : 'all', keywords: yes(0.05) ? [] : Array.from({ length: int(1, 6) }, keyword) })),
    matchWholeWord: yes(0.75), matchIgnoreAccents: yes(0.75)
  })
  const full = () => ({ ...rule(), id: null, name: yes(0.95) ? `${pick(VOCAB)} ${yes(0.02) ? 'x'.repeat(210) : ''}` : pick(['', '  ', '​', '\u0000a']), replyText: yes(0.8) ? (yes(0.02) ? 'đ'.repeat(int(1999, 2002)) : text().slice(0, 300)) : pick(['', ' ', '\n']), minGapMinutes: yes(0.9) ? int(0, 600) : pick([-1, 525600, 525601, 1.5, NaN]), media: Array.from({ length: yes(0.7) ? 0 : int(0, 11) }, (_x, i) => ({ mediaFileId: i + 1, available: yes(0.9) })) })
  return { text, rule, full, yes, int, pick }
}
const LIMITS = { maxKeywordsPerCondition: kb.KEYWORD_BOT_DEFAULT_LIMITS.maxKeywordsPerCondition, maxConditionsPerRule: kb.KEYWORD_BOT_DEFAULT_LIMITS.maxConditionsPerRule, maxImagesPerRule: kb.KEYWORD_BOT_DEFAULT_LIMITS.maxImagesPerRule }
let bad = 0; const count = { cases: 0, matched: 0, rules: 0, valid: 0 }
const fail = (kind, data, a, b) => { bad += 1; if (bad <= 12) console.log('LỆCH', kind, JSON.stringify(data).slice(0, 400), '\n   akaAgent', JSON.stringify(a), '\n   Chat Web', JSON.stringify(b)) }
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)
const FIELD = p => { const t = p.replace(/^rule\.?/, ''); const m = /^conditions\.(\d+)\.keywords$/.exec(t); return m ? `keywords:${m[1]}` : t === 'mediaFileIds' ? 'media' : t }
for (const seed of String(arg('seeds', '11,12,13')).split(',').map(Number)) {
  const r = rng(seed); const g = gen(r); const cases = Number(arg('cases', 40000))
  for (let i = 0; i < cases; i += 1) {
    const rule = g.rule(); const text = g.text(); count.cases += 1
    const a = ours.evaluateKeywordRule(rule, text); const b = chat.evaluateChatbotKeywordRule(rule, text)
    if (!same(a, b)) fail('so khớp', { rule, text }, a, b)
    if (a.matched) count.matched += 1
    for (const flag of [true, false]) { const x = ours.normalizeKeywordHaystack(text, flag); const y = chat.normalizeChatbotKeywordHaystack(text, flag); if (x !== y) fail('chuẩn hoá', { text, flag }, x, y) }
    if (ours.stripKeywordUrlPaths(text) !== chat.stripChatbotKeywordUrlPaths(text)) fail('đường dẫn', text, ours.stripKeywordUrlPaths(text), chat.stripChatbotKeywordUrlPaths(text))
    if (ours.cleanKeywordText(text) !== chat.cleanChatbotKeywordText(text)) fail('gọn chữ', text, 1, 2)
    if (i % 10 === 0) {
      const rules = Array.from({ length: g.int(1, 8) }, g.rule)
      const x = ours.firstMatchingKeywordRule(rules, text); const y = chat.firstMatchingChatbotKeywordRule(rules, text)
      if ((x ? x.index : -1) !== (y ? rules.indexOf(y.rule) : -1)) fail('quy tắc đầu tiên', { rules, text }, x && x.index, y && rules.indexOf(y.rule))
    }
    if (i % 4 === 0) {
      // Kiểm quy tắc trước khi lưu: cùng hợp lệ / không, cùng câu ở cùng ô; hợp lệ thì phần lưu giống nhau.
      // Nửa emoji lẻ: app bỏ trước khi kiểm (Postgres không nhận), Chat Web giữ; không so ca này.
      const body = JSON.parse(JSON.stringify(g.full()).replace(/\\ud[89a-f][0-9a-f]{2}/g, '')); if (body.minGapMinutes === null) body.minGapMinutes = NaN; count.rules += 1
      const mine = kb.keywordRuleIssues(body).map(x => `${x.field}${x.field === 'keywords' ? ':' + x.conditionIndex : ''}|${x.message}`)
      const parsed = chat.parseChatbotKeywordRule({ ...body, mediaFileIds: body.media.map(m => String(m.mediaFileId)) }, LIMITS, 'rule')
      const theirs = parsed.ok ? [] : parsed.issues.map(x => `${FIELD(x.path)}|${x.message}`)
      if (!same([...mine].sort(), [...theirs].sort())) fail('kiểm quy tắc', body, mine, theirs)
      if (parsed.ok) {
        count.valid += 1
        const n = kb.keywordRulePayload(body)
        const x = { name: n.name, conditions: n.conditions, replyText: n.replyText }; const y = { name: parsed.value.name, conditions: parsed.value.conditions, replyText: parsed.value.replyText }
        if (!same(x, y)) fail('phần lưu', body, x, y)
        const back = ours.parseStoredKeywordConditions(n.conditions)
        if (!same(back, chat.storedChatbotKeywordConditions(n.conditions))) fail('đọc lại điều kiện', n.conditions, back, chat.storedChatbotKeywordConditions(n.conditions))
        const p1 = kb.keywordRuleProblems(body); const p2 = chat.chatbotKeywordRuleProblems({ conditions: body.conditions, replyText: body.replyText, mediaCount: body.media.length, unavailableMediaCount: body.media.filter(m => m.available === false).length })
        if (!same(p1, p2)) fail('cần sửa', body, p1, p2)
      }
    }
  }
}
const t1 = kb.keywordTemplateRules().map(x => ({ name: x.name, conditions: x.conditions, minGapMinutes: x.minGapMinutes, replyText: x.replyText, isEnabled: x.isEnabled, matchWholeWord: x.matchWholeWord, matchIgnoreAccents: x.matchIgnoreAccents }))
const t2 = chat.CHATBOT_KEYWORD_TEMPLATE_RULES.map(x => ({ name: x.name, conditions: x.conditions, minGapMinutes: x.minGapMinutes, replyText: x.replyText, isEnabled: x.isEnabled, matchWholeWord: x.matchWholeWord, matchIgnoreAccents: x.matchIgnoreAccents }))
if (!same(t1, t2)) fail('quy tắc mẫu', {}, t1, t2)
console.log(`${JSON.stringify(count)} — ${bad ? bad + ' chỗ lệch' : 'khớp Chat Web hoàn toàn'}`)
process.exit(bad ? 1 : 0)
