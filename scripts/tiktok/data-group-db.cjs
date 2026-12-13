// DB thử cho đường Nhóm data (nạp / gắn / đẩy / chép nhóm) trên PostgreSQL 17 cục bộ, không chạm DB thật.
// Bảng, ràng buộc, trigger: bản chụp chỉ đọc migrations/snapshots/desktop-session-rls (27/10/2026), như scripts/data-group-routing/fixture.py
// (bản Python cần pg_cron). Thân hàm: bản chụp đó, rồi nạp đè thân production đọc chỉ đọc 12/12/2026
// (scripts/fixtures/tiktok/live-20261212: 6 hàm V768 vá + data-group-functions.json = các hàm cùng đường đã đổi sau bản chụp).
'use strict'
const fs = require('node:fs')
const path = require('node:path')

const ROOT = path.resolve(__dirname, '../..')
const SNAP = path.join(ROOT, 'migrations/snapshots/desktop-session-rls')
const LIVE_DIR = path.join(ROOT, 'scripts/fixtures/tiktok/live-20261212')
const read = name => JSON.parse(fs.readFileSync(path.join(SNAP, name), 'utf8'))
const ident = s => '"' + String(s).replaceAll('"', '""') + '"'

// Mặc định nghiệp vụ theo CREATE TABLE trong migration (bản chụp không có mặc định cột).
const DEFAULTS = {
  'auto_campaign_data_group_sources.status': `'baselining'`, 'auto_campaign_data_group_sources.baseline_revision': '0',
  'auto_data_ingest_batches.status': `'processing'`, 'auto_account_contact_group_member_origins.is_current': 'true',
  'auto_account_contacts_dataset_members.is_current': 'true', 'auto_account_contacts_dataset.contact_count': '0',
  'auto_account_contact_groups.revision': '0', 'auto_account_contact_groups.purpose': `'data_group'`,
  'auto_account_contact_groups.sharing_scope': `'private'`, 'auto_account_contact_groups.sharing_revision': '0',
  'auto_account_contact_group_members.change_revision': '0', 'auto_campaign_input_target_aliases.conflict_count': '0',
  'auto_campaign_input_origins.origin_kind': `'group'`, 'category_item.is_active': 'true', 'category_type.is_active': 'true',
  'category_item.managed_by': `'system'`, 'auto_accounts.status': `'chờ xử lý'`
}
// Chỉ mục duy nhất mà ON CONFLICT trong đường này cần (nguyên văn từ migration).
const UNIQUE = [
  `CREATE UNIQUE INDEX IF NOT EXISTS t1 ON public.auto_account_contact_group_members (group_id, contact_id)`,
  `CREATE UNIQUE INDEX IF NOT EXISTS t2 ON public.auto_account_contacts_dataset (staff_id, account_id, scan_type, contact_type, source_key) WHERE is_delete = false AND group_id IS NULL`,
  `CREATE UNIQUE INDEX IF NOT EXISTS t3 ON public.auto_account_contacts_dataset (staff_id, organization_id, group_id, COALESCE(account_id, 0::bigint), flatform_type, contact_type, scan_type, lower(btrim(source_key))) WHERE is_delete = false AND source = 'upload' AND group_id IS NOT NULL`,
  `CREATE UNIQUE INDEX IF NOT EXISTS t4 ON public.auto_campaign_input_data (campaign_id, canonical_target_key) WHERE canonical_target_key IS NOT NULL AND COALESCE(is_delete, false) = false`,
  `CREATE UNIQUE INDEX IF NOT EXISTS t5 ON public.auto_account_contact_group_member_origins (membership_id, kind, COALESCE(dataset_id, 0::bigint), COALESCE(batch_id, 0::bigint), COALESCE(source_account_id, 0::bigint), COALESCE(automation_detail_id, 0::bigint), COALESCE(source_name_snapshot, ''), COALESCE(relationship_kind, ''))`,
  `CREATE UNIQUE INDEX IF NOT EXISTS t6 ON public.auto_campaign_input_origins (input_data_id, origin_kind, COALESCE(source_id, 0::bigint), COALESCE(membership_id, 0::bigint), COALESCE(batch_id, 0::bigint), COALESCE(automation_detail_id, 0::bigint))`
]

function genericDefault(type) {
  const t = type.toLowerCase()
  if (t.endsWith('[]')) return `'{}'::${type}`
  if (t.startsWith('timestamp')) return 'now()'
  if (t === 'date') return 'CURRENT_DATE'
  if (t === 'boolean') return 'false'
  if (/^(integer|bigint|smallint|real|double precision|numeric)/.test(t)) return '0'
  if (t === 'text' || t.startsWith('character')) return `''`
  if (t === 'jsonb') return `'{}'::jsonb`
  if (t === 'json') return `'{}'::json`
  if (t === 'uuid') return 'gen_random_uuid()'
  return null
}
const qualified = signature => /^(public|private)\./.test(signature) ? signature : `public.${signature}`

/** Dựng schema; trả danh sách câu không chạy được (bảng / extension ngoài phạm vi). */
async function buildSchema(db) {
  const errors = { functions: [], constraints: [], triggers: [] }
  const schema = read('fixture-schema.json')
  await db.query(`SET client_min_messages = warning; CREATE SCHEMA private; CREATE SCHEMA auth; CREATE SCHEMA extensions; CREATE SCHEMA cron;
    CREATE SCHEMA supabase_migrations; CREATE EXTENSION pgcrypto WITH SCHEMA extensions;
    CREATE TABLE supabase_migrations.schema_migrations (version text PRIMARY KEY, name text, statements text[]);
    CREATE TABLE cron.job (jobid bigserial PRIMARY KEY, jobname text UNIQUE, schedule text, command text);`)
  for (const role of ['anon', 'authenticated', 'authenticator', 'service_role', 'aka_agent_desktop', 'aka_agent_chat_api', 'crm_interest_worker']) {
    await db.query(`CREATE ROLE ${role} NOLOGIN`)
  }
  await db.query(`GRANT USAGE ON SCHEMA public, private TO anon, authenticated, service_role, aka_agent_desktop, aka_agent_chat_api;
    CREATE TABLE auth.users (id uuid PRIMARY KEY, email text, role text, raw_app_meta_data jsonb);
    CREATE TABLE auth.sessions (id uuid PRIMARY KEY, user_id uuid);
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT NULL::uuid $$;
    CREATE FUNCTION auth.jwt() RETURNS jsonb LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claims', true), '')::jsonb $$`)

  const sequences = new Map()
  for (const rel of schema.relations) for (const c of rel.columns) if (c.sequence) sequences.set(`${rel.name}.${c.name}`, c.sequence)
  for (const s of new Set(sequences.values())) await db.query(`CREATE SEQUENCE IF NOT EXISTS ${s}`)
  for (const t of schema.public_tables) {
    const defs = t.columns.map(c => {
      const type = /^(?:extensions\.)?vector\(/.test(c.type) ? 'text' : c.type
      const key = `${t.name}.${c.name}`
      const def = sequences.has(key) ? `nextval('${sequences.get(key)}')` : DEFAULTS[key] ?? (c.nullable === false ? genericDefault(type) : null)
      return `${ident(c.name)} ${type}${def ? ` DEFAULT ${def}` : ''}${c.nullable === false ? ' NOT NULL' : ''}`
    })
    await db.query(`CREATE TABLE public.${ident(t.name)} (${defs.join(', ')})`)
  }
  for (const t of schema.private_tables) {
    const defs = t.columns.map(c => {
      const identity = /nextval\(/.test(c.default || '')
      const def = identity || c.nullable !== false ? null : genericDefault(c.type)
      return `${ident(c.name)} ${c.type}${identity ? ' GENERATED BY DEFAULT AS IDENTITY' : def ? ` DEFAULT ${def}` : ''}${c.nullable === false ? ' NOT NULL' : ''}`
    })
    await db.query(`CREATE TABLE private.${ident(t.name)} (${defs.join(', ')})`)
  }
  const tryRun = async (list, sql, label) => { try { await db.query(sql) } catch (error) { list.push(`${label}: ${error.message}`) } }

  // Cột / bảng / hàm thêm sau bản chụp mà thân hàm mới đọc.
  await db.query(`ALTER TABLE public.auto_campaign_data_group_sources ADD COLUMN IF NOT EXISTS sync_end_date date, ADD COLUMN IF NOT EXISTS sync_once boolean NOT NULL DEFAULT false;
    CREATE TABLE IF NOT EXISTS private.aka_agent_desktop_users (auth_user_id uuid PRIMARY KEY, staff_id bigint NOT NULL)`)
  for (const [file, tables] of [
    ['migration_v484_data_group_async_routing_p1.sql', ['auto_data_group_route_jobs', 'auto_data_group_route_job_members']],
    [fs.readdirSync(path.join(ROOT, 'migrations')).find(name => /^migration_v485_.*p1\.sql$/.test(name)), ['auto_data_group_upload_sessions', 'auto_data_group_upload_session_parts']]
  ]) {
    const text = fs.readFileSync(path.join(ROOT, 'migrations', file), 'utf8')
    for (const table of tables) {
      const sql = new RegExp(`CREATE TABLE private\\.${table} \\([\\s\\S]+?\\n\\);`).exec(text)
      if (!sql) throw new Error(`${file} không có bảng ${table}`)
      await db.query(sql[0])
    }
  }
  await db.query('SET check_function_bodies = off')
  for (const f of [...read('fixture-public-functions.json'), ...read('trigger-function-dependencies.json'), ...schema.private_functions]) {
    await tryRun(errors.functions, f.definition, f.signature)
  }
  for (const c of read('fixture-constraints.json')) {
    if (c.definition.startsWith('FOREIGN KEY')) continue
    await tryRun(errors.constraints, `ALTER TABLE public.${ident(c.relation)} ADD CONSTRAINT ${ident(c.conname)} ${c.definition}`, c.conname)
  }
  for (const sql of UNIQUE) await db.query(sql)
  for (const f of JSON.parse(fs.readFileSync(path.join(LIVE_DIR, 'data-group-functions.json'), 'utf8'))) {
    await tryRun(errors.functions, f.definition, f.signature)
  }
  for (const file of fs.readdirSync(LIVE_DIR).filter(name => name.endsWith('.sql'))) await db.query(fs.readFileSync(path.join(LIVE_DIR, file), 'utf8'))
  for (const t of read('triggers.json')) await tryRun(errors.triggers, t.definition, t.name || t.definition.slice(0, 80))
  return errors
}

module.exports = { buildSchema, LIVE_DIR, qualified }
