CREATE OR REPLACE FUNCTION private.aka_agent_uid_account_release()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE v_nick bigint[]; v_n integer;
BEGIN
  IF NEW.account_id IS NULL OR coalesce(NEW.is_delete, false) OR NOT private.aka_agent_uid_guard_action(NEW.action_id) THEN RETURN NULL; END IF;
  v_nick := private.aka_agent_zalo_same_nick_accounts(NEW.account_id);
  UPDATE public.auto_campaign_input_data d
     SET status = 'chờ xử lý', note = NULL
   WHERE d.campaign_id = NEW.id AND coalesce(d.is_delete, false) = false
     AND d.status = 'tạm dừng' AND d.note LIKE '%(DAT04)'
     AND EXISTS (SELECT 1 FROM public.zalo_users z
                  WHERE z.account_id = ANY (v_nick)
                    AND z.zalo_uid IN (private.aka_agent_uid_guard_norm(d.uid), private.aka_agent_uid_guard_norm(d.uid) || '_0'));
  GET DIAGNOSTICS v_n = ROW_COUNT;
  IF v_n > 0 AND NEW.status = 'hoàn thành' THEN
    -- Như reopenCompletedCampaignAfterInputInsert của Desktop.
    UPDATE public.auto_campaigns SET status = 'chờ xử lý', note = NULL, completed_at = NULL, updated_at = clock_timestamp()
     WHERE id = NEW.id AND status = 'hoàn thành' AND coalesce(is_delete, false) = false;
  END IF;
  RETURN NULL;
END
$function$
