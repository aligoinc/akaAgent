import { create } from 'zustand'
import type { KeywordBotStates } from '../../../shared/keywordBot'

interface KeywordBotStore {
  /** Trạng thái từng tài khoản do bộ chạy trong app báo. `enabled` cũng là điều kiện hiện menu. */
  states: KeywordBotStates | null
  setStates: (states: KeywordBotStates | null) => void
}

export const useKeywordBotStore = create<KeywordBotStore>(set => ({
  states: null,
  setStates: states => set({ states })
}))
