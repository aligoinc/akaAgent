/**
 * Bộ nhớ đệm nhỏ cho các trang Data / Kết quả vừa xem (chỉ trong RAM, mất khi đăng xuất hay tắt app).
 *
 * Cách dùng ở `campaignStore`: mở lại trang đã xem thì hiện ngay bản đang giữ rồi vẫn đọc lại bản mới, nên số liệu không bị cũ hơn
 * trước. Riêng trang vừa nạp trước lúc rê chuột (`freshMs`) thì không đọc lại lần nữa.
 */
import { monotonicNow } from '../../../shared/monotonicNow'

/** `at` là mốc đồng hồ đơn điệu (monotonicNow), chỉ để so khoảng thời gian. */
export interface PageCacheEntry<T> { value: T; at: number }

export class PageCache<T> {
  private readonly entries = new Map<string, PageCacheEntry<T>>()
  constructor(private readonly limit: number) {}

  get(key: string): PageCacheEntry<T> | undefined {
    const entry = this.entries.get(key)
    if (!entry) return undefined
    // Vừa dùng thì đưa về cuối để bị bỏ sau cùng.
    this.entries.delete(key)
    this.entries.set(key, entry)
    return entry
  }

  set(key: string, value: T): void {
    this.entries.delete(key)
    this.entries.set(key, { value, at: monotonicNow() })
    while (this.entries.size > this.limit) {
      const oldest = this.entries.keys().next().value
      if (oldest === undefined) break
      this.entries.delete(oldest)
    }
  }

  /** Data của chiến dịch vừa bị sửa (thêm, tạm dừng, xoá): bỏ mọi trang đang giữ của chiến dịch đó. */
  drop(prefix: string): void {
    for (const key of [...this.entries.keys()]) if (key.startsWith(prefix)) this.entries.delete(key)
  }

  clear(): void { this.entries.clear() }
  get size(): number { return this.entries.size }
}

/** Khoá ổn định của một câu hỏi trang: thứ tự trường không ảnh hưởng, trường trống bị bỏ. */
export function pageCacheKey(campaignId: number, query: object): string {
  const parts = Object.entries(query)
    .filter(([name, value]) => name !== 'campaignId' && value !== undefined && value !== null && value !== '')
    .sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0))
  return `${campaignId}:${JSON.stringify(parts)}`
}
