// Bài kiểm bộ đọc link của AI nhập liệu Đăng tin BĐS (readListingLink, src/main/services/listingLinkReader.ts) bằng Electron của repo: trang tin
// giả của 6 trang (dựng theo cấu trúc trang thật đọc 08/12/2026) và trang thường, cùng các ca lỗi (Cloudflare, 404, trang chuyển sang máy nội bộ,
// ảnh lỗi / quá lớn / không phải ảnh / quá số ảnh, huỷ giữa chừng), chọn hồ sơ theo tài khoản Website. Không ra mạng.
// Dựng và chạy bằng scripts/listing-post/link-reader-electron-smoke.cjs.
import { BrowserWindow, app, nativeImage, session } from 'electron'
import * as fs from 'node:fs'
import { readListingLink, LISTING_LINK_PARTITION, ListingLinkError } from '../../src/main/services/listingLinkReader'

const OUT = process.env.SMOKE_OUT || 'link-reader-electron-smoke.json'
app.on('window-all-closed', () => {})
if (process.env.SMOKE_USERDATA) app.setPath('userData', process.env.SMOKE_USERDATA)

const TEST_PARTITION = 'listing-link-smoke'
const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(200, 1)])
const WEBP = Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WEBP'), Buffer.alloc(50, 2)])
const HUGE = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(7 * 1024 * 1024, 3)])
let PNG_BIG: Buffer = Buffer.alloc(0)
// Ảnh do máy chủ giả trả, theo hồ sơ đã xin: kiểm ảnh được tải bằng phiên của cửa sổ đọc (kèm Referer).
const imageHits: Array<{ partition: string; path: string; referer: string; accept: string }> = []
const pageHits: Array<{ partition: string; url: string }> = []

const page = (body: string, head = '') =>
  `<!doctype html><html><head><meta charset="utf-8">${head}</head><body><header>Menu trang · Đăng tin · Đăng nhập</header>${body}<footer>Chân trang, hotline 1900</footer></body></html>`
const next = (data: unknown) => `<script id="__NEXT_DATA__" type="application/json">${JSON.stringify(data)}</script>`

const PAGES: Record<string, () => string> = {
  // Batdongsan: tiêu đề, đường dẫn danh mục, đặc điểm, địa chỉ, mô tả; ảnh 1275x717 và ảnh crop của slider (bỏ ảnh chia sẻ 600x315).
  'batdongsan.com.vn/ban-nha-rieng-duong-nguyen-thi-thap-pr45678901': () => page(`
    <div class="re__breadcrumb"><a href="/ban">Bán</a><a href="/ban-nha-rieng-tp-hcm">Nhà riêng tại Hồ Chí Minh</a><a>Quận 7</a></div>
    <h1 class="re__pr-title">Bán nhà hẻm xe hơi Nguyễn Thị Thập 62m2</h1>
    <span class="re__ldp-address">Đường Nguyễn Thị Thập, Phường Tân Hưng, Hồ Chí Minh</span>
    <div class="re__pr-specs-content-item"><span class="re__pr-specs-content-item-title">Diện tích</span><span class="re__pr-specs-content-item-value">62 m²</span></div>
    <div class="re__pr-specs-content-item"><span class="re__pr-specs-content-item-title">Mức giá</span><span class="re__pr-specs-content-item-value">8,5 tỷ</span></div>
    <div class="re__pr-specs-content-item"><span class="re__pr-specs-content-item-title">Pháp lý</span><span class="re__pr-specs-content-item-value">Sổ đỏ/ Sổ hồng</span></div>
    <div class="re__pr-description"><div class="re__section-body">Nhà 1 trệt 2 lầu, 4 phòng ngủ.<br>Hẻm 6m xe hơi vào tận cửa.</div></div>
    <img src="https://file4.batdongsan.com.vn/resize/1275x717/2026/12/08/a1.jpg"><img data-src="https://file4.batdongsan.com.vn/crop/393x222/2026/12/08/a2.jpg">
    <img src="https://file4.batdongsan.com.vn/crop/600x315/2026/12/08/share.jpg"><img src="https://file4.batdongsan.com.vn/resize/200x200/avatar.jpg">`),
  // Nhà Tốt: dữ liệu tin Next.js; 12 ảnh: đủ loại ảnh, ảnh lỗi, quá lớn, không phải ảnh, quá 10 ảnh.
  'www.nhatot.com/mua-ban-can-ho-chung-cu-quan-7-tp-ho-chi-minh/136285278.htm': () => page('<div id="app">Đang tải…</div>' + next({ props: { initialState: { adView: { adInfo: {
    ad: { type: 's', subject: 'Căn hộ 2PN Sunrise City 70m2', category_name: 'Căn hộ/Chung cư', price_string: '4,2 tỷ', body: 'Căn góc, view sông.\nNội thất đầy đủ.',
      images: ['a.jpg', 'b.png', 'c.webp', 'html.jpg', 'huge.jpg', 'missing.jpg', 'g.jpg', 'h.jpg', 'i.jpg', 'j.jpg', 'k.jpg', 'l.jpg'].map(n => `https://cdn.chotot.com/plain/${n}`) },
    ad_params: { rooms: { label: 'Số phòng ngủ', value: '2 phòng' }, size: { label: 'Diện tích', value: '70 m²' }, address: { label: 'Địa chỉ', value: 'Sunrise City, Quận 7, Tp Hồ Chí Minh' } }
  } } } } })),
  // Nhà Tốt, tin nhà: size (đất) và living_size cùng nhãn "Diện tích sử dụng" như trang thật 09/12/2026.
  'www.nhatot.com/mua-ban-nha-dat-quan-go-vap-tp-ho-chi-minh/136296377.htm': () => page(next({ props: { initialState: { adView: { adInfo: {
    ad: { type: 's', subject: 'Nhà 3 lầu hẻm xe hơi Gò Vấp', category_name: 'Nhà ở', price_string: '7,85 tỷ', body: 'Nhà 3 lầu, 6 phòng, hẻm xe hơi.', images: [] },
    ad_params: { size: { label: 'Diện tích sử dụng', value: '50 m²' }, living_size: { label: 'Diện tích sử dụng', value: '210 m²' }, width: { label: 'Chiều ngang', value: '4,2 m' } }
  } } } } })),
  // Mua Bán: dữ liệu tin Next.js, mô tả dạng HTML.
  'muaban.net/bat-dong-san/ban-nha-mat-tien-quan-7/ban-nha-mat-tien-khu-my-van-id71347129': () => page('<div>Khung trang</div>' + next({ props: { pageProps: { classified: {
    title: 'BÁN NHÀ MẶT TIỀN KHU MỸ VĂN', price_display: '52,2 tỷ', address: 'Phường Tân Phong, Quận 7, TP.HCM', merge_address: 'Phường Tân Hưng, TP.HCM',
    breadcrumbs: [{ name: 'Trang chủ' }, { name: 'Bất động sản' }, { name: 'Mua bán' }], parameters: [{ label: 'Diện tích đất', value: '126 m²' }, { label: 'Tổng số tầng', value: '2' }],
    body: '<p>Nhà 1 trệt 2 lầu.</p><p>Mặt tiền 7m<br>Sổ hồng chính chủ.</p>',
    images: [{ url: 'https://cloud.muaban.net/images/thumb-detail/2026/11/09/360/a.jpg' }, { source_url: 'https://cloud.muaban.net/images/thumb-detail/2026/11/09/360/b.jpg' }]
  } } } })),
  // Alonhadat: khối tin, bỏ form phản ánh / tin liên quan.
  'alonhadat.com.vn/gan-cv-hoang-van-thu-4-tang-19265119.html': () => page(`<article class="property"><h1>GẦN CV HOÀNG VĂN THỤ 4 TẦNG BTCT</h1>
    <div class="detail">Nhà 4 tầng, 3PN, 4WC. Giá: 4,75 tỷ Diện tích: 27 m²</div>
    <form class="reflect-form">Phản ánh tin đăng: thông tin sai, đã bán, trùng lặp</form>
    <aside>Tin liên quan khác trong khu vực Tân Bình</aside>
    <img src="/files/properties/2026/12/5/images/019265119-a.jpg"><img src="/files/properties/2026/12/5/images/119265119-b.jpg"><img src="/publish/img/logo.png"></article>`),
  // Cafeland: cột trái của tin, bỏ ghi chú / bản đồ / gợi ý tìm kiếm.
  'nhadat.cafeland.vn/can-cuoi-cung-mat-tien-duong-le-trong-tan-47m-3199196.html': () => page(`<div class="col-left"><h1 class="head-title">Căn cuối cùng mặt tiền Lê Trọng Tấn</h1>
    <div class="reals-gallery">Uy tín Nhà đất Cafeland xác nhận Previous Next<img src="https://static2.cafeland.vn/static01/member-listings/images/2026/12/07/a.jpg"></div>
    <div class="reals-info-group">Giá bán 8 tỷ 800 triệu Diện tích 108m2</div><div class="reals-description">Thông tin mô tả Nhà phố mặt tiền đại lộ 47m.</div>
    <div class="reals-notes">Chú ý: Mọi thông tin liên quan tới tin rao này là do người đăng tin đăng tải</div>
    <div class="reals-goiy-timkiem">Tìm kiếm Mua bán nhà phố dự án tại Cái Răng</div></div>`),
  // Guland: ảnh tìm theo mã tin trong mã trang (ảnh nạp chậm), bỏ ảnh của tin khác.
  'guland.vn/post/chinh-chu-can-ban-lo-dat-100m2-2927777': () => page(`<div class="dtl-main"><h1 class="dtl-tle">Chính chủ cần bán lô đất 100m2 thổ cư</h1></div>
    <div class="dtl-col-lft">1 tỷ · 100m² · Đất thổ cư · Sổ hồng riêng<form>Gửi yêu cầu liên hệ người bán ngay hôm nay</form></div>
    <script>window.gallery=["https://bizcdn.guland.vn/images/posts/2927777/detail/pi-1-1280.webp?v=1","https://bizcdn.guland.vn/images/posts/9999/detail/khac.webp"]</script>`),
  // Trang của Batdongsan mà không phải trang một tin: đọc theo cách chung sau khi chờ khối tin.
  'batdongsan.com.vn/tin-tuc/thi-truong-nha-dat': () => page('<main><h1>Thị trường nhà đất tháng 12</h1><p>Giá căn hộ Quận 7 tăng nhẹ trong tháng 12, nhiều dự án mới mở bán.</p></main>'),
  // Trang khác: chữ chính + og:image + ảnh lớn trong trang.
  'nhadep.example.vn/tin/ban-biet-thu-thao-dien': () => page(`<nav>Trang chủ · Tin tức</nav><main><h1>Bán biệt thự Thảo Điền 300m2</h1>
    <p>Biệt thự sân vườn, hồ bơi, 5 phòng ngủ. Giá 65 tỷ, sổ hồng.</p><img src="https://nhadep.example.vn/anh-lon.png"><img src="https://nhadep.example.vn/icon.jpg" width="20"></main>
    <aside>Quảng cáo vay mua nhà lãi suất thấp, liên hệ ngay hôm nay</aside>`,
    '<meta property="og:title" content="Bán biệt thự Thảo Điền"><meta property="og:description" content="Biệt thự Thảo Điền 300m2, giá 65 tỷ"><meta property="og:image" content="https://nhadep.example.vn/og.jpg">'),
  'cloudflare.example.vn/tin/1': () => '<!doctype html><html><head><title>Just a moment...</title></head><body><div id="challenge-form">Đang kiểm tra trình duyệt</div></body></html>',
  'trong.example.vn/tin/1': () => page('<main>Hi</main>'),
  'chuyen.example.vn/tin/1': () => page('<main>Đang chuyển trang…</main><script>setTimeout(() => { location.href = "http://127.0.0.1:9/admin" }, 100)</script>'),
  'mo-cua-so.example.vn/tin/1': () => page(`<main><h1>Bán đất nền Long An 120m2</h1><p>Đất nền sổ đỏ, giá 1,2 tỷ, đường 8m, gần chợ và trường học.</p></main>
    <script>window.open("https://quang-cao.example.vn/"); const a = document.createElement("a"); a.href = "data:text/plain,x"; a.download = "x.txt"; document.body.appendChild(a); a.click()</script>`)
}

function handle(partition: string) {
  const ses = session.fromPartition(partition)
  ses.protocol.handle('https', async request => {
    const url = new URL(request.url)
    const key = url.hostname + url.pathname
    const asked = url.pathname
    if (/\.(jpg|png|webp)$/.test(asked) || /\/images\/posts\//.test(asked)) {
      imageHits.push({ partition, path: url.hostname + asked, referer: request.headers.get('referer') || '', accept: request.headers.get('accept') || '' })
      if (/missing\.jpg$/.test(asked)) return new Response('not found', { status: 404 })
      if (/html\.jpg$/.test(asked)) return new Response('<html>không phải ảnh</html>', { headers: { 'content-type': 'image/jpeg' } })
      if (/huge\.jpg$/.test(asked)) return new Response(HUGE, { headers: { 'content-type': 'image/jpeg' } })
      if (/\.png$/.test(asked)) return new Response(PNG_BIG, { headers: { 'content-type': 'image/png' } })
      if (/\.webp$/.test(asked) || /\/images\/posts\//.test(asked)) return new Response(WEBP, { headers: { 'content-type': 'image/webp' } })
      return new Response(JPEG, { headers: { 'content-type': 'image/jpeg' } })
    }
    if (key === 'het.example.vn/tin/1') return new Response(page('<main>Không tìm thấy tin</main>'), { status: 404, headers: { 'content-type': 'text/html; charset=utf-8' } })
    const make = PAGES[key]
    if (!make) return new Response('', { status: 204 })
    pageHits.push({ partition, url: url.href })
    return new Response(make(), { headers: { 'content-type': 'text/html; charset=utf-8' } })
  })
}

type CaseResult = { ok: boolean; result?: unknown; error?: string; isLinkError?: boolean; ms: number; windowsAfter: number }
async function run(url: string, options: { accountId?: number | null; partition?: string | null; abortAfterMs?: number; pageTimeoutMs?: number } = {}): Promise<CaseResult> {
  const started = Date.now()
  const controller = new AbortController()
  const timer = options.abortAfterMs ? setTimeout(() => controller.abort(new Error('Khách huỷ')), options.abortAfterMs) : null
  try {
    const result = await readListingLink({ url, accountId: options.accountId }, controller.signal,
      { partition: options.partition === null ? undefined : (options.partition || TEST_PARTITION), pageTimeoutMs: options.pageTimeoutMs })
    // Ảnh trả về dạng data URL: chỉ giữ đầu chuỗi + độ dài để file kết quả gọn.
    const images = result.images.map(i => ({ name: i.name, head: i.dataUrl.slice(0, 30), length: i.dataUrl.length }))
    return { ok: true, result: { ...result, images }, ms: Date.now() - started, windowsAfter: BrowserWindow.getAllWindows().length }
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
    PNG_BIG = nativeImage.createFromBitmap(Buffer.alloc(400 * 260 * 4, 200), { width: 400, height: 260 }).toPNG()
    for (const p of [TEST_PARTITION, LISTING_LINK_PARTITION, 'persist:account_77']) handle(p)
    const g = globalThis as unknown as { __SMOKE_ACCOUNTS: Record<number, unknown> }
    g.__SMOKE_ACCOUNTS = {
      77: { id: 77, flatformType: 'web', webSite: 'batdongsan', staffId: 5 },
      78: { id: 78, flatformType: 'web', webSite: 'nhatot', staffId: 5 },
      79: { id: 79, flatformType: 'web', webSite: 'batdongsan', staffId: 6 },
      80: { id: 80, flatformType: 'zalo', webSite: null, staffId: 5 }
    }
    out.batdongsan = await run('https://batdongsan.com.vn/ban-nha-rieng-duong-nguyen-thi-thap-pr45678901')
    out.nhatot = await run('https://www.nhatot.com/mua-ban-can-ho-chung-cu-quan-7-tp-ho-chi-minh/136285278.htm#px=SR-stickyad')
    out.nhatotHouse = await run('https://www.nhatot.com/mua-ban-nha-dat-quan-go-vap-tp-ho-chi-minh/136296377.htm')
    out.muaban = await run('https://muaban.net/bat-dong-san/ban-nha-mat-tien-quan-7/ban-nha-mat-tien-khu-my-van-id71347129')
    out.alonhadat = await run('https://alonhadat.com.vn/gan-cv-hoang-van-thu-4-tang-19265119.html')
    out.cafeland = await run('https://nhadat.cafeland.vn/can-cuoi-cung-mat-tien-duong-le-trong-tan-47m-3199196.html')
    out.guland = await run('https://guland.vn/post/chinh-chu-can-ban-lo-dat-100m2-2927777')
    out.bdsNotListing = await run('https://batdongsan.com.vn/tin-tuc/thi-truong-nha-dat')
    out.generic = await run('https://nhadep.example.vn/tin/ban-biet-thu-thao-dien')
    out.challenge = await run('https://cloudflare.example.vn/tin/1', { pageTimeoutMs: 3000 })
    out.notFound = await run('https://het.example.vn/tin/1')
    out.empty = await run('https://trong.example.vn/tin/1')
    out.redirectPrivate = await run('https://chuyen.example.vn/tin/1')
    out.popup = await run('https://mo-cua-so.example.vn/tin/1')
    out.facebook = await run('https://www.facebook.com/groups/1/posts/2')
    out.privateHost = await run('http://192.168.1.10/tin')
    out.aborted = await run('https://cloudflare.example.vn/tin/1', { abortAfterMs: 1200, pageTimeoutMs: 20_000 })
    // Hồ sơ mở link: tài khoản Website của đúng trang, của chính nhân viên; còn lại phiên tạm.
    const partitionCase = async (accountId: number | null) => {
      pageHits.length = 0
      const r = await run('https://batdongsan.com.vn/ban-nha-rieng-duong-nguyen-thi-thap-pr45678901', { accountId, partition: null })
      return { ok: r.ok, error: r.error, partitions: pageHits.map(h => h.partition) }
    }
    out.partitions = { own: await partitionCase(77), otherSite: await partitionCase(78), otherStaff: await partitionCase(79), notWeb: await partitionCase(80),
      missing: await partitionCase(999), none: await partitionCase(null) }
    out.imageHits = imageHits
  } catch (error) {
    out.fatal = error instanceof Error ? error.stack || error.message : String(error)
  }
  fs.writeFileSync(OUT, JSON.stringify(out, null, 1))
  app.exit(0)
})
