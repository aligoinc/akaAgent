import { memo, useCallback, useEffect, useMemo, useState } from 'react'
import { Activity, ListFilter, Sparkles, Trash2, X } from 'lucide-react'
import { useCampaignStore } from '../../stores/campaignStore'
import { CAMPAIGN_LOG_KEEP, startCampaignLogFeed, useCampaignLogStore, type CampaignLogRow } from '../../stores/campaignLogStore'
import CampaignAssistantTab from './CampaignAssistantTab'
import CampaignSupportTab from './CampaignSupportTab'
import CampaignDiagnosticsTab from './CampaignDiagnosticsTab'
import type { CampaignAssistantOpenRequest } from '../../../../shared/campaignSupport'
import type { CampaignListItem } from '../../../../shared/types'
import type { CampaignPanelAction } from './CampaignPanel'
import { useUiStore } from '../../stores/uiStore'
import { aiChatUnreadCount, type AiChatThread } from '../../../../shared/aiChat'
import { AiChatTab } from '../AiChat/AiChatTab'
import type { AiChatGuideHost } from '../AiChat/AiChatGuide'
import type { AiChatGuideControlKind, AiChatGuidePage } from '../../../../shared/aiChatGuide'
import { useAiChatAttention } from '../AiChat/aiChatStore'

interface LogPanelProps {
  assistantOpenRequest?: CampaignAssistantOpenRequest | null
  isActive?: boolean
  diagnosticsRevision?: number
  /** Hỏi đáp AI (V488) đang bật cho tài khoản này: tab Trợ lý mặc định là danh sách hội thoại. */
  aiChatEnabled?: boolean
  onDiagnosticAction?: (campaign: CampaignListItem, action: CampaignPanelAction) => void
  /** Nút "Mở trang" của Hỏi đáp chiến dịch: trang Chiến dịch mở đúng màn (Thông tin tài khoản, Nhóm data, Quét data, Mẫu nội dung, Nâng cấp). */
  onOpenPage?: (page: AiChatGuidePage, campaign: CampaignListItem) => void
  /** Giao diện mới: khung bên phải, hai tab trên cùng, mỗi dòng có tên chiến dịch bấm được. */
  layout?: 'new' | 'classic'
  onOpenCampaign?: (campaignId: number) => void
}

type LogPanelTab = 'progress' | 'assistant'

const logTimeFormat = new Intl.DateTimeFormat('vi-VN', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false })

function formatLogTime(timestamp: string): string {
  const date = new Date(timestamp)
  return Number.isNaN(date.getTime()) ? '' : logTimeFormat.format(date)
}

type LogTone = 'bad' | 'warn' | 'ok' | 'info'
/** Màu của dòng theo ký hiệu đầu câu (bộ ký hiệu thống nhất của tiến trình). */
const logTone = (message: string): LogTone => message.startsWith('❌') ? 'bad' : message.startsWith('⚠') || message.startsWith('⏸') ? 'warn' : message.startsWith('✅') ? 'ok' : 'info'

const LogPaneRow = memo(function LogPaneRow({ log, onPreview, onOpenCampaign }: {
  log: CampaignLogRow
  onPreview: (filePath: string, title?: string) => void
  onOpenCampaign?: (campaignId: number) => void
}) {
  const action = log.action?.type === 'block_screenshot_preview' && log.action.filePath ? log.action : null
  return (
    <div className={`log-row2 tone-${logTone(log.message)}`}>
      <span className="log-row2-time">{formatLogTime(log.timestamp)}</span>
      <span className="log-row2-dot" aria-hidden="true" />
      <div>
        {log.campaignName && (
          <button type="button" className="log-row2-name" title={log.accountName ? `${log.campaignName} · ${log.accountName}` : log.campaignName}
            disabled={!log.campaignId || !onOpenCampaign} onClick={() => { if (log.campaignId) onOpenCampaign?.(log.campaignId) }}>{log.campaignName}</button>
        )}
        <span className="log-row2-message">{log.message}</span>
        {action && <button type="button" className="link-button" onClick={() => onPreview(action.filePath, action.title || log.message)}>Xem ảnh</button>}
      </div>
    </div>
  )
})

// Dòng đã vẽ không vẽ lại khi có dòng mới (khoá theo số thứ tự, không theo vị trí).
const LogRow = memo(function LogRow({ log, onPreview }: {
  log: CampaignLogRow
  onPreview: (filePath: string, title?: string) => void
}) {
  const action = log.action?.type === 'block_screenshot_preview' && log.action.filePath ? log.action : null
  return (
    <div className="log-entry">
      <div className="log-meta">
        <span className="log-time">{formatLogTime(log.timestamp)}</span>
        {log.source === 'server' && (
          <span className="log-source-server" title="Log từ akaAgent Zalo Server">SERVER</span>
        )}
      </div>
      <span className="log-message">{log.message}</span>
      {action && (
        <button
          type="button"
          className="log-entry-action"
          onClick={() => onPreview(action.filePath, action.title || log.message)}
          title="Xem ảnh screenshot"
        >
          Xem
        </button>
      )}
    </div>
  )
})

export default function LogPanel({ assistantOpenRequest, isActive = true, diagnosticsRevision = 0, aiChatEnabled = false, onDiagnosticAction, onOpenPage, layout = 'classic', onOpenCampaign }: LogPanelProps) {
  const isNewLayout = layout === 'new'
  const [onlyProblems, setOnlyProblems] = useState(false)
  const logs = useCampaignLogStore(state => state.logs)
  const clearLogs = useCampaignLogStore(state => state.clear)
  const campaigns = useCampaignStore(state => state.campaigns)
  const accounts = useCampaignStore(state => state.accounts)
  const [activeTab, setActiveTab] = useState<LogPanelTab>('progress')
  const [filterAccountId, setFilterAccountId] = useState<number | null>(null)
  const [assistantCampaignSnapshot, setAssistantCampaignSnapshot] = useState<CampaignListItem | null>(null)
  const [assistantSelection, setAssistantSelection] = useState<CampaignAssistantOpenRequest | null>(null)
  const assistantCampaignId = assistantSelection?.campaignId ?? null
  const assistantMode = assistantSelection?.mode ?? 'ask'
  const [screenshotPreview, setScreenshotPreview] = useState<{ dataUrl: string; title: string } | null>(null)
  // Hỏi đáp AI: hiện khi vừa chọn một agent, hoặc khi chưa chọn gì trong menu Trợ lý (danh sách hội thoại của bạn).
  const showAiChat = aiChatEnabled && (assistantSelection?.mode === 'agent' || !assistantSelection)
  const aiChatAttention = useAiChatAttention()
  const aiChatUnread = aiChatEnabled ? aiChatUnreadCount(aiChatAttention.items) : 0
  const aiChatPending = aiChatEnabled && aiChatAttention.items.some(thread => thread.pending)
  const [aiChatThread, setAiChatThread] = useState<AiChatThread | null>(null)
  const aiChatRequest = useMemo(() => assistantSelection?.mode === 'agent' && assistantSelection.aiChat
    ? { key: assistantSelection.requestId, ...assistantSelection.aiChat } : null, [assistantSelection])
  const [screenshotPreviewError, setScreenshotPreviewError] = useState<string | null>(null)

  useEffect(() => startCampaignLogFeed(), [])

  useEffect(() => {
    if (!assistantOpenRequest?.campaignId) return
    setAssistantSelection(assistantOpenRequest)
    setActiveTab('assistant')
  }, [assistantOpenRequest])

  useEffect(() => {
    const current = campaigns.find(row => row.id === assistantCampaignId)
    if (current) setAssistantCampaignSnapshot(current)
  }, [assistantCampaignId, campaigns])

  const assistantCampaign = useMemo(
    () => assistantCampaignId
      ? campaigns.find(campaign => campaign.id === assistantCampaignId) || (assistantCampaignSnapshot?.id === assistantCampaignId ? assistantCampaignSnapshot : null)
      : null,
    [assistantCampaignId, campaigns, assistantCampaignSnapshot]
  )
  // Điều khiển của Hỏi đáp chiến dịch: dùng lại đúng các lệnh sẵn có (tiếp tục / tạm dừng qua store, mở form qua onDiagnosticAction).
  // Sửa chiến dịch, nhân bản và tạo chiến dịch hủy lời mời chưa nối trên Desktop: khách làm theo các bước bằng chữ.
  const guideHost = useMemo<AiChatGuideHost>(() => {
    // Đầu ra theo loại câu hỏi (07/12/2026): "Xem báo cáo" mở tab Báo cáo, "Xem kết quả chạy" tab Kết quả chạy (chưa lọc sẵn theo `loc`,
    // như Web), "Sửa nội dung" form sửa nhanh nội dung, "Cho tài khoản chạy tiếp" form Cài đặt tài khoản (bật lại tài khoản).
    const ACTIONS: Partial<Record<AiChatGuideControlKind, CampaignPanelAction>> = {
      dang_nhap_lai: 'login', lich_chay: 'schedule', chay_ngay: 'schedule', gioi_han: 'limits', trang_thai_hanh_dong: 'accountActions', them_data: 'importData', xuat_excel: 'results',
      xem_bao_cao: 'report', xem_ket_qua: 'results', noi_dung: 'content', tai_khoan_chay_tiep: 'account'
    }
    const find = (id: number | null) => id === null ? null : useCampaignStore.getState().campaigns.find(row => row.id === id) ?? null
    const setStatus = async (id: number, status: 'chờ xử lý' | 'tạm dừng') => {
      try { await useCampaignStore.getState().updateCampaign(id, { status }) }
      catch { useUiStore.getState().showAlert(status === 'tạm dừng' ? 'Không thể tạm dừng chiến dịch. Vui lòng thử lại.' : 'Không thể tiếp tục chiến dịch. Vui lòng thử lại.', 'error') }
    }
    return {
      campaign: thread => {
        const campaign = find(thread.campaignId)
        if (!campaign) return null
        const account = useCampaignStore.getState().accounts.find(row => row.id === campaign.accountId)
        const type = account?.flatformType
        const platform = type === 'zalo' ? (account?.isZaloServer && !account.isZaloShowWeb ? 'zalo' : 'zalo-desktop') : type === 'sms' || type === 'facebook' || type === 'email' ? type : null
        return { status: campaign.status, platform }
      },
      supports: kind => kind === 'tiep_tuc' || kind === 'tam_dung_chien_dich_khac' || kind === 'tam_dung' || (kind === 'mo_trang' && !!onOpenPage)
        || (!!onDiagnosticAction && kind in ACTIONS),
      run: (control, thread) => {
        const campaign = find(thread.campaignId)
        if (!campaign) { useUiStore.getState().showAlert('Không còn thấy chiến dịch này trong danh sách.', 'info'); return }
        if (control.loai === 'tiep_tuc') {
          if (campaign.status === 'tạm dừng') void setStatus(campaign.id, 'chờ xử lý')
          return
        }
        if (control.loai === 'tam_dung_chien_dich_khac') {
          const other = find(control.gia_tri.chien_dich_id)
          if (!other || other.accountId !== campaign.accountId || !['chờ xử lý', 'đang chạy'].includes(other.status)) {
            useUiStore.getState().showAlert('Chiến dịch đang giữ tài khoản không còn chạy hoặc không có trong danh sách.', 'info')
            return
          }
          useUiStore.getState().showConfirm(`Tạm dừng chiến dịch "${other.name}" để tài khoản chạy chiến dịch "${campaign.name}"?`, () => setStatus(other.id, 'tạm dừng'),
            { title: 'Tạm dừng chiến dịch đang giữ tài khoản', confirmText: 'Tạm dừng' })
          return
        }
        if (control.loai === 'tam_dung') {
          if (!['chờ xử lý', 'đang chạy'].includes(campaign.status)) {
            useUiStore.getState().showAlert(`Chiến dịch "${campaign.name}" không còn chạy.`, 'info')
            return
          }
          useUiStore.getState().showConfirm(`Dừng chiến dịch "${campaign.name}"? Bấm "Tiếp tục chạy" khi muốn chạy lại.`, () => setStatus(campaign.id, 'tạm dừng'),
            { title: 'Dừng chiến dịch', confirmText: 'Dừng chiến dịch' })
          return
        }
        if (control.loai === 'mo_trang') { onOpenPage?.(control.gia_tri.trang, campaign); return }
        const action = ACTIONS[control.loai]
        if (action) onDiagnosticAction?.(campaign, action)
      }
    }
  }, [onDiagnosticAction, onOpenPage])
  const diagnosticAccount = accounts.find(account => account.id === assistantCampaign?.accountId)
  const diagnosticCampaignStatus = campaigns.find(campaign => campaign.id === assistantCampaignId)?.status
  const handleDiagnosticResume = async () => {
    if (!assistantCampaign) return false
    const currentCampaign = useCampaignStore.getState().campaigns.find(campaign => campaign.id === assistantCampaign.id)
    if (currentCampaign && currentCampaign.status !== 'tạm dừng') return false
    try {
      await useCampaignStore.getState().updateCampaign(assistantCampaign.id, { status: 'chờ xử lý' })
      return true
    } catch {
      useUiStore.getState().showAlert('Không thể tiếp tục chiến dịch. Vui lòng thử lại.', 'error')
      return false
    }
  }

  const accountOptions = useMemo(() => {
    const namesById = new Map<number, string>()
    for (const account of accounts) {
      namesById.set(account.id, account.name)
    }
    for (const log of logs) {
      if (log.accountId && !namesById.has(log.accountId)) {
        namesById.set(log.accountId, log.accountName || `Tài khoản #${log.accountId}`)
      }
    }
    return Array.from(namesById, ([id, name]) => ({ id, name }))
      .sort((left, right) => left.name.localeCompare(right.name, 'vi'))
  }, [accounts, logs])

  const filteredLogs = useMemo(() => {
    const visibleLogs = filterAccountId === null && !onlyProblems
      ? [...logs]
      : logs.filter(log => (filterAccountId === null || log.accountId === filterAccountId) && (!onlyProblems || ['bad', 'warn'].includes(logTone(log.message))))
    return visibleLogs.reverse()
  }, [filterAccountId, logs, onlyProblems])

  useEffect(() => {
    if (filterAccountId !== null && !accountOptions.some(account => account.id === filterAccountId)) {
      setFilterAccountId(null)
    }
  }, [accountOptions, filterAccountId])

  const handlePreviewScreenshot = useCallback(async (filePath: string, title?: string) => {
    if (!filePath || !window.electronAPI?.readBlockScreenshotDataUrl) return
    setScreenshotPreviewError(null)
    try {
      const result = await window.electronAPI.readBlockScreenshotDataUrl(filePath)
      setScreenshotPreview({
        dataUrl: result.dataUrl,
        title: title || 'Ảnh chụp màn hình'
      })
    } catch {
      setScreenshotPreviewError('Không thể tải ảnh screenshot.')
    }
  }, [])

  const assistantTitle = showAiChat ? (aiChatThread ? aiChatThread.campaignName || aiChatThread.projectName : 'Hội thoại của bạn') : assistantCampaign?.name || 'Chưa chọn chiến dịch'
  const accountFilter = (
    <select
      value={filterAccountId ?? ''}
      onChange={event => setFilterAccountId(event.target.value ? Number(event.target.value) : null)}
      aria-label="Lọc tiến trình theo tài khoản"
      title="Lọc tiến trình theo tài khoản"
    >
      <option value="">Tất cả tài khoản</option>
      {accountOptions.map(account => (
        <option key={account.id} value={account.id}>{account.name}</option>
      ))}
    </select>
  )
  const newLayoutHead = isNewLayout ? (
    <>
      <div className="log-pane-tabs" role="tablist" aria-label="Khung bên phải">
        <button type="button" role="tab" aria-selected={activeTab === 'progress'} className={activeTab === 'progress' ? 'is-active' : ''} onClick={() => setActiveTab('progress')}>Tiến trình</button>
        <button type="button" role="tab" aria-selected={activeTab === 'assistant'} className={activeTab === 'assistant' ? 'is-active' : ''} onClick={() => setActiveTab('assistant')}>
          Trợ lý
          {aiChatUnread > 0
            ? <span className="ai-chat-dot" title={`${aiChatUnread} hội thoại có kết quả mới`} />
            : aiChatPending && <span className="ai-chat-dot pending" title="Đang chờ trợ lý trả lời" />}
        </button>
      </div>
      {activeTab === 'progress' ? (
        <div className="log-pane-tools">
          <button type="button" aria-pressed={!onlyProblems} className={`campaign-chip${onlyProblems ? '' : ' is-active'}`} onClick={() => setOnlyProblems(false)}>Tất cả</button>
          <button type="button" aria-pressed={onlyProblems} className={`campaign-chip${onlyProblems ? ' is-active' : ''}`} onClick={() => setOnlyProblems(true)}>Chỉ lỗi</button>
          {accountFilter}
          <button type="button" className="btn btn-ghost btn-icon" onClick={clearLogs} title="Xoá các dòng đang hiện" aria-label="Xoá các dòng đang hiện"><Trash2 size={14} /></button>
        </div>
      ) : <div className="log-pane-context" title={assistantTitle}>{assistantTitle}</div>}
    </>
  ) : null

  return (
    <div className={`campaign-panel${isNewLayout ? ' log-pane' : ''}`}>
      {newLayoutHead}
      {screenshotPreview && (
        <div
          className="modal-overlay"
          style={{ zIndex: 2600, padding: 24 }}
          onMouseDown={() => setScreenshotPreview(null)}
        >
          <div
            onMouseDown={event => event.stopPropagation()}
            style={{
              width: 'min(1200px, 96vw)',
              maxHeight: '92vh',
              display: 'flex',
              flexDirection: 'column',
              background: 'var(--bg-secondary)',
              border: '1px solid var(--border-default)',
              borderRadius: 8,
              overflow: 'hidden',
              boxShadow: 'var(--shadow-lg)'
            }}
          >
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 12,
                padding: '10px 12px',
                borderBottom: '1px solid var(--border-default)'
              }}
            >
              <div style={{ fontSize: 13, fontWeight: 500, color: 'var(--text-primary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {screenshotPreview.title}
              </div>
              <button
                className="btn btn-ghost btn-icon"
                onClick={() => setScreenshotPreview(null)}
                title="Đóng"
              >
                <X size={14} />
              </button>
            </div>
            <div
              style={{
                padding: 12,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                overflow: 'auto',
                background: 'var(--bg-primary)'
              }}
            >
              <img
                src={screenshotPreview.dataUrl}
                alt="Browser screenshot"
                style={{
                  maxWidth: '100%',
                  maxHeight: 'calc(92vh - 74px)',
                  objectFit: 'contain',
                  borderRadius: 4,
                  border: '1px solid var(--border-default)'
                }}
              />
            </div>
          </div>
        </div>
      )}
      {!isNewLayout && <div className={`campaign-panel-header log-panel-header${activeTab === 'assistant' ? ' log-panel-header-assistant' : ''}`}>
        <span className="campaign-panel-title">{activeTab === 'assistant' ? (showAiChat ? 'Hỏi đáp' : assistantMode === 'diagnostics' ? 'Chẩn đoán' : assistantMode === 'ask' ? 'Hỏi AI' : 'Trợ lý AI') : 'Tiến trình'}</span>
        {activeTab === 'progress' ? (
          <button className="btn btn-ghost btn-icon" onClick={clearLogs} title="Xoá log">
            <Trash2 size={14} />
          </button>
        ) : showAiChat ? (
          <span className="log-panel-header-context" title={aiChatThread?.campaignName || ''}>
            <span className="log-panel-campaign-name">{aiChatThread ? aiChatThread.campaignName || aiChatThread.projectName : 'Hội thoại của bạn'}</span>
          </span>
        ) : (
          <span className="log-panel-header-context" title={assistantCampaign?.name || ''}>
            <span className="log-panel-campaign-name">{assistantCampaign?.name || 'Chưa chọn chiến dịch'}</span>
          </span>
        )}
      </div>}

      {!isNewLayout && <div className="log-panel-tabs">
        <button
          type="button"
          className={`log-panel-tab ${activeTab === 'progress' ? 'active' : ''}`}
          onClick={() => setActiveTab('progress')}
        >
          <Activity size={14} />
          <span>Tiến trình</span>
        </button>
        <button
          type="button"
          className={`log-panel-tab ${activeTab === 'assistant' ? 'active' : ''}`}
          onClick={() => setActiveTab('assistant')}
        >
          <Sparkles size={14} />
          <span>Trợ lý</span>
          {aiChatUnread > 0
            ? <span className="ai-chat-dot" title={`${aiChatUnread} hội thoại có kết quả mới`} />
            : aiChatPending && <span className="ai-chat-dot pending" title="Đang chờ trợ lý trả lời" />}
        </button>
      </div>}

      {!isNewLayout && activeTab === 'progress' && (
        <div className="log-panel-filter">
          <ListFilter size={14} aria-hidden="true" />
          {accountFilter}
        </div>
      )}

      {activeTab === 'progress' ? (
        <div className="log-panel-content">
          {screenshotPreviewError && (
            <div className="log-panel-error">{screenshotPreviewError}</div>
          )}
          {filteredLogs.length === 0 ? (
            <div className="empty-state">
              <div className="empty-state-text">
                {logs.length === 0 ? 'Dòng mới sẽ hiện ở đây khi có chiến dịch chạy trên máy này.' : onlyProblems ? 'Không có dòng lỗi nào.' : 'Tài khoản này chưa có dòng nào.'}
              </div>
            </div>
          ) : isNewLayout ? (
            <>
              {filteredLogs.map(log => <LogPaneRow key={log.seq} log={log} onPreview={handlePreviewScreenshot} onOpenCampaign={onOpenCampaign} />)}
              <p className="log-pane-hint">Giữ {CAMPAIGN_LOG_KEEP} dòng gần nhất của máy này. Lịch sử đầy đủ nằm ở mục Nhật ký của từng chiến dịch.</p>
            </>
          ) : (
            filteredLogs.map(log => (
              <LogRow key={log.seq} log={log} onPreview={handlePreviewScreenshot} />
            ))
          )}
        </div>
      ) : assistantMode === 'diagnostics' || showAiChat ? null : (
        assistantMode === 'campaign_support' || assistantMode === 'campaign_support_dsh'
          ? <CampaignSupportTab key={`${assistantMode}:${assistantCampaignId}`} campaign={assistantCampaign} startRequestId={assistantSelection?.requestId}
              variant={assistantMode === 'campaign_support_dsh' ? 'dsh' : 'standard'} />
          : <CampaignAssistantTab key={assistantCampaignId} campaign={assistantCampaign} />
      )}
      {showAiChat && <div className="ai-chat-host" hidden={activeTab !== 'assistant'}>
        <AiChatTab request={aiChatRequest} active={isActive && activeTab === 'assistant'} onThreadChange={setAiChatThread} guide={guideHost} />
      </div>}
      {assistantMode === 'diagnostics' && !showAiChat && <div className="campaign-diagnostics-panel" hidden={activeTab !== 'assistant'}>
        {assistantCampaign && /^(facebook|zalo|email)_/.test(assistantCampaign.actionId)
          ? <CampaignDiagnosticsTab key={assistantCampaign.id} campaignId={assistantCampaign.id} accountId={assistantCampaign.accountId}
              active={isActive && activeTab === 'assistant'} revision={diagnosticsRevision} openRequestId={assistantSelection?.requestId}
              accountConfigVersion={diagnosticAccount?.flatformType === 'facebook'
                ? `${diagnosticAccount.id}:${diagnosticAccount.facebookRandomRunEnabled}:${diagnosticAccount.facebookRandomRunRevision}` : ''}
              campaignStatus={diagnosticCampaignStatus} onResume={handleDiagnosticResume}
              onAction={action => onDiagnosticAction?.(assistantCampaign, action)} />
          : <div className="empty-state"><div className="empty-state-text">Chọn Chẩn đoán trong menu Trợ lý của chiến dịch.</div></div>}
      </div>}
    </div>
  )
}
