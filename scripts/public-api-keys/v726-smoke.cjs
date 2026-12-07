// Bài kiểm V726 (khoá API riêng cho Public API akaAgent) trên PostgreSQL 17 dùng một lần.
// Cách chạy: CHAT_REPO=<akaAgentChatApi> LC_ALL=C node scripts/public-api-keys/v726-smoke.cjs
// Không nối production. Schema tối thiểu: org_organization, org_staff, auto_system_settings (V72) + các role của Supabase.
'use strict'
const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')
const assert = require('node:assert/strict')
const { startCluster } = require('../fixtures/campaign-outcome-engine/pg-fixture.cjs')

const ROOT = path.resolve(__dirname, '../..')
const MIGRATION = fs.readFileSync(path.join(ROOT, 'migrations/migration_v726_public_api_tokens.sql'), 'utf8')
const ROLLBACK = fs.readFileSync(path.join(ROOT, 'migrations/rollback_v726_public_api_tokens.sql'), 'utf8')
const SETTINGS = fs.readFileSync(path.join(ROOT, 'migrations/migration_v72_auto_system_settings.sql'), 'utf8')

let passed = 0
async function check(name, fn) {
  await fn()
  passed += 1
  console.log(`PASS ${name}`)
}

async function expectError(promise, pattern) {
  await assert.rejects(promise, error => {
    assert.match(String(error.message), pattern)
    return true
  })
}

function newToken() {
  const selector = crypto.randomBytes(9).toString('base64url')
  const secret = crypto.randomBytes(32).toString('base64url')
  const raw = `akaagent_org_${selector}.${secret}`
  return { selector, raw, hash: crypto.createHash('sha256').update(raw).digest('hex') }
}

async function main() {
  const port = 55000 + Math.floor(Math.random() * 3000)
  const cluster = startCluster({ port, label: 'aka-v726-' })
  const db = await cluster.connect()
  const rpc = async (sql, params = []) => (await db.query(sql, params)).rows[0]
  const admin = (staffId, organizationId, action, payload = {}) =>
    rpc('SELECT public.aka_agent_control_public_api_tokens($1, $2, $3, $4::jsonb) AS r',
      [staffId, organizationId, action, JSON.stringify(payload)]).then(row => row.r)
  const authenticate = (token, kind, read = 3, write = 2) =>
    rpc('SELECT public.aka_agent_public_api_authenticate($1, $2, $3, $4, $5) AS r',
      [token.selector, token.hash, kind, read, write]).then(row => row.r)
  const consumeRows = (tokenId, rows, perHour) =>
    rpc('SELECT public.aka_agent_public_api_consume_rows($1, $2, $3) AS r', [tokenId, rows, perHour]).then(row => row.r)
  try {
    await db.query(`
      DO $roles$ BEGIN
        CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
        CREATE ROLE aka_agent_desktop; CREATE ROLE aka_agent_chat_api;
      EXCEPTION WHEN duplicate_object THEN NULL; END $roles$;
      CREATE TABLE public.org_organization (id bigint PRIMARY KEY, name text, staff_admin_id bigint);
      CREATE TABLE public.org_staff (
        id bigint PRIMARY KEY, organization_id bigint NOT NULL, username text, is_admin boolean,
        is_active boolean NOT NULL DEFAULT true, deleted_at timestamptz
      );
      INSERT INTO public.org_organization (id, name, staff_admin_id) VALUES (1, 'Tổ chức 1', 12), (2, 'Tổ chức 2', NULL);
      INSERT INTO public.org_staff (id, organization_id, username, is_admin, is_active, deleted_at) VALUES
        (11, 1, 'quantri', true, true, NULL),
        (12, 1, 'chu', false, true, NULL),
        (13, 1, 'nhanvien', false, true, NULL),
        (14, 1, 'quantri_khoa', true, false, NULL),
        (15, 1, 'quantri_xoa', true, true, now()),
        (21, 2, 'quantri2', true, true, NULL);
    `)
    await db.query(SETTINGS)
    await db.query(MIGRATION)

    await check('chạy lại V726 bị từ chối (đối tượng đã có)', async () => {
      await expectError(db.query(MIGRATION), /đối tượng đích đã tồn tại/)
      // Lỗi xảy ra sau BEGIN của chính migration: kết thúc giao dịch hỏng.
      await db.query('ROLLBACK')
    })

    await check('mặc định: hai dòng cài đặt, hai bảng bật RLS, anon / authenticated / Desktop / Chat không có quyền', async () => {
      const settings = (await db.query(`SELECT key, value FROM public.auto_system_settings WHERE key LIKE 'public_api.%' ORDER BY key`)).rows
      assert.deepEqual(settings, [
        { key: 'public_api.legacy_username_organizations', value: '[]' },
        { key: 'public_api.limits', value: '{"orgReadPerMinute":300,"orgWritePerMinute":120,"orgRowsPerHour":100000,"invalidTokenPerIpPerMinute":20}' }
      ])
      const grants = await rpc(`
        SELECT
          has_table_privilege('anon', 'public.auto_public_api_tokens', 'SELECT') AS anon_table,
          has_table_privilege('aka_agent_desktop', 'public.auto_public_api_tokens', 'SELECT') AS desktop_table,
          has_table_privilege('anon', 'public.auto_public_api_organization_usage', 'SELECT') AS anon_usage,
          has_table_privilege('aka_agent_chat_api', 'public.auto_public_api_organization_usage', 'UPDATE') AS chat_usage,
          has_function_privilege('anon', 'public.aka_agent_public_api_authenticate(text,text,text,integer,integer)', 'EXECUTE') AS anon_auth,
          has_function_privilege('authenticated', 'public.aka_agent_control_public_api_tokens(bigint,bigint,text,jsonb)', 'EXECUTE') AS auth_admin,
          has_function_privilege('aka_agent_chat_api', 'public.aka_agent_public_api_consume_rows(bigint,integer,integer)', 'EXECUTE') AS chat_rows,
          has_function_privilege('service_role', 'public.aka_agent_public_api_authenticate(text,text,text,integer,integer)', 'EXECUTE') AS service_auth,
          has_function_privilege('service_role', 'public.aka_agent_control_public_api_tokens(bigint,bigint,text,jsonb)', 'EXECUTE') AS service_admin,
          (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.auto_public_api_tokens'::regclass) AS rls,
          (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.auto_public_api_organization_usage'::regclass) AS rls_usage
      `)
      assert.deepEqual(grants, {
        anon_table: false, desktop_table: false, anon_usage: false, chat_usage: false, anon_auth: false, auth_admin: false,
        chat_rows: false, service_auth: true, service_admin: true, rls: true, rls_usage: true
      })
    })

    await check('chỉ quản trị viên tổ chức đang hoạt động quản lý khoá (is_admin hoặc staff_admin_id)', async () => {
      assert.deepEqual(await admin(11, 1, 'list'), { tokens: [] })
      assert.deepEqual(await admin(12, 1, 'list'), { tokens: [] })
      for (const [staffId, organizationId] of [[13, 1], [14, 1], [15, 1], [11, 2], [21, 1], [999, 1], [0, 1]]) {
        await expectError(admin(staffId, organizationId, 'list'), /public_api_token_admin_required/)
      }
    })

    const first = newToken()
    let firstId
    // Khoá thứ hai còn hiệu lực của tổ chức 1 (giữ chuỗi khoá) để kiểm hạn mức dùng chung.
    let spare
    await check('tạo khoá: lưu băm và prefix, không có chuỗi khoá; kiểm dữ liệu vào', async () => {
      const created = await admin(11, 1, 'create', { selector: first.selector, tokenHash: first.hash, name: '  CRM chính  ' })
      assert.equal(created.token.name, 'CRM chính')
      assert.equal(created.token.prefix, `akaagent_org_${first.selector}.`)
      assert.equal(created.token.active, true)
      assert.equal(created.token.expiresAt, null)
      firstId = created.token.tokenId
      const stored = await rpc('SELECT encode(token_hash, $1) AS hash, created_by_staff_id::int AS by FROM public.auto_public_api_tokens WHERE public_id = $2', ['hex', firstId])
      assert.deepEqual(stored, { hash: first.hash, by: 11 })
      const valid = newToken()
      for (const payload of [
        { selector: 'short', tokenHash: valid.hash, name: 'x' },
        { selector: valid.selector, tokenHash: 'abc', name: 'x' },
        { selector: valid.selector, tokenHash: valid.hash, name: '   ' },
        { selector: valid.selector, tokenHash: valid.hash, name: 'x'.repeat(101) },
        { selector: valid.selector, tokenHash: valid.hash, name: 'x', expiresAt: '2000-01-01T00:00:00Z' },
        { selector: valid.selector, tokenHash: valid.hash, name: 'x', expiresAt: new Date(Date.now() + 400 * 86400000).toISOString() },
        { selector: valid.selector, tokenHash: valid.hash, name: 'x', expiresAt: 'khong-phai-ngay' }
      ]) {
        await expectError(admin(11, 1, 'create', payload), /public_api_token_invalid_payload/)
      }
      await expectError(admin(11, 1, 'create', { selector: first.selector, tokenHash: valid.hash, name: 'trùng' }),
        /public_api_token_selector_conflict/)
      await expectError(admin(11, 1, 'xoa'), /public_api_token_invalid_action/)
    })

    await check('tối đa 20 khoá đang dùng mỗi tổ chức; khoá đã thu hồi / hết hạn không tính', async () => {
      const tokens = []
      for (let index = 0; index < 19; index++) {
        const token = newToken()
        tokens.push((await admin(11, 1, 'create', { selector: token.selector, tokenHash: token.hash, name: `Khoá ${index}` })).token.tokenId)
      }
      const extra = newToken()
      await expectError(admin(11, 1, 'create', { selector: extra.selector, tokenHash: extra.hash, name: 'Thứ 21' }),
        /public_api_token_limit_reached/)
      assert.deepEqual(await admin(11, 1, 'revoke', { tokenId: tokens[0] }), { revoked: true })
      // Thu hồi lần hai: không lỗi.
      assert.deepEqual(await admin(11, 1, 'revoke', { tokenId: tokens[0] }), { revoked: true })
      // Khoá đã hết hạn cũng không tính.
      await db.query(`UPDATE public.auto_public_api_tokens SET expires_at = created_at + interval '1 second' WHERE public_id = $1`, [tokens[1]])
      await db.query(`UPDATE public.auto_public_api_tokens SET created_at = now() - interval '2 days' WHERE public_id = $1`, [tokens[1]])
      await db.query(`UPDATE public.auto_public_api_tokens SET expires_at = now() - interval '1 day' WHERE public_id = $1`, [tokens[1]])
      const a = newToken()
      const b = newToken()
      spare = a
      await admin(11, 1, 'create', { selector: a.selector, tokenHash: a.hash, name: 'Thay khoá thu hồi' })
      await admin(11, 1, 'create', { selector: b.selector, tokenHash: b.hash, name: 'Thay khoá hết hạn',
        expiresAt: new Date(Date.now() + 30 * 86400000).toISOString() })
      const c = newToken()
      await expectError(admin(11, 1, 'create', { selector: c.selector, tokenHash: c.hash, name: 'Thứ 21' }),
        /public_api_token_limit_reached/)
      const list = await admin(12, 1, 'list')
      assert.equal(list.tokens.length, 22)
      assert.equal(list.tokens.filter(token => token.active).length, 20)
      assert.equal(list.tokens[0].name, 'Thay khoá hết hạn')
      assert.ok(list.tokens.every(token => !('tokenHash' in token) && !('selector' in token)))
      // Tổ chức khác không thấy, không thu hồi được.
      assert.deepEqual(await admin(21, 2, 'list'), { tokens: [] })
      await expectError(admin(21, 2, 'revoke', { tokenId: tokens[2] }), /public_api_token_not_found/)
      await expectError(admin(11, 1, 'revoke', { tokenId: crypto.randomUUID() }), /public_api_token_not_found/)
      await expectError(admin(11, 1, 'revoke', { tokenId: 'khong-phai-uuid' }), /public_api_token_invalid_payload/)
    })

    await check('xác thực: đúng khoá thì ok; hạn mức đọc / ghi đếm riêng; hết mức trả rate_limited, không cộng thêm', async () => {
      // Đưa bộ đếm của tổ chức 1 về đầu phút hiện tại để bài không lệch khi chạy sát mốc phút.
      await db.query(`DELETE FROM public.auto_public_api_organization_usage WHERE organization_id = 1`)
      const read1 = await authenticate(first, 'read')
      assert.equal(read1.status, 'ok')
      assert.equal(read1.organizationId, 1)
      assert.equal(read1.tokenPublicId, firstId)
      assert.equal(read1.limit, 3)
      assert.equal(read1.remaining, 2)
      assert.equal((await authenticate(first, 'read')).remaining, 1)
      assert.equal((await authenticate(first, 'read')).remaining, 0)
      const limited = await authenticate(first, 'read')
      assert.equal(limited.status, 'rate_limited')
      assert.equal(limited.limit, 3)
      assert.ok(Date.parse(limited.resetAt) > Date.now())
      assert.equal((await authenticate(first, 'write')).status, 'ok')
      assert.equal((await authenticate(first, 'write')).status, 'ok')
      assert.equal((await authenticate(first, 'write')).status, 'rate_limited')
      const counts = await rpc('SELECT rate_read_count, rate_write_count FROM public.auto_public_api_organization_usage WHERE organization_id = 1')
      assert.deepEqual(counts, { rate_read_count: 3, rate_write_count: 2 })
      // Sang phút mới thì đếm lại.
      await db.query(`UPDATE public.auto_public_api_organization_usage SET rate_window_started_at = date_trunc('minute', clock_timestamp()) - interval '2 minutes' WHERE organization_id = 1`)
      const fresh = await authenticate(first, 'write')
      assert.equal(fresh.status, 'ok')
      assert.equal(fresh.remaining, 1)
      assert.equal((await authenticate(first, 'read')).remaining, 2)
    })

    await check('hạn mức tính theo tổ chức: khoá khác của cùng tổ chức dùng chung lượt, tổ chức khác không ảnh hưởng', async () => {
      await db.query(`DELETE FROM public.auto_public_api_organization_usage WHERE organization_id IN (1, 2)`)
      assert.equal((await authenticate(first, 'read')).remaining, 2)
      assert.equal((await authenticate(spare, 'read')).remaining, 1)
      assert.equal((await authenticate(first, 'read')).remaining, 0)
      // Khoá thứ hai của tổ chức 1 cũng hết lượt đọc, dù chính nó mới gọi một lần.
      assert.equal((await authenticate(spare, 'read')).status, 'rate_limited')
      assert.equal((await authenticate(first, 'read')).status, 'rate_limited')
      // Lượt ghi của tổ chức vẫn còn.
      assert.equal((await authenticate(spare, 'write')).status, 'ok')
      // Tổ chức 2 có bộ đếm riêng.
      const other = newToken()
      await admin(21, 2, 'create', { selector: other.selector, tokenHash: other.hash, name: 'Tổ chức 2' })
      const otherRead = await authenticate(other, 'read')
      assert.equal(otherRead.status, 'ok')
      assert.equal(otherRead.organizationId, 2)
      assert.equal(otherRead.remaining, 2)
      const rows = (await db.query('SELECT organization_id::int AS org, rate_read_count AS r, rate_write_count AS w FROM public.auto_public_api_organization_usage ORDER BY 1')).rows
      assert.deepEqual(rows, [{ org: 1, r: 3, w: 1 }, { org: 2, r: 1, w: 0 }])
    })

    await check('lần dùng gần nhất của khoá: ghi lần đầu, không ghi lại trong 1 phút, ghi lại khi đã quá 1 phút', async () => {
      await db.query(`DELETE FROM public.auto_public_api_organization_usage WHERE organization_id = 1`)
      await db.query(`UPDATE public.auto_public_api_tokens SET last_used_at = NULL WHERE public_id = $1`, [firstId])
      await authenticate(first, 'write')
      const firstUse = (await rpc('SELECT last_used_at FROM public.auto_public_api_tokens WHERE public_id = $1', [firstId])).last_used_at
      assert.ok(firstUse instanceof Date)
      await authenticate(first, 'write')
      const secondUse = (await rpc('SELECT last_used_at FROM public.auto_public_api_tokens WHERE public_id = $1', [firstId])).last_used_at
      assert.equal(secondUse.getTime(), firstUse.getTime())
      await db.query(`UPDATE public.auto_public_api_tokens SET last_used_at = now() - interval '2 minutes' WHERE public_id = $1`, [firstId])
      await authenticate(first, 'read')
      const later = (await rpc(`SELECT last_used_at > now() - interval '30 seconds' AS fresh FROM public.auto_public_api_tokens WHERE public_id = $1`, [firstId])).fresh
      assert.equal(later, true)
      // Hết lượt thì không ghi lần dùng.
      await db.query(`UPDATE public.auto_public_api_organization_usage SET rate_write_count = 2 WHERE organization_id = 1`)
      await db.query(`UPDATE public.auto_public_api_tokens SET last_used_at = now() - interval '2 minutes' WHERE public_id = $1`, [firstId])
      assert.equal((await authenticate(first, 'write')).status, 'rate_limited')
      const stale = (await rpc(`SELECT last_used_at < now() - interval '90 seconds' AS stale FROM public.auto_public_api_tokens WHERE public_id = $1`, [firstId])).stale
      assert.equal(stale, true)
    })

    await check('xác thực: sai băm, sai selector, sai dạng, đã thu hồi, đã hết hạn → invalid', async () => {
      const wrongHash = { selector: first.selector, hash: newToken().hash }
      assert.deepEqual(await authenticate(wrongHash, 'read'), { status: 'invalid' })
      assert.deepEqual(await authenticate(newToken(), 'read'), { status: 'invalid' })
      assert.deepEqual(await authenticate({ selector: "x' OR 1=1 --", hash: first.hash }, 'read'), { status: 'invalid' })
      assert.deepEqual(await authenticate({ selector: first.selector, hash: 'ABC' }, 'read'), { status: 'invalid' })
      const revoked = newToken()
      const created = await admin(21, 2, 'create', { selector: revoked.selector, tokenHash: revoked.hash, name: 'Thu hồi' })
      assert.equal((await authenticate(revoked, 'read')).organizationId, 2)
      await admin(21, 2, 'revoke', { tokenId: created.token.tokenId })
      assert.deepEqual(await authenticate(revoked, 'read'), { status: 'invalid' })
      const expiring = newToken()
      const expiringRow = await admin(21, 2, 'create', { selector: expiring.selector, tokenHash: expiring.hash, name: 'Hết hạn',
        expiresAt: new Date(Date.now() + 86400000).toISOString() })
      await db.query(`UPDATE public.auto_public_api_tokens SET created_at = now() - interval '3 days', expires_at = now() - interval '1 second' WHERE public_id = $1`, [expiringRow.token.tokenId])
      assert.deepEqual(await authenticate(expiring, 'read'), { status: 'invalid' })
      await expectError(authenticate(first, 'delete'), /public_api_invalid_limits/)
      await expectError(authenticate(first, 'read', 0, 1), /public_api_invalid_limits/)
    })

    await check('xác thực song song: 40 request ghi cùng lúc từ hai khoá của một tổ chức, mức 10 → đúng 10 ok', async () => {
      const tokens = [newToken(), newToken()]
      for (const [index, token] of tokens.entries()) {
        await admin(21, 2, 'create', { selector: token.selector, tokenHash: token.hash, name: `Song song ${index}` })
      }
      const clients = await Promise.all(Array.from({ length: 8 }, () => cluster.connect()))
      try {
        // Chạy lại nếu lượt chạy rơi qua mốc phút (bộ đếm tự về 0 ở phút mới).
        for (let attempt = 1; ; attempt++) {
          await db.query(`DELETE FROM public.auto_public_api_organization_usage WHERE organization_id = 2`)
          const minuteBefore = (await rpc(`SELECT date_trunc('minute', clock_timestamp())::text AS m`)).m
          // 8 kết nối chạy song song, mỗi kết nối 5 lượt nối tiếp, xen kẽ hai khoá.
          const results = (await Promise.all(clients.map(async (client, clientIndex) => {
            const statuses = []
            for (let round = 0; round < 5; round++) {
              const token = tokens[(clientIndex + round) % 2]
              const result = await client.query('SELECT public.aka_agent_public_api_authenticate($1, $2, $3, $4, $5) AS r',
                [token.selector, token.hash, 'write', 300, 10])
              statuses.push(result.rows[0].r.status)
            }
            return statuses
          }))).flat()
          const minuteAfter = (await rpc(`SELECT date_trunc('minute', clock_timestamp())::text AS m`)).m
          if (minuteBefore !== minuteAfter && attempt < 3) continue
          assert.equal(results.filter(status => status === 'ok').length, 10)
          assert.equal(results.filter(status => status === 'rate_limited').length, 30)
          assert.equal((await rpc('SELECT rate_write_count FROM public.auto_public_api_organization_usage WHERE organization_id = 2')).rate_write_count, 10)
          break
        }
      } finally {
        await Promise.all(clients.map(client => client.end()))
      }
    })

    await check('số dòng mỗi giờ theo tổ chức: các khoá dùng chung, từ chối nguyên request khi không đủ, sang giờ mới đếm lại', async () => {
      const tokenId = (await rpc('SELECT id::int AS id FROM public.auto_public_api_tokens WHERE public_id = $1', [firstId])).id
      const spareId = (await rpc('SELECT id::int AS id FROM public.auto_public_api_tokens WHERE selector = $1', [spare.selector])).id
      await db.query(`DELETE FROM public.auto_public_api_organization_usage WHERE organization_id IN (1, 2)`)
      assert.deepEqual(pick(await consumeRows(tokenId, 6000, 10000), ['allowed', 'used', 'limit']), { allowed: true, used: 6000, limit: 10000 })
      // Khoá thứ hai của cùng tổ chức cộng tiếp vào cùng bộ đếm.
      assert.deepEqual(pick(await consumeRows(spareId, 4000, 10000), ['allowed', 'used']), { allowed: true, used: 10000 })
      const refused = await consumeRows(spareId, 1, 10000)
      assert.deepEqual(pick(refused, ['allowed', 'reason', 'used', 'limit']), { allowed: false, reason: 'rows_limit', used: 10000, limit: 10000 })
      assert.ok(Date.parse(refused.resetAt) > Date.now())
      assert.equal((await consumeRows(tokenId, 1, 10000)).reason, 'rows_limit')
      assert.equal((await rpc('SELECT rows_count FROM public.auto_public_api_organization_usage WHERE organization_id = 1')).rows_count, 10000)
      // Tổ chức 2 không bị ảnh hưởng.
      const otherId = (await rpc(`SELECT id::int AS id FROM public.auto_public_api_tokens WHERE organization_id = 2 AND name = 'Tổ chức 2'`)).id
      assert.deepEqual(pick(await consumeRows(otherId, 10000, 10000), ['allowed', 'used']), { allowed: true, used: 10000 })
      // Lô lớn hơn cả mức một giờ: từ chối, không tạo / cộng gì.
      await db.query(`DELETE FROM public.auto_public_api_organization_usage WHERE organization_id = 2`)
      assert.deepEqual(pick(await consumeRows(otherId, 10001, 10000), ['allowed', 'reason', 'used']), { allowed: false, reason: 'rows_limit', used: 0 })
      assert.equal((await rpc('SELECT count(*)::int AS n FROM public.auto_public_api_organization_usage WHERE organization_id = 2')).n, 0)
      await db.query(`UPDATE public.auto_public_api_organization_usage SET rows_window_started_at = date_trunc('hour', clock_timestamp()) - interval '1 hour' WHERE organization_id = 1`)
      const stale = await consumeRows(tokenId, 20000, 10000)
      assert.deepEqual(pick(stale, ['allowed', 'reason', 'used']), { allowed: false, reason: 'rows_limit', used: 0 })
      assert.deepEqual(pick(await consumeRows(tokenId, 500, 10000), ['allowed', 'used']), { allowed: true, used: 500 })
      const revokedId = (await rpc(`SELECT id::int AS id FROM public.auto_public_api_tokens WHERE revoked_at IS NOT NULL LIMIT 1`)).id
      assert.deepEqual(await consumeRows(revokedId, 1, 10000), { allowed: false, reason: 'token_inactive' })
      await expectError(consumeRows(tokenId, 0, 10000), /public_api_invalid_limits/)
    })

    await check('gỡ V726 rồi chạy lại được; gỡ không đụng dòng cài đặt khác', async () => {
      const before = (await rpc(`SELECT count(*)::int AS n FROM public.auto_system_settings WHERE key NOT LIKE 'public_api.%'`)).n
      await db.query(ROLLBACK)
      const gone = await rpc(`
        SELECT to_regclass('public.auto_public_api_tokens') IS NULL
            AND to_regclass('public.auto_public_api_organization_usage') IS NULL AS table_gone,
          to_regprocedure('public.aka_agent_public_api_authenticate(text,text,text,integer,integer)') IS NULL AS fn_gone,
          (SELECT count(*)::int FROM public.auto_system_settings WHERE key LIKE 'public_api.%') AS settings
      `)
      assert.deepEqual(gone, { table_gone: true, fn_gone: true, settings: 0 })
      assert.equal((await rpc(`SELECT count(*)::int AS n FROM public.auto_system_settings`)).n, before)
      await db.query(MIGRATION)
      assert.deepEqual(await admin(11, 1, 'list'), { tokens: [] })
    })

    console.log(`v726-smoke: ${passed} nhóm đạt`)
  } finally {
    await db.end().catch(() => {})
    cluster.stop()
  }
}

function pick(object, keys) {
  return Object.fromEntries(keys.map(key => [key, object[key]]))
}

main().catch(error => {
  console.error(error)
  process.exit(1)
})
