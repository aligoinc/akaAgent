// Đặt "hôm nay" của trang thử về 14/10/2026 (ngày dữ liệu mẫu của bài kiểm), vì #825 chặn lưu khi ngày kết thúc đã qua.
const RealDate = Date
const offset = RealDate.parse('2026-10-14T03:00:00Z') - RealDate.now()
class ShiftedDate extends RealDate {
  constructor(...args: unknown[]) {
    if (args.length === 0) super(RealDate.now() + offset)
    else super(...(args as [string]))
  }
  static now(): number { return RealDate.now() + offset }
}
;(globalThis as unknown as { Date: DateConstructor }).Date = ShiftedDate as unknown as DateConstructor
export {}
