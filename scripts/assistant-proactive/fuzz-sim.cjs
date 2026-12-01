#!/usr/bin/env node
/*
 * Giả lập ngẫu nhiên Trợ lý aka chủ động (V697) nhiều ngày trên PostgreSQL 16 cục bộ với giờ giả (libfaketime):
 * nền thông báo + Trợ lý aka (pgbase.sh, trigger capture chiến dịch / tài khoản bản production 30/11/2026) + V697,
 * mỗi phút giả: sự kiện ngẫu nhiên (hệ thống / khách tạm dừng, chạy lại, hết data, mất đăng nhập, checkpoint, đăng nhập lại,
 * mở / tắt app máy tính, đọc tin, bấm nút, "Đừng báo loại này", đổi thiết lập) rồi chạy bộ chọn, kiểm bất biến.
 *
 *   PG_MODULE_DIR=<thư mục có node_modules/pg> node scripts/assistant-proactive/fuzz-sim.cjs --seed 1 [--days 3] [--staff 8]
 *
 * Mã thoát 1 khi có vi phạm. Cần libfaketime (apt-get install libfaketime).
 */
'use strict'
const fs = require('fs')
const os = require('os')
const path = require('path')
const { spawnSync } = require('child_process')

const ROOT = path.resolve(__dirname, '../..')
const arg = (k, d) => { const i = process.argv.indexOf(`--${k}`); return i > 0 ? process.argv[i + 1] : d }
const SEED = Number(arg('seed', '1'))
const DAYS = Number(arg('days', '3'))
const NSTAFF = Number(arg('staff', '8'))
const PG_MODULE_DIR = process.env.PG_MODULE_DIR || '/tmp/pgmod'
const { Client } = require(path.join(PG_MODULE_DIR, 'node_modules/pg'))
const FAKETIME_LIB = process.env.FAKETIME_LIB || '/usr/lib/x86_64-linux-gnu/faketime/libfaketime.so.1'

// ---------- ngẫu nhiên có hạt giống ----------
let rs = (SEED * 2654435761) >>> 0 || 1
const rnd = () => { rs ^= rs << 13; rs >>>= 0; rs ^= rs >>> 17; rs ^= rs << 5; rs >>>= 0; return rs / 4294967296 }
const pick = a => a[Math.floor(rnd() * a.length)]
const chance = p => rnd() < p

// ---------- giờ ----------
// Bắt đầu thứ Hai 07/12/2026 05:30 giờ Việt Nam.
const T0 = Date.UTC(2026, 11, 6, 22, 30) / 1000
const vnParts = t => { const d = new Date((t + 7 * 3600) * 1000); return { day: d.toISOString().slice(0, 10), hm: d.getUTCHours() * 60 + d.getUTCMinutes() } }
const hmOf = s => { const [h, m] = s.split(':').map(Number); return h * 60 + m }
const quietAt = (t, cfg) => {
  const s = hmOf(cfg.quietStart || '21:00'), e = hmOf(cfg.quietEnd || '07:00'), x = vnParts(t).hm
  if (s === e) return false
  return s < e ? x >= s && x < e : x >= s || x < e
}

const CONFIGS = [
  { mode: 'all' }, { mode: 'all' }, { mode: 'all' }, { mode: 'all' },
  { mode: 'shadow' }, { mode: 'off' }, { mode: 'admin_akabiz' }, { mode: 'orgs', organizationIds: [2] },
  { mode: 'all', signals: { A3: false } }, { mode: 'all', dailyCap: 1, stuckExtra: 0 },
  { mode: 'all', quietStart: '12:00', quietEnd: '13:00' }, { mode: 'all', holdSeconds: 180 }, { mode: 'all', remindHours: 2 },
]
const full = c => ({ signals: { A1: true, A2: true, A3: true, A4: true }, dailyCap: 3, stuckExtra: 2, quietStart: '21:00', quietEnd: '07:00',
  holdSeconds: 60, remindHours: 24, push: true, email: true, organizationIds: [], ...c, signals: { A1: true, A2: true, A3: true, A4: true, ...(c.signals || {}) } })

const SYSTEM_NOTES = ['Dừng sau 4 data lỗi liên tiếp', 'Tài khoản bị Zalo tạm khoá nhắn tin người lạ (Z120)', 'Kết nối mạng bị gián đoạn',
  'Facebook yêu cầu xác minh 0912345678', 'Có lỗi xảy ra (SYS99)']
const USER_NOTES = [null, '', '  ', 'Chờ data mới', 'Đang chờ tạm dừng sau data hiện tại']

function sh(cmd, env) {
  const r = spawnSync('bash', ['-c', cmd], { env: { ...process.env, ...env }, encoding: 'utf8', maxBuffer: 1 << 26 })
  if (r.status !== 0) throw new Error(`${cmd}\n${r.stdout}\n${r.stderr}`)
  return r.stdout
}

async function main() {
  const work = fs.mkdtempSync(path.join('/tmp', 'proactive-fuzz-'))
  fs.chmodSync(work, 0o777)
  const timeFile = path.join(work, 'faketime')
  const setTime = t => fs.writeFileSync(timeFile, new Date(t * 1000).toISOString().replace('T', ' ').slice(0, 19) + '\n')
  setTime(T0 - 3600)
  fs.chmodSync(timeFile, 0o666)
  const port = String(57000 + (SEED % 900))
  const env = { NOTIFY_PG_TMP: work, NOTIFY_PG_PORT: port, LD_PRELOAD: FAKETIME_LIB, FAKETIME_TIMESTAMP_FILE: timeFile,
    FAKETIME_NO_CACHE: '1', FAKETIME_DONT_RESET: '1', LC_ALL: 'C' }
  const stop = () => { try { sh(`source ${ROOT}/scripts/assistant-proactive/pgbase.sh; stop_pg`, env) } catch {} ; fs.rmSync(work, { recursive: true, force: true }) }
  const violations = []
  const fail = (msg) => { violations.push(msg); if (violations.length <= 30) console.log('VI PHẠM:', msg) }
  let db
  try {
    sh(`source ${ROOT}/scripts/assistant-proactive/pgbase.sh; base >/dev/null 2>&1; psql_ -f ${process.env.MIGRATION_FILE || ROOT + "/migrations/migration_v697_aka_assistant_proactive.sql"} >/dev/null`, env)
    db = new Client({ host: work, port: Number(port), user: 'postgres', database: 'postgres' })
    await db.connect()
    const warnings = []
    db.on('notice', n => { if (n.severity === 'WARNING') warnings.push(n.message) })
    const q = async (sql, params) => (await db.query(sql, params)).rows
    const probe = (await q('select extract(epoch from now())::bigint as t'))[0].t
    if (Math.abs(Number(probe) - (T0 - 3600)) > 2) throw new Error('libfaketime không có tác dụng')

    // ---------- dữ liệu ----------
    await q(`UPDATE public.auto_system_settings SET value = 'true' WHERE key = 'notifications.enabled';
             UPDATE public.auto_system_settings SET value = 'live' WHERE key = 'notifications.delivery_mode';
             DELETE FROM public.auto_campaigns; DELETE FROM public.auto_accounts WHERE id <> 9742;`)
    const staffs = []
    for (let i = 0; i < NSTAFF; i++) {
      const id = 10 + i, org = i % 4 === 3 ? 2 : 1
      const st = { id, org, admin: i === 0, desktop: i % 2 === 0, push: i % 3 !== 2, campaignSub: pick(['none', 'pause', 'both', 'done']),
        accountSub: chance(0.4), accounts: [], campaigns: [], appOpen: false, presence: null }
      staffs.push(st)
      await q(`INSERT INTO public.org_staff (id, organization_id, name, username, password, is_active, is_admin_akabiz) VALUES ($1, $2, $3, $4, 'x', true, $5)`,
        [id, org, `NV ${id}`, `nv${id}`, st.admin])
      if (st.campaignSub !== 'none') {
        const ts = st.campaignSub === 'pause' ? ['tạm dừng'] : st.campaignSub === 'done' ? ['hoàn thành'] : ['hoàn thành', 'tạm dừng']
        await q(`INSERT INTO public.auto_notification_subscriptions (staff_id, organization_id, event_type, scope, is_enabled, filters)
                 VALUES ($1, $2, 'campaign.status_changed', 'own', true, jsonb_build_object('toStatuses', $3::jsonb, 'campaignIds', null))`,
          [id, org, JSON.stringify(ts)])
      }
      if (st.accountSub) await q(`INSERT INTO public.auto_notification_subscriptions (staff_id, organization_id, event_type, scope, is_enabled)
                                  VALUES ($1, $2, 'account.status_changed', 'own', true)`, [id, org])
      if (st.push) {
        const sid = `00000000-0000-4000-8000-${String(id).padStart(12, '0')}`
        await q(`INSERT INTO public.auto_control_sessions (id, staff_id, organization_id, client_type, expires_at) VALUES ($1, $2, $3, 'native', now() + interval '60 days')`, [sid, id, org])
        await q(`INSERT INTO public.auto_notification_devices (staff_id, organization_id, control_session_id, installation_id, platform, bundle_id, provider, push_token,
                   apns_environment, permission_status, is_enabled, is_active, app_version)
                 VALUES ($1, $2, $3, gen_random_uuid(), 'ios', 'net.akabiz.agent', 'apns', md5($1::bigint::text) || md5($2::bigint::text), 'production', 'granted', true, true, '1.2.0')`, [id, org, sid])
        await q(`INSERT INTO public.auto_email_notification_settings (staff_id, organization_id, is_enabled, recipient_emails, verified_emails, push_enabled)
                 VALUES ($1, $2, true, ARRAY['nv${id}@example.com'], ARRAY['nv${id}@example.com'], true)`, [id, org])
      }
      for (let a = 0; a < 3; a++) {
        const aid = id * 100 + a
        const plat = pick(['zalo', 'facebook', 'zalo'])
        st.accounts.push({ id: aid, login: 'đã đăng nhập' })
        await q(`INSERT INTO public.auto_accounts (id, name, flatform_type, login_status, staff_id, organization_id, is_zalo_server)
                 VALUES ($1, $2, $3, 'đã đăng nhập', $4, $5, $6)`, [aid, `TK ${aid} 09${String(aid).padStart(8, '7')}`, plat, id, org, plat === 'zalo' && chance(0.3)])
      }
      for (let k = 0; k < 6; k++) {
        const cid = id * 100 + k
        const acc = k < 5 ? st.accounts[k % 2].id : st.accounts[2].id
        const variant = pick(['plain', 'plain', 'plain', 'refresh', 'dg', 'repeat', 'past', 'journey', 'noend'])
        st.campaigns.push(cid)
        await q(`INSERT INTO public.auto_campaigns (id, name, action_id, account_id, status, staff_id, organization_id, note, schedule, schedule_end_date,
                   refresh_data, extra_settings, data_target_source_mode, schedule_type)
                 VALUES ($1, $2, 'zalo_message_phone', $3, 'chờ xử lý', $4, $5, NULL, now() + interval '2 hours',
                   CASE $6 WHEN 'past' THEN now() - interval '1 day' WHEN 'noend' THEN NULL ELSE now() + interval '20 days' END,
                   $6 = 'refresh', CASE WHEN $6 = 'repeat' THEN '{"repeatAfterCompletionEnabled":true}'::jsonb ELSE '{}'::jsonb END,
                   CASE WHEN $6 = 'dg' THEN 'data_group' END, 'weekly')`,
          [cid, (variant === 'journey' ? '[Quy trình] ' : '') + `CD ${cid}`, acc, id, org, variant])
      }
    }
    // Tài khoản thứ ba của mỗi người chỉ giữ chiến dịch k=5; xoá chiến dịch đó ở một nửa số người để có tài khoản không giữ chiến dịch.
    for (const st of staffs) if (chance(0.5)) { await q('UPDATE public.auto_campaigns SET is_delete = true WHERE id = $1', [st.id * 100 + 5]); st.campaigns.pop() }

    // ---------- trạng thái mô hình ----------
    let cfg = full(CONFIGS[0])
    await q(`UPDATE public.auto_system_settings SET value = $1 WHERE key = 'ai_assistant.proactive'`, [JSON.stringify(CONFIGS[0])])
    const prefsOff = new Set() // `${staff}:${code}`
    const muteAt = new Map()
    const route = (st, code) => {
      if (!['shadow', 'admin_akabiz', 'orgs', 'all'].includes(cfg.mode)) return 'off'
      if (cfg.signals[code] === false) return 'off'
      if (cfg.mode === 'shadow') return 'shadow'
      const inn = cfg.mode === 'all' || (cfg.mode === 'admin_akabiz' && st.admin) || (cfg.mode === 'orgs' && cfg.organizationIds.includes(st.org))
      if (!inn) return 'shadow'
      if (prefsOff.has(`${st.id}:${code}`)) return 'shadow'
      return 'send'
    }
    const byId = new Map(staffs.map(s => [s.id, s]))
    const stats = { ticks: 0, events: 0, newMsgs: 0, reminds: 0, pushed: 0, quietTicks: 0, signals: 0, suppressed: 0, oldPassed: 0 }
    const oldCount = async (kind, entity) => Number((await q(`SELECT count(*) c FROM public.auto_notifications WHERE event_type = $1 AND entity_key = $2`, [kind, entity]))[0].c)
    const sigSnapshot = async () => (await q(`SELECT id, status, data::text, updated_at FROM private.auto_assistant_signals ORDER BY id`)).map(r => JSON.stringify(r)).join('\n')

    // ---------- vòng phút ----------
    const END = T0 + DAYS * 86400
    for (let t = T0; t < END; t += 60) {
      setTime(t)
      // đổi thiết lập ~ mỗi 8 giờ
      if (chance(1 / 480)) {
        const c = pick(CONFIGS); cfg = full(c)
        await q(`UPDATE public.auto_system_settings SET value = $1 WHERE key = 'ai_assistant.proactive'`, [JSON.stringify(c)])
      }
      for (const st of staffs) {
        // app máy tính
        if (st.desktop && chance(0.01)) {
          if (st.appOpen) { await q('UPDATE public.auto_staff_device_presence SET ended_at = now() WHERE instance_id = $1', [st.presence]); st.appOpen = false }
          else {
            st.presence = (await q(`INSERT INTO public.auto_staff_device_presence (instance_id, staff_id, organization_id, device_label, app_version, last_seen_at, started_at)
                                   VALUES (gen_random_uuid(), $1, $2, 'PC', '10.9.0', now(), now()) RETURNING instance_id`, [st.id, st.org]))[0].instance_id
            st.appOpen = true
          }
        }
        if (st.appOpen) await q('UPDATE public.auto_staff_device_presence SET last_seen_at = now() WHERE instance_id = $1', [st.presence])
        // chiến dịch
        for (const cid of st.campaigns) {
          if (!chance(0.003)) continue
          stats.events++
          const kind = pick(['sys_pause', 'sys_pause', 'user_pause', 'resume', 'resume', 'run', 'done', 'reschedule'])
          const cur = (await q('SELECT * FROM public.auto_campaigns WHERE id = $1', [cid]))[0]
          if (kind === 'reschedule') {
            await q(`UPDATE public.auto_campaigns SET schedule = now() - make_interval(mins => $2) WHERE id = $1`, [cid, Math.floor(rnd() * 400) - 60]); continue
          }
          const to = { sys_pause: 'tạm dừng', user_pause: 'tạm dừng', resume: 'chờ xử lý', run: 'đang chạy', done: 'hoàn thành' }[kind]
          const note = kind === 'sys_pause' ? pick(SYSTEM_NOTES) : kind === 'user_pause' ? pick(USER_NOTES) : cur.note
          const willSignal = cur.status !== to && cur.is_delete !== true && (
            (kind === 'sys_pause') ||
            (kind === 'done' && cur.schedule_end_date && cur.refresh_data !== true && cur.data_target_source_mode !== 'data_group'
              && !(cur.extra_settings || {}).repeatAfterCompletionEnabled && !cur.name.startsWith('[Quy trình]')
              && vnParts(Date.parse(cur.schedule_end_date) / 1000).day > vnParts(t).day))
          const code = kind === 'done' ? 'A3' : 'A1'
          const r = willSignal ? route(st, code) : 'none'
          const before = await oldCount('campaign.status_changed', `campaign:${cid}`)
          const sBefore = r === 'off' ? await sigSnapshot() : null
          await q('UPDATE public.auto_campaigns SET status = $2, note = $3 WHERE id = $1', [cid, to, note])
          const after = await oldCount('campaign.status_changed', `campaign:${cid}`)
          if (r === 'send') {
            if (after !== before) fail(`t=${t} ${code} chiến dịch ${cid} tuyến gửi mà thông báo cũ vẫn tạo`)
            const open = await q(`SELECT 1 FROM private.auto_assistant_signals WHERE staff_id = $1 AND code = $2 AND subject_key = $3 AND status IN ('pending','sent')`, [st.id, code, `campaign:${cid}`])
            if (!open.length) fail(`t=${t} ${code} chiến dịch ${cid} tuyến gửi mà không có tín hiệu mở`)
            stats.suppressed++
          } else if (r === 'off') {
            if (await sigSnapshot() !== sBefore) fail(`t=${t} ${code} chiến dịch ${cid} tuyến tắt mà tín hiệu đổi`)
          }
          if (r === 'shadow' || r === 'off') stats.oldPassed += after - before
          if (kind === 'user_pause' && (await q(`SELECT 1 FROM private.auto_assistant_signals WHERE subject_key = $1 AND code = 'A1' AND status IN ('pending','shadow') AND updated_at = now()`, [`campaign:${cid}`])).length && cur.status !== 'tạm dừng')
            fail(`t=${t} khách tự tạm dừng ${cid} (ghi chú ${JSON.stringify(note)}) mà có A1`)
        }
        // tài khoản
        for (const acc of st.accounts) {
          if (!chance(0.002)) continue
          stats.events++
          const to = pick(['chưa đăng nhập', 'checkpoint', 'đã đăng nhập', 'đã đăng nhập'])
          if (to === acc.login) continue
          const held = Number((await q(`SELECT count(*) c FROM public.auto_campaigns WHERE staff_id = $1 AND account_id = $2 AND is_delete IS NOT TRUE AND status IN ('chờ xử lý','đang chạy')`, [st.id, acc.id]))[0].c)
          const lost = to !== 'đã đăng nhập'
          const r = lost && held > 0 ? route(st, 'A2') : 'none'
          const before = await oldCount('account.status_changed', `account:${acc.id}`)
          await q('UPDATE public.auto_accounts SET login_status = $2 WHERE id = $1', [acc.id, to])
          acc.login = to
          const after = await oldCount('account.status_changed', `account:${acc.id}`)
          if (r === 'send' && after !== before) fail(`t=${t} A2 tài khoản ${acc.id} tuyến gửi mà thông báo cũ vẫn tạo`)
          if (lost && held === 0 && (await q(`SELECT 1 FROM private.auto_assistant_signals WHERE subject_key = $1 AND status IN ('pending','shadow') AND updated_at = now()`, [`account:${acc.id}`])).length)
            fail(`t=${t} tài khoản ${acc.id} không giữ chiến dịch mà có A2`)
          if (!lost && (await q(`SELECT 1 FROM private.auto_assistant_signals WHERE subject_key = $1 AND status IN ('pending','shadow','sent')`, [`account:${acc.id}`])).length)
            fail(`t=${t} tài khoản ${acc.id} đăng nhập lại mà A2 còn mở`)
        }
        // khách đọc / bấm / tắt loại
        if (chance(0.02)) {
          const unread = await q(`SELECT id, payload FROM public.auto_notifications WHERE staff_id = $1 AND event_type = 'assistant.proactive' AND read_at IS NULL ORDER BY id`, [st.id])
          if (unread.length) {
            const n = pick(unread)
            const what = pick(['read', 'read', 'acted', 'mute', 'useful'])
            if (what === 'read') await q('UPDATE public.auto_notifications SET read_at = now() WHERE id = $1', [n.id])
            else if (what === 'acted') await q(`SELECT public.aka_agent_control_assistant_proactive($1, $2, 'acted', jsonb_build_object('notificationId', $3::text, 'action', 'open_campaign'))`, [st.id, st.org, n.id])
            else {
              const res = (await q(`SELECT public.aka_agent_control_assistant_proactive($1, $2, 'feedback', jsonb_build_object('notificationId', $3::text, 'value', $4::text)) r`, [st.id, st.org, n.id, what === 'mute' ? 'mute' : 'useful']))[0].r
              if (!res.ok) fail(`phản hồi lỗi ${JSON.stringify(res)}`)
              if (what === 'mute') for (const c of n.payload.codes) { prefsOff.add(`${st.id}:${c}`); muteAt.set(`${st.id}:${c}`, t) }
            }
          }
        }
        if (chance(0.002)) {
          const code = pick(['A1', 'A2', 'A3', 'A4']), mode = pick(['on', 'off'])
          const res = (await q(`SELECT public.aka_agent_control_assistant_proactive($1, $2, 'set_pref', jsonb_build_object('code', $3::text, 'mode', $4::text)) r`, [st.id, st.org, code, mode]))[0].r
          if (!res.ok) fail(`set_pref lỗi ${JSON.stringify(res)}`)
          if (mode === 'off') { prefsOff.add(`${st.id}:${code}`); muteAt.set(`${st.id}:${code}`, t) } else { prefsOff.delete(`${st.id}:${code}`); muteAt.delete(`${st.id}:${code}`) }
        }
      }

      // ---------- bộ chọn ----------
      const maxBefore = Number((await q(`SELECT coalesce(max(id), 0) m FROM public.auto_notifications`))[0].m)
      const res = (await q('SELECT private.aka_agent_proactive_tick(now()) r'))[0].r
      stats.ticks++
      if (res.quiet) stats.quietTicks++
      const created = await q(`SELECT n.*, (SELECT count(*) FROM public.auto_notification_deliveries d WHERE d.notification_id = n.id AND d.channel = 'push') AS pushes,
                                      (SELECT count(*) FROM public.auto_notification_deliveries d WHERE d.notification_id = n.id AND d.channel = 'email') AS emails
                                 FROM public.auto_notifications n WHERE n.id > $1 AND n.event_type = 'assistant.proactive' ORDER BY n.id`, [maxBefore])
      if (created.length && (cfg.mode === 'off' || cfg.mode === 'shadow')) fail(`t=${t} chế độ ${cfg.mode} mà có tin chủ động`)
      if (created.length && quietAt(t, cfg)) fail(`t=${t} giờ yên lặng mà có tin chủ động`)
      for (const n of created) {
        const st = byId.get(Number(n.staff_id))
        const ids = n.payload.signalIds.map(Number)
        const sigs = await q(`SELECT * FROM private.auto_assistant_signals WHERE id = ANY($1::bigint[])`, [ids])
        if (sigs.length !== ids.length) fail(`t=${t} tin ${n.id} trỏ tín hiệu không có`)
        if (n.payload.kind === 'new') {
          stats.newMsgs++
          // mỗi tín hiệu chỉ một tin mới
          const dup = await q(`SELECT count(*) c FROM public.auto_notifications WHERE event_type = 'assistant.proactive' AND payload ->> 'kind' = 'new'
                                AND payload -> 'signalIds' @> ANY (ARRAY(SELECT jsonb_build_array(x) FROM unnest($1::bigint[]) x))`, [ids])
          if (Number(dup[0].c) !== 1) fail(`t=${t} tín hiệu ${ids} có ${dup[0].c} tin mới`)
          // chờ gom
          const minDet = Math.min(...sigs.map(s => Date.parse(s.detected_at) / 1000))
          if (minDet > t - cfg.holdSeconds) fail(`t=${t} tin ${n.id} gửi trước thời gian chờ gom (${t - minDet}s)`)
          for (const s of sigs) {
            if (s.staff_id !== n.staff_id) fail(`t=${t} tin ${n.id} gộp tín hiệu người khác`)
            if (route(st, s.code) !== 'send') fail(`t=${t} tin ${n.id} chứa ${s.code} mà tuyến mô hình là ${route(st, s.code)}`)
            const m = muteAt.get(`${st.id}:${s.code}`)
            if (m !== undefined && m <= t) fail(`t=${t} ${s.code} đã tắt lúc ${m} mà vẫn gửi`)
            if (s.code === 'A1' || s.code === 'A3') {
              const c = (await q('SELECT status, is_delete FROM public.auto_campaigns WHERE id = $1', [s.campaign_id]))[0]
              if (c.is_delete || c.status !== (s.code === 'A1' ? 'tạm dừng' : 'hoàn thành')) fail(`t=${t} gửi ${s.code} chiến dịch ${s.campaign_id} đang "${c.status}"`)
            } else if (s.code === 'A2') {
              const a = (await q('SELECT login_status FROM public.auto_accounts WHERE id = $1', [s.account_id]))[0]
              if (!['chưa đăng nhập', 'checkpoint'].includes(a.login_status)) fail(`t=${t} gửi A2 tài khoản ${s.account_id} đang "${a.login_status}"`)
            } else if (s.code === 'A4') {
              if (st.appOpen) fail(`t=${t} gửi A4 khi app đang mở (người ${st.id})`)
            }
          }
          // trần đẩy mỗi ngày
          if (Number(n.pushes) > 0) {
            stats.pushed++
            const dayStart = (await q(`SELECT (date_trunc('day', now() AT TIME ZONE 'Asia/Ho_Chi_Minh')) AT TIME ZONE 'Asia/Ho_Chi_Minh' AS d`))[0].d
            const prior = Number((await q(`SELECT count(*) c FROM public.auto_notifications WHERE staff_id = $1 AND event_type = 'assistant.proactive' AND deliver_after >= $2 AND id < $3`, [st.id, dayStart, n.id]))[0].c)
            if (prior >= cfg.dailyCap + cfg.stuckExtra) fail(`t=${t} tin ${n.id} đẩy khi đã có ${prior} tin hôm nay (trần ${cfg.dailyCap + cfg.stuckExtra})`)
            if (!st.push) fail(`t=${t} đẩy cho người không có iPhone`)
          }
          if (Number(n.emails) > 0) fail(`t=${t} tin mới ${n.id} có email`)
        } else if (n.payload.kind === 'remind') {
          stats.reminds++
          if (!sigs.length || !sigs.every(x => ['A1', 'A2'].includes(x.code))) fail(`t=${t} nhắc lại sai loại`)
          if (new Set(sigs.map(x => String(x.notification_id))).size !== 1) fail(`t=${t} nhắc lại gộp việc của nhiều tin gốc`)
          const sameOrig = Number((await q(`SELECT count(*) c FROM public.auto_notifications WHERE event_type = 'assistant.proactive' AND payload ->> 'kind' = 'remind'
                                              AND payload -> 'signalIds' @> jsonb_build_array($1::bigint) AND id <> $2 AND deliver_after = $3`, [sigs[0].id, n.id, n.deliver_after]))[0].c)
          if (sameOrig) fail(`t=${t} một tin gốc nhắc thành nhiều tin`)
          for (const s of sigs) {
            if (Date.parse(s.sent_at) / 1000 > t - cfg.remindHours * 3600) fail(`t=${t} nhắc lại sớm (${(t - Date.parse(s.sent_at) / 1000) / 3600} giờ)`)
            const orig = (await q('SELECT read_at FROM public.auto_notifications WHERE id = $1', [s.notification_id]))[0]
            if (orig.read_at) fail(`t=${t} nhắc lại tin đã đọc`)
            if (s.acted_at) fail(`t=${t} nhắc lại việc đã bấm nút`)
            const cnt = Number((await q(`SELECT count(*) c FROM public.auto_notifications WHERE event_type = 'assistant.proactive' AND payload ->> 'kind' = 'remind' AND payload -> 'signalIds' @> jsonb_build_array($1::bigint)`, [s.id]))[0].c)
            if (cnt !== 1) fail(`t=${t} tín hiệu ${s.id} nhắc ${cnt} lần`)
            if (route(st, s.code) !== 'send') fail(`t=${t} nhắc lại khi tuyến ${route(st, s.code)}`)
          }
          if (Number(n.pushes) > 0) {
            const dayStart = (await q(`SELECT (date_trunc('day', now() AT TIME ZONE 'Asia/Ho_Chi_Minh')) AT TIME ZONE 'Asia/Ho_Chi_Minh' AS d`))[0].d
            const prior = Number((await q(`SELECT count(*) c FROM public.auto_notifications WHERE staff_id = $1 AND event_type = 'assistant.proactive' AND deliver_after >= $2 AND id < $3`, [st.id, dayStart, n.id]))[0].c)
            if (prior >= cfg.dailyCap + cfg.stuckExtra) fail(`t=${t} nhắc lại ${n.id} đẩy khi đã có ${prior} tin hôm nay`)
          }
        }
        if (n.content_status !== 'ready') fail(`tin ${n.id} không ready`)
        const inbox = await q('SELECT 1 FROM public.ai_message WHERE notification_id = $1', [n.id])
        if (!inbox.length) fail(`t=${t} tin ${n.id} không vào hộp Trợ lý aka`)
      }
      // dải việc cần làm: mọi mục A1–A3 còn đúng
      if (t % 600 === 0) {
        for (const st of staffs) {
          const r = (await q(`SELECT public.aka_agent_control_assistant_proactive($1, $2, 'state', '{}') r`, [st.id, st.org]))[0].r
          if (!r.ok) fail(`state lỗi ${JSON.stringify(r)}`)
          for (const it of r.todo || []) {
            if (it.code === 'A1' || it.code === 'A3') {
              const c = (await q('SELECT status, is_delete FROM public.auto_campaigns WHERE id = $1', [it.campaignId]))[0]
              if (c.is_delete || c.status !== (it.code === 'A1' ? 'tạm dừng' : 'hoàn thành')) fail(`t=${t} dải còn ${it.code} chiến dịch ${it.campaignId} đang "${c.status}"`)
            } else if (it.code === 'A2') {
              const a = (await q('SELECT login_status FROM public.auto_accounts WHERE id = $1', [it.accountId]))[0]
              if (!['chưa đăng nhập', 'checkpoint'].includes(a.login_status)) fail(`t=${t} dải còn A2 tài khoản đã đăng nhập`)
            }
            if (!Array.isArray(it.actions) || it.actions.length > 2 || !it.title || !it.line) fail(`mục dải sai khuôn ${JSON.stringify(it)}`)
            if (/[0-9]{9,}/.test(it.line)) fail(`mục dải lộ dãy số dài: ${it.line}`)
          }
        }
      }
      if (warnings.length) { fail(`cảnh báo trigger: ${warnings.splice(0).join(' | ')}`) }
    }
    stats.signals = Number((await q('SELECT count(*) c FROM private.auto_assistant_signals'))[0].c)
    const byCode = await q(`SELECT code, status, count(*)::int c FROM private.auto_assistant_signals GROUP BY 1, 2 ORDER BY 1, 2`)
    console.log(JSON.stringify({ seed: SEED, days: DAYS, staff: NSTAFF, ...stats, byCode: byCode.map(r => `${r.code}/${r.status}=${r.c}`).join(' ') }))
  } finally {
    if (db) await db.end().catch(() => {})
    stop()
  }
  if (violations.length) { console.log(`${violations.length} vi phạm`); process.exit(1) }
  console.log(`VÒNG ${SEED} SẠCH`)
}
main().catch(e => { console.error(e); process.exit(2) })
