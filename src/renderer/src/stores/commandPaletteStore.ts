import { create } from 'zustand'
import type { PaletteVerb } from '../../../shared/commandPalette'

export interface PaletteCampaignRequest {
  seq: number
  verb: PaletteVerb
  campaignId: number
}

interface CommandPaletteState {
  open: boolean
  /** Chữ điền sẵn lúc mở. */
  initialText: string
  /** Việc chọn trong bảng lệnh cho một chiến dịch: trang Chiến dịch làm bằng đúng nút trên dòng (có Hoàn tác). */
  campaignRequest: PaletteCampaignRequest | null
  show: (initialText?: string) => void
  close: () => void
  requestCampaign: (verb: PaletteVerb, campaignId: number) => void
  clearCampaignRequest: (seq: number) => void
}

let seq = 0

/** Ô "Tìm chiến dịch, tài khoản… hoặc gõ việc muốn làm" (Ctrl K / ⌘K). */
export const useCommandPaletteStore = create<CommandPaletteState>(set => ({
  open: false,
  initialText: '',
  campaignRequest: null,
  show: (initialText = '') => set({ open: true, initialText }),
  close: () => set({ open: false, initialText: '' }),
  requestCampaign: (verb, campaignId) => set({ open: false, initialText: '', campaignRequest: { seq: ++seq, verb, campaignId } }),
  clearCampaignRequest: value => set(state => state.campaignRequest?.seq === value ? { campaignRequest: null } : state)
}))
