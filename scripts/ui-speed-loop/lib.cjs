// Dùng chung cho vòng kiểm thử của phương án tốc độ (docs/UI_UX_SPEED_PLAN.md): nạp module TS, số ngẫu nhiên có hạt giống, ghi lỗi.
const path = require('node:path')
const esbuild = require('esbuild')

const root = path.resolve(__dirname, '..', '..')

/** Nạp một tệp TS thành module CommonJS; `globals` thay biến toàn cục trong tệp (đồng hồ giả, window…). */
function load(file, globals = {}) {
  const out = esbuild.buildSync({ entryPoints: [path.join(root, file)], bundle: true, platform: 'node', format: 'cjs', write: false, logLevel: 'silent', external: ['electron'] })
  const mod = { exports: {} }
  const names = Object.keys(globals)
  new Function('module', 'exports', 'require', ...names, out.outputFiles[0].text)(mod, mod.exports, require, ...names.map(name => globals[name]))
  return mod.exports
}

function rng(seed) {
  let a = seed >>> 0
  const next = () => {
    a = (a + 0x6D2B79F5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  const int = (lo, hi) => lo + Math.floor(next() * (hi - lo + 1))
  const pick = list => list[Math.floor(next() * list.length)]
  const chance = p => next() < p
  const shuffle = list => { const out = [...list]; for (let i = out.length - 1; i > 0; i--) { const j = Math.floor(next() * (i + 1)); [out[i], out[j]] = [out[j], out[i]] } return out }
  return { next, int, pick, chance, shuffle }
}

/** Sổ lỗi: gom theo loại, giữ tối đa vài ví dụ mỗi loại. */
function issueBook() {
  const byKind = new Map()
  let checks = 0
  return {
    check(kind, ok, example) {
      checks++
      if (ok) return true
      const entry = byKind.get(kind) || { kind, count: 0, examples: [] }
      entry.count++
      if (entry.examples.length < 4) entry.examples.push(example)
      byKind.set(kind, entry)
      return false
    },
    get checks() { return checks },
    list() { return [...byKind.values()].sort((a, b) => b.count - a.count) }
  }
}

/** Chữ hỏng không được lọt ra màn hình. */
const BAD_TEXT = /undefined|\bnull\b|NaN|\[object|xpath|waitForSelector|err_[a-z]|https?:\/\/|Infinity/i

module.exports = { root, load, rng, issueBook, BAD_TEXT }
