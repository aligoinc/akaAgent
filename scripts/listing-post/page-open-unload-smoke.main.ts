// Bài kiểm PageController.open khi trang đang mở có hộp "Rời trang?" (beforeunload): chạy trong Electron của repo, trang cục bộ.
// Trang A gắn beforeunload và nhận thao tác thật (sendInputEvent, insertText: trang có user activation như form đăng tin điền dở); open(B) phải
// mở được B. Ca thật: Cafeland 09/12/2026, lượt đăng tin sau báo "ERR_FAILED (-2) loading" (NET01) vì form của lượt trước còn dở.
import { app, BrowserWindow } from 'electron'
import http from 'node:http'
import { PageController } from '../../src/main/v2/runtime/pageController'

app.on('window-all-closed', () => {})
const page = (body: string): string => `<!doctype html><html><body><button style="width:200px;height:80px">x</button>${body}</body></html>`

app.whenReady().then(async () => {
  const server = http.createServer((req, res) => {
    res.setHeader('content-type', 'text/html; charset=utf-8')
    if (req.url?.startsWith('/a')) res.end(page(`<input><script>window.addEventListener('beforeunload', e => { e.preventDefault(); e.returnValue = '' })</script>`))
    else res.end(page('<div id="ok">B</div>'))
  })
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', () => resolve()))
  const port = (server.address() as { port: number }).port
  const results: string[] = []
  for (let i = 0; i < 6; i++) {
    const win = new BrowserWindow({ show: false, webPreferences: { offscreen: true } })
    const wc = win.webContents
    await wc.loadURL(`http://127.0.0.1:${port}/a${i}`)
    wc.sendInputEvent({ type: 'mouseDown', x: 20, y: 20, button: 'left', clickCount: 1 })
    wc.sendInputEvent({ type: 'mouseUp', x: 20, y: 20, button: 'left', clickCount: 1 })
    wc.insertText('abc')
    await new Promise(resolve => setTimeout(resolve, 300))
    const controller = new PageController(wc)
    try {
      await controller.open(`http://127.0.0.1:${port}/b${i}`, 8000)
      results.push(await wc.executeJavaScript('document.getElementById("ok") ? "ok" : "sai trang " + location.pathname'))
    } catch (error) {
      results.push('lỗi ' + (error instanceof Error ? error.message : String(error)))
    }
    win.destroy()
  }
  console.log('RESULT ' + JSON.stringify(results))
  server.close()
  app.exit(0)
})
