-- Phần cuối mỗi lô bản dò: chạy bản dò cho từng lease đang sống (chia lô theo hashtext(lease_token) % :MOD = :K), 8 lần đầu chỉ để làm
-- nóng bộ nhớ của phiên (không tính), dừng sau ~80 giây; trả JSON thời gian / khối theo bước rồi ROLLBACK.
create function pg_temp.run(p_ctx jsonb, p_rt text, p_action text, p_warm boolean) returns void language plpgsql as $f$
declare v_res jsonb; v_t0 timestamptz; v_ms float8;
begin
  perform pg_temp.lap_reset();
  v_t0 := clock_timestamp();
  begin
    v_res := pg_temp.claim_probe(p_ctx);
  exception when others then
    v_res := jsonb_build_object('status', 'error:' || left(SQLERRM, 80));
  end;
  v_ms := extract(epoch from clock_timestamp() - v_t0) * 1000;
  perform pg_temp.lap('tail_' || coalesce(split_part(v_res->>'status', ':', 1), '?'));
  insert into results(rt, action_id, campaign_id, status, ms, secs, warm)
  values (p_rt, p_action, (p_ctx->>'campaignId')::bigint, v_res->>'status', v_ms, (select cur from lap_state), p_warm);
end $f$;
set local transaction_read_only = on;
do $d$
declare r record; n int := 0;
begin
  for r in
    select l.*, c.staff_id, c.action_id from public.auto_engine_leases l join public.auto_campaigns c on c.id = l.campaign_id
     where l.expires_at > now() and abs(hashtext(l.lease_token::text)) % :MOD = :K
     order by md5(l.lease_token::text)
  loop
    n := n + 1;
    if n = 9 then delete from laps; end if;  -- first 8 probes warm the session caches
    perform pg_temp.run(jsonb_build_object('staffId', r.staff_id, 'accountId', r.account_id, 'campaignId', r.campaign_id, 'runnerId', r.runner_id,
      'runtimeTarget', r.runtime_target, 'leaseToken', r.lease_token, 'sendExclusionRunner', '1',
      'actions', coalesce((select jsonb_agg(jsonb_build_object('code', x, 'required', true)) from unnest(r.action_codes) x), '[]'::jsonb)),
      r.runtime_target, r.action_id, n <= 8);
    exit when clock_timestamp() - statement_timestamp() > interval '80 seconds';
  end loop;
end $d$;
select json_build_object('groups', (select json_agg(name order by g) from lap_groups),
  'laps', (select json_agg(json_build_object('name', name, 'n', n, 'ms', round(ms::numeric, 1), 'f', f, 'h', h) order by name) from laps),
  'results', (select json_agg(json_build_object('rt', rt, 'a', action_id, 'c', campaign_id, 's', status, 'ms', round(ms::numeric, 2), 'w', warm, 'secs', secs)) from results));
rollback;
