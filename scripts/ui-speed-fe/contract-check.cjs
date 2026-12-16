// Bộ đối chiếu hợp đồng docs/ui-ux-x10/API_CONTRACT.md, viết độc lập với bài kiểm của phần nền.
// node scripts/ui-speed-fe/contract-check.cjs
const path = require('path')
const fs = require('fs')
const os = require('os')
const { buildSync } = require('esbuild')
const root = path.resolve(__dirname, '../..')

function load(entry) {
  const out = buildSync({ entryPoints: [path.join(root, entry)], bundle: true, write: false, platform: 'node', format: 'cjs', external: ['electron'] })
  const mod = { exports: {} }
  new Function('module', 'exports', 'require', out.outputFiles[0].text)(mod, mod.exports, require)
  return mod.exports
}
let failed = 0, passed = 0
const check = (name, ok, detail = '') => { ok ? passed++ : failed++; console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${ok ? '' : ` ${detail}`}`) }
const sleep = ms => new Promise(r => setTimeout(r, ms))

async function batcher() {
  const { mergeCampaignEvents, CampaignEventsBatcher } = load('src/main/services/campaignEventsBatcher.ts')
  const L = 'campaign:log', U = 'campaign:log-updated', S = 'campaign:status-updated'
  const m = mergeCampaignEvents([
    { channel: S, payload: { id: 2, status: 'đang chạy', note: 'a' } },
    { channel: S, payload: {} },
    { channel: S, payload: { id: 1, invalidateConfig: true } },
    { channel: S, payload: { id: 2, status: 'tạm dừng', note: undefined } },
    { channel: S, payload: { id: 1, status: 'hoàn thành' } },
    { channel: S, payload: { id: 0, updatedAt: 'x' } },
    { channel: U, payload: { id: 5 } }, { channel: U, payload: { id: 3 } }, { channel: U, payload: { id: 5 } }, { channel: U, payload: { id: -1 } },
    { channel: L, payload: { timestamp: 't1', message: 'm1', source: 'server' } }, { channel: L, payload: { timestamp: 't2', message: 'm2' } }
  ])
  check('tín hiệu cùng id gộp, theo thứ tự xuất hiện đầu', JSON.stringify(m.statusSignals.map(s => (s.id > 0 ? s.id : null))) === JSON.stringify([2, null, 1]), JSON.stringify(m.statusSignals))
  check('trường sau đè trường trước', m.statusSignals[0].status === 'tạm dừng')
  check('undefined không xoá giá trị trước', m.statusSignals[0].note === 'a')
  check('invalidateConfig giữ true', m.statusSignals[2].invalidateConfig === true && m.statusSignals[2].status === 'hoàn thành')
  check('tín hiệu không id chỉ giữ một, cái cuối', m.statusSignals.filter(s => !s.id).length === 1 && m.statusSignals[1].updatedAt === 'x')
  check('logUpdatedIds không trùng, bỏ id sai', JSON.stringify(m.logUpdatedIds) === '[5,3]', JSON.stringify(m.logUpdatedIds))
  check('logs giữ thứ tự và trường source', m.logs.map(l => l.message).join() === 'm1,m2' && m.logs[0].source === 'server')
  const many = mergeCampaignEvents(Array.from({ length: 600 }, (_, i) => ({ channel: L, payload: { timestamp: '', message: String(i) } })))
  check('600 dòng giữ 500 mới nhất, droppedLogs 100', many.logs.length === 500 && many.droppedLogs === 100 && many.logs[0].message === '100')

  const sent = []
  const b = new CampaignEventsBatcher(batch => sent.push({ at: Date.now(), batch }))
  check('kênh khác không bị chặn', b.intercept('account:status-updated', {}) === false)
  await sleep(300)
  check('không có sự kiện thì không gửi', sent.length === 0)
  const t0 = Date.now()
  b.intercept(L, { timestamp: '', message: 'a' }); b.intercept(L, { timestamp: '', message: 'b' })
  await sleep(30)
  check('lô đầu sau khi rảnh gửi ngay', sent.length === 1 && sent[0].at - t0 < 30 && sent[0].batch.logs.length === 2)
  b.intercept(L, { timestamp: '', message: 'c' })
  await sleep(60)
  check('lô kế không gửi trước 250 ms', sent.length === 1)
  await sleep(260)
  check('lô kế gửi sau ≥ 250 ms', sent.length === 2 && sent[1].at - sent[0].at >= 245, sent.length > 1 ? String(sent[1].at - sent[0].at) : 'chưa gửi')
  for (let i = 0; i < 40; i++) { b.intercept(L, { timestamp: '', message: 'x' + i }); await sleep(10) }
  await sleep(300)
  const gaps = sent.slice(2).map((s, i, arr) => i ? s.at - arr[i - 1].at : sent[2].at - sent[1].at)
  check('nhịp tối đa 4 lô/giây', gaps.every(g => g >= 245), JSON.stringify(gaps))
  check('không mất dòng nào', sent.reduce((n, s) => n + s.batch.logs.length, 0) === 43)
  b.clear()
}

async function snapshots() {
  const { UiSnapshotStore } = load('src/main/services/uiSnapshotStore.ts')
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ui-snap-'))
  try {
    const s = { user: null, username: null, auto: true, remembered: null }
    const store = new UiSnapshotStore(dir, {
      currentUser: () => s.user, currentUsername: () => s.username,
      loginState: () => ({ autoLogin: s.auto, rememberedUsername: s.remembered })
    })
    const page = { items: [{ id: 1, name: 'CD' }], total: 1 }
    const account = { id: 9, name: 'acc', loginStatus: 'đã đăng nhập', password: 'bí mật', proxyHost: '1.2.3.4', zaloSessionLastError: 'x' }
    for (const action of ['get', 'save', 'clear']) {
      const r = await store.call({ action, data: { campaignPage: null, accounts: [] } })
      check(`${action} khi chưa đăng nhập → not_logged_in`, r.ok === false && r.code === 'not_logged_in')
    }
    check('peek khi chưa có gì → null', (await store.call({ action: 'peek' })).snapshot === null)
    check('action lạ → invalid_request', (await store.call({ action: 'xoá' })).code === 'invalid_request')
    s.user = { organizationId: 7, staffId: 70 }; s.username = '7.0909'; s.remembered = '7.0909'
    check('save thiếu data → invalid_request', (await store.call({ action: 'save' })).code === 'invalid_request')
    const saved = await store.call({ action: 'save', data: { campaignPage: page, accounts: [account], organizationId: 1, staffId: 1 } })
    check('save trả ok', saved.ok === true && saved.snapshot.organizationId === 7 && saved.snapshot.staffId === 70)
    const file = path.join(dir, '7-70.json')
    check('lần lưu đầu ghi ngay, đúng tên tệp theo người đăng nhập', fs.existsSync(file))
    const raw = fs.readFileSync(file, 'utf8')
    check('không ghi mật khẩu / proxy / lỗi phiên', !raw.includes('bí mật') && !raw.includes('1.2.3.4') && !raw.includes('zaloSessionLastError'))
    check('quyền tệp 0600', (fs.statSync(file).mode & 0o777) === 0o600, (fs.statSync(file).mode & 0o777).toString(8))
    const remembered = JSON.parse(fs.readFileSync(path.join(dir, 'remembered.json'), 'utf8'))
    check('remembered.json trỏ đúng người', remembered.username === '7.0909' && remembered.staffId === 70)
    const got = await store.call({ action: 'get' })
    check('get trả ảnh vừa lưu', got.ok && got.snapshot.data.campaignPage.total === 1 && got.snapshot.data.accounts[0].name === 'acc')
    check('peek đủ 4 điều kiện → có ảnh', (await store.call({ action: 'peek' })).snapshot?.staffId === 70)
    s.auto = false
    check('peek khi tắt tự đăng nhập → null', (await store.call({ action: 'peek' })).snapshot === null)
    s.auto = true; s.remembered = 'khac'
    check('peek khi username nhớ khác → null', (await store.call({ action: 'peek' })).snapshot === null)
    s.remembered = '7.0909'
    // lần lưu thứ hai trong 20 s: không ghi ngay
    await store.call({ action: 'save', data: { campaignPage: { ...page, total: 2 }, accounts: [] } })
    check('lưu lần 2 trong 20 s không ghi ngay', JSON.parse(fs.readFileSync(file, 'utf8')).data.campaignPage.total === 1)
    store.switchUser()
    check('đổi người huỷ lần ghi đang chờ', store.pending === undefined)
    // tệp hỏng / cũ / lệch chủ
    const writeRaw = obj => fs.writeFileSync(file, typeof obj === 'string' ? obj : JSON.stringify(obj))
    writeRaw('{hỏng')
    check('tệp hỏng → null', (await store.call({ action: 'get' })).snapshot === null)
    writeRaw({ savedAt: new Date(Date.now() - 8 * 86400000).toISOString(), organizationId: 7, staffId: 70, data: { campaignPage: null, accounts: null } })
    check('ảnh quá 7 ngày → null', (await store.call({ action: 'get' })).snapshot === null)
    writeRaw({ savedAt: new Date().toISOString(), organizationId: 7, staffId: 71, data: { campaignPage: null, accounts: null } })
    check('ảnh khác chủ tệp → null', (await store.call({ action: 'get' })).snapshot === null)
    const huge = { campaignPage: { items: [{ name: 'x'.repeat(3.2 * 1024 * 1024) }] }, accounts: [] }
    const big = await store.call({ action: 'save', data: huge })
    check('quá 3 MB → too_large', big.code === 'too_large')
    // ghi lại ảnh hợp lệ rồi đăng xuất
    writeRaw({ savedAt: new Date().toISOString(), organizationId: 7, staffId: 70, data: { campaignPage: null, accounts: null } })
    await store.logout({ organizationId: 7, staffId: 70 })
    check('đăng xuất xoá ảnh và remembered.json', !fs.existsSync(file) && !fs.existsSync(path.join(dir, 'remembered.json')))
    // bỏ nhớ đăng nhập
    fs.writeFileSync(path.join(dir, 'remembered.json'), JSON.stringify({ username: '7.0909', organizationId: 7, staffId: 70 }))
    await store.forgetLogin()
    check('bỏ nhớ đăng nhập xoá remembered.json', !fs.existsSync(path.join(dir, 'remembered.json')))
    const leftovers = fs.readdirSync(dir).filter(f => f.endsWith('.tmp'))
    check('không để lại tệp tạm', leftovers.length === 0, leftovers.join())
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
}

;(async () => {
  await batcher()
  await snapshots()
  console.log(failed ? `${failed} mục hỏng, ${passed} đạt` : `Đạt ${passed} mục`)
  process.exit(failed ? 1 : 0)
})()
