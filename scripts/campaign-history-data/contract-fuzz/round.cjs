// Fuzz / differential round for "Lấy data từ chiến dịch cũ": shared contract (+ V786 on PG16), engine UID reuse gate, Desktop IPC handler.
// Run: node scripts/campaign-history-data/contract-fuzz/round.cjs --seed N [--only contract,engine,desktop] [--cases K] [--no-db]
// Exit 1 when any finding is recorded. Findings that are already known/accepted can be listed in KNOWN (key prefix) to keep the exit code
// meaningful for later rounds: CH_FUZZ_KNOWN=key1,key2.
'use strict'
const { rng, parseArgs, findings } = require('./lib.cjs')

let completed = false
process.on('exit', code => { if (!completed && code === 0) { console.error('round ended before completion (unsettled promise, empty event loop)'); process.exitCode = 3 } })

async function main() {
  const opts = parseArgs(process.argv.slice(2))
  const F = findings()
  const summary = {}
  const targets = opts.only ?? ['contract', 'engine', 'desktop']
  for (const t of targets) {
    const r = rng(opts.seed * 1000 + t.length)
    const started = Date.now()
    summary[t] = await require(`./${t}.cjs`).run(r, F, opts)
    summary[t].ms = Date.now() - started
  }
  const known = String(process.env.CH_FUZZ_KNOWN || '').split(',').filter(Boolean)
  const fresh = F.list.filter(f => !known.some(k => f.key.startsWith(k)))
  console.log(JSON.stringify({ seed: opts.seed, summary }, null, 1))
  for (const f of F.list) {
    console.log(`\n[${known.some(k => f.key.startsWith(k)) ? 'known' : 'FINDING'}] ${f.key} x${f.count}: ${f.description}`)
    for (const e of f.examples) console.log('   e.g.', JSON.stringify(e).slice(0, 600))
  }
  console.log(`\nseed ${opts.seed}: ${F.list.length} finding keys (${fresh.length} not in CH_FUZZ_KNOWN)`)
  completed = true
  process.exit(fresh.length ? 1 : 0)
}

main().catch(error => { console.error(error); process.exit(2) })
