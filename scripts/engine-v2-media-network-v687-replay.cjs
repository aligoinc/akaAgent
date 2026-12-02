// Phát lại thật cho V687: mọi tín hiệu lỗi engine đọc chỉ đọc từ production (gom theo tín hiệu) chạy qua phân loại trên bản sao danh mục
// production, trước và sau V687. Chỉ in mã và số đếm, không in câu lỗi của khách. Không chạm DB thật.
//   CHAT_REPO=<akaAgentChatApi> LC_ALL=C node scripts/engine-v2-media-network-v687-replay.cjs <catalog.json> <signals.json> [signals2.json…]
// catalog.json: scripts/engine-v2-facebook/export-engine-catalog.cjs. signals.json: đầu ra `supabase db query --linked -o json` của câu ghi ở
// đầu scripts/engine-v2-facebook/v659-replay.cjs (cột j). Tệp tín hiệu để thư mục tạm, không commit.
'use strict'
const fs = require('node:fs')
const { startCluster } = require('./fixtures/campaign-outcome-engine/pg-fixture.cjs')
const { makeReplicaBuilder } = require('./engine-v2-facebook/catalog-replica.cjs')
const V687 = require('./build-v687-sql.cjs')
const [catalogFile, ...files] = process.argv.slice(2)
if (!catalogFile || files.length === 0) { console.error('Cần catalog.json và signals.json'); process.exit(1) }
const load = file => { const t = fs.readFileSync(file, 'utf8'); const j = JSON.parse(t.slice(t.indexOf('{'), t.lastIndexOf('}') + 1)); return j.rows[0].j }

async function main() {
  const { connect, stop } = startCluster({ port: Number(process.env.V687_REPLAY_PORT || 55690), label: 'aka-v687-replay-', timeoutMs: 600_000 })
  const db = await connect()
  let bad = 0
  try {
    await makeReplicaBuilder(JSON.parse(fs.readFileSync(catalogFile, 'utf8')))(db)
    await db.query('SET check_function_bodies = off')
    // Mã và chính sách mới, nguyên văn migration (hàm phân loại thay qua lại bên dưới).
    await db.query(V687.migration.slice(V687.migration.indexOf('INSERT INTO public.auto_error'), V687.migration.indexOf('CREATE OR REPLACE FUNCTION')))
    for (const file of files) {
      const signals = load(file).map(([action, phase, runtime, , kind, code, errorCode, message, current, n, , campaigns]) =>
        ({ platform: action.startsWith('fb_') ? 'facebook' : 'zalo', action, phase, runtime, current, n, campaigns, signal: { kind, code, errorCode, message } }))
      const decide = async () => {
        const { rows } = await db.query(`SELECT (c->>'i')::int i, s.error_code code, s.matched_by FROM jsonb_array_elements($1::jsonb) c
          LEFT JOIN LATERAL public.aka_agent_engine_classify_signal(c->>'platform', c->>'action', c->>'phase', c->'signal') s ON true`,
        [JSON.stringify(signals.map((s, i) => ({ i, platform: s.platform, action: s.action, phase: s.phase, signal: s.signal })))])
        const out = []; for (const r of rows) out[r.i] = r; return out
      }
      await db.query(V687.OLD)
      const before = await decide()
      await db.query(V687.NEW)
      const t0 = Date.now()
      const after = await decide()
      const ms = Date.now() - t0
      const total = signals.reduce((a, s) => a + Number(s.n), 0)
      const same = signals.reduce((a, s, i) => a + (before[i]?.code === s.current ? Number(s.n) : 0), 0)
      const changes = new Map()
      signals.forEach((s, i) => {
        if (before[i]?.code === after[i]?.code) return
        const key = `${s.platform} ${s.runtime} ${s.phase}: ${before[i]?.code} → ${after[i]?.code}`
        const v = changes.get(key) ?? { n: 0, signals: 0 }; v.n += Number(s.n); v.signals++; changes.set(key, v)
        if (after[i]?.code !== V687.RETRY || before[i]?.code !== V687.MEDIA_CODE || s.phase !== 'before_send') { bad++; console.log('NGOÀI DỰ KIẾN', key) }
      })
      const stay = new Map()
      signals.forEach((s, i) => {
        if (![V687.MEDIA_CODE, 'err_media_local_file_missing'].includes(after[i]?.code)) return
        const reason = (String(s.signal.message ?? '').match(/(local path không tồn tại và không có cloud URL|chỉ hỗ trợ tối đa|chỉ có local path|không có local path hoặc cloud URL|HTTP \d+|kích thước ảnh|cloud URL không tải được)/) || [])[1] ?? '(khác)'
        stay.set(`${after[i].code}: ${reason}`, (stay.get(`${after[i].code}: ${reason}`) ?? 0) + Number(s.n))
      })
      console.log(`\n${file.split('/').pop()}: ${total} lượt / ${signals.length} tín hiệu; bản sao trước V687 ra đúng mã production ${same}/${total}; phân loại ${ms} ms`)
      for (const [k, v] of changes) console.log(`  đổi  ${k}: ${v.n} lượt (${v.signals} tín hiệu)`)
      for (const [k, n] of stay) console.log(`  giữ  ${k}: ${n} lượt`)
    }
  } finally { await db.end().catch(() => {}); await stop() }
  console.log(bad ? `\n${bad} thay đổi ngoài dự kiến` : '\n0 thay đổi ngoài dự kiến')
  process.exit(bad ? 1 : 0)
}
main().catch(error => { console.error(error); process.exit(1) })
