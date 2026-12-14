// Self-check of the UI fuzz harness: every mutant (build.cjs MUTANTS) must be flagged, the clean build must stay clean under CPU load.
//   node scripts/campaign-history-data/ui-fuzz/selfcheck.cjs [--load N] [--clean-runs 3] [--only <mutant>|clean]
// Exit code 1 when a mutant is not caught or the clean build has a finding. Needs the WebApp checkout (WEBAPP_REPO, default ../akaAgentWebApp).
const { spawn } = require('node:child_process')
const { mkdtempSync, readFileSync, existsSync } = require('node:fs')
const { join } = require('node:path')
const { cpus } = require('node:os')

const argv = process.argv.slice(2)
const arg = (name, def) => { const i = argv.indexOf(`--${name}`); return i >= 0 ? argv[i + 1] : def }
const LOAD = Number(arg('load', String(Math.max(2, cpus().length * 2))))
const CLEAN_RUNS = Number(arg('clean-runs', '3'))
const ONLY = arg('only', null)
const ROUND = join(__dirname, 'round.cjs')
const BASE = mkdtempSync(join(process.env.CHD_FUZZ_SHOTS || '/tmp/claude-0/s/121971223991/scratchpad', 'chd-selfcheck-'))

// Each mutant: platform, seeds tried in order until caught, sequences per run, finding kinds that count as caught.
const MUTANT_CASES = [
  { mutant: 'desktop_stuck_page', platform: 'desktop', seeds: [4, 5, 6], sequences: 2, expect: ['stuck_loading'] },
  { mutant: 'desktop_stuck_summary', platform: 'desktop', seeds: [4, 5, 6], sequences: 2, expect: ['stuck_loading'] },
  { mutant: 'web_stuck_read', platform: 'web', seeds: [4, 5, 6], sequences: 2, expect: ['stuck_loading'] },
  // The number boxes exist only in the customer view (remarketing / view switch): try a few seeds with more sequences.
  { mutant: 'no_clamp', platform: 'all', seeds: [4, 5, 6], sequences: 4, weights: 'actCustomer:40,actGroupBy:10', expect: ['ui_sent_invalid_request', 'customer_number_mismatch'] },
]
// Clean runs under load: the old flake reproducer (seed 4 desktop seq 7) plus short full runs of both platforms.
const CLEAN_CASES = [
  ...Array.from({ length: CLEAN_RUNS }, () => ({ platform: 'desktop', seed: 4, args: ['--only-seq', '7'] })),
  { platform: 'all', seed: 4, args: ['--sequences', '2'] },
]

function runRound({ platform, seed, args = [], mutant, weights }) {
  const shots = mkdtempSync(join(BASE, `${mutant || 'clean'}-s${seed}-`))
  const env = { ...process.env, CHD_FUZZ_SHOTS: shots, CHD_FUZZ_NO_LAYOUT: '1' }
  if (mutant) env.CHD_FUZZ_MUTANT = mutant
  else delete env.CHD_FUZZ_MUTANT
  if (weights) env.CHD_FUZZ_WEIGHTS = weights
  else delete env.CHD_FUZZ_WEIGHTS
  return new Promise(resolve => {
    const started = Date.now()
    const child = spawn(process.execPath, [ROUND, '--seed', String(seed), '--platform', platform, ...args], { env, stdio: ['ignore', 'pipe', 'pipe'] })
    let out = ''
    child.stdout.on('data', d => { out += d })
    child.stderr.on('data', d => { out += d })
    child.on('exit', code => {
      const report = join(shots, `report-seed-${seed}-${platform}.json`)
      const findings = existsSync(report) ? JSON.parse(readFileSync(report, 'utf8')) : null
      resolve({ code, findings, out, seconds: Math.round((Date.now() - started) / 1000), shots })
    })
  })
}

function startLoad(n) {
  const kids = []
  for (let i = 0; i < n; i++) kids.push(spawn(process.execPath, ['-e', 'for(;;){}'], { stdio: 'ignore' }))
  return () => { for (const k of kids) { try { k.kill('SIGKILL') } catch { /* gone */ } } }
}

async function main() {
  const failures = []
  for (const c of MUTANT_CASES) {
    if (ONLY && ONLY !== c.mutant) continue
    let caught = null
    for (const seed of c.seeds) {
      const res = await runRound({ platform: c.platform, seed, args: ['--sequences', String(c.sequences)], mutant: c.mutant, weights: c.weights })
      if (!res.findings) { failures.push(`${c.mutant}: round.cjs failed to run (exit ${res.code})\n${res.out.slice(-1500)}`); break }
      const kinds = {}
      for (const f of res.findings) kinds[f.kind] = (kinds[f.kind] || 0) + 1
      const hit = c.expect.filter(k => kinds[k])
      console.log(`mutant ${c.mutant} seed ${seed} (${res.seconds}s): ${JSON.stringify(kinds)}`)
      if (hit.length) { caught = { seed, kinds }; break }
    }
    if (caught) console.log(`  CAUGHT ${c.mutant}`)
    else if (!failures.some(f => f.startsWith(c.mutant))) failures.push(`${c.mutant}: not caught (expected one of ${c.expect.join(', ')})`)
  }
  if (!ONLY || ONLY === 'clean') {
    console.log(`clean build under load (${LOAD} busy-loop processes)`)
    const stop = startLoad(LOAD)
    const onSignal = () => { stop(); process.exit(130) }
    process.on('SIGINT', onSignal)
    process.on('SIGTERM', onSignal)
    try {
      for (const c of CLEAN_CASES) {
        const res = await runRound(c)
        const n = res.findings ? res.findings.length : null
        console.log(`clean seed ${c.seed} ${c.platform} ${c.args.join(' ')} (${res.seconds}s): ${n === null ? `did not run (exit ${res.code})` : `${n} finding(s)`}`)
        if (n === null) failures.push(`clean run did not run (exit ${res.code})\n${res.out.slice(-1500)}`)
        else if (n) failures.push(`clean run seed ${c.seed} ${c.platform}: ${JSON.stringify(res.findings.map(f => f.kind))} (shots ${res.shots})`)
      }
    } finally { stop() }
  }
  console.log(failures.length ? `\nSELFCHECK FAILED\n- ${failures.join('\n- ')}` : '\nselfcheck ok')
  process.exit(failures.length ? 1 : 0)
}

main().catch(e => { console.error(e); process.exit(2) })
