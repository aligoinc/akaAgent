CREATE OR REPLACE FUNCTION private.aka_agent_journey_facebook_group_row(p_enrollment_id bigint, p_type_code text, p_type_id bigint)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
  DECLARE
    e public.auto_journey_enrollments%ROWTYPE;
    v_action text;
    v_uid text;
    v_account bigint;
    v_name text;
    v_input_type bigint;
    v_contact_type text;
  BEGIN
    SELECT * INTO e FROM public.auto_journey_enrollments WHERE id = p_enrollment_id;
    IF NOT FOUND THEN
      RETURN jsonb_build_object('reason', 'invalid');
    END IF;
    v_contact_type := CASE p_type_code
      WHEN 'facebook_person' THEN 'person'
      WHEN 'facebook_group' THEN 'group'
      WHEN 'facebook_page' THEN 'page'
      WHEN 'facebook_post_url' THEN 'campaign_input'
      WHEN 'facebook_page_inbox_customer' THEN 'page_inbox_customer'
    END;
    IF v_contact_type IS NULL THEN
      RETURN jsonb_build_object('reason', 'group_type');
    END IF;
    -- Chỉ khách vào từ kết quả của chiến dịch Facebook (nhóm data Facebook không nhận khách Zalo / SMS).
    IF e.source_kind IS DISTINCT FROM 'campaign_result' OR e.source_campaign_id IS NULL THEN
      RETURN jsonb_build_object('reason', 'group_type');
    END IF;
    SELECT c.action_id INTO v_action FROM public.auto_campaigns c
    WHERE c.id = e.source_campaign_id AND c.staff_id = e.staff_id AND c.organization_id = e.organization_id;
    IF v_action IS NULL OR v_action NOT LIKE 'facebook\_%' THEN
      RETURN jsonb_build_object('reason', 'group_type');
    END IF;
    v_uid := nullif(btrim(coalesce(e.contact ->> 'uid', '')), '');
    v_account := private.aka_agent_journey_bigint(e.contact -> 'accountId');
    v_name := nullif(btrim(coalesce(e.contact ->> 'name', '')), '');
    IF e.source_ref IS NOT NULL THEN
      SELECT coalesce(v_uid, nullif(btrim(coalesce(i.uid, '')), '')), coalesce(v_account, d.account_id),
        i.data_type_category_item_id, coalesce(v_name, nullif(btrim(coalesce(i.name, '')), ''))
      INTO v_uid, v_account, v_input_type, v_name
      FROM public.auto_campaign_details d LEFT JOIN public.auto_campaign_input_data i ON i.id = d.input_data_id
      WHERE d.id = e.source_ref AND d.campaign_id = e.source_campaign_id;
    END IF;
    IF v_uid IS NULL THEN
      RETURN jsonb_build_object('reason', 'no_target');
    END IF;
    -- Comment seeding trộn group / page / trang cá nhân: dòng người nhận đã có loại khác loại nhóm thì không nạp.
    IF v_input_type IS NOT NULL AND p_type_id IS NOT NULL AND v_input_type <> p_type_id THEN
      RETURN jsonb_build_object('reason', 'group_type');
    END IF;
    -- Tài khoản không còn của nhân viên: nạp không kèm tài khoản (hàm nạp sẽ coi dòng có tài khoản lạ là không hợp lệ).
    IF v_account IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.auto_accounts a
        WHERE a.id = v_account AND a.staff_id = e.staff_id AND (a.organization_id IS NULL OR a.organization_id = e.organization_id)) THEN
      v_account := NULL;
    END IF;
    RETURN jsonb_build_object('row', jsonb_strip_nulls(jsonb_build_object(
      'contact_type', v_contact_type, 'flatform_type', 'facebook', 'uid', v_uid,
      'url', CASE WHEN v_uid ~* '^https?://' THEN v_uid END,
      'name', coalesce(v_name, v_uid), 'source_account_id', v_account,
      'phone', e.contact ->> 'phone', 'email', e.contact ->> 'email',
      'info1', e.contact ->> 'info1', 'info2', e.contact ->> 'info2', 'info3', e.contact ->> 'info3',
      'info4', e.contact ->> 'info4', 'info5', e.contact ->> 'info5')));
  END
  $function$
