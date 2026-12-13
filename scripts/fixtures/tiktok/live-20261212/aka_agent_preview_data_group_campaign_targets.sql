CREATE OR REPLACE FUNCTION public.aka_agent_preview_data_group_campaign_targets(p_staff_id bigint, p_organization_id bigint, p_group_id bigint, p_action_id text, p_account_ids bigint[])
 RETURNS TABLE(account_id bigint, active_membership_count bigint, compatible_membership_count bigint, valid_target_count bigint, incompatible_membership_count bigint, duplicate_target_count bigint)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  v_action text := btrim(COALESCE(p_action_id, ''));
  v_requested_account_count integer;
  v_valid_account_count integer;
BEGIN
  PERFORM public.aka_agent_internal_require_staff_tenant(
    p_staff_id, p_organization_id
  );
  IF p_group_id IS NULL OR p_group_id <= 0
    OR p_account_ids IS NULL
    OR cardinality(p_account_ids) NOT BETWEEN 1 AND 100
    OR EXISTS (
      SELECT 1 FROM unnest(p_account_ids) AS requested(id)
      WHERE requested.id IS NULL OR requested.id <= 0
    )
  THEN
    RAISE EXCEPTION 'invalid_data_group_campaign_preview';
  END IF;
  IF v_action NOT IN (
    'facebook_group_post', 'facebook_join_group', 'facebook_message_uid',
    'facebook_find_data_group', 'facebook_find_data_search',
    'facebook_comment_seeding', 'facebook_comment_seeding_post',
    'zalo_message_phone', 'zalo_join_group_link', 'email_send',
    'facebook_message_friend', 'facebook_group_invite', 'facebook_page_post',
    'zalo_message_friend', 'zalo_message_group_member',
    'zalo_message_remarketing_customer', 'zalo_message_group',
    'zalo_add_group_member'
  ) THEN
    RAISE EXCEPTION 'data_group_campaign_action_incompatible';
  END IF;
  IF NOT EXISTS (
    SELECT 1
    FROM public.auto_account_contact_groups AS contact_group
    WHERE contact_group.id = p_group_id
      AND private.can_read_data_group(contact_group.id,p_staff_id,p_organization_id)
      AND contact_group.organization_id = p_organization_id
      AND contact_group.purpose = 'data_group'
      AND contact_group.is_delete = false
  ) THEN
    RAISE EXCEPTION 'data_group_not_found';
  END IF;
  IF NOT public.aka_agent_data_group_type_compatible(p_group_id, v_action) THEN
    RAISE EXCEPTION 'data_group_campaign_semantic_type_incompatible';
  END IF;

  SELECT count(DISTINCT requested.id)::integer
  INTO v_requested_account_count
  FROM unnest(p_account_ids) AS requested(id);

  SELECT count(DISTINCT account.id)::integer
  INTO v_valid_account_count
  FROM unnest(p_account_ids) AS requested(id)
  JOIN public.auto_accounts AS account
    ON account.id = requested.id
  WHERE account.staff_id = p_staff_id
    AND (
      account.organization_id IS NULL
      OR account.organization_id = p_organization_id
    )
    AND COALESCE(account.is_delete, false) = false;
  IF v_valid_account_count IS DISTINCT FROM v_requested_account_count THEN
    RAISE EXCEPTION 'data_group_campaign_account_not_found';
  END IF;

  RETURN QUERY
  WITH requested_accounts AS (
    SELECT DISTINCT requested.id AS account_id
    FROM unnest(p_account_ids) AS requested(id)
  ), active_members AS (
    SELECT member.id AS membership_id
    FROM public.auto_account_contact_group_members AS member
    WHERE member.group_id = p_group_id
      AND member.is_delete = false
  ), routed AS (
    SELECT
      requested.account_id,
      member.membership_id,
      public.aka_agent_internal_preview_data_group_target_key(
        p_staff_id,
        p_organization_id,
        p_group_id,
        member.membership_id,
        v_action,
        requested.account_id
      ) AS target_key
    FROM requested_accounts AS requested
    LEFT JOIN active_members AS member ON true
  ), counts AS (
    SELECT
      routed.account_id,
      count(routed.membership_id)::bigint AS active_count,
      count(routed.membership_id) FILTER (
        WHERE routed.target_key IS NOT NULL
      )::bigint AS compatible_count,
      count(DISTINCT routed.target_key)::bigint AS target_count
    FROM routed
    GROUP BY routed.account_id
  )
  SELECT
    counts.account_id,
    counts.active_count,
    counts.compatible_count,
    counts.target_count,
    counts.active_count - counts.compatible_count,
    counts.compatible_count - counts.target_count
  FROM counts
  ORDER BY counts.account_id;
END;
$function$
