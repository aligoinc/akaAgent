/**
 * Lỗi Zalo trả khi lấy link của group đích ("Thêm thành viên vào group" gửi link group, addMemberToGroup của zaloRuntimeService): đọc
 * group chứ chưa gửi gì cho người nào. Zalo trả mã 114 ở bước này khi tài khoản không ở trong group (mọi người còn lại đều hỏng), trùng
 * mã với người nhận sai, nên phải biết lỗi ở bước nào.
 *
 * Dấu gắn lên chính đối tượng lỗi (thuộc tính symbol, không liệt kê) nên câu, mã và lớp lỗi giữ nguyên: bộ chạy cũ đọc lỗi như trước;
 * cổng engine v2 của Desktop (engineAdapters/desktopZaloPort.ts) đọc dấu để báo tín hiệu riêng.
 */
const ZALO_GROUP_LINK = Symbol.for('aka-agent.zalo.groupLink')

export async function zaloGroupLinkCall<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn()
  } catch (error) {
    if (error !== null && typeof error === 'object') {
      try {
        Object.defineProperty(error, ZALO_GROUP_LINK, { value: true, enumerable: false, configurable: true })
      } catch {
        // Đối tượng lỗi bị khoá: giữ nguyên lỗi, cổng xếp như lỗi thường.
      }
    }
    throw error
  }
}

export function isZaloGroupLinkError(error: unknown): boolean {
  return error !== null && typeof error === 'object' && (error as Record<symbol, unknown>)[ZALO_GROUP_LINK] === true
}
