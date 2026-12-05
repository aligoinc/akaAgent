create schema private; create schema supabase_migrations;
create table supabase_migrations.schema_migrations(version text, name text, statements text[]);
create role aka_agent_desktop; create role aka_agent_chat_api; create role service_role; create role anon;
create table public.auto_campaigns(id bigint primary key, status text, note text, updated_at timestamptz, content text, extra_settings jsonb, runtime_claim_token uuid, runtime_unit_token uuid);
create table public.auto_accounts(id bigint primary key, is_zalo_server boolean, is_zalo_show_web boolean);
create function private.aka_agent_send_exclusion_needs_v2(jsonb,bigint) returns boolean language sql as $$ select ($1->>'needs')='1' $$;
create function private.aka_agent_event_bot_claim_core(p text,s bigint,r text,a bigint[],l int) returns jsonb language sql as $$
 select jsonb_build_object('ok',true,'jobs',jsonb_build_array(jsonb_build_object('jobId',1,'message','Chúc mừng sinh nhật #{LAST_NAME} #{FIRST_NAME}!'),jsonb_build_object('jobId',2,'message','Hi #{FULL_NAME}')))$$;
create function private.aka_agent_event_bot_desktop_staff() returns bigint language sql as $$ select 1::bigint $$;
create function private.aka_agent_desktop_data_context() returns table(staff_id bigint, organization_id bigint) language sql as $$ select 1::bigint,1::bigint $$;
create function private.aka_agent_keyword_bot(bigint,bigint,text,jsonb) returns jsonb language sql as $$ select jsonb_build_object('decision','send','replyText','Dạ chào #{FIRST_NAME} ạ') $$;
create function private.aka_agent_keyword_bot_error_message(text) returns text language sql as $$ select $1 $$;
