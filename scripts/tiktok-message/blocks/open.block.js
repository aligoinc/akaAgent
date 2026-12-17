// Không bấm chọn cuộc trò chuyện trong danh sách vì thao tác đó đánh dấu đã xem.
const uid = String(input.uid || '')
vars.tiktokDmUid = null
if (!/^[1-9]\d{0,24}$/.test(uid) || uid === vars.tiktokDmSelfUid) return { state: 'no_textbox' }
const view = await openReady('https://www.tiktok.com/messages?lang=vi-VN&u=' + uid, { uid, selfUid: vars.tiktokDmSelfUid })
if (view.state !== 'ready') return { state: view.state }
// Cả lượt chỉ gửi ảnh cũng phải kiểm nháp trước khi bộ chạy ghi sổ.
if (view.text || view.mediaDialog) return { state: 'no_textbox' }
vars.tiktokDmUid = uid
vars.tiktokDmSelfUid = view.selfUid
return { state: 'ready', nickname: view.nickname }
