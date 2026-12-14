// Bộ đọc khách hàng cũ của Desktop (src/main/data/filters/oldPhoneCustomers.ts) với bộ điều phối thật và RPC giả chạy như
// postgrest-js: câu lệnh DB chạy theo nhịp của nó, huỷ HTTP thì trả status 0 ngay.
// Chạy: node scripts/old-phone-customers/reader-smoke.cjs
'use strict'
const fs = require('node:fs')
const path = require('node:path')

const ROOT = path.resolve(__dirname, '../..')
const OUT_DIR = process.env.OLD_PHONE_SMOKE_TMP || path.join(ROOT, 'node_modules', '.cache', 'old-phone-reader-smoke')
const STATEMENT_MS = 400
const BUDGET_MS = 3000
const H = (globalThis.__oldPhoneSmoke = { policy: null, user: { staffId: 77, organizationId: 9 }, listeners: [], calls: [], outcome: null })

async function build() {
  const esbuild = require(require.resolve('esbuild', { paths: [ROOT] }))
  fs.mkdirSync(OUT_DIR, { recursive: true })
  const outfile = path.join(OUT_DIR, 'reader.cjs')
  const filters = path.join(ROOT, 'src/main/data/filters')
  const stubs = {
    '../currentUser': {
      contents: `export const requireCurrentUser = () => globalThis.__oldPhoneSmoke.user
        export const onCurrentUserSessionChanged = (cb) => { globalThis.__oldPhoneSmoke.listeners.push(cb); return () => {} }`,
    },
    '../supabaseClient': {
      contents: `export const getSupabaseClient = () => ({ rpc(name, args) { return { abortSignal(signal) {
          const H = globalThis.__oldPhoneSmoke
          const call = { name, args, startedAt: Date.now(), signal }
          H.calls.push(call)
          return H.outcome(call) } } } })`,
    },
    // Bộ điều phối thật, cùng tệp với bộ đọc import (esbuild gộp một bản nên cùng lớp lỗi).
    './dataColumnReadService': {
      contents: `import { FilterReadCoordinator } from ${JSON.stringify(path.join(filters, 'filterReadCoordinator.ts'))}
        export const columnReads = new FilterReadCoordinator(globalThis.__oldPhoneSmoke.policy)`,
      resolveDir: filters,
    },
  }
  await esbuild.build({
    entryPoints: [path.join(filters, 'oldPhoneCustomers.ts')],
    bundle: true,
    platform: 'node',
    format: 'cjs',
    target: 'node20',
    outfile,
    logLevel: 'silent',
    packages: 'external',
    plugins: [
      {
        name: 'stubs',
        setup(b) {
          b.onResolve({ filter: /.*/ }, (a) => (stubs[a.path] && a.importer.endsWith('oldPhoneCustomers.ts') ? { path: a.path, namespace: 'stub' } : undefined))
          b.onLoad({ filter: /.*/, namespace: 'stub' }, (a) => ({ ...stubs[a.path], loader: 'ts' }))
        },
      },
    ],
  })
  return outfile
}

const today = new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10)
const scope = { from: today, to: today, campaignIds: [] }
const BATCH = { total: 1, done: 1, customerCampaigns: 0, messages: 0, missing: 0, accounts: [], rows: [], cursor: null, asOf: today }
const CATALOG = { rows: [], accounts: [], total: 0 }
const dataFor = (name) => (name === 'aka_agent_old_phone_campaigns_v1' ? CATALOG : BATCH)
const campaigns = (search = '') => ({ op: 'campaigns', id: 'form', search, offset: 0, kind: 'all', scope })
const step = (id) => ({ op: 'step', id, step: 0, scope })
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

/** Câu lệnh DB: xong sau `ms` (không xong sớm khi client huỷ); huỷ HTTP thì postgrest-js trả status 0 ngay. */
const statement = (ms = STATEMENT_MS, answer) => (call) =>
  new Promise((resolve) => {
    const t = setTimeout(() => resolve(answer ? answer(call) : { status: 200, data: dataFor(call.name), error: null }), ms)
    call.signal.addEventListener('abort', () => {
      clearTimeout(t)
      resolve({ status: 0, data: null, error: { message: 'AbortError: This operation was aborted', details: '', hint: '', code: '' } })
    })
  })

let fileCounter = 0
function fresh(file, policy) {
  H.policy = policy
  H.listeners = []
  H.calls = []
  // Mỗi ca một bản mới của module (bộ điều phối + bộ nhớ tạm mới).
  const copy = path.join(OUT_DIR, `reader-${++fileCounter}.cjs`)
  fs.copyFileSync(file, copy)
  return require(copy)
}

const failures = []
const check = (ok, name, detail) => {
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ' ' + JSON.stringify(detail) : ''}`)
  if (!ok) failures.push(name)
}

async function main() {
  const file = await build()
  const text = await sharedText()

  // 1. Lượt bị thay trả chỗ đọc khi câu lệnh của nó xong, không giữ trọn ngân sách DB.
  {
    const M = fresh(file, { concurrency: 2, pending: 8, deadlineMs: 4000, serverBudgetMs: BUDGET_MS })
    H.outcome = statement()
    const t0 = Date.now()
    const first = [M.readOldPhoneCustomers(1, campaigns('a')), M.readOldPhoneCustomers(1, step('one'))]
    await sleep(20)
    const second = [M.readOldPhoneCustomers(1, campaigns('ab')), M.readOldPhoneCustomers(1, step('two'))]
    const firstRes = await Promise.all(first)
    const secondRes = await Promise.race([Promise.all(second), sleep(4500).then(() => 'pending')])
    const later = H.calls.slice(2).map((c) => c.startedAt - t0)
    check(
      later.length === 2 && later.every((ms) => ms >= STATEMENT_MS - 30 && ms <= STATEMENT_MS + 350),
      'superseded reads free their slots when their statements end',
      { later }
    )
    check(firstRes.every((r) => r.error === text.failed), 'superseded reads answer failed', firstRes)
    check(Array.isArray(secondRes) && secondRes[0].catalog && secondRes[1].progress, 'superseding reads return data', secondRes)
    if (secondRes === 'pending') await Promise.all(second)
  }

  // 2. 42501 của hàm DB hiện câu không có quyền.
  {
    const M = fresh(file, { concurrency: 1, pending: 8, deadlineMs: 4000, serverBudgetMs: BUDGET_MS })
    H.outcome = async () => ({ status: 403, data: null, error: { code: '42501', message: 'old_phone_account', details: null, hint: null } })
    const res = await M.readOldPhoneCustomers(1, campaigns())
    check(res.error === text.denied, '42501 answers denied', res)
  }

  // 3. Lỗi DB khác: câu chung, chỗ đọc trả ngay.
  {
    const M = fresh(file, { concurrency: 1, pending: 8, deadlineMs: 4000, serverBudgetMs: BUDGET_MS })
    H.outcome = async (call) =>
      H.calls.length === 1
        ? { status: 500, data: null, error: { code: '57014', message: 'canceling statement due to statement timeout', details: null, hint: null } }
        : { status: 200, data: dataFor(call.name), error: null }
    const t0 = Date.now()
    const res = await M.readOldPhoneCustomers(1, campaigns())
    const next = await M.readOldPhoneCustomers(2, campaigns())
    const startedAfter = H.calls[1] ? H.calls[1].startedAt - t0 : null
    check(res.error === text.failed, '57014 answers failed', res)
    check(next.catalog && startedAfter !== null && startedAfter < 300, 'DB error frees the slot at once', { startedAfter })
  }

  // 4. Status 0 mà không rõ yêu cầu đã rời máy chưa: giữ chỗ trọn ngân sách DB.
  {
    const M = fresh(file, { concurrency: 1, pending: 8, deadlineMs: 6000, serverBudgetMs: BUDGET_MS })
    H.outcome = async (call) =>
      H.calls.length === 1
        ? { status: 0, data: null, error: { message: 'TypeError: fetch failed', details: '', hint: '', code: '' } }
        : { status: 200, data: dataFor(call.name), error: null }
    const t0 = Date.now()
    const res = await M.readOldPhoneCustomers(1, campaigns())
    const next = await M.readOldPhoneCustomers(2, campaigns())
    const startedAfter = H.calls[1] ? H.calls[1].startedAt - t0 : null
    check(res.error === text.failed, 'status 0 answers failed', res)
    check(next.catalog && startedAfter !== null && startedAfter >= BUDGET_MS - 50, 'ambiguous status 0 holds the slot', { startedAfter })
  }

  // 4b. Status 0 mà yêu cầu chắc chắn chưa rời máy (không mở được kết nối): trả chỗ ngay, câu cho khách như cũ.
  {
    const M = fresh(file, { concurrency: 1, pending: 8, deadlineMs: 6000, serverBudgetMs: BUDGET_MS })
    const details =
      'TypeError: fetch failed\n    at node:internal/deps/undici/undici:13510:13\n\nCaused by: Error: connect ECONNREFUSED 127.0.0.1:59321 (ECONNREFUSED)\nError: connect ECONNREFUSED 127.0.0.1:59321\n    at TCPConnectWrap.afterConnect [as oncomplete] (node:net:1611:16)'
    H.outcome = async (call) =>
      H.calls.length === 1
        ? { status: 0, data: null, error: { message: 'TypeError: fetch failed', details, hint: '', code: '' } }
        : { status: 200, data: dataFor(call.name), error: null }
    const t0 = Date.now()
    const res = await M.readOldPhoneCustomers(1, campaigns())
    const next = await M.readOldPhoneCustomers(2, campaigns())
    const startedAfter = H.calls[1] ? H.calls[1].startedAt - t0 : null
    check(res.error === text.failed, 'never-sent status 0 answers failed', res)
    check(next.catalog && startedAfter !== null && startedAfter < 300, 'never-sent status 0 frees the slot at once', { startedAfter })
  }

  // 5. Đổi phiên giữa lúc câu lệnh chạy: không trả, không giữ kết quả cho phiên mới.
  {
    const M = fresh(file, { concurrency: 2, pending: 8, deadlineMs: 4000, serverBudgetMs: BUDGET_MS })
    H.outcome = statement()
    const running = M.readOldPhoneCustomers(1, campaigns())
    await sleep(50)
    for (const cb of H.listeners) cb()
    const res = await running
    check(res.error === text.failed || res.error === text.expired, 'session change while reading answers failed/expired', res)
    H.outcome = statement(10)
    const again = await M.readOldPhoneCustomers(1, campaigns())
    check(again.catalog && H.calls.length === 2, 'nothing cached for the new session', { calls: H.calls.length })
  }

  console.log(failures.length ? `\n${failures.length} FAIL` : '\nreader-smoke: tất cả đạt')
  process.exit(failures.length ? 1 : 0)
}

async function sharedText() {
  // Câu cho khách lấy từ hợp đồng dùng chung (không chép lại).
  const esbuild = require(require.resolve('esbuild', { paths: [ROOT] }))
  const outfile = path.join(OUT_DIR, 'shared.cjs')
  await esbuild.build({ entryPoints: [path.join(ROOT, 'src/shared/oldPhoneCustomers.ts')], bundle: true, platform: 'node', format: 'cjs', outfile, logLevel: 'silent' })
  return require(outfile).oldPhoneText
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
