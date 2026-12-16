// Bộ chạy đã ghi dấu và ghi sổ. Xác minh lại ô nhập ngay trước Enter.
const text = String(input.text || '').trim()
const options = { track: 'text', text }
const unknown = { status: 'unknown' }
if (!text || signal.aborted || vars.tiktokDmTyped !== text || vars.tiktokDmTextStarted || vars.tiktokDmMedia) return unknown
const ready = view => view && !view.mediaDialog && same(view.text, text) && view.anchor === vars.tiktokDmAnchor
if (!ready(await readChat(options))) return unknown
await page.focus(sel.TiktokDmTextbox)
const before = await readChat(options)
if (!before?.focused || !ready(before) || signal.aborted) return unknown
vars.tiktokDmTextStarted = true
try {
  await page.sendKey('Enter')
  const result = await confirmDelivery(before, options, 1, 20000)
  vars.tiktokDmTextSent = result.status === 'sent'
  return { status: result.status }
} catch { return unknown }
