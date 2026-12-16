const video = Boolean(expected.videoId)
const detail = data[video ? 'webapp.video-detail' : 'webapp.user-detail']
if (!detail) return { state: 'pending' }
if (Number(detail.statusCode)) return { state: 'not_found' }
const item = detail.itemInfo?.itemStruct
if (video && !item?.id) return { state: 'not_found' }
if (video && uidOf(item.id) !== expected.videoId) return { state: 'pending' }
const user = video ? item.author : detail.userInfo?.user
if (item?.privateItem || user?.privateAccount) return { state: 'private' }
if (!user?.uniqueId) return { state: 'not_found' }
const username = String(user.uniqueId).toLowerCase()
if (!video && username !== expected.username) return { state: 'pending' }
const uid = uidOf(user.id)
if (!uid) return { state: 'error_page' }
return { state: 'ok', recipient: { uid, username, nickname: norm(user.nickname) }, self }
