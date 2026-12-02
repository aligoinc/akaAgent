-- Bảng tối thiểu (chỉ các cột V700 dùng) + dữ liệu mẫu cho v700-smoke.sh.
create role service_role; create role aka_agent_desktop; create role aka_agent_chat_api; create role anon; create role authenticated;
create schema private; create schema supabase_migrations;
create table supabase_migrations.schema_migrations(version text primary key, name text, statements text[]);
create table public.org_staff(id bigint primary key, organization_id bigint, is_active boolean default true, username text, password text, is_admin_akabiz boolean default false);
create function public.auto_assert_automation_identity(p_staff bigint, p_org bigint, u text, pw text) returns void language plpgsql as $$
begin if u is distinct from 'ok' then raise exception 'automation_auth_invalid'; end if; end $$;
create table public.auto_system_settings(id serial, key text unique, value text, description text, is_active boolean, is_secret boolean, updated_at timestamptz default now());
insert into auto_system_settings(key,value,is_active,is_secret,updated_at) values ('zalo.campaign_engagement.enabled','true',true,false,'2026-11-12 11:02:06+00');
create table public.auto_accounts(id bigint primary key, name text, flatform_type text, login_status text, is_delete boolean default false,
  staff_id bigint, organization_id bigint, is_zalo_show_web boolean default false, is_zalo_server boolean default false);
create table public.auto_campaigns(id bigint primary key, name text, action_id text, account_id bigint, status text, is_delete boolean default false,
  staff_id bigint, organization_id bigint, last_run_at timestamptz);
create table public.auto_campaign_input_data(id bigint primary key, campaign_id bigint, name text);
create table public.auto_campaign_details(id bigint primary key, input_data_id bigint, campaign_id bigint, account_id bigint, status text,
  data jsonb, created_at timestamptz default now(), action_code text);
create table public.auto_campaign_detail_zalo_engagement(campaign_detail_id bigint primary key, organization_id bigint, staff_id bigint,
  account_id bigint, account_zalo_uid text, target_zalo_uid text, action_type text, sent_at timestamptz, tracking_until timestamptz,
  seen_at timestamptz, responded_at timestamptz, reacted_at timestamptz, friended_at timestamptz, updated_at timestamptz);
create index on auto_campaign_detail_zalo_engagement(organization_id, staff_id, account_id, account_zalo_uid, target_zalo_uid, sent_at desc);
create index on auto_campaign_detail_zalo_engagement(organization_id, staff_id, tracking_until, campaign_detail_id);
create table public.chat_zalo_account_organization(id bigint primary key, chat_zalo_account_id bigint, organization_id bigint, auto_account_id bigint);
create table public.chat_zalo_account_conversation(id bigint primary key, chat_zalo_account_id bigint, zalo_id text, conversation_type text);
create table public.chat_zalo_conversation(id bigint primary key, organization_id bigint, chat_zalo_account_conversation_id bigint, public_id text);
create table public.chat_zalo_message(id bigint primary key, organization_id bigint, chat_zalo_conversation_id bigint, zalo_sent_at timestamptz,
  is_self boolean, message_type text, content_text text, media_action text);
create table private.auto_report_snapshots(staff_id bigint, organization_id bigint, report_date date, built_at timestamptz, payload jsonb);
create table public.auto_staff_device_presence(id serial, staff_id bigint, last_seen_at timestamptz, runtime_state jsonb);

-- Nhân viên 1 (tổ chức 10, có Chat qua tài khoản 100), nhân viên 2 (tổ chức 20, không Chat, chỉ Facebook), 3 (Zalo trình duyệt).
insert into org_staff values (1,10,true,'a','b'),(2,20,true,'c','d'),(3,30,true,'e','f'),(4,40,true,'g','h');
insert into auto_accounts values (100,'Zalo A','zalo','đã đăng nhập',false,1,10,false,true),(101,'Zalo B','zalo','đã đăng nhập',false,1,10,false,false),
  (200,'FB A','facebook','đã đăng nhập',false,2,20,false,false),(300,'Zalo Web','zalo','đã đăng nhập',false,3,30,true,false);
insert into chat_zalo_account_organization values (1,9100,10,100),(2,9300,30,300);  -- 9300: liên kết Chat chưa có hội thoại
insert into auto_campaigns values (1000,'Nhắn SĐT quận 7','zalo_message_phone',100,'hoàn thành',false,1,10,now()-interval '3 days'),
  (1001,'Nhắn thành viên nhóm','zalo_message_group_member',101,'đang chạy',false,1,10,now()-interval '1 hour'),
  (2000,'Đăng nhóm căn hộ','facebook_group_post',200,'chờ xử lý',false,2,20,now()-interval '2 hours');
-- Lượt nhắn: t1 hỏi giá (Chat, chưa nhắn lại), t2 thẻ kết bạn (hệ thống), t3 đã được nhắn lại, t4 từ chối, t5 đồng ý kết bạn,
-- t6 trả lời 10 ngày trước (khách cũ), t7 trả lời 10 ngày trước rồi đã được gửi tiếp, b1 tài khoản không Chat trả lời.
insert into auto_campaign_input_data values (1,1000,'Lan Anh'),(2,1000,'Hệ Thống'),(3,1000,'Minh'),(4,1000,'Từ Chối'),(5,1000,'Kết Bạn'),
  (6,1000,'Khách Cũ'),(7,1000,'Đã Gửi Lại'),(8,1001,'Không Chat');
insert into auto_campaign_details(id,input_data_id,campaign_id,account_id,status,action_code) values
  (11,1,1000,100,'thành công','zalo_message_stranger'),(12,2,1000,100,'thành công','zalo_message_stranger'),(13,3,1000,100,'thành công','zalo_message_stranger'),
  (14,4,1000,100,'thành công','zalo_message_stranger'),(15,5,1000,100,'thành công','zalo_add_friend'),(16,6,1000,100,'thành công','zalo_message_stranger'),
  (17,7,1000,100,'thành công','zalo_message_stranger'),(18,7,1000,100,'thành công','zalo_message_stranger'),(19,8,1001,101,'thành công','zalo_message_stranger');
insert into auto_campaign_detail_zalo_engagement(campaign_detail_id,organization_id,staff_id,account_id,account_zalo_uid,target_zalo_uid,action_type,sent_at,tracking_until,responded_at,friended_at) values
  (11,10,1,100,'own','t1','message',now()-interval '5 hours',now()+interval '6 days',now()-interval '4 hours',null),
  (12,10,1,100,'own','t2','message',now()-interval '5 hours',now()+interval '6 days',now()-interval '4 hours',null),
  (13,10,1,100,'own','t3','message',now()-interval '5 hours',now()+interval '6 days',now()-interval '4 hours',null),
  (14,10,1,100,'own','t4','message',now()-interval '5 hours',now()+interval '6 days',now()-interval '4 hours',null),
  (15,10,1,100,'own','t5','friend_request',now()-interval '5 hours',now()+interval '6 days',null,now()-interval '3 hours'),
  (16,10,1,100,'own','t6','message',now()-interval '11 days',now()-interval '4 days',now()-interval '10 days',null),
  (17,10,1,100,'own','t7','message',now()-interval '11 days',now()-interval '4 days',now()-interval '10 days',null),
  (18,10,1,100,'own','t7','message',now()-interval '2 days',now()+interval '5 days',null,null),
  (19,10,1,101,'own2','b1','message',now()-interval '6 hours',now()+interval '6 days',now()-interval '2 hours',null);
insert into chat_zalo_account_conversation values (1,9100,'t1','user'),(2,9100,'t2','user'),(3,9100,'t3','user'),(4,9100,'t4','user'),(5,9100,'t5','user');
insert into chat_zalo_conversation values (1,10,1,'conv-t1'),(2,10,2,'conv-t2'),(3,10,3,'conv-t3'),(4,10,4,'conv-t4'),(5,10,5,'conv-t5');
insert into chat_zalo_message values
  (1,10,1,now()-interval '4 hours',false,'webchat','Giá căn 2 phòng ngủ bao nhiêu vậy em?'),
  (2,10,2,now()-interval '4 hours',false,'chat.ecard',null),
  (3,10,3,now()-interval '4 hours',false,'webchat','Có, gửi anh thông tin'),(4,10,3,now()-interval '3 hours',true,'webchat','Dạ em gửi ạ'),
  (5,10,4,now()-interval '4 hours',false,'webchat','Không cần đâu, đừng nhắn nữa');
-- Bản chụp đêm + Facebook + Messenger chưa đọc.
insert into private.auto_report_snapshots values (1,10,current_date,now(),'{"store":{"zaloPeople":900,"caredEver":200,"phoneOnly":1000},"dataGroups":{"top":[{"id":5,"name":"Khách quận 7","size":500,"zalo":400,"caredEver":100},{"id":6,"name":"Đã chăm hết","size":10,"zalo":10,"caredEver":10}]}}');
insert into auto_campaigns values (2001,'Đăng nhóm 2','facebook_group_post',200,'chờ xử lý',false,2,20,now()-interval '1 day');
insert into auto_campaign_details(id,input_data_id,campaign_id,account_id,status,data,action_code) values
  (101,null,2000,200,'bỏ qua','{"groupUrl":"https://facebook.com/groups/a","errorCode":"err_fb_group_cannot_post_not_member"}','fb_post_group'),
  (102,null,2001,200,'bỏ qua','{"groupUrl":"https://facebook.com/groups/a","errorCode":"err_fb_group_cannot_post_not_member"}','fb_post_group'),
  (103,null,2000,200,'bỏ qua','{"groupUrl":"https://facebook.com/groups/b","stage":"composer_button"}','fb_post_group'),
  (104,null,2001,200,'bỏ qua','{"groupUrl":"https://facebook.com/groups/b","stage":"composer_button"}','fb_post_group'),
  (105,null,2000,200,'thành công','{"groupUrl":"https://facebook.com/groups/c","isPending":false}','fb_post_group'),
  (106,null,2001,200,'thành công','{"groupUrl":"https://facebook.com/groups/c","isPending":false}','fb_post_group'),
  (107,null,2000,200,'thành công','{"groupUrl":"https://facebook.com/groups/d","isPending":true}','fb_post_group'),
  (108,null,2001,200,'thành công','{"groupUrl":"https://facebook.com/groups/d","isPending":true}','fb_post_group');
insert into auto_staff_device_presence(staff_id,last_seen_at,runtime_state) values
  (2,now()-interval '1 minute','{"facebookUnread":[{"accountId":200,"count":14,"at":"2026-12-01T03:00:00Z"},{"accountId":999,"count":5,"at":"2026-12-01T03:00:00Z"}]}');
