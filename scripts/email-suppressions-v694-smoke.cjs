#!/usr/bin/env node
/**
 * Kiểm V694 (danh sách email không nhận được thư theo tổ chức) trên PostgreSQL 16 cục bộ:
 * đưa dữ liệu cũ, trigger ghi từ dòng kết quả email_send, RPC theo phiên Desktop (check / list / remove), tách tổ chức,
 * dữ liệu sai cố ý, quyền, apply lại bị từ chối, gỡ rồi apply lại. Cùng bộ thử ngẫu nhiên phân loại lý do (--fuzz N).
 *
 *   PG_MODULE=../akaAgentChatApi/node_modules/pg node scripts/email-suppressions-v694-smoke.cjs [--fuzz 3000] [--seed 1]
 */
'use strict'
const fs = require('fs')
const os = require('os')
const path = require('path')
const assert = require('assert/strict')
const { execFileSync, spawnSync } = require('child_process')

const ROOT = path.join(__dirname, '..')
const PGBIN = process.env.PGBIN || '/usr/lib/postgresql/16/bin'
const { Client } = require(process.env.PG_MODULE || path.join(ROOT, '..', 'akaAgentChatApi', 'node_modules', 'pg'))
const args = process.argv.slice(2)
const arg = (name, def) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : def }
const FUZZ = Number(arg('fuzz', '2000'))
let state = Number(arg('seed', '1')) >>> 0 || 1
const rand = () => { state ^= state << 13; state >>>= 0; state ^= state >> 17; state ^= state << 5; state >>>= 0; return state / 4294967296 }
const pick = list => list[Math.floor(rand() * list.length)]

const MIGRATION = fs.readFileSync(path.join(ROOT, 'migrations/migration_v694_email_suppressions.sql'), 'utf8')
const ROLLBACK = fs.readFileSync(path.join(ROOT, 'migrations/rollback_v694_email_suppressions.sql'), 'utf8')

const SCHEMA = `
CREATE SCHEMA private;
CREATE SCHEMA supabase_migrations;
CREATE TABLE supabase_migrations.schema_migrations (version text PRIMARY KEY, name text, statements text[]);
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role; CREATE ROLE aka_agent_desktop; CREATE ROLE aka_agent_chat_api;
GRANT USAGE ON SCHEMA public, private TO anon, authenticated, service_role, aka_agent_desktop, aka_agent_chat_api;
CREATE TABLE public.org_staff (id bigint PRIMARY KEY, organization_id bigint);
CREATE TABLE private.aka_agent_desktop_users (auth_user_id uuid PRIMARY KEY, staff_id bigint);
CREATE TABLE public.auto_campaigns (id bigint PRIMARY KEY, organization_id bigint, staff_id bigint, name text, action_id text);
CREATE TABLE public.auto_campaign_details (id bigserial PRIMARY KEY, campaign_id bigint, account_id bigint, action_code text,
  status text, log text, data jsonb DEFAULT '{}', is_delete boolean DEFAULT false, created_at timestamptz DEFAULT now());
GRANT SELECT, INSERT ON public.auto_campaign_details TO aka_agent_desktop;
GRANT USAGE ON SEQUENCE public.auto_campaign_details_id_seq TO aka_agent_desktop;
-- Nguyên văn production 30/11/2026.
CREATE OR REPLACE FUNCTION private.aka_agent_staff_scope_for_request()
 RETURNS bigint LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'pg_catalog'
AS $function$
DECLARE v_claims jsonb; v_user uuid; v_staff bigint;
BEGIN
 IF current_setting('role',true) IS DISTINCT FROM 'aka_agent_desktop' THEN RETURN NULL; END IF;
 BEGIN
  v_claims := NULLIF(current_setting('request.jwt.claims',true),'')::jsonb;
  IF v_claims->>'role' IS DISTINCT FROM 'aka_agent_desktop' THEN RETURN 0; END IF;
  v_user := NULLIF(v_claims->>'sub','')::uuid;
 EXCEPTION WHEN invalid_text_representation THEN RETURN 0;
 END;
 SELECT staff_id INTO v_staff FROM private.aka_agent_desktop_users WHERE auth_user_id=v_user;
 RETURN COALESCE(v_staff,0);
END;
$function$;
GRANT EXECUTE ON FUNCTION private.aka_agent_staff_scope_for_request() TO aka_agent_desktop;
INSERT INTO public.org_staff VALUES (10, 1), (11, 1), (20, 2);
INSERT INTO private.aka_agent_desktop_users VALUES ('00000000-0000-0000-0000-000000000010', 10),
  ('00000000-0000-0000-0000-000000000011', 11), ('00000000-0000-0000-0000-000000000020', 20);
INSERT INTO public.auto_campaigns VALUES (100, 1, 10, 'Email T11', 'email_send'), (101, 1, 11, 'Email đồng nghiệp', 'email_send'),
  (200, 2, 20, 'Email tổ chức 2', 'email_send'), (300, 1, 10, 'Zalo', 'zalo_message_phone');
`

const GMAIL_NOUSER = "Can't send mail - all recipients were rejected: 550-5.1.1 The email account that you tried to reach does not exist. Please try\n550 5.1.1 https://support.google.com/mail/?p=NoSuchUser - gsmtp"
const OLD_ROWS = `
INSERT INTO public.auto_campaign_details (campaign_id, action_code, status, log, data, created_at) VALUES
 (100, 'email_send', 'không tồn tại', 'Email không tồn tại a@x.com', '{"to":"A@X.com","recipientCheck":{"check":"smtp","reason":"550 5.1.1 no such user"}}', now() - interval '30 days'),
 (100, 'email_send', 'không tồn tại', 'Email không tồn tại a@x.com', '{"to":"a@x.com ","recipientCheck":{"check":"smtp"}}', now() - interval '2 days'),
 (101, 'email_send', 'không tồn tại', 'x', '{"to":"b@nodomain.invalid","recipientCheck":{"check":"dns"}}', now() - interval '5 days'),
 (200, 'email_send', 'không tồn tại', 'x', '{"to":"a@x.com","recipientCheck":{"check":"smtp"}}', now() - interval '3 days'),
 (100, 'email_send', 'thất bại', 'x', '{"to":"d@x.com","error":"read ECONNRESET"}', now()),
 (100, 'email_send', 'thất bại', 'x', '{"to":"e@x.com","error":"Can''t send mail - all recipients were rejected: 552 5.2.2 mailbox full"}', now()),
 (100, 'email_send', 'thành công', 'x', '{"to":"f@x.com"}', now()),
 (100, 'email_send', 'không tồn tại', 'x', '{"to":"g@x.com"}', now()),
 (100, 'email_send', 'không tồn tại', 'x', '{"to":"deleted@x.com"}', now()),
 (300, 'zalo_message_phone', 'không tồn tại', 'x', '{"to":"z@x.com"}', now());
UPDATE public.auto_campaign_details SET is_delete = true WHERE data->>'to' = 'deleted@x.com';
`

async function main() {
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'v694-'))
  fs.chmodSync(work, 0o777)
  const isRoot = process.getuid && process.getuid() === 0
  const run = (cmd, argv) => {
    const r = spawnSync(isRoot ? 'runuser' : cmd, isRoot ? ['-u', 'postgres', '--', cmd, ...argv] : argv, { env: { ...process.env, LC_ALL: 'C' }, encoding: 'utf8' })
    if (r.status !== 0) throw new Error(`${cmd}: ${r.stderr}`)
  }
  if (isRoot) execFileSync('chown', ['-R', 'postgres', work])
  const port = 56694
  run(`${PGBIN}/initdb`, ['-D', `${work}/data`, '-U', 'postgres', '-A', 'trust'])
  run(`${PGBIN}/pg_ctl`, ['-D', `${work}/data`, '-o', `-p ${port} -k ${work} -c listen_addresses=''`, '-l', `${work}/log`, '-w', 'start'])
  const db = new Client({ host: work, port, user: 'postgres', database: 'postgres' })
  await db.connect()
  let passed = 0
  const check = async (label, fn) => { try { await fn(); passed++; console.log(`PASS ${label}`) } catch (err) { console.log(`FAIL ${label}: ${err.message}`); process.exitCode = 1 } }
  const asStaff = async (staff, action, payload) => {
    await db.query('BEGIN')
    try {
      await db.query(`SELECT set_config('request.jwt.claims', $1, true)`, [JSON.stringify({ role: 'aka_agent_desktop', sub: `00000000-0000-0000-0000-0000000000${staff}` })])
      await db.query('SET LOCAL ROLE aka_agent_desktop')
      const r = await db.query('SELECT public.aka_agent_email_suppressions($1, $2) AS r', [action, payload])
      await db.query('COMMIT')
      return r.rows[0].r
    } catch (err) { await db.query('ROLLBACK'); throw err }
  }
  const insertDetail = async (campaign, status, data, role = 'aka_agent_desktop') => {
    await db.query('BEGIN')
    try {
      if (role) await db.query(`SET LOCAL ROLE ${role}`)
      const r = await db.query(`INSERT INTO public.auto_campaign_details (campaign_id, action_code, status, log, data)
        VALUES ($1, 'email_send', $2, 'log', $3) RETURNING id`, [campaign, status, data])
      await db.query('COMMIT')
      return r.rows[0].id
    } catch (err) { await db.query('ROLLBACK'); throw err }
  }
  const row = async (org, email) => (await db.query('SELECT * FROM public.auto_email_suppressions WHERE organization_id = $1 AND email = $2', [org, email])).rows[0]
  try {
    await db.query(SCHEMA)
    await db.query(OLD_ROWS)
    await db.query(`INSERT INTO public.auto_campaign_details (campaign_id, action_code, status, log, data, created_at)
      VALUES (100, 'email_send', 'thất bại', 'x', $1, now() - interval '1 day')`, [{ to: 'c@x.com', error: GMAIL_NOUSER }])
    const apply = async () => {
      await db.query(MIGRATION)
      await db.query(`INSERT INTO supabase_migrations.schema_migrations VALUES (to_char(clock_timestamp(),'YYYYMMDDHH24MISSUS'), 'migration_v694_email_suppressions', NULL)`)
    }
    await apply()

    await check('Dữ liệu cũ: email không tồn tại / bị trả lại vào danh sách theo tổ chức, gộp theo email', async () => {
      const rows = (await db.query('SELECT organization_id, email, reason, hit_count FROM public.auto_email_suppressions ORDER BY 1, 2')).rows
      assert.deepEqual(rows.map(r => `${r.organization_id}:${r.email}:${r.reason}:${r.hit_count}`),
        ['1:a@x.com:not_found:2', '1:b@nodomain.invalid:no_domain:1', '1:c@x.com:hard_bounce:1', '1:g@x.com:not_found:1', '2:a@x.com:not_found:1'])
    })
    await check('Dữ liệu cũ: lần đầu / lần cuối đúng', async () => {
      const r = await row(1, 'a@x.com')
      assert.ok(Date.now() - r.first_seen_at.getTime() > 29 * 86400e3)
      assert.ok(Date.now() - r.last_seen_at.getTime() < 3 * 86400e3)
    })

    await check('Trigger: Desktop ghi "không tồn tại" → vào danh sách', async () => {
      await insertDetail(100, 'không tồn tại', { to: 'Khách <New@X.com>', recipientCheck: { check: 'smtp', reason: '550 5.1.1' } })
      const r = await row(1, 'new@x.com')
      assert.equal(r.reason, 'not_found'); assert.equal(r.source_campaign_name, 'Email T11'); assert.equal(Number(r.source_staff_id), 10)
    })
    await check('Trigger: bản app mới (failureKind recipient) 5.1.1 → bị trả lại', async () => {
      await insertDetail(100, 'thất bại', { to: 'h@x.com', error: 'Recipient rejected: 550 5.1.1 User unknown', failureKind: 'recipient' })
      assert.equal((await row(1, 'h@x.com')).reason, 'hard_bounce')
    })
    for (const [label, data] of [
      ['5.7.1 chặn vì chính sách', { to: 'p1@x.com', error: "Can't send mail - all recipients were rejected: 550 5.7.1 Relaying denied", failureKind: 'recipient' }],
      ['5.2.2 hộp thư đầy', { to: 'p2@x.com', error: "Can't send mail - all recipients were rejected: 552 5.2.2 inbox full", failureKind: 'recipient' }],
      ['lỗi mạng', { to: 'p3@x.com', error: 'read ECONNRESET', failureKind: 'unknown_delivery' }],
      ['thư bị từ chối (không phải người nhận)', { to: 'p4@x.com', error: 'Message failed: 550 5.1.1 weird', failureKind: 'rejected' }],
      ['4xx', { to: 'p5@x.com', error: "Can't send mail - all recipients were rejected: 450 4.2.1 too quickly", failureKind: 'recipient' }]
    ]) {
      await check(`Trigger: ${label} → không vào danh sách`, async () => {
        await insertDetail(100, 'thất bại', data)
        assert.equal(await row(1, data.to), undefined)
      })
    }
    await check('Trigger: dòng bỏ qua do chính danh sách (emailSuppression) không ghi lại', async () => {
      const before = (await row(1, 'a@x.com')).hit_count
      await insertDetail(100, 'không tồn tại', { to: 'a@x.com', emailSuppression: { reason: 'not_found' } })
      assert.equal((await row(1, 'a@x.com')).hit_count, before)
    })
    await check('Trigger: dữ liệu sai (to rỗng / số / không phải email / chiến dịch không có) không làm hỏng lần ghi', async () => {
      for (const data of [{}, { to: 123 }, { to: 'not-an-email' }, { to: '' }, { to: null }, { to: 'a@b@c' }, { to: 'x'.repeat(400) + '@x.com' }]) {
        await insertDetail(100, 'không tồn tại', data)
      }
      await insertDetail(999, 'không tồn tại', { to: 'orphan@x.com' })
      assert.equal(await row(1, 'orphan@x.com'), undefined)
      assert.equal((await db.query("SELECT count(*)::int n FROM public.auto_email_suppressions WHERE email LIKE '%@c' OR email = 'not-an-email'")).rows[0].n, 0)
    })

    await check('RPC check: thấy email của tổ chức, chuẩn hoá đầu vào, không thấy email của tổ chức khác', async () => {
      const r = await asStaff(11, 'check', { emails: [' A@X.COM ', 'Tên <c@x.com>', 'zz@x.com', 42, null] })
      assert.equal(r.ok, true)
      assert.deepEqual(r.suppressed.map(s => s.email), ['a@x.com', 'c@x.com'])
      const r2 = await asStaff(20, 'check', { emails: ['c@x.com', 'a@x.com'] })
      assert.deepEqual(r2.suppressed.map(s => s.email), ['a@x.com'])
    })
    await check('RPC check: payload sai / quá 200 email bị từ chối', async () => {
      assert.equal((await asStaff(10, 'check', { emails: 'a@x.com' })).code, 'invalid_payload')
      assert.equal((await asStaff(10, 'check', { emails: Array(201).fill('a@x.com') })).code, 'invalid_payload')
      assert.equal((await asStaff(10, 'nope', {})).code, 'invalid_action')
      assert.equal((await asStaff(10, 'check', [])).code, 'invalid_payload')
    })
    await check('RPC list: phân trang, tìm theo email / chiến dịch, chỉ tổ chức của mình', async () => {
      const all = await asStaff(10, 'list', { page: 1 })
      assert.equal(all.total, 6); assert.equal(all.items.length, 6)
      assert.equal((await asStaff(10, 'list', { search: 'nodomain' })).total, 1)
      assert.equal((await asStaff(10, 'list', { search: 'T11' })).total, 5)
      assert.equal((await asStaff(20, 'list', {})).total, 1)
      assert.equal((await asStaff(10, 'list', { page: '99999999999' })).page, 1)
      assert.equal((await asStaff(10, 'list', { search: "%' OR 1=1 --" })).total, 0)
    })
    await check('RPC remove: tổ chức khác không gỡ được; gỡ xong check không còn; lỗi lại thì vào lại', async () => {
      const id = Number((await row(1, 'c@x.com')).id)
      assert.equal((await asStaff(20, 'remove', { id })).code, 'not_found')
      assert.equal((await asStaff(11, 'remove', { id })).ok, true)
      assert.equal((await asStaff(11, 'remove', { id })).code, 'not_found')
      assert.deepEqual((await asStaff(10, 'check', { emails: ['c@x.com'] })).suppressed, [])
      assert.equal((await asStaff(10, 'list', {})).total, 5)
      const removed = await row(1, 'c@x.com')
      assert.equal(removed.is_active, false); assert.equal(Number(removed.removed_by_staff_id), 11)
      await insertDetail(101, 'thất bại', { to: 'c@x.com', error: GMAIL_NOUSER })
      const back = await row(1, 'c@x.com')
      assert.equal(back.is_active, true); assert.equal(back.removed_at, null); assert.equal(back.hit_count, 2)
    })
    await check('RPC: không có phiên Desktop / phiên lạ thì no_session', async () => {
      const r = await db.query("SELECT public.aka_agent_email_suppressions('check', '{\"emails\":[]}') AS r")
      assert.equal(r.rows[0].r.code, 'no_session')
      await db.query('BEGIN')
      await db.query(`SELECT set_config('request.jwt.claims', '{"role":"aka_agent_desktop","sub":"00000000-0000-0000-0000-000000000099"}', true)`)
      await db.query('SET LOCAL ROLE aka_agent_desktop')
      const r2 = await db.query("SELECT public.aka_agent_email_suppressions('list', '{}') AS r")
      await db.query('ROLLBACK')
      assert.equal(r2.rows[0].r.code, 'no_session')
    })
    await check('Quyền: Desktop / anon không đọc được bảng; anon / chat_api không gọi được RPC', async () => {
      const q = async (sql) => db.query(sql).then(r => r.rows[0])
      const p = await q(`SELECT has_table_privilege('aka_agent_desktop','public.auto_email_suppressions','SELECT') d,
        has_table_privilege('anon','public.auto_email_suppressions','SELECT') a,
        has_function_privilege('anon','public.aka_agent_email_suppressions(text,jsonb)','EXECUTE') fa,
        has_function_privilege('aka_agent_chat_api','public.aka_agent_email_suppressions(text,jsonb)','EXECUTE') fc,
        has_function_privilege('aka_agent_desktop','public.aka_agent_email_suppressions(text,jsonb)','EXECUTE') fd`)
      assert.deepEqual(p, { d: false, a: false, fa: false, fc: false, fd: true })
    })
    await check('Apply lại bị từ chối', async () => {
      await assert.rejects(db.query(MIGRATION), /V694/)
      await db.query('ROLLBACK').catch(() => {})
    })

    // Bộ thử ngẫu nhiên: lý do chặn khớp mô hình độc lập trên câu lỗi thật + biến thể.
    const corpus = require('./email-send-fuzz/smtp-corpus.cjs')
    const rcpt = corpus.forStage('rcpt0')
    const others = [...corpus.forStage('dataEnd'), ...corpus.forStage('mail'), 'read ECONNRESET', 'Timeout', 'Connection closed unexpectedly']
    const expect = (status, data) => {
      if (status === 'không tồn tại') return ({ format: 'invalid_format', dns: 'no_domain' })[data.recipientCheck?.check] || 'not_found'
      if (status !== 'thất bại') return null
      const e = String(data.error ?? '').toLowerCase()
      if (data.failureKind !== 'recipient' && !/(all recipients were rejected|recipient rejected)/.test(e)) return null
      if (/\b5\.7\.\d+/.test(e) || /\b5\.2\.\d+/.test(e) || !/\b55\d\b/.test(e)) return null
      if (/\b5\.1\.(1|2|3|10)\b/.test(e) || /(user unknown|unknown user|unknown recipient|recipient unknown|no such (user|recipient|mailbox|address)|(user|recipient|mailbox|address) not found|invalid recipient|(account|address|mailbox|recipient|user) (does not|doesn't) exist)/.test(e)) return 'hard_bounce'
      return null
    }
    let mismatches = 0
    for (let i = 0; i < FUZZ; i++) {
      const status = pick(['không tồn tại', 'thất bại', 'thất bại', 'thất bại', 'thành công', 'lỗi'])
      const raw = rand() < 0.6 ? pick(rcpt) : pick(others)
      const prefix = pick(["Can't send mail - all recipients were rejected: ", 'Recipient rejected: ', 'Message failed: ', ''])
      let error = prefix + raw
      if (rand() < 0.1) error = error.toUpperCase()
      const data = { to: 'q@x.com', error, ...(rand() < 0.5 ? { failureKind: pick(['recipient', 'rejected', 'transient', 'unknown_delivery']) } : {}),
        ...(status === 'không tồn tại' ? { recipientCheck: { check: pick(['smtp', 'dns', 'format', undefined]) } } : {}) }
      const got = (await db.query('SELECT private.aka_agent_email_suppression_reason($1, $2) r', [status, data])).rows[0].r
      const want = expect(status, data)
      if (got !== want) { mismatches++; if (mismatches <= 5) console.log('  lệch', JSON.stringify({ status, data, got, want })) }
    }
    await check(`Ngẫu nhiên ${FUZZ} dòng: lý do khớp mô hình`, async () => assert.equal(mismatches, 0))

    await check('Gỡ migration rồi apply lại', async () => {
      await db.query(ROLLBACK)
      assert.equal((await db.query("SELECT to_regclass('public.auto_email_suppressions') r")).rows[0].r, null)
      assert.equal((await db.query("SELECT count(*)::int n FROM pg_trigger WHERE tgname = 'trg_aka_agent_capture_email_suppression'")).rows[0].n, 0)
      await insertDetail(100, 'không tồn tại', { to: 'after@x.com' })
      await apply()
      assert.ok(await row(1, 'after@x.com'))
    })
  } finally {
    await db.end().catch(() => {})
    try { run(`${PGBIN}/pg_ctl`, ['-D', `${work}/data`, '-m', 'immediate', 'stop']) } catch {}
    fs.rmSync(work, { recursive: true, force: true })
  }
  console.log(process.exitCode ? 'FAILED' : `OK ${passed} khẳng định`)
}

main().catch(err => { console.error(err); process.exit(1) })
