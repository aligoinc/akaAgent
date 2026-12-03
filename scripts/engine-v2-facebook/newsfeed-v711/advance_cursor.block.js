const state = vars.newsfeedState || {}
const cfg = state.session || {}
const startedAt = Number(state.startedAt || Date.now())
const maxMs = Number(state.maxMs || 0)
const remainingActions = () => Number(state.remainingLike || 0) > 0 || Number(state.remainingComment || 0) > 0
let elapsedMs = Date.now() - startedAt
let sessionEnd = ''
let restMs = 0
let reloaded = false
let reloadError = ''

function endRun(reason, message) {
  state.shouldContinue = false
  state.endReason = reason
  if (message) helpers.log(message)
}

// Hết thời gian đặt hoặc đủ lượt like / comment: kết thúc lượt. Không bao giờ bật lại cờ chạy tiếp mà block chọn bài đã tắt.
if (elapsedMs >= maxMs) {
  endRun('time_up', '')
} else if (!remainingActions()) {
  endRun('limit_reached', '')
} else if (state.shouldContinue === true && state.session) {
  const now = Date.now()
  if (state.sessionNoNewPost === true) sessionEnd = 'no_new_post'
  else if (Number(state.sessionPosts || 0) >= Number(state.sessionPostLimit || 0)) sessionEnd = 'post_limit'
  else if (now - Number(state.sessionStartedAt || startedAt) >= Number(state.sessionMaxMs || 0)) sessionEnd = 'session_time'

  if (sessionEnd) {
    // Phiên không có bài mới nào: đếm phiên rỗng liên tiếp; đủ số phiên rỗng thì kết thúc lượt (không cuộn rỗng tới hết giờ).
    state.emptySessions = Number(state.sessionPosts || 0) > 0 ? 0 : Number(state.emptySessions || 0) + 1
    if (state.emptySessions >= Math.max(1, Number(cfg.emptySessionsToStop || 2))) {
      endRun('no_more_posts', 'Không còn bài newsfeed mới, kết thúc lượt lướt')
    } else {
      // Hết phiên: nghỉ ngẫu nhiên rồi tải lại trang chủ, bắt đầu phiên mới (trang về trạng thái nhẹ như lúc mới mở).
      restMs = Math.max(0, Math.min(
        helpers.randomBetween(Number(cfg.restSecondsMin || 20) * 1000, Number(cfg.restSecondsMax || 90) * 1000),
        maxMs - elapsedMs
      ))
      await helpers.sleep(restMs, signal)
      state.restMsTotal = Number(state.restMsTotal || 0) + restMs
      elapsedMs = Date.now() - startedAt
      if (elapsedMs >= maxMs - 15000) {
        endRun('time_up', '')
      } else {
        // Mở trang hỏng (mạng chập chờn) thì chờ ngắn rồi thử lại một lần trước khi kết thúc lượt.
        for (let attempt = 0; attempt < 2 && !reloaded; attempt++) {
          if (attempt > 0) await helpers.sleep(helpers.randomBetween(5000, 10000), signal)
          try {
            await page.navigate('https://www.facebook.com/')
            reloaded = true
            reloadError = ''
          } catch (e) {
            reloadError = e && e.message ? e.message : String(e)
          }
        }
        // Sau lệnh mở trang luôn nghỉ rồi mới làm việc kế.
        await helpers.sleep(helpers.randomBetween(Number(cfg.reloadSettleMsMin || 3000), Number(cfg.reloadSettleMsMax || 6000)), signal)
        if (reloadError) {
          endRun('reload_failed', 'Không tải lại được trang chủ Facebook: ' + reloadError)
        } else {
          state.reloads = Number(state.reloads || 0) + 1
          state.sessionIndex = Number(state.sessionIndex || 1) + 1
          state.sessionStartedAt = Date.now()
          state.sessionPostLimit = helpers.randomBetween(Number(cfg.postsMin || 12), Number(cfg.postsMax || 30))
          state.sessionMaxMs = helpers.randomBetween(Number(cfg.minutesMin || 8) * 60000, Number(cfg.minutesMax || 20) * 60000)
          state.sessionPosts = 0
        }
      }
    }
  }
}
state.sessionNoNewPost = false
elapsedMs = Date.now() - startedAt
return {
  shouldContinue: state.shouldContinue,
  elapsedMs,
  remainingLike: Number(state.remainingLike || 0),
  remainingComment: Number(state.remainingComment || 0),
  likeDone: Number(state.likeDone || 0),
  commentDone: Number(state.commentDone || 0),
  sessionIndex: Number(state.sessionIndex || 1),
  sessionPosts: Number(state.sessionPosts || 0),
  sessionEnd,
  restMs,
  reloaded,
  reloadError,
  emptySessions: Number(state.emptySessions || 0),
  postsTotal: Number(state.postsTotal || 0),
  skippedSeen: Number(state.skippedSeen || 0),
  reloads: Number(state.reloads || 0),
  endReason: state.endReason || ''
}
