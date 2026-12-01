-- V700 (chỉ mục): hai chỉ mục một phần cho aka_agent_assistant_sales_today_v1 (khách trả lời / đồng ý kết bạn gần đây).
-- Chạy RIÊNG từng lệnh, KHÔNG trong giao dịch (CONCURRENTLY), sau migration_v700_aka_assistant_sales_today.sql.
-- Lý do: nhân viên lớn nhất có 36 nghìn lượt trong khung theo dõi 72 giờ (đo 01/12/2026) mà chỉ ~3% có phản hồi; chỉ mục
-- (organization_id, staff_id, tracking_until) sẵn có buộc đọc cả 36 nghìn dòng để tìm vài trăm. Cập nhật responded_at /
-- friended_at chỉ xảy ra một lần mỗi lượt nên chi phí ghi nhỏ; cập nhật seen_at vẫn HOT.
CREATE INDEX CONCURRENTLY IF NOT EXISTS auto_campaign_engagement_responded_v700
  ON public.auto_campaign_detail_zalo_engagement (organization_id, staff_id, responded_at DESC)
  WHERE responded_at IS NOT NULL;
CREATE INDEX CONCURRENTLY IF NOT EXISTS auto_campaign_engagement_friended_v700
  ON public.auto_campaign_detail_zalo_engagement (organization_id, staff_id, friended_at DESC)
  WHERE friended_at IS NOT NULL;
