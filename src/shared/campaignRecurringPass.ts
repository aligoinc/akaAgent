// Luật chung cho lịch tuần / tháng có "làm mới data" (refresh_data). Dùng ở bước bảo trì lịch đầu ngày và lúc chạy xong
// danh sách (Desktop + App Server). Engine v2 trong DB làm theo cùng luật (migration V650). Lịch hằng ngày không tích
// "hôm sau tiếp tục" có luật riêng ở campaignNextDayStart.ts (ngày mới chạy tiếp lúc X, anh chốt 04/12/2026).

export interface RecurringPassInputRow {
  status: string
  isDelete?: boolean
}

/**
 * Danh sách đã chạy xong để làm mới cho lượt sau chưa. Data "tạm dừng" (vd. nhóm Zalo đã mất, mã 161 với
 * input_effect = pause) không bao giờ tự xong và câu đặt lại cũng bỏ qua nó, nên coi là đã xong; nhưng phải
 * còn ít nhất một dòng "hoàn thành", không thì làm mới cũng không có gì để chạy.
 */
export function isRefreshablePassDone(rows: readonly RecurringPassInputRow[]): boolean {
  let done = 0
  for (const row of rows) {
    if (row.isDelete) continue
    if (row.status === 'hoàn thành') {
      done += 1
      continue
    }
    if (row.status === 'tạm dừng') continue
    return false
  }
  return done > 0
}

export interface RecurringCampaignShape {
  scheduleType?: string | null
  refreshData?: boolean | null
  continueNextDay?: boolean | null
  dailyStopTime?: string | null
}

/** Lịch tuần / tháng có làm mới data: chạy xong danh sách thì hẹn lượt kế thay vì "hoàn thành". */
export function isRecurringRefreshCampaign(campaign: RecurringCampaignShape): boolean {
  const type = campaign.scheduleType || 'daily'
  return (type === 'weekly' || type === 'monthly') && campaign.refreshData === true
}
