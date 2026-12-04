// Chạy trong Electron (đóng gói bởi background-page-mute-smoke.cjs): cửa sổ ẩn của BackgroundPageManager phải tắt tiếng,
// còn trang không thấy gì khác (âm thanh vẫn phát, element.muted vẫn false). Đối chứng: cửa sổ cùng cấu hình mà không tắt tiếng.
// isCurrentlyAudible() vẫn true khi đã tắt tiếng (đo âm thanh trang tạo ra, như tab Chrome tắt tiếng vẫn hiện loa gạch chéo), nên kiểm
// isAudioMuted(). Có PulseAudio (BG_MUTE_RECORD=<nguồn thu, vd auto_null.monitor>) thì thu tiếng thật ra loa và đo độ lớn.
import { app, BrowserWindow, type WebContents } from 'electron'
import { spawn } from 'node:child_process'
import { BackgroundPageManager } from '../src/main/v2/runtime/backgroundPageManager'

let failures = 0
function check(name: string, ok: boolean, detail = ''): void {
  if (!ok) failures += 1
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ` (${detail})` : ''}`)
}

/** WAV 10 giây sóng sin 440 Hz (đủ dài để currentTime chỉ tăng trong lúc đo). */
function wavDataUri(): string {
  const rate = 8000
  const samples = rate * 10
  const buf = Buffer.alloc(44 + samples * 2)
  buf.write('RIFF', 0); buf.writeUInt32LE(36 + samples * 2, 4); buf.write('WAVE', 8)
  buf.write('fmt ', 12); buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(1, 22)
  buf.writeUInt32LE(rate, 24); buf.writeUInt32LE(rate * 2, 28); buf.writeUInt16LE(2, 32); buf.writeUInt16LE(16, 34)
  buf.write('data', 36); buf.writeUInt32LE(samples * 2, 40)
  for (let i = 0; i < samples; i++) buf.writeInt16LE(Math.round(Math.sin((2 * Math.PI * 440 * i) / rate) * 12000), 44 + i * 2)
  return `data:audio/wav;base64,${buf.toString('base64')}`
}

const PAGE = 'data:text/html;charset=utf-8,' + encodeURIComponent(`<!doctype html><body>
<audio id=a loop autoplay src="${wavDataUri()}"></audio>
<script>window.__state = () => { const a = document.getElementById('a'); return { paused: a.paused, muted: a.muted, volume: a.volume, time: a.currentTime } }</script>
</body>`)

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms))

const RECORD_SOURCE = process.env.BG_MUTE_RECORD || ''

/** Thu 1,2 giây tiếng ra loa (PulseAudio), trả độ lớn RMS của mẫu 16 bit; không có PulseAudio thì -1. */
function recordRms(): Promise<number> {
  if (!RECORD_SOURCE) return Promise.resolve(-1)
  return new Promise((resolve, reject) => {
    const rec = spawn('parec', ['-d', RECORD_SOURCE, '--format=s16le', '--rate=8000', '--channels=1', '--latency-msec=50'])
    const chunks: Buffer[] = []
    rec.stdout.on('data', chunk => chunks.push(chunk))
    rec.on('error', reject)
    setTimeout(() => rec.kill('SIGTERM'), 1200)
    rec.on('exit', () => {
      const buf = Buffer.concat(chunks)
      let sum = 0
      const n = Math.floor(buf.length / 2)
      for (let i = 0; i < n; i++) { const v = buf.readInt16LE(i * 2); sum += v * v }
      resolve(n ? Math.round(Math.sqrt(sum / n)) : 0)
    })
  })
}

async function probe(wc: WebContents): Promise<{ muted: boolean; rms: number; paused: boolean; pageMuted: boolean; volume: number; advanced: boolean }> {
  await wc.loadURL(PAGE)
  await sleep(1500)
  const first = await wc.executeJavaScript('window.__state()')
  const rms = await recordRms()
  await sleep(300)
  const second = await wc.executeJavaScript('window.__state()')
  await wc.loadURL('about:blank')
  return {
    muted: wc.isAudioMuted(),
    rms,
    paused: second.paused,
    pageMuted: second.muted,
    volume: second.volume,
    advanced: second.time > first.time
  }
}

/** Có thu được tiếng thì kiểm thêm: im lặng khi tắt tiếng, có tiếng khi không. */
const silent = (rms: number) => rms < 0 || rms < 50
const loud = (rms: number) => rms < 0 || rms > 1000

function webContentsOf(manager: BackgroundPageManager, accountId: number): WebContents {
  const entry = (manager as unknown as { pages: Map<number, { win: BrowserWindow }> }).pages.get(accountId)
  if (!entry) throw new Error('Không thấy cửa sổ ẩn của tài khoản ' + accountId)
  return entry.win.webContents
}

function temporaryWebContents(manager: BackgroundPageManager): WebContents {
  const set = (manager as unknown as { temporaryPages: Set<BrowserWindow> }).temporaryPages
  const win = [...set].pop()
  if (!win) throw new Error('Không thấy cửa sổ tạm')
  return win.webContents
}

app.on('window-all-closed', () => {})
app.whenReady().then(async () => {
  try {
    // Đối chứng: cửa sổ cùng cấu hình nhưng không tắt tiếng, để chắc bài kiểm thấy được tiếng.
    const control = new BrowserWindow({
      width: 1920, height: 1080, show: false, frame: false, paintWhenInitiallyHidden: true,
      webPreferences: { sandbox: false, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false, offscreen: true }
    })
    control.webContents.setBackgroundThrottling(false)
    const c = await probe(control.webContents)
    check('đối chứng: cửa sổ không tắt tiếng thì có tiếng', !c.muted && loud(c.rms) && !c.paused && c.advanced, JSON.stringify(c))
    control.destroy()

    const manager = new BackgroundPageManager()
    // 'shopee' không phải Facebook để cửa sổ không tải facebook.com; cấu hình cửa sổ giống hệt.
    manager.getOrCreate(101, 'shopee')
    const wc = webContentsOf(manager, 101)
    const m = await probe(wc)
    check('cửa sổ ẩn (getOrCreate) đã tắt tiếng', m.muted && silent(m.rms), JSON.stringify(m))
    check('trang trong cửa sổ ẩn không thấy khác biệt (vẫn phát, muted=false, volume=1)', !m.paused && m.advanced && !m.pageMuted && m.volume === 1)

    // Cửa sổ bị huỷ rồi tạo lại (trang treo, lượt sau) cũng tắt tiếng.
    manager.destroy(101)
    await sleep(300)
    manager.getOrCreate(101, 'shopee')
    const again = await probe(webContentsOf(manager, 101))
    check('cửa sổ ẩn tạo lại sau khi huỷ vẫn tắt tiếng', again.muted && silent(again.rms), JSON.stringify(again))

    // Đổi trang trong cùng cửa sổ vẫn giữ tắt tiếng.
    const nav = await probe(webContentsOf(manager, 101))
    check('tải trang khác trong cùng cửa sổ vẫn tắt tiếng', nav.muted && silent(nav.rms), JSON.stringify(nav))

    const temp = manager.createTemporary(102, 'shopee')
    const t = await probe(temporaryWebContents(manager))
    check('cửa sổ tạm (createTemporary) đã tắt tiếng', t.muted && silent(t.rms), JSON.stringify(t))
    temp.destroy()
    manager.destroyAll()
  } catch (error) {
    failures += 1
    console.log('FAIL lỗi khi chạy: ' + (error instanceof Error ? error.message : String(error)))
  }
  console.log(failures === 0 ? 'Tất cả nhóm kiểm tra đạt' : `${failures} kiểm tra hỏng`)
  app.exit(failures === 0 ? 0 : 1)
})
