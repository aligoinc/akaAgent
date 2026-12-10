CREATE OR REPLACE FUNCTION private.aka_agent_send_exclusion_precheck(p_campaign auto_campaigns, p_account bigint, p_phone text, p_uid text)
 RETURNS text
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
-- V657: bước lọc đầu tiên (nhận data của engine v2, thao tác precheck của bộ chạy cũ): so data với danh sách / Nhóm data / chiến dịch
-- bằng khoá có sẵn trước mọi lần gọi Zalo. Trả ghi chú khi phải loại, NULL khi chưa loại (bước sau khi tra số kiểm lại đủ).
DECLARE v_m jsonb;
BEGIN
 IF NOT private.aka_agent_send_exclusion_precheck_on(p_campaign,p_account) THEN RETURN NULL; END IF;
 v_m:=private.aka_agent_send_exclusion_match(p_campaign,p_account,p_campaign.extra_settings->'zaloSendExclusionsByAccountId'->(p_account::text),p_phone,NULL,p_uid,false);
 RETURN CASE WHEN jsonb_typeof(v_m->'match')='object' THEN v_m->'match'->>'note' END;
END;
$function$
