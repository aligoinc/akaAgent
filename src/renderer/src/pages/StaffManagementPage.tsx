import { AppAccessToggle } from '../components/AppAccessToggle'
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { Building2, Check, ChevronLeft, ChevronRight, Clock3, Copy, FolderTree, Info, Lock, LockKeyhole, LockOpen, Monitor, Pencil, Plus, RefreshCw, Search, ShieldCheck, UserRound, X } from 'lucide-react'
import { canManageStaff, staffErrorMessage, type ManagedStaff, type StaffDevice, type StaffGroup, type StaffPage, type StaffQuery } from '../../../shared/staffManagement'
import { useAuthStore } from '../stores/authStore'
import '../components/StaffManagement/staffManagement.css'

const api = () => window.electronAPI.staffManagement
const statusLabels = { active: 'Đang hoạt động', locked: 'Tạm khóa', expired: 'Hết hạn' }
const date = (value: string | null) => value ? new Intl.DateTimeFormat('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', day: '2-digit', month: '2-digit', year: 'numeric' }).format(new Date(value)) : '—'
const versionTargets = (rows: ManagedStaff[]) => rows.map(row => ({ id: row.id, expectedVersion: row.version }))
const groupName = (row: StaffGroup, organizationName: string) => row.parentId === null ? organizationName : row.name
type Editor = { kind: 'group'; row?: StaffGroup; parentId?: number } | { kind: 'staff'; row?: ManagedStaff; groupId?: number } | { kind: 'status' | 'device'; rows: ManagedStaff[] }

function orderedGroups(groups: StaffGroup[]): { row: StaffGroup; depth: number }[] {
  const result: { row: StaffGroup; depth: number }[] = []
  const visited = new Set<number>()
  const visit = (row: StaffGroup, depth: number) => {
    if (visited.has(row.id)) return
    visited.add(row.id)
    result.push({ row, depth })
    groups.filter(child => child.parentId === row.id).forEach(child => visit(child, depth + 1))
  }
  groups.filter(row => row.parentId === null || !groups.some(parent => parent.id === row.parentId)).forEach(row => visit(row, 0))
  groups.forEach(row => visit(row, 0))
  return result
}

function Dialog({ title, subtitle, kind, children, onClose, busy }: {
  title: string; subtitle: string; kind: Editor['kind']; children: ReactNode; onClose: () => void; busy: boolean
}) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null
    const firstField = ref.current?.querySelector<HTMLElement>('input:not(:disabled):not([readonly]),select:not(:disabled)')
    ;(firstField || ref.current?.querySelector<HTMLElement>('button:not(:disabled)'))?.focus()
    return () => { if (previous?.isConnected) previous.focus() }
  }, [])
  return <div className="sm-overlay" onMouseDown={event => { if (event.target === event.currentTarget && !busy) onClose() }}>
    <div className={`sm-dialog sm-dialog-${kind}`} ref={ref} role="dialog" aria-modal="true" aria-labelledby="sm-dialog-title" aria-describedby="sm-dialog-subtitle" onKeyDown={event => {
      if (event.key === 'Escape' && !busy) { event.stopPropagation(); onClose() }
      if (event.key !== 'Tab') return
      const nodes = Array.from(ref.current?.querySelectorAll<HTMLElement>('button:not(:disabled),input:not(:disabled),select:not(:disabled),[tabindex="0"]') || [])
      const first = nodes[0], last = nodes[nodes.length - 1]
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus() }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus() }
    }}>
      <header>
        <span className="sm-dialog-icon">{kind === 'group' ? <FolderTree size={15} /> : kind === 'device' ? <Monitor size={15} /> : <UserRound size={15} />}</span>
        <div className="sm-dialog-heading"><h2 id="sm-dialog-title">{title}</h2><p id="sm-dialog-subtitle">{subtitle}</p></div>
        <button className="sm-icon" type="button" aria-label="Đóng" disabled={busy} onClick={onClose}><X size={16} /></button>
      </header>
      {children}
    </div>
  </div>
}

function StaffEditor({ editor, data, onClose, onSaved }: { editor: Editor; data: StaffPage; onClose: () => void; onSaved: () => void }) {
  const groups = orderedGroups(data.groups)
  const root = data.groups.find(row => row.parentId === null)
  const [name, setName] = useState(editor.kind === 'staff' || editor.kind === 'group' ? editor.row?.name || '' : '')
  const [phone, setPhone] = useState(editor.kind === 'staff' ? editor.row?.phone || '' : '')
  const [group, setGroup] = useState(editor.kind === 'staff'
    ? String(editor.row?.groupIds[0] ?? editor.groupId ?? groups[0]?.row.id ?? '')
    : editor.kind === 'group' ? String(editor.row?.parentId ?? editor.parentId ?? root?.id ?? '') : '')
  // Một người hoặc cả nhóm cùng trạng thái thì chọn sẵn trạng thái ngược lại (thao tác hay gặp nhất là khóa / mở khóa).
  const [isActive, setIsActive] = useState(editor.kind === 'status' && editor.rows.length > 0 && editor.rows.every(row => row.isActive) ? false : true)
  const [isDepartmentManager, setIsDepartmentManager] = useState(editor.kind === 'staff'
    && !!editor.row?.managerGroupIds?.includes(editor.row.groupIds[0]))
  const [devices, setDevices] = useState<StaffDevice[] | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [retryOnly, setRetryOnly] = useState(false)
  const requestId = useRef(crypto.randomUUID())
  const inFlight = useRef(false)
  const alive = useRef(true)
  useEffect(() => { alive.current = true; return () => { alive.current = false } }, [])
  const prepare = async () => {
    if (editor.kind !== 'device' || inFlight.current) return
    inFlight.current = true; setBusy(true); setError('')
    try { const response = await api().prepareDevices(editor.rows.map(row => row.id)); if (alive.current) setDevices(response.items) }
    catch (reason) { if (alive.current) setError(staffErrorMessage(reason)) }
    finally { inFlight.current = false; if (alive.current) setBusy(false) }
  }
  useEffect(() => { void prepare() }, [])
  const blockedParents = new Set<number>()
  if (editor.kind === 'group' && editor.row) {
    blockedParents.add(editor.row.id)
    for (let i = 0; i < data.groups.length; i++) for (const row of data.groups) if (row.parentId && blockedParents.has(row.parentId)) blockedParents.add(row.id)
  }
  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (inFlight.current) return
    inFlight.current = true; setBusy(true); setError('')
    try {
      if (editor.kind === 'group') await api().saveGroup({ id: editor.row?.id, name: name.trim(), parentId: group ? Number(group) : null, expectedVersion: editor.row?.version, requestId: requestId.current })
      if (editor.kind === 'staff') await api().saveStaff({ id: editor.row?.id, name: name.trim(), phone, groupId: Number(group), isDepartmentManager, expectedVersion: editor.row?.version, requestId: requestId.current })
      if (editor.kind === 'status') await api().setStatus({ targets: versionTargets(editor.rows), isActive, requestId: requestId.current })
      if (editor.kind === 'device' && devices) await api().resetDevices({ targets: devices.map(row => ({ id: row.id, expectedVersion: row.version })), requestId: requestId.current })
      if (alive.current) onSaved()
    } catch (reason) {
      if (!alive.current) return
      const message = staffErrorMessage(reason)
      setError(message)
      const uncertain = message.includes('Không thể xác nhận')
      setRetryOnly(uncertain)
      if (!uncertain) requestId.current = crypto.randomUUID()
    } finally { inFlight.current = false; if (alive.current) setBusy(false) }
  }
  const title = editor.kind === 'group' ? `${editor.row ? 'Sửa' : 'Thêm'} phòng ban`
    : editor.kind === 'staff' ? `${editor.row ? 'Sửa' : 'Thêm'} nhân viên`
      : editor.kind === 'status' ? 'Đổi trạng thái' : 'Đổi máy'
  const subtitle = editor.kind === 'group' ? 'Phòng ban dùng để phân công và lọc danh sách nhân viên'
    : editor.kind === 'staff' ? editor.row ? 'Cập nhật thông tin nhân viên' : 'Đăng nhập và hạn sử dụng được tạo tự động'
      : editor.rows.length > 1 ? `Áp dụng cho ${editor.rows.length} nhân viên đã chọn`
        : `${editor.rows[0].name} · ${editor.rows[0].username}`
  const newExpiry = new Date(`${data.organization.today}T00:00:00+07:00`)
  newExpiry.setUTCDate(newExpiry.getUTCDate() + data.organization.staffDurationDays + 1)
  const existingStaff = editor.kind === 'staff' ? editor.row : undefined
  const otherManagers = (data.groups.find(row => row.id === Number(group))?.managers || []).filter(manager => manager.id !== existingStaff?.id)
  const freeSeats = data.organization.appAccessSeparate ? data.organization.appAccessQuotas?.akaAgent.remaining ?? 0 : Math.max(0, data.organization.maxStaff - data.organization.staffCount)
  const expiryNote = !data.organization.useStaffExpiration
    ? `Đang dùng hạn tổ chức: ${date(data.organization.expirationDate)}.`
    : existingStaff && !existingStaff.expirationDate
      ? 'Nhân viên chưa có hạn riêng nên dùng hạn tổ chức.'
      : 'Đang dùng hạn nhân viên. Nhân viên còn hạn vẫn cần gói sản phẩm tương ứng còn hiệu lực.'
  return <Dialog title={title} subtitle={subtitle} kind={editor.kind} onClose={onClose} busy={busy}>
    <form onSubmit={submit}>
      <div className="sm-dialog-body">
        {editor.kind === 'group' && <fieldset disabled={busy || retryOnly}>
          <label><span>Tên phòng ban <span className="sm-required">*</span></span>
            <input required maxLength={200} value={name} onChange={event => setName(event.target.value)} placeholder="Nhập tên phòng ban…" />
          </label>
          <label><span>Phòng ban cấp trên <span className="sm-required">*</span></span>
            <select value={group} onChange={event => setGroup(event.target.value)}>
              {!root && <option value="">{data.organization.name} (trực thuộc tổ chức)</option>}
              {groups.filter(({ row }) => !blockedParents.has(row.id)).map(({ row, depth }) =>
                <option key={row.id} value={row.id}>{'— '.repeat(depth)}{groupName(row, data.organization.name)}{row.parentId === null ? ' (trực thuộc tổ chức)' : ''}</option>)}
            </select>
          </label>
          <p className="sm-field-help">Không được chọn chính phòng ban này hoặc phòng ban con của nó.</p>
        </fieldset>}
        {editor.kind === 'staff' && <fieldset disabled={busy || retryOnly}>
          <div className="sm-form-grid">
            <label><span>Tên nhân viên <span className="sm-required">*</span></span>
              <input required maxLength={200} value={name} onChange={event => setName(event.target.value)} placeholder="Nhập họ tên nhân viên…" />
            </label>
            <label><span>Số điện thoại <span className="sm-required">*</span></span>
              <input className="sm-mono" required type="tel" maxLength={20} value={phone} onChange={event => setPhone(event.target.value)} placeholder="Nhập số điện thoại…" />
            </label>
          </div>
          <div>
            <div id="sm-staff-department-label" className="sm-field-label">Phòng ban <span className="sm-required">*</span></div>
            <div className="sm-department-chips" role="radiogroup" aria-labelledby="sm-staff-department-label">
              {groups.map(({ row }) => <label key={row.id} className="sm-radio-chip">
                <input required type="radio" name="staff-department" value={row.id} checked={group === String(row.id)} onChange={event => setGroup(event.target.value)} />
                <span>{groupName(row, data.organization.name)}{row.parentId === null ? ' · Tổ chức' : ''}</span>
              </label>)}
            </div>
          </div>
          <label className={`sm-manager-option ${isDepartmentManager ? 'sm-manager-selected' : ''}`}>
            <input type="checkbox" checked={isDepartmentManager} aria-label="Là trưởng phòng" aria-describedby="sm-manager-help" onChange={event => setIsDepartmentManager(event.target.checked)} />
            <span><strong>Là trưởng phòng</strong><small id="sm-manager-help">{otherManagers.length
              ? `${otherManagers.map(manager => manager.name).join(', ')} hiện là trưởng phòng. ${isDepartmentManager ? 'Lưu sẽ chuyển quyền trưởng phòng sang nhân viên này.' : 'Bật lựa chọn này để thay trưởng phòng hiện tại.'}`
              : 'Mỗi phòng có tối đa một trưởng phòng.'}</small></span>
          </label>
          <p className="sm-field-help">Trưởng phòng xem được hội thoại của phòng và phòng con trong Chat khi có quyền trên tài khoản Zalo. Quyền này không cấp admin tổ chức.</p>
          <section className="sm-info-card sm-login-card" aria-labelledby="sm-login-info-title">
            <h3 id="sm-login-info-title"><LockKeyhole size={14} />Thông tin đăng nhập — {existingStaff ? 'giữ nguyên' : 'tự động tạo'}</h3>
            <div className="sm-form-grid">
              <div><label>Tên đăng nhập
                <input readOnly className="sm-mono" aria-describedby="sm-username-help" value={existingStaff?.username || `${data.organization.id}.${phone.replace(/[^\d+]/g, '').replace(/^\+?84/, '0')}`} />
              </label><p id="sm-username-help" className="sm-field-help">{existingStaff ? 'Không thay đổi khi sửa số điện thoại' : 'Mã tổ chức, dấu chấm, rồi số điện thoại'}</p></div>
              <div><label>Mật khẩu
                <input readOnly className="sm-mono" aria-describedby="sm-password-help" value={existingStaff ? '••••••' : '123456'} />
              </label><p id="sm-password-help" className="sm-field-help">{existingStaff ? 'Giữ nguyên mật khẩu hiện tại' : 'Mặc định, nhân viên tự đổi sau khi đăng nhập'}</p></div>
            </div>
          </section>
          <section className="sm-info-card sm-expiry-card" aria-labelledby="sm-expiry-info-title">
            <h3 id="sm-expiry-info-title"><Clock3 size={14} />Hạn sử dụng — {existingStaff ? 'giữ nguyên' : 'tự động tạo'}</h3>
            <dl>
              <div><dt>Ngày tạo</dt><dd>{date(existingStaff?.createdAt || `${data.organization.today}T00:00:00+07:00`)}</dd></div>
              {!existingStaff && <>
                <div><dt>Số ngày sử dụng của tổ chức</dt><dd>{data.organization.staffDurationDays} ngày</dd></div>
                <div><dt>Công thức</dt><dd>Ngày tạo + {data.organization.staffDurationDays} + 1</dd></div>
              </>}
              <div className="sm-expiry-value"><dt>{existingStaff ? 'Hạn nhân viên' : 'Hạn nhân viên dự kiến'}</dt><dd>{date(existingStaff ? existingStaff.expirationDate : newExpiry.toISOString())}</dd></div>
              {existingStaff && <div><dt>Hạn sử dụng hiệu lực</dt><dd>{date(existingStaff.effectiveExpirationDate)}</dd></div>}
            </dl>
            <p>{expiryNote}{!existingStaff && ' Hạn chính thức được tính khi tạo nhân viên.'}</p>
          </section>
          {!existingStaff && <div className="sm-note"><Info size={14} /><span>Còn {freeSeats}/{data.organization.maxStaff} chỗ của tổ chức.</span></div>}
        </fieldset>}
        {editor.kind === 'status' && <>
          <fieldset className="sm-status-options" disabled={busy || retryOnly}>
            <legend className="sm-sr-only">Trạng thái nhân viên</legend>
            {([true, false] as const).map(active => <label key={String(active)} className={`sm-status-option sm-status-${active ? 'active' : 'locked'}`}>
              <input type="radio" name="staff-status" value={String(active)} checked={isActive === active} onChange={() => setIsActive(active)} />
              <span className="sm-status-option-body"><i className="sm-status-dot" /><span><strong>{active ? statusLabels.active : statusLabels.locked}</strong><small>{active ? 'Được đăng nhập và chạy tác vụ khi còn hạn sử dụng' : 'Không đăng nhập được, dữ liệu vẫn giữ nguyên'}</small></span><span className="sm-radio-check"><Check size={12} /></span></span>
            </label>)}
          </fieldset>
          <div className="sm-note"><Info size={14} /><span>Hết hạn được tính tự động. Không thể tự khóa hoặc khóa admin hoạt động cuối cùng.</span></div>
        </>}
        {editor.kind === 'device' && <>
          {devices ? <ul className="sm-device-list">{devices.map(row => <li key={row.id}>
            <span className="sm-dialog-icon"><Monitor size={15} /></span>
            <div><strong>{row.name}</strong><span>{row.isBound ? row.label || 'Đã liên kết máy' : 'Chưa liên kết máy'}{row.isBound && row.platform ? ` · ${row.platform}` : ''}</span></div>
            <span className={`sm-badge ${row.isBound ? 'sm-badge-green' : ''}`}>{row.isBound ? 'Đã liên kết' : 'Chưa liên kết'}</span>
          </li>)}</ul> : <p role="status">{busy ? 'Đang kiểm tra liên kết máy…' : 'Chưa tải được liên kết máy.'}</p>}
          {!devices && !busy && <button type="button" onClick={() => void prepare()}>Tải lại liên kết</button>}
          <div className="sm-note sm-note-warning"><Info size={14} /><span>Gỡ liên kết để nhân viên đăng nhập trên máy mới. Không trừ lượt đổi máy; phiên đang mở tiếp tục hoạt động.</span></div>
        </>}
        {error && <div className="sm-error" role="alert">{error}</div>}
        {retryOnly && <p className="sm-muted">Bấm thử lại để xác nhận cùng yêu cầu. Các giá trị được giữ nguyên để tránh thực hiện hai lần.</p>}
      </div>
      <footer>
        <span>{editor.kind === 'staff' && !existingStaff ? 'Kiểm tra trùng SĐT và số lượng nhân viên trước khi lưu' : ''}</span>
        <button type="button" disabled={busy} onClick={onClose}>Hủy</button>
        <button className="sm-primary" type="submit" disabled={busy || (editor.kind === 'device' && !devices)}>
          {busy ? 'Đang xử lý…' : retryOnly ? 'Thử lại cùng yêu cầu' : editor.kind === 'device' ? 'Xác nhận đổi máy' : editor.kind === 'status' ? 'Cập nhật trạng thái' : 'Lưu'}
        </button>
      </footer>
    </form>
  </Dialog>
}

const PAGE_SIZE = 100
const statusFilters = ['all', 'active', 'locked', 'expired'] as const

function expiryLine(row: ManagedStaff): { text: string; tone: '' | 'sm-soon' | 'sm-expired' } {
  if (row.status === 'expired') return { text: 'Đã hết hạn', tone: 'sm-expired' }
  if (row.daysRemaining === null) return { text: '', tone: '' }
  return { text: `Còn ${row.daysRemaining} ngày`, tone: row.daysRemaining <= 15 ? 'sm-soon' : '' }
}

export default function StaffManagementPage() {
  const user = useAuthStore(state => state.user)
  const allowed = canManageStaff(user)
  const [data, setData] = useState<StaffPage | null>(null)
  const [query, setQuery] = useState<StaffQuery>({ page: 0, status: 'all', groupId: null, search: '' })
  const [search, setSearch] = useState('')
  const [revision, setRevision] = useState(0)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [selected, setSelected] = useState<Set<number>>(new Set())
  const [editor, setEditor] = useState<Editor | null>(null)
  const [secrets, setSecrets] = useState<Record<number, string>>({})
  const [revealing, setRevealing] = useState<Set<number>>(new Set())
  const generation = useRef(0)
  const secretRequests = useRef(new Map<number, symbol>())
  const selectAll = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (!notice) return
    const timer = setTimeout(() => setNotice(''), 3200)
    return () => clearTimeout(timer)
  }, [notice, revision])
  useEffect(() => {
    const timer = setTimeout(() => setQuery(previous => previous.search === search.trim() ? previous : { ...previous, search: search.trim(), page: 0 }), 250)
    return () => clearTimeout(timer)
  }, [search])
  useEffect(() => {
    const current = ++generation.current
    secretRequests.current.clear(); setSecrets({}); setRevealing(new Set()); setSelected(new Set()); setLoading(true); setError('')
    if (!allowed) { setData(null); setEditor(null); return }
    api().list(query).then(response => {
      if (generation.current !== current) return
      if (!response.items.length && response.total && (query.page || 0) > 0) { setQuery(previous => ({ ...previous, page: 0 })); return }
      setData(response)
    }).catch(reason => { if (generation.current === current) { setData(null); setError(staffErrorMessage(reason)) } })
      .finally(() => { if (generation.current === current) setLoading(false) })
    return () => { generation.current++; secretRequests.current.clear() }
  }, [query, revision, allowed])
  useEffect(() => { if (selectAll.current) selectAll.current.indeterminate = selected.size > 0 && selected.size !== data?.items.length }, [selected, data])
  const changeQuery = (patch: StaffQuery) => { setSecrets({}); secretRequests.current.clear(); setQuery(previous => ({ ...previous, page: 0, ...patch })) }
  const reveal = async (row: ManagedStaff) => {
    if (secrets[row.id] !== undefined || revealing.has(row.id)) {
      secretRequests.current.delete(row.id)
      setSecrets(previous => { const next = { ...previous }; delete next[row.id]; return next })
      setRevealing(previous => { const next = new Set(previous); next.delete(row.id); return next }); return
    }
    const token = Symbol(), current = generation.current
    secretRequests.current.set(row.id, token)
    setRevealing(previous => new Set(previous).add(row.id))
    try {
      const result = await api().revealPassword(row.id)
      if (current === generation.current && secretRequests.current.get(row.id) === token) setSecrets(previous => ({ ...previous, [row.id]: result.password }))
    } catch (reason) { if (current === generation.current && secretRequests.current.get(row.id) === token) setError(staffErrorMessage(reason)) }
    finally { if (current === generation.current && secretRequests.current.get(row.id) === token) { secretRequests.current.delete(row.id); setRevealing(previous => { const next = new Set(previous); next.delete(row.id); return next }) } }
  }
  const copy = async (value: string, label: string) => {
    try { await navigator.clipboard.writeText(value); setNotice(`Đã chép ${label}.`) }
    catch { setError(`Không chép được ${label}. Hãy bôi đen rồi chép bằng tay.`) }
  }
  if (!allowed) return null
  const rows = data?.items || []
  const selectedRows = rows.filter(row => selected.has(row.id))
  const organization = data?.organization
  const selectedGroup = data?.groups.find(row => row.id === query.groupId && row.parentId !== null)
  const quotaFull = !!organization && (organization.appAccessSeparate ? organization.appAccessQuotas?.akaAgent.remaining === 0 : organization.staffCount >= organization.maxStaff)
  const openEditor = (value: Editor) => { setNotice(''); setEditor(value) }
  const pickGroup = (id: number | null) => { if (!loading) changeQuery({ groupId: id }) }
  const page = query.page || 0
  const total = data?.total || 0
  const pageCount = Math.max(1, Math.ceil(total / PAGE_SIZE))
  const filtered = !!query.search || query.status !== 'all' || !!selectedGroup
  const departments = data ? orderedGroups(data.groups) : []
  const rootGroup = data?.groups.find(row => row.parentId === null)
  const departmentCount = data?.groups.filter(row => row.parentId !== null).length || 0
  const columnCount = organization?.appAccessSeparate ? 8 : 7
  const clearFilters = () => { setSearch(''); changeQuery({ search: '', status: 'all', groupId: null }) }
  const toggleRow = (id: number, checked: boolean) => setSelected(previous => { const next = new Set(previous); if (checked) next.add(id); else next.delete(id); return next })
  return <main className="staff-management" aria-label="Quản lý nhân viên">
    <div className="sm-page-heading">
      <div className="sm-page-identity">
        <h1>Quản lý nhân viên</h1>
        <p>{organization ? `${organization.name} · mã tổ chức ${organization.id}` : 'Đang tải thông tin tổ chức…'}</p>
      </div>
      {organization && <div className="sm-summary">
        {!organization.appAccessSeparate && <div className="sm-summary-card"><span>Nhân viên</span><strong>{organization.staffCount} / {organization.maxStaff}</strong><i /><span className={`sm-badge ${quotaFull ? 'sm-badge-red' : 'sm-badge-green'}`}>{quotaFull ? 'Đã đầy' : `Còn ${organization.maxStaff - organization.staffCount} chỗ`}</span></div>}
        {organization.appAccessSeparate && (['akaAgent', 'akaChat'] as const).map(app => {
          const quota = organization.appAccessQuotas?.[app]
          return <div className="sm-summary-card" key={app}><span>{app}</span><strong>{quota?.used ?? 0} / {quota?.limit ?? '∞'}</strong>{quota?.overLimit && <span className="sm-badge sm-badge-red">Vượt mức</span>}</div>
        })}
        <div className="sm-summary-card"><span>Hạn dùng tính theo</span><strong className="sm-mode-badge">{!organization.useStaffExpiration ? `Hạn của tổ chức · ${date(organization.expirationDate)}` : 'Hạn của nhân viên'}</strong></div>
      </div>}
      <button className="sm-reload" aria-label="Tải lại" title="Tải lại" disabled={loading} onClick={() => setRevision(value => value + 1)}><RefreshCw size={16} /></button>
    </div>
    {error && <div className="sm-error" role="alert"><span>{error}</span><button className="sm-error-retry" onClick={() => setRevision(value => value + 1)}>Thử lại</button></div>}
    {notice && <div className="sm-success" role="status"><Check size={16} />{notice}<button className="sm-icon" aria-label="Ẩn thông báo" onClick={() => setNotice('')}><X size={14} /></button></div>}
    <div className="sm-layout">
      <aside className="sm-panel sm-departments" aria-labelledby="sm-department-title">
        <div className="sm-panel-title">
          <h2 id="sm-department-title">Phòng ban</h2>
          <span className="sm-count">{departmentCount}</span>
          <button className="sm-add-department" disabled={!data || loading} aria-label="Thêm phòng ban" title="Thêm phòng ban" onClick={() => openEditor({ kind: 'group', parentId: selectedGroup?.id })}><Plus size={14} />Thêm</button>
        </div>
        <ul className="sm-department-list" aria-label="Lọc nhân viên theo phòng ban">
          {organization && <li className={!selectedGroup ? 'sm-department-current' : undefined}>
            <button className="sm-department-pick" aria-pressed={!selectedGroup} disabled={loading} onClick={() => pickGroup(null)}>
              <Building2 size={15} className="sm-department-icon" />
              <span className="sm-department-text"><span className="sm-department-label">Toàn tổ chức</span><small>{organization.name}</small>
                {!!rootGroup?.managers?.length && <small className="sm-department-manager"><UserRound size={11} />Trưởng phòng: {rootGroup.managers.map(manager => manager.name).join(', ')}</small>}</span>
              <span className="sm-department-count" aria-label={`${organization.staffCount} nhân viên`}>{organization.staffCount}</span>
            </button>
          </li>}
          {departments.filter(({ row }) => row.parentId !== null).map(({ row, depth }) => {
            const current = selectedGroup?.id === row.id
            return <li key={row.id} className={current ? 'sm-department-current' : undefined} style={{ ['--sm-depth' as string]: Math.max(0, depth - 1) }}>
              <button className="sm-department-pick" aria-pressed={current} disabled={loading} onClick={() => pickGroup(row.id)}>
                <span className="sm-department-branch" aria-hidden="true" />
                <span className="sm-department-text">
                  <span className="sm-department-label">{row.name}</span>
                  {!!row.managers?.length && <small className="sm-department-manager"><UserRound size={11} />Trưởng phòng: {row.managers.map(manager => manager.name).join(', ')}</small>}
                </span>
                <span className="sm-department-count" aria-label={`${row.staffCount} nhân viên`}>{row.staffCount}</span>
              </button>
              <button className="sm-icon sm-department-edit" aria-label={`Sửa phòng ban ${row.name}`} title="Sửa phòng ban" disabled={loading} onClick={() => openEditor({ kind: 'group', row })}><Pencil size={13} /></button>
            </li>
          })}
          {data && !departmentCount && <li className="sm-department-empty">Chưa có phòng ban nào. Thêm phòng ban để chia nhóm và chọn trưởng phòng.</li>}
          {!data && <li className="sm-department-empty">{loading ? 'Đang tải phòng ban…' : 'Chưa tải được phòng ban.'}</li>}
        </ul>
      </aside>
      <section className="sm-panel sm-staff" aria-labelledby="sm-staff-title" aria-busy={loading}>
        <div className="sm-panel-title">
          <h2 id="sm-staff-title">{selectedGroup ? selectedGroup.name : 'Nhân viên'}</h2>
          <span className="sm-staff-scope">{selectedGroup
            ? <>gồm cả phòng ban con<button className="sm-icon" aria-label="Xem toàn tổ chức" title="Xem toàn tổ chức" disabled={loading} onClick={() => pickGroup(null)}><X size={13} /></button></>
            : 'Toàn tổ chức'}</span>
          <div className="sm-heading-actions">
            <label className="sm-search"><Search size={14} /><input aria-label="Tìm nhân viên" placeholder="Tìm tên, số điện thoại, tên đăng nhập…" value={search} maxLength={200} onChange={event => { setSecrets({}); secretRequests.current.clear(); setSearch(event.target.value) }} />
              {search && <button type="button" className="sm-icon sm-search-clear" aria-label="Xóa ô tìm" onClick={() => setSearch('')}><X size={13} /></button>}
            </label>
            <button className="sm-primary" disabled={!data || loading || quotaFull || !data.groups.length} title={quotaFull ? 'Đã dùng hết số lượng nhân viên' : !data?.groups.length ? 'Hãy thêm phòng ban trước' : undefined} onClick={() => openEditor({ kind: 'staff', groupId: selectedGroup?.id })}><Plus size={14} />Thêm nhân viên</button>
          </div>
        </div>
        <div className={`sm-toolbar ${selectedRows.length ? 'sm-toolbar-bulk' : ''}`}>
          {selectedRows.length ? <>
            <span className="sm-selection" role="status">Đã chọn <b>{selectedRows.length}</b> nhân viên</span>
            <div className="sm-row-actions">
              <button className="sm-chip" disabled={loading} onClick={() => openEditor({ kind: 'status', rows: selectedRows })}><RefreshCw size={13} />Đổi trạng thái</button>
              <button className="sm-chip" disabled={loading} onClick={() => openEditor({ kind: 'device', rows: selectedRows })}><Monitor size={13} />Đổi máy</button>
              <button className="sm-text-button sm-clear-selection" onClick={() => setSelected(new Set())}>Bỏ chọn</button>
            </div>
          </> : <div className="sm-filter-chips" role="group" aria-label="Lọc trạng thái">
            {statusFilters.map(status => <button key={status} className="sm-chip" aria-pressed={query.status === status} onClick={() => changeQuery({ status })}>{status === 'all' ? 'Tất cả' : statusLabels[status]}</button>)}
          </div>}
        </div>
        <div className="sm-table-scroll">
          <table className="sm-staff-table">
            <caption className="sm-sr-only">Danh sách nhân viên. Dùng các nút ở cuối dòng để sửa, khóa hoặc đổi máy; đánh dấu nhiều dòng để thao tác cùng lúc.</caption>
            <thead><tr>
              <th className="sm-check-cell" scope="col"><label className="sm-cell-check"><input ref={selectAll} aria-label="Chọn tất cả nhân viên trên trang" type="checkbox" disabled={loading || !rows.length} checked={rows.length > 0 && selected.size === rows.length} onChange={event => setSelected(new Set(event.target.checked ? rows.map(row => row.id) : []))} /></label></th>
              <th scope="col">Nhân viên</th>
              <th scope="col">Trạng thái</th>
              {organization?.appAccessSeparate && <th scope="col">Ứng dụng</th>}
              <th scope="col">Đăng nhập</th>
              <th scope="col">Phòng ban</th>
              <th scope="col">Hạn sử dụng</th>
              <th className="sm-actions-cell" scope="col"><span className="sm-sr-only">Thao tác</span></th>
            </tr></thead>
            <tbody>
              {!loading && rows.map(row => {
                const shown = secrets[row.id] !== undefined || revealing.has(row.id)
                const expiry = expiryLine(row)
                return <tr key={row.id} className={selected.has(row.id) ? 'sm-selected-row' : undefined}>
                  <td className="sm-check-cell"><label className="sm-cell-check"><input type="checkbox" aria-label={`Chọn ${row.name}`} checked={selected.has(row.id)} onChange={event => toggleRow(row.id, event.target.checked)} /></label></td>
                  <td className="sm-person-cell">
                    <span className="sm-name">{row.name}{row.isAdmin && <span className="sm-admin-tag" title="Quản trị viên tổ chức"><ShieldCheck size={12} aria-hidden="true" />Quản trị</span>}</span>
                    <span className="sm-mono sm-muted sm-phone">{row.phone}</span>
                  </td>
                  <td data-label="Trạng thái"><span className={`sm-status sm-status-${row.status}`}><i className="sm-status-dot" />{statusLabels[row.status]}</span></td>
                  {organization?.appAccessSeparate && <td data-label="Ứng dụng"><div className="sm-app-access">{(['akaAgent', 'akaChat'] as const).map(app => <AppAccessToggle key={app}
                    targetType="staff" targetId={row.id} app={app} enabled={(app === 'akaAgent' ? row.appAccess?.isAkaAgentEnabled : row.appAccess?.isAkachatEnabled) === true}
                    stopping={app === 'akaAgent' && row.appAccess?.stopping} quota={organization.appAccessQuotas?.[app]} onChanged={() => setRevision(value => value + 1)} />)}</div></td>}
                  <td data-label="Đăng nhập" className="sm-login-cell">
                    <span className="sm-copyable"><span className="sm-mono">{row.username}</span>
                      <button className="sm-icon sm-copy" aria-label={`Chép tên đăng nhập ${row.name}`} title="Chép tên đăng nhập" onClick={() => void copy(row.username, 'tên đăng nhập')}><Copy size={12} /></button></span>
                    <span className="sm-password">
                      <span className="sm-mono">{secrets[row.id] !== undefined ? secrets[row.id] : revealing.has(row.id) ? '…' : '••••••'}</span>
                      <button className="sm-text-button" aria-label={`${shown ? 'Ẩn' : 'Hiện'} mật khẩu ${row.name}`} onClick={() => void reveal(row)}>{shown ? 'Ẩn' : 'Hiện'}</button>
                      {secrets[row.id] !== undefined && <button className="sm-icon sm-copy" aria-label={`Chép mật khẩu ${row.name}`} title="Chép mật khẩu" onClick={() => void copy(secrets[row.id], 'mật khẩu')}><Copy size={12} /></button>}
                    </span>
                  </td>
                  <td data-label="Phòng ban" className="sm-muted"><span className="sm-staff-departments">{row.groupNames.length ? row.groupNames.map((name, groupIndex) => {
                    const manager = row.managerGroupIds?.includes(row.groupIds[groupIndex])
                    return <span key={`${row.groupIds[groupIndex]}-${groupIndex}`} className={manager ? 'sm-manager-role' : undefined}>
                      {manager && <UserRound size={13} aria-label="Trưởng phòng" />}<span title={manager ? 'Trưởng phòng' : undefined}>{name}</span>
                    </span>
                  }) : '—'}</span></td>
                  <td data-label="Hạn sử dụng" title={`Ngày tạo: ${date(row.createdAt)}. Hạn nhân viên: ${date(row.expirationDate)}; tính theo ${row.expirySource === 'staff' ? 'hạn nhân viên, giới hạn bởi gói' : 'hạn tổ chức'}.`}>
                    <span className="sm-expiry"><span>{date(row.effectiveExpirationDate)}</span>{expiry.text && <small className={`sm-days ${expiry.tone}`}>{expiry.text}</small>}</span>
                  </td>
                  <td className="sm-actions-cell"><div className="sm-actions">
                    <button className="sm-icon" aria-label={`Sửa nhân viên ${row.name}`} title="Sửa thông tin" disabled={loading} onClick={() => openEditor({ kind: 'staff', row })}><Pencil size={14} /></button>
                    <button className="sm-icon" aria-label={`${row.isActive ? 'Khóa' : 'Mở khóa'} ${row.name}`} title={row.isActive ? 'Tạm khóa' : 'Mở khóa'} disabled={loading} onClick={() => openEditor({ kind: 'status', rows: [row] })}>{row.isActive ? <Lock size={14} /> : <LockOpen size={14} />}</button>
                    <button className="sm-icon" aria-label={`Đổi máy ${row.name}`} title="Đổi máy" disabled={loading} onClick={() => openEditor({ kind: 'device', rows: [row] })}><Monitor size={14} /></button>
                  </div></td>
                </tr>
              })}
              {(loading || !rows.length) && <tr className="sm-empty-row"><td colSpan={columnCount} className="sm-empty" role="status">{loading ? 'Đang tải nhân viên…' : filtered
                ? <><span>Không có nhân viên phù hợp.</span><button className="sm-text-button" onClick={clearFilters}>Xóa tìm kiếm và bộ lọc</button></>
                : <span>Chưa có nhân viên nào. Bấm “Thêm nhân viên” để tạo tài khoản đăng nhập.</span>}</td></tr>}
            </tbody>
          </table>
        </div>
        <div className="sm-pagination">
          <span>{total ? `${page * PAGE_SIZE + 1}–${Math.min((page + 1) * PAGE_SIZE, total)} / ${total} nhân viên` : '0 nhân viên'}</span>
          {pageCount > 1 && <div className="sm-pagination-controls"><button className="sm-icon" aria-label="Trang trước" disabled={loading || !page} onClick={() => changeQuery({ page: page - 1 })}><ChevronLeft size={16} /></button><span>Trang {page + 1}</span><span className="sm-muted">/ {pageCount}</span><button className="sm-icon" aria-label="Trang sau" disabled={loading || page + 1 >= pageCount} onClick={() => changeQuery({ page: page + 1 })}><ChevronRight size={16} /></button></div>}
        </div>
      </section>
    </div>
    {organization && <div className="sm-expiry-note"><Info size={14} /><span>{!organization.useStaffExpiration ? 'Nhân viên dùng hạn tổ chức.' : 'Dùng hạn nhân viên; chưa có hạn riêng thì dùng hạn tổ chức.'} Luôn cần gói sản phẩm còn hiệu lực. Hạn tổ chức: <strong>{date(organization.expirationDate)}</strong>. Nhân viên mới dùng được {organization.staffDurationDays} ngày, đăng nhập bằng <strong>{organization.id}.số điện thoại</strong>, mật khẩu ban đầu <strong>123456</strong>.</span></div>}
    {editor && data && <StaffEditor editor={editor} data={data} onClose={() => setEditor(null)} onSaved={() => { setEditor(null); setNotice('Đã lưu thay đổi.'); setRevision(value => value + 1) }} />}
  </main>
}
