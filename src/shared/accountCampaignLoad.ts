/**
 * Số chiến dịch của mỗi nick: hợp đồng dùng chung API Web, Web, iOS và Desktop (docs/tim-kiem-uu-tien/API_CONTRACT.md mục A2).
 * Bản gốc: akaAgentWebApp packages/control-api/src/accountCampaignLoad.ts. Desktop chép nguyên văn sang src/shared/accountCampaignLoad.ts
 * (sửa ở WebApp trước rồi chép lại). File này không import gì để chép được nguyên văn.
 *
 * DB: aka_agent_control_account_campaign_load (API Web) và aka_agent_desktop_account_campaign_load (Desktop), migration V806 / V807.
 */

export const ACCOUNT_CAMPAIGN_LOAD_MAX_ACCOUNTS = 500
export const ACCOUNT_CAMPAIGN_LOAD_MAX_CAMPAIGNS_PER_ACCOUNT = 5
export const ACCOUNT_CAMPAIGN_LOAD_MAX_PRIORITY_CAMPAIGNS = 2000

export type CampaignRunPriority = -1 | 0 | 1

export type AccountCampaignStatus = 'đang chạy' | 'chờ xử lý' | 'tạm dừng' | 'hoàn thành' | 'lỗi'

export interface AccountCampaignLoadAction {
  actionId: string
  /** Chiến dịch đang chạy + chờ xử lý (vai chính) của loại này. */
  active: number
  /** Trong số trên, chiến dịch không bật "Chạy cùng lúc". */
  activeExclusive: number
}

export interface AccountCampaignLoadCampaign {
  id: number
  name: string
  actionId: string
  status: AccountCampaignStatus
  schedule: string | null
  role: 'primary' | 'secondary'
  parallelRun: boolean
  runPriority: CampaignRunPriority
}

export interface AccountCampaignLoadAccount {
  accountId: number
  running: number
  waiting: number
  /** Tạm dừng hoặc lỗi. */
  paused: number
  /** Chiến dịch tuần / tháng đã xong kỳ này, còn kỳ sau. */
  betweenPeriods: number
  /** Chiến dịch đang chạy / chờ có nick này là tài khoản phụ. */
  secondary: number
  byAction: AccountCampaignLoadAction[]
  campaigns: AccountCampaignLoadCampaign[]
  campaignsTotal: number
}

export interface AccountCampaignLoadPriorityCampaign {
  id: number
  runPriority: CampaignRunPriority
}

export interface AccountCampaignLoad {
  version: number
  generatedAt: string
  runPriorityEnabled: boolean
  accounts: AccountCampaignLoadAccount[]
  priorityCampaigns: AccountCampaignLoadPriorityCampaign[]
}

export interface AccountCampaignLoadRequest {
  accountIds: number[]
  excludeCampaignId?: number | null
}

const STATUSES: readonly AccountCampaignStatus[] = ['đang chạy', 'chờ xử lý', 'tạm dừng', 'hoàn thành', 'lỗi']

class AccountCampaignLoadShapeError extends Error {
  constructor(path: string) {
    super(`account_campaign_load_invalid_shape: ${path}`)
    this.name = 'AccountCampaignLoadShapeError'
  }
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const positiveId = (value: unknown, path: string): number => {
  if (typeof value === 'number' && Number.isSafeInteger(value) && value > 0) return value
  if (typeof value === 'string' && /^[1-9][0-9]{0,15}$/.test(value)) {
    const parsed = Number(value)
    if (Number.isSafeInteger(parsed)) return parsed
  }
  throw new AccountCampaignLoadShapeError(path)
}

const count = (value: unknown, path: string): number => {
  if (typeof value === 'number' && Number.isSafeInteger(value) && value >= 0) return value
  throw new AccountCampaignLoadShapeError(path)
}

const text = (value: unknown, path: string): string => {
  if (typeof value === 'string') return value
  throw new AccountCampaignLoadShapeError(path)
}

const optionalTime = (value: unknown, path: string): string | null => {
  if (value === null || value === undefined) return null
  if (typeof value === 'string' && !Number.isNaN(Date.parse(value))) return value
  throw new AccountCampaignLoadShapeError(path)
}

export function parseRunPriority(value: unknown): CampaignRunPriority | null {
  if (value === -1 || value === 0 || value === 1) return value
  if (value === '-1' || value === '0' || value === '1') return Number(value) as CampaignRunPriority
  return null
}

const priority = (value: unknown, path: string): CampaignRunPriority => {
  if (value === null || value === undefined) return 0
  const parsed = parseRunPriority(value)
  if (parsed === null) throw new AccountCampaignLoadShapeError(path)
  return parsed
}

const list = (value: unknown, path: string): unknown[] => {
  if (Array.isArray(value)) return value
  throw new AccountCampaignLoadShapeError(path)
}

function parseCampaign(value: unknown, path: string): AccountCampaignLoadCampaign {
  if (!isRecord(value)) throw new AccountCampaignLoadShapeError(path)
  const status = text(value.status, `${path}.status`)
  if (!STATUSES.includes(status as AccountCampaignStatus)) throw new AccountCampaignLoadShapeError(`${path}.status`)
  const role = value.role
  if (role !== 'primary' && role !== 'secondary') throw new AccountCampaignLoadShapeError(`${path}.role`)
  return {
    id: positiveId(value.id, `${path}.id`),
    name: text(value.name ?? '', `${path}.name`),
    actionId: text(value.actionId, `${path}.actionId`),
    status: status as AccountCampaignStatus,
    schedule: optionalTime(value.schedule, `${path}.schedule`),
    role,
    parallelRun: value.parallelRun === true,
    runPriority: priority(value.runPriority, `${path}.runPriority`),
  }
}

function parseAccount(value: unknown, path: string): AccountCampaignLoadAccount {
  if (!isRecord(value)) throw new AccountCampaignLoadShapeError(path)
  return {
    accountId: positiveId(value.accountId, `${path}.accountId`),
    running: count(value.running, `${path}.running`),
    waiting: count(value.waiting, `${path}.waiting`),
    paused: count(value.paused, `${path}.paused`),
    betweenPeriods: count(value.betweenPeriods, `${path}.betweenPeriods`),
    secondary: count(value.secondary, `${path}.secondary`),
    byAction: list(value.byAction, `${path}.byAction`).map((item, index) => {
      const itemPath = `${path}.byAction[${index}]`
      if (!isRecord(item)) throw new AccountCampaignLoadShapeError(itemPath)
      const active = count(item.active, `${itemPath}.active`)
      const activeExclusive = count(item.activeExclusive, `${itemPath}.activeExclusive`)
      if (activeExclusive > active) throw new AccountCampaignLoadShapeError(`${itemPath}.activeExclusive`)
      return { actionId: text(item.actionId, `${itemPath}.actionId`), active, activeExclusive }
    }),
    campaigns: list(value.campaigns, `${path}.campaigns`).map((item, index) => parseCampaign(item, `${path}.campaigns[${index}]`)),
    campaignsTotal: count(value.campaignsTotal, `${path}.campaignsTotal`),
  }
}

/** Kiểm khuôn kết quả DB / API. Sai khuôn thì ném lỗi, không trả dữ liệu hỏng. */
export function parseAccountCampaignLoad(value: unknown): AccountCampaignLoad {
  if (!isRecord(value)) throw new AccountCampaignLoadShapeError('$')
  const version = count(value.version, '$.version')
  if (version < 1) throw new AccountCampaignLoadShapeError('$.version')
  const generatedAt = optionalTime(value.generatedAt, '$.generatedAt')
  if (!generatedAt) throw new AccountCampaignLoadShapeError('$.generatedAt')
  return {
    version,
    generatedAt,
    runPriorityEnabled: value.runPriorityEnabled === true,
    accounts: list(value.accounts, '$.accounts').map((item, index) => parseAccount(item, `$.accounts[${index}]`)),
    priorityCampaigns: list(value.priorityCampaigns ?? [], '$.priorityCampaigns').map((item, index) => {
      const itemPath = `$.priorityCampaigns[${index}]`
      if (!isRecord(item)) throw new AccountCampaignLoadShapeError(itemPath)
      return { id: positiveId(item.id, `${itemPath}.id`), runPriority: priority(item.runPriority, `${itemPath}.runPriority`) }
    }),
  }
}

/** Kiểm thân gửi của API / IPC. Trả null khi sai. */
export function parseAccountCampaignLoadRequest(value: unknown): AccountCampaignLoadRequest | null {
  if (!isRecord(value) || !Array.isArray(value.accountIds)) return null
  if (value.accountIds.length > ACCOUNT_CAMPAIGN_LOAD_MAX_ACCOUNTS) return null
  const accountIds: number[] = []
  for (const id of value.accountIds) {
    if (typeof id !== 'number' || !Number.isSafeInteger(id) || id <= 0) return null
    if (!accountIds.includes(id)) accountIds.push(id)
  }
  const exclude = value.excludeCampaignId
  if (exclude !== undefined && exclude !== null && (typeof exclude !== 'number' || !Number.isSafeInteger(exclude) || exclude <= 0)) return null
  return { accountIds: accountIds.sort((a, b) => a - b), excludeCampaignId: exclude ?? null }
}
