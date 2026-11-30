#!/usr/bin/env node
// Trang Bot từ khoá thật với dữ liệu giả lập nhiều và chữ lạ (Chrome thật nối RPC V692 thật trên PG17): tràn ngang, thời gian mở, chữ khách gõ chứa HTML / chữ dài / phải sang trái,
// rồi bấm và gõ ngẫu nhiên khắp trang có chèn lỗi máy chủ.
//   CHAT_REPO=<akaAgentChatApi> LC_ALL=C node scripts/keyword-bot/run-keyword-bot-ui-stress.cjs [--seed 1] [--steps 500]     KEYWORD_BOT_UI_SHOTS=<thư mục> để chụp
'use strict'
const assert = require('node:assert/strict')
const { mkdtempSync, writeFileSync, mkdirSync, rmSync } = require('node:fs')
const { join } = require('node:path'); const { tmpdir } = require('node:os')
const { build } = require('esbuild'); const { chromium } = require('playwright')
const { startCluster, requireFrom } = require('../fixtures/campaign-outcome-engine/pg-fixture.cjs')
requireFrom('pg').types.setTypeParser(20, Number)
const { FIXTURE, UP, callRpc } = require('./db-fixture.cjs')
const arg = (name, fallback) => { const i = process.argv.indexOf('--' + name); return i > 0 ? Number(process.argv[i + 1]) : fallback }
function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296 } }
const CH = 'facebook_messenger'
const ODD = ['<img src=x onerror="window.__xss=1">', '<script>window.__xss=1</script>', 'x'.repeat(480), 'مرحبا كم السعر', '😀'.repeat(200), 'dòng 1\ndòng 2\ndòng 3\ndòng 4\ndòng 5', '   ', '"\'`&lt;', 'https://shop.vn/' + 'a'.repeat(400), 'giá', 'Giá bao nhiêu vậy shop ơi cho em hỏi với', '‮gnohk', '${1+1} {{x}} #{FULL_NAME}', '中文价格多少', 'ﷺ'.repeat(50)]
async function main() {
  const directory = mkdtempSync(join(tmpdir(), 'akaagent-kw-stress-')); const shots = process.env.KEYWORD_BOT_UI_SHOTS || ''; if (shots) mkdirSync(shots, { recursive: true })
  await build({ entryPoints: [join(__dirname, 'keyword-bot-ui-smoke.tsx')], outdir: directory, bundle: true, platform: 'browser', format: 'iife', jsx: 'automatic', target: 'chrome120', define: { 'process.env.NODE_ENV': '"development"', 'import.meta.url': '"file:///akaagent/smoke/TopBar.tsx"' }, loader: { '.png': 'dataurl', '.svg': 'dataurl', '.jpg': 'dataurl', '.woff2': 'dataurl', '.woff': 'dataurl', '.ttf': 'dataurl' }, logLevel: 'warning' })
  writeFileSync(join(directory, 'index.html'), '<!doctype html><html lang="vi"><meta charset="utf-8"><link rel="stylesheet" href="keyword-bot-ui-smoke.css"><body><div id="root"></div><script src="keyword-bot-ui-smoke.js"></script></body></html>')
  const cluster = startCluster({ port: 55703, label: 'aka-v692-uistress-', timeoutMs: 1_800_000 })
  const browser = await chromium.launch(process.env.KEYWORD_BOT_UI_CHROMIUM ? { executablePath: process.env.KEYWORD_BOT_UI_CHROMIUM } : { channel: 'chrome' })
  const failures = []; let cases = 0
  const test = async (name, fn) => { try { const extra = await fn(); cases += 1; console.log('  ok  ' + name + (extra ? ` (${extra})` : '')) } catch (e) { failures.push(name); console.log('FAIL  ' + name + '\n      ' + (e.stack || e.message).split('\n').slice(0, 7).join('\n      ')) } }
  try {
    const db = await cluster.connect(); await db.query(FIXTURE); await db.query(UP)
    await db.query("UPDATE public.auto_system_settings SET value = '{\"channels\":{\"facebook_messenger\":{\"audience\":\"all\"}}}' WHERE key = 'keyword_bot'")
    await db.query("INSERT INTO public.auto_accounts SELECT 9000 + n, 4, 1, CASE n % 5 WHEN 0 THEN 'Tài khoản tên rất dài ' || repeat('dài ', 20) || n WHEN 1 THEN '<b>acc ' || n || '</b>' WHEN 2 THEN '😀 fb ' || n ELSE 'fb ' || n END, 'facebook', CASE WHEN n % 4 = 0 THEN 'checkpoint' ELSE 'đã đăng nhập' END, false, null FROM generate_series(0, 79) n")
    await db.query("INSERT INTO public.auto_media_files (id, original_name, cloud_url, mime_type, size_bytes, staff_id) SELECT 100 + n, repeat('ảnh tên dài ', 10) || n || '.jpg', 'https://r2/m' || n || '.jpg', 'image/jpeg', 1000, 4 FROM generate_series(1, 30) n")
    const must = async (action, payload) => { const v = await callRpc(db, 4, action, payload); if (!v.ok) throw new Error(action + JSON.stringify(v).slice(0, 300)); return v.data }
    const target = id => ({ accountId: id, channel: CH, endpointKey: '', isEnabled: id % 3 !== 0, waitSeconds: 10 })
    const rule = n => ({ name: n % 7 === 0 ? `Quy tắc ${n} ` + 'tên dài '.repeat(20) : `Quy tắc ${n}`, isEnabled: n % 2 === 0, matchWholeWord: true, matchIgnoreAccents: true, replyText: ODD[n % ODD.length].trim() || 'Dạ', minGapMinutes: n, mediaFileIds: n % 3 ? [] : Array.from({ length: 10 }, (_x, i) => 101 + i), conditions: Array.from({ length: 1 + n % 10 }, (_x, c) => ({ join: c % 2 ? 'or' : 'and', field: 'message', operator: c % 4 === 3 ? 'not_contains' : 'contains', quantifier: c % 2 ? 'all' : 'any', keywords: Array.from({ length: 1 + (n * 7 + c) % 50 }, (_y, k) => (k % 9 === 0 ? 'từ khoá dài '.repeat(7) : k % 5 === 0 ? '😀' + k : 'từ ' + k)) })) })
    const bots = []
    for (let i = 0; i < 50; i += 1) bots.push((await must('create', { name: i % 6 === 0 ? `Bot ${i} ` + 'tên rất dài '.repeat(12) : i === 3 ? '<img src=x onerror="window.__xss=1">' : 'Bot ' + i, isEnabled: i % 2 === 0, accounts: i === 49 ? Array.from({ length: 20 }, (_x, k) => target(9040 + k)) : i < 30 ? [target(9000 + i)] : [target(9000 + i)].slice(0, 1), rules: i === 49 ? Array.from({ length: 50 }, (_x, n) => rule(n)) : i % 3 ? [rule(i)] : [] })).bot)
    const big = bots[49]; const statuses = ['sent', 'partial', 'no_match', 'skipped', 'expired', 'send_failed', 'send_unknown', 'sending']
    const r0 = rng(5)
    for (let i = 0; i < 2000; i += 1) await db.query(`INSERT INTO public.auto_keyword_bot_runs (account_id, channel, organization_id, staff_id, bot_id, rule_id, rule_name, question_key, conversation_key, customer_key, customer_name, question_text, status, reason_code, steps, error_message, matched_keywords, created_at, claim_token)
      VALUES ($1,$2,1,4,$3,$4,$5,$6,$7,$7,$8,$9,$10,$11,$12,$13,$14, now() - $15 * interval '1 minute', gen_random_uuid())`, [9040 + i % 20, CH, big.id, big.rules[i % 50].id, big.rules[i % 50].name, 'k' + i, '1000' + (i % 300), i % 6 ? ODD[i % ODD.length].slice(0, 190) : null, i % 9 ? ODD[(i * 3) % ODD.length].slice(0, 490) : null, statuses[i % 8], ['no_match', 'staff_answered', 'min_gap', 'request_limit', 'send_unknown', 'ma_la_chua_biet', null][i % 7], JSON.stringify(i % 4 ? [{ kind: 'text', status: 'sent', text: ODD[i % ODD.length].slice(0, 490) }, ...Array.from({ length: i % 11 }, (_x, k) => ({ kind: 'image', status: ['sent', 'failed', 'skipped', 'unknown'][k % 4], fileName: 'ảnh ' + 'dài '.repeat(25), url: k % 2 ? 'https://r2/m1.jpg' : undefined }))] : []), i % 10 ? null : 'Lỗi ' + 'x'.repeat(400), ['từ 1', '😀'], Math.floor(r0() * 4000)])
    for (let i = 0; i < 400; i += 1) await db.query("INSERT INTO public.auto_keyword_bot_exclusions (account_id, channel, kind, value, name) VALUES (9040, $1, 'customer', $2, $3) ON CONFLICT DO NOTHING", [CH, '1000' + i, i % 5 ? ODD[i % ODD.length].slice(0, 190) : null])
    let queue = Promise.resolve(); let chaos = 0; const r = rng(arg('seed', 1) * 977)
    const rpc = (action, payload) => { const run = queue.then(async () => { if (chaos && r() < chaos) return r() < 0.5 ? { ok: false, code: 'network', message: 'Không kết nối được máy chủ. Vui lòng thử lại.' } : { ok: false, code: 'revision_conflict', message: 'Bot vừa được sửa ở nơi khác. Tải lại rồi sửa lại.' }; try { return await callRpc(db, 4, action, payload) } catch (e) { rpcErrors.push(`${action}: ${e.message} ${JSON.stringify(payload).slice(0, 200)}`); return { ok: false, code: 'network', message: 'Không kết nối được máy chủ. Vui lòng thử lại.' } } }); queue = run.catch(() => {}); return run }
    const rpcErrors = []
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64')
    const states = { ready: true, enabled: true, items: Array.from({ length: 20 }, (_x, i) => ({ accountId: 9040 + i, channel: CH, endpointKey: '', state: ['running', 'starting', 'not_logged_in', 'page_identity', 'checkpoint', 'open_failed', 'not_hearing', 'restricted', 'waiting_session', 'paused'][i % 10], until: i % 10 === 7 ? new Date(Date.now() + 5e7).toISOString() : null })) }
    const open = async (options = {}) => {
      const context = await browser.newContext({ viewport: { width: options.width ?? 1280, height: options.height ?? 860 }, locale: 'vi-VN', timezoneId: 'Asia/Ho_Chi_Minh' })
      await context.route(/^https?:/, route => (/\.(jpg|png)$/.test(route.request().url()) ? route.fulfill({ contentType: 'image/png', body: png }) : route.abort()))
      const page = await context.newPage(); page.setDefaultTimeout(8000); page.bad = []
      page.on('console', m => { if (m.type() === 'error' && !/net::ERR/.test(m.text())) page.bad.push(m.text().slice(0, 300)) }); page.on('pageerror', e => page.bad.push('pageerror ' + e.message))
      await page.exposeFunction('__rpc', rpc)
      await page.exposeFunction('__media', async () => (await db.query('SELECT id, provider, original_name, cloud_url, mime_type, size_bytes FROM public.auto_media_files WHERE staff_id = 4 AND NOT is_delete')).rows.map(x => ({ id: x.id, provider: x.provider, originalName: x.original_name, cloudUrl: x.cloud_url, mimeType: x.mime_type, sizeBytes: x.size_bytes, isDelete: false, staffId: 4 })))
      await page.addInitScript(v => { window.__initialStates = v }, states)
      await page.goto(`file://${join(directory, 'index.html')}`); await page.waitForFunction(() => window.kwSmoke)
      if (!options.dark) await page.evaluate(() => document.body.classList.add('theme-light'))
      const at = Date.now(); await page.locator('.app-sidebar-nav-item').filter({ hasText: 'Bot từ khoá' }).click(); await page.getByRole('heading', { name: 'Bot từ khoá', level: 1 }).waitFor(); await page.locator('.kw-root').getByText('Bot 1', { exact: true }).first().waitFor()
      page.listMs = Date.now() - at
      return { context, page }
    }
    /** Phần tử chữ bị cắt ra ngoài khung hoặc trang tràn ngang. */
    const overflow = page => page.evaluate(() => {
      const out = []; const root = document.querySelector('.kw-root'); if (root.scrollWidth > root.clientWidth + 1) out.push('trang tràn ngang ' + (root.scrollWidth - root.clientWidth))
      const frame = root.getBoundingClientRect()
      for (const n of root.querySelectorAll('button, input, textarea, h1, h2, h3, p, td, th, .kw-chip, .kw-pill, .badge')) { const b = n.getBoundingClientRect(); if (b.width && b.height && (b.right > frame.right + 2 || b.left < frame.left - 2)) { let p = n.parentElement; let scroll = false; while (p && p !== root) { const s = getComputedStyle(p); if (/(auto|scroll|hidden)/.test(s.overflowX)) { scroll = true; break } p = p.parentElement } if (!scroll) out.push(`${n.tagName}.${n.className} "${(n.textContent || '').slice(0, 40)}" lệch ${Math.round(b.right - frame.right)}`) } }
      return out.slice(0, 6)
    })
    const openBot = async (page, name) => { await page.getByRole('button', { name, exact: true }).first().click(); await page.locator('.kw-tab').first().waitFor() }
    for (const [dark, width] of [[false, 1440], [true, 1280], [false, 1024], [true, 820]]) {
      await test(`${dark ? 'tối' : 'sáng'} ${width}: danh sách 50 bot, 50 quy tắc, 20 tài khoản, 2.000 lượt — không tràn, không lỗi`, async () => {
        const { page, context } = await open({ dark, width }); const t = {}
        assert.deepEqual(await overflow(page), []); t.list = page.listMs
        if (shots) await page.screenshot({ path: join(shots, `stress-list-${width}.png`) })
        let at = Date.now(); await openBot(page, 'Bot 49'); await page.locator('.kw-editor').waitFor(); t.rules = Date.now() - at
        const items = page.getByLabel('Danh sách quy tắc').getByRole('button'); assert.ok(await items.count() >= 50)
        for (const n of [0, 7, 9, 21, 49]) { await page.getByLabel('Danh sách quy tắc').getByRole('button', { name: new RegExp(`^${n + 1}\\. `) }).first().click(); await page.waitForTimeout(60); const o = await overflow(page); assert.deepEqual(o, [], `quy tắc ${n}`) ; if (shots && n === 9) await page.screenshot({ path: join(shots, `stress-rule-${width}.png`) }) }
        at = Date.now(); await page.locator('.kw-tab').filter({ hasText: 'Tài khoản' }).click(); await page.locator('.kw-root').getByText('fb 43', { exact: true }).first().waitFor(); t.accounts = Date.now() - at; assert.deepEqual(await overflow(page), []); if (shots) await page.screenshot({ path: join(shots, `stress-accounts-${width}.png`) })
        at = Date.now(); await page.locator('.kw-tab').filter({ hasText: 'Nhật ký chạy' }).click(); await page.locator('.kw-log-row, tbody tr, [role="row"]').first().waitFor(); t.log = Date.now() - at; assert.deepEqual(await overflow(page), []); const extra = await page.evaluate(() => { const n = document.querySelector('.kw-table-wrap'); return n.scrollWidth - n.clientWidth }); if (width >= 1280) assert.ok(extra <= 2, `bảng nhật ký rộng hơn khung ${extra} px`); if (shots) await page.screenshot({ path: join(shots, `stress-log-${width}.png`) })
        assert.equal(await page.evaluate(() => window.__xss), undefined, 'chữ khách gõ chạy thành code'); assert.deepEqual(page.bad, []); assert.deepEqual(await page.evaluate(() => window.kwSmoke.errors()), [])
        await context.close(); for (const [k, v] of Object.entries(t)) assert.ok(v < 3000, `${k} ${v} ms`); return JSON.stringify(t)
      })
    }
    await test('gõ nhanh trong ô trả lời và ô từ khoá của bot 50 quy tắc không giật', async () => {
      const { page, context } = await open(); await openBot(page, 'Bot 49'); await page.locator('#kw-reply').waitFor()
      const ms = await page.evaluate(async () => { const n = document.querySelector('#kw-reply'); const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set; const t = []; for (let i = 0; i < 60; i += 1) { const at = performance.now(); set.call(n, n.value + 'a'); n.dispatchEvent(new Event('input', { bubbles: true })); await new Promise(r => requestAnimationFrame(() => setTimeout(r, 0))); t.push(performance.now() - at) } t.sort((a, b) => a - b); return [t[30], t[57]] })
      await context.close(); assert.ok(ms[1] < 120, `p95 ${ms[1]}`); return `giữa ${ms[0].toFixed(0)} ms, p95 ${ms[1].toFixed(0)} ms mỗi phím`
    })
    await test(`bấm và gõ ngẫu nhiên ${arg('steps', 500)} lần có chèn lỗi máy chủ: không lỗi trang, không trắng trang, dữ liệu vẫn đúng khuôn`, async () => {
      chaos = 0.08; const { page, context } = await open({ width: 1280 }); let clicks = 0; let typed = 0; const WORDS = ['giá', '', '😀', 'x'.repeat(130), 'a,b;c', '<b>', '0', '-5', '99999999', 'Dạ #{FULL_NAME}', ' ']
      for (let i = 0; i < arg('steps', 500); i += 1) {
        const spots = await page.evaluate(() => Array.from(document.querySelectorAll('.kw-root button, .kw-root input, .kw-root textarea, .kw-root select, .kw-root [role="switch"], .kw-root [role="radio"], .kw-root a, .campaign-feedback-modal button, [role="dialog"] button, [role="dialog"] input')).map(n => { const b = n.getBoundingClientRect(); const x = b.x + b.width / 2; const y = b.y + b.height / 2; if (!b.width || !b.height || y < 0 || y > innerHeight || x < 0 || x > innerWidth || n.disabled) return null; const top = document.elementFromPoint(x, y); return top && (n === top || n.contains(top) || top.contains(n)) ? { x, y, tag: n.tagName, type: n.type || '' } : null }).filter(Boolean))
        if (!spots.length) { await page.waitForTimeout(100); continue }
        const s = spots[Math.floor(r() * spots.length)]
        if ((s.tag === 'INPUT' && /text|search|number|date|^$/.test(s.type)) || s.tag === 'TEXTAREA') { await page.mouse.click(s.x, s.y); if (r() < 0.4) await page.keyboard.press('ControlOrMeta+a'); await page.keyboard.insertText(WORDS[Math.floor(r() * WORDS.length)]); if (r() < 0.4) await page.keyboard.press(['Enter', 'Tab', 'Escape', 'Backspace'][Math.floor(r() * 4)]); typed += 1 } else { await page.mouse.click(s.x, s.y); clicks += 1 }
        if (r() < 0.05) await page.evaluate(v => window.kwSmoke.states(v), { ...states, items: states.items.map((x, n) => ({ ...x, state: ['running', 'starting', 'checkpoint'][(n + i) % 3] })) })
        if (r() < 0.06) await page.keyboard.press('Escape')
        await page.waitForTimeout(15)
        if (i % 60 === 59) { assert.ok(await page.locator('.kw-root').count() === 1, 'mất trang'); assert.ok((await page.locator('.kw-root').innerText()).trim().length > 20, 'trang trắng'); if (shots) await page.screenshot({ path: join(shots, `stress-monkey-${i}.png`) }) }
      }
      assert.deepEqual(page.bad, []); assert.deepEqual(await page.evaluate(() => window.kwSmoke.errors()), []); assert.deepEqual(rpcErrors, []); assert.equal(await page.evaluate(() => window.__xss), undefined)
      chaos = 0; await context.close()
      const bad = (await db.query("SELECT r.id FROM public.auto_keyword_bot_rules r WHERE r.deleted_at IS NULL AND r.is_enabled AND NOT private.aka_agent_keyword_bot_rule_runnable(r.conditions, r.reply_text, (SELECT count(*)::int FROM public.auto_keyword_bot_rule_media m WHERE m.rule_id = r.id))")).rows
      assert.deepEqual(bad, [], 'có quy tắc đang bật mà không chạy được'); const saves = (await db.query('SELECT count(*) n FROM public.auto_keyword_bots WHERE revision > 1 OR deleted_at IS NOT NULL')).rows[0].n
      return `${clicks} lần bấm, ${typed} lần gõ, ${saves} bot bị đổi`
    })
  } finally { await browser.close(); cluster.stop(); rmSync(directory, { recursive: true, force: true }) }
  console.log(`\n${cases} đạt, ${failures.length} hỏng`); process.exit(failures.length ? 1 : 0)
}
main().catch(e => { console.error(e); process.exit(1) })
