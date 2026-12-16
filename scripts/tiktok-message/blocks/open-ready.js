// Như openReady của V758, đọc nhiều lần ngắn. TikTok thỉnh thoảng trả tài liệu 200 rỗng.
// Chỉ tải lại một lần ở bước mở trang, trước khi gõ hoặc gửi.
async function openReady(url, expected) {
  const wait = Number(input.waitMs) || 30000
  for (let attempt = 0; attempt < 2; attempt++) {
    if (signal.aborted) throw new Error('Đã dừng')
    await page.open(url, wait)
    const start = Date.now()
    do {
      if (signal.aborted) throw new Error('Đã dừng')
      const view = await page.evaluate(readPage, sel, expected).catch(() => null)
      if (view && view.state !== 'pending') return view
      if (!attempt && view && view.blank && Date.now() - start > 5000) break
      if (Date.now() - start >= wait) return { state: view && view.chatPage ? 'no_textbox' : 'error_page' }
      await helpers.sleep(500, signal)
    } while (true)
  }
}
