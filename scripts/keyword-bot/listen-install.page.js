(() => {
  // Nghe kênh nội bộ của Messenger trong trang (không sửa code Facebook). Chạy lại nhiều lần vẫn chỉ một kênh.
  if (window.__akaKeywordBot && window.__akaKeywordBot.version === 1) return { installed: true, again: true };
  const state = { version: 1, queue: [], packets: 0, dropped: 0, errors: 0 };
  const channel = new BroadcastChannel('maw_cache_service_broadcast');
  channel.onmessage = event => {
    try {
      const data = event.data;
      if (!data || data.namespace !== 'snippets' || !Array.isArray(data.cache)) return;
      state.packets += 1;
      for (const entry of data.cache) {
        if (!Array.isArray(entry)) continue;
        const key = String(entry[0]);
        if (!/^\d+@msgr$/.test(key)) continue;
        const value = entry[1] && entry[1].value;
        const snippet = value && value.snippet;
        if (!snippet || !value.snippetMsgId) continue;
        const params = snippet.snippetParams;
        const strings = params && Array.isArray(params.strings) ? params.strings.filter(item => typeof item === 'string') : [];
        if (state.queue.length >= 3000) { state.queue.shift(); state.dropped += 1; }
        state.queue.push({
          uid: key.split('@')[0],
          from: String(snippet.snippetSenderContactId || '').split('@')[0],
          type: String(snippet.snippetType || ''),
          text: strings.join(' ').slice(0, 4000),
          id: String(value.snippetMsgId),
          source: String(data.source || '')
        });
      }
    } catch (error) { state.errors += 1; }
  };
  state.channel = channel;
  window.__akaKeywordBot = state;
  return { installed: true };
})()
