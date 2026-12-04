// Số phút / số lượt không phải số (chuỗi lạ, NaN) thì dùng mặc định / 0, không để lượt không bao giờ hết giờ.
const finiteOr = (value, fallback) => { const n = Number(value); return Number.isFinite(n) ? n : fallback }
const timeMinutes = Math.max(1, Math.floor(finiteOr(vars.newsfeedTimeMinutes || input.newsfeedTimeMinutes || 20, 20)))
const likeEnabled = vars.enablePostLike === true || input.enablePostLike === true
const commentEnabled = vars.enableComment === true || input.enableComment === true
const likeKind = String(vars.newsfeedLikeKind || input.newsfeedLikeKind || '').trim()
const commentKind = String(vars.newsfeedCommentKind || input.newsfeedCommentKind || '').trim()
const likeLimit = likeEnabled ? Math.max(0, Math.floor(finiteOr(vars.newsfeedLikeLimit ?? input.newsfeedLikeLimit ?? 10, 0))) : 0
const commentLimit = commentEnabled ? Math.max(0, Math.floor(finiteOr(vars.newsfeedCommentLimit ?? input.newsfeedCommentLimit ?? 10, 0))) : 0
const allowLike = vars.allowNewsfeedLike !== false
const allowComment = vars.allowNewsfeedComment !== false
const remainingLike = allowLike ? likeLimit : 0
const remainingComment = allowComment ? commentLimit : 0

// Một lượt lướt chia thành nhiều phiên lướt ngắn: mỗi phiên dài ngẫu nhiên SESSION_POSTS bài hoặc SESSION_MINUTES phút (cái nào tới
// trước), hết phiên thì nghỉ ngẫu nhiên SESSION_REST_SECONDS rồi tải lại trang chủ (block cuối vòng). Mọi khoảng đều lấy ngẫu nhiên.
const newsfeedSession = {
  postsMin: 12,
  postsMax: 30,
  minutesMin: 8,
  minutesMax: 20,
  restSecondsMin: 20,
  restSecondsMax: 90,
  loadMoreTriesMin: 1,
  loadMoreTriesMax: 3,
  loadMoreWaitMsMin: 3000,
  loadMoreWaitMsMax: 8000,
  reloadSettleMsMin: 3000,
  reloadSettleMsMax: 6000,
  emptySessionsToStop: 2,
  seenKeysMax: 600
}
const now = Date.now()

vars.newsfeedState = {
  startedAt: now,
  maxMs: timeMinutes * 60000,
  cursor: 0,
  lastCount: 0,
  stepDelayMs: 1000,
  loadPostDelayMs: 5000,
  actionGapSeconds: 4,
  tcRead: 3,
  timeRead100WordsMin: 20,
  tcWrite: 3,
  timeWrite100WordsMin: 90,
  likeEnabled,
  commentEnabled,
  likeKind,
  commentKind,
  commentContent: String(vars.newsfeedCommentContent || input.newsfeedCommentContent || ''),
  commentUseAI: vars.newsfeedCommentUseAI === true || input.newsfeedCommentUseAI === true,
  remainingLike,
  remainingComment,
  likeDone: 0,
  commentDone: 0,
  shouldContinue: remainingLike > 0 || remainingComment > 0,
  currentPost: null,
  session: newsfeedSession,
  sessionIndex: 1,
  sessionStartedAt: now,
  sessionPostLimit: helpers.randomBetween(newsfeedSession.postsMin, newsfeedSession.postsMax),
  sessionMaxMs: helpers.randomBetween(newsfeedSession.minutesMin * 60000, newsfeedSession.minutesMax * 60000),
  sessionPosts: 0,
  sessionNoNewPost: false,
  emptySessions: 0,
  seenKeys: [],
  postsTotal: 0,
  skippedSeen: 0,
  reloads: 0,
  restMsTotal: 0,
  endReason: ''
}
helpers.log('Bắt đầu lướt newsfeed trong ' + timeMinutes + ' phút')
return {
  ok: true,
  shouldContinue: vars.newsfeedState.shouldContinue,
  remainingLike,
  remainingComment,
  sessionPostLimit: vars.newsfeedState.sessionPostLimit,
  sessionMaxMs: vars.newsfeedState.sessionMaxMs
}
