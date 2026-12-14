import { OldPhoneCache, type OldPhoneRequest } from '../../src/shared/oldPhoneCustomers'
const cache = new OldPhoneCache()
const small = new OldPhoneCache(4096)
let limitedId = ''
let waitingId = ''
const accounts = [11, 12, 13].map((id) => ({ id, name: 'Fixture ' + id }))
export const oldPhoneCustomers = (body: OldPhoneRequest) => {
  // Simulate an occupied cache for the first read, until the form cancels it.
  if (body.op === 'step') {
    waitingId ||= body.id
    if (body.id === waitingId) return Promise.resolve({ waiting: true as const })
  }
  if (body.op === 'step' && body.scope.from === '2025-11-01') limitedId = body.id
  return (body.id === limitedId ? small : cache).read('fake', body, async () => {
    if (body.op === 'campaigns')
      return {
        accounts,
        rows: [{ id: 1, name: 'Chăm sóc', kind: 'zalo_message_phone', status: 'đã xoá', accountId: 11, size: 20000 }],
        total: 1,
      }
    if (body.op !== 'step') throw new Error()
    // The UI smoke holds one step here so its Stop click always lands inside that step.
    while ((globalThis as { oldPhoneHoldStep?: number }).oldPhoneHoldStep === body.step)
      await new Promise((r) => setTimeout(r, 25))
    await new Promise((r) => setTimeout(r, 300))
    const rows = Array.from({ length: 5000 }, (_, i) => {
      const id = body.step * 5000 + i
      return {
        phone: '091' + String(id).padStart(7, '0'),
        name: 'An ' + id,
        lastAt: '2026-01-01T10:00:00Z',
        lastId: String(id + 1),
        count: 1,
        campaign: 'Chăm sóc',
        senderIds: [11, 12],
        tags: ['VIP'],
      }
    })
    if (body.id === limitedId) rows[1].name = 'a'.repeat(4096)
    return {
      rows,
      total: 1,
      customerCampaigns: 1,
      done: body.step === 3 ? 1 : 0,
      missing: 0,
      messages: 5000,
      cursor: body.step === 3 ? null : { next: body.step + 1 },
      accounts,
      asOf: '2026-12-14T01:00:00Z',
    }
  })
}
