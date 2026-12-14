// Bot sự kiện TikTok: chạy block "[bot] tiktok_comment_reply" (đúng code V790 sinh ra) trong Electron thật trên trang video TikTok GIẢ
// (session.protocol.handle phục vụ www.tiktok.com trong một phân vùng riêng; không ra mạng). Kiểm: tìm comment ở trang 2 (cuộn), bấm
// Trả lời đúng dòng, gõ bằng insertText, bấm Đăng; comment đã xoá; đã trả lời; trang gửi nhầm reply_id thì chốt chặn giữ lại (máy chủ giả
// không nhận lệnh nào); TikTok từ chối; captcha.
// Chạy: node_modules/.bin/electron scripts/tiktok-event-bot/reply-electron-smoke.cjs
'use strict'
const path = require('node:path')
const assert = require('node:assert/strict')
const { app, BrowserWindow, session } = require('electron')
const ROOT = path.resolve(__dirname, '../..')
const V790 = require(path.join(ROOT, 'scripts/build-v790-sql.cjs'))
const V758 = require(path.join(ROOT, 'scripts/build-v758-sql.cjs'))
const ELEMENTS = Object.fromEntries(V758.ELEMENTS.map(e => [e.name, e.xpath]))
const CODE = V790.BLOCKS[0].code

const SELF = 'kjuenn'
const VIDEO = '7591559685476568327'
const cid = n => String(7700000000000000000n + BigInt(n))

function fakePage() {
  // Trang video giả: nút mở bình luận, danh sách tải theo trang bằng fetch, mỗi dòng có nút Trả lời mở ô nhập + nút Đăng.
  return `<!doctype html><html><head><title>TikTok</title></head><body>
<script id="__UNIVERSAL_DATA_FOR_REHYDRATION__" type="application/json">{"__DEFAULT_SCOPE__":{"webapp.app-context":{"user":{"uniqueId":"${SELF}"}}}}</script>
<main><div aria-label="Đọc hoặc viết bình luận 3 bình luận"><button data-e2e="comment-icon" id="open">💬</button></div>
<div id="list" style="height:300px;overflow-y:auto"></div>
<div data-e2e="comment-input"><div contenteditable="true" style="min-height:20px;border:1px solid"></div></div><button data-e2e="comment-post">Đăng</button></main>
<script>
let cursor = 0, more = true, loading = false
async function load() {
  if (loading || !more) return; loading = true
  const res = await fetch('/api/comment/list/?aweme_id=${VIDEO}&cursor=' + cursor)
  const json = await res.json(); loading = false
  more = json.has_more === 1; cursor = json.cursor
  for (const c of json.comments) {
    // Như trang thật (đo 14/12/2026): khối comment (ObjectWrapper) gồm khối nội dung có nút Trả lời, và khối ô trả lời mở ra bên cạnh.
    const row = document.createElement('div'); row.className = 'DivCommentObjectWrapper'; row.style.minHeight = '120px'
    row.innerHTML = '<div class="DivCommentItemWrapper"><div class="DivCommentContentWrapper"><span data-e2e="comment-level-1"></span> <span data-e2e="comment-reply-1" role="button">Trả lời</span></div></div>'
    row.querySelector('[data-e2e="comment-level-1"]').textContent = c.text
    row.querySelector('[data-e2e="comment-reply-1"]').onclick = () => {
      if (row.querySelector('[contenteditable]')) return
      const box = document.createElement('div'); box.className = 'DivReplyCommentEditorContainer'
      box.innerHTML = '<div data-e2e="comment-reply-input"><div data-e2e="comment-reply-text"><div contenteditable="true" style="min-height:20px;border:1px solid"></div></div></div><button data-e2e="comment-reply-post" aria-label="Đăng" disabled>Đăng</button>'
      row.appendChild(box)
      const ed = box.querySelector('[contenteditable]')
      ed.textContent = ''
      const post = box.querySelector('[data-e2e="comment-reply-post"]')
      ed.addEventListener('input', () => { post.disabled = !ed.innerText.trim() })
      post.onclick = async () => {
        // Biến thể lỗi: trang gửi nhầm reply_id (dòng kế bên) để thử chốt chặn.
        const rid = window.__mode === 'wrong' ? '1234567' : c.cid
        try {
          await fetch('/api/comment/publish/?aweme_id=${VIDEO}&reply_id=' + rid + '&text=' + encodeURIComponent(ed.innerText), { method: 'POST' })
        } catch (e) { window.__pageError = String(e) }
      }
    }
    document.getElementById('list').appendChild(row)
  }
}
document.getElementById('open').onclick = () => load()
document.getElementById('list').addEventListener('scroll', e => { const l = e.target; if (l.scrollTop + l.clientHeight >= l.scrollHeight - 5) load() })
${'${CAPTCHA}'}
</script></body></html>`
}

async function main() {
  await app.whenReady()
  const ses = session.fromPartition('tt-reply-smoke')
  const server = { publish: [], mode: 'ok' }
  ses.protocol.handle('https', async request => {
    const url = new URL(request.url)
    if (url.hostname !== 'www.tiktok.com') return new Response('', { status: 404 })
    if (url.pathname.startsWith('/api/comment/list/')) {
      const page = Number(url.searchParams.get('cursor') || 0)
      // Câu trả lời đã đăng hiện trong reply_comment của comment gốc (như trang thật, đo 14/12/2026), trạng thái theo server.finalStatus.
      const rows = (server.lists[page] || []).map(c => server.reply && c.cid === server.reply.parent
        ? { ...c, reply_comment_total: 1, reply_comment: [{ cid: server.reply.cid, text: server.reply.text, status: server.finalStatus, reply_id: c.cid, user: { unique_id: 'kjuenn' } }] } : c)
      return Response.json({ status_code: 0, comments: rows, has_more: page + 1 < server.lists.length ? 1 : 0, cursor: page + 1, total: 9 })
    }
    if (url.pathname.startsWith('/api/comment/publish/')) {
      server.publish.push(Object.fromEntries(url.searchParams))
      if (server.mode === 'reject') return Response.json({ status_code: 7, status_msg: 'Bạn đang bình luận quá nhanh. Vui lòng thử lại sau.' })
      server.reply = { cid: '7719999', parent: url.searchParams.get('reply_id'), text: url.searchParams.get('text') }
      return Response.json({ status_code: 0, status_msg: 'Comment sent successfully', comment: { cid: '7719999', status: server.publishStatus ?? 1, reply_id: url.searchParams.get('reply_id') } })
    }
    const html = fakePage().replace('${CAPTCHA}', (server.captcha ? "document.body.insertAdjacentHTML('beforeend','<div id=\"captcha-verify-container\" style=\"width:10px;height:10px\">x</div>')" : '')
      + `;window.__mode = ${JSON.stringify(server.pageMode || '')}`)
    return new Response(html, { headers: { 'content-type': 'text/html; charset=utf-8' } })
  })

  const win = new BrowserWindow({ show: false, width: 1200, height: 900, webPreferences: { partition: 'tt-reply-smoke', offscreen: true } })
  const wc = win.webContents
  const page = {
    open: (url) => new Promise((resolve, reject) => {
      const done = () => { wc.removeListener('did-fail-load', fail); resolve() }
      const fail = (_e, code, desc) => { wc.removeListener('dom-ready', done); reject(new Error(desc)) }
      wc.once('dom-ready', done); wc.once('did-fail-load', fail)
      wc.loadURL(url).catch(() => undefined)
    }),
    evaluate: (code, ...args) => wc.executeJavaScript(`(async function(){ var __args = ${JSON.stringify(args)}; ${code} })()`, true),
    insertText: text => wc.insertText(text)
  }
  const helpers = {
    element: async name => { if (!ELEMENTS[name]) throw new Error('thiếu element ' + name); return ELEMENTS[name] },
    sleep: ms => new Promise(resolve => setTimeout(resolve, ms)),
    log: () => {}
  }
  const run = async input => {
    server.reply = null
    const vars = {}
    const fn = new Function('input', 'page', 'helpers', 'signal', 'vars', `return (async () => { ${CODE} })()`)
    const out = await fn(input, page, helpers, new AbortController().signal, vars)
    return { out, vars }
  }
  const base = { commentId: cid(5), text: 'Cảm ơn bạn nhé', selfUsername: SELF, waitMs: 8000 }
  const videoUrl = () => `https://www.tiktok.com/@${SELF}/video/${VIDEO}`
  const rows = (from, to, extra = {}) => Array.from({ length: to - from + 1 }, (_, i) => ({ cid: cid(from + i), text: 'comment số ' + (from + i),
    reply_comment_total: 0, ...(extra[from + i] || {}) }))
  let passed = 0
  const check = (cond, name, detail) => { if (!cond) { console.error('HỎNG:', name, JSON.stringify(detail)); app.exit(1) } passed += 1 }

  // 1. Comment ở trang 2: cuộn tải thêm, trả lời đúng dòng.
  server.lists = [rows(1, 3), rows(4, 6)]
  server.publish = []
  let r = await run({ ...base, videoUrl: videoUrl() })
  check(r.out.outcome === 'sent' && r.out.replyId === '7719999' && r.out.commentStatus === 1, 'trả lời comment ở trang 2', r.out)
  check(server.publish.length === 1 && server.publish[0].reply_id === cid(5) && server.publish[0].text === 'Cảm ơn bạn nhé', 'máy chủ nhận đúng reply_id + chữ', server.publish)
  check(r.vars.phase === 'reply_commit', 'đánh dấu đã bấm Đăng', r.vars)

  // 2. Comment không còn trên video.
  server.lists = [rows(1, 3)]
  server.publish = []
  r = await run({ ...base, commentId: cid(9), videoUrl: videoUrl() })
  check(r.out.outcome === 'skipped' && r.out.code === 'comment_gone' && server.publish.length === 0, 'comment đã xoá: bỏ qua', r.out)

  // 3. Chủ video đã trả lời.
  server.lists = [rows(1, 6, { 5: { reply_comment: [{ user: { unique_id: 'KJuenn' } }] } })]
  server.publish = []
  r = await run({ ...base, videoUrl: videoUrl() })
  check(r.out.outcome === 'skipped' && r.out.code === 'already_replied' && server.publish.length === 0, 'đã trả lời: bỏ qua', r.out)

  // 4. Trang gửi nhầm reply_id: chốt chặn giữ lại, máy chủ không nhận gì.
  server.lists = [rows(1, 6)]
  server.publish = []
  server.pageMode = 'wrong'
  r = await run({ ...base, videoUrl: videoUrl() })
  server.pageMode = ''
  check(r.out.outcome === 'failed' && r.out.code === 'guard_blocked', 'chốt chặn reply_id sai', r.out)
  check(server.publish.length === 0, 'máy chủ không nhận lệnh nào', server.publish)

  // 5. TikTok từ chối (quá nhanh).
  server.mode = 'reject'
  server.publish = []
  r = await run({ ...base, videoUrl: videoUrl() })
  check(r.out.outcome === 'failed' && r.out.code === 'rejected' && /quá nhanh/.test(r.out.errorMessage), 'TikTok từ chối', r.out)
  server.mode = 'ok'

  // 6. Captcha.
  server.captcha = true
  server.publish = []
  r = await run({ ...base, videoUrl: videoUrl() })
  check(r.out.outcome === 'failed' && r.out.code === 'challenge' && server.publish.length === 0, 'captcha: không bấm gì', r.out)
  server.captcha = false

  // 7. TikTok trả "đang xét" (7): đọc lại, chốt công khai (1) / bị giữ (2); vẫn 7 sau 2 lần thì báo 7.
  for (const [final, expectStatus, rounds] of [[1, 1, 1], [2, 2, 1], [7, 7, 2]]) {
    server.lists = [rows(1, 6)]
    server.publish = []
    server.reply = null
    server.publishStatus = 7
    server.finalStatus = final
    r = await run({ ...base, videoUrl: videoUrl(), recheckDelayMs: 1000 })
    check(r.out.outcome === 'sent' && r.out.commentStatus === expectStatus && r.out.firstStatus === 7, `đang xét rồi chốt ${final}`, r.out)
    check(r.out.trace.filter(t => /^recheck/.test(t)).length === rounds && server.publish.length === 1, `đọc lại ${rounds} lần, gửi đúng 1 lần`, r.out.trace)
    check(r.vars.sent && r.vars.sent.replyId === '7719999', 'vars.sent giữ kết quả đã gửi', r.vars)
  }
  server.publishStatus = undefined
  server.reply = null

  // 8. Dữ liệu vào sai.
  r = await run({ ...base, videoUrl: 'https://evil.example/@x/video/1' })
  check(r.out.outcome === 'failed' && r.out.code === 'invalid_input', 'link video sai', r.out)

  console.log(`reply-electron-smoke: đạt, ${passed} kiểm`)
  app.exit(0)
}

main().catch(error => { console.error(error); app.exit(1) })
