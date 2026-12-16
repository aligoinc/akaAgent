import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { ArrowLeft, Check, FileSpreadsheet, FolderOpen, History, Plus, Sparkles, Trash2, Users, X } from 'lucide-react'
import type { AutoAccount, CampaignConfig, CampaignInputData, CampaignMediaInput } from '../../../../shared/types'
import { splitContentVariants, serializeContentVariants } from '../../../../shared/contentSpin'
import { formatScheduleVietnam } from '../../../../shared/campaignScheduleAi'
import { getDailyTimeSlotMinutes } from '../../../../shared/campaignTimeSlots'
import { parseQuickPaste, type QuickPasteResult } from '../../../../shared/quickPaste'
import type { CampaignImportPlatform } from '../../../../shared/types'
import type { FacebookRestBrowseSettings } from '../../../../shared/facebookRestBrowse'
import type { CampaignFormIssue } from './CampaignFormIssues'
import { CampaignContentObserver, type CampaignContentStore } from './useCampaignContentFormData'
import './campaignQuickView.css'

/** Năm loại của Tạo nhanh (docs/UI_UX_SPEED_PLAN.md mục D.1). Loại khác mở form đầy đủ. */
export const QUICK_KINDS = [
  'zalo_message_phone',
  'zalo_message_group_member',
  'facebook_group_post',
  'zalo_message_friend',
  'facebook_comment_seeding'
] as const
export type QuickKind = typeof QUICK_KINDS[number]
export const isQuickKind = (actionId: string | null | undefined): actionId is QuickKind =>
  (QUICK_KINDS as readonly string[]).includes(String(actionId || ''))

export interface QuickLimit { dailyLimit: number; rateLimitCount: number; rateLimitMinutes: number }

/** Các ô của form chiến dịch mà Tạo nhanh đọc / ghi (cùng tên với form đầy đủ, lưu bằng đúng đường lưu của form). */
export interface QuickForm {
  name: string
  actionId: string
  accountIds: number[]
  content: string
  commentContent: string
  images: CampaignMediaInput[]
  commentImages: CampaignMediaInput[]
  formattedContentEnabled: boolean
  sleepBetweenActions: number
  schedule: string
  useDailyStopTime: boolean
  dailyStopTime: string
  scheduleType: 'daily' | 'weekly' | 'monthly'
  enableMessage: boolean
  enableAddFriend: boolean
  friendRequestMessage: string
  enableZaloAlias: boolean
  enableZaloTag: boolean
  recentDeliveryCooldownEnabled: boolean
  recentDeliveryCooldownDays: number
  recentDeliveryCooldownAllAccounts: boolean
  shuffleGroupList: boolean
  autoJoinGroupAfterPost: boolean
  enableComment: boolean
  enableGroupPostShareToJoinedGroups: boolean
  skipPostIfGroupRequiresApproval: boolean
  leaveGroupOnPendingApproval: boolean
  enablePostBump: boolean
  facebookRestBrowse: FacebookRestBrowseSettings
  enablePostLike: boolean
  commentOnlyLatestPost: boolean
  isFindPostByKeywords: boolean
  postKeywords: string
  isFindPostByContentAI: boolean
  postsPerTarget: number
  commentPostSort: string
  zaloMessageSendMode: string
  zaloFriendTargetMode: string
  runAsPage: boolean
  repeatAfterCompletionEnabled: boolean
  dataTargetSourceMode: string
}

export type QuickExtraKey =
  | 'format' | 'zaloTag' | 'alias' | 'weekly' | 'page' | 'postBump' | 'friendTarget' | 'shareMode'
  | 'aiPostFilter' | 'repeat' | 'groupPostComment' | 'skipApproval' | 'leavePending' | 'cooldown' | 'moreAccounts'
export type QuickPickKey = 'dataGroup' | 'excel' | 'history' | 'groups' | 'groupMembers' | 'friends'
type ContentTarget = 'content' | 'commentContent'

export interface CampaignQuickViewBridge {
  form: QuickForm
  patch: (values: Partial<QuickForm>) => void
  contentStore: CampaignContentStore
  kinds: Array<{ id: QuickKind; name: string }>
  onKindChange: (actionId: string) => void
  accounts: AutoAccount[]
  /** Số lần đã làm hôm nay của thao tác chính (null = chưa đọc được). */
  accountTodayCount: (accountId: number) => number | null
  toggleAccount: (accountId: number, checked: boolean) => void
  singleAccountOnly: boolean
  details: Partial<CampaignInputData>[]
  setDetails: (update: (previous: Partial<CampaignInputData>[]) => Partial<CampaignInputData>[]) => void
  dataGroupSnapshots: Array<{ groupId: number; groupName: string }>
  removeDataGroupSnapshot: (groupId: number) => void
  pasteText: string
  setPasteText: (value: string) => void
  importPlatform: CampaignImportPlatform
  pick: Partial<Record<QuickPickKey, () => void>>
  openTemplatePicker: (target: ContentTarget) => void
  aiWrite: (target: ContentTarget) => void
  renderImages: (target: 'post' | 'comment') => ReactNode
  renderFormattedEditor: () => ReactNode
  renderExtra: (key: QuickExtraKey) => ReactNode
  limitCodes: string[]
  limitLabel: (code: string) => string
  getLimit: (code: string) => QuickLimit
  setLimit: (code: string, key: keyof QuickLimit, value: number) => void
  canUseCooldown: boolean
  showCooldownAllAccounts: boolean
  issues: CampaignFormIssue[]
  issueTitle: (section: string) => string
  saving: boolean
  renderSaveControls: (label: string, onSave: () => Promise<void>) => ReactNode
  save: () => Promise<void>
  saveDraft: () => void
  openFull: () => void
  close: () => void
  draftSavedAt: string | null
}

interface KindText {
  who: string
  unit: string
  verb: string
  noun: string
  msgTitle: string
  contentTarget: ContentTarget
  mediaTarget: 'post' | 'comment'
  paste: boolean
  bad: string
  emptyHint: string
  stopDefault: boolean
  nameToken: boolean
}

const KIND_TEXT: Record<QuickKind, KindText> = {
  zalo_message_phone: {
    who: 'Gửi cho ai', unit: 'khách', verb: 'Gửi cho', noun: 'tin', msgTitle: 'Nội dung tin nhắn',
    contentTarget: 'content', mediaTarget: 'post', paste: true, bad: 'dòng không có số điện thoại',
    emptyHint: 'Chưa có khách nào dùng được. Dán số điện thoại, mỗi dòng một người, có thể kèm tên.',
    stopDefault: true, nameToken: true
  },
  zalo_message_group_member: {
    who: 'Nhắn thành viên nhóm Zalo nào', unit: 'thành viên', verb: 'Gửi cho', noun: 'tin', msgTitle: 'Nội dung tin nhắn',
    contentTarget: 'content', mediaTarget: 'post', paste: false, bad: '',
    emptyHint: 'Chưa chọn nhóm nào. Bấm "Chọn nhóm" để lấy thành viên nhóm Zalo.',
    stopDefault: true, nameToken: true
  },
  facebook_group_post: {
    who: 'Đăng vào nhóm nào', unit: 'nhóm', verb: 'Đăng vào', noun: 'bài', msgTitle: 'Nội dung bài đăng',
    contentTarget: 'content', mediaTarget: 'post', paste: true, bad: 'dòng không có link nhóm',
    emptyHint: 'Chưa có nhóm nào dùng được. Dán link nhóm, mỗi dòng một nhóm.',
    stopDefault: false, nameToken: false
  },
  zalo_message_friend: {
    who: 'Gửi cho bạn bè nào', unit: 'bạn', verb: 'Gửi cho', noun: 'tin', msgTitle: 'Nội dung tin nhắn',
    contentTarget: 'content', mediaTarget: 'post', paste: false, bad: '',
    emptyHint: 'Chưa chọn bạn nào. Bấm "Chọn bạn bè" hoặc đổi sang gửi cho tất cả bạn bè.',
    stopDefault: true, nameToken: true
  },
  facebook_comment_seeding: {
    who: 'Comment vào bài trong nhóm nào', unit: 'nhóm', verb: 'Comment vào', noun: 'comment', msgTitle: 'Nội dung comment',
    contentTarget: 'commentContent', mediaTarget: 'comment', paste: true, bad: 'dòng không có link nhóm',
    emptyHint: 'Chưa có nhóm nào dùng được. Dán link nhóm, mỗi dòng một nhóm.',
    stopDefault: false, nameToken: false
  }
}

const KIND_LABEL: Record<QuickKind, string> = {
  zalo_message_phone: 'Zalo: nhắn theo SĐT',
  zalo_message_group_member: 'Zalo: nhắn thành viên nhóm',
  facebook_group_post: 'Facebook: đăng nhóm',
  zalo_message_friend: 'Zalo: nhắn bạn bè',
  facebook_comment_seeding: 'Facebook: comment vào bài'
}

interface ExtraItem { key: QuickExtraKey; label: string; desc: string; on: (form: QuickForm) => boolean; toggle: (on: boolean) => Partial<QuickForm> | null }

const EXTRAS: Record<QuickKind, ExtraItem[]> = {
  zalo_message_phone: [
    { key: 'format', label: 'Định dạng chữ', desc: 'In đậm, in nghiêng, xuống dòng giữ nguyên khi gửi', on: f => f.formattedContentEnabled, toggle: on => ({ formattedContentEnabled: on }) },
    { key: 'moreAccounts', label: 'Thêm tài khoản', desc: 'Chia danh sách đều cho nhiều tài khoản', on: f => f.accountIds.length > 1, toggle: () => null },
    { key: 'zaloTag', label: 'Gắn tag Zalo', desc: 'Gắn tag cho người đã nhận tin', on: f => f.enableZaloTag, toggle: on => ({ enableZaloTag: on }) }
  ],
  zalo_message_group_member: [
    { key: 'alias', label: 'Đổi tên gợi nhớ', desc: 'Đặt tên gợi nhớ cho người nhận trên Zalo của anh/chị', on: f => f.enableZaloAlias, toggle: on => ({ enableZaloAlias: on }) },
    { key: 'zaloTag', label: 'Gắn tag Zalo', desc: 'Gắn tag cho người đã nhận tin', on: f => f.enableZaloTag, toggle: on => ({ enableZaloTag: on }) },
    { key: 'format', label: 'Định dạng chữ', desc: 'In đậm, in nghiêng, xuống dòng giữ nguyên khi gửi', on: f => f.formattedContentEnabled, toggle: on => ({ formattedContentEnabled: on }) }
  ],
  facebook_group_post: [
    { key: 'weekly', label: 'Lịch hằng tuần', desc: 'Chỉ chạy vào các ngày đã chọn trong tuần', on: f => f.scheduleType === 'weekly', toggle: on => ({ scheduleType: on ? 'weekly' : 'daily' }) },
    { key: 'format', label: 'Định dạng chữ', desc: 'In đậm, in nghiêng, xuống dòng giữ nguyên khi gửi', on: f => f.formattedContentEnabled, toggle: on => ({ formattedContentEnabled: on }) },
    { key: 'skipApproval', label: 'Bỏ qua nhóm cần duyệt', desc: 'Không đăng vào nhóm bắt duyệt bài', on: f => f.skipPostIfGroupRequiresApproval, toggle: on => ({ skipPostIfGroupRequiresApproval: on }) },
    { key: 'leavePending', label: 'Rời nhóm khi bài chờ duyệt', desc: 'Rời nhóm nếu bài phải chờ duyệt', on: f => f.leaveGroupOnPendingApproval, toggle: on => ({ leaveGroupOnPendingApproval: on }) },
    { key: 'page', label: 'Đăng bằng Page', desc: 'Đăng dưới tên Page thay cho trang cá nhân', on: f => f.runAsPage, toggle: on => on ? null : ({ runAsPage: false }) },
    { key: 'postBump', label: 'Up lại bài', desc: 'Comment lại vào bài sau một khoảng thời gian', on: f => f.enablePostBump, toggle: on => ({ enablePostBump: on }) }
  ],
  zalo_message_friend: [
    { key: 'cooldown', label: 'Không gửi lại người đã nhận', desc: 'Bỏ người đã nhận tin trong số ngày này', on: f => f.recentDeliveryCooldownEnabled, toggle: on => ({ recentDeliveryCooldownEnabled: on }) },
    { key: 'shareMode', label: 'Gửi dạng chia sẻ', desc: 'Gửi một lượt cho nhiều bạn, nhanh hơn, không chèn được tên', on: f => f.zaloMessageSendMode === 'share', toggle: () => null },
    { key: 'format', label: 'Định dạng chữ', desc: 'In đậm, in nghiêng, xuống dòng giữ nguyên khi gửi', on: f => f.formattedContentEnabled, toggle: on => ({ formattedContentEnabled: on }) }
  ],
  facebook_comment_seeding: [
    { key: 'aiPostFilter', label: 'AI chọn bài theo ý nghĩa', desc: 'AI đọc bài, chỉ comment bài khớp mô tả', on: f => f.isFindPostByContentAI, toggle: on => ({ isFindPostByContentAI: on }) },
    { key: 'page', label: 'Comment bằng Page', desc: 'Comment dưới tên Page thay cho trang cá nhân', on: f => f.runAsPage, toggle: on => on ? null : ({ runAsPage: false }) },
    { key: 'weekly', label: 'Lịch hằng tuần', desc: 'Chỉ chạy vào các ngày đã chọn trong tuần', on: f => f.scheduleType === 'weekly', toggle: on => ({ scheduleType: on ? 'weekly' : 'daily' }) },
    { key: 'repeat', label: 'Lặp lại sau khi chạy xong', desc: 'Chạy lại danh sách sau một khoảng thời gian', on: f => f.repeatAfterCompletionEnabled, toggle: on => on ? null : ({ repeatAfterCompletionEnabled: false }) }
  ]
}

const DEFAULT_LIMIT: QuickLimit = { dailyLimit: 30, rateLimitCount: 9, rateLimitMinutes: 65 }
const DEFAULT_GAP_SECONDS = 30
const PREVIOUS_CACHE = new Map<string, { config: CampaignConfig; name: string; createdAt: string } | null>()

const pad = (value: number) => String(value).padStart(2, '0')
const shortDate = (iso: string | undefined | null): string => {
  const text = iso ? formatScheduleVietnam(new Date(iso)) : ''
  return text ? `${text.slice(8, 10)}/${text.slice(5, 7)}` : ''
}
const timeOf = (schedule: string): string => schedule.slice(11, 16)
const tomorrowAt = (hour: number): string => {
  const now = formatScheduleVietnam(new Date())
  const base = new Date(`${now.slice(0, 10)}T00:00:00+07:00`)
  const next = formatScheduleVietnam(new Date(base.getTime() + 24 * 3600 * 1000))
  return `${next.slice(0, 10)}T${pad(hour)}:00`
}
const humanGap = (seconds: number): string => seconds >= 120 && seconds % 60 === 0 ? `${seconds / 60} phút` : `${seconds} giây`

function previewOf(variant: string, firstName: string): string {
  return variant
    .replace(/#\{\s*FULL_NAME\s*\}/gi, firstName || 'Lan')
    .replace(/#\{\s*FIRST_NAME\s*\}/gi, (firstName || 'Lan').split(/\s+/).pop() || 'Lan')
    .replace(/#\{\s*(LAST_NAME|MIDDLE_NAME)\s*\}/gi, '')
    .replace(/#\{\s*SEX\s*\{([^}]*)\}\s*\}/gi, (_m, options: string) => options.split('-')[0] || '')
    .replace(/\{([^{}|]*)\|[^{}]*\}/g, '$1')
}

interface OwnIssue { section: 'kind' | 'account' | 'who' | 'content' | 'speed' | 'when'; text: string }

export default function CampaignQuickView({ bridge }: { bridge: CampaignQuickViewBridge }) {
  const { form, patch } = bridge
  const kind = isQuickKind(form.actionId) ? form.actionId : null
  const text = kind ? KIND_TEXT[kind] : null
  const rootRef = useRef<HTMLDivElement>(null)
  const sectionRefs = useRef<Partial<Record<OwnIssue['section'], HTMLElement | null>>>({})
  const [otherKindOpen, setOtherKindOpen] = useState(false)
  const [showIssues, setShowIssues] = useState(false)
  const [openExtras, setOpenExtras] = useState<QuickExtraKey[]>([])
  const [scheduleMode, setScheduleMode] = useState<'now' | 'tomorrow8' | 'tomorrow9' | 'custom'>('now')
  const [speedSource, setSpeedSource] = useState<'previous' | 'default' | 'manual'>('default')
  const [previous, setPrevious] = useState<{ config: CampaignConfig; name: string; createdAt: string } | null>(null)

  // ----- Dán danh sách: dòng do ô dán sinh ra được nhận biết bằng khoá, để sửa ô dán thì thay đúng các dòng đó.
  const pasteRowKeysRef = useRef<Set<string>>(new Set())
  const rowKey = (row: Partial<CampaignInputData>) => `${row.phone || ''}|${row.uid || ''}|${row.email || ''}`
  const [pasteResult, setPasteResult] = useState<QuickPasteResult | null>(null)
  useEffect(() => {
    if (!kind || !text?.paste) { setPasteResult(null); return }
    const timer = window.setTimeout(() => {
      const result = parseQuickPaste(bridge.pasteText, bridge.importPlatform, kind)
      setPasteResult(bridge.pasteText.trim() ? result : null)
      const previousKeys = pasteRowKeysRef.current
      bridge.setDetails(current => {
        const others = current.filter(row => !previousKeys.has(rowKey(row)))
        const otherKeys = new Set(others.map(rowKey))
        const added = result.rows
          .filter(row => !otherKeys.has(rowKey(row)))
          .map(row => ({ ...row, note: '', status: 'chờ xử lý' as const }) as Partial<CampaignInputData>)
        pasteRowKeysRef.current = new Set(added.map(rowKey))
        return [...others, ...added]
      })
    }, 250)
    return () => window.clearTimeout(timer)
    // bridge thay đổi mỗi lần vẽ; chỉ chạy lại khi chữ dán hoặc loại đổi.
  }, [bridge.pasteText, kind]) // eslint-disable-line react-hooks/exhaustive-deps

  const pastedCount = pasteRowKeysRef.current.size
  const otherCount = Math.max(0, bridge.details.length - bridge.details.filter(row => pasteRowKeysRef.current.has(rowKey(row))).length)
  const friendScope = kind === 'zalo_message_friend' ? form.zaloFriendTargetMode : ''
  const targetCount = bridge.details.length
  const hasTargets = targetCount > 0 || bridge.dataGroupSnapshots.length > 0
    || (kind === 'zalo_message_friend' && friendScope !== 'selected')

  // ----- Làm lại như lần trước: chiến dịch gần nhất cùng loại của chính nhân viên (2 lượt đọc, chỉ khi chọn loại).
  useEffect(() => {
    if (!kind) { setPrevious(null); return }
    let cancelled = false
    const cached = PREVIOUS_CACHE.get(kind)
    if (cached !== undefined) { setPrevious(cached); return }
    void (async () => {
      try {
        const page = await window.electronAPI.getDesktopCampaignPage({ filters: { actionIds: [kind], sort: { by: 'created', dir: 'desc' } }, page: 1 })
        const item = page.items.find(candidate => candidate.actionId === kind)
        const config = item ? await window.electronAPI.getCampaignConfig(item.id) : null
        const value = config && item ? { config, name: item.name, createdAt: String(item.createdAt || config.createdAt || '') } : null
        PREVIOUS_CACHE.set(kind, value)
        if (!cancelled) setPrevious(value)
      } catch {
        if (!cancelled) setPrevious(null)
      }
    })()
    return () => { cancelled = true }
  }, [kind])

  const applyPreviousSpeed = (config: CampaignConfig) => {
    const limits = config.extraSettings?.actionLimits
    const byCode = limits?.byActionCode || {}
    for (const code of bridge.limitCodes) {
      const value = byCode[code] || limits
      if (!value) continue
      if (value.dailyLimit != null) bridge.setLimit(code, 'dailyLimit', Number(value.dailyLimit))
      if (value.rateLimitCount != null) bridge.setLimit(code, 'rateLimitCount', Number(value.rateLimitCount))
    }
    const gap = Number(config.extraSettings?.actionLimits?.sleepBetweenActions ?? (config as { sleepBetweenActions?: number }).sleepBetweenActions)
    if (Number.isFinite(gap) && gap >= 0) patch({ sleepBetweenActions: gap })
    setSpeedSource('previous')
  }
  const applyDefaultSpeed = () => {
    for (const code of bridge.limitCodes) {
      bridge.setLimit(code, 'dailyLimit', DEFAULT_LIMIT.dailyLimit)
      bridge.setLimit(code, 'rateLimitCount', DEFAULT_LIMIT.rateLimitCount)
    }
    patch({ sleepBetweenActions: DEFAULT_GAP_SECONDS })
    setSpeedSource('default')
  }
  const redoLikePrevious = () => {
    if (!previous || !kind) return
    const { config } = previous
    const extra = (config.extraSettings || {}) as Record<string, unknown>
    const flag = (key: string) => extra[key] === true
    const values: Partial<QuickForm> = {
      content: config.content || '',
      images: (config.images || []) as CampaignMediaInput[],
      useDailyStopTime: !!config.dailyStopTime,
      ...(config.dailyStopTime ? { dailyStopTime: String(config.dailyStopTime).slice(0, 5) } : {})
    }
    if (kind === 'facebook_comment_seeding') {
      values.commentContent = String(extra.commentContent || '')
      values.commentImages = (Array.isArray(extra.commentImages) ? extra.commentImages : []) as CampaignMediaInput[]
      values.enablePostLike = flag('enablePostLike')
      values.commentOnlyLatestPost = flag('commentOnlyLatestPost')
      values.isFindPostByKeywords = flag('isFindPostByKeywords')
      values.postKeywords = String(extra.postKeywords || '')
      if (Number(extra.postsPerTarget) > 0) values.postsPerTarget = Number(extra.postsPerTarget)
      if (typeof extra.commentPostSort === 'string') values.commentPostSort = extra.commentPostSort
    }
    if (kind === 'facebook_group_post') {
      values.shuffleGroupList = flag('shuffleGroupList')
      values.autoJoinGroupAfterPost = flag('autoJoinGroupAfterPost')
      values.enableGroupPostShareToJoinedGroups = flag('enableGroupPostShareToJoinedGroups')
      values.enableComment = flag('enableComment')
      values.commentContent = String(extra.commentContent || '')
    }
    if (kind.startsWith('zalo_')) {
      values.enableAddFriend = flag('enableAddFriend')
      values.friendRequestMessage = String(extra.friendRequestMessage || '')
      values.enableZaloAlias = flag('enableZaloAlias')
      values.recentDeliveryCooldownEnabled = flag('recentDeliveryCooldownEnabled')
      if (Number(extra.recentDeliveryCooldownDays) > 0) values.recentDeliveryCooldownDays = Number(extra.recentDeliveryCooldownDays)
    }
    if (kind.startsWith('facebook_') && extra.facebookRestBrowse && typeof extra.facebookRestBrowse === 'object') {
      values.facebookRestBrowse = { ...form.facebookRestBrowse, ...(extra.facebookRestBrowse as Partial<FacebookRestBrowseSettings>) }
    }
    patch(values)
    if (config.accountId && bridge.accounts.some(account => account.id === config.accountId) && !form.accountIds.includes(config.accountId)) {
      if (bridge.singleAccountOnly || form.accountIds.length === 0) bridge.toggleAccount(config.accountId, true)
    }
    applyPreviousSpeed(config)
  }

  // Điền tốc độ gửi theo chiến dịch gần nhất cùng loại ngay khi tìm thấy (khách chưa đổi tay).
  const autoAppliedRef = useRef<string>('')
  useEffect(() => {
    if (!kind || !previous || autoAppliedRef.current === kind || speedSource === 'manual') return
    autoAppliedRef.current = kind
    applyPreviousSpeed(previous.config)
  }, [previous, kind]) // eslint-disable-line react-hooks/exhaustive-deps

  // Đổi loại: bật sẵn các ô hay dùng (mục D.1), giờ dừng theo loại, chỉ có một tài khoản phù hợp thì chọn sẵn.
  const defaultsAppliedRef = useRef<string>('')
  useEffect(() => {
    if (!kind || defaultsAppliedRef.current === kind) return
    defaultsAppliedRef.current = kind
    const defaults: Partial<QuickForm> = { useDailyStopTime: KIND_TEXT[kind].stopDefault }
    if (kind === 'zalo_message_phone') Object.assign(defaults, { enableZaloAlias: true, recentDeliveryCooldownEnabled: true })
    if (kind === 'zalo_message_group_member') Object.assign(defaults, { enableAddFriend: true, recentDeliveryCooldownEnabled: true })
    if (kind === 'facebook_group_post') Object.assign(defaults, { shuffleGroupList: true, enableComment: false, facebookRestBrowse: { ...form.facebookRestBrowse, enabled: true } })
    if (kind === 'facebook_comment_seeding') Object.assign(defaults, { enablePostLike: true, commentOnlyLatestPost: true, facebookRestBrowse: { ...form.facebookRestBrowse, enabled: true } })
    patch(defaults)
  }, [kind]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (kind && form.accountIds.length === 0 && bridge.accounts.length === 1) bridge.toggleAccount(bridge.accounts[0].id, true)
  }, [kind, bridge.accounts.length]) // eslint-disable-line react-hooks/exhaustive-deps

  // ----- Nội dung: mỗi "cách viết" là một phần tách bằng dấu |.
  const contentTarget: ContentTarget = text?.contentTarget || 'content'
  const readContent = () => contentTarget === 'content' ? bridge.contentStore.getContent() : form.commentContent
  const [variants, setVariants] = useState<string[]>(() => {
    const list = splitContentVariants(readContent(), { filterEmpty: false })
    return list.length ? list : ['']
  })
  const [activeVariant, setActiveVariant] = useState(0)
  const lastSerializedRef = useRef(serializeContentVariants(variants))
  const syncFromStore = () => {
    const current = readContent()
    if (current === lastSerializedRef.current) return
    const list = splitContentVariants(current, { filterEmpty: false })
    lastSerializedRef.current = current
    setVariants(list.length ? list : [''])
    setActiveVariant(index => Math.min(index, Math.max(0, list.length - 1)))
  }
  useEffect(() => bridge.contentStore.subscribe(syncFromStore))
  useEffect(syncFromStore, [form.commentContent, contentTarget]) // eslint-disable-line react-hooks/exhaustive-deps
  const writeVariants = (next: string[]) => {
    setVariants(next)
    const serialized = serializeContentVariants(next)
    lastSerializedRef.current = serialized
    patch(contentTarget === 'content' ? { content: serialized } : { commentContent: serialized })
  }
  const filledVariants = variants.filter(variant => variant.trim())

  // ----- Tốc độ gửi
  // Việc chính của loại (gửi tin / đăng bài / comment), không phải bước tra số đi kèm.
  const mainCode = bridge.limitCodes.find(code => /message|post_group|comment/.test(code)) || bridge.limitCodes[0]
  const mainLimit = mainCode ? bridge.getLimit(mainCode) : DEFAULT_LIMIT
  const setAllLimits = (key: keyof QuickLimit, value: number) => {
    for (const code of bridge.limitCodes) bridge.setLimit(code, key, value)
    setSpeedSource('manual')
  }

  // ----- Khi nào chạy
  const chooseSchedule = (mode: typeof scheduleMode) => {
    setScheduleMode(mode)
    if (mode === 'now') patch({ schedule: formatScheduleVietnam(new Date()).slice(0, 16) })
    if (mode === 'tomorrow8') patch({ schedule: tomorrowAt(8) })
    if (mode === 'tomorrow9') patch({ schedule: tomorrowAt(9) })
  }

  // ----- Lỗi của Tạo nhanh (chỉ những gì màn này có ô), sau đó tới bước kiểm của form đầy đủ.
  const ownIssues = useMemo<OwnIssue[]>(() => {
    const list: OwnIssue[] = []
    if (!kind) return [{ section: 'kind', text: 'Chọn việc cần làm.' }]
    if (form.accountIds.length === 0) list.push({ section: 'account', text: 'Chọn ít nhất một tài khoản để chạy chiến dịch.' })
    if (!hasTargets) list.push({ section: 'who', text: `${text!.who}: chưa có ${text!.unit} nào dùng được.` })
    if (!form.formattedContentEnabled) {
      if (filledVariants.length === 0) list.push({ section: 'content', text: `${text!.msgTitle}: chưa có nội dung.` })
      else variants.forEach((variant, index) => {
        if (!variant.trim() && variants.length > 1) list.push({ section: 'content', text: `${text!.msgTitle}: cách viết ${index + 1} đang trống.` })
      })
    }
    if (form.enableAddFriend && kind.startsWith('zalo_') && form.friendRequestMessage.length > 150) {
      list.push({ section: 'who', text: 'Lời mời kết bạn dài quá 150 ký tự.' })
    }
    if (!(mainLimit.dailyLimit > 0)) list.push({ section: 'speed', text: `Tốc độ gửi: nhập số ${text!.noun} tối đa mỗi ngày, ví dụ 30.` })
    if (!(mainLimit.rateLimitCount > 0)) list.push({ section: 'speed', text: `Tốc độ gửi: nhập số ${text!.noun} tối đa mỗi 65 phút, ví dụ 9.` })
    if (!(form.sleepBetweenActions >= 0)) list.push({ section: 'speed', text: `Tốc độ gửi: nhập số giây nghỉ giữa 2 ${text!.noun}, ví dụ 30.` })
    // Ô giờ dừng nằm ngay trên màn này: báo ở đây (tạo nhanh buổi tối với giờ dừng mặc định), không đẩy khách sang form đầy đủ.
    if (form.useDailyStopTime) {
      const start = timeOf(form.schedule), stop = getDailyTimeSlotMinutes(form.dailyStopTime), startMinutes = getDailyTimeSlotMinutes(start)
      if (stop !== null && startMinutes !== null && stop <= startMinutes) {
        list.push({ section: 'when', text: `Lịch chạy: giờ dừng mỗi ngày (${form.dailyStopTime}) phải sau giờ bắt đầu (${start}). Đặt giờ dừng muộn hơn, bỏ tích "Dừng mỗi ngày lúc" hoặc chọn 8:00 sáng mai.` })
      }
    }
    return list
  }, [kind, text, form, hasTargets, filledVariants.length, variants, mainLimit])

  const accountWarnings = form.accountIds.flatMap(id => {
    const account = bridge.accounts.find(item => item.id === id)
    if (!account || account.loginStatus === 'đã đăng nhập') return []
    return [account.loginStatus === 'checkpoint'
      ? `${account.name} cần xác minh tài khoản. Mở trình duyệt của tài khoản để xác minh.`
      : `${account.name} mất đăng nhập. Chọn tài khoản khác hoặc đăng nhập lại ở trang Tài khoản.`]
  })

  const goTo = (section: OwnIssue['section']) => {
    sectionRefs.current[section]?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }
  const run = async () => {
    setShowIssues(true)
    if (ownIssues.length > 0) { goTo(ownIssues[0].section); return }
    await bridge.save()
  }

  // Ctrl Enter để chạy, Esc để đóng (khi không có hộp nào khác đang mở trên form).
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || bridge.saving) return
      if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) { event.preventDefault(); void run() }
      if (event.key === 'Escape' && rootRef.current && document.querySelectorAll('.modal-overlay').length <= 1) {
        // Chỉ khi đang làm trên chính màn này (không phải trong hộp chọn data, hộp chọn ảnh… mở đè lên).
        const active = document.activeElement
        if (active && active !== document.body && !rootRef.current.contains(active)) return
        event.preventDefault(); bridge.close()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  const extras = kind ? EXTRAS[kind] : []
  const shownExtras = extras.filter(item => item.on(form) || openExtras.includes(item.key))
  const toggleExtra = (item: ExtraItem, on: boolean) => {
    const values = item.toggle(on)
    if (values) patch(values)
    setOpenExtras(list => on ? Array.from(new Set([...list, item.key])) : list.filter(key => key !== item.key))
  }

  const accountNames = form.accountIds.map(id => bridge.accounts.find(item => item.id === id)?.name).filter(Boolean) as string[]
  const scheduled = scheduleMode !== 'now'
  const firstName = String(bridge.details[0]?.name || '').trim()
  const previewVariant = filledVariants[Math.min(activeVariant, Math.max(0, filledVariants.length - 1))] || ''
  const perDay = Math.max(1, mainLimit.dailyLimit || 1)
  const days = targetCount > 0 ? Math.ceil(targetCount / perDay) : 0
  const stopText = form.useDailyStopTime ? `Dừng lúc ${form.dailyStopTime} mỗi ngày, hôm sau chạy tiếp từ 8:00. ` : 'Chạy cả ngày. '
  const startText = scheduleMode === 'now' ? 'bắt đầu ngay' : scheduleMode === 'custom' ? 'vào giờ anh/chị chọn' : `bắt đầu lúc ${timeOf(form.schedule)} sáng mai`

  const optionRow = (key: string, checked: boolean, label: string, desc: string, onChange: (value: boolean) => void, body?: ReactNode) => (
    <div key={key} className={`quick-option${checked ? ' is-on' : ''}`}>
      <label className="quick-option-head">
        <input type="checkbox" checked={checked} onChange={event => onChange(event.target.checked)} />
        <span className="quick-option-text"><strong>{label}</strong><span>{desc}</span></span>
      </label>
      {checked && body ? <div className="quick-option-body">{body}</div> : null}
    </div>
  )

  const renderKindOptions = () => {
    if (!kind) return null
    const rows: ReactNode[] = []
    const restBrowse = () => optionRow('rest', form.facebookRestBrowse.enabled, 'Lướt Facebook lúc nghỉ',
      kind === 'facebook_group_post' ? 'Giữa 2 bài, tài khoản lướt trang như người thật' : 'Giữa 2 comment, tài khoản lướt trang như người thật',
      value => patch({ facebookRestBrowse: { ...form.facebookRestBrowse, enabled: value } }))
    if (kind === 'zalo_message_phone' || kind === 'zalo_message_group_member') {
      rows.push(optionRow('addFriend', form.enableAddFriend, 'Kết bạn kèm lời mời', 'Người chưa là bạn thì gửi lời mời cùng tin nhắn',
        value => patch({ enableAddFriend: value }),
        <>
          <textarea className="stepper-textarea quick-small-textarea" rows={2} value={form.friendRequestMessage}
            placeholder="Lời mời kết bạn, ví dụ: Chào anh/chị, em bên shop…" aria-label="Lời mời kết bạn"
            onChange={event => patch({ friendRequestMessage: event.target.value })} />
          <div className={`quick-hint${form.friendRequestMessage.length > 150 ? ' is-error' : ''}`}>
            {form.friendRequestMessage.length > 150
              ? `Zalo chỉ nhận lời mời tối đa 150 ký tự. Cắt bớt ${form.friendRequestMessage.length - 150} ký tự.`
              : `${form.friendRequestMessage.length}/150 ký tự`}
          </div>
        </>))
    }
    if (kind === 'zalo_message_phone') {
      rows.push(optionRow('alias', form.enableZaloAlias, 'Đổi tên gợi nhớ', 'Đặt tên gợi nhớ cho người nhận trên Zalo của anh/chị',
        value => patch({ enableZaloAlias: value }), bridge.renderExtra('alias')))
    }
    if ((kind === 'zalo_message_phone' || kind === 'zalo_message_group_member') && bridge.canUseCooldown) {
      rows.push(optionRow('cooldown', form.recentDeliveryCooldownEnabled, 'Không gửi lại người đã nhận', 'Bỏ người đã nhận tin của anh/chị trong vài ngày gần đây',
        value => patch({ recentDeliveryCooldownEnabled: value }),
        <div className="quick-inline">
          <input type="number" min={1} className="stepper-input quick-number" value={form.recentDeliveryCooldownDays} aria-label="Số ngày gần nhất"
            onChange={event => patch({ recentDeliveryCooldownDays: Number(event.target.value) })} />
          <span>ngày gần nhất</span>
          {bridge.showCooldownAllAccounts && (
            <label className="quick-check">
              <input type="checkbox" checked={form.recentDeliveryCooldownAllAccounts}
                onChange={event => patch({ recentDeliveryCooldownAllAccounts: event.target.checked })} />
              <span>Tính cả tin gửi từ tài khoản khác của anh/chị</span>
            </label>
          )}
        </div>))
    }
    if (kind === 'facebook_group_post') {
      rows.push(optionRow('shuffle', form.shuffleGroupList, 'Xáo trộn thứ tự nhóm', 'Mỗi lượt đăng theo thứ tự khác nhau', value => patch({ shuffleGroupList: value })))
      rows.push(optionRow('autoJoin', form.autoJoinGroupAfterPost, 'Tự tham gia nhóm sau khi đăng', 'Đăng xong mà bài không phải chờ duyệt thì tài khoản tham gia nhóm đó', value => patch({ autoJoinGroupAfterPost: value })))
      rows.push(restBrowse())
      rows.push(<div key="comment" className={`quick-option quick-option-embedded${form.enableComment ? ' is-on' : ''}`}>{bridge.renderExtra('groupPostComment')}</div>)
      rows.push(optionRow('share', form.enableGroupPostShareToJoinedGroups, 'Chia sẻ vào các nhóm đã tham gia', 'Mỗi lần đăng thì chia sẻ thêm vào 3 nhóm tài khoản đã tham gia',
        value => patch({ enableGroupPostShareToJoinedGroups: value })))
    }
    if (kind === 'facebook_comment_seeding') {
      rows.push(optionRow('like', form.enablePostLike, 'Thả like bài', 'Like bài trước khi comment', value => patch({ enablePostLike: value })))
      rows.push(optionRow('latest', form.commentOnlyLatestPost, 'Chỉ bài mới nhất của mỗi nhóm', 'Mỗi nhóm chỉ comment bài đăng gần nhất, không comment lại bài đã comment', value => patch({ commentOnlyLatestPost: value })))
      rows.push(optionRow('keyword', form.isFindPostByKeywords, 'Chỉ bài có từ khoá', 'Bỏ qua bài không có từ nào trong danh sách',
        value => patch({ isFindPostByKeywords: value }),
        <textarea className="stepper-textarea quick-small-textarea" rows={2} value={form.postKeywords} aria-label="Từ khoá"
          placeholder="Mỗi dòng một từ, ví dụ: cần mua" onChange={event => patch({ postKeywords: event.target.value })} />))
      rows.push(restBrowse())
    }
    return rows.length ? rows : null
  }

  const issueBox = showIssues && (ownIssues.length > 0 || bridge.issues.length > 0) && (
    <div className="quick-issues" role="alert">
      <strong>Còn {ownIssues.length || bridge.issues.length} chỗ cần sửa trước khi chạy</strong>
      <ul>
        {(ownIssues.length ? ownIssues.map(issue => ({ key: issue.text, text: issue.text, go: () => goTo(issue.section) }))
          : bridge.issues.map(issue => ({ key: `${issue.section}:${issue.message}`, text: `${bridge.issueTitle(issue.section)}: ${issue.message}`, go: bridge.openFull })))
          .map(item => (
            <li key={item.key}><button type="button" className="quick-link" onClick={item.go}>{item.text}</button></li>
          ))}
      </ul>
      {!ownIssues.length && bridge.issues.length > 0 && <div className="quick-hint">Các chỗ này nằm ở form đầy đủ. Bấm vào một dòng để mở form đầy đủ và sửa.</div>}
    </div>
  )

  return (
    <div className="quick-view" ref={rootRef}>
      <div className="quick-view-head">
        <button type="button" className="btn btn-ghost quick-back" onClick={bridge.close}><ArrowLeft size={14} /> Chiến dịch</button>
        <div className="quick-view-title">
          <strong>Tạo chiến dịch</strong>
          <span>{bridge.draftSavedAt ? `Đã tự lưu nháp lúc ${bridge.draftSavedAt}` : 'Nháp tự lưu trên máy khi anh/chị nhập'}</span>
        </div>
        <button type="button" className="btn btn-secondary" onClick={bridge.openFull}>Mở form đầy đủ</button>
      </div>

      {previous && kind && (
        <div className="quick-redo">
          <History size={14} />
          <span>Làm lại như lần trước: <strong>{previous.name}</strong>{previous.createdAt ? `, tạo ${shortDate(previous.createdAt)}` : ''}</span>
          <button type="button" className="btn btn-secondary btn-sm" onClick={redoLikePrevious}>Làm lại như lần trước</button>
          <span className="quick-hint">Giữ tài khoản, nội dung, tốc độ gửi và các ô đã bật. Chỉ cần dán data mới.</span>
        </div>
      )}

      <div className="quick-view-body">
        <div className="quick-view-main">
          {issueBox}

          <section className="quick-section" ref={el => { sectionRefs.current.kind = el; sectionRefs.current.account = el }}>
            <h3>1. Làm gì, bằng tài khoản nào</h3>
            <div className="quick-chips" role="radiogroup" aria-label="Loại chiến dịch">
              {bridge.kinds.map(item => (
                <button key={item.id} type="button" role="radio" aria-checked={form.actionId === item.id}
                  className={`quick-chip${form.actionId === item.id ? ' is-on' : ''}`}
                  onClick={() => { setOtherKindOpen(false); if (form.actionId !== item.id) bridge.onKindChange(item.id) }}>
                  {KIND_LABEL[item.id]}
                </button>
              ))}
              <button type="button" className={`quick-chip${otherKindOpen ? ' is-on' : ''}`} onClick={() => setOtherKindOpen(open => !open)}>Loại khác…</button>
            </div>
            {otherKindOpen && (
              <div className="quick-note">
                <strong>Loại này dùng form đầy đủ</strong>
                <span>Tạo nhanh có 5 loại nhiều khách dùng nhất. Các loại khác (Zalo nhắn vào nhóm, tham gia nhóm, tương tác newsfeed, huỷ lời mời kết bạn, nhắn tin Facebook, tìm data, SMS, email…) mở form đầy đủ, vẫn giữ tài khoản đã chọn.</span>
                <button type="button" className="btn btn-primary btn-sm" onClick={bridge.openFull}>Mở form đầy đủ</button>
              </div>
            )}
            {kind && (
              <>
                <div className="quick-label">Tài khoản</div>
                {bridge.accounts.length === 0 ? (
                  <div className="quick-hint">Chưa có tài khoản dùng được cho loại này. Thêm tài khoản ở trang Tài khoản.</div>
                ) : (
                  <div className="quick-chips">
                    {bridge.accounts.map(account => {
                      const on = form.accountIds.includes(account.id)
                      const today = bridge.accountTodayCount(account.id)
                      const state = account.loginStatus === 'đã đăng nhập'
                        ? (today != null ? `hôm nay đã ${kind === 'facebook_group_post' ? 'đăng' : kind === 'facebook_comment_seeding' ? 'comment' : 'gửi'} ${today} ${text!.noun}` : '')
                        : account.loginStatus === 'checkpoint' ? 'cần xác minh' : 'mất đăng nhập'
                      return (
                        <button key={account.id} type="button" aria-pressed={on}
                          className={`quick-chip quick-account${on ? ' is-on' : ''}${account.loginStatus !== 'đã đăng nhập' ? ' is-warn' : ''}`}
                          onClick={() => bridge.toggleAccount(account.id, !on)}>
                          {on && <Check size={12} />}<span>{account.name}</span>{state && <small>{state}</small>}
                        </button>
                      )
                    })}
                  </div>
                )}
                {accountWarnings.map(warning => <div key={warning} className="quick-hint is-warn">{warning}</div>)}
                <div className="quick-name">
                  <label htmlFor="quick-campaign-name">Tên chiến dịch</label>
                  <input id="quick-campaign-name" className="stepper-input" value={form.name} placeholder="Tự đặt theo loại và ngày nếu để trống"
                    onChange={event => patch({ name: event.target.value })} />
                </div>
              </>
            )}
          </section>

          {kind && text && (
            <>
              <section className="quick-section" ref={el => { sectionRefs.current.who = el }}>
                <h3>2. {text.who}</h3>
                {kind === 'zalo_message_friend' && bridge.renderExtra('friendTarget')}
                {text.paste && (
                  <>
                    <textarea className="stepper-textarea quick-paste" rows={6} value={bridge.pasteText}
                      aria-label="Dán danh sách"
                      placeholder={kind === 'zalo_message_phone' ? 'Dán danh sách, mỗi dòng một người. Ví dụ:\nChị Lan 0909 123 456\nAnh Minh, 0912345678' : 'Dán link nhóm, mỗi dòng một nhóm. Ví dụ:\nhttps://facebook.com/groups/123456789'}
                      onChange={event => bridge.setPasteText(event.target.value)} />
                    {pasteResult && (
                      <div className="quick-counts">
                        <strong>{pasteResult.validCount.toLocaleString('vi-VN')} {text.unit} dùng được</strong>
                        {pasteResult.duplicateCount > 0 && <span>{pasteResult.duplicateCount.toLocaleString('vi-VN')} bị trùng, đã bỏ</span>}
                        {pasteResult.rejectedCount > 0 && <span className="is-warn">{pasteResult.rejectedCount.toLocaleString('vi-VN')} {text.bad}</span>}
                        {pasteResult.tooMany && <span className="is-error">Mỗi lần dán tối đa 10.000 dòng. Chia nhỏ danh sách rồi dán lại.</span>}
                      </div>
                    )}
                  </>
                )}
                <div className="quick-actions">
                  {bridge.pick.groupMembers && <button type="button" className="btn btn-secondary btn-sm" onClick={bridge.pick.groupMembers}><Users size={14} /> {targetCount ? 'Chọn nhóm khác' : 'Chọn nhóm'}</button>}
                  {bridge.pick.friends && <button type="button" className="btn btn-secondary btn-sm" onClick={bridge.pick.friends}><Users size={14} /> Chọn bạn bè</button>}
                  {bridge.pick.groups && <button type="button" className="btn btn-secondary btn-sm" onClick={bridge.pick.groups}><Users size={14} /> Chọn nhóm đã tham gia</button>}
                  {bridge.pick.dataGroup && <button type="button" className="btn btn-secondary btn-sm" onClick={bridge.pick.dataGroup}><FolderOpen size={14} /> Chọn Nhóm data</button>}
                  {bridge.pick.history && <button type="button" className="btn btn-secondary btn-sm" onClick={bridge.pick.history}><History size={14} /> Lấy từ chiến dịch cũ</button>}
                  {bridge.pick.excel && <button type="button" className="btn btn-secondary btn-sm" onClick={bridge.pick.excel}><FileSpreadsheet size={14} /> Chọn file Excel</button>}
                </div>
                {(otherCount > 0 || (!text.paste && targetCount > 0)) && (
                  <div className="quick-counts">
                    <strong>{(text.paste ? otherCount : targetCount).toLocaleString('vi-VN')} {text.unit} {text.paste ? 'khác đã chọn' : 'dùng được'}</strong>
                    <button type="button" className="quick-link" onClick={() => bridge.setDetails(current => current.filter(row => pasteRowKeysRef.current.has(rowKey(row))))}>Bỏ hết</button>
                  </div>
                )}
                {bridge.dataGroupSnapshots.length > 0 && (
                  <div className="quick-chips">
                    {bridge.dataGroupSnapshots.map(group => (
                      <span key={group.groupId} className="quick-chip is-on">
                        <FolderOpen size={12} /> {group.groupName}
                        <button type="button" className="quick-chip-x" aria-label={`Bỏ nhóm ${group.groupName}`} onClick={() => bridge.removeDataGroupSnapshot(group.groupId)}><X size={11} /></button>
                      </span>
                    ))}
                  </div>
                )}
                {showIssues && !hasTargets && <div className="quick-hint is-error">{text.emptyHint}</div>}
                {form.dataTargetSourceMode === 'data_group' && <div className="quick-hint">Chiến dịch đang chạy theo Nhóm data, tự nhận data mới. Đổi cách này ở form đầy đủ.</div>}
                {pastedCount === 0 && targetCount === 0 && !text.paste && kind !== 'zalo_message_friend' && <div className="quick-hint">{text.emptyHint}</div>}
              </section>

              <section className="quick-section" ref={el => { sectionRefs.current.content = el }}>
                <h3>3. {text.msgTitle}</h3>
                {form.formattedContentEnabled ? (
                  <CampaignContentObserver store={bridge.contentStore}>{bridge.renderFormattedEditor}</CampaignContentObserver>
                ) : (
                  <>
                    <div className="quick-tabs" role="tablist">
                      {variants.map((_variant, index) => (
                        <button key={index} type="button" role="tab" aria-selected={activeVariant === index}
                          className={`quick-tab${activeVariant === index ? ' is-on' : ''}${showIssues && !variants[index].trim() ? ' is-error' : ''}`}
                          onClick={() => setActiveVariant(index)}>Cách {index + 1}</button>
                      ))}
                      <button type="button" className="quick-tab quick-tab-add" onClick={() => { writeVariants([...variants, '']); setActiveVariant(variants.length) }}><Plus size={12} /> Thêm cách viết</button>
                    </div>
                    <textarea className="stepper-textarea quick-content" rows={7} aria-label={`${text.msgTitle}, cách ${activeVariant + 1}`}
                      value={variants[activeVariant] ?? ''}
                      placeholder={kind === 'facebook_comment_seeding' ? 'Nhập nội dung comment' : kind === 'facebook_group_post' ? 'Nhập nội dung bài đăng' : 'Nhập nội dung tin nhắn'}
                      onChange={event => writeVariants(variants.map((variant, index) => index === activeVariant ? event.target.value : variant))} />
                    <div className="quick-content-foot">
                      <span>{(variants[activeVariant] || '').length.toLocaleString('vi-VN')} ký tự</span>
                      {variants.length > 1 && (
                        <button type="button" className="quick-link" onClick={() => {
                          const next = variants.filter((_variant, index) => index !== activeVariant)
                          writeVariants(next.length ? next : [''])
                          setActiveVariant(index => Math.max(0, Math.min(index, next.length - 1)))
                        }}><Trash2 size={12} /> Xoá cách này</button>
                      )}
                    </div>
                    <div className="quick-hint">
                      {filledVariants.length > 1
                        ? `${filledVariants.length} cách viết, mỗi ${kind === 'facebook_comment_seeding' ? 'bài' : kind === 'facebook_group_post' ? 'nhóm' : 'người'} nhận một cách, xoay vòng.`
                        : `Thêm cách viết để mỗi ${kind === 'facebook_comment_seeding' ? 'bài' : kind === 'facebook_group_post' ? 'nhóm' : 'người'} nhận nội dung khác nhau.`}
                    </div>
                    {showIssues && filledVariants.length === 0 && <div className="quick-hint is-error">Chưa có nội dung. Nhập nội dung hoặc bấm Chọn mẫu.</div>}
                    {showIssues && filledVariants.length > 0 && variants.length > 1 && !(variants[activeVariant] || '').trim() && <div className="quick-hint is-error">Cách viết này đang trống. Nhập nội dung hoặc bấm Xoá cách này.</div>}
                  </>
                )}
                <div className="quick-actions">
                  {text.nameToken && !form.formattedContentEnabled && <button type="button" className="btn btn-secondary btn-sm" onClick={() => {
                    writeVariants(variants.map((variant, index) => index === activeVariant ? `${variant}${variant && !variant.endsWith(' ') ? ' ' : ''}#{FULL_NAME}` : variant))
                  }}>Chèn tên khách</button>}
                  <button type="button" className="btn btn-secondary btn-sm" onClick={() => bridge.openTemplatePicker(contentTarget)}>Chọn mẫu</button>
                  <button type="button" className="btn btn-secondary btn-sm" onClick={() => bridge.aiWrite(contentTarget)}><Sparkles size={14} /> AI viết giúp</button>
                </div>
                <div className="quick-images">{bridge.renderImages(text.mediaTarget)}</div>
              </section>

              <section className="quick-section" ref={el => { sectionRefs.current.speed = el }}>
                <h3>4. Tốc độ gửi</h3>
                <div className="quick-chips">
                  {previous && <button type="button" className={`quick-chip${speedSource === 'previous' ? ' is-on' : ''}`} onClick={() => applyPreviousSpeed(previous.config)}>Như lần trước</button>}
                  <button type="button" className={`quick-chip${speedSource === 'default' ? ' is-on' : ''}`} onClick={applyDefaultSpeed}>Mặc định · 30 / 9 / 30 giây</button>
                </div>
                <div className="quick-speed">
                  <label><span>Mỗi ngày tối đa</span>
                    <span className="quick-inline"><input type="number" min={1} className="stepper-input quick-number" value={mainLimit.dailyLimit}
                      onChange={event => setAllLimits('dailyLimit', Number(event.target.value))} /> {text.noun}</span></label>
                  <label><span>Mỗi {mainLimit.rateLimitMinutes || 65} phút tối đa</span>
                    <span className="quick-inline"><input type="number" min={1} className="stepper-input quick-number" value={mainLimit.rateLimitCount}
                      onChange={event => setAllLimits('rateLimitCount', Number(event.target.value))} /> {text.noun}</span></label>
                  <label><span>Nghỉ giữa 2 {text.noun}</span>
                    <span className="quick-inline"><input type="number" min={0} className="stepper-input quick-number" value={form.sleepBetweenActions}
                      onChange={event => { patch({ sleepBetweenActions: Number(event.target.value) }); setSpeedSource('manual') }} /> giây</span></label>
                </div>
                <div className="quick-hint">
                  {speedSource === 'previous' && previous ? `Điền theo chiến dịch gần nhất cùng loại của anh/chị: ${previous.name}${previous.createdAt ? `, tạo ${shortDate(previous.createdAt)}` : ''}.`
                    : speedSource === 'manual' ? 'Anh/chị đã đổi tay. Lần sau Tạo nhanh sẽ điền theo chiến dịch này.'
                      : 'Mức akaBiz đặt sẵn khi anh/chị chưa có chiến dịch nào cùng loại.'}
                </div>
                {bridge.limitCodes.length > 1 && <div className="quick-hint">Áp dụng cho: {bridge.limitCodes.map(bridge.limitLabel).join(', ')}. Đặt riêng từng việc ở form đầy đủ.</div>}
              </section>

              <section className="quick-section" ref={el => { sectionRefs.current.when = el }}>
                <h3>5. Khi nào chạy</h3>
                <div className="quick-chips">
                  <button type="button" className={`quick-chip${scheduleMode === 'now' ? ' is-on' : ''}`} onClick={() => chooseSchedule('now')}>Chạy ngay</button>
                  <button type="button" className={`quick-chip${scheduleMode === 'tomorrow8' ? ' is-on' : ''}`} onClick={() => chooseSchedule('tomorrow8')}>8:00 sáng mai</button>
                  <button type="button" className={`quick-chip${scheduleMode === 'tomorrow9' ? ' is-on' : ''}`} onClick={() => chooseSchedule('tomorrow9')}>9:00 sáng mai</button>
                  <button type="button" className={`quick-chip${scheduleMode === 'custom' ? ' is-on' : ''}`} onClick={() => chooseSchedule('custom')}>Chọn giờ khác</button>
                </div>
                {scheduleMode === 'custom' && (
                  <input type="datetime-local" className="stepper-input quick-datetime" value={form.schedule.slice(0, 16)} aria-label="Giờ bắt đầu"
                    onChange={event => patch({ schedule: event.target.value })} />
                )}
                <label className="quick-check">
                  <input type="checkbox" checked={form.useDailyStopTime} onChange={event => patch({ useDailyStopTime: event.target.checked })} />
                  <span>Dừng mỗi ngày lúc</span>
                  <input type="time" className="stepper-input quick-time" value={form.dailyStopTime} disabled={!form.useDailyStopTime} aria-label="Giờ dừng mỗi ngày"
                    onChange={event => patch({ dailyStopTime: event.target.value })} />
                </label>
                <div className="quick-hint">{form.useDailyStopTime ? 'Hôm sau chạy tiếp từ 8:00.' : 'Chạy tới khi hết danh sách hoặc chạm giới hạn ngày.'}</div>
                {form.scheduleType === 'weekly' && bridge.renderExtra('weekly')}
              </section>

              {renderKindOptions() && (
                <section className="quick-section">
                  <h3>6. {kind === 'facebook_group_post' ? 'Khi đăng bài' : kind === 'facebook_comment_seeding' ? 'Chọn bài để comment' : 'Tuỳ chọn Zalo'}</h3>
                  {kind === 'facebook_comment_seeding' && (
                    <div className="quick-speed">
                      <label><span>Số bài mỗi nhóm</span>
                        <input type="number" min={1} className="stepper-input quick-number" value={form.postsPerTarget}
                          onChange={event => patch({ postsPerTarget: Number(event.target.value) })} /></label>
                      <label><span>Chọn bài theo</span>
                        <select className="stepper-input" value={form.commentPostSort} onChange={event => patch({ commentPostSort: event.target.value })}>
                          <option value="recent_activity">Hoạt động gần đây</option>
                          <option value="new_posts">Bài mới</option>
                          <option value="most_relevant">Phù hợp nhất</option>
                        </select></label>
                    </div>
                  )}
                  <div className="quick-options">{renderKindOptions()}</div>
                </section>
              )}

              <section className="quick-section">
                <h3>Thêm khi cần</h3>
                <div className="quick-chips">
                  {extras.map(item => {
                    const on = item.on(form) || openExtras.includes(item.key)
                    return (
                      <button key={item.key} type="button" className={`quick-chip quick-extra${on ? ' is-on' : ''}`} title={item.desc}
                        onClick={() => toggleExtra(item, !on)}>{on ? '✓' : '+'} {item.label}</button>
                    )
                  })}
                </div>
                {shownExtras.map(item => (
                  <div key={item.key} className="quick-extra-block">
                    <div className="quick-extra-head">
                      <span><strong>{item.label}</strong> {item.desc}</span>
                      <button type="button" className="quick-chip-x" aria-label={`Bỏ ${item.label}`} onClick={() => toggleExtra(item, false)}><X size={12} /></button>
                    </div>
                    {item.key !== 'format' && item.key !== 'skipApproval' && item.key !== 'leavePending' && bridge.renderExtra(item.key)}
                  </div>
                ))}
              </section>
            </>
          )}
        </div>

        {kind && text && (
          <aside className="quick-view-side">
            <div className="quick-summary">
              <h4>Chiến dịch sẽ chạy như sau</h4>
              <p>{hasTargets
                ? `${text.verb} ${targetCount > 0 ? `${targetCount.toLocaleString('vi-VN')} ${text.unit}` : kind === 'zalo_message_friend' ? (friendScope === 'tagged_friends' ? 'bạn bè theo tag' : 'tất cả bạn bè') : 'data trong Nhóm data'}${accountNames.length ? ` bằng ${accountNames.join(', ')}` : ''}${accountNames.length > 1 && form.accountIds.length > 1 ? ', chia đều cho các tài khoản' : ''}, ${startText}.`
                : `Chưa có ${text.unit} nào. ${kind === 'zalo_message_group_member' ? 'Chọn nhóm Zalo' : text.paste && kind !== 'zalo_message_phone' ? 'Dán link nhóm' : 'Dán danh sách'} để bắt đầu.`}</p>
              <p>{mainLimit.dailyLimit > 0 && mainLimit.rateLimitCount > 0
                ? `Tối đa ${mainLimit.dailyLimit} ${text.noun} mỗi ngày và ${mainLimit.rateLimitCount} ${text.noun} trong mỗi ${mainLimit.rateLimitMinutes || 65} phút, nghỉ ${humanGap(Math.max(0, form.sleepBetweenActions || 0))} giữa 2 ${text.noun}.`
                : 'Chưa đủ tốc độ gửi.'}</p>
              <p>{stopText}{targetCount > 0 ? (days <= 1 ? 'Xong trong ngày.' : `Xong sau khoảng ${days} ngày.`) : ''}</p>
              {kind === 'facebook_comment_seeding' && <p>Mỗi nhóm {form.postsPerTarget} bài, chọn theo {form.commentPostSort === 'new_posts' ? 'bài mới' : form.commentPostSort === 'most_relevant' ? 'phù hợp nhất' : 'hoạt động gần đây'}.</p>}
              {previewVariant && (
                <div className="quick-preview">
                  <div className="quick-bubble">{previewOf(previewVariant, firstName)}</div>
                  <div className="quick-hint">
                    {kind === 'facebook_group_post' ? 'Bài đăng trong nhóm sẽ trông như trên.' : kind === 'facebook_comment_seeding' ? 'Comment dưới bài sẽ trông như trên.' : 'Người nhận đầu tiên sẽ thấy như trên.'}
                    {filledVariants.length > 1 ? ' Lần kế tiếp dùng cách viết 2.' : ''}
                  </div>
                </div>
              )}
            </div>
            <div className="quick-run">
              {bridge.renderSaveControls(scheduled ? 'Đặt lịch chạy' : 'Chạy chiến dịch', run)}
              <button type="button" className="btn btn-ghost" onClick={bridge.saveDraft} disabled={bridge.saving}>Lưu nháp</button>
              <div className="quick-hint">Ctrl Enter để chạy, Esc để đóng.</div>
            </div>
          </aside>
        )}
      </div>
    </div>
  )
}
