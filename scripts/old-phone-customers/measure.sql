-- Read-only proxy for the first 5,000 messages. Never flush shared buffers.
BEGIN READ ONLY;
SET LOCAL statement_timeout = '60s';
SET LOCAL jit = off;
EXPLAIN (ANALYZE, BUFFERS, TIMING OFF)
WITH largest AS MATERIALIZED (
  SELECT staff_id,organization_id,count(*) n FROM public.auto_campaigns
  WHERE action_id LIKE 'zalo\_message\_%' AND staff_id IS NOT NULL GROUP BY 1,2 ORDER BY 3 DESC LIMIT 1
), sources AS MATERIALIZED (SELECT a.id FROM public.auto_accounts a JOIN largest l USING(staff_id,organization_id)
WHERE a.flatform_type='zalo' AND a.is_delete IS NOT TRUE AND (a.is_aka_agent_enabled OR NOT public.aka_agent_app_access_separate(a.organization_id))),
ordered AS MATERIALIZED (
SELECT cp.id,cp.staff_id,cp.organization_id,cp.created_at FROM public.auto_campaigns cp JOIN largest l USING(staff_id,organization_id)
WHERE cp.account_id in (select id from sources) AND cp.action_id LIKE 'zalo\_message\_%'
 AND cp.created_at>=(((now() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date-89)::timestamp AT TIME ZONE 'Asia/Ho_Chi_Minh')
ORDER BY cp.created_at desc,cp.id desc
), sent AS MATERIALIZED (
SELECT c.id cid,c.staff_id,c.organization_id,d.* FROM ordered c CROSS JOIN LATERAL (
SELECT d.id,d.created_at,d.account_id,d.input_data_id,d.data->'target' AS target
FROM public.auto_campaign_details d WHERE d.campaign_id=c.id AND d.status='thành công' AND d.is_delete=false
AND d.action_code IN ('zalo_message_friend','zalo_message_stranger') AND d.account_id+0 =any(array(select id from sources)) AND d.created_at<=now()
ORDER BY d.created_at DESC,d.id DESC LIMIT 5001) d LIMIT 5000
)
SELECT count(*),count(distinct s.cid),count(distinct public.normalize_phone(coalesce(nullif(trim(s.target->>'phone'),''),
nullif(trim(s.target#>>'{raw,inputData,phone}'),''),nullif(trim(i.phone),''),ct.phone))),sum(length(coalesce(ct.extra_data->>'zaloTagNames',''))),
(select n from largest),(select count(*) from ordered) FROM sent s
LEFT JOIN LATERAL (SELECT inp.phone FROM public.auto_campaign_input_data inp WHERE inp.id=s.input_data_id AND inp.campaign_id=s.cid
AND (nullif(trim(s.target->>'phone'),'') IS NULL OR nullif(trim(s.target->>'displayName'),'') IS NULL) LIMIT 1) i ON true
LEFT JOIN LATERAL (SELECT a.phone,a.extra_data FROM public.auto_account_contacts a WHERE a.staff_id+0=s.staff_id AND a.organization_id+0=s.organization_id
 AND a.account_id=s.account_id AND a.contact_type='person' AND a.is_delete=false AND a.uid=s.target->>'uid' LIMIT 1) ct ON true;
ROLLBACK;
