#!/usr/bin/env node
// Thử lặp câu "giao một phần" theo loại tệp (V9 / migration V720 của docs/ZALO_VIDEO_SEND_PLAN.md):
//  1. Tách nguyên văn đoạn dựng câu (v_log := CASE ... END || v_log) khỏi thân report_v1 mới của V720, chạy trên PostgreSQL cục bộ với
//     bằng chứng ngẫu nhiên (đúng / sai kiểu / thiếu / hoa thường / khoảng trắng / bản app cũ không có mediaKind), so với quy tắc viết độc lập.
//  2. Lõi engine: loại tệp của tin (zaloMediaKindOf) với danh sách tệp ngẫu nhiên (tên lạ, data:, ?query, hoa thường) chỉ ra image / video / file,
//     và chữ ở dòng tiến trình "Zalo chưa nhận xong <loại>" (zaloMediaKindLabel) trùng chữ trong câu của DB cho cùng loại.
// Không chạm DB thật. Chạy: CHAT_REPO=<akaAgentChatApi> LC_ALL=C node scripts/zalo-video-fuzz/v720-fuzz.cjs [--seed N] [--cases 3000] [--dump f]
'use strict'
const fs = require('node:fs')
const path = require('node:path')
const esbuild = require('esbuild')

const ROOT = path.join(__dirname, '../..')
const arg = (name, def) => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? process.argv[i + 1] : def }
const SEED = Number(arg('seed', 1))
const CASES = Number(arg('cases', 3000))
const DUMP = arg('dump', '')
const PORT = Number(arg('port', 55900 + (SEED % 100)))

let state = (SEED * 2246822519) >>> 0 || 1
const rnd = () => { state ^= state << 13; state >>>= 0; state ^= state >>> 17; state ^= state << 5; state >>>= 0; return state / 4294967296 }
const pickOne = list => list[Math.floor(rnd() * list.length)]
const chance = p => rnd() < p

// Quy tắc (phương án mục V9): lõi mới gửi mediaKind đúng một trong ba giá trị thì câu theo loại; còn lại giữ hai câu cũ.
function oracle(evidence, log) {
  const ev = evidence && typeof evidence === 'object' && !Array.isArray(evidence) ? evidence : {}
  const asText = v => v === undefined || v === null ? null : typeof v === 'string' ? v : JSON.stringify(v)
  const kind = asText(ev.mediaKind)
  const stage = asText(ev.partialStage)
  const label = { image: 'ảnh', video: 'video', file: 'tệp' }[kind]
  const after = stage === 'media_after_content'
  if (label) return (after ? `Người nhận đã nhận chữ nhưng chưa nhận được ${label}. ` : `Người nhận đã nhận ${label} nhưng chưa nhận được chữ. `) + log
  return (after ? 'Đã gửi nội dung nhưng gửi file thất bại. ' : 'Người nhận đã nhận ảnh nhưng chưa nhận được chữ. ') + log
}

function randomEvidence() {
  const shape = rnd()
  if (shape < 0.04) return pickOne([null, [], 'video', 1, true])
  const ev = {}
  if (chance(0.85)) ev.mediaKind = pickOne(['image', 'video', 'file', 'image', 'video', 'file', 'Video', ' video', 'video ', 'IMAGE', 'other', '', null, 1, ['video'], { k: 'video' }, true, 'tệp', 'ảnh'])
  if (chance(0.9)) ev.partialStage = pickOne(['content_after_media', 'media_after_content', 'content_after_media', 'media_after_content', '', null, 'Media_after_content', 'x', 0])
  if (chance(0.3)) ev.partialDelivery = pickOne([true, false, 'true'])
  if (chance(0.2)) ev.sequence = pickOne(['media_then_content', 'content_then_media', 'combined'])
  return ev
}

function randomFileName() {
  const base = pickOne(['clip', 'Ảnh sản phẩm', 'a.b', 'video 01', '.hidden', 'x', 'C:\\media\\clip', '/tmp/media/file', 'https://r2.test/u/abc'])
  const ext = pickOne(['.mp4', '.MP4', '.mov', '.jpg', '.JPEG', '.png', '.webp', '.gif', '.pdf', '.docx', '.zip', '', '.', '.bin', '.mkv', '.heic', '.avi', '.3gp', '.webm'])
  const tail = pickOne(['', '', '', '?v=1', '#x', '?a=.mp4'])
  if (chance(0.04)) return pickOne(['data:image/png;base64,AAAA', 'data:video/mp4;base64,AAAA', 'data:image/jpeg,AA', ''])
  return base + ext + tail
}

async function main() {
  const { startCluster } = require(path.join(ROOT, 'scripts/fixtures/campaign-outcome-engine/pg-fixture.cjs'))
  const V720 = require(path.join(ROOT, 'scripts/build-v720-sql.cjs'))
  const def = V720.REPORT_NEW_DEF
  const start = def.indexOf('v_log := CASE', def.indexOf('V720:'))
  const end = def.indexOf('END || v_log;', start)
  if (start < 0 || end < 0) throw new Error('Không tách được đoạn dựng câu của V720 trong report_v1')
  const expr = def.slice(start + 'v_log := '.length, end + 'END || v_log'.length)

  const out = await esbuild.build({ entryPoints: [path.join(ROOT, 'packages/campaign-engine/src/zalo/media.ts')], bundle: true, write: false,
    platform: 'node', format: 'cjs', target: 'node18', logLevel: 'silent' })
  const engine = { exports: {} }
  new Function('module', 'exports', 'require', out.outputFiles[0].text)(engine, engine.exports, require)
  const { zaloMediaKindOf, zaloMediaKindLabel, zaloMediaKind, zaloMediaCaptionable, zcaFileExtension } = engine.exports

  const { connect, stop } = startCluster({ port: PORT, label: 'aka-v720fuzz-', timeoutMs: 600_000 })
  const db = await connect()
  const fails = []
  const tally = {}
  try {
    await db.query(`CREATE FUNCTION pg_temp.partial_log(v_evidence jsonb, v_log text) RETURNS text LANGUAGE plpgsql AS $f$
      BEGIN RETURN ${expr}; END $f$`)
    // 1. Câu của DB.
    const batch = []
    for (let n = 0; n < CASES; n++) {
      const ev = randomEvidence()
      const log = pickOne(['Lỗi gửi (NET01)', '', 'Zalo không trả kết quả (UNK01)'])
      batch.push({ ev, log })
    }
    for (const c of batch) {
      let got
      try {
        got = (await db.query('SELECT pg_temp.partial_log($1::jsonb, $2) AS r', [JSON.stringify(c.ev), c.log])).rows[0].r
      } catch (error) { fails.push({ kind: 'sql-throw', ...c, error: error.message }); continue }
      const want = oracle(c.ev, c.log)
      tally[got.slice(0, 48)] = (tally[got.slice(0, 48)] ?? 0) + 1
      if (got !== want) fails.push({ kind: 'sql-vs-rule', ...c, got, want })
    }
    // 2. Lõi: loại tệp của tin và chữ dòng tiến trình trùng chữ của DB.
    for (let n = 0; n < CASES; n++) {
      const files = Array.from({ length: 1 + Math.floor(rnd() * 4) }, () => ({ name: randomFileName(), ...(chance(0.25) ? { uploadName: randomFileName() } : {}),
        ...(chance(0.1) ? { kind: pickOne(['image', 'video', 'file']) } : {}) }))
      let kind, label
      try { kind = zaloMediaKindOf(files); label = zaloMediaKindLabel(files) } catch (error) { fails.push({ kind: 'core-throw', files, error: String(error) }); continue }
      if (!['image', 'video', 'file'].includes(kind)) { fails.push({ kind: 'core-kind', files, got: kind }); continue }
      // Loại theo tên zca-js nhận (uploadName, Fly) trước tên hiển thị.
      const kinds = files.map(f => f.kind ?? zaloMediaKind(f.uploadName ?? f.name))
      const expectKind = kinds.includes('video') ? 'video' : kinds.includes('file') ? 'file' : 'image'
      if (kind !== expectKind) fails.push({ kind: 'core-kind-rule', files, got: kind, want: expectKind })
      const sql = (await db.query('SELECT pg_temp.partial_log($1::jsonb, $2) AS r', [JSON.stringify({ mediaKind: kind, partialStage: 'content_after_media' }), ''])).rows[0].r
      if (sql !== `Người nhận đã nhận ${label} nhưng chưa nhận được chữ. `) fails.push({ kind: 'label-vs-sql', files, label, sql })
    }
    // 3. V6A: luật chú thích của lõi so với zca-js 2.1.2 (canBeDesc = đuôi path.extname đúng jpg/jpeg/png/webp, phân biệt hoa thường).
    // Lõi nói "làm chú thích được" thì zca-js trên cả Windows (win32) lẫn Linux/Mac (posix) phải cũng vậy (nếu không: chữ đi trước tệp);
    // tên không có dấu phân cách thư mục thì hai bên phải trùng hẳn.
    const ZCA = ['jpg', 'jpeg', 'png', 'webp']
    for (let n = 0; n < CASES; n++) {
      const dir = pickOne(['', '', '/tmp/x/', 'C:\\Users\\a\\', 'a.b/', 'x\\', './', 'dir.png/'])
      const stem = pickOne(['pic', 'PIC', 'a.b', '.hidden', '', 'x.', 'Ảnh 1', '..', 'v1.2'])
      const ext = pickOne(['.jpg', '.JPG', '.Jpg', '.jpeg', '.JPEG', '.png', '.PNG', '.webp', '.WEBP', '.gif', '.GIF', '.mp4', '.MOV', '.jfif', '.heic', '', '.', '..jpg', '.jpg.', '.jpg ', ' .jpg'])
      const name = dir + stem + ext
      const forms = [{ name, ref: name }, { name: 'x', ref: { sourceUrl: 'https://cdn/a' }, uploadName: name }]
      for (const f of forms) {
        let ours
        try { ours = zaloMediaCaptionable(f) } catch (error) { fails.push({ kind: 'caption-throw', name, error: String(error) }); continue }
        const posix = ZCA.includes(path.posix.extname(name).slice(1)), win = ZCA.includes(path.win32.extname(name).slice(1))
        if (ours && !(posix && win)) fails.push({ kind: 'caption-unsafe', name, ours, posix, win })
        if (!/[\\/]/.test(name) && ours !== posix) fails.push({ kind: 'caption-vs-zca', name, ours, posix })
      }
      if (!/[\\/]/.test(name) && zcaFileExtension(name) !== path.posix.extname(name).slice(1))
        fails.push({ kind: 'ext-vs-zca', name, ours: zcaFileExtension(name), zca: path.posix.extname(name).slice(1) })
    }
  } finally {
    await db.end().catch(() => {})
    stop()
  }
  const byKind = fails.reduce((acc, f) => { acc[f.kind] = (acc[f.kind] ?? 0) + 1; return acc }, {})
  console.log(JSON.stringify({ seed: SEED, cases: CASES, fails: fails.length, byKind, sentences: tally, sample: fails.slice(0, 6) }, null, 2))
  if (DUMP) fs.writeFileSync(DUMP, JSON.stringify(fails, null, 2))
  process.exit(fails.length ? 1 : 0)
}
main().catch(e => { console.error(e); process.exit(2) })
