-- Cấu trúc 12 bảng production mà V758 đọc / ghi (cột, mặc định, CHECK, UNIQUE, khoá ngoại giữa các bảng này), đọc chỉ đọc 11/12/2026.
-- Chỉ cấu trúc, không có dữ liệu. Khoá ngoại tới bảng ngoài danh sách (auto_workflows, aka_funnel_stage) và trigger bỏ qua.
CREATE TABLE public.auto_status (
  id bigserial NOT NULL,
  code text NOT NULL,
  name text NOT NULL,
  description text,
  status_key text NOT NULL,
  flatform_type text DEFAULT 'all'::text NOT NULL,
  component_type text NOT NULL,
  is_default boolean DEFAULT false NOT NULL,
  is_terminal boolean DEFAULT false NOT NULL,
  can_set_manually boolean DEFAULT false NOT NULL,
  is_active boolean DEFAULT true NOT NULL,
  is_delete boolean DEFAULT false NOT NULL,
  sort_order integer DEFAULT 0 NOT NULL,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  updated_at timestamp with time zone DEFAULT now() NOT NULL,
  status_value text,
  color text,
  parent_status_id bigint,
  report_group text,
  counts_as_delivered boolean,
  progress_rank integer,
  system_status_code text
);
CREATE TABLE public.auto_system_settings (
  id bigint GENERATED ALWAYS AS IDENTITY NOT NULL,
  key text NOT NULL,
  value text,
  description text,
  is_secret boolean DEFAULT false NOT NULL,
  is_active boolean DEFAULT true NOT NULL,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  updated_at timestamp with time zone DEFAULT now() NOT NULL
);
CREATE TABLE public.aka_crm_status (
  id bigserial NOT NULL,
  type text NOT NULL,
  stt_by_type integer DEFAULT 100 NOT NULL,
  name text NOT NULL,
  description text,
  is_active boolean DEFAULT true NOT NULL,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  updated_at timestamp with time zone DEFAULT now() NOT NULL,
  funnel_stage_id smallint,
  config_value integer
);
CREATE TABLE public.auto_account_actions (
  id bigserial NOT NULL,
  flatform_type text DEFAULT 'facebook'::text NOT NULL,
  name text NOT NULL,
  code text NOT NULL,
  is_active boolean DEFAULT true NOT NULL,
  is_delete boolean DEFAULT false NOT NULL,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  updated_at timestamp with time zone DEFAULT now() NOT NULL,
  operation_class text
);
CREATE TABLE public.auto_campaign_actions (
  id text NOT NULL,
  name text NOT NULL,
  flatform_type text NOT NULL,
  is_active boolean DEFAULT true,
  is_delete boolean DEFAULT false,
  created_at timestamp with time zone DEFAULT now(),
  workflow_id bigint,
  limit_check_action_codes text[] DEFAULT '{}'::text[] NOT NULL,
  test_workflow_id bigint,
  allow_multiple_accounts boolean DEFAULT false NOT NULL,
  allow_secondary_account boolean DEFAULT false NOT NULL,
  show_staff_delivery_cooldown boolean DEFAULT false NOT NULL,
  allow_parallel_run boolean DEFAULT false NOT NULL
);
CREATE TABLE public.auto_blocks (
  id bigserial NOT NULL,
  name text NOT NULL,
  description text,
  icon text,
  category text NOT NULL,
  kind text DEFAULT 'js'::text NOT NULL,
  system_type text,
  code text DEFAULT ''::text NOT NULL,
  config_schema jsonb DEFAULT '[]'::jsonb NOT NULL,
  output_schema jsonb DEFAULT '[]'::jsonb NOT NULL,
  default_config jsonb DEFAULT '{}'::jsonb,
  is_builtin boolean DEFAULT false NOT NULL,
  staff_id bigint,
  organization_id bigint,
  created_at timestamp with time zone DEFAULT now(),
  updated_at timestamp with time zone DEFAULT now()
);
CREATE TABLE public.auto_elements (
  id bigserial NOT NULL,
  name text NOT NULL,
  xpath text NOT NULL,
  description text,
  category text,
  is_builtin boolean DEFAULT false NOT NULL,
  staff_id bigint,
  organization_id bigint,
  created_at timestamp with time zone DEFAULT now(),
  updated_at timestamp with time zone DEFAULT now()
);
CREATE TABLE public.auto_error (
  id bigserial NOT NULL,
  error_type text NOT NULL,
  error_name text NOT NULL,
  error_desc text,
  error_code text NOT NULL,
  error_element text,
  noti_running_process text,
  noti_campaign text,
  update_status_account text,
  update_status_campaign text,
  disable_action_codes text[] DEFAULT '{}'::text[] NOT NULL,
  time_disable_actions integer,
  count_consecutive_errors integer,
  is_active boolean DEFAULT true NOT NULL,
  is_delete boolean DEFAULT false NOT NULL,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  updated_at timestamp with time zone DEFAULT now() NOT NULL,
  zalo_error_codes text[] DEFAULT '{}'::text[] NOT NULL,
  detail_status text,
  counts_toward_limit boolean DEFAULT true NOT NULL,
  counts_toward_bad_target boolean DEFAULT true NOT NULL,
  update_login_status text,
  disable_action_mode text DEFAULT 'fixed_minutes'::text NOT NULL,
  zalo_action_codes text[] DEFAULT '{}'::text[] NOT NULL,
  disable_action_days integer,
  disable_action_time time without time zone,
  detail_status_id bigint,
  detail_mode text,
  input_effect text,
  public_code text,
  error_class text,
  customer_title text,
  customer_help text
);
CREATE TABLE public.auto_outcome_policies (
  id bigserial NOT NULL,
  error_code text,
  error_class text,
  status_id bigint,
  action_code text,
  campaign_action_id text,
  runtime_target text,
  detail_mode text,
  detail_status_id bigint,
  sub_status_id bigint,
  log_template text,
  campaign_note_template text,
  quota_effect text,
  target_streak_effect text,
  streak_threshold integer,
  target_effect text,
  requeue_after_minutes integer,
  remaining_steps text,
  lock_action_codes text[],
  lock_mode text,
  lock_minutes integer,
  lock_days integer,
  lock_time time without time zone,
  run_effect text,
  pace_mode text,
  pace_seconds integer,
  campaign_effect text,
  campaign_hold_minutes integer,
  account_effect text,
  login_effect text,
  description text,
  source text DEFAULT 'manual'::text NOT NULL,
  revision integer DEFAULT 1 NOT NULL,
  is_active boolean DEFAULT true NOT NULL,
  is_delete boolean DEFAULT false NOT NULL,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  updated_at timestamp with time zone DEFAULT now() NOT NULL,
  updated_by text DEFAULT CURRENT_USER NOT NULL,
  streak_after_delivery text,
  target_check_enabled boolean,
  target_check_days integer
);
CREATE TABLE public.auto_engine_target_runs (
  id bigserial NOT NULL,
  input_data_id bigint,
  campaign_id bigint NOT NULL,
  account_id bigint NOT NULL,
  staff_id bigint,
  organization_id bigint,
  lease_token uuid NOT NULL,
  runner_id text NOT NULL,
  runtime_target text NOT NULL,
  marks jsonb DEFAULT '[]'::jsonb NOT NULL,
  started_at timestamp with time zone DEFAULT now() NOT NULL,
  first_marked_at timestamp with time zone,
  completed_at timestamp with time zone,
  final_target_status text,
  final_error_code text,
  close_reason text,
  outcome_count integer DEFAULT 0 NOT NULL,
  final_response jsonb,
  slot_at timestamp with time zone
);
CREATE TABLE public.auto_engine_leases (
  account_id bigint NOT NULL,
  lease_token uuid NOT NULL,
  runner_id text NOT NULL,
  runtime_target text NOT NULL,
  campaign_id bigint,
  acquired_at timestamp with time zone DEFAULT now() NOT NULL,
  heartbeat_at timestamp with time zone DEFAULT now() NOT NULL,
  expires_at timestamp with time zone NOT NULL,
  campaign_schedule timestamp with time zone,
  lane text DEFAULT 'main'::text NOT NULL,
  action_id text,
  action_codes text[] DEFAULT ARRAY[]::text[] NOT NULL
);
CREATE TABLE public.auto_account_action_status (
  id bigserial NOT NULL,
  account_id bigint NOT NULL,
  action_code text NOT NULL,
  count_action_in_day integer DEFAULT 0 NOT NULL,
  count_date date DEFAULT (timezone('Asia/Ho_Chi_Minh'::text, now()))::date NOT NULL,
  is_disable boolean DEFAULT false NOT NULL,
  date_enable timestamp with time zone,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  updated_at timestamp with time zone DEFAULT now() NOT NULL,
  disabled_error_code text,
  disabled_reason text,
  disabled_at timestamp with time zone
);
ALTER TABLE public.auto_blocks ADD CONSTRAINT auto_blocks_name_key UNIQUE (name);
ALTER TABLE public.auto_elements ADD CONSTRAINT auto_elements_name_key UNIQUE (name);
ALTER TABLE public.auto_account_actions ADD CONSTRAINT auto_account_actions_code_key UNIQUE (code);
ALTER TABLE public.auto_error ADD CONSTRAINT auto_error_error_code_key UNIQUE (error_code);
ALTER TABLE public.aka_crm_status ADD CONSTRAINT uq_aka_crm_status_type_name UNIQUE (type, name);
ALTER TABLE public.auto_system_settings ADD CONSTRAINT auto_system_settings_key_unique UNIQUE (key);
ALTER TABLE public.auto_error ADD CONSTRAINT auto_error_disable_action_mode_check CHECK ((disable_action_mode = ANY (ARRAY['fixed_minutes'::text, 'end_of_day'::text, 'indefinite'::text, 'days_at_time'::text])));
ALTER TABLE public.auto_error ADD CONSTRAINT auto_error_disable_action_days_check CHECK (((disable_action_days IS NULL) OR (disable_action_days >= 0)));
ALTER TABLE public.auto_error ADD CONSTRAINT auto_error_disable_action_time_check CHECK (((disable_action_time IS NULL) OR (disable_action_time < '24:00:00'::time without time zone)));
ALTER TABLE public.auto_error ADD CONSTRAINT auto_error_days_at_time_config_check CHECK (((disable_action_mode <> 'days_at_time'::text) OR ((disable_action_days IS NOT NULL) AND (time_disable_actions IS NOT NULL) AND (time_disable_actions > 0) AND ((disable_action_days > 0) OR (disable_action_time IS NOT NULL)))));
ALTER TABLE public.aka_crm_status ADD CONSTRAINT aka_crm_status_type_check CHECK ((type = ANY ('{action,auto_send,config,contact_channel,content_type,decline_reason,error_reason,expired_care_result,industry,pipeline,source,unreachable_reason}'::text[])));
ALTER TABLE public.auto_error ADD CONSTRAINT auto_error_error_class_v495_check CHECK (((error_class IS NULL) OR (error_class = ANY (ARRAY['target_permanent'::text, 'target_temporary'::text, 'unknown_delivery'::text, 'already_done'::text, 'account_restricted'::text, 'quota'::text, 'auth'::text, 'content_config'::text, 'ui_changed'::text, 'transient'::text, 'internal'::text, 'cancelled'::text, 'run_control'::text]))));
ALTER TABLE public.auto_error ADD CONSTRAINT auto_error_public_code_v495_check CHECK (((public_code IS NULL) OR (public_code ~ '^[A-Z]{1,4}[0-9]{2,4}$'::text)));
ALTER TABLE public.auto_account_actions ADD CONSTRAINT auto_account_actions_operation_class_v495_check CHECK (((operation_class IS NULL) OR (operation_class = ANY (ARRAY['read'::text, 'idempotent'::text, 'delivery'::text]))));
ALTER TABLE public.auto_outcome_policies ADD CONSTRAINT auto_outcome_policies_lock_minutes_check CHECK ((lock_minutes >= 0));
ALTER TABLE public.auto_error ADD CONSTRAINT auto_error_detail_mode_check CHECK ((detail_mode = ANY (ARRAY['inherit'::text, 'override'::text, 'suppress'::text])));
ALTER TABLE public.auto_error ADD CONSTRAINT auto_error_input_effect_check CHECK ((input_effect = ANY (ARRAY['complete'::text, 'pause'::text, 'requeue'::text, 'none'::text])));
ALTER TABLE public.auto_error ADD CONSTRAINT auto_error_detail_override_check CHECK (((detail_mode IS DISTINCT FROM 'override'::text) OR (detail_status_id IS NOT NULL)));
ALTER TABLE public.auto_outcome_policies ADD CONSTRAINT auto_outcome_policies_lock_days_check CHECK ((lock_days >= 0));
ALTER TABLE public.auto_outcome_policies ADD CONSTRAINT auto_outcome_policies_streak_after_delivery_v556_check CHECK (((streak_after_delivery IS NULL) OR (streak_after_delivery = ANY (ARRAY['count'::text, 'ignore'::text]))));
ALTER TABLE public.auto_outcome_policies ADD CONSTRAINT auto_outcome_policies_detail_mode_check CHECK ((detail_mode = ANY (ARRAY['write'::text, 'suppress'::text, 'inherit'::text])));
ALTER TABLE public.auto_outcome_policies ADD CONSTRAINT auto_outcome_policies_error_class_check CHECK ((error_class = ANY (ARRAY['target_permanent'::text, 'target_temporary'::text, 'unknown_delivery'::text, 'already_done'::text, 'account_restricted'::text, 'quota'::text, 'auth'::text, 'content_config'::text, 'ui_changed'::text, 'transient'::text, 'internal'::text, 'cancelled'::text, 'run_control'::text])));
ALTER TABLE public.auto_outcome_policies ADD CONSTRAINT auto_outcome_policies_quota_effect_check CHECK ((quota_effect = ANY (ARRAY['count'::text, 'no_count'::text, 'count_if_committed'::text])));
ALTER TABLE public.auto_outcome_policies ADD CONSTRAINT auto_outcome_policies_target_streak_effect_check CHECK ((target_streak_effect = ANY (ARRAY['increment'::text, 'reset'::text, 'ignore'::text])));
ALTER TABLE public.auto_outcome_policies ADD CONSTRAINT auto_outcome_policies_streak_threshold_check CHECK ((streak_threshold > 0));
ALTER TABLE public.auto_outcome_policies ADD CONSTRAINT auto_outcome_policies_target_effect_check CHECK ((target_effect = ANY (ARRAY['complete'::text, 'requeue'::text, 'requeue_after'::text, 'hold'::text])));
ALTER TABLE public.auto_outcome_policies ADD CONSTRAINT auto_outcome_policies_requeue_after_minutes_check CHECK ((requeue_after_minutes >= 0));
ALTER TABLE public.auto_outcome_policies ADD CONSTRAINT auto_outcome_policies_remaining_steps_check CHECK ((remaining_steps = ANY (ARRAY['continue'::text, 'skip'::text])));
ALTER TABLE public.auto_outcome_policies ADD CONSTRAINT auto_outcome_policies_lock_mode_check CHECK ((lock_mode = ANY (ARRAY['fixed_minutes'::text, 'end_of_day'::text, 'days_at_time'::text, 'indefinite'::text])));
ALTER TABLE public.auto_outcome_policies ADD CONSTRAINT auto_outcome_policies_run_effect_check CHECK ((run_effect = ANY (ARRAY['continue'::text, 'end_unit'::text, 'stop_account'::text, 'stop_campaign'::text])));
ALTER TABLE public.auto_outcome_policies ADD CONSTRAINT auto_outcome_policies_pace_mode_check CHECK ((pace_mode = ANY (ARRAY['full'::text, 'short'::text, 'none'::text])));
ALTER TABLE public.auto_outcome_policies ADD CONSTRAINT auto_outcome_policies_pace_seconds_check CHECK ((pace_seconds >= 0));
ALTER TABLE public.auto_outcome_policies ADD CONSTRAINT auto_outcome_policies_campaign_effect_check CHECK ((campaign_effect = ANY (ARRAY['none'::text, 'hold'::text, 'pause'::text])));
ALTER TABLE public.auto_outcome_policies ADD CONSTRAINT auto_outcome_policies_campaign_hold_minutes_check CHECK ((campaign_hold_minutes >= 0));
ALTER TABLE public.auto_outcome_policies ADD CONSTRAINT auto_outcome_policies_account_effect_check CHECK ((account_effect = ANY (ARRAY['none'::text, 'pause'::text])));
ALTER TABLE public.auto_outcome_policies ADD CONSTRAINT auto_outcome_policies_login_effect_check CHECK ((login_effect = ANY (ARRAY['none'::text, 'logged_out'::text, 'checkpoint'::text])));
ALTER TABLE public.auto_outcome_policies ADD CONSTRAINT auto_outcome_policies_match_kind_v495 CHECK ((((status_id IS NOT NULL) AND (error_code IS NULL) AND (error_class IS NULL)) OR ((status_id IS NULL) AND ((error_code IS NOT NULL) <> (error_class IS NOT NULL))) OR ((status_id IS NULL) AND (error_code IS NULL) AND (error_class IS NULL) AND (action_code IS NOT NULL))));
ALTER TABLE public.auto_outcome_policies ADD CONSTRAINT auto_outcome_policies_target_check_v571 CHECK ((((target_check_enabled IS NULL) AND (target_check_days IS NULL)) OR ((target_check_enabled IS NOT NULL) AND (target_check_days IS NOT NULL) AND ((target_check_days >= 1) AND (target_check_days <= 3650)) AND (error_code IS NOT NULL) AND (action_code IS NOT NULL) AND (status_id IS NULL) AND (campaign_action_id IS NULL) AND (runtime_target IS NULL))));
ALTER TABLE public.auto_outcome_policies ADD CONSTRAINT auto_outcome_policies_runtime_target_check CHECK ((runtime_target = ANY (ARRAY['desktop'::text, 'fly'::text, 'server'::text])));
ALTER TABLE public.aka_crm_status ADD PRIMARY KEY (id);
ALTER TABLE public.auto_account_actions ADD PRIMARY KEY (id);
ALTER TABLE public.auto_blocks ADD PRIMARY KEY (id);
ALTER TABLE public.auto_elements ADD PRIMARY KEY (id);
ALTER TABLE public.auto_error ADD PRIMARY KEY (id);
ALTER TABLE public.auto_outcome_policies ADD PRIMARY KEY (id);
ALTER TABLE public.auto_system_settings ADD PRIMARY KEY (id);
ALTER TABLE public.auto_status ADD PRIMARY KEY (id);
ALTER TABLE public.auto_campaign_actions ADD PRIMARY KEY (id);
ALTER TABLE public.auto_engine_target_runs ADD PRIMARY KEY (id);
ALTER TABLE public.auto_engine_leases ADD PRIMARY KEY (account_id, lane);
ALTER TABLE public.auto_account_action_status ADD PRIMARY KEY (id);
ALTER TABLE public.auto_error ADD CONSTRAINT auto_error_detail_status_id_fkey FOREIGN KEY (detail_status_id) REFERENCES public.auto_status(id) ON DELETE RESTRICT;
ALTER TABLE public.auto_outcome_policies ADD CONSTRAINT auto_outcome_policies_status_id_fkey FOREIGN KEY (status_id) REFERENCES public.auto_status(id) ON DELETE RESTRICT;
ALTER TABLE public.auto_outcome_policies ADD CONSTRAINT auto_outcome_policies_action_code_fkey FOREIGN KEY (action_code) REFERENCES public.auto_account_actions(code) ON DELETE RESTRICT;
ALTER TABLE public.auto_outcome_policies ADD CONSTRAINT auto_outcome_policies_campaign_action_id_fkey FOREIGN KEY (campaign_action_id) REFERENCES public.auto_campaign_actions(id) ON DELETE RESTRICT;
ALTER TABLE public.auto_outcome_policies ADD CONSTRAINT auto_outcome_policies_detail_status_id_fkey FOREIGN KEY (detail_status_id) REFERENCES public.auto_status(id) ON DELETE RESTRICT;
ALTER TABLE public.auto_outcome_policies ADD CONSTRAINT auto_outcome_policies_sub_status_id_fkey FOREIGN KEY (sub_status_id) REFERENCES public.auto_status(id) ON DELETE RESTRICT;
ALTER TABLE public.auto_outcome_policies ADD CONSTRAINT auto_outcome_policies_error_code_fkey FOREIGN KEY (error_code) REFERENCES public.auto_error(error_code) ON DELETE RESTRICT;
CREATE UNIQUE INDEX auto_outcome_policies_match_v495 ON public.auto_outcome_policies USING btree (error_code, error_class, status_id, action_code, campaign_action_id, runtime_target) NULLS NOT DISTINCT WHERE (is_active AND (NOT is_delete));
