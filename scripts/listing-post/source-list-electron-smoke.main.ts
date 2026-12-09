// Bài kiểm bộ đọc trang nguồn của Copy từ nguồn (readListingSourceList, src/main/services/listingLinkReader.ts) bằng Electron của repo: trang danh
// sách tin giả của 6 trang (dựng theo cấu trúc trang thật đọc 09/12/2026: thẻ tin có chữ ngày, dữ liệu Next.js, API công khai của Nhà Tốt),
// danh sách vẽ muộn, trang trống, Cloudflare, link không mở. Không ra mạng. Dựng và chạy bằng scripts/listing-post/source-list-electron-smoke.cjs.
import { BrowserWindow, app, session } from 'electron'
import * as fs from 'node:fs'
import { ListingLinkError, readListingSourceList } from '../../src/main/services/listingLinkReader'

const OUT = process.env.SMOKE_OUT || 'source-list-electron-smoke.json'
app.on('window-all-closed', () => {})
if (process.env.SMOKE_USERDATA) app.setPath('userData', process.env.SMOKE_USERDATA)

const TEST_PARTITION = 'listing-source-smoke'
const apiHits: Array<{ url: string; origin: string; cookie: string }> = []

const page = (body: string, head = '') =>
  `<!doctype html><html><head><meta charset="utf-8">${head}</head><body><header>Menu · <a href="/ban-nha-dat">Bán nhà đất</a> · <a href="/dang-tin">Đăng tin</a></header>${body}<footer>Chân trang</footer></body></html>`
const next = (data: unknown) => `<script id="__NEXT_DATA__" type="application/json">${JSON.stringify(data)}</script>`

const PAGES: Record<string, () => string> = {
  // Batdongsan: trang môi giới, thẻ tin có ảnh + tiêu đề cùng link (gộp một), chữ ngày ở thẻ; link chung của trang không phải tin.
  'batdongsan.com.vn/nha-moi-gioi/nguyen-van-a-pb123456': () => page(`<div class="list">
    <div class="card"><a href="/ban-nha-rieng-quan-7-pr45678901?utm=1"><img src="a.jpg"></a><a href="https://batdongsan.com.vn/ban-nha-rieng-quan-7-pr45678901#x"><h3>Bán nhà Quận 7</h3></a><span>Đăng hôm nay</span></div>
    <div class="card"><a href="/ban-can-ho-quan-2-pr45678902"><h3>Bán căn hộ Quận 2</h3></a><span>Đăng 7 giờ trước</span></div>
    <div class="card"><a href="/ban-dat-long-an-pr45678903"><h3>Bán đất Long An</h3></a><span>Đăng 3 ngày trước</span></div>
    <div class="card"><a href="/ban-dat-binh-duong-pr45678904"><h3>Bán đất Bình Dương</h3></a><span>05/12/2026</span></div>
    <div class="card"><a href="/cho-thue-nha-pr45678905"><h3>Cho thuê nhà</h3></a></div></div>`),
  // Nhà Tốt: trang cá nhân không có link tin; mã tài khoản trong dữ liệu Next.js, danh sách tin hỏi API công khai.
  'www.chotot.com/user/abc123': () => page('<div id="app">Đang tải…</div>' + next({ props: { initialState: { profile: { account_id: 991122 } } } })),
  // Nhà Tốt: trang tìm kiếm có link tin.
  'www.nhatot.com/mua-ban-nha-dat-quan-7': () => page(`<ul><li><a href="/mua-ban-nha-dat-quan-7/136285278.htm"><h3>Nhà Quận 7</h3></a><span>2 giờ trước</span></li>
    <li><a href="https://www.nhatot.com/mua-ban-nha-dat-quan-7/136285279.htm#px=SR"><h3>Nhà Quận 7 khác</h3></a><span>hôm qua</span></li></ul>`),
  // Mua Bán: trang cá nhân, danh sách tin trong dữ liệu Next.js.
  'muaban.net/trang-ca-nhan/nguoi-ban-a': () => page('<div>Khung</div>' + next({ props: { pageProps: { profile: { name: 'A' }, classifieds: [
    { url: '/bat-dong-san/ban-nha/ban-nha-quan-7-id71347129', created_at: '2026-12-09T02:00:00Z', publish_at: '2026-12-09T03:00:00Z' },
    { url: 'https://muaban.net/bat-dong-san/ban-dat/ban-dat-id71347130', publish_at: '2026-12-01T03:00:00Z' }
  ] } } })),
  // Alonhadat: trang danh sách, chữ ngày "Hôm nay".
  'alonhadat.com.vn/nha-dat/can-ban/nha-dat/ho-chi-minh.html': () => page(`<div class="content-items">
    <div class="content-item"><a href="/gan-cv-hoang-van-thu-4-tang-19265119.html">Gần CV Hoàng Văn Thụ</a><time>Hôm nay</time></div>
    <div class="content-item"><a href="/ban-dat-quan-9-19265120.html">Bán đất Quận 9</a><time>08/12/2026</time></div></div>`),
  // Cafeland: thẻ tin không ghi ngày.
  'nhadat.cafeland.vn/moi-gioi/nguyen-van-b-123/': () => page(`<div class="list">
    <div class="row-item"><a href="https://nhadat.cafeland.vn/can-cuoi-cung-mat-tien-3199196.html">Căn cuối cùng</a><p>8 tỷ · 108 m²</p></div>
    <div class="row-item"><a href="/nha-pho-quan-7-3199197.html">Nhà phố Quận 7</a></div></div>`),
  // Guland: trang môi giới, "Cập nhật 2 giờ trước".
  'guland.vn/moi-gioi/nguyen-van-c-55': () => page(`<div class="c-sdb-card"><a href="/post/chinh-chu-ban-lo-dat-100m2-2927777">Chính chủ bán lô đất</a><span>Cập nhật 2 giờ trước</span></div>
    <div class="c-sdb-card"><a href="/post/ban-nha-hem-2927778">Bán nhà hẻm</a><span>Cập nhật 2 ngày trước</span></div>`),
  // Danh sách vẽ muộn (2 giây sau khi trang tải xong).
  'batdongsan.com.vn/nha-moi-gioi/ve-muon-pb999': () => page('<div id="list"></div>', `<script>addEventListener('load', () => setTimeout(() => {
    document.getElementById('list').innerHTML = '<div><a href="/ban-nha-pr45670001">Nhà</a><span>Đăng hôm nay</span></div>'
  }, 2000))</script>`),
  // Trang không có tin.
  'guland.vn/moi-gioi/trong-56': () => page('<main>Môi giới chưa có tin đăng nào.</main>'),
  'batdongsan.com.vn/nha-moi-gioi/cloudflare-pb1': () => '<!doctype html><html><head><title>Just a moment...</title></head><body><div id="challenge-form">Đang kiểm tra</div></body></html>'
}

function handle(partition: string) {
  const ses = session.fromPartition(partition)
  ses.protocol.handle('https', async request => {
    const url = new URL(request.url)
    if (url.hostname === 'gateway.chotot.com') {
      apiHits.push({ url: url.href, origin: request.headers.get('origin') || '', cookie: request.headers.get('cookie') || '' })
      const id = url.searchParams.get('account_id')
      const body = id === '991122' ? { ads: [
        { list_id: 136285301, orig_list_time: Date.parse('2026-12-09T01:00:00Z'), list_time: Date.parse('2026-12-09T05:00:00Z') },
        { list_id: 136285302, orig_list_time: Date.parse('2026-11-20T01:00:00Z'), list_time: Date.parse('2026-12-09T04:00:00Z') },
        { subject: 'tin không có mã' }
      ] } : { ads: [] }
      return new Response(JSON.stringify(body), { headers: { 'content-type': 'application/json', 'access-control-allow-origin': '*' } })
    }
    const make = PAGES[url.hostname + url.pathname]
    if (!make) return new Response(null, { status: 204 })
    return new Response(make(), { headers: { 'content-type': 'text/html; charset=utf-8' } })
  })
}

type CaseResult = { ok: boolean; result?: unknown; error?: string; isLinkError?: boolean; ms: number; windowsAfter: number }
async function run(url: string, options: { pageTimeoutMs?: number; abortAfterMs?: number } = {}): Promise<CaseResult> {
  const started = Date.now()
  const controller = new AbortController()
  const timer = options.abortAfterMs ? setTimeout(() => controller.abort(new Error('Khách huỷ')), options.abortAfterMs) : null
  try {
    const result = await readListingSourceList(url, controller.signal, { partition: TEST_PARTITION, pageTimeoutMs: options.pageTimeoutMs })
    return { ok: true, result, ms: Date.now() - started, windowsAfter: BrowserWindow.getAllWindows().length }
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error), isLinkError: error instanceof ListingLinkError, ms: Date.now() - started,
      windowsAfter: BrowserWindow.getAllWindows().length }
  } finally {
    if (timer) clearTimeout(timer)
  }
}

app.whenReady().then(async () => {
  const out: Record<string, unknown> = {}
  try {
    handle(TEST_PARTITION)
    out.batdongsan = await run('https://batdongsan.com.vn/nha-moi-gioi/nguyen-van-a-pb123456')
    out.nhatotUser = await run('https://www.chotot.com/user/abc123')
    out.nhatotSearch = await run('https://www.nhatot.com/mua-ban-nha-dat-quan-7')
    out.muaban = await run('https://muaban.net/trang-ca-nhan/nguoi-ban-a')
    out.alonhadat = await run('https://alonhadat.com.vn/nha-dat/can-ban/nha-dat/ho-chi-minh.html')
    out.cafeland = await run('https://nhadat.cafeland.vn/moi-gioi/nguyen-van-b-123/')
    out.guland = await run('https://guland.vn/moi-gioi/nguyen-van-c-55')
    out.late = await run('https://batdongsan.com.vn/nha-moi-gioi/ve-muon-pb999')
    out.empty = await run('https://guland.vn/moi-gioi/trong-56')
    out.challenge = await run('https://batdongsan.com.vn/nha-moi-gioi/cloudflare-pb1', { pageTimeoutMs: 3000 })
    out.facebook = await run('https://www.facebook.com/groups/1')
    out.aborted = await run('https://batdongsan.com.vn/nha-moi-gioi/cloudflare-pb1', { abortAfterMs: 1200, pageTimeoutMs: 20_000 })
    out.apiHits = apiHits
  } catch (error) {
    out.fatal = error instanceof Error ? error.stack || error.message : String(error)
  }
  fs.writeFileSync(OUT, JSON.stringify(out, null, 1))
  app.exit(0)
})
