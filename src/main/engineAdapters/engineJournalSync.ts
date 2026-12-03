/**
 * Mức `PRAGMA synchronous` của nhật ký engine v2 (desktopEngineJournal.ts). Tách riêng, không import Electron, để bài kiểm chạy bằng node.
 *
 * - Desktop: FULL. Mỗi lần ghi chờ xuống đĩa; máy khách hay mất điện / tắt ngang.
 * - App Server (VPS): NORMAL. Sự cố 03/12/2026: lúc cao điểm mỗi lần ghi FULL mất ~16 ms, cộng lại ~12 giây mỗi phút
 *   của luồng chính (dòng [ServerHealth] journalMs), đúng lúc luồng chính đã gần kịch một nhân.
 *   WAL + NORMAL vẫn không hỏng file và không mất dòng khi app tắt / văng / bị kill; chỉ khi cả máy sập hoặc mất điện mới có
 *   thể mất các dòng ghi sau lần đồng bộ WAL gần nhất.
 *   `AKA_AGENT_SERVER_JOURNAL_SYNC=full` trên VPS trả lại FULL mà không cần build lại.
 */
export type EngineJournalSync = 'FULL' | 'NORMAL'

export const SERVER_ENGINE_JOURNAL_SYNC_ENV = 'AKA_AGENT_SERVER_JOURNAL_SYNC'

/** App Server: `full` (không phân biệt hoa thường) thì FULL, còn lại (kể cả không đặt) là NORMAL. */
export function resolveServerEngineJournalSync(raw: string | undefined = process.env[SERVER_ENGINE_JOURNAL_SYNC_ENV]): EngineJournalSync {
  return raw?.trim().toLowerCase() === 'full' ? 'FULL' : 'NORMAL'
}
