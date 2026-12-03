#!/usr/bin/env node
// Kiểm V713 (scripts/build-v713-sql.cjs): trigger aka_agent_enqueue_campaign_detail_automations không ghi lại dòng danh mục trạng thái
// (auto_campaign_action_detail_statuses) khi dòng đó đã đúng.
// Dựng trên PostgreSQL 17 cục bộ, DB ICU en-US như production: 14 bảng theo ảnh chụp production 03/12/2026 (cột, ràng buộc, chỉ mục),
// dữ liệu danh mục thật (212 dòng danh mục, trạng thái, loại chiến dịch, thao tác, kiểu dữ liệu), thân hàm production nguyên văn,
// trigger như production. Phần kiểm:
//  M. Migration + bản gỡ: thân hàm dựng lại trùng từng ký tự production; md5 trước / sau; chủ, quyền, cấu hình, trigger giữ nguyên;
//     chạy lại bị chặn (md5, sổ migration); quyền hay trigger bị đổi thì dừng; gỡ rồi apply lại được.
//  S. Cũ / mới cho cùng kết quả: hai DB giống hệt (một thân cũ, một thân V713) chạy cùng 31 bước ghi kết quả (trạng thái đã có, mới,
//     khác hoa thường, dòng đang tắt / thiếu status_id / đã xoá mềm, trạng thái không hợp lệ, cập nhật, email / SMS trạng thái phụ,
//     xếp hàng Tự động hoá lỗi rồi đối soát lại, ...). Sau MỖI bước so danh mục (trừ id, created_at, updated_at), việc Tự động hoá,
//     lỗi xếp hàng, cảnh báo; đếm số dòng danh mục bị ghi ở mỗi bên.
//  R. Phát lại 82 tổ hợp (loại chiến dịch, thao tác, trạng thái, status_id, trạng thái phụ) thật 03/12, 3 lượt: danh mục cuối giống hệt;
//     bản mới không ghi dòng nào và không tiêu số thứ tự id; bản cũ ghi lại mọi dòng mỗi lượt.
//  C. Hai giao dịch cùng lúc: bản cũ chờ khoá tới quá giờ (statement_timeout như Desktop), bản mới không chờ; trạng thái xuất hiện
//     lần đầu ở hai giao dịch cùng lúc vẫn chờ nhau như cũ.
//  L. Tải: 8 luồng ghi cùng trạng thái, mỗi giao dịch giữ 20 ms: bản cũ xếp hàng nối đuôi, bản mới chạy song song.
// Chạy: CHAT_REPO=<akaAgentChatApi> LC_ALL=C node scripts/detail-status-catalog-v713-smoke.cjs
'use strict'
const fs = require('node:fs')
const path = require('node:path')
const assert = require('node:assert/strict')
const { requireFrom, startCluster, ident } = require('./fixtures/campaign-outcome-engine/pg-fixture.cjs')
const { Client } = requireFrom('pg')
const V713 = require('./build-v713-sql.cjs')

const ROOT = path.resolve(__dirname, '..')
const DIR = path.join(__dirname, 'fixtures/detail-status-catalog-v713')
const SCHEMA = JSON.parse(fs.readFileSync(path.join(DIR, 'schema-live-20261203.json'), 'utf8'))
const COMBOS = JSON.parse(fs.readFileSync(path.join(DIR, 'combos-live-20261203.json'), 'utf8')).combos
const PORT = Number(process.env.V713_PORT || 55713)
const CATALOG = 'public.auto_campaign_action_detail_statuses'
// pg_get_triggerdef production 03/12/2026.
const TRIGGER_SQL = `CREATE TRIGGER trg_aka_agent_enqueue_campaign_detail_automations AFTER INSERT OR UPDATE OF status, action_code, is_delete, sub_status_id
  ON public.auto_campaign_details FOR EACH ROW EXECUTE FUNCTION aka_agent_enqueue_campaign_detail_automations()`

let passed = 0
let failed = 0
async function check(name, fn) {
  try {
    await fn()
    passed++
    console.log(`PASS ${name}`)
  } catch (error) {
    failed++
    console.log(`FAIL ${name}\n  ${String((error && error.stack) || error).split('\n').slice(0, 8).join('\n  ')}`)
  }
}

const cluster = startCluster({ port: PORT, label: 'aka-v713-', timeoutMs: 600000 })
const clients = []
async function open(database) {
  const client = new Client({ host: cluster.temp, port: PORT, user: 'postgres', database })
  client.on('error', () => { /* phiên bị cắt khi dừng cụm */ })
  await client.connect()
  client.notices = []
  client.on('notice', notice => { if (notice.severity === 'WARNING') client.notices.push(notice.message) })
  clients.push(client)
  return client
}
async function close(client) {
  const index = clients.indexOf(client)
  if (index >= 0) clients.splice(index, 1)
  await client.end()
}

let locale = 'ICU en-US (như production)'
async function createDatabase(admin, name) {
  try {
    await admin.query(`CREATE DATABASE ${name} TEMPLATE template0 ENCODING 'UTF8' LOCALE_PROVIDER icu ICU_LOCALE 'en-US' LOCALE 'C'`)
  } catch (error) {
    locale = `C (ICU không dùng được: ${error.message})`
    await admin.query(`CREATE DATABASE ${name} TEMPLATE template0 ENCODING 'UTF8'`)
  }
}

const skippedObjects = new Set()
async function buildDatabase(admin, name) {
  await createDatabase(admin, name)
  const db = await open(name)
  const own = new Set(SCHEMA.tables.map(t => t.table))
  await db.query(`CREATE SCHEMA supabase_migrations;
    CREATE TABLE supabase_migrations.schema_migrations (version text PRIMARY KEY, name text, statements text[])`)
  const sequences = new Set()
  for (const t of SCHEMA.tables) {
    for (const c of t.columns) {
      const match = /nextval\('([^']+)'::regclass\)/.exec(c.default || '')
      if (match) sequences.add(match[1])
    }
  }
  for (const s of sequences) await db.query(`CREATE SEQUENCE ${s}`)
  for (const t of SCHEMA.tables) {
    const defs = t.columns.map(c => `${ident(c.name)} ${c.type}` +
      (c.generated === 's' ? ` GENERATED ALWAYS AS (${c.default}) STORED`
        : c.identity === 'a' ? ' GENERATED ALWAYS AS IDENTITY'
          : c.identity === 'd' ? ' GENERATED BY DEFAULT AS IDENTITY' : '') +
      (c.not_null && !c.identity && c.generated !== 's' ? ' NOT NULL' : ''))
    await db.query(`CREATE TABLE public.${ident(t.table)} (${defs.join(', ')})`)
    for (const c of t.columns.filter(x => x.default && !x.identity && x.generated !== 's')) {
      try {
        await db.query(`ALTER TABLE public.${ident(t.table)} ALTER COLUMN ${ident(c.name)} SET DEFAULT ${c.default}`)
      } catch (error) {
        skippedObjects.add(`default ${t.table}.${c.name}: ${error.message}`)
      }
    }
  }
  const load = (table, rows) => db.query(
    `INSERT INTO public.${ident(table)} SELECT * FROM jsonb_populate_recordset(NULL::public.${ident(table)}, $1::jsonb)`,
    [JSON.stringify(rows)])
  for (const a of SCHEMA.campaign_actions) {
    await db.query('INSERT INTO public.auto_campaign_actions (id, name, flatform_type) VALUES ($1, $1, $2)', [a.id, a.flatform_type])
  }
  for (const a of SCHEMA.account_actions) await db.query('INSERT INTO public.auto_account_actions (code, name) VALUES ($1, $1)', [a.code])
  await load('auto_status', SCHEMA.status_rows)
  await load('auto_automation_data_types', SCHEMA.data_types)
  await load('auto_automation_actions', SCHEMA.automation_actions)
  await load('auto_campaign_action_data_types', SCHEMA.action_data_types)
  await load('auto_campaign_action_detail_statuses', SCHEMA.catalog_rows)
  await db.query(`SELECT setval(pg_get_serial_sequence('${CATALOG}', 'id'), (SELECT max(id) FROM ${CATALOG}))`)
  for (const kind of ['p', 'u', 'c', 'f']) {
    for (const t of SCHEMA.tables) {
      for (const c of (t.constraints || []).filter(x => x.type === kind)) {
        if (kind === 'f' && !own.has(String(c.ref).replace(/^public\./, ''))) continue
        try {
          await db.query(`ALTER TABLE public.${ident(t.table)} ADD CONSTRAINT ${ident(c.name)} ${c.def}`)
        } catch (error) {
          skippedObjects.add(`constraint ${t.table}.${c.name}: ${error.message}`)
        }
      }
    }
  }
  for (const t of SCHEMA.tables) {
    for (const def of t.indexes || []) {
      try {
        await db.query(def)
      } catch (error) {
        skippedObjects.add(`index ${def.slice(0, 100)}: ${error.message}`)
      }
    }
  }
  await db.query(V713.OLD)
  await db.query(`REVOKE ALL ON FUNCTION ${V713.SIG} FROM PUBLIC; GRANT EXECUTE ON FUNCTION ${V713.SIG} TO service_role`)
  await db.query(TRIGGER_SQL)
  // Ràng buộc mà phép so phụ thuộc vào phải có thật.
  const critical = await db.query(`SELECT
      (SELECT count(*) FROM pg_indexes WHERE indexname IN ('uq_campaign_action_detail_status_identity', 'uq_auto_automation_trigger_status'))::int AS indexes,
      (SELECT count(*) FROM pg_constraint WHERE conname IN (
        'auto_campaign_action_detail_statuses_pkey', 'auto_campaign_action_detail_statuses_value_check',
        'auto_campaign_action_detail_statuses_action_code_fkey', 'auto_campaign_action_detail_statuses_campaign_action_id_fkey',
        'auto_campaign_action_detail_statuses_status_id_fkey', 'auto_automation_detail_unique_source',
        'auto_automation_enqueue_failures_source_unique', 'auto_campaign_details_action_code_fkey',
        'auto_campaign_details_input_data_id_fkey', 'auto_campaign_details_campaign_id_fkey'))::int AS constraints`)
  assert.deepEqual(critical.rows[0], { indexes: 2, constraints: 10 }, `${name}: thiếu chỉ mục / ràng buộc mà bài kiểm dựa vào`)
  return db
}

async function functionState(db) {
  const r = await db.query(`SELECT md5(pg_get_functiondef(p.oid)) AS md5, pg_get_functiondef(p.oid) AS def, pg_get_userbyid(p.proowner) AS owner,
      p.prosecdef AS secdef, p.provolatile AS volatility, p.proconfig AS config, p.proacl::text AS acl,
      (SELECT count(*)::int FROM pg_trigger t WHERE t.tgrelid = 'public.auto_campaign_details'::regclass
        AND t.tgname = 'trg_aka_agent_enqueue_campaign_detail_automations' AND t.tgfoid = p.oid AND t.tgenabled = 'O') AS triggers
    FROM pg_proc p WHERE p.oid = to_regprocedure($1)`, [V713.SIG])
  return r.rows[0]
}
function assertMeta(state) {
  assert.equal(state.owner, V713.META.owner)
  assert.equal(state.secdef, V713.META.secdef)
  assert.equal(state.volatility, V713.META.volatility)
  assert.deepEqual(state.config, [V713.META.config])
  assert.equal(state.acl, V713.META.acl)
  assert.equal(state.triggers, 1)
}
async function expectRefused(db, sql, pattern) {
  let error = null
  try { await db.query(sql) } catch (e) { error = e }
  await db.query('ROLLBACK')
  db.notices.length = 0
  assert.ok(error, 'câu lệnh phải bị từ chối')
  assert.match(error.message, pattern)
}

const insertDetail = (db, d) => db.query(
  `INSERT INTO public.auto_campaign_details (campaign_id, input_data_id, account_id, action_name, action_code, status, status_id, sub_status_id,
     is_delete, auto_automation_detail_id)
   VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) RETURNING id::int`,
  [d.campaign, d.input === undefined ? null : d.input, d.account ?? 11, d.code ?? 'không thao tác', d.code ?? null, d.status,
    d.statusId ?? null, d.subStatusId ?? null, d.isDelete ?? false, d.parent ?? null]).then(r => r.rows[0].id)

// Phiên bản từng dòng danh mục (xmin): dòng bị ghi lại thì đổi xmin, kể cả khi chỉ đổi updated_at.
async function catalogVersions(db) {
  const r = await db.query(`SELECT id::text AS id, xmin::text AS xmin FROM ${CATALOG}`)
  return new Map(r.rows.map(row => [row.id, row.xmin]))
}
const changedRows = (before, after) => [...after].filter(([id, xmin]) => before.get(id) !== xmin).length
async function catalogSequence(db) {
  const r = await db.query('SELECT last_value::bigint AS v FROM public.auto_campaign_action_detail_statuses_id_seq')
  return Number(r.rows[0].v)
}

// Ảnh chụp để so hai DB: bỏ id (bản cũ tiêu số thứ tự id ở mỗi lần INSERT … ON CONFLICT nên id dòng mới khác nhau),
// created_at / updated_at; giờ của việc Tự động hoá so theo khoảng cách tới created_at (= giờ sự kiện).
async function snapshot(db) {
  const r = await db.query(`SELECT
    (SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x.campaign_action_id, coalesce(x.action_code, ''), lower(x.status_value), x.is_delete, x.label, x.status_id), '[]')
       FROM (SELECT campaign_action_id, action_code, status_id, status_value, label, is_active, is_delete, sort_order FROM ${CATALOG}) x) AS catalog,
    (SELECT coalesce(jsonb_agg(x.v ORDER BY x.automation_id, x.source_campaign_detail_id), '[]') FROM (
       SELECT d.automation_id, d.source_campaign_detail_id,
         (to_jsonb(d) - ARRAY['id', 'created_at', 'updated_at', 'scheduled_at', 'next_attempt_at', 'processed_at', 'parent_automation_detail_id', 'source_input_snapshot'])
         || jsonb_build_object(
              'source_input_snapshot', d.source_input_snapshot - 'created_at',
              'has_parent', d.parent_automation_detail_id IS NOT NULL,
              'sched', CASE WHEN d.config_snapshot->>'schedule_mode' = 'fixed_at' THEN d.scheduled_at::text ELSE (d.scheduled_at - d.created_at)::text END,
              'next_at', CASE WHEN d.config_snapshot->>'schedule_mode' = 'fixed_at' THEN d.next_attempt_at::text ELSE (d.next_attempt_at - d.created_at)::text END,
              'processed', (d.processed_at - d.created_at)::text) AS v
       FROM public.auto_automation_detail d) x) AS automation,
    (SELECT coalesce(jsonb_agg(x.v ORDER BY x.source_campaign_detail_id), '[]') FROM (
       SELECT f.source_campaign_detail_id,
         (to_jsonb(f) - ARRAY['id', 'event_at', 'next_attempt_at', 'resolved_at', 'created_at', 'updated_at']) || jsonb_build_object('resolved', f.resolved_at IS NOT NULL) AS v
       FROM public.auto_automation_enqueue_failures f) x) AS failures`)
  return r.rows[0]
}

// ---------- Kịch bản S ----------
const NEW_STATUS = 'Trạng thái mới thử V713'
const NEW_STATUS_LOWER = 'trạng thái mới thử v713'
async function setupScenario(db) {
  const campaign = async (name, action, account, isDelete = false) => (await db.query(
    `INSERT INTO public.auto_campaigns (name, action_id, account_id, staff_id, organization_id, is_delete, schedule)
     VALUES ($1, $2, $3, 1, 1, $4, '2026-12-01T01:00:00Z') RETURNING id::int`, [name, action, account, isDelete])).rows[0].id
  const input = async (campaignId, values) => (await db.query(
    'INSERT INTO public.auto_campaign_input_data (campaign_id, name, phone, email, uid) VALUES ($1, $2, $3, $4, $5) RETURNING id::int',
    [campaignId, 'Khách thử', values.phone ?? null, values.email ?? null, values.uid ?? null])).rows[0].id
  const automation = async (name, source, target, dataType, schedule = {}) => (await db.query(
    `INSERT INTO public.auto_automation (name, source_campaign_id, target_campaign_id, data_type_code, staff_id, organization_id, automation_action_id,
       schedule_mode, delay_days, delay_hours, delay_value, delay_unit, fixed_at, is_active, activated_at, is_delete)
     VALUES ($1, $2, $3, $4, 1, 1, 'campaign_detail_route', $5, $6, $7, $8, $9, $10, true, '2026-01-01T00:00:00Z', false) RETURNING id::int`,
    [name, source, target, dataType, schedule.mode ?? 'immediate', schedule.days ?? 0, schedule.hours ?? 0, schedule.value ?? null,
      schedule.unit ?? null, schedule.fixedAt ?? null])).rows[0].id
  const triggerStatus = (automationId, mappingId, value, actionCode = null, subStatusIds = null) => db.query(
    `INSERT INTO public.auto_automation_trigger_statuses (automation_id, status_mapping_id, status_value, action_code, sub_status_ids)
     VALUES ($1, $2, $3, $4, $5)`, [automationId, mappingId, value, actionCode, subStatusIds])
  const ids = {}
  ids.phoneSrc = await campaign('Nguồn nhắn theo SĐT', 'zalo_message_phone', 11)
  ids.phoneTgt = await campaign('Đích nhắn theo SĐT', 'zalo_message_phone', 12)
  ids.emailSrc = await campaign('Nguồn email', 'email_send', 21)
  ids.emailTgt = await campaign('Đích email', 'email_send', 22)
  ids.smsSrc = await campaign('Nguồn SMS', 'sms_send', 31)
  ids.smsTgt = await campaign('Đích SMS', 'sms_send', 32)
  ids.deleted = await campaign('Chiến dịch đã xoá', 'zalo_message_phone', 13, true)
  ids.fb = await campaign('Đăng nhóm', 'facebook_group_post', 41)
  ids.iPhone = await input(ids.phoneSrc, { phone: '0900000001' })
  ids.iPhoneBlank = await input(ids.phoneSrc, { phone: '   ' })
  ids.iEmail = await input(ids.emailSrc, { email: 'khach@example.com' })
  ids.iSms = await input(ids.smsSrc, { phone: '0900000002' })
  ids.iDeleted = await input(ids.deleted, { phone: '0900000003' })
  ids.iFb = await input(ids.fb, { uid: '100000000000001' })
  ids.a1 = await automation('Chuyển khách thành công', ids.phoneSrc, ids.phoneTgt, 'phone')
  await triggerStatus(ids.a1, 1002, 'thành công')
  await triggerStatus(ids.a1, 1003, 'thất bại', 'zalo_message_stranger')
  ids.a2 = await automation('Trạng thái mới, chờ 2 giờ', ids.phoneSrc, ids.phoneTgt, 'phone', { mode: 'after_delay', hours: 2, value: 2, unit: 'hour' })
  await triggerStatus(ids.a2, 1002, NEW_STATUS_LOWER)
  ids.a3 = await automation('Email đã xem', ids.emailSrc, ids.emailTgt, 'email')
  await triggerStatus(ids.a3, 79, 'đã xem')
  await triggerStatus(ids.a3, 113569, 'thành công', null, [34])
  ids.a4 = await automation('SMS đã nhận, giờ cố định đã qua', ids.smsSrc, ids.smsTgt, 'phone', { mode: 'fixed_at', fixedAt: '2026-01-02T00:00:00Z' })
  await triggerStatus(ids.a4, 82, 'đã nhận')
  ids.a5 = await automation('force_error', ids.phoneSrc, ids.phoneTgt, 'phone')
  await triggerStatus(ids.a5, 15273431, 'lỗi', 'zalo_message_stranger')
  // Ép lỗi khi xếp việc Tự động hoá để đi qua nhánh EXCEPTION ngoài cùng (ghi auto_automation_enqueue_failures).
  await db.query(`CREATE FUNCTION public.v713_force_error() RETURNS trigger LANGUAGE plpgsql AS $f$
    BEGIN
      IF EXISTS (SELECT 1 FROM public.auto_automation a WHERE a.id = NEW.automation_id AND a.name = 'force_error') THEN
        RAISE EXCEPTION 'v713: lỗi ép khi xếp việc Tự động hoá';
      END IF;
      RETURN NEW;
    END $f$;
    CREATE TRIGGER v713_force_error BEFORE INSERT ON public.auto_automation_detail FOR EACH ROW EXECUTE FUNCTION public.v713_force_error()`)
  return ids
}
async function reconcile(db, detailId) {
  await db.query('BEGIN')
  try {
    await db.query(`SELECT set_config('aka_agent.automation_reconcile', 'on', true), set_config('aka_agent.automation_event_at', '2026-06-01T00:00:00Z', true)`)
    await db.query('UPDATE public.auto_campaign_details SET status = status WHERE id = $1', [detailId])
    await db.query('COMMIT')
  } catch (error) {
    await db.query('ROLLBACK')
    throw error
  }
}
const phone = (ids, code, status, statusId, extra = {}) => ({ campaign: ids.phoneSrc, input: ids.iPhone, code, status, statusId, ...extra })
// expect: steady = bản cũ ghi lại đúng 1 dòng, bản mới không ghi; write = hai bên ghi như nhau; none = không bên nào ghi.
const STEPS = [
  { name: 'S01 Tìm SĐT thành công, dòng danh mục đã đúng', expect: 'steady',
    run: async (db, ids, st) => { st.d01 = await insertDetail(db, phone(ids, 'zalo_find_phone_user', 'thành công', 20)) } },
  { name: 'S02 lặp lại S01', expect: 'steady', run: (db, ids) => insertDetail(db, phone(ids, 'zalo_find_phone_user', 'thành công', 20)) },
  { name: 'S03 nhắn người lạ thất bại', expect: 'steady',
    run: async (db, ids, st) => { st.d03 = await insertDetail(db, phone(ids, 'zalo_message_stranger', 'thất bại', 21)) } },
  { name: 'S04 trạng thái chưa có trong danh mục', expect: 'write', run: (db, ids) => insertDetail(db, phone(ids, 'zalo_message_stranger', NEW_STATUS)) },
  { name: 'S05 lặp lại trạng thái mới (dòng không có status_id, không tra được status_id)', expect: 'steady',
    run: (db, ids) => insertDetail(db, phone(ids, 'zalo_message_stranger', NEW_STATUS)) },
  { name: 'S06 cùng trạng thái, khác chữ hoa / thường thì đổi nhãn', expect: 'write',
    run: (db, ids) => insertDetail(db, phone(ids, 'zalo_message_stranger', NEW_STATUS_LOWER)) },
  { name: 'S07 lặp lại S06', expect: 'steady', run: (db, ids) => insertDetail(db, phone(ids, 'zalo_message_stranger', NEW_STATUS_LOWER)) },
  { name: 'S08 dòng danh mục đang tắt thì bật lại', expect: 'write',
    setup: db => db.query(`UPDATE ${CATALOG} SET is_active = false WHERE id = 1006`),
    run: (db, ids) => insertDetail(db, phone(ids, 'zalo_message_stranger', 'thành công', 20)) },
  { name: 'S09 dòng danh mục thiếu status_id, kết quả có status_id thì điền', expect: 'write',
    setup: db => db.query(`UPDATE ${CATALOG} SET status_id = NULL WHERE id = 62165`),
    run: (db, ids) => insertDetail(db, phone(ids, 'zalo_change_alias', 'thành công', 20)) },
  { name: 'S10 dòng danh mục thiếu status_id, tra theo tên trạng thái thì điền', expect: 'write',
    setup: db => db.query(`UPDATE ${CATALOG} SET status_id = NULL WHERE id = 1007`),
    run: (db, ids) => insertDetail(db, phone(ids, 'zalo_find_phone_user', 'không tồn tại')) },
  { name: 'S11 dòng danh mục đã xoá mềm thì tạo dòng mới', expect: 'write',
    setup: db => db.query(`UPDATE ${CATALOG} SET is_delete = true WHERE id = 1003`),
    run: (db, ids) => insertDetail(db, phone(ids, 'zalo_message_stranger', 'thất bại', 21)) },
  { name: 'S12 kết quả không có mã thao tác', expect: 'steady', run: (db, ids) => insertDetail(db, phone(ids, null, 'thành công', 20)) },
  { name: 'S13 lặp lại S12', expect: 'steady', run: (db, ids) => insertDetail(db, phone(ids, null, 'thành công', 20)) },
  { name: 'S14 trạng thái rỗng (danh mục từ chối, chỉ cảnh báo)', expect: 'none', warn: /status catalog update ignored/,
    run: (db, ids) => insertDetail(db, phone(ids, 'zalo_message_stranger', '')) },
  { name: 'S15 trạng thái chỉ có dấu cách', expect: 'none', warn: /status catalog update ignored/,
    run: (db, ids) => insertDetail(db, phone(ids, 'zalo_message_stranger', '   ')) },
  { name: 'S16 trạng thái dài 250 ký tự', expect: 'none', warn: /status catalog update ignored/,
    run: (db, ids) => insertDetail(db, phone(ids, 'zalo_message_stranger', 'x'.repeat(250))) },
  { name: 'S17 dòng kết quả đã xoá', expect: 'none',
    run: (db, ids) => insertDetail(db, phone(ids, 'zalo_find_phone_user', 'thành công', 20, { isDelete: true })) },
  { name: 'S18 dòng kết quả không gắn data', expect: 'none',
    run: (db, ids) => insertDetail(db, phone(ids, 'zalo_find_phone_user', 'thành công', 20, { input: null })) },
  { name: 'S19 chiến dịch đã xoá', expect: 'none',
    run: (db, ids) => insertDetail(db, { campaign: ids.deleted, input: ids.iDeleted, account: 13, code: 'zalo_find_phone_user', status: 'thành công', statusId: 20 }) },
  { name: 'S20 cập nhật đúng trạng thái cũ', expect: 'none',
    run: (db, ids, st) => db.query('UPDATE public.auto_campaign_details SET status = status WHERE id = $1', [st.d01]) },
  { name: 'S21 cập nhật sang thất bại', expect: 'steady',
    run: (db, ids, st) => db.query(`UPDATE public.auto_campaign_details SET status = 'thất bại', status_id = 21 WHERE id = $1`, [st.d01]) },
  { name: 'S22 cập nhật trạng thái phụ', expect: 'steady',
    run: (db, ids, st) => db.query('UPDATE public.auto_campaign_details SET sub_status_id = 34 WHERE id = $1', [st.d03]) },
  { name: 'S23 email đã xem (trạng thái phụ, Tự động hoá theo "đã xem")', expect: 'steady',
    run: async (db, ids, st) => {
      st.dEmail = await insertDetail(db, { campaign: ids.emailSrc, input: ids.iEmail, account: 21, code: 'email_send', status: 'thành công', statusId: 20, subStatusId: 34 })
    } },
  { name: 'S24 email đã click', expect: 'steady',
    run: (db, ids, st) => db.query('UPDATE public.auto_campaign_details SET sub_status_id = 23 WHERE id = $1', [st.dEmail]) },
  { name: 'S25 SMS đã nhận, quy tắc giờ cố định đã qua', expect: 'steady',
    run: (db, ids) => insertDetail(db, { campaign: ids.smsSrc, input: ids.iSms, account: 31, code: 'sms_send', status: 'đã gửi', statusId: 26, subStatusId: 32 }) },
  { name: 'S26 xếp việc Tự động hoá lỗi (danh mục cũng huỷ theo)', expect: 'none', warn: /enqueue deferred/,
    run: async (db, ids, st) => { st.dError = await insertDetail(db, phone(ids, 'zalo_message_stranger', 'lỗi', 22)) } },
  { name: 'S27 đối soát lại khi vẫn lỗi', expect: 'none', warn: /enqueue deferred/, run: (db, ids, st) => reconcile(db, st.dError) },
  { name: 'S28 đối soát lại sau khi hết lỗi', expect: 'steady',
    setup: db => db.query('DROP TRIGGER v713_force_error ON public.auto_automation_detail'), run: (db, ids, st) => reconcile(db, st.dError) },
  { name: 'S29 kết quả sinh từ việc Tự động hoá trước đó', expect: 'steady',
    run: async (db, ids, st) => {
      const parent = (await db.query('SELECT id FROM public.auto_automation_detail WHERE automation_id = $1 AND source_campaign_detail_id = $2', [ids.a1, st.d01])).rows[0].id
      await insertDetail(db, phone(ids, 'zalo_find_phone_user', 'thành công', 20, { parent }))
    } },
  { name: 'S30 data trống thì việc Tự động hoá bỏ qua', expect: 'steady',
    run: (db, ids) => insertDetail(db, phone(ids, 'zalo_find_phone_user', 'thành công', 20, { input: ids.iPhoneBlank })) },
  { name: 'S31 Facebook đăng nhóm', expect: 'steady',
    run: (db, ids) => insertDetail(db, { campaign: ids.fb, input: ids.iFb, account: 41, code: 'fb_post_group', status: 'thành công', statusId: 20 }) },
  { name: 'S32 trạng thái đã có ở thao tác khác của cùng loại chiến dịch thì vẫn tạo dòng riêng', expect: 'write',
    run: (db, ids) => insertDetail(db, phone(ids, 'zalo_tag_contact', 'đã là bạn bè', 30)) },
  { name: 'S33 trạng thái đã có ở loại chiến dịch khác (cùng thao tác) thì vẫn tạo dòng riêng', expect: 'write',
    run: (db, ids) => insertDetail(db, { campaign: ids.fb, input: ids.iFb, account: 41, code: 'fb_comment', status: 'không tồn tại', statusId: 36 }) },
  { name: 'S34 nhãn của dòng khác trùng trạng thái mới thì vẫn tạo dòng riêng', expect: 'write',
    setup: db => db.query(`UPDATE ${CATALOG} SET label = 'Nhãn sửa tay V713' WHERE id = 293532`),
    run: (db, ids) => insertDetail(db, phone(ids, 'zalo_tag_contact', 'Nhãn sửa tay V713')) }
]

// Kiểm chính bài kiểm: V713_MUTANT=<cột> bỏ điều kiện về cột đó khỏi khối kiểm của bản mới (áp thẳng thân hàm thay cho migration).
// Bỏ điều kiện nào cũng phải làm hỏng ít nhất một bước S / R; cột: campaign_action_id, action_code, status_value, is_delete,
// is_active, label, status_id.
const MUTANT = process.env.V713_MUTANT || ''
function mutantBody(column) {
  const start = V713.NEW.indexOf('    IF NOT EXISTS (\n')
  const end = V713.NEW.indexOf('    ) THEN\n', start)
  assert.ok(start > 0 && end > start, 'không thấy khối kiểm trong thân mới')
  const lines = V713.NEW.slice(start, end).split('\n')
  const index = lines.findIndex(line => /^\s+(WHERE|AND) /.test(line) && line.includes(`status_mapping.${column}`))
  assert.ok(index > 0, `không thấy điều kiện về ${column}`)
  const [removed] = lines.splice(index, 1)
  if (removed.trim().startsWith('WHERE ')) lines[index] = lines[index].replace(/^(\s+)AND /, '$1WHERE ')
  return V713.NEW.slice(0, start) + lines.join('\n') + V713.NEW.slice(end)
}
async function installNew(db) {
  await db.query(MUTANT ? mutantBody(MUTANT) : V713.migration)
  if (!MUTANT) assert.equal((await functionState(db)).md5, V713.NEW_MD5)
}

// ---------- Phát lại R ----------
async function replay(db) {
  const campaigns = new Map()
  for (const action of [...new Set(COMBOS.map(c => c.campaign_action_id))].sort()) {
    const id = (await db.query(
      `INSERT INTO public.auto_campaigns (name, action_id, account_id, staff_id, organization_id, schedule)
       VALUES ($1, $1, 99, 1, 1, '2026-12-01T01:00:00Z') RETURNING id::int`, [action])).rows[0].id
    const input = (await db.query(
      `INSERT INTO public.auto_campaign_input_data (campaign_id, name, phone, email, uid)
       VALUES ($1, 'Khách', '0900000009', 'k@example.com', '100000000000009') RETURNING id::int`, [id])).rows[0].id
    campaigns.set(action, { id, input })
  }
  const passes = []
  for (let pass = 1; pass <= 3; pass++) {
    const before = await catalogVersions(db)
    const sequenceBefore = await catalogSequence(db)
    for (const c of COMBOS) {
      const target = campaigns.get(c.campaign_action_id)
      await insertDetail(db, { campaign: target.id, input: target.input, account: 99, code: c.action_code, status: c.status, statusId: c.status_id, subStatusId: c.sub_status_id })
    }
    passes.push({ changed: changedRows(before, await catalogVersions(db)), idsUsed: (await catalogSequence(db)) - sequenceBefore })
  }
  return { campaigns, passes, snapshot: await snapshot(db), warnings: db.notices.splice(0) }
}

// ---------- Đồng thời C ----------
async function timedInsert(client, detail, timeoutMs) {
  await client.query(`SET statement_timeout = ${timeoutMs}`)
  const started = process.hrtime.bigint()
  let code = 'ok'
  try { await insertDetail(client, detail) } catch (error) { code = error.code || error.message }
  const ms = Number(process.hrtime.bigint() - started) / 1e6
  await client.query('SET statement_timeout = 0')
  return { ms: Math.round(ms), code }
}
async function concurrent(name, holder, writerDetail) {
  const a = await open(name)
  const b = await open(name)
  try {
    await a.query('BEGIN')
    await holder(a)
    const result = await timedInsert(b, writerDetail, 1500)
    await a.query('ROLLBACK')
    return result
  } finally {
    await close(a)
    await close(b)
  }
}

// ---------- Tải L ----------
// Số liệu bảng của một phiên chỉ được đẩy khi phiên kết thúc (hoặc rảnh 10 giây): gọi sau khi đã đóng mọi phiên khác của DB,
// đọc tới khi hai lần liền nhau như nhau.
async function settledCatalogStats(observer) {
  let previous = null
  for (let i = 0; i < 30; i++) {
    const current = (await observer.query(`SELECT n_tup_upd::int AS upd, n_tup_ins::int AS ins FROM pg_stat_user_tables WHERE relid = '${CATALOG}'::regclass`)).rows[0]
    if (previous && current.upd === previous.upd && current.ins === previous.ins) return current
    previous = current
    await new Promise(resolve => setTimeout(resolve, 300))
  }
  return previous
}
async function loadTest(name, detail, writers = 8, perWriter = 30, holdMs = 20) {
  const observer = await open(name)
  const conns = []
  for (let i = 0; i < writers; i++) conns.push(await open(name))
  const statsBefore = await settledCatalogStats(observer)
  const latencies = []
  const started = Date.now()
  await Promise.all(conns.map(async c => {
    for (let i = 0; i < perWriter; i++) {
      const t0 = Date.now()
      await c.query('BEGIN')
      await insertDetail(c, detail)
      await c.query(`SELECT pg_sleep(${holdMs / 1000})`)
      await c.query('COMMIT')
      latencies.push(Date.now() - t0)
    }
  }))
  const wall = Date.now() - started
  for (const c of conns) await close(c)
  const stats = await settledCatalogStats(observer)
  await close(observer)
  latencies.sort((x, y) => x - y)
  const pick = q => latencies[Math.min(latencies.length - 1, Math.floor(q * latencies.length))]
  return { wall, p50: pick(0.5), p95: pick(0.95), max: latencies[latencies.length - 1], updates: stats.upd - statsBefore.upd, inserts: stats.ins - statsBefore.ins }
}

async function main() {
  const admin = await open('postgres')
  await admin.query(`CREATE ROLE anon NOLOGIN; CREATE ROLE authenticated NOLOGIN; CREATE ROLE service_role NOLOGIN BYPASSRLS;
    CREATE ROLE aka_agent_desktop NOLOGIN; CREATE ROLE aka_agent_chat_api NOLOGIN BYPASSRLS`)

  // ---------- M ----------
  const mig = await buildDatabase(admin, 'v713_mig')
  console.log(`Locale DB thử: ${locale}`)
  await check('M01 thân hàm dựng lại trên PG17 cục bộ trùng từng ký tự bản production 03/12 (md5 8f00d349…), chủ / quyền / trigger như production', async () => {
    const state = await functionState(mig)
    assert.equal(state.def, V713.OLD)
    assert.equal(state.md5, V713.OLD_MD5)
    assertMeta(state)
  })
  await check('M02 file migration / bản gỡ trong repo trùng bản sinh', async () => {
    assert.equal(fs.readFileSync(path.join(ROOT, 'migrations', `${V713.NAME}.sql`), 'utf8'), V713.migration)
    assert.equal(fs.readFileSync(path.join(ROOT, 'migrations', `${V713.ROLLBACK_NAME}.sql`), 'utf8'), V713.rollback)
  })
  await check('M03 apply: thân mới đúng từng ký tự, chủ / quyền / cấu hình / trigger giữ nguyên', async () => {
    await mig.query(V713.migration)
    const state = await functionState(mig)
    assert.equal(state.def, V713.NEW)
    assert.equal(state.md5, V713.NEW_MD5)
    assertMeta(state)
  })
  await check('M04 chạy lại bị chặn ở bước kiểm md5', () => expectRefused(mig, V713.migration, /khác bản đã đọc/))
  await check('M05 đã có trong sổ migration thì không chạy lại', async () => {
    await mig.query(`INSERT INTO supabase_migrations.schema_migrations (version, name) VALUES ('20261203999999', $1)`, [V713.NAME])
    try {
      await expectRefused(mig, V713.migration, /đã có trong sổ migration/)
    } finally {
      await mig.query('DELETE FROM supabase_migrations.schema_migrations WHERE name = $1', [V713.NAME])
    }
  })
  await check('M06 bản gỡ trả về đúng thân cũ', async () => {
    await mig.query(V713.rollback)
    const state = await functionState(mig)
    assert.equal(state.def, V713.OLD)
    assertMeta(state)
  })
  await check('M07 gỡ lần hai bị chặn', () => expectRefused(mig, V713.rollback, /không phải bản V713/))
  await check('M08 quyền của hàm bị đổi thì không apply', async () => {
    await mig.query(`GRANT EXECUTE ON FUNCTION ${V713.SIG} TO anon`)
    try {
      await expectRefused(mig, V713.migration, /Chủ \/ quyền \/ cấu hình/)
    } finally {
      await mig.query(`REVOKE EXECUTE ON FUNCTION ${V713.SIG} FROM anon`)
    }
    const state = await functionState(mig)
    assert.equal(state.md5, V713.OLD_MD5)
    assertMeta(state)
  })
  await check('M09 trigger bị tắt thì không apply', async () => {
    await mig.query('ALTER TABLE public.auto_campaign_details DISABLE TRIGGER trg_aka_agent_enqueue_campaign_detail_automations')
    try {
      await expectRefused(mig, V713.migration, /không còn như bản đã đọc/)
    } finally {
      await mig.query('ALTER TABLE public.auto_campaign_details ENABLE TRIGGER trg_aka_agent_enqueue_campaign_detail_automations')
    }
  })
  await check('M10 apply lại sau khi gỡ', async () => {
    await mig.query(V713.migration)
    assert.equal((await functionState(mig)).md5, V713.NEW_MD5)
  })

  // ---------- S ----------
  const eqOld = await buildDatabase(admin, 'v713_eq_old')
  const eqNew = await buildDatabase(admin, 'v713_eq_new')
  await installNew(eqNew)
  assert.equal((await functionState(eqOld)).md5, V713.OLD_MD5)
  if (MUTANT) console.log(`BẢN THỬ LỖI: bỏ điều kiện status_mapping.${MUTANT} khỏi khối kiểm của bản mới`)
  const idsOld = await setupScenario(eqOld)
  const idsNew = await setupScenario(eqNew)
  await check('S00 hai DB dựng giống hệt', async () => {
    assert.deepEqual(idsNew, idsOld)
    assert.deepEqual(await snapshot(eqNew), await snapshot(eqOld))
  })
  const stOld = {}
  const stNew = {}
  const rows = []
  for (const step of STEPS) {
    const result = {}
    for (const [side, db, ids, st] of [['old', eqOld, idsOld, stOld], ['new', eqNew, idsNew, stNew]]) {
      if (step.setup) await step.setup(db)
      db.notices.length = 0
      const before = await catalogVersions(db)
      let error = null
      try { await step.run(db, ids, st) } catch (e) { error = e.message }
      result[side] = { error, changed: changedRows(before, await catalogVersions(db)), warnings: db.notices.splice(0), snap: await snapshot(db) }
    }
    rows.push({ step: step.name.slice(0, 3), expect: step.expect, old: result.old.changed, new: result.new.changed })
    await check(step.name, async () => {
      assert.equal(result.old.error, null)
      assert.equal(result.new.error, null)
      assert.deepEqual(result.new.snap.catalog, result.old.snap.catalog, 'danh mục khác nhau')
      assert.deepEqual(result.new.snap.automation, result.old.snap.automation, 'việc Tự động hoá khác nhau')
      assert.deepEqual(result.new.snap.failures, result.old.snap.failures, 'lỗi xếp hàng khác nhau')
      assert.deepEqual(result.new.warnings, result.old.warnings, 'cảnh báo khác nhau')
      if (step.warn) assert.ok(result.new.warnings.length > 0 && result.new.warnings.every(w => step.warn.test(w)), `cảnh báo: ${JSON.stringify(result.new.warnings)}`)
      else assert.deepEqual(result.new.warnings, [])
      if (step.expect === 'steady') {
        assert.equal(result.old.changed, 1, 'bản cũ phải ghi lại đúng 1 dòng danh mục')
        assert.equal(result.new.changed, 0, 'bản mới không được ghi dòng danh mục')
      } else if (step.expect === 'write') {
        assert.ok(result.new.changed >= 1, 'bản mới phải ghi')
        assert.equal(result.new.changed, result.old.changed)
      } else {
        assert.equal(result.old.changed, 0)
        assert.equal(result.new.changed, 0)
      }
    })
  }
  console.log('Số dòng danh mục bị ghi ở từng bước (cũ / mới):')
  console.log(rows.map(r => `  ${r.step} ${r.expect.padEnd(6)} ${r.old} / ${r.new}`).join('\n'))
  await check('S99 kết quả cuối đúng như thiết kế (đọc trên DB bản mới, đã so bằng bản cũ ở từng bước)', async () => {
    const catalog = (await eqNew.query(`SELECT id::int, campaign_action_id, action_code, status_id::int AS status_id, status_value, label, is_active, is_delete FROM ${CATALOG}
      WHERE (campaign_action_id, coalesce(action_code, '')) = ('zalo_message_phone', 'zalo_message_stranger') OR id IN (62165, 1007)`)).rows
    const byLower = value => catalog.filter(r => r.action_code === 'zalo_message_stranger' && r.status_value.toLowerCase() === value)
    const fresh = byLower(NEW_STATUS_LOWER)
    assert.equal(fresh.length, 1)
    assert.equal(fresh[0].label, NEW_STATUS_LOWER)
    assert.equal(fresh[0].status_value, NEW_STATUS)
    assert.equal(fresh[0].status_id, null)
    assert.equal(byLower('thành công')[0].is_active, true)
    assert.equal(catalog.find(r => r.id === 62165).status_id, 20)
    assert.equal(catalog.find(r => r.id === 1007).status_id, 36)
    const failedRows = byLower('thất bại')
    assert.equal(failedRows.length, 2)
    assert.deepEqual(failedRows.map(r => r.is_delete).sort(), [false, true])
    const auto = (await eqNew.query(`SELECT automation_id::int AS a, source_campaign_detail_id::int AS d, status, last_error, parent_automation_detail_id IS NOT NULL AS parent,
        (scheduled_at - created_at)::text AS delay FROM public.auto_automation_detail ORDER BY id`)).rows
    assert.ok(auto.some(r => r.a === idsNew.a1 && r.d === stNew.d01 && r.status === 'chờ xử lý'))
    assert.ok(auto.some(r => r.a === idsNew.a1 && r.parent))
    assert.ok(auto.some(r => r.a === idsNew.a1 && r.status === 'bỏ qua' && r.last_error === 'source_data_missing'))
    assert.equal(auto.filter(r => r.a === idsNew.a2 && r.delay === '02:00:00').length, 4)
    assert.equal(auto.filter(r => r.a === idsNew.a3).length, 1)
    assert.ok(auto.some(r => r.a === idsNew.a4 && r.status === 'bỏ qua' && r.last_error === 'fixed_schedule_expired'))
    assert.ok(auto.some(r => r.a === idsNew.a5 && r.d === stNew.dError))
    const failures = (await eqNew.query('SELECT source_campaign_detail_id::int AS d, status FROM public.auto_automation_enqueue_failures')).rows
    assert.deepEqual(failures, [{ d: stNew.dError, status: 'resolved' }])
  })

  // ---------- R ----------
  const rpOld = await buildDatabase(admin, 'v713_rp_old')
  const rpNew = await buildDatabase(admin, 'v713_rp_new')
  await installNew(rpNew)
  const keys = new Set(COMBOS.map(c => `${c.campaign_action_id}|${c.action_code ?? ''}|${c.status.toLowerCase()}`))
  const replayOld = await replay(rpOld)
  const replayNew = await replay(rpNew)
  console.log(`Phát lại ${COMBOS.length} tổ hợp thật (${keys.size} dòng danh mục, ${COMBOS.reduce((s, c) => s + c.n, 0)} lượt ghi 05:52–10:01 UTC 03/12) × 3 lượt:`)
  console.log(`  cũ  ${JSON.stringify(replayOld.passes)}\n  mới ${JSON.stringify(replayNew.passes)}`)
  await check('R01 danh mục cuối giống hệt, không cảnh báo', async () => {
    assert.deepEqual(replayNew.snapshot, replayOld.snapshot)
    assert.deepEqual(replayOld.warnings, [])
    assert.deepEqual(replayNew.warnings, [])
  })
  await check('R02 bản mới không ghi dòng danh mục nào và không tiêu số id ở cả 3 lượt (mọi tổ hợp thật đều đã có dòng đúng)', async () => {
    assert.deepEqual(replayNew.passes, [{ changed: 0, idsUsed: 0 }, { changed: 0, idsUsed: 0 }, { changed: 0, idsUsed: 0 }])
  })
  await check('R03 bản cũ ghi lại mọi dòng danh mục mỗi lượt và tiêu 1 số id mỗi lượt ghi', async () => {
    for (const p of replayOld.passes) assert.deepEqual(p, { changed: keys.size, idsUsed: COMBOS.length })
  })

  // ---------- C ----------
  const top = COMBOS[0]
  const topDetail = campaigns => ({ campaign: campaigns.get(top.campaign_action_id).id, input: campaigns.get(top.campaign_action_id).input, account: 99,
    code: top.action_code, status: top.status, statusId: top.status_id })
  const firstSeen = campaigns => ({ ...topDetail(campaigns), status: 'Trạng thái lần đầu C03', statusId: null })
  const holdSameStatus = campaigns => db => insertDetail(db, topDetail(campaigns))
  const holdCatalogRow = db => db.query(`SELECT 1 FROM ${CATALOG} WHERE id = 1002 FOR UPDATE`)
  const holdFirstSeen = campaigns => db => insertDetail(db, firstSeen(campaigns))
  const c1Old = await concurrent('v713_rp_old', holdSameStatus(replayOld.campaigns), topDetail(replayOld.campaigns))
  const c1New = await concurrent('v713_rp_new', holdSameStatus(replayNew.campaigns), topDetail(replayNew.campaigns))
  const c2Old = await concurrent('v713_rp_old', holdCatalogRow, topDetail(replayOld.campaigns))
  const c2New = await concurrent('v713_rp_new', holdCatalogRow, topDetail(replayNew.campaigns))
  const c3Old = await concurrent('v713_rp_old', holdFirstSeen(replayOld.campaigns), firstSeen(replayOld.campaigns))
  const c3New = await concurrent('v713_rp_new', holdFirstSeen(replayNew.campaigns), firstSeen(replayNew.campaigns))
  console.log(`Ghi đồng thời (giới hạn 1,5 giây):\n  C01 cũ ${JSON.stringify(c1Old)} mới ${JSON.stringify(c1New)}`
    + `\n  C02 cũ ${JSON.stringify(c2Old)} mới ${JSON.stringify(c2New)}\n  C03 cũ ${JSON.stringify(c3Old)} mới ${JSON.stringify(c3New)}`)
  await check('C01 giao dịch khác đang ghi cùng trạng thái: bản cũ chờ tới quá giờ (57014, như Desktop 3 giây), bản mới không chờ', async () => {
    assert.equal(c1Old.code, '57014')
    assert.ok(c1Old.ms >= 1400)
    assert.equal(c1New.code, 'ok')
    assert.ok(c1New.ms < 500, `${c1New.ms} ms`)
  })
  await check('C02 dòng danh mục đang bị giữ khoá (vd đang đổi nhãn): bản cũ chờ, bản mới không chờ', async () => {
    assert.equal(c2Old.code, '57014')
    assert.equal(c2New.code, 'ok')
    assert.ok(c2New.ms < 500, `${c2New.ms} ms`)
  })
  await check('C03 trạng thái xuất hiện lần đầu ở hai giao dịch cùng lúc: vẫn chờ nhau như bản cũ (không đổi)', async () => {
    assert.equal(c3Old.code, '57014')
    assert.equal(c3New.code, '57014')
  })

  // ---------- L ----------
  await close(rpOld)
  await close(rpNew)
  const loadOld = await loadTest('v713_rp_old', topDetail(replayOld.campaigns))
  const loadNew = await loadTest('v713_rp_new', topDetail(replayNew.campaigns))
  console.log(`Tải 8 luồng × 30 giao dịch, giữ 20 ms (ms):\n  cũ  ${JSON.stringify(loadOld)}\n  mới ${JSON.stringify(loadNew)}`)
  await check('L01 bản cũ xếp hàng nối đuôi trên dòng danh mục, bản mới chạy song song và không ghi danh mục', async () => {
    assert.ok(loadOld.wall >= 0.8 * 8 * 30 * 20, `cũ ${loadOld.wall} ms`)
    assert.ok(loadNew.wall * 3 <= loadOld.wall, `mới ${loadNew.wall} ms, cũ ${loadOld.wall} ms`)
    assert.equal(loadOld.updates, 240)
    assert.equal(loadNew.updates, 0)
    assert.equal(loadNew.inserts, 0)
  })

  if (skippedObjects.size) console.log(`Bỏ qua khi dựng (không ảnh hưởng phép so):\n  ${[...skippedObjects].join('\n  ')}`)
}

main()
  .catch(error => { failed++; console.log(`FAIL (dừng giữa chừng) ${error.stack || error}`) })
  .finally(async () => {
    for (const c of clients.splice(0)) await c.end().catch(() => {})
    cluster.stop()
    console.log(`\n${passed} đạt, ${failed} hỏng`)
    process.exit(failed ? 1 : 0)
  })
