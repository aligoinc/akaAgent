import type { AutoProxy } from '../../../../shared/types'
import { matchesSearchWords } from '../../../../shared/rangeSelection'

/** Nhãn hiện cạnh proxy do đồng nghiệp thêm; cũng là chữ tìm được cho "người thêm". */
export const COLLEAGUE_PROXY_LABEL = 'đồng nghiệp thêm'

/** Proxy dùng chung trong tổ chức (V511): proxy do người khác thêm. Thiếu mã nhân viên thì coi như của mình. */
export function isColleagueProxy(proxy: AutoProxy | null | undefined, currentStaffId: number | undefined): boolean {
  return !!proxy && proxy.staffId !== undefined && currentStaffId !== undefined && proxy.staffId !== currentStaffId
}

/**
 * Tìm proxy theo tên, địa chỉ, cổng, `host:port`, `protocol://host:port`, nhãn đồng nghiệp, ghi chú (bỏ dấu, nhiều từ).
 * Không bao giờ tìm theo tên đăng nhập hay mật khẩu proxy. Desktop chưa nhận tên người thêm từ DB nên "người thêm"
 * chỉ phân biệt được proxy của đồng nghiệp.
 */
export function proxyMatchesSearch(proxy: AutoProxy, query: string, addedByColleague = false): boolean {
  return matchesSearchWords(query, proxy.name, proxy.host, proxy.port, `${proxy.host}:${proxy.port}`,
    `${proxy.protocol}://${proxy.host}:${proxy.port}`, addedByColleague ? COLLEAGUE_PROXY_LABEL : null,
    proxy.note)
}
