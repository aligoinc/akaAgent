-- Bốn hàm production chưa có (hoặc đã đổi) so với bộ dựng V731; nguyên văn pg_get_functiondef đọc 12/12/2026, md5 so ở cuối tệp.
CREATE OR REPLACE FUNCTION public.aka_agent_staff_time_allowed(p_staff_id bigint)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
  SELECT coalesce((SELECT s.is_active AND s.deleted_at IS NULL AND
    (NOT o.use_staff_expiration OR s.expiration_date IS NULL OR
      timezone('Asia/Ho_Chi_Minh',s.expiration_date)::date >= timezone('Asia/Ho_Chi_Minh',now())::date)
    FROM public.org_staff s JOIN public.org_organization o ON o.id=s.organization_id WHERE s.id=p_staff_id
      AND ((SELECT private.aka_agent_staff_scope_for_request()) IS NULL
        OR s.id=(SELECT private.aka_agent_staff_scope_for_request()))),false);
$function$
;
CREATE OR REPLACE FUNCTION private.app_access_packages(p_org bigint, p_app text, p_platform text DEFAULT NULL::text)
 RETURNS TABLE(id bigint, product_id bigint, max_accounts integer, max_staff integer)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
  SELECT p.id,p.product_id,p.max_accounts,p.max_staff FROM public.org_organization_product p
  WHERE p.organization_id=p_org AND p.is_deleted=false
    AND (p.expiration_date AT TIME ZONE 'Asia/Ho_Chi_Minh')::date >=
        (now() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date
    AND CASE p_app WHEN 'akaChat' THEN p.product_id=5 WHEN 'akaAgent' THEN
      CASE p_platform WHEN 'zalo' THEN p.product_id IN (16,18)
        WHEN 'facebook' THEN p.product_id IN (3,10) WHEN 'email' THEN p.product_id=13
        WHEN 'sms' THEN p.product_id=17 WHEN 'web' THEN p.product_id IN (3,10,13,16,17,18) WHEN 'tiktok' THEN p.product_id IN (3,10,13,16,17,18) WHEN NULL THEN false
        ELSE p_platform IS NULL AND p.product_id IN (3,10,13,16,17,18) END ELSE false END
$function$
;
CREATE OR REPLACE FUNCTION private.app_access_initialize(p_org bigint)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'private'
AS $function$
DECLARE admin_id bigint; had_chat boolean; had_agent boolean; cap integer;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended('aka-agent-staff-management:'||p_org::text,0));
  IF EXISTS(SELECT 1 FROM private.app_access_requests WHERE organization_id=p_org AND target_type='initialize') THEN RETURN; END IF;
  SELECT staff_admin_id INTO admin_id FROM public.org_organization WHERE id=p_org;
  INSERT INTO private.app_access_requests(request_id,organization_id,actor_staff_id,target_type,target_id,payload,result,status)
  VALUES (md5('aka-app-access-initialize:'||p_org::text)::uuid,p_org,admin_id,'initialize',p_org,'{}',
    jsonb_build_object('transactionId',pg_current_xact_id()::text),'processing');
  SELECT EXISTS(SELECT 1 FROM public.org_organization_product WHERE organization_id=p_org AND product_id IN (16,18) AND is_chat_sync=true),
    EXISTS(SELECT 1 FROM public.org_organization_product WHERE organization_id=p_org AND product_id IN (3,10,13,16,17,18))
    INTO had_chat,had_agent;
  IF had_chat THEN
    UPDATE public.org_staff SET is_akachat_enabled=true WHERE organization_id=p_org;
    UPDATE public.auto_accounts a SET is_akachat_enabled=true FROM public.org_staff s
      WHERE s.id=a.staff_id AND s.organization_id=p_org AND lower(a.flatform_type)='zalo' AND NOT COALESCE(a.is_zalo_show_web,false);
  ELSE
    SELECT COALESCE(max(greatest(max_staff,0)),0) INTO cap FROM private.app_access_packages(p_org,'akaChat');
    IF cap>0 THEN UPDATE public.org_staff SET is_akachat_enabled=true WHERE id=admin_id AND organization_id=p_org
      AND is_active=true AND deleted_at IS NULL AND public.aka_agent_staff_time_allowed(id); END IF;
  END IF;
  IF had_agent THEN
    -- Legacy ignores per-app flags, including false defaults from newer Chat clients.
    -- Capture that access once before the first product 5 activates separate checks.
    UPDATE public.org_staff SET is_aka_agent_enabled=true WHERE organization_id=p_org;
    UPDATE public.auto_accounts a SET is_aka_agent_enabled=true FROM public.org_staff s WHERE s.id=a.staff_id AND s.organization_id=p_org;
  ELSE
    UPDATE public.org_staff SET is_aka_agent_enabled=false WHERE organization_id=p_org;
    UPDATE public.auto_accounts a SET is_aka_agent_enabled=false FROM public.org_staff s WHERE s.id=a.staff_id AND s.organization_id=p_org;
  END IF;
  UPDATE private.app_access_requests SET payload=jsonb_build_object('hadChat',had_chat,'hadAgent',had_agent),
    result=jsonb_build_object('adminStaffId',admin_id),status='completed',updated_at=clock_timestamp()
    WHERE organization_id=p_org AND target_type='initialize';
END $function$
;
CREATE OR REPLACE FUNCTION private.app_access_product_added()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'private'
AS $function$
BEGIN
  IF NEW.product_id=5 THEN PERFORM private.app_access_initialize(NEW.organization_id); END IF;
  RETURN NEW;
END $function$
;
CREATE TRIGGER app_access_product_added AFTER INSERT OR UPDATE OF product_id ON public.org_organization_product FOR EACH ROW EXECUTE FUNCTION private.app_access_product_added();
ALTER TABLE private.app_access_requests ADD PRIMARY KEY (request_id);
DO $$ BEGIN
  ASSERT md5(pg_get_functiondef('public.aka_agent_staff_time_allowed(bigint)'::regprocedure))='7569f2b3816985cac48c114c891b5672','staff_time';
  ASSERT md5(pg_get_functiondef('private.app_access_packages(bigint,text,text)'::regprocedure))='cd703da7511ee10b8a545223358eadb6','packages';
  ASSERT md5(pg_get_functiondef('private.app_access_initialize(bigint)'::regprocedure))='269bd4f827904e096f9900ed689544a0','initialize';
  ASSERT md5(pg_get_functiondef('private.app_access_product_added()'::regprocedure))='05bf6647a5c9b6471cb1360329c94d82','product_added';
END $$;
