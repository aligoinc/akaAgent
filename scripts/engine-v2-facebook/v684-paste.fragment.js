  // Ảnh + DOM yêu cầu 23 / 24 (2 tổ chức): lần dán đầu bị báo "không nhận" vì Facebook đưa nội dung vào ô chậm hơn 750 ms, block dán lần hai
  // nên ô có nội dung lặp đôi mà lượt vẫn báo lỗi. Trước khi dán lại và trước khi báo lỗi, chờ xem nội dung đã vào ô chưa.
  const contentKey = value => String(value || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '')
  const composerText = async selector => await page.evaluate(`
    const found = document.evaluate(__args[0], document, null, XPathResult.FIRST_ORDERED_NODE_TYPE, null).singleNodeValue;
    return found ? String(found.innerText || found.textContent || '') : '';
  `, selector)
  const expectedKey = contentKey(await page.evaluate(`
    const template = document.createElement('template');
    template.innerHTML = String(__args[0] || '');
    return String(template.content.textContent || '');
  `, text))
  const pasteProbe = expectedKey.slice(0, 40)
  const keyBeforePaste = contentKey(await composerText(dialog))
  const pastedTextArrived = async timeoutMs => {
    if (!pasteProbe || keyBeforePaste.includes(pasteProbe)) return false
    const startedAt = Date.now()
    while (true) {
      if (contentKey(await composerText(dialog)).includes(pasteProbe)) return true
      if (Date.now() - startedAt >= timeoutMs) return false
      await helpers.sleep(250, signal)
    }
  }
  try {
    await page.paste(dialog, text, { mimeType: 'text/html' })
  } catch (e) {
    if (signal && signal.aborted) throw e
    if (await pastedTextArrived(8000)) {
      helpers.log('Nội dung đã vào ô soạn bài, không dán lại')
    } else {
      try {
        await page.paste(dialog, text, { mimeType: 'text/html' })
      } catch (e2) {
        if (signal && signal.aborted) throw e2
        if (!(await pastedTextArrived(8000))) throw e2
        helpers.log('Nội dung đã vào ô soạn bài sau lần dán thứ hai')
      }
    }
  }
