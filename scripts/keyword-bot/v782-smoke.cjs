#!/usr/bin/env node
// Bài kiểm V782 (Bot từ khoá: kênh tin nhắn TikTok) trên PostgreSQL 17 cục bộ: dựng V692 thật + phần TikTok của V758, apply / gỡ V782,
// công tắc, quyền theo tiktok.campaigns, app cũ không thấy kênh TikTok, bot gán cả Facebook lẫn TikTok, xin gửi / báo / nhật ký kênh TikTok.
//   LC_ALL=C node scripts/keyword-bot/v782-smoke.cjs   (pg lấy từ akaAgentChatApi cạnh repo, hoặc CHAT_REPO=…)
'use strict'
const fs = require('node:fs')
const path = require('node:path')
const assert = require('node:assert/strict')
const crypto = require('node:crypto')
const ROOT = path.resolve(__dirname, '../..')
const { startCluster, requireFrom } = require('../fixtures/campaign-outcome-engine/pg-fixture.cjs')
requireFrom('pg').types.setTypeParser(20, Number)
const { FIXTURE, UP: V692, CLIENT, TIKTOK_CLIENT: NEW_CLIENT, TIKTOK_FIXTURE: V758_PART, callRpc } = require('./db-fixture.cjs')
const V782 = require('../build-v782-sql.cjs')
const read = file => fs.readFileSync(path.join(ROOT, 'migrations', file), 'utf8')
const UP = read('migration_v782_keyword_bot_tiktok.sql')
const DOWN = read('rollback_v782_keyword_bot_tiktok.sql')
const md5 = value => crypto.createHash('md5').update(value).digest('hex')


let pass = 0
const failures = []
const test = async (name, fn) => { try { await fn(); pass += 1; console.log('  ok  ' + name) } catch (e) { failures.push(name); console.log('FAIL  ' + name + '\n      ' + (e.stack || e.message).split('\n').slice(0, 6).join('\n      ')) } }
const KW = keywords => ({ join: 'and', field: 'message', operator: 'contains', quantifier: 'any', keywords })
const RULE = { name: 'Hỏi giá', isEnabled: true, conditions: [KW(['giá'])], matchWholeWord: true, matchIgnoreAccents: true, replyText: 'Dạ giá đây', mediaFileIds: [], minGapMinutes: 0 }

async function main() {
  const cluster = startCluster({ port: 55782, label: 'aka-v782-' })
  try {
    const db = await cluster.connect()
    await db.query(FIXTURE)
    await db.query(V692)
    await db.query("INSERT INTO supabase_migrations.schema_migrations VALUES ('20261130074308', 'migration_v692_keyword_bot', null)")
    const apply = async sql => { try { await db.query(sql) } catch (e) { await db.query('ROLLBACK').catch(() => {}); throw e } }
    const call = (staff, action, payload = {}, client = NEW_CLIENT) => callRpc(db, staff, action, payload, client)
    const ok = async (...a) => { const v = await call(...a); assert.equal(v.ok, true, JSON.stringify(v)); return v.data }
    const bad = async (code, ...a) => { const v = await call(...a); assert.equal(v.ok, false, 'phải bị từ chối: ' + JSON.stringify(v).slice(0, 300)); assert.equal(v.code, code, JSON.stringify(v)); return v }
    const one = async (sql, args = []) => (await db.query(sql, args)).rows[0]
    const setting = async () => JSON.parse((await one("SELECT value FROM public.auto_system_settings WHERE key = 'keyword_bot'")).value)
    const setChannels = channels => db.query("UPDATE public.auto_system_settings SET value = $1 WHERE key = 'keyword_bot'", [JSON.stringify({ channels })])
    const fnMd5 = async name => (await one("SELECT md5(p.prosrc) m FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'private' AND p.proname = $1", [name])).m
    const ACC = (id, channel) => ({ accountId: id, channel, endpointKey: '', isEnabled: true, waitSeconds: 20 })
    await setChannels({ facebook_messenger: { audience: 'all', organizationIds: [] } })

    await test('file SQL đúng bộ sinh; block đúng file nguồn', async () => {
      assert.equal(UP, V782.up); assert.equal(DOWN, V782.down)
      assert.equal(V782.BLOCKS[1].code, fs.readFileSync(path.join(__dirname, 'tiktok/tiktok-dm-reply.block.js'), 'utf8').trim() + '\n')
    })
    await test('thiếu V758 / thiếu element tiktok_captcha: từ chối', async () => {
      await assert.rejects(apply(UP), /needs V758/)
      await db.query(V758_PART)
      await assert.rejects(apply(UP), /needs elements: tiktok_captcha/)
      await db.query("INSERT INTO public.auto_elements (name, xpath, category, is_builtin) VALUES ('tiktok_captcha', '//*[@id=''captcha-verify-container'']', 'tiktok', true)")
    })
    await test('hàm V692 bị sửa tay: từ chối', async () => {
      await db.query("CREATE OR REPLACE FUNCTION private.aka_agent_keyword_bot_owned_account(p_staff_id bigint, p_organization_id bigint, p_account_id bigint, p_channel text) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'pg_catalog', 'pg_temp' AS $f$ SELECT false $f$")
      await assert.rejects(apply(UP), /functions changed since V692/)
      await db.query(V782.down.match(/CREATE OR REPLACE FUNCTION private\.aka_agent_keyword_bot_owned_account[\s\S]*?\$function\$;/)[0])
      assert.equal(await fnMd5('aka_agent_keyword_bot_owned_account'), 'f3a594d1c31d9c563f4350836ee1eba0')
    })
    await test('apply: công tắc TikTok off, kênh Facebook giữ nguyên "all"; block + element; quyền hàm không đổi', async () => {
      await apply(UP)
      const s = await setting()
      assert.deepEqual(s.channels.tiktok_dm, { audience: 'off', organizationIds: [] }); assert.equal(s.channels.facebook_messenger.audience, 'all')
      assert.equal((await one("SELECT count(*) n FROM public.auto_blocks WHERE name LIKE '[bot] tiktok_dm_%' AND category = 'tiktok'")).n, 2)
      assert.equal((await one("SELECT count(*) n FROM public.auto_elements WHERE name LIKE 'TiktokDm%'")).n, 7)
      for (const block of V782.BLOCKS) assert.equal((await one('SELECT md5(code) m FROM public.auto_blocks WHERE name = $1', [block.name])).m, md5(block.code))
      await db.query('BEGIN'); await db.query('SET LOCAL ROLE aka_agent_desktop')
      await assert.rejects(db.query('SELECT private.aka_agent_keyword_bot_channels(1, 4)'), /permission denied/)
      await db.query('ROLLBACK')
    })
    await test('apply lần hai / đã có trong sổ: từ chối', async () => {
      await assert.rejects(apply(UP), /functions changed since V692/)
      await db.query("INSERT INTO supabase_migrations.schema_migrations VALUES ('20261214999999', 'migration_v782_keyword_bot_tiktok', null)")
      await assert.rejects(apply(UP), /already recorded/)
      await db.query("DELETE FROM supabase_migrations.schema_migrations WHERE version = '20261214999999'")
    })
    await test('công tắc TikTok off: chỉ Facebook, cả app mới', async () => {
      assert.deepEqual((await ok(4, 'access')).channels, ['facebook_messenger'])
    })
    await test('công tắc TikTok mở: kênh theo tiktok.campaigns + gói; app cũ không thấy TikTok', async () => {
      await setChannels({ facebook_messenger: { audience: 'all' }, tiktok_dm: { audience: 'orgs', organizationIds: [1, 3] } })
      assert.deepEqual((await ok(4, 'access')).channels.sort(), ['facebook_messenger', 'tiktok_dm'])
      assert.deepEqual((await ok(4, 'access', {}, CLIENT)).channels, ['facebook_messenger'], 'app cũ')
      assert.deepEqual((await ok(7, 'access')).channels, [], 'tổ chức 3 không bật tiktok.campaigns, chỉ gói Zalo')
      await db.query("UPDATE public.auto_system_settings SET value = '{\"organizationIds\":[1,3]}' WHERE key = 'tiktok.campaigns'")
      assert.deepEqual((await ok(7, 'access')).channels, ['tiktok_dm'], 'tổ chức 3 bật TikTok, có gói akaAgent (Zalo)')
      await db.query("UPDATE public.org_organization_product SET is_deleted = true WHERE organization_id = 3")
      assert.deepEqual((await ok(7, 'access')).channels, [], 'hết gói akaAgent')
      await db.query("UPDATE public.org_organization_product SET is_deleted = false WHERE organization_id = 3")
      await db.query("UPDATE public.auto_system_settings SET value = '{\"organizationIds\":[1]}' WHERE key = 'tiktok.campaigns'")
      await setChannels({ facebook_messenger: { audience: 'all' }, tiktok_dm: { audience: 'admin_akabiz' } })
      assert.deepEqual((await ok(5, 'access')).channels, ['facebook_messenger'])
      await setChannels({ facebook_messenger: { audience: 'all' }, tiktok_dm: { audience: 'all' } })
      assert.deepEqual((await ok(5, 'access')).channels.sort(), ['facebook_messenger', 'tiktok_dm'])
    })
    let bot
    await test('tài khoản chọn được: TikTok của nhân viên ở kênh tiktok_dm, Facebook ở kênh Facebook; tài khoản sai kênh bị từ chối', async () => {
      const o = await ok(4, 'account_options')
      const byChannel = o.accounts.map(a => `${a.channel}:${a.accountId}`).sort()
      assert.ok(byChannel.includes('tiktok_dm:14842')); assert.ok(byChannel.includes('facebook_messenger:135'))
      assert.ok(!byChannel.includes('tiktok_dm:135') && !byChannel.includes('facebook_messenger:14842') && !byChannel.includes('tiktok_dm:14843') && !byChannel.includes('tiktok_dm:14844'))
      assert.ok(!(await ok(4, 'account_options', {}, CLIENT)).accounts.some(a => a.channel === 'tiktok_dm'), 'app cũ không thấy tài khoản TikTok')
      await bad('account_not_found', 4, 'create', { name: 'Sai', accounts: [ACC(14842, 'facebook_messenger')] })
      await bad('account_not_found', 4, 'create', { name: 'Sai', accounts: [ACC(135, 'tiktok_dm')] })
      await bad('account_not_found', 4, 'create', { name: 'Sai', accounts: [ACC(14844, 'tiktok_dm')] })
      assert.equal((await bad('account_not_found', 4, 'create', { name: 'Sai', accounts: [ACC(14843, 'tiktok_dm')] })).message, 'Không tìm thấy tài khoản.')
    })
    await test('một bot gán cả Facebook lẫn TikTok; runner_config giao cả hai cho app mới, chỉ Facebook cho app cũ', async () => {
      bot = (await ok(4, 'create', { name: 'Bot chung', isEnabled: true, startFrom: { kind: 'template' }, rules: [RULE], accounts: [ACC(135, 'facebook_messenger'), ACC(14842, 'tiktok_dm')] })).bot
      const c = await ok(4, 'runner_config')
      assert.deepEqual(c.targets.map(t => `${t.channel}:${t.accountId}`).sort(), ['facebook_messenger:135', 'tiktok_dm:14842'])
      const old = await ok(4, 'runner_config', {}, CLIENT)
      assert.deepEqual(old.targets.map(t => t.channel), ['facebook_messenger'])
      const view = await ok(4, 'get', { botId: bot.id })
      assert.deepEqual(view.accounts.map(a => a.channel).sort(), ['facebook_messenger', 'tiktok_dm'])
      const oldView = await ok(4, 'get', { botId: bot.id }, CLIENT)
      assert.deepEqual(oldView.accounts.map(a => a.channel), ['facebook_messenger'], 'trang của app cũ chỉ thấy phần Facebook')
    })
    await test('trang app cũ lưu danh sách tài khoản không làm mất tài khoản TikTok', async () => {
      const key = '135:facebook_messenger:'
      await ok(4, 'save_accounts', { botId: bot.id, expected: [key], accounts: [{ ...ACC(135, 'facebook_messenger'), waitSeconds: 30 }] }, CLIENT)
      const view = await ok(4, 'get', { botId: bot.id })
      assert.deepEqual(view.accounts.map(a => `${a.channel}:${a.accountId}`).sort(), ['facebook_messenger:135', 'tiktok_dm:14842'])
    })
    await test('kênh TikTok: xin gửi, trùng, báo kết quả với lý do riêng TikTok, nhật ký không khớp, loại trừ khách', async () => {
      bot = await ok(4, 'get', { botId: bot.id })
      const now = Date.now()
      const RES = (q, extra = {}) => ({ accountId: 14842, channel: 'tiktok_dm', endpointKey: '', botId: bot.id, botRevision: bot.revision, ruleId: bot.rules[0].id,
        questionKey: q, conversationKey: '7040416799246484481', customerKey: '7040416799246484481', customerName: null, questionText: 'giá bao nhiêu vậy',
        questionFirstAt: now - 30000, questionLastAt: now - 25000, matchedKeywords: ['giá'], runner: 'desktop:1', ...extra })
      const sent = await ok(4, 'runner_reserve', RES('7719047784254735873'))
      assert.equal(sent.decision, 'send'); assert.equal(sent.replyText, 'Dạ giá đây')
      assert.equal((await ok(4, 'runner_reserve', RES('7719047784254735873'))).decision, 'duplicate')
      // Cùng mã tin ở kênh Facebook của tài khoản khác không đụng nhau.
      assert.equal((await ok(4, 'runner_reserve', { ...RES('7719047784254735873'), accountId: 135, channel: 'facebook_messenger', conversationKey: '1001', customerKey: '1001' })).decision, 'send')
      const r = await ok(4, 'runner_report', { runId: sent.runId, claimToken: sent.claimToken, status: 'send_failed', reasonCode: 'blocked_by_tiktok', customerName: 'KE77299', steps: [{ kind: 'text', status: 'failed', text: 'Dạ giá đây' }] })
      assert.equal(r.applied, true)
      const row = await one('SELECT channel, status, reason_code, customer_name FROM public.auto_keyword_bot_runs WHERE id = $1', [sent.runId])
      assert.deepEqual(row, { channel: 'tiktok_dm', status: 'send_failed', reason_code: 'blocked_by_tiktok', customer_name: 'KE77299' })
      await ok(4, 'runner_log', { runner: 'desktop:1', items: [{ ...RES('7719048620666455570'), questionText: 'còn hàng k', status: 'no_match', reasonCode: 'no_match', ruleId: null, matchedKeywords: [] }] })
      assert.equal((await one("SELECT status FROM public.auto_keyword_bot_runs WHERE question_key = '7719048620666455570'")).status, 'no_match')
      // App cũ (chỉ hiểu Facebook) ghi dòng kênh TikTok: DB bỏ qua.
      assert.equal((await ok(4, 'runner_log', { runner: 'desktop:1', items: [{ ...RES('7719048620666455571'), status: 'no_match', reasonCode: 'no_match', ruleId: null, matchedKeywords: [] }] }, CLIENT)).inserted, 0)
      await ok(4, 'exclusion_add', { runId: sent.runId })
      const skip = await ok(4, 'runner_reserve', RES('7719048620666455599'))
      assert.equal(skip.decision, 'skip'); assert.equal(skip.reason, 'customer_excluded')
      assert.deepEqual((await ok(4, 'exclusions', { accountId: 14842, channel: 'tiktok_dm' })).items.map(i => [i.value, i.name]), [['7040416799246484481', 'KE77299']])
      const log = await ok(4, 'log', { botId: bot.id, from: new Date(now - 86400000).toISOString().slice(0, 10), to: new Date(now + 86400000).toISOString().slice(0, 10) })
      assert.ok(log.items.some(item => item.channel === 'tiktok_dm' && item.reasonCode === 'blocked_by_tiktok'))
    })
    await test('tắt kênh TikTok: không giao TikTok, xin gửi TikTok bị từ chối, Facebook vẫn chạy; báo kết quả vẫn nhận', async () => {
      const pending = await ok(4, 'runner_reserve', { accountId: 14842, channel: 'tiktok_dm', endpointKey: '', botId: bot.id, botRevision: bot.revision, ruleId: bot.rules[0].id,
        questionKey: 'tk-late', conversationKey: '1', customerKey: '1', questionText: 'giá', questionFirstAt: Date.now() - 1000, questionLastAt: Date.now() - 1000, matchedKeywords: ['giá'], runner: 'd' })
      await setChannels({ facebook_messenger: { audience: 'all' }, tiktok_dm: { audience: 'off' } })
      assert.deepEqual((await ok(4, 'runner_config')).targets.map(t => t.channel), ['facebook_messenger'])
      await bad('invalid_request', 4, 'runner_reserve', { accountId: 14842, channel: 'tiktok_dm', endpointKey: '', botId: bot.id, botRevision: bot.revision, ruleId: bot.rules[0].id,
        questionKey: 'tk-off', conversationKey: '1', customerKey: '1', questionText: 'giá', questionFirstAt: Date.now(), questionLastAt: Date.now(), matchedKeywords: ['giá'], runner: 'd' })
      assert.equal((await ok(4, 'runner_report', { runId: pending.runId, claimToken: pending.claimToken, status: 'sent' })).applied, true)
      await setChannels({ facebook_messenger: { audience: 'all' }, tiktok_dm: { audience: 'all' } })
    })
    await test('gỡ: còn tài khoản TikTok trong bot thì dừng; bỏ ra thì gỡ được, hàm về đúng V692, công tắc bỏ kênh TikTok; apply lại được', async () => {
      await assert.rejects(apply(DOWN), /còn tài khoản TikTok/)
      await ok(4, 'save_accounts', { botId: bot.id, expected: ['135:facebook_messenger:', '14842:tiktok_dm:'], accounts: [ACC(135, 'facebook_messenger')] })
      await apply(DOWN)
      assert.equal(await fnMd5('aka_agent_keyword_bot_channels'), '4481f2b903a4ca354537a92d8c0f19df')
      assert.equal(await fnMd5('aka_agent_keyword_bot_owned_account'), 'f3a594d1c31d9c563f4350836ee1eba0')
      assert.equal(await fnMd5('aka_agent_keyword_bot_error_message'), '845fe1d7a02af0ede79c33b505dc064a')
      assert.deepEqual(Object.keys((await setting()).channels), ['facebook_messenger'])
      assert.equal((await one("SELECT count(*) n FROM public.auto_blocks WHERE name LIKE '[bot] tiktok_dm_%'")).n, 0)
      assert.deepEqual((await ok(4, 'access')).channels, ['facebook_messenger'])
      await apply(UP)
      assert.equal((await setting()).channels.tiktok_dm.audience, 'off')
    })
    await db.end()
  } finally { cluster.stop() }
  console.log(`\n${pass} đạt, ${failures.length} hỏng`)
  process.exit(failures.length ? 1 : 0)
}
main().catch(e => { console.error(e); process.exit(1) })
