CREATE OR REPLACE FUNCTION private.aka_agent_journey_engine_group_adds(p_payload jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  v_token uuid := private.aka_agent_journey_engine_lease(p_payload);
  v_op jsonb;
  v_eid bigint;
  v_step text;
  v_group bigint;
  e public.auto_journey_enrollments%ROWTYPE;
  g record;
  v_uid text;
  v_phone text;
  v_account bigint;
  v_row jsonb;
  v_reason text;
  v_fb jsonb;
  v_out jsonb := '[]'::jsonb;
BEGIN
  IF jsonb_typeof(p_payload -> 'ops') IS DISTINCT FROM 'array' OR jsonb_array_length(p_payload -> 'ops') > 50 THEN
    RAISE EXCEPTION 'journey_invalid_payload';
  END IF;
  FOR v_op IN SELECT x.value FROM jsonb_array_elements(p_payload -> 'ops') x LOOP
    v_eid := CASE WHEN jsonb_typeof(v_op) = 'object' THEN private.aka_agent_journey_bigint(v_op -> 'enrollmentId') END;
    v_step := left(coalesce(CASE WHEN jsonb_typeof(v_op) = 'object' THEN v_op ->> 'stepId' END, ''), 100);
    v_group := CASE WHEN jsonb_typeof(v_op) = 'object' THEN private.aka_agent_journey_bigint(v_op -> 'groupId') END;
    v_reason := NULL;
    v_row := NULL;
    IF v_eid IS NULL OR v_step = '' OR v_group IS NULL THEN
      v_out := v_out || jsonb_build_object('enrollmentId', v_eid, 'stepId', v_step, 'groupId', v_group, 'ok', false, 'reason', 'invalid');
      CONTINUE;
    END IF;
    SELECT * INTO e FROM public.auto_journey_enrollments WHERE id = v_eid AND lease_token = v_token AND status = 'active';
    IF NOT FOUND THEN
      v_out := v_out || jsonb_build_object('enrollmentId', v_eid, 'stepId', v_step, 'groupId', v_group, 'ok', false, 'reason', 'lease_lost');
      CONTINUE;
    END IF;
    SELECT gr.id, gr.bound_zalo_account_id, gr.data_type_category_item_id AS type_id, ci.code AS type_code INTO g
    FROM public.auto_account_contact_groups gr
    LEFT JOIN public.category_item ci ON ci.id = gr.data_type_category_item_id
    WHERE gr.id = v_group AND gr.staff_id = e.staff_id AND gr.organization_id = e.organization_id
      AND gr.purpose = 'data_group' AND gr.is_delete = false;
    IF NOT FOUND THEN
      v_reason := 'group_missing';
    ELSIF g.type_code IN ('facebook_person', 'facebook_group', 'facebook_page', 'facebook_post_url', 'facebook_page_inbox_customer') THEN
      -- Nhóm data loại Facebook: khách vào từ kết quả chiến dịch Facebook, kể cả group / page / bài viết.
      v_fb := private.aka_agent_journey_facebook_group_row(e.id, g.type_code, g.type_id);
      v_reason := v_fb ->> 'reason';
      v_row := v_fb -> 'row';
    ELSIF e.contact ->> 'targetKind' = 'group' THEN
      v_reason := 'not_person';
    ELSIF g.type_code = 'zalo_person' THEN
      v_account := private.aka_agent_journey_bigint(e.contact -> 'accountId');
      v_uid := nullif(btrim(coalesce(e.contact ->> 'uid', '')), '');
      -- UID chưa có lúc nhận khách (chiến dịch theo SĐT ghi UID sau bước tìm SĐT): đọc lại dòng người nhận của kết quả.
      IF v_uid IS NULL AND e.source_kind = 'campaign_result' AND e.source_ref IS NOT NULL THEN
        SELECT nullif(btrim(coalesce(i.uid, '')), ''), coalesce(v_account, d.account_id) INTO v_uid, v_account
        FROM public.auto_campaign_details d JOIN public.auto_campaign_input_data i ON i.id = d.input_data_id
        WHERE d.id = e.source_ref;
      END IF;
      IF v_uid IS NULL AND v_account IS NOT NULL AND jsonb_typeof(e.zalo_uids) = 'object' THEN
        v_uid := nullif(btrim(coalesce(e.zalo_uids ->> v_account::text, '')), '');
      END IF;
      IF v_uid IS NULL OR v_account IS NULL THEN
        v_reason := 'no_uid';
      ELSIF g.bound_zalo_account_id IS NOT NULL AND g.bound_zalo_account_id <> v_account THEN
        v_reason := 'bound_account';
      ELSE
        v_row := jsonb_strip_nulls(jsonb_build_object('contact_type', 'person', 'uid', v_uid, 'source_account_id', v_account,
          'name', e.contact ->> 'name', 'phone', e.contact ->> 'phone', 'email', e.contact ->> 'email',
          'info1', e.contact ->> 'info1', 'info2', e.contact ->> 'info2', 'info3', e.contact ->> 'info3',
          'info4', e.contact ->> 'info4', 'info5', e.contact ->> 'info5'));
      END IF;
    ELSIF g.type_code = 'phone' THEN
      v_phone := nullif(e.contact ->> 'phone', '');
      IF v_phone IS NULL THEN
        v_reason := 'no_phone';
      ELSE
        v_row := jsonb_strip_nulls(jsonb_build_object('contact_type', 'phone', 'uid', v_phone, 'phone', v_phone,
          'name', e.contact ->> 'name', 'email', e.contact ->> 'email',
          'info1', e.contact ->> 'info1', 'info2', e.contact ->> 'info2', 'info3', e.contact ->> 'info3',
          'info4', e.contact ->> 'info4', 'info5', e.contact ->> 'info5'));
      END IF;
    ELSIF g.type_code IS NULL THEN
      v_row := private.aka_agent_journey_group_row(e.contact);
      IF v_row IS NULL THEN v_reason := 'contact_missing'; END IF;
    ELSE
      v_reason := 'group_type';
    END IF;
    IF v_reason IS NULL THEN
      BEGIN
        PERFORM public.aka_agent_ingest_data_group(e.staff_id, e.organization_id,
          'journey:' || e.id::text || ':' || v_step || ':add-typed', v_group, 'automation'::text, jsonb_build_array(v_row),
          NULL::bigint, NULL::text, NULL::text, NULL::bigint, 'Quy trình tự động'::text, NULL::text, g.type_id);
      EXCEPTION WHEN OTHERS THEN
        -- Cùng mã yêu cầu đã chạy (nhịp trước ghi nhóm xong nhưng apply lỗi): coi như đã thêm.
        IF SQLERRM NOT LIKE '%data_group_request_id_conflict%' THEN
          v_reason := 'error';
          v_out := v_out || jsonb_build_object('enrollmentId', v_eid, 'stepId', v_step, 'groupId', v_group, 'ok', false,
            'reason', 'error', 'error', left(SQLERRM, 200));
          CONTINUE;
        END IF;
      END;
    END IF;
    v_out := v_out || jsonb_strip_nulls(jsonb_build_object('enrollmentId', v_eid, 'stepId', v_step, 'groupId', v_group,
      'ok', v_reason IS NULL, 'reason', v_reason, 'contactType', v_row ->> 'contact_type'));
  END LOOP;
  RETURN jsonb_build_object('results', v_out);
END
$function$
