#!/usr/bin/env node
/*
 * Giả lập nhiều ngày cho V723 (ngày kết thúc đồng bộ Nhóm data) trên PostgreSQL cục bộ, không chạm DB thật.
 *
 * Schema + thân 10 hàm production như v723-smoke.cjs; V723 nguyên văn. Đồng hồ giả: mọi now() trong hàm public / private được
 * đổi sang private.sim_now() (đọc bảng private.sim_clock) sau khi dựng, nên chỉ nguồn giờ đổi, logic giữ nguyên.
 * Bộ đẩy data vào chiến dịch (sync / chạy nền V484) là mô hình trong script này: chỉ đẩy vào nguồn đang "active", như hàm
 * production (aka_agent_internal_route_data_group_member, slice chạy nền).
 *
 * Mỗi bước: đặt giờ, làm 1–3 việc ngẫu nhiên (tạo chiến dịch + đặt đồng bộ lần đầu, thêm người vào nhóm, worker chạy nền,
 * gửi data, tạm dừng / tiếp tục, sửa đồng bộ, app cũ bật lại, dừng tay, xoá, gọi sai), chạy job V723, rồi so với mô hình độc lập.
 * Mốc 23:59:30 / 00:00:00 / 00:00:30 / 00:05 giờ Việt Nam ngày nào cũng có.
 *
 *   CHAT_REPO=<akaAgentChatApi có node_modules/pg> LC_ALL=C node scripts/data-group-sync-end/sim-days.cjs --seed 1 [--days 10]
 * Mã thoát 1 khi có vi phạm.
 */
'use strict'
const fs = require('node:fs')
const path = require('node:path')
const { startCluster } = require('../fixtures/campaign-outcome-engine/pg-fixture.cjs')
const { buildSchema } = require('./fixture-db.cjs')

const ROOT = path.resolve(__dirname, '../..')
const MIGRATION_TEXT = fs.readFileSync(path.join(ROOT, 'migrations/migration_v723_data_group_sync_end.sql'), 'utf8')

// --mutate <tên>: cố tình làm hỏng V723 để chứng minh bộ giả lập bắt được (mỗi bản phải ra vi phạm).
const MUTATIONS = {
  'stop-on-end-day': [['      AND (source.sync_once OR source.sync_end_date < v_today)', '      AND (source.sync_once OR source.sync_end_date <= v_today)'],
    ['(v_source.sync_end_date IS NOT NULL AND v_source.sync_end_date < v_today))', '(v_source.sync_end_date IS NOT NULL AND v_source.sync_end_date <= v_today))']],
  'ignore-route-pending': [['      AND NOT private.aka_agent_data_group_route_pending(source.group_id)\n', '\n'],
    ['        OR private.aka_agent_data_group_route_pending(v_source.group_id)\n', '\n']],
  'utc-today': [["AS $$ SELECT (now() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date $$;", "AS $$ SELECT (now() AT TIME ZONE 'UTC')::date $$;"]],
  'no-reopen-date': [['    NEW.sync_end_date := v_today + 30;\n', '\n']],
  'no-phase-2': [["      AND campaign.status = 'chờ xử lý'\n      AND COALESCE(campaign.is_delete, false) = false\n      AND source.status = 'stopped'",
    "      AND campaign.status = 'chờ xử lý'\n      AND COALESCE(campaign.is_delete, false) = false\n      AND source.status = 'stopped' AND false"]],
  'once-no-immediate-stop': [["    IF v_source.status = 'active' AND NOT private.aka_agent_data_group_route_pending(v_source.group_id) THEN",
    "    IF false THEN"]]
}
const MUTATE = (() => {
  const index = process.argv.indexOf('--mutate')
  return index >= 0 ? process.argv[index + 1] : null
})()
let MIGRATION = MIGRATION_TEXT
if (MUTATE) {
  if (!MUTATIONS[MUTATE]) throw new Error(`không có bản làm hỏng ${MUTATE}`)
  for (const [from, to] of MUTATIONS[MUTATE]) {
    if (!MIGRATION.includes(from)) throw new Error(`bản làm hỏng ${MUTATE}: không thấy đoạn ${from.slice(0, 60)}`)
    MIGRATION = MIGRATION.split(from).join(to)
  }
}

const args = process.argv.slice(2)
const argValue = (name, fallback) => {
  const index = args.indexOf(`--${name}`)
  return index >= 0 ? args[index + 1] : fallback
}
const SEED = Number(argValue('seed', '1'))
const DAYS = Number(argValue('days', '10'))
const PORT = Number(argValue('port', String(55800 + (SEED % 150))))

function mulberry32(seed) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
const rand = mulberry32(SEED * 7919 + 17)
const chance = p => rand() < p
const pick = list => list[Math.floor(rand() * list.length)]
const randInt = (lo, hi) => lo + Math.floor(rand() * (hi - lo + 1))

const VN_OFFSET = 7 * 3600_000
const vnDate = ms => new Date(ms + VN_OFFSET).toISOString().slice(0, 10)
const vnClock = ms => new Date(ms + VN_OFFSET).toISOString().slice(11, 19)
const addDays = (key, days) => {
  const [y, m, d] = key.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d) + days * 86400_000).toISOString().slice(0, 10)
}
const ddmmyyyy = key => `${key.slice(8, 10)}/${key.slice(5, 7)}/${key.slice(0, 4)}`

// Nhân viên: 10 (tổ chức 1, đẩy data ngay), 11 (tổ chức 1, đã khoá), 20 (tổ chức 2, đẩy data chạy nền).
const STAFF = {
  10: { org: 1, account: 100, groups: [500, 501], active: true },
  11: { org: 1, account: 101, groups: [502], active: false },
  20: { org: 2, account: 200, groups: [600, 601], active: true }
}
const ASYNC_ORG = 2
const groupOrg = group => (group >= 600 ? 2 : 1)

const violations = []
const stats = {
  steps: 0, jobRuns: 0, created: 0, createdOnce: 0, createdLegacy: 0, membersAdded: 0, routed: 0,
  stopsSyncEnded: 0, stopsSyncOnce: 0, jobCompletions: 0, runnerCompletions: 0, editCalls: 0, reopens: 0,
  oldAppReactivates: 0, manualStops: 0, drains: 0, deletes: 0, invalidCalls: 0, lockedSkips: 0, asyncLeaksOnce: 0,
  owedChecked: 0, owedCancelled: 0, stopDelayMax: 0, midnightLagJobs: 0
}
function violation(message) {
  violations.push(`[seed ${SEED} bước ${stats.steps} ${simNowIso}] ${message}`)
}

let db
let other
let simNow = 0
let simNowIso = ''
const campaigns = new Map() // id → mô hình
let nextCampaignId = 2000
let requestCounter = 0
const req = tag => `sim-${SEED}-${tag}-${++requestCounter}`
const owed = [] // { campaign, member, jobId|null }

async function q(sql, params) {
  return db.query(sql, params)
}

async function setClock(ms) {
  simNow = ms
  simNowIso = new Date(ms).toISOString()
  await q('UPDATE private.sim_clock SET t = $1', [simNowIso])
}

async function setup() {
  await buildSchema(db)
  await q(`
    INSERT INTO public.org_staff (id, organization_id, is_active) VALUES (10, 1, true), (11, 1, false), (20, 2, true);
    INSERT INTO public.auto_accounts (id, staff_id, organization_id, flatform_type, name, is_delete)
      VALUES (100, 10, 1, 'facebook', 'fb A', false), (101, 11, 1, 'facebook', 'fb B', false), (200, 20, 2, 'facebook', 'fb C', false);
    INSERT INTO public.auto_account_contact_groups (id, staff_id, organization_id, purpose, is_delete, revision, name) VALUES
      (500, 10, 1, 'data_group', false, 1, 'Nhóm 500'), (501, 10, 1, 'data_group', false, 1, 'Nhóm 501'),
      (502, 11, 1, 'data_group', false, 1, 'Nhóm 502'),
      (600, 20, 2, 'data_group', false, 1, 'Nhóm 600'), (601, 20, 2, 'data_group', false, 1, 'Nhóm 601');
    CREATE OR REPLACE FUNCTION private.aka_agent_data_group_route_async(bigint) RETURNS boolean LANGUAGE sql STABLE AS
      $$ SELECT $1 = ${ASYNC_ORG} $$;
    CREATE TABLE public.sim_members (id bigserial PRIMARY KEY, group_id bigint NOT NULL, added_at timestamptz NOT NULL);
    CREATE TABLE public.sim_job_members (job_id bigint NOT NULL, member_id bigint NOT NULL);
  `)
  await q(MIGRATION)
  // Đồng hồ giả.
  await q(`CREATE TABLE private.sim_clock (t timestamptz NOT NULL);
    INSERT INTO private.sim_clock VALUES (now());
    CREATE FUNCTION private.sim_now() RETURNS timestamptz LANGUAGE sql STABLE AS $$ SELECT t FROM private.sim_clock LIMIT 1 $$;`)
  const fns = await q(`SELECT p.oid, p.proname FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname IN ('public', 'private') AND p.proname <> 'sim_now' AND p.prosrc ~ 'now\\(\\)'`)
  for (const fn of fns.rows) {
    const def = (await q('SELECT pg_get_functiondef($1) AS d', [fn.oid])).rows[0].d
    await q(def.replace(/\bnow\(\)/g, 'private.sim_now()'))
  }
  const leftover = await q(`SELECT count(*)::int AS n FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname IN ('public', 'private') AND p.proname <> 'sim_now' AND p.prosrc ~ '\\mnow\\(\\)'`)
  if (leftover.rows[0].n !== 0) throw new Error('còn hàm dùng now() thật')
  stats.patchedFunctions = fns.rows.length
}

// ---- Đọc trạng thái -------------------------------------------------------------------------------------------------------
async function readState() {
  const rows = (await q(`SELECT c.id, c.status, c.is_delete, s.id AS source_id, s.status AS source_status, s.stop_reason,
      s.sync_end_date::text AS sync_end_date, s.sync_once, s.stopped_at, s.group_id,
      (SELECT count(*)::int FROM public.auto_campaign_input_data i WHERE i.campaign_id = c.id AND COALESCE(i.is_delete, false) = false
        AND i.status IN ('chờ xử lý', 'đang chạy')) AS pending_input
    FROM public.auto_campaigns c JOIN public.auto_campaign_data_group_sources s ON s.campaign_id = c.id`)).rows
  return new Map(rows.map(r => [Number(r.id), r]))
}
async function groupPending(group) {
  return (await q(`SELECT EXISTS (SELECT 1 FROM private.auto_data_group_route_jobs WHERE group_id = $1 AND status IN ('pending', 'running')) AS p`, [group])).rows[0].p
}
async function campaignHas(campaignId, memberId) {
  return (await q(`SELECT EXISTS (SELECT 1 FROM public.auto_campaign_input_data WHERE campaign_id = $1 AND uid = $2) AS e`,
    [campaignId, String(memberId)])).rows[0].e
}

// ---- Bộ đẩy data (mô hình) ------------------------------------------------------------------------------------------------
async function routeMember(campaignId, memberId) {
  const done = await q(`INSERT INTO public.auto_campaign_input_data (campaign_id, uid, status, is_delete, created_at)
    SELECT $1, $2, 'chờ xử lý', false, private.sim_now()
    WHERE NOT EXISTS (SELECT 1 FROM public.auto_campaign_input_data WHERE campaign_id = $1 AND uid = $2)
    RETURNING id`, [campaignId, String(memberId)])
  if (done.rowCount) stats.routed += 1
  return done.rowCount > 0
}
async function routeToActiveSources(group, memberIds) {
  const sources = (await q(`SELECT s.campaign_id FROM public.auto_campaign_data_group_sources s
    JOIN public.auto_campaigns c ON c.id = s.campaign_id
    WHERE s.group_id = $1 AND s.status = 'active' AND COALESCE(c.is_delete, false) = false`, [group])).rows
  for (const { campaign_id: campaignId } of sources) {
    for (const memberId of memberIds) {
      const inserted = await routeMember(Number(campaignId), memberId)
      const model = campaigns.get(Number(campaignId))
      if (inserted && model?.mode === 'once' && Number(memberId) > model.lastMemberAtCreate) {
        // Bỏ tích lúc tạo mà người thêm sau vẫn vào: chỉ chấp nhận ở tổ chức chạy nền khi lúc đó nhóm còn việc đẩy chưa xong.
        if (groupOrg(group) !== ASYNC_ORG) violation(`chiến dịch ${campaignId} chỉ lấy lúc tạo mà nhận người ${memberId} thêm sau (đẩy ngay)`)
        else stats.asyncLeaksOnce += 1
      }
    }
  }
}
async function routeSnapshot(sourceId) {
  const source = (await q(`SELECT campaign_id, group_id, status FROM public.auto_campaign_data_group_sources WHERE id = $1`, [sourceId])).rows[0]
  if (!source || !['active', 'baselining'].includes(source.status)) return
  const members = (await q(`SELECT id FROM public.sim_members WHERE group_id = $1 ORDER BY id`, [source.group_id])).rows
  for (const m of members) await routeMember(Number(source.campaign_id), Number(m.id))
}
// Hàm production gọi aka_agent_internal_route_group_snapshot (bản giả ghi vào test_calls) khi đẩy ngay.
async function drainSnapshotCalls() {
  const calls = (await q(`DELETE FROM public.test_calls WHERE fn = 'route_group_snapshot' RETURNING args`)).rows
  for (const call of calls) await routeSnapshot(Number(call.args[0]))
}
async function workerStep(probability) {
  const jobs = (await q(`SELECT id, kind, group_id, source_ids FROM private.auto_data_group_route_jobs WHERE status = 'pending' ORDER BY id`)).rows
  for (const job of jobs) {
    if (!chance(probability)) continue
    await q(`UPDATE private.auto_data_group_route_jobs SET status = 'running', started_at = private.sim_now() WHERE id = $1`, [job.id])
    if (job.kind === 'baseline') {
      for (const sourceId of job.source_ids || []) await routeSnapshot(Number(sourceId))
    } else {
      const members = (await q(`SELECT member_id FROM public.sim_job_members WHERE job_id = $1 ORDER BY member_id`, [job.id])).rows.map(r => Number(r.member_id))
      await routeToActiveSources(Number(job.group_id), members)
    }
    await q(`UPDATE private.auto_data_group_route_jobs SET status = 'completed', finished_at = private.sim_now() WHERE id = $1`, [job.id])
  }
}

function cancelOwed(campaignId) {
  for (let i = owed.length - 1; i >= 0; i -= 1) {
    if (owed[i].campaign === campaignId) { owed.splice(i, 1); stats.owedCancelled += 1 }
  }
}
async function snapshotOwed(campaignId, group, jobId) {
  const members = (await q(`SELECT id FROM public.sim_members WHERE group_id = $1`, [group])).rows
  for (const m of members) owed.push({ campaign: campaignId, member: Number(m.id), jobId })
}
async function latestBaselineJob(sourceId) {
  const row = (await q(`SELECT id FROM private.auto_data_group_route_jobs WHERE kind = 'baseline' AND $1 = ANY(source_ids)
    ORDER BY id DESC LIMIT 1`, [sourceId])).rows[0]
  return row ? Number(row.id) : null
}

// ---- Gọi hàm thật ---------------------------------------------------------------------------------------------------------
async function setSync(model, enabled, date, initial) {
  return (await q(`SELECT public.aka_agent_set_campaign_data_group_sync($1, $2, $3, $4, $5::date, $6, $7) AS r`,
    [model.staff, model.org, model.id, enabled, date, initial, req('sync')])).rows[0].r
}

// ---- Việc ngẫu nhiên ------------------------------------------------------------------------------------------------------
async function createCampaign() {
  const staffId = chance(0.12) ? 11 : pick([10, 10, 20, 20])
  const staff = STAFF[staffId]
  const group = pick(staff.groups)
  const id = nextCampaignId++
  const today = vnDate(simNow)
  await q(`INSERT INTO public.auto_campaigns (id, staff_id, organization_id, account_id, data_target_source_mode, data_group_id,
      status, name, is_delete) VALUES ($1, $2, $3, $4, 'data_group', $5, 'chờ xử lý', $6, false)`,
  [id, staffId, staff.org, staff.account, group, `CD ${id}`])
  const lastMember = Number((await q(`SELECT COALESCE(max(id), 0) AS m FROM public.sim_members`)).rows[0].m)
  // Gắn nguồn như hàm bind production: nguồn "active", đẩy snapshot ngay hoặc qua việc chạy nền "baseline".
  const source = (await q(`INSERT INTO public.auto_campaign_data_group_sources (campaign_id, group_id, staff_id, organization_id,
      status, baseline_revision, started_at, last_ingest_at)
    VALUES ($1, $2, $3, $4, 'active', 1, private.sim_now(), private.sim_now()) RETURNING id`, [id, group, staffId, staff.org])).rows[0]
  const model = { id, staff: staffId, org: staff.org, group, sourceId: Number(source.id), mode: 'legacy', end: null,
    lastMemberAtCreate: lastMember, deleted: false, jobStopsSyncEnded: 0, jobCompletions: 0 }
  campaigns.set(id, model)
  let jobId = null
  if (staff.org === ASYNC_ORG) {
    jobId = Number((await q(`INSERT INTO private.auto_data_group_route_jobs (kind, group_id, source_id, group_revision, staff_id,
        organization_id, source_ids, status) VALUES ('baseline', $1, $2, 1, $3, $4, ARRAY[$2]::bigint[], 'pending') RETURNING id`,
    [group, source.id, staffId, staff.org])).rows[0].id)
  } else {
    await routeSnapshot(Number(source.id))
  }
  await snapshotOwed(id, group, jobId)
  stats.created += 1

  if (staffId === 11 || chance(0.1)) {
    // Chiến dịch tạo bằng app cũ (không gọi RPC). Nhân viên đã khoá: đặt thẳng mốc để job thử nhánh bỏ qua.
    if (staffId === 11 && chance(0.7)) {
      model.mode = 'until'
      model.end = addDays(today, randInt(0, 2))
      await q(`UPDATE public.auto_campaign_data_group_sources SET sync_end_date = $1::date WHERE id = $2`, [model.end, model.sourceId])
    } else {
      stats.createdLegacy += 1
    }
    return
  }
  if (chance(0.3)) {
    const before = await q(`SELECT status FROM public.auto_campaign_data_group_sources WHERE id = $1`, [model.sourceId])
    await setSync(model, false, null, true)
    model.mode = 'once'
    stats.createdOnce += 1
    const after = (await q(`SELECT status, stop_reason, sync_once FROM public.auto_campaign_data_group_sources WHERE id = $1`, [model.sourceId])).rows[0]
    if (!after.sync_once) violation(`chiến dịch ${id} bỏ tích lúc tạo mà sync_once chưa bật`)
    const pending = await groupPending(group)
    if (before.rows[0].status === 'active' && !pending && after.status !== 'stopped') violation(`chiến dịch ${id} bỏ tích, không có việc chạy nền mà nguồn chưa dừng`)
    if (after.status === 'stopped' && after.stop_reason !== 'sync_once') violation(`chiến dịch ${id} dừng với lý do ${after.stop_reason}`)
    return
  }
  const end = chance(0.05) ? addDays(today, randInt(30, 365)) : addDays(today, randInt(0, 5))
  const result = await setSync(model, true, end, true)
  model.mode = 'until'
  model.end = end
  if (result.sync_end_date !== end) violation(`chiến dịch ${id} đặt ngày ${end} mà RPC trả ${result.sync_end_date}`)
}

async function addMembers() {
  const group = pick([500, 501, 502, 600, 601])
  const count = randInt(1, 4)
  const ids = []
  for (let i = 0; i < count; i += 1) {
    ids.push(Number((await q(`INSERT INTO public.sim_members (group_id, added_at) VALUES ($1, private.sim_now()) RETURNING id`, [group])).rows[0].id))
  }
  stats.membersAdded += count
  const today = vnDate(simNow)
  const state = await readState()
  let jobId = null
  if (groupOrg(group) === ASYNC_ORG) {
    jobId = Number((await q(`INSERT INTO private.auto_data_group_route_jobs (kind, group_id, group_revision, staff_id, organization_id, status)
      VALUES ('ingest', $1, 1, 20, 2, 'pending') RETURNING id`, [group])).rows[0].id)
    for (const memberId of ids) await q(`INSERT INTO public.sim_job_members VALUES ($1, $2)`, [jobId, memberId])
  }
  for (const model of campaigns.values()) {
    if (model.group !== group || model.deleted) continue
    const row = state.get(model.id)
    if (!row || row.source_status !== 'active') continue
    const isOwed = model.mode === 'legacy' || (model.mode === 'until' && row.sync_end_date && today <= row.sync_end_date) ||
      (model.mode === 'until' && !row.sync_end_date)
    if (isOwed) for (const memberId of ids) owed.push({ campaign: model.id, member: memberId, jobId })
  }
  if (groupOrg(group) !== ASYNC_ORG) await routeToActiveSources(group, ids)
}

async function sendData() {
  const list = [...campaigns.values()].filter(m => !m.deleted)
  if (!list.length) return
  const model = pick(list)
  const status = (await q(`SELECT status FROM public.auto_campaigns WHERE id = $1`, [model.id])).rows[0].status
  if (status !== 'chờ xử lý') return
  await q(`UPDATE public.auto_campaign_input_data SET status = 'hoàn thành', date_action = private.sim_now()
    WHERE campaign_id = $1 AND status = 'đang chạy'`, [model.id])
  await q(`UPDATE public.auto_campaign_input_data SET status = 'hoàn thành', date_action = private.sim_now()
    WHERE id IN (SELECT id FROM public.auto_campaign_input_data WHERE campaign_id = $1 AND status = 'chờ xử lý' ORDER BY id LIMIT $2)`,
  [model.id, randInt(1, 4)])
  if (chance(0.1)) {
    await q(`UPDATE public.auto_campaign_input_data SET status = 'đang chạy'
      WHERE id IN (SELECT id FROM public.auto_campaign_input_data WHERE campaign_id = $1 AND status = 'chờ xử lý' ORDER BY id LIMIT 1)`, [model.id])
  }
  const pending = Number((await q(`SELECT count(*) AS n FROM public.auto_campaign_input_data WHERE campaign_id = $1
    AND status IN ('chờ xử lý', 'đang chạy')`, [model.id])).rows[0].n)
  if (pending === 0 && STAFF[model.staff].active && chance(0.6)) {
    // Bộ chạy gọi hàm kết thúc ở cuối lượt đã chạy data.
    const result = (await q(`SELECT public.aka_agent_internal_finalize_data_group_campaign_v219($1, $2, $3, NULL) AS r`,
      [model.staff, model.org, model.id])).rows[0].r
    if (result.completed) stats.runnerCompletions += 1
  }
}

// Bộ chạy gửi hết data của một chiến dịch; có khi không gọi hàm kết thúc (app tắt / lượt lỗi) để job phần 2 phải hoàn thành.
async function drainAll() {
  const list = [...campaigns.values()].filter(m => !m.deleted)
  if (!list.length) return
  const model = pick(list)
  const status = (await q(`SELECT status FROM public.auto_campaigns WHERE id = $1`, [model.id])).rows[0].status
  if (status !== 'chờ xử lý') return
  await q(`UPDATE public.auto_campaign_input_data SET status = 'hoàn thành', date_action = private.sim_now()
    WHERE campaign_id = $1 AND status IN ('chờ xử lý', 'đang chạy')`, [model.id])
  stats.drains += 1
  if (STAFF[model.staff].active && chance(0.5)) {
    const result = (await q(`SELECT public.aka_agent_internal_finalize_data_group_campaign_v219($1, $2, $3, NULL) AS r`,
      [model.staff, model.org, model.id])).rows[0].r
    if (result.completed) stats.runnerCompletions += 1
  }
}

async function pauseResume() {
  const list = [...campaigns.values()].filter(m => !m.deleted)
  if (!list.length) return
  const model = pick(list)
  await q(`UPDATE public.auto_campaigns SET status = CASE WHEN status = 'tạm dừng' THEN 'chờ xử lý' ELSE 'tạm dừng' END
    WHERE id = $1 AND status IN ('chờ xử lý', 'tạm dừng')`, [model.id])
}

async function editSync() {
  const list = [...campaigns.values()].filter(m => !m.deleted && m.staff !== 11)
  if (!list.length) return
  const model = pick(list)
  const row = (await readState()).get(model.id)
  const checked = row.source_status !== 'stopped'
  const enabled = chance(0.7)
  const today = vnDate(simNow)
  const end = enabled ? addDays(today, randInt(0, 6)) : null
  // Như form Sửa: chỉ gọi khi khác trạng thái đã lưu.
  if (enabled === checked && (!enabled || end === row.sync_end_date)) return
  stats.editCalls += 1
  await setSync(model, enabled, end, false)
  await drainSnapshotCalls()
  const after = (await readState()).get(model.id)
  if (enabled) {
    model.mode = 'until'
    model.end = end
    if (after.sync_end_date !== end) violation(`sửa chiến dịch ${model.id}: ngày ${after.sync_end_date} thay vì ${end}`)
    if (!['active', 'baselining'].includes(after.source_status)) violation(`sửa chiến dịch ${model.id} tích lại mà nguồn ${after.source_status}`)
    if (!checked) {
      stats.reopens += 1
      if (row.status === 'hoàn thành' && after.status !== 'chờ xử lý') violation(`bật lại chiến dịch ${model.id} đã hoàn thành mà trạng thái ${after.status}`)
      await snapshotOwed(model.id, model.group, model.org === ASYNC_ORG ? await latestBaselineJob(model.sourceId) : null)
    }
  } else {
    if (after.source_status !== 'stopped' || after.stop_reason !== 'manual_stop') violation(`sửa chiến dịch ${model.id} bỏ tích mà nguồn ${after.source_status}/${after.stop_reason}`)
    model.mode = 'stopped'
    cancelOwed(model.id)
  }
}

async function oldAppReactivate() {
  const state = await readState()
  const list = [...campaigns.values()].filter(m => !m.deleted && m.staff !== 11 && state.get(m.id)?.source_status === 'stopped')
  if (!list.length) return
  const model = pick(list)
  const row = state.get(model.id)
  const today = vnDate(simNow)
  await q(`SELECT set_config('aka_agent.zalo_runtime_target', 'desktop', false)`)
  await q(`SELECT public.aka_agent_reactivate_campaign_data_group_source($1, $2, $3, $4)`, [model.staff, model.org, model.id, req('old')])
  await drainSnapshotCalls()
  stats.oldAppReactivates += 1
  const after = (await readState()).get(model.id)
  const expected = row.sync_once || (row.sync_end_date && row.sync_end_date < today) ? addDays(today, 30) : row.sync_end_date
  if (after.sync_end_date !== expected) violation(`app cũ bật lại ${model.id}: ngày ${after.sync_end_date} thay vì ${expected}`)
  if (after.sync_once) violation(`app cũ bật lại ${model.id}: sync_once vẫn bật`)
  model.mode = after.sync_end_date ? 'until' : 'legacy'
  model.end = after.sync_end_date
  await snapshotOwed(model.id, model.group, model.org === ASYNC_ORG ? await latestBaselineJob(model.sourceId) : null)
}

async function manualStop() {
  const state = await readState()
  const list = [...campaigns.values()].filter(m => !m.deleted && m.staff !== 11 && state.get(m.id)?.source_status === 'active')
  if (!list.length) return
  const model = pick(list)
  await q(`SELECT public.aka_agent_stop_campaign_data_group_source($1, $2, $3, $4, 'manual_stop')`, [model.staff, model.org, model.id, req('stop')])
  model.mode = 'stopped'
  cancelOwed(model.id)
  stats.manualStops += 1
}

async function deleteCampaign() {
  const list = [...campaigns.values()].filter(m => !m.deleted)
  if (list.length < 6) return
  const model = pick(list)
  await q(`UPDATE public.auto_campaigns SET is_delete = true WHERE id = $1`, [model.id])
  model.deleted = true
  cancelOwed(model.id)
  stats.deletes += 1
}

async function invalidCall() {
  const list = [...campaigns.values()].filter(m => m.staff !== 11)
  if (!list.length) return
  const model = pick(list)
  const today = vnDate(simNow)
  const before = (await q(`SELECT to_jsonb(s) - 'updated_at' AS j FROM public.auto_campaign_data_group_sources s WHERE id = $1`, [model.sourceId])).rows[0].j
  const cases = model.deleted
    ? [[true, addDays(today, 2), 'data_group_campaign_terminal']]
    : [[true, addDays(today, -1), 'data_group_sync_end_date_past'], [true, addDays(today, 366), 'data_group_sync_end_date_too_far'],
        [true, null, 'data_group_sync_end_date_required']]
  const [enabled, date, code] = pick(cases)
  stats.invalidCalls += 1
  try {
    await setSync(model, enabled, date, chance(0.5))
    violation(`gọi sai (${code}) cho chiến dịch ${model.id} mà không bị từ chối`)
  } catch (error) {
    if (!String(error.message).includes(code)) violation(`gọi sai cho chiến dịch ${model.id}: chờ ${code}, nhận ${error.message}`)
  }
  const after = (await q(`SELECT to_jsonb(s) - 'updated_at' AS j FROM public.auto_campaign_data_group_sources s WHERE id = $1`, [model.sourceId])).rows[0].j
  if (JSON.stringify(after) !== JSON.stringify(before)) violation(`gọi sai cho chiến dịch ${model.id} mà nguồn bị đổi`)
}

async function randomEvent(early) {
  const events = [
    [early ? 5 : (campaigns.size < 16 ? 2 : 0.4), createCampaign],
    [6, addMembers],
    [5, sendData],
    [2.5, drainAll],
    [1, pauseResume],
    [1.5, editSync],
    [0.7, oldAppReactivate],
    [0.5, manualStop],
    [0.25, deleteCampaign],
    [0.6, invalidCall]
  ]
  const total = events.reduce((sum, [w]) => sum + w, 0)
  let roll = rand() * total
  for (const [weight, fn] of events) {
    roll -= weight
    if (roll <= 0) { await fn(); return }
  }
}

// ---- Job + kiểm ------------------------------------------------------------------------------------------------------------
async function runJobAndCheck(nearMidnight) {
  // Thỉnh thoảng một kết nối khác đang giữ dòng chiến dịch (khách lưu / bộ chạy): job phải bỏ qua, lượt sau làm.
  let locked = null
  const list = [...campaigns.values()].filter(m => !m.deleted)
  if (list.length && chance(0.06)) {
    locked = pick(list).id
    await other.query('BEGIN')
    await other.query('SELECT 1 FROM public.auto_campaigns WHERE id = $1 FOR UPDATE', [locked])
  }
  const before = await readState()
  const logBefore = await logCounts()
  await q('CALL private.aka_agent_data_group_sync_end_run(200, 20000)')
  stats.jobRuns += 1
  if (locked !== null) await other.query('COMMIT')
  const after = await readState()
  const logAfter = await logCounts()
  const today = vnDate(simNow)

  for (const [id, row] of after) {
    const model = campaigns.get(id)
    if (!model) continue
    const prev = before.get(id)
    const pending = await groupPending(row.group_id)
    const stoppedByJob = prev.source_status === 'active' && row.source_status === 'stopped'
    if (stoppedByJob) {
      if (row.stop_reason === 'sync_ended') {
        if (!(prev.sync_end_date && prev.sync_end_date < today)) violation(`job dừng sớm chiến dịch ${id}: ngày ${prev.sync_end_date}, hôm nay ${today}`)
        if (pending) violation(`job dừng chiến dịch ${id} khi nhóm còn việc đẩy chạy nền`)
        stats.stopsSyncEnded += 1
        if (!model.deleted && STAFF[model.staff].active) model.jobStopsSyncEnded += 1
        const days = (Date.parse(`${today}T00:00:00+07:00`) - Date.parse(`${addDays(prev.sync_end_date, 1)}T00:00:00+07:00`)) / 86400_000
        stats.stopDelayMax = Math.max(stats.stopDelayMax, days)
      } else if (row.stop_reason === 'sync_once') {
        if (!prev.sync_once) violation(`job dừng "chỉ lấy lúc tạo" chiến dịch ${id} không có sync_once`)
        stats.stopsSyncOnce += 1
      } else {
        violation(`job dừng chiến dịch ${id} với lý do lạ ${row.stop_reason}`)
      }
    } else if (prev.source_status !== row.source_status) {
      violation(`job đổi nguồn chiến dịch ${id} ${prev.source_status} → ${row.source_status}`)
    }
    // Đúng hạn: hết ngày (hoặc chỉ lấy lúc tạo), nhóm hết việc chạy nền, không bị khoá → phải dừng ngay lượt này.
    const due = row.source_status === 'active' && (row.sync_once || (row.sync_end_date && row.sync_end_date < today))
    if (due && !pending && id !== locked) violation(`chiến dịch ${id} đã quá ngày đồng bộ ${row.sync_end_date} (hôm nay ${today}) mà job chưa dừng`)
    if (due && id === locked) stats.lockedSkips += 1
    if (due && pending && nearMidnight) stats.midnightLagJobs += 1
    // Hoàn thành chỉ khi nguồn đã dừng và hết data.
    if (row.status === 'hoàn thành' && !row.is_delete) {
      if (row.source_status !== 'stopped') violation(`chiến dịch ${id} hoàn thành khi nguồn còn ${row.source_status}`)
      if (row.pending_input > 0) violation(`chiến dịch ${id} hoàn thành khi còn ${row.pending_input} data`)
    }
    if (prev.status === 'tạm dừng' && row.status !== 'tạm dừng') violation(`job đổi chiến dịch tạm dừng ${id} sang ${row.status}`)
    if (prev.status !== 'hoàn thành' && row.status === 'hoàn thành') {
      model.jobCompletions += 1
      stats.jobCompletions += 1
    }
    // Không bỏ sót: nguồn đã dừng, hết data, còn "chờ xử lý", nhân viên còn hoạt động, không bị khoá → phải hoàn thành.
    if (!row.is_delete && row.status === 'chờ xử lý' && row.source_status === 'stopped' && row.pending_input === 0 &&
      STAFF[model.staff].active && id !== locked) {
      violation(`chiến dịch ${id} đã dừng nhận data, hết data mà job không hoàn thành`)
    }
    // Dòng lịch sử: mỗi lần job dừng vì hết ngày một dòng ⏹ đúng ngày; mỗi lần job hoàn thành một dòng ✅.
    const lb = logBefore.get(id) || { stop: 0, done: 0 }
    const la = logAfter.get(id) || { stop: 0, done: 0, lastStop: '' }
    if (stoppedByJob && row.stop_reason === 'sync_ended' && !model.deleted && STAFF[model.staff].active) {
      if (la.stop !== lb.stop + 1) violation(`chiến dịch ${id}: không có đúng một dòng ⏹ khi hết ngày đồng bộ`)
      else if (!la.lastStop.includes(`(hết ngày đồng bộ ${ddmmyyyy(prev.sync_end_date)})`)) violation(`chiến dịch ${id}: dòng ⏹ sai ngày: ${la.lastStop}`)
      else if (!la.lastStop.startsWith(`${vnClock(simNow)} ${ddmmyyyy(today)} - `)) violation(`chiến dịch ${id}: dòng ⏹ sai giờ: ${la.lastStop}`)
    } else if (la.stop !== lb.stop) {
      violation(`chiến dịch ${id}: có dòng ⏹ mà job không dừng vì hết ngày`)
    }
    const completedByJob = prev.status !== 'hoàn thành' && row.status === 'hoàn thành'
    if (completedByJob && la.done !== lb.done + 1) violation(`chiến dịch ${id}: job hoàn thành mà không có đúng một dòng ✅`)
    if (!completedByJob && la.done !== lb.done) violation(`chiến dịch ${id}: có dòng ✅ mà job không hoàn thành`)
  }
}

async function logCounts() {
  const rows = (await q(`SELECT campaign_id,
      count(*) FILTER (WHERE log LIKE '%⏹ Đã dừng nhận data mới từ Nhóm data%')::int AS stop,
      count(*) FILTER (WHERE log LIKE '%✅ Hoàn thành chiến dịch%')::int AS done,
      (array_agg(log ORDER BY id DESC) FILTER (WHERE log LIKE '%⏹%'))[1] AS last_stop
    FROM public.auto_campaign_logs GROUP BY campaign_id`)).rows
  return new Map(rows.map(r => [Number(r.campaign_id), { stop: r.stop, done: r.done, lastStop: r.last_stop || '' }]))
}

async function checkOwed() {
  for (let i = owed.length - 1; i >= 0; i -= 1) {
    const entry = owed[i]
    if (entry.jobId !== null) {
      const job = (await q(`SELECT status FROM private.auto_data_group_route_jobs WHERE id = $1`, [entry.jobId])).rows[0]
      if (!job || job.status !== 'completed') continue
    }
    const model = campaigns.get(entry.campaign)
    if (!model.deleted && !(await campaignHas(entry.campaign, entry.member))) {
      violation(`người ${entry.member} thêm vào nhóm khi chiến dịch ${entry.campaign} còn nhận data mà không vào chiến dịch`)
    }
    stats.owedChecked += 1
    owed.splice(i, 1)
  }
}

function buildTimeline(startMs) {
  const times = []
  for (let day = 0; day < DAYS; day += 1) {
    const dayStart = Date.parse(`${addDays(vnDate(startMs), day)}T00:00:00+07:00`)
    const marks = [5 * 60_000, 30_000, 0].map(off => dayStart + off) // 00:05, 00:00:30, 00:00:00
    marks.push(dayStart - 30_000) // 23:59:30 hôm trước
    const count = randInt(18, 32)
    for (let i = 0; i < count; i += 1) times.push(dayStart + randInt(7 * 60, 23 * 60 + 50) * 60_000 + randInt(0, 59) * 1000)
    if (day > 0) times.push(...marks)
  }
  return [...new Set(times)].sort((a, b) => a - b)
}

async function main() {
  const cluster = startCluster({ port: PORT, label: `aka-v723-sim-${SEED}-`, timeoutMs: 1_800_000 })
  db = await cluster.connect()
  other = await cluster.connect()
  const started = Date.now()
  try {
    await setup()
    const startMs = Date.parse(`2027-0${randInt(1, 9)}-1${randInt(0, 8)}T07:30:00+07:00`)
    const timeline = buildTimeline(startMs)
    for (const [index, ms] of timeline.entries()) {
      stats.steps += 1
      await setClock(ms)
      const clock = vnClock(ms)
      const nearMidnight = clock >= '23:59:00' || clock <= '00:06:00'
      const events = randInt(1, 3)
      for (let i = 0; i < events; i += 1) await randomEvent(index < 25)
      await drainSnapshotCalls()
      await workerStep(nearMidnight ? 0.3 : 0.7)
      await runJobAndCheck(nearMidnight)
      await checkOwed()
      if (violations.length > 20) break
    }
    // Cuối: worker chạy hết việc, job chạy thêm hai lượt sang ngày kế, mọi người còn nợ phải đã vào.
    await setClock(simNow + 86400_000)
    await workerStep(1)
    await runJobAndCheck(false)
    await runJobAndCheck(false)
    await checkOwed()
    if (owed.length) violation(`còn ${owed.length} người chưa kiểm được (việc chạy nền chưa xong)`)
  } finally {
    await db.end().catch(() => {})
    await other.end().catch(() => {})
    cluster.stop?.()
  }
  const summary = { seed: SEED, days: DAYS, seconds: Math.round((Date.now() - started) / 1000), ...stats, campaigns: campaigns.size, violations: violations.length }
  console.log(JSON.stringify(summary))
  for (const line of violations.slice(0, 20)) console.log(`VI PHẠM ${line}`)
  process.exit(violations.length ? 1 : 0)
}

main().catch(error => {
  console.error(error)
  process.exit(1)
})
