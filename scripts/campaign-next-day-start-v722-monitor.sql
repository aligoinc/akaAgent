-- Theo dõi sau khi apply V722 (chỉ đọc). Chạy: supabase db query --linked -f scripts/campaign-next-day-start-v722-monitor.sql -o json
-- Đặt ngày cần xem ở CTE k (mặc định hôm nay theo giờ VN).
--   1. md5 hai hàm nhận lượt: phải là bản V722 (legacy d42bca82…, engine c3f83e2a…).
--   2. Chiến dịch Hằng ngày bỏ tích "hôm sau tiếp tục" có kết quả gửi trong ngày đó từ 00:00 tới trước giờ chạy tiếp (X, thiếu thì 08:00;
--      X không chạy được thì giờ hẹn gốc): sau V722 phải gần như bằng 0. Lịch của chiến dịch đã đổi sau ngày đó thì giờ tính lại có thể lệch.
-- Số lần hàm nhận lượt dời lịch: log Postgres (Logs Explorer, nguồn postgres_logs) có dòng "next_day_start_defer campaign=…":
--   select count(*) from postgres_logs where event_message like '%next_day_start_defer%' (lọc theo khung giờ cần xem).
begin read only;
set local statement_timeout = '60s';
with k as (
  select coalesce(nullif(current_setting('aka.monitor_date', true), '')::date, (now() at time zone 'Asia/Ho_Chi_Minh')::date) as d
), c as (
  select id, organization_id, staff_id, action_id, status, schedule, original_schedule, daily_stop_time, extra_settings
  from public.auto_campaigns
  where is_delete = false
    and coalesce(nullif(lower(btrim(schedule_type)), ''), 'daily') = 'daily' and continue_next_day is not true
    and coalesce(action_id, '') not in ('facebook_newsfeed_interaction', 'zalo_message_birthday', 'zalo_message_group_realtime', 'sms_send', 'voice_call')
), x as (
  select c.*,
    case when jsonb_typeof(extra_settings -> 'nextDayStartTime') = 'string'
           and btrim(extra_settings ->> 'nextDayStartTime') ~ '^[0-9]{1,2}:[0-9]{2}(:[0-9]{2}(\.[0-9]+)?)?$'
           and split_part(btrim(extra_settings ->> 'nextDayStartTime'), ':', 1)::int <= 23
           and split_part(btrim(extra_settings ->> 'nextDayStartTime'), ':', 2)::int <= 59
         then split_part(btrim(extra_settings ->> 'nextDayStartTime'), ':', 1)::int * 60 + split_part(btrim(extra_settings ->> 'nextDayStartTime'), ':', 2)::int
         else 480 end as xmin
  from c
), t as (
  select x.*,
    case when xmin < 1439 and (daily_stop_time is null or xmin * 60 < floor(extract(epoch from daily_stop_time)))
         then make_time(xmin / 60, xmin % 60, 0)
         else date_trunc('second', (coalesce(original_schedule, schedule) at time zone 'Asia/Ho_Chi_Minh')::time)::time end as tgt
  from x
), w as (
  select t.*, (k.d::timestamp at time zone 'Asia/Ho_Chi_Minh') as day_start, ((k.d + t.tgt) at time zone 'Asia/Ho_Chi_Minh') as resume_at
  from t cross join k
), early as (
  select w.id, w.organization_id, w.action_id, w.tgt, n.cnt, n.first_at
  from w
  cross join lateral (
    select count(*) as cnt, min(d.created_at) as first_at
    from public.auto_campaign_details d
    where d.campaign_id = w.id and d.is_delete = false and d.created_at >= w.day_start and d.created_at < w.resume_at
  ) n
  where n.cnt > 0
)
select json_build_object(
  'date', (select d from k),
  'claim_md5', (select json_object_agg(p.proname, md5(pg_get_functiondef(p.oid))) from pg_proc p join pg_namespace s on s.oid = p.pronamespace
                 where s.nspname = 'public' and p.proname in ('aka_agent_claim_campaign_runtime_v2', 'aka_agent_engine_claim_target_v1')),
  'v722_helpers', (select count(*) from pg_proc p join pg_namespace s on s.oid = p.pronamespace
                    where s.nspname = 'private' and p.proname in ('aka_agent_next_day_start_time', 'aka_agent_next_day_start_defer')),
  'unticked_campaigns', (select count(*) from w),
  'ran_before_resume_campaigns', (select count(*) from early),
  'ran_before_resume_actions', (select coalesce(sum(cnt), 0) from early),
  'ran_before_resume_orgs', (select count(distinct organization_id) from early),
  'sample', (select json_agg(json_build_object('campaign', id, 'org', organization_id, 'action', action_id, 'resume_at', tgt,
               'first_at', to_char(first_at at time zone 'Asia/Ho_Chi_Minh', 'HH24:MI'), 'actions', cnt) order by cnt desc)
             from (select * from early order by cnt desc limit 15) s)
) as result;
rollback;
