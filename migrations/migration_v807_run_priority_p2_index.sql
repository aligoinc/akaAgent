-- V807 p2. Chạy riêng ngoài giao dịch.
CREATE INDEX CONCURRENTLY idx_auto_campaigns_run_priority ON public.auto_campaigns (account_id)
WHERE run_priority <> 0 AND COALESCE(is_delete, false) = false;
