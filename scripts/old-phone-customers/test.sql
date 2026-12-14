BEGIN;
CREATE ROLE aka_agent_desktop;
CREATE ROLE aka_agent_chat_api;
CREATE ROLE service_role;
CREATE ROLE anon;
CREATE ROLE authenticated;
CREATE SCHEMA private;
CREATE TABLE private.aka_agent_desktop_users(auth_user_id uuid, staff_id bigint);
INSERT INTO private.aka_agent_desktop_users VALUES ('00000000-0000-0000-0000-000000000001',1);
CREATE FUNCTION private.app_access_policy_enabled() RETURNS boolean LANGUAGE sql AS 'SELECT true';
CREATE TABLE public.org_organization_product(organization_id bigint,product_id bigint);
INSERT INTO public.org_organization_product VALUES (3,5);
\ir dependencies.sql
CREATE TABLE auto_accounts(id bigint PRIMARY KEY, staff_id bigint,organization_id bigint,flatform_type text,name text,
  is_delete boolean DEFAULT false,is_aka_agent_enabled boolean DEFAULT true);
CREATE TABLE auto_campaigns(id bigint PRIMARY KEY,staff_id bigint,organization_id bigint,account_id bigint,
  action_id text,created_at timestamptz,name text,status text DEFAULT 'hoàn thành',is_delete boolean DEFAULT false);
CREATE TABLE auto_campaign_details(id bigint PRIMARY KEY,campaign_id bigint,account_id bigint,input_data_id bigint,
  action_code text,created_at timestamptz,status text,data jsonb,is_delete boolean DEFAULT false);
CREATE INDEX idx_auto_campaign_details_automation_status ON auto_campaign_details(campaign_id,status,action_code,created_at DESC) WHERE is_delete=false;
CREATE TABLE auto_campaign_input_data(id bigint PRIMARY KEY,campaign_id bigint,name text,phone text,is_delete boolean DEFAULT false);
CREATE TABLE auto_account_contacts(account_id int,staff_id bigint,organization_id bigint,contact_type text,phone text,
  name text,uid text,extra_data jsonb,is_delete boolean DEFAULT false);
GRANT USAGE ON SCHEMA private TO aka_agent_desktop,service_role;
GRANT SELECT ON ALL TABLES IN SCHEMA public TO aka_agent_desktop,service_role;
\ir ../../migrations/migration_v780_old_phone_customers.sql
SELECT oid::regprocedure,md5(pg_get_functiondef(oid)),proconfig,proacl FROM pg_proc WHERE proname LIKE '%old_phone%';
INSERT INTO auto_accounts VALUES (1,1,3,'zalo','Lan'),(2,1,3,'zalo','Minh'),(3,2,3,'zalo','B'),(4,1,4,'zalo','C'),
  (5,1,3,'email','D'); INSERT INTO auto_accounts VALUES (6,1,3,'zalo','E',false,false);
INSERT INTO auto_campaigns VALUES (1,1,3,1,'zalo_message_phone','2025-02-01 00:00+07','A'),
  (2,1,3,2,'zalo_message_friend','2025-02-28 23:59+07','B'),
  (3,1,3,1,'zalo_message_phone','2025-01-31 23:59+07','C'),(4,2,3,3,'zalo_message_phone','2025-02-05','D'),
  (5,1,3,1,'zalo_message_phone','2025-03-01 00:00+07','E');
INSERT INTO auto_campaign_input_data VALUES(1,1,'An','+84 901 234 567');
INSERT INTO auto_account_contacts VALUES(2,1,3,'person',null,'Bao','A','{"zaloTagNames":["VIP"]}');
INSERT INTO auto_campaign_details VALUES
  (1,1,1,1,'zalo_message_stranger','2025-02-05','thành công','{}'),
  (2,2,2,null,'zalo_message_friend','2025-03-05','thành công','{"target":{"phone":"0901234567","uid":"A"}}'),
  (3,1,1,1,'zalo_find_phone','2025-02-05','thành công','{}'),
  (4,1,1,1,'zalo_message_friend','2025-02-05','lỗi','{}'),
  (5,1,1,1,'zalo_message_friend','2025-02-05','thành công','{}'),
  (6,1,1,null,'zalo_message_friend','2025-02-05','thành công','{}'),
  (7,1,3,1,'zalo_message_friend','2025-02-05','thành công','{}');
UPDATE auto_campaigns SET is_delete=true WHERE id=2; UPDATE auto_campaign_details SET is_delete=true WHERE id=5;
SET LOCAL ROLE aka_agent_desktop;
SET LOCAL request.jwt.claims='{"role":"aka_agent_desktop","sub":"00000000-0000-0000-0000-000000000001"}';
DO $$
DECLARE q jsonb := '{"from":"2025-02-01","to":"2025-02-28","campaignIds":[]}'; r jsonb; bad jsonb;
BEGIN
  r:=aka_agent_old_phone_campaigns_v1(1,3,q);
  ASSERT r->>'total'='2' AND jsonb_array_length(r->'accounts')=2 AND r#>>'{rows,0,status}'='đã xoá';
  ASSERT aka_agent_old_phone_campaigns_v1(1,3,q||'{"kind":"deleted","search":"b"}')->>'total'='1';
  r:=aka_agent_old_phone_batch_v1(1,3,q);
  ASSERT r->>'customerCampaigns'='2'; -- Same normalized phone, two different campaigns.
  ASSERT r->>'messages'='3' AND r->>'missing'='1' AND r->>'done'='2' AND r->>'cursor' IS NULL;
  ASSERT r#>>'{rows,0,name}'='Bao' AND r#>>'{rows,0,phone}'='0901234567' AND r#>>'{rows,0,count}'='2';
  ASSERT r#>'{rows,0,senderIds}'='[1,2]' AND r#>>'{rows,0,campaign}'='B' AND r#>>'{rows,0,tags,0}'='VIP' AND r::text NOT LIKE '%uid%';
  ASSERT aka_agent_old_phone_batch_v1(1,3,q||'{"campaignIds":[2]}')->>'messages'='1';
  FOREACH bad IN ARRAY ARRAY['{"accountIds":[3]}'::jsonb,'{"accountIds":[4]}','{"accountIds":[]}','{"accountIds":[6]}','{"campaignIds":[4]}','{"to":"2025-05-02"}','{"from":null}'] LOOP
    BEGIN PERFORM aka_agent_old_phone_batch_v1(1,3,q||bad); RAISE EXCEPTION 'accepted %',bad;
    EXCEPTION WHEN insufficient_privilege OR invalid_parameter_value THEN NULL; END;
  END LOOP;
  BEGIN PERFORM aka_agent_old_phone_batch_v1(2,3,q); RAISE EXCEPTION 'wrong staff';
    EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
RESET ROLE;
INSERT INTO auto_campaigns SELECT i,1,3,2,'zalo_message_phone','2025-02-27','page' FROM generate_series(10,1010) i;
INSERT INTO auto_campaign_details
SELECT i,2,2,NULL,'zalo_message_friend','2025-03-06 10:00:00.000123+07','thành công',
  jsonb_build_object('target',jsonb_build_object('phone','091'||lpad(i::text,7,'0'))) FROM generate_series(10,10009) i;
SET LOCAL ROLE service_role;
DO $$
DECLARE q jsonb := '{"from":"2025-02-01","to":"2025-02-28","accountIds":[1,2]}'; r jsonb; phones text[]:='{}';
BEGIN
  ASSERT jsonb_array_length(aka_agent_old_phone_campaigns_v1(1,3,q||'{"offset":50}')->'rows')=50;
  FOR n IN 1..3 LOOP
    r:=aka_agent_old_phone_batch_v1(1,3,q);
    ASSERT (r->>'customerCampaigns')::int=CASE WHEN n<3 THEN 1 ELSE 2 END;
    IF n<3 THEN ASSERT r->>'done'='0'; END IF;
    ASSERT (r->>'messages')::int=CASE WHEN n<3 THEN 5000 ELSE 3 END;
    phones:=phones||ARRAY(SELECT x->>'phone' FROM jsonb_array_elements(r->'rows') x);
    q:=q||jsonb_build_object('cursor',r->'cursor');
  END LOOP;
  ASSERT r->>'cursor' IS NULL AND r->>'done'='1003';
  ASSERT cardinality(phones)=10001 AND (SELECT count(DISTINCT x) FROM unnest(phones) x)=10001;
END $$;
RESET ROLE;
INSERT INTO auto_campaigns VALUES (8,1,3,1,'zalo_message_birthday','2025-02-18','Birthday'),
  (9,1,3,2,'zalo_message_group_member','2025-02-18','Group member');
SET LOCAL ROLE aka_agent_desktop;
DO $$
DECLARE q jsonb := '{"from":"2025-02-01","to":"2025-02-28","kind":"other"}'; r jsonb;
BEGIN
  r:=aka_agent_old_phone_campaigns_v1(1,3,q);
  ASSERT r->>'total'='1' AND r#>>'{rows,0,id}'='9';
  ASSERT aka_agent_old_phone_campaigns_v1(1,3,q||'{"accountIds":[1]}')->>'total'='0';
END $$;
RESET ROLE;
-- Exact campaign boundary. The next batch must advance past this campaign even if all times tie.
INSERT INTO auto_campaigns VALUES (7,1,3,1,'zalo_message_phone','2025-02-28 23:59:55+07','Boundary');
INSERT INTO auto_campaign_details
SELECT i,7,1,NULL,'zalo_message_stranger','2025-03-01','thành công',
  '{"target":{"phone":"0901234567"}}'::jsonb FROM generate_series(20000,24999) i;
SET LOCAL ROLE aka_agent_desktop;
DO $$
DECLARE q jsonb := '{"from":"2025-02-01","to":"2025-02-28","campaignIds":[7,1]}'; r jsonb;
BEGIN
  r:=aka_agent_old_phone_batch_v1(1,3,q);
  ASSERT r->>'customerCampaigns'='1';
  ASSERT r->>'messages'='5000' AND r->>'done'='1' AND r#>>'{rows,0,count}'='5000';
  r:=aka_agent_old_phone_batch_v1(1,3,q||jsonb_build_object('cursor',r->'cursor'));
  ASSERT r->>'customerCampaigns'='2';
  ASSERT r->>'messages'='2' AND r->>'done'='2' AND r->>'cursor' IS NULL AND r->>'missing'='1';
END $$;
RESET ROLE;
-- A valid phone in the lookahead row only counts when the next batch actually reads it.
INSERT INTO auto_campaigns VALUES (1011,1,3,1,'zalo_message_phone','2025-02-15','Same name');
INSERT INTO auto_campaign_details
SELECT i,1011,1,NULL,'zalo_message_friend','2025-03-02','thành công',
  CASE WHEN i=30000 THEN '{"target":{"phone":"0901234567"}}'::jsonb ELSE '{}'::jsonb END
FROM generate_series(30000,35000) i;
SET LOCAL ROLE service_role;
DO $$
DECLARE q jsonb := '{"from":"2025-02-01","to":"2025-02-28","campaignIds":[1011]}'; r jsonb;
BEGIN
  r:=aka_agent_old_phone_batch_v1(1,3,q);
  ASSERT r->>'customerCampaigns'='0' AND r->>'missing'='5000';
  r:=aka_agent_old_phone_batch_v1(1,3,q||jsonb_build_object('cursor',r->'cursor'));
  ASSERT r->>'customerCampaigns'='1' AND r->>'done'='1' AND r->>'messages'='1';
END $$;
RESET ROLE;
\ir rollback.sql
ROLLBACK;
