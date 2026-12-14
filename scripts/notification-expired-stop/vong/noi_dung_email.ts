/**
 * Kiểm nội dung email thông báo bằng đúng mã dựng thư của API (akaAgentWebApp: NotificationWorker.buildEmail + renderEmail +
 * NotificationLinkSigner). Không gửi thư, không chạm DB. Mỗi seed sinh vài trăm thư đủ loại tin, đủ dạng mục (ô số, bảng,
 * dòng, ghi chú), cố tình có chữ xấu (thẻ HTML, dấu nháy, &, emoji, chữ rất dài, mục rỗng, địa chỉ viết hoa / có khoảng trắng).
 *
 *   cd <akaAgentWebApp> && npx tsx --tsconfig apps/api/tsconfig.json <akaAgent>/scripts/notification-expired-stop/vong/noi_dung_email.ts <seed>...
 *
 * Đúng = thư tới đúng địa chỉ; tiêu đề giữ nguyên; header List-Unsubscribe + List-Unsubscribe-Post (one-click); link "Từ chối
 * nhận email thông báo" có ở bản HTML và bản chữ, mã link giải ra đúng nhân viên / tổ chức / địa chỉ (chữ thường, bỏ khoảng
 * trắng) / loại tin (chỉ loại tắt riêng được) / mã thông báo; câu "Bạn nhận email này vì địa chỉ …"; nút mở đúng loại; chữ của
 * khách luôn được thoát HTML; không có "undefined" / "NaN" / "[object Object]"; thư có lang="vi" và utf-8.
 */
import { pathToFileURL } from 'node:url'
import { resolve } from 'node:path'

const WEBAPP = process.env.WEBAPP_REPO ?? process.cwd()
const mod = (p: string) => import(pathToFileURL(resolve(WEBAPP, 'apps/api/src/modules/notifications', p)).href)

function rng(seed: number) {
  let s = seed >>> 0 || 1
  return () => { s ^= s << 13; s >>>= 0; s ^= s >> 17; s ^= s << 5; s >>>= 0; return s / 4294967296 }
}

const XAU = ['<script>alert(1)</script>', '"Báo giá" & <b>khuyến mãi</b>', "Nhà O'Brien", 'Tết 🎉 2027', 'a'.repeat(2000),
  '   ', '', 'Chiến dịch  hai  dấu cách ', '0912 345 678', '${name} {{ten}} %s', 'Line1\nLine2', '&amp;&lt;', 'Đặng Thị Hồng Nhung']

async function main() {
  const { NotificationWorker } = await mod('notifications.worker.ts')
  const { NotificationLinkSigner, NOTIFICATION_UNSUBSCRIBABLE_TYPES } = await mod('notifications.links.ts')
  const { EMAIL_OPT_OUT_LABEL } = await mod('notifications.render.ts')
  const secret = 'k'.repeat(40)
  const links = new NotificationLinkSigner(secret)
  const base = 'https://agent.akabiz.net'
  const worker = new NotificationWorker({ rpc: {} as never, links, publicBaseUrl: base + '/' })
  const seeds = process.argv.slice(2).map(Number)
  let total = 0
  const errors: string[] = []
  for (const seed of seeds.length ? seeds : [1]) {
    const r = rng(seed)
    const pick = <T>(a: readonly T[]) => a[Math.floor(r() * a.length)]
    const text = () => (r() < 0.35 ? pick(XAU) : `Nội dung ${Math.floor(r() * 1e6)}`)
    const types = ['report.morning', 'report.scheduled', 'campaign.status_changed', 'account.status_changed', 'data_group.membership_changed',
      'assistant.proactive', 'assistant.result', 'system.test', 'system.verify_email', 'package.expiring']
    for (let i = 0; i < 300; i++) {
      total++
      const eventType = pick(types)
      const id = 1000 + i
      const staffId = 50 + Math.floor(r() * 1000)
      const organizationId = 7 + Math.floor(r() * 1000)
      const rawAddr = pick(['nv@akabiz.vn', 'NV.Hoa@Gmail.com', '  khach@cty.vn ', 'a.b+c@x.vn'])
      const entityKey = eventType === 'assistant.result' ? pick(['assistant:42', 'assistant_schedule:9'])
        : eventType === 'campaign.status_changed' ? 'campaign:77' : `${eventType}:1`
      const sections = Array.from({ length: Math.floor(r() * 4) }, () => {
        const kind = r()
        const rows = Array.from({ length: Math.floor(r() * 6) }, () => ({ label: text(), value: text(), tone: pick(['ok', 'bad', 'warn', undefined]) }))
        return kind < 0.25 ? { title: text(), display: 'tiles', rows }
          : kind < 0.5 ? { title: text(), table: { columns: [text(), text()], rows: [[text(), text()], ['Tổng', text()]] } }
            : kind < 0.75 ? { title: text(), rows, note: r() < 0.5 ? text() : undefined }
              : { title: text(), note: text() }
      })
      const subject = r() < 0.05 ? null : `[akaBiz] ${text()}`.slice(0, 300)
      const item = {
        id: i + 1, leaseToken: 'x', channel: 'email', provider: 'smtp', destination: rawAddr, attempt: 0, maxAttempts: 4,
        notification: { id, eventType, severity: 'info', staffId, organizationId, entityKey, occurredAt: new Date().toISOString(),
          appTitle: text(), appBody: text(), emailSubject: subject, templateVersion: 1,
          contentSnapshot: r() < 0.05 ? null : { kind: 'report', headline: text() || 'akaBiz', sections },
          payload: eventType === 'system.verify_email' ? { email: rawAddr } : {} }
      }
      const tag = `seed ${seed} thư #${i} (${eventType})`
      let m: { to: string; subject: string; html: string; text: string; headers?: Record<string, string> }
      try {
        m = worker.buildEmail(item)
      } catch (e) {
        errors.push(`${tag}: buildEmail ném lỗi ${(e as Error).message}`); continue
      }
      const bad = (cond: boolean, msg: string) => { if (cond) errors.push(`${tag}: ${msg}`) }
      bad(m.to !== rawAddr, `gửi tới ${JSON.stringify(m.to)} thay vì ${JSON.stringify(rawAddr)}`)
      bad(m.subject !== (subject ?? '[akaBiz] Thông báo'), `tiêu đề đổi: ${m.subject.slice(0, 60)}`)
      const lu = m.headers?.['List-Unsubscribe'] ?? ''
      bad(m.headers?.['List-Unsubscribe-Post'] !== 'List-Unsubscribe=One-Click', 'thiếu List-Unsubscribe-Post one-click')
      const url = /^<(.+)>$/.exec(lu)?.[1] ?? ''
      bad(!url.startsWith(`${base}/api/aka-agent/notifications/email-opt-out?token=`), `List-Unsubscribe sai: ${lu.slice(0, 80)}`)
      const token = decodeURIComponent(url.split('token=')[1] ?? '')
      const p = links.verify(token, 'optout')
      const recipient = rawAddr.trim().toLowerCase()
      bad(!p, 'mã link từ chối không giải được')
      if (p) {
        bad(p.s !== staffId || p.o !== organizationId, 'mã link từ chối sai nhân viên / tổ chức')
        bad(p.e !== recipient, `mã link từ chối mang địa chỉ ${p.e}, cần ${recipient}`)
        bad((p.t ?? null) !== (NOTIFICATION_UNSUBSCRIBABLE_TYPES.has(eventType) ? eventType : null), `mã link mang loại ${p.t}`)
        bad(p.n !== id, 'mã link không mang mã thông báo')
        bad(p.x * 1000 - Date.now() < 360 * 86400_000, 'link từ chối hạn dưới 360 ngày')
      }
      const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
      bad(!m.html.includes(`href="${esc(url)}"`) || !m.html.includes(esc(EMAIL_OPT_OUT_LABEL)), 'HTML thiếu link "Từ chối nhận email thông báo"')
      bad(!m.text.includes(`${EMAIL_OPT_OUT_LABEL}: ${url}`), 'bản chữ thiếu link từ chối')
      bad(!m.html.includes(esc(`Bạn nhận email này vì địa chỉ ${recipient} được đặt nhận thông báo akaBiz.`)), 'thiếu câu "Bạn nhận email này vì…"')
      bad(/<script|<b>khuyến/i.test(m.html), 'chữ của khách lọt vào HTML không thoát')
      // Bỏ link trước khi soát: mã ký base64url trong link có thể ngẫu nhiên chứa chuỗi "NaN" (lỗi giả của bộ kiểm ở vòng 1).
      const noLink = (m.html + m.text + m.subject).replace(/https?:\/\/[^\s"<>]+/g, '')
      bad(/undefined|NaN|\[object Object\]/.test(noLink), 'có undefined / NaN / [object Object]')
      bad(!m.html.startsWith('<!doctype html><html lang="vi"><head><meta charset="utf-8">'), 'thiếu lang="vi" / utf-8')
      const want = eventType === 'system.verify_email' ? 'Xác nhận email'
        : eventType === 'assistant.result' ? (entityKey.startsWith('assistant_schedule') ? 'Mở Hẹn lịch aka' : 'Mở Trợ lý aka')
          : eventType === 'assistant.proactive' ? null : 'Mở trong akaBiz'
      if (want) bad(!m.text.includes(`${want}: ${base}/api/aka-agent/notifications/`), `thiếu nút "${want}"`)
      if (eventType === 'system.verify_email') bad(!m.text.includes('Không phải bạn thêm địa chỉ này?'), 'thư xác nhận thiếu câu "Không phải bạn…"')
    }
  }
  // Thiếu khoá ký link: thư vẫn dựng được nhưng KHÔNG có link từ chối (hành vi đã chốt 24/11/2026) — ghi để biết.
  const noKey = new NotificationWorker({ rpc: {} as never, links: null, publicBaseUrl: base })
  const m0 = noKey.buildEmail({ id: 1, leaseToken: 'x', channel: 'email', provider: 'smtp', destination: 'a@x.vn', attempt: 0, maxAttempts: 4,
    notification: { id: 1, eventType: 'report.morning', severity: 'info', staffId: 1, organizationId: 1, entityKey: 'morning:1', occurredAt: '',
      appTitle: 't', appBody: 'b', emailSubject: '[akaBiz] t', templateVersion: 1, contentSnapshot: null, payload: {} } })
  console.log(`thiếu NOTIFICATION_LINK_SECRET: header từ chối ${m0.headers && Object.keys(m0.headers).length ? 'CÓ' : 'không có'}, link trong thư ${m0.html.includes(EMAIL_OPT_OUT_LABEL) ? 'CÓ' : 'không có'}`)
  console.log(`nội dung email: ${total} thư, ${errors.length} lỗi`)
  for (const e of errors.slice(0, 30)) console.log('  LỖI', e)
  process.exit(errors.length ? 1 : 0)
}

main().catch(e => { console.error(e); process.exit(2) })
