// Bot sự kiện TikTok: kết quả bấm Đăng (phản hồi publish đã ghi, lệnh bị chốt chặn).
const store = window.__akaTeb || {};
return { publish: store.publish || [], blocked: store.blocked || [], challenge: isChallenge() };
