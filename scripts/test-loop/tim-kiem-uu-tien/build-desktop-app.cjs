#!/usr/bin/env node
/* Dựng cửa sổ Desktop thử (cả app, IPC giả, không mạng) để Codex / người thử bấm trên Electron thật.
 *
 *   node scripts/test-loop/tim-kiem-uu-tien/build-desktop-app.cjs --out <thư mục> [--seed 1] [--electron-copy]
 *
 * Ra: <out>/web (index.html + bundle), <out>/app (main.js của Electron: mở cửa sổ, ghi màn hình vào <out>/screen.jsonl và
 * trạng thái IPC vào <out>/state.json, giữ lại bộ nhớ tạm của người dùng rồi trả lại khi thoát), <out>/expected.json (kết quả đúng
 * tính từ data), và nếu có --electron-copy: <out>/akaAgent Thu.app (bản chép Electron đổi mã ứng dụng để Codex chọn đúng cửa sổ).
 * Data đều là dữ liệu dựng: tên, SĐT, proxy không phải dữ liệu khách.
 */
const fs = require('node:fs')
const path = require('node:path')
const { execFileSync } = require('node:child_process')
const { build } = require('esbuild')

const args = Object.fromEntries(process.argv.slice(2).reduce((out, item, index, all) => item.startsWith('--')
  ? [...out, [item.slice(2), all[index + 1] && !all[index + 1].startsWith('--') ? all[index + 1] : true]] : out, []))
const out = path.resolve(String(args.out || ''))
if (!args.out) throw new Error('Thiếu --out')
const seed = Number(args.seed || 1)
const repo = path.resolve(__dirname, '..', '..', '..')

// ------------------------------------------------------------------ data dựng
let s = seed * 2654435761 >>> 0
const rand = () => { s = (s + 0x6D2B79F5) >>> 0; let t = s; t = Math.imul(t ^ t >>> 15, t | 1); t ^= t + Math.imul(t ^ t >>> 7, t | 61); return ((t ^ t >>> 14) >>> 0) / 4294967296 }
const now = Date.now()
const iso = ms => new Date(ms).toISOString()

const groups = [{ id: 1, name: 'Bán hàng' }, { id: 2, name: 'Chăm sóc khách' }, { id: 3, name: 'Tuyển dụng' }]
  .map(row => ({ ...row, flatformType: 'zalo', staffId: 41, organizationId: 1, isDelete: false, color: null, sleepBetweenActions: null, createdAt: iso(now - 9e8), updatedAt: iso(now - 9e8) }))
const proxyNames = ['Proxy Hà Nội 01', 'Proxy Hà Nội 02', 'Proxy HCM Viettel', 'Proxy HCM VNPT', 'Proxy Đà Nẵng', '', 'Proxy Singapore', 'Proxy Cần Thơ',
  'Proxy dự phòng', '', 'Proxy Hải Phòng', 'Proxy Huế', 'Proxy Nha Trang', 'Proxy Vũng Tàu', '', 'Proxy Bình Dương', 'Proxy Đồng Nai', 'Proxy Quảng Ninh',
  'Proxy Thái Nguyên', 'Proxy Nghệ An', 'Proxy Hà Nội 03', 'Proxy HCM FPT', 'Proxy Long An', 'Proxy Bắc Ninh']
const proxies = proxyNames.map((name, i) => ({
  id: i + 1, staffId: [3, 9, 17].includes(i) ? 99 : 41, organizationId: 1, name, protocol: i % 5 === 2 ? 'socks5' : 'http',
  host: `10.${20 + (i % 3)}.${i}.${10 + i}`, port: 8000 + i * 7, username: `u${i + 1}`, password: 'matkhau-proxy-bimat',
  note: i === 4 ? 'thuê tháng 12' : i === 8 ? 'dự phòng khi nghẽn' : i === 13 ? 'hết hạn 30/12' : null, isActive: true, isDelete: false,
  createdAt: iso(now - 8e8), updatedAt: iso(now - 8e8)
}))
const accountSpecs = [
  // tên, nhóm, proxy, SĐT nick, đăng nhập
  ['Shop Hoa Mai', 1, 1, '+84901234561', true], ['Shop Bình Minh', 1, 3, '+84901234562', true], ['Shop Cẩm Tú', 1, null, '+84912345673', true],
  ['Shop Đức Anh', 1, 5, '+84987654324', true], ['Shop Gia Hân', 2, 7, null, true], ['Shop Hải Đăng', 2, null, '+84938765435', true],
  ['Shop Khánh Linh', 2, 2, '+84976543216', false], ['Shop Lâm Phong', 2, null, '+84965432107', true], ['Shop Mỹ Duyên', 3, 11, '+84354321098', true],
  ['Shop Ngọc Hà', 3, null, '+84343210989', true], ['Shop Phúc An', 3, 12, '+84332109870', true], ['Shop Quang Vinh', null, null, '+84321098761', true],
  ['Shop Thanh Tâm', null, 21, '+84389876542', true], ['Shop Uyên Nhi', null, null, '+84398765433', true], ['Shop Việt Hùng', null, 24, '+84909998884', true],
  ['Shop Xuân Lộc', null, null, '+84908887775', true]
]
const accounts = accountSpecs.map(([name, groupId, proxyId, phone, logged], i) => ({
  id: 201 + i, name, flatformType: 'zalo', isActive: true, isDelete: false, isZaloServer: i % 4 === 0, isZaloShowWeb: false,
  status: 'chờ xử lý', loginStatus: logged ? 'đã đăng nhập' : 'chưa đăng nhập', staffId: 41, organizationId: 1,
  accountGroupId: groupId, accountGroupName: groupId ? groups.find(g => g.id === groupId).name : null,
  proxyId, proxyName: proxyId ? proxies[proxyId - 1].name || `${proxies[proxyId - 1].host}:${proxies[proxyId - 1].port}` : null,
  username: phone ? phone.replace('+84', '0') : null, zaloPhone: phone, zaloDisplayName: name.replace('Shop ', ''),
  createdAt: iso(now - 7e8), updatedAt: iso(now - 7e8)
}))
accounts.push(...['Máy SMS 1', 'Máy SMS 2'].map((name, i) => ({ id: 301 + i, name, flatformType: 'sms', isActive: true, isDelete: false, status: 'chờ xử lý',
  loginStatus: 'đã đăng nhập', staffId: 41, organizationId: 1, accountGroupId: null, accountGroupName: null, proxyId: null, proxyName: null,
  mobileDeviceId: `device-${i + 1}`, createdAt: iso(now - 7e8), updatedAt: iso(now - 7e8) })))

const actions = [
  ['zalo_message_friend', 'Zalo - Nhắn tin bạn bè', 'zalo'], ['zalo_message_group', 'Zalo - Nhắn tin nhóm', 'zalo'],
  ['zalo_message_phone', 'Zalo - Nhắn tin, kết bạn đến SĐT', 'zalo'], ['zalo_cancel_sent_friend_request', 'Zalo - Huỷ lời mời kết bạn', 'zalo'],
  ['sms_send', 'SMS - Gửi tin nhắn', 'sms']
]
let campaignId = 5000
const campaign = (accountId, actionId, name, status, extra = {}) => {
  const id = ++campaignId
  const account = accounts.find(row => row.id === accountId)
  const total = extra.total ?? Math.floor(rand() * 300) + 20
  return { id, name, actionId, status, note: null, schedule: iso(now + (status === 'chờ xử lý' ? 3600e3 : -3600e3)), originalSchedule: null, dailyStopTime: null,
    scheduleType: extra.scheduleType ?? 'daily', scheduleWeekDays: extra.scheduleType === 'weekly' ? '2,4,6' : null, scheduleDays: extra.scheduleType === 'monthly' ? '1,15' : null,
    scheduleEndDate: extra.scheduleType ? iso(now + 20 * 864e5).slice(0, 10) : null, completedAt: status === 'hoàn thành' ? iso(now - 864e5) : null,
    lastRunAt: iso(now - 7200e3), dataTargetSourceMode: 'direct', accountId, accountName: account.name, inputDataTotalCount: total,
    inputDataCompletedCount: status === 'hoàn thành' ? total : Math.floor(total * rand()), staffId: 41, organizationId: 1, isDelete: false, relationSettings: {},
    content: 'Cửa hàng có ưu đãi tuần này, mời bạn ghé xem.', images: [], updatedAt: iso(now - 3600e3), createdAt: iso(now - 30 * 864e5),
    extraSettings: { actionLimits: {} }, continueNextDay: true, parallelRunEnabled: !!extra.parallel, runPriority: extra.priority ?? 0 }
}
const F = 'zalo_message_friend', G = 'zalo_message_group', P = 'zalo_message_phone', C = 'zalo_cancel_sent_friend_request'
const campaigns = [
  campaign(202, F, 'Chào bạn cũ tháng 12', 'đang chạy', { priority: 1, total: 230 }),
  campaign(202, F, 'Nhắc khách quen', 'chờ xử lý'),
  campaign(203, F, 'Giới thiệu sản phẩm mới', 'đang chạy', { priority: -1 }),
  campaign(203, G, 'Đăng tin nhóm khu vực', 'chờ xử lý'),
  campaign(204, P, 'Kết bạn khách hội chợ', 'chờ xử lý', { priority: 1 }),
  campaign(204, P, 'Kết bạn khách online', 'chờ xử lý'),
  campaign(204, P, 'Kết bạn khách giới thiệu', 'chờ xử lý', { priority: -1 }),
  campaign(205, F, 'Chiến dịch tạm nghỉ', 'tạm dừng'),
  campaign(208, G, 'Tin nhóm thứ 2-4-6', 'hoàn thành', { scheduleType: 'weekly' }),
  campaign(209, G, 'Tin nhóm buổi sáng', 'đang chạy'),
  campaign(209, G, 'Tin nhóm buổi tối', 'chờ xử lý', { priority: 1 }),
  campaign(211, F, 'Chăm khách VIP', 'chờ xử lý'),
  campaign(211, F, 'Chạy song song', 'đang chạy', { parallel: true }),
  campaign(212, F, 'Khuyến mãi cuối năm', 'đang chạy'),
  campaign(212, F, 'Khuyến mãi Tết', 'đang chạy', { priority: -1 }),
  campaign(214, C, 'Dọn lời mời cũ', 'chờ xử lý'),
  campaign(216, F, 'Chiến dịch đã xong', 'hoàn thành'),
  campaign(213, P, 'Chiến dịch lỗi', 'lỗi'),
  campaign(301, 'sms_send', 'SMS báo giá', 'đang chạy', { priority: 0 }),
  campaign(302, 'sms_send', 'SMS chúc mừng', 'chờ xử lý')
]
// 213 có chiến dịch lỗi (tính tạm dừng) nên không trống; 201, 206, 210, 215, 216 trống; 207 chưa đăng nhập.
const firstNames = ['An', 'Bảo', 'Chi', 'Dũng', 'Giang', 'Hà', 'Khoa', 'Linh', 'Minh', 'Nam', 'Oanh', 'Phương', 'Quân', 'Sơn', 'Trang', 'Uyên', 'Vy', 'Yến']
const inputRows = {}
for (const row of campaigns) {
  const count = row.id === 5001 ? 230 : 12
  inputRows[row.id] = Array.from({ length: count }, (_, i) => ({ id: row.id * 1000 + i + 1, campaignId: row.id, name: `Khách ${firstNames[i % firstNames.length]} ${i + 1}`,
    phone: `0900${String(100000 + i).slice(-6)}`, uid: '', email: '', note: i % 9 === 4 ? 'Số không có Zalo' : null, status: i < count / 3 ? 'hoàn thành' : 'chờ xử lý',
    createdAt: iso(now - 864e5 + i * 1000), dateAction: null, extraData: {}, isDelete: false }))
}
const dataGroup = { id: 1, name: 'Khách hội chợ tháng 12', color: '#2563eb', activeMembershipCount: 260, isDelete: false, access: { role: 'owner', canManage: true, canUse: true } }
const members = Array.from({ length: 260 }, (_, i) => ({ id: 70000 + i, groupId: 1, contactId: 90000 + i, name: `Thành viên ${i + 1}`, uid: `${8800000 + i}`,
  contactType: 'person', flatformType: 'zalo', isDelete: false, changeRevision: 1, provenance: [], datasetIds: [], datasetNames: [] }))
const friends = Array.from({ length: 140 }, (_, i) => ({ id: 60000 + i, contactType: 'friend', uid: `${7700000 + i}`, name: `Bạn ${firstNames[i % firstNames.length]} ${i + 1}`, isFriend: true, isDelete: false }))
const zaloGroups = Array.from({ length: 60 }, (_, i) => ({ id: 50000 + i, contactType: 'group', uid: `${6600000 + i}`, name: `Nhóm khu vực ${i + 1}`, isDelete: false }))

// ------------------------------------------------------------------ kết quả đúng (tính độc lập với code app)
const loadOf = accountId => {
  const own = campaigns.filter(row => row.accountId === accountId)
  const active = own.filter(row => ['đang chạy', 'chờ xử lý'].includes(row.status))
  const byAction = {}
  for (const row of active) if (!row.parallelRunEnabled) byAction[row.actionId] = (byAction[row.actionId] || 0) + 1
  return { active: active.length, paused: own.filter(row => ['tạm dừng', 'lỗi'].includes(row.status)).length,
    between: own.filter(row => row.status === 'hoàn thành' && ['weekly', 'monthly'].includes(row.scheduleType)).length, byAction }
}
const zalo = accounts.filter(row => row.flatformType === 'zalo')
const free = zalo.filter(row => { const l = loadOf(row.id); return row.loginStatus === 'đã đăng nhập' && l.active + l.paused + l.between === 0 }).map(row => row.name)
const overlap = zalo.map(row => ({ name: row.name, n: Object.values(loadOf(row.id).byAction).filter(n => n >= 2).reduce((a, b) => a + b, 0) })).filter(row => row.n > 0)
const overlapByAction = Object.fromEntries([F, G, P].map(actionId => [actionId, zalo.map(row => ({ name: row.name, n: loadOf(row.id).byAction[actionId] || 0,
  names: campaigns.filter(c => c.accountId === row.id && c.actionId === actionId && ['đang chạy', 'chờ xử lý'].includes(c.status) && !c.parallelRunEnabled).map(c => c.name) }))
  .filter(row => row.n >= 1)]))
const expected = {
  freeAccounts: free, overlapAccounts: overlap, overlapByAction,
  priorityCampaigns: campaigns.filter(row => row.runPriority).map(row => ({ id: row.id, name: row.name, runPriority: row.runPriority })),
  proxies: proxies.map(row => ({ id: row.id, name: row.name, host: row.host, port: row.port, protocol: row.protocol, note: row.note, colleague: row.staffId !== 41 })),
  accounts: zalo.map(row => ({ id: row.id, name: row.name, phone: row.zaloPhone, username: row.username, group: row.accountGroupName, proxy: row.proxyName })),
  recipients: { campaignId: 5001, name: 'Chào bạn cũ tháng 12', total: 230 }, dataGroup: { name: dataGroup.name, total: members.length }, friends: friends.length
}

// ------------------------------------------------------------------ dựng
async function main() {
  const web = path.join(out, 'web')
  fs.rmSync(web, { recursive: true, force: true })
  fs.mkdirSync(web, { recursive: true })
  const stubMonaco = { name: 'stub-monaco', setup(b) {
    b.onResolve({ filter: /monacoSetup$|\?worker$/ }, item => ({ path: item.path, namespace: 'stub' }))
    b.onLoad({ filter: /.*/, namespace: 'stub' }, () => ({ contents: 'export default function W(){}; export function initMonaco(){}', loader: 'js' }))
  } }
  await build({ entryPoints: [path.join(__dirname, 'desktop-app.tsx')], outdir: web, bundle: true, platform: 'browser', format: 'iife', jsx: 'automatic', target: 'chrome120',
    plugins: [stubMonaco], nodePaths: [path.join(repo, 'node_modules')],
    define: { 'process.env.NODE_ENV': '"development"', 'import.meta.url': JSON.stringify(`file://${web}/components/x/smoke.js`), 'import.meta.env': '{"BASE_URL":"/"}' },
    loader: { '.png': 'dataurl', '.svg': 'dataurl', '.xlsx': 'dataurl', '.jpg': 'dataurl', '.woff2': 'dataurl', '.woff': 'dataurl', '.ttf': 'dataurl', '.mp3': 'dataurl', '.wav': 'dataurl' }, logLevel: 'error' })
  fs.cpSync(path.join(repo, 'src', 'renderer', 'src', 'assets'), path.join(web, 'assets'), { recursive: true })
  const pool = { campaigns, accounts, limits: [], actions, groups, proxies, dataGroup, members, inputRows, friends, zaloGroups }
  fs.writeFileSync(path.join(web, 'pool.js'), `window.__DESK__ = true; window.electronAPI = { platform: 'darwin' }; window.__POOL__ = ${JSON.stringify(pool)};`)
  // Số theo lần dựng: trình duyệt không dùng lại file cũ trong bộ nhớ đệm khi dựng lại.
  const stamp = Date.now()
  fs.writeFileSync(path.join(web, 'index.html'), `<!doctype html><html lang="vi" data-theme="light"><head><meta charset="utf-8"><title>akaAgent bản thử</title><link rel="stylesheet" href="desktop-app.css?v=${stamp}"></head><body><div id="root"></div><script src="pool.js?v=${stamp}"></script><script src="desktop-app.js?v=${stamp}"></script></body></html>`)
  fs.writeFileSync(path.join(out, 'expected.json'), JSON.stringify(expected, null, 2))

  const appDir = path.join(out, 'app')
  fs.mkdirSync(appDir, { recursive: true })
  fs.writeFileSync(path.join(appDir, 'package.json'), JSON.stringify({ name: 'akaagent-thu', productName: 'akaAgent Thu', version: '1.0.0', main: 'main.js' }, null, 2))
  fs.writeFileSync(path.join(appDir, 'main.js'), MAIN.replace('__OUT__', JSON.stringify(out)))

  if (args['electron-copy']) {
    const source = path.join(repo, 'node_modules', 'electron', 'dist', 'Electron.app')
    const target = path.join(out, 'akaAgent Thu.app')
    fs.rmSync(target, { recursive: true, force: true })
    execFileSync('cp', ['-R', source, target])
    const plist = path.join(target, 'Contents', 'Info.plist')
    execFileSync('plutil', ['-replace', 'CFBundleIdentifier', '-string', 'vn.akabiz.akaagent-thu', plist])
    execFileSync('plutil', ['-replace', 'CFBundleName', '-string', 'akaAgent Thu', plist])
    execFileSync('plutil', ['-replace', 'CFBundleDisplayName', '-string', 'akaAgent Thu', plist])
    execFileSync('codesign', ['--force', '--deep', '-s', '-', target])
  }
  console.log(JSON.stringify({ out, campaigns: campaigns.length, accounts: accounts.length, proxies: proxies.length, members: members.length, free, overlap }))
}

// Electron main: một cửa sổ, ghi màn hình mỗi 1,5 giây khi có thay đổi, ghi trạng thái IPC khi thoát. Giữ bộ nhớ tạm của người dùng
// lúc mở và trả lại lúc thoát (người thử dán chữ qua bộ nhớ tạm). Không mạng: chặn mọi yêu cầu không phải file://.
const MAIN = `const { app, BrowserWindow, clipboard, session } = require('electron')
const fs = require('node:fs')
const path = require('node:path')
const OUT = __OUT__
app.setName('akaAgent Thu')
const saved = { text: clipboard.readText(), html: clipboard.readHTML(), image: clipboard.readImage() }
fs.writeFileSync(path.join(OUT, 'screen.jsonl'), '')
let last = ''
let win
const dump = async () => {
  if (!win || win.isDestroyed()) return
  try {
    const shot = await win.webContents.executeJavaScript('JSON.stringify({ probe: window.smoke && window.smoke.probe(), ipc: window.smoke && { priority: window.smoke.state.priorityCalls, errors: window.smoke.state.errors, updates: window.smoke.state.updates.length, bulk: window.smoke.state.bulkStatus } })')
    if (shot !== last) { last = shot; fs.appendFileSync(path.join(OUT, 'screen.jsonl'), JSON.stringify({ at: new Date().toISOString(), ...JSON.parse(shot) }) + '\\n') }
  } catch (error) { fs.appendFileSync(path.join(OUT, 'screen.jsonl'), JSON.stringify({ at: new Date().toISOString(), error: String(error) }) + '\\n') }
}
const final = async () => {
  try {
    const state = await win.webContents.executeJavaScript('JSON.stringify({ state: Object.fromEntries(Object.entries(window.smoke.state).filter(([k]) => k !== "batchListeners")), campaigns: window.smoke.campaigns.map(c => ({ id: c.id, name: c.name, status: c.status, runPriority: c.runPriority })) })')
    fs.writeFileSync(path.join(OUT, 'state.json'), state)
  } catch (error) { fs.writeFileSync(path.join(OUT, 'state.json'), JSON.stringify({ error: String(error) })) }
}
app.whenReady().then(() => {
  session.defaultSession.webRequest.onBeforeRequest((details, callback) => callback({ cancel: !/^(file|data|blob|devtools|chrome-extension):/.test(details.url) }))
  win = new BrowserWindow({ width: 1440, height: 900, title: 'akaAgent bản thử', backgroundColor: '#ffffff' })
  win.loadFile(path.join(OUT, 'web', 'index.html'))
  setInterval(dump, 1500)
  let closing = false
  win.on('close', event => {
    if (closing) return
    event.preventDefault(); closing = true
    Promise.resolve().then(dump).then(final).finally(() => win.destroy())
  })
})
app.on('window-all-closed', () => app.quit())
app.on('will-quit', () => {
  clipboard.clear()
  if (saved.image && !saved.image.isEmpty()) clipboard.writeImage(saved.image)
  else if (saved.html) clipboard.write({ text: saved.text, html: saved.html })
  else if (saved.text) clipboard.writeText(saved.text)
})
`

main().catch(error => { console.error(error); process.exit(1) })
