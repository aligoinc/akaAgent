-- Đọc chỉ đọc trạng thái production làm mốc kiểm cho scripts/build-v736-sql.cjs (câu 42392, FB02 đăng nhóm về hàng đợi).
-- supabase db query --linked -f scripts/engine-v2-facebook/v736-read-live.sql -o json > <tệp>; rồi lấy rows[0].live ra fixture.
select json_build_object(
  'readAt', clock_timestamp(),
  'block', (select json_build_object('id', b.id, 'name', b.name, 'md5', md5(b.code), 'code', b.code) from public.auto_blocks b where b.id = 2871),
  'sourceBlock', (select json_build_object('id', b.id, 'name', b.name, 'md5', md5(b.code)) from public.auto_blocks b where b.id = 2624),
  'steps', (select json_agg(json_build_object('id', s.id, 'block_id', s.block_id, 'commit_level', s.commit_level, 'send_ops', s.send_ops,
      'reviewed_code_md5', s.reviewed_code_md5) order by s.id) from public.auto_engine_block_steps s where s.block_id = 2871),
  'copy', (select json_agg(to_jsonb(c)) from public.auto_engine_block_copies c where c.engine_block_id = 2871),
  'nodes', (select json_agg(json_build_object('wf', w.id, 'node', n->>'id')) from public.auto_workflows w, jsonb_array_elements(w.nodes) n
      where (n->>'blockId')::bigint = 2871),
  'elements', (select json_agg(json_build_object('id', e.id, 'name', e.name, 'xpath', e.xpath, 'xpath_md5', md5(e.xpath)) order by e.id)
      from public.auto_elements e where e.name in ('GroupPostSubmitButtonAfterClick', 'GroupPostPostingNotice', 'GroupPostFrequencyLimitNotice',
        'GroupPostFrequencyLimitError')),
  'error', (select json_build_object('id', e.id, 'error_code', e.error_code, 'public_code', e.public_code, 'error_class', e.error_class,
      'customer_title', e.customer_title, 'is_active', e.is_active, 'is_delete', e.is_delete) from public.auto_error e
      where e.error_code = 'err_group_post_frequency_limit'),
  'policies', (select json_agg(json_build_object('id', p.id, 'error_code', p.error_code, 'error_class', p.error_class, 'action_code', p.action_code,
      'campaign_action_id', p.campaign_action_id, 'runtime_target', p.runtime_target, 'detail_mode', p.detail_mode, 'target_effect', p.target_effect,
      'quota_effect', p.quota_effect, 'campaign_effect', p.campaign_effect, 'source', p.source, 'is_active', p.is_active, 'is_delete', p.is_delete)
      order by p.id) from public.auto_outcome_policies p where p.error_code = 'err_group_post_frequency_limit'),
  'statuses', (select json_object_agg(s.id::text, json_build_object('code', s.code, 'value', s.status_value)) from public.auto_status s where s.id in (21, 22)),
  'resolved', (select json_object_agg(ph, public.aka_agent_engine_resolve_policy('err_group_post_frequency_limit', 22, 'fb_post_group',
      'facebook_group_post', 'desktop', ph) - 'revisions') from unnest(array['before_send', 'in_flight', 'after_send']) ph)
) as live;
