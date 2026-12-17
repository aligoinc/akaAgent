import { useId, useRef, useState } from 'react'
import type { AutoAccount } from '../../../../shared/types'
import type { CampaignActionDescriptor } from '../../../../shared/campaignActionDescriptors'
import { formatCampaignAccountActionState, type CampaignAccountActionDailyState } from '../../../../shared/campaignAccountActionSnapshot'
import { ACCOUNT_SEARCH_MIN_ITEMS, formatRangeCount, matchesSearchWords, normalizeSearchWords,
  selectionVisibilityText } from '../../../../shared/rangeSelection'
import { getAccountPlatformLabel } from '../../utils/accountLabels'
import { isAccountLoggedIn } from '../../../../shared/accountListView'
import { AccountLoadTags } from '../AccountLoad/AccountLoadTags'
import type { AccountCampaignLoadMap } from '../../hooks/useAccountCampaignLoad'
import './CampaignAccountPicker.css'

export interface CampaignAccountPickerGroup { key: string; name: string; accounts: AutoAccount[] }

/** Nhóm "Chưa có nhóm" của bộ chọn: tên nhóm này không phải tên nhóm tài khoản thật nên không dùng để tìm. */
const UNGROUPED_KEY = 'ungrouped'

interface Props {
  groups: CampaignAccountPickerGroup[]
  actions: CampaignActionDescriptor[]
  byAccount: Map<number, Map<string, CampaignAccountActionDailyState>>
  status: 'idle' | 'loading' | 'ready' | 'error'
  selectedIds: Set<number>
  singleSelection: boolean
  onSelect: (accountId: number, checked: boolean) => void
  onToggleGroup: (ids: number[]) => void
  getLoginStatusClass: (status: string) => string
  emptyMessage: string
  /** Ô tìm do form giữ (để nút "Chọn tất cả" của form chỉ áp cho nick đang hiện). Bỏ trống thì bộ chọn tự giữ. */
  query?: string
  onQueryChange?: (query: string) => void
  /** Số chiến dịch của từng nick; null / không truyền thì không hiện nhãn. */
  campaignLoad?: AccountCampaignLoadMap | null
}

/**
 * Tìm nick theo tên, số điện thoại / email đăng nhập, tên nhóm tài khoản, tên proxy đang gắn (bỏ dấu, nhiều từ).
 * Chỉ dùng các trường đã có sẵn trong danh sách tài khoản, không đọc thêm; không bao giờ tìm theo mật khẩu.
 */
export function accountMatchesPickerSearch(account: AutoAccount, query: string, groupName?: string | null): boolean {
  return matchesSearchWords(query, account.name, account.zaloDisplayName, account.username, account.zaloPhone,
    groupName, account.accountGroupName, account.proxyName)
}

/** Ô tìm chỉ hiện khi có từ 9 nick; trả chữ tìm đang có hiệu lực ('' khi không tìm). */
export function activeAccountPickerQuery(totalAccounts: number, query: string): string {
  return totalAccounts >= ACCOUNT_SEARCH_MIN_ITEMS && normalizeSearchWords(query) ? query : ''
}

/** Các nhóm sau khi lọc theo chữ tìm (bỏ nhóm không còn nick nào). Chữ tìm rỗng thì trả nguyên các nhóm có nick. */
export function filterAccountPickerGroups(groups: CampaignAccountPickerGroup[], query: string): CampaignAccountPickerGroup[] {
  const nonEmpty = groups.filter(group => group.accounts.length > 0)
  if (!normalizeSearchWords(query)) return nonEmpty
  return nonEmpty
    .map(group => ({
      ...group,
      accounts: group.accounts.filter(account =>
        accountMatchesPickerSearch(account, query, group.key === UNGROUPED_KEY ? null : group.name))
    }))
    .filter(group => group.accounts.length > 0)
}

const countPickerAccounts = (groups: CampaignAccountPickerGroup[]) => groups.reduce((sum, group) => sum + group.accounts.length, 0)

/** Bộ chọn đang lọc theo chữ tìm (ô tìm đang hiện và có chữ). */
export function accountPickerSearchActive(groups: CampaignAccountPickerGroup[], query: string): boolean {
  return activeAccountPickerQuery(countPickerAccounts(groups), query) !== ''
}

/** Mã các nick đang hiện trong bộ chọn (đúng luật ô tìm của bộ chọn: chỉ lọc khi có từ 9 nick). */
export function visibleAccountPickerIds(groups: CampaignAccountPickerGroup[], query: string): number[] {
  return filterAccountPickerGroups(groups, activeAccountPickerQuery(countPickerAccounts(groups), query))
    .flatMap(group => group.accounts.map(account => account.id))
}

interface SelectAllProps {
  /** Mọi nick chọn được (thứ tự như danh sách). */
  allIds: number[]
  /** Nick đang hiện trong bộ chọn; bằng `allIds` khi không tìm. */
  visibleIds: number[]
  selectedIds: Set<number>
  /** Đang tìm (ô tìm có chữ và đang hiện). */
  searching: boolean
  /** Nhận hàm tính danh sách mã đã chọn mới từ danh sách cũ. */
  onChange: (next: (previous: number[]) => number[]) => void
}

/**
 * Nút "Chọn tất cả" cạnh nhãn Tài khoản của form chiến dịch. Đang tìm thì chỉ chọn / bỏ chọn nick đang hiện,
 * nick đã tích bị lọc khuất giữ nguyên.
 */
export function CampaignAccountSelectAllButton({ allIds, visibleIds, selectedIds, searching, onChange }: SelectAllProps) {
  const style = { padding: '2px 8px', fontSize: '12px', height: 'auto' }
  if (!searching) {
    const allSelected = allIds.length > 0 && allIds.every(id => selectedIds.has(id))
    return (
      <button type="button" className="btn btn-ghost" style={style} data-account-select-all="all"
        onClick={() => onChange(() => (allSelected ? [] : [...allIds]))}>
        {allSelected ? 'Bỏ chọn tất cả' : 'Chọn tất cả'}
      </button>
    )
  }
  if (visibleIds.length === 0) return null
  const visibleSelected = visibleIds.every(id => selectedIds.has(id))
  const count = formatRangeCount(visibleIds.length)
  return (
    <button type="button" className="btn btn-ghost" style={style} data-account-select-all="visible"
      onClick={() => {
        const visible = new Set(visibleIds)
        onChange(previous => visibleSelected
          ? previous.filter(id => !visible.has(id))
          : Array.from(new Set([...previous, ...visibleIds])))
      }}>
      {visibleSelected ? `Bỏ chọn ${count} nick đang hiện` : `Chọn ${count} nick đang hiện`}
    </button>
  )
}

export default function CampaignAccountPicker({ groups, actions, byAccount, status, selectedIds,
  singleSelection, onSelect, onToggleGroup, getLoginStatusClass, emptyMessage, query: controlledQuery, onQueryChange, campaignLoad = null }: Props) {
  const [ownQuery, setOwnQuery] = useState('')
  const searchId = useId()
  const searchRef = useRef<HTMLInputElement>(null)
  const rawQuery = controlledQuery ?? ownQuery
  const setQuery = (value: string) => { if (onQueryChange) onQueryChange(value); else setOwnQuery(value) }
  const allGroups = groups.filter(group => group.accounts.length > 0)
  if (allGroups.length === 0) return <div className="campaign-account-picker-empty">{emptyMessage}</div>
  const totalAccounts = allGroups.reduce((sum, group) => sum + group.accounts.length, 0)
  const showSearch = totalAccounts >= ACCOUNT_SEARCH_MIN_ITEMS
  const query = activeAccountPickerQuery(totalAccounts, rawQuery)
  const visibleGroups = filterAccountPickerGroups(allGroups, query)
  const visibleCount = visibleGroups.reduce((sum, group) => sum + group.accounts.length, 0)
  const selectedCount = allGroups.reduce((sum, group) => sum + group.accounts.filter(account => selectedIds.has(account.id)).length, 0)
  const selectedVisible = visibleGroups.reduce((sum, group) => sum + group.accounts.filter(account => selectedIds.has(account.id)).length, 0)
  const clearSearch = () => {
    setQuery('')
    searchRef.current?.focus()
  }
  const searchBar = showSearch && (
    <div className="campaign-account-picker-search">
      <input ref={searchRef} id={searchId} type="search" className="stepper-input" value={rawQuery}
        placeholder="Tìm tài khoản" aria-label="Tìm tài khoản" autoComplete="off" spellCheck={false} autoFocus
        onChange={event => setQuery(event.target.value)}
        onKeyDown={event => {
          // Enter trong ô tìm không gửi form; Esc xoá chữ tìm trước, lần sau mới tới nơi khác.
          if (event.key === 'Enter') event.preventDefault()
          if (event.key === 'Escape' && rawQuery) {
            event.preventDefault()
            event.stopPropagation()
            setQuery('')
          }
        }} />
      {query && selectedCount > selectedVisible && (
        <span className="campaign-account-picker-hidden-note" role="status">
          {selectionVisibilityText(selectedCount, visibleCount)}
        </span>
      )}
    </div>
  )
  if (visibleCount === 0) {
    return (
      <div className="campaign-account-picker-wrap">
        {searchBar}
        <div className="campaign-account-picker-empty campaign-account-picker-no-match" role="status">
          <span>Không tìm thấy tài khoản nào khớp.</span>
          <button type="button" className="btn btn-ghost btn-sm" onClick={clearSearch}>Xoá tìm kiếm</button>
        </div>
      </div>
    )
  }
  return (
    <div className="campaign-account-picker-wrap">
      {searchBar}
      <div className="campaign-account-picker-scroll">
        <table className="campaign-account-picker">
          {actions.length > 0 && <thead>
            <tr>
              <th rowSpan={2} scope="col">Tài khoản</th>
              <th colSpan={actions.length} className="campaign-account-picker-caption">Số lượt đã chạy hôm nay</th>
            </tr>
            <tr>{actions.map(action => <th key={action.code} scope="col">{action.name}</th>)}</tr>
          </thead>}
          {visibleGroups.map(group => <tbody key={group.key}>
            <tr className="campaign-account-picker-group">
              <td colSpan={actions.length + 1}>
                <label className="account-checkbox-option account-select-group-row">
                  {!singleSelection && <input type="checkbox"
                    aria-label={query ? `Chọn ${group.accounts.length} nick đang hiện của nhóm ${group.name}` : undefined}
                    checked={group.accounts.every(account => selectedIds.has(account.id))}
                    onChange={() => onToggleGroup(group.accounts.map(account => account.id))} />}
                  <span>{group.name} ({group.accounts.length})</span>
                </label>
              </td>
            </tr>
            {group.accounts.map(account => {
              const isSms = account.flatformType === 'sms'
              const identity = isSms ? account.name : `${account.name} — ${getAccountPlatformLabel(account)} (${account.loginStatus || '-'})`
              return <tr key={account.id} data-account-id={account.id} className="campaign-account-picker-row">
                <td>
                  <label className="account-checkbox-option account-select-account-row">
                    <input type={singleSelection ? 'radio' : 'checkbox'}
                      name={singleSelection ? 'account-selection' : undefined}
                      aria-label={`Chọn tài khoản ${account.name}`}
                      checked={selectedIds.has(account.id)}
                      onChange={event => onSelect(account.id, event.target.checked)} />
                    <span className="account-select-account-label" title={identity}>
                      <span className="campaign-account-picker-identity">
                        <span className="account-select-account-name">{account.name}</span>
                        {account.flatformType === 'zalo' && <span className="account-select-login-status"> — {getAccountPlatformLabel(account)}</span>}
                      </span>
                      {!isSms && <span className={`account-select-login-status campaign-account-picker-login ${getLoginStatusClass(account.loginStatus || '')}`}>
                        ({account.loginStatus || '-'})
                      </span>}
                    </span>
                  </label>
                  {campaignLoad?.has(account.id) && <div className="campaign-account-picker-load">
                    <AccountLoadTags load={campaignLoad.get(account.id)}
                      needsLogin={!isAccountLoggedIn(account)} />
                  </div>}
                </td>
                {actions.map(action => {
                  const row = byAccount.get(account.id)?.get(action.code)
                  const title = row ? `${action.name}: ${formatCampaignAccountActionState(row)}`
                    : status === 'loading' ? 'Đang tải số liệu' : status === 'error' ? 'Chưa tải được số liệu' : 'Không có số liệu cho hành động này'
                  return <td key={action.code} className="campaign-account-picker-action" title={title}>
                    {row ? <>
                      <span>{row.dailyActionCount} - </span>
                      <span className={row.isDisable ? 'is-limited' : 'is-normal'}>
                        {row.isDisable ? 'Bị giới hạn' : 'Bình thường'}
                        {row.isDisable && row.remainingMinutes !== null ? ` - Còn ${row.remainingMinutes} phút` : ''}
                      </span>
                    </> : <span className="is-unavailable">—</span>}
                  </td>
                })}
              </tr>
            })}
          </tbody>)}
        </table>
        {actions.length > 0 && <div className="campaign-account-picker-note" role="status">
          {status === 'loading' ? 'Đang tải số lượt hôm nay và trạng thái hành động…'
            : status === 'error' ? 'Chưa tải được số liệu. Đóng và mở lại form để thử lại.'
              : 'Số lượt và trạng thái được lấy lúc mở form.'}
        </div>}
      </div>
    </div>
  )
}
