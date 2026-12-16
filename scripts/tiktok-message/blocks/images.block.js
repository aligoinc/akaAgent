// Hai pha dùng chung vars của một data. Không đưa files vào pha chuẩn bị vì block cũ sẽ gửi ngay.
const preparing = input.phase === 'prepare'
const files = preparing ? input.prepareFiles : input.files
const failed = { status: 'failed', sent: 0 }
const unknown = { status: 'unknown', sent: 0 }
if (!Array.isArray(files) || !files.length || files.length > 9 || files.some(f => typeof f !== 'string' || !f.trim())) return failed
if (preparing) {
  const text = String(input.text || '').trim()
  if (vars.tiktokDmMedia || vars.tiktokDmImagesStarted || text !== (vars.tiktokDmTyped || '')) return failed
  // Có chữ thì mốc mới là biên nhận chữ. Chỉ ảnh thì lấy mốc lịch sử trước khi ghi sổ.
  if (text) {
    if (!vars.tiktokDmTextSent || !vars.tiktokDmAnchor) return failed
  } else if (!(await settleHistory())) return failed
  const valid = view => view && !view.text && view.anchor === vars.tiktokDmAnchor
  const initial = await readChat({ track: 'history' })
  if (!valid(initial) || initial.mediaDialog) return failed
  // PageController.chooseFiles dùng chuột thật qua CDP và DOM.setFileInputFiles.
  const chosen = await page.chooseFiles(sel.TiktokDmMediaButton, files).catch(() => null)
  if (chosen?.fileCount !== files.length || signal.aborted) return failed
  const token = String(Date.now()) + '-' + Math.random()
  const start = Date.now()
  while (Date.now() - start < 10000 && !signal.aborted) {
    const dialog = await readChat({ track: 'history', mediaToken: token, bindMedia: { token, count: files.length } })
    if (!valid(dialog)) return failed
    if (dialog.boundMedia) {
      await helpers.sleep(300, signal)
      const ready = await readChat({ track: 'history', mediaToken: token })
      if (!valid(ready) || !ready.boundMedia || !ready.sendMedia || ready.mediaCount !== files.length) return failed
      vars.tiktokDmMedia = { token, files: [...files], text, uid: vars.tiktokDmUid, selfUid: vars.tiktokDmSelfUid }
      return { status: 'ready', sent: 0 }
    }
    await helpers.sleep(500, signal)
  }
  return failed
}

const media = vars.tiktokDmMedia
if (input.phase !== 'send' || !media || media.uid !== vars.tiktokDmUid || media.selfUid !== vars.tiktokDmSelfUid ||
    media.files.length !== files.length || files.some((file, i) => file !== media.files[i]) ||
    (media.text && !vars.tiktokDmTextSent) || signal.aborted) return failed
const options = { track: 'image', mediaToken: media.token }
// Tiêu thụ quyền bấm ngay trước evaluate. Mất phản hồi cũng không thực hiện lại.
vars.tiktokDmMedia = null
vars.tiktokDmImagesStarted = true
let result
try {
  const before = await page.evaluate(readPage, sel, {
    ...options, uid: media.uid, selfUid: media.selfUid, sendFiles: files.length, anchor: vars.tiktokDmAnchor
  })
  if (!before?.clicked) return unknown
  result = await confirmDelivery(before, options, files.length, 45000 + files.length * 5000)
} catch { return unknown }
if (result.status === 'blocked' || result.status === 'rate_limited') throw new Error('tiktok_dm_' + result.status)
return result
