// Dùng chung cho bộ kiểm thử lặp đăng fanpage (scripts/fanpage-fuzz).
'use strict'
const path = require('node:path')

const ROOT = path.resolve(__dirname, '../..')

/** Số ngẫu nhiên lặp lại được theo hạt giống (mulberry32). */
function rng(seed) {
  let a = (Number(seed) >>> 0) || 1
  const next = () => {
    a = (a + 0x6D2B79F5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  const int = (lo, hi) => Math.floor(next() * (hi - lo + 1)) + lo
  return {
    next,
    int,
    bool: (p = 0.5) => next() < p,
    pick: list => list[Math.floor(next() * list.length)],
    shuffle: list => {
      const copy = [...list]
      for (let i = copy.length - 1; i > 0; i--) { const j = Math.floor(next() * (i + 1)); [copy[i], copy[j]] = [copy[j], copy[i]] }
      return copy
    }
  }
}

/** Dựng một module TypeScript của repo (kèm import) thành CommonJS để chạy trên Node. */
async function loadTs(entry, options = {}) {
  const esbuild = require(path.join(ROOT, 'node_modules/esbuild'))
  const out = await esbuild.build({ entryPoints: [path.join(ROOT, entry)], bundle: true, platform: 'node', format: 'cjs', write: false,
    target: 'node20', logLevel: 'silent', ...options })
  const mod = { exports: {} }
  new Function('module', 'exports', 'require', out.outputFiles[0].text)(mod, mod.exports, require)
  return mod.exports
}

function argValue(name, fallback) {
  const index = process.argv.indexOf(name)
  return index >= 0 && process.argv[index + 1] !== undefined ? process.argv[index + 1] : fallback
}

module.exports = { ROOT, rng, loadTs, argValue }
