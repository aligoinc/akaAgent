#!/usr/bin/env node
// Bài kiểm V692 (Bot từ khoá) trên PostgreSQL 17 cục bộ: apply, quyền, mọi action, trùng, khoảng cách, loại trừ, xung đột, job dọn,
// gỡ rồi apply lại. Chạy: CHAT_REPO=<akaAgentChatApi> LC_ALL=C node scripts/keyword-bot/v692-smoke.cjs
'use strict'
const fs = require('node:fs')
const path = require('node:path')
const assert = require('node:assert/strict')
const ROOT = path.resolve(__dirname, '../..')
const { startCluster, requireFrom } = require('../fixtures/campaign-outcome-engine/pg-fixture.cjs')
const { types } = requireFrom('pg')
types.setTypeParser(20, Number)
const { FIXTURE, UP, DOWN, CLIENT, callRpc } = require('./db-fixture.cjs')

let pass = 0
const failures = []
async function test(name, fn) {
  try { await fn(); pass += 1; console.log('  ok  ' + name) } catch (e) { failures.push(name); console.log('FAIL  ' + name + '\n      ' + (e.stack || e.message).split('\n').slice(0, 6).join('\n      ')) }
}
const KW = (keywords, extra = {}) => ({ join: 'and', field: 'message', operator: 'contains', quantifier: 'any', keywords, ...extra })
const RULE = (extra = {}) => ({ name: 'Hỏi giá', isEnabled: true, conditions: [KW(['giá', 'bao nhiêu'])], matchWholeWord: true, matchIgnoreAccents: true, replyText: 'Dạ {anh|chị} ơi', mediaFileIds: [], minGapMinutes: 0, ...extra })

async function main() {
  const cluster = startCluster({ port: 55691, label: 'aka-v692-' })
  try {
    const db = await cluster.connect()
    await db.query(FIXTURE)
    const apply = async sql => { try { await db.query(sql) } catch (e) { await db.query('ROLLBACK').catch(() => {}); throw e } }
    const call = (staff, action, payload = {}, client = CLIENT, conn = db) => callRpc(conn, staff, action, payload, client)
    const ok = async (...a) => { const v = await call(...a); assert.equal(v.ok, true, JSON.stringify(v)); return v.data }
    const bad = async (code, ...a) => { const v = await call(...a); assert.equal(v.ok, false, 'phải bị từ chối: ' + JSON.stringify(v).slice(0, 300)); assert.equal(v.code, code, JSON.stringify(v)); assert.ok(v.message); return v }
    const setting = v => db.query("UPDATE public.auto_system_settings SET value = $1 WHERE key = 'keyword_bot'", [typeof v === 'string' ? v : JSON.stringify(v)])
    const one = async (sql, args = []) => (await db.query(sql, args)).rows[0]
    const ACC = (id, extra = {}) => ({ accountId: id, channel: 'facebook_messenger', endpointKey: '', isEnabled: true, waitSeconds: 20, ...extra })

    await test('apply sạch, công tắc off, job dọn được đặt', async () => {
      await apply(UP)
      assert.equal((await one("SELECT count(*) n FROM cron.job WHERE jobname='aka-agent-keyword-bot-maintenance'")).n, 1)
      assert.match((await one("SELECT value FROM public.auto_system_settings WHERE key='keyword_bot'")).value, /"off"/)
    })
    await test('apply lần hai bị chặn (bảng đã có; đã có trong sổ)', async () => {
      await assert.rejects(apply(UP), /tables already exist/)
      await db.query("INSERT INTO supabase_migrations.schema_migrations VALUES ('1','migration_v692_keyword_bot', null)")
      await assert.rejects(apply(UP), /already recorded/)
      await db.query('DELETE FROM supabase_migrations.schema_migrations')
    })
    await test('quyền: chỉ aka_agent_desktop gọi được RPC; không role nào đọc bảng', async () => {
      for (const role of ['anon', 'authenticated', 'service_role']) {
        await db.query('BEGIN'); await db.query('SET LOCAL ROLE ' + role)
        await assert.rejects(db.query("SELECT public.aka_agent_desktop_keyword_bot('access','{}')"), /permission denied/)
        await db.query('ROLLBACK')
        await db.query('BEGIN'); await db.query('SET LOCAL ROLE ' + role)
        await assert.rejects(db.query('SELECT 1 FROM public.auto_keyword_bot_runs'), /permission denied/)
        await db.query('ROLLBACK')
      }
      await db.query('BEGIN'); await db.query('SET LOCAL ROLE aka_agent_desktop')
      await assert.rejects(db.query("SELECT private.aka_agent_keyword_bot(4,1,'list','{}')"), /permission denied/)
      await db.query('ROLLBACK')
    })
    await test('không có phiên Desktop thì từ chối 42501', async () => {
      await assert.rejects(call('', 'access'), e => e.code === '42501')
      await assert.rejects(call(999, 'access'), e => e.code === '42501')
    })
    await test('công tắc off: access rỗng, runner_config rỗng, list báo not_enabled', async () => {
      assert.deepEqual((await ok(4, 'access')).channels, [])
      const c = await ok(4, 'runner_config'); assert.deepEqual([c.bots, c.targets, c.channels], [[], [], []]); assert.ok(c.now)
      await bad('not_enabled', 4, 'list')
    })
    await test('công tắc: admin_akabiz / orgs / all / JSON hỏng / kênh lạ; gói Facebook; nhân viên khoá', async () => {
      const chans = async s => (await ok(s, 'access')).channels
      const set = (audience, organizationIds = []) => setting({ channels: { facebook_messenger: { audience, organizationIds } } })
      await set('admin_akabiz'); assert.deepEqual(await chans(4), ['facebook_messenger']); assert.deepEqual(await chans(5), [])
      await set('orgs', [2, '1']); assert.equal((await chans(5)).length, 1); assert.equal((await chans(6)).length, 1)
      await set('orgs', [2]); assert.equal((await chans(5)).length, 0)
      await set('all'); assert.equal((await chans(5)).length, 1)
      assert.equal((await chans(7)).length, 0, 'tổ chức 3 chỉ có gói Zalo')
      assert.equal((await chans(8)).length, 0, 'nhân viên bị khoá')
      assert.deepEqual((await ok(4, 'access', {}, { channels: ['zalo'] })).channels, [], 'app không hiểu kênh')
      assert.deepEqual((await ok(4, 'access', {}, {})).channels, [])
      await setting('{hỏng'); assert.equal((await chans(4)).length, 0)
      await setting({ channels: [] }); assert.equal((await chans(4)).length, 0)
      await db.query("UPDATE public.org_organization_product SET expiration_date = now() - interval '2 days' WHERE organization_id = 2")
      await set('all'); assert.equal((await chans(6)).length, 0, 'gói hết hạn')
      await db.query("UPDATE public.org_organization_product SET expiration_date = now() + interval '2 days' WHERE organization_id = 2")
    })

    let bot, bot2
    await test('list rỗng: tài khoản chưa dùng bot chỉ gồm Facebook còn sống của nhân viên', async () => {
      const l = await ok(4, 'list')
      assert.deepEqual(l.bots, [])
      assert.deepEqual(l.unassignedAccounts.map(a => a.accountId), [135, 149, 152])
      assert.equal(l.limits.maxBots, 50)
    })
    await test('tạo bot: tên, tài khoản bắt buộc, tài khoản người khác / Zalo / đã xoá bị từ chối', async () => {
      await bad('name_invalid', 4, 'create', { name: '  ', accounts: [ACC(135)] })
      await bad('name_invalid', 4, 'create', { name: 'x'.repeat(201), accounts: [ACC(135)] })
      await bad('account_required', 4, 'create', { name: 'B', accounts: [] })
      for (const id of [200, 151, 150, 999]) await bad('account_not_found', 4, 'create', { name: 'B', accounts: [ACC(id)] })
      await bad('account_not_found', 4, 'create', { name: 'B', accounts: [ACC(135, { channel: 'zalo' })] })
      await bad('invalid_request', 4, 'create', { name: 'B', accounts: [ACC(135, { waitSeconds: 4 })] })
      assert.equal((await one('SELECT count(*) n FROM public.auto_keyword_bots')).n, 0, 'lỗi thì không tạo dở')
      const r = await ok(4, 'create', { name: ' Bot giá ', isEnabled: true, startFrom: { kind: 'empty' }, accounts: [ACC(135), ACC(149, { waitSeconds: 60 }), ACC(135)] })
      bot = r.bot
      assert.equal(bot.name, 'Bot giá'); assert.equal(bot.revision, 1); assert.equal(bot.isEnabled, true)
      assert.deepEqual(bot.accounts.map(a => [a.accountId, a.waitSeconds, a.isEnabled]), [[135, 20, true], [149, 60, true]])
      await bad('name_taken', 4, 'create', { name: 'bOT giá', accounts: [ACC(152)] })
    })
    await test('lưu quy tắc: kiểm khuôn, giữ id, xoá mềm, revision', async () => {
      const save = (rules, extra = {}) => ({ botId: bot.id, expectedRevision: bot.revision, name: bot.name, isEnabled: true, replyWhenStaffAnswered: false, rules, ...extra })
      const badRule = async (patch, field) => { const v = await bad('rule_invalid', 4, 'save', save([RULE(patch)])); if (field) assert.equal(v.detail.field, field); assert.equal(v.detail.ruleIndex, 0) }
      await badRule({ name: '' }, 'name')
      await badRule({ conditions: [] }, 'conditions')
      await badRule({ conditions: [KW([])] }, 'conditions')
      await badRule({ conditions: [KW(['a']), KW([])].map((c, i) => i ? { ...c, join: 'or' } : c) }, 'conditions')
      await badRule({ conditions: [KW(['a'], { operator: 'not_contains' })] }, 'conditions')
      await badRule({ conditions: [KW(['a'], { operator: 'regex' })] }, 'conditions')
      await badRule({ conditions: [KW(['a'], { quantifier: 'none' })] }, 'conditions')
      await badRule({ conditions: [KW(['a']), KW(['b'], { join: 'xor' })] }, 'conditions')
      await badRule({ conditions: [KW(['a'], { field: 'image' })] }, 'conditions')
      await badRule({ conditions: [KW(['x'.repeat(101)])] }, 'keywords')
      await badRule({ conditions: Array.from({ length: 11 }, () => KW(['a'])) }, 'conditions')
      await badRule({ conditions: [KW(Array.from({ length: 51 }, (_, i) => 'k' + i))] })
      await badRule({ replyText: '', mediaFileIds: [] }, 'replyText')
      await badRule({ replyText: 'x'.repeat(2001) }, 'replyText')
      await badRule({ replyText: 5 }, 'replyText')
      await badRule({ minGapMinutes: 525601 }, 'minGapMinutes')
      await badRule({ mediaFileIds: Array.from({ length: 11 }, () => 1) }, 'mediaFileIds')
      await bad('media_invalid', 4, 'save', save([RULE({ mediaFileIds: [4] })]))
      await bad('rule_invalid', 4, 'save', save(Array.from({ length: 51 }, () => RULE())))
      await bad('rule_invalid', 4, 'save', save('x'))
      await bad('revision_conflict', 4, 'save', save([RULE()], { expectedRevision: 99 }))
      await bad('bot_not_found', 5, 'save', save([RULE()]))
      // nháp: quy tắc tắt được thiếu điều kiện / trả lời
      bot = await ok(4, 'save', save([RULE({ mediaFileIds: [2, 1, 2] }), RULE({ name: 'Nháp', isEnabled: false, conditions: [KW([])], replyText: '' })]))
      assert.equal(bot.revision, 2); assert.deepEqual(bot.rules[0].media.map(m => m.mediaFileId), [2, 1]); assert.equal(bot.rules[0].media[0].available, true)
      const [r1, r2] = bot.rules
      bot = await ok(4, 'save', save([RULE({ id: r2.id, name: 'Giờ mở cửa', conditions: [KW([' mở  cửa ', ''])] }), RULE({ id: r1.id, mediaFileIds: [] })], { replyWhenStaffAnswered: true }))
      assert.deepEqual(bot.rules.map(r => r.id), [r2.id, r1.id]); assert.deepEqual(bot.rules[0].conditions[0].keywords, ['mở  cửa']); assert.equal(bot.replyWhenStaffAnswered, true)
      await bad('revision_conflict', 4, 'save', save([RULE({ id: 999999 })]))
      await bad('rule_invalid', 4, 'save', save([RULE({ id: r1.id }), RULE({ id: r1.id })]))
      bot = await ok(4, 'save', save([RULE({ id: r1.id, mediaFileIds: [1] })]))
      assert.equal(bot.rules.length, 1)
      assert.ok((await one('SELECT deleted_at FROM public.auto_keyword_bot_rules WHERE id=$1', [r2.id])).deleted_at)
    })
    await test('tạo từ bản sao: quy tắc + ảnh + thứ tự; tài khoản chuyển từ bot khác', async () => {
      const r = await ok(4, 'create', { name: 'Bot sao', isEnabled: false, startFrom: { kind: 'copy', botId: bot.id }, accounts: [ACC(152), ACC(149)] })
      bot2 = r.bot
      assert.equal(bot2.rules.length, 1); assert.deepEqual(bot2.rules[0].media.map(m => m.mediaFileId), [1]); assert.notEqual(bot2.rules[0].id, bot.rules[0].id)
      assert.equal(bot2.replyWhenStaffAnswered, false); assert.equal(r.accounts.movedFrom.length, 1); assert.equal(r.accounts.movedFrom[0].botId, bot.id)
      await bad('bot_not_found', 5, 'create', { name: 'x', startFrom: { kind: 'copy', botId: bot.id }, accounts: [ACC(200)] })
      const t = await ok(4, 'create', { name: 'Từ mẫu', startFrom: { kind: 'template' }, rules: [RULE(), RULE({ name: 'B', isEnabled: false })], accounts: [ACC(152)] })
      assert.equal(t.bot.rules.length, 2); assert.equal(t.bot.isEnabled, false)
      await ok(4, 'delete', { botId: t.bot.id })
      const o = await ok(4, 'account_options')
      assert.deepEqual(o.accounts.map(a => [a.accountId, a.botId]), [[135, bot.id], [149, bot2.id], [152, null]])
      bot = await ok(4, 'get', { botId: bot.id }); bot2 = await ok(4, 'get', { botId: bot2.id })
      await bad('bot_not_found', 4, 'get', { botId: t.bot.id })
      await bad('bot_not_found', 5, 'get', { botId: bot.id })
    })
    await test('save_accounts: xung đột, bắt buộc ít nhất một, chuyển tài khoản', async () => {
      const key = id => `${id}:facebook_messenger:`
      await bad('accounts_conflict', 4, 'save_accounts', { botId: bot.id, expected: [], accounts: [ACC(135)] })
      await bad('account_required', 4, 'save_accounts', { botId: bot.id, expected: [key(135)], accounts: [] })
      const r = await ok(4, 'save_accounts', { botId: bot.id, expected: [key(135)], accounts: [ACC(135, { waitSeconds: 30 }), ACC(149), ACC(152, { isEnabled: false })] })
      assert.equal(r.accounts.added, 2); assert.equal(r.accounts.movedFrom.length, 1)
      assert.deepEqual(r.bot.accounts.map(a => [a.accountId, a.waitSeconds, a.isEnabled]), [[135, 30, true], [149, 20, true], [152, 20, false]])
      const keys = [key(149), key(135), key(152)]
      await ok(4, 'save_accounts', { botId: bot.id, expected: keys, accounts: [ACC(135), ACC(149)] })
    })
    await test('runner_config: chỉ bot bật có quy tắc chạy được, tài khoản bật / còn quyền; quy tắc cao hơn bản app thì không giao', async () => {
      let c = await ok(4, 'runner_config')
      assert.deepEqual(c.bots.map(b => b.id), [bot.id]); assert.equal(c.bots[0].revision, bot.revision)
      assert.deepEqual(c.targets.map(t => [t.accountId, t.proxyId, t.waitSeconds]), [[135, null, 20], [149, 9, 20]])
      assert.equal(c.bots[0].rules[0].replyText, undefined, 'không gửi câu trả lời xuống máy')
      await db.query('INSERT INTO public.test_blocked VALUES (149)')
      c = await ok(4, 'runner_config'); assert.deepEqual(c.targets.map(t => t.accountId), [135])
      await db.query('DELETE FROM public.test_blocked')
      await db.query('UPDATE public.auto_keyword_bot_rules SET format_version = 2 WHERE id = $1', [bot.rules[0].id])
      assert.deepEqual((await ok(4, 'runner_config')).bots, [])
      assert.equal((await ok(4, 'runner_config', {}, { ...CLIENT, ruleFormat: 2 })).bots.length, 1)
      const v = await ok(4, 'get', { botId: bot.id }); assert.equal(v.needsUpdate, true); assert.deepEqual(v.rules, []); assert.equal(v.ruleCount, 1)
      await bad('update_required', 4, 'save', { botId: bot.id, expectedRevision: bot.revision, name: 'x', isEnabled: true, rules: [] })
      await bad('update_required', 4, 'create', { name: 'sao 2', startFrom: { kind: 'copy', botId: bot.id }, accounts: [ACC(152)] })
      assert.equal((await ok(4, 'list')).bots.find(b => b.id === bot.id).needsUpdate, true)
      await ok(4, 'set_enabled', { botId: bot.id, isEnabled: false })
      await bad('update_required', 4, 'set_enabled', { botId: bot.id, isEnabled: true })
      await db.query('UPDATE public.auto_keyword_bot_rules SET format_version = 1 WHERE id = $1', [bot.rules[0].id])
      bot = await ok(4, 'set_enabled', { botId: bot.id, isEnabled: true })
      assert.deepEqual((await ok(5, 'runner_config')).bots, [])
    })

    const now = () => Date.now()
    const RES = (q, extra = {}) => ({ accountId: 135, channel: 'facebook_messenger', endpointKey: '', botId: bot.id, botRevision: bot.revision, ruleId: bot.rules[0].id,
      questionKey: q, conversationKey: '1001', customerKey: '1001', customerName: 'My Hu', questionText: 'giá bao nhiêu', questionFirstAt: now() - 30000, questionLastAt: now() - 25000,
      matchedKeywords: ['giá'], runner: 'desktop:1', ...extra })
    let sent
    await test('xin gửi: send kèm câu trả lời + ảnh; xin lại là duplicate; báo sent; báo lại không ghi lần hai', async () => {
      sent = await ok(4, 'runner_reserve', RES('q1'))
      assert.equal(sent.decision, 'send'); assert.equal(sent.replyText, 'Dạ {anh|chị} ơi'); assert.deepEqual(sent.media.map(m => m.url), ['https://r2/a.jpg']); assert.ok(sent.claimToken)
      assert.equal((await ok(4, 'runner_reserve', RES('q1'))).decision, 'duplicate')
      assert.equal((await ok(4, 'runner_reserve', RES('q1', { botId: bot.id }))).decision, 'duplicate')
      await bad('run_not_found', 4, 'runner_report', { runId: sent.runId, claimToken: '00000000-0000-0000-0000-000000000000', status: 'sent' })
      await bad('run_not_found', 5, 'runner_report', { runId: sent.runId, claimToken: sent.claimToken, status: 'sent' })
      await bad('invalid_request', 4, 'runner_report', { runId: sent.runId, claimToken: sent.claimToken, status: 'pending' })
      const r = await ok(4, 'runner_report', { runId: sent.runId, claimToken: sent.claimToken, status: 'sent', steps: [{ kind: 'text', status: 'sent', text: 'Dạ chị ơi' }], data: { route: 'direct' } })
      assert.equal(r.applied, true)
      assert.equal((await ok(4, 'runner_report', { runId: sent.runId, claimToken: sent.claimToken, status: 'send_failed' })).applied, false)
      const row = await one('SELECT * FROM public.auto_keyword_bot_runs WHERE id=$1', [sent.runId]); assert.equal(row.status, 'sent'); assert.ok(row.sent_at); assert.deepEqual(row.matched_keywords, ['giá'])
    })
    await test('xin gửi: hỏi lại cùng mã (mất câu trả lời) nhận lại đúng quyết định; mã khác là trùng; đã báo xong thì là trùng', async () => {
      const requestKey = '11111111-2222-4333-8444-555555555555'
      const a = await ok(4, 'runner_reserve', RES('idem', { requestKey, conversationKey: '1500' }))
      const b = await ok(4, 'runner_reserve', RES('idem', { requestKey, conversationKey: '1500' }))
      assert.deepEqual(a, b); assert.equal(a.claimToken, requestKey)
      assert.equal((await ok(4, 'runner_reserve', RES('idem', { requestKey: '11111111-2222-4333-8444-555555555556' }))).decision, 'duplicate')
      assert.equal((await ok(4, 'runner_reserve', RES('idem', { requestKey: 'x' }))).decision, 'duplicate')
      await ok(4, 'runner_report', { runId: a.runId, claimToken: a.claimToken, status: 'sent' })
      assert.equal((await ok(4, 'runner_reserve', RES('idem', { requestKey }))).decision, 'duplicate')
    })
    await test('xin gửi: rule_changed khi revision cũ / quy tắc tắt; không ghi dòng', async () => {
      assert.equal((await ok(4, 'runner_reserve', RES('q2', { botRevision: bot.revision - 1 }))).decision, 'rule_changed')
      assert.equal((await ok(4, 'runner_reserve', RES('q2', { ruleId: 999999 }))).decision, 'rule_changed')
      assert.equal((await one("SELECT count(*) n FROM public.auto_keyword_bot_runs WHERE question_key='q2'")).n, 0)
    })
    await test('xin gửi: bot tắt / tài khoản không thuộc bot / mất quyền, câu quá cũ, khách loại trừ', async () => {
      const skip = async (q, extra, reason) => { const r = await ok(4, 'runner_reserve', RES(q, extra)); assert.equal(r.decision, 'skip'); assert.equal(r.reason, reason); return r }
      await skip('q3', { accountId: 152 }, 'bot_disabled')
      await db.query('INSERT INTO public.test_blocked VALUES (135)'); await skip('q4', {}, 'bot_disabled'); await db.query('DELETE FROM public.test_blocked')
      const old = await skip('q5', { questionLastAt: now() - 16 * 60000 }, 'question_too_old')
      assert.equal((await one('SELECT status FROM public.auto_keyword_bot_runs WHERE id=$1', [old.runId])).status, 'expired')
      await bad('invalid_request', 4, 'runner_reserve', RES('q6', { accountId: 200 }))
      await bad('invalid_request', 4, 'runner_reserve', RES('q6', { questionLastAt: 'x' }))
      await bad('invalid_request', 4, 'runner_reserve', RES('q6', { channel: 'zalo' }))
      await ok(4, 'exclusion_add', { runId: sent.runId })
      await ok(4, 'exclusion_add', { runId: sent.runId })
      await bad('run_not_found', 5, 'exclusion_add', { runId: sent.runId })
      await skip('q7', {}, 'customer_excluded')
      const items = (await ok(4, 'exclusions', { accountId: 135, channel: 'facebook_messenger' })).items
      assert.deepEqual(items.map(i => [i.value, i.name]), [['1001', 'My Hu']])
      await bad('account_not_found', 5, 'exclusions', { accountId: 135, channel: 'facebook_messenger' })
      assert.deepEqual((await ok(4, 'exclusion_remove', { accountId: 135, channel: 'facebook_messenger', value: '1001' })).items, [])
      assert.equal((await ok(4, 'runner_reserve', RES('q8'))).decision, 'send')
    })
    await test('khoảng cách tối thiểu: theo đoạn chat + quy tắc + tài khoản; send_unknown cũng tính', async () => {
      bot = await ok(4, 'save', { botId: bot.id, expectedRevision: bot.revision, name: bot.name, isEnabled: true, replyWhenStaffAnswered: false, rules: [RULE({ id: bot.rules[0].id, minGapMinutes: 60, mediaFileIds: [] })] })
      const a = await ok(4, 'runner_reserve', RES('g1', { conversationKey: '2002', customerKey: '2002' })); assert.equal(a.decision, 'send')
      const early = await ok(4, 'runner_reserve', RES('g1b', { conversationKey: '2002', customerKey: '2002' })); assert.deepEqual([early.decision, early.reason], ['skip', 'min_gap'], 'lượt đang gửi (chưa báo kết quả) cũng tính')
      await ok(4, 'runner_report', { runId: a.runId, claimToken: a.claimToken, status: 'send_unknown', reasonCode: 'send_unknown' })
      const b = await ok(4, 'runner_reserve', RES('g2', { conversationKey: '2002', customerKey: '2002' })); assert.deepEqual([b.decision, b.reason], ['skip', 'min_gap'])
      assert.equal((await ok(4, 'runner_reserve', RES('g3', { conversationKey: '2003' }))).decision, 'send')
      assert.equal((await ok(4, 'runner_reserve', RES('g2', { accountId: 149, conversationKey: '2002' }))).decision, 'send', 'tài khoản khác có câu riêng')
      await db.query("UPDATE public.auto_keyword_bot_runs SET sent_at = now() - interval '61 minutes' WHERE id = $1", [a.runId])
      const g4 = await ok(4, 'runner_reserve', RES('g4', { conversationKey: '2002' })); assert.equal(g4.decision, 'send')
      await ok(4, 'runner_report', { runId: g4.runId, claimToken: g4.claimToken, status: 'send_failed', reasonCode: 'no_textbox' })
      assert.equal((await ok(4, 'runner_reserve', RES('g5', { conversationKey: '2002' }))).decision, 'send', 'lượt chắc chắn chưa gửi không tính')
    })
    await test('ảnh đã xoá khỏi thư viện: còn chữ thì gửi chữ và báo thiếu; chỉ có ảnh thì media_unavailable', async () => {
      const save = rules => ok(4, 'save', { botId: bot.id, expectedRevision: bot.revision, name: bot.name, isEnabled: true, replyWhenStaffAnswered: false, rules })
      bot = await save([RULE({ id: bot.rules[0].id, mediaFileIds: [1, 2] })])
      await db.query('UPDATE public.auto_media_files SET is_delete = true WHERE id = 1')
      const a = await ok(4, 'runner_reserve', RES('m1', { conversationKey: '3001' })); assert.equal(a.decision, 'send'); assert.equal(a.missingMedia, 1); assert.deepEqual(a.media.map(m => m.mediaFileId), [2])
      bot = await save([RULE({ id: bot.rules[0].id, mediaFileIds: [1], replyText: '' })])
      const b = await ok(4, 'runner_reserve', RES('m2', { conversationKey: '3002' })); assert.deepEqual([b.decision, b.reason], ['skip', 'media_unavailable'])
      await db.query('UPDATE public.auto_media_files SET is_delete = false WHERE id = 1')
      bot = await save([RULE({ id: bot.rules[0].id, mediaFileIds: [] })])
    })
    await test('báo hạn chế: tạm dừng tài khoản 24 giờ, các lượt sau account_paused, config + trang thấy giờ; Chạy lại ngay', async () => {
      const a = await ok(4, 'runner_reserve', RES('p1', { conversationKey: '4001' }))
      const r = await ok(4, 'runner_report', { runId: a.runId, claimToken: a.claimToken, status: 'send_failed', reasonCode: 'request_limit', pause: true })
      const hours = (new Date(r.pausedUntil) - Date.now()) / 3600000; assert.ok(hours > 23.9 && hours < 24.1, String(hours))
      const b = await ok(4, 'runner_reserve', RES('p2', { conversationKey: '4002' })); assert.deepEqual([b.decision, b.reason], ['skip', 'account_paused'])
      assert.ok((await ok(4, 'runner_config')).targets.find(t => t.accountId === 135).pausedUntil)
      const acc = (await ok(4, 'get', { botId: bot.id })).accounts.find(x => x.accountId === 135); assert.ok(acc.pausedUntil); assert.equal(acc.pauseCode, 'request_limit')
      await bad('account_not_found', 5, 'resume', { accountId: 135, channel: 'facebook_messenger' })
      await ok(4, 'resume', { accountId: 135, channel: 'facebook_messenger', endpointKey: '' })
      assert.equal((await ok(4, 'runner_reserve', RES('p3', { conversationKey: '4003' }))).decision, 'send')
      const c = await ok(4, 'runner_reserve', RES('p4', { conversationKey: '4004' }))
      await ok(4, 'runner_report', { runId: c.runId, claimToken: c.claimToken, status: 'sent', pause: true })
      assert.equal((await ok(4, 'runner_config')).targets.find(t => t.accountId === 135).pausedUntil, null, 'gửi được thì không tạm dừng')
    })
    await test('ghi lô không khớp / bỏ qua: trùng bỏ, tài khoản người khác bỏ, chữ lưu, quá 100 dòng bị chặn', async () => {
      const item = (q, extra = {}) => ({ accountId: 135, channel: 'facebook_messenger', questionKey: q, conversationKey: '5001', customerKey: '5001', customerName: 'An', questionText: 'x'.repeat(600), questionLastAt: now(), status: 'no_match', ...extra })
      const r = await ok(4, 'runner_log', { runner: 'desktop:1', items: [item('l1'), item('l1'), item('l2', { status: 'skipped', reasonCode: 'staff_answered', ruleId: bot.rules[0].id, matchedKeywords: ['giá'] }), item('q1'), item('l3', { accountId: 200 }), item('l4', { status: 'sent' }), 'x'] })
      assert.equal(r.inserted, 2)
      const row = await one("SELECT * FROM public.auto_keyword_bot_runs WHERE question_key='l1'"); assert.equal(row.question_text.length, 500); assert.equal(row.status, 'no_match'); assert.equal(row.bot_id, bot.id)
      assert.equal((await one("SELECT rule_name FROM public.auto_keyword_bot_runs WHERE question_key='l2'")).rule_name, 'Hỏi giá')
      await bad('invalid_request', 4, 'runner_log', { items: Array.from({ length: 101 }, (_, i) => item('z' + i)) })
    })
    await test('nhật ký: lọc, tổng, phân trang theo con trỏ không trùng không sót, chi tiết', async () => {
      const vn = d => new Date(d.getTime() + 7 * 3600000).toISOString().slice(0, 10)
      const today = vn(new Date()); const from = vn(new Date(Date.now() - 6 * 86400000))
      const all = []
      let cursor = null
      for (let i = 0; i < 50; i += 1) {
        const p = await ok(4, 'log', { botId: bot.id, from, to: today, limit: 3, cursor })
        all.push(...p.items.map(x => x.runId)); cursor = p.nextCursor
        if (!cursor) { assert.equal(Object.values(p.totals).reduce((a, b) => a + b, 0), all.length); break }
      }
      assert.equal(new Set(all).size, all.length); assert.ok(all.length >= 15); assert.equal(cursor, null)
      assert.equal(all.length, (await one('SELECT count(*) n FROM public.auto_keyword_bot_runs WHERE bot_id=$1', [bot.id])).n)
      const skipped = await ok(4, 'log', { botId: bot.id, from: today, to: today, outcome: 'skipped' }); assert.ok(skipped.items.length); assert.ok(skipped.items.every(i => ['skipped', 'expired'].includes(i.status)))
      const acc = await ok(4, 'log', { botId: bot.id, from: today, to: today, accountId: 149 }); assert.ok(acc.items.length && acc.items.every(i => i.accountId === 149))
      const rule = await ok(4, 'log', { botId: bot.id, from: today, to: today, ruleId: bot.rules[0].id }); assert.ok(rule.items.every(i => i.ruleId === bot.rules[0].id))
      await bad('range_invalid', 4, 'log', { botId: bot.id, from: '2026-01-01', to: '2026-11-30' })
      await bad('range_invalid', 4, 'log', { botId: bot.id, from: 'x', to: today })
      await bad('range_invalid', 4, 'log', { botId: bot.id, from: today, to: from })
      await bad('invalid_request', 4, 'log', { botId: bot.id, from: today, to: today, cursor: { at: 'x', id: 1 } })
      const d = await ok(4, 'log_detail', { runId: sent.runId }); assert.equal(d.steps[0].text, 'Dạ chị ơi'); assert.equal(d.excluded, false); assert.equal(d.accountName, 'fb LD')
      await bad('run_not_found', 5, 'log_detail', { runId: sent.runId })
      await bad('bot_not_found', 5, 'log', { botId: bot.id, from: today, to: today })
    })
    await test('job dọn: sending quá 10 phút thành không rõ; báo muộn vẫn nhận; quá 90 ngày xoá', async () => {
      const a = await ok(4, 'runner_reserve', RES('j1', { conversationKey: '6001' }))
      await db.query("UPDATE public.auto_keyword_bot_runs SET updated_at = now() - interval '11 minutes' WHERE id=$1", [a.runId])
      await db.query("UPDATE public.auto_keyword_bot_runs SET created_at = now() - interval '91 days' WHERE question_key='l1'")
      const m = (await one('SELECT private.aka_agent_keyword_bot_maintenance() v')).v
      assert.ok(m.runnerLost >= 1); assert.equal(m.deleted, 1)
      const row = await one('SELECT status, reason_code, sent_at FROM public.auto_keyword_bot_runs WHERE id=$1', [a.runId]); assert.deepEqual([row.status, row.reason_code], ['send_unknown', 'runner_lost']); assert.ok(row.sent_at)
      assert.equal((await ok(4, 'runner_report', { runId: a.runId, claimToken: a.claimToken, status: 'sent' })).applied, true)
    })
    await test('báo kết quả vẫn nhận khi công tắc vừa tắt; xin gửi thì không', async () => {
      const a = await ok(4, 'runner_reserve', RES('off1', { conversationKey: '7001' }))
      await setting({ channels: { facebook_messenger: { audience: 'off' } } })
      await bad('not_enabled', 4, 'runner_reserve', RES('off2'))
      assert.equal((await ok(4, 'runner_report', { runId: a.runId, claimToken: a.claimToken, status: 'sent' })).applied, true)
      await setting({ channels: { facebook_messenger: { audience: 'all' } } })
    })
    await test('hai nơi xin gửi cùng câu hỏi cùng lúc: đúng một nơi được gửi; khoảng cách cũng đúng khi hai câu đến cùng lúc', async () => {
      const a = await cluster.connect(); const b = await cluster.connect()
      const rs = await Promise.all([call(4, 'runner_reserve', RES('race', { conversationKey: '8001' }), CLIENT, a), call(4, 'runner_reserve', RES('race', { conversationKey: '8001' }), CLIENT, b)])
      assert.deepEqual(rs.map(r => r.data.decision).sort(), ['duplicate', 'send'])
      const creates = await Promise.all([call(6, 'create', { name: 'Trùng', accounts: [ACC(300)] }, CLIENT, a), call(6, 'create', { name: 'trùng', accounts: [ACC(300)] }, CLIENT, b)])
      assert.deepEqual(creates.map(c => c.ok ? 'ok' : c.code).sort(), ['name_taken', 'ok'])
      await a.end(); await b.end()
    })
    await test('tối đa 50 bot; action lạ bị từ chối; payload không phải object vẫn an toàn', async () => {
      for (let i = 0; i < 49; i += 1) await db.query("INSERT INTO public.auto_keyword_bots (organization_id, staff_id, name) VALUES (2, 6, $1)", ['b' + i])
      await bad('bot_limit', 6, 'create', { name: 'thêm', accounts: [ACC(300)] })
      await bad('invalid_request', 4, 'drop_everything', { botId: bot.id })
      await db.query('BEGIN'); await db.query("SELECT set_config('test.staff','4',true)"); await db.query('SET LOCAL ROLE aka_agent_desktop')
      const v = (await db.query("SELECT public.aka_agent_desktop_keyword_bot('list','[1]'::jsonb) v")).rows[0].v; await db.query('ROLLBACK')
      assert.equal(v.code, 'not_enabled')
    })
    await test('xoá bot: tài khoản về chưa dùng bot, nhật ký còn', async () => {
      await ok(4, 'delete', { botId: bot.id })
      assert.equal((await one('SELECT count(*) n FROM public.auto_keyword_bot_targets WHERE bot_id=$1', [bot.id])).n, 0)
      assert.ok((await one('SELECT count(*) n FROM public.auto_keyword_bot_runs WHERE bot_id=$1', [bot.id])).n > 0)
      assert.ok((await ok(4, 'list')).unassignedAccounts.some(a => a.accountId === 135))
    })
    await test('câu chậm: xin gửi dùng chỉ mục khoảng cách, nhật ký dùng chỉ mục theo bot', async () => {
      await db.query(`INSERT INTO public.auto_keyword_bot_runs (account_id, channel, organization_id, staff_id, bot_id, rule_id, question_key, conversation_key, status, sent_at, created_at)
        SELECT 1000 + g % 50, 'facebook_messenger', 1, 4, 100 + g % 50, 1, 'bulk' || g, (g % 200)::text, 'sent', now(), now() - (g || ' seconds')::interval FROM generate_series(1, 40000) g`)
      await db.query('ANALYZE public.auto_keyword_bot_runs')
      const plan = async sql => JSON.stringify((await db.query('EXPLAIN (FORMAT JSON) ' + sql)).rows[0]['QUERY PLAN'])
      assert.match(await plan("SELECT 1 FROM public.auto_keyword_bot_runs x WHERE x.account_id=1001 AND x.channel='facebook_messenger' AND x.endpoint_key='' AND x.conversation_key='51' AND x.rule_id=1 AND x.sent_at > now() - interval '1 hour'"), /idx_auto_keyword_bot_runs_rule_gap/)
      assert.match(await plan("SELECT 1 FROM public.auto_keyword_bot_runs r WHERE r.bot_id=101 AND r.created_at >= now() - interval '7 days' AND r.created_at < now() ORDER BY r.created_at DESC, r.id DESC LIMIT 51"), /idx_auto_keyword_bot_runs_bot_page/)
      assert.match(await plan("SELECT 1 FROM public.auto_keyword_bot_runs x WHERE x.status='sending' AND x.updated_at < now()"), /idx_auto_keyword_bot_runs_sending/)
    })
    await test('gỡ sạch rồi apply lại', async () => {
      await apply(DOWN)
      assert.equal((await one("SELECT count(*) n FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND relname LIKE 'auto_keyword_bot%'")).n, 0)
      assert.equal((await one("SELECT count(*) n FROM pg_proc WHERE proname LIKE '%keyword_bot%'")).n, 0)
      assert.equal((await one("SELECT count(*) n FROM cron.job")).n, 0)
      assert.equal((await one("SELECT count(*) n FROM public.auto_system_settings")).n, 0)
      await apply(UP)
    })
    await db.end()
  } finally { cluster.stop() }
  console.log(`\n${pass} đạt, ${failures.length} hỏng`)
  if (failures.length) process.exit(1)
}
main().catch(e => { console.error(e); process.exit(1) })
