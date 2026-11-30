#!/usr/bin/env node
/**
 * Thử ngẫu nhiên V691 trên PostgreSQL 16 cục bộ với giờ giả (libfaketime): hàm mở / bấm email thật + trigger V366 thật
 * + trigger sent_confirmed_at, chuỗi sự kiện như app thật (tạo dòng theo dõi bằng vai trò Desktop, báo đã gửi bằng giờ
 * máy khách lệch ngẫu nhiên, liên kết dòng lịch sử, mở / bấm bằng User-Agent lấy từ production), có dữ liệu sai cố ý
 * (token rác, dòng đã xoá, đánh dấu gửi lỗi, liên kết lỗi, Desktop cố ghi sent_confirmed_at, User-Agent rỗng / quá dài).
 * Kết quả cuối từng thư so với mô hình độc lập trong file này.
 *
 *   PG_MODULE=/path/to/node_modules/pg node scripts/email-send-fuzz/tracking-db-fuzz.cjs --seed 1 --n 400
 *   (mặc định PG_MODULE=../akaAgentChatApi/node_modules/pg, PGBIN=/usr/lib/postgresql/16/bin; chạy bằng root được)
 */
'use strict'
const fs = require('fs')
const os = require('os')
const path = require('path')
const { execFileSync, spawnSync } = require('child_process')

const ROOT = path.join(__dirname, '..', '..')
const args = process.argv.slice(2)
const arg = (name, def) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : def }
const SEED = Number(arg('seed', '1'))
const N = Number(arg('n', '300'))
const MUTATE = arg('mutate', '')
const POOL = arg('pool', '') ? JSON.parse(fs.readFileSync(arg('pool', ''), 'utf8')) : []
const PGBIN = process.env.PGBIN || '/usr/lib/postgresql/16/bin'
const PG_MODULE = process.env.PG_MODULE || path.join(ROOT, '..', 'akaAgentChatApi', 'node_modules', 'pg')
const FAKETIME_LIB = process.env.FAKETIME_LIB || '/usr/lib/x86_64-linux-gnu/faketime/libfaketime.so.1'
const { Client } = require(PG_MODULE)

let state = SEED >>> 0 || 1
const rand = () => { state ^= state << 13; state >>>= 0; state ^= state >> 17; state ^= state << 5; state >>>= 0; return state / 4294967296 }
const pick = list => list[Math.floor(rand() * list.length)]
const chance = p => rand() < p
const between = (a, b) => a + Math.floor(rand() * (b - a + 1))

// User-Agent thật (top 25 lượt mở production 120 ngày tới 30/11/2026, không chứa thông tin cá nhân).
const UA = {
  bot: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/42.0.2311.135 Safari/537.36 Edge/12.246 Mozilla/5.0',
  botSampling: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/42.0.2311.135 Safari/537.36 Edge/12.246 Gmail-content-sampling',
  headless: 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/121.0.6167.85 Safari/537.36',
  googleProxy: 'Mozilla/5.0 (Windows NT 5.1; rv:11.0) Gecko Firefox/11.0 (via ggpht.com GoogleImageProxy)',
  bare: 'Mozilla/5.0',
  chrome: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/109.0.0.0 Safari/537.36',
  iphone: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148',
  yahoo: 'YahooMailProxy; https://help.yahoo.com/kb/yahoo-mail-proxy-SLN28749.html',
  office: 'Mozilla/4.0 (compatible; ms-office; MSOffice 16)',
  empty: '',
  nul: null,
  huge: 'Mozilla/5.0 '.repeat(600) + 'Chrome/42.0.2311.135 Edge/12.246',
  quote: "Mozilla/5.0 (x'); DROP TABLE x; --",
  lowerBot: 'mozilla/5.0 chrome/42.0.2311.135 edge/12.246'
}
const UA_WEIGHTS = [['bot', 40], ['botSampling', 2], ['headless', 2], ['googleProxy', 12], ['bare', 5], ['chrome', 10], ['iphone', 6],
  ['yahoo', 3], ['office', 3], ['empty', 2], ['nul', 2], ['huge', 1], ['quote', 1], ['lowerBot', 1]]
function pickUa() {
  let r = rand() * UA_WEIGHTS.reduce((s, [, w]) => s + w, 0)
  for (const [k, w] of UA_WEIGHTS) { r -= w; if (r < 0) return k }
  return 'chrome'
}

/** Mô hình: lượt này có bị coi là máy chủ thư tự tải / quét không. */
function isPrefetch(msg, t, uaKey) {
  const ua = UA[uaKey] == null ? null : (UA[uaKey].slice(0, 1000) || null)
  const sent = msg.confirmedAt ?? msg.legacySentAt
  if (sent == null && !msg.linked) return true
  if (sent != null && t < sent + 60) return true
  if (ua && ua.includes('Chrome/42.0.2311.135') && ua.includes('Edge/12.246')) return true
  if (ua && ua.includes('HeadlessChrome/')) return true
  return false
}

// ---------- Kịch bản ----------
const T0 = Date.parse('2026-11-30T03:00:00Z') / 1000
function makeMessages() {
  const list = []
  for (let i = 0; i < N; i++) {
    const create = between(0, 3600)
    const sendDelay = between(1, 40)
    const markFails = chance(0.04)
    const linkFails = chance(0.04)
    const skew = pick([0, 0, 0, 1, -3, 58, -58, 7200, -7200, 300, between(-90, 90)])
    const managed = chance(0.7)
    const legacyRow = chance(0.05) // dòng tạo trước V691: không có sent_confirmed_at, sent_at do máy khách ghi
    const msg = {
      i, create, managed, legacyRow, skew, markFails, linkFails,
      mark: markFails ? null : create + sendDelay,
      link: linkFails ? null : create + sendDelay + between(0, 3),
      detailDeleted: chance(0.03), detailUncommitted: managed && chance(0.03), trackingDeleted: chance(0.03),
      links: chance(0.5) ? between(1, 3) : 0,
      events: []
    }
    if (legacyRow) { msg.mark = create + sendDelay; msg.link = msg.mark + 1 }
    const base = msg.mark ?? msg.link ?? create + sendDelay
    const count = between(0, 6)
    for (let k = 0; k < count; k++) {
      const kind = msg.links && chance(0.3) ? 'click' : 'open'
      const offset = pick([between(-20, 0), between(0, 10), between(0, 10), 59, 60, 61, between(10, 120), between(120, 86400)])
      msg.events.push({ kind, t: Math.max(create, base + offset), ua: pickUa(), link: kind === 'click' ? between(0, msg.links - 1) : 0 })
    }
    list.push(msg)
  }
  // Phát lại dòng thật: [lệch giờ máy so với giờ DB lúc tạo dòng lịch sử, lần mở đầu, lần mở cuối (giây sau lúc tạo dòng
  // lịch sử), số lần mở, số lần bấm, loại User-Agent lần mở cuối, dòng lịch sử do chính sách quản lý].
  for (const [idx, row] of POOL.entries()) {
    const [skew, fo, lo, oc, cc, ua, mg] = row
    const create = between(0, 3600)
    const link = create + between(2, 40)
    const msg = { i: N + idx, pool: true, create, managed: mg === 1, legacyRow: false, skew: skew + 1, markFails: false, linkFails: false,
      mark: link - 1, link, detailDeleted: false, detailUncommitted: false, trackingDeleted: false, links: cc > 0 ? 1 : 0, events: [] }
    if (oc > 0 && fo != null) {
      const times = [fo]
      for (let k = 0; k < oc - 2; k++) times.push(between(Math.min(fo, lo), Math.max(fo, lo)))
      if (oc > 1) times.push(lo)
      for (const t of times) msg.events.push({ kind: 'open', t: Math.max(create, link + t), ua: UA[ua] !== undefined ? ua : 'chrome', link: 0 })
      for (let k = 0; k < cc; k++) msg.events.push({ kind: 'click', t: Math.max(create, link + between(fo, Math.max(fo, lo))), ua: UA[ua] !== undefined ? ua : 'chrome', link: 0 })
    }
    list.push(msg)
  }
  return list
}

// ---------- PostgreSQL với giờ giả ----------
function startPg(work, timeFile) {
  const isRoot = process.getuid && process.getuid() === 0
  const run = (cmd, argv, env = {}) => {
    const full = isRoot ? ['-u', 'postgres', '--', 'env', ...Object.entries(env).map(([k, v]) => `${k}=${v}`), cmd, ...argv] : argv
    const r = spawnSync(isRoot ? 'runuser' : cmd, full, { env: { ...process.env, LC_ALL: 'C', ...env }, encoding: 'utf8' })
    if (r.status !== 0) throw new Error(`${cmd} ${argv.join(' ')}: ${r.stderr || r.stdout}`)
  }
  if (isRoot) execFileSync('chown', ['-R', 'postgres', work])
  run(`${PGBIN}/initdb`, ['-D', `${work}/data`, '-U', 'postgres', '-A', 'trust'], { LC_ALL: 'C' })
  const port = 56000 + (SEED % 900)
  run(`${PGBIN}/pg_ctl`, ['-D', `${work}/data`, '-o', `-p ${port} -k ${work} -c listen_addresses='' -c timezone=UTC`, '-l', `${work}/log`, '-w', 'start'],
    { LC_ALL: 'C', LD_PRELOAD: FAKETIME_LIB, FAKETIME_TIMESTAMP_FILE: timeFile, FAKETIME_NO_CACHE: '1', FAKETIME_DONT_RESET: '1' })
  return { port, stop: () => { try { run(`${PGBIN}/pg_ctl`, ['-D', `${work}/data`, '-m', 'immediate', 'stop']) } catch {} } }
}

function v368Functions() {
  const sql = fs.readFileSync(path.join(ROOT, 'migrations/migration_v368_email_status_observations.sql'), 'utf8')
  return ['aka_agent_mark_email_click', 'aka_agent_mark_email_open', 'aka_agent_project_linked_email_status_v366'].map(name => {
    const m = new RegExp(`(CREATE OR REPLACE FUNCTION public\\.${name}\\(.*?\\$function\\$.*?\\$function\\$\\n;)`, 's').exec(sql)
    if (!m) throw new Error(`thiếu ${name}`)
    return m[1]
  }).join('\n\n')
}

const SCHEMA = `
CREATE SCHEMA supabase_migrations;
CREATE TABLE supabase_migrations.schema_migrations (version text PRIMARY KEY, name text, statements text[]);
CREATE TABLE public.auto_status (id bigint PRIMARY KEY, code text, component_type text);
INSERT INTO public.auto_status VALUES (1,'campaign_detail_success','campaign_detail'),(2,'campaign_detail_viewed','campaign_detail'),(3,'campaign_detail_clicked','campaign_detail');
CREATE TABLE public.auto_campaign_details (
  id bigint PRIMARY KEY, campaign_id bigint, account_id bigint, input_data_id bigint, action_code text,
  status text, status_id bigint, sub_status_id bigint, policy_snapshot jsonb, is_delete boolean DEFAULT false);
CREATE TABLE public.auto_email_message_trackings (
  id bigserial PRIMARY KEY, open_token uuid NOT NULL DEFAULT gen_random_uuid(), campaign_detail_id bigint,
  campaign_id bigint, account_id bigint, input_data_id bigint, recipient_email text, recipient_name text, subject text,
  message_id text, open_count integer NOT NULL DEFAULT 0, click_count integer NOT NULL DEFAULT 0, sent_at timestamptz,
  first_opened_at timestamptz, last_opened_at timestamptz, first_clicked_at timestamptz, last_clicked_at timestamptz,
  last_open_user_agent text, last_click_user_agent text, is_delete boolean NOT NULL DEFAULT false,
  created_at timestamptz DEFAULT now(), updated_at timestamptz DEFAULT now());
CREATE TABLE public.auto_email_link_trackings (
  id bigserial PRIMARY KEY, message_tracking_id bigint, link_index integer, original_url text,
  click_token uuid NOT NULL DEFAULT gen_random_uuid(), click_count integer NOT NULL DEFAULT 0,
  first_clicked_at timestamptz, last_clicked_at timestamptz, last_click_user_agent text,
  is_delete boolean NOT NULL DEFAULT false, created_at timestamptz DEFAULT now(), updated_at timestamptz DEFAULT now());
CREATE ROLE service_role; CREATE ROLE aka_agent_desktop;
GRANT USAGE ON SCHEMA public TO service_role, aka_agent_desktop;
GRANT SELECT ON public.auto_email_message_trackings, public.auto_email_link_trackings TO aka_agent_desktop;
GRANT INSERT (account_id, campaign_id, input_data_id, recipient_email, recipient_name, subject) ON public.auto_email_message_trackings TO aka_agent_desktop;
GRANT UPDATE (campaign_detail_id, is_delete, message_id, sent_at, updated_at) ON public.auto_email_message_trackings TO aka_agent_desktop;
GRANT INSERT (message_tracking_id, original_url, link_index) ON public.auto_email_link_trackings TO aka_agent_desktop;
GRANT USAGE ON ALL SEQUENCES IN SCHEMA public TO aka_agent_desktop;
`

const iso = t => new Date(t * 1000).toISOString()

async function main() {
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'email-track-fuzz-'))
  fs.chmodSync(work, 0o777)
  const timeFile = path.join(work, 'faketime')
  const setTime = t => fs.writeFileSync(timeFile, new Date(t * 1000).toISOString().replace('T', ' ').slice(0, 19) + '\n')
  setTime(T0 - 3600)
  fs.chmodSync(timeFile, 0o666)
  const pg = startPg(work, timeFile)
  const connect = async () => { const c = new Client({ host: work, port: pg.port, user: 'postgres', database: 'postgres' }); await c.connect(); return c }
  const admin = await connect()
  const desktop = await connect()
  const service = await connect()
  try {
    // Kiểm giờ giả có tác dụng.
    const probe = (await admin.query('select now() as n')).rows[0].n
    if (Math.abs(probe.getTime() / 1000 - (T0 - 3600)) > 1) throw new Error(`libfaketime không có tác dụng: ${probe.toISOString()}`)
    await admin.query(SCHEMA)
    await admin.query(v368Functions())
    await admin.query(`CREATE TRIGGER trg_aka_agent_project_linked_email_status_v366 AFTER INSERT OR UPDATE OF campaign_detail_id
      ON public.auto_email_message_trackings FOR EACH ROW EXECUTE FUNCTION aka_agent_project_linked_email_status_v366();
      GRANT EXECUTE ON FUNCTION public.aka_agent_mark_email_open(text,text) TO service_role;
      GRANT EXECUTE ON FUNCTION public.aka_agent_mark_email_click(text,text) TO service_role;`)
    const legacyMessages = []
    const messages = makeMessages()
    // Dòng cũ (trước V691) tạo trước khi apply.
    for (const m of messages.filter(x => x.legacyRow)) legacyMessages.push(m)
    let migrationSql = fs.readFileSync(path.join(ROOT, 'migrations/migration_v691_email_tracking_ignore_prefetch.sql'), 'utf8')
    // Đối chứng: --mutate client-clock (bản V691 đầu, so theo sent_at của máy khách) phải làm bộ thử báo lỗi.
    if (MUTATE === 'client-clock') migrationSql = migrationSql.split('COALESCE(v_message.sent_confirmed_at, v_message.sent_at)').join('v_message.sent_at')
      .replace(/DO \$postflight\$[\s\S]*?\$postflight\$;/, '')
    if (MUTATE === 'no-headless') migrationSql = migrationSql.split("OR v_user_agent LIKE '%HeadlessChrome/%'").join('')
      .replace(/DO \$postflight\$[\s\S]*?\$postflight\$;/, '')
    await admin.query(migrationSql)
    await desktop.query('SET ROLE aka_agent_desktop')
    await service.query('SET ROLE service_role')

    // Sự kiện toàn cục theo giờ giả.
    const timeline = []
    for (const m of messages) {
      timeline.push({ t: m.create, type: 'create', m })
      if (m.mark != null) timeline.push({ t: m.mark, type: 'mark', m })
      if (m.link != null) timeline.push({ t: m.link, type: 'link', m })
      if (m.trackingDeleted) timeline.push({ t: (m.mark ?? m.create) + between(5, 600), type: 'deleteTracking', m })
      if (chance(0.1)) timeline.push({ t: (m.mark ?? m.create) + between(0, 30), type: 'desktopForge', m })
      for (const e of m.events) timeline.push({ t: e.t, type: e.kind, m, e })
    }
    for (let k = 0; k < Math.floor(N / 10); k++) timeline.push({ t: between(0, 3600), type: 'badToken' })
    timeline.sort((a, b) => a.t - b.t || ['create', 'mark', 'link', 'desktopForge', 'deleteTracking', 'open', 'click', 'badToken'].indexOf(a.type) - ['create', 'mark', 'link', 'desktopForge', 'deleteTracking', 'open', 'click', 'badToken'].indexOf(b.type))

    const violations = []
    const bad = (m, msg) => violations.push(`thư ${m ? m.i : '-'}: ${msg}`)
    // Mô hình
    for (const m of messages) Object.assign(m, { model: { open: 0, prefetchOpen: 0, click: 0, prefetchClick: 0, linkClicks: Array(m.links).fill(0), firstOpen: null, sub: null, status: 'thành công' }, linked: false, confirmedAt: null, legacySentAt: null, deleted: false, created: false, detailId: null, linkTokens: [] })
    let detailSeq = 1
    const applyDetailOpen = (m, click) => {
      if (!m.linked || m.detailDeleted) return
      const md = m.model
      if (m.managed) {
        if (m.detailUncommitted) return
        if (click) md.sub = 'clicked'
        else if (md.sub !== 'clicked') md.sub = 'viewed'
      } else {
        if (click && (md.status === 'thành công' || md.status === 'đã xem')) md.status = 'đã click'
        else if (!click && md.status === 'thành công') md.status = 'đã xem'
      }
    }
    for (const ev of timeline) {
      setTime(T0 + ev.t)
      const m = ev.m
      try {
        if (ev.type === 'create') {
          if (m.legacyRow) {
            // Dòng cũ: chèn như trước V691 (sent_at giờ máy khách, không có sent_confirmed_at).
            const r = await admin.query(`INSERT INTO public.auto_email_message_trackings (campaign_id, account_id, input_data_id, recipient_email, sent_at)
              VALUES (1, 7, $1, 'r@example.com', $2) RETURNING id, open_token`, [m.i, iso(T0 + m.mark + m.skew)])
            m.id = r.rows[0].id; m.token = r.rows[0].open_token
            await admin.query('UPDATE public.auto_email_message_trackings SET sent_confirmed_at = NULL WHERE id = $1', [m.id])
            m.legacySentAt = m.mark + m.skew
          } else {
            const r = await desktop.query(`INSERT INTO public.auto_email_message_trackings (campaign_id, account_id, input_data_id, recipient_email, subject)
              VALUES (1, 7, $1, 'r@example.com', 'S') RETURNING id, open_token`, [m.i])
            m.id = r.rows[0].id; m.token = r.rows[0].open_token
          }
          for (let k = 0; k < m.links; k++) {
            const r = await desktop.query(`INSERT INTO public.auto_email_link_trackings (message_tracking_id, original_url, link_index)
              VALUES ($1, $2, $3) RETURNING click_token`, [m.id, `https://example.com/${m.i}/${k}`, k + 1])
            m.linkTokens.push(r.rows[0].click_token)
          }
          m.created = true
        } else if (ev.type === 'mark') {
          if (!m.legacyRow) {
            await desktop.query('UPDATE public.auto_email_message_trackings SET sent_at = $2, message_id = $3, updated_at = $2 WHERE id = $1',
              [m.id, iso(T0 + ev.t + m.skew), `<m${m.i}>`])
            if (m.confirmedAt == null) m.confirmedAt = ev.t
          }
        } else if (ev.type === 'link') {
          const detailId = detailSeq++
          m.detailId = detailId
          await admin.query(`INSERT INTO public.auto_campaign_details (id, campaign_id, account_id, input_data_id, action_code, status, status_id, policy_snapshot, is_delete)
            VALUES ($1, 1, 7, $2, 'email_send', 'thành công', $3, $4, $5)`,
          [detailId, m.i, m.managed ? 1 : null, m.detailUncommitted ? '{"operationState":"unknown"}' : '{"operationState":"committed"}', m.detailDeleted])
          if (m.legacyRow) {
            await admin.query('UPDATE public.auto_email_message_trackings SET campaign_detail_id = $2 WHERE id = $1', [m.id, detailId])
            await admin.query('UPDATE public.auto_email_message_trackings SET sent_confirmed_at = NULL WHERE id = $1', [m.id])
          } else {
            // Như linkEmailMessageTrackingToDetail của app: liên kết rồi tự áp trạng thái cũ theo số đếm.
            const r = await desktop.query(`UPDATE public.auto_email_message_trackings SET campaign_detail_id = $2, updated_at = now()
              WHERE id = $1 AND is_delete = false RETURNING open_count, click_count`, [m.id, detailId])
            if (m.confirmedAt == null && !m.deleted) m.confirmedAt = ev.t
            if (r.rows[0] && !m.managed && !m.detailDeleted) {
              const { open_count: o, click_count: c } = r.rows[0]
              if (c > 0) await admin.query(`UPDATE public.auto_campaign_details SET status = 'đã click' WHERE id = $1 AND status_id IS NULL AND status IN ('thành công','đã xem') AND NOT is_delete`, [detailId])
              else if (o > 0) await admin.query(`UPDATE public.auto_campaign_details SET status = 'đã xem' WHERE id = $1 AND status_id IS NULL AND status = 'thành công' AND NOT is_delete`, [detailId])
            }
          }
          if (!m.deleted) {
            m.linked = true
            // Trigger V366 + app áp trạng thái theo số đếm đã có lúc liên kết.
            if (m.model.click > 0) applyDetailOpen(m, true)
            else if (m.model.open > 0) applyDetailOpen(m, false)
          }
        } else if (ev.type === 'deleteTracking') {
          await desktop.query('UPDATE public.auto_email_message_trackings SET is_delete = true WHERE id = $1', [m.id])
          m.deleted = true
        } else if (ev.type === 'desktopForge') {
          // Desktop không được tự ghi mốc gửi.
          let refused = false
          try { await desktop.query('UPDATE public.auto_email_message_trackings SET sent_confirmed_at = now() - interval \'1 day\' WHERE id = $1', [m.id]) }
          catch (err) { refused = /permission denied/.test(err.message) }
          if (!refused) bad(m, 'Desktop ghi được sent_confirmed_at')
        } else if (ev.type === 'open') {
          const token = chance(0.05) ? `  ${String(m.token).toUpperCase()}  ` : m.token
          const r = (await service.query('SELECT * FROM public.aka_agent_mark_email_open($1, $2)', [token, UA[ev.e.ua]])).rows[0]
          if (m.deleted) { if (r.ok) bad(m, 'mở thư đã xoá vẫn ok'); continue }
          if (!r.ok) { bad(m, 'mở thư hợp lệ trả ok=false'); continue }
          if (isPrefetch(m, ev.t, ev.e.ua)) m.model.prefetchOpen++
          else { m.model.open++; if (m.model.firstOpen == null) m.model.firstOpen = ev.t; applyDetailOpen(m, false) }
        } else if (ev.type === 'click') {
          const r = (await service.query('SELECT * FROM public.aka_agent_mark_email_click($1, $2)', [m.linkTokens[ev.e.link], UA[ev.e.ua]])).rows[0]
          if (m.deleted) { if (r.ok) bad(m, 'bấm thư đã xoá vẫn ok'); continue }
          if (!r.ok || r.original_url !== `https://example.com/${m.i}/${ev.e.link}`) { bad(m, `bấm link hợp lệ hỏng ${JSON.stringify(r)}`); continue }
          if (isPrefetch(m, ev.t, ev.e.ua)) m.model.prefetchClick++
          else {
            m.model.click++; m.model.linkClicks[ev.e.link]++
            m.model.open = Math.max(m.model.open, 1)
            if (m.model.firstOpen == null) m.model.firstOpen = ev.t
            applyDetailOpen(m, true)
          }
        } else if (ev.type === 'badToken') {
          const token = pick(['', 'null', 'not-a-uuid', '00000000-0000-0000-0000-000000000000', "x'; select 1; --", 'ẞ'.repeat(40), '11111111-1111-1111-1111-11111111111g'])
          const a = (await service.query('SELECT ok FROM public.aka_agent_mark_email_open($1, $2)', [token, 'x'])).rows[0]
          const b = (await service.query('SELECT ok FROM public.aka_agent_mark_email_click($1, $2)', [token, 'x'])).rows[0]
          if (a.ok || b.ok) bad(null, `token rác "${token}" trả ok`)
        }
      } catch (err) {
        bad(m, `${ev.type} lỗi: ${err.message}`)
      }
    }

    // So kết quả cuối.
    const rows = new Map((await admin.query('SELECT * FROM public.auto_email_message_trackings')).rows.map(r => [Number(r.id), r]))
    const details = new Map((await admin.query('SELECT * FROM public.auto_campaign_details')).rows.map(r => [Number(r.id), r]))
    const links = (await admin.query('SELECT * FROM public.auto_email_link_trackings ORDER BY message_tracking_id, link_index')).rows
    let prefetchTotal = 0
    let countedTotal = 0
    for (const m of messages) {
      const r = rows.get(Number(m.id))
      if (!r) { bad(m, 'mất dòng theo dõi'); continue }
      const md = m.model
      prefetchTotal += md.prefetchOpen; countedTotal += md.open
      const want = { open_count: md.open, prefetch_open_count: md.prefetchOpen, click_count: md.click, prefetch_click_count: md.prefetchClick }
      for (const [k, v] of Object.entries(want)) if (Number(r[k]) !== v) bad(m, `${k} ${r[k]} ≠ ${v} (skew ${m.skew}, legacy ${m.legacyRow}, markFails ${m.markFails}, linkFails ${m.linkFails})`)
      const firstOpen = r.first_opened_at ? r.first_opened_at.getTime() / 1000 - T0 : null
      if (firstOpen !== md.firstOpen) bad(m, `first_opened_at ${firstOpen} ≠ ${md.firstOpen}`)
      const confirmed = r.sent_confirmed_at ? r.sent_confirmed_at.getTime() / 1000 - T0 : null
      if (!m.legacyRow && (confirmed == null) !== (m.confirmedAt == null)) bad(m, `sent_confirmed_at ${confirmed} ≠ ${m.confirmedAt}`)
      if (!m.legacyRow && confirmed != null && Math.abs(confirmed - m.confirmedAt) > 1) bad(m, `sent_confirmed_at ${confirmed} lệch ${m.confirmedAt}`)
      const mine = links.filter(l => Number(l.message_tracking_id) === Number(m.id))
      mine.forEach((l, k) => { if (Number(l.click_count) !== md.linkClicks[k]) bad(m, `link ${k} click ${l.click_count} ≠ ${md.linkClicks[k]}`) })
      if (m.detailId) {
        const d = details.get(m.detailId)
        const sub = d.sub_status_id == null ? null : ({ 2: 'viewed', 3: 'clicked' })[Number(d.sub_status_id)]
        if (sub !== md.sub) bad(m, `trạng thái phụ ${sub} ≠ ${md.sub} (managed ${m.managed}, uncommitted ${m.detailUncommitted}, deleted ${m.detailDeleted})`)
        if (d.status !== md.status) bad(m, `trạng thái ${d.status} ≠ ${md.status}`)
      }
    }
    console.log(`seed ${SEED}: ${N} thư + ${POOL.length} dòng thật, ${timeline.length} sự kiện, lượt mở tính ${countedTotal}, bỏ qua ${prefetchTotal}`)
    if (POOL.length) {
      const real = messages.filter(m => m.pool)
      const opened = real.filter(m => m.events.length)
      console.log(`  dòng thật có mở: ${opened.length}; sau V691 còn "đã xem": ${opened.filter(m => m.model.open > 0).length}`)
    }
    const groups = {}
    for (const v of violations) { const k = v.replace(/^thư \d+: /, '').replace(/\d+/g, '#').slice(0, 120); groups[k] = (groups[k] || 0) + 1 }
    for (const [k, n] of Object.entries(groups).sort((a, b) => b[1] - a[1]).slice(0, 20)) console.log(`  ${n} × ${k}`)
    if (violations.length) { console.log(violations.slice(0, 8).join('\n')); console.log(`FAILED ${violations.length}`); process.exitCode = 1 }
    else console.log('OK 0 vi phạm')
  } finally {
    await Promise.allSettled([admin.end(), desktop.end(), service.end()])
    pg.stop()
    fs.rmSync(work, { recursive: true, force: true })
  }
}

main().catch(err => { console.error(err); process.exit(1) })
