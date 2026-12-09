// Bài kiểm V740 (Đăng tin BĐS đợt 2) trên PostgreSQL 17 cục bộ: từ chối khi chưa có V738 / thân claim, hạn mức khác bản đã đọc; apply;
// thân claim / hạn mức đúng md5 bộ sinh; hàm công tắc web_post theo tổ chức; hạn mức đăng tin (mặc định 5 / ngày, trần 20) tách khỏi quét
// data; block / mã lỗi / chính sách / autoPost; chạy lại bị từ chối; gỡ trả đúng md5 production rồi apply lại được.
// Nền DB: bản rút gọn của bài kiểm V738 (đọc từ v738-smoke.cjs) + các bảng V740 đọc / ghi; thân claim / hạn mức production đọc 08/12/2026
// (scripts/fixtures/listing-post/v740-live-20261208.json), nạp không kiểm thân như production đã có đủ đối tượng. Không chạy claim thật
// (cần cả DB engine); phần cổng tổ chức trong claim chỉ kiểm bằng md5 + đoạn vá.
// Chạy: LC_ALL=C CHAT_REPO=<akaAgentChatApi> node scripts/listing-post/v740-smoke.cjs
'use strict'
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { startCluster } = require('../fixtures/campaign-outcome-engine/pg-fixture.cjs')
const V = require('../build-v740-sql.cjs')
const W = require('../build-v742-sql.cjs')
const X = require('../build-v743-sql.cjs')
const Y = require('../build-v744-sql.cjs')
const Z = require('../build-v745-sql.cjs')
const A = require('../build-v746-sql.cjs')
const B = require('../build-v747-sql.cjs')
const S = require('./spec-fix-sql.cjs')

const ROOT = path.resolve(__dirname, '../..')
const read = name => fs.readFileSync(path.join(ROOT, 'migrations', `${name}.sql`), 'utf8')
const P1 = read('migration_v738_listing_post_p1'), P2 = read('migration_v738_listing_post_p2')

function v738Base() {
  const src = fs.readFileSync(path.join(__dirname, 'v738-smoke.cjs'), 'utf8')
  const start = src.indexOf('const BASE = `')
  const end = src.indexOf('\n`\n', start)
  if (start < 0 || end < 0) throw new Error('không đọc được nền DB của v738-smoke.cjs')
  return src.slice(start + 'const BASE = `'.length, end)
}

const EXTRA = `
ALTER TABLE public.auto_campaigns ADD COLUMN extra_settings jsonb, ADD COLUMN organization_id bigint;
ALTER TABLE public.auto_accounts ADD COLUMN account_group_id bigint;
CREATE TABLE public.auto_account_groups (id bigint PRIMARY KEY, settings jsonb);
CREATE TABLE public.org_organization_product (organization_id bigint, product_id int, is_deleted boolean, max_sends_per_day int, package_type text,
  expiration_date timestamptz);
CREATE TABLE public.auto_blocks (id bigserial PRIMARY KEY, name text UNIQUE NOT NULL, description text, icon text, category text, kind text, code text,
  config_schema jsonb, output_schema jsonb, default_config jsonb, is_builtin boolean, created_at timestamptz DEFAULT now(), updated_at timestamptz DEFAULT now());
CREATE TABLE public.auto_status (id bigserial PRIMARY KEY, code text, component_type text);
INSERT INTO public.auto_status (code, component_type) VALUES ('campaign_detail_success', 'campaign_detail'), ('campaign_detail_failed', 'campaign_detail');
CREATE TABLE public.auto_error (id bigserial PRIMARY KEY, error_type text, error_name text, error_desc text, error_code text UNIQUE NOT NULL,
  noti_running_process text, noti_campaign text, public_code text, customer_title text, customer_help text, detail_status text,
  counts_toward_limit boolean, counts_toward_bad_target boolean);
INSERT INTO public.auto_error (error_type, error_name, error_code, public_code) VALUES ('engine', 'Trang đòi xác minh', 'err_web_scan_challenge', 'WB01'),
  ('system', 'Kết nối mạng tạm thời gián đoạn', 'err_network_offline', 'NET01');
CREATE TABLE public.auto_outcome_policies (id bigserial PRIMARY KEY, error_code text REFERENCES public.auto_error(error_code), action_code text,
  detail_status_id bigint REFERENCES public.auto_status(id), detail_mode text, log_template text, campaign_note_template text, quota_effect text,
  target_streak_effect text, streak_threshold int, target_effect text, remaining_steps text, lock_action_codes text[], lock_mode text, lock_minutes int,
  run_effect text, pace_mode text, campaign_effect text, account_effect text, login_effect text, description text, source text);
CREATE TABLE public.auto_account_action_status (id bigserial PRIMARY KEY, account_id bigint, action_code text, disabled_error_code text);
-- Chỉ để dịch thân claim khi bật check_function_bodies (biến %ROWTYPE); cột không dùng trong bài này.
CREATE TABLE IF NOT EXISTS public.auto_engine_leases (account_id bigint, lease_token uuid);
CREATE TABLE IF NOT EXISTS public.auto_campaign_input_data (id bigint PRIMARY KEY, campaign_id bigint, status text);
-- Hai hàm số của engine: nguyên văn V495.
CREATE FUNCTION public.aka_agent_engine_number(p_value jsonb) RETURNS numeric
LANGUAGE sql IMMUTABLE SET search_path = '' AS $f$
  SELECT CASE WHEN jsonb_typeof(p_value) = 'number' THEN (p_value #>> '{}')::numeric
              WHEN jsonb_typeof(p_value) = 'string' AND btrim(p_value #>> '{}') ~ '^-?[0-9]+(\\.[0-9]+)?$' THEN btrim(p_value #>> '{}')::numeric
         END
$f$;
CREATE FUNCTION public.aka_agent_engine_positive(p_value jsonb) RETURNS numeric
LANGUAGE sql IMMUTABLE SET search_path = '' AS $f$
  SELECT CASE WHEN floor(public.aka_agent_engine_number(p_value)) > 0 THEN floor(public.aka_agent_engine_number(p_value)) END
$f$;
`

let checks = 0
const eq = (actual, expected, label) => { assert.deepEqual(actual, expected, label); checks++ }
const ok = (value, label) => { assert.ok(value, label); checks++ }
const CLAIM_SIG = 'public.aka_agent_engine_claim_target_v1(jsonb)'
const LIMIT_SIG = 'public.aka_agent_engine_action_limit(bigint,bigint,text)'

async function main() {
  const cluster = startCluster({ port: 55740, label: 'aka-v740-', timeoutMs: 180000 })
  const db = await cluster.connect()
  const one = async (sql, params = []) => (await db.query(sql, params)).rows[0]
  const md5Of = async sig => (await one(`SELECT md5(pg_get_functiondef($1::regprocedure)) AS m`, [sig])).m
  async function rejects(sql, pattern, label) {
    let error = null
    try { await db.query(sql) } catch (e) { error = e }
    await db.query('ROLLBACK').catch(() => undefined)
    ok(error && pattern.test(error.message), `${label}: ${error ? error.message : 'không bị từ chối'}`)
  }
  async function loadLive() {
    await db.query('SET check_function_bodies = off')
    await db.query(V.LIVE.claim)
    await db.query(V.LIVE.limit)
    // Bật lại kiểm thân hàm như production: V740 phải dịch được (lỗi cú pháp PL/pgSQL chỉ lộ ra khi bật).
    await db.query('SET check_function_bodies = on')
  }
  const setting = async value => db.query(`UPDATE public.auto_system_settings SET value = $1 WHERE key = 'web_post.campaigns'`, [value])
  const enabled = async org => (await one('SELECT public.aka_agent_web_post_org_enabled($1) AS v', [org])).v
  const limit = async (campaign, code) => (await one(`SELECT public.aka_agent_engine_action_limit($1, 501, $2) AS v`, [campaign, code])).v
  try {
    await db.query(v738Base())
    await db.query(EXTRA)
    await loadLive()

    // 1. Từ chối trước khi đủ điều kiện
    await rejects(V.SQL, /chưa apply V738/, 'chưa có V738')
    await db.query(P1)
    await db.query(P2)
    eq(await md5Of(CLAIM_SIG), V.LIVE_MD5.claim, 'DB thử nạp đúng thân claim production')
    eq(await md5Of(LIMIT_SIG), V.LIVE_MD5.limit, 'DB thử nạp đúng thân hạn mức production')
    await db.query(V.LIVE.limit.replace('DECLARE', '-- khác\nDECLARE'))
    await rejects(V.SQL, /thân hạn mức khác bản đã đọc/, 'hạn mức đã bị migration khác thay')
    await db.query(V.LIVE.limit)
    await db.query(`UPDATE public.auto_error SET error_code = 'err_web_scan_challenge_x' WHERE error_code = 'err_web_scan_challenge'`)
    await rejects(V.SQL, /thiếu mã WB01/, 'chưa có V618')
    await db.query(`UPDATE public.auto_error SET error_code = 'err_web_scan_challenge' WHERE error_code = 'err_web_scan_challenge_x'`)
    await db.query(`UPDATE public.auto_error SET error_code = 'err_network_offline_x' WHERE error_code = 'err_network_offline'`)
    await rejects(V.SQL, /thiếu mã NET01/, 'thiếu NET01')
    await db.query(`UPDATE public.auto_error SET error_code = 'err_network_offline' WHERE error_code = 'err_network_offline_x'`)

    // 2. Apply
    await db.query(V.SQL)
    eq(await md5Of(CLAIM_SIG), V.NEXT_MD5.claim, 'claim sau V740')
    eq(await md5Of(LIMIT_SIG), V.NEXT_MD5.limit, 'hạn mức sau V740')
    const claimDef = (await one(`SELECT pg_get_functiondef($1::regprocedure) AS d`, [CLAIM_SIG])).d
    ok(/c\.action_id LIKE 'web\\_post\\_%'/.test(claimDef) && /aka_agent_web_post_org_enabled/.test(claimDef), 'claim gọi cổng web_post cho chiến dịch đăng tin')
    ok(/aka_agent_web_scan_org_enabled/.test(claimDef), 'claim vẫn gọi cổng web_scan cho quét data')
    eq((await db.query(`SELECT name, md5(code) AS m FROM public.auto_blocks WHERE name LIKE '[engine] web\\_post\\_%' ORDER BY name`)).rows,
      V.BLOCKS.map(b => ({ name: b.name, m: b.md5 })).sort((a, b) => a.name.localeCompare(b.name)), 'block + md5 code')
    eq((await db.query(`SELECT error_code, public_code FROM public.auto_error WHERE error_code LIKE 'err\\_web\\_post\\_%' ORDER BY public_code`)).rows,
      V.ERRORS.map(e => ({ error_code: e.code, public_code: e.publicCode })).sort((a, b) => a.public_code.localeCompare(b.public_code)), 'mã lỗi WP01–WP10')
    const policies = (await db.query(`SELECT error_code, action_code, target_effect, campaign_effect, lock_action_codes, lock_mode, lock_minutes, detail_status_id IS NOT NULL AS writes
      FROM public.auto_outcome_policies WHERE source = 'v740' ORDER BY error_code, action_code NULLS LAST`)).rows
    eq(policies.length, 26, '26 chính sách (6 trang: WP01 / NET01 / WP10 mỗi trang, WP09 Alonhadat)')
    const net = policies.filter(p => p.error_code === 'err_network_offline')
    eq(net.map(p => [p.action_code, p.lock_action_codes, p.lock_minutes, p.target_effect, p.campaign_effect]),
      ['web_post_alonhadat', 'web_post_batdongsan', 'web_post_cafeland', 'web_post_guland', 'web_post_muaban', 'web_post_nhatot'].map(a => [a, [a], 5, 'requeue', 'pause']),
      'NET01: khoá riêng thao tác đăng tin 5 phút, tin giữ lại')
    eq((await db.query(`SELECT target_streak_effect, streak_threshold FROM public.auto_outcome_policies WHERE source = 'v740' AND error_code = 'err_network_offline'`)).rows,
      [1, 2, 3, 4, 5, 6].map(() => ({ target_streak_effect: 'increment', streak_threshold: 4 })), 'NET01: 4 lần liền thì tạm dừng')
    const wp01 = policies.filter(p => p.error_code === 'err_web_post_login_required')
    eq(wp01.map(p => [p.action_code, p.lock_action_codes, p.lock_minutes, p.target_effect, p.campaign_effect]),
      ['web_post_alonhadat', 'web_post_batdongsan', 'web_post_cafeland', 'web_post_guland', 'web_post_muaban', 'web_post_nhatot'].map(a => [a, [a], 30, 'requeue', 'none']),
      'WP01: khoá riêng thao tác đăng tin của trang 30 phút, tin giữ lại')
    eq(policies.filter(p => p.error_code === 'err_web_post_captcha').map(p => [p.action_code, p.lock_action_codes, p.lock_mode, p.lock_minutes, p.target_effect, p.campaign_effect]),
      [['web_post_alonhadat', ['web_post_alonhadat'], 'fixed_minutes', 30, 'requeue', 'none']], 'WP09: chỉ Alonhadat, khoá 30 phút, tin giữ lại')
    eq(policies.filter(p => p.error_code === 'err_web_post_site_quota').map(p => [p.action_code, p.lock_mode, p.lock_minutes, p.target_effect, p.campaign_effect]),
      ['web_post_alonhadat', 'web_post_batdongsan', 'web_post_cafeland', 'web_post_guland', 'web_post_muaban', 'web_post_nhatot'].map(a => [a, 'end_of_day', null, 'requeue', 'none']), 'WP10: khoá tới hết ngày, tin giữ lại')
    const by = code => policies.find(p => p.error_code === code)
    eq([by('err_web_post_site_rejected').target_effect, by('err_web_post_site_rejected').writes, by('err_web_post_site_rejected').campaign_effect],
      ['complete', true, 'none'], 'WP04: ghi thất bại, không gửi lại, chiến dịch chạy tiếp')
    eq([by('err_web_post_payment_step').target_effect, by('err_web_post_payment_step').campaign_effect], ['complete', 'pause'], 'WP07: đóng tin, tạm dừng')
    for (const code of ['err_web_post_balance', 'err_web_post_fee_over_max', 'err_web_post_layout_changed', 'err_web_post_listing_invalid', 'err_web_post_photos']) {
      eq([by(code).target_effect, by(code).campaign_effect, by(code).writes], ['requeue', 'pause', false], `${code}: tin giữ lại, tạm dừng`)
    }
    const s = JSON.parse((await one(`SELECT value FROM public.auto_system_settings WHERE key = 'web_post.campaigns'`)).value)
    eq(s.autoPost, true, 'autoPost bật')
    eq(s.organizationIds, [1], 'giữ danh sách tổ chức của V738')
    const grants = (await db.query(`SELECT r FROM unnest(ARRAY['anon','authenticated','service_role','aka_agent_desktop','aka_agent_chat_api']) r
      WHERE has_function_privilege(r, 'public.aka_agent_web_post_org_enabled(bigint)', 'EXECUTE')`)).rows
    eq(grants, [], 'không vai trò nào gọi thẳng hàm công tắc')
    await rejects(V.SQL, /hàm công tắc đã có/, 'chạy lại')
    await db.query(`INSERT INTO supabase_migrations.schema_migrations VALUES ('20261208000000', $1, ARRAY['x'])`, [V.NAME])
    await rejects(V.SQL, /đã có trong sổ migration/, 'chạy lại khi sổ đã có')
    await db.query(`DELETE FROM supabase_migrations.schema_migrations WHERE name = $1`, [V.NAME])

    // 3. Công tắc theo tổ chức
    const cases = [
      ['{"organizationIds":[1],"autoPost":true}', [true, false]],
      ['{"organizationIds":["2"]}', [false, true]],
      ['{"mode":"all"}', [true, true]],
      ['{"mode":"off","organizationIds":[]}', [false, false]],
      ['không phải json', [false, false]],
      ['[1,2]', [false, false]]
    ]
    for (const [value, expected] of cases) {
      await setting(value)
      eq([await enabled(1), await enabled(2)], expected, `công tắc ${value}`)
    }
    eq(await enabled(null), false, 'không có tổ chức')
    await db.query(`UPDATE public.auto_system_settings SET is_active = false WHERE key = 'web_post.campaigns'`)
    await setting('{"mode":"all"}')
    eq(await enabled(1), false, 'dòng công tắc tắt')
    await db.query(`UPDATE public.auto_system_settings SET is_active = true WHERE key = 'web_post.campaigns'`)

    // 4. Hạn mức đăng tin tách khỏi quét data
    await db.query(`INSERT INTO public.auto_accounts (id, name, flatform_type, staff_id, organization_id) VALUES (501, 'Website 1', 'web', 11, 1)`)
    await db.query(`INSERT INTO public.auto_campaigns (id, action_id, organization_id, extra_settings) VALUES
      (601, 'web_post_batdongsan', 1, '{}'), (602, 'web_post_batdongsan', 1, '{"actionLimits":{"dailyLimit":50,"rateLimitCount":40}}'),
      (603, 'web_post_nhatot', 1, '{"actionLimits":{"byActionCode":{"web_post_nhatot":{"dailyLimit":3}}}}'),
      (604, 'web_scan_nhatot', 1, '{}')`)
    await setting('{"organizationIds":[1],"limits":{"defaultDaily":5,"maxDaily":20,"minSleepSeconds":60},"autoPost":true}')
    eq(await limit(601, 'web_post_batdongsan'), { daily: 5, windowCount: 5, windowMinutes: 60 }, 'đăng tin: mặc định 5 / ngày, giờ = ngày')
    eq(await limit(602, 'web_post_batdongsan'), { daily: 20, windowCount: 20, windowMinutes: 60 }, 'đăng tin: khách đặt 50 thì về trần 20')
    eq(await limit(603, 'web_post_nhatot'), { daily: 3, windowCount: 3, windowMinutes: 60 }, 'đăng tin: đặt riêng theo thao tác')
    eq(await limit(604, 'web_scan_nhatot'), { daily: 100, windowCount: 100, windowMinutes: 60 }, 'quét data vẫn theo web_scan (mặc định 100)')
    await setting('{"organizationIds":[1]}')
    eq(await limit(601, 'web_post_batdongsan'), { daily: 5, windowCount: 5, windowMinutes: 60 }, 'công tắc thiếu limits: mặc định 5')
    await setting('{"organizationIds":[1],"limits":{"defaultDaily":2,"maxDaily":8}}')
    eq(await limit(601, 'web_post_batdongsan'), { daily: 2, windowCount: 2, windowMinutes: 60 }, 'mặc định đổi theo công tắc')
    eq(await limit(602, 'web_post_batdongsan'), { daily: 8, windowCount: 8, windowMinutes: 60 }, 'trần đổi theo công tắc')

    // 5. Gỡ rồi apply lại
    await db.query(`INSERT INTO public.auto_account_action_status (account_id, action_code, disabled_error_code) VALUES (501, 'web_post_batdongsan', 'err_web_post_login_required'),
      (502, 'web_post_nhatot', 'err_network_offline'), (503, 'zalo_message_friend', 'err_network_offline')`)
    await db.query(V.ROLLBACK_SQL)
    eq(await md5Of(CLAIM_SIG), V.LIVE_MD5.claim, 'gỡ: claim về bản production')
    eq(await md5Of(LIMIT_SIG), V.LIVE_MD5.limit, 'gỡ: hạn mức về bản production')
    eq((await one(`SELECT
      (SELECT count(*) FROM public.auto_blocks WHERE name LIKE '[engine] web\\_post\\_%')::int AS blocks,
      (SELECT count(*) FROM public.auto_error WHERE error_code LIKE 'err\\_web\\_post\\_%')::int AS errors,
      (SELECT count(*) FROM public.auto_outcome_policies WHERE source = 'v740')::int AS policies,
      (SELECT count(*) FROM public.auto_account_action_status WHERE disabled_error_code LIKE 'err\\_web\\_post\\_%')::int AS locks,
      to_regprocedure('public.aka_agent_web_post_org_enabled(bigint)') IS NULL AS dropped,
      (SELECT value::jsonb ? 'autoPost' FROM public.auto_system_settings WHERE key = 'web_post.campaigns') AS auto_post`)),
      { blocks: 0, errors: 0, policies: 0, locks: 0, dropped: true, auto_post: false }, 'gỡ sạch')
    eq((await db.query(`SELECT account_id, action_code FROM public.auto_account_action_status WHERE disabled_error_code = 'err_network_offline' ORDER BY account_id`)).rows
      .map(r => [Number(r.account_id), r.action_code]), [[503, 'zalo_message_friend']], 'gỡ: bỏ khoá NET01 của đăng tin, giữ khoá của thao tác khác')
    await rejects(V.ROLLBACK_SQL, /không phải bản V740/, 'gỡ hai lần')
    await db.query(V.SQL)
    eq(await md5Of(CLAIM_SIG), V.NEXT_MD5.claim, 'apply lại sau khi gỡ')

    // 6. V742 (sửa code block sau khi thử bằng app thật): dựng trên đúng file V740 đã apply (code block bản cũ), apply / chạy lại / gỡ.
    const blockMd5 = async () => Object.fromEntries((await db.query(`SELECT name, md5(code) AS m FROM public.auto_blocks WHERE name LIKE '[engine] web\\_post\\_%'`)).rows
      .map(r => [r.name, r.m]))
    await db.query(V.ROLLBACK_SQL)
    await db.query(read('migration_v740_listing_post_runner'))
    eq(await blockMd5(), W.APPLIED, 'file V740: code block đúng md5 đã apply')
    await db.query(W.SQL)
    const after = await blockMd5()
    for (const block of W.CHANGED) eq(after[block.name], block.to, `V742: ${block.name} sang code mới`)
    for (const [name, m] of Object.entries(W.APPLIED)) if (!W.CHANGED.some(b => b.name === name)) eq(after[name], m, `V742: ${name} giữ nguyên`)
    eq(after, W.AFTER, 'V742: code block đúng bản đã apply')
    await rejects(W.SQL, /khác bản V740 đã đọc/, 'V742 chạy lại')
    await db.query(W.ROLLBACK_SQL)
    eq(await blockMd5(), W.APPLIED, 'gỡ V742: code block về bản V740')
    await rejects(W.ROLLBACK_SQL, /khác bản V742/, 'gỡ V742 hai lần')
    await db.query(W.SQL)
    eq(await blockMd5(), W.AFTER, 'apply V742 lại sau khi gỡ')

    // 7. V743 (Cafeland: ô bắt buộc riêng của tin cho thuê) trên V740 + V742: apply / chạy lại / gỡ.
    eq(X.APPLIED, W.AFTER, 'V743 dựng trên code đang chạy V740 + V742')
    await db.query(X.SQL)
    const after743 = await blockMd5()
    for (const block of X.CHANGED) eq(after743[block.name], block.to, `V743: ${block.name} sang code mới`)
    for (const [name, m] of Object.entries(X.APPLIED)) if (!X.CHANGED.some(b => b.name === name)) eq(after743[name], m, `V743: ${name} giữ nguyên`)
    eq(after743, X.AFTER, 'V743: code block đúng bản đã apply')
    await rejects(X.SQL, /khác bản đang chạy/, 'V743 chạy lại')
    await db.query(X.ROLLBACK_SQL)
    eq(await blockMd5(), W.AFTER, 'gỡ V743: code block về bản V740 + V742')
    await rejects(X.ROLLBACK_SQL, /khác bản V743/, 'gỡ V743 hai lần')
    await db.query(X.SQL)
    eq(await blockMd5(), X.AFTER, 'apply V743 lại sau khi gỡ')

    // 8. V744 (bộ trường Cafeland trong DB theo bản trong code): trên bộ trường V738 gieo, apply / chạy lại / gỡ.
    const specsNow = async () => Object.fromEntries((await db.query(`SELECT site, spec FROM private.auto_listing_site_specs`)).rows.map(r => [r.site, r.spec]))
    const canonAll = specs => Object.fromEntries(Object.entries(specs).map(([site, spec]) => [site, S.canon(spec)]))
    eq(canonAll(await specsNow()), canonAll(S.seededSpecs()), 'bộ trường trong DB = bản V738 gieo')
    await db.query(Y.SQL)
    eq(canonAll(await specsNow()), canonAll(S.appliedSpecs()), 'V744: bộ trường mọi trang = bản đã apply (V738 gieo + V744)')
    eq(Y.changed.map(item => item.site), ['cafeland'], 'V744 chỉ đổi Cafeland')
    await rejects(Y.SQL, /khác bản đang chạy/, 'V744 chạy lại')
    await db.query(Y.ROLLBACK_SQL)
    eq(canonAll(await specsNow()), canonAll(S.seededSpecs()), 'gỡ V744: bộ trường về bản V738 gieo')
    await rejects(Y.ROLLBACK_SQL, /khác bản V744/, 'gỡ V744 hai lần')
    await db.query(Y.SQL)
    eq(canonAll(await specsNow()), canonAll(S.appliedSpecs()), 'apply V744 lại sau khi gỡ')

    // 9. V745 (Cafeland: nhóm ảnh theo tên, hộp địa chỉ đứng "Đang tải") trên V740 + V742 + V743: apply / chạy lại / gỡ.
    eq(Z.APPLIED, X.AFTER, 'V745 dựng trên code đang chạy V740 + V742 + V743')
    await db.query(Z.SQL)
    eq(await blockMd5(), Z.AFTER, 'V745: code block đúng bản đã apply')
    eq(Z.CHANGED.map(b => b.name), ['[engine] web_post_cafeland_fill'], 'V745 chỉ đổi block điền Cafeland')
    await rejects(Z.SQL, /khác bản đang chạy/, 'V745 chạy lại')
    await db.query(Z.ROLLBACK_SQL)
    eq(await blockMd5(), X.AFTER, 'gỡ V745: code block về bản V740 + V742 + V743')
    await rejects(Z.ROLLBACK_SQL, /khác bản V745/, 'gỡ V745 hai lần')
    await db.query(Z.SQL)
    eq(await blockMd5(), Z.AFTER, 'apply V745 lại sau khi gỡ')

    // 10. V746 (bước kiểm lúc soạn tin: Cafeland tin trùng, Mua Bán / Alonhadat hết lượt; Batdongsan chờ ô số ngày) trên V740 + V742 + V743 + V745.
    eq(A.APPLIED, Z.AFTER, 'V746 dựng trên code đang chạy V740 + V742 + V743 + V745')
    await db.query(A.SQL)
    eq(await blockMd5(), A.AFTER, 'V746: code block đúng bản sinh')
    eq(A.AFTER, Object.fromEntries(V.BLOCKS.map(b => [b.name, b.md5])), 'code block sau V746 = bộ sinh hiện tại (không còn sửa nào chưa có migration)')
    eq(A.CHANGED.map(b => b.name).sort(), ['[engine] web_post_alonhadat_precheck', '[engine] web_post_batdongsan_config', '[engine] web_post_cafeland_precheck',
      '[engine] web_post_muaban_precheck'], 'V746 đổi đúng 4 block')
    await rejects(A.SQL, /khác bản đang chạy/, 'V746 chạy lại')
    await db.query(A.ROLLBACK_SQL)
    eq(await blockMd5(), Z.AFTER, 'gỡ V746: code block về bản V740 + V742 + V743 + V745')
    await rejects(A.ROLLBACK_SQL, /khác bản V746/, 'gỡ V746 hai lần')
    await db.query(A.SQL)
    eq(await blockMd5(), A.AFTER, 'apply V746 lại sau khi gỡ')

    // 11. V747 (bộ trường Guland: tiêu đề không link, "Thời gian đã xây" số nguyên 1–50) trên bộ trường đang chạy (V738 gieo + V744).
    eq(canonAll(await specsNow()), canonAll(S.appliedSpecs()), 'trước V747: bộ trường = bản đang chạy')
    await db.query(B.SQL)
    const afterV747 = await specsNow()
    eq(canonAll(afterV747), canonAll(S.codeSpecs()), 'V747: bộ trường mọi trang = bản trong code (không còn sửa nào chưa có migration)')
    eq(B.changed.map(item => item.site), ['guland'], 'V747 chỉ đổi Guland')
    await rejects(B.SQL, /khác bản đang chạy/, 'V747 chạy lại')
    await db.query(B.ROLLBACK_SQL)
    eq(canonAll(await specsNow()), canonAll(S.appliedSpecs()), 'gỡ V747: bộ trường về bản đang chạy')
    await rejects(B.ROLLBACK_SQL, /khác bản V747/, 'gỡ V747 hai lần')
    await db.query(B.SQL)
    eq(canonAll(await specsNow()), canonAll(afterV747), 'apply V747 lại sau khi gỡ')
    console.log(`listing-post v740: ${checks} kiểm tra đạt`)
  } finally {
    await db.end().catch(() => undefined)
    cluster.stop()
  }
}

main().catch(error => { console.error(error); process.exit(1) })
