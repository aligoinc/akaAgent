// Kiểm filterRequestNeverSent (src/main/data/filters/filterReadCoordinator.ts): bảng ca + postgrest-js thật của app (dò định dạng).
// Chạy bằng Node mà app đóng gói: ELECTRON_RUN_AS_NODE=1 node_modules/.bin/electron scripts/column-filters/not-sent-probe.cjs
// (node scripts/column-filters/not-sent-probe.cjs cũng chạy được).
'use strict'
const fs = require('node:fs')
const net = require('node:net')
const path = require('node:path')

const ROOT = path.resolve(__dirname, '../..')
const OUT = path.join(ROOT, 'node_modules', '.cache', 'not-sent-probe')

async function load() {
  const esbuild = require(require.resolve('esbuild', { paths: [ROOT] }))
  fs.mkdirSync(OUT, { recursive: true })
  const outfile = path.join(OUT, 'coordinator.cjs')
  await esbuild.build({
    entryPoints: [path.join(ROOT, 'src/main/data/filters/filterReadCoordinator.ts')],
    bundle: true, platform: 'node', format: 'cjs', target: 'node20', outfile, logLevel: 'silent',
  })
  return require(outfile)
}

const failures = []
const check = (ok, name, detail) => {
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${ok || detail === undefined ? '' : ' ' + JSON.stringify(detail)}`)
  if (!ok) failures.push(name)
}
const fetchFailed = (cause) => ({
  status: 0,
  error: {
    message: 'TypeError: fetch failed',
    details: `TypeError: fetch failed\n    at node:internal/deps/undici/undici:13510:13\n\nCaused by: ${cause}\nError: x\n    at y (node:net:1:1)`,
    code: '',
  },
})
const closedPort = () =>
  new Promise((resolve) => {
    const server = net.createServer()
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address()
      server.close(() => resolve(port))
    })
  })

async function main() {
  const { filterRequestNeverSent: neverSent, FilterReadCoordinator, FilterRequestNotSentError } = await load()
  console.log(`node ${process.versions.node}${process.versions.electron ? ` (Electron ${process.versions.electron})` : ''}`)

  for (const cause of [
    'Error: getaddrinfo ENOTFOUND no-such-host.invalid (ENOTFOUND)',
    'Error: getaddrinfo EAI_AGAIN db.example (EAI_AGAIN)',
    'Error: connect ECONNREFUSED 127.0.0.1:59321 (ECONNREFUSED)',
    'Error: connect EHOSTUNREACH 10.0.0.1:443 (EHOSTUNREACH)',
    'ConnectTimeoutError: Connect Timeout Error (attempted address: db.example:443, timeout: 10000ms) (UND_ERR_CONNECT_TIMEOUT)',
    'AggregateError:  (ECONNREFUSED)',
  ]) check(neverSent(fetchFailed(cause), false) === true, `never sent: ${cause}`)
  for (const cause of [
    'SocketError: other side closed (UND_ERR_SOCKET)',
    'Error: read ECONNRESET (ECONNRESET)',
    'Error: write EPIPE (EPIPE)',
    'Error: certificate has expired (CERT_HAS_EXPIRED)',
    'Error: connect ECONNREFUSED 127.0.0.1:59321',
  ]) check(neverSent(fetchFailed(cause), false) === false, `maybe sent: ${cause}`)
  const refused = fetchFailed('Error: connect ECONNREFUSED 127.0.0.1:59321 (ECONNREFUSED)')
  check(neverSent(refused, true) === false, 'aborted transport is never "not sent"')
  check(neverSent({ ...refused, status: 500 }, false) === false, 'HTTP status is never "not sent"')
  check(neverSent({ ...refused, error: { ...refused.error, code: '57014' } }, false) === false, 'error with code is never "not sent"')
  check(neverSent({ ...refused, error: { ...refused.error, message: 'AbortError: This operation was aborted' } }, false) === false, 'abort message is never "not sent"')
  // Desktop: lỗi làm mới token ném TypeError('fetch failed') không kèm nguyên nhân.
  check(neverSent({ status: 0, error: { message: 'TypeError: fetch failed', details: 'TypeError: fetch failed\n    at desktopFetch', code: '' } }, false) === false, 'bare fetch failed stays held')

  // Bộ điều phối trả chỗ ngay với FilterRequestNotSentError.
  {
    const reads = new FilterReadCoordinator({ concurrency: 1, pending: 4, deadlineMs: 5000, serverBudgetMs: 5000 })
    await reads.read('a', 'a', async () => { throw new FilterRequestNotSentError('transport') }).catch(() => {})
    const t0 = Date.now()
    await reads.read('b', 'b', async () => 1)
    check(Date.now() - t0 < 200, 'FilterRequestNotSentError frees the slot at once', { waited: Date.now() - t0 })
  }

  // Dò định dạng bằng postgrest-js thật (bản app đang dùng) + fetch của Node này.
  const { PostgrestClient } = require(require.resolve('@supabase/postgrest-js', { paths: [ROOT] }))
  const version = require(require.resolve('@supabase/postgrest-js/package.json', { paths: [ROOT] })).version
  console.log(`postgrest-js ${version}`)
  const port = await closedPort()
  for (const url of [`http://127.0.0.1:${port}`, 'http://no-such-host.invalid']) {
    const result = await new PostgrestClient(url).rpc('aka_agent_old_phone_campaigns_v1', {})
    check(neverSent(result, false) === true, `real client: ${url} is never sent`, result.error)
  }
  {
    const server = net.createServer((socket) => socket.once('data', () => socket.destroy()))
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
    const result = await new PostgrestClient(`http://127.0.0.1:${server.address().port}`).rpc('aka_agent_old_phone_campaigns_v1', {})
    server.close()
    check(result.status === 0 && neverSent(result, false) === false, 'real client: request sent then socket destroyed is maybe sent', result.error)
  }
  {
    const server = net.createServer(() => {})
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
    const ac = new AbortController()
    setTimeout(() => ac.abort(), 100)
    const result = await new PostgrestClient(`http://127.0.0.1:${server.address().port}`).rpc('x', {}).abortSignal(ac.signal)
    server.close()
    check(result.status === 0 && neverSent(result, ac.signal.aborted) === false, 'real client: hang + abort is maybe sent', result.error)
  }

  console.log(failures.length ? `\n${failures.length} FAIL` : '\nnot-sent-probe: tất cả đạt')
  process.exit(failures.length ? 1 : 0)
}

main().catch((e) => { console.error(e); process.exit(1) })
