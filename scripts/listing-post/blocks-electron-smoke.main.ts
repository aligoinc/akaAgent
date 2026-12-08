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
import { BATDONGSAN_SPEC, NHATOT_SPEC, emptyListingDraft, setListingFieldByUser, type ListingDraft } from '../../src/shared/listingPost'

declare const __BLOCKS__: Record<string, string>
// eslint-disable-next-line @typescript-eslint/no-var-requires
const FAKE = require('./fake-sites.cjs')
const OUT = process.env.SMOKE_OUT || 'blocks-electron-smoke.json'
app.on('window-all-closed', () => {})
if (process.env.SMOKE_USERDATA) app.setPath('userData', process.env.SMOKE_USERDATA)

// 1x1 PNG trắng cho ảnh trên kho Nhà Tốt giả.
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=', 'base64')

let mode: { bds: { mode?: string; fee?: number }; nt: { mode?: string } } = { bds: {}, nt: {} }

function draft(): ListingDraft {
  let d = emptyListingDraft()
  const set = (key: string, value: string) => { d = setListingFieldByUser(d, key as never, value).draft }
  const base: Record<string, string> = { deal: 'Bán', propertyType: 'Nhà riêng', province: 'Hồ Chí Minh', district: 'Quận 7', oldWard: 'Phường Tân Phong',
    ward: 'Phường Tân Hưng', street: 'Nguyễn Thị Thập', houseNumber: '12/3', area: '62,5', width: '4', length: '15,5', price: '8,5 tỷ',
    priceUnit: 'Tổng giá', legal: 'Sổ hồng', bedrooms: '4', bathrooms: '3', floors: '3', direction: 'Đông Nam', furniture: 'Đầy đủ',
    roadWidth: '6', frontage: '4', title: 'Bán nhà hẻm xe hơi Nguyễn Thị Thập Quận 7, 62m2, 4 phòng ngủ, sổ hồng riêng',
    description: 'Nhà hẻm xe hơi đường Nguyễn Thị Thập, Quận 7. Diện tích 62m2, ngang 4m dài 15,5m, 1 trệt 2 lầu, 4 phòng ngủ, 3 vệ sinh. Sổ hồng riêng.' }
  for (const [key, value] of Object.entries(base)) set(key, value)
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
    return new Response('not found', { status: 404 })
  })
  const win = new BrowserWindow({ show: false, width: 1280, height: 900, webPreferences: { session: ses, offscreen: true, backgroundThrottling: false } })
  const page = new PageController(win.webContents, { immediateScripts: true })
  const exec = new BlockExecutor()
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'listing-post-photos-'))
  const out: Record<string, unknown> = { startedAt: new Date().toISOString() }

  async function runCase(name: string, site: 'batdongsan' | 'nhatot', settingsExtra: Record<string, unknown> = {}) {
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
      spec: site === 'batdongsan' ? BATDONGSAN_SPEC : NHATOT_SPEC,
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
    const result = { ms: Date.now() - started, end, events, blocks, cleaned, state: state ? JSON.parse(state) : null, url: win.webContents.getURL() }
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
  } catch (error: any) {
    out.fatal = String(error?.stack || error)
  }
  out.finishedAt = new Date().toISOString()
  fs.writeFileSync(OUT, JSON.stringify(out, null, 1))
  app.exit(0)
})
