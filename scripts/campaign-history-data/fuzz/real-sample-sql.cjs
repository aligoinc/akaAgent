// prints read-only extraction SQL for a staff id: node gen-sql.cjs meta|data <staff> [campaignLimit] [dataCap]
const [, , kind, staff, campLimit = '15', dataCap = '300'] = process.argv
const D = (x) => `CASE WHEN ${x} IS NULL THEN NULL ELSE left(${x},3) || translate(substr(${x},4),'0123456789', substr('01234567890123456789', 2 + (get_byte(decode(md5(${x}),'hex'),0) % 9), 10)) END`
const N = (x) => `CASE WHEN ${x} IS NULL THEN NULL WHEN btrim(${x}, E' \\t\\n\\r') = '' THEN ${x} ELSE 'Khách Đ' || upper(left(md5(${x}),5)) END`
const J = (x, anon) => `CASE jsonb_typeof(${x}) WHEN 'string' THEN to_jsonb(${anon(`(${x}#>>'{}')`)}) WHEN 'number' THEN to_jsonb(${D(`(${x}#>>'{}')`)}) WHEN 'object' THEN '{"x":1}'::jsonb WHEN 'array' THEN '[1]'::jsonb ELSE ${x} END`
const camps = `SELECT id FROM (SELECT c.id, row_number() over (order by c.created_at desc) rn FROM public.auto_campaigns c
  WHERE c.staff_id = ${staff} AND c.created_at > now() - interval '110 days' AND c.action_id like 'zalo_message%') z WHERE rn <= ${campLimit}`
if (kind === 'meta') {
  console.log(`begin read only; set local statement_timeout='30s';
SELECT json_build_object(
 'staff', (SELECT json_build_object('id',s.id,'org',s.organization_id) FROM public.org_staff s WHERE s.id=${staff}),
 'separate', (SELECT public.aka_agent_app_access_separate(s.organization_id) FROM public.org_staff s WHERE s.id=${staff}),
 'accounts', (SELECT json_agg(json_build_array(a.id,a.staff_id,a.organization_id,a.flatform_type,'TK '||a.id,a.is_delete,a.is_aka_agent_enabled)) FROM public.auto_accounts a WHERE a.staff_id=${staff}),
 'campaigns', (SELECT json_agg(json_build_array(c.id,c.staff_id,c.organization_id,c.account_id,c.action_id,c.created_at,'Chiến dịch '||c.id,c.is_delete)) FROM public.auto_campaigns c WHERE c.id IN (${camps})));
rollback;`)
} else if (kind === 'data') {
  console.log(`begin read only; set local statement_timeout='60s';
WITH d AS MATERIALIZED (SELECT * FROM (SELECT d.*, row_number() over (partition by d.campaign_id order by d.id desc) rn FROM public.auto_campaign_input_data d WHERE d.campaign_id IN (${camps})) z WHERE rn <= ${dataCap}),
x AS MATERIALIZED (SELECT x.id, x.campaign_id, x.account_id, x.input_data_id, x.action_code, x.created_at, x.status, x.report_group, x.error_code, x.is_delete,
   ${J(`x.data#>'{target,uid}'`, D)} tu, ${J(`x.data#>'{target,phone}'`, D)} tp, ${J(`x.data#>'{target,displayName}'`, N)} tn,
   (x.data ? 'target') has_target
  FROM d JOIN public.auto_campaign_details x ON x.input_data_id = d.id)
SELECT json_build_object(
 'data', (SELECT json_agg(json_build_array(d.id,d.campaign_id,${N('d.name')},${D('d.phone')},${D('d.uid')},d.status,d.date_action,d.is_delete)) FROM d),
 'details', (SELECT json_agg(json_build_array(id,campaign_id,account_id,input_data_id,action_code,created_at,status,report_group,error_code,is_delete,tu,tp,tn,has_target)) FROM x),
 'engagement', (SELECT json_agg(json_build_array(g.campaign_detail_id,g.seen_at,g.responded_at,g.friended_at,g.rejected_at)) FROM public.auto_campaign_detail_zalo_engagement g WHERE g.campaign_detail_id IN (SELECT id FROM x)),
 'zalo_users', (SELECT json_agg(json_build_array(z.account_id,${D('z.zalo_uid')},z.is_fr)) FROM public.zalo_users z
     JOIN (SELECT DISTINCT a.account_id, u FROM (SELECT c.account_id, d.uid u FROM d JOIN public.auto_campaigns c ON c.id=d.campaign_id WHERE coalesce(d.uid,'')<>''
                 UNION SELECT c.account_id, x.data#>>'{target,uid}' FROM d JOIN public.auto_campaigns c ON c.id=d.campaign_id JOIN public.auto_campaign_details x ON x.input_data_id=d.id WHERE coalesce(x.data#>>'{target,uid}','')<>'') a) q
       ON z.account_id=q.account_id AND z.zalo_uid=q.u));
rollback;`)
} else if (kind === 'errors') {
  console.log(`begin read only; SELECT json_agg(json_build_array(error_code,error_name,error_class,public_code,customer_title)) FROM public.auto_error; rollback;`)
}
