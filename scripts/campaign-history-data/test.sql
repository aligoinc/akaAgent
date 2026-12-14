-- Kiểm V786 trên Postgres rỗng. Chạy bằng test.sh.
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
\ir ../old-phone-customers/dependencies.sql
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
\ir ../../migrations/migration_v786_campaign_history_data.sql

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
INSERT INTO zalo_users VALUES (1,'U1',1),(1,'U2',0);

CREATE FUNCTION pg_temp.req(extra jsonb) RETURNS jsonb LANGUAGE sql AS $$
  SELECT jsonb_build_object('from','2026-11-20','to','2026-12-10','accountIds','[]'::jsonb,'kinds','[]'::jsonb,
    'campaignIds','[]'::jsonb,'results','[]'::jsonb,'codes','[]'::jsonb,'engagements','[]'::jsonb,'search','',
    'requirePhone',false,'requireUid',false,'groupBy','data','limit',200) || extra $$;
CREATE FUNCTION pg_temp.ok(cond boolean, what text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN IF cond IS NOT TRUE THEN RAISE EXCEPTION 'FAIL: %', what; END IF; RAISE NOTICE 'PASS: %', what; END $$;
CREATE FUNCTION pg_temp.err(q text) RETURNS text LANGUAGE plpgsql AS $$
BEGIN EXECUTE q; RETURN 'no error'; EXCEPTION WHEN others THEN RETURN SQLERRM; END $$;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA pg_temp TO service_role, aka_agent_desktop;

SET ROLE service_role;
SELECT pg_temp.ok(jsonb_array_length(r->'campaigns') = 5 AND (r->>'campaignTotal')::int = 5
  AND jsonb_array_length(r->'accounts') = 3, 'catalog: 5 chiến dịch của mình, chưa xoá, trong khoảng ngày; 3 tài khoản zalo')
FROM (SELECT public.aka_agent_campaign_history_v1(1,3,pg_temp.req('{"mode":"catalog"}')) r) z;
SELECT pg_temp.ok((SELECT bool_or((a->>'deleted')::boolean) FROM jsonb_array_elements(r->'accounts') a), 'catalog: tài khoản đã xoá vẫn có, ghi deleted')
FROM (SELECT public.aka_agent_campaign_history_v1(1,3,pg_temp.req('{"mode":"catalog"}')) r) z;
SELECT pg_temp.ok((SELECT (c->>'size')::int FROM jsonb_array_elements(r->'campaigns') c WHERE (c->>'id')::int=10) = 7, 'catalog: số data của chiến dịch 10')
FROM (SELECT public.aka_agent_campaign_history_v1(1,3,pg_temp.req('{"mode":"catalog"}')) r) z;

-- summary trên chiến dịch 10
SELECT pg_temp.ok(r->'results' = '{"pending":1,"held":1,"closed":1,"success":1,"no_zalo":1,"failed":1,"unknown":1}'::jsonb,
  'summary: mỗi nhóm kết quả đúng 1 data (tag hỏng sau khi gửi được không làm thất bại)')
FROM (SELECT public.aka_agent_campaign_history_v1(1,3,pg_temp.req('{"mode":"summary","campaignIds":[10]}')) r) z;
SELECT pg_temp.ok((SELECT string_agg(c->>'code',',' ORDER BY c->>'code') FROM jsonb_array_elements(r->'codes') c) = 'UNK01,Z122,Z216',
  'summary: mã lý do')
FROM (SELECT public.aka_agent_campaign_history_v1(1,3,pg_temp.req('{"mode":"summary","campaignIds":[10]}')) r) z;
SELECT pg_temp.ok((SELECT string_agg(c->>'code',',') FROM jsonb_array_elements(r->'codes') c) = 'Z122',
  'summary: mã lý do theo ô Kết quả đang chọn')
FROM (SELECT public.aka_agent_campaign_history_v1(1,3,pg_temp.req('{"mode":"summary","campaignIds":[10],"results":["failed"]}')) r) z;

-- page
SELECT pg_temp.ok(jsonb_array_length(r->'rows') = 1 AND r->'rows'->0->>'dataId' = '104' AND r->'rows'->0->>'uid' = 'U9'
  AND r->'rows'->0->'engagement' = '["seen"]', 'page: lọc thành công, UID lấy từ lịch sử, tương tác đã xem')
FROM (SELECT public.aka_agent_campaign_history_v1(1,3,pg_temp.req('{"mode":"page","campaignIds":[10],"results":["success"]}')) r) z;
SELECT pg_temp.ok(r->'rows'->0->>'code' = 'Z122' AND r->'rows'->0->>'codeTitle' LIKE 'Người nhận chặn%',
  'page: lọc theo mã')
FROM (SELECT public.aka_agent_campaign_history_v1(1,3,pg_temp.req('{"mode":"page","codes":["Z122"],"campaignIds":[10]}')) r) z;
SELECT pg_temp.ok(jsonb_array_length(r->'rows') = 1 AND r->'rows'->0->>'phone' = '0901000004' AND r->'rows'->0->>'accountId' = '2',
  'page: chuẩn hoá SĐT 84…, tìm theo SĐT, tài khoản gốc')
FROM (SELECT public.aka_agent_campaign_history_v1(1,3,pg_temp.req('{"mode":"page","search":"0901000004","campaignIds":[12]}')) r) z;
SELECT pg_temp.ok(jsonb_array_length(r->'rows') = 20 AND r->>'cursor' IS NOT NULL, 'page: trang 20 dòng có con trỏ')
FROM (SELECT public.aka_agent_campaign_history_v1(1,3,pg_temp.req('{"mode":"page","limit":20}')) r) z;
DO $$
DECLARE r jsonb; c text; seen text[] := '{}'; n int := 0;
BEGIN
  LOOP
    r := public.aka_agent_campaign_history_v1(1,3,pg_temp.req(jsonb_build_object('mode','page','limit',20,'cursor',c)));
    seen := seen || ARRAY(SELECT x->>'dataId' FROM jsonb_array_elements(r->'rows') x);
    c := r->>'cursor'; n := n + 1;
    EXIT WHEN c IS NULL OR n > 10;
  END LOOP;
  PERFORM pg_temp.ok(cardinality(seen) = 37 AND cardinality(seen) = (SELECT count(DISTINCT s) FROM unnest(seen) s),
    'page: đi hết con trỏ đủ 37 data, không trùng');
END $$;
SELECT pg_temp.ok(jsonb_array_length(r->'rows') = 2 AND (r->>'truncated')::boolean = false
  AND (SELECT bool_and(x->>'uid' <> '') FROM jsonb_array_elements(r->'rows') x), 'ids: chiến dịch bạn bè, có UID')
FROM (SELECT public.aka_agent_campaign_history_v1(1,3,pg_temp.req('{"mode":"ids","accountIds":[1],"kinds":["zalo_message_friend"],"requireUid":true}')) r) z;
SELECT pg_temp.ok(jsonb_array_length(r->'rows') = 4, 'ids: requirePhone bỏ data bạn bè không SĐT, có đủ data SĐT thành công/thất bại')
FROM (SELECT public.aka_agent_campaign_history_v1(1,3,pg_temp.req('{"mode":"ids","requirePhone":true,"results":["success","failed","unknown"]}')) r) z;

-- theo khách
SELECT pg_temp.ok(jsonb_array_length(r->'rows') = 4 AND (r->>'total')::int = 4, 'khách: gộp theo UID trong tài khoản 1 (U1, U2, U6, U9), có tổng số khách')
FROM (SELECT public.aka_agent_campaign_history_v1(1,3,pg_temp.req('{"mode":"page","groupBy":"customer","accountIds":[1]}')) r) z;
SELECT pg_temp.ok((SELECT (x->>'sends')::int = 2 AND (x->>'campaignCount')::int = 2 AND (x->>'isFriend')::boolean
    AND x->>'campaignId' = '15' AND x->'engagement' = '["replied"]'
  FROM jsonb_array_elements(r->'rows') x WHERE x->>'uid' = 'U1'), 'khách: U1 gửi 2 lần, 2 chiến dịch, đang là bạn bè, chiến dịch gần nhất')
FROM (SELECT public.aka_agent_campaign_history_v1(1,3,pg_temp.req('{"mode":"page","groupBy":"customer","accountIds":[1]}')) r) z;
SELECT pg_temp.ok((SELECT string_agg(x->>'uid',',' ORDER BY x->>'uid') FROM jsonb_array_elements(r->'rows') x) = 'U2,U6,U9',
  'khách: lọc chưa là bạn bè')
FROM (SELECT public.aka_agent_campaign_history_v1(1,3,pg_temp.req('{"mode":"page","groupBy":"customer","accountIds":[1],"friend":"no"}')) r) z;
SELECT pg_temp.ok((SELECT string_agg(x->>'uid',',' ORDER BY x->>'uid') FROM jsonb_array_elements(r->'rows') x) = 'U2,U6,U9',
  'khách: đã gửi tối đa 1 lần')
FROM (SELECT public.aka_agent_campaign_history_v1(1,3,pg_temp.req('{"mode":"page","groupBy":"customer","accountIds":[1],"maxSends":1}')) r) z;
SELECT pg_temp.ok(jsonb_array_length(r->'rows') = 0, 'khách: gửi lần cuối cách đây ít nhất 3650 ngày')
FROM (SELECT public.aka_agent_campaign_history_v1(1,3,pg_temp.req('{"mode":"page","groupBy":"customer","accountIds":[1],"minDaysSinceLast":3650}')) r) z;

-- lỗi / phạm vi
SELECT pg_temp.ok(pg_temp.err($q$SELECT public.aka_agent_campaign_history_v1(1,3,pg_temp.req('{"mode":"page","campaignIds":[14]}'))$q$) = 'campaign_history_campaign', 'không đọc chiến dịch của người khác');
SELECT pg_temp.ok(pg_temp.err($q$SELECT public.aka_agent_campaign_history_v1(1,3,pg_temp.req('{"mode":"page","campaignIds":[13]}'))$q$) = 'campaign_history_campaign', 'không đọc chiến dịch đã xoá');
SELECT pg_temp.ok(pg_temp.err($q$SELECT public.aka_agent_campaign_history_v1(1,3,pg_temp.req('{"mode":"page","accountIds":[3]}'))$q$) = 'campaign_history_account', 'không đọc tài khoản người khác');
SELECT pg_temp.ok(pg_temp.err($q$SELECT public.aka_agent_campaign_history_v1(1,4,pg_temp.req('{"mode":"page"}'))$q$) = 'campaign_history_scope', 'sai tổ chức');
SELECT pg_temp.ok(pg_temp.err($q$SELECT public.aka_agent_campaign_history_v1(1,3,pg_temp.req('{"mode":"page","from":"2026-01-01"}'))$q$) = 'campaign_history_dates', 'quá 120 ngày');
SELECT pg_temp.ok(pg_temp.err($q$SELECT public.aka_agent_campaign_history_v1(1,3,pg_temp.req('{"mode":"page","groupBy":"customer"}'))$q$) = 'campaign_history_customer_account', 'theo khách cần đúng một tài khoản');
RESET ROLE;

-- Desktop theo phiên
SET ROLE aka_agent_desktop;
SELECT set_config('request.jwt.claims','{"role":"aka_agent_desktop","sub":"00000000-0000-0000-0000-000000000001"}',false);
SELECT pg_temp.ok((public.aka_agent_campaign_history_v1(1,3,pg_temp.req('{"mode":"summary","campaignIds":[10]}'))->>'total')::int = 7, 'desktop: đọc được (đọc cả bảng tương tác dù không có quyền bảng)');
SELECT pg_temp.ok(pg_temp.err($q$SELECT public.aka_agent_campaign_history_v1(2,3,pg_temp.req('{"mode":"catalog"}'))$q$) = 'campaign_history_scope', 'desktop: không đọc thay nhân viên khác');
SELECT pg_temp.ok(pg_temp.err($q$SELECT private.campaign_history_read_v1(2,3,pg_temp.req('{"mode":"catalog"}'))$q$) = 'campaign_history_scope', 'desktop: gọi thẳng hàm private vẫn kiểm phạm vi');
SELECT pg_temp.ok(pg_temp.err($q$SELECT * FROM private.campaign_history_rows_v1(ARRAY[14::bigint])$q$) LIKE 'permission denied%', 'desktop: không gọi được hàm dòng');
RESET ROLE;
SET ROLE anon;
SELECT pg_temp.ok(pg_temp.err($q$SELECT public.aka_agent_campaign_history_v1(1,3,'{}')$q$) LIKE 'permission denied%', 'anon không gọi được');
RESET ROLE;

-- ===== Bổ sung sau kiểm thử ngẫu nhiên (nhân viên 9, tách khỏi dữ liệu của nhân viên 1) =====
INSERT INTO org_staff VALUES (9,3);
INSERT INTO auto_accounts VALUES (91,9,3,'zalo','T1'),(92,9,3,'zalo','T2');
INSERT INTO auto_error(error_code,error_name,error_class,public_code,customer_title) VALUES
 ('err_t_a','x','target_permanent','Z900','Tiêu đề A'),
 ('err_t_b','x','target_permanent','Z900','Tiêu đề B');
INSERT INTO auto_campaigns VALUES
 (901,9,3,91,'zalo_message_friend','2026-12-01 09:00+07','Bạn bè T1','hoàn thành',false),
 (902,9,3,91,'zalo_message_phone','2026-12-02 09:00+07','SĐT T1','hoàn thành',false),
 (1999,9,3,92,'zalo_message_phone','2026-12-09 09:00+07','Id thấp nhất, tạo mới nhất','hoàn thành',false);
INSERT INTO auto_campaigns
  SELECT 2000+g,9,3,92,'zalo_message_phone','2026-11-25 09:00+07'::timestamptz + g * interval '1 minute','Loạt '||g,'hoàn thành',false
  FROM generate_series(0,200) g;
INSERT INTO auto_campaign_input_data(id,campaign_id,name,phone,uid,status) VALUES
 (9101,901,E'\t',NULL,E'  ','hoàn thành'),
 (9102,901,'  Tên Data  ','abc',E'​D2　','hoàn thành'),
 (9103,901,NULL,'   ',NULL,'hoàn thành'),
 (9104,901,'Chỉ khoảng trắng',NULL,E'\u0085\u001c','hoàn thành'),
 (9105,901,'X',NULL,'MixedCase','hoàn thành'),
 (9106,901,'Tên thấp','0912000021','TIE','hoàn thành'),
 (9107,901,'Tên cao','0912000022','TIE','hoàn thành'),
 (9201,902,'P1','0912000011',NULL,'hoàn thành'),
 (9202,902,'P2','0912000012',NULL,'hoàn thành'),
 (19990,1999,'Mới nhất','0912000031',NULL,'chờ xử lý'),
 (20000,2000,'Cũ nhất','0912000032',NULL,'chờ xử lý'),
 (22000,2200,'Id cao nhất','0912000033',NULL,'chờ xử lý');
INSERT INTO auto_campaign_details VALUES
 (9501,901,91,9101,'zalo_message_friend','2026-12-01 10:00+07','thành công','success',NULL,'{"target":{"uid":"  H1  ","displayName":"\tTên LS\n","phone":" 0912 000 001 "}}'),
 (9502,901,91,9102,'zalo_find_phone_user','2026-12-01 10:01+07','thành công','success',NULL,'{"target":{"phone":"0912000002","uid":{"x":1},"displayName":["a"]}}'),
 (9503,901,91,9102,'zalo_message_friend','2026-12-01 10:02+07','thất bại','failure','err_t_a','{"target":{"phone":"không có số","uid":true,"displayName":null}}'),
 (9504,901,91,9103,'zalo_message_friend','2026-12-01 10:03+07','thất bại','failure','err_t_a','{"target":{"uid":12345,"phone":84912000003,"displayName":77}}'),
 (9505,901,91,9105,'zalo_message_friend','2026-12-01 10:04+07','thất bại','failure','err_t_b','{}'),
 (9508,901,91,9106,'zalo_message_friend','2026-12-04 10:00+07','thành công','success',NULL,'{}'),
 (9509,901,91,9107,'zalo_message_friend','2026-12-04 10:00+07','thành công','success',NULL,'{}'),
 (9506,902,91,9201,'zalo_message_stranger','2026-12-02 10:00+07','thất bại','failure','err_t_a','{}'),
 (9507,902,91,9202,'zalo_message_stranger','2026-12-02 10:01+07','thất bại','failure','err_t_b','{}');
INSERT INTO zalo_users VALUES (91,'H1',1),(91,'D2',0),(91,'12345',2);

SET ROLE service_role;
-- 1. is_fr là số nguyên: xem theo khách chạy được, isFriend là true / false / null của JSON
SELECT pg_temp.ok((r->>'total')::int = 5
  AND (SELECT jsonb_object_agg(x->>'uid', x->'isFriend') FROM jsonb_array_elements(r->'rows') x)
      = '{"H1":true,"D2":false,"12345":false,"MixedCase":null,"TIE":null}'::jsonb,
  'khách: is_fr số nguyên → isFriend true (1) / false (0, số khác) / null (không có dòng)')
FROM (SELECT public.aka_agent_campaign_history_v1(9,3,pg_temp.req('{"mode":"page","groupBy":"customer","accountIds":[91]}')) r) z;
SELECT pg_temp.ok((SELECT string_agg(x->>'uid',',' ORDER BY x->>'uid') FROM jsonb_array_elements(r->'rows') x) = 'H1', 'khách: friend yes chỉ lấy is_fr = 1')
FROM (SELECT public.aka_agent_campaign_history_v1(9,3,pg_temp.req('{"mode":"page","groupBy":"customer","accountIds":[91],"friend":"yes"}')) r) z;
SELECT pg_temp.ok((SELECT string_agg(x->>'uid',',' ORDER BY x->>'uid') FROM jsonb_array_elements(r->'rows') x) = '12345,D2,MixedCase,TIE', 'khách: friend no lấy phần còn lại')
FROM (SELECT public.aka_agent_campaign_history_v1(9,3,pg_temp.req('{"mode":"page","groupBy":"customer","accountIds":[91],"friend":"no"}')) r) z;
SELECT pg_temp.ok((r->>'total')::int = 5, 'khách: friend lạ thì không lọc')
FROM (SELECT public.aka_agent_campaign_history_v1(9,3,pg_temp.req('{"mode":"page","groupBy":"customer","accountIds":[91,91],"friend":"maybe"}')) r) z;
-- 6. khách trùng mốc thời gian: tên / SĐT theo data id cao hơn
SELECT pg_temp.ok((SELECT x->>'name' = 'Tên cao' AND x->>'phone' = '0912000022' AND x->'dataIds' = '[9106,9107]'::jsonb
  FROM jsonb_array_elements(r->'rows') x WHERE x->>'uid' = 'TIE'), 'khách: cùng mốc thời gian thì lấy tên / SĐT của data id cao hơn')
FROM (SELECT public.aka_agent_campaign_history_v1(9,3,pg_temp.req('{"mode":"page","groupBy":"customer","accountIds":[91]}')) r) z;

-- 3. thiếu groupBy / groupBy null / groupBy lạ: xem theo data
SELECT pg_temp.ok(NOT r ? 'total' AND r->'rows'->0 ? 'dataId' AND jsonb_array_length(r->'rows') = 9, 'thiếu groupBy: xem theo data')
FROM (SELECT public.aka_agent_campaign_history_v1(9,3,pg_temp.req('{"mode":"page","accountIds":[91]}') - 'groupBy') r) z;
SELECT pg_temp.ok(NOT r ? 'total' AND jsonb_array_length(r->'rows') = 9, 'groupBy null: xem theo data')
FROM (SELECT public.aka_agent_campaign_history_v1(9,3,pg_temp.req('{"mode":"page","accountIds":[91],"groupBy":null}')) r) z;
SELECT pg_temp.ok(NOT r ? 'total' AND jsonb_array_length(r->'rows') = 9, 'groupBy lạ: xem theo data')
FROM (SELECT public.aka_agent_campaign_history_v1(9,3,pg_temp.req('{"mode":"page","accountIds":[91],"groupBy":{"a":1}}')) r) z;

-- 4. chữ: khoảng trắng hai đầu, chỉ khoảng trắng, giá trị lịch sử không phải chữ / số, SĐT không có chữ số
SELECT pg_temp.ok((SELECT jsonb_object_agg(x->>'dataId', jsonb_build_array(x->>'name', x->>'phone', x->>'uid')) FROM jsonb_array_elements(r->'rows') x)
  = '{"9101":["Tên LS","0912000001","H1"],"9102":["Tên Data","0912000002","D2"],"9103":["77","0912000003","12345"],
      "9104":["Chỉ khoảng trắng","",""],"9105":["X","","MixedCase"],"9106":["Tên thấp","0912000021","TIE"],"9107":["Tên cao","0912000022","TIE"]}'::jsonb,
  'chữ: bỏ khoảng trắng hai đầu, trống thì lấy lịch sử (chỉ chuỗi / số), SĐT không có chữ số thì lấy lịch sử')
FROM (SELECT public.aka_agent_campaign_history_v1(9,3,pg_temp.req('{"mode":"page","campaignIds":[901]}')) r) z;
SELECT pg_temp.ok((SELECT string_agg(x->>'dataId',',' ORDER BY x->>'dataId') FROM jsonb_array_elements(r->'rows') x) = '9101,9102,9103,9105,9106,9107',
  'ids: requireUid bỏ data có UID chỉ là khoảng trắng')
FROM (SELECT public.aka_agent_campaign_history_v1(9,3,pg_temp.req('{"mode":"ids","campaignIds":[901],"requireUid":true}')) r) z;
SELECT pg_temp.ok(jsonb_array_length(r->'rows') = 1 AND r->'rows'->0->>'dataId' = '9105', 'tìm theo UID không phân biệt hoa thường')
FROM (SELECT public.aka_agent_campaign_history_v1(9,3,pg_temp.req('{"mode":"page","campaignIds":[901],"search":"MIXEDcase"}')) r) z;
SELECT pg_temp.ok(jsonb_array_length(r->'rows') = 1 AND r->'rows'->0->>'dataId' = '9101', 'ô tìm: bỏ khoảng trắng hai đầu')
FROM (SELECT public.aka_agent_campaign_history_v1(9,3,pg_temp.req(jsonb_build_object('mode','page','campaignIds','[901]'::jsonb,'search',E'\t ls \n'))) r) z;
SELECT pg_temp.ok(jsonb_array_length(r->'rows') = 7, 'ô tìm không phải chuỗi: không lọc')
FROM (SELECT public.aka_agent_campaign_history_v1(9,3,pg_temp.req('{"mode":"page","campaignIds":[901],"search":{"a":1}}')) r) z;

-- 6. một mã công khai, nhiều tiêu đề: tiêu đề gặp nhiều nhất; bằng nhau thì tiêu đề nhỏ hơn theo thứ tự byte
SELECT pg_temp.ok(r->'codes' = '[{"code":"Z900","title":"Tiêu đề A","count":3}]'::jsonb, 'summary: tiêu đề gặp nhiều nhất của mã')
FROM (SELECT public.aka_agent_campaign_history_v1(9,3,pg_temp.req('{"mode":"summary","campaignIds":[901]}')) r) z;
SELECT pg_temp.ok(r->'codes' = '[{"code":"Z900","title":"Tiêu đề A","count":2}]'::jsonb, 'summary: hai tiêu đề bằng nhau thì lấy tiêu đề nhỏ hơn')
FROM (SELECT public.aka_agent_campaign_history_v1(9,3,pg_temp.req('{"mode":"summary","campaignIds":[902]}')) r) z;

-- 2. không chọn chiến dịch: 200 chiến dịch mới nhất theo ngày tạo (như catalog), đi theo id giảm dần
SELECT pg_temp.ok((r->>'campaignTotal')::int = 202 AND jsonb_array_length(r->'campaigns') = 200
  AND r->'campaigns'->0->>'id' = '1999' AND NOT EXISTS (SELECT FROM jsonb_array_elements(r->'campaigns') c WHERE c->>'id' = '2000'),
  'catalog: 200 chiến dịch mới nhất theo ngày tạo')
FROM (SELECT public.aka_agent_campaign_history_v1(9,3,pg_temp.req('{"mode":"catalog","accountIds":[92]}')) r) z;
SELECT pg_temp.ok((r->>'campaigns')::int = 200 AND (r->>'total')::int = 2, 'summary: đọc đúng 200 chiến dịch đó')
FROM (SELECT public.aka_agent_campaign_history_v1(9,3,pg_temp.req('{"mode":"summary","accountIds":[92]}')) r) z;
SELECT pg_temp.ok((SELECT jsonb_agg(x->'dataId') FROM jsonb_array_elements(r->'rows') x) = '[22000,19990]'::jsonb AND r->>'cursor' IS NULL,
  'page: có chiến dịch id thấp nhất nhưng tạo mới nhất, bỏ chiến dịch tạo cũ nhất, thứ tự theo id giảm dần')
FROM (SELECT public.aka_agent_campaign_history_v1(9,3,pg_temp.req('{"mode":"page","accountIds":[92]}')) r) z;
SELECT pg_temp.ok((SELECT jsonb_agg(x->'dataId' ORDER BY (x->>'dataId')::int) FROM jsonb_array_elements(r->'rows') x) = '[19990,22000]'::jsonb, 'ids: cùng 200 chiến dịch')
FROM (SELECT public.aka_agent_campaign_history_v1(9,3,pg_temp.req('{"mode":"ids","accountIds":[92]}')) r) z;
SELECT pg_temp.ok(jsonb_array_length(r->'rows') = 1 AND r->'rows'->0->>'dataId' = '19990', 'page: con trỏ campaignId:dataId đi tiếp đúng')
FROM (SELECT public.aka_agent_campaign_history_v1(9,3,pg_temp.req('{"mode":"page","accountIds":[92],"cursor":"2200:22000"}')) r) z;

-- 6. giá trị lạ / trùng: bỏ qua, không lỗi
SELECT pg_temp.ok(jsonb_array_length(r->'rows') = 7, 'giá trị lạ trong ô chọn bị bỏ qua, id trùng được gộp')
FROM (SELECT public.aka_agent_campaign_history_v1(9,3,pg_temp.req('{"mode":"page","accountIds":[91,91],"campaignIds":[901,901],
  "results":["bogus",5,null],"engagements":"seen","kinds":5,"codes":["z900",900,"%"],"requirePhone":"yes","requireUid":1}')) r) z;
SELECT pg_temp.ok(jsonb_array_length(r->'rows') = 3, 'mã hợp lệ vẫn lọc khi lẫn giá trị lạ')
FROM (SELECT public.aka_agent_campaign_history_v1(9,3,pg_temp.req('{"mode":"page","campaignIds":[901],"codes":["Z900","z900",5,"Z900"],"results":["failed","bogus"]}')) r) z;
-- 5. limit sai: mặc định 200; ngoài khoảng: kẹp 20..500
SELECT pg_temp.ok(jsonb_array_length(r->'rows') = 37, 'limit không phải số: mặc định 200')
FROM (SELECT public.aka_agent_campaign_history_v1(1,3,pg_temp.req('{"mode":"page","limit":"abc"}')) r) z;
SELECT pg_temp.ok(jsonb_array_length(r->'rows') = 37, 'limit số lẻ: mặc định 200')
FROM (SELECT public.aka_agent_campaign_history_v1(1,3,pg_temp.req('{"mode":"page","limit":20.5}')) r) z;
SELECT pg_temp.ok(jsonb_array_length(r->'rows') = 20, 'limit âm: 20')
FROM (SELECT public.aka_agent_campaign_history_v1(1,3,pg_temp.req('{"mode":"page","limit":-5}')) r) z;
SELECT pg_temp.ok(jsonb_array_length(r->'rows') = 37, 'limit quá lớn: 500')
FROM (SELECT public.aka_agent_campaign_history_v1(1,3,pg_temp.req('{"mode":"page","limit":1e30}')) r) z;
SELECT pg_temp.ok((r->>'total')::int = 37, 'summary / ids / catalog không đọc con trỏ')
FROM (SELECT public.aka_agent_campaign_history_v1(1,3,pg_temp.req('{"mode":"summary","cursor":"junk"}')) r) z;
SELECT pg_temp.ok(jsonb_array_length(r->'rows') = 37, 'con trỏ rỗng / null: trang đầu')
FROM (SELECT public.aka_agent_campaign_history_v1(1,3,pg_temp.req('{"mode":"page","cursor":""}')) r) z;
SELECT pg_temp.ok(jsonb_array_length(r->'rows') = 0 AND (r->>'total')::int = 5, 'khách: con trỏ vượt quá số khách thì trang rỗng')
FROM (SELECT public.aka_agent_campaign_history_v1(9,3,pg_temp.req('{"mode":"page","groupBy":"customer","accountIds":[91],"cursor":"999999999"}')) r) z;
SELECT pg_temp.ok(jsonb_array_length(r->'rows') = 9, 'xem theo data: minDaysSinceLast / maxSends / friend không được đọc')
FROM (SELECT public.aka_agent_campaign_history_v1(9,3,pg_temp.req('{"mode":"page","accountIds":[91],"minDaysSinceLast":"x","maxSends":"y","friend":5}')) r) z;

-- 5. yêu cầu sai: lỗi có mã của hàm (SQLSTATE 22023), không phải lỗi nội bộ
CREATE FUNCTION pg_temp.err2(extra text, staff int DEFAULT 9) RETURNS text LANGUAGE plpgsql AS $$
DECLARE s text;
BEGIN
  PERFORM public.aka_agent_campaign_history_v1(staff, 3, pg_temp.req(extra::jsonb));
  RETURN 'no error';
EXCEPTION WHEN others THEN GET STACKED DIAGNOSTICS s = RETURNED_SQLSTATE; RETURN s || ' ' || SQLERRM; END $$;
SELECT pg_temp.ok(pg_temp.err2(t.extra) = '22023 ' || t.want, t.want || ': ' || t.extra)
FROM (VALUES
  ('{"mode":"page","cursor":"x:y"}', 'campaign_history_cursor'),
  ('{"mode":"page","cursor":"5"}', 'campaign_history_cursor'),
  ('{"mode":"page","cursor":"1:2:3"}', 'campaign_history_cursor'),
  ('{"mode":"page","cursor":"-1:-2"}', 'campaign_history_cursor'),
  ('{"mode":"page","cursor":"9999999999999999999:1"}', 'campaign_history_cursor'),
  ('{"mode":"page","cursor":"1:2\n"}', 'campaign_history_cursor'),
  ('{"mode":"page","cursor":12}', 'campaign_history_cursor'),
  ('{"mode":"page","cursor":["1:2"]}', 'campaign_history_cursor'),
  ('{"mode":"page","groupBy":"customer","accountIds":[91],"cursor":"abc"}', 'campaign_history_cursor'),
  ('{"mode":"page","groupBy":"customer","accountIds":[91],"cursor":"-5"}', 'campaign_history_cursor'),
  ('{"mode":"page","groupBy":"customer","accountIds":[91],"cursor":"1:2"}', 'campaign_history_cursor'),
  ('{"mode":"page","groupBy":"customer","accountIds":[91],"cursor":"2147483648"}', 'campaign_history_cursor'),
  ('{"mode":"page","accountIds":["a"]}', 'campaign_history_request'),
  ('{"mode":"page","accountIds":["91"]}', 'campaign_history_request'),
  ('{"mode":"page","accountIds":91}', 'campaign_history_request'),
  ('{"mode":"page","accountIds":{"a":1}}', 'campaign_history_request'),
  ('{"mode":"page","accountIds":[1.5]}', 'campaign_history_request'),
  ('{"mode":"page","accountIds":[0]}', 'campaign_history_request'),
  ('{"mode":"page","accountIds":[-1]}', 'campaign_history_request'),
  ('{"mode":"page","accountIds":[null]}', 'campaign_history_request'),
  ('{"mode":"page","accountIds":[1e30]}', 'campaign_history_request'),
  ('{"mode":"page","campaignIds":["x"]}', 'campaign_history_request'),
  ('{"mode":"page","campaignIds":"901"}', 'campaign_history_request'),
  ('{"mode":"catalog","campaignIds":[true]}', 'campaign_history_request'),
  ('{"mode":"page","groupBy":"customer","accountIds":[91],"minDaysSinceLast":"x"}', 'campaign_history_request'),
  ('{"mode":"page","groupBy":"customer","accountIds":[91],"minDaysSinceLast":-1}', 'campaign_history_request'),
  ('{"mode":"page","groupBy":"customer","accountIds":[91],"minDaysSinceLast":3651}', 'campaign_history_request'),
  ('{"mode":"page","groupBy":"customer","accountIds":[91],"minDaysSinceLast":1e12}', 'campaign_history_request'),
  ('{"mode":"page","groupBy":"customer","accountIds":[91],"maxSends":"3"}', 'campaign_history_request'),
  ('{"mode":"page","groupBy":"customer","accountIds":[91],"maxSends":1.5}', 'campaign_history_request'),
  ('{"mode":"page","groupBy":"customer","accountIds":[91],"maxSends":10001}', 'campaign_history_request'),
  ('{"mode":"page","groupBy":"customer","accountIds":[91],"maxSends":true}', 'campaign_history_request'),
  ('{"mode":"page","groupBy":"customer","accountIds":[91,92]}', 'campaign_history_customer_account'),
  ('{"mode":"page","from":"2026-02-30","to":"2026-03-05"}', 'campaign_history_dates'),
  ('{"mode":"page","from":"infinity"}', 'campaign_history_dates'),
  ('{"mode":"page","to":"infinity"}', 'campaign_history_dates'),
  ('{"mode":"page","from":"yesterday"}', 'campaign_history_dates'),
  ('{"mode":"page","from":20261120}', 'campaign_history_dates'),
  ('{"mode":"page","from":"2026-11-20 "}', 'campaign_history_dates'),
  ('{"mode":"page","from":"2026-11-20T00:00:00Z"}', 'campaign_history_dates'),
  ('{"mode":"page","from":"0000-01-01","to":"0000-01-05"}', 'campaign_history_dates'),
  ('{"mode":"page","to":null}', 'campaign_history_dates'),
  ('{"mode":"page","from":"2026-12-10","to":"2026-11-20"}', 'campaign_history_dates'),
  ('{"mode":"PAGE"}', 'campaign_history_mode'),
  ('{"mode":null}', 'campaign_history_mode'),
  ('{"mode":{"a":1}}', 'campaign_history_mode')
) t(extra, want);
SELECT pg_temp.ok(pg_temp.err($q$SELECT public.aka_agent_campaign_history_v1(9,3,'null'::jsonb)$q$) = 'campaign_history_mode', 'yêu cầu là JSON null');
SELECT pg_temp.ok(pg_temp.err($q$SELECT public.aka_agent_campaign_history_v1(9,3,'[1,2]'::jsonb)$q$) = 'campaign_history_mode', 'yêu cầu là mảng');
SELECT pg_temp.ok(pg_temp.err($q$SELECT public.aka_agent_campaign_history_v1(9,3,NULL)$q$) = 'campaign_history_mode', 'yêu cầu NULL');
SELECT pg_temp.ok(pg_temp.err($q$SELECT public.aka_agent_campaign_history_v1(9,3,pg_temp.req(jsonb_build_object('mode','page','campaignIds',(SELECT jsonb_agg(g) FROM generate_series(1,201) g))))$q$) = 'campaign_history_campaigns', 'quá 200 chiến dịch (sau khi gộp trùng)');
SELECT pg_temp.ok(jsonb_array_length(r->'rows') = 7, '300 id trùng nhau là một chiến dịch')
FROM (SELECT public.aka_agent_campaign_history_v1(9,3,pg_temp.req(jsonb_build_object('mode','page','campaignIds',(SELECT jsonb_agg(901) FROM generate_series(1,300) g)))) r) z;
RESET ROLE;
-- hàm chữ: không ai ngoài chủ hàm gọi được
SET ROLE aka_agent_desktop;
SELECT pg_temp.ok(pg_temp.err($q$SELECT private.campaign_history_text_v1(' a ')$q$) LIKE 'permission denied%', 'desktop: không gọi được hàm chữ');
RESET ROLE;
SELECT pg_temp.ok(private.campaign_history_text_v1(E' \t ​　﻿\u0085\u001c a \t b  \n') = E'a \t b'
  AND private.campaign_history_text_v1(E' \t ') IS NULL AND private.campaign_history_text_v1(NULL) IS NULL AND private.campaign_history_text_v1('') IS NULL,
  'hàm chữ: bỏ khoảng trắng hai đầu, giữ ở giữa, chỉ khoảng trắng thì NULL');

-- chạy lại migration bị chặn
INSERT INTO supabase_migrations.schema_migrations VALUES ('1','migration_v786_campaign_history_data','{}');
\set ON_ERROR_STOP 0
\ir ../../migrations/migration_v786_campaign_history_data.sql
\set ON_ERROR_STOP 1
ROLLBACK;
\ir ../../migrations/rollback_v786_campaign_history_data.sql
SELECT pg_temp.ok(NOT EXISTS (SELECT FROM pg_proc WHERE proname IN ('aka_agent_campaign_history_v1','campaign_history_read_v1','campaign_history_rows_v1','campaign_history_text_v1')), 'gỡ: hết cả 4 hàm');
