#!/usr/bin/env node
// RPC V692 với dữ liệu giả lập lớn: 400 nhân viên × 5 tài khoản, một nhân viên 50 bot × 50 quy tắc, 600.000 lượt trong 95 ngày, 5.000 khách loại trừ.
//   CHAT_REPO=<akaAgentChatApi> LC_ALL=C node scripts/keyword-bot/rpc-scale.cjs [--runs 600000]
'use strict'
const { startCluster, requireFrom } = require('../fixtures/campaign-outcome-engine/pg-fixture.cjs')
requireFrom('pg').types.setTypeParser(20, Number)
const { FIXTURE, UP, callRpc } = require('./db-fixture.cjs')
const arg = (name, fallback) => { const i = process.argv.indexOf('--' + name); return i > 0 ? Number(process.argv[i + 1]) : fallback }
const CH = 'facebook_messenger'
async function main() {
  const cluster = startCluster({ port: 55699, label: 'aka-v692-scale-', timeoutMs: 1_800_000 }); const db = await cluster.connect(); let bad = 0
  try {
    await db.query(FIXTURE); await db.query(UP)
    await db.query("UPDATE public.auto_system_settings SET value = '{\"channels\":{\"facebook_messenger\":{\"audience\":\"all\"}}}' WHERE key = 'keyword_bot'")
    await db.query(`INSERT INTO public.auto_accounts SELECT 1000 + n, 100 + n / 5, 1, 'acc ' || n, 'facebook', 'đã đăng nhập', false, null FROM generate_series(0, 1999) n`)
    await db.query(`INSERT INTO public.auto_accounts SELECT 9000 + n, 4, 1, 'mine ' || n, 'facebook', 'đã đăng nhập', false, null FROM generate_series(0, 59) n`)
    const rule = n => ({ name: 'Quy tắc ' + n, isEnabled: true, matchWholeWord: true, matchIgnoreAccents: true, replyText: 'đ'.repeat(1500), minGapMinutes: 60, mediaFileIds: [1, 2], conditions: Array.from({ length: 10 }, (_x, c) => ({ join: c ? 'and' : 'and', field: 'message', operator: c % 3 ? 'not_contains' : 'contains', quantifier: 'any', keywords: Array.from({ length: 50 }, (_y, k) => `từ khoá số ${n} ${c} ${k}`) })) })
    const must = async (action, payload) => { const v = await callRpc(db, 4, action, payload); if (!v.ok) throw new Error(action + JSON.stringify(v).slice(0, 300)); return v.data }
    const bots = []
    for (let i = 0; i < 50; i += 1) bots.push((await must('create', { name: 'Bot ' + i, isEnabled: true, accounts: [{ accountId: 9000 + i, channel: CH, endpointKey: '', isEnabled: true, waitSeconds: 10 }], rules: i < 3 ? Array.from({ length: 50 }, (_x, n) => rule(n)) : [rule(0)] })).bot)
    const big = bots[0]; const total = arg('runs', 600000)
    await db.query(`INSERT INTO public.auto_keyword_bot_runs (account_id, channel, organization_id, staff_id, bot_id, bot_revision, rule_id, rule_name, question_key, conversation_key, customer_key, customer_name, question_text, question_first_at, question_last_at, status, reason_code, steps, sent_at, created_at, updated_at)
      SELECT 9000 + (n % 50), $1, 1, 4, $2::bigint + CASE WHEN n % 2 = 0 THEN 0 ELSE n % 50 END, 1, $3::bigint + n % 50, 'Quy tắc', 'k' || n, 'c' || (n % 20000), 'c' || (n % 20000), 'Khách ' || n, repeat('câu hỏi ', 20), now() - (n * 8208000.0 / $4::int) * interval '1 second', now() - (n * 8208000.0 / $4::int) * interval '1 second',
        s.st, CASE WHEN s.st = 'sent' THEN NULL ELSE 'no_match' END, '[{"kind":"text","status":"sent","text":"dạ"}]', CASE WHEN s.st = 'sent' THEN now() - (n * 8208000.0 / $4::int) * interval '1 second' END, now() - (n * 8208000.0 / $4::int) * interval '1 second', now()
      FROM generate_series(1, $4::int) n CROSS JOIN LATERAL (SELECT (ARRAY['sent','no_match','no_match','skipped','send_failed'])[1 + n % 5] AS st) s`, [CH, big.id, big.rules[0].id, total])
    await db.query(`INSERT INTO public.auto_keyword_bot_exclusions (account_id, channel, kind, value, name) SELECT 9000, $1, 'customer', 'c' || n, 'Khách' FROM generate_series(1, 4999) n`, [CH])
    await db.query('VACUUM ANALYZE')
    const size = (await db.query("SELECT pg_size_pretty(pg_total_relation_size('public.auto_keyword_bot_runs')) v")).rows[0].v
    const day = d => new Date(Date.now() - d * 864e5 + 7 * 3600e3).toISOString().slice(0, 10)
    const time = async (name, limit, fn, rounds = 5) => { const t = []; let v; for (let i = 0; i < rounds; i += 1) { const at = process.hrtime.bigint(); v = await fn(i); t.push(Number(process.hrtime.bigint() - at) / 1e6) } t.sort((a, b) => a - b); const mid = t[Math.floor(t.length / 2)]; const max = t.at(-1); const ok = max <= limit; if (!ok) bad += 1; console.log(`${ok ? '  ok ' : 'CHẬM '} ${name}: giữa ${mid.toFixed(0)} ms, lâu nhất ${max.toFixed(0)} ms (mức ${limit})`); return v }
    console.log(`${total} lượt, bảng ${size}`)
    await time('danh sách 50 bot', 500, () => must('list', {}))
    await time('mở bot 50 quy tắc × 500 từ khoá', 500, () => must('get', { botId: big.id }))
    let rev = big.revision
    await time('lưu bot 50 quy tắc × 500 từ khoá', 2500, async () => { const v = await must('get', { botId: big.id }); const s = await must('save', { botId: big.id, expectedRevision: v.revision, name: v.name, isEnabled: true, rules: v.rules.map(x => ({ ...x, mediaFileIds: x.media.map(m => m.mediaFileId) })) }); rev = s.revision; return s }, 3)
    await time('cấu hình chạy 50 bot', 1500, () => must('runner_config', {}))
    await time('nhật ký 7 ngày', 700, () => must('log', { botId: big.id, from: day(6), to: day(0), limit: 50 }))
    await time('nhật ký 90 ngày', 1500, () => must('log', { botId: big.id, from: day(89), to: day(0), limit: 50 }))
    await time('nhật ký 90 ngày, một tài khoản + lỗi', 2500, () => must('log', { botId: big.id, from: day(89), to: day(0), limit: 50, accountId: 9010, outcome: 'error' }))
    await time('nhật ký 90 ngày, một quy tắc', 2500, () => must('log', { botId: big.id, from: day(89), to: day(0), limit: 50, ruleId: big.rules[7].id }))
    await time('nhật ký trang 20', 800, async () => { let c = null; for (let i = 0; i < 20; i += 1) c = (await must('log', { botId: big.id, from: day(2), to: day(0), limit: 50, ...(c ? { cursor: c } : {}) })).nextCursor; return c }, 2)
    const now = Date.now(); const rules = (await must('get', { botId: big.id })).rules
    let k = 0
    await time('xin gửi + báo kết quả', 300, async () => { k += 1; const a = await must('runner_reserve', { accountId: 9000, channel: CH, endpointKey: '', botId: big.id, botRevision: rev, ruleId: rules[3].id, questionKey: 'n' + k, conversationKey: 'zz' + k, customerKey: 'zz' + k, questionText: 'x', questionFirstAt: now, questionLastAt: now, requestKey: '00000000-0000-4000-8000-' + String(k).padStart(12, '0') }); if (a.decision !== 'send') throw new Error(JSON.stringify(a)); return must('runner_report', { runId: a.runId, claimToken: a.claimToken, status: 'sent', steps: [] }) }, 30)
    await time('xin gửi: khách loại trừ (danh sách 4.999)', 200, async () => { k += 1; const a = await must('runner_reserve', { accountId: 9000, channel: CH, endpointKey: '', botId: big.id, botRevision: rev, ruleId: rules[3].id, questionKey: 'n' + k, conversationKey: 'c7', customerKey: 'c7', questionText: 'x', questionFirstAt: now, questionLastAt: now, requestKey: '00000000-0000-4000-8000-' + String(k).padStart(12, '0') }); if (a.reason !== 'customer_excluded') throw new Error(JSON.stringify(a)) }, 20)
    await time('ghi 100 dòng không khớp', 500, i => must('runner_log', { items: Array.from({ length: 100 }, (_x, n) => ({ accountId: 9000 + n % 50, channel: CH, endpointKey: '', questionKey: `l${i}_${n}`, conversationKey: 'c', customerKey: 'c', questionText: 'x'.repeat(500), questionFirstAt: now, questionLastAt: now, status: 'no_match', reasonCode: 'no_match' })) }))
    await time('danh sách loại trừ 4.999', 500, () => must('exclusions', { accountId: 9000, channel: CH, endpointKey: '' }))
    await time('chọn tài khoản', 500, () => must('account_options', {}))
    await time('job dọn (dòng quá 90 ngày)', 30000, async () => (await db.query('SELECT private.aka_agent_keyword_bot_maintenance() v')).rows[0].v, 1).then(v => console.log('      ', JSON.stringify(v)))
    await time('job dọn khi không còn gì', 300, async () => (await db.query('SELECT private.aka_agent_keyword_bot_maintenance() v')).rows[0].v, 2)
  } finally { await db.end().catch(() => {}); cluster.stop() }
  console.log(bad ? `${bad} phép chậm` : 'đạt'); process.exit(bad ? 1 : 0)
}
main().catch(e => { console.error(e); process.exit(1) })
