// Chỉ mở đường dẫn đã chuẩn hoá. Bài ảnh phải đọc qua /video/ để có dữ liệu nhúng.
const origin = 'https://www.tiktok.com/@'
let result
if (input.kind === 'video') {
  const match = String(input.videoUrl || '').match(/^https:\/\/www\.tiktok\.com\/@([a-z0-9_.]{2,24})\/(?:photo|video)\/(\d{8,25})\/?$/i)
  if (!match) return { state: 'not_found' }
  result = await openReady(origin + match[1] + '/video/' + match[2], { videoId: match[2] })
} else {
  const username = String(input.username || '').replace(/^@/, '').toLowerCase()
  if (input.kind !== 'account' || !/^[a-z0-9_.]{2,24}$/.test(username)) return { state: 'not_found' }
  result = await openReady(origin + username, { username })
}
if (result.state === 'ok') vars.tiktokDmSelfUid = result.self.uid
return result
