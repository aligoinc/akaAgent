#!/usr/bin/env node
// Thử lặp công tắc gửi tệp V10 (dòng auto_system_settings `zalo.media_send`) của docs/ZALO_VIDEO_SEND_PLAN.md:
// mỗi ca là một dòng cài đặt ngẫu nhiên (thiếu dòng, tắt, bí mật, giá trị JSON đúng / sai / lồng / mã hoá hai lần, kiểu lạ...) đặt vào
// PostgreSQL cục bộ, rồi đọc bằng code thật của hai nơi:
//   - Desktop / App Server: src/main/services/zaloMediaSendSettings.ts (đọc thẳng bảng như PostgREST trả về);
//   - worker Fly: ChatApi createZaloMediaSendSettingsReader (gọi RPC aka_agent_chat_aux_settings('media_send') bản V732 thật trên DB thử)
//     + ZaloMediaSendSwitchCache.
// So hai nơi với nhau và với quy tắc trong phương án (thiếu dòng / dòng tắt / đọc không được / thiếu khoá = BẬT, chỉ `false` mới tắt).
// Không gọi mạng, không chạm DB thật.
// Chạy: CHAT_REPO=<akaAgentChatApi> LC_ALL=C node scripts/zalo-video-fuzz/switches-fuzz.cjs [--seed N] [--cases 1500] [--dump <tệp.json>]
'use strict'
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const crypto = require('node:crypto')
const esbuild = require('esbuild')

const ROOT = path.join(__dirname, '../..')
const CHAT = path.resolve(process.env.CHAT_REPO || path.join(ROOT, '../akaagentchatapi'))
const arg = (name, def) => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? process.argv[i + 1] : def }
const SEED = Number(arg('seed', 1))
const CASES = Number(arg('cases', 1500))
const DUMP = arg('dump', '')
const PORT = Number(arg('port', 55800 + (SEED % 100)))
const KEYS = ['retryInPlace', 'earlyFileDone', 'listenerCloseCut', 'resendText']

let state = (SEED * 2654435761) >>> 0 || 1
const rnd = () => { state ^= state << 13; state >>>= 0; state ^= state >>> 17; state ^= state << 5; state >>>= 0; return state / 4294967296 }
const pickOne = list => list[Math.floor(rnd() * list.length)]
const chance = p => rnd() < p

async function bundle(entry, plugins) {
  const out = await esbuild.build({ entryPoints: [entry], bundle: true, write: false, platform: 'node', format: 'cjs', target: 'node18',
    logLevel: 'silent', plugins })
  const mod = { exports: {} }
  new Function('module', 'exports', 'require', out.outputFiles[0].text)(mod, mod.exports, require)
  return mod.exports
}

function randomValue() {
  const leaf = () => pickOne([false, true, 'false', 0, null, 'off', {}, [], 'False', -0])
  const shape = rnd()
  if (shape < 0.08) return null
  if (shape < 0.14) return pickOne(['', ' ', 'false', 'null', 'true', '0', '[]', '[false]', '{', 'retryInPlace=false', '﻿{"retryInPlace":false}'])
  const obj = {}
  for (const key of KEYS) {
    if (chance(0.55)) obj[chance(0.06) ? key.toUpperCase() : key] = chance(0.6) ? false : leaf()
  }
  if (chance(0.15)) obj.extra = leaf()
  if (chance(0.05)) return JSON.stringify({ value: obj })
  let text = JSON.stringify(obj, null, chance(0.2) ? 2 : 0)
  if (chance(0.05)) text = JSON.stringify(text) // mã hoá hai lần
  if (chance(0.05)) text = ` ${text}\n`
  if (chance(0.03)) text += 'x'
  return text
}

// Quy tắc trong phương án, viết độc lập với code: dòng có thật, đang bật; giá trị là JSON object (không mảng); khoá đúng tên = false mới tắt.
function oracle(row) {
  const on = { retryInPlace: true, earlyFileDone: true, listenerCloseCut: true, resendText: true }
  if (!row || row.is_active !== true || row.is_secret === true) return on
  let parsed
  try { parsed = JSON.parse(row.value) } catch { return on }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return on
  for (const key of KEYS) if (parsed[key] === false) on[key] = false
  return on
}

async function main() {
  const { startCluster } = require(path.join(ROOT, 'scripts/fixtures/campaign-outcome-engine/pg-fixture.cjs'))
  const V732 = require(path.join(ROOT, 'scripts/build-v732-sql.cjs'))
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'switches-fuzz-'))
  const stubFile = path.join(work, 'supabaseClient.cjs')
  fs.writeFileSync(stubFile, 'module.exports = { getSupabaseClient: () => globalThis.__switchFuzz.client }')

  // Desktop: module thật, client Supabase giả đọc từ DB thử.
  const desktop = await bundle(path.join(ROOT, 'src/main/services/zaloMediaSendSettings.ts'), [{ name: 'stub', setup(b) {
    b.onResolve({ filter: /data\/supabaseClient$/ }, () => ({ path: stubFile }))
  } }])
  // Fly: bộ đọc + bộ nhớ đệm thật của ChatApi, lõi engine bản chép của ChatApi.
  const chatEngine = path.join(CHAT, 'packages/campaign-engine/src/index.ts')
  const flyEntry = path.join(work, 'fly-entry.ts')
  fs.writeFileSync(flyEntry, `export { ZaloMediaSendSwitchCache } from ${JSON.stringify(path.join(CHAT, 'apps/system-worker/src/campaignEngine/zaloMediaSendSwitches.ts'))}
export { createZaloMediaSendSettingsReader } from ${JSON.stringify(path.join(CHAT, 'packages/database/src/zaloMediaSendSettings.ts'))}
export { parseZaloMediaSendSwitches } from ${JSON.stringify(chatEngine)}`)
  const fly = await bundle(flyEntry, [{ name: 'chat', setup(b) {
    b.onResolve({ filter: /^@aka-agent-chat\/campaign-engine$/ }, () => ({ path: chatEngine }))
    b.onResolve({ filter: /^@aka-agent-chat\/database$/ }, () => ({ path: path.join(CHAT, 'packages/database/src/zaloMediaSendSettings.ts') }))
  } }])
  const desktopEngine = await bundle(path.join(ROOT, 'packages/campaign-engine/src/index.ts'), [])

  const { connect, stop } = startCluster({ port: PORT, label: 'aka-switches-', timeoutMs: 600_000 })
  const db = await connect()
  const fails = []
  const tally = {}
  try {
    await db.query(`CREATE TABLE public.auto_system_settings (id bigserial PRIMARY KEY, key text UNIQUE NOT NULL, value text, description text,
      is_secret boolean NOT NULL DEFAULT false, is_active boolean NOT NULL DEFAULT true, created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now())`)
    await db.query(V732.AUX_NEW_DEF)
    await db.query(`INSERT INTO public.auto_system_settings (key, value) VALUES ('zalo.campaign_engagement.enabled', 'true'), ('app.notification', '{}')`)
    const md5 = file => crypto.createHash('md5').update(fs.readFileSync(file)).digest('hex')
    assert.equal(md5(path.join(ROOT, 'packages/campaign-engine/src/zalo/media.ts')), md5(path.join(CHAT, 'packages/campaign-engine/src/zalo/media.ts')),
      'lõi engine của ChatApi phải trùng akaAgent (scripts/sync-campaign-engine.cjs)')

    // Desktop đọc như PostgREST: .from('auto_system_settings').select(cols).eq('key', k).abortSignal(...)
    const client = { from(table) {
      const q = { cols: '*', filters: [] }
      const api = {
        select(cols) { q.cols = cols; return api },
        eq(col, v) { q.filters.push([col, v]); return api },
        abortSignal() { const p = run(); globalThis.__switchFuzz.last = p; return p },
      }
      const run = async () => {
          assert.equal(table, 'auto_system_settings')
          const cols = q.cols.split(',').map(c => c.trim())
          for (const c of cols) assert.match(c, /^[a-z_]+$/)
          const where = q.filters.map(([c], i) => `${c} = $${i + 1}`).join(' AND ')
          const r = await db.query(`SELECT ${cols.join(',')} FROM public.auto_system_settings${where ? ' WHERE ' + where : ''}`, q.filters.map(f => f[1]))
          return { data: r.rows, error: null }
      }
      return api
    } }
    globalThis.__switchFuzz = { client }
    // Fly đọc qua RPC bằng fetch giả gọi hàm aux bản V732 thật.
    const fetchImpl = async (url) => {
      const scope = new URL(String(url)).searchParams.get('p_scope')
      const r = await db.query('SELECT * FROM public.aka_agent_chat_aux_settings($1)', [scope])
      return new Response(JSON.stringify(r.rows), { status: 200, headers: { 'content-type': 'application/json' } })
    }
    const reader = fly.createZaloMediaSendSettingsReader('postgresql://fuzz@db.cgjbsmqtfhqvttudyjzq.supabase.co:5432/postgres', fetchImpl, 'sb_secret_fuzz')

    for (let n = 0; n < CASES; n++) {
      const present = chance(0.9)
      const row = present ? { key: 'zalo.media_send', value: randomValue(), is_active: chance(0.85), is_secret: chance(0.06) } : null
      await db.query(`DELETE FROM public.auto_system_settings WHERE key = 'zalo.media_send'`)
      if (row) await db.query(`INSERT INTO public.auto_system_settings (key, value, is_active, is_secret) VALUES ($1, $2, $3, $4)`,
        [row.key, row.value, row.is_active, row.is_secret])
      const expected = oracle(row)
      let desk, flyValue, engineA, engineB
      try {
        desktop.setZaloMediaSendSwitchesForTest(null)
        globalThis.__switchFuzz.last = null
        desktop.zaloMediaSendSwitches()
        await globalThis.__switchFuzz.last
        for (let i = 0; i < 5; i++) await new Promise(r => setImmediate(r))
        desk = { ...desktop.zaloMediaSendSwitches() }
        let t = 0
        const cache = new fly.ZaloMediaSendSwitchCache(reader, { now: () => t, onError: e => { throw e } })
        cache.current(); await cache.settled(); flyValue = { ...cache.current() }
        const raw = row ? { value: row.value, is_active: row.is_active } : null
        engineA = desktopEngine.parseZaloMediaSendSwitches(raw)
        engineB = fly.parseZaloMediaSendSwitches(raw)
      } catch (error) {
        fails.push({ kind: 'throw', row, error: String(error?.stack ?? error) }); continue
      }
      const key = JSON.stringify(expected)
      tally[key] = (tally[key] ?? 0) + 1
      if (JSON.stringify(engineA) !== JSON.stringify(engineB)) fails.push({ kind: 'engine-copy', row, engineA, engineB })
      if (JSON.stringify(desk) !== key) fails.push({ kind: 'desktop-vs-rule', row, desk, expected })
      if (JSON.stringify(flyValue) !== key) fails.push({ kind: 'fly-vs-rule', row, fly: flyValue, expected })
      if (JSON.stringify(desk) !== JSON.stringify(flyValue)) fails.push({ kind: 'desktop-vs-fly', row, desk, fly: flyValue })
    }
  } finally {
    await db.end().catch(() => {})
    stop()
    fs.rmSync(work, { recursive: true, force: true })
  }
  const byKind = fails.reduce((acc, f) => { acc[f.kind] = (acc[f.kind] ?? 0) + 1; return acc }, {})
  console.log(JSON.stringify({ seed: SEED, cases: CASES, fails: fails.length, byKind, outcomes: tally, sample: fails.slice(0, 6) }, null, 2))
  if (DUMP) fs.writeFileSync(DUMP, JSON.stringify(fails, null, 2))
  process.exit(fails.length ? 1 : 0)
}
main().catch(e => { console.error(e); process.exit(2) })
