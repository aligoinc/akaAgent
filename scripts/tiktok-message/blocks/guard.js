// vars chỉ sống trong một lượt data. Thiếu mã đã xác nhận ở bước mở thì không thao tác với trang.
async function readChat(options = {}) {
  if (signal.aborted || !vars.tiktokDmUid || !vars.tiktokDmSelfUid) return null
  const state = await page.evaluate(readPage, sel, { ...options, uid: vars.tiktokDmUid, selfUid: vars.tiktokDmSelfUid })
  if (signal.aborted) return null
  if (!options.confirm && (state.state === 'challenge' || state.state === 'logged_out')) throw new Error('tiktok_dm_' + state.state)
  return state.state === 'ready' ? state : null
}
// Chỉ chuẩn hoá để đối chiếu với cách Draft.js hiển thị. Vẫn gõ nguyên văn tin đã chuẩn bị.
const cleanText = value => value.normalize('NFC').replace(/\s+/g, ' ').trim()
const same = (a, b) => cleanText(a) === cleanText(b)

// Như bot V782, lịch sử có thể đến sau ô nhập vài giây. Chờ trước khi gõ / chọn tệp,
// yêu cầu 1,5 giây cuối giữ nguyên danh sách mã. Dòng cuối thiếu mã thì chưa có mốc đáng tin.
async function settleHistory() {
  const start = Date.now()
  let changed = start
  let prior
  while (!signal.aborted && Date.now() - start < 12000) {
    const view = await readChat({ track: 'history' })
    if (!view || view.text || view.mediaDialog) return false
    const ids = view.rows.map(row => row.id).join(',')
    if (ids !== prior) {
      changed = Date.now()
      prior = ids
    }
    if (view.anchor !== null && Date.now() - start >= 6000 && Date.now() - changed >= 1500) {
      vars.tiktokDmAnchor = view.anchor
      return true
    }
    await helpers.sleep(500, signal)
  }
  return false
}
