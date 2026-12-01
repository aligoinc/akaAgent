#!/usr/bin/env node
// Kiểm V703 (đăng nhóm, hộp Tạo bài viết chưa đóng: chờ tiếp khi còn "Đang đăng" tối đa 5 phút, FB30 / FB05; anh chốt 01/12/2026, câu 11890 của hộp
// thư lỗi), không chạm DB thật:
//   CHAT_REPO=<thư mục có node_modules/pg> CHROMIUM_PATH="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" LC_ALL=C \
//     node scripts/engine-v2-facebook/v703-smoke.cjs
//   (V703_ONLY=sql|fuzz|chromium chạy một phần; V703_FUZZ=<số ca ngẫu nhiên, mặc định 4000>; V703_DOMS=<thư mục .html giải nén từ DOM lỗi thật> chạy thêm block trên các DOM đó, không đưa vào repo)
// 1. PostgreSQL 17 cục bộ: DB engine như production (bootstrap + V556–V559, V563, V575, V591, V597, V673, block 2871 / element / dấu hiệu đọc 01/12);
//    chạy nguyên văn migration: chỉ hai element / block 2871 / bước 4 / dấu hiệu / hai chính sách đổi, FB30 ra đúng chính sách FB42, FB05 đúng FB50,
//    mọi mã khác giữ nguyên quyết định ở mọi thao tác, không apply lại được, bản gỡ trả về như cũ.
// 2. Ngẫu nhiên (không trình duyệt): dòng thời gian trang đổi trạng thái bất kỳ, kể cả ca vô lý; bản mới so với bản đang chạy và với lời giải độc lập.
// 3. Chromium: chạy nguyên code block 2871 (bản V685 đang chạy và bản V703) trên trang nhóm giả dựng theo DOM thật, đồng hồ ảo.
'use strict'
const assert = require('node:assert/strict')
const crypto = require('node:crypto')
const fs = require('node:fs')
const path = require('node:path')
const { startCluster } = require('../fixtures/campaign-outcome-engine/pg-fixture.cjs')
const { buildFacebookFixture, applyFacebookMigrations, FACEBOOK_POLICY_MIGRATIONS, applyV563, applyV575, applyV591, applyV597, readMigration } = require('./fixture.cjs')
const V = require('../build-v703-sql.cjs')

const PORT = Number(process.env.ENGINE_FB_V703_PORT || 55703)
const md5 = text => crypto.createHash('md5').update(text, 'utf8').digest('hex')
const MIGRATION = readMigration(`${V.NAME}.sql`)
const ROLLBACK = readMigration(`${V.ROLLBACK_NAME}.sql`)
const V673_MIGRATION = readMigration('migration_v673_engine_facebook_group_post_frequency_early.sql')
const LIVE = V.LIVE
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

// ---------------------------------------------------------------- 1. SQL
async function dump(db) {
  const q = async sql => (await db.query(sql)).rows.map(r => r.row)
  return {
    auto_elements: await q(`SELECT jsonb_build_object('name', name, 'xpath', xpath, 'description', description) AS row FROM public.auto_elements ORDER BY name`),
    blocks: await q(`SELECT jsonb_build_object('id', id, 'md5', md5(code)) AS row FROM public.auto_blocks ORDER BY id`),
    steps: await q(`SELECT to_jsonb(t) - 'updated_at' AS row FROM public.auto_engine_block_steps t ORDER BY id`),
    signs: await q(`SELECT jsonb_build_object('value', value) AS row FROM public.auto_system_settings WHERE key = 'facebook.error_signs'`),
    auto_error: await q(`SELECT to_jsonb(t) - 'updated_at' AS row FROM public.auto_error t ORDER BY id`),
    auto_outcome_policies: await q(`SELECT to_jsonb(t) - 'updated_at' - 'updated_by' - 'revision' AS row FROM public.auto_outcome_policies t ORDER BY id`)
  }
}
const FB_ACTIONS = [['fb_post_group', 'facebook_group_post'], ['fb_comment', 'facebook_group_post'], ['fb_comment', 'facebook_comment_seeding'],
  ['fb_message_friend', 'facebook_message_friend'], ['fb_message_stranger', 'facebook_message_uid'], ['fb_message_page_inbox_customer', 'facebook_page_to_message'],
  ['fb_add_friend', 'facebook_add_friend'], ['fb_post_page', 'facebook_page_post'], ['fb_join_group', 'facebook_join_group'], ['fb_post_my_profile', 'facebook_timeline_post']]
async function policyGrid(db) {
  const codes = (await db.query(`SELECT error_code FROM public.auto_error WHERE is_active AND NOT is_delete ORDER BY error_code`)).rows.map(r => r.error_code)
  const combos = codes.flatMap(code => FB_ACTIONS.flatMap(([a, ca]) => V.PHASES.map(ph => [code, a, ca, 'desktop', ph])))
  const { rows } = await db.query(`SELECT c->>0 AS code, c->>1 AS action, c->>2 AS ca, c->>4 AS phase,
      public.aka_agent_engine_resolve_policy(c->>0, NULL, c->>1, c->>2, c->>3, c->>4) - 'policy_ids' - 'revisions' AS p
    FROM jsonb_array_elements($1::jsonb) c`, [JSON.stringify(combos)])
  return new Map(rows.map(r => [`${r.code}|${r.action}|${r.ca}|${r.phase}`, r.p]))
}
const resolve = async (db, code, phase) => (await db.query(`SELECT public.aka_agent_engine_resolve_policy($1, NULL, $2, $3, 'desktop', $4)
  - 'policy_ids' - 'revisions' AS p`, [code, V.ACTION, V.CAMPAIGN_ACTION, phase])).rows[0].p
const signal = c => ({ kind: 'block', code: c.code, errorCode: c.code, message: V.rowMessage(c.title) })
async function classify(db, sig) {
  return (await db.query(`SELECT c.error_code FROM public.aka_agent_engine_classify_signal('facebook', 'fb_post_group', 'after_send', $1::jsonb) c`,
    [JSON.stringify(sig)])).rows[0]?.error_code ?? null
}

async function sqlChecks() {
  const cluster = startCluster({ port: PORT, label: 'aka-fb-v703-', timeoutMs: 600_000 })
  const db = await cluster.connect()
  try {
    await buildFacebookFixture(db)
    await applyFacebookMigrations(db)
    for (const name of FACEBOOK_POLICY_MIGRATIONS) await db.query(readMigration(name))
    await applyV563(db)
    await applyV575(db)
    await applyV591(db)
    await applyV597(db)
    await db.query(V673_MIGRATION)
    // Phần production V703 đọc 01/12: block 2871 sau V683 / V685, dòng bước 4, element, dòng dấu hiệu.
    await db.query(`UPDATE public.auto_blocks SET code = $1 WHERE id = $2`, [LIVE.block.code, V.BLOCK.id])
    await db.query(`UPDATE public.auto_engine_block_steps SET reviewed_code_md5 = $1 WHERE id = $2`, [V.BLOCK.oldMd5, V.STEP.id])
    for (const e of LIVE.elements) {
      await db.query(`INSERT INTO public.auto_elements (name, xpath, description, category, is_builtin) VALUES ($1, $2, $3, $4, $5)
        ON CONFLICT (name) DO UPDATE SET xpath = EXCLUDED.xpath, description = EXCLUDED.description`, [e.name, e.xpath, e.description, e.category, e.is_builtin])
    }
    await db.query(`UPDATE public.auto_system_settings SET value = $1 WHERE key = 'facebook.error_signs'`, [LIVE.signs.value])
    await db.query(`CREATE SCHEMA IF NOT EXISTS supabase_migrations;
      CREATE TABLE IF NOT EXISTS supabase_migrations.schema_migrations (version text PRIMARY KEY, name text, statements text[])`)

    await check('DB thử khớp production đọc 01/12: block 2871, bộ cũ 2624, dấu hiệu, chính sách gộp FB42 / FB50 / FB30 / FB05 ở đăng nhóm', async () => {
      assert.equal((await db.query(`SELECT md5(code) AS m FROM public.auto_blocks WHERE id = $1`, [V.BLOCK.id])).rows[0].m, V.BLOCK.oldMd5)
      assert.equal((await db.query(`SELECT md5(code) AS m FROM public.auto_blocks WHERE id = $1`, [V.BLOCK.sourceId])).rows[0].m, V.BLOCK.sourceMd5)
      assert.equal((await db.query(`SELECT md5(value) AS m FROM public.auto_system_settings WHERE key = 'facebook.error_signs'`)).rows[0].m, V.SIGNS_BEFORE_MD5)
      for (const c of [V.FB42, V.FB50, V.FB30, V.FB05]) for (const phase of V.PHASES) {
        assert.deepEqual(await resolve(db, c.code, phase), LIVE.resolved[c.pub][phase], `${c.pub} ${phase}`)
      }
    })

    const before = await dump(db)
    const gridBefore = await policyGrid(db)
    await check('bản gỡ từ chối khi V703 chưa apply', async () => { await rejects(db, ROLLBACK, /Gỡ V703: block 2871 khác bản V703/) })

    await db.query(MIGRATION)
    const after = await dump(db)
    const gridAfter = await policyGrid(db)

    await check('apply: chỉ thêm hai element / hai chính sách, đổi block 2871, bước 4, dòng dấu hiệu; bộ cũ 2624, mã lỗi và mọi dòng khác giữ nguyên', async () => {
      const added = after.auto_elements.filter(e => !before.auto_elements.some(b => b.name === e.name))
      assert.deepEqual(added, [...V.ELEMENTS].sort((a, b) => a.name.localeCompare(b.name)).map(e => ({ name: e.name, xpath: e.xpath, description: e.description })))
      assert.deepEqual(after.auto_elements.filter(e => !added.includes(e)), before.auto_elements)
      assert.deepEqual(after.blocks.filter(b => b.id !== V.BLOCK.id), before.blocks.filter(b => b.id !== V.BLOCK.id))
      assert.equal((await db.query(`SELECT code FROM public.auto_blocks WHERE id = $1`, [V.BLOCK.id])).rows[0].code, V.NEW_CODE)
      assert.equal(after.steps.find(s => s.id === V.STEP.id).reviewed_code_md5, V.NEW_MD5)
      assert.deepEqual(after.steps.filter(s => s.id !== V.STEP.id), before.steps.filter(s => s.id !== V.STEP.id))
      assert.deepEqual(after.signs, [{ value: V.SIGNS_AFTER_JSON }])
      assert.deepEqual(JSON.parse(V.SIGNS_AFTER_JSON).slice(0, -2), JSON.parse(LIVE.signs.value), 'dấu hiệu cũ giữ nguyên thứ tự')
      assert.deepEqual(after.auto_error, before.auto_error, 'không thêm mã, không đổi câu của mã')
      assert.deepEqual(after.auto_outcome_policies.slice(0, before.auto_outcome_policies.length), before.auto_outcome_policies)
      assert.deepEqual(after.auto_outcome_policies.slice(before.auto_outcome_policies.length).map(p => [p.error_code, p.action_code, p.source, p.is_active]),
        V.POLICIES.map(p => [p.error_code, V.ACTION, V.SOURCE, true]))
    })

    await check('chính sách: chỉ FB30 / FB05 ở đăng nhóm đổi; mọi mã × thao tác × pha khác giữ nguyên (gồm FB30 / FB05 ở thao tác khác)', async () => {
      const changed = []
      for (const [key, p] of gridAfter) if (JSON.stringify(p) !== JSON.stringify(gridBefore.get(key))) changed.push(key.split('|').slice(0, 2).join('|'))
      assert.equal(gridAfter.size, gridBefore.size)
      // FB30 khác bản cũ đúng câu dòng lịch sử ({message}), FB05 đổi cả cách xử lý.
      assert.deepEqual([...new Set(changed)].sort(), [`${V.FB05.code}|${V.ACTION}`, `${V.FB30.code}|${V.ACTION}`].sort())
    })

    await check('FB30 ở đăng nhóm = FB42 (thất bại, tính lượt, data đóng, cộng chuỗi, chạy tiếp); FB05 = FB50 (dừng ngay, về hàng đợi, không tính lượt, không cộng chuỗi)', async () => {
      const strip = p => { const o = { ...p }; for (const k of V.IGNORED_KEYS) delete o[k]; return o }
      for (const phase of V.PHASES) {
        for (const [c, base, note] of V.MIRROR) {
          const p = await resolve(db, c.code, phase)
          assert.deepEqual(strip(p), strip(await resolve(db, base.code, phase)), `${c.pub} = ${base.pub} (${phase})`)
          assert.equal(p.error_class, c.cls)
          assert.ok(p.campaign_note_template.startsWith(note), p.campaign_note_template)
        }
        const p30 = await resolve(db, V.FB30.code, phase)
        assert.deepEqual([p30.target_effect, p30.quota_effect, p30.target_streak_effect, p30.campaign_effect, p30.run_effect, p30.log_template],
          ['complete', 'count', 'increment', 'none', 'continue', '{message}'])
        const p05 = await resolve(db, V.FB05.code, phase)
        assert.deepEqual([p05.target_effect, p05.quota_effect, p05.target_streak_effect, p05.campaign_effect, p05.run_effect, p05.log_template, p05.campaign_note_template],
          ['requeue', 'no_count', 'ignore', 'pause', 'end_unit', '{message}', V.FB05_NOTE])
      }
    })

    await check('tín hiệu: hai câu ra đúng FB30 / FB05', async () => {
      for (const c of V.CODES) assert.equal(await classify(db, signal(c)), c.code)
    })

    await check('apply lần hai bị từ chối (block đã khác bản đã đọc), sổ migration có V703 cũng bị từ chối', async () => {
      await rejects(db, MIGRATION, /V703: block 2871 khác bản đã đọc/)
      await db.query(`INSERT INTO supabase_migrations.schema_migrations (version, name) VALUES ('20261201999997', '${V.NAME}')`)
      await rejects(db, MIGRATION, /V703: sổ migration đã có/)
      await db.query(`DELETE FROM supabase_migrations.schema_migrations WHERE version = '20261201999997'`)
    })

    await db.query(ROLLBACK)
    const restored = await dump(db)
    await check('bản gỡ: block, bước, dấu hiệu, element về bản trước (V685); hai chính sách nguồn v703 tắt, không xoá; mọi quyết định về như cũ', async () => {
      for (const key of ['blocks', 'steps', 'signs', 'auto_elements', 'auto_error']) assert.deepEqual(restored[key], before[key], key)
      assert.equal((await db.query(`SELECT code FROM public.auto_blocks WHERE id = $1`, [V.BLOCK.id])).rows[0].code, LIVE.block.code)
      assert.deepEqual(restored.auto_outcome_policies.slice(0, before.auto_outcome_policies.length), before.auto_outcome_policies)
      assert.deepEqual(restored.auto_outcome_policies.slice(before.auto_outcome_policies.length).map(p => [p.error_code, p.is_active]),
        V.POLICIES.map(p => [p.error_code, false]))
      const gridRestored = await policyGrid(db)
      for (const [key, p] of gridBefore) assert.deepEqual(gridRestored.get(key), p, key)
    })
  } finally {
    await db.end().catch(() => undefined)
    cluster.stop()
  }
}

// ---------------------------------------------------------------- 2. Ngẫu nhiên: trang là dãy trạng thái theo thời gian, không trình duyệt
const FLAGS = { submit: 'GroupPostSubmitButtonAfterClick', posting: 'GroupPostPostingNotice', upload: 'GroupPostUploadFailedNotice', request: 'GroupPostRequestFailedNotice',
  access: 'GroupPostAccountAccessLimitedNotice', rate: 'GroupPostFrequencyLimitNotice', rateError: 'GroupPostFrequencyLimitError', member: 'GroupMemberPostLimitNotice',
  blocked: V.ELEMENTS[0].name, network: V.ELEMENTS[1].name }
function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) >>> 0; let x = Math.imul(a ^ (a >>> 15), 1 | a); x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x; return ((x ^ (x >>> 14)) >>> 0) / 4294967296 } }
/** Chạy block với trang = hàm trạng thái theo mili giây kể từ cú bấm; mỗi lần đọc trang tốn latency ms. */
async function runFuzz(code, state, { video, startAt, latency }) {
  const t0 = 1_800_000_000_000
  let now = t0 + startAt
  const xpathOf = new Map(Object.entries(FLAGS).map(([flag, name]) => [name, flag]))
  const reads = []
  const page = { evaluate: async (body, name) => {
    const at = now - t0
    const seen = Boolean(state(at)[xpathOf.get(name)])
    reads.push([at, xpathOf.get(name), seen])
    now += latency
    return seen
  } }
  const helpers = { element: async n => n, sleep: async ms => { if (!(ms > 0)) throw new Error(`sleep ${ms}`); now += ms }, log: () => undefined }
  const vars = { images: video ? ['a.mp4'] : [], facebookPostPublishStartedAt: t0 }
  const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor
  try {
    const out = await new AsyncFunction('page', 'helpers', 'vars', 'input', 'signal', 'Date', code)(page, helpers, vars, {}, { aborted: false }, { now: () => now })
    return { result: out.ok ? 'ok' : out.message, at: now - t0, out, reads, vars }
  } catch (error) { return { result: `throw:${error.message}`, at: now - t0, reads, vars } }
}
async function fuzzChecks() {
  const total = Number(process.env.V703_FUZZ || 4000)
  const counts = {}
  await check(`ngẫu nhiên ${total} ca: bản mới đúng lời giải độc lập, ngoài phần đổi có chủ ý thì giống hệt bản đang chạy`, async () => {
    for (let seed = 1; seed <= total; seed++) {
      const r = rng(seed)
      const video = r() < 0.2
      const limit = video ? 180_000 : 60_000
      const latency = [0, 5, 40, 300][Math.floor(r() * 4)]
      const startAt = Math.floor(r() * (r() < 0.1 ? 400_000 : 12_000))
      // 1–8 đoạn trạng thái, mốc dồn quanh hạn và quanh 5 phút.
      const marks = [0]
      for (let i = Math.floor(r() * 8); i > 0; i--) {
        marks.push(Math.floor(r() < 0.5 ? limit + (r() - 0.3) * 6_000 : r() < 0.5 ? 300_000 + (r() - 0.5) * 4_000 : r() * 330_000))
      }
      marks.sort((a, b) => a - b)
      const segments = marks.map(at => {
        const s = { submit: r() > 0.2 }
        const p = k => r() < k
        s.posting = p(0.6); s.upload = p(0.12); s.request = p(0.12); s.access = p(0.06); s.rate = p(0.05); s.member = p(0.2); s.blocked = p(0.12); s.network = p(0.12)
        s.rateError = s.rate || p(0.03)
        return [at, s]
      })
      const state = at => { let cur = segments[0][1]; for (const [m, s] of segments) if (m <= at) cur = s; return cur }
      const oldRun = await runFuzz(LIVE.block.code, state, { video, startAt, latency })
      const newRun = await runFuzz(V.NEW_CODE, state, { video, startAt, latency })
      const why = `seed ${seed}: cũ ${oldRun.result}@${oldRun.at}, mới ${newRun.result}@${newRun.at}`
      const polls = newRun.reads.filter(x => x[1] === 'submit')
      const last = name => { const x = newRun.reads.filter(y => y[1] === name); return x.length ? x[x.length - 1][2] : undefined }
      // Không bao giờ chờ quá 5 phút tính từ cú bấm (trừ một nhịp dò + các lần đọc trang); vào block đã quá 5 phút thì kết thúc ngay.
      assert.ok(newRun.at <= Math.max(300_000, startAt) + 500 + latency * 24, why)
      // Hai lần dò cách nhau không quá nửa giây (+ các lần đọc), nên hộp đóng lúc nào thì biết ngay lúc đó.
      for (let i = 1; i < polls.length; i++) assert.ok(polls[i][0] - polls[i - 1][0] <= 500 + latency * 9, why)
      if (newRun.result === 'ok') {
        assert.equal(polls[polls.length - 1][2], false, why)
        assert.equal(newRun.vars.groupPostSubmitted, true, why)
      } else assert.equal(newRun.vars.groupPostSubmitted, false, why)
      // Trước hạn: y hệt bản đang chạy.
      if (newRun.at < limit && startAt < limit) assert.deepEqual([newRun.result, newRun.at], [oldRun.result, oldRun.at], why)
      // Chỉ chờ thêm khi lần dò đầu tiên sau hạn còn "Đang đăng" và chưa có chữ đỏ nào.
      const firstLate = newRun.reads.findIndex(x => x[1] === 'posting')
      const waited = newRun.out ? newRun.out.postingWaited : undefined
      const RED_FLAGS = ['upload', 'rateError', 'access', 'blocked', 'request', 'network']
      // Không đoạn nào đổi trạng thái trong lúc kết luận: các lần đọc liền nhau thấy cùng một trang (không thì bản cũ / mới đọc lệch vài mili giây).
      const steady = from => !segments.some(([m]) => m > from && m <= newRun.at + latency)
      if (waited) {
        assert.ok(newRun.reads[firstLate][2] && newRun.reads[firstLate][0] >= limit, why)
        for (let i = 1; i <= RED_FLAGS.length; i++) {
          const [, flag, seen] = newRun.reads[firstLate + i]
          assert.ok(RED_FLAGS.includes(flag) && !seen, why)
        }
        assert.notEqual(oldRun.result, 'ok', why)
      } else if (newRun.out && newRun.result !== 'ok' && startAt < 300_000 && steady(polls[polls.length - 1][0] - 1)) {
        // Không chờ thêm: bản mới chỉ khác bản cũ ở hai chữ đỏ mới.
        if (newRun.result === V.FB05.title) assert.ok(last('blocked'), why)
        else if (newRun.result === V.FB30.title) assert.ok(last('network'), why)
        else assert.equal(newRun.result, oldRun.result, why)
      }
      // Câu báo phải có bằng chứng trên trang ở lần đọc cuối.
      if (newRun.result === V.FB05.title) { assert.equal(last('blocked'), true, why); assert.equal(newRun.out.reason, 'temporarily_blocked', why) }
      if (newRun.result === V.FB30.title) assert.ok(newRun.out.reason === 'network_timeout' ? last('network') : newRun.out.reason === 'still_posting' && last('posting'), why)
      if (newRun.out && newRun.out.reason === 'still_posting') assert.ok(newRun.at >= 300_000, why)
      if (/^Form đăng bài chưa đóng/.test(newRun.result)) {
        assert.ok(!last('blocked') && !last('network'), why)
        if (waited) assert.ok(Math.abs(Number(newRun.result.match(/sau (\d+) giây/)[1]) * 1000 - newRun.at) <= 1_000 + latency * 12, why)
        else assert.equal(newRun.result, `Form đăng bài chưa đóng sau ${limit / 1000} giây`, why)
      }
      const key = `${oldRun.result === newRun.result ? 'như cũ' : `${oldRun.result} → ${newRun.result.replace(/\d+ giây/, '# giây')}`}${waited ? ' (chờ thêm)' : ''}`
      counts[key] = (counts[key] || 0) + 1
    }
  })
  console.log('     ' + Object.entries(counts).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${n} ${k}`).join('\n     '))
}

// ---------------------------------------------------------------- 3. Chromium: chạy code block 2871 thật trên trang nhóm giả
// Dựng theo DOM thật: hộp "Tạo bài viết" (role=dialog + form), vòng quay <div role="alert"><span>Đang đăng</span></div> (nút Đăng aria-disabled),
// chữ đỏ dưới nút Đăng, băng quản trị viên trên trang nhóm phía sau.
const RED = 'style="color:#e41e3f"'
const LIMIT_TEXT = 'Quản trị viên đã giới hạn để bạn chỉ được đăng 2 bài viết mỗi ngày cho đến Tháng 12 19, 2026, 9:17 SA. '
const BANNER = `<div><span dir="auto">Hoạt động của bạn bị giới hạn</span><div><span dir="auto">${LIMIT_TEXT}</span></div></div>`
const RATE_TEXT = 'Để bảo vệ cộng đồng khỏi spam, chúng tôi giới hạn tần suất bạn đăng bài, bình luận hoặc làm các việc khác trong khoảng thời gian nhất định. Bạn có thể thử lại sau.'
const BLOCKED_TEXT = 'Bạn tạm thời bị chặn thực hiện thao tác này'
const NETWORK_TEXT = 'Network request timed out'
const NOTICES = {
  request: `<div><span ${RED}>Chúng tôi gặp sự cố khi hoàn tất yêu cầu của bạn. Vui lòng thử lại.</span></div>`,
  upload: `<div ${RED}><span>Không thể tải file của bạn lên:</span><div>anh-1.jpg</div></div>`,
  access: `<div><span ${RED}>Vì lý do bảo mật, tài khoản của bạn đã giới hạn quyền truy cập vào trang web. Thử lại sau.</span></div>`,
  rate: `<div ${RED}><div><span><div style="display: inline;">${RATE_TEXT}</div> <a href="#">Tìm hiểu thêm</a></span></div></div>`,
  blocked: `<div><span ${RED}>${BLOCKED_TEXT}</span></div>`,
  network: `<div><span ${RED}>${NETWORK_TEXT}</span></div>`
}
const POSTING = '<div role="alert" style="position:absolute;inset:0;background:rgba(0,0,0,.5)"><span>Đang đăng</span></div>'
const POSTING_HIDDEN = '<div role="alert" style="display:none"><span>Đang đăng</span></div>'
function pageHtml({ closed = false, notice = '', body = 'Nội dung bài', overlay = '', banner = false, feed = '' }) {
  const main = `<div role="main">${banner ? BANNER : ''}<div role="feed">${feed}</div></div>`
  const dialog = closed ? '' : `<div role="dialog"><form>
  <h2>Tạo bài viết</h2><div role="button" aria-label="Đóng">x</div>
  <div contenteditable="true" role="textbox">${body}</div>
  <div role="button" aria-label="Đăng"${overlay === POSTING ? ' aria-disabled="true"' : ''} tabindex="0"><span>Đăng</span></div>
  ${notice}
</form>${overlay}</div>`
  return `<!doctype html><html><head><meta charset="utf-8"></head><body>${closed ? main : `<div aria-hidden="true">${main}</div>`}${dialog}</body></html>`
}

const STUCK = 'Form đăng bài chưa đóng sau 60 giây'
const FB30_MSG = V.FB30.title
const FB05_MSG = V.FB05.title
const FB48_MSG = 'Facebook báo gặp sự cố khi đăng bài'
const FB49_MSG = 'Facebook không tải được ảnh hoặc video lên'
const FB50_MSG = 'Facebook đang giới hạn quyền truy cập của tài khoản'
const FB54_MSG = 'Quản trị viên nhóm đang hạn chế tài khoản đăng bài vào nhóm này'
const FB56_MSG = 'Facebook không tải được ảnh lên khi đang đăng, bài có thể đã lên nhóm'
const FB02_MSG = 'throw:Facebook báo giới hạn tần suất bạn đăng bài'
const CLICK_MS = 3_000
const posting = { overlay: POSTING }
const CASES = [
  // Tái hiện lỗi: bài đăng chậm mà lên được (tổ chức 321: 65–152 giây sau cú bấm)
  { id: 'còn "Đang đăng" ở giây 60, hộp đóng ở giây 65 → bản cũ báo FB42, bản mới ghi đăng thành công ngay giây 65',
    timeline: [[0, posting], [65_000, { closed: true }]], expectOld: [STUCK, 60_000], expectNew: ['ok', 65_000], waited: true },
  { id: 'còn "Đang đăng" ở giây 60, hộp đóng ở giây 152 → bản mới ghi thành công ở giây 152 (không chờ đủ 5 phút)',
    timeline: [[0, posting], [152_000, { closed: true }]], expectOld: [STUCK, 60_000], expectNew: ['ok', 152_000], waited: true },
  { id: 'hộp đóng ở giây 299,5 (sát 5 phút) → vẫn thành công',
    timeline: [[0, posting], [299_500, { closed: true }]], expectOld: [STUCK, 60_000], expectNew: ['ok', 299_500], waited: true },
  { id: 'hết 5 phút vẫn "Đang đăng" → FB30',
    timeline: [[0, posting]], expectOld: [STUCK, 60_000], expectNew: [FB30_MSG, 300_000], reason: 'still_posting', waited: true },
  { id: 'bài có video: hết 180 giây còn "Đang đăng", đóng ở giây 240 → thành công',
    timeline: [[0, posting], [240_000, { closed: true }]], video: true,
    expectOld: ['Form đăng bài chưa đóng sau 180 giây', 180_000], expectNew: ['ok', 240_000], waited: true },
  { id: 'bài có video: 5 phút vẫn "Đang đăng" → FB30 ở giây 300 (không phải 180 + 300)',
    timeline: [[0, posting]], video: true, expectOld: ['Form đăng bài chưa đóng sau 180 giây', 180_000], expectNew: [FB30_MSG, 300_000],
    reason: 'still_posting', waited: true },
  // Không còn "Đang đăng" thì báo như cũ
  { id: 'hết "Đang đăng" ở giây 75, hộp còn mở, không chữ đỏ → FB42 ở giây 75,5 (thấy mất 2 vòng liền), câu ghi đúng số giây',
    timeline: [[0, posting], [75_000, {}]], expectOld: [STUCK, 60_000], expectNew: ['Form đăng bài chưa đóng sau 76 giây', 75_500], waited: true },
  { id: '"Đang đăng" biến mất một nhịp rồi hộp đóng (lúc hộp đang đóng) → thành công, không báo nhầm',
    timeline: [[0, posting], [75_000, {}], [75_500, { closed: true }]], expectOld: [STUCK, 60_000], expectNew: ['ok', 75_500], waited: true },
  { id: '"Đang đăng" biến mất một nhịp rồi hiện lại, đóng ở giây 90 → thành công',
    timeline: [[0, posting], [75_000, {}], [75_500, posting], [90_000, { closed: true }]], expectOld: [STUCK, 60_000], expectNew: ['ok', 90_000], waited: true },
  { id: 'không "Đang đăng", không chữ đỏ → FB42 ở giây 60 như cũ',
    timeline: [[0, {}]], expectOld: [STUCK, 60_000], expectNew: [STUCK, 60_000] },
  { id: '"Đang đăng" ở giây 20 rồi hết (hộp còn mở) trước hạn → FB42 ở giây 60 như cũ',
    timeline: [[0, posting], [20_000, {}]], expectOld: [STUCK, 60_000], expectNew: [STUCK, 60_000] },
  { id: 'lớp "Đang đăng" bị ẩn (display:none) → FB42 ở giây 60 như cũ',
    timeline: [[0, { overlay: POSTING_HIDDEN }]], expectOld: [STUCK, 60_000], expectNew: [STUCK, 60_000] },
  { id: 'chữ "Đang đăng" nằm trong nội dung bài khách gõ → FB42 ở giây 60 như cũ',
    timeline: [[0, { body: 'Đang đăng tuyển nhân viên' }]], expectOld: [STUCK, 60_000], expectNew: [STUCK, 60_000] },
  { id: 'hộp đóng ở giây 5 → thành công như cũ',
    timeline: [[0, posting], [5_000, { closed: true }]], expectOld: ['ok', 5_000], expectNew: ['ok', 5_000] },
  // Chữ đỏ hiện trong lúc chờ thêm
  { id: 'đang chờ thêm thì hết "Đang đăng" và có chữ đỏ "gặp sự cố" ở giây 100 → FB48',
    timeline: [[0, posting], [100_000, { notice: NOTICES.request }]], expectOld: [STUCK, 60_000], expectNew: [FB48_MSG, 100_500], waited: true },
  { id: 'như trên, trang nhóm có băng quản trị viên giới hạn → FB54',
    timeline: [[0, { ...posting, banner: true }], [100_000, { notice: NOTICES.request, banner: true }]], expectOld: [STUCK, 60_000], expectNew: [FB54_MSG, 100_500], waited: true },
  { id: 'đang chờ thêm thì có chữ giới hạn tần suất → FB02 sau 2 vòng như V673',
    timeline: [[0, posting], [100_000, { notice: NOTICES.rate }]], expectOld: [STUCK, 60_000], expectNew: [FB02_MSG, 100_500] },
  { id: 'đang chờ thêm thì có "Không thể tải file" (còn "Đang đăng") → FB56, không chờ tiếp',
    timeline: [[0, posting], [100_000, { ...posting, notice: NOTICES.upload }]], expectOld: [STUCK, 60_000], expectNew: [FB56_MSG, 100_500], waited: true },
  { id: 'đang chờ thêm thì có chữ "tạm thời bị chặn" → FB05',
    timeline: [[0, posting], [100_000, { notice: NOTICES.blocked }]], expectOld: [STUCK, 60_000], expectNew: [FB05_MSG, 100_500], reason: 'temporarily_blocked', waited: true },
  // Mã cũ giữ nguyên
  { id: '"Không thể tải file" + "Đang đăng" lúc hết hạn → FB56 ở giây 60 như V685 (không chờ thêm)',
    timeline: [[0, { ...posting, notice: NOTICES.upload }]], expectOld: [FB56_MSG, 60_000], expectNew: [FB56_MSG, 60_000] },
  { id: 'chữ đỏ "gặp sự cố" còn hiện cùng "Đang đăng" lúc hết hạn → FB48 ở giây 60 như cũ (có chữ đỏ thì không chờ thêm)',
    timeline: [[0, { ...posting, notice: NOTICES.request }]], expectOld: [FB48_MSG, 60_000], expectNew: [FB48_MSG, 60_000] },
  { id: 'chữ giới hạn quyền truy cập còn hiện cùng "Đang đăng" lúc hết hạn → FB50 ở giây 60 như cũ',
    timeline: [[0, { ...posting, notice: NOTICES.access }]], expectOld: [FB50_MSG, 60_000], expectNew: [FB50_MSG, 60_000] },
  { id: 'đang chờ thêm thì chữ "tạm thời bị chặn" hiện mà "Đang đăng" vẫn còn → FB05 ngay, không chờ đủ 5 phút',
    timeline: [[0, posting], [100_000, { ...posting, notice: NOTICES.blocked }]], expectOld: [STUCK, 60_000], expectNew: [FB05_MSG, 100_500],
    reason: 'temporarily_blocked', waited: true },
  { id: '"Không thể tải file", không "Đang đăng" → FB49 như cũ',
    timeline: [[0, { notice: NOTICES.upload }]], expectOld: [FB49_MSG, 60_000], expectNew: [FB49_MSG, 60_000] },
  { id: 'chữ đỏ "gặp sự cố" → FB48 như cũ', timeline: [[0, { notice: NOTICES.request }]], expectOld: [FB48_MSG, 60_000], expectNew: [FB48_MSG, 60_000] },
  { id: 'chữ đỏ "gặp sự cố" + băng → FB54 như cũ',
    timeline: [[0, { notice: NOTICES.request, banner: true }]], expectOld: [FB54_MSG, 60_000], expectNew: [FB54_MSG, 60_000] },
  { id: 'chữ giới hạn quyền truy cập → FB50 như cũ', timeline: [[0, { notice: NOTICES.access }]], expectOld: [FB50_MSG, 60_000], expectNew: [FB50_MSG, 60_000] },
  { id: 'chữ giới hạn tần suất → FB02 sớm như V673', timeline: [[0, { notice: NOTICES.rate }]], expectOld: [FB02_MSG, 3_500], expectNew: [FB02_MSG, 3_500] },
  // Hai chữ đỏ mới
  { id: 'tổ chức 2163: "Bạn tạm thời bị chặn thực hiện thao tác này" → bản cũ FB42, bản mới FB05',
    timeline: [[0, { notice: NOTICES.blocked }]], expectOld: [STUCK, 60_000], expectNew: [FB05_MSG, 60_000], reason: 'temporarily_blocked' },
  { id: 'tổ chức 1673: "Network request timed out" → bản cũ FB42, bản mới FB30',
    timeline: [[0, { notice: NOTICES.network }]], expectOld: [STUCK, 60_000], expectNew: [FB30_MSG, 60_000], reason: 'network_timeout' },
  { id: '"tạm thời bị chặn" cùng chữ "gặp sự cố" → FB05 (nói đúng nguyên nhân hơn)',
    timeline: [[0, { notice: NOTICES.request + NOTICES.blocked }]], expectOld: [FB48_MSG, 60_000], expectNew: [FB05_MSG, 60_000], reason: 'temporarily_blocked' },
  { id: 'hai câu đó nằm trong nội dung bài khách gõ → FB42 như cũ',
    timeline: [[0, { body: `${BLOCKED_TEXT}. ${NETWORK_TEXT}` }]], expectOld: [STUCK, 60_000], expectNew: [STUCK, 60_000] },
  { id: 'hai câu đó nằm trong bài của người khác trên trang nhóm → FB42 như cũ',
    timeline: [[0, { feed: `<div role="article"><div>${BLOCKED_TEXT}</div><div>${NETWORK_TEXT}</div></div>` }]], expectOld: [STUCK, 60_000], expectNew: [STUCK, 60_000] },
  // Bị ngắt lúc đang chờ thêm
  { id: 'khách thoát app lúc đang chờ thêm (giây 100) → dừng ngay, không báo lỗi đăng bài',
    timeline: [[0, posting]], abortAt: 100_000, expectOld: [STUCK, 60_000], expectNew: ['throw:Block bị huỷ trước khi sleep', 100_000] }
]

function blockRunner(pw, elements) {
  return async (code, kase, html = pageHtml) => {
    const t0 = 1_800_000_000_000
    const clock = { now: t0 + CLICK_MS }
    const timeline = kase.timeline.map(([at, page]) => [t0 + at, page])
    const signal = { aborted: false }
    let shown = null
    const render = async () => {
      let next = null
      for (const [at, page] of timeline) if (at <= clock.now) next = page
      if (next && next !== shown) { await pw.setContent(html(next)); shown = next }
      if (kase.abortAt !== undefined && clock.now - t0 >= kase.abortAt) signal.aborted = true
    }
    await render()
    let evaluations = 0
    const page = { evaluate: (body, ...args) => { evaluations++; return pw.evaluate(`(async function() { var __args = ${JSON.stringify(args)}; ${body} })()`) } }
    const helpers = {
      element: async n => { if (!elements.has(n)) throw new Error(`Element không tìm thấy: ${n}`); return elements.get(n) },
      sleep: async (ms, sig) => {
        if (sig?.aborted) throw new Error('Block bị huỷ trước khi sleep')
        clock.now += Number(ms)
        await render()
        if (sig?.aborted) throw new Error('Block bị huỷ trước khi sleep')
      },
      log: () => undefined
    }
    const FakeDate = { now: () => clock.now }
    const vars = { images: kase.video ? ['C:/video/clip.mp4'] : [], facebookPostPublishStartedAt: t0 }
    const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor
    const at = () => clock.now - t0
    try {
      const out = await new AsyncFunction('page', 'helpers', 'vars', 'input', 'signal', 'Date', code)(page, helpers, vars, {}, signal, FakeDate)
      return { result: out.ok === true ? 'ok' : out.message, at: at(), out, vars, evaluations }
    } catch (error) {
      return { result: `throw:${error.message}`, at: at(), vars, evaluations }
    }
  }
}

async function chromiumChecks() {
  const { chromium } = require('playwright')
  const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH, args: ['--no-sandbox'] } : {})
  const pw = await browser.newPage()
  const elements = new Map([...LIVE.elements.map(e => [e.name, e.xpath]), ...V.ELEMENTS.map(e => [e.name, e.xpath])])
  const runBlock = blockRunner(pw, elements)
  const count = async (html, xpath) => {
    await pw.setContent(html)
    return pw.evaluate(x => document.evaluate(x, document, null, XPathResult.ORDERED_NODE_SNAPSHOT_TYPE, null).snapshotLength, xpath)
  }
  try {
    await check('hai XPath mới khớp chữ đỏ trong hộp, không khớp ô soạn / bài trên trang / nhau', async () => {
      const [blocked, network] = V.ELEMENTS.map(e => e.xpath)
      assert.equal(await count(pageHtml({ notice: NOTICES.blocked }), blocked), 1)
      assert.equal(await count(pageHtml({ notice: NOTICES.blocked }), network), 0)
      assert.equal(await count(pageHtml({ notice: NOTICES.network }), network), 1)
      assert.equal(await count(pageHtml({ notice: NOTICES.network }), blocked), 0)
      for (const x of [blocked, network]) {
        assert.equal(await count(pageHtml({ body: `${BLOCKED_TEXT} ${NETWORK_TEXT}` }), x), 0)
        assert.equal(await count(pageHtml({ feed: `<div role="article">${BLOCKED_TEXT} ${NETWORK_TEXT}</div>` }), x), 0)
      }
    })
    for (const kase of CASES) {
      await check(`block 2871: ${kase.id}`, async () => {
        const oldRun = await runBlock(LIVE.block.code, kase)
        const newRun = await runBlock(V.NEW_CODE, kase)
        assert.deepEqual([oldRun.result, oldRun.at], kase.expectOld, 'bản V685 (đang chạy)')
        assert.deepEqual([newRun.result, newRun.at], kase.expectNew, 'bản V703')
        if (newRun.result === 'ok') assert.equal(newRun.vars.groupPostSubmitted, true)
        if (newRun.out) {
          assert.equal(newRun.out.waitMs, newRun.at)
          assert.equal(newRun.out.postingWaited, Boolean(kase.waited))
          assert.equal(newRun.out.reason, kase.reason)
          assert.equal(newRun.out.publishTimeoutMs, kase.video ? 180_000 : 60_000)
          assert.equal(newRun.out.posted, newRun.result === 'ok')
          if (newRun.result !== 'ok') {
            assert.equal(newRun.out.ok, false, 'trả ok:false (không ném) để có dòng "thất bại" + ảnh lỗi')
            assert.equal(newRun.vars.groupPostSubmitted, false)
          }
        }
      })
    }

    const dir = process.env.V703_DOMS
    if (dir) {
      // DOM thật của lượt lỗi (giải nén ở scratchpad, có dữ liệu khách nên không đưa vào repo). Không có CSS của Facebook nên mọi phần tử đều hiện.
      const summary = {}
      for (const file of fs.readdirSync(dir).filter(f => f.endsWith('.html')).sort()) {
        const real = fs.readFileSync(path.join(dir, file), 'utf8')
        const n = {}
        for (const [key, name] of [['posting', 'GroupPostPostingNotice'], ['upload', 'GroupPostUploadFailedNotice'], ['request', 'GroupPostRequestFailedNotice'],
          ['submit', 'GroupPostSubmitButtonAfterClick'], ['blocked', V.ELEMENTS[0].name], ['network', V.ELEMENTS[1].name]]) n[key] = await count(real, elements.get(name))
        const expected = !n.submit ? 'ok' : n.upload ? (n.posting ? FB56_MSG : FB49_MSG) : n.blocked ? FB05_MSG : n.request ? FB48_MSG
          : n.network ? FB30_MSG : n.posting ? FB30_MSG : STUCK
        await check(`DOM thật ${file}: ${JSON.stringify(n)} → ${expected}`, async () => {
          const html = page => page.closed ? pageHtml({ closed: true }) : real
          const oldRun = await runBlock(LIVE.block.code, { timeline: [[0, {}]] }, html)
          const newRun = await runBlock(V.NEW_CODE, { timeline: [[0, {}]] }, html)
          assert.equal(newRun.result, expected, `bản V703 (bản cũ ${oldRun.result})`)
          if (expected !== FB30_MSG && expected !== FB05_MSG) assert.deepEqual([newRun.result, newRun.at], [oldRun.result, oldRun.at], 'giữ như bản đang chạy')
          summary[`${oldRun.result} → ${newRun.result} @${newRun.at}`] = (summary[`${oldRun.result} → ${newRun.result} @${newRun.at}`] || 0) + 1
          if (n.posting && !n.upload && !n.blocked && !n.network && n.submit) {
            const closing = { timeline: [[0, {}], [95_000, { closed: true }]] }
            const oldClose = await runBlock(LIVE.block.code, closing, html)
            const newClose = await runBlock(V.NEW_CODE, closing, html)
            assert.deepEqual([oldClose.result, oldClose.at], [STUCK, 60_000])
            assert.deepEqual([newClose.result, newClose.at], ['ok', 95_000], 'hộp đóng ở giây 95 → thành công')
          }
        })
      }
      console.log('DOM thật:', JSON.stringify(summary, null, 1))
    }
  } finally {
    await browser.close()
  }
}

async function main() {
  const only = process.env.V703_ONLY
  if (!only || only === 'sql') await sqlChecks()
  if (!only || only === 'fuzz') await fuzzChecks()
  if (!only || only === 'chromium') await chromiumChecks()
  console.log(`\n${passed} đạt, ${failed} lỗi (md5 migration ${md5(MIGRATION)})`)
  if (failed) process.exit(1)
}

main().catch(error => { console.error(error); process.exit(1) })
