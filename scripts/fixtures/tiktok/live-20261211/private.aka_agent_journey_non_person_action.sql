CREATE OR REPLACE FUNCTION private.aka_agent_journey_non_person_action(p_action_id text)
 RETURNS boolean
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'pg_catalog'
AS $function$
  SELECT coalesce(p_action_id, '') = ANY (ARRAY['zalo_message_group', 'zalo_join_group_link', 'facebook_group_post',
    'facebook_join_group', 'facebook_find_data_group', 'facebook_find_data_search', 'facebook_comment_seeding',
    'facebook_comment_seeding_post', 'facebook_page_post', 'facebook_timeline_post', 'facebook_newsfeed_interaction'])
$function$
