// Trang tìm tài khoản /search/user?q=: thẻ tài khoản (DOM: khung search-user-results, mỗi thẻ có link /@tentaikhoan). Không tự gọi API của TikTok.
if (isChallenge()) return { state: 'challenge' };
const data = scope();
const self = loggedInUser(data);
const box = findOne(SEL.tiktok_search_user_results);
const links = box ? Array.from(box.querySelectorAll('a[href]')) : [];
const accounts = [];
const seen = new Set();
for (const link of links) {
  const match = String(link.getAttribute('href') || '').match(/^(?:https:\/\/www\.tiktok\.com)?\/@([^/?#]+)\/?(?:[?#].*)?$/);
  if (!match) continue;
  let username = '';
  try { username = decodeURIComponent(match[1]).toLowerCase(); } catch (e) { continue; }
  if (!/^[a-z0-9_.]{2,24}$/.test(username) || seen.has(username)) continue;
  seen.add(username);
  const text = norm(link.innerText);
  const followers = text.match(/([\d.,]+\s*(?:K|M|B|N|Tr)?)\s*(?:Follower|người theo dõi)/i);
  accounts.push({ username, url: 'https://www.tiktok.com/@' + username, text: text.slice(0, 200), followers: followers ? parseCount(followers[1]) : null });
}
if (!accounts.length) {
  const text = norm((document.querySelector('main') || document.body).innerText).slice(0, 3000);
  if (/Không tìm thấy kết quả|No results found|Không có kết quả/i.test(text)) return { state: 'ok', self, accounts: [] };
  if (isErrorPage()) return { state: 'error_page', self };
  return { pending: true, self };
}
return { state: 'ok', self, accounts };
