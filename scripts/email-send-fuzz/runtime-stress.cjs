// node --expose-gc scripts/email-send-fuzz/runtime-stress.cjs <số lá> <số tài khoản song song>   (NOATT=1: không đính kèm tệp 8 MB)
// Gửi hàng nghìn email qua EmailRuntimeService thật tới máy chủ SMTP giả cục bộ; đo RAM, độ trễ vòng sự kiện, kết nối còn mở.
const path = require('node:path'), net = require('node:net'), fs = require('node:fs')
const { monitorEventLoopDelay, performance } = require('node:perf_hooks')
const REPO = path.resolve(__dirname, '../..')
const { createLoader } = require(path.join(REPO, 'scripts/find-data-push/load-scheduler.cjs'))
const N = Number(process.argv[2] || 3000), CONC = Number(process.argv[3] || 5)
const ATTACH = path.join(require('node:os').tmpdir(), 'aka-email-stress-big.bin')
if (!fs.existsSync(ATTACH)) fs.writeFileSync(ATTACH, Buffer.alloc(8 * 1024 * 1024, 7))

// --- máy chủ SMTP giả: hành vi theo phần trước @ của người nhận
let open = 0, maxOpen = 0, bytes = 0
const server = net.createServer(sock => {
  open++; maxOpen = Math.max(maxOpen, open); sock.on('close', () => open--); sock.on('error', () => {})
  let mode = 'ok', inData = false, buf = ''
  const w = s => sock.write(s + '\r\n')
  w('220 fake ESMTP')
  sock.on('data', chunk => {
    bytes += chunk.length
    if (inData) {
      buf += chunk.toString('latin1'); if (buf.length > 64) buf = buf.slice(-64)
      if (buf.endsWith('\r\n.\r\n')) { inData = false; buf = ''
        if (mode === 'resetafterdata') return sock.destroy()
        if (mode === 'quota') return w('550 5.4.5 Daily user sending limit exceeded')
        w('250 2.0.0 queued as X' + Math.random().toString(36).slice(2)) }
      return
    }
    for (const line of chunk.toString().split('\r\n').filter(Boolean)) {
      const u = line.toUpperCase()
      if (u.startsWith('EHLO')) { sock.write('250-fake\r\n250-SIZE 52428800\r\n250 8BITMIME\r\n') }
      else if (u.startsWith('MAIL FROM')) w('250 ok')
      else if (u.startsWith('RCPT TO')) { mode = (line.match(/<([^@>]+)@/) || [])[1] || 'ok'
        if (mode === 'r550') w('550 5.1.1 User unknown'); else if (mode === 'r421') { w('421 4.7.0 try later'); sock.end() } else w('250 ok') }
      else if (u === 'DATA') { if (mode === 'stall') return; inData = true; w('354 go') }
      else if (u === 'QUIT') { w('221 bye'); sock.end() }
      else if (u.startsWith('RSET')) w('250 ok')
    }
  })
})


const failMod = require(path.join(REPO, 'scripts/find-data-push/load-scheduler.cjs')).createLoader()(path.join(REPO, 'src/main/services/emailSendFailure.ts'))
const loader = createLoader({
  [path.join(REPO, 'src/main/services/emailSendFailure.ts')]: failMod,
  [path.join(REPO, 'src/main/data/supabaseClient.ts')]: { getSupabaseUrl: () => 'https://x.supabase.co' }
})
const { EmailRuntimeService } = loader(path.join(REPO, 'src/main/services/emailRuntimeService.ts'))

server.listen(0, '127.0.0.1', async () => {
  const port = server.address().port
  let seq = 0
  const supabase = {
    getAccountEmailSession: async () => ({ session: { host: '127.0.0.1', port, secure: false, user: '', pass: '', fromEmail: 'a@b.test' } }),
    createEmailMessageTracking: async () => ({ id: ++seq, openToken: 't' + seq }),
    createEmailLinkTrackings: async (rows) => rows.map(r => ({ linkIndex: r.linkIndex, clickToken: 'k' + r.linkIndex })),
    softDeleteEmailMessageTracking: async () => {}, markEmailMessageTrackingSent: async () => {}
  }
  const rt = new EmailRuntimeService(supabase)
  const body = 'Chào anh chị, ' + 'nội dung mẫu https://akabiz.net/x '.repeat(60)
  const modes = ['ok','ok','ok','ok','ok','ok','r550','r421','resetafterdata','quota']
  const kinds = {}
  const h = monitorEventLoopDelay({ resolution: 10 }); h.enable()
  global.gc(); const base = process.memoryUsage()
  const samples = []
  let done = 0, i = 0
  const t0 = performance.now()
  async function worker(w) {
    while (true) {
      const k = i++; if (k >= N) return
      const mode = modes[k % modes.length]
      try {
        await rt.sendEmail(w, { to: mode + '@x.test', subject: 'S ' + k, body, isHtml: false,
          attachments: process.env.NOATT ? [] : (k % 50 === 0 ? [ATTACH] : []),
          tracking: { campaignId: 1, inputDataId: k, recipientName: 'A', enableClickTracking: k % 3 === 0 } })
        kinds.sent = (kinds.sent || 0) + 1
      } catch (e) { const kk = (e.failure ? e.failure.kind : 'raw') + ':' + String(e.message).slice(0,60); kinds[kk] = (kinds[kk] || 0) + 1 }
      if (++done % Math.max(1, Math.floor(N / 6)) === 0) { global.gc(); const m = process.memoryUsage(); samples.push({ done, rssMB: +(m.rss/1048576).toFixed(0), heapMB: +(m.heapUsed/1048576).toFixed(1), openSock: open }) }
    }
  }
  await Promise.all(Array.from({ length: CONC }, (_, w) => worker(w + 1)))
  const secs = (performance.now() - t0) / 1000
  await new Promise(r => setTimeout(r, 500)); global.gc()
  const end = process.memoryUsage()
  console.log(JSON.stringify({ N, CONC, secs: +secs.toFixed(1), perSec: +(N/secs).toFixed(0), kinds,
    baseRssMB: +(base.rss/1048576).toFixed(0), endRssMB: +(end.rss/1048576).toFixed(0),
    heapStartMB: +(base.heapUsed/1048576).toFixed(1), heapEndMB: +(end.heapUsed/1048576).toFixed(1),
    lagP50ms: +(h.percentile(50)/1e6).toFixed(1), lagP99ms: +(h.percentile(99)/1e6).toFixed(1), lagMaxms: +(h.max/1e6).toFixed(1),
    maxOpenSockets: maxOpen, socketsLeft: open, handlesLeft: process._getActiveHandles().length, MBreceived: +(bytes/1048576).toFixed(0), samples }, null, 0))
  server.close(); process.exit(0)
})
