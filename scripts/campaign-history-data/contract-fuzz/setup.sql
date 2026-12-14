-- Contract fuzz DB fixture: copied from ../test.sql (DDL + seed), plus extra data for cursor / customer paths.
\set ON_ERROR_STOP 1
CREATE ROLE aka_agent_desktop;
CREATE ROLE aka_agent_chat_api;
CREATE ROLE service_role;
CREATE ROLE anon;
CREATE ROLE authenticated;
CREATE SCHEMA private;
CREATE SCHEMA supabase_migrations;
CREATE TABLE supabase_migrations.schema_migrations(version text, name text, statements text[]);
CREATE TABLE private.aka_agent_desktop_users(auth_user_id uuid, staff_id bigint);
INSERT INTO private.aka_agent_desktop_users VALUES ('00000000-0000-0000-0000-000000000001',1);
CREATE FUNCTION private.app_access_policy_enabled() RETURNS boolean LANGUAGE sql AS 'SELECT true';
CREATE TABLE public.org_organization_product(organization_id bigint,product_id bigint);
\ir ../../old-phone-customers/dependencies.sql
CREATE TABLE org_staff(id bigint PRIMARY KEY, organization_id bigint);
INSERT INTO org_staff VALUES (1,3),(2,3);
CREATE TABLE auto_accounts(id bigint PRIMARY KEY, staff_id bigint,organization_id bigint,flatform_type text,name text,
  is_delete boolean DEFAULT false,is_aka_agent_enabled boolean DEFAULT true);
CREATE TABLE auto_campaigns(id bigint PRIMARY KEY,staff_id bigint,organization_id bigint,account_id bigint,
  action_id text,created_at timestamptz,name text,status text DEFAULT 'hoàn thành',is_delete boolean DEFAULT false);
CREATE TABLE auto_campaign_input_data(id bigint PRIMARY KEY,campaign_id bigint,name text,phone text,uid text,status text,
  date_action timestamptz,is_delete boolean DEFAULT false);
CREATE TABLE auto_campaign_details(id bigint PRIMARY KEY,campaign_id bigint,account_id bigint,input_data_id bigint,
  action_code text,created_at timestamptz,status text,report_group text,error_code text,data jsonb,is_delete boolean DEFAULT false);
CREATE INDEX idx_campaign_details_input_data_id ON auto_campaign_details(input_data_id);
CREATE TABLE auto_error(id serial, error_code text, error_name text, error_class text, public_code text, customer_title text);
CREATE TABLE auto_campaign_detail_zalo_engagement(campaign_detail_id bigint PRIMARY KEY, seen_at timestamptz,
  responded_at timestamptz, friended_at timestamptz, rejected_at timestamptz);
CREATE TABLE zalo_users(account_id bigint, zalo_uid text, is_fr integer);
GRANT USAGE ON SCHEMA private TO aka_agent_desktop,service_role;
\ir ../../../migrations/migration_v786_campaign_history_data.sql

INSERT INTO auto_error(error_code,error_name,error_class,public_code,customer_title) VALUES
 ('err_zalo_stranger_blocked','x','target_permanent','Z122','Người nhận chặn tin nhắn từ người lạ'),
 ('err_engine_unknown_delivery','x','unknown_delivery','UNK01','Không xác nhận được tin đã tới'),
 ('err_zalo_phone_not_found','x','target_permanent','Z216','Không tồn tại');
INSERT INTO auto_accounts VALUES (1,1,3,'zalo','A'),(2,1,3,'zalo','B'),(3,2,3,'zalo','Other'),(5,1,3,'email','Mail');
INSERT INTO auto_accounts VALUES (7,1,3,'zalo','Old',true,true);
INSERT INTO auto_campaigns VALUES
 (10,1,3,1,'zalo_message_phone','2026-12-01 09:00+07','SĐT A','hoàn thành',false),
 (11,1,3,1,'zalo_message_friend','2026-12-02 09:00+07','Bạn bè A','hoàn thành',false),
 (12,1,3,2,'zalo_message_phone','2026-12-03 09:00+07','SĐT B','hoàn thành',false),
 (13,1,3,1,'zalo_message_phone','2026-12-03 09:00+07','Đã xoá','hoàn thành',true),
 (14,2,3,3,'zalo_message_phone','2026-12-03 09:00+07','Người khác','hoàn thành',false),
 (15,1,3,1,'zalo_message_remarketing_customer','2026-12-05 09:00+07','KH cũ','hoàn thành',false),
 (16,1,3,7,'zalo_message_phone','2026-12-06 09:00+07','TK đã xoá','hoàn thành',false),
 (17,1,3,1,'zalo_message_phone','2026-01-01 09:00+07','Quá cũ','hoàn thành',false);
INSERT INTO auto_campaign_input_data(id,campaign_id,name,phone,uid,status) VALUES
 (101,10,'Pending','0901000001',NULL,'chờ xử lý'),
 (102,10,'Held','0901000002',NULL,'tạm dừng'),
 (103,10,'Closed','0901000003',NULL,'hoàn thành'),
 (104,10,'Ok','0901000004',NULL,'hoàn thành'),
 (105,10,'NoZalo','0901000005',NULL,'hoàn thành'),
 (106,10,'Blocked','0901000006',NULL,'hoàn thành'),
 (107,10,'Unknown','0901000007',NULL,'hoàn thành'),
 (111,11,'U1 friend',NULL,'U1','hoàn thành'),
 (112,11,'U2 friend',NULL,'U2','hoàn thành'),
 (121,12,'Ok B','84901000004',NULL,'hoàn thành'),
 (131,13,'Deleted camp','0901000009',NULL,'chờ xử lý'),
 (141,14,'Other staff','0901000010',NULL,'chờ xử lý'),
 (151,15,'U1 again',NULL,'U1','hoàn thành'),
 (161,16,'Deleted acct','0901000011',NULL,'chờ xử lý'),
 (171,17,'Old','0901000012',NULL,'chờ xử lý');
INSERT INTO auto_campaign_input_data(id,campaign_id,name,phone,uid,status)
  SELECT 1600+g,16,'Bulk '||g,'09020000'||lpad(g::text,2,'0'),NULL,'chờ xử lý' FROM generate_series(1,25) g;
INSERT INTO auto_campaign_details VALUES
 (1001,10,1,104,'zalo_find_phone_user','2026-12-01 10:00+07','thành công','success',NULL,'{"target":{"uid":"U9","phone":"0901000004"}}'),
 (1002,10,1,104,'zalo_message_stranger','2026-12-01 10:01+07','thành công','success',NULL,'{"target":{"uid":"U9"}}'),
 (1003,10,1,104,'zalo_tag_contact','2026-12-01 10:02+07','thất bại','failure','err_x','{}'),
 (1004,10,1,105,'zalo_find_phone_user','2026-12-01 10:03+07','không tồn tại','failure','err_zalo_phone_not_found','{}'),
 (1005,10,1,106,'zalo_find_phone_user','2026-12-01 10:04+07','thành công','success',NULL,'{"target":{"uid":"U6"}}'),
 (1006,10,1,106,'zalo_message_stranger','2026-12-01 10:05+07','thất bại','failure','err_zalo_stranger_blocked','{}'),
 (1007,10,1,107,'zalo_message_stranger','2026-12-01 10:06+07','chưa rõ kết quả','failure','err_engine_unknown_delivery','{}'),
 (1011,11,1,111,'zalo_message_friend','2026-12-02 10:00+07','thành công','success',NULL,'{}'),
 (1012,11,1,112,'zalo_message_friend','2026-12-02 10:01+07','thất bại','failure','err_zalo_stranger_blocked','{}'),
 (1021,12,2,121,'zalo_message_stranger','2026-12-03 10:00+07','thành công','success',NULL,'{"target":{"uid":"BU4"}}'),
 (1051,15,1,151,'zalo_message_friend','2026-12-05 10:00+07','thành công','success',NULL,'{}');
INSERT INTO auto_campaign_detail_zalo_engagement VALUES (1002,'2026-12-01 11:00+07',NULL,NULL,NULL),(1051,NULL,'2026-12-05 11:00+07',NULL,NULL);
-- Extra rows: account 1 phone campaign with 90 data, half with UID (cursor paging in both views).
INSERT INTO auto_campaigns VALUES (18,1,3,1,'zalo_message_phone','2026-12-08 09:00+07','Nhiều data','hoàn thành',false);
INSERT INTO auto_campaign_input_data(id,campaign_id,name,phone,uid,status)
  SELECT 1800+g,18,'Row '||g,'0903000'||lpad(g::text,3,'0'), CASE WHEN g%2=0 THEN 'UX'||g END,'hoàn thành' FROM generate_series(1,90) g;
INSERT INTO auto_campaign_details SELECT 18000+g,18,1,1800+g,'zalo_message_stranger','2026-12-08 10:00+07'::timestamptz + g*interval '1 minute',
  CASE WHEN g%3=0 THEN 'thất bại' ELSE 'thành công' END, CASE WHEN g%3=0 THEN 'failure' ELSE 'success' END,
  CASE WHEN g%3=0 THEN 'err_zalo_stranger_blocked' END, '{}' FROM generate_series(1,90) g;
INSERT INTO zalo_users SELECT 1,'UX'||g, (g%4=0)::int FROM generate_series(2,90,2) g;
