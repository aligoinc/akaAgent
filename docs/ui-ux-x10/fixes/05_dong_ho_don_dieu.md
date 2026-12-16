# 05. Khung tiến trình đứng khi máy bị chỉnh lùi giờ (vòng 1)

Phát hiện: `fuzz-pure.cjs` `logStore.final` ~24 mỗi hạt giống (đồng hồ giả lùi 1 phút / 1 giờ / 1 ngày).
Nguyên nhân: `appendCampaignLogs` tính lúc vẽ kế tiếp bằng `Date.now()`; máy lùi X thì đợi X.
Cách sửa: dùng `monotonicNow()`, lần vẽ đầu ngay, chặn thời gian chờ tối đa 250 ms. Cùng kiểu ở `uiSnapshotSync.ts`, `useCampaignToday.ts` (`useThrottledKey`, `useTodayNumbers`), `campaignStore.ts` (đọc sẵn trang), `CampaignOverviewTab.tsx` (bộ nhớ số đếm): đổi sang đồng hồ đơn điệu.
Giữ nguyên: giờ hiển thị cho khách vẫn là giờ máy.
