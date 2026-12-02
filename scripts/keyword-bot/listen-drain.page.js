(() => {
  const state = window.__akaKeywordBot;
  const base = { href: location.href, ready: document.readyState };
  if (!state || state.version !== 1) return Object.assign(base, { installed: false, packets: 0, items: [] });
  return Object.assign(base, { installed: true, packets: state.packets, dropped: state.dropped, errors: state.errors, items: state.queue.splice(0, 500) });
})()
