-- Nền thử V701 (dùng sau pgbase.sh + V697): thêm các bảng / cột production mà V700 và V701 đọc, rồi v701-smoke.sh áp V700.
ALTER TABLE public.chat_zalo_account_organization ADD COLUMN IF NOT EXISTS chat_zalo_account_id bigint,
  ADD COLUMN IF NOT EXISTS organization_id bigint, ADD COLUMN IF NOT EXISTS is_active boolean DEFAULT true;
CREATE TABLE IF NOT EXISTS public.chat_zalo_account_conversation(id bigint PRIMARY KEY, chat_zalo_account_id bigint, zalo_id text, conversation_type text);
CREATE TABLE IF NOT EXISTS public.chat_zalo_conversation(id bigint PRIMARY KEY, organization_id bigint, chat_zalo_account_conversation_id bigint, public_id uuid);
CREATE TABLE IF NOT EXISTS public.chat_zalo_message(id bigint PRIMARY KEY, organization_id bigint, chat_zalo_conversation_id bigint,
  zalo_sent_at timestamptz, is_self boolean, message_type text, content_text text, media_action text);
ALTER TABLE public.auto_campaign_input_data ADD COLUMN IF NOT EXISTS name text;
ALTER TABLE public.auto_campaign_details ADD COLUMN IF NOT EXISTS input_data_id bigint, ADD COLUMN IF NOT EXISTS data jsonb;
CREATE TABLE IF NOT EXISTS public.auto_campaign_detail_zalo_engagement(campaign_detail_id bigint PRIMARY KEY, organization_id bigint, staff_id bigint,
  account_id bigint, account_zalo_uid text, target_zalo_uid text, action_type text, sent_at timestamptz, tracking_until timestamptz,
  seen_at timestamptz, responded_at timestamptz, reacted_at timestamptz, friended_at timestamptz, updated_at timestamptz);
CREATE TABLE IF NOT EXISTS private.auto_report_snapshots(staff_id bigint, organization_id bigint, report_date date, built_at timestamptz, payload jsonb);
ALTER TABLE public.auto_staff_device_presence ADD COLUMN IF NOT EXISTS runtime_state jsonb;
