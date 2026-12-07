-- Ảnh thống kê CHỈ ĐỌC cho V717 (docs/ENGINE_CLAIM_COST_V717.md): pg_stat_statements của các RPC engine, chỉ mục / bảng của các bảng
-- engine (lượt quét, khối đọc từ bộ nhớ / đĩa), pg_stat_user_functions. Chụp hai lần cách vài phút rồi so bằng stats-delta.py:
--   supabase db query --linked --workdir <checkout đã link akachat> -f scripts/engine-claim-cost/stats-snapshot.sql -o json > A.json
select json_build_object('at', clock_timestamp(),
 'pgss', (select json_agg(x) from (
   select userid::regrole::text as role, substring(query from 'aka_agent_engine_[a-z0-9_]+') as fn, calls, total_exec_time as ms,
          shared_blks_hit as hit, shared_blks_read as rd, shared_blks_dirtied as dirt, wal_bytes as wal, rows
     from pg_stat_statements where query ~ 'aka_agent_engine_(claim_target_v1|report_v1|claim_batch_v1|report_batch_v1)' and toplevel) x),
 'pgss_tot', (select json_build_object('calls', sum(calls), 'ms', sum(total_exec_time), 'hit', sum(shared_blks_hit), 'rd', sum(shared_blks_read), 'wal', sum(wal_bytes)) from pg_stat_statements where toplevel),
 'idx', (select json_agg(json_build_object('t', s.relname, 'i', s.indexrelname, 'scan', s.idx_scan, 'tr', s.idx_tup_read, 'tf', s.idx_tup_fetch, 'hit', io.idx_blks_hit, 'rd', io.idx_blks_read))
   from pg_stat_user_indexes s join pg_statio_user_indexes io on io.indexrelid = s.indexrelid
   where s.schemaname='public' and s.relname in ('auto_campaign_input_data','auto_campaigns','auto_engine_target_runs','auto_engine_leases','auto_account_action_status','auto_campaign_details','zalo_users','auto_accounts','org_organization_product','auto_system_settings','auto_engine_gates','org_staff','auto_account_groups')),
 'tab', (select json_agg(json_build_object('t', s.relname, 'seq', s.seq_scan, 'seqr', s.seq_tup_read, 'iscan', s.idx_scan, 'ifetch', s.idx_tup_fetch, 'upd', s.n_tup_upd, 'hupd', s.n_tup_hot_upd, 'ins', s.n_tup_ins, 'hhit', io.heap_blks_hit, 'hrd', io.heap_blks_read))
   from pg_stat_user_tables s join pg_statio_user_tables io on io.relid = s.relid
   where s.schemaname in ('public','private')),
 'fn', (select json_agg(json_build_object('f', funcname, 'calls', calls, 'tt', total_time, 'st', self_time)) from pg_stat_user_functions));
