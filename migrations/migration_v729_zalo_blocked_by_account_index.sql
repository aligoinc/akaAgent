-- V729 phần chỉ mục: danh sách người một tài khoản đang chặn (zalo_users.is_blocked = 1, ước ~700 dòng toàn bảng).
-- Chạy RIÊNG, ngoài giờ làm việc, một lệnh, không trong giao dịch (CONCURRENTLY đọc cả bảng 7,9 GB một lần; quá 2 phút của
-- supabase db query thì chạy theo cách lệnh dài của V714 p1). Không có chỉ mục này hàm V729 vẫn đúng, chỉ chậm hơn với tài khoản lớn.
-- Không làm PostgREST nạp lại schema. Gỡ: DROP INDEX CONCURRENTLY IF EXISTS public.idx_zalo_users_account_blocked;
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_zalo_users_account_blocked
  ON public.zalo_users USING btree (account_id) INCLUDE (zalo_uid) WHERE (is_blocked = 1);
