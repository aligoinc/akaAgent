// Chạy trong Electron (review-page-electron-smoke.cjs dựng và chạy): cửa sổ đọc trạng thái thật (openListingReviewPage) trên trang giả cục bộ.
import { app } from 'electron'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { writeFileSync } from 'node:fs'
import type { AddressInfo } from 'node:net'
import { openListingReviewPage } from '../../src/main/services/listingReviewWatcher'

const html = (body: string, title = 'Trang giả') => `<!doctype html><html><head><meta charset="utf-8"><title>${title}</title></head><body>${body}</body></html>`

function cafelandRows(search: string): string {
  const rows: Record<string, string> = {
    '3199459': 'Chờ duyệt',
    '3199460': 'Đang hiển thị'
  }
  const status = rows[search]
  if (!status) return '<table><tr><th>Tin</th></tr></table>'
  return `<table><tr><td><a href="/tai-khoan/sua-tin.html?listing_id=${search}">Sửa</a>
    <a href="https://nhadat.cafeland.vn/ban-nha-quan-7-${search}.html">Bán nhà Quận 7</a></td>
    <td class="listing-status-column"> ${status} </td></tr>
    <tr><td><a href="/tai-khoan/sua-tin.html?listing_id=1${search}">Tin khác</a></td><td class="listing-status-column">Đang ẩn</td></tr></table>`
}

function gulandCards(status: string): string {
  const byStatus: Record<string, string[]> = { '0': ['3283120'], '1': ['3283121'], '1002': ['3283122'] }
  return (byStatus[status] || []).map(id => `<div class="c-sdb-card__wrap"><a href="https://guland.vn/post/ban-nha-${id}">Bán nhà</a>
    <span>Mã tin: ${id}</span></div>`).join('') || '<p>Không có tin</p>'
}

// Alonhadat giả (theo trang thật đọc 09/12/2026): Quản lý tin trả từng nhóm bằng POST /publish/handler/Handler.ashx?command=1&status=<nhóm>
// với ô tìm id; lệnh 10 kiểm đăng nhập.
const alo = { login: true, asked: [] as string[] }
function alonhadatRows(status: string, id: string): string {
  const byStatus: Record<string, string> = { '0': '19272090', '1': '19272091', '2': '19272092', '4': '19272094' }
  if (byStatus[status] !== id) return "<input type='hidden' id='status' value='" + status + "'/><div class='notfound'>Không tìm thấy kết quả</div>"
  const why = status === '2' ? "<div class='date'>Ngày đăng: <span>07:10 09/12/2026</span> | Lý do: Tin trùng</div>" : ''
  return `<input type='hidden' id='status' value='${status}'/><div class='list-property'><table><tr><th>STT</th></tr><tr><td>1</td><td>
    <input type='hidden' id='id' value='${id}'/><span class='matin'>${id}</span></td><td></td><td><div class='title'>
    <a href='/ban-nha-quan-7-${id}.html' target='_blank'>Bán nhà Quận 7</a></div>${why}</td></tr></table></div>`
}

function handler(req: IncomingMessage, res: ServerResponse): void {
  const url = new URL(req.url || '/', 'http://local')
  const send = (body: string, status = 200) => { res.writeHead(status, { 'content-type': 'text/html; charset=utf-8' }); res.end(body) }
  if (url.pathname === '/quan-ly-ca-nhan.html') return send(html('<div class="manage-menu">Quản lý tin đăng</div>'))
  if (url.pathname === '/forbidden.aspx') return send(html('Đăng nhập trước khi xử lý thao tác này'))
  if (url.pathname === '/handler/Handler.ashx' && url.searchParams.get('command') === '10') return send(alo.login ? '1' : '0')
  if (url.pathname === '/publish/handler/Handler.ashx' && url.searchParams.get('command') === '1') {
    let body = ''
    req.on('data', chunk => { body += chunk })
    req.on('end', () => {
      const id = new URLSearchParams(body).get('id') || ''
      alo.asked.push(`${url.searchParams.get('status')}:${id}`)
      send(alonhadatRows(url.searchParams.get('status') || '', id))
    })
    return
  }
  if (url.pathname === '/hang') return // không trả lời: trang không bao giờ tải xong
  if (url.pathname === '/cf') return send(html('<iframe src="https://challenges.cloudflare.com/x"></iframe>', 'Just a moment...'))
  if (url.pathname === '/cafeland/dang-nhap') return send(html('<form><input type="password" name="pw"></form>'))
  if (url.pathname === '/tai-khoan/tin-dang.html') return send(html(url.searchParams.has('search') ? cafelandRows(url.searchParams.get('search') || '') : cafelandRows('')))
  if (url.pathname === '/guland') return send(html('<a href="/tin-da-dang-555">Tin đã đăng</a> <a href="/dang-xuat">Đăng xuất</a>'))
  if (url.pathname === '/guland-logout') return send(html('<a href="/dang-nhap">Đăng nhập</a>'))
  if (url.pathname === '/tin-da-dang-555') return send(html(gulandCards(url.searchParams.get('status') || '')))
  send(html('không có'), 404)
}

async function main(): Promise<Record<string, unknown>> {
  const server = createServer(handler)
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  const out: Record<string, unknown> = {}
  const partition = 'persist:review-smoke'
  const read = async (key: string, site: 'cafeland' | 'guland' | 'batdongsan' | 'alonhadat', url: string, id: string, pageTimeoutMs = 20_000) => {
    const started = Date.now()
    const page = openListingReviewPage(partition, site, { url, pageTimeoutMs })
    try {
      out[key] = { result: await page.read(id, new AbortController().signal), ms: Date.now() - started }
    } catch (error) {
      out[key] = { error: error instanceof Error ? error.message : String(error), ms: Date.now() - started }
    } finally {
      page.close()
    }
  }
  await read('cfPending', 'cafeland', `${base}/tai-khoan/tin-dang.html`, '3199459')
  await read('cfShown', 'cafeland', `${base}/tai-khoan/tin-dang.html`, '3199460')
  await read('cfMissing', 'cafeland', `${base}/tai-khoan/tin-dang.html`, '99')
  await read('cfLogin', 'cafeland', `${base}/cafeland/dang-nhap`, '3199459')
  await read('glPending', 'guland', `${base}/guland`, '3283120')
  await read('glShown', 'guland', `${base}/guland`, '3283121')
  await read('glRejected', 'guland', `${base}/guland`, '3283122')
  await read('glMissing', 'guland', `${base}/guland`, '1')
  await read('glLogin', 'guland', `${base}/guland-logout`, '1')
  alo.asked.length = 0
  await read('aloPending', 'alonhadat', `${base}/quan-ly-ca-nhan.html`, '19272090')
  out.aloPendingAsked = alo.asked.slice()
  await read('aloShown', 'alonhadat', `${base}/quan-ly-ca-nhan.html`, '19272091')
  await read('aloRejected', 'alonhadat', `${base}/quan-ly-ca-nhan.html`, '19272092')
  await read('aloHidden', 'alonhadat', `${base}/quan-ly-ca-nhan.html`, '19272094')
  alo.asked.length = 0
  await read('aloMissing', 'alonhadat', `${base}/quan-ly-ca-nhan.html`, '1')
  out.aloMissingAsked = alo.asked.slice()
  await read('aloForbidden', 'alonhadat', `${base}/forbidden.aspx`, '19272090')
  alo.login = false
  await read('aloLogin', 'alonhadat', `${base}/quan-ly-ca-nhan.html`, '19272090')
  alo.login = true
  // Kiểm đăng nhập (vòng kiểm đăng nhập tài khoản Website, listingLoginScript) trên cùng trang giả.
  const login = async (key: string, site: 'cafeland' | 'guland' | 'batdongsan' | 'alonhadat', url: string, pageTimeoutMs = 20_000) => {
    const page = openListingReviewPage(partition, site, { url, pageTimeoutMs })
    try {
      out[key] = { result: await page.checkLogin(new AbortController().signal) }
    } catch (error) {
      out[key] = { error: error instanceof Error ? error.message : String(error) }
    } finally {
      page.close()
    }
  }
  await login('loginCfOk', 'cafeland', `${base}/tai-khoan/tin-dang.html`)
  await login('loginCfNo', 'cafeland', `${base}/cafeland/dang-nhap`)
  await login('loginGlOk', 'guland', `${base}/guland`)
  await login('loginGlNo', 'guland', `${base}/guland-logout`)
  await login('loginAloOk', 'alonhadat', `${base}/quan-ly-ca-nhan.html`)
  await login('loginAloForbidden', 'alonhadat', `${base}/forbidden.aspx`)
  alo.login = false
  await login('loginAloNo', 'alonhadat', `${base}/quan-ly-ca-nhan.html`)
  alo.login = true
  await login('loginChallenge', 'batdongsan', `${base}/cf`, 4_000)
  await read('challenge', 'batdongsan', `${base}/cf`, '1', 4_000)
  await read('hang', 'cafeland', `${base}/hang`, '1', 4_000)
  await read('refused', 'cafeland', 'http://127.0.0.1:9/', '1', 10_000)

  // Dừng giữa lúc đọc: lời đọc kết thúc ngay, cửa sổ đóng được.
  {
    const page = openListingReviewPage(partition, 'cafeland', { url: `${base}/hang`, pageTimeoutMs: 20_000 })
    const controller = new AbortController()
    const started = Date.now()
    setTimeout(() => controller.abort(new Error('Đã huỷ.')), 1_500)
    try {
      out.aborted = { result: await page.read('1', controller.signal), ms: Date.now() - started }
    } catch (error) {
      out.aborted = { error: error instanceof Error ? error.message : String(error), ms: Date.now() - started }
    }
    page.close()
  }
  // Đóng cửa sổ giữa lúc đọc: lời đọc không treo.
  {
    const page = openListingReviewPage(partition, 'cafeland', { url: `${base}/hang`, pageTimeoutMs: 20_000 })
    const started = Date.now()
    setTimeout(() => page.close(), 1_500)
    try {
      out.closed = { result: await page.read('1', new AbortController().signal), ms: Date.now() - started }
    } catch (error) {
      out.closed = { error: error instanceof Error ? error.message : String(error), ms: Date.now() - started }
    }
  }
  server.close()
  return out
}

app.on('window-all-closed', () => { /* chạy tiếp */ })
app.whenReady().then(async () => {
  let result: Record<string, unknown>
  try {
    result = await main()
  } catch (error) {
    result = { fatal: error instanceof Error ? error.stack || error.message : String(error) }
  }
  writeFileSync(process.env.SMOKE_OUT || 'review-page-result.json', JSON.stringify(result, null, 1))
  app.exit(0)
})
