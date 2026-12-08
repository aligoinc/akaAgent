// Chạy nguyên bộ chạy đăng tin (runListingPostTarget) với code block thật của V740 (từ bộ sinh), PageController + BlockExecutor thật, trong
// cửa sổ ẩn Electron, trên trang giả (scripts/listing-post/fake-sites.cjs) thay cho batdongsan.com.vn / chotot.com: không ra mạng, không đăng
// gì thật. Thử được đường gõ chữ (page.type), tải ảnh (page.uploadFile), chờ trang (evaluateReady) mà bài thử trên trang thật chưa thử.
// Dựng và chạy bằng scripts/listing-post/blocks-electron-smoke.cjs.
import { app, BrowserWindow, session } from 'electron'
import * as fs from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import { PageController } from '../../src/main/v2/runtime/pageController'
import { BlockExecutor } from '../../src/main/v2/runtime/blockExecutor'
import { runListingPostTarget } from '../../src/main/engineAdapters/web/listingPostTarget'
import { ALONHADAT_SPEC, BATDONGSAN_SPEC, CAFELAND_SPEC, NHATOT_SPEC, emptyListingDraft, setListingFieldByUser, type ListingDraft } from '../../src/shared/listingPost'

declare const __BLOCKS__: Record<string, string>
// eslint-disable-next-line @typescript-eslint/no-var-requires
const FAKE = require('./fake-sites.cjs')
const OUT = process.env.SMOKE_OUT || 'blocks-electron-smoke.json'
app.on('window-all-closed', () => {})
if (process.env.SMOKE_USERDATA) app.setPath('userData', process.env.SMOKE_USERDATA)

// 1x1 PNG trắng cho ảnh trên kho Nhà Tốt giả.
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=', 'base64')

type AloMode = { login?: boolean; quota?: boolean; contact?: boolean; reject?: string; answers?: Array<string | null>; noStreet?: boolean }
type CfMode = { login?: boolean; ai?: boolean; noStreet?: boolean; loadError?: boolean; dup?: boolean; photoFail?: boolean; fee?: number; contact?: boolean;
  result?: 'ok' | 'reject' | 'topUp' }
let mode: { bds: { mode?: string; fee?: number }; nt: { mode?: string }; alo?: AloMode; cf?: CfMode } = { bds: {}, nt: {} }
// Cafeland giả: form gửi đi (POST) được máy chủ giả ghi lại ở đây.
let cfPosted: Record<string, string> | null = null
// Ô của tin khác mặc định (ca cho thuê).
let draftOverride: Record<string, string> = {}
// Máy chủ Alonhadat giả: mỗi lần tải ảnh mã là mã mới (như trang thật).
const captcha = { version: 0, asked: [] as Array<{ attempt: number; image: boolean }> }
const ALO_LISTS: Record<string, string> = {
  '2:2': '<option value="0">---- Tất cả ----</option><option value="132">Quận 1</option><option value="138">Quận 7</option>',
  '2:14': '<option value="0">---- Tất cả ----</option><option value="591">Thành phố Thủ Dầu Một</option>',
  '3:138': '<option value="">---- Tất cả ----</option><option value="843">Phường Tân Hưng</option><option value="845">Phường Tân Phong</option>',
  '3:591': '<option value="">---- Tất cả ----</option><option value="9001">Phường Phú Cường</option>',
  '16:138': '<option value="">---- Chọn dự án ----</option><option value="1664">Căn hộ chung cư An Gia Riverside</option>',
  '16:591': '<option value="">---- Chọn dự án ----</option>'
}
const aloStreets = (district: string) => district === '138'
  ? '<option value="">---- Tất cả ----</option>' + (mode.alo?.noStreet ? '' : '<option value="1600">Đường Nguyễn Thị Thập</option>')
    + '<option value="1601">Đường Nguyễn Văn Linh</option><option value="0">Không có tên trong đây</option>'
  : '<option value="">---- Tất cả ----</option><option value="0">Không có tên trong đây</option>'

function draft(): ListingDraft {
  let d = emptyListingDraft()
  const set = (key: string, value: string) => { d = setListingFieldByUser(d, key as never, value).draft }
  const base: Record<string, string> = { deal: 'Bán', propertyType: 'Nhà riêng', province: 'Hồ Chí Minh', district: 'Quận 7', oldWard: 'Phường Tân Phong',
    ward: 'Phường Tân Hưng', street: 'Nguyễn Thị Thập', houseNumber: '12/3', area: '62,5', width: '4', length: '15,5', price: '8,5 tỷ',
    priceUnit: 'Tổng giá', legal: 'Sổ hồng', bedrooms: '4', bathrooms: '3', floors: '3', direction: 'Đông Nam', furniture: 'Đầy đủ',
    roadWidth: '6', frontage: '4', title: 'Bán nhà hẻm xe hơi Nguyễn Thị Thập Quận 7, 62m2, 4 phòng ngủ, sổ hồng riêng',
    description: 'Nhà hẻm xe hơi đường Nguyễn Thị Thập, Quận 7. Diện tích 62m2, ngang 4m dài 15,5m, 1 trệt 2 lầu, 4 phòng ngủ, 3 vệ sinh. Sổ hồng riêng.'
      + ' Hẻm trước nhà rộng 6m, xe hơi vào tận cửa, gần chợ Tân Mỹ, trường học, bệnh viện. Khu dân cư an ninh, yên tĩnh, thuận tiện đi lại về trung tâm.' }
  for (const [key, value] of Object.entries({ ...base, ...draftOverride })) set(key, value)
  return { ...d, photos: [1, 2, 3].map(i => ({ id: `p${i}`, name: `p${i}.jpg`, cloudUrl: `https://kho.test/p${i}.jpg`, source: { kind: 'user' } })) } as ListingDraft
}

app.whenReady().then(async () => {
  const ses = session.fromPartition('listing-post-smoke')
  ses.protocol.handle('https', async request => {
    const url = new URL(request.url)
    const html = (body: string) => new Response(body, { headers: { 'content-type': 'text/html; charset=utf-8' } })
    if (url.hostname === 'batdongsan.com.vn' && url.pathname === '/nguoi-ban/dang-tin') return html(FAKE.batdongsan(mode.bds))
    if (url.hostname === 'batdongsan.com.vn' && url.pathname === '/nguoi-ban/dang-tin-thanh-cong') return html(FAKE.BATDONGSAN_DONE)
    if (url.hostname === 'www.chotot.com' && url.pathname === '/dang-tin') return html(FAKE.nhatot(mode.nt))
    if (url.hostname === 'www.chotot.com' && url.pathname === '/dang-tin/thanh-cong') return html(FAKE.NHATOT_DONE)
    if (url.hostname === 'cdn.chotot.com') return new Response(PNG, { headers: { 'content-type': 'image/png' } })
    if (url.hostname === 'id.cafeland.vn') {
      const cf = mode.cf || {}
      if (request.method === 'POST' && url.pathname === '/tai-khoan/dang-tin/ban-mua') {
        cfPosted = Object.fromEntries(new URLSearchParams(await request.text()))
        return html(FAKE.cafelandResult(cf.result || 'ok'))
      }
      if (url.pathname === '/tai-khoan/dang-tin' || url.pathname === '/tai-khoan/dang-tin/cho-thue') {
        return html(cf.login ? FAKE.CAFELAND_LOGIN : FAKE.cafeland({ ...cf, rent: url.pathname.endsWith('/cho-thue') }))
      }
    }
    if (url.hostname === 'alonhadat.com.vn') {
      const alo = mode.alo || {}
      const q = url.searchParams
      const text = (body: string) => new Response(body, { headers: { 'content-type': 'text/html; charset=utf-8' } })
      if (url.pathname === '/dang-tin-nha-dat.html') return html(FAKE.alonhadat({ contact: alo.contact !== false }))
      if (url.pathname === '/CaptchaGenerator.ashx') { captcha.version += 1; return new Response(PNG, { headers: { 'content-type': 'image/png' } }) }
      if (url.pathname === '/handler/Handler.ashx') {
        const command = q.get('command')
        if (command === '10') return text(alo.login === false ? '0' : '1')
        if (command === '11') return text(q.get('captcha') === `K${captcha.version}` ? '1' : '0')
        if (command === '4') return text(aloStreets(q.get('mahuyen') || ''))
        return text(ALO_LISTS[`${command}:${q.get('matinh') || q.get('mahuyen')}`] || '<option value="">----</option>')
      }
      if (url.pathname === '/publish/handler/Handler.ashx') return text(alo.quota ? '0' : '1')
      if (url.pathname === '/publish/handler/AddPropertyHandler.ashx') {
        return html(alo.reject ? `<script>parent.finish_post(0, ${JSON.stringify(alo.reject)})</script>` : '<script>parent.finish_post(1, "")</script>')
      }
    }
    return new Response('not found', { status: 404 })
  })
  const win = new BrowserWindow({ show: false, width: 1280, height: 900, webPreferences: { session: ses, offscreen: true, backgroundThrottling: false } })
  const page = new PageController(win.webContents, { immediateScripts: true })
  const exec = new BlockExecutor()
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'listing-post-photos-'))
  const out: Record<string, unknown> = { startedAt: new Date().toISOString() }

  async function runCase(name: string, site: 'batdongsan' | 'nhatot' | 'alonhadat' | 'cafeland', settingsExtra: Record<string, unknown> = {}) {
    captcha.asked = []
    cfPosted = null
    const events: Array<Record<string, unknown>> = []
    const blocks: Array<Record<string, unknown>> = []
    const cleaned: number[] = []
    const success = () => ({ ok: true, dryRun: false, next: 'continue', pace: null, outcomes: [], target: { done: true, status: 'hoàn thành', note: null, schedule: null },
      campaign: { effect: 'none', note: null }, account: { effect: 'none', loginEffect: 'none' }, safety: [] })
    const api: any = {
      targetRunId: 7, leaseToken: 'lease', target: { id: 5, campaign_id: 9, name: 'Bán nhà Quận 7', phone: null, uid: 'listing:41', email: null },
      actions: {}, gateSettings: {}, signal: new AbortController().signal,
      beginMilestone: async (step: unknown) => { events.push({ type: 'begin', step }); return 'ok' },
      reportMilestone: async (step: unknown, raw: unknown) => { events.push({ type: 'report', step, raw }); return success() },
      reportMilestones: async () => success(), claimExtraTargets: async () => ({ items: [] }), beginExtraMilestone: async () => 'ok',
      reportExtra: async () => success(), shouldStop: () => false,
      progress: (text: string, level: string) => events.push({ type: 'progress', text, level }), trace: () => undefined
    }
    const started = Date.now()
    const end = await runListingPostTarget({
      api, site, actionCode: `web_post_${site}`, actionName: 'Đăng tin',
      settings: { site, groupId: 'g1', listingPostId: 41, specVersion: 1, overrides: {},
        settings: { packageCode: 'normal', days: null, maxFeeVnd: 50000, posterType: site === 'nhatot' ? 'personal' : null, ...settingsExtra } } as any,
      spec: site === 'batdongsan' ? BATDONGSAN_SPEC : site === 'alonhadat' ? ALONHADAT_SPEC : site === 'cafeland' ? CAFELAND_SPEC : NHATOT_SPEC,
      askCaptcha: async ({ attempt, image }) => {
        captcha.asked.push({ attempt, image: /^data:image\/png;base64,/.test(image) })
        const answers = mode.alo?.answers || ['@']
        const answer = answers[Math.min(attempt, answers.length - 1)]
        return answer === '@' ? `K${captcha.version}` : answer
      },
      loadListing: async id => { const d = draft(); return { id, draft: d, media: d.photos } },
      preparePhotos: async photos => {
        const paths = photos.map((p, i) => { const file = path.join(tmp, `${name}-${i}.png`); fs.writeFileSync(file, PNG); return file })
        return { paths, cleanup: () => { cleaned.push(paths.length); for (const file of paths) fs.rmSync(file, { force: true }) } }
      },
      runBlock: async (blockName, input) => {
        const t0 = Date.now()
        const r = await exec.execute({ code: __BLOCKS__[blockName], blockName, timeoutMs: 120000 }, { input, page, vars: {}, signal: new AbortController().signal,
          onLog: () => undefined })
        blocks.push({ name: blockName, ms: Date.now() - t0, success: r.success, error: r.error, output: r.output })
        return r.success ? { ok: true, output: r.output } : { ok: false, error: String(r.error || 'lỗi block') }
      }
    })
    const state = await win.webContents.executeJavaScript(`sessionStorage.getItem('fake')`).catch(() => null)
    const result = { ms: Date.now() - started, end, events, blocks, cleaned, state: state ? JSON.parse(state) : null, url: win.webContents.getURL(),
      asked: captcha.asked.slice(), posted: cfPosted }
    out[name] = result
    fs.writeFileSync(OUT, JSON.stringify(out, null, 1))
    // Mỗi ca bắt đầu từ phiên trang sạch.
    await win.webContents.executeJavaScript(`sessionStorage.clear()`).catch(() => undefined)
    return result
  }

  try {
    mode = { bds: { mode: 'normal', fee: 0 }, nt: {} }
    await runCase('bdsPosted', 'batdongsan')
    mode = { bds: { mode: 'normal', fee: 66150 }, nt: {} }
    await runCase('bdsFeeOver', 'batdongsan')
    mode = { bds: { mode: 'login' }, nt: {} }
    await runCase('bdsLogin', 'batdongsan')
    mode = { bds: {}, nt: { mode: 'normal' } }
    await runCase('ntPosted', 'nhatot')
    mode = { bds: {}, nt: { mode: 'prefill' } }
    await runCase('ntPrefill', 'nhatot')
    mode = { bds: {}, nt: {}, alo: {} }
    await runCase('aloPosted', 'alonhadat')
    mode = { bds: {}, nt: {}, alo: { answers: ['SAI', '@'], noStreet: true } }
    await runCase('aloWrongThenRight', 'alonhadat')
    mode = { bds: {}, nt: {}, alo: { answers: [null] } }
    await runCase('aloLater', 'alonhadat')
    mode = { bds: {}, nt: {}, alo: { answers: ['SAI'] } }
    await runCase('aloWrong3', 'alonhadat')
    mode = { bds: {}, nt: {}, alo: { login: false } }
    await runCase('aloLogin', 'alonhadat')
    mode = { bds: {}, nt: {}, alo: { quota: true } }
    await runCase('aloQuota', 'alonhadat')
    mode = { bds: {}, nt: {}, alo: { contact: false } }
    await runCase('aloContact', 'alonhadat')
    mode = { bds: {}, nt: {}, alo: { reject: 'Tin đăng bị trùng với tin đã có.' } }
    await runCase('aloRejected', 'alonhadat')
    mode = { bds: {}, nt: {}, cf: { ai: true } }
    await runCase('cfPosted', 'cafeland')
    mode = { bds: {}, nt: {}, cf: { noStreet: true } }
    draftOverride = { deal: 'Cho thuê', propertyType: 'Căn hộ chung cư', price: '15 triệu', priceUnit: 'Mỗi tháng', floors: '', furniture: 'Cơ bản' }
    await runCase('cfRent', 'cafeland')
    draftOverride = {}
    mode = { bds: {}, nt: {}, cf: { fee: 5000 } }
    await runCase('cfFee', 'cafeland')
    mode = { bds: {}, nt: {}, cf: { login: true } }
    await runCase('cfLogin', 'cafeland')
    mode = { bds: {}, nt: {}, cf: { contact: false } }
    await runCase('cfContact', 'cafeland')
    mode = { bds: {}, nt: {}, cf: { loadError: true } }
    await runCase('cfLoadError', 'cafeland')
    mode = { bds: {}, nt: {}, cf: { dup: true } }
    await runCase('cfDup', 'cafeland')
    mode = { bds: {}, nt: {}, cf: { photoFail: true } }
    await runCase('cfPhotoFail', 'cafeland')
    mode = { bds: {}, nt: {}, cf: { result: 'reject' } }
    await runCase('cfRejected', 'cafeland')
    mode = { bds: {}, nt: {}, cf: { result: 'topUp' } }
    await runCase('cfTopUp', 'cafeland')
  } catch (error: any) {
    out.fatal = String(error?.stack || error)
  }
  out.finishedAt = new Date().toISOString()
  fs.writeFileSync(OUT, JSON.stringify(out, null, 1))
  app.exit(0)
})
