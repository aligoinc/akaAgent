/**
 * Bot sự kiện TikTok trên Desktop: nối TiktokEventBotRuntime với DB (RPC theo phiên), cửa sổ ẩn của tài khoản và block trả lời.
 * Chỉ chạy khi phiên đăng nhập có tổ chức bật TikTok (`tiktokEnabled`); DB kiểm lại công tắc Bot sự kiện ở mọi RPC.
 */
import { randomUUID } from 'crypto'
import { session } from 'electron'
import { getCurrentUser } from '../../data/currentUser'
import { getBlockByName } from '../../data/repositories/blockRepository'
import { getDatabaseRuntimeClock } from '../../data/repositories/runtimeClockRepository'
import { getAccount } from '../../data/repositories/accountRepository'
import { createTiktokEventBotRepository, isTiktokEventBotRpcMissing } from '../../data/repositories/tiktokEventBotRepository'
import { renderEventBotMessage } from '../../../../packages/campaign-engine/src/eventBot/index'
import { monotonicNow } from '../../../shared/monotonicNow'
import type { ProxyRuntimeService } from '../proxyRuntimeService'
import { ElectronTiktokCommentSession, TIKTOK_REPLY_BLOCK } from './tiktokCommentSession'
import { TiktokEventBotRuntime } from './tiktokEventBotRuntime'

const BLOCK_TTL_MS = 10 * 60_000

export interface DesktopTiktokEventBot {
  runtime: TiktokEventBotRuntime
  /** Đăng nhập / đổi quyền: bật hoặc tắt theo phiên hiện tại. */
  sync(): void
  stop(): void
}

export function createDesktopTiktokEventBot(options: {
  proxyRuntime: Pick<ProxyRuntimeService, 'prepareAccountSession' | 'getAccountPartition'>
  canStartWork: () => boolean
}): DesktopTiktokEventBot {
  const repository = createTiktokEventBotRepository()
  const lastWarnAt = new Map<string, number>()
  let block: { at: number; code: string } | null = null
  let businessNow: Date | undefined
  const replyCode = async (): Promise<string> => {
    if (block && monotonicNow() - block.at < BLOCK_TTL_MS) return block.code
    const row = await getBlockByName(TIKTOK_REPLY_BLOCK)
    if (!row?.code) throw new Error(`Không đọc được block ${TIKTOK_REPLY_BLOCK}`)
    block = { at: monotonicNow(), code: row.code }
    return row.code
  }
  const active = (): boolean => getCurrentUser()?.tiktokEnabled === true

  const runtime = new TiktokEventBotRuntime({
    active,
    canStartWork: options.canStartWork,
    mono: monotonicNow,
    random: Math.random,
    sync: async () => {
      // Giờ nghiệp vụ cho biến ngày trong mẫu (#{DATE}…): đọc theo bộ đệm 10 phút của bộ lập lịch.
      businessNow = await getDatabaseRuntimeClock().then(clock => new Date(clock.dbNow)).catch(() => undefined)
      return repository.sync()
    },
    comments: (accountId, self, comments) => repository.comments(accountId, self, comments),
    claim: (runnerId, accountIds, limit) => repository.claim(runnerId, accountIds, limit),
    report: (jobId, claimToken, result) => repository.report(jobId, claimToken, result),
    isHeld: async accountId => {
      const cookies = await session.fromPartition(options.proxyRuntime.getAccountPartition(accountId)).cookies.get({ domain: 'tiktok.com' })
      return cookies.some(cookie => cookie.name === 'sessionid' && cookie.value !== '')
    },
    createSession: accountId => new ElectronTiktokCommentSession({
      partition: options.proxyRuntime.getAccountPartition(accountId),
      prepare: async () => {
        const account = await getAccount(accountId)
        if (!account) throw new Error('Không đọc được tài khoản')
        await options.proxyRuntime.prepareAccountSession(account, { reuseApplied: true })
      },
      replyCode
    }),
    render: (template, job) => renderEventBotMessage(template, { name: job.recipientName }, businessNow),
    isRpcMissing: isTiktokEventBotRpcMissing,
    runnerId: `desktop:${randomUUID()}`,
    warn: (kind, detail) => {
      if (kind === 'scan_failed' || kind === 'tick_failed') block = null
      const key = `${kind}:${String(detail?.accountId ?? '')}`
      if (monotonicNow() - (lastWarnAt.get(key) ?? -Infinity) < 60_000) return
      lastWarnAt.set(key, monotonicNow())
      console.warn('[TiktokEventBot]', kind, detail ?? {})
    },
    info: (kind, detail) => console.info('[TiktokEventBot]', kind, detail ?? {})
  })

  return {
    runtime,
    sync() {
      if (active()) {
        runtime.start()
        runtime.reload()
      } else runtime.stop()
    },
    stop() { runtime.stop() }
  }
}
