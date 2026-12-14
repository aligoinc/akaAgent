-- Fuzz harness schema for V786 (local throwaway cluster only). Column types follow production (read 14/12/2026):
-- zalo_users.is_fr is INTEGER (0/1/NULL) in production; :zu_is_fr_type lets a run swap it for boolean.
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
CREATE FUNCTION private.app_access_policy_enabled() RETURNS boolean LANGUAGE sql AS 'SELECT true';
CREATE TABLE public.org_organization_product(organization_id bigint, product_id bigint);
\ir ../../old-phone-customers/dependencies.sql
CREATE TABLE public.org_staff(id bigint PRIMARY KEY, organization_id bigint);
CREATE TABLE public.auto_accounts(id bigint PRIMARY KEY, staff_id bigint, organization_id bigint, flatform_type text NOT NULL,
  name text NOT NULL, is_delete boolean DEFAULT false, is_aka_agent_enabled boolean NOT NULL DEFAULT true);
CREATE TABLE public.auto_campaigns(id bigint PRIMARY KEY, staff_id bigint, organization_id bigint, account_id bigint,
  action_id text, created_at timestamptz, name text NOT NULL, status text DEFAULT 'hoàn thành', is_delete boolean DEFAULT false);
CREATE TABLE public.auto_campaign_input_data(id bigint PRIMARY KEY, campaign_id bigint, name text, phone text, uid text,
  status text, date_action timestamptz, is_delete boolean DEFAULT false);
CREATE INDEX ON public.auto_campaign_input_data(campaign_id);
CREATE TABLE public.auto_campaign_details(id bigint PRIMARY KEY, campaign_id bigint NOT NULL, account_id bigint, input_data_id bigint,
  action_code text, created_at timestamptz NOT NULL, status text NOT NULL, report_group text, error_code text, data jsonb,
  is_delete boolean NOT NULL DEFAULT false);
CREATE INDEX idx_campaign_details_input_data_id ON public.auto_campaign_details(input_data_id);
CREATE TABLE public.auto_error(id serial, error_code text NOT NULL UNIQUE, error_name text NOT NULL, error_class text,
  public_code text, customer_title text);
CREATE TABLE public.auto_campaign_detail_zalo_engagement(campaign_detail_id bigint PRIMARY KEY, seen_at timestamptz,
  responded_at timestamptz, friended_at timestamptz, rejected_at timestamptz);
CREATE TABLE public.zalo_users(account_id bigint NOT NULL, zalo_uid text NOT NULL, is_fr :zu_is_fr_type);
CREATE UNIQUE INDEX idx_zalo_users_account_uid ON public.zalo_users(account_id, zalo_uid);
GRANT USAGE ON SCHEMA private TO aka_agent_desktop, service_role;
\ir ../../../migrations/migration_v786_campaign_history_data.sql
