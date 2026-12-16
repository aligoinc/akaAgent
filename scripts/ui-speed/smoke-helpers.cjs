const { buildSync } = require('esbuild')
const { resolve } = require('node:path')

// Replace only the requested globals in the bundle. Neither smoke starts Electron.
function load(entry, { electron, mocks, ...globals } = {}) {
  const { outputFiles } = buildSync({
    entryPoints: [resolve(__dirname, '../..', entry)],
    bundle: !mocks, platform: 'node', format: 'cjs', write: false, external: mocks ? [] : ['electron']
  })
  const mod = { exports: {} }
  const run = new Function('module', 'require', ...Object.keys(globals), outputFiles[0].text)
  run(mod, name => {
    if (name === 'electron') return electron
    if (!mocks || name.startsWith('node:')) return require(name)
    if (Object.hasOwn(mocks, name)) return mocks[name]
    throw new Error('Unexpected dependency ' + name)
  }, ...Object.values(globals))
  return mod.exports
}

function fakeClock() {
  let now = 0
  const timers = new Map()
  return {
    globals: {
      performance: { now: () => now },
      Date: class extends Date {
        static now() { return Date.UTC(2026, 0, 1) + now }
      },
      setTimeout(fn, ms) {
        const timer = { at: now + ms }
        timers.set(timer, fn)
        return timer
      },
      clearTimeout(timer) { timers.delete(timer) }
    },
    get size() { return timers.size },
    tick(ms) {
      const end = now + ms
      while (timers.size) {
        const next = [...timers.keys()].sort((a, b) => a.at - b.at)[0]
        if (next.at > end) break
        now = next.at
        const fn = timers.get(next)
        timers.delete(next)
        fn()
      }
      now = end
    }
  }
}

module.exports = { load, fakeClock }
