// Shared helpers for the "Lấy data từ chiến dịch cũ" contract fuzz harness (seeded RNG, esbuild bundling, throwaway PG cluster).
'use strict'
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { spawnSync } = require('node:child_process')

const ROOT = path.resolve(__dirname, '../../..')
// Inside the repo so bundles resolve the repo's node_modules.
const SCRATCH = process.env.CH_FUZZ_TMP || path.join(ROOT, 'node_modules', '.cache', 'ch-contract-fuzz')
fs.mkdirSync(SCRATCH, { recursive: true })

function rng(seed) {
  let a = (Number(seed) >>> 0) || 1
  const next = () => {
    a = (a + 0x6D2B79F5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  const r = {
    next,
    int: (lo, hi) => lo + Math.floor(next() * (hi - lo + 1)),
    pick: xs => xs[Math.floor(next() * xs.length)],
    chance: p => next() < p,
    shuffle: xs => { const c = [...xs]; for (let i = c.length - 1; i > 0; i--) { const j = Math.floor(next() * (i + 1)); [c[i], c[j]] = [c[j], c[i]] } return c },
    digits: n => { let s = ''; for (let i = 0; i < n; i++) s += String(Math.floor(next() * 10)); return s },
  }
  return r
}

function parseArgs(argv) {
  const out = { seed: 1, cases: null, only: null, db: true }
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (a === '--seed') out.seed = Number(argv[++i])
    else if (a === '--cases') out.cases = Number(argv[++i])
    else if (a === '--only') out.only = String(argv[++i]).split(',')
    else if (a === '--no-db') out.db = false
  }
  return out
}

/** Bundle a TS entry to CJS. stubs: { 'import specifier substring' : 'module source' } (matched by exact specifier). */
async function bundle(entry, name, stubs = {}) {
  const esbuild = require(require.resolve('esbuild', { paths: [ROOT] }))
  const outfile = path.join(SCRATCH, `${name}.cjs`)
  await esbuild.build({
    entryPoints: [entry], bundle: true, platform: 'node', format: 'cjs', target: 'node20', outfile, logLevel: 'silent',
    packages: 'external',
    plugins: [{
      name: 'stubs',
      setup(b) {
        b.onResolve({ filter: /.*/ }, args => (Object.prototype.hasOwnProperty.call(stubs, args.path) ? { path: args.path, namespace: 'stub' } : undefined))
        b.onLoad({ filter: /.*/, namespace: 'stub' }, args => ({ contents: stubs[args.path], loader: 'js' }))
      }
    }]
  })
  delete require.cache[outfile]
  return require(outfile)
}

// ---- Throwaway PG16 cluster ---------------------------------------------------------------------------------------
const PGBIN = process.env.PGBIN || '/usr/lib/postgresql/16/bin'
const PG_MODULE = process.env.PG_MODULE || '/tmp/claude-0/s/121971223991/scratchpad/pgmod/node_modules/pg'

function startCluster() {
  const dir = fs.mkdtempSync(path.join('/tmp', 'chfz-pg-'))
  const asRoot = process.getuid && process.getuid() === 0
  const run = (bin, args, stdio = 'pipe') => {
    const cmd = asRoot ? 'runuser' : path.join(PGBIN, bin)
    const full = asRoot ? ['-u', 'postgres', '--', path.join(PGBIN, bin), ...args] : args
    const r = spawnSync(cmd, full, { encoding: 'utf8', stdio, env: { ...process.env, LC_ALL: 'C' } })
    if (r.status !== 0) throw new Error(`${bin} failed: ${r.stdout}\n${r.stderr}`)
    return r
  }
  if (asRoot) spawnSync('chown', ['postgres', dir])
  run('initdb', ['-D', `${dir}/data`, '-U', 'postgres', '-E', 'UTF8', '--no-locale'])
  // The server keeps inherited pipes open: log to a file and do not pipe pg_ctl output.
  run('pg_ctl', ['-D', `${dir}/data`, '-l', `${dir}/log`, '-o', `-k ${dir} -c listen_addresses=''`, '-w', 'start'], 'ignore')
  const stop = () => {
    try { run('pg_ctl', ['-D', `${dir}/data`, '-m', 'immediate', 'stop'], 'ignore') } catch { /* ignore */ }
    fs.rmSync(dir, { recursive: true, force: true })
  }
  const psql = file => {
    const r = spawnSync(path.join(PGBIN, 'psql'), ['-X', '-q', '-h', dir, '-U', 'postgres', '-v', 'ON_ERROR_STOP=1', '-f', file],
      { encoding: 'utf8', cwd: path.dirname(file) })
    if (r.status !== 0) throw new Error(`psql ${file}: ${r.stdout}\n${r.stderr}`)
  }
  const client = async () => {
    const { Client } = require(PG_MODULE)
    const c = new Client({ host: dir, user: 'postgres', database: 'postgres' })
    await c.connect()
    return c
  }
  let stopped = false
  const stopOnce = () => { if (!stopped) { stopped = true; stop() } }
  process.once('exit', stopOnce)
  for (const sig of ['SIGINT', 'SIGTERM']) process.once(sig, () => { stopOnce(); process.exit(130) })
  return { dir, stop: stopOnce, psql, client }
}

/** Findings collector. */
function findings() {
  const list = []
  const byKey = new Map()
  return {
    add(key, description, example) {
      const f = byKey.get(key)
      if (f) { f.count++; if (f.examples.length < 3) f.examples.push(example); return }
      const item = { key, description, count: 1, examples: [example] }
      byKey.set(key, item)
      list.push(item)
    },
    list,
  }
}

const show = v => {
  try { return JSON.stringify(v, (_k, x) => (typeof x === 'number' && !Number.isFinite(x) ? String(x) : typeof x === 'bigint' ? `${x}n` : x === undefined ? '__undefined__' : x)) } catch { return String(v) }
}

module.exports = { ROOT, SCRATCH, rng, parseArgs, bundle, startCluster, findings, show }
