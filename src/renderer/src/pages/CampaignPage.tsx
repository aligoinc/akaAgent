import { useState, useCallback, useEffect, useRef } from 'react'
import AccountPanel from '../components/CampaignPanels/AccountPanel'
import CampaignPanel, { type CampaignDiagnosticActionRequest } from '../components/CampaignPanels/CampaignPanel'
import LogPanel from '../components/CampaignPanels/LogPanel'
import CampaignTodayBar from '../components/CampaignToday/CampaignTodayBar'
import CampaignTodayCard from '../components/CampaignToday/CampaignTodayCard'
import CampaignAccountPane, { CampaignAccountToggle, useAccountPaneDockable } from '../components/CampaignPanels/CampaignAccountPane'
import { useUiLayoutStore } from '../stores/uiLayoutStore'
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
  /** Mở một chiến dịch (nút "Mở chiến dịch" của khối Cần xử lý). */
  onOpenCampaign?: (campaignId: number) => void
  /** Đường dẫn của nút trong tin chủ động (như Trợ lý aka). */
  onOpenAssistantPath?: (path: string) => void
}

export default function CampaignPage({ isActive, accountOpenRequest, onNavigateToBrowser, onOpenGeneralSettings, onOpenContentTemplates, dataGroupCampaignRequest, onDataGroupCampaignRequestHandled, onOpenDataPage, onOpenCampaign, onOpenAssistantPath }: CampaignPageProps) {
  const [panelWidths, setPanelWidths] = useState([250, -1, 300]) // accountW, auto, logW
  const [filterAccountId, setFilterAccountId] = useState<number | null>(null)
  const [editAccountRequest, setEditAccountRequest] = useState<{ accountId: number; requestId: number } | null>(null)
  const [diagnosticsRevision, setDiagnosticsRevision] = useState(0)
  const [diagnosticActionRequest, setDiagnosticActionRequest] = useState<CampaignDiagnosticActionRequest | null>(null)
  const [randomPlanRequest, setRandomPlanRequest] = useState<{ accountId: number; requestId: number } | null>(null)
  const [accountInfoOpenRequest, setAccountInfoOpenRequest] = useState<{ accountId: number; requestId: number; returnFilter?: { filterAccountId: number | null } } | null>(null)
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

  const handleOpenAccountInfo = useCallback((accountId: number, returnFilter?: { filterAccountId: number | null }) => {
    setAccountInfoOpenRequest(previous => ({
      accountId,
      requestId: (previous?.requestId ?? 0) + 1,
      ...(returnFilter ? { returnFilter } : {})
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

  const layout = useUiLayoutStore(state => state.layout)
  const isNewLayout = layout === 'new'
  const shellRef = useRef<HTMLDivElement>(null)
  const accountPaneDockable = useAccountPaneDockable(shellRef, isNewLayout)
  const hideAccountPane = () => {
    const store = useUiLayoutStore.getState()
    if (accountPaneDockable) store.setAccountPanelShown(false)
    store.setAccountsOpen(false)
    window.requestAnimationFrame(() => shellRef.current?.querySelector<HTMLElement>('.campaign-account-toggle')?.focus())
  }
  const accountPanel = (
    <AccountPanel
      side={isNewLayout ? { filterAccountId, onCollapse: hideAccountPane, onOpenCampaign } : undefined}
      editAccountRequest={editAccountRequest}
      onAccountFormClosed={handleDiagnosticsChanged}
      onNavigateToBrowser={onNavigateToBrowser}
      onFilterCampaigns={isNewLayout ? accountId => { handleFilterCampaigns(accountId); useUiLayoutStore.getState().setAccountsOpen(false) } : handleFilterCampaigns}
      onOpenAccountInfo={handleOpenAccountInfo}
      onOpenRandomPlan={accountId => setRandomPlanRequest(old => ({ accountId, requestId: (old?.requestId ?? 0) + 1 }))}
    />
  )
  const logPanel = (
    <LogPanel layout={layout} onOpenCampaign={onOpenCampaign} assistantOpenRequest={assistantOpenRequest} isActive={isActive} diagnosticsRevision={diagnosticsRevision} aiChatEnabled={!!aiChatAgents}
      onDiagnosticAction={(campaign, action) => setDiagnosticActionRequest({ campaign, action, requestId: crypto.randomUUID() })}
      onOpenPage={handleOpenGuidePage} />
  )
  const campaignPanel = (
    <CampaignPanel
      layout={layout}
      renderToday={onOpenAssistantPath ? actions => <CampaignTodayCard isActive={isActive} onOpenCampaign={actions.open} onAction={actions.run} onOpenPath={onOpenAssistantPath} /> : undefined}
      accountStrip={isNewLayout ? <CampaignAccountToggle dockable={accountPaneDockable} filterAccountId={filterAccountId} onClearFilter={() => setFilterAccountId(null)} /> : undefined}
      sidePane={isNewLayout ? logPanel : undefined}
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
      onRestoreAccountFilter={setFilterAccountId}
      randomPlanRequest={randomPlanRequest}
      dataGroupCampaignRequest={dataGroupCampaignRequest}
      onDataGroupCampaignRequestHandled={onDataGroupCampaignRequestHandled}
    />
  )

  // Giao diện mới: khung tài khoản (ẩn / hiện, kéo được), rồi danh sách, rồi chi tiết / tiến trình (CampaignPanel tự chia hai cột sau).
  if (isNewLayout) return (
    <div className="campaign-page-shell is-new" key="new" ref={shellRef}>
      <CampaignAccountPane isActive={isActive} dockable={accountPaneDockable}>{accountPanel}</CampaignAccountPane>
      {campaignPanel}
    </div>
  )

  return (
    <div className="campaign-page-shell" key="classic">
    {onOpenCampaign && onOpenAssistantPath && <CampaignTodayBar isActive={isActive} onOpenCampaign={onOpenCampaign} onOpenPath={onOpenAssistantPath} />}
    <div className="campaign-page" ref={containerRef}>
      {/* Account Panel */}
      <div className="campaign-page-panel" style={{ width: panelWidths[0], minWidth: 180 }}>
        {accountPanel}
      </div>

      {/* Resize Handle 1 */}
      <div
        className="resize-handle"
        onMouseDown={(e) => handleMouseDown(0, e)}
      />

      {/* Campaign Panel (takes remaining space) */}
      <div className="campaign-page-panel" style={{ flex: 1, minWidth: 300 }}>
        {campaignPanel}
      </div>

      {/* Resize Handle 2 */}
      <div
        className="resize-handle"
        onMouseDown={(e) => handleMouseDown(1, e)}
      />

      {/* Log Panel */}
      <div className="campaign-page-panel" style={{ width: panelWidths[2], minWidth: 200 }}>
        {logPanel}
      </div>
    </div>
    </div>
  )
}
