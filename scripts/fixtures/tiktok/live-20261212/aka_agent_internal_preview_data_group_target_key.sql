CREATE OR REPLACE FUNCTION public.aka_agent_internal_preview_data_group_target_key(p_staff_id bigint, p_organization_id bigint, p_group_id bigint, p_membership_id bigint, p_action_id text, p_account_id bigint)
 RETURNS text
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  v_contact public.auto_account_contacts%ROWTYPE;
  v_action text := btrim(COALESCE(p_action_id, ''));
  v_platform text;
  v_contact_type text;
  v_uid text;
  v_url text;
  v_phone text;
  v_email text;
  v_target_value text;
  v_identity_value text;
  v_target_kind text;
  v_scope text;
BEGIN
  IF NOT (
    -- v228: preview applies the same valid-phone-only route as materialization.
    v_action IN ('zalo_message_phone', 'zalo_add_group_member')
    AND public.aka_agent_data_group_membership_has_valid_phone(
      p_membership_id, p_group_id
    )
  ) AND NOT public.aka_agent_data_group_membership_semantic_compatible(
    p_membership_id, v_action, p_group_id
  ) THEN
    RETURN NULL;
  END IF;

  SELECT contact.*
  INTO v_contact
  FROM public.auto_account_contact_group_members AS member
  JOIN public.auto_account_contacts AS contact
    ON contact.id = member.contact_id
  WHERE member.id = p_membership_id
    AND member.group_id = p_group_id
    AND member.is_delete = false
    AND private.shared_data_member_owner(p_group_id,contact.staff_id,p_staff_id,p_organization_id)
    AND contact.organization_id = p_organization_id
    AND COALESCE(contact.is_delete, false) = false;
  IF NOT FOUND THEN
    RETURN NULL;
  END IF;

  v_platform := lower(btrim(COALESCE(v_contact.flatform_type, '')));
  v_contact_type := lower(btrim(COALESCE(v_contact.contact_type, '')));
  v_uid := NULLIF(btrim(COALESCE(v_contact.uid, '')), '');
  v_url := NULLIF(btrim(COALESCE(v_contact.url, '')), '');
  v_phone := NULLIF(public.aka_agent_internal_normalize_phone(COALESCE(
    NULLIF(v_contact.phone, ''),
    NULLIF(v_contact.extra_data ->> 'phone', ''),
    CASE WHEN v_contact_type = 'phone' THEN v_contact.uid ELSE NULL END,
    ''
  )), '');
  v_email := NULLIF(lower(btrim(COALESCE(
    NULLIF(v_contact.email, ''),
    NULLIF(v_contact.extra_data ->> 'email', ''),
    CASE WHEN v_contact_type = 'email' THEN v_contact.uid ELSE NULL END,
    ''
  ))), '');
  IF v_email IS NOT NULL AND (
    v_email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'
    OR length(v_email) > 254
  ) THEN
    v_email := NULL;
  END IF;

  IF v_action IN (
    'facebook_group_post', 'facebook_join_group',
    'facebook_find_data_group'
  ) THEN
    -- v227: preview Facebook routes use semantic type plus UID/URL only.
    v_target_value := COALESCE(v_url, v_uid);
    v_target_kind := 'facebook_group';
    v_scope := 'portable';
  ELSIF v_action = 'facebook_message_uid' THEN
    v_target_value := COALESCE(v_url, v_uid);
    v_target_kind := 'facebook_person';
    v_scope := 'portable';
  ELSIF v_action = 'facebook_find_data_search' THEN
    v_target_value := v_uid;
    v_target_kind := 'facebook_search';
    v_scope := 'portable';
  ELSIF v_action IN (
    'facebook_comment_seeding', 'facebook_comment_seeding_post'
  ) THEN
    v_target_value := COALESCE(v_url, v_uid);
    v_target_kind := CASE
      WHEN v_action = 'facebook_comment_seeding_post' THEN 'facebook_post'
      ELSE 'facebook_comment_target'
    END;
    v_scope := 'portable';
  ELSIF v_action = 'zalo_message_phone' THEN
    IF v_phone IS NULL THEN
      RETURN NULL;
    END IF;
    v_target_value := v_phone;
    v_target_kind := 'phone';
    v_scope := 'portable';
  ELSIF v_action = 'zalo_join_group_link' THEN
    IF v_platform <> 'zalo' OR v_contact_type <> 'group' THEN
      RETURN NULL;
    END IF;
    v_target_value := COALESCE(v_url, v_uid);
    v_target_kind := 'zalo_group_link';
    v_scope := 'portable';
  ELSIF v_action = 'email_send' THEN
    IF v_email IS NULL THEN
      RETURN NULL;
    END IF;
    v_target_value := v_email;
    v_target_kind := 'email';
    v_scope := 'portable';
  ELSIF v_action IN ('facebook_message_friend', 'facebook_group_invite') THEN
    -- v226: preview follows the portable Facebook UID/URL route.
    v_target_value := COALESCE(v_url, v_uid);
    v_target_kind := 'facebook_person';
    v_scope := 'bound:' || p_account_id::text;
  ELSIF v_action = 'facebook_page_post' THEN
    v_target_value := COALESCE(v_uid, v_url);
    v_target_kind := 'facebook_page';
    v_scope := 'bound:' || p_account_id::text;
  ELSIF v_action IN (
    'zalo_message_friend', 'zalo_message_group_member',
    'zalo_message_remarketing_customer'
  ) THEN
    IF v_platform <> 'zalo'
      OR v_contact_type <> 'person'
      OR v_contact.account_id IS DISTINCT FROM p_account_id
      OR v_uid IS NULL
      OR (
        v_action = 'zalo_message_friend'
        AND v_contact.is_friend IS DISTINCT FROM true
      )
    THEN
      RETURN NULL;
    END IF;
    v_target_value := v_uid;
    v_target_kind := 'zalo_person';
    v_scope := 'bound:' || p_account_id::text;
  ELSIF v_action = 'zalo_message_group' THEN
    IF v_platform <> 'zalo'
      OR v_contact_type <> 'group'
      OR v_contact.account_id IS DISTINCT FROM p_account_id
      OR v_contact.is_joined IS DISTINCT FROM true
    THEN
      RETURN NULL;
    END IF;
    v_target_value := v_uid;
    v_target_kind := 'zalo_group';
    v_scope := 'bound:' || p_account_id::text;
  ELSIF v_action = 'zalo_add_group_member' THEN
    IF v_phone IS NOT NULL THEN
      v_target_value := v_phone;
      v_target_kind := 'phone';
      v_scope := 'portable';
    ELSIF v_platform = 'zalo'
      AND v_contact_type = 'person'
      AND v_uid IS NOT NULL
      AND v_contact.account_id IS NOT DISTINCT FROM p_account_id
    THEN
      v_target_value := v_uid;
      v_target_kind := 'zalo_person';
      v_scope := 'bound:' || p_account_id::text;
    ELSE
      RETURN NULL;
    END IF;
  ELSE
    RETURN NULL;
  END IF;

  IF NULLIF(v_target_value, '') IS NULL THEN
    RETURN NULL;
  END IF;

  IF v_target_kind LIKE 'facebook_%' THEN
    v_identity_value := COALESCE(
      NULLIF(public.aka_agent_internal_normalize_facebook_identity(v_uid), ''),
      NULLIF(public.aka_agent_internal_normalize_facebook_identity(v_url), ''),
      NULLIF(
        public.aka_agent_internal_normalize_facebook_identity(v_target_value),
        ''
      )
    );
  ELSIF v_target_kind = 'email' THEN
    v_identity_value := lower(v_target_value);
  ELSE
    v_identity_value := v_target_value;
  END IF;
  IF NULLIF(v_identity_value, '') IS NULL THEN
    RETURN NULL;
  END IF;

  RETURN v_scope || ':' || v_target_kind || ':' || v_identity_value;
END;
$function$
