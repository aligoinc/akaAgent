import { useState, useCallback, useEffect, useRef } from 'react'
import { MessagesSquare, X } from 'lucide-react'
import JourneysEmbed from '../components/Automation/JourneysEmbed'
import { useCampaignStore } from '../stores/campaignStore'
import '../styles/automationHub.css'
import AccountPanel from '../components/CampaignPanels/AccountPanel'
import CampaignPanel, { type CampaignDiagnosticActionRequest } from '../components/CampaignPanels/CampaignPanel'
import LogPanel from '../components/CampaignPanels/LogPanel'
import type { OpenGeneralSettings } from '../components/Settings/GeneralSettingsModal'
import type { ContentTemplateChannelName, DataGroupCampaignNavigationRequest } from '../../../shared/types'
import type { CampaignAssistantMode, CampaignAssistantOpenRequest } from '../../../shared/campaignSupport'
import { useAiChatAgents, useAiChatAttention } from '../components/AiChat/aiChatStore'
import { useAuthStore } from '../stores/authStore'
import { useUpgradePortalStore } from '../stores/upgradePortalStore'
import type { AiChatGuidePage } from '../../../shared/aiChatGuide'
import type { CampaignListItem } from '../../../shared/types'

interface CampaignPageProps {
  isActive: boolean
  /** Mở tài khoản từ nơi khác (ví dụ thông báo): lọc chiến dịch theo tài khoản và mở Thông tin tài khoản. */
  accountOpenRequest?: { accountId: number; requestId: number } | null
  onNavigateToBrowser?: (request: { accountId: number; reloadAfterOpen?: boolean; openUrl?: string }) => void
  onOpenGeneralSettings?: OpenGeneralSettings
  onOpenContentTemplates?: (initialChannel?: ContentTemplateChannelName) => void
  dataGroupCampaignRequest?: DataGroupCampaignNavigationRequest | null
  onDataGroupCampaignRequestHandled?: (requestId: number) => void
  /** Mở hộp Nhóm data hoặc Quét data (nút "Mở trang" của Hỏi đáp chiến dịch). */
  onOpenDataPage?: (page: 'dataGroups' | 'dataScan') => void
}

export default function CampaignPage({ isActive, accountOpenRequest, onNavigateToBrowser, onOpenGeneralSettings, onOpenContentTemplates, dataGroupCampaignRequest, onDataGroupCampaignRequestHandled, onOpenDataPage }: CampaignPageProps) {
  // Một cửa sổ dùng chung cho OA, mẫu, form và báo cáo. Mã cấp quyền chỉ nằm trong trình duyệt của hệ điều hành.
  const zbsScope = useAuthStore(state => state.user?.zbsEnabled && state.user.entitlements?.zalo
    ? `${state.user.organizationId}:${state.user.staffId}` : '')
  const [zbsRequest, setZbsRequest] = useState<{ path: string; nonce: number; scope: string } | null>(null)
  const openZbs = useCallback((path: string) => {
    if (zbsScope) setZbsRequest({ path, nonce: Date.now(), scope: zbsScope })
  }, [zbsScope])
  useEffect(() => { setZbsRequest(null) }, [zbsScope])
  const closeZbs = () => {
    setZbsRequest(null)
    const store = useCampaignStore.getState()
    void store.loadAccounts()
    void store.loadCampaigns({ silent: true, refreshSources: true })
  }
  const [panelWidths, setPanelWidths] = useState([250, -1, 300]) // accountW, auto, logW
  const [filterAccountId, setFilterAccountId] = useState<number | null>(null)
  const [editAccountRequest, setEditAccountRequest] = useState<{ accountId: number; requestId: number } | null>(null)
  const [diagnosticsRevision, setDiagnosticsRevision] = useState(0)
  const [diagnosticActionRequest, setDiagnosticActionRequest] = useState<CampaignDiagnosticActionRequest | null>(null)
  const [randomPlanRequest, setRandomPlanRequest] = useState<{ accountId: number; requestId: number } | null>(null)
  const [accountInfoOpenRequest, setAccountInfoOpenRequest] = useState<{ accountId: number; requestId: number } | null>(null)
  const [assistantOpenRequest, setAssistantOpenRequest] = useState<CampaignAssistantOpenRequest | null>(null)
  const containerRef = useRef<HTMLDivElement>(null)
  const draggingRef = useRef<{ index: number; startX: number; startWidths: number[] } | null>(null)

  const handleMouseDown = useCallback((index: number, e: React.MouseEvent) => {
    e.preventDefault()
    const startX = e.clientX
    draggingRef.current = { index, startX, startWidths: [...panelWidths] }

    const handleMouseMove = (e: MouseEvent) => {
      if (!draggingRef.current) return
      const dx = e.clientX - draggingRef.current.startX
      const newWidths = [...draggingRef.current.startWidths]

      if (draggingRef.current.index === 0) {
        // Resize between account and campaign panels
        newWidths[0] = Math.max(180, Math.min(500, draggingRef.current.startWidths[0] + dx))
      } else if (draggingRef.current.index === 1) {
        // Resize between campaign and log panels
        newWidths[2] = Math.max(200, Math.min(600, draggingRef.current.startWidths[2] - dx))
      }

      setPanelWidths(newWidths)
    }

    const handleMouseUp = () => {
      draggingRef.current = null
      document.removeEventListener('mousemove', handleMouseMove)
      document.removeEventListener('mouseup', handleMouseUp)
      document.body.style.cursor = ''
      document.body.style.userSelect = ''
    }

    document.body.style.cursor = 'col-resize'
    document.body.style.userSelect = 'none'
    document.addEventListener('mousemove', handleMouseMove)
    document.addEventListener('mouseup', handleMouseUp)
  }, [panelWidths])

  const handleFilterCampaigns = useCallback((accountId: number | null) => {
    setFilterAccountId(accountId)
  }, [])

  const handleOpenAccountInfo = useCallback((accountId: number) => {
    setAccountInfoOpenRequest(previous => ({
      accountId,
      requestId: (previous?.requestId ?? 0) + 1
    }))
  }, [])

  useEffect(() => {
    if (!accountOpenRequest) return
    setFilterAccountId(accountOpenRequest.accountId)
    handleOpenAccountInfo(accountOpenRequest.accountId)
  }, [accountOpenRequest?.accountId, accountOpenRequest?.requestId, handleOpenAccountInfo])

  const handleAskAssistant = useCallback((campaignId: number, mode: CampaignAssistantMode, aiChat?: CampaignAssistantOpenRequest['aiChat']) => {
    setAssistantOpenRequest({ campaignId, mode, requestId: crypto.randomUUID(), ...(aiChat ? { aiChat } : {}) })
  }, [])

  // Hỏi đáp AI (V488): một lần tải danh sách agent và một bộ theo dõi "cần chú ý" cho cả trang, theo tài khoản đang đăng nhập.
  const aiChatScope = useAuthStore(state => state.user ? `${state.user.organizationId}:${state.user.staffId}` : '')
  const aiChatAgents = useAiChatAgents(aiChatScope)
  useAiChatAttention({ scopeKey: aiChatScope, enabled: !!aiChatAgents && !!aiChatScope })

  const handleDiagnosticsChanged = useCallback(() => setDiagnosticsRevision(value => value + 1), [])

  // Nút "Mở trang" của Hỏi đáp chiến dịch (đầu ra theo loại câu hỏi, 07/12/2026): Tài khoản = lọc chiến dịch theo tài khoản và mở
  // Thông tin tài khoản (như mở tài khoản từ thông báo); Nhóm data, Quét data, Mẫu nội dung mở hộp sẵn có; Nâng cấp mở form Nâng cấp và mua gói.
  const handleOpenGuidePage = useCallback((page: AiChatGuidePage, campaign: CampaignListItem) => {
    if (page === 'tai_khoan') {
      if (campaign.accountId) {
        setFilterAccountId(campaign.accountId)
        handleOpenAccountInfo(campaign.accountId)
      }
      return
    }
    if (page === 'nhom_khach_hang') { onOpenDataPage?.('dataGroups'); return }
    if (page === 'lay_danh_ba') { onOpenDataPage?.('dataScan'); return }
    if (page === 'mau_noi_dung') { onOpenContentTemplates?.(); return }
    useUpgradePortalStore.getState().open({ from: 'menu' })
  }, [handleOpenAccountInfo, onOpenDataPage, onOpenContentTemplates])

  return (
    <div className="campaign-page" ref={containerRef}>
      {zbsScope && zbsRequest?.scope === zbsScope && (
        <div className="modal-overlay">
          <section role="dialog" aria-modal="true" aria-label="Zalo OA và ZBS" className="modal"
            style={{ width: '96vw', height: '92vh', maxWidth: 'none', maxHeight: '92vh', display: 'flex', flexDirection: 'column' }}>
            <div className="modal-header">
              <strong className="modal-title">Zalo OA và ZBS</strong>
              <button type="button" className="btn btn-ghost btn-icon" title="Đóng" aria-label="Đóng ZBS" onClick={closeZbs}><X size={16} /></button>
            </div>
            <JourneysEmbed isActive={isActive} view="zbs" openPath={zbsRequest} ariaLabel="Zalo OA và ZBS"
              icon={<MessagesSquare size={16} aria-hidden="true" />} description="Chiến dịch ZBS chạy trên máy chủ. Bạn có thể tắt máy sau khi lưu." />
          </section>
        </div>
      )}
      {/* Account Panel */}
      <div className="campaign-page-panel" style={{ width: panelWidths[0], minWidth: 180 }}>
        <AccountPanel
          onOpenZbs={zbsScope ? openZbs : undefined}
          editAccountRequest={editAccountRequest}
          onAccountFormClosed={handleDiagnosticsChanged}
          onNavigateToBrowser={onNavigateToBrowser}
          onFilterCampaigns={handleFilterCampaigns}
          onOpenAccountInfo={handleOpenAccountInfo}
          onOpenRandomPlan={accountId => setRandomPlanRequest(old => ({ accountId, requestId: (old?.requestId ?? 0) + 1 }))}
        />
      </div>

      {/* Resize Handle 1 */}
      <div
        className="resize-handle"
        onMouseDown={(e) => handleMouseDown(0, e)}
      />

      {/* Campaign Panel (takes remaining space) */}
      <div className="campaign-page-panel" style={{ flex: 1, minWidth: 300 }}>
        <CampaignPanel
          onOpenZbs={zbsScope ? openZbs : undefined}
          diagnosticActionRequest={diagnosticActionRequest}
          onDiagnosticsChanged={handleDiagnosticsChanged}
          onOpenAccountSettings={accountId => setEditAccountRequest(previous => ({ accountId, requestId: (previous?.requestId ?? 0) + 1 }))}
          isActive={isActive}
          filterAccountId={filterAccountId}
          onClearFilter={() => setFilterAccountId(null)}
          onNavigateToBrowser={onNavigateToBrowser}
          onOpenGeneralSettings={onOpenGeneralSettings}
          onOpenContentTemplates={onOpenContentTemplates}
          onAskAssistant={handleAskAssistant}
          aiChatAgents={aiChatAgents}
          accountInfoOpenRequest={accountInfoOpenRequest}
          randomPlanRequest={randomPlanRequest}
          dataGroupCampaignRequest={dataGroupCampaignRequest}
          onDataGroupCampaignRequestHandled={onDataGroupCampaignRequestHandled}
        />
      </div>

      {/* Resize Handle 2 */}
      <div
        className="resize-handle"
        onMouseDown={(e) => handleMouseDown(1, e)}
      />

      {/* Log Panel */}
      <div className="campaign-page-panel" style={{ width: panelWidths[2], minWidth: 200 }}>
        <LogPanel assistantOpenRequest={assistantOpenRequest} isActive={isActive} diagnosticsRevision={diagnosticsRevision} aiChatEnabled={!!aiChatAgents}
          onDiagnosticAction={(campaign, action) => setDiagnosticActionRequest({ campaign, action, requestId: crypto.randomUUID() })}
          onOpenPage={handleOpenGuidePage} />
      </div>
    </div>
  )
}
