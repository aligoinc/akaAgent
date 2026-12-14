#!/usr/bin/env node
// Bài kiểm trạng thái đăng nhập lúc tạo tài khoản (createAccount trong src/main/data/repositories/accountRepository.ts), chạy nguyên code thật
// với DB / quyền giả: tài khoản Website theo trang BĐS (web_site) tạo ra "chưa đăng nhập" vì trình duyệt của tài khoản mới còn trống; tài khoản
// Website chung (quét data, không web_site) vẫn "đã đăng nhập"; nền tảng khác giữ như cũ. Không ra mạng, không cần DB.
//   node scripts/website-account-create-login-status-smoke.cjs            (code hiện tại)
//   node scripts/website-account-create-login-status-smoke.cjs <file.ts>  (chạy cùng ca trên bản accountRepository.ts khác để so)
'use strict'
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const ts = require('typescript')

const ROOT = path.resolve(__dirname, '..')
const FILE = process.argv[2] ? path.resolve(process.argv[2]) : path.join(ROOT, 'src/main/data/repositories/accountRepository.ts')
const LISTING_SITES = ['batdongsan', 'nhatot', 'muaban', 'alonhadat', 'cafeland', 'guland']
const LOGGED_IN = 'đã đăng nhập'
const LOGGED_OUT = 'chưa đăng nhập'

let pass = 0
let fail = 0
async function check(name, fn) {
  try { await fn(); pass += 1; console.log('PASS', name) } catch (error) { fail += 1; console.log('FAIL', name); console.log(error && error.message || error) }
}

function load(user, inserts) {
  const code = ts.transpileModule(fs.readFileSync(FILE, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 }
  }).outputText
  const db = {
    from(table) {
      assert.equal(table, 'auto_accounts')
      let payload = null
      const q = {
        insert(row) { payload = row; return q },
        select() { return q },
        async single() { inserts.push(payload); return { data: { id: inserts.length, ...payload }, error: null } }
      }
      return q
    }
  }
  const stubs = {
    '../supabaseClient': { getSupabaseClient: () => db },
    '../currentUser': { requireCurrentUser: () => user, getCurrentUser: () => user },
    '../mappers': { mapAccountFromDB: row => ({ id: row.id, flatformType: row.flatform_type, webSite: row.web_site ?? null, loginStatus: row.login_status }), mapZaloAccountFromDB: row => row },
    './listingPostRepository': { isListingPostDbReady: () => true },
    '../../../shared/listingPost': { isListingSite: value => LISTING_SITES.includes(value) },
    './accountGroupRepository': { validateAccountGroupForAccount: async () => null },
    './proxyRepository': { validateProxyForAccount: async () => null },
    './entitlementRepository': {
      ensureCurrentUserCanUseAccountPlatform: async () => {},
      ensureCurrentUserCanUseZaloAccountType: async () => {},
      getAccountPlatformLimit: () => null,
      loadCurrentUserEffectiveEntitlements: async () => ({})
    }
  }
  function Stub() {}
  const fallback = new Proxy({}, { get: () => Stub })
  const exports = {}
  vm.runInNewContext(code, {
    exports,
    require: id => stubs[id] || (id.startsWith('node:') ? require(id) : fallback),
    console: { warn() {}, error() {}, log() {} },
    AbortController, AbortSignal, setTimeout, clearTimeout, Date, URL, Buffer
  }, { filename: FILE })
  return exports
}

async function main() {
  const user = { staffId: 4, organizationId: 1, webPostEnabled: true, webScanEnabled: true }
  const inserts = []
  const repo = load(user, inserts)

  for (const site of LISTING_SITES) {
    await check(`tài khoản ${site} tạo ra "chưa đăng nhập"`, async () => {
      const created = await repo.createAccount({ name: `TK ${site}`, flatformType: 'web', webSite: site })
      const row = inserts[inserts.length - 1]
      assert.equal(row.web_site, site)
      assert.equal(row.login_status, LOGGED_OUT)
      assert.equal(created.loginStatus, LOGGED_OUT)
    })
  }

  await check('tài khoản theo trang không nhận trạng thái do giao diện gửi', async () => {
    await repo.createAccount({ name: 'TK', flatformType: 'web', webSite: 'nhatot', loginStatus: LOGGED_IN })
    assert.equal(inserts[inserts.length - 1].login_status, LOGGED_OUT)
  })

  await check('tài khoản Website chung (quét data) vẫn "đã đăng nhập"', async () => {
    await repo.createAccount({ name: 'Web chung', flatformType: 'web' })
    const row = inserts[inserts.length - 1]
    assert.equal(row.login_status, LOGGED_IN)
    assert.equal('web_site' in row, false)
  })

  await check('Website chung: web_site rỗng / null vẫn là tài khoản chung', async () => {
    await repo.createAccount({ name: 'Web chung 2', flatformType: 'web', webSite: null })
    assert.equal(inserts[inserts.length - 1].login_status, LOGGED_IN)
    await repo.createAccount({ name: 'Web chung 3', flatformType: 'web', webSite: '' })
    assert.equal(inserts[inserts.length - 1].login_status, LOGGED_IN)
  })

  await check('trang lạ bị từ chối, không ghi gì', async () => {
    const before = inserts.length
    await assert.rejects(repo.createAccount({ name: 'Lạ', flatformType: 'web', webSite: 'chotot' }), /Trang của tài khoản không hợp lệ/)
    assert.equal(inserts.length, before)
  })

  await check('Facebook / Email giữ như cũ ("chưa đăng nhập" mặc định, nhận trạng thái gửi lên)', async () => {
    await repo.createAccount({ name: 'FB', flatformType: 'facebook' })
    assert.equal(inserts[inserts.length - 1].login_status, LOGGED_OUT)
    await repo.createAccount({ name: 'Mail', flatformType: 'email', loginStatus: LOGGED_IN })
    assert.equal(inserts[inserts.length - 1].login_status, LOGGED_IN)
  })

  await check('web_site chỉ ghi cho tài khoản Website', async () => {
    await repo.createAccount({ name: 'FB 2', flatformType: 'facebook', webSite: 'batdongsan' })
    const row = inserts[inserts.length - 1]
    assert.equal('web_site' in row, false)
    assert.equal(row.login_status, LOGGED_OUT)
  })

  console.log(`\n${pass} đạt, ${fail} hỏng (${path.relative(ROOT, FILE)})`)
  process.exit(fail ? 1 : 0)
}

main().catch(error => { console.error(error); process.exit(1) })
