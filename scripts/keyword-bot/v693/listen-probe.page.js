(() => {
  // Đối chiếu với danh sách chat: đoạn chat 1-1 mã hoá đang chưa đọc + dấu vân tay của dòng xem trước (không trả chữ về app).
  const marker = /^(Tin nhắn chưa đọc|Unread message):?$/i;
  const hash = text => { let value = 2166136261; for (let i = 0; i < text.length; i += 1) { value ^= text.charCodeAt(i); value = Math.imul(value, 16777619); } return (value >>> 0).toString(36); };
  const rows = [];
  const seen = new Set();
  for (const link of document.querySelectorAll('a[href*="/messages/e2ee/t/"]')) {
    let path = '';
    try { path = new URL(link.getAttribute('href') || '', location.href).pathname; } catch (error) { continue; }
    if (!/^\/messages\/e2ee\/t\/\d+\/?$/.test(path) || seen.has(path)) continue;
    seen.add(path);
    if (/^(Nhóm chat|Group chat)/i.test((link.getAttribute('aria-label') || '').normalize('NFC'))) continue;
    const leaves = [];
    for (const node of link.querySelectorAll('div, span')) {
      if (node.childElementCount === 0) { const text = (node.textContent || '').trim(); if (text) leaves.push(text); }
    }
    const at = leaves.findIndex(text => marker.test(text));
    if (at >= 0) rows.push({ path: path.replace(/\/$/, ''), hash: hash(leaves[at + 1] || '') });
    if (rows.length >= 40) break;
  }
  return { href: location.href, threads: seen.size, unread: rows };
})()
