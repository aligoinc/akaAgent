DO $sim$
DECLARE r record; v_sub uuid; v_out jsonb := '[]'; v_acc bigint; v_post jsonb; v_camp bigint; v_step text; v_a jsonb; v_one jsonb; v_src jsonb;
BEGIN
  SET LOCAL lock_timeout = '2s';
  UPDATE public.auto_system_settings SET value = ((value::jsonb - 'organizationIds') || '{"mode":"all"}'::jsonb)::text WHERE key='web_post.campaigns';
  FOR r IN SELECT * FROM (VALUES (429::bigint,408::bigint),(151,132),(2362,2136),(2214,1989)) t(staff,org) LOOP
    v_one := jsonb_build_object('staff', r.staff, 'org', r.org);
    SELECT auth_user_id INTO v_sub FROM private.aka_agent_desktop_users WHERE staff_id = r.staff;
    v_one := v_one || jsonb_build_object('dbEnabled', public.aka_agent_web_post_org_enabled(r.org));
    PERFORM set_config('request.jwt.claims', json_build_object('role','aka_agent_desktop','sub',v_sub)::text, true);
    BEGIN
      v_step := 'role'; EXECUTE 'SET LOCAL ROLE aka_agent_desktop';
      v_step := 'access'; v_a := public.aka_agent_listing_post_v1('access','{}'::jsonb);
      v_one := v_one || jsonb_build_object('enabled', v_a->'enabled','autoPost', v_a->'autoPost','specs', jsonb_array_length(v_a->'specs'));
      v_step := 'account';
      INSERT INTO public.auto_accounts (name,flatform_type,is_zalo_show_web,is_zalo_server,login_status,status,is_active,rate_limit_minutes,staff_id,organization_id,web_site)
        VALUES ('SIM huỷ','web',false,false,'chưa đăng nhập','chờ xử lý',true,65,r.staff,r.org,'nhatot') RETURNING id INTO v_acc;
      v_step := 'listing';
      v_post := public.aka_agent_listing_post_v1('create', jsonb_build_object('requestId',gen_random_uuid(),'groupId',gen_random_uuid(),'listing','{"version":1,"fields":{}}'::jsonb,'media','[]'::jsonb,'title','SIM'));
      v_step := 'campaign';
      INSERT INTO public.auto_campaigns (name,action_id,account_id,staff_id,organization_id,status,schedule,schedule_type,extra_settings)
        VALUES ('SIM huỷ','web_post_nhatot',v_acc,r.staff,r.org,'tạm dừng',now()+interval '1 day','daily',jsonb_build_object('listingPost',jsonb_build_object('site','nhatot'))) RETURNING id INTO v_camp;
      v_step := 'resume'; 
      v_step := 'source_due'; v_src := public.aka_agent_listing_source_v1('due','{}'::jsonb);
      v_step := 'review_due'; v_src := public.aka_agent_listing_post_v1('review_due','{}'::jsonb);
      v_one := v_one || jsonb_build_object('ok', v_post->'ok' , 'campaign', v_camp IS NOT NULL);
    EXCEPTION WHEN OTHERS THEN
      v_one := v_one || jsonb_build_object('failStep', v_step, 'err', SQLERRM, 'code', SQLSTATE);
    END;
    EXECUTE 'SET LOCAL ROLE postgres';
    v_out := v_out || v_one;
  END LOOP;
  RAISE EXCEPTION 'SIM_RESULT %', v_out::text;
END $sim$;
