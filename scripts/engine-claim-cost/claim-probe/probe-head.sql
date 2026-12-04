-- Phần đầu mỗi lô bản dò CHỈ ĐỌC của claim (sinh bằng build-probe.py). Một giao dịch: tạo bảng / hàm TẠM (pg_temp, không đụng schema
-- thật, không làm PostgREST nạp lại), chuyển sang read only (mọi lệnh ghi vào bảng thật bị từ chối), chạy, ROLLBACK ở cuối.
begin;
set local statement_timeout = '105s';
create temp table lap_groups(g int, name text, oids oid[]) on commit drop;
insert into lap_groups
select g, name, array(select c.oid from pg_class c where c.oid = t.oid or c.oid in (select indexrelid from pg_index where indrelid = t.oid))
from (values (1, 'input_data', 'public.auto_campaign_input_data'::regclass), (2, 'details', 'public.auto_campaign_details'::regclass),
             (3, 'target_runs', 'public.auto_engine_target_runs'::regclass), (4, 'campaigns', 'public.auto_campaigns'::regclass),
             (5, 'accounts', 'public.auto_accounts'::regclass), (6, 'zalo_users', 'public.zalo_users'::regclass),
             (7, 'receiver_results', 'private.auto_engine_receiver_results'::regclass), (8, 'action_status', 'public.auto_account_action_status'::regclass),
             (9, 'leases', 'public.auto_engine_leases'::regclass), (10, 'org_product', 'public.org_organization_product'::regclass),
             (11, 'org_staff', 'public.org_staff'::regclass)) v(g, name, oid0) cross join lateral (select v.oid0::oid as oid) t;
create temp table lap_state(t timestamptz, f bigint[], h bigint[], cur jsonb) on commit drop;
insert into lap_state values (clock_timestamp(), null, null, '{}');
create temp table laps(name text primary key, n int, ms float8, f bigint[], h bigint[]) on commit drop;
create temp table results(id serial, rt text, action_id text, campaign_id bigint, status text, ms float8, secs jsonb, warm boolean) on commit drop;
create function pg_temp.io(out f bigint[], out h bigint[]) language sql as $f$
  select array_agg(sf order by g), array_agg(sh order by g) from (
    select g, sum(pg_stat_get_xact_blocks_fetched(o))::bigint sf, sum(pg_stat_get_xact_blocks_hit(o))::bigint sh
    from lap_groups, unnest(oids) o group by g) x $f$;
create function pg_temp.lap(p_name text) returns void language plpgsql as $f$
declare v_now timestamptz := clock_timestamp(); s record; c record; v_ms float8;
begin
  select * into c from pg_temp.io();
  select * into s from lap_state;
  v_ms := extract(epoch from v_now - s.t) * 1000;
  insert into laps as l values (p_name, 1, v_ms,
     (select array_agg(a - b order by i) from unnest(c.f, s.f) with ordinality x(a, b, i)),
     (select array_agg(a - b order by i) from unnest(c.h, s.h) with ordinality x(a, b, i)))
  on conflict (name) do update set n = l.n + 1, ms = l.ms + excluded.ms,
     f = (select array_agg(a + b order by i) from unnest(l.f, excluded.f) with ordinality x(a, b, i)),
     h = (select array_agg(a + b order by i) from unnest(l.h, excluded.h) with ordinality x(a, b, i));
  update lap_state set cur = cur || jsonb_build_object(p_name, coalesce((cur->>p_name)::float8, 0) + v_ms);
  update lap_state set t = clock_timestamp(), f = c.f, h = c.h;
end $f$;
create function pg_temp.lap_reset() returns void language plpgsql as $f$
declare c record; begin select * into c from pg_temp.io(); update lap_state set t = clock_timestamp(), f = c.f, h = c.h, cur = '{}'; end $f$;
