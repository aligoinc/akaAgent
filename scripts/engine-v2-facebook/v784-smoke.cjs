#!/usr/bin/env node
// Kiểm V784 (đăng nhóm gặp FB02 thì tài khoản nghỉ đăng nhóm 6 giờ rồi tự thử lại, không dừng chiến dịch; anh chốt 14/12/2026), không chạm DB thật:
//   CHAT_REPO=<thư mục có node_modules/pg> LC_ALL=C node scripts/engine-v2-facebook/v784-smoke.cjs
// PostgreSQL 17 cục bộ: DB engine như production sau V736 (bootstrap + V556–V559, V563, V575, V591, V597, V673, V703, V735, V736 nguyên văn) và hai
// hàm vá đúng các đoạn của V762 (nhánh nghỉ của report_v1, câu chờ). Chạy nguyên văn migration: chỉ dòng chính sách FB02 × fb_post_group đổi
// (3 trường); chỉ FB02 ở đăng nhóm đổi quyết định; không apply lại được; bản gỡ trả về như cũ.
// Bộ lập lịch Desktop thật (nghỉ, câu chờ, tự thử lại, không dừng): FB_DESKTOP_ONLY=V784 node scripts/engine-v2-facebook/desktop-fb-smoke.cjs.
'use strict'
const assert = require('node:assert/strict')
const { startCluster } = require('../fixtures/campaign-outcome-engine/pg-fixture.cjs')
const { buildFacebookFixture, applyFacebookMigrations, FACEBOOK_POLICY_MIGRATIONS, applyV563, applyV575, applyV591, applyV597, readMigration } = require('./fixture.cjs')
const V = require('../build-v784-sql.cjs')
const V703 = require('../build-v703-sql.cjs')
const V735 = require('../build-v735-sql.cjs')
const V736 = require('../build-v736-sql.cjs')
const V762 = require('../build-v762-sql.cjs')

const PORT = Number(process.env.ENGINE_FB_V784_PORT || 55784)
const MIGRATION = readMigration(`${V.NAME}.sql`)
const ROLLBACK = readMigration(`${V.ROLLBACK_NAME}.sql`)
let passed = 0
let failed = 0
async function check(name, fn) {
  try { await fn(); passed++; console.log(`PASS ${name}`) } catch (error) { failed++; console.log(`FAIL ${name}: ${error.stack || error.message}`) }
}
async function rejects(db, sql, pattern) {
  try { await db.query(sql) } catch (error) {
    await db.query('ROLLBACK').catch(() => undefined)
    assert.match(String(error.message), pattern)
    return
  }
  assert.fail('câu lệnh phải bị từ chối')
}

const FB_ACTIONS = [['fb_post_group', 'facebook_group_post'], ['fb_comment', 'facebook_group_post'], ['fb_comment', 'facebook_comment_seeding'],
  ['fb_message_friend', 'facebook_message_friend'], ['fb_message_stranger', 'facebook_message_uid'], ['fb_message_page_inbox_customer', 'facebook_page_to_message'],
  ['fb_add_friend', 'facebook_add_friend'], ['fb_post_page', 'facebook_page_post'], ['fb_join_group', 'facebook_join_group'], ['fb_post_my_profile', 'facebook_timeline_post']]
async function policyGrid(db) {
  const codes = (await db.query(`SELECT error_code FROM public.auto_error WHERE is_active AND NOT is_delete ORDER BY error_code`)).rows.map(r => r.error_code)
  const combos = codes.flatMap(code => FB_ACTIONS.flatMap(([a, ca]) => V.PHASES.flatMap(ph => V.STATUSES.map(st => [code, st, a, ca, 'desktop', ph]))))
  const { rows } = await db.query(`SELECT c->>0 AS code, c->>1 AS st, c->>2 AS action, c->>3 AS ca, c->>5 AS phase,
      public.aka_agent_engine_resolve_policy(c->>0, (c->>1)::bigint, c->>2, c->>3, c->>4, c->>5) - 'policy_ids' - 'revisions' AS p
    FROM jsonb_array_elements($1::jsonb) c`, [JSON.stringify(combos)])
  return new Map(rows.map(r => [`${r.code}|${r.action}|${r.ca}|${r.st}|${r.phase}`, r.p]))
}
const policies = async db => (await db.query(`SELECT to_jsonb(t) - 'updated_at' - 'updated_by' - 'revision' AS row FROM public.auto_outcome_policies t ORDER BY id`)).rows.map(r => r.row)
const fbRow = async db => (await db.query(`SELECT * FROM public.auto_outcome_policies WHERE error_code = $1 AND action_code = $2 AND source = $3`,
  [V.FB02.code, V.ACTION, V.SOURCE])).rows

async function main() {
  const cluster = startCluster({ port: PORT, label: 'aka-fb-v784-', timeoutMs: 600_000 })
  const db = await cluster.connect()
  try {
    await buildFacebookFixture(db)
    await applyFacebookMigrations(db)
    for (const name of FACEBOOK_POLICY_MIGRATIONS) await db.query(readMigration(name))
    await applyV563(db)
    await applyV575(db)
    await applyV591(db)
    await applyV597(db)
    await db.query(readMigration('migration_v673_engine_facebook_group_post_frequency_early.sql'))
    await db.query(`UPDATE public.auto_blocks SET code = $1 WHERE id = $2`, [V703.LIVE.block.code, V703.BLOCK.id])
    await db.query(`UPDATE public.auto_engine_block_steps SET reviewed_code_md5 = $1 WHERE id = $2`, [V703.BLOCK.oldMd5, V703.STEP.id])
    for (const e of V703.LIVE.elements) {
      await db.query(`INSERT INTO public.auto_elements (name, xpath, description, category, is_builtin) VALUES ($1, $2, $3, $4, $5)
        ON CONFLICT (name) DO UPDATE SET xpath = EXCLUDED.xpath, description = EXCLUDED.description, is_builtin = EXCLUDED.is_builtin`,
      [e.name, e.xpath, e.description, e.category, e.is_builtin])
    }
    await db.query(`UPDATE public.auto_system_settings SET value = $1 WHERE key = 'facebook.error_signs'`, [V703.LIVE.signs.value])
    await db.query(`CREATE SCHEMA IF NOT EXISTS supabase_migrations;
      CREATE TABLE IF NOT EXISTS supabase_migrations.schema_migrations (version text PRIMARY KEY, name text, statements text[])`)
    for (const name of [V703.NAME, V735.NAME, V736.NAME]) await db.query(readMigration(`${name}.sql`))
    // Hai hàm vá đúng các đoạn của V762 (thân production chạy nguyên văn ở v762-smoke.cjs), như desktop-fb-smoke.cjs.
    for (const f of [V762.REPORT, V762.WAIT]) {
      const def = (await db.query('SELECT pg_get_functiondef($1::regprocedure) AS d', [f.sig])).rows[0].d
      await db.query(f.pairs.reduce((text, [label, from, to]) => {
        if (text.split(from).length !== 2) throw new Error(`V762: không thấy đúng một đoạn "${label}" trên DB thử`)
        return text.replace(from, () => to)
      }, def))
    }
    // DB thử chưa có view aka_agent_engine_policy_lint (V514): dựng bản rỗng để phần kiểm "danh sách lint không đổi" của migration chạy được.
    if (!(await db.query(`SELECT to_regclass('public.aka_agent_engine_policy_lint') AS r`)).rows[0].r) {
      await db.query(`CREATE VIEW public.aka_agent_engine_policy_lint AS SELECT NULL::text AS problem WHERE false`)
    }
    // Câu chờ trên DB thử có thể khác md5 thân hàm production (thân gốc khác): thay đúng md5 trong bản thử, câu chờ vẫn kiểm nguyên văn.
    const waitMd5 = (await db.query(`SELECT md5(pg_get_functiondef('public.aka_agent_engine_wait_note(text, timestamp with time zone)'::regprocedure)) AS m`)).rows[0].m
    const localSql = sql => sql.split(V.LIVE.wait_md5).join(waitMd5)
    const migration = localSql(MIGRATION)
    const rollback = localSql(ROLLBACK)
    console.log(`  md5 câu chờ: production ${V.LIVE.wait_md5}, DB thử ${waitMd5}`)

    await check('DB thử khớp production đọc 14/12: chính sách gộp FB02 ở đăng nhóm mọi pha × trạng thái (về hàng đợi, tạm dừng chiến dịch), câu chờ FB02', async () => {
      for (const ph of V.PHASES) for (const st of V.STATUSES) {
        const p = (await db.query(`SELECT public.aka_agent_engine_resolve_policy($1, $2, $3, $4, 'desktop', $5) - 'policy_ids' - 'revisions' AS p`,
          [V.FB02.code, st, V.ACTION, V.CAMPAIGN_ACTION, ph])).rows[0].p
        assert.deepEqual(p, V.BEFORE[`${ph}|${st === null ? 'null' : st}`], `${ph}|${st}`)
      }
      const note = (await db.query(`SELECT public.aka_agent_engine_wait_note($1, '2026-12-14 14:20:00+00') AS n`, [V.FB02.code])).rows[0].n
      assert.equal(note, V.WAIT_SAMPLE)
    })

    const before = await policies(db)
    const gridBefore = await policyGrid(db)
    await check('bản gỡ từ chối khi V784 chưa apply', async () => { await rejects(db, rollback, /Gỡ V784: dòng chính sách FB02 × fb_post_group khác bản V784/) })

    await db.query(migration)
    const after = await policies(db)
    const gridAfter = await policyGrid(db)

    await check('apply: chỉ dòng chính sách FB02 × fb_post_group nguồn v736 đổi, đúng 3 trường (hold, ngưỡng 1, 360 phút) + mô tả', async () => {
      const id = Number((await fbRow(db))[0].id)
      assert.equal(after.length, before.length)
      for (let i = 0; i < before.length; i++) {
        if (before[i].id === id) continue
        assert.deepEqual(after[i], before[i], `dòng ${before[i].id}: ${JSON.stringify(Object.keys(after[i]).filter(k => JSON.stringify(after[i][k]) !== JSON.stringify(before[i][k])).map(k => [k, before[i][k], after[i][k]]))}`)
      }
      const b = before.find(p => p.id === id)
      const a = after.find(p => p.id === id)
      const diff = Object.keys(a).filter(k => JSON.stringify(a[k]) !== JSON.stringify(b[k])).sort()
      assert.deepEqual(diff, ['campaign_effect', 'campaign_hold_minutes', 'description', 'streak_threshold'])
      assert.deepEqual([a.campaign_effect, a.streak_threshold, a.campaign_hold_minutes, a.target_effect, a.is_active], ['hold', 1, 360, 'requeue', true])
    })

    await check('chính sách: chỉ FB02 ở đăng nhóm đổi, chỉ thêm hold / ngưỡng 1 / 360 phút; mọi mã × thao tác × trạng thái × pha khác giữ nguyên', async () => {
      assert.equal(gridAfter.size, gridBefore.size)
      const changed = []
      for (const [key, p] of gridAfter) {
        const b = gridBefore.get(key)
        if (JSON.stringify(p) === JSON.stringify(b)) continue
        changed.push(key)
        assert.deepEqual(p, { ...b, ...V.CHANGE }, key)
      }
      assert.equal(changed.length, V.PHASES.length * V.STATUSES.length, changed.join('\n'))
      assert.ok(changed.every(k => k.startsWith(`${V.FB02.code}|${V.ACTION}|${V.CAMPAIGN_ACTION}|`)), changed.join('\n'))
    })

    await check('apply lần hai bị từ chối; sổ migration có V784 bị từ chối; dòng chính sách bị sửa sau V736 bị từ chối; report_v1 chưa có nhánh nghỉ bị từ chối', async () => {
      await rejects(db, migration, /V784: dòng chính sách FB02 × fb_post_group khác bản V736/)
      await db.query(rollback)
      await db.query(`INSERT INTO supabase_migrations.schema_migrations (version, name) VALUES ('20261214999984', '${V.NAME}')`)
      await rejects(db, migration, /V784: sổ migration đã có/)
      await db.query(`DELETE FROM supabase_migrations.schema_migrations WHERE version = '20261214999984'`)
      await db.query(`UPDATE public.auto_outcome_policies SET quota_effect = 'count' WHERE source = $1`, [V.SOURCE])
      await rejects(db, migration, /V784: chính sách gộp FB02 ở đăng nhóm/)
      await db.query(`UPDATE public.auto_outcome_policies SET quota_effect = NULL WHERE source = $1`, [V.SOURCE])
      const report = (await db.query(`SELECT pg_get_functiondef('public.aka_agent_engine_report_v1(bigint,uuid,jsonb,boolean,boolean)'::regprocedure) AS d`)).rows[0].d
      await db.query(report.replace("AND v_thr_action IS NOT NULL AND v_streak = 'increment'", "AND v_thr_action IS NOT NULL AND v_streak  = 'increment'"))
      await rejects(db, migration, /V784: aka_agent_engine_report_v1 chưa có nhánh nghỉ của V762/)
      await db.query(report)
      await db.query(migration)
    })

    await db.query(rollback)
    await check('bản gỡ: dòng chính sách về bản V736 (mô tả cũ), mọi quyết định về như cũ', async () => {
      assert.deepEqual(await policies(db), before)
      const gridRestored = await policyGrid(db)
      for (const [key, p] of gridBefore) assert.deepEqual(gridRestored.get(key), p, key)
    })
  } finally {
    await db.end().catch(() => undefined)
    cluster.stop()
  }
  console.log(`\nV784 smoke: ${passed} đạt, ${failed} hỏng`)
  if (failed) process.exit(1)
}

main().catch(error => { console.error(error); process.exit(1) })
