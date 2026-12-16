/**
 * Bài kiểm form cũ chờ câu lỗi trong hộp báo (`showAlert`). Từ đợt 4 (docs/UI_UX_SPEED_PLAN.md) form báo lỗi khi lưu
 * bằng thanh "Còn N chỗ cần sửa" và dòng đỏ trong từng mục; hàm này chép các câu đó vào danh sách báo của bài kiểm,
 * mỗi lần bấm Lưu một lần (thanh mới hoặc `data-revision` đổi).
 */
export function mirrorFormIssuesAsAlerts(push: (message: string) => void): void {
  let lastBar: Element | null = null
  let lastRevision = ''
  const read = () => {
    const bar = document.querySelector<HTMLElement>('.campaign-form-issue-bar')
    if (!bar) { lastBar = null; return }
    const revision = bar.dataset.revision || ''
    if (bar === lastBar && revision === lastRevision) return
    lastBar = bar
    lastRevision = revision
    for (const message of (bar.getAttribute('title') || '').split('\n')) if (message.trim()) push(message)
  }
  new MutationObserver(read).observe(document.documentElement, { subtree: true, childList: true, attributes: true, attributeFilter: ['data-revision', 'title'] })
}
