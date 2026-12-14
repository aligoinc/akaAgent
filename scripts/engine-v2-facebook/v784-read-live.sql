-- V784: đọc phần production mà bộ sinh scripts/build-v784-sql.cjs kiểm trước / sau (chỉ đọc).
select json_build_object(
  'read_at', now(),
  'policy', (select to_jsonb(p) - 'updated_at' - 'created_at' from public.auto_outcome_policies p where p.id = 596),
  'resolved', (select json_object_agg(ph || '|' || coalesce(st::text, 'null'),
      public.aka_agent_engine_resolve_policy('err_group_post_frequency_limit', st, 'fb_post_group', 'facebook_group_post', 'desktop', ph) - 'revisions')
    from unnest(array['before_send', 'in_flight', 'after_send']) ph cross join unnest(array[null, 21, 22]::bigint[]) st),
  'other_rows', (select json_agg(json_build_object('id', p.id, 'action', p.action_code, 'class', p.error_class, 'active', p.is_active) order by p.id)
    from public.auto_outcome_policies p where p.error_code = 'err_group_post_frequency_limit'),
  'hold_threshold_rows', (select json_agg(json_build_object('id', p.id, 'code', p.error_code, 'action', p.action_code, 'hold', p.campaign_hold_minutes, 'thr', p.streak_threshold) order by p.id)
    from public.auto_outcome_policies p where p.is_active and not p.is_delete and p.campaign_effect = 'hold' and p.streak_threshold is not null),
  'report_md5', md5(pg_get_functiondef('public.aka_agent_engine_report_v1(bigint,uuid,jsonb,boolean,boolean)'::regprocedure)),
  'report_has_rest', strpos(pg_get_functiondef('public.aka_agent_engine_report_v1(bigint,uuid,jsonb,boolean,boolean)'::regprocedure),
    'IF v_run_open AND v_thr_effect = ''hold'' AND coalesce(v_thr_hold, 0) > 0 AND v_thr_action IS NOT NULL AND v_streak = ''increment''') > 0,
  'wait_md5', md5(pg_get_functiondef('public.aka_agent_engine_wait_note(text, timestamp with time zone)'::regprocedure)),
  'wait_note_sample', public.aka_agent_engine_wait_note('err_group_post_frequency_limit', '2026-12-14 14:20:00+00'),
  'error', (select json_build_object('id', e.id, 'public_code', e.public_code, 'customer_title', e.customer_title) from public.auto_error e where e.error_code = 'err_group_post_frequency_limit'),
  'lint', (select count(*) from public.aka_agent_engine_policy_lint),
  'ledger_tail', (select json_agg(name order by name desc) from (select name from supabase_migrations.schema_migrations where name like 'migration_v7%' order by name desc limit 4) m)
);
