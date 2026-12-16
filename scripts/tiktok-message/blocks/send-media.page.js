// Chỉ ghép vào block gửi ảnh. Giữ thứ tự sự kiện của PageController.click trên chính nút đã kiểm.
if (expected.sendFiles) {
  if (!view.boundMedia || !view.sendMedia || view.text || view.mediaCount !== expected.sendFiles ||
      view.anchor !== expected.anchor) return view
  send.scrollIntoView({ block: 'center', inline: 'center' })
  const mouse = { bubbles: true, cancelable: true, view: window }
  const pointer = { ...mouse, pointerId: 1, pointerType: 'mouse' }
  send.dispatchEvent(new PointerEvent('pointerdown', pointer))
  send.dispatchEvent(new MouseEvent('mousedown', mouse))
  send.dispatchEvent(new PointerEvent('pointerup', pointer))
  send.dispatchEvent(new MouseEvent('mouseup', mouse))
  if (!send.isConnected || send.disabled || send.getAttribute('aria-disabled') === 'true' ||
    Number(send.innerText.match(/\((\d+)\)/)?.[1]) !== expected.sendFiles ||
    !selected.isConnected || selected.getAttribute('aria-selected') !== 'true'
    || selected.getAttribute('data-conv-id') !== conv) return view
  send.click()
  view.clicked = true
}
