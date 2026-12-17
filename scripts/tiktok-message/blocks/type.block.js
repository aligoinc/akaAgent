// Draft.js chỉ nhận gõ từ trình duyệt. Không bấm Enter để xuống dòng và không ghi đè nháp có sẵn.
const text = String(input.text || '').trim()
const failed = { ok: false, typed: '' }
if (!text || vars.tiktokDmTyped || !(await settleHistory())) return failed
await page.focus(sel.TiktokDmTextbox)
await helpers.sleep(200, signal)
const focused = await readChat()
if (!focused?.focused || focused.text || focused.mediaDialog) return failed
await page.insertText(text)
for (let i = 0; i < 6; i++) {
  await helpers.sleep(400, signal)
  const view = await readChat({ track: 'history' })
  if (!view?.focused || view.mediaDialog || view.anchor !== vars.tiktokDmAnchor) return failed
  if (same(view.text, text)) {
    vars.tiktokDmTyped = text
    return { ok: true, typed: text }
  }
}
return failed
