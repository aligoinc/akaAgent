// Sau cú bấm chỉ đọc. Cần đúng số bong bóng của mình sau mốc cuối, đúng nội dung, không có tin xen vào.
// Tin có sẵn mã tải muộn có thể là lịch sử. Phải thấy cả pha đang gửi, trừ khi nhận được mã ngay
// lần đọc đầu sau cú bấm, đã có mốc từ trước và ô nhập / hộp ảnh đã được dọn.
async function confirmDelivery(before, options, count, waitMs) {
  const seen = new Set(before.rows.map(row => row.id).filter(Boolean))
  const start = Date.now()
  let pending = false
  let first = true
  let direct = false
  let sawId = false
  let sent = 0
  let receipt = ''
  let rejection = ''
  let rejectedAt = 0
  const unknown = () => ({ status: 'unknown', sent })
  while (Date.now() - start < waitMs && !signal.aborted) {
    // Đọc sớm để bắt bong bóng chưa có mã máy chủ, sau đó giãn nhịp.
    await helpers.sleep(!receipt && Date.now() - start < 1000 ? 80 : 700, signal)
    const view = await readChat({ ...options, confirm: true, anchor: before.anchor }).catch(() => null)
    if (!view || signal.aborted) return unknown()
    if (options.track === 'text' && view.mediaDialog) return unknown()
    // TikTok có thể dựng lại cả danh sách khi nhận mã. Đối chiếu theo mốc và thứ tự tin.
    const boundary = before.anchor ? view.rows.findIndex(row => row.id === before.anchor) : -1
    if (before.anchor && boundary < 0) return unknown()
    const tail = view.rows.slice(boundary + 1)
    if (tail.length > count || tail.some(row => !row.match || seen.has(row.id))) return unknown()
    const cleared = options.track === 'text' ? view.text === '' : !view.mediaDialog
    if (first) {
      direct = Boolean(before.anchor && cleared && tail.length === count && tail.every(row => row.id && !row.warn))
      first = false
    }
    // Kể cả lô chưa hiện đủ, không được quên ảnh đã có mã khi giao diện dựng lại.
    if (tail.some(row => row.id)) sawId = true
    if (tail.length !== count) {
      if (pending || receipt || rejection) return unknown()
      continue
    }
    const confirmed = tail.filter(row => row.id && !row.warn)
    const ids = new Set(confirmed.map(row => row.id))
    if (ids.size !== confirmed.length) return unknown()
    if (pending || direct) sent = ids.size
    if (tail.every(row => !row.id && !row.warn)) {
      if (sawId || rejection) return unknown()
      pending = true
      continue
    }
    // Khoá và trả lại hàng đợi chỉ an toàn nếu chính các bong bóng đang gửi vừa bị từ chối.
    // Một mã máy chủ, cảnh báo trái nhau hoặc chỉ một phần bị từ chối đều không cho phép thử lại.
    if (tail.some(row => row.warn)) {
      const cause = tail[0].rejection
      if (!pending || sawId || !cause || (rejection && rejection !== cause) ||
          tail.some(row => row.id || row.rejection !== cause)) return unknown()
      if (!rejection) rejectedAt = Date.now()
      rejection = cause
      continue
    }
    if (rejection) return unknown()
    if (!pending && !direct) return unknown()
    if (ids.size !== count || !cleared) {
      receipt = ''
      continue
    }
    // Hai lần đọc liên tiếp cùng tập mã. Không cộng dồn ảnh từ các lần dựng lại khung chat.
    // TikTok không xếp các bong bóng ảnh theo mã tin và có thể đổi chỗ chúng (đo trên trang thật 16/12/2026), nên không xét thứ tự.
    const key = [...ids].sort().join(',')
    if (receipt) {
      if (receipt !== key) return unknown()
      vars.tiktokDmAnchor = view.anchor
      return { status: 'sent', sent: count }
    }
    receipt = key
  }
  // Đợi hết thời gian xác nhận, phòng trường hợp cảnh báo biến mất và TikTok mới trả mã tin.
  if (!signal.aborted && rejection && Date.now() - rejectedAt >= 1400) return { status: rejection, sent: 0 }
  return unknown()
}
