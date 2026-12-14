CREATE OR REPLACE FUNCTION private.aka_agent_send_exclusion_precheck_on(p_campaign auto_campaigns, p_account bigint)
 RETURNS boolean
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
-- V657: chiến dịch có loại trừ theo danh sách / Nhóm data / chiến dịch cho tài khoản này và công tắc campaign.send_exclusion_precheck
-- không tắt ({"enabled":false} tắt; thiếu dòng = bật). Như supportsSendExclusion của app.
DECLARE v_sel jsonb; v_raw text;
BEGIN
 IF p_campaign.action_id NOT IN ('zalo_message_phone','zalo_message_friend','zalo_message_birthday','zalo_message_group_member','zalo_message_group_realtime','zalo_message_remarketing_customer','zalo_message_friend_recommendation') THEN RETURN false; END IF;
 IF p_campaign.action_id NOT IN ('zalo_message_friend','zalo_message_birthday') AND p_campaign.extra_settings->'enableMessage' IS DISTINCT FROM 'true'::jsonb THEN RETURN false; END IF;
 v_sel:=p_campaign.extra_settings->'zaloSendExclusionsByAccountId'->(p_account::text);
 IF jsonb_typeof(v_sel) IS DISTINCT FROM 'object' THEN RETURN false; END IF;
 IF cardinality(private.aka_agent_send_exclusion_ids(v_sel->'blocklistIds'))=0 AND cardinality(private.aka_agent_send_exclusion_ids(v_sel->'dataGroupIds'))=0
    AND cardinality(private.aka_agent_send_exclusion_ids(v_sel->'sentCampaignIds'))=0 THEN RETURN false; END IF;
 SELECT s.value INTO v_raw FROM public.auto_system_settings s WHERE s.key='campaign.send_exclusion_precheck' AND s.is_active LIMIT 1;
 BEGIN
  IF v_raw IS NOT NULL AND v_raw::jsonb->'enabled'='false'::jsonb THEN RETURN false; END IF;
 EXCEPTION WHEN OTHERS THEN NULL;
 END;
 RETURN true;
END;
$function$
