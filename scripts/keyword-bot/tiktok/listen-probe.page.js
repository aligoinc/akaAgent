(() => {
  // Đoạn chat 1-1 đang có dấu chưa đọc (số tin + dòng xem trước), để bộ chạy biết kênh còn nghe được không. Chỉ đọc, không bấm.
  const rows = Array.from(document.querySelectorAll('[data-e2e="dm-new-conversation-item"]'));
  const unread = [];
  for (const row of rows) {
    const badge = row.querySelector('[data-e2e="dm-new-conversation-unread"]');
    const conv = row.getAttribute('data-conv-id') || '';
    if (!badge || !/^0:1:\d+:\d+$/.test(conv)) continue;
    unread.push({ path: conv, hash: (badge.textContent || '').trim() + '|' + (row.innerText || '').replace(/\s+/g, ' ').trim().slice(0, 200) });
  }
  return { threads: rows.length, unread: unread.slice(0, 100) };
})()
