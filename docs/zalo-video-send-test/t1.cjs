// T1 / T2: hết hạn sát lúc yêu cầu gửi đi. Đếm: (a) Zalo đã nhận lệnh gửi mà lỗi bị gắn "chưa gửi" (phải 0);
// (b) yêu cầu tới Zalo sau khi hàng rào đã đóng (phải 0).
'use strict'
const path = require('node:path'), os = require('node:os'), fs = require('node:fs')
const APP = '/home/user/akaAgent'
const { buildSync } = require(path.join(APP, 'node_modules/esbuild'))
const ROOT = process.argv[2] || '/tmp/claude-0/s/420357998298/scratchpad/proto'
const N = Number(process.argv[3] || 1000)
const out = path.join(os.tmpdir(), `t1-${process.pid}.cjs`)
buildSync({ entryPoints: [path.join(ROOT, 'src/main/services/campaignMediaExecution.ts')], outfile: out, bundle: true, platform: 'node', format: 'cjs', logLevel: 'error' })
const M = require(out)
const sleep = ms => new Promise(r => setTimeout(r, ms))
;(async () => {
  let wrongNotSent = 0, lateRequests = 0, sentCases = 0, notSentCases = 0, okCases = 0
  for (let i = 0; i < N; i++) {
    let sendReceived = false, closedAt = null
    const fetcher = async (input, init) => {
      if (closedAt !== null) lateRequests++
      const u = String(input)
      if (/\/message\/sms|asyncfile\/msg/.test(u)) sendReceived = true
      await new Promise((res, rej) => { const t = setTimeout(res, 1 + Math.random() * 3); init?.signal?.addEventListener('abort', () => { clearTimeout(t); rej(init.signal.reason) }, { once: true }) })
      return new Response('{}')
    }
    const ex = new M.CampaignMediaExecution(fetcher)
    const deadline = 5 + Math.random() * 10
    const uploadMs = Math.random() * 12
    try {
      await ex.run(async () => {
        await ex.fetch('https://tt-files-wpa.chat.zalo.me/api/message/asyncfile/upload?x=1', {})
        await sleep(uploadMs) // chờ "tải xong"
        await ex.fetch('https://tt-files-wpa.chat.zalo.me/api/message/asyncfile/msg', {})
        await sleep(2)
      }, deadline)
      okCases++
    } catch (error) {
      closedAt = Date.now()
      const notSent = M.isCampaignMediaUploadNotSent(error)
      if (notSent) notSentCases++; else sentCases++
      if (notSent && sendReceived) wrongNotSent++
    }
    await sleep(6) // cho các nhánh muộn chạy nốt: yêu cầu nào tới sau khi đóng là vi phạm T2
  }
  console.log(JSON.stringify({ root: ROOT, N, okCases, notSentCases, unknownCases: sentCases, wrongNotSent, lateRequests }))
  fs.rmSync(out, { force: true })
})()
