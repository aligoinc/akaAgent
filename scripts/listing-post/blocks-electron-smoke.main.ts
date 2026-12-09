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
import { ALONHADAT_SPEC, BATDONGSAN_SPEC, CAFELAND_SPEC, GULAND_SPEC, MUABAN_SPEC, NHATOT_SPEC, defaultListingSiteSettings, emptyListingDraft, setListingFieldByUser, type ListingDraft, type ListingSite, type ListingSiteSpec } from '../../src/shared/listingPost'
import { buildListingPostRunInput } from '../../src/shared/listingPostRun'
import { LISTING_PRECHECK_BLOCKS, listingPrecheckResultOf, listingPrecheckValues } from '../../src/shared/listingPostPrecheck'

declare const __BLOCKS__: Record<string, string>
// eslint-disable-next-line @typescript-eslint/no-var-requires
const FAKE = require('./fake-sites.cjs')
const OUT = process.env.SMOKE_OUT || 'blocks-electron-smoke.json'
app.on('window-all-closed', () => {})
if (process.env.SMOKE_USERDATA) app.setPath('userData', process.env.SMOKE_USERDATA)

// 1x1 PNG trắng cho ảnh trên kho Nhà Tốt giả.
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=', 'base64')

type AloMode = { login?: boolean; quota?: boolean; contact?: boolean; reject?: string; answers?: Array<string | null>; noStreet?: boolean; posted?: boolean; listError?: boolean }
type CfMode = { login?: boolean; ai?: boolean; noStreet?: boolean; loadError?: boolean; dup?: boolean; photoFail?: boolean; fee?: number; contact?: boolean;
  result?: 'ok' | 'reject' | 'topUp' }
type GlMode = { login?: boolean; contact?: boolean; loadError?: boolean; noRoad?: boolean; dup?: boolean; photoFail?: boolean; result?: 'ok' | 'reject' }
type MbMode = { login?: boolean; contact?: boolean; restore?: boolean; loadError?: boolean; noStreet?: boolean; photoFail?: boolean; quota?: boolean;
  step1?: 'reject'; step2?: 'noFree'; freePrice?: number; result?: 'ok' | 'reject' | 'pay'; v1?: boolean }
let mode: { bds: { mode?: string; fee?: number; warn?: boolean; payTotal?: number; noLegal?: boolean; slowDistricts?: boolean }; nt: { mode?: string; pkgPrice?: number; confirmTotal?: number; lostClicks?: number };
  alo?: AloMode; cf?: CfMode; gl?: GlMode; mb?: MbMode } = { bds: {}, nt: {} }
// Trang giả chuyển sang tên miền khác (Nhà Tốt: chotot.com → nhatot.com) thì ghi các ô lên đây (POST /__fake-state).
let fakeState: Record<string, unknown> | null = null
// Cafeland / Guland giả: form gửi đi (POST) được máy chủ giả ghi lại ở đây.
let cfPosted: Record<string, string> | null = null
let cfDupAsked: Array<Record<string, unknown>> = []
let glPosted: Record<string, string> | null = null
const glServer = { dupAsked: 0, uploads: 0, roadSearch: [] as string[] }
// Mua Bán giả: tin tạo ở bước 1, dịch vụ chọn ở bước 2, số lần trang gửi tên đường mới, lượt hỏi còn Tin miễn phí.
const mbServer = { created: null as Record<string, unknown> | null, bought: null as Record<string, unknown> | null, paid: null as Record<string, unknown> | null,
  streetsAdded: 0, freeAsked: [] as string[] }
// Ô "Sửa riêng" của tin cho từng trang (Guland: diện tích đất ở, năm xây).
let siteOverrides: Record<string, string> = {}
// Ô của tin khác mặc định (ca cho thuê).
let draftOverride: Record<string, string> = {}
// Máy chủ Alonhadat giả: mỗi lần tải ảnh mã là mã mới (như trang thật).
const captcha = { version: 0, asked: [] as Array<{ attempt: number; image: boolean }> }
// Quản lý tin Alonhadat giả: tiêu đề tin thử, các lượt đọc danh sách (nhóm:trước / sau khi gửi form).
const ALO_TITLE = 'Bán nhà hẻm xe hơi Nguyễn Thị Thập Quận 7, 62m2, 4 phòng ngủ, sổ hồng riêng'
const aloLists: string[] = []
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
    if (request.method === 'POST' && url.pathname === '/__fake-state') {
      fakeState = { ...(fakeState || {}), ...JSON.parse(await request.text()) }
      return new Response('{}', { headers: { 'content-type': 'application/json' } })
    }
    if (url.hostname === 'batdongsan.com.vn' && url.pathname === '/nguoi-ban/dang-tin') return html(FAKE.batdongsan(mode.bds))
    if (url.hostname === 'www.chotot.com' && url.pathname === '/dang-tin') return html(FAKE.nhatot(mode.nt))
    if (url.hostname === 'www.nhatot.com' && url.pathname === '/dashboard/pos/new/123456789') return html(FAKE.nhatotPos(mode.nt))
    if (url.hostname === 'cdn.chotot.com') return new Response(PNG, { headers: { 'content-type': 'image/png' } })
    if (url.hostname === 'id.cafeland.vn') {
      const cf = mode.cf || {}
      if (request.method === 'POST' && url.pathname === '/tai-khoan/dang-tin/ban-mua') {
        cfPosted = Object.fromEntries(new URLSearchParams(await request.text()))
        return html(FAKE.cafelandResult(cf.result || 'ok'))
      }
      if (url.pathname === '/tai-khoan/tin-dang.html') return html(FAKE.CAFELAND_MANAGE)
      if (url.pathname === '/khu-vuc/tinh-thanh') {
        return new Response(JSON.stringify({ data: [{ id: '1', name: 'Hà Nội' }, { id: '79', name: 'Hồ Chí Minh' }] }), { headers: { 'content-type': 'application/json' } })
      }
      if (request.method === 'POST' && url.pathname === '/tai-khoan/dang-tin/kiem-tra-noi-dung-trung') {
        cfDupAsked.push(JSON.parse(await request.text()))
        const matches = cf.dup ? [{ title: 'Bán nhà hẻm xe hơi Nguyễn Thị Thập Quận 7, 62m2, 4 phòng ngủ, sổ hồng riêng', title_percent: 89.2 }] : []
        return new Response(JSON.stringify({ matches }), { headers: { 'content-type': 'application/json' } })
      }
      if (url.pathname === '/tai-khoan/dang-tin' || url.pathname === '/tai-khoan/dang-tin/cho-thue') {
        return html(cf.login ? FAKE.CAFELAND_LOGIN : FAKE.cafeland({ ...cf, rent: url.pathname.endsWith('/cho-thue') }))
      }
    }
    if (url.hostname === 'guland.vn') {
      const gl = mode.gl || {}
      const json = (body: unknown) => new Response(JSON.stringify(body), { headers: { 'content-type': 'application/json' } })
      if (url.pathname === '/ky-gui') return html(gl.login ? FAKE.GULAND_LOGIN : FAKE.guland({ loadError: !!gl.loadError, contact: gl.contact !== false }))
      if (url.pathname === '/search-road') {
        const district = url.searchParams.get('district_id') || ''
        glServer.roadSearch.push(`${url.searchParams.get('keyword')}@${district}`)
        const roads: Record<string, Array<{ id: number; text: string }>> = {
          '778': [{ id: 74580, text: 'Đường Nguyễn Thị Thập' }, { id: 74581, text: 'Đường Nguyễn Thị Thập nối dài' }],
          '26734': [{ id: 74580, text: 'Đường Nguyễn Thị Thập' }],
          '00166': [{ id: 244791, text: 'Đường Trần Duy Hưng' }]
        }
        return json({ data: gl.noRoad ? [] : roads[district] || [] })
      }
      if (request.method === 'POST' && url.pathname === '/post/upload-images') {
        glServer.uploads += 1
        return json(gl.photoFail && glServer.uploads === 2 ? { status: 0, message: 'Ảnh không đúng định dạng, vui lòng chọn ảnh khác' }
          : { status: 1, image: `tmp/fake-${glServer.uploads}.jpg` })
      }
      if (request.method === 'POST' && url.pathname === '/post/check-dup') {
        glServer.dupAsked += 1
        return json(gl.dup ? { status: 0, message: 'Tin đăng của bạn trùng với tin đã đăng trước đó' } : { status: 1 })
      }
      if (request.method === 'POST' && url.pathname === '/post/create-3') {
        glPosted = Object.fromEntries(new URLSearchParams(await request.text()))
        return json(gl.result === 'reject' ? { status: 0, message: 'Tiêu đề không được chứa số điện thoại' }
          : { status: 1, message: 'Đăng tin thành công', redirect_url: '/tin-da-dang-1?status=0' })
      }
      if (url.pathname.startsWith('/tin-da-dang-')) return html(FAKE.GULAND_POSTED)
    }
    if (url.hostname === 'muaban.net') {
      const mb = mode.mb || {}
      const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
      if (url.pathname === '/dang-tin') return html(FAKE.muaban(mb))
      if (url.pathname === '/listing/v1/services/self') {
        mbServer.freeAsked.push(request.headers.get('authorization') || '')
        return json(mb.quota ? { has_free: false, all: [{ code: 'RV_FREE', next_free: '2026-12-20T10:00:00+07:00', days: 30, quantity: 10 }] }
          : { has_free: true, all: [{ code: 'RV_FREE', days: 30, quantity: 10 }] })
      }
      if (request.method === 'POST' && url.pathname === '/listing/v1/streets/add') { mbServer.streetsAdded += 1; return json({ id: 999 }, 201) }
      if (request.method === 'POST' && url.pathname === '/listing/v1/classifieds') {
        mbServer.created = JSON.parse(await request.text())
        return mb.step1 === 'reject' ? json({ errors: [{ message: 'Tiêu đề không được chứa số điện thoại' }] }, 400) : json({ id: 90001234, code: 'success' })
      }
      if (request.method === 'POST' && /^\/listing\/v1\/classifieds\/\d+\/services$/.test(url.pathname)) {
        const body = JSON.parse(await request.text())
        mbServer.bought = { service: body.service }
        if (mb.result === 'reject') return json({ message: 'Tin đăng vi phạm quy định đăng tin' }, 400)
        // Giao diện mới: sang trang Thanh toán (Tin miễn phí 0 đ); giao diện cũ: sang Quản lý tin, hoặc Thanh toán khi đòi tiền.
        if (body.v2) return json({ code: 'success', url: `/thanh-toan?total=${mb.result === 'pay' ? 50000 : 0}` })
        return json({ code: 'success', url: mb.result === 'pay' ? '/thanh-toan?total=50000' : '/quan-ly-tin?tab=cho-duyet' })
      }
      if (/^\/listing\/v1\/classifieds\/\d+\/buy-service$/.test(url.pathname)) return json({ url: '/ban-nha-hem-xe-hoi-nguyen-thi-thap-quan-7-id90001234' })
      if (request.method === 'POST' && url.pathname === '/listing/v1/services/buy-cart') { mbServer.paid = JSON.parse(await request.text()); return json({ code: 'success' }) }
      if (url.pathname === '/service-succeeds') return html(FAKE.MUABAN_SUCCEEDED)
      if (url.pathname === '/quan-ly-tin') return html(FAKE.MUABAN_DONE)
      if (url.pathname === '/thanh-toan') return html(FAKE.muabanCheckout(Number(url.searchParams.get('total')) || 0))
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
      if (url.pathname === '/publish/handler/Handler.ashx' && q.get('command') === '1') {
        // Quản lý tin (trang thật đọc 09/12/2026): nhóm 1 có sẵn một tin cũ cùng tiêu đề, tin vừa đăng hiện ở nhóm chờ duyệt.
        if (alo.listError) return new Response('lỗi', { status: 500 })
        const row = (id: number) => `<tr><td>1</td><td><input type='hidden' id='id' value='${id}'/><span class='matin'>${id}</span></td><td></td><td><div class='title'><a href='/ban-nha-hem-xe-hoi-${id}.html'>${ALO_TITLE}</a></div></td></tr>`
        const rows = q.get('status') === '0' && alo.posted ? [row(19272090)] : q.get('status') === '1' ? [row(19000001)] : []
        aloLists.push(`${q.get('status')}:${alo.posted ? 'sau' : 'trước'}`)
        return text(rows.length ? `<input type='hidden' id='status' value='0'/><div class='list-property'><table><tr><th>STT</th></tr>${rows.join('')}</table></div>`
          : "<div class='notfound'>Không tìm thấy kết quả</div>")
      }
      if (url.pathname === '/publish/handler/Handler.ashx') return text(alo.quota ? '0' : '1')
      if (url.pathname === '/publish/handler/AddPropertyHandler.ashx') {
        if (!alo.reject) alo.posted = true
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

  async function runCase(name: string, site: 'batdongsan' | 'nhatot' | 'alonhadat' | 'cafeland' | 'guland' | 'muaban', settingsExtra: Record<string, unknown> = {}) {
    captcha.asked = []
    aloLists.length = 0
    cfPosted = null
    glPosted = null
    glServer.dupAsked = 0
    glServer.uploads = 0
    glServer.roadSearch = []
    Object.assign(mbServer, { created: null, bought: null, paid: null, streetsAdded: 0, freeAsked: [] })
    fakeState = null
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
      settings: { site, groupId: 'g1', listingPostId: 41, specVersion: 1, overrides: siteOverrides,
        settings: { packageCode: 'normal', days: null, maxFeeVnd: 50000, posterType: site === 'nhatot' || site === 'guland' ? 'personal' : null, ...settingsExtra } } as any,
      spec: site === 'batdongsan' ? BATDONGSAN_SPEC : site === 'alonhadat' ? ALONHADAT_SPEC : site === 'cafeland' ? CAFELAND_SPEC
        : site === 'guland' ? GULAND_SPEC : site === 'muaban' ? MUABAN_SPEC : NHATOT_SPEC,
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
    const result = { ms: Date.now() - started, end, events, blocks, cleaned, state: state ? JSON.parse(state) : fakeState, url: win.webContents.getURL(),
      asked: captcha.asked.slice(), aloLists: aloLists.slice(), posted: cfPosted || glPosted, gl: { ...glServer, roadSearch: glServer.roadSearch.slice() },
      mb: { ...mbServer, freeAsked: mbServer.freeAsked.slice() } }
    out[name] = result
    fs.writeFileSync(OUT, JSON.stringify(out, null, 1))
    // Mỗi ca bắt đầu từ phiên trang sạch.
    await win.webContents.executeJavaScript(`sessionStorage.clear()`).catch(() => undefined)
    return result
  }

  // Kiểm trên trang lúc soạn tin: chạy block kiểm thật như tiến trình chính (listingPrecheckService), giá trị dựng như form (useListingPrecheck).
  const SPECS: Record<ListingSite, ListingSiteSpec> = { batdongsan: BATDONGSAN_SPEC, nhatot: NHATOT_SPEC, alonhadat: ALONHADAT_SPEC, cafeland: CAFELAND_SPEC,
    guland: GULAND_SPEC, muaban: MUABAN_SPEC }
  const PRECHECK_URL: Record<string, string> = {
    batdongsan: 'https://batdongsan.com.vn/nguoi-ban/dang-tin', nhatot: 'https://www.chotot.com/dang-tin?category_group=1',
    alonhadat: 'https://alonhadat.com.vn/dang-tin-nha-dat.html', cafeland: 'https://id.cafeland.vn/tai-khoan/dang-tin', guland: 'https://guland.vn/ky-gui',
    muaban: 'https://muaban.net/dang-tin'
  }
  async function runPrecheck(name: string, site: ListingSite) {
    captcha.asked = []
    cfPosted = null
    glPosted = null
    glServer.uploads = 0
    glServer.roadSearch = []
    Object.assign(mbServer, { created: null, bought: null, paid: null, streetsAdded: 0, freeAsked: [] })
    fakeState = null
    cfDupAsked = []
    // Ca đăng Nhà Tốt kết thúc ở nhatot.com nên trạng thái giả của chotot.com (sessionStorage) còn sót "submitted": mở trang của ca kiểm rồi xoá trước.
    await win.loadURL(PRECHECK_URL[site]).catch(() => undefined)
    await win.webContents.executeJavaScript(`sessionStorage.removeItem('fake')`).catch(() => undefined)
    const spec = SPECS[site]
    const settings = { ...defaultListingSiteSettings(spec), posterType: site === 'nhatot' || site === 'guland' ? 'personal' : null } as any
    const input = buildListingPostRunInput(draft(), spec, siteOverrides as any, settings)
    const values = listingPrecheckValues(site, input.values)
    const started = Date.now()
    const blockName = LISTING_PRECHECK_BLOCKS[site]
    const r = await exec.execute({ code: __BLOCKS__[blockName], blockName, timeoutMs: 120000 },
      { input: { values, poster: input.poster, waitMs: 30000 }, page, vars: {}, signal: new AbortController().signal, onLog: () => undefined })
    const state = await win.webContents.executeJavaScript(`sessionStorage.getItem('fake')`).catch(() => null)
    const result = { precheck: true, ms: Date.now() - started, success: r.success, error: r.error, output: r.output,
      result: listingPrecheckResultOf(r.success ? r.output : null, r.success ? undefined : String(r.error || '')), values: Object.keys(values),
      state: state ? JSON.parse(state) : fakeState, url: win.webContents.getURL(), asked: captcha.asked.slice(), posted: cfPosted || glPosted, cfDup: cfDupAsked.slice(),
      alo: { posted: !!mode.alo?.posted }, gl: { uploads: glServer.uploads, roadSearch: glServer.roadSearch.slice() },
      mb: { created: mbServer.created, streetsAdded: mbServer.streetsAdded,
        draft: site === 'muaban' ? await win.webContents.executeJavaScript(`localStorage.getItem('mbn_posting_classified')`).catch(() => 'ERR') : undefined } }
    out[name] = result
    fs.writeFileSync(OUT, JSON.stringify(out, null, 1))
    await win.webContents.executeJavaScript(`sessionStorage.clear()`).catch(() => undefined)
    return result
  }

  try {
    if (process.env.SMOKE_ONLY !== 'pre') {
    mode = { bds: { mode: 'normal', fee: 0 }, nt: {} }
    await runCase('bdsPosted', 'batdongsan')
    mode = { bds: { mode: 'normal', fee: 0, noLegal: true }, nt: {} }
    await runCase('bdsNoLegal', 'batdongsan')
    mode = { bds: { mode: 'normal', fee: 0, slowDistricts: true }, nt: {} }
    await runCase('bdsSlowList', 'batdongsan')
    mode = { bds: { mode: 'normal', fee: 0, warn: true }, nt: {} }
    await runCase('bdsWarn', 'batdongsan')
    mode = { bds: { mode: 'normal', fee: 0, payTotal: 30000 }, nt: {} }
    await runCase('bdsPayFee', 'batdongsan')
    mode = { bds: { mode: 'normal', fee: 66150 }, nt: {} }
    await runCase('bdsFeeOver', 'batdongsan')
    mode = { bds: { mode: 'login' }, nt: {} }
    await runCase('bdsLogin', 'batdongsan')
    mode = { bds: {}, nt: { mode: 'normal' } }
    await runCase('ntPosted', 'nhatot')
    mode = { bds: {}, nt: { mode: 'prefill' } }
    await runCase('ntPrefill', 'nhatot')
    mode = { bds: {}, nt: { mode: 'normal', lostClicks: 1 } }
    await runCase('ntLostClick', 'nhatot')
    mode = { bds: {}, nt: { mode: 'normal', confirmTotal: 15000 } }
    await runCase('ntFee', 'nhatot')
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
    mode = { bds: {}, nt: {}, alo: { listError: true } }
    await runCase('aloNoList', 'alonhadat')
    mode = { bds: {}, nt: {}, cf: { ai: true } }
    await runCase('cfPosted', 'cafeland')
    mode = { bds: {}, nt: {}, cf: { noStreet: true } }
    draftOverride = { deal: 'Cho thuê', propertyType: 'Căn hộ chung cư', price: '15 triệu', priceUnit: 'Mỗi tháng', floors: '', furniture: 'Cơ bản' }
    await runCase('cfRent', 'cafeland')
    draftOverride = {}
    // Ô bắt buộc riêng của tin cho thuê (form thật 09/12/2026): phòng trọ "Số người tối đa", văn phòng "Thời hạn thuê tối thiểu" (block chọn
    // đơn vị Tháng); bản block cũ (V742) bỏ trống, trang báo thiếu.
    mode = { bds: {}, nt: {}, cf: {} }
    draftOverride = { deal: 'Cho thuê', propertyType: 'Phòng trọ', price: '3,5 triệu', priceUnit: 'Mỗi tháng', area: '20', bedrooms: '', floors: '', legal: '' }
    siteOverrides = { maxOccupants: '3' }
    await runCase('cfRoom', 'cafeland')
    draftOverride = { deal: 'Cho thuê', propertyType: 'Văn phòng, mặt bằng kinh doanh', price: '50 triệu', priceUnit: 'Mỗi tháng', area: '120', bedrooms: '',
      floors: '', legal: '' }
    siteOverrides = { minLeaseTerm: '12' }
    await runCase('cfOffice', 'cafeland')
    draftOverride = {}
    siteOverrides = {}
    // Danh sách tỉnh về sau khi block đã mở hộp chọn (chạy thật 09/12/2026): hộp đứng "Đang tải", block đóng rồi mở lại.
    mode = { bds: {}, nt: {}, cf: { lateList: true } }
    await runCase('cfLateList', 'cafeland')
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
    // Guland: nhà riêng để bán cần "Sửa riêng" số năm xây; diện tích đất ở mặc định bằng diện tích tin (anh chốt 09/12/2026).
    siteOverrides = { builtYears: '5' }
    mode = { bds: {}, nt: {}, gl: {} }
    await runCase('glPosted', 'guland')
    mode = { bds: {}, nt: {}, gl: { noRoad: true } }
    await runCase('glNoRoad', 'guland')
    mode = { bds: {}, nt: {}, gl: { login: true } }
    await runCase('glLogin', 'guland')
    mode = { bds: {}, nt: {}, gl: { contact: false } }
    await runCase('glContact', 'guland')
    mode = { bds: {}, nt: {}, gl: { loadError: true } }
    await runCase('glLoadError', 'guland')
    mode = { bds: {}, nt: {}, gl: { photoFail: true } }
    await runCase('glPhotoFail', 'guland')
    mode = { bds: {}, nt: {}, gl: { dup: true } }
    await runCase('glDup', 'guland')
    mode = { bds: {}, nt: {}, gl: { result: 'reject' } }
    await runCase('glRejected', 'guland')
    // Tin chờ lấy sổ: không để "Tình trạng sổ" chọn sẵn "Sổ sẵn" (anh chốt 09/12/2026).
    mode = { bds: {}, nt: {}, gl: {} }
    draftOverride = { legal: 'Chờ sổ' }
    await runCase('glPendingBook', 'guland')
    draftOverride = {}
    siteOverrides = {}
    draftOverride = { deal: 'Cho thuê', propertyType: 'Căn hộ chung cư', province: 'Hà Nội', district: '', oldWard: '', ward: 'Phường Cầu Giấy',
      street: 'Trần Duy Hưng', houseNumber: 'Tòa A', area: '75', price: '15 triệu', priceUnit: 'Mỗi tháng', legal: '', floors: '', roadWidth: '', frontage: '',
      width: '', length: '', bedrooms: '2', bathrooms: '2', furniture: '',
      title: 'Cho thuê căn hộ 2 phòng ngủ Trần Duy Hưng Cầu Giấy 75m2 đủ nội thất',
      description: 'Cho thuê căn hộ chung cư đường Trần Duy Hưng, phường Cầu Giấy. Diện tích 75m2, 2 phòng ngủ, 2 vệ sinh, đầy đủ nội thất, view thoáng, gần siêu thị.' }
    mode = { bds: {}, nt: {}, gl: {} }
    await runCase('glRent', 'guland')
    draftOverride = {}
    // Mua Bán: tiêu đề tối đa 70 ký tự.
    const MB_TITLE = 'Bán nhà hẻm xe hơi Nguyễn Thị Thập Quận 7, 62m2, 4 phòng ngủ'
    const mbCase = async (name: string, mb: MbMode, extra: Record<string, string> = {}) => {
      mode = { bds: {}, nt: {}, mb }
      draftOverride = { title: MB_TITLE, ...extra }
      // Bán nhà: diện tích đất nhập ở thẻ Mua Bán (anh chốt 09/12/2026).
      siteOverrides = { landArea: '80' }
      await runCase(name, 'muaban')
      draftOverride = {}
      siteOverrides = {}
    }
    await mbCase('mbPosted', { restore: true })
    await mbCase('mbNoStreet', { noStreet: true })
    await mbCase('mbNegotiable', {}, { price: '' })
    await mbCase('mbRent', {}, { deal: 'Cho thuê', propertyType: 'Căn hộ chung cư', province: 'Hà Nội', district: 'Cầu Giấy', oldWard: 'Phường Dịch Vọng',
      ward: 'Phường Cầu Giấy', street: 'Trần Duy Hưng', houseNumber: '', area: '75', price: '15 triệu', priceUnit: 'Mỗi tháng', legal: '', floors: '',
      roadWidth: '', frontage: '', width: '', length: '', bedrooms: '2', bathrooms: '2', direction: '', furniture: 'Đầy đủ',
      title: 'Cho thuê căn hộ 2 phòng ngủ Trần Duy Hưng Cầu Giấy 75m2',
      description: 'Cho thuê căn hộ chung cư đường Trần Duy Hưng, phường Dịch Vọng. Diện tích 75m2, 2 phòng ngủ, 2 vệ sinh, đầy đủ nội thất, gần siêu thị.' })
    await mbCase('mbLogin', { login: true })
    await mbCase('mbContact', { contact: false })
    await mbCase('mbQuota', { quota: true })
    await mbCase('mbLoadError', { loadError: true })
    await mbCase('mbPhotoFail', { photoFail: true })
    await mbCase('mbStep1Reject', { step1: 'reject' })
    await mbCase('mbNoFree', { step2: 'noFree' })
    await mbCase('mbFee', { freePrice: 5000 })
    await mbCase('mbRejected', { result: 'reject' })
    await mbCase('mbPay', { result: 'pay' })
    await mbCase('mbOldLayout', { v1: true })
    }

    // Kiểm trên trang (block web_post_<trang>_precheck): đạt / chưa đăng nhập / thiếu liên hệ / địa chỉ không có trên trang. Không gửi gì.
    const pre = async (name: string, site: ListingSite, m: typeof mode, extra: Record<string, string> = {}, overrides: Record<string, string> = {}) => {
      mode = m
      draftOverride = extra
      siteOverrides = overrides
      await runPrecheck(name, site)
      draftOverride = {}
      siteOverrides = {}
    }
    await pre('preBdsOk', 'batdongsan', { bds: { mode: 'normal', fee: 0 }, nt: {} })
    await pre('preBdsLogin', 'batdongsan', { bds: { mode: 'login' }, nt: {} })
    await pre('preBdsWard', 'batdongsan', { bds: { mode: 'normal', fee: 0 }, nt: {} }, { oldWard: 'Phường Không Có' })
    await pre('preNtOk', 'nhatot', { bds: {}, nt: { mode: 'normal' } })
    // Nhà Tốt chọn phường theo địa chỉ cũ (oldWard); Alonhadat thử phường cũ rồi phường mới.
    await pre('preNtWard', 'nhatot', { bds: {}, nt: { mode: 'normal' } }, { oldWard: 'Phường Không Có' })
    // Hộp nhớ địa chỉ lần trước (TP.HCM) mà tin ở Hà Nội: trang mở danh sách từng bước sau khi xoá tỉnh (trang thật 09/12/2026).
    await pre('preNtStep', 'nhatot', { bds: {}, nt: { mode: 'stepdrawer' } }, { province: 'Hà Nội' })
    await pre('preNtStepWard', 'nhatot', { bds: {}, nt: { mode: 'stepdrawer' } }, { province: 'Hà Nội', oldWard: 'Phường Không Có' })
    await pre('preAloOk', 'alonhadat', { bds: {}, nt: {}, alo: {} })
    await pre('preAloLogin', 'alonhadat', { bds: {}, nt: {}, alo: { login: false } })
    await pre('preAloContact', 'alonhadat', { bds: {}, nt: {}, alo: { contact: false } })
    await pre('preAloWard', 'alonhadat', { bds: {}, nt: {}, alo: {} }, { oldWard: 'Phường Không Có', ward: 'Phường Cũng Không Có' })
    await pre('preCfOk', 'cafeland', { bds: {}, nt: {}, cf: {} })
    await pre('preCfLogin', 'cafeland', { bds: {}, nt: {}, cf: { login: true } })
    await pre('preCfContact', 'cafeland', { bds: {}, nt: {}, cf: { contact: false } })
    await pre('preCfDup', 'cafeland', { bds: {}, nt: {}, cf: { dup: true } })
    await pre('preAloQuota', 'alonhadat', { bds: {}, nt: {}, alo: { quota: true } })
    await pre('preMbQuota', 'muaban', { bds: {}, nt: {}, mb: { quota: true } }, {}, { landArea: '80' })
    await pre('preGlOk', 'guland', { bds: {}, nt: {}, gl: {} }, {}, { builtYears: '5' })
    await pre('preGlLogin', 'guland', { bds: {}, nt: {}, gl: { login: true } })
    await pre('preGlContact', 'guland', { bds: {}, nt: {}, gl: { contact: false } })
    await pre('preGlRoad', 'guland', { bds: {}, nt: {}, gl: { noRoad: true } }, {}, { builtYears: '5' })
    await pre('preMbOk', 'muaban', { bds: {}, nt: {}, mb: {} }, { title: 'Bán nhà hẻm xe hơi Nguyễn Thị Thập Quận 7, 62m2, 4 phòng ngủ' }, { landArea: '80' })
    await pre('preMbLogin', 'muaban', { bds: {}, nt: {}, mb: { login: true } })
    await pre('preMbContact', 'muaban', { bds: {}, nt: {}, mb: { contact: false } })
    await pre('preMbWard', 'muaban', { bds: {}, nt: {}, mb: {} }, { oldWard: 'Phường Không Có' }, { landArea: '80' })
    await pre('preMbNoStreet', 'muaban', { bds: {}, nt: {}, mb: { noStreet: true } }, {}, { landArea: '80' })
    // Khách đang có nháp trên trang (trang hỏi khôi phục): bước kiểm bấm "Đăng tin mới" rồi phải trả nháp về như cũ.
    await pre('preMbRestore', 'muaban', { bds: {}, nt: {}, mb: { restore: true } }, {}, { landArea: '80' })
  } catch (error: any) {
    out.fatal = String(error?.stack || error)
  }
  out.finishedAt = new Date().toISOString()
  fs.writeFileSync(OUT, JSON.stringify(out, null, 1))
  app.exit(0)
})
