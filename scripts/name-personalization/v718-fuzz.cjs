#!/usr/bin/env node
// Bộ thử ngẫu nhiên V718 trên PG16 cục bộ: so 4 hàm thay / 3 hàm mới với mô hình JS viết riêng (cùng mẫu nhận biến tên lỏng của app).
// Cách chạy: CHAT_REPO=<akaAgentChatApi có node_modules/pg> node scripts/name-personalization/v718-fuzz.cjs --seed 1 --n 3000
// Mã thoát 1 khi có ca lệch. PGBIN đổi thư mục PG (mặc định /usr/lib/postgresql/16/bin).
'use strict'
const fs = require('fs')
const os = require('os')
const path = require('path')
const { execSync } = require('child_process')

const ROOT = path.resolve(__dirname, '../..')
const arg = (name, def) => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? process.argv[i + 1] : def }
const SEED = Number(arg('seed', '1'))
const N = Number(arg('n', '3000'))
const PGBIN = process.env.PGBIN || '/usr/lib/postgresql/16/bin'
const pgPath = process.env.PG_MODULE_DIR || path.join(process.env.CHAT_REPO || path.resolve(ROOT, '../akaagentchatapi'), 'node_modules/pg')
const { Client } = require(pgPath)

// ---- mô hình JS (viết riêng, không chép từ SQL) ----
const appSrc = fs.readFileSync(path.join(ROOT, 'src/shared/campaignContentTemplate.ts'), 'utf8')
const LOOSE = /#\{\s*(FIRST_NAME|LAST_NAME|MIDDLE_NAME)\s*\}/i
const appLoose = appSrc.match(/const LOOSE_NAME_TOKEN_PATTERN = (\/.*\/[a-z]*)/)
if (!appLoose || appLoose[1] !== String(LOOSE)) { console.error('Mẫu lỏng của app khác mô hình:', appLoose && appLoose[1]); process.exit(1) }
const hasLoose = t => typeof t === 'string' && LOOSE.test(t)
const oldRunner = t => (t == null || !hasLoose(t)) ? t : t.split('#{FIRST_NAME}').join('#{FULL_NAME}').replace(/#\{(LAST_NAME|MIDDLE_NAME)\} ?/g, '')
const trimSpaces = s => s.replace(/^ +/, '').replace(/ +$/, '')
function versionOf(runner, headers) {
  let v = trimSpaces(runner == null ? '' : runner)
  if (v === '') {
    let h = null
    try { h = headers == null || headers === '' ? null : JSON.parse(headers) } catch { h = undefined }
    if (h === undefined) v = ''
    else if (h && typeof h === 'object' && !Array.isArray(h) && Object.prototype.hasOwnProperty.call(h, 'x-aka-send-exclusion-runner')) {
      const x = h['x-aka-send-exclusion-runner']
      v = trimSpaces(x === null ? '' : typeof x === 'string' ? x : JSON.stringify(x))
    } else v = ''
  }
  return /^[0-9]{1,3}$/.test(v) ? Number(v) : 0
}
// ->> của jsonb: chuỗi trả nguyên văn, số / true / object trả dạng JSON, null trả NULL (hàm giả needs_v2 của fixture đọc như vậy).
const jsonText = v => v === undefined || v === null ? null : typeof v === 'string' ? v : JSON.stringify(v)
const NOTE_V666_SERVER = 'Loại trừ theo Nhóm data, chiến dịch đã gửi hoặc nhiều Zalo chưa dùng được với tài khoản Zalo Server.'
const NOTE_V666 = 'akaAgent trên máy này là bản cũ nên chưa chạy được loại trừ theo Nhóm data, chiến dịch đã gửi hoặc nhiều Zalo. Hãy cập nhật akaAgent rồi bấm Tiếp tục.'
const NOTE_NAME_SERVER = 'Tên, Họ, Tên đệm chưa dùng được với tài khoản Zalo Server. Hãy dùng Họ tên hoặc chờ cập nhật máy chủ rồi bấm Tiếp tục.'
const NOTE_NAME = 'akaAgent trên máy này là bản cũ nên chưa điền được Tên, Họ, Tên đệm. Hãy cập nhật akaAgent rồi bấm Tiếp tục.'
function claimModel(c, account, runner, headers) {
  const version = versionOf(runner, headers)
  if (version >= 2) return { note: null, status: c && c.status, cnote: c && c.note }
  const server = !!(account && account.is_zalo_server === true && account.is_zalo_show_web !== true)
  if (!c) return { note: null }
  const map = c.extra && typeof c.extra === 'object' && !Array.isArray(c.extra) ? c.extra.zaloSendExclusionsByAccountId : undefined
  const sel = map && typeof map === 'object' && !Array.isArray(map) ? map[String(c.accountId)] : undefined
  let note = null
  if (version < 1 && sel && typeof sel === 'object' && !Array.isArray(sel) && jsonText(sel.needs) === '1') note = server ? NOTE_V666_SERVER : NOTE_V666
  else if (hasLoose(c.content) || (c.extra != null && hasLoose(JSON.stringify(c.extra)))) note = server ? NOTE_NAME_SERVER : NOTE_NAME
  if (!note) return { note: null, status: c.status, cnote: c.note }
  const pause = (c.status === 'chờ xử lý' || c.status === 'đang chạy') && !c.claim && !c.unit
  return { note, status: pause ? 'tạm dừng' : c.status, cnote: pause ? note : c.note }
}

// ---- sinh dữ liệu ----
let s = SEED >>> 0 || 1
const rnd = () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296 }
const pick = a => a[Math.floor(rnd() * a.length)]
const chance = p => rnd() < p
const JS_WS = ['\t', '\n', '\v', '\f', '\r', ' ', ' ', ' ', ' ', ' ', ' ', ' ', ' ', ' ', ' ', '　', '﻿']
const NOT_WS = ['​', '᠎', '\u0085', '­', '⁠', '؜', '_', '-', '.']
const NAMES = ['FIRST_NAME', 'LAST_NAME', 'MIDDLE_NAME']
const mixCase = w => w.split('').map(ch => chance(0.4) ? ch.toLowerCase() : ch).join('')
const ws = () => Array.from({ length: Math.floor(rnd() * 3) }, () => pick(JS_WS)).join('')
function token() {
  const n = pick(NAMES)
  switch (Math.floor(rnd() * 12)) {
    case 0: case 1: case 2: return `#{${n}}`
    case 3: case 4: return `#{${ws()}${mixCase(n)}${ws()}}`
    case 5: return `#{${pick(['FULL_NAME', 'SEX{anh-chị}', 'INPUT_INFO1', 'DATE', 'FIRSTNAME', 'NAME'])}}`
    case 6: return pick([`#{${n.replace('_', ' ')}}`, `#{${n}S}`, `#{{${n}}`, `# {${n}}`, `#{${n}`, `#${n}}`, `{${n}}`, `#{${n}}}`, `##{${n}}`])
    case 7: return `#{${pick(NOT_WS)}${n}${pick(NOT_WS)}}`
    case 8: return `#{${n.replace('I', pick(['İ', 'ı', 'Ｉ'])).replace('S', pick(['ſ', 'S', 's']))}}`
    case 9: return `#{${n.slice(0, 3)}${pick(JS_WS)}${n.slice(3)}}`
    case 10: return `#{${pick(JS_WS)}${n}${pick(NOT_WS)}}`
    default: return `#{ ${n.toLowerCase()} }`
  }
}
const FILLER = ['Chào', 'anh', 'chị', 'nhé', 'Dạ', ',', '!', '$&', '$1', '\\1', '\\', '"', "'", '😀', '𝓐', 'Ạ', '{', '}', '#', '\n', '  ', 'ạ', '%', '_', '?']
function text(pToken = 0.5) {
  const parts = []
  const len = 1 + Math.floor(rnd() * 8)
  for (let i = 0; i < len; i++) parts.push(chance(pToken) ? token() : pick(FILLER))
  return parts.join(chance(0.7) ? ' ' : '')
}
function extra(accountId) {
  const o = {}
  if (chance(0.5)) o.friendRequestMessage = text(0.3)
  if (chance(0.3)) o.advancedContentItems = Array.from({ length: 1 + Math.floor(rnd() * 3) }, () => ({ content: text(0.3), on: chance(0.5) }))
  if (chance(0.15)) o[text(0.4)] = 1
  if (chance(0.35)) {
    const sel = chance(0.8) ? { needs: pick(['1', '0', 1, true, null]) } : pick([[], 'x', 1, null])
    o.zaloSendExclusionsByAccountId = { [String(chance(0.8) ? accountId : accountId + 1)]: sel }
  }
  if (chance(0.1)) return pick([[text(0.5)], text(0.5), 7, null])
  return o
}
const RUNNERS = [null, '', '   ', '2', ' 2 ', '02', '1', '0', 'abc', '3', '999', '1000', '-1', '2\n', '\t2', '２', '2.0']
function headers() {
  return pick([null, '', 'not json', '[]', '{}', '"2"', '{"x-aka-send-exclusion-runner":"2"}', '{"x-aka-send-exclusion-runner":" 2 "}',
    '{"x-aka-send-exclusion-runner":"1"}', '{"x-aka-send-exclusion-runner":2}', '{"x-aka-send-exclusion-runner":"abc"}',
    '{"x-aka-send-exclusion-runner":null}', '{"x-aka-send-exclusion-runner":"10"}', '{"X-Aka-Send-Exclusion-Runner":"2"}', '{"x-aka-send-exclusion-runner":"０"}'])
}

// ---- dựng PG ----
const D = fs.mkdtempSync(path.join(os.tmpdir(), 'v718fz.'))
fs.chmodSync(D, 0o755)
const root = process.getuid && process.getuid() === 0
const sh = cmd => execSync(root ? `su postgres -c ${JSON.stringify(cmd)}` : cmd, { stdio: ['ignore', 'pipe', 'pipe'] })
if (root) execSync(`chown postgres ${D}`)
const port = 5400 + (SEED % 90)
sh(`${PGBIN}/initdb -D ${D}/pg -A trust -E UTF8 --locale=C.UTF-8 >/dev/null && ${PGBIN}/pg_ctl -D ${D}/pg -o '-k ${D} -p ${port} -c listen_addresses=' -l ${D}/log start >/dev/null`)
const stop = () => { try { sh(`${PGBIN}/pg_ctl -D ${D}/pg stop -m fast >/dev/null`) } catch {} ; fs.rmSync(D, { recursive: true, force: true }) }

async function main() {
  const db = new Client({ host: D, port, user: 'postgres', database: 'postgres' })
  await db.connect()
  const M = path.join(ROOT, 'migrations')
  const rb = fs.readFileSync(path.join(M, 'rollback_v718_name_tokens_runner_guard.sql'), 'utf8')
  await db.query(fs.readFileSync(path.join(ROOT, 'scripts/name-personalization/v718-fixture.sql'), 'utf8'))
  await db.query(rb.slice(rb.indexOf('CREATE OR REPLACE FUNCTION private.aka_agent_send_exclusion_claim_check'), rb.indexOf('DROP FUNCTION IF EXISTS')))
  await db.query(`grant execute on function public.aka_agent_desktop_keyword_bot(text,jsonb) to aka_agent_desktop;
    grant execute on function public.aka_agent_desktop_event_bot_claim_v1(text,bigint[],integer) to aka_agent_desktop;
    grant execute on function public.aka_agent_event_bot_claim_v1(text,text,bigint[],integer) to aka_agent_chat_api;
    grant execute on function private.aka_agent_send_exclusion_claim_check(bigint,bigint,text) to aka_agent_chat_api;
    revoke all on function public.aka_agent_desktop_keyword_bot(text,jsonb) from public;`)
  await db.query(fs.readFileSync(path.join(M, 'migration_v718_name_tokens_runner_guard.sql'), 'utf8'))
  // Bot giả trả đúng dữ liệu bộ thử đặt.
  await db.query(`create or replace function private.aka_agent_event_bot_claim_core(p text,s bigint,r text,a bigint[],l int) returns jsonb language sql as $$ select current_setting('fz.jobs')::jsonb $$;
    create or replace function private.aka_agent_keyword_bot(bigint,bigint,text,jsonb) returns jsonb language sql as $$ select current_setting('fz.kb')::jsonb $$;`)
  // V718_MUTANT=<tên>: thay một hàm bằng bản cố ý sai để kiểm chính bộ thử (phải báo HỎNG).
  const MUTANTS = {
    strict: `create or replace function private.aka_agent_has_name_tokens(p_text text) returns boolean language sql immutable as $$ select coalesce(p_text ~ '#\\{(FIRST_NAME|LAST_NAME|MIDDLE_NAME)\\}', false) $$`,
    pgspace: `create or replace function private.aka_agent_has_name_tokens(p_text text) returns boolean language sql immutable as $$ select coalesce(p_text ~* '#\\{\\s*(FIRST_NAME|LAST_NAME|MIDDLE_NAME)\\s*\\}', false) $$`,
    nocase: `create or replace function private.aka_agent_has_name_tokens(p_text text) returns boolean language sql immutable as $$ select coalesce(p_text ~ '#\\{[\\t\\n\\v\\f\\r \\u00a0\\u1680\\u2000-\\u200a\\u2028\\u2029\\u202f\\u205f\\u3000\\ufeff]*(FIRST_NAME|LAST_NAME|MIDDLE_NAME)[\\t\\n\\v\\f\\r \\u00a0\\u1680\\u2000-\\u200a\\u2028\\u2029\\u202f\\u205f\\u3000\\ufeff]*\\}', false) $$`,
    notrim: `create or replace function private.aka_agent_client_runner_version(p_runner text) returns integer language plpgsql stable as $$
      declare v text := coalesce(p_runner, ''); begin
        if v = '' then begin v := coalesce((nullif(current_setting('request.headers', true), '')::jsonb)->>'x-aka-send-exclusion-runner', ''); exception when others then v := ''; end; end if;
        return case when v ~ '^[0-9]{1,3}$' then v::integer else 0 end; end $$`,
    oldrunner: `create or replace function private.aka_agent_name_tokens_for_old_runner(p_text text) returns text language sql immutable as $$ select regexp_replace(replace(p_text, '#{FIRST_NAME}', '#{FULL_NAME}'), '#\\{(LAST_NAME|MIDDLE_NAME)\\}', '', 'g') $$`,
  }
  if (process.env.V718_MUTANT) {
    if (!MUTANTS[process.env.V718_MUTANT]) throw new Error('V718_MUTANT không có: ' + Object.keys(MUTANTS).join(', '))
    await db.query(MUTANTS[process.env.V718_MUTANT])
  }

  const bad = []
  const fail = (group, detail) => { if (bad.length < 40) bad.push(`${group}: ${detail}`); counts[group] = (counts[group] || 0) + 1 }
  const counts = {}
  let checks = 0

  // 1. Nhận biết + đổi cho bộ chạy cũ, theo lô.
  const texts = Array.from({ length: N }, () => text())
  const r1 = await db.query(`select t, private.aka_agent_has_name_tokens(t) h, private.aka_agent_name_tokens_for_old_runner(t) o from unnest($1::text[]) with ordinality u(t, i) order by i`, [texts])
  r1.rows.forEach((row, i) => {
    checks += 2
    if (row.t !== texts[i]) fail('chuyen-chu', JSON.stringify(texts[i]))
    if (row.h !== hasLoose(texts[i])) fail('nhan-biet', `${JSON.stringify(texts[i])} db=${row.h}`)
    if (row.o !== oldRunner(texts[i])) fail('doi-ban-cu', `${JSON.stringify(texts[i])} db=${JSON.stringify(row.o)} js=${JSON.stringify(oldRunner(texts[i]))}`)
  })

  // 2. Phiên bản bộ chạy.
  for (let i = 0; i < 300; i++) {
    const runner = pick(RUNNERS); const h = headers()
    await db.query(`select set_config('request.headers', $1, false)`, [h ?? ''])
    const { rows } = await db.query('select private.aka_agent_client_runner_version($1) v', [runner])
    checks++
    if (rows[0].v !== versionOf(runner, h)) fail('phien-ban', `runner=${JSON.stringify(runner)} headers=${h} db=${rows[0].v}`)
  }

  // 3. Chốt nhận lượt chiến dịch.
  await db.query('insert into auto_accounts values (1,false,false),(2,true,false),(3,true,true),(4,null,null),(5,true,null)')
  for (let i = 0; i < Math.min(N, 2500); i++) {
    const id = 1000 + i
    const accountId = pick([1, 2, 3, 4, 5, 9])
    const c = {
      accountId, status: pick(['chờ xử lý', 'đang chạy', 'tạm dừng', 'hoàn thành', null]), note: pick([null, 'cũ']),
      content: chance(0.1) ? null : text(0.4), extra: chance(0.1) ? null : extra(accountId),
      claim: chance(0.15) ? '00000000-0000-0000-0000-000000000001' : null, unit: chance(0.15) ? '00000000-0000-0000-0000-000000000002' : null,
    }
    const exists = chance(0.97)
    if (exists) await db.query('insert into auto_campaigns values ($1,$2,$3,now(),$4,$5::jsonb,$6,$7)', [id, c.status, c.note, c.content, c.extra == null ? null : JSON.stringify(c.extra), c.claim, c.unit])
    const runner = pick(RUNNERS); const h = headers()
    await db.query(`select set_config('request.headers', $1, false)`, [h ?? ''])
    const got = await db.query('select private.aka_agent_send_exclusion_claim_check($1,$2,$3) n', [id, accountId, runner])
    const after = exists ? (await db.query('select status, note from auto_campaigns where id=$1', [id])).rows[0] : null
    const acc = { 1: { is_zalo_server: false, is_zalo_show_web: false }, 2: { is_zalo_server: true, is_zalo_show_web: false }, 3: { is_zalo_server: true, is_zalo_show_web: true }, 4: { is_zalo_server: null, is_zalo_show_web: null }, 5: { is_zalo_server: true, is_zalo_show_web: null } }[accountId]
    const want = claimModel(exists ? c : null, acc, runner, h)
    checks += 3
    const tag = `id=${id} acc=${accountId} runner=${JSON.stringify(runner)} headers=${h} content=${JSON.stringify(c.content)} extra=${JSON.stringify(c.extra)}`
    if (got.rows[0].n !== want.note) fail('chot-ghi-chu', `${tag} db=${got.rows[0].n} js=${want.note}`)
    if (exists && (after.status !== want.status || after.note !== want.cnote)) fail('chot-trang-thai', `${tag} db=${after.status}/${after.note} js=${want.status}/${want.cnote}`)
  }

  // 4. Bot sự kiện + bot từ khoá.
  for (let i = 0; i < 600; i++) {
    const h = headers()
    const v = versionOf(null, h)
    const jobs = chance(0.1) ? pick([null, 'x', [], {}]) : Array.from({ length: Math.floor(rnd() * 4) }, (_, k) => pick([
      { jobId: k, message: text(0.6) }, { jobId: k, message: 7 }, { jobId: k }, 'chuỗi', [text(0.6)], { jobId: k, message: null }]))
    const result = { ok: true, jobs, next: 1 }
    if (jobs === null) delete result.jobs
    await db.query(`select set_config('request.headers', $1, false), set_config('fz.jobs', $2, false)`, [h ?? '', JSON.stringify(result)])
    const want = (() => {
      if (v >= 2 || !Array.isArray(result.jobs) || result.jobs.length === 0) return result
      return { ...result, jobs: result.jobs.map(j => j && typeof j === 'object' && !Array.isArray(j) && typeof j.message === 'string' ? { ...j, message: oldRunner(j.message) } : j) }
    })()
    for (const [label, sql] of [['bot-su-kien-fly', `select public.aka_agent_event_bot_claim_v1('fly','r',array[1],5) r`], ['bot-su-kien-desktop', `select public.aka_agent_desktop_event_bot_claim_v1('r',array[1],5) r`]]) {
      const { rows } = await db.query(sql)
      checks++
      if (JSON.stringify(sortKeys(rows[0].r)) !== JSON.stringify(sortKeys(want))) fail(label, `headers=${h} jobs=${JSON.stringify(jobs)} db=${JSON.stringify(rows[0].r)}`)
    }
    const action = pick(['runner_reserve', 'runner_reserve', 'runner_report', 'list'])
    const kb = pick([{ decision: 'send', replyText: text(0.6) }, { decision: 'send', replyText: 5 }, { decision: 'skip' }, { decision: 'send', replyText: null }])
    await db.query(`select set_config('fz.kb', $1, false)`, [JSON.stringify(kb)])
    const { rows } = await db.query('select public.aka_agent_desktop_keyword_bot($1, $2::jsonb) r', [action, '{}'])
    const wantKb = action === 'runner_reserve' && typeof kb.replyText === 'string' && v < 2 ? { ...kb, replyText: oldRunner(kb.replyText) } : kb
    checks++
    if (JSON.stringify(sortKeys(rows[0].r)) !== JSON.stringify(sortKeys({ ok: true, data: wantKb }))) fail('bot-tu-khoa', `headers=${h} action=${action} kb=${JSON.stringify(kb)} db=${JSON.stringify(rows[0].r)}`)
  }
  await db.end()
  const total = Object.values(counts).reduce((a, b) => a + b, 0)
  console.log(`vòng seed=${SEED}: ${checks} lần kiểm`)
  if (total) { for (const b of bad) console.log('  ' + b); console.log(`HỎNG: ${JSON.stringify(counts)}`); return 1 }
  console.log('SẠCH')
  return 0
}
function sortKeys(v) {
  if (Array.isArray(v)) return v.map(sortKeys)
  if (v && typeof v === 'object') return Object.fromEntries(Object.keys(v).sort().map(k => [k, sortKeys(v[k])]))
  return v
}
main().then(code => { stop(); process.exit(code) }, e => { console.error(e); stop(); process.exit(2) })
