UPDATE public.auto_system_settings
SET value = (value::jsonb || '{"mode":"all"}'::jsonb)::text, updated_at = now()
WHERE id = 256 AND key = 'web_post.campaigns' AND is_active
  AND value::jsonb = '{"limits": {"maxDaily": 20, "defaultDaily": 5, "minSleepSeconds": 60}, "autoPost": true, "organizationIds": [1]}'::jsonb
RETURNING id, value, to_char(now() at time zone 'Asia/Ho_Chi_Minh','YYYY-MM-DD HH24:MI:SS') vn;
