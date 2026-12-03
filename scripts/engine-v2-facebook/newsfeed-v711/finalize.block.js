const state = vars.newsfeedState || {}
// Xong lượt: tải lại trang chủ để cửa sổ chạy ngầm không giữ trang đã lướt lâu (nặng) tới lượt sau. Lượt không lướt bài nào thì bỏ qua.
let finalReload = false
let finalReloadError = ''
if (Number(state.postsTotal || 0) > 0 || Number(state.reloads || 0) > 0) {
  try {
    await page.navigate('https://www.facebook.com/')
    finalReload = true
  } catch (e) {
    finalReloadError = e && e.message ? e.message : String(e)
  }
  // Sau lệnh mở trang luôn nghỉ rồi mới làm việc kế.
  await helpers.sleep(helpers.randomBetween(1500, 3000), signal)
}
return {
  ok: true,
  likeDone: Number(state.likeDone || 0),
  commentDone: Number(state.commentDone || 0),
  remainingLike: Number(state.remainingLike || 0),
  remainingComment: Number(state.remainingComment || 0),
  endReason: state.endReason || '',
  sessions: Number(state.sessionIndex || 1),
  reloads: Number(state.reloads || 0),
  postsTotal: Number(state.postsTotal || 0),
  skippedSeen: Number(state.skippedSeen || 0),
  restMsTotal: Number(state.restMsTotal || 0),
  finalReload,
  finalReloadError
}
