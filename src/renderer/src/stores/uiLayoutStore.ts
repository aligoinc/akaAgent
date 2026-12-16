import { create } from 'zustand'

/** Giao diện trang Chiến dịch + menu trái: `new` (mặc định) hoặc `classic` (bố cục cũ, khách đổi qua lại bất cứ lúc nào). */
export type UiLayout = 'new' | 'classic'

const LAYOUT_KEY = 'aka.ui.layout.v1'
const PANE_KEY = 'aka.ui.campaignPane.v1'
const WIDE_PANE_KEY = 'aka.ui.campaignWidePane.v1'
const MENU_KEY = 'aka.ui.menuCollapsed.v1'
export const CAMPAIGN_PANE_MIN = 300
export const CAMPAIGN_PANE_MAX = 900
const CAMPAIGN_PANE_DEFAULT = 380

function read(key: string): string | null {
  try { return window.localStorage.getItem(key) } catch { return null }
}
function write(key: string, value: string): void {
  try { window.localStorage.setItem(key, value) } catch { /* Không lưu được thì lần sau về mặc định. */ }
}

export const clampCampaignPane = (width: number): number => Math.min(CAMPAIGN_PANE_MAX, Math.max(CAMPAIGN_PANE_MIN, Math.round(width)))

interface UiLayoutState {
  layout: UiLayout
  setLayout: (layout: UiLayout) => void
  /** Menu trái của giao diện mới thu gọn còn biểu tượng. */
  menuCollapsed: boolean
  setMenuCollapsed: (collapsed: boolean) => void
  /** Bề rộng khung chi tiết / tiến trình bên phải của giao diện mới. */
  campaignPaneWidth: number
  setCampaignPaneWidth: (width: number, save?: boolean) => void
  /** Bề rộng riêng khi khung đang hiện bảng (Data, Kết quả…); null = tự tính theo cửa sổ. */
  campaignWidePaneWidth: number | null
  setCampaignWidePaneWidth: (width: number, save?: boolean) => void
  /** Bảng "Tất cả tài khoản" của giao diện mới đang mở. */
  accountsOpen: boolean
  setAccountsOpen: (open: boolean) => void
}

export const useUiLayoutStore = create<UiLayoutState>((set) => ({
  layout: read(LAYOUT_KEY) === 'classic' ? 'classic' : 'new',
  setLayout: layout => { write(LAYOUT_KEY, layout); set({ layout, accountsOpen: false }) },
  menuCollapsed: read(MENU_KEY) === '1',
  setMenuCollapsed: menuCollapsed => { write(MENU_KEY, menuCollapsed ? '1' : '0'); set({ menuCollapsed }) },
  campaignPaneWidth: clampCampaignPane(Number(read(PANE_KEY)) || CAMPAIGN_PANE_DEFAULT),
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
  accountsOpen: false,
  setAccountsOpen: accountsOpen => set({ accountsOpen })
}))
