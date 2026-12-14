// PostgreSQL cục bộ cho các bài kiểm sắp xếp danh sách chiến dịch (V785): khởi động cụm tạm, chạy SQL qua psql, dừng và dọn.
// Dùng chung cho scripts/campaign-list-sort-v785-smoke.cjs và scripts/run-campaign-list-sort-db-ui-smoke.cjs.
// Không kết nối production. Đặt AKA_TEST_PG_BIN nếu PostgreSQL không ở các thư mục quen thuộc.
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { spawnSync } = require('node:child_process')

/** Bảng / hàm tối thiểu mà hàm `aka_agent_desktop_campaign_page` (bản production 14/12 và V785) đọc. */
const SCHEMA = `
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role; CREATE ROLE aka_agent_desktop;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT EXECUTE ON FUNCTIONS TO anon,authenticated,service_role;
CREATE SCHEMA private; CREATE SCHEMA auth;
CREATE FUNCTION auth.jwt() RETURNS jsonb LANGUAGE sql STABLE AS $$ SELECT coalesce(nullif(current_setting('request.jwt.claims',true),'')::jsonb,'{}') $$;
CREATE TABLE org_organization(id bigint PRIMARY KEY);
CREATE TABLE org_staff(id bigint PRIMARY KEY,organization_id bigint,username text,password text,is_active boolean DEFAULT true);
CREATE TABLE auto_campaign_actions(id text PRIMARY KEY,name text,flatform_type text,is_active boolean DEFAULT true,is_delete boolean DEFAULT false);
CREATE TABLE auto_accounts(id bigint PRIMARY KEY,staff_id bigint,organization_id bigint,name text,flatform_type text,
  is_zalo_show_web boolean DEFAULT false,is_zalo_server boolean DEFAULT false,is_delete boolean DEFAULT false);
CREATE TABLE auto_campaigns(id bigint PRIMARY KEY,staff_id bigint,organization_id bigint,account_id bigint,secondary_account_id bigint,
  action_id text,name text NOT NULL,status text DEFAULT 'chờ xử lý',is_delete boolean DEFAULT false,schedule timestamptz,
  last_run_at timestamptz,created_at timestamptz DEFAULT now(),updated_at timestamptz DEFAULT now());
CREATE INDEX auto_campaigns_staff_id_idx ON auto_campaigns(staff_id);
CREATE INDEX idx_auto_campaigns_last_run_at ON auto_campaigns(staff_id,last_run_at) WHERE is_delete=false;
CREATE FUNCTION public.aka_agent_desktop_campaign_config_version(c public.auto_campaigns) RETURNS text LANGUAGE sql STABLE AS $$ SELECT md5(c.id::text) $$;
CREATE FUNCTION private.aka_agent_campaign_visibility_snapshot(bigint,bigint) RETURNS jsonb LANGUAGE sql STABLE
  AS $$ SELECT '{"hiddenActionIds":["email_send"],"revision":3}'::jsonb $$;
CREATE OR REPLACE FUNCTION public.auto_assert_automation_identity(p_staff_id bigint, p_organization_id bigint, p_auth_username text, p_auth_password text)
 RETURNS void LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'pg_catalog', 'public' AS $function$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.org_staff s WHERE s.id=p_staff_id AND s.organization_id=p_organization_id AND s.is_active
    AND s.username=p_auth_username AND s.password=p_auth_password) THEN RAISE EXCEPTION 'automation_auth_invalid'; END IF;
END $function$;
GRANT USAGE ON SCHEMA public, private, auth TO aka_agent_desktop, service_role;
INSERT INTO org_organization VALUES (1);
INSERT INTO org_staff VALUES (11,1,'a','pw',true),(12,1,'b','pw',true),(13,1,'c','pw',true);
INSERT INTO auto_campaign_actions(id,name,flatform_type) VALUES ('facebook_group_post','Đăng nhóm','facebook'),('facebook_page_post','Đăng fanpage','facebook'),
  ('zalo_message_phone','Nhắn SĐT','zalo'),('zalo_message_friend','Nhắn bạn bè','zalo'),('sms_send','SMS','sms'),('email_send','Email','email');
`

const lit = s => `'${String(s).replace(/'/g, "''")}'`

/**
 * Khởi động một cụm PostgreSQL tạm (16 hoặc 17). Trả `sql(text, { fail })` chạy qua psql (ON_ERROR_STOP) và `stop()`.
 * Tiến trình tự dừng cụm khi thoát; quá `timeoutMs` thì dừng và thoát mã 2.
 */
function startPg({ label = 'aka-v785', timeoutMs = 300000, keep = process.argv.includes('--keep') } = {}) {
  const bin = process.env.AKA_TEST_PG_BIN || ['/usr/lib/postgresql/17/bin', '/usr/lib/postgresql/16/bin', '/opt/homebrew/opt/postgresql@17/bin', '/opt/homebrew/opt/postgresql@16/bin']
    .find(dir => fs.existsSync(path.join(dir, 'initdb')))
  if (!bin) throw new Error('Không thấy PostgreSQL (đặt AKA_TEST_PG_BIN)')
  const port = 55000 + Math.floor(Math.random() * 900)
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), `${label}-`))
  const env = { ...process.env, LC_ALL: 'C', LANG: 'C' }
  const asRoot = typeof process.getuid === 'function' && process.getuid() === 0
  if (asRoot) fs.chmodSync(temp, 0o777)
  const quote = a => `'${String(a).replace(/'/g, `'\\''`)}'`
  const pgRun = (cmd, args) => {
    const r = asRoot
      ? spawnSync('su', ['postgres', '-s', '/bin/sh', '-c', [path.join(bin, cmd), ...args].map(quote).join(' ')], { encoding: 'utf8', env })
      : spawnSync(path.join(bin, cmd), args, { encoding: 'utf8', env })
    if (r.status !== 0) throw new Error(r.stderr || r.stdout)
    return r.stdout
  }
  let started = false
  const stop = () => {
    if (!started) return
    started = false
    try { pgRun('pg_ctl', ['-D', path.join(temp, 'db'), '-m', 'immediate', '-w', 'stop']) } catch { /* đã dừng */ }
    if (!keep) fs.rmSync(temp, { recursive: true, force: true })
  }
  process.on('exit', stop)
  const watchdog = setTimeout(() => { console.error('TIMEOUT'); stop(); process.exit(2) }, timeoutMs)
  watchdog.unref()

  const sql = (text, { fail = false } = {}) => {
    const r = spawnSync(path.join(bin, 'psql'), ['-X', '-h', temp, '-p', String(port), '-U', 'postgres', '-d', 'postgres', '-v', 'ON_ERROR_STOP=1', '-Atq'],
      { input: text, encoding: 'utf8', env, maxBuffer: 256 * 1024 * 1024 })
    if (fail) { assert.notEqual(r.status, 0, 'lệnh phải lỗi'); return r.stderr }
    if (r.status !== 0) throw new Error(r.stderr)
    return r.stdout.replace(/\n$/, '')
  }

  pgRun('initdb', ['-D', path.join(temp, 'db'), '-A', 'trust', '-U', 'postgres', '--encoding=UTF8', '--locale=C'])
  pgRun('pg_ctl', ['-D', path.join(temp, 'db'), '-l', path.join(temp, 'pg.log'), '-o', `-h '' -k ${temp} -p ${port} -c timezone=UTC`, '-w', 'start'])
  started = true
  return { sql, stop, temp, port, bin }
}

module.exports = { SCHEMA, startPg, lit }
