// Bộ chạy cũ (tài khoản bật "Chạy ngẫu nhiên") nhận kết quả của block "[engine] fb_page_post_api" thế nào: dùng đúng code thật của
// src/shared (parseActionResultOutput, ActionResultSession, ActionStatusCatalog) với các bước như actionResultRuntime.ts
// (validateActionResultStep rồi writeManagedActionResult). Dùng chung cho bài kiểm và tầng block của bộ kiểm thử lặp.
'use strict'
const path = require('node:path')
const { createLoader, root } = require('../find-data-push/load-scheduler.cjs')
const V = require('../build-v719-sql.cjs')

const ACTION = 'fb_post_page'
// Trạng thái + chính sách chung của production (đọc chỉ đọc 04/12/2026): đăng fanpage không có dòng riêng theo thao tác.
const STATUSES = [
  { id: 1, code: 'campaign_detail_success', statusValue: 'thành công' }, { id: 2, code: 'campaign_detail_failed', statusValue: 'thất bại' },
  { id: 3, code: 'campaign_detail_error', statusValue: 'lỗi' }, { id: 4, code: 'campaign_detail_skipped', statusValue: 'bỏ qua' }
].map(s => ({ ...s, name: s.statusValue, color: null, componentType: 'campaign_detail', platform: 'all', isActive: true, isDelete: false }))
const POLICIES = [
  { id: 1, statusId: 1, reportGroup: 'success', countsTowardLimit: true, badTargetEffect: 'reset', resetErrorStreak: true },
  { id: 2, statusId: 2, reportGroup: 'failure', countsTowardLimit: true, badTargetEffect: 'increment', resetErrorStreak: true },
  { id: 3, statusId: 3, reportGroup: 'failure', countsTowardLimit: false, badTargetEffect: 'increment', resetErrorStreak: false },
  { id: 4, statusId: 4, reportGroup: 'skipped', countsTowardLimit: false, badTargetEffect: 'ignore', resetErrorStreak: false }
].map(p => ({ ...p, actionCode: null, inputEffect: 'complete', isActive: true, isDelete: false }))

// Cột auto_error bộ chạy cũ đọc. Mã mới: do bộ sinh V719 khai. NET01 / CFG20: dòng dùng chung của production (id 103 / 164, đọc 04/12/2026),
// V719 không đổi; NET01 có update_status_campaign 'chờ xử lý' (lượt dừng, lượt quét sau chạy tiếp).
const SHARED_ROWS = {
  err_network_offline: { detailMode: null, statusCampaign: 'chờ xử lý', notiCampaign: 'Kết nối mạng tạm thời gián đoạn' },
  err_media_local_file_missing: { detailMode: null, statusCampaign: null, notiCampaign: null }
}
const errorRow = code => {
  const added = V.CODES.find(c => c.code === code)
  return added ? V.legacyOf(added) : SHARED_ROWS[code] ?? null
}

// Kết quả bộ chạy cũ phải ra cho từng mã (anh chốt 04/12: FB58–FB60 thất bại, không tính lượt, không cộng chuỗi, chạy tiếp Page khác).
const EXPECTED = {
  err_fb_page_not_managed: { status: 'thất bại', limit: false, bad: 'ignore', campaign: null },
  err_fb_page_video_failed: { status: 'thất bại', limit: false, bad: 'ignore', campaign: null },
  err_fb_page_reels_invalid: { status: 'thất bại', limit: false, bad: 'ignore', campaign: null },
  // Engine hẹn lại sau 24 giờ; bộ chạy cũ không hẹn được nên đóng Page cho lượt đó (không tính lượt).
  err_fb_page_reels_daily_limit: { status: 'thất bại', limit: false, bad: 'ignore', campaign: null },
  err_media_video_too_large: { status: 'lỗi', limit: false, bad: 'increment', campaign: 'tạm dừng' },
  err_media_local_file_missing: { status: 'lỗi', limit: false, bad: 'increment', campaign: null },
  // Engine trả Page về hàng đợi; bộ chạy cũ đóng Page (giới hạn đã báo anh 04/12), không tính lượt.
  err_network_offline: { status: 'lỗi', limit: false, bad: 'increment', campaign: 'chờ xử lý' }
}

function createLegacyContract() {
  const load = createLoader()
  const { ActionStatusCatalog } = load(path.join(root, 'src/shared/actionStatusPolicy.ts'))
  const { ActionResultSession, parseActionResultOutput, actionResultSignature } = load(path.join(root, 'src/shared/actionResultSession.ts'))
  const catalog = new ActionStatusCatalog(STATUSES, POLICIES)
  let unit = 0

  /**
   * Một kết quả actionResult của block đi qua bộ chạy cũ. Ném ResultContractError (bộ chạy cũ sẽ tạm dừng chiến dịch) nếu sai hợp đồng.
   * Trả kết quả hiệu lực + hiệu ứng chiến dịch của dòng auto_error.
   */
  function accept(row, unitInputId) {
    // validateActionResultStep
    const output = parseActionResultOutput(row)
    if (!output) throw new Error('kết quả không có statusCode')
    if (output.actionCode !== ACTION) throw new Error(`thao tác lạ: ${output.actionCode}`)
    const suppliedIdValid = row.inputDataId == null || typeof row.inputDataId === 'number'
      || (typeof row.inputDataId === 'string' && /^\d+$/.test(row.inputDataId))
    const id = row.inputDataId == null ? unitInputId : Number(row.inputDataId)
    if (!suppliedIdValid || !Number.isSafeInteger(id) || id !== unitInputId) throw new Error(`inputDataId không thuộc lượt: ${row.inputDataId}`)
    const error = output.errorCode ? errorRow(output.errorCode) : null
    if (output.errorCode && !error) throw new Error(`mã lỗi bộ chạy cũ chưa biết: ${output.errorCode}`)
    catalog.resolve(output, error ? { detailMode: error.detailMode, detailStatusId: null, inputEffect: null } : null)
    actionResultSignature(row, unitInputId)
    // writeManagedActionResult (nền tảng facebook: cột đếm của auto_error chỉ dùng khi detail_mode khác NULL)
    const counting = !!error && error.detailMode != null
    const override = error ? { detailMode: error.detailMode, detailStatusId: null, inputEffect: null,
      ...(counting ? { countsTowardLimit: false, badTargetEffect: 'ignore', resetErrorStreak: false } : {}) } : null
    const session = new ActionResultSession(catalog, `unit-${++unit}`)
    const prepared = session.prepare(String(id), { actionCode: output.actionCode, statusCode: output.statusCode,
      errorCode: output.errorCode, operationState: output.operationState }, override, {})
    session.record(String(id), prepared.key, prepared.effective.createDetail ? '1' : null, prepared.effective)
    return { effective: prepared.effective, target: session.target(String(id)), campaign: error?.statusCampaign ?? null, error }
  }

  /** So với bảng EXPECTED; trả danh sách chỗ lệch (rỗng = đúng). */
  function problemsOf(row, unitInputId) {
    let got
    try { got = accept(row, unitInputId) } catch (error) { return [`bộ chạy cũ từ chối kết quả: ${error.message || error}`] }
    const want = EXPECTED[row.errorCode]
    if (!want) return [`chưa có kỳ vọng bộ chạy cũ cho mã ${row.errorCode}`]
    const out = []
    const e = got.effective
    if (!e.createDetail) out.push('bộ chạy cũ không ghi dòng lịch sử')
    if (e.statusValue !== want.status) out.push(`trạng thái ${e.statusValue}, cần ${want.status}`)
    if (e.countsTowardLimit !== want.limit) out.push(`tính lượt ${e.countsTowardLimit}, cần ${want.limit}`)
    if (e.badTargetEffect !== want.bad) out.push(`chuỗi lỗi ${e.badTargetEffect}, cần ${want.bad}`)
    // Bài có thể đã lên Facebook (không rõ / đã gửi) thì không bao giờ được làm lại.
    if (got.target.inputEffect !== 'complete') out.push(`data ${got.target.inputEffect}, cần complete`)
    if (got.campaign !== want.campaign) out.push(`chiến dịch ${got.campaign}, cần ${want.campaign}`)
    return out
  }

  return { accept, problemsOf, catalog }
}

module.exports = { createLegacyContract, EXPECTED, errorRow, ACTION }
