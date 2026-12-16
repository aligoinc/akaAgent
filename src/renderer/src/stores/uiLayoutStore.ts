import { create } from 'zustand'

/** Giao diện trang Chiến dịch + menu trái: `new` (mặc định) hoặc `classic` (bố cục cũ, khách đổi qua lại bất cứ lúc nào). */
export type UiLayout = 'new' | 'classic'

const LAYOUT_KEY = 'aka.ui.layout.v1'
const PANE_KEY = 'aka.ui.campaignPane.v1'
const WIDE_PANE_KEY = 'aka.ui.campaignWidePane.v1'
const MENU_KEY = 'aka.ui.menuCollapsed.v1'
const ACCOUNT_PANEL_KEY = 'aka.ui.accountPanel.v1'
const ACCOUNT_PANEL_WIDTH_KEY = 'aka.ui.accountPanelWidth.v1'
const SIDE_COLLAPSED_KEY = 'aka.ui.campaignSideCollapsed.v1'
/** Ba mục của khung bên phải trang Chiến dịch (như Web): Chi tiết · Tiến trình · Trợ lý. */
export type CampaignSideView = 'detail' | 'progress' | 'assistant'
/** Bề rộng khung bên phải khi thu gọn thành dải nút (khớp CSS). */
export const CAMPAIGN_SIDE_RAIL_WIDTH = 72
export const CAMPAIGN_PANE_MIN = 300
export const CAMPAIGN_PANE_MAX = 900
/** Khung tài khoản bên trái: cùng giới hạn với Web và giao diện cũ. */
export const ACCOUNT_PANEL_MIN = 180
export const ACCOUNT_PANEL_MAX = 500

function read(key: string): string | null {
  try { return window.localStorage.getItem(key) } catch { return null }
}
function write(key: string, value: string): void {
  try { window.localStorage.setItem(key, value) } catch { /* Không lưu được thì lần sau về mặc định. */ }
}

export const clampCampaignPane = (width: number): number => Math.min(CAMPAIGN_PANE_MAX, Math.max(CAMPAIGN_PANE_MIN, Math.round(width)))

export const clampAccountPanel = (width: number): number => Math.min(ACCOUNT_PANEL_MAX, Math.max(ACCOUNT_PANEL_MIN, Math.round(width)))

interface UiLayoutState {
  layout: UiLayout
  setLayout: (layout: UiLayout) => void
  /** Menu trái của giao diện mới thu gọn còn biểu tượng. */
  menuCollapsed: boolean
  setMenuCollapsed: (collapsed: boolean) => void
  /** Bề rộng khung chi tiết / tiến trình bên phải của giao diện mới; null = tự tính theo chỗ còn lại (chưa kéo lần nào). */
  campaignPaneWidth: number | null
  setCampaignPaneWidth: (width: number, save?: boolean) => void
  /** Bề rộng riêng khi khung đang hiện bảng (Data, Kết quả…); null = tự tính theo cửa sổ. */
  campaignWidePaneWidth: number | null
  setCampaignWidePaneWidth: (width: number, save?: boolean) => void
  /** Mục đang xem ở khung bên phải (giao diện mới). Chỉ giữ trong lần mở app này. */
  sideView: CampaignSideView
  /** Mục gần nhất giữa Tiến trình và Trợ lý, để khung đó giữ nguyên nội dung lúc khách sang Chi tiết. */
  sideLogView: Exclude<CampaignSideView, 'detail'>
  /** Khung bên phải thu gọn còn dải nút. Khách tự thu gọn / mở thì máy nhớ; tự mở vì chọn chiến dịch hay hỏi Trợ lý thì không ghi nhớ. */
  sideCollapsed: boolean
  /** Phóng khung ra cả trang, danh sách tạm bị che. Không lưu. */
  sideExpanded: boolean
  openSide: (view: CampaignSideView, remember?: boolean) => void
  collapseSide: () => void
  setSideExpanded: (expanded: boolean) => void
  /** Không còn chiến dịch nào được chọn: khung về Tiến trình, không tự mở hay đóng khung. */
  leaveSideDetail: () => void
  /** Khung tài khoản bên trái trang Chiến dịch (giao diện mới): mặc định hiện, khách ẩn / hiện và máy nhớ lại. */
  accountPanelShown: boolean
  setAccountPanelShown: (shown: boolean) => void
  /** Bề rộng khách đã kéo; null = tự tính theo cửa sổ. */
  accountPanelWidth: number | null
  setAccountPanelWidth: (width: number | null) => void
  /** Cửa sổ quá hẹp để đặt khung cạnh danh sách: khung mở đè lên danh sách. Không lưu. */
  accountsOpen: boolean
  setAccountsOpen: (open: boolean) => void
  /** Mục "Tài khoản" của menu trái: hiện khung tài khoản dù đang ẩn. */
  showAccounts: () => void
}

export const useUiLayoutStore = create<UiLayoutState>((set) => ({
  layout: read(LAYOUT_KEY) === 'classic' ? 'classic' : 'new',
  setLayout: layout => { write(LAYOUT_KEY, layout); set({ layout, accountsOpen: false, sideExpanded: false }) },
  menuCollapsed: read(MENU_KEY) === '1',
  setMenuCollapsed: menuCollapsed => { write(MENU_KEY, menuCollapsed ? '1' : '0'); set({ menuCollapsed }) },
  campaignPaneWidth: Number(read(PANE_KEY)) > 0 ? clampCampaignPane(Number(read(PANE_KEY))) : null,
  setCampaignPaneWidth: (width, save = true) => {
    const campaignPaneWidth = clampCampaignPane(width)
    if (save) write(PANE_KEY, String(campaignPaneWidth))
    set({ campaignPaneWidth })
  },
  campaignWidePaneWidth: Number(read(WIDE_PANE_KEY)) > 0 ? clampCampaignPane(Number(read(WIDE_PANE_KEY))) : null,
  setCampaignWidePaneWidth: (width, save = true) => {
    const campaignWidePaneWidth = clampCampaignPane(width)
    if (save) write(WIDE_PANE_KEY, String(campaignWidePaneWidth))
    set({ campaignWidePaneWidth })
  },
  sideView: 'progress',
  sideLogView: 'progress',
  sideCollapsed: read(SIDE_COLLAPSED_KEY) === '1',
  sideExpanded: false,
  openSide: (sideView, remember = false) => {
    if (remember) write(SIDE_COLLAPSED_KEY, '0')
    set(sideView === 'detail' ? { sideView, sideCollapsed: false } : { sideView, sideLogView: sideView, sideCollapsed: false })
  },
  collapseSide: () => { write(SIDE_COLLAPSED_KEY, '1'); set({ sideCollapsed: true, sideExpanded: false }) },
  setSideExpanded: sideExpanded => set({ sideExpanded }),
  leaveSideDetail: () => set(state => state.sideView === 'detail' ? { sideView: 'progress', sideLogView: 'progress', sideExpanded: false } : state),
  accountPanelShown: read(ACCOUNT_PANEL_KEY) !== '0',
  setAccountPanelShown: accountPanelShown => { write(ACCOUNT_PANEL_KEY, accountPanelShown ? '1' : '0'); set({ accountPanelShown }) },
  accountPanelWidth: Number(read(ACCOUNT_PANEL_WIDTH_KEY)) > 0 ? clampAccountPanel(Number(read(ACCOUNT_PANEL_WIDTH_KEY))) : null,
  setAccountPanelWidth: width => {
    const accountPanelWidth = width === null ? null : clampAccountPanel(width)
    write(ACCOUNT_PANEL_WIDTH_KEY, accountPanelWidth === null ? '' : String(accountPanelWidth))
    set({ accountPanelWidth })
  },
  accountsOpen: false,
  setAccountsOpen: accountsOpen => set({ accountsOpen }),
  showAccounts: () => { write(ACCOUNT_PANEL_KEY, '1'); set({ accountPanelShown: true, accountsOpen: true }) }
}))
