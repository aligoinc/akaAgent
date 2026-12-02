#!/usr/bin/env node
// RPC V692 trên PG17 với dữ liệu giả lập sai: payload rác, mã của nhân viên khác, quy tắc ngẫu nhiên (so phần kiểm của app với phần kiểm của DB), nhiều kết nối cùng lúc,
// tài khoản chuyển sang nhân viên khác, chữ khách gõ có ký tự lạ.
//   CHAT_REPO=<akaAgentChatApi> LC_ALL=C node scripts/keyword-bot/rpc-fuzz.cjs [--seeds 4] [--calls 4000]
'use strict'
const path = require('node:path')
const esbuild = require('esbuild')
const ROOT = path.resolve(__dirname, '../..')
const { startCluster, requireFrom } = require('../fixtures/campaign-outcome-engine/pg-fixture.cjs')
const { Client, types } = requireFrom('pg')
types.setTypeParser(20, Number)
const { FIXTURE, UP, CLIENT, callRpc } = require('./db-fixture.cjs')
const load = file => { const out = esbuild.buildSync({ entryPoints: [path.join(ROOT, file)], bundle: true, format: 'cjs', platform: 'node', write: false, target: 'es2022', external: ['electron'] }); const m = { exports: {} }; new Function('module', 'exports', 'require', out.outputFiles[0].text)(m, m.exports, require); return m.exports }
const kb = load('src/shared/keywordBot.ts')
const arg = (name, fallback) => { const i = process.argv.indexOf('--' + name); return i > 0 ? Number(process.argv[i + 1]) : fallback }
const PORT = 55697
function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296 } }
const CH = 'facebook_messenger'
const ACTIONS = ['access', 'list', 'account_options', 'create', 'get', 'save', 'save_accounts', 'set_enabled', 'delete', 'log', 'log_detail', 'exclusion_add', 'exclusion_remove', 'exclusions', 'resume', 'runner_config', 'runner_reserve', 'runner_report', 'runner_log']
const KNOWN = new Set(['not_enabled', 'invalid_request', 'bot_not_found', 'bot_limit', 'name_invalid', 'name_taken', 'revision_conflict', 'accounts_conflict', 'update_required', 'rule_invalid', 'media_invalid', 'account_not_found', 'account_required', 'run_not_found', 'exclusion_limit', 'range_invalid'])
const problems = []
const note = (kind, detail) => { const key = kind + '|' + String(detail).slice(0, 160); if (!problems.some(p => p.key === key)) { problems.push({ key }); if (problems.length <= 25) console.log('  HỎNG', kind, String(detail).slice(0, 500)) } }
const COND = (keywords, extra = {}) => ({ join: 'and', field: 'message', operator: 'contains', quantifier: 'any', keywords, ...extra })
const rule = (name, extra = {}) => ({ name, isEnabled: true, conditions: [COND(['giá'])], matchWholeWord: true, matchIgnoreAccents: true, replyText: 'Dạ 100k', minGapMinutes: 0, mediaFileIds: [], ...extra })

async function database(cluster, name) {
  const admin = await cluster.connect(); await admin.query(`CREATE DATABASE ${name}`); await admin.end()
  const open = async () => { const c = new Client({ host: cluster.temp, port: PORT, user: 'postgres', database: name }); await c.connect(); return c }
  const db = await open()
  for (const sql of [FIXTURE.replace(/CREATE ROLE [^;]+;/g, m => `DO $r$ BEGIN ${m} EXCEPTION WHEN duplicate_object THEN NULL; END $r$;`), UP]) await db.query(sql)
  await db.query("UPDATE public.auto_system_settings SET value = '{\"channels\":{\"facebook_messenger\":{\"audience\":\"all\"}}}' WHERE key = 'keyword_bot'")
  return { db, open }
}
const must = async (db, staff, action, payload) => { const v = await callRpc(db, staff, action, payload); if (!v.ok) throw new Error(`${action}: ${JSON.stringify(v)}`); return v.data }
/** Dấu vân tay dữ liệu của một nhân viên (mọi bảng). */
const print = async (db, staff) => (await db.query(`SELECT md5(string_agg(x, '|' ORDER BY x)) AS v FROM (
  SELECT 'b' || b::text AS x FROM public.auto_keyword_bots b WHERE staff_id = $1 UNION ALL SELECT 't' || t::text FROM public.auto_keyword_bot_targets t WHERE staff_id = $1
  UNION ALL SELECT 'r' || r::text FROM public.auto_keyword_bot_rules r JOIN public.auto_keyword_bots b ON b.id = r.bot_id WHERE b.staff_id = $1
  UNION ALL SELECT 'u' || u::text FROM public.auto_keyword_bot_runs u WHERE staff_id = $1
  UNION ALL SELECT 'e' || e::text FROM public.auto_keyword_bot_exclusions e JOIN public.auto_accounts a ON a.id = e.account_id WHERE a.staff_id = $1) q`, [staff])).rows[0].v

async function garbage(cluster, seed) {
  const { db } = await database(cluster, `kb_g${seed}`)
  const r = rng(seed); const pick = l => l[Math.floor(r() * l.length)]; const yes = p => r() < p
  const bots = {}
  for (const [staff, account] of [[4, 135], [5, 200], [6, 300]]) {
    const made = await must(db, staff, 'create', { name: `BIMAT-${staff}`, isEnabled: true, accounts: [{ accountId: account, channel: CH, endpointKey: '', isEnabled: true, waitSeconds: 10 }], rules: [rule(`QUYTAC-${staff}`)] })
    const bot = made.bot; const now = Date.now()
    const res = await must(db, staff, 'runner_reserve', { accountId: account, channel: CH, endpointKey: '', botId: bot.id, botRevision: bot.revision, ruleId: bot.rules[0].id, questionKey: `q${staff}`, conversationKey: `${staff}00001`, customerKey: `${staff}00001`, customerName: `KHACH-${staff}`, questionText: `HOI-${staff}`, questionFirstAt: now, questionLastAt: now, requestKey: `0000000${staff}-0000-4000-8000-000000000001` })
    await must(db, staff, 'exclusion_add', { runId: res.runId })
    bots[staff] = { bot: bot.id, rule: bot.rules[0].id, run: res.runId, token: res.claimToken, account }
  }
  const before5 = await print(db, 5); const before6 = await print(db, 6)
  const ids = Object.values(bots).flatMap(b => [b.bot, b.rule, b.run, b.account])
  const scalar = () => pick([null, true, false, 0, -1, 1, 1.5, 1e15, 99999999999, 2147483648, -2147483649, '', ' ', 'x', '1', '-5', '00000', 'đ'.repeat(300), 'a'.repeat(5000), CH, 'zalo', '2026-11-30', '2026-13-45', 'infinity', '1e9', '🙂', "'; DROP TABLE x;--", '%_\\', ...ids, ...ids, ...ids, Date.now(), Date.now() - 864e5, bots[5].token, bots[4].token])
  const value = depth => { const p = r(); if (depth > 2 || p < 0.6) return scalar(); if (p < 0.8) return Array.from({ length: Math.floor(r() * 4) }, () => value(depth + 1)); return Object.fromEntries(Array.from({ length: Math.floor(r() * 5) }, () => [pick(KEYS), value(depth + 1)])) }
  const KEYS = ['accountId', 'channel', 'endpointKey', 'botId', 'botRevision', 'ruleId', 'runId', 'claimToken', 'status', 'reasonCode', 'steps', 'data', 'pause', 'questionKey', 'conversationKey', 'customerKey', 'customerName', 'questionText', 'questionFirstAt', 'questionLastAt', 'matchedKeywords', 'requestKey', 'runner', 'items', 'name', 'isEnabled', 'accounts', 'rules', 'startFrom', 'kind', 'expectedRevision', 'expected', 'replyWhenStaffAnswered', 'conditions', 'keywords', 'join', 'field', 'operator', 'quantifier', 'replyText', 'minGapMinutes', 'mediaFileIds', 'matchWholeWord', 'waitSeconds', 'from', 'to', 'cursor', 'at', 'id', 'limit', 'outcome', 'value', 'client']
  const valid = {
    create: () => ({ name: 'b' + Math.floor(r() * 1e6), isEnabled: true, accounts: [{ accountId: 135, channel: CH, endpointKey: '', isEnabled: true, waitSeconds: 10 }], rules: [rule('x')] }),
    get: () => ({ botId: bots[4].bot }), save: () => ({ botId: bots[4].bot, expectedRevision: revision, name: 'BIMAT-4', isEnabled: true, rules: [rule('QUYTAC-4', { id: bots[4].rule })] }),
    save_accounts: () => ({ botId: bots[4].bot, expected: ['135:facebook_messenger:'], accounts: [{ accountId: 135, channel: CH, endpointKey: '', isEnabled: true, waitSeconds: 10 }] }),
    set_enabled: () => ({ botId: bots[4].bot, isEnabled: true }), delete: () => ({ botId: bots[5].bot }),
    log: () => ({ botId: bots[4].bot, from: '2026-11-01', to: '2026-11-30', limit: 50 }), log_detail: () => ({ runId: bots[4].run }), exclusion_add: () => ({ runId: bots[4].run }),
    exclusion_remove: () => ({ accountId: 135, channel: CH, endpointKey: '', value: '400001' }), exclusions: () => ({ accountId: 135, channel: CH, endpointKey: '' }), resume: () => ({ accountId: 135, channel: CH, endpointKey: '' }),
    runner_reserve: () => ({ accountId: 135, channel: CH, endpointKey: '', botId: bots[4].bot, botRevision: 1, ruleId: bots[4].rule, questionKey: 'q' + Math.floor(r() * 1e6), conversationKey: 'c1', customerKey: 'c1', questionText: 'giá', questionFirstAt: Date.now(), questionLastAt: Date.now(), matchedKeywords: ['giá'], requestKey: '00000000-0000-4000-8000-' + String(Math.floor(r() * 1e12)).padStart(12, '0') }),
    runner_report: () => ({ runId: bots[4].run, claimToken: bots[4].token, status: 'sent', steps: [{ kind: 'text', status: 'sent' }], data: {} }),
    runner_log: () => ({ items: [{ accountId: 135, channel: CH, endpointKey: '', questionKey: 'l' + Math.floor(r() * 1e6), conversationKey: 'c', customerKey: 'c', questionText: 'x', questionFirstAt: Date.now(), questionLastAt: Date.now(), status: 'no_match', reasonCode: 'no_match' }] })
  }
  const mutate = (v, depth = 0) => {
    if (v === null || typeof v !== 'object') return scalar()
    if (Array.isArray(v)) { const c = [...v]; if (yes(0.3)) c.push(value(1)); if (c.length && yes(0.7)) { const i = Math.floor(r() * c.length); c[i] = mutate(c[i], depth + 1) } return c }
    const c = { ...v }; const keys = Object.keys(c); const n = 1 + Math.floor(r() * 2)
    for (let i = 0; i < n; i += 1) { const k = yes(0.85) && keys.length ? pick(keys) : pick(KEYS); if (yes(0.15)) delete c[k]; else c[k] = depth < 3 && yes(0.5) ? mutate(c[k] ?? null, depth + 1) : value(1) }
    return c
  }
  const calls = arg('calls', 4000); const seen = {}; let revision = 1
  for (let i = 0; i < calls; i += 1) {
    const action = yes(0.02) ? pick(['', 'drop', 'LIST', 'a'.repeat(300)]) : pick(ACTIONS)
    const base = valid[action] ? valid[action]() : {}
    const payload = yes(0.08) ? base : yes(0.7) ? mutate(base) : value(0)
    const client = yes(0.85) ? CLIENT : value(0)
    // Giữ bot của nhân viên 4 để các thao tác khác còn chạy được.
    if (action === 'delete' && payload && payload.botId !== undefined && Number(payload.botId) === bots[4].bot) continue
    try {
      const v = await callRpc(db, 4, action, typeof payload === 'object' && payload && !Array.isArray(payload) ? payload : { x: payload }, client)
      const text = JSON.stringify(v)
      if (v.ok && v.data && v.data.id === bots[4].bot && v.data.revision) { revision = v.data.revision; if (v.data.rules[0]) bots[4].rule = v.data.rules[0].id }
      if (typeof v.ok !== 'boolean') note('kết quả lạ', `${action} ${text}`)
      else if (!v.ok && !KNOWN.has(v.code)) note('mã lỗi lạ', `${action} ${text}`)
      else if (!v.ok && !v.message) note('thiếu câu lỗi', `${action} ${text}`)
      if (/(BIMAT|QUYTAC|KHACH|HOI)-[56]/.test(text)) note('lộ dữ liệu nhân viên khác', `${action} ${JSON.stringify(payload)} → ${text}`)
      seen[`${action.slice(0, 20)}:${v.ok ? 'ok' : v.code}`] = (seen[`${action.slice(0, 20)}:${v.ok ? 'ok' : v.code}`] || 0) + 1
    } catch (e) { note('RPC văng lỗi ' + e.code, `${action} ${e.message} | ${e.where ? e.where.split('\n')[0] : ''} | ${JSON.stringify(payload).slice(0, 260)}`) }
  }
  if (await print(db, 5) !== before5) note('dữ liệu nhân viên 5 bị đổi', seed)
  if (await print(db, 6) !== before6) note('dữ liệu nhân viên 6 bị đổi', seed)
  const missing = ACTIONS.filter(a => !Object.keys(seen).some(k => k === a + ':ok') && a !== 'delete')
  if (missing.length) note('thao tác chưa lần nào chạy đúng', missing.join(','))
  await db.end(); return seen
}

/** Quy tắc ngẫu nhiên: app bảo hợp lệ thì DB phải nhận và đọc lại y nguyên; app bảo sai thì DB phải từ chối. */
async function validators(cluster, seed) {
  const { db } = await database(cluster, `kb_v${seed}`)
  const r = rng(seed * 31); const pick = l => l[Math.floor(r() * l.length)]; const yes = p => r() < p
  const WORDS = ['giá', 'Bao Nhiêu', 'khóa', 'khoá', '🙂', '👨‍👩‍👧', '???', ' có  khoảng ', 'x'.repeat(100), 'đ'.repeat(101), '​', '\t', 'a\u0000b', 'á', '"', "'", '\\', '\ud800', 'ﬁ', '', 'GIÁ']
  const made = await must(db, 4, 'create', { name: 'V', isEnabled: false, accounts: [{ accountId: 135, channel: CH, endpointKey: '', isEnabled: true, waitSeconds: 10 }], rules: [] })
  let revision = made.bot.revision; let okN = 0; let badN = 0
  for (let i = 0; i < 700; i += 1) {
    const body = { id: null, name: yes(0.9) ? pick(['Giá', 'x'.repeat(200), ' a  b ', '🙂'.repeat(200), '\u0000z']) : pick(['x'.repeat(201), '']), isEnabled: yes(0.7),
      conditions: Array.from({ length: Math.floor(r() * (yes(0.05) ? 12 : 4)) }, (_x, n) => ({ join: pick(['and', 'or']), field: 'message', operator: pick(['contains', 'contains', 'not_contains']), quantifier: pick(['any', 'all']), keywords: Array.from({ length: yes(0.04) ? 51 : Math.floor(r() * 5) }, (_y, m) => yes(0.3) ? pick(WORDS) : 'w' + n + '_' + m) })),
      matchWholeWord: yes(0.5), matchIgnoreAccents: yes(0.5), replyText: pick(['Dạ', '', ' ', 'a\r\nb', 'đ'.repeat(2000), 'đ'.repeat(2001), '🙂'.repeat(1000), '🙂'.repeat(2000), 'x\u0000y', '\ud83d']), minGapMinutes: yes(0.9) ? pick([0, 1, 60, 525600]) : pick([525601, -1]),
      media: yes(0.7) ? [] : pick([[{ mediaFileId: 1, available: true }], [{ mediaFileId: 1, available: true }, { mediaFileId: 2, available: true }], [{ mediaFileId: 2, available: true }, { mediaFileId: 2, available: true }]]) }
    const issues = kb.keywordRuleIssues(body)
    let v
    try { v = await callRpc(db, 4, 'save', kb.keywordBotDbPayload({ botId: made.bot.id, expectedRevision: revision, name: 'V', isEnabled: false, rules: [kb.keywordRulePayload(body)] })) } catch (e) { note('lưu quy tắc văng lỗi ' + e.code, `${e.message} ${JSON.stringify(body).slice(0, 300)}`); continue }
    if (v.ok) {
      revision = v.data.revision; okN += 1
      if (issues.length) { note('DB nhận quy tắc app bảo sai', JSON.stringify(issues) + JSON.stringify(body).slice(0, 300)); continue }
      const stored = v.data.rules[0]; const want = kb.keywordBotDbPayload(kb.keywordRulePayload(body))
      const a = JSON.stringify([stored.name, stored.conditions.map(c => [c.join, c.operator, c.quantifier, c.keywords]), stored.replyText, stored.minGapMinutes, stored.matchWholeWord, stored.matchIgnoreAccents])
      const b = JSON.stringify([want.name, want.conditions.map(c => [c.join, c.operator, c.quantifier, c.keywords]), want.replyText, want.minGapMinutes, want.matchWholeWord, want.matchIgnoreAccents])
      if (a !== b) note('đọc lại khác lúc lưu', `${a.slice(0, 240)} ≠ ${b.slice(0, 240)}`)
    } else { badN += 1; if (!issues.length) note('DB từ chối quy tắc app bảo đúng', JSON.stringify(v) + JSON.stringify(body).slice(0, 300)) }
  }
  await db.end(); return { okN, badN }
}

/** Chữ khách gõ, tên khách, tên ảnh… có ký tự lạ: đi qua cùng lớp gửi của app thì mọi lời gọi của bộ chạy đều ghi được. */
async function oddText(cluster, seed) {
  const { db } = await database(cluster, `kb_o${seed}`)
  const r = rng(seed * 17); const pick = l => l[Math.floor(r() * l.length)]
  const ODD = ['\u0000', '\ud83d', '\ude00', '😀', '👨‍👩‍👧', '\u0007', '‮', '﻿', 'đ', 'ế', 'a', ' ', '\n', '"', '\\', '\\u0000', '{', '}', ' ', '𝐠', '􏿿', '中']
  const odd = n => Array.from({ length: n }, () => pick(ODD)).join('')
  const made = await must(db, 4, 'create', { name: 'O', isEnabled: true, accounts: [{ accountId: 135, channel: CH, endpointKey: '', isEnabled: true, waitSeconds: 10 }], rules: [rule('Giá')] })
  const bot = made.bot; let n = 0
  for (let i = 0; i < 400; i += 1) {
    const text = odd(Math.floor(r() * 700)); const now = Date.now(); n += 1
    const step = { accountId: 135, channel: CH, endpointKey: '', conversationKey: '1000' + i, customerKey: '1000' + i, customerName: odd(250), questionText: kb.keywordDbText(text, 500), questionFirstAt: now, questionLastAt: now, matchedKeywords: [odd(120)] }
    try {
      const a = await callRpc(db, 4, 'runner_reserve', kb.keywordBotDbPayload({ ...step, botId: bot.id, botRevision: bot.revision, ruleId: bot.rules[0].id, questionKey: 'o' + i, requestKey: '00000000-0000-4000-8000-' + String(i).padStart(12, '0'), runner: odd(30) }))
      if (!a.ok || a.data.decision !== 'send') { note('chữ lạ: xin gửi hỏng', JSON.stringify(a)); continue }
      const b = await callRpc(db, 4, 'runner_report', kb.keywordBotDbPayload({ runId: a.data.runId, claimToken: a.data.claimToken, status: 'sent', customerName: odd(250), errorMessage: odd(400), steps: [{ kind: 'text', status: 'sent', text: kb.keywordDbText(odd(900), 500) }, ...Array.from({ length: 10 }, () => ({ kind: 'image', status: 'sent', fileName: kb.keywordDbText(odd(300), 120), url: 'https://r2/' + 'x'.repeat(480) }))], data: { route: odd(50) } }))
      if (!b.ok || !b.data.applied) note('chữ lạ: báo kết quả hỏng', JSON.stringify(b))
      const c = await callRpc(db, 4, 'runner_log', kb.keywordBotDbPayload({ items: [{ ...step, questionKey: 'ol' + i, status: 'no_match', reasonCode: 'no_match' }] }))
      if (!c.ok || c.data.inserted !== 1) note('chữ lạ: ghi nhật ký hỏng', JSON.stringify(c))
      const d = await callRpc(db, 4, 'log_detail', { runId: a.data.runId })
      if (!d.ok) note('chữ lạ: đọc lại hỏng', JSON.stringify(d))
      else if (Array.from(d.data.questionText ?? '').length > 500 || /[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/.test(JSON.parse(JSON.stringify(d.data.questionText ?? '')))) note('chữ lạ: lưu sai', JSON.stringify(d.data.questionText).slice(0, 100))
    } catch (e) { note('chữ lạ văng lỗi ' + e.code, e.message) }
  }
  await db.end(); return n
}

/** Tài khoản chuyển sang nhân viên khác: không thấy bot của người cũ, người cũ không tác động được nữa. */
async function transfer(cluster) {
  const { db } = await database(cluster, 'kb_t')
  const made = await must(db, 4, 'create', { name: 'BIMAT-4', isEnabled: true, accounts: [{ accountId: 135, channel: CH, endpointKey: '', isEnabled: true, waitSeconds: 10 }], rules: [rule('Giá')] })
  const now = Date.now()
  const res = await must(db, 4, 'runner_reserve', { accountId: 135, channel: CH, endpointKey: '', botId: made.bot.id, botRevision: made.bot.revision, ruleId: made.bot.rules[0].id, questionKey: 'q', conversationKey: '1', customerKey: '1', questionText: 'x', questionFirstAt: now, questionLastAt: now, requestKey: '00000000-0000-4000-8000-000000000001' })
  await must(db, 4, 'runner_report', { runId: res.runId, claimToken: res.claimToken, status: 'sent', steps: [] })
  await db.query('UPDATE public.auto_accounts SET staff_id = 5 WHERE id = 135')
  const list = await must(db, 5, 'list', {})
  if (!list.unassignedAccounts.some(a => a.accountId === 135)) note('chuyển tài khoản', 'người mới không thấy tài khoản chưa dùng bot: ' + JSON.stringify(list))
  const options = await must(db, 5, 'account_options', {})
  if (JSON.stringify(options).includes('BIMAT')) note('chuyển tài khoản', 'người mới thấy tên bot của người cũ')
  const ex = await callRpc(db, 4, 'exclusion_add', { runId: res.runId })
  if (ex.ok) note('chuyển tài khoản', 'người cũ thêm được khách loại trừ vào tài khoản của người mới')
  const mine = await must(db, 5, 'create', { name: 'Mới', isEnabled: true, accounts: [{ accountId: 135, channel: CH, endpointKey: '', isEnabled: true, waitSeconds: 10 }], rules: [rule('Giá')] })
  if (JSON.stringify(mine).includes('BIMAT')) note('chuyển tài khoản', 'lưu tài khoản trả tên bot của người cũ')
  const c5 = await must(db, 5, 'runner_config', {}); const c4 = await must(db, 4, 'runner_config', {})
  if (c5.targets.length !== 1 || c4.targets.length !== 0) note('chuyển tài khoản', `cấu hình chạy người mới ${c5.targets.length}, người cũ ${c4.targets.length}`)
  const old = await must(db, 4, 'get', { botId: made.bot.id })
  if (old.accounts.length) note('chuyển tài khoản', 'bot người cũ vẫn hiện tài khoản')
  const ex5 = await must(db, 5, 'exclusions', { accountId: 135, channel: CH, endpointKey: '' })
  if (!Array.isArray(ex5.items)) note('chuyển tài khoản', 'đọc loại trừ hỏng')
  await db.end()
}

/** Nhiều kết nối cùng lúc của một nhân viên: không khoá chéo, không lỗi lạ, số liệu cuối nhất quán. */
async function parallel(cluster, seed) {
  const { db, open } = await database(cluster, `kb_p${seed}`)
  await db.query("UPDATE public.auto_accounts SET staff_id = 4, organization_id = 1, flatform_type = 'facebook', is_delete = false, login_status = 'đã đăng nhập' WHERE id IN (135, 149, 150, 151, 152, 200, 300)")
  const accounts = [135, 149, 150, 151, 152, 200, 300]
  const target = (id, extra = {}) => ({ accountId: id, channel: CH, endpointKey: '', isEnabled: true, waitSeconds: 10, ...extra })
  const bots = []
  for (let i = 0; i < 3; i += 1) bots.push((await must(db, 4, 'create', { name: 'P' + i, isEnabled: true, accounts: [target(accounts[i])], rules: [rule('Giá', { minGapMinutes: 60 })] })).bot)
  const codes = {}
  await Promise.all(Array.from({ length: 10 }, async (_x, worker) => {
    const c = await open(); const r = rng(seed * 100 + worker); const pick = l => l[Math.floor(r() * l.length)]
    for (let i = 0; i < arg('rounds', 60); i += 1) {
      const bot = pick(bots); const p = r()
      try {
        let v
        if (p < 0.3) { const g = await callRpc(c, 4, 'get', { botId: bot.id }); const now = Date.now(); v = await callRpc(c, 4, 'runner_reserve', { accountId: pick(accounts), channel: CH, endpointKey: '', botId: bot.id, botRevision: g.data?.revision, ruleId: g.data?.rules?.[0]?.id, questionKey: 'p' + Math.floor(r() * 60), conversationKey: 'c' + Math.floor(r() * 3), customerKey: 'c', questionText: 'giá', questionFirstAt: now, questionLastAt: now, requestKey: `0000${worker}000-0000-4000-8000-${String(i).padStart(12, '0')}` }); if (v.ok && v.data.decision === 'send') await callRpc(c, 4, 'runner_report', { runId: v.data.runId, claimToken: v.data.claimToken, status: r() < 0.8 ? 'sent' : 'send_failed', steps: [], pause: r() < 0.1 }) }
        else if (p < 0.55) { const g = await callRpc(c, 4, 'get', { botId: bot.id }); const shuffled = [...accounts].sort(() => r() - 0.5).slice(0, 1 + Math.floor(r() * 5)); v = await callRpc(c, 4, 'save_accounts', { botId: bot.id, expected: g.data.accounts.map(a => `${a.accountId}:${a.channel}:${a.endpointKey}`), accounts: shuffled.map(id => target(id)) }) }
        else if (p < 0.75) { const g = await callRpc(c, 4, 'get', { botId: bot.id }); v = await callRpc(c, 4, 'save', { botId: bot.id, expectedRevision: g.data.revision, name: g.data.name, isEnabled: true, rules: g.data.rules.map(x => rule('Giá', { id: x.id, minGapMinutes: 60 })) }) }
        else if (p < 0.85) v = await callRpc(c, 4, 'resume', target(pick(accounts)))
        else if (p < 0.93) v = await callRpc(c, 4, 'runner_config', {})
        else v = await callRpc(c, 4, 'runner_log', { items: Array.from({ length: 5 }, () => ({ accountId: pick(accounts), channel: CH, endpointKey: '', questionKey: 'p' + Math.floor(r() * 60), conversationKey: 'c', customerKey: 'c', questionText: 'x', questionFirstAt: Date.now(), questionLastAt: Date.now(), status: 'no_match', reasonCode: 'no_match' })) })
        codes[v.ok ? 'ok' : v.code] = (codes[v.ok ? 'ok' : v.code] || 0) + 1
      } catch (e) { note('chạy cùng lúc văng lỗi ' + e.code, `${e.message} ${e.detail || ''} ${e.where || ''}`) }
    }
    await c.end()
  }))
  const dup = (await db.query("SELECT account_id, question_key, count(*) n FROM public.auto_keyword_bot_runs GROUP BY 1, 2 HAVING count(*) > 1")).rows
  if (dup.length) note('trùng câu hỏi', JSON.stringify(dup))
  const gap = (await db.query("SELECT account_id, conversation_key, rule_id, count(*) n FROM public.auto_keyword_bot_runs WHERE sent_at IS NOT NULL GROUP BY 1, 2, 3 HAVING count(*) > 1")).rows
  if (gap.length) note('khoảng cách tối thiểu bị lọt khi chạy cùng lúc', JSON.stringify(gap.slice(0, 5)))
  const two = (await db.query('SELECT account_id, count(*) n FROM public.auto_keyword_bot_targets GROUP BY 1 HAVING count(*) > 1')).rows
  if (two.length) note('một tài khoản ở hai bot', JSON.stringify(two))
  await db.end(); return codes
}

async function main() {
  const cluster = startCluster({ port: PORT, label: 'aka-v692-rpc-', timeoutMs: 1_800_000 })
  try {
    const admin = await cluster.connect()
    for (const sql of FIXTURE.match(/CREATE ROLE [^;]+;/g)) await admin.query(`DO $r$ BEGIN ${sql} EXCEPTION WHEN duplicate_object THEN NULL; END $r$`)
    await admin.end()
    for (let seed = 1; seed <= arg('seeds', 4); seed += 1) {
      const a = await garbage(cluster, seed); const b = await validators(cluster, seed); const c = await oddText(cluster, seed); const d = await parallel(cluster, seed)
      console.log(`hạt ${seed}: rác ${Object.values(a).reduce((x, y) => x + y, 0)} lượt / ${Object.keys(a).length} kiểu kết quả; quy tắc ${JSON.stringify(b)}; chữ lạ ${c}; cùng lúc ${JSON.stringify(d)}`)
    }
    await transfer(cluster)
  } finally { cluster.stop() }
  console.log(problems.length ? `${problems.length} vấn đề` : 'sạch')
  process.exit(problems.length ? 1 : 0)
}
main().catch(e => { console.error(e); process.exit(1) })
