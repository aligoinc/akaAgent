// Đồng hồ tăng tốc cho bộ chạy workflow trong v716-fuzz.cjs (esbuild `inject`: mọi tham chiếu setTimeout / Date / performance trong gói
// bộ chạy trỏ về đây). Hẹn giờ chạy nhanh hơn SPEED lần, giờ đọc được trôi nhanh hơn SPEED lần, nên lượt lướt 20 phút chạy ~20/SPEED phút
// thật mà mọi khoảng nghỉ / hạn chờ của block giữ đúng tỉ lệ. Trang giả cũng chia setTimeout cho cùng SPEED.
const SPEED = Number(globalThis.__V716_SPEED || 1)
const realPerf = globalThis.performance
const RealDate = globalThis.Date
const p0 = realPerf.now()
const w0 = RealDate.now()
export function vnow() { return p0 + (realPerf.now() - p0) * SPEED }
export function wallNow() { return Math.round(w0 + (realPerf.now() - p0) * SPEED) }
export const performance = { now: vnow, get timeOrigin() { return realPerf.timeOrigin } }
class VDate extends RealDate {
  constructor(...args) { if (args.length === 0) super(wallNow()); else super(...args) }
  static now() { return wallNow() }
}
export { VDate as Date }
export function setTimeout(fn, ms, ...args) { return globalThis.setTimeout(fn, Math.max(0, Number(ms || 0)) / SPEED, ...args) }
export function clearTimeout(t) { return globalThis.clearTimeout(t) }
export function setInterval(fn, ms, ...args) { return globalThis.setInterval(fn, Math.max(1, Number(ms || 0) / SPEED), ...args) }
export function clearInterval(t) { return globalThis.clearInterval(t) }
