\set ON_ERROR_STOP 1
create or replace function pg_temp.ok(c boolean, label text) returns void language plpgsql as $$
begin if c is distinct from true then raise exception 'FAIL %', label; end if; raise notice 'PASS %', label; end $$;
set client_min_messages = notice;
-- Phân loại câu trả lời.
select pg_temp.ok(private.aka_agent_reply_kind('webchat','Giá bao nhiêu vậy?')='interest','phân loại: hỏi giá');
select pg_temp.ok(private.aka_agent_reply_kind('webchat','Không cần đâu')='refusal','phân loại: từ chối');
select pg_temp.ok(private.aka_agent_reply_kind('webchat','Cảm ơn bạn đã liên hệ, shop sẽ phản hồi sớm')='auto','phân loại: tự động');
select pg_temp.ok(private.aka_agent_reply_kind('webchat','ok em')='short','phân loại: ngắn');
select pg_temp.ok(private.aka_agent_reply_kind('chat.ecard',null)='system','phân loại: thẻ hệ thống');
select pg_temp.ok(private.aka_agent_reply_kind('chat.sticker','')='media','phân loại: ảnh / nhãn dán');
-- Việc hôm nay, nhân viên 1 (có Chat).
select pg_temp.ok((select value from auto_system_settings where key='ai_assistant.sales_today')='{"audience":"admin_akabiz"}','công tắc ghi sẵn admin_akabiz');
update auto_system_settings set value='{"audience":"all"}' where key='ai_assistant.sales_today';
create temp table r as select public.aka_agent_assistant_sales_today_v1(1,10) j;
select pg_temp.ok((select (j->'coverage'->>'chat')::boolean from r),'coverage chat');
select pg_temp.ok((select (j->'waiting'->'counts'->>'systemSkipped')::int from r)=1,'bỏ thẻ kết bạn');
select pg_temp.ok((select (j->'waiting'->'counts'->>'refusedOrAuto')::int from r)=1,'bỏ người từ chối');
select pg_temp.ok((select (j->'waiting'->'counts'->>'replied')::int from r)=3,'3 người trả lời giữ lại (t1, t3, b1)');
select pg_temp.ok((select (j->'waiting'->'counts'->>'friended')::int from r)=1,'1 người đồng ý kết bạn');
select pg_temp.ok((select (j->'waiting'->'counts'->>'followedUp')::int from r)=1,'t3 đã được nhắn lại (Chat)');
select pg_temp.ok((select j->'waiting'->'items'->0->>'name' from r)='Lan Anh','mục đầu: hỏi giá chưa nhắn lại');
select pg_temp.ok((select j->'waiting'->'items'->0->>'chatConversationPublicId' from r)='conv-t1','mã hội thoại');
select pg_temp.ok((select j->'waiting'->'items'->0->>'kind' from r)='interest','loại hỏi giá');
select pg_temp.ok((select count(*) from r, jsonb_array_elements(j->'waiting'->'items') i where i->>'followedUp' is null)=1,'không Chat: chưa biết đã nhắn lại');
select pg_temp.ok((select (j->'pastResponders'->>'count')::int from r)=1,'khách cũ: chỉ t6 (t7 đã gửi lại)');
select pg_temp.ok((select j->'pastResponders'->'sampleNames'->>0 from r)='Khách Cũ','tên khách cũ');
select pg_temp.ok((select (j->'pastResponders'->'ownRepeat'->>'sent')::int from r)=1,'tự đo tỉ lệ trả lời lại');
select pg_temp.ok((select (j->'readyData'->>'zaloUncaredUpperBound')::int from r)=700,'người có Zalo chưa chăm');
select pg_temp.ok((select jsonb_array_length(j->'readyData'->'groups') from r)=1,'chỉ nhóm còn người chưa chăm');
select pg_temp.ok((select jsonb_array_length(j->'readyData'->'idleZaloAccounts') from r)=1,'tài khoản 100 rảnh (101 đang chạy)');
select pg_temp.ok((select j->'facebook' from r)='null'::jsonb or (select j->'facebook' from r) is null,'không Facebook');
select pg_temp.ok((select (j->'sourcing'->>'sampled')::int from r)>=6,'nguồn gửi đã lấy mẫu');
-- Nhân viên 2 (chỉ Facebook).
create temp table f as select public.aka_agent_assistant_sales_today_v1(2,20) j;
select pg_temp.ok((select (j->'facebook'->'notMemberGroups'->>'count')::int from f)=1,'nhóm chưa tham gia');
select pg_temp.ok((select (j->'facebook'->'unpostableGroups'->>'count')::int from f)=1,'nhóm không đăng được');
select pg_temp.ok((select (j->'facebook'->>'fastGroups')::int from f)=1,'nhóm lên ngay');
select pg_temp.ok((select (j->'facebook'->>'pendingGroups')::int from f)=1,'nhóm chờ duyệt');
select pg_temp.ok((select (j->'facebook'->'messengerUnread'->>'total')::int from f)=14,'Messenger chưa đọc (bỏ tài khoản lạ)');
select pg_temp.ok((select (j->'coverage'->>'engagementTracked')::boolean from f) = false,'không theo dõi tương tác');
-- Nhân viên 3 (chỉ Zalo trình duyệt), 4 (không tài khoản), người lạ.
select pg_temp.ok((select (public.aka_agent_assistant_sales_today_v1(3,30)->'coverage'->>'zaloWebOnly')::boolean),'chỉ Zalo trình duyệt');
select pg_temp.ok((select (public.aka_agent_assistant_sales_today_v1(3,30)->'coverage'->>'chat')::boolean)=false,'liên kết Chat chưa có hội thoại không tính là có Chat');
select pg_temp.ok((select (public.aka_agent_assistant_sales_today_v1(4,40)->'coverage'->>'hasCampaigns')::boolean)=false,'chưa có chiến dịch');
select pg_temp.ok(public.aka_agent_assistant_sales_today_v1(1,20)->>'error'='staff_not_found','sai tổ chức');
-- Ghi "đã nhắn lại" và loại câu trả lời.
select pg_temp.ok((public.aka_agent_followup_campaign_engagement(1,10,'2026-11-12 11:02:06+00',
  jsonb_build_array(jsonb_build_object('kind','followup','accountId',101,'accountZaloUid','own2','targetZaloUid','b1','at',now()-interval '1 hour'),
                    jsonb_build_object('kind','reply','accountId',101,'accountZaloUid','own2','targetZaloUid','b1','at',now()-interval '2 hours','replyKind','interest'),
                    jsonb_build_object('kind','reply','accountId',101,'accountZaloUid','own2','targetZaloUid','b1','at',now()-interval '2 hours','replyKind','bad')),
  'ok','x')->>'updated')::int=2,'ghi đã nhắn lại + loại');
select pg_temp.ok((select followed_up_at is not null and reply_kind='interest' from auto_campaign_detail_zalo_engagement where campaign_detail_id=19),'giá trị đã ghi');
select pg_temp.ok((public.aka_agent_followup_campaign_engagement(1,10,'2026-11-12 11:02:06+00',
  jsonb_build_array(jsonb_build_object('kind','followup','accountId',101,'accountZaloUid','own2','targetZaloUid','b1','at',now())),'ok','x')->>'updated')::int=0,'không ghi đè mốc nhắn lại');
select pg_temp.ok((public.aka_agent_followup_campaign_engagement(1,10,'2020-01-01',jsonb_build_array(),'ok','x')->>'enabled')::boolean=false,'sai phiên bản cấu hình');
do $$ begin perform public.aka_agent_followup_campaign_engagement(1,10,'2026-11-12 11:02:06+00','[]','wrong','x'); raise exception 'FAIL xác thực';
exception when others then if sqlerrm like 'FAIL%' then raise; end if; raise notice 'PASS từ chối sai xác thực'; end $$;
select pg_temp.ok((select (public.aka_agent_assistant_sales_today_v1(1,10)->'waiting'->'counts'->>'followedUp')::int)=2,'không Chat: đã nhắn lại thấy ngay');
-- Hồ sơ kinh doanh.
select pg_temp.ok((public.aka_agent_assistant_business_profile_v1('save',1,10,'{"sells":{"value":"Căn hộ quận 7","source":"inferred"},"area":"TP.HCM","hack":"x"}')->'profile'->'sells'->>'source')='inferred','lưu hồ sơ');
select pg_temp.ok((public.aka_agent_assistant_business_profile_v1('get',1,10)->'profile') ? 'hack' = false,'bỏ trường lạ');
select pg_temp.ok((public.aka_agent_assistant_business_profile_v1('save',1,10,'{"area":""}')->'profile') ? 'area' = false,'giá trị rỗng là xoá');
select pg_temp.ok((public.aka_agent_assistant_sales_today_v1(1,10)->'profile'->'sells'->>'value')='Căn hộ quận 7','hồ sơ trong việc hôm nay');
select pg_temp.ok((public.aka_agent_assistant_business_profile_v1('get',1,20)->>'code')='staff_not_found','hồ sơ sai tổ chức');
-- Quyền.
select pg_temp.ok(not has_function_privilege('anon','public.aka_agent_assistant_sales_today_v1(bigint,bigint)','execute'),'anon không gọi được');
select pg_temp.ok(has_function_privilege('aka_agent_desktop','public.aka_agent_followup_campaign_engagement(bigint,bigint,text,jsonb,text,text)','execute'),'Desktop gọi được ghi nhắn lại');
select pg_temp.ok(not has_function_privilege('aka_agent_desktop','public.aka_agent_assistant_business_profile_v1(text,bigint,bigint,jsonb)','execute'),'Desktop không gọi hồ sơ');
update auto_system_settings set value='{"audience":"admin_akabiz"}' where key='ai_assistant.sales_today';
select pg_temp.ok((public.aka_agent_assistant_sales_today_v1(1,10)->>'enabled')::boolean=false,'admin_akabiz: nhân viên thường không thấy');
update auto_system_settings set value='{"audience":"all"}' where key='ai_assistant.sales_today';
select pg_temp.ok((public.aka_agent_assistant_sales_today_v1(1,10)->>'enabled')::boolean,'công tắc all: bật');
update auto_system_settings set value='{"audience":"admin_akabiz"}' where key='ai_assistant.sales_today';
update org_staff set is_admin_akabiz=true where id=1;
select pg_temp.ok((public.aka_agent_assistant_sales_today_v1(1,10)->>'enabled')::boolean,'admin_akabiz: admin thấy');
update auto_system_settings set value='{"audience":"off"}' where key='ai_assistant.sales_today';
select pg_temp.ok((public.aka_agent_assistant_sales_today_v1(1,10)->>'enabled')::boolean=false,'công tắc off');
update auto_system_settings set value='{hỏng' where key='ai_assistant.sales_today';
select pg_temp.ok((public.aka_agent_assistant_sales_today_v1(1,10)->>'enabled')::boolean=false,'giá trị hỏng = tắt');
delete from auto_system_settings where key='ai_assistant.sales_today';
select pg_temp.ok((public.aka_agent_assistant_sales_today_v1(1,10)->>'enabled')::boolean,'không có dòng = bật');
