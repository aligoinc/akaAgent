CREATE OR REPLACE FUNCTION public.aka_agent_internal_route_data_group_member_v186_internal(p_source_id bigint, p_membership_id bigint, p_batch_id bigint, p_group_revision bigint)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_source public.auto_campaign_data_group_sources%ROWTYPE;
  v_campaign public.auto_campaigns%ROWTYPE;
  v_member public.auto_account_contact_group_members%ROWTYPE;
  v_contact public.auto_account_contacts%ROWTYPE;
  v_account public.auto_accounts%ROWTYPE;
  v_action text;
  v_platform text;
  v_contact_type text;
  v_name text;
  v_uid text;
  v_url text;
  v_phone text;
  v_email text;
  v_input_uid text;
  v_input_phone text;
  v_input_email text;
  v_target_value text;
  v_identity_value text;
  v_uid_identity text;
  v_url_identity text;
  v_allow_alias_resolution boolean := false;
  v_target_kind text;
  v_scope text;
  v_candidate_key text;
  v_canonical_key text;
  v_aliases text[] := '{}'::text[];
  v_mapped_keys text[] := '{}'::text[];
  v_payload jsonb;
  v_input_id bigint;
  v_inserted boolean := false;
  v_info1 text;
  v_info2 text;
  v_info3 text;
  v_info4 text;
  v_info5 text;
  v_phone_carrier text;
BEGIN
  SELECT * INTO v_source
  FROM public.auto_campaign_data_group_sources AS source
  WHERE source.id = p_source_id;
  IF NOT FOUND OR v_source.status NOT IN ('baselining', 'active') THEN
    RETURN jsonb_build_object('status', 'no_intake', 'reason', 'source_stopped');
  END IF;

  SELECT * INTO v_campaign
  FROM public.auto_campaigns AS campaign
  WHERE campaign.id = v_source.campaign_id
  FOR UPDATE;
  IF FOUND AND v_campaign.data_target_source_mode = 'data_group'
    AND (
      COALESCE(v_campaign.is_delete, false)
      OR (v_campaign.schedule_end_date IS NOT NULL AND v_campaign.schedule_end_date <= now())
    )
  THEN
    EXECUTE 'SELECT public.aka_agent_finalize_data_group_campaign($1, $2, $3, $4)'
    USING v_source.staff_id, v_source.organization_id, v_campaign.id,
      CASE WHEN COALESCE(v_campaign.is_delete, false)
        THEN 'Chiến dịch đã bị xoá' ELSE 'Chiến dịch đã hết hạn' END;
    RETURN jsonb_build_object('status', 'no_intake', 'reason', 'campaign_hard_ended');
  END IF;
  IF NOT FOUND
    OR v_campaign.staff_id IS DISTINCT FROM v_source.staff_id
    OR v_campaign.organization_id IS DISTINCT FROM v_source.organization_id
    OR COALESCE(v_campaign.is_delete, false)
    OR v_campaign.data_target_source_mode <> 'data_group'
    OR v_campaign.data_group_id IS DISTINCT FROM v_source.group_id
    OR v_campaign.status NOT IN ('chờ xử lý', 'tạm dừng', 'đang chạy')
    OR (v_campaign.schedule_end_date IS NOT NULL AND v_campaign.schedule_end_date <= now())
  THEN
    RETURN jsonb_build_object('status', 'no_intake', 'reason', 'campaign_terminal');
  END IF;

  SELECT * INTO v_member
  FROM public.auto_account_contact_group_members AS member
  WHERE member.id = p_membership_id
    AND member.group_id = v_source.group_id
    AND member.is_delete = false;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('status', 'no_intake', 'reason', 'membership_inactive');
  END IF;

  SELECT * INTO v_contact
  FROM public.auto_account_contacts AS contact
  WHERE contact.id = v_member.contact_id
    AND private.shared_data_member_owner(v_source.group_id,contact.staff_id,v_source.staff_id,v_source.organization_id)
    AND contact.organization_id = v_source.organization_id
    AND COALESCE(contact.is_delete, false) = false;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('status', 'incompatible', 'reason', 'contact_inactive');
  END IF;

  SELECT * INTO v_account
  FROM public.auto_accounts AS account
  WHERE account.id = v_campaign.account_id
    AND account.staff_id = v_source.staff_id
    AND (account.organization_id IS NULL OR account.organization_id = v_source.organization_id)
    AND COALESCE(account.is_delete, false) = false;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('status', 'no_intake', 'reason', 'campaign_account_inactive');
  END IF;

  v_action := btrim(COALESCE(v_campaign.action_id, ''));
  v_platform := lower(btrim(COALESCE(v_contact.flatform_type, '')));
  v_contact_type := lower(btrim(COALESCE(v_contact.contact_type, '')));
  v_name := NULLIF(btrim(COALESCE(v_contact.name, '')), '');
  v_uid := NULLIF(btrim(COALESCE(v_contact.uid, '')), '');
  v_url := NULLIF(btrim(COALESCE(v_contact.url, '')), '');
  v_phone := public.aka_agent_internal_normalize_phone(COALESCE(
    NULLIF(v_contact.phone, ''), NULLIF(v_contact.extra_data ->> 'phone', ''),
    CASE WHEN v_contact_type = 'phone' THEN v_contact.uid ELSE NULL END, ''
  ));
  v_phone := NULLIF(v_phone, '');
  v_email := NULLIF(lower(btrim(COALESCE(
    NULLIF(v_contact.email, ''), NULLIF(v_contact.extra_data ->> 'email', ''),
    CASE WHEN v_contact_type = 'email' THEN v_contact.uid ELSE NULL END, ''
  ))), '');
  IF v_email IS NOT NULL AND (v_email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'
      OR length(v_email) > 254) THEN
    v_email := NULL;
  END IF;
  v_info1 := NULLIF(v_contact.extra_data ->> 'info1', '');
  v_info2 := NULLIF(v_contact.extra_data ->> 'info2', '');
  v_info3 := NULLIF(v_contact.extra_data ->> 'info3', '');
  v_info4 := NULLIF(v_contact.extra_data ->> 'info4', '');
  v_info5 := NULLIF(v_contact.extra_data ->> 'info5', '');
  v_phone_carrier := COALESCE(
    NULLIF(v_contact.extra_data ->> 'phoneCarrier', ''),
    NULLIF(v_contact.extra_data ->> 'phone_carrier', '')
  );

  -- Portable Facebook routes.
  IF v_action IN ('facebook_group_post', 'facebook_join_group', 'facebook_find_data_group') THEN
    -- v227: Facebook routes use semantic type plus UID/URL only.
    v_target_value := COALESCE(v_url, v_uid);
    v_target_kind := 'facebook_group';
    v_scope := 'portable';
    v_input_uid := v_target_value;
  ELSIF v_action = 'facebook_message_uid' THEN
    v_target_value := COALESCE(v_url, v_uid);
    v_target_kind := 'facebook_person';
    v_scope := 'portable';
    v_input_uid := v_target_value;
  ELSIF v_action = 'facebook_find_data_search' THEN
    v_target_value := v_uid;
    v_target_kind := 'facebook_search';
    v_scope := 'portable';
    v_input_uid := v_target_value;
  ELSIF v_action IN ('facebook_comment_seeding', 'facebook_comment_seeding_post') THEN
    v_target_value := COALESCE(v_url, v_uid);
    v_target_kind := CASE WHEN v_action = 'facebook_comment_seeding_post'
      THEN 'facebook_post' ELSE 'facebook_comment_target' END;
    v_scope := 'portable';
    v_input_uid := v_target_value;
  ELSIF v_action = 'zalo_message_phone' THEN
    IF v_phone IS NULL THEN
      RETURN jsonb_build_object('status', 'incompatible', 'reason', 'valid_phone_required');
    END IF;
    v_target_value := v_phone;
    v_target_kind := 'phone';
    v_scope := 'portable';
    v_input_phone := v_target_value;
  ELSIF v_action = 'zalo_join_group_link' THEN
    IF v_platform <> 'zalo' OR v_contact_type <> 'group' THEN
      RETURN jsonb_build_object('status', 'incompatible', 'reason', 'zalo_group_required');
    END IF;
    v_target_value := COALESCE(v_url, v_uid);
    v_target_kind := 'zalo_group_link';
    v_scope := 'portable';
    v_input_uid := v_target_value;
  ELSIF v_action = 'email_send' THEN
    IF v_email IS NULL THEN
      RETURN jsonb_build_object('status', 'incompatible', 'reason', 'valid_email_required');
    END IF;
    v_target_value := v_email;
    v_target_kind := 'email';
    v_scope := 'portable';
    v_input_email := v_target_value;

  -- Account-bound routes.
  ELSIF v_action IN ('facebook_message_friend', 'facebook_group_invite') THEN
    -- v226: Facebook UID/URL targets are portable across source accounts.
    -- is_friend and contact.account_id are scan metadata only.
    v_target_value := COALESCE(v_url, v_uid);
    v_target_kind := 'facebook_person';
    -- Retain the legacy per-campaign key namespace so existing active inputs
    -- are not duplicated when this migration is applied mid-campaign.
    v_scope := 'bound:' || v_campaign.account_id::text;
    v_input_uid := v_target_value;
  ELSIF v_action = 'facebook_page_post' THEN
    -- v226: Page ID/URL validity is sufficient; source account is not binding.
    v_target_value := COALESCE(v_uid, v_url);
    v_target_kind := 'facebook_page';
    v_scope := 'bound:' || v_campaign.account_id::text;
    v_input_uid := v_target_value;
  ELSIF v_action IN (
    'zalo_message_friend', 'zalo_message_group_member',
    'zalo_message_remarketing_customer'
  ) THEN
    IF v_platform <> 'zalo' OR v_contact_type <> 'person'
      OR v_contact.account_id IS DISTINCT FROM v_campaign.account_id THEN
      RETURN jsonb_build_object('status', 'incompatible', 'reason', 'bound_zalo_person_required');
    END IF;
    IF v_action = 'zalo_message_friend' AND v_contact.is_friend IS DISTINCT FROM true THEN
      RETURN jsonb_build_object('status', 'incompatible', 'reason', 'bound_zalo_friend_required');
    END IF;
    v_target_value := v_uid;
    v_target_kind := 'zalo_person';
    v_scope := 'bound:' || v_campaign.account_id::text;
    v_input_uid := v_target_value;
  ELSIF v_action = 'zalo_message_group' THEN
    IF v_platform <> 'zalo' OR v_contact_type <> 'group'
      OR v_contact.account_id IS DISTINCT FROM v_campaign.account_id
      OR v_contact.is_joined IS DISTINCT FROM true THEN
      RETURN jsonb_build_object('status', 'incompatible', 'reason', 'bound_joined_zalo_group_required');
    END IF;
    v_target_value := v_uid;
    v_target_kind := 'zalo_group';
    v_scope := 'bound:' || v_campaign.account_id::text;
    v_input_uid := v_target_value;

  -- Hybrid: a valid phone is portable and must force uid=''; UID-only remains
  -- account-bound so one account's Zalo identity is never used by another.
  ELSIF v_action = 'zalo_add_group_member' THEN
    IF v_phone IS NOT NULL THEN
      v_target_value := v_phone;
      v_target_kind := 'phone';
      v_scope := 'portable';
      v_input_phone := v_phone;
      v_input_uid := '';
    ELSIF v_platform = 'zalo' AND v_contact_type = 'person'
      AND v_uid IS NOT NULL
      AND v_contact.account_id IS NOT DISTINCT FROM v_campaign.account_id THEN
      v_target_value := v_uid;
      v_target_kind := 'zalo_person';
      v_scope := 'bound:' || v_campaign.account_id::text;
      v_input_uid := v_uid;
    ELSE
      RETURN jsonb_build_object('status', 'incompatible', 'reason', 'hybrid_target_not_routable');
    END IF;
  ELSE
    -- Includes SMS, voice, Zalo realtime, cancel-request and every future action
    -- until its delivery contract is explicitly added here.
    RETURN jsonb_build_object('status', 'incompatible', 'reason', 'unsupported_action');
  END IF;

  IF NULLIF(v_target_value, '') IS NULL THEN
    RETURN jsonb_build_object('status', 'incompatible', 'reason', 'target_value_missing');
  END IF;

  -- Canonicalization is action-aware.  Phone/email routes intentionally carry
  -- no unrelated UID/URL aliases; doing so could merge two different people
  -- merely because an imported row happened to contain extra columns.
  IF v_target_kind LIKE 'facebook_%' THEN
    v_uid_identity := CASE WHEN v_uid IS NULL THEN NULL
      ELSE NULLIF(public.aka_agent_internal_normalize_facebook_identity(v_uid), '') END;
    v_url_identity := CASE WHEN v_url IS NULL THEN NULL
      ELSE NULLIF(public.aka_agent_internal_normalize_facebook_identity(v_url), '') END;
    v_identity_value := COALESCE(
      v_uid_identity,
      v_url_identity,
      NULLIF(public.aka_agent_internal_normalize_facebook_identity(v_target_value), '')
    );
    -- UID and URL stored on the same Facebook contact are explicit aliases for
    -- that row. Canonical identity prefers UID while input.uid keeps the raw
    -- URL/value required by the runtime.
    v_allow_alias_resolution := true;
  ELSIF v_target_kind = 'email' THEN
    v_identity_value := lower(v_target_value);
  ELSE
    v_identity_value := v_target_value;
  END IF;
  IF NULLIF(v_identity_value, '') IS NULL THEN
    RETURN jsonb_build_object('status', 'incompatible', 'reason', 'canonical_identity_missing');
  END IF;
  v_candidate_key := v_scope || ':' || v_target_kind || ':' || v_identity_value;
  v_aliases := array_append(v_aliases, v_candidate_key);
  IF v_target_kind LIKE 'facebook_%' AND v_uid_identity IS NOT NULL THEN
    v_aliases := array_append(
      v_aliases, v_scope || ':' || v_target_kind || ':' || v_uid_identity
    );
  END IF;
  IF v_target_kind LIKE 'facebook_%' AND v_url_identity IS NOT NULL THEN
    v_aliases := array_append(
      v_aliases, v_scope || ':' || v_target_kind || ':' || v_url_identity
    );
  END IF;
  SELECT COALESCE(array_agg(DISTINCT alias.canonical_target_key), '{}'::text[])
  INTO v_mapped_keys
  FROM public.auto_campaign_input_target_aliases AS alias
  WHERE alias.campaign_id = v_campaign.id AND alias.alias_key = ANY(v_aliases);

  IF cardinality(v_mapped_keys) > 1
    OR (
      cardinality(v_mapped_keys) = 1
      AND NOT v_allow_alias_resolution
      AND v_mapped_keys[1] IS DISTINCT FROM v_candidate_key
    )
  THEN
    UPDATE public.auto_campaign_input_target_aliases AS alias
    SET conflict_count = alias.conflict_count + 1,
        last_conflict_at = now(),
        last_conflict_payload = jsonb_build_object(
          'membershipId', v_member.id,
          'candidateCanonicalKey', v_candidate_key,
          'mappedCanonicalKeys', to_jsonb(v_mapped_keys),
          'aliases', to_jsonb(v_aliases)
        ),
        updated_at = now()
    WHERE alias.campaign_id = v_campaign.id AND alias.alias_key = ANY(v_aliases);
    RETURN jsonb_build_object(
      'status', 'conflict', 'reason', 'canonical_alias_conflict',
      'aliases', to_jsonb(v_aliases), 'canonicalKeys', to_jsonb(v_mapped_keys)
    );
  END IF;
  -- One established Facebook alias may resolve a UID-only or URL-only row.
  -- All other actions require exact candidate agreement.
  v_canonical_key := CASE
    WHEN v_allow_alias_resolution AND cardinality(v_mapped_keys) = 1
      THEN v_mapped_keys[1]
    ELSE v_candidate_key
  END;

  v_payload := jsonb_strip_nulls(jsonb_build_object(
    'name', COALESCE(v_name, v_target_value),
    'phone', v_input_phone,
    'phone_carrier', v_phone_carrier,
    'uid', v_input_uid,
    'email', v_input_email,
    'info1', v_info1, 'info2', v_info2, 'info3', v_info3,
    'info4', v_info4, 'info5', v_info5,
    'contact_id', v_contact.id,
    'membership_id', v_member.id,
    'source_account_id', v_contact.account_id,
    'contact_type', v_contact.contact_type,
    'flatform_type', v_contact.flatform_type,
    'canonical_target_key', v_canonical_key
  ));

  INSERT INTO public.auto_campaign_input_data (
    campaign_id, input_id, name, phone, phone_carrier, uid, email,
    info1, info2, info3, info4, info5, status, schedule, is_delete,
    canonical_target_key, created_at
  ) VALUES (
    v_campaign.id, NULL, COALESCE(v_name, v_target_value),
    v_input_phone, v_phone_carrier, v_input_uid, v_input_email,
    v_info1, v_info2, v_info3, v_info4, v_info5,
    'chờ xử lý', COALESCE(v_campaign.schedule, now()), false,
    v_canonical_key, now()
  )
  ON CONFLICT (campaign_id, canonical_target_key)
    WHERE canonical_target_key IS NOT NULL AND COALESCE(is_delete, false) = false
  DO NOTHING
  RETURNING id INTO v_input_id;

  IF v_input_id IS NULL THEN
    SELECT input_data.id INTO v_input_id
    FROM public.auto_campaign_input_data AS input_data
    WHERE input_data.campaign_id = v_campaign.id
      AND input_data.canonical_target_key = v_canonical_key
      AND COALESCE(input_data.is_delete, false) = false
    FOR UPDATE;
  ELSE
    v_inserted := true;
  END IF;

  INSERT INTO public.auto_campaign_input_target_aliases (
    campaign_id, alias_key, canonical_target_key, input_data_id
  )
  SELECT v_campaign.id, candidate.alias_key, v_canonical_key, v_input_id
  FROM (SELECT DISTINCT unnest(v_aliases) AS alias_key) AS candidate
  ON CONFLICT (campaign_id, alias_key) DO UPDATE
  SET input_data_id = EXCLUDED.input_data_id,
      updated_at = now()
  WHERE auto_campaign_input_target_aliases.canonical_target_key = EXCLUDED.canonical_target_key;

  INSERT INTO public.auto_campaign_input_origins (
    input_data_id, source_id, group_id, membership_id, batch_id,
    group_revision, canonical_target_key, payload_snapshot
  ) VALUES (
    v_input_id, v_source.id, v_source.group_id, v_member.id, p_batch_id,
    p_group_revision, v_canonical_key, v_payload
  ) ON CONFLICT DO NOTHING;

  UPDATE public.auto_campaign_data_group_sources
  SET last_ingest_at = now(), updated_at = now()
  WHERE id = v_source.id;

  UPDATE public.auto_campaigns
  SET note = NULL, updated_at = now()
  WHERE id = v_campaign.id
    AND note IN ('Chờ data phù hợp', 'Chờ data mới');

  RETURN jsonb_build_object(
    'status', CASE WHEN v_inserted THEN 'inserted' ELSE 'existing' END,
    'inputDataId', v_input_id,
    'canonicalTargetKey', v_canonical_key
  );
END;
$function$
